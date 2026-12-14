import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateThreadSwitch } from './flower_thread_switch_contract.mjs';
import { assertClosedHistory, assertStableTraversal } from './flower_closed_history_qualification.mjs';
import { runInNewContext } from 'node:vm';
import { canonicalTailTarget, measureFlowerSelection } from './flower_thread_switch_collector.mjs';
async function measureFrames(states) {
 const id = 'thread', key = { kind: 'process', id: 'process' };
 const bounds = { top: 0, bottom: 100, left: 0, right: 100, height: 100, width: 100 };
 let state, click, frame, now = 0;
 const body = { getBoundingClientRect: () => bounds, checkVisibility: () => state.readable, closest: () => null };
 const transcript = { getBoundingClientRect: () => bounds, querySelector: () => ({ querySelectorAll: () => [body] }) };
 const main = { getAttribute: name => ({ 'data-flower-selected-thread-id': state.wrong ? 'other' : id, 'data-flower-selected-thread-loading': String(!!state.loading) })[name],
   querySelector: selector => ({ '.flower-composer textarea': { ...body, checkVisibility: () => true, readOnly: !state.interactive }, '.flower-chat-transcript': transcript })[selector] };
 const performance = { now: () => now };
 const browser = { window: { innerWidth: 100, innerHeight: 100 }, performance, NodeFilter: { SHOW_TEXT: 4 }, CSS: { escape: value => value }, requestAnimationFrame: callback => { frame = callback; },
   document: { addEventListener: (_, listener) => { click = listener; }, removeEventListener() {}, querySelector: () => main,
     createTreeWalker: () => ({ nextNode: () => ({ nodeValue: 'Completed' }) }), createRange: () => ({ selectNodeContents() {}, getClientRects: () => [bounds] }) } };
 const page = { evaluate: (callback, input) => runInNewContext(`(${callback})(input)`, { ...browser, input }),
   locator: () => ({ scrollIntoViewIfNeeded() {}, click: () => click({ timeStamp: performance.now(), isTrusted: true, target: { closest: () => ({ getAttribute: () => id }) } }) }),
   waitForResponse: accepts => {
     const response = { ok: () => true, url: () => `http://localhost/fixture?op=history&id=${id}`, request: () => ({ postDataJSON: () => ({ reading_tail: true }) }),
       json: () => ({ window: { reading_page: { thread_id: id, parent: { kind: '', id: '' }, nodes: [{ key, turn_id: 'turn' }], turns: { turn: { outcome: 'completed' } } } } }) };
     assert.ok(accepts(response));
     return response;
   },
   waitForFunction: () => {
     for (state of states) {
       assert.equal(browser.window.switchSample, undefined);
       now += 10;
       frame();
     }
   } };
 return measureFlowerSelection(page, id, 'canonical-tail');
}
test('editor interactivity and visible text are independently timed in either order', async () => {
 const both = { interactive: true, readable: true };
 for (const interactive of [true, false]) {
   const sample = await measureFrames([{ ...both, wrong: true }, { interactive, readable: !interactive }, both, both, both]);
   assert.equal(sample.firstInteractiveMs, interactive ? 20 : 30);
   assert.equal(sample.firstReadableMs, interactive ? 30 : 20);
   assert.equal(sample.firstContentMs, sample.firstReadableMs);
   assert.equal(sample.firstJointReadyMs, 30);
   assert.equal(sample.ms, 50);
 }
});
test('a transient ready frame cannot start the final stable sequence', async () => {
 const both = { interactive: true, readable: true };
 const sample = await measureFrames([both, { ...both, loading: true }, both, { interactive: true }, both, both, both]);
 assert.deepEqual([sample.firstInteractiveMs, sample.firstReadableMs, sample.firstJointReadyMs, sample.ms], [10, 10, 50, 70]);
 assert.equal(sample.correct, true); assert.equal(sample.presentation, 'closed-process'); assert.equal(sample.firstReplyMs, undefined);
});
test('canonical presentation distinguishes final reply text from an ended process header', () => {
 const process = { key: { kind: 'process', id: 'segment' }, turn_id: 'turn' };
 const reply = { key: { kind: 'item', id: 'reply' }, item: { kind: 'assistant' } };
 const root = { parent: { kind: '', id: '' }, turns: { turn: { outcome: 'completed' } } };
 assert.deepEqual(canonicalTailTarget({ ...root, nodes: [process, reply] }), { kind: 'assistant', key: reply.key });
 assert.deepEqual(canonicalTailTarget({ ...root, nodes: [reply, process] }), { kind: 'closed-process', key: process.key });
 assert.throws(() => canonicalTailTarget({ ...root, turns: {}, nodes: [process] }));
 assert.throws(() => canonicalTailTarget({ ...root, parent: process.key, nodes: [reply] }));
});
test('a reader opening an interrupted turn must see its actual progress even beyond the root page', () => {
 const progress = { kind: 'item', id: 'last-readable-progress' };
 const root = { parent: { kind: '', id: '' }, nodes: [{ key: { kind: 'process', id: 'another-turn' }, turn_id: 'another-turn' }], turns: { 'another-turn': { outcome: 'completed' } } };
 const current = { activity: 'idle', last_outcome: 'interrupted', turn_id: 'stopped', run_id: 'run' };
 assert.deepEqual(canonicalTailTarget(root, current, { latest_assistant_item_id: progress.id, has_final_text: false }), { key: progress, kind: 'assistant' });
});
test('a child prefetch, a transient disclosure or a one-frame layout jump fails closed history', () => {
 const sample = { frames: 260, turns: 22, rootPages: 2, pages: {count: 2, p95: 30}, responseBytes: 20480, expanded: 0, children: 0, details: 0, flatReads: 0, pairedFrames: 240, proseFrames: 130, lostText: 0, maxSpacingDrift: 0.5, maxInputDrift: 0, settledFrames: 25, maxSettledDrift: 0 };
 assert.doesNotThrow(() => assertClosedHistory(sample));
 const singlePage = { ...sample, rootPages: 0, pages: { count: 0, p95: null }, responseBytes: 0, reachedStart: true, openingComplete: true };
 assert.doesNotThrow(() => assertStableTraversal(singlePage));
 assert.throws(() => assertStableTraversal({ ...singlePage, openingComplete: false }));
 assert.throws(() => assertStableTraversal({ ...singlePage, reachedStart: false }));
 assert.throws(() => assertClosedHistory(singlePage));
 for (const change of [{children: 1}, {expanded: 1}, {details: 1}, {flatReads: 1}, {maxSpacingDrift: 1.5}, {maxInputDrift: 2758}, {maxSettledDrift: 2}, {turns: 19}, {rootPages: 0}, {pairedFrames: 0}, {proseFrames: 0}, {lostText: 1}, {settledFrames: 0}]) {
   assert.throws(() => assertClosedHistory({ ...sample, ...change }));
 }
});
const valid = () => ({ errors: [], samples: Array.from({ length: 21 }, (_, i) => ({ id: i % 2 ? 'history-a' : 'history-b', presentation: 'assistant', firstReplyMs: 25, firstContentMs: 25, firstReadableMs: 25, firstInteractiveMs: 15, firstJointReadyMs: 25, cold: i === 0, ms: 60, trusted: true, correct: true })), editRequests: 1, editReads: [{ ms: 60, exact: true }], rapidSwitch: { correct: true, draftPreserved: true } });
test('cold and warm gates require both clocks, bounded by the start of the stable sequence', () => {
 for (const index of [0, 1]) for (const key of ['firstReadableMs', 'firstInteractiveMs', 'firstJointReadyMs']) {
   for (const invalid of [undefined, NaN, Infinity, -1, key === 'firstJointReadyMs' ? 61 : 26]) {
     const report = valid(); report.samples[index][key] = invalid;
     assert.equal(evaluateThreadSwitch(report).passed, false);
   }
 }
 const report = valid();
 report.samples[1].firstJointReadyMs = 50.1;
 assert.equal(evaluateThreadSwitch(report).passed, false);
});
test('switching fails when mounting a row reads an extra draft', () => {
 assert.deepEqual(evaluateThreadSwitch({ ...valid(), editRequests: 2 }).failures, ['unsolicited editing draft read']);
});
test('a ready composer without visible reply text cannot qualify a history switch', () => {
 for (const evidence of [undefined, -1, NaN, 151]) {
   const report = valid(); report.samples[1].firstReplyMs = evidence;
   assert.equal(evaluateThreadSwitch(report).passed, false);
 }
});
test('a closed canonical turn requires its visible heading and keeps reply timing exclusive to prose', () => {
 const report = valid();
 report.samples[1] = { ...report.samples[1], presentation: 'closed-process', firstReadableMs: 24, firstContentMs: 24, firstReplyMs: undefined };
 assert.equal(evaluateThreadSwitch(report).passed, true);
 for (const value of [undefined, 26, NaN]) {
   report.samples[1].firstContentMs = value;
   assert.equal(evaluateThreadSwitch(report).passed, false);
 }
});
test('navigating to the empty fixture control cannot replace a warm history sample', () => {
 const report = valid(); report.emptyControlID = 'control';
 report.samples[1] = { id: 'control', cold: false, trusted: true, correct: true, firstInteractiveMs: 40, firstJointReadyMs: 40, ms: 75 };
 assert.equal(evaluateThreadSwitch(report).passed, false);
 report.samples.push({ ...report.samples[3] });
 const result = evaluateThreadSwitch(report);
 assert.equal(result.passed, true);
 assert.equal(result.warm.max, 40);
 assert.deepEqual(result.history.warm.firstInteractiveMs, { count: 20, p95: 15, max: 15 });
 assert.deepEqual(result.history.warm.firstReadableMs, { count: 20, p95: 25, max: 25 });
 assert.deepEqual(result.history.cold.stableThreeFramesMs, { count: 1, p95: 60, max: 60 });
 report.samples[1].firstJointReadyMs = 50.1;
 assert.equal(evaluateThreadSwitch(report).passed, false);
});
test('cold opening allows 500 ms but rejects any slower opening', () => {
 const report = valid();
 report.samples[0].ms = 500;
 assert.deepEqual(evaluateThreadSwitch(report).failures, []);
 report.samples.push({ ...report.samples[0], ms: 500.1 });
 assert.deepEqual(evaluateThreadSwitch(report).failures, ['cold opening budget']);
});
test('one warm switch above 50 ms fails even when P95 passes', () => {
 const report = valid();
 for (const ms of [49.9, 50, 50.1]) {
   report.samples[20].firstInteractiveMs = report.samples[20].firstJointReadyMs = ms;
   const result = evaluateThreadSwitch(report);
   assert.equal(result.warm.p95, 25);
   assert.equal(result.warm.max, ms);
   assert.deepEqual(result.failures, ms <= 50 ? [] : ['warm switching maximum budget']);
 }
});
test('opening and switching gate rejects latency, missing evidence and lost state', () => {
 assert.equal(evaluateThreadSwitch(valid()).passed, true);
 for (const change of [r => r.samples[0].ms = 2000, r => r.samples[1].trusted = false, r => r.samples[1].correct = false,
  r => r.samples.splice(1), r => r.samples.forEach(s => s.ms = 600), r => r.editReads[0].ms = 2000,
  r => r.editReads[0].exact = false, r => r.editReads = [], r => r.errors.push('sync'), r => r.rapidSwitch.draftPreserved = false]) {
   const report = valid(); change(report); assert.equal(evaluateThreadSwitch(report).passed, false);
 }
});
test('explicit long-thread gate includes maintained switching acceptance', () => {
 const source = readFileSync(new URL('./check_flower_long_thread.mjs', import.meta.url), 'utf8');
 assert.ok(source.includes("run(['scripts/check_flower_thread_switch.mjs'])"));
 assert.ok(source.includes("'scripts/flower_thread_switch_contract.test.mjs'"));
 const fixture = readFileSync(new URL('../internal/flower_ui/testing/compaction/main.tsx', import.meta.url), 'utf8');
 assert.ok(fixture.includes('prepareMessageEdit:')); assert.ok(fixture.includes("api('message_edit'"));
});
