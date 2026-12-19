import { presetSplitWorkspace, splitWorkspaceItems } from '@floegence/floe-webapp-core/layout';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { createTerminalViewCatalog } from './terminalViewCatalog';
import type { TerminalViewSnapshot, TerminalViewsUpdateRequest } from '../protocol/redeven_v1/sdk/terminalViews';
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); });
const view = { id: 'view-a', name: 'A', layout: { type: 'pane' as const, id: 'a' }, revision: 2, createdAtMs: 1, updatedAtMs: 1 };
it('requires matching project replies even when empty and ignores notifications for other scopes', async () => {
  const projectId = 'one';
  const listViews = vi.fn().mockResolvedValueOnce({ revision: 1, views: [] })
    .mockResolvedValue({ projectId, revision: 2, views: [] });
  const updateViews = vi.fn().mockResolvedValue({ projectId, revision: 3, views: [view] });
  let notify!: (value: TerminalViewSnapshot) => void;
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env:project:one', projectId: () => projectId, connected: () => true,
      rpc: { listViews, updateViews, onViewsChanged: handler => { notify = handler; return () => undefined; } } });
    return <div />;
  }, document.body);
  await expect.poll(catalog.error).toBe('load');
  expect(catalog.ready()).toBe(false);
  await catalog.reload();
  expect(listViews.mock.calls).toEqual([[projectId], [projectId]]);
  expect(catalog.ready()).toBe(true);
  catalog.put(view);
  expect(updateViews).toHaveBeenCalledWith(expect.objectContaining({ projectId }));
  await expect.poll(catalog.pending).toBe(false);
  notify({ revision: 8, views: [] });
  notify({ projectId: 'two', revision: 9, views: [] });
  expect(catalog.views()).toEqual([view]);
  expect(catalog.error()).toBeNull();
  notify({ projectId, revision: 4, views: [] });
  expect(catalog.views()).toEqual([]);
});

it('keeps the original widget home when renaming an unacknowledged empty view', async () => {
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 1, views: [] }), updateViews: vi.fn(), onViewsChanged: () => () => undefined,
    } });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  const layout = { type: 'pane' as const, id: 'vacant', empty: true as const };
  catalog.put({ id: 'logs', name: 'Logs', home: 'widget:left', layout });
  catalog.put({ id: 'logs', name: 'Build logs', layout });
  expect(catalog.views()[0]).toMatchObject({ name: 'Build logs', home: 'widget:left' });
});
it('keeps the edit base on concurrent notifications and never blindly retries a conflict', async () => {
  let notify!: (value: TerminalViewSnapshot) => void;
  const updateViews = vi.fn(async (_req: TerminalViewsUpdateRequest): Promise<TerminalViewSnapshot> => { throw new Error('conflict'); });
  const rpc = { listViews: vi.fn(async () => ({ revision: 2, views: [view] })), updateViews, onViewsChanged: (handler: typeof notify) => { notify = handler; return () => undefined; } };
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc }); return <div />; }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.put({ ...view, name: 'Local' });
  notify({ revision: 3, views: [{ ...view, name: 'Remote', revision: 3 }] });
  await expect.poll(catalog.error).toBe('save');
  expect(updateViews).toHaveBeenCalledTimes(1);
  expect(updateViews.mock.calls[0][0].changes[0]).toMatchObject({ name: 'Local', baseRevision: 2 });
  expect(catalog.views()[0].name).toBe('Local');
});
it('ignores requests from a previous environment and preserves remote deletions', async () => {
  let resolveOld!: (value: TerminalViewSnapshot) => void;
  const [scope, setScope] = createSignal('old');
  let notify!: (value: TerminalViewSnapshot) => void;
  const rpc = { listViews: vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockResolvedValue({ revision: 1, views: [] }), updateViews: vi.fn(), onViewsChanged: (handler: typeof notify) => { notify = handler; return () => undefined; } };
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope, connected: () => true, rpc }); return <div />; }, document.body);
  setScope('new'); await expect.poll(catalog.ready).toBe(true);
  resolveOld({ revision: 10, views: [view] }); await Promise.resolve();
  expect(catalog.views()).toEqual([]);
  notify({ revision: 3, views: [view] }); expect(catalog.views()).toHaveLength(1);
  notify({ revision: 4, views: [] }); expect(catalog.views()).toEqual([]);
});
it('serializes edits made during a save using the acknowledged revision', async () => {
  let resolveSave!: (value: TerminalViewSnapshot) => void;
  const updateViews = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }))
    .mockResolvedValue({ revision: 4, views: [{ ...view, name: 'Second', revision: 4 }] });
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
    listViews: async () => ({ revision: 2, views: [view] }), updateViews, onViewsChanged: () => () => undefined,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.put({ ...view, name: 'First' }); await expect.poll(() => updateViews.mock.calls.length).toBe(1);
  catalog.put({ ...view, name: 'Second' });
  resolveSave({ revision: 3, views: [{ ...view, name: 'First', revision: 3 }] });
  await expect.poll(catalog.pending).toBe(false);
  expect(updateViews.mock.calls[1][0].changes[0]).toMatchObject({ name: 'Second', baseRevision: 3 });
  expect(catalog.views()[0].name).toBe('Second');
});
it('recovers initial loading on reconnect and removes metadata when access is revoked', async () => {
  const [connected, setConnected] = createSignal(true);
  const [enabled, setEnabled] = createSignal(true);
  const listViews = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ revision: 2, views: [view] });
  const unsubscribe = vi.fn();
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected, enabled, rpc: {
    listViews, updateViews: vi.fn(), onViewsChanged: () => unsubscribe,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.error).toBe('load');
  setConnected(false); setConnected(true);
  await expect.poll(catalog.ready).toBe(true); expect(catalog.error()).toBeNull();
  setEnabled(false);
  expect(catalog.views()).toEqual([]); expect(catalog.ready()).toBe(false);
  expect(unsubscribe).toHaveBeenCalled();
});

