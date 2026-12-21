import { batch, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { presetSplitWorkspace, dockSplitWorkspaceItem, measureSplitWorkspace, splitWorkspaceItems, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';
import { isTerminalViewLayout, viewSessionIds } from '../services/terminalViewLayout';
import { createTerminalWorkspace } from './terminalWorkspace';
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  localStorage.removeItem('terminal-workspace-test');
  localStorage.removeItem('terminal-workspace-test:active-view');
  localStorage.removeItem('terminal-workspace-other:active-view');
  localStorage.removeItem('terminal-workspace-other');
});
const tick = () => new Promise<void>(resolve => queueMicrotask(resolve));
it('imports legacy splits after session hydration with retired panes available for reuse', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const saved = presetSplitWorkspace('columns', ['live', 'retired'], () => 'pair')!;
  localStorage.setItem('terminal-workspace-test', JSON.stringify(saved));
  const [hydrated, setHydrated] = createSignal(false);
  const [active, setActive] = createSignal<string | null>('live');
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 1, views: [] }), updateViews: async () => { throw Error('offline'); }, onViewsChanged: () => () => undefined,
    } });
    workspace = createTerminalWorkspace({ catalog, storageKey: () => 'terminal-workspace-test', sessionIds: () => hydrated() ? ['live'] : [], hydrated, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  expect(catalog.pending()).toBe(false);
  setHydrated(true);
  expect(workspace.displayedPaneIds()).toEqual(['live']);
  expect(workspace.vacantPaneIds()).toHaveLength(1);
  expect(workspace.unavailablePaneIds()).toEqual([]);
  expect(catalog.ownerOf('retired')).toBeUndefined();
  expect(JSON.parse(localStorage.getItem('terminal-workspace-test')!)).toEqual(saved);
});
it('waits for hydration, browses unplaced sessions without rewriting splits, and preserves membership on close', async () => {
  let n = 0;
  const saved = presetSplitWorkspace('grid', ['a','b','c','d'], () => 'split-' + ++n)!;
  localStorage.setItem('terminal-workspace-test', JSON.stringify(saved));
  const [hydrated, setHydrated] = createSignal(false);
  const [ids, setIds] = createSignal<readonly string[]>([]);
  const [active, setActive] = createSignal<string | null>('b');
  let controller!: ReturnType<typeof createTerminalWorkspace>;
  dispose = render(() => {
    controller = createTerminalWorkspace({ storageKey: () => 'terminal-workspace-test', sessionIds: ids, hydrated, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await tick();
  expect(controller.paneIds()).toEqual(['a','c','b','d']);
  setIds(['a','b','c','d','e']); setHydrated(true); await tick();
  expect(controller.layout()).toEqual(saved);
  setActive('e'); await tick();
  expect(controller.layout()).toEqual(saved);
  expect(JSON.parse(localStorage.getItem('terminal-workspace-test')!)).toEqual(saved);
  setActive('b'); await tick();
  expect(controller.layout()).toEqual(saved);
  setIds(['a', 'c', 'd', 'e']); await tick();
  expect(controller.paneIds()).toEqual(['a','c','d']);
  expect(ids()).toContain('e');
  setActive('a');
  setIds(['c','d','e']); await tick();
  expect(controller.paneIds()).toEqual(['c','d']);
  const stored = JSON.parse(localStorage.getItem('terminal-workspace-test')!) as SplitWorkspaceLayout;
  expect(stored).toEqual(controller.layout());
});
it('rejects malformed saved layouts without affecting available sessions', async () => {
  localStorage.setItem('terminal-workspace-test', '{"type":"split","ratio":5}');
  let controller!: ReturnType<typeof createTerminalWorkspace>;
  dispose = render(() => {
    controller = createTerminalWorkspace({ storageKey: () => 'terminal-workspace-test', sessionIds: () => ['a'], hydrated: () => true, activeId: () => 'a', select: () => undefined });
    return <div />;
  }, document.body);
  await tick();
  expect(controller.paneIds()).toEqual(['a']);
});
it('defers selection placement during creation and isolates environment storage', async () => {
  let n = 0;
  const saved = presetSplitWorkspace('columns', ['a', 'b'], () => 'split-' + ++n)!;
  localStorage.setItem('terminal-workspace-test', JSON.stringify(saved));
  localStorage.setItem('terminal-workspace-other', JSON.stringify({ type: 'pane', id: 'z' }));
  const [key, setKey] = createSignal('terminal-workspace-test');
  const [ids, setIds] = createSignal<readonly string[]>(['a', 'b', 'c']);
  const [active, setActive] = createSignal<string | null>('a');
  const [busy, setBusy] = createSignal(false);
  let controller!: ReturnType<typeof createTerminalWorkspace>;
  dispose = render(() => {
    controller = createTerminalWorkspace({
      storageKey: key, sessionIds: ids, hydrated: () => true,
      activeId: active, select: setActive, deferSelectionPlacement: busy,
    });
    return <div />;
  }, document.body);
  await tick();
  setBusy(true); setActive('c'); await tick();
  expect(controller.layout()).toEqual(saved);
  controller.commit(presetSplitWorkspace('three-columns', ids(), () => 'split-' + ++n));
  setBusy(false); await tick();
  expect(controller.paneIds()).toEqual(['a', 'b', 'c']);
  const previous = localStorage.getItem('terminal-workspace-test');
  batch(() => { setKey('terminal-workspace-other'); setIds(['z']); setActive('z'); });
  await tick();
  expect(controller.paneIds()).toEqual(['z']);
  expect(localStorage.getItem('terminal-workspace-test')).toBe(previous);
});

it('keeps the selected source view when a widget move precedes its vacancy notification', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const view = { id: 'source', name: 'Source', home: 'widget:left', layout: { type: 'pane', id: 'moved' } as const,
    revision: 1, createdAtMs: 1, updatedAtMs: 1 };
  const [active, setActive] = createSignal<string | null>('moved');
  const [ids, setIds] = createSignal(['moved', 'standalone']);
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  let notify!: (snapshot: import('../protocol/redeven_v1/sdk/terminalViews').TerminalViewSnapshot) => void;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 1, views: [view] }), updateViews: async () => { throw Error('unexpected save'); },
      onViewsChanged: listener => { notify = listener; return () => undefined; },
    } });
    workspace = createTerminalWorkspace({ catalog, home: view.home, storageKey: () => 'terminal-workspace-test',
      includesView: candidate => viewSessionIds(candidate.layout).every(id => ids().includes(id)),
      sessionIds: ids, hydrated: () => true, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  expect(workspace.activeViewId()).toBe(view.id);
  setIds(['standalone']);
  expect(workspace.displayedPaneIds()).toEqual([]);
  notify({ revision: 2, views: [{ ...view, revision: 2, layout: { type: 'pane', id: 'slot', empty: true } }] });
  expect(workspace.activeViewId()).toBe(view.id);
  expect(workspace.vacantPaneIds()).toEqual(['slot']);
  expect(active()).toBeNull();
  notify({ revision: 3, views: [] });
  expect(workspace.activeViewId()).toBeNull();
});

