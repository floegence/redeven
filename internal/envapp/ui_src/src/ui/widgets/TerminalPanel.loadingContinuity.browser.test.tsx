import '../../index.css';

import { createSignal, ErrorBoundary } from 'solid-js';
import { removeSplitWorkspaceItem, splitWorkspaceItems, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';
import { commands, page, userEvent } from 'vitest/browser';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { terminalSettingsResource } from '../services/terminalSettingsTargets';
import { personalUIFixture } from '../../test/personalUIFixture';
import type { TerminalGroup } from '../protocol/redeven_v1/sdk/terminal';

const layoutState = vi.hoisted(() => ({ mobile: false, active: (() => true) as () => boolean }));
const protocolState = vi.hoisted(() => ({
  client: (() => null) as () => object | null,
  status: (() => 'connected') as () => string,
}));
const envState = vi.hoisted(() => ({ allowed: (() => true) as () => boolean, id: (() => 'env-1') as () => string, openSettings: vi.fn() }));
const rpcState = vi.hoisted(() => ({
  sessions: [] as any[],
  extraGroups: [] as TerminalGroup[],
  installedAgents: [] as string[],
  views: [] as any[],
  viewRevision: 1,
  createSession: vi.fn(),
  viewListeners: new Set<(snapshot: { revision: number; views: any[] }) => void>(),
}));
const runtimeState = vi.hoisted(() => ({
  propsBySession: new Map<string, any>(),
}));
const flowerLauncher = vi.hoisted(() => vi.fn());
const preferencesStore = vi.hoisted(() => new Map<string,unknown>());

vi.mock('@floegence/floe-webapp-protocol', () => ({
  useProtocol: () => ({ session: protocolState.client, status: protocolState.status }),
  ProtocolNotConnectedError: class extends Error {},
  RpcError: class extends Error {},
}));

vi.mock('@floegence/floe-webapp-core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core')>(),
  useCurrentWidgetId: () => null,
  useLayout: () => ({ isMobile: () => layoutState.mobile }),
  useNotification: () => ({ error: vi.fn(), info: vi.fn(), success: vi.fn() }),
  useResolvedFloeConfig: () => ({
    persist: { load: (key: string, fallback: unknown) => preferencesStore.get(key) ?? fallback, save:(key:string,value:unknown) => preferencesStore.set(key,value), debouncedSave: vi.fn() },
  }),
  useTheme: () => ({ resolvedTheme: () => 'dark', shellPresetForMode: () => null }),
  useViewActivation: () => ({ id: 'terminal-continuity', visible: layoutState.active, active: layoutState.active, activationSeq: () => 0 }),
}));

vi.mock('../pages/EnvContext', () => ({
  useEnvContext: () => {
    const env = Object.assign(
      () => ({ permissions: { can_read: true, can_write: envState.allowed(), can_execute: envState.allowed() } }),
      { state: 'ready' },
    );
    return {
      env_id: () => envState.id(),
      env,
      resourceCacheAccess: () => ({ phase: 'ready' }),
      viewMode: () => 'activity',
      setViewMode: vi.fn(),
      openDebugConsole: vi.fn(),
      openSettings: envState.openSettings,
      openFileBrowserAtPath: vi.fn(async () => undefined),
      openFlowerTurnLauncher: flowerLauncher,
    };
  },
}));

vi.mock('../protocol/redeven_v1', () => ({
  useRedevenRpc: () => ({
    terminal: {
      listViews: vi.fn(async (projectId) => ({ projectId, revision: rpcState.viewRevision, views: [...rpcState.views] })),
      updateViews: vi.fn(async ({ changes, projectId }) => {
        for (const req of changes) {
          const previous = rpcState.views.find(view => view.id === req.id);
          if ((previous?.revision ?? 0) !== req.baseRevision) throw new Error('conflict');
        }
        const revision = ++rpcState.viewRevision;
        for (const req of changes) {
          rpcState.views = rpcState.views.filter(view => view.id !== req.id);
          if (!('delete' in req)) rpcState.views.push({ id: req.id, name: req.name, home: req.home, layout: req.layout, revision, createdAtMs: 1, updatedAtMs: 1 });
        }
        return { projectId, revision, views: [...rpcState.views] };
      }),
      onViewsChanged: vi.fn(listener => {
        rpcState.viewListeners.add(listener);
        return () => rpcState.viewListeners.delete(listener);
      }),
      listSessions: vi.fn(async () => ({ sessions: rpcState.sessions })),
      listGroups: vi.fn(async (projectId) => ({
        projectId,
        shellInventory: {default:'sh', choices:[], installedAgents:[...rpcState.installedAgents]},
        groups: projectId ? rpcState.extraGroups : [{
          id: 'default',
          name: 'Default',
          defaultWorkingDir: '/',
          sortOrder: 0,
          createdAtMs: 1,
          updatedAtMs: 1,
          isDefault: true,
        }, ...rpcState.extraGroups],
        revision: 1,
      })),
      createSession: rpcState.createSession,
      deleteSession: vi.fn(),
      onSessionsChanged: vi.fn(() => () => undefined),
      onGroupCatalogChanged: vi.fn(() => () => undefined),
      onForegroundCommandUpdate: vi.fn(() => () => undefined),
      onOutputActivityUpdate: vi.fn(() => () => undefined),
      onExecutionContextUpdate: vi.fn(() => () => undefined),
      onWorkStateUpdate: vi.fn(() => () => undefined),
    },
    fs: {
      getPathContext: vi.fn(async () => ({ agentHomePathAbs: '/Users/test' })),
      list: vi.fn(async () => ({ entries: [] })),
      readFile: vi.fn(async () => ({ content: '{}' })),
    },
  }),
}));

vi.mock('../services/terminalTransport', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/terminalTransport')>(),
  createTerminalConnId: () => 'terminal-loading-continuity-browser',
  createRedevenTerminalLiveBundle: () => ({
    transport: {
      syncConnectionEpoch: vi.fn(),
      forgetSession: vi.fn(),
      dispose: vi.fn(),
    },
    eventSource: {},
  }),
}));

vi.mock('./FilePreviewContext', () => ({
  useFilePreviewContext: () => ({
    controller: {},
    openPreview: vi.fn(async () => undefined),
    closePreview: vi.fn(),
  }),
}));

vi.mock('./TerminalSessionRuntime', () => ({
  TerminalSessionRuntime: (props: any) => {
    runtimeState.propsBySession.set(props.session.id, props);
    return (
      <div
        class="redeven-terminal-surface"
        data-terminal-runtime-session={props.session.id}
        data-terminal-runtime-parent-loading={
          props.initialLoadingCurtainOwnedByParent?.() ? 'true' : 'false'
        }
      >
        Terminal surface
      </div>
    );
  },
}));

import { TerminalSessionCatalogProvider } from '../services/terminalSessionCatalog';
import type { TerminalPanelSessionOperations } from './TerminalPanel';
import { ProjectTerminalWorkspace } from '../pages/ProjectTerminalWorkspace';
import { TerminalPanel } from './TerminalPanel';
import { installTerminalTheme, useTerminalPreferences } from '../services/terminalPreferences';
import { redevenTerminalPresets, terminalPresetDocument } from '../services/terminalThemeDocument';
import type { FlowerPageContextRegistrar } from '../flower/flowerPageContext';
import { flowerPageContextSnapshot } from '../flower/flowerPageContext';
import type { SemanticTerminalViewportHandle } from './semanticTerminalViewport';

let disposeRendered: (() => void) | null = null;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createdSession(id = 'created-session') {
  return {
    id,
    groupId: 'default',
    name: 'Workspace',
    workingDir: '/workspace',
    createdAtMs: 10,
    lastActiveAtMs: 10,
    isActive: true,
  };
}

function visibleElements(root: ParentNode, selector: string): Element[] {
  return [...root.querySelectorAll(selector)].filter((element) => (
    element.getClientRects().length > 0
    && getComputedStyle(element).visibility !== 'hidden'
  ));
}

function drawerInset(host: ParentNode) {
  const toolbar = host.querySelector<HTMLElement>('.terminal-workspace-toolbar')!;
  const drawer = toolbar.querySelector('[data-testid="terminal-session-drawer-open"]')!;
  return drawer.getBoundingClientRect().left - toolbar.getBoundingClientRect().left;
}

function renderCreateFlow(createSession: TerminalPanelSessionOperations['createSession'], registerPageContext?: FlowerPageContextRegistrar, deleteSession = vi.fn(async (_id: string) => undefined)) {
  const host = document.createElement('div');
  Object.assign(host.style, { width: '960px', height: '640px' });
  document.body.append(host);
  disposeRendered = render(() => (
    <TerminalSessionCatalogProvider accessReady>
      <TerminalPanel
        variant="panel"
        registerPageContext={registerPageContext}
        openSessionRequest={{
          requestId: 'create-workspace-terminal',
          workingDir: '/workspace',
          preferredName: 'Workspace',
        }}
        sessionOperations={{ createSession, deleteSession: async id => {
          await deleteSession(id);
          const view = rpcState.views.find(item => splitWorkspaceItems(item.layout).includes(id));
          if (!view) return;
          const layout = removeSplitWorkspaceItem(view.layout, id) ?? { type: 'pane', id: crypto.randomUUID(), empty: true };
          const revision = ++rpcState.viewRevision;
          rpcState.views = rpcState.views.map(item => item === view ? { ...view, layout, revision } : item);
          for (const notify of rpcState.viewListeners) notify({ revision, views: rpcState.views });
        } }}
      />
    </TerminalSessionCatalogProvider>
  ), host);
  return host;
}

