import { createSignal, createEffect, createMemo, onCleanup } from 'solid-js';
import type { DocsWorkspace, Snapshot } from './workspace';
// One in-flight request per workbook in an editor. A metadata change drops
// all previous values synchronously, including on revoke, archive and reconnect.
export function liveSource(w: DocsWorkspace, id: () => string, dashboard = false) {
  const authority = createMemo(
    () => {
      const row = w.library().find((r) => r.id === id());
      return !w.offline() && row && (dashboard ? row.dashboard : row.spreadsheet) && !row.archived
        ? [row.id, row.revision, row.grant ?? '']
        : undefined;
    },
    undefined,
    { equals: (a, b) => a === b || (!!a && !!b && a.every((v, i) => v === b[i])) },
  );
  const [attempt, retry] = createSignal(0);
  const [snapshot, setSnapshot] = createSignal<Snapshot>(),
    [failed, fail] = createSignal(false);
  createEffect(() => {
    const key = authority();
    attempt();
    setSnapshot();
    fail(!key);
    if (!key) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void w
      .request<Snapshot>('/' + key[0], 'GET', undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (
          result.id === key[0] &&
          result.revision === key[1] &&
          (result.grant ?? '') === key[2] &&
          (dashboard ? result.board : result.workbook) &&
          !result.archived
        )
          setSnapshot(result);
        else fail(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
  });
  return { snapshot, failed, available: () => !!authority(), retry: () => retry((n) => n + 1) };
}
