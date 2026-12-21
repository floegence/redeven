import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPublicationPassed } from './check_flower_reply_publication.mjs';
import { qualificationItemPositions, qualificationPrivateItem } from './qualify_flower_content.mjs';

test('requires exact authorized history and no ordinary transcript exposure for each reasoning item', () => {
  const item = { id: 'private', kind: 'thinking', turn_id: 'turn', run_id: 'run', text: 'Synthetic 中\n' };
  const evidence = qualificationPrivateItem(item, { ...item }, false);
  assert.equal(evidence.exact, true);
  assert.equal(evidence.actual, evidence.expected);
  assert.equal(qualificationPrivateItem(item, item, true).exact, false);
  for (const field of ['id', 'kind', 'turn_id', 'run_id', 'text']) {
    assert.equal(qualificationPrivateItem(item, { ...item, [field]: 'different' }, false).exact, false);
  }
  assert.throws(() => qualificationPrivateItem(item, { ...item, text: undefined }, false), /Missing reasoning text/);
});

test('locates the turn outline and its nested sequence using their respective identities', () => {
  const position = qualificationItemPositions(['user','assistant','thinking','assistant','tool','thinking'].map((kind, index) => ({ id: `item-${index}`, kind, turn_id: 'turn-1' })));
  assert.equal(position('process', 'turn-1'), 0);
  assert.equal(position('sequence', 'item-4'), 4);
  assert.equal(position('item', 'item-5'), 5);
  assert.equal(position('process', 'item-4'), undefined);
});
import vm from 'node:vm';
import { readFileSync, existsSync } from 'node:fs';
import { workload, evaluateLongThread, distribution, presentedMouseLatency, longThreadAffected, fastTests, browserTests, offerDragInput } from './flower_long_thread_contract.mjs';
import { affected, runGate } from './check_flower_long_thread.mjs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
test('offers native input on monotonic slots without timer drift or replaying missed moves', async () => {
  for (const stall of [0, 200]) {
    let time = 0, interrupted = false;
    const sent = [];
    await offerDragInput(0, 12000, elapsed => sent.push(elapsed), () => time, async delay => {
      time += delay + 2;
      if (!interrupted && time >= 4000) { time += stall; interrupted = true; }
    });
    assert.ok(time >= 12000);
    assert.ok(sent.every((at, index) => at < 12000 && (!index || at - sent[index - 1] >= 14)));
    assert.equal(sent.length, 719 - stall * 60 / 1000);
  }
});
test('long-thread and sidebar gates isolate native input before showing their visible windows', async () => {
  for (const mode of ['flower-cpu', 'long-thread-gate', 'sidebar-gate']) {
    const isolated = mode !== 'flower-cpu';
    const calls = [], listeners = new Map(), startup = [];
    let options, ready;
    const app = { commandLine: { appendSwitch: (...args) => startup.push(args) }, setPath: (...args) => startup.push(args), on() {}, quit() {}, whenReady: () => { startup.push(['ready']); return { then: callback => { ready = callback; } }; } };
    class BrowserWindow {
      constructor(value) { options = value; this.webContents = { on: (name, listener) => listeners.set(name, listener) }; }
      setIgnoreMouseEvents(value) { calls.push(['ignoreMouse', value]); }
      showInactive() { calls.push(['showInactive']); }
      async loadURL(value) { calls.push(['load', value]); }
    }
    vm.runInNewContext(read('internal/flower_ui/testing/performance/desktop.cjs'), {
      require: name => { assert.equal(name, 'electron'); return { app, BrowserWindow, screen: { getPrimaryDisplay: () => ({ workArea: { x: 10, y: 24 } }) } }; },
      process: { argv: ['--redeven-smoke-run=' + mode],
        env: { FLOWER_PERF_PROFILE: '/test-profile', FLOWER_PERF_URL: 'http://127.0.0.1:12345' } },
    });
    await ready();
    const desktopBudget = read('desktop/src/main/main.ts').match(/const DESKTOP_GPU_TILE_MEMORY_BUDGET_MB = (\d+);/u)?.[1];
    assert.ok(desktopBudget);
    assert.deepEqual(startup, [['userData', '/test-profile'], ['use-mock-keychain'], ['password-store', 'basic'], ['force-gpu-mem-available-mb', desktopBudget], ['ready']]);
    assert.equal(options.show, !isolated);
    assert.equal(options.focusable, isolated ? false : undefined);
    assert.equal(options.x, isolated ? 10 : undefined);
    assert.equal(options.y, isolated ? 24 : undefined);
    assert.equal(options.webPreferences.backgroundThrottling, false, 'Match the production Desktop animation and timer policy');
    assert.deepEqual(calls, isolated ? [['ignoreMouse', true], ['showInactive'], ['load', 'http://127.0.0.1:12345']] : [['load', 'http://127.0.0.1:12345']]);
    assert.equal(listeners.has('before-mouse-event'), false, 'Do not filter injected pointer events or hide interruptions');
    let prevented = false;
    listeners.get('before-input-event')?.({ preventDefault() { prevented = true; } });
    assert.equal(prevented, isolated);
  }
});
function valid() {
  const tools = Math.ceil(workload.hz * (workload.warmupSeconds + 30) / workload.toolEvery);
  return { source: 'a'.repeat(40), sourceDirty: false, setup: { history_verified: true, history_turns: 500, history_messages: 1000, history_completed_activities: 1000 },
    canonical: { outcome: 'completed', failure: null, exact_text: true, exact_reasoning: true, tools, exact_tools: true, renderedIDs: Array.from({ length: tools * 2 }, (_, i) => String(i)) }, rendered: Array.from({ length: tools * 2 }, (_, i) => ({ id: String(i), kind: i % 2 ? 'assistant' : 'thinking', source: i % 2 ? 'transcript' : 'history_item', exposed: i % 2 === 1, exact: true })), errors: [],
    samples: ['idle', 'early', 'long', 'repeat'].map(name => ({ name, seconds: 12, visible: true, active: 'drag', draftPreserved: true, focusPreserved: true, selectionPreserved: true,
      sent: 720, commits: 680, readConfirmations: 1, presented: { count: 650, p95: name === 'idle' ? 40 : 55 }, frames: { count: 700, p95: 18 }, longTasks: { count: 0, max: null },
      output: { count: 650, coverage: .99, p95: 100 }, queue: { count: 150, p95: 8, max: 20 }, updates: 960, inputErrors: [], interruptions: [], generationSeconds: workload.warmupSeconds + 5, producedBefore: workload.hz * workload.warmupSeconds })) };
}
test('acceptance rejects missing evidence, short workloads and every correctness/performance regression', () => {
  assert.equal(evaluateLongThread(valid()).passed, true);
  for (const mutate of [
    r => r.sourceDirty = true, r => delete r.sourceDirty, r => r.source = '',
    r => r.canonical.outcome = 'failed', r => r.canonical.failure = { code: 'engine_contract' }, r => delete r.canonical.outcome,
    r => r.samples.pop(), r => r.samples.push(r.samples[0]), r => r.setup.history_verified = false,
    r => r.samples.filter(sample => sample.name !== 'idle').forEach(sample => { sample.readConfirmations = 0; }),
    r => r.samples.find(sample => sample.name === 'long').readConfirmations = 0,
    r => r.canonical.exact_tools = false, r => r.rendered[1].id = r.rendered[0].id, r => r.canonical.exact_text = false, r => r.canonical.exact_reasoning = false, r => r.canonical.tools = 3,
    r => r.rendered[0].exposed = true, r => r.rendered[0].source = 'transcript', r => r.rendered.forEach(item => { item.kind = 'assistant'; }),
    r => r.rendered.pop() && (r.rendered[0].exact = false), r => r.rendered = [], r => r.errors.push('renderer error'),
    ...['visible','draftPreserved','focusPreserved','selectionPreserved'].map(key => r => r.samples[2][key] = false),
    r => r.samples[2].active = 'true', r => r.samples[2].sent = 300, r => r.samples[2].commits = 250,
    r => r.samples[2].updates = 500, r => r.samples[2].generationSeconds = 10, r => r.samples[2].producedBefore = 100,
    r => r.samples[2].generationSeconds = 125, r => r.samples[2].producedBefore = 10000,
    r => r.samples[2].queue.p95 = 70, r => r.samples[2].queue.max = 51, r => r.samples[2].presented.p95 = 110,
    r => r.samples[2].presented.count = 0, r => r.samples[2].presented.p95 = null, r => r.samples[2].frames.p95 = 66,
    r => r.samples[2].longTasks = { count: 1, max: 100 }, r => r.samples[2].inputErrors.push('CDP failed'),
    r => r.samples[0].interruptions.push({ type: 'blur' }), r => delete r.samples[2].interruptions,
    r => r.samples[2].seconds = 1, r => r.samples[2].output.coverage = .5, r => r.samples[2].output.p95 = 900,
  ]) { const report = valid(); mutate(report); assert.equal(evaluateLongThread(report).passed, false, mutate.toString()); }
  assert.equal(evaluateLongThread({}).passed, false);
});
test('the measured long-active-turn regression cannot satisfy the gate', () => {
  const report = valid();
  Object.assign(report.samples[0], { seconds: 16, sent: 960, commits: 914, presented: { count: 914, p95: 41.841 }, frames: { count: 950, p95: 18.4 } });
  Object.assign(report.samples[2], { seconds: 20, sent: 1200, commits: 428, presented: { count: 427, p95: 110.013 }, frames: { count: 500, p95: 66.5 }, queue: { count: 200, p95: 70.9, max: 90 }, updates: 1600 });
  const result = evaluateLongThread(report);
  assert.equal(result.passed, false);
  for (const failure of ['actual position commits', 'presented drag P95', 'frame interval P95', 'reactive apply P95', 'presentation penalty']) assert.ok(result.failures.some(value => value.includes(failure)), failure);
});
test('trace excludes coalesced spans from presentation quantiles but counts them', () => {
  const event = (name, ph, ts, id = 1, pid = 1) => ({ name, ph, ts, id2: { local: id }, pid, args: { event_latency: { event_type: 'MOUSE_DRAGGED' } } });
  const trace = [event('EventLatency','b',0), event('EventLatency','b',0,1,2), event('EventLatency','e',2000,1,2),
    event('SubmitCompositorFrameToPresentationCompositorFrame','b',10000), event('SubmitCompositorFrameToPresentationCompositorFrame','e',20000), event('EventLatency','e',30000),
    event('EventLatency','b',40000,2), event('EventLatency','e',45000,2)];
  assert.deepEqual(presentedMouseLatency(trace), { all: 3, unpresented: 2, count: 1, p95: 30, max: 30 });
  assert.equal(presentedMouseLatency([]).p95, null);
  assert.throws(() => distribution([NaN]));
});
test('keeps adjacent 64-bit frame identifiers distinct when reading Chromium trace JSON', async () => {
  const { dragTraceEvents } = await import('./flower_drag_presentation.mjs');
  const raw = '{"traceEvents":[{"main_frame_id":9233997529979641710,"surface_frame_trace_id":4656702932695857564},{"main_frame_id":9233997529979641711,"surface_frame_trace_id":4656702932695857565}]}';
  assert.deepEqual(dragTraceEvents(raw), [
    { main_frame_id: '9233997529979641710', surface_frame_trace_id: '4656702932695857564' },
    { main_frame_id: '9233997529979641711', surface_frame_trace_id: '4656702932695857565' },
  ]);
});
test('credits only the final drag transform submitted and presented by its own frame', async () => {
  const { presentedWindowDrag } = await import('./flower_drag_presentation.mjs');
  const event = (name, ph, ts, args = {}, extra = {}) => ({ name, ph, ts, args, pid: 8, tid: 2, ...extra });
  const pair = (name, start, end, id, args = {}, tid = 2) => [event(name, 'b', start, args, { id2: { local: id }, tid }), event(name, 'e', end, {}, { id2: { local: id }, tid })];
  const input = (id, start) => [...pair('EventLatency', start, start + 7, 'input', { event_latency: { event_type: 'MOUSE_DRAGGED' } }),
    ...pair('RendererMainProcessing', start + 1, start + 6, 'input'), event('EventDispatch', 'X', start + 2, { data: { type: 'pointermove' } }, { dur: 3 }),
    event(`flower.drag.input.${id}`, 'I', start + 3), event(`flower.drag.transform.${id}`, 'I', start + 5)];
  const frameID = { sequence_number: 18, source_id: 3 };
  const mainID = '9233997529979641710', surfaceID = '4656702932695857564';
  const main = { main_frame_pipeline: { main_frame_id: mainID } };
  const trace = [...input(1, 10), ...input(2, 23), event('ProxyMain::BeginMainFrame', 'X', 8, { begin_frame_id: 17 }, { dur: 43 }),
    event('ProxyMain::BeginMainFrame::commit', 'X', 45, main, { dur: 4 }),
    event('MainFrame.Draw', 'X', 51, { main_frame_pipeline: { main_frame_id: mainID, last_begin_frame_id_during_first_draw: frameID } }, { dur: 8, tid: 5 }),
    event('Graphics.Pipeline', 'X', 54, { chrome_graphics_pipeline: { step: 'STEP_SUBMIT_COMPOSITOR_FRAME', surface_frame_trace_id: surfaceID } }, { dur: 2, tid: 5 }),
    event('Graphics.Pipeline', 'X', 60, { chrome_graphics_pipeline: { step: 'STEP_SURFACE_AGGREGATION', aggregated_surface_frame_trace_ids: [surfaceID], display_trace_id: '71' } }, { pid: 2, tid: 9, dur: 1 }),
    event('Display::FrameDisplayed', 'I', 80, {}, { pid: 2, tid: 9 }),
    ...pair('PipelineReporter', 6, 80, 'compositor', { frame_reporter: { frame_source: 3, frame_sequence: 18, surface_frame_trace_id: surfaceID, display_trace_id: '71', state: 'STATE_PRESENTED_ALL' } }, 5),
    ...pair('SubmitCompositorFrameToPresentationCompositorFrame', 54, 80, 'compositor', {}, 5)];
  assert.deepEqual(presentedWindowDrag(trace), { all: 2, unpresented: 1, count: 1, p95: .057, max: .057 });
  const forked = trace.map(entry => entry.args.frame_reporter ? { ...entry, args: { frame_reporter: { ...entry.args.frame_reporter, state: 'STATE_PRESENTED_PARTIAL' } } } : entry);
  const nextDisplay = [...pair('PipelineReporter', 6, 120, 'later', { frame_reporter: { frame_source: 3, frame_sequence: 18, surface_frame_trace_id: surfaceID, display_trace_id: '72', state: 'STATE_PRESENTED_ALL' } }, 5), ...pair('SubmitCompositorFrameToPresentationCompositorFrame', 90, 120, 'later', {}, 5)];
  assert.equal(presentedWindowDrag([...forked, ...nextDisplay]).count, 0, 'a later display did not aggregate this surface');
  const completedDisplay = [...pair('PipelineReporter', 4, 80, 'prior', { frame_reporter: { frame_source: 3, frame_sequence: 16, surface_frame_trace_id: 'older', display_trace_id: '71', state: 'STATE_PRESENTED_ALL' } }, 5), ...pair('SubmitCompositorFrameToPresentationCompositorFrame', 54, 80, 'prior', {}, 5)];
  assert.deepEqual(presentedWindowDrag([...forked, ...nextDisplay, ...completedDisplay]), presentedWindowDrag(trace));
  assert.equal(presentedWindowDrag(trace.filter(entry => entry.name !== 'Display::FrameDisplayed')).count, 0);
  for (const name of ['EventDispatch', 'flower.drag.input.2', 'Graphics.Pipeline', 'ProxyMain::BeginMainFrame::commit', 'SubmitCompositorFrameToPresentationCompositorFrame']) {
    assert.equal(presentedWindowDrag(trace.filter(entry => entry.name !== name)).count, 0, name);
  }
  for (const replace of [entry => ({ ...entry, pid: 9 }), entry => ({ ...entry, args: { main_frame_pipeline: { ...entry.args.main_frame_pipeline, main_frame_id: '9233997529979641711' } } }),
    entry => ({ ...entry, args: { main_frame_pipeline: { ...entry.args.main_frame_pipeline, last_begin_frame_id_during_first_draw: { ...frameID, source_id: 4 } } } })]) {
    assert.equal(presentedWindowDrag(trace.map(entry => entry.name === 'MainFrame.Draw' ? replace(entry) : entry)).count, 0);
  }
  assert.equal(presentedWindowDrag(trace.map(entry => entry.name === 'flower.drag.transform.2' ? { ...entry, ts: 47 } : entry)).count, 0);
});
test('scope covers projection, transports, host widgets, published locks and gate mutations', () => {
  for (const file of ['internal/flower_ui/src/FlowerSurface.tsx','internal/ai/flower_live_stream.go','internal/envapp/ui_src/pnpm-lock.yaml','desktop/pnpm-lock.yaml','go.mod','go.sum','.node-version','scripts/qualify_flower_content.mjs','.githooks/pre-push']) assert.ok(longThreadAffected(file), file);
  assert.equal(longThreadAffected('README.md'), false);
  assert.equal(affected(['--staged'], () => ({ status: 0, stdout: 'go.sum\0' })), true);
  assert.throws(() => affected(['--staged'], () => ({ status: 1 })));
  assert.throws(() => affected(['--skip-performance']));
});
test('runner requires installed suites and propagates missing tools, signals and failed tests', () => {
  for (const result of [{ status: 1 }, { status: null }, { error: new Error('missing executable') }]) assert.throws(() => runGate({ execute: () => result, exists: () => true }));
  assert.throws(() => runGate({ execute: () => ({ status: 0 }), exists: () => false }));
  const calls = []; runGate({ execute: (_command, args) => { calls.push(args); return { status: 0 }; }, exists: () => true });
  assert.ok(calls.some(args => args.includes('scripts/qualify_flower_long_thread.mjs')));
  assert.ok(calls.some(args => args.includes('scripts/check_flower_reply_publication.mjs')));
  assert.ok(calls.some(args => args.includes('vitest.browser.config.ts')));
  const browserCalls = calls.filter(args => args.includes('vitest.browser.config.ts'));
  assert.deepEqual(browserCalls.flatMap(args => args.filter(value => value.startsWith('src/ui/'))), browserTests.map(file => 'src/ui/' + file));
  assert.ok(browserCalls.every(args => args.filter(value => value.startsWith('src/ui/')).length <= 5));
  for (const file of fastTests) assert.ok(existsSync(new URL('../internal/flower_ui/src/' + file, import.meta.url)), file);
  for (const file of browserTests) assert.ok(existsSync(new URL('../internal/envapp/ui_src/src/ui/' + file, import.meta.url)), file);
});
test('keeps inspected details in the fast and browser regressions', () => {
  for (const file of ['activityFieldReader.test.ts', 'activityTextWindow.test.ts', 'flowerScrollTail.test.ts']) assert.ok(fastTests.includes(file), file);
  for (const suite of ['activityFieldPresentation', 'ActivityFieldText', 'ActivityFieldRows', 'FlowerSurface.readingSequence',
    'FlowerSurface.thinkingDisclosure', 'FlowerSurface.goal', 'FlowerSurface.activityFields']) {
    assert.ok(browserTests.includes(suite + '.browser.test.tsx'), suite);
  }
});
test('requires the actual publication qualification, not a green package with a skipped browser', () => {
  assertPublicationPassed('--- PASS: TestServerFlowerDraftPublicationInBrowser (1.23s)\nPASS');
  assert.throws(() => assertPublicationPassed('--- PASS: TestServerFlowerDraftPublicationInBrowser (1.23s)\nPASS', 'TestServerFlowerFoldedToolsInBrowser'));
  assert.throws(() => assertPublicationPassed('--- SKIP: TestServerFlowerDraftPublicationInBrowser (0.00s)\nPASS'));
  assert.throws(() => assertPublicationPassed('--- PASS: TestServerFlowerDraftPublicationInBrowserOther (0.02s)\nPASS'));
  assert.throws(() => assertPublicationPassed('ok\tappserver [no tests to run]'));
});
test('Redi Electron qualification launches with the Chromium sandbox enabled', () => {
  for (const name of ['qualify_flower_cpu', 'check_flower_thread_switch', 'qualify_flower_long_thread', 'qualify_flower_thread_open']) {
    assert.match(read(`scripts/${name}.mjs`), /session\.launchElectron\(electron, \{\s*chromiumSandbox: true\b/u, name);
  }
});
test('long-thread qualification stays explicit and retains complete native-input evidence', () => {
  const manifest = JSON.parse(read('scripts/local_gate_groups.json'));
  for (const groups of Object.values(manifest.profiles)) {
    assert.ok(groups.every(group => !group.startsWith('flower-long-thread')));
  }
  assert.ok(manifest.groups.every(group => !group.id.startsWith('flower-long-thread')
    && !group.command.some(value => /flower[_-]long[_-]thread/u.test(value))));
  for (const file of ['.githooks/pre-commit', '.githooks/pre-push', 'scripts/local_gate_commit_checks.sh',
    'scripts/check_quick_ci.sh', 'scripts/check_final_integration.sh']) {
    assert.doesNotMatch(read(file), /flower[_-]long[_-]thread/u, file);
  }
  const runner = read('scripts/qualify_flower_long_thread.mjs');
  assert.match(runner, /assertLongThread\(report\)/u);
  const lastDrag = runner.indexOf("await sample('repeat')");
  const stopGeneration = runner.indexOf("await api('stop')", lastDrag);
  assert.ok(lastDrag >= 0 && stopGeneration > lastDrag && runner.indexOf('dragTraceEvents(') > stopGeneration,
    'Decode compositor traces only after all input samples and generation have ended');
  assert.match(runner, /nativeWindow[.]evaluate[(]window => window[.]setIgnoreMouseEvents[(]true[)][)]/u);
  assert.ok(runner.indexOf("const before = await api('stats')") < runner.indexOf("type: 'mousePressed'"));
  assert.doesNotMatch(runner, /page[.]mouse[.](?:down|up)/u);
  assert.doesNotMatch(runner, /timestamp:/u);
  assert.match(runner, /await session.run\(/u);
  assert.doesNotMatch(runner, /--ref|headless: true|--candidate-gates/u);
});