function menuContrast() {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const luminance = (paint: string) => {
    canvas.fillStyle = paint; canvas.fillRect(0, 0, 1, 1);
    const [red, green, blue] = Array.from(canvas.getImageData(0, 0, 1, 1).data, byte => {
      const channel = byte / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrast = (option: Element) => {
    const style = getComputedStyle(option);
    const ink = luminance(style.color), surface = luminance(style.backgroundColor);
    return (Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05);
  };
  return contrast;
}

describe('TerminalPanel loading continuity', () => {
  it('retains an externally opened drawer through the initial inactive mount', async () => {
    await page.viewport(393, 740);
    layoutState.mobile = true;
    const [active, setActive] = createSignal(false);
    const [open, setOpen] = createSignal(true);
    layoutState.active = active;
    const host = document.createElement('div');
    Object.assign(host.style, { width: '393px', height: '640px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady>
      <TerminalPanel variant="panel" mobileSessionsOpen={open()} onMobileSessionsOpenChange={setOpen} />
    </TerminalSessionCatalogProvider>, host);
    expect(open()).toBe(true);
    setActive(true);
    await expect.poll(() => host.querySelector('[data-terminal-mobile-drawer]')?.getAttribute('role')).toBe('dialog');
    const trigger = host.querySelector<HTMLButtonElement>('[data-testid="terminal-session-drawer-open"]')!;
    await userEvent.click(page.getByTestId('terminal-session-drawer-close'));
    await expect.poll(open).toBe(false);
    expect(drawerInset(host)).toBe(8);
    await userEvent.click(trigger);
    await expect.poll(open).toBe(true);
    await userEvent.click(page.getByTestId('terminal-session-drawer-close'));
    await expect.poll(() => document.activeElement).toBe(trigger);
  });

  beforeEach(() => {
    const [client] = createSignal<object | null>({ id: 'client-1' });
    const [status] = createSignal('connected');
    protocolState.client = client;
    protocolState.status = status;
    envState.allowed = () => true;
    envState.id = () => 'env-1';
    layoutState.mobile = false;
    layoutState.active = () => true;
    rpcState.sessions = [];
    rpcState.extraGroups = [];
    rpcState.installedAgents = [];
    rpcState.views = []; rpcState.viewRevision = 1;
    rpcState.createSession.mockReset().mockImplementation(async ({ projectId, groupId, workingDir }) => {
      if (projectId !== 'p1' || groupId !== 'repo' || workingDir !== '/workspace') throw Error('Unexpected session scope');
      const session = { ...createdSession('project-' + rpcState.sessions.length), groupId, workingDir };
      rpcState.sessions = [...rpcState.sessions, session];
      return { session };
    });
    localStorage.removeItem("redeven_terminal_workspace:v1:env-1:terminal_page:active-view");
    runtimeState.propsBySession.clear();
    flowerLauncher.mockClear();
    sessionStorage.clear();
    localStorage.removeItem('redeven_terminal_workspace:v1:env-1:terminal_page');
    localStorage.removeItem('redeven_terminal_sidebar_width:v1:env-1:terminal_page');
  });

  afterEach(() => {
    disposeRendered?.();
    disposeRendered = null;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it.each([false, true])('opens group creation from the labeled plus without changing sessions (mobile=%s)', async (mobile) => {
    await page.viewport(mobile ? 393 : 1280, mobile ? 740 : 800);
    layoutState.mobile = mobile;
    rpcState.sessions = [createdSession('existing-session')];
    const host = document.createElement('div');
    Object.assign(host.style, { width: mobile ? '393px' : '960px', height: '640px' });
    document.body.append(host);
    disposeRendered = render(() => (
      <TerminalSessionCatalogProvider accessReady>
        <TerminalPanel variant="panel" mobileSessionsOpen={mobile} />
      </TerminalSessionCatalogProvider>
    ), host);
    await expect.poll(() => visibleElements(host, '[data-terminal-session-id]').length).toBe(1);
    expect(host.textContent).toContain('Groups');
    const session = host.querySelector('[data-terminal-session-id="existing-session"]');
    const trigger = page.getByRole('button', { name: 'New group', exact: true });
    await userEvent.click(trigger);
    const dialog = page.getByRole('dialog', { name: 'New group', exact: true });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByLabelText('Group name', { exact: true })).toBeVisible();
    await expect.element(dialog.getByLabelText('Startup directory', { exact: false })).toBeVisible();
    const launcher = dialog.getByRole('combobox', { name: 'Default program' });
    await userEvent.click(launcher);
    const claude = page.getByRole('option', { name: 'Claude Code' });
    await expect.element(claude).toHaveAttribute('aria-disabled', 'true');
    rpcState.installedAgents = ['claude'];
    window.dispatchEvent(new Event('focus'));
    await expect.element(claude).toHaveAccessibleDescription('Installed');
    await userEvent.keyboard('{End}{Enter}');
    await expect.element(launcher).toHaveTextContent('Claude Code');
    await userEvent.keyboard('{ArrowDown}{Escape}');
    await expect.element(launcher).toHaveFocus();
    await page.screenshot({ path: '../../../node_modules/.cache/terminal-workspace/group-editor-' + (mobile ? 'mobile' : 'desktop') + '.png' });
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel', exact: true }));
    await expect.element(dialog).not.toBeInTheDocument();
    expect(host.querySelector('[data-terminal-session-id="existing-session"]')).toBe(session);
    expect(rpcState.sessions).toHaveLength(1);
  });

  it.each(['menu', 'remote', 'chat', 'vacancy', 'inactive'])('deletes a populated view via %s without losing its live sessions', async (source) => {
    await page.viewport(1280, 800);
    rpcState.sessions = ['view-a', 'view-b'].map(id => ({ ...createdSession(id), isActive: id === 'view-a' }));
    const layout = { type: 'split', id: 'pair', axis: 'x', ratio: .5, first: { type: 'pane', id: 'view-a' }, second: { type: 'pane', id: 'view-b' } };
    const one = source === 'chat' || source === 'vacancy';
    if (one) Object.assign(layout.second, source === 'chat' ? { id: 'redi:view-a', redi_for: 'view-a' } : { empty: true });
    const view = { id: 'pair-view', name: 'Pair', layout, revision: 1, createdAtMs: 1, updatedAtMs: 1 };
    const other = { ...view, id: 'empty', name: 'Empty', layout: { type: 'pane', id: 'slot', empty: true } };
    rpcState.views = source === 'inactive' ? [view, other] : [view];
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' });
    document.body.append(host);
    disposeRendered = render(() => <ErrorBoundary fallback={(e) => <pre role="alert">{e.stack}</pre>}>
      <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>
    </ErrorBoundary>, host);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    if (source === 'inactive') await userEvent.click(page.getByRole('button', { name: 'Empty', exact: true }));
    const sessions = [...host.querySelectorAll('[data-terminal-runtime-session]')];
    // Exercise deletion after live divider changes and remote catalog updates.
    for (let i = 2; i < 9; i++) {
      rpcState.viewRevision = i;
      rpcState.views = rpcState.views.map(v => v.id === 'pair-view' ? { ...v, layout: { ...layout, ratio: .3 + .03 * i }, revision: i } : v);
      for (const notify of rpcState.viewListeners) notify({ revision: i, views: rpcState.views });
    }
    if (source !== 'remote') {
      await userEvent.click(page.getByRole('button', { name: 'Actions for Pair' }));
      await userEvent.click(page.getByRole('menuitem', { name: 'Delete view' }));
    } else {
      rpcState.views = [];
      for (const notify of rpcState.viewListeners) notify({ revision: 9, views: rpcState.views });
    }
    await expect.poll(() => host.querySelector('[data-terminal-view-id=pair-view]')).toBeNull();
    expect(host.querySelector('pre')?.textContent).toBeUndefined();
    await expect.poll(() => rpcState.views.some(v => v.id === 'pair-view')).toBe(false);
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every(node => node.isConnected)).toBe(true);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-session-id="view-b"]')!);
    await expect.poll(() => runtimeState.propsBySession.get('view-b').active()).toBe(true);
  });

  it('rearranges only current view members without adding or removing sessions', async () => {
    rpcState.sessions = ['layout-a', 'layout-b', 'layout-c', 'outside'].map(id => ({ ...createdSession(id), isActive: id === 'layout-a' }));
    const { presetSplitWorkspace, splitWorkspaceItems } = await import('@floegence/floe-webapp-core/layout');
    rpcState.views = [{ id: 'current', name: 'Current', layout: presetSplitWorkspace('main-left', ['layout-a', 'layout-b', 'layout-c'], () => crypto.randomUUID()), revision: 2, createdAtMs: 1, updatedAtMs: 1 },
      { id: 'other', name: 'Other', layout: { type: 'split', id: 'other-split', axis: 'y', ratio: .5, first: { type: 'pane', id: 'outside' }, second: { type: 'pane', id: 'vacancy', empty: true } }, revision: 3, createdAtMs: 2, updatedAtMs: 2 }];
    rpcState.viewRevision = 3;
    const host = document.createElement('div'); Object.assign(host.style, { width: '1100px', height: '700px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(3);
    await userEvent.click(page.getByTestId('terminal-workspace-layout'));
    await expect.poll(() => visibleElements(document.body, '[data-terminal-layout-option]').length).toBeGreaterThanOrEqual(6);
    expect(visibleElements(document.body, '[data-terminal-layout-option]').every(item => item.textContent === '')).toBe(true);
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-terminal-layout-option="rows-1"]')!);
    await expect.poll(() => rpcState.viewRevision).toBeGreaterThan(3);
    await expect.poll(() => splitWorkspaceItems(rpcState.views.find(view => view.id === 'current')!.layout)).toHaveLength(3);
    expect(splitWorkspaceItems(rpcState.views.find(view => view.id === 'current')!.layout).sort()).toEqual(['layout-a', 'layout-b', 'layout-c']);
    const currentLayout = structuredClone(rpcState.views.find(view => view.id === 'current')!.layout);
    const currentRuntimes = [...host.querySelectorAll('[data-terminal-runtime-session]')];
    const selectedSession = host.querySelector('[data-terminal-session-id][aria-current="page"]');
    const otherTrigger = host.querySelector<HTMLButtonElement>('[data-terminal-view-layout="other"]')!;
    otherTrigger.focus();
    await userEvent.click(otherTrigger);
    await expect.poll(() => visibleElements(document.body, '[data-terminal-layout-option]').length).toBe(6);
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-terminal-layout-option="main-left"]')!);
    await expect.poll(() => rpcState.views.find(view => view.id === 'other')!.layout.axis).toBe('x');
    expect(rpcState.views.find(view => view.id === 'other')!.layout.second.empty).toBe(true);
    expect(rpcState.views.find(view => view.id === 'current')!.layout).toEqual(currentLayout);
    expect(host.querySelector('[data-terminal-view-id="current"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[data-terminal-session-id][aria-current="page"]')).toBe(selectedSession);
    expect(currentRuntimes.every(node => node.isConnected)).toBe(true);
    expect(host.querySelectorAll('[data-terminal-session-id]')).toHaveLength(4);
  });

  async function renderProjectTerminal() {
    await page.viewport(1280, 800);
    const host = document.createElement('div');
    Object.assign(host.style, { width: '650px', height: '640px' });
    document.body.append(host);
    rpcState.extraGroups = [{ id: 'repo', name: 'Repo', projectId: 'p1', defaultWorkingDir: '/workspace',
      sortOrder: 0, createdAtMs: 1, updatedAtMs: 1, isDefault: false }];
    rpcState.sessions = [{ ...createdSession('original'), groupId: 'repo' }];
    const mount = () => render(() => <ProjectTerminalWorkspace projectID="p1" projectName="Demo" writable
      repositories={[{ id: 'repo', name: 'Repo', path: '/workspace' }]} onAddRepository={vi.fn()} />, host);
    const panes = () => visibleElements(host, '[data-floe-split-pane]').map(node => node.getAttribute('data-floe-split-pane'));
    const openMenu = async (id: string, action: string) => {
      await expect.poll(() => runtimeState.propsBySession.has(id)).toBe(true);
      runtimeState.propsBySession.get(id).onInteractive?.(id);
      host.querySelector('[data-terminal-runtime-session="' + id + '"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 360, clientY: 210 }));
      if (action.startsWith('Split')) await userEvent.hover(page.getByRole('menuitem', { name: 'Split pane', exact: true }));
      return page.getByRole('menuitem', { name: action, exact: true });
    };
    const menu = async (id: string, action: string) => userEvent.click(await openMenu(id, action));
    disposeRendered = mount();
    return { host, mount, panes, menu, openMenu };
  }

  it('resolves terminal context menus and nested directions against the active terminal palette', async () => {
    const { openMenu } = await renderProjectTerminal();
    const prefs = useTerminalPreferences();
    const original = prefs.userTheme();
    const root = document.documentElement;
    const originalClass = root.className;
    const appearance = await personalUIFixture('terminal-context-palette');
    try {
      for (const [shell, theme] of [['light','terracottaDark'],['dark','light'],['light','solarizedDark']] as const) {
        root.className = shell;
        await prefs.setUserTheme(theme);
        const action = await openMenu('original', 'Split left');
        await expect.element(action).toBeVisible();
        const submenu = action.element().closest<HTMLElement>('[role="menu"]')!;
        const menu = submenu.parentElement!.closest<HTMLElement>('[role="menu"]')!;
        const work = menu.closest<HTMLElement>('[data-terminal-work-area]')!;
        const probe = document.createElement('div');
        probe.style.background = 'var(--popover)';
        probe.style.color = 'var(--foreground)';
        work.append(probe);
        for (const el of [menu, submenu]) {
          expect(getComputedStyle(el).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
          expect(getComputedStyle(el).color).toBe(getComputedStyle(probe).color);
          const button = el.querySelector<HTMLElement>('[role="menuitem"]:enabled')!;
          expect(getComputedStyle(button).color).toBe(getComputedStyle(probe).color);
        }
        probe.remove();
        await userEvent.keyboard('{Escape}{Escape}');
        await expect.poll(() => menu.isConnected).toBe(false);
      }
    } finally { await prefs.setUserTheme(original); appearance.dispose(); root.className = originalClass; }
  });

  it('keeps focus on the split direction until click without launching a shell on press', async () => {
    const { openMenu, panes } = await renderProjectTerminal();
    await expect.poll(panes).toEqual(['original']);
    const direction = await openMenu('original', 'Split left');
    await expect.element(direction).toBeVisible();
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    direction.element().dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    await expect.element(direction).toHaveFocus();
    expect(rpcState.createSession).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('menuitem', { name: 'Split pane', exact: true })).toHaveFocus();
    expect(panes()).toEqual(['original']);
  });

  it('keeps the original shell and discards only the preview when project split creation fails', async () => {
    const create = deferred<never>();
    rpcState.createSession.mockReturnValueOnce(create.promise);
    const { host, panes, menu } = await renderProjectTerminal();
    await expect.poll(panes).toEqual(['original']);
    const runtime = () => host.querySelector('[data-terminal-runtime-session="original"]');
    const original = runtime();
    const toolbar = host.querySelector<HTMLElement>('.terminal-workspace-toolbar')!;
    const title = toolbar.querySelector('[data-testid="terminal-active-context-disclosure"]')!.closest('.flex-1')!;
    const actions = toolbar.querySelector('[data-testid="terminal-workspace-layout"]')!;
    const feedback = toolbar.querySelector<HTMLButtonElement>('[data-floe-status-indicator] button')!;
    const positions = () => [drawerInset(host), title.getBoundingClientRect().left, actions.getBoundingClientRect().left];
    // Measure both arrangements with the same loaded font metrics.
    toolbar.getBoundingClientRect();
    await document.fonts.ready;
    const idle = positions();
    expect(idle[0]).toBe(16);
    expect(actions.getBoundingClientRect().left - title.getBoundingClientRect().right).toBeLessThanOrEqual(8);
    await menu('original', 'Split left');
    await expect.poll(() => rpcState.createSession.mock.calls.length).toBe(1);
    expect(panes()).toHaveLength(2);
    const preview = host.querySelector('[data-floe-split-pane^="pending-"]')!;
    expect(preview.getBoundingClientRect().x).toBeLessThan(original!.getBoundingClientRect().x);
    expect(rpcState.views).toEqual([]);
    expect(runtime()).toBe(original);
    create.reject(new Error('Creation failed'));
    await expect.poll(panes).toEqual(['original']);
    await expect.element(feedback).toBeVisible();
    expect(positions()).toEqual(idle);
    expect(feedback.getBoundingClientRect().left).toBeGreaterThanOrEqual(title.getBoundingClientRect().right);
    await userEvent.click(feedback);
    await expect.poll(() => document.querySelector('[data-floe-status-details]')?.textContent).toContain('Creation failed');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelector('[data-floe-status-details]')).toBeNull();
    expect(runtime()).toBe(original);
    expect(rpcState.views).toEqual([]);
    await menu('original', 'Split right');
    await expect.poll(panes).toEqual(['original', 'project-1']);
    await expect.element(feedback).not.toBeVisible();
    expect(positions()).toEqual(idle);
    expect(rpcState.views).toHaveLength(1);
  });

  it('keeps project splits in one view across compact tabs, remount and detach', async () => {
    const { host, mount, panes, menu } = await renderProjectTerminal();
    await menu('original', 'Split right');
    await expect.poll(() => rpcState.views.length).toBe(1);
    expect(panes()).toEqual(['original', 'project-1']);
    const id = rpcState.views[0].id;
    expect(rpcState.views[0].home).toBe('widget:project-p1');
    host.style.width = '440px';
    await expect.poll(() => host.querySelectorAll('nav[aria-label="Terminal panes"] button').length).toBe(2);
    host.style.width = '650px';
    await expect.poll(panes).toEqual(['original', 'project-1']);
    await menu('project-1', 'Split below');
    await expect.poll(() => rpcState.viewRevision).toBe(3);
    expect(rpcState.views.map(view => view.id)).toEqual([id]);
    disposeRendered?.();
    disposeRendered = mount();
    await expect.poll(panes).toEqual(['original', 'project-1', 'project-2']);
    await menu('project-2', 'Remove from view');
    await expect.poll(() => rpcState.views[0].layout.second.second.empty).toBe(true);
    expect(rpcState.sessions).toHaveLength(3);
  });

  it('collapses a closed split without remounting the other sessions', async () => {
    await page.viewport(1280, 800);
    let sequence = 0;
    const create = vi.fn(async () => ({ ...createdSession('split-session-' + ++sequence), name: 'Shell ' + sequence }));
    const host = renderCreateFlow(create);
    await vi.waitFor(() => expect(runtimeState.propsBySession.has('split-session-1')).toBe(true));
    runtimeState.propsBySession.get('split-session-1').onInteractive?.('split-session-1');
    const original = host.querySelector('[data-terminal-runtime-session="split-session-1"]');
    expect((host.querySelector('[data-testid="terminal-workspace-layout"]') as HTMLButtonElement).disabled).toBe(true);
    for (const [count, pane, direction] of [[2, 1, 'right'], [3, 1, 'below'], [4, 2, 'below']] as const) {
      await userEvent.click(host.querySelector<HTMLElement>('[data-floe-split-pane="split-session-' + pane + '"] [aria-label="Split pane"]')!);
      await userEvent.click(page.getByRole('menuitem', { name: 'Split ' + direction, exact: true }));
      await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(count);
    }
    await userEvent.click(page.getByTestId('terminal-workspace-layout'));
    await expect.poll(() => visibleElements(document.body, '[data-terminal-layout-option]').length).toBeGreaterThanOrEqual(6);
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-terminal-layout-option="rows-2"]')!);
    expect(create).toHaveBeenCalledTimes(4);
    await vi.waitFor(() => expect(runtimeState.propsBySession.size).toBe(4));
    for (const [id, props] of runtimeState.propsBySession) props.onInteractive?.(id);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(4);
    expect(host.querySelector('[data-terminal-runtime-session="split-session-1"]')).toBe(original);
    for (const props of runtimeState.propsBySession.values()) expect(props.visible()).toBe(true);
    expect([...runtimeState.propsBySession.values()].filter(props => props.active())).toHaveLength(1);
    const second = host.querySelector<HTMLElement>('[data-floe-split-pane="split-session-2"]')!;
    second.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(runtimeState.propsBySession.get('split-session-2').active()).toBe(true);
    expect(host.querySelector('[aria-label="Maximize pane"], [aria-label="Restore panes"]')).toBeNull();
    await userEvent.click(second.querySelector<HTMLButtonElement>('[aria-label="Close"]')!);
    await expect.poll(() => host.querySelector('[data-terminal-session-id="split-session-2"]')).toBeNull();
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(3);
    expect(host.querySelector('[data-terminal-runtime-session="split-session-1"]')).toBe(original);
    expect(host.querySelector('[data-terminal-vacant-slot]')).toBeNull();
    await page.screenshot({ element: host, path: '../../../node_modules/.cache/terminal-workspace/desktop.png' });
  });

  it('retains an all-empty view and retries slot creation in place after failure', async () => {
    let sequence = 0;
    const create = vi.fn(async () => createdSession('recover-' + ++sequence));
    const remove = vi.fn(async (_id: string) => undefined);
    const host = renderCreateFlow(create, undefined, remove);
    await expect.poll(() => runtimeState.propsBySession.has('recover-1')).toBe(true);
    runtimeState.propsBySession.get('recover-1').onInteractive?.('recover-1');
    await userEvent.click(host.querySelector<HTMLElement>('[aria-label="Split pane"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => rpcState.views.length).toBe(1);
    const viewId = rpcState.views[0].id;
    for (const id of ['recover-1', 'recover-2']) {
      await userEvent.click(host.querySelector<HTMLButtonElement>('[data-floe-split-pane="' + id + '"] [aria-label="Close"]')!);
      await expect.poll(() => host.querySelector('[data-terminal-session-id="' + id + '"]')).toBeNull();
    }
    await expect.poll(() => rpcState.views[0].layout.empty).toBe(true);
    expect(visibleElements(host, '[data-terminal-vacant-slot]')).toHaveLength(1);
    expect(remove.mock.calls.map(call => call[0])).toEqual(['recover-1', 'recover-2']);
    expect(host.querySelector('[data-terminal-view-id="' + viewId + '"][aria-pressed="true"]')).not.toBeNull();
    expect(host.textContent).not.toContain('No terminal sessions');
    const slot = host.querySelector<HTMLElement>('[data-terminal-vacant-slot]')!;
    const button = slot.querySelector<HTMLButtonElement>('button')!;
    create.mockRejectedValueOnce(new Error('Start failed; retry'));
    await userEvent.click(button);
    await expect.poll(() => slot.querySelector('[role="alert"]')?.textContent).toBe('Start failed; retry');
    expect(button.disabled).toBe(false);
    expect(host.querySelector('[data-terminal-session-id]:not([inert] *)')).toBeNull();
    await expect.poll(() => host.querySelector('[data-terminal-session-id]')).toBeNull();
    await userEvent.click(button);
    await expect.poll(() => visibleElements(host, '[data-terminal-vacant-slot]').length).toBe(0);
    expect(create).toHaveBeenLastCalledWith(undefined, '/', 'default');
    expect(visibleElements(host, '[data-floe-split-pane]')).toHaveLength(1);
    expect(host.querySelector('[data-terminal-vacant-slot] [role="alert"]')).toBeNull();
    expect(host.querySelector('[data-terminal-view-id="' + viewId + '"][aria-pressed="true"]')).not.toBeNull();
  });

  it('restores a failed close and lets sidebar close retry the same session', async () => {
    let sequence = 0;
    const pendingClose = deferred<undefined>();
    const remove = vi.fn(async (_id: string) => undefined).mockImplementationOnce(() => pendingClose.promise);
    const host = renderCreateFlow(vi.fn(async () => createdSession('close-' + ++sequence)), undefined, remove);
    await expect.poll(() => runtimeState.propsBySession.has('close-1')).toBe(true);
    runtimeState.propsBySession.get('close-1').onInteractive?.('close-1');
    await userEvent.click(host.querySelector<HTMLElement>('[aria-label="Split pane"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => rpcState.views.length).toBe(1);
    const sibling = host.querySelector<HTMLElement>('[data-floe-split-pane="close-2"]')!;
    const initialWidth = sibling.offsetWidth;
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-floe-split-pane="close-1"] [aria-label="Close"]')!);
    await expect.poll(() => remove.mock.calls.length).toBe(1);
    expect(splitWorkspaceItems(rpcState.views[0].layout)).toEqual(['close-1', 'close-2']);
    expect(visibleElements(host, '[data-floe-split-pane]')).toEqual([sibling]);
    expect(sibling.offsetWidth).toBeGreaterThan(initialWidth);
    expect(host.querySelector('[data-terminal-vacant-slot]')).toBeNull();
    pendingClose.reject(new Error('Close failed'));
    await expect.poll(() => host.querySelector('[data-terminal-session-close="close-1"]')).not.toBeNull();
    expect(sibling.offsetWidth).toBe(initialWidth);
    expect(host.querySelector('[data-terminal-vacant-slot]')).toBeNull();
    const close = host.querySelector<HTMLButtonElement>('[data-terminal-session-close="close-1"]')!;
    close.focus();
    await expect.poll(() => getComputedStyle(close).opacity).toBe('1');
    await userEvent.click(close);
    await expect.poll(() => remove.mock.calls.length).toBe(2);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(1);
    expect(remove.mock.calls.map(call => call[0])).toEqual(['close-1', 'close-1']);
    expect(visibleElements(host, '[data-terminal-vacant-slot]')).toHaveLength(0);
  });

  it('keeps a concurrently transferred target in its new view when a split finishes', async () => {
    rpcState.sessions = [createdSession('moving')];
    const source = { id: 'source', name: 'Source', revision: 1, createdAtMs: 1, updatedAtMs: 1, layout: { type: 'pane', id: 'moving' } };
    rpcState.views = [source];
    const creation = deferred<ReturnType<typeof createdSession>>();
    const createSession = vi.fn(() => creation.promise);
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" sessionOperations={{ createSession, deleteSession: vi.fn() }} /></TerminalSessionCatalogProvider>, host);
    await userEvent.click(page.getByRole('button', { name: 'Source', exact: true }));
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-split-pane="moving"] [aria-label="Split pane"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => createSession.mock.calls.length).toBe(1);
    rpcState.views = [{ ...source, revision: 2, layout: { type: 'pane', id: 'released', empty: true } }, { ...source, id: 'target', name: 'Target', revision: 2 }];
    rpcState.viewRevision = 2;
    for (const notify of rpcState.viewListeners) notify({ revision: 2, views: rpcState.views });
    creation.resolve(createdSession('fresh'));
    await expect.poll(() => host.querySelector('[data-terminal-session-id="fresh"]')).not.toBeNull();
    await expect.poll(() => host.querySelector('[data-terminal-vacant-slot="released"] button')?.hasAttribute('disabled')).toBe(false);
    expect(rpcState.views.find(view => view.id === 'target').layout).toEqual(source.layout);
    expect(host.querySelector('[data-terminal-view-id="source"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('fills an exact vacant slot by native dragging and leaves the source slot recoverable', async () => {
    rpcState.sessions = ['fill-a', 'fill-b'].map(id => createdSession(id));
    rpcState.views = [
      { id: 'source', name: 'Source', revision: 1, createdAtMs: 1, updatedAtMs: 1, layout: { type: 'pane', id: 'fill-a' } },
      { id: 'target', name: 'Target', revision: 1, createdAtMs: 1, updatedAtMs: 1, layout: { type: 'split', id: 'split', axis: 'x', ratio: 0.4, first: { type: 'pane', id: 'slot', empty: true }, second: { type: 'pane', id: 'fill-b' } } },
    ];
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await expect.poll(() => host.querySelector('[data-terminal-view-id="target"]')).not.toBeNull();
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-view-id="target"]')!);
    const slot = host.querySelector<HTMLElement>('[data-floe-split-pane="slot"]')!;
    const before = slot.getBoundingClientRect();
    const native = commands as unknown as { dragTerminalSessionToPane: (source: string, target: string, edge: string) => Promise<void> };
    await native.dragTerminalSessionToPane('fill-a', 'slot', 'left');
    await expect.poll(() => rpcState.views.find(view => view.id === 'target').layout.first.id).toBe('fill-a');
    expect(rpcState.views.find(view => view.id === 'target').layout.ratio).toBe(0.4);
    expect(rpcState.views.find(view => view.id === 'source').layout.empty).toBe(true);
    expect(host.querySelector('[data-floe-split-drop]')).toBeNull();
    const after = host.querySelector('[data-floe-split-pane="fill-a"]')!.getBoundingClientRect();
    expect([after.x, after.y, after.width, after.height]).toEqual([before.x, before.y, before.width, before.height]);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-view-id="source"]')!);
    expect(visibleElements(host, '[data-terminal-vacant-slot]')).toHaveLength(1);
    const vacancy = page.elementLocator(host.querySelector('[data-terminal-vacant-slot]')!);
    await expect.element(vacancy.getByRole('button', { name: 'New session', exact: true })).toBeVisible();
  });

  it('creates in the chosen group and exact vacant slot only after menu confirmation', async () => {
    rpcState.extraGroups = [{ id: 'project', name: 'Project', defaultWorkingDir: '/workspace/project', launcher: 'codex', sortOrder: 1, isDefault: false, createdAtMs: 1, updatedAtMs: 1 }];
    const first = { type: 'pane', id: 'slot-a', empty: true };
    rpcState.views = [{ id: 'target', name: 'Target', revision: 1, createdAtMs: 1, updatedAtMs: 1,
      layout: { type: 'split', id: 'split', axis: 'x', ratio: 0.4, first, second: { type: 'pane', id: 'slot-b', empty: true } } }];
    const creation = deferred<ReturnType<typeof createdSession>>();
    const createSession = vi.fn(() => creation.promise);
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" sessionOperations={{ createSession, deleteSession: vi.fn() }} /></TerminalSessionCatalogProvider>, host);
    await userEvent.click(page.getByRole('button', { name: 'Target', exact: true }));
    const trigger = page.elementLocator(host.querySelector('[data-terminal-vacant-slot="slot-b"]')!).getByRole('button', { name: 'Choose a group for the new session', exact: true });
    const defaultOption = page.getByRole('menuitem', { name: 'Default', exact: true });
    await expect.element(trigger).toBeVisible();
    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(defaultOption).toHaveFocus();
    const menu = defaultOption.element().closest<HTMLElement>('[role="menu"]')!;
    const slot = host.querySelector<HTMLElement>('[data-terminal-vacant-slot="slot-b"]')!;
    expect(slot.contains(menu)).toBe(true);
    expect((defaultOption.element() as HTMLElement).offsetHeight).toBe(26);
    const darkBackground = getComputedStyle(menu).backgroundColor;
    slot.style.setProperty('--background', '#faf5ea');
    slot.style.setProperty('--foreground', '#202c30');
    expect(getComputedStyle(menu).backgroundColor).not.toBe(darkBackground);
    await expect.element(defaultOption).toHaveStyle({ color: 'rgb(32, 44, 48)' });
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveFocus();
    expect(createSession).not.toHaveBeenCalled();
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(defaultOption).toHaveFocus();
    await userEvent.keyboard('{End}');
    await expect.element(page.getByRole('menuitem', { name: 'Project', exact: true })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => createSession.mock.calls.length).toBe(1);
    expect(createSession).toHaveBeenCalledWith(undefined, '/workspace/project', 'project', true);
    await expect.element(trigger).toHaveAttribute('aria-disabled', 'true');
    creation.resolve({ ...createdSession('chosen'), groupId: 'project', workingDir: '/workspace/project' });
    await expect.poll(() => rpcState.views[0].layout.second.id).toBe('chosen');
    expect(rpcState.views[0].layout).toMatchObject({ ratio: 0.4, first });
    expect(host.querySelector('[data-terminal-view-id="target"][aria-pressed="true"]')).not.toBeNull();
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('keeps every vacancy action stationary and menu text readable across terminal palettes', async () => {
    await page.viewport(1280, 800);
    const vacancy = (id: string) => ({ type: 'pane', id, empty: true });
    const row = (id: string) => ({ type: 'split', id, axis: 'x', ratio: 0.5, first: vacancy(id + '-left'), second: vacancy(id + '-right') });
    rpcState.views = [{ id: 'grid', name: 'Grid view', revision: 1, createdAtMs: 1, updatedAtMs: 1,
      layout: { type: 'split', id: 'grid-split', axis: 'y', ratio: 0.5, first: row('top'), second: row('bottom') } }];
    rpcState.extraGroups = Array.from({ length: 8 }, (_, index) => ({ id: 'group-' + index, name: 'Group ' + index, defaultWorkingDir: '/', sortOrder: index + 1, isDefault: false, createdAtMs: 1, updatedAtMs: 1 }));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '720px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await userEvent.click(page.getByRole('button', { name: 'Grid view', exact: true }));
    const controls = () => [...host.querySelectorAll<HTMLElement>('.terminal-vacancy-actions')];
    const positions = () => controls().map(control => control.getBoundingClientRect().toJSON());
    await expect.poll(() => controls().length).toBe(4);
    const initial = positions();
    const trigger = controls()[2].querySelector<HTMLElement>('[aria-haspopup="menu"]')!;
    await userEvent.click(trigger);
    const first = page.getByRole('menuitem', { name: 'Default', exact: true });
    const second = page.getByRole('menuitem', { name: 'Group 0', exact: true });
    await expect.element(first).toHaveFocus();
    expect.soft(positions(), 'opened').toEqual(initial);
    const menu = first.element().closest<HTMLElement>('[role="menu"]')!;
    await expect.poll(() => getComputedStyle(menu).opacity).toBe('1');
    const menuBox = menu.getBoundingClientRect();
    const anchorBox = trigger.getBoundingClientRect();
    expect.soft(menuBox.top >= anchorBox.bottom || menuBox.bottom <= anchorBox.top, `menu ${menuBox.top}:${menuBox.bottom} clears trigger ${anchorBox.top}:${anchorBox.bottom}`).toBe(true);
    const preferences = useTerminalPreferences();
    const originalTheme = preferences.userTheme();
    const appearance = await personalUIFixture('terminal-vacancy-contrast');
    const contrast = menuContrast();
    try {
      await userEvent.keyboard('{ArrowDown}');
      await expect.element(second).toHaveFocus();
      await first.hover();
      for (const preset of redevenTerminalPresets) {
        await preferences.setUserTheme(preset.id);
        await expect.poll(() => host.querySelector<HTMLElement>('[data-terminal-work-area]')!.style.getPropertyValue('--background')).toBe(preset.colors.background);
        await Promise.all(menu.getAnimations({ subtree: true }).map(animation => animation.finished));
        expect.soft(contrast(first.element()), preset.id + ' hover').toBeGreaterThanOrEqual(4.5);
        expect.soft(contrast(second.element()), preset.id + ' focus').toBeGreaterThanOrEqual(4.5);
      }
      const custom = terminalPresetDocument(redevenTerminalPresets[0]);
      await installTerminalTheme({ ...custom, colors: { ...custom.colors, background: '#363636aa', foreground: '#383838' } });
      await expect.poll(() => menu.closest('[data-custom-palette="true"]') !== null).toBe(true);
      await expect.poll(() => contrast(first.element())).toBeGreaterThanOrEqual(4.5);
      await expect.poll(() => contrast(second.element())).toBeGreaterThanOrEqual(4.5);
    } finally { await preferences.setUserTheme(originalTheme); appearance.dispose(); }
    await userEvent.keyboard('{Escape}');
    await expect.element(page.elementLocator(trigger)).toHaveFocus();
    await expect.poll(() => menu.isConnected).toBe(false);
    expect(positions()).toEqual(initial);
  }, 30_000);

  it('keeps every empty slot reachable on mobile without selecting an unrelated session', async () => {
    await page.viewport(393, 740);
    layoutState.mobile = true;
    rpcState.sessions = [createdSession('unrelated')];
    rpcState.views = [{ id: 'empty-mobile', name: 'Empty', revision: 1, createdAtMs: 1, updatedAtMs: 1,
      layout: { type: 'split', id: 'split-mobile', axis: 'x', ratio: 0.5, first: { type: 'pane', id: 'slot-a', empty: true }, second: { type: 'pane', id: 'slot-b', empty: true } } }];
    localStorage.setItem('redeven_terminal_workspace:v1:env-1:terminal_page:active-view', JSON.stringify('empty-mobile'));
    const host = document.createElement('div'); Object.assign(host.style, { width: '393px', height: '640px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    const panes = () => visibleElements(host, '[data-floe-split-pane]').map(node => node.getAttribute('data-floe-split-pane'));
    await expect.poll(panes).toEqual(['slot-a']);
    const tabs = host.querySelectorAll<HTMLButtonElement>('nav[aria-label="Terminal panes"] button');
    expect(tabs).toHaveLength(2);
    await userEvent.click(tabs[1]);
    await expect.poll(panes).toEqual(['slot-b']);
    await userEvent.click(page.getByRole('button', { name: 'Remove from view', exact: true }));
    await expect.poll(panes).toEqual(['slot-a']);
    await expect.poll(() => rpcState.views[0].layout).toEqual({ type: 'pane', id: 'slot-a', empty: true });
    expect(host.querySelector('nav[aria-label="Terminal panes"]')).toBeNull();
    expect(host.querySelector('[data-floe-split-pane="unrelated"]')?.getAttribute('hidden')).not.toBeNull();
  });

  it.each([1, 0.75, 1.25])('docks a full sidebar row without replacing or remounting sessions at scale %s', async (scale) => {
    rpcState.sessions = ['dock-a', 'dock-b', 'dock-c'].map((id) => ({ ...createdSession(id), isActive: id === 'dock-a' }));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' });
    host.style.transform = 'scale(' + scale + ')';
    host.style.transformOrigin = 'top left';
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await expect.poll(() => runtimeState.propsBySession.has('dock-a')).toBe(true);
    runtimeState.propsBySession.get('dock-a').onInteractive?.('dock-a');
    const original = host.querySelector('[data-terminal-runtime-session="dock-a"]');
    const dock = async (sourceId: string, targetId: string, edge: 'left' | 'bottom' | 'center') => {
      const source = host.querySelector<HTMLElement>('[data-terminal-session-id="' + sourceId + '"]')!;
      expect(source.closest('[data-terminal-session-row]')?.getAttribute('draggable')).toBe('true');
      const target = host.querySelector<HTMLElement>('[data-floe-split-pane="' + targetId + '"]')!;
      const transfer = new DataTransfer();
      const sourceBox = source.getBoundingClientRect();
      source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: sourceBox.left + 80, clientY: sourceBox.top + 15 }));
      expect(transfer.getData('application/x-redeven-terminal-session')).toBe(sourceId);
      const rect = target.getBoundingClientRect();
      const clientX = edge === 'left' ? rect.left + 4 : rect.left + rect.width / 2;
      const clientY = edge === 'bottom' ? rect.bottom - 4 : rect.top + rect.height / 2;
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX, clientY }));
      expect(target.querySelector('[data-floe-split-drop]')?.getAttribute('data-floe-split-drop')).toBe(edge);
      const preview = host.querySelector<HTMLElement>('[data-terminal-drag-preview="session"]')!;
      expect(preview.getBoundingClientRect().right).toBeGreaterThan(host.querySelector('[data-terminal-drag-boundary]')!.getBoundingClientRect().right);
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX, clientY }));
      source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: transfer }));
      await expect.poll(() => runtimeState.propsBySession.has(sourceId)).toBe(true);
      runtimeState.propsBySession.get(sourceId).onInteractive?.(sourceId);
    };
    await dock('dock-b', 'dock-a', 'left');
    expect(visibleElements(host, '[data-floe-split-pane]')).toHaveLength(2);
    await dock('dock-c', 'dock-a', 'bottom');
    expect(visibleElements(host, '[data-floe-split-pane]')).toHaveLength(3);
    const previousPosition = host.querySelector<HTMLElement>('[data-floe-split-pane="dock-c"]')!.getBoundingClientRect();
    await dock('dock-b', 'dock-c', 'center');
    const swappedPosition = host.querySelector<HTMLElement>('[data-floe-split-pane="dock-b"]')!.getBoundingClientRect();
    expect(swappedPosition.x).toBeCloseTo(previousPosition.x, 1);
    expect(swappedPosition.y).toBeCloseTo(previousPosition.y, 1);
    expect(visibleElements(host, '[data-floe-split-pane]')).toHaveLength(3);
    expect(runtimeState.propsBySession.size).toBe(3);
    expect(host.querySelector('[data-terminal-runtime-session="dock-a"]')).toBe(original);
    expect(host.querySelector('.terminal-workspace-toolbar')).toBeNull();
    expect(host.querySelector('[data-floe-split-header]')!.getBoundingClientRect().top).toBe(host.querySelector('[data-terminal-work-area]')!.getBoundingClientRect().top);
  });

  it('docks sidebar sessions after connection precedes permission hydration and after reconnect', async () => {
    await page.viewport(1280, 800);
    const [environment, setEnvironment] = createSignal({ id: '', allowed: false, status: 'connecting' });
    protocolState.status = () => environment().status;
    envState.allowed = () => environment().allowed;
    envState.id = () => environment().id;
    rpcState.sessions = ['hydrate-a', 'hydrate-b', 'hydrate-c'].map(id => ({ ...createdSession(id), isActive: id === 'hydrate-a' }));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    setEnvironment({ id: 'env-1', allowed: false, status: 'connecting' });
    await Promise.resolve();
    setEnvironment({ id: 'env-1', allowed: false, status: 'connected' });
    await Promise.resolve();
    setEnvironment({ id: 'env-1', allowed: true, status: 'connected' });
    await expect.poll(() => runtimeState.propsBySession.has('hydrate-a')).toBe(true);
    runtimeState.propsBySession.get('hydrate-a').onInteractive?.('hydrate-a');
    setEnvironment({ id: 'env-1', allowed: true, status: 'connected' });
    await Promise.resolve();
    const original = host.querySelector('[data-terminal-runtime-session="hydrate-a"]');
    const native = commands as unknown as { dragTerminalSessionToPane: (source: string, target: string, edge: string) => Promise<void> };
    await native.dragTerminalSessionToPane('hydrate-b', 'hydrate-a', 'right');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    runtimeState.propsBySession.get('hydrate-b').onInteractive?.('hydrate-b');
    await expect.poll(() => rpcState.views.length).toBe(1);
    const viewId = rpcState.views[0].id;
    setEnvironment({ id: 'env-1', allowed: true, status: 'connected' });
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    expect(host.querySelector('[data-terminal-view-id="' + viewId + '"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[data-terminal-runtime-session="hydrate-a"]')).toBe(original);
    setEnvironment({ id: 'env-1', allowed: true, status: 'reconnecting' });
    setEnvironment({ id: 'env-1', allowed: true, status: 'connected' });
    await Promise.resolve();
    setEnvironment({ id: 'env-1', allowed: true, status: 'connected' });
    await native.dragTerminalSessionToPane('hydrate-c', 'hydrate-b', 'bottom');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(3);
    await expect.poll(() => JSON.stringify(rpcState.views[0].layout)).toContain('hydrate-c');
    expect(rpcState.views.map(view => view.id)).toEqual([viewId]);
  });

  it('supports native row dragging, center replacement, repeated docking and cancellation', async () => {
    await page.viewport(1280, 800);
    rpcState.sessions = ['native-a', 'native-b', 'native-c'].map((id) => ({ ...createdSession(id), isActive: id === 'native-a' }));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await expect.poll(() => runtimeState.propsBySession.has('native-a')).toBe(true);
    runtimeState.propsBySession.get('native-a').onInteractive?.('native-a');
    const native = commands as unknown as {
      dragTerminalSessionToPane: (source: string, target: string, edge: 'left' | 'right' | 'top' | 'bottom' | 'center') => Promise<void>;
    };
    const original = host.querySelector('[data-terminal-runtime-session="native-a"]');
    await native.dragTerminalSessionToPane('native-b', 'native-a', 'right');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    runtimeState.propsBySession.get('native-b').onInteractive?.('native-b');
    await native.dragTerminalSessionToPane('native-c', 'native-b', 'center');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').map(pane => pane.getAttribute('data-floe-split-pane'))).toEqual(['native-a', 'native-c']);
    runtimeState.propsBySession.get('native-c').onInteractive?.('native-c');
    await native.dragTerminalSessionToPane('native-b', 'native-a', 'bottom');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(3);
    const saved = localStorage.getItem('redeven_terminal_workspace:v1:env-1:terminal_page');
    const source = host.querySelector('[data-terminal-session-id="native-b"]')!;
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
    source.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    expect(localStorage.getItem('redeven_terminal_workspace:v1:env-1:terminal_page')).toBe(saved);
    expect(host.querySelector('[data-terminal-runtime-session="native-a"]')).toBe(original);
    expect(runtimeState.propsBySession.size).toBe(3);
    await expect.poll(() => host.querySelector('[data-terminal-drag-preview]')).toBeNull();
    await native.dragTerminalSessionToPane('native-c', 'native-a', 'top');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(3);
    const above = host.querySelector('[data-floe-split-pane="native-c"]')!.getBoundingClientRect();
    const below = host.querySelector('[data-floe-split-pane="native-a"]')!.getBoundingClientRect();
    expect(above.bottom).toBeLessThanOrEqual(below.top);
    await expect.poll(() => host.querySelector('[data-terminal-drag-preview]')).toBeNull();
    await page.screenshot({ element: host, path: '../../../node_modules/.cache/terminal-workspace/sidebar-docking.png' });
  });

  it('keeps search, settings and session creation reachable from the sidebar footer', async () => {
    await page.viewport(1280, 800);
    let sequence = 0;
    const create = vi.fn(async () => createdSession('footer-' + ++sequence));
    const host = renderCreateFlow(create);
    await expect.poll(() => runtimeState.propsBySession.has('footer-1')).toBe(true);
    runtimeState.propsBySession.get('footer-1').onInteractive?.('footer-1');
    const footer = host.querySelector<HTMLElement>('.terminal-navigation-footer')!;
    const menu = footer.querySelector<HTMLButtonElement>('[aria-label="More options"]')!;
    expect(host.querySelector('.terminal-workspace-toolbar')).toBeNull();
    await userEvent.click(menu);
    await userEvent.click(page.getByRole('menuitem', { name: 'Search', exact: true }));
    await expect.poll(() => host.querySelector('[data-terminal-search-state]')).not.toBeNull();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => host.querySelector('[data-terminal-search-state]')).toBeNull();
    await userEvent.click(menu);
    await userEvent.click(page.getByRole('menuitem', { name: 'Terminal settings', exact: true }));
    expect(envState.openSettings).toHaveBeenCalledWith('terminal', { resource: terminalSettingsResource({ kind: 'session', id: 'footer-1' }) });
    expect(create).toHaveBeenCalledTimes(1);
    await userEvent.click(menu);
    await userEvent.click(page.getByRole('menuitem', { name: 'New session', exact: true }));
    await expect.poll(() => create.mock.calls.length).toBe(2);
  });

  it('preserves the split arrangement while browsing sidebar sessions and restores pane focus', async () => {
    await page.viewport(1280, 800);
    rpcState.sessions = ['browse-a', 'browse-b', 'browse-c'].map((id) => ({ ...createdSession(id), isActive: id === 'browse-a' }));
    localStorage.setItem('redeven_terminal_workspace:v1:env-1:terminal_page', JSON.stringify({ type: 'split', id: 'browse-split', axis: 'x', ratio: 0.4, first: { type: 'pane', id: 'browse-a' }, second: { type: 'pane', id: 'browse-b' } }));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    for (const [id, runtime] of runtimeState.propsBySession) runtime.onInteractive?.(id);
    const original = host.querySelector('[data-terminal-runtime-session="browse-a"]');
    const saved = localStorage.getItem('redeven_terminal_workspace:v1:env-1:terminal_page');
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-session-id="browse-c"]')!);
    await expect.poll(() => runtimeState.propsBySession.has('browse-c')).toBe(true);
    runtimeState.propsBySession.get('browse-c').onInteractive?.('browse-c');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').map(pane => pane.getAttribute('data-floe-split-pane'))).toEqual(['browse-c']);
    await expect.poll(() => rpcState.views.length).toBe(1);
    expect(rpcState.views[0].layout).toEqual(JSON.parse(saved!));
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-session-id="browse-b"]')!);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    await expect.poll(() => runtimeState.propsBySession.get('browse-b').active()).toBe(true);
    expect(host.querySelector('[aria-label="Maximize pane"], [aria-label="Restore panes"]')).toBeNull();
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-session-id="browse-a"]')!);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    await expect.poll(() => runtimeState.propsBySession.get('browse-a').active()).toBe(true);
    expect(rpcState.views[0].layout).toEqual(JSON.parse(saved!));
    expect(host.querySelector('[data-terminal-runtime-session="browse-a"]')).toBe(original);
    expect(host.textContent).not.toContain('Quick switch');
  });

  it.each([1, 0.75, 1.25])('resizes and remembers the sidebar at scale %s without remounting terminals', async (scale) => {
    await page.viewport(1440, 960);
    rpcState.sessions = [{ ...createdSession('resize-a'), isActive: true }];
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px', transform: 'scale(' + scale + ')', transformOrigin: 'top left' });
    document.body.append(host);
    const mount = () => render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    disposeRendered = mount();
    await expect.poll(() => runtimeState.propsBySession.has('resize-a')).toBe(true);
    runtimeState.propsBySession.get('resize-a').onInteractive?.('resize-a');
    const original = host.querySelector('[data-terminal-runtime-session="resize-a"]');
    const width = () => host.querySelector<HTMLElement>('.redeven-terminal-session-sidebar')!.offsetWidth;
    const native = commands as unknown as { resizeTerminalSidebar: (delta: number) => Promise<void> };
    expect(width()).toBe(258);
    await native.resizeTerminalSidebar(80);
    await expect.poll(width).toBe(338);
    expect(Number(localStorage.getItem('redeven_terminal_sidebar_width:v1:env-1:terminal_page'))).toBeCloseTo(338);
    expect(host.querySelector('[data-terminal-runtime-session="resize-a"]')).toBe(original);
    const handle = host.querySelector<HTMLElement>('[data-terminal-sidebar-resizer]')!;
    handle.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(width()).toBe(328);
    await userEvent.keyboard('{Home}');
    expect(width()).toBe(220);
    await userEvent.keyboard('{End}');
    expect(width()).toBe(480);
    expect(document.activeElement).toBe(handle);
    disposeRendered();
    disposeRendered = mount();
    await expect.poll(width).toBe(480);
    expect(host.textContent).not.toContain('Quick switch');
  });

  it('manages independent backend views, renames and deletes without closing sessions', async () => {
    await page.viewport(1280, 800);
    rpcState.sessions = ['views-a', 'views-b', 'views-c'].map(id => ({ ...createdSession(id), isActive: id === 'views-a' }));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' }); document.body.append(host);
    const mount = () => render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    disposeRendered = mount();
    await expect.poll(() => runtimeState.propsBySession.has('views-a')).toBe(true);
    runtimeState.propsBySession.get('views-a').onInteractive?.('views-a');
    const native = commands as unknown as { dragTerminalSessionToPane: (source: string, target: string, edge: string) => Promise<void> };
    await native.dragTerminalSessionToPane('views-b', 'views-a', 'right');
    await expect.poll(() => rpcState.views.length).toBe(1);
    const firstId = rpcState.views[0].id;
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-session-id="views-c"]')!);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(1);
    runtimeState.propsBySession.get('views-c').onInteractive?.('views-c');
    await native.dragTerminalSessionToPane('views-a', 'views-c', 'bottom');
    await expect.poll(() => rpcState.views.length).toBe(2);
    const secondId = rpcState.views.find(view => view.id !== firstId)!.id;
    expect(rpcState.views.find(view => view.id === firstId)!.layout).toMatchObject({ type: 'split', first: { empty: true }, second: { id: 'views-b' } });
    expect(host.querySelectorAll('[data-terminal-view-id]')).toHaveLength(2);
    expect(host.querySelector('[data-terminal-view-count], .terminal-view-pane-count')).toBeNull();
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-view-id="' + firstId + '"]')!);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    expect(visibleElements(host, '[data-terminal-vacant-slot]')).toHaveLength(1);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[aria-label="Actions for View 1"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Rename view', exact: true }));
    const renameInput = document.querySelector<HTMLInputElement>('[role=dialog] input')!;
    await expect.poll(() => document.activeElement).toBe(renameInput);
    expect(renameInput.selectionStart).toBe(0);
    expect(renameInput.selectionEnd).toBe(renameInput.value.length);
    await userEvent.keyboard('Services');
    await userEvent.click(page.getByRole('button', { name: 'Confirm', exact: true }));
    await expect.poll(() => rpcState.views.find(view => view.id === firstId)?.name).toBe('Services');
    await userEvent.click(host.querySelector<HTMLButtonElement>('[aria-label="Actions for Services"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Rename view', exact: true }));
    const reopened = document.querySelector<HTMLInputElement>('[role=dialog] input')!;
    await expect.poll(() => document.activeElement).toBe(reopened);
    expect(reopened.selectionStart).toBe(0);
    expect(reopened.selectionEnd).toBe('Services'.length);
    await userEvent.keyboard('{Escape}');
    disposeRendered(); disposeRendered = mount();
    await expect.poll(() => host.querySelectorAll('[data-terminal-view-id]').length).toBe(2);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-view-id="' + secondId + '"]')!);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').map(node => node.getAttribute('data-floe-split-pane'))).toEqual(['views-a', 'views-c']);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[aria-label="Actions for View 2"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Delete view', exact: true }));
    await expect.poll(() => rpcState.views.length).toBe(1);
    expect(host.querySelectorAll('[data-terminal-session-id]').length).toBe(3);
    expect(rpcState.views[0].name).toBe('Services');
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(1);
    await page.screenshot({ element: host, path: '../../../node_modules/.cache/terminal-workspace/views.png' });
  });

  it('creates an empty independent view, fills it on request and opens ordinary sessions separately', async () => {
    let sequence = 0;
    const create = vi.fn(async () => createdSession('new-view-' + ++sequence));
    const host = renderCreateFlow(create);
    await expect.poll(() => runtimeState.propsBySession.has('new-view-1')).toBe(true);
    runtimeState.propsBySession.get('new-view-1').onInteractive?.('new-view-1');
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-split-pane="new-view-1"] [aria-label="Split pane"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => rpcState.views.length).toBe(1);
    const first = rpcState.views[0];
    await userEvent.click(page.getByRole('button', { name: 'New view', exact: true }));
    await userEvent.click(page.getByRole('button', { name: 'Single pane', exact: true }));
    await expect.poll(() => rpcState.views.length).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
    expect(rpcState.views.find(view => view.id !== first.id)?.layout).toMatchObject({ type: 'pane', empty: true });
    expect(rpcState.views.find(view => view.id === first.id)?.layout).toEqual(first.layout);
    await userEvent.click(page.elementLocator(host.querySelector('[data-terminal-vacant-slot]')!).getByRole('button', { name: 'New session', exact: true }));
    await expect.poll(() => visibleElements(host, '[data-terminal-runtime-session="new-view-3"]').length).toBe(1);
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-split-pane="new-view-3"] [aria-label="Split pane"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => create.mock.calls.length).toBe(4);
    expect(visibleElements(host, '[data-floe-split-pane]').map(node => node.getAttribute('data-floe-split-pane'))).toEqual(['new-view-3', 'new-view-4']);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-session-id="new-view-2"]')!);
    await expect.poll(() => runtimeState.propsBySession.get('new-view-2').active()).toBe(true);
    expect(visibleElements(host, '[data-floe-split-pane]').map(node => node.getAttribute('data-floe-split-pane'))).toEqual(['new-view-1', 'new-view-2']);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-floe-split-pane="new-view-1"] [aria-label="Close"]')!);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').map(node => node.getAttribute('data-floe-split-pane'))).toEqual(['new-view-2']);
    await userEvent.click(host.querySelector<HTMLButtonElement>('.terminal-navigation-footer [aria-label="More options"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'New session', exact: true }));
    await expect.poll(() => create.mock.calls.length).toBe(5);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').map(node => node.getAttribute('data-floe-split-pane'))).toEqual(['new-view-5']);
    expect(host.querySelector('[data-terminal-view-id][aria-pressed="true"]')).toBeNull();
    expect(rpcState.views).toHaveLength(2);
  });

  it('creates a four-vacancy grid in an environment with zero sessions', async () => {
    await page.viewport(1280, 800);
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' }); document.body.append(host);
    const createSession = vi.fn(async () => createdSession('first-shell'));
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel"
      sessionOperations={{ createSession, deleteSession: vi.fn() }} /></TerminalSessionCatalogProvider>, host);
    await userEvent.click(page.getByRole('button', { name: 'New view', exact: true }));
    await userEvent.click(page.getByRole('button', { name: 'Grid', exact: true }));
    await expect.poll(() => rpcState.views.length).toBe(1);
    expect(createSession).not.toHaveBeenCalled();
    expect(visibleElements(host, '[data-terminal-vacant-slot]')).toHaveLength(4);
    expect(host.querySelectorAll('[data-terminal-session-id]')).toHaveLength(0);
    expect(visibleElements(host, '[data-terminal-runtime-session]')).toHaveLength(0);
  });

  it('splits a vacant pane from its corner and context menu before any session exists', async () => {
    await page.viewport(1280, 800);
    const original = { type: 'pane', id: 'original', empty: true };
    rpcState.views = [{ id: 'empty', name: 'Empty view', layout: original, revision: 1, createdAtMs: 1, updatedAtMs: 1 }];
    const createSession = vi.fn(async () => createdSession('first-shell'));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel"
      sessionOperations={{ createSession, deleteSession: vi.fn() }} /></TerminalSessionCatalogProvider>, host);
    await userEvent.click(page.getByRole('button', { name: 'Empty view', exact: true }));
    const split = page.getByRole('button', { name: 'Split pane', exact: true });
    await expect.element(split).toBeVisible();
    await userEvent.click(split);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split left', exact: true }));
    const layout = () => rpcState.views[0].layout;
    await expect.poll(layout).toMatchObject({ axis: 'x', first: { empty: true }, second: original });
    const left = layout().first;
    expect(left.id).not.toBe(original.id);
    await expect.element(page.elementLocator(host.querySelector('[data-floe-split-pane="original"]')!).getByRole('button', { name: 'Split pane', exact: true })).toHaveFocus();
    const slot = page.elementLocator(host.querySelector('[data-terminal-vacant-slot="original"]')!);
    await userEvent.click(slot, { button: 'right', position: { x: 12, y: 12 } });
    await userEvent.click(page.getByRole('menuitem', { name: 'Split below', exact: true }));
    await expect.poll(layout).toMatchObject({ first: left, second: { axis: 'y', first: original, second: { empty: true } } });
    expect(new Set(splitWorkspaceItems(layout())).size).toBe(3);
    expect(visibleElements(host, '[data-terminal-vacant-slot]')).toHaveLength(3);
    expect(host.querySelector('[data-terminal-view-id="empty"][aria-pressed="true"]')).not.toBeNull();
    expect(createSession).not.toHaveBeenCalled();
    await userEvent.click(slot.getByRole('button', { name: 'New session', exact: true }));
    await expect.poll(layout).toMatchObject({ first: left, second: { first: { id: 'first-shell' }, second: { empty: true } } });
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('keeps the targeted compact vacancy selected across keyboard splits and dismissal', async () => {
    await page.viewport(390, 700);
    layoutState.mobile = true;
    const original = { type: 'pane', id: 'mobile-slot', empty: true };
    rpcState.views = [{ id: 'compact', name: 'Compact view', layout: original, revision: 1, createdAtMs: 1, updatedAtMs: 1 }];
    localStorage.setItem('redeven_terminal_workspace:v1:env-1:terminal_page:active-view', JSON.stringify('compact'));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '390px', height: '700px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    const split = page.getByRole('button', { name: 'Split pane', exact: true });
    await userEvent.click(split);
    await userEvent.keyboard('{Escape}');
    await expect.element(split).toHaveFocus();
    expect(rpcState.views[0].layout).toEqual(original);
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    const above = page.getByRole('menuitem', { name: 'Split above', exact: true });
    await expect.element(above).toBeVisible();
    await userEvent.click(above);
    await expect.poll(() => rpcState.views[0].layout).toMatchObject({ axis: 'y', first: { empty: true }, second: original });
    expect(visibleElements(host, '[data-terminal-vacant-slot]').map(slot => slot.getAttribute('data-terminal-vacant-slot'))).toEqual([original.id]);
    expect(host.querySelector('[data-terminal-session-id]')).toBeNull();
  });

  it('disables view and split creation at the persisted catalog and pane limits', async () => {
    const ids = Array.from({ length: 32 }, (_, index) => `capacity-${index}`);
    ids[2] = 'redi:' + ids[0];
    const balanced = (members: string[]): SplitWorkspaceLayout => members.length === 1 ? {
      type: 'pane', id: members[0], ...(members[0] === ids[1] && { empty: true }), ...(members[0] === ids[2] && { redi_for: ids[0] }),
    } : {
      type: 'split', id: crypto.randomUUID(), axis: 'x', ratio: 0.5,
      first: balanced(members.slice(0, members.length / 2)), second: balanced(members.slice(members.length / 2)),
    };
    rpcState.sessions = [createdSession(ids[0])];
    rpcState.views = Array.from({ length: 64 }, (_, index) => ({ id: `view-${index}`, name: `View ${index}`, revision: 1, createdAtMs: 1, updatedAtMs: 1,
      layout: index === 0 ? balanced(ids) : { type: 'pane', id: `vacant-${index}`, empty: true },
    }));
    const host = document.createElement('div');
    // Keep all 32 headers visible to isolate catalog capacity from space limits.
    Object.assign(host.style, { width: '9600px', height: '700px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await userEvent.click(page.getByRole('button', { name: 'View 0', exact: true }));
    expect(host.querySelector<HTMLButtonElement>('.terminal-new-view-trigger')?.disabled).toBe(true);
    expect(host.querySelector('[data-floe-split-pane="capacity-0"] [aria-label="Split pane"]')?.ariaDisabled).toBe('true');
    expect(host.querySelector<HTMLButtonElement>('[data-floe-split-pane="capacity-1"] button[aria-label="Split pane"]')?.disabled).toBe(true);
    expect(host.querySelector('[data-redi-header="capacity-0"] [aria-label="Split pane"]')?.ariaDisabled).toBe('true');
  });

  it('keeps both standalone sessions in place when a drop would create a 65th view', async () => {
    await page.viewport(1280, 800);
    rpcState.sessions = [createdSession('standalone'), { ...createdSession('dragged'), isActive: false }];
    rpcState.views = Array.from({ length: 64 }, (_, index) => ({ id: `view-${index}`, name: `View ${index}`, revision: 1, createdAtMs: 1, updatedAtMs: 1,
      layout: { type: 'pane', id: `vacant-${index}`, empty: true },
    }));
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1100px', height: '700px' }); document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady><TerminalPanel variant="panel" /></TerminalSessionCatalogProvider>, host);
    await expect.poll(() => host.querySelector('[data-terminal-session-id="standalone"]')).not.toBeNull();
    await userEvent.click(page.elementLocator(host.querySelector('[data-terminal-session-id="standalone"]')!));
    await expect.poll(() => host.querySelectorAll('[data-terminal-view-id]').length).toBe(64);
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').map(pane => pane.getAttribute('data-floe-split-pane'))).toEqual(['standalone']);
    const transfer = new DataTransfer();
    transfer.setData('application/x-redeven-terminal-session', 'dragged');
    const target = host.querySelector<HTMLElement>('[data-floe-split-pane="standalone"]')!;
    const box = target.getBoundingClientRect();
    const event = { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: box.right - 4, clientY: box.top + box.height / 2 };
    target.dispatchEvent(new DragEvent('dragover', event));
    expect(['left', 'right', 'top', 'bottom']).toContain(target.querySelector('[data-floe-split-drop]')?.getAttribute('data-floe-split-drop'));
    target.dispatchEvent(new DragEvent('drop', event));
    expect(visibleElements(host, '[data-floe-split-pane]').map(pane => pane.getAttribute('data-floe-split-pane'))).toEqual(['standalone']);
    expect(host.querySelectorAll('[data-terminal-view-id]')).toHaveLength(64);
    expect(host.textContent).toContain('Terminal layout limit reached');
  });

  it('creates each pictured view with only independent vacant panes', async () => {
    await page.viewport(1280, 800);
    let sequence = 0;
    const create = vi.fn(async () => createdSession(`preset-session-${++sequence}`));
    const host = renderCreateFlow(create);
    await expect.poll(() => runtimeState.propsBySession.has('preset-session-1')).toBe(true);
    const add = page.getByRole('button', { name: 'New view', exact: true });
    await userEvent.click(add);
    const names = ['Single pane', 'Two columns', 'Two rows', 'Three columns', 'Main left', 'Grid'];
    const counts = [1, 2, 2, 3, 3, 4];
    const option = (index: number) => page.getByRole('button', { name: names[index], exact: true });
    await expect.element(option(0)).toHaveFocus();
    const gallery = option(0).element().closest<HTMLElement>('[data-terminal-layout-gallery]')!;
    expect(gallery.innerText.trim()).toBe('');
    for (const button of gallery.querySelectorAll('button')) {
      expect(button.title).toBe(button.getAttribute('aria-label'));
      expect(getComputedStyle(button).borderTopWidth).toBe('0px');
    }
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(option(3)).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect.element(add).toHaveFocus();
    expect(create).toHaveBeenCalledTimes(1);
    expect(rpcState.views).toHaveLength(0);
    const vacancies = new Set<string>();
    const geometry = (element: Element) => [...element.querySelectorAll('rect')].map(rect => ['x', 'y', 'width', 'height'].map(attr => rect.getAttribute(attr)));
    for (const [index, count] of counts.entries()) {
      const previous = structuredClone(rpcState.views);
      await userEvent.click(add);
      const preview = geometry(option(index).element());
      expect(preview).toHaveLength(count);
      await userEvent.click(option(index));
      await expect.poll(() => rpcState.views.length).toBe(index + 1);
      expect(rpcState.views.slice(0, -1)).toEqual(previous);
      expect(create).toHaveBeenCalledTimes(1);
      const view = rpcState.views.at(-1)!;
      expect(host.querySelector(`[data-terminal-view-id="${view.id}"]`)?.getAttribute('aria-pressed')).toBe('true');
      expect(geometry(host.querySelector(`[data-terminal-view-layout="${view.id}"]`)!)).toEqual(preview);
      expect(visibleElements(host, '[data-terminal-runtime-session]')).toHaveLength(0);
      expect(visibleElements(host, '[data-floe-split-pane]')).toHaveLength(count);
      const empty = visibleElements(host, '[data-terminal-vacant-slot]');
      expect(empty).toHaveLength(count);
      for (const slot of empty) {
        const id = slot.getAttribute('data-terminal-vacant-slot')!;
        expect(vacancies.has(id)).toBe(false);
        vacancies.add(id);
      }
    }
  });

  it('keeps the existing pane active and visible while a split session is being created', async () => {
    await page.viewport(1280, 800);
    let resolveCreate!: (value: ReturnType<typeof createdSession>) => void;
    const create = vi.fn().mockResolvedValueOnce(createdSession('steady-a')).mockImplementationOnce(() => new Promise(resolve => { resolveCreate = resolve; }));
    const host = renderCreateFlow(create);
    await expect.poll(() => runtimeState.propsBySession.has('steady-a')).toBe(true);
    runtimeState.propsBySession.get('steady-a').onInteractive?.('steady-a');
    const original = host.querySelector('[data-terminal-runtime-session="steady-a"]');
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-split-pane="steady-a"] [aria-label="Split pane"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => create.mock.calls.length).toBe(2);
    expect(runtimeState.propsBySession.get('steady-a').active()).toBe(true);
    expect(host.querySelector('[data-terminal-runtime-session="steady-a"]')).toBe(original);
    expect(visibleElements(host, '[data-floe-split-pane]').map(p => p.getAttribute('data-floe-split-pane'))).toEqual(['steady-a']);
    resolveCreate(createdSession('steady-b'));
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    expect(visibleElements(host, '[data-terminal-creation-transition]')).toHaveLength(0);
    expect(host.querySelector('[data-terminal-runtime-session="steady-a"]')).toBe(original);
  });

  it('hides only the history count while an application owns scrolling and restores it for the shell', async () => {
    const host = renderCreateFlow(vi.fn(async () => createdSession()));
    await vi.waitFor(() => expect(runtimeState.propsBySession.has('created-session')).toBe(true));
    const runtime = runtimeState.propsBySession.get('created-session');
    runtime.onInteractive('created-session');
    const bar = host.querySelector<HTMLElement>('[data-testid="terminal-status-bar"]')!;
    const count = bar.querySelector<HTMLElement>('[data-terminal-history-rows]')!;
    const summary = { revision: 1, totalRows: 100, screenStartOffset: 75 };
    runtime.onHistorySummary('created-session', summary, true);
    expect(getComputedStyle(count).display).toBe('none');
    expect(bar.innerText).toContain('Session:');
    runtime.onHistorySummary('created-session', summary, false);
    expect(getComputedStyle(count).display).not.toBe('none');
    expect(count.innerText).toContain('75');
  });

  async function renderRediRows(createSession: TerminalPanelSessionOperations['createSession']) {
    await page.viewport(1440, 900);
    const row = (id: string) => ({
      type: 'split', id: 'row-' + id, axis: 'x', ratio: 0.5,
      first: { type: 'pane', id }, second: { type: 'pane', id: 'redi:' + id, redi_for: id },
    });
    rpcState.views = [{ id: 'rows', name: 'Rows', revision: 1, createdAtMs: 1, updatedAtMs: 1,
      layout: { type: 'split', id: 'grid', axis: 'y', ratio: 0.5, first: row('a'), second: row('b') } }];
    rpcState.extraGroups = [{ id: 'repo', name: 'Repo', defaultWorkingDir: '/repo', sortOrder: 1, createdAtMs: 1, updatedAtMs: 1, isDefault: false }];
    rpcState.sessions = [{ ...createdSession('a'), groupId: 'repo', isActive: false, workingDir: '/repo/src',
      localPathCapability: { workingDir: '/repo/src' }, executionContext: {
        location: { kind: 'local', phase: 'ready', source: 'shell_integration', label: '', authority: '', workingDirectory: '' },
        application: { kind: 'shell', identity: '', displayName: '' }, revision: 1, updatedAtMs: 1,
      } }, createdSession('b')];
    const host = document.createElement('div');
    Object.assign(host.style, { width: '1400px', height: '800px' });
    document.body.append(host);
    const mount = () => render(() => <TerminalSessionCatalogProvider accessReady>
      <TerminalPanel variant="panel" sessionOperations={{ createSession, deleteSession: vi.fn() }} />
    </TerminalSessionCatalogProvider>, host);
    disposeRendered = mount();
    await expect.poll(() => visibleElements(host, '[data-redi-header]').length).toBe(2);
    const split = (source: string) => host.querySelector<HTMLElement>('[data-redi-header="' + source + '"] [aria-label="Split pane"]')!;
    return { host, split, mount };
  }

  it('disables only undersized directions before requesting a shell and restores the saved tree after passive resize', async () => {
    const create = vi.fn(async () => createdSession('unused'));
    const { host, split } = await renderRediRows(create);
    const area = host.querySelector<HTMLElement>('[data-terminal-work-area]')!;
    const editor = host.querySelector('[data-terminal-redi="a"]');
    const original = rpcState.views[0].layout;
    area.style.flex = 'none';
    area.style.width = '900px';
    await userEvent.click(split('a'));
    const right = page.getByRole('menuitem', { name: 'Split right', exact: true });
    await expect.element(right).toBeDisabled();
    await expect.element(right).toHaveAttribute('aria-description', 'Not enough space. Enlarge the pane or split in another direction.');
    await expect.element(page.getByRole('menuitem', { name: 'Split below', exact: true })).toBeEnabled();
    await userEvent.keyboard('{Escape}');
    area.style.width = '550px';
    await expect.poll(() => host.querySelectorAll('nav[aria-label="Terminal panes"] button').length).toBe(4);
    area.style.width = '1140px';
    await expect.poll(() => visibleElements(host, '[data-redi-header]').length).toBe(2);
    await userEvent.click(split('a'));
    await expect.element(right).toBeEnabled();
    await userEvent.keyboard('{Escape}');
    expect(host.querySelector('[data-terminal-redi="a"]')).toBe(editor);
    expect(create).not.toHaveBeenCalled();
    expect(rpcState.views[0].layout).toEqual(original);
  });

  it.each(['right', 'left', 'above', 'below'])('splits %s of the clicked Redi using its source shell', async direction => {
    const create = vi.fn(async () => ({ ...createdSession('new'), groupId: 'repo' }));
    const { host, split } = await renderRediRows(create);
    const chat = host.querySelector('[data-terminal-redi="a"]');
    const original = host.querySelector('[data-terminal-runtime-session="a"]');
    const otherRow = rpcState.views[0].layout.second;
    expect(split('a')).not.toBeNull();
    expect(split('b')).not.toBeNull();
    await userEvent.click(split('a'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Split ' + direction, exact: true }));
    await expect.poll(() => rpcState.viewRevision).toBe(2);
    expect(create).toHaveBeenCalledExactlyOnceWith(undefined, '/repo/src', 'repo');
    const layout = rpcState.views[0].layout;
    expect(layout.second).toEqual(otherRow);
    expect(layout.first.first).toEqual({ type: 'pane', id: 'a' });
    const redi = { type: 'pane', id: 'redi:a', redi_for: 'a' };
    const terminal = { type: 'pane', id: 'new' };
    const before = direction === 'left' || direction === 'above';
    expect(layout.first.second).toMatchObject({
      type: 'split', axis: ['left', 'right'].includes(direction) ? 'x' : 'y', ratio: 0.5,
      first: before ? terminal : redi, second: before ? redi : terminal,
    });
    expect(host.querySelector('[data-terminal-redi="a"]')).toBe(chat);
    expect(host.querySelector('[data-terminal-runtime-session="a"]')).toBe(original);
    expect(runtimeState.propsBySession.get('new').active()).toBe(true);
  });

  it('cancels a Redi split with Escape and keeps both rows intact on creation failure', async () => {
    const creation = deferred<never>();
    const create = vi.fn(() => creation.promise);
    const { host, split } = await renderRediRows(create);
    const chat = host.querySelector('[data-terminal-redi="b"]');
    split('b').focus();
    await userEvent.keyboard('{Enter}');
    const right = page.getByRole('menuitem', { name: 'Split right', exact: true });
    await expect.element(right).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(right).not.toBeInTheDocument();
    await expect.element(split('b')).toHaveFocus();
    expect(create).not.toHaveBeenCalled();
    await userEvent.click(split('b'));
    await userEvent.click(right);
    await expect.poll(() => create.mock.calls.length).toBe(1);
    expect(create).toHaveBeenCalledWith(undefined, '/', 'default');
    expect(split('b').ariaDisabled).toBe('true');
    creation.reject(new Error('Creation failed'));
    await expect.poll(() => split('b').ariaDisabled).toBeNull();
    expect(host.querySelector('[data-terminal-redi="b"]')).toBe(chat);
    expect(visibleElements(host, '[data-floe-split-pane]')).toHaveLength(4);
    expect(rpcState.viewRevision).toBe(1);
  });

  it('restores a Redi split through compact tabs without stealing a later selection', async () => {
    const creation = deferred<ReturnType<typeof createdSession>>();
    const create = vi.fn(() => creation.promise);
    const { host, split, mount } = await renderRediRows(create);
    await userEvent.click(split('b'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => create.mock.calls.length).toBe(1);
    await userEvent.click(host.querySelector<HTMLElement>('[data-terminal-runtime-session="a"]')!);
    const fresh = createdSession('fresh');
    creation.resolve(fresh);
    await expect.poll(() => rpcState.viewRevision).toBe(2);
    expect(runtimeState.propsBySession.get('a').active()).toBe(true);
    expect(runtimeState.propsBySession.get('fresh').active()).toBe(false);
    disposeRendered?.();
    rpcState.sessions.push(fresh);
    layoutState.mobile = true;
    host.style.width = '390px';
    disposeRendered = mount();
    const tabs = () => host.querySelectorAll<HTMLButtonElement>('nav[aria-label="Terminal panes"] button');
    await expect.poll(() => tabs().length).toBe(5);
    await userEvent.click(tabs()[3]);
    expect(split('b').ariaDisabled).toBeNull();
    await userEvent.click(tabs()[4]);
    expect(runtimeState.propsBySession.get('fresh').active()).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps a late shell in the sidebar when its Redi target disappears but the source survives', async () => {
    const creation = deferred<ReturnType<typeof createdSession>>();
    const create = vi.fn(() => creation.promise);
    const { host, split } = await renderRediRows(create);
    await userEvent.click(split('a'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => create.mock.calls.length).toBe(1);
    const layout = removeSplitWorkspaceItem(rpcState.views[0].layout, 'redi:a');
    rpcState.views = [{ ...rpcState.views[0], layout, revision: ++rpcState.viewRevision }];
    for (const notify of rpcState.viewListeners) notify({ revision: rpcState.viewRevision, views: rpcState.views });
    creation.resolve(createdSession('fresh'));
    await expect.poll(() => host.querySelector('[data-terminal-session-id="fresh"]')).not.toBeNull();
    await expect.poll(() => split('b').ariaDisabled).toBeNull();
    expect(visibleElements(host, '[data-floe-split-pane]').map(el => el.getAttribute('data-floe-split-pane')).sort()).toEqual(['a', 'b', 'redi:b']);
    expect(rpcState.views[0].layout).toEqual(layout);
  });

  it('checks the destination type, measured terminal font and both axes while the menu stays open', async () => {
    const create = vi.fn(async () => createdSession('bounds'));
    const host = renderCreateFlow(create);
    await vi.waitFor(() => expect(runtimeState.propsBySession.has('bounds')).toBe(true));
    const runtime = runtimeState.propsBySession.get('bounds');
    runtime.onInteractive?.('bounds');
    const area = host.querySelector<HTMLElement>('[data-terminal-work-area]')!;
    Object.assign(area.style, { flex: 'none', width: '520px' });
    await userEvent.click(host.querySelector<HTMLElement>('[data-terminal-share="bounds"]')!);
    const ask = page.getByRole('menuitem', { name: 'Ask right', exact: true });
    await expect.element(ask).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Ask below', exact: true })).toBeEnabled();
    area.style.width = '560px';
    await expect.element(ask).toBeEnabled();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-split-pane="bounds"] [aria-label="Split pane"]')!);
    const right = page.getByRole('menuitem', { name: 'Split right', exact: true });
    await expect.element(right).toBeEnabled();
    runtime.onCellMetrics({ cellWidthCssPx: 15, cellHeightCssPx: 30 });
    await expect.element(right).toBeDisabled();
    area.style.width = '650px';
    host.style.height = '300px';
    await expect.element(right).toBeEnabled();
    await expect.element(page.getByRole('menuitem', { name: 'Split below', exact: true })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(create).toHaveBeenCalledOnce();
  });

  it('keeps Redi on the terminal palette when the shell theme differs or changes', async () => {
    const host = renderCreateFlow(vi.fn(async () => createdSession('palette-redi')));
    await vi.waitFor(() => expect(runtimeState.propsBySession.has('palette-redi')).toBe(true));
    runtimeState.propsBySession.get('palette-redi').onInteractive?.('palette-redi');
    const preferences = useTerminalPreferences();
    const originalTheme = preferences.userTheme();
    const htmlClass = document.documentElement.className;
    const appearance = await personalUIFixture('terminal-redi-palette');
    const surface = host.querySelector('[data-terminal-runtime-session="palette-redi"]');
    try {
      document.documentElement.className = 'light';
      await preferences.setUserTheme('terracottaDark');
      await userEvent.click(host.querySelector<HTMLButtonElement>('[data-terminal-share="palette-redi"]')!);
      expect(host.querySelector('.tr-place,.tr-preview')).toBeNull();
      const place = host.querySelector<HTMLElement>('[data-terminal-work-area]')!;
      const colors = () => runtimeState.propsBySession.get('palette-redi').themeColors();
      expect(getComputedStyle(place).getPropertyValue('--foreground').trim()).toBe(colors().foreground);
      const below = page.getByRole('menuitem', { name: 'Ask below', exact: true });
      const menu = below.element().closest<HTMLElement>('[role="menu"]')!;
      expect(menu.querySelector('[data-redi-command]')).not.toBeNull();
      const contrast = menuContrast();
      await below.hover();
      for (const preset of redevenTerminalPresets) {
        await preferences.setUserTheme(preset.id);
        await expect.poll(() => place.style.getPropertyValue('--background')).toBe(preset.colors.background);
        await Promise.all(menu.getAnimations({ subtree: true }).map(animation => animation.finished));
        expect.soft(getComputedStyle(below.element()).getPropertyValue('--tr-highlight'), preset.id).toBeTruthy();
        expect.soft(contrast(below.element()), preset.id + ' Redi hover').toBeGreaterThanOrEqual(4.5);
      }
      await preferences.setUserTheme('terracottaDark');
      await userEvent.click(below);
      await expect.poll(()=>host.querySelector('.tr-chat')).not.toBeNull();
      const pane = host.querySelector<HTMLElement>('.tr-chat')!;
      expect(pane.closest('[data-floe-split-pane]')?.getAttribute('data-floe-split-pane')).toBe('redi:palette-redi');
      expect(host.querySelector('.tr-divider,.tr-chip select')).toBeNull();
      const verify = (mode: string) => {
        const style = getComputedStyle(pane);
        expect(style.colorScheme).toBe(mode);
        for (const name of ['--background','--redeven-surface-main']) expect(style.getPropertyValue(name).trim()).toBe(colors().background);
        for (const name of ['--foreground','--card-foreground','--floe-ink','--redeven-chat-text']) expect(style.getPropertyValue(name).trim()).toBe(colors().foreground);
        for (const selector of ['.tr-trigger', '.tr-header']) {
          const icon = host.querySelector<SVGSVGElement>(selector + ' > svg.redeven-redi-icon')!;
          expect(icon.getAttribute('viewBox')).toBe('0 0 16 16');
          expect(icon.getBoundingClientRect().width).toBe(16);
          expect(icon.getBoundingClientRect().height).toBe(16);
          expect(getComputedStyle(icon).getPropertyValue('--redi-ink').trim()).toBe(colors().foreground);
          expect(getComputedStyle(icon).getPropertyValue('--redi-screen').trim()).toBe(colors().background);
        }
        expect(host.querySelector('.tr-chat')).toBe(pane);
        expect(host.querySelector('[data-terminal-runtime-session="palette-redi"]')).toBe(surface);
      };
      verify('dark');
      document.documentElement.className = 'dark';
      await preferences.setUserTheme('light'); verify('light');
      document.documentElement.className = 'light';
      await preferences.setUserTheme('solarizedDark'); verify('dark');
      const doc = terminalPresetDocument(redevenTerminalPresets[0]);
      doc.colors = {...doc.colors, foreground:'#839fba', background:'#101f2b'}; doc.mode='dark';
      await installTerminalTheme(doc); verify('dark');
      await preferences.setUserTheme('system'); verify('dark');
    } finally { await preferences.setUserTheme(originalTheme); appearance.dispose(); document.documentElement.className = htmlClass; }
  });

  it('keeps headers, dividers and buttons within the selected terminal palette across shell themes', async () => {
    let sequence = 0;
    const host = renderCreateFlow(vi.fn(async () => createdSession('palette-' + ++sequence)));
    await vi.waitFor(() => expect(runtimeState.propsBySession.has('palette-1')).toBe(true));
    runtimeState.propsBySession.get('palette-1').onInteractive?.('palette-1');
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-split-pane="palette-1"] [aria-label="Split pane"]')!);
    await userEvent.click(page.getByRole('menuitem', { name: 'Split right', exact: true }));
    await expect.poll(() => visibleElements(host, '[data-floe-split-pane]').length).toBe(2);
    const preferences = useTerminalPreferences();
    const originalTheme = preferences.userTheme();
    const htmlClass = document.documentElement.className;
    const appearance = await personalUIFixture('terminal-panel-palette');
    try {
      const doc = terminalPresetDocument(redevenTerminalPresets[0]);
      doc.colors = {...doc.colors, foreground:'#849ec2', brightRed:'#bb4149'};
      const originalNode = host.querySelector('[data-terminal-runtime-session="palette-1"]');
      await installTerminalTheme(doc);
      expect(runtimeState.propsBySession.get('palette-1').themeColors()).toEqual(doc.colors);
      expect(runtimeState.propsBySession.get('palette-2').themeColors()).toEqual(doc.colors);
      expect(host.querySelector('[data-terminal-runtime-session="palette-1"]')).toBe(originalNode);
      for (const terminalTheme of ['light', 'dark', 'solarizedDark', 'terracottaDark'] as const) {
        document.documentElement.className = terminalTheme === 'light' ? 'dark' : 'light';
        await preferences.setUserTheme(terminalTheme);
        const area = host.querySelector<HTMLElement>('[data-terminal-work-area]')!;
        const colors = runtimeState.propsBySession.get('palette-1').themeColors();
        expect(colors).toEqual(redevenTerminalPresets.find(preset => preset.id === terminalTheme)?.colors);
        expect(runtimeState.propsBySession.get('palette-2').themeColors()).toEqual(colors);
        expect(host.querySelector('[data-terminal-runtime-session="palette-1"]')).toBe(originalNode);
        expect(area.style.getPropertyValue('--background')).toBe(colors.background);
        expect(area.style.getPropertyValue('--foreground')).toBe(colors.foreground);
        expect(area.style.getPropertyValue('--primary')).toBe(colors.foreground);
        expect(area.style.getPropertyValue('--ring')).toBe(colors.foreground);
        expect(area.style.getPropertyValue('--floe-ink-soft')).toBe(area.style.getPropertyValue('--muted-foreground'));
        expect(area.style.getPropertyValue('--floe-state-hover')).toContain(colors.background);
        const inactiveHeader = host.querySelector<HTMLElement>('[data-floe-split-pane][data-active="false"] [data-floe-split-header]')!;
        expect(inactiveHeader.getBoundingClientRect().height).toBe(28);
        expect(getComputedStyle(inactiveHeader).backgroundColor).toBe(getComputedStyle(area).backgroundColor);
        expect(getComputedStyle(inactiveHeader).borderBottomColor).toBe(getComputedStyle(host.querySelector('[data-floe-split-header]')!).borderBottomColor);
        await expect.poll(() => getComputedStyle(inactiveHeader.querySelector('button')!).color).toBe(getComputedStyle(inactiveHeader).color);
        const divider = host.querySelector<HTMLElement>('[data-floe-split-divider]')!;
        expect(getComputedStyle(divider).backgroundColor).toBe(getComputedStyle(area).backgroundColor);
        const target = inactiveHeader.closest<HTMLElement>('[data-floe-split-pane]')!;
        const box = target.getBoundingClientRect();
        const transfer = new DataTransfer(); transfer.setData('application/x-redeven-terminal-session', 'palette-1');
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: box.left + 2, clientY: box.top + box.height / 2 }));
        const preview = target.querySelector<HTMLElement>('[data-floe-split-drop]')!;
        expect(getComputedStyle(preview).borderWidth).toBe('3px');
        expect(getComputedStyle(preview).borderColor).toBe(getComputedStyle(area).color);
        expect(preview.getBoundingClientRect().width).toBeCloseTo(box.width / 2, 0);
        target.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
        expect(host.querySelector('[data-floe-split-drop]')).toBeNull();
      }
    } finally { await preferences.setUserTheme(originalTheme); appearance.dispose(); document.documentElement.className = htmlClass; }
  });

  it('keeps page snapshots separate and routes the single Ask Redi item into the terminal pane', async () => {
    let readPage = (): Readonly<Record<string, unknown>> | undefined => undefined;
    const host = renderCreateFlow(vi.fn(async () => createdSession()), read => { readPage = read; });
    await vi.waitFor(() => expect(runtimeState.propsBySession.has('created-session')).toBe(true));
    const runtime = runtimeState.propsBySession.get('created-session');
    runtime.onInteractive?.('created-session');
    let screen = '$ run tests\nvisible failure 🪷';
    let selection = 'selected fragment';
    const readBufferLine = vi.fn(() => 'offscreen live output');
    const viewport: SemanticTerminalViewportHandle = {
      activate: vi.fn(async () => undefined), focus: vi.fn(), forceResize: vi.fn(), setAppearance: vi.fn(),
      getDimensions: () => ({ rows: 24, cols: 80 }),
      getTerminalInfo: () => ({ rows: 24, cols: 80, bufferLength: 1000 }),
      readBufferLine, getVisibleScreenText: () => screen,
      getSelectionText: () => selection, hasSelection: () => Boolean(selection),
      copySelection: vi.fn(async () => ({ copied: false, reason: 'empty_selection', source: 'command' } as const)),
      getTouchScrollRuntime: () => ({ scrollLines: vi.fn(() => true), scrollPixels: vi.fn(() => true), resetGesture: vi.fn() }),
      setSearchResultsCallback: vi.fn(), clearSearch: vi.fn(), findNext: vi.fn(), findPrevious: vi.fn(),
      getPresentation: () => null,
    };
    runtime.registerViewport('created-session', viewport);
    const readInactiveScreen = vi.fn(() => 'inactive session content');
    runtime.registerViewport('inactive-session', { ...viewport, getVisibleScreenText: readInactiveScreen });
    expect(readPage()).toEqual({
      session: { id: 'created-session', name: 'Workspace', working_directory: '/workspace' },
      screen_text: screen,
    });
    const frozen = flowerPageContextSnapshot({ environmentID: 'env-1', environmentName: 'Development',
      pageID: 'terminal', pageName: 'Terminal', capturedAtMs: 1, state: readPage() });
    const frozenScreen = screen;
    screen = 'scrolled history currently visible';
    expect(frozen.content).toContain(frozenScreen);
    expect(readPage()?.screen_text).toBe(screen);

    const surface = host.querySelector<HTMLElement>('[data-terminal-runtime-session]')!;
    const ask = async () => {
      surface.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 450, clientY: 200 }));
      expect(page.getByRole('menuitem', { name: 'Share terminal with Redi' }).elements()).toHaveLength(0);
      await userEvent.click(page.getByRole('menuitem', { name: 'Ask Redi', exact: true }));
      await expect.poll(()=>page.getByRole('menuitem',{name:'Ask right'}).elements().length).toBe(1);
      expect(flowerLauncher).not.toHaveBeenCalled();
      document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
    };
    await ask();
    selection = '';
    await ask();
    expect(readBufferLine).not.toHaveBeenCalled();
    expect(readInactiveScreen).not.toHaveBeenCalled();
    screen = `${'🪷'.repeat(10_001)}\nlatest prompt`;
    const bounded = readPage()?.screen_text as string;
    expect(Array.from(bounded)).toHaveLength(10_000);
    expect(bounded.startsWith('...')).toBe(true);
    expect(bounded.endsWith('latest prompt')).toBe(true);
    await ask();

    runtime.registerViewport('created-session', null);
    expect(readPage()).toEqual({ session: { id: 'created-session', name: 'Workspace', working_directory: '/workspace' } });
    runtime.registerViewport('created-session', { ...viewport, getVisibleScreenText: () => { throw new Error('disposed viewport'); } });
    expect(readPage()).toEqual({ session: { id: 'created-session', name: 'Workspace', working_directory: '/workspace' } });
  });

  it('does not allocate an empty footer for the header island', async () => {
    const host = document.createElement('div');
    Object.assign(host.style, { width: '960px', height: '640px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady>
      <TerminalPanel />
    </TerminalSessionCatalogProvider>, host);
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(host.querySelector('[data-terminal-flower-anchor]')).toBeNull();
    expect(host.querySelector('[data-testid="terminal-status-bar"]')).toBeNull();
  });

  it.each(['workbench', 'mobile'] as const)('does not register a Redi entry in a %s terminal', async (mode) => {
    layoutState.mobile = mode === 'mobile';
    const host = document.createElement('div');
    Object.assign(host.style, { width: '960px', height: '640px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady>
      <TerminalPanel variant={mode === 'workbench' ? 'workbench' : 'panel'} />
    </TerminalSessionCatalogProvider>, host);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(host.querySelector('[data-terminal-flower-anchor]')).toBeNull();
  });

  it('keeps recovery controls within the terminal footer across narrow widths', async () => {
    rpcState.sessions = [createdSession()];
    const host = document.createElement('div');
    Object.assign(host.style, { width: '960px', height: '640px' });
    document.body.append(host);
    disposeRendered = render(() => <TerminalSessionCatalogProvider accessReady>
      <TerminalPanel />
    </TerminalSessionCatalogProvider>, host);
    await vi.waitFor(() => expect(runtimeState.propsBySession.has('created-session')).toBe(true));
    const runtime = runtimeState.propsBySession.get('created-session');
    for (const width of [960, 720, 640]) {
      host.style.width = `${width}px`;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(host.querySelector('[data-testid="terminal-shared-geometry-status-notice"]')).toBeNull();
      const footer = host.querySelector<HTMLElement>('[data-testid="terminal-status-bar"]')!;
      const bounds = footer.getBoundingClientRect();
      expect(bounds.height).toBe(28);
      runtime.onRuntimeStatus('created-session', { state: 'degraded', retryable: true });
      const recovery = host.querySelector<HTMLElement>('[data-testid="terminal-recovery-status-actions"]')!;
      expect(recovery.getBoundingClientRect().left).toBeGreaterThanOrEqual(bounds.left);
      expect(recovery.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
      runtime.onRuntimeStatus('created-session', { state: 'idle' });
      expect(host.scrollWidth).toBe(host.clientWidth);
    }
  });

  it.each(['catalog first', 'reply first'])('keeps the same sidebar slot and button through creation (%s)', async order => {
    const create = deferred<ReturnType<typeof createdSession>>();
    const createSession = vi.fn(() => create.promise);
    const remove = vi.fn(async (_id: string) => undefined);
    const host = renderCreateFlow(createSession, undefined, remove);
    await vi.waitFor(() => expect(createSession).toHaveBeenCalledOnce());
    const button = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id]')!;
    const slot = button.closest<HTMLElement>('[data-terminal-motion-slot]')!;
    const siblings = slot.parentElement!;
    const session = createdSession();
    expect(button.dataset.terminalSessionId).not.toBe(session.id);
    button.focus();

    if (order === 'catalog first') {
      rpcState.sessions = [session];
      host.querySelector<HTMLButtonElement>('[data-testid="terminal-sidebar-refresh"]')!.click();
      await vi.waitFor(() => expect(button.dataset.terminalSessionId).toBe(session.id));
    }
    create.resolve(session);
    await vi.waitFor(() => expect(button.dataset.terminalSessionId).toBe(session.id));
    runtimeState.propsBySession.get(session.id).onInteractive(session.id);
    expect(siblings.children).toHaveLength(1);
    expect(siblings.firstElementChild).toBe(slot);
    expect(document.activeElement).toBe(button);
    const close = slot.querySelector<HTMLButtonElement>('[data-terminal-session-close]')!;
    expect(close.dataset.terminalSessionClose).toBe(session.id);
    expect(close.disabled).toBe(false);
    close.click();
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith(session.id));
  });

  it('keeps one animated curtain node while only its text changes from creating to attaching', async () => {
    const create = deferred<ReturnType<typeof createdSession>>();
    const host = renderCreateFlow(vi.fn(() => create.promise));

    await vi.waitFor(() => expect(
      host.querySelector('[data-redeven-loading-curtain-stage="creating"]'),
    ).toBeTruthy());
    const curtain = host.querySelector('[data-redeven-loading-curtain-stage="creating"]') as HTMLElement;
    const transition = curtain.closest('[data-terminal-creation-transition]') as HTMLElement;
    const indicator = curtain.querySelector('.redeven-loading-curtain__indicator-bar') as HTMLElement;
    const message = curtain.querySelector('.redeven-loading-curtain__message') as HTMLElement;
    const creatingText = message.textContent;

    await new Promise((resolve) => setTimeout(resolve, 80));
    const animation = indicator.getAnimations()[0];
    expect(animation).toBeTruthy();
    const creatingAnimationTime = Number(animation.currentTime);

    create.resolve(createdSession());

    await vi.waitFor(() => expect(
      transition.querySelector('[data-redeven-loading-curtain-stage="attaching"]'),
    ).toBe(curtain));
    expect(transition.querySelector('.redeven-loading-curtain__indicator-bar')).toBe(indicator);
    expect(transition.querySelector('.redeven-loading-curtain__message')).toBe(message);
    expect(message.textContent).not.toBe(creatingText);
    expect(runtimeState.propsBySession.get('created-session')?.initialLoadingCurtainOwnedByParent?.()).toBe(true);
    expect(visibleElements(transition, '[role="status"]')).toHaveLength(1);
    expect(visibleElements(transition, '[role="progressbar"]')).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(indicator.getAnimations()[0]).toBe(animation);
    expect(Number(animation.currentTime)).toBeGreaterThan(creatingAnimationTime);

    runtimeState.propsBySession.get('created-session')?.onInteractive?.('created-session');
    await vi.waitFor(() => expect(transition.isConnected).toBe(false));
    expect(host.querySelector('[data-terminal-runtime-session="created-session"]')).toBeTruthy();
    expect(runtimeState.propsBySession.get('created-session')?.initialLoadingCurtainOwnedByParent?.()).toBe(false);
    runtimeState.propsBySession.get('created-session')?.onRuntimeStatus?.('created-session', { state: 'reconnecting' });
    expect(host.querySelector('[data-terminal-creation-transition]')).toBeNull();
  });

  it('removes the continuity curtain when terminal creation fails', async () => {
    const create = deferred<ReturnType<typeof createdSession>>();
    const createSession = vi.fn(() => create.promise);
    const host = renderCreateFlow(createSession);

    await vi.waitFor(() => expect(host.querySelector('[data-terminal-creation-transition]')).toBeTruthy());
    await vi.waitFor(() => expect(createSession).toHaveBeenCalledOnce());
    create.reject(new Error('creation failed for test'));

    await vi.waitFor(() => expect(host.querySelector('[data-terminal-creation-transition]')).toBeNull());
    expect(host.querySelector('[data-terminal-pending-surface="true"]')?.textContent).toContain(
      'creation failed for test',
    );
  });

  it('hands loading ownership back to the runtime on a blocking attach failure', async () => {
    const create = deferred<ReturnType<typeof createdSession>>();
    const host = renderCreateFlow(vi.fn(() => create.promise));

    await vi.waitFor(() => expect(host.querySelector('[data-terminal-creation-transition]')).toBeTruthy());
    create.resolve(createdSession());
    await vi.waitFor(() => expect(
      host.querySelector('[data-redeven-loading-curtain-stage="attaching"]'),
    ).toBeTruthy());

    const runtimeProps = runtimeState.propsBySession.get('created-session');
    expect(runtimeProps.initialLoadingCurtainOwnedByParent()).toBe(true);
    runtimeProps.onRuntimeStatus?.('created-session', { state: 'blocking', failureCode: 'terminal_attach_failed' });

    await vi.waitFor(() => expect(host.querySelector('[data-terminal-creation-transition]')).toBeNull());
    expect(runtimeProps.initialLoadingCurtainOwnedByParent()).toBe(false);
  });

  it('keeps concurrent creation transitions correlated by their stable pending identities', async () => {
    const first = deferred<ReturnType<typeof createdSession>>();
    const second = deferred<ReturnType<typeof createdSession>>();
    const createSession = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const [request, setRequest] = createSignal({
      requestId: 'create-first',
      workingDir: '/workspace/first',
      preferredName: 'First',
    });
    const host = document.createElement('div');
    Object.assign(host.style, { width: '960px', height: '640px' });
    document.body.append(host);
    disposeRendered = render(() => (
      <TerminalSessionCatalogProvider accessReady>
        <TerminalPanel
          variant="panel"
          openSessionRequest={request()}
          sessionOperations={{ createSession, deleteSession: vi.fn(async () => undefined) }}
        />
      </TerminalSessionCatalogProvider>
    ), host);

    await vi.waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    const firstTransition = host.querySelector('[data-terminal-creation-transition]') as HTMLElement;
    expect(firstTransition).toBeTruthy();
    setRequest({
      requestId: 'create-second',
      workingDir: '/workspace/second',
      preferredName: 'Second',
    });
    await vi.waitFor(() => expect(createSession).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(host.querySelectorAll('[data-terminal-creation-transition]')).toHaveLength(2));
    const secondTransition = [...host.querySelectorAll<HTMLElement>('[data-terminal-creation-transition]')]
      .find((element) => element !== firstTransition) as HTMLElement;
    expect(secondTransition).toBeTruthy();

    first.resolve({ ...createdSession('first-session'), name: 'First', workingDir: '/workspace/first' });
    await vi.waitFor(() => expect(
      firstTransition.querySelector('[data-redeven-loading-curtain-stage="attaching"]'),
    ).toBeTruthy());
    expect(firstTransition.isConnected).toBe(true);
    expect(secondTransition.querySelector('[data-redeven-loading-curtain-stage="creating"]')).toBeTruthy();

    runtimeState.propsBySession.get('first-session')?.onInteractive?.('first-session');
    await vi.waitFor(() => expect(firstTransition.isConnected).toBe(false));
    expect(secondTransition.isConnected).toBe(true);

    second.resolve({ ...createdSession('second-session'), name: 'Second', workingDir: '/workspace/second' });
    await vi.waitFor(() => expect(
      secondTransition.querySelector('[data-redeven-loading-curtain-stage="attaching"]'),
    ).toBeTruthy());
    runtimeState.propsBySession.get('second-session')?.onInteractive?.('second-session');
    await vi.waitFor(() => expect(secondTransition.isConnected).toBe(false));
  });

  it('keeps terminal runtime and session filter while desktop navigation adapts to local width', async () => {
    await page.viewport(1280, 850);
    let readPage = (): Readonly<Record<string, unknown>> | undefined => undefined;
    const host = renderCreateFlow(vi.fn(async () => createdSession()), read => { readPage = read; });
    await expect.poll(() => host.querySelector('[data-terminal-runtime-session]')).toBeTruthy();
    const runtime = host.querySelector('[data-terminal-runtime-session]');
    expect(readPage()).toMatchObject({ session: { id: 'created-session', name: 'Workspace', working_directory: '/workspace' } });
    expect(readPage()).not.toHaveProperty('output');
    const filter = host.querySelector<HTMLInputElement>('[data-testid="terminal-session-filter"]')!;
    await userEvent.fill(filter, 'Workspace');
    host.style.width = '640px';
    await expect.poll(() => host.querySelector('[data-terminal-sidebar-presentation]')?.getAttribute('data-terminal-sidebar-presentation')).toBe('overlay');
    expect(host.querySelector('[data-terminal-mobile-drawer]')).toBeNull();
    expect(drawerInset(host)).toBe(16);
    const trigger = host.querySelector<HTMLButtonElement>('[data-testid="terminal-session-drawer-open"]')!;
    await userEvent.click(trigger);
    await expect.poll(() => host.querySelector('[data-floe-drawer-side="left"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="terminal-session-filter"]')).toBe(filter);
    expect(document.activeElement).not.toBe(filter);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.activeElement).toBe(trigger);
    await userEvent.click(trigger);
    await expect.poll(() => host.querySelector('[data-floe-drawer-side="left"]')).toBeTruthy();
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-dialog-backdrop]')!);
    await expect.poll(() => host.querySelector('[data-floe-drawer-side="left"]')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(trigger);
    host.style.width = '1000px';
    await expect.poll(() => host.querySelector('[data-terminal-sidebar-presentation]')?.getAttribute('data-terminal-sidebar-presentation')).toBe('inline');
    expect(host.querySelector('[data-terminal-runtime-session]')).toBe(runtime);
    expect(host.querySelector('[data-testid="terminal-session-filter"]')).toBe(filter);
    expect(filter.value).toBe('Workspace');
  });

});
