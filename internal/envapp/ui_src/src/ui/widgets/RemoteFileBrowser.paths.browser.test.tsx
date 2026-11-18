import '../../index.css';
import { FloeConfigProvider, LayoutProvider, NotificationProvider } from '@floegence/floe-webapp-core';
import { createSignal, Show } from 'solid-js';
import { DirectoryPicker } from '@floegence/floe-webapp-core/ui';
import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import { bindSessionHTTP, envDirectoryFavorites } from '../services/sessionHTTP';
import { render } from 'solid-js/web';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnvContext, type EnvContextValue } from '../pages/EnvContext';
import { DownloadContext } from '../downloads/DownloadContext';
import { createDownloadManager } from '../downloads/createDownloadManager';
import { FilePreviewContext } from './FilePreviewContext';
import { createFilePreviewController } from './createFilePreviewController';
import { RemoteFileBrowser } from './RemoteFileBrowser';
import { createI18nHelpers, I18nProvider, type RedevenLocale } from '../i18n';
import { loadEnvAppDictionary } from '../i18n/locales';
import { writeStoredLanguagePreference } from '../i18n/storage';

const home = '/Users/example-user';
const target = '/Volumes/ExampleDrive/code/floegence/floebrowser-projection-lifecycle';
const transport = vi.hoisted(() => ({ session: {}, list: vi.fn(), context: vi.fn(), repo: vi.fn(), capabilities: vi.fn(), summary: vi.fn(), workspace: vi.fn(), branches: vi.fn(), commits: vi.fn(), stashes: vi.fn(), statuses: vi.fn() }));
vi.mock('@floegence/floe-webapp-protocol', async () => ({
  ...await vi.importActual<typeof import('@floegence/floe-webapp-protocol')>('@floegence/floe-webapp-protocol'),
  useProtocol: () => ({ session: () => transport.session, status: () => 'connected', rpcTransport: () => null }),
}));
vi.mock('../protocol/redeven_v1', async () => ({
  ...await vi.importActual<typeof import('../protocol/redeven_v1')>('../protocol/redeven_v1'),
  useRedevenRpc: () => ({
    fs: { list: transport.list, getPathContext: transport.context },
    git: { resolveRepo: transport.repo, getCapabilities: transport.capabilities, getRepoSummary: transport.summary, listWorkspacePage: transport.workspace, listBranches: transport.branches, listCommits: transport.commits, listStashes: transport.stashes, listWorkspacePathStatuses: transport.statuses },
  }),
}));

let dispose: (() => void) | undefined;
let releaseFavorites: (() => void) | undefined;
function FavoritePickerFixture() {
  const picker = useEnvFilesystemPicker();
  const [open, setOpen] = createSignal(false);
  return <><button data-testid="open-favorites-picker" onClick={() => setOpen(true)}>Choose directory</button><DirectoryPicker {...picker} open={open()} onOpenChange={setOpen} initialPath={home} onSelect={() => {}} /></>;
}
beforeEach(() => {
  transport.session = {};
  transport.list.mockReset().mockImplementation(async ({ path }: { path: string }) => {
    if (path.startsWith(`${home}/Volumes`)) throw { code: 404, message: 'not found' };
    const prefix = path === '/' ? '/' : `${path}/`;
    const children = new Set([home, target, '/srv/project', `${target}/child`]
      .filter((directory) => directory.startsWith(prefix))
      .map((directory) => directory.slice(prefix.length).split('/')[0]!));
    return { entries: [...children].map((name) => ({ name, path: `${prefix}${name}`, isDirectory: true })) };
  });
  transport.context.mockReset().mockResolvedValue({
    homePathAbs: home, defaultRootId: 'home', roots: [
      { id: 'home', label: 'Home', pathAbs: home, kind: 'home', permissions: { read: true, write: true } },
      { id: 'computer', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: false } },
      { id: 'project', label: 'Team project', pathAbs: '/srv/project', kind: 'custom', permissions: { read: true, write: false } },
    ],
  });
  transport.repo.mockReset().mockResolvedValue({ available: false, gitAvailable: false });
  transport.capabilities.mockReset().mockResolvedValue({});
});
afterEach(() => { releaseFavorites?.(); releaseFavorites = undefined; dispose?.(); document.body.replaceChildren(); document.documentElement.classList.remove('dark'); vi.restoreAllMocks(); writeStoredLanguagePreference('en-US'); });

