import { buildFilePreviewFlowerTurnLauncherIntent } from './utils/filePreviewAskFlower';
import { createBrowserEditorSetupSession } from './services/browserEditorSetupSession';
import { createHostApplicationOperationSession } from './services/hostApplicationOperationSession';
import { createContainerOperationSession } from './services/containerOperationSession';
import { createHostApplicationSetupSession } from './services/hostApplicationSetupSession';
import { createManagedServiceSession } from './services/managedServiceSession';
import { TerminalSettingsAttachmentsProvider } from './services/terminalSettingsTargets';
import type { DesktopAskFlowerSource } from '../../../../../desktop/src/shared/manualScreenshotIPC';
import { GlobalFlowerContextMenu } from '../../../../flower_ui/src/GlobalFlowerContextMenu';
import { hasVisibleFlowerText } from '../../../../flower_ui/src/authoredText';
import { createFlowerAskPage, type FlowerAskOwner } from '../../../../flower_ui/src/FlowerAskScope';
import type { ContextMenuRequest } from '@floegence/floe-webapp-core/ui';
import { createFlowerContextSources, FlowerContextSources, FlowerContextSource } from './flower/FlowerContextSource';
import type { ManualScreenshotSource } from '../../../../flower_ui/src/manualScreenshot';
import { buildAskFlowerContextAction } from './contextActions/askFlower';
import { FlowerHeaderAnchor, FlowerHeaderIsland, type IslandFilter, type IslandPage } from './flower/FlowerHeaderIsland';
import './workspace-header.css';
import { retainTitlebarPointerInput } from './services/titlebarPointerInput';
import { createIslandDeviceReadings } from './flower/islandDeviceReadings';
import { countIslandRows, flowerIslandTransitions, hasIslandCounts, islandRowCategory, projectIslandPreview, type FlowerIslandActions, type FlowerIslandRow } from '../../../../flower_ui/src/flowerIslandOverview';
import { installCenterEntryActivity } from './services/centerEntryActivity';
import { prepareCenterPluginOrigin } from './services/pluginWebOrigin';
import { flowerPageContextSnapshot } from './flower/flowerPageContext';
import { createFlowerModelReadResource, readFlowerModelDirectory } from '../../../../flower_ui/src/modelDirectory';
import { handleTessivenLink, type TessivenOpenRequest } from '../../../../tessiven_ui/src/navigation';
import { createActivityNavigation, activityTargetID, isBuiltinActivityPage, PENDING_ACTIVITY_APP_ID, type ActivityNavigation, type ActivityRestoreTarget } from './services/activityNavigation';
import { EnvironmentAccessGate, type AccessGatePhase, type AccessGateFeedback } from './EnvironmentAccessGate';
import { createEnvResourceCacheAccess, isResourceAuthorizationError } from './services/envResourceCache';
import { envDirectoryFavorites, fetchSessionJSON, isSessionEventAuthorizationError } from './services/sessionHTTP';
import { notifyEnvAppBootReady } from './services/envAppBootReady';
import { ActivityPageLoading } from './primitives/ActivityPageLoading';
import { EnvPageLoading } from './pages/EnvPageLoading';
import { createEnvReloadPresentation } from './services/envReloadPresentation';
import { PageAssetRecoveryNotice, PageLoadError } from './reconnect/PageAssetRecovery';
import { createEnvAppAssetRecovery } from './reconnect/createEnvAppAssetRecovery';
import { writeTextToClipboard } from './utils/clipboard';
import { ErrorBoundary, For, Show, Suspense, batch, createEffect, createMemo, createRenderEffect, createResource, createSignal, lazy, on, onCleanup, onMount, untrack, type Accessor, type JSX, type Resource, type Setter } from 'solid-js';
import { Portal } from 'solid-js/web';
import { LayoutGrid, PanelLeft } from 'lucide-solid';
import { createUIFirstSelection, deferAfterPaint, type FloeComponent, type UIFirstSelectionEvent, useCommand, useLayout, useNotification, useTheme } from '@floegence/floe-webapp-core';
import { ActivityAppsMain, FloeRegistryContributions, FloeRegistryRuntime } from '@floegence/floe-webapp-core/app';
import {
  Activity,
  Code,
  Copy,
  Files,
  Globe,
  Grid3x3,
  Highlighter,
  LayoutDashboard,
  MoreHorizontal,
  Refresh,
  Search,
  Settings,
  Terminal,
  X,
} from '@floegence/floe-webapp-core/icons';
import type { WorkbenchCanvasWidgetPlacement, WorkbenchDockAction, WorkbenchExternalDockDragController, WorkbenchHostDockItem } from '@floegence/floe-webapp-core/workbench';
import {
  ActivityBarCodespacesIcon,
  ActivityBarRediIcon,
  ActivityBarTessivenIcon,
  ActivityBarAutomationIcon,
  ActivityBarDocsIcon,
  ActivityBarProjectsIcon,
  ActivityBarPluginsIcon,
  ActivityBarContainersIcon,
  ActivityBarHostApplicationsIcon,
  ActivityBarFolderIcon,
  ActivityBarMonitorIcon,
  ActivityBarMoreIcon,
  ActivityBarPortsIcon,
  ActivityBarSettingsIcon,
  ActivityBarSwitchIcon,
  ActivityBarTerminalIcon,
} from './icons/ActivityBarDockIcons';
import { RediNavigationIcon } from './icons/RediSoftAuraIcon';
import { PluginsWorkbenchIcon, TessivenWorkbenchIcon } from './icons/WorkbenchSoftIcons';
import {
  AppViewport,
  BottomBarCompanion,
  DisplayModePageShell,
  KeepAliveStack,
  Shell,
  TopBarIconButton,
  type ActivityBarItem,
  type BarItemContextMenuRequest,
  type BottomBarCompanionDismissReason,
  type BottomBarCompanionPhase,
} from '@floegence/floe-webapp-core/layout';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import { createSettingsSession } from '../../../../settings_ui/src/settingsSession';
import { SettingsPanelContext, type SettingsPanelRegistration } from '../../../../settings_ui/src/SettingsPanelHost';
import { DialogPlacementProvider, RetainedPanel, capturePromptCardAnchor } from '@floegence/floe-webapp-core/ui';
import { useProtocol } from '@floegence/floe-webapp-protocol';
import { PluginPlatformRequestError, isPluginRecoveryCurrent, pluginMutationOutcome, type PluginRecoveryResult } from '@floegence/redevplugin-ui';

import {
  EnvContext,
  type EnvSettingsOrigin,
  type EnvSettingsSection,
  type EnvWorkbenchOverviewEntryRequest,
  type EnvWorkbenchFilePreviewActivationRequest,
  type EnvWorkbenchSurfaceActivationRequest,
  type OpenTerminalInDirectoryRequest,
} from './pages/EnvContext';
import type {
  FlowerCompanionPresenceProjection,
  FlowerSurfaceAdapter,
  FlowerThreadFocusRequest,
  FlowerThreadReference,
  FlowerTurnLauncherAnchor,
  FlowerTurnLauncherIntent,
  FlowerTurnLauncherSubmitInput,
  FlowerTurnLaunchInput,
} from '../../../../flower_ui/src';
import { stageFlowerTurnLauncherAttachments } from '../../../../flower_ui/src/stageFlowerTurnLauncherAttachments';
import { prepareFlowerNewConversationInput } from '../../../../flower_ui/src/conversationPreferences';
import { flowerTurnAdmissionFailureKind } from '../../../../flower_ui/src/flowerTurnAdmission';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { captureSessionRestartState, desktopSessionRestartBridge, restoreSessionRestartState, type RestartWorkspace } from './services/sessionRestart';
import type { ContextActionExecutionContext } from './contextActions/protocol';
import type { FlowerWorkingDirectoryNavigation } from './flower/workingDirectoryNavigation';
import { classifyFilePreviewError, getFilePreviewErrorMeta } from './widgets/filePreviewErrorUtils';
import type { createFlowerLinkedContextNavigation } from './flower/linkedContextNavigation';
import { createAIReadinessController } from './flower/aiReadiness';
import { buildAppPanelModel, projectAppAvailability } from './apps/appInventoryProjection';
import { presentApp } from './apps/appPresentation';
import { createAppInventoryRefresh } from './apps/appInventoryRefresh';
import { appInstalledSettingsResource } from './apps/appSettingsTarget';
import { NavigationMorePanel, type NavigationMoreEntry } from './NavigationMorePanel';
import { PinIcon } from './icons/PinIcon';
import { ACTIVITY_BUILTINS, orderBarItems, setBarOrder, setBarPinned, type NavigationPlacement, type NavigationPlacements, type ActivityBuiltin } from './services/navigationPlacement';
import { WorkbenchNavigation } from './workbench/WorkbenchNavigation';
import { FloatingContextMenu } from './widgets/FloatingContextMenu';
import { createAppPageNavigation } from './apps/appPageNavigation';
import {
  hasAppPlacementPin,
  loadMissingActivityPins,
  appDockPinsStorageKey,
  saveMissingActivityPins,
  type AppPinPlacement,
  type AppPlacementPins,
} from './apps/appDockPins';
import { connectAppMarketEventStream, createAppLifecycleAPI, type AppMarketCatalogResult } from './apps/appApi';
import { clearAppIconCache } from './apps/appIconLoader';
import {
  createAppInstallCoordinator,
  type AppInstallCoordinator,
} from './apps/appInstallCoordinator';
import {
  AppConfirmationDialog,
  createAppConfirmationQueue,
} from './apps/AppConfirmationQueue';
import {
  createAppSurfacePlacementCoordinator,
  createRedevenAppPlatform,
} from './apps/appPlatform';
import type {
  ExternalAppCommitResult,
  ExternalAppInspection,
  AppInventoryProjection,
  AppRuntimeRecoveryPresentation,
  AppPanelModel,
  AppLifecycleCommand,
  AppSurfaceLaunchTarget,
} from './apps/appTypes';
import { AppIcon } from './apps/AppPresentationPrimitives';
import { AppPinContextMenu } from './apps/AppPinContextMenu';
import { appDraftForThread, listAppDrafts, type AppDraft } from './apps/appCreationApi';
import { LocalApiError } from './services/localApi';
import type { AppSurfaceResolution } from './apps/AppSurfaceContainer';
import type { WorkbenchPluginSurfaceController } from './workbench/WorkbenchPluginSurfaceContext';
import {
  MAX_ACTIVITY_PLUGIN_WINDOWS,
  bringActivityAppWindowToFront,
} from './apps/activityAppWindowStack';
import { hasRWXPermissions } from './pages/aiPermissions';
import { useRedevenRpc } from './protocol/redeven_v1';
import { RuntimeUpdateContext } from './maintenance/RuntimeUpdateContext';
import { createAgentMaintenanceController } from './maintenance/createAgentMaintenanceController';
import { createRuntimeUpdatePromptCoordinator } from './maintenance/createRuntimeUpdatePromptCoordinator';
import { createAgentVersionModel } from './maintenance/createAgentVersionModel';
import { DownloadContext } from './downloads/DownloadContext';
import { DownloadTaskButton } from './downloads/DownloadTaskButton';
import { createDownloadManager } from './downloads/createDownloadManager';
import { createRuntimeDownloadSource } from './downloads/runtimeDownloadSource';
import { resolveDownloadPlatformSink } from './downloads/downloadPlatformResolver';
import {
  classifyReconnectFailure,
  createRuntimeReconnectController,
} from './reconnect/createRuntimeReconnectController';
import { ConnectionRecoveryView } from './reconnect/ConnectionRecoveryView';
import { createDebugConsoleController } from './debugConsole/createDebugConsoleController';
import { TopBarBrandButton } from './TopBarBrandButton';
import { handleMobileToolsEscape, type MobileToolsPage } from './mobileToolsNavigation';
import { Tooltip } from './primitives/Tooltip';
import { createFileBrowserSurfaceController } from './widgets/createFileBrowserSurfaceController';
import type { RuntimeWorkbenchGitDiffTarget } from './workbench/runtimeWorkbenchLayout';
import { createFilePreviewWorkspace } from './widgets/createFilePreviewWorkspace';
import { FileBrowserSurfaceContext } from './widgets/FileBrowserSurfaceContext';
import { FilePreviewContext, type FilePreviewOpenOptions } from './widgets/FilePreviewContext';
import { openFileBrowserSurface } from './widgets/openFileBrowserSurface';
import { basenameFromAbsolutePath, dirnameAbsolute, normalizeAbsolutePath } from './utils/askFlowerPath';
import { readFileBytesOnce } from './utils/fileStreamReader';
import { openPreviewWebURL } from './services/openPreviewWebURL';
import { openHtmlPreviewLink } from '../../../../flower_ui/src/chat/markdown/flowerMarkdownMedia';
import { createClientId } from './utils/clientId';
import { ENV_APP_FLOATING_LAYER } from './utils/envAppLayers';
import { reloadCurrentPage } from './utils/windowNavigation';
import { createUIPresentationEventRecorder } from './services/uiPresentationTransactions';
import {
  createEnvAppConnectionRuntime,
  type EnvAppLocalConnection,
} from './services/connectionRuntime';
import { TerminalSessionCatalogProvider } from './services/terminalSessionCatalog';
import { buildDesktopShellCommandPaletteEntries } from './services/desktopShellCommandPalette';
import {
  desktopShellBridgeAvailable,
  desktopShellServiceCanvasWindowOpenAvailable,
  getRuntimeMaintenanceContextFromDesktopShell,
  notifyRuntimeMaintenanceStartedInDesktopShell,
  openConnectionCenter,
  openDashboardInDesktopShell,
  openServiceCanvasWindowInDesktopShell,
  performRuntimeMaintenanceActionInDesktopShell,
  runtimeMaintenanceMethodUsesDesktop,
  type RuntimeMaintenanceContext,
} from './services/desktopShellBridge';
import {
  getEnvAppAccessStatus,
  unlockEnvAppAccess,
  type EnvAppAccessStatus,
} from './services/localApi';
import {
  AccessUnlockError,
  isAccessUnlockInputError,
  formatAccessUnlockRetryAfter,
  getAccessUnlockRetryAfterMs,
  isKnownAccessUnlockErrorCode,
} from './services/accessUnlockError';
import { clearLocalAccessResumeToken, writeLocalAccessResumeToken } from './services/localAccessAuth';
import {
  activatePluginSessionCredential,
  clearPluginSessionCredential,
  readPluginSessionCredential,
  type PluginSessionCredentialBinding,
} from './services/pluginSessionCredential';
import { createPluginSessionReadinessCoordinator } from './services/pluginSessionReadinessCoordinator';
import { isHostApplicationSettingsRequest } from './services/hostApplicationSettingsTarget';
import { getSandboxWindowInfo } from './services/sandboxWindowRegistry';
import { consumeAccessResumeTokenFromWindow } from './accessResume';
import { CODE_SPACE_ID_ENV_UI, FLOE_APP_AGENT, FLOE_APP_CODE, FLOE_APP_PORT_FORWARD, type LauncherFloeApp } from './services/floeproxyContract';
import {
  createEnvProxyArtifactSource,
  createLocalDirectArtifactSource,
  type EnvironmentDetailRequest,
  getEnvPublicIDFromSession,
  getLocalAccessStatus,
  getLocalRuntime,
  refreshLocalRuntime,
  waitForLocalPluginSessionReady,
  getEnvironment,
  mintEnvEntryTicketForApp,
  unlockLocalAccess,
  type EnvironmentDetail,
  type LocalAccessStatus,
  type LocalRuntimeInfo,
} from './services/controlplaneApi';
import { bindPersonalUI, changePersonalUI, personalValue, personalUIAvailable, personalWriteOwner, selectClientPreset, selectClientSource } from './services/personalUI';
import {
  notifyDesktopSessionAppReady,
  readDesktopSessionContextSnapshot,
  readDesktopTransportRecoverySnapshot,
  waitForDesktopTransportReady,
  requestDesktopTransportRecoveryNow,
  stopDesktopTransportRecovery,
  subscribeDesktopTransportRecovery,
} from './services/desktopSessionContext';
import { controlPlaneOriginFromSandboxLocation } from './services/sandboxOrigins';
import { readUIStorageItem, writeUIStorageItem } from './services/uiStorage';
import { requestWorkbenchRenderTransaction } from './workbench/workbenchRenderBoundary';
import {
	resolveLocalTransportSecurityPolicy,
} from './security/localTransportSecurity';
import {
  ENV_DEFAULT_SURFACE_ID,
  ENV_TESSIVEN_ACTIVITY_ID,
  ENV_TESSIVEN_STANDALONE_WINDOW,
  isEnvSurfaceId,
  normalizePersistedEnvViewMode,
  type EnvOpenSurfaceOptions,
  type EnvSurfaceId,
  type EnvViewMode,
  type EnvWorkbenchHandoffAnchor,
} from './envViewMode';
import { LanguagePreferenceMenu, useI18n } from './i18n';
import {
  presentActivityFlowerCompletion,
  presentActivityFlowerSummary,
  type ActivityFlowerSummaryCopy,
} from './activityFlowerSummary';
import {
  ActivityFlowerCompletionNoticeController,
  activityFlowerCompletionUpdatesAllowed,
  type ActivityFlowerCompletionNotice,
} from './activityFlowerCompletionNotice';

type EnvActivitySelectionMetadata = Readonly<{
  source: 'activity-bar' | 'mobile-tab-bar';
  opts?: Readonly<{ openSidebar?: boolean }>;
  mobileSidebarOpen?: boolean;
}>;

type ActivityFlowerPresentation = 'collapsed' | 'expanded';

const FLOWER_RELATED_SURFACE_SELECTOR = [
  '.flower-thread-switcher-popover',
  '.flower-turn-launcher-window',
  '.flower-turn-launcher-related-surface',
  '.flower-chat-context-preview-window',
  '.flower-subagent-detail-window',
  '.flower-working-dir-picker',
  '.flower-provider-dialog',
  '.flower-settings-dialog',
  // IMPORTANT: The global Settings host replaces Redi's old local form. Its
  // controls and backdrop must not dismiss the retained companion underneath.
  '.redeven-unified-settings-dialog',
  '.flower-model-selection-dialog',
  '[data-flower-floating-layer]',
].join(', ');

const EMPTY_FLOWER_COMPANION_PRESENCE: FlowerCompanionPresenceProjection = {
  priority_status: 'idle',
  priority_count: 0,
  attention_count: 0,
  unread_failed_count: 0,
  running_count: 0,
  queued_count: 0,
  unread_canceled_count: 0,
  unread_completed_count: 0,
};

const DESKTOP_VIEW_MODE_STORAGE_KEY = 'redeven_envapp_desktop_view_mode';
const ACCESS_RESUME_TIMEOUT_MS = 15_000;
const WORKBENCH_HANDOFF_ANCHOR_MAX_AGE_MS = 1_500;

const PLUGIN_ACTIVITY_COMPONENT_PREFIX = 'redeven.app.activity:';

function pluginActivityComponentID(inventoryKey: string): string {
  return `${PLUGIN_ACTIVITY_COMPONENT_PREFIX}${encodeURIComponent(inventoryKey)}`;
}
const MobileShellTools = lazy(() => import('./MobileShellTools').then(module => ({ default: module.MobileShellTools })));
// IMPORTANT: Plugin management loads only after its independent drawer is first
// opened. Keep Suspense inside the retained drawer so loading cannot suspend
// the work surface or replace the modal placement owner.
const AppPanel = lazy(() => import('./apps/AppPanel').then(module => ({ default: module.AppPanel })));
// A cold feature import installs styles across the retained workspace. Give
// the browser a paint before mounting the new tree in the same Suspense slot.
// Solid caches the resolved module, so returning to a page never waits here.
function afterFeatureStyles<T>(module: T): Promise<T> {
  return new Promise(resolve => deferAfterPaint(() => resolve(module)));
}
const AppCenterView = lazy(() => import('./apps/AppCenterView').then(afterFeatureStyles).then(module => ({ default: module.AppCenterView })));
const AppCreationPage = lazy(() => import('./apps/AppCreationPage').then(module => ({ default: module.AppCreationPage })));
const ActivityAppSurfacePage = lazy(() => import('./apps/ActivityAppSurfacePage').then(module => ({ default: module.ActivityAppSurfacePage })));
const AppWorkspaceNavigation = lazy(() => import('./apps/AppWorkspaceNavigation').then(module => ({ default: module.AppWorkspaceNavigation })));
const AppPageViewport = lazy(() => import('./apps/AppPageViewport').then(module => ({ default: module.AppPageViewport })));
const AppDraftLibrary = lazy(() => import('./apps/AppDraftLibrary').then(module => ({ default: module.AppDraftLibrary })));
const EnvAutomationPage = lazy(() => import('./pages/EnvAutomationPage').then(afterFeatureStyles));
const EnvDocsPage = lazy(() => import('./docs/DocsPage').then(afterFeatureStyles));
const EnvProjectsPage = lazy(() => import('./pages/EnvProjectsPage').then(afterFeatureStyles));
const EnvTessivenPage = lazy(() => import('./pages/EnvTessivenPage').then(afterFeatureStyles));
const EnvTerminalPage = lazy(() => import('./pages/EnvTerminalPage').then((module) => ({ default: module.EnvTerminalPage })));
const EnvMonitorPage = lazy(() => import('./pages/EnvMonitorPage').then((module) => ({ default: module.EnvMonitorPage })));
const EnvFileBrowserPage = lazy(() => import('./pages/EnvFileBrowserPage').then((module) => ({ default: module.EnvFileBrowserPage })));
const EnvCodespacesPage = lazy(() => import('./pages/EnvCodespacesPage').then((module) => ({ default: module.EnvCodespacesPage })));
const EnvHostApplicationsPage = lazy(() => import('./pages/EnvHostApplicationsPage').then((module) => ({ default: module.EnvHostApplicationsPage })));
const EnvPortForwardsPage = lazy(() => import('./pages/EnvPortForwardsPage').then(afterFeatureStyles).then((module) => ({ default: module.EnvPortForwardsPage })));
const EnvContainersPage = lazy(() => import('./pages/EnvContainersPage').then(afterFeatureStyles).then((module) => ({ default: module.EnvContainersPage })));
const EnvAIPage = lazy(() => import('./pages/EnvAIPage').then((module) => ({ default: module.EnvAIPage })));
const EnvSettingsDialog = lazy(() => import('./pages/settings/EnvSettingsDialog').then((module) => ({ default: module.EnvSettingsDialog })));
const ActivityAppSurfaceWindow = lazy(() => import('./apps/ActivityAppSurfaceWindow').then((module) => ({ default: module.ActivityAppSurfaceWindow })));
const DebugConsoleWindow = lazy(() => import('./debugConsole/DebugConsoleWindow').then((module) => ({ default: module.DebugConsoleWindow })));

const AuditLogDialog = lazy(() => import('./widgets/AuditLogDialog').then((module) => ({ default: module.AuditLogDialog })));
const FlowerTurnLauncherWindow = lazy(() => import('./widgets/FlowerTurnLauncherWindow').then((module) => ({ default: module.FlowerTurnLauncherWindow })));
const GitDiffDialog = lazy(() => import('./widgets/GitDiffDialog').then((module) => ({ default: module.GitDiffDialog })));
const FilePreviewStandalone = lazy(() => import('./widgets/FilePreviewStandalone').then(module => ({ default: module.FilePreviewStandalone })));
const FilePreviewHost = lazy(() => import('./widgets/FilePreviewHost').then((module) => ({ default: module.FilePreviewHost })));
const FileBrowserSurfaceHost = lazy(() => import('./widgets/FileBrowserSurfaceHost').then((module) => ({ default: module.FileBrowserSurfaceHost })));
const EnvWorkbenchPage = lazy(() => import('./workbench/EnvWorkbenchPage').then((module) => ({ default: module.EnvWorkbenchPage })));

type EnvActivitySurfaceId = EnvSurfaceId | typeof ENV_TESSIVEN_ACTIVITY_ID | 'automation' | 'projects' | 'docs';

type PluginWindowOwner = Readonly<{ kind: 'center' } | { kind: 'creation'; id: string }>;

type ActivityPluginWindow = Readonly<{
  owner?: PluginWindowOwner;
  returnFocus: HTMLElement | null;
  instanceID: string;
  targetKey: string;
  target: Accessor<AppSurfaceLaunchTarget>;
  setTarget: Setter<AppSurfaceLaunchTarget>;
}>;

type PluginPanelState = Readonly<{
  open: boolean;
  hover?: boolean;
  placement: 'activity' | 'workbench';
  trigger: HTMLButtonElement | null;
}>;

type ActivityPluginPageRuntime = Readonly<{
  component: FloeComponent['component'];
  target: Accessor<AppSurfaceLaunchTarget | null>;
  setTarget: Setter<AppSurfaceLaunchTarget | null>;
  close: Accessor<(() => Promise<boolean>) | null>;
  setClose: Setter<(() => Promise<boolean>) | null>;
}>;

class AccessResumeTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccessResumeTimeoutError';
  }
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return String(error.message || '').trim();
  }
  return String(error ?? '').trim();
}

function localizedAccessUnlockErrorMessage(error: unknown, i18n: ReturnType<typeof useI18n>): string {
  if (error instanceof AccessUnlockError) {
    const code = String(error.code ?? '').trim().toUpperCase();
    if (isKnownAccessUnlockErrorCode(code)) {
      switch (code) {
        case 'ACCESS_FACTOR_INVALID':
          return i18n.t('accessGate.invalidFactorError');
        case 'ACCESS_CHALLENGE_EXPIRED':
          return i18n.t('accessGate.challengeExpiredError');
        case 'ACCESS_RECOVERY_PENDING':
          return i18n.t('accessGate.recoveryPendingError');
        case 'ACCESS_AUTHENTICATION_UNAVAILABLE':
          return i18n.t('accessGate.unavailableError');
        case 'ACCESS_PASSWORD_INVALID':
          return i18n.t('accessGate.errors.invalidPassword');
        case 'ACCESS_PASSWORD_RETRY_LATER':
          return i18n.t('accessGate.errors.retryLater');
        case 'ACCESS_PASSWORD_REQUIRED':
          return i18n.t('accessGate.enterPasswordToContinueError');
        default:
          break;
      }
    }
  }
  return getErrorMessage(error);
}

function trimString(value: unknown): string {
  return String(value ?? '').trim();
}

function envAppNowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

const envAppModuleStartedAtMs = envAppNowMs();

function normalizeWorkbenchHandoffAnchor(value: unknown): EnvWorkbenchHandoffAnchor | null {
  const candidate = value as { clientX?: unknown; clientY?: unknown } | null;
  const clientX = Number(candidate?.clientX);
  const clientY = Number(candidate?.clientY);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return null;
  }
  return { clientX, clientY };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new AccessResumeTimeoutError(message));
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function isAccessResumeAuthFailure(error: unknown): boolean {
  const candidate = error as { code?: unknown; status?: unknown } | null;
  const statusCode = Number(candidate?.status ?? 0);
  const errorCode = Number(candidate?.code ?? 0);
  return statusCode === 401 || errorCode === 401;
}

function readPersistedDesktopViewMode(): EnvViewMode | null {
  const explicit = String(readUIStorageItem(DESKTOP_VIEW_MODE_STORAGE_KEY) ?? '').trim();
  const normalized = normalizePersistedEnvViewMode(explicit);
  if (explicit === 'deck' && normalized === 'workbench') {
    writeUIStorageItem(DESKTOP_VIEW_MODE_STORAGE_KEY, normalized);
  }
  return normalized;
}

function persistDesktopViewMode(mode: EnvViewMode): void {
  writeUIStorageItem(DESKTOP_VIEW_MODE_STORAGE_KEY, mode);
}

const ENV_DISPLAY_MODE_SWITCHER_OPTIONS = [
  { id: 'activity', icon: PanelLeft },
  { id: 'workbench', icon: LayoutGrid },
] as const satisfies ReadonlyArray<{
  id: EnvViewMode;
  icon: typeof PanelLeft;
}>;

function EnvDisplayModeSwitcher(props: {
  mode: EnvViewMode;
  onChange: (mode: EnvViewMode) => void;
}) {
  const i18n = useI18n();
  return (
    <div
      class="flower-turn-launcher-related-surface workspace-header-modes"
      data-floe-surface="inset"
      data-floe-surface-part="rail"
      role="tablist"
      aria-label={i18n.t('uiCopy.shell.displayMode')}
    >
      {ENV_DISPLAY_MODE_SWITCHER_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = () => props.mode === option.id;
        const label = () => option.id === 'activity' ? i18n.t('uiCopy.shell.activityMode') : i18n.t('uiCopy.shell.workbenchMode');
        return (
          <button
            type="button"
            role="tab"
            aria-selected={active()}
            aria-label={label()}
            title={label()}
            data-floe-surface="flat"
            data-floe-surface-part="tab"
            data-floe-interactive="item"
            onClick={() => props.onChange(option.id)}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{label()}</span>
          </button>
        );
      })}
    </div>
  );
}