it('selects the owning view when browsing a member from another view', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const views = [
    { id: 'view-ab', name: 'AB', layout: presetSplitWorkspace('columns', ['a', 'b'], () => 'split-ab')!, revision: 2, createdAtMs: 1, updatedAtMs: 1 },
    { id: 'view-cd', name: 'CD', layout: presetSplitWorkspace('rows', ['c', 'd'], () => 'split-cd')!, revision: 3, createdAtMs: 2, updatedAtMs: 2 },
  ];
  const [active, setActive] = createSignal<string | null>('a');
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 3, views }), updateViews: async () => ({ revision: 3, views }), onViewsChanged: () => () => undefined,
    } });
    workspace = createTerminalWorkspace({ catalog, storageKey: () => 'terminal-workspace-test', sessionIds: () => ['a', 'b', 'c', 'd', 'e'], hydrated: () => true, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  expect(workspace.activeViewId()).toBe('view-ab');
  workspace.activateView('view-cd');
  batch(() => { workspace.browseSession('b'); setActive('b'); });
  expect(workspace.activeViewId()).toBe('view-ab');
  expect(workspace.displayedPaneIds()).toEqual(['a', 'b']);
  expect(active()).toBe('b');
  batch(() => { workspace.browseSession('e'); setActive('e'); });
  expect(workspace.activeViewId()).toBeNull();
  expect(workspace.displayedPaneIds()).toEqual(['e']);
  batch(() => { workspace.browseSession('b'); setActive('b'); });
  workspace.removeVacancy('b');
  expect(workspace.activeViewId()).toBe('view-ab');
  expect(workspace.displayedPaneIds()).toEqual(['a', 'b']);
  expect(active()).toBe('b');
  workspace.detachSession('c', 'view-ab');
  expect(catalog.ownerOf('c')?.id).toBe('view-cd');
  workspace.detachSession('c', 'view-cd');
  expect(catalog.ownerOf('c')).toBeUndefined();
  expect(workspace.activeViewId()).toBe('view-ab');
  workspace.detachSession('b', 'view-ab');
  expect(active()).toBe('a');
  expect(workspace.vacantPaneIds()).toHaveLength(1);
  workspace.detachSession('a', 'view-ab');
  expect(active()).toBeNull();
  expect(workspace.vacantPaneIds()).toHaveLength(2);
  batch(() => { workspace.browseSession('b'); setActive('b'); });
  expect(workspace.activeViewId()).toBeNull();
  expect(workspace.displayedPaneIds()).toEqual(['b']);
});


