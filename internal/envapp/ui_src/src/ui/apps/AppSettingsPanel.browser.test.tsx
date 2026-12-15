import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { Dialog } from '@floegence/floe-webapp-core/ui';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { AppSettingsPanel } from './AppSettingsPanel';
import { appAuthorSettingsResource, appInstalledSettingsResource } from './appSettingsTarget';
import type { AppSettingsOwner } from './AppSettingsPanel';
import type { AppInventoryItem } from './appTypes';

const state = vi.hoisted(() => ({ icon: vi.fn(), availability: vi.fn(), list: vi.fn(), identity: vi.fn(), open: vi.fn(), changed: vi.fn(), error: vi.fn(),
  connections: vi.fn(), mutate: vi.fn(), resource: () => undefined as string | undefined, ready: (): boolean => true, generation: (): number => 0 }));
vi.mock('../pages/EnvContext', () => ({ useEnvContext: () => ({ resourceCacheAccess: () => ({ phase: state.ready() ? 'ready' : 'denied', generation: state.generation() }), openSettings: state.open, bumpSettingsSeq: state.changed }) }));
vi.mock('../pages/settings/EnvSettingsPageContext', () => ({ useEnvSettingsPage: () => ({ canAdmin: () => true, notify: { error: state.error } }) }));
vi.mock('../../../../../settings_ui/src/SettingsPanelHost', () => ({ useSettingsPanelHost: () => ({ present: () => true, target: () => ({ section: 'apps', resource: state.resource() }) }) }));
vi.mock('./appIconLoader', () => ({ acquireCachedAppIcon: () => undefined, loadAppIcon: state.icon }));
vi.mock('./appCreationApi', () => ({ listAppDrafts: state.list }));
vi.mock('./appSettingsAvailability', () => ({ loadAuthorSettingsAvailability: state.availability }));
vi.mock('./appAuthorApi', () => ({ authorPreviewIdentity: state.identity }));
vi.mock('./AppAuthorAccess', () => ({ AppAuthorAccess: (props: { workspaceID: string; appInstanceID: string }) => <div data-preview-editor={props.appInstanceID}><input aria-label="Connection draft" /><output>{props.workspaceID}</output></div> }));
let dispose: (() => void) | undefined;
beforeEach(() => {
  vi.resetAllMocks(); state.availability.mockImplementation(async (id: string) => ({ appInstanceID: `preview-${id.slice(-1)}`, hasOptions: true }));
  state.ready = () => true; state.generation = () => 0;
  vi.spyOn(console, 'warn');
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US');
  state.list.mockResolvedValue([{ id: 'draft-a', workspace_id: 'author-a', title: 'Draft A', lifecycle: 'active' }]);
  state.identity.mockResolvedValue({ preview: { plugin_instance_id: 'preview-a' } });
});
afterEach(() => {
  dispose?.(); dispose = undefined; document.body.replaceChildren(); localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY);
  const warnings = vi.mocked(console.warn).mock.calls.filter(([message]) => String(message).includes('computations created outside'));
  vi.restoreAllMocks(); expect(warnings).toEqual([]);
});

async function mount(width: number, installed?: AppSettingsOwner) {
  await page.viewport(width, 760);
  const [resource, setResource] = createSignal<string>(); state.resource = resource;
  state.open.mockImplementation((_section: string, target?: { resource?: string }) => setResource(target?.resource));
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <I18nProvider><FloeProvider><Dialog open title="Settings" closeLabel="Close" onOpenChange={() => undefined}>
    <AppSettingsPanel resource={resource()} installed={installed} />
  </Dialog></FloeProvider></I18nProvider>, host);
  await expect.poll(() => state.list.mock.calls.length).toBe(1);
}

it.each([390, 1100])('uses a labelled Floe resource picker and preserves author drafts at %ipx', async width => {
  await mount(width);
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect.element(dialog.getByRole('group', { name: 'App creation' })).toBeVisible();
  const picker = dialog.getByRole('combobox', { name: 'App settings' });
  await page.getByRole('button', { name: 'Draft A', exact: true }).click();
  await expect.element(dialog.getByRole('textbox', { name: 'Connection draft' })).toBeVisible();
  const editor = document.querySelector('[data-preview-editor="preview-a"]')!;
  await dialog.getByRole('textbox', { name: 'Connection draft' }).fill('https://draft.example');
  await picker.click(); await page.getByRole('option', { name: 'App settings', exact: true }).click();
  expect(document.querySelector('[data-app-center-view]')).toBeNull();
  await page.getByRole('button', { name: 'Draft A', exact: true }).click();
  await expect.element(dialog.getByRole('textbox', { name: 'Connection draft' })).toHaveValue('https://draft.example');
  expect(document.querySelector('[data-preview-editor="preview-a"]')).toBe(editor);
  const surface = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
});

