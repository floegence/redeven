import { batch, createEffect, createSignal, on, onCleanup } from 'solid-js';
import type { SeriesHints } from './sheetSignals';
import { createClientId } from '../utils/clientId';
import type { DocsWorkspace, EditTarget, Label, Snapshot, Span } from './workspace';
import type { Exchange, ReviewPart } from './documentText';

export type WritingSession = {
  base: Snapshot;
  target: EditTarget;
  resume: boolean;
  editor: 'source' | 'rich';
  capture: (whole: boolean, range?: Span) => EditTarget | undefined;
};
export type SheetSession = { base: Snapshot; selection: string; resume: boolean; editor: 'cells' };
export type BoardSession = {
  base: Snapshot;
  editor: 'dashboard';
  resume: boolean;
  sources: { id: string; grant?: string; revision: number }[];
};
type Thread = Span & {
  id: string;
  revision: number;
  kind: 'body' | 'source' | 'rich' | 'cells' | 'dashboard';
  selection?: string;
  total: number;
};
export type ThreadSummary = Pick<Thread, 'id' | 'revision' | 'kind' | 'total'> & { updated: number; preview: string };
type Page = Thread & { first: number; passage: string; turns: Exchange[]; parts?: ReviewPart[] };
type Result =
  | { unchanged: true }
  | { edits: string }
  | { answer: string }
  | { markdown: string; parts: ReviewPart[] | null };