async function mountFiles(initialPath: string, placement: 'activity' | 'workbench' = 'activity', options: { storage?: Map<string, string>; restore?: boolean; unavailable?: boolean; picker?: boolean; locale?: RedevenLocale; width?: number; initialMode?: 'files' | 'git' } = {}) {
  writeStoredLanguagePreference(options.locale ?? 'en-US');
  const copy = createI18nHelpers(options.locale ?? 'en-US', await loadEnvAppDictionary(options.locale ?? 'en-US'));
  await page.viewport((options.width ?? 1200) + 80, 900);
  const storage = options.storage ?? new Map<string, string>();
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => {
    const [committed, setCommitted] = createSignal('');
    const [root, setRoot] = createSignal('');
    const [title, setTitle] = createSignal('');
    const preview = createFilePreviewController({ client: () => null, rpc: () => null, canWrite: () => false });
    const downloads = createDownloadManager({ source: { open: async () => { throw new Error('Downloads are outside this fixture'); } } });
    const context = {
      env_id: () => 'path-test', env: () => ({ permissions: { can_read: true, can_write: true, can_execute: false } }),
      settingsSeq: () => 0, viewMode: () => placement, filesSidebarOpen: () => true,
      setFilesSidebarOpen: () => {},
    } as unknown as EnvContextValue;
    return <I18nProvider><FloeConfigProvider config={{ storage: { namespace: 'files-path-test', adapter: {
      getItem: (key) => storage.get(key) ?? (options.initialMode && key.includes('remote-file-browser:page-mode:') ? JSON.stringify(options.initialMode) : null),
      setItem: (key, value) => { storage.set(key, value); },
      removeItem: (key) => { storage.delete(key); },
    } } }}><LayoutProvider><NotificationProvider>
      <EnvContext.Provider value={context}><DownloadContext.Provider value={downloads}>
        <FilePreviewContext.Provider value={{ controller: preview, openPreview: preview.openPreview, closePreview: preview.closePreview }}>
          <div data-testid="files-surface" style={{ height: '740px', width: `${options.width ?? 1200}px`, transform: placement === 'workbench' ? 'translate(20px, 10px) scale(0.9)' : undefined }}>
            <RemoteFileBrowser initialPathOverride={options.restore ? undefined : initialPath} widgetId={placement === 'workbench' ? 'paths-widget' : undefined}
              onCommittedPathChange={(path, rootId) => { setCommitted(path); setRoot(rootId ?? ''); }} onTitleChange={setTitle} />
          </div>
          <Show when={options.picker}><FavoritePickerFixture /></Show>
          <output data-testid="committed-path">{committed()}</output>
          <output data-testid="committed-root">{root()}</output>
          <output data-testid="files-title">{title()}</output>
        </FilePreviewContext.Provider>
      </DownloadContext.Provider></EnvContext.Provider>
    </NotificationProvider></LayoutProvider></FloeConfigProvider></I18nProvider>;
  }, host);
  if (options.unavailable) {
    await expect.poll(() => host.querySelector('[data-testid="file-browser-navigation-failure"]')).not.toBeNull();
  } else {
    await expect.poll(() => host.querySelector('[data-testid="committed-path"]')?.textContent).toBe(initialPath);
  }
  const committedPath = () => host.querySelector('[data-testid="committed-path"]')?.textContent;
  const savedPaths = () => [...storage.entries()].filter(([key]) => key.includes('files:lastPath:')).map(([, value]) => JSON.parse(value));
  const enter = async (value: string) => {
    const breadcrumb = page.getByRole('navigation', { name: copy.t('files.breadcrumbLabel'), exact: true }).element();
    const current = [...breadcrumb.querySelectorAll<HTMLButtonElement>('button')].find(button => button.title === copy.t('files.goToPath'))!;
    expect(current).toBeTruthy();
    await userEvent.click(current);
    const input = page.getByRole('textbox', { name: copy.t('files.goToPath'), exact: true });
    await input.fill(value);
    await userEvent.keyboard('{Enter}');
  };
  transport.list.mockClear();
  return { host, storage, savedPaths, committedPath, enter };
}

describe('Native Files/Git control through the real retained workspaces', () => {
  it.each([
    ['activity', 1180, 'files'], ['activity', 375, 'git'],
    ['workbench', 900, 'git'], ['workbench', 680, 'files'],
  ] as const)('keeps one visible control through cold %s at %i px in %s mode', async (placement, width, initialMode) => {
    transport.repo.mockResolvedValue({ available: true, gitAvailable: true, repoRootPath: target, headRef: 'main' });
    transport.capabilities.mockResolvedValue({ workspaceRevisionV1: true, workspaceDirectoryScopeV1: true, workspacePathStatusV1: true, stashSectionDiffV1: true });
    transport.summary.mockResolvedValue({ repoRootPath: target, headRef: 'main', workspaceRevision: 'mode-test', workspaceSummary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 } });
    transport.workspace.mockImplementation(async request => ({ repoRootPath: target, section: request.section, workspaceRevision: 'mode-test', items: [], summary: {}, totalCount: 0, nextOffset: 0, hasMore: false }));
    transport.statuses.mockResolvedValue({ repoRootPath: target, workspaceRevision: 'mode-test', items: [] });
    transport.branches.mockResolvedValue({ repoRootPath: target, currentRef: 'main', local: [{ name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true }], remote: [] });
    transport.commits.mockResolvedValue({ repoRootPath: target, commits: [], hasMore: false, nextOffset: 0 });
    transport.stashes.mockResolvedValue({ repoRootPath: target, stashes: [] });
    const { host } = await mountFiles(target, placement, { width, initialMode });
    await expect.poll(() => host.querySelectorAll('[data-browser-mode-switch]').length).toBe(1);
    const control = host.querySelector<HTMLElement>('[data-browser-mode-switch]')!;
    const buttons = [...control.querySelectorAll<HTMLButtonElement>('button')];
    const visibleMode = () => control.closest('[data-browser-mode-panel][data-state="active"]')?.getAttribute('data-browser-mode-panel');
    await expect.poll(visibleMode).toBe(initialMode);
    await userEvent.click(buttons[1]);
    const changesTab = page.getByRole('tab', { name: 'Changes', exact: true });
    for (const source of ['Commit Graph', 'Stashes', 'Branches']) {
      if (source === 'Stashes') {
        await userEvent.click(host.querySelector<HTMLButtonElement>('[data-floe-tab-id="stashes"]')!);
        await expect.poll(() => host.querySelector<HTMLElement>('[data-git-stash-embedded]')?.checkVisibility({ checkVisibilityCSS: true })).toBe(true);
      } else {
        await page.getByRole('tab', { name: source, exact: true }).click();
        const id = source === 'Branches' ? 'branches' : 'history';
        await expect.poll(() => host.querySelector<HTMLElement>(`[data-testid="git-main-subview-${id}"]`)?.checkVisibility({ checkVisibilityCSS: true })).toBe(true);
      }
      changesTab.element().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const frames: string[][] = [];
      for (let frame = 0; frame < 8; frame++) {
        frames.push([...host.querySelectorAll<HTMLElement>('[data-testid^="git-main-subview-"]')].filter(el => el.checkVisibility({ checkVisibilityCSS: true })).map(el => el.dataset.testid!));
        await new Promise(requestAnimationFrame);
      }
      expect(frames.every(visible => !visible.includes('git-main-subview-history') && !visible.includes('git-main-subview-branches'))).toBe(true);
      await expect.poll(() => host.querySelector<HTMLElement>('[data-testid="git-main-subview-changes"]')?.checkVisibility({ checkVisibilityCSS: true })).toBe(true);
    }
    for (const mode of ['git', 'files', 'git', 'files'] as const) {
      const button = buttons[mode === 'git' ? 1 : 0];
      await expect.poll(() => button.disabled).toBe(false);
      await userEvent.click(button);
      await expect.poll(visibleMode).toBe(mode);
      expect(host.querySelectorAll('[data-browser-mode-switch]')).toHaveLength(1);
      expect(host.querySelector('[data-browser-mode-switch]')).toBe(control);
      expect(control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).toBe(true);
      expect(document.activeElement).toBe(button);
      expect(control.getBoundingClientRect().width).toBeGreaterThan(150);
      expect(button.getAttribute('aria-checked')).toBe('true');
    }
  });
});

