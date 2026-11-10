// @vitest-environment jsdom
import { createRoot, createSignal } from 'solid-js';
import { expect, it } from 'vitest';
import { compareMarketItems, createMarketOrder, type SortEvidence } from './adoption';

const count = (total: number, recent: number) => ({ total, recent, started_at: 1, sampled_at: 2 });
it('orders recent and cumulative adoption independently with deterministic unknowns', () => {
  const a = { id: 'a', name: 'Alpha', adoption: count(100, 1) };
  const b = { id: 'b', name: 'Beta', adoption: count(10, 8) };
  const unknown = { id: 'c', name: 'Gamma' };
  expect([a, unknown, b].sort((a, b) => compareMarketItems(a, b, 'popular')).map(x => x.id)).toEqual(['b', 'a', 'c']);
  expect([b, a, unknown].sort((a, b) => compareMarketItems(a, b, 'total')).map(x => x.id)).toEqual(['a', 'b', 'c']);
  expect(compareMarketItems({ ...a, updatedAt: '2026-01-01' }, { ...b, updatedAt: '2026-02-01' }, 'updated')).toBeGreaterThan(0);
});
it('retains ordering during passive refresh and reorders on explicit intent', () => createRoot(dispose => {
  const [items, setItems] = createSignal<SortEvidence[]>([]);
  const [revision, setRevision] = createSignal('first');
  const ordered = createMarketOrder(items, x => x, () => 'popular', revision, () => 'environment');
  expect(ordered()).toEqual([]);
  setItems([{ id: 'a', name: 'A', adoption: count(10, 1) }, { id: 'b', name: 'B', adoption: count(10, 5) }]);
  expect(ordered().map(x => x.id)).toEqual(['b', 'a']);
  setItems([{ id: 'a', name: 'A', adoption: count(100, 99) }, { id: 'b', name: 'B', adoption: count(10, 5) }]);
  expect(ordered().map(x => x.id)).toEqual(['b', 'a']);
  expect(ordered()[1].adoption?.recent).toBe(99);
  setRevision('refresh');
  expect(ordered().map(x => x.id)).toEqual(['a', 'b']);
  dispose();
}));
it('keeps same-named identities distinct and resets ranking for another environment', () => createRoot(dispose => {
  const [scope, setScope] = createSignal({});
  const [items, setItems] = createSignal<SortEvidence[]>([
    { id: 'community:a', name: 'Same name', adoption: count(10, 1) },
    { id: 'official:b', name: 'Same name', adoption: count(10, 5) },
  ]);
  const ordered = createMarketOrder(items, x => x, () => 'popular', () => 'first', scope);
  expect(ordered().map(x => x.id)).toEqual(['official:b', 'community:a']);
  setItems([
    { id: 'community:a', name: 'Same name', adoption: count(100, 99) },
    { id: 'official:b', name: 'Same name', adoption: count(10, 5) },
  ]);
  expect(ordered().map(x => x.id)).toEqual(['official:b', 'community:a']);
  setScope({});
  expect(ordered().map(x => x.id)).toEqual(['community:a', 'official:b']);
  dispose();
}));
