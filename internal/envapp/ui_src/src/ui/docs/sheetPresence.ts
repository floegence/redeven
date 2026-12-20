import { createEffect, createMemo, onCleanup } from 'solid-js';
import { position } from './workbook';
import type { DocsWorkspace } from './workspace';
import type { Cursor } from './collaboration';

// One in-flight request per editor. Collapse drag events to the latest
// selection, including a clear when the acknowledged book becomes stale.
export function sheetPresence(w: DocsWorkspace, visible: () => boolean, scope: () => string) {
  const joined = createMemo(() => visible() && !!w.roster()?.peers.length && !w.head()?.archived);
  let queued: Cursor | undefined,
    timer: number | undefined,
    sending = false,
    closed = false;
  const id = w.head()!.id;
  function schedule() {
    if (!closed && !sending && timer === undefined) timer = window.setTimeout(() => void send(), 85);
  }
  async function send() {
    timer = undefined;
    const next = queued;
    if (!next) return;
    queued = undefined;
    sending = true;
    try {
      await w.cursor(id, next);
    } catch {
      /* A reconnect or new selection publishes again. */
    } finally {
      sending = false;
      if (queued) schedule();
    }
  }
  const selection = createMemo(() =>
    joined() &&
    !w.dirty() &&
    !w.remote() &&
    !w.composing() &&
    w.head()?.workbook?.sheets.some((t) => scope().startsWith(t.id + '!'))
      ? scope()
      : undefined,
  );
  createEffect(() => {
    if (!joined()) {
      queued = undefined;
      return;
    }
    const cells = selection();
    queued = { start: 0, end: 0, revision: cells ? w.head()!.revision : 0, cells };
    schedule();
  });
  onCleanup(() => {
    closed = true;
    clearTimeout(timer);
  });
  return createMemo(() => {
    const revision = w.head()?.revision;
    return (w.roster()?.peers ?? []).flatMap((peer) => {
      const cursor = peer.cursor;
      if (!cursor?.cells || cursor.revision !== revision || w.remote()) return [];
      const [tab, area] = cursor.cells.split('!');
      const [a, b] = area.split(':').map(position);
      return a && b ? [{ peer, tab, area, a, b }] : [];
    });
  });
}
