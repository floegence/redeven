import '../../index.css';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, commands } from 'vitest/browser';
import axe from 'axe-core';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { PluginPlatformRequestError } from '@floegence/redevplugin-ui';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { CreationInstalledAccess, PluginInstalledLaunchReview } from './PluginInstalledLaunchReview';
import type { PluginInventoryItem, PluginInventoryProjection, PluginLifecycleCommand } from './pluginTypes';

let dispose: (() => void) | undefined;
const media = commands as unknown as { emulateMediaPreferences: (value: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
const blocked: PluginInventoryItem = {
  inventoryKey: 'instance:installed-1', pluginID: 'local.flower', pluginInstanceID: 'installed-1', displayName: 'Flower Gomoku',
  description: '', iconFallback: 'generic', category: 'development', searchKeywords: [], publisher: 'Local',
  managementRevision: 7, lifecycleState: 'enabled', sourceKind: 'community', pinned: false, attentionReason: 'permission_required',
  authorization: { grants: [], revisions: { managementRevision: 7, policyRevision: 2, revokeEpoch: 3 }, permissions: [{
    permissionID: 'agent.conversation.execute', group: 'other', requiredToOpen: true, methods: ['agent.run'],
    granted: false, deniedByGrant: false, blockedByPolicy: false, grantBlockedByPolicy: false, blockedToOpen: true,
  }] },
};
beforeEach(async () => { await page.viewport(1200, 800); localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US'); });
afterEach(async () => { dispose?.(); document.body.replaceChildren(); document.documentElement.classList.remove('light', 'dark'); await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); });
function mount(initial = blocked, operation: () => Promise<unknown> = async () => {}) {
  const [item, setItem] = createSignal(initial);
  const onClose = vi.fn(), onOpen = vi.fn(async () => true), onCommand = vi.fn(async (_command: PluginLifecycleCommand, _signal: AbortSignal) => operation()), onRefresh = vi.fn(async () => {});
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginInstalledLaunchReview item={item()} canManage onClose={onClose} onOpen={onOpen} onRefresh={onRefresh} onCommand={onCommand} onDetails={vi.fn()} /></I18nProvider></FloeConfigProvider>, host);
  return { setItem, onClose, onOpen, onCommand, onRefresh };
}
it('keeps missing access actionable and grants only the reviewed installed identity and revision', async () => {
  const fixture = mount();
  await expect.element(page.getByText('This plugin needs permission before it can open.', { exact: true })).toBeVisible();
  expect(document.querySelector('[role="alert"]')).toBeNull();
  await expect.element(page.getByRole('button', { name: 'Open', exact: true })).not.toBeInTheDocument();
  await page.getByRole('switch').click();
  expect(fixture.onCommand).not.toHaveBeenCalled();
  await page.getByRole('button', { name: 'Grant', exact: true }).click();
  expect(fixture.onCommand.mock.calls[0]?.[0]).toEqual({ type: 'grant_permission', pluginInstanceID: 'installed-1', permissionID: 'agent.conversation.execute', expectedManagementRevision: 7, expectedPolicyRevision: 2, expectedRevokeEpoch: 3 });
  expect(fixture.onOpen).not.toHaveBeenCalled();
  fixture.setItem({ ...blocked, attentionReason: undefined, defaultLaunchTarget: { pluginID: 'local.flower', pluginInstanceID: 'installed-1', surfaceID: 'main', expectedManagementRevision: 8 } });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  expect(fixture.onOpen).toHaveBeenCalledOnce(); expect(fixture.onClose).toHaveBeenCalledOnce();
});
it('cancels the review without changing permissions or opening', async () => {
  const fixture = mount();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(fixture.onClose).toHaveBeenCalledOnce(); expect(fixture.onOpen).not.toHaveBeenCalled(); expect(fixture.onCommand).not.toHaveBeenCalled();
});
it.each(['owner', 'project', 'package'])('does not launch a different %s after permission review', async change => {
  const pkg = { packageHash: 'reviewed', manifestHash: 'manifest', entriesHash: 'entries' };
  const initial = { ...blocked, installedPackage: pkg };
  const ready = { ...initial, attentionReason: undefined, defaultLaunchTarget: { pluginID: initial.pluginID, pluginInstanceID: 'installed-1', surfaceID: 'main', expectedManagementRevision: 8 } };
  const [owner, setOwner] = createSignal<object>({}), [project, setProject] = createSignal('draft-1'), [item, setItem] = createSignal<PluginInventoryItem>(initial);
  let resolveRead!: (inventory: PluginInventoryProjection) => void;
  const refresh = vi.fn<() => Promise<PluginInventoryProjection>>().mockResolvedValueOnce({ items: [initial] }).mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
  const launch = vi.fn(), host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeConfigProvider><I18nProvider><CreationInstalledAccess owner={owner()} project={project()} items={[item()]} canManage refresh={refresh}
    reconcile={vi.fn()} command={vi.fn()} details={vi.fn()} launch={launch}>{open => <button onClick={() => void open('installed-1')}>Review instance</button>}</CreationInstalledAccess></I18nProvider></FloeConfigProvider>, host);
  await page.getByRole('button', { name: 'Review instance' }).click();
  await expect.element(page.getByRole('switch')).toBeVisible();
  setItem(ready);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  expect(refresh).toHaveBeenCalledTimes(2);
  if (change === 'owner') setOwner({});
  if (change === 'project') setProject('draft-2');
  if (change === 'package') setItem({ ...ready, installedPackage: { ...pkg, packageHash: 'replacement' } });
  resolveRead({ items: [item()] }); await Promise.resolve();
  expect(launch).not.toHaveBeenCalled();
});
it('recovers a temporarily absent instance on Check again without launching it automatically', async () => {
  const owner = {}, launch = vi.fn(), host = document.createElement('div'); document.body.append(host);
  const ready = { ...blocked, installedPackage: { packageHash: 'available', manifestHash: 'manifest', entriesHash: 'entries' }, attentionReason: undefined,
    defaultLaunchTarget: { pluginID: blocked.pluginID, pluginInstanceID: 'installed-1', surfaceID: 'main', expectedManagementRevision: 8 } };
  const [items, setItems] = createSignal<PluginInventoryItem[]>([]);
  const refresh = vi.fn().mockResolvedValueOnce({ items: [] }).mockImplementation(async () => { setItems([ready]); return { items: [ready] }; });
  dispose = render(() => <FloeConfigProvider><I18nProvider><CreationInstalledAccess owner={owner} project="draft-1" items={items()} canManage refresh={refresh}
    reconcile={vi.fn()} command={vi.fn()} details={vi.fn()} launch={launch}>{open => <button onClick={() => void open('installed-1')}>Check instance</button>}</CreationInstalledAccess></I18nProvider></FloeConfigProvider>, host);
  await page.getByRole('button', { name: 'Check instance' }).click();
  await page.getByRole('button', { name: 'Check again', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
  expect(launch).not.toHaveBeenCalled();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  expect(launch).toHaveBeenCalledExactlyOnceWith(ready.defaultLaunchTarget, 'draft-1');
});
it('does not suggest granting permission as a policy workaround', async () => {
  mount({ ...blocked, attentionReason: 'policy_restricted', authorization: { ...blocked.authorization!, permissions: blocked.authorization!.permissions.map(permission => ({ ...permission, blockedByPolicy: true, grantBlockedByPolicy: true })) } });
  await expect.element(page.getByRole('switch')).toBeDisabled();
  expect(document.querySelector('[data-installed-plugin-review="policy"]')).not.toBeNull();
  expect(document.querySelector('[role="alert"]')).toBeNull();
});
it('requires read reconciliation after an unknown write without replaying it', async () => {
  const fixture = mount(blocked, async () => { throw new PluginPlatformRequestError('PLUGIN_INSTALL_INTERRUPTED', 'Lost response', {}, 'unknown'); });
  await page.getByRole('switch').click(); await page.getByRole('button', { name: 'Grant', exact: true }).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent('The operation outcome could not be confirmed. Check its status before continuing.');
  await expect.element(page.getByRole('switch')).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Check again', exact: true }).click();
  expect(fixture.onRefresh).toHaveBeenCalledOnce(); expect(fixture.onCommand).toHaveBeenCalledOnce();
});
it.each(['light', 'dark'])('fits mobile, respects reduced motion, and exposes accessible controls in %s mode', async theme => {
  await page.viewport(390, 844); await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  document.documentElement.classList.add(theme); mount();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
  expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
  expect(document.querySelector('[data-installed-plugin-review]')!.getAnimations()).toHaveLength(0);
  const result = await axe.run(dialog, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
  expect(result.violations.map(value => ({ id: value.id, nodes: value.nodes.map(node => node.target) }))).toEqual([]);
  await page.screenshot({ path: `__screenshots__/installed-access-${theme}-mobile.png` });
});
