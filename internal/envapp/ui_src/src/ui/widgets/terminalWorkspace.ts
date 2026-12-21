import { batch, createEffect, createMemo, createSignal, on, untrack, type Accessor } from 'solid-js';
import { dockSplitWorkspaceItem, isSplitWorkspaceLayout, mapSplitWorkspace, measureSplitWorkspace, createSplitWorkspaceArrangements, reconcileSplitWorkspace, removeSplitWorkspaceItem, splitWorkspaceItems, splitWorkspacePane, type SplitWorkspaceEdge, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';
import { decorateView, isTerminalViewLayout, rediPaneId, rediSource, emptyViewSlots, viewSessionIds, vacateViewSessions, type TerminalViewLayout } from '../services/terminalViewLayout';
import type { TerminalViewCatalog } from '../services/terminalViewCatalog';
import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';

/** Product storage and selection adapter; placement mechanics remain upstream. */
export function createTerminalWorkspace(options: {
  storageKey: Accessor<string>;
  catalog?: TerminalViewCatalog;
  home?: string;
  includesView?: (view: ReturnType<TerminalViewCatalog['views']>[number]) => boolean;
  viewName?: (index: number) => string;
  sessionIds: Accessor<readonly string[]>;
  hydrated: Accessor<boolean>;
  deferSelectionPlacement?: Accessor<boolean>;
  activeId: Accessor<string | null>;
  select: (id: string | null) => void;
}) {
  const catalog = options.catalog;
  const localViews = createMemo(() => (catalog?.views() ?? []).filter(view => options.includesView?.(view) ?? true));
  const owningView = (id: string) => localViews().find(view => viewSessionIds(view.layout).includes(id));
  const [activeVacancy, restoreVacancy] = createSignal<string | null>(null);
  const setActiveVacancy = (id: string | null) => {
    restoreVacancy(id);
    writeUIStorageJSON(options.storageKey() + ':active-vacancy', id);
  };
  const [activeViewId, setActiveViewId] = createSignal<string | null>(null);
  const [layout, setLayout] = createSignal<SplitWorkspaceLayout | null>(null);
  const hasClosePreview = (source: SplitWorkspaceLayout | null) => Boolean(catalog?.closingSessions().size && viewSessionIds(source).some(id => catalog.closingSessions().has(id)));
  const previewingClose = () => Boolean(activeViewId() && hasClosePreview(layout()));
  let loadedKey = '';
  let legacyImportConsidered = false;
  createEffect(on(options.storageKey, key => {
    restoreVacancy(readUIStorageJSON<string | null>(key + ':active-vacancy', null));
    loadedKey = key;
    legacyImportConsidered = false;
    const saved = readUIStorageJSON<unknown>(key, null);
    setLayout(isTerminalViewLayout(saved) ? saved : null);
    setActiveViewId(readUIStorageJSON<string | null>(key + ':active-view', null));
  }));
  const nextViewName = () => {
    const names = new Set(catalog?.views().map(view => view.name));
    let index = 1;
    while (names.has(options.viewName?.(index) ?? String(index))) index++;
    return options.viewName?.(index) ?? String(index);
  };
  const selectViewId = (id: string | null) => {
    if (id !== activeViewId()) setActiveVacancy(null);
    setActiveViewId(id);
    writeUIStorageJSON(options.storageKey() + ':active-view', id);
  };
  const commit = (next: SplitWorkspaceLayout | null) => {
    if (previewingClose()) return;
    if (catalog && !catalog.ready() && (activeViewId() || splitWorkspaceItems(next).length > 1)) return;
    const current = localViews().find(view => view.id === activeViewId());
    if (catalog && activeViewId() && !current) return;
    if (next) {
      next = decorateView(next, layout());
      if (!isTerminalViewLayout(next)) return;
    }
    setLayout(next);
    if (!catalog) { if (loadedKey === options.storageKey()) writeUIStorageJSON(loadedKey, next); return; }
    if (!catalog.ready()) return;
    if (next && (current || splitWorkspaceItems(next).length > 1)) {
      const normalized = next;
      const id = current?.id ?? 'view-' + crypto.randomUUID();
      batch(() => { catalog.put({ id, name: current?.name ?? nextViewName(), home: current ? current.home : options.home, layout: normalized }); selectViewId(id); });
    }
  };
  createEffect(() => {
    if (!catalog?.ready()) return;
    const views = localViews();
    const imported = views.find(view => view.id === 'legacy-' + options.storageKey().split(':').slice(2).join('-'));
    if (imported && imported.revision > 0) writeUIStorageJSON(options.storageKey(), null);
    const selected = views.find(view => view.id === activeViewId());
    if (selected) {
      setLayout(selected.layout);
      return;
    }
    // A widget transfer can publish session ownership before its view
    // vacancies. Keep the selection while the catalog still names this
    // widget as home. Only localViews can supply an editable layout.
    if (options.home?.startsWith('widget:') && catalog.views().some(view => view.id === activeViewId() && view.home === options.home)) return;
    if (activeViewId()) { selectViewId(null); setLayout(options.activeId() ? splitWorkspacePane(options.activeId()!) : null); }
    if (legacyImportConsidered) {
      const owner = options.activeId() ? owningView(options.activeId()!) : undefined;
      if (owner) { selectViewId(owner.id); setLayout(owner.layout); }
      return;
    }
    if (!options.hydrated()) return;
    legacyImportConsidered = true;
    const owner = options.activeId() ? owningView(options.activeId()!) : undefined;
    if (owner) { selectViewId(owner.id); setLayout(owner.layout); return; }
    // Import the old local split once; backend views are authoritative thereafter.
    const legacy = readUIStorageJSON<unknown>(options.storageKey(), null);
    if (isSplitWorkspaceLayout(legacy) && splitWorkspaceItems(legacy).length > 1) {
      const id = 'legacy-' + options.storageKey().split(':').slice(2).join('-');
      if (!views.some(view => view.id === id)) {
        const available = reconcileSplitWorkspace(legacy, splitWorkspaceItems(legacy).filter(session => !catalog.ownerOf(session)));
        if (available) {
          const retired = new Set(viewSessionIds(available).filter(session => !options.sessionIds().includes(session)));
          catalog.put({ id, name: nextViewName(), home: options.home, layout: vacateViewSessions(available, retired) });
          selectViewId(id);
        }
        else writeUIStorageJSON(options.storageKey(), null);
      } else selectViewId(id);
    }
  });
  const availableArrangements = (viewId: string | null = activeViewId()) => {
    if (!catalog?.ready()) return [];
    const view = localViews().find(item => item.id === viewId);
    if (!view || hasClosePreview(view.layout)) return [];
    const members = [...measureSplitWorkspace(view.layout).panes.entries()]
      .sort(([, a], [, b]) => Math.round(a.y * 1e6) - Math.round(b.y * 1e6) || a.x - b.x).map(([id]) => id);
    let sequence = 0;
    return createSplitWorkspaceArrangements(members, () => 'arrangement-' + ++sequence).map(choice => {
      return { ...choice, layout: decorateView(choice.layout, view.layout) };
    });
  };
  const applyArrangement = (arrangementId: string, viewId: string | null = activeViewId()) => {
    const view = localViews().find(item => item.id === viewId);
    const choice = availableArrangements(viewId).find(item => item.id === arrangementId);
    if (!view || !choice) return;
    // Resolve against the current target view when committing, so open pickers
    // cannot overwrite a newer membership snapshot or switch another view.
    const identify = (node: TerminalViewLayout): TerminalViewLayout => node.type === 'pane' ? node : {
      ...node, id: 'split-' + crypto.randomUUID(), first: identify(node.first), second: identify(node.second),
    };
    const next = identify(choice.layout);
    const members = splitWorkspaceItems(view.layout);
    const nextMembers = splitWorkspaceItems(next);
    if (members.length !== nextMembers.length || !members.every(id => nextMembers.includes(id))) return;
    catalog?.put({ id: view.id, name: view.name, layout: next });
  };
  const activateView = (id: string) => {
    const view = localViews().find(view => view.id === id);
    if (!view) return;
    const available = reconcileSplitWorkspace(view.layout, viewSessionIds(view.layout).filter(id => options.sessionIds().includes(id)));
    batch(() => {
      setActiveVacancy(null);
      selectViewId(id); setLayout(view.layout);
      const ids = splitWorkspaceItems(available);
      options.select(ids.includes(options.activeId() ?? '') ? options.activeId()! : ids[0] ?? null);
    });
  };
  const browseSession = (id: string | null) => {
    if (!catalog || !id) return;
    const owner = owningView(id);
    batch(() => { setActiveVacancy(null); selectViewId(owner?.id ?? null); setLayout(owner?.layout ?? splitWorkspacePane(id)); });
  };
  const leaveView = () => { batch(() => { selectViewId(null); setLayout(null); }); };
  const newVacancy = () => ({ type: 'pane', id: 'vacant-' + crypto.randomUUID(), empty: true } as const);
  const newView = (template: SplitWorkspaceLayout) => {
    if (!catalog?.ready()) return;
    const instantiate = (node: SplitWorkspaceLayout): TerminalViewLayout => node.type === 'pane'
      ? newVacancy()
      : { ...node, id: 'split-' + crypto.randomUUID(), first: instantiate(node.first), second: instantiate(node.second) };
    batch(() => {
      const id = 'view-' + crypto.randomUUID();
      const next = instantiate(template);
      catalog.put({ id, name: nextViewName(), home: options.home, layout: next });
      activateView(id);
    });
  };
  const removeView = (id: string) => {
    if (!localViews().some(view => view.id === id)) return;
    const wasActive = id === activeViewId();
    batch(() => {
      catalog?.remove(id);
      if (wasActive) { selectViewId(null); setLayout(options.activeId() ? splitWorkspacePane(options.activeId()!) : null); }
    });
  };
  const renameView = (id: string, name: string) => {
    const view = localViews().find(view => view.id === id);
    if (view && name.trim()) catalog?.put({ id, name: name.trim(), layout: view.layout });
  };
  createEffect(() => {
    options.storageKey();
    const active = options.activeId();
    const ids = options.sessionIds();
    const deferred = options.deferSelectionPlacement?.() ?? false;
    if (!options.hydrated()) return;
    untrack(() => {
      if (catalog && activeViewId()) return;
      const slots = emptyViewSlots(layout());
      const retained = splitWorkspaceItems(layout()).filter(id => ids.includes(rediSource(id)) || slots.has(id));
      let next = reconcileSplitWorkspace(layout(), [...ids, ...retained]);
      // Sidebar browsing must never silently replace a member of a saved split.
      // A single-pane workspace can follow selection; a split remains explicit.
      if (!deferred && active && ids.includes(active) && splitWorkspaceItems(next).length < 2) {
        if (!next || !splitWorkspaceItems(next).includes(active)) next = splitWorkspacePane(active);
      }
      if (next !== layout()) commit(next);
    });
  });
  const paneIds = createMemo(() => splitWorkspaceItems(layout()));
  const displayedLayout = createMemo(() => {
    if (catalog && activeViewId()) {
      let next = layout();
      if (previewingClose()) for (const id of viewSessionIds(next)) {
        if (catalog.closingSessions().has(id)) {
          next = removeSplitWorkspaceItem(next, rediPaneId(id));
          next = removeSplitWorkspaceItem(next, id) ?? { type: 'pane', id, empty: true } as TerminalViewLayout;
        }
      }
      return next;
    }
    const active = options.activeId();
    return active && options.sessionIds().includes(active) && !paneIds().includes(active)
      ? splitWorkspacePane(active)
      : layout();
  });
  const displayedPaneIds = createMemo(() => viewSessionIds(displayedLayout()).filter(id => options.sessionIds().includes(id)));
  const vacantPaneIds = createMemo(() => {
    const empty = emptyViewSlots(displayedLayout());
    return splitWorkspaceItems(displayedLayout()).filter(id => empty.has(id));
  });
  const unavailablePaneIds = createMemo(() => viewSessionIds(displayedLayout()).filter(id => !options.sessionIds().includes(id)));
  const [focusedChat, setFocusedChat] = createSignal('');
  const activeChat = createMemo(() => rediSource(focusedChat()) === options.activeId() && splitWorkspaceItems(displayedLayout()).includes(focusedChat()) ? focusedChat() : '');
  createEffect(() => { if (!activeChat()) setFocusedChat(''); });
  const activePaneId = createMemo(() => activeChat() || (vacantPaneIds().includes(activeVacancy() ?? '') ? activeVacancy() : displayedPaneIds().includes(options.activeId() ?? '') ? options.activeId() : vacantPaneIds()[0] ?? null));
  const activatePane = (id: string) => {
    const vacant = vacantPaneIds().includes(id);
    batch(() => { setFocusedChat(rediSource(id) ? id : ''); setActiveVacancy(vacant ? id : null); if (vacant) options.select(null); });
  };
  const dockRedi = (source: string, edge: SplitWorkspaceEdge) => {
    if (!displayedPaneIds().includes(source)) return false;
    const id = rediPaneId(source);
    const base = removeSplitWorkspaceItem(displayedLayout(), id);
    const next = dockSplitWorkspaceItem(base, id, source, edge, 'split-' + crypto.randomUUID());
    if (!next || !isTerminalViewLayout(decorateView(next, base))) return false;
    commit(next);
    return splitWorkspaceItems(displayedLayout()).includes(id);
  };
  const closeRedi = (source: string) => {
    const id = rediPaneId(source);
    if (!splitWorkspaceItems(displayedLayout()).includes(id)) return;
    commit(removeSplitWorkspaceItem(displayedLayout(), id));
  };
  const fillVacancy = (slotId: string, sessionId: string) => {
    if (previewingClose() || !layout() || !activeViewId() || !vacantPaneIds().includes(slotId)) return false;
    const base = vacateViewSessions(layout()!, new Set([sessionId]));
    commit(mapSplitWorkspace(base, slotId, () => splitWorkspacePane(sessionId)));
    setActiveVacancy(null);
    return true;
  };
  const splitVacancy = (slotId: string, edge: SplitWorkspaceEdge) => {
    if (!catalog?.ready() || catalog.error() || previewingClose() || !activeViewId() || !vacantPaneIds().includes(slotId)) return;
    const vacancy = newVacancy();
    const next = dockSplitWorkspaceItem(layout(), vacancy.id, slotId, edge, 'split-' + crypto.randomUUID());
    if (!next) return;
    batch(() => {
      commit(mapSplitWorkspace(next, vacancy.id, () => vacancy));
      activatePane(slotId);
    });
  };
  createEffect(() => {
    if (!catalog || !activeViewId() || !options.hydrated() || options.deferSelectionPlacement?.()) return;
    if (vacantPaneIds().includes(activeVacancy() ?? '')) return;
    const ids = displayedPaneIds();
    if (!ids.includes(options.activeId() ?? '')) options.select(ids[0] ?? null);
  });
  const removeVacancy = (slotId: string) => {
    const current = displayedLayout();
    if (!catalog?.ready() || !activeViewId() || !options.hydrated() || current?.type !== 'split' || !vacantPaneIds().includes(slotId)) return;
    commit(removeSplitWorkspaceItem(current, slotId));
  };
  const detachSession = (id: string, viewId: string) => {
    if (!catalog?.ready() || catalog.error() || !options.hydrated()) return;
    const owner = owningView(id);
    if (owner?.id !== viewId) return;
    catalog.put({ id: owner.id, name: owner.name, layout: vacateViewSessions(owner.layout, new Set([id])) });
  };
  return { layout, activeChat, dockRedi, closeRedi, localViews, unavailablePaneIds, displayedLayout, previewingClose, commit, availableArrangements, applyArrangement, paneIds, displayedPaneIds, vacantPaneIds, activePaneId, activatePane, fillVacancy, splitVacancy, removeVacancy, detachSession, activeViewId, activateView, browseSession, removeView, renameView, newView, leaveView };
}