it.each([2, 3, 4, 5, 8, 16, 32])('preserves every saved member and focus when arranging a view with %s sessions', async count => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const ids = ['a', 'b', ...Array.from({ length: count - 2 }, (_, index) => 'missing-' + index)];
  let layout: SplitWorkspaceLayout = { type: 'pane', id: ids[0] };
  for (const [index, id] of ids.slice(1).entries()) layout = dockSplitWorkspaceItem(layout, id, ids[Math.floor(index / 2)], 'right', 'split-' + id)!;
  const views = [
    { id: 'current', name: 'Current', layout, revision: 2, createdAtMs: 1, updatedAtMs: 1 },
    { id: 'other', name: 'Other', layout: { type: 'pane' as const, id: 'outside' }, revision: 3, createdAtMs: 1, updatedAtMs: 1 },
  ];
  const [active, setActive] = createSignal<string | null>('b');
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 3, views }), updateViews: async () => ({ revision: 3, views }), onViewsChanged: () => () => undefined,
    } });
    workspace = createTerminalWorkspace({ catalog, storageKey: () => 'terminal-workspace-test', sessionIds: () => ['a', 'b', 'outside', 'solo'], hydrated: () => true, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  const presets = workspace.availableArrangements();
  expect(presets.length).toBeGreaterThanOrEqual(6);
  const before = workspace.layout();
  workspace.applyArrangement('single');
  expect(workspace.layout()).toBe(before);
  for (const preset of presets) {
    workspace.applyArrangement(preset.id);
    expect(splitWorkspaceItems(catalog.views().find(view => view.id === 'current')!.layout).sort()).toEqual([...ids].sort());
    expect(catalog.views().find(view => view.id === 'other')).toEqual(views[1]);
    expect(active()).toBe('b');
    const positions = measureSplitWorkspace(workspace.layout()).panes;
    workspace.applyArrangement(preset.id);
    expect(measureSplitWorkspace(workspace.layout()).panes).toEqual(positions);
  }
  const currentLayout = workspace.layout();
  workspace.applyArrangement('rows-1', 'other');
  expect(workspace.layout()).toBe(currentLayout);
  expect(active()).toBe('b');
  batch(() => { workspace.browseSession('solo'); setActive('solo'); });
  expect(workspace.availableArrangements()).toEqual([]);
  workspace.applyArrangement('grid');
  expect(workspace.activeViewId()).toBeNull();
  expect(workspace.displayedPaneIds()).toEqual(['solo']);
  expect(catalog.views()).toHaveLength(2);
});