// Keep the editor target local. Only the server can append a completed pair,
// and only against the exact saved revision, range and conversation length.
export function createWriting(
  w: DocsWorkspace,
  session: WritingSession | SheetSession | BoardSession,
  open: () => boolean,
  removed: () => void,
  hasDraft: () => boolean,
) {
  let base = session.base;
  const target = 'target' in session ? session.target : undefined;
  const path = '/' + base.id + '/writing';
  const lifetime = new AbortController();
  const [thread, setThread] = createSignal<Thread>({
    id: createClientId(),
    revision: base.revision,
    kind: session.editor === 'cells' || session.editor === 'dashboard' || target?.range ? session.editor : 'body',
    start: target?.range?.start ?? 0,
    end: target?.range?.end ?? 0,
    selection: session.editor === 'cells' ? session.selection : target?.selection,
    total: 0,
  });
  const [items, setItems] = createSignal<ThreadSummary[]>([]);
  const [attached, setAttached] = createSignal<EditTarget | undefined>(target);
  const [turns, setTurns] = createSignal<Exchange[]>([]);
  const [parts, setParts] = createSignal<ReviewPart[]>([]);
  const [first, setFirst] = createSignal(1);
  const [passage, setPassage] = createSignal(target?.selection ?? base.markdown);
  const [loading, setLoading] = createSignal(session.resume);
  const [failure, setFailure] = createSignal<Label>();
  const [syncing, setSyncing] = createSignal(false);
  let serial = 0;
  let resume = session.resume;
  let followLatest = session.resume;
  let sending = false;
  const current = (token: number) => token === serial && !lifetime.signal.aborted;
  function capture(page: Page) {
    if (!('capture' in session) || page.revision !== base.revision || w.head() !== base || w.dirty()) return;
    if (page.kind === 'body') return session.capture(true);
    if (page.kind !== session.editor) return;
    try {
      const exact = session.capture(false, { start: page.start, end: page.end });
      if (exact?.selection === page.selection) return exact;
    } catch {
      return;
    }
  }
  async function load(id: string, token: number, automatic = false) {
    const page = await w.request<Page>(path + '/' + id, 'GET', undefined, lifetime.signal);
    if (!current(token) || (automatic && hasDraft())) return;
    const { revision, total, kind, start, end, selection } = page;
    batch(() => {
      setThread({ id, revision, total, kind, start, end, selection });
      setAttached(capture(page));
      setPassage(page.passage);
      setTurns(page.turns);
      setParts(page.parts ?? []);
      setFirst(page.first);
    });
  }
  async function refresh() {
    if (sending || syncing() || !open() || lifetime.signal.aborted) return;
    const token = ++serial;
    try {
      const rows = await w.request<ThreadSummary[]>(path, 'GET', undefined, lifetime.signal);
      if (!current(token)) return;
      setItems(rows);
      setFailure();
      const v = thread();
      if (resume || (followLatest && v.total === 0 && !hasDraft())) {
        const latest = rows.find(
          (item) => item.revision === base.revision && (item.kind === 'body' || item.kind === session.editor),
        );
        if (latest) {
          setLoading(true);
          await load(latest.id, token, true);
        }
        if (current(token)) resume = false;
      } else if (v.total > 0) {
        const match = rows.find((item) => item.id === v.id);
        if (!match) {
          if (hasDraft()) {
            batch(() => {
              setAttached(undefined);
              setTurns([]);
              setParts([]);
              setFirst(1);
              setPassage('');
            });
          } else removed();
          return;
        }
        if (match.total > v.total) {
          setLoading(true);
          await load(v.id, token);
        }
      }
    } catch {
      if (current(token)) setFailure('failed');
    } finally {
      if (current(token)) setLoading(false);
    }
  }
  createEffect(on([w.library, open], () => void refresh()));
  onCleanup(() => lifetime.abort());
  async function modify(action: (token: number) => Promise<void>) {
    if (syncing() || sending || loading()) return false;
    const token = ++serial;
    setSyncing(true);
    setFailure();
    resume = false;
    try {
      await action(token);
      return current(token);
    } catch {
      if (current(token)) setFailure('failed');
      return false;
    } finally {
      setSyncing(false);
      if (current(token) && !failure()) void refresh();
    }
  }
  async function earlier() {
    const v = thread();
    const cursor = first();
    return modify(async (token) => {
      const page = await w.request<Page>(path + '/' + v.id + '/' + cursor, 'GET', undefined, lifetime.signal);
      if (current(token))
        batch(() => {
          setTurns([...page.turns, ...turns()]);
          setFirst(page.first);
        });
    });
  }
  function remove(item: ThreadSummary) {
    return modify(async (token) => {
      await w.request(path + '/' + item.id + '/' + item.total, 'DELETE', undefined, lifetime.signal);
      if (!current(token)) return;
      setItems(items().filter((x) => x.id !== item.id));
      if (thread().id === item.id) removed();
    });
  }
  // A new whole-document draft can follow saves. Existing exchanges and
  // selections always keep their exact revision until the user detaches them.
  function resetContext(selection?: EditTarget) {
    const next = w.head();
    if (
      !('capture' in session) ||
      !next ||
      next.id !== base.id ||
      next.grant !== base.grant ||
      w.remote() ||
      w.dirty() ||
      !w.editable() ||
      sending ||
      syncing() ||
      lifetime.signal.aborted
    )
      return false;
    const nextTarget = selection ?? session.capture(true);
    if (!nextTarget || (selection && (!selection.range || !selection.selection))) return false;
    serial++;
    resume = false;
    followLatest = false;
    base = next;
    batch(() => {
      setThread({
        id: createClientId(),
        kind: nextTarget.range ? session.editor : 'body',
        revision: next.revision,
        start: nextTarget.range?.start ?? 0,
        end: nextTarget.range?.end ?? 0,
        selection: nextTarget.selection,
        total: 0,
      });
      setAttached(nextTarget);
      setPassage(nextTarget.selection ?? next.markdown);
      setTurns([]);
      setFirst(1);
      setParts([]);
      setLoading(false);
      setFailure();
    });
    return true;
  }
  async function send(
    message: string,
    ask: boolean,
    signal: AbortSignal,
    cells?: {
      results: Record<string, string>;
      formulas: boolean;
      chart?: boolean;
      pivot?: boolean;
      clean?: boolean;
      signals?: SeriesHints;
    },
  ) {
    const v = thread();
    sending = true;
    resume = false;
    serial++;
    try {
      const data: Result =
        session.editor === 'dashboard'
          ? await w.request<{ edits: string }>(
              '/' + base.id + '/dashboard',
              'POST',
              { revision: v.revision, request: message, thread: v, grant: base.grant, sources: session.sources },
              signal,
            )
          : await w.request<Result>(
              '/' + base.id + '/suggest',
              'POST',
              {
                revision: v.revision,
                request: message,
                ...('capture' in session ? { auto: true } : { ask }),
                thread: v,
                ...(cells ? { ...cells, grant: base.grant } : {}),
              },
              signal,
            );
      if (signal.aborted || lifetime.signal.aborted) return;
      if ('unchanged' in data) return 'unchanged' as const;
      const reply = 'answer' in data ? data.answer : 'edits' in data ? data.edits : data.markdown;
      batch(() => {
        setThread({ ...v, total: v.total + 1 });
        setTurns([...turns(), { request: message, ask: 'answer' in data, reply }]);
        if ('markdown' in data) setParts(data.parts ?? []);
      });
    } finally {
      sending = false;
      void refresh();
    }
  }
  return {
    items,
    thread,
    turns,
    parts,
    first,
    passage,
    attached,
    send,
    resetContext,
    earlier,
    remove,
    loading,
    syncing,
    failure,
    refresh,
    choose: (id: string) => modify((token) => load(id, token)),
  };
}
