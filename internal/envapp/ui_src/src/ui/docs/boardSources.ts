import { createMemo, mapArray } from 'solid-js';
import type { DocsWorkspace, Snapshot } from './workspace';
import { liveSource } from './liveSource';
import { sources, type Source } from './board';

// One read per distinct workbook. Never expose a partial join while a source is changing.
export function boardBooks(w: DocsWorkspace, ids: () => string[]) {
  const inputs = mapArray(
    () => [...new Set(ids().filter(Boolean))],
    (id) => ({ id, ...liveSource(w, () => id) }),
  );
  const snapshot = (id: string) =>
    inputs()
      .find((v) => v.id === id)
      ?.snapshot();
  const ready = createMemo(() => {
    const entries = inputs().map((v) => v.snapshot());
    return entries.length && entries.every(Boolean) ? (entries as Snapshot[]) : undefined;
  });
  const books = createMemo(() => Object.fromEntries((ready() ?? []).map((d) => [d.id, d.workbook!])));
  return {
    ready,
    snapshot,
    books,
    failed: () => inputs().some((v) => v.failed()),
    retry: () => inputs().forEach((v) => v.retry()),
  };
}
export function boardSources(w: DocsWorkspace, source: () => Source) {
  const model = boardBooks(w, () => sources(source()));
  return { ...model, snapshot: () => model.ready()?.[0] };
}
export const stamps = (docs: Snapshot[]) => docs.map(({ id, grant, revision }) => ({ id, grant, revision }));
