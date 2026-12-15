import { createFlowerContextSources, FlowerContextSource, FlowerContextSources } from '../flower/FlowerContextSource';
import { flowerPageContextSnapshot } from '../flower/flowerPageContext';
import { controlText } from '../../testSupport/controlText';
// @vitest-environment jsdom

import { bindTestSessionHTTP } from '../../test/sessionHTTPFixture';

import { render } from 'solid-js/web';
import { SettingsPanelContext } from '../../../../../settings_ui/src/SettingsPanelHost';
import { createSettingsSession } from '../../../../../settings_ui/src/settingsSession';
import { createSignal, Show } from 'solid-js';
import { createResourceCache } from '@floegence/floe-webapp-core/resource-cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CreateForwardDialog,
  PortForwardRow,
  EnvPortForwardsPage,
  ForwardMetadataDialog,
  ManagedServiceRow as ManagedServiceRowComponent,
  isSupportedWebServiceTarget,
  resolveWebServiceOpenRoute,
  validateTemplateDraft,
} from './EnvPortForwardsPage';
import { portForwardFlowerContext } from './webServiceFlowerContext';
import type { PortForward } from './EnvPortForwardsPage';
import { LocalApiError } from '../services/localApi';
import templateSpecSchema from '@floegence/redeven-service-templates/schema/redeven-service-template-spec-v7.schema.json';

function ManagedServiceRow(props: Omit<Parameters<typeof ManagedServiceRowComponent>[0], 'operationExpanded' | 'onOperationExpandedChange'>) {
  const [expanded, setExpanded] = createSignal(false);
  return <ManagedServiceRowComponent {...props} operationExpanded={expanded()} onOperationExpandedChange={(_operationID, value) => setExpanded(value)} />;
}

const notificationMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

const envContextMocks = vi.hoisted(() => ({
  resourceCacheAccess: () => ({ phase: 'ready' as const, generation: 0, scope: '' }),
  env_id: () => 'env_demo',
  goActivity: vi.fn(),
  openSettings: vi.fn(),
  env: Object.assign(
    () => ({ permissions: { can_read: true, can_write: true, can_execute: true } }),
    { state: 'ready', loading: false, error: null },
  ),
}));

const localApiMocks = vi.hoisted(() => ({
  fetchLocalApi: vi.fn(),
  fetchLocalApiJSON: vi.fn(),
}));

const controlplaneMocks = vi.hoisted(() => ({
  getLocalRuntime: vi.fn(),
  getEnvPublicIDFromSession: vi.fn(),
  mintEnvEntryTicketForApp: vi.fn(),
}));

const desktopContextMocks = vi.hoisted(() => ({
  readDesktopSessionContextSnapshot: vi.fn(),
}));

const redevenRpcMocks = vi.hoisted(() => ({
  fs: { list: vi.fn(async () => ({ entries: [] })) },
}));

const sandboxWindowRegistryMocks = vi.hoisted(() => ({
  registerSandboxWindow: vi.fn(),
}));

const containerNavigationMocks = vi.hoisted(() => ({
  request: vi.fn(),
}));

const clipboardMocks = vi.hoisted(() => ({
  writeText: vi.fn(),
}));

vi.mock('@floegence/floe-webapp-core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core')>(),
  cn: (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' '),
  useNotification: () => notificationMocks,
}));

vi.mock('@floegence/floe-webapp-core/icons', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/icons')>(),
  Filter: (props: any) => <span class={props.class} data-testid="filter-icon" />,
  ArrowLeft: (props: any) => <span class={props.class} data-testid="arrow-left-icon" />,
  AlertTriangle: (props: any) => <span class={props.class} data-testid="alert-triangle-icon" />,
  ExternalLink: (props: any) => <span class={props.class} data-testid="external-link-icon" />,
  Globe: (props: any) => <span class={props.class} data-testid="globe-icon" />,
  Plus: (props: any) => <span class={props.class} data-testid="plus-icon" />,
  RefreshIcon: (props: any) => <span class={props.class} data-testid="refresh-icon" />,
  Save: (props: any) => <span class={props.class} data-testid="save-icon" />,
  Search: (props: any) => <span class={props.class} data-testid="search-icon" />,
  Trash: (props: any) => <span class={props.class} data-testid="trash-icon" />,
  Play: (props: any) => <span class={props.class} data-testid="play-icon" />,
  Stop: (props: any) => <span class={props.class} data-testid="stop-icon" />,
  Refresh: (props: any) => <span class={props.class} data-testid="restart-icon" />,
  FileText: (props: any) => <span class={props.class} data-testid="file-text-icon" />,
  FolderOpen: (props: any) => <span class={props.class} data-testid="folder-open-icon" />,
  ShieldCheck: (props: any) => <span class={props.class} data-testid="shield-check-icon" />,
  Copy: (props: any) => <span class={props.class} data-testid="copy-icon" />,
  Check: (props: any) => <span class={props.class} data-testid="check-icon" />,
  Pencil: (props: any) => <span class={props.class} data-testid="pencil-icon" />,
  CheckCircle: (props: any) => <span class={props.class} data-testid="check-circle-icon" />,
  ChevronDown: (props: any) => <span class={props.class} data-testid="chevron-down-icon" />,
  Cpu: (props: any) => <span class={props.class} data-testid="cpu-icon" />,
  Layers: (props: any) => <span class={props.class} data-testid="layers-icon" />,
  MoreHorizontal: (props: any) => <span class={props.class} data-testid="more-horizontal-icon" />,
  Package: (props: any) => <span class={props.class} data-testid="package-icon" />,
}));

vi.mock('@floegence/floe-webapp-core/layout', () => ({
  AppViewport: (props: any) => <>{props.children}</>,
  Panel: (props: any) => <div class={props.class} data-testid={props['data-testid']}>{props.children}</div>,
  PanelContent: (props: any) => <div class={props.class}>{props.children}</div>,
}));

vi.mock('@floegence/floe-webapp-core/loading', async importOriginal => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/loading')>(),
  LoadingOverlay: (props: any) => (props.visible ? <div>{props.message}</div> : null),
  SkeletonCard: (props: any) => <div class={props.class} data-testid="skeleton-card" />,
  SnakeLoader: () => <div data-testid="snake-loader" />,
}));

vi.mock('@floegence/floe-webapp-core/ui', async importOriginal => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>(),
  createFloatingPresence: (options: { open: () => boolean }) => ({
    mounted: () => Boolean(options.open()),
    exiting: () => false,
    state: () => (options.open() ? 'entered' : 'exited'),
  }),
  Button: (props: any) => (
    <button
      type={props.type ?? 'button'}
      class={props.class}
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={props['aria-label']}
      aria-busy={props['aria-busy']}
      aria-disabled={props['aria-disabled']}
      title={props.title}
      data-testid={props['data-testid']}
    >
      {props.children}
    </button>
  ),
  Card: (props: any) => <div class={props.class} data-testid={props['data-testid'] ?? 'mock-card'} data-template-id={props['data-template-id']}>{props.children}</div>,
  CardContent: (props: any) => <div class={props.class}>{props.children}</div>,
  CardDescription: (props: any) => <div class={props.class} title={props.title}>{props.children}</div>,
  CardFooter: (props: any) => <div class={props.class}>{props.children}</div>,
  CardHeader: (props: any) => <div class={props.class}>{props.children}</div>,
  CardTitle: (props: any) => <div class={props.class}>{props.children}</div>,
  ConfirmDialog: (props: any) => (props.open ? <div>{props.children}</div> : null),
  Dialog: (props: any) => <Show when={props.open}><div><h2>{props.title}</h2>{props.children}{props.footer}</div></Show>,
  DialogPlacementProvider: (props: any) => <div data-testid="dialog-placement-provider" data-mode={props.mode}>{props.children}</div>,
  DirectoryPicker: (props: any) => <Show when={props.open}><div data-testid="managed-workspace-picker-mock" data-initial-path={props.initialPath}><h2>{props.title}</h2><button type="button" onClick={() => { props.onSelect('/Users/demo/Projects/Focused App'); props.onOpenChange(false); }}>Select focused folder</button></div></Show>,
  Dropdown: (props: any) => (
    <div>
      {props.trigger}
      {props.items?.map((item: any) => item.separator ? <hr /> : (
        <button type="button" title={item.label} data-menu-action={item.id} disabled={item.disabled} onClick={() => props.onSelect?.(item.id)}>{item.label}</button>
      ))}
    </div>
  ),
  Input: (props: any) => <input ref={props.ref} id={props.id} value={props.value} onInput={props.onInput} onBlur={props.onBlur} class={props.class} placeholder={props.placeholder} aria-label={props['aria-label']} aria-invalid={props['aria-invalid']} aria-describedby={props['aria-describedby']} disabled={props.disabled} autofocus={props.autofocus} data-testid={props['data-testid']} data-template-field={props['data-template-field']} />,
  Textarea: (props: any) => <textarea id={props.id} value={props.value} onInput={props.onInput} class={props.class} disabled={props.disabled} placeholder={props.placeholder} aria-invalid={props['aria-invalid']} aria-describedby={props['aria-describedby']} data-template-field={props['data-template-field']} />,
  Checkbox: (props: any) => <label><input type="checkbox" checked={props.checked} disabled={props.disabled} onChange={(event) => props.onChange?.(event.currentTarget.checked)} />{props.label}</label>,
  Tag: (props: any) => <span class={props.class}>{props.children}</span>,
}));

vi.mock('../services/controlplaneApi', () => ({
  getLocalRuntime: controlplaneMocks.getLocalRuntime,
  getEnvPublicIDFromSession: controlplaneMocks.getEnvPublicIDFromSession,
  mintEnvEntryTicketForApp: controlplaneMocks.mintEnvEntryTicketForApp,
}));

vi.mock('../services/desktopSessionContext', () => ({
  readDesktopSessionContextSnapshot: desktopContextMocks.readDesktopSessionContextSnapshot,
}));

vi.mock('../services/floeproxyContract', () => ({
  FLOE_APP_PORT_FORWARD: 'com.floegence.redeven.portforward',
}));

vi.mock('../services/localApi', async original => ({
  ...(await original<typeof import('../services/localApi')>()),
  fetchLocalApi: localApiMocks.fetchLocalApi,
  fetchLocalApiJSON: localApiMocks.fetchLocalApiJSON,
  LocalApiError: class LocalApiError extends Error {
    readonly status: number;
    readonly code: string;
    readonly data: unknown;

    constructor(args: Readonly<{ message: string; status?: number; code?: string; data?: unknown }>) {
      super(args.message);
      this.status = args.status ?? 0;
      this.code = args.code ?? '';
      this.data = args.data;
    }
  },
}));

vi.mock('../services/sandboxOrigins', () => ({
  trustedLauncherOriginFromSandboxLocation: () => 'https://forward.test',
}));

vi.mock('../services/sandboxWindowRegistry', () => ({
  registerSandboxWindow: sandboxWindowRegistryMocks.registerSandboxWindow,
}));

vi.mock('../services/containerResourceNavigation', () => ({
  requestContainerResourceNavigation: containerNavigationMocks.request,
}));

vi.mock('../utils/clipboard', () => ({
  writeTextToClipboard: clipboardMocks.writeText,
}));

vi.mock('../primitives/Tooltip', () => ({
  Tooltip: (props: any) => <>{props.children}</>,
}));

vi.mock('../primitives/EnvAppModal', () => ({
  Dialog: (props: any) => <Show when={props.open}><div><h2>{props.title}</h2>{props.children}{props.footer}</div></Show>,
  ConfirmDialog: (props: any) => <Show when={props.open}><div><h2>{props.title}</h2>{props.children}<button type="button" disabled={props.loading} onClick={props.onConfirm}>{props.confirmText}</button></div></Show>,
}));

vi.mock('../primitives/EnvAppDrawer', () => ({
  EnvAppDrawer: (props: any) => <Show when={props.open}><div data-testid="env-app-drawer-mock" tabindex="0" onKeyDown={(event) => { if (event.key === 'Escape') props.onOpenChange(false); }}><button type="button" data-testid="env-app-drawer-overlay" onClick={() => props.onOpenChange(false)}>Overlay</button><button type="button" data-testid="env-app-drawer-close" aria-label="Close" onClick={() => props.onOpenChange(false)}>Close</button><h2>{props.title}</h2>{props.children}{props.footer}</div></Show>,
}));

vi.mock('@floegence/floe-webapp-protocol', () => ({
  useProtocol: () => ({ session: () => ({}) }),
}));

vi.mock('../protocol/redeven_v1', () => ({
  useRedevenRpc: () => redevenRpcMocks,
}));

vi.mock('./EnvContext', () => ({
  useEnvContext: () => envContextMocks,
}));

async function flushPage(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function releaseStatus(kind: 'npm' | 'oci', version: string) {
  return {
    schema_version: 2 as const,
    current_release: { schema_version: 1 as const, kind, source: 'example/source', ...(kind === 'npm' ? { version } : { tag: version, digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }) },
    check_status: 'pending' as const,
  };
}

function recommendedRelease(kind: 'npm' | 'oci', version: string) {
  return releaseStatus(kind, version).current_release;
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

async function waitForAssertion(assertion: () => void): Promise<void> {
  let lastError: unknown;
  for (let i = 0; i < 20; i += 1) {
    try {
      assertion();
      return;
    } catch (error) {
      lastError = error;
      await flushPage();
    }
  }
  throw lastError;
}

function decodeBase64UrlJSON<T>(raw: string): T {
  const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (raw.length % 4)) % 4);
  return JSON.parse(atob(padded)) as T;
}

const localRuntime = {
  mode: 'local' as const,
  env_public_id: 'env_local',
};

describe('web service route helpers', () => {
  it('accepts the same target shapes as the backend normalizer', () => {
    expect(isSupportedWebServiceTarget('localhost:3000')).toBe(true);
    expect(isSupportedWebServiceTarget('http://localhost:3000')).toBe(true);
    expect(isSupportedWebServiceTarget('https://127.0.0.1')).toBe(true);
    expect(isSupportedWebServiceTarget('http://127.42.8.9:8080')).toBe(true);
    expect(isSupportedWebServiceTarget('http://[::1]:8080')).toBe(true);
    expect(isSupportedWebServiceTarget('3000/docs?tab=api')).toBe(true);
    expect(isSupportedWebServiceTarget('baidu.com')).toBe(false);
    expect(isSupportedWebServiceTarget('https://8.8.8.8')).toBe(false);
    expect(isSupportedWebServiceTarget('http://192.168.1.10:3000')).toBe(false);
    expect(isSupportedWebServiceTarget('http://127.example.com:3000')).toBe(false);
    expect(isSupportedWebServiceTarget('ftp://localhost:3000')).toBe(false);
  });

  it('uses the protected route for local targets without direct-access heuristics', () => {
    expect(resolveWebServiceOpenRoute({
      forwardID: 'forward-1',
      localRuntime,
      desktopContext: {
        local_environment_id: 'local',
        renderer_storage_scope_id: 'local',
        target_kind: 'local_environment',
        target_route: 'local_host',
      },
      browserLocation: new URL('http://localhost:23998/_redeven_proxy/env') as any,
    })).toEqual({
      kind: 'local_proxy',
      url: 'http://localhost:23998/pf/forward-1/',
      label: 'Local proxy',
    });

    expect(resolveWebServiceOpenRoute({
      forwardID: 'forward-1',
      appPath: '/docs?tab=api',
      localRuntime,
      desktopContext: {
        local_environment_id: 'local',
        renderer_storage_scope_id: 'local',
        target_kind: 'local_environment',
        target_route: 'local_host',
      },
      browserLocation: new URL('http://localhost:23998/_redeven_proxy/env') as any,
    })).toMatchObject({
      kind: 'local_proxy',
      url: 'http://localhost:23998/pf/forward-1/docs?tab=api',
    });
  });

  it('uses the Local UI proxy for URL and SSH contexts', () => {
    const browserLocation = new URL('http://localhost:24000/_redeven_proxy/env') as any;

    expect(resolveWebServiceOpenRoute({
      forwardID: 'forward-1',
      localRuntime,
      desktopContext: {
        local_environment_id: 'url:http://localhost:24000',
        renderer_storage_scope_id: 'url:http://localhost:24000',
        target_kind: 'external_local_ui',
        target_route: 'remote_desktop',
      },
      browserLocation,
    })).toEqual({
      kind: 'local_proxy',
      url: 'http://localhost:24000/pf/forward-1/',
      label: 'Local proxy',
    });

    expect(resolveWebServiceOpenRoute({
      forwardID: 'forward-1',
      localRuntime,
      desktopContext: {
        local_environment_id: 'ssh:devbox',
        renderer_storage_scope_id: 'ssh:devbox',
        target_kind: 'ssh_environment',
        target_route: 'remote_desktop',
        document_transport: 'desktop_private_bridge_v2',
      },
      browserLocation,
    }).kind).toBe('local_proxy');
  });

  it('uses a root-mounted private origin for an isolated Desktop window', () => {
    expect(resolveWebServiceOpenRoute({
      forwardID: 'forward-1',
      appPath: '/docs?tab=api#intro',
      localRuntime,
      desktopContext: {
        local_environment_id: 'ssh:devbox',
        renderer_storage_scope_id: 'ssh:devbox',
        target_kind: 'ssh_environment',
        target_route: 'remote_desktop',
        document_transport: 'desktop_private_bridge_v2',
      },
      browserLocation: new URL('http://127.0.0.1:43123/_redeven_proxy/env') as any,
      desktopWindowAvailable: true,
    })).toEqual({
      kind: 'local_proxy',
      url: 'http://pf-forward-1.localhost:43123/docs?tab=api#intro',
      label: 'Local proxy',
    });
  });

  it('uses the secure tunnel when the page is not in Local UI mode', () => {
    expect(resolveWebServiceOpenRoute({
      forwardID: 'forward-1',
      localRuntime: null,
      browserLocation: new URL('https://env-demo.example.invalid/_redeven_proxy/env') as any,
    })).toEqual({
      kind: 'e2ee_tunnel',
      forward_id: 'forward-1',
      label: 'Secure tunnel',
    });
  });

  it.each(['desktop', 'application'] as const)('keeps %s windows on the numeric private Flowersec origin', (presentation) => {
    expect(resolveWebServiceOpenRoute({
      forwardID: 'forward-1', appPath: '/_redeven_desktop/', localRuntime, presentation,
      desktopContext: {
        local_environment_id: 'ssh:devbox', renderer_storage_scope_id: 'ssh:devbox',
        target_kind: 'ssh_environment', target_route: 'remote_desktop',
        document_transport: 'desktop_private_bridge_v2',
      },
      browserLocation: new URL('http://127.0.0.1:43123/_redeven_proxy/env') as any,
      desktopWindowAvailable: true,
    })).toMatchObject({ kind: 'local_proxy', url: 'http://127.0.0.1:43123/pf/forward-1/_redeven_desktop/' });
  });
});

