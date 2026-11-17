import { GlobalFlowerContextMenu } from '../../../../../flower_ui/src/GlobalFlowerContextMenu';
import { createFlowerContextSources, FlowerContextSources, FlowerContextSource } from '../flower/FlowerContextSource';
import { flowerPageContextSnapshot } from '../flower/flowerPageContext';
import '../../index.css';

import { commands, page, userEvent } from 'vitest/browser';
import { LayoutProvider, ThemeProvider, useTheme } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { createRoot, createSignal } from 'solid-js';
import { createContainerOperationSession, type ContainerOperationSession } from '../services/containerOperationSession';
import { FlowerTurnLauncherWindow as SharedLauncher } from '../widgets/FlowerTurnLauncherWindow';
import type { FlowerTurnLauncherIntent } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import { requestContainerResourceNavigation } from '../services/containerResourceNavigation';

const browserHarness = vi.hoisted(() => ({
  scope: '',
  session: undefined as ContainerOperationSession | undefined,
  askFlower: vi.fn(),
  phase: () => 'ready' as 'ready' | 'revalidating',
  notify: { info: vi.fn(), error: vi.fn(), success: vi.fn() },
  listRuntimes: vi.fn(),
  listResources: vi.fn(),
  resourceDetails: vi.fn(),
  imageBuildHistory: vi.fn(),
  volumeDiskUsage: vi.fn(),
  listOperations: vi.fn(),
  getOperation: vi.fn(),
  openSettings: vi.fn(),
  preflight: vi.fn(),
  createExecSession: vi.fn(),
  deleteExecSession: vi.fn(),
  execTerminalProps: new Map<string, any>(),
}));

vi.mock('@floegence/floe-webapp-core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core')>(),
  useNotification: () => browserHarness.notify,
}));

vi.mock('../widgets/ContainerExecTerminal', () => ({
  ContainerExecTerminal: (props: any) => {
    browserHarness.execTerminalProps.set(props.sessionID, props);
    return <div class="container-exec-terminal-surface" data-container-exec-terminal data-session-id={props.sessionID} />;
  },
}));

vi.mock('../widgets/FilePreviewContext', async (importOriginal) => ({
  ...await importOriginal<typeof import('../widgets/FilePreviewContext')>(),
  useFilePreviewContext: () => ({ openPreview: vi.fn() }),
}));

vi.mock('./EnvContext', () => ({
  useEnvContext: () => ({
    containerOperationSession: browserHarness.session,
    resourceCacheAccess: () => ({ phase: browserHarness.phase(), generation: 0, scope: browserHarness.scope }),
    env_id: () => 'env-26',
    openFlowerTurnLauncher: browserHarness.askFlower,
    env: () => ({ name: 'udesk26', permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true } }),
    goActivity: vi.fn(),
    openSettings: browserHarness.openSettings,
  }),
}));

vi.mock('../services/uiStorage', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/uiStorage')>(),
  readUIStorageJSON: (_key: string, fallback: unknown) => fallback,
  writeUIStorageJSON: vi.fn(),
}));

vi.mock('@floegence/floe-webapp-protocol', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-protocol')>(),
  useProtocol: () => ({ session: () => null }),
}));

vi.mock('../protocol/redeven_v1', async (importOriginal) => ({
  ...await importOriginal<typeof import('../protocol/redeven_v1')>(),
  useRedevenRpc: () => ({
    fs: {
      getPathContext: async () => ({
        agentHomePathAbs: '/home/demo',
        homePathAbs: '/home/demo',
        defaultRootId: 'home',
        roots: [
          { id: 'home', label: 'Home', pathAbs: '/home/demo', kind: 'home', permissions: { read: true, write: true } },
          { id: 'computer', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: false } },
        ],
      }),
      list: vi.fn().mockResolvedValue({ entries: [] }),
    },
  }),
}));

vi.mock('../services/containerResourcesApi', async original => ({
  ...await original<typeof import('../services/containerResourcesApi')>(),
  listContainerRuntimes: browserHarness.listRuntimes,
  listContainerServices: vi.fn().mockResolvedValue([
    {
      service_id: 'container_service_docker', engine: 'docker', name: 'Docker Engine', implementation: 'docker_engine', state: 'running', version: '27.3.1',
      capabilities: { start: false, stop: true, restart: true },
      configuration: { mode: 'local', sources: ['engine', 'docker_cli'] },
    },
    {
      service_id: 'container_service_podman', engine: 'podman', name: 'Podman', implementation: 'unavailable', state: 'not_installed', guidance_code: 'install',
      capabilities: { start: false, stop: false, restart: false },
      configuration: { mode: 'unavailable' },
    },
  ]),
  getContainerServiceConfiguration: vi.fn().mockResolvedValue({
    service_id: 'container_service_docker',
    sources: [
      { source_id: 'engine', display_path: '~/.docker/daemon.json', status: 'ready', exists: true, format: 'json', sections: ['advanced'], apply_modes: ['save', 'save_and_restart'], content: '{}\n', base_revision: 'sha256:engine' },
      { source_id: 'docker_cli', display_path: '~/.docker/config.json', status: 'ready', exists: true, format: 'json', sections: ['general', 'proxy', 'credentials', 'advanced'], apply_modes: ['save'], base_revision: 'sha256:client', content: '{\n  "currentContext": "desktop-linux",\n  "credsStore": "desktop",\n  "proxies": {\n    "default": {}\n  }\n}\n', protected_registries: ['registry.example.test'], context_options: ['default', 'desktop-linux'] },
    ],
  }),
  listContainerResources: browserHarness.listResources,
  getContainerResourceDetails: browserHarness.resourceDetails,
  listContainerOperations: browserHarness.listOperations,
  listContainerOperationEvents: vi.fn().mockResolvedValue([]),
  subscribeContainerOperationEvents: vi.fn().mockResolvedValue(undefined),
  createComposeProjectDefinition: vi.fn(),
  getComposeProjectDefinition: vi.fn(),
  updateComposeProjectDefinition: vi.fn(),
  deleteComposeProjectDefinition: vi.fn(),
  getContainerImageBuildHistory: browserHarness.imageBuildHistory,
  getVolumeDiskUsage: browserHarness.volumeDiskUsage,
  getRawContainerInspect: vi.fn().mockResolvedValue({}),
  listContainerResourceFiles: vi.fn().mockResolvedValue({ path: '/', entries: [], truncated: false }),
  readContainerResourceFile: vi.fn().mockResolvedValue(new Blob()),
  cancelContainerOperation: vi.fn(),
  createContainerOperation: vi.fn(),
  createContainerExecSession: browserHarness.createExecSession,
  deleteContainerExecSession: browserHarness.deleteExecSession,
  getContainerStats: vi.fn().mockResolvedValue({
    sampled_at_unix_ms: 1_725_000_000_000,
    container_id: 'e2c83fcda485',
    cpu_percent: 37.4,
    memory_bytes: 268_435_456,
    memory_limit: 1_073_741_824,
    network_rx_bytes: 12_582_912,
    network_tx_bytes: 4_194_304,
  }),
  preflightContainerOperation: browserHarness.preflight,
  getContainerOperation: browserHarness.getOperation,
  subscribeContainerOperation: vi.fn(),
  subscribeContainerLogs: vi.fn().mockResolvedValue(undefined),
  subscribeContainerStats: vi.fn().mockImplementation(async (_identity: string, _engine: string, _endpoint: string, observe: (sample: unknown) => void) => {
    observe({
      sampled_at_unix_ms: 1_725_000_000_000,
      container_id: 'e2c83fcda485',
      cpu_percent: 31.4,
      memory_bytes: 260_000_000,
      memory_limit: 1_073_741_824,
      network_rx_bytes: 12_000_000,
      network_tx_bytes: 4_000_000,
    });
    observe({
      sampled_at_unix_ms: 1_725_000_001_000,
      container_id: 'e2c83fcda485',
      cpu_percent: 38.2,
      memory_bytes: 275_000_000,
      memory_limit: 1_073_741_824,
      network_rx_bytes: 13_000_000,
      network_tx_bytes: 4_400_000,
    });
  }),
  subscribeContainerStatsCollection: vi.fn().mockImplementation(async (_engine: string, _endpoint: string, observe: (sample: unknown) => void) => {
    observe({ sampled_at_unix_ms: Date.now(), samples: [{ container_id: 'e2c83fcda485', cpu_percent: 38.2, memory_bytes: 275_000_000 }] });
  }),
  tailContainerLogs: vi.fn().mockResolvedValue([]),
}));

import { EnvContainersPage } from './EnvContainersPage';
import { ContainersPageSkeleton } from './ContainersPresentation';

const mediaCommands = commands as unknown as {
  emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void>;
  installContainerServiceIconRoutes: () => Promise<void>;
};

