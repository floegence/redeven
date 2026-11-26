import assert from 'node:assert/strict';
import test from 'node:test';
import { assertHistoryTraversal, historyGapCoverage } from './flower_history_qualification_contract.mjs';

test('detects a partial screen of contiguous history gaps without counting natural whitespace', () => {
  const gaps = Array.from({ length: 16 }, (_, index) => [77 + index * 44, 121 + index * 44]);
  const frame = { height: 757, gaps };
  assert.deepEqual(historyGapCoverage([0, 120, 180].map(at => ({ ...frame, at }))), { peak: 680 / 757, longestMs: 180 });
  assert.deepEqual(historyGapCoverage([{ ...frame, at: 0 }, { height: 757, gaps: [], at: 110 }, { ...frame, at: 180 }]), { peak: 680 / 757, longestMs: 0 });
});

const traversal = () => Array.from({ length: 20 }, (_, index) => ({
  ordinal: index < 10 ? 1 : 5, visibleOrdinals: index < 10 ? [1, 2, 3, 4] : [5, 6, 7, 8],
}));
test('counts short canonical items visible between viewport-leading messages', () => {
  assert.equal(assertHistoryTraversal(traversal(), 1, 20).distinctVisibleItems, 8);
  assert.equal(assertHistoryTraversal(traversal().reverse(), -1, 20).distinctVisibleItems, 8);
});
test('rejects alternating windows with insufficient canonical coverage', () => {
  const steps = Array.from({ length: 20 }, (_, index) => ({ ordinal: index % 2, visibleOrdinals: [index % 2] }));
  assert.throws(() => assertHistoryTraversal(steps, 1, 20), /alternating windows/);
});
test('keeps the eight-item coverage threshold', () => {
  const steps = traversal().map(step => ({ ...step, visibleOrdinals: step.visibleOrdinals.filter(id => id < 8) }));
  assert.throws(() => assertHistoryTraversal(steps, 1, 20), /alternating windows/);
});
test('rejects reverse traversal despite broad visible coverage', () => {
  assert.throws(() => assertHistoryTraversal(traversal().reverse(), 1, 20), /requested direction/);
});
test('rejects missing positions and canonical identities', () => {
  assert.throws(() => assertHistoryTraversal(traversal().slice(1), 1, 20), /must be sampled/);
  const steps = traversal(); steps[3].ordinal = undefined;
  assert.throws(() => assertHistoryTraversal(steps, 1, 20), /canonical identity/);
});
