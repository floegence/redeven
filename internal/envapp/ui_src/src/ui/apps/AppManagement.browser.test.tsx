import { AppBackgroundStatus } from './AppBackgroundStatus';
import '../../index.css';
import { expectSingleInputFocus } from '../../styles/inputFocus.test-support';

import { Show, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { CommandProvider, LayoutProvider, NotificationProvider } from '@floegence/floe-webapp-core';
import { Shell, ActivityBar, type BarItemContextMenuRequest } from '@floegence/floe-webapp-core/layout';
import { Button } from '@floegence/floe-webapp-core/ui';
import {
  DEFAULT_WORKBENCH_THEME,
  WORKBENCH_THEME_IDS,
  WorkbenchSurface,
  createWorkbenchViewportFitForWidget,
  type WorkbenchState,
  type WorkbenchThemeId,
  type WorkbenchWidgetDefinition,
  type WorkbenchWidgetItem,
} from '@floegence/floe-webapp-core/workbench';
import type { PluginConfirmationIntent, PluginSurfaceHost } from '@floegence/redevplugin-ui';

import { I18nProvider, SUPPORTED_LOCALES, type RedevenLocale } from '../i18n';
import { loadEnvAppDictionary } from '../i18n/locales';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { redevenWorkbenchWidgets } from '../workbench/redevenWorkbenchWidgets';
import { ActivityAppSurfaceWindow } from './ActivityAppSurfaceWindow';
import { ExternalAppInstallDialog } from './ExternalAppInstallDialog';
import { AppConfirmationDialog, createAppConfirmationQueue } from './AppConfirmationQueue';
import { AppCenterView } from './AppCenterView';
import { AppCenterPageFixture } from './appCenterPage.testHarness';
import { AppSurfaceContainer, type AppSurfaceResolution } from './AppSurfaceContainer';
import { AppPanel } from './AppPanel';
import { AppPinContextMenu } from './AppPinContextMenu';
import { AppUpdateReviewDialog } from './AppUpdateReviewDialog';
import { officialAppCatalog } from './officialAppCatalog';
import {
  OFFICIAL_PLUGIN_CATALOG_SEED,
  OFFICIAL_PLUGIN_MARKET_SNAPSHOT,
} from './officialAppCatalog.test-fixture';
import { PLUGIN_MOBILE_TOUCH_TARGET_CLASS } from './appPresentation';
import type { AppSurfacePlacementCoordinator } from './appPlatform';
import type {
  ExternalAppCommitResult,
  ExternalAppInspection,
  AppInventoryItem,
  AppInventoryProjection,
  AppInstallExecutionProjection,
  AppPanelModel,
} from './appTypes';

const mediaCommands = commands as unknown as Readonly<{
  emulateMediaPreferences: (preferences: Readonly<{
    forcedColors?: null | 'active' | 'none';
    reducedMotion?: null | 'reduce' | 'no-preference';
  }>) => Promise<void>;
}>;

const viewportCases = [
  { width: 320, height: 720 },
  { width: 390, height: 844 },
  { width: 768, height: 820 },
  { width: 1440, height: 900 },
] as const;

const metricsHostPresentation = {
  default_locale: OFFICIAL_PLUGIN_MARKET_SNAPSHOT.apps[0]!.presentation.default_locale,
  locales: OFFICIAL_PLUGIN_MARKET_SNAPSHOT.apps[0]!.presentation.locales.map((locale) => ({
    locale: locale.locale,
    app_name: locale.app_name,
    ...(locale.publisher_name ? { publisher_name: locale.publisher_name } : {}),
    summary: locale.summary,
    description: [locale.summary],
    highlights: [locale.keywords.join(', ')],
    keywords: [...locale.keywords],
    surfaces: [{ surface_id: 'metrics.dashboard', label: locale.app_name }],
    settings: [],
  })),
};

const updateDialogViewportCases = [
  { width: 320, height: 568 },
  { width: 320, height: 720 },
  { width: 390, height: 844 },
  { width: 768, height: 820 },
  { width: 1180, height: 800 },
  { width: 1440, height: 900 },
] as const;

const metricsItem: AppInventoryItem = {
  inventoryKey: 'instance:metrics',
  appID: 'github.repo.1289352675.metrics',
  appInstanceID: 'plugini_redeven_official_metrics',
  displayName: 'Metrics',
  description: 'Manage Docker and Podman resources without leaving the current environment.',
  iconFallback: 'generic',
  category: 'infrastructure',
  searchKeywords: ['docker', 'podman'],
  publisher: 'Redeven',
  version: '2.0.0',
  managementRevision: 7,
  canDisable: true,
  lifecycleState: 'enabled',
  sourceKind: 'official',
  pinned: true,
  presentation: metricsHostPresentation,
  defaultLaunchTarget: {
    appID: 'github.repo.1289352675.metrics',
    appInstanceID: 'plugini_redeven_official_metrics',
    surfaceID: 'metrics.dashboard',
    displayName: 'Metrics',
    expectedManagementRevision: 7,
  },
  authorization: {
    grants: [],
    permissions: [{
      permissionID: 'metrics.read',
      group: 'read',
      requiredToOpen: true,
      methods: ['metrics.status'],
      requiredToOpenMethods: ['metrics.status'],
      granted: true,
      deniedByGrant: false,
      blockedByPolicy: false,
      grantBlockedByPolicy: false,
      blockedToOpen: false,
    }],
    revisions: {
      policyRevision: 3,
      managementRevision: 7,
      revokeEpoch: 2,
    },
  },
};

const toolboxItem: AppInventoryItem = {
  inventoryKey: 'instance:toolbox',
  appID: 'com.example.toolbox',
  appInstanceID: 'plugini_example_toolbox',
  displayName: 'Developer Toolbox With A Deliberately Long Name',
  description: 'A long description verifies that plugin copy stays inside its assigned readable column.',
  iconFallback: 'generic',
  category: 'development',
  searchKeywords: ['toolbox'],
  publisher: 'Example Publisher',
  version: '1.2.3',
  managementRevision: 4,
  lifecycleState: 'disabled', canEnable: true,
  sourceKind: 'community',
  pinned: false,
};

const projection: AppInventoryProjection = { items: [metricsItem, toolboxItem] };
const panelModel: AppPanelModel = {
  loading: false,
  tiles: [
    { kind: 'app', item: metricsItem, action: 'open_surface' },
    { kind: 'app', item: toolboxItem, action: 'open_details' },
    { kind: 'open_center', id: 'plugin-center', label: 'App Center' },
  ],
};

const updateDialogItem: AppInventoryItem = {
  ...metricsItem,
  version: '4.0.0',
  managementRevision: 18,
  lifecycleState: 'enabled', hasUpdate: true, canCheckForUpdate: true,
  sourceKind: 'community',
  installedPackage: {
    packageHash: 'sha256:previous-package',
    manifestHash: 'sha256:previous-manifest',
    entriesHash: 'sha256:previous-entries',
  },
  officialCatalog: OFFICIAL_PLUGIN_CATALOG_SEED[0],
  defaultLaunchTarget: {
    ...metricsItem.defaultLaunchTarget!,
    expectedManagementRevision: 18,
  },
};

const updatePanelModel: AppPanelModel = {
  loading: false,
  tiles: [
    { kind: 'app', item: updateDialogItem, action: 'open_surface' },
    { kind: 'open_center', id: 'plugin-center', label: 'App Center' },
  ],
};

const disposers: Array<() => void> = [];

function fixedHost(): HTMLDivElement {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0',
    overflow: 'hidden',
  });
  document.body.appendChild(host);
  return host;
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

function expectInsideViewport(element: Element, viewport: Readonly<{ width: number; height: number }>): void {
  const rect = element.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(-1);
  expect(rect.top).toBeGreaterThanOrEqual(-1);
  expect(rect.right).toBeLessThanOrEqual(viewport.width + 1);
  expect(rect.bottom).toBeLessThanOrEqual(viewport.height + 1);
}

function expectNoHorizontalOverflow(element: HTMLElement): void {
  expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
}

function expectTouchTarget(element: Element): void {
  const rect = element.getBoundingClientRect();
  expect(rect.width).toBeGreaterThanOrEqual(44);
  expect(rect.height).toBeGreaterThanOrEqual(44);
}

function expectTouchTargets(elements: readonly Element[]): void {
  const undersized = elements.flatMap((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width >= 44 && rect.height >= 44) return [];
    return [{
      control: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    }];
  });
  expect(undersized).toEqual([]);
}