describe('web service metadata and template validation', () => {
  it('requires a clear service name and submits edited metadata', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const submit = vi.fn();
    const dispose = render(() => (
      <ForwardMetadataDialog
        open
        mode="edit"
        editorKey="pf-one"
        targetURL="http://localhost:3000"
        initialName="Original service"
        initialDescription="Original description"
        loading={false}
        onOpenChange={() => undefined}
        onSubmit={submit}
      />
    ), host);
    try {
      const target = host.querySelector<HTMLInputElement>('#web-service-metadata-target')!;
      expect(target.value).toBe('http://localhost:3000');
      target.value = 'localhost:4173';
      target.dispatchEvent(new InputEvent('input', { bubbles: true }));
      const name = host.querySelector<HTMLInputElement>('#web-service-metadata-name')!;
      expect(name.value).toBe('Original service');
      name.value = '';
      name.dispatchEvent(new InputEvent('input', { bubbles: true }));
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save changes')?.click();
      await flushPage();
      expect(submit).not.toHaveBeenCalled();
      expect(name.getAttribute('aria-invalid')).toBe('true');

      name.value = 'Team dashboard';
      name.dispatchEvent(new InputEvent('input', { bubbles: true }));
      const description = host.querySelector<HTMLTextAreaElement>('#web-service-metadata-description')!;
      description.value = 'Internal status and release dashboard';
      description.dispatchEvent(new InputEvent('input', { bubbles: true }));
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save changes')?.click();
      expect(submit).toHaveBeenCalledWith('localhost:4173', 'Team dashboard', 'Internal status and release dashboard', 'unified_proxy');
    } finally {
      dispose();
      host.remove();
    }
  });

  it('persists an explicit Desktop local access choice', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const submit = vi.fn();
    const dispose = render(() => (
      <ForwardMetadataDialog
        open
        mode="edit"
        editorKey="pf-local"
        initialName="Example Service"
        initialDescription=""
        initialAccessMode="unified_proxy"
        targetURL="http://127.0.0.1:3080"
        loading={false}
        onOpenChange={() => undefined}
        onSubmit={submit}
      />
    ), host);
    try {
      host.querySelector<HTMLButtonElement>('[data-access-mode="desktop_loopback"]')?.click();
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save changes')?.click();
      expect(submit).toHaveBeenCalledWith('http://127.0.0.1:3080', 'Example Service', '', 'desktop_loopback');
    } finally {
      dispose();
      host.remove();
    }
  });

  it('does not offer Desktop local compatibility for HTTPS services', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <ForwardMetadataDialog
        open
        mode="edit"
        editorKey="pf-https"
        initialName="Secure preview"
        initialDescription=""
        initialAccessMode="unified_proxy"
        targetURL="https://localhost:8443"
        loading={false}
        onOpenChange={() => undefined}
        onSubmit={() => undefined}
      />
    ), host);
    try {
      const loopback = host.querySelector<HTMLButtonElement>('[data-access-mode="desktop_loopback"]');
      expect(loopback?.disabled).toBe(true);
      expect(controlText(loopback)).toContain('only for HTTP services');
    } finally {
      dispose();
      host.remove();
    }
  });

  it('requires a supported loopback URL before saving service details', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const submit = vi.fn();
    const dispose = render(() => (
      <ForwardMetadataDialog
        open
        mode="edit"
        editorKey="pf-invalid-target"
        targetURL="http://localhost:3000"
        initialName="Local service"
        initialDescription=""
        loading={false}
        onOpenChange={() => undefined}
        onSubmit={submit}
      />
    ), host);
    try {
      const target = host.querySelector<HTMLInputElement>('#web-service-metadata-target')!;
      target.value = 'https://example.com';
      target.dispatchEvent(new InputEvent('input', { bubbles: true }));
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save changes')?.click();
      await flushPage();
      expect(submit).not.toHaveBeenCalled();
      expect(target.getAttribute('aria-invalid')).toBe('true');
      expect(controlText(host)).toContain('Available only inside this Environment');
    } finally {
      dispose();
      host.remove();
    }
  });

  it('validates each deployment with one authoritative draft validator', () => {
    const base = {
      name: 'Dashboard', description: '', version: '1.0.0', scheme: 'http' as const,
      path: '/', healthPath: '/healthz', containerPort: '3000', afterStartScript: '', openScript: '', outputMode: 'discard' as const, installScript: '',
      startScript: '', stopScript: '', uninstallScript: '', image: '', entrypoint: '',
      npmPackageName: '', npmPackageVersion: '', npmRegistryURL: 'https://registry.npmjs.org/', npmExecutable: '', npmAuthTokenParameter: '',
      command: '', environment: '', mainService: '', composeYAML: '',
    };
    expect(validateTemplateDraft({ ...base, kind: 'host' })).toMatchObject({ startScript: 'required' });
    expect(validateTemplateDraft({ ...base, kind: 'container', image: 'invalid image', containerPort: '70000' })).toMatchObject({ image: 'imageInvalid', containerPort: 'portInvalid' });
    expect(validateTemplateDraft({ ...base, kind: 'compose', mainService: 'bad service!', composeYAML: '' })).toMatchObject({ mainService: 'serviceNameInvalid', composeYAML: 'required' });
    expect(validateTemplateDraft({ ...base, kind: 'container', image: 'ghcr.io/acme/dashboard:1.0.0' })).toEqual({});
  });

  it('routes the container and image actions to their exact resource identities', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const openResource = vi.fn();
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-one', template_id: 'example-desktop-a',
          name: 'Example Desktop A', template_source: 'builtin', deployment: 'container',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('oci', '1'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'pf-one', runtime_port: 3000,
          container_resources: [
            { kind: 'container', engine: 'docker', view: 'containers', identity: 'container-id' },
            { kind: 'image', engine: 'docker', view: 'images', identity: 'lscr.io/example/desktop@sha256:abc' },
          ],
        }}
        busy={false}
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={openResource}
        onAction={() => undefined}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Containers')?.click();
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Images')?.click();
      expect(openResource).toHaveBeenNthCalledWith(1, expect.objectContaining({ view: 'containers', identity: 'container-id' }));
      expect(openResource).toHaveBeenNthCalledWith(2, expect.objectContaining({ view: 'images', identity: 'lscr.io/example/desktop@sha256:abc' }));
    } finally {
      dispose();
      host.remove();
    }
  });

  it('keeps Running and Open available when opening preparation or a previous operation failed', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const open = vi.fn();
    const dispose = render(() => <ManagedServiceRow
      service={{ service_id: 'mws-independent', template_id: 'generic-host', template_source: 'custom', workspace_ownership: 'user_selected', name: 'Independent service', deployment: 'host', workspace_path: '/workspace', release_status: releaseStatus('npm', '1.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'pf-independent', runtime_port: 3000,
        actions: { open: { available: true }, start: { available: false }, stop: { available: true }, restart: { available: true }, retry: { available: true } },
        opening: { state: 'error', error_code: 'HOST_OPEN_HOOK_FAILED' }, pending_changes: true,
        last_failure: { error_code: 'OPERATION_INTERRUPTED', message: 'Previous operation interrupted' },
      }} busy={false} canOpen canManage onOpen={open} onOpenResource={() => undefined} onAction={() => undefined} onLogs={() => undefined} onUninstall={() => undefined}
    />, host);
    try {
      expect(controlText(host)).toContain('Running');
      expect(controlText(host.querySelector('[data-testid="managed-service-status"]'))).toBe('Running');
      expect(controlText(host)).toContain('Changes pending');
      expect(controlText(host)).toContain('Apply and restart');
      const button = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((item) => controlText(item)?.trim() === 'Open');
      expect(button?.disabled).toBe(false);
      button?.click();
      expect(open).toHaveBeenCalledOnce();
    } finally { dispose(); host.remove(); }
  });

  it('shows opening progress inside the managed service action', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-opening', template_id: 'example-host',
          name: 'Example Service', template_source: 'builtin', deployment: 'host',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('npm', '1.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop',
          forward_id: 'pf-opening', runtime_port: 3000,
        }}
        busy
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={() => undefined}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      const openButton = host.querySelector<HTMLButtonElement>('[data-testid="managed-service-actions"] button');
      expect(openButton?.disabled).toBe(true);
      expect(openButton?.getAttribute('aria-busy')).toBe('true');
      expect(openButton?.querySelector('[data-testid="snake-loader"]')).not.toBeNull();
      expect(openButton?.querySelector('[data-testid="external-link-icon"]')).toBeNull();
    } finally {
      dispose();
      host.remove();
    }
  });

  it('keeps failed managed services concise and copies only structured diagnostics', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const retry = vi.fn();
    const copyFailure = vi.fn();
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-failed', template_id: 'example-container',
          name: 'Example Service', template_source: 'builtin', deployment: 'container',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('oci', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'error', primary_action: 'inspect',
          forward_id: 'pf-failed', runtime_port: 3000,
          actions: { start: { available: false }, stop: { available: false }, restart: { available: true }, retry: { available: true } },
          last_failure: { action: 'start', stage: 'starting', error_code: 'DATA_IDENTITY_MISSING', message: 'Raw backend message must not be shown.', operation_id: 'mop-failed', occurred_at_unix_ms: 1_777_777_777_000 },
        }}
        busy={false}
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={retry}
        onInspect={retry}
        onDiagnosticCopyFailure={copyFailure}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      const row = host.querySelector<HTMLElement>('[data-testid="managed-service-row"]')!;
      expect(controlText(row)).not.toContain('Raw backend message');
      expect(row.querySelector('[data-testid="managed-service-copy-failure"]')).toBeNull();
      expect(Array.from(row.querySelectorAll('button')).find((button) => controlText(button)?.trim() === 'Retry')).toBeUndefined();
      const review = Array.from(row.querySelectorAll<HTMLButtonElement>('[data-testid="managed-service-actions"] button')).find((button) => controlText(button)?.trim() === 'Details and diagnostics');
      review?.click(); expect(retry).toHaveBeenCalledOnce();
    } finally {
      dispose();
      host.remove();
    }
  });

  it('requires review for a missing workspace without exposing backend details', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const retry = vi.fn();
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-missing-workspace', template_id: 'example-host',
          name: 'Example Host', template_source: 'builtin', deployment: 'host',
          workspace_path: '/private/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('npm', '1.2.3'), desired_state: 'stopped', observed_state: 'error', primary_action: 'inspect',
          forward_id: 'pf-missing-workspace', runtime_port: 3000,
          actions: { start: { available: false }, stop: { available: false }, restart: { available: true }, retry: { available: true } },
          last_failure: { action: 'start', stage: 'failed', error_code: 'WORKSPACE_MISSING', message: 'stat /private/workspace: no such file or directory', operation_id: 'mop-missing-workspace' },
        }}
        busy={false}
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={retry}
        onInspect={retry}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      expect(controlText(host)).not.toContain('/private/workspace: no such file or directory');
      const button = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="managed-service-actions"] button')).find((button) => controlText(button)?.trim() === 'Details and diagnostics');
      button?.click(); expect(retry).toHaveBeenCalledOnce();
    } finally {
      dispose();
      host.remove();
    }
  });

  it('explains invalid npm Host layouts without exposing backend details', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-host-failed', template_id: 'example-host',
          name: 'Example Host', template_source: 'builtin', deployment: 'host',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('npm', '1.2.3'), desired_state: 'stopped', observed_state: 'error', primary_action: 'inspect',
          forward_id: 'pf-host-failed', runtime_port: 3000,
          actions: { start: { available: false }, stop: { available: false }, restart: { available: false }, retry: { available: true } },
          last_failure: { action: 'retry_install', stage: 'failed', error_code: 'DEPENDENCY_LAYOUT_INVALID', message: 'private runtime path detail' },
        }}
        busy={false}
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={() => undefined}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      expect(controlText(host)).not.toContain('private runtime path detail');
      expect(Array.from(host.querySelectorAll<HTMLButtonElement>('button')).some((button) => controlText(button)?.trim() === 'Details and diagnostics')).toBe(true);
    } finally {
      dispose();
      host.remove();
    }
  });

  it('replaces stale service status with contextual operation details', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-retry', template_id: 'example-container',
          name: 'Example Service', template_source: 'builtin', deployment: 'container',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('oci', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'error', primary_action: 'inspect',
          forward_id: 'pf-retry', runtime_port: 3000,
          actions: { start: { available: false, reason_code: 'OPERATION_ACTIVE' }, stop: { available: false, reason_code: 'OPERATION_ACTIVE' }, restart: { available: false, reason_code: 'OPERATION_ACTIVE' }, retry: { available: false, reason_code: 'OPERATION_ACTIVE' } },
        }}
        operation={{ operation_id: 'mop-retry', service_id: 'mws-retry', action: 'retry_install', state: 'running', stage: 'pulling', progress_current: 2, progress_total: 7, progress_detail: { schema_version: 2, stage_started_at_unix_ms: Date.now() - 2_000, updated_at_unix_ms: Date.now(), transfer: { phase: 'pulling', artifact_reference: 'ghcr.io/runzhliu/example-service:0.1.1-rc.2@sha256:reviewed', artifact_index: 1, artifact_total: 1, downloaded_bytes: 2_000, total_bytes: 5_000, bytes_per_second: 1_000, completed_layers: 2, total_layers: 5 } } }}
        busy={false}
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={() => undefined}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      const row = host.querySelector<HTMLElement>('[data-testid="managed-service-row"]')!;
      const progress = row.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!;
      expect(controlText(progress)).toContain('Pulling image');
      expect(row.querySelector('[data-testid="managed-operation-progress"]')).toBeNull();
      expect(controlText(row)).not.toContain('Error');
      expect(row.querySelector<HTMLButtonElement>('[data-testid="managed-service-primary"]')?.disabled).toBe(false);

      progress.click();
      expect(controlText(row.querySelector('[data-testid="managed-operation-header"]'))).toContain('2/7');
      const details = row.querySelector<HTMLElement>('[data-testid="managed-service-operation-details"]')!;
      expect(progress.getAttribute('aria-expanded')).toBe('true');
      expect(controlText(details)).toContain('ghcr.io/runzhliu/example-service');
      expect(controlText(details)).toContain('2.00 KB');
      expect(controlText(details)).toContain('5.00 KB');
      expect(controlText(details)).toContain('1.00 KB/s');
      expect(controlText(details)).toContain('2 / 5');
      expect(controlText(details)).toContain('2s');
      expect(details.querySelectorAll('[data-managed-operation-step]')).toHaveLength(8);
      expect(details.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('2000');
      expect(row.querySelector('[role="dialog"]')).toBeNull();
    } finally {
      dispose();
      host.remove();
    }
  });

  it('shows audited host package bytes without container-only layer fields', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-native', template_id: 'example-host',
          name: 'Example Service', template_source: 'builtin', deployment: 'host',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('npm', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'installing',
          forward_id: 'pf-native', runtime_port: 3000,
        }}
        operation={{
          operation_id: 'mop-native', service_id: 'mws-native', action: 'install', state: 'running', stage: 'downloading', progress_current: 2, progress_total: 7,
          progress_detail: {
            schema_version: 2,
            stage_started_at_unix_ms: Date.now() - 2_000,
            updated_at_unix_ms: Date.now(),
            transfer: {
              phase: 'downloading',
              artifact_reference: 'node-v24.19.0-darwin-arm64.tar.gz@sha256:reviewed',
              artifact_index: 1,
              artifact_total: 1,
              downloaded_bytes: 2_000,
              total_bytes: 5_000,
              bytes_per_second: 1_000,
            },
          },
        }}
        busy
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={() => undefined}
        onCancelOperation={() => undefined}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      const trigger = host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!;
      expect(controlText(trigger)).toContain('Downloading package');
      trigger.click();
      const details = host.querySelector<HTMLElement>('[data-testid="managed-service-operation-details"]')!;
      expect(controlText(details)).toContain('Software package');
      expect(controlText(details)).toContain('node-v24.19.0-darwin-arm64.tar.gz@sha256:reviewed');
      expect(controlText(details)).toContain('2.00 KB');
      expect(controlText(details)).toContain('5.00 KB');
      expect(controlText(details)).toContain('1.00 KB/s');
      expect(controlText(details)).not.toContain('Container image');
      expect(controlText(details)).not.toContain('Layers');
      expect(details.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('2000');
    } finally {
      dispose();
      host.remove();
    }
  });

  it('keeps elapsed time visible when a host install stage has no byte details', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-01T12:00:00Z'));
    const stageStartedAt = Date.now() - 3_000;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-native-install', template_id: 'example-host',
          name: 'Example Service', template_source: 'builtin', deployment: 'host',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('npm', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'installing',
          forward_id: 'pf-native-install', runtime_port: 3000,
        }}
        operation={{
          operation_id: 'mop-native-install', service_id: 'mws-native-install', action: 'install', state: 'running', stage: 'installing', progress_current: 4, progress_total: 7,
          progress_detail: { schema_version: 2, stage_started_at_unix_ms: stageStartedAt, updated_at_unix_ms: stageStartedAt },
        }}
        busy
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={() => undefined}
        onCancelOperation={() => undefined}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')?.click();
      const details = host.querySelector<HTMLElement>('[data-testid="managed-service-operation-details"]')!;
      expect(controlText(details)).toContain('No output yet.');
      expect(controlText(details)).toContain('3s');
      await vi.advanceTimersByTimeAsync(2_000);
      expect(controlText(details)).toContain('5s');
    } finally {
      dispose();
      host.remove();
      vi.useRealTimers();
    }
  });

  it('shows cached image facts and advances elapsed time during a silent registry check', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-31T12:00:00Z'));
    const stageStartedAt = Date.now() - 3_000;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <ManagedServiceRow
        service={{
          service_id: 'mws-cached', template_id: 'example-desktop-b',
          name: 'Example Desktop B', template_source: 'builtin', deployment: 'container',
          workspace_path: '/workspace', workspace_ownership: 'user_selected', release_status: releaseStatus('oci', '1'), desired_state: 'running', observed_state: 'installing',
          forward_id: 'pf-cached', runtime_port: 3000,
        }}
        operation={{
          operation_id: 'mop-cached', service_id: 'mws-cached', action: 'install', state: 'running', stage: 'pulling', progress_current: 2, progress_total: 7,
          progress_detail: {
            schema_version: 2,
            stage_started_at_unix_ms: stageStartedAt,
            updated_at_unix_ms: stageStartedAt,
            transfer: {
              phase: 'cached',
              artifact_reference: 'lscr.io/example/desktop@sha256:reviewed',
              artifact_index: 1,
              artifact_total: 1,
              completed_layers: 18,
              total_layers: 18,
            },
          },
        }}
        busy
        canOpen
        canManage
        onOpen={() => undefined}
        onOpenResource={() => undefined}
        onAction={() => undefined}
        onCancelOperation={() => undefined}
        onLogs={() => undefined}
        onUninstall={() => undefined}
      />
    ), host);
    try {
      host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')?.click();
      const details = host.querySelector<HTMLElement>('[data-testid="managed-service-operation-details"]')!;
      expect(controlText(details)).toContain('0 B');
      expect(controlText(details)).toContain('0 B/s');
      expect(controlText(details)).toContain('18 / 18');
      expect(controlText(details)).toContain('3s');

      await vi.advanceTimersByTimeAsync(2_000);
      expect(controlText(details)).toContain('5s');
    } finally {
      dispose();
      host.remove();
      vi.useRealTimers();
    }
  });
});