it.each([390, 1100])('keeps installed connection drafts and exact targets outside Plugin Center at %ipx', async width => {
  const items: AppInventoryItem[] = ['Metrics', 'Documents'].map((name, index) => ({
    inventoryKey: `instance:${index}`, appID: `example.${index}`, appInstanceID: `instance-${index}`, displayName: name, description: '', iconFallback: 'generic', category: 'utilities', publisher: 'Workspace', searchKeywords: [], lifecycleState: 'enabled', sourceKind: 'community', pinned: false, managementRevision: 1,
    networkConnectors: [{ connectorID: 'workspace-api', transport: 'http', configurable: true, httpMethods: ['GET'] }],
  }));
  state.connections.mockImplementation(async ({ plugin_instance_id }: { plugin_instance_id: string }) => ({ connections: [{ plugin_instance_id, connector_id: 'workspace-api', transport: 'http', status: 'active', destination: `https://${plugin_instance_id}.example.com`, revision: 1, scope: 'environment', http_methods: ['GET'], private_prefixes: [] }] }));
  const owner: AppSettingsOwner = { items, ownerScope: {}, loading: false, canManage: true, refresh: async () => undefined, api: { listConnections: state.connections, reviewConnection: state.mutate, approveConnection: state.mutate, cancelConnectionReview: state.mutate, revokeConnection: state.mutate } };
  await mount(width, owner);
  const picker = page.getByRole('combobox', { name: 'App settings', exact: true });
  await page.getByRole('button', { name: 'Metrics', exact: true }).click();
  await expect.poll(() => state.connections.mock.calls.length).toBe(1);
  const destination = page.getByRole('textbox', { name: 'Destination', exact: true });
  await expect.element(destination).toBeVisible();
  await destination.fill('https://unsaved.example.com');
  const original = destination.element();
  state.connections.mockResolvedValueOnce({ connections: [{ plugin_instance_id: 'instance-0', connector_id: 'workspace-api', transport: 'http', status: 'active', destination: 'https://updated.example.com', revision: 9, scope: 'environment', http_methods: ['GET'], private_prefixes: [] }] });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(() => state.connections.mock.calls.length).toBe(2);
  await expect.element(destination).toHaveValue('https://unsaved.example.com');
  expect(destination.element()).toBe(original);
  await picker.click(); await page.getByRole('option', { name: 'Documents', exact: true }).click();
  await expect.element(destination).toHaveValue('https://instance-1.example.com');
  state.open('apps', { resource: appInstalledSettingsResource('missing-instance') });
  await expect.element(page.getByRole('alert')).toHaveTextContent('This settings target is no longer available.');
  expect([...document.querySelectorAll<HTMLElement>('[data-app-connections]')].filter(node => node.checkVisibility())).toHaveLength(0);
  await picker.click(); await page.getByRole('option', { name: 'Metrics', exact: true }).click();
  await expect.element(destination).toHaveValue('https://unsaved.example.com');
  expect(destination.element()).toBe(original);
  expect(document.querySelector('[data-app-center-view]')).toBeNull();
  expect(state.mutate).not.toHaveBeenCalled();
  state.mutate.mockResolvedValueOnce({ review: { plugin_instance_id: 'instance-0', connector_id: 'workspace-api', expected_revision: 1, review_id: 'retained-draft-review', scope: 'environment', destination: 'https://unsaved.example.com', http_methods: ['GET'], private_prefixes: [], expires_at: new Date(Date.now() + 3600000).toISOString(), review_expires_at: new Date(Date.now() + 300000).toISOString() } });
  await page.getByRole('button', { name: 'Review connection', exact: true }).click();
  await expect.poll(() => state.mutate.mock.calls.length).toBe(1);
  expect(state.mutate).toHaveBeenCalledWith(expect.objectContaining({ plugin_instance_id: 'instance-0', expected_revision: 1, destination: 'https://unsaved.example.com' }), expect.anything());
  await expect.poll(() => document.querySelector('[data-connection-review]')).not.toBeNull();
  const readsBeforeReviewRefresh = state.connections.mock.calls.length;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Approve connection', exact: true })).toBeVisible();
  expect(state.connections.mock.calls.length).toBe(readsBeforeReviewRefresh);
  expect(state.mutate).toHaveBeenCalledTimes(1);
});