async function expectScreenshotHasPixelVariance(): Promise<void> {
  // Capture settled content; an entry fade can legitimately contain only the
  // carrying plane in its early frames. Motion has separate intermediate checks.
  await Promise.allSettled(document.getAnimations().filter((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished));
  const screenshot = await page.screenshot({ save: false });
  expect(screenshot.length).toBeGreaterThan(1_000);
  const image = new Image();
  image.src = screenshot.startsWith('data:') ? screenshot : `data:image/png;base64,${screenshot}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const colorBuckets = new Set<string>();
  for (let index = 0; index < pixels.length; index += 16) {
    colorBuckets.add(`${pixels[index] >> 4}:${pixels[index + 1] >> 4}:${pixels[index + 2] >> 4}`);
  }
  expect(colorBuckets.size).toBeGreaterThan(4);
}

function mountPanel(mobile: boolean, model: AppPanelModel = panelModel, hoverPreview = false): Readonly<{
  host: HTMLElement;
  trigger: () => HTMLButtonElement | undefined;
  setOpen: (open: boolean) => void;
}> {
  const host = fixedHost();
  const [trigger, setTrigger] = createSignal<HTMLButtonElement>();
  const [open, setOpen] = createSignal(!hoverPreview);
  const renderPanel = () => <AppPanel id={mobile ? undefined : 'plugin-switcher-browser-test'}
    open={open()} hoverOpened={hoverPreview} mobile={mobile} contentOnly={mobile} trigger={trigger()} model={model}
    onClose={() => setOpen(false)} onOpenCenter={() => undefined}
    onOpenPluginSurface={() => undefined} onOpenPluginDetails={() => undefined} />;
  const Icon = () => <span />;
  disposers.push(render(() => {
    const panel = renderPanel();
    return mobile ? <LayoutProvider><CommandProvider>
    <Shell topBarMobileMode="hidden" sidebarMode="hidden"
      mobileNavigationActions={[{ id: 'plugins', icon: Icon, label: 'Apps', buttonRef: (element) => setTrigger(element ?? undefined),
        ariaExpanded: open, onClick: () => setOpen(!open()) }]}
      mobileNavigationPanel={{ id: 'plugin-switcher-browser-test', open: open(), title: 'Applications', header: null,
        onOpenChange: setOpen, trigger: trigger(), class: 'app-mobile-launcher-drawer', contentClass: 'min-h-0 flex-1 overflow-hidden',
        children: panel }}><button>Covered page action</button></Shell>
  </CommandProvider></LayoutProvider> : <>
    <button ref={setTrigger} type="button" data-testid="plugin-switcher-trigger" class="fixed left-3 top-5 h-11 w-11" onPointerEnter={() => { if (hoverPreview) setOpen(true); }}>Apps</button>
    <button type="button" data-testid="after-plugin-switcher" class="fixed bottom-3 right-3 h-11">After switcher</button>
    {panel}
  </>;
  }, host));
  return { host, trigger, setOpen };
}

function mountWorkbenchPanel(): Readonly<{
  dock: () => HTMLDivElement | undefined;
  setTheme: (theme: WorkbenchThemeId) => void;
  surface: () => HTMLDivElement | undefined;
}> {
  const host = fixedHost();
  const [dock, setDock] = createSignal<HTMLDivElement>();
  const [surface, setSurface] = createSignal<HTMLDivElement>();
  const [theme, setTheme] = createSignal<WorkbenchThemeId>(DEFAULT_WORKBENCH_THEME);
  const [trigger, setTrigger] = createSignal<HTMLButtonElement>();
  disposers.push(render(() => (
    <div
      ref={setSurface}
      class="workbench-surface relative h-full w-full"
      data-floe-dialog-surface-host="true"
      data-floe-surface-portal-layer="true"
      data-workbench-theme={theme()}
    >
      <div ref={setDock} class="workbench-dock workbench-dock-material">
        <button
          ref={(element) => queueMicrotask(() => setTrigger(element))}
          type="button"
          data-workbench-dock-action="apps"
          class="h-11 w-11"
        >
          Plugins
        </button>
      </div>
      <AppPanel
        id="plugin-switcher-workbench-browser-test"
        open
        mobile={false}
        placement="workbench"
        trigger={trigger()}
        model={panelModel}
        onClose={() => undefined}
        onOpenCenter={() => undefined}
        onOpenPluginSurface={() => undefined}
        onOpenPluginDetails={() => undefined}
      />
    </div>
  ), host));
  return { dock, setTheme, surface };
}

function mountPluginCenter(): HTMLElement {
  const host = fixedHost();
  disposers.push(render(() => (
    <AppCenterView
      projection={projection}
      loading={false}
      canManagePlugins
      canOpenPluginSurfaces
      onRefresh={() => undefined}
      onCommand={() => undefined}
    />
  ), host));
  return host;
}

async function mountLocalizedPluginCenter(locale: RedevenLocale): Promise<HTMLElement> {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, locale);
  await loadEnvAppDictionary(locale);
  const host = fixedHost();
  const localizedProjection: AppInventoryProjection = {
    items: [{
      ...metricsItem,
      officialCatalog: OFFICIAL_PLUGIN_CATALOG_SEED[0],
      lifecycleState: 'needs_attention',
      attentionReason: 'runtime_missing',
      displayName: 'Container Runtime Integration With A Deliberately Long Localized Layout Name',
    }],
  };
  disposers.push(render(() => (
    <I18nProvider>
      <AppCenterView
        projection={localizedProjection}
        loading={false}
        canManagePlugins
        canOpenPluginSurfaces
        onRefresh={() => undefined}
        onCommand={() => undefined}
      />
    </I18nProvider>
  ), host));
  return host;
}

function mountPluginCenterNavigation(): Readonly<{
  host: HTMLElement;
  openDetails: (inventoryKey: string) => void;
}> {
  const host = fixedHost();
  const [selectedInventoryKey, setSelectedInventoryKey] = createSignal<string>();
  const [focusRequest, setFocusRequest] = createSignal(0);
  disposers.push(render(() => (
    <AppCenterView
      projection={projection}
      loading={false}
      selectedInventoryKey={selectedInventoryKey()}
      focusRequest={focusRequest()}
      canManagePlugins
      canOpenPluginSurfaces
      onRefresh={() => undefined}
      onCommand={() => undefined}
    />
  ), host));
  return {
    host,
    openDetails: (inventoryKey) => {
      setSelectedInventoryKey(inventoryKey);
      setFocusRequest((request) => request + 1);
    },
  };
}

function unavailableInspection(): ExternalAppInspection {
  throw new Error('Inspection is not used on the source-stage geometry path');
}

function unavailableCommit(): ExternalAppCommitResult {
  throw new Error('Commit is not used on the source-stage geometry path');
}

function mountExternalDialog(
  onInspect: Parameters<typeof ExternalAppInstallDialog>[0]['onInspect'] = async () => unavailableInspection(),
): HTMLElement {
  const host = fixedHost();
  disposers.push(render(() => (
    <ExternalAppInstallDialog
      open
      onOpenChange={() => undefined}
      onInspect={onInspect}
      onCommit={async () => unavailableCommit()}
      onCommitted={() => undefined}
    />
  ), host));
  return host;
}

async function mountUpdateReviewDialog(inspection: ExternalAppInspection = browserUpdateInspection(), sourceOnly = false): Promise<HTMLElement> {
  const host = fixedHost();
  disposers.push(render(() => (
    <AppUpdateReviewDialog
      open
      item={{ ...updateDialogItem, canCheckForUpdate: false, officialCatalog: undefined, externalPackage: undefined }}
      canManage
      onOpenChange={() => undefined}
      onInspect={async () => inspection}
      onCommitExternal={async () => unavailableCommit()}

      onRefresh={() => undefined}
      onCommitted={() => undefined}
      onOpenSurface={() => undefined}
      onViewPermissions={() => undefined}
    />
  ), host));
  await expect.poll(() => document.querySelector('[data-app-update-source-file]')).not.toBeNull();
  expect(document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!.disabled).toBe(true);
  expect(document.querySelector('[role="dialog"] input[type="checkbox"]')).toBeNull();
  await page.getByRole('tab', { name: 'Package URL', exact: true }).click();
  await expect.poll(() => document.querySelector('[data-app-update-source-url]')).not.toBeNull();
  if (sourceOnly) return host;
  document.querySelector<HTMLInputElement>('[data-app-update-source-url]')!.value = 'https://plugins.example.com/package.redevplugin';
  document.querySelector<HTMLInputElement>('[data-app-update-source-url]')!.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector<HTMLButtonElement>('[data-app-update-inspect]')!.click();
  return host;
}

function mountPinnedActivityMenu(): { host: HTMLElement; onSelectInformation: ReturnType<typeof vi.fn> } {
  const host = fixedHost();
  const [request, setRequest] = createSignal<BarItemContextMenuRequest | null>(null);
  const onSelectInformation = vi.fn();
  const Icon = (props: { class?: string }) => <span class={props.class}>P</span>;
  disposers.push(render(() => (
    <>
      <div
        data-testid="activity-plugin-content"
        class="fixed inset-0"
        style={{ 'z-index': ENV_APP_FLOATING_LAYER.windowBase }}
      />
      <ActivityBar
        items={[{
          id: 'plugin-metrics',
          icon: Icon,
          label: 'Metrics',
          onContextMenu: setRequest,
        }]}
        activeId="plugin-metrics"
        onActiveChange={() => undefined}
      />
      <AppPinContextMenu
        request={request()}
        ariaLabel="Metrics actions"
        informationLabel="App information"
        pinLabel="Unpin from Activity Bar"
        onClose={() => setRequest(null)}
        onSelectInformation={onSelectInformation}
        onSelectPin={() => undefined}
      />
    </>
  ), host));
  return { host, onSelectInformation };
}

function mountLoadingUpdateReviewDialog(): {
  open: () => boolean;
  signal: () => AbortSignal | undefined;
} {
  const host = fixedHost();
  const [open, setOpen] = createSignal(true);
  let inspectionSignal: AbortSignal | undefined;
  disposers.push(render(() => (
    <AppUpdateReviewDialog
      open={open()}
      item={{ ...updateDialogItem, externalPackage: { sourceProvenance: { ...browserInspection().source_provenance, kind: 'package_url' } as never, securitySummary: browserInspection().security_summary, executionApproval: browserInspection().execution_approval, updateEligibility: browserInspection().update_eligibility } }}
      canManage
      onOpenChange={setOpen}
      onInspect={async (_request, signal) => {
        inspectionSignal = signal;
        return new Promise<never>(() => undefined);
      }}
      onCommitExternal={async () => unavailableCommit()}

      onRefresh={() => undefined}
      onCommitted={() => undefined}
      onOpenSurface={() => undefined}
      onViewPermissions={() => undefined}
    />
  ), host));
  return { open, signal: () => inspectionSignal };
}

function browserUpdateInspection(): ExternalAppInspection {
  return {
    ...browserInspection(),
    intent: {
      action: 'update',
      plugin_instance_id: updateDialogItem.appInstanceID!,
      expected_management_revision: updateDialogItem.managementRevision!,
    },
    app_id: updateDialogItem.appID,
    version: '4.1.0',
  };
}

async function mountLocalizedExternalDialog(
  locale: RedevenLocale,
  onInspect: Parameters<typeof ExternalAppInstallDialog>[0]['onInspect'],
): Promise<HTMLElement> {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, locale);
  await loadEnvAppDictionary(locale);
  const host = fixedHost();
  disposers.push(render(() => (
    <I18nProvider>
      <ExternalAppInstallDialog
        open
        onOpenChange={() => undefined}
        onInspect={onInspect}
        onCommit={async () => unavailableCommit()}
        onCommitted={() => undefined}
      />
    </I18nProvider>
  ), host));
  return host;
}

function browserInspection(): ExternalAppInspection {
  const packageHash = 'sha256:8ecf6c0d206ee557c5528e2192b2594b5d097912b83028d43ff1336532b06d13';
  const manifestHash = 'sha256:f96534ca709165d0e30f6e7713a57ec0754f84f84ccadc2edc000f19dde7cc3d';
  const entriesHash = 'sha256:8a0048517719d934e52406dc6e9964d9ca165728d3e530d2c4df16f619bf17fa';
  return {
    inspection_id: 'inspection_external_browser_test',
    expires_at: '2026-07-25T18:00:00Z',
    intent: { action: 'install', plugin_instance_id: 'plugini_external_browser_test' },
    publisher_id: 'com.example.publisher',
    app_id: 'com.example.toolbox',
    version: '1.2.3',
    inspected_hashes: { package_sha256: packageHash, manifest_sha256: manifestHash, entries_sha256: entriesHash },
    source_provenance: {
      kind: 'package_url',
      source_origin: 'https://plugins.example.com',
      source_path: '/toolbox.redevplugin',
      redirect_chain: [],
      package_sha256: packageHash,
      resolved_at: '2026-07-25T10:00:00Z',
    },
    execution_approval: { state: 'pending', reason_codes: [], assessed_at: '2026-07-25T10:00:00Z' },
    update_eligibility: { state: 'manual_only', reason_codes: [], assessed_at: '2026-07-25T10:00:00Z' },
    security_summary: {
      summary_sha256: 'sha256:9b30eca232030072294fcabdc98df492609672c92d2d04a545d5790119d1822b',
      permissions: [],
      methods: [],
      capability_contracts: [],
      workers: [],
      network: [{
        connector_id: 'github-api',
        configurable: false, surface_access: [],
        transport: 'http',
        scope: 'user',
        destinations: ['api.github.com:443'],
        auth_declared: true,
        tls_declared: true,
        method_access: [{ method: 'github.repositories', operations: ['http'], http_methods: ['GET'] }],
      }],
      storage: [],
      secret_refs: [],
      core_actions: [],
      intents: [],
      surfaces: [],
    },
  };
}

function mountMobileTouchTargetContract(): HTMLElement {
  const host = fixedHost();
  disposers.push(render(() => (
    <Button data-app-mobile-touch-contract size="sm" class={PLUGIN_MOBILE_TOUCH_TARGET_CLASS}>
      Critical plugin action
    </Button>
  ), host));
  return host;
}

function browserCoordinator(): AppSurfacePlacementCoordinator {
  return {
    open: async (slot) => {
      const iframe = document.createElement('iframe');
      iframe.srcdoc = '<!doctype html><html><body>Plugin surface</body></html>';
      slot.element.appendChild(iframe);
      return {
        element: iframe,
        surfaceInstanceId: 'surface_browser_activity',
        sendLifecycle: () => undefined,
        updateContext: () => undefined,
        setPointerLockEnabled: () => undefined,
        setSelectionEnabled: () => undefined,
        requestClose: async () => ({ quiesce: { outcome: 'acknowledged' as const, durationMs: 0 }, revokeDurationMs: 0, totalDurationMs: 0 }),
        close: async () => ({
          quiesce: { outcome: 'acknowledged', durationMs: 0 },
          revokeDurationMs: 0,
          totalDurationMs: 0,
        }),
        dispose: async () => undefined,
      } satisfies PluginSurfaceHost;
    },
    setVisible: () => undefined,
    fail: async () => undefined,
    release: async () => undefined,
    closePlugin: async () => undefined,
    invalidateAll: async () => undefined,
    invalidatePlugin: async () => undefined,
    closeAll: async () => undefined,
    dispose: async () => undefined,
  };
}

function mountActivityWindow(): HTMLElement {
  const host = fixedHost();
  const queue = createAppConfirmationQueue();
  disposers.push(render(() => (
    <LayoutProvider><NotificationProvider>
      <ActivityAppSurfaceWindow
        instanceID="activity_browser_plugin"
        target={metricsItem.defaultLaunchTarget!}
        coordinator={browserCoordinator()}
        confirmationQueue={queue}
        visible
        active
        focusRequest={1}
        onActivate={() => undefined}
        onClosed={() => undefined}
        onEndPluginSession={async () => true}
        onRetirementError={() => undefined}
      />
    </NotificationProvider></LayoutProvider>
  ), host));
  return host;
}

function mountConfirmationDialog(): HTMLElement {
  const host = fixedHost();
  const queue = createAppConfirmationQueue();
  const controller = new AbortController();
  const intent: PluginConfirmationIntent = {
    requestId: 'request_browser_confirmation',
    method: 'metrics.delete',
    params: { container_id: 'api' },
    requestHash: 'sha256:request-browser-confirmation',
    planHash: 'sha256:plan-browser-confirmation',
    plan: {
      summary: 'Delete the selected production container after reviewing the irreversible impact',
      action: 'Delete container',
      resource_display_name: 'api-production-container-with-a-deliberately-long-name',
      destructive: true,
      risk_flags: [{ title: 'Service interruption', detail: 'The running service will stop immediately.' }],
    },
    confirmationTokenId: 'confirmation_browser',
    signal: controller.signal,
  };
  void queue.createHandler({
    appID: metricsItem.appID,
    displayName: metricsItem.displayName,
    appInstanceID: metricsItem.appInstanceID!,
    surfaceID: metricsItem.defaultLaunchTarget!.surfaceID,
    canConfirm: () => true,
  })(intent);
  disposers.push(render(() => <AppConfirmationDialog queue={queue} />, host));
  return host;
}

function mountWorkbenchPluginChrome(viewport: Readonly<{ width: number; height: number }>): HTMLElement {
  const host = fixedHost();
  const productionDefinition = redevenWorkbenchWidgets.find((definition) => definition.type === 'redeven.app')!;
  const definition: WorkbenchWidgetDefinition = {
    ...productionDefinition,
    body: () => <div data-redeven-app-workbench-surface class="h-full w-full bg-background">Plugin surface</div>,
  };
  const item: WorkbenchWidgetItem = {
    id: 'workbench_plugin_browser',
    type: 'redeven.app',
    title: 'Developer Toolbox With A Deliberately Long Name',
    x: 20,
    y: 20,
    width: 720,
    height: 520,
    z_index: 1,
    created_at_unix_ms: Date.now(),
  };
  const [state, setState] = createSignal<WorkbenchState>({
    version: 1,
    widgets: [item],
    viewport: createWorkbenchViewportFitForWidget({
      widget: item,
      frameWidth: viewport.width,
      frameHeight: viewport.height,
      paddingPx: 32,
    }),
    locked: false,
    filters: {},
    selectedWidgetId: 'workbench_plugin_browser',
    theme: DEFAULT_WORKBENCH_THEME,
  });
  disposers.push(render(() => (
    <WorkbenchSurface
      state={state}
      setState={(updater) => setState(updater)}
      widgetDefinitions={[definition]}
      launcherWidgetTypes={[]}
      enableKeyboard={false}
    />
  ), host));
  return host;
}

beforeEach(async () => {
  await mediaCommands.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
  await page.viewport(1440, 900);
});

afterEach(async () => {
  while (disposers.length > 0) disposers.pop()?.();
  document.body.replaceChildren();
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.style.zoom = '';
  localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY);
  await mediaCommands.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
});

describe('plugin management browser geometry and interaction', () => {
  it('keeps the pinned Activity plugin menu above plugin content with compact file-menu sizing', async () => {
    const mounted = mountPinnedActivityMenu();
    const host = mounted.host;
    const trigger = host.querySelector<HTMLButtonElement>('[aria-label="Metrics"]')!;
    trigger.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 44,
      clientY: 88,
    }));
    await settle();

    const menu = document.querySelector<HTMLElement>('[data-context-menu-kind="plugin-pin"]')!;
    const actions = menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    const informationAction = menu.querySelector<HTMLButtonElement>('[data-floating-menu-item-id="plugin-information"]')!;
    const pinAction = menu.querySelector<HTMLButtonElement>('[data-floating-menu-item-id="plugin-pin-toggle"]')!;
    const icon = pinAction.querySelector<SVGElement>('svg')!;
    expect(Number.parseInt(getComputedStyle(menu).zIndex, 10)).toBeGreaterThan(ENV_APP_FLOATING_LAYER.windowCeiling);
    expect(actions).toHaveLength(2);
    expect(informationAction.textContent).toContain('App information');
    expect(getComputedStyle(pinAction).fontSize).toBe('12px');
    expect(getComputedStyle(icon).width).toBe('14px');
    informationAction.click();
    expect(mounted.onSelectInformation).toHaveBeenCalledTimes(1);
  });

  it.each([
    { width: 390, height: 844, theme: 'light' },
    { width: 390, height: 844, theme: 'dark' },
    { width: 1180, height: 900, theme: 'light' },
    { width: 1180, height: 900, theme: 'dark' },
  ])('shows a concise data-upgrade declaration at $width px in $theme', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    document.documentElement.classList.add(viewport.theme);
    const inspection = browserInspection();
    inspection.security_summary.data_upgrade = {
      from: [{ version: '1.0.0', shape_sha256: 'b'.repeat(64) }],
      method: 'data.convert', max_bytes: 1048576, max_runtime_ms: 3000,
    };
    mountExternalDialog(async () => inspection);
    await settle();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await userEvent.fill(dialog.querySelector<HTMLInputElement>('input[type="url"]')!, 'https://plugins.example.com/toolbox.redevplugin');
    dialog.querySelector<HTMLButtonElement>('[data-external-plugin-inspect]')!.click();
    await vi.waitFor(() => expect(dialog.querySelector('[data-external-plugin-data-upgrade]')).not.toBeNull());
    const upgrade = dialog.querySelector<HTMLElement>('[data-external-plugin-data-upgrade]')!;
    expect(upgrade.textContent).toBe('Upgrade saved data');
    expect(upgrade.textContent).not.toContain('data.convert');
    expectNoHorizontalOverflow(upgrade);
    const report = dialog.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(report.open).toBe(false);
    report.querySelector('summary')!.click();
    await settle();
    expect(report.textContent).toContain('method=data.convert');
    expect(report.textContent).toContain('from_version=1.0.0');
    expect(report.textContent).toContain('max_runtime_ms=3000');
    expectInsideViewport(dialog.querySelector<HTMLElement>('[data-external-plugin-footer]')!, viewport);
    expectNoHorizontalOverflow(dialog);
  });

  it('shows the data conversion in the update confirmation before approval', async () => {
    const inspection = browserUpdateInspection();
    inspection.security_summary.data_upgrade = {
      from: [{ version: '4.0.0', shape_sha256: 'b'.repeat(64) }],
      method: 'data.convert', max_bytes: 1048576, max_runtime_ms: 3000,
    };
    await mountUpdateReviewDialog(inspection);
    await vi.waitFor(() => expect(document.querySelector('[data-app-update-data-upgrade]')).not.toBeNull());
    expect(document.querySelector('[data-app-update-data-upgrade]')!.textContent)
      .toBe('Saved data may be upgraded. The previous data is retained.');
    expect(document.querySelector<HTMLButtonElement>('[data-app-update-submit]')!.disabled).toBe(true);
    const details = document.querySelector<HTMLElement>('[data-app-update-data-upgrade-details]')!;
    const report = details.closest<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(report.open).toBe(false);
    expect(details.textContent).toContain('method=data.convert');
    expect(details.textContent).toContain('max_runtime_ms=3000');
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).not.toContain('The publisher did not provide update notes');
    expect(dialog.textContent).not.toContain('See what will change before installing');
    expect(dialog.querySelector('details')!.textContent).toContain('Host package inspection is bound');
    const headings = [...dialog.querySelectorAll('h3')].filter(heading => !heading.closest('details:not([open])') && heading.checkVisibility());
    expect(headings.map(heading => heading.textContent)).toEqual(['Access and update impact']);
    report.querySelector('summary')!.click();
    if (!details.hasAttribute('open')) details.querySelector('summary')!.click();
    await settle();
    expect(report.open).toBe(true);
    expect(details.hasAttribute('open')).toBe(true);
    expect(details.innerText).toContain('method=data.convert');
    expect(details.innerText).toContain('max_runtime_ms=3000');
    expectNoHorizontalOverflow(dialog);
  });

  it.each([
    { width: 390, height: 844, theme: 'light' },
    { width: 390, height: 844, theme: 'dark' },
    { width: 1180, height: 900, theme: 'light' },
    { width: 1180, height: 900, theme: 'dark' },
  ])('contains official data-upgrade review at $width px in $theme', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    document.documentElement.classList.add(viewport.theme);
    const snapshot = structuredClone(OFFICIAL_PLUGIN_MARKET_SNAPSHOT);
    const preview = snapshot.apps[0]!.latest.install_preview!;
    preview.security_summary.data_upgrade = {
      from: [{ version: '1.0.0', shape_sha256: 'b'.repeat(64) }],
      method: 'data.convert', max_bytes: 1048576, max_runtime_ms: 3000,
    };
    const item: AppInventoryItem = {
      ...metricsItem, inventoryKey: 'catalog:upgrade', appInstanceID: undefined, version: undefined,
      managementRevision: undefined, defaultLaunchTarget: undefined, authorization: undefined,
      lifecycleState: 'not_installed', officialCatalog: officialAppCatalog(snapshot)[0]!,
    };
    const host = fixedHost();
    const onCommand = vi.fn();
    const onInspectExternal = vi.fn(async () => ({ ...browserInspection(), security_summary: item.officialCatalog!.installPreview!.security_summary }));
    const onCommitExternal = vi.fn();
    disposers.push(render(() => <AppCenterView projection={{ items: [item] }} loading={false} canManagePlugins canOpenPluginSurfaces onRefresh={() => undefined} onCommand={onCommand} onInspectExternal={onInspectExternal} onCommitExternal={onCommitExternal} />, host));
    await settle();
    host.querySelector<HTMLButtonElement>('[data-app-center-install="catalog:upgrade"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-app-download-preview]')).not.toBeNull());
    expect(onInspectExternal).not.toHaveBeenCalled();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('[data-external-plugin-data-upgrade]')?.textContent).toBe('Upgrade saved data');
    const details = dialog.querySelector<HTMLDetailsElement>('[data-app-preview-upgrade-details]')!;
    expect(details.open).toBe(false);
    details.querySelector('summary')!.click();
    await settle();
    expect(details.textContent).toContain('method=data.convert');
    expect(details.textContent).toContain('from_version=1.0.0');
    expect(details.textContent).toContain('max_runtime_ms=3000');
    expectNoHorizontalOverflow(dialog);
    expectInsideViewport(dialog.querySelector<HTMLElement>('[data-external-plugin-footer]')!, viewport);
    expect(onInspectExternal).not.toHaveBeenCalled();
    expect(onCommitExternal).not.toHaveBeenCalled();
    expect(onCommand).not.toHaveBeenCalled();
  });


  it.each([
    { width: 390, height: 844, theme: 'light' },
    { width: 390, height: 844, theme: 'dark' },
    { width: 1180, height: 900, theme: 'light' },
    { width: 1180, height: 900, theme: 'dark' },
  ])('reviews interval cadence with bounded technical disclosure at $width px in $theme', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    document.documentElement.classList.add(viewport.theme);
    const inspection = browserInspection();
    inspection.security_summary.background = { strategy: 'interval', worker_id: 'counter', method: 'counter.tick', interval_ms: 60000, max_runtime_ms: 5000 };
    mountExternalDialog(async () => inspection);
    await settle();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await userEvent.fill(dialog.querySelector<HTMLInputElement>('input[type="url"]')!, 'https://plugins.example.com/counter.redevplugin');
    dialog.querySelector<HTMLButtonElement>('[data-external-plugin-inspect]')!.click();
    await vi.waitFor(() => expect(dialog.querySelector('[data-external-plugin-background-access]')).not.toBeNull());
    const schedule = dialog.querySelector<HTMLElement>('[data-external-plugin-background-access]')!;
    expect(schedule.textContent).toBe('Every 1 min');
    const details = dialog.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(details.open).toBe(false);
    details.querySelector('summary')!.click(); await settle();
    expect(details.textContent).toContain('method=counter.tick');
    expect(details.textContent).toContain('interval_ms=60000; max_runtime_ms=5000');
    expectNoHorizontalOverflow(dialog);
    expectInsideViewport(dialog.querySelector<HTMLElement>('[data-external-plugin-footer]')!, viewport);
  });


  it.each([
    { width: 390, height: 844, theme: 'light' },
    { width: 390, height: 844, theme: 'dark' },
    { width: 1180, height: 900, theme: 'light' },
    { width: 1180, height: 900, theme: 'dark' },
  ])('keeps interval status and unknown outcome readable at $width px in $theme', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    document.documentElement.classList.add(viewport.theme);
    const host = fixedHost();
    disposers.push(render(() => <AppBackgroundStatus item={{ ...metricsItem, backgroundInterval: { state: 'scheduled', interval_ms: 60000, max_runtime_ms: 5000, last_outcome: 'unknown', next_run_at: '2026-10-31T10:00:00Z' } }} />, host));
    await settle();
    const status = host.querySelector<HTMLElement>('[data-app-background-status]')!;
    expect(status.textContent).toContain('Every 1 min');
    expect(status.textContent).toContain('Previous result unknown');
    expect(status.querySelector('button')).toBeNull();
    expectNoHorizontalOverflow(status);
    expectInsideViewport(status, viewport);
  });

  it('cancels and aborts an update review while update content is loading', async () => {
    const mounted = mountLoadingUpdateReviewDialog();
    await settle();
    expect(mounted.signal()).toBeUndefined();
    await page.getByRole('button', { name: 'Get package', exact: true }).click();

    const close = document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]')!;
    const cancel = document.querySelector<HTMLButtonElement>('[data-app-update-cancel]')!;
    expect(close).not.toBeNull();
    expect(getComputedStyle(close).display).not.toBe('none');
    expect(cancel).not.toBeNull();
    expect(mounted.signal()?.aborted).toBe(false);
    cancel.click();
    await settle();

    expect(mounted.signal()?.aborted).toBe(true);
    expect(mounted.open()).toBe(false);
  });

  it('keeps the Workbench plugin panel in the local layer with the Dock material in every theme', async () => {
    const mounted = mountWorkbenchPanel();
    await settle();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 180));

    for (const colorMode of ['light', 'dark'] as const) {
      document.documentElement.classList.remove('light', 'dark');
      document.documentElement.classList.add(colorMode);
      for (const theme of WORKBENCH_THEME_IDS) {
        mounted.setTheme(theme);
        await settle();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 180));

        const surface = mounted.surface()!;
        const dock = mounted.dock()!;
        const panel = surface.querySelector<HTMLElement>('#plugin-switcher-workbench-browser-test')!;
        const layer = panel.closest<HTMLElement>('[data-floe-surface-floating-layer="true"]')!;
        const dockStyle = getComputedStyle(dock);
        const panelStyle = getComputedStyle(panel);

        expect(surface.contains(layer)).toBe(true);
        expect(layer.closest('.workbench-surface')).toBe(surface);
        expect(getComputedStyle(layer).position).toBe('absolute');
        expect(panelStyle.position).not.toBe('fixed');
        expect({
          backgroundColor: panelStyle.backgroundColor,
          borderTopColor: panelStyle.borderTopColor,
          borderRadius: panelStyle.borderRadius,
          boxShadow: panelStyle.boxShadow,
          backdropFilter: panelStyle.backdropFilter,
        }).toEqual({
          backgroundColor: dockStyle.backgroundColor,
          borderTopColor: dockStyle.borderTopColor,
          borderRadius: dockStyle.borderRadius,
          boxShadow: dockStyle.boxShadow,
          backdropFilter: dockStyle.backdropFilter,
        });
        expect(panelStyle.borderRadius).toBe('16px');
        expect(getComputedStyle(panel.querySelector('header')!).borderBottomWidth).toBe('0px');
        expect(panel.querySelector('footer')).toBeNull();
      }
    }
  });

  it('opens Activity application commands above a retained plugin window without remounting it', async () => {
    await page.viewport(1280, 900);
    const host = fixedHost();
    const [trigger, setTrigger] = createSignal<HTMLButtonElement>();
    const [open, setOpen] = createSignal(false);
    const openCenter = vi.fn();
    disposers.push(render(() => <>
      <div data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true"
        style={{ position: 'fixed', inset: '0', isolation: 'isolate', 'z-index': '0' }}>
        <button ref={setTrigger} data-testid="retained-launcher-trigger" style={{ position: 'absolute', left: '12px', top: '300px' }} onClick={() => setOpen(true)}>Applications</button>
        <AppPanel id="retained-launcher" open={open()} mobile={false} trigger={trigger()} model={panelModel}
          onClose={() => setOpen(false)} onOpenCenter={openCenter}
          onOpenPluginSurface={() => undefined} onOpenPluginDetails={() => undefined} />
      </div>
      <iframe data-testid="retained-plugin-document" title="Retained plugin" srcdoc="<input value='Unsaved plugin edit'>"
        style={{ position: 'fixed', left: '160px', top: '50px', width: '900px', height: '800px', 'z-index': ENV_APP_FLOATING_LAYER.windowBase }} />
    </>, host));
    const frame = host.querySelector<HTMLIFrameElement>('iframe')!;
    await vi.waitFor(() => expect(frame.contentDocument?.querySelector('input')?.value).toBe('Unsaved plugin edit'));
    const retainedDocument = frame.contentDocument;
    await page.getByTestId('retained-launcher-trigger').click();
    await settle();
    const panel = document.querySelector<HTMLElement>('#retained-launcher')!;
    expect(panel.closest('[data-floe-dialog-surface-host]')).toBeNull();
    await page.getByRole('button', { name: 'App Center', exact: true }).click();
    expect(openCenter).toHaveBeenCalledOnce();
    expect(frame.contentDocument).toBe(retainedDocument);
    expect(frame.contentDocument?.querySelector('input')?.value).toBe('Unsaved plugin edit');
  });

  it('keeps decoded icons and labels stable on repeated Activity launcher hover', async () => {
    const iconURL = '/_redeven_proxy/api/app-market/apps/test-hover/icon';
    const fetchAsset = window.fetch.bind(window);
    using iconFetch = vi.spyOn(window, 'fetch').mockImplementation((input, init) =>
      fetchAsset(input === iconURL ? '/logo.png' : input, init));
    mountPanel(false, { loading: false, tiles: Array.from({ length: 7 }, (_, index) => ({
      kind: 'app', action: 'open_details', item: { ...toolboxItem, iconURL, inventoryKey: `hover:${index}`, displayName: `App ${index}` },
    })) }, true);

    const trigger = page.getByTestId('plugin-switcher-trigger');
    for (let opening = 0; opening < 3; opening++) {
      await trigger.hover();
      const panel = document.querySelector<HTMLElement>('[data-app-panel-motion-kind="activity-popover"]')!;
      const tiles = [...panel.querySelectorAll('[data-app-launcher-grid] > li')];
      expect(tiles).toHaveLength(7);
      await Promise.all(tiles.map(async (tile, index) => {
        await expect.poll(() => tile.querySelector('img')?.naturalWidth ?? 0).toBeGreaterThan(0);
        expect(tile.textContent).toContain(`App ${index}`);
      }));
      expect(tiles.map(tile => getComputedStyle(tile).animationName)).toEqual(tiles.map(() => 'none'));
      const content = panel.querySelector('[data-app-panel-content]')!;
      expect(getComputedStyle(content).transitionDuration).toBe('0s');
      expect(getComputedStyle(content).opacity).toBe('1');
      await page.getByTestId('after-plugin-switcher').hover();
      expect(panel.isConnected).toBe(false);
    }
    expect(iconFetch.mock.calls.filter(([input]) => input === iconURL)).toHaveLength(1);
  });

  it('opens the Activity launcher from its trigger and reverses the motion on close', async () => {
    await page.viewport(1440, 900);
    const mounted = mountPanel(false);
    const dialog = document.querySelector<HTMLElement>('#plugin-switcher-browser-test')!;

    expect(dialog.dataset.appPanelMotionState).toBe('entering');
    expect(document.querySelector('[data-app-launcher-backdrop]')).toBeNull();
    expect(dialog.dataset.appPanelMotionKind).toBe('activity-popover');
    await settle();
    expect(Number.parseFloat(getComputedStyle(dialog).getPropertyValue('--redeven-app-panel-enter-x'))).toBeLessThan(0);
    expect(getComputedStyle(dialog).transitionProperty).toContain('transform');

    await settle();
    expect(dialog.dataset.appPanelMotionState).toBe('open');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 260));
    expect(getComputedStyle(dialog).opacity).toBe('1');
    expect(new DOMMatrixReadOnly(getComputedStyle(dialog).transform).m11).toBeCloseTo(1, 2);

    mounted.setOpen(false);
    await Promise.resolve();
    expect(dialog.dataset.appPanelMotionState).toBe('closing');
    expect(getComputedStyle(dialog).pointerEvents).toBe('none');
  });

  it('removes launcher motion without delaying close when reduced motion is requested', async () => {
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'none' });
    const mounted = mountPanel(false);
    await settle();

    const dialog = document.querySelector<HTMLElement>('#plugin-switcher-browser-test')!;
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    expect(dialog.dataset.appPanelMotionState).toBe('open');
    expect(getComputedStyle(dialog).transitionDuration).toBe('0s');
    expect(getComputedStyle(dialog).transform).toBe('none');
    expect(getComputedStyle(dialog).opacity).toBe('1');

    mounted.setOpen(false);
    await Promise.resolve();
    expect(document.querySelector('[data-app-launcher-backdrop]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each(viewportCases.filter(({ width }) => width >= 768))(
    'anchors the nonmodal Activity Launcher without overflow at $width px',
    async (viewport) => {
      await page.viewport(viewport.width, viewport.height);
      const mounted = mountPanel(false);
      await settle();
      await new Promise<void>((resolve) => window.setTimeout(resolve, 260));

      const dialog = document.querySelector<HTMLElement>('#plugin-switcher-browser-test')!;
      expect(dialog.getAttribute('aria-modal')).toBeNull();
      expectInsideViewport(dialog, viewport);
      expectNoHorizontalOverflow(dialog);
      expect(dialog.getBoundingClientRect().width).toBe(424);
      expect(Math.abs(dialog.getBoundingClientRect().left - mounted.trigger()!.getBoundingClientRect().right - 16)).toBeLessThan(1);
      expect(mounted.host.inert).toBe(false);
      expect(document.querySelector('[data-app-launcher-backdrop]')).toBeNull();

      dialog.querySelector<HTMLInputElement>('[data-app-launcher-search]')!.focus();
      await userEvent.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(false);
    },
  );

  it.each([{ width: 768, height: 820 }, { width: 1440, height: 900 }])(
    'fits sixteen plugins in a four by four Activity flyout at $width px',
    async (viewport) => {
      await page.viewport(viewport.width, viewport.height);
      const model: AppPanelModel = {
        loading: false,
        tiles: Array.from({ length: 16 }, (_, index) => ({
          kind: 'app' as const,
          action: 'open_surface' as const,
          item: { ...metricsItem, inventoryKey: `instance:grid-${index}`, displayName: `Plugin ${index}`, presentation: undefined },
        })),
      };
      const mounted = mountPanel(false, model);
      await settle();
      await new Promise<void>((resolve) => window.setTimeout(resolve, 280));
      const dialog = document.querySelector<HTMLElement>('#plugin-switcher-browser-test')!;
      const search = dialog.querySelector<HTMLInputElement>('[data-app-launcher-search]')!;
      const header = dialog.querySelector('header')!;
      const grid = dialog.querySelector<HTMLElement>('[data-app-launcher-grid]')!;
      const body = grid.parentElement!;
      const tiles = Array.from(grid.querySelectorAll<HTMLElement>('[data-app-panel-tile]'));
      const rects = tiles.map((tile) => tile.getBoundingClientRect());
      expect(new Set(rects.map((rect) => Math.round(rect.left))).size).toBe(4);
      expect(new Set(rects.map((rect) => Math.round(rect.top))).size).toBe(4);
      expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight + 1);
      expect(dialog.getBoundingClientRect().height).toBe(427);
      expect(header.getBoundingClientRect().height).toBeLessThanOrEqual(55);
      for (const element of [search, dialog.querySelector('[data-app-center-market-action]')!, dialog.querySelector('h2')!]) {
        const rect = element.getBoundingClientRect();
        expect(Math.abs(rect.top + rect.height / 2 - (header.getBoundingClientRect().top + header.getBoundingClientRect().height / 2))).toBeLessThan(2);
      }
      expect(dialog.querySelector('footer')).toBeNull();
      expect(dialog.querySelector('[data-app-launcher-category-filter]')).not.toBeNull();
      expect(dialog.querySelector('[data-app-launcher-category="all"]')).toBeNull();
      expectInsideViewport(dialog, viewport);
      tiles[0]!.focus();
      await userEvent.keyboard('{ArrowRight}{ArrowDown}');
      expect(document.activeElement).toBe(tiles[5]);
      search.focus();
      await userEvent.type(search, 'Retained query');
      mounted.trigger()!.style.top = `${viewport.height - 50}px`;
      await page.viewport(viewport.width - 1, viewport.height);
      await settle();
      expectInsideViewport(dialog, { width: viewport.width - 1, height: viewport.height });
      expect(dialog.querySelector('[data-app-launcher-search]')).toBe(search);
      expect(search.value).toBe('Retained query');
      await userEvent.keyboard('{Escape}');
      expect(search.value).toBe('');
      const outside = document.querySelector<HTMLButtonElement>('[data-testid="after-plugin-switcher"]')!;
      await userEvent.click(outside);
      expect(document.activeElement).toBe(outside);
      expect(dialog.dataset.appPanelMotionState).toBe('closing');
    },
  );

  it('keeps the 320 px Plugin Switcher above usable navigation with touchable controls', async () => {
    const viewport = viewportCases[0];
    await page.viewport(viewport.width, viewport.height);
    mountPanel(true);
    await settle();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 260));

    const dialog = document.querySelector<HTMLElement>('.app-mobile-launcher-drawer')!;
    expect(dialog.getAttribute('aria-modal')).toBeNull();
    const nav = document.querySelector<HTMLElement>('[data-floe-shell-slot="mobile-tab-bar"]')!;
    expect(dialog.getBoundingClientRect().bottom).toBeLessThan(nav.getBoundingClientRect().top);
    expect(nav.closest('[inert]')).toBeNull();
    expectInsideViewport(dialog, viewport);
    expectNoHorizontalOverflow(dialog);

    expect(document.activeElement?.tagName).not.toBe('INPUT');
    expect(Number.parseFloat(getComputedStyle(dialog).borderTopLeftRadius)).toBeGreaterThanOrEqual(20);
    expect(dialog.getBoundingClientRect().top).toBeGreaterThanOrEqual(32);
    const actions = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'));
    expect(actions.length).toBeGreaterThanOrEqual(4);
    actions.forEach(expectTouchTarget);

    const lastAction = dialog.querySelector<HTMLButtonElement>('[data-app-center-market-action]')!;
    lastAction.focus();
    await userEvent.tab();
    expect(dialog.contains(document.activeElement) || nav.contains(document.activeElement)).toBe(true);
  });

  it('reopens the Plugin Switcher repeatedly with an immediately available tile and no visible loading state', async () => {
    await page.viewport(1440, 900);
    const mounted = mountPanel(false);
    await settle();

    for (let index = 0; index < 5; index += 1) {
      mounted.setOpen(false);
      await settle();
      mounted.setOpen(true);
      await settle();

      const tile = document.querySelector<HTMLButtonElement>('[data-app-panel-tile="instance:metrics"]');
      expect(tile).not.toBeNull();
      expect(tile?.textContent).toContain('Metrics');
      expect(getComputedStyle(tile!).opacity).not.toBe('0');
      expect(document.body.textContent).not.toContain('Loading apps...');
      expect(document.querySelector('[role="status"]')).toBeNull();
    }
  });

  it.each([
    { width: 320, height: 568, mobile: true },
    { width: 1440, height: 900, mobile: false },
  ])('renders only the New update badge without overlapping plugin actions at $width px', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    mountPanel(viewport.mobile, updatePanelModel);
    await settle();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 280));

    const tile = document.querySelector<HTMLElement>('[data-app-panel-tile="instance:metrics"]')!;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const badge = tile.querySelector<HTMLElement>('[data-app-update-badge]')!;
    const tileRect = tile.getBoundingClientRect();
    const badgeRect = badge.getBoundingClientRect();

    expect(badge.textContent).toBe('New');
    expect(badgeRect.width).toBeGreaterThanOrEqual(28);
    expect(badgeRect.height).toBeGreaterThanOrEqual(16);
    expect(badgeRect.left).toBeGreaterThanOrEqual(tileRect.left);
    expect(badgeRect.right).toBeLessThanOrEqual(tileRect.right);
    expect(dialog.querySelector('[data-app-panel-tile-menu]')).toBeNull();
    await expectScreenshotHasPixelVariance();
  });

  it.each(viewportCases)('keeps Plugin Center readable and non-overlapping at $width px', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    const host = mountPluginCenter();
    await settle();

    const view = host.querySelector<HTMLElement>('[data-app-center-view]')!;
    const shell = host.querySelector<HTMLElement>('[data-app-center-shell]')!;
    const master = host.querySelector<HTMLElement>('[data-app-center-master]')!;
    const item = host.querySelector<HTMLElement>('[data-app-center-item="instance:metrics"]')!;
    expectInsideViewport(view, viewport);
    expectNoHorizontalOverflow(view);
    expectNoHorizontalOverflow(shell);
    expect(host.querySelector('[data-app-center-details]')).toBeNull();
    expect(getComputedStyle(item).boxShadow).toBe('none');
    const filterTriggers = Array.from(host.querySelectorAll<HTMLElement>('[data-app-center-filter]'));
    expect(filterTriggers).toHaveLength(3);
    expect(filterTriggers.map((trigger) => trigger.textContent)).toEqual(expect.arrayContaining([
      expect.stringContaining('App source: All'),
      expect.stringContaining('Lifecycle: All'),
    ]));
    filterTriggers.forEach((trigger) => expect(trigger.querySelector('svg')).not.toBeNull());

    item.click();
    await settle();
    const details = host.querySelector<HTMLElement>('[data-app-center-details]')!;
    const detailControls = details.querySelector<HTMLElement>('[data-app-detail-controls]')!;
    const detailBody = details.querySelector<HTMLElement>('[data-app-detail-scroll-body]')!;
    const detailActions = details.querySelector<HTMLElement>('[data-app-action-row]')!;
    const selectedRow = item.closest<HTMLElement>('[data-app-directory-card]')!;
    expect(selectedRow.getAttribute('aria-current')).toBe('true');
    expect(getComputedStyle(selectedRow).boxShadow).toBe('none');
    expect(host.querySelector<HTMLElement>('[data-app-center-list]')!.className).toContain('grid-cols-[repeat(auto-fill');
    expect(getComputedStyle(details).overflowY).toBe('hidden');
    expect(getComputedStyle(detailBody).overflowY).toBe('auto');
    expect(detailControls.contains(detailActions)).toBe(true);
    expect(detailBody.contains(detailActions)).toBe(false);
    const detailsRect = details.getBoundingClientRect();
    const controlsRect = detailControls.getBoundingClientRect();
    expect(controlsRect.top).toBeGreaterThanOrEqual(detailsRect.top - 1);
    expect(controlsRect.bottom).toBeLessThanOrEqual(detailsRect.bottom + 1);

    if (viewport.width >= 1100) {
      expect(getComputedStyle(master).display).not.toBe('none');
      const masterRect = master.getBoundingClientRect();
      expect(Math.abs(masterRect.top - detailsRect.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(detailsRect.left - masterRect.right)).toBeLessThanOrEqual(1);
      expect(detailsRect.width).toBe(344);
      const visibleCard = master.querySelector('[data-app-center-item]')!;
      await page.elementLocator(visibleCard).click();
    } else {
      expect(getComputedStyle(master).display).toBe('none');
      expect(detailsRect.width).toBeCloseTo(shell.clientWidth, 0);
      expect(getComputedStyle(details.querySelector('[data-app-center-mobile-back]')!).display).not.toBe('none');
    }
  });

  it.each(viewportCases)('keeps card and sibling geometry stable throughout installation at $width px', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce' });
    document.documentElement.classList.add('dark');
    const host = fixedHost();
    const [operations, setOperations] = createSignal<AppInstallExecutionProjection[]>([]);
    disposers.push(render(() => (
      <AppCenterView
        projection={projection}
        loading={false}
        installOperations={operations()}
        canManagePlugins
        canOpenPluginSurfaces
        onRefresh={() => undefined}
        onCommand={() => undefined}
        onRetryInstall={() => undefined}
      />
    ), host));
    await settle();
    const card = host.querySelector<HTMLElement>('[data-app-directory-card="instance:metrics"]')!;
    const sibling = host.querySelector<HTMLElement>('[data-app-directory-card="instance:toolbox"]')!;
    const initialCard = card.getBoundingClientRect();
    const initialSibling = sibling.getBoundingClientRect();
    for (const observation of ['starting', 'watching', 'reconnecting', 'finalizing', 'failed'] as const) {
      setOperations([{
        appID: metricsItem.appID,
        appInstanceID: metricsItem.appInstanceID!,
        observation,
        execution: {
          execution_id: 'task', plugin_instance_id: metricsItem.appInstanceID!, kind: 'operation', status: observation === 'failed' ? 'failed' : 'running', cursor: 1, cancelable: false,
          created_at: '2026-09-05T00:00:00Z', updated_at: '2026-09-05T00:00:01Z',
        },
        progress: [{ task_id: 'task', request_id: 'request', stage: 'download', status: 'running', completed: 256, total: 512 }],
        ...(observation === 'failed' ? {
          failure: { source: 'execution' as const, code: 'PLUGIN_RELEASE_NETWORK', retryable: false, recovery: 'review_again' as const },
        } : {}),
      }]);
      await settle();
      expect(card.getBoundingClientRect().height).toBe(initialCard.height);
      expect(sibling.getBoundingClientRect().height).toBe(initialSibling.height);
      expect(sibling.getBoundingClientRect().top).toBe(initialSibling.top);
      expect(card.querySelector('[data-app-install-steps]')).toBeNull();
      expectNoHorizontalOverflow(card);
      expectNoHorizontalOverflow(card.querySelector<HTMLElement>('[data-app-center-card-actions]')!);
    }
    setOperations([{
      appID: metricsItem.appID, appInstanceID: metricsItem.appInstanceID!, observation: 'watching', progress: [],
      execution: {
        execution_id: 'task', plugin_instance_id: metricsItem.appInstanceID!, kind: 'operation', status: 'completed', cursor: 5, cancelable: false,
        created_at: '2026-09-05T00:00:00Z', updated_at: '2026-09-05T00:00:01Z',
      },
    }]);
    await settle();
    expect(card.querySelector('[data-app-install-summary]')).toBeNull();
    expect(card.querySelector<HTMLButtonElement>('[data-app-center-card-primary]')?.disabled).toBe(false);
    expect(card.getBoundingClientRect().height).toBe(initialCard.height);
    expect(sibling.getBoundingClientRect().top).toBe(initialSibling.top);
    await expectScreenshotHasPixelVariance();
  });

  it.each([
    { width: 320, height: 720, locale: 'zh-CN' as const },
    { width: 390, height: 844, locale: 'de-DE' as const },
    { width: 1440, height: 900, locale: 'zh-CN' as const },
  ])('opens localized installation details without overflow at $width px in $locale', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce' });
    localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, viewport.locale);
    await loadEnvAppDictionary(viewport.locale);
    document.documentElement.classList.add('dark');
    const host = fixedHost();
    disposers.push(render(() => <I18nProvider><AppCenterView
      projection={projection}
      loading={false}
      installOperations={[{
        appID: metricsItem.appID, appInstanceID: metricsItem.appInstanceID!, observation: 'watching',
        execution: { execution_id: 'task', plugin_instance_id: metricsItem.appInstanceID!, kind: 'operation', status: 'running', cursor: 1, cancelable: false, created_at: '2026-09-05T00:00:00Z', updated_at: '2026-09-05T00:00:01Z' },
        progress: [{ task_id: 'task', request_id: 'request', stage: 'download', status: 'running', completed: 262144, total: 524288 }],
      }]}
      canManagePlugins
      canOpenPluginSurfaces
      onCommand={() => undefined}
      onRefresh={() => undefined}
    /></I18nProvider>, host));
    await settle();
    await page.elementLocator(host.querySelector<HTMLElement>('[data-app-center-install-summary]')!).click();
    await settle();
    const details = host.querySelector<HTMLElement>('[data-app-center-details]')!;
    expectInsideViewport(details, viewport);
    expect(details.querySelectorAll('[data-app-install-stage]')).toHaveLength(4);
    expectNoHorizontalOverflow(details);
    for (const stage of details.querySelectorAll<HTMLElement>('[data-app-install-stage]')) expectNoHorizontalOverflow(stage);
    expect(host.querySelectorAll('[data-app-install-execution]')).toHaveLength(1);
    await expectScreenshotHasPixelVariance();
  });

  it('renders the selected Plugin Center detail with nonblank pixels in dark mode', async () => {
    await page.viewport(1440, 900);
    document.documentElement.classList.add('dark');
    const host = mountPluginCenter();
    await settle();
    host.querySelector<HTMLButtonElement>('[data-app-center-item="instance:metrics"]')!.click();
    await settle();

    const view = host.querySelector<HTMLElement>('[data-app-center-view]')!;
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(view.querySelector('[data-app-center-details]')).not.toBeNull();
    expectNoHorizontalOverflow(view);
    await expectScreenshotHasPixelVariance();
  });

  it('keeps the localized primary card action on one line before and after selection', async () => {
    await page.viewport(2048, 1200);
    const host = await mountLocalizedPluginCenter('zh-CN');
    await settle();

    const card = host.querySelector<HTMLElement>('[data-app-directory-card="instance:metrics"]')!;
    expect(card.querySelector('[data-app-center-item] [lang="zh-CN"]')).not.toBeNull();
    expect(card.querySelector('[data-app-center-item] [dir="auto"]')).not.toBeNull();
    const primary = card.querySelector<HTMLButtonElement>('[data-app-center-card-primary="instance:metrics"]')!;
    const label = primary.querySelector<HTMLElement>('[data-app-center-card-primary-label]')!;
    const actions = card.querySelector<HTMLElement>('[data-app-center-card-actions]')!;
    const initialHeight = primary.getBoundingClientRect().height;
    await expect.element(page.elementLocator(primary)).toHaveAccessibleName('查看运行时要求');
    // Measure layout pixels; transformed ancestors introduce fractional viewport rounding.
    expect(label.offsetHeight).toBe(16);
    expect(label.scrollHeight).toBeLessThanOrEqual(16);
    expect(primary.scrollWidth).toBeLessThanOrEqual(primary.clientWidth + 1);
    expect(primary.getBoundingClientRect().width).toBeGreaterThan(actions.getBoundingClientRect().width * 0.7);
    expectNoHorizontalOverflow(actions);

    card.querySelector<HTMLButtonElement>('[data-app-center-item="instance:metrics"]')!.click();
    await settle();

    expect(card.getAttribute('aria-current')).toBe('true');
    expect(label.offsetHeight).toBe(16);
    expect(label.scrollHeight).toBeLessThanOrEqual(16);
    // Transformed ancestors can serialize the same CSS pixel height fractionally.
    expect(primary.getBoundingClientRect().height).toBeCloseTo(initialHeight, 2);
    expect(primary.scrollWidth).toBeLessThanOrEqual(primary.clientWidth + 1);
    expectNoHorizontalOverflow(actions);
  });

  it('opens the Plugin Center card overflow menu in the browser', async () => {
    await page.viewport(1440, 900);
    const host = mountPluginCenter();
    await settle();

    const card = host.querySelector<HTMLElement>('[data-app-center-item="instance:metrics"]')!.closest('[data-app-directory-card]')!;
    expect(getComputedStyle(card).minHeight).toBe('144px');
    expect(card.getBoundingClientRect().height).toBeGreaterThanOrEqual(144);
    // Identity and a genuine two-line summary remain compact without clipping.
    expect(card.getBoundingClientRect().height).toBeLessThan(192);
    host.querySelector<HTMLButtonElement>('[data-app-center-card-menu="instance:metrics"]')!.click();
    await settle();

    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(menu.textContent).toContain('Open');
    expect(menu.textContent).not.toContain('Open in Workbench');
    expect(menu.textContent).toContain('View app details');
    const detailsAction = [...menu.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.trim() === 'View app details')!;
    detailsAction.click();
    await settle();
    expect(host.querySelector('[data-app-center-details]')?.textContent).toContain('Metrics');
  });

  it('opens a desktop filter from the keyboard and restores focus when dismissed', async () => {
    await page.viewport(1440, 900);
    const host = mountPluginCenter();
    await settle();
    const source = host.querySelector<HTMLElement>('[data-app-center-filter="source"]')!;
    const sourceTrigger = source.closest<HTMLElement>('[data-floe-dropdown-trigger]')!;
    const lifecycleTrigger = host.querySelector<HTMLElement>('[data-app-center-filter="lifecycle"]')!
      .closest<HTMLElement>('[data-floe-dropdown-trigger]')!;
    expect(source.matches('button, [role="button"]')).toBe(false);
    expect(source.tabIndex).toBe(-1);
    expect(sourceTrigger.tabIndex).toBe(0);
    sourceTrigger.focus();
    await userEvent.keyboard('{Enter}');
    await settle();
    expect(sourceTrigger.getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Escape}');
    await settle();
    expect(sourceTrigger.getAttribute('aria-expanded')).not.toBe('true');
    expect(document.activeElement).toBe(sourceTrigger);
    await userEvent.tab();
    expect(document.activeElement).toBe(lifecycleTrigger);
  });

  it.each(viewportCases.filter(({ width }) => width <= 390))(
    'keeps mobile filter state and clear available at $width px',
    async (viewport) => {
      await page.viewport(viewport.width, viewport.height);
      const host = mountPluginCenter();
      await settle();
      const trigger = host.querySelector<HTMLElement>('.plugin-center-filter-trigger')!;
      expectInsideViewport(trigger, viewport);
      expectTouchTarget(trigger);
      trigger.focus();
      await userEvent.keyboard('{Enter}');
      await page.getByRole('menuitem', { name: 'App source: All', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Official', exact: true }).click();
      await settle();
      expect(trigger.textContent).toContain('1');
      trigger.focus();
      await userEvent.keyboard('{Enter}');
      await expect.element(page.getByRole('menuitem', { name: 'App source: Official', exact: true })).toBeVisible();
      await page.getByRole('menuitem', { name: 'Clear filters', exact: true }).click();
      await settle();
      expect(trigger.textContent).not.toContain('1');
      expect(document.activeElement).toBe(trigger);
    },
  );

  it('supports the 320 px Plugin Center list-to-detail drill-in and back navigation', async () => {
    const viewport = viewportCases[0];
    await page.viewport(viewport.width, viewport.height);
    const host = mountPluginCenter();
    await settle();

    const master = host.querySelector<HTMLElement>('[data-app-center-master]')!;
    const item = host.querySelector<HTMLButtonElement>('[data-app-center-item="instance:metrics"]')!;
    expect(getComputedStyle(master).display).not.toBe('none');
    expect(host.querySelector('[data-app-center-details]')).toBeNull();
    expectTouchTarget(item);
    expectTouchTargets([
      host.querySelector<HTMLElement>('[data-app-center-install-external]')!.closest<HTMLElement>('[role="button"]')!,
      host.querySelector<HTMLElement>('[data-app-center-search]')!,
      host.querySelector<HTMLElement>('[data-app-center-refresh]')!,
      ...Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')),
    ]);

    item.click();
    await settle();
    const details = host.querySelector<HTMLElement>('[data-app-center-details]')!;
    const back = host.querySelector<HTMLButtonElement>('[data-app-center-mobile-back]')!;
    expect(getComputedStyle(master).display).toBe('none');
    expect(getComputedStyle(details).display).not.toBe('none');
    expectTouchTarget(back);
    expect(document.activeElement).toBe(details.querySelector('[data-app-center-detail-heading]'));
    expectTouchTarget(host.querySelector<HTMLButtonElement>('[role="switch"]')!);
    expectInsideViewport(details, viewport);
    expectNoHorizontalOverflow(details);

    const permissionSwitch = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
    permissionSwitch.click();
    await settle();
    const permissionDialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expectTouchTargets(Array.from(permissionDialog.querySelectorAll<HTMLButtonElement>('button:not([aria-label="Close"])')));
    permissionDialog.querySelector<HTMLButtonElement>('button:not([aria-label="Close"])')?.click();
    await settle();

    back.click();
    await settle();
    expect(getComputedStyle(master).display).not.toBe('none');
    expect(host.querySelector('[data-app-center-details]')).toBeNull();
    expect(document.activeElement).toBe(item);
  });

  it('returns the 320 px Plugin Center to its list for search and tab changes', async () => {
    await page.viewport(320, 720);
    const host = mountPluginCenter();
    await settle();
    const master = host.querySelector<HTMLElement>('[data-app-center-master]')!;
    host.querySelector<HTMLButtonElement>('[data-app-center-item="instance:metrics"]')!.click();
    await settle();
    expect(getComputedStyle(master).display).toBe('none');

    const search = host.querySelector<HTMLInputElement>('[data-app-center-search]')!;
    await userEvent.fill(search, 'metrics');
    await settle();
    expect(getComputedStyle(master).display).not.toBe('none');
    expect(host.querySelector('[data-app-center-details]')).toBeNull();
    expect(document.activeElement).toBe(search);

    host.querySelector<HTMLButtonElement>('[data-app-center-item="instance:metrics"]')!.click();
    await settle();
    const discover = host.querySelector<HTMLButtonElement>('[role="tab"][id$="-tab-discover"]')!;
    discover.click();
    await settle();
    expect(getComputedStyle(master).display).not.toBe('none');
    expect(host.querySelector('[data-app-center-details]')).toBeNull();
    expect(discover.getAttribute('aria-selected')).toBe('true');
  });

  it.each(SUPPORTED_LOCALES)(
    'keeps the 320 px Plugin Center contained for %s long copy',
    async (locale) => {
      await page.viewport(320, 720);
      const host = await mountLocalizedPluginCenter(locale);
      await settle();
      const view = host.querySelector<HTMLElement>('[data-app-center-view]')!;
      expect(view).not.toBeNull();
      expect(document.documentElement.lang).toBe(locale);
      expectInsideViewport(view, { width: 320, height: 720 });
      expectNoHorizontalOverflow(view);
      expectNoHorizontalOverflow(host.querySelector<HTMLElement>('[data-app-center-shell]')!);
      const item = host.querySelector<HTMLButtonElement>('[data-app-center-item="instance:metrics"]')!;
      expect(item.querySelector(`[lang="${locale}"]`)).not.toBeNull();
      expectTouchTargets([
        host.querySelector<HTMLElement>('[data-app-center-install-external]')!.closest<HTMLElement>('[role="button"]')!,
        host.querySelector<HTMLElement>('[data-app-center-search]')!,
        host.querySelector<HTMLElement>('[data-app-center-refresh]')!,
        ...Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')),
      ]);

      item.click();
      await settle();
      const detail = host.querySelector<HTMLElement>('[data-app-center-details]')!;
      expect(detail.querySelector(`[data-app-author-content] [lang="${locale}"]`)).not.toBeNull();
      expectNoHorizontalOverflow(detail);
    },
  );

  it('reopens a kept-alive mobile plugin detail for every shell navigation request', async () => {
    await page.viewport(320, 720);
    const navigation = mountPluginCenterNavigation();
    await settle();

    navigation.openDetails('instance:metrics');
    await settle();
    const master = navigation.host.querySelector<HTMLElement>('[data-app-center-master]')!;
    const details = navigation.host.querySelector<HTMLElement>('[data-app-center-details]')!;
    const back = navigation.host.querySelector<HTMLButtonElement>('[data-app-center-mobile-back]')!;
    expect(getComputedStyle(master).display).toBe('none');
    expect(getComputedStyle(details).display).not.toBe('none');
    expect(document.activeElement).toBe(details.querySelector('[data-app-center-detail-heading]'));

    back.click();
    await settle();
    expect(getComputedStyle(master).display).not.toBe('none');
    expect(navigation.host.querySelector('[data-app-center-details]')).toBeNull();

    navigation.openDetails('instance:metrics');
    await settle();
    const reopenedDetails = navigation.host.querySelector<HTMLElement>('[data-app-center-details]')!;
    expect(getComputedStyle(master).display).toBe('none');
    expect(getComputedStyle(reopenedDetails).display).not.toBe('none');
    expect(document.activeElement).toBe(reopenedDetails.querySelector('[data-app-center-detail-heading]'));
  });

  it('moves desktop keyboard focus into details for shell navigation requests', async () => {
    await page.viewport(1440, 900);
    const navigation = mountPluginCenterNavigation();
    const staleTrigger = document.createElement('button');
    staleTrigger.textContent = 'View issue';
    document.body.append(staleTrigger);
    staleTrigger.focus();
    expect(document.activeElement).toBe(staleTrigger);

    navigation.openDetails('instance:metrics');
    await settle();
    const heading = navigation.host.querySelector<HTMLHeadingElement>('[data-app-center-detail-heading]')!;
    expect(heading.textContent).toBe('Metrics');
    expect(document.activeElement).toBe(heading);
  });

  it.each([320, 1440])('keeps update source tabs keyboard accessible at %i px', async (width) => {
    await page.viewport(width, 800);
    await mountUpdateReviewDialog(browserUpdateInspection(), true);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const tabs = Array.from(dialog.querySelectorAll<HTMLElement>('[role="tab"]'));
    expect(tabs).toHaveLength(3);
    expectTouchTargets(tabs);
    expectNoHorizontalOverflow(dialog);
    await expect.element(page.getByRole('tab', { name: 'Package URL', exact: true })).toBeVisible();
    const source = dialog.querySelector<HTMLInputElement>('[data-app-update-source-url]')!;
    expectSingleInputFocus(source);
    tabs[0].focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByRole('textbox', { name: 'GitHub repository URL', exact: true })).toBeVisible();
    expect(document.activeElement).toBe(tabs[1]);
    expect(dialog.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe(tabs[1].id);
    await userEvent.keyboard('{End}');
    await expect.poll(() => dialog.querySelector('[data-app-update-source-file]')).not.toBeNull();
    expect(document.activeElement).toBe(tabs[2]);
    await userEvent.keyboard('{Home}');
    await expect.poll(() => dialog.querySelector('[data-app-update-source-url]')).not.toBeNull();
    expect(document.activeElement).toBe(tabs[0]);
    await page.screenshot({ path: '../../../.vitest-attachments/plugin-center-update-source-' + width + '.png' });
  });

  it('uses one focus border in the external package source form', async () => {
    mountExternalDialog();
    await settle();
    document.querySelectorAll<HTMLInputElement>('input[type="url"]').forEach(expectSingleInputFocus);
    expect(document.querySelector('input[type="url"]')).toBeTruthy();
  });

  it.each(viewportCases)('keeps the external install source step contained at $width px', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    mountExternalDialog();
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const content = dialog.querySelector<HTMLElement>('[data-external-plugin-dialog]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expectInsideViewport(dialog, viewport);
    expectNoHorizontalOverflow(dialog);
    expectNoHorizontalOverflow(content);

    const sourceTabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const sourceLabels = sourceTabs.map(tab => tab.querySelector<HTMLElement>('span:last-child')!);
    expect(sourceTabs).toHaveLength(3);
    expect(sourceLabels).toHaveLength(3);
    for (const [index, label] of sourceLabels.entries()) {
      await expect.element(page.elementLocator(sourceTabs[index])).toHaveAccessibleName(label.textContent!);
      expect(getComputedStyle(label).whiteSpace).toBe('nowrap');
      expect(getComputedStyle(label).textOverflow).toBe('ellipsis');
      expect(getComputedStyle(label).overflow).toBe('hidden');
    }
    for (let index = 1; index < sourceTabs.length; index += 1) {
      expect(sourceTabs[index - 1].getBoundingClientRect().right)
        .toBeLessThanOrEqual(sourceTabs[index].getBoundingClientRect().left + 1);
    }
    await page.screenshot({ path: '../../../.vitest-attachments/plugin-center-install-source-' + viewport.width + '.png' });
    const progress = dialog.querySelector<HTMLElement>('[data-install-progress]')!;
    expect(progress.textContent).toContain('Step 1 of 4');
    expect(progress.getBoundingClientRect().height).toBeLessThanOrEqual(1);
    expect(dialog.querySelector('[data-install-progress-track]')).toBeNull();
    if (viewport.width === 320) {
      expectTouchTargets([
        ...sourceTabs,
        ...Array.from(dialog.querySelectorAll<HTMLInputElement>('input:not([type="file"])')),
        ...Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
          .filter((button) => button.getAttribute('role') !== 'tab'),
      ]);
    }
  });

  it.each([
    { width: 1440, height: 900, scrolling: false, reducedMotion: 'no-preference' },
    { width: 390, height: 844, scrolling: false, reducedMotion: 'no-preference' },
    { width: 390, height: 370, scrolling: true, reducedMotion: 'no-preference' },
    { width: 390, height: 370, scrolling: true, reducedMotion: 'reduce' },
  ] as const)('keeps source-switch widths stable at $width x $height with $reducedMotion motion', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    await mediaCommands.emulateMediaPreferences({ reducedMotion: viewport.reducedMotion });
    mountExternalDialog();
    await settle();
    // Finish the separate opening transform before measuring content resizing.
    await new Promise((resolve) => setTimeout(resolve, 300));

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const body = dialog.querySelector<HTMLElement>('[data-floe-dialog-body]')!;
    const sourceTabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(sourceTabs).toHaveLength(3);
    expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);

    const initialPanelWidth = dialog.getBoundingClientRect().width;
    const initialBodyWidth = body.clientWidth;
    const initialPanelHeight = dialog.getBoundingClientRect().height;
    const sampleSourceChange = async (tabID: string) => {
      const samples: Array<{ panel: number; body: number; height: number }> = [];
      const heightAnimations = new Set<Animation>();
      sourceTabs.find(tab => tab.id === tabID)!.click();
      await new Promise<void>((resolve) => {
        const start = performance.now();
        const tick = () => {
          samples.push({
            panel: dialog.getBoundingClientRect().width,
            body: body.clientWidth,
            height: dialog.getBoundingClientRect().height,
          });
          for (const animation of dialog.getAnimations()) {
            if (animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some(frame => 'height' in frame)) {
              heightAnimations.add(animation);
            }
          }
          const elapsed = performance.now() - start;
          const settled = !dialog.getAnimations().some(animation => animation.playState === 'running') && !dialog.style.willChange;
          if (elapsed < 400 || (!settled && elapsed < 1500)) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      expect(samples.length).toBeGreaterThan(1);
      expect(samples.every(({ panel, body: width }) => panel === initialPanelWidth && width === initialBodyWidth), JSON.stringify(samples)).toBe(true);
      if (viewport.reducedMotion === 'reduce') expect(heightAnimations.size).toBe(0);
      expect(dialog.style.height).toBe('');
      expect(dialog.style.willChange).toBe('');
      expectNoHorizontalOverflow(body);
      expectInsideViewport(dialog.querySelector<HTMLElement>('[data-external-plugin-footer]')!, viewport);
      return samples;
    };

    const growing = await sampleSourceChange('external-plugin-source-tab-github_repository');
    await expect.element(page.getByRole('textbox', { name: 'GitHub repository URL', exact: true })).toBeVisible();
    expect(body.scrollHeight > body.clientHeight).toBe(viewport.scrolling);
    const expandedHeight = dialog.getBoundingClientRect().height;
    expect(expandedHeight).toBeGreaterThan(initialPanelHeight + 1);
    if (viewport.reducedMotion === 'no-preference') {
      expect(growing.some(({ height }) => height > initialPanelHeight + 1 && height < expandedHeight - 1)).toBe(true);
    }
    if (viewport.scrolling) {
      body.scrollTop = 100;
      expect(body.scrollTop).toBeGreaterThan(0);
      body.scrollTop = 0;
    }

    const shrinking = await sampleSourceChange('external-plugin-source-tab-package_url');
    expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);
    expect(dialog.getBoundingClientRect().height).toBeCloseTo(initialPanelHeight, 0);
    if (viewport.reducedMotion === 'no-preference') {
      expect(shrinking.some(({ height }) => height > initialPanelHeight + 1 && height < expandedHeight - 1)).toBe(true);
    }

    // The file source has a different intrinsic height from the URL source.
    // Switching from either source must preserve the same content width.
    await sampleSourceChange('external-plugin-source-tab-package_upload');
    expect(dialog.querySelector('input[type="file"]')).not.toBeNull();
    await sampleSourceChange('external-plugin-source-tab-github_repository');
    await expect.element(page.getByRole('textbox', { name: 'GitHub repository URL', exact: true })).toBeVisible();
    expect(body.scrollHeight > body.clientHeight).toBe(viewport.scrolling);
  });

  it.each([
    { width: 1280, height: 900, theme: 'light' },
    { width: 1280, height: 900, theme: 'dark' },
    { width: 390, height: 844, theme: 'light' },
    { width: 390, height: 844, theme: 'dark' },
  ])('keeps a verified application review concise at $width px in $theme', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    document.documentElement.classList.add(viewport.theme);
    const inspection = browserInspection();
    inspection.presentation = {
      default_locale: 'en-US', locales: [{
        locale: 'en-US', app_name: 'Weather', publisher_name: 'Example Publisher',
        summary: 'Weather', description: ['Weather'], highlights: [], keywords: ['weather'], surfaces: [], settings: [],
      }],
    };
    inspection.security_summary.network = ['forecast.example.com:443', 'search.example.com:443'].map((destination, index) => ({
      connector_id: 'weather-' + index, configurable: false, surface_access: [], transport: 'http', scope: 'user',
      destinations: [destination], auth_declared: false, tls_declared: true, method_access: [],
    }));
    inspection.security_summary.storage = [{ store_id: 'weather', kind: 'kv', scope: 'user', schema_version: 1, quota_bytes: 1024, method_access: [] }];
    mountExternalDialog(async () => inspection);
    await settle();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await userEvent.fill(dialog.querySelector<HTMLInputElement>('input[type="url"]')!, 'https://plugins.example.com/weather.redevplugin');
    dialog.querySelector<HTMLButtonElement>('[data-external-plugin-inspect]')!.click();
    await settle();
    expectInsideViewport(dialog, viewport);
    expectNoHorizontalOverflow(dialog);
    expect(dialog.querySelector('[data-external-plugin-identity]')?.textContent).toContain('Weather');
    expect(dialog.querySelector('[data-external-plugin-identity]')?.textContent).not.toContain(inspection.app_id);
    expect(dialog.querySelector('[data-external-plugin-access-summary]')?.textContent?.match(/Connect to/g)).toHaveLength(1);
    const report = dialog.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(report.open).toBe(false);
    expectInsideViewport(dialog.querySelector<HTMLElement>('[data-external-plugin-footer]')!, viewport);
    expect(dialog.getBoundingClientRect().height).toBeLessThan(viewport.height * 0.8);
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it.each(viewportCases)('keeps the external install review contained at $width px', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    mountExternalDialog(async () => browserInspection());
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const input = dialog.querySelector<HTMLInputElement>('input[type="url"]')!;
    await userEvent.fill(input, 'https://plugins.example.com/toolbox.redevplugin');
    dialog.querySelector<HTMLButtonElement>('[data-external-plugin-inspect]')!.click();
    await settle();

    const consent = dialog.querySelector<HTMLElement>('[data-external-plugin-confirmation]')!;
    const packageReview = dialog.querySelector<HTMLElement>('[data-external-plugin-review]')!;
    const highlights = dialog.querySelector<HTMLElement>('[data-external-plugin-review-highlights]')!;
    const report = dialog.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    const footer = dialog.querySelector<HTMLElement>('[data-external-plugin-footer]')!;
    expect(packageReview.textContent).toContain('Declared access');
    expect(packageReview.textContent).not.toContain('Waiting for your approval');
    expect(highlights.textContent).toContain('api.github.com:443');
    expect(highlights.textContent).toContain('Access');
    expect(highlights.textContent).not.toContain('Other access to review');
    expect(highlights.textContent).not.toContain('declares no app capabilities or access');
    expect(report.open).toBe(false);
    expect(document.activeElement).toBe(packageReview.querySelector('[data-external-plugin-review-heading]'));
    expect(footer.contains(consent)).toBe(true);
    expectInsideViewport(dialog, viewport);
    expectNoHorizontalOverflow(consent);
    expectNoHorizontalOverflow(packageReview);
    expectNoHorizontalOverflow(highlights);
    expectNoHorizontalOverflow(report);
    expectNoHorizontalOverflow(footer);
    if (viewport.width === 320) {
      expectTouchTarget(consent);
      expectInsideViewport(consent, viewport);
      const touchContractHost = mountMobileTouchTargetContract();
      await settle();
      expectTouchTarget(touchContractHost.querySelector<HTMLElement>('[data-app-mobile-touch-contract]')!);
      await expectScreenshotHasPixelVariance();
    }
    report.querySelector<HTMLElement>('summary')!.click();
    await settle();
    expect(report.open).toBe(true);
    expectNoHorizontalOverflow(report);
  });

  it('keeps a long localized review contained and its report keyboard-operable', async () => {
    const viewport = { width: 320, height: 720 } as const;
    await page.viewport(viewport.width, viewport.height);
    await mountLocalizedExternalDialog('de-DE', async () => browserInspection());
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await userEvent.fill(dialog.querySelector<HTMLInputElement>('input[type="url"]')!, 'https://plugins.example.com/toolbox.redevplugin');
    dialog.querySelector<HTMLButtonElement>('[data-external-plugin-inspect]')!.click();
    await settle();

    const packageReview = dialog.querySelector<HTMLElement>('[data-external-plugin-review]')!;
    const highlights = dialog.querySelector<HTMLElement>('[data-external-plugin-review-highlights]')!;
    const report = dialog.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    const reportSummary = report.querySelector<HTMLElement>('summary')!;
    const footer = dialog.querySelector<HTMLElement>('[data-external-plugin-footer]')!;
    expect(document.documentElement.lang).toBe('de-DE');
    expect(document.activeElement).toBe(packageReview.querySelector('[data-external-plugin-review-heading]'));
    expectInsideViewport(dialog, viewport);
    [dialog, packageReview, highlights, report, footer].forEach(expectNoHorizontalOverflow);

    reportSummary.focus();
    expect(document.activeElement).toBe(reportSummary);
    await userEvent.keyboard('{Enter}');
    await settle();
    expect(report.open).toBe(true);
    await userEvent.keyboard('{Space}');
    await settle();
    expect(report.open).toBe(false);
  });

  it.each(updateDialogViewportCases)(
    'keeps the update review footer visible and actions unwrapped at $width x $height',
    async (viewport) => {
      await page.viewport(viewport.width, viewport.height);
      await mountUpdateReviewDialog();
      await settle();

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const content = dialog.querySelector<HTMLElement>('[data-app-update-dialog]')!;
      const footer = dialog.querySelector<HTMLElement>('[data-app-update-footer]')!;
      const submit = dialog.querySelector<HTMLButtonElement>('[data-app-update-submit]')!;
      const consent = footer.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      expectInsideViewport(dialog, viewport);
      expectInsideViewport(footer, viewport);
      expectNoHorizontalOverflow(dialog);
      expectNoHorizontalOverflow(content);
      expectNoHorizontalOverflow(footer);
      expect(getComputedStyle(submit).whiteSpace).toBe('nowrap');
      expect(submit.scrollWidth).toBeLessThanOrEqual(submit.clientWidth + 1);
      if (viewport.width < 640) {
        expectTouchTarget(submit);
        expectTouchTarget(footer.querySelector<HTMLButtonElement>('button')!);
      } else {
        expect(submit.getBoundingClientRect().height).toBeGreaterThanOrEqual(32);
        expect(footer.querySelector<HTMLButtonElement>('button')!.getBoundingClientRect().height).toBeGreaterThanOrEqual(32);
      }
      expect(consent).not.toBeNull();
      if (viewport.width === 320 && viewport.height === 568) await expectScreenshotHasPixelVariance();
    },
  );

  it('keeps update review controls operable at the 320 px effective layout of 200 percent zoom', async () => {
    await page.viewport(320, 568);
    await mountUpdateReviewDialog();
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const footer = dialog.querySelector<HTMLElement>('[data-app-update-footer]')!;
    const submit = dialog.querySelector<HTMLButtonElement>('[data-app-update-submit]')!;
    expectInsideViewport(dialog, { width: 320, height: 568 });
    expectInsideViewport(footer, { width: 320, height: 568 });
    expectNoHorizontalOverflow(dialog);
    expect(getComputedStyle(submit).whiteSpace).toBe('nowrap');
    expectTouchTarget(submit);
  });

  it.each(viewportCases)(
    'keeps Activity, Workbench, and confirmation window chrome contained at $width px',
    async (viewport) => {
      await page.viewport(viewport.width, viewport.height);
      mountActivityWindow();
      await settle();
      const activity = document.querySelector<HTMLElement>('[data-redeven-app-activity-window="true"]')!;
      expect(activity).not.toBeNull();
      expectInsideViewport(activity, viewport);
      expectNoHorizontalOverflow(activity);
      expect(activity.querySelector('[data-app-surface-host]')).not.toBeNull();
      expect(activity.querySelector('[data-app-quick-pin]')).toBeNull();
      expect(activity.querySelector('[data-floe-floating-window-control="close"]')).not.toBeNull();
      await page.screenshot({ path: '../../../.vitest-attachments/plugin-window-chrome-' + viewport.width + '.png' });

      while (disposers.length > 0) disposers.pop()?.();
      document.body.replaceChildren();
      const workbenchHost = mountWorkbenchPluginChrome(viewport);
      await settle();
      const widget = workbenchHost.querySelector<HTMLElement>('[data-workbench-widget-type="redeven.app"]')!;
      expect(widget).not.toBeNull();
      expectInsideViewport(widget, viewport);
      expectNoHorizontalOverflow(widget);
      expect(widget.querySelector('[data-redeven-app-workbench-surface]')).not.toBeNull();
      expect(widget.querySelector('[aria-label="Remove widget"]')).not.toBeNull();

      while (disposers.length > 0) disposers.pop()?.();
      document.body.replaceChildren();
      mountConfirmationDialog();
      // The first confirmation loads its dialog asynchronously. Geometry is
      // meaningful only after the actual user-visible dialog is present.
      await expect.element(page.getByRole('dialog')).toBeVisible();
      await settle();
      const confirmation = document.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(confirmation).not.toBeNull();
      expectInsideViewport(confirmation, viewport);
      expectNoHorizontalOverflow(confirmation);
      if (viewport.width === 320) {
        expectTouchTargets(Array.from(confirmation.querySelectorAll<HTMLButtonElement>('button')));
      }
    },
  );

  it('keeps primary plugin flows operable without waiting for motion', async () => {
    await page.viewport(320, 720);
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'none' });
    const host = mountPluginCenter();
    await settle();

    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    const card = host.querySelector<HTMLElement>('[data-app-center-item="instance:metrics"]')!.closest('[data-app-directory-card]')!;
    expect(getComputedStyle(card).animationName).toBe('none');
    expect(getComputedStyle(card).transitionDuration).toBe('0s');
    host.querySelector<HTMLButtonElement>('[data-app-center-item="instance:metrics"]')!.click();
    await Promise.resolve();
    const details = host.querySelector<HTMLElement>('[data-app-center-details]')!;
    expect(getComputedStyle(details).display).not.toBe('none');
    expect(getComputedStyle(details).animationName).toBe('none');
    host.querySelector<HTMLButtonElement>('[data-app-center-mobile-back]')!.click();
    await Promise.resolve();
    expect(getComputedStyle(host.querySelector<HTMLElement>('[data-app-center-master]')!).display).not.toBe('none');
  });

  it.each(['light', 'dark'])('uses shared quiet card planes and controls in the %s theme', async (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      await page.viewport(1440, 900);
      const host = mountPluginCenter();
      await settle();
      const card = host.querySelector<HTMLElement>('[data-app-directory-card="instance:metrics"]')!;
      const initialFill = getComputedStyle(card).backgroundColor;
      expect(card.getAttribute('data-floe-card-variant')).toBe('default');
      expect(getComputedStyle(card).boxShadow).toBe('none');
      const line = document.createElement('span');
      line.hidden = true;
      line.style.color = 'var(--floe-line)';
      card.append(line);
      const lineColor = getComputedStyle(line).color;
      line.remove();
      expect(getComputedStyle(card).borderTopWidth).toBe('1px');
      expect(getComputedStyle(card).borderTopColor).toBe(lineColor);
      expect(getComputedStyle(card).paddingTop).toBe('12px');
      const identity = card.querySelector('[data-app-center-item]')!.firstElementChild!;
      const iconBounds = identity.firstElementChild!.getBoundingClientRect();
      expect(iconBounds.width).toBeCloseTo(32, 2);
      expect(iconBounds.height).toBeCloseTo(32, 2);
      expect(getComputedStyle(identity.querySelector('[dir="auto"]')!).fontSize).toBe('13px');
      expect(host.querySelector('[data-app-center-card-primary]')?.getAttribute('data-floe-control')).toBe('button');
      expect(host.querySelector('[data-app-center-search]')?.getAttribute('data-floe-control')).toBe('input');
      await page.elementLocator(card).hover();
      await settle();
      expect(getComputedStyle(card).boxShadow).toBe('none');
      expect(getComputedStyle(card).backgroundColor).toBe(initialFill);
      expect(new DOMMatrixReadOnly(getComputedStyle(card).transform).m42).toBe(0);
      await page.screenshot({ path: '../../../.vitest-attachments/plugin-center-directory-' + theme + '.png' });
      await page.elementLocator(card.querySelector('[data-app-center-item]')!).click();
      await settle();
      expect(card.getAttribute('aria-current')).toBe('true');
      expect(getComputedStyle(card).backgroundColor).not.toBe(initialFill);
      expect(getComputedStyle(card).boxShadow).toBe('none');
      await page.screenshot({ path: '../../../.vitest-attachments/plugin-center-details-' + theme + '.png' });
    } finally {
      document.documentElement.classList.remove('dark');
    }
  });

  it('keeps the external review report operable with reduced motion and forced colors', async () => {
    await page.viewport(390, 844);
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    mountExternalDialog(async () => browserInspection());
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await userEvent.fill(dialog.querySelector<HTMLInputElement>('input[type="url"]')!, 'https://plugins.example.com/toolbox.redevplugin');
    dialog.querySelector<HTMLButtonElement>('[data-external-plugin-inspect]')!.click();
    await settle();

    const report = dialog.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    expect(window.matchMedia('(forced-colors: active)').matches).toBe(true);
    expect(report.open).toBe(false);
    report.querySelector<HTMLElement>('summary')!.click();
    await Promise.resolve();
    expect(report.open).toBe(true);
    expectNoHorizontalOverflow(dialog);
    expectNoHorizontalOverflow(report);
  });
});


it.each([{ width: 1440, height: 900 }, { width: 390, height: 844 }])(
  'returns from an Activity window to the same Plugin Center controls at $width px', async (viewport) => {
    await page.viewport(viewport.width, viewport.height);
    const host = fixedHost();
    const [open, setOpen] = createSignal(false);
    const coordinator = browserCoordinator();
    const opening = vi.spyOn(coordinator, 'open');
    const release = vi.spyOn(coordinator, 'release');
    const items = Array.from({ length: 40 }, (_, index) => ({
      ...metricsItem, inventoryKey: `instance:metrics-${index}`, displayName: `Metrics ${index}`,
      appInstanceID: `metrics-${index}`, presentation: undefined,
      defaultLaunchTarget: { ...metricsItem.defaultLaunchTarget!, appInstanceID: `metrics-${index}` },
    }));
    disposers.push(render(() => <LayoutProvider><NotificationProvider>
      <AppCenterView projection={{ items }} loading={false} canManagePlugins canOpenPluginSurfaces
        onRefresh={() => undefined} onCommand={() => setOpen(true)} />
      <Show when={open()}>
        <ActivityAppSurfaceWindow instanceID="center-open" target={metricsItem.defaultLaunchTarget!}
          coordinator={coordinator} confirmationQueue={createAppConfirmationQueue()} visible active focusRequest={1}
          onActivate={() => undefined} onClosed={() => setOpen(false)}
          onEndPluginSession={async () => true} onRetirementError={(error) => { throw error; }} />
      </Show>
    </NotificationProvider></LayoutProvider>, host));
    await settle();
    const center = host.querySelector<HTMLElement>('[data-app-center-view]')!;
    const search = host.querySelector<HTMLInputElement>('[data-app-center-search]')!;
    await userEvent.fill(search, 'Metrics');
    const list = host.querySelector<HTMLElement>('[data-app-center-list]')!;
    const trigger = list.querySelectorAll<HTMLButtonElement>('[data-app-center-card-primary]')[12];
    trigger.scrollIntoView({ block: 'center', behavior: 'instant' });
    await settle();
    let scroll = list.scrollTop;
    trigger.addEventListener('pointerdown', () => { scroll = list.scrollTop; }, { once: true });
    await page.elementLocator(trigger).click();
    expect(scroll).toBeGreaterThan(0);
    await expect.poll(() => document.querySelector('[data-redeven-app-activity-window] iframe')).not.toBeNull();
    const windowSurface = document.querySelector<HTMLElement>('[data-redeven-app-activity-window]')!;
    expectInsideViewport(windowSurface, viewport);
    expect(host.querySelector('[data-app-center-view]')).toBe(center);
    expect(search.value).toBe('Metrics');
    expect(list.scrollTop).toBe(scroll);
    await page.screenshot({ path: `../../../.vitest-attachments/plugin-center-open-${viewport.width}.png` });
    await page.elementLocator(windowSurface).getByRole('button', { name: 'Close', exact: true }).click();
    await expect.poll(() => document.querySelector('[data-redeven-app-activity-window]')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(trigger);
    const slot = opening.mock.calls[0][0];
    expect(release).toHaveBeenCalledWith(slot, { alreadyClosed: true });
    expect(release.mock.calls.every(([released]) => released === slot)).toBe(true);
    expect(host.querySelector('[data-app-center-view]')).toBe(center);
    expect(search.value).toBe('Metrics');
    expect(list.scrollTop).toBe(scroll);
  },
);

describe('Workbench Plugin Center page continuity', () => {
  it.each(['no-preference', 'reduce'] as const)('retains management state and restores focus with %s motion', async (reducedMotion) => {
    await mediaCommands.emulateMediaPreferences({ reducedMotion });
    await page.viewport(1440, 1000);
    const host = fixedHost();
    const [open, setOpen] = createSignal(false);
    const [canvas, setCanvas] = createSignal<WorkbenchState>({ version: 1, widgets: [{
      id: 'saved-plugin', type: 'redeven.app', title: 'Metrics', x: 80, y: 100,
      width: 720, height: 520, z_index: 3, created_at_unix_ms: 100,
    }], viewport: { x: 40, y: 20, scale: 0.7 }, locked: false, filters: {}, selectedWidgetId: 'saved-plugin', theme: DEFAULT_WORKBENCH_THEME });
    const definition: WorkbenchWidgetDefinition = { ...redevenWorkbenchWidgets.find((item) => item.type === 'redeven.app')!,
      body: () => <div>Saved plugin component</div> };
    const close = () => {
      setOpen(false);
      queueMicrotask(() => host.querySelector<HTMLButtonElement>('[data-testid="center-entry"]')?.focus());
    };
    disposers.push(render(() => <AppCenterPageFixture open={open()} background={
      <div data-test-scaled-canvas style={{ transform: 'translate(80px, 40px) scale(0.7)', 'transform-origin': 'top left' }}>
        <button data-testid="center-entry" onClick={() => setOpen(true)}>Manage plugins</button>
        <button data-testid="canvas-input">Canvas input</button>
        <div class="h-[800px] w-[1400px]">
          <WorkbenchSurface state={canvas} setState={setCanvas} widgetDefinitions={[definition]} launcherWidgetTypes={[]} enableKeyboard={!open()} />
        </div>
      </div>
    }>
      <AppCenterView visible={open()} focusRequest={open() ? 1 : 0} projection={projection} loading={false} canManagePlugins canOpenPluginSurfaces
        onRefresh={() => undefined} onCommand={() => undefined} onClose={close} />
    </AppCenterPageFixture>, host));
    await userEvent.click(page.getByTestId('center-entry'));
    await settle();
    const dialog = document.querySelector<HTMLElement>('[data-redeven-app-center-page]')!;
    await expect.poll(() => dialog.getBoundingClientRect().bottom).toBe(1000);
    expectInsideViewport(dialog, { width: 1440, height: 1000 });
    expectNoHorizontalOverflow(dialog);
    expect(dialog.querySelectorAll('h1, h2')).toHaveLength(1);
    const search = dialog.querySelector<HTMLInputElement>('input[type="search"], input[placeholder]')!;
    expect(search).not.toBeNull();
    await userEvent.fill(search, 'Metrics');
    await settle();
    const content = dialog.querySelector('[data-app-center]') ?? search.parentElement;
    let isolated = host.querySelector('[data-testid="canvas-input"]') as HTMLElement | null;
    while (isolated && !isolated.inert) isolated = isolated.parentElement;
    expect(isolated).not.toBeNull();
    const placement = structuredClone(canvas());
    dialog.querySelector<HTMLElement>('[data-app-center-view]')!.focus();
    await userEvent.keyboard('{ArrowRight}{Delete}{Backspace}');
    expect(canvas()).toEqual(placement);
    await userEvent.click(dialog.querySelector('[data-app-center-close]')!);
    expect(dialog.dataset.pageVisible).toBe('false');
    await expect.poll(() => document.activeElement).toBe(host.querySelector('[data-testid="center-entry"]'));
    await userEvent.click(page.getByTestId('center-entry'));
    await settle();
    const restored = document.querySelector<HTMLElement>('[data-redeven-app-center-page]')!;
    expect(restored.contains(content)).toBe(true);
    expect(restored.querySelector<HTMLInputElement>('input[type="search"], input[placeholder]')?.value).toBe('Metrics');
    await expectScreenshotHasPixelVariance();
  });
});


it('keeps a dragged and scaled plugin component stable through update and reconnection', async () => {
  await page.viewport(1440, 1000);
  const host = fixedHost();
  const target = metricsItem.defaultLaunchTarget!;
  const [resolution, setResolution] = createSignal<AppSurfaceResolution>({ target, generation: 0, status: 'ready' });
  const original: WorkbenchWidgetItem = { id: 'plugin-continuity', type: 'redeven.app', title: 'Metrics',
    x: 180, y: 150, width: 720, height: 520, z_index: 3, created_at_unix_ms: 100 };
  const [state, setState] = createSignal<WorkbenchState>({ version: 1, widgets: [original],
    viewport: { x: 60, y: 40, scale: 0.8 }, locked: false, filters: {}, selectedWidgetId: original.id, theme: DEFAULT_WORKBENCH_THEME });
  const coordinator = browserCoordinator();
  const queue = createAppConfirmationQueue();
  const definition: WorkbenchWidgetDefinition = { ...redevenWorkbenchWidgets.find((item) => item.type === 'redeven.app')!,
    body: () => <AppSurfaceContainer target={target} resolveSurface={resolution} visible coordinator={coordinator} confirmationQueue={queue} onRetirementError={(error) => { throw error; }} /> };
  disposers.push(render(() => <div class="h-full w-full" data-app-continuity-canvas>
    <WorkbenchSurface state={state} setState={setState} widgetDefinitions={[definition]} launcherWidgetTypes={[]} enableKeyboard={false} />
  </div>, host));
  await vi.waitFor(() => expect(host.querySelector('[data-app-surface-iframe]')).not.toBeNull());
  await (commands as unknown as { dragWorkbenchPlugin(delta: { x: number; y: number }): Promise<void> }).dragWorkbenchPlugin({ x: 120, y: 80 });
  await settle();
  expect(state().widgets[0].x).not.toBe(original.x);
  expect(state().widgets[0].y).not.toBe(original.y);
  const placement = { ...state().widgets[0] };
  const viewport = { ...state().viewport };
  const widget = host.querySelector('[data-floe-workbench-widget-id="plugin-continuity"]');
  const first = host.querySelector('[data-app-surface-iframe]');
  setResolution({ target: null, generation: 0, status: 'pending' });
  await settle();
  expect(host.querySelector('[data-app-surface-iframe]')).toBe(first);
  expect(first?.closest('[inert]')).not.toBeNull();
  for (const status of ['disabled', 'permission', 'loading', 'unknown', 'surfaceMissing'] as const) {
    setResolution({ target: null, generation: 1, status });
    await settle();
    expect(state().widgets[0]).toEqual(placement);
    expect(state().viewport).toEqual(viewport);
    expect(host.querySelector('[data-floe-workbench-widget-id="plugin-continuity"]')).toBe(widget);
    expect(host.querySelector('[data-app-surface-iframe]')).toBeNull();
  }
  setResolution({ target: { ...target, expectedManagementRevision: target.expectedManagementRevision + 1 }, generation: 2, status: 'ready' });
  await vi.waitFor(() => expect(host.querySelector('[data-app-surface-iframe]')).not.toBeNull());
  expect(host.querySelector('[data-app-surface-iframe]')).not.toBe(first);
  expect(state().widgets[0]).toEqual(placement);
  expect(state().viewport).toEqual(viewport);
  await expectScreenshotHasPixelVariance();
});

it.each([false, true])('filters everyday categories in the application launcher (mobile: %s)', async mobile => {
  await page.viewport(mobile ? 320 : 1440, 800);
  const categories = ['games', 'lifestyle', 'health', 'education', 'finance', 'media'] as const;
  mountPanel(mobile, { loading: false, tiles: categories.map(category => ({
    kind: 'app', action: 'open_surface', item: {
      ...metricsItem, category, inventoryKey: `instance:${category}`, displayName: `Application ${category}`, presentation: undefined,
    },
  })) });
  await settle();
  for (const category of categories) {
    if (mobile) {
      await page.getByRole('button', { name: category[0]!.toUpperCase() + category.slice(1), exact: true }).click();
    } else {
      await userEvent.selectOptions(document.querySelector<HTMLSelectElement>('[data-app-launcher-category-filter]')!, category);
    }
    await expect.poll(() => document.querySelectorAll('[data-app-panel-tile]').length).toBe(1);
    expect(document.querySelector('[data-app-panel-tile]')!.textContent).toContain(`Application ${category}`);
    const grid = document.querySelector<HTMLElement>('[data-app-launcher-grid]')!;
    expectNoHorizontalOverflow(grid);
    expectInsideViewport(grid, { width: mobile ? 320 : 1440, height: 800 });
  }
});