describe('EnvPortForwardsPage', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    envContextMocks.resourceCacheAccess = () => ({ phase: 'ready' as const, generation: 0, scope: '' });
    vi.restoreAllMocks();
    notificationMocks.success.mockReset();
    notificationMocks.error.mockReset();
    clipboardMocks.writeText.mockReset();
    clipboardMocks.writeText.mockResolvedValue(undefined);
    controlplaneMocks.getLocalRuntime.mockReset();
    controlplaneMocks.getLocalRuntime.mockResolvedValue(localRuntime);
    controlplaneMocks.getEnvPublicIDFromSession.mockReset();
    controlplaneMocks.getEnvPublicIDFromSession.mockReturnValue('env_demo');
    controlplaneMocks.mintEnvEntryTicketForApp.mockReset();
    controlplaneMocks.mintEnvEntryTicketForApp.mockResolvedValue('entry-ticket');
    desktopContextMocks.readDesktopSessionContextSnapshot.mockReset();
    desktopContextMocks.readDesktopSessionContextSnapshot.mockReturnValue({
      local_environment_id: 'local',
      renderer_storage_scope_id: 'local',
      target_kind: 'local_environment',
      target_route: 'local_host',
    });
    sandboxWindowRegistryMocks.registerSandboxWindow.mockReset();
    containerNavigationMocks.request.mockReset();
    envContextMocks.goActivity.mockReset();
    envContextMocks.env = Object.assign(
      () => ({ permissions: { can_read: true, can_write: true, can_execute: true } }),
      { state: 'ready', loading: false, error: null },
    );
    localApiMocks.fetchLocalApiJSON.mockReset();
    localApiMocks.fetchLocalApi.mockReset();
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/forwards') {
        return {
          forwards: [
            {
              forward_id: 'forward-1',
              target_url: 'http://localhost:3000',
              name: 'Demo Forward',
              description: 'Browser preview',
              health_path: '/healthz',
              insecure_skip_verify: false,
              created_at_unix_ms: 1,
              updated_at_unix_ms: 1,
              last_opened_at_unix_ms: 1,
              health: {
                status: 'unknown',
                last_checked_at_unix_ms: 0,
                latency_ms: 0,
                last_error: '',
              },
            },
          ],
        };
      }
      if (url === '/_redeven_proxy/api/forwards/forward-1/touch') {
        return { forward_id: 'forward-1' };
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });

    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('restores saved services on remount while the network is pending', async () => {
    envContextMocks.resourceCacheAccess = () => ({ phase: 'ready' as const, generation: 0, scope: 'web-services-remount' });
    let dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      expect(controlText(host)).toContain('Demo Forward');
      dispose();
      localApiMocks.fetchLocalApiJSON.mockReturnValue(new Promise(() => {}));
      dispose = render(() => <EnvPortForwardsPage />, host);
      await flushPage();
      expect(controlText(host)).toContain('Demo Forward');
      expect(host.querySelector('[data-testid="web-services-initial-loading"]')).toBeNull();
    } finally { dispose(); }
  });

  it('loads current saved configuration before editing a cached service', async () => {
    envContextMocks.resourceCacheAccess = () => ({ phase: 'ready' as const, generation: 0, scope: 'web-edit-current' });
    let dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      dispose();
      const refresh = deferred<{ forwards: any[] }>();
      localApiMocks.fetchLocalApiJSON.mockImplementation((url: string) => url.endsWith('/forwards') ? refresh.promise : Promise.resolve({ services: [], templates: [] }));
      dispose = render(() => <EnvPortForwardsPage />, host); await flushPage();
      host.querySelector<HTMLButtonElement>('button[aria-label="Demo Forward: Edit service details"]')!.click(); await flushPage();
      expect(document.querySelector('#web-service-metadata-target')).toBeNull();
      refresh.resolve({ forwards: [{ forward_id: 'forward-1', name: 'Demo Forward', description: '', target_url: 'http://localhost:3000/current?token=current-value', health: { status: 'unknown' } }] });
      await flushPage();
      expect(document.querySelector<HTMLInputElement>('#web-service-metadata-target')?.value).toContain('?token=current-value');
    } finally { dispose(); }
  });

  it('shows matching list rows immediately and retains the toolbar through initial loading', async () => {
    vi.useFakeTimers();
    const forwardsRequest = deferred<{ forwards: any[] }>();
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/forwards') return forwardsRequest.promise;
      throw new Error(`Unexpected local API call: ${url}`);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);

    try {
      await flushMicrotasks();
      const listRegion = host.querySelector('[data-testid="web-services-list-region"]');
      expect(listRegion?.querySelector('.redeven-loading-curtain')).toBeNull();
      expect(host.querySelector('[data-testid="web-services-initial-loading"]')).not.toBeNull();
      expect(host.querySelectorAll('[data-testid="web-services-initial-loading"] .web-service-row')).toHaveLength(3);
      const toolbar = host.querySelector('[data-testid="web-services-toolbar-actions"]');
      const search = toolbar?.querySelector('input');
      expect(search).toBeTruthy();

      forwardsRequest.resolve({ forwards: [] });
      await flushMicrotasks();
      expect(host.querySelector('[data-testid="web-services-initial-loading"]')).toBeNull();
      expect(controlText(host)).toContain('No web services yet');
      expect(host.querySelector('[data-testid="web-services-toolbar-actions"]')).toBe(toolbar);
      expect(toolbar?.querySelector('input')).toBe(search);
    } finally {
      dispose();
      vi.useRealTimers();
    }
  });

  it('keeps cards and search state mounted while refreshing web services', async () => {
    let readPage = (): Readonly<Record<string, unknown>> | undefined => undefined;
    render(() => <EnvPortForwardsPage registerPageContext={read => { readPage = read; }} />, host);
    await flushPage();

    const currentCard = host.querySelector('[data-testid="port-forward-row"]');
    const searchInput = host.querySelector('input[placeholder^="Search services"]') as HTMLInputElement | null;
    expect(searchInput).toBeTruthy();
    if (searchInput) {
      searchInput.value = 'Demo';
      searchInput.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'Demo' }));
    }
    expect(readPage()).toMatchObject({ view: 'active', query: 'Demo' });
    expect(readPage()).not.toHaveProperty('forwards');
    const forwardsRequest = deferred<{ forwards: any[] }>();
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/forwards') return forwardsRequest.promise;
      throw new Error(`Unexpected local API call: ${url}`);
    });

    const refreshButton = host.querySelector('button[aria-label="Refresh"]') as HTMLButtonElement | null;
    expect(refreshButton).toBeTruthy();
    refreshButton?.click();
    await flushMicrotasks();

    expect(host.querySelector('[data-testid="port-forward-row"]')).toBe(currentCard);
    expect(host.querySelector('input[placeholder^="Search services"]')).toBe(searchInput);
    expect(searchInput?.value).toBe('Demo');
    expect(host.querySelector('[data-testid="web-services-list-region"]')?.getAttribute('aria-busy')).toBe('true');
    expect(refreshButton?.getAttribute('aria-busy')).toBe('true');
    expect(refreshButton?.querySelector('[data-testid="refresh-icon"]')?.className).toContain('animate-spin');
    expect(host.querySelector('[data-testid="web-services-initial-loading"]')).toBeNull();
    expect(host.querySelector('[data-testid="web-services-list-region"] .redeven-loading-curtain')).toBeNull();

    forwardsRequest.resolve({
      forwards: [
        {
          forward_id: 'forward-2',
          target_url: 'http://localhost:4000',
          name: 'Demo Forward Updated',
          description: 'Updated browser preview',
          health_path: '/healthz',
          insecure_skip_verify: false,
          created_at_unix_ms: 2,
          updated_at_unix_ms: 2,
          last_opened_at_unix_ms: 2,
          health: {
            status: 'healthy',
            last_checked_at_unix_ms: 2,
            latency_ms: 8,
            last_error: '',
          },
        },
      ],
    });
    await flushPage();

    expect(controlText(host)).toContain('Demo Forward Updated');
    expect(searchInput?.value).toBe('Demo');
    expect(host.querySelector('[data-testid="web-services-list-region"]')?.getAttribute('aria-busy')).toBeNull();
    expect(refreshButton?.getAttribute('aria-busy')).toBeNull();
    expect(refreshButton?.querySelector('[data-testid="refresh-icon"]')?.className).not.toContain('animate-spin');
  });

  it('keeps the empty state mounted while refreshing web services', async () => {
    localApiMocks.fetchLocalApiJSON.mockResolvedValue({ forwards: [] });
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const emptyTitle = Array.from(host.querySelectorAll('h3')).find((element) => controlText(element) === 'No web services yet');
    expect(emptyTitle).toBeTruthy();
    const forwardsRequest = deferred<{ forwards: any[] }>();
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/forwards') return forwardsRequest.promise;
      throw new Error(`Unexpected local API call: ${url}`);
    });

    const refreshButton = host.querySelector('button[aria-label="Refresh"]') as HTMLButtonElement | null;
    refreshButton?.click();
    await flushMicrotasks();

    expect(emptyTitle ? host.contains(emptyTitle) : false).toBe(true);
    expect(host.querySelector('[data-testid="web-services-initial-loading"]')).toBeNull();

    forwardsRequest.resolve({ forwards: [] });
    await flushPage();
    expect(controlText(host)).toContain('No web services yet');
  });

  it('keeps page content visible while the initiating service row reports opening progress', async () => {
    const runtimeRequest = deferred<typeof localRuntime>();
    controlplaneMocks.getLocalRuntime.mockReturnValue(runtimeRequest.promise);
    const assign = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close: vi.fn() } as unknown as Window);
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const openButton = host.querySelector<HTMLButtonElement>('[data-testid="port-forward-row"] button');
    openButton?.click();
    await flushMicrotasks();

    expect(host.querySelector('.redeven-loading-curtain')).toBeNull();
    expect(host.querySelector('[data-testid="port-forward-row"]')).not.toBeNull();
    expect(openButton?.disabled).toBe(true);
    expect(openButton?.getAttribute('aria-busy')).toBe('true');
    expect(openButton?.querySelector('[data-testid="snake-loader"]')).not.toBeNull();

    runtimeRequest.resolve(localRuntime);
    await waitForAssertion(() => {
      expect(assign).toHaveBeenCalledWith('https://localhost/pf/forward-1/');
    });
  });

  it('uses one neutral collection surface instead of nested service panels', async () => {
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const header = host.querySelector('[data-testid="web-services-panel"]') as HTMLDivElement | null;
    const list = host.querySelector('[data-testid="unified-web-services-list"]') as HTMLDivElement | null;
    const row = host.querySelector('[data-testid="port-forward-row"]') as HTMLDivElement | null;

    expect(header?.className).toContain('web-services-header');
    expect(list?.className).toContain('redeven-surface-panel');
    expect(row?.className).not.toContain('redeven-surface-panel');
  });

  it('keeps the primary Add Service action at the far right', async () => {
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const templates = host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]');
    const actions = templates?.parentElement?.querySelectorAll<HTMLButtonElement>(':scope > button');
    expect(templates).toBeTruthy();
    expect(controlText(actions?.item((actions?.length ?? 1) - 1))).toContain('Add Service');
  });

  it('keeps the address launcher on the full content axis and lets its input shell fill the row', async () => {
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const form = host.querySelector<HTMLElement>('[data-testid="web-service-address-form"]');
    const inputShell = host.querySelector<HTMLElement>('[data-testid="web-service-address-input-shell"]');

    expect(form?.className).toContain('w-full');
    expect(form?.className).not.toContain('max-w-3xl');
    expect(inputShell?.className).toContain('flex-1');
  });

  it('keeps the header limited to identity and actions and places the address icon in the input', async () => {
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const header = host.querySelector<HTMLElement>('header[data-testid="web-services-panel"]');
    const inputShell = host.querySelector<HTMLElement>('[data-testid="web-service-address-input-shell"]');

    expect(header?.className).not.toContain('flex-wrap');
    expect(controlText(header?.querySelector('h1'))).toBe('Web Services');
    expect(header?.querySelector('p')).toBeNull();
    expect(host.querySelector('#web-service-address-label')).toBeNull();
    expect(inputShell?.className).toContain('relative');
    expect(host.querySelector<HTMLInputElement>('[data-testid="web-service-address-input"]')?.className).toContain('pl-10');
  });

  it('focuses the address launcher and keeps its arrow action available before an address is entered', async () => {
    render(() => <EnvPortForwardsPage />, host);
    // The activation handler focuses the input on the next animation frame.
    await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));

    const input = host.querySelector<HTMLInputElement>('[data-testid="web-service-address-input"]');
    const shell = host.querySelector<HTMLElement>('[data-testid="web-service-address-input-shell"]');
    const openButton = host.querySelector<HTMLButtonElement>('[data-testid="web-service-address-open"]');
    expect(document.activeElement).toBe(input);
    expect(shell?.contains(openButton)).toBe(true);
    expect(openButton?.disabled).toBe(false);
    expect(controlText(openButton)?.trim()).toBe('');
    expect(openButton?.className).toContain('text-foreground/80');
    expect(openButton?.className).toContain('hover:text-foreground');
  });

  it('shows a managed Example Service card without duplicating its protected forward', async () => {
    envContextMocks.env = Object.assign(
      () => ({ name: 'Build host', permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true } }),
      { state: 'ready', loading: false, error: null },
    );
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [{ service_id: 'mws-1', template_id: 'example-host', name: 'Example Service · Host', deployment: 'host', workspace_path: '/workspace', release_status: releaseStatus('npm', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-forward', runtime_port: 3080 }] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [{ forward_id: 'managed-forward', target_url: 'http://127.0.0.1:3080', name: 'Example Service', description: 'Managed by Redeven', health: { status: 'healthy', last_checked_at_unix_ms: 1, latency_ms: 2, last_error: '' }, created_at_unix_ms: 1, updated_at_unix_ms: 1, last_opened_at_unix_ms: 0 }] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    expect(host.querySelectorAll('[data-testid="managed-service-row"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-testid="port-forward-row"]')).toHaveLength(0);
    expect(controlText(host)).toContain('Example Service');
    expect(controlText(host)).toContain('Running');
  });

  it('hands a managed image destination to the single Containers navigation channel', async () => {
    const imageIdentity = 'lscr.io/example/desktop@sha256:abcdef';
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [{
        service_id: 'mws-desktop', template_id: 'example-desktop-a',
        name: 'Example Desktop A', deployment: 'container', workspace_path: '/workspace', release_status: releaseStatus('oci', '654ea8e3-ls177'),
        desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-forward', runtime_port: 3000,
        container_resources: [{ kind: 'image', engine: 'docker', view: 'images', identity: imageIdentity }],
      }] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [{ forward_id: 'managed-forward', target_url: 'http://127.0.0.1:3000' }] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-row"]')).toBeTruthy());
    const imageAction = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="managed-service-row"] button'))
      .find((button) => controlText(button)?.trim() === 'Images');
    imageAction?.click();

    expect(containerNavigationMocks.request).toHaveBeenCalledWith({
      engine: 'docker', endpointID: undefined, view: 'images', identity: imageIdentity,
    });
    expect(envContextMocks.goActivity).toHaveBeenCalledWith('containers');
  });

  it('opens a managed service through a route-safe browser session', async () => {
    const service = {
      service_id: 'mws-legacy',
      template_id: 'example-desktop-a',
      name: 'Example Desktop A',
      description: 'Managed desktop',
      template_source: 'builtin',
      deployment: 'container',
      workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-desktop-a',
      release_status: releaseStatus('oci', '654ea8e3-ls177'),
      desired_state: 'running',
      observed_state: 'running', primary_action: 'stop',
      actions: { open: { available: true } },
      forward_id: 'pf_legacy_managed_service',
      runtime_port: 54945,
    };
    const assign = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close: vi.fn() } as unknown as Window);
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') {
        return { forwards: [{ forward_id: service.forward_id, target_url: 'http://127.0.0.1:54945', name: service.name, description: 'Managed by Redeven' }] };
      }
      if (url === '/_redeven_proxy/api/managed-web-services/mws-legacy/open-session' && init?.method === 'POST') {
        return {
          state: 'ready',
          forward: { forward_id: 'pf-route-safe-alias', target_url: 'http://127.0.0.1:54945' },
          app_path: '/session?token=private-value',
        };
      }
      if (url === '/_redeven_proxy/api/forwards/pf-route-safe-alias/touch') return { forward_id: 'pf-route-safe-alias' };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-row"]')).toBeTruthy());
    const openButton = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="managed-service-row"] button'))
      .find((button) => controlText(button)?.trim() === 'Open');
    openButton?.click();

    await waitForAssertion(() => {
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/managed-web-services/mws-legacy/open-session', expect.objectContaining({ method: 'POST', body: expect.stringContaining('request_id') }));
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/forwards/pf-route-safe-alias/touch', { method: 'POST', headers: undefined, sessionBound: true });
      expect(assign).toHaveBeenCalledWith('https://localhost/pf/pf-route-safe-alias/session?token=private-value');
    });
  });

  it('joins an explicit service operation and opens it in the original browser window', async () => {
    const service = {
      service_id: 'mws-stale-runtime', template_id: 'example-host',
      name: 'Example Host', template_source: 'builtin', deployment: 'host', workspace_path: '/workspace',
      release_status: releaseStatus('npm', '1.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', actions: { open: { available: true } },
      forward_id: 'pf-stale-runtime', runtime_port: 3080,
    };
    const assign = vi.fn();
    const close = vi.fn();
    const openWindow = vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close } as unknown as Window);
    let openSessionCalls = 0;
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-stale-runtime/open-session' && init?.method === 'POST') {
        openSessionCalls += 1;
        if (openSessionCalls === 1) {
          return {
            state: 'preparing',
            operation: { operation_id: 'mop-prepare-open', service_id: service.service_id, action: 'restart', state: 'pending', stage: 'stopping', progress_current: 0, progress_total: 4 },
          };
        }
        return { state: 'ready', forward: { forward_id: service.forward_id, target_url: 'http://127.0.0.1:3080' }, app_path: '/?token=current-template' };
      }
      if (url === '/_redeven_proxy/api/forwards/pf-stale-runtime/touch') return { forward_id: service.forward_id };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(new ReadableStream({
      start(controller) {
        streamController = controller;
      },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-row"]')).toBeTruthy());
    Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="managed-service-row"] button'))
      .find((button) => controlText(button)?.trim() === 'Open')?.click();

    await waitForAssertion(() => expect(controlText(host)).toContain('Stopping'));
    expect(openWindow).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
    streamController?.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-prepare-open', service_id: service.service_id, action: 'restart', state: 'succeeded', stage: 'completed', progress_current: 4, progress_total: 4 })}\n\n`));
    streamController?.close();

    await waitForAssertion(() => expect(assign).toHaveBeenCalledWith('https://localhost/pf/pf-stale-runtime/?token=current-template'));
    expect(openSessionCalls).toBe(2);
    expect(openWindow).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it('matches installed templates exactly and reuses the managed-service open flow', async () => {
    const templates = [
      {
        template_id: 'example-host', service_family_id: 'example-host', name: 'Example Service · Host', description: 'Host deployment',
        source: 'custom', deployment: 'host', revision: 1,
        duplicateable: true, editable: false, available: true, recommended_release: recommendedRelease('npm', '0.1.1-rc.2'), developer_preview: true,
        default_workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-host', deployments: [{ deployment: 'host', available: true }], workspace_roots: [],
      },
      {
        template_id: 'example-container', service_family_id: 'example-container', name: 'Example Service · Container', description: 'Container deployment',
        source: 'custom', deployment: 'container', revision: 1,
        duplicateable: true, editable: false, available: true, recommended_release: recommendedRelease('oci', '0.1.1-rc.2'), developer_preview: true,
        default_workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-container', deployments: [{ deployment: 'container', available: true }], workspace_roots: [],
      },
    ];
    const service = {
      service_id: 'mws-container', template_id: 'example-container',
      name: 'Example Service · Container', template_source: 'custom', deployment: 'container', workspace_path: templates[1].default_workspace_path,
      release_status: releaseStatus('oci', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'pf-container', runtime_port: 3080,
      access_mode: 'unified_proxy',
    };
    const assign = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close: vi.fn() } as unknown as Window);
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [{ forward_id: service.forward_id, target_url: 'http://127.0.0.1:3080', access_mode: 'unified_proxy' }] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-container/open-session' && init?.method === 'POST') return { state: 'ready', forward: { forward_id: service.forward_id, target_url: 'http://127.0.0.1:3080' }, app_path: '/' };
      if (url === '/_redeven_proxy/api/forwards/pf-container/touch') return { forward_id: service.forward_id };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();

    const hostRow = host.querySelector<HTMLElement>('[data-template-id="example-host"]');
    expect(hostRow?.getAttribute('data-template-state')).toBe('available');
    expect(host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.disabled).toBe(false);

    Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((button) => controlText(button)?.includes('Container templates'))?.click();
    await vi.waitFor(() => expect(host.querySelector('[data-testid="service-template-category-content"]')?.getAttribute('data-template-category')).toBe('container'));
    await flushPage();
    const containerRow = host.querySelector<HTMLElement>('[data-template-id="example-container"]');
    expect(containerRow?.getAttribute('data-template-state')).toBe('installed');
    expect(host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.disabled).toBe(true);

    const openFromTemplate = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="env-app-drawer-mock"] button'))
      .find((button) => button.title === 'Open');
    expect(openFromTemplate?.disabled).toBe(false);
    openFromTemplate?.click();

    await waitForAssertion(() => expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/managed-web-services/mws-container/open-session', expect.objectContaining({ method: 'POST', body: expect.stringContaining('request_id') })));
    await waitForAssertion(() => expect(assign).toHaveBeenCalledWith('https://localhost/pf/pf-container/'));
  });

  it('keeps service discovery and managed actions in one compact visual frame', async () => {
    envContextMocks.env = Object.assign(
      () => ({ permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true } }),
      { state: 'ready', loading: false, error: null },
    );
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [{ service_id: 'mws-1', template_id: 'example-desktop-a', name: 'Example Desktop A', description: 'Managed desktop', template_source: 'builtin', deployment: 'container', workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-desktop-a', release_status: releaseStatus('oci', '654ea8e3-ls177'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'pf-managed', runtime_port: 54945 }] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [{ forward_id: 'pf-managed', target_url: 'http://127.0.0.1:54945', name: 'Desktop Service', description: 'Managed by Redeven' }] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-row"]')).toBeTruthy());

    const collection = host.querySelector<HTMLElement>('[data-testid="web-services-collection"]');
    const search = host.querySelector<HTMLElement>('[data-testid="web-services-search"]');
    const toolbarActions = host.querySelector<HTMLElement>('[data-testid="web-services-toolbar-actions"]');
    const refresh = host.querySelector<HTMLElement>('[data-testid="web-services-refresh"]');
    const list = host.querySelector<HTMLElement>('[data-testid="unified-web-services-list"]');
    const row = host.querySelector<HTMLElement>('[data-testid="managed-service-row"]');
    const workspace = host.querySelector<HTMLElement>('[data-testid="managed-service-workspace"]');
    const actions = host.querySelector<HTMLElement>('[data-testid="managed-service-actions"]');

    expect(collection?.parentElement?.className).toContain('web-services-content');
    expect(collection?.contains(search ?? null)).toBe(true);
    expect(collection?.contains(list ?? null)).toBe(true);
    expect(toolbarActions?.contains(refresh ?? null)).toBe(true);
    expect(host.querySelector('[data-testid="web-services-panel"]')?.contains(refresh ?? null)).toBe(false);
    expect(row?.className).not.toContain('bg-[var(--redeven-status-success-soft)]');
    expect(actions?.querySelector('[data-testid="managed-service-more"]')).toBeTruthy();
    expect(row?.querySelector('[data-template-kind="container"]')).toBeTruthy();
    expect(controlText(workspace)).not.toContain('/');
  });

  it('shows managed service status and read actions without lifecycle permission', async () => {
    envContextMocks.env = Object.assign(
      () => ({ permissions: { can_read: true, can_write: false, can_execute: false } }),
      { state: 'ready', loading: false, error: null },
    );
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [{ service_id: 'mws-readonly', template_id: 'example-host', name: 'Example Service · Host', deployment: 'host', workspace_path: '/workspace', release_status: releaseStatus('npm', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-forward', runtime_port: 3080, actions: { start: { available: false }, stop: { available: true }, restart: { available: true }, retry: { available: false } } }] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-row"]')).toBeTruthy());

    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="managed-service-row"] button'));
    const open = buttons.find((button) => controlText(button)?.trim() === 'Open');
    expect(open?.getAttribute('aria-disabled')).toBe('true');
    open?.click();
    expect(localApiMocks.fetchLocalApiJSON.mock.calls.some(([url]) => String(url).endsWith('/open-session'))).toBe(false);
    expect(buttons.find((button) => controlText(button)?.trim() === 'Stop')?.disabled).toBe(true);
    expect(buttons.find((button) => button.title === 'View logs')?.disabled).toBe(false);
    expect(buttons.find((button) => button.title === 'Uninstall')?.disabled).toBe(true);
  });

  it('disables Docker deployment when the runtime reports it unavailable', async () => {
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [{ template_id: 'example-host', service_family_id: 'example-service', name: 'Example Service · Host', description: 'Host deployment', source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: false, available: true, recommended_release: recommendedRelease('npm', '0.1.1-rc.2'), developer_preview: true, deployments: [{ deployment: 'host', available: true }], workspace_roots: [{ id: 'home', label: 'Home', path: '/workspace' }] }, { template_id: 'example-container', service_family_id: 'example-service', name: 'Example Service · Container', description: 'Container deployment', source: 'custom', deployment: 'container', revision: 1, duplicateable: true, editable: false, available: false, reason_code: 'DOCKER_UNAVAILABLE', recommended_release: recommendedRelease('oci', '0.1.1-rc.2'), developer_preview: true, deployments: [{ deployment: 'container', available: false, reason_code: 'DOCKER_UNAVAILABLE' }], workspace_roots: [{ id: 'home', label: 'Home', path: '/workspace' }] }] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    const containerTab = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]')).find((button) => controlText(button)?.trim().startsWith('Container templates'));
    containerTab?.click();
    await vi.waitFor(() => expect(host.querySelector('[data-testid="service-template-category-content"]')?.getAttribute('data-template-category')).toBe('container'));
    await flushPage();
    const containerCard = document.querySelector('[data-template-id="example-container"]');
    const containerDetails = document.querySelector('[data-testid="service-template-details"][data-template-id="example-container"]');
    expect(containerCard).toBeTruthy();
    expect(containerDetails?.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.disabled).toBe(true);
    expect(controlText(containerDetails)).toContain('Docker is unavailable');
    expect(controlText(containerCard)).toContain('Container deployment');
    expect(containerCard?.className).not.toContain('opacity');
  });

  it('presents the catalog as grouped service identities without a catalog footer', async () => {
    const template = { template_id: 'example-host', service_family_id: 'example-service', name: 'Example Service · Host', description: 'Host deployment', source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: false, available: true, recommended_release: recommendedRelease('npm', '0.1.1-rc.2'), developer_preview: true, deployments: [{ deployment: 'host', available: true }], workspace_roots: [{ id: 'home', label: 'Home', path: '/workspace' }] };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [template] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();

    const drawer = host.querySelector<HTMLElement>('[data-testid="env-app-drawer-mock"]')!;
    expect(drawer.querySelectorAll('[data-testid="service-template-group"]')).toHaveLength(1);
    expect(controlText(drawer)).toContain('Custom');
    expect(controlText(drawer)).toContain('Host deployment');
    expect(drawer.querySelector('[data-template-kind="host"]')).toBeTruthy();
    expect(controlText(drawer)).toContain('Ready to deploy');
    expect(Array.from(drawer.querySelectorAll<HTMLButtonElement>('button')).some((button) => controlText(button)?.trim() === 'Cancel')).toBe(false);

    const newHostTemplate = Array.from(drawer.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => controlText(button)?.trim() === 'New host template');
    newHostTemplate?.click();
    await flushPage();
    expect(controlText(drawer.querySelector('h2'))).toBe('New service template');
    expect(controlText(drawer)).toContain('Install script');
    expect(controlText(drawer.querySelector('[data-testid="host-lifecycle-plan-pending"]'))).toContain('Save the template to let the Runtime validate and publish its read-only execution plan.');
    expect(controlText(drawer)).toContain('Save template');
    expect(drawer.querySelector<HTMLInputElement>('[data-template-field="name"]')?.placeholder).toBe('Team dashboard');
    expect(drawer.querySelector<HTMLTextAreaElement>('[data-template-field="startScript"]')?.placeholder).toContain('REDEVEN_SERVICE_PORT');
    expect(drawer.querySelector('label[for="template-editor-name"]')?.textContent).toContain('*');
    expect(drawer.querySelector('label[for="template-editor-start-script"]')?.textContent).toContain('*');

    const startScript = drawer.querySelector<HTMLTextAreaElement>('[data-template-field="startScript"]')!;
    startScript.value = '';
    startScript.dispatchEvent(new InputEvent('input', { bubbles: true }));

    Array.from(drawer.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save template')?.click();
    await flushPage();
    expect(drawer.querySelector('[data-template-field="name"]')?.getAttribute('aria-invalid')).toBe('true');
    expect(drawer.querySelector('[data-template-field="startScript"]')?.getAttribute('aria-invalid')).toBe('true');
  });

  it.each(['host', 'container', 'compose'] as const)('saves new %s templates with the published Runtime write schema', async (kind) => {
    let submitted: {spec: {schema_version: number; kind: string}} | undefined;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return {templates: []};
      if (url === '/_redeven_proxy/api/managed-web-services') return {services: []};
      if (url === '/_redeven_proxy/api/forwards') return {forwards: []};
      if (url === '/_redeven_proxy/api/managed-web-service-templates' && init?.method === 'POST') {
        submitted = JSON.parse(String(init.body));
        return {template_id: 'tmpl-created'};
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
    await flushPage();
    const label = {host: 'New host template', container: 'New container template', compose: 'New Compose template'}[kind];
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === label)!.click();
    await flushPage();
    const fill = (field: string, value: string) => {
      const input = host.querySelector<HTMLInputElement>(`[data-template-field="${field}"]`)!;
      input.value = value;
      input.dispatchEvent(new InputEvent('input', {bubbles: true}));
    };
    fill('name', `My ${kind} service`);
    if (kind === 'container') fill('image', 'example/service:1');
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'Save template')!.click();
    await waitForAssertion(() => expect(submitted).toBeDefined());
    expect(submitted?.spec.kind).toBe(kind);
    expect(submitted?.spec.schema_version).toBe(templateSpecSchema.properties.schema_version.const);
    await waitForAssertion(() => expect(notificationMocks.success).toHaveBeenCalled());
  });

  it('uses a space-free recommended workspace and preserves a custom path with spaces', async () => {
    const template = {
      template_id: 'example-host', service_family_id: 'example-service', name: 'Example Service · Host', description: 'Host deployment',
      source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: false, available: true, recommended_release: recommendedRelease('npm', '0.1.1-rc.2'), developer_preview: true,
      deployments: [{ deployment: 'host', available: true }],
      default_workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-service',
      workspace_roots: [{ id: 'home', label: 'Home', path: '/Users/demo' }],
    };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [template] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.click();
    await flushPage();

    const installSurface = host.querySelector<HTMLElement>('[data-testid="managed-install-form"]');
    expect(installSurface).toBeTruthy();
    expect(controlText(installSurface)).not.toContain('Versions are read directly');
    expect(controlText(installSurface)).not.toContain('Choose the directory this service can access.');
    expect(controlText(installSurface)).not.toContain('Host deployment');
    expect(controlText(installSurface)?.split('0.1.1-rc.2')).toHaveLength(2);
    expect(installSurface?.querySelector<HTMLDetailsElement>('[data-testid="managed-install-options"]')?.open).toBe(false);

    const workspace = host.querySelector<HTMLElement>('[data-testid="managed-workspace-path"]');
    expect(workspace?.dataset.path).toBe(template.default_workspace_path);
    expect(workspace?.dataset.path).not.toBe(template.workspace_roots[0]?.path);

    host.querySelector<HTMLButtonElement>('[data-testid="managed-workspace-picker-trigger"]')?.click();
    await flushPage();
    expect(host.querySelector('[data-testid="managed-workspace-picker-mock"]')?.getAttribute('data-initial-path')).toBe('/Users/demo');
    expect(controlText(host)).toContain('This directory will be created when deployment begins.');
    host.querySelector<HTMLButtonElement>('[data-testid="managed-workspace-picker-mock"] button')?.click();
    await flushPage();
    expect(workspace?.dataset.path).toBe('/Users/demo/Projects/Focused App');
    expect(controlText(host)).toContain('The service can read and modify the selected folder.');

    const restore = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.includes('Restore recommended workspace'));
    restore?.click();
    await flushPage();
    expect(workspace?.dataset.path).toBe(template.default_workspace_path);
  });

  it('presents template notices as the only install acknowledgement and keeps release risks advisory', async () => {
    const notice = {
      id: 'interactive-desktop-root-and-network',
      revision: 1,
      severity: 'warning',
      acknowledgement_required: true,
    };
    const templates = [
      {
        template_id: 'example-desktop-a', service_family_id: 'example-desktop-a', name: 'Unlocalized Ubuntu desktop', description: 'Unlocalized Ubuntu description',
        localizations: { 'en-US': { name: 'Example Desktop A', description: 'An example managed desktop.', notices: { 'interactive-desktop-root-and-network': { title: 'Container root access and outbound network', description: 'Only share this service with trusted users.' } } } },
        source: 'custom', deployment: 'container', revision: 1, duplicateable: false, editable: false, available: true,
        recommended_release: recommendedRelease('oci', '654ea8e3-ls177'), developer_preview: false, notices: [notice], deployments: [{ deployment: 'container', available: true }],
        default_workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-desktop-a', workspace_roots: [{ id: 'home', label: 'Home', path: '/Users/demo' }],
        effective_spec: {
          schema_version: 4, kind: 'container', endpoint: { scheme: 'http', container_port: 3000, path: '/', health_path: '/', startup_timeout_sec: 180 },
          container: { image: 'lscr.io/example/desktop@sha256:ubuntu', environment: { PUID: '${REDEVEN_RUNTIME_UID}' }, mounts: [{ type: 'workspace', target: '/workspace' }, { type: 'volume', source: 'config', target: '/config' }], restart_policy: 'no', network_mode: 'bridge', read_only_root: false, pids_limit: 2048, shm_size_bytes: 1073741824, runtime_profile: 'interactive_desktop' },
        },
      },
      {
        template_id: 'example-desktop-b', service_family_id: 'example-desktop-b', name: 'Unlocalized Debian desktop', description: 'Unlocalized Debian description',
        localizations: { 'en-US': { name: 'Example Desktop B', description: 'Another example managed desktop.', notices: { 'interactive-desktop-root-and-network': { title: 'Container root access and outbound network', description: 'Only share this service with trusted users.' } } } },
        source: 'custom', deployment: 'container', revision: 1, duplicateable: false, editable: false, available: true,
        recommended_release: recommendedRelease('oci', '7c4ebdc9-ls209'), developer_preview: false, notices: [notice], deployments: [{ deployment: 'container', available: true }],
        default_workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-desktop-b', workspace_roots: [{ id: 'home', label: 'Home', path: '/Users/demo' }],
      },
    ];
    let createBody: Record<string, any> | null = null;
    let installed = false;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/install-plans') return { service_id: 'mws-desktop', expires_at_unix_ms: Date.now() + 60000, plan_digest: 'installation-plan', workspace_path: JSON.parse(String(init?.body)).workspace_path + '/instance' };
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates };
      if (url === '/_redeven_proxy/api/managed-web-services' && init?.method === 'GET') return { services: installed ? [{ service_id: 'mws-desktop', template_id: templates[0].template_id, forward_id: 'managed-desktop' }] : [] };
      if (url === '/_redeven_proxy/api/managed-web-services' && init?.method === 'POST') {
        createBody = JSON.parse(String(init.body));
        installed = true;
        return {
          service: { service_id: 'mws-desktop', template_id: templates[0].template_id, deployment: 'container', workspace_path: templates[0].default_workspace_path, release_status: releaseStatus('oci', '654ea8e3-ls177'), desired_state: 'running', observed_state: 'installing', forward_id: 'managed-desktop', runtime_port: 32100 },
          operation: { operation_id: 'mop-desktop-install', service_id: 'mws-desktop', state: 'pending', stage: 'environment_check', progress_current: 0, progress_total: 7 },
        };
      }
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-desktop-install', service_id: 'mws-desktop', state: 'succeeded', stage: 'completed', progress_current: 7, progress_total: 7 })}\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    vi.spyOn(window, 'open').mockReturnValue(null);

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((button) => controlText(button)?.includes('Container templates'))?.click();
    await vi.waitFor(() => expect(host.querySelector('[data-testid="service-template-category-content"]')?.getAttribute('data-template-category')).toBe('container'));
    await flushPage();

    expect(host.querySelector('[data-template-id="example-desktop-a"] [data-template-kind="container"]')).toBeTruthy();
    expect(host.querySelector('[data-template-id="example-desktop-b"] [data-template-kind="container"]')).toBeTruthy();
    expect(controlText(host.querySelector('[data-template-id="example-desktop-a"]'))).toContain('Example Desktop A');
    expect(controlText(host.querySelector('[data-template-id="example-desktop-b"]'))).toContain('Example Desktop B');
    const templateDetails = host.querySelector('[data-testid="service-template-details"]')!;
    expect(controlText(templateDetails)).toContain('lscr.io/example/desktop@sha256:ubuntu');
    expect(controlText(templateDetails)).toContain('${WORKSPACE} → /workspace');
    expect(controlText(templateDetails)).toContain('1 GiB');
    host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.click();
    await flushPage();

    expect(controlText(host)).toContain('Container root access and outbound network');
    const install = host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]');
    expect(install?.disabled).toBe(true);
    host.querySelector<HTMLInputElement>('[data-testid="managed-template-notices"] input[type="checkbox"]')?.click();
    await flushPage();
    expect(install?.disabled).toBe(false);
    expect(controlText(host.querySelector('[data-testid="managed-release-risk-hints"]'))).toContain('cannot be ordered safely');
    expect(host.querySelector('[data-testid="managed-release-risk-hints"] input[type="checkbox"]')).toBeNull();
    install?.click();

    await waitForAssertion(() => expect(createBody).toMatchObject({
      template_id: 'example-desktop-a',
      workspace_path: templates[0].default_workspace_path + '/instance',
      plan_digest: 'installation-plan',
      accepted_notice_revisions: { 'interactive-desktop-root-and-network': 1 },
    }));
  });

  it('requires an explicit verified release when the template recommendation is unavailable', async () => {
    const template = {
      template_id: 'example-webtop', service_family_id: 'linuxserver-webtop', name: 'LinuxServer Webtop', description: 'Browser desktop',
      source: 'custom', deployment: 'container', revision: 2, duplicateable: false, editable: false, available: true,
      recommended_release: { schema_version: 1 as const, kind: 'oci' as const, source: 'lscr.io/linuxserver/webtop', tag: '654ea8e3-ls177', digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
      developer_preview: false, notices: [], deployments: [{ deployment: 'container', available: true }],
      default_workspace_path: '/Users/demo/Redeven/workspaces/managed-services/webtop', workspace_roots: [{ id: 'home', label: 'Home', path: '/Users/demo' }],
      spec: { schema_version: 6, kind: 'container', endpoint: { scheme: 'http', container_port: 3000, path: '/', health_path: '/' }, container: { image: 'lscr.io/linuxserver/webtop:654ea8e3-ls177@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } },
    };
    const stale = {
      schema_version: 2, candidate_id: 'stale-recommendation', source_kind: 'oci', source: 'lscr.io/linuxserver/webtop', tag: '654ea8e3-ls177',
      digest: template.recommended_release.digest, channel: 'special', trust: 'catalog_reviewed_source', selectable: false, relation: 'unknown',
      recommendation_status: 'unavailable', verification_status: 'unavailable', reason_code: 'RELEASE_NOT_FOUND', reason: 'This version is no longer available from the registry.',
    };
    const verified = {
      schema_version: 2, candidate_id: 'verified-release', source_kind: 'oci', source: 'lscr.io/linuxserver/webtop', tag: '7c4ebdc9-ls209',
      digest: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', channel: 'special', trust: 'registry_verified', selectable: true, relation: 'newer', verification_status: 'verified',
    };
    let createBody: Record<string, any> | null = null;
    let rejectInstall = true;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/install-plans') return { service_id: 'mws-webtop', expires_at_unix_ms: Date.now() + 60000, plan_digest: 'installation-plan', workspace_path: JSON.parse(String(init?.body)).workspace_path + '/instance' };
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [template] };
      if (url === '/_redeven_proxy/api/managed-web-services' && init?.method === 'GET') return { services: [] };
      if (url === '/_redeven_proxy/api/managed-web-services' && init?.method === 'POST') {
        if (rejectInstall) {
          rejectInstall = false;
          throw new LocalApiError({
            code: 'RECOMMENDED_RELEASE_UNAVAILABLE',
            status: 409,
            message: 'The recommended release is no longer available.',
          });
        }
        createBody = JSON.parse(String(init.body));
        return {
          service: { service_id: 'mws-webtop', template_id: template.template_id, deployment: 'container', workspace_path: template.default_workspace_path, release_status: releaseStatus('oci', verified.tag), desired_state: 'running', observed_state: 'installing', forward_id: 'managed-webtop', runtime_port: 3000 },
          operation: { operation_id: 'mop-webtop-install', service_id: 'mws-webtop', action: 'install', state: 'pending', stage: 'environment_check', progress_current: 0, progress_total: 7 },
        };
      }
      if (url === '/_redeven_proxy/api/managed-web-service-templates/example-webtop/release-candidates' && init?.method === 'POST') {
        return { schema_version: 2, recommended_release: template.recommended_release, candidates: [stale, verified], catalog_status: 'complete', has_more: false, loaded_count: 2, check_status: 'fresh', checked_at_unix_ms: Date.now() };
      }
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-webtop-install', service_id: 'mws-webtop', action: 'install', state: 'succeeded', stage: 'completed', progress_current: 7, progress_total: 7 })}\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((button) => controlText(button)?.includes('Container templates'))?.click();
    await vi.waitFor(() => expect(host.querySelector('[data-testid="service-template-category-content"]')?.getAttribute('data-template-category')).toBe('container'));
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.click();
    await flushPage();

    const chooseVersion = host.querySelector<HTMLButtonElement>('button[aria-label="Choose version"]');
    chooseVersion?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-release-candidates"]')).toBeTruthy());
    const staleButton = host.querySelector<HTMLButtonElement>('[data-release-id="stale-recommendation"]')!;
    const deploySelected = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Deploy selected version');
    expect(staleButton.disabled).toBe(true);
    expect(deploySelected?.disabled).toBe(true);
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Cancel')?.click();
    await flushPage();

    const install = host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]');
    expect(install?.disabled).toBe(true);
    expect(controlText(host)).toContain('The recommended release is unavailable. Refresh and choose an available release.');

    host.querySelector<HTMLButtonElement>('button[aria-label="Choose version"]')?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-release-id="verified-release"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('[data-release-id="verified-release"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Deploy selected version')?.click();
    await flushPage();
    expect(install?.disabled).toBe(false);
    install?.click();
    await waitForAssertion(() => expect(controlText(host.querySelector('[data-testid="managed-install-submission"]'))).toContain('The recommended release is unavailable'));
    expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'Review installation')?.click();
    await flushPage();
    const retry = host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]');
    expect(retry?.disabled).toBe(false);
    retry?.click();
    await waitForAssertion(() => expect(createBody).toMatchObject({ template_id: 'example-webtop', target_release_id: 'verified-release' }));
    expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
    expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeNull();
  });

  function installHandoffFixture() {
    const template = {
      template_id: 'handoff-host', service_family_id: 'handoff-host', name: 'Handoff service', description: 'Dashboard',
      source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: true, available: true,
      developer_preview: false, notices: [], deployments: [{deployment: 'host', available: true}],
      default_workspace_path: '/Users/demo/Services/handoff', workspace_roots: [{id: 'home', label: 'Home', path: '/Users/demo'}],
      spec: {schema_version: 7, kind: 'host', endpoint: {scheme: 'http'}, host: {start_script: 'exec true'}, parameters: [
        {name: 'display_name', label: 'Display name', type: 'string'}, {name: 'registry_token', label: 'Registry token', type: 'secret'},
      ]},
    };
    const operation = {operation_id: 'mop-handoff', service_id: 'mws-handoff', action: 'install', state: 'pending', stage: 'release_validation', progress_current: 0, progress_total: 7};
    const receipt = {service: {service_id: 'mws-handoff', template_id: 'handoff-host', workspace_path: '/Users/demo/Services/handoff/instance', observed_state: 'installing'}, operation};
    const response = deferred<typeof receipt>();
    let reject: unknown;
    let lookup: typeof receipt | null = null;
    let lookupCalls = 0;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/catalog')) return {templates: [template]};
      if (url.endsWith('/install-plans')) return {service_id: 'mws-handoff', expires_at_unix_ms: Date.now() + 60000, plan_digest: 'reviewed-plan', workspace_path: '/Users/demo/Services/handoff/instance'};
      if (url.includes('/install-requests/')) { lookupCalls++; return {receipt: lookup}; }
      if (url.endsWith('/managed-web-services') && init?.method === 'POST') { if (reject) throw reject; return response.promise; }
      if (url.endsWith('/managed-web-services')) return {services: []};
      if (url.endsWith('/forwards')) return {forwards: []};
      throw new Error(`Unexpected install fixture API: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockImplementation(async () => new Response(new ReadableStream({start() {}}), {headers: {'Content-Type': 'text/event-stream'}}));
    const findButton = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === text)!;
    const open = async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
      await flushPage();
      findButton('My templates').click();
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')!.click();
      await flushPage();
    };
    const submit = async () => {
      const deploy = host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')!;
      await waitForAssertion(() => expect(deploy.disabled).toBe(false));
      deploy.click();
      await flushPage();
    };
    return {template, receipt, response, open, submit, findButton, setReject: (error: unknown) => { reject = error; }, setLookup: (value: typeof receipt | null) => { lookup = value; }, lookupCalls: () => lookupCalls, posts: () => localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url, init]) => String(url).endsWith('/managed-web-services') && init?.method === 'POST')};
  }

  it('reviews an instance-owned workspace when the template has no external default', async () => {
    const fixture = installHandoffFixture();
    fixture.template.default_workspace_path = '';
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const path = '/state/local-environment/apps/managed-web-services/instances/mws-handoff/workspace';
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/install-plans')) {
        expect(JSON.parse(String(init?.body)).workspace_path).toBe('');
        return {service_id: 'mws-handoff', expires_at_unix_ms: Date.now() + 60000, plan_digest: 'managed-plan', workspace_path: path};
      }
      return normalFetch(url, init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
    await flushPage();
    await fixture.open();
    await waitForAssertion(() => expect(host.querySelector<HTMLElement>('[data-testid="managed-workspace-path"]')?.dataset.path).toBe(path));
    expect(controlText(host)).not.toContain('The service can read and modify the selected folder.');
    await fixture.submit();
    expect(JSON.parse(String(fixture.posts()[0][1]?.body))).toMatchObject({workspace_path: path, plan_digest: 'managed-plan'});
    fixture.response.resolve(fixture.receipt);
    await flushPage();
    } finally { dispose(); }
  });

  it('recovers a lost managed assignment without losing inputs or deploying automatically', async () => {
    const fixture = installHandoffFixture();
    fixture.template.default_workspace_path = '';
    const original = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const requests: Record<string, unknown>[] = [];
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/install-plans')) return original(url, init);
      requests.push(JSON.parse(String(init?.body)));
      if (requests.length === 2) throw new LocalApiError({code: 'RESOURCE_PLAN_STALE', status: 409, message: ''});
      const id = `review-${requests.length}`;
      return {service_id: id, workspace_path: `/instances/${id}/workspace`, plan_digest: id, expires_at_unix_ms: Date.now() + 60000};
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      const input = host.querySelector<HTMLInputElement>('[id$="display_name"]')!;
      input.value = 'Custom name'; input.dispatchEvent(new Event('input', {bubbles: true}));
      await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-install-blocker"]')?.textContent).toContain('Retry to prepare a new workspace'));
      expect(requests[1]).toMatchObject({workspace_path: '', plan_digest: 'review-1'});
      fixture.findButton('Retry').click(); await flushPage();
      expect(requests[2]).toMatchObject({workspace_path: '', parameters: {display_name: 'Custom name'}});
      expect(requests[2]).not.toHaveProperty('plan_digest');
      expect(fixture.posts()).toHaveLength(0);
      fixture.setReject(new LocalApiError({code: 'RESOURCE_PLAN_STALE', status: 409, message: ''}));
      await fixture.submit(); fixture.findButton('Review installation').click(); await flushPage();
      expect(requests.at(-1)).toMatchObject({workspace_path: '', parameters: {display_name: 'Custom name'}});
      expect(requests.at(-1)).not.toHaveProperty('plan_digest');
      expect(fixture.posts()).toHaveLength(1);
    } finally { dispose(); }
  });

  it('keeps deployment visible when source inspection finds Docker unavailable', async () => {
    const fixture = installHandoffFixture();
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const source = {repository: 'owner/templates', repository_id: 123, ref: 'main', path: 'templates/container', commit_sha: 'a'.repeat(40)};
    const candidate = {candidate_id: 'unavailable-container', sha256: 'b'.repeat(64), expected_sha256: '', changed: true, template: {...fixture.template, source: 'git', deployment: 'container', available: false, reason_code: 'DOCKER_UNAVAILABLE', git_source: source}, files: [], affected_service_ids: [], source_document_version: 4, source_spec_version: 7};
    const item = {template_id: fixture.template.template_id, document_template_id: 'container', service_family_id: 'container', revision: 1, source, sha256: candidate.sha256, deployment: 'container', default_locale: 'en-US', localizations: {'en-US': {name: 'Remote container', description: 'Container service'}}, classification: 'official', status: 'available'};
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/market-catalog')) return Promise.resolve({items: [item], stale: false, generation: 1, checked_at: Date.now()});
      if (url.endsWith('/source-previews')) return Promise.resolve(candidate);
      if (url.endsWith('/catalog')) return Promise.resolve({templates: []});
      return normalFetch(url, init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')!.click();
      await flushPage();
      await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-install-form"]')).not.toBeNull());
      expect(host.querySelector('[data-testid="managed-install-form"]')).not.toBeNull();
      expect(host.textContent).toContain('Docker');
      expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')?.disabled).toBe(true);
      expect(fixture.posts()).toHaveLength(0);
    } finally { dispose(); }
  });

  function marketHandoffFixture() {
    const fixture = installHandoffFixture();
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const source = {repository: 'owner/templates', repository_id: 123, ref: 'main', path: 'templates/handoff', commit_sha: 'a'.repeat(40)};
    const candidate = {candidate_id: 'source-first', sha256: 'b'.repeat(64), expected_sha256: '', changed: true, template: {...fixture.template, source: 'git', git_source: source}, files: [], affected_service_ids: [], source_document_version: 4, source_spec_version: 7};
    const item = {template_id: fixture.template.template_id, document_template_id: 'handoff', service_family_id: fixture.template.service_family_id, revision: 1, source, sha256: candidate.sha256, deployment: 'host', default_locale: 'en-US', localizations: {'en-US': {name: 'Market service', description: 'Discovered service'}}, classification: 'official', status: 'available'};
    const acquire = vi.fn().mockResolvedValue(candidate);
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/market-catalog')) return Promise.resolve({items: [item], stale: false, generation: 1, checked_at: Date.now()});
      if (url.endsWith('/source-previews') && init?.method === 'POST') return acquire(init);
      if (url.includes('/source-previews/') && init?.method === 'DELETE') return Promise.resolve({});
      if (url.endsWith('/catalog')) return Promise.resolve({templates: []});
      return normalFetch(url, init);
    });
    const open = async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')!.click();
      await flushPage();
    };
    return {...fixture, candidate, item, acquire, open};
  }

  it('keeps source failure actionable and retries without a second review or premature deployment', async () => {
    const fixture = marketHandoffFixture();
    fixture.acquire.mockRejectedValueOnce(new LocalApiError({code: 'TEMPLATE_SOURCE_RATE_LIMITED', status: 429, message: ''}));
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      expect(host.querySelector('[data-testid="managed-install-preparing"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="managed-install-blocker"]')?.textContent).toContain('TEMPLATE_SOURCE_RATE_LIMITED');
      expect(fixture.posts()).toHaveLength(0);
      fixture.findButton('Retry').click(); await flushPage();
      await waitForAssertion(() => expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')?.disabled).toBe(false));
      expect(fixture.acquire).toHaveBeenCalledTimes(2);
      expect(host.querySelector('[data-testid="managed-install-blocker"]')).toBeNull();
      expect(fixture.posts()).toHaveLength(0);
      await fixture.submit();
      expect(fixture.posts()).toHaveLength(1);
    } finally { dispose(); }
  });

  it.each(['host', 'container', 'compose'] as const)('recognizes an installed market %s without a local template catalog entry', async (kind) => {
    const fixture = marketHandoffFixture();
    fixture.item.deployment = kind;
    const service = {...fixture.receipt.service, name: 'Current market service', template_source: 'git', status: 'running', observed_state: 'running', management_state: 'active', deployment: kind, access_mode: 'unified_proxy', forward_id: 'pf-market', runtime_port: 3080, release_status: releaseStatus('npm', '1.0.0')};
    const assign = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close: vi.fn() } as unknown as Window);
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/managed-web-services') && init?.method !== 'POST') return Promise.resolve({services: [service]});
      if (url.endsWith('/open-session')) return Promise.resolve({state: 'ready', forward: {forward_id: service.forward_id, target_url: 'http://127.0.0.1:3080'}, app_path: '/'});
      if (url.endsWith('/touch')) return Promise.resolve({});
      return normalFetch(url, init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
      await flushPage();
      expect(host.querySelector(`[data-template-id="${fixture.item.template_id}"]`)?.getAttribute('data-template-state')).toBe('installed');
      expect(host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.disabled).toBe(true);
      const open = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="env-app-drawer-mock"] button')).find(button => button.title === 'Open')!;
      expect(open.disabled).toBe(false);
      open.click();
      await waitForAssertion(() => expect(assign).toHaveBeenCalledWith('https://localhost/pf/pf-market/'));
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith(`/_redeven_proxy/api/managed-web-services/${service.service_id}/open-session`, expect.objectContaining({method: 'POST'}));
      expect(host.querySelector('[data-testid="managed-install-form"]')).toBeNull();
      expect(fixture.acquire).not.toHaveBeenCalled();
      expect(localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url]) => String(url).endsWith('/install-plans'))).toHaveLength(0);
      expect(fixture.posts()).toHaveLength(0);
    } finally { dispose(); }
  });

  it.each([
    {name: 'stopped active instance', templateID: 'handoff-host', management: 'active', observed: 'stopped', installed: true},
    {name: 'detached instance', templateID: 'handoff-host', management: 'detached', observed: 'running', installed: false},
    {name: 'independent personal copy with the same name', templateID: 'personal-handoff', management: 'active', observed: 'running', installed: false},
  ])('uses exact current identity for a $name', async ({templateID, management, observed, installed}) => {
    const fixture = marketHandoffFixture();
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/managed-web-services') && init?.method !== 'POST') return Promise.resolve({services: [{...fixture.receipt.service, template_id: templateID, name: 'Market service', template_source: 'git', management_state: management, status: observed, observed_state: observed, deployment: 'host'}]});
      return normalFetch(url, init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
      await flushPage();
      expect(host.querySelector(`[data-template-id="${fixture.item.template_id}"]`)?.getAttribute('data-template-state')).toBe(installed ? 'installed' : 'available');
      expect(host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.disabled).toBe(installed);
      if (installed) {
        const open = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="env-app-drawer-mock"] button')).find(button => button.title?.startsWith('Open'))!;
        expect(open.disabled).toBe(true);
      }
      expect(fixture.acquire).not.toHaveBeenCalled();
    } finally { dispose(); }
  });

  it('blocks deployment when an instance arrives during source acquisition', async () => {
    const fixture = marketHandoffFixture();
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const pending = deferred<typeof fixture.candidate>();
    fixture.acquire.mockReturnValueOnce(pending.promise);
    let installed = false;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/managed-web-services') && init?.method !== 'POST') return Promise.resolve({services: installed ? [{...fixture.receipt.service, status: 'running', management_state: 'active', deployment: 'host'}] : []});
      return normalFetch(url, init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      installed = true;
      host.querySelector<HTMLButtonElement>('[data-testid="web-services-refresh"]')?.click();
      await flushPage();
      pending.resolve(fixture.candidate);
      await flushPage();
      expect(host.querySelector('[data-testid="managed-install-blocker"]')?.textContent).toContain('installed');
      expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')?.disabled).toBe(true);
      expect(localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url]) => String(url).endsWith('/install-plans'))).toHaveLength(0);
      expect(fixture.posts()).toHaveLength(0);
    } finally { dispose(); }
  });

  it('cancels pending acquisition and fences its late result when reopening', async () => {
    const fixture = marketHandoffFixture();
    const old = deferred<typeof fixture.candidate>();
    fixture.acquire.mockReturnValueOnce(old.promise);
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      const signal = fixture.acquire.mock.calls[0][0].signal as AbortSignal;
      fixture.findButton('Back to templates').click(); await flushPage();
      expect(signal.aborted).toBe(true);
      host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')!.click(); await flushPage();
      await waitForAssertion(() => expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')?.disabled).toBe(false));
      old.resolve({...fixture.candidate, candidate_id: 'stale-candidate'}); await flushPage();
      await fixture.submit();
      expect(JSON.parse(String(fixture.posts()[0][1]?.body)).source.candidate_id).toBe('source-first');
    } finally { dispose(); }
  });

  it.each(['DOCKER_UNAVAILABLE', 'COMPOSE_UNAVAILABLE'])('recovers %s through explicit retry in the same deployment', async reason => {
    const fixture = marketHandoffFixture();
    fixture.acquire.mockResolvedValueOnce({...fixture.candidate, template: {...fixture.candidate.template, available: false, reason_code: reason}});
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')?.disabled).toBe(true);
      expect(localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url]) => String(url).endsWith('/install-plans'))).toHaveLength(0);
      fixture.findButton('Retry').click(); await flushPage();
      await waitForAssertion(() => expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')?.disabled).toBe(false));
      expect(fixture.acquire).toHaveBeenCalledTimes(2);
      expect(fixture.posts()).toHaveLength(0);
    } finally { dispose(); }
  });

  it('reacquires an expired candidate after a rejected submission and preserves the reviewed draft', async () => {
    const fixture = marketHandoffFixture();
    fixture.setReject(new LocalApiError({code: 'TEMPLATE_SOURCE_REVIEW_STALE', status: 409, message: ''}));
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    let expired = false;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/install-plans') && expired) return Promise.reject(new LocalApiError({code: 'TEMPLATE_SOURCE_REVIEW_STALE', status: 409, message: ''}));
      return normalFetch(url, init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open(); await fixture.submit();
      expect(fixture.posts()).toHaveLength(1);
      expired = true;
      fixture.findButton('Review installation').click(); await flushPage();
      const before = host.querySelector('[data-testid="managed-workspace-path"]')?.getAttribute('data-path');
      fixture.acquire.mockResolvedValue({...fixture.candidate, candidate_id: 'renewed-candidate'});
      expired = false;
      fixture.findButton('Retry').click(); await flushPage();
      await waitForAssertion(() => expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')?.disabled).toBe(false));
      expect(host.querySelector('[data-testid="managed-workspace-path"]')?.getAttribute('data-path')).toBe(before);
      expect(fixture.acquire).toHaveBeenCalledTimes(2);
      expect(fixture.posts()).toHaveLength(1);
      fixture.setReject(undefined);
      await fixture.submit();
      expect(JSON.parse(String(fixture.posts()[1][1]?.body)).source.candidate_id).toBe('renewed-candidate');
    } finally { dispose(); }
  });

  it('prepares the final workspace automatically and deploys with one confirmation', async () => {
    const fixture = installHandoffFixture();
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      await waitForAssertion(() => expect(localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url]) => String(url).endsWith('/install-plans'))).toHaveLength(1));
      expect(host.querySelector('[data-testid="managed-workspace-path"]')?.getAttribute('data-path')).toBe(fixture.receipt.service.workspace_path);
      expect(fixture.posts()).toHaveLength(0);
      const deploy = host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')!;
      expect(controlText(deploy)).toBe('Deploy');
      expect(deploy.disabled).toBe(false);
      deploy.click();
      await flushPage();
      expect(fixture.posts()).toHaveLength(1);
      expect(JSON.parse(String(fixture.posts()[0][1]?.body))).toMatchObject({workspace_path: fixture.receipt.service.workspace_path, plan_digest: 'reviewed-plan'});
      expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
    } finally { dispose(); }
  });

  it.each(['official', 'community'].flatMap(classification => ['host', 'container', 'compose'].flatMap(kind => ['submit', 'source-review', 'deployment-review'].map(phase => ({classification, kind, phase})))))('preserves $classification $kind market candidate ownership through $phase', async ({classification, kind, phase}) => {
    const [access, setAccess] = createSignal({phase: 'ready' as const, generation: 0, scope: ''});
    envContextMocks.resourceCacheAccess = access;
    const fixture = installHandoffFixture();
    Object.assign(fixture.template, {deployment: kind, spec: {schema_version: 7, kind, endpoint: {scheme: 'http'}, ...(kind === 'host' ? {host: {start_script: 'exec true'}} : kind === 'container' ? {container: {image: 'example/service:1'}} : {compose: {main_service: 'web', yaml: 'services:\n  web:\n    image: example/service:1\n'}})}});
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const source = {repository:'owner/templates',repository_id:123,ref:'main',path:'templates/handoff',commit_sha:'a'.repeat(40)};
    const candidate = {candidate_id:'source_candidate_market',sha256:'b'.repeat(64),expected_sha256:'',changed:true,template:{...fixture.template,source:'git',git_source:source,source_sha256:'b'.repeat(64)},files:[],affected_service_ids:[],source_document_version:4,source_spec_version:7};
    const item = {template_id:fixture.template.template_id,document_template_id:'handoff',service_family_id:'handoff',revision:1,source,sha256:candidate.sha256,deployment:kind,default_locale:'en-US',localizations:{'en-US':{name:'Discovered handoff',description:'Discovered service'}},classification,status:'available'};
    const acquisition = deferred<typeof candidate>();
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/market-catalog')) return Promise.resolve({items:[item],stale:false,generation:1,checked_at:Date.now()});
      if (url.endsWith('/source-previews')) return phase === 'source-review' ? acquisition.promise : Promise.resolve(candidate);
      if (url.endsWith('/catalog')) return Promise.resolve({templates:[]});
      return normalFetch(url,init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
      await flushPage();
      fixture.findButton(classification === 'official' ? 'Official' : 'Community').click();
      await waitForAssertion(() => expect(host.textContent).toContain('Discovered handoff'));
      host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')!.click();
      await flushPage();
      expect(fixture.findButton('Review template')).toBeUndefined();
      expect(fixture.findButton('Continue to deployment')).toBeUndefined();
      if (phase === 'source-review') {
        expect(host.querySelector('[data-testid="managed-install-preparing"]')).not.toBeNull();
        setAccess({phase:'ready',generation:1,scope:''});
        acquisition.resolve(candidate);
        await flushPage();
        expect(host.querySelector('[data-testid="managed-install-form"]')).toBeNull();
        expect(localApiMocks.fetchLocalApiJSON.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
        expect(fixture.posts()).toHaveLength(0);
        return;
      }
      await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-install-form"]')).not.toBeNull());
      if (phase === 'deployment-review') {
        setAccess({phase:'ready',generation:1,scope:''});
        await flushPage();
        expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
        expect(localApiMocks.fetchLocalApiJSON.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
        expect(fixture.posts()).toHaveLength(0);
        return;
      }
      await fixture.submit();
      expect(fixture.posts()).toHaveLength(1);
      expect(JSON.parse(String(fixture.posts()[0][1]?.body))).toMatchObject({source:{candidate_id:candidate.candidate_id,sha256:candidate.sha256,expected_sha256:''}});
      expect(localApiMocks.fetchLocalApiJSON.mock.calls.some(([url, init]) => String(url).endsWith('/source-confirmations') || init?.method === 'DELETE')).toBe(false);
      expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
      fixture.response.resolve(fixture.receipt);
      await flushPage();
      expect(fixture.posts()).toHaveLength(1);
    } finally { dispose(); }
  });

  it.each(['official', 'community'].flatMap(classification => ['host', 'container', 'compose'].map(kind => ({classification, kind}))))('copies $classification $kind into an editable personal template and preserves its definition', async ({classification, kind}) => {
    const fixture = installHandoffFixture();
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const source = {repository:'owner/templates',repository_id:123,ref:'main',path:'templates/personal',commit_sha:'a'.repeat(40)};
    const spec = {schema_version:7,kind,endpoint:{scheme:'http',path:'/',health_path:'/',container_port:8080,startup_timeout_sec:40},startup_url:{line_prefix:'Server URL: '},parameters:[],
      ...(kind === 'host' ? {host:{start_script:'exec "$REDEVEN_TEMPLATE_DIR/scripts/start.sh"',environment:{CUSTOM:'preserved'}}} : kind === 'container' ? {container:{image:'example/app:1',entrypoint:['/bin/sh','-c'],command:['exec app'],environment:{EXAMPLE:'true'},mounts:[],pids_limit:1024,shm_size_bytes:12345678,network_mode:'bridge',labels:{owner:'personal'}}} : {compose:{main_service:'web',yaml:'services:\n  web:\n    image: example/app:1\n'}})};
    const candidate = {candidate_id:'personal-preview',sha256:'b'.repeat(64),expected_sha256:'',changed:true,template:{...fixture.template,template_id:'git_original',source:'git',deployment:kind,git_source:source,spec},files:[],affected_service_ids:[],source_document_version:4,source_spec_version:7};
    const item = {template_id:'git_original',document_template_id:'personal',service_family_id:'personal',revision:1,source,sha256:candidate.sha256,deployment:kind,default_locale:'en-US',localizations:{'en-US':{name:'Remote service',description:'Remote description'}},classification,status:'available'};
    let saved: any;
    let personal: any;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/market-catalog')) return Promise.resolve({items:[item],stale:false,generation:1,checked_at:Date.now()});
      if (url.endsWith('/source-previews')) return Promise.resolve(candidate);
      if (url.endsWith('/catalog')) return Promise.resolve({templates:personal ? [personal] : []});
      if (url.endsWith('/git_original/duplicate')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({name:'My personal service',source:{candidate_id:candidate.candidate_id,sha256:candidate.sha256,expected_sha256:''}});
        personal={...candidate.template,template_id:'tmpl_personal',source:'custom',editable:true,service_family_id:'family_personal',name:'My personal service'};
        return Promise.resolve(personal);
      }
      if (url.endsWith('/source-previews/personal-preview') && init?.method === 'DELETE') return Promise.resolve({});
      if (url.endsWith('/tmpl_personal') && init?.method === 'PUT') {saved=JSON.parse(String(init.body));personal={...personal,...saved};return Promise.resolve(personal);}
      return normalFetch(url,init);
    });
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();await flushPage();
      fixture.findButton('Create my template').click();await flushPage();fixture.findButton('Review template').click();await flushPage();
      fixture.findButton('Continue to copy').click();await flushPage();
      const name=host.querySelector<HTMLInputElement>('#template-copy-name')!;
      name.value='My personal service';name.dispatchEvent(new InputEvent('input',{bubbles:true}));
      fixture.findButton('Duplicate').click();await flushPage();
      expect(host.querySelector('[data-testid="service-template-drawer"]')?.getAttribute('data-view')).toBe('editor');
      const description=host.querySelector<HTMLTextAreaElement>('#template-editor-description')!;
      description.value='My changes';description.dispatchEvent(new InputEvent('input',{bubbles:true}));
      fixture.findButton('Save template').click();await flushPage();
      expect(saved.description).toBe('My changes');expect(saved.spec).toMatchObject(spec);
      expect(host.querySelector('[data-testid="service-template-drawer"]')?.getAttribute('data-view')).toBe('catalog');
      expect(host.textContent).toContain('My personal service');
      fixture.findButton('Edit template').click();await flushPage();
      expect(host.querySelector<HTMLTextAreaElement>('#template-editor-description')?.value).toBe('My changes');
      expect(localApiMocks.fetchLocalApiJSON.mock.calls.some(([url])=>String(url).endsWith('/source-confirmations'))).toBe(false);
    } finally {dispose();}
  });

  it.each(['cancel','retry','environment'])('keeps personal copy review ownership during %s', async mode => {
    const [access,setAccess]=createSignal({phase:'ready' as const,generation:0,scope:''});envContextMocks.resourceCacheAccess=access;
    const fixture=installHandoffFixture();const normalFetch=localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const source={repository:'owner/templates',repository_id:123,ref:'main',path:'templates/copy',commit_sha:'a'.repeat(40)};
    const candidate={candidate_id:'copy-owner',sha256:'b'.repeat(64),expected_sha256:'',changed:true,template:{...fixture.template,source:'git'},files:[],affected_service_ids:[],source_document_version:4,source_spec_version:7};
    const item={template_id:fixture.template.template_id,document_template_id:'copy',service_family_id:'copy',source,sha256:candidate.sha256,deployment:'host',revision:1,default_locale:'en-US',localizations:{'en-US':{name:'Remote service',description:'Remote'}},classification:'community',status:'available'};
    const response=deferred<unknown>();let rejectCopy!: (error:Error)=>void;const pendingCopy=new Promise((_resolve,reject)=>{rejectCopy=reject;});const requests: any[]=[];
    localApiMocks.fetchLocalApiJSON.mockImplementation((url:string,init?:RequestInit)=>{
      if(url.endsWith('/market-catalog'))return Promise.resolve({items:[item],stale:false,generation:1,checked_at:Date.now()});
      if(url.endsWith('/source-previews'))return Promise.resolve(candidate);
      if(url.endsWith('/source-previews/copy-owner'))return Promise.resolve({});
      if(url.endsWith('/duplicate')){requests.push(JSON.parse(String(init?.body)));return mode==='retry'?pendingCopy:response.promise;}
      return normalFetch(url,init);
    });
    const dispose=render(()=><EnvPortForwardsPage/>,host);
    try{
      await flushPage();host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();await flushPage();
      fixture.findButton('Create my template').click();await flushPage();fixture.findButton('Review template').click();await flushPage();fixture.findButton('Continue to copy').click();await flushPage();
      if(mode==='cancel'){
        fixture.findButton('Cancel').click();await flushPage();
        expect(requests).toHaveLength(0);
        expect(localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url,init])=>String(url).endsWith('/source-previews/copy-owner')&&init?.method==='DELETE')).toHaveLength(1);
      }else{
        fixture.findButton('Duplicate').click();await flushPage();
        expect(host.querySelector<HTMLInputElement>('#template-copy-name')?.disabled).toBe(true);
        if(mode==='environment'){
          setAccess({phase:'ready',generation:1,scope:''});await flushPage();
          response.resolve({...fixture.template,template_id:'tmpl_wrong_environment'});await flushPage();
          expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
          expect(localApiMocks.fetchLocalApiJSON.mock.calls.some(([,init])=>init?.method==='DELETE')).toBe(false);
        }else{
          rejectCopy(new Error('connection lost'));await flushPage();fixture.findButton('Duplicate').click();await flushPage();
          expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);
          expect(host.querySelector('#template-copy-name')).not.toBeNull();
        }
      }
    }finally{dispose();}
  });

  it('explains and preserves the reviewed desktop runtime while editing personal metadata', async () => {
    const fixture=installHandoffFixture();
    const spec={schema_version:7,kind:'container',endpoint:{scheme:'http',container_port:3000},container:{image:'example/desktop:1',runtime_profile:'interactive_desktop',pids_limit:2048,environment:{DISPLAY_NAME:'Desktop'}}};
    Object.assign(fixture.template,{source:'custom',deployment:'container',runtime_locked:true,spec});
    const normalFetch=localApiMocks.fetchLocalApiJSON.getMockImplementation()!;let saved: any;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url:string,init?:RequestInit)=>{
      if(url.endsWith('/handoff-host')&&init?.method==='PUT'){saved=JSON.parse(String(init.body));return Promise.resolve({...fixture.template,...saved});}
      return normalFetch(url,init);
    });
    const dispose=render(()=><EnvPortForwardsPage/>,host);
    try{
      await flushPage();host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();await flushPage();fixture.findButton('My templates').click();await flushPage();fixture.findButton('Edit template').click();await flushPage();
      expect(host.querySelector('fieldset')?.disabled).toBe(true);
      expect(host.textContent).toContain('This desktop runtime is reviewed and stays unchanged');
      const name=host.querySelector<HTMLInputElement>('#template-editor-name')!;name.value='My desktop';name.dispatchEvent(new InputEvent('input',{bubbles:true}));
      fixture.findButton('Save template').click();await flushPage();
      expect(saved.name).toBe('My desktop');expect(saved.spec).toEqual(spec);
    }finally{dispose();}
  });

  it('discovers all official templates by default and retires builtins from the library', async () => {
    const fixture = installHandoffFixture();
    Object.assign(fixture.template, {source:'builtin',name:'Bundled handoff'});
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    const entries = ['deepseek-harness-host','deepseek-harness-container','linuxserver-webtop-debian-xfce','linuxserver-webtop-ubuntu-kde'].map((id,index) => ({
      template_id:`git_${id}`,document_template_id:id,service_family_id:id,revision:[17,26,6,6][index],
      source:{repository:'floegence/redeven-service-templates',repository_id:1354288096,ref:'main',path:`templates/${id}`,commit_sha:'a'.repeat(40)},
      sha256:'b'.repeat(64),deployment:index === 0 ? 'host':'container',default_locale:'en-US',localizations:{'en-US':{name:id,description:'Official remote template'}},classification:'official',status:'available',
    }));
    const community = {...entries[0],template_id:'git_community',document_template_id:'team-dashboard',deployment:'compose',classification:'community',source:{...entries[0].source,repository:'team/dashboard'},localizations:{'en-US':{name:'Team dashboard',description:'Community status board'}}};
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => url.endsWith('/market-catalog') ? Promise.resolve({items:[...entries,community],stale:false,generation:4,checked_at:Date.now()}) : normalFetch(url,init));
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click();
      await waitForAssertion(() => expect(host.querySelectorAll('[data-testid="service-template-row"]')).toHaveLength(5));
      expect(host.textContent).not.toContain('Bundled handoff');
      expect(host.textContent).not.toContain('GitHub templates');
      expect(host.textContent).toContain('All types · 5');
      expect(host.textContent).toContain('Host templates · 1');
      expect(host.textContent).toContain('Container templates · 3');
      expect(host.textContent).toContain('Docker Compose · 1');
      fixture.findButton('Official').click(); await flushPage();
      expect(host.querySelectorAll('[data-testid="service-template-row"]')).toHaveLength(4);
      fixture.findButton('Community').click(); await flushPage();
      expect(host.querySelectorAll('[data-testid="service-template-row"]')).toHaveLength(1);
      expect(host.querySelector('[data-testid="service-template-row"]')?.textContent).toContain('Team dashboard');
      fixture.findButton('Discover').click(); await flushPage();
      const search = host.querySelector<HTMLInputElement>('input[aria-label="Search templates"]')!;
      search.value = 'FLOEGENCE KDE';search.dispatchEvent(new InputEvent('input',{bubbles:true}));await flushPage();
      expect(host.querySelectorAll('[data-testid="service-template-row"]')).toHaveLength(1);
      expect(host.textContent).toContain('linuxserver-webtop-ubuntu-kde');
      Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find(button => controlText(button)?.includes('Host templates'))!.click();
      await vi.waitFor(() => expect(host.querySelector('[data-testid="service-template-category-content"]')?.getAttribute('data-template-category')).toBe('host'));await flushPage();
      expect(host.querySelectorAll('[data-testid="service-template-row"]')).toHaveLength(0);
      fixture.findButton('Reset filters').click();
      await vi.waitFor(() => expect(host.querySelector('[data-testid="service-template-category-content"]')?.getAttribute('data-template-category')).toBe('all'));await flushPage();
      expect(search.value).toBe('');
      expect(host.querySelectorAll('[data-testid="service-template-row"]')).toHaveLength(5);
      fixture.findButton('My templates').click();await flushPage();
      expect(host.querySelectorAll('[data-testid="service-template-row"]')).toHaveLength(0);
      expect(host.textContent).not.toContain('Bundled handoff');
    } finally { dispose(); }
  });

  it('checks again after input changes and requires a new click to deploy', async () => {
    const fixture = installHandoffFixture();
    const pending = deferred<unknown>();
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    let plans = 0;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => url.endsWith('/install-plans') && ++plans > 1 ? pending.promise : normalFetch(url, init));
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      const deploy = fixture.findButton('Deploy');
      const input = host.querySelector<HTMLInputElement>('#install-parameter-display_name')!;
      input.value = 'Updated name'; input.dispatchEvent(new Event('input', {bubbles: true}));
      expect(deploy.disabled).toBe(true);
      deploy.click();
      await flushPage();
      expect(fixture.posts()).toHaveLength(0);
      expect(host.querySelector('[data-testid="managed-workspace-path"]')?.textContent).toBe(fixture.receipt.service.workspace_path);
      pending.resolve({service_id: 'mws-handoff', expires_at_unix_ms: Date.now() + 60000, plan_digest: 'edited-plan', workspace_path: fixture.receipt.service.workspace_path});
      await flushPage();
      expect(fixture.posts()).toHaveLength(0);
      expect(deploy.disabled).toBe(false);
      deploy.click();
      await flushPage();
      expect(JSON.parse(String(fixture.posts()[0][1]?.body))).toMatchObject({plan_digest: 'edited-plan', parameters: {display_name: 'Updated name'}});
    } finally { dispose(); }
  });

  it('shows the managed directory before required inputs and retains it when inputs are cleared', async () => {
    const fixture = installHandoffFixture();
    fixture.template.default_workspace_path = '';
    Object.assign(fixture.template.spec.parameters[1], {required: true});
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      const plans = () => localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url]) => String(url).endsWith('/install-plans')).map(([, options]) => JSON.parse(String(options?.body)));
      expect(plans()).toEqual([expect.objectContaining({workspace_only: true, parameters: {}, accepted_notice_revisions: {}})]);
      expect(host.querySelector('[data-testid="managed-workspace-path"]')?.textContent).toBe(fixture.receipt.service.workspace_path);
      expect(fixture.findButton('Deploy').disabled).toBe(true);
      const input = host.querySelector<HTMLInputElement>('#install-parameter-registry_token')!;
      input.value = 'user-token'; input.dispatchEvent(new Event('input', {bubbles: true}));
      await flushPage();
      expect(fixture.findButton('Deploy').disabled).toBe(false);
      expect(fixture.posts()).toHaveLength(0);
      input.value = ''; input.dispatchEvent(new Event('input', {bubbles: true}));
      await flushPage();
      expect(fixture.findButton('Deploy').disabled).toBe(true);
      expect(plans()).toHaveLength(2);
      expect(host.querySelector('[data-testid="managed-workspace-path"]')?.textContent).toBe(fixture.receipt.service.workspace_path);
    } finally { dispose(); }
  });

  it('keeps real operation details available while the full service view is delayed', async () => {
    const fixture = installHandoffFixture();
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open(); await fixture.submit();
      const row = host.querySelector('[data-testid="managed-install-submission"]');
      fixture.response.resolve(fixture.receipt); // Real CreateResult, deliberately no ServiceView fields.
      await waitForAssertion(() => expect(controlText(row)).toContain('Verifying version'));
      expect(host.querySelector('[data-testid="managed-install-submission"]')).toBe(row);
      row?.querySelector<HTMLButtonElement>('[aria-expanded]')?.click();
      expect(row?.querySelector('[data-testid="managed-operation-disclosure"]')).toBeTruthy();
      expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeNull();
      expect(fixture.posts()).toHaveLength(1);
    } finally { dispose(); }
  });

  it('queries uncertain admission without resubmitting even when the receipt is absent', async () => {
    const fixture = installHandoffFixture(); fixture.setReject(new TypeError('connection lost'));
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open(); await fixture.submit();
      fixture.findButton('Check status').click(); await flushPage();
      expect(fixture.lookupCalls()).toBe(1);
      expect(fixture.posts()).toHaveLength(1);
      fixture.setLookup(fixture.receipt);
      fixture.findButton('Check status').click();
      await waitForAssertion(() => expect(controlText(host.querySelector('[data-testid="managed-install-submission"]'))).toContain('Verifying version'));
      expect(fixture.posts()).toHaveLength(1);
      expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
    } finally { dispose(); }
  });

  it('restores rejected nonsecret inputs and requires fresh review with an empty secret', async () => {
    const fixture = installHandoffFixture(); fixture.setReject(new LocalApiError({status: 409, code: 'INSTALL_PLAN_STALE', message: 'Review again'}));
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      for (const [name, value] of [['display_name', 'My dashboard'], ['registry_token', 'secret-token']]) {
        const input = host.querySelector<HTMLInputElement>(`#install-parameter-${name}`)!;
        input.value = value; input.dispatchEvent(new Event('input', {bubbles: true}));
      }
      await fixture.submit();
      expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
      fixture.findButton('Review installation').click(); await flushPage();
      expect(host.querySelector<HTMLInputElement>('#install-parameter-display_name')?.value).toBe('My dashboard');
      expect(host.querySelector<HTMLInputElement>('#install-parameter-registry_token')?.value).toBe('');
      expect(fixture.findButton('Deploy')).toBeTruthy();
      expect(fixture.posts()).toHaveLength(1);
    } finally { dispose(); }
  });

  it('keeps a newly opened catalog intact when a previous installation receipt arrives', async () => {
    const fixture = installHandoffFixture();
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open(); await fixture.submit();
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')!.click(); await flushPage();
      const drawer = host.querySelector('[data-testid="service-template-drawer"]');
      fixture.response.resolve(fixture.receipt); await flushPage();
      expect(host.querySelector('[data-testid="service-template-drawer"]')).toBe(drawer);
      expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeNull();
      expect(fixture.posts()).toHaveLength(1);
    } finally { dispose(); }
  });

  it('ignores a receipt after the authenticated resource owner changes', async () => {
    const cache = createResourceCache({ storage: { get: async () => null, set: async () => {}, remove: async () => {}, list: async () => [] } });
    const owner = { cache, scope: 'install-original', persistent: false };
    const [access, setAccess] = createSignal({phase: 'ready' as const, generation: 0, scope: '', owner});
    envContextMocks.resourceCacheAccess = access;
    const fixture = installHandoffFixture();
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open(); await fixture.submit();
      setAccess({phase: 'ready', generation: 1, scope: '', owner: { ...owner, scope: 'install-replacement' }}); await flushPage();
      fixture.response.resolve(fixture.receipt); await flushPage();
      expect(host.querySelector('[data-testid="managed-install-submission"]')).toBeNull();
      expect(localApiMocks.fetchLocalApi).not.toHaveBeenCalled();
      expect(notificationMocks.success).not.toHaveBeenCalled();
    } finally { dispose(); cache.dispose(); }
  });

  it('ignores an old preflight when the same template is reopened', async () => {
    const fixture = installHandoffFixture();
    const oldPlan = deferred<{service_id: string; expires_at_unix_ms: number; plan_digest: string; workspace_path: string}>();
    const normalFetch = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    let planRequests = 0;
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => url.endsWith('/install-plans') && planRequests++ === 0 ? oldPlan.promise : normalFetch(url, init));
    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage(); await fixture.open();
      expect(fixture.findButton('Deploy').disabled).toBe(true);
      host.querySelector<HTMLButtonElement>('[data-testid="env-app-drawer-close"]')!.click(); await flushPage();
      await fixture.open();
      oldPlan.resolve({service_id: 'old-service', expires_at_unix_ms: Date.now() + 60000, plan_digest: 'old-plan', workspace_path: '/Users/demo/Services/old-plan'});
      await flushPage();
      expect(fixture.findButton('Deploy').disabled).toBe(false);
      expect(host.querySelector('[data-testid="managed-workspace-path"]')?.getAttribute('data-path')).toBe(fixture.receipt.service.workspace_path);
      expect(fixture.posts()).toHaveLength(0);
    } finally { dispose(); }
  });

  it('immediately hands an install to the list before its receipt arrives without cancelling', async () => {
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null);
    const template = {
      template_id: 'custom-background-install', service_family_id: 'custom-background-install', name: 'Background dashboard', description: 'Dashboard service',
      source: 'custom', deployment: 'container', revision: 1, duplicateable: true, editable: true, available: true,
      recommended_release: recommendedRelease('oci', '1.0.0'), developer_preview: false, notices: [], deployments: [{ deployment: 'container', available: true }],
      default_workspace_path: '/Users/demo/Redeven/workspaces/managed-services/background-dashboard', workspace_roots: [{ id: 'home', label: 'Home', path: '/Users/demo' }],
      spec: { schema_version: 4, kind: 'container', endpoint: { scheme: 'http', path: '/', health_path: '/', startup_timeout_sec: 45 }, container: { image: 'registry.example/dashboard:1.0.0@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', read_only_root: true } },
    };
    const operation = {
      operation_id: 'mop-background-install', service_id: 'mws-background-install', action: 'install' as const,
      state: 'running', stage: 'pulling', progress_current: 2, progress_total: 7,
      progress_detail: { schema_version: 2 as const, transfer: { artifact_reference: template.spec.container.image, artifact_index: 1, artifact_total: 1, completed_layers: 2, total_layers: 5 } },
    };
    const service = {
      service_id: operation.service_id, template_id: template.template_id,
      template_source: 'custom', name: template.name, description: template.description, deployment: 'container',
      workspace_path: template.default_workspace_path, release_status: releaseStatus('oci', '1.0.0'), desired_state: 'running', observed_state: 'installing',
      forward_id: 'managed-background-install', runtime_port: 32101, access_mode: 'unified_proxy',
      active_operation: operation,
    };
    let installed = false;
    let finished = false;
    let streamSignal: AbortSignal | undefined;
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const createRequest = deferred<{ service: typeof service; operation: typeof operation }>();
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/install-plans') return { service_id: 'mws-background-install', expires_at_unix_ms: Date.now() + 60000, plan_digest: 'installation-plan', workspace_path: JSON.parse(String(init?.body)).workspace_path + '/instance' };
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [template] };
      if (url === '/_redeven_proxy/api/managed-web-services' && init?.method === 'GET') {
        return { services: installed ? [{ ...service, observed_state: finished ? 'running' : service.observed_state, active_operation: finished ? undefined : operation }] : [] };
      }
      if (url === '/_redeven_proxy/api/managed-web-services' && init?.method === 'POST') return createRequest.promise;
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url.includes('/cancel') && init?.method === 'POST') throw new Error('Closing the drawer must not cancel deployment');
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockImplementation(async (_url: string, init?: RequestInit) => {
      streamSignal = init?.signal ?? undefined;
      return new Response(new ReadableStream({
        start(controller) {
          streamController = controller;
          controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify(operation)}\n\n`));
        },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });

    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
      await flushPage();
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
      await flushPage();
      Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((button) => controlText(button)?.includes('Container templates'))?.click();
      await vi.waitFor(() => expect(host.querySelector('[data-testid="service-template-category-content"]')?.getAttribute('data-template-category')).toBe('container'));
      await flushPage();
      host.querySelector<HTMLButtonElement>('[data-testid="service-template-primary"]')?.click();
      await flushPage();

      const deploy = host.querySelector<HTMLButtonElement>('[data-testid="managed-install-submit"]')!;
      expect(deploy.disabled).toBe(false);
      deploy.click();

      await waitForAssertion(() => expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/managed-web-services', expect.objectContaining({ method: 'POST' })));
      await flushMicrotasks();
      expect(host.querySelector('[data-testid="service-template-drawer"]')).toBeNull();
      expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeNull();
      expect(controlText(host.querySelector('[data-testid="managed-install-submission"]'))).toContain('Submitting request');
      expect(localApiMocks.fetchLocalApiJSON.mock.calls.filter(([url, init]) => url === '/_redeven_proxy/api/managed-web-services' && init?.method === 'POST')).toHaveLength(1);

      installed = true;
      createRequest.resolve({ service, operation: { ...operation, state: 'pending', stage: 'environment_check', progress_current: 0 } });

      await waitForAssertion(() => expect(host.querySelector('[data-managed-service-id="mws-background-install"] [aria-expanded]')).toBeTruthy());
      const serviceRow = host.querySelector<HTMLElement>('[data-managed-service-id="mws-background-install"]')!;
      const progress = serviceRow.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!;
      expect(controlText(progress)).toContain('Pulling image');
      progress.click();
      expect(controlText(serviceRow.querySelector('[data-testid="managed-service-operation-details"]'))).toContain('2 / 5');
      expect(serviceRow.querySelectorAll('[data-testid="managed-operation-disclosure"]')).toHaveLength(1);
      expect(streamSignal?.aborted).toBe(false);
      expect(localApiMocks.fetchLocalApiJSON.mock.calls.some(([url]) => String(url).includes('/cancel'))).toBe(false);

      finished = true;
      streamController?.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ ...operation, state: 'succeeded', stage: 'completed', progress_current: 7 })}\n\n`));
      streamController?.close();
      await waitForAssertion(() => {
        const updatedRow = host.querySelector<HTMLElement>('[data-managed-service-id="mws-background-install"]')!;
        expect(updatedRow.querySelector('.web-service-status-trigger[aria-expanded]')?.getAttribute('aria-label')).toContain('Completed');
        expect(updatedRow.querySelector('[data-testid="managed-operation-disclosure"]')?.getAttribute('data-presentation-state')).toBe('visible');
        expect(controlText(updatedRow)).toContain('Running');
      });
      expect(openWindow).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('prepares an update inline without replacing the version list or submitting before confirmation', async () => {
    const updateNotice = {
      id: 'interactive-desktop-root-and-network', revision: 2, severity: 'warning',
      acknowledgement_required: true,
    };
    const currentRelease = { schema_version: 1 as const, kind: 'oci' as const, source: 'registry.example/app', tag: '1.0.0', digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' };
    const targetRelease = { ...currentRelease, tag: '1.1.0', digest: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' };
    const candidate = { schema_version: 2 as const, candidate_id: 'candidate-new', source_kind: 'oci' as const, source: targetRelease.source, tag: targetRelease.tag, digest: targetRelease.digest, channel: 'stable' as const, trust: 'registry_verified', selectable: true, relation: 'newer' as const, is_latest_stable: true, verification_status: 'verified' as const };
    const service = {
      service_id: 'mws-desktop', template_id: 'example-desktop-a',
      name: 'Unlocalized Service', description: 'Unlocalized description', template_source: 'builtin', deployment: 'container',
      localizations: { 'en-US': { name: 'Example Desktop', description: 'Managed desktop', notices: { 'interactive-desktop-root-and-network': { title: 'Container root access and outbound network', description: 'Only share this service with trusted users.' } } } },
      workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-desktop-a',
      release_status: { schema_version: 2 as const, current_release: currentRelease, recommended_release: currentRelease, latest_stable_release: targetRelease, latest_stable_relation: 'newer' as const, check_status: 'fresh' as const, checked_at_unix_ms: Date.now() },
      desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-desktop', runtime_port: 32100,
    };
    let operationBody: Record<string, any> | null = null;
    let updatePlanBody: Record<string, any> | null = null;
    let updated = false;
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [{ ...service, release_status: updated ? { ...service.release_status, current_release: targetRelease, latest_stable_relation: 'same' } : service.release_status }] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-desktop/release-candidates' && init?.method === 'POST') return { schema_version: 2, current_release: currentRelease, recommended_release: currentRelease, latest_stable_release: candidate, candidates: [candidate], catalog_status: 'complete', has_more: false, loaded_count: 1, check_status: 'fresh', checked_at_unix_ms: Date.now() };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-desktop/update-plans' && init?.method === 'POST') {
        updatePlanBody = JSON.parse(String(init.body));
        return { schema_version: 4, update_plan_id: 'upl-reviewed', current_release: currentRelease, target_release: targetRelease, notices: [updateNotice], risk_ids: ['non_recommended_release'], expires_at_unix_ms: Date.now() + 60_000 };
      }
      if (url === '/_redeven_proxy/api/managed-web-services/mws-desktop/operations' && init?.method === 'POST') {
        operationBody = JSON.parse(String(init.body));
        updated = true;
        return { operation_id: 'mop-desktop-update', service_id: 'mws-desktop', action: 'update', state: 'pending', stage: 'update_preparing', progress_current: 0, progress_total: 7 };
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(new ReadableStream({
      start(controller) {
        streamController = controller;
        controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-desktop-update', service_id: 'mws-desktop', action: 'update', state: 'running', stage: 'update_preparing', progress_current: 1, progress_total: 7 })}\n\n`));
      },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-version"]')).toBeTruthy());
    expect(host.querySelector('.web-service-update-label')?.textContent).toContain('Update available');
    host.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')?.click();
    await flushPage();
    const releaseDrawerBody = host.querySelector<HTMLElement>('[data-testid="managed-release-drawer-body"]')!;
    expect(releaseDrawerBody.className).toContain('overflow-hidden');
    expect(releaseDrawerBody.getAttribute('data-redeven-workbench-wheel-role')).toBeNull();
    expect(releaseDrawerBody.querySelectorAll('[data-redeven-workbench-wheel-role="local-scroll-viewport"]')).toHaveLength(2);
    host.querySelector<HTMLButtonElement>('[data-release-id="candidate-new"]')?.click();
    await flushPage();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-update-plan"]')).toBeTruthy());
    expect(updatePlanBody).toEqual({ target_candidate_id: 'candidate-new' });
    expect(operationBody).toBeNull();
    expect(host.querySelector('[data-testid="managed-release-candidates"]')).toBeTruthy();
    expect(releaseDrawerBody.querySelectorAll('[data-redeven-workbench-wheel-role="local-scroll-viewport"]')).toHaveLength(2);
    expect(Array.from(host.querySelectorAll('button')).some((button) => controlText(button)?.includes('Review update plan'))).toBe(false);
    const update = host.querySelector<HTMLButtonElement>('[data-testid="managed-release-submit"]');
    expect(update?.disabled).toBe(true);
    const planChecks = host.querySelectorAll<HTMLInputElement>('[data-testid="managed-update-plan"] input[type="checkbox"]');
    expect(planChecks).toHaveLength(1);
    expect(controlText(host.querySelector('[data-testid="managed-release-risk-hints"]'))).toContain('not the version recommended by Redeven');
    planChecks.forEach((checkbox) => checkbox.click());
    await flushPage();
    expect(update?.disabled).toBe(false);
    update?.click();

    await waitForAssertion(() => expect(operationBody).toEqual({
      request_id: expect.any(String),
      action: 'update',
      update_plan_id: 'upl-reviewed',
      accepted_notice_revisions: { 'interactive-desktop-root-and-network': 2 },
    }));
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-update-plan"]')).toBeNull());
    await waitForAssertion(() => expect(host.querySelector('.web-service-status-trigger[aria-expanded]')?.getAttribute('aria-label')).toContain('Update'));
    expect(host.querySelector('[data-testid="managed-operation-progress"]')).toBeNull();
    streamController?.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-desktop-update', service_id: 'mws-desktop', action: 'update', state: 'succeeded', stage: 'completed', progress_current: 7, progress_total: 7 })}\n\n`));
    streamController?.close();
    await waitForAssertion(() => expect(notificationMocks.success).toHaveBeenCalledWith('Managed service updated', expect.any(String)));
  });

  it('shows a localized release-source error instead of the backend message', async () => {
    const service = {
      service_id: 'mws-release-error', template_id: 'example-container',
      name: 'Example Service', template_source: 'builtin', deployment: 'container', workspace_path: '/workspace',
      release_status: releaseStatus('oci', '1.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-release-error', runtime_port: 32102,
    };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-release-error/release-candidates' && init?.method === 'POST') {
        throw new LocalApiError({
          code: 'RELEASE_SOURCE_AUTH_UNAVAILABLE',
          status: 503,
          message: 'Container Registry credentials could not be read from the current engine store.',
        });
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-version"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')?.click();
    await waitForAssertion(() => expect(controlText(host.querySelector('[data-testid="managed-release-candidates"]'))).toContain('Redeven could not read the container engine’s saved registry credentials.'));
    expect(controlText(host)).not.toContain('Container Registry credentials could not be read from the current engine store.');
  });

  it('keeps short request feedback visible while refreshing a stale snapshot without hiding cached releases', async () => {
    const service = {
      service_id: 'mws-stale-feedback', template_id: 'example-container',
      name: 'Example Service', template_source: 'builtin', deployment: 'container', workspace_path: '/workspace',
      release_status: releaseStatus('oci', '1.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-stale-feedback', runtime_port: 32102,
    };
    const candidate = { schema_version: 2, candidate_id: 'cached-release', source_kind: 'oci', source: 'registry.example/app', tag: '1.0.0', channel: 'stable', trust: 'registry_verified', selectable: true, relation: 'same', is_current: true, verification_status: 'verified' };
    const result = { schema_version: 2, candidates: [candidate], catalog_status: 'complete', has_more: false, loaded_count: 1, check_status: 'stale', checked_at_unix_ms: Date.now() };
    const refresh = deferred<any>();
    const actions: string[] = [];
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return Promise.resolve({ templates: [] });
      if (url === '/_redeven_proxy/api/managed-web-services') return Promise.resolve({ services: [service] });
      if (url === '/_redeven_proxy/api/forwards') return Promise.resolve({ forwards: [] });
      if (url === '/_redeven_proxy/api/managed-web-services/mws-stale-feedback/release-candidates') {
        const action = JSON.parse(String(init?.body)).action;
        actions.push(action);
        return action === 'open' ? Promise.resolve(result) : refresh.promise;
      }
      return Promise.reject(new Error(`Unexpected local API call: ${url}`));
    });
    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-version"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')?.click();
    await waitForAssertion(() => expect(actions).toEqual(['open', 'refresh']));
    expect(host.querySelector('[data-release-id="cached-release"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="managed-release-loading-spinner"]')).toBeTruthy();
    refresh.resolve({ ...result, check_status: 'fresh' });
    await flushPage();
    expect(host.querySelector('[data-testid="managed-release-loading-spinner"]')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 140));
    expect(host.querySelector('[data-testid="managed-release-loading-spinner"]')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 180));
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-release-loading-spinner"]')).toBeNull());
    expect(host.querySelector('[data-release-id="cached-release"]')).toBeTruthy();
    const refreshButton = host.querySelector<HTMLButtonElement>('[data-testid="managed-release-candidates"] button[aria-label="Refresh"]');
    expect(refreshButton?.disabled).toBe(false);
  });

  it('always closes and aborts release browsing while the source is loading', async () => {
    const service = {
      service_id: 'mws-release-loading', template_id: 'example-container',
      name: 'Example Service', template_source: 'builtin', deployment: 'container', workspace_path: '/workspace',
      release_status: releaseStatus('oci', '1.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-release-loading', runtime_port: 32102,
    };
    const signals: AbortSignal[] = [];
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return Promise.resolve({ templates: [] });
      if (url === '/_redeven_proxy/api/managed-web-services') return Promise.resolve({ services: [service] });
      if (url === '/_redeven_proxy/api/forwards') return Promise.resolve({ forwards: [] });
      if (url === '/_redeven_proxy/api/managed-web-services/mws-release-loading/release-candidates' && init?.method === 'POST') {
        const signal = init.signal;
        if (signal) signals.push(signal);
        return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
      }
      return Promise.reject(new Error(`Unexpected local API call: ${url}`));
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-version"]')).toBeTruthy());
    const closeActions = [
      () => host.querySelector<HTMLButtonElement>('[data-testid="env-app-drawer-overlay"]')?.click(),
      () => host.querySelector<HTMLButtonElement>('[data-testid="env-app-drawer-close"]')?.click(),
      () => host.querySelector<HTMLElement>('[data-testid="env-app-drawer-mock"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      () => Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="env-app-drawer-mock"] button')).find((button) => controlText(button)?.trim() === 'Cancel')?.click(),
    ];
    for (const close of closeActions) {
      host.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')?.click();
      await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-release-drawer-body"]')).toBeTruthy());
      expect(host.querySelector('[data-testid="managed-release-drawer-body"]')?.closest('[data-testid="dialog-placement-provider"]')?.getAttribute('data-mode')).toBe('global');
      const signal = signals.at(-1);
      expect(signal?.aborted).toBe(false);
      close();
      await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull());
      expect(signal?.aborted).toBe(true);
    }
    expect(controlText(host)).not.toContain('could not load available versions');
  });

  it('ignores a late release response after closing and opening another service', async () => {
    const first = {
      service_id: 'mws-release-first', template_id: 'example-first',
      name: 'First Service', template_source: 'builtin', deployment: 'container', workspace_path: '/first',
      release_status: releaseStatus('oci', '1.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-first', runtime_port: 32103,
    };
    const second = {
      service_id: 'mws-release-second', template_id: 'example-second',
      name: 'Second Service', template_source: 'builtin', deployment: 'container', workspace_path: '/second',
      release_status: releaseStatus('oci', '2.0.0'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-second', runtime_port: 32104,
    };
    const late = deferred<any>();
    const releaseResult = (version: string, candidateID: string) => {
      const identity = releaseStatus('oci', version).current_release;
      const candidate = { schema_version: 2, candidate_id: candidateID, source_kind: 'oci', source: 'registry.example/app', tag: version, channel: 'stable', trust: 'registry_verified', selectable: true, relation: 'same', is_current: true, verification_status: 'verified' };
      return { schema_version: 2, current_release: identity, recommended_release: identity, candidates: [candidate], catalog_status: 'complete', has_more: false, loaded_count: 1, check_status: 'fresh', checked_at_unix_ms: Date.now() };
    };
    localApiMocks.fetchLocalApiJSON.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return Promise.resolve({ templates: [] });
      if (url === '/_redeven_proxy/api/managed-web-services') return Promise.resolve({ services: [first, second] });
      if (url === '/_redeven_proxy/api/forwards') return Promise.resolve({ forwards: [] });
      if (url === '/_redeven_proxy/api/managed-web-services/mws-release-first/release-candidates' && init?.method === 'POST') return late.promise;
      if (url === '/_redeven_proxy/api/managed-web-services/mws-release-second/release-candidates' && init?.method === 'POST') return Promise.resolve(releaseResult('2.0.0', 'candidate-second'));
      return Promise.reject(new Error(`Unexpected local API call: ${url}`));
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-managed-service-id="mws-release-first"]')).toBeTruthy());
    host.querySelector<HTMLElement>('[data-managed-service-id="mws-release-first"]')?.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-release-drawer-body"]')).toBeTruthy());
    Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="env-app-drawer-mock"] button')).find((button) => controlText(button)?.trim() === 'Cancel')?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull());

    host.querySelector<HTMLElement>('[data-managed-service-id="mws-release-second"]')?.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')?.click();
    await waitForAssertion(() => expect(controlText(host.querySelector('[data-testid="managed-release-drawer-body"]'))).toContain('2.0.0'));
    late.resolve(releaseResult('1.0.0', 'candidate-first'));
    await flushPage();
    const drawer = host.querySelector<HTMLElement>('[data-testid="managed-release-drawer-body"]');
    expect(controlText(drawer)).toContain('2.0.0');
    expect(controlText(drawer)).not.toContain('1.0.0');
  });

  it('does not offer an update plan when no different application release is selected', async () => {
    const currentRelease = { schema_version: 1 as const, kind: 'npm' as const, source: '@example/service', registry: 'https://registry.npmjs.org/', version: '1.0.0', integrity: 'sha512-current' };
    const service = {
      service_id: 'mws-host', template_id: 'example-host',
      name: 'Example Service', description: 'Native host service', template_source: 'custom', deployment: 'host',
      workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-host', release_status: { schema_version: 2 as const, current_release: currentRelease, recommended_release: currentRelease, check_status: 'fresh' as const },
      desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-host', runtime_port: 32101,
    };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, _init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-host/release-candidates') return { schema_version: 2, current_release: currentRelease, recommended_release: currentRelease, candidates: [], catalog_status: 'complete', has_more: false, loaded_count: 0, check_status: 'fresh', checked_at_unix_ms: Date.now() };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-version"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')?.click();
    await flushPage();
    expect(host.querySelector('[data-testid="managed-release-keep-current"]')).toBeNull();
    expect(controlText(host)).toContain('Choose a different version to update this service.');
    expect(host.querySelector<HTMLButtonElement>('[data-testid="managed-release-submit"]')?.disabled).toBe(true);
  });

  it('searches the catalog using localized library identity copy', async () => {
    const templates = [
      { template_id: 'example-host', service_family_id: 'example-service', name: 'Unlocalized host name', description: 'Unlocalized host description', localizations: { 'en-US': { name: 'Example Host', description: 'Run directly in this Environment.' } }, source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: false, available: true, recommended_release: recommendedRelease('npm', '0.1.1-rc.2'), developer_preview: true, deployments: [{ deployment: 'host', available: true }], workspace_roots: [] },
      { template_id: 'custom-host', service_family_id: 'custom-host', name: 'Workspace dashboard', description: 'Internal status view', source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: true, available: true, recommended_release: recommendedRelease('npm', '1.0.0'), developer_preview: false, deployments: [{ deployment: 'host', available: true }], workspace_roots: [] },
    ];
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    const search = host.querySelector<HTMLInputElement>('input[aria-label="Search templates"]')!;
    search.value = 'directly';
    search.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await flushPage();

    expect(host.querySelector('[data-template-id="example-host"]')).toBeTruthy();
    expect(host.querySelector('[data-template-id="custom-host"]')).toBeNull();
  });

  it('uses an external template default locale when the user locale is absent', async () => {
    const template = { template_id: 'git_locale', service_family_id: 'git_family', name: 'Metadata name', description: 'Metadata description', default_locale: 'zh-CN', localizations: { 'zh-CN': { name: '示例服务', description: '原始模板的默认语言。' } }, source: 'git', deployment: 'host', revision: 1, available: true, deployments: [{ deployment: 'host', available: true }], workspace_roots: [] };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [template] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    const row = host.querySelector('[data-template-id="git_locale"]');
    expect(controlText(row)).toContain('示例服务');
    expect(controlText(row)).not.toContain('Metadata name');
  });

  it('duplicates a custom service template as an independent custom template', async () => {
    const source = { template_id: 'example-host', service_family_id: 'example-service', name: 'Example Service · Host', description: 'Host deployment', source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: false, available: true, recommended_release: recommendedRelease('npm', '0.1.1-rc.2'), developer_preview: true, deployments: [{ deployment: 'host', available: true }], workspace_roots: [{ id: 'home', label: 'Home', path: '/workspace' }] };
    let duplicateBody: Record<string, unknown> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [source] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-service-templates/example-host/duplicate' && init?.method === 'POST') {
        duplicateBody = JSON.parse(String(init.body));
        return { ...source, template_id: 'tmpl-copy', service_family_id: 'family-copy', source: 'custom', editable: true, name: duplicateBody?.name };
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    document.querySelector<HTMLButtonElement>('button[title="Duplicate"]')?.click();
    await flushPage();
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Duplicate' && !button.title);
    confirm?.click();

    await waitForAssertion(() => expect(duplicateBody).toMatchObject({ name: 'Example Service · Host copy' }));
    expect(String((duplicateBody as Record<string, unknown> | null)?.request_id)).toMatch(/^envapp-/u);
  });

  it('preserves a duplicated declarative npm Host package when saving template edits', async () => {
    const source = {
      template_id: 'tmpl-host-copy', service_family_id: 'family-copy', name: 'Example Service host copy', description: 'Host deployment',
      source: 'custom', deployment: 'host', revision: 1, duplicateable: true, editable: true, available: true, recommended_release: recommendedRelease('npm', '0.1.1-rc.2'), developer_preview: false,
      deployments: [{ deployment: 'host', available: true }], workspace_roots: [{ id: 'home', label: 'Home', path: '/workspace' }],
      spec: { schema_version: 4, kind: 'host', endpoint: { scheme: 'http', path: '/', health_path: '/', startup_timeout_sec: 45 }, host: { start_script: 'exec "$REDEVEN_INSTALL_EXECUTABLE" web --host "$REDEVEN_SERVICE_HOST" --port "$REDEVEN_SERVICE_PORT" --no-open', environment: { SERVICE_MODE: 'preserved' }, npm: { package_name: '@example/service-cli', version: '0.1.1-rc.2', registry_url: 'https://registry.npmjs.org/', executable: 'dsh' } } },
      host_lifecycle_plan: {
		schema_version: 1,
        driver: 'npm_host',
        runtime_bundle: 'node-24.19.0',
        npm: { package_name: '@example/service-cli', version: '0.1.1-rc.2', registry_url: 'https://registry.npmjs.org/', executable: 'dsh' },
        package: { reference: 'example-runtime.tar.gz@sha256:1234', sha256: '1234', size_bytes: 1024 },
        install: { ownership: 'redeven', steps: [
          { kind: 'prepare_managed_directories' },
          { kind: 'prepare_verified_node_runtime', reference: 'node-24.19.0' },
          { kind: 'install_npm_package_without_scripts', command_template: '<managed-node> <managed-npm-cli> install @example/service-cli@0.1.1-rc.2 --package-lock=false --ignore-scripts' },
          { kind: 'remove_temporary_registry_credentials' },
          { kind: 'run_npm_lifecycle_scripts', command_template: '<managed-node> <managed-npm-cli> rebuild --dangerously-allow-all-scripts' },
          { kind: 'verify_npm_release_identity', reference: '@example/service-cli@0.1.1-rc.2' },
        ] },
        start: { ownership: 'template', steps: [{ kind: 'run_template_script', command_template: '<template-start-script>' }] },
        stop: { ownership: 'redeven', steps: [{ kind: 'terminate_managed_process_group' }] },
        uninstall: { ownership: 'redeven', steps: [{ kind: 'remove_managed_installation' }, { kind: 'remove_managed_logs' }, { kind: 'remove_managed_data_on_request' }] },
      },
    };
    let updateBody: Record<string, any> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [source] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-service-templates/tmpl-host-copy' && init?.method === 'PUT') {
        updateBody = JSON.parse(String(init.body));
        return source;
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    host.querySelector<HTMLButtonElement>('[data-testid="service-templates-button"]')?.click();
    await flushPage();
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => controlText(button)?.trim() === 'My templates')!.click();
    await flushPage();
    document.querySelector<HTMLButtonElement>('button[title="Edit template"]')?.click();
    await flushPage();
    expect(controlText(document.querySelector('[data-testid="host-lifecycle-plan"]'))).toContain('<managed-node> <managed-npm-cli> install @example/service-cli@0.1.1-rc.2 --package-lock=false --ignore-scripts');
    expect(controlText(document.querySelector('[data-testid="host-lifecycle-plan"]'))).toContain('Uses the editable command below.');
    expect(controlText(document.querySelector('[data-testid="host-lifecycle-plan"]'))).not.toContain('<template-start-script>');
    expect(controlText(document.querySelector('label[for="template-editor-install-script"]'))).toContain('After-install hook');
    expect(controlText(document.querySelector('#template-editor-install-script-help'))).toContain('No additional command configured.');
    expect((document.querySelector('#template-editor-start-script') as HTMLTextAreaElement | null)?.value).toContain('--no-open');
    const save = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save template');
    save?.click();

    await waitForAssertion(() => expect(updateBody?.spec?.host?.npm).toEqual({ package_name: '@example/service-cli', version: '0.1.1-rc.2', registry_url: 'https://registry.npmjs.org/', executable: 'dsh' }));
    const submitted = updateBody as Record<string, any> | null;
    expect(submitted?.spec?.schema_version).toBe(templateSpecSchema.properties.schema_version.const);
    expect(submitted?.spec?.host?.environment).toEqual({ SERVICE_MODE: 'preserved' });
    expect(updateBody).not.toHaveProperty('host_lifecycle_plan');
  });

  it('restores an active managed operation and exposes cancellation after a page reload', async () => {
    const activeOperation = { operation_id: 'mop-active', service_id: 'mws-1', action: 'retry_install' as const, state: 'running', stage: 'pulling', progress_current: 2, progress_total: 7, progress_detail: { schema_version: 2 as const, transfer: { artifact_reference: 'ghcr.io/runzhliu/example-service:0.1.1-rc.2@sha256:reviewed', artifact_index: 1, artifact_total: 1, completed_layers: 2, total_layers: 5 } } };
    const service = { service_id: 'mws-1', template_id: 'example-service', deployment: 'container', workspace_path: '/workspace', release_status: releaseStatus('oci', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'installing', forward_id: 'managed-forward', runtime_port: 3080, active_operation: activeOperation };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-service-operations/mop-active/cancel' && init?.method === 'POST') return { ...activeOperation, state: 'cancelling' };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify(activeOperation)}\n\n`));
      },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await waitForAssertion(() => expect(controlText(host)).toContain('Pulling image'));
      const trigger = host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!;
      expect(trigger).toBeTruthy();
      expect(controlText(host)).not.toContain('Error');
      trigger.click();
      expect(controlText(host.querySelector('[data-testid="managed-operation-stage-detail"]'))).toContain('ghcr.io/runzhliu/example-service');
      host.querySelector<HTMLButtonElement>('[data-managed-service-id="mws-1"] [data-menu-action="inspect"]')!.click();
      await waitForAssertion(() => expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeTruthy());
      const cancel = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Cancel operation');
      expect(cancel).toBeTruthy();
      cancel?.click();
      await waitForAssertion(() => expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/managed-web-service-operations/mop-active/cancel', { method: 'POST' }));
    } finally {
      dispose();
    }
  });

  it('keeps operation details stable across submission, SSE updates, and service refreshes', async () => {
    const acceptedOperation = {
      operation_id: 'mop-stable-details', service_id: 'mws-stable-details', action: 'start' as const,
      state: 'running', stage: 'starting', progress_current: 1, progress_total: 3,
      progress_detail: {
        schema_version: 2 as const,
        commands: [{ command_id: 'host-start', display: '<managed-executable> serve', state: 'running' as const }],
        output: [{ sequence: 1, command_id: 'host-start', stream: 'stdout' as const, text: 'server preparation started' }],
      },
    };
    let listedOperation: typeof acceptedOperation | null = null;
    const operationRequest = deferred<typeof acceptedOperation>();
    const streamControllers = new Map<string, ReadableStreamDefaultController<Uint8Array>>();
    const service = () => ({
      service_id: 'mws-stable-details', template_id: 'example-host',
      name: 'Example Service', template_source: 'custom', deployment: 'host', workspace_path: '/workspace',
      workspace_ownership: 'user_selected', release_status: releaseStatus('npm', '1.0.0'), desired_state: 'stopped',
      observed_state: listedOperation ? 'starting' : 'stopped', primary_action: 'start', forward_id: 'pf-stable-details', runtime_port: 3000,
      actions: { start: { available: !listedOperation }, stop: { available: false }, restart: { available: false }, retry: { available: false } },
      ...(listedOperation ? { active_operation: { ...listedOperation } } : {}),
    });
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [{ ...service() }] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url.endsWith('/mws-stable-details/operations') && init?.method === 'POST') return operationRequest.promise;
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockImplementation(async (url: string) => {
      const operationID = url.includes('mop-next-details') ? 'mop-next-details' : 'mop-stable-details';
      return new Response(new ReadableStream({
        start(controller) {
          streamControllers.set(operationID, controller);
          if (operationID === acceptedOperation.operation_id) {
            controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify(acceptedOperation)}\n\n`));
          }
        },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });

    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await waitForAssertion(() => expect(host.querySelector('[data-managed-service-id="mws-stable-details"]')).toBeTruthy());
      const start = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Start')!;
      start.click();
      await waitForAssertion(() => expect(host.querySelector('.web-service-status-trigger[aria-expanded]')).toBeTruthy());
      host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!.click();
      expect(host.querySelector('[data-testid="managed-service-operation-details"]')).toBeTruthy();

      listedOperation = acceptedOperation;
      operationRequest.resolve(acceptedOperation);
      await waitForAssertion(() => expect(controlText(host.querySelector('[data-testid="managed-operation-output"]'))).toContain('server preparation started'));
      expect(host.querySelector('.web-service-status-trigger[aria-expanded]')?.getAttribute('aria-expanded')).toBe('true');
      expect(controlText(host.querySelector('[data-testid="managed-operation-command-output"]'))).toContain('<managed-executable> serve');
      const stableRow = host.querySelector('[data-managed-service-id="mws-stable-details"]');
      const stableDisclosure = host.querySelector('[data-testid="managed-operation-disclosure"]');

      host.querySelector<HTMLButtonElement>('[data-testid="web-services-refresh"]')!.click();
      await flushPage();
      expect(host.querySelector('[data-managed-service-id="mws-stable-details"]')).toBe(stableRow);
      expect(host.querySelector('[data-testid="managed-operation-disclosure"]')).toBe(stableDisclosure);
      expect(host.querySelector('.web-service-status-trigger[aria-expanded]')?.getAttribute('aria-expanded')).toBe('true');

      const secondSnapshot = {
        ...acceptedOperation,
        progress_detail: {
          ...acceptedOperation.progress_detail,
          output: [...acceptedOperation.progress_detail.output, { sequence: 2, command_id: 'host-start', stream: 'stderr' as const, text: 'waiting for health check' }],
        },
      };
      streamControllers.get(acceptedOperation.operation_id)!.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify(secondSnapshot)}\n\n`));
      await waitForAssertion(() => expect(controlText(host.querySelector('[data-testid="managed-operation-output"]'))).toContain('waiting for health check'));
      expect(host.querySelector('.web-service-status-trigger[aria-expanded]')?.getAttribute('aria-expanded')).toBe('true');

      host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!.click();
      expect(host.querySelector('[data-testid="managed-service-operation-details"]')).toBeNull();
      streamControllers.get(acceptedOperation.operation_id)!.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ ...secondSnapshot, progress_current: 2 })}\n\n`));
      await flushPage();
      expect(host.querySelector('[data-testid="managed-service-operation-details"]')).toBeNull();

      listedOperation = { ...acceptedOperation, operation_id: 'mop-next-details' };
      host.querySelector<HTMLButtonElement>('[data-testid="web-services-refresh"]')!.click();
      await waitForAssertion(() => expect(host.querySelector('.web-service-status-trigger[aria-expanded]')?.getAttribute('aria-expanded')).toBe('false'));
    } finally {
      dispose();
    }
  });

  it('tracks every resumed service operation without a global list footer', async () => {
    const operationOne = { operation_id: 'mop-one', service_id: 'mws-one', action: 'retry_install' as const, state: 'running', stage: 'pulling', progress_current: 2, progress_total: 7, progress_detail: { schema_version: 2 as const, transfer: { artifact_reference: 'ghcr.io/runzhliu/example-service:0.1.1-rc.2@sha256:one', artifact_index: 1, artifact_total: 1, completed_layers: 2, total_layers: 5 } } };
    const operationTwo = { operation_id: 'mop-two', service_id: 'mws-two', action: 'start' as const, state: 'running', stage: 'starting', progress_current: 4, progress_total: 7 };
    const services = [
      { service_id: 'mws-one', template_id: 'example-container', name: 'Example Service', deployment: 'container', workspace_path: '/one', release_status: releaseStatus('oci', '1'), desired_state: 'running', observed_state: 'error', primary_action: 'inspect', forward_id: 'pf-one', runtime_port: 3001, active_operation: operationOne },
      { service_id: 'mws-two', template_id: 'example-desktop-b', name: 'Debian desktop', deployment: 'container', workspace_path: '/two', release_status: releaseStatus('oci', '1'), desired_state: 'running', observed_state: 'stopped', primary_action: 'start', forward_id: 'pf-two', runtime_port: 3002, active_operation: operationTwo },
      { service_id: 'mws-idle', template_id: 'custom-idle', name: 'Idle service', deployment: 'container', workspace_path: '/idle', release_status: releaseStatus('oci', '1'), desired_state: 'stopped', observed_state: 'stopped', primary_action: 'start', forward_id: 'pf-idle', runtime_port: 3003 },
    ];
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockImplementation(async (url: string) => {
      const operation = url.includes('mop-one') ? operationOne : url.includes('mop-two') ? operationTwo : null;
      if (!operation) throw new Error(`Unexpected event stream: ${url}`);
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify(operation)}\n\n`));
        },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });

    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await waitForAssertion(() => expect(host.querySelectorAll('.web-service-status-trigger[aria-expanded]')).toHaveLength(2));
      const rows = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="managed-service-row"]'));
      const firstRow = rows.find((row) => row.dataset.managedServiceId === 'mws-one')!;
      firstRow.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')?.click();
      expect(controlText(firstRow.querySelector('[data-testid="managed-operation-stage-detail"]'))).toContain('example-service');
      expect(firstRow.querySelector('[role="progressbar"] .animate-indeterminate')).toBeTruthy();
      expect(firstRow.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBeNull();
      expect(rows.find((row) => row.dataset.managedServiceId === 'mws-idle')?.querySelector('.web-service-status-trigger[aria-expanded]')).toBeNull();
      expect(localApiMocks.fetchLocalApi).toHaveBeenCalledWith(expect.stringContaining('mop-one/events'), expect.objectContaining({ method: 'GET' }));
      expect(localApiMocks.fetchLocalApi).toHaveBeenCalledWith(expect.stringContaining('mop-two/events'), expect.objectContaining({ method: 'GET' }));
      expect(host.querySelector('[data-testid="unified-web-services-list"]')?.parentElement?.querySelector(':scope > [data-testid="managed-operation-progress"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('keeps simultaneous service actions on independent event streams', async () => {
    const baseServices = [
      { service_id: 'mws-first', template_id: 'custom-first', name: 'First service', deployment: 'container', workspace_path: '/first', release_status: releaseStatus('oci', '1'), desired_state: 'stopped', observed_state: 'stopped', primary_action: 'start', forward_id: 'pf-first', runtime_port: 3001, actions: { start: { available: true }, stop: { available: false }, restart: { available: false }, retry: { available: false } } },
      { service_id: 'mws-second', template_id: 'custom-second', name: 'Second service', deployment: 'container', workspace_path: '/second', release_status: releaseStatus('oci', '1'), desired_state: 'stopped', observed_state: 'stopped', primary_action: 'start', forward_id: 'pf-second', runtime_port: 3002, actions: { start: { available: true }, stop: { available: false }, restart: { available: false }, retry: { available: false } } },
    ];
    const runningFirst = { operation_id: 'mop-first', service_id: 'mws-first', action: 'start' as const, state: 'running', stage: 'starting', progress_current: 4, progress_total: 7 };
    const runningSecond = { ...runningFirst, operation_id: 'mop-second', service_id: 'mws-second' };
    const operations = new Map<string, typeof runningFirst>();
    const streamControllers = new Map<string, ReadableStreamDefaultController<Uint8Array>>();
    const streamSignals = new Map<string, AbortSignal>();
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') {
        return {
          services: baseServices.map((service) => {
            const active = operations.get(service.service_id);
            return active ? { ...service, active_operation: active } : service;
          }),
        };
      }
      if (url.endsWith('/mws-first/operations') && init?.method === 'POST') {
        operations.set(runningFirst.service_id, runningFirst);
        return runningFirst;
      }
      if (url.endsWith('/mws-second/operations') && init?.method === 'POST') {
        operations.set(runningSecond.service_id, runningSecond);
        return runningSecond;
      }
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockImplementation(async (url: string, init?: RequestInit) => {
      const operation = url.includes('mop-first') ? runningFirst : url.includes('mop-second') ? runningSecond : null;
      if (!operation) throw new Error(`Unexpected event stream: ${url}`);
      if (init?.signal) streamSignals.set(operation.operation_id, init.signal);
      return new Response(new ReadableStream({
        start(controller) {
          streamControllers.set(operation.operation_id, controller);
          controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify(operation)}\n\n`));
        },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    });

    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await waitForAssertion(() => expect(host.querySelectorAll('[data-testid="managed-service-row"]')).toHaveLength(2));
      for (const serviceID of ['mws-first', 'mws-second']) {
        Array.from(host.querySelectorAll<HTMLButtonElement>(`[data-managed-service-id="${serviceID}"] button`))
          .find((button) => controlText(button)?.trim() === 'Start')?.click();
      }
      await waitForAssertion(() => expect(host.querySelectorAll('.web-service-status-trigger[aria-expanded]')).toHaveLength(2));
      await waitForAssertion(() => {
        expect(streamSignals.get('mop-first')?.aborted).toBe(false);
        expect(streamSignals.get('mop-second')?.aborted).toBe(false);
      });

      operations.clear();
      for (const operation of [runningFirst, runningSecond]) {
        const controller = streamControllers.get(operation.operation_id)!;
        controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify({ ...operation, state: 'succeeded', stage: 'completed', progress_current: 7 })}\n\n`));
        controller.close();
      }
      await waitForAssertion(() => {
        const triggers = host.querySelectorAll('.web-service-status-trigger[aria-expanded]');
        expect(triggers).toHaveLength(2);
        for (const trigger of triggers) expect(trigger.getAttribute('aria-label')).toContain('Completed');
      });
    } finally {
      dispose();
    }
  });

  it('shows start submission in the owning row before the operation request returns', async () => {
    const service = { service_id: 'mws-retry', template_id: 'example-container', name: 'Example Service', template_source: 'builtin', deployment: 'container', workspace_path: '/workspace', release_status: releaseStatus('oci', '0.1.1-rc.2'), desired_state: 'stopped', observed_state: 'stopped', primary_action: 'start', forward_id: 'pf-retry', runtime_port: 3080, actions: { start: { available: true }, stop: { available: false }, restart: { available: true }, retry: { available: true } } };
    const operationRequest = deferred<any>();
    const running = { operation_id: 'mop-retry', service_id: service.service_id, action: 'start' as const, state: 'running', stage: 'pulling', progress_current: 2, progress_total: 7 };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-retry/operations' && init?.method === 'POST') return operationRequest.promise;
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`event: snapshot\ndata: ${JSON.stringify(running)}\n\n`));
      },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    const dispose = render(() => <EnvPortForwardsPage />, host);
    try {
      await waitForAssertion(() => expect(host.querySelector('[data-managed-service-id="mws-retry"]')).toBeTruthy());
      Array.from(host.querySelectorAll<HTMLButtonElement>('[data-managed-service-id="mws-retry"] button')).find((button) => controlText(button)?.trim() === 'Start')?.click();
      await flushMicrotasks();

      const submitting = host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!;
      expect(controlText(submitting)).toContain('Submitting request');
      expect(host.querySelector('[data-testid="managed-operation-header"]')).toBeNull();
      submitting.click();
      expect(controlText(host.querySelector('[data-testid="managed-operation-header"]'))).toContain('0/3');
      expect(controlText(host.querySelector('[data-managed-service-id="mws-retry"]'))).not.toContain('Error');

      operationRequest.resolve(running);
      await waitForAssertion(() => expect(controlText(host.querySelector('.web-service-status-trigger[aria-expanded]'))).toContain('Pulling image'));
    } finally {
      dispose();
    }
  });

  it('opens the managed settings owner and runs reconfigure through the shared operation stream', async () => {
    const service = {
      service_id: 'mws-settings', template_id: 'custom-container', template_source: 'custom',
      name: 'Team dashboard', description: 'Managed dashboard', deployment: 'container', workspace_path: '/workspace', release_status: releaseStatus('oci', '1'),
      desired_state: 'stopped', observed_state: 'stopped', primary_action: 'start', forward_id: 'pf-settings', runtime_port: 3000,
    };
    const settings = {
      service_id: service.service_id, name: service.name, description: service.description, access_mode: 'unified_proxy',
      deployment: 'container', template_source: 'custom', observed_state: 'stopped', primary_action: 'start', configuration_revision: 3,
      configuration_sha256: 'configuration-sha', parameters: {},
      runtime: { container: { entrypoint: '', command: [], environment: [], labels: {}, restart_policy: 'no', network_mode: 'bridge', ports: [], mounts: [], cpus: 0, memory_bytes: 0, pids_limit: 512, shm_size_bytes: 0, cap_add: [], cap_drop: ['ALL'], devices: [], privileged: false, read_only_root: true, security_opts: ['no-new-privileges:true'], user: '' } },
    };
    const running = { operation_id: 'mop-reconfigure', service_id: service.service_id, action: 'reconfigure' as const, state: 'running', stage: 'rebuilding_runtime', progress_current: 3, progress_total: 5 };
    let preflightBody: Record<string, any> | null = null;
    let operationBody: Record<string, any> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-settings/settings' && init?.method === 'GET') return settings;
      if (url === '/_redeven_proxy/api/managed-web-services/mws-settings/reconfigure/preflight' && init?.method === 'POST') {
        preflightBody = JSON.parse(String(init.body));
        return { configuration_revision: 3, plan_digest: 'exact-plan', changed_sections: ['runtime'], risks: [], requires_rebuild: true };
      }
      if (url === '/_redeven_proxy/api/managed-web-services/mws-settings/operations' && init?.method === 'POST') {
        operationBody = JSON.parse(String(init.body));
        return running;
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(`event: snapshot\ndata: ${JSON.stringify({ ...running, state: 'succeeded', stage: 'completed', progress_current: 5 })}\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => {
      const session = createSettingsSession(); session.setPresent(true);
      envContextMocks.openSettings.mockImplementation((section, options) => session.open({ section, resource: options?.resource }));
      return <SettingsPanelContext.Provider value={{ ...session, register: () => () => {} }}><EnvPortForwardsPage /><Show when={session.target()}><EnvPortForwardsPage settingsOnly /></Show></SettingsPanelContext.Provider>;
    }, host);
    await waitForAssertion(() => expect(host.querySelector('[data-managed-service-id="mws-settings"]')).toBeTruthy());
    Array.from(host.querySelectorAll<HTMLButtonElement>('[data-managed-service-id="mws-settings"] button')).find((button) => controlText(button)?.trim() === 'Settings')?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="managed-service-settings"]')).toBeTruthy());
    Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((tab) => controlText(tab)?.trim() === 'Parameters')?.click();
    await waitForAssertion(() => expect(host.querySelector('input[placeholder="/usr/local/bin/start"]')).not.toBeNull());
    const entrypoint = host.querySelector<HTMLInputElement>('input[placeholder="/usr/local/bin/start"]')!;
    entrypoint.value = '/usr/local/bin/dashboard';
    entrypoint.dispatchEvent(new InputEvent('input', { bubbles: true }));
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Review changes')?.click();
    await waitForAssertion(() => expect(preflightBody).toMatchObject({ configuration_revision: 3, runtime: { container: { entrypoint: '/usr/local/bin/dashboard' } } }));
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Apply configuration')?.click();
    await waitForAssertion(() => expect(operationBody).toMatchObject({ action: 'reconfigure', reconfigure: { plan_digest: 'exact-plan', draft: { configuration_revision: 3 } } }));
    await waitForAssertion(() => expect(!host.querySelector('[data-testid="managed-service-settings"]') || !!host.querySelector('[data-testid="managed-service-settings"]')?.closest('[hidden]')).toBe(true));
    await waitForAssertion(() => expect(localApiMocks.fetchLocalApi).toHaveBeenCalledWith(expect.stringContaining('mop-reconfigure/events'), expect.objectContaining({ method: 'GET', priority: 'low' })));
  });

  it('waits for the service list before declaring a settings deep link unavailable', async () => {
    let finish!: () => void;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return new Promise(resolve => { finish = () => resolve({ services: [] }); });
      throw new Error(`Unexpected local API call: ${url}`);
    });
    render(() => {
      const session = createSettingsSession(); session.setPresent(true); session.open({ section: 'services', resource: 'removed' });
      return <SettingsPanelContext.Provider value={{ ...session, register: () => () => {} }}><EnvPortForwardsPage settingsOnly /></SettingsPanelContext.Provider>;
    }, host);
    await waitForAssertion(() => expect(finish).toBeTypeOf('function'));
    expect(host.textContent).toContain('Loading web services');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    finish();
    await waitForAssertion(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain('This settings target is no longer available.'));
    expect(host.textContent).not.toContain('No web services yet');
  });

  it('distinguishes a failed service settings list from an empty list and retries only that list', async () => {
    let attempts = 0;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') {
        if (++attempts === 1) throw new Error('Service list unavailable');
        return { services: [] };
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });
    render(() => {
      const session = createSettingsSession(); session.setPresent(true); session.open({ section: 'services' });
      return <SettingsPanelContext.Provider value={{ ...session, register: () => () => {} }}><EnvPortForwardsPage settingsOnly /></SettingsPanelContext.Provider>;
    }, host);
    await waitForAssertion(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain('Failed to load web services'));
    expect(host.textContent).not.toContain('No web services yet');
    const before = localApiMocks.fetchLocalApiJSON.mock.calls.length;
    host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await waitForAssertion(() => expect(host.textContent).toContain('No web services yet'));
    expect(localApiMocks.fetchLocalApiJSON.mock.calls.slice(before).map(([path]) => path)).toEqual(['/_redeven_proxy/api/managed-web-services']);
  });

  it('reports start failures with the start action title', async () => {
    const service = { service_id: 'mws-retry', template_id: 'example-container', name: 'Example Service', template_source: 'builtin', deployment: 'container', workspace_path: '/workspace', release_status: releaseStatus('oci', '0.1.1-rc.2'), desired_state: 'stopped', observed_state: 'stopped', primary_action: 'start', forward_id: 'pf-retry', runtime_port: 3080, actions: { start: { available: true }, stop: { available: false }, restart: { available: true }, retry: { available: true } } };
    const running = { operation_id: 'mop-retry', service_id: service.service_id, action: 'start' as const, state: 'running', stage: 'pulling', progress_current: 2, progress_total: 7 };
    const failed = { ...running, state: 'failed', stage: 'failed', error_code: 'IMAGE_REGISTRY_UNAVAILABLE', error_message: 'The container image registry is unavailable.' };
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-retry/operations' && init?.method === 'POST') return running;
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(`event: snapshot\ndata: ${JSON.stringify(failed)}\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-managed-service-id="mws-retry"]')).toBeTruthy());
    Array.from(host.querySelectorAll<HTMLButtonElement>('[data-managed-service-id="mws-retry"] button')).find((button) => controlText(button)?.trim() === 'Start')?.click();

    await waitForAssertion(() => expect(notificationMocks.error).toHaveBeenCalledWith('Failed to start service', 'The image registry is unavailable. Check the network connection, then retry.'));
    expect(controlText(host.querySelector('.web-service-status-trigger[aria-expanded]'))).toContain('Failed');
    host.querySelector<HTMLButtonElement>('.web-service-status-trigger[aria-expanded]')!.click();
    expect(host.querySelector('[data-testid="managed-operation-disclosure"]')?.getAttribute('data-presentation-state')).toBe('visible');
    host.querySelector<HTMLButtonElement>('[data-managed-service-id="mws-retry"] [data-menu-action="inspect"]')!.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeTruthy());
    const drawer = host.querySelector<HTMLElement>('[data-testid="service-management-drawer"]')!;
    const summary = drawer.querySelector<HTMLElement>('.service-operation-summary:not([data-details])')!;
    const reason = 'The image registry is unavailable. Check the network connection, then retry.';
    expect(summary.querySelector('[role="alert"] h4')?.textContent).toBe(reason);
    expect(summary.querySelector('.service-operation-result-recovery')).toBeNull();
    summary.querySelector<HTMLButtonElement>('.service-operation-summary-actions button')!.click();
    expect(summary.closest('[hidden]')).not.toBeNull();
    const detail = host.querySelector<HTMLElement>('.service-management-execution')!;
    expect(detail.closest('[hidden]')).toBeNull();
    expect(detail.querySelector('[role="alert"] h4')?.textContent).toBe(reason);
    expect(detail.querySelector('[role="log"]')).toBeNull();
    expect(notificationMocks.error).not.toHaveBeenCalledWith('Failed to open service', expect.anything());
  });

  it('uninstalls a managed service while retaining its data by default', async () => {
    const service = { service_id: 'mws-1', template_id: 'example-service', deployment: 'host', workspace_path: '/workspace', workspace_ownership: 'user_selected' as const, release_status: releaseStatus('npm', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-forward', runtime_port: 3080 };
    let removed = false;
    let operationBody: Record<string, unknown> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: removed ? [] : [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-1/operations' && init?.method === 'POST') {
        operationBody = JSON.parse(String(init.body));
        removed = true;
        return { operation_id: 'mop-uninstall', service_id: 'mws-1', state: 'pending', stage: 'stopping', progress_current: 0, progress_total: 7 };
      }
      if (url.endsWith('/management-plans')) return { plan_digest: 'reviewed-plan', request: JSON.parse(String(init?.body)), path: 'uninstall', blockers: [], facts: { presence: 'present', runtime: 'running', checked_at_unix_ms: 1, resources: [] } };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-uninstall', service_id: 'mws-1', state: 'succeeded', stage: 'completed', progress_current: 7, progress_total: 7 })}\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector<HTMLButtonElement>('button[title="Uninstall"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('button[title="Uninstall"]')?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeTruthy());
    await flushPage();
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="service-management-footer"] button')).filter((button) => controlText(button)?.trim() === 'Keep data and complete uninstall').at(-1)!;
    await waitForAssertion(() => expect(confirm.disabled).toBe(false));
    confirm.click();
    await waitForAssertion(() => expect(operationBody).toMatchObject({ action: 'uninstall', plan_digest: 'reviewed-plan' }));
    expect(operationBody).not.toMatchObject({ delete_data: true });
    expect(operationBody).not.toMatchObject({ delete_workspace: true });
  });

  it('deletes service data without implicitly deleting the workspace', async () => {
    envContextMocks.env = Object.assign(
      () => ({ permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true } }),
      { state: 'ready', loading: false, error: null },
    );
    const service = { service_id: 'mws-1', template_id: 'example-service', deployment: 'host', workspace_path: '/workspace', workspace_ownership: 'user_selected' as const, release_status: releaseStatus('npm', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'running', primary_action: 'stop', forward_id: 'managed-forward', runtime_port: 3080 };
    let operationBody: Record<string, unknown> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: operationBody ? [] : [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-1/operations' && init?.method === 'POST') {
        operationBody = JSON.parse(String(init.body));
        return { operation_id: 'mop-delete', service_id: 'mws-1', state: 'pending', stage: 'stopping', progress_current: 0, progress_total: 7 };
      }
      if (url.endsWith('/management-plans')) return { plan_digest: 'reviewed-plan', request: JSON.parse(String(init?.body)), path: 'uninstall', blockers: [], facts: { presence: 'present', runtime: 'running', checked_at_unix_ms: 1, resources: [] } };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-delete', service_id: 'mws-1', state: 'succeeded', stage: 'completed', progress_current: 7, progress_total: 7 })}\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector<HTMLButtonElement>('button[title="Uninstall"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('button[title="Uninstall"]')?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeTruthy());
    const drawer = host.querySelector<HTMLElement>('[data-testid="service-management-drawer"]')!;
    const label = Array.from(drawer.querySelectorAll('label')).find((item) => controlText(item)?.includes('Delete service data'))!;
    label.querySelector<HTMLInputElement>('input')?.click();
    await flushPage();
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="service-management-footer"] button')).filter((button) => controlText(button)?.trim() === 'Uninstall').at(-1)!;
    await waitForAssertion(() => expect(confirm.disabled).toBe(false));
    confirm.click();
    await waitForAssertion(() => expect(operationBody).toMatchObject({ action: 'uninstall', plan_digest: 'reviewed-plan' }));
    expect(operationBody).toMatchObject({ delete_data: true });
    expect(operationBody).not.toMatchObject({ delete_workspace: true });
  });

  it('deletes the workspace independently from service data', async () => {
    envContextMocks.env = Object.assign(
      () => ({ permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true } }),
      { state: 'ready', loading: false, error: null },
    );
    const service = {
      service_id: 'mws-dedicated', template_id: 'example-service', deployment: 'host',
      workspace_path: '/Users/demo/Redeven/workspaces/managed-services/example-service', workspace_ownership: 'redeven_created' as const,
      release_status: releaseStatus('npm', '0.1.1-rc.2'), desired_state: 'running', observed_state: 'running', primary_action: 'stop',
      forward_id: 'managed-forward', runtime_port: 3080,
    };
    let operationBody: Record<string, unknown> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/managed-web-services/catalog') return { templates: [] };
      if (url === '/_redeven_proxy/api/managed-web-services') return { services: operationBody ? [] : [service] };
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/managed-web-services/mws-dedicated/operations' && init?.method === 'POST') {
        operationBody = JSON.parse(String(init.body));
        return { operation_id: 'mop-delete-dedicated', service_id: service.service_id, state: 'pending', stage: 'stopping', progress_current: 0, progress_total: 7 };
      }
      if (url.endsWith('/management-plans')) return { plan_digest: 'reviewed-plan', request: JSON.parse(String(init?.body)), path: 'uninstall', blockers: [], facts: { presence: 'present', runtime: 'running', checked_at_unix_ms: 1, resources: [] } };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    localApiMocks.fetchLocalApi.mockResolvedValue(new Response(`event: snapshot\ndata: ${JSON.stringify({ operation_id: 'mop-delete-dedicated', service_id: service.service_id, state: 'succeeded', stage: 'completed', progress_current: 7, progress_total: 7 })}\n\n`, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector<HTMLButtonElement>('button[title="Uninstall"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('button[title="Uninstall"]')?.click();
    await waitForAssertion(() => expect(host.querySelector('[data-testid="service-management-drawer"]')).toBeTruthy());
    const drawer = host.querySelector<HTMLElement>('[data-testid="service-management-drawer"]')!;
    const label = Array.from(drawer.querySelectorAll('label')).find((item) => controlText(item)?.includes('Delete workspace'))!;
    label.querySelector<HTMLInputElement>('input')?.click();
    await flushPage();
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="service-management-footer"] button')).filter((button) => controlText(button)?.trim() === 'Uninstall').at(-1)!;
    await waitForAssertion(() => expect(confirm.disabled).toBe(false));
    confirm.click();
    await waitForAssertion(() => expect(operationBody).toMatchObject({ action: 'uninstall', plan_digest: 'reviewed-plan' }));
    expect(operationBody).not.toMatchObject({ delete_data: true });
    expect(operationBody).toMatchObject({ delete_workspace: true });
  });

  it('uses Web Services copy for the product surface', async () => {
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    expect(controlText(host)).toContain('Web Services');
    expect(controlText(host)).toContain('Add Service');
    expect(controlText(host)).not.toContain('Port Forwards');
  });

  it('explains an unsupported saved service target without a destructive error state', async () => {
    render(() => (
      <CreateForwardDialog
        open
        loading={false}
        onOpenChange={() => undefined}
        onCreate={() => undefined}
      />
    ), host);
    await flushPage();

    const input = host.querySelector<HTMLInputElement>('[data-testid="web-service-dialog-target"]');
    const guidance = host.querySelector<HTMLElement>('[data-testid="web-service-dialog-target-guidance"]');
    expect(input).toBeTruthy();
    expect(controlText(guidance)).toContain('loopback address');

    if (input) {
      input.value = 'baidu.com';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    await flushMicrotasks();

    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(input?.className).toContain('border-warning/45');
    expect(input?.className).not.toContain('border-destructive');
    expect(guidance?.getAttribute('role')).toBe('alert');
    expect(guidance?.className).toContain('border-warning/25');
    expect(guidance?.className).not.toContain('text-destructive');
    expect(controlText(guidance)).toContain('Available only inside this Environment');
    expect(controlText(guidance)).toContain('Public websites and LAN addresses');
    expect(controlText(guidance)).toContain('127.0.0.1');
    const dialogAddButton = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => controlText(button)?.trim() === 'Add Service');
    expect(dialogAddButton?.disabled).toBe(true);
    expect(localApiMocks.fetchLocalApiJSON).not.toHaveBeenCalledWith(
      '/_redeven_proxy/api/forwards',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('opens a local service through the protected proxy after touching it', async () => {
    const assign = vi.fn();
    const close = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close } as unknown as Window);

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const openButton = host.querySelector<HTMLButtonElement>('[data-testid="port-forward-row"] button');
    expect(openButton).toBeTruthy();
    openButton?.click();

    await waitForAssertion(() => {
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/forwards/forward-1/touch', { method: 'POST', headers: undefined, sessionBound: true });
      expect(assign).toHaveBeenCalledWith('https://localhost/pf/forward-1/');
    });
    expect(close).not.toHaveBeenCalled();
  });

  it('opens a deep-link address as a temporary session without adding a saved service', async () => {
    const assign = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close: vi.fn() } as unknown as Window);
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/forward-sessions') {
        return {
          forward: { forward_id: 'temporary-1', target_url: 'http://localhost:3000' },
          app_path: '/docs?tab=api',
          ephemeral: true,
        };
      }
      if (url === '/_redeven_proxy/api/forwards/temporary-1/touch') return { forward_id: 'temporary-1' };
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    const addressInput = host.querySelector('[data-testid="web-service-address-input"]') as HTMLInputElement | null;
    expect(addressInput).toBeTruthy();
    if (addressInput) {
      addressInput.value = '3000/docs?tab=api';
      addressInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    host.querySelector<HTMLFormElement>('[data-testid="web-service-address-form"]')?.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));

    await waitForAssertion(() => {
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/forward-sessions', {
        method: 'POST', headers: undefined, sessionBound: true,
        body: JSON.stringify({ target: '3000/docs?tab=api' }),
      });
      expect(assign).toHaveBeenCalledWith('https://localhost/pf/temporary-1/docs?tab=api');
      expect(addressInput?.value).toBe('http://localhost:3000/docs?tab=api');
      expect(controlText(host)).toContain('Temporary');
      expect(controlText(host)).toContain('Save service');
    });
  });

  it('explains the address scope inline and rejects unsupported input without opening a window', async () => {
    const openWindow = vi.spyOn(window, 'open');
    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const input = host.querySelector<HTMLInputElement>('[data-testid="web-service-address-input"]');
    const guidance = host.querySelector<HTMLElement>('[data-testid="web-service-address-guidance"]');
    expect(controlText(guidance)).toContain('Local services only');
    expect(controlText(guidance)).toContain('loopback address');

    if (input) {
      input.value = 'baidu.com';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    host.querySelector<HTMLFormElement>('[data-testid="web-service-address-form"]')?.dispatchEvent(
      new SubmitEvent('submit', { bubbles: true, cancelable: true }),
    );
    await flushMicrotasks();

    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(guidance?.getAttribute('role')).toBe('alert');
    expect(guidance?.className).toContain('border-warning/25');
    expect(guidance?.className).not.toContain('text-destructive');
    expect(controlText(guidance)).toContain('Available only inside this Environment');
    expect(controlText(guidance)).toContain('127.0.0.1');
    expect(openWindow).not.toHaveBeenCalled();
    expect(localApiMocks.fetchLocalApiJSON).not.toHaveBeenCalledWith(
      '/_redeven_proxy/api/forward-sessions',
      expect.anything(),
    );
    expect(notificationMocks.error).not.toHaveBeenCalled();
  });

  it.each([false, true])('preserves the temporary URL when saving (edited: %s)', async (edited) => {
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign: vi.fn() }, close: vi.fn() } as unknown as Window);
    let saveBody: Record<string, unknown> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/forward-sessions') return {
        forward: { forward_id: 'temporary-save', target_url: 'http://localhost:3000', name: '', description: '' },
        app_path: '/967d185dad?view=details#section',
        ephemeral: true,
      };
      if (url === '/_redeven_proxy/api/forwards/temporary-save/touch') return { forward_id: 'temporary-save' };
      if (url === '/_redeven_proxy/api/forward-sessions/temporary-save/save' && init?.method === 'POST') {
        saveBody = JSON.parse(String(init.body));
        return { forward_id: 'temporary-save', target_url: 'http://localhost:4173', name: saveBody?.name, description: saveBody?.description };
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    const addressInput = host.querySelector<HTMLInputElement>('[data-testid="web-service-address-input"]')!;
    addressInput.value = '3000/967d185dad?view=details#section';
    addressInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
    host.querySelector<HTMLFormElement>('[data-testid="web-service-address-form"]')?.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    await waitForAssertion(() => expect(controlText(host)).toContain('Save service'));
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save service')?.click();
    await flushPage();

    expect(controlText(host)).toContain('Save Web Service');
    const target = host.querySelector<HTMLInputElement>('#web-service-metadata-target')!;
    expect(target.value).toBe('http://localhost:3000/967d185dad?view=details#section');
    if (edited) {
      target.value = '4173/edited?mode=full#content';
      target.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    const name = host.querySelector<HTMLInputElement>('#web-service-metadata-name')!;
    expect(name.value).toBe('localhost:3000');
    name.value = 'Local documentation';
    name.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const dialog = Array.from(host.querySelectorAll('h2')).find((heading) => controlText(heading) === 'Save Web Service')?.parentElement;
    Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => controlText(button)?.trim() === 'Save service')?.click();

    await waitForAssertion(() => expect(saveBody).toEqual({ target: edited ? '4173/edited?mode=full#content' : 'http://localhost:3000/967d185dad?view=details#section', name: 'Local documentation', description: '', access_mode: 'unified_proxy' }));
  });

  it('opens a saved service at its persisted default path', async () => {
    const assign = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close: vi.fn() } as unknown as Window);
    const original = localApiMocks.fetchLocalApiJSON.getMockImplementation()!;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      const result = await original(url);
      if (url === '/_redeven_proxy/api/forwards') result.forwards[0].default_app_path = '/967d185dad?view=details#section';
      return result;
    });
    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="port-forward-row"]')).toBeTruthy());
    const row = host.querySelector('[data-testid="port-forward-row"]')!;
    expect(controlText(row)).toContain('http://localhost:3000/967d185dad?view=details#section');
    Array.from(row.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Open')?.click();
    await waitForAssertion(() => expect(assign).toHaveBeenCalled());
    expect(String(assign.mock.calls[0][0])).toContain('/967d185dad?view=details#section');
  });

  it('updates the name of an already saved service', async () => {
    let updateBody: Record<string, unknown> | null = null;
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/forwards' && (!init?.method || init.method === 'GET')) return {
        forwards: [{
          forward_id: 'forward-1', target_url: 'http://localhost:3000', default_app_path: '/967d185dad?view=details#section', name: 'Demo Forward', description: 'Browser preview', health_path: '/', insecure_skip_verify: false,
          created_at_unix_ms: 1, updated_at_unix_ms: 1, last_opened_at_unix_ms: 1, health: { status: 'unknown', last_checked_at_unix_ms: 0, latency_ms: 0, last_error: '' },
        }],
      };
      if (url === '/_redeven_proxy/api/forwards/forward-1' && init?.method === 'PATCH') {
        updateBody = JSON.parse(String(init.body));
        return { forward_id: 'forward-1', target_url: 'http://localhost:3000', ...updateBody };
      }
      throw new Error(`Unexpected local API call: ${url}`);
    });

    render(() => <EnvPortForwardsPage />, host);
    await waitForAssertion(() => expect(host.querySelector('[data-testid="port-forward-row"]')).toBeTruthy());
    host.querySelector<HTMLButtonElement>('button[aria-label$=": Edit service details"]')?.click();
    await flushPage();
    const target = host.querySelector<HTMLInputElement>('#web-service-metadata-target')!;
    expect(target.value).toBe('http://localhost:3000/967d185dad?view=details#section');
    target.value = 'http://127.0.0.1:4173';
    target.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const name = host.querySelector<HTMLInputElement>('#web-service-metadata-name')!;
    name.value = 'Renamed dashboard';
    name.dispatchEvent(new InputEvent('input', { bubbles: true }));
    Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => controlText(button)?.trim() === 'Save changes')?.click();

    await waitForAssertion(() => expect(updateBody).toEqual({ target: 'http://127.0.0.1:4173', name: 'Renamed dashboard', description: 'Browser preview', access_mode: 'unified_proxy' }));
  });

  it('keeps temporary-session progress on the address launcher without covering page content', async () => {
    const sessionRequest = deferred<any>();
    const runtimeRequest = deferred<typeof localRuntime>();
    const assign = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({ location: { assign }, close: vi.fn() } as unknown as Window);
    localApiMocks.fetchLocalApiJSON.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/forwards') return { forwards: [] };
      if (url === '/_redeven_proxy/api/forward-sessions') return sessionRequest.promise;
      if (url === '/_redeven_proxy/api/forwards/temporary-1/touch') return { forward_id: 'temporary-1' };
      throw new Error(`Unexpected local API call: ${url}`);
    });
    controlplaneMocks.getLocalRuntime.mockReturnValue(runtimeRequest.promise);

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();
    const addressInput = host.querySelector('[data-testid="web-service-address-input"]') as HTMLInputElement | null;
    if (addressInput) {
      addressInput.value = '3000';
      addressInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    host.querySelector<HTMLFormElement>('[data-testid="web-service-address-form"]')?.dispatchEvent(
      new SubmitEvent('submit', { bubbles: true, cancelable: true }),
    );
    await flushMicrotasks();

    const addressOpenButton = host.querySelector<HTMLButtonElement>('[data-testid="web-service-address-open"]');
    expect(host.querySelector('.redeven-loading-curtain')).toBeNull();
    expect(addressInput?.disabled).toBe(true);
    expect(addressOpenButton?.disabled).toBe(true);
    expect(addressOpenButton?.getAttribute('aria-busy')).toBe('true');
    expect(addressOpenButton?.querySelector('[data-testid="snake-loader"]')).not.toBeNull();

    sessionRequest.resolve({
      forward: { forward_id: 'temporary-1', target_url: 'http://localhost:3000' },
      app_path: '/',
      ephemeral: true,
    });
    await flushMicrotasks();
    expect(host.querySelector('.redeven-loading-curtain')).toBeNull();
    expect(addressInput?.disabled).toBe(true);
    expect(addressOpenButton?.getAttribute('aria-busy')).toBe('true');

    runtimeRequest.resolve(localRuntime);
    await waitForAssertion(() => {
      expect(assign).toHaveBeenCalledWith('https://localhost/pf/temporary-1/');
      expect(host.querySelector('.redeven-loading-curtain')).toBeNull();
      expect(addressInput?.disabled).toBe(false);
      expect(addressOpenButton?.getAttribute('aria-busy')).toBeNull();
      expect(addressOpenButton?.querySelector('[data-testid="snake-loader"]')).toBeNull();
    });
  });

  it('opens secure tunnel services with the canonical portforward app id', async () => {
    controlplaneMocks.getLocalRuntime.mockResolvedValue(null);
    const assign = vi.fn();
    const close = vi.fn();
    const popup = { location: { assign }, close } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);

    render(() => <EnvPortForwardsPage />, host);
    await flushPage();

    const openButton = host.querySelector<HTMLButtonElement>('[data-testid="port-forward-row"] button');
    expect(openButton).toBeTruthy();
    openButton?.click();

    await waitForAssertion(() => {
      expect(localApiMocks.fetchLocalApiJSON).toHaveBeenCalledWith('/_redeven_proxy/api/forwards/forward-1/touch', { method: 'POST', headers: undefined, sessionBound: true });
      expect(sandboxWindowRegistryMocks.registerSandboxWindow).toHaveBeenCalledWith(popup, {
        origin: 'https://forward.test',
        floe_app: 'com.floegence.redeven.portforward',
        code_space_id: 'forward-1',
        app_path: '/',
      });
      expect(controlplaneMocks.mintEnvEntryTicketForApp).toHaveBeenCalledWith({
        envId: 'env_demo',
        floeApp: 'com.floegence.redeven.portforward',
        codeSpaceId: 'forward-1',
      });
      expect(assign).toHaveBeenCalledTimes(1);
    });

    const openedURL = String(assign.mock.calls[0]?.[0] ?? '');
    const encoded = openedURL.split('#redeven=')[1] ?? '';
    expect(openedURL).toBe('https://forward.test/_redeven_boot/?env=env_demo#redeven=' + encoded);
    expect(decodeBase64UrlJSON<Record<string, unknown>>(encoded)).toMatchObject({
      v: 2,
      env_public_id: 'env_demo',
      floe_app: 'com.floegence.redeven.portforward',
      code_space_id: 'forward-1',
      app_path: '/',
      entry_ticket: 'entry-ticket',
    });
    expect(close).not.toHaveBeenCalled();
  });
});