it('requires explicit same-value selection before adopting a replaced author preview', async () => {
  await mount(900);
  const picker = page.getByRole('combobox', { name: 'App settings' });
  await page.getByRole('button', { name: 'Draft A', exact: true }).click();
  await expect.poll(() => document.querySelector('[data-preview-editor="preview-a"]')).not.toBeNull();
  state.identity.mockResolvedValue({ preview: { plugin_instance_id: 'preview-replaced' } });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent('This settings target is no longer available.');
  expect(document.querySelector('[data-preview-editor="preview-replaced"]')).toBeNull();
  await picker.click(); await page.getByRole('option', { name: 'Draft A', exact: true }).click();
  await expect.poll(() => document.querySelector('[data-preview-editor="preview-replaced"]')).not.toBeNull();
  expect(state.open).toHaveBeenLastCalledWith('apps', { resource: appAuthorSettingsResource({ draftID: 'draft-a', workspaceID: 'author-a' }) });
});

it('preserves installed drafts and their CAS revision across temporary authority and transport loss', async () => {
  const [transport, setTransport] = createSignal<object | false>({});
  const [manage, setManage] = createSignal(true);
  const [ready, setReady] = createSignal(true); state.ready = ready;
  const [generation, setGeneration] = createSignal(0); state.generation = generation;
  const item: AppInventoryItem = { inventoryKey: 'instance:metrics', appID: 'example.metrics', appInstanceID: 'metrics-instance', displayName: 'Metrics', description: '', iconFallback: 'generic', category: 'utilities', publisher: 'Workspace', searchKeywords: [], lifecycleState: 'enabled', sourceKind: 'community', pinned: false, managementRevision: 1, networkConnectors: [{ connectorID: 'workspace-api', transport: 'http', configurable: true, httpMethods: ['GET'] }] };
  let serverRevision = 1;
  state.connections.mockImplementation(async () => ({ connections: [{ plugin_instance_id: 'metrics-instance', connector_id: 'workspace-api', transport: 'http', status: 'active', destination: 'https://saved.example.com', revision: serverRevision, scope: 'environment', http_methods: ['GET'], private_prefixes: [] }] }));
  state.mutate.mockResolvedValue({ review: { plugin_instance_id: 'metrics-instance', review_id: 'review-a', connector_id: 'workspace-api', destination: 'https://unsaved.example.com', scope: 'environment', expected_revision: 1, http_methods: ['GET'], review_expires_at: new Date(Date.now() + 60000).toISOString(), expires_at: new Date(Date.now() + 3600000).toISOString() } });
  const owner: AppSettingsOwner = { get items() { return transport() ? [item] : []; }, get ownerScope() { return transport(); }, loading: false, get canManage() { return manage(); }, refresh: async () => undefined, api: { listConnections: state.connections, reviewConnection: state.mutate, approveConnection: state.mutate, cancelConnectionReview: state.mutate, revokeConnection: state.mutate } };
  await mount(900, owner);
  await page.getByRole('button', { name: 'Metrics', exact: true }).click();
  const destination = page.getByRole('textbox', { name: 'Destination', exact: true });
  await expect.element(destination).toHaveValue('https://saved.example.com');
  await destination.fill('https://unsaved.example.com');
  const original = destination.element();
  const review = page.getByRole('button', { name: 'Review connection', exact: true });
  serverRevision = 9; setManage(false);
  await expect.element(destination).toBeDisabled();
  await expect.element(review).toBeDisabled();
  expect(state.mutate).not.toHaveBeenCalled();
  setReady(false); setTransport(false); setGeneration(1);
  expect(original.isConnected).toBe(true);
  expect(original.checkVisibility()).toBe(false);
  expect(state.mutate).not.toHaveBeenCalled();
  setTransport({}); setReady(true); setManage(true);
  await expect.element(destination).toHaveValue('https://unsaved.example.com');
  await expect.element(review).toBeEnabled();
  expect(destination.element()).toBe(original);
  await review.click();
  await expect.poll(() => state.mutate.mock.calls.length).toBe(1);
  expect(state.mutate).toHaveBeenCalledWith(expect.objectContaining({ plugin_instance_id: 'metrics-instance', connector_id: 'workspace-api', destination: 'https://unsaved.example.com', expected_revision: 1 }), expect.anything());
});

