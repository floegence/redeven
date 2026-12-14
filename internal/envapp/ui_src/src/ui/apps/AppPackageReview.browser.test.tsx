import { AppCenterView } from './AppCenterView';
import { projectAppInventory } from './appInventoryProjection';
import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { PluginPlatformRequestError } from '@floegence/redevplugin-ui';
import { AppUpdateReviewDialog } from './AppUpdateReviewDialog';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { OFFICIAL_PLUGIN_CATALOG_SEED } from './officialAppCatalog.test-fixture';
import { exampleInspection, EXAMPLE_PACKAGE_HASHES } from './exampleAppPackage.test-fixture';
import type { AppInventoryItem, ExternalAppInspection, ExternalAppCommitResult } from './appTypes';

const official = OFFICIAL_PLUGIN_CATALOG_SEED[0]!;
const inspection = exampleInspection({ intent: { action: 'update', plugin_instance_id: 'metrics', expected_management_revision: 3 } });
const item: AppInventoryItem = {
  inventoryKey: 'instance:metrics', appID: official.appID, appInstanceID: 'metrics',
  displayName: 'Metrics', publisher: 'Example Publisher', description: '', iconFallback: 'generic',
  category: 'development', searchKeywords: [], pinned: false, sourceKind: 'official',
  externalPackage: { sourceProvenance: { kind: 'package_url', source_origin: 'https://example.com', source_path: '/plugin.redevplugin', redirect_chain: [], package_sha256: 'sha256:' + 'c'.repeat(64), resolved_at: '2026-11-05T00:00:00Z' }, executionApproval: inspection.execution_approval, updateEligibility: inspection.update_eligibility, securitySummary: inspection.security_summary },
  lifecycleState: 'enabled', hasUpdate: true, canCheckForUpdate: true, version: '4.4.8', managementRevision: 3, officialCatalog: official,
};
const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
let dispose: (() => void) | undefined;
afterEach(async () => {
  dispose?.(); document.body.replaceChildren(); document.documentElement.classList.remove('dark');
  localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY);
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
});
function host() { const el = document.createElement('div'); document.body.append(el); return el; }
async function settled() { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); }
function geometry(selector: string, maxHeight?: number) {
  const el = document.querySelector<HTMLElement>(selector)!;
  expect(el).not.toBeNull();
  const rect = el.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(0); expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(innerWidth + 1); expect(rect.bottom).toBeLessThanOrEqual(innerHeight + 1);
  expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth + 1);
  if (maxHeight) expect(rect.height).toBeLessThan(maxHeight);
  return rect;
}
async function capture(name: string) { await page.screenshot({ path: '../../../.vitest-attachments/package-review/' + name + '.png' }); }

it.each([{ locale: 'zh-CN', theme: 'dark', retry: '重试' }, { locale: 'de-DE', theme: 'light', retry: 'Wiederholen' }])(
  'keeps rate-limit guidance and explicit retry reachable on a narrow screen in $locale', async ({ locale, theme, retry }) => {
    await page.viewport(320, 568);
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, locale);
    const onPreview = vi.fn().mockRejectedValueOnce(new PluginPlatformRequestError('PLUGIN_RELEASE_GITHUB_RATE_LIMITED',
      'sensitive provider response', { retry_after_seconds: 2 })).mockResolvedValue({ version: '4.4.9' });
    const onInspect = vi.fn(async () => inspection);
    const onCommit = vi.fn();
    dispose = render(() => <I18nProvider><AppUpdateReviewDialog open item={item} canManage onOpenChange={vi.fn()}
      onPreview={onPreview} onInspect={onInspect} onCommitExternal={onCommit} onRefresh={vi.fn()}
      onCommitted={vi.fn()} onOpenSurface={vi.fn()} onViewPermissions={vi.fn()} /></I18nProvider>, host());
    const retryButton = () => document.querySelector<HTMLButtonElement>('[data-app-update-retry]');
    await expect.poll(() => retryButton()?.disabled).toBe(true);
    await settled();
    expect(retryButton()?.textContent).toContain(retry);
    const alert = document.querySelector('[role="alert"]')!.textContent;
    expect(alert).toMatch(/GitHub[ -]API/);
    expect(alert).toMatch(/\d{1,2}:\d{2}:\d{2}/);
    expect(alert).not.toMatch(/sensitive|PLUGIN_RELEASE|Try again/);
    for (const selector of ['[role="dialog"]', '[role="alert"]', '[data-app-update-footer]', '[data-app-update-retry]']) geometry(selector);
    await capture(`rate-limit-${locale}-${theme}`);
    await expect.poll(() => retryButton()?.disabled, { timeout: 5000 }).toBe(false);
    expect(onPreview).toHaveBeenCalledOnce();
    await userEvent.click(retryButton()!);
    await expect.poll(() => document.querySelector('[data-app-update-preview]')?.textContent).toContain('4.4.9');
    expect(onInspect).not.toHaveBeenCalled();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-app-update-download]')!);
    await expect.poll(() => document.querySelector('[data-app-update-submit]')).not.toBeNull();
    expect(onInspect).toHaveBeenCalledOnce();
    expect(onCommit).not.toHaveBeenCalled();
  },
);