it('fences close only for members of unsaved views, including members being removed', async () => {
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  const other = { ...view, id: 'other', layout: { type: 'pane' as const, id: 'outside' } };
  const replacement = { ...view, layout: { type: 'pane' as const, id: 'replacement' } };
  dispose = render(() => {
    catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
      listViews: async () => ({ revision: 2, views: [view, other] }),
      updateViews: async () => ({ revision: 3, views: [{ ...replacement, revision: 3 }, other] }),
      onViewsChanged: () => () => undefined,
    } });
    return <div />;
  }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.put(replacement);
  expect(catalog.pendingSessionIds()).toEqual(new Set(['a', 'replacement']));
  await expect.poll(catalog.pending).toBe(false);
  expect(catalog.pendingSessionIds().size).toBe(0);
});
it('retains failed drafts until an explicit successful reload', async () => {
  const listViews = vi.fn().mockResolvedValueOnce({ revision: 2, views: [view] }).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ revision: 3, views: [{ ...view, name: 'Remote', revision: 3 }] });
  const updateViews = vi.fn().mockRejectedValue(new Error('conflict'));
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
    listViews, updateViews, onViewsChanged: () => () => undefined,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.put({ ...view, name: 'Local' }); await expect.poll(catalog.error).toBe('save');
  await catalog.reload(); expect(catalog.views()[0].name).toBe('Local'); expect(catalog.pending()).toBe(true);
  await catalog.reload(); expect(catalog.views()[0].name).toBe('Remote'); expect(catalog.pending()).toBe(false);
  expect(updateViews).toHaveBeenCalledTimes(1);
});