describe('Files quick access navigation feedback', () => {
  async function mountShortcuts(paths = [target], placement: 'activity' | 'workbench' = 'activity') {
    releaseFavorites = bindSessionHTTP({ fetch: async () => new Response(JSON.stringify({ ok: true, data: { paths, revision: 1 } })), events: async function*() {} });
    const f = await mountFiles(home, placement);
    await envDirectoryFavorites(() => 'Failed')!.onRefresh!();
    await expect.poll(() => f.host.querySelector('[data-file-shortcut-path="' + paths[0] + '"]')).not.toBeNull();
    const shortcut = (path: string) => f.host.querySelector<HTMLButtonElement>('[data-file-shortcut-path="' + path + '"] button')!;
    const active = () => [...f.host.querySelectorAll('[data-file-shortcut-active="true"]')].map(row => row.getAttribute('data-file-shortcut-path'));
    return { ...f, shortcut, active };
  }

  it.each(['activity', 'workbench'] as const)('shows the latest intent immediately before an aborted response settles in %s', async placement => {
    const f = await mountShortcuts([target], placement);
    let release!: (value: { entries: [] }) => void;
    const response = new Promise<{ entries: [] }>(resolve => { release = resolve; });
    const initialList = transport.list.getMockImplementation()!;
    transport.list.mockImplementation((request, options) => request.path === target ? response : initialList(request, options));
    try {
      f.shortcut(target).click();
      expect(f.active()).toEqual([target]);
      await expect.poll(() => transport.list.mock.calls.some(([request]) => request.path === target)).toBe(true);
      expect(f.active()).toEqual([target]);
      expect(f.shortcut(target).getAttribute('aria-busy')).toBe('true');
      expect(f.host.querySelectorAll('[data-filesystem-locations] [aria-current="page"]')).toHaveLength(0);
      expect(f.committedPath()).toBe(home);
      f.shortcut('/srv/project').click();
      await expect.poll(f.committedPath).toBe('/srv/project');
      expect(f.active()).toEqual(['/srv/project']);
      release({ entries: [] });
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      expect(f.committedPath()).toBe('/srv/project');
      expect(f.active()).toEqual(['/srv/project']);
      await expect.poll(f.savedPaths).toEqual(['/srv/project']);
    } finally { release({ entries: [] }); }
  });

  it('presents a visited shortcut immediately while revalidating its own snapshot', async () => {
    const list = transport.list.getMockImplementation()!;
    transport.list.mockImplementation(async (request, options) => {
      const result = await list(request, options);
      return { entries: [...result.entries, { name: 'identity.txt', path: request.path + '/identity.txt', isDirectory: false }] };
    });
    const f = await mountShortcuts();
    f.shortcut(target).click();
    await expect.poll(f.committedPath).toBe(target);
    expect(f.host.querySelector('[data-file-browser-item-path="' + target + '/identity.txt"]')).not.toBeNull();
    let release!: (value: { entries: [] }) => void;
    const response = new Promise<{ entries: [] }>(resolve => { release = resolve; });
    transport.list.mockImplementation(({ path }: { path: string }) => path === home ? response : Promise.resolve({ entries: [] }));
    try {
      f.shortcut(home).click();
      expect(f.active()).toEqual([home]);
      await expect.poll(() => transport.list.mock.calls.some(([request]) => request.path === home)).toBe(true);
      expect(f.active()).toEqual([home]);
      expect(f.shortcut(home).getAttribute('aria-current')).toBe('page');
      expect(f.shortcut(home).getAttribute('aria-busy')).toBe('true');
      expect(f.committedPath()).toBe(target);
      expect(f.host.querySelector('[data-file-browser-item-path="' + home + '/identity.txt"]')).not.toBeNull();
      expect(f.host.querySelector('[data-file-browser-item-path="' + target + '/identity.txt"]')).toBeNull();
      release({ entries: [] });
      await expect.poll(f.committedPath).toBe(home);
      expect(f.shortcut(home).getAttribute('aria-busy')).not.toBe('true');
      await expect.poll(f.savedPaths).toEqual([home]);
    } finally { release({ entries: [] }); }
  });
  it('accepts a fresh A to B to A intent before the retired A response settles', async () => {
    const f = await mountShortcuts();
    let rejectOld!: (reason: unknown) => void;
    const old = new Promise<never>((_resolve, reject) => { rejectOld = reject; });
    const initialList = transport.list.getMockImplementation()!;
    let targetReads = 0;
    transport.list.mockImplementation((request, options) => {
      if (request.path === target && ++targetReads === 1) return old;
      return initialList(request, options);
    });
    try {
      f.shortcut(target).click();
      await expect.poll(() => targetReads).toBe(1);
      f.shortcut(home).click();
      expect(f.active()).toEqual([home]);
      f.shortcut(target).click();
      expect(f.active()).toEqual([target]);
      await expect.poll(f.committedPath).toBe(target);
      expect(targetReads).toBe(2);
      rejectOld({ code: 403, message: 'permission denied' });
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      expect(f.committedPath()).toBe(target);
      expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
      await expect.poll(f.savedPaths).toEqual([target]);
    } finally { rejectOld(new Error('Retired read')); }
  });

  it('restores the readable shortcut on failure and permits retrying the same destination', async () => {
    const f = await mountShortcuts();
    const initialList = transport.list.getMockImplementation()!;
    let reject!: (reason: unknown) => void;
    const response = new Promise<never>((_resolve, fail) => { reject = fail; });
    transport.list.mockImplementation((request, options) => request.path === target ? response : initialList(request, options));
    f.shortcut(target).click();
    expect(f.active()).toEqual([target]);
    await expect.poll(() => transport.list.mock.calls.some(([request]) => request.path === target)).toBe(true);
    reject({ code: 403, message: 'permission denied' });
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).not.toBeNull();
    expect(f.active()).toEqual([home]);
    expect(f.shortcut(home).getAttribute('aria-current')).toBe('page');
    expect(f.shortcut(target).getAttribute('aria-busy')).not.toBe('true');
    expect(f.committedPath()).toBe(home);
    transport.list.mockImplementation(initialList);
    f.shortcut(target).click();
    await expect.poll(f.committedPath).toBe(target);
    expect(f.active()).toEqual([target]);
    expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
  });

  it('reveals hidden favorite segments only after their verified navigation succeeds', async () => {
    const hidden = home + '/.config/nested';
    const f = await mountShortcuts([hidden]);
    const initialList = transport.list.getMockImplementation()!;
    transport.list.mockImplementation((request, options) => {
      if (request.path === home) return Promise.resolve({ entries: [{ name: '.config', path: home + '/.config', isDirectory: true }] });
      if (request.path === home + '/.config') return Promise.resolve({ entries: [{ name: 'nested', path: hidden, isDirectory: true }] });
      return initialList(request, options);
    });
    f.shortcut(hidden).click();
    expect(f.active()).toEqual([hidden]);
    await expect.poll(f.committedPath).toBe(hidden);
    expect(transport.list.mock.calls.filter(([request]) => request.path.startsWith(home)).map(([request]) => request.showHidden)).toEqual([true, true, true]);
    expect(f.shortcut(hidden).getAttribute('aria-current')).toBe('page');
  });

  it('removes a denied cached snapshot and reports that exact destination', async () => {
    const f = await mountShortcuts();
    f.shortcut(target).click(); await expect.poll(f.committedPath).toBe(target);
    f.shortcut(home).click(); await expect.poll(f.committedPath).toBe(home);
    const initialList = transport.list.getMockImplementation()!;
    let reject!: (reason: unknown) => void;
    const response = new Promise<never>((_resolve, fail) => { reject = fail; });
    transport.list.mockImplementation((request, options) => request.path === target ? response : initialList(request, options));
    f.shortcut(target).click();
    expect(f.shortcut(target).getAttribute('aria-current')).toBe('page');
    await expect.poll(() => f.shortcut(target).getAttribute('aria-busy')).toBe('true');
    reject({ code: 403, message: 'permission denied' });
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-navigation-failure"]')?.textContent).toContain(target);
    expect(f.host.querySelector('[data-testid="file-browser-content-scroll-region"] [data-file-browser-item-id]')).toBeNull();
    expect(f.committedPath()).toBe(home);
    transport.list.mockImplementation(initialList);
    f.shortcut(target).click();
    await expect.poll(f.committedPath).toBe(target);
    expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
  });

  it('retries a cached shortcut after a transient revalidation failure', async () => {
    const f = await mountShortcuts();
    f.shortcut(target).click(); await expect.poll(f.committedPath).toBe(target);
    f.shortcut(home).click(); await expect.poll(f.committedPath).toBe(home);
    const initialList = transport.list.getMockImplementation()!;
    transport.list.mockImplementation((request, options) => request.path === target ? Promise.reject(new Error('Offline')) : initialList(request, options));
    f.shortcut(target).click();
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).not.toBeNull();
    expect(f.committedPath()).toBe(home);
    transport.list.mockImplementation(initialList);
    f.shortcut(target).click();
    await expect.poll(f.committedPath).toBe(target);
    expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
  });

  it('revalidates a cached destination after its earlier read was superseded', async () => {
    const f = await mountShortcuts();
    f.shortcut(target).click(); await expect.poll(f.committedPath).toBe(target);
    f.shortcut(home).click(); await expect.poll(f.committedPath).toBe(home);
    let release!: (value: { entries: [] }) => void;
    const response = new Promise<{ entries: [] }>(resolve => { release = resolve; });
    const initialList = transport.list.getMockImplementation()!;
    let reads = 0;
    transport.list.mockImplementation((request, options) => {
      if (request.path === '/srv/project') return response;
      if (request.path === target && ++reads === 1) return response;
      return initialList(request, options);
    });
    try {
      f.shortcut(target).click();
      await expect.poll(() => reads).toBe(1);
      f.shortcut('/srv/project').click();
      await expect.poll(() => transport.list.mock.calls.some(([request]) => request.path === '/srv/project')).toBe(true);
      f.shortcut(target).click();
      await expect.poll(f.committedPath).toBe(target);
      expect(reads).toBe(2);
      expect(f.active()).toEqual([target]);
    } finally { release({ entries: [] }); }
  });

  it('ignores a repeated current click and coalesces repeated pending clicks', async () => {
    const f = await mountShortcuts();
    f.shortcut(home).click();
    expect(transport.list).not.toHaveBeenCalled();
    let release!: (value: { entries: [] }) => void;
    const response = new Promise<{ entries: [] }>(resolve => { release = resolve; });
    const initialList = transport.list.getMockImplementation()!;
    transport.list.mockImplementation((request, options) => request.path === target ? response : initialList(request, options));
    try {
      f.shortcut(target).click();
      await expect.poll(() => transport.list.mock.calls.filter(([request]) => request.path === target).length).toBe(1);
      for (let index = 0; index < 5; index++) f.shortcut(target).click();
      expect(f.active()).toEqual([target]);
      expect(transport.list.mock.calls.filter(([request]) => request.path === target)).toHaveLength(1);
      release({ entries: [] });
      await expect.poll(f.committedPath).toBe(target);
    } finally { release({ entries: [] }); }
  });
});