let releaseTestTransport: (() => void) | undefined;
beforeEach(async () => {
  releaseTestTransport = await bindTestSessionHTTP(async (input,init)=>{
    if(new Headers(init?.headers).get('Accept')==='text/event-stream') return localApiMocks.fetchLocalApi(input,init);
    const data=await localApiMocks.fetchLocalApiJSON(String(input),{...init,headers:undefined});
    return new Response(JSON.stringify({ok:true,data}),{status:200});
  });
});
afterEach(() => releaseTestTransport?.());


it('captures same-name host, container and manual service identities from their actual rows', () => {
  const registry = createFlowerContextSources();
  const host = document.createElement('div'); document.body.append(host);
  const service = (deployment: 'host' | 'container') => ({ service_id: `mws-${deployment}`, template_id: `harness-${deployment}`, template_source: 'builtin' as const, workspace_ownership: 'user_selected' as const,
    name: 'DeepSeek Harness', description: 'A browser coding assistant', deployment, workspace_path: `/workspace/${deployment}`,
    release_status: releaseStatus('npm', '1.0.0'), desired_state: 'running', observed_state: 'running', forward_id: `pf-${deployment}`, runtime_port: deployment === 'host' ? 51378 : 60249 });
  const noop = () => undefined;
  const dispose = render(() => <FlowerContextSources.Provider value={registry}>
    <FlowerContextSource id="ports" pageID="ports" pageName="Web Services" mode="activity">
      <ManagedServiceRow service={service('host')} busy={false} canOpen canManage onOpen={noop} onOpenResource={noop} onAction={noop} onLogs={noop} onUninstall={noop} />
      <ManagedServiceRow service={service('container')} busy={false} canOpen canManage onOpen={noop} onOpenResource={noop} onAction={noop} onLogs={noop} onUninstall={noop} />
      <PortForwardRow forward={{forward_id:'manual',name:'DeepSeek Harness',description:'Manually added address',target_url:'http://user:password@localhost:3080/?token=secret',default_app_path:'/chat?token=secret',health:{status:'unreachable',last_checked_at_unix_ms:0,latency_ms:0,last_error:''},health_path:'/',insecure_skip_verify:false,created_at_unix_ms:0,updated_at_unix_ms:0,last_opened_at_unix_ms:0}} busy={false} onOpen={noop} onEdit={noop} onDelete={noop} />
    </FlowerContextSource>
  </FlowerContextSources.Provider>, host);
  try {
    for (const node of host.querySelectorAll<HTMLElement>('div')) node.getBoundingClientRect = () => ({x:0,y:0,width:300,height:60}) as DOMRect;
    for (const deployment of ['host','container']) {
      const row = host.querySelector(`[data-managed-service-id="mws-${deployment}"]`)!;
      const snapshot = registry.captureTarget(row)!;
      expect(snapshot.value.state).toMatchObject({ resource_kind:'managed_web_service',runtime_ref:'local:local',deployment,binding:{owner:'managed_service',resourceId:`mws-${deployment}`},workspace:{path:`/workspace/${deployment}`,role:'configured_service_working_directory'},release:{version:'1.0.0'} });
      const text = flowerPageContextSnapshot({environmentID:'env-test',environmentName:'Test',pageID:snapshot.value.pageID,pageName:snapshot.value.pageName,state:snapshot.value.state,capturedAtMs:1}).content;
      expect(text).toContain(`binding.resourceId: mws-${deployment}`);
      expect(text).toContain(`deployment: ${deployment}`);
      expect(text).not.toContain('canvas_id');
    }
    const manual = registry.captureTarget(host.querySelector('[data-forward-id="manual"]')!)!;
    expect(manual.value.state).toMatchObject({resource_kind:'port_forward',forward_id:'manual',target:'http://localhost:3080/chat'});
    expect(JSON.stringify(manual.value)).not.toMatch(/password|token|secret|managed_service/);
  } finally { dispose();registry.dispose();host.remove(); }
});


it.each([undefined, '/', '/chat?token=secret'])('preserves the visible forward path and strips URL secrets (%s)', default_app_path => {
  const forward = { forward_id: 'manual', target_url: 'http://user:password@localhost:3080/docs?token=secret#fragment', default_app_path, health: { status: 'healthy' } } as PortForward;
  const context = portForwardFlowerContext(forward);
  expect(context.state.target).toBe(`http://localhost:3080/${default_app_path && default_app_path !== '/' ? 'chat' : 'docs'}`);
  expect(JSON.stringify(context)).not.toMatch(/password|token|secret|fragment/);
});
