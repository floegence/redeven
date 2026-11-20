import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateThreadSwitch } from './flower_thread_switch_contract.mjs';
const valid = () => ({ errors: [], samples: Array.from({ length: 21 }, (_, i) => ({ cold: i === 0, ms: 150, trusted: true, correct: true })), editReads: [{ ms: 60, exact: true }], rapidSwitch: { correct: true, draftPreserved: true } });
test('cold opening allows 500 ms but rejects any slower opening', () => {
 const report = valid();
 report.samples[0].ms = 500;
 assert.deepEqual(evaluateThreadSwitch(report).failures, []);
 report.samples.push({ ...report.samples[0], ms: 500.1 });
 assert.deepEqual(evaluateThreadSwitch(report).failures, ['cold opening budget']);
});
test('warm switching requires P95 strictly below 250 ms', () => {
 const report = valid();
 report.samples[20].ms = 300;
 for (const ms of [249.9, 250, 250.1]) {
   report.samples[19].ms = ms;
   const result = evaluateThreadSwitch(report);
   assert.equal(result.warm.p95, ms);
   assert.deepEqual(result.failures, ms < 250 ? [] : ['warm switching P95 budget']);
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
 const fixture = readFileSync(new URL('../internal/flower_ui/testing/compaction/main.tsx', import.meta.url), 'utf8');
 assert.ok(fixture.includes('prepareMessageEdit:')); assert.ok(fixture.includes("api('message_edit'"));
});
