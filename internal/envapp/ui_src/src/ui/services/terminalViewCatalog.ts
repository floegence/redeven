import { batch, createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor } from 'solid-js';
import { splitWorkspaceItems, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';
import { type TerminalViewLayout, isTerminalViewLayout, viewSessionIds, vacateViewSessions } from './terminalViewLayout';
import type { RedevenV1Rpc } from '../protocol/redeven_v1/contract';
import type { TerminalView, TerminalViewSnapshot, TerminalViewsUpdateRequest } from '../protocol/redeven_v1/sdk/terminalViews';

type WorkspaceView = Omit<TerminalView, 'layout'> & { layout: SplitWorkspaceLayout };
type WorkspaceSnapshot = { revision: number; views: WorkspaceView[] };
type ViewDraft = Omit<WorkspaceView, 'revision' | 'createdAtMs' | 'updatedAtMs'>;

function samePaneIds(a: SplitWorkspaceLayout, b: SplitWorkspaceLayout) {
  const left = splitWorkspaceItems(a), right = splitWorkspaceItems(b);
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

// SplitWorkspace commits an in-flight pointer resize only while its starting
// layout is current. A save acknowledgement or unrelated update can replace
// every object in the snapshot even when this view is unchanged.
function sameLayout(a: TerminalViewLayout, b: TerminalViewLayout): boolean {
  if (a.id !== b.id) return false;
  if (a.type === 'pane') return b.type === 'pane' && a.empty === b.empty && a.redi_for === b.redi_for;
  return b.type === 'split' && a.axis === b.axis && a.ratio === b.ratio && sameLayout(a.first, b.first) && sameLayout(a.second, b.second);
}

/** One Environment or Project projection; per-view revisions prevent lost concurrent edits. */
export function createTerminalViewCatalog(options: {
  scope: Accessor<string>;
  projectId?: Accessor<string | undefined>;
  connected: Accessor<boolean>;
  enabled?: Accessor<boolean>;
  rpc: Pick<RedevenV1Rpc['terminal'], 'listViews' | 'updateViews' | 'onViewsChanged'>;
}) {
  const [snapshot, setSnapshot] = createSignal<WorkspaceSnapshot>({ revision: 0, views: [] });
  const [drafts, setDrafts] = createSignal<Map<string, ViewDraft | null>>(new Map());
  const [ready, setReady] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [closingSessions, setClosingSessions] = createSignal<ReadonlySet<string>>(new Set());
  const [error, setError] = createSignal<'load' | 'save' | null>(null);
  const baseRevisions = new Map<string, number>();
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const project = (source: WorkspaceSnapshot, pending: Map<string, ViewDraft | null>) => {
    const result = source.views.filter(view => pending.get(view.id) !== null).map(view => ({ ...view, ...(pending.get(view.id) ?? {}) }));
    for (const [id, draft] of pending) if (draft && !result.some(view => view.id === id)) result.push({ ...draft, revision: 0, createdAtMs: 0, updatedAtMs: 0 });
    return result;
  };
  const views = createMemo(() => project(snapshot(), drafts()));
  const pendingSessionIds = createMemo(() => {
    const ids = new Set<string>();
    for (const [viewId, draft] of drafts()) {
      const saved = snapshot().views.find(view => view.id === viewId);
      for (const layout of [saved?.layout, draft?.layout]) {
        if (layout) for (const id of viewSessionIds(layout)) ids.add(id);
      }
    }
    return ids;
  });
  const accept = (next: TerminalViewSnapshot, discardDrafts = false) => {
    if (next.projectId !== options.projectId?.()) throw new Error('Terminal view scope mismatch');
    const owners = new Set<string>();
    const existing = new Map(project(snapshot(), drafts()).map(view => [view.id, view.layout]));
    const views = next.views.map(view => {
      // Layout validation belongs at the UI adapter, using the published owner.
      if (!isTerminalViewLayout(view.layout)) throw new Error('Invalid terminal view layout');
      for (const id of viewSessionIds(view.layout)) {
        if (owners.has(id)) throw new Error('Duplicate terminal view membership');
        owners.add(id);
      }
      const previous = existing.get(view.id);
      return { ...view, layout: previous && sameLayout(previous, view.layout) ? previous : view.layout };
    });
    if (next.revision < snapshot().revision) return;
    // A conflicting remote transfer must not publish two local owners while
    // unsaved drafts are retained. Explicit reload discards those drafts.
    owners.clear();
    for (const view of project({ ...next, views }, discardDrafts ? new Map() : drafts())) {
      for (const id of viewSessionIds(view.layout)) {
        if (owners.has(id)) throw new Error('Conflicting terminal view membership');
        owners.add(id);
      }
    }
    batch(() => {
      setSnapshot({ ...next, views });
      setClosingSessions(current => [...current].some(id => !owners.has(id)) ? new Set([...current].filter(id => owners.has(id))) : current);
    });
  };
  const reload = async () => {
    if (saving() || !options.connected() || options.enabled?.() === false) return;
    const epoch = generation;
    setReady(false);
    try {
      const next = await options.rpc.listViews(options.projectId?.());
      if (disposed || epoch !== generation) return;
      batch(() => { accept(next, true); baseRevisions.clear(); setDrafts(new Map()); setError(null); setReady(true); });
    } catch { if (!disposed && epoch === generation) setError(current => current === 'save' || drafts().size > 0 ? 'save' : 'load'); }
  };
  const flush = async () => {
    if (saving() || error() || !ready() || !options.connected() || drafts().size === 0) return;
    const pending = new Map(drafts());
    const changes = [...pending].flatMap<TerminalViewsUpdateRequest['changes'][number]>(([id, draft]) => draft
      ? [{ ...draft, baseRevision: baseRevisions.get(id) ?? 0 }]
      : snapshot().views.some(view => view.id === id) ? [{ id, baseRevision: baseRevisions.get(id) ?? 0, delete: true as const }] : []);
    const epoch = generation;
    setSaving(true);
    try {
      const projectId = options.projectId?.();
      const next = changes.length ? await options.rpc.updateViews({ changes, ...(projectId ? { projectId } : {}) }) : { ...snapshot(), projectId };
      if (disposed || epoch !== generation) return;
      batch(() => {
        accept(next);
        const remaining = new Map(drafts());
        for (const [id, draft] of pending) {
          if (remaining.get(id) === draft) { baseRevisions.delete(id); remaining.delete(id); }
          else baseRevisions.set(id, next.views.find(view => view.id === id)?.revision ?? 0);
        }
        setDrafts(remaining);
      });
    } catch { if (!disposed && epoch === generation) setError('save'); }
    finally { if (!disposed && epoch === generation) setSaving(false); }
  };
  const scope = createMemo(options.scope);
  const enabled = createMemo(() => options.enabled?.() !== false);
  let previousScope: string | undefined;
  let previousEnabled: boolean | undefined;
  createEffect(() => {
    const currentScope = scope();
    const currentEnabled = enabled();
    const connected = options.connected();
    // Reset authority before starting its request in the same lifecycle owner.
    // Independent effects can invalidate the newly issued request on hydration.
    if (currentScope !== previousScope || currentEnabled !== previousEnabled) {
      previousScope = currentScope;
      previousEnabled = currentEnabled;
      generation++; baseRevisions.clear(); setSnapshot({ revision: 0, views: [] }); setDrafts(new Map()); setClosingSessions(new Set<string>()); setReady(false); setSaving(false); setError(null);
    }
    if (!connected || !currentEnabled) return;
    const epoch = generation;
    let active = true;
    void options.rpc.listViews(options.projectId?.()).then(next => {
      if (!active || disposed || epoch !== generation) return;
      accept(next); setReady(true); setError(current => current === 'load' ? null : current);
    }).catch(() => { if (active && !disposed && epoch === generation) setError(current => current === 'save' || drafts().size > 0 ? 'save' : 'load'); });
    const unsubscribe = options.rpc.onViewsChanged(next => {
      if (!active || disposed || epoch !== generation) return;
      if (next.projectId !== options.projectId?.()) return;
      try { accept(next); } catch { setError(current => current === 'save' || drafts().size > 0 ? 'save' : 'load'); }
    });
    onCleanup(() => {
      active = false;
      generation++;
      unsubscribe();
      batch(() => {
        if (untrack(saving)) setError('save');
        setSaving(false);
        setReady(false);
        setClosingSessions(new Set<string>());
      });
    });
  });
  createEffect(() => {
    drafts(); saving(); error(); ready(); options.connected();
    if (timer) clearTimeout(timer);
    if (saving() || error() || !ready() || !options.connected() || !drafts().size) return;
    // A Project can unmount immediately after a split. Send membership edits
    // now, while still coalescing continuous divider movement.
    const structural = options.projectId?.() && [...drafts()].some(([id, draft]) => {
      const previous = snapshot().views.find(view => view.id === id);
      return !draft || !previous || draft.name !== previous.name
        || !samePaneIds(draft.layout, previous.layout);
    });
    if (structural) untrack(() => { void flush(); });
    else timer = setTimeout(() => { void flush(); }, 180);
  });
  onCleanup(() => { disposed = true; generation++; if (timer) clearTimeout(timer); });
  return {
    views, ready, saving, pending: () => drafts().size > 0, pendingSessionIds, closingSessions, error, reload,
    previewClose: (id: string) => {
      if (!views().some(view => viewSessionIds(view.layout).includes(id))) return;
      const epoch = generation;
      setClosingSessions(current => new Set(current).add(id));
      return () => {
        if (epoch !== generation) return;
        setClosingSessions(current => new Set([...current].filter(session => session !== id)));
      };
    },
    ownerOf: (sessionId: string) => views().find(view => viewSessionIds(view.layout).includes(sessionId)),
    put: (draft: ViewDraft) => {
      if (!ready() || options.enabled?.() === false) return;
      const next = new Map(drafts());
      const stage = (id: string, value: ViewDraft) => {
        if (!baseRevisions.has(id)) baseRevisions.set(id, snapshot().views.find(view => view.id === id)?.revision ?? 0);
        const home = views().find(view => view.id === id)?.home ?? value.home;
        next.set(id, home ? { ...value, home } : value);
      };
      const members = new Set(viewSessionIds(draft.layout));
      for (const other of views()) {
        if (other.id === draft.id) continue;
        const ids = viewSessionIds(other.layout);
        if (!ids.some(id => members.has(id))) continue;
        const layout = vacateViewSessions(other.layout, members);
        stage(other.id, { id: other.id, name: other.name, layout });
      }
      stage(draft.id, draft);
      setDrafts(next);
    },
    remove: (id: string) => {
      if (!ready() || options.enabled?.() === false) return;
      if (!baseRevisions.has(id)) baseRevisions.set(id, snapshot().views.find(view => view.id === id)?.revision ?? 0);
      setDrafts(current => new Map(current).set(id, null));
    },
  };
}
export type TerminalViewCatalog = ReturnType<typeof createTerminalViewCatalog>;