describe('Files directory favorites across published pickers', () => {
  it.each([
    ['en-US', 'Favorite', 'Unfavorite'],
    ['zh-CN', '收藏', '取消收藏'],
    ['zh-TW', '收藏', '取消收藏'],
    ['ja-JP', 'お気に入りに追加', 'お気に入りから削除'],
    ['ko-KR', '즐겨찾기 추가', '즐겨찾기 해제'],
    ['de-DE', 'Favorisieren', 'Favorit entfernen'],
    ['es-ES', 'Añadir a favoritos', 'Quitar de favoritos'],
    ['fr-FR', 'Ajouter aux favoris', 'Retirer des favoris'],
    ['pt-BR', 'Favoritar', 'Desfavoritar'],
    ['ru-RU', 'В избранное', 'Убрать из избранного'],
  ] as const)('uses concise favorite actions in %s menus and star labels', async (locale, favorite, unfavorite) => {
    let paths: string[] = [];
    let revision = 0;
    releaseFavorites = bindSessionHTTP({fetch: async (_input, init) => {
      if (init?.method === 'PUT' || init?.method === 'DELETE') {
        const { path } = JSON.parse(String(init.body)) as { path: string };
        paths = init.method === 'PUT' ? [path] : [];
        revision++;
      }
      return new Response(JSON.stringify({ok:true,data:{paths,revision}}));
    }, events: async function*(){}});
    const f = await mountFiles(target, 'activity', {locale});
    const favorites = envDirectoryFavorites(() => 'Failed')!;
    await favorites.onRefresh!();
    const background = f.host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!;
    const openMenu = async (label: string) => {
      background.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,button:2,clientX:200,clientY:260}));
      await expect.poll(() => document.querySelector('[data-file-menu-item="directory-favorite"]')?.textContent?.trim()).toBe(label);
    };
    await openMenu(favorite);
    document.querySelector<HTMLElement>('[data-file-menu-item="directory-favorite"]')!.click();
    await expect.poll(() => favorites.paths).toEqual([target]);
    const star = [...f.host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === unfavorite + ': ' + target)!;
    expect(star).toBeTruthy();
    expect(star.title).toBe(unfavorite);
    await openMenu(unfavorite);
    document.querySelector<HTMLElement>('[data-file-menu-item="directory-favorite"]')!.click();
    await expect.poll(() => favorites.paths).toEqual([]);
    await expect.poll(() => star.getAttribute('aria-label')).toBe(favorite + ': ' + target);
  });

  it.each(['activity', 'workbench'] as const)('shares folder, tree, background and toolbar actions in %s', async placement => {
    let paths: string[] = [];
    let revision = 0;
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT' || init?.method === 'DELETE') {
        const {path} = JSON.parse(String(init.body)) as {path: string};
        const favorite = init.method === 'PUT';
        if (paths.includes(path) !== favorite) {
          paths = favorite ? [path, ...paths] : paths.filter(item => item !== path);
          revision++;
        }
      }
      return new Response(JSON.stringify({ok:true,data:{paths,revision}}));
    });
    releaseFavorites = bindSessionHTTP({fetch, events: async function*(){}});
    const list = transport.list.getMockImplementation()!;
    transport.list.mockImplementation(async (input: {path:string}) => {
      const response = await list(input);
      return input.path === target ? {entries:[...response.entries,{name:'readme.txt',path:target + '/readme.txt',isDirectory:false}]} : response;
    });
    const f = await mountFiles(target, placement, {picker:true});
    const favorites = envDirectoryFavorites(() => 'Failed')!;
    await favorites.onRefresh!();
    const childPath = target + '/child';
    const openMenu = async (element: HTMLElement) => {
      element.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,button:2,clientX:200,clientY:260}));
      await expect.poll(() => document.querySelector('[data-file-menu-item="directory-favorite"]')).not.toBeNull();
    };
    const chooseFavorite = async () => {
      document.querySelector<HTMLElement>('[data-file-menu-item="directory-favorite"]')!.click();
      await expect.poll(() => favorites.pendingPaths?.length).toBe(0);
    };
    for (const view of ['List','Grid']) {
      [...f.host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === view)!.click();
      await openMenu(f.host.querySelector<HTMLElement>('[data-file-browser-item-path="' + childPath + '"]')!);
      await chooseFavorite();
      await expect.poll(() => favorites.paths.includes(childPath)).toBe(view === 'List');
      expect(f.committedPath()).toBe(target);
    }
    const treeParent = f.host.querySelector<HTMLElement>('[data-tree-row-path="' + target + '"]')!;
    treeParent.parentElement!.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
    await expect.poll(() => f.host.querySelector('[data-tree-row-path="' + childPath + '"]')).not.toBeNull();
    await openMenu(f.host.querySelector<HTMLElement>('[data-tree-row-path="' + childPath + '"]')!);
    await chooseFavorite();
    await expect.poll(() => favorites.paths).toContain(childPath);
    await openMenu(f.host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!);
    await chooseFavorite();
    await expect.poll(() => favorites.paths).toEqual([target,childPath]);
    const root = f.host.querySelector<HTMLElement>('[data-filesystem-root-path="/"]')!;
    await openMenu(root);
    expect(document.querySelector('[data-file-menu-item="delete"]')).toBeNull();
    await chooseFavorite();
    await expect.poll(() => favorites.paths).toEqual(['/',target,childPath]);
    const rootButton = root.querySelector<HTMLButtonElement>('button')!;
    rootButton.focus(); rootButton.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'F10',shiftKey:true}));
    await expect.poll(() => document.querySelector('[data-file-menu-item="directory-favorite"]')).not.toBeNull();
    await chooseFavorite();
    await expect.poll(() => favorites.paths).toEqual([target,childPath]);
    const file = f.host.querySelector<HTMLElement>('[data-file-browser-item-path="' + target + '/readme.txt"]')!;
    file.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:200,clientY:260}));
    await expect.poll(() => document.querySelector('[role="menu"]')).not.toBeNull();
    expect(document.querySelector('[data-file-menu-item="directory-favorite"]')).toBeNull();
    document.querySelector<HTMLElement>('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    const currentStar = [...f.host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === 'Unfavorite: ' + target)!;
    expect(currentStar).toBeTruthy();
    currentStar.click();
    await expect.poll(() => favorites.paths).toEqual([childPath]);
    f.host.querySelector<HTMLButtonElement>('[data-testid="open-favorites-picker"]')!.click();
    await page.getByRole('tab', {name:'Favorites',exact:true}).click();
    await expect.poll(() => document.querySelector('[data-picker-favorite-path="' + childPath + '"]')).not.toBeNull();
    const selectedBefore = f.committedPath();
    document.querySelector<HTMLButtonElement>('[data-picker-favorite-path="' + childPath + '"]')!.click();
    await expect.poll(() => transport.list.mock.calls.some(([input]) => input.path === childPath)).toBe(true);
    expect(f.committedPath()).toBe(selectedBefore);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    const sidebar = f.host.querySelector<HTMLElement>('section[aria-label="Quick access"]')!;
    sidebar.querySelector<HTMLButtonElement>('button[title="' + childPath + '"]')!.click();
    await expect.poll(f.committedPath).toBe(childPath);
  });
});

