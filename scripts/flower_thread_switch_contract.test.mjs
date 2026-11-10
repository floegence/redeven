import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateThreadSwitch } from './flower_thread_switch_contract.mjs';
const valid = () => ({ errors: [], samples: Array.from({ length: 21 }, (_, i) => ({ cold: i === 0, ms: 150, trusted: true, correct: true })), editReads: [{ ms: 60, exact: true }], rapidSwitch: { correct: true, draftPreserved: true } });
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