it.each([{ width: 1440, height: 1024 }, { width: 390, height: 540 }])('scrolls only the manual update review body at $width by $height', async ({width, height}) => {
  await page.viewport(width, height);
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  const grants = Array.from({ length: 24 }, (_, i) => `fixture.read.${i}`);
  dispose = render(() => <AppUpdateReviewDialog open item={item} canManage onOpenChange={vi.fn()} onInspect={async () => ({...inspection, grantable_permissions: grants})}
    onCommitExternal={vi.fn()} onRefresh={vi.fn()} onCommitted={vi.fn()} onOpenSurface={vi.fn()} onViewPermissions={vi.fn()} />, host());
  await page.getByRole('button', { name: 'Get package', exact: true }).click();
  await expect.poll(() => document.querySelectorAll('[data-install-permission-choices] input:checked').length).toBe(grants.length);
  await settled();
  const panel = geometry('[role="dialog"]', Math.min(height - 31, 609));
  const actions = geometry('[data-app-update-footer]');
  const body = document.querySelector<HTMLElement>('[role="dialog"] .overflow-auto')!;
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  body.scrollTop = body.scrollHeight;
  await settled();
  expect(body.scrollTop).toBeGreaterThan(0);
  expect(geometry('[role="dialog"]').top).toEqual(panel.top);
  expect(geometry('[data-app-update-footer]').bottom).toEqual(actions.bottom);
  await capture(`bounded-manual-update-${width}`);
});

it.each([320, 390, 1180].flatMap(width => ['light', 'dark'].map(theme => ({ width, theme }))))(
  'keeps update review and completion compact at $width in $theme', async ({ width, theme }) => {
    await page.viewport(width, 844); await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const [current, setCurrent] = createSignal(item);
    let finish!: () => void;
    const onInspect = vi.fn(async () => inspection); const onRefresh = vi.fn();
    const onCommitExternal = vi.fn(() => new Promise<ExternalAppCommitResult>(resolve => { finish = () => {
      const hashes = EXAMPLE_PACKAGE_HASHES;
      setCurrent({ ...item, version: official.latestVersion, managementRevision: 4, lifecycleState: 'enabled',
        installedPackage: { packageHash: hashes.package_sha256, manifestHash: hashes.manifest_sha256, entriesHash: hashes.entries_sha256 },
        defaultLaunchTarget: { appID: item.appID, appInstanceID: 'metrics', surfaceID: 'main', displayName: 'Metrics', expectedManagementRevision: 4 } });
      resolve({} as ExternalAppCommitResult);
    }; }));
    dispose = render(() => <AppUpdateReviewDialog open item={current()} canManage onOpenChange={vi.fn()}
      onInspect={onInspect} onCommitExternal={onCommitExternal} onRefresh={onRefresh}
      onCommitted={vi.fn()} onOpenSurface={vi.fn()} onViewPermissions={vi.fn()} />, host());
    expect(onInspect).not.toHaveBeenCalled();
    await page.getByRole('button', { name: 'Get package', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-app-update-submit]')).not.toBeNull();
    await settled(); geometry('[role="dialog"]'); geometry('[data-app-update-footer]');
    expect(onInspect).toHaveBeenCalledTimes(1); expect(onRefresh).not.toHaveBeenCalled();
    await capture('update-review-' + width + '-' + theme);
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!);
    await settled(); geometry('[role="dialog"]', 350);
    await capture('update-installing-' + width + '-' + theme);
    finish();
    await expect.poll(() => document.querySelector('[data-app-update-complete]')).not.toBeNull();
    await settled(); geometry('[role="dialog"]', 360); geometry('[data-app-update-footer]');
    expect(document.querySelector('[data-app-update-open]')).not.toBeNull();
    await capture('update-complete-' + width + '-' + theme);
  },
);