async function settle(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function mount(variant: 'activity' | 'workbench' = 'activity', appearance: 'light' | 'dark' = 'light', skeleton = false) {
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.inset = '0';
  document.body.append(host);
  function Surface() {
    useTheme().setTheme(appearance);
    return <I18nProvider>{skeleton ? <ContainersPageSkeleton /> : <EnvContainersPage variant={variant} />}</I18nProvider>;
  }
  const dispose = render(() => <ThemeProvider><Surface /></ThemeProvider>, host);
  return { host, dispose };
}

describe('native Containers responsive product surface', () => {
  let dispose: (() => void) | undefined;
  let disposeSession: (() => void) | undefined;

  beforeEach(async () => {
    await mediaCommands.installContainerServiceIconRoutes();
    const api = await import('../services/containerResourcesApi');
    vi.mocked(api.listContainerOperationEvents).mockReset().mockResolvedValue([]);
    vi.mocked(api.cancelContainerOperation).mockReset();
    vi.mocked(api.listContainerServices).mockReset().mockResolvedValue([{service_id:'container_service_docker',engine:'docker',name:'Docker Engine',implementation:'docker_engine',state:'running',version:'27.3.1',capabilities:{start:false,stop:true,restart:true},configuration:{mode:'local',sources:['engine','docker_cli']}},{service_id:'container_service_podman',engine:'podman',name:'Podman',implementation:'unavailable',state:'not_installed',guidance_code:'install',capabilities:{start:false,stop:false,restart:false},configuration:{mode:'unavailable'}}]);
    browserHarness.scope = '';
    browserHarness.askFlower.mockReset();
    browserHarness.phase = () => 'ready';
    document.documentElement.classList.add('dark');
    window.localStorage.clear();
    window.localStorage.setItem('redeven_ui_language_preference', 'en-US');
    browserHarness.listRuntimes.mockReset().mockResolvedValue([{
      endpoint_id: 'desktop-linux', engine: 'docker', state: 'ready', engine_version: '27.3.1', rootless: false,
      capabilities: { collection_stats: true, volume_files: false, exec: false },
    }, { engine: 'podman', state: 'not_installed' }]);
    browserHarness.createExecSession.mockReset().mockResolvedValue({ session_id: 'exec-session-1' });
    browserHarness.volumeDiskUsage.mockReset().mockResolvedValue({ sampled_at_unix_ms: 1, volumes: [] });
    browserHarness.listOperations.mockReset().mockResolvedValue([]);
    browserHarness.deleteExecSession.mockReset().mockResolvedValue(undefined);
    browserHarness.execTerminalProps.clear();
    browserHarness.listResources.mockReset().mockResolvedValue([
      {
        container_id: '8bbf320351e557285fe1f143ee14a6d2334f24f5', name: 'redeven-api',
        image: { reference: 'ghcr.io/floegence/redeven-api:edge' }, state: 'running', health: 'healthy',
        group_name: 'redeven-dev', created_at_unix_ms: 1_725_000_000_000,
        management: { managed: true, owner: { kind: 'web_service', service_id: 'service-api', name: 'Redeven API' } },
      },
      {
        container_id: 'e2c83fcda4850de717be32128754ce4764efb434', name: 'postgres-development',
        image: { reference: 'postgres:17-alpine' }, state: 'running', health: 'healthy',
        group_name: 'development', created_at_unix_ms: 1_724_000_000_000, management: { managed: false },
      },
      {
        container_id: 'd8ce8083e6116de35aff5ca35abce727d1c87c9b', name: 'worker-build-cache',
        image: { reference: 'debian:stable-slim' }, state: 'exited',
        created_at_unix_ms: 1_723_000_000_000, management: { managed: false },
      },
      {
        container_id: '8a90b48175ec71187b114e2d8f47ac9a78cf4fd9', name: 'metrics-collector',
        image: { reference: 'otel/opentelemetry-collector:latest' }, state: 'paused',
        group_name: 'observability', created_at_unix_ms: 1_722_000_000_000, management: { managed: false },
      },
    ]);
    browserHarness.resourceDetails.mockReset().mockImplementation((_view: string, identity: string) => Promise.resolve({
      container_id: identity,
      name: identity.includes('8bbf') ? 'redeven-api' : 'postgres-development',
      image: { reference: identity.includes('8bbf') ? 'ghcr.io/floegence/redeven-api:edge' : 'postgres:17-alpine' },
      state: 'running', health: 'healthy', group_name: 'redeven-dev', created_at_unix_ms: 1_725_000_000_000,
      runtime: { network_mode: 'redeven-dev', restart_policy: 'unless-stopped', user: '1000:1000', privileged: false, read_only_root: true },
      ports: [{ protocol: 'tcp', host_ip: '127.0.0.1', host_port: 4318, port: 4318 }],
    }));
    browserHarness.imageBuildHistory.mockReset().mockResolvedValue([]);
    browserHarness.preflight.mockReset().mockResolvedValue({
      method: 'images.prune', request_hash: 'request', plan_hash: 'plan',
      plan: {
        method: 'images.prune',
        target: {
          resource_count: 1,
          reclaimable_bytes: 1024,
          resource_identities: ['sha256:unused'],
          resources: [{ identity: 'sha256:unused', name: 'example/app:latest', references: ['example/app:latest'], size_bytes: 1024 }],
        },
        plan_digest: 'plan', risk_level: 'high', risk_flags: [], requires_admin: true,
      },
      management: { managed: false },
    });
  });

  afterEach(async () => {
    dispose?.(); disposeSession?.(); disposeSession=undefined; browserHarness.session=undefined;
    dispose = undefined;
    document.body.replaceChildren();
    document.documentElement.classList.remove('dark');
    await page.viewport(1280, 720);
  });

  it('keeps engine execution observable after the container page is replaced', async () => {
    createRoot(cleanup => {disposeSession=cleanup; browserHarness.session=createContainerOperationSession({env_id:()=> 'env-26'});});
    const operation={operation_id:'background-restart',request_id:'background-request',method:'container.services.restart',engine:'docker',resource_kind:'container_service',resource_identity:'container_service_docker',state:'running',created_at_unix_ms:1,updated_at_unix_ms:1};
    browserHarness.listOperations.mockResolvedValue([operation]); browserHarness.getOperation.mockResolvedValue(operation);
    let mounted=mount(); dispose=mounted.dispose;
    await page.getByRole('button',{name:'Container engine services',exact:true}).click();
    await expect.poll(()=>mounted.host.querySelector('.container-service-operation')?.textContent).toContain('Restarting');
    dispose(); mounted.host.remove();
    expect(browserHarness.session!.operations()[0].state).toBe('running');
    mounted=mount(); dispose=mounted.dispose;
    await page.getByRole('button',{name:'Container engine services',exact:true}).click();
    await expect.poll(()=>mounted.host.querySelector('.container-service-operation')?.textContent).toContain('Restarting');
    dispose(); mounted.host.remove();
    const complete={...operation,state:'succeeded',updated_at_unix_ms:2};
    browserHarness.listOperations.mockResolvedValue([complete]); browserHarness.getOperation.mockResolvedValue(complete);
    await expect.poll(()=>browserHarness.session!.operations()[0].state,{timeout:5000}).toBe('succeeded');
    expect(browserHarness.session!.revision()).toBe(1);
  });

  it('uses the actual container row through right-click, preview and submission', async () => {
    await page.viewport(1440, 900);
    const registry = createFlowerContextSources();
    const submitted = vi.fn(async () => {});
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0'; document.body.append(host);
    const [intent, setIntent] = createSignal<FlowerTurnLauncherIntent | null>(null);
    const unmount = render(() => <ThemeProvider><I18nProvider><LayoutProvider>
      <GlobalFlowerContextMenu label="Ask Flower" onError={error => { throw error; }}
        editingLabels={{ undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select all', openLink: 'Open link', copyLink: 'Copy link' }}
        prepare={request => {
          const source = registry.captureTarget(request.target, request.selection)!;
          const snapshot = flowerPageContextSnapshot({ environmentID: 'env-26', environmentName: 'udesk26', pageID: source.value.pageID,
            pageName: source.value.pageName, state: source.value.state, capturedAtMs: Date.now() });
          return () => setIntent({ id: 'row', source_surface: 'flower_composer', context_items: [{ kind: 'text_snapshot', title: snapshot.title, content: snapshot.content }] });
        }}>
        <FlowerContextSources.Provider value={registry}><FlowerContextSource id="containers" pageID="containers" pageName="Containers" mode="activity">
          <EnvContainersPage />
        </FlowerContextSource></FlowerContextSources.Provider>
        <SharedLauncher open={!!intent()} intent={intent()} onClose={() => setIntent(null)} onSubmit={submitted} />
      </GlobalFlowerContextMenu>
    </LayoutProvider></I18nProvider></ThemeProvider>, host);
    dispose = () => { unmount(); registry.dispose(); };
    await expect.poll(() => host.querySelectorAll('[data-container-resource-row]').length).toBeGreaterThan(1);
    const row = [...host.querySelectorAll<HTMLElement>('[data-container-resource-row]')].find(row => row.textContent?.includes('postgres-development'))!;
    await userEvent.click(row.querySelector('.container-resource-name')!, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Ask Flower', exact: true }).click();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-floe-prompt-card] .flower-composer-context-source')!);
    await expect.poll(() => document.querySelector('[data-flower-context-preview-text]')?.textContent).toContain('postgres-development');
    const preview = document.querySelector('[data-flower-context-preview-text]')!.textContent!;
    expect(preview).toContain('engine: docker'); expect(preview).toContain('endpoint_id: desktop-linux');
    expect(preview).not.toContain('redeven-api'); expect(preview).not.toContain('filter:');
    await page.screenshot({ path: '__screenshots__/ask-container-row-context.png' });
    document.querySelector<HTMLButtonElement>('.flower-context-preview-window [data-floe-floating-window-control="close"]')!.click();
    await expect.poll(() => document.querySelector('[data-flower-context-preview-text]')).toBeNull();
    await userEvent.fill(document.querySelector<HTMLTextAreaElement>('[data-floe-prompt-card] textarea')!, 'Inspect this container');
    await userEvent.click(document.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!);
    await expect.poll(() => submitted.mock.calls.length).toBe(1);
    expect((submitted.mock.calls[0] as unknown as [import('../../../../../flower_ui/src/FlowerTurnLauncherWindow').FlowerTurnLauncherSubmitInput])[0].intent.context_items[0]).toEqual({ kind: 'text_snapshot', title: 'postgres-development', content: preview });
  });

  it.each([390, 1440])('keeps service operation feedback readable without horizontal overflow at %spx', async (width) => {
    await page.viewport(width, 900);
    browserHarness.listOperations.mockResolvedValue([{
      operation_id: 'service-failed', method: 'container.services.start', engine: 'docker',
      resource_kind: 'container_service', resource_identity: 'container_service_' + 'a'.repeat(64),
      state: 'failed', error_code: 'engine_timeout', error_message: 'Internal English timeout diagnostic',
      created_at_unix_ms: 1, updated_at_unix_ms: 11_001, finished_at_unix_ms: 11_001,
    }]);
    const mounted = mount('activity', 'dark'); dispose = mounted.dispose;
    await expect.poll(() => mounted.host.textContent).toContain('postgres-development');
    await page.getByRole('button', { name: 'Operations', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect.element(dialog).toBeVisible();
    const workspace = document.querySelector<HTMLElement>('[data-container-operations]')!;
    for (const animation of document.getAnimations()) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    }
    await settle();
    const drawerBody = workspace.closest<HTMLElement>('[data-floe-dialog-body]')!;
    expect(drawerBody.scrollWidth).toBeLessThanOrEqual(drawerBody.clientWidth + 1);
    expect(workspace.textContent).not.toContain('container_service_');
    expect(workspace.textContent).not.toContain('engine_timeout');
    expect(workspace.textContent).not.toContain('Internal English');
    expect(workspace.querySelector('.container-operation-error')?.textContent).toContain('Refresh its status');
    for (const element of [workspace, ...workspace.querySelectorAll<HTMLElement>('.container-operation-detail, .container-operation-card')]) {
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
    }
    if (width === 390) expect(workspace.querySelector<HTMLElement>('.container-operation-detail')!.getBoundingClientRect().width).toBeGreaterThan(300);
    const status = workspace.querySelector<HTMLElement>('.container-operation-detail > header > :last-child')!;
    expect(status.getBoundingClientRect().width).toBeGreaterThan(35);
    await page.screenshot({ path: '__screenshots__/container-service-feedback-' + width + '.png' });
  });

  it.each([[390, 'en-US'], [1440, 'en-US'], [390, 'zh-CN'], [390, 'zh-TW']] as const)('keeps service recovery readable at %spx in %s', async (width, locale) => {
    await page.viewport(width, 900);
    window.localStorage.setItem('redeven_ui_language_preference', locale);
    const api = await import('../services/containerResourcesApi');
    vi.mocked(api.listContainerServices).mockResolvedValueOnce([{
      service_id: 'desktop', engine: 'docker', name: 'Docker Desktop', implementation: 'docker_desktop', state: 'stopped',
      capabilities: { start: true, stop: true, restart: true }, configuration: { mode: 'local', sources: ['engine', 'docker_cli'] },
    }]);
    browserHarness.listOperations.mockResolvedValue([{
      operation_id: 'desktop-start', method: 'container.services.start', engine: 'docker', resource_kind: 'container_service', resource_identity: 'desktop',
      state: 'failed', error_code: 'engine_timeout', error_message: 'internal startup failure', created_at_unix_ms: Date.now() - 120000, updated_at_unix_ms: Date.now(), finished_at_unix_ms: Date.now(),
    }]);
    const mounted = mount('activity', 'dark'); dispose = mounted.dispose;
    await expect.poll(() => mounted.host.textContent).toContain('postgres-development');
    const serviceToggle = mounted.host.querySelector<HTMLButtonElement>('[aria-label="Container engine services"], [aria-label="容器引擎服务"], [aria-label="容器引擎服務"]')!;
    serviceToggle.click();
    await expect.poll(() => mounted.host.querySelector('.container-service-operation')?.textContent).toContain('Docker Desktop');
    const recovery = mounted.host.querySelector('.container-service-operation')?.textContent ?? '';
    expect(recovery).toContain(locale === 'zh-CN' ? '请在此电脑上打开' : locale === 'zh-TW' ? '請在這部電腦上開啟' : 'Open Docker Desktop');
    expect(document.querySelector('[data-container-operations]')).toBeNull();
    expect(mounted.host.querySelector('[role="progressbar"]')).toBeNull();
    await expect.element(page.getByRole('button', { name: locale === 'zh-CN' ? '检查状态' : locale === 'zh-TW' ? '檢查狀態' : 'Check status', exact: true })).toBeVisible();
    await expect.element(page.getByRole('button', { name: locale === 'zh-CN' ? '操作记录' : locale === 'zh-TW' ? '操作記錄' : 'Operation history', exact: true })).toBeVisible();
    for (const animation of document.getAnimations()) if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    await settle();
    for (const element of mounted.host.querySelectorAll<HTMLElement>('.container-service-card, .container-service-operation')) {
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
    }
    await page.screenshot({ path: '__screenshots__/container-lifecycle-card-' + width + '-' + locale + '.png' });
  });

  it.each([[390, 'en-US'], [1440, 'zh-CN'], [390, 'zh-CN'], [390, 'zh-TW']] as const)('clears stale startup failure after authoritative recovery at %spx in %s', async (width, locale) => {
    await page.viewport(width, 900);
    window.localStorage.setItem('redeven_ui_language_preference', locale);
    const api = await import('../services/containerResourcesApi');
    const service = {
      service_id: 'desktop', engine: 'docker' as const, name: 'Docker Desktop', implementation: 'docker_desktop' as const, state: 'stopped' as const,
      capabilities: { start: true, stop: true, restart: true }, configuration: { mode: 'local' as const, sources: ['engine' as const] },
    };
    vi.mocked(api.listContainerServices).mockResolvedValueOnce([service]);
    browserHarness.listOperations.mockResolvedValue([{
      operation_id: 'previous-start', method: 'container.services.start', engine: 'docker', resource_kind: 'container_service', resource_identity: 'desktop',
      state: 'failed', error_code: 'engine_timeout', error_message: 'internal startup failure',
      created_at_unix_ms: Date.now() - 120000, updated_at_unix_ms: Date.now(), finished_at_unix_ms: Date.now(),
    }]);
    const copy = locale === 'zh-CN'
      ? { services: '容器引擎服务', check: '检查状态', history: '操作记录', stop: '停止', running: '运行中', current: '服务当前状态' }
      : locale === 'zh-TW'
        ? { services: '容器引擎服務', check: '檢查狀態', history: '操作記錄', stop: '停止', running: '執行中', current: '服務目前狀態' }
        : { services: 'Container engine services', check: 'Check status', history: 'Operation history', stop: 'Stop', running: 'Running', current: 'Current service status' };
    const mounted = mount('activity', 'dark'); dispose = mounted.dispose;
    await page.getByRole('button', { name: copy.services, exact: true }).click();
    await expect.element(page.getByRole('button', { name: copy.check, exact: true })).toBeVisible();
    const card = mounted.host.querySelector<HTMLElement>('.container-service-card')!;
    expect(card.querySelector('.container-service-operation')?.getAttribute('data-state')).toBe('failed');
    vi.mocked(api.listContainerServices).mockResolvedValueOnce([{ ...service, state: 'running' }]);
    await page.getByRole('button', { name: copy.check, exact: true }).click();
    await expect.poll(() => card.getAttribute('data-state')).toBe('running');
    expect(card.querySelector('.container-service-card__header')?.textContent).toContain(copy.running);
    expect(card.querySelector('.container-service-operation')).toBeNull();
    expect(card.querySelector('[role="alert"]')).toBeNull();
    expect(document.querySelector('[data-container-operations]')).toBeNull();
    await expect.element(page.getByRole('button', { name: copy.stop, exact: true })).toBeEnabled();
    await expect.element(page.getByRole('button', { name: copy.history, exact: true })).toBeVisible();
    for (const animation of document.getAnimations()) if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    await settle();
    for (const element of [card, ...card.querySelectorAll<HTMLElement>('.container-service-card__actions, button')]) {
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
    }
    await page.screenshot({ path: '__screenshots__/container-service-recovered-' + width + '-' + locale + '.png' });
    await page.getByRole('button', { name: copy.history, exact: true }).click();
    const detail = document.querySelector<HTMLElement>('.container-operation-detail')!;
    expect(detail.getAttribute('data-state')).toBe('failed');
    expect(detail.querySelector('.container-operation-facts')?.textContent).toContain(copy.current);
    expect(detail.querySelector('.container-operation-facts')?.textContent).toContain(copy.running);
    expect(detail.querySelector('.container-operation-error p')?.textContent?.trim().length).toBeGreaterThan(10);
    expect(detail.textContent).not.toContain('internal startup failure');
    expect(detail.textContent).not.toContain('engine_timeout');
  });

  it.each([
    [1440, 'zh-CN', 'dark'], [1440, 'en-US', 'light'],
    [390, 'zh-CN', 'dark'], [390, 'zh-TW', 'light'],
  ] as const)('presents active engine work and selectable history at %spx in %s %s', async (width, locale, appearance) => {
    await page.viewport(width, 900);
    window.localStorage.setItem('redeven_ui_language_preference', locale);
    const api = await import('../services/containerResourcesApi');
    vi.mocked(api.listContainerServices).mockResolvedValueOnce([{
      service_id: 'desktop', engine: 'docker', name: 'Docker Desktop', implementation: 'docker_desktop', state: 'running', version: '29.0.1',
      capabilities: { start: true, stop: true, restart: true }, configuration: { mode: 'local', sources: ['engine', 'docker_cli'] },
    }, {
      service_id: 'remote', engine: 'podman', name: 'Remote Podman', implementation: 'remote', state: 'unreachable', remote: true, guidance_code: 'remote_host',
      capabilities: { start: false, stop: false, restart: false }, configuration: { mode: 'unavailable' },
    }]);
    const now = Date.now();
    const active = {
      operation_id: 'current-restart', method: 'container.services.restart', engine: 'docker',
      resource_kind: 'container_service', resource_identity: 'desktop', state: 'running',
      created_at_unix_ms: now - 46000, started_at_unix_ms: now - 45000, updated_at_unix_ms: now,
    };
    const history = [active, ...[1, 2].map(index => ({ ...active, operation_id: `failed-${index}`, method: 'container.services.start',
      state: 'failed', error_code: 'engine_timeout', error_message: 'private diagnostic',
      created_at_unix_ms: now - index * 300000 - 120000, started_at_unix_ms: now - index * 300000 - 120000,
      updated_at_unix_ms: now - index * 300000, finished_at_unix_ms: now - index * 300000,
    }))];
    browserHarness.listOperations.mockResolvedValue(history);
    browserHarness.getOperation.mockImplementation(async id => ({...history.find(item => item.operation_id === id)!, updated_at_unix_ms: Date.now()}));
    vi.mocked(api.listContainerOperationEvents).mockImplementation(async operationID => [
      { sequence: 1, operation_id: operationID, type: 'state', state: 'queued', created_at_unix_ms: now - 46000 },
      { sequence: 2, operation_id: operationID, type: 'state', state: 'running', created_at_unix_ms: now - 45000 },
      ...(operationID === active.operation_id ? [] : [{ sequence: 3, operation_id: operationID, type: 'state', state: 'failed' as const, created_at_unix_ms: now - 300000 }]),
    ]);
    const copy = locale === 'zh-CN'
      ? { services: '容器引擎服务', history: '操作记录', active: '正在重启', cancel: '取消' }
      : locale === 'zh-TW'
        ? { services: '容器引擎服務', history: '操作記錄', active: '正在重新啟動', cancel: '取消' }
        : { services: 'Container engine services', history: 'Operation history', active: 'Restarting', cancel: 'Cancel' };
    const mounted = mount('activity', appearance); dispose = mounted.dispose;
    await page.getByRole('button', { name: copy.services, exact: true }).click();
    await expect.poll(() => mounted.host.querySelector('.container-service-operation')?.textContent).toContain(copy.active);
    const card = mounted.host.querySelector<HTMLElement>('.container-service-card')!;
    expect(card.querySelector('.container-service-card__header')?.textContent).not.toContain(copy.active);
    expect(card.querySelector<HTMLElement>('.container-service-card__actions')?.hidden).toBe(true);
    await expect.poll(() => [...mounted.host.querySelectorAll<HTMLImageElement>('.container-service-card img')].every(img => img.complete && img.naturalWidth > 0)).toBe(true);
    for (const element of [card, ...card.querySelectorAll<HTMLElement>('.container-service-operation')]) {
      expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
    }
    for (const animation of document.getAnimations()) if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    await settle();
    await page.screenshot({ path: `__screenshots__/container-engine-active-${width}-${locale}-${appearance}.png` });
    await page.getByRole('button', { name: copy.history, exact: true }).click();
    await expect.element(page.getByRole('dialog', { name: copy.history, exact: true })).toBeVisible();
    await expect.poll(() => document.querySelectorAll('.container-operation-step').length).toBe(2);
    for (const animation of document.getAnimations()) if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    await settle();
    const workspace = document.querySelector<HTMLElement>('[data-container-operations]')!;
    const nav = workspace.querySelector<HTMLElement>('nav')!;
    const detail = workspace.querySelector<HTMLElement>('.container-operation-detail')!;
    expect(workspace.getBoundingClientRect().height).toBeGreaterThan(600);
    expect(detail.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight + 1);
    expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth + 1);
    expect(workspace.querySelector('[role="progressbar"]')).toBeNull();
    expect(workspace.querySelector('.container-operation-step[data-current="true"] .animate-spin')).not.toBeNull();
    if (width === 390) {
      expect(nav.scrollWidth).toBeGreaterThan(nav.clientWidth);
      expect(detail.getBoundingClientRect().top).toBeGreaterThanOrEqual(nav.getBoundingClientRect().bottom);
      expect(detail.querySelector('button')!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: `__screenshots__/container-engine-history-${width}-${locale}-${appearance}.png` });
    const rows = [...nav.querySelectorAll<HTMLButtonElement>('button')];
    if (width === 1440 && locale === 'zh-CN') {
      rows[0].focus();
      const previousCalls = browserHarness.getOperation.mock.calls.length;
      browserHarness.listOperations.mockImplementation(async () => history.map(item => ({ ...item, updated_at_unix_ms: Date.now() })));
      await expect.poll(() => browserHarness.getOperation.mock.calls.length, { timeout: 5000 }).toBeGreaterThan(previousCalls);
      await settle();
      expect(nav.querySelector('button')).toBe(rows[0]);
      expect(document.activeElement).toBe(rows[0]);
      expect(workspace.querySelector('.container-operation-detail')).toBe(detail);
    }
    rows[1].focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => rows[1].getAttribute('aria-pressed')).toBe('true');
    await expect.poll(() => workspace.querySelector('.container-operation-detail')?.getAttribute('data-state')).toBe('failed');
    expect(workspace.querySelector('.container-operation-live')).toBeNull();
    expect(workspace.textContent).not.toContain('private diagnostic');
    expect(workspace.querySelectorAll('.container-operation-step[data-current="true"]')).toHaveLength(0);
    rows[0].focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => rows[0].getAttribute('aria-pressed')).toBe('true');
    const canceling = {...active, state:'canceling', updated_at_unix_ms:Date.now()};
    browserHarness.listOperations.mockResolvedValue([canceling, ...history.slice(1)]);
    browserHarness.getOperation.mockResolvedValue(canceling);
    vi.mocked(api.cancelContainerOperation).mockResolvedValue({ ...active, engine: 'docker', state: 'canceling', request_id: 'request', request_hash: 'request', plan_hash: 'plan', cancel_requested: true });
    await page.getByRole('dialog').getByRole('button', { name: copy.cancel, exact: true }).click();
    expect(api.cancelContainerOperation).toHaveBeenCalledWith(active.operation_id);
    await expect.element(page.getByRole('dialog').getByRole('button', { name: copy.cancel, exact: true })).toBeDisabled();
    if (width === 1440 && locale === 'zh-CN') {
      browserHarness.listOperations.mockResolvedValue([history[1]]);
      await new Promise(resolve => setTimeout(resolve, 1200));
      expect(nav.querySelectorAll('button').length).toBe(3);
      expect(workspace.querySelector('.container-operation-detail')?.getAttribute('data-state')).not.toBe('failed');
    }
  });

  it('keeps active lifecycle controls stable across polling and revalidates success', async () => {
    const api = await import('../services/containerResourcesApi');
    const stopped = {
      service_id: 'desktop', engine: 'docker' as const, name: 'Docker Desktop', implementation: 'docker_desktop' as const, state: 'stopped' as const,
      capabilities: { start: true, stop: true, restart: true }, configuration: { mode: 'local' as const, sources: ['engine' as const] },
    };
    vi.mocked(api.listContainerServices).mockResolvedValueOnce([stopped]);
    const operation = {
      operation_id: 'desktop-start', method: 'container.services.start', engine: 'docker', resource_kind: 'container_service', resource_identity: 'desktop',
      state: 'running', created_at_unix_ms: Date.now(), updated_at_unix_ms: Date.now(),
    };
    browserHarness.listOperations.mockResolvedValue([operation]);
    browserHarness.getOperation.mockImplementation(async () => ({...operation, updated_at_unix_ms: Date.now()}));
    const mounted = mount('activity', 'dark'); dispose = mounted.dispose;
    await expect.poll(() => mounted.host.textContent).toContain('postgres-development');
    await page.getByRole('button', { name: 'Container engine services', exact: true }).click();
    await expect.poll(() => mounted.host.querySelector('.container-service-operation')?.textContent).toContain('Starting');
    expect(mounted.host.querySelector<HTMLElement>('.container-service-card__actions')?.hidden).toBe(true);
    await expect.element(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    const cancel = mounted.host.querySelector('.container-service-operation button');
    const previousCalls = browserHarness.getOperation.mock.calls.length;
    browserHarness.listOperations.mockImplementation(async () => [{ ...operation, updated_at_unix_ms: Date.now() }]);
    await expect.poll(() => browserHarness.getOperation.mock.calls.length, { timeout: 5000 }).toBeGreaterThan(previousCalls);
    expect(mounted.host.querySelector('.container-service-operation button')).toBe(cancel);
    vi.mocked(api.listContainerServices).mockResolvedValueOnce([{ ...stopped, state: 'running' }]);
    browserHarness.listOperations.mockResolvedValue([{ ...operation, state: 'succeeded', updated_at_unix_ms:Date.now() }]);
    browserHarness.getOperation.mockResolvedValue({...operation, state: 'succeeded', updated_at_unix_ms:Date.now()});
    await expect.poll(() => mounted.host.querySelector('.container-service-card')?.getAttribute('data-state'), { timeout: 3500 }).toBe('running');
    await expect.element(page.getByRole('button', { name: 'Stop', exact: true })).toBeEnabled();
    expect(document.querySelector('[data-container-operations]')).toBeNull();
  });

  it.each([
    [390, 'en-US', 'stop'], [1440, 'en-US', 'stop'],
    [390, 'en-US', 'restart'], [1440, 'en-US', 'restart'],
    [390, 'zh-CN', 'stop'], [1440, 'zh-CN', 'restart'],
    [390, 'zh-TW', 'restart'],
  ] as const)('confirms service impact once at %spx in %s for %s', async (width, locale, action) => {
    await page.viewport(width, 900);
    window.localStorage.setItem('redeven_ui_language_preference', locale);
    const api = await import('../services/containerResourcesApi');
    const catalog = locale === 'en-US' ? (await import('../i18n/locales/en-US')).enUS : (await import(`../i18n/locales/catalogs/${locale}.json`)).default;
    const actionLabel = catalog.containers.actions[action];
    const preflight = {
      method: `container.services.${action}`, engine: 'docker' as const, resource_kind: 'container_service' as const,
      request_hash: 'sha256:' + 'a'.repeat(64), plan_hash: 'sha256:' + 'b'.repeat(64),
      plan: { method: `container.services.${action}`, target: { name: 'Docker Engine', running_container_count: 3, affected_web_service_count: 1, affected_web_services: ['Customer Portal'] },
        risk_level: 'high' as const, requires_admin: true, summary: ['Internal lifecycle description'],
        risk_flags: [{ id: 'container_service_interruption', title: 'Raw risk title', detail: 'Raw risk detail' }] },
    };
    browserHarness.preflight.mockResolvedValue(preflight);
    vi.mocked(api.createContainerOperation).mockClear().mockImplementation(async (_preflight, _request, requestID) => ({ operation_id: 'reviewed-service', request_id: requestID!, request_hash: preflight.request_hash, plan_hash: preflight.plan_hash, cancel_requested: false, method: preflight.method, engine: 'docker', resource_kind: 'container_service', resource_identity: 'container_service_docker', state: 'queued', created_at_unix_ms: Date.now(), updated_at_unix_ms: Date.now() }));
    vi.mocked(api.subscribeContainerOperation).mockResolvedValue(undefined);
    const mounted = mount('activity', 'dark'); dispose = mounted.dispose;
    await expect.poll(() => mounted.host.textContent).toContain('postgres-development');
    await page.getByRole('button', { name: catalog.containers.services.title, exact: true }).click();
    await expect.poll(() => mounted.host.querySelector('.container-service-card')?.textContent).toContain('Docker Engine');
    await page.getByRole('button', { name: actionLabel, exact: true }).click();
    await expect.poll(() => document.querySelector('.container-operation-review')).not.toBeNull();
    const review = document.querySelector<HTMLElement>('.container-operation-review')!;
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(review.closest('[role="dialog"]')?.querySelector('input')).toBeNull();
    expect(api.createContainerOperation).not.toHaveBeenCalled();
    for (const animation of document.getAnimations()) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    }
    await settle();
    const reviewBody = review.closest<HTMLElement>('[data-floe-dialog-body]')!;
    expect(reviewBody.scrollWidth).toBeLessThanOrEqual(reviewBody.clientWidth + 1);
    expect(review.textContent).toContain('Docker Engine');
    expect(review.textContent).toContain(catalog.containers.review.risk.high);
    expect(review.textContent).toContain('Customer Portal');
    expect(review.textContent).toContain(catalog.containers.services.interruptionMessage);
    expect(review.textContent).not.toContain('sha256:');
    expect(review.textContent).not.toContain('Raw risk');
    expect(review.textContent).not.toContain('Internal lifecycle');
    expect(review.scrollWidth).toBeLessThanOrEqual(review.clientWidth + 1);
    await page.screenshot({ path: '__screenshots__/container-service-confirm-' + width + '-' + locale + '-' + action + '.png' });
    await page.getByRole('dialog').getByRole('button', { name: actionLabel, exact: true }).click();
    await expect.poll(() => vi.mocked(api.createContainerOperation).mock.calls.length).toBe(1);
    expect(api.createContainerOperation).toHaveBeenCalledWith(preflight, { engine: 'docker', service_id: 'container_service_docker', confirmation_name: 'Docker Engine' }, expect.any(String));
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-container-operations]')).toBeNull();
  });

  it.each(['activity', 'workbench'] as const)('replaces loading with stopped runtime feedback and retries in %s', async (variant) => {
    const detection = deferred<readonly unknown[]>();
    browserHarness.listRuntimes.mockReturnValueOnce(detection.promise);
    const mounted = mount(variant);
    dispose = mounted.dispose;
    await settle();
    expect(mounted.host.querySelector('[data-container-list-loading]')).not.toBeNull();

    detection.resolve([{ engine: 'docker', state: 'stopped' }, { engine: 'podman', state: 'not_installed' }]);
    await settle();
    const unavailable = mounted.host.querySelector<HTMLElement>('[data-container-engine-state="unavailable"]')!;
    expect(unavailable.textContent).toContain('Docker');
    expect(unavailable.textContent).toContain('Not running');
    expect(mounted.host.querySelector('[data-container-list-loading]')).toBeNull();
    expect(browserHarness.listResources).not.toHaveBeenCalled();
    const retry = page.elementLocator(unavailable).getByRole('button', { name: 'Check again', exact: true });
    await expect.element(retry).toBeEnabled();
    await retry.click();
    await settle();

    expect(browserHarness.listRuntimes).toHaveBeenCalledTimes(2);
    expect(mounted.host.querySelector('[data-container-engine-state]')).toBeNull();
    expect(mounted.host.querySelector('[data-container-list-loading]')).toBeNull();
    expect(mounted.host.querySelector('[data-container-resource-table]')).not.toBeNull();
  });

  it('keeps detail DOM, log focus and observations stable during inventory refresh', async () => {
    await page.viewport(1280, 800);
    const api = await import('../services/containerResourcesApi');
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    await page.getByText('postgres-development', { exact: true }).first().click();
    await settle();
    await page.getByRole('tab', { name: 'Logs', exact: true }).click();
    await settle();
    const root = mounted.host;
    const article = root.querySelector('[data-container-detail-page]');
    const input = root.querySelector<HTMLInputElement>('.container-tool-toolbar input')!;
    await page.elementLocator(input).fill('connection');
    const subscriptions = vi.mocked(api.subscribeContainerLogs).mock.calls.length;
    const detailReads = browserHarness.resourceDetails.mock.calls.length;
    const nextInventory = deferred<unknown[]>();
    browserHarness.listResources.mockReturnValueOnce(nextInventory.promise);
    root.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!.click();
    await settle();
    expect(root.querySelector('[data-container-detail-page]')).toBe(article);
    expect(root.querySelector('.container-tool-toolbar input')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(browserHarness.resourceDetails.mock.calls.length).toBe(detailReads);
    nextInventory.resolve([{ container_id: 'e2c83fcda4850de717be32128754ce4764efb434', name: 'postgres-development', state: 'running', image: { reference: 'postgres:17-alpine' } }]);
    await settle();
    expect(root.querySelector('[data-container-detail-page]')).toBe(article);
    expect(root.querySelector('.container-tool-toolbar input')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('connection');
    expect(vi.mocked(api.subscribeContainerLogs).mock.calls.length).toBe(subscriptions);
    expect(browserHarness.resourceDetails.mock.calls.length).toBe(detailReads + 1);
  });

  it('retains confirmed overview while a detail refresh is pending', async () => {
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    await page.getByText('postgres-development', { exact: true }).first().click();
    await settle();
    const detail = deferred<unknown>();
    browserHarness.resourceDetails.mockReturnValue(detail.promise);
    mounted.host.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!.click();
    await settle();
    expect(mounted.host.querySelector('[data-container-detail-loading]')).toBeNull();
    expect(mounted.host.querySelector('[data-container-detail-grid]')?.textContent).toContain('Network mode');
    detail.resolve({ runtime: { network_mode: 'updated-network' } });
    await settle();
    expect(mounted.host.querySelector('[data-container-detail-grid]')?.textContent).toContain('updated-network');
  });

  it('lets nested actions own keyboard activation and restores focus after details', async () => {
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    const row = Array.from(mounted.host.querySelectorAll<HTMLElement>('[data-container-resource-row]')).find(row => row.textContent?.includes('postgres-development'))!;
    const stop = row.querySelector<HTMLButtonElement>('[aria-label="Stop"]')!;
    stop.focus();
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    stop.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(mounted.host.querySelector('[data-container-detail-page]')).toBeNull();
    row.focus();
    await userEvent.keyboard('{Enter}');
    await settle();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await settle();
    expect(document.activeElement?.textContent).toContain('postgres-development');
    expect(document.activeElement?.hasAttribute('data-container-resource-row')).toBe(true);
  });

  it('keeps stats streams and chart nodes alive across refresh', async () => {
    await page.viewport(1280, 800);
    const api = await import('../services/containerResourcesApi');
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    await page.getByRole('button', { name: 'Show charts', exact: true }).click();
    const collectionSubscriptions = vi.mocked(api.subscribeContainerStatsCollection).mock.calls.length;
    await page.getByText('postgres-development', { exact: true }).first().click();
    await settle();
    await page.getByRole('tab', { name: 'Stats', exact: true }).click();
    await settle();
    const chart = mounted.host.querySelector('[data-container-stats-dashboard]');
    const subscriptions = vi.mocked(api.subscribeContainerStats).mock.calls.length;
    mounted.host.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!.click();
    await settle();
    expect(mounted.host.querySelector('[data-container-stats-dashboard]')).toBe(chart);
    expect(vi.mocked(api.subscribeContainerStats).mock.calls.length).toBe(subscriptions);
    expect(vi.mocked(api.subscribeContainerStatsCollection).mock.calls.length).toBe(collectionSubscriptions);
  });

  it('recovers from empty filters and keeps search focus after clearing', async () => {
    await page.viewport(1280, 800);
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    const input = mounted.host.querySelector<HTMLInputElement>('.container-search-control input')!;
    await page.elementLocator(input).fill('no-such-container');
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(mounted.host.querySelectorAll('[data-container-resource-row]')).toHaveLength(4);
    await page.elementLocator(input).fill('postgres');
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('');
  });

  it.each([
    { width: 1440, appearance: 'light', locale: 'zh-CN' },
    { width: 1440, appearance: 'dark', locale: 'en-US' },
    { width: 1024, appearance: 'light', locale: 'de-DE' },
    { width: 768, appearance: 'light', locale: 'en-US' },
    { width: 393, appearance: 'light', locale: 'zh-TW' },
    { width: 320, appearance: 'dark', locale: 'en-US' },
  ] as const)('keeps polished inventory controls readable at $width px in $locale $appearance', async ({ width, appearance, locale }) => {
    await page.viewport(width, 900);
    window.localStorage.setItem('redeven_ui_language_preference', locale);
    browserHarness.listResources.mockResolvedValue([
      { container_id: 'managed-1', name: 'redeven-mws-h5w7acj7iyyytnaju42tupwsa53liy', state: 'running', image: { reference: 'lscr.io/linuxserver/webtop:debian-xfce-e67d68c1' }, ports: [{ host_ip: '127.0.0.1', host_port: 58691, port: 3000, protocol: 'tcp' }], management: { managed: true, owner: { name: 'Webtop', service_id: 'webtop', kind: 'web_service' } } },
      { container_id: 'postgres', name: 'postgres-development', state: 'running', image: { reference: 'postgres:17-alpine' }, ports: [{ host_ip: '127.0.0.1', host_port: 5432, port: 5432, protocol: 'tcp' }] },
      { container_id: 'worker', name: 'background-worker', state: 'exited', image: { reference: 'ghcr.io/example/worker:latest' } },
    ]);
    const mounted = mount('activity', appearance);
    dispose = mounted.dispose;
    await settle();
    await document.fonts.ready;
    await expect.poll(() => mounted.host.querySelectorAll('[data-container-resource-row]').length).toBe(2);
    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    const toolbar = root.querySelector<HTMLElement>('.container-resource-toolbar')!;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth + 1);
    const bounds = toolbar.getBoundingClientRect();
    const controls = [...toolbar.querySelectorAll<HTMLElement>('input, button')].filter(element => element.getClientRects().length);
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left - 1);
      expect(rect.right).toBeLessThanOrEqual(bounds.right + 1);
      if (width <= 768) expect(rect.height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: `__screenshots__/container-console-${width}-${appearance}-${locale}.png` });
  });

  it('keeps a 300-resource inventory responsive to search and preserves the matching row', async () => {
    await page.viewport(1440, 900);
    browserHarness.listResources.mockResolvedValue(Array.from({ length: 300 }, (_, index) => ({
      container_id: `resource-${index}`, name: `service-${String(index).padStart(3, '0')}`, state: 'running', image: { reference: 'example/service:latest' },
    })));
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    const row = [...mounted.host.querySelectorAll<HTMLElement>('[data-container-resource-row]')].find(row => row.textContent?.includes('service-299'));
    const input = mounted.host.querySelector<HTMLInputElement>('.container-search-control input')!;
    input.focus();
    const start = performance.now();
    input.value = 'service-299';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await settle();
    expect(performance.now() - start).toBeLessThan(250);
    expect(mounted.host.querySelectorAll('[data-container-resource-row]')).toHaveLength(1);
    expect(mounted.host.querySelector('[data-container-resource-row]')).toBe(row);
    expect(document.activeElement).toBe(input);
  });

  it('keeps the compact container header at the page top', async () => {
    const mounted = mount(); dispose = mounted.dispose;
    await settle();
    const root = mounted.host.querySelector('[data-container-page]')!;
    expect(root.querySelector('.container-command-header')!.getBoundingClientRect().top).toBe(root.getBoundingClientRect().top);
  });

  it('retains the displayed inventory and search field while its confirmed owner revalidates', async () => {
    const { createSignal } = await import('solid-js');
    const [phase, setPhase] = createSignal<'ready' | 'revalidating'>('ready');
    browserHarness.phase = phase;
    browserHarness.scope = `revalidation-${crypto.randomUUID()}`;
    const mounted = mount(); dispose = mounted.dispose; const root = mounted.host;
    await expect.poll(() => root.textContent).toContain('postgres-development');
    await expect.poll(() => root.querySelector('header .animate-spin')).toBeNull();
    const row = root.querySelector('.container-resource-table-shell tbody tr');
    const search = root.querySelector<HTMLInputElement>('.container-search-control input')!;
    search.focus();
    setPhase('revalidating');
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(root.querySelector('.container-resource-table-shell tbody tr')).toBe(row);
    expect(root.querySelector('[data-container-list-loading]')).toBeNull();
    expect(document.activeElement).toBe(search);
    setPhase('ready');
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(root.querySelector('.container-resource-table-shell tbody tr')).toBe(row);
  });

  it('retains container geometry and focused search through refresh failure and retry', async () => {
    await page.viewport(1280, 900);
    browserHarness.scope = `failure-${crypto.randomUUID()}`;
    const mounted = mount(); dispose = mounted.dispose;
    const root = mounted.host;
    await expect.poll(() => root.textContent).toContain('postgres-development');
    await expect.poll(() => root.querySelector('header .animate-spin')).toBeNull();
    const row = root.querySelector('.container-resource-table-shell tbody tr')!;
    const search = root.querySelector<HTMLInputElement>('.container-search-control input')!;
    const geometry = [row, search].map(element => element.getBoundingClientRect().toJSON());
    browserHarness.listResources.mockRejectedValueOnce(new Error('Container inventory unavailable'));
    await userEvent.click(page.getByRole('button', { name: 'Refresh', exact: true }));
    search.focus();
    const indicator = root.querySelector<HTMLButtonElement>('[data-floe-status-indicator] button')!;
    await expect.poll(() => indicator.getAttribute('aria-label')).toContain('Container inventory unavailable');
    expect(document.activeElement).toBe(search);
    expect(root.querySelector('.container-resource-table-shell tbody tr')).toBe(row);
    expect([row, search].map(element => element.getBoundingClientRect().toJSON())).toEqual(geometry);
    await userEvent.click(indicator);
    await expect.poll(() => document.querySelector('[data-floe-status-details]')?.textContent).toContain('Container inventory unavailable');
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Retry', exact: true }));
    await expect.poll(() => indicator.getAttribute('aria-hidden')).toBe('true');
    await expect.poll(() => root.querySelector('header .animate-spin')).toBeNull();
    expect(root.querySelector('.container-resource-table-shell tbody tr')).toBe(row);
    expect(root.querySelector('.container-search-control input')).toBe(search);
    expect([row, search].map(element => element.getBoundingClientRect().toJSON())).toEqual(geometry);
  });

  it('shares cached inventory across Activity and Workbench without losing row focus during refresh', async () => {
    await page.viewport(1440, 900);
    browserHarness.scope = `containers-${crypto.randomUUID()}`;
    const first = mount('activity'); dispose = first.dispose;
    await expect.poll(() => first.host.textContent).toContain('postgres-development');
    await expect.poll(() => first.host.querySelector('header .animate-spin')).toBeNull();
    first.dispose(); first.host.remove();
    const runtimes = deferred<any[]>();
    browserHarness.listRuntimes.mockReturnValue(runtimes.promise);
    const second = mount('workbench'); dispose = second.dispose;
    await expect.poll(() => second.host.textContent).toContain('postgres-development');
    const row = [...second.host.querySelectorAll<HTMLElement>('tbody tr')].find(row => row.textContent?.includes('postgres-development'))!;
    row.focus();
    expect(document.activeElement).toBe(row);
    expect(second.host.querySelector('[data-container-list-loading]')).toBeNull();
    expect(second.host.querySelector('header .animate-spin')).not.toBeNull();
    runtimes.resolve([{ endpoint_id: 'desktop-linux', engine: 'docker', state: 'ready' }]);
    await expect.poll(() => second.host.querySelector('header .animate-spin')).toBeNull();
    expect(row.isConnected).toBe(true); expect(document.activeElement).toBe(row);
  });

  it('keeps operation hover feedback inside the portaled drawer', async () => {
    await page.viewport(1440, 900);
    browserHarness.listOperations.mockResolvedValue(['golang:1.26', 'postgres:17-alpine'].map((identity, index) => ({
      operation_id: `operation-${index}`, request_id: `request-${index}`, request_hash: 'request', plan_hash: 'plan',
      method: 'images.pull', engine: 'docker', resource_kind: 'image', resource_identity: identity,
      state: index === 0 ? 'running' : 'succeeded', cancel_requested: false,
      created_at_unix_ms: 1, started_at_unix_ms: 2, updated_at_unix_ms: 3,
    })));
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    mounted.host.querySelector<HTMLButtonElement>('button[aria-label="Operations"]')!.click();
    await settle();
    const workspace = document.querySelector<HTMLElement>('[data-container-operations]')!;
    expect(workspace.closest('[data-container-page]')).toBeNull();
    const card = workspace.querySelector<HTMLElement>('.container-operation-card[aria-pressed="false"]')!;
    const idleBackground = getComputedStyle(card).backgroundColor;
    await page.elementLocator(card).hover();
    await expect.poll(() => getComputedStyle(card).backgroundColor).not.toBe(idleBackground);
    expect(getComputedStyle(card).transitionDuration).toBe('0.12s');
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce' });
    expect(getComputedStyle(card).transitionDuration).toBe('0s');
  });

  it.each([
    { width: 1440, height: 900, variant: 'activity' as const, name: 'desktop' },
    { width: 640, height: 720, variant: 'workbench' as const, name: 'workbench' },
    { width: 390, height: 844, variant: 'activity' as const, name: 'mobile' },
  ])('shows Compose detail errors and retry without false empty content on $name', async ({ width, height, variant }) => {
    await page.viewport(width, height);
    browserHarness.listResources.mockImplementation((view: string) => Promise.resolve(view === 'compose-projects'
      ? [{ project_id: 'project-1', name: 'dev_deps', status: 'running', service_count: 3, container_count: 3, running_count: 3, management: { managed: false } }]
      : []));
    browserHarness.resourceDetails.mockRejectedValueOnce(new Error('private CLI output')).mockResolvedValue({
      project: { project_id: 'project-1', name: 'dev_deps', status: 'running', service_count: 3, container_count: 3, running_count: 3,
        containers: ['keycloak-dev-gateway', 'keycloak-dev', 'keycloak-mysql-dev'].map((name, i) => ({ container_id: `full-id-${i}`, name, state: 'running' })),
      },
    });
    const mounted = mount(variant);
    dispose = mounted.dispose;
    await settle();
    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]'))
      .find((button) => button.textContent?.includes('Compose'))!.click();
    await settle();
    const resource = Array.from(root.querySelectorAll<HTMLElement>('[data-container-resource-row], .container-mobile-card'))
      .find((element) => element.getBoundingClientRect().width > 0)!;
    resource.click();
    await settle();
    const error = root.querySelector<HTMLElement>('[data-container-detail-error]')!;
    expect(error).not.toBeNull();
    expect(root.textContent).not.toContain('No referenced containers');
    expect(root.textContent).not.toContain('private CLI output');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    expect(error.scrollWidth).toBeLessThanOrEqual(error.clientWidth + 1);
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
    error.querySelector<HTMLButtonElement>('button')!.click();
    await settle();
    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-detail-tabs [role="tab"]'))
      .find((button) => button.textContent === 'Containers')!.click();
    await settle();
    expect(root.querySelectorAll('.container-reference-row')).toHaveLength(3);
    expect(root.querySelector('[data-container-detail-error]')).toBeNull();
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it.each([
    { width: 1440, height: 900, variant: 'activity' as const },
    { width: 900, height: 720, variant: 'workbench' as const },
    { width: 390, height: 844, variant: 'activity' as const },
    { width: 320, height: 720, variant: 'workbench' as const },
  ])('shows volume disk usage and readable reference status at $width in $variant', async ({ width, height, variant }) => {
    await page.viewport(width, height);
    const volumes = [
      { name: 'redeven-db-data-dev', referenced_containers: 2, references_complete: true, driver: 'local' },
      { name: '5b8cea84ca4ca979d636da025ad0cb43bbf599e4eee2ad0c8f6be43601cfef80', referenced_containers: 0, references_complete: true, driver: 'local' },
      { name: 'remote-cache', referenced_containers: 0, references_complete: false, driver: 'local' },
    ];
    browserHarness.listResources.mockImplementation((view: string) => Promise.resolve(view === 'volumes' ? volumes : []));
    browserHarness.resourceDetails.mockResolvedValue({ ...volumes[0], used_by: [{ container_id: 'stopped-container', name: 'Stopped API', state: 'exited' }] });
    browserHarness.volumeDiskUsage.mockResolvedValue({ volumes: [{ name: volumes[0].name, size_bytes: 1250000000 }, { name: volumes[1].name, size_bytes: 0 }] });
    const mounted = mount(variant);
    dispose = mounted.dispose;
    await settle();
    await page.getByRole('tab', { name: 'Volumes', exact: true }).click();
    await settle();
    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    const desktop = width >= 640;
    const surface = root.querySelector<HTMLElement>(desktop ? '.container-resource-table-shell' : '.container-mobile-list')!;
    expect(surface.textContent).toContain('In use');
    expect(surface.textContent).toContain('Unused');
    expect(surface.textContent).toContain('Unknown');
    expect(surface.textContent).toContain('1.2 GB');
    expect(surface.textContent).toContain('0 B');
    expect(surface.textContent).toContain('Unavailable');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    for (const usage of surface.querySelectorAll<HTMLElement>('.container-volume-usage')) {
      expect(usage.scrollWidth).toBeLessThanOrEqual(usage.clientWidth + 1);
      if (!desktop) expect(usage.getBoundingClientRect().right).toBeLessThanOrEqual(width);
    }
    if (!desktop) for (const row of surface.querySelectorAll<HTMLElement>('.container-mobile-card')) expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
    if (desktop) {
      const usage = Array.from(surface.querySelectorAll<HTMLButtonElement>('.container-volume-usage-link')).find((button) => button.textContent?.includes('In use'))!;
      usage.focus();
      await userEvent.keyboard('{Enter}');
      await settle();
      expect(root.querySelector('.container-reference-list')?.textContent).toContain('Stopped API');
    } else {
      const row = Array.from(surface.querySelectorAll<HTMLButtonElement>('.container-mobile-card')).find((button) => button.textContent?.includes('redeven-db-data-dev'))!;
      await userEvent.click(row);
      await settle();
      expect(root.querySelector('.container-detail-body')?.textContent).toContain('1.2 GB');
      expect(root.querySelector('.container-detail-body')?.textContent).toContain('In use');
    }
  });

  it('uses a flat sortable inventory and a dedicated detail page on desktop', async () => {
    await page.viewport(1440, 900);
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    expect(root.dataset.variant).toBe('workbench');
    expect(root.querySelector('[data-container-endpoint-bar]')).toBeNull();
    expect(root.textContent).not.toContain('Desktop Linux');
    const resourceTabs = Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]'));
    expect(resourceTabs).toHaveLength(4);
    expect(resourceTabs[0].getAttribute('aria-selected')).toBe('true');
    expect(resourceTabs.every((tab) => tab.querySelector('[data-lucide]') || tab.querySelector('svg'))).toBe(true);
    const table = root.querySelector<HTMLElement>('[data-container-resource-table]')!;
    const rows = Array.from(root.querySelectorAll<HTMLElement>('tbody tr'));
    expect(getComputedStyle(table).display).not.toBe('none');
    expect(root.querySelector('.container-distribution__track')).toBeNull();
    expect(root.querySelector('.container-inspector')).toBeNull();
    expect(root.querySelector('.container-list-heading')).toBeNull();
    expect(root.querySelectorAll('thead th')).toHaveLength(5);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.hasAttribute('data-container-resource-row'))).toBe(true);
    expect(rows[0].textContent).not.toContain('8bbf320351e557285fe1f143ee14a6d2334f24f5');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);

    const hoveredCell = rows[0].querySelector<HTMLTableCellElement>('td')!;
    const idleCellBackground = getComputedStyle(hoveredCell).backgroundColor;
    const idleCellBoxShadow = getComputedStyle(hoveredCell).boxShadow;
    await page.elementLocator(rows[0]).hover();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 160));
    expect(getComputedStyle(hoveredCell).backgroundColor).not.toBe(idleCellBackground);
    expect(getComputedStyle(hoveredCell).boxShadow).not.toBe(idleCellBoxShadow);
    expect(getComputedStyle(hoveredCell).boxShadow).toContain('inset');

    const overflow = root.querySelector<HTMLButtonElement>('.container-row-menu button');
    expect(overflow).not.toBeNull();
    overflow!.click();
    await settle();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    root.querySelector<HTMLElement>('.container-resource-toolbar')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    root.querySelector<HTMLElement>('.container-resource-toolbar')!.click();
    await settle();
    expect(Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]'))
      .some((menu) => menu.getAttribute('aria-hidden') !== 'true')).toBe(false);

    const columnSettings = root.querySelector<HTMLElement>(
      '.container-column-picker [data-floe-dropdown-trigger]',
    )!;
    columnSettings.click();
    await settle();
    const columnMenu = Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]'))
      .find((menu) => menu.getAttribute('aria-hidden') !== 'true');
    expect(columnMenu).not.toBeNull();
    root.querySelector<HTMLElement>('.container-search-control')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await settle();
    expect(columnMenu?.isConnected && columnMenu.getAttribute('aria-hidden') !== 'true').toBe(false);

    rows[0].focus();
    rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(rows[1]);
    rows[0].click();
    await settle();

    const detailPage = root.querySelector<HTMLElement>('[data-container-detail-page]')!;
    expect(detailPage).not.toBeNull();
    expect(root.querySelector('.container-inspector')).toBeNull();
    expect(detailPage.querySelector('.container-detail-identity')?.textContent).not.toContain('e2c83fcda4850de717be32128754ce4764efb434');
    expect(detailPage.querySelector('[data-container-detail-grid]')?.textContent).toContain('Network mode');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);

    const overviewTab = Array.from(detailPage.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((button) => button.textContent?.includes('Overview'))!;
    overviewTab.focus();
    overviewTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await settle();
    expect(Array.from(detailPage.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((button) => button.textContent?.includes('Logs'))?.getAttribute('aria-selected')).toBe('true');

    const statsTab = Array.from(detailPage.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((button) => button.textContent?.includes('Stats'))!;
    statsTab.click();
    await settle();
    expect(detailPage.querySelectorAll('[data-container-monitor-panel]')).toHaveLength(3);
    expect(detailPage.querySelectorAll('.container-monitor-chart .chart-svg')).toHaveLength(3);
    expect(detailPage.querySelector('.container-sparkline')).toBeNull();
    expect(detailPage.querySelector('[data-container-network-panel]')?.textContent).toContain('/s');
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it.each(['light', 'dark'] as const)('prioritizes resource identity within a narrow %s desktop surface', async (appearance) => {
    await page.viewport(760, 900);
    browserHarness.listRuntimes.mockResolvedValue([
      { endpoint_id: 'docker', engine: 'docker', state: 'ready', capabilities: {} },
      { endpoint_id: 'podman', engine: 'podman', state: 'ready', capabilities: {} },
    ]);
    browserHarness.listResources.mockImplementation((view: string) => Promise.resolve({
      containers: [{ container_id: 'api-1', name: 'development-application-api', state: 'running', image: { reference: 'registry.example.test/development/application:latest' } }],
      images: [{ id: 'image-1', reference: 'registry.example.test/development/application:latest', size_bytes: 2048, referenced_containers: 1 }],
      volumes: [{ name: 'development-application-database-persistent-storage', driver: 'local', references_complete: true, referenced_containers: 1 }],
      'compose-projects': [{ project_id: 'project-1', name: 'development-application', status: 'running', container_count: 3, running_count: 2 }],
      pods: [{ pod_id: 'pod-1', name: 'development-application', status: 'running', container_count: 3, running_count: 2 }],
    }[view] ?? []));
    const mounted = mount('workbench', appearance);
    dispose = mounted.dispose;
    await settle();
    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    expect(document.documentElement.classList.contains('dark')).toBe(appearance === 'dark');
    for (const label of ['Containers', 'Images', 'Volumes', 'Compose Projects', 'Pods']) {
      Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]'))
        .find((tab) => tab.textContent === label)!.click();
      await settle();
      const table = root.querySelector<HTMLTableElement>('[data-container-resource-table]')!;
      expect(table.querySelector('th')?.textContent, label).toBe('Name');
      expect(table.querySelector('tbody td .container-name-cell'), label).not.toBeNull();
      const viewport = root.querySelector<HTMLElement>('.container-inventory-scroll')!;
      expect(viewport.scrollWidth, label).toBeLessThanOrEqual(viewport.clientWidth + 1);
      const name = root.querySelector<HTMLElement>('.container-mobile-card strong')!;
      expect(name.getBoundingClientRect().width, label).toBeGreaterThan(180);
      expect(getComputedStyle(name).fontSize, label).toBe('13px');
      expect(getComputedStyle(root.querySelector('.container-search-control input')!).fontSize).toBe('13px');
      expect(table.querySelectorAll('tbody tr').length, label).toBeGreaterThan(0);
    }
  });

  it('shows actual image capacity and reference counts without treating unknown capacity as zero', async () => {
    await page.viewport(393, 700);
    browserHarness.listResources.mockImplementation((view: string) => Promise.resolve(view === 'images' ? [
      { id: 'known', reference: 'known:latest', size_bytes: 8 * 1024 * 1024, referenced_containers: 1 },
      { id: 'unknown', reference: 'unknown:latest', referenced_containers: 2 },
      { id: 'empty', reference: 'empty:latest', size_bytes: 0, referenced_containers: 0 },
    ] : []));
    const mounted = mount();
    dispose = mounted.dispose;
    await settle();
    await page.getByRole('tab', { name: 'Images', exact: true }).click();
    await expect.poll(() => mounted.host.querySelectorAll('.container-mobile-card').length).toBe(3);
    const metadata = (name: string) => [...mounted.host.querySelectorAll('.container-mobile-card')]
      .find(card => card.querySelector('strong')?.textContent === name)?.querySelector('small')?.textContent;
    expect(metadata('known:latest')).toBe('8.0 MB · Containers: 1');
    expect(metadata('unknown:latest')).toBe('— · Containers: 2');
    expect(metadata('empty:latest')).toBe('0 B · Containers: 0');
    expect(metadata('known:latest')).not.toContain('Size');
  });

  it('keeps reduced-motion detail navigation immediate', async () => {
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce' });
    try {
      await page.viewport(1024, 800);
      const mounted = mount();
      dispose = mounted.dispose;
      await settle();
      const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
      root.querySelector<HTMLElement>('[data-container-resource-row]')!.click();
      await settle();
      const detail = root.querySelector<HTMLElement>('[data-container-detail-page]')!;
      const identity = detail.querySelector<HTMLElement>('.container-detail-identity')!;
      expect(getComputedStyle(identity).animationName).toBe('none');
      expect(getComputedStyle(identity).transform).toBe('none');
      expect(detail.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running')).toHaveLength(0);
      expect(detail.querySelectorAll('[role="tab"]')).not.toHaveLength(0);
    } finally {
      await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    }
  });

  it('animates the shared tab indicator without delaying navigation in a scaled Workbench', async () => {
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    await page.viewport(1200, 800);
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    mounted.host.style.transform = 'scale(0.8)';
    mounted.host.style.transformOrigin = 'top left';
    await settle();
    const tabs = mounted.host.querySelector<HTMLElement>('.container-resource-tabs')!;
    const indicator = tabs.querySelector<HTMLElement>('.container-tab-indicator')!;
    const start = indicator.getBoundingClientRect().left;
    const imageTab = Array.from(tabs.querySelectorAll<HTMLElement>('[role="tab"]'))
      .find((tab) => tab.textContent === 'Images')!;
    const pending = deferred<readonly unknown[]>();
    browserHarness.listResources.mockReturnValue(pending.promise);
    imageTab.click();
    await settle();
    expect(imageTab.getAttribute('aria-selected')).toBe('true');
    expect(mounted.host.querySelector('[data-container-list-loading]')).not.toBeNull();
    const animations = indicator.getAnimations();
    expect(animations.some((animation) => animation.playState === 'running')).toBe(true);
    await Promise.all(animations.map((animation) => animation.finished));
    const destination = indicator.getBoundingClientRect();
    const activeTab = tabs.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')!;
    expect(activeTab.textContent).toBe('Images');
    expect(destination.left).toBeGreaterThan(start);
    expect(Math.abs(destination.left - activeTab.getBoundingClientRect().left)).toBeLessThan(1);
    expect(Math.abs(destination.width - activeTab.getBoundingClientRect().width)).toBeLessThan(1);
    pending.resolve([]);
    await settle();
  });

  it('keeps resource tabs interactive while an uncached view is loading', async () => {
    const delayedImages = deferred<readonly unknown[]>();
    browserHarness.listResources.mockImplementation((view: string) => {
      if (view === 'images') return delayedImages.promise;
      if (view === 'volumes') return Promise.resolve([{ name: 'build-cache', driver: 'local', referenced_containers: 0 }]);
      return Promise.resolve([]);
    });
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    const resourceTab = (label: string) => Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]'))
      .find((tab) => tab.textContent?.includes(label))!;

    resourceTab('Images').click();
    await settle();

    expect(resourceTab('Images').getAttribute('aria-selected')).toBe('true');
    expect(Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]')).every((tab) => !tab.disabled)).toBe(true);
    expect(root.querySelector('[data-container-list-loading]')).not.toBeNull();

    resourceTab('Volumes').click();
    await settle();

    expect(resourceTab('Volumes').getAttribute('aria-selected')).toBe('true');
    expect(root.textContent).toContain('build-cache');

    delayedImages.resolve([{ id: 'stale-image', reference: 'stale:latest', referenced_containers: 0 }]);
    await settle();

    expect(resourceTab('Volumes').getAttribute('aria-selected')).toBe('true');
    expect(root.textContent).not.toContain('stale:latest');
  });

  it('keeps build details readable and technical layer IDs secondary', async () => {
    await page.viewport(1440, 900);
    browserHarness.listResources.mockImplementation((view: string) => Promise.resolve(view === 'images' ? [{
      id: 'sha256:image-layered', reference: 'node:24.20.0-bookworm-slim', size_bytes: 80_595_921, referenced_containers: 0,
    }] : []));
    browserHarness.resourceDetails.mockResolvedValue({
      id: 'sha256:image-layered', reference: 'node:24.20.0-bookworm-slim',
      layers: [
        { digest: 'sha256:13a56b6535801be2adde694dabaf1c2df1d862a390661907dac821c42cd565cc' },
        { digest: 'sha256:ff00d448ccb0cd940fed13f51fe9b4fa9b9985b4c0d8234504db84fb695a24b6' },
      ],
    });
    const longCommand = 'apt-get update && apt-get install -y ca-certificates curl wget gnupg dirmngr --no-install-recommends';
    browserHarness.imageBuildHistory.mockResolvedValue([
      { step: 0, operation: 'run', summary: longCommand, filesystem_effect: 'filesystem', size_bytes: 152_000_000, created_at_unix_ms: 1_787_853_587_000 },
      { step: 1, operation: 'copy', summary: 'COPY docker-entrypoint.sh /usr/local/bin/', filesystem_effect: 'filesystem', size_bytes: 20_500, created_at_unix_ms: 1_787_853_599_000 },
    ]);
    const mounted = mount('activity');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]'))
      .find((button) => button.textContent?.includes('Images'))?.click();
    await settle();
    root.querySelector<HTMLTableRowElement>('tbody tr')?.click();
    await settle();
    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-detail-tabs [role="tab"]'))
      .find((button) => button.textContent?.includes('Layers'))?.click();
    await settle();

    const details = root.querySelector<HTMLDetailsElement>('.container-layer-identities')!;
    expect(root.querySelector('.container-layer-change code')?.getAttribute('title')).toBe(longCommand);
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toContain('2 filesystem layers');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);

    details.querySelector<HTMLElement>('summary')?.click();
    await settle();
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('Base');
    expect(details.textContent).toContain('Top');
    expect(details.textContent).toContain('13a56b653580…');
    expect(details.querySelector('.container-layer-digest')?.getAttribute('title')).toContain('sha256:13a56b6535801be2');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);

    await page.viewport(390, 844);
    await settle();
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it('keeps a container detail open when a return refresh finishes', async () => {
    await page.viewport(1440, 900);
    const refreshedContainers = deferred<any[]>();
    const containers = [
      {
        container_id: 'container-1', name: 'API', state: 'running', image_id: 'sha256:abcdef',
        image: { reference: 'example/api:latest' }, management: { managed: false },
      },
      {
        container_id: 'container-2', name: 'Worker', state: 'running', image_id: 'sha256:fedcba',
        image: { reference: 'example/worker:latest' }, management: { managed: false },
      },
    ];
    let containerRequests = 0;
    browserHarness.listResources.mockImplementation((view: string) => {
      if (view === 'images') {
        return Promise.resolve([{ id: 'sha256:abcdef', reference: 'example/api:latest', tags: ['example/api:latest'] }]);
      }
      containerRequests += 1;
      return containerRequests === 1 ? Promise.resolve(containers) : refreshedContainers.promise;
    });
    browserHarness.resourceDetails.mockImplementation((view: string, identity: string) => Promise.resolve(view === 'images'
      ? { id: 'sha256:abcdef', reference: 'example/api:latest' }
      : { container_id: identity, name: identity === 'container-2' ? 'Worker' : 'API', state: 'running' }));
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    root.querySelector<HTMLButtonElement>('.container-secondary-cell .container-resource-link')?.click();
    await settle();
    expect(root.querySelector('[data-container-detail-page] h2')?.textContent).toBe('example/api:latest');

    root.querySelector<HTMLButtonElement>('[data-container-detail-page] button[aria-label="Back"]')?.click();
    await settle();
    root.querySelectorAll<HTMLTableRowElement>('tbody tr')[1]?.click();
    await settle();
    expect(root.querySelector('[data-container-detail-page] h2')?.textContent).toBe('Worker');

    refreshedContainers.resolve(containers);
    await settle();
    expect(root.querySelector('[data-container-detail-page] h2')?.textContent).toBe('Worker');
  });

  it('opens a volume user directly as a container detail and restores the source detail', async () => {
    await page.viewport(1440, 900);
    browserHarness.listResources.mockImplementation((view: string) => Promise.resolve(view === 'volumes'
      ? [{ name: 'api-data', driver: 'local', referenced_containers: 1 }]
      : [{ container_id: 'container-full-1', name: 'API', state: 'running', management: { managed: false } }]));
    browserHarness.resourceDetails.mockImplementation((view: string) => Promise.resolve(view === 'volumes'
      ? { name: 'api-data', driver: 'local', used_by: [{ container_id: 'container-full-1', name: 'API', state: 'running' }] }
      : { container_id: 'container-full-1', name: 'API', state: 'running' }));
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]'))
      .find((button) => button.textContent?.includes('Volumes'))?.click();
    await settle();
    root.querySelector<HTMLTableRowElement>('tbody tr')?.click();
    await settle();
    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-detail-tabs [role="tab"]'))
      .find((button) => button.textContent?.includes('Used by'))?.click();
    await settle();
    root.querySelector<HTMLButtonElement>('.container-reference-row')?.click();
    await settle();

    expect(root.querySelector('[data-container-detail-page] h2')?.textContent).toBe('API');
    expect(root.querySelector('[data-container-resource-table]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-container-detail-page] button[aria-label="Back"]')?.click();
    await settle();
    expect(root.querySelector('[data-container-detail-page] h2')?.textContent).toBe('api-data');
    expect(Array.from(root.querySelectorAll<HTMLButtonElement>('.container-detail-tabs [role="tab"]'))
      .find((button) => button.textContent?.includes('Used by'))?.getAttribute('aria-selected')).toBe('true');
  });

  it('shows a responsive target skeleton before an external resource navigation resolves', async () => {
    await page.viewport(390, 844);
    const mounted = mount('activity');
    dispose = mounted.dispose;
    await settle();

    let resolveImages: ((items: readonly unknown[]) => void) | undefined;
    browserHarness.listResources.mockImplementation((view: string) => view === 'images'
      ? new Promise((resolve) => { resolveImages = resolve; })
      : Promise.resolve([]));
    requestContainerResourceNavigation({
      engine: 'docker',
      endpointID: 'desktop-linux',
      view: 'images',
      identity: 'sha256:image-1',
    });
    await Promise.resolve();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    const skeleton = root.querySelector<HTMLElement>('[data-container-detail-loading]')!;
    expect(skeleton).not.toBeNull();
    expect(root.querySelector('[data-container-list-loading]')).toBeNull();
    expect(root.querySelector('.container-resource-tabs [role="tab"][aria-selected="true"]')?.textContent).toContain('Images');
    const detailHeader = skeleton.querySelector('.container-detail-header')!.getBoundingClientRect();
    expect(detailHeader.height).toBeGreaterThanOrEqual(44);
    expect(detailHeader.height).toBeLessThanOrEqual(112);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);

    await expect.poll(() => resolveImages).toBeTypeOf('function');
    resolveImages?.([{ id: 'sha256:image-1', reference: 'example/api:latest', referenced_containers: 0 }]);
    await settle();
    expect(root.querySelector('[data-container-detail-loading]')).toBeNull();
    expect(root.querySelector('[data-container-detail-page] h2')?.textContent).toBe('example/api:latest');
  });

  it('places cleanup in a dismissible danger menu and shows the exact reviewed resources', async () => {
    await page.viewport(1440, 900);
    browserHarness.listResources.mockImplementation((nextView: string) => Promise.resolve(nextView === 'images' ? [{
      id: 'sha256:unused', reference: 'example/app:latest', size_bytes: 1024, referenced_containers: 0,
    }] : []));
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    const visiblePruneItem = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]'))
      .reverse()
      .find((menu) => menu.getAttribute('aria-hidden') !== 'true')
      ?.querySelector<HTMLElement>('[role="menuitem"][data-tone="danger"]') ?? null;
    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-resource-tabs [role="tab"]'))
      .find((button) => button.textContent?.includes('Images'))?.click();
    await settle();

    const more = root.querySelector<HTMLButtonElement>('[data-floe-dropdown-trigger][aria-label="More actions"]')!;
    expect(more).not.toBeNull();
    more.click();
    await settle();
    let pruneItem = visiblePruneItem();
    expect(pruneItem?.textContent).toContain('Prune unused');
    expect(pruneItem?.querySelector('svg')).not.toBeNull();
    const dangerColor = document.createElement('span');
    dangerColor.style.color = 'var(--error)';
    pruneItem!.append(dangerColor);
    expect(getComputedStyle(pruneItem!).color).toBe(getComputedStyle(dangerColor).color);
    dangerColor.remove();

    root.querySelector<HTMLElement>('.container-search-control')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await settle();
    expect(pruneItem?.isConnected && pruneItem.closest('[role="menu"]')?.getAttribute('aria-hidden') !== 'true').toBe(false);

    more.click();
    await settle();
    pruneItem = visiblePruneItem();
    pruneItem?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(pruneItem?.isConnected && pruneItem.closest('[role="menu"]')?.getAttribute('aria-hidden') !== 'true').toBe(false);

    await new Promise((resolve) => window.setTimeout(resolve, 160));
    more.click();
    await settle();
    pruneItem = visiblePruneItem();
    expect(pruneItem).not.toBeNull();
    expect((pruneItem as HTMLButtonElement | null)?.disabled).toBe(false);
    pruneItem?.click();
    await new Promise((resolve) => window.setTimeout(resolve, 20));
    await settle();
    expect(browserHarness.preflight).toHaveBeenCalledWith('images.prune', {
      engine: 'docker',
      endpoint_id: 'desktop-linux',
    });
    await vi.waitFor(() => {
      expect(document.querySelector('[data-floe-dialog-panel].container-prune-review-dialog')).not.toBeNull();
    });
    const dialog = document.querySelector<HTMLElement>('[data-floe-dialog-panel].container-prune-review-dialog');
    if (!dialog) throw new Error('cleanup review dialog did not open');
    expect(dialog.querySelector('[data-prune-review-list]')?.textContent).toContain('example/app:latest');
    expect(dialog.querySelector('[data-prune-resource-id="sha256:unused"]')).not.toBeNull();
    expect(dialog.textContent).not.toContain('images.prune');
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it.each([
    { width: 1440, height: 1100, variant: 'activity' as const, count: 4 },
    { width: 1440, height: 1100, variant: 'activity' as const, count: 0 },
    { width: 900, height: 900, variant: 'workbench' as const, count: 4 },
    { width: 640, height: 900, variant: 'workbench' as const, count: 80 },
    { width: 390, height: 844, variant: 'activity' as const, count: 4 },
  ])('keeps log controls compact at $width x $height in $variant with $count lines', async ({ width, height, variant, count }) => {
    await page.viewport(width, height);
    const api = await import('../services/containerResourcesApi');
    vi.mocked(api.tailContainerLogs).mockResolvedValueOnce(Array.from({ length: count }, (_, index) => ({
      timestamp_unix_ms: 1_725_000_000_000 + index * 1000,
      message: `Application ready ${index + 1}`,
    })));
    const mounted = mount(variant, 'dark');
    dispose = mounted.dispose;
    await expect.poll(() => mounted.host.textContent).toContain('postgres-development');
    requestContainerResourceNavigation({
      engine: 'docker', endpointID: 'desktop-linux', view: 'containers',
      identity: 'e2c83fcda4850de717be32128754ce4764efb434',
    });
    await page.getByRole('tab', { name: 'Logs', exact: true }).click();
    await expect.poll(() => mounted.host.querySelectorAll('.container-log-view > div').length).toBe(count);
    await settle();

    const toolbar = mounted.host.querySelector<HTMLElement>('.container-tool-toolbar')!;
    const search = toolbar.querySelector<HTMLElement>('.container-search-control')!;
    const logView = mounted.host.querySelector<HTMLElement>('.container-log-view')!;
    const toolbarBounds = toolbar.getBoundingClientRect();
    const searchBounds = search.getBoundingClientRect();
    const logBounds = logView.getBoundingClientRect();
    const controls = Array.from(toolbar.children) as HTMLElement[];
    const controlsTop = Math.min(...controls.map((control) => control.getBoundingClientRect().top));
    const controlsBottom = Math.max(...controls.map((control) => control.getBoundingClientRect().bottom));

    expect(controlsTop - toolbarBounds.top).toBeLessThanOrEqual(1);
    expect(toolbarBounds.bottom - controlsBottom).toBeLessThanOrEqual(1);
    expect(logBounds.top - toolbarBounds.bottom).toBeCloseTo(14, 0);
    expect(searchBounds.height).toBeLessThanOrEqual(48);
    expect(logBounds.height).toBeGreaterThanOrEqual(width < 700 ? 340 : 420);
    expect(logBounds.right).toBeLessThanOrEqual(width);
    if (count < 80) {
      const detailBody = mounted.host.querySelector<HTMLElement>('.container-detail-body')!;
      const bottomPadding = Number.parseFloat(getComputedStyle(detailBody).paddingBottom);
      expect(detailBody.getBoundingClientRect().bottom - logBounds.bottom).toBeCloseTo(bottomPadding, 0);
    }
    await page.screenshot({ path: `__screenshots__/container-logs-${width}-${height}-${count}.png` });

    if (count > 0) {
      await page.getByRole('textbox', { name: 'Search logs' }).fill('ready 1');
      await expect.poll(() => logView.children.length).toBeGreaterThan(0);
      expect(Array.from(logView.children).every((line) => line.textContent?.includes('ready 1'))).toBe(true);
      await page.getByRole('button', { name: 'Wrap', exact: true }).click();
      expect(logView.dataset.wrap).toBe('false');
      await page.getByTitle('Pause', { exact: true }).click();
      await expect.element(page.getByTitle('Resume', { exact: true })).toBeVisible();
    }
  });

  it('fills the detail body with Exec and reconnects from the inline retry action', async () => {
    await page.viewport(1440, 900);
    browserHarness.listRuntimes.mockResolvedValue([{
      endpoint_id: 'desktop-linux', engine: 'docker', state: 'ready', engine_version: '27.3.1', rootless: false,
      capabilities: { collection_stats: true, volume_files: false, exec: true },
    }, { engine: 'podman', state: 'not_installed' }]);
    browserHarness.createExecSession
      .mockResolvedValueOnce({ session_id: 'exec-session-sh' })
      .mockResolvedValueOnce({ session_id: 'exec-session-bash' })
      .mockResolvedValueOnce({ session_id: 'exec-session-retry' });
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    const row = Array.from(root.querySelectorAll<HTMLTableRowElement>('tbody tr'))
      .find((candidate) => candidate.textContent?.includes('postgres-development'))!;
    row.querySelector<HTMLButtonElement>('button[aria-label="Exec"]')?.click();
    await settle();

    const detailBody = root.querySelector<HTMLElement>('.container-detail-body')!;
    const terminal = root.querySelector<HTMLElement>('[data-container-exec-terminal]')!;
    expect(detailBody.getBoundingClientRect().bottom - terminal.getBoundingClientRect().bottom).toBeLessThanOrEqual(40);
    browserHarness.execTerminalProps.get('exec-session-sh')?.onSessionReady?.('exec-session-sh');

    Array.from(root.querySelectorAll<HTMLButtonElement>('.container-exec-programs button'))
      .find((button) => button.textContent === 'bash')?.click();
    await settle();
    browserHarness.execTerminalProps.get('exec-session-bash')?.onSessionGone?.('exec-session-bash');
    await settle();
    root.querySelector<HTMLButtonElement>('.container-exec-error button')?.click();
    await settle();

    expect(browserHarness.createExecSession).toHaveBeenLastCalledWith(
      'e2c83fcda4850de717be32128754ce4764efb434',
      'docker',
      'desktop-linux',
      ['/bin/sh'],
    );
    expect(root.querySelector('[data-container-exec-terminal]')?.getAttribute('data-session-id')).toBe('exec-session-retry');
    browserHarness.execTerminalProps.get('exec-session-bash')?.onSessionGone?.('exec-session-bash');
    await settle();
    expect(root.querySelector('[data-container-exec-terminal]')?.getAttribute('data-session-id')).toBe('exec-session-retry');
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it.each([
    { width: 390, height: 844, variant: 'workbench' as const },
    { width: 320, height: 568, variant: 'activity' as const },
  ])('uses cards and a viewport-contained $variant detail surface at $width x $height', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    const mounted = mount(viewport.variant);
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    expect(root.dataset.variant).toBe(viewport.variant);
    const resourceTabs = root.querySelector<HTMLElement>('.container-resource-tabs__scroller')!;
    expect(getComputedStyle(resourceTabs).overflowX).toBe('auto');
    if (viewport.width === 320) expect(resourceTabs.scrollWidth).toBeGreaterThan(resourceTabs.clientWidth);
    const cards = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-container-mobile-list] > button'));
    expect(cards).toHaveLength(3);
    expect(getComputedStyle(root.querySelector<HTMLElement>('.container-resource-table-shell')!).display).toBe('none');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    cards[0].click();
    await settle();

    const detailPage = root.querySelector<HTMLElement>('[data-container-detail-page]')!;
    const rect = detailPage.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(viewport.width);
    expect(rect.bottom).toBeLessThanOrEqual(viewport.height);
    const visibleButtons = Array.from(detailPage.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.getClientRects().length > 0);
    expect(visibleButtons.every((button) => button.getBoundingClientRect().height >= 44)).toBe(true);
    const statsTab = Array.from(detailPage.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((button) => button.textContent?.includes('Stats'))!;
    statsTab.click();
    await settle();
    expect(detailPage.querySelectorAll('[data-container-monitor-panel]')).toHaveLength(3);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it.each([
    [1440, 'en-US', 'light', 'activity'], [1440, 'zh-CN', 'dark', 'activity'],
    [390, 'zh-TW', 'dark', 'workbench'], [320, 'zh-CN', 'light', 'workbench'],
  ] as const)('hands a blocked engine to the shared PromptCard at %spx in %s %s %s', async (width, locale, appearance, variant) => {
    await page.viewport(width, 900);
    window.localStorage.setItem('redeven_ui_language_preference', locale);
    const api = await import('../services/containerResourcesApi');
    const blocked = {
      service_id: 'docker-26', engine: 'docker' as const, name: 'Docker Engine', implementation: 'docker_engine' as const,
      state: 'permission' as const, guidance_code: 'host_manager' as const,
      diagnostic: { phase: 'health' as const, code: 'permission_denied' as const, observed_at_unix_ms: 1720000000000 },
      capabilities: { start: false, stop: false, restart: false }, configuration: { mode: 'unavailable' as const },
    };
    vi.mocked(api.listContainerServices).mockResolvedValueOnce([blocked]);
    const mounted = mount(variant, appearance); dispose = mounted.dispose;
    await expect.poll(() => mounted.host.querySelector('.container-services-entry')).not.toBeNull();
    mounted.host.querySelector<HTMLButtonElement>('.container-services-entry')!.click();
    await expect.poll(() => mounted.host.querySelector('.container-service-card__ask-flower')).not.toBeNull();
    for (const animation of document.getAnimations()) if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    await settle();
    const card = mounted.host.querySelector<HTMLElement>('.container-service-card')!;
    const ask = card.querySelector<HTMLButtonElement>('.container-service-card__ask-flower')!;
    expect(ask.textContent).toBe('');
    expect(ask.getAttribute('aria-label')).toBe(locale === 'en-US' ? 'Ask Flower' : locale === 'zh-CN' ? '询问 Flower' : '詢問 Flower');
    expect(ask.title).toBe(ask.getAttribute('aria-label'));
    const reason = card.querySelector('.container-service-card__guidance')!.textContent;
    expect(reason).toContain(locale === 'en-US' ? 'was denied' : locale === 'zh-CN' ? '被拒绝' : '遭拒');
    expect(card.querySelector('.container-service-card__actions')!.children).toHaveLength(2);
    expect(card.querySelectorAll('button')[0].disabled).toBe(true);
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
    expect(ask.getBoundingClientRect().height).toBeGreaterThanOrEqual(width < 600 ? 44 : 24);
    expect(ask.getBoundingClientRect().width).toBeGreaterThanOrEqual(width < 600 ? 44 : 24);
    const before = card.getBoundingClientRect().toJSON();
    ask.focus(); await userEvent.keyboard('{Enter}');
    expect(browserHarness.askFlower).toHaveBeenCalledOnce();
    const [intent, anchor] = browserHarness.askFlower.mock.calls[0];
    expect(anchor.x).toBeCloseTo(ask.getBoundingClientRect().left, 0);
    expect(anchor.y).toBeCloseTo(ask.getBoundingClientRect().bottom, 0);
    const [open, setOpen] = createSignal(true);
    const submitted = vi.fn(async (_input: import('../../../../../flower_ui/src/FlowerTurnLauncherWindow').FlowerTurnLauncherSubmitInput) => { setOpen(false); });
    const host = document.createElement('div'); document.body.append(host);
    function LauncherSurface() {
      useTheme().setTheme(appearance);
      return <I18nProvider><LayoutProvider><SharedLauncher open={open()} intent={intent as FlowerTurnLauncherIntent}
        anchor={anchor} onClose={() => setOpen(false)} onSubmit={submitted} /></LayoutProvider></I18nProvider>;
    }
    const closeLauncher = render(() => <ThemeProvider><LauncherSurface /></ThemeProvider>, host);
    try {
      await expect.poll(() => document.querySelector('.flower-ask-card')).not.toBeNull();
      await settle();
      for (const animation of document.getAnimations()) if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
      const prompt = document.querySelector<HTMLElement>('.flower-ask-card')!;
      const editor = prompt.querySelector<HTMLTextAreaElement>('textarea')!;
      expect(editor.value).toBe('');
      expect(editor.getAttribute('placeholder') || '').toBe('');
      expect(prompt.querySelector('.flower-composer-context-label')?.textContent).toBe('Docker Engine');
      const send = prompt.querySelector<HTMLButtonElement>('.floe-prompt-card-submit')!;
      expect(send.disabled).toBe(true);
      const rect = prompt.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(width);
      expect(card.getBoundingClientRect().toJSON()).toEqual(before);
      await userEvent.fill(editor, 'Please diagnose and help configure this engine.');
      await userEvent.click(prompt.querySelector<HTMLButtonElement>('.flower-composer-context-source')!);
      await expect.poll(() => document.querySelector('.flower-context-preview-window')?.textContent, { timeout: 10_000 }).toContain('permission_denied');
      expect(document.querySelector('.flower-context-preview-window')?.textContent).toContain('udesk26');
      await userEvent.click(document.querySelector<HTMLButtonElement>(width >= 768 ? '.flower-context-preview-window [data-floe-floating-window-control=close]' : '.flower-context-preview-window button[aria-label="' + (locale === 'zh-CN' ? '关闭' : locale === 'zh-TW' ? '關閉' : 'Close') + '"]')!);
      await expect.poll(() => document.querySelector('.flower-context-preview-window')).toBeNull();
      expect(editor.value).toBe('Please diagnose and help configure this engine.');
      expect(document.documentElement.classList.contains('dark')).toBe(appearance === 'dark');
      await page.screenshot({ path: `__screenshots__/container-flower-${width}-${locale}-${appearance}.png` });
      await userEvent.click(send);
      await expect.poll(() => submitted.mock.calls.length).toBe(1);
      const input = submitted.mock.calls[0][0];
      expect(JSON.stringify(input)).toContain('permission_denied');
      expect(JSON.stringify(input)).toContain('env-26');
      expect(JSON.stringify(input)).toContain('container_services');
      expect(card.getAttribute('data-state')).toBe('permission');
    } finally { closeLauncher(); host.remove(); }
  });

  it('keeps service management readable and touchable on a narrow workbench', async () => {
    await page.viewport(390, 844);
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    root.querySelector<HTMLButtonElement>('[aria-label="Container engine services"]')?.click();
    await settle();

    const servicePage = root.querySelector<HTMLElement>('[data-container-services-page]')!;
    expect(servicePage).not.toBeNull();
    expect(root.querySelector('.container-resource-tabs')).toBeNull();
    expect(servicePage.querySelectorAll('.container-service-card')).toHaveLength(2);
    expect(getComputedStyle(servicePage.querySelector<HTMLElement>('.container-services-grid')!).gridTemplateColumns.split(' ')).toHaveLength(1);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const visibleButtons = Array.from(servicePage.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.getClientRects().length > 0);
    for (let attempt = 0; attempt < 3 && !visibleButtons.every((button) => button.getBoundingClientRect().height >= 44); attempt += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    expect(visibleButtons.every((button) => button.getBoundingClientRect().height >= 44)).toBe(true);
    Array.from(servicePage.querySelectorAll<HTMLButtonElement>('.container-service-card button')).find((button) => button.textContent?.includes('Configure'))?.click();
    await settle();
    expect(browserHarness.openSettings).toHaveBeenCalledWith('containers', {resource: 'container_service_docker'});
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    expect((await page.screenshot({save: false})).length).toBeGreaterThan(1000);
  });

  it('adapts service cards to the Workbench width inside a wide application window', async () => {
    await page.viewport(1440, 900);
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    mounted.host.style.width = '560px';
    mounted.host.style.right = 'auto';
    await settle();
    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    root.querySelector<HTMLButtonElement>('[aria-label="Container engine services"]')!.click();
    await settle();
    const grid = root.querySelector<HTMLElement>('.container-services-grid')!;
    expect(getComputedStyle(grid).gridTemplateColumns.split(' ')).toHaveLength(1);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    const servicePage = root.querySelector<HTMLElement>('[data-container-services-page]')!;
    expect(servicePage.scrollWidth).toBeLessThanOrEqual(servicePage.clientWidth + 1);
  });

  it.each([
    [1440, 'zh-CN', 'dark'], [1440, 'en-US', 'light'],
    [390, 'zh-CN', 'dark'], [390, 'en-US', 'light'],
  ] as const)('aligns engine service back navigation with its heading at %spx in %s %s', async (width, locale, appearance) => {
    await page.viewport(width, 900);
    window.localStorage.setItem('redeven_ui_language_preference', locale);
    const mounted = mount('activity', appearance); dispose = mounted.dispose;
    const title = locale === 'zh-CN' ? '容器引擎服务' : 'Container engine services';
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect.element(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    for (const animation of document.getAnimations()) if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    await settle();
    const header = mounted.host.querySelector<HTMLElement>('.container-services-page__header')!;
    const back = header.querySelector<HTMLButtonElement>('button')!;
    const heading = header.querySelector('h2')!;
    const description = header.querySelector('p')!;
    const bounds = back.getBoundingClientRect();
    const headingBounds = heading.getBoundingClientRect();
    expect(Math.abs(bounds.width - bounds.height)).toBeLessThanOrEqual(1);
    expect(bounds.width).toBeGreaterThanOrEqual(width === 390 ? 44 : 36);
    expect(Math.abs(bounds.top + bounds.height / 2 - headingBounds.top - headingBounds.height / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(description.getBoundingClientRect().left - headingBounds.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(bounds.left - mounted.host.querySelector('.container-services-grid')!.getBoundingClientRect().left)).toBeLessThanOrEqual(1);
    expect(Number.parseFloat(getComputedStyle(back).borderTopWidth)).toBeGreaterThanOrEqual(1);
    expect(back.getAttribute('title')).toBe(back.getAttribute('aria-label'));
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth + 1);
    back.focus();
    expect(document.activeElement).toBe(back);
    await page.screenshot({ path: `__screenshots__/container-engine-back-${width}-${locale}-${appearance}.png` });
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => mounted.host.querySelector('[data-container-services-page]')).toBeNull();
    await expect.poll(() => mounted.host.textContent).toContain('postgres-development');
  });

  it('shows official service branding and opens the global configuration owner', async () => {
    await page.viewport(1440, 900);
    const mounted = mount('workbench');
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    root.querySelector<HTMLButtonElement>('[aria-label="Container engine services"]')?.click();
    await settle();

    const servicePage = root.querySelector<HTMLElement>('[data-container-services-page]')!;
    const cards = Array.from(servicePage.querySelectorAll<HTMLElement>('.container-service-card'));
    expect(cards).toHaveLength(2);
    expect(cards[0].querySelector<HTMLImageElement>('.container-service-brand__color')?.getAttribute('src')).toBe('/_redeven_proxy/env/container-service-icons/docker-default.svg');
    expect(cards[1].querySelector<HTMLImageElement>('.container-service-brand__color')?.getAttribute('src')).toBe('/_redeven_proxy/env/container-service-icons/podman-default.svg');
    expect(getComputedStyle(servicePage.querySelector<HTMLElement>('.container-services-grid')!).gridTemplateColumns.split(' ')).toHaveLength(2);
    const firstActions = cards[0].querySelector<HTMLElement>('.container-service-card__actions')!;
    const secondActions = cards[1].querySelector<HTMLElement>('.container-service-card__actions')!;
    expect(Math.abs(cards[0].getBoundingClientRect().height - cards[1].getBoundingClientRect().height)).toBeLessThanOrEqual(1);
    expect(Math.abs(firstActions.getBoundingClientRect().bottom - secondActions.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1);
    expect(cards[0].getBoundingClientRect().bottom - firstActions.getBoundingClientRect().bottom).toBeLessThanOrEqual(22);
    expect(cards[1].getBoundingClientRect().bottom - secondActions.getBoundingClientRect().bottom).toBeLessThanOrEqual(22);

    Array.from(cards[0].querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('Configure'))?.click();
    await settle();

    expect(browserHarness.openSettings).toHaveBeenCalledWith('containers', {resource: 'container_service_docker'});
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
  });

  it.each([
    { width: 1440, height: 900, mode: 'table', variant: 'activity' as const },
    { width: 390, height: 844, mode: 'cards', variant: 'activity' as const },
    { width: 1440, height: 900, mode: 'table', variant: 'workbench' as const },
    { width: 390, height: 844, mode: 'cards', variant: 'workbench' as const },
  ])('keeps $variant $mode loading geometry aligned with loaded inventory at $width px', async ({ width, height, mode, variant }) => {
    await page.viewport(width, height);
    const placeholder = mount('activity', 'light', true);
    dispose = placeholder.dispose;
    await settle();
    const moduleToolbar = placeholder.host.querySelector<HTMLElement>('.container-resource-toolbar')!.getBoundingClientRect();
    const moduleContentTop = placeholder.host.querySelector<HTMLElement>('.container-inventory-scroll')!.getBoundingClientRect().top;
    placeholder.dispose();
    placeholder.host.remove();
    let resolveInventory: ((items: readonly unknown[]) => void) | undefined;
    browserHarness.listResources.mockReturnValue(new Promise((resolve) => { resolveInventory = resolve; }));
    const mounted = mount(variant);
    dispose = mounted.dispose;
    await settle();

    const root = mounted.host.querySelector<HTMLElement>('[data-container-page]')!;
    const loadingPage = root.querySelector<HTMLElement>('[data-container-list-loading]')!;
    const loadingToolbar = loadingPage.querySelector<HTMLElement>('.container-resource-toolbar')!;
    expect(loadingPage).not.toBeNull();
    expect(loadingToolbar).not.toBeNull();
    if (mode === 'table') {
      expect(getComputedStyle(loadingPage.querySelector<HTMLElement>('[data-container-resource-skeleton-table]')!).display).not.toBe('none');
      expect(loadingPage.querySelectorAll('[data-container-skeleton-row]')).toHaveLength(5);
    } else {
      expect(getComputedStyle(loadingPage.querySelector<HTMLElement>('[data-container-mobile-skeleton]')!).display).toBe('grid');
      expect(loadingPage.querySelectorAll('[data-container-mobile-skeleton] > .container-mobile-card')).toHaveLength(5);
    }
    const loadingToolbarRect = loadingToolbar.getBoundingClientRect();
    const loadingContentTop = loadingPage.querySelector<HTMLElement>('.container-inventory-scroll')!.getBoundingClientRect().top;
    if (variant === 'activity') {
      expect(Math.abs(moduleToolbar.height - loadingToolbarRect.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(moduleContentTop - loadingContentTop)).toBeLessThanOrEqual(1);
    }
    const loadingItemHeight = mode === 'table'
      ? loadingPage.querySelector<HTMLElement>('[data-container-skeleton-row]')!.getBoundingClientRect().height
      : loadingPage.querySelector<HTMLElement>('[data-container-mobile-skeleton] > .container-mobile-card')!.getBoundingClientRect().height;

    resolveInventory?.([
      {
        container_id: 'e2c83fcda4850de717be32128754ce4764efb434', name: 'postgres-development',
        image: { reference: 'postgres:17-alpine' }, state: 'running', health: 'healthy',
        group_name: 'development', created_at_unix_ms: 1_724_000_000_000, management: { managed: false },
      },
    ]);
    await settle();

    const loadedToolbar = root.querySelector<HTMLElement>('.container-resource-toolbar')!;
    const loadedToolbarRect = loadedToolbar.getBoundingClientRect();
    const loadedContentTop = root.querySelector<HTMLElement>('.container-inventory-scroll')!.getBoundingClientRect().top;
    expect(Math.abs(loadingToolbarRect.height - loadedToolbarRect.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(loadingContentTop - loadedContentTop)).toBeLessThanOrEqual(1);
    if (mode === 'table') {
      const loadedRowHeight = root.querySelector<HTMLElement>('[data-container-resource-row-index]')!.getBoundingClientRect().height;
      expect(Math.abs(loadingItemHeight - loadedRowHeight)).toBeLessThanOrEqual(1);
    } else {
      const loadedCardHeight = root.querySelector<HTMLElement>('[data-container-mobile-list] > .container-mobile-card')!.getBoundingClientRect().height;
      expect(Math.abs(loadingItemHeight - loadedCardHeight)).toBeLessThanOrEqual(1);
    }
  });
});