export function EnvAppShell(props: { navigation?: ActivityNavigation; standaloneTessiven?: boolean; standaloneFilePreview?: boolean } = {}) {
  const desktopBootstrapReadyMs = Math.max(0, envAppNowMs() - envAppModuleStartedAtMs);
  const layout = useLayout();
  const navigation = props.navigation ?? createActivityNavigation();
  const initialTessivenSurface = new URLSearchParams(window.location.search).get('surface') === ENV_TESSIVEN_ACTIVITY_ID;
  const standaloneTessiven = props.standaloneTessiven === true;
  const standaloneFilePreview = props.standaloneFilePreview === true;
  const standalone = standaloneTessiven || standaloneFilePreview;
  const pluginNavigation = createAppPageNavigation(navigation.key);
  const pluginStartup = pluginNavigation.read();
  const explicitPluginDraft = new URL(window.location.href).searchParams.get('app_draft');
  const restorePluginPage = !standalone && !initialTessivenSurface && pluginStartup.active && !explicitPluginDraft;
  const initialPluginDraft = explicitPluginDraft || (restorePluginPage && pluginStartup.destination.kind === 'creation' ? pluginStartup.destination.draftID : null);
  const initialSurface = initialTessivenSurface ? ENV_TESSIVEN_ACTIVITY_ID : activityTargetID(navigation.initial);
  const initialRegularSurface = isEnvSurfaceId(initialSurface) ? initialSurface : ENV_DEFAULT_SURFACE_ID;
  const [workspaceActivityTab, setWorkspaceActivityTab] = createSignal(initialSurface);
  const [pendingPluginRestore, setPendingPluginRestore] = createSignal<Exclude<ActivityRestoreTarget, { kind: 'builtin' }> | undefined>(
    navigation.initial.kind === 'builtin' ? undefined : navigation.initial,
  );
  let transientActivityFallback = '';
  const theme = useTheme();
  const i18n = useI18n();
  const desktopSessionContext = readDesktopSessionContextSnapshot();
  const localTransportSecurity = resolveLocalTransportSecurityPolicy(
    window.location.protocol,
    window.location.hostname,
    desktopSessionContext?.document_transport,
  );
  const [desktopTransportRecovery, setDesktopTransportRecovery] = createSignal(
    readDesktopTransportRecoverySnapshot(),
  );
  onMount(() => {
    const unsubscribe = subscribeDesktopTransportRecovery(setDesktopTransportRecovery);
    onCleanup(unsubscribe);
  });
  const setThemeSourceWithRenderBoundary = async (source: 'system' | 'light' | 'dark') => {
    requestWorkbenchRenderTransaction('theme');
    await selectClientSource(source);
    return true;
  };
  const setShellThemeWithRenderBoundary = async (mode: 'light' | 'dark', presetName: string) => {
    requestWorkbenchRenderTransaction('theme');
    await selectClientPreset(mode,presetName);
    return true;
  };
  const protocol = useProtocol();
  createEffect(() => {
    if (protocol.status() === 'connected' && protocol.session?.()) {
      void envDirectoryFavorites(() => i18n.t('flowerSurface.filesystemPicker.favoritesLoadFailed'))?.onRefresh?.();
    }
  });
  let remoteProxyServiceWorkerControlled = false;
  const rpc = useRedevenRpc();
  const cmd = useCommand();
  const notify = useNotification();
  const flowerDraftCoordinator = createFlowerComposerDraftCoordinator();
  onCleanup(() => flowerDraftCoordinator.dispose());
  const restartBridge = desktopSessionRestartBridge();
  const [restartPreparing, setRestartPreparing] = createSignal(false);
  const [restartRestorePending, setRestartRestorePending] = createSignal(Boolean(restartBridge));
  const [restartRestoreFailed, setRestartRestoreFailed] = createSignal(false);
  let restartWorkspace: RestartWorkspace | null = null;
  const restartRestore = restartBridge ? restartBridge.read().then(async restored => {
    if (restored) {
      restartWorkspace = await restoreSessionRestartState(flowerDraftCoordinator, restored.state);
      if (restartWorkspace.appDraftID) {
        const url = new URL(window.location.href);
        url.searchParams.set('app_draft', restartWorkspace.appDraftID);
        window.history.replaceState(window.history.state, '', url);
        setPluginCreationURL(url.href);
        setPluginCreationProjectID(restartWorkspace.appDraftID);
        setPluginCreationOpen(true);
        setPluginCenterOpen(false);
        pluginNavigation.visit({ kind: 'creation', draftID: restartWorkspace.appDraftID });
      }
      if (!await restartBridge.restored(restored.ticket)) throw new Error('The restart state belongs to an expired Env App session.');
    }
    setRestartRestorePending(false);
  }).catch(() => { setRestartRestoreFailed(true); }) : Promise.resolve();
  onMount(() => {
    if (!restartBridge) return;
    onCleanup(restartBridge.register(async () => {
      setRestartPreparing(true);
      try {
        const savedPluginDraftID = await pluginCreationSaveForRestart?.();
        return await captureSessionRestartState(flowerDraftCoordinator, {
          viewMode: viewMode(), activityID: workspaceActivityTab(),
          ...(pluginCreationOpen() ? { appDraftID: savedPluginDraftID ?? pluginCreationProjectID() } : {}),
        });
      } catch (error) {
        flowerDraftCoordinator.resumeAfterCanceledRestart();
        setRestartPreparing(false);
        throw error;
      }
    }, () => {
      flowerDraftCoordinator.resumeAfterCanceledRestart();
      setRestartPreparing(false);
    }));
  });
  const pluginConfirmationQueue = createAppConfirmationQueue();
  const [pluginSessionRetired, setPluginSessionRetired] = createSignal(false);
  // Direct plugin APIs are usable only after the exact channel handshake
  // activates the credential staged for that channel.
  const [pluginSessionReady, setPluginSessionReady] = createSignal(false);
  const [stagedPluginSession, setStagedPluginSession] = createSignal<Readonly<{
    binding: PluginSessionCredentialBinding;
    previousClient: unknown;
  }>>();
  const [pluginRuntimeRecoveryComplete, setPluginRuntimeRecoveryComplete] = createSignal(false);
  const [pluginRecoveryFailure, setPluginRecoveryFailure] = createSignal<AppRuntimeRecoveryPresentation>();
  type PluginRecoveryObservation = Readonly<{
    result: PluginRecoveryResult;
    presentation: AppRuntimeRecoveryPresentation;
  }>;
  const [pluginRuntimeRecoveryObservations, setPluginRuntimeRecoveryObservations] = createSignal<Record<string, PluginRecoveryObservation>>({});
  const [pluginSurfacePhases, setPluginSurfacePhases] = createSignal<Record<string, 'pending' | 'refreshing' | 'unknown'>>({});
  const [pluginSurfaceGenerations, setPluginSurfaceGenerations] = createSignal<Record<string, number>>({});
  const pluginSurfaceReconciliations = new Map<string, () => Promise<void>>();
  const setPluginSurfacePhase = (id: string, phase?: 'pending' | 'refreshing' | 'unknown') => setPluginSurfacePhases((previous) => {
    const next = { ...previous };
    if (phase) next[id] = phase;
    else delete next[id];
    return next;
  });
  const renewPluginSurfaces = (id: string) => setPluginSurfaceGenerations((previous) => ({ ...previous, [id]: (previous[id] ?? 0) + 1 }));
  const reportPluginSurfaceRetirementError = (error: unknown) => {
    notify.error(i18n.t('uiCopy.app.needsAttention'), getErrorMessage(error));
  };
  let pendingPluginUnknownOutcomeCleanup: Promise<unknown | undefined> | undefined;
  const pluginPlatform = createRedevenAppPlatform({
    onMutationOutcomeUnknown: (appInstanceID) => {
      pluginConfirmationQueue.cancelAll();
      pendingPluginUnknownOutcomeCleanup = (async () => {
        try {
          if (appInstanceID) {
            await pluginSurfaceCoordinator.invalidatePlugin(appInstanceID);
            setPluginSurfacePhase(appInstanceID, 'unknown');
            renewPluginSurfaces(appInstanceID);
          } else {
            await pluginSurfaceCoordinator.invalidateAll();
            setPluginSessionRetired(true);
          }
        } catch (error) {
          reportPluginSurfaceRetirementError(error);
          return error;
        }
      })();
    },
  });
  const pluginSurfaceCoordinator = createAppSurfacePlacementCoordinator(pluginPlatform.client, async (request) => {
    if (localRuntime()?.web_entry === 'center-v1') await prepareCenterPluginOrigin(request);
  });
  const pluginLifecycle = createAppLifecycleAPI(pluginPlatform.client);
  let pluginInstallCoordinator: AppInstallCoordinator | undefined;
  const performEndPluginSession = async (): Promise<boolean> => {
    pluginConfirmationQueue.cancelAll();
    const localCleanup = await Promise.allSettled([
      pluginSurfaceCoordinator.dispose(),
      workbenchPluginSurfaceController?.releaseAll() ?? Promise.resolve(),
    ]);
    try {
      await pluginPlatform.close();
    } catch (error) {
      reportPluginSurfaceRetirementError(error);
      if (pluginMutationOutcome(error) === 'not_committed') {
        for (const result of localCleanup) {
          if (result.status === 'rejected') reportPluginSurfaceRetirementError(result.reason);
        }
        return false;
      }
    }
    setPluginSessionRetired(true);
    setStagedPluginSession(undefined);
    setPluginSessionReady(false);
    setPluginRuntimeRecoveryComplete(false);
    clearPluginSessionCredential();
    clearAppIconCache();
    setActivityPluginWindows([]);
    return true;
  };
  const endPluginSession = (): Promise<boolean> => serializePluginPlacementOperation(performEndPluginSession);
  const consumePluginUnknownOutcomeCleanup = async (): Promise<void> => {
    const pending = pendingPluginUnknownOutcomeCleanup;
    if (!pending) return;
    const cleanupError = await pending;
    if (pendingPluginUnknownOutcomeCleanup === pending) pendingPluginUnknownOutcomeCleanup = undefined;
    if (cleanupError !== undefined) throw cleanupError;
  };
  let pluginInventoryAbort: AbortController | undefined;
  let pluginMarketRefreshPromise: Promise<void> | undefined;
  let pluginMarketInventoryOwner: object | undefined;
  let pluginMarketInventoryGeneration = -1;
  let pluginMarketInventorySyncLane: Promise<void> = Promise.resolve();
  const disposePluginPlatform = async () => {
    let coordinatorError: unknown;
    try {
      await pluginSurfaceCoordinator.dispose();
    } catch (error) {
      coordinatorError = error;
    }
    try {
      await pluginPlatform.close();
    } catch (scopeError) {
      if (coordinatorError !== undefined) {
        throw new AggregateError([coordinatorError, scopeError], 'Plugin placement and scope teardown failed');
      }
      throw scopeError;
    }
    if (coordinatorError !== undefined) throw coordinatorError;
  };
  onCleanup(() => {
    setStagedPluginSession(undefined);
    setPluginSessionReady(false);
    clearPluginSessionCredential();
    pluginInventoryAbort?.abort('Env App shell disposed');
    pluginInstallCoordinator?.dispose();
    clearAppIconCache();
    pluginConfirmationQueue.cancelAll();
    void disposePluginPlatform().catch(reportPluginSurfaceRetirementError);
  });
  const downloadManager = createDownloadManager({
    source: createRuntimeDownloadSource(() => protocol.session?.()),
    sink: resolveDownloadPlatformSink(),
  });
  const filePreviewWorkspace = createFilePreviewWorkspace({
    client: () => protocol.session?.(),
    rpc: () => rpc,
    canWrite: () => !standaloneFilePreview && Boolean(env()?.permissions?.can_write),
    onSaved: (path) => {
      notify.success(i18n.t('filePreview.savedTitle'), i18n.t('filePreview.savedMessage', { path }));
    },
    onSaveError: (path, message) => {
      notify.error(i18n.t('filePreview.saveFailedTitle'), i18n.t('filePreview.saveFailedMessage', { path, message }));
    },
  });
  const [filePreviewHostRequested, setFilePreviewHostRequested] = createSignal(false);
  const fileBrowserSurfaceController = createFileBrowserSurfaceController();
  const [fileBrowserSurfaceHostRequested, setFileBrowserSurfaceHostRequested] = createSignal(false);

  type ProtocolConnectConfig = Parameters<typeof protocol.connect>[0];
  const topBarTooltip = (label: string): string | false => (layout.isMobile() ? false : label);
  const headerLogoSrc = createMemo(() =>
    `${import.meta.env.BASE_URL}${theme.resolvedTheme() === 'dark' ? 'logo-dark.svg' : 'logo.svg'}`,
  );
  const [localRuntime, setLocalRuntime] = createSignal<LocalRuntimeInfo | null>(null);
  const [runtimeIdentified, setRuntimeIdentified] = createSignal(false);
  const isLocalMode = createMemo(() => localRuntime() !== null);
  createEffect(() => {
    if (localRuntime()?.web_entry !== 'center-v1') return;
    onCleanup(installCenterEntryActivity(() => {
      protocol.disconnect();
      setManualError(i18n.t('remoteDesktop.sessionExpired'));
    }, () => notify.info(i18n.t('centerEntry.expiringTitle'), i18n.t('centerEntry.expiringMessage'))));
  });
  const [tessivenOpenRequest, setTessivenOpenRequest] = createSignal<TessivenOpenRequest | null>(null);
  const tessivenVisible = () => viewMode() === 'activity' && workspaceActivityTab() === ENV_TESSIVEN_ACTIVITY_ID && isLocalMode();
  const initialAccessResumeToken = typeof window !== 'undefined' ? consumeAccessResumeTokenFromWindow(window) : '';
  if (initialAccessResumeToken) {
    writeLocalAccessResumeToken(initialAccessResumeToken);
  }

  const [localAccessStatus, setLocalAccessStatus] = createSignal<LocalAccessStatus | null>(null);
  const [localAccessChecked, setLocalAccessChecked] = createSignal(false);
  const [localAccessPassword, setLocalAccessPassword] = createSignal('');
  const [localAccessFeedback, setLocalAccessFeedback] = createSignal<AccessGateFeedback | null>(null);
  const [localAccessUnlocking, setLocalAccessUnlocking] = createSignal(false);
  const [localAccessChannelReady, setLocalAccessChannelReady] = createSignal(false);
  const [localAccessResumeToken, setLocalAccessResumeToken] = createSignal(initialAccessResumeToken);
  const [localAccessRetryUntilMs, setLocalAccessRetryUntilMs] = createSignal(0);

  const [remoteAccessStatus, setRemoteAccessStatus] = createSignal<EnvAppAccessStatus | null>(null);
  const [remoteAccessChecked, setRemoteAccessChecked] = createSignal(false);
  const [remoteAccessPassword, setRemoteAccessPassword] = createSignal('');
  const [remoteAccessFeedback, setRemoteAccessFeedback] = createSignal<AccessGateFeedback | null>(null);
  const [remoteAccessUnlocking, setRemoteAccessUnlocking] = createSignal(false);
  const [remoteAccessChannelReady, setRemoteAccessChannelReady] = createSignal(false);
  const [remoteAccessResumeToken, setRemoteAccessResumeToken] = createSignal(initialAccessResumeToken);
  const [remoteAccessRetryUntilMs, setRemoteAccessRetryUntilMs] = createSignal(0);
  const [accessRetryNowMs, setAccessRetryNowMs] = createSignal(Date.now());

  let accessPasswordInput: HTMLInputElement | undefined;
  const [accessChallenge, setAccessChallenge] = createSignal('');
  const [accessRecoveryCode, setAccessRecoveryCode] = createSignal(false);

  const accessStatus = createMemo(() => (isLocalMode() ? localAccessStatus() : remoteAccessStatus()));
  const accessChecked = createMemo(() => (isLocalMode() ? localAccessChecked() : remoteAccessChecked()));
  const accessPassword = createMemo(() => (isLocalMode() ? localAccessPassword() : remoteAccessPassword()));
  const accessFeedback = createMemo(() => (isLocalMode() ? localAccessFeedback() : remoteAccessFeedback()));
  const accessError = createMemo(() => accessFeedback()?.message ?? null);
  const accessUnlocking = createMemo(() => (isLocalMode() ? localAccessUnlocking() : remoteAccessUnlocking()));
  const accessChannelReady = createMemo(() => (isLocalMode() ? localAccessChannelReady() : remoteAccessChannelReady()));
  const accessResumeToken = createMemo(() => (isLocalMode() ? localAccessResumeToken() : remoteAccessResumeToken()));
  const accessRetryUntilMs = createMemo(() => (isLocalMode() ? localAccessRetryUntilMs() : remoteAccessRetryUntilMs()));
  const accessRetryRemainingMs = createMemo(() => Math.max(0, accessRetryUntilMs() - accessRetryNowMs()));
  const accessRetryActive = createMemo(() => accessRetryRemainingMs() > 0);
  const accessPasswordRequired = createMemo(() => Boolean(accessStatus()?.password_required));
  const accessServerUnlocked = createMemo(() => Boolean(accessStatus()?.unlocked));
  const accessPending = createMemo(() => !accessChecked());
  const [accessResumeClient, setAccessResumeClient] = createSignal<unknown>(null);
  const [accessRecoveryBusy, setAccessRecoveryBusy] = createSignal(false);
  const [authenticationRevision, setAuthenticationRevision] = createSignal(0);
  const accessLocked = createMemo(() => {
    if (!accessPasswordRequired()) return false;
    if (isLocalMode()) return !accessServerUnlocked();
    return !String(accessResumeToken() ?? '').trim();
  });
  const accessResumePending = createMemo(() => {
    if (isLocalMode()) return false;
    return accessPasswordRequired() && !accessPending() && !accessLocked() && !accessChannelReady();
  });
  const accessGatePhase = createMemo<AccessGatePhase>(() => {
    if (accessPending()) return 'checking';
    if (accessLocked()) return 'unlock_required';
    if (accessResumePending()) return accessRecoveryBusy() ? 'resuming' : 'resume_blocked';
    return 'ready';
  });
  const accessGateVisible = createMemo(() => accessGatePhase() !== 'ready');
  const authorizedSession = createMemo(() => {
    if (accessPending() || accessLocked() || accessRecoveryBusy() || !accessChannelReady() || protocol.status() !== 'connected') return null;
    const client = protocol.session?.();
    return client && accessResumeClient() === client ? client : null;
  });
  const accessRecoverable = createMemo(() => accessPasswordRequired() && !accessPending() && !accessLocked());
  const accessRetryDuration = () => formatAccessUnlockRetryAfter(accessRetryRemainingMs(), {
    minute: i18n.t('accessGate.minuteAbbreviation'),
    second: i18n.t('accessGate.secondAbbreviation'),
  });

  const setCurrentAccessPassword = (value: string) => {
    if (isLocalMode()) {
      setLocalAccessPassword(value);
    } else {
      setRemoteAccessPassword(value);
    }
    setCurrentAccessError(null);
  };

  const setCurrentAccessError = (message: string | null, invalidInput = false) => {
    const value = message ? { message, invalidInput } : null;
    if (isLocalMode()) {
      setLocalAccessFeedback(value);
      return;
    }
    setRemoteAccessFeedback(value);
  };

  const setCurrentAccessUnlocking = (value: boolean) => {
    if (isLocalMode()) {
      setLocalAccessUnlocking(value);
      return;
    }
    setRemoteAccessUnlocking(value);
  };

  const setCurrentAccessChannelReady = (value: boolean) => {
    if (isLocalMode()) {
      setLocalAccessChannelReady(value);
      return;
    }
    setRemoteAccessChannelReady(value);
  };

  const setCurrentAccessResumeToken = (value: string) => {
    if (isLocalMode()) {
      setLocalAccessResumeToken(value);
      writeLocalAccessResumeToken(value);
      return;
    }
    setRemoteAccessResumeToken(value);
  };

  const setCurrentAccessRetryUntil = (value: number) => {
    const next = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    setAccessRetryNowMs(Date.now());
    if (isLocalMode()) {
      setLocalAccessRetryUntilMs(next);
      return;
    }
    setRemoteAccessRetryUntilMs(next);
  };

  const markCurrentAccessLocked = (message: string) => {
    setAuthenticationRevision(value => value + 1);
    if (isLocalMode()) {
      setLocalAccessStatus((current) => ({
        password_required: true,
        unlocked: false,
        ...(current?.exposure ? { exposure: current.exposure } : {}),
        ...(current?.urls ? { urls: current.urls } : {}),
      }));
      setLocalAccessChecked(true);
      clearLocalAccessResumeToken();
    } else {
      setRemoteAccessStatus({ password_required: true, unlocked: false });
      setRemoteAccessChecked(true);
    }
    setCurrentAccessChannelReady(false);
    setCurrentAccessResumeToken('');
    setCurrentAccessRetryUntil(0);
    setCurrentAccessError(message);
  };

  const setRecoverableAccessError = (message: string) => {
    setCurrentAccessChannelReady(false);
    setCurrentAccessError(message);
    setManualError(null);
  };

  const handleAccessRecoveryFailure = (error: unknown) => {
    const message = getErrorMessage(error);
    if (isAccessResumeAuthFailure(error)) {
      markCurrentAccessLocked(i18n.t('accessGate.sessionEndedError'));
      return;
    }
    if (accessRecoverable()) {
      setRecoverableAccessError(message || i18n.t('accessGate.prepareSecureSessionFailedError'));
      return;
    }
    if (message) {
      setManualError(message);
    }
  };

  const pluginSessionReadinessCoordinator = createPluginSessionReadinessCoordinator({
    waitForReady: waitForLocalPluginSessionReady,
    isCurrent: ({ client, binding }) => {
      const staged = stagedPluginSession();
      return !pluginSessionRetired()
        && protocol.status() === 'connected'
        && protocol.session?.() === client
        && staged?.binding.generation === binding.generation
        && staged.binding.channelID === binding.channelID;
    },
    activate: activatePluginSessionCredential,
    onReady: ({ binding }) => {
      setStagedPluginSession((current) => (
        current?.binding.generation === binding.generation && current.binding.channelID === binding.channelID
          ? undefined
          : current
      ));
      setPluginSessionReady(true);
    },
    onFailure: (error, { binding }) => {
      setStagedPluginSession((current) => (
        current?.binding.generation === binding.generation && current.binding.channelID === binding.channelID
          ? undefined
          : current
      ));
      setPluginSessionReady(false);
      clearPluginSessionCredential();
      handleAccessRecoveryFailure(error);
      protocol.disconnect();
    },
  });

  createEffect(() => {
    if (!isLocalMode()) return;
    const staged = stagedPluginSession();
    const connectedClient = protocol.status() === 'connected' ? protocol.session?.() : null;
    if (pluginSessionRetired() || !staged || !connectedClient || connectedClient === staged.previousClient) {
      pluginSessionReadinessCoordinator.cancel();
      if (pluginSessionRetired() || protocol.status() !== 'connected') {
        setPluginSessionReady(false);
      }
      return;
    }
    pluginSessionReadinessCoordinator.observe({ client: connectedClient, binding: staged.binding });
  });

  onCleanup(() => pluginSessionReadinessCoordinator.dispose());

  createEffect(() => {
    if (accessRetryRemainingMs() <= 0) return;
    const handle = window.setInterval(() => setAccessRetryNowMs(Date.now()), 1_000);
    onCleanup(() => window.clearInterval(handle));
  });

  const [envId, setEnvId] = createSignal(getEnvPublicIDFromSession());
  const [permissionConnection, setPermissionConnection] = createSignal<unknown>(null);
  const permissionOwner = Symbol('permission-session');
  type SessionEnvironmentDetail = EnvironmentDetail & { [permissionOwner]: unknown };
  createEffect(() => {
    const connection = protocol.status() === 'connected' ? protocol.session?.() : null;
    if (connection) setPermissionConnection(() => connection);
  });
  type AuthenticatedEnvironmentRequest = EnvironmentDetailRequest & { connection: unknown };
  const environmentDetailRequest = createMemo<AuthenticatedEnvironmentRequest | null>(() => {
    const id = envId() || null;
    if (!id) return null;
    if (accessGateVisible() || accessRecoveryBusy()) return null;
    return {
      connection: permissionConnection(),
      source: isLocalMode() ? 'local' : 'controlplane',
      envId: isLocalMode() ? localRuntime()?.env_public_id || 'env_local' : id,
    };
  });

  type EnvironmentResult = { data: SessionEnvironmentDetail | null | undefined; error?: unknown };
  // Permission checks are background work. Only page modules may suspend their layout.
  // Keeping failures in the result also preserves the last presentation without reusing its authority.
  const [environmentResult, { refetch: refetchEnvironmentResult }] = createResource<EnvironmentResult, AuthenticatedEnvironmentRequest | null>(
    environmentDetailRequest,
    async (request, previous) => {
      if (!request) return { data: undefined };
      try {
        const result = await getEnvironment({ source: request.source, envId: request.envId });
        return { data: result ? { ...result, [permissionOwner]: request.connection } : null };
      } catch (error) {
        return { data: isResourceAuthorizationError(error) ? null : previous.value?.data, error };
      }
    },
    { initialValue: { data: undefined } },
  );
  const env = Object.defineProperties(() => environmentResult.latest.data, {
    latest: { get: () => environmentResult.latest.data },
    loading: { get: () => environmentResult.loading },
    error: { get: () => environmentResult.latest.error },
    state: { get: () => environmentResult.latest.error ? 'errored' : environmentResult.loading
      ? environmentResult.latest.data === undefined ? 'pending' : 'refreshing'
      : environmentResult.latest.data === undefined ? 'unresolved' : 'ready' },
  }) as Resource<SessionEnvironmentDetail | null>;
  const refetchEnv = async () => (await refetchEnvironmentResult())?.data;

  const resourceCacheAccess = createEnvResourceCacheAccess({
    environment: () => envId() ? JSON.stringify([envId(), desktopSessionContext?.renderer_storage_scope_id, desktopSessionContext?.session_source, isLocalMode() ? 'local' : 'controlplane']) : '',
    authentication: authenticationRevision,
    permissionError: () => env.error,
    readable: () => isResourceAuthorizationError(env.error) ? false
      : !env.loading && !env.error && env()?.[permissionOwner] === permissionConnection() ? env()?.permissions?.can_read : undefined,
    locked: accessLocked,
    connection: () => protocol.status() === 'connected' && !accessPending() && !accessRecoveryBusy() && !accessResumePending()
      ? protocol.session?.() : null,
    retryPermissions: () => { void refetchEnv(); },
  });
  const browserEditorSetupSession = createBrowserEditorSetupSession({ env_id: envId, resourceCacheAccess });
  createEffect(on(() => resourceCacheAccess().authenticatedScope, scope => {
    if (scope) onCleanup(bindPersonalUI(scope, () => notify.error(i18n.t('shell.notifications.failedToRefreshSessionTitle'))));
  }));
  const containerOperationSession = createContainerOperationSession({ env_id: envId, resourceCacheAccess });
  const hostApplicationOperationSession = createHostApplicationOperationSession({ env_id: envId, resourceCacheAccess });
  const hostApplicationSetupSession = createHostApplicationSetupSession({ env_id: envId, env, resourceCacheAccess });
  const managedServiceSession = createManagedServiceSession({ env_id: envId, resourceCacheAccess }, {
    streamFailedMessage: () => i18n.t('webServices.managed.operationStreamFailed'),
  });
  let flowerIdentity = '';
  let flowerConfirmedUserScope: string | undefined;
  let flowerUserRevision = 0;
  const flowerScopeKey = createMemo((previous: string | undefined) => {
    const identity = JSON.stringify([envId(), desktopSessionContext?.renderer_storage_scope_id, desktopSessionContext?.session_source, isLocalMode() ? 'local' : 'controlplane']);
    if (identity !== flowerIdentity) {
      flowerIdentity = identity;
      flowerConfirmedUserScope = undefined;
      flowerUserRevision = 0;
    }
    const scope = resourceCacheAccess().authenticatedScope;
    if (scope) {
      if (flowerConfirmedUserScope && flowerConfirmedUserScope !== scope) flowerUserRevision += 1;
      flowerConfirmedUserScope = scope;
    }
    const next = JSON.stringify([identity, flowerUserRevision]);
    if (previous !== undefined && previous !== next) untrack(() => flowerDraftCoordinator.reset());
    return next;
  });

  const activityContentAvailable = () => !accessGateVisible() || recoveryVisible()
    || (!accessLocked() && resourceCacheAccess().owner !== undefined);

  const [manualError, setManualError] = createSignal<string | null>(null);
  const [runtimeConnectionEstablished, setRuntimeConnectionEstablished] = createSignal(false);

	createEffect(() => {
		if (isLocalMode() && localTransportSecurity.error) {
			setManualError(localTransportSecurity.error);
		}
  });
  const [connectionAttemptSeq, setConnectionAttemptSeq] = createSignal(0);
  const [auditOpen, setAuditOpen] = createSignal(false);
  const canViewAudit = createMemo(() => Boolean(env()?.permissions?.can_admin));
  const canAdmin = createMemo(() => Boolean(env()?.permissions?.can_admin || env()?.permissions?.is_owner));
  const aiReadinessController = createAIReadinessController({
    autoStart: false,
    initialPaused: true,
  });
  createEffect(on(authorizedSession, (client, previous) => {
    if (previous) aiReadinessController.pause();
    if (client) void aiReadinessController.resume();
  }));
  let announcedLongStartupReadySequence = 0;
  createEffect(() => {
    const sequence = aiReadinessController.longStartupReadySequence();
    if (sequence <= announcedLongStartupReadySequence) return;
    announcedLongStartupReadySequence = sequence;
    notify.success(
      i18n.t('aiReadiness.readyNoticeTitle'),
      i18n.t('aiReadiness.readyNoticeDescription'),
    );
  });
  const pluginSessionAvailable = () => Boolean(
      protocol.status() === 'connected'
      && (!isLocalMode() || pluginSessionReady())
      && env()?.permissions?.can_read
  );
  const canOpenPluginSurfaces = () => pluginSessionAvailable() && !pluginRecoveryFailure();
  const controlplaneStatus = createMemo(() => String(env()?.status ?? '').trim());
  const canUseFlower = createMemo(() => !accessGateVisible());
  const [pendingAutoOpenAI, setPendingAutoOpenAI] = createSignal(false);
  const [desktopViewMode, setDesktopViewMode] = createSignal<EnvViewMode>(initialTessivenSurface ? 'activity' : (readPersistedDesktopViewMode() ?? 'workbench'));
  const viewMode = createMemo<EnvViewMode>(() => (standalone || layout.isMobile() ? 'activity' : desktopViewMode()));
  const [lastActivitySurface, setLastActivitySurface] = createSignal<EnvSurfaceId>(initialRegularSurface);
  const [lastRequestedSurface, setLastRequestedSurface] = createSignal<EnvSurfaceId>(initialRegularSurface);
  const [workbenchSurfaceActivationSeq, setWorkbenchSurfaceActivationSeq] = createSignal(0);
  const [workbenchSurfaceActivation, setWorkbenchSurfaceActivation] = createSignal<EnvWorkbenchSurfaceActivationRequest | null>(null);
  const [workbenchOverviewEntrySeq, setWorkbenchOverviewEntrySeq] = createSignal(0);
  const [workbenchOverviewEntry, setWorkbenchOverviewEntry] = createSignal<EnvWorkbenchOverviewEntryRequest | null>(null);
  const [activityGitDiff, setActivityGitDiff] = createSignal<RuntimeWorkbenchGitDiffTarget | null>(null);
  const [workbenchGitDiffActivation, setWorkbenchGitDiffActivation] = createSignal<{ requestId: string; target: RuntimeWorkbenchGitDiffTarget } | null>(null);
  const openFileDiff = (target: RuntimeWorkbenchGitDiffTarget) => {
    if (!layout.isMobile() && viewMode() === 'workbench') {
      setWorkbenchGitDiffActivation({ requestId: crypto.randomUUID(), target });
    } else {
      setActivityGitDiff({ ...target });
    }
  };
  const consumeWorkbenchGitDiffActivation = (requestId: string) => {
    setWorkbenchGitDiffActivation((current) => current?.requestId === requestId ? null : current);
  };
  const [workbenchFilePreviewActivationSeq, setWorkbenchFilePreviewActivationSeq] = createSignal(0);
  const [workbenchFilePreviewActivation, setWorkbenchFilePreviewActivation] = createSignal<EnvWorkbenchFilePreviewActivationRequest | null>(null);
  const [filesMobileSidebarOpen, setFilesMobileSidebarOpen] = createSignal(false);
  const [activityFlowerPresentation, setActivityFlowerPresentation] = createSignal<ActivityFlowerPresentation>('collapsed');
  const [activityFlowerPresence, setActivityFlowerPresence] = createSignal<FlowerCompanionPresenceProjection>(EMPTY_FLOWER_COMPANION_PRESENCE);
  const [activityFlowerCompletionNotice, setActivityFlowerCompletionNotice] = createSignal<ActivityFlowerCompletionNotice | null>(null);
  const activityFlowerCompletionController = new ActivityFlowerCompletionNoticeController({
    onChange: setActivityFlowerCompletionNotice,
  });
  onCleanup(() => activityFlowerCompletionController.dispose());
  const [activityFlowerComposerFocusRequest, setActivityFlowerComposerFocusRequest] = createSignal(0);
  const [overlayComposerFocusRequest, setOverlayComposerFocusRequest] = createSignal(0);
  const [activityFlowerOverlayHost, setActivityFlowerOverlayHost] = createSignal<HTMLElement | null>(null);
  const [activityFlowerCompanionContentHost, setActivityFlowerCompanionContentHost] = createSignal<HTMLElement | null>(null);
  const [activityFlowerCompanionPhase, setActivityFlowerCompanionPhase] = createSignal<BottomBarCompanionPhase>('collapsed');
  const [activityFlowerFullPageHost, setActivityFlowerFullPageHost] = createSignal<HTMLElement | null>(null);
  const [flowerWorkbenchHost, setWorkbenchHost] = createSignal<HTMLElement | null>(null);
  const [flowerProductMountHost, setFlowerProductMountHost] = createSignal<HTMLElement | null>(null);
  const [flowerProductMountContainer, setFlowerProductMountContainer] = createSignal<HTMLDivElement | null>(null);
  const [flowerProductMountRequested, setFlowerProductMountRequested] = createSignal(false);
  const [activityFlowerViewportAnchor, setActivityFlowerViewportAnchor] = createSignal<HTMLElement | null>(null);
  const [activityHeaderAnchor, setActivityHeaderAnchor] = createSignal<HTMLElement | null>(null);
  const [workbenchHeaderAnchor, setWorkbenchHeaderAnchor] = createSignal<HTMLElement | null>(null);
  const activityFlowerAnchor = () => standaloneFilePreview ? activityFlowerViewportAnchor() : viewMode() === 'activity' ? activityHeaderAnchor() : workbenchHeaderAnchor();
  const [islandSheet, setIslandSheet] = createSignal<'compact' | 'recent' | 'list' | Pick<FlowerIslandRow, 'id' | 'status'>>('compact');
  const islandPage = (): IslandPage => {
    if (activityFlowerPresentation() === 'expanded') return 'chat';
    const sheet = islandSheet();
    return typeof sheet === 'string' ? sheet : 'notice';
  };
  const [islandRows, setIslandRows] = createSignal<readonly FlowerIslandRow[]>();
  const islandNotice = createMemo(() => {
    const sheet = islandSheet();
    if (typeof sheet === 'string') return undefined;
    return islandRows()?.find(row => row.id === sheet.id && row.status === sheet.status && (islandRowCategory(row) === 'waiting' || !row.queued));
  });
  const [islandFilter, setIslandFilter] = createSignal<IslandFilter>('all');
  const islandCounts = createMemo(() => countIslandRows(islandRows()), undefined, {
    equals: (before, after) => before?.known === after.known && before.running === after.running && before.waiting === after.waiting && before.unread === after.unread,
  });
  const islandPreview = createMemo(() => islandPage() === 'recent' ? projectIslandPreview(islandRows() ?? []) : undefined);
  const islandVisibleRows = createMemo(() => {
    const preview = islandPreview();
    if (preview) return preview.rows;
    if (islandPage() !== 'list') return [];
    const rows = islandRows() ?? [];
    const filter = islandFilter();
    if (filter === 'all') return rows;
    return rows.filter(row => islandRowCategory(row) === filter);
  });
  createEffect(() => { if (islandPage() === 'compact') setIslandFilter('all'); });
  const [islandDraftHeight, setIslandDraftHeight] = createSignal(180);
  const islandHeight = () => {
    if (standaloneFilePreview) return 544;
    if (islandPage() === 'notice') return 24;
    if (islandPage() === 'chat') return islandActions()?.draftBody() ? Math.min(544, islandDraftHeight()) : 544;
    if (islandPage() === 'list') return 68 + 32 * Math.max(1, Math.min(8, islandVisibleRows().length));
    // Leave part of the fifth row visible when the preview can scroll.
    if (islandPage() === 'recent' && islandVisibleRows().length) return 36 + Math.min(26 * islandVisibleRows().length, 4 * 26 + 8);
    return 32;
  };
  const [productActions, setProductActions] = createSignal<FlowerIslandActions>();
  const [overlayActions, setOverlayActions] = createSignal<FlowerIslandActions>();
  const islandActions = () => overlayConversationOpen() ? overlayActions() : productActions();
  let islandTrigger: HTMLButtonElement | undefined;
  createEffect(on([flowerScopeKey, accessGateVisible], () => {
    setIslandRows(undefined); setIslandSheet('compact'); setActivityFlowerPresentation('collapsed');
  }));
  createEffect(() => {
    if (canUseFlower() && !standaloneFilePreview) setFlowerProductMountRequested(true);
  });
  let flowerProductPanelRef: HTMLDivElement | undefined;
  const setFlowerWorkbenchHost = (host: HTMLElement | null, foreground: boolean) => {
    if (foreground && host?.isConnected) {
      setWorkbenchHost(host);
      return;
    }
    if (!host || flowerWorkbenchHost() === host) {
      setWorkbenchHost(null);
    }
  };
  const toggleFilesMobileSidebar = () => setFilesMobileSidebarOpen((open) => !open);
  const initialActivitySurface = initialSurface;

  type EnvFlowerTurnHandoffContext = Readonly<{
    pluginPage?: string;
    mode: EnvViewMode;
    activeSurface: EnvSurfaceId;
    activityFlowerOriginPlacement?: 'collapsed' | 'expanded' | 'full_page';
    workbenchAnchor?: EnvWorkbenchHandoffAnchor;
  }>;

  const [flowerTurnLauncherOpen, setFlowerTurnLauncherOpen] = createSignal(false);
  const [flowerTurnLauncherLocked, setFlowerTurnLauncherLocked] = createSignal(false);
  let flowerTurnLauncherRequest: FlowerTurnLaunchInput | null = null;
  const [flowerTurnLauncherIntent, setFlowerTurnLauncherIntent] = createSignal<FlowerTurnLauncherIntent | null>(null);
  const [flowerTurnLauncherAnchor, setFlowerTurnLauncherAnchor] = createSignal<FlowerTurnLauncherAnchor | null>(null);
  const [flowerTurnLauncherHandoff, setFlowerTurnLauncherHandoff] = createSignal<EnvFlowerTurnHandoffContext | null>(null);
  const [activityContentHost, setActivityContentHost] = createSignal<HTMLElement | null>(null);
  const [activityDocumentHost, setActivityDocumentHost] = createSignal<HTMLDivElement>();
  const activityDocumentVisible = (page: string) => viewMode() === 'activity' && workspaceActivityTab() === page && !pluginPageOpen();
  const ActivityDocument = (props: { page: string; children: JSX.Element }) => (
    <Show when={activityDocumentHost()}>{host => <Portal mount={host()}>
      <RetainedPanel data-activity-document={props.page} active={activityDocumentVisible(props.page)}>
        {props.children}
      </RetainedPanel>
    </Portal>}</Show>
  );
  const [workbenchContentHost, setWorkbenchContentHost] = createSignal<HTMLElement | null>(null);
  const activeContentHost = createMemo(() => (
    viewMode() === 'workbench' ? workbenchContentHost() : activityContentHost()
  ));
  const [revealHostApplicationRequest, setRevealHostApplicationRequest] = createSignal<import('./pages/EnvContext').RevealHostApplicationRequest | null>(null);
  const revealHostApplication = (applicationID: string) => {
    setRevealHostApplicationRequest({ requestId: crypto.randomUUID(), applicationID, environmentID: envId() });
    openSurface('applications', { reason: 'direct_navigation', focus: true, ensureVisible: true });
  };
  const consumeRevealHostApplicationRequest = (requestID: string) => {
    setRevealHostApplicationRequest(current => current?.requestId === requestID ? null : current);
  };
  const [openTerminalInDirectoryRequestSeq, setOpenTerminalInDirectoryRequestSeq] = createSignal(0);
  const [openTerminalInDirectoryRequest, setOpenTerminalInDirectoryRequest] = createSignal<OpenTerminalInDirectoryRequest | null>(null);
  const flowerContextSources = createFlowerContextSources();
  onCleanup(() => flowerContextSources.dispose());
  let externalScreenshot: ((signal: AbortSignal) => Promise<File>) | undefined;
  let flowerScreenshotSource: ManualScreenshotSource | undefined;
  const captureNewConversationContext = () => {
    if (standalone || viewMode() !== 'activity' || layout.isMobile() || flowerProductPlacement() === 'full_page' || flowerProductPlacement() === 'workbench') return undefined;
    const pageID = workspaceActivityTab();
    if (pageID === 'ai') return undefined;
    const source = captureFlowerSource(true);
    const pageName = source?.value.pageName ?? components().find(component => component.id === pageID)?.name;
    if (!pageName) return undefined;
    return flowerPageContextSnapshot({ environmentID: envId(), environmentName: environmentName(), pageID: source?.value.pageID ?? pageID, pageName,
      capturedAtMs: Date.now(), state: source?.value.state });
  };

  const activeSurface = createMemo<EnvSurfaceId>(() => {
    if (viewMode() === 'activity') {
      const activeTab = workspaceActivityTab();
      return isEnvSurfaceId(activeTab) ? activeTab : lastActivitySurface();
    }
    return lastRequestedSurface();
  });

  const [settingsSeq, setSettingsSeq] = createSignal(0);
  const bumpSettingsSeq = () => setSettingsSeq((n) => n + 1);
  const flowerModelReadResource = createFlowerModelReadResource({
    scope: () => JSON.stringify([envId(), resourceCacheAccess().generation, settingsSeq()]),
    loadConfiguration: async signal => {
      const { mapEnvFlowerSettings } = await import('./flower/envLocalFlowerSurfaceAdapter');
      return mapEnvFlowerSettings(await fetchSessionJSON('/_redeven_proxy/api/settings', { method: 'GET', signal }));
    },
    loadDirectory: async (baseline, signal) => readFlowerModelDirectory(await fetchSessionJSON('/_redeven_proxy/api/ai/models' + (baseline ? '?mode=baseline' : ''), { method: 'GET', signal })),
  });
  onCleanup(() => flowerModelReadResource.invalidate());
  const debugConsole = createDebugConsoleController({
    protocolStatus: () => protocol.status(),
  });
  const [debugConsoleMountRequested, setDebugConsoleMountRequested] = createSignal(false);

  const settingsSession = createSettingsSession({ history: true });
  const [settingsVisited, setSettingsVisited] = createSignal(false);
  const [settingsPanels, setSettingsPanels] = createSignal<readonly SettingsPanelRegistration[]>([]);
  const settingsPanelHost = {
    target: settingsSession.target, present: settingsSession.present,
    supportsResourceHeader: true,
    open: (target: import('../../../../settings_ui/src/settingsSession').SettingsTarget) => openSettings(target.section as EnvSettingsSection, { resource: target.resource }),
    close: () => settingsSession.close(),
    register: (entry: SettingsPanelRegistration) => {
      setSettingsPanels(items => [...items, entry]);
      return () => setSettingsPanels(items => items.filter(item => item !== entry));
    },
  };
  const [settingsFocusSeq, setSettingsFocusSeq] = createSignal(0);
  const [settingsFocusSection, setSettingsFocusSection] = createSignal<EnvSettingsSection | null>(null);
  const [settingsOrigin, setSettingsOrigin] = createSignal<EnvSettingsOrigin>(null);
  const [pluginPanelState, setPluginPanelState] = createSignal<PluginPanelState>({
    open: false,
    placement: 'activity',
    trigger: null,
  });
  const [activityMoreOpen, setActivityMoreOpen] = createSignal(false);
  const [activityMoreTrigger, setActivityMoreTrigger] = createSignal<HTMLButtonElement | null>(null);
  const bindActivityMoreTrigger = (trigger: HTMLButtonElement | null) => setActivityMoreTrigger(trigger);
  const desktopLocalRail = desktopSessionContext?.session_source === 'local_runtime' && desktopSessionContext.target_route === 'local_host';
  const placementEnvironment = createMemo(() => runtimeIdentified() ? envId() || 'default'
    : desktopLocalRail ? desktopSessionContext.env_public_id || 'env_local' : null);
  const navigationPlacements = () => ({activity: personalValue('activity'), workbench: personalValue('workbench')});
  const [builtinPinMenu, setBuiltinPinMenu] = createSignal<{ page: ActivityBuiltin; request: BarItemContextMenuRequest } | null>(null);
  const activityButtonRefs = new Map<string, HTMLButtonElement>();
  const updatePlacement = (placement: NavigationPlacement, update: (current: NavigationPlacements[NavigationPlacement]) => NavigationPlacements[NavigationPlacement]) => {
    const scope = placementEnvironment();
    if (scope === null) return;
    void changePersonalUI(placement, current => ({...current,...update(current)})).catch(() => notify.error(i18n.t('filePreview.saveFailedTitle')));
  };
  const setBuiltinPinned = (page: string, pinned: boolean) => updatePlacement('activity', current => setBarPinned(current, page, pinned));
  const builtinEntries = createMemo<readonly NavigationMoreEntry[]>(() => [
    ...(!layout.isMobile() || canUseFlower() ? [{ id: 'ai', label: i18n.t('shell.nav.flower'), icon: ActivityBarRediIcon }] : []),
    { id: 'files', label: i18n.t('shell.nav.fileBrowser'), icon: ActivityBarFolderIcon },
    { id: 'terminal', label: i18n.t('shell.nav.terminal'), icon: ActivityBarTerminalIcon },
    { id: 'monitor', label: i18n.t('shell.nav.monitoring'), icon: ActivityBarMonitorIcon },
    { id: 'codespaces', label: i18n.t('shell.nav.codespaces'), icon: ActivityBarCodespacesIcon },
    { id: 'ports', label: i18n.t('shell.nav.webServices'), icon: ActivityBarPortsIcon },
    { id: 'applications', label: i18n.t('hostApplications.title'), icon: ActivityBarHostApplicationsIcon },
    ...(isLocalMode() || (!layout.isMobile() && desktopLocalRail) ? [{ id: 'tessiven', label: i18n.t('shell.tessivenLabel'), icon: ActivityBarTessivenIcon }] : []),
    { id: 'containers', label: i18n.t('shell.nav.containers'), icon: ActivityBarContainersIcon },
    { id: 'automation', label: i18n.t('automation.title'), icon: ActivityBarAutomationIcon },
    { id: 'docs', label: i18n.t('docs.title'), icon: ActivityBarDocsIcon },
    { id: 'projects', label: i18n.t('projects.title'), icon: ActivityBarProjectsIcon },
  ]);
  const hiddenBuiltinEntries = createMemo(() => builtinEntries().filter(entry => navigationPlacements().activity.hidden.includes(entry.id)));
  const moreEntries = createMemo(() => hiddenBuiltinEntries().filter(entry =>
    (entry.id !== 'ai' || canUseFlower()) && (entry.id !== ENV_TESSIVEN_ACTIVITY_ID || isLocalMode())));
  const moreActiveID = () => !pluginPageOpen() && moreEntries().find(entry => entry.id === workspaceActivityTab())?.id;
  createEffect(() => {
    const trigger = activityMoreTrigger();
    if (!trigger) return;
    trigger.disabled = !moreEntries().length;
    // More is a stable disclosure, not another page. Mark its current contained
    // destination without changing the identity of any navigation controls.
    if (moreActiveID()) trigger.setAttribute('aria-current', 'page');
    else trigger.removeAttribute('aria-current');
  });
  createEffect(() => {
    if (layout.isMobile() || viewMode() !== 'activity' || settingsSession.present() || recoveryBlocking()) {
      setActivityMoreOpen(false);
      setBuiltinPinMenu(null);
    }
  });
  createEffect(() => {
    const trigger = activityMoreTrigger();
    if (!trigger) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activityMoreOpen()) {
        event.preventDefault(); event.stopPropagation(); setActivityMoreOpen(false); return;
      }
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      updatePluginPanel({ open: false });
      setActivityMoreOpen(true);
    };
    trigger.addEventListener('keydown', key);
    onCleanup(() => trigger.removeEventListener('keydown', key));
  });
  const [mobileNavigationPage, setMobileNavigationPage] = createSignal<'closed' | 'apps' | MobileToolsPage>('closed');
  let mobileMoreTrigger: HTMLButtonElement | null = null;
  let afterMobileNavigationClose: (() => void) | undefined;
  const updatePluginPanel = (update: Partial<PluginPanelState>) => {
    if (update.open) setActivityMoreOpen(false);
    if (layout.isMobile() && update.open !== undefined) {
      if (update.open) {
        afterMobileNavigationClose = undefined;
        setMobileNavigationPage('apps');
      }
      else if (mobileNavigationPage() === 'apps') setMobileNavigationPage('closed');
    }
    setPluginPanelState((current) => {
      const next = { ...current, ...update, ...(layout.isMobile() ? { open: false } : {}) };
      return next.open === current.open
        && next.hover === current.hover
        && next.placement === current.placement
        && next.trigger === current.trigger
        ? current
        : next;
    });
  };
  const pluginsPanelOpen = () => layout.isMobile() ? mobileNavigationPage() === 'apps' : pluginPanelState().open;
  const pluginsPanelTrigger = () => pluginPanelState().trigger;
  const pluginsPanelPlacement = () => pluginPanelState().placement;
  const pluginEntryBindings = new Map<'activity' | 'workbench', { button: HTMLButtonElement; dispose: () => void }>();
  const bindPluginEntry = (placement: 'activity' | 'workbench', button: HTMLButtonElement | null) => {
    pluginEntryBindings.get(placement)?.dispose();
    pluginEntryBindings.delete(placement);
    if (!button) return;
    if (placement === 'activity') updatePluginPanel({ trigger: button });
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.buttons || layout.isMobile() || settingsSession.present()) return;
      updatePluginPanel({ open: true, hover: true, trigger: button, placement });
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      updatePluginPanel({ open: true, hover: false, trigger: button, placement });
    };
    button.addEventListener('pointerenter', enter);
    button.addEventListener('keydown', key);
    pluginEntryBindings.set(placement, { button, dispose: () => {
      button.removeEventListener('pointerenter', enter);
      button.removeEventListener('keydown', key);
    } });
  };
  onCleanup(() => pluginEntryBindings.forEach(binding => binding.dispose()));
  const [externalDockDragController, setExternalDockDragController] = createSignal<WorkbenchExternalDockDragController | null>(null);
  const pluginDockPinsKey = createMemo(() => {
    const scope = placementEnvironment();
    return scope === null ? null : appDockPinsStorageKey(scope);
  });
  const pluginPlacementPins = createMemo<AppPlacementPins>(() => ({
    activityInventoryKeys: personalValue('plugin_pins').activity,
    workbenchInventoryKeys: personalValue('plugin_pins').workbench,
  }), {activityInventoryKeys: [], workbenchInventoryKeys: []}, {
    equals: (before, after) => before.activityInventoryKeys.length === after.activityInventoryKeys.length
      && before.workbenchInventoryKeys.length === after.workbenchInventoryKeys.length
      && before.activityInventoryKeys.every((id,index) => id === after.activityInventoryKeys[index])
      && before.workbenchInventoryKeys.every((id,index) => id === after.workbenchInventoryKeys[index]),
  });
  const [missingActivityPins, setMissingActivityPins] = createSignal(loadMissingActivityPins(pluginDockPinsKey()));
  const [pluginPinMenu, setPluginPinMenu] = createSignal<Readonly<{
    placement: AppPinPlacement;
    inventoryKey: string;
    request: BarItemContextMenuRequest;
  }> | null>(null);
  createRenderEffect(on(pluginDockPinsKey, key => {
    setMissingActivityPins(loadMissingActivityPins(key));
  }, { defer: true }));
  const setPluginPin = async (
    placement: AppPinPlacement,
    inventoryKey: string,
    pinned: boolean,
  ) => {
    if (hasAppPlacementPin(pluginPlacementPins(), placement, inventoryKey) === pinned) return;
    const owner = personalWriteOwner();
    if (!owner || !env()?.permissions?.can_write) { notify.error(i18n.t('filePreview.saveFailedTitle')); return; }
    if (placement === 'activity' && !pinned) {
      try {
        await retireActivityPluginPage(inventoryKey);
        if (owner.aborted) return;
      } catch (error) {
        reportPluginSurfaceRetirementError(error);
        return;
      }
      if (workspaceActivityTab() === pluginActivityComponentID(inventoryKey)) {
        activateActivitySurface(lastActivitySurface(), { persist: false });
      }
    }
    try {
      await changePersonalUI('plugin_pins', current => ({
        ...current,
        [placement]: pinned ? [...new Set([...current[placement], inventoryKey])] : current[placement].filter(id => id !== inventoryKey),
      }));
    }
    catch { notify.error(i18n.t('filePreview.saveFailedTitle')); }
  };
  const [pluginCenterSelectedInventoryKey, setPluginCenterSelectedInventoryKey] = createSignal<string | undefined>();
  const [pluginCenterFocusRequest, setPluginCenterFocusRequest] = createSignal(0);
  const [pluginCenterEntryRequest, setPluginCenterEntryRequest] = createSignal<{ id: number; action: 'market' | 'install' }>();
  const [pluginCenterOpen, setPluginCenterOpen] = createSignal(restorePluginPage && pluginStartup.destination.kind === 'center');
  const [pluginCenterVisited, setPluginCenterVisited] = createSignal(pluginCenterOpen());
  const [activityPluginWindows, setActivityPluginWindows] = createSignal<readonly ActivityPluginWindow[]>([]);
  const [activityPluginFocusRequests, setActivityPluginFocusRequests] = createSignal<Readonly<Record<string, number>>>({});
  const activityPluginCloseRequests = new Map<string, () => Promise<void>>();
  const activityPluginPageRuntimes = new Map<string, ActivityPluginPageRuntime>();
  const ensureActivityPluginPageRuntime = (inventoryKey: string): ActivityPluginPageRuntime => {
    const existing = activityPluginPageRuntimes.get(inventoryKey);
    if (existing) return existing;
    const [target, setTarget] = createSignal<AppSurfaceLaunchTarget | null>(null);
    const [close, setClose] = createSignal<(() => Promise<boolean>) | null>(null);
    const runtime: ActivityPluginPageRuntime = {
      target, setTarget, close, setClose,
      component: () => {
        let ownedClose: (() => Promise<boolean>) | null = null;
        return (
          <ActivityDocument page={pluginActivityComponentID(inventoryKey)}><FlowerContextSource id={`activity:plugin:${inventoryKey}`} pageID={pluginActivityComponentID(inventoryKey)}
            pageName={pluginInventoryProjection()?.items.find(item => item.inventoryKey === inventoryKey)?.displayName ?? ''}
            mode="activity" selected={viewMode() === 'activity' && workspaceActivityTab() === pluginActivityComponentID(inventoryKey)}>
            <Suspense fallback={<ActivityPageLoading />}><ActivityAppSurfacePage
              foreground={activityDocumentVisible(pluginActivityComponentID(inventoryKey)) && !recoveryBlocking() && !settingsSession.present()}
              resolveSurface={resolvePluginSurface}
              refreshInventory={refreshPluginSurfaceInventory}
              coordinator={pluginSurfaceCoordinator}
              confirmationQueue={pluginConfirmationQueue}
              target={target}
              registerClose={(requestClose) => {
                if (requestClose) {
                  ownedClose = requestClose;
                  setClose(() => requestClose);
                  return;
                }
                if (close() === ownedClose) setClose(null);
                ownedClose = null;
              }}
              onRetirementError={reportPluginSurfaceRetirementError}
            /></Suspense>
          </FlowerContextSource></ActivityDocument>
        );
      },
    };
    activityPluginPageRuntimes.set(inventoryKey, runtime);
    return runtime;
  };
  const retireActivityPluginPage = async (inventoryKey: string): Promise<void> => {
    const runtime = activityPluginPageRuntimes.get(inventoryKey);
    if (!runtime) return;
    const close = runtime.close();
    if (close && !(await close())) {
      throw new Error(i18n.t('uiCopy.app.surfaceCleanupFailed'));
    }
    runtime.setClose(null);
    runtime.setTarget(null);
  };
  const retireActivityPluginPages = async (appInstanceID?: string): Promise<void> => {
    for (const [inventoryKey, runtime] of activityPluginPageRuntimes) {
      const target = runtime.target();
      if (target && (!appInstanceID || target.appInstanceID === appInstanceID)) await retireActivityPluginPage(inventoryKey);
    }
  };
  let workbenchPluginSurfaceController: WorkbenchPluginSurfaceController | null = null;
  let nextActivityPluginWindowID = 0;
  const [languageMenuOpenSeq, setLanguageMenuOpenSeq] = createSignal(0);
  const [aiThreadFocusRequest, setAIThreadFocusRequest] = createSignal<FlowerThreadFocusRequest | null>(null);
  const [activityFlowerFocusRequest, setActivityFlowerFocusRequest] = createSignal<FlowerThreadFocusRequest | null>(null);
  const [overlayThreadRequest, setOverlayThreadRequest] = createSignal<FlowerThreadFocusRequest | null>(null);
  let aiThreadFocusRequestSequence = 0;
  let activityFlowerFocusRequestSequence = 0;
  let lastWorkbenchPointerAnchor: (EnvWorkbenchHandoffAnchor & { observedAtMs: number }) | null = null;

  const recordWorkbenchPointerAnchor = (event: MouseEvent | PointerEvent) => {
    const anchor = normalizeWorkbenchHandoffAnchor(event);
    if (!anchor) return;
    lastWorkbenchPointerAnchor = {
      ...anchor,
      observedAtMs: envAppNowMs(),
    };
  };

  const resolveWorkbenchHandoffAnchor = (
    explicitAnchor?: EnvWorkbenchHandoffAnchor,
  ): EnvWorkbenchHandoffAnchor | undefined => {
    const normalizedExplicit = normalizeWorkbenchHandoffAnchor(explicitAnchor);
    if (normalizedExplicit) {
      return normalizedExplicit;
    }

    const observed = lastWorkbenchPointerAnchor;
    if (!observed) {
      return undefined;
    }
    if (envAppNowMs() - observed.observedAtMs > WORKBENCH_HANDOFF_ANCHOR_MAX_AGE_MS) {
      return undefined;
    }
    return {
      clientX: observed.clientX,
      clientY: observed.clientY,
    };
  };

  onMount(() => {
    window.addEventListener('pointerdown', recordWorkbenchPointerAnchor, true);
    window.addEventListener('contextmenu', recordWorkbenchPointerAnchor, true);
  });

  onCleanup(() => {
    window.removeEventListener('pointerdown', recordWorkbenchPointerAnchor, true);
    window.removeEventListener('contextmenu', recordWorkbenchPointerAnchor, true);
  });

  // IMPORTANT: Settings is an overlay, never an Activity or Workbench destination.
  // Opening it must not change navigation, plugin selection, terminals or drafts.
  const openSettings = (section?: EnvSettingsSection, options?: { origin?: EnvSettingsOrigin; resource?: string }) => {
    setSettingsOrigin(options?.origin ?? null);
    settingsSession.open({ section: section ?? 'appearance', resource: options?.resource });
  };

  createEffect(() => {
    settingsSession.revision();
    const target = settingsSession.target();
    if (!target) return;
    setSettingsVisited(true); setSettingsFocusSection(target.section); setSettingsFocusSeq(value => value + 1);
  });

  const returnFromSettingsOrigin = () => { settingsSession.close(); setSettingsOrigin(null); };

  const openDebugConsole = (options?: { query?: string }) => {
    setDebugConsoleMountRequested(true);
    debugConsole.show(options);
  };

  const pluginInventorySource = (): object | false => {
    if (isLocalMode() && !pluginSessionReady()) return false;
    const session = authorizedSession();
    return session && typeof session === 'object' ? session : false;
  };
  const [pluginInventoryFailure, setPluginInventoryFailure] = createSignal<Readonly<{ owner: object; error: unknown }> | null>(null);
  type PluginInventorySessionState = Readonly<{
    owner: object;
    projection?: AppInventoryProjection;
    drafts?: readonly AppDraft[];
  }>;
  const [pluginInventorySessionState, { refetch: refetchPluginInventorySession }] = createResource<PluginInventorySessionState, object>(
    pluginInventorySource,
    async (owner, info) => {
      pluginInventoryAbort?.abort('Plugin inventory session superseded');
      const controller = new AbortController();
      pluginInventoryAbort = controller;
      const previous = info.value?.owner === owner ? info.value.projection : undefined;
      try {
        if (pluginMarketInventoryOwner !== owner) {
          pluginMarketInventoryOwner = owner;
          pluginMarketInventoryGeneration = -1;
          try {
            const market = await pluginLifecycle.loadCachedMarketCatalog({ signal: controller.signal });
            if (!controller.signal.aborted && pluginInventorySource() === owner) {
              pluginMarketInventoryGeneration = market.generation;
            }
          } catch {
            // The lifecycle keeps usable LKG entries and marks a missing catalog
            // unavailable. Inventory remains independently readable.
          }
        }
        const projection = await pluginLifecycle.loadInventoryProjection({ signal: controller.signal });
        const drafts = canAdmin() && projection.items.some(item => item.sourceKind === 'file')
          ? await listAppDrafts(controller.signal).catch(() => []) : [];
        if (!controller.signal.aborted) setPluginInventoryFailure(null);
        return { owner, projection, drafts };
      } catch (error) {
        if (!controller.signal.aborted) setPluginInventoryFailure({ owner, error });
        return { owner, ...(previous ? { projection: previous, drafts: info.value?.drafts } : {}) };
      } finally {
        if (pluginInventoryAbort === controller) pluginInventoryAbort = undefined;
      }
    },
  );
  const currentPluginInventory = () => {
    const owner = pluginInventorySource();
    // A background read must not detach live iframe documents through the
    // Workbench Suspense boundary. Authority still binds the current owner.
    const state = pluginInventorySessionState.latest;
    return owner && state?.owner === owner ? state : undefined;
  };
  const pluginRuntimeRecoveryByInstanceID = createMemo(() => {
    const observations = pluginRuntimeRecoveryObservations();
    const current: Record<string, AppRuntimeRecoveryPresentation> = {};
    for (const item of currentPluginInventory()?.projection?.items ?? []) {
      const observation = item.appInstanceID ? observations[item.appInstanceID] : undefined;
      if (observation && item.recoveryIdentity && isPluginRecoveryCurrent(observation.result, item.recoveryIdentity)) {
        current[observation.result.plugin_instance_id] = observation.presentation;
      }
    }
    return current;
  });
  const pluginInventoryProjection = createMemo(() => {
    const state = currentPluginInventory();
    return state?.projection ? projectAppAvailability(state.projection, pluginRuntimeRecoveryByInstanceID(), state.drafts ?? []) : undefined;
  });
  const presentPluginRecovery = (result: PluginRecoveryResult): PluginRecoveryObservation => ({
    result,
    presentation: result.status === 'ready' ? { state: 'ready' } : {
      state: 'failed',
      error: i18n.t(`uiCopy.app.runtimeRecoveryReason.${result.reason ?? 'unknown'}`),
      reason: result.reason,
      action: result.action,
    },
  });
  const pluginInventoryError = () => {
    const owner = pluginInventorySource();
    const failure = pluginInventoryFailure();
    return owner && failure?.owner === owner ? failure.error : null;
  };
  const pluginInventoryInitialPending = () => (
    Boolean(pluginInventorySource())
    && !pluginInventoryProjection()
    && pluginInventorySessionState.loading
  );
  const refetchPluginInventory = createAppInventoryRefresh({
    owner: pluginInventorySource,
    refresh: async () => {
      const owner = pluginInventorySource();
      // Solid's same-turn refetch suppression returns undefined, not the
      // pending promise. The queue owns coalescing and freshness instead.
      const state = await refetchPluginInventorySession(false);
      const projection = pluginInventorySource() === owner && !pluginInventoryError() && state?.owner === owner ? state.projection : undefined;
      if (projection) pluginInstallCoordinator?.reconcileInventory();
      return projection;
    },
  });
  const refreshPluginSurfaceInventory = async (): Promise<boolean> => Boolean(await refetchPluginInventory());
  const synchronizePluginInventoryForMarket = (result: AppMarketCatalogResult, forceInventory = false): Promise<void> => {
    const requestedOwner = pluginInventorySource();
    const synchronize = async () => {
      if (!requestedOwner || pluginInventorySource() !== requestedOwner) return;
      if (!forceInventory && pluginMarketInventoryOwner === requestedOwner
        && (result.generation < pluginMarketInventoryGeneration
          || (result.generation === pluginMarketInventoryGeneration && !result.changed && !pluginInventoryError()))) return;
      const projection = await refetchPluginInventory();
      if (projection && pluginInventorySource() === requestedOwner) {
        pluginMarketInventoryOwner = requestedOwner;
        pluginMarketInventoryGeneration = result.generation;
      }
    };
    const run = pluginMarketInventorySyncLane.then(synchronize, synchronize);
    pluginMarketInventorySyncLane = run.then(
      () => undefined,
      (error) => {
        if (requestedOwner && pluginInventorySource() === requestedOwner && !pluginInventoryProjection()) {
          setPluginInventoryFailure({ owner: requestedOwner, error });
        }
      },
    );
    return run;
  };
  const synchronizeCachedPluginMarket = async (signal?: AbortSignal): Promise<void> => {
    try {
      const result = await pluginLifecycle.loadCachedMarketCatalog({ signal });
      if (!signal?.aborted) await synchronizePluginInventoryForMarket(result);
    } catch (error) {
      if (!signal?.aborted && pluginMarketInventoryGeneration < 0) await refetchPluginInventory();
      throw error;
    }
  };
  const refreshPluginMarket = (): Promise<void> => {
    if (pluginMarketRefreshPromise) return pluginMarketRefreshPromise;
    const refresh = (async () => {
      let result: AppMarketCatalogResult;
      try { result = await pluginLifecycle.refreshMarketCatalog(); }
      catch (error) {
        // Installed state is independently readable when the market is offline.
        await refetchPluginInventory();
        throw error;
      }
      // An explicit refresh must reread installed state even when the market
      // did not change; market generations do not version local installations.
      await synchronizePluginInventoryForMarket(result, true);
    })();
    let tracked: Promise<void>;
    tracked = refresh.finally(() => {
      if (pluginMarketRefreshPromise === tracked) pluginMarketRefreshPromise = undefined;
    });
    pluginMarketRefreshPromise = tracked;
    return tracked;
  };
  createEffect(() => {
    const owner = pluginInventorySource();
    if (!owner) {
      pluginMarketInventoryOwner = undefined;
      pluginMarketInventoryGeneration = -1;
      return;
    }
    const controller = new AbortController();
    let afterSeq = 0;
    void (async () => {
      while (!controller.signal.aborted) {
        try {
          await connectAppMarketEventStream({
            afterSeq,
            signal: controller.signal,
            onEvent: (event) => {
              afterSeq = Math.max(afterSeq, event.seq);
              if (event.state === 'ready') {
                void synchronizeCachedPluginMarket(controller.signal).catch((error) => {
                  if (!controller.signal.aborted && pluginInventorySource() === owner && !pluginInventoryProjection()) {
                    setPluginInventoryFailure({ owner, error });
                  }
                });
              }
            },
          });
        } catch (error) {
          if (controller.signal.aborted || isSessionEventAuthorizationError(error)) return;
        }
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 900);
          controller.signal.addEventListener('abort', () => {
            window.clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      }
    })();
    onCleanup(() => controller.abort('Plugin market owner changed'));
  });
  pluginInstallCoordinator = createAppInstallCoordinator({
    lifecycle: pluginLifecycle,
    refreshInventory: refetchPluginInventory,
    completeApprovedInstall: async (appInstanceID, inventory) => {
      if (!inventory.items.some((item) => item.appInstanceID === appInstanceID)) throw new Error('Installed plugin is missing from inventory');
      // Permissions remain independent user decisions after installation.
    },
  });
  let pluginRuntimeRecoveryClient: unknown = null;
  let pluginRuntimeRecoveryAbort: AbortController | undefined;
  const pluginRuntimeRecoveryRetries = new Map<string, {
    client: unknown;
    requestID: number;
    controller: AbortController;
  }>();
  let pluginRuntimeRecoveryRetryRequestID = 0;
  const cancelPluginRuntimeRecoveryRetries = (reason: string) => {
    for (const retry of pluginRuntimeRecoveryRetries.values()) retry.controller.abort(reason);
    pluginRuntimeRecoveryRetries.clear();
  };
  const [pluginRuntimeRecoveryRequest, setPluginRuntimeRecoveryRequest] = createSignal(0);
  createEffect(() => {
    pluginRuntimeRecoveryRequest();
    const connectedClient = protocol.status() === 'connected' ? protocol.session() : null;
    const sessionReady = !isLocalMode() || pluginSessionReady();
    if (!connectedClient || !sessionReady) {
      cancelPluginRuntimeRecoveryRetries('Plugin runtime session disconnected');
      pluginRuntimeRecoveryClient = null;
      pluginRuntimeRecoveryAbort?.abort('Plugin runtime session disconnected');
      pluginRuntimeRecoveryAbort = undefined;
      setPluginRecoveryFailure(undefined);
      setPluginRuntimeRecoveryComplete(false);
      setPluginRuntimeRecoveryObservations({});
      return;
    }
    if (!canAdmin()) {
      cancelPluginRuntimeRecoveryRetries('Plugin runtime recovery unavailable');
      pluginRuntimeRecoveryClient = null;
      pluginRuntimeRecoveryAbort?.abort('Plugin runtime recovery unavailable');
      setPluginRecoveryFailure(undefined);
      setPluginRuntimeRecoveryComplete(true);
      setPluginRuntimeRecoveryObservations({});
      return;
    }
    if (pluginRuntimeRecoveryClient === connectedClient) return;
    cancelPluginRuntimeRecoveryRetries('Plugin runtime recovery superseded');
    pluginRuntimeRecoveryClient = connectedClient;
    pluginRuntimeRecoveryAbort?.abort('Plugin runtime recovery superseded');
    const controller = new AbortController();
    pluginRuntimeRecoveryAbort = controller;
    setPluginRecoveryFailure(undefined);
    setPluginRuntimeRecoveryComplete(false);
    setPluginRuntimeRecoveryObservations({});
    void pluginLifecycle.recoverEnabled({ signal: controller.signal }).then((result) => {
      if (controller.signal.aborted || pluginRuntimeRecoveryClient !== connectedClient) return;
      const recoveryByInstanceID: Record<string, PluginRecoveryObservation> = {};
      for (const entry of result.results) recoveryByInstanceID[entry.plugin_instance_id] = presentPluginRecovery(entry);
      setPluginRuntimeRecoveryObservations(recoveryByInstanceID);
      setPluginRuntimeRecoveryComplete(true);
    }).catch((error: unknown) => {
      if (controller.signal.aborted || pluginRuntimeRecoveryClient !== connectedClient) return;
      setPluginRuntimeRecoveryComplete(true);
      setPluginRuntimeRecoveryObservations({});
      const unavailable = error instanceof PluginPlatformRequestError && error.errorCode === 'PLUGIN_RUNTIME_UNAVAILABLE';
      setPluginRecoveryFailure(unavailable
        ? { state: 'failed', reason: 'runtime_unavailable', action: 'retry' }
        : { state: 'failed', reason: 'unknown' });
    });
  });
  const retryPluginRuntimeRecovery = (appInstanceID?: string) => {
    if (protocol.status() !== 'connected' || (isLocalMode() && !pluginSessionReady())) return;
    if (!appInstanceID) {
      if (!pluginRuntimeRecoveryComplete() || pluginRecoveryFailure()?.action !== 'retry') return;
      cancelPluginRuntimeRecoveryRetries('Plugin runtime recovery superseded');
      pluginRuntimeRecoveryClient = null;
      setPluginRuntimeRecoveryComplete(false);
      setPluginRuntimeRecoveryRequest((request) => request + 1);
      return;
    }
    const connectedClient = protocol.status() === 'connected' ? protocol.session() : null;
    if (!connectedClient || (isLocalMode() && !pluginSessionReady())) return;
    const observation = pluginRuntimeRecoveryObservations()[appInstanceID];
    const currentIdentity = () => pluginInventoryProjection()?.items.find((item) => item.appInstanceID === appInstanceID)?.recoveryIdentity;
    const identity = currentIdentity();
    if (observation?.presentation.action !== 'retry' || !identity || !isPluginRecoveryCurrent(observation.result, identity)) return;
    const previousRetry = pluginRuntimeRecoveryRetries.get(appInstanceID);
    previousRetry?.controller.abort('Plugin runtime recovery retry superseded');
    const controller = new AbortController();
    const requestID = ++pluginRuntimeRecoveryRetryRequestID;
    pluginRuntimeRecoveryRetries.set(appInstanceID, { client: connectedClient, requestID, controller });
    setPluginRuntimeRecoveryObservations((current) => ({
      ...current,
      [appInstanceID]: { result: observation.result, presentation: { state: 'recovering' } },
    }));
    const isCurrentRetry = () => (
      !controller.signal.aborted
      && pluginRuntimeRecoveryRetries.get(appInstanceID)?.requestID === requestID
      && pluginRuntimeRecoveryRetries.get(appInstanceID)?.client === connectedClient
      && pluginRuntimeRecoveryClient === connectedClient
      && protocol.status() === 'connected'
      && protocol.session() === connectedClient
      && (!isLocalMode() || pluginSessionReady())
      && Boolean(currentIdentity() && isPluginRecoveryCurrent(observation.result, currentIdentity()!))
    );
    void pluginLifecycle.retryRecovery(appInstanceID, { signal: controller.signal }).then((result) => {
      if (!isCurrentRetry()) return;
      const identity = currentIdentity();
      if (!identity || !isPluginRecoveryCurrent(result, identity)) {
        setPluginRuntimeRecoveryObservations((current) => {
          const next = { ...current };
          delete next[appInstanceID];
          return next;
        });
        return;
      }
      setPluginRuntimeRecoveryObservations((current) => ({
        ...current,
        [appInstanceID]: presentPluginRecovery(result),
      }));
    }).catch((error: unknown) => {
      if (!isCurrentRetry()) return;
      setPluginRuntimeRecoveryObservations((current) => ({
        ...current,
        [appInstanceID]: { result: observation.result, presentation: { ...observation.presentation, state: 'failed', error: getErrorMessage(error) } },
      }));
    }).finally(() => {
      if (pluginRuntimeRecoveryRetries.get(appInstanceID)?.requestID === requestID) {
        pluginRuntimeRecoveryRetries.delete(appInstanceID);
      }
    });
  };
  onCleanup(() => {
    cancelPluginRuntimeRecoveryRetries('Plugin runtime recovery disposed');
    pluginRuntimeRecoveryAbort?.abort('Plugin runtime recovery disposed');
  });
  let pluginInstallResumeEligible = false;
  createEffect(() => {
    pluginInventorySource();
    pluginInstallCoordinator?.reset();
    pluginInstallResumeEligible = false;
  });
  createEffect(() => {
    const eligible = protocol.status() === 'connected'
      && canAdmin()
      && (!isLocalMode() || pluginSessionReady())
      && pluginRuntimeRecoveryComplete()
      && Boolean(pluginInventoryProjection());
    if (!eligible) {
      pluginInstallResumeEligible = false;
      return;
    }
    if (pluginInstallResumeEligible) return;
    pluginInstallResumeEligible = true;
    void pluginInstallCoordinator?.resume().catch(() => { pluginInstallResumeEligible = false; });
  });
  createEffect(() => {
    if (!pluginInventorySource()) {
      pluginInventoryAbort?.abort('Plugin inventory session unavailable');
      setPluginInventoryFailure(null);
    }
  });

  let pluginSurfaceOwner: object | undefined;
  createEffect(() => {
    const owner = pluginInventorySource();
    if (!owner || owner === pluginSurfaceOwner) return;
    pluginSurfaceOwner = owner;
    pluginSurfaceReconciliations.clear();
    setPluginSurfacePhases({});
  });

  const pluginPanelModel = createMemo(() => {
    const error = pluginInventoryError();
    const message = error instanceof PluginPlatformRequestError && error.errorCode === 'PLUGIN_RUNTIME_UNAVAILABLE'
      ? i18n.t('uiCopy.app.servicesUnavailable')
      : error ? getErrorMessage(error) : undefined;
    return buildAppPanelModel(pluginInventoryProjection() ?? { items: [] }, message, {
      canOpenSurfaces: canOpenPluginSurfaces(),
      loading: pluginInventoryInitialPending(),
    });
  });
  const pluginDockItems = createMemo<readonly WorkbenchHostDockItem[]>(() => pluginPlacementPins().workbenchInventoryKeys
    .map((inventoryKey) => pluginPanelModel().tiles.find((tile) => tile.kind === 'app' && tile.item.inventoryKey === inventoryKey))
    .filter((tile): tile is Extract<AppPanelModel['tiles'][number], { kind: 'app' }> => (
      tile?.kind === 'app' && tile.action === 'open_surface' && Boolean(tile.item.defaultLaunchTarget)
    ))
    .map((tile) => ({
      id: tile.item.inventoryKey,
      label: tile.item.displayName,
      icon: (iconProps) => <AppIcon item={tile.item} size="dock" class={iconProps.class} />,
      dockPlacement: 'after-components',
      active: false,
      onContextMenu: (request) => setPluginPinMenu({
        placement: 'workbench',
        inventoryKey: tile.item.inventoryKey,
        request,
      }),
      onActivate: () => tile.item.defaultLaunchTarget && void openPluginSurface({ ...tile.item.defaultLaunchTarget }).catch(reportPluginNavigationFailure),
      canvasPlacement: tile.item.defaultLaunchTarget ? {
        widgetType: 'redeven.app',
        onDrop: (placement: WorkbenchCanvasWidgetPlacement) => void openPluginSurface(
          { ...tile.item.defaultLaunchTarget! },
          { workbenchPlacement: placement },
        ).catch(reportPluginNavigationFailure),
      } : undefined,
    })));
  const installedPinDirectory = createMemo(() => {
    if (accessGateVisible() || !canOpenPluginSurfaces() || pluginInventoryError()) return undefined;
    const projection = pluginInventoryProjection();
    return projection && new Map(projection.items.filter(item => item.appInstanceID).map(item => [item.inventoryKey, item]));
  });
  createEffect(() => {
    const key = pluginDockPinsKey(), directory = installedPinDirectory();
    if (!key || !directory) return;
    const missing = pluginPlacementPins().activityInventoryKeys.filter(id => !directory.has(id));
    const previous = missingActivityPins();
    if (missing.length === previous.length && missing.every((id, index) => id === previous[index])) return;
    setMissingActivityPins(missing);
    saveMissingActivityPins(key, missing);
  });
  const pluginPinMenuItem = createMemo(() => installedPinDirectory()?.get(pluginPinMenu()?.inventoryKey ?? ''));
  const pinnedActivityPluginTiles = createMemo(() => pluginPlacementPins().activityInventoryKeys
    .map((inventoryKey) => pluginPanelModel().tiles.find((tile) => (
      tile.kind === 'app' && tile.item.inventoryKey === inventoryKey
    )))
    .filter((tile): tile is Extract<AppPanelModel['tiles'][number], { kind: 'app' }> => (
      tile?.kind === 'app' && tile.action === 'open_surface' && Boolean(tile.item.defaultLaunchTarget)
    )));
  const activityPluginContributions = createMemo<readonly FloeComponent[]>(() => (
    pinnedActivityPluginTiles().map((tile, index) => {
      const inventoryKey = tile.item.inventoryKey;
      const runtime = ensureActivityPluginPageRuntime(inventoryKey);
      return {
        id: pluginActivityComponentID(inventoryKey),
        name: tile.item.displayName,
        icon: (iconProps) => <AppIcon item={tile.item} size="dock" class={iconProps.class} />,
        component: runtime.component,
        sidebar: {
          order: 102 + index,
          fullScreen: true,
          hiddenOnMobile: true,
          collapseBehavior: 'preserve',
        },
        onUnmount: () => retireActivityPluginPage(inventoryKey),
      } satisfies FloeComponent;
    })
  ));

  if (initialPluginDraft && !standalone) {
    const url = new URL(window.location.href);
    url.searchParams.set('app_draft', initialPluginDraft);
    window.history.replaceState(window.history.state, '', url);
    pluginNavigation.visit({ kind: 'creation', draftID: initialPluginDraft });
  }
  const [pluginCreationOpen, setPluginCreationOpen] = createSignal(Boolean(initialPluginDraft));
  const pluginPageOpen = () => pluginCenterOpen() || pluginCreationOpen();
  const pluginActivityForeground = () => viewMode() === 'activity' && pluginPageOpen();
  const syncActivitySelection = () => {
    const nextTab = pluginActivityForeground() ? 'apps' : workspaceActivityTab();
    if (untrack(layout.sidebarActiveTab) !== nextTab) layout.setSidebarActiveTab(nextTab, { openSidebar: false });
  };
  createRenderEffect(syncActivitySelection);
  const [pluginPagesVisited, setPluginPagesVisited] = createSignal(pluginPageOpen());
  createEffect(() => { if (pluginPageOpen()) setPluginPagesVisited(true); });
  const workbenchPluginFocusBlocked = () => settingsSession.present() || pluginPageOpen();
  const [pluginCreationProjectID, setPluginCreationProjectID] = createSignal(initialPluginDraft || 'new');
  const [pluginCreationReference, setPluginCreationReference] = createSignal<FlowerThreadReference>();
  const [pluginCreationURL, setPluginCreationURL] = createSignal(window.location.href);
  const pluginCreationOwner = createMemo(() => pluginCreationOpen() ? new URL(pluginCreationURL()).searchParams.get('app_draft') : null);
  const pluginAsk = createFlowerAskPage(), tessivenAsk = createFlowerAskPage(), automationAsk = createFlowerAskPage();
  const pageAsk = () => {
    if (standalone) return standaloneTessiven ? tessivenAsk : undefined;
    if (pluginPageOpen()) return pluginCreationOpen() && pluginCreationProjectID() !== 'library' ? pluginAsk : undefined;
    if (viewMode() !== 'activity') return undefined;
    return workspaceActivityTab() === ENV_TESSIVEN_ACTIVITY_ID ? tessivenAsk : workspaceActivityTab() === 'automation' ? automationAsk : undefined;
  };
  const globalPluginPage = () => pluginCenterOpen() ? 'center' : pluginCreationOpen() ? `creation:${pluginCreationOwner()}`
    : viewMode() === 'activity' && workspaceActivityTab().startsWith(PLUGIN_ACTIVITY_COMPONENT_PREFIX) ? workspaceActivityTab() : undefined;
  const unavailableAsk: FlowerAskOwner = { disabled: true, prepare: () => () => {} };
  const foregroundAskOwner = (target?: Element | null) => {
    if (settingsSession.present() || target?.closest('[data-redeven-app-activity-window], #redeven-activity-flower-product')) return undefined;
    if ((!target || target === document.body || target.closest('.flower-island')) && visiblePluginWindows().length) return undefined;
    if (target && flowerContextSources.captureTarget(target)?.value.file) return undefined;
    const page = pageAsk();
    return page ? page.read() ?? unavailableAsk : undefined;
  };
  let pluginCreationNavigate: ((commit: () => unknown) => Promise<boolean>) | undefined;
  let pluginCreationSaveForRestart: (() => Promise<string | undefined>) | undefined;
  const [pluginPageBoundsHost, setPluginPageBoundsHost] = createSignal<HTMLElement>();
  let pluginHistoryPending = false;
  let pluginHistoryTarget = { url: pluginCreationURL(), state: window.history.state };
  const navigatePluginCreation = (id: string | undefined, replace = false, reference?: FlowerThreadReference) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('app_draft', id); else url.searchParams.delete('app_draft');
    window.history[replace ? 'replaceState' : 'pushState'](window.history.state, '', url);
    batch(() => {
      setPluginCreationURL(url.href);
      if (!replace) {
        setPluginCreationReference(reference);
        setPluginCreationProjectID(id || 'new');
      }
      setPluginCreationOpen(Boolean(id));
      if (id) pluginNavigation.visit({ kind: 'creation', draftID: id }); else pluginNavigation.leave();
    });
  };
  const syncPluginCreationNavigation = () => {
    pluginHistoryTarget = { url: window.location.href, state: window.history.state };
    if (pluginHistoryPending) return;
    const commit = () => {
      const { url, state } = pluginHistoryTarget;
      const id = new URL(url).searchParams.get('app_draft');
      window.history.replaceState(state, '', url);
      if (id !== pluginCreationOwner()) setPluginCreationReference(undefined);
      setPluginCreationURL(url);
      setPluginCreationProjectID(id || 'new');
      setPluginCreationOpen(Boolean(id));
      if (id) {
        setPluginCenterOpen(false);
        pluginNavigation.visit({ kind: 'creation', draftID: id });
      } else if (!pluginCenterOpen()) pluginNavigation.leave();
    };
    if (!pluginCreationOpen() || !pluginCreationNavigate
      || new URL(pluginHistoryTarget.url).searchParams.get('app_draft') === new URL(pluginCreationURL()).searchParams.get('app_draft')) {
      commit();
      return;
    }
    pluginHistoryPending = true;
    void pluginCreationNavigate(commit).then(committed => {
      if (!committed) window.history.pushState(window.history.state, '', pluginCreationURL());
    }).finally(() => { pluginHistoryPending = false; });
  };
  window.addEventListener('popstate', syncPluginCreationNavigation);
  onCleanup(() => window.removeEventListener('popstate', syncPluginCreationNavigation));
  const openPluginDraft = (id: string, reference?: FlowerThreadReference) => {
    const commit = () => { navigatePluginCreation(id, false, reference); setPluginCenterOpen(false); settingsSession.close(); updatePluginPanel({ open: false }); };
    if (pluginCreationOpen() && pluginCreationNavigate && id !== pluginCreationOwner()) {
      void pluginCreationNavigate(commit).catch(reportPluginNavigationFailure);
    } else commit();
  };
  const openPluginCreation = (reference?: FlowerThreadReference) => {
    if (!reference) { openPluginDraft('new'); return; }
    void appDraftForThread(reference.threadID).then(draft => openPluginDraft(draft.id)).catch(error => {
      if (error instanceof LocalApiError && error.status === 404) openPluginDraft('new', reference);
      else notify.error(i18n.t('uiCopy.app.creationTitle'), String(error));
    });
  };
  const leavePluginCreation = async (commit: () => unknown): Promise<boolean> => {
    const leave = () => batch(() => { navigatePluginCreation(undefined); return commit(); });
    try {
      if (pluginCreationNavigate) return await pluginCreationNavigate(leave);
      await leave();
      return true;
    } catch (error) { reportPluginNavigationFailure(error); return false; }
  };
  const backFromPluginHistory = () => { navigatePluginCreation(undefined); void openPluginCenter(); };
  const studioThreadReference = createMemo(() => {
    const source = pluginCreationReference();
    return source && { source, remove: () => setPluginCreationReference(undefined),
      open: () => void leavePluginCreation(() => openFlowerConversation(source.threadID)) };
  });
  const pluginSurfaceFailure = () => new Error(i18n.t('uiCopy.app.surfaceFailed'));
  const renderPluginCreation = () => <Show when={pluginCreationProjectID()} keyed>{id => <Show when={id !== 'library'} fallback={<AppDraftLibrary shellNavigation onBack={backFromPluginHistory} onOpen={openPluginDraft} />}>
    <AppCreationPage registerAsk={pluginAsk.register} owner={pluginInventorySource()} project={pluginCreationOpen() ? pluginCreationOwner() : undefined}
      refresh={refetchPluginInventory} reconcile={instance => pluginSurfaceReconciliations.get(instance)?.()} command={handlePluginCenterCommand}
      launch={(target, project) => openPluginSurface(target, { windowOwner: { kind: 'creation', id: project } })}
      details={instance => void openPluginCenter(`instance:${instance}`).catch(reportPluginNavigationFailure)}
      shellNavigation canManage={canAdmin()} draftCoordinator={flowerDraftCoordinator} draftID={id} visible={pluginCreationOpen()} centerEntry={localRuntime()?.web_entry === 'center-v1'}
      threadReference={studioThreadReference()}
      onBack={() => navigatePluginCreation('library')} onSaved={saved => navigatePluginCreation(saved, true)}
      onNavigationReady={navigate => { pluginCreationNavigate = navigate; }}
      onRestartReady={save => { pluginCreationSaveForRestart = save; }}
      installedItems={pluginInventoryProjection()?.items}
      renderFlower={options => <EnvAIPage draftCoordinator={flowerDraftCoordinator} embeddedConversation={options.embeddedConversation}
        prepareTurnRoute={options.prepareTurnRoute} presentation="full" engaged={pluginCreationOpen()} transcriptVisible={options.transcriptVisible && !settingsSession.present()}
        focusRequestScope="workbench" onOpenPluginCreation={openPluginCreation} />}
    />
  </Show>}</Show>;
  const [pluginWidgetCounts, setPluginWidgetCounts] = createSignal<Record<string, number>>({});
  const refreshPluginWidgetCounts = async () => {
    const { getWorkbenchLayoutSnapshot } = await import('./services/workbenchLayoutApi');
    const snapshot = await getWorkbenchLayoutSnapshot();
    const counts: Record<string, number> = {};
    for (const entry of snapshot.widget_states) {
      if (entry.state.kind === 'app') counts[entry.state.app_instance_id] = (counts[entry.state.app_instance_id] ?? 0) + 1;
    }
    setPluginWidgetCounts(counts);
  };
  const openPluginCenter = async (selectedInventoryKey?: string, entryAction?: 'market' | 'install') => {
    void refreshPluginWidgetCounts().catch(reportPluginNavigationFailure);
    // IMPORTANT: Plugin Center owns catalog and lifecycle workflows. It remains
    // an independent destination reached from the plugin switcher; only exact
    // connection configuration belongs to the unified Settings dialog.
    updatePluginPanel({ open: false });
    const enter = () => {
      batch(() => {
        setPluginCenterSelectedInventoryKey(selectedInventoryKey);
        const id = setPluginCenterFocusRequest(request => request + 1);
        setPluginCenterEntryRequest(entryAction ? { id, action: entryAction } : undefined);
      });
      settingsSession.close();
      setPluginCenterVisited(true);
      setPluginCenterOpen(true);
      pluginNavigation.visit({ kind: 'center' });
    };
    if (pluginCreationOpen()) await leavePluginCreation(enter); else enter();
  };
  const closePluginCenter = () => {
    if (pluginCenterOpen()) pluginNavigation.leave();
    setPluginCenterOpen(false);
  };
  const openPlugins = () => {
    updatePluginPanel({ open: false });
    if (pluginPageOpen()) return;
    const destination = pluginNavigation.read().destination;
    if (destination.kind === 'creation') openPluginDraft(destination.draftID);
    else void openPluginCenter().catch(reportPluginNavigationFailure);
  };
  const workbenchDockActions = createMemo<readonly WorkbenchDockAction[]>(() => {
    const actions: WorkbenchDockAction[] = [];
    if (isLocalMode()) {
      actions.push({
        id: ENV_TESSIVEN_ACTIVITY_ID,
        dockPlacement: 'after-components',
        label: i18n.t('shell.tessivenLabel'),
        icon: TessivenWorkbenchIcon,
        active: false,
        onActivate: () => openTessivenWindow(),
      });
    }
    actions.push({
      id: 'apps',
      dockPlacement: 'after-components',
      label: i18n.t('uiCopy.app.panelTitle'),
      icon: PluginsWorkbenchIcon,
      active: pluginPageOpen(),
      buttonRef: button => bindPluginEntry('workbench', button),
      onActivate: () => openPlugins(),
    });
    return actions;
  });
  const restorePluginEntryFocus = () => {
    queueMicrotask(() => {
      const trigger = layout.isMobile() ? pluginsPanelTrigger() : pluginEntryBindings.get(viewMode())?.button;
      const target = trigger?.isConnected && trigger.getClientRects().length && !trigger.closest('[inert], [aria-hidden="true"]')
        ? trigger : activeContentHost();
      target?.focus({ preventScroll: true });
    });
  };
  const navigatePluginPage = async (destination: 'workspace' | 'center' | 'history'): Promise<boolean> => {
    const commit = () => {
      if (destination === 'workspace') {
        closePluginCenter();
        restorePluginEntryFocus();
      } else if (destination === 'center') {
        void openPluginCenter();
      } else {
        navigatePluginCreation('library');
        setPluginCenterOpen(false);
      }
    };
    if (pluginCreationOpen()) {
      if (destination !== 'history') return leavePluginCreation(commit);
      try {
        if (pluginCreationNavigate) return await pluginCreationNavigate(commit);
      } catch (error) { reportPluginNavigationFailure(error); return false; }
    }
    commit();
    return true;
  };

  const pluginSurfaceTargetKey = (target: AppSurfaceLaunchTarget) => (
    `${target.appInstanceID}\u0000${target.surfaceID}`
  );

  const resolveCurrentPluginSurfaceTarget = (
    target: AppSurfaceLaunchTarget,
  ): AppSurfaceLaunchTarget | null => {
    const inventoryItem = pluginInventoryProjection()?.items.find((item) => (
      item.appInstanceID === target.appInstanceID
    ));
    const currentTarget = inventoryItem?.launchTargets?.find((candidate) => candidate.surfaceID === target.surfaceID)
      ?? (inventoryItem?.defaultLaunchTarget?.surfaceID === target.surfaceID ? inventoryItem.defaultLaunchTarget : undefined);
    const phase = pluginSurfacePhases()[target.appInstanceID];
    if (
      !canOpenPluginSurfaces()
      || pluginSessionRetired()
      || phase === 'pending'
      || phase === 'refreshing'
      || phase === 'unknown'
      || !currentTarget
      || inventoryItem?.appID !== target.appID
      || currentTarget.surfaceID !== target.surfaceID
    ) {
      return null;
    }
    return {
      ...currentTarget,
    };
  };

  const enableCurrentPluginSurface = async (target: AppSurfaceLaunchTarget): Promise<void> => {
    const owner = pluginInventorySource();
    const projection = await refetchPluginInventory();
    if (!owner || pluginInventorySource() !== owner || !projection || !canAdmin()) return;
    const item = projection.items.find((entry) => entry.appInstanceID === target.appInstanceID && entry.appID === target.appID);
    if (item?.lifecycleState !== 'disabled' || item.managementRevision === undefined) return;
    await handlePluginCenterCommand({ type: 'enable', appInstanceID: item.appInstanceID!,
      expectedManagementRevision: item.managementRevision }, new AbortController().signal);
  };

  const resolvePluginSurface = (target: AppSurfaceLaunchTarget): AppSurfaceResolution => {
    const id = target.appInstanceID;
    const item = pluginInventoryProjection()?.items.find((entry) => entry.appInstanceID === id && entry.appID === target.appID);
    const phase = pluginSurfacePhases()[id];
    const generation = pluginSurfaceGenerations()[id] ?? 0;
    const currentTarget = resolveCurrentPluginSurfaceTarget(target);
    const details = { label: 'details' as const, run: () => void openPluginCenter(`instance:${id}`).catch(reportPluginNavigationFailure) };
    if (pluginSessionRetired()) return { target: null, generation, status: 'unknown',
      action: { label: 'reload', run: () => reloadCurrentPage(window) } };
    if (phase === 'unknown' || phase === 'refreshing') return { target: null, generation, status: phase === 'unknown' ? 'unknown' : 'loading',
      action: { label: 'retry', run: () => void pluginSurfaceReconciliations.get(id)?.().catch(reportPluginNavigationFailure) } };
    if (pluginRecoveryFailure()) return { target: null, generation, status: 'runtimeFailed', action: details };
    if (!canOpenPluginSurfaces()) return { target: null, generation, status: 'loading' };
    if (phase === 'pending') return { target: currentTarget, generation, status: 'pending' };
    if (item?.runtimeRecovery?.state === 'recovering') return { target: null, generation, status: 'loading' };
    if (item?.runtimeRecovery?.state === 'failed') return { target: null, generation, status: 'runtimeFailed',
      action: canAdmin() && item.runtimeRecovery.action === 'retry' ? { label: 'retry', run: () => retryPluginRuntimeRecovery(id) } : details };
    if (item?.lifecycleState === 'disabled') return { target: null, generation, status: 'disabled', action: canAdmin()
      ? { label: 'enable', run: () => void enableCurrentPluginSurface(target).catch(reportPluginNavigationFailure) }
      : undefined };
    if (item?.authorization?.permissions.some((permission) => permission.blockedToOpen)) return { target: null, generation, status: 'permission', action: canAdmin() ? { ...details, label: 'permissions' } : undefined };
    if (item?.declaredSurfaceIDs && !item.declaredSurfaceIDs.includes(target.surfaceID)) return { target: null, generation, status: 'surfaceMissing', action: details };
    if (!item || (pluginInventoryError() && !currentTarget)) return { target: null, generation, status: pluginInventoryInitialPending() ? 'loading' : 'unavailable',
      action: { label: 'retry', run: () => void refetchPluginInventory() } };
    if (!currentTarget) return { target: null, generation, status: 'unavailable', action: details };
    return { target: currentTarget, generation, status: 'ready' };
  };

  const activatePluginSurfaceWindow = (instanceID: string) => {
    setActivityPluginWindows((windows) => bringActivityAppWindowToFront(windows, instanceID));
  };

  const requestPluginWindowFocus = (instanceID: string) => {
    activatePluginSurfaceWindow(instanceID);
    setActivityPluginFocusRequests(requests => ({ ...requests, [instanceID]: (requests[instanceID] ?? 0) + 1 }));
  };

  const closePluginSurfaceWindow = (instanceID: string) => {
    activityPluginCloseRequests.delete(instanceID);
    setActivityPluginWindows((windows) => windows.filter((window) => window.instanceID !== instanceID));
  };

  const resolveWorkbenchPluginSurfaceController = async (): Promise<WorkbenchPluginSurfaceController> => {
    const deadline = Date.now() + 5_000;
    while (!workbenchPluginSurfaceController && Date.now() < deadline) {
      await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 20));
    }
    if (!workbenchPluginSurfaceController) throw pluginSurfaceFailure();
    return workbenchPluginSurfaceController;
  };

  const requestWorkbenchPluginFocus = (
    controller: WorkbenchPluginSurfaceController, target: AppSurfaceLaunchTarget, owner: object | false,
  ) => {
    // Focus only while the admitted widget still owns the foreground. Placement
    // completion cannot dismiss or steal focus from a later page or modal.
    queueMicrotask(() => {
      if (viewMode() === 'workbench' && !workbenchPluginFocusBlocked()
        && pluginInventorySource() === owner && canOpenPluginSurfaces()
        && workbenchPluginSurfaceController === controller
        && resolveCurrentPluginSurfaceTarget(target)?.expectedManagementRevision === target.expectedManagementRevision) {
        controller.focus(target);
      }
    });
  };

  type PluginSurfaceOpenOptions = Readonly<{
    workbenchPlacement?: WorkbenchCanvasWidgetPlacement;
    windowOwner?: PluginWindowOwner;
  }>;

  const activityPluginLocation = createMemo(() => ({ mode: viewMode(), tab: workspaceActivityTab() }));
  let latestActivityPluginNavigation = 0;
  const captureActivityPluginNavigation = () => {
    const location = activityPluginLocation();
    const request = ++latestActivityPluginNavigation;
    // Only the latest click may navigate after a pending placement settles.
    // Derived location identity also detects leaving and returning to a page.
    return () => request === latestActivityPluginNavigation && activityPluginLocation() === location;
  };

  const performOpenPluginSurface = async (
    target: AppSurfaceLaunchTarget,
    options: PluginSurfaceOpenOptions,
    mode: EnvViewMode,
    returnFocus: HTMLElement | null,
    stillCurrent: () => boolean,
  ) => {
    const windowOwner = options.windowOwner;
    const creationIsCurrent = () => windowOwner?.kind !== 'creation' || windowOwner.id === pluginCreationOwner();
    if (pluginSessionRetired() || !creationIsCurrent()) throw pluginSurfaceFailure();
    const currentTarget = resolveCurrentPluginSurfaceTarget(target);
    if (
      !currentTarget
      || currentTarget.expectedManagementRevision !== target.expectedManagementRevision
    ) {
      throw pluginSurfaceFailure();
    }
    if (mode === 'workbench' && !windowOwner) {
      const owner = pluginInventorySource();
      const controller = await resolveWorkbenchPluginSurfaceController();
      if (options.workbenchPlacement) {
        await controller.open(currentTarget, options.workbenchPlacement);
      } else {
        await controller.open(currentTarget);
      }
      updatePluginPanel({ open: false });
      if (viewMode() === mode && !workbenchPluginFocusBlocked()) requestWorkbenchPluginFocus(controller, currentTarget, owner);
      return;
    }
    const targetKey = pluginSurfaceTargetKey(currentTarget);
    // Placement follows the user's pin preference, even before its first open.
    // Center/creation continue to own independent windows for their workflows.
    if (!windowOwner) {
      const pinned = pinnedActivityPluginTiles().find(tile => tile.item.defaultLaunchTarget
        && pluginSurfaceTargetKey(tile.item.defaultLaunchTarget) === targetKey);
      if (pinned) return performOpenPinnedActivityPlugin(pinned.item.inventoryKey, currentTarget, stillCurrent);
    }
    const existingWindow = activityPluginWindows().find((window) => window.targetKey === targetKey
      && window.owner?.kind === windowOwner?.kind
      && (window.owner?.kind !== 'creation' || windowOwner?.kind === 'creation' && window.owner.id === windowOwner.id));
    if (!existingWindow && activityPluginWindows().length >= MAX_ACTIVITY_PLUGIN_WINDOWS) {
      const leastRecentlyActive = activityPluginWindows()[0];
      await activityPluginCloseRequests.get(leastRecentlyActive.instanceID)?.();
      if (activityPluginWindows().includes(leastRecentlyActive)) throw new Error(i18n.t('uiCopy.app.surfaceCleanupFailed'));
      if (!creationIsCurrent()) throw pluginSurfaceFailure();
    }
    const instanceID = existingWindow?.instanceID ?? `activity_plugin_surface_${++nextActivityPluginWindowID}`;
    if (existingWindow) {
      existingWindow.setTarget(currentTarget);
    } else {
      const [target, setTarget] = createSignal(currentTarget);
      setActivityPluginWindows(windows => [...windows, { instanceID, targetKey, target, setTarget, owner: windowOwner, returnFocus }]);
    }
    // Placement cannot dismiss its owning page or a subsequently opened modal.
    // Settings retains isolation through exit; the window waits for visibility.
    requestPluginWindowFocus(instanceID);
    updatePluginPanel({ open: false });
  };

  let pluginPlacementTail: Promise<unknown> = Promise.resolve();
  const serializePluginPlacementOperation = <T,>(operation: () => Promise<T>): Promise<T> => {
    const next = pluginPlacementTail.then(
      operation,
      operation,
    );
    pluginPlacementTail = next.catch(() => undefined);
    return next;
  };
  const openPluginSurface = (
    target: AppSurfaceLaunchTarget,
    options: PluginSurfaceOpenOptions = {},
  ): Promise<void> => {
    const mode = viewMode();
    const currentNavigation = captureActivityPluginNavigation();
    // Capture before admission makes the mobile page inert and drops its focus.
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Capture the page owner before queueing. Completion never navigates away
    // from Center, creation, or a destination chosen while placement was pending.
    const creationID = pluginCreationOwner();
    const placement: PluginSurfaceOpenOptions = { ...options, windowOwner: options.windowOwner
      ?? (creationID ? { kind: 'creation', id: creationID } : pluginCenterOpen() ? { kind: 'center' } : undefined) };
    const stillCurrent = () => currentNavigation() && !workbenchPluginFocusBlocked();
    return serializePluginPlacementOperation(() => performOpenPluginSurface(target, placement, mode, returnFocus, stillCurrent));
  };
  const performOpenPinnedActivityPlugin = async (
    inventoryKey: string, restoredTarget?: AppSurfaceLaunchTarget, stillCurrent: () => boolean = () => true,
  ): Promise<void> => {
    if (!stillCurrent()) return;
    const tile = pluginPanelModel().tiles.find((candidate) => (
      candidate.kind === 'app'
      && candidate.item.inventoryKey === inventoryKey
      && candidate.action === 'open_surface'
      && candidate.item.defaultLaunchTarget
    ));
    if (!tile || tile.kind !== 'app' || !tile.item.defaultLaunchTarget) {
      throw pluginSurfaceFailure();
    }
    const requestedTarget = { ...(restoredTarget ?? tile.item.defaultLaunchTarget) };
    const currentTarget = resolveCurrentPluginSurfaceTarget(requestedTarget);
    if (!currentTarget || currentTarget.expectedManagementRevision !== requestedTarget.expectedManagementRevision) throw pluginSurfaceFailure();

    updatePluginPanel({ open: false });
    const runtime = ensureActivityPluginPageRuntime(inventoryKey);
    const mountedTarget = runtime.target();
    if (mountedTarget && pluginSurfaceTargetKey(mountedTarget) !== pluginSurfaceTargetKey(currentTarget)) {
      await retireActivityPluginPage(inventoryKey);
    }
    if (!stillCurrent()) return;
    if (!runtime.target()) runtime.setTarget({ ...currentTarget });

    if (viewMode() === 'activity') setWorkspaceActivityTab(pluginActivityComponentID(inventoryKey));
  };
  const openPinnedActivityPlugin = async (inventoryKey: string): Promise<void> => {
    if (pluginCreationOpen()) {
      leavePluginCreation(() => openPinnedActivityPlugin(inventoryKey).catch(reportPluginNavigationFailure));
      return;
    }
    // Only the explicit navigation leaves Center, at the click. Restoration or
    // queued completion must not dismiss a page the user opened in the meantime.
    closePluginCenter();
    setPluginCenterSelectedInventoryKey(undefined);
    const currentNavigation = captureActivityPluginNavigation();
    const stillCurrent = () => currentNavigation() && viewMode() === 'activity' && !settingsSession.present() && !pluginCreationOpen();
    return serializePluginPlacementOperation(() => performOpenPinnedActivityPlugin(inventoryKey, undefined, stillCurrent));
  };

  const performPluginCenterManagementCommand = async (
    command: Exclude<AppLifecycleCommand, { type: 'open_surface' }>,
    signal: AbortSignal,
  ) => {
    const owner = pluginInventorySource();
    const id = command.appInstanceID;
    setPluginSurfacePhase(id, 'pending');
    let mutationError: unknown;
    try { await pluginLifecycle.execute(command, { signal }); } catch (error) { mutationError = error; }
    if (pluginInventorySource() !== owner) throw mutationError ?? new Error(i18n.t('uiCopy.app.continuity.loading'));
    const outcome = mutationError === undefined ? 'committed' : pluginMutationOutcome(mutationError);
    if (outcome === 'committed' || outcome === 'unknown') {
      // The SDK already revoked/disposed affected leases. Retire the local
      // registry before reactive presentation can release their containers.
      await pluginSurfaceCoordinator.invalidatePlugin(id);
      setPluginSurfacePhase(id, outcome === 'unknown' ? 'unknown' : 'refreshing');
      renewPluginSurfaces(id);
    }
    await consumePluginUnknownOutcomeCleanup();
    const reconcile = async () => {
      if (pluginInventorySource() !== owner) throw new Error(i18n.t('uiCopy.app.continuity.loading'));
      const projection = await refetchPluginInventory();
      if (pluginInventorySource() !== owner) throw new Error(i18n.t('uiCopy.app.continuity.loading'));
      if (!projection) throw new Error(i18n.t('uiCopy.app.continuity.unavailable'));
      const item = projection.items.find((entry) => entry.appInstanceID === id);
      const confirmed = outcome !== 'unknown'
        || (command.type === 'uninstall' && !item)
        || (item?.managementRevision ?? 0) > command.expectedManagementRevision
        || (command.type === 'enable' && Boolean(item?.defaultLaunchTarget))
        || (command.type === 'disable' && item?.lifecycleState === 'disabled')
        || (('expectedRevokeEpoch' in command) && (item?.authorization?.revisions.revokeEpoch ?? 0) > command.expectedRevokeEpoch)
        || (('expectedPolicyRevision' in command) && (item?.authorization?.revisions.policyRevision ?? 0) > command.expectedPolicyRevision);
      if (command.type === 'uninstall' && outcome === 'committed' && item) throw new Error(i18n.t('uiCopy.app.continuity.unknown'));
      if (!confirmed) throw new Error(i18n.t('uiCopy.app.continuity.unknown'));
      if (command.type === 'uninstall' && !item && (outcome === 'committed' || outcome === 'unknown')) {
        const { removeWorkbenchAppWidgets } = await import('./services/workbenchLayoutApi');
        await removeWorkbenchAppWidgets(id);
        await retireActivityPluginPages(id);
        setActivityPluginWindows((windows) => windows.filter((window) => window.target().appInstanceID !== id));
        await refreshPluginWidgetCounts();
      }
      pluginSurfaceReconciliations.delete(id);
      setPluginSurfacePhase(id);
    };
    pluginSurfaceReconciliations.set(id, reconcile);
    try { await reconcile(); } catch (error) {
      if (outcome !== 'committed' && outcome !== 'unknown') setPluginSurfacePhase(id);
      if (!mutationError) throw error;
    }
    if (mutationError) throw mutationError;
  };

  const handlePluginCenterCommand = (
    command: AppLifecycleCommand,
    signal: AbortSignal,
  ): Promise<void> => {
    if (command.type === 'open_surface') {
      return openPluginSurface({
        appID: command.appID,
        appInstanceID: command.appInstanceID,
        surfaceID: command.surfaceID,
        expectedManagementRevision: command.expectedManagementRevision,
      }, { windowOwner: { kind: 'center' } });
    }
    return serializePluginPlacementOperation(async () => {
      await performPluginCenterManagementCommand(command, signal);
      if (command.type === 'uninstall') {
        pluginInstallCoordinator?.forget(command.appInstanceID);
      }
    });
  };

  const commitExternalPluginPackage = (
    inspection: ExternalAppInspection,
    signal: AbortSignal,
    permissions: readonly string[] = [],
    automatic = false,
  ): Promise<ExternalAppCommitResult> => {
    const requestedOwner = pluginInventorySource();
    return serializePluginPlacementOperation(async () => {
    if (!requestedOwner || pluginInventorySource() !== requestedOwner || signal.aborted) throw new PluginPlatformRequestError('PLUGIN_ACTION_DENIED', 'Plugin installation owner changed', {}, 'not_committed');
    if (inspection.intent.action !== 'update') return pluginLifecycle.installExternalPackage(inspection, { signal }, automatic, permissions);
    const owner = pluginInventorySource();
    const id = inspection.intent.plugin_instance_id;
    const expectedRevision = inspection.intent.expected_management_revision;
    setPluginSurfacePhase(id, 'pending');
    let result: ExternalAppCommitResult | undefined;
    let mutationError: unknown;
    try {
      await pluginSurfaceCoordinator.closePlugin(id);
      result = await pluginLifecycle.installExternalPackage(inspection, { signal }, automatic, permissions);
    } catch (error) { mutationError = error; }
    if (pluginInventorySource() !== owner) throw mutationError ?? new Error(i18n.t('uiCopy.app.continuity.loading'));
    const outcome = mutationError === undefined ? 'committed' : pluginMutationOutcome(mutationError);
    if (outcome === 'committed' || outcome === 'unknown') await pluginSurfaceCoordinator.invalidatePlugin(id);
    // Even a failed multi-slot close may have retired one sibling slot.
    // A fresh container lease retries only exact-slot cleanup through the SDK.
    {
      setPluginSurfacePhase(id, outcome === 'unknown' ? 'unknown' : 'refreshing');
      renewPluginSurfaces(id);
    }
    await consumePluginUnknownOutcomeCleanup();
    const reconcile = async () => {
      if (pluginInventorySource() !== owner) throw new Error(i18n.t('uiCopy.app.continuity.loading'));
      const projection = await refetchPluginInventory();
      if (pluginInventorySource() !== owner) throw new Error(i18n.t('uiCopy.app.continuity.loading'));
      if (!projection) throw new Error(i18n.t('uiCopy.app.continuity.unavailable'));
      const item = projection.items.find((entry) => entry.appInstanceID === id);
      if (outcome === 'unknown' && (item?.managementRevision ?? 0) <= expectedRevision) throw new Error(i18n.t('uiCopy.app.continuity.unknown'));
      pluginSurfaceReconciliations.delete(id);
      setPluginSurfacePhase(id);
    };
    pluginSurfaceReconciliations.set(id, reconcile);
    try { await reconcile(); } catch (error) {
      if (!mutationError && !result) throw error;
      // The durable receipt already proves commit. Surface/list reconciliation
      // remains pending and must not turn that result into an unknown mutation.
    }
    if (mutationError) throw mutationError;
    return result!;
    }).finally(() => {
      if (requestedOwner && pluginInventorySource() === requestedOwner) {
        void pluginInstallCoordinator?.resume().catch(() => undefined);
      }
    });
  };

  createEffect(() => {
    const owner = pluginInventorySource();
    if (!owner || !canAdmin()) return;
    const controller = new AbortController();
    void import('./apps/appAutomaticUpdates').then(({ startAppAutomaticUpdates }) => {
      if (controller.signal.aborted) return;
      startAppAutomaticUpdates({
      lifecycle: pluginLifecycle,
      signal: controller.signal,
      commit: (inspection, signal) => commitExternalPluginPackage(inspection, signal, [], true),
      onReviewRequired: (id) => {
        if (pluginInventorySource() !== owner) return;
        const item = pluginInventoryProjection()?.items.find((entry) => entry.appInstanceID === id);
        if (item) notify.info(i18n.t('uiCopy.app.updateAvailable'), item.displayName);
      },
      onSettled: async () => {
        if (pluginInventorySource() !== owner) return;
        await refetchPluginInventory();
        await pluginInstallCoordinator?.resume();
      },
      });
    }).catch(error => { if (!controller.signal.aborted) notify.error(i18n.t('uiCopy.app.updateReview.failed'), getErrorMessage(error)); });
    onCleanup(() => controller.abort('Automatic update owner changed'));
  });

  const reportPluginNavigationFailure = (error: unknown) => {
    notify.error(i18n.t('uiCopy.app.surfaceFailed'), getErrorMessage(error));
  };

  const setDebugConsoleEnabled = (enabled: boolean) => {
    if (enabled) {
      openDebugConsole();
      return;
    }
    void debugConsole.closeConsole();
  };

  const flowerTurnExecutionContext = (): ContextActionExecutionContext => {
    const desktopCtx = readDesktopSessionContextSnapshot();
    const sessionSource = desktopCtx?.session_source;
    const normalizedSessionSource =
      sessionSource === 'local_runtime' ||
      sessionSource === 'provider_environment' ||
      sessionSource === 'ssh_environment' ||
      sessionSource === 'external_local_ui' ||
      sessionSource === 'runtime_gateway'
        ? sessionSource
        : isLocalMode()
          ? 'local_runtime'
          : 'region_sandbox';
    // Desktop Cloud identity describes the selected device; the connected
    // resource endpoint supplies the identity used for context admission.
    const sourceEnvPublicID = String((isLocalMode() ? localRuntime()?.env_public_id : envId()) ?? '').trim();
    return {
      current_target_id: sourceEnvPublicID || 'current',
      source_env_public_id: sourceEnvPublicID || undefined,
      runtime_hint: 'auto',
      session_source: normalizedSessionSource,
    };
  };

  const withFlowerTurnExecutionContext = (intent: FlowerTurnLauncherIntent): FlowerTurnLauncherIntent => {
    if (!intent.context_action || typeof intent.context_action !== 'object') {
      return intent;
    }
    const contextAction = intent.context_action as { execution_context?: ContextActionExecutionContext } & Record<string, unknown>;
    return {
      ...intent,
      context_action: {
        ...contextAction,
        execution_context: {
          ...flowerTurnExecutionContext(),
          ...contextAction.execution_context,
        },
      },
    };
  };

  const consumeOpenTerminalInDirectoryRequest = (requestId: string) => {
    const normalizedRequestId = String(requestId ?? '').trim();
    if (!normalizedRequestId) return;

    setOpenTerminalInDirectoryRequest((current) => {
      if (!current) return current;
      return current.requestId === normalizedRequestId ? null : current;
    });
  };

  const consumeWorkbenchSurfaceActivation = (requestId: string) => {
    const normalizedRequestId = String(requestId ?? '').trim();
    if (!normalizedRequestId) return;

    setWorkbenchSurfaceActivation((current) => {
      if (!current) return current;
      return current.requestId === normalizedRequestId ? null : current;
    });
  };

  const requestWorkbenchOverviewEntry = () => {
    setWorkbenchOverviewEntry({
      requestId: createClientId(),
      reason: 'mode_switch',
    });
    setWorkbenchOverviewEntrySeq((n) => n + 1);
  };

  const consumeWorkbenchOverviewEntry = (requestId: string) => {
    const normalizedRequestId = String(requestId ?? '').trim();
    if (!normalizedRequestId) return;

    setWorkbenchOverviewEntry((current) => {
      if (!current) return current;
      return current.requestId === normalizedRequestId ? null : current;
    });
  };

  const consumeWorkbenchFilePreviewActivation = (requestId: string) => {
    const normalizedRequestId = String(requestId ?? '').trim();
    if (!normalizedRequestId) return;

    setWorkbenchFilePreviewActivation((current) => {
      if (!current) return current;
      return current.requestId === normalizedRequestId ? null : current;
    });
  };

  const focusAIThread = (threadId: string) => {
    const tid = String(threadId ?? '').trim();
    if (!tid) return;
    aiThreadFocusRequestSequence += 1;
    setAIThreadFocusRequest({
      request_id: `env-ai-focus-${aiThreadFocusRequestSequence}`,
      thread_id: tid,
    });
  };

  const consumeAIThreadFocusRequest = (requestId: string) => {
    const normalizedRequestId = String(requestId ?? '').trim();
    if (!normalizedRequestId) return;
    setAIThreadFocusRequest((current) => (
      current?.request_id === normalizedRequestId ? null : current
    ));
  };

  const focusActivityFlowerThread = (threadId: string, overlay = false) => {
    const tid = trimString(threadId);
    if (!tid) return;
    activityFlowerFocusRequestSequence += 1;
    (overlay ? setOverlayThreadRequest : setActivityFlowerFocusRequest)({
      request_id: `env-activity-flower-focus-${activityFlowerFocusRequestSequence}`,
      thread_id: tid,
    });
  };

  const consumeActivityFlowerFocusRequest = (requestId: string) => {
    const normalizedRequestId = trimString(requestId);
    if (!normalizedRequestId) return;
    setActivityFlowerFocusRequest((current) => (
      current?.request_id === normalizedRequestId ? null : current
    ));
  };

  const activityFlowerPlacement = createMemo<'collapsed' | 'expanded' | 'full_page'>(() => (
    !standalone && !pluginPageOpen() && viewMode() === 'activity' && workspaceActivityTab() === 'ai'
      ? 'full_page'
      : activityFlowerPresentation()
  ));
  const flowerProductPlacement = createMemo<'collapsed' | 'expanded' | 'full_page' | 'workbench'>(() => (
    viewMode() === 'workbench' && !pluginPageOpen() && flowerWorkbenchHost()?.isConnected
      ? 'workbench'
      : activityFlowerPlacement()
  ));
  const requestedFlowerProductHost = createMemo<HTMLElement | null>(() => (
    flowerProductPlacement() === 'workbench'
      ? flowerWorkbenchHost()
      : flowerProductPlacement() === 'full_page'
        ? activityFlowerFullPageHost()
        : layout.isMobile() && !standaloneFilePreview ? activityFlowerOverlayHost() : activityFlowerCompanionContentHost()
  ));
  // The retained Activity page can keep the transcript in its original DOM
  // while the island shows only a summary. Opening chat still transfers the
  // single product to the companion, as does losing the retained host.
  const retainFlowerPage = createMemo(() => {
    if (standalone || layout.isMobile() || viewMode() !== 'activity'
      || workspaceActivityTab() === 'ai' || flowerProductPlacement() !== 'collapsed') return false;
    const page = activityFlowerFullPageHost();
    return Boolean(page?.isConnected && page === flowerProductMountHost());
  });
  const flowerProductFullSize = createMemo(() => flowerProductPlacement() === 'full_page'
    || flowerProductPlacement() === 'workbench' || retainFlowerPage());
  createEffect(() => {
    if (retainFlowerPage()) return;
    const requestedHost = requestedFlowerProductHost();
    if (requestedHost?.isConnected) setFlowerProductMountHost(requestedHost);
  });

  const flowerPageInPlace = () => !layout.isMobile() && (flowerProductPlacement() === 'full_page' || flowerProductPlacement() === 'workbench');
  const pageAskAvailable = () => flowerProductPlacement() !== 'full_page' && islandPage() !== 'chat'
    && !(viewMode() === 'workbench' && activeSurface() === 'ai');
  const overlayConversationOpen = () => flowerPageInPlace() && activityFlowerPresentation() === 'expanded';
  const [overlayMounted, setOverlayMounted] = createSignal(false);
  const [overlayComposePending, setOverlayComposePending] = createSignal(false);
  createEffect(on([flowerScopeKey, flowerPageInPlace, canUseFlower, accessGateVisible], () => {
    setOverlayMounted(false); setOverlayComposePending(false);
  }));
  createEffect(() => {
    if (!overlayConversationOpen()) { setOverlayComposePending(false); setOverlayThreadRequest(null); return; }
    const compose = overlayActions()?.compose;
    if (overlayComposePending() && compose) { setOverlayComposePending(false); untrack(compose); }
  });

  const openActivityFlowerCompanion = (options: Readonly<{ focusComposer?: boolean }> = {}) => {
    if (!canUseFlower()) return;
    activityFlowerCompletionController.clear();
    if (layout.isMobile() && !standaloneFilePreview) openSurface('ai', { reason: 'direct_navigation', focus: false, ensureVisible: true });
    else batch(() => {
      if (flowerPageInPlace()) setOverlayMounted(true);
      setActivityFlowerPresentation('expanded');
    });
    if (options.focusComposer) (overlayConversationOpen() ? setOverlayComposerFocusRequest : setActivityFlowerComposerFocusRequest)(request => request + 1);
  };

  const collapseActivityFlowerCompanion = (restoreFocus = true) => {
    setActivityFlowerPresentation('collapsed');
    setIslandSheet('compact');
    if (restoreFocus && !standaloneFilePreview) islandTrigger?.focus({ preventScroll: true });
    else if (restoreFocus) setActivityFlowerComposerFocusRequest((request) => request + 1);
  };

  const captureFlowerSource = (excludeConversation = false, target?: EventTarget, selection = '') => {
    // An explicit target is never substituted with the active page.
    const source = target ? flowerContextSources.captureTarget(target, selection) : flowerContextSources.capture();
    if (!source || (excludeConversation && source.value.pageID === 'ai')) return undefined;
    if (target || source.value.mode === 'overlay' || (source.value.mode === viewMode()
      && (viewMode() !== 'activity' || (source.value.kind === 'object' ? (source.value.state?.surface as { id?: string } | undefined)?.id : source.value.pageID) === workspaceActivityTab()))) return source;
    return undefined;
  };
  const bindScreenshotSource = (source: ReturnType<typeof captureFlowerSource>, target: EventTarget | undefined = source?.element) => {
    externalScreenshot = undefined;
    const environment = envId();
    const mode = viewMode();
    const page = workspaceActivityTab();
    const current = () => target ? flowerContextSources.captureTarget(target) : undefined;
    flowerScreenshotSource = source ? { element: source.value.screenshotElement ?? source.element, valid: () => source.element.isConnected &&
      environment === envId() && mode === viewMode() && (source.value.kind === 'navigation' || mode !== 'activity' || page === workspaceActivityTab())
      && current()?.id === source.id && current()?.value.resourceKey === source.value.resourceKey } : undefined;
  };
  const prepareGlobalAskFlower = (request?: ContextMenuRequest) => {
    const source = captureFlowerSource(false, request?.target, request?.selection ?? '');
    if (source?.value.file) {
      const file = source.value.file;
      const { intent } = buildFilePreviewFlowerTurnLauncherIntent({
        item: { id: file.path, path: file.path, name: file.name, type: 'file' },
        selectionText: source.selection || file.selection, unsaved: file.unsaved,
      });
      return () => {
        if (intent) openFlowerTurnLauncher(intent, request ? { x: request.x, y: request.y } : { x: source.rect.x + 28, y: source.rect.y + 48 });
        bindScreenshotSource(source, request?.target);
      };
    }
    const snapshot = source ? flowerPageContextSnapshot({ environmentID: envId(), environmentName: environmentName(),
      pageID: source.value.pageID, pageName: source.value.pageName, capturedAtMs: Date.now(),
      state: { ...source.value.state, kind: source.value.kind ?? 'surface',
        ...(source.selection ? { selection: Array.from(source.selection).slice(0, 6000).join('') } : {}) } }) : undefined;
    const executionContext = flowerTurnExecutionContext();
    const contexts = snapshot ? [{ kind: 'text_snapshot' as const, title: snapshot.title, content: snapshot.content }] : [];
    return () => {
      if (flowerTurnLauncherLocked()) return;
      if (flowerTurnLauncherOpen() && !request) { document.querySelector<HTMLTextAreaElement>('[data-floe-prompt-card] textarea')?.focus({ preventScroll: true }); return; }
      openFlowerTurnLauncher({ id: flowerTurnLauncherOpen() ? flowerTurnLauncherIntent()?.id ?? createClientId() : createClientId(), source_surface: 'flower_composer', context_items: contexts,
      ...(contexts.length ? { context_action: buildAskFlowerContextAction({ source: 'flower_composer', context_items: contexts, surfaceId: source?.id, executionContext }) } : {}) },
      request ? { x: request.x, y: request.y } : source ? { x: source.rect.x + Math.min(28, source.rect.width / 4), y: source.rect.y + Math.min(48, source.rect.height / 4) } : undefined);
      bindScreenshotSource(source, request?.target);
    };
  };
  const openGlobalAskFlower = () => prepareGlobalAskFlower()();
  const askCurrentPage = (target?: Element | null) => {
    if (flowerTurnLauncherLocked() || !canUseFlower() || !hasRWXPermissions(env())) return;
    if (flowerTurnLauncherOpen()) { openGlobalAskFlower(); return; }
    const owner = foregroundAskOwner(target);
    if (owner?.disabled) return;
    if (!owner) { openGlobalAskFlower(); return; }
    const ask = owner.prepare({ selection: target ? flowerContextSources.capture(target)?.selection ?? '' : '' });
    collapseActivityFlowerCompanion(false);
    ask();
  };

  const openFlowerTurnLauncher = (intent: FlowerTurnLauncherIntent, anchor?: FlowerTurnLauncherAnchor) => {
    if (flowerTurnLauncherLocked()) return;
    if (!hasRWXPermissions(env())) {
      notify.error(i18n.t('shell.notifications.permissionDeniedTitle'), i18n.t('shell.notifications.rwxPermissionRequired'));
      return;
    }
    bindScreenshotSource(captureFlowerSource());
    const capturedAnchor = anchor ?? capturePromptCardAnchor();
    const capturedMode = viewMode();
    if (flowerProductPanelRef?.contains(document.activeElement)) {
      activityContentHost()?.focus({ preventScroll: true });
    }
    const contextualIntent = withFlowerTurnExecutionContext(intent);
    setFlowerTurnLauncherIntent(flowerTurnLauncherOpen() ? { ...contextualIntent, id: flowerTurnLauncherIntent()?.id ?? intent.id } : contextualIntent);
    setFlowerTurnLauncherAnchor(capturedAnchor ?? null);
    setFlowerTurnLauncherHandoff({
      mode: capturedMode,
      pluginPage: globalPluginPage(),
      activeSurface: activeSurface(),
      ...(capturedMode === 'activity' ? { activityFlowerOriginPlacement: activityFlowerPlacement() } : {}),
      ...(capturedMode === 'workbench' ? { workbenchAnchor: resolveWorkbenchHandoffAnchor() } : {}),
    });
    setFlowerTurnLauncherOpen(true);
    return true;
  };

  const openTerminalInDirectory = (
    workingDir: string,
    options?: {
      preferredName?: string;
      openStrategy?: 'focus_latest_or_create' | 'create_new';
      workbenchAnchor?: EnvWorkbenchHandoffAnchor | null;
    },
  ) => {
    const normalizedWorkingDir = normalizeAbsolutePath(workingDir);
    if (!normalizedWorkingDir) {
      notify.error(i18n.t('shell.notifications.invalidDirectoryTitle'), i18n.t('shell.notifications.invalidTerminalDirectory'));
      return;
    }

    const preferredName = String(options?.preferredName ?? '').trim();
    const targetMode = viewMode();
    const workbenchAnchor = targetMode === 'workbench' && options?.workbenchAnchor !== null
      ? resolveWorkbenchHandoffAnchor(options?.workbenchAnchor)
      : undefined;
    if (targetMode !== 'workbench') {
      setOpenTerminalInDirectoryRequest({
        requestId: createClientId(),
        workingDir: normalizedWorkingDir,
        preferredName: preferredName || basenameFromAbsolutePath(normalizedWorkingDir),
        targetMode,
      });
      setOpenTerminalInDirectoryRequestSeq((n) => n + 1);
    }
    openSurface('terminal', {
      reason: 'handoff_open_terminal',
      focus: true,
      ensureVisible: workbenchAnchor ? false : true,
      centerViewport: workbenchAnchor ? false : undefined,
      openStrategy: options?.openStrategy ?? (targetMode === 'workbench' ? 'create_new' : undefined),
      workbenchAnchor,
      terminalPayload: {
        workingDir: normalizedWorkingDir,
        preferredName: preferredName || basenameFromAbsolutePath(normalizedWorkingDir),
      },
    });
  };

  const receiveFlowerWindowHandoff = async (source: DesktopAskFlowerSource) => {
    if (standaloneFilePreview) { openGlobalAskFlower(); return; }
    try {
      const receiver = await import('./services/desktopFlowerSource');
      receiver.deliverFlowerWindowHandoff(source, envId(), environmentName(), openFlowerTurnLauncher, screenshot => {
        bindScreenshotSource(undefined); externalScreenshot = screenshot;
      });
    } catch (error) {
      window.redevenDesktopShell?.releaseAskFlowerSource?.();
      notify.error(i18n.t('shell.notifications.askFlowerUnavailableTitle'), getErrorMessage(error));
    }
  };
  onMount(() => {
    const stopAsk = window.redevenDesktopShell?.onAskFlowerSource?.(receiveFlowerWindowHandoff);
    onCleanup(() => stopAsk?.());
    const stopDocument = window.redevenDesktopShell?.onOpenDocument?.(target => setDesktopDocument(target));
    onCleanup(() => stopDocument?.());
    const stopSettings = window.redevenDesktopShell?.onHostApplicationSettings?.(() => openSettings('applications'));
    onCleanup(() => stopSettings?.());
    const stop = window.redevenDesktopShell?.onRemoteDesktopFiles?.(() => openSurface('files'));
    onCleanup(() => stop?.());
  });

  const openFileBrowserAtPath = async (
    path: string,
    options?: {
      homePath?: string;
      title?: string;
      openStrategy?: 'focus_latest_or_create' | 'create_new';
    },
  ): Promise<void> => {
    const normalizedPath = normalizeAbsolutePath(path);
    if (!normalizedPath) {
      notify.error(i18n.t('shell.notifications.browseFilesUnavailableTitle'), i18n.t('shell.notifications.invalidDirectoryPath'));
      return;
    }

    const normalizedHomePath = normalizeAbsolutePath(options?.homePath ?? '');
    const normalizedTitle = String(options?.title ?? '').trim();
    if (viewMode() === 'workbench') {
      openSurface('files', {
        reason: 'handoff_browse_files',
        focus: true,
        ensureVisible: true,
        openStrategy: options?.openStrategy,
        fileBrowserPayload: {
          path: normalizedPath,
          homePath: normalizedHomePath || undefined,
          title: normalizedTitle || undefined,
        },
      });
      return;
    }

    setFileBrowserSurfaceHostRequested(true);
    await openFileBrowserSurface({
      input: {
        path: normalizedPath,
        homePath: normalizedHomePath || undefined,
        title: normalizedTitle || undefined,
      },
      controller: fileBrowserSurfaceController,
    });
  };

  const flowerWorkingDirectoryOptions = {
    availability: () => {
      const connected = protocol.status() === 'connected';
      const permissions = env()?.permissions;
      const disconnectedReason = i18n.t('flowerSurface.threadList.workingDirectoryDisconnected');
      return {
        browse: {
          enabled: connected && Boolean(permissions?.can_read),
          reason: connected ? i18n.t('flowerSurface.threadList.browseWorkingDirectoryReadDenied') : disconnectedReason,
        },
        terminal: {
          enabled: connected && Boolean(permissions?.can_read && permissions?.can_write && permissions?.can_execute),
          reason: connected ? i18n.t('flowerSurface.threadList.workingDirectoryTerminalDenied') : disconnectedReason,
        },
      };
    },
    invalidDirectoryMessage: () => i18n.t('flowerSurface.threadList.workingDirectoryUnavailable'),
    openFileBrowserAtPath,
    openTerminalInDirectory,
  };
  const loadFlowerWorkingDirectoryActions = async () => (await import('./flower/workingDirectoryNavigation')).createFlowerWorkingDirectoryNavigation(flowerWorkingDirectoryOptions);
  const flowerWorkingDirectoryActions: FlowerWorkingDirectoryNavigation = {
    workingDirectoryActionAvailability: flowerWorkingDirectoryOptions.availability,
    openWorkingDirectoryInFileBrowser: async request => (await loadFlowerWorkingDirectoryActions()).openWorkingDirectoryInFileBrowser!(request),
    openWorkingDirectoryInTerminal: async request => (await loadFlowerWorkingDirectoryActions()).openWorkingDirectoryInTerminal!(request),
  };

  const openCheckedFilePreview = async (
    item: FileItem,
    options?: FilePreviewOpenOptions,
  ): Promise<void> => {
    const normalizedPath = normalizeAbsolutePath(item?.path ?? '');
    if (!normalizedPath) {
      notify.error(i18n.t('shell.notifications.previewUnavailableTitle'), i18n.t('shell.notifications.invalidFilePath'));
      return;
    }
    if (item?.type && item.type !== 'file') {
      notify.error(i18n.t('shell.notifications.previewUnavailableTitle'), i18n.t('shell.notifications.onlyFilesPreviewed'));
      return;
    }

    if (standaloneFilePreview) {
      const { navigateFilePreviewWindow } = await import('./services/filePreviewWindow');
      await navigateFilePreviewWindow(normalizedPath, {
        unavailable: i18n.t('filePreview.popoutFailed'), popupBlocked: i18n.t('webServices.errors.popupBlocked'),
      }, options?.location);
      return;
    }
    setFilePreviewHostRequested(true);
    const normalizedItem: FileItem = {
      ...item,
      id: String(item?.id ?? '').trim() || normalizedPath,
      type: 'file',
      path: normalizedPath,
      name: String(item?.name ?? '').trim() || basenameFromAbsolutePath(normalizedPath) || 'File',
    };

    if (!standaloneFilePreview && !layout.isMobile() && viewMode() === 'workbench') {
      const reusePolicy = options?.reusePolicy ?? 'same_file_or_create';
      const openStrategy = reusePolicy === 'single_surface' ? 'same_file_or_create' : reusePolicy;
      setWorkbenchFilePreviewActivation({
        requestId: createClientId(),
        item: normalizedItem,
        location: options?.location,
        focus: options?.focus ?? true,
        ensureVisible: options?.ensureVisible ?? true,
        openStrategy,
      });
      setWorkbenchFilePreviewActivationSeq((n) => n + 1);
      return;
    }

    await filePreviewWorkspace.openPreview(normalizedItem, options);
  };

  const checkFileReadable = async (path: string, signal: AbortSignal) => {
    signal.throwIfAborted();
    const client = protocol.status() === 'connected' ? protocol.session?.() : undefined;
    if (!client) throw new Error(i18n.t('filePreview.errorConnectionTitle') + '\n' + path);
    try {
      await readFileBytesOnce({ client, path, maxBytes: 1 });
    } catch (error) {
      signal.throwIfAborted();
      const failure = getFilePreviewErrorMeta(classifyFilePreviewError(error));
      throw new Error(i18n.t(failure.titleKey) + '\n' + path, { cause: error });
    }
    signal.throwIfAborted();
    if (protocol.session?.() !== client) throw new Error(i18n.t('filePreview.errorConnectionTitle') + '\n' + path);
  };

  const pendingFileOpens = new Map<string, Promise<void>>();
  const openFilePreview = (item: FileItem, options?: FilePreviewOpenOptions): Promise<void> => {
    const path = normalizeAbsolutePath(item?.path ?? '');
    const pending = pendingFileOpens.get(path);
    if (pending) return pending;
    const open = (async () => {
      try {
        if (!path) throw new Error(i18n.t('shell.notifications.invalidFilePath'));
        await checkFileReadable(path, new AbortController().signal);
        await openCheckedFilePreview(item, options);
      } catch (error) {
        notify.error(i18n.t('shell.notifications.previewUnavailableTitle'), getErrorMessage(error));
      }
    })();
    pendingFileOpens.set(path, open);
    void open.finally(() => { if (pendingFileOpens.get(path) === open) pendingFileOpens.delete(path); });
    return open;
  };

  const flowerLinkedContextOptions = {
    openFilePreview: openCheckedFilePreview,
    openFileBrowserAtPath,
    checkFileReadable,
    notifyInvalidFilePath: () => {
      notify.error(i18n.t('shell.notifications.previewUnavailableTitle'), i18n.t('shell.notifications.invalidFilePath'));
    },
    notifyInvalidDirectoryPath: () => {
      notify.error(i18n.t('shell.notifications.browseFilesUnavailableTitle'), i18n.t('shell.notifications.invalidDirectoryPath'));
    },
  };
  const loadFlowerLinkedContextNavigation = async () => (await import('./flower/linkedContextNavigation')).createFlowerLinkedContextNavigation(flowerLinkedContextOptions);
  type LinkedNavigation = ReturnType<typeof createFlowerLinkedContextNavigation>;
  const [desktopDocument, setDesktopDocument] = createSignal<{ id: string; proposalID?: string }>();
  const [documentRequest, setDocumentRequest] = createSignal<import('./docs/workspace').DocumentRequest>();
  const openDocument = (target: { id: string; proposalID?: string }) => {
    const access = resourceCacheAccess();
    const scope = access.authenticatedScope;
    if (access.phase !== 'ready' || !scope) return;
    batch(() => {
      setDocumentRequest({ ...target, scope });
      setViewMode('activity');
      activateActivitySurface('docs');
    });
  };
  // A newly opened Desktop window may have painted its access gate before
  // the authenticated scope is ready. Keep only the latest navigation intent.
  createEffect(() => {
    const target = desktopDocument();
    if (!target || resourceCacheAccess().phase !== 'ready') return;
    setDesktopDocument(undefined);
    untrack(() => openDocument(target));
  });
  const openFlowerMessageFile: LinkedNavigation['openMessageFile'] = async request => (await loadFlowerLinkedContextNavigation()).openMessageFile(request);
  const openFlowerCanonicalReferenceTarget: LinkedNavigation['openCanonicalReferenceTarget'] = async target => (await loadFlowerLinkedContextNavigation()).openCanonicalReferenceTarget(target);
  const openFlowerLinkedFilePreview: LinkedNavigation['openLinkedFilePreview'] = async request => (await loadFlowerLinkedContextNavigation()).openLinkedFilePreview(request);
  const openFlowerLinkedDirectoryBrowser: LinkedNavigation['openLinkedDirectoryBrowser'] = async request => (await loadFlowerLinkedContextNavigation()).openLinkedDirectoryBrowser(request);

  const openFlowerMessageURL: NonNullable<FlowerSurfaceAdapter['openMessageURL']> = ({ url, signal }) => openPreviewWebURL(url, signal, {
    unavailable: i18n.t('flowerSurface.chat.media.linkUnavailable'),
    popupBlocked: i18n.t('webServices.errors.popupBlocked'),
  });

  const closeFlowerTurnLauncher = (restoreOrigin = true) => {
    window.redevenDesktopShell?.releaseAskFlowerSource?.();
    externalScreenshot = undefined;
    flowerScreenshotSource = undefined;
    flowerTurnLauncherRequest = null;
    const handoff = flowerTurnLauncherHandoff();
    if (restoreOrigin && handoff?.mode === 'activity') {
      setActivityFlowerPresentation(handoff.activityFlowerOriginPlacement === 'expanded' ? 'expanded' : 'collapsed');
    }
    setFlowerTurnLauncherOpen(false);
    setFlowerTurnLauncherIntent(null);
    setFlowerTurnLauncherAnchor(null);
    setFlowerTurnLauncherHandoff(null);
  };

  const handoffFlowerTurn = (context: EnvFlowerTurnHandoffContext, threadId: string) => {
    const tid = trimString(threadId);
    if (!tid) {
      throw new Error(i18n.t('flowerChat.router.missingThreadID'));
    }
    const target = context;
    if (!layout.isMobile() && target.pluginPage && target.mode === viewMode() && target.pluginPage === globalPluginPage()) {
      focusActivityFlowerThread(tid);
      openActivityFlowerCompanion();
      return;
    }
    if (standaloneFilePreview || target.mode === 'activity' || layout.isMobile()) {
      if (standaloneFilePreview) setFlowerProductMountRequested(true);
      else setViewMode('activity', { surfaceId: target.activeSurface, focusSurface: false });
      focusActivityFlowerThread(tid);
      if (standaloneFilePreview || target.activeSurface !== 'ai') openActivityFlowerCompanion();
      return;
    }

    focusAIThread(tid);

    if (viewMode() !== 'workbench') {
      setViewMode('workbench', { surfaceId: 'ai', focusSurface: false, requestWorkbenchOverview: false });
      queueMicrotask(() => {
        openSurface('ai', {
          reason: 'handoff_ask_flower',
          focus: true,
          ensureVisible: !target.workbenchAnchor,
          centerViewport: !target.workbenchAnchor,
          openStrategy: 'focus_latest_or_create',
          workbenchAnchor: target.workbenchAnchor,
        });
      });
      return;
    }

    openSurface('ai', {
      reason: 'handoff_ask_flower',
      focus: true,
      ensureVisible: !target.workbenchAnchor,
      centerViewport: !target.workbenchAnchor,
      openStrategy: 'focus_latest_or_create',
      workbenchAnchor: target.workbenchAnchor,
    });
  };

  const createFlowerTurnLauncherAdapter = async (lifetime?: { signal: AbortSignal; isAvailable: () => boolean }) => {
    const { createEnvLocalFlowerSurfaceAdapter } = await import('./flower/envLocalFlowerSurfaceAdapter');
    const { createFlowerServiceLink } = await import('./flower/flowerServiceLink');
    const browserTransferScope = flowerScopeKey();
    return createEnvLocalFlowerSurfaceAdapter({
      downloadManager,
      signal: lifetime?.signal,
      browserTransferScope,
      browserTransferAvailable: () => flowerScopeKey() === browserTransferScope && resourceCacheAccess().phase === 'ready' && protocol.status() === 'connected' && Boolean(env()?.permissions?.can_read && env()?.permissions?.can_write && env()?.permissions?.can_execute),
      isAvailable: () => !lifetime?.signal.aborted && resourceCacheAccess().phase === 'ready' && protocol.status() === 'connected' && (lifetime?.isAvailable() ?? true),
      modelReadResource: flowerModelReadResource,
      envPublicID: trimString(envId()),
      envLabel: trimString(env()?.name) || trimString(envId()) || 'This environment',
      desktopSessionTargetRoute: readDesktopSessionContextSnapshot()?.target_route,
      rpc,
      workspaceClientIdentity: () => protocol.session?.(),
      get canMutate() { return !lifetime?.signal.aborted && (lifetime?.isAvailable() ?? true) && resourceCacheAccess().phase === 'ready' && protocol.status() === 'connected' && Boolean(env()?.permissions?.can_read && env()?.permissions?.can_write && env()?.permissions?.can_execute); },
      canManageExtensions: () => !lifetime?.signal.aborted && (lifetime?.isAvailable() ?? true) && resourceCacheAccess().phase === 'ready' && protocol.status() === 'connected' && canAdmin(),
      copy: {
        currentEnvironment: i18n.t('flowerChat.router.currentEnvSource'),
        usingCurrentEnvironment: i18n.t('flowerChat.router.currentEnvHandler'),
        environmentLocalSubtitle: i18n.t('flowerChat.router.envLocalSubtitle'),
        missingThreadID: i18n.t('flowerChat.router.missingThreadID'),
        enterMessageBeforeSending: i18n.t('flowerChat.router.enterMessageBeforeSending'),
        selectModelBeforeChat: i18n.t('flowerChat.router.selectModelBeforeChat'),
        failedToCreateChat: i18n.t('flowerChat.router.failedToCreateChat'),
      },
      // IMPORTANT: The retained settings panel publishes one successful change.
      // Its adapter must not independently refresh the parent before save returns.
      onSettingsChanged: lifetime ? undefined : () => { bumpSettingsSeq(); },
      revealHostApplication,
      openMessageFile: openFlowerMessageFile,
      openMessageURL: openFlowerMessageURL,
      messageLink: createFlowerServiceLink(i18n, flowerScopeKey, () => resourceCacheAccess().generation, () => resourceCacheAccess().phase === 'ready' && Boolean(env()?.permissions?.can_execute), lifetime?.signal),
      openCanonicalReferenceTarget: openFlowerCanonicalReferenceTarget,
      openLinkedFilePreview: openFlowerLinkedFilePreview,
      openLinkedDirectoryBrowser: openFlowerLinkedDirectoryBrowser,
    });
  };

  const sendFlowerTurn = async (input: FlowerTurnLauncherSubmitInput, threadID?: string): Promise<string> => {
    if (protocol.status() !== 'connected') {
      const message = i18n.t('shell.notifications.connectingToRuntime');
      throw new Error(message);
    }
    if (!canUseFlower()) {
      const message = i18n.t('shell.notifications.rwxPermissionRequired');
      throw new Error(message);
    }

    const prompt = input.prompt;
    if (!hasVisibleFlowerText(prompt) && !(input.intent.pending_attachments?.length)) {
      const message = i18n.t('shell.notifications.enterQuestionBeforeSending');
      throw new Error(message);
    }

    const clientRequestID = trimString(input.client_request_id);
    if (!clientRequestID) {
      throw new Error('Missing Redi launcher request identity.');
    }
    const adapter = await createFlowerTurnLauncherAdapter();
    if (flowerTurnLauncherRequest?.client_request_id !== clientRequestID) {
      const prepared = await prepareFlowerNewConversationInput({
        loadSettings: adapter.loadSettings,
      }, {
        client_request_id: clientRequestID, thread_id: threadID, prompt, model_id: input.model_id,
        context_action: input.intent.context_action, working_dir: input.intent.suggested_working_dir || undefined,
      });
      flowerTurnLauncherRequest = await stageFlowerTurnLauncherAttachments(adapter, prepared,
        input.intent.pending_attachments ?? [], {
          errorUnavailable: i18n.t('flowerSurface.attachments.errorUnavailable'),
          errorTooLarge: i18n.t('flowerSurface.attachments.errorTooLarge'),
          errorCountExceeded: i18n.t('flowerSurface.attachments.errorCountExceeded'),
          errorTotalSizeExceeded: i18n.t('flowerSurface.attachments.errorTotalSizeExceeded'),
          errorUnsupported: i18n.t('flowerSurface.attachments.errorUnsupported'),
          errorInvalidEncoding: i18n.t('flowerSurface.attachments.errorInvalidEncoding'),
          errorUploadFailed: i18n.t('flowerSurface.attachments.errorUploadFailed'),
          restoreFailed: i18n.t('flowerSurface.attachments.restoreFailed'),
        });
    }
    const receipt = await adapter.launchTurn(flowerTurnLauncherRequest).catch(error => {
      if (flowerTurnAdmissionFailureKind(error) !== 'unknown') flowerTurnLauncherRequest = null;
      throw error;
    });
    const threadId = trimString(receipt.thread_id);
    if (!threadId) {
      throw new Error(i18n.t('flowerChat.router.missingThreadID'));
    }
    return threadId;
  };

  const submitFlowerTurnLauncher = async (input: FlowerTurnLauncherSubmitInput): Promise<void> => {
    const handoffContext = flowerTurnLauncherHandoff();
    if (!handoffContext) throw new Error(i18n.t('shell.notifications.failedToSendToFlowerTitle'));
    const threadID = await sendFlowerTurn(input);
    closeFlowerTurnLauncher(false);
    handoffFlowerTurn(handoffContext, threadID);
  };

  const openFlowerConversation = (threadID: string) => {
    if (standaloneFilePreview) { handoffFlowerTurn({ mode: 'activity', activeSurface: 'files' }, threadID); return; }
    if (viewMode() === 'activity' || layout.isMobile()) focusActivityFlowerThread(threadID);
    else focusAIThread(threadID);
    openSurface('ai', { focus: true, openStrategy: 'focus_latest_or_create' });
  };

  let accessRecoverySeq = 0;
  let accessResumeInFlight: { key: number; promise: Promise<void> } | null = null;

  const ensureAccessResumed = async (attemptKey: number) => {
    const client = protocol.session?.();
    if (!client || protocol.status() !== 'connected') return;
    if (accessResumeClient() === client) {
      setCurrentAccessChannelReady(true);
      setCurrentAccessError(null);
      setManualError(null);
      return;
    }
    if (accessResumeInFlight?.key === attemptKey) return accessResumeInFlight.promise;

    const promise = (async () => {
      const status = await withTimeout(
        rpc.access.status(),
        ACCESS_RESUME_TIMEOUT_MS,
        i18n.t('accessGate.secureSessionCheckTimedOutError'),
      );
      if (accessRecoverySeq !== attemptKey || client !== protocol.session?.() || protocol.status() !== 'connected') return;
      if (!status.passwordRequired || status.unlocked) {
        setAccessResumeClient(() => client);
        setCurrentAccessChannelReady(true);
        setCurrentAccessError(null);
        setManualError(null);
        return;
      }

      const token = String(accessResumeToken() ?? '').trim();
      if (!token) {
        markCurrentAccessLocked(i18n.t('accessGate.enterPasswordToContinueError'));
        throw new Error('Access password required. Enter it again to continue.');
      }

      await withTimeout(
        rpc.access.resume({ token }),
        ACCESS_RESUME_TIMEOUT_MS,
        i18n.t('accessGate.prepareSecureSessionFailedError'),
      );
      if (accessRecoverySeq !== attemptKey || client !== protocol.session?.() || protocol.status() !== 'connected') return;
      setAccessResumeClient(() => client);
      setCurrentAccessChannelReady(true);
      setCurrentAccessError(null);
      setManualError(null);
    })();

    accessResumeInFlight = { key: attemptKey, promise };

    try {
      await promise;
    } catch (error) {
      // A retired channel cannot authorize or disconnect its replacement.
      if (accessRecoverySeq !== attemptKey || client !== protocol.session?.() || protocol.status() !== 'connected') return;
      throw error;
    } finally {
      if (accessResumeInFlight?.key === attemptKey) {
        accessResumeInFlight = null;
      }
    }
  };

  const localArtifactSourceCallbacks = {
    beforeAcquire: async ({ signal }: Readonly<{ signal: AbortSignal }>) => {
      await waitForDesktopTransportReady(signal);
      pluginSessionReadinessCoordinator.cancel('Plugin session credential is being replaced');
      setStagedPluginSession(undefined);
      setPluginSessionReady(false);
      setPluginRuntimeRecoveryComplete(false);
      if (!readPluginSessionCredential()) return;
      pluginConfirmationQueue.cancelAll();
      await Promise.allSettled([
        pluginSurfaceCoordinator.closeAll(),
        workbenchPluginSurfaceController?.releaseAll() ?? Promise.resolve(),
      ]);
      clearPluginSessionCredential();
    },
    afterCredentialStaged: (binding: PluginSessionCredentialBinding) => {
      if (pluginSessionRetired()) {
        clearPluginSessionCredential();
        return;
      }
      setStagedPluginSession({
        binding,
        previousClient: protocol.status() === 'connected' ? protocol.session?.() : null,
      });
    },
  };
  const localConnection: EnvAppLocalConnection | undefined =
    localTransportSecurity.transport === 'public_http'
      ? {
        kind: 'public_http',
        origin: window.location.origin,
        source: () => createLocalDirectArtifactSource({ ...localArtifactSourceCallbacks, transport: 'public_http' }),
      }
      : localTransportSecurity.transport === 'desktop_private_bridge_v2'
      ? {
        kind: 'desktop_private_bridge_v2',
        origin: window.location.origin,
        source: () => createLocalDirectArtifactSource({
          ...localArtifactSourceCallbacks,
          transport: 'desktop_private_bridge_v2',
        }),
      }
      : localTransportSecurity.transport === 'public_tls'
        ? {
          kind: 'public_tls',
          source: () => createLocalDirectArtifactSource({
            ...localArtifactSourceCallbacks,
            transport: 'public_tls',
          }),
        }
        : undefined;

  const connectionRuntime = createEnvAppConnectionRuntime({
    ...(localConnection ? { local: localConnection } : {}),
    remoteSource: () => createEnvProxyArtifactSource({
      endpointId: envId,
      floeApp: FLOE_APP_AGENT,
      codeSpaceId: CODE_SPACE_ID_ENV_UI,
      prepareAcquire: async ({ endpointId }) => {
        const { registerServiceWorkerAndEnsureControl } = await import('@floegence/flowersec-core/proxy');
        await registerServiceWorkerAndEnsureControl({
          scriptUrl: '/_redeven_sw.js',
          scope: '/',
          repairQueryKey: '_redeven_sw_repair',
          maxRepairAttempts: 2,
          controllerTimeoutMs: 8_000,
        });
        remoteProxyServiceWorkerControlled = true;

        // Probe runtime status to avoid grant-audit spam while the runtime is clearly offline.
        let agentStatus: string | null = null;
        try {
          const detail = await getEnvironment({ source: 'controlplane', envId: endpointId });
          // `status` is the only availability source of truth returned by the controlplane API.
          agentStatus = detail?.status ? String(detail.status) : null;
        } catch (error) {
          const failure = classifyReconnectFailure(error);
          if (!failure.retryable) throw error;
          // For transient failures (meta/network), continue with the grant flow below.
        }
        if (agentStatus && agentStatus !== 'online') {
          throw new Error(`Runtime is ${agentStatus}.`);
        }
      },
    }),
    proxyBootstrap: async () => {
      const { registerProxyControllerWindow } = await import('@floegence/flowersec-core/proxy');
      return {
        controllerBridge: ({ runtime, allowedOrigins, capabilityNonce }) => registerProxyControllerWindow({
          runtime,
          allowedOrigins,
          capabilityNonce,
          targetWindow: window,
          expectedSource: window.parent === window ? null : window.parent,
        }),
        serviceWorker: ({ scriptUrl, serviceWorkerScope }) => {
          if (!remoteProxyServiceWorkerControlled || scriptUrl !== '/_redeven_sw.js' || serviceWorkerScope !== '/') {
            throw new Error('Remote proxy service worker binding is unavailable');
          }
          // Floe owns the runtime generation and disposes it exactly once. The
          // service worker already controls this page before acquisition begins.
          return { dispose: () => undefined };
        },
      };
    },
  });

  const observeCurrentPluginSessionReadiness = () => {
    if (pluginSessionRetired() || protocol.status() !== 'connected') return;
    const staged = stagedPluginSession();
    const client = protocol.session?.();
    if (!staged || !client || client === staged.previousClient) return;
    // The connection promise resolves after the new Flowersec session is
    // established. This explicit observation covers replacements where the
    // old client is still visible while the artifact is being staged.
    pluginSessionReadinessCoordinator.observe({ client, binding: staged.binding });
  };

  const runConnect = async (fn: (config: ProtocolConnectConfig) => Promise<void>) => {
    const protocolStatusValue = String(protocol.status() ?? '').trim();
    if (accessRecoveryBusy() || protocolStatusValue === 'connecting' || accessPending() || accessLocked()) return;

    const id = envId();
    if (!id) {
      setManualError(i18n.t('shell.status.missingEnvContext'));
      reconnectController.activateWaiting({
        code: 'missing_environment_context',
        retryable: false,
        technical_detail: '',
        error_code: 'MISSING_ENV_CONTEXT',
      }, { attempt: protocol.snapshot().attempt, terminal: true });
      protocol.disconnect();
      return;
    }

    const attemptKey = ++accessRecoverySeq;
    setAccessRecoveryBusy(true);
    setConnectionAttemptSeq((n) => n + 1);
    setAccessResumeClient(null);
    accessResumeInFlight = null;
    setCurrentAccessError(null);
    setManualError(null);

    let configLease: Awaited<ReturnType<typeof connectionRuntime.createConfig>> | undefined;
    try {
      const mode = isLocalMode() ? 'local' : 'remote';
      if (mode === 'local' && !localTransportSecurity.policy) {
			throw new Error(localTransportSecurity.error || 'Trusted Local UI transport is unavailable.');
      }
      configLease = await connectionRuntime.createConfig(mode);
      if (accessRecoverySeq !== attemptKey) {
        configLease.dispose();
        return;
      }

      const config = configLease.config as ProtocolConnectConfig;
      if (mode === 'local') {
        setLocalAccessChannelReady(false);
        await fn(config);
        configLease = undefined;
        if (accessRecoverySeq !== attemptKey) return;
        observeCurrentPluginSessionReadiness();
        setAccessResumeClient(() => protocol.session?.());
        setLocalAccessChannelReady(true);
        setCurrentAccessError(null);
        setManualError(null);
      } else {
        await fn(config);
        configLease = undefined;
        if (accessRecoverySeq !== attemptKey) return;
        await ensureAccessResumed(attemptKey);
      }
    } catch (error) {
      configLease?.dispose();
      if (accessRecoverySeq === attemptKey) {
        handleAccessRecoveryFailure(error);
        protocol.disconnect();
      }
    } finally {
      if (accessRecoverySeq === attemptKey) {
        setAccessRecoveryBusy(false);
      }
    }
  };

  const connect = async () => runConnect((config) => protocol.connect(config));
  const replaceConnection = async () => runConnect((config) => protocol.replaceConnection(config));
  const reconnect = async () => {
    const state = protocol.snapshot().state;
    if (state === 'waiting') {
      // Flowersec owns retry_after and backoff. A false result deliberately
      // leaves the controller waiting instead of rebuilding it.
      protocol.retryNow();
      return;
    }
    if (state === 'connected' || state === 'connecting') return;
    if (state === 'idle') {
      await connect();
    }
  };

  const retryAccessConnection = async () => {
    if (accessPending() || accessLocked() || accessUnlocking()) return;
    setCurrentAccessError(null);
    setManualError(null);
    setCurrentAccessChannelReady(false);
    await replaceConnection();
  };

  const triggerReconnect = async () => {
    if (accessResumePending()) {
      await retryAccessConnection();
      return;
    }
    if (reconnectController.snapshot().state === 'recovering' || reconnectController.snapshot().state === 'paused') {
      await reconnectController.requestImmediateRetry();
      return;
    }
    await reconnect();
  };

  const reloadAccessPage = () => {
    reloadCurrentPage(window);
  };

  const reconnectController = createRuntimeReconnectController({
    enabled: () => runtimeConnectionEstablished() || (standalone && connectionAttemptSeq() > 0)
      || (desktopTransportRecovery()?.generation ?? 0) > 0,
    desktopTransport: desktopTransportRecovery,
    retryProtocolNow: () => protocol.retryNow(),
    requestDesktopRecoveryNow: requestDesktopTransportRecoveryNow,
    stopRetry: async () => {
      // Invalidate access preparation before closing the connection so a canceled
      // attempt cannot publish an error or disconnect a later explicit resume.
      accessRecoverySeq += 1;
      setAccessRecoveryBusy(false);
      setAccessResumeClient(null);
      accessResumeInFlight = null;
      const closing = protocol.disconnect();
      const desktop = desktopTransportRecovery();
      if (desktop?.phase === 'waiting' || desktop?.phase === 'connecting') {
        const stopped = await stopDesktopTransportRecovery();
        if (!stopped && desktopTransportRecovery()?.phase !== 'ready') {
          throw new Error('Desktop transport recovery could not be stopped.');
        }
      }
      await closing;
    },
    reconnect: async () => {
      if (desktopTransportRecovery()?.phase === 'paused' && !await requestDesktopTransportRecoveryNow()) {
        throw new Error('Desktop transport recovery could not be resumed.');
      }
      await replaceConnection();
    },
  });

  const currentPingSource = createMemo(() => {
    if (accessGateVisible()) return null;
    if (protocol.status() !== 'connected') return null;
    return protocol.session?.() ?? null;
  });

  const assetRecoveryReady = () => protocol.status() === 'connected' && accessChannelReady();
  const assetRecovery = createEnvAppAssetRecovery(assetRecoveryReady);
  createEnvReloadPresentation({
    target: workspaceActivityTab, environment: envId, authentication: authenticationRevision,
    activity: () => viewMode() === 'activity',
    blocked: () => resourceCacheAccess().phase === 'denied' || accessLocked() || recoveryVisible()
      || (accessGatePhase() !== 'ready' && accessGatePhase() !== 'checking')
      || Boolean(env.error) || Boolean(assetRecovery.reason()),
  });

  const agentVersionModel = createAgentVersionModel({
    latestVersionRequest: environmentDetailRequest,
    currentPingSource,
    rpc,
  });

  const [runtimeMaintenanceContext, setRuntimeMaintenanceContext] = createSignal<RuntimeMaintenanceContext | null>(null);
  const refetchRuntimeMaintenanceContext = async (): Promise<RuntimeMaintenanceContext | null> => {
    const nextContext = await getRuntimeMaintenanceContextFromDesktopShell();
    setRuntimeMaintenanceContext(nextContext);
    return nextContext;
  };

  createEffect(() => {
    if (!desktopShellBridgeAvailable() || protocol.status() !== 'connected') {
      setRuntimeMaintenanceContext(null);
      return;
    }
    void refetchRuntimeMaintenanceContext().catch(() => setRuntimeMaintenanceContext(null));
  });

  let desktopAccessReadyMs: number | undefined;
  let desktopProtocolConnectedMs: number | undefined;
  let lastAppReadyState = '';
  let appReadyPaintSequence = 0;
  onCleanup(() => { appReadyPaintSequence += 1; });
  createEffect(() => {
    if (!accessChecked()) return;
    const phase = accessGatePhase();
    if (phase === 'checking' || phase === 'resuming') return;
    desktopAccessReadyMs ??= Math.max(0, envAppNowMs() - envAppModuleStartedAtMs);
  });
  createEffect(() => {
    if (protocol.status() !== 'connected') return;
    desktopProtocolConnectedMs ??= Math.max(0, envAppNowMs() - envAppModuleStartedAtMs);
  });
  createEffect(() => {
    const nextReadyState = accessGateVisible()
      ? (
          accessGatePhase() === 'unlock_required' || accessGatePhase() === 'resume_blocked'
            ? 'access_gate_interactive'
            : ''
        )
      : (
          protocol.status() === 'connected'
            ? 'runtime_connected'
            : protocol.status() === 'failed' ? 'connection_failed' : ''
        );
    if (!nextReadyState) {
      appReadyPaintSequence += 1;
      return;
    }
    const failure = nextReadyState === 'connection_failed' ? protocol.snapshot() : null;
    const bootOnly = nextReadyState === 'connection_failed' && (failure?.state !== 'failed'
      || failure.retryDisposition?.kind !== 'terminal' || failure.failure?.code.toLowerCase() === 'access_password_required');
    const paintState = bootOnly ? 'failure_painted' : nextReadyState;
    if (paintState === lastAppReadyState) return;
    const sequence = ++appReadyPaintSequence;
    deferAfterPaint(() => {
      if (sequence !== appReadyPaintSequence || paintState === lastAppReadyState) return;
      lastAppReadyState = paintState;
      notifyEnvAppBootReady(window);
      if (bootOnly) return;
      notifyDesktopSessionAppReady(nextReadyState, {
        bootstrap_ms: desktopBootstrapReadyMs,
        ...(desktopAccessReadyMs !== undefined ? { access_ready_ms: desktopAccessReadyMs } : {}),
        ...(desktopProtocolConnectedMs !== undefined ? { protocol_connected_ms: desktopProtocolConnectedMs } : {}),
        shell_painted_ms: Math.max(0, envAppNowMs() - envAppModuleStartedAtMs),
      });
    });
  });

  const startRuntimeRestart = async () => {
    const context = await refetchRuntimeMaintenanceContext();
    const restartPlan = context?.restart ?? null;
    if (restartPlan?.availability === 'available' && runtimeMaintenanceMethodUsesDesktop(restartPlan.method)) {
      const result = await performRuntimeMaintenanceActionInDesktopShell({ action: 'restart' });
      if (!result) {
        return {
          ok: false,
          message: i18n.t('shell.notifications.runtimeRestartDesktopOnly'),
        };
      }
      return {
        ok: result.ok && result.started,
        message: result.message,
      };
    }
    return {
      ok: false,
      message: restartPlan?.message || i18n.t('shell.notifications.runtimeRestartDesktopOnly'),
    };
  };

  const startRuntimeUpgrade = async (targetVersion: string) => {
    const context = await refetchRuntimeMaintenanceContext();
    const upgradePlan = context?.upgrade ?? null;
    if (upgradePlan?.availability === 'available' && runtimeMaintenanceMethodUsesDesktop(upgradePlan.method)) {
      const result = await performRuntimeMaintenanceActionInDesktopShell({
        action: 'upgrade',
        target_version: targetVersion,
      });
      if (!result) {
        return {
          ok: false,
          message: i18n.t('shell.notifications.runtimeUpdateDesktopOnly'),
        };
      }
      return {
        ok: result.ok && result.started,
        message: result.message,
      };
    }

    return {
      ok: false,
      message: upgradePlan?.message || i18n.t('shell.notifications.runtimeUpdateDesktopOnly'),
    };
  };

  const upgradeRequiresTargetVersion = () => {
    const upgradePlan = runtimeMaintenanceContext()?.upgrade ?? null;
    if (upgradePlan?.availability === 'available' && runtimeMaintenanceMethodUsesDesktop(upgradePlan.method)) {
      return upgradePlan.requires_target_version === true;
    }
    return true;
  };

  const agentMaintenanceController = createAgentMaintenanceController({
    environmentDetailRequest,
    canAdmin,
    controlplaneStatus,
    protocolStatus: () => protocol.status(),
    currentProcessStartedAtMs: agentVersionModel.currentProcessStartedAtMs,
    currentVersion: agentVersionModel.currentVersion,
    notify,
    startRestartRequest: startRuntimeRestart,
    startUpgradeRequest: startRuntimeUpgrade,
    onMaintenanceStarted: (kind) => {
      notifyRuntimeMaintenanceStartedInDesktopShell(kind === 'upgrade' ? 'update' : 'restart');
    },
    upgradeRequiresTargetVersion,
    refetchCurrentVersion: agentVersionModel.refetchCurrentVersion,
    refetchEnvironment: async () => {
      await refetchRuntimeMaintenanceContext().catch(() => undefined);
      const next = await refetchEnv();
      return next ?? null;
    },
  });

  const runtimeUpdatePrompt = createRuntimeUpdatePromptCoordinator({
    envId,
    isLocalMode,
    accessGateVisible,
    protocolStatus: () => protocol.status(),
    canAdmin,
    envStatus: controlplaneStatus,
    version: agentVersionModel,
    maintenance: agentMaintenanceController,
  });

  createEffect(() => {
    const notice = runtimeUpdatePrompt.consumeNotice();
    if (!notice) return;
    notify.info(notice.title, notice.message);
  });

  const recoverySnapshot = reconnectController.snapshot;
  const recoveryVisible = createMemo(() => recoverySnapshot().state !== 'idle' && recoverySnapshot().state !== 'succeeded');
  const recoveryBlocking = createMemo(() => recoverySnapshot().state === 'failed' || accessLocked());
  const activityFlowerLauncherVisible = createMemo(() => (
    flowerTurnLauncherOpen() && flowerTurnLauncherHandoff()?.mode === 'activity'
  ));
  const activityFlowerExpanded = createMemo(() => activityFlowerPlacement() !== 'collapsed');
  const activityFlowerCompanionVisible = createMemo(() => (
    canUseFlower()
    && (standaloneFilePreview ? flowerProductMountRequested() : !layout.isMobile())
    // Only the floating companion yields to Ask Redi; page hosts stay visible.
    && !activityFlowerLauncherVisible() && !flowerTurnLauncherOpen()
    && activityContentAvailable()
    && !recoveryBlocking()
  ));
  createEffect(() => {
    if (standaloneFilePreview || !activityFlowerCompanionVisible() || settingsSession.present()) return;
    const anchor = activityFlowerAnchor();
    const target = islandPage() === 'compact' ? anchor : anchor?.closest('[data-floe-shell-slot="top-bar"], [data-tessiven-island-titlebar]');
    if (target) retainTitlebarPointerInput(target);
  });
  const islandDeviceReadings = createIslandDeviceReadings(
    () => resourceCacheAccess().phase === 'ready' ? resourceCacheAccess().generation : null,
    createMemo(() => !standaloneFilePreview && !settingsSession.present() && activityFlowerCompanionVisible()
      && islandPage() === 'compact' && !hasIslandCounts(islandCounts())),
    () => rpc.monitor.getSysMonitor({ systemOnly: true }),
  );
  const activityFlowerResidentInFullPageHost = createMemo(() => {
    const host = activityFlowerFullPageHost();
    const mountContainer = flowerProductMountContainer();
    return Boolean(
      host?.isConnected
      && mountContainer?.parentElement === host
      && flowerProductPanelRef?.isConnected
      && flowerProductPanelRef
      && mountContainer.contains(flowerProductPanelRef),
    );
  });
  const activityFlowerResidentInCompanionHost = createMemo(() => {
    const host = activityFlowerCompanionContentHost();
    const mountContainer = flowerProductMountContainer();
    return Boolean(
      host?.isConnected
      && mountContainer?.parentElement === host
      && flowerProductPanelRef?.isConnected
      && flowerProductPanelRef
      && mountContainer.contains(flowerProductPanelRef),
    );
  });
  const flowerResidentInWorkbenchHost = createMemo(() => {
    const host = flowerWorkbenchHost();
    const mountContainer = flowerProductMountContainer();
    return Boolean(
      host?.isConnected
      && mountContainer?.parentElement === host
      && flowerProductPanelRef?.isConnected
      && flowerProductPanelRef
      && mountContainer.contains(flowerProductPanelRef),
    );
  });
  const flowerSurfaceVisible = createMemo(() => (
    (flowerProductPlacement() === 'workbench'
      ? flowerResidentInWorkbenchHost()
      : (activityFlowerPlacement() === 'full_page'
          ? activityFlowerResidentInFullPageHost()
          : activityFlowerCompanionVisible() && activityFlowerResidentInCompanionHost()))
    && activityContentAvailable()
    && !recoveryBlocking()
  ));
  const flowerSurfaceEngaged = createMemo(() => (
    flowerSurfaceVisible()
    && (flowerProductPlacement() === 'workbench' || activityFlowerExpanded())
  ));
  const activityFlowerSummaryCopy = createMemo<ActivityFlowerSummaryCopy>(() => ({
    status: {
      running: i18n.t('flowerSurface.threadList.working'),
      queued: i18n.t('shell.flowerCompanion.threadSwitcher.queued'),
      failed: i18n.t('flowerSurface.threadList.statusFailed'),
    },
    untitled: i18n.t('flowerSurface.threadList.untitled'),
    lead: {
      running: i18n.t('shell.flowerCompanion.summary.lead.workingOn'),
      queued: i18n.t('shell.flowerCompanion.summary.lead.waitingToStart'),
    },
    withTitle: (lead, title) => i18n.t('shell.flowerCompanion.summary.withTitle', { lead, title }),
    withTitleAndMore: (lead, title, count) => i18n.tn(
      'shell.flowerCompanion.summary.withTitleAndMore',
      count,
      { lead, title },
    ),
    withoutTitle: (status, count) => {
      switch (status) {
        case 'running': return i18n.tn('shell.flowerCompanion.summary.withoutTitle.working', count);
        case 'queued': return i18n.tn('shell.flowerCompanion.summary.withoutTitle.queued', count);
      }
    },
    failureWithTitle: (title) => i18n.t('shell.flowerCompanion.summary.failure.withTitle', { title }),
    failureWithReason: (reason) => i18n.t('shell.flowerCompanion.summary.failure.withReason', { reason }),
    failureWithoutTitle: i18n.t('shell.flowerCompanion.summary.failure.withoutTitle'),
    secondaryWorking: (count) => i18n.tn('shell.flowerCompanion.summary.secondaryWorking', count),
    readyToAsk: i18n.t('shell.flowerCompanion.summary.readyToAsk'),
    unavailable: i18n.t('shell.flowerCompanion.summary.unavailable'),
  }));
  const activityFlowerSummary = createMemo(() => presentActivityFlowerSummary(
    activityFlowerPresence(),
    activityFlowerSummaryCopy(),
    { showLiveProgress: activityFlowerPlacement() !== 'collapsed' },
  ));
  const activityFlowerPresentedSummary = createMemo(() => {
    const notice = activityFlowerCompletionNotice();
    return notice
      ? presentActivityFlowerCompletion(
          i18n.t('chatActivity.todoStatus.completed'),
          notice.title,
          activityFlowerSummaryCopy(),
          notice.threadID,
        )
      : activityFlowerSummary();
  });
  createEffect(() => {
    if (!activityFlowerCompletionUpdatesAllowed(accessGateVisible(), activityFlowerPlacement())) {
      activityFlowerCompletionController.clear();
    }
  });
  const handleActivityFlowerPresenceChange = (presence: FlowerCompanionPresenceProjection) => {
    setActivityFlowerPresence(presence);
    if (!activityFlowerCompletionUpdatesAllowed(accessGateVisible(), activityFlowerPlacement())) {
      activityFlowerCompletionController.clear();
      return;
    }
    activityFlowerCompletionController.update(presence);
  };
  const receiveIslandRows = (rows: readonly FlowerIslandRow[] | undefined, baseline = false) => untrack(() => {
    if (accessGateVisible()) return;
    if (!rows) { setIslandRows(undefined); setIslandSheet('compact'); setActivityFlowerPresentation('collapsed'); return; }
    const previous = islandRows();
    const mayNotify = previous && !baseline && !document.hidden && !settingsSession.present() && activityFlowerCompanionVisible() && (islandPage() === 'compact' || islandPage() === 'notice');
    const arrival = mayNotify ? flowerIslandTransitions(previous, rows)[0] : undefined;
    setIslandRows(rows);
    if (arrival) setIslandSheet({ id: arrival.id, status: arrival.status });
    else if (islandPage() === 'notice' && (baseline || !islandNotice())) setIslandSheet('compact');
  });
  createEffect(() => {
    if (islandPage() !== 'notice') return;
    const timer = window.setTimeout(() => setIslandSheet('compact'), 4200);
    onCleanup(() => window.clearTimeout(timer));
  });
  createEffect(on([viewMode, activityFlowerCompanionVisible, settingsSession.present], () => setIslandSheet('compact')));
  const activityFlowerCompanionCopy = () => ({
    label: i18n.t('shell.flowerCompanion.threadSwitcher.label'),
    searchPlaceholder: i18n.t('shell.flowerCompanion.threadSwitcher.searchPlaceholder'),
    newConversation: i18n.t('shell.flowerCompanion.threadSwitcher.newConversation'),
    empty: i18n.t('shell.flowerCompanion.threadSwitcher.empty'),
    queued: i18n.t('shell.flowerCompanion.threadSwitcher.queued'),
  });

  const activityFlowerCompanionDetailVisible = createMemo(() => (
    activityFlowerPlacement() === 'expanded'
    || activityFlowerCompanionPhase() !== 'collapsed'
  ));
  const flowerRelatedTarget = (target: Element) => Boolean(
    target.closest(FLOWER_RELATED_SURFACE_SELECTOR)
    || target.closest('[data-floe-dialog-overlay-root]')?.querySelector(FLOWER_RELATED_SURFACE_SELECTOR)
    || target.closest('[data-floe-geometry-surface="floating-window"]')
      ?.querySelector(':scope > [data-floe-floating-window-surface]')?.matches(FLOWER_RELATED_SURFACE_SELECTOR)
  );
  const dismissActivityFlowerCompanion = (reason: BottomBarCompanionDismissReason) => {
    if (reason === 'outside-pointer' && flowerProductPanelRef?.contains(document.activeElement)) {
      activityContentHost()?.focus({ preventScroll: true });
    }
    collapseActivityFlowerCompanion(reason === 'escape');
  };
  const activatePluginSurface = (source: HTMLElement) => {
    if (islandPage() === 'compact' || !activityFlowerCompanionVisible() || settingsSession.present()) return;
    if (activityFlowerCompanionContentHost()?.contains(source) || flowerRelatedTarget(source)) return;
    collapseActivityFlowerCompanion(false);
  };

  let flowerWasVisible = false;
  createRenderEffect(() => {
    const visible = flowerSurfaceVisible();
    if (flowerWasVisible && !visible && flowerProductPanelRef?.contains(document.activeElement)) {
      activeContentHost()?.focus({ preventScroll: true });
    }
    flowerWasVisible = visible;
  });
  const connecting = () => !accessGateVisible() && (
    protocol.status() === 'connecting' || recoverySnapshot().state === 'recovering'
  );
  const submitAccessUnlock = async (event?: SubmitEvent) => {
    event?.preventDefault();
    if (accessUnlocking()) return;
    if (accessRetryRemainingMs() > 0) return;

    setCurrentAccessUnlocking(true);
    setCurrentAccessError(null);
    setCurrentAccessRetryUntil(0);
    setManualError(null);

    try {
      const request = accessChallenge() ? { challenge_id: accessChallenge(), ...(accessRecoveryCode() ? { recovery_code: accessPassword() } : { code: accessPassword() }) } : accessPassword();
      const out = isLocalMode() ? await unlockLocalAccess(request) : await unlockEnvAppAccess(request);
      if (out.second_factor_required && out.challenge_id) {
        setAccessChallenge(out.challenge_id);
        setCurrentAccessPassword('');
        queueMicrotask(() => accessPasswordInput?.focus());
        return;
      }
      setAccessChallenge('');
      setAccessRecoveryCode(false);
      const token = String(out?.resume_token ?? '').trim();
      if (!token) {
        throw new Error(i18n.t('accessGate.missingResumeTokenError'));
      }

      setAuthenticationRevision(value => value + 1);
      setCurrentAccessResumeToken(token);
      setCurrentAccessPassword('');
      setAccessResumeClient(null);

      if (isLocalMode()) {
        setLocalAccessStatus((current) => ({
          password_required: true,
          unlocked: true,
          ...(current?.exposure ? { exposure: current.exposure } : {}),
          ...(current?.urls ? { urls: current.urls } : {}),
        }));
        setLocalAccessChecked(true);
        const refreshedRuntime = await refreshLocalRuntime();
        if (refreshedRuntime) {
          setLocalRuntime(refreshedRuntime);
          if (refreshedRuntime.access_status) {
            setLocalAccessStatus(refreshedRuntime.access_status);
          }
        }
      } else {
        const nextStatus = await getEnvAppAccessStatus();
        setRemoteAccessStatus(nextStatus);
        setRemoteAccessChecked(true);
      }

      const connectionState = protocol.snapshot().state;
      if (connectionState === 'failed' || connectionState === 'closed') {
        await replaceConnection();
      } else {
        await connect();
      }
    } catch (error) {
      if (error instanceof AccessUnlockError && error.code === 'ACCESS_CHALLENGE_EXPIRED') { setAccessChallenge(''); setAccessRecoveryCode(false); setCurrentAccessPassword(''); }
      const message = localizedAccessUnlockErrorMessage(error, i18n);
      const retryAfterMs = getAccessUnlockRetryAfterMs(error);
      setCurrentAccessRetryUntil(retryAfterMs > 0 ? Date.now() + retryAfterMs : 0);
      setCurrentAccessError(
        message || i18n.t('accessGate.unlockFailedError'),
        isAccessUnlockInputError(error),
      );
      queueMicrotask(() => {
        accessPasswordInput?.focus();
        accessPasswordInput?.select();
      });
    } finally {
      setCurrentAccessUnlocking(false);
    }
  };

  createEffect(() => {
    if (!accessLocked()) return;
    if (accessPending()) return;
    queueMicrotask(() => accessPasswordInput?.focus());
  });

  createEffect(() => {
    if (!accessPasswordRequired()) return;
    if (protocol.status() !== 'connected') {
      setCurrentAccessChannelReady(false);
    }
  });

  let lastConnectedClient: unknown = null;
  // Consume access revocation from the protocol snapshot. Unrelated UI changes
  // during an explicit unlock must not reapply the same old failure.
  createEffect(() => {
    const snapshot = protocol.snapshot();
    if (isLocalMode() && snapshot.failure?.code.toUpperCase() === 'ACCESS_PASSWORD_REQUIRED') {
      untrack(() => markCurrentAccessLocked(i18n.t('accessGate.sessionEndedError')));
    }
  });

  // Policy revocation closes the secure transport before another artifact can
  // report an access error. Check the Runtime's authority once on terminal
  // failure, without restarting or scheduling the transport ourselves.
  const localConnectionState = createMemo(() => isLocalMode() ? protocol.status() : 'idle');
  createEffect(() => {
    const state = localConnectionState();
    if (!runtimeConnectionEstablished() || (state !== 'failed' && state !== 'closed')) return;
    if (untrack(accessLocked)) return;
    if (untrack(() => protocol.snapshot().failure?.code.toUpperCase()) === 'ACCESS_PASSWORD_REQUIRED') return;
    let canceled = false;
    onCleanup(() => { canceled = true; });
    void getLocalAccessStatus().then((status) => {
      if (canceled || !status?.password_required || status.unlocked) return;
      setLocalAccessStatus(status);
      markCurrentAccessLocked(i18n.t('accessGate.sessionEndedError'));
    });
  });

  createEffect(() => {
    if ((!runtimeConnectionEstablished() && !standalone) || connectionAttemptSeq() <= 0) return;

    const protocolSnapshot = protocol.snapshot();
    const protocolStatusValue = String(protocolSnapshot.state ?? '').trim();
    if (!protocolStatusValue) return;
    const snapshotFailureCode = String(protocolSnapshot.failure?.code ?? '').trim();
    const protocolError = protocol.error();
    const rawFailure = manualError() || (snapshotFailureCode
      ? {
          code: snapshotFailureCode,
          message: protocolError?.message ?? `${protocolSnapshot.failure?.phase ?? 'connection'}:${snapshotFailureCode}`,
        }
      : protocolError);
    const failure = classifyReconnectFailure(rawFailure);

    if (protocolStatusValue === 'connected') {
      if (lastConnectedClient !== protocol.session?.()) {
        lastConnectedClient = protocol.session?.();
        if (!isLocalMode()) {
          void refetchEnv();
        }
      }
      untrack(() => reconnectController.noteProtocolConnected());
      return;
    }

    lastConnectedClient = null;
    if (protocolStatusValue === 'connecting') {
      untrack(() => reconnectController.noteProtocolConnecting(protocolSnapshot.attempt));
      return;
    }
    // An explicit replacement may briefly be idle while it closes its owner.
    // Outside that operation, idle has no scheduler and must not imply retry.
    if (protocolStatusValue === 'idle' && accessRecoveryBusy()) return;
    const retryDisposition = protocolSnapshot.retryDisposition;
    untrack(() => reconnectController.activateWaiting(failure, {
      attempt: protocolSnapshot.attempt,
      terminal: retryDisposition?.kind === 'terminal' || protocolStatusValue === 'failed' || protocolStatusValue === 'closed' || protocolStatusValue === 'idle',
      nextRetryAtUnixMs: protocolSnapshot.nextRetryAtUnixMilliseconds,
      ...(retryDisposition?.kind === 'retry_after'
        ? { retryNotBeforeUnixMs: retryDisposition.notBeforeUnixMilliseconds }
        : {}),
    }));
  });

  createEffect(() => {
    const protocolConnected = protocol.status() === 'connected';
    const secureSessionReady = accessChannelReady();
    const recoveringAccess = accessRecoveryBusy();
    const locked = accessLocked();

    if (protocolConnected && secureSessionReady) {
      setRuntimeConnectionEstablished(true);
    }
    if (!runtimeConnectionEstablished()) return;

    if (locked) {
      untrack(() => reconnectController.noteSecureSession('failed', {
        code: 'authentication_failed',
        retryable: false,
        technical_detail: accessError() || '',
      }));
      return;
    }
    if (recoveringAccess) {
      untrack(() => reconnectController.noteSecureSession('recovering'));
      return;
    }
    if (protocolConnected && secureSessionReady) {
      untrack(() => reconnectController.noteSecureSession('ready'));
    }
  });

  createEffect(() => {
    const client = protocol.session?.();
    const st = protocol.status();
    // A replacement connection must confirm its own access before protected
    // catalogs start. A pending resume is work to finish, not a reason to skip it.
    if (st !== 'connected' || !client || accessPending() || accessLocked()) {
      setAccessResumeClient(null);
      return;
    }
    if (accessRecoveryBusy()) return;
    if (isLocalMode()) {
      setAccessResumeClient(() => client);
      setCurrentAccessChannelReady(true);
      setCurrentAccessError(null);
      setManualError(null);
      return;
    }
    if (accessResumeClient() === client) return;
    const attemptKey = ++accessRecoverySeq;
    accessResumeInFlight = null;
    setAccessRecoveryBusy(true);
    setCurrentAccessError(null);
    setManualError(null);
    void ensureAccessResumed(attemptKey).catch((error) => {
      if (accessRecoverySeq === attemptKey) {
        handleAccessRecoveryFailure(error);
        protocol.disconnect();
      }
    }).finally(() => {
      if (accessRecoverySeq === attemptKey) {
        setAccessRecoveryBusy(false);
      }
    });
  });

  // Floe's acquisition lifecycle owns session liveness, including browser wake.
  // Only nudge an existing retry here; terminal failures need an explicit action.
  const resumeWaitingConnection = () => {
    if (accessGateVisible() || reconnectController.snapshot().state === 'paused' || protocol.snapshot().state !== 'waiting') return;
    void reconnectController.requestImmediateRetry();
  };

  onMount(() => {
    void (async () => {
      await restartRestore;
      if (restartRestoreFailed()) return;
      const rt = await getLocalRuntime();
      let localStatus: LocalAccessStatus | null = null;
      let remoteStatus: EnvAppAccessStatus = { password_required: false, unlocked: true };
      if (rt) {
        setLocalRuntime(rt);
        setRemoteAccessStatus(null);
        setRemoteAccessChecked(false);
        setRemoteAccessChannelReady(false);

        localStatus = rt.access_status ?? await getLocalAccessStatus();
        setLocalAccessStatus(localStatus);
        setLocalAccessChecked(true);
        setLocalAccessChannelReady(localStatus?.password_required !== true);

        // Desktop provider sessions carry the user-facing controlplane env id;
        // SSH/external sessions keep their Desktop target id only for display.
        const desktopCtx = readDesktopSessionContextSnapshot();
        const sessionEnvID = (desktopCtx?.env_public_id ?? '').trim();
        const localFallbackID = String((rt as any).env_public_id ?? '').trim() || 'env_local';
        const effectiveEnvID = sessionEnvID || localFallbackID;
        try {
          sessionStorage.setItem('redeven_env_public_id', effectiveEnvID);
        } catch {
          // ignore
        }
        batch(() => { setEnvId(effectiveEnvID); setRuntimeIdentified(true); });
      } else {
        setLocalRuntime(null);
        batch(() => { setEnvId(getEnvPublicIDFromSession()); setRuntimeIdentified(true); });
        setLocalAccessStatus(null);
        setLocalAccessChecked(false);
        setLocalAccessChannelReady(false);

        try {
          remoteStatus = await getEnvAppAccessStatus();
        } catch {
          remoteStatus = { password_required: false, unlocked: true };
        }
        setRemoteAccessStatus(remoteStatus);
        setRemoteAccessChecked(true);
        setRemoteAccessChannelReady(!remoteStatus.password_required);
      }

      const preferredDesktopViewMode = desktopViewMode();
      if (initialSurface === 'ai' && preferredDesktopViewMode === 'workbench') setPendingAutoOpenAI(true);
      if (!layout.isMobile() && preferredDesktopViewMode === 'workbench') {
        requestWorkbenchOverviewEntry();
      }
      setPersistReady(true);

      if (restartWorkspace) {
        setViewMode(restartWorkspace.viewMode);
        layout.setSidebarActiveTab(restartWorkspace.activityID, { openSidebar: false });
      }

      if (accessLocked() || reconnectController.snapshot().state === 'paused') {
        setManualError(null);
        return;
      }

      await connect();
    })();
  });

  onCleanup(() => {
    accessRecoverySeq += 1;
    protocol.disconnect();
  });

  onMount(() => {
    const openViewerSettings = (event: MessageEvent) => {
      if (!isHostApplicationSettingsRequest(event)) return;
      openSettings('applications'); window.focus();
    };
    window.addEventListener('message', openViewerSettings);
    onCleanup(() => window.removeEventListener('message', openViewerSettings));
  });

  // Cross-window handshake: allow non-Env App sandbox windows (codespaces/3rd-party apps) to
  // request a fresh short-lived bootstrap credential after refresh.
  onMount(() => {
    const onMessage = (ev: MessageEvent) => {
      if (isLocalMode()) return;

      const data: any = ev.data;
      if (!data || typeof data !== 'object') return;
      if (String(data.type ?? '') !== 'redeven:boot_ready') return;

      const payload: any = data.payload;
      const floeApp = String(payload?.floe_app ?? '').trim();
      const codeSpaceID = String(payload?.code_space_id ?? '').trim();
      if (!floeApp || !codeSpaceID) return;

      const info = getSandboxWindowInfo(ev.source);
      if (!info) return;
      if (ev.origin !== info.origin) return;
      if (floeApp !== info.floe_app || codeSpaceID !== info.code_space_id) return;
      if (floeApp !== FLOE_APP_CODE && floeApp !== FLOE_APP_PORT_FORWARD) return;

      const launcherFloeApp: LauncherFloeApp = floeApp;
      const envPublicID = envId();
      if (!envPublicID) return;

      void (async () => {
        try {
          const entryTicket = await mintEnvEntryTicketForApp({ envId: envPublicID, floeApp: launcherFloeApp, codeSpaceId: codeSpaceID });
          (ev.source as Window).postMessage(
            {
              type: 'redeven:boot_init',
              payload: {
                v: 2,
                env_public_id: envPublicID,
                floe_app: launcherFloeApp,
                code_space_id: codeSpaceID,
                app_path: info.app_path,
                entry_ticket: entryTicket,
              },
            },
            info.origin,
          );
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          notify.error(i18n.t('shell.notifications.failedToRefreshSessionTitle'), msg);
        }
      })();
    };

    window.addEventListener('message', onMessage);
    onCleanup(() => {
      window.removeEventListener('message', onMessage);
    });
  });

  // Let the existing controller react promptly when the browser becomes available.
  onMount(() => {
    const onOnline = resumeWaitingConnection;
    const onFocus = resumeWaitingConnection;
    const onVisibility = () => {
      if (!document.hidden) resumeWaitingConnection();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    onCleanup(() => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  });

  const renderPluginCenter = () => (
        <AppCenterView
          visible={pluginCenterOpen() && !settingsSession.present() && !recoveryBlocking()}
          pluginWidgetCounts={pluginWidgetCounts()}
          projection={pluginInventoryProjection()}
          activityPinnedInventoryKeys={pluginPlacementPins().activityInventoryKeys}
          onSetActivityPin={(inventoryKey, pinned) => setPluginPin('activity', inventoryKey, pinned)}
          loading={pluginInventoryInitialPending()}
          preparing={isLocalMode() && protocol.status() === 'connected' && !pluginSessionReady() && !pluginSessionRetired()}
          error={pluginInventoryError()}
          selectedInventoryKey={pluginCenterSelectedInventoryKey()}
          focusRequest={pluginCenterFocusRequest()}
          entryRequest={pluginCenterEntryRequest()}
          canManagePlugins={Boolean(pluginInventorySource() && canAdmin())}
          canRecoverPluginData={Boolean(pluginInventorySource() && env()?.permissions?.can_read && env()?.permissions?.can_write)}
          pluginOwnerScope={pluginInventorySource()}
          retainedDataAPI={pluginLifecycle}
          connectionsAPI={pluginLifecycle}
          canManageConnections={Boolean(pluginInventorySource() && canAdmin() && env()?.permissions?.can_read && env()?.permissions?.can_write && env()?.permissions?.can_execute)}
          onOpenConnections={item => { if (item.appInstanceID) openSettings('apps', { resource: appInstalledSettingsResource(item.appInstanceID) }); }}
          canOpenPluginSurfaces={canOpenPluginSurfaces()}
          runtimeRecovery={pluginInventoryError() ? undefined : pluginRecoveryFailure()}
          onRetryRuntimeRecovery={retryPluginRuntimeRecovery}
          installOperations={pluginInstallCoordinator?.projections() ?? []}
          onRetryInstall={(appInstanceID) => pluginInstallCoordinator?.retry(appInstanceID)}
          onRefresh={async () => {
            await refreshPluginMarket();
            await pluginInstallCoordinator?.resume();
          }}
          onCommand={handlePluginCenterCommand}
          onInspectExternal={(request, signal, progress) => pluginLifecycle.inspectExternalPackage(request, { signal }, progress)}
          onPreviewUpdate={(instance, revision, signal) => pluginLifecycle.previewInstalledUpdate(instance, revision, { signal })}
          onListRepository={(url, signal) => pluginLifecycle.listRepositoryApps(url, { signal })}
          onSetAutomaticUpdates={async (item, enabled) => {
            if (!item.appInstanceID || item.managementRevision === undefined) return;
            await pluginLifecycle.setAutomaticUpdates({ plugin_instance_id: item.appInstanceID, expected_management_revision: item.managementRevision, enabled });
            await refetchPluginInventory();
          }}
          onCommitExternal={commitExternalPluginPackage}
          onRefreshInstalled={refetchPluginInventory}
          onLoadMarketDetail={pluginLifecycle.loadMarketDetail}
          onCreatePlugin={() => openPluginCreation()}
          onOpenDrafts={() => openPluginDraft('library')}
          onOpenDraft={openPluginDraft}
          showTitle={false}
        />
  );

  const ActivityTerminalPage = () => <EnvTerminalPage />;
  const ActivityMonitorPage = () => <EnvMonitorPage />;
  const ActivityFileBrowserPage = () => <EnvFileBrowserPage />;
  const ActivityCodespacesPage = () => <EnvCodespacesPage />;
  const ActivityPortForwardsPage = () => <EnvPortForwardsPage />;
  const ActivityHostApplicationsPage = () => <EnvHostApplicationsPage />;
  const ActivityContainersPage = () => <EnvContainersPage />;

  const components = createMemo<FloeComponent[]>(() => {
    const list: FloeComponent[] = [
      { id: 'terminal', name: i18n.t('shell.nav.terminal'), icon: ActivityBarTerminalIcon, component: ActivityTerminalPage, sidebar: { order: 3, fullScreen: true } },
      { id: 'monitor', name: i18n.t('shell.nav.monitoring'), icon: ActivityBarMonitorIcon, component: ActivityMonitorPage, sidebar: { order: 4, fullScreen: true } },
      { id: 'files', name: i18n.t('shell.nav.fileBrowser'), icon: ActivityBarFolderIcon, component: ActivityFileBrowserPage, sidebar: { order: 2, fullScreen: true } },
      { id: 'codespaces', name: i18n.t('shell.nav.codespaces'), icon: ActivityBarCodespacesIcon, component: ActivityCodespacesPage, sidebar: { order: 5, fullScreen: true } },
      { id: 'ports', name: i18n.t('shell.nav.webServices'), icon: ActivityBarPortsIcon, component: ActivityPortForwardsPage, sidebar: { order: 6, fullScreen: true } },
      { id: 'applications', name: i18n.t('hostApplications.title'), icon: ActivityBarHostApplicationsIcon, component: ActivityHostApplicationsPage, sidebar: { order: 7, fullScreen: true } },
      { id: 'containers', name: i18n.t('shell.nav.containers'), icon: ActivityBarContainersIcon, component: ActivityContainersPage, sidebar: { order: 8, fullScreen: true } },
    ];
    const ActivityFlowerFullPageHost = () => {
      let host: HTMLDivElement | undefined;
      onMount(() => {
        if (host) setActivityFlowerFullPageHost(host);
      });
      onCleanup(() => {
        setActivityFlowerFullPageHost((current) => (current === host ? null : current));
      });
      return (
        <div
          ref={host}
          class="relative h-full min-h-0 w-full"
          data-activity-flower-full-page-host
        />
      );
    };
    list.push({
      id: 'ai',
      name: i18n.t('shell.nav.flower'),
      icon: ActivityBarRediIcon,
      component: ActivityFlowerFullPageHost,
      sidebar: { order: 1, fullScreen: true },
    });
    list.push({
      id: 'automation', name: i18n.t('automation.title'), icon: ActivityBarAutomationIcon, component: () => <EnvAutomationPage registerAsk={automationAsk.register} visible={activityDocumentVisible('automation')} />, sidebar: {order:96,fullScreen:true},
    });
    list.push({ id: 'docs', name: i18n.t('docs.title'), icon: ActivityBarDocsIcon, component: () => <EnvDocsPage visible={activityDocumentVisible('docs')} request={documentRequest()} consumed={req => setDocumentRequest(current => current === req ? undefined : current)} />, sidebar: { order: 94, fullScreen: true } });
    list.push({ id: 'projects', name: i18n.t('projects.title'), icon: ActivityBarProjectsIcon, component: EnvProjectsPage, sidebar: { order: 95, fullScreen: true } });
    list.push({
      id: ENV_TESSIVEN_ACTIVITY_ID,
      name: i18n.t('shell.tessivenLabel'),
      icon: ActivityBarTessivenIcon,
      component: () => <EnvTessivenPage registerAsk={tessivenAsk.register} openRequest={tessivenOpenRequest()} visible={tessivenVisible() && !pluginPageOpen()} />,
      sidebar: { order: 97, fullScreen: true },
    });
    list.push({ id: PENDING_ACTIVITY_APP_ID, name: i18n.t('uiCopy.app.continuity.loading'), icon: ActivityBarPluginsIcon, component: ActivityPageLoading, sidebar: { order: 101, fullScreen: true } });
    return list.map(item => ({ ...item, component: () => <FlowerContextSource
      id={`activity:${item.id}`} pageID={item.id} pageName={item.name} mode="activity"
      selected={viewMode() === 'activity' && workspaceActivityTab() === item.id}>
      <item.component />
    </FlowerContextSource> }));
  });

  const pageModules = { terminal: EnvTerminalPage, monitor: EnvMonitorPage, files: EnvFileBrowserPage,
    codespaces: EnvCodespacesPage, ports: EnvPortForwardsPage, applications: EnvHostApplicationsPage,
    containers: EnvContainersPage, ai: EnvAIPage, tessiven: EnvTessivenPage, automation: EnvAutomationPage, projects: EnvProjectsPage, docs: EnvDocsPage };
  if (initialSurface in pageModules) void pageModules[initialSurface as keyof typeof pageModules].preload().catch(() => undefined);

  const [persistReady, setPersistReady] = createSignal(false);

  const activateActivitySurface = (surface: EnvActivitySurfaceId, opts?: { persist?: boolean }) => {
    if (pluginCreationOpen() && opts?.persist !== false) { leavePluginCreation(() => activateActivitySurface(surface, opts)); return; }
    if (opts?.persist !== false) closePluginCenter();
    if (layout.isMobile()) setMobileNavigationPage('closed');
    if (opts?.persist !== false && viewMode() === 'activity') {
      transientActivityFallback = '';
      setPendingPluginRestore(undefined);
      navigation.commit({ kind: 'builtin', page: surface });
    }
    if (surface === 'ai') {
      setActivityFlowerPresentation('collapsed');
    }
    setSettingsOrigin(null);
    if (isEnvSurfaceId(surface)) {
      setLastActivitySurface(surface);
      setLastRequestedSurface(surface);
    }
    setWorkspaceActivityTab(surface);
  };

  const openTessivenWindow = async (request?: TessivenOpenRequest) => {
    if (desktopShellServiceCanvasWindowOpenAvailable()) {
      try {
        const result = await openServiceCanvasWindowInDesktopShell(request ? {
          canvas_id: request.canvasID,
          ...(request.version !== undefined ? { version: request.version } : {}),
        } : {});
        if (result?.ok) return;
      } catch {
        // Native failures retain the same localized command feedback.
      }
      notify.error(i18n.t('shell.notifications.failedToOpenDesktopCommandTitle', { action: i18n.t('shell.tessivenLabel') }));
      return;
    }
    const url = new URL(window.location.href);
    url.hash = '';
    url.searchParams.set('surface', ENV_TESSIVEN_ACTIVITY_ID);
    url.searchParams.set('window', ENV_TESSIVEN_STANDALONE_WINDOW);
    url.searchParams.delete('canvas');
    url.searchParams.delete('version');
    if (request) {
      url.searchParams.set('canvas', request.canvasID);
      if (request.version !== undefined) url.searchParams.set('version', String(request.version));
    }
    const popup = window.open(
      url.toString(),
      `redeven-service-canvas-${envId() || 'local'}`,
      'popup',
    );
    if (!popup) {
      notify.error(i18n.t('webServices.errors.popupBlocked'));
      return;
    }
    popup.focus?.();
  };

  const openTessiven = (request?: TessivenOpenRequest) => {
    setTessivenOpenRequest(request ?? null);
    // Exact conversation inspection stays in this window's owner surface.
    if (request?.threadID) { setViewMode('activity'); activateActivitySurface(ENV_TESSIVEN_ACTIVITY_ID); return; }
    if (viewMode() === 'workbench' && !layout.isMobile()) {
      openTessivenWindow(request);
      return;
    }
    activateActivitySurface(ENV_TESSIVEN_ACTIVITY_ID);
  };

  onMount(() => {
    const click = (event: MouseEvent) => {
      if (isLocalMode()) handleTessivenLink(event, request => openTessiven(request));
    };
    document.addEventListener('click', click);
    onCleanup(() => document.removeEventListener('click', click));
  });

  const resolveOpenSurfaceTarget = (surfaceId: EnvSurfaceId, options?: EnvOpenSurfaceOptions): EnvSurfaceId => {
    if (surfaceId === 'ai' && !canUseFlower()) {
      if (options?.reason !== 'mode_restore') {
        notify.error(
          env.state === 'ready' ? i18n.t('shell.notifications.permissionDeniedTitle') : i18n.t('shell.notifications.notReadyTitle'),
          env.state === 'ready'
            ? i18n.t('shell.notifications.rwxPermissionRequired')
            : i18n.t('shell.notifications.loadingEnvironmentPermissions'),
        );
      }
      return ENV_DEFAULT_SURFACE_ID;
    }
    return surfaceId;
  };

  const activateWorkbenchSurface = (surfaceId: EnvSurfaceId, options?: EnvOpenSurfaceOptions) => {
    setLastRequestedSurface(surfaceId);
    setWorkbenchSurfaceActivation({
      requestId: createClientId(),
      surfaceId,
      focus: options?.focus ?? true,
      ensureVisible: options?.ensureVisible ?? true,
      centerViewport: options?.centerViewport,
      openStrategy: options?.openStrategy,
      workbenchAnchor: options?.workbenchAnchor,
      terminalPayload: options?.terminalPayload,
      fileBrowserPayload: options?.fileBrowserPayload,
    });
    setWorkbenchSurfaceActivationSeq((n) => n + 1);
  };

  const openSurfaceInWorkbench = (surfaceId: EnvSurfaceId, options?: EnvOpenSurfaceOptions) => {
    if (layout.isMobile()) {
      openSurface(surfaceId, options);
      return;
    }

    if (viewMode() === 'workbench') {
      openSurface(surfaceId, options);
      return;
    }

    setViewMode('workbench', { surfaceId, focusSurface: false, requestWorkbenchOverview: false });
    queueMicrotask(() => {
      openSurface(surfaceId, options);
    });
  };

  const setViewMode = (
    mode: EnvViewMode,
    options?: {
      surfaceId?: EnvSurfaceId;
      focusSurface?: boolean;
      requestWorkbenchOverview?: boolean;
    },
  ) => batch(() => {
    const previousMode = viewMode();
    const requestedMode = layout.isMobile() ? 'activity' : mode;
    if (!layout.isMobile()) {
      setDesktopViewMode(requestedMode);
      persistDesktopViewMode(requestedMode);
    }

    const requestedSurface = options?.surfaceId ?? activeSurface();
    const targetSurface = resolveOpenSurfaceTarget(requestedSurface, { reason: 'mode_restore' });
    setLastRequestedSurface(targetSurface);

    if (requestedMode === 'activity') {
      const saved = pendingPluginRestore() ?? navigation.record().target;
      if (previousMode !== 'activity' && options?.surfaceId === undefined) {
        if (saved.kind === 'builtin') activateActivitySurface(saved.page, { persist: false });
        else { setPendingPluginRestore(saved); setWorkspaceActivityTab(PENDING_ACTIVITY_APP_ID); }
        return;
      }
      activateActivitySurface(targetSurface, { persist: false });
      return;
    }
    if (!flowerTurnLauncherOpen()) {
      setActivityFlowerPresentation('collapsed');
    }
    if (
      requestedMode === 'workbench'
      && previousMode !== 'workbench'
      && (options?.requestWorkbenchOverview ?? true)
    ) {
      requestWorkbenchOverviewEntry();
    }
  });

  const viewModeSelection = createUIFirstSelection<EnvViewMode, {
    surfaceId: EnvSurfaceId;
    focusSurface: boolean;
  }>({
    committed: viewMode,
    commit: (mode, options) => setViewMode(mode, {
      surfaceId: mode === 'activity' ? undefined : options?.surfaceId ?? activeSurface(),
      focusSurface: options?.focusSurface ?? mode !== 'activity',
    }),
    onEvent: createUIPresentationEventRecorder({
      surface: 'env-display-mode',
      source: 'mode-switch',
    }),
  });

  const openSurface = (surfaceId: EnvSurfaceId, options?: EnvOpenSurfaceOptions) => {
    if (options?.reason === 'mode_restore' && pluginPageOpen()) return;
    if (pluginCreationOpen()) { leavePluginCreation(() => openSurface(surfaceId, options)); return; }
    closePluginCenter();
    const targetSurface = resolveOpenSurfaceTarget(surfaceId, options);

    if (viewMode() === 'workbench') {
      activateWorkbenchSurface(targetSurface, options);
      return;
    }
    if (targetSurface === 'ai') {
      activateActivitySurface('ai');
      if (options?.focus === true) setActivityFlowerComposerFocusRequest((request) => request + 1);
      return;
    }
    activateActivitySurface(targetSurface);
  };

  createEffect(() => {
    if (!persistReady() || !pendingAutoOpenAI()) return;
    if (env.state === 'ready' && !canUseFlower()) {
      setPendingAutoOpenAI(false);
      return;
    }
    if (!canUseFlower()) return;
    if (initialActivitySurface && workspaceActivityTab() !== initialActivitySurface) return;
    setPendingAutoOpenAI(false);
    openSurface('ai', { reason: 'mode_restore', focus: true, ensureVisible: true });
  });

  createEffect(() => {
    if (!layout.isMobile() || workspaceActivityTab() !== 'files') {
      setFilesMobileSidebarOpen(false);
    }
  });

  createEffect(() => {
    if (!persistReady() || viewMode() !== 'activity') return;
    const id = workspaceActivityTab();
    if (id === PENDING_ACTIVITY_APP_ID || id === transientActivityFallback) return;
    setPendingPluginRestore(undefined);
    if (isBuiltinActivityPage(id)) {
      if (isEnvSurfaceId(id)) { setLastActivitySurface(id); setLastRequestedSurface(id); }
      navigation.commit({ kind: 'builtin', page: id });
    } else if (id.startsWith(PLUGIN_ACTIVITY_COMPONENT_PREFIX)) {
      const item = pinnedActivityPluginTiles().find(tile => pluginActivityComponentID(tile.item.inventoryKey) === id)?.item;
      const target = item && activityPluginPageRuntimes.get(item.inventoryKey)?.target();
      if (target) navigation.commit({ kind: 'app', appInstanceID: target.appInstanceID, appID: target.appID, surfaceID: target.surfaceID });
    }
  });

  const activityFallback = () => navigation.fallback(page => (
    (page !== 'ai' || canUseFlower())
    && (page !== ENV_TESSIVEN_ACTIVITY_ID || isLocalMode())
  ));
  const restoreFallback = (permanent: boolean) => {
    const fallback = activityFallback();
    transientActivityFallback = permanent ? '' : fallback;
    setPendingPluginRestore(undefined);
    if (permanent) navigation.commit({ kind: 'builtin', page: fallback });
    activateActivitySurface(fallback, { persist: false });
  };
  let restoringPlugin: { target: ActivityRestoreTarget; owner: unknown } | undefined;
  createEffect(() => {
    const pending = pendingPluginRestore();
    if (!pending || viewMode() !== 'activity' || workspaceActivityTab() !== PENDING_ACTIVITY_APP_ID) return;
    if (accessGateVisible() || env.state !== 'ready') return;
    if (layout.isMobile() || !env()?.permissions?.can_read) { restoreFallback(true); return; }
    if (pluginInventoryError()) { restoreFallback(false); return; }
    const projection = pluginInventoryProjection();
    if (!projection || pluginInventoryInitialPending() || !canOpenPluginSurfaces()) return;
    const item = projection.items.find(item => item.appInstanceID === pending.appInstanceID && item.appID === pending.appID);
    const tile = item && pinnedActivityPluginTiles().find(tile => tile.item.inventoryKey === item.inventoryKey);
    const target = tile && [tile.item.defaultLaunchTarget, ...(tile.item.launchTargets ?? [])].find(target => target?.surfaceID === pending.surfaceID);
    if (!tile || !target) { restoreFallback(true); return; }
    const owner = pluginInventorySource();
    if (restoringPlugin?.target === pending && restoringPlugin.owner === owner) return;
    const attempt = { target: pending, owner };
    restoringPlugin = attempt;
    const current = () => pendingPluginRestore() === pending && pluginInventorySource() === owner
      && viewMode() === 'activity' && workspaceActivityTab() === PENDING_ACTIVITY_APP_ID;
    void serializePluginPlacementOperation(() => performOpenPinnedActivityPlugin(tile.item.inventoryKey, target, current))
      .catch(error => {
        if (!current()) return;
        reportPluginNavigationFailure(error);
        restoreFallback(false);
      }).finally(() => { if (restoringPlugin === attempt) restoringPlugin = undefined; });
  });

  createEffect(() => {
    const activeID = workspaceActivityTab();
    if (!activeID.startsWith(PLUGIN_ACTIVITY_COMPONENT_PREFIX)) return;
    if (activityPluginContributions().some(component => component.id === activeID)) return;
    if (accessGateVisible() || pluginInventoryInitialPending()) return;
    if (pluginInventoryError()) { restoreFallback(false); return; }
    if (pluginInventoryProjection() || env()?.permissions?.can_read === false) restoreFallback(true);
  });

  let mobileFlowerTrigger: HTMLButtonElement | null = null;
  const [mobileFlowerThreadsOpen, setMobileFlowerThreadsOpen] = createSignal(false);
  let mobileTerminalTrigger: HTMLButtonElement | null = null;
  const [mobileTerminalSessionsOpen, setMobileTerminalSessionsOpen] = createSignal(false);
  const closeMobileNavigation = (restoreFocus = false) => {
    const trigger = mobileNavigationPage() === 'apps' ? pluginsPanelTrigger() : mobileMoreTrigger;
    setMobileNavigationPage('closed');
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  };
  const openMobileTools = (page: MobileToolsPage = 'more') => {
    afterMobileNavigationClose = undefined;
    setMobileNavigationPage(page);
  };
  const runAfterMobileNavigation = (action: () => void) => {
    afterMobileNavigationClose = action;
    closeMobileNavigation();
  };
  createEffect(() => {
    if (!layout.isMobile() || recoveryBlocking() || !activityContentAvailable()) {
      setMobileNavigationPage('closed');
      afterMobileNavigationClose = undefined;
    }
    if (mobileNavigationPage() !== 'closed') {
      setMobileFlowerThreadsOpen(false);
      setMobileTerminalSessionsOpen(false);
      setFilesMobileSidebarOpen(false);
    }
  });
  createEffect(() => {
    if (!layout.isMobile() || viewMode() !== 'activity' || workspaceActivityTab() !== 'ai') {
      setMobileFlowerThreadsOpen(false);
    }
    if (!layout.isMobile() || viewMode() !== 'activity' || workspaceActivityTab() !== 'terminal') {
      setMobileTerminalSessionsOpen(false);
    }
  });

  const flowerNavigationBindings = new Map<string, () => void>();
  onCleanup(() => { flowerNavigationBindings.forEach(remove => remove()); flowerNavigationBindings.clear(); });
  const bindFlowerShell = (element: HTMLElement) => {
    const remove = flowerContextSources.register({ id: `shell:${createClientId()}`, element, activateOnInteraction: false,
      read: target => {
        const node = target instanceof Element ? target : element;
        const region = node.closest<HTMLElement>('nav, header, [role="navigation"], [role="banner"]');
        const navigation = region?.matches('nav, [role="navigation"]');
        const id = region ? navigation ? 'navigation' : 'topbar' : 'shell';
        const label = i18n.t(region ? navigation ? 'shell.accessibility.primaryNavigationLabel' : 'shell.accessibility.topBarLabel' : 'shell.accessibility.mainLabel');
        return { kind: 'shell', pageID: id, pageName: label, mode: 'overlay', screenshotElement: region ?? element };
      },
    });
    onCleanup(remove);
  };
  const withFlowerNavigationContext = (item: ActivityBarItem): ActivityBarItem => ({
    // Context registration observes the control; its owner defines whether an
    // action navigates, opens an overlay, or opens another window.
    ...item, buttonRef: button => {
      item.buttonRef?.(button);
      flowerNavigationBindings.get(item.id)?.();
      flowerNavigationBindings.delete(item.id);
      if (!button) return;
      const remove = flowerContextSources.register({ id: `navigation:${item.id}`, element: button,
        activateOnInteraction: false,
        read: () => ({ kind: 'navigation', pageID: item.id, pageName: [...activityItems(), ...activityBottomItems()].find(entry => entry.id === item.id)?.label ?? item.label, mode: 'overlay',
          screenshotElement: button.closest<HTMLElement>('nav') ?? button,
          state: { navigation: { id: item.id } } }),
      });
      flowerNavigationBindings.set(item.id, remove);
    },
  });

  const activityItems = (): ActivityBarItem[] => {
    if (!layout.isMobile() && (!personalUIAvailable() || placementEnvironment() === null)) return [];
    const items: ActivityBarItem[] = [];
    const pluginPanelItem: ActivityBarItem = {
      id: 'apps',
      icon: ActivityBarPluginsIcon,
      label: i18n.t('uiCopy.app.panelTitle'),
      tooltip: false,
      collapseBehavior: 'preserve',
      buttonRef: trigger => bindPluginEntry('activity', trigger),
      ariaExpanded: pluginsPanelOpen,
      ariaControls: 'redeven-app-switcher',
      ariaHasPopup: 'dialog',
      onClick: () => openPlugins(),
    };

    if (!layout.isMobile() || canUseFlower()) {
      items.push({
        id: 'ai',
        icon: ActivityBarRediIcon,
        label: i18n.t('shell.nav.flower'),
        collapseBehavior: 'preserve',
        buttonRef: (trigger) => {
          mobileFlowerTrigger = trigger;
          if (trigger) createRenderEffect(() => { trigger.disabled = !canUseFlower(); });
        },
        ariaExpanded: () => layout.isMobile() && mobileFlowerThreadsOpen(),
        ariaHasPopup: layout.isMobile() ? 'dialog' : undefined,
        onClick: () => {
          if (!canUseFlower()) return;
          if (layout.isMobile()) mobileFlowerTrigger?.focus({ preventScroll: true });
          const nextOpen = workspaceActivityTab() !== 'ai' || !mobileFlowerThreadsOpen();
          activateActivitySurface('ai');
          if (layout.isMobile()) setMobileFlowerThreadsOpen(nextOpen);
        },
      });
    }

    items.push(
      layout.isMobile()
        ? {
            id: 'files',
            icon: ActivityBarFolderIcon,
            label: i18n.t('shell.nav.fileBrowser'),
            collapseBehavior: 'preserve',
            onClick: () => {
              const active = !pluginPageOpen() && workspaceActivityTab() === 'files';
              activateActivitySurface('files');
              if (!active) {
                setFilesMobileSidebarOpen(true);
                return;
              }
              toggleFilesMobileSidebar();
            },
          }
        : { id: 'files', icon: ActivityBarFolderIcon, label: i18n.t('shell.nav.fileBrowser'), collapseBehavior: 'preserve' },
      {
        id: 'terminal', icon: ActivityBarTerminalIcon, label: i18n.t('shell.nav.terminal'), collapseBehavior: 'preserve',
        buttonRef: (trigger) => { mobileTerminalTrigger = trigger; },
        ariaExpanded: () => layout.isMobile() && mobileTerminalSessionsOpen(),
        ariaHasPopup: layout.isMobile() ? 'dialog' : undefined,
        onClick: () => {
          if (layout.isMobile()) mobileTerminalTrigger?.focus({ preventScroll: true });
          const nextOpen = workspaceActivityTab() !== 'terminal' || !mobileTerminalSessionsOpen();
          activateActivitySurface('terminal');
          if (layout.isMobile()) setMobileTerminalSessionsOpen(nextOpen);
        },
      },
      { id: 'monitor', icon: ActivityBarMonitorIcon, label: i18n.t('shell.nav.monitoring'), collapseBehavior: 'preserve' },
      { id: 'codespaces', icon: ActivityBarCodespacesIcon, label: i18n.t('shell.nav.codespaces'), collapseBehavior: 'preserve' },
      { id: 'ports', icon: ActivityBarPortsIcon, label: i18n.t('shell.nav.webServices'), collapseBehavior: 'preserve' },
      { id: 'applications', icon: ActivityBarHostApplicationsIcon, label: i18n.t('hostApplications.title'), collapseBehavior: 'preserve' },
      { id: 'containers', icon: ActivityBarContainersIcon, label: i18n.t('shell.nav.containers'), collapseBehavior: 'preserve' },
    );
    if (isLocalMode() || (!layout.isMobile() && desktopLocalRail)) {
      items.push({
        id: ENV_TESSIVEN_ACTIVITY_ID,
        icon: ActivityBarTessivenIcon,
        label: i18n.t('shell.tessivenLabel'),
        collapseBehavior: 'preserve',
        buttonRef: button => { if (button) createRenderEffect(() => { button.disabled = !isLocalMode(); }); },
        onClick: () => { if (isLocalMode()) openTessiven(); },
      });
    }
    items.push({id:'automation',icon:ActivityBarAutomationIcon,label:i18n.t('automation.title'),collapseBehavior:'preserve',onClick:()=>activateActivitySurface('automation')});
    items.push({id:'docs',icon:ActivityBarDocsIcon,label:i18n.t('docs.title'),collapseBehavior:'preserve',onClick:()=>activateActivitySurface('docs')});
    items.push({id:'projects',icon:ActivityBarProjectsIcon,label:i18n.t('projects.title'),collapseBehavior:'preserve',onClick:()=>activateActivitySurface('projects')});
    items.push(pluginPanelItem);
    if (!layout.isMobile() && hiddenBuiltinEntries().length) items.push({
      id: 'activity-more', reorderable: false,
      icon: iconProps => <ActivityBarMoreIcon {...iconProps} active={iconProps.active || Boolean(moreActiveID())} />,
      label: i18n.t('shell.mobileTools.more'),
      collapseBehavior: 'preserve', buttonRef: bindActivityMoreTrigger,
      ariaExpanded: activityMoreOpen, ariaControls: 'redeven-activity-more', ariaHasPopup: 'dialog',
      onClick: () => { updatePluginPanel({ open: false }); setActivityMoreOpen(open => !open); },
    });
    if (!layout.isMobile()) {
      const directory = installedPinDirectory();
      for (const inventoryKey of pluginPlacementPins().activityInventoryKeys) {
        const item = directory?.get(inventoryKey);
        if (!item && (directory || missingActivityPins().includes(inventoryKey))) continue;
        items.push({
          id: pluginActivityComponentID(inventoryKey),
          icon: item ? (iconProps) => <AppIcon item={item} size="dock" class={iconProps.class} /> : () => <span aria-hidden="true" class="size-4 rounded bg-current opacity-25" />,
          label: item?.displayName ?? i18n.t(pluginInventoryError() ? 'uiCopy.app.continuity.unavailable' : 'uiCopy.app.continuity.loading'),
          collapseBehavior: 'preserve',
          buttonRef: button => { if (button) createRenderEffect(() => {
            button.disabled = !installedPinDirectory()?.has(inventoryKey);
          }); },
          onClick: () => {
            const current = installedPinDirectory()?.get(inventoryKey);
            if (!current) return;
            const open = presentApp(current).canOpenSurface ? openPinnedActivityPlugin : openPluginCenter;
            void open(inventoryKey).catch(reportPluginNavigationFailure);
          },
          onContextMenu: request => {
            if (installedPinDirectory()?.has(inventoryKey)) {
              setPluginPinMenu({ placement: 'activity', inventoryKey, request });
            }
          },
        });
      }
    }
    const ordered = layout.isMobile() ? items : orderBarItems(items.filter(item => item.id !== 'activity-more'), navigationPlacements().activity.order);
    if (!layout.isMobile()) ordered.push(...items.filter(item => item.id === 'activity-more'));
    return ordered.filter(item => layout.isMobile() || !navigationPlacements().activity.hidden.includes(item.id)).map(item => {
      if (!isBuiltinActivityPage(item.id)) return item;
      const builtin = ACTIVITY_BUILTINS.find(id => id === item.id);
      const activate = item.onClick ?? (() => activateActivitySurface(item.id as EnvActivitySurfaceId));
      // Let Floe paint and supersede ordinary desktop selections. Custom
      // actions retain their own mobile, window and save/close semantics.
      const useSelection = !layout.isMobile() && item.id !== ENV_TESSIVEN_ACTIVITY_ID
        && !pluginCreationOpen() && !pendingPluginRestore();
      return { ...item,
        onContextMenu: !layout.isMobile() && builtin ? (request: BarItemContextMenuRequest) => setBuiltinPinMenu({ page: builtin, request }) : item.onContextMenu,
        onClick: useSelection ? undefined : () => { if (pluginCreationOpen()) leavePluginCreation(activate); else activate(); },
      };
    }).map(item => {
      const bind = item.buttonRef;
      return { ...item, buttonRef: (button: HTMLButtonElement | null) => {
        if (button) activityButtonRefs.set(item.id, button); else activityButtonRefs.delete(item.id);
        bind?.(button);
      } };
    }).map(item => !layout.isMobile() ? item : {
      ...item, onClick: () => {
        const activate = () => item.onClick?.();
        if (mobileNavigationPage() !== 'closed' || afterMobileNavigationClose) runAfterMobileNavigation(activate);
        else activate();
      },
    });
  };

  const activityBottomItems = (): ActivityBarItem[] => {
    if (layout.isMobile()) {
      return [];
    }

    const items: ActivityBarItem[] = [];
    if (desktopShellBridgeAvailable()) {
      items.push({
        id: 'switch-environment',
        icon: ActivityBarSwitchIcon,
        label: i18n.t('shell.nav.switchEnvironment'),
        onClick: () => {
          void openConnectionCenter();
        },
      });
    }
    items.push({
      id: 'settings',
      icon: ActivityBarSettingsIcon,
      label: i18n.t('shell.nav.runtimeSettings'),
      onClick: () => openSettings(),
    });
    return items;
  };

  const environmentName = createMemo(() => {
    const desktopCtx = readDesktopSessionContextSnapshot();
    const label = (desktopCtx?.label ?? '').trim();
    if (label) return label;
    if (!accessGateVisible() && env.state === 'ready' && env()?.name) return env()!.name;
    return desktopCtx?.session_source === 'local_runtime' || (!desktopCtx?.session_source && isLocalMode())
      ? i18n.t('shell.status.localRuntime')
      : i18n.t('shell.status.environment');
  });

  function consoleOrigin(): string {
    try {
      return controlPlaneOriginFromSandboxLocation(window.location);
    } catch {
      const proto = window.location.protocol;
      const host = window.location.hostname.trim().toLowerCase();
      const port = window.location.port ? `:${window.location.port}` : '';
      const parts = host.split('.');
      if (parts.length >= 3) {
        parts.shift();
        return `${proto}//${parts.join('.')}${port}`;
      }
      return `${proto}//${host}${port}`;
    }
  }

  async function openDashboard(): Promise<void> {
    const desktopShellAvailable = desktopShellBridgeAvailable();
    const result = await openDashboardInDesktopShell();
    if (result?.ok) {
      return;
    }
    if (desktopShellAvailable) {
      notify.error(
        i18n.t('shell.notifications.failedToOpenDashboardTitle'),
        result?.message || i18n.t('shell.notifications.desktopOpenBrowserFailed'),
      );
      return;
    }
    const dashboardURL = `${consoleOrigin()}/dashboard`;
    window.location.assign(dashboardURL);
  }

  // Env App command palette commands (navigation + common actions).
  // Note: register commands once per Shell lifecycle to avoid duplicates during HMR/remount.
  createEffect(() => {
    const desktopShellAvailable = desktopShellBridgeAvailable();
    const commandCategory = i18n.t('shell.commandPalette.categories.navigation');
    const environmentCategory = i18n.t('shell.commandPalette.categories.environment');
    const generalCategory = i18n.t('shell.commandPalette.categories.general');

    const list: any[] = [
      {
        id: 'redeven.env.switchToActivity',
        title: i18n.t('shell.commandPalette.switchToActivityTitle'),
        description: i18n.t('shell.commandPalette.switchToActivityDescription'),
        category: commandCategory,
        keybind: 'mod+shift+1',
        icon: Terminal,
        execute: () => setViewMode('activity', { surfaceId: lastActivitySurface() }),
      },
      {
        id: 'redeven.env.switchToWorkbench',
        title: i18n.t('shell.commandPalette.switchToWorkbenchTitle'),
        description: i18n.t('shell.commandPalette.switchToWorkbenchDescription'),
        category: commandCategory,
        keybind: 'mod+shift+2',
        icon: LayoutDashboard,
        execute: () => setViewMode('workbench', { surfaceId: activeSurface(), focusSurface: true }),
      },
      {
        id: 'redeven.env.goToTerminal',
        title: i18n.t('shell.commandPalette.goToTerminalTitle'),
        description: i18n.t('shell.commandPalette.goToTerminalDescription'),
        category: commandCategory,
        keybind: 'mod+shift+t',
        icon: Terminal,
        execute: () => openSurface('terminal', { reason: 'direct_navigation', focus: true, ensureVisible: true }),
      },
      ...(!layout.isMobile() ? [{
        id: 'redeven.env.newTerminalWindow',
        title: i18n.t('shell.commandPalette.newTerminalWindowTitle'),
        description: i18n.t('shell.commandPalette.newTerminalWindowDescription'),
        category: commandCategory,
        icon: Terminal,
        execute: () => openSurfaceInWorkbench('terminal', {
          reason: 'direct_navigation',
          focus: true,
          ensureVisible: true,
          openStrategy: 'create_new',
        }),
      }] : []),
      {
        id: 'redeven.env.goToMonitoring',
        title: i18n.t('shell.commandPalette.goToMonitoringTitle'),
        description: i18n.t('shell.commandPalette.goToMonitoringDescription'),
        category: commandCategory,
        keybind: 'mod+shift+m',
        icon: Activity,
        execute: () => openSurface('monitor', { reason: 'direct_navigation', focus: true, ensureVisible: true }),
      },
      {
        id: 'redeven.env.goToFiles',
        title: i18n.t('shell.commandPalette.goToFilesTitle'),
        description: i18n.t('shell.commandPalette.goToFilesDescription'),
        category: commandCategory,
        keybind: 'mod+shift+f',
        icon: Files,
        execute: () => openSurface('files', { reason: 'direct_navigation', focus: true, ensureVisible: true }),
      },
      ...(!layout.isMobile() ? [{
        id: 'redeven.env.newFileWindow',
        title: i18n.t('shell.commandPalette.newFileWindowTitle'),
        description: i18n.t('shell.commandPalette.newFileWindowDescription'),
        category: commandCategory,
        icon: Files,
        execute: () => openSurfaceInWorkbench('files', {
          reason: 'direct_navigation',
          focus: true,
          ensureVisible: true,
          openStrategy: 'create_new',
        }),
      }] : []),
      {
        id: 'redeven.env.goToCodespaces',
        title: i18n.t('shell.commandPalette.goToCodespacesTitle'),
        description: i18n.t('shell.commandPalette.goToCodespacesDescription'),
        category: commandCategory,
        keybind: 'mod+shift+c',
        icon: Code,
        execute: () => openSurface('codespaces', { reason: 'direct_navigation', focus: true, ensureVisible: true }),
      },
    ];

    list.push({
      id: 'redeven.env.goToWebServices',
      title: i18n.t('shell.commandPalette.goToWebServicesTitle'),
      description: i18n.t('shell.commandPalette.goToWebServicesDescription'),
      category: commandCategory,
      keybind: 'mod+shift+o',
      icon: Globe,
      execute: () => openSurface('ports', { reason: 'direct_navigation', focus: true, ensureVisible: true }),
    });

    if (canUseFlower()) {
      if (pageAskAvailable()) list.push({ id: 'redeven.askFlower', title: i18n.t('flowerTurnLauncher.windowTitle'),
        category: commandCategory, keybind: 'mod+shift+j', allowWhileTyping: true, icon: RediNavigationIcon, execute: () => askCurrentPage(document.activeElement) });
      list.push({
        id: 'redeven.env.goToFlower',
        title: i18n.t('shell.commandPalette.goToFlowerTitle'),
        description: i18n.t('shell.commandPalette.goToFlowerDescription'),
        category: commandCategory,
        keybind: 'mod+shift+a',
        icon: RediNavigationIcon,
        execute: () => openSurface('ai', { reason: 'direct_navigation', focus: true, ensureVisible: true }),
      });
    }

    const runDesktopShellCommand = async (
      actionLabel: string,
      action: () => Promise<boolean>,
    ): Promise<void> => {
      try {
        const handled = await action();
        if (handled) {
          return;
        }
        notify.error(
          i18n.t('shell.notifications.desktopCommandUnavailableTitle'),
          i18n.t('shell.notifications.desktopOnlyMessage', { action: actionLabel }),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        notify.error(
          i18n.t('shell.notifications.failedToOpenDesktopCommandTitle', { action: actionLabel }),
          message || i18n.t('shell.notifications.unknownDesktopShellError'),
        );
      }
    };

    if (desktopShellAvailable) {
      list.push(...buildDesktopShellCommandPaletteEntries({
        labels: {
          category: i18n.t('shell.commandPalette.categories.desktop'),
          title: i18n.t('shell.commandPalette.openEnvironmentTitle'),
          description: i18n.t('shell.commandPalette.openEnvironmentDescription'),
        },
        openEnvironmentLauncher: () => runDesktopShellCommand(i18n.t('shell.commandPalette.openEnvironmentTitle'), openConnectionCenter),
      }));
    }

    list.push(
      {
        id: 'redeven.env.backToDashboard',
        title: i18n.t('shell.commandPalette.backToDashboardTitle'),
        description: i18n.t('shell.commandPalette.backToDashboardDescription'),
        category: commandCategory,
        keybind: 'mod+shift+e',
        icon: Grid3x3,
        execute: () => {
          void openDashboard();
        },
      },
      {
        id: 'redeven.env.openRuntimeSettings',
        title: i18n.t('shell.commandPalette.openRuntimeSettingsTitle'),
        description: i18n.t('shell.commandPalette.openRuntimeSettingsDescription'),
        category: environmentCategory,
        keybind: 'mod+,',
        icon: Settings,
        execute: () => openSettings(),
      },
    );

    if (i18n.source() === 'browser') {
      list.push({
        id: 'redeven.env.changeLanguage',
        title: i18n.t('shell.commandPalette.changeLanguageTitle'),
        description: i18n.t('shell.commandPalette.changeLanguageDescription'),
        category: i18n.t('language.label'),
        icon: Globe,
        execute: () => { if (accessGateVisible()) setLanguageMenuOpenSeq(value => value + 1); else openSettings('appearance'); },
      });
    }

    list.push(
      {
        id: 'redeven.env.reconnect',
        title: i18n.t('shell.commandPalette.reconnectTitle'),
        description: i18n.t('shell.commandPalette.reconnectDescription'),
        category: environmentCategory,
        keybind: 'mod+shift+r',
        icon: Refresh,
        execute: () => {
          void triggerReconnect();
        },
      },
      {
        id: 'redeven.env.copyEnvId',
        title: i18n.t('shell.commandPalette.copyEnvIdTitle'),
        description: i18n.t('shell.commandPalette.copyEnvIdDescription'),
        category: environmentCategory,
        icon: Copy,
        execute: async () => {
          const id = envId() || '';
          if (!id) {
            notify.error(i18n.t('shell.notifications.copyFailedTitle'), i18n.t('shell.notifications.missingEnvironmentId'));
            return;
          }

          try {
            await writeTextToClipboard(id);
            notify.success(i18n.t('shell.notifications.copiedTitle'), i18n.t('shell.notifications.environmentIdCopied'));
          } catch {
            notify.error(i18n.t('shell.notifications.copyFailedTitle'), i18n.t('shell.notifications.clipboardPermissionDenied'));
          }
        },
      },
      {
        id: 'redeven.env.toggleTheme',
        title: i18n.t('shell.themePicker.openLabel'),
        description: i18n.t('shell.themePicker.commandDescription'),
        category: i18n.t('shell.commandPalette.categories.view'),
        keybind: 'mod+shift+l',
        icon: Highlighter,
        execute: () => openSettings('appearance'),
      },
      {
        id: 'redeven.env.savePreviewFile',
        title: i18n.t('shell.commandPalette.savePreviewFileTitle'),
        description: i18n.t('shell.commandPalette.savePreviewFileDescription'),
        category: i18n.t('shell.commandPalette.categories.filePreview'),
        keybind: 'mod+s',
        icon: Files,
        execute: () => {
          void filePreviewWorkspace.activeController().saveCurrent();
        },
      },
      {
        id: 'redeven.env.openCommandPalette',
        title: i18n.t('shell.commandPalette.openCommandPaletteTitle'),
        description: i18n.t('shell.commandPalette.openCommandPaletteDescription'),
        category: generalCategory,
        keybind: 'mod+k',
        icon: Search,
        execute: () => cmd.open(),
      },
    );

    if (canViewAudit()) {
      list.push({
        id: 'redeven.env.openAuditLog',
        title: i18n.t('shell.commandPalette.openAuditLogTitle'),
        description: i18n.t('shell.commandPalette.openAuditLogDescription'),
        category: environmentCategory,
        icon: Activity,
        execute: () => setAuditOpen(true),
      });
    }

    const unregister = cmd.registerAll((standaloneFilePreview ? list.filter(command => command.id === 'redeven.askFlower') : list) as any);
    onCleanup(() => unregister());
  });

  const accessGatePanel = () => (
    <EnvironmentAccessGate
      phase={accessGatePhase()}
      local={isLocalMode()}
      environmentName={environmentName()}
      pending={accessPending()}
      unlocking={accessUnlocking()}
      recoveryBusy={accessRecoveryBusy()}
      retryActive={accessRetryActive()}
      retryDuration={accessRetryDuration()}
      password={accessPassword()}
      secondFactor={!!accessChallenge()}
      recoveryCode={accessRecoveryCode()}
      onToggleRecovery={() => {setAccessRecoveryCode(!accessRecoveryCode());setCurrentAccessPassword('');setCurrentAccessError(null);}}
      onBackToPassword={() => {setAccessChallenge('');setCurrentAccessPassword('');setCurrentAccessError(null);}}
      feedback={accessFeedback()}
      languageMenu={<LanguagePreferenceMenu variant="access_gate" openRequestSeq={languageMenuOpenSeq} notify={notify} />}
      inputRef={(input) => { accessPasswordInput = input; }}
      onPasswordInput={setCurrentAccessPassword}
      onSubmit={submitAccessUnlock}
      onRetry={retryAccessConnection}
      onReload={reloadAccessPage}
    />
  );

  const filePreviewContextValue = {
    get controller() { return filePreviewWorkspace.activeController(); },
    workspace: filePreviewWorkspace,
    openPreview: async (item: FileItem, options?: FilePreviewOpenOptions) => openFilePreview(item, options),
    closePreview: () => filePreviewWorkspace.requestClose(),
    openHtmlLink: (sourcePath: string, href: string, signal: AbortSignal) => openHtmlPreviewLink(href, dirnameAbsolute(sourcePath), signal, {
      adapter: { openMessageFile: openFlowerMessageFile, openMessageURL: openFlowerMessageURL },
      copy: {
        linkUnavailable: i18n.t('flowerSurface.chat.media.linkUnavailable'),
        relativePathUnavailable: i18n.t('flowerSurface.chat.media.relativePathUnavailable'),
        invalidLink: i18n.t('flowerSurface.chat.media.invalidLink'),
        unsupportedLink: i18n.t('flowerSurface.chat.media.unsupportedLink'),
      },
    }),
  } as const;
  const fileBrowserSurfaceContextValue = {
    controller: fileBrowserSurfaceController,
    openBrowser: async (params: {
      path: string;
      homePath?: string;
      title?: string;
      persistenceKey?: string;
      stateScope?: string;
    }) => {
      if (!layout.isMobile() && viewMode() === 'workbench') {
        await openFileBrowserAtPath(params.path, {
          homePath: params.homePath,
          title: params.title,
          openStrategy: 'create_new',
        });
        return;
      }
      setFileBrowserSurfaceHostRequested(true);
      await openFileBrowserSurface({
        input: params,
        controller: fileBrowserSurfaceController,
      });
    },
    closeBrowser: fileBrowserSurfaceController.closeSurface,
  } as const;

  const HeaderNavigation = () => (
    <div class="workspace-header-navigation">
      <TopBarBrandButton
        label={i18n.t('shell.topbar.backToDashboard')}
        tooltip={topBarTooltip(i18n.t('shell.topbar.backToDashboard'))}
        onClick={() => { void openDashboard(); }}
      >
        <img src={headerLogoSrc()} alt="Redeven" class="h-6 w-6 object-contain" data-redeven-logo-theme={theme.resolvedTheme()} />
      </TopBarBrandButton>
      <Show when={!layout.isMobile()}>
        <EnvDisplayModeSwitcher
          mode={viewModeSelection.visual()}
          onChange={(mode) => {
            // Re-selecting the current workspace is explicit navigation back to
            // its retained content. Switching modes still carries the page.
            if (mode === viewMode() && pluginPageOpen()) {
              if (pluginCreationOpen()) leavePluginCreation(() => undefined);
              else closePluginCenter();
              return;
            }
            viewModeSelection.request(mode, {
              surfaceId: activeSurface(),
              focusSurface: mode !== 'activity',
            });
          }}
        />
      </Show>
    </div>
  );

  // IMPORTANT: Settings belongs to Activity navigation and mobile tools. Keep
  // top bars free of settings/theme shortcuts; commands use the same category.
  const HeaderActions = () => (
    <div class="workspace-header-tools">
      <TopBarIconButton label={i18n.t('shell.framework.searchCommands')} onClick={() => cmd.open()}>
        <Search class="size-4" />
      </TopBarIconButton>
      <DownloadTaskButton tooltip={topBarTooltip(i18n.t('shell.topbar.downloads'))} />
    </div>
  );

  const recordActivitySelectionEvent = createUIPresentationEventRecorder<string, EnvActivitySelectionMetadata>({
    surface: 'activity',
    source: (event) => event.metadata?.source ?? 'activity-bar',
  });
  const handleActivitySelectionEvent = (event: UIFirstSelectionEvent<string, EnvActivitySelectionMetadata>) => {
    recordActivitySelectionEvent(event);
    if (event.phase !== 'committed' || event.metadata?.source !== 'activity-bar' || !isBuiltinActivityPage(event.value)) return;
    if (viewMode() !== 'activity' || layout.isMobile() || pluginCreationOpen() || (event.value === 'ai' && !canUseFlower())) {
      syncActivitySelection();
      return;
    }
    const target = event.value;
    batch(() => activateActivitySurface(target));
  };

  const activityFlowerHeaderActions = () => (
    <Show when={activityFlowerPlacement() === 'expanded'}>
      <Tooltip content={i18n.t('shell.flowerCompanion.collapse')} placement="top" delay={0}>
        <button
          type="button"
          class="flower-activity-companion-icon-button"
          aria-label={i18n.t('shell.flowerCompanion.collapse')}
          onClick={() => {
            activityContentHost()?.focus({ preventScroll: true });
            collapseActivityFlowerCompanion(false);
          }}
        >
          <X class="h-4 w-4" />
        </button>
      </Tooltip>
    </Show>
  );

  const renderActivityFlowerCompanion = () => (
    <BottomBarCompanion
      retained={flowerProductMountRequested()}
      visible={activityFlowerCompanionVisible()}
      open={standaloneFilePreview ? activityFlowerPlacement() === 'expanded' : islandPage() !== 'compact'}
      anchor={activityFlowerAnchor()}
      mount={activityFlowerOverlayHost()}
      id="redeven-activity-flower-companion"
      label={i18n.t('shell.nav.flower')}
      anchorEdge={standaloneFilePreview ? 'bottom' : 'top'}
      expandedWidth={standaloneFilePreview || islandPage() === 'chat' ? 544 : islandPage() === 'notice' ? undefined : islandPage() === 'list' ? 396 : 316}
      maxHeight={islandHeight()}
      class={standaloneFilePreview ? 'flower-activity-companion' : 'flower-header-surface'}
      contentHostRef={standaloneFilePreview ? setActivityFlowerCompanionContentHost : undefined}
      isOwnedInteraction={event => event.target instanceof Element && flowerRelatedTarget(event.target)}
      onDismiss={dismissActivityFlowerCompanion}
      onPhaseChange={setActivityFlowerCompanionPhase}
    ><Show when={!standaloneFilePreview}><FlowerHeaderIsland page={islandPage()} rows={islandVisibleRows()} notice={islandNotice()} unreadResults={islandPreview()?.unreadResults ?? 0} counts={islandCounts()} readings={islandDeviceReadings()} conversation={islandActions()}
      filter={islandFilter()} onFilter={setIslandFilter} onDraftHeight={setIslandDraftHeight}
      canAsk={hasRWXPermissions(env()) && !foregroundAskOwner()?.disabled} onAsk={pageAskAvailable() ? () => askCurrentPage() : undefined}
      onResume={() => {
        if (flowerPageInPlace()) {
          const initialThread = !overlayMounted() && productActions()?.threadID();
          openActivityFlowerCompanion({ focusComposer: true });
          if (initialThread) focusActivityFlowerThread(initialThread, true);
        } else if (productActions()) productActions()!.resume();
        else openActivityFlowerCompanion({ focusComposer: true });
      }}
      triggerRef={element => { islandTrigger = element; }} host={setActivityFlowerCompanionContentHost}
      canCompose={Boolean(productActions()?.compose)} onCompose={() => { openActivityFlowerCompanion({ focusComposer: true }); if (overlayConversationOpen()) setOverlayComposePending(true); else productActions()?.compose?.(); }}
      onThread={id => { openActivityFlowerCompanion({ focusComposer: true }); focusActivityFlowerThread(id, overlayConversationOpen()); }}
      onPage={page => batch(() => { setActivityFlowerPresentation('collapsed'); setIslandSheet(page); })} /></Show></BottomBarCompanion>
  );

  const renderIslandConversation = () => <Show when={overlayMounted() && flowerPageInPlace() && activityFlowerCompanionContentHost()}>{host =>
    <Portal mount={host()} ref={element => element.classList.add('flower-activity-product-portal')}><div class="flower-activity-product-root" data-flower-island-conversation data-floe-dialog-surface-host="true">
      <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}>
        <EnvAIPage islandOverlay presentation="companion" draftCoordinator={flowerDraftCoordinator} captureNewConversationContext={captureNewConversationContext}
          engaged={overlayConversationOpen()} transcriptVisible={overlayConversationOpen() && !settingsSession.present()} companionOpen={overlayConversationOpen()}
          companionRegionID="redeven-activity-flower-companion" companionCopy={activityFlowerCompanionCopy()} companionPresenceOwner={false}
          focusRequestScope="activity" focusThreadRequest={overlayThreadRequest()}
          focusComposerRequest={overlayConversationOpen() ? overlayComposerFocusRequest() : 0} onFocusThreadRequestConsumed={id => setOverlayThreadRequest(current => current?.request_id === id ? null : current)}
          onOpenPluginCreation={openPluginCreation} registerIslandActions={setOverlayActions} settingsReturnSurfaceId="ai" />
      </DialogPlacementProvider>
    </div></Portal>}</Show>;

  const renderFlowerProduct = () => (
    <Show when={flowerProductMountRequested() && flowerProductMountHost()}>
      <Portal
        mount={flowerProductMountHost()!}
        ref={(element) => {
          element.classList.add('flower-activity-product-portal');
          setFlowerProductMountContainer(element);
        }}
      >
        <div
          ref={flowerProductPanelRef}
          id="redeven-activity-flower-product"
          class="flower-activity-product-root"
          classList={{ 'flower-activity-product-root-full-page': flowerProductFullSize() }}
          data-floe-dialog-surface-host="true"
          data-presentation={flowerProductPlacement()}
          hidden={!flowerSurfaceVisible() && !retainFlowerPage()}
          aria-hidden={!flowerSurfaceVisible() ? 'true' : undefined}
          inert={!flowerSurfaceVisible()}
        >
          <DialogPlacementProvider
            mode={flowerProductPlacement() === 'workbench' ? 'auto' : 'global'}
            globalZIndex={ENV_APP_FLOATING_LAYER.productModal}
          >
            <EnvAIPage
              draftCoordinator={flowerDraftCoordinator}
              captureNewConversationContext={captureNewConversationContext}
              presentation={flowerProductFullSize() ? 'full' : 'companion'}
              engaged={flowerSurfaceEngaged()}
              transcriptVisible={flowerSurfaceEngaged() && !settingsSession.present()}
              companionPresenceOwner={!accessGateVisible()}
              companionOpen={flowerProductFullSize() || (standaloneFilePreview ? activityFlowerCompanionDetailVisible() : islandPage() === 'chat')}
              companionRegionID="redeven-activity-flower-companion"
              companionSummary={{
                visualText: activityFlowerPresentedSummary().visualText,
                accessibleText: activityFlowerPresentedSummary().accessibleText,
                task: activityFlowerPresentedSummary().task,
                priorityStatus: activityFlowerPresentedSummary().presentationStatus,
                progressKind: activityFlowerPresentedSummary().progressKind,
                progressIdentity: activityFlowerPresentedSummary().progressIdentity,
                ephemeralKind: activityFlowerPresentedSummary().ephemeralKind,
                targetThreadID: activityFlowerPresentedSummary().targetThreadID,
                running: activityFlowerPresentedSummary().presentationStatus === 'running',
              }}
              companionActionLabel={i18n.t('shell.flowerCompanion.summary.openPendingAction')}
              focusRequestScope={flowerProductPlacement() === 'workbench' ? 'workbench' : 'activity'}
              focusThreadRequest={flowerSurfaceVisible() ? activityFlowerFocusRequest() : null}
              focusComposerRequest={flowerSurfaceVisible() && !overlayConversationOpen() ? activityFlowerComposerFocusRequest() : 0}
              mobileThreadsOpen={mobileFlowerThreadsOpen()}
              onMobileThreadsOpenChange={setMobileFlowerThreadsOpen}
              onFocusThreadRequestConsumed={consumeActivityFlowerFocusRequest}
              onCompanionOpenRequest={(threadID) => {
                openActivityFlowerCompanion();
                if (threadID) focusActivityFlowerThread(threadID, overlayConversationOpen());
              }}
              onOpenPluginCreation={standaloneFilePreview ? undefined : openPluginCreation}
              companionCopy={activityFlowerCompanionCopy()}
              headerTrailingActions={standaloneFilePreview ? activityFlowerHeaderActions() : undefined}
              onPresenceChange={standaloneFilePreview ? handleActivityFlowerPresenceChange : undefined}
              onIslandRows={standaloneFilePreview ? undefined : receiveIslandRows}
              registerIslandActions={standaloneFilePreview || layout.isMobile() ? undefined : setProductActions}
              settingsReturnSurfaceId={flowerProductPlacement() === 'workbench'
                ? 'ai'
                : lastActivitySurface() === 'ai' ? ENV_DEFAULT_SURFACE_ID : lastActivitySurface()}
            />
          </DialogPlacementProvider>
        </div>
      </Portal>
      {renderIslandConversation()}
    </Show>
  );

  const renderActivityFlowerAnchor = () => (
    <div
      ref={setActivityFlowerViewportAnchor}
      class="flower-activity-companion-anchor"
      data-activity-flower-companion-anchor
      aria-hidden="true"
    />
  );

  const renderActivityPageLoading = (page: string) => <EnvPageLoading page={page} environment={envId()} />;

  const [mobilePluginContentHost, setMobilePluginContentHost] = createSignal<HTMLElement | null>(null);
  const pluginPanelVisited = createMemo<boolean>(visited => visited || pluginsPanelOpen(), false);
  const activateFromPluginPanel = (action: () => unknown) => {
    if (layout.isMobile() && (mobileNavigationPage() !== 'closed' || afterMobileNavigationClose)) runAfterMobileNavigation(action);
    else return action();
  };
  const renderPluginPanel = () => (
      <AppPanel
        id="redeven-app-switcher"
        open={pluginsPanelOpen()}
        hoverOpened={pluginPanelState().hover}
        mobile={layout.isMobile()}
        mobileContentHost={mobilePluginContentHost()}
        trigger={pluginsPanelTrigger()}
        placement={pluginsPanelPlacement()}
        model={pluginPanelModel()}
        canManagePlugins={Boolean(pluginInventorySource() && canAdmin())}
        onCreatePlugin={() => activateFromPluginPanel(() => openPluginCreation())}
        onOpenDrafts={() => activateFromPluginPanel(() => openPluginDraft('library'))}
        onOpenMarketplace={() => activateFromPluginPanel(() => openPluginCenter(undefined, 'market').catch(reportPluginNavigationFailure))}
        onInstallPlugin={() => activateFromPluginPanel(() => openPluginCenter(undefined, 'install').catch(reportPluginNavigationFailure))}
        onClose={() => updatePluginPanel({ open: false })}
        onOpenCenter={() => activateFromPluginPanel(() => openPluginCenter().catch(reportPluginNavigationFailure))}
        onOpenPluginDetails={(inventoryKey) => activateFromPluginPanel(() => openPluginCenter(inventoryKey).catch(reportPluginNavigationFailure))}
        onOpenPluginSurface={(target) => activateFromPluginPanel(() => openPluginSurface({
          ...target,
        }).catch(reportPluginNavigationFailure))}
        onDropPlugin={(target, placement) => void openPluginSurface(target, { workbenchPlacement: placement }).catch(reportPluginNavigationFailure)}
        externalDockDragController={externalDockDragController()}
        pinnedInventoryKeys={pluginsPanelPlacement() === 'workbench'
          ? pluginPlacementPins().workbenchInventoryKeys
          : pluginPlacementPins().activityInventoryKeys}
        onSetPluginPin={setPluginPin}
      />
  );

  const [mobileToolsRequested, setMobileToolsRequested] = createSignal(false);
  const [mobilePanelDisplayPage, setMobilePanelDisplayPage] = createSignal<'apps' | MobileToolsPage>('more');
  createEffect(() => {
    const page = mobileNavigationPage();
    if (page !== 'closed') { setMobilePanelDisplayPage(page); setMobileToolsRequested(true); }
  });
  const mobilePanelContents = () => <>
    <div ref={setMobilePluginContentHost} hidden={mobilePanelDisplayPage() !== 'apps'} class="mobile-plugin-content-host flex min-h-0 flex-1 flex-col" />
    <Show when={layout.isMobile() && mobileToolsRequested() && mobilePanelDisplayPage() !== 'apps'}>
      <Suspense fallback={<ActivityPageLoading />}><MobileShellTools page={mobilePanelDisplayPage() as MobileToolsPage}
        onPageChange={openMobileTools} onClose={() => closeMobileNavigation(true)}
        onSearch={() => runAfterMobileNavigation(() => cmd.open())}
        onDashboard={() => runAfterMobileNavigation(() => { void openDashboard(); })}
        onSettings={() => runAfterMobileNavigation(() => openSettings('appearance'))}
        onPlugins={() => updatePluginPanel({ open: true, hover: false, trigger: mobileMoreTrigger, placement: 'activity' })}
        manager={downloadManager} /></Suspense>
    </Show>
  </>;

  const renderActivityShell = () => {
    const panelContents = mobilePanelContents();
    return (
    <Shell
      fillParent
      hideMobileNavigationWhenKeyboardOpen
      topBarMobileMode="hidden"
      mobileNavigationActions={[{
        id: 'mobile-more', icon: MoreHorizontal, label: i18n.t('shell.mobileTools.more'),
        buttonRef: (trigger) => { mobileMoreTrigger = trigger; },
        ariaExpanded: () => mobileNavigationPage() !== 'closed' && mobileNavigationPage() !== 'apps',
        ariaControls: 'redeven-mobile-tools', ariaHasPopup: 'dialog',
        badge: () => downloadManager.activeCount() || (downloadManager.tasks().some(task => task.status === 'failed') ? '!' : undefined),
        onClick: () => {
          mobileMoreTrigger?.focus({ preventScroll: true });
          if (mobileNavigationPage() !== 'closed' && mobileNavigationPage() !== 'apps') closeMobileNavigation();
          else openMobileTools();
        },
      }]}
      mobileNavigationPanel={{
        id: mobilePanelDisplayPage() === 'apps' ? 'redeven-app-switcher' : 'redeven-mobile-tools',
        open: mobileNavigationPage() !== 'closed',
        title: mobilePanelDisplayPage() === 'apps' ? i18n.t('uiCopy.app.launcherTitle') : i18n.t('shell.mobileTools.more'),
        header: null,
        class: mobilePanelDisplayPage() === 'apps' ? 'app-mobile-launcher-drawer' : 'mobile-tools-drawer',
        contentClass: 'min-h-0 flex-1 overflow-hidden',
        trigger: mobilePanelDisplayPage() === 'apps' ? pluginsPanelTrigger() : mobileMoreTrigger,
        onOpenChange: (open) => { if (!open) closeMobileNavigation(); },
        onKeyDown: (event) => handleMobileToolsEscape(event, mobileNavigationPage(), () => openMobileTools()),
        onPresenceChange: (present) => {
          if (present || !afterMobileNavigationClose) return;
          const action = afterMobileNavigationClose;
          afterMobileNavigationClose = undefined;
          action();
        },
        children: panelContents,
      }}
      activitySelectionMode="ui-first"
      slotClassNames={{ contentArea: !layout.isMobile() && (!personalUIAvailable() || placementEnvironment() === null) ? 'ml-10 md:ml-12' : undefined,
        activityBar: '[&_button:disabled]:opacity-40 [&_button:disabled]:cursor-default' }}
      onActivitySelectionEvent={handleActivitySelectionEvent}
      sidebarMode="hidden"
      logo={<HeaderNavigation />}
      activityItems={activityItems().map(withFlowerNavigationContext)}
      onActivityReorder={ids => updatePlacement('activity', current => setBarOrder(current, ids))}
      activityBottomItems={activityBottomItems().map(withFlowerNavigationContext)}
      topBarActions={<HeaderActions />}
      topBarAccessory={() => <FlowerHeaderAnchor ref={setActivityHeaderAnchor}/>}
    >
      <div class="h-full min-h-0 overflow-hidden flex flex-col">
        <PageAssetRecoveryNotice reason={viewMode() === 'activity' ? assetRecovery.reason() : null} ready={assetRecoveryReady()} />
        <div
          ref={setActivityContentHost}
          class="flex-1 min-h-0 overflow-hidden relative outline-none"
          data-app-creation-content-host="activity"
          tabindex={-1}
        >
          <div
            ref={setActivityDocumentHost}
            class={`relative h-full min-h-0 ${recoveryBlocking() ? 'pointer-events-none' : ''}`}
            style={{ visibility: pluginPageOpen() ? 'hidden' : undefined }}
            inert={recoveryBlocking() || pluginPageOpen()}
            aria-hidden={recoveryBlocking() || pluginPageOpen() ? 'true' : undefined}
          >
            <Show when={activityContentAvailable()}>
              <ActivityAppsMain
                activeId={workspaceActivityTab}
                activationMode="after-paint"
                renderFallback={renderActivityPageLoading}
                renderError={() => <PageLoadError ready={assetRecoveryReady()} />}
              />
            </Show>
          </div>
          {/* IMPORTANT: Initial unlock is the interactive recovery surface.
              Keep it outside the inert workspace that the lock protects. */}
          <Show when={viewMode() === 'activity' && !activityContentAvailable()}>
            <div class="absolute inset-0"><Show when={accessGatePhase() === 'checking'} fallback={accessGatePanel()}>{renderActivityPageLoading(workspaceActivityTab())}</Show></div>
          </Show>
          <Show when={viewMode() === 'activity' && recoveryVisible()}>
            <Show
              when={accessGatePhase() === 'unlock_required'}
              fallback={(
                <ConnectionRecoveryView
                  retainWorkspace={runtimeConnectionEstablished()}
                  snapshot={recoverySnapshot()}
                  environmentName={environmentName()}
                  onRetry={() => reconnectController.requestImmediateRetry()}
                  onStop={() => reconnectController.stopRetry()}
                />
              )}
            >
              <Show when={accessGatePhase() === 'checking'} fallback={accessGatePanel()}>{renderActivityPageLoading(workspaceActivityTab())}</Show>
            </Show>
          </Show>
        </div>
      </div>

      <Show when={auditOpen()}>
        <AuditLogDialog open envId={envId()} onClose={() => setAuditOpen(false)} />
      </Show>
      <Show when={debugConsoleMountRequested()}>
        <DebugConsoleWindow controller={debugConsole} />
      </Show>
    </Shell>
    );
  };

  const renderWorkbenchContent = () => (
    <div ref={setWorkbenchContentHost} class="relative h-full min-h-0 overflow-hidden outline-none" tabindex={-1} data-app-creation-content-host="workbench">
      <div
        class={`h-full min-h-0 ${recoveryBlocking() ? 'pointer-events-none' : ''}`}
        style={{ visibility: pluginPageOpen() ? 'hidden' : undefined }}
        inert={recoveryBlocking() || workbenchPluginFocusBlocked()}
        aria-hidden={recoveryBlocking() || workbenchPluginFocusBlocked() ? 'true' : undefined}
      >
        <Show when={activityContentAvailable()}>
          <FlowerContextSource id="workbench:canvas" pageID="workbench" pageName="Workbench" mode="workbench">
          <WorkbenchNavigation placement={navigationPlacements().workbench}
            enabled={viewMode() === 'workbench' && !pluginPageOpen() && !settingsSession.present() && !recoveryBlocking()}
            onChange={value => updatePlacement('workbench', () => value)}>{customization => <EnvWorkbenchPage
            dockCustomization={customization}
            inputEnabled={viewMode() === 'workbench' && !workbenchPluginFocusBlocked() && !recoveryBlocking()}
            dockItems={pluginDockItems()}
            registerExternalDockDragController={setExternalDockDragController}
            dockActions={workbenchDockActions()}
            pluginSurfaceHost={{
              coordinator: pluginSurfaceCoordinator,
              confirmationQueue: pluginConfirmationQueue,
              workbenchVisible: () => viewMode() === 'workbench' && !workbenchPluginFocusBlocked(),
              resolveTarget: resolveCurrentPluginSurfaceTarget,
              resolveSurface: resolvePluginSurface,
              refreshInventory: refreshPluginSurfaceInventory,
              onOpenPluginDetails: (inventoryKey) => void openPluginCenter(inventoryKey).catch(reportPluginNavigationFailure),
              onRetirementError: reportPluginSurfaceRetirementError,
            }}
            registerPluginSurfaceController={(controller) => {
              workbenchPluginSurfaceController = controller;
            }}
          />
          }</WorkbenchNavigation>
          </FlowerContextSource>
        </Show>
      </div>
      {/* IMPORTANT: The initial unlock form must remain operable while the
          workspace is inert; never include it in the protected content owner. */}
      <Show when={viewMode() === 'workbench' && !activityContentAvailable()}>
        {accessGatePanel()}
      </Show>
      <Show when={viewMode() === 'workbench' && recoveryVisible()}>
        <Show
          when={accessGatePhase() === 'unlock_required'}
          fallback={(
            <ConnectionRecoveryView
              retainWorkspace={runtimeConnectionEstablished()}
              snapshot={recoverySnapshot()}
              environmentName={environmentName()}
              onRetry={() => reconnectController.requestImmediateRetry()}
              onStop={() => reconnectController.stopRetry()}
            />
          )}
        >
          {accessGatePanel()}
        </Show>
      </Show>
    </div>
  );

  // IMPORTANT: Retain window owners while Settings owns focus and isolation.
  const visiblePluginWindows = createMemo(() => settingsSession.present() || recoveryBlocking() ? [] : activityPluginWindows().filter(window => {
    if (window.owner?.kind === 'center') return pluginCenterOpen();
    if (window.owner?.kind === 'creation') return window.owner.id === pluginCreationOwner();
    // Opening a pinned page must not be obscured by its older ordinary window.
    // Retain that independent document; it becomes available again on other pages.
    const page = pinnedActivityPluginTiles().find(tile => pluginActivityComponentID(tile.item.inventoryKey) === workspaceActivityTab());
    if (page?.item.defaultLaunchTarget && pluginSurfaceTargetKey(page.item.defaultLaunchTarget) === window.targetKey) return false;
    return !pluginPageOpen() && viewMode() === 'activity';
  }));
  const mobilePluginModalOpen = () => layout.isMobile() && visiblePluginWindows().length > 0;

  const standaloneReady = () => runtimeConnectionEstablished() && activityContentAvailable();
  const renderStandalone = () => (
    <div
      ref={bindFlowerShell}
      class="relative h-full min-h-0"
      data-env-service-canvas-window={standaloneTessiven ? true : undefined}
      data-env-file-preview-window={standaloneFilePreview ? true : undefined}
      data-env-service-canvas-ready={standaloneTessiven ? String(standaloneReady()) : undefined}
      data-env-file-preview-ready={standaloneFilePreview ? String(standaloneReady()) : undefined}
    >
      <Show when={standaloneReady()} fallback={(
        <Show when={accessGatePhase() === 'checking' || accessGatePhase() === 'ready'} fallback={accessGatePanel()}>
          <Show when={recoveryVisible()} fallback={standaloneFilePreview ? <ActivityPageLoading /> : renderActivityPageLoading(ENV_TESSIVEN_ACTIVITY_ID)}>
            <ConnectionRecoveryView
              retainWorkspace={runtimeConnectionEstablished()}
              snapshot={recoverySnapshot()}
              environmentName={environmentName()}
              onRetry={() => reconnectController.requestImmediateRetry()}
              onStop={() => reconnectController.stopRetry()}
            />
          </Show>
        </Show>
      )}>
        <ErrorBoundary fallback={() => <PageLoadError ready={assetRecoveryReady()} />}>
          <Suspense fallback={<ActivityPageLoading />}>
            <div class="h-full min-h-0 flex flex-col">
              <Show when={standaloneTessiven && !layout.isMobile()}><div class="h-[var(--redeven-compact-header-height)] shrink-0" data-tessiven-island-titlebar data-redeven-desktop-titlebar-drag-region="true"><FlowerHeaderAnchor ref={setActivityHeaderAnchor} /></div></Show>
              <div class="min-h-0 flex-1"><Show when={standaloneFilePreview} fallback={<EnvTessivenPage registerAsk={tessivenAsk.register} openRequest={tessivenOpenRequest()} visible standalone />}><FilePreviewStandalone /></Show></div>
            </div>
          </Suspense>
        </ErrorBoundary>
      </Show>
      <Show when={standaloneFilePreview}>
        {renderActivityFlowerAnchor()}
      </Show>
    </div>
  );

  const renderMainShell = () => (
    <>
      <div class="h-full min-h-0" data-app-creation-retained-shell>
      <AppViewport>
        <div
          ref={element => { bindFlowerShell(element); setPluginPageBoundsHost(element); }}
          class="relative flex h-full min-h-0 flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
          inert={mobilePluginModalOpen()}
          aria-hidden={mobilePluginModalOpen() ? 'true' : undefined}
          data-redeven-interaction-mode={layout.isMobile() ? 'mobile' : 'desktop'}
          data-env-shell-background
        >
          <KeepAliveStack
            class="redeven-env-shell-stage min-h-0 flex-1"
            activeId={viewMode()}
            activationMode="after-paint"
            views={[
              {
                id: 'activity',
                render: () => (
                  <DialogPlacementProvider
                    mode="global"
                    globalZIndex={ENV_APP_FLOATING_LAYER.productModal}
                  >
                    {renderActivityShell()}
                  </DialogPlacementProvider>
                ),
              },
              {
                id: 'workbench',
                render: () => (
                  <DisplayModePageShell logo={<HeaderNavigation />} actions={<HeaderActions />} topBarAccessory={() => <FlowerHeaderAnchor ref={setWorkbenchHeaderAnchor}/>}>
                    <div class="flex h-full min-h-0 flex-col overflow-hidden">
                      <PageAssetRecoveryNotice reason={viewMode() === 'workbench' ? assetRecovery.reason() : null} ready={assetRecoveryReady()} />
                      <div class="min-h-0 flex-1 overflow-hidden">
                        <ErrorBoundary fallback={() => <PageLoadError ready={assetRecoveryReady()} />}>
                          <Suspense fallback={<ActivityPageLoading />}>
                            {renderWorkbenchContent()}
                          </Suspense>
                        </ErrorBoundary>
                      </div>
                    </div>
                  </DisplayModePageShell>
                ),
              },
            ]}
          />
          <Show when={pluginPagesVisited()}>
            <Suspense><AppPageViewport host={pluginPageBoundsHost()} content={activeContentHost()}
              visible={pluginPageOpen() && !recoveryBlocking()} blocked={mobilePluginModalOpen() || recoveryBlocking()}>
              <AppWorkspaceNavigation mode={viewMode()} page={pluginCreationOpen() ? pluginCreationOwner() === 'library' ? 'history' : 'creation' : 'center'}
                active={pluginPageOpen() && !mobilePluginModalOpen() && !settingsSession.present() && !recoveryBlocking()}
                onNavigate={navigatePluginPage} />
              <div class="relative min-h-0 flex-1 overflow-hidden">
                <Show when={pluginCenterVisited()}>
                  <div class="absolute inset-0" data-redeven-app-center-page data-page-visible={pluginCenterOpen()}
                    style={{ visibility: pluginCenterOpen() ? undefined : 'hidden' }} inert={!pluginCenterOpen()} aria-hidden={!pluginCenterOpen() || undefined}>
                    <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}>
                      <Suspense fallback={<ActivityPageLoading />}>{renderPluginCenter()}</Suspense>
                    </DialogPlacementProvider>
                  </div>
                </Show>
                <Show when={pluginCreationOpen()}>
                  <div class="absolute inset-0" data-redeven-app-creation-page data-page-visible="true">
                    <Show when={pluginSessionAvailable()} fallback={<ActivityPageLoading />}>
                      <Suspense fallback={<ActivityPageLoading />}>{renderPluginCreation()}</Suspense>
                    </Show>
                  </div>
                </Show>
              </div>
            </AppPageViewport></Suspense>
          </Show>
        </div>
      </AppViewport>
      </div>
      <For each={activityPluginWindows()}>
        {(window) => (
          <ActivityAppSurfaceWindow
            resolveSurface={resolvePluginSurface}
            refreshInventory={refreshPluginSurfaceInventory}
            instanceID={window.instanceID}
            returnFocus={window.returnFocus}
            target={window.target()}
            coordinator={pluginSurfaceCoordinator}
            confirmationQueue={pluginConfirmationQueue}
            visible={visiblePluginWindows().includes(window)}
            active={visiblePluginWindows().at(-1) === window}
            focusRequest={activityPluginFocusRequests()[window.instanceID] ?? 0}
            onActivate={activatePluginSurfaceWindow}
            onClosed={closePluginSurfaceWindow}
            serializeClose={(close) => serializePluginPlacementOperation(close)}
            registerRequestClose={(instanceID, close) => {
              if (close) activityPluginCloseRequests.set(instanceID, close);
              else activityPluginCloseRequests.delete(instanceID);
            }}
            onEndPluginSession={endPluginSession}
            onRetirementError={reportPluginSurfaceRetirementError}
          />
        )}
      </For>
      <AppConfirmationDialog queue={pluginConfirmationQueue} />
    </>
  );

  return (
    <GlobalFlowerContextMenu pageAskEnabled={flowerProductPlacement() !== 'full_page'} disabled={flowerTurnLauncherLocked()} enabled={canUseFlower() && hasRWXPermissions(env())} label={i18n.t('flowerTurnLauncher.windowTitle')}
      askSelection={({ context: context_items, title, x, y }) => {
        openFlowerTurnLauncher({ id: createClientId(), source_surface: 'flower_composer', window_title: title, context_items,
          context_action: buildAskFlowerContextAction({ source: 'flower_composer', context_items, executionContext: flowerTurnExecutionContext() }) }, { x, y });
        bindScreenshotSource(undefined);
      }}
      editingLabels={{ undo: i18n.t('editContextMenu.undo'), redo: i18n.t('editContextMenu.redo'), cut: i18n.t('editContextMenu.cut'), copy: i18n.t('editContextMenu.copy'), paste: i18n.t('editContextMenu.paste'), selectAll: i18n.t('editContextMenu.selectAll'), openLink: i18n.t('editContextMenu.openLink'), copyLink: i18n.t('editContextMenu.copyLink') }}
      onError={error => notify.error(i18n.t('shell.notifications.copyFailedTitle'), String(error))} pageOwner={foregroundAskOwner} prepare={prepareGlobalAskFlower}>
    <FlowerContextSources.Provider value={flowerContextSources}><EnvContext.Provider
      value={{
        resourceCacheAccess,
        browserEditorSetupSession,
        managedServiceSession,
        hostApplicationSetupSession,
        hostApplicationOperationSession,
        containerOperationSession,
        flowerScopeKey,
        flowerDraftCoordinator,
        aiReadinessController,
        flowerModelReadResource,
        env_id: envId,
        env,
        localRuntime,
        connect,
        connecting,
        viewMode,
        setViewMode,
        activeSurface,
        lastActivitySurface,
        openSurface,
        goActivity: (surfaceId) => openSurface(surfaceId, { reason: 'direct_navigation', focus: true, ensureVisible: true }),
        workbenchSurfaceActivationSeq,
        workbenchSurfaceActivation,
        consumeWorkbenchSurfaceActivation,
        workbenchOverviewEntrySeq,
        workbenchOverviewEntry,
        consumeWorkbenchOverviewEntry,
        openFileDiff,
        workbenchGitDiffActivation,
        consumeWorkbenchGitDiffActivation,
        workbenchFilePreviewActivationSeq,
        workbenchFilePreviewActivation,
        consumeWorkbenchFilePreviewActivation,
        filesSidebarOpen: filesMobileSidebarOpen,
        terminalSessionsOpen: mobileTerminalSessionsOpen,
        setTerminalSessionsOpen: setMobileTerminalSessionsOpen,
        terminalSessionsTrigger: () => mobileTerminalTrigger,
        setFilesSidebarOpen: setFilesMobileSidebarOpen,
        toggleFilesSidebar: toggleFilesMobileSidebar,
        settingsSeq,
        bumpSettingsSeq,
        setFlowerWorkbenchHost,
        openSettings,
        settingsOpen: settingsSession.present,
        createSettingsFlowerAdapter: createFlowerTurnLauncherAdapter,
        settingsOrigin,
        returnFromSettingsOrigin,
        debugConsoleEnabled: debugConsole.enabled,
        setDebugConsoleEnabled,
        openDebugConsole,
        settingsFocusSeq,
        settingsFocusSection,
        openFlowerTurnLauncher,
        sendFlowerTurn: (input, threadID) => sendFlowerTurn({ ...input, intent: withFlowerTurnExecutionContext(input.intent) }, threadID),
        openFlowerConversation,
        projectAppInventory: () => {
          const projection = pluginInventoryProjection();
          const failed = !!pluginInventoryError() && !pluginInventorySessionState.loading;
          return {
            state: failed ? 'error' : !projection || pluginInventoryError() ? 'loading' : 'ready',
            items: (projection?.items ?? []).flatMap(item => item.appInstanceID ? [{
              appInstanceID: item.appInstanceID,
              displayName: item.displayName,
              launchTarget: item.defaultLaunchTarget,
            }] : []),
          };
        },
        refreshProjectApps: refreshPluginSurfaceInventory,
        openProjectApp: target => {
          if (!canOpenPluginSurfaces()) return Promise.reject(pluginSurfaceFailure());
          return openPluginSurface({ ...target });
        },
        activatePluginSurface,
        revealHostApplication: standaloneFilePreview ? undefined : revealHostApplication,
        revealHostApplicationRequest,
        consumeRevealHostApplicationRequest,
        openTerminalInDirectoryRequestSeq,
        openTerminalInDirectoryRequest,
        openTerminalInDirectory,
        openFileBrowserAtPath,
        openFilePreview,
        flowerWorkingDirectoryActions: standaloneFilePreview ? { ...flowerWorkingDirectoryActions, openWorkingDirectoryInTerminal: undefined } : flowerWorkingDirectoryActions,
        openDocument,
        openFlowerMessageFile,
        openFlowerMessageURL,
        openFlowerCanonicalReferenceTarget,
        openFlowerLinkedFilePreview,
        openFlowerLinkedDirectoryBrowser,
        consumeOpenTerminalInDirectoryRequest,
        aiThreadFocusRequest,
        focusAIThread,
        consumeAIThreadFocusRequest,
      }}
    ><SettingsPanelContext.Provider value={settingsPanelHost}>
      <Show when={!standalone}>
        <Show when={pluginPanelVisited()}><Suspense>{renderPluginPanel()}</Suspense></Show>
        <NavigationMorePanel open={activityMoreOpen()} trigger={activityMoreTrigger()} entries={moreEntries()}
          activeID={pluginPageOpen() ? '' : workspaceActivityTab()}
          onClose={() => setActivityMoreOpen(false)} onPin={id => setBuiltinPinned(id, true)}
          onEmpty={id => activityButtonRefs.get(id)?.focus({ preventScroll: true })}
          onOpen={page => {
            const activate = () => page === 'tessiven' ? openTessiven() : activateActivitySurface(page as EnvActivitySurfaceId);
            if (pluginCreationOpen()) leavePluginCreation(activate); else activate();
          }} />
        <Show when={builtinPinMenu()}>{menu => <FloatingContextMenu
          x={menu().request.clientX} y={menu().request.clientY} focusAnchor={menu().request.trigger}
          ariaLabel={builtinEntries().find(entry => entry.id === menu().page)?.label ?? i18n.t('shell.mobileTools.more')}
          contextMenuKind="activity-builtin-pin" portalScope="viewport" zIndex={ENV_APP_FLOATING_LAYER.pluginContextMenu}
          restoreFocusOnEscape restoreFocusOnTab onDismiss={() => setBuiltinPinMenu(null)}
          items={[{ id: 'unpin', kind: 'action', label: i18n.t('uiCopy.app.unpinFromActivityBar'), icon: PinIcon,
            onSelect: () => {
              const page = menu().page;
              setBuiltinPinMenu(null);
              setBuiltinPinned(page, false);
              queueMicrotask(() => activityMoreTrigger()?.focus({ preventScroll: true }));
            },
          }]} />}</Show>
      </Show>
      <AppPinContextMenu
        request={pluginPinMenu()?.request ?? null}
        ariaLabel={i18n.t('uiCopy.app.pluginMenuLabel', {
          plugin: pluginPinMenuItem()?.displayName ?? i18n.t('uiCopy.app.panelTitle'),
        })}
        informationLabel={i18n.t('uiCopy.app.pluginInformation')}
        pinLabel={pluginPinMenu()?.placement === 'workbench'
          ? i18n.t('uiCopy.app.unpinFromWorkbenchDock')
          : i18n.t('uiCopy.app.unpinFromActivityBar')}
        onClose={() => setPluginPinMenu(null)}
        onSelectInformation={() => {
          const menu = pluginPinMenu();
          if (menu) void openPluginCenter(menu.inventoryKey).catch(reportPluginNavigationFailure);
        }}
        onSelectPin={() => {
          const menu = pluginPinMenu();
          if (!menu) return;
          return setPluginPin(menu.placement, menu.inventoryKey, false);
        }}
      />
      <TerminalSettingsAttachmentsProvider><TerminalSessionCatalogProvider accessReady={Boolean(authorizedSession())}>
        <DownloadContext.Provider value={downloadManager}>
        <FileBrowserSurfaceContext.Provider value={fileBrowserSurfaceContextValue}>
          <FilePreviewContext.Provider value={filePreviewContextValue}>
            <RuntimeUpdateContext.Provider
              value={{
                version: agentVersionModel,
                maintenance: agentMaintenanceController,
                maintenanceContext: runtimeMaintenanceContext,
                refetchMaintenanceContext: refetchRuntimeMaintenanceContext,
              }}
            >
              <Show when={settingsVisited()}><Suspense><EnvSettingsDialog onOpenDocs={() => { setViewMode('activity'); activateActivitySurface('docs'); }} onOpenAutomation={() => { setViewMode("activity"); activateActivitySurface("automation"); }} onOpenServiceCanvas={openTessiven} onOpenPluginCenter={() => void openPluginCenter()} session={settingsSession} panels={settingsPanels()} pluginSettings={{
                get items() { return pluginInventoryProjection()?.items ?? []; }, get ownerScope() { return pluginInventorySource(); },
                get failed() { return Boolean(pluginInventoryError()); },
                get loading() { return pluginInventoryInitialPending(); }, get canManage() { return Boolean(pluginInventorySource() && canAdmin() && env()?.permissions?.can_read && env()?.permissions?.can_write && env()?.permissions?.can_execute); },
                api: pluginLifecycle, refresh: refetchPluginInventory,
              }} onThemeSourceChange={setThemeSourceWithRenderBoundary} onShellThemeChange={setShellThemeWithRenderBoundary} /></Suspense></Show>
              <FloeRegistryRuntime components={components()}>
                <FloeRegistryContributions
                  components={activityPluginContributions()}
                  onError={reportPluginSurfaceRetirementError}
                />
                <Show when={!restartRestorePending()} fallback={(
                  <section class="floe-window-status"><div class="floe-window-status__content" role="status">
                    <h1 class="floe-window-status__title">{i18n.t(restartRestoreFailed() ? 'sessionRestart.failed' : 'sessionRestart.restoring')}</h1>
                  </div></section>
                )}>
                  {/* IMPORTANT: Settings covers every retained work surface, including
                      Redi portals. Keep their DOM and geometry, but block interaction
                      until modal exit completes; the global dialog remains a sibling. */}
                  <div data-env-work-surfaces class="h-full min-h-0" inert={restartPreparing() || settingsSession.present()} aria-hidden={restartPreparing() || settingsSession.present() ? 'true' : undefined}>
                    {standalone ? renderStandalone() : renderMainShell()}
                      <div
                        ref={setActivityFlowerOverlayHost}
                        class="flower-activity-overlay-host"
                        style={{
                          'z-index': ENV_APP_FLOATING_LAYER.flowerCompanion,
                        }}
                        data-activity-flower-overlay-host
                        inert={mobilePluginModalOpen()}
                        aria-hidden={mobilePluginModalOpen() ? 'true' : undefined}
                      />
                      {renderActivityFlowerCompanion()}
                    <Show when={fileBrowserSurfaceHostRequested()}><FileBrowserSurfaceHost /></Show>
                    {renderFlowerProduct()}
                  </div>
                </Show>
                <Show when={restartPreparing()}>
                  <section class="floe-window-status z-[5000]" data-testid="session-restart-preparing"><div class="floe-window-status__content" role="status">
                    <h1 class="floe-window-status__title">{i18n.t('sessionRestart.preparing')}</h1>
                    <p class="floe-window-status__description">{i18n.t('sessionRestart.detail')}</p>
                  </div></section>
                </Show>
                  <Show when={viewMode() !== 'workbench' && activityGitDiff()}>
                    <GitDiffDialog
                      open
                      onOpenChange={(open) => { if (!open) setActivityGitDiff(null); }}
                      item={activityGitDiff()}
                      source={activityGitDiff() ? { kind: 'workspace', repoRootPath: activityGitDiff()!.repoRootPath, workspaceSection: activityGitDiff()!.workspaceSection } : null}
                      title={i18n.t('git.changes.workspaceDiffTitle')}
                      description={activityGitDiff()?.newPath || activityGitDiff()?.path || activityGitDiff()?.oldPath}
                      emptyMessage={i18n.t('gitDiff.empty')}
                      desktopFloatingWindow
                    />
                  </Show>
                  <Show when={!standaloneFilePreview && viewMode() !== 'workbench' && filePreviewHostRequested()}>
                    <FilePreviewHost />
                  </Show>
                  <FlowerTurnLauncherWindow
                    open={flowerTurnLauncherOpen()}
                    intent={flowerTurnLauncherIntent()}
                    onLockedChange={setFlowerTurnLauncherLocked}
                    modelSource={{
                      loadSettings: async () => (await createFlowerTurnLauncherAdapter()).loadSettings(),
                      loadModelDirectory: async refresh => (await createFlowerTurnLauncherAdapter()).loadModelDirectory!(refresh),
                    }}
                    anchor={flowerTurnLauncherAnchor()}
                    onClose={closeFlowerTurnLauncher}
                    onSubmit={submitFlowerTurnLauncher}
                    screenshotSource={() => flowerScreenshotSource}
                    externalScreenshot={() => externalScreenshot}
                  />
              </FloeRegistryRuntime>
            </RuntimeUpdateContext.Provider>
          </FilePreviewContext.Provider>
        </FileBrowserSurfaceContext.Provider>
        </DownloadContext.Provider>
      </TerminalSessionCatalogProvider></TerminalSettingsAttachmentsProvider>
    </SettingsPanelContext.Provider></EnvContext.Provider></FlowerContextSources.Provider></GlobalFlowerContextMenu>
  );
}