it.each([320, 390, 1180])('contains inspection loading and failure at %i px', async (width) => {
  await page.viewport(width, 700);
  let reject!: (error: Error) => void;
  const onInspect = vi.fn(() => new Promise<ExternalAppInspection>((_resolve, fail) => { reject = fail; }));
  dispose = render(() => <AppUpdateReviewDialog open item={item} canManage onOpenChange={vi.fn()} onInspect={onInspect} onCommitExternal={vi.fn()} onRefresh={vi.fn()} onCommitted={vi.fn()} onOpenSurface={vi.fn()} onViewPermissions={vi.fn()} />, host());
  await page.getByRole('button', { name: 'Get package', exact: true }).click();
  await settled(); geometry('[role="dialog"]'); await capture('update-loading-' + width);
  reject(new Error('offline'));
  await expect.poll(() => document.querySelector('[data-app-update-retry]')).not.toBeNull();
  await settled(); geometry('[role="dialog"]'); await capture('update-error-' + width);
});

it.each(['official', 'community'] as const)('uses one upfront consent for %s market installs', async (sourceKind) => {
  await page.viewport(390, 844);
  const reviewed = exampleInspection();
  const onInspect = vi.fn(async (_request: unknown) => reviewed);
  const onCommit = vi.fn(async () => ({ plugin: { ...reviewed, plugin_instance_id: 'metrics', manifest: { plugin: { display_name: 'Metrics' } }, enable_state: 'enabled', update_eligibility: reviewed.update_eligibility }, operation: { version: reviewed.version, execution: { plugin_instance_id: 'metrics' } } }) as unknown as ExternalAppCommitResult);
  const onCommitted = vi.fn();
  const projection = projectAppInventory({ officialCatalog: [{ ...official, sourceKind }], installedPlugins: [] });
  dispose = render(() => <AppCenterView projection={projection} loading={false} canManagePlugins canOpenPluginSurfaces={false}
    onCommand={vi.fn()} onRefresh={vi.fn()} onInspectExternal={onInspect} onCommitExternal={onCommit} onRefreshInstalled={onCommitted} />, host());
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-app-center-install]')!);
  await expect.poll(() => document.querySelector('[data-app-download-preview]')).not.toBeNull();
  expect(onInspect).not.toHaveBeenCalled();
  geometry('[role="dialog"]'); geometry('[data-external-plugin-footer]');
  await page.getByRole('button', { name: 'Install app', exact: true }).click();
  expect(onInspect).toHaveBeenCalledOnce();
  expect(onInspect.mock.calls[0]?.[0]).toMatchObject({ sourceKind: 'github_repository', expected: official.installPreview });
  await expect.poll(() => onCommitted.mock.calls.length).toBe(1);
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(reviewed, expect.any(AbortSignal), []);
  await capture('market-' + sourceKind + '-complete');
});

it.each([{ width: 390, theme: 'dark' }, { width: 1180, theme: 'light' }])('keeps Chinese Flower consent and the final action visible at $width', async ({ width, theme }) => {
  await page.viewport(width, 844);
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  document.documentElement.classList.toggle('dark', theme === 'dark');
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'zh-CN');
  const offered = ['agent.conversation.read', 'agent.conversation.manage', 'agent.conversation.execute'];
  const base = exampleInspection();
  const reviewed: ExternalAppInspection = { ...base, grantable_permissions: offered, security_summary: { ...base.security_summary,
    permissions: offered.map(id => ({ permission_id: id, methods: [], effects: [], required: true })) } };
  const preset = official.distribution.installSource;
  if (preset.sourceKind !== 'github_repository') throw new Error('expected market preset');
  const projection = projectAppInventory({ officialCatalog: [{ ...official, distribution: { installSource: { ...preset, permissionOptions: offered, expected: { ...official.installPreview!, security_summary: reviewed.security_summary } } } }], installedPlugins: [] });
  const onCommit = vi.fn();
  dispose = render(() => <I18nProvider><AppCenterView projection={projection} loading={false} canManagePlugins canOpenPluginSurfaces={false}
    onCommand={vi.fn()} onRefresh={vi.fn()} onInspectExternal={async () => reviewed} onCommitExternal={onCommit} /></I18nProvider>, host());
  await expect.poll(() => document.querySelector('[data-app-center-install]')).not.toBeNull();
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-app-center-install]')!);
  const execute = page.getByRole('checkbox', { name: '运行 Flower', exact: true });
  await expect.element(execute).not.toBeChecked();
  await execute.click();
  await expect.element(page.getByRole('button', { name: '安装并允许', exact: true })).toBeVisible();
  geometry('[role="dialog"]'); geometry('[data-external-plugin-footer]');
  await capture(`install-permissions-zh-${width}-${theme}`);
  await page.getByRole('button', { name: '取消', exact: true }).click();
  expect(onCommit).not.toHaveBeenCalled();
});