it('retains an uncertain save across reconnect and ignores the retired acknowledgement', async () => {
  const [connected, setConnected] = createSignal(true);
  let resolveRetired!: (value: TerminalViewSnapshot) => void;
  let resolveCurrent!: (value: TerminalViewSnapshot) => void;
  const retired = new Promise<TerminalViewSnapshot>(resolve => { resolveRetired = resolve; });
  const current = new Promise<TerminalViewSnapshot>(resolve => { resolveCurrent = resolve; });
  const listViews = vi.fn().mockResolvedValueOnce({ revision: 2, views: [view] }).mockReturnValueOnce(current)
    .mockResolvedValue({ revision: 3, views: [{ ...view, name: 'Remote', revision: 3 }] });
  const updateViews = vi.fn().mockReturnValue(retired);
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected, rpc: {
    listViews, updateViews, onViewsChanged: () => () => undefined,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.put({ ...view, name: 'Draft' });
  await expect.poll(catalog.saving).toBe(true);
  setConnected(false); setConnected(true);
  expect(catalog.ready()).toBe(false);
  resolveRetired({ revision: 8, views: [{ ...view, revision: 8, name: 'Retired' }] });
  resolveCurrent({ revision: 3, views: [{ ...view, revision: 3, name: 'Remote' }] });
  await expect.poll(catalog.ready).toBe(true);
  expect(catalog.pending()).toBe(true);
  expect(catalog.error()).toBe('save');
  expect(catalog.views()[0].name).toBe('Draft');
  await catalog.reload();
  expect(catalog.views()[0].name).toBe('Remote');
  expect(updateViews).toHaveBeenCalledTimes(1);
});

it('rejects malformed published layouts before exposing them to the workspace', async () => {
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
    listViews: async () => ({ revision: 2, views: [{ ...view, layout: { type: 'pane', id: '' } }] }),
    updateViews: vi.fn(), onViewsChanged: () => () => undefined,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.error).toBe('load');
  expect(catalog.views()).toEqual([]); expect(catalog.ready()).toBe(false);
});
it('retains drafts when reload returns an invalid layout', async () => {
  const listViews = vi.fn().mockResolvedValueOnce({ revision: 2, views: [view] })
    .mockResolvedValue({ revision: 3, views: [{ ...view, layout: { type: 'pane', id: '' } }] });
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
    listViews, updateViews: vi.fn().mockRejectedValue(new Error('conflict')), onViewsChanged: () => () => undefined,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.put({ ...view, name: 'Local' }); await expect.poll(catalog.error).toBe('save');
  await catalog.reload();
  expect(catalog.views()[0].name).toBe('Local'); expect(catalog.pending()).toBe(true);
});

it.each(['connection-first', 'permissions-first'])('preserves drafts across permission refreshes (%s)', async order => {
  const [connected, setConnected] = createSignal(false);
  const [permission, setPermission] = createSignal({ allowed: false });
  const listViews = vi.fn(async () => ({ revision: 2, views: [view] }));
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected,
    enabled: () => permission().allowed, rpc: {
      listViews, updateViews: vi.fn().mockRejectedValue(new Error('conflict')), onViewsChanged: () => () => undefined,
    },
  }); return <div />; }, document.body);
  expect(listViews).not.toHaveBeenCalled();
  if (order === 'connection-first') { setConnected(true); setPermission({ allowed: true }); }
  else { setPermission({ allowed: true }); setConnected(true); }
  await expect.poll(catalog.ready).toBe(true);
  catalog.put({ ...view, name: 'Local draft' });
  setPermission({ allowed: true });
  expect(catalog.ready()).toBe(true);
  expect(catalog.pending()).toBe(true);
  expect(catalog.views()[0].name).toBe('Local draft');
  expect(listViews).toHaveBeenCalledTimes(1);
});

it('keeps reload ordered when scope and permission dependencies change together', async () => {
  const [state, setState] = createSignal({ id: '', allowed: false, connected: false });
  const listViews = vi.fn(async () => ({ revision: 2, views: [view] }));
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => state().id, connected: () => state().connected,
    enabled: () => state().allowed, rpc: { listViews, updateViews: vi.fn(), onViewsChanged: () => () => undefined },
  }); return <div />; }, document.body);
  for (const [index, next] of [
    { id: 'env', allowed: false, connected: false },
    { id: 'env', allowed: false, connected: true },
    { id: 'env', allowed: true, connected: true },
    { id: 'env', allowed: true, connected: true },
    { id: 'env', allowed: true, connected: false },
    { id: 'env', allowed: true, connected: true },
    { id: 'other', allowed: true, connected: true },
  ].entries()) {
    setState(next);
    if (next.allowed && next.connected) await expect.poll(catalog.ready, { message: JSON.stringify({ index, ...next, calls: listViews.mock.calls.length }) }).toBe(true);
    else await Promise.resolve();
  }
});

