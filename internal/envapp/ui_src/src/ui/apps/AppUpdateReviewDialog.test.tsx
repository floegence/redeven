// @vitest-environment jsdom
import { createSignal } from 'solid-js';
import { PluginPlatformRequestError, PluginTransportError } from '@floegence/redevplugin-ui';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { ExternalPackageInspectionTerminalError } from './appApi';
import { AppUpdateReviewDialog } from './AppUpdateReviewDialog';
import { createInstallPermissionChoices } from './InstallPermissionChoices';
import { exampleInspection, EXAMPLE_PACKAGE_HASHES } from './exampleAppPackage.test-fixture';
import type { ExternalAppInspection, AppInventoryItem } from './appTypes';

const inspection = exampleInspection({ intent: { action: 'update', plugin_instance_id: 'metrics', expected_management_revision: 3 } });
const item: AppInventoryItem = {
  inventoryKey: 'instance:metrics', appID: inspection.app_id, appInstanceID: 'metrics',
  displayName: 'Metrics', publisher: 'Example Publisher', description: '', iconFallback: 'generic',
  category: 'development', searchKeywords: [], pinned: false, sourceKind: 'community',
  lifecycleState: 'enabled', hasUpdate: true, canCheckForUpdate: true, version: '4.4.8', managementRevision: 3,
  externalPackage: {
    sourceProvenance: { kind: 'package_url', source_origin: 'https://example.com', source_path: '/plugin.redevplugin', redirect_chain: [], package_sha256: 'sha256:' + 'c'.repeat(64), resolved_at: '2026-11-05T00:00:00Z' },
    executionApproval: inspection.execution_approval, updateEligibility: inspection.update_eligibility, securitySummary: inspection.security_summary,
  },
};
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); });
function mount(options: Partial<Parameters<typeof AppUpdateReviewDialog>[0]> = {}) {
  const [current, setCurrent] = createSignal(options.item ?? item);
  const [open, setOpen] = createSignal(true);
  const props = { canManage: true, onOpenChange: setOpen, onInspect: vi.fn(async () => inspection), onCommitExternal: vi.fn(), onRefresh: vi.fn(async () => undefined), onCommitted: vi.fn(), onOpenSurface: vi.fn(), onViewPermissions: vi.fn(), ...options };
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <AppUpdateReviewDialog {...props} open={open()} item={current()} />, host);
  return { setCurrent, setOpen, props };
}
async function download() {
  const action = await vi.waitFor(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-app-update-download]');
    expect(button).not.toBeNull();
    return button!;
  });
  action.click();
}
async function ready() { await download(); await vi.waitFor(() => expect(document.querySelector('[data-app-update-submit]')).not.toBeNull()); }
it('starts an uploaded app on the file picker without premature source consent or empty submission', async () => {
  const { props } = mount({ item: { ...item, canCheckForUpdate: false, externalPackage: { ...item.externalPackage!, sourceProvenance: inspection.source_provenance } } });
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-source-file]')).not.toBeNull());
  expect(document.querySelector('input[type="checkbox"]')).toBeNull();
  const inspect = document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!;
  expect(inspect.disabled).toBe(true);
  inspect.click();
  expect(props.onInspect).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')).toBeNull();
});
it('inspects a nonempty local file for the same instance and commits only the reviewed package', async () => {
  const { props } = mount({ item: { ...item, canCheckForUpdate: false } });
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-source-file]')).not.toBeNull());
  const input = document.querySelector<HTMLInputElement>('[data-app-update-source-file]')!;
  const inspect = document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!;
  const select = (file: File) => {
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  select(new File([], 'empty.redevplugin'));
  expect(inspect.disabled).toBe(true);
  const file = new File(['content'], 'metrics.redevplugin');
  select(file);
  inspect.click();
  expect(props.onInspect).toHaveBeenCalledExactlyOnceWith({ sourceKind: 'package_upload', file,
    intent: { ...inspection.intent, allow_source_change: false } }, expect.any(AbortSignal));
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-submit]')).not.toBeNull());
  expect(props.onCommitExternal).not.toHaveBeenCalled();
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  await vi.waitFor(() => expect(props.onCommitted).toHaveBeenCalledOnce());
  expect(props.onCommitExternal).toHaveBeenCalledExactlyOnceWith(inspection, expect.any(AbortSignal), []);
});
it.each([
  { intent: { ...inspection.intent, action: 'install' as const } },
  { intent: { ...inspection.intent, plugin_instance_id: 'other' } },
  { intent: { ...inspection.intent, expected_management_revision: 4 } },
  { app_id: 'github.repo.1289352675.different' },
])('rejects an inspection for a different update target: %j', async mismatch => {
  const { props } = mount({ onInspect: vi.fn(async () => ({ ...inspection, ...mismatch })) });
  await download();
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('target changed'));
  expect(document.querySelector('[data-app-update-submit]')).toBeNull();
  expect(props.onCommitExternal).not.toHaveBeenCalled();
});
const exactPackage = {
  packageHash: EXAMPLE_PACKAGE_HASHES.package_sha256,
  manifestHash: EXAMPLE_PACKAGE_HASHES.manifest_sha256,
  entriesHash: EXAMPLE_PACKAGE_HASHES.entries_sha256,
};
it.each([
  [exactPackage, 'This exact build is already installed.'],
  [{ ...exactPackage, packageHash: 'sha256:' + 'c'.repeat(64) }, 'Same version, different package'],
  [undefined, 'Same version, package match unknown'],
] as const)('does not offer approval or submission for same-version evidence %j', async (installedPackage, expected) => {
  const { props } = mount({ item: { ...item, installedPackage, version: inspection.version, externalPackage: undefined } });
  await download();
  await vi.waitFor(() => expect(document.body.textContent).toContain(expected));
  expect(document.querySelector('[data-app-update-submit], input[type="checkbox"]')).toBeNull();
  expect(props.onCommitExternal).not.toHaveBeenCalled();
});
it('does not reconstruct a GitHub download from a previous tag or reuse it for a new source', async () => {
  const { props } = mount({ item: { ...item, externalPackage: { ...item.externalPackage!, sourceProvenance: {
    kind: 'github_repository', repository_url: 'https://github.com/owner/repo', owner: 'owner', repository: 'repo',
    repository_id: '1289352675', release_id: '14', asset_id: '15', release_tag: 'old-tag',
    resolved_commit_sha: 'a'.repeat(40), resolved_at: '2026-07-24T10:00:00Z', asset_name: 'metrics.redevplugin',
    package_sha256: 'sha256:' + 'c'.repeat(64),
  } } } });
  await ready();
  expect(props.onInspect).toHaveBeenCalledExactlyOnceWith({ sourceKind: 'installed_source', appInstanceID: 'metrics', expectedManagementRevision: 3 }, expect.any(AbortSignal), expect.any(Function));
  expect(document.body.textContent).not.toContain('old-tag');
});
it('validates GitHub sources and sends source consent only on explicit reinspection', async () => {
  const challenge = new PluginPlatformRequestError('PLUGIN_CONFIRMATION_REQUIRED', 'review');
  const onInspect = vi.fn().mockRejectedValueOnce(new PluginTransportError('review', challenge)).mockResolvedValue(inspection);
  mount({ item: { ...item, canCheckForUpdate: false }, onInspect });
  await vi.waitFor(() => expect(document.querySelector('#plugin-update-source-github_repository')).not.toBeNull());
  document.querySelector<HTMLElement>('#plugin-update-source-github_repository')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-source-url]')).not.toBeNull());
  const input = document.querySelector<HTMLInputElement>('[data-app-update-source-url]')!;
  const inspect = document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!;
  for (const invalid of ['https://other.test/org/repo', 'https://github.com:9000/org/repo', 'https://github.com/org/repo?tag=x', 'https://user@github.com/org/repo']) {
    input.value = invalid;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(inspect.disabled).toBe(true);
  }
  input.value = 'https://github.com/org/metrics';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  inspect.click();
  await vi.waitFor(() => expect(document.querySelector('input[type="checkbox"]')).not.toBeNull());
  document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!.click();
  expect(onInspect.mock.calls[1][0]).toEqual({ sourceKind: 'github_repository', url: 'https://github.com/org/metrics',
    appID: item.appID, tag: undefined, intent: { ...inspection.intent, allow_source_change: true } });
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-submit]')).not.toBeNull());
});
it('requires a Host challenge for source changes and invalidates consent on edits', async () => {
  const onInspect = vi.fn().mockRejectedValueOnce(new PluginPlatformRequestError('PLUGIN_CONFIRMATION_REQUIRED', 'review')).mockResolvedValue(inspection);
  mount({ onInspect, item: { ...item, canCheckForUpdate: false, externalPackage: { ...item.externalPackage!, sourceProvenance: inspection.source_provenance } } });
  await vi.waitFor(() => expect(document.querySelector('#plugin-update-source-package_url')).not.toBeNull());
  document.querySelector<HTMLElement>('#plugin-update-source-package_url')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-source-url]')).not.toBeNull());
  const input = document.querySelector<HTMLInputElement>('[data-app-update-source-url]')!;
  const inspect = document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!;
  input.value = 'https://example.org/app.redevplugin?private=token';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  inspect.click();
  await vi.waitFor(() => expect(document.querySelector('input[type="checkbox"]')).not.toBeNull());
  expect(onInspect.mock.calls[0][0].intent.allow_source_change).toBe(false);
  expect(document.body.textContent).not.toContain('private=token');
  const retry = document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!;
  expect(retry.disabled).toBe(true);
  document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  expect(retry.disabled).toBe(false);
  const edited = document.querySelector<HTMLInputElement>('[data-app-update-source-url]')!;
  edited.value = 'https://example.org/other.redevplugin';
  edited.dispatchEvent(new Event('input', { bubbles: true }));
  expect(document.querySelector('input[type="checkbox"]')).toBeNull();
  retry.click();
  expect(onInspect.mock.calls[1][0].intent.allow_source_change).toBe(false);
});
it('does not carry a source change approval into another management revision', async () => {
  const onInspect = vi.fn().mockRejectedValue(new PluginPlatformRequestError('PLUGIN_CONFIRMATION_REQUIRED', 'review'));
  const upload = { ...item, canCheckForUpdate: false };
  const { setCurrent } = mount({ item: upload, onInspect });
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-source-file]')).not.toBeNull());
  const file = document.querySelector<HTMLInputElement>('[data-app-update-source-file]')!;
  Object.defineProperty(file, 'files', { value: [new File(['bytes'], 'metrics.redevplugin')] });
  file.dispatchEvent(new Event('change', { bubbles: true }));
  document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!.click();
  await vi.waitFor(() => expect(document.querySelector('input[type="checkbox"]')).not.toBeNull());
  document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  setCurrent({ ...upload, managementRevision: 4 });
  expect(document.querySelector('input[type="checkbox"]')).toBeNull();
  expect(document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!.disabled).toBe(true);
  expect(onInspect).toHaveBeenCalledOnce();
});
it('checks the original source before presenting any update', async () => {
  const onPreview = vi.fn(async () => ({ version: '4.4.9', size: 512 }));
  const { props } = mount({ onPreview });
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-preview]')?.textContent).toContain('4.4.9'));
  expect(props.onInspect).not.toHaveBeenCalled();
  await ready();
  expect(props.onInspect).toHaveBeenCalledWith({ sourceKind: 'installed_source', appInstanceID: 'metrics', expectedManagementRevision: 3 }, expect.any(AbortSignal), expect.any(Function));
  expect(props.onRefresh).not.toHaveBeenCalled();
  expect(props.onCommitExternal).not.toHaveBeenCalled();
});
it('submits the exact inspection and refreshes after the mutation', async () => {
  const { props } = mount(); await ready();
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-complete]')).not.toBeNull());
  expect(props.onCommitExternal).toHaveBeenCalledExactlyOnceWith(inspection, expect.any(AbortSignal), []);
  expect(props.onRefresh).toHaveBeenCalledTimes(1);
});
it.each([{ managementRevision: 4 }, { appID: 'github.repo.1289352675.other' }])('rejects a changed target before submitting: %j', async change => {
  const { setCurrent, props } = mount(); await ready();
  setCurrent({ ...item, ...change });
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  expect(props.onCommitExternal).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('target changed');
});
it('preselects additional access on manual update and honors the final choices', async () => {
  const checked = { ...inspection, grantable_permissions: ['agent.conversation.read', 'agent.conversation.execute'] };
  const { props } = mount({ onInspect: vi.fn(async () => checked) }); await ready();
  const choices = Array.from(document.querySelectorAll<HTMLInputElement>('[data-install-permission-choices] input'));
  expect(choices.map(choice => choice.checked)).toEqual([true, true]);
  choices[0]!.click();
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  await vi.waitFor(() => expect(props.onCommitExternal).toHaveBeenCalledExactlyOnceWith(checked, expect.any(AbortSignal), ['agent.conversation.execute']));
});
it('leaves revoked and denied access unchecked and omits granted and restricted access', () => {
  const access = createInstallPermissionChoices();
  const offered = ['new', 'granted', 'revoked', 'denied', 'restricted'];
  access.review(offered, true, { ...item, authorization: {
    permissions: offered.slice(1).map(permissionID => ({permissionID, group: 'other', methods: [], requiredToOpen: false,
      granted: permissionID === 'granted', deniedByGrant: permissionID === 'denied', blockedByPolicy: permissionID === 'restricted', grantBlockedByPolicy: permissionID === 'restricted', blockedToOpen: false})),
    grants: [{plugin_instance_id: 'metrics', permission_id: 'revoked', effect: 'grant', granted_at: '2026-11-05T00:00:00Z', revoked_at:'2026-11-06T00:00:00Z'}],
    revisions: {policyRevision:1, managementRevision:1, revokeEpoch:1},
  } });
  expect(access.permissions()).toEqual(['new','revoked','denied']);
  expect(access.selected()).toEqual(['new']);
});
it('discards an inspection response after the review is canceled', async () => {
  let resolve!: (value: ExternalAppInspection) => void;
  const onInspect = vi.fn((_request, _signal: AbortSignal) => new Promise<ExternalAppInspection>((done) => { resolve = done; }));
  const { setOpen } = mount({ onInspect });
  await download();
  await Promise.resolve(); setOpen(false); resolve(inspection); await Promise.resolve();
  expect(onInspect.mock.calls[0]![1].aborted).toBe(true);
  expect(document.querySelector('[data-app-update-submit]')).toBeNull();
});
it('reopens the same update transfer and aborts it only on cancel', async () => {
  const onDismiss = vi.fn(() => setOpen(false));
  const onInspect = vi.fn<Parameters<typeof AppUpdateReviewDialog>[0]['onInspect']>((_request, _signal, report) => {
    report?.({ stage: 'downloading', received: 500, total: 1000 });
    return new Promise(() => {});
  });
  const { setOpen } = mount({ onDismiss, onInspect });
  await download();
  expect(document.querySelector('progress')?.value).toBe(0.5);
  document.querySelector<HTMLButtonElement>('[data-app-update-hide]')!.click();
  expect(onInspect.mock.calls[0]![1].aborted).toBe(false);
  setOpen(true);
  await vi.waitFor(() => expect(document.querySelector('progress')?.value).toBe(0.5));
  expect(onInspect).toHaveBeenCalledOnce();
  document.querySelector<HTMLButtonElement>('[data-app-update-cancel]')!.click();
  expect(onInspect.mock.calls[0]![1].aborted).toBe(true);
});
it('reconciles unknown effects without replaying the update', async () => {
  const onCommitExternal = vi.fn().mockRejectedValueOnce(new PluginPlatformRequestError('PLUGIN_INVALID_REQUEST', 'lost response', {}, 'unknown')).mockResolvedValue(undefined);
  const { setCurrent, props } = mount({ onCommitExternal }); await ready();
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-reconcile]')).not.toBeNull());
  setCurrent({ ...item, managementRevision: 4, installedPackage: { packageHash: EXAMPLE_PACKAGE_HASHES.package_sha256, manifestHash: EXAMPLE_PACKAGE_HASHES.manifest_sha256, entriesHash: EXAMPLE_PACKAGE_HASHES.entries_sha256 } });
  document.querySelector<HTMLButtonElement>('[data-app-update-reconcile]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-complete]')).not.toBeNull());
  expect(onCommitExternal).toHaveBeenCalledTimes(2); expect(props.onRefresh).toHaveBeenCalledTimes(1);
  expect(onCommitExternal.mock.calls[1]![0]).toBe(inspection);
});
it('requires explicit confirmation for changed capabilities', async () => {
  mount({ onInspect: vi.fn(async () => exampleInspection({ ...inspection, security_summary: { ...inspection.security_summary, permissions: [{ permission_id: 'workspace.read', methods: ['read'], effects: ['read'], required: true }] } })) });
  await ready();
  expect(document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.disabled).toBe(true);
  expect(document.querySelector('[data-external-plugin-requested-permissions]')?.textContent).toContain('Workspace read');
  expect(document.querySelector('[data-external-plugin-report]')?.textContent).toContain('workspace.read');
  expect(document.body.textContent).toContain('Existing permission grants are retained.');
});
it('offers a fresh inspection after the reviewed package expires', async () => {
  const { props } = mount({ onInspect: vi.fn(async () => exampleInspection({ ...inspection, expires_at: '2000-01-01T00:00:00Z' })) });
  await ready();
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  expect(props.onCommitExternal).not.toHaveBeenCalled();
  expect(document.querySelector('[data-app-update-retry]')).not.toBeNull();
});
it('offers inventory-only refresh after a committed update', async () => {
  const onRefresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const { props } = mount({ onRefresh }); await ready();
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-complete]')).not.toBeNull());
  const refresh = document.querySelector<HTMLButtonElement>('[data-app-update-refresh]');
  expect(refresh).not.toBeNull();
  refresh!.click();
  await vi.waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(2));
  expect(props.onCommitExternal).toHaveBeenCalledTimes(1);
});

it('resolves a failed durable update to fresh review instead of waiting forever', async () => {
  const onCommitExternal = vi.fn()
    .mockRejectedValueOnce(new PluginPlatformRequestError('PLUGIN_INSTALL_INTERRUPTED', 'lost response', {}, 'unknown'))
    .mockRejectedValueOnce(new ExternalPackageInspectionTerminalError('Review again'));
  mount({ onCommitExternal }); await ready();
  document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-reconcile]')).not.toBeNull());
  document.querySelector<HTMLButtonElement>('[data-app-update-reconcile]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-app-update-retry]')).not.toBeNull());
  expect(onCommitExternal).toHaveBeenCalledTimes(2);
  expect(onCommitExternal.mock.calls[1]![0]).toBe(inspection);
});