it('keeps saved pane geometry when sessions disappear, including the last session', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const layout = presetSplitWorkspace('columns', ['a', 'b'], () => 'split-ab')!;
  const [ids, setIds] = createSignal<readonly string[]>(['a', 'b']);
  const [active, setActive] = createSignal<string | null>('a');
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 2, views: [{ id: 'view', name: 'View', layout, revision: 2, createdAtMs: 1, updatedAtMs: 1 }] }),
      updateViews: async () => { throw new Error('Not expected'); }, onViewsChanged: () => () => undefined,
    } });
    workspace = createTerminalWorkspace({ catalog, storageKey: () => 'terminal-workspace-test', sessionIds: ids, hydrated: () => true, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  setIds(['b']); await tick();
  expect(workspace.unavailablePaneIds()).toEqual(['a']);
  expect(workspace.vacantPaneIds()).toEqual([]);
  workspace.removeVacancy('a');
  expect(workspace.fillVacancy('a', 'b')).toBe(false);
  expect(catalog.pending()).toBe(false);
  expect(measureSplitWorkspace(workspace.displayedLayout()).panes.size).toBe(2);
  setIds([]); await tick();
  expect(measureSplitWorkspace(workspace.displayedLayout()).panes.size).toBe(2);
  expect(catalog.views()).toHaveLength(1);
});

it('collapses only the explicitly closed leaf while session and view updates arrive separately', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const slot = (id: string) => ({ type: 'pane' as const, id, empty: true as const });
  const layout = { type: 'split' as const, id: 'rows', axis: 'y' as const, ratio: 0.4,
    first: { type: 'split' as const, id: 'top', axis: 'x' as const, ratio: 0.5, first: { type: 'pane' as const, id: 'live' }, second: slot('right') },
    second: { type: 'split' as const, id: 'bottom', axis: 'x' as const, ratio: 0.5, first: slot('left'), second: slot('last') } };
  const view = { id: 'view', name: 'View', layout, revision: 1, createdAtMs: 1, updatedAtMs: 1 };
  const [ids, setIds] = createSignal(['live']);
  const [active, setActive] = createSignal<string | null>('live');
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  let notify!: Parameters<Parameters<typeof createTerminalViewCatalog>[0]['rpc']['onViewsChanged']>[0];
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 1, views: [view] }), updateViews: async () => { throw new Error('Unexpected layout write'); },
      onViewsChanged: callback => { notify = callback; return () => undefined; },
    } });
    workspace = createTerminalWorkspace({ catalog, storageKey: () => 'terminal-workspace-test', sessionIds: ids, hydrated: () => true, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.previewClose('live');
  const collapsed = { ...layout, first: slot('right') };
  expect(workspace.displayedLayout()).toEqual(collapsed);
  expect(workspace.vacantPaneIds()).toEqual(['right', 'left', 'last']);
  workspace.commit(collapsed);
  expect(catalog.pending()).toBe(false);
  setIds([]);
  expect(workspace.displayedLayout()).toEqual(collapsed);
  notify({ revision: 2, views: [{ ...view, revision: 2, layout: collapsed }] });
  expect(workspace.displayedLayout()).toEqual(collapsed);
  expect(workspace.previewingClose()).toBe(false);
  expect(catalog.closingSessions().size).toBe(0);
});

it('arranges an inactive view without changing selection and preserves its vacant slots', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const { emptyViewSlots, viewSessionIds } = await import('../services/terminalViewLayout');
  const initial = { type: 'split' as const, id: 'pair', axis: 'x' as const, ratio: .5,
    first: { type: 'pane' as const, id: 'outside' }, second: { type: 'pane' as const, id: 'vacant', empty: true as const } };
  const views = [
    { id: 'current', name: 'Current', layout: { type: 'pane' as const, id: 'a' }, revision: 1, createdAtMs: 1, updatedAtMs: 1 },
    { id: 'other', name: 'Other', layout: initial, revision: 1, createdAtMs: 1, updatedAtMs: 1 },
  ];
  const [active, setActive] = createSignal<string | null>('a');
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 1, views }), updateViews: async () => { throw new Error('not saved in test'); }, onViewsChanged: () => () => undefined,
    } });
    workspace = createTerminalWorkspace({ catalog, storageKey: () => 'terminal-workspace-test', sessionIds: () => ['a', 'outside'], hydrated: () => true, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  const current = workspace.layout();
  expect(workspace.availableArrangements('other').length).toBeGreaterThanOrEqual(6);
  workspace.applyArrangement('rows-2', 'other');
  const other = catalog.views().find(view => view.id === 'other')!;
  expect(other.layout).toMatchObject({ axis: 'y' });
  expect(viewSessionIds(other.layout)).toEqual(['outside']);
  expect([...emptyViewSlots(other.layout)]).toEqual(['vacant']);
  expect(workspace.layout()).toBe(current);
  expect(workspace.activeViewId()).toBe('current');
  expect(active()).toBe('a');
});