describe('Files path entry through the published components and runtime navigation', () => {
  it.each([
    ['light', 1200, 'en-US', 'activity'],
    ['dark', 1200, 'zh-CN', 'activity'],
    ['light', 640, 'de-DE', 'workbench'],
    ['dark', 360, 'zh-TW', 'activity'],
  ] as const)('keeps recovery compact and actionable in %s at %ipx in %s %s', async (theme, width, locale, placement) => {
    const f = await mountFiles(target, placement, { locale });
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const surface = f.host.querySelector<HTMLElement>('[data-testid="files-surface"]')!;
    surface.style.width = width + 'px';
    surface.style.height = '640px';
    const requested = width === 1200 ? '/123123' : '/Volumes/' + 'long-folder-name/'.repeat(8) + 'project';
    transport.list.mockRejectedValue({ code: 404, message: 'not found' });
    await f.enter(requested);
    const copy = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
    const panel = () => f.host.querySelector<HTMLElement>('[data-testid="file-browser-navigation-failure"]');
    await expect.poll(() => panel()?.textContent).toContain(copy.t('files.navigationFailure.notFound'));
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-header-status"]')).toBeNull();
    const viewport = f.host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!;
    await expect.poll(() => viewport.scrollWidth).toBe(viewport.clientWidth);
    expect(panel()!.querySelector('dd')?.textContent).toBe(requested);
    expect(f.host.querySelector('[data-file-browser-item-path="' + target + '/child"]')).not.toBeNull();
    expect(f.committedPath()).toBe(target);
    const bounds = panel()!.getBoundingClientRect();
    for (const button of panel()!.querySelectorAll('button')) {
      const rect = button.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
      expect(rect.right).toBeLessThanOrEqual(bounds.right);
      expect(getComputedStyle(button).whiteSpace).toBe('nowrap');
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    }
    if (width === 1200) expect(bounds.height).toBeLessThan(190);
    await page.screenshot({ element: surface, path: '../../../node_modules/.cache/files-recovery/' + theme + '-' + width + '-' + locale + '.png' });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await page.getByRole('button', { name: copy.t('files.navigationFailure.copyPath'), exact: true }).click();
    expect(write).toHaveBeenCalledWith(requested);
    await page.getByRole('button', { name: copy.t('files.navigationFailure.dismiss'), exact: true }).click();
    expect(panel()).toBeNull();
    expect(f.committedPath()).toBe(target);
  });

  it('clears stale input validation when editing and keeps syntax feedback visible beside a recovery notice', async () => {
    const f = await mountFiles(target);
    const listExisting = transport.list.getMockImplementation()!;
    transport.list.mockRejectedValue({ code: 404, message: 'not found' });
    await f.enter('/123123');
    const input = page.getByRole('textbox', { name: 'Go to path', exact: true });
    await expect.poll(() => input.element().getAttribute('aria-invalid')).toBe('true');
    await input.fill('relative');
    expect(input.element().getAttribute('aria-invalid')).toBe('false');
    expect(input.element().hasAttribute('aria-describedby')).toBe(false);
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-header-status"]')?.textContent).toContain('Enter an absolute path');
    expect(document.getElementById(input.element().getAttribute('aria-describedby')!)?.textContent).toContain('Enter an absolute path');
    transport.list.mockImplementation(listExisting);
    await input.fill(home);
    await userEvent.keyboard('{Enter}');
    await expect.poll(f.committedPath).toBe(home);
    expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
    expect(f.host.querySelector('[data-testid="file-browser-header-status"]')).toBeNull();
  });

  it.each(['activity', 'workbench'] as const)('keeps long recovery paths and actions reachable in a narrow %s surface', async (placement) => {
    const longPath = `/Volumes/External drive/${'long-folder-'.repeat(16)}/project`;
    transport.list.mockRejectedValue({ code: 404, message: 'not found' });
    const f = await mountFiles(longPath, placement, { unavailable: true });
    const surface = f.host.querySelector<HTMLElement>('[data-testid="files-surface"]')!;
    surface.style.width = '640px';
    surface.style.height = '420px';
    const viewport = f.host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!;
    const path = viewport.querySelector<HTMLElement>('dd')!;
    expect(path.textContent).toBe(longPath);
    await expect.element(page.getByRole('heading', { name: 'project', exact: true })).toBeVisible();
    expect(getComputedStyle(path).textOverflow).not.toBe('ellipsis');
    expect(getComputedStyle(path).userSelect).toBe('text');
    await expect.poll(() => viewport.scrollWidth).toBe(viewport.clientWidth);
    expect(path.scrollWidth).toBe(path.clientWidth);
    await expect.element(page.getByRole('button', { name: 'Open Home', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open Home', exact: true }).click();
    await expect.poll(() => viewport.querySelector('dd')?.textContent).toBe(home);
    await expect.element(page.getByRole('heading', { name: 'example-user', exact: true })).toBeVisible();
  });

  it('keeps readable file contents with a dismissible notice after a transient refresh failure', async () => {
    const f = await mountFiles(target);
    transport.list.mockRejectedValue({ code: 503, message: 'connection lost' });
    await page.getByRole('button', { name: 'Refresh current directory', exact: true }).click();
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).not.toBeNull();
    expect(f.host.querySelector(`[data-file-browser-item-path="${target}/child"]`)).not.toBeNull();
    expect(f.committedPath()).toBe(target);
    await page.getByRole('button', { name: 'Dismiss folder navigation error', exact: true }).click();
    expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
    expect(f.host.querySelector(`[data-file-browser-item-path="${target}/child"]`)).not.toBeNull();
  });

  it.each(['activity', 'workbench'] as const)('keeps recovery readable and keyboard focus stable during a failed retry in %s', async (placement) => {
    transport.list.mockRejectedValue({ code: 404, message: 'not found' });
    const f = await mountFiles(target, placement, { unavailable: true });
    const panel = f.host.querySelector<HTMLElement>('[data-testid="file-browser-navigation-failure"]')!;
    const viewport = f.host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!;
    expect(viewport.contains(panel)).toBe(true);
    const retry = page.getByRole('button', { name: 'Retry', exact: true });
    const retryElement = retry.element();
    const geometry = () => [...panel.querySelectorAll('button')].map(button => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
    const beforeRetry = geometry();
    let reject!: (error: unknown) => void;
    transport.list.mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
    await retry.click();
    await expect.poll(() => panel.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(retryElement);
    expect(geometry()).toEqual(beforeRetry);
    expect(f.host.querySelector('.redeven-loading-curtain')).toBeNull();
    await userEvent.keyboard('{Enter}');
    expect(transport.list).toHaveBeenCalledTimes(1);
    reject({ code: 404, message: 'not found' });
    await expect.poll(() => panel.getAttribute('aria-busy')).toBe('false');
    expect(retry.element()).toBe(retryElement);
    expect(geometry()).toEqual(beforeRetry);
    expect(document.activeElement).toBe(retryElement);
    expect(f.committedPath()).toBe('');
    expect(f.savedPaths()).toEqual([]);

    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await page.getByRole('button', { name: 'Copy path', exact: true }).click();
    expect(write).toHaveBeenCalledWith(target);
    await expect.element(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
  });

  it.each(['activity', 'workbench'] as const)('settles a deleted restored directory in %s until the user retries', async (placement) => {
    const existing = await mountFiles(target, placement);
    await expect.poll(existing.savedPaths).toContain(target);
    dispose?.();
    document.body.replaceChildren();
    const listExisting = transport.list.getMockImplementation()!;
    let available = false;
    let attempts = 0;
    transport.list.mockImplementation(async (request) => {
      if (request.path === target) {
        attempts += 1;
        if (!available) throw { code: 404, message: 'not found' };
      }
      return listExisting(request);
    });
    const restored = await mountFiles(target, placement, { storage: existing.storage, restore: true, unavailable: true });
    expect(attempts).toBe(1);
    expect(restored.committedPath()).toBe('');
    expect(restored.savedPaths()).toEqual([target]);
    expect(restored.host.querySelector('[data-testid="file-browser-content-scroll-region"]')?.textContent).not.toContain('This folder is empty');
    await page.getByRole('radio', { name: 'List', exact: true }).click();
    expect(attempts).toBe(1);
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect.poll(() => restored.host.querySelector('[data-testid="file-browser-navigation-failure"]')).not.toBeNull();
    expect(attempts).toBe(2);
    expect(restored.savedPaths()).toEqual([target]);
    available = true;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect.poll(restored.committedPath).toBe(target);
    expect(attempts).toBe(3);
    expect(restored.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
    expect(restored.host.querySelector(`[data-file-browser-item-path="${target}/child"]`)).not.toBeNull();
  });

  it('updates the recovery panel when the parent is unavailable and recovers through Home', async () => {
    const f = await mountFiles(target);
    const listExisting = transport.list.getMockImplementation()!;
    transport.list.mockImplementation(async (request) => {
      if (request.path.startsWith('/Volumes')) throw { code: 404, message: 'not found' };
      return listExisting(request);
    });
    await page.getByRole('button', { name: 'Refresh current directory', exact: true }).click();
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).not.toBeNull();
    await page.getByRole('button', { name: 'Open parent folder', exact: true }).click();
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-navigation-failure"] dd')?.textContent).toBe('/Volumes/ExampleDrive/code/floegence');
    expect(f.committedPath()).toBe(target);
    await page.getByRole('button', { name: 'Open Home', exact: true }).click();
    await expect.poll(f.committedPath).toBe(home);
    expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
    await expect.poll(f.savedPaths).toContain(home);
  });

  it('keeps a deleted current directory unavailable until the user opens its parent', async () => {
    const f = await mountFiles(target);
    const listExisting = transport.list.getMockImplementation()!;
    transport.list.mockImplementation(async (request) => {
      if (request.path === target) throw { code: 404, message: 'not found' };
      return listExisting(request);
    });
    await page.getByRole('button', { name: 'Refresh current directory', exact: true }).click();
    await expect.poll(() => f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).not.toBeNull();
    expect(f.committedPath()).toBe(target);
    expect(transport.list.mock.calls.map(([request]) => request.path)).toEqual([target]);
    expect(f.host.querySelector('[data-testid="file-browser-content-scroll-region"] [data-file-browser-item-path]')).toBeNull();
    await page.getByRole('button', { name: 'Open parent folder', exact: true }).click();
    await expect.poll(f.committedPath).toBe('/Volumes/ExampleDrive/code/floegence');
    await expect.poll(f.savedPaths).toContain('/Volumes/ExampleDrive/code/floegence');
    expect(f.host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
  });

  it.each([
    { start: home, placement: 'activity' as const },
    { start: '/', placement: 'workbench' as const },
  ])('opens an external absolute path from $start in $placement', async ({ start, placement }) => {
    const f = await mountFiles(start, placement);
    await f.enter(`${target}/`);
    await expect.poll(f.committedPath).toBe(target);
    expect(transport.list.mock.calls.some(([request]) => request.path === target)).toBe(true);
    expect(transport.list.mock.calls.some(([request]) => request.path.startsWith(`${home}/Volumes`))).toBe(false);
    expect(f.host.querySelector('[data-testid="committed-root"]')?.textContent).toBe('computer');
    expect(f.host.querySelector('[data-testid="files-title"]')?.textContent).toContain('floebrowser-projection-lifecycle');
    expect(f.host.querySelector(`[data-file-browser-item-path="${target}/child"]`)).not.toBeNull();
    await expect.poll(f.savedPaths).toContain(target);
  });

  it.each([
    [404, 'not found', 'This folder no longer exists or its volume is not mounted.'],
    [400, 'path is not a directory', 'The requested path is not a folder.'],
    [403, 'path outside filesystem scope', 'This folder is outside the filesystem roots authorized for this environment.'],
    [403, 'read permission denied', 'Your current session does not have permission to read this folder.'],
    [403, 'host filesystem permission denied', 'The operating system denied access to this folder.'],
    [503, 'connection lost', 'The connection is not ready or the filesystem service is temporarily unavailable. Your current location was kept.'],
  ])('retains the committed directory and input for runtime failure %s %s', async (code, message, copy) => {
    const f = await mountFiles(home);
    await expect.poll(f.savedPaths).toContain(home);
    transport.list.mockRejectedValue({ code, message });
    await f.enter(target);
    const notice = () => f.host.querySelector<HTMLElement>('[data-testid="file-browser-navigation-failure"]');
    await expect.poll(() => notice()?.textContent).toContain(copy);
    const input = f.host.querySelector<HTMLInputElement>('input[aria-label="Go to path"]')!;
    await expect.poll(() => input.getAttribute('aria-invalid')).toBe('true');
    expect(f.host.querySelector('[data-testid="file-browser-header-status"]')).toBeNull();
    const description = document.getElementById(input.getAttribute('aria-describedby')!);
    expect(description?.textContent).toBe(copy);
    expect(notice()?.contains(description)).toBe(true);
    expect(notice()!.getBoundingClientRect().height).toBeLessThan(code === 403 ? 230 : 190);
    expect(f.committedPath()).toBe(home);
    expect(f.host.querySelector<HTMLInputElement>('input[aria-label="Go to path"]')?.value).toBe(target);
    expect(f.savedPaths()).toEqual([home]);
  });

  it('keeps the newer root selection when an older directory response arrives late', async () => {
    const f = await mountFiles(home);
    let resolve!: (value: { entries: [] }) => void;
    const response = new Promise<{ entries: [] }>((done) => { resolve = done; });
    transport.list.mockImplementation(({ path }: { path: string }) => path === target ? response : Promise.resolve({ entries: [] }));
    await f.enter(target);
    await expect.poll(() => transport.list.mock.calls.some(([request]) => request.path === target)).toBe(true);
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    resolve({ entries: [] });
    await expect.poll(() => f.host.querySelector('input[aria-label="Go to path"]')?.getAttribute('aria-invalid')).toBe('true');
    expect(f.committedPath()).toBe(home);
    await expect.poll(f.savedPaths).toEqual([home]);
  });
});
