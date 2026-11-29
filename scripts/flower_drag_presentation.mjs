import { distribution } from './flower_long_thread_contract.mjs';

const key = (...parts) => JSON.stringify(parts);
const inside = (inner, outer) => inner.pid === outer.pid && inner.tid === outer.tid && outer.ts <= inner.ts && inner.ts + (inner.dur ?? 0) <= outer.ts + outer.dur;
const only = matches => matches.length === 1 ? matches[0] : undefined;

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

export function presentedWindowDrag(events) {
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
  const origins = new Map();
  for (const mark of byName('inputMark')) {
    const dispatch = only(dispatches.filter(event => inside(mark, event)));
    const task = dispatch && only(processing.filter(event => inside(dispatch, event)));
    const root = task && only(inputs.filter(event => event.identity === task.identity && inside(task, event)));
    if (root) origins.set(key(mark.pid, mark.tid, mark.name.slice('flower.drag.input.'.length)), root);
  }
  const animations = spans(byName('AnimationFrame'));
  const pipelines = spans(byName('PipelineReporter')).filter(event => event.args?.frame_reporter?.state === 'STATE_PRESENTED_ALL');
  const presented = spans(byName('SubmitCompositorFrameToPresentationCompositorFrame'));
  const deliveries = byName('AnimationFrame::Presentation').filter(event => event.ph === 'n');
  const commits = byName('ProxyMain::BeginMainFrame::commit').filter(event => event.ph === 'X');
  const latencies = new Map();
  for (const frame of byName('ProxyMain::BeginMainFrame').filter(event => event.ph === 'X')) {
    const mutations = byName('transformMark').filter(event => inside(event, frame));
    if (!mutations.length) continue;
    const last = mutations.reduce((latest, mark) => mark.ts >= latest.ts ? mark : latest);
    const origin = origins.get(key(last.pid, last.tid, last.name.slice('flower.drag.transform.'.length)));
    const commit = only(commits.filter(event => inside(event, frame)));
    if (!origin || !commit || last.ts >= commit.ts || origin.ts > last.ts) continue;
    const animation = only(animations.filter(event => event.pid === frame.pid && event.tid === frame.tid && event.ts + event.dur >= last.ts && event.ts + event.dur <= commit.ts && event.args?.animation_frame_timing_info?.begin_frame_id?.sequence_number === frame.args.begin_frame_id));
    const id = animation?.args.animation_frame_timing_info.begin_frame_id;
    if (!id || !animation.args.id || id.source_id === undefined) continue;
    const delivery = only(deliveries.filter(event => event.pid === frame.pid && event.tid === frame.tid && event.args.id === animation.args.id && event.args.begin_frame_id?.source_id === id.source_id && event.args.begin_frame_id.sequence_number === id.sequence_number));
    const pipeline = delivery && only(pipelines.filter(event => event.pid === frame.pid && event.args.frame_reporter.frame_source === id.source_id && event.args.frame_reporter.frame_sequence === id.sequence_number && event.ts + event.dur === delivery.ts));
    if (!pipeline || !presented.some(event => event.identity === pipeline.identity && inside(event, pipeline) && event.ts >= commit.ts && event.ts + event.dur === delivery.ts)) continue;
    latencies.set(origin, (delivery.ts - origin.ts) / 1000);
  }
  return { all: inputs.length, unpresented: inputs.length - latencies.size, ...distribution([...latencies.values()]) };
}