it('docks, swaps, rearranges and retires Redi leaves without giving them terminal ownership', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  const [active, setActive] = createSignal<string | null>('a');
  let workspace!: ReturnType<typeof createTerminalWorkspace>;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  const layout = presetSplitWorkspace('columns', ['a','b'], () => 's')!;
  const views = [{ id:'view', name:'View', revision:1, createdAtMs:1, updatedAtMs:1, layout }];
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({revision:1, views}), updateViews: async () => ({revision:1, views}), onViewsChanged: () => () => undefined,
    } });
    workspace = createTerminalWorkspace({ catalog, storageKey: () => 'terminal-workspace-test', sessionIds: () => ['a','b'], hydrated: () => true, activeId: active, select: setActive });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  const verify = () => {
    expect(isTerminalViewLayout(workspace.layout())).toBe(true);
    expect(viewSessionIds(workspace.layout()).sort()).toEqual(['a','b']);
    expect(catalog.ownerOf('redi:a')).toBeUndefined();
    expect(workspace.unavailablePaneIds()).toEqual([]);
    expect(active()).toBe('a');
  };
  for (const edge of ['left','right','top','bottom'] as const) {
    expect(workspace.dockRedi('a',edge)).toBe(true);
    const panes = measureSplitWorkspace(workspace.layout()).panes;
    expect(panes.size).toBe(3);
    const chat = panes.get('redi:a')!, source = panes.get('a')!;
    expect({left:chat.x < source.x, right:chat.x > source.x, top:chat.y < source.y, bottom:chat.y > source.y}[edge]).toBe(true);
    verify();
  }
  workspace.dockRedi('b','right');
  workspace.activatePane('redi:a');
  workspace.commit(dockSplitWorkspaceItem(workspace.layout(),'redi:a','b','center','swap'));
  workspace.commit(dockSplitWorkspaceItem(workspace.layout(),'redi:b','a','top','move'));
  expect(workspace.paneIds().sort()).toEqual(['a','b','redi:a','redi:b']);
  for (const choice of workspace.availableArrangements()) {
    workspace.applyArrangement(choice.id);
    expect(workspace.activePaneId()).toBe('redi:a');
    verify();
  }
  workspace.closeRedi('a');
  verify();
  expect(workspace.activePaneId()).toBe('a');
  workspace.detachSession('b','view');
  expect(workspace.paneIds()).not.toContain('redi:b');
  expect(workspace.vacantPaneIds()).toHaveLength(1);
  expect(viewSessionIds(workspace.layout())).toEqual(['a']);
  expect(isTerminalViewLayout({type:'pane',id:'redi:a',redi_for:'a'})).toBe(false);
  expect(isTerminalViewLayout({type:'pane',id:'redi:a'})).toBe(false);
});

it('keeps the live layout on save echo but replaces it on a remote divider move', async () => {
  const { createTerminalViewCatalog } = await import('../services/terminalViewCatalog');
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  let notify!: Parameters<Parameters<typeof createTerminalViewCatalog>[0]['rpc']['onViewsChanged']>[0];
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({revision:1, views:[]}),
      updateViews: async () => ({revision:2, views:[{...view, layout: structuredClone(layout)}]}),
      onViewsChanged: cb => { notify = cb; return () => undefined; },
    } });
    return <div />;
  }, document.body);
  const layout = {type:'split', id:'pair', axis:'x', ratio:0.5, first:{type:'pane',id:'a'}, second:{type:'pane',id:'redi:a',redi_for:'a'}} as const;
  const view = {id:'view', name:'View', layout, revision:2, createdAtMs:1, updatedAtMs:2};
  await expect.poll(catalog.ready).toBe(true);
  catalog.put(view);
  await expect.poll(catalog.pending).toBe(false);
  expect(catalog.views()[0].layout).toBe(layout);
  const changed = { ...layout, ratio:0.4 };
  notify({revision:3,views:[{...view,revision:3,layout:changed}]});
  expect(catalog.views()[0].layout).toBe(changed);
});
