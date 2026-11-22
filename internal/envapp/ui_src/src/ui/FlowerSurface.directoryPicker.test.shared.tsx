import type { FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { DirectoryFavorites } from '@floegence/floe-webapp-core/ui';
import { createDirectoryFavoritesClient } from '../../../../flower_ui/src/filePicker/directoryFavorites';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adapter, flush, renderSurfaceWithDraftCoordinator, settingsSnapshot, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { restoreTransportOutbox } from '../../../../flower_ui/src/transportOutbox';

beforeEach(async () => {
  // Mock launches have no canonical admission stream; isolate their durable requests.
  let outbox = await restoreTransportOutbox();
  for (const requestID of outbox.entries.keys()) outbox = outbox.drop(requestID);
  await outbox.flushPersistence();
  outbox.dispose();
});

const home = '/Users/alice';
const target = '/Volumes/team/project';
const context = { agentHomePathAbs: home, homePathAbs: home, defaultRootId: 'home', roots: [
  { id: 'home', label: 'Home', pathAbs: home, kind: 'home', permissions: { read: true, write: true } },
  { id: 'computer', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: false } },
] };
function button(label: string) { return Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === label)!; }
async function setup(pathContext = context, history: ReturnType<typeof thread>[] = [], favorites?: DirectoryFavorites, overrides: Partial<FlowerSurfaceAdapter> = {}) {
  const a = { ...adapter(), loadSettings: vi.fn(async () => ({ ...settingsSnapshot(), conversation_preferences: { revision: 1, working_dir: home, reasoning_by_model: {} } })), directoryFavorites: favorites ? () => favorites : undefined, listThreads: vi.fn(async () => history), openWorkingDirectoryInFileBrowser: vi.fn(async () => undefined), getWorkingDirectoryPathContext: vi.fn(async () => pathContext), ...overrides, listWorkingDirectoryEntries: vi.fn(overrides.listWorkingDirectoryEntries ?? (async (_input: { path: string; showHidden?: boolean }) => [])) };
  const drafts = createFlowerComposerDraftCoordinator();
  const host = renderSurfaceWithDraftCoordinator(a, drafts);
  await waitFor(() => host.querySelector<HTMLElement>('.flower-working-directory-select')?.title.includes(home) === true);
  const open = async () => {
    host.querySelector<HTMLButtonElement>('.flower-working-directory-select')!.click();
    await waitFor(() => !!document.querySelector('[data-filesystem-picker]'));
    await flush();
  };
  const navigate = async (path: string) => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Directory path"]')!;
    input.value = path; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    button('Go').click(); await waitFor(() => !button('Select').disabled);
  };
  const send = async () => {
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'Inspect this directory'; textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => !host.querySelector<HTMLButtonElement>('.flower-composer-submit')!.disabled);
    host.querySelector<HTMLButtonElement>('.flower-composer-submit')!.click();
    await waitFor(() => vi.mocked(a.launchTurn).mock.calls.length > 0);
  };
  return { a, host, open, navigate, send };
}
describe('Flower published absolute directory picker', () => {
  it('creates a directory through the published picker and commits it only on selection', async () => {
    const created = home + '/new project';
    let exists = false;
    const createWorkingDirectory = vi.fn(async () => { exists = true; });
    const f = await setup(context, [], undefined, { createWorkingDirectory, listWorkingDirectoryEntries: vi.fn(async () => exists ? [{ name: 'new project', path: created, isDirectory: true }] : []) });
    await f.open();
    expect(button('New folder')).toBeTruthy();
    button('New folder').click(); await flush();
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Folder name"]')!;
    input.value = 'new project'; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    button('Create').click();
    await waitFor(() => !!document.querySelector('[data-picker-row-path="' + created + '"]'));
    expect(createWorkingDirectory).toHaveBeenCalledExactlyOnceWith(created);
    expect(f.host.querySelector('.flower-working-directory-select')?.getAttribute('title')).toContain(home);
    document.querySelector<HTMLButtonElement>('[data-picker-row-path="' + created + '"]')!.click();
    await waitFor(() => !button('Select').disabled);
    button('Select').click(); await flush(); await f.send();
    expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({ working_dir: created }));
  });

  it('retains a failed creation name and preserves the draft when canceled', async () => {
    const createWorkingDirectory = vi.fn(async () => { throw { code: 403, message: 'write permission denied' }; });
    const f = await setup(context, [], undefined, { createWorkingDirectory }); await f.open();
    button('New folder').click(); await flush();
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Folder name"]')!;
    name.value = 'project'; name.dispatchEvent(new InputEvent('input', { bubbles: true })); button('Create').click();
    await waitFor(() => !!document.querySelector('[data-picker-create-folder] [role="alert"], [role="alert"]'));
    expect(name.value).toBe('project');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('permission to create');
    expect(createWorkingDirectory).toHaveBeenCalledExactlyOnceWith(home + '/project');
    document.querySelector<HTMLButtonElement>('[data-picker-create-folder] button[type=button]')!.click();
    await flush();
    expect(document.querySelector('[data-filesystem-picker]')).toBeTruthy();
    button('Cancel').click(); await flush(); await f.send();
    expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({ working_dir: home }));
  });

  it('does not offer creation when the host exposes only directory reads', async () => {
    const f = await setup(); await f.open(); expect(button('New folder')).toBeUndefined();
  });

  it('keeps favorites inside the picker without changing the draft until confirmation', async () => {
    let paths: string[] = [target]; let revision = 1;
    const client = createDirectoryFavoritesClient(async (method, path) => {
      if (method !== 'GET' && path) {
        paths = method === 'PUT' ? [path, ...paths.filter(item => item !== path)] : paths.filter(item => item !== path);
        revision++;
      }
      return {paths,revision};
    });
    const favorites = client.view(() => 'Favorites failed');
    try {
      await client.refresh();
      const f = await setup(context, [], favorites);
      expect(f.host.querySelector('button[aria-label="Favorite: ' + home + '"]')).toBeNull();
      await f.open();
      const star = document.querySelector<HTMLButtonElement>('button[aria-label="Favorite: ' + home + '"]')!;
      expect(star).toBeTruthy(); star.click();
      await waitFor(() => favorites.paths.includes(home));
      expect(f.host.querySelector('.flower-working-directory-select')?.getAttribute('title')).toContain(home);
      button('Favorites').click(); await flush();
      expect(button('Select').disabled).toBe(true);
      const shortcut = document.querySelector<HTMLButtonElement>('[data-picker-favorite-path="' + target + '"]')!;
      expect(shortcut).toBeTruthy(); shortcut.click();
      await waitFor(() => !button('Select').disabled);
      button('Cancel').click(); await flush();
      expect(f.host.querySelector('.flower-working-directory-select')?.getAttribute('title')).toContain(home);
      await f.send();
      expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({working_dir:home}));
      expect(favorites.paths).toEqual([home,target]);
    } finally {client.dispose();}
  });


  it('recommends unique recent conversation directories and validates them before draft confirmation', async () => {
    const f = await setup(context, [
      thread({ thread_id: 'older-pinned', project_dir: '/Volumes/older', updated_at_ms: 1, pinned_at_ms: 500 }),
      thread({ thread_id: 'recent', project_dir: target, updated_at_ms: 90 }),
      thread({ thread_id: 'duplicate', project_dir: target + '/', updated_at_ms: 80 }),
      thread({ thread_id: 'other-project', project_dir: '/Volumes/other/project', updated_at_ms: 70 }),
      thread({ thread_id: 'third', project_dir: '/Volumes/third', updated_at_ms: 60 }),
      thread({ thread_id: 'invalid', project_dir: 'relative', updated_at_ms: 100 }),
      thread({ thread_id: 'child', parent_thread_id: 'recent', project_dir: '/Volumes/child-task', updated_at_ms: 110 }),
    ]);
    await f.open();
    const recents = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-picker-suggested-path]'));
    expect(recents.map(item => item.title)).toEqual([target, '/Volumes/other/project', '/Volumes/third', '/Volumes/older']);
    expect(button('Recently used').getAttribute('aria-selected')).toBe('true');
    expect(button('Home').closest('[role="tablist"]')).toBe(button('Recently used').parentElement);
    expect(document.querySelector('input[aria-label="Directory path"]')).toBeNull();
    expect(button('Select').disabled).toBe(true);
    recents[0].click();
    await waitFor(() => !button('Select').disabled);
    expect(f.a.listWorkingDirectoryEntries).toHaveBeenLastCalledWith({ path: target, showHidden: false });
    expect(f.host.querySelector('.flower-working-directory-select')?.getAttribute('title')).toContain(home);
    button('Cancel').click(); await flush();
    expect(f.host.querySelector('.flower-working-directory-select')?.getAttribute('title')).toContain(home);
    await f.open();
    document.querySelector<HTMLButtonElement>('[data-picker-suggested-path]')!.click();
    await waitFor(() => !button('Select').disabled);
    button('Select').click(); await flush();
    await f.send();
    expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({ working_dir: target }));
  });

  it('retains ten unique root conversation directories and truncates the eleventh', async () => {
    const history = Array.from({ length: 11 }, (_, index) => thread({ thread_id: 'recent-' + index, project_dir: '/srv/project-' + index, updated_at_ms: 100 - index }));
    history.push(thread({ thread_id: 'duplicate', project_dir: '/srv/project-0/', updated_at_ms: 200 }));
    history.push(thread({ thread_id: 'child', parent_thread_id: 'recent-0', project_dir: '/srv/child', updated_at_ms: 300 }));
    const f = await setup(context, history); await f.open();
    const recents = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-picker-suggested-path]'));
    expect(recents.map(item => item.title)).toEqual(Array.from({ length: 10 }, (_, index) => '/srv/project-' + index));
    recents[0].focus(); recents[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(recents[9]);
  });

  it('shows no recent tab when this environment has no conversation history', async () => {
    const f = await setup(); await f.open();
    expect(document.querySelector('[data-picker-suggestions]')).toBeNull();
  });

  it('keeps an unavailable recent directory unconfirmed and preserves the draft on cancel', async () => {
    const f = await setup(context, [thread({ project_dir: target })]);
    await f.open();
    f.a.listWorkingDirectoryEntries.mockRejectedValueOnce({ code: 404, message: 'Directory no longer exists' });
    document.querySelector<HTMLButtonElement>('[data-picker-suggested-path]')!.click();
    await waitFor(() => !!document.querySelector('[role="alert"]'));
    expect(button('Select').disabled).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Directory path"]')?.value).toBe(target);
    expect(f.host.querySelector('.flower-working-directory-select')?.getAttribute('title')).toContain(home);
    button('Cancel').click(); await flush();
    await f.send();
    expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({ working_dir: home }));
  });

  it('browses the draft from the header without changing the draft or opening its picker', async () => {
    const f = await setup();
    expect(f.host.querySelector('[data-flower-composer-control="working_dir"]')).toBeNull();
    expect(f.host.querySelector('.flower-empty-hero .flower-working-directory-select')).not.toBeNull();
    f.host.querySelector<HTMLButtonElement>('.flower-chat-header .flower-working-directory-browse')!.click();
    await flush();
    expect(f.a.openWorkingDirectoryInFileBrowser).toHaveBeenCalledExactlyOnceWith({ path: home });
    expect(document.querySelector('input[aria-label="Directory path"]')).toBeNull();
    await f.send();
    expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({ working_dir: home }));
  });

  it('retains the remembered directory even when the filesystem default root changes', async () => {
    const f = await setup({ ...context, defaultRootId: 'project', roots: [
      { id: 'project', label: 'Project', pathAbs: target, kind: 'custom', permissions: { read: true, write: false } },
    ] });
    await f.send();
    expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({ working_dir: home }));
  });
  it('commits an external path to the draft only on confirmation, and reopens at that path', async () => {
    const f = await setup();
    expect(f.a.getWorkingDirectoryPathContext).not.toHaveBeenCalled();
    await f.open(); await f.navigate(target);
    expect(f.a.getWorkingDirectoryPathContext).toHaveBeenCalledTimes(1);
    button('Cancel').click(); await flush();
    expect(f.host.querySelector<HTMLElement>('.flower-working-directory-select')?.title).toContain(home);
    await f.open(); await f.navigate(target); button('Select').click(); await flush();
    expect(f.a.getWorkingDirectoryPathContext).toHaveBeenCalledTimes(2);
    expect(f.host.querySelector<HTMLElement>('.flower-working-directory-select')?.title).toContain(target);
    f.host.querySelector<HTMLButtonElement>('.flower-working-directory-browse')!.click();
    await flush();
    expect(f.a.openWorkingDirectoryInFileBrowser).toHaveBeenCalledExactlyOnceWith({ path: target });
    await f.open();
    expect(f.a.listWorkingDirectoryEntries).toHaveBeenLastCalledWith({ path: target, showHidden: false });
    expect(f.a.listWorkingDirectoryEntries.mock.calls.some(([input]) => input.path.includes('/Users/alice/Volumes'))).toBe(false);
    expect(f.a.getWorkingDirectoryPathContext).toHaveBeenCalledTimes(3);
    button('Cancel').click(); await flush(); await f.send();
    expect(f.a.launchTurn).toHaveBeenCalledWith(expect.objectContaining({ working_dir: target }));
  });
});