it('ignores list responses and notifications from a retired connection', async () => {
  const [connected, setConnected] = createSignal(true);
  let resolveOld!: (snapshot: TerminalViewSnapshot) => void;
  const handlers: Array<(snapshot: TerminalViewSnapshot) => void> = [];
  const listViews = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValue({ revision: 2, views: [view] });
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected, rpc: {
    listViews, updateViews: vi.fn(),
    onViewsChanged: handler => { handlers.push(handler); return () => undefined; },
  } }); return <div />; }, document.body);
  setConnected(false); setConnected(true);
  await expect.poll(catalog.ready).toBe(true);
  resolveOld({ revision: 5, views: [] });
  handlers[0]({ revision: 6, views: [] });
  await Promise.resolve();
  expect(catalog.views()).toEqual([view]);
});


it('moves membership atomically and retains an emptied source view', async () => {
  let resolveSave!: (snapshot: TerminalViewSnapshot) => void;
  const other = { ...view, id: 'view-b', name: 'B', layout: { type: 'pane' as const, id: 'b' }, revision: 3 };
  const updateViews = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }))
    .mockImplementation(async ({ changes }) => ({ revision: 5, views: [vacated, { ...other, ...changes[0], revision: 5 }] }));
  let vacated: ReturnType<ReturnType<typeof createTerminalViewCatalog>['views']>[number];
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
    listViews: async () => ({ revision: 3, views: [view, other] }), updateViews, onViewsChanged: () => () => undefined,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  const layout = presetSplitWorkspace('columns', ['a', 'b'], () => 's')!;
  catalog.put({ ...other, layout });
  expect(catalog.views()).toHaveLength(2);
  vacated = catalog.views().find(item => item.id === view.id)!;
  expect(vacated.layout).toEqual({ type: 'pane', id: expect.stringMatching(/^vacant-/), empty: true });
  expect(catalog.ownerOf('a')?.id).toBe(other.id);
  await expect.poll(() => updateViews.mock.calls.length).toBe(1);
  expect(updateViews.mock.calls[0][0].changes).toEqual([
    expect.objectContaining({ id: view.id, baseRevision: 2, layout: vacated.layout }),
    expect.objectContaining({ id: other.id, baseRevision: 3, layout }),
  ]);
  catalog.put({ ...other, name: 'Latest', layout });
  resolveSave({ revision: 4, views: [{ ...vacated, revision: 4 }, { ...other, layout, revision: 4 }] });
  await expect.poll(catalog.pending).toBe(false);
  expect(updateViews.mock.calls[1][0].changes).toEqual([expect.objectContaining({ id: other.id, name: 'Latest', baseRevision: 4 })]);
});

it('rejects duplicate backend membership before publishing a snapshot', async () => {
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
    listViews: async () => ({ revision: 2, views: [view, { ...view, id: 'alias' }] }),
    updateViews: vi.fn(), onViewsChanged: () => () => undefined,
  } }); return <div />; }, document.body);
  await expect.poll(catalog.error).toBe('load');
  expect(catalog.ready()).toBe(false);
  expect(catalog.views().flatMap(view => splitWorkspaceItems(view.layout))).toEqual([]);
});


it('retains a unique local projection on conflicting remote transfers until explicit reload', async () => {
  let notify!: (snapshot: TerminalViewSnapshot) => void;
  const remote = { ...view, id: 'remote', revision: 3 };
  const listViews = vi.fn().mockResolvedValueOnce({ revision: 2, views: [view] })
    .mockResolvedValue({ revision: 3, views: [remote] });
  let catalog!: ReturnType<typeof createTerminalViewCatalog>;
  dispose = render(() => { catalog = createTerminalViewCatalog({ scope: () => 'env', connected: () => true, rpc: {
    listViews, updateViews: vi.fn(), onViewsChanged: handler => { notify = handler; return () => undefined; },
  } }); return <div />; }, document.body);
  await expect.poll(catalog.ready).toBe(true);
  catalog.put({ ...view, name: 'Local' });
  notify({ revision: 3, views: [remote] });
  expect(catalog.error()).toBe('save');
  expect(catalog.views()).toHaveLength(1);
  expect(catalog.ownerOf('a')?.name).toBe('Local');
  await catalog.reload();
  expect(catalog.error()).toBeNull();
  expect(catalog.pending()).toBe(false);
  expect(catalog.ownerOf('a')?.id).toBe('remote');
});
