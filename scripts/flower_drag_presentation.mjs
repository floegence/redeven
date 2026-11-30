import { distribution } from './flower_long_thread_contract.mjs';

const key = (...parts) => JSON.stringify(parts);
const inside = (inner, outer) => inner.pid === outer.pid && inner.tid === outer.tid && outer.ts <= inner.ts && inner.ts + (inner.dur ?? 0) <= outer.ts + outer.dur;
const only = matches => matches.length === 1 ? matches[0] : undefined;

export function dragTraceEvents(raw) {
  return JSON.parse(raw, function (field, value, context) {
    if (field === 'aggregated_surface_frame_trace_ids' && Array.isArray(value)) return value.map(String);
    if (typeof value === 'number' && (['main_frame_id', 'surface_frame_trace_id', 'display_trace_id'].includes(field) || Array.isArray(this) && !Number.isSafeInteger(value))) return context.source;
    return value;
  }).traceEvents;
}

function spans(events) {
  const stacks = new Map(), completed = [];
  for (const event of events) {
    const identity = key(event.pid, event.tid, event.id2 ?? event.id, event.scope);
    if (event.ph === 'b') {
      if (!stacks.has(identity)) stacks.set(identity, []);
      stacks.get(identity).push(event);
    } else if (event.ph === 'e') {
      const start = stacks.get(identity)?.pop();
      if (start && event.ts >= start.ts) completed.push({ ...start, dur: event.ts - start.ts, identity });
    }
  }
  return completed;
}

export function presentedWindowDrag(events, onPresented) {
  const names = new Map();
  for (const event of events) {
    const name = event.name?.startsWith('flower.drag.input.') ? 'inputMark' : event.name?.startsWith('flower.drag.transform.') ? 'transformMark' : event.name;
    if (!names.has(name)) names.set(name, []);
    names.get(name).push(event);
  }
  const byName = name => names.get(name) ?? [];
  const inputs = spans(byName('EventLatency')).filter(event => event.args?.event_latency?.event_type === 'MOUSE_DRAGGED');
  const processing = spans(byName('RendererMainProcessing'));
  const dispatches = byName('EventDispatch').filter(event => event.ph === 'X' && event.args?.data?.type === 'pointermove');
  const origins = new Map(), dispatchOrigins = new Map();
  for (const mark of byName('inputMark')) {
    const dispatch = only(dispatches.filter(event => inside(mark, event)));
    const task = dispatch && only(processing.filter(event => inside(dispatch, event)));
    const root = task && only(inputs.filter(event => event.identity === task.identity && inside(task, event)));
    if (root) {
      origins.set(key(mark.pid, mark.tid, mark.name.slice('flower.drag.input.'.length)), root);
      dispatchOrigins.set(dispatch, dispatchOrigins.has(dispatch) ? null : root);
    }
  }
  const pipelines = spans(byName('PipelineReporter'));
  const presented = spans(byName('SubmitCompositorFrameToPresentationCompositorFrame'));
  const displayed = new Set(byName('Display::FrameDisplayed').map(event => key(event.pid, event.tid, event.ts)));
  const aggregations = new Map();
  for (const event of byName('Graphics.Pipeline')) {
    const details = event.args?.chrome_graphics_pipeline;
    if (event.ph !== 'X' || details?.step !== 'STEP_SURFACE_AGGREGATION' || !details.display_trace_id) continue;
    for (const id of details.aggregated_surface_frame_trace_ids ?? []) {
      if (!aggregations.has(id)) aggregations.set(id, []);
      aggregations.get(id).push(event);
    }
  }
  const draws = byName('MainFrame.Draw').filter(event => event.ph === 'X');
  const submits = byName('Graphics.Pipeline').filter(event => event.ph === 'X' && event.args?.chrome_graphics_pipeline?.step === 'STEP_SUBMIT_COMPOSITOR_FRAME');
  const commits = byName('ProxyMain::BeginMainFrame::commit').filter(event => event.ph === 'X');
  const latencies = new Map();
  for (const frame of byName('ProxyMain::BeginMainFrame').filter(event => event.ph === 'X')) {
    const mutations = byName('transformMark').filter(event => inside(event, frame));
    if (!mutations.length) continue;
    const last = mutations.reduce((latest, mark) => mark.ts >= latest.ts ? mark : latest);
    const enclosing = dispatches.filter(event => inside(last, event));
    const origin = enclosing.length ? dispatchOrigins.get(only(enclosing)) : origins.get(key(last.pid, last.tid, last.name.slice('flower.drag.transform.'.length)));
    const commit = only(commits.filter(event => inside(event, frame)));
    if (!origin || !commit || last.ts >= commit.ts || origin.ts > last.ts) continue;
    const mainID = commit.args?.main_frame_pipeline?.main_frame_id;
    if (typeof mainID !== 'string' || !mainID) continue;
    const draw = only(draws.filter(event => event.pid === frame.pid && event.ts >= commit.ts && event.args?.main_frame_pipeline?.main_frame_id === mainID));
    const begin = draw?.args.main_frame_pipeline.last_begin_frame_id_during_first_draw;
    if (begin?.source_id === undefined || begin.sequence_number === undefined) continue;
    const submit = only(submits.filter(event => inside(event, draw)));
    const surfaceID = submit?.args.chrome_graphics_pipeline.surface_frame_trace_id;
    if (typeof surfaceID !== 'string' || !surfaceID) continue;
    const candidates = pipelines.filter(event => event.pid === draw.pid && event.tid === draw.tid && event.args?.frame_reporter);
    for (const aggregation of aggregations.get(surfaceID) ?? []) {
      if (aggregation.ts < submit.ts) continue;
      const displayID = aggregation.args.chrome_graphics_pipeline.display_trace_id;
      const reports = candidates.filter(event => event.args.frame_reporter.display_trace_id === displayID);
      const witness = only(reports.filter(({ args: { frame_reporter: reporter } }) => reporter.frame_source === begin.source_id && reporter.frame_sequence === begin.sequence_number && reporter.surface_frame_trace_id === surfaceID && ['STATE_PRESENTED_PARTIAL', 'STATE_PRESENTED_ALL'].includes(reporter.state)));
      if (!witness) continue;
      const end = witness.ts + witness.dur;
      if (end < aggregation.ts || !displayed.has(key(aggregation.pid, aggregation.tid, end)) || !reports.some(event => event.args.frame_reporter.state === 'STATE_PRESENTED_ALL' && event.ts + event.dur === end)) continue;
      if (!presented.some(event => event.identity === witness.identity && inside(event, witness) && event.ts >= draw.ts && event.ts + event.dur === end)) continue;
      onPresented?.({ input: origin.ts, transform: last.ts, commit: commit.ts, draw: draw.ts, presentation: end });
      latencies.set(origin, (end - origin.ts) / 1000);
      break;
    }
  }
  return { all: inputs.length, unpresented: inputs.length - latencies.size, ...distribution([...latencies.values()]) };
}