it.each([390, 1100])('shows the plugin icon and keeps no-option plugins on the index at %ipx', async width => {
  const iconURL = '/_redeven_proxy/api/plugins/drafts/draft-a/icon?revision=3';
  state.list.mockResolvedValue([{ id: 'draft-a', workspace_id: 'author-a', title: 'Workspace companion', lifecycle: 'active', icon_url: iconURL }]);
  state.icon.mockResolvedValue({ url: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="8" fill="#4b70ef"/><path d="M9 11h14v10H9z" fill="white"/></svg>'), release: vi.fn() });
  state.availability.mockResolvedValue({ appInstanceID: 'preview-a', hasOptions: false });
  const item: AppInventoryItem = { inventoryKey: 'instance:empty', appID: 'example.empty', appInstanceID: 'empty', displayName: 'Local tools', description: '', iconFallback: 'generic', category: 'utilities', publisher: 'Workspace', searchKeywords: [], lifecycleState: 'enabled', sourceKind: 'community', pinned: false, managementRevision: 1, networkConnectors: [] };
  const owner: AppSettingsOwner = { items: [item], ownerScope: {}, loading: false, canManage: true, refresh: async () => undefined, api: { listConnections: state.connections, reviewConnection: state.mutate, approveConnection: state.mutate, cancelConnectionReview: state.mutate, revokeConnection: state.mutate } };
  await mount(width, owner);
  await expect.poll(() => document.querySelectorAll('[data-settings-resource-static]')).toHaveLength(2);
  await expect.poll(() => document.querySelector<HTMLImageElement>('[data-app-settings] img')?.naturalWidth).toBe(32);
  expect(state.icon).toHaveBeenCalledWith(iconURL, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  const rows = [...document.querySelectorAll<HTMLElement>('[data-settings-resource-static]')];
  for (const row of rows) {
    expect(row.textContent).toContain('No configuration options');
    expect(row.querySelector('button')).toBeNull();
    expect(row.querySelector('.settings-resource-identity + svg')).toBeNull();
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  }
  expect(state.open).not.toHaveBeenCalled(); expect(state.connections).not.toHaveBeenCalled();
  await page.screenshot();
  state.open('apps', { resource: appInstalledSettingsResource('empty') });
  await expect.element(page.getByRole('status')).toHaveTextContent('No configuration options');
  expect(state.connections).not.toHaveBeenCalled();
});

it('distinguishes failed installed inventory from an empty list and retries only that read', async () => {
  state.list.mockResolvedValue([]);
  const [failed, setFailed] = createSignal(true);
  const refresh = vi.fn(() => setFailed(false));
  const owner = { items: [], ownerScope: {}, loading: false, get failed() { return failed(); }, canManage: true, refresh,
    api: { listConnections: state.connections, reviewConnection: state.mutate, approveConnection: state.mutate, cancelConnectionReview: state.mutate, revokeConnection: state.mutate } };
  await mount(390, owner);
  await expect.element(page.getByRole('alert')).toHaveTextContent('Could not load installed apps');
  await page.getByRole('button', { name: 'Retry' }).click();
  expect(refresh).toHaveBeenCalledOnce();
  expect(state.list).toHaveBeenCalledOnce();
  await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
});

it('distinguishes duplicate app titles in the list and picker', async () => {
  state.list.mockResolvedValue(['one', 'two'].map(id => ({ id, workspace_id: `space-${id}`, title: 'Reports', lifecycle: 'active' })));
  await mount(390);
  await expect.element(page.getByRole('button', { name: /Reports.*space-one/ })).toBeVisible();
  await page.getByRole('button', { name: /Reports.*space-one/ }).click();
  await page.getByRole('combobox', { name: 'App settings' }).click();
  await expect.element(page.getByRole('option', { name: /Reports.*space-two/ })).toBeVisible();
});
