import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { PluginTransportError } from '@floegence/redevplugin-ui';
import { AppConnectionsDialog, type AppConnectionsAPI } from './AppConnectionsDialog';
import { I18nProvider, type RedevenLocale } from '../i18n';
import { loadEnvAppDictionary } from '../i18n/locales';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import type { AppInventoryItem } from './appTypes';

const item: AppInventoryItem = {
  inventoryKey: 'instance:network', appID: 'example.network', appInstanceID: 'network', displayName: 'Network',
  description: '', publisher: 'Example', iconFallback: 'generic', category: 'development', searchKeywords: [],
  version: '1.0.0', managementRevision: 1, lifecycleState: 'enabled', sourceKind: 'community', pinned: false,
  networkConnectors: [{ connectorID: 'api', transport: 'http', configurable: true, httpMethods: ['GET', 'POST'] }],
};
const connection = { connector_id: 'api', revision: 0, scope: 'environment' as const, status: 'unconfigured' as const };
const reviewed = {
  plugin_instance_id: 'network', connector_id: 'api', expected_revision: 0, review_id: 'exact-review',
  scope: 'environment' as const, destination: 'http://127.0.0.1:18080/', private_prefixes: ['127.0.0.1/32'],
  http_methods: ['GET' as const], expires_at: new Date(Date.now() + 30 * 86400000).toISOString(), review_expires_at: new Date(Date.now() + 300000).toISOString(),
};
const active = { ...connection, status: 'active' as const, revision: 1, destination: reviewed.destination, private_prefixes: reviewed.private_prefixes, http_methods: reviewed.http_methods };
const disposers: (() => void)[] = [];
function mount(overrides: Partial<AppConnectionsAPI> = {}, initialManage = true, localized = false) {
  const host = document.createElement('div'); document.body.append(host);
  const [open, setOpen] = createSignal(true); const [owner, setOwner] = createSignal<object>({});
  const [visible, setVisible] = createSignal(true);
  const [canManage, setCanManage] = createSignal(initialManage); const [currentItem, setItem] = createSignal(item);
  const api = {
    listConnections: vi.fn<AppConnectionsAPI['listConnections']>(async () => ({ connections: [connection] })),
    reviewConnection: vi.fn(async () => ({ review: reviewed })),
    approveConnection: vi.fn(async () => active),
    cancelConnectionReview: vi.fn(async () => ({ canceled: true as const })),
    revokeConnection: vi.fn(async () => ({ revoked: true as const })), ...overrides,
  };
  const view = () => <AppConnectionsDialog visible={visible()} open={open()} item={currentItem()} ownerScope={owner()}
    canManage={canManage()} api={api} onOpenChange={setOpen} />;
  disposers.push(render(() => localized ? <I18nProvider>{view()}</I18nProvider> : view(), host));
  return { api, open, setOwner, setCanManage, setItem, setVisible };
}
async function ready() { await vi.waitFor(() => expect(document.querySelector<HTMLButtonElement>('[role=combobox]')?.disabled).toBe(false)); }
async function prepare() {
  await ready();
  await page.getByRole('textbox', { name: 'Destination', exact: true }).fill(reviewed.destination);
  await page.getByRole('textbox', { name: 'Private networks (optional)' }).fill('127.0.0.1/32');
  await userEvent.click(page.getByRole('checkbox', { name: 'GET', exact: true }).element().closest('label')!);
  await expect.element(page.getByRole('checkbox', { name: 'GET', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Review connection', exact: true }).click();
  await vi.waitFor(() => expect(document.querySelector('[data-connection-review]')).not.toBeNull());
}
afterEach(() => { while (disposers.length) disposers.pop()?.(); document.body.replaceChildren(); localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY); });

it('hides with its settings host and restores an unsubmitted connection draft', async () => {
  const mounted = mount(); await ready();
  await page.getByRole('textbox', { name: 'Destination', exact: true }).fill('https://draft.example.com');
  mounted.setVisible(false);
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  mounted.setVisible(true);
  await expect.element(page.getByRole('textbox', { name: 'Destination', exact: true })).toHaveValue('https://draft.example.com');
  expect(mounted.api.reviewConnection).not.toHaveBeenCalled();
  expect(mounted.api.listConnections).toHaveBeenCalledTimes(1);
});

it('requires a separate explicit approval and binds the exact reviewed identity', async () => {
  const mounted = mount(); await prepare();
  expect(mounted.api.approveConnection).not.toHaveBeenCalled();
  expect(mounted.api.reviewConnection).toHaveBeenCalledWith({ plugin_instance_id: 'network', connector_id: 'api',
    destination: reviewed.destination, expected_revision: 0, private_prefixes: ['127.0.0.1/32'], http_methods: ['GET'] }, expect.anything());
  expect(document.querySelector('[data-connection-review]')?.textContent).toContain('Environment');
  expect(document.querySelector('[data-connection-review]')?.textContent).toContain('127.0.0.1/32');
  const button = page.getByRole('button', { name: 'Approve connection', exact: true }); await button.click();
  await ready();
  expect(mounted.api.approveConnection).toHaveBeenCalledTimes(1);
  expect(mounted.api.approveConnection).toHaveBeenCalledWith({ plugin_instance_id: 'network', review_id: 'exact-review' }, expect.anything());
  expect(mounted.api.listConnections).toHaveBeenCalledTimes(2);
});
it('cancels a review without committing a connection', async () => {
  const mounted = mount(); await prepare();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await ready();
  expect(mounted.api.cancelConnectionReview).toHaveBeenCalledWith({ plugin_instance_id: 'network', review_id: 'exact-review' }, expect.anything());
  expect(mounted.api.approveConnection).not.toHaveBeenCalled();
});
it('finishes canceling the exact review before closing the dialog', async () => {
  let finish!: () => void;
  let requestSignal: AbortSignal | undefined;
  const cancel = vi.fn(async (_request, options) => {
    requestSignal = options?.signal;
    await new Promise<void>((resolve) => { finish = resolve; });
    return { canceled: true as const };
  });
  const mounted = mount({ cancelConnectionReview: cancel }); await prepare();
  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
  expect(mounted.open()).toBe(true);
  expect(requestSignal?.aborted).toBe(false);
  finish();
  await vi.waitFor(() => expect(mounted.open()).toBe(false));
  expect(mounted.api.approveConnection).not.toHaveBeenCalled();
});
it('reconciles a lost approval response and never replays the one-use review', async () => {
  const list = vi.fn().mockResolvedValueOnce({ connections: [connection] }).mockResolvedValue({ connections: [active] });
  const approve = vi.fn(async () => { throw new PluginTransportError('Response lost', undefined, 'unknown'); });
  mount({ listConnections: list, approveConnection: approve }); await prepare();
  await page.getByRole('button', { name: 'Approve connection', exact: true }).click(); await ready();
  expect(approve).toHaveBeenCalledTimes(1); expect(list).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('outcome is uncertain');
  expect(document.querySelector('[data-connection-review]')).toBeNull();
  expect(document.querySelector('[role=combobox]')?.textContent).toContain('Active');
});
it('blocks further writes when reconciliation fails', async () => {
  const list = vi.fn().mockResolvedValueOnce({ connections: [connection] }).mockRejectedValue(new Error('Offline'));
  mount({ listConnections: list }); await prepare();
  await page.getByRole('button', { name: 'Approve connection', exact: true }).click();
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull());
  await expect.element(page.getByRole('button', { name: 'Review connection', exact: true })).toBeDisabled();
});
it('revokes the exact current revision and refreshes authority', async () => {
  const mounted = mount({ listConnections: vi.fn(async () => ({ connections: [active] })) }); await ready();
  await page.getByRole('button', { name: 'Revoke connection', exact: true }).click(); await ready();
  expect(mounted.api.revokeConnection).toHaveBeenCalledWith({ plugin_instance_id: 'network', connector_id: 'api', expected_revision: 1 }, expect.anything());
});
it('projects read-only connections without authorizing a mutation', async () => {
  const mounted = mount({}, false); await ready();
  await expect.element(page.getByRole('textbox', { name: 'Destination', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('button', { name: 'Review connection', exact: true })).toBeDisabled();
  expect(mounted.api.reviewConnection).not.toHaveBeenCalled();
});
it.each(['owner', 'permission', 'revision'] as const)('invalidates a pending review on %s change', async (change) => {
  const mounted = mount(); await prepare();
  if (change === 'owner') mounted.setOwner({});
  if (change === 'permission') mounted.setCanManage(false);
  if (change === 'revision') mounted.setItem({ ...item, managementRevision: 2 });
  await ready(); expect(document.querySelector('[data-connection-review]')).toBeNull();
  expect(mounted.api.approveConnection).not.toHaveBeenCalled();
});
it('ignores a stale response after owner replacement', async () => {
  let resolve!: (value: Awaited<ReturnType<AppConnectionsAPI['listConnections']>>) => void;
  const first = new Promise<Awaited<ReturnType<AppConnectionsAPI['listConnections']>>>((done) => { resolve = done; });
  const list = vi.fn().mockReturnValueOnce(first).mockResolvedValue({ connections: [connection] });
  const mounted = mount({ listConnections: list }); mounted.setOwner({}); await ready();
  resolve({ connections: [active] }); await Promise.resolve();
  expect(document.querySelector('[role=combobox]')?.textContent).toContain('Not configured');
});

it.each([390, 1280])('keeps connection controls and review readable at %i pixels', async (width) => {
  await page.viewport(width, 844); mount(); await prepare();
  const dialog = document.querySelector<HTMLElement>('[data-app-connections]')!;
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
  for (const button of dialog.querySelectorAll('button')) {
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
  }
  await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await ready();
  await page.viewport(1280, 844);
});
it.each(['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'de-DE', 'fr-FR', 'es-ES', 'pt-BR', 'ru-RU'] as RedevenLocale[])('renders explicit %s connection copy', async (locale) => {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, locale);
  await loadEnvAppDictionary(locale); mount({}, true, true); await ready();
  expect(document.body.textContent).not.toContain('uiCopy.app.connections');
  expect(document.body.textContent).not.toContain('Private networks (optional)');
});

it('retains draft content and original CAS on refresh until an explicit discard', async () => {
  const mounted = mount(); await ready();
  await page.getByRole('textbox', { name: 'Destination', exact: true }).fill('https://draft.example/');
  await userEvent.click(page.getByRole('checkbox', { name: 'GET', exact: true }).element().closest('label')!);
  vi.mocked(mounted.api.listConnections).mockResolvedValue({ connections: [{ ...active, revision: 9, destination: 'https://confirmed.example/' }] });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click(); await ready();
  await expect.element(page.getByRole('textbox', { name: 'Destination', exact: true })).toHaveValue('https://draft.example/');
  await page.getByRole('button', { name: 'Review connection', exact: true }).click();
  expect(mounted.api.reviewConnection).toHaveBeenLastCalledWith(expect.objectContaining({ expected_revision: 0, destination: 'https://draft.example/' }), expect.anything());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await ready();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click(); await ready();
  await expect.element(page.getByRole('textbox', { name: 'Destination', exact: true })).toHaveValue('https://confirmed.example/');
  await page.getByRole('button', { name: 'Review connection', exact: true }).click();
  expect(mounted.api.reviewConnection).toHaveBeenLastCalledWith(expect.objectContaining({ expected_revision: 9, destination: 'https://confirmed.example/' }), expect.anything());
});

it('retains each connector draft with its original revision when switching and refreshing', async () => {
  const second = { ...active, connector_id: 'reports', revision: 8 };
  const list = vi.fn().mockResolvedValue({ connections: [active, second] });
  const mounted = mount({ listConnections: list, reviewConnection: vi.fn(async () => ({ review: { ...reviewed, expected_revision: 1 } })) });
  mounted.setItem({ ...item, networkConnectors: [...item.networkConnectors!, { ...item.networkConnectors![0], connectorID: 'reports' }] });
  await ready();
  const destination = page.getByRole('textbox', { name: 'Destination', exact: true });
  const select = async (id: string) => {
    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: id }).click();
  };
  await destination.fill('https://api.example.com');
  await select('reports');
  await destination.fill('https://reports.example.com');
  list.mockResolvedValue({ connections: [{ ...active, revision: 9 }, second] });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await select('api');
  await expect.element(destination).toHaveValue('https://api.example.com');
  await page.getByRole('button', { name: 'Review connection', exact: true }).click();
  expect(mounted.api.reviewConnection).toHaveBeenCalledWith(expect.objectContaining({ connector_id: 'api', expected_revision: 1 }), expect.anything());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await select('reports');
  await expect.element(destination).toHaveValue('https://reports.example.com');
});

it('shows the exact review target and allows a fresh review after expiration', async () => {
  await page.viewport(390, 840);
  const review = vi.fn().mockResolvedValueOnce({ review: { ...reviewed, review_expires_at: new Date(0).toISOString() } }).mockResolvedValue({ review: reviewed });
  const mounted = mount({ reviewConnection: review });
  await prepare();
  const summary = document.querySelector('[data-connection-review]')!;
  expect(summary.textContent).toContain('Network');
  expect(summary.textContent).toContain('api');
  await expect.element(page.getByRole('alert')).toHaveTextContent('expired');
  await page.getByRole('button', { name: 'Review connection', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Approve connection', exact: true })).toBeEnabled();
  expect(review).toHaveBeenCalledTimes(2);
  expect(mounted.api.approveConnection).not.toHaveBeenCalled();
});
