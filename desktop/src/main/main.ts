import { DESKTOP_STORAGE_LOCATIONS_CHANNEL, type DesktopStorageLocation } from '../shared/desktopStorage';
import { OPEN_DOCUMENT_CHANNEL } from '../shared/documentNavigation';
import { HOST_APPLICATION_SETTINGS_CHANNEL } from '../shared/hostApplicationWindowIPC';
import { OPEN_FILE_PREVIEW_WINDOW_CHANNEL } from '../shared/filePreviewWindow';
import { isSessionFilePreviewURL, openFilePreviewWindow } from './filePreviewWindow';
import { resolveRunningSettingsTarget } from './runtimeSettingsTarget';
import { captureAuthorizedPage, captureManualPage, isSessionRootScreenshotURL } from './manualScreenshot';
import { RELEASE_FLOWER_SOURCE_CHANNEL, type DesktopAskFlowerSource, ASK_FLOWER_SOURCE_CHANNEL, SOURCE_SCREENSHOT_CHANNEL, MANUAL_SCREENSHOT_CHANNEL } from '../shared/manualScreenshotIPC';
import { attachDesktopEditContextMenu } from './editContextMenu';
import { desktopRuntimeTargetKindFromID, desktopRuntimeTargetKey } from '../shared/desktopRuntimePlacement';
import { decodeGatewayClientAccessPackage } from './gatewayClientAccess';
import { createRuntimeFlowerReadOwner, awaitRuntimeFlowerRead } from './runtimeFlowerReadOwner';
import { retainDesktopRuntimePlatformFacts } from './desktopRuntimePlatformFacts';
import { ManagedWebEntranceNavigation, redactManagedEntranceAddress, applyManagedWebEntrance } from './managedWebEntranceNavigation';
import { completeTessivenRuntimeHandoff } from './tessivenRuntimeHandoff';
import { registeredTessivenConnections } from './tessivenRegisteredConnections';
import { TessivenRuntimes, withExecutionRuntimePath, type TessivenRuntimeInventory, type TessivenRuntimePath, type TessivenRuntimeTarget } from './tessivenRuntimes';
import { prepareRuntimeAttachmentPartition, clearRuntimeAttachmentPartition, closeRuntimeAttachmentTransport } from './gatewayMemberPartition';
import { manageRuntimeCloud, manageRuntimeGateway, previewRuntimeGateway } from './runtimeControlClient';
import { connectTessivenHost, type TessivenHost, type HostMessage } from './tessivenHost';
import { preflightTessivenSource, requestTessivenTarget } from './runtimeControlClient';
import { isTessivenRuntimePath } from './runtimeTessivenRoutes';
import { environmentAccessBinding, rememberEnvironmentIdentity, selectEnvironmentAccessRoute, removalNeedsAccessReplacement } from './environmentAccess';
import { gatewayServiceStepProgress, finishGatewayServiceStepProgress } from './gatewayServiceProgress';
import {
  completeGatewayStepProgress,
  failGatewayStepProgress,
  gatewayStepProgress,
  GATEWAY_REFRESH_WORKFLOW_STEPS,
  type GatewayWorkflowStepID,
} from './gatewayRefreshProgress';
import { gatewayConnectionFromSetup, verifyGatewayConnectionChange } from './gatewayRegistration';
import { DesktopWelcomeRuntimePoller } from './desktopWelcomeRuntimePoller';
import { devStartupTiming } from './devStartupTiming';
import { RuntimeSessionHandoff, runtimeSessionMatchesTarget, runtimeRestartDocumentMatches } from './runtimeSessionHandoff';
import { sessionRestartDocumentURL, SESSION_RESTART_REOPEN_URL, SESSION_RESTART_CENTER_URL } from './sessionRestartDocument';
import { SESSION_RESTART_INIT, SESSION_RESTART_REGISTER, SESSION_RESTART_PREPARE, SESSION_RESTART_CANCEL, SESSION_RESTART_SUBMIT, SESSION_RESTART_READ, SESSION_RESTART_RESTORED } from '../shared/sessionRestartIPC';
import { localAccessCookieFromHeaders } from './localAccessCookie';
import { DESKTOP_MODEL_SOURCE_RETRY_CHANNEL } from '../shared/desktopSessionContextIPC';
import { EnvironmentManagementConnections } from './environmentManagementConnections';
import { DESKTOP_SECURITY_CHANNEL, parseDesktopSecurityRequest } from '../shared/runtimeSecurity';
import { manageRuntimeSecurity } from './runtimeControlClient';
import { DesktopResourceCache } from './desktopResourceCache';
import { DESKTOP_RESOURCE_CACHE_CHANNEL } from '../shared/resourceCacheIPC';
import { BrowserPackages, browserPackageOwner } from './browserPackage';
import { BROWSER_PACKAGE_CHANNEL, BROWSER_PACKAGE_PROGRESS_CHANNEL, parseBrowserPackageRequest } from '../shared/browserPackageIPC';
import { HostApplicationComponents } from './hostApplicationComponents';
import { RemoteDesktopDeployment, DesktopDeploymentPermissionError } from './remoteDesktopDeployment';
import { loadDesktopServiceKit } from './remoteDesktopServiceKit';
import { runtimeExecutableFromArchive } from './runtimeArchive';
import { REMOTE_DESKTOP_DEPLOYMENT_CHANNEL, REMOTE_DESKTOP_DEPLOYMENT_PROGRESS, parseDesktopDeploymentRequest } from '../shared/remoteDesktopDeployment';
import { HOST_APPLICATION_COMPONENTS_CHANNEL, HOST_APPLICATION_COMPONENTS_PROGRESS, type HostApplicationComponentsRequest } from '../shared/hostApplicationComponents';
import { desktopEnvironmentID } from './desktopPreferences';
import { createDesktopSecretCodec, DevelopmentSecretStorageError } from './developmentSecretStorage';
import { environmentSettingsFailure, withEnvironmentAccessOwner, buildEnvironmentAccessSnapshot, requireEnvironmentAccessHostAvailable, requireEnvironmentAccessCompatible, requireEnvironmentManagementAvailable, type EnvironmentAccessOwner } from './environmentAccessSettings';
import { assertRuntimeFlowerCompatible } from '../shared/runtimeFlowerAccess';
import { isRuntimeFlowerReadinessPath, runtimeFlowerPath, runtimeFlowerMethod, runtimeFlowerMethodAllowed, runtimeFlowerSideStreamPath } from './runtimeFlowerRoutes';
import { certificateCommandArguments, selectDesktopCertificateExport, parseCertificateCommandReport, selectDesktopCertificateImport, runDesktopCertificateCommand, performDesktopCertificateOperation, requireHTTPSCertificateBeforeRestart, type CertificateImport } from './desktopCertificate';
import { DESKTOP_CERTIFICATE_CHANNEL, parseDesktopCertificateRequest, parseDesktopCertificateReport, type DesktopCertificateRequest, type DesktopCertificateReport } from '../shared/desktopCertificate';
import { DesktopTemplateSources } from './templateSources';
import { TEMPLATE_SOURCE_ACQUIRE_CHANNEL, TEMPLATE_SOURCE_CANCEL_CHANNEL } from '../shared/desktopTemplateSources';
import { CodeSpaceBrowserSessions } from './codespaceBrowserSessions';
import { CodeSpaceNativeWindow, CodeSpaceNativeWindowError, codeSpaceWindowFailure } from './codespaceNativeWindows';
import { createLocalNativeCodeSpaceRoute } from './codespaceNativeRoute';
import type { RuntimeAttachmentTransport } from './gatewayMemberTransport';
import { hostname } from 'node:os';
import { prepareGatewayEnvironmentAccess, type GatewayEnvironmentAccess } from './gatewayEnvironmentAccess';
import { createRemoteNativeCodeSpaceRoute } from './codespaceNativeRemote';
import { NativeCodeSpaceProfiles, nativeCodeSpaceIdentity } from './codespaceNativeProfiles';
import { rememberedApplicationCookie, rememberedServiceRequestAllowed, serviceLoginScope, ServiceLoginStore } from './serviceLoginProfile';
import { openServiceLoginMenu, saveServiceLogin, serviceLoginVaultAvailable } from './serviceLoginMenu';
import { ServiceLoginAttempt } from './serviceLoginAttempt';
import type { ServiceAccount } from '../shared/serviceLoginForm';
import { installNativeCodeSpaceSession } from './codespaceNativeSession';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, powerMonitor, safeStorage, session, shell, webContents as electronWebContents, WebContentsView, type Session, type WebContents } from 'electron';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import http, { type ClientRequest, type IncomingMessage } from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { safeLogText } from './logSafety';
import {
  attachManagedRuntimeFromStatus,
  loadManagedRuntimeStartupFromStatus,
  inspectLocalManagedRuntimeProcesses,
  startManagedRuntime,
  stopLocalManagedRuntimeProcesses,
  type ManagedRuntimeProgress,
} from './runtimeProcess';
import {
  ReinstallTargetCoordinator,
  ReinstallTargetCoordinatorError,
  reinstallTargetDescriptorFingerprint,
  type ReinstallTargetDescriptor,
  type ReinstallTargetMode,
  type ReinstallTargetJournal,
  type ReinstallTargetPreview,
} from './reinstallTargetCoordinator';
import {
  currentReinstallTargetJournalForEnvironment,
} from './reinstallTargetJournalSelection';
import {
  cleanupReinstallRuntimePackage,
  installReinstallRuntimePackage,
  prepareReinstallRuntimePackage,
  rollbackReinstallRuntimePackage,
  startReinstallRuntime,
  verifyReinstallRuntimeReady,
  type PreparedReinstallRuntimePackage,
  type ReinstallRuntimePackageProgress,
  type ReinstallRuntimePackageStrategy,
} from './reinstallRuntimePackage';
import {
  reinstallTargetStepProgress,
  type ReinstallTargetProgressPhase,
} from '../shared/desktopReinstallProgress';
import { openReinstallTargetProcessSession } from './reinstallTargetProcess';
import {
	beginRuntimeFlowerAttachmentWrite,
	endRuntimeFlowerAttachmentWrite,
	finishRuntimeFlowerAttachmentOperation,
  trackRuntimeFlowerAttachmentOperation,
} from './runtimeFlowerAttachmentOperationLifecycle';
import { bindRuntimeFlowerStreamOwner } from './runtimeFlowerStreamOwner';
import { buildAppMenuTemplate } from './appMenu';
import { DesktopUpdateCoordinator, type DesktopUpdateAdapter } from './desktopUpdateCoordinator';
import { LinuxPackageUpdateAdapter } from './linuxPackageUpdateAdapter';
import { MacSparkleUpdateAdapter } from './macSparkleUpdateAdapter';
import {
  buildDesktopLastWindowCloseConfirmationModel,
  buildDesktopQuitConfirmationModel,
  buildDesktopQuitImpact,
  shouldConfirmDesktopLastWindowClose,
  shouldConfirmDesktopQuit,
  type DesktopQuitImpact,
  type DesktopQuitSource,
} from './desktopQuitImpact';
import {
  showDesktopConfirmationDialog,
} from './desktopConfirmation';
import { DesktopCodeWorkspacePackageJobStore } from './codeWorkspaceEnginePackageJobs';
import type { DesktopConfirmationDialogModel } from '../shared/desktopConfirmationContract';
import { createDesktopI18n } from '../shared/i18n/desktopI18n';
import type { DesktopTranslationKey } from '../shared/i18n/locales/en-US';
import {
  signOutSavedControlPlane,
  deleteSavedEnvironment,
  deleteSavedRuntimeTarget,
  defaultDesktopPreferencesPaths,
  findLocalEnvironmentByID,
  findCloudEnvironmentByID,
  loadDesktopPreferences,
  rememberLocalEnvironmentUse,
  rememberCloudEnvironmentUse,
  restrictDesktopPreferencesToRedevenCloud,
  markSavedEnvironmentUsed,
  markSavedRuntimeTargetUsed,
  saveDesktopPreferences,
  setLocalEnvironmentPinned,
  setCloudEnvironmentPinned,
  setSavedEnvironmentPinned,
  setSavedRuntimeTargetPinned,
  setDefaultFlowerRuntimeTarget,
  updateLocalEnvironmentSettings,
  upsertSavedControlPlane,
  upsertSavedEnvironment,
  upsertSavedRuntimeTarget,
  validateDesktopSettingsDraft,
  type DesktopPreferences,
  type DesktopSavedEnvironment,
  type DesktopSavedControlPlane,
  type DesktopSavedRuntimeTarget,
} from './desktopPreferences';
import {
  requireRedevenCloudOrigin,
  type RedevenCloudOriginPolicy,
} from '../shared/redevenCloud';
import {
  discoverDesktopWSLDistributions,
  probeDesktopWSLDistribution,
} from './desktopWSL';
import {
  buildLocalEnvironmentDesktopTarget,
  buildManagedLocalRuntimeDesktopTarget,
  desktopSessionKeyFromRuntimeTargetID,
  buildExternalLocalUIDesktopTarget,
  buildGatewayDesktopTarget,
  buildCloudEnvironmentDesktopTarget,
  buildSSHDesktopTarget,
  buildWSLDesktopTarget,
  desktopSessionTargetsReferToSameEnvironment,
  desktopSessionStateKeyFragment,
  externalLocalUIDesktopSessionKey,
  sshDesktopSessionKey,
  type DesktopSessionLifecycle,
  type DesktopSessionKey,
  type DesktopSessionSummary,
  type DesktopSessionTarget,
} from './desktopTarget';
import { desktopSessionContextSnapshotFromTarget } from './desktopSessionContext';
import { buildDesktopRuntimeLaunchPlan, desktopAutoStartRuntimeEnabled } from './desktopLaunch';
import { loadDesktopBundle, type DesktopBundle } from './desktopBundle';
import {
  desktopWelcomeRuntimeHealthForEnvironment,
  desktopWelcomeOnlineRuntimeHealth,
  DesktopWelcomeRuntimeHealthStore,
  type DesktopWelcomeRuntimeHealthProbeEvent,
  type DesktopWelcomeRuntimeHealthProbeResult,
  type DesktopWelcomeRuntimeHealthTarget,
} from './desktopWelcomeRuntimeHealth';
import { canReuseFreshRuntimeOpenPreflight, canAttemptKnownRuntimeBridge, runtimeOpenHasManagementEvidence, createRuntimeOpenConnectionBudget } from './runtimeOpenPreflight';
import { localHostRuntimeLifecyclePlacement } from './localRuntimePlacement';
import {
  resolveConfiguredDesktopCacheRoot,
  desktopProductCacheRoot,
  resolveConfiguredDesktopTempRoot,
  resolveConfiguredDesktopUserDataRoot,
} from './statePaths';
import {
  buildBlockedLaunchIssue,
  buildControlPlaneIssue,
  buildDesktopWelcomeSnapshot,
  desktopRuntimeConnectionTargetID,
  buildRemoteConnectionIssue,
  type BuildDesktopWelcomeSnapshotArgs,
} from './desktopWelcomeState';
import { hydrateWelcomeLocalEnvironmentRuntimeState } from './desktopWelcomeRuntimeState';
import { defaultDesktopStateStorePath, DesktopStateStore } from './desktopStateStore';
import {
  GatewayStore,
  defaultGatewayStorePath,
  gatewayBindingAudience,
  gatewayRecordToSource,
  gatewayRecordToSourceWithCatalog,
  gatewayRecordToSourceWithError,
  retireRuntimeAttachmentObservation,
  gatewayRecordSSHPasswordRef,
  stableGatewayID,
  type GatewayRecord,
} from './gatewayStore';
import {
  buildPairingCompleteRequest,
  assertGatewayPairingChallenge,
  assertGatewayPairingCompleteResponse,
  completeGatewayPairing,
  createGatewayPairingMaterial,
  pairingChallengeRequest,
  pairingChallengeRequestWithCode,
  GatewayTrustError,
  type GatewaySecretStore,
} from './gatewayTrust';
import {
  GatewayClientError,
  GatewayClient,
  type GatewayCatalogResponse,
  redactGatewayDiagnosticValue,
} from './gatewayClient';
import {
  GatewayLifecycleManager,
  GatewayNotManageableError,
  GatewayReinstallRequiredError,
  GatewayServiceStartRequiredError,
  GatewayServiceUpdateRequiredError,
  GatewayServiceUnavailableError,
  type GatewayLifecycleProgressSink,
  type GatewayStartPolicy,
} from './gatewayLifecycleManager';
import type { GatewayServiceDeepProbe } from './gatewayServiceHost';
import { isProtectedAppearanceKey, DesktopThemeState } from './desktopThemeState';
import { createLocalAppearanceRequest } from './localAppearanceRequest';
import { AppearanceError } from '../shared/appearanceChoice';
import {
  buildCodespaceLoadingDocumentURL,
  type CodespaceLoadingWindowCopy,
} from './codespaceLoadingDocument';
import { DesktopLanguageState } from './desktopLanguageState';
import { DesktopDiagnosticsRecorder } from './diagnostics';
import { DesktopDownloadWriter } from './desktopDownloadWriter';
import { DesktopWelcomeSnapshotOrder } from './desktopWelcomeSnapshotOrder';
import {
  DesktopOperationFailureError,
  desktopOperationFailurePresentation,
  runtimeAccessVerificationFailure,
  isDesktopOperationFailureError,
  operationFailureFromUnknown,
} from './desktopOperationFailure';
import { desktopOperationFailureFromBlockedLaunchReport } from './runtimeBlockedLaunchFailure';
import {
  RuntimeLifecycleStepFailureError,
  RuntimeLifecycleWorkflow,
  runtimeLifecyclePlanPatchPreservingObservedHistory,
  runtimeLifecycleStepIDFromError,
  type RuntimeLifecyclePlanPatch,
} from './runtimeLifecycleWorkflow';
import {
  runtimeLifecyclePlanAfterProcessInventory,
  runtimeLifecyclePlanIncludingStep,
} from './runtimeLifecycleExecutionPlan';
import {
  RuntimeLifecycleCoordinator,
  RuntimeLifecycleInProgressError,
  runtimeLifecycleFingerprint,
  runtimeLifecycleTargetKey,
  type RuntimeLifecycleIntent,
  type RuntimeLifecycleOperationSnapshot,
} from './runtimeLifecycleCoordinator';
import {
  LauncherOperationRegistry,
  launcherOperationProgress,
  supersededEnvironmentOperationKeys,
  type LauncherOperationAttemptIdentity,
} from './launcherOperations';
import {
	invalidateRuntimeFlowerAccessOnStatus,
	parseRuntimeFlowerJSON,
	readRuntimeFlowerHTTPResponse,
	requestRuntimeFlowerHTTP as runtimeFlowerRequestHTTP,
  openRuntimeFlowerHTTPStream,
  runtimeFlowerPrivateBridgeHeaders,
  runtimeFlowerComputerFrame,
  runtimeFlowerToolImage,
  runtimeFlowerMessageFile,
  requestRuntimeFlowerWithAccess,
	runtimeFlowerInvalidJSONError,
  type RuntimeFlowerHTTPResponse,
} from './runtimeFlowerHTTP';
import {
  materializeRuntimeFlowerAttachmentPreview,
  runtimeFlowerMessageAttachment,
  requestRuntimeFlowerAttachmentPreviewWithAccess,
} from './runtimeFlowerAttachmentPreview';
import {
  desktopPrivateBridgeRequestHeaders,
  desktopRequestSourceScope,
  requireLocalUIBridgeURL,
  resolveDesktopSessionTransport,
  shouldFailDesktopSessionMainDocument,
  type DesktopSessionTransport,
} from './desktopSessionTransport';
import {
  desktopLoopbackBrowserDisplayURL,
  desktopLoopbackProtectedRouteURL,
  isAllowedAppNavigation,
  sessionRootNavigationAction,
  isAllowedWebServiceWindowNavigation,
  isDesktopLoopbackWebServiceURL,
  resolveDesktopLoopbackBrowserAddress,
  resolveWebServiceBrowserAddress,
  routeDesktopLoopbackTargetRequest,
  routeWebServiceTargetRequest,
  webServiceBrowserDisplayURL,
} from './navigation';
import { resolveBundledRuntimePath, resolveDesktopBundleRoot, resolveHostApplicationWindowPreloadPath, resolveSessionPreloadPath, resolveUtilityPreloadPath, resolveWebServiceBrowserPreloadPath, resolveWelcomeRendererPath } from './paths';
import { REMOTE_DESKTOP_FILES_CHANNEL } from '../shared/hostApplicationWindowIPC';
import { attachHostApplicationWindow } from './hostApplicationWindow';
import { HostApplicationPreparationWindows } from './hostApplicationPreparationWindows';
import { HOST_APPLICATION_PREPARATION_CHANNEL, HOST_APPLICATION_PREPARATION_CLOSED_CHANNEL, hostApplicationPreparationDocument, updateHostApplicationPreparationDocument, validHostApplicationPreparationView, type HostApplicationPreparationRequest, type HostApplicationPreparationResult } from '../shared/hostApplicationPreparation';
import { buildWebServiceBrowserDocumentURL } from './webServiceBrowserDocument';
import { webServiceBrowserContentBounds } from '../shared/webServiceBrowserLayout';
import { openWebServiceInSystemBrowser } from './webServiceBrowserExternal';
import { isMarkedWebServiceUpstreamUnavailable, isMarkedWebServiceReservedPath } from './webServiceBrowserProxyFailure';
import { isWebServiceBrowserDevToolsShortcut } from './webServiceBrowserShortcuts';
import { buildWebServiceReservedPathDocumentURL, performWebServiceReservedPathIntent, webServiceAddressCopiedCSS } from './webServiceReservedPathDocument';
import { localizedWebServiceUnavailableDocumentURL, isWebServiceUnavailableRetryIntent, showWebServiceRetryFeedback } from './webServiceUnavailableDocument';
import {
  startWebServiceLoopbackGateway,
  type WebServiceLoopbackGateway,
} from './webServiceLoopbackGateway';
import {
  DEFAULT_RUNTIME_PROBE_TIMEOUT_MS as DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
  probeLocalRuntimeBridgeHealth,
  probeLocalRuntimeBridgeStartup,
  probeExternalLocalUIStartup,
} from './runtimeState';
import { desktopFailureForRuntimePlacementBridgeReadiness } from './runtimePlacementBridgeReadiness';
import {
  RuntimeControlError,
  connectCloudLink,
  disconnectCloudLink,
  getCloudLinkStatus,
  getRuntimeAccessSettings,
  saveRuntimeAccessSettings,
  parseRuntimeAccessSettings,
  type RuntimeAccessSettings,
} from './runtimeControlClient';
import { desktopSessionRuntimeHandleFromManagedRuntime, type DesktopSessionRuntimeHandle } from './sessionRuntime';
import {
  parseManagedSSHRuntimeProbeResult,
  ensureManagedSSHRuntimeReady,
  buildManagedRuntimeAuthorityCommand,
  openManagedSSHRuntimeProcessSession,
  probeManagedSSHRuntimeStatus,
  type DesktopSSHRuntimeProgress,
} from './sshRuntime';
import {
  containerListCommand,
  containerInspectCommand,
  containerRuntimeExecCommand,
  containerStartCommand,
  containerRuntimeDaemonStatusCommand,
  containerRuntimeProbeCommand,
  containerRuntimeCommandFailureStatus,
  containerRuntimePlatformProbeCommand,
  parseContainerPlatformProbeOutput,
  parseContainerListOutput,
  parseContainerInspectJSON,
  prepareRuntimeContainerLifecycleTarget,
  resolveRuntimeContainerPlacement,
  type DesktopRuntimeContainerResolution,
  type DesktopRuntimeContainerResolver,
} from './containerRuntime';
import { parseLaunchReport } from './launchReport';
import {
  createLocalRuntimeHostExecutor,
  createSSHRuntimeHostExecutor,
  createWSLRuntimeHostExecutor,
} from './runtimeHostAccess';
import {
  openManagedLinuxRuntimeProcessSession,
  probeManagedLinuxRuntime,
  probeManagedLinuxRuntimeStatus,
} from './managedLinuxRuntime';
import {
  DefaultDesktopSSHTransportManager,
  DesktopSSHTransportAuthenticationError,
  DesktopSSHRemoteCommandError,
  DesktopSSHTransportInterruptedError,
  DesktopSSHTransportUnavailableError,
} from './sshTransportManager';
import {
  startRuntimePlacementBridgeSession,
  type RuntimePlacementBridgeSession,
  type RuntimePlacementBridgeTermination,
} from './runtimePlacementBridgeSession';
import {
  RuntimePlacementBridgeRegistry,
  type RuntimePlacementBridgeLease,
  type RuntimePlacementBridgeAttachment,
  type RuntimePlacementBridgeRecord,
} from './runtimePlacementBridgeRegistry';
import { observeRuntimePlacementBridge } from './runtimePlacementBridgeObservation';
import {
  RuntimeProcessCommandError,
  RuntimeProcessIdentityBlockedError,
  desktopRuntimeProcessStopTargetCount,
  requireDesktopRuntimeProcessIdentity,
  type DesktopRuntimeProcessInventory,
  type DesktopRuntimeProcessStopResult,
} from './runtimeProcessInventory';
import { startDesktopModelSource, type ManagedDesktopModelSource } from './desktopModelSource';
import {
  prepareDesktopRuntimeUploadAsset,
  pruneDesktopRuntimePackageCache,
  runtimeProcessHelperArchiveFromRuntimePackage,
  runtimePackageCacheRoot,
  runtimeReleaseFetchPolicy,
} from './runtimePackageCache';
import {
  codeWorkspaceEnginePackageCacheRoot,
  prepareCodeWorkspaceEnginePackage,
} from './codeWorkspaceEnginePackageCache';
import {
  PUBLIC_REDEVEN_RELEASE_BASE_URL,
  buildDesktopSSHReleaseAssetURL,
  resolveDesktopSSHRemotePlatform,
  type DesktopSSHRemotePlatform,
} from './sshReleaseAssets';
import {
  ensureRuntimePlacementReady,
  managedContainerRuntimeBinaryPath,
  openContainerRuntimeProcessSession,
  type RuntimePlacementProgress,
} from './runtimePlacementManager';
import {
  type ManagedRuntimeLifecycleOperation,
} from './environmentOpenCoordinator';
import { installStdioBrokenPipeGuards } from './stdio';
import type { StartupReport } from './startup';
import {
  projectCloudEnvironmentToLocalRuntimeTarget,
  localEnvironmentStateKind,
  localEnvironmentAccess,
  localEnvironmentCloudID,
  localEnvironmentCloudOrigin,
  localEnvironmentPublicID,
  type DesktopLocalEnvironmentState,
} from '../shared/desktopLocalEnvironmentState';
import {
  desktopCloudEnvironmentID,
  type DesktopCloudEnvironmentRecord,
} from '../shared/desktopCloudEnvironment';
import {
  exchangeProviderDesktopConnectAuthorization,
  fetchProviderAccount,
  fetchProviderDiscovery,
  fetchCloudEnvironments,
  queryCloudEnvironmentRuntimeHealth,
  refreshProviderDesktopAccessToken,
  revokeProviderDesktopAuthorization,
  requestDesktopOpenSession,
  requestCloudRuntimeLinkAuthorization,
} from './cloudClient';
import {
  buildControlPlaneAuthorizationBrowserURL,
  createPendingControlPlaneAuthorization,
  isPendingControlPlaneAuthorizationExpired,
  type PendingControlPlaneAuthorization,
} from './controlPlaneAuthorization';
import { DesktopProviderRequestError } from './cloudTransport';
import {
  applyRestoredWindowState,
  attachDesktopWindowStatePersistence,
  restoreBrowserWindowBounds,
} from './windowState';
import {
  closedWindowSnapshot,
  liveTrackedBrowserWindow,
  snapshotWebContentsIdentity,
  trackBrowserWindow,
  type DesktopClosedWindowSnapshot,
  type DesktopTrackedWindow,
} from './windowRecord';
import { resolveDesktopWindowSpec } from './windowSpec';
import {
  attachDesktopWindowChromeBroadcast,
  buildDesktopWindowChromeOptions,
  desktopWindowChromeSnapshotForWindow,
} from './windowChrome';
import {
  buildConsoleMessageDetail,
  buildPreloadErrorDetail,
  buildRenderProcessGoneDetail,
  buildWindowLifecycleContext,
  shouldCaptureElectronBootstrapConsoleMessage,
} from './windowLifecycleDiagnostics';
import { performDesktopShellWindowCommand } from './desktopShellWindowCommands';
import {
  CANCEL_DESKTOP_SETTINGS_CHANNEL,
  LOAD_DESKTOP_SETTINGS_CHANNEL,
  parseDesktopSettingsRequest,
  type DesktopSettingsResult,
  type SaveDesktopSettingsRequest,
  SAVE_DESKTOP_SETTINGS_CHANNEL,
  type DesktopSettingsDraft,
  type SaveDesktopSettingsResult,
} from '../shared/settingsIPC';
import {
  CANCEL_RUNTIME_FLOWER_STREAM_CHANNEL,
  REQUEST_RUNTIME_FLOWER_CHANNEL,
  CANCEL_RUNTIME_FLOWER_READ_CHANNEL,
  RUNTIME_FLOWER_COMPUTER_MEDIA_PATH,
  RUNTIME_FLOWER_TOOL_IMAGE_PATH,
  RUNTIME_FLOWER_STREAM_EVENT_CHANNEL,
  START_RUNTIME_FLOWER_STREAM_CHANNEL,
  normalizeRuntimeFlowerStreamID,
  normalizeRuntimeFlowerStreamRequest,
  type RuntimeFlowerError,
  type RuntimeFlowerRequest,
  type RuntimeFlowerRequestResult,
  type RuntimeFlowerStreamEvent,
  type RuntimeFlowerStreamStartResult,
} from '../shared/runtimeFlowerIPC';
import {
  CANCEL_RUNTIME_FLOWER_ATTACHMENT_CHANNEL,
  COMMIT_RUNTIME_FLOWER_ATTACHMENT_CHANNEL,
  PREPARE_RUNTIME_FLOWER_ATTACHMENT_CHANNEL,
  PREVIEW_RUNTIME_FLOWER_ATTACHMENT_CHANNEL,
  RUNTIME_FLOWER_ATTACHMENT_CHUNK_SIZE_BYTES,
  RUNTIME_FLOWER_ATTACHMENT_PROGRESS_CHANNEL,
  WRITE_RUNTIME_FLOWER_ATTACHMENT_CHUNK_CHANNEL,
  normalizeRuntimeFlowerAttachmentChunkRequest,
  normalizeRuntimeFlowerAttachmentOperationRequest,
  normalizeRuntimeFlowerAttachmentPrepareRequest,
  normalizeRuntimeFlowerAttachmentPreviewRequest,
  type RuntimeFlowerAttachmentCancelResponse,
  type RuntimeFlowerAttachmentChunkResponse,
  type RuntimeFlowerAttachmentCommitResponse,
  type RuntimeFlowerAttachmentPrepareRequest,
  type RuntimeFlowerAttachmentPrepareResponse,
  type RuntimeFlowerAttachmentProgress,
  type RuntimeFlowerAttachmentPreviewRequest,
  type RuntimeFlowerAttachmentPreviewResponse,
} from '../shared/runtimeFlowerAttachmentIPC';
import {
  DESKTOP_STATE_GET_CHANNEL,
  DESKTOP_STATE_KEYS_CHANNEL,
  DESKTOP_STATE_REMOVE_CHANNEL,
  DESKTOP_STATE_SET_CHANNEL,
  normalizeDesktopStateKey,
  normalizeDesktopStateSetPayload,
} from '../shared/stateIPC';
import {
  DESKTOP_THEME_GET_SNAPSHOT_CHANNEL,
  DESKTOP_THEME_SET_SHELL_THEME_CHANNEL,
  DESKTOP_THEME_SAVE_CUSTOM_CHANNEL,
  DESKTOP_THEME_REMOVE_CUSTOM_CHANNEL,
  DESKTOP_THEME_SET_SOURCE_CHANNEL,
  desktopRendererThemeSnapshot,
} from '../shared/desktopThemeIPC';
import {
  DESKTOP_LANGUAGE_GET_SNAPSHOT_CHANNEL,
  DESKTOP_LANGUAGE_SET_PREFERENCE_CHANNEL,
} from '../shared/desktopLanguageIPC';
import {
  DESKTOP_UPDATE_GET_SNAPSHOT_CHANNEL,
  DESKTOP_UPDATE_OPEN_REQUESTED_CHANNEL,
  DESKTOP_UPDATE_PERFORM_ACTION_CHANNEL,
  DESKTOP_UPDATE_SNAPSHOT_UPDATED_CHANNEL,
  normalizeDesktopUpdateAction,
  unsupportedDesktopUpdateSnapshot,
  type DesktopUpdateActionResponse,
  type DesktopUpdateSnapshot,
} from '../shared/desktopUpdateIPC';
import { DESKTOP_WINDOW_CHROME_GET_SNAPSHOT_CHANNEL } from '../shared/windowChromeIPC';
import {
  DESKTOP_SHELL_OPEN_WINDOW_CHANNEL,
  normalizeDesktopShellOpenWindowRequest,
} from '../shared/desktopShellWindowIPC';
import {
  DESKTOP_SHELL_WINDOW_COMMAND_CHANNEL,
  normalizeDesktopShellWindowCommandRequest,
  type DesktopShellWindowCommandResponse,
} from '../shared/desktopShellWindowCommandIPC';
import {
  DESKTOP_SHELL_RUNTIME_MAINTENANCE_CONTEXT_CHANNEL,
  DESKTOP_SHELL_RUNTIME_MAINTENANCE_STARTED_CHANNEL,
  DESKTOP_SHELL_RUNTIME_ACTION_CHANNEL,
  normalizeDesktopShellRuntimeMaintenanceStartedNotification,
  normalizeDesktopShellRuntimeActionRequest,
  type DesktopShellRuntimeMaintenanceActionPlan,
  type DesktopShellRuntimeMaintenanceContext,
  type DesktopShellRuntimeMaintenanceMethod,
  type DesktopShellRuntimeActionResponse,
} from '../shared/desktopShellRuntimeIPC';
import {
  DESKTOP_DASHBOARD_URL,
  DESKTOP_SHELL_OPEN_DASHBOARD_CHANNEL,
  DESKTOP_SHELL_OPEN_EXTERNAL_URL_CHANNEL,
  normalizeDesktopShellOpenExternalURLRequest,
  type DesktopShellOpenExternalURLResponse,
} from '../shared/desktopShellExternalURLIPC';
import {
  DESKTOP_SHELL_OPEN_CODESPACE_WINDOW_CHANNEL,
  normalizeDesktopShellOpenCodespaceWindowRequest,
  type DesktopShellOpenCodespaceWindowRequest,
  type DesktopShellOpenCodespaceWindowResponse,
} from '../shared/desktopShellCodespaceWindowIPC';
import {
  MANAGED_ENTRANCE_REQUEST, MANAGED_ENTRANCE_RESPONSE, MANAGED_ENTRANCE_CANCEL,
  DESKTOP_SHELL_OPEN_WEB_SERVICE_WINDOW_CHANNEL,
  normalizeDesktopShellOpenWebServiceWindowRequest,
  type DesktopShellOpenWebServiceWindowResponse,
  type NormalizedDesktopShellOpenWebServiceWindowRequest,
} from '../shared/desktopShellWebServiceWindowIPC';
import {
  DESKTOP_SHELL_OPEN_SERVICE_CANVAS_WINDOW_CHANNEL,
  normalizeDesktopShellOpenServiceCanvasWindowRequest,
  type DesktopShellOpenServiceCanvasWindowResponse,
} from '../shared/desktopShellServiceCanvasWindowIPC';
import { LOCAL_UI_ENV_APP_ENTRY_PATH } from './localUIURL';
import {
  DESKTOP_WEB_SERVICE_BROWSER_ACTION_CHANNEL,
  DESKTOP_WEB_SERVICE_BROWSER_GET_STATE_CHANNEL,
  DESKTOP_WEB_SERVICE_BROWSER_STATE_UPDATED_CHANNEL,
  normalizeDesktopWebServiceBrowserAction,
  type DesktopWebServiceBrowserAction,
  type DesktopWebServiceBrowserActionResponse,
  type DesktopWebServiceBrowserState,
} from '../shared/desktopWebServiceBrowserIPC';
import {
  DESKTOP_DOWNLOAD_ABORT_CHANNEL,
  DESKTOP_DOWNLOAD_COMPLETE_CHANNEL,
  DESKTOP_DOWNLOAD_OPEN_CHANNEL,
  DESKTOP_DOWNLOAD_PREPARE_CHANNEL,
  DESKTOP_DOWNLOAD_REVEAL_CHANNEL,
  DESKTOP_DOWNLOAD_WRITE_CHANNEL,
  normalizeDesktopDownloadAbortRequest,
  normalizeDesktopDownloadActionRequest,
  normalizeDesktopDownloadCompleteRequest,
  normalizeDesktopDownloadPrepareRequest,
  normalizeDesktopDownloadWriteRequest,
} from '../shared/desktopDownloadIPC';
import {
  DESKTOP_CODE_WORKSPACE_CANCEL_CHANNEL,
  DESKTOP_CODE_WORKSPACE_PACKAGE_CHUNK_CHANNEL,
  DESKTOP_CODE_WORKSPACE_PACKAGE_CHUNK_SIZE_BYTES,
  DESKTOP_CODE_WORKSPACE_PACKAGE_DISPOSE_CHANNEL,
  DESKTOP_CODE_WORKSPACE_PACKAGE_PREPARE_CHANNEL,
  DESKTOP_CODE_WORKSPACE_PROGRESS_CHANNEL,
  normalizeDesktopCodeWorkspaceCancelRequest,
  normalizeDesktopCodeWorkspacePackageChunkRequest,
  normalizeDesktopCodeWorkspacePackageDisposeRequest,
  normalizeDesktopCodeWorkspacePackagePrepareRequest,
  terminalDesktopCodeWorkspaceProgress,
  type DesktopCodeWorkspacePackageChunkResponse,
  type DesktopCodeWorkspacePackageDisposeResponse,
  type DesktopCodeWorkspacePackagePrepareResponse,
  type DesktopCodeWorkspaceProgress,
  type DesktopCodeWorkspaceProgressPhase,
  type DesktopCodeWorkspaceProgressSnapshot,
} from '../shared/desktopCodeWorkspaceIPC';
import {
  DESKTOP_LAUNCHER_ACTION_PROGRESS_CHANNEL,
  DESKTOP_LAUNCHER_GET_SNAPSHOT_CHANNEL,
  DESKTOP_LAUNCHER_PERFORM_ACTION_CHANNEL,
  DESKTOP_LAUNCHER_SNAPSHOT_UPDATED_CHANNEL,
  type DesktopLauncherActionProgress,
  type DesktopLauncherOperationSnapshot,
  normalizeDesktopLauncherActionRequest,
  type DesktopLauncherActionFailure,
  type DesktopLauncherActionFailureCode,
  type DesktopLauncherActionFailureScope,
  type DesktopLauncherActionKind,
  type DesktopLauncherActionRequest,
  type DesktopLauncherActionResult,
  type DesktopLauncherActionSuccess,
  type DesktopEnvironmentRegistrationUpsert,
  type EnvironmentRegistrationRef,
  type DesktopLauncherOperationNextAction,
  type DesktopComponentTaskProgress,
  type DesktopLauncherSurface,
  type DesktopWelcomeSnapshot,
  type DesktopWelcomeEntryReason,
  type DesktopWelcomeIssue,
} from '../shared/desktopLauncherIPC';
import { DESKTOP_LAUNCHER_GET_SSH_CONFIG_HOSTS_CHANNEL } from '../shared/desktopSSHConfig';
import {
  DESKTOP_LAUNCHER_LIST_RUNTIME_CONTAINERS_CHANNEL,
  normalizeDesktopRuntimeContainerListRequest,
  type DesktopRuntimeContainerListResponse,
} from '../shared/desktopContainerRuntime';
import {
  DESKTOP_SESSION_APP_READY_CHANNEL,
  DESKTOP_SESSION_CONTEXT_GET_CHANNEL,
  DESKTOP_PROVIDER_SESSION_RENEW_CHANNEL,
  DESKTOP_SESSION_TRANSPORT_RECOVERY_GET_CHANNEL,
  DESKTOP_SESSION_TRANSPORT_RECOVERY_RETRY_CHANNEL,
  DESKTOP_SESSION_TRANSPORT_RECOVERY_STOP_CHANNEL,
  DESKTOP_SESSION_TRANSPORT_RECOVERY_UPDATED_CHANNEL,
  type DesktopSessionAppReadyPayload,
  type DesktopSessionContextSnapshot,
  type DesktopSessionTransportRecoverySnapshot,
} from '../shared/desktopSessionContextIPC';
import {
  desktopControlPlaneKey,
  normalizeControlPlaneOrigin,
  type DesktopControlPlaneSummary,
  type DesktopCloudAccessPoint,
  type DesktopCloudEnvironment,
  type DesktopCloudEnvironmentRuntimeHealth,
} from '../shared/cloud';
import {
  desktopGatewayCanManageService,
  type DesktopGatewayDiagnosis,
  type DesktopGatewayDiagnosisProbeResult,
  type DesktopGatewayManagedProbe,
  type DesktopGatewayServiceState,
  type DesktopGatewaySource,
  type DesktopGatewaySyncState,
} from '../shared/desktopGateway';
import {
  DEFAULT_DESKTOP_SSH_BOOTSTRAP_STRATEGY,
  DEFAULT_DESKTOP_SSH_RELEASE_BASE_URL,
  DEFAULT_DESKTOP_SSH_RUNTIME_ROOT,
  desktopSSHAuthority,
  normalizeDesktopSSHEnvironmentDetails,
  type DesktopSSHEnvironmentDetails,
} from '../shared/desktopSSH';
import {
  buildDesktopRuntimeMaintenanceRequirement,
  classifyDesktopRuntimeBlockedLaunchReport,
  desktopRuntimeMaintenanceForRuntimeService,
  type DesktopRuntimeBlockedClassification,
  type DesktopRuntimeHealth,
  type DesktopRuntimeMaintenanceRequirement,
} from '../shared/desktopRuntimeHealth';
import type { DesktopOperationFailurePresentation } from '../shared/desktopOperationFailure';
import {
  desktopRuntimeControlStatusAvailable,
  defaultRuntimeControlStatusForRunningState,
  desktopRuntimeControlStatusMissing,
  type DesktopRuntimePresence,
  type DesktopRuntimeControlStatus,
} from '../shared/desktopRuntimePresence';
import { buildDesktopRuntimeOperationPlans } from '../shared/desktopRuntimeOperationPlanner';
import { desktopRuntimePackageStateFromRuntimeService } from '../shared/desktopRuntimePackageState';
import {
  desktopRuntimePlacementStateRoot,
  desktopRuntimeTargetID,
  desktopRuntimeTargetAutoStatusDetectionEnabled,
  type DesktopRuntimeHostAccess,
  type DesktopRuntimePlacement,
  type DesktopRuntimeTargetID,
} from '../shared/desktopRuntimePlacement';
import {
  resolveDesktopPlatformCapabilities,
} from '../shared/desktopPlatformCapabilities';
import {
  DESKTOP_WSL_REFRESH_CHANNEL,
  DESKTOP_WSL_REGISTER_CHANNEL,
  DESKTOP_WSL_SET_DEFAULT_CHANNEL,
  type DesktopWSLActionResponse,
  type DesktopWSLDiscoverySnapshot,
} from '../shared/desktopWSL';
import {
  desktopOpenConnectionLocation,
  openConnectionProgress,
  type DesktopOpenConnectionLocation,
  type DesktopOpenConnectionPhase,
  type DesktopOpenConnectionProgress,
} from '../shared/desktopOpenConnectionProgress';
import {
  desktopRuntimeLifecycleLocation,
  type DesktopRuntimeLifecycleOperation,
  type DesktopRuntimeLifecyclePhase,
  type DesktopRuntimeLifecycleProgress,
  type DesktopRuntimeLifecycleStepID,
} from '../shared/desktopRuntimeLifecycleProgress';
import {
  desktopProviderCatalogFreshness,
  desktopProviderRemoteRouteState,
  type DesktopControlPlaneSyncState,
  type DesktopProviderRemoteRouteState,
} from '../shared/providerEnvironmentState';
import {
  RUNTIME_SERVICE_COMPATIBILITY_EPOCH,
  normalizeRuntimeServiceSnapshot,
  runtimeServiceCloudLinkBinding,
  runtimeServiceSupportsCloudLink,
  runtimeServiceOpenReadinessLabel,
  runtimeServiceIsOpenable,
  runtimeServiceAllowsOpenAttempt,
  runtimeServiceNeedsDesktopUpdate,
  runtimeServiceNeedsRuntimeUpdate,
  runtimeServiceHasActiveWork,
  formatRuntimeServiceWorkload,
  runtimeServiceWorkloadCounts,
  type RuntimeServiceCloudLinkBinding,
  type RuntimeServiceSnapshot,
} from '../shared/runtimeService';
import {
  buildDesktopLocalRuntimeOpenPlan,
  desktopRuntimeProviderBindingMatches,
} from '../shared/localRuntimeSupervisor';

import { desktopCloudEnvironmentOpenRoute } from '../shared/environmentManagementPrinciples';
import { loadDesktopSSHConfigHosts } from './sshConfigHosts';
import { createCloudSessionRenewal, isCloudSessionRenewalDocument } from './cloudSessionRenewal';

const cloudSessionRenewals = new WeakMap<DesktopSessionRecord, () => Promise<boolean>>();

type OpenDesktopWelcomeOptions = Readonly<{
  surface?: DesktopLauncherSurface;
  entryReason?: DesktopWelcomeEntryReason;
  issue?: DesktopWelcomeIssue | null;
  selectedEnvironmentID?: string;
  focusFlowerSettings?: boolean;
  stealAppFocus?: boolean;
}>;

type DesktopWindowSurface = 'utility' | 'session';
type DesktopUtilityWindowKind = 'launcher';

type DesktopUtilityWindowState = Readonly<{
  surface: DesktopLauncherSurface;
  entryReason: DesktopWelcomeEntryReason;
  issue: DesktopWelcomeIssue | null;
  selectedEnvironmentID: string;
  navigationRevision: number;
  flowerSettingsFocusRevision: number;
}>;

type DesktopSessionRecord = {
  document_generation: string;
  runtime_target_key?: string;
  restart_capable: boolean;
  restart_handoff?: RuntimeSessionHandoff;
  bridge_lease?: RuntimePlacementBridgeLease;
  gateway_member_transport?: RuntimeAttachmentTransport;
  gateway_attachment_version?: number;
  gateway_failure_unsubscribe?: () => void;
  session_key: DesktopSessionKey;
  target: DesktopSessionTarget;
  startup: StartupReport;
  transport: DesktopSessionTransport;
  entry_url: string;
  display_url: string;
  allowed_base_url: string;
  root_window: DesktopTrackedWindow;
  child_windows: Map<string, DesktopTrackedWindow>;
  codespace_browser: CodeSpaceBrowserSessions;
  codespace_native: Map<string, CodeSpaceNativeWindow>;
  web_service_windows: Map<string, DesktopTrackedWindow>;
  web_service_loopback_gateways: Map<string, WebServiceLoopbackGateway>;
  session_partition: string;
  diagnostics: DesktopDiagnosticsRecorder;
  runtime_handle: DesktopSessionRuntimeHandle | null;
  transport_recovery_session: RuntimePlacementBridgeSession | null;
  transport_recovery_snapshot: DesktopSessionTransportRecoverySnapshot | null;
  unsubscribe_transport_recovery: (() => void) | null;
  steal_app_focus_on_ready: boolean;
  lifecycle: DesktopSessionLifecycle;
  initial_load_completion: Promise<void>;
  resolve_initial_load: (() => void) | null;
  reject_initial_load: ((error: Error) => void) | null;
  app_ready_state: DesktopSessionAppReadyPayload['state'] | '';
  app_ready_timings?: DesktopSessionAppReadyPayload['timings'];
  env_app_ready: boolean;
  open_started_at_unix_ms: number;
  window_created_at_unix_ms: number;
  document_loaded_at_unix_ms?: number;
  initial_load_failure_message: string;
  closing: boolean;
};

type DesktopControlPlaneAccessState = Readonly<{
  access_token: string;
  access_expires_at_unix_ms: number;
  authorization_expires_at_unix_ms: number;
}>;

type DesktopControlPlaneSyncRecord = Readonly<{
  sync_state: DesktopControlPlaneSyncState;
  last_sync_attempt_at_ms: number;
  last_sync_error_code: string;
  last_sync_error_message: string;
}>;

type GatewaySyncRecord = Readonly<{
  connection_id: string;
  sync_state: DesktopGatewaySyncState;
  background_sync_running: boolean;
  last_sync_attempt_at_ms: number;
  last_synced_at_ms: number;
  last_sync_error_code: string;
  last_sync_error_message: string;
  source?: DesktopGatewaySource;
}>;

type GatewaySyncOperationMode = 'auto' | 'sync' | 'refresh_catalog';

type GatewaySyncOperationPriority = 'background' | 'foreground';

type GatewaySyncTaskRecord = Readonly<{
  priority: GatewaySyncOperationPriority;
  token: symbol;
  controller: AbortController;
  task: Promise<DesktopGatewaySource>;
}>;

type GatewaySyncProgressObserver = Readonly<{
  signal?: AbortSignal;
  onGatewayServiceProgress?: GatewayLifecycleProgressSink;
  onStage?: (stage: GatewayWorkflowStepID) => void;
}>;

class GatewaySyncCanceledError extends Error {
  constructor(message = 'Gateway sync was canceled.') {
    super(message);
    this.name = 'AbortError';
  }
}

type LocalEnvironmentRuntimeRecord = Readonly<{
  environment_id: string;
  label: string;
  startup: StartupReport;
  runtime_handle: DesktopSessionRuntimeHandle;
}>;

type RuntimeFlowerTarget = Readonly<{
  record: LocalEnvironmentRuntimeRecord | RuntimePlacementBridgeRecord;
  local_environment: DesktopLocalEnvironmentState | null;
}>;

type SSHRuntimeReadyRecord = Readonly<{
  runtime_key: `ssh:${string}`;
  environment_id: string;
  label: string;
  details: DesktopSSHEnvironmentDetails;
  startup: StartupReport;
}>;

type RuntimePlacementReadyRecord = Readonly<{
  runtime_key: string;
  environment_id: string;
  label: string;
  target_id: DesktopRuntimeTargetID;
  host_access: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
  runtime_pid?: number;
  runtime_started_at_unix_ms?: number;
  runtime_service?: RuntimeServiceSnapshot;
}>;

type RuntimeOpenPreflightCacheDecision = 'known_bridge_verified' | 'fresh_health_reused' | 'health_refreshed' | 'fresh_health_retry_refreshed';

type SavedRuntimeTargetState = Readonly<{
  running: boolean;
  startup?: StartupReport;
  local_ui_url: string;
  open_connection_required?: boolean;
  runtime_service?: RuntimeServiceSnapshot;
  runtime_control_status: DesktopRuntimeControlStatus;
  maintenance?: DesktopRuntimeMaintenanceRequirement;
  placement?: DesktopRuntimePlacement;
  binary_path?: string;
  transport_observation?: 'recovering' | 'unavailable';
}>;

type RuntimePlacementInspectionState = Readonly<SavedRuntimeTargetState & {
  ready_record?: RuntimePlacementReadyRecord;
  runtime_target_available?: boolean;
}>;


type PreparedExternalTargetResult = Readonly<
  | {
      ok: true;
      startup: StartupReport;
    }
  | {
      ok: false;
      entryReason: DesktopWelcomeEntryReason;
      issue: DesktopWelcomeIssue;
    }
>;

type CreateBrowserWindowArgs = Readonly<{
  targetURL: string;
  stateKey: string;
  role: 'launcher' | 'session_root' | 'session_child' | 'codespace_child' | 'web_service_child';
  parent?: BrowserWindow;
  frameName?: string;
  sessionPartition?: string;
  diagnostics?: DesktopDiagnosticsRecorder | null;
  stealAppFocus?: boolean;
  chrome?: 'desktop' | 'native';
  preload?: 'desktop' | 'web_service_browser' | 'none';
  onWindowOpen?: (url: string, parent: BrowserWindow, frameName: string) => void;
  onWillNavigate?: (url: string, event: Electron.Event) => void;
  onDidFinishLoad?: (win: BrowserWindow) => void;
  onDidFailLoad?: (details: Readonly<{
    win: BrowserWindow;
    errorCode: number;
    errorDescription: string;
    validatedURL: string;
    isMainFrame: boolean;
  }>) => void;
  onClosed?: (win: DesktopClosedWindowSnapshot) => void;
  presentOnReadyToShow?: boolean;
  deferInitialLoad?: boolean;
}>;

const utilityWindows = new Map<DesktopUtilityWindowKind, DesktopTrackedWindow>();
const hostApplicationPreparations = new HostApplicationPreparationWindows<DesktopTrackedWindow>(
  record => Boolean(liveTrackedBrowserWindow(record)),
  record => liveTrackedBrowserWindow(record)?.close(),
);
const browserPackages = new BrowserPackages(bundledRuntimeExecutablePath, () => path.join(desktopProductCacheRoot(), 'browser-package-cache'));
const browserPackageOwners = new Set<number>();
const remoteDesktopDeployment = new RemoteDesktopDeployment();
const remoteDesktopDeploymentOwners = new Set<number>();
const hostApplicationComponents = new HostApplicationComponents(bundledRuntimeExecutablePath, () => path.join(desktopProductCacheRoot(), 'native-application-components'));
const hostApplicationComponentOwners = new Set<number>();
const observedPreparationWindows = new WeakSet<BrowserWindow>();
const hostApplicationPreparationObservers = new Set<number>();
const utilityWindowState = new Map<DesktopUtilityWindowKind, DesktopUtilityWindowState>([
  ['launcher', {
    surface: 'connect_environment',
    entryReason: 'app_launch',
    issue: null,
    selectedEnvironmentID: '',
    navigationRevision: 0,
    flowerSettingsFocusRevision: 0,
  }],
]);
const utilityWindowKindByWebContentsID = new Map<number, DesktopUtilityWindowKind>();
const UTILITY_WINDOW_KINDS = ['launcher'] as const;
const sessionsByKey = new Map<DesktopSessionKey, DesktopSessionRecord>();
type RuntimeRestartWindow = {
  previous: DesktopSessionRecord;
  handoff: RuntimeSessionHandoff;
  targetKey: string;
  environmentID: string;
  hostAccess: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
  operationKey: string;
  statusURL: string;
  detached: boolean;
};
const runtimeRestartWindows = new Map<number, RuntimeRestartWindow>();
const sessionKeyByWebContentsID = new Map<number, DesktopSessionKey>();
type DesktopWebServiceBrowserController = Readonly<{
  partition: string;
  loginScope: string | null;
  temporaryLogin: boolean;
  windowRecord: DesktopTrackedWindow;
  contentView: WebContentsView;
  navigate: (address: string) => DesktopWebServiceBrowserActionResponse;
  perform: (action: DesktopWebServiceBrowserAction) => Promise<DesktopWebServiceBrowserActionResponse>;
  refreshAppearance: () => void;
  snapshot: () => DesktopWebServiceBrowserState;
  accessMode: NormalizedDesktopShellOpenWebServiceWindowRequest['access_mode'];
  presentation: NormalizedDesktopShellOpenWebServiceWindowRequest['presentation'];
  targetURL: string;
  navigateProtectedRoute: (url: string, entrance?: NormalizedDesktopShellOpenWebServiceWindowRequest['managed_entrance']) => DesktopWebServiceBrowserActionResponse;
}>;
const webServiceBrowserByToolbarWebContentsID = new Map<number, DesktopWebServiceBrowserController>();
const webServiceWindowOpenTasks = new Map<string, { identity: string; task: Promise<DesktopShellOpenWebServiceWindowResponse> }>();
const retiringServicePartitions = new Map<string, Promise<void>>();

function refreshWebServicePresentation(): void {
  for (const controller of webServiceBrowserByToolbarWebContentsID.values()) {
    controller.refreshAppearance();
  }
}
const sessionCloseTasks = new Map<DesktopSessionKey, Promise<void>>();
const desktopDiagnosticsHookSessions = new WeakSet<Session>();
const directDesktopSessionTasks = new Map<string, Promise<Session>>();
const confirmedFinalWindowCloseWebContentsIDs = new Set<number>();
const windowStateCleanup = new Map<BrowserWindow, () => void>();
const desktopDownloadWriter = new DesktopDownloadWriter(() => desktopLanguageState().getSnapshot().resolved_locale);
let lastFocusedSessionKey: DesktopSessionKey | null = null;
let quitPhase: 'idle' | 'confirming' | 'requested' | 'shutting_down' | 'update_installing' = 'idle';
let desktopPreferencesCache: DesktopPreferences | null = null;
let desktopPreferencesLoadPromise: Promise<DesktopPreferences> | null = null;
let desktopPreferencesMutationTail: Promise<void> = Promise.resolve();
let redevenCloudCleanupIssue: DesktopWelcomeIssue | null = null;
const desktopPlatformCapabilities = resolveDesktopPlatformCapabilities(process.platform);
let desktopWSLDiscoverySnapshot: DesktopWSLDiscoverySnapshot | null = null;
let desktopStateStoreCache: DesktopStateStore | null = null;
let gatewayStoreCache: GatewayStore | null = null;
let gatewayLifecycleManagerCache: GatewayLifecycleManager | null = null;
let reinstallTargetCoordinatorCache: ReinstallTargetCoordinator | null = null;
let desktopBundleCache: DesktopBundle | null = null;
let desktopThemeStateCache: DesktopThemeState | null = null;
let desktopLanguageStateCache: DesktopLanguageState | null = null;
let desktopUpdateCoordinatorCache: DesktopUpdateCoordinator | null = null;
let linuxPackageUpdateAdapterCache: LinuxPackageUpdateAdapter | null = null;
let desktopUpdatePreparationTask: Promise<void> | null = null;
const controlPlaneAccessStateByKey = new Map<string, DesktopControlPlaneAccessState>();
const controlPlaneSyncStateByKey = new Map<string, DesktopControlPlaneSyncRecord>();
const providerRuntimeHealthByControlPlaneKey = new Map<string, Map<string, DesktopCloudEnvironmentRuntimeHealth>>();
const gatewaySyncStateByID = new Map<string, GatewaySyncRecord>();
const gatewayAccessResults = new Map<string, NonNullable<DesktopGatewaySource['environments'][number]['last_access_result']>>();

function recordGatewayAccessResult(gatewayID: string, envID: string,
  status: NonNullable<DesktopGatewaySource['environments'][number]['last_access_result']>['status']): void {
  gatewayAccessResults.set(JSON.stringify([gatewayID, envID]), { status, checked_at_unix_ms: Date.now() });
  broadcastDesktopWelcomeSnapshots();
}
const gatewayDiagnosisByID = new Map<string, DesktopGatewayDiagnosis>();
const gatewaySyncTaskByID = new Map<string, GatewaySyncTaskRecord>();
const supersededGatewaySyncTaskTokens = new Set<symbol>();

function supersedeGatewaySyncTask(gatewayID: string): void {
  const taskRecord = gatewaySyncTaskByID.get(gatewayID);
  if (taskRecord) {
    supersededGatewaySyncTaskTokens.add(taskRecord.token);
    if (!taskRecord.controller.signal.aborted) {
      taskRecord.controller.abort(new DOMException('Gateway sync was superseded.', 'AbortError'));
    }
  }
  gatewaySyncTaskByID.delete(gatewayID);
}

function abortSignalAny(signals: readonly (AbortSignal | undefined)[]): AbortSignal | undefined {
  const activeSignals = signals.filter((signal): signal is AbortSignal => Boolean(signal));
  if (activeSignals.length === 0) {
    return undefined;
  }
  if (activeSignals.length === 1) {
    return activeSignals[0];
  }
  const controller = new AbortController();
  const abort = (signal: AbortSignal) => {
    if (!controller.signal.aborted) {
      controller.abort(signal.reason ?? new DOMException('Operation canceled.', 'AbortError'));
    }
  };
  for (const signal of activeSignals) {
    if (signal.aborted) {
      abort(signal);
      break;
    }
    signal.addEventListener('abort', () => abort(signal), { once: true });
  }
  return controller.signal;
}

function isAbortLikeError(error: unknown): boolean {
  const candidate = error as { name?: unknown; code?: unknown } | null;
  return candidate?.name === 'AbortError' || candidate?.code === 'ABORT_ERR';
}
const pendingControlPlaneAuthorizationsByState = new Map<string, PendingControlPlaneAuthorization>();
const controlPlaneSyncTaskByKey = new Map<string, Promise<Readonly<{
  preferences: DesktopPreferences;
  controlPlane: DesktopSavedControlPlane;
}>>>();
let localEnvironmentRuntimeRecord: LocalEnvironmentRuntimeRecord | null = null;
const localRuntimeMaintenanceByEnvironmentID = new Map<string, DesktopRuntimeMaintenanceRequirement>();
const sshRuntimeReadyByKey = new Map<`ssh:${string}`, SSHRuntimeReadyRecord>();
const sshRuntimeMaintenanceByKey = new Map<`ssh:${string}`, DesktopRuntimeMaintenanceRequirement>();
const runtimePlacementMaintenanceByTargetID = new Map<DesktopRuntimeTargetID, DesktopRuntimeMaintenanceRequirement>();
const runtimePlacementBridgeRegistry = new RuntimePlacementBridgeRegistry(
  handleRuntimePlacementBridgeSettlement,
  (record, state) => {
    console.info('[redeven:model-source]', JSON.stringify({
      environment_id: record.environment_id, runtime_started_at: record.startup.started_at_unix_ms,
      connection_generation: record.session.getRecoverySnapshot().generation,
      phase: state.phase, ...(state.phase === 'failed' ? { code: 'MODEL_SOURCE_EXITED', message: state.message } : {}),
    }));
  },
);
const runtimePlacementReadyByTargetID = new Map<DesktopRuntimeTargetID, RuntimePlacementReadyRecord>();
const pendingRuntimePlacementOpenByTargetID = new Map<DesktopRuntimeTargetID, Promise<DesktopLauncherActionResult | null>>();
const managedEnvironmentOpenRecoveryAttemptsByTargetID = new Map<DesktopRuntimeTargetID, number>();
// Retry only the connection to the same Runtime within the Open budget.
// Transport failure never authorizes restarting the Runtime.
const MANAGED_ENVIRONMENT_OPEN_BRIDGE_START_RETRY_DELAYS_MS = [250, 500] as const;
const launcherOperationRemovalTimers = new Map<string, ReturnType<typeof setTimeout>>();
const launcherOperations = new LauncherOperationRegistry(handleLauncherOperationChange);
const runtimeLifecycleCoordinator = new RuntimeLifecycleCoordinator();
const desktopSSHTransportManager = new DefaultDesktopSSHTransportManager({
  windowsAskPassExecutable: app.isPackaged
    ? path.join(process.resourcesPath, 'native', 'redeven-ssh-askpass.exe')
    : path.join(app.getAppPath(), '.bundle', 'windows-ssh', 'redeven-ssh-askpass.exe'),
});
const desktopWelcomeSnapshotOrder = new DesktopWelcomeSnapshotOrder();
const welcomeRuntimeHealthStore = new DesktopWelcomeRuntimeHealthStore(
  () => broadcastDesktopWelcomeSnapshots(),
  recordWelcomeRuntimeProbeEvent,
);
const desktopDevToolsEnabled = ['1', 'true', 'yes', 'on'].includes(
  String(process.env.REDEVEN_DESKTOP_OPEN_DEVTOOLS ?? '').trim().toLowerCase(),
);
const DESKTOP_PROTOCOL_SCHEME = 'redeven';
const CONTROL_PLANE_ACCESS_TOKEN_EXPIRY_SKEW_MS = 15_000;
const CONTROL_PLANE_SYNC_POLL_INTERVAL_MS = 15_000;
const GATEWAY_CATALOG_SYNC_POLL_INTERVAL_MS = 15_000;
const GATEWAY_CATALOG_STALE_AFTER_MS = 30_000;
const WELCOME_RUNTIME_POLL_INTERVAL_MS = 5_000;
const DESKTOP_RUNTIME_STARTUP_TIMEOUT_MS = 30_000;
const REINSTALL_OPERATION_TIMEOUT_MS = 15 * 60_000;
const DESKTOP_SESSION_INITIAL_LOAD_TIMEOUT_MS = 15_000;
const DESKTOP_STALE_WINDOW_MESSAGE = 'That window was already closed. Desktop refreshed the environment list.';
const DESKTOP_PROVIDER_RECONNECT_MESSAGE = 'Desktop needs fresh provider authorization before it can open or connect this provider Environment.';
const DESKTOP_GPU_TILE_MEMORY_BUDGET_MB = 2048;
const pendingDesktopDeepLinks: string[] = [];
let controlPlaneSyncPollTimer: NodeJS.Timeout | null = null;
let welcomeRuntimePollTimer: NodeJS.Timeout | null = null;
let gatewaySyncPollTimer: NodeJS.Timeout | null = null;

// Apply before Electron is ready so Chromium sizes compositor tile memory for desktop Workbench surfaces.
app.commandLine.appendSwitch('force-gpu-mem-available-mb', String(DESKTOP_GPU_TILE_MEMORY_BUDGET_MB));
installStdioBrokenPipeGuards();

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

function runtimeFlowerRetryAfterMs(value: unknown): number | undefined {
  const retryAfterMs = Number(value);
  return Number.isFinite(retryAfterMs) && retryAfterMs >= 0 ? Math.floor(retryAfterMs) : undefined;
}

function runtimeFlowerError(code: string, message: string, status?: number, retryAfterMs?: number, data?: unknown): RuntimeFlowerError {
  return {
    code: compact(code) || 'runtime_flower_error',
    message: compact(message) || 'Redi request failed.',
    ...(Number.isInteger(status) ? { status } : {}),
    ...(typeof retryAfterMs === 'number' ? { retryAfterMs } : {}),
    ...(data === undefined ? {} : { data }),
  };
}

function runtimeFlowerErrorFromUnknown(error: unknown): RuntimeFlowerError {
  const record = error as { code?: unknown; message?: unknown; status?: unknown; statusCode?: unknown; retryAfterMs?: unknown; data?: unknown };
  const status = Number(record?.status ?? record?.statusCode);
  return runtimeFlowerError(
    compact(record?.code) || 'runtime_flower_error',
    error instanceof Error ? error.message : compact(record?.message) || String(error),
    Number.isInteger(status) ? status : undefined,
    runtimeFlowerRetryAfterMs(record?.retryAfterMs),
    record?.data,
  );
}

function runtimeFlowerTimeoutError(code: string, message: string): Error {
  const error = new Error(message);
  Object.assign(error, { code });
  return error;
}

class RuntimeFlowerTransportError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : compact(cause) || 'Redi runtime response was unavailable.', { cause });
    this.name = 'RuntimeFlowerTransportError';
    if (cause && typeof cause === 'object' && 'code' in cause) {
      Object.assign(this, { code: compact((cause as { code?: unknown }).code) });
    }
  }
}

const runtimeFlowerAccessCookies = new Map<string, string>();
const runtimeFlowerTargetInFlight = new Map<string, Promise<RuntimeFlowerTarget>>();
const RUNTIME_FLOWER_READINESS_TIMEOUT_MS = 15_000;
const RUNTIME_FLOWER_BOOTSTRAP_REQUEST_TIMEOUT_MS = 10_000;
const RUNTIME_FLOWER_ATTACHMENT_MAX_BYTES = 64 * 1024 * 1024;
const RUNTIME_FLOWER_STREAMS_PER_SENDER = 8;
const RUNTIME_FLOWER_STREAMS_GLOBAL = 64;

type RuntimeFlowerStreamOperation = {
  key: string;
  streamID: string;
  bridgeLease?: RuntimePlacementBridgeLease;
  sender: WebContents;
  request?: ClientRequest;
  settled: boolean;
  releaseOwner?: () => void;
};

const runtimeFlowerStreamOperations = new Map<string, RuntimeFlowerStreamOperation>();

type RuntimeFlowerAttachmentOperation = {
  key: string;
  sender: WebContents;
  request: ClientRequest;
  response: Promise<RuntimeFlowerHTTPResponse>;
  expectedOffset: number;
  totalBytes: number;
	footer: Buffer;
	accessCacheKey: string;
	settled: boolean;
	writeInFlight?: boolean;
  senderDestroyedListener?: () => void;
};

const runtimeFlowerAttachmentOperations = new Map<string, RuntimeFlowerAttachmentOperation>();

function runtimeFlowerBaseURL(record: LocalEnvironmentRuntimeRecord | RuntimePlacementBridgeRecord): string {
  return requireLocalUIBridgeURL(record.startup);
}

function bundledRuntimeExecutablePath(): string {
  return resolveBundledRuntimePath({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
    developmentBundleRoot: process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT,
  });
}

function bundledComputerResources(): Record<string, string> {
  if (process.platform === 'win32') return {};
  const root = resolveDesktopBundleRoot({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
    developmentBundleRoot: process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT,
  });
  const resources = path.join(root, 'computer');
  return {
    REDEVEN_COMPUTER_HOST_HELPER_PATH: path.join(resources, 'redevenComputerHost.mjs'),
    REDEVEN_COMPUTER_NODE_PATH: path.join(resources, 'node'),
    REDEVEN_COMPUTER_EXCLUDED_WINDOW_OWNER_PID: String(process.pid),
    ...(process.platform === 'darwin' ? { REDEVEN_COMPUTER_NATIVE_HELPER_PATH: path.join(resources, 'redeven-computer-host') } : {}),
  };
}

function resolveDesktopBundleVersion(): string {
  const clean = [
    process.env.REDEVEN_DESKTOP_BUNDLE_VERSION,
    process.env.REDEVEN_DESKTOP_VERSION,
    app.getVersion(),
  ].map((value) => compact(value)).find(Boolean) ?? '';
  if (clean === '') {
    throw new Error('Desktop bundle version is unavailable.');
  }
  return clean.startsWith('v') ? clean : `v${clean}`;
}

function desktopBundleTarget(): Readonly<{
  platform: 'darwin' | 'linux' | 'windows';
  architecture: 'amd64' | 'arm64';
}> {
  if (process.platform !== 'darwin' && process.platform !== 'linux' && process.platform !== 'win32') {
    throw new Error(`Desktop bundle platform ${process.platform} is unsupported.`);
  }
  if (process.arch !== 'x64' && process.arch !== 'arm64') {
    throw new Error(`Desktop bundle architecture ${process.arch} is unsupported.`);
  }
  return {
    platform: process.platform === 'win32' ? 'windows' : process.platform,
    architecture: process.arch === 'x64' ? 'amd64' : 'arm64',
  };
}

async function loadDesktopBundleForStartup(): Promise<DesktopBundle> {
  if (desktopBundleCache) {
    return desktopBundleCache;
  }
  const target = desktopBundleTarget();
  desktopBundleCache = await loadDesktopBundle({
    root: resolveDesktopBundleRoot({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath(),
      developmentBundleRoot: process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT,
    }),
    expectedPlatform: target.platform,
    expectedArchitecture: target.architecture,
    expectedVersion: resolveDesktopBundleVersion(),
    expectedCommit: compact(process.env.REDEVEN_DESKTOP_BUNDLE_COMMIT) || undefined,
  });
  return desktopBundleCache;
}

function requireDesktopBundle(): DesktopBundle {
  if (!desktopBundleCache) {
    throw new Error('Desktop bundled environment services have not been validated.');
  }
  return desktopBundleCache;
}

async function startDesktopModelSourceForStartup(args: Readonly<{
  label: string;
  startup: StartupReport;
  signal?: AbortSignal;
}>): Promise<ManagedDesktopModelSource> {
  const runtimeControl = args.startup.runtime_control;
  if (!runtimeControl) throw new Error('Runtime control is unavailable for Desktop models.');
  return startDesktopModelSource({
    executablePath: bundledRuntimeExecutablePath(), stateRoot: preferencesPaths().stateRoot,
    runtimeControl, tempRoot: app.getPath('temp'), signal: args.signal,
  });
}

function localEnvironmentRuntimeRoot(environment: DesktopLocalEnvironmentState): string {
  return compact(environment.local_hosting.state_dir);
}

function localEnvironmentStateRoot(): string {
  return preferencesPaths().stateRoot;
}

function reinstallTargetRequiredMarkerPath(descriptor: ReinstallTargetDescriptor): string {
  return path.join(
    preferencesPaths().stateRoot,
    'maintenance',
    'reinstall-target-required',
    `${reinstallTargetDescriptorFingerprint(descriptor)}.json`,
  );
}

async function markReinstallTargetRequired(
  environmentID: string,
  input: Readonly<{ gatewayID: string; reason: string }>,
): Promise<void> {
  const descriptor = await resolveDirectReinstallTarget(environmentID);
  await writeReinstallTargetRequiredMarker(descriptor, input);
}

async function writeReinstallTargetRequiredMarker(
  descriptor: ReinstallTargetDescriptor,
  input: Readonly<{ gatewayID: string; reason: string }>,
): Promise<void> {
  const descriptors = directReinstallTargetDescriptors(await loadDesktopPreferencesCached())
    .filter((candidate) => descriptor.affected_environment_ids.includes(candidate.environment_id));
  const targets = descriptors.length > 0 ? descriptors : [descriptor];
  await Promise.all(targets.map(async (target) => {
    const markerPath = reinstallTargetRequiredMarkerPath(target);
    const markerDirectory = path.dirname(markerPath);
    const temporaryPath = `${markerPath}.${crypto.randomUUID()}.tmp`;
    await fs.mkdir(markerDirectory, { recursive: true });
    await fs.writeFile(temporaryPath, JSON.stringify({
      schema_version: 1,
      environment_id: target.environment_id,
      affected_environment_ids: descriptor.affected_environment_ids,
      target_fingerprint: reinstallTargetDescriptorFingerprint(target),
      gateway_id: input.gatewayID,
      reason: compact(input.reason) || 'incompatible_state',
      marked_at_unix_ms: Date.now(),
    }, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temporaryPath, markerPath);
  }));
}

async function clearReinstallTargetRequired(descriptor: ReinstallTargetDescriptor): Promise<void> {
  const descriptors = directReinstallTargetDescriptors(await loadDesktopPreferencesCached())
    .filter((candidate) => descriptor.affected_environment_ids.includes(candidate.environment_id));
  const targets = descriptors.length > 0 ? descriptors : [descriptor];
  await Promise.all(targets.map((target) => fs.rm(reinstallTargetRequiredMarkerPath(target), { force: true })));
}

async function clearReinstallTargetRequiredForEnvironment(environmentID: string): Promise<void> {
  const descriptor = directReinstallTargetDescriptors(await loadDesktopPreferencesCached())
    .find((candidate) => candidate.environment_id === environmentID);
  if (descriptor) {
    await clearReinstallTargetRequired(descriptor);
  }
}

async function convergeLauncherStateAfterSuccessfulReinstall(
  currentOperationKey: string,
  affectedEnvironmentIDs: readonly string[],
): Promise<void> {
  const affected = [...new Set(affectedEnvironmentIDs.map(compact).filter(Boolean))];
  retireSupersededEnvironmentOperations(affected, currentOperationKey);
  resetLauncherIssueState();
  await refreshWelcomeRuntimeHealth({
    force: true,
    mode: 'manual',
    targetEnvironmentIDs: affected,
  }).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[redeven:reinstall-target] Runtime health convergence failed: ${message}`);
  });
}

async function reinstallRecoveryRequiredTargetFingerprints(
  descriptors: readonly ReinstallTargetDescriptor[],
): Promise<ReadonlySet<string>> {
  const health = welcomeRuntimeHealthStore.snapshot();
  const journals = await reinstallTargetCoordinator().readPersistedJournals();
  return new Set((await Promise.all(descriptors.map(async (descriptor) => {
    const fingerprint = reinstallTargetDescriptorFingerprint(descriptor);
    const markerRequired = await fs.lstat(reinstallTargetRequiredMarkerPath(descriptor))
      .then(() => true)
      .catch((error: NodeJS.ErrnoException) => error.code === 'ENOENT' ? false : Promise.reject(error));
    const currentJournal = currentReinstallTargetJournalForEnvironment(journals, descriptor.environment_id);
    const healthState = health.localRuntimeHealth[descriptor.environment_id]
      ?? health.savedRuntimeTargetHealth[descriptor.environment_id]
      ?? health.savedExternalRuntimeHealth[descriptor.environment_id];
    return markerRequired
      || (currentJournal !== null && currentJournal.phase !== 'confirmation')
      || healthState?.offline_reason_code === 'reinstall_required'
      ? fingerprint
      : '';
  }))).filter(Boolean));
}

async function reinstallRecoveryRequiredForEnvironment(environmentID: string): Promise<boolean> {
  const descriptor = directReinstallTargetDescriptors(await loadDesktopPreferencesCached())
    .find((candidate) => candidate.environment_id === compact(environmentID));
  if (!descriptor) {
    return false;
  }
  const required = await reinstallRecoveryRequiredTargetFingerprints([descriptor]);
  return required.has(reinstallTargetDescriptorFingerprint(descriptor));
}

async function reinstallRecoveryBlockForEnvironment(
  environmentID: string,
  environmentLabel: string,
): Promise<DesktopLauncherActionFailure | null> {
  if (!(await reinstallRecoveryRequiredForEnvironment(environmentID))) {
    return null;
  }
  const failure = desktopOperationFailurePresentation({
    code: 'reinstall_required',
    severity: 'warning',
    title: 'Reinstall requires attention',
    titleKey: 'confirm.reinstallFailedTitle',
    summary: 'This Environment needs reinstall before it can be opened or managed.',
    summaryKey: 'confirm.reinstallRequiredDescription',
    targetLabel: compact(environmentLabel) || compact(environmentID),
  });
  return launcherActionFailure(
    'local_environment_reinstall_required',
    'environment',
    failure.summary,
    {
      environmentID,
      shouldRefreshSnapshot: true,
      failure,
    },
  );
}

function localRuntimeMatchesProvider(
  startup: StartupReport | null | undefined,
  environment: DesktopCloudEnvironmentRecord,
): boolean {
  return desktopRuntimeProviderBindingMatches(
    runtimeServiceCloudLinkBinding(startup?.runtime_service),
    {
      cloud_origin: environment.cloud_origin,
      cloud_id: compact(environment.cloud_id),
      env_public_id: compact(environment.env_public_id),
      access_point_origin: environment.access_point_origin,
    },
  );
}

function runtimeMatchesProvider(
  startup: StartupReport | null | undefined,
  cloudOrigin: string,
  cloudID: string,
  envPublicID: string,
  accessPointOrigin: string,
): boolean {
  return desktopRuntimeProviderBindingMatches(
    runtimeServiceCloudLinkBinding(startup?.runtime_service),
    {
      cloud_origin: cloudOrigin,
      cloud_id: cloudID,
      env_public_id: envPublicID,
      access_point_origin: accessPointOrigin,
    },
  );
}

function runtimeTargetKindForHostAccess(
  hostAccess: DesktopRuntimeHostAccess,
): 'local_environment' | 'wsl_environment' | 'ssh_environment' {
  return hostAccess.kind === 'ssh_host'
    ? 'ssh_environment'
    : hostAccess.kind === 'wsl_host'
      ? 'wsl_environment'
      : 'local_environment';
}

function runtimeConnectionTargetIDForSavedTarget(
  hostAccess: DesktopRuntimeHostAccess,
  runtimeTargetID: DesktopRuntimeTargetID,
): DesktopRuntimeTargetID {
  return desktopRuntimeConnectionTargetID(
    runtimeTargetKindForHostAccess(hostAccess),
    runtimeTargetID,
  );
}

function bridgeRecordFromSession(input: Readonly<{
  environmentID: string;
  label: string;
  session: RuntimePlacementBridgeSession;
  runtimeBinaryPath: string;
}>): RuntimePlacementBridgeRecord {
  const runtimeKey = input.session.placement_target_id;
  return {
    runtime_key: runtimeKey,
    environment_id: compact(input.environmentID) || runtimeKey,
    label: compact(input.label) || 'Container Runtime',
    target_id: runtimeConnectionTargetIDForSavedTarget(input.session.host_access, runtimeKey),
    runtime_binary_path: compact(input.runtimeBinaryPath) || 'redeven',
    session: input.session,
    startup: input.session.startup,
    runtime_handle: input.session.runtime_handle,
  };
}

async function handleRuntimePlacementBridgeSettlement(
  record: RuntimePlacementBridgeRecord,
  attachments: readonly RuntimePlacementBridgeAttachment[],
  termination: RuntimePlacementBridgeTermination,
): Promise<void> {
  for (const attachment of attachments) {
    const sessionRecord = attachment.kind === 'session' ? liveSession(attachment.session_key) : null;
    if (termination.kind === 'failed' && sessionRecord?.transport_recovery_session === record.session) {
      sessionRecord.unsubscribe_transport_recovery?.();
      sessionRecord.unsubscribe_transport_recovery = null;
      sessionRecord.transport_recovery_session = null;
      sessionRecord.transport_recovery_snapshot = record.session.getRecoverySnapshot();
      sessionRecord.runtime_handle = null;
      sessionRecord.diagnostics.clearRuntime();
      sendSessionTransportRecoverySnapshot(sessionRecord);
      await sessionRecord.diagnostics.recordLifecycle('runtime_transport_failed', 'Runtime connection ended.', {
        failure_code: termination.failure.code,
        recovery_generation: sessionRecord.transport_recovery_snapshot.generation,
        recovery_attempt_count: sessionRecord.transport_recovery_snapshot.attempt_count,
      });
    } else if (sessionRecord && !sessionRecord.closing && sessionRecord.transport_recovery_session === record.session) {
      await finalizeSessionClosure(sessionRecord.session_key).catch(() => undefined);
    }
  }
  broadcastDesktopWelcomeSnapshots();
}

async function acquireRuntimePlacementBridgeForReadyRecord(
  readyRecord: RuntimePlacementReadyRecord,
  owner: string,
  signal?: AbortSignal,
  passwordOverride?: string,
): Promise<RuntimePlacementBridgeLease> {
  return runtimePlacementBridgeRegistry.acquire(readyRecord.runtime_key as DesktopRuntimeTargetID, owner, async creationSignal => {
    const preferences = await loadDesktopPreferencesCached();
    const sshPassword = passwordOverride ?? savedRuntimePlacementSSHPassword(preferences, readyRecord.host_access, readyRecord.placement,
      readyRecord.runtime_key as DesktopRuntimeTargetID, readyRecord.environment_id);
    const session = await startRuntimePlacementBridgeSession({
      host_access: readyRecord.host_access, placement: readyRecord.placement, ssh_password: sshPassword || undefined,
      ssh_credential_scope: readyRecord.environment_id, ssh_transport_manager: desktopSSHTransportManager,
      fallback_local_id: readyRecord.environment_id, signal: creationSignal,
    });
    return bridgeRecordFromSession({ environmentID: readyRecord.environment_id, label: readyRecord.label,
      session, runtimeBinaryPath: DEFAULT_DESKTOP_SSH_RUNTIME_ROOT });
  }, signal);
}

async function prepareDesktopModels(lease: RuntimePlacementBridgeLease, retry = false): Promise<void> {
  return lease.ensureModelSource(signal => startDesktopModelSourceForStartup({
    label: lease.record.label, startup: lease.record.startup, signal,
  }), retry);
}

type RuntimeManagementTargetRecord = Readonly<{ bridge_lease?: RuntimePlacementBridgeLease }> & Readonly<
  | {
      kind: 'local_environment';
      id: DesktopRuntimeTargetID;
      label: string;
      record: LocalEnvironmentRuntimeRecord | RuntimePlacementBridgeRecord;
    }
  | {
      kind: 'ssh_environment';
      id: DesktopRuntimeTargetID;
      label: string;
      record: RuntimePlacementBridgeRecord;
    }
  | {
      kind: 'wsl_environment';
      id: DesktopRuntimeTargetID;
      label: string;
      record: RuntimePlacementBridgeRecord;
    }
>;

async function resolveRuntimeManagementTarget(
  preferences: DesktopPreferences,
  runtimeTargetID: DesktopRuntimeTargetID,
): Promise<RuntimeManagementTargetRecord | null> {
  // IMPORTANT: Provider-link operations must resolve the exact Local/WSL/SSH runtime
  // target selected by the user. Do not search for "any eligible" runtime here;
  // implicit selection would let provider-card flows affect device-managed work.
  const kind = desktopRuntimeTargetKindFromID(runtimeTargetID);
  const runtimeKey = desktopRuntimeTargetKey(runtimeTargetID);
  if (kind === 'local_environment') {
    if (!desktopPlatformCapabilities.native_host_runtime) {
      return null;
    }
    if (runtimeKey !== preferences.local_environment.id) {
      const lease = await acquireEnvironmentManagementConnection(runtimeKey, 'runtime-connections');
      const resolvedBridgeRecord = lease?.record;
      if (!resolvedBridgeRecord || resolvedBridgeRecord.target_id !== runtimeTargetID || resolvedBridgeRecord.session.host_access.kind !== 'local_host') {
        await lease?.release();
        return null;
      }
      return {
        bridge_lease: lease!,
        kind,
        id: runtimeTargetID,
        label: resolvedBridgeRecord.label,
        record: resolvedBridgeRecord,
      };
    }
    const record = await verifyCurrentLocalEnvironmentRuntimeRecord(preferences.local_environment)
      ?? await attachLocalEnvironmentRuntime(preferences.local_environment);
    return record
      ? {
          kind,
          id: runtimeTargetID,
          label: preferences.local_environment.label,
          record,
        }
      : null;
  }
  const lease = await acquireEnvironmentManagementConnection(runtimeKey, 'runtime-connections');
  const expectedHostKind = kind === 'wsl_environment' ? 'wsl_host' : 'ssh_host';
  const resolvedBridgeRecord = lease?.record;
  if (resolvedBridgeRecord && resolvedBridgeRecord.target_id === runtimeTargetID && resolvedBridgeRecord.session.host_access.kind === expectedHostKind) {
    return {
      bridge_lease: lease!,
      kind,
      id: runtimeTargetID,
      label: resolvedBridgeRecord.label,
      record: resolvedBridgeRecord,
    };
  }
  await lease?.release();
  return null;
}

function updateProviderRuntimeTargetStartup(
  target: RuntimeManagementTargetRecord,
  startupPatch: Partial<StartupReport>,
): void {
  if ('session' in target.record) {
    const record = target.record;
    runtimePlacementBridgeRegistry.updateIfCurrent(
      record.session.placement_target_id,
      record.session,
      (current) => ({
        ...current,
        startup: {
          ...current.startup,
          ...startupPatch,
          runtime_control: startupPatch.runtime_control ?? current.startup.runtime_control,
        },
      }),
    );
    return;
  }
  if (target.kind === 'local_environment') {
    updateLocalEnvironmentRuntimeRecordStartup(target.record, startupPatch);
  }
}

function runtimeTargetProviderBindingFailure(
  environment: DesktopCloudEnvironmentRecord,
  runtimeLabel: string,
  startup: StartupReport | null | undefined,
): DesktopLauncherActionFailure {
  const current = runtimeServiceCloudLinkBinding(startup?.runtime_service);
  return launcherActionFailure(
    'environment_in_use',
    'environment',
    current.state === 'linked'
      ? `${runtimeLabel} is currently linked to another provider Environment. Disconnect it from its runtime card before connecting this provider.`
      : `${runtimeLabel} is not linked to this provider Environment.`,
    providerEnvironmentFailureContext(environment),
  );
}

function providerEnvironmentOccupiedFailure(
  environment: DesktopCloudEnvironmentRecord,
  runtimeLabel: string,
): DesktopLauncherActionFailure {
  return launcherActionFailure(
    'environment_in_use',
    'environment',
    `${environment.label || environment.env_public_id} already has an online runtime${runtimeLabel ? ` through ${runtimeLabel}` : ' through the provider'}. Disconnect it before connecting another runtime.`,
    {
      ...providerEnvironmentFailureContext(environment),
      shouldRefreshSnapshot: true,
    },
  );
}

function runtimeTargetRecordMatchesProvider(
  runtimeTarget: RuntimeManagementTargetRecord,
  cloudOrigin: string,
  cloudID: string,
  envPublicID: string,
  accessPointOrigin: string,
): boolean {
  return runtimeMatchesProvider(runtimeTarget.record.startup, cloudOrigin, cloudID, envPublicID, accessPointOrigin);
}

async function providerEnvironmentOccupyingRuntime(
  preferences: DesktopPreferences,
  environment: DesktopCloudEnvironmentRecord,
  selectedRuntimeTargetID: DesktopRuntimeTargetID,
): Promise<RuntimeManagementTargetRecord | null> {
  const cloudOrigin = compact(environment.cloud_origin);
  const cloudID = compact(environment.cloud_id);
  const envPublicID = compact(environment.env_public_id);
  const accessPointOrigin = compact(environment.access_point_origin);
  if (cloudOrigin === '' || cloudID === '' || envPublicID === '' || accessPointOrigin === '') {
    return null;
  }
  const records: RuntimeManagementTargetRecord[] = [];
  const localRuntimeRecord = desktopPlatformCapabilities.native_host_runtime
    ? await verifyCurrentLocalEnvironmentRuntimeRecord(preferences.local_environment)
    : null;
  if (localRuntimeRecord) {
    records.push({
      kind: 'local_environment',
      id: desktopRuntimeConnectionTargetID('local_environment', localRuntimeRecord.environment_id),
      label: localRuntimeRecord.label,
      record: localRuntimeRecord,
    });
  }
  for (const targetID of runtimePlacementBridgeRegistry.keys()) {
    const observation = await observeRuntimePlacementBridgeRecord(targetID);
    if (observation.kind === 'absent') {
      continue;
    }
    const record = observation.record;
    records.push({
      kind: runtimeTargetKindForHostAccess(record.session.host_access),
      id: record.target_id,
      label: record.label,
      record,
    });
  }
  return records.find((record) => (
    record.id !== selectedRuntimeTargetID
    && runtimeTargetRecordMatchesProvider(record, cloudOrigin, cloudID, envPublicID, accessPointOrigin)
  )) ?? null;
}

type ProviderDesktopSessionMaterial = Readonly<{
  preferences: DesktopPreferences;
  controlPlane: DesktopSavedControlPlane;
  remoteSessionURL: string;
  label: string;
}>;

function launcherActionFailureForMissingCloudEnvironment(
  environment: DesktopCloudEnvironmentRecord,
): DesktopLauncherActionFailure {
  return launcherActionFailure(
    'control_plane_missing',
    'control_plane',
    'This provider is no longer saved in Desktop. Reconnect the provider, then try this Environment again.',
    providerEnvironmentFailureContext(environment),
  );
}

async function resolveProviderDesktopSessionTarget(
  preferences: DesktopPreferences,
  environment: DesktopCloudEnvironmentRecord,
): Promise<Readonly<{
  preferences: DesktopPreferences;
  controlPlane: DesktopSavedControlPlane;
  environmentLabel: string;
}>> {
  const initialState = controlPlaneRouteSnapshot(
    preferences,
    environment.cloud_origin,
    environment.cloud_id,
    environment.env_public_id,
  );
  if (!initialState.controlPlane) {
    throw launcherActionFailureForMissingCloudEnvironment(environment);
  }
  let synchronized = {
    preferences,
    controlPlane: initialState.controlPlane,
  };
  if (initialState.summary?.catalog_freshness !== 'fresh') {
    synchronized = await syncSavedControlPlaneAccountWithState(
      environment.cloud_origin,
      environment.cloud_id,
      { force: true },
    );
  }
  const latestState = controlPlaneRouteSnapshot(
    synchronized.preferences,
    environment.cloud_origin,
    environment.cloud_id,
    environment.env_public_id,
  );
  if (!latestState.controlPlane) {
    throw launcherActionFailureForMissingCloudEnvironment(environment);
  }
  return {
    preferences: synchronized.preferences,
    controlPlane: latestState.controlPlane,
    environmentLabel: latestState.environment?.label ?? environment.label,
  };
}

async function prepareProviderRemoteOpenSession(
  preferences: DesktopPreferences,
  environment: DesktopCloudEnvironmentRecord,
): Promise<ProviderDesktopSessionMaterial> {
  // IMPORTANT: Provider Environment Open is remote-only provider tunnel access.
  // It must keep route-readiness checks separate from cloud-link tickets so
  // connecting a runtime never depends on, or mutates, the provider Open route.
  const target = await resolveProviderDesktopSessionTarget(preferences, environment);
  const latestState = controlPlaneRouteSnapshot(
    target.preferences,
    environment.cloud_origin,
    environment.cloud_id,
    environment.env_public_id,
  );
  const routeFailure = launcherActionFailureForRemoteRouteState(latestState.remoteRouteState, {
    environmentID: environment.id,
    cloudOrigin: environment.cloud_origin,
    cloudID: environment.cloud_id,
    envPublicID: environment.env_public_id,
  });
  if (routeFailure) {
    throw routeFailure;
  }
  const authorized = await ensureControlPlaneAccessToken(target.preferences, target.controlPlane);
  const accessPoint = providerAccessPointForEnvironment(authorized.controlPlane, environment);
  const openSession = await requestDesktopOpenSession(
    authorized.controlPlane.cloud,
    accessPoint,
    authorized.accessToken,
    environment.env_public_id,
  );
  return {
    preferences: authorized.preferences,
    controlPlane: authorized.controlPlane,
    remoteSessionURL: compact(openSession.remote_session_url),
    label: target.environmentLabel,
  };
}

function providerEnvironmentFailureContext(environment: DesktopCloudEnvironmentRecord): Readonly<{
  environmentID: string;
  cloudOrigin: string;
  cloudID: string;
  envPublicID: string;
  shouldRefreshSnapshot: true;
}> {
  return {
    environmentID: environment.id,
    cloudOrigin: environment.cloud_origin,
    cloudID: environment.cloud_id,
    envPublicID: environment.env_public_id,
    shouldRefreshSnapshot: true,
  };
}

function providerBindingFailureContext(
  binding: RuntimeServiceCloudLinkBinding | null | undefined,
  environmentID = '',
): Readonly<{
  environmentID?: string;
  cloudOrigin?: string;
  cloudID?: string;
  envPublicID?: string;
  shouldRefreshSnapshot: true;
}> {
  return {
    environmentID: compact(environmentID) || undefined,
    cloudOrigin: compact(binding?.cloud_origin) || undefined,
    cloudID: compact(binding?.cloud_id) || undefined,
    envPublicID: compact(binding?.env_public_id) || undefined,
    shouldRefreshSnapshot: true,
  };
}

function localEnvironmentForProviderBinding(
  preferences: DesktopPreferences,
  providerEnvironment: DesktopCloudEnvironmentRecord,
): DesktopLocalEnvironmentState {
  return projectCloudEnvironmentToLocalRuntimeTarget(
    providerEnvironment,
    preferences.local_environment,
  );
}

function persistLocalEnvironmentProviderBinding(
  preferences: DesktopPreferences,
  providerEnvironment: DesktopCloudEnvironmentRecord,
): DesktopPreferences {
  const projected = localEnvironmentForProviderBinding(preferences, providerEnvironment);
  return {
    ...preferences,
    local_environment: {
      ...projected,
      label: preferences.local_environment.label,
      pinned: preferences.local_environment.pinned,
      created_at_ms: preferences.local_environment.created_at_ms,
      updated_at_ms: projected.updated_at_ms,
      last_used_at_ms: Math.max(projected.last_used_at_ms, preferences.local_environment.last_used_at_ms),
    },
  };
}

function localEnvironmentRuntimeRecordFromHandle(
  environment: DesktopLocalEnvironmentState,
  startup: StartupReport,
  runtimeHandle: DesktopSessionRuntimeHandle,
): LocalEnvironmentRuntimeRecord {
  return {
    environment_id: environment.id,
    label: environment.label,
    startup,
    runtime_handle: runtimeHandle,
  };
}

function updateLocalEnvironmentRuntimeRecord(
  environment: DesktopLocalEnvironmentState,
  startup: StartupReport,
  runtimeHandle: DesktopSessionRuntimeHandle,
): LocalEnvironmentRuntimeRecord {
  const record = localEnvironmentRuntimeRecordFromHandle(environment, startup, runtimeHandle);
  if (!app.isPackaged) {
    const runtime = startup.runtime_service;
    console.info('[redeven:runtime-connection]', {
      bundle_version: desktopBundleCache?.version,
      bundle_commit: desktopBundleCache?.commit,
      runtime_version: runtime?.runtime_version,
      runtime_commit: runtime?.runtime_commit,
      protocol_version: runtime?.protocol_version,
      compatibility_epoch: runtime?.compatibility_epoch,
    });
  }
  localEnvironmentRuntimeRecord = record;
  localRuntimeMaintenanceByEnvironmentID.delete(environment.id);
  return record;
}

function updateLocalEnvironmentRuntimeRecordStartup(
  record: LocalEnvironmentRuntimeRecord,
  startupPatch: Partial<StartupReport>,
): LocalEnvironmentRuntimeRecord {
  const updatedRecord: LocalEnvironmentRuntimeRecord = {
    ...record,
    startup: {
      ...record.startup,
      ...startupPatch,
      runtime_control: startupPatch.runtime_control ?? record.startup.runtime_control,
    },
  };
  localEnvironmentRuntimeRecord = updatedRecord;
  return updatedRecord;
}

function currentLocalEnvironmentRuntimeRecord(
  environment: DesktopLocalEnvironmentState,
): LocalEnvironmentRuntimeRecord | null {
  const record = localEnvironmentRuntimeRecord;
  if (!record || record.environment_id !== environment.id) {
    return null;
  }
  return record;
}

function clearLocalEnvironmentRuntimeRecord(environment: DesktopLocalEnvironmentState): void {
  if (localEnvironmentRuntimeRecord?.environment_id === environment.id) {
    localEnvironmentRuntimeRecord = null;
  }
  runtimeFlowerTargetInFlight.delete(`local:${localHostRuntimeLifecycleTargetKey(environment)}`);
  localRuntimeMaintenanceByEnvironmentID.delete(environment.id);
}

async function verifyLocalEnvironmentRuntimeRecord(
  environment: DesktopLocalEnvironmentState,
  record: LocalEnvironmentRuntimeRecord,
): Promise<LocalEnvironmentRuntimeRecord | null> {
  try {
    const result = await probeLocalRuntimeBridgeHealth(record.startup, {
      timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
    });
    if (result.ok) {
      const startup = result.value;
      return updateLocalEnvironmentRuntimeRecordStartup(record, {
        cloud_origin: startup.cloud_origin ?? record.startup.cloud_origin,
        access_point_origin: startup.access_point_origin ?? record.startup.access_point_origin,
        cloud_id: startup.cloud_id ?? record.startup.cloud_id,
        env_public_id: startup.env_public_id ?? record.startup.env_public_id,
        local_ui_url: startup.local_ui_url,
        local_ui_urls: startup.local_ui_urls,
        local_ui_address_issues: startup.local_ui_address_issues,
        verified_runtime_identity: startup.verified_runtime_identity,
        password_required: startup.password_required,
        started_at_unix_ms: startup.started_at_unix_ms ?? record.startup.started_at_unix_ms,
        effective_run_mode: startup.effective_run_mode ?? record.startup.effective_run_mode,
        remote_enabled: startup.remote_enabled ?? record.startup.remote_enabled,
        runtime_service: startup.runtime_service ?? record.startup.runtime_service,
      });
    }
  } catch {
    // A failed bridge probe means this record must not be used for an open.
  }
  clearLocalEnvironmentRuntimeRecord(environment);
  return null;
}

async function verifyCurrentLocalEnvironmentRuntimeRecord(
  environment: DesktopLocalEnvironmentState,
): Promise<LocalEnvironmentRuntimeRecord | null> {
  const currentRecord = currentLocalEnvironmentRuntimeRecord(environment);
  if (!currentRecord) {
    return null;
  }
  return verifyLocalEnvironmentRuntimeRecord(environment, currentRecord);
}

function providerRuntimeHealthMap(
  cloudOrigin: string,
  cloudID: string,
): Map<string, DesktopCloudEnvironmentRuntimeHealth> {
  const key = desktopControlPlaneKey(cloudOrigin, cloudID);
  let record = providerRuntimeHealthByControlPlaneKey.get(key) ?? null;
  if (!record) {
    record = new Map<string, DesktopCloudEnvironmentRuntimeHealth>();
    providerRuntimeHealthByControlPlaneKey.set(key, record);
  }
  return record;
}

function upsertProviderRuntimeHealth(
  cloudOrigin: string,
  cloudID: string,
  environments: readonly DesktopCloudEnvironmentRuntimeHealth[],
): void {
  const runtimeHealth = providerRuntimeHealthMap(cloudOrigin, cloudID);
  for (const environment of environments) {
    runtimeHealth.set(environment.env_public_id, environment);
  }
}

function providerEnvironmentRuntimeHealthForControlPlane(
  cloudOrigin: string,
  cloudID: string,
  envPublicID: string,
): DesktopCloudEnvironmentRuntimeHealth | null {
  return providerRuntimeHealthMap(cloudOrigin, cloudID).get(envPublicID) ?? null;
}

async function runtimeControlStatusForStartup(startup: StartupReport | null | undefined): Promise<DesktopRuntimeControlStatus> {
  const runtimeControl = startup?.runtime_control;
  if (!runtimeControl) {
    return desktopRuntimeControlStatusMissing(
      'not_reported',
      'Restart this runtime from Desktop so runtime-control can be prepared.',
    );
  }
  return desktopRuntimeControlStatusAvailable();
}

function runtimeHostExecutor(
  hostAccess: DesktopRuntimeHostAccess,
  credentialScope: string,
  sshPassword?: string,
) {
  if (hostAccess.kind === 'ssh_host') {
    return createSSHRuntimeHostExecutor(desktopSSHTransportManager, hostAccess.ssh, {
        credentialScope,
        sshPassword,
      });
  }
  if (hostAccess.kind === 'wsl_host') {
    return createWSLRuntimeHostExecutor(hostAccess);
  }
  return createLocalRuntimeHostExecutor();
}

function runtimeContainerResolver(
  hostAccess: DesktopRuntimeHostAccess,
  credentialScope: string,
  signal?: AbortSignal,
  sshPassword?: string,
): DesktopRuntimeContainerResolver & Readonly<{ release: () => Promise<void> }> {
  const executor = runtimeHostExecutor(hostAccess, credentialScope, sshPassword);
  const commandOptions = () => ({
    ...(signal ? { signal } : {}),
  });
  return {
    inspect: async (engine, containerRef) => parseContainerInspectJSON(
      engine,
      (await executor.run(containerInspectCommand(engine, containerRef), commandOptions())).stdout,
    ),
    listRunning: async (engine) => parseContainerListOutput(
      engine,
      (await executor.run(containerListCommand(engine), commandOptions())).stdout,
    ),
    release: () => executor.release(),
  };
}

function runtimeControlReasonCodeForContainerResolution(
  status: Exclude<DesktopRuntimeContainerResolution['status'], 'running'>,
): Extract<DesktopRuntimeControlStatus, Readonly<{ state: 'missing' }>>['reason_code'] {
  switch (status) {
    case 'auth_required':
      return 'auth_required';
    case 'command_not_found':
    case 'engine_unavailable':
    case 'no_permission':
      return 'container_engine_unavailable';
    default:
      return 'container_not_running';
  }
}

function managedRuntimePresence(args: Readonly<{
  targetID: DesktopRuntimeTargetID;
  placementTargetID: DesktopRuntimeTargetID;
  kind: DesktopRuntimePresence['kind'];
  environmentID: string;
  label: string;
  runtimeKey: string;
  hostAccess: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
  running: boolean;
  localUIURL: string;
  localUIURLs?: readonly string[];
  localUIAddressIssues?: StartupReport['local_ui_address_issues'];
  startedAtUnixMS?: number;
  runtimePlatform?: StartupReport['runtime_platform'];
  runtimeLinuxDistribution?: StartupReport['runtime_linux_distribution'];
  openConnectionRequired?: boolean;
  runtimeService?: RuntimeServiceSnapshot;
  runtimeControlStatus: DesktopRuntimeControlStatus;
  maintenance?: DesktopRuntimeMaintenanceRequirement;
}>): DesktopRuntimePresence {
  const runtimeService = args.runtimeService ? normalizeRuntimeServiceSnapshot(args.runtimeService) : undefined;
  const maintenance = desktopRuntimeMaintenanceForRuntimeService(args.maintenance, runtimeService);
  const runtimePackageState = desktopRuntimePackageStateFromRuntimeService(runtimeService, maintenance);
  const openable = runtimeServiceIsOpenable(runtimeService);
  const openConnectionRequired = args.openConnectionRequired === true;
  const startedAtUnixMS = Number(args.startedAtUnixMS);
  return {
    target_id: args.targetID,
    placement_target_id: args.placementTargetID,
    kind: args.kind,
    environment_id: args.environmentID,
    label: args.label,
    runtime_key: args.runtimeKey,
    host_access: args.hostAccess,
    placement: args.placement,
    running: args.running,
    local_ui_url: args.running ? args.localUIURL : '',
    local_ui_urls: args.running ? args.localUIURLs ?? (args.localUIURL ? [args.localUIURL] : []) : [],
    local_ui_address_issues: args.running ? args.localUIAddressIssues : undefined,
    ...(Number.isInteger(startedAtUnixMS) && startedAtUnixMS > 0 ? { started_at_unix_ms: startedAtUnixMS } : {}),
    ...(args.runtimePlatform ? { runtime_platform: args.runtimePlatform } : {}),
    ...(args.runtimeLinuxDistribution ? { runtime_linux_distribution: args.runtimeLinuxDistribution } : {}),
    openable,
    ...(openConnectionRequired ? { open_connection_required: true } : {}),
    ...(runtimePackageState ? { runtime_package_state: runtimePackageState } : {}),
    ...(runtimeService ? { runtime_service: runtimeService } : {}),
    runtime_control_status: args.runtimeControlStatus,
    operations: buildDesktopRuntimeOperationPlans({
      surface: 'managed_runtime_card',
      host_access: args.hostAccess,
      placement: args.placement,
      running: args.running,
      openable,
      open_connection_required: openConnectionRequired,
      package_state: runtimePackageState,
      runtime_service: runtimeService,
      runtime_control_status: args.runtimeControlStatus,
      maintenance,
    }),
    ...(maintenance ? { maintenance } : {}),
    checked_at_unix_ms: Date.now(),
  };
}

function runtimePlacementMaintenanceForRuntimeService(
  targetID: DesktopRuntimeTargetID,
  runtimeService: RuntimeServiceSnapshot | null | undefined,
): DesktopRuntimeMaintenanceRequirement | undefined {
  const maintenance = desktopRuntimeMaintenanceForRuntimeService(
    runtimePlacementMaintenanceByTargetID.get(targetID),
    runtimeService,
  );
  if (!maintenance) {
    runtimePlacementMaintenanceByTargetID.delete(targetID);
  }
  return maintenance;
}

async function clearRuntimePlacementBridgeRecord(targetID: DesktopRuntimeTargetID): Promise<void> {
  await runtimePlacementBridgeRegistry.retire(targetID);
}

async function clearRuntimePlacementTargetRecords(targetID: DesktopRuntimeTargetID): Promise<void> {
  runtimePlacementReadyByTargetID.delete(targetID);
  runtimePlacementMaintenanceByTargetID.delete(targetID);
  await clearRuntimePlacementBridgeRecord(targetID);
}

async function observeRuntimePlacementBridgeRecord(
  targetID: DesktopRuntimeTargetID,
): ReturnType<typeof observeRuntimePlacementBridge> {
  return observeRuntimePlacementBridge(
    runtimePlacementBridgeRegistry,
    targetID,
    (record) => probeLocalRuntimeBridgeHealth(record.startup, {
      timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
    }),
  );
}

async function runtimePlacementInspectionFromBridge(
  target: Readonly<{
    targetID: DesktopRuntimeTargetID;
    placement: DesktopRuntimePlacement;
  }>,
): Promise<RuntimePlacementInspectionState | null> {
  const observation = await observeRuntimePlacementBridgeRecord(target.targetID);
  if (observation.kind === 'absent') {
    return null;
  }
  const bridgeRecord = observation.record;
  const runtimeService = bridgeRecord.startup.runtime_service;
  const bridgeReady = observation.kind === 'ready';
  return {
    running: true,
    startup: bridgeRecord.startup,
    local_ui_url: bridgeRecord.startup.local_ui_url,
    runtime_service: runtimeService,
    runtime_control_status: bridgeReady
      ? await runtimeControlStatusForStartup(bridgeRecord.startup)
      : desktopRuntimeControlStatusMissing('unverified', 'Could not verify runtime status'),
    maintenance: runtimePlacementMaintenanceForRuntimeService(target.targetID, runtimeService),
    placement: target.placement,
    binary_path: bridgeRecord.runtime_binary_path,
    runtime_target_available: bridgeReady,
    ...(bridgeReady ? {} : { transport_observation: observation.kind }),
  };
}

function clearSSHRuntimeReadyState(runtimeKey: `ssh:${string}`): void {
  sshRuntimeReadyByKey.delete(runtimeKey);
  sshRuntimeMaintenanceByKey.delete(runtimeKey);
}

async function inspectSavedRuntimeTargetState(
  target: DesktopPreferences['saved_runtime_targets'][number],
): Promise<SavedRuntimeTargetState> {
  const inspection = await inspectRuntimePlacementTargetState({
    targetID: target.id,
    environmentID: target.id,
    label: target.label,
    hostAccess: target.host_access,
    placement: target.placement,
    sshPassword: target.host_access.kind === 'ssh_host' && target.ssh_password_configured
      ? target.ssh_password ?? ''
      : undefined,
  });
  return inspection;
}

function runtimeControlMissingReasonFromBlockedClassification(
  classification: DesktopRuntimeBlockedClassification,
): Extract<DesktopRuntimeControlStatus, Readonly<{ state: 'missing' }>>['reason_code'] {
  if (classification.kind === 'stopped') {
    return 'not_started';
  }
  if (classification.kind === 'reinstall_required') {
    return 'reinstall_required';
  }
  return 'unverified';
}

async function inspectRuntimePlacementTargetState(
  target: Readonly<{
    targetID: DesktopRuntimeTargetID;
    environmentID: string;
    label: string;
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    sshPassword?: string;
    signal?: AbortSignal;
  }>,
): Promise<RuntimePlacementInspectionState> {
  const bridgeState = await runtimePlacementInspectionFromBridge(target);
  if (bridgeState) {
    return bridgeState;
  }
  if (target.placement.kind === 'host_process' && target.hostAccess.kind === 'ssh_host') {
    const sshPassword = target.sshPassword ?? '';
    const details = sshDetailsFromRuntimePlacement(target.hostAccess, target.placement);
    const runtimeKey = sshDesktopSessionKey(details);
    const status = await probeManagedSSHRuntimeStatus({
      sshTransportManager: desktopSSHTransportManager,
      sshCredentialScope: target.environmentID,
      target: details,
      runtimeReleaseTag: resolveSSHRuntimeReleaseTag(),
      runtimeStateRoot: desktopRuntimePlacementStateRoot(target.placement),
      sshPassword: sshPassword || undefined,
      signal: target.signal,
    });
    if (status.status === 'ready') {
      const runtimeService = status.startup.runtime_service;
      const maintenance = runtimePlacementMaintenanceForRuntimeService(target.targetID, runtimeService);
      if (runtimeServiceAllowsOpenAttempt(runtimeService)) {
        const readyRecord: RuntimePlacementReadyRecord = {
          runtime_key: target.targetID,
          environment_id: target.environmentID,
          label: target.label,
          target_id: runtimeConnectionTargetIDForSavedTarget(target.hostAccess, target.targetID),
          host_access: target.hostAccess,
          placement: target.placement,
          runtime_pid: status.startup.pid,
          runtime_started_at_unix_ms: status.startup.started_at_unix_ms,
          runtime_service: status.startup.runtime_service,
        };
        sshRuntimeReadyByKey.set(runtimeKey, {
          runtime_key: runtimeKey,
          environment_id: target.environmentID,
          label: target.label,
          details,
          startup: status.startup,
        });
        runtimePlacementReadyByTargetID.set(target.targetID, readyRecord);
        return {
          running: true,
          startup: status.startup,
          local_ui_url: '',
          open_connection_required: true,
          runtime_service: runtimeService,
          runtime_control_status: desktopRuntimeControlStatusMissing(
            'forward_unavailable',
            'Open this runtime to prepare the Desktop bridge and provider connection.',
          ),
          maintenance,
          placement: target.placement,
          binary_path: details.runtime_root,
          ready_record: readyRecord,
          runtime_target_available: true,
        };
      }
      const runtimeMaintenance = sshRuntimeMaintenanceFromStartup(
        status.startup,
        'This SSH runtime is running but cannot open with this Desktop yet.',
      );
      runtimePlacementMaintenanceByTargetID.set(target.targetID, runtimeMaintenance);
      runtimePlacementReadyByTargetID.delete(target.targetID);
      sshRuntimeReadyByKey.delete(runtimeKey);
      return {
        running: true,
        startup: status.startup,
        local_ui_url: '',
        open_connection_required: true,
        runtime_service: runtimeService,
        runtime_control_status: desktopRuntimeControlStatusMissing(
          'forward_unavailable',
          'Open this runtime to prepare the Desktop bridge and provider connection.',
        ),
        maintenance: runtimeMaintenance,
        placement: target.placement,
        binary_path: details.runtime_root,
        runtime_target_available: true,
      };
    }
    if (status.status === 'blocked') {
      const classification = classifyDesktopRuntimeBlockedLaunchReport(status.report, {
        target_runtime_version: resolveSSHRuntimeReleaseTag(),
      });
      clearSSHRuntimeReadyState(runtimeKey);
      runtimePlacementReadyByTargetID.delete(target.targetID);
      if (
        classification.kind === 'stopped'
        || classification.kind === 'unverified'
        || classification.kind === 'reinstall_required'
      ) {
        runtimePlacementMaintenanceByTargetID.delete(target.targetID);
        return {
          running: false,
          local_ui_url: '',
          runtime_control_status: desktopRuntimeControlStatusMissing(
            runtimeControlMissingReasonFromBlockedClassification(classification),
            classification.message,
          ),
          placement: target.placement,
          binary_path: details.runtime_root,
          runtime_target_available: true,
        };
      }
      const maintenance = classification.maintenance;
      runtimePlacementMaintenanceByTargetID.set(target.targetID, maintenance);
      return {
        running: classification.kind === 'restart_required',
        local_ui_url: '',
        runtime_control_status: desktopRuntimeControlStatusMissing('not_reported', maintenance.message),
        maintenance,
        placement: target.placement,
        binary_path: details.runtime_root,
        runtime_target_available: true,
      };
    }
    clearSSHRuntimeReadyState(runtimeKey);
    runtimePlacementReadyByTargetID.delete(target.targetID);
    runtimePlacementMaintenanceByTargetID.delete(target.targetID);
    return {
      running: false,
      local_ui_url: '',
      runtime_control_status: desktopRuntimeControlStatusMissing(
        status.status === 'failed' ? status.failure?.code === 'ssh_authentication_failed' ? 'auth_required' : 'unverified' : 'not_started',
        status.message,
      ),
      placement: target.placement,
      binary_path: details.runtime_root,
      runtime_target_available: status.status !== 'failed',
    };
  }
  if (target.placement.kind === 'host_process' && target.hostAccess.kind === 'wsl_host') {
    const executor = createWSLRuntimeHostExecutor(target.hostAccess);
    try {
      const status = await probeManagedLinuxRuntimeStatus({
        executor,
        runtime_root: target.placement.runtime_root,
        runtime_state_root: desktopRuntimePlacementStateRoot(target.placement),
        runtime_release_tag: resolveSSHRuntimeReleaseTag(),
        signal: target.signal,
      });
      if (status.status === 'ready') {
        const runtimeService = status.startup.runtime_service;
        const maintenance = runtimePlacementMaintenanceForRuntimeService(target.targetID, runtimeService);
        const readyRecord: RuntimePlacementReadyRecord = {
          runtime_key: target.targetID,
          environment_id: target.environmentID,
          label: target.label,
          target_id: runtimeConnectionTargetIDForSavedTarget(target.hostAccess, target.targetID),
          host_access: target.hostAccess,
          placement: target.placement,
          runtime_pid: status.startup.pid,
          runtime_started_at_unix_ms: status.startup.started_at_unix_ms,
          runtime_service: runtimeService,
        };
        runtimePlacementReadyByTargetID.set(target.targetID, readyRecord);
        return {
          running: true,
          startup: status.startup,
          local_ui_url: '',
          open_connection_required: true,
          runtime_service: runtimeService,
          runtime_control_status: desktopRuntimeControlStatusMissing(
            'forward_unavailable',
            'Open this WSL Environment to prepare the private Desktop Bridge.',
          ),
          maintenance,
          placement: target.placement,
          binary_path: target.placement.runtime_root,
          ready_record: readyRecord,
          runtime_target_available: true,
        };
      }
      runtimePlacementReadyByTargetID.delete(target.targetID);
      if (status.status === 'blocked') {
        const classification = classifyDesktopRuntimeBlockedLaunchReport(status.report, {
          target_runtime_version: resolveSSHRuntimeReleaseTag(),
        });
        if (
          classification.kind !== 'stopped'
          && classification.kind !== 'unverified'
          && classification.kind !== 'reinstall_required'
        ) {
          runtimePlacementMaintenanceByTargetID.set(target.targetID, classification.maintenance);
          return {
            running: classification.kind === 'restart_required',
            local_ui_url: '',
            runtime_control_status: desktopRuntimeControlStatusMissing('not_reported', classification.maintenance.message),
            maintenance: classification.maintenance,
            placement: target.placement,
            runtime_target_available: true,
          };
        }
        return {
          running: false,
          local_ui_url: '',
          runtime_control_status: desktopRuntimeControlStatusMissing(
            runtimeControlMissingReasonFromBlockedClassification(classification),
            classification.message,
          ),
          placement: target.placement,
          runtime_target_available: true,
        };
      }
      return {
        running: false,
        local_ui_url: '',
        runtime_control_status: desktopRuntimeControlStatusMissing(
          status.status === 'failed' ? 'unverified' : 'not_started',
          status.message,
        ),
        placement: target.placement,
        runtime_target_available: status.status !== 'failed',
      };
    } finally {
      await executor.release();
    }
  }
  if (target.placement.kind !== 'container_process') {
    return {
      running: false,
      local_ui_url: '',
      runtime_control_status: desktopRuntimeControlStatusMissing(
        'not_started',
        'Start this runtime before connecting it to a provider.',
      ),
      maintenance: runtimePlacementMaintenanceByTargetID.get(target.targetID),
      placement: target.placement,
      runtime_target_available: false,
    };
  }
  const sshPassword = target.sshPassword ?? '';
  const commandOptions = () => ({
    ...(target.signal ? { signal: target.signal } : {}),
  });
  const resolver = runtimeContainerResolver(
    target.hostAccess,
    target.environmentID,
    target.signal,
    sshPassword || undefined,
  );
  const resolution = await resolveRuntimeContainerPlacement(resolver, target.placement)
    .finally(() => resolver.release());
  if (resolution.status === 'running') {
    const executor = runtimeHostExecutor(target.hostAccess, target.environmentID, sshPassword || undefined);
    try {
      const probeResult = await executor.run(containerRuntimeProbeCommand({
        engine: resolution.placement.container_engine,
        container_id: resolution.placement.container_id,
        runtime_root: resolution.placement.runtime_root,
        runtime_release_tag: resolveSSHRuntimeReleaseTag(),
      }), commandOptions());
      const probe = parseManagedSSHRuntimeProbeResult(probeResult.stdout);
      if (probe.status === 'ready') {
        const statusResult = await executor.run(containerRuntimeDaemonStatusCommand({
          engine: resolution.placement.container_engine,
          container_id: resolution.placement.container_id,
          runtime_root: resolution.placement.runtime_root,
          runtime_state_root: desktopRuntimePlacementStateRoot(resolution.placement),
          runtime_binary_path: probe.binary_path,
        }), commandOptions());
        const report = parseLaunchReport(statusResult.stdout);
        if (report.status === 'blocked') {
          const classification = classifyDesktopRuntimeBlockedLaunchReport(report, {
            target_runtime_version: resolveSSHRuntimeReleaseTag(),
          });
          if (classification.kind === 'stopped') {
            await clearRuntimePlacementTargetRecords(target.targetID);
            return {
              running: false,
              local_ui_url: '',
              runtime_control_status: desktopRuntimeControlStatusMissing(
                'not_started',
                classification.reason === 'stale_lock'
                  ? 'Runtime lock metadata is present but no live runtime is reachable.'
                  : 'Start this runtime before connecting it to a provider.',
              ),
              placement: resolution.placement,
              binary_path: probe.binary_path,
              runtime_target_available: true,
            };
          }
          if (classification.kind === 'unverified' || classification.kind === 'reinstall_required') {
            await clearRuntimePlacementTargetRecords(target.targetID);
            return {
              running: false,
              local_ui_url: '',
              runtime_control_status: desktopRuntimeControlStatusMissing(
                runtimeControlMissingReasonFromBlockedClassification(classification),
                classification.message,
              ),
              placement: resolution.placement,
              binary_path: probe.binary_path,
              runtime_target_available: true,
            };
          }
          const maintenance = classification.maintenance;
          runtimePlacementMaintenanceByTargetID.set(target.targetID, maintenance);
          runtimePlacementReadyByTargetID.delete(target.targetID);
          return {
            running: classification.kind === 'restart_required',
            local_ui_url: '',
            runtime_control_status: desktopRuntimeControlStatusMissing(
              'not_reported',
              maintenance.message,
            ),
            maintenance,
            placement: resolution.placement,
            binary_path: probe.binary_path,
            runtime_target_available: true,
          };
        }
        const maintenance = runtimePlacementMaintenanceForRuntimeService(target.targetID, report.startup.runtime_service);
        if (runtimeServiceAllowsOpenAttempt(report.startup.runtime_service)) {
          const readyRecord: RuntimePlacementReadyRecord = {
            runtime_key: target.targetID,
            environment_id: target.environmentID,
            label: target.label,
            target_id: runtimeConnectionTargetIDForSavedTarget(target.hostAccess, target.targetID),
            host_access: target.hostAccess,
            placement: resolution.placement,
            runtime_pid: report.startup.pid,
            runtime_started_at_unix_ms: report.startup.started_at_unix_ms,
            runtime_service: report.startup.runtime_service,
          };
          runtimePlacementReadyByTargetID.set(target.targetID, readyRecord);
          if (maintenance) {
            runtimePlacementMaintenanceByTargetID.set(target.targetID, maintenance);
          } else {
            runtimePlacementMaintenanceByTargetID.delete(target.targetID);
          }
          return {
            running: true,
            startup: report.startup,
            local_ui_url: '',
            open_connection_required: true,
            runtime_service: report.startup.runtime_service,
            runtime_control_status: desktopRuntimeControlStatusMissing(
              'forward_unavailable',
              'Open this runtime to prepare the Desktop bridge and provider connection.',
            ),
            maintenance,
            placement: resolution.placement,
            binary_path: probe.binary_path,
            ready_record: readyRecord,
            runtime_target_available: true,
          };
        }
        const runtimeMaintenance = sshRuntimeMaintenanceFromStartup(
          report.startup,
          'This container runtime is running but cannot open with this Desktop yet.',
        );
        runtimePlacementMaintenanceByTargetID.set(target.targetID, runtimeMaintenance);
        runtimePlacementReadyByTargetID.delete(target.targetID);
        return {
          running: true,
          startup: report.startup,
          local_ui_url: '',
          open_connection_required: true,
          runtime_service: report.startup.runtime_service,
          runtime_control_status: desktopRuntimeControlStatusMissing(
            'forward_unavailable',
            'Open this runtime to prepare the Desktop bridge and provider connection.',
          ),
          maintenance: runtimeMaintenance,
          placement: resolution.placement,
          binary_path: probe.binary_path,
          runtime_target_available: true,
        };
      }
      if (probe.status !== 'missing_binary') {
        const maintenance = buildDesktopRuntimeMaintenanceRequirement({
          kind: 'runtime_update_required',
          required_for: 'open',
          recovery_action: 'update_runtime',
          can_desktop_start: false,
          can_desktop_restart: false,
          has_active_work: true,
          active_work_label: 'Existing runtime work may be active',
          active_workload: runtimeServiceWorkloadCounts(undefined),
          current_runtime_version: probe.reported_release_tag ?? undefined,
          target_runtime_version: probe.target_release_tag ?? resolveSSHRuntimeReleaseTag(),
          message: 'Update this container runtime before opening it with this Desktop.',
        });
        runtimePlacementMaintenanceByTargetID.set(target.targetID, maintenance);
        runtimePlacementReadyByTargetID.delete(target.targetID);
        return {
          running: false,
          local_ui_url: '',
          runtime_control_status: desktopRuntimeControlStatusMissing('not_reported', maintenance.message),
          maintenance,
          placement: resolution.placement,
          binary_path: probe.binary_path,
          runtime_target_available: true,
        };
      }
    } catch (error) {
      runtimePlacementReadyByTargetID.delete(target.targetID);
      // Read-only detection should never start or replace a container runtime.
      return {
        running: false,
        local_ui_url: '',
        runtime_control_status: desktopRuntimeControlStatusMissing(
          'unverified',
          `Could not verify runtime status: ${error instanceof Error ? error.message : String(error)}`,
        ),
        maintenance: runtimePlacementMaintenanceByTargetID.get(target.targetID),
        placement: resolution.placement,
        runtime_target_available: true,
      };
    } finally {
      await executor.release();
    }
    runtimePlacementReadyByTargetID.delete(target.targetID);
    return {
      running: false,
      local_ui_url: '',
      runtime_control_status: desktopRuntimeControlStatusMissing(
        'not_started',
        'Start this runtime before connecting it to a provider.',
      ),
      maintenance: runtimePlacementMaintenanceByTargetID.get(target.targetID),
      placement: resolution.placement,
      runtime_target_available: true,
    };
  }
  await clearRuntimePlacementTargetRecords(target.targetID);
  return {
    running: false,
    local_ui_url: '',
    runtime_control_status: desktopRuntimeControlStatusMissing(
      runtimeControlReasonCodeForContainerResolution(resolution.status),
      resolution.message,
    ),
    maintenance: runtimePlacementMaintenanceByTargetID.get(target.targetID),
    placement: target.placement,
    runtime_target_available: false,
  };
}

function createInitialLoadDeferred(): Readonly<{
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
}> {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = (error: Error) => innerReject(error);
  });
  return {
    promise,
    resolve,
    reject,
  };
}

function clearExpiredPendingControlPlaneAuthorizations(now = Date.now()): void {
  for (const [state, pendingAuthorization] of pendingControlPlaneAuthorizationsByState) {
    if (!isPendingControlPlaneAuthorizationExpired(pendingAuthorization, now)) {
      continue;
    }
    pendingControlPlaneAuthorizationsByState.delete(state);
  }
}

function rememberPendingControlPlaneAuthorization(pendingAuthorization: PendingControlPlaneAuthorization): void {
  clearExpiredPendingControlPlaneAuthorizations(pendingAuthorization.created_at_unix_ms);
  for (const [state, existing] of pendingControlPlaneAuthorizationsByState) {
    if (existing.cloud_origin === pendingAuthorization.cloud_origin) {
      pendingControlPlaneAuthorizationsByState.delete(state);
    }
  }
  pendingControlPlaneAuthorizationsByState.set(pendingAuthorization.state, pendingAuthorization);
}

function consumePendingControlPlaneAuthorization(state: string): PendingControlPlaneAuthorization | null {
  const cleanState = compact(state);
  if (cleanState === '') {
    return null;
  }
  clearExpiredPendingControlPlaneAuthorizations();
  const pendingAuthorization = pendingControlPlaneAuthorizationsByState.get(cleanState) ?? null;
  if (!pendingAuthorization) {
    return null;
  }
  pendingControlPlaneAuthorizationsByState.delete(cleanState);
  if (isPendingControlPlaneAuthorizationExpired(pendingAuthorization)) {
    return null;
  }
  return pendingAuthorization;
}

function clearPendingControlPlaneAuthorizations(cloudOrigin: string): void {
  const cleanCloudOrigin = normalizeControlPlaneOrigin(cloudOrigin);
  for (const [state, pendingAuthorization] of pendingControlPlaneAuthorizationsByState) {
    if (pendingAuthorization.cloud_origin === cleanCloudOrigin) {
      pendingControlPlaneAuthorizationsByState.delete(state);
    }
  }
}

function launcherActionSuccess(
  outcome: DesktopLauncherActionSuccess['outcome'],
  options: Readonly<{
    environmentID?: string;
    operationKey?: string;
    operationStartedAtUnixMS?: number;
    sessionKey?: string;
    utilityWindowKind?: DesktopLauncherActionSuccess['utility_window_kind'];
    reinstallPreview?: DesktopLauncherActionSuccess['reinstall_preview'];
  }> = {},
): DesktopLauncherActionSuccess {
  return {
    ok: true,
    outcome,
    environment_id: options.environmentID,
    operation_key: compact(options.operationKey) || undefined,
    operation_started_at_unix_ms: Number.isFinite(options.operationStartedAtUnixMS)
      && Number(options.operationStartedAtUnixMS) > 0
      ? Math.floor(Number(options.operationStartedAtUnixMS))
      : undefined,
    session_key: options.sessionKey,
    utility_window_kind: options.utilityWindowKind,
    reinstall_preview: options.reinstallPreview,
  };
}

function launcherActionFailure(
  code: DesktopLauncherActionFailureCode,
  scope: DesktopLauncherActionFailureScope,
  message: string,
  options: Readonly<{
    environmentID?: string;
    gatewayID?: string;
    gatewayLabel?: string;
    gatewayEnvironmentID?: string;
    operationKey?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
    shouldRefreshSnapshot?: boolean;
    failure?: DesktopOperationFailurePresentation;
    retryAction?: DesktopLauncherActionRequest;
    continuationAction?: DesktopLauncherActionRequest;
    resolveFocus?: DesktopLauncherActionFailure['resolve_focus'];
    gatewayStartRequiredPayload?: DesktopLauncherActionFailure['gateway_start_required_payload'];
  }> = {},
): DesktopLauncherActionFailure {
  const failure = options.failure;
  return {
    ok: false,
    code,
    scope,
    message: compact(failure?.summary) || compact(message),
    environment_id: compact(options.environmentID) || undefined,
    connection_id: compact(options.gatewayID) || undefined,
    gateway_label: compact(options.gatewayLabel) || undefined,
    gateway_environment_id: compact(options.gatewayEnvironmentID) || undefined,
    operation_key: compact(options.operationKey) || undefined,
    cloud_origin: compact(options.cloudOrigin) || undefined,
    cloud_id: compact(options.cloudID) || undefined,
    env_public_id: compact(options.envPublicID) || undefined,
    should_refresh_snapshot: options.shouldRefreshSnapshot === true || undefined,
    ...(failure ? { failure } : {}),
    ...(options.retryAction ? { retry_action: options.retryAction } : {}),
    ...(options.continuationAction ? { continuation_action: options.continuationAction } : {}),
    ...(options.resolveFocus ? { resolve_focus: options.resolveFocus } : {}),
    ...(options.gatewayStartRequiredPayload ? { gateway_start_required_payload: options.gatewayStartRequiredPayload } : {}),
  };
}

function launcherActionFailureFromRuntimeLifecycleError(
  error: unknown,
  options: Readonly<{
    scope: Extract<DesktopLauncherActionFailureScope, 'environment' | 'gateway'>;
    environmentID?: string;
    gatewayID?: string;
    gatewayLabel?: string;
  }>,
): DesktopLauncherActionFailure | null {
  if (!(error instanceof RuntimeLifecycleInProgressError)) {
    return null;
  }
  const activeAction = error.active_operation.intent;
  return launcherActionFailure(
    'runtime_lifecycle_in_progress',
    options.scope,
    `Another runtime lifecycle operation (${activeAction}) is already in progress.`,
    {
      environmentID: options.environmentID,
      gatewayID: options.gatewayID,
      gatewayLabel: options.gatewayLabel,
      operationKey: error.active_operation.operation_key,
      shouldRefreshSnapshot: true,
    },
  );
}

function launcherActionFailureFromProviderAuthError(
  error: unknown,
  options: Readonly<{
    environmentID?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
  }> = {},
): DesktopLauncherActionFailure | null {
  if (error instanceof DesktopProviderRequestError && (error.status === 401 || error.status === 403)) {
    return launcherActionFailure(
      'control_plane_auth_required',
      'control_plane',
      DESKTOP_PROVIDER_RECONNECT_MESSAGE,
      {
        environmentID: options.environmentID,
        cloudOrigin: options.cloudOrigin || error.cloudOrigin,
        cloudID: options.cloudID,
        envPublicID: options.envPublicID,
      },
    );
  }
  return null;
}

function launcherActionFailureFromUnexpectedError(error: unknown): DesktopLauncherActionFailure {
  if (error instanceof DesktopProviderRequestError) {
    if (error.status === 401 || error.status === 403) {
      return launcherActionFailure(
        'control_plane_auth_required',
        'control_plane',
        DESKTOP_PROVIDER_RECONNECT_MESSAGE,
        {
          cloudOrigin: error.cloudOrigin,
        },
      );
    }
    if (error.code === 'provider_invalid_json' || error.code === 'provider_invalid_response') {
      return launcherActionFailure(
        'provider_invalid_response',
        'control_plane',
        error.message || 'The provider returned an invalid response.',
        {
          cloudOrigin: error.cloudOrigin,
        },
      );
    }
    return launcherActionFailure(
      'provider_unreachable',
      'control_plane',
      error.message || 'Desktop could not reach the provider.',
      {
        cloudOrigin: error.cloudOrigin,
      },
    );
  }

  return launcherActionFailure(
    'action_invalid',
    'global',
    error instanceof Error ? error.message : String(error) || 'Desktop could not complete that action.',
  );
}

function desktopFailureFromError(
  error: unknown,
  fallback: Readonly<{
    code?: DesktopOperationFailurePresentation['code'];
    title: string;
    titleKey?: DesktopOperationFailurePresentation['title_key'];
    summary: string;
    summaryKey?: DesktopOperationFailurePresentation['summary_key'];
    detail?: string;
    recoveryHint?: string;
    targetLabel?: string;
  }>,
): DesktopOperationFailurePresentation {
  return operationFailureFromUnknown(error, desktopOperationFailurePresentation({
    code: fallback.code,
    title: fallback.title,
    titleKey: fallback.titleKey,
    summary: fallback.summary,
    summaryKey: fallback.summaryKey,
    detail: fallback.detail,
    recoveryHint: fallback.recoveryHint,
    targetLabel: fallback.targetLabel,
  }));
}

function structuredDesktopFailureSource(error: unknown): unknown {
  const pending: unknown[] = [error];
  const visited = new Set<unknown>();
  while (pending.length > 0) {
    const candidate = pending.shift();
    if (candidate === undefined || candidate === null || visited.has(candidate)) {
      continue;
    }
    visited.add(candidate);
    if (isDesktopOperationFailureError(candidate)) {
      return candidate;
    }
    if (candidate instanceof AggregateError) {
      pending.unshift(...candidate.errors);
    }
    if (candidate instanceof Error && candidate.cause !== undefined) {
      pending.unshift(candidate.cause);
    }
  }
  return error;
}

function reinstallFailureForPhase(
  error: unknown,
  phase: ReinstallTargetProgressPhase,
  targetLabel: string,
): DesktopOperationFailurePresentation {
  const structured = isDesktopOperationFailureError(error) ? error.presentation : null;
  if (structured && structured.code !== 'runtime_host_command_failed' && structured.code !== 'operation_failed') {
    return {
      ...structured,
      target_label: structured.target_label || targetLabel,
    };
  }
  const mapped = (() => {
    switch (phase) {
      case 'direct_channel_open':
      case 'target_resolved':
        return {
          code: 'reinstall_direct_channel_failed' as const,
          title: 'Redeven direct connection failed',
          titleKey: 'progress.reinstallDirectChannelFailedTitle' as const,
          summary: `Desktop could not open the confirmed direct channel to "${targetLabel}".`,
          summaryKey: 'progress.reinstallDirectChannelFailedSummary' as const,
        };
      case 'package_batch_prepared_and_verified':
        return {
          code: 'reinstall_package_batch_failed' as const,
          title: 'Redeven Runtime package preparation failed',
          titleKey: 'progress.reinstallPackageBatchFailedTitle' as const,
          summary: `Desktop could not prepare and verify the Runtime package for "${targetLabel}".`,
          summaryKey: 'progress.reinstallPackageBatchFailedSummary' as const,
        };
      case 'old_root_isolated_or_cleared':
      case 'old_data_cleaned':
        return {
          code: 'reinstall_filesystem_failed' as const,
          title: 'Redeven target could not be replaced',
          titleKey: 'progress.reinstallFilesystemFailedTitle' as const,
          summary: `The operating system refused to replace the exact confirmed Redeven root on "${targetLabel}".`,
          summaryKey: 'progress.reinstallFilesystemFailedSummary' as const,
        };
      case 'runtime_installed':
        return {
          code: 'reinstall_runtime_install_failed' as const,
          title: 'Fresh Runtime installation failed',
          titleKey: 'progress.reinstallRuntimeInstallFailedTitle' as const,
          summary: `Desktop could not install the verified Runtime package on "${targetLabel}".`,
          summaryKey: 'progress.reinstallRuntimeInstallFailedSummary' as const,
        };
      case 'runtime_started':
        return {
          code: 'reinstall_runtime_start_failed' as const,
          title: 'Fresh Runtime start failed',
          titleKey: 'progress.reinstallRuntimeStartFailedTitle' as const,
          summary: `The freshly installed Runtime did not start on "${targetLabel}".`,
          summaryKey: 'progress.reinstallRuntimeStartFailedSummary' as const,
        };
      case 'runtime_verified':
        return {
          code: 'reinstall_runtime_verification_failed' as const,
          title: 'Fresh Runtime verification failed',
          titleKey: 'progress.reinstallRuntimeVerificationFailedTitle' as const,
          summary: `Desktop could not verify one ready current Runtime process on "${targetLabel}".`,
          summaryKey: 'progress.reinstallRuntimeVerificationFailedSummary' as const,
        };
      case 'catalog_and_local_ui_verified':
        return {
          code: 'reinstall_runtime_access_failed' as const,
          title: 'Fresh Runtime access verification failed',
          titleKey: 'progress.reinstallRuntimeAccessFailedTitle' as const,
          summary: `Desktop could not verify the bridge, Catalog, and Local UI on "${targetLabel}".`,
          summaryKey: 'progress.reinstallRuntimeAccessFailedSummary' as const,
        };
      default:
        return {
          code: 'operation_failed' as const,
          title: 'Redeven reinstall failed',
          titleKey: 'confirm.reinstallFailedTitle' as const,
          summary: error instanceof Error ? error.message : String(error),
        };
    }
  })();
  return desktopOperationFailurePresentation({
    ...mapped,
    targetLabel,
    ...(structured?.detail ? { detail: structured.detail } : {}),
    ...(structured?.recovery_hint ? { recoveryHint: structured.recovery_hint } : {}),
    ...(structured?.diagnostics ? { diagnostics: structured.diagnostics } : {}),
  });
}

function launcherActionFailureFromRuntimeStartError(
  error: unknown,
  options: Readonly<{
    environmentID?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
    operation?: DesktopRuntimeLifecycleOperation;
  }> = {},
): DesktopLauncherActionFailure {
  const operation = options.operation ?? 'start';
  const conflict = launcherActionFailureFromRuntimeWorkloadChange(error, options);
  if (conflict) {
    return conflict;
  }
  const fallback = desktopOperationFailurePresentation({
    code: 'operation_failed',
    title: runtimeLifecycleFailureToastTitle(operation),
    summary: runtimeLifecycleFailureSummary(operation),
  });
  const failure = operationFailureFromUnknown(error, fallback);
  return launcherActionFailure(
    'runtime_start_failed',
    'environment',
    failure.summary,
    {
      environmentID: options.environmentID,
      cloudOrigin: options.cloudOrigin,
      cloudID: options.cloudID,
      envPublicID: options.envPublicID,
      shouldRefreshSnapshot: true,
      failure,
    },
  );
}

function runtimeStartFailureOperationForIntent(
  intent: RuntimeLifecycleIntent | undefined,
): DesktopRuntimeLifecycleOperation {
  switch (intent) {
    case 'start':
    case 'stop':
    case 'restart':
    case 'update':
      return intent;
    default:
      return 'restart';
  }
}

function launcherActionFailureFromRuntimeWorkloadChange(
  error: unknown,
  options: Readonly<{
    scope?: Extract<DesktopLauncherActionFailureScope, 'environment' | 'gateway'>;
    environmentID?: string;
    gatewayID?: string;
    gatewayLabel?: string;
    operationKey?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
  }> = {},
): DesktopLauncherActionFailure | null {
  if (!(error instanceof RuntimeProcessCommandError) || error.code !== 'runtime_inventory_changed') {
    return null;
  }
  const failure = desktopOperationFailurePresentation({
    code: 'confirmation_required',
    title: 'Runtime Confirmation Required',
    titleKey: 'progress.runtimeConfirmationRequiredTitle',
    summary: 'The Runtime workload changed before this operation could continue.',
    summaryKey: 'progress.runtimeConfirmationRequiredSummary',
    detail: error.message,
    detailKey: 'progress.runtimeConfirmationRequiredDetail',
    recoveryHint: 'Review the current Runtime workload, then confirm again to continue.',
    recoveryHintKey: 'progress.runtimeConfirmationRequiredRecoveryHint',
    diagnostics: [{
      channel: 'runtime_process_error',
      label: 'Runtime process error',
      text: `${error.code}: ${error.message}`,
    }],
  });
  return launcherActionFailure(
    'confirmation_required',
    options.scope ?? 'environment',
    failure.summary,
    {
      environmentID: options.environmentID,
      gatewayID: options.gatewayID,
      gatewayLabel: options.gatewayLabel,
      operationKey: options.operationKey,
      cloudOrigin: options.cloudOrigin,
      cloudID: options.cloudID,
      envPublicID: options.envPublicID,
      shouldRefreshSnapshot: true,
      failure,
    },
  );
}

function launcherActionFailureFromCloudLinkError(
  error: unknown,
  options: Readonly<{
    environmentID?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
  }> = {},
): DesktopLauncherActionFailure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof RuntimeControlError) {
    return launcherActionFailure(
      error.code === 'RUNTIME_CONTROL_INVALID_RESPONSE'
        || error.code === 'CLOUD_LINK_INVALID_RESPONSE'
        ? 'provider_invalid_response'
        : 'cloud_link_failed',
      'environment',
      message || 'Desktop could not connect the Local Runtime to the provider.',
      {
        environmentID: options.environmentID,
        cloudOrigin: options.cloudOrigin,
        cloudID: options.cloudID,
        envPublicID: options.envPublicID,
        shouldRefreshSnapshot: true,
      },
    );
  }
  return launcherActionFailure(
    'cloud_link_failed',
    'environment',
    message || 'Desktop could not connect the Local Runtime to the provider.',
    {
      environmentID: options.environmentID,
      cloudOrigin: options.cloudOrigin,
      cloudID: options.cloudID,
      envPublicID: options.envPublicID,
      shouldRefreshSnapshot: true,
    },
  );
}

function preferencesPaths() {
  return defaultDesktopPreferencesPaths(app.getPath('userData'));
}

let desktopSecretCodec: ReturnType<typeof createDesktopSecretCodec> | undefined;
let developmentCredentialRecovery: DesktopWelcomeSnapshot['credential_recovery'];
function preferencesCodec(migrateLegacy = false) {
  try {
    return desktopSecretCodec ??= createDesktopSecretCodec({
      isPackaged: app.isPackaged,
      developmentInstanceID: process.env.REDEVEN_DESKTOP_DEV_INSTANCE_ID,
      migrateLegacy,
      userDataRoot: app.getPath('userData'),
      stateRoot: preferencesPaths().stateRoot,
      safeStorage,
    });
  } catch (error) {
    if (error instanceof DevelopmentSecretStorageError) throw error;
    if (!app.isPackaged && process.env.REDEVEN_DESKTOP_DEV_INSTANCE_ID?.trim()) {
      throw new DevelopmentSecretStorageError(false, { cause: error });
    }
    throw error;
  }
}

function desktopRedevenCloudOriginPolicy(): RedevenCloudOriginPolicy {
  return {
    allow_development: !app.isPackaged,
  };
}

function gatewayStore(): GatewayStore {
  if (!gatewayStoreCache) {
    gatewayStoreCache = new GatewayStore(defaultGatewayStorePath(preferencesPaths().stateRoot));
  }
  return gatewayStoreCache;
}

function gatewaySecretsFilePath(): string {
  return path.join(preferencesPaths().stateRoot, 'local-environment', 'gateway', 'gateway-secrets.json');
}

async function readGatewaySecretsFile(): Promise<Record<string, { encoding: string; data: string }>> {
  try {
    const raw = await fs.readFile(gatewaySecretsFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown; secrets?: unknown };
    const secrets = parsed.secrets && typeof parsed.secrets === 'object'
      ? parsed.secrets as Record<string, { encoding: string; data: string }>
      : {};
    return Object.fromEntries(Object.entries(secrets).filter(([key, value]) => (
      compact(key) !== ''
      && !!value
      && typeof value === 'object'
      && typeof value.encoding === 'string'
      && typeof value.data === 'string'
    )));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {};
    }
    throw error;
  }
}

async function writeGatewaySecretsFile(secrets: Record<string, { encoding: string; data: string }>): Promise<void> {
  const filePath = gatewaySecretsFilePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(filePath, `${JSON.stringify({ version: 1, secrets }, null, 2)}\n`, { mode: 0o600 });
}

function gatewaySecretStore(): GatewaySecretStore {
  const codec = preferencesCodec();
  return {
    writeSecret: async (key, value) => {
      const cleanKey = compact(key);
      if (!cleanKey) {
        return;
      }
      const secrets = await readGatewaySecretsFile();
      secrets[cleanKey] = codec.encodeSecret(String(value ?? ''));
      await writeGatewaySecretsFile(secrets);
    },
    readSecret: async (key) => {
      const cleanKey = compact(key);
      if (!cleanKey) {
        return '';
      }
      const secret = (await readGatewaySecretsFile())[cleanKey];
      return secret ? codec.decodeSecret(secret) : '';
    },
    deleteSecret: async (key) => {
      const cleanKey = compact(key);
      if (!cleanKey) {
        return;
      }
      const secrets = await readGatewaySecretsFile();
      delete secrets[cleanKey];
      await writeGatewaySecretsFile(secrets);
    },
  };
}

function gatewayLifecycleManager(): GatewayLifecycleManager {
  if (!gatewayLifecycleManagerCache) {
    const bundle = requireDesktopBundle();
    gatewayLifecycleManagerCache = new GatewayLifecycleManager({
      secret_store: gatewaySecretStore(),
      runtime_release_tag: resolveSSHRuntimeReleaseTag(),
      release_base_url: PUBLIC_REDEVEN_RELEASE_BASE_URL,
      asset_cache_root: desktopRuntimePackageCacheRoot(),
      temp_root: app.getPath('temp'),
      source_runtime_root: process.env.REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT,
      local_ui_bind: compact(process.env.REDEVEN_DESKTOP_LOCAL_UI_BIND),
      target_commit: bundle.commit,
      lifecycle_coordinator: runtimeLifecycleCoordinator,
      ssh_transport_manager: desktopSSHTransportManager,
    });
  }
  return gatewayLifecycleManagerCache;
}

function directReinstallTargetDescriptors(preferences: DesktopPreferences): readonly ReinstallTargetDescriptor[] {
  const descriptors: ReinstallTargetDescriptor[] = [
    ...(desktopPlatformCapabilities.native_local_environment ? [{
        environment_id: preferences.local_environment.id,
        label: preferences.local_environment.label,
        host_access: { kind: 'local_host' as const },
        placement: localHostRuntimeLifecyclePlacement(preferences.local_environment),
        affected_environment_ids: [preferences.local_environment.id],
      }] : []),
    ...preferences.saved_runtime_targets.map((target): ReinstallTargetDescriptor => ({
      environment_id: target.id,
      label: target.label,
      host_access: target.host_access,
      placement: target.placement,
      ...(target.ssh_password_configured && target.ssh_password
        ? { ssh_password: target.ssh_password }
        : {}),
      affected_environment_ids: [target.id],
    })),
  ];
  return descriptors.map((descriptor) => {
    const fingerprint = reinstallTargetDescriptorFingerprint(descriptor);
    return {
      ...descriptor,
      affected_environment_ids: descriptors
        .filter((candidate) => reinstallTargetDescriptorFingerprint(candidate) === fingerprint)
        .map((candidate) => candidate.environment_id),
    };
  });
}

async function resolveDirectReinstallTarget(
  environmentID: string,
): Promise<ReinstallTargetDescriptor> {
  const cleanEnvironmentID = compact(environmentID);
  const descriptor = directReinstallTargetDescriptors(await loadDesktopPreferencesCached())
    .find((candidate) => candidate.environment_id === cleanEnvironmentID);
  if (!descriptor) {
    throw new ReinstallTargetCoordinatorError(
      'reinstall_unsupported',
      'This environment is externally managed or has no independent Desktop direct channel.',
    );
  }
  return descriptor;
}

async function reinstallTargetPlatform(
  descriptor: ReinstallTargetDescriptor,
  executor: ReturnType<typeof runtimeHostExecutor>,
  signal?: AbortSignal,
): Promise<DesktopSSHRemotePlatform> {
  if (descriptor.placement.kind === 'container_process') {
    return parseContainerPlatformProbeOutput((await executor.run(containerRuntimePlatformProbeCommand({
      engine: descriptor.placement.container_engine,
      container_id: descriptor.placement.container_id,
    }), { ...(signal ? { signal } : {}) })).stdout);
  }
  const lines = (await executor.run(['sh', '-c', 'set -eu\nuname -s\nuname -m', 'redeven-reinstall-platform'], { ...(signal ? { signal } : {}) }))
    .stdout.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) {
    throw new Error('Desktop could not determine the reinstall target platform.');
  }
  return resolveDesktopSSHRemotePlatform(lines[0]!, lines[1]!);
}

async function closeDesktopSessionsForReinstallTarget(
  descriptor: ReinstallTargetDescriptor,
): Promise<void> {
  const affected = new Set(descriptor.affected_environment_ids);
  for (const sessionRecord of [...sessionsByKey.values()]) {
    if (
      !sessionRecord.closing
      && (
        affected.has(sessionRecord.target.environment_id)
      )
    ) {
      await finalizeSessionClosure(sessionRecord.session_key, {
        reason: 'runtime_restart',
      });
    }
  }
  for (const candidate of directReinstallTargetDescriptors(await loadDesktopPreferencesCached())) {
    if (affected.has(candidate.environment_id)) {
      await clearRuntimePlacementBridgeRecord(desktopRuntimeTargetID(
        candidate.host_access,
        candidate.placement,
        candidate.environment_id,
      )).catch(() => undefined);
    }
  }
}

async function clearDesktopStateForReinstallTarget(
  descriptor: ReinstallTargetDescriptor,
): Promise<void> {
  const affected = new Set(descriptor.affected_environment_ids);
  for (const candidate of directReinstallTargetDescriptors(await loadDesktopPreferencesCached())) {
    if (affected.has(candidate.environment_id)) {
      await clearRuntimePlacementTargetRecords(desktopRuntimeTargetID(
        candidate.host_access,
        candidate.placement,
        candidate.environment_id,
      )).catch(() => undefined);
      if (candidate.host_access.kind === 'ssh_host' && candidate.placement.kind === 'host_process') {
        clearSSHRuntimeReadyState(sshDesktopSessionKey(sshDetailsFromRuntimePlacement(
          candidate.host_access,
          candidate.placement,
        )));
      }
    }
  }
  if (affected.has((await loadDesktopPreferencesCached()).local_environment.id)) {
    localEnvironmentRuntimeRecord = null;
    runtimeFlowerTargetInFlight.clear();
    runtimeFlowerAccessCookies.clear();
  }
}

function resolvedReinstallRuntimePlacement(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
): DesktopRuntimePlacement {
  const declaredStateRoot = desktopRuntimePlacementStateRoot(descriptor.placement);
  const stateRoot = declaredStateRoot === descriptor.placement.runtime_root
    || declaredStateRoot === DEFAULT_DESKTOP_SSH_RUNTIME_ROOT
    || declaredStateRoot === '~/.redeven'
    ? targetRoot
    : declaredStateRoot;
  return {
    ...descriptor.placement,
    runtime_root: targetRoot,
    runtime_state_root: stateRoot,
  };
}

async function prepareFreshReinstallRuntimePackage(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
  operationID: string,
  executor: ReturnType<typeof runtimeHostExecutor>,
  platform: DesktopSSHRemotePlatform,
  onProgress?: (tasks: readonly DesktopComponentTaskProgress[]) => void,
  signal?: AbortSignal,
): Promise<PreparedReinstallRuntimePackage> {
  const sourceRuntimeRoot = compact(process.env.REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT) || undefined;
  const strategy: ReinstallRuntimePackageStrategy = descriptor.host_access.kind === 'ssh_host'
    && descriptor.placement.kind === 'host_process'
    && descriptor.placement.bootstrap_strategy === 'remote_install'
    && sourceRuntimeRoot === undefined
    ? 'remote_install'
    : 'desktop_upload';
  const releaseTag = resolveSSHRuntimeReleaseTag();
  const commit = requireDesktopBundle().commit;
  const releaseBaseURL = descriptor.placement.kind === 'host_process'
    ? descriptor.placement.release_base_url ?? PUBLIC_REDEVEN_RELEASE_BASE_URL
    : PUBLIC_REDEVEN_RELEASE_BASE_URL;
  const initial: ReinstallRuntimePackageProgress = {
    id: 'runtime',
    status: 'running',
    phase: 'preparing',
    strategy,
    detail_key: strategy === 'remote_install' ? 'common.remoteInstall' : 'common.desktopUpload',
  };
  onProgress?.([initial]);
  const report = (progress: ReinstallRuntimePackageProgress) => onProgress?.([progress]);
  let archiveData: Buffer;
  let cacheEntry: Awaited<ReturnType<typeof prepareDesktopRuntimeUploadAsset>>['cacheEntry'] | undefined;
  if (descriptor.host_access.kind === 'wsl_host') {
    const archivePath = compact(requireDesktopBundle().managed_wsl_archive_path);
    if (archivePath === '') {
      throw new Error('The verified embedded Linux x64 Runtime archive is unavailable.');
    }
    archiveData = await fs.readFile(archivePath);
    cacheEntry = undefined;
  } else {
    const asset = await prepareDesktopRuntimeUploadAsset({
      runtimeReleaseTag: releaseTag,
      releaseBaseURL,
      assetCacheRoot: desktopRuntimePackageCacheRoot(),
      packageKind: 'runtime',
      sourceRuntimeRoot,
      platform,
      fetchPolicy: runtimeReleaseFetchPolicy(45_000, signal),
      signal,
      onDownloadProgress: (transfer) => report({ ...initial, phase: 'transferring', ...transfer }),
    });
    archiveData = asset.archiveData;
    cacheEntry = asset.cacheEntry;
  }
  const archiveSHA256 = cacheEntry?.sha256 ?? crypto.createHash('sha256').update(archiveData).digest('hex');
  const prepared = await prepareReinstallRuntimePackage({
      executor,
      placement: descriptor.placement,
      target_root: targetRoot,
      operation_id: operationID,
      release_tag: releaseTag,
      commit,
      platform: platform.goos,
      architecture: platform.goarch,
      strategy,
      archive_sha256: archiveSHA256,
      archive_size_bytes: archiveData.byteLength,
      ...(strategy === 'remote_install'
      ? {
          remote_url: buildDesktopSSHReleaseAssetURL(releaseBaseURL, releaseTag, cacheEntry!.key.package_name),
        }
        : { archive: archiveData }),
      signal,
      on_progress: report,
    });
  return {
    ...prepared,
    process_helper_archive: runtimeProcessHelperArchiveFromRuntimePackage(archiveData),
  };
}

async function installFreshReinstallRuntime(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
  mode: 'wipe_data' | 'preserve_data',
  preparedPackage: PreparedReinstallRuntimePackage,
  executor: ReturnType<typeof runtimeHostExecutor>,
  signal?: AbortSignal,
): Promise<void> {
  const placement = resolvedReinstallRuntimePlacement(descriptor, targetRoot);
  await installReinstallRuntimePackage(executor, placement, targetRoot, preparedPackage, mode, signal);
}

async function startFreshReinstallRuntime(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
  executor: ReturnType<typeof runtimeHostExecutor>,
  mode: ReinstallTargetMode,
  signal?: AbortSignal,
): Promise<StartupReport> {
  const placement = resolvedReinstallRuntimePlacement(descriptor, targetRoot);
  return startReinstallRuntime({
    executor,
    placement,
    mode,
    target_root: targetRoot,
    state_root: desktopRuntimePlacementStateRoot(placement),
    signal,
  });
}

async function finalizeFreshReinstallRuntime(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
  operationID: string,
  executor: ReturnType<typeof runtimeHostExecutor>,
  signal?: AbortSignal,
): Promise<void> {
  await cleanupReinstallRuntimePackage(executor, descriptor.placement, targetRoot, operationID, signal);
}

async function rollbackFreshReinstallRuntime(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
  operationID: string,
  executor: ReturnType<typeof runtimeHostExecutor>,
  signal?: AbortSignal,
): Promise<void> {
  await rollbackReinstallRuntimePackage(executor, descriptor.placement, targetRoot, operationID, signal);
}

async function verifyFreshDirectReinstallTarget(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
  preparedPackage: PreparedReinstallRuntimePackage,
  startup: StartupReport,
  executor: ReturnType<typeof runtimeHostExecutor>,
  mode: ReinstallTargetMode,
  signal?: AbortSignal,
): Promise<void> {
  const placement = resolvedReinstallRuntimePlacement(descriptor, targetRoot);
  const ready = await verifyReinstallRuntimeReady({
    executor,
    placement,
    mode,
    target_root: targetRoot,
    state_root: desktopRuntimePlacementStateRoot(placement),
    prepared: preparedPackage,
    startup,
    signal,
  });
  const affectedIDs = new Set(descriptor.affected_environment_ids);
  const registeredDescriptors = directReinstallTargetDescriptors(await loadDesktopPreferencesCached())
    .filter((candidate) => affectedIDs.has(candidate.environment_id));
  const targets = registeredDescriptors.length > 0 ? registeredDescriptors : [descriptor];
  for (const target of targets) {
    const targetID = desktopRuntimeTargetID(target.host_access, target.placement, target.environment_id);
    runtimePlacementReadyByTargetID.set(targetID, {
      runtime_key: targetID,
      environment_id: target.environment_id,
      label: target.label,
      target_id: runtimeConnectionTargetIDForSavedTarget(target.host_access, targetID),
      host_access: target.host_access,
      placement: resolvedReinstallRuntimePlacement(target, targetRoot),
      runtime_pid: ready.startup.pid,
      runtime_started_at_unix_ms: ready.startup.started_at_unix_ms,
      runtime_service: ready.startup.runtime_service,
    });
  }
}

async function verifyReinstallTargetCatalogAndLocalUI(
  descriptor: ReinstallTargetDescriptor,
  targetRoot: string,
  signal?: AbortSignal,
): Promise<void> {
  const placement = resolvedReinstallRuntimePlacement(descriptor, targetRoot);
  const targetID = desktopRuntimeTargetID(
    descriptor.host_access,
    descriptor.placement,
    descriptor.environment_id,
  );
  const ready = savedRuntimePlacementReadyRecord(
    targetID,
    descriptor.environment_id,
    descriptor.label,
    descriptor.host_access,
    descriptor.placement,
  );
  if (!ready?.runtime_service) {
    throw new Error('Fresh Runtime readiness is unavailable after installation.');
  }
  const bridge = await startRuntimePlacementBridgeSession({
    host_access: descriptor.host_access,
    placement,
    ssh_password: descriptor.ssh_password,
    ssh_credential_scope: descriptor.environment_id,
    ssh_transport_manager: desktopSSHTransportManager,
    fallback_local_id: descriptor.environment_id,
    signal,
  });
  try {
    const localUI = await probeLocalRuntimeBridgeStartup(bridge.startup, {
      timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
      signal,
      shellCacheScope: targetID,
    });
    if (!localUI.ok || !runtimeServiceIsOpenable(localUI.value.runtime_service)) {
      throw new Error('Desktop could not verify the fresh Local UI through the direct channel.');
    }
  } finally {
    await bridge.disconnect().catch(() => undefined);
  }
}

function reinstallTargetCoordinator(): ReinstallTargetCoordinator {
  if (!reinstallTargetCoordinatorCache) {
    reinstallTargetCoordinatorCache = new ReinstallTargetCoordinator({
      journal_root: path.join(preferencesPaths().stateRoot, 'maintenance', 'reinstall-target'),
      resolve_target: ({ environment_id }) => resolveDirectReinstallTarget(environment_id),
      resolve_candidates: async () => directReinstallTargetDescriptors(await loadDesktopPreferencesCached()),
      create_executor: (descriptor) => runtimeHostExecutor(
        descriptor.host_access,
        descriptor.environment_id,
        descriptor.ssh_password,
      ),
      prepare_platform: (descriptor, executor, signal) => reinstallTargetPlatform(descriptor, executor, signal),
      prepare_process_session: async (descriptor, targetRoot, executor, _platform, preparedPackage, signal) => openReinstallTargetProcessSession({
        executor,
        placement: descriptor.placement,
        target_root: targetRoot,
        ...(preparedPackage?.process_helper_archive
          ? { helper_archive: preparedPackage.process_helper_archive }
            : {
                helper_executable: `${targetRoot.replace(/\/$/u, '')}/runtime/managed/bin/redeven`,
              }),
        ...(descriptor.host_access.kind === 'local_host' && descriptor.placement.kind === 'host_process'
          ? { local_helper_executable: bundledRuntimeExecutablePath() }
          : {}),
        signal,
      }),
      mark_in_progress: (descriptor, preflightID) => writeReinstallTargetRequiredMarker(descriptor, {
        gatewayID: '',
        reason: `reinstall_in_progress:${preflightID}`,
      }),
      close_sessions: closeDesktopSessionsForReinstallTarget,
      clear_desktop_state: clearDesktopStateForReinstallTarget,
      prepare_runtime_package: prepareFreshReinstallRuntimePackage,
      install_runtime: installFreshReinstallRuntime,
      start_runtime: startFreshReinstallRuntime,
      finalize_install: finalizeFreshReinstallRuntime,
      rollback_install: rollbackFreshReinstallRuntime,
      verify_fresh_identity: verifyFreshDirectReinstallTarget,
      verify_catalog_and_local_ui: verifyReinstallTargetCatalogAndLocalUI,
      clear_completed_marker: clearReinstallTargetRequired,
    });
  }
  return reinstallTargetCoordinatorCache;
}

function stripSensitiveURLPayload(rawURL: string): string {
  const cleanURL = compact(rawURL);
  if (!cleanURL) {
    return '';
  }
  try {
    const url = new URL(cleanURL);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

function rendererSafeStartupReport(startup: StartupReport): StartupReport {
  const rendererStartup = { ...startup };
  delete rendererStartup.local_ui_bridge_url;
  delete rendererStartup.local_ui_bridge_token;
  delete rendererStartup.runtime_control;
  const localUIURLs = startup.local_ui_urls
    .map((url) => stripSensitiveURLPayload(url))
    .filter((url) => url !== '');
  return {
    ...rendererStartup,
    local_ui_url: localUIURLs[0] ?? '',
    local_ui_urls: localUIURLs,
  };
}

function rendererSafeSessionURL(session: DesktopSessionRecord): string {
  // Desktop bridge URLs are private transport authorities. They are valid only
  // inside the authenticated Electron request path and must never be projected
  // as user-copyable or browser-openable Environment endpoints.
  if (session.transport.kind === 'native_local_bridge' || session.transport.kind === 'placement_bridge') {
    return stripSensitiveURLPayload(session.startup.local_ui_url);
  }
  return stripSensitiveURLPayload(session.display_url) || stripSensitiveURLPayload(session.startup.local_ui_url);
}

function desktopStateStore(): DesktopStateStore {
  if (!desktopStateStoreCache) {
    desktopStateStoreCache = new DesktopStateStore(defaultDesktopStateStorePath(app.getPath('userData')));
  }
  return desktopStateStoreCache;
}

function desktopThemeState(): DesktopThemeState {
  if (!desktopThemeStateCache) {
    desktopThemeStateCache = new DesktopThemeState(
      desktopStateStore(),
      nativeTheme,
      process.platform,
      () => {
        refreshCodespaceLoadingDocuments();
        refreshWebServicePresentation();
      },
      requestLocalAppearance,
    );
    const refresh = () => { void desktopThemeStateCache?.refresh().catch(() => {}); };
    refresh();
    const timer = setInterval(refresh, 15_000);
    timer.unref();
    app.on('browser-window-focus', refresh);
    app.once('will-quit', () => { clearInterval(timer); app.off('browser-window-focus',refresh); });
  }
  desktopThemeStateCache.initialize();
  return desktopThemeStateCache;
}

function desktopLanguageState(): DesktopLanguageState {
  if (!desktopLanguageStateCache) {
    desktopLanguageStateCache = new DesktopLanguageState(desktopStateStore(), app, {
      onSnapshotChanged: () => {
        installOrRefreshAppMenu();
        broadcastDesktopWelcomeSnapshots();
        refreshWebServicePresentation();
      },
    });
  }
  desktopLanguageStateCache.initialize();
  return desktopLanguageStateCache;
}

function macApplicationBundlePath(): string {
  let current = path.dirname(app.getPath('exe'));
  while (current !== path.dirname(current)) {
    if (current.endsWith('.app')) {
      return current;
    }
    current = path.dirname(current);
  }
  return '';
}

function macApplicationIsInstalled(bundlePath: string): boolean {
  const normalized = path.resolve(bundlePath);
  return normalized.startsWith(`${path.sep}Applications${path.sep}`);
}

function broadcastDesktopUpdateSnapshot(snapshot: DesktopUpdateSnapshot): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(DESKTOP_UPDATE_SNAPSHOT_UPDATED_CHANNEL, snapshot);
    }
  }
}

async function requestDesktopUpdateRendererUI(): Promise<void> {
  await openDesktopWelcomeWindow({ stealAppFocus: true });
  const launcher = liveUtilityWindow('launcher');
  if (!launcher || launcher.webContents.isDestroyed()) {
    return;
  }
  const sendRequest = (): void => {
    if (!launcher.isDestroyed() && !launcher.webContents.isDestroyed()) {
      launcher.webContents.send(DESKTOP_UPDATE_OPEN_REQUESTED_CHANNEL);
    }
  };
  if (launcher.webContents.isLoadingMainFrame()) {
    launcher.webContents.once('did-finish-load', sendRequest);
  } else {
    sendRequest();
  }
}

async function prepareDesktopForUpdateInstallation(): Promise<void> {
  if (desktopUpdatePreparationTask) {
    return desktopUpdatePreparationTask;
  }
  if (quitPhase !== 'idle') {
    throw new Error('Desktop is already closing.');
  }
  quitPhase = 'update_installing';
  desktopUpdatePreparationTask = (async () => {
    await shutdownDesktopWindowsAndSessions();
    if (!desktopPlatformCapabilities.native_host_runtime) {
      // Windows Desktop owns only the Session and Bridge processes. WSL Runtime
      // processes remain running until the user stops the registered Environment.
      localEnvironmentRuntimeRecord = null;
      runtimeFlowerTargetInFlight.clear();
      runtimeFlowerAccessCookies.clear();
      return;
    }
    const preferences = await loadDesktopPreferencesCached();
    const environment = preferences.local_environment;
    const inventory = await inspectLocalManagedRuntimeProcesses({
      executablePath: bundledRuntimeExecutablePath(),
      runtimeRoot: localEnvironmentRuntimeRoot(environment),
      stateRoot: localEnvironmentStateRoot(),
      env: process.env,
    });
    if (inventory.summary.blocked > 0) {
      throw new Error('Desktop found a local Runtime process whose identity cannot be verified. Stop it before installing the update.');
    }
    if (inventory.instances.length > 0) {
      await stopLocalManagedRuntimeProcesses({
        executablePath: bundledRuntimeExecutablePath(),
        runtimeRoot: localEnvironmentRuntimeRoot(environment),
        stateRoot: localEnvironmentStateRoot(),
        env: process.env,
        inventory,
        timeoutMs: 10_000,
      });
    }
    localEnvironmentRuntimeRecord = null;
    runtimeFlowerTargetInFlight.delete(`local:${localHostRuntimeLifecycleTargetKey(environment)}`);
    runtimeFlowerAccessCookies.clear();
  })();
  try {
    await desktopUpdatePreparationTask;
  } catch (error) {
    quitPhase = 'idle';
    await requestDesktopUpdateRendererUI().catch((restoreError) => {
      console.warn(`[redeven:desktop-update] Could not restore the launcher after update preparation failed: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`);
    });
    throw error;
  } finally {
    desktopUpdatePreparationTask = null;
  }
}

function createDesktopUpdateAdapter(): Readonly<{
  adapter: DesktopUpdateAdapter | null;
  blockedMessageKey?: string;
}> {
  if (!app.isPackaged) {
    return {
      adapter: null,
      blockedMessageKey: 'desktopUpdate.unsupportedBuild',
    };
  }
  if (process.platform === 'darwin') {
    const adapter = new MacSparkleUpdateAdapter({
      currentVersion: app.getVersion(),
    });
    const bundlePath = macApplicationBundlePath();
    if (!bundlePath || !macApplicationIsInstalled(bundlePath)) {
      return { adapter, blockedMessageKey: 'desktopUpdate.moveToApplications' };
    }
    const addonPath = path.join(process.resourcesPath, 'native', 'redeven_sparkle.node');
    const frameworkPath = path.join(bundlePath, 'Contents', 'Frameworks', 'Sparkle.framework');
    if (!existsSync(addonPath) || !existsSync(frameworkPath)) {
      return { adapter, blockedMessageKey: 'desktopUpdate.unsupportedBuild' };
    }
    return { adapter };
  }
  if (process.platform === 'linux') {
    linuxPackageUpdateAdapterCache = new LinuxPackageUpdateAdapter({
      currentVersion: app.getVersion(),
      automaticallyChecksForUpdates: () => desktopStateStore().linuxAutomaticallyChecksForUpdates(),
      setAutomaticallyChecksForUpdates: (enabled) => desktopStateStore().setLinuxAutomaticallyChecksForUpdates(enabled),
    });
    return { adapter: linuxPackageUpdateAdapterCache };
  }
  return { adapter: null, blockedMessageKey: 'desktopUpdate.unsupportedBuild' };
}

function desktopUpdateCoordinator(): DesktopUpdateCoordinator {
  if (desktopUpdateCoordinatorCache) {
    return desktopUpdateCoordinatorCache;
  }
  const configuration = createDesktopUpdateAdapter();
  desktopUpdateCoordinatorCache = new DesktopUpdateCoordinator({
    ...configuration,
    currentVersion: app.getVersion(),
    automaticCheckDue: () => (
      Date.now() - desktopStateStore().linuxLastAutomaticUpdateCheckAtMS() >= 86_400_000
    ),
    recordAutomaticCheck: (checkedAtMS) => desktopStateStore().setLinuxLastAutomaticUpdateCheckAtMS(checkedAtMS),
    prepareForInstallation: prepareDesktopForUpdateInstallation,
    onInstallationFailure: async () => {
      if (quitPhase !== 'update_installing') {
        return;
      }
      quitPhase = 'idle';
      await requestDesktopUpdateRendererUI().catch((error) => {
        console.warn(`[redeven:desktop-update] Could not restore the launcher after update installation failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    },
    openReleasePage: () => openExternalURL(PUBLIC_REDEVEN_RELEASE_BASE_URL),
    revealApplication: () => shell.showItemInFolder(macApplicationBundlePath() || app.getPath('exe')),
    openApplicationsFolder: async () => {
      const error = await shell.openPath('/Applications');
      if (error) throw new Error(error);
    },
    requestRendererUI: () => {
      void requestDesktopUpdateRendererUI().catch((error) => {
        console.warn(`[redeven:desktop-update] Could not open update UI: ${error instanceof Error ? error.message : String(error)}`);
      });
    },
    onSnapshotChanged: broadcastDesktopUpdateSnapshot,
  });
  return desktopUpdateCoordinatorCache;
}

function appMenuActions() {
  return {
    openConnectionCenter: () => {
      void openDesktopWelcomeWindow({
        entryReason: openSessionSummaries().length > 0 ? 'switch_environment' : 'app_launch',
        stealAppFocus: true,
      }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        dialog.showErrorBox('Redeven Desktop failed to open the launcher', message || 'Unknown launcher error.');
      });
    },
    openAdvancedSettings: () => {
      void openAdvancedSettingsWindow().catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        dialog.showErrorBox('Redeven Desktop failed to open Environment Settings', message || 'Unknown settings error.');
      });
    },
    checkForUpdates: () => {
      void desktopUpdateCoordinator().perform({ kind: 'check_for_updates' });
    },
    requestQuit: () => {
      void requestQuit();
    },
  } as const;
}

function installOrRefreshAppMenu(): void {
  if (!app.isReady()) {
    return;
  }
  const i18n = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale);
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenuTemplate(appMenuActions(), i18n)));
}

function registerWindowStatePersistence(win: BrowserWindow, key: string): void {
  const dispose = attachDesktopWindowStatePersistence(win, desktopStateStore(), key);
  windowStateCleanup.set(win, dispose);
}

function cleanupWindowStatePersistence(win: BrowserWindow): void {
  const dispose = windowStateCleanup.get(win);
  if (!dispose) {
    return;
  }
  windowStateCleanup.delete(win);
  dispose();
}

async function loadDesktopPreferencesCached(): Promise<DesktopPreferences> {
  if (desktopPreferencesCache) {
    return desktopPreferencesCache;
  }
  if (!desktopPreferencesLoadPromise) {
    desktopPreferencesLoadPromise = (async () => {
      const paths = preferencesPaths();
      const loaded = await loadDesktopPreferences(paths, preferencesCodec());
      const restriction = restrictDesktopPreferencesToRedevenCloud(
        loaded,
        desktopRedevenCloudOriginPolicy(),
      );
      if (restriction.changed) {
        await saveDesktopPreferences(paths, restriction.preferences, preferencesCodec());
        const removedSummary = [
          `${restriction.removed_control_plane_count} control plane account(s)`,
          `${restriction.removed_provider_environment_count} cached environment(s)`,
          restriction.cleared_local_provider_binding ? '1 local binding snapshot' : '0 local binding snapshots',
        ].join(', ');
        redevenCloudCleanupIssue = {
          scope: 'startup',
          code: 'redeven_cloud_local_cleanup',
          title: 'Redeven Cloud update',
          title_key: 'issue.redevenCloudCleanupTitle',
          message: 'Saved custom control-plane data was removed from Desktop. Existing Runtime-side links were not changed.',
          message_key: 'issue.redevenCloudCleanupMessage',
          diagnostics_copy: `status: completed\ncode: redeven_cloud_local_cleanup\nremoved: ${removedSummary}`,
          target_url: '',
        };
      }
      desktopPreferencesCache = restriction.preferences;
      return restriction.preferences;
    })().finally(() => {
      desktopPreferencesLoadPromise = null;
    });
  }
  return desktopPreferencesLoadPromise;
}

function syncOpenSessionTargetsWithPreferences(preferences: DesktopPreferences): void {
  const managedByID = new Map<string, DesktopLocalEnvironmentState>(
    [[preferences.local_environment.id, preferences.local_environment] as const],
  );
  const savedLabelByURL = new Map(
    preferences.saved_environments.map((environment) => [environment.local_ui_url, environment.label]),
  );
  const savedRuntimeTargetLabelByID = new Map<string, string>(
    preferences.saved_runtime_targets.map((target) => [target.id, target.label]),
  );
  for (const session of sessionsByKey.values()) {
    if (session.target.kind === 'local_environment') {
      const localEnvironment = managedByID.get(session.target.environment_id);
      if (!localEnvironment) {
        continue;
      }
      session.target = buildLocalEnvironmentDesktopTarget(localEnvironment);
      continue;
    }
    if (session.target.kind === 'external_local_ui') {
      const savedLabel = savedLabelByURL.get(session.startup.local_ui_url);
      if (!savedLabel || savedLabel === session.target.label) {
        continue;
      }
      session.target = {
        ...session.target,
        label: savedLabel,
      };
      continue;
    }
    if (session.target.kind !== 'ssh_environment' && session.target.kind !== 'wsl_environment') {
      continue;
    }
    const savedLabel = savedRuntimeTargetLabelByID.get(session.target.environment_id);
    if (!savedLabel || savedLabel === session.target.label) {
      continue;
    }
    session.target = {
      ...session.target,
      label: savedLabel,
    };
  }
}

async function mutateDesktopPreferences(
  mutation: (current: DesktopPreferences) => DesktopPreferences,
): Promise<DesktopPreferences> {
  const task = desktopPreferencesMutationTail.then(async () => {
    const current = await loadDesktopPreferencesCached();
    const next = mutation(current);
    if (next === current) {
      return current;
    }
    await saveDesktopPreferences(preferencesPaths(), next, preferencesCodec());
    desktopPreferencesCache = next;
    syncOpenSessionTargetsWithPreferences(next);
    broadcastDesktopWelcomeSnapshots();
    return next;
  });
  desktopPreferencesMutationTail = task.then(() => undefined, () => undefined);
  return task;
}

function presentAppWindow(win: BrowserWindow, options?: Readonly<{ stealAppFocus?: boolean }>): void {
  if (win.isMinimized()) {
    win.restore();
  }
  if (!win.isVisible()) {
    win.show();
  }
  if (process.platform === 'darwin' && options?.stealAppFocus) {
    app.focus({ steal: true });
  } else {
    app.focus();
  }
  try {
    win.moveTop();
  } catch {
    // Best-effort only: some platforms/window managers may ignore stacking hints.
  }
  win.focus();
}

async function openExternalURL(url: string): Promise<void> {
  if (!url || url === 'about:blank') {
    return;
  }
  await shell.openExternal(url);
}

function openExternal(url: string): void {
  void openExternalURL(url);
}

function currentUtilityWindowState(kind: DesktopUtilityWindowKind): DesktopUtilityWindowState {
  return utilityWindowState.get(kind) ?? {
    surface: 'connect_environment',
    entryReason: openSessionSummaries().length > 0 ? 'switch_environment' : 'app_launch',
    issue: null,
    selectedEnvironmentID: '',
    navigationRevision: 0,
    flowerSettingsFocusRevision: 0,
  };
}

function setUtilityWindowState(kind: DesktopUtilityWindowKind, next: DesktopUtilityWindowState): void {
  utilityWindowState.set(kind, next);
}

function currentParentWindow(): BrowserWindow | undefined {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed()) {
    return focused;
  }
  for (const kind of UTILITY_WINDOW_KINDS) {
    const utilityWindow = liveUtilityWindow(kind);
    if (utilityWindow) {
      return utilityWindow;
    }
  }
  const focusedSession = lastFocusedSessionKey ? sessionsByKey.get(lastFocusedSessionKey) ?? null : null;
  const focusedSessionWindow = focusedSession ? liveTrackedBrowserWindow(focusedSession.root_window) : null;
  if (focusedSessionWindow) {
    return focusedSessionWindow;
  }
  const firstSession = sessionsByKey.values().next().value as DesktopSessionRecord | undefined;
  const firstSessionWindow = firstSession ? liveTrackedBrowserWindow(firstSession.root_window) : null;
  if (firstSessionWindow) {
    return firstSessionWindow;
  }
  return undefined;
}

function currentAppWindowCount(): number {
  return BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed()).length;
}

async function buildCurrentDesktopQuitImpact(): Promise<DesktopQuitImpact> {
  return buildDesktopQuitImpact({
    environment_window_count: openSessionSummaries().length,
    pending_operation_count: launcherOperations.operations().filter((operation) => (
      operation.status === 'running' || operation.status === 'canceling' || operation.status === 'cleanup_running'
    )).length,
    running_runtime_count: (localEnvironmentRuntimeRecord ? 1 : 0)
      + runtimePlacementBridgeRegistry.size,
  });
}

function requestImmediateQuit(): void {
  if (quitPhase === 'requested' || quitPhase === 'shutting_down') {
    app.quit();
    return;
  }
  quitPhase = 'requested';
  app.quit();
}

async function confirmDesktopImpact(
  model: DesktopConfirmationDialogModel,
  parentWindow: BrowserWindow | null | undefined,
): Promise<boolean> {
  const liveParentWindow = parentWindow && !parentWindow.isDestroyed()
    ? parentWindow
    : currentParentWindow();
  const result = await showDesktopConfirmationDialog({
    model,
    parentWindow: liveParentWindow,
    platform: process.platform,
  });
  return result === 'confirm';
}

async function requestFinalWindowClose(
  windowRecord: DesktopTrackedWindow,
): Promise<void> {
  const win = liveTrackedBrowserWindow(windowRecord);
  if (!win) {
    return;
  }

  const impact = await buildCurrentDesktopQuitImpact();
  if (shouldConfirmDesktopLastWindowClose(impact)) {
    try {
      const confirmed = await confirmDesktopImpact(
        buildDesktopLastWindowCloseConfirmationModel(impact, desktopLanguageState().getSnapshot().resolved_locale),
        win,
      );
      if (!confirmed) {
        return;
      }
    } catch {
      return;
    }
  }

  const liveWindow = liveTrackedBrowserWindow(windowRecord);
  if (!liveWindow) {
    return;
  }
  confirmedFinalWindowCloseWebContentsIDs.add(windowRecord.webContentsID);
  liveWindow.close();
}

async function requestQuit(
  source: DesktopQuitSource = 'explicit',
  parentWindow: BrowserWindow | null | undefined = currentParentWindow(),
): Promise<void> {
  if (quitPhase !== 'idle') {
    return;
  }

  const impact = await buildCurrentDesktopQuitImpact();
  if (shouldConfirmDesktopQuit(impact, source)) {
    quitPhase = 'confirming';
    try {
      const confirmed = await confirmDesktopImpact(
        buildDesktopQuitConfirmationModel(impact, desktopLanguageState().getSnapshot().resolved_locale),
        parentWindow,
      );
      if (!confirmed) {
        quitPhase = 'idle';
        return;
      }
    } catch {
      quitPhase = 'idle';
      return;
    }
  }

  quitPhase = 'requested';
  app.quit();
}

function desktopWelcomePageURL(): string {
  return pathToFileURL(resolveWelcomeRendererPath({ appPath: app.getAppPath() })).toString();
}

function utilityWindowStateKey(): string {
  return 'window:launcher';
}

function sessionWindowStateKey(sessionKey: DesktopSessionKey): string {
  return `window:session:${desktopSessionStateKeyFragment(sessionKey)}`;
}

function childWindowIdentity(frameName: string, targetURL: string): string {
  const cleanFrameName = String(frameName ?? '').trim();
  if (cleanFrameName !== '') {
    return cleanFrameName;
  }
  try {
    const url = new URL(targetURL);
    return `child:${url.pathname}${url.search}`;
  } catch {
    return `child:${targetURL}`;
  }
}

function sessionChildWindowStateKey(sessionKey: DesktopSessionKey, childKey: string): string {
  return `window:session:${desktopSessionStateKeyFragment(sessionKey)}:child:${encodeURIComponent(childKey)}`;
}

function sessionCodespaceWindowStateKey(sessionKey: DesktopSessionKey, codeSpaceID: string): string {
  return `window:session:${desktopSessionStateKeyFragment(sessionKey)}:codespace:${encodeURIComponent(codeSpaceID)}`;
}

function sessionWebServiceWindowStateKey(sessionKey: DesktopSessionKey, forwardID: string): string {
  return `window:session:${desktopSessionStateKeyFragment(sessionKey)}:web-service:${encodeURIComponent(forwardID)}`;
}

function sessionWebServicePartition(sessionKey: DesktopSessionKey, forwardID: string): string {
  // codeql[js/insufficient-password-hash]: this is a keyed partition namespace
  // pseudonym, never a password verifier; HMAC prevents exposing session ids.
  const digest = crypto.createHmac('sha256', 'redeven-web-service-partition-v1')
    .update(`${sessionKey}\u0000${forwardID}`)
    .digest('hex')
    .slice(0, 32);
  return `redeven-web-service-${digest}`;
}

function openSessionSummaries(): readonly DesktopSessionSummary[] {
  return [...sessionsByKey.values()]
    .filter((session) => !session.closing && Boolean(liveTrackedBrowserWindow(session.root_window)))
    .map((session) => ({
      session_key: session.session_key,
      target: session.target,
      lifecycle: session.lifecycle,
      entry_url: rendererSafeSessionURL(session),
      startup: rendererSafeStartupReport(session.startup),
      runtime_launch_mode: session.runtime_handle?.launch_mode,
      transport_kind: session.transport.kind,
    }));
}

function offlineRuntimeHealth(
  source: DesktopRuntimeHealth['source'],
  offlineReasonCode: NonNullable<DesktopRuntimeHealth['offline_reason_code']>,
  offlineReason: string,
): DesktopRuntimeHealth {
  return {
    status: 'offline',
    checked_at_unix_ms: Date.now(),
    source,
    offline_reason_code: offlineReasonCode,
    offline_reason: offlineReason,
  };
}

function runtimeHealthWithFreshness(
  health: DesktopRuntimeHealth,
  freshness: NonNullable<DesktopRuntimeHealth['freshness']>,
): DesktopRuntimeHealth {
  return {
    ...health,
    freshness,
  };
}

function checkingRuntimeHealth(
  source: DesktopRuntimeHealth['source'],
  offlineReasonCode: NonNullable<DesktopRuntimeHealth['offline_reason_code']>,
  offlineReason: string,
): DesktopRuntimeHealth {
  return runtimeHealthWithFreshness(
    offlineRuntimeHealth(source, offlineReasonCode, offlineReason),
    'checking',
  );
}

function recordWelcomeRuntimeProbeEvent(event: DesktopWelcomeRuntimeHealthProbeEvent): void {
  if (event.outcome !== 'failed') {
    return;
  }
  console.warn(
    `[redeven:welcome-runtime] Probe failed for ${event.target_kind} ${event.target_id} after ${event.duration_ms}ms: ${event.message ?? 'unknown error'}`,
  );
}

async function localEnvironmentPresenceFromRecord(
  environment: DesktopPreferences['local_environment'],
  record: LocalEnvironmentRuntimeRecord,
): Promise<DesktopRuntimePresence> {
  const targetID = desktopRuntimeConnectionTargetID('local_environment', environment.id);
  const hostAccess: DesktopRuntimeHostAccess = { kind: 'local_host' };
  const placement = localHostRuntimeLifecyclePlacement(environment);
  return managedRuntimePresence({
    targetID,
    placementTargetID: desktopRuntimeTargetID(hostAccess, placement, environment.id),
    kind: 'local_environment',
    environmentID: environment.id,
    label: environment.label,
    runtimeKey: environment.id,
    hostAccess,
    placement,
    running: true,
    localUIURL: record.startup.local_ui_url,
    localUIURLs: record.startup.local_ui_urls,
    localUIAddressIssues: record.startup.local_ui_address_issues,
    startedAtUnixMS: record.startup.started_at_unix_ms,
    runtimePlatform: record.startup.runtime_platform,
    runtimeLinuxDistribution: record.startup.runtime_linux_distribution,
    runtimeService: record.startup.runtime_service,
    runtimeControlStatus: await runtimeControlStatusForStartup(record.startup),
  });
}

function localEnvironmentMaintenanceProbeResult(
  environment: DesktopPreferences['local_environment'],
  maintenance: DesktopRuntimeMaintenanceRequirement,
): DesktopWelcomeRuntimeHealthProbeResult {
  const hostAccess: DesktopRuntimeHostAccess = { kind: 'local_host' };
  const placement = localHostRuntimeLifecyclePlacement(environment);
  return {
    health: {
      ...offlineRuntimeHealth('local_runtime_probe', 'unverified', maintenance.message),
      runtime_maintenance: maintenance,
    },
    presence: managedRuntimePresence({
      targetID: desktopRuntimeConnectionTargetID('local_environment', environment.id),
      placementTargetID: desktopRuntimeTargetID(hostAccess, placement, environment.id),
      kind: 'local_environment',
      environmentID: environment.id,
      label: environment.label,
      runtimeKey: environment.id,
      hostAccess,
      placement,
      running: true,
      localUIURL: '',
      runtimeControlStatus: desktopRuntimeControlStatusMissing('not_reported', maintenance.message),
      maintenance,
    }),
  };
}

async function probeLocalEnvironmentRuntimeHealth(
  preferences: DesktopPreferences,
  openSessions: readonly DesktopSessionSummary[],
): Promise<DesktopWelcomeRuntimeHealthProbeResult> {
  const localEnvironment = preferences.local_environment;
  const verifiedRecord = await verifyCurrentLocalEnvironmentRuntimeRecord(localEnvironment);
  if (verifiedRecord) {
    localRuntimeMaintenanceByEnvironmentID.delete(localEnvironment.id);
    return {
      health: desktopWelcomeOnlineRuntimeHealth('local_runtime_probe', verifiedRecord.startup),
      presence: await localEnvironmentPresenceFromRecord(localEnvironment, verifiedRecord),
    };
  }

  const hydratedPreferences = await hydrateWelcomeLocalEnvironmentRuntimeState(preferences, openSessions, {
    executablePath: bundledRuntimeExecutablePath(),
    stateRoot: localEnvironmentStateRoot(),
  });
  const runtime = hydratedPreferences.local_environment.local_hosting.current_runtime;
  if (!runtime) {
    const inventory = await inspectLocalManagedRuntimeProcesses({
      executablePath: bundledRuntimeExecutablePath(),
      runtimeRoot: localEnvironmentRuntimeRoot(localEnvironment),
      stateRoot: localEnvironmentStateRoot(),
      env: process.env,
    });
    let maintenance: DesktopRuntimeMaintenanceRequirement | undefined;
    if (inventory.summary.blocked > 0) {
      localRuntimeMaintenanceByEnvironmentID.delete(localEnvironment.id);
      return {
        health: offlineRuntimeHealth(
          'local_runtime_probe',
          'unverified',
          new RuntimeProcessIdentityBlockedError(inventory).message,
        ),
      };
    }
    if (inventory.summary.automatic > 0) {
      maintenance = buildDesktopRuntimeMaintenanceRequirement({
        kind: 'runtime_restart_required',
        required_for: 'open',
        recovery_action: 'restart_runtime',
        can_desktop_start: false,
        can_desktop_restart: true,
        has_active_work: true,
        active_work_label: 'The existing Runtime may contain active work',
        target_runtime_version: resolveSSHRuntimeReleaseTag(),
        message: 'Desktop found a verified local Runtime process without an attachable Runtime Service. Restart it before opening this Environment.',
      });
    }
    if (maintenance) {
      localRuntimeMaintenanceByEnvironmentID.set(localEnvironment.id, maintenance);
      return localEnvironmentMaintenanceProbeResult(localEnvironment, maintenance);
    }
    localRuntimeMaintenanceByEnvironmentID.delete(localEnvironment.id);
    return {
      health: offlineRuntimeHealth('local_runtime_probe', 'not_started', 'Start the local runtime before opening this environment.'),
    };
  }
  localRuntimeMaintenanceByEnvironmentID.delete(localEnvironment.id);
  return {
    health: desktopWelcomeOnlineRuntimeHealth('local_runtime_probe', runtime),
  };
}

async function probeSavedExternalRuntimeHealth(
  environment: DesktopSavedEnvironment,
): Promise<DesktopWelcomeRuntimeHealthProbeResult> {
  try {
    const result = await probeExternalLocalUIStartup(environment.local_ui_url, {
      timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
    });
    if (!result.ok) {
      return {
        health: offlineRuntimeHealth('external_local_ui_probe', 'unverified', 'Could not verify runtime health'),
      };
    }
    const startup = result.value;
    return {
      health: desktopWelcomeOnlineRuntimeHealth('external_local_ui_probe', startup),
    };
  } catch {
    return {
      health: offlineRuntimeHealth('external_local_ui_probe', 'unverified', 'Could not verify runtime health'),
    };
  }
}

function runtimeTargetProbeSource(target: DesktopSavedRuntimeTarget): DesktopRuntimeHealth['source'] {
  return target.host_access.kind === 'ssh_host'
    ? 'ssh_runtime_probe'
    : target.host_access.kind === 'wsl_host'
      ? 'wsl_runtime_probe'
      : 'local_runtime_probe';
}

function runtimeTargetOfflineReasonCode(
  state: SavedRuntimeTargetState,
): NonNullable<DesktopRuntimeHealth['offline_reason_code']> {
  if (state.runtime_control_status.state !== 'missing') {
    return 'unverified';
  }
  switch (state.runtime_control_status.reason_code) {
    case 'not_started':
    case 'auth_required':
    case 'unverified':
    case 'reinstall_required':
    case 'container_not_running':
      return state.runtime_control_status.reason_code;
    default:
      return 'unverified';
  }
}

function runtimeTargetHealthFromState(
  target: DesktopSavedRuntimeTarget,
  state: SavedRuntimeTargetState,
): DesktopRuntimeHealth {
  const source = runtimeTargetProbeSource(target);
  if (state.transport_observation) {
    return offlineRuntimeHealth(
      source,
      state.transport_observation === 'recovering' ? 'runtime_disconnected' : 'probe_failed',
      'Could not verify runtime status',
    );
  }
  if (state.running || state.maintenance) {
    return desktopWelcomeOnlineRuntimeHealth(source, {
      local_ui_url: state.local_ui_url,
      local_ui_urls: state.startup?.local_ui_urls,
      local_ui_address_issues: state.startup?.local_ui_address_issues,
      verified_runtime_identity: state.startup?.verified_runtime_identity,
      runtime_platform: state.startup?.runtime_platform,
      runtime_linux_distribution: state.startup?.runtime_linux_distribution,
      runtime_service: state.runtime_service,
      pid: state.startup?.pid,
      started_at_unix_ms: state.startup?.started_at_unix_ms,
    }, state.maintenance);
  }
  return offlineRuntimeHealth(
    source,
    runtimeTargetOfflineReasonCode(state),
    state.runtime_control_status.state === 'missing'
      ? state.runtime_control_status.message
      : 'Could not verify runtime status',
  );
}

function runtimeTargetPresenceFromState(
  target: DesktopSavedRuntimeTarget,
  state: SavedRuntimeTargetState,
): DesktopRuntimePresence {
  const targetKind = runtimeTargetKindForHostAccess(target.host_access);
  const targetID = runtimeConnectionTargetIDForSavedTarget(target.host_access, target.id);
  const placement = state.placement ?? target.placement;
  return managedRuntimePresence({
    targetID,
    placementTargetID: target.id,
    kind: targetKind,
    environmentID: target.id,
    label: target.label,
    runtimeKey: target.id,
    hostAccess: target.host_access,
    placement,
    running: state.running,
    localUIURL: state.local_ui_url,
    localUIURLs: state.startup?.local_ui_urls,
    localUIAddressIssues: state.startup?.local_ui_address_issues,
    startedAtUnixMS: state.startup?.started_at_unix_ms,
    runtimePlatform: state.startup?.runtime_platform,
    runtimeLinuxDistribution: state.startup?.runtime_linux_distribution,
    openConnectionRequired: state.open_connection_required === true,
    runtimeService: state.runtime_service,
    runtimeControlStatus: state.runtime_control_status,
    maintenance: state.maintenance,
  });
}

async function probeSavedRuntimeTargetHealth(
  target: DesktopSavedRuntimeTarget,
): Promise<DesktopWelcomeRuntimeHealthProbeResult> {
  const state = await inspectSavedRuntimeTargetState(target);
  if (!state.running) {
    return {
      health: { ...runtimeTargetHealthFromState(target, state), observed_runtime_control_status: state.runtime_control_status },
    };
  }
  return {
    health: runtimeTargetHealthFromState(target, state),
    presence: runtimeTargetPresenceFromState(target, state),
  };
}

function welcomeRuntimeProbeCoordinatorKey(
  hostAccess: DesktopRuntimeHostAccess,
  placement: DesktopRuntimePlacement,
  credentialScope: string,
): string {
  return runtimeLifecycleFingerprint({
    physical_target: runtimeLifecycleTargetKey(hostAccess, placement),
    runtime_release_tag: resolveSSHRuntimeReleaseTag(),
    credential_scope: hostAccess.kind === 'ssh_host' && hostAccess.ssh.auth_mode === 'password'
      ? credentialScope
      : 'key-agent-or-local',
  });
}

function projectWelcomeRuntimeProbeResult(
  result: DesktopWelcomeRuntimeHealthProbeResult,
  identity: Readonly<{
    target_id: DesktopRuntimeTargetID;
    placement_target_id: DesktopRuntimeTargetID;
    environment_id: string;
    label: string;
    runtime_key?: string;
    host_access?: DesktopRuntimeHostAccess;
    placement?: DesktopRuntimePlacement;
  }>,
): DesktopWelcomeRuntimeHealthProbeResult {
  if (!result.presence) {
    return result;
  }
  return {
    ...result,
    presence: {
      ...result.presence,
      target_id: identity.target_id,
      placement_target_id: identity.placement_target_id,
      environment_id: identity.environment_id,
      label: identity.label,
      ...(identity.runtime_key ? { runtime_key: identity.runtime_key } : {}),
      ...(identity.host_access ? { host_access: identity.host_access } : {}),
      ...(identity.placement ? { placement: identity.placement } : {}),
    },
  };
}

async function observeDirectAccessIdentity(preferences: DesktopPreferences, environmentID: string,
  probe: () => Promise<DesktopWelcomeRuntimeHealthProbeResult>): Promise<DesktopWelcomeRuntimeHealthProbeResult> {
  const entryFor = (current: DesktopPreferences) => buildDesktopWelcomeSnapshot({ preferences: current,
    platformCapabilities: desktopPlatformCapabilities }).environments.find(entry => entry.id === environmentID);
  const expected = entryFor(preferences);
  const result = await probe();
  const identity = result.health?.verified_runtime_identity;
  if (identity && expected) await mutateDesktopPreferences(current => {
    const entry = entryFor(current);
    return entry && environmentAccessBinding(entry) === environmentAccessBinding(expected)
      ? rememberEnvironmentIdentity(current, entry, identity) : current;
  });
  return result;
}

function buildWelcomeRuntimeHealthTargets(
  preferences: DesktopPreferences,
  openSessions: readonly DesktopSessionSummary[],
): readonly DesktopWelcomeRuntimeHealthTarget[] {
  const localTargets: readonly DesktopWelcomeRuntimeHealthTarget[] = desktopPlatformCapabilities.native_local_environment
    ? [{
        key: `local:${preferences.local_environment.id}`,
        observation_key: runtimeLifecycleFingerprint({ host_access: { kind: 'local_host' },
          runtime_root: preferences.local_environment.local_hosting.state_dir }),
        environment_id: preferences.local_environment.id,
        slot: 'local_environment' as const,
        presence_target_id: desktopRuntimeConnectionTargetID('local_environment', preferences.local_environment.id),
        auto_refresh_enabled: true,
        checking_health: checkingRuntimeHealth('local_runtime_probe', 'not_started', 'Checking Local Runtime status.'),
        probe: () => observeDirectAccessIdentity(preferences, preferences.local_environment.id, () => probeLocalEnvironmentRuntimeHealth(preferences, openSessions)),
      }]
    : [];
  return [
    ...localTargets,
    ...preferences.saved_environments.map((environment) => ({
      key: `external:${environment.id}`,
      environment_id: environment.id,
      slot: 'external_local_ui' as const,
      auto_refresh_enabled: environment.auto_runtime_probe_enabled,
      checking_health: checkingRuntimeHealth('external_local_ui_probe', 'unverified', 'Checking saved Environment status.'),
      probe: () => observeDirectAccessIdentity(preferences, environment.id, () => probeSavedExternalRuntimeHealth(environment)),
    })),
    ...preferences.saved_runtime_targets
      .filter((target) => desktopPlatformCapabilities.native_host_runtime || target.host_access.kind !== 'local_host')
      .map((target) => {
        const hostAccess = target.host_access;
        const targetKind = runtimeTargetKindForHostAccess(hostAccess);
        const presenceTargetID = desktopRuntimeConnectionTargetID(targetKind, target.id);
        return {
          key: `runtime-target:${target.id}`,
          observation_key: runtimeLifecycleFingerprint({ host_access: hostAccess, placement: target.placement,
            credential_fingerprint: hostAccess.kind === 'ssh_host' && hostAccess.ssh.auth_mode === 'password'
              ? crypto.createHash('sha256').update(target.ssh_password ?? '').digest('hex') : undefined }),
          probe_coordinator_key: welcomeRuntimeProbeCoordinatorKey(hostAccess, target.placement, target.id),
          environment_id: target.id,
          slot: 'runtime_target' as const,
          presence_target_id: presenceTargetID,
          auto_refresh_enabled: hostAccess.kind === 'wsl_host'
            ? desktopWSLDiscoverySnapshot?.distributions.some((distribution) => (
                distribution.distribution_name === hostAccess.distribution_name
                && distribution.state === 'running'
              )) === true
            : desktopRuntimeTargetAutoStatusDetectionEnabled(
                hostAccess,
                target.placement,
                target.auto_runtime_probe_enabled,
              ),
          checking_health: checkingRuntimeHealth(
            runtimeTargetProbeSource(target),
            'not_started',
            'Checking Runtime status.',
          ),
          probe: () => observeDirectAccessIdentity(preferences, target.id, () => probeSavedRuntimeTargetHealth(target)),
          project_shared_result: (result: DesktopWelcomeRuntimeHealthProbeResult) => projectWelcomeRuntimeProbeResult(result, {
            target_id: presenceTargetID,
            placement_target_id: target.id,
            environment_id: target.id,
            label: target.label,
            runtime_key: target.id,
            host_access: hostAccess,
            placement: target.placement,
          }),
        };
      }),
  ];
}

async function refreshWelcomeRuntimeHealth(options: Readonly<{
  force?: boolean;
  mode?: 'auto' | 'manual';
  targetEnvironmentIDs?: readonly string[];
}> = {}): Promise<void> {
  const preferences = await loadDesktopPreferencesCached();
  const openSessions = openSessionSummaries();
  const mode = options.mode ?? 'auto';
  const targetEnvironmentIDs = new Set((options.targetEnvironmentIDs ?? [])
    .map((value) => compact(value))
    .filter((value) => value !== ''));
  const targets = buildWelcomeRuntimeHealthTargets(preferences, openSessions)
    .filter((target) => targetEnvironmentIDs.size === 0 || targetEnvironmentIDs.has(target.environment_id));
  await welcomeRuntimeHealthStore.refresh(targets, {
    mode,
    force: options.force === true,
    pruneMissing: mode === 'manual' && targetEnvironmentIDs.size === 0,
  });

  // A successful direct probe is newer than an old recovery marker. The
  // marker remains useful while the target is unhealthy, but it must not keep
  // a healthy Runtime in a reinstall-only state.
  const refreshedHealth = welcomeRuntimeHealthStore.snapshot();
  const descriptors = directReinstallTargetDescriptors(preferences);
  await Promise.all(descriptors.map(async (descriptor) => {
    const health = refreshedHealth.localRuntimeHealth[descriptor.environment_id]
      ?? refreshedHealth.savedRuntimeTargetHealth[descriptor.environment_id]
      ?? refreshedHealth.savedExternalRuntimeHealth[descriptor.environment_id];
    if (health?.status !== 'online') {
      return;
    }
    const liveReinstall = launcherOperations.operations().some((operation) => (
      operation.action === 'reinstall_target'
      && (
        operation.status === 'running'
        || operation.status === 'canceling'
        || operation.status === 'cleanup_running'
      )
      && (
        operation.environment_id === descriptor.environment_id
        || operation.reinstall_preview?.affected_environment_ids.includes(descriptor.environment_id) === true
      )
    ));
    if (liveReinstall) {
      return;
    }
    await clearReinstallTargetRequired(descriptor);
    await reinstallTargetCoordinator().retireJournalsForEnvironments(descriptor.affected_environment_ids);
  }));
}

function scheduleWelcomeRuntimeHealthRefresh(options: Readonly<{
  force?: boolean;
  mode?: 'auto' | 'manual';
  targetEnvironmentIDs?: readonly string[];
}> = {}): void {
  void refreshWelcomeRuntimeHealth(options).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[redeven:welcome-runtime] Runtime health refresh failed: ${message}`);
  });
}

async function refreshWelcomeRuntimeHealthForEnvironment(
  environmentID: string,
  options: Readonly<{ force?: boolean }> = {},
): Promise<void> {
  const cleanEnvironmentID = compact(environmentID);
  await refreshWelcomeRuntimeHealth({
    force: options.force !== false,
    mode: 'manual',
    targetEnvironmentIDs: cleanEnvironmentID ? [cleanEnvironmentID] : [],
  });
}

function launcherActionEnvironmentID(request: DesktopLauncherActionRequest): string {
  return 'environment_id' in request ? compact(request.environment_id) : '';
}

function launcherActionRefreshScope(request: DesktopLauncherActionRequest): Readonly<{
  force: boolean;
  mode: 'auto' | 'manual';
  targetEnvironmentIDs?: readonly string[];
}> | null {
  const targetEnvironmentID = launcherActionEnvironmentID(request);
  const targetScope = targetEnvironmentID ? [targetEnvironmentID] : undefined;
  const actionKind: DesktopLauncherActionKind = request.kind;
  switch (actionKind) {
    case 'open_local_environment':
    case 'open_remote_environment':
    case 'open_gateway_environment':
    case 'open_ssh_environment':
    case 'start_environment_runtime':
    case 'restart_environment_runtime':
    case 'update_environment_runtime':
    case 'connect_cloud_runtime':
    case 'disconnect_cloud_runtime':
    case 'stop_environment_runtime':
      return { force: true, mode: 'manual', targetEnvironmentIDs: targetScope };
    case 'upsert_environment_registration':
    case 'delete_environment_registration':
    case 'upsert_gateway':
    case 'set_gateway_enabled':
    case 'refresh_gateway':
    case 'sync_gateway':
    case 'pair_gateway':
    case 'refresh_gateway_catalog':
    case 'refresh_gateway_status':
    case 'delete_gateway':
      return { force: true, mode: 'auto', targetEnvironmentIDs: targetScope };
    default:
      return null;
  }
}

function scheduleWelcomeRuntimeHealthRefreshAfterLauncherAction(
  request: DesktopLauncherActionRequest,
  result: DesktopLauncherActionResult,
): void {
  if (!result.ok) {
    return;
  }
  const scope = launcherActionRefreshScope(request);
  if (!scope) {
    return;
  }
  scheduleWelcomeRuntimeHealthRefresh(scope);
}

function launcherActionGatewayID(request: DesktopLauncherActionRequest): string {
  if (request.kind === 'delete_environment_registration') {
    return request.registration_ref.kind === 'gateway_environment'
      ? compact(request.registration_ref.connection_id)
      : '';
  }
  return 'connection_id' in request ? compact(request.connection_id) : '';
}

function scheduleGatewaySyncAfterLauncherAction(
  request: DesktopLauncherActionRequest,
  result: DesktopLauncherActionResult,
): void {
  const actionKind: DesktopLauncherActionKind = request.kind;
  if (
    !result.ok
    && actionKind !== 'pair_gateway'
    && actionKind !== 'sync_gateway'
    && actionKind !== 'refresh_gateway_catalog'
    && actionKind !== 'refresh_gateway_status'
    && actionKind !== 'upsert_environment_registration'
    && actionKind !== 'delete_environment_registration'
  ) {
    return;
  }
  const gatewayID = launcherActionGatewayID(request);
  switch (actionKind) {
    case 'upsert_gateway':
      void syncVisibleGatewaysIfNeeded({ force: true });
      return;
    case 'set_gateway_enabled':
      if (gatewayID) {
        const requestEnabled = request.kind === 'set_gateway_enabled' ? request.enabled : true;
        if (!requestEnabled) {
          gatewaySyncStateByID.delete(gatewayID);
          gatewayDiagnosisByID.delete(gatewayID);
          supersedeGatewaySyncTask(gatewayID);
          broadcastDesktopWelcomeSnapshots();
          return;
        }
        broadcastDesktopWelcomeSnapshots();
      }
      return;
    case 'upsert_environment_registration':
    case 'delete_environment_registration':
      if (gatewayID) {
        void gatewayStore().get(gatewayID).then((record) => (
          record ? syncGatewayIfNeeded(record, { force: true }) : undefined
        )).catch(() => undefined);
      }
      return;
    case 'delete_gateway':
      if (gatewayID) {
        gatewaySyncStateByID.delete(gatewayID);
        gatewayDiagnosisByID.delete(gatewayID);
        supersedeGatewaySyncTask(gatewayID);
      }
      broadcastDesktopWelcomeSnapshots();
      return;
    default:
      return;
  }
}


const certificateOperations = new Map<string, Promise<DesktopCertificateReport>>();

async function manageEnvironmentCertificate(request: DesktopCertificateRequest, parent?: BrowserWindow, bind?: string, sshPassword?: string): Promise<DesktopCertificateReport> {
  const preferences = await loadDesktopPreferencesCached();
  const managed = preferences.saved_runtime_targets.some((target) => target.id === request.environment_id);
  if (!managed && (request.environment_id !== preferences.local_environment.id || !desktopPlatformCapabilities.native_host_runtime)) {
    throw new Error('Certificate management requires this Environment management connection.');
  }
  if (managed && (request.operation === 'install' || request.operation === 'setup')) {
    throw new Error('Server certificate trust must be configured on each client.');
  }
  const pending = certificateOperations.get(request.environment_id);
  if (pending) {
    if (request.operation !== 'status') return pending;
    await pending;
  }
  const operation = performDesktopCertificateOperation(async (command) => {
    let input: CertificateImport | undefined;
    if (command === 'import') {
      if (!parent || parent.isDestroyed()) throw new Error('Certificate import requires an open settings window.');
      const i18n = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale);
      input = await selectDesktopCertificateImport(async (kind) => {
        if (parent.isDestroyed()) return undefined;
        const result = await dialog.showOpenDialog(parent, {
          title: i18n.t(kind === 'certificate' ? 'settings.certificateSelectFile' : 'settings.certificateSelectKey'),
          properties: ['openFile'], filters: [{ name: 'PEM', extensions: kind === 'certificate' ? ['pem', 'crt', 'cer'] : ['pem', 'key'] }],
        });
        return result.canceled ? undefined : result.filePaths[0];
      });
      if (!input || parent.isDestroyed()) return { status: 'canceled', code: 'local_ui_certificate_selection_canceled' };
    }
    const run = async (verifyBind?: string) => managed
      ? parseCertificateCommandReport(await runManagedRuntimeAuthority(request.environment_id, certificateCommandArguments(command, verifyBind), input, sshPassword), command)
      : runDesktopCertificateCommand(bundledRuntimeExecutablePath(), localEnvironmentStateRoot(), command, input, verifyBind);
    if (command === 'export') {
      if (!parent || parent.isDestroyed()) throw new Error('Certificate export requires an open settings window.');
      const i18n = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale);
      return selectDesktopCertificateExport(async () => {
        const result = await dialog.showSaveDialog(parent, {
          title: i18n.t('accessFlow.exportCertificate'), defaultPath: 'redeven-public-certificate.pem',
          filters: [{ name: 'PEM', extensions: ['pem'] }],
        });
        return result.canceled || parent.isDestroyed() ? undefined : result.filePath;
      }, run);
    }
    const report = await run();
    // Older epoch 18 runtimes support only generated CAs and have no --bind flag.
    // Explicit server imports and bind verification ship as one advertised capability.
    return command === 'status' && bind && report.can_manage ? run(bind) : report;
  }, request.operation, !managed && (process.platform === 'darwin' || process.platform === 'win32'));
  if (request.operation === 'status') return operation;
  certificateOperations.set(request.environment_id, operation);
  try {
    const result = await operation;
    broadcastDesktopWelcomeSnapshots();
    return result;
  }
  finally { if (certificateOperations.get(request.environment_id) === operation) certificateOperations.delete(request.environment_id); }
}

async function nativeAccessSettingsStartup(): Promise<StartupReport | null> {
  return loadManagedRuntimeStartupFromStatus({
    executablePath: bundledRuntimeExecutablePath(), stateRoot: localEnvironmentStateRoot(),
    env: process.env, timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
  });
}

async function runNativeRuntimeAuthority(command: readonly string[], input?: unknown): Promise<RuntimeAccessSettings> {
  const executor = createLocalRuntimeHostExecutor();
  try {
    const result = await executor.run([bundledRuntimeExecutablePath(), 'local-authority', ...command, '--state-root', localEnvironmentStateRoot()], {
      stdinData: input === undefined ? undefined : Buffer.from(JSON.stringify(input)), timeout_ms: 30_000,
    });
    return parseRuntimeAccessSettings(JSON.parse(result.stdout));
  } finally { await executor.release(); }
}

async function readEnvironmentAccess(owner: EnvironmentAccessOwner, record: RuntimePlacementBridgeRecord | null): Promise<{ access: RuntimeAccessSettings; startup: StartupReport | null }> {
  if (owner.kind === 'local') {
    const startup = await nativeAccessSettingsStartup();
    const control = startup?.runtime_control && (startup.runtime_service?.compatibility_epoch ?? 0) >= RUNTIME_SERVICE_COMPATIBILITY_EPOCH
      ? startup.runtime_control : null;
    return { access: await (control ? getRuntimeAccessSettings(control) : runNativeRuntimeAuthority(['access', 'get'])), startup };
  }
  return { access: record ? await getRuntimeAccessSettings(record.startup.runtime_control!)
    : parseRuntimeAccessSettings(await runManagedRuntimeAuthority(owner.environment_id, ['access', 'get'])), startup: record?.startup ?? null };
}

async function environmentAccessSnapshot(owner: EnvironmentAccessOwner, { access, startup }: { access: RuntimeAccessSettings; startup: StartupReport | null }) {
  const snapshot = await buildCurrentDesktopWelcomeSnapshot('launcher');
  const environment = snapshot.environments.find((entry) => entry.id === owner.environment_id);
  if (!environment) throw new Error('This Environment registration no longer exists.');
  return buildEnvironmentAccessSnapshot(owner, environment, access, startup);
}

const environmentSettingsConnections = new EnvironmentManagementConnections(acquireEnvironmentManagementConnection);
const gatewayManagementConnections = new EnvironmentManagementConnections(acquireEnvironmentManagementConnection, 'gateway');
const managementWindows = new Set<number>();
function watchEnvironmentManagementWindow(sender: WebContents): void {
  if (managementWindows.has(sender.id)) return;
  managementWindows.add(sender.id);
  sender.on('did-navigate', () => { environmentSettingsConnections.destroy(sender.id); gatewayManagementConnections.destroy(sender.id); });
  sender.once('destroyed', () => { environmentSettingsConnections.destroy(sender.id); gatewayManagementConnections.destroy(sender.id); managementWindows.delete(sender.id); });
}

async function acquireEnvironmentManagementConnection(environmentID: string, owner: string, signal?: AbortSignal, sshPassword?: string): Promise<RuntimePlacementBridgeLease | null> {
  const preferences = await loadDesktopPreferencesCached();
  const target = preferences.saved_runtime_targets.find(candidate => candidate.id === environmentID);
  if (!target) {
    if (environmentID === preferences.local_environment.id) return null;
    throw new Error('The selected Environment management connection is unavailable.');
  }
  const existing = runtimePlacementBridgeRegistry.get(target.id);
  if (existing) return runtimePlacementBridgeRegistry.acquire(target.id, owner, async () => { throw new Error('Runtime connection ended. Retry this operation.'); }, signal);
  const lifecycleKey = runtimeLifecycleTargetKey(target.host_access, target.placement);
  const lifecycle = lifecycleKey ? runtimeLifecycleCoordinator.active(lifecycleKey) : null;
  if (lifecycle && lifecycle.intent !== 'refresh' && lifecycle.intent !== 'open') {
    throw new RuntimeControlError('SETTINGS_RUNTIME_PREPARING', 'Runtime is preparing. Retry when it is ready.');
  }
  const inspection = await inspectRuntimePlacementTargetState({ targetID: target.id, environmentID, label: target.label,
    hostAccess: target.host_access, placement: target.placement, sshPassword: sshPassword ?? target.ssh_password, signal });
  const ready = runtimePlacementReadyByTargetID.get(target.id);
  if (!ready && owner.startsWith('gateway:') && inspection.runtime_control_status.state === 'missing'
    && ['not_started', 'container_not_running'].includes(inspection.runtime_control_status.reason_code)) {
    throw new RuntimeControlError('runtime_not_started', inspection.runtime_control_status.message);
  }
  requireEnvironmentManagementAvailable(inspection);
  return ready ? acquireRuntimePlacementBridgeForReadyRecord(ready, owner, signal, sshPassword) : null;
}

async function runManagedRuntimeAuthority(environmentID: string, command: readonly string[], input?: unknown, sshPassword?: string): Promise<unknown> {
  const preferences = await loadDesktopPreferencesCached();
  const target = preferences.saved_runtime_targets.find((candidate) => candidate.id === environmentID);
  if (!target) throw new Error('Access settings require the selected Environment management connection.');
  const executor = runtimeHostExecutor(target.host_access, target.id, sshPassword ?? (target.ssh_password || undefined));
  const argv = buildManagedRuntimeAuthorityCommand(target.placement.runtime_root, target.placement.runtime_state_root ?? '', command);
  try {
    const result = await executor.run(target.placement.kind === 'container_process'
      ? containerRuntimeExecCommand({ engine: target.placement.container_engine, container_id: target.placement.container_id, argv }) : argv,
    { stdinData: input === undefined ? undefined : Buffer.from(JSON.stringify(input)), timeout_ms: 30_000 });
    return JSON.parse(result.stdout);
  } catch (error) {
    if (command[0] === 'device-ca' && isDesktopOperationFailureError(error)) {
      const stderr = error.presentation.diagnostics?.find((item) => item.channel === 'stderr')?.text;
      if (stderr) {
        try {
          const report: unknown = JSON.parse(stderr);
          parseDesktopCertificateReport(report);
          return report;
        } catch { /* Preserve transport failures when no structured maintenance report was returned. */ }
      }
    }
    throw error;
  } finally { await executor.release(); }
}

async function buildCurrentDesktopWelcomeSnapshot(
  kind: DesktopUtilityWindowKind,
  overrides: Partial<Pick<BuildDesktopWelcomeSnapshotArgs, 'entryReason' | 'issue'>> = {},
) {
  if (developmentCredentialRecovery) {
    return {
      platform_capabilities: desktopPlatformCapabilities, wsl_discovery: null,
      default_flower_runtime_target_id: null, surface: 'connect_environment' as const,
      entry_reason: 'app_launch' as const, close_action: 'quit' as const,
      open_windows: [], environments: [], gateway_sources: [], redeven_cloud_origins: [],
      control_planes: [], action_progress: [], operations: [], suggested_remote_url: '',
      issue: null, settings_environment_id: '', credential_recovery: developmentCredentialRecovery,
    };
  }
  const preferences = await loadDesktopPreferencesCached();
  const openSessions = openSessionSummaries();
  const reinstallDescriptors = directReinstallTargetDescriptors(preferences);
  const requiredFingerprints = await reinstallRecoveryRequiredTargetFingerprints(reinstallDescriptors);
  const welcomeHealthTargets = buildWelcomeRuntimeHealthTargets(preferences, openSessions);
  welcomeRuntimeHealthStore.prime(welcomeHealthTargets, { pruneMissing: true });
  const healthSnapshot = welcomeRuntimeHealthStore.snapshot();
  const localMaintenance = localRuntimeMaintenanceByEnvironmentID.get(preferences.local_environment.id);
  const localMaintenanceResult = localMaintenance
    ? localEnvironmentMaintenanceProbeResult(preferences.local_environment, localMaintenance)
    : null;
  const localRuntimeHealth: Readonly<Record<string, DesktopRuntimeHealth>> = {
    ...healthSnapshot.localRuntimeHealth,
    ...(localMaintenanceResult?.health
      ? { [preferences.local_environment.id]: localMaintenanceResult.health }
      : {}),
  };
  const managedRuntimePresenceByTargetID = {
    ...healthSnapshot.managedRuntimePresenceByTargetID,
    ...(localMaintenanceResult?.presence
      ? {
          [localMaintenanceResult.presence.target_id]: localMaintenanceResult.presence,
        }
      : {}),
  };
  const gatewaySources = await loadGatewaySourcesForWelcome();
  const state = currentUtilityWindowState(kind);
  const snapshot = buildDesktopWelcomeSnapshot({
    preferences,
    controlPlanes: currentControlPlaneSummaries(preferences),
    openSessions,
    localRuntimeHealth,
    savedExternalRuntimeHealth: healthSnapshot.savedExternalRuntimeHealth,
    savedRuntimeTargetHealth: healthSnapshot.savedRuntimeTargetHealth,
    managedRuntimePresenceByTargetID,
    gatewaySources,
    actionProgress: launcherOperations.progressItems(),
    operations: launcherOperations.operations(),
    surface: state.surface,
    entryReason: overrides.entryReason ?? state.entryReason,
    issue: overrides.issue ?? state.issue,
    selectedEnvironmentID: state.selectedEnvironmentID,
    navigationRevision: state.navigationRevision,
    flowerSettingsFocusRevision: state.flowerSettingsFocusRevision,
    platformCapabilities: desktopPlatformCapabilities,
    wslDiscovery: desktopWSLDiscoverySnapshot,
    redevenCloudOriginPolicy: desktopRedevenCloudOriginPolicy(),
  });
  return {
    ...snapshot,
    environments: retainDesktopRuntimePlatformFacts(snapshot.environments, desktopStateStore()).map((entry) => {
      const environment = entry;
      const descriptor = reinstallDescriptors.find((candidate) => candidate.environment_id === environment.id);
      if (!descriptor) {
        return environment;
      }
      const needsReinstall = requiredFingerprints.has(reinstallTargetDescriptorFingerprint(descriptor));
      if (!needsReinstall) {
        return environment;
      }
      return {
        ...environment,
        reinstall_required: true,
      };
    }),
  };
}

async function loadGatewaySourcesForWelcome(): Promise<readonly DesktopGatewaySource[]> {
  const records = await gatewayStore().list();
  const recordIDs = new Set(records.map((record) => record.connection_id));
  for (const gatewayID of gatewaySyncStateByID.keys()) {
    if (!recordIDs.has(gatewayID)) {
      gatewaySyncStateByID.delete(gatewayID);
      gatewayDiagnosisByID.delete(gatewayID);
      supersedeGatewaySyncTask(gatewayID);
    }
  }
  return Promise.all(records.map(async (record) => {
    const syncRecord = gatewaySyncStateByID.get(record.connection_id);
    const diagnosis = gatewayDiagnosisByID.get(record.connection_id);
    const source = syncRecord?.source
      ? mergeGatewaySourceRecord(syncRecord.source, record, syncRecord, undefined, diagnosis)
      : mergeGatewaySourceRecord(gatewayRecordToSource(record), record, syncRecord, undefined, diagnosis);
    return source;
  }));
}

function defaultGatewaySyncRecord(record: GatewayRecord): GatewaySyncRecord {
  return {
    connection_id: record.connection_id,
    sync_state: 'idle',
    background_sync_running: false,
    last_sync_attempt_at_ms: record.last_catalog_sync_at_ms ?? 0,
    last_synced_at_ms: 0,
    last_sync_error_code: '',
    last_sync_error_message: '',
  };
}

function mergeGatewaySourceRecord(
  source: DesktopGatewaySource,
  record: GatewayRecord,
  syncRecord?: GatewaySyncRecord,
  serviceState?: DesktopGatewayServiceState,
  diagnosis?: DesktopGatewayDiagnosis,
): DesktopGatewaySource {
  const base = gatewayRecordToSource(record);
  const sync = syncRecord ?? defaultGatewaySyncRecord(record);
  return {
    ...base,
    ...source,
    environments: source.environments.map(environment => ({ ...environment,
      last_access_result: gatewayAccessResults.get(JSON.stringify([record.connection_id, environment.attachment_id])),
    })),
    display_name: base.display_name,
    connection_kind: base.connection_kind,
    management_capability: base.management_capability,
    endpoint_label: base.endpoint_label,
    gateway_url: base.gateway_url,
    allow_loopback_http: base.allow_loopback_http,
    local_enabled: base.local_enabled,
    runtime_root: base.runtime_root,
    ssh_details: base.ssh_details,
    ssh_password_configured: base.ssh_password_configured,
    container_engine: base.container_engine,
    container_id: base.container_id,
    container_ref: base.container_ref,
    container_label: base.container_label,
    trust_state: source.trust_state ?? base.trust_state,
    client_key_id: base.client_key_id,
    capabilities: source.capabilities ?? base.capabilities,
    service_state: serviceState ?? source.service_state ?? base.service_state,
    created_at_ms: base.created_at_ms,
    updated_at_ms: base.updated_at_ms,
    sync_state: sync.sync_state,
    background_sync_running: sync.background_sync_running,
    last_sync_attempt_at_ms: sync.last_sync_attempt_at_ms,
    last_synced_at_ms: sync.last_synced_at_ms,
    last_sync_error_code: sync.last_sync_error_code,
    last_sync_error_message: sync.last_sync_error_message,
    diagnosis: diagnosis ?? gatewayDiagnosisByID.get(record.connection_id) ?? source.diagnosis,
  };
}

function setGatewaySyncRecord(record: GatewayRecord, nextRecord: GatewaySyncRecord): void {
  const previous = gatewaySyncStateByID.get(record.connection_id);
  if (
    previous
    && previous.sync_state === nextRecord.sync_state
    && previous.background_sync_running === nextRecord.background_sync_running
    && previous.last_sync_attempt_at_ms === nextRecord.last_sync_attempt_at_ms
    && previous.last_synced_at_ms === nextRecord.last_synced_at_ms
    && previous.last_sync_error_code === nextRecord.last_sync_error_code
    && previous.last_sync_error_message === nextRecord.last_sync_error_message
    && previous.source === nextRecord.source
  ) {
    return;
  }
  gatewaySyncStateByID.set(record.connection_id, nextRecord);
  broadcastDesktopWelcomeSnapshots();
}

function setGatewayDiagnosis(record: GatewayRecord, diagnosis: DesktopGatewayDiagnosis): void {
  const completedDiagnosis = completeGatewayDiagnosis(diagnosis);
  const previous = gatewayDiagnosisByID.get(record.connection_id);
  if (
    previous
    && previous.checked_at_unix_ms === completedDiagnosis.checked_at_unix_ms
    && previous.classification === completedDiagnosis.classification
    && previous.summary === completedDiagnosis.summary
    && previous.detail === completedDiagnosis.detail
  ) {
    return;
  }
  gatewayDiagnosisByID.set(record.connection_id, completedDiagnosis);
  broadcastDesktopWelcomeSnapshots();
}

function gatewaySyncErrorCode(error: unknown): string {
  if (error instanceof GatewayReinstallRequiredError) {
    return 'gateway_reinstall_required';
  }
  if (error instanceof GatewayTrustError || error instanceof GatewayClientError) {
    return error.code;
  }
  if (error instanceof GatewayServiceUnavailableError) {
    return error.code;
  }
  if (error instanceof GatewayServiceUpdateRequiredError) {
    return 'gateway_update_required';
  }
  if (error instanceof GatewayServiceStartRequiredError) {
    return 'gateway_start_required';
  }
  if (error instanceof GatewayNotManageableError) {
    return 'gateway_not_manageable';
  }
  return 'gateway_sync_failed';
}

function gatewaySyncStateForError(error: unknown): DesktopGatewaySyncState {
  if (error instanceof GatewayTrustError) {
    return 'pairing_failed';
  }
  if (error instanceof GatewayClientError) {
    if (gatewayClientErrorIsPairingRejected(error)) {
      return 'pairing_failed';
    }
    return 'catalog_failed';
  }
  if (error instanceof GatewayServiceUnavailableError || error instanceof GatewayServiceStartRequiredError || error instanceof GatewayServiceUpdateRequiredError) {
    return 'gateway_unreachable';
  }
  return 'catalog_failed';
}

function gatewayClientErrorIsPairingRejected(error: GatewayClientError): boolean {
  const code = compact(error.code).toUpperCase();
  const message = compact(error.message).toLowerCase();
  return code === 'UNAUTHORIZED'
    || code === 'GATEWAY_UNAUTHORIZED'
    || code.startsWith('GATEWAY_PAIRING_')
    || message.includes('pair this gateway before')
    || message.includes('pair this gateway');
}

function gatewayClientErrorIsTrustMismatch(error: GatewayClientError): boolean {
  switch (compact(error.code)) {
    case 'GATEWAY_ID_MISMATCH':
    case 'GATEWAY_FINGERPRINT_REQUIRED':
    case 'GATEWAY_PUBLIC_KEY_MISMATCH':
    case 'GATEWAY_TRUST_CHANGED':
      return true;
    default:
      return false;
  }
}

function gatewayTrustErrorNeedsReinstall(error: GatewayTrustError): boolean {
  switch (compact(error.code)) {
    case 'GATEWAY_TRUST_CHANGED':
    case 'GATEWAY_TRUST_ID_MISMATCH':
    case 'GATEWAY_PAIRING_ID_MISMATCH':
    case 'GATEWAY_PAIRING_COMPLETE_MISMATCH':
    case 'GATEWAY_FINGERPRINT_INVALID':
      return true;
    default:
      return false;
  }
}

function gatewaySyncRecordFromError(
  record: GatewayRecord,
  error: unknown,
  attemptAtMS: number,
  serviceState?: DesktopGatewayServiceState,
): GatewaySyncRecord {
  const code = gatewaySyncErrorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  const previous = gatewaySyncStateByID.get(record.connection_id) ?? defaultGatewaySyncRecord(record);
  const errorState = gatewaySyncStateForError(error);
  const sourceWithError = gatewayRecordToSourceWithError(record, message, code);
  const errorSourceBase = error instanceof GatewayReinstallRequiredError
    ? { ...sourceWithError, status: 'error' as const, status_message: message }
    : sourceWithError;
  const invalidateCatalog = gatewayErrorInvalidatesCatalog(error, serviceState);
  const errorSource = errorState === 'pairing_failed'
    ? {
        ...errorSourceBase,
        status: code === 'GATEWAY_TRUST_CHANGED' ? 'trust_changed' as const : 'error' as const,
        trust_state: code === 'GATEWAY_TRUST_CHANGED' ? 'trust_changed' as const : errorSourceBase.trust_state,
        status_message: message || 'Desktop could not pair this Gateway automatically.',
      }
    : errorSourceBase;
  const source = mergeGatewaySourceRecord(
    {
      ...(previous.source ?? errorSource),
      ...errorSource,
      environments: invalidateCatalog ? [] : previous.source?.environments ?? errorSource.environments,
      capabilities: invalidateCatalog ? [] : previous.source?.capabilities ?? errorSource.capabilities,
    },
    record,
    previous,
    serviceState ?? previous.source?.service_state,
  );
  return {
    connection_id: record.connection_id,
    sync_state: errorState,
    background_sync_running: false,
    last_sync_attempt_at_ms: attemptAtMS,
    last_synced_at_ms: previous.last_synced_at_ms,
    last_sync_error_code: code,
    last_sync_error_message: message,
    source,
  };
}

function gatewayServiceStateInvalidatesCatalog(serviceState: DesktopGatewayServiceState | undefined): boolean {
  return serviceState?.status === 'service_needs_update' || serviceState?.status === 'needs_reinstall';
}

function gatewayErrorInvalidatesCatalog(error: unknown, serviceState?: DesktopGatewayServiceState): boolean {
  if (gatewayServiceStateInvalidatesCatalog(serviceState)) {
    return true;
  }
  if (error instanceof GatewayClientError) {
    return error.code === 'GATEWAY_PROTOCOL_VERSION_UNSUPPORTED'
      || error.code === 'GATEWAY_INVALID_RESPONSE'
      || error.code === 'GATEWAY_TRUST_CHANGED';
  }
  if (error instanceof GatewayTrustError) {
    return true;
  }
  return false;
}

function gatewayCatalogFresh(record: GatewayRecord, syncRecord?: GatewaySyncRecord): boolean {
  if (!syncRecord?.source) {
    return false;
  }
  const lastSyncedAtMS = syncRecord?.last_synced_at_ms ?? record.last_catalog_sync_at_ms ?? 0;
  return lastSyncedAtMS > 0 && Date.now() - lastSyncedAtMS < GATEWAY_CATALOG_STALE_AFTER_MS;
}

function gatewayNeedsAutoSync(record: GatewayRecord, syncRecord?: GatewaySyncRecord): boolean {
  if (!record.local_enabled || syncRecord?.background_sync_running === true) {
    return false;
  }
  const serviceStatus = syncRecord?.source?.service_state?.status;
  if (serviceStatus === 'not_started' || serviceStatus === 'service_needs_update' || serviceStatus === 'needs_reinstall') {
    return false;
  }
  return !gatewayCatalogFresh(record, syncRecord);
}

function gatewaySyncingServiceState(
  record: GatewayRecord,
  _mode: GatewaySyncOperationMode,
  previous?: DesktopGatewayServiceState,
): DesktopGatewayServiceState | undefined {
  if (record.connection.kind === 'url') {
    return {
      status: 'not_applicable',
      can_start: false,
      can_stop: false,
      can_restart: false,
      can_update: false,
      can_pair_after_start: false,
      message: 'Desktop is syncing this external Gateway catalog.',
      checked_at_unix_ms: Date.now(),
    };
  }
  if (previous) {
    return previous;
  }
  return {
    status: 'unknown',
    can_start: false,
    can_stop: false,
    can_restart: false,
    can_update: false,
    can_pair_after_start: true,
    message: 'Desktop is syncing this Gateway catalog.',
    checked_at_unix_ms: Date.now(),
  };
}

async function inspectGatewayServiceForSync(
  record: GatewayRecord,
  options: Readonly<{
    signal?: AbortSignal;
    onProgress?: GatewayLifecycleProgressSink;
  }> = {},
): Promise<DesktopGatewayServiceState | undefined> {
  if (record.connection.kind === 'url') {
    return {
      status: 'not_applicable',
      can_start: false,
      can_stop: false,
      can_restart: false,
      can_update: false,
      can_pair_after_start: false,
      message: 'Gateway is an external URL endpoint. Desktop can sync its catalog but cannot manage its service.',
      checked_at_unix_ms: Date.now(),
    };
  }
  options.onProgress?.({
    phase: record.connection.kind === 'ssh_container' ? 'checking_container' : 'checking_host',
    title: record.connection.kind === 'ssh_container' ? 'Checking Gateway container' : 'Checking Gateway host',
    detail: record.connection.kind === 'ssh_container'
      ? 'Desktop is checking the container that hosts this Gateway service.'
      : 'Desktop is checking the SSH host that runs this Gateway service.',
  });
  return gatewayLifecycleManager().inspectService(record, options.signal);
}

async function gatewayClientForSync(
  record: GatewayRecord,
  options: Readonly<{
    startPolicy: GatewayStartPolicy | undefined;
    signal?: AbortSignal;
    onProgress?: GatewayLifecycleProgressSink;
  }>,
): Promise<GatewayClient> {
  if (record.connection.kind === 'url') {
    return new GatewayClient(gatewaySecretStore());
  }
  const session = await gatewayLifecycleManager().ensureGatewayReady(record, {
    startPolicy: options.startPolicy ?? 'require_ready',
    signal: options.signal,
    onProgress: options.onProgress,
  });
  return session.client;
}

function gatewaySyncStartPolicy(
  record: GatewayRecord,
  requested: GatewayStartPolicy | undefined,
): GatewayStartPolicy | undefined {
  if (record.connection.kind === 'url') {
    return undefined;
  }
  if (requested === 'start_if_needed') {
    return 'start_if_needed';
  }
  return 'require_ready';
}

async function pairGatewayWithClient(
  record: GatewayRecord,
  client: GatewayClient,
  secretStore: GatewaySecretStore,
  options: Readonly<{
    signal?: AbortSignal;
    onStage?: (stage: Extract<GatewayWorkflowStepID, 'fetching_pairing_challenge' | 'saving_trust_profile'>) => void;
    accessCode?: string;
    beforeStoreWrite?: () => Promise<GatewayRecord> | GatewayRecord;
  }> = {},
): Promise<GatewayRecord> {
  const access = record.connection.kind === 'url' ? decodeGatewayClientAccessPackage(options.accessCode ?? '') : undefined;
  const material = createGatewayPairingMaterial(record);
  options.onStage?.('fetching_pairing_challenge');
  const challengeRequest = record.connection.kind === 'url'
    ? pairingChallengeRequestWithCode(material, access!.access_code)
    : pairingChallengeRequest(material);
  const challenge = await client.pairingChallenge(record, { ...challengeRequest, client_name: hostname().slice(0, 160) }, {
    signal: options.signal, tlsRootPEM: access?.tls_root_pem,
  });
  if (access && (challenge.gateway_id !== access.gateway_id || challenge.gateway_public_key.trim() !== access.gateway_public_key.trim())) throw new GatewayClientError('GATEWAY_ID_MISMATCH', 'Gateway identity does not match the client access information.');
  assertGatewayPairingChallenge({
    record,
    material,
    challenge,
  });
  options.onStage?.('saving_trust_profile');
  const completionRequest = buildPairingCompleteRequest(material, challenge);
  let completion;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      completion = await client.completePairing(record, completionRequest, { signal: options.signal, tlsRootPEM: access?.tls_root_pem });
      break;
    } catch (error) {
      if (options.signal?.aborted || !(error instanceof GatewayClientError) || error.code !== 'GATEWAY_UNREACHABLE' || attempt === 2) throw error;
    }
  }
  if (!completion) throw new Error('Gateway enrollment did not complete.');
  assertGatewayPairingCompleteResponse(material, challenge, completion);
  const currentRecord = await options.beforeStoreWrite?.() ?? record;
  const trustProfile = await completeGatewayPairing({
    record: currentRecord,
    material,
    challenge,
    trust_accepted: true,
    secret_store: secretStore,
  });
  return gatewayStore().updateTrustProfile(currentRecord.connection_id, { ...trustProfile, ...(access ? { tls_root_pem: access.tls_root_pem } : {}) });
}

async function syncGatewayRecord(
  record: GatewayRecord,
  options: Readonly<{
    force?: boolean;
    allowPairing?: boolean;
    reauthorizeDevice?: boolean;
    mode?: GatewaySyncOperationMode;
    priority?: GatewaySyncOperationPriority;
    startPolicy?: GatewayStartPolicy;
    progress?: GatewaySyncProgressObserver;
  }> = {},
): Promise<DesktopGatewaySource> {
  const priority = options.priority ?? (options.progress ? 'foreground' : 'background');
  const existingTaskRecord = gatewaySyncTaskByID.get(record.connection_id);
  if (existingTaskRecord) {
    if (priority === 'background' || existingTaskRecord.priority === 'foreground') {
      return existingTaskRecord.task;
    }
    supersedeGatewaySyncTask(record.connection_id);
  }
  const controller = new AbortController();
  const taskToken = Symbol(`gateway-sync:${record.connection_id}`);
  const signal = abortSignalAny([controller.signal, options.progress?.signal]);
  const shouldCommitSyncUpdate = () => !supersededGatewaySyncTaskTokens.has(taskToken) && !controller.signal.aborted;
  const assertSyncActive = async (): Promise<GatewayRecord> => {
    if (!shouldCommitSyncUpdate() || signal?.aborted) {
      throw new GatewaySyncCanceledError();
    }
    const latestRecord = await gatewayStore().get(record.connection_id);
    if (!latestRecord) {
      throw new GatewaySyncCanceledError('Gateway sync was canceled because the Gateway was removed.');
    }
    if (!latestRecord.local_enabled) {
      throw new GatewaySyncCanceledError('Gateway sync was canceled because this Gateway is disabled on this Desktop.');
    }
    return latestRecord;
  };
  const commitGatewaySyncRecord = (targetRecord: GatewayRecord, nextRecord: GatewaySyncRecord): void => {
    if (shouldCommitSyncUpdate()) {
      setGatewaySyncRecord(targetRecord, nextRecord);
    }
  };
  const task = (async () => {
    const attemptAtMS = Date.now();
    const mode = options.mode ?? 'auto';
    const previous = gatewaySyncStateByID.get(record.connection_id) ?? defaultGatewaySyncRecord(record);
    if (!record.local_enabled) {
      return mergeGatewaySourceRecord(previous.source ?? gatewayRecordToSource(record), record, {
        ...previous,
        background_sync_running: false,
      });
    }
    if (!options.force && priority === 'background' && !gatewayNeedsAutoSync(record, previous)) {
      return mergeGatewaySourceRecord(previous.source ?? gatewayRecordToSource(record), record, previous);
    }
    commitGatewaySyncRecord(record, {
      ...previous,
      connection_id: record.connection_id,
      background_sync_running: priority === 'background',
      last_sync_attempt_at_ms: attemptAtMS,
      last_sync_error_code: '',
      last_sync_error_message: '',
      source: mergeGatewaySourceRecord(
        previous.source ?? gatewayRecordToSource(record),
        record,
        previous,
        gatewaySyncingServiceState(record, mode, previous.source?.service_state),
      ),
    });
    let serviceState: DesktopGatewayServiceState | undefined;
    try {
      const secretStore = gatewaySecretStore();
      let currentRecord = await assertSyncActive();
      const startPolicy = gatewaySyncStartPolicy(currentRecord, options.startPolicy);
      if (currentRecord.connection.kind !== 'url' && startPolicy !== 'start_if_needed') {
        serviceState = await inspectGatewayServiceForSync(currentRecord, {
          signal,
          onProgress: options.progress?.onGatewayServiceProgress,
        });
        currentRecord = await assertSyncActive();
      }
      const client = await gatewayClientForSync(currentRecord, {
        startPolicy,
        signal,
        onProgress: options.progress?.onGatewayServiceProgress,
      });
      currentRecord = await assertSyncActive();
      if (!currentRecord.trust_profile || (options.reauthorizeDevice === true && currentRecord.connection.kind !== 'url')) {
        if (options.allowPairing !== true) {
          const source = gatewayRecordToSource(currentRecord);
          const diagnosis: DesktopGatewayDiagnosis = {
            checked_at_unix_ms: Date.now(),
            classification: 'pairing_required',
            manageable: false,
            summary: 'Gateway pairing required',
            detail: 'Pair this Gateway explicitly before Desktop can read its environment catalog.',
            service_state: source.service_state,
            trust_state: 'unpaired',
            catalog_state: 'pairing_failed',
          };
          gatewayDiagnosisByID.set(currentRecord.connection_id, diagnosis);
          const syncRecord = gatewaySyncRecordFromError(
            currentRecord,
            new GatewayTrustError('GATEWAY_PAIRING_REQUIRED', diagnosis.detail),
            attemptAtMS,
            serviceState,
          );
          commitGatewaySyncRecord(currentRecord, {
            ...syncRecord,
            source,
            background_sync_running: false,
          });
          return source;
        }
        if (currentRecord.trust_profile) await client.verifyAddress(currentRecord);
        currentRecord = await pairGatewayWithClient(currentRecord, client, secretStore, {
          signal,
          onStage: options.progress?.onStage,
          beforeStoreWrite: assertSyncActive,
        });
        currentRecord = await assertSyncActive();
      }
      const refreshCatalog = async (targetRecord: GatewayRecord) => {
        options.progress?.onStage?.('refreshing_gateway_catalog');
        return gatewayLifecycleManager().refreshCatalog(targetRecord, {
          startPolicy: targetRecord.connection.kind === 'url' ? undefined : 'require_ready',
          signal,
        });
      };
      const catalog = await refreshCatalog(currentRecord);
      currentRecord = await assertSyncActive();
      const syncedAtMS = Date.now();
      const syncedRecord = await gatewayStore().markCatalogSynced(currentRecord.connection_id, syncedAtMS).catch(() => currentRecord);
      await assertSyncActive();
      const catalogEnvironments = [...catalog.attachments];
      for (const sessionRecord of sessionsByKey.values()) {
        const target = sessionRecord.target;
        if (target.kind !== 'gateway_environment' || target.connection_id !== currentRecord.connection_id) continue;
        const member = catalogEnvironments.find(member => member.attachment_id === target.gateway_env_id);
        // Missing observations and offline control connections are not revocations.
        if (member && (member.state === 'removed' || member.attachment_version !== sessionRecord.gateway_attachment_version)) {
          failGatewaySessionTransport(sessionRecord, new GatewayClientError('ATTACHMENT_REMOVED', 'Gateway membership changed.'));
        }
      }
      const source = mergeGatewaySourceRecord(gatewayRecordToSourceWithCatalog(syncedRecord, {
        status: 'online',
        capabilities: [
          ...(catalog.gateway.permissions.access ? ['member_access' as const] : []),
          ...(catalog.gateway.permissions.manage_attachments ? ['member_manage' as const] : []),
          ...(catalog.gateway.permissions.manage_network ? ['network_configure' as const] : []),
        ],
        permissions: catalog.gateway.permissions, policy: catalog.policy, catalog_revision: catalog.revision,
        listener_address: catalog.gateway.listener_address,
        listener_addresses: catalog.gateway.listener_addresses,
        listener_running: catalog.gateway.listener_running,
        active_listener_addresses: catalog.gateway.active_listener_addresses,
        listener_restart_required: catalog.gateway.listener_restart_required,
        allowed_hosts: catalog.gateway.allowed_hosts,
        network_version: catalog.gateway.network_version,
        forwarded_origins: catalog.gateway.forwarded_origins,
        endpoint_last_used_at: catalog.gateway.endpoint_last_used_at,
        endpoints: catalog.gateway.endpoints, hook_status: catalog.hook_status,
        environments: catalogEnvironments,
      }), syncedRecord, {
        connection_id: syncedRecord.connection_id,
        sync_state: 'ready',
        background_sync_running: false,
        last_sync_attempt_at_ms: attemptAtMS,
        last_synced_at_ms: syncedAtMS,
        last_sync_error_code: '',
        last_sync_error_message: '',
      }, serviceState);
      commitGatewaySyncRecord(syncedRecord, {
        connection_id: syncedRecord.connection_id,
        sync_state: 'ready',
        background_sync_running: false,
        last_sync_attempt_at_ms: attemptAtMS,
        last_synced_at_ms: syncedAtMS,
        last_sync_error_code: '',
        last_sync_error_message: '',
        source,
      });
      gatewayDiagnosisByID.delete(syncedRecord.connection_id);
      return source;
    } catch (error) {
      if (error instanceof GatewaySyncCanceledError || isAbortLikeError(error)) {
        const latestRecord = await gatewayStore().get(record.connection_id).catch(() => null) ?? record;
        commitGatewaySyncRecord(latestRecord, {
          ...(gatewaySyncStateByID.get(record.connection_id) ?? defaultGatewaySyncRecord(latestRecord)),
          connection_id: latestRecord.connection_id,
          background_sync_running: false,
        });
        throw error;
      }
      const latestRecord = await gatewayStore().get(record.connection_id).catch(() => null) ?? record;
      const diagnosis = completeGatewayDiagnosis(gatewayDiagnosisForError(latestRecord, error, serviceState));
      gatewayDiagnosisByID.set(latestRecord.connection_id, diagnosis);
      const syncRecord = gatewaySyncRecordFromError(latestRecord, error, attemptAtMS, serviceState);
      commitGatewaySyncRecord(latestRecord, syncRecord);
      throw error;
    }
  })().finally(() => {
    supersededGatewaySyncTaskTokens.delete(taskToken);
    if (gatewaySyncTaskByID.get(record.connection_id)?.task === task) {
      gatewaySyncTaskByID.delete(record.connection_id);
    }
  });
  gatewaySyncTaskByID.set(record.connection_id, {
    priority,
    token: taskToken,
    controller,
    task,
  });
  return task;
}

async function syncGatewayIfNeeded(record: GatewayRecord, options: Readonly<{ force?: boolean }> = {}): Promise<void> {
  if (gatewayLifecycleManager().activeLifecycle(record)) return;
  const syncRecord = gatewaySyncStateByID.get(record.connection_id);
  if (!options.force && !gatewayNeedsAutoSync(record, syncRecord)) {
    return;
  }
  await syncGatewayRecord(record, options);
}

async function syncVisibleGatewaysIfNeeded(options: Readonly<{ force?: boolean }> = {}): Promise<void> {
  if (developmentCredentialRecovery) return;
  const launcher = liveUtilityWindow('launcher');
  if (!launcher || launcher.isDestroyed()) {
    updateGatewaySyncPoller();
    return;
  }
  const records = await gatewayStore().list();
  await Promise.all(records.map(async (record) => {
    if (!record.local_enabled) {
      return;
    }
    await syncGatewayIfNeeded(record, options).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.warn('[redeven:gateway-sync] Gateway sync failed', JSON.stringify({ connection_id: safeLogText(record.connection_id, 128), message: safeLogText(message, 512) }));
    });
  }));
}

async function upsertGatewayFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'upsert_gateway' }>,
): Promise<GatewayRecord> {
  let connection = gatewayConnectionFromSetup(request);
  const gatewayID = compact(request.connection_id) || stableGatewayID(gatewayBindingAudience(connection));
  const existing = await gatewayStore().get(gatewayID);
  if (existing && gatewayLifecycleManager().activeLifecycle(existing)) {
    throw new Error('Wait for the current Gateway service action before editing its connection.');
  }
  const oldSecretRef = existing ? gatewayRecordSSHPasswordRef(existing) : '';
  let newSecretRef = '';
  if (request.connection_kind !== 'url' && (connection.kind === 'ssh_host' || connection.kind === 'ssh_container')) {
    const old = existing?.connection;
    const sameSSHIdentity = old && (old.kind === 'ssh_host' || old.kind === 'ssh_container')
      && old.ssh_destination === connection.ssh_destination && (old.ssh_port ?? 22) === (connection.ssh_port ?? 22)
      && old.auth_mode === connection.auth_mode;
    if (connection.auth_mode === 'password' && request.ssh_password_mode !== 'clear') {
      if (request.ssh_password_mode === 'replace' && request.ssh_password) {
        newSecretRef = `gateway-ssh-password:${gatewayID}:${crypto.randomUUID()}`;
        await gatewaySecretStore().writeSecret(newSecretRef, request.ssh_password);
        connection = { ...connection, ssh_password_ref: newSecretRef, ssh_password_configured: true };
      } else if (sameSSHIdentity && oldSecretRef && request.ssh_password_mode !== 'replace') {
        connection = { ...connection, ssh_password_ref: oldSecretRef, ssh_password_configured: true };
      }
    }
  }
  let record: GatewayRecord;
  try {
    const trustProfile = await verifyGatewayConnectionChange(existing, connection, async candidate => {
      const client = candidate.connection.kind === 'url' ? new GatewayClient(gatewaySecretStore())
        : await gatewayLifecycleManager().client(candidate, { startPolicy: 'require_ready' });
      await client.verifyAddress(candidate);
    });
    record = await gatewayStore().upsert({ connection_id: gatewayID, display_name: request.display_name, connection, trust_profile: trustProfile });
  } catch (error) {
    if (newSecretRef) await Promise.resolve(gatewaySecretStore().deleteSecret(newSecretRef)).catch(() => undefined);
    throw error;
  }
  if (oldSecretRef && oldSecretRef !== gatewayRecordSSHPasswordRef(record)) {
    await gatewaySecretStore().deleteSecret(oldSecretRef);
  }
  if (existing && gatewayBindingAudience(existing.connection) !== gatewayBindingAudience(connection)) {
    supersedeGatewaySyncTask(gatewayID);
    await gatewayLifecycleManager().clear(existing);
    gatewaySyncStateByID.delete(gatewayID);
    gatewayDiagnosisByID.delete(gatewayID);
  }
  if (request.connection_kind === 'url' && compact(request.access_code)) {
    return pairGatewayWithClient(record, new GatewayClient(gatewaySecretStore()), gatewaySecretStore(), {
      accessCode: request.access_code,
    });
  }
  return record;
}


async function refreshGatewaySourceForAuthorizedAction(
  record: GatewayRecord,
  options: Readonly<{
    signal?: AbortSignal;
    onGatewayServiceProgress?: GatewayLifecycleProgressSink;
    onStage?: (stage: GatewayWorkflowStepID) => void;
    startPolicy?: GatewayStartPolicy;
  }> = {},
): Promise<DesktopGatewaySource> {
  return syncGatewayRecord(record, {
    force: true,
    mode: 'refresh_catalog',
    startPolicy: options.startPolicy,
    progress: {
      signal: options.signal,
      onGatewayServiceProgress: options.onGatewayServiceProgress,
      onStage: options.onStage,
    },
  });
}

function runtimeLifecycleTitleKey(operation: 'start' | 'stop' | 'restart' | 'update_runtime') {
  switch (operation) {
    case 'start': return 'progress.startingRuntime' as const;
    case 'stop': return 'progress.stoppingRuntimeProcess' as const;
    case 'restart': return 'progress.restartingRuntime' as const;
    case 'update_runtime': return 'progress.updatingRuntime' as const;
  }
}

async function manageRuntimeAttachmentFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'acknowledge_gateway_operation' | 'issue_gateway_access_code' | 'list_gateway_clients' | 'revoke_gateway_client' | 'invite_gateway_runtime' | 'update_gateway_endpoints' | 'update_gateway_network_settings' | 'remove_gateway_member' | 'reevaluate_gateway_egress' | 'update_gateway_policy' | 'update_gateway_members' }>,
): Promise<DesktopLauncherActionResult> {
  const record = await gatewayStore().get(request.connection_id);
  if (!record) return launcherActionFailure('environment_missing', 'gateway', 'This Gateway is no longer available.', { shouldRefreshSnapshot: true });
  if (record.connection.kind === 'url') return launcherActionFailure('gateway_not_manageable', 'gateway', 'Manage this Gateway through its host connection.');
  try {
    const client = await gatewayLifecycleManager().client(record, { startPolicy: 'require_ready' });
    if (request.kind === 'acknowledge_gateway_operation') { await client.acknowledgeOperation(record, request.operation_id); return launcherActionSuccess('gateway_members_updated'); }
    if (request.kind === 'issue_gateway_access_code') return { ...launcherActionSuccess('gateway_members_updated'), gateway_access_code: await client.issueAccessCode(record) };
    if (request.kind === 'list_gateway_clients') return { ...launcherActionSuccess('gateway_members_updated'), gateway_clients: await client.listClients(record) };
    if (request.kind === 'revoke_gateway_client') {
      await client.revokeClient(record, request.client_key_id);
      return launcherActionSuccess('gateway_members_updated');
    }
    if (request.kind === 'invite_gateway_runtime') {
      return { ...launcherActionSuccess('gateway_invitation_created'), gateway_invitation_code: await client.invite(record) };
    }
    let results: DesktopLauncherActionSuccess['gateway_member_results'];
    let network: DesktopLauncherActionSuccess['gateway_network_settings'];
    let endpoints: DesktopLauncherActionSuccess['gateway_endpoints'];
    if (request.kind === 'update_gateway_network_settings') network = await client.updateNetworkSettings(record, request.settings, {expectedNetworkVersion: request.expected_network_version ?? ''});
    else if (request.kind === 'update_gateway_endpoints') endpoints = await client.updateEndpoints(record, request.endpoints, {expectedNetworkVersion: request.expected_network_version ?? ''});
    else if (request.kind === 'remove_gateway_member') {
      await client.removeMember(record, request.attachment_id, request.attachment_version);
      for (const session of liveGatewayEnvironmentSessions(record.connection_id, request.attachment_id)) {
        failGatewaySessionTransport(session, new GatewayClientError('ATTACHMENT_REMOVED', 'Gateway membership was removed.'));
      }
    } else if (request.kind === 'reevaluate_gateway_egress') await client.reevaluateMember(record, request.attachment_id, request.attachment_version);
    else if (request.kind === 'update_gateway_policy') await client.updatePolicy(record, request.policy);
    else if (request.kind === 'update_gateway_members') results = await client.updateMembers(record, request.items);
    await syncGatewayRecord(record, { force: true, mode: 'refresh_catalog', startPolicy: 'require_ready' }).catch(() => undefined);
    return { ...launcherActionSuccess('gateway_members_updated'), gateway_member_results: results, gateway_network_settings: network, gateway_endpoints: endpoints };
  } catch (error) {
    if (error instanceof GatewayClientError && error.code === 'NETWORK_VERSION_CONFLICT') {
      await syncGatewayRecord(record, {force:true, mode:'refresh_catalog', startPolicy:'require_ready'}).catch(() => undefined);
    }
    return { ...gatewayActionFailure(record, error), gateway_error_code: error instanceof GatewayClientError ? error.code : undefined, gateway_operation_id: error instanceof GatewayClientError ? error.operationID : undefined }; }
}

function gatewayActionFailure(record: GatewayRecord, error: unknown, gatewayEnvironmentID?: string): DesktopLauncherActionFailure {
  const requiresService = error instanceof GatewayServiceStartRequiredError;
  return launcherActionFailure(gatewayLauncherActionFailureCode(error), 'dialog',
    error instanceof Error ? error.message : String(error), {
      gatewayID: record.connection_id, gatewayLabel: record.display_name, gatewayEnvironmentID,
      shouldRefreshSnapshot: true,
      ...(requiresService && error.service_state.can_start ? {
        continuationAction: { kind: 'start_gateway' as const, connection_id: record.connection_id },
      } : {}),
      ...(error instanceof GatewayClientError && error.code === 'TARGET_UNAVAILABLE' ? { failure: desktopOperationFailurePresentation({
        code: 'operation_failed', title: 'Target unavailable', titleKey: 'gatewayAccess.targetUnavailable',
        summary: 'The Runtime member is not connected. Check its Gateway connection and retry.',
        summaryKey: 'gatewayAccess.targetUnavailableHelp', targetLabel: record.display_name,
      }) } : {}),
      ...(error instanceof GatewayServiceUpdateRequiredError ? { failure: desktopOperationFailurePresentation({
        code: 'operation_failed', title: 'Gateway update required',
        titleKey: 'environmentCenter.gatewayPanelUpdateRequiredTitle',
        summary: 'The installed Gateway package failed its integrity check. Use Update Gateway to repair it, then retry.',
        summaryKey: 'gatewayAccess.packageRepairRequired', targetLabel: record.display_name,
      }) } : {}),
      ...(requiresService ? { failure: desktopOperationFailurePresentation({
        code: 'operation_failed', title: 'Gateway service required',
        titleKey: 'environmentCenter.gatewayPanelFactGatewayService',
        summary: 'Start or update this Gateway before managing its members, then retry.',
        summaryKey: 'gatewayAccess.serviceRequired', targetLabel: record.display_name,
      }) } : {}),
    });
}

function gatewayServiceFailureCode(error: unknown): DesktopLauncherActionFailureCode {
  if (error instanceof GatewayReinstallRequiredError) {
    return 'gateway_reinstall_required';
  }
  if (error instanceof GatewayServiceUnavailableError) {
    return error.code;
  }
  return 'gateway_service_unreachable';
}

function gatewayLauncherActionFailureCode(error: unknown): DesktopLauncherActionFailureCode {
  if (error instanceof GatewayTrustError) {
    return 'gateway_pairing_required';
  }
  if (error instanceof GatewayServiceUpdateRequiredError) {
    return 'gateway_update_required';
  }
  if (error instanceof GatewayServiceStartRequiredError) {
    return 'gateway_start_required';
  }
  if (error instanceof GatewayNotManageableError) {
    return 'gateway_not_manageable';
  }
  if (error instanceof GatewayClientError) {
    return 'gateway_catalog_failed';
  }
  return gatewayServiceFailureCode(error);
}

function gatewayDiagnosisNextActions(
  operationKey: string,
): readonly DesktopLauncherOperationNextAction[] {
  return [
    {
      kind: 'copy_diagnostics',
      operation_key: operationKey,
      label: 'Copy log',
    },
    {
      kind: 'dismiss',
      operation_key: operationKey,
      label: 'Dismiss',
    },
  ];
}

function gatewayFailureTitleKeyForDiagnosis(
  diagnosis: DesktopGatewayDiagnosis,
): DesktopOperationFailurePresentation['title_key'] | undefined {
  switch (diagnosis.classification) {
    case 'not_started':
      return 'environmentCenter.gatewayGuidanceStoppedTitle';
    case 'needs_update':
      return 'environmentCenter.gatewayPanelUpdateRequiredTitle';
    case 'needs_reinstall':
      return 'environmentCenter.gatewayGuidanceHostMaintenanceTitle';
    default:
      return undefined;
  }
}

function gatewayFailureFromDiagnosis(diagnosis: DesktopGatewayDiagnosis, error: unknown): DesktopOperationFailurePresentation {
  return desktopOperationFailurePresentation({
    code: diagnosis.classification === 'needs_reinstall' ? 'manual_recovery_required' : 'operation_failed',
    title: compact(diagnosis.summary) || 'Gateway check failed',
    titleKey: gatewayFailureTitleKeyForDiagnosis(diagnosis),
    summary: compact(diagnosis.detail) || compact(diagnosis.summary) || 'Desktop could not diagnose this Gateway.',
    summaryKey: diagnosis.classification === 'not_started' ? 'environmentCenter.gatewayPanelStartToSyncDetail' : undefined,
    detail: String(redactGatewayDiagnosticValue(error instanceof Error ? error.message : String(error))),
  });
}

function gatewayProbeResultsForDiagnosis(
  diagnosis: Pick<DesktopGatewayDiagnosis, 'classification' | 'service_state' | 'trust_state' | 'catalog_state'>,
): readonly DesktopGatewayDiagnosisProbeResult[] {
  const serviceStatus = diagnosis.service_state?.status;
  const serviceReadyForVersionCheck = serviceStatus === 'ready'
    || serviceStatus === 'not_applicable'
    || serviceStatus === 'service_needs_update'
    || serviceStatus === undefined;
  const serviceFailed = serviceStatus === 'not_started'
    || serviceStatus === 'ssh_unreachable'
    || serviceStatus === 'container_unavailable'
    || serviceStatus === 'bridge_unavailable'
    || serviceStatus === 'error';
  const reinstallRequired = serviceStatus === 'needs_reinstall' || diagnosis.classification === 'needs_reinstall';
  const serviceWarning = serviceStatus === 'service_needs_update' || reinstallRequired;
  const versionWarning = diagnosis.classification === 'needs_update' || reinstallRequired;
  const trustFailed = diagnosis.classification === 'trust_failed' || diagnosis.trust_state === 'trust_changed' || diagnosis.trust_state === 'revoked';
  const pairingFailed = diagnosis.classification === 'pairing_required' || diagnosis.classification === 'identity_changed';
  const catalogFailed = diagnosis.classification === 'catalog_failed'
    || diagnosis.classification === 'service_ready_catalog_failed'
    || diagnosis.catalog_state === 'catalog_failed';
  const catalogSkipped = diagnosis.catalog_state === 'idle' || diagnosis.catalog_state === 'pairing_failed';
  return [
    {
      id: 'gateway_service',
      label: 'Gateway service',
      status: serviceFailed ? 'failed' : serviceWarning ? 'warning' : serviceReadyForVersionCheck ? 'passed' : 'unknown',
      ...(diagnosis.service_state?.message ? { detail: diagnosis.service_state.message } : {}),
    },
    {
      id: 'gateway_version',
      label: 'Gateway version',
      status: versionWarning ? 'warning' : serviceFailed ? 'skipped' : 'passed',
    },
    {
      id: 'gateway_trust',
      label: 'Gateway trust',
      status: trustFailed || pairingFailed ? 'failed' : serviceFailed || versionWarning ? 'skipped' : 'passed',
    },
    {
      id: 'gateway_catalog',
      label: 'Gateway catalog',
      status: catalogFailed ? 'failed' : serviceFailed || versionWarning || trustFailed || pairingFailed || catalogSkipped ? 'skipped' : 'passed',
    },
  ];
}

function completeGatewayDiagnosis(diagnosis: DesktopGatewayDiagnosis): DesktopGatewayDiagnosis {
  return {
    ...diagnosis,
    probe_results: diagnosis.probe_results ?? gatewayProbeResultsForDiagnosis(diagnosis),
  };
}

function gatewayDiagnosisForServiceState(
  record: GatewayRecord,
  serviceState: DesktopGatewayServiceState | undefined,
): DesktopGatewayDiagnosis {
  const manageable = desktopGatewayCanManageService(gatewayRecordToSource(record));
  const status = serviceState?.status ?? (record.connection.kind === 'url' ? 'not_applicable' : 'unknown');
  const base = {
    checked_at_unix_ms: Date.now(),
    manageable,
    service_state: serviceState,
    ...(serviceState?.error_code ? { error_code: serviceState.error_code, error_message: serviceState.message } : {}),
    trust_state: gatewayRecordToSource(record).trust_state,
  };
  switch (status) {
    case 'not_started':
      return {
        ...base,
        classification: 'not_started',
        summary: 'Gateway is stopped',
        detail: 'Desktop can start this Gateway service. Use Refresh again after it is ready.',
      };
    case 'service_needs_update':
      return {
        ...base,
        classification: 'needs_update',
        summary: 'Gateway update required',
        detail: serviceState?.message || 'The installed Gateway package failed its integrity check. Repair it with Update, then refresh.',
      };
    case 'needs_reinstall':
      return {
        ...base,
        classification: 'needs_reinstall',
        summary: 'Gateway requires host maintenance',
        detail: serviceState?.message || 'Correct file access or recreate this Gateway’s local configuration on its host, then refresh. Disable this connection to keep using Desktop; Cloud authorizations are preserved.',
      };
    case 'ssh_unreachable':
      return {
        ...base,
        classification: 'ssh_unreachable',
        summary: 'SSH host unreachable',
        detail: serviceState?.message || 'Desktop cannot reach the SSH host that runs this Gateway.',
      };
    case 'container_unavailable':
      return {
        ...base,
        classification: 'container_unavailable',
        summary: 'Gateway container unavailable',
        detail: serviceState?.message || 'Desktop cannot reach the container that runs this Gateway.',
      };
    case 'bridge_unavailable':
      return {
        ...base,
        classification: 'bridge_unavailable',
        summary: 'Gateway bridge unavailable',
        detail: serviceState?.message || 'Desktop cannot open the Gateway bridge on the configured target.',
      };
    case 'error':
      return {
        ...base,
        classification: 'bridge_unavailable',
        summary: 'Gateway service needs restart',
        detail: serviceState?.message || 'Desktop could not determine this Gateway service state.',
      };
    case 'not_applicable':
      return {
        ...base,
        classification: 'unmanageable',
        summary: 'External Gateway endpoint',
        detail: 'Desktop can diagnose this Gateway endpoint, but service start and update must happen on its host.',
      };
    case 'ready':
      return {
        ...base,
        classification: 'ready',
        summary: 'Gateway service is ready',
        detail: 'Desktop can reach the Gateway service. Continue checking trust and catalog access.',
      };
    default:
      return {
        ...base,
        classification: 'unknown',
        summary: 'Gateway status is unknown',
        detail: serviceState?.message || 'Desktop could not determine this Gateway service state.',
      };
  }
}

function managedProbeFact(
  label: string,
  value: unknown,
  tone?: DesktopGatewayManagedProbe['facts'][number]['tone'],
): DesktopGatewayManagedProbe['facts'][number] | null {
  const clean = typeof value === 'boolean'
    ? (value ? 'Yes' : 'No')
    : compact(value);
  if (!clean) {
    return null;
  }
  return {
    label,
    value: clean,
    ...(tone ? { tone } : {}),
  };
}

function desktopManagedProbeFromServiceProbe(probe: GatewayServiceDeepProbe | undefined): DesktopGatewayManagedProbe | undefined {
  if (!probe) {
    return undefined;
  }
  const facts = [
    managedProbeFact('Gateway binary', probe.binary_path),
    managedProbeFact('Gateway state root', probe.state_root),
    managedProbeFact('Package status', probe.package_status, probe.package_status === 'ready' ? 'success' : 'warning'),
    managedProbeFact('Gateway version', probe.version),
    managedProbeFact('Gateway target version', probe.target_version),
    managedProbeFact('Gateway commit', probe.commit),
    managedProbeFact('Gateway target commit', probe.target_commit),
    managedProbeFact('Gateway service', probe.service_status, probe.service_status === 'running' ? 'success' : 'warning'),
    managedProbeFact('Gateway service pid', probe.service_pid),
    managedProbeFact('Gateway listen', probe.service_listen),
  ].filter((fact): fact is DesktopGatewayManagedProbe['facts'][number] => fact !== null);
  return {
    binary_path: probe.binary_path,
    package_status: probe.package_status,
    version: probe.version,
    target_version: probe.target_version,
    commit: probe.commit,
    target_commit: probe.target_commit,
    service_pid: probe.service_pid,
    service_listen: probe.service_listen,
    state_root: probe.state_root,
    facts,
  };
}

function gatewayDiagnosisForError(
  record: GatewayRecord,
  error: unknown,
  serviceState?: DesktopGatewayServiceState,
  managedProbe?: DesktopGatewayManagedProbe,
): DesktopGatewayDiagnosis {
  const source = gatewayRecordToSource(record);
  const manageable = desktopGatewayCanManageService(source);
  const code = gatewaySyncErrorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  const base = {
    checked_at_unix_ms: Date.now(),
    manageable,
    service_state: serviceState,
    trust_state: source.trust_state,
    ...(managedProbe ? { managed_probe: managedProbe } : {}),
    error_code: code,
    error_message: message,
  };
  if ((error instanceof GatewayTrustError || error instanceof GatewayClientError) && error.code === 'GATEWAY_PROTOCOL_VERSION_UNSUPPORTED') {
    return {
      ...base,
      classification: 'needs_update',
      catalog_state: 'catalog_failed',
      summary: 'Gateway update required',
      detail: message || 'The Gateway protocol is incompatible. Update the incompatible peer.',
    };
  }
  if ((error instanceof GatewayTrustError && gatewayTrustErrorNeedsReinstall(error)) || code === 'GATEWAY_TRUST_CHANGED') {
    return {
      ...base,
      classification: manageable ? 'needs_reinstall' : 'identity_changed',
      catalog_state: 'pairing_failed',
      summary: manageable ? 'Gateway requires host maintenance' : 'Gateway identity changed',
      detail: message || 'Desktop could not verify this Gateway identity.',
    };
  }
  if (error instanceof GatewayTrustError) {
    const pairingRequired = error.code === 'GATEWAY_PAIRING_REQUIRED'
      || error.code === 'GATEWAY_PAIRING_TRUST_REQUIRED'
      || error.code === 'GATEWAY_TRUST_REVOKED';
    return {
      ...base,
      classification: pairingRequired ? 'pairing_required' : 'trust_failed',
      catalog_state: 'pairing_failed',
      summary: pairingRequired ? 'Gateway pairing required' : 'Gateway trust verification failed',
      detail: message,
    };
  }
  if (error instanceof GatewayServiceStartRequiredError || error instanceof GatewayServiceUpdateRequiredError) {
    return gatewayDiagnosisForServiceState(record, error.service_state);
  }
  if (error instanceof GatewayReinstallRequiredError) {
    return gatewayDiagnosisForServiceState(record, error.service_state);
  }
  if (error instanceof GatewayNotManageableError) {
    return {
      ...base,
      classification: 'unmanageable',
      summary: 'Gateway is not manageable from Desktop',
      detail: message || 'Start or update this Gateway on its host, then check again.',
    };
  }
  if (error instanceof GatewayServiceUnavailableError) {
    if (error.code === 'gateway_container_unavailable') {
      return {
        ...base,
        classification: 'container_unavailable',
        summary: 'Gateway container unavailable',
        detail: message,
      };
    }
    if (error.code === 'gateway_bridge_unavailable') {
      return {
        ...base,
        classification: 'bridge_unavailable',
        summary: 'Gateway bridge unavailable',
        detail: message,
      };
    }
    return {
      ...base,
      classification: 'ssh_unreachable',
      summary: 'Gateway SSH host unreachable',
      detail: message,
    };
  }
  if (error instanceof GatewayClientError) {
    if (gatewayClientErrorIsPairingRejected(error)) {
      return {
        ...base,
        classification: 'pairing_required',
        catalog_state: 'pairing_failed',
        summary: 'Gateway pairing required',
        detail: message,
      };
    }
    if (gatewayClientErrorIsTrustMismatch(error)) {
      return {
        ...base,
        classification: manageable ? 'needs_reinstall' : 'identity_changed',
        catalog_state: 'pairing_failed',
        summary: manageable ? 'Gateway requires host maintenance' : 'Gateway identity changed',
        detail: message,
      };
    }
    if (
      error.code === 'GATEWAY_INVALID_RESPONSE'
      || error.code === 'GATEWAY_RUNTIME_CAPABILITY_INVALID'
    ) {
      return {
        ...base,
        classification: manageable ? 'needs_reinstall' : 'catalog_failed',
        catalog_state: 'catalog_failed',
        summary: manageable ? 'Gateway requires host maintenance' : 'Gateway response is incompatible',
        detail: message,
      };
    }
    return {
      ...base,
      classification: manageable && serviceState?.status === 'ready' ? 'service_ready_catalog_failed' : 'catalog_failed',
      catalog_state: 'catalog_failed',
      summary: manageable && serviceState?.status === 'ready' ? 'Gateway service is ready but catalog failed' : 'Gateway catalog check failed',
      detail: manageable && serviceState?.status === 'ready'
        ? (message || 'Desktop can reach the Gateway service, but the signed catalog request failed.')
        : message,
    };
  }
  return {
    ...base,
    classification: 'unknown',
    catalog_state: gatewaySyncStateForError(error),
    summary: 'Gateway check failed',
    detail: message || 'Desktop could not diagnose this Gateway.',
  };
}

async function checkGatewayRecord(
  record: GatewayRecord,
  options: Readonly<{
    signal?: AbortSignal;
    onDetail?: (detail: string) => void;
    onGatewayServiceProgress?: GatewayLifecycleProgressSink;
  }> = {},
): Promise<DesktopGatewayDiagnosis> {
  if (!record.local_enabled) {
    return {
      checked_at_unix_ms: Date.now(),
      classification: 'disabled',
      manageable: desktopGatewayCanManageService(gatewayRecordToSource(record)),
      summary: 'Gateway sync is paused',
      detail: 'This Desktop is not syncing this Gateway while it is disabled locally.',
      trust_state: gatewayRecordToSource(record).trust_state,
      catalog_state: 'idle',
    };
  }

  let serviceState: DesktopGatewayServiceState | undefined;
  let managedProbe: DesktopGatewayManagedProbe | undefined;
  try {
    options.onDetail?.(`Desktop is checking how ${record.display_name} is reached.`);
    if (record.connection.kind !== 'url') {
      options.onDetail?.(`Desktop is checking the Gateway service for ${record.display_name}.`);
      serviceState = await inspectGatewayServiceForSync(record, {
        signal: options.signal,
        onProgress: options.onGatewayServiceProgress,
      });
      options.onDetail?.(`Desktop is checking ${record.display_name}'s protocol and version.`);
      managedProbe = desktopManagedProbeFromServiceProbe(
        await gatewayLifecycleManager().inspectManagedProbe(record, options.signal).catch(() => undefined),
      );
      const serviceDiagnosis = gatewayDiagnosisForServiceState(record, serviceState);
      if (serviceDiagnosis.classification !== 'ready') {
        return {
          ...serviceDiagnosis,
          ...(managedProbe ? { managed_probe: managedProbe } : {}),
        };
      }
    } else {
      serviceState = await inspectGatewayServiceForSync(record, {
        signal: options.signal,
      });
      options.onDetail?.(`Desktop is checking ${record.display_name}'s protocol and version.`);
    }
    if (!record.trust_profile) {
      return {
        checked_at_unix_ms: Date.now(),
        classification: 'pairing_required',
        manageable: desktopGatewayCanManageService(gatewayRecordToSource(record)),
        service_state: serviceState,
        ...(managedProbe ? { managed_probe: managedProbe } : {}),
        trust_state: 'unpaired',
        catalog_state: 'pairing_failed',
        summary: 'Gateway pairing required',
        detail: 'Desktop needs to pair with this Gateway before it can refresh the catalog.',
      };
    }

    options.onDetail?.(`Desktop is verifying ${record.display_name}'s trust state.`);
    options.onDetail?.(`Desktop is checking whether ${record.display_name} can return its catalog.`);
    await gatewayLifecycleManager().refreshCatalog(record, {
      startPolicy: record.connection.kind === 'url' ? undefined : 'require_ready',
      signal: options.signal,
    });
    return {
      checked_at_unix_ms: Date.now(),
      classification: 'ready',
      manageable: desktopGatewayCanManageService(gatewayRecordToSource(record)),
      service_state: serviceState,
      ...(managedProbe ? { managed_probe: managedProbe } : {}),
      trust_state: gatewayRecordToSource(record).trust_state,
      catalog_state: 'ready',
      summary: 'Gateway is ready',
      detail: 'Desktop can reach this Gateway, verify trust, and read the catalog.',
    };
  } catch (error) {
    return gatewayDiagnosisForError(record, error, serviceState, managedProbe);
  }
}


async function setGatewayEnabledFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'set_gateway_enabled' }>,
): Promise<DesktopLauncherActionResult> {
  const record = await gatewayStore().setLocalEnabled(request.connection_id, request.enabled);
  if (!request.enabled) {
    gatewaySyncStateByID.delete(record.connection_id);
    gatewayDiagnosisByID.delete(record.connection_id);
    supersedeGatewaySyncTask(record.connection_id);
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess('disabled_gateway');
  }
  broadcastDesktopWelcomeSnapshots();
  return launcherActionSuccess('enabled_gateway');
}

async function refreshGatewayFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'refresh_gateway' }>,
  options: Readonly<{ allowPairing?: boolean; reauthorizeDevice?: boolean }> = {},
): Promise<DesktopLauncherActionResult> {
  const record = await gatewayStore().get(request.connection_id);
  if (!record) {
    return launcherActionFailure('environment_missing', 'dialog', 'Gateway was not found.', {
      gatewayID: request.connection_id,
      shouldRefreshSnapshot: true,
    });
  }
  const operationKey = `${record.connection_id}:refresh`;
  if (!record.local_enabled) {
    return launcherActionFailure('action_invalid', 'gateway', 'Enable this Gateway on this Desktop before refreshing it.', {
      gatewayID: record.connection_id,
      gatewayLabel: record.display_name,
      continuationAction: {
        kind: 'set_gateway_enabled',
        connection_id: record.connection_id,
        enabled: true,
      },
      shouldRefreshSnapshot: true,
    });
  }
  const activeRefreshOperation = launcherOperations.get(operationKey);
  if (launcherOperationIsActive(activeRefreshOperation)) {
    rebroadcastLauncherOperationProgress(activeRefreshOperation);
    return launcherActionSuccess('gateway_sync_in_progress');
  }
  const operation = launcherOperations.create({
    operation_key: operationKey,
    action: 'refresh_gateway',
    subject_kind: 'gateway',
    subject_id: record.connection_id,
    connection_id: record.connection_id,
    active_progress_surface: 'gateway',
    phase: 'checking_gateway_service',
    title: 'Refresh Gateway',
    detail: `Desktop is refreshing ${record.display_name}.`,
    step_progress: gatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, 'checking_gateway_service'),
    cancelable: false,
  });
  const operationAttemptOwner = {
    action: operation.action,
    started_at_unix_ms: operation.started_at_unix_ms,
  };
  const signal = launcherOperations.operationSignal(operation.operation_key) ?? undefined;

  const refreshDetailStep = (detail: string): GatewayWorkflowStepID => {
    const lower = detail.toLowerCase();
    if (lower.includes('protocol') || lower.includes('version') || lower.includes('package')) {
      return 'checking_gateway_package';
    }
    if (lower.includes('catalog')) {
      return 'refreshing_gateway_catalog';
    }
    if (lower.includes('trust') || lower.includes('identity') || lower.includes('pair')) {
      return 'fetching_pairing_challenge';
    }
    return 'checking_gateway_service';
  };
  const updateRefreshDetail = (detail: string): void => {
    const step = refreshDetailStep(detail);
    launcherOperations.updateCurrentAttempt(operationKey, operationAttemptOwner, {
      phase: step,
      title: 'Refresh Gateway',
      detail,
      step_progress: gatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, step),
    });
  };

  const finishCanceled = () => {
    launcherOperations.finishCurrentAttempt(operationKey, operationAttemptOwner, 'canceled', {
      phase: 'checking_gateway_service',
      title: 'Refresh canceled',
      detail: 'Desktop canceled this Gateway refresh.',
      step_progress: gatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, 'checking_gateway_service', 'canceled'),
    });
    scheduleCurrentLauncherOperationRemoval(operationKey, operationAttemptOwner);
    return launcherActionFailure('action_invalid', 'gateway', 'Gateway refresh was canceled.', {
      gatewayID: record.connection_id,
      gatewayLabel: record.display_name,
      operationKey,
      shouldRefreshSnapshot: true,
    });
  };

  try {
    await syncGatewayRecord(record, {
      force: true,
      allowPairing: options.allowPairing === true,
      reauthorizeDevice: options.reauthorizeDevice === true,
      mode: 'sync',
      priority: 'foreground',
      progress: {
        signal,
        onGatewayServiceProgress: (progress) => {
          launcherOperations.updateCurrentAttempt(operationKey, operationAttemptOwner, {
            phase: 'checking_gateway_service',
            title: 'Refresh Gateway',
            detail: progress.detail,
            step_progress: gatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, 'checking_gateway_service'),
          });
        },
        onStage: (stage) => {
          const detailByStage: Record<GatewayWorkflowStepID, string> = {
            checking_gateway_service: `Desktop is checking ${record.display_name}.`,
            checking_gateway_package: `Desktop is checking ${record.display_name}'s Gateway package.`,
            fetching_pairing_challenge: `Desktop is verifying ${record.display_name}'s identity challenge.`,
            saving_trust_profile: 'Desktop verified the Gateway identity and is saving the trust profile.',
            refreshing_gateway_catalog: 'Desktop is refreshing the Gateway environment catalog.',
            gateway_refreshed: `Desktop refreshed ${record.display_name}.`,
          };
          launcherOperations.updateCurrentAttempt(operationKey, operationAttemptOwner, {
            phase: stage,
            title: 'Refresh Gateway',
            detail: detailByStage[stage],
            step_progress: gatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, stage),
          });
        },
      },
    });
    launcherOperations.finishCurrentAttempt(operationKey, operationAttemptOwner, 'succeeded', {
      phase: 'gateway_refreshed',
      title: 'Gateway is ready',
      detail: 'Desktop refreshed this Gateway and can reach its catalog.',
      step_progress: completeGatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, 'gateway_refreshed'),
    });
    scheduleCurrentLauncherOperationRemoval(operationKey, operationAttemptOwner);
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess('refreshed_gateway');
  } catch (error) {
    if (isAbortLikeError(error) || signal?.aborted) {
      return finishCanceled();
    }
    const latestRecord = await gatewayStore().get(record.connection_id).catch(() => null) ?? record;
    const diagnosis = await checkGatewayRecord(latestRecord, {
      signal,
      onGatewayServiceProgress: (progress) => {
        launcherOperations.updateCurrentAttempt(operationKey, operationAttemptOwner, {
          phase: 'checking_gateway_service',
          title: 'Refresh Gateway',
          detail: progress.detail,
          step_progress: gatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, 'checking_gateway_service'),
        });
      },
      onDetail: updateRefreshDetail,
    }).catch(() => gatewayDiagnosisForError(latestRecord, error));
    setGatewayDiagnosis(record, diagnosis);
    const failure = gatewayFailureFromDiagnosis(diagnosis, error);
    const currentOperation = launcherOperations.get(operationKey);
    const phase = launcherOperationMatchesAttempt(currentOperation, operationAttemptOwner)
      ? (currentOperation.phase as GatewayWorkflowStepID)
      : 'refreshing_gateway_catalog';
    launcherOperations.finishCurrentAttempt(operationKey, operationAttemptOwner, 'failed', {
      phase,
      title: 'Refresh failed',
      detail: diagnosis.detail,
      step_progress: failGatewayStepProgress(GATEWAY_REFRESH_WORKFLOW_STEPS, phase, diagnosis.detail),
      gateway_diagnosis: completeGatewayDiagnosis(diagnosis),
      failure,
      next_actions: gatewayDiagnosisNextActions(operationKey),
    });
    return launcherActionFailure(gatewayLauncherActionFailureCode(error), 'gateway', diagnosis.detail, {
      gatewayID: record.connection_id,
      gatewayLabel: record.display_name,
      operationKey,
      failure,
      shouldRefreshSnapshot: true,
    });
  }
}

async function checkGatewayFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'check_gateway' }>,
): Promise<DesktopLauncherActionResult> {
  return refreshGatewayFromLauncher({
    kind: 'refresh_gateway',
    connection_id: request.connection_id,
  });
}

async function refreshGatewayCatalogFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'refresh_gateway_catalog' }>,
): Promise<DesktopLauncherActionResult> {
  return refreshGatewayFromLauncher({
    kind: 'refresh_gateway',
    connection_id: request.connection_id,
  });
}

async function refreshGatewayStatusFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'refresh_gateway_status' }>,
): Promise<DesktopLauncherActionResult> {
  return refreshGatewayFromLauncher({
    kind: 'refresh_gateway',
    connection_id: request.connection_id,
  });
}

async function runGatewayServiceActionFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'start_gateway' | 'stop_gateway' | 'restart_gateway' | 'update_gateway' | 'reinstall_gateway' }>,
): Promise<DesktopLauncherActionResult> {
  const record = await gatewayStore().get(request.connection_id);
  if (!record || record.connection.kind === 'url') {
    return launcherActionFailure('action_invalid', 'gateway', 'This Gateway has no configured service management transport.', {
      gatewayID: request.connection_id, shouldRefreshSnapshot: true,
    });
  }
  if (request.kind === 'reinstall_gateway' && request.reset_configuration && !request.impact_acknowledged) {
    return launcherActionFailure('action_invalid', 'gateway', 'Rebuilding Gateway configuration requires explicit confirmation.', { gatewayID: record.connection_id });
  }
  const activeService = gatewayLifecycleManager().activeLifecycle(record);
  if (activeService) {
    return launcherActionFailure('action_invalid', 'gateway', 'Another Gateway service action is already running.', {
      gatewayID: record.connection_id, operationKey: activeService.operation_key, shouldRefreshSnapshot: true,
    });
  }
  const operationKey = `${record.connection_id}:${request.kind}`;
  const active = launcherOperations.get(operationKey);
  if (launcherOperationIsActive(active)) {
    rebroadcastLauncherOperationProgress(active);
    return launcherActionSuccess('gateway_sync_in_progress');
  }
  const affected = [...sessionsByKey.values()].filter(session => session.target.kind === 'gateway_environment'
    && session.target.connection_id === record.connection_id
    && session.lifecycle !== 'closing');
  if (request.kind !== 'start_gateway' && affected.length && !request.impact_acknowledged) {
    return launcherActionFailure('action_invalid', 'gateway', 'This action disconnects sessions opened through this Gateway.', {
      gatewayID: record.connection_id, gatewayLabel: record.display_name,
      continuationAction: { ...request, impact_acknowledged: true }, shouldRefreshSnapshot: true,
    });
  }
  const presentation = {
    start_gateway: { title: 'Start Gateway', key: 'environmentCenter.gatewayActionStart', outcome: 'started_gateway' },
    stop_gateway: { title: 'Stop Gateway', key: 'environmentCenter.gatewayActionStop', outcome: 'stopped_gateway' },
    restart_gateway: { title: 'Restart Gateway', key: 'environmentCenter.gatewayActionRestart', outcome: 'restarted_gateway' },
    reinstall_gateway: { title: 'Reinstall Gateway', key: 'gatewayMaintenance.reinstall', outcome: 'reinstalled_gateway' },
    update_gateway: { title: 'Update Gateway', key: 'environmentCenter.gatewayActionUpdate', outcome: 'updated_gateway' },
  } as const;
  const selected = presentation[request.kind];
  const operation = launcherOperations.create({
    operation_key: operationKey, action: request.kind, subject_kind: 'gateway', subject_id: record.connection_id,
    connection_id: record.connection_id, active_progress_surface: 'gateway', phase: 'checking_gateway_service',
    title: selected.title, title_key: selected.key, detail: '', cancelable: true,
    environment_label: record.display_name,
    step_progress: gatewayServiceStepProgress(undefined, 'checking_gateway_service'),
  });
  const owner = { action: operation.action, started_at_unix_ms: operation.started_at_unix_ms };
  const signal = launcherOperations.operationSignal(operationKey) ?? undefined;
  supersedeGatewaySyncTask(record.connection_id);
  try {
    let sessionsInvalidated = false;
    const manager = gatewayLifecycleManager();
    const methods = { start_gateway: manager.startGateway, stop_gateway: manager.stopGateway,
      restart_gateway: manager.restartGateway, update_gateway: manager.updateGateway, reinstall_gateway: manager.reinstallGateway };
    const execute: (record: GatewayRecord, options: { signal?: AbortSignal; operationKey: string; onProgress: GatewayLifecycleProgressSink; resetConfiguration?: boolean; listenAddresses?: readonly string[] }) => Promise<unknown> = methods[request.kind].bind(manager);
    await execute(record, { signal, operationKey, resetConfiguration: request.kind === 'reinstall_gateway' && request.reset_configuration === true,
      listenAddresses: request.kind === 'reinstall_gateway' ? request.listen_addresses : undefined, onProgress: progress => {
      if (request.kind !== 'start_gateway' && progress.phase === 'stopping_gateway' && !sessionsInvalidated) {
        sessionsInvalidated = true;
        for (const session of affected) failGatewaySessionTransport(session, new GatewayClientError('ATTACHMENT_REMOVED', 'Gateway access ended.'));
      }
      launcherOperations.updateCurrentAttempt(operationKey, owner, { phase: progress.phase, title_key: selected.key, detail: progress.detail,
        step_progress: gatewayServiceStepProgress(launcherOperations.get(operationKey)?.step_progress, progress.phase),
      });
    } });
    gatewayDiagnosisByID.delete(record.connection_id);
    await syncGatewayRecord(record, { force: true, mode: 'refresh_catalog', startPolicy: 'require_ready' }).catch(() => undefined);
    launcherOperations.finishCurrentAttempt(operationKey, owner, 'succeeded', {
      phase: launcherOperations.get(operationKey)?.phase ?? request.kind, title: selected.title, title_key: selected.key, detail: '',
      step_progress: finishGatewayServiceStepProgress(launcherOperations.get(operationKey)?.step_progress, 'succeeded'),
    });
    scheduleCurrentLauncherOperationRemoval(operationKey, owner);
    return launcherActionSuccess(selected.outcome);
  } catch (error) {
    const canceled = isAbortLikeError(error) || signal?.aborted;
    const currentOperation = launcherOperations.get(operationKey);
    if (!canceled && error instanceof GatewayReinstallRequiredError
      && launcherOperationMatchesAttempt(currentOperation, owner) && !currentOperation?.deleted_subject) {
      setGatewaySyncRecord(record, gatewaySyncRecordFromError(record, error, operation.started_at_unix_ms, error.service_state));
      setGatewayDiagnosis(record, gatewayDiagnosisForServiceState(record, error.service_state));
    }
    const failure = desktopFailureFromError(error, { code: 'operation_failed', title: selected.title,
      summary: error instanceof Error ? error.message : String(error), targetLabel: record.display_name });
    launcherOperations.finishCurrentAttempt(operationKey, owner, canceled ? 'canceled' : 'failed', {
      phase: launcherOperations.get(operationKey)?.phase ?? request.kind, title: selected.title, title_key: selected.key, detail: failure.summary, failure,
      step_progress: finishGatewayServiceStepProgress(launcherOperations.get(operationKey)?.step_progress, canceled ? 'canceled' : 'failed'),
    });
    return launcherActionFailure(gatewayServiceFailureCode(error), 'gateway', failure.summary, {
      gatewayID: record.connection_id, gatewayLabel: record.display_name, operationKey, failure, shouldRefreshSnapshot: true,
    });
  } finally {
    broadcastDesktopWelcomeSnapshots();
  }
}

async function pairGatewayFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'pair_gateway' | 'sync_gateway' }>,
): Promise<DesktopLauncherActionResult> {
  const record = await gatewayStore().get(request.connection_id);
  if (!record) {
    return launcherActionFailure('environment_missing', 'gateway', 'Gateway was not found.', {
      gatewayID: request.connection_id,
      shouldRefreshSnapshot: true,
    });
  }
  return refreshGatewayFromLauncher({
    kind: 'refresh_gateway',
    connection_id: request.connection_id,
  }, { allowPairing: true, reauthorizeDevice: request.kind === 'pair_gateway' });
}

function reinstallTargetFailureCode(error: unknown): DesktopLauncherActionFailureCode {
  if (error instanceof ReinstallTargetCoordinatorError) {
    switch (error.code) {
      case 'reinstall_unsupported':
        return 'reinstall_unsupported';
      case 'reinstall_retryable':
        return 'reinstall_failed';
      case 'preflight_expired':
        return 'reinstall_preflight_expired';
      case 'target_changed':
        return 'reinstall_target_changed';
      case 'manual_recovery_required':
        return 'reinstall_failed';
    }
  }
  return 'reinstall_failed';
}

function reinstallConfirmationAction(preview: ReinstallTargetPreview) {
  return {
    kind: 'reinstall_target' as const,
    environment_id: preview.environment_id,
    preflight_id: preview.preflight_id,
    operation_key: preview.operation_key,
    mode: preview.mode,
    label: preview.mode === 'preserve_data'
      ? 'Reinstall Redeven and keep data'
      : 'Erase data and reinstall Redeven',
    label_key: preview.mode === 'preserve_data'
      ? 'environmentAction.reinstallRedevenKeepData' as const
      : 'environmentAction.reinstallRedevenWipeData' as const,
  };
}

function createReinstallOperationForCurrentRequest(
  journal: ReinstallTargetJournal,
): DesktopLauncherOperationSnapshot {
  const preview = journal.preview;
  const needsConfirmation = journal.phase === 'confirmation';
  const operation = launcherOperations.create({
    operation_key: preview.operation_key,
    action: 'reinstall_target',
    subject_kind: 'runtime_target',
    subject_id: journal.environment_id,
    environment_id: journal.environment_id,
    environment_label: preview.label,
    status: needsConfirmation ? 'needs_confirmation' : 'failed',
    active_progress_surface: 'reinstall',
    phase: needsConfirmation ? 'confirmation' : journal.phase,
    title: 'Reinstall Redeven',
    title_key: 'environmentAction.reinstallRedeven',
    detail: needsConfirmation
      ? 'Review the deletion list and confirm before Redeven is reinstalled.'
      : 'Desktop will revalidate the confirmed target and continue the interrupted reinstall.',
    detail_key: needsConfirmation ? 'confirm.reinstallTargetDescription' : 'progress.reinstallCheckingDetail',
    step_progress: reinstallTargetStepProgress(
      needsConfirmation ? 'confirmation' : journal.phase,
      needsConfirmation ? 'running' : 'failed',
    ),
    reinstall_preview: preview,
    cancelable: false,
    failure: needsConfirmation ? undefined : desktopOperationFailurePresentation({
      code: 'operation_failed',
      title: 'Reinstall requires attention',
      titleKey: 'confirm.reinstallFailedTitle',
      summary: 'Desktop will revalidate the confirmed target and continue the interrupted reinstall.',
      summaryKey: 'progress.reinstallCheckingDetail',
    }),
    next_actions: needsConfirmation
      ? [reinstallConfirmationAction(preview)]
      : [{
          kind: 'reinstall_target',
          environment_id: journal.environment_id,
          preflight_id: journal.preflight_id,
          operation_key: preview.operation_key,
          mode: preview.mode,
          label: 'Continue',
          label_key: 'environmentAction.continue',
        }],
  });
  retireSupersededEnvironmentOperations(preview.affected_environment_ids, operation.operation_key);
  return operation;
}

async function previewReinstallTargetFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'preview_reinstall_target' }>,
): Promise<DesktopLauncherActionResult> {
  const persistedJournal = currentReinstallTargetJournalForEnvironment(
    await reinstallTargetCoordinator().readPersistedJournals(),
    request.environment_id,
  );
  let persistedTargetMatches = false;
  if (
    persistedJournal
    && persistedJournal.phase !== 'confirmation'
    && await reinstallRecoveryRequiredForEnvironment(request.environment_id)
  ) {
    persistedTargetMatches = await reinstallTargetCoordinator()
      .validatePersistedJournalTarget(persistedJournal)
      .then(() => true, () => false);
  }
  if (persistedJournal && persistedTargetMatches) {
    const existing = launcherOperations.get(persistedJournal.preview.operation_key);
    if (
      existing?.action === 'reinstall_target'
      && (
        existing.status === 'running'
        || existing.status === 'canceling'
        || existing.status === 'cleanup_running'
      )
    ) {
      return launcherActionSuccess('reinstall_target_in_progress', {
        operationKey: existing.operation_key,
        operationStartedAtUnixMS: existing.started_at_unix_ms,
      });
    }
    const operation = existing?.action === 'reinstall_target'
      && (existing.status === 'needs_confirmation' || existing.status === 'failed')
      ? existing
      : createReinstallOperationForCurrentRequest(persistedJournal);
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess('previewed_reinstall_target', {
      operationKey: operation.operation_key,
      operationStartedAtUnixMS: operation.started_at_unix_ms,
      reinstallPreview: persistedJournal.preview,
    });
  }
  const operationKey = `reinstall-target:${crypto.randomUUID()}`;
  const operation = launcherOperations.create({
    operation_key: operationKey,
    action: 'reinstall_target',
    subject_kind: 'runtime_target',
    subject_id: request.environment_id,
    environment_id: request.environment_id,
    active_progress_surface: 'reinstall',
    phase: 'preflight',
    title: 'Reinstall Redeven',
    title_key: 'environmentAction.reinstallRedeven',
    detail: 'Review the deletion scope and confirm before Desktop connects to the target.',
    detail_key: 'confirm.reinstallTargetDescription',
    step_progress: reinstallTargetStepProgress('confirmation'),
    cancelable: false,
  });
  try {
    const preview = await reinstallTargetCoordinator().preview({
      environment_id: request.environment_id,
      operation_key: operation.operation_key,
      mode: request.mode ?? 'wipe_data',
    });
    retireSupersededEnvironmentOperations(preview.affected_environment_ids, operation.operation_key);
    launcherOperations.finish(operation.operation_key, 'needs_confirmation', {
      environment_label: preview.label,
      phase: 'confirmation',
      title: 'Reinstall Redeven',
      title_key: 'environmentAction.reinstallRedeven',
      detail: 'Review the deletion list and confirm before Redeven is reinstalled.',
      detail_key: 'confirm.reinstallTargetDescription',
      step_progress: reinstallTargetStepProgress('confirmation'),
      reinstall_preview: preview,
      next_actions: [reinstallConfirmationAction(preview)],
    });
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess('previewed_reinstall_target', {
      operationKey,
      operationStartedAtUnixMS: operation.started_at_unix_ms,
      reinstallPreview: preview,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failure = desktopFailureFromError(error, {
      code: 'operation_failed',
      title: 'Redeven Reinstall Preflight Failed',
      titleKey: 'confirm.reinstallFailedTitle',
      summary: message,
      targetLabel: request.environment_id,
    });
    launcherOperations.finish(operation.operation_key, 'failed', {
      phase: 'preflight',
      title: 'Redeven reinstall preflight failed',
      title_key: 'confirm.reinstallFailedTitle',
      detail: message,
      failure,
      step_progress: reinstallTargetStepProgress('confirmation', 'failed'),
      next_actions: [
        {
          kind: 'copy_diagnostics',
          operation_key: operationKey,
          label: 'Copy log',
          label_key: 'progress.copyLog',
        },
        {
          kind: 'dismiss',
          operation_key: operationKey,
          label: 'Dismiss',
          label_key: 'progress.dismiss',
        },
      ],
    });
    return launcherActionFailure(reinstallTargetFailureCode(error), 'environment', message, {
      environmentID: request.environment_id,
      operationKey,
      shouldRefreshSnapshot: true,
      failure,
    });
  }
}

function reinstallTargetProgressPresentation(
  phase: ReinstallTargetProgressPhase,
){
  const title = 'Reinstall Redeven';
  const title_key = 'environmentAction.reinstallRedeven' as const;
  switch (phase) {
    case 'confirmation':
      return { title, title_key, detail: 'Review the deletion list and confirm before Redeven is reinstalled.', detail_key: 'confirm.reinstallTargetDescription' as const };
    case 'direct_channel_open':
      return { title, title_key, detail: 'Desktop is opening the confirmed direct maintenance channel.', detail_key: 'progress.reinstallCheckingDetail' as const };
    case 'target_resolved':
      return { title, title_key, detail: 'Desktop confirmed the exact registered Redeven target.', detail_key: 'progress.reinstallTargetResolvedDetail' as const };
    case 'package_batch_prepared_and_verified':
      return { title, title_key, detail: 'Desktop is preparing and transferring the Runtime package.', detail_key: 'progress.reinstallPackagesPreparingDetail' as const };
    case 'redeven_process_stop_attempted':
      return { title, title_key, detail: 'Desktop attempted to stop Redeven processes owned by this target.', detail_key: 'progress.reinstallStoppingProcessesDetail' as const };
    case 'old_root_isolated_or_cleared':
      return { title, title_key, detail: 'Desktop prepared the exact target root for the fresh installation.', detail_key: 'progress.quarantiningEnvironmentDetail' as const };
    case 'runtime_installed':
      return { title, title_key, detail: 'Desktop is applying the verified Runtime package.', detail_key: 'progress.reinstallPackagesApplyingDetail' as const };
    case 'runtime_started':
      return { title, title_key, detail: 'Desktop started the fresh Runtime directly.', detail_key: 'progress.reinstallFreshStartedDetail' as const };
    case 'runtime_verified':
      return { title, title_key, detail: 'Desktop verified the new Runtime process identity.', detail_key: 'progress.verifyingFreshEnvironmentDetail' as const };
    case 'catalog_and_local_ui_verified':
      return { title, title_key, detail: 'Desktop verified the fresh Catalog and Local UI.', detail_key: 'progress.reinstallCatalogAndLocalUIVerifiedDetail' as const };
    case 'old_data_cleaned':
      return { title, title_key, detail: 'Desktop removed the isolated old Redeven root.', detail_key: 'progress.reinstallQuarantineCleanedDetail' as const };
    case 'completed':
      return { title, title_key, detail: 'Redeven reinstall completed.', detail_key: 'progress.reinstallCompletedDetail' as const };
    default:
      return { title, title_key, detail: 'Desktop is revalidating the confirmed host, container, and Redeven root.', detail_key: 'progress.reinstallCheckingDetail' as const };
  }
}

async function reinstallTargetFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'reinstall_target' }>,
): Promise<DesktopLauncherActionResult> {
  const operationKey = compact(request.operation_key) || `reinstall-target:${request.preflight_id}`;
  const existing = launcherOperations.get(operationKey);
  const candidatePreview = existing?.reinstall_preview;
  const requestedMode = request.mode ?? 'wipe_data';
  const matchingPreview =
    candidatePreview?.preflight_id === request.preflight_id
    && candidatePreview.operation_key === operationKey
    && candidatePreview.environment_id === request.environment_id
    && candidatePreview.mode === requestedMode;
  if (!existing || existing.action !== 'reinstall_target' || !candidatePreview || !matchingPreview) {
    return launcherActionFailure(
      'operation_missing',
      'environment',
      'The reinstall operation is no longer available or does not match the confirmed target.',
      {
        environmentID: request.environment_id,
        operationKey,
        shouldRefreshSnapshot: true,
      },
    );
  }
  const preview = candidatePreview;
  if (
    (existing.status === 'running' || existing.status === 'canceling' || existing.status === 'cleanup_running')
  ) {
    return launcherActionSuccess('reinstall_target_in_progress', {
      operationKey,
      operationStartedAtUnixMS: existing.started_at_unix_ms,
    });
  }
  if (existing.status === 'succeeded') {
    return launcherActionSuccess('reinstalled_target', { operationKey });
  }
  const resumableRecovery = existing.status === 'failed';
  if (
    existing.status !== 'needs_confirmation' && !resumableRecovery
  ) {
    return launcherActionFailure(
      'operation_missing',
      'environment',
      'The reinstall operation is no longer available.',
      {
        environmentID: preview.environment_id,
        operationKey,
        shouldRefreshSnapshot: true,
      },
    );
  }
  const owner = {
    action: existing.action,
    started_at_unix_ms: existing.started_at_unix_ms,
  };
  let activePhase: ReinstallTargetProgressPhase = 'confirmation';
  const finishReinstallFailure = (error: unknown): DesktopLauncherActionResult => {
    const message = error instanceof Error ? error.message : String(error);
    const retryablePreparation =
      error instanceof ReinstallTargetCoordinatorError && error.code === 'reinstall_retryable';
    const failureSource = structuredDesktopFailureSource(error);
    const failure = reinstallFailureForPhase(failureSource, activePhase, preview.environment_id);
    const recommendedMode = error instanceof ReinstallTargetCoordinatorError ? error.recommended_mode : undefined;
    const recommendedModeChange = recommendedMode && recommendedMode !== preview.mode ? recommendedMode : undefined;
    const targetReviewRequired =
      error instanceof ReinstallTargetCoordinatorError &&
      (error.code === 'preflight_expired' || error.code === 'target_changed' || recommendedModeChange !== undefined);
    const terminalStatus = targetReviewRequired ? ('needs_confirmation' as const) : ('failed' as const);
    launcherOperations.finishCurrentAttempt(operationKey, owner, terminalStatus, {
      phase: targetReviewRequired ? 'confirmation' : activePhase,
      title: targetReviewRequired ? 'Review reinstall target' : failure.title,
      title_key: targetReviewRequired
        ? 'confirm.reinstallTargetTitle'
        : (failure.title_key ?? 'confirm.reinstallFailedTitle'),
      detail: targetReviewRequired
        ? retryablePreparation
          ? message
          : 'The target changed or the confirmation expired. Review the target again.'
        : failure.summary,
      detail_key: targetReviewRequired ? 'confirm.reinstallTargetDescription' : failure.summary_key,
      step_progress: reinstallTargetStepProgress(targetReviewRequired ? 'confirmation' : activePhase, 'failed'),
      failure,
      next_actions: [
        {
          ...(recommendedModeChange
            ? {
                kind: 'retry' as const,
                operation_key: operationKey,
                label: 'Erase data and reinstall Redeven',
                label_key: 'environmentAction.reinstallRedevenWipeData' as const,
                retry_action: {
                  kind: 'preview_reinstall_target' as const,
                  environment_id: preview.environment_id,
                  mode: recommendedModeChange,
                },
              }
            : retryablePreparation
              ? {
                  kind: 'reinstall_target' as const,
                  environment_id: preview.environment_id,
                  preflight_id: preview.preflight_id,
                  operation_key: operationKey,
                  label: 'Reinstall Redeven',
                  label_key: 'environmentAction.reinstallRedeven' as const,
                  mode: preview.mode,
                }
              : targetReviewRequired
                ? {
                    kind: 'retry' as const,
                    operation_key: operationKey,
                    label: 'Review target',
                    label_key: 'common.retry' as const,
                    retry_action: {
                      kind: 'preview_reinstall_target',
                      environment_id: preview.environment_id,
                      mode: preview.mode,
                    },
                  }
                : {
                    kind: 'reinstall_target' as const,
                    environment_id: preview.environment_id,
                    preflight_id: preview.preflight_id,
                    operation_key: operationKey,
                    label: 'Reinstall Redeven',
                    label_key: 'environmentAction.reinstallRedeven' as const,
                    mode: preview.mode,
                  }),
        },
        {
          kind: 'copy_diagnostics',
          operation_key: operationKey,
          label: 'Copy log',
          label_key: 'progress.copyLog',
        },
      ],
    });
    return launcherActionFailure(reinstallTargetFailureCode(error), 'environment', message, {
      environmentID: preview.environment_id,
      operationKey,
      shouldRefreshSnapshot: true,
      failure,
    });
  };
  try {
    const descriptor = await resolveDirectReinstallTarget(preview.environment_id);
    const targetKey = runtimeLifecycleTargetKey(descriptor.host_access, descriptor.placement);
    return await runtimeLifecycleCoordinator.run({
      target_key: targetKey,
      intent: 'reinstall',
      fingerprint: runtimeLifecycleFingerprint({
        host_access: descriptor.host_access,
        placement: descriptor.placement,
        mode: preview.mode,
        preflight_id: preview.preflight_id,
      }),
      operation_key: operationKey,
      timeout_ms: REINSTALL_OPERATION_TIMEOUT_MS,
      execute: async (signal) => {
        try {
          const operation = launcherOperations.update(operationKey, {
            status: 'running',
            phase: 'confirmation',
            title: 'Reinstall Redeven',
            title_key: 'environmentAction.reinstallRedeven',
            detail: 'Desktop is connecting to the confirmed target and preparing the Runtime package.',
            detail_key: 'progress.reinstallCheckingDetail',
            step_progress: reinstallTargetStepProgress('confirmation'),
            cancelable: false,
            failure: undefined,
            next_actions: undefined,
          });
          if (!operation) {
            throw new Error('The reinstall operation is no longer available.');
          }
          const completedJournal = await reinstallTargetCoordinator().execute(
            preview.preflight_id,
            operationKey,
            (phase, detailKey, tasks) => {
              activePhase = phase;
              const presentation = reinstallTargetProgressPresentation(phase);
              launcherOperations.updateCurrentAttempt(operationKey, owner, {
                phase,
                title: presentation.title,
                title_key: presentation.title_key,
                detail: presentation.detail,
                detail_key: (detailKey as Parameters<typeof reinstallTargetStepProgress>[2]) ?? presentation.detail_key,
                step_progress: reinstallTargetStepProgress(
                  phase,
                  'running',
                  detailKey as Parameters<typeof reinstallTargetStepProgress>[2],
                  tasks,
                ),
                cancelable: false,
              });
            },
            signal,
          );
          await convergeLauncherStateAfterSuccessfulReinstall(operationKey, completedJournal.affected_environment_ids);
          launcherOperations.finishCurrentAttempt(operationKey, owner, 'succeeded', {
            phase: 'completed',
            title: 'Reinstall Redeven',
            title_key: 'environmentAction.reinstallRedeven',
            detail: 'Redeven reinstall completed.',
            detail_key: 'progress.reinstallCompletedDetail',
            step_progress: reinstallTargetStepProgress('completed', 'succeeded'),
          });
          scheduleCurrentLauncherOperationRemoval(operationKey, owner);
          broadcastDesktopWelcomeSnapshots();
          return launcherActionSuccess('reinstalled_target', { operationKey });
        } catch (error) {
          return finishReinstallFailure(error);
        }
      },
    });
  } catch (error) {
    const conflict = launcherActionFailureFromRuntimeLifecycleError(error, {
      scope: 'environment',
      environmentID: preview.environment_id,
    });
    if (conflict) {
      removeLauncherOperation(operationKey);
      return conflict;
    }
    return finishReinstallFailure(error);
  }
}

async function deleteGatewayFromLauncher(gatewayID: string): Promise<GatewayRecord | null> {
  const existing = await gatewayStore().get(gatewayID);
  for (const record of [...sessionsByKey.values()]) {
    if (record.target.kind === 'gateway_environment' && record.target.connection_id === gatewayID) {
      await finalizeSessionClosure(record.session_key);
    }
  }
  for (const key of gatewayAccessResults.keys()) {
    if ((JSON.parse(key) as string[])[0] === gatewayID) gatewayAccessResults.delete(key);
  }
  if (existing?.trust_profile) {
    await gatewaySecretStore().deleteSecret(existing.trust_profile.paired_client_private_key_ref);
  }
  const passwordRef = existing ? gatewayRecordSSHPasswordRef(existing) : '';
  if (passwordRef) {
    await gatewaySecretStore().deleteSecret(passwordRef);
  }
  if (existing) {
    await gatewayLifecycleManager().clear(existing);
  }
  return gatewayStore().delete(gatewayID);
}

function reserveDesktopWelcomeSnapshotGeneration(): number {
  return desktopWelcomeSnapshotOrder.reserveGeneration();
}

function stampDesktopWelcomeSnapshot(
  snapshot: DesktopWelcomeSnapshot,
  snapshotGeneration = reserveDesktopWelcomeSnapshotGeneration(),
): DesktopWelcomeSnapshot {
  return desktopWelcomeSnapshotOrder.stamp(snapshot, snapshotGeneration);
}

function shouldEmitDesktopWelcomeSnapshotGeneration(snapshotGeneration: number): boolean {
  return desktopWelcomeSnapshotOrder.shouldEmitGeneration(snapshotGeneration);
}

async function buildStampedDesktopWelcomeSnapshot(kind: DesktopUtilityWindowKind): Promise<DesktopWelcomeSnapshot> {
  const snapshotGeneration = reserveDesktopWelcomeSnapshotGeneration();
  return stampDesktopWelcomeSnapshot(
    await buildCurrentDesktopWelcomeSnapshot(kind),
    snapshotGeneration,
  );
}

function liveUtilityWindow(kind: DesktopUtilityWindowKind): BrowserWindow | null {
  const windowRecord = utilityWindows.get(kind) ?? null;
  const win = liveTrackedBrowserWindow(windowRecord);
  if (!windowRecord || !win) {
    if (windowRecord) {
      utilityWindowKindByWebContentsID.delete(windowRecord.webContentsID);
    }
    utilityWindows.delete(kind);
    return null;
  }
  return win;
}

function liveSession(sessionKey: DesktopSessionKey): DesktopSessionRecord | null {
  const sessionRecord = sessionsByKey.get(sessionKey) ?? null;
  if (!sessionRecord || !liveTrackedBrowserWindow(sessionRecord.root_window) || sessionRecord.lifecycle === 'closing') {
    return null;
  }
  return sessionRecord;
}

function liveGatewayEnvironmentSessions(gatewayID: string, gatewayEnvID: string): readonly DesktopSessionRecord[] {
  const cleanGatewayID = compact(gatewayID);
  const cleanGatewayEnvID = compact(gatewayEnvID);
  if (cleanGatewayID === '' || cleanGatewayEnvID === '') {
    return [];
  }
  const matches: DesktopSessionRecord[] = [];
  for (const sessionRecord of sessionsByKey.values()) {
    if (
      sessionRecord.target.kind === 'gateway_environment'
      && sessionRecord.target.connection_id === cleanGatewayID
      && sessionRecord.target.gateway_env_id === cleanGatewayEnvID
    ) {
      const live = liveSession(sessionRecord.session_key);
      if (live) {
        matches.push(live);
      }
    }
  }
  return matches;
}

type RuntimeLifecycleWindowOperation = 'start' | 'stop' | 'restart' | 'update';

type RuntimeLifecycleSessionScope = Readonly<
  | { kind: 'runtime_target'; target_key: string }
  | { kind: 'session_key'; session_key: DesktopSessionKey }
  | { kind: 'session_target'; target: DesktopSessionTarget }
  | { kind: 'gateway_environment'; connection_id: string; gateway_env_id: string }
>;

const runtimeLifecycleGenerationByIdentity = new Map<string, number>();

function runtimeLifecycleIdentityKey(parts: readonly string[]): string {
  return JSON.stringify(parts.map((part) => compact(part)));
}

function runtimeLifecycleIdentityKeysForTarget(target: DesktopSessionTarget): readonly string[] {
  const keys = [runtimeLifecycleIdentityKey(['session', target.session_key])];
  switch (target.kind) {
    case 'local_environment':
      keys.push(runtimeLifecycleIdentityKey(['local_environment', target.environment_id]));
      if (target.cloud_origin && target.cloud_id && target.env_public_id) {
        keys.push(runtimeLifecycleIdentityKey([
          'provider_environment',
          target.cloud_origin,
          target.cloud_id,
          target.env_public_id,
        ]));
      }
      break;
    case 'external_local_ui':
      keys.push(runtimeLifecycleIdentityKey(['external_local_ui', target.environment_id]));
      break;
    case 'gateway_environment':
      keys.push(runtimeLifecycleIdentityKey(['gateway_environment', target.connection_id, target.gateway_env_id]));
      break;
    case 'ssh_environment':
      break;
  }
  return keys;
}

function runtimeLifecycleIdentityKeysForScope(scope: RuntimeLifecycleSessionScope): readonly string[] {
  switch (scope.kind) {
    case 'runtime_target': return [runtimeLifecycleIdentityKey(['runtime_target', scope.target_key])];
    case 'session_key':
      return [runtimeLifecycleIdentityKey(['session', scope.session_key])];
    case 'session_target':
      return runtimeLifecycleIdentityKeysForTarget(scope.target);
    case 'gateway_environment':
      return [runtimeLifecycleIdentityKey(['gateway_environment', scope.connection_id, scope.gateway_env_id])];
  }
}

function runtimeLifecycleGenerationSnapshot(identityKeys: readonly string[]): string {
  return [...new Set(identityKeys)]
    .sort()
    .map((identityKey) => `${identityKey}:${runtimeLifecycleGenerationByIdentity.get(identityKey) ?? 0}`)
    .join('|');
}

function runtimeLifecycleGenerationSnapshotForTarget(target: DesktopSessionTarget): string {
  return runtimeLifecycleGenerationSnapshot(runtimeLifecycleIdentityKeysForTarget(target));
}

function markRuntimeLifecycleAccepted(scope: RuntimeLifecycleSessionScope): void {
  for (const identityKey of new Set(runtimeLifecycleIdentityKeysForScope(scope))) {
    runtimeLifecycleGenerationByIdentity.set(
      identityKey,
      (runtimeLifecycleGenerationByIdentity.get(identityKey) ?? 0) + 1,
    );
  }
}

function runtimeLifecycleSessionMatchesScope(
  sessionRecord: DesktopSessionRecord,
  scope: RuntimeLifecycleSessionScope,
): boolean {
  switch (scope.kind) {
    case 'runtime_target': return runtimeSessionMatchesTarget(sessionRecord, scope.target_key);
    case 'session_key':
      return sessionRecord.session_key === scope.session_key;
    case 'session_target':
      return desktopSessionTargetsReferToSameEnvironment(sessionRecord.target, scope.target);
    case 'gateway_environment':
      return sessionRecord.target.kind === 'gateway_environment'
        && sessionRecord.target.connection_id === compact(scope.connection_id)
        && sessionRecord.target.gateway_env_id === compact(scope.gateway_env_id);
  }
}

function runtimeLifecycleScopeMatchesLauncherOpen(
  snapshot: DesktopLauncherOperationSnapshot,
  scope: RuntimeLifecycleSessionScope,
): boolean {
  if (
    !snapshot.open_progress
    || (snapshot.status !== 'running' && snapshot.status !== 'canceling')
  ) {
    return false;
  }
  const targetID = compact(snapshot.open_progress.target_id);
  const environmentID = compact(snapshot.environment_id ?? snapshot.open_progress.environment_id);
  switch (scope.kind) {
    case 'runtime_target': return runtimeLifecycleCoordinator.operationOwner(snapshot.operation_key)?.target_key === scope.target_key;
    case 'session_key':
      return targetID === scope.session_key
        || compact(snapshot.subject_id) === scope.session_key
        || snapshot.operation_key.startsWith(`${scope.session_key}:open`);
    case 'gateway_environment': {
      const gatewayTargetID = `gateway:${encodeURIComponent(compact(scope.connection_id))}:env:${encodeURIComponent(compact(scope.gateway_env_id))}`;
      return targetID === gatewayTargetID || targetID.startsWith(`${gatewayTargetID}:session:`);
    }
    case 'session_target':
      if (targetID === scope.target.session_key || compact(snapshot.subject_id) === scope.target.session_key) {
        return true;
      }
      switch (scope.target.kind) {
        case 'local_environment':
          return environmentID === compact(scope.target.environment_id) || (
            !!scope.target.cloud_origin
            && !!scope.target.env_public_id
            && environmentID === desktopCloudEnvironmentID(
              scope.target.cloud_origin,
              scope.target.env_public_id,
            )
          );
        case 'external_local_ui':
          return environmentID === compact(scope.target.environment_id);
        case 'ssh_environment':
          return targetID === scope.target.session_key;
        case 'wsl_environment':
          return targetID === scope.target.session_key;
        case 'gateway_environment': {
          const gatewayTargetID = `gateway:${encodeURIComponent(scope.target.connection_id)}:env:${encodeURIComponent(scope.target.gateway_env_id)}`;
          return targetID === gatewayTargetID || targetID.startsWith(`${gatewayTargetID}:session:`);
        }
      }
  }
}

function cancelLauncherOpensForRuntimeLifecycle(
  scope: RuntimeLifecycleSessionScope,
  preservedOperationKey?: string,
): void {
  for (const snapshot of launcherOperations.operations()) {
    if (
      snapshot.operation_key !== preservedOperationKey
      && runtimeLifecycleScopeMatchesLauncherOpen(snapshot, scope)
    ) {
      launcherOperations.cancel(
        snapshot.operation_key,
        'Desktop is canceling this Environment Open because Runtime maintenance has started.',
      );
    }
  }
}

async function closeEnvironmentSessionsForRuntimeLifecycle(input: Readonly<{
  operation: RuntimeLifecycleWindowOperation;
  scope: RuntimeLifecycleSessionScope;
  preserved_open_operation_key?: string;
}>): Promise<void> {
  markRuntimeLifecycleAccepted(input.scope);
  cancelLauncherOpensForRuntimeLifecycle(input.scope, input.preserved_open_operation_key);
  for (const pending of runtimeRestartWindows.values()) {
    if (!runtimeLifecycleSessionMatchesScope(pending.previous, input.scope)) continue;
    pending.handoff.dispose();
    runtimeRestartWindows.delete(pending.previous.root_window.webContentsID);
    liveTrackedBrowserWindow(pending.previous.root_window)?.destroy();
  }
  const closeMatchingSessions = async (): Promise<void> => {
    const sessionKeys = [...sessionsByKey.values()]
      .filter((sessionRecord) => !sessionRecord.closing && runtimeLifecycleSessionMatchesScope(sessionRecord, input.scope))
      .map((sessionRecord) => sessionRecord.session_key);
    for (const sessionKey of sessionKeys) {
      await finalizeSessionClosure(sessionKey, {
        reason: `runtime_${input.operation}`,
      });
    }
  };
  await closeMatchingSessions();
  await Promise.resolve();
  await closeMatchingSessions();
}

function currentRuntimeRestartWindow(pending: RuntimeRestartWindow): boolean {
  return runtimeRestartWindows.get(pending.previous.root_window.webContentsID) === pending
    && !!liveTrackedBrowserWindow(pending.previous.root_window);
}

async function showRuntimeRestartStatus(
  pending: RuntimeRestartWindow,
  stage: 'restarting' | 'restoring' | 'failed',
): Promise<void> {
  if (!currentRuntimeRestartWindow(pending)) return;
  const win = pending.previous.root_window.browserWindow;
  pending.statusURL = sessionRestartDocumentURL({
    label: pending.previous.target.label, stage,
    locale: desktopLanguageState().getSnapshot().resolved_locale,
    theme: desktopThemeState().getSnapshot(),
  });
  await win.loadURL(pending.statusURL);
}

async function prepareRuntimeRestartWindows(input: Readonly<{
  targetKey: string;
  environmentID: string;
  hostAccess: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
  operationKey: string;
  signal: AbortSignal;
}>): Promise<void> {
  const scope = { kind: 'runtime_target', target_key: input.targetKey } as const;
  const records = [...sessionsByKey.values()].filter(record => !record.closing && runtimeSessionMatchesTarget(record, input.targetKey));
  // Unsupported pages must fail before either navigation or Runtime mutation.
  if (records.some(record => !record.restart_capable)) {
    throw new Error('An open Env App cannot preserve its workspace for restart. Let it finish loading or close it before restarting.');
  }
  const prepared: RuntimeRestartWindow[] = [];
  try {
    for (const record of records) {
      const pending: RuntimeRestartWindow = {
        previous: record, handoff: new RuntimeSessionHandoff(record.document_generation),
        targetKey: input.targetKey, environmentID: input.environmentID, hostAccess: input.hostAccess,
        placement: input.placement, operationKey: input.operationKey, statusURL: '', detached: false,
      };
      runtimeRestartWindows.set(record.root_window.webContentsID, pending);
      prepared.push(pending);
      await pending.handoff.prepare(() => record.root_window.browserWindow.webContents.send(SESSION_RESTART_PREPARE, pending.handoff.ticket), input.signal);
    }
    input.signal.throwIfAborted();
  } catch (error) {
    for (const pending of prepared) {
      if (currentRuntimeRestartWindow(pending)) {
        pending.previous.root_window.browserWindow.webContents.send(SESSION_RESTART_CANCEL, pending.handoff.ticket);
        runtimeRestartWindows.delete(pending.previous.root_window.webContentsID);
      }
      pending.handoff.dispose();
    }
    throw error;
  }
  markRuntimeLifecycleAccepted(scope);
  cancelLauncherOpensForRuntimeLifecycle(scope, input.operationKey);
  for (const pending of runtimeRestartWindows.values()) {
    if (pending.targetKey !== input.targetKey) continue;
    pending.operationKey = input.operationKey;
    // Navigation retires the old document and its reconnect scheduler. Session
    // disposal then releases all authority before the Runtime can be stopped.
    pending.detached = true;
    await showRuntimeRestartStatus(pending, 'restarting');
    await finalizeSessionClosure(pending.previous.session_key, {
      expectedSession: pending.previous, preserveRoot: true, reason: 'runtime_restart',
    });
  }
}

async function restoreRuntimeRestartWindow(pending: RuntimeRestartWindow, signal: AbortSignal): Promise<void> {
  if (!currentRuntimeRestartWindow(pending)) return;
  let lease: RuntimePlacementBridgeLease | undefined;
  let opened: DesktopSessionRecord | undefined;
  const assertCurrent = (): void => {
    signal.throwIfAborted();
    if (!currentRuntimeRestartWindow(pending)) throw new Error('The Env App window was closed during restart.');
  };
  try {
    assertCurrent();
    await showRuntimeRestartStatus(pending, 'restoring');
    const preferences = await loadDesktopPreferencesCached();
    const localEnvironment = findLocalEnvironmentByID(preferences, pending.environmentID);
    const savedTarget = preferences.saved_runtime_targets.find(target => target.id === pending.environmentID);
    if (!localEnvironment && !savedTarget) throw new Error('The registered Runtime target is no longer available.');
    const hostAccess = localEnvironment ? { kind: 'local_host' as const } : savedTarget!.host_access;
    const placement = localEnvironment ? localHostRuntimeLifecyclePlacement(localEnvironment) : savedTarget!.placement;
    if (runtimeLifecycleTargetKey(hostAccess, placement) !== pending.targetKey) throw new Error('The registered Runtime target changed during restart.');
    let startup: StartupReport;
    let runtimeHandle: DesktopSessionRuntimeHandle;
    if (hostAccess.kind === 'local_host' && placement.kind === 'host_process') {
      const environment = findLocalEnvironmentByID(preferences, pending.environmentID);
      if (!environment) throw new Error('The Local Environment is no longer registered.');
      const record = await attachLocalEnvironmentRuntime(environment);
      if (!record || !runtimeServiceIsOpenable(record.startup.runtime_service)) throw new Error('The Runtime is not ready. Start it from Connection Center, then reopen this environment.');
      startup = record.startup;
      runtimeHandle = record.runtime_handle;
    } else {
      const targetID = desktopRuntimeTargetID(hostAccess, placement, pending.environmentID);
      const ready = savedRuntimePlacementReadyRecord(targetID, pending.environmentID, pending.previous.target.label, hostAccess, placement);
      if (!ready) throw new Error('The Runtime has no verified ready record. Refresh its status in Connection Center.');
      lease = await acquireRuntimePlacementBridgeForReadyRecord(ready, pending.operationKey, signal);
      const readiness = await probeLocalRuntimeBridgeStartup(lease.record.startup, {
        timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS, signal, shellCacheScope: targetID,
      });
      if (!readiness.ok || !runtimeServiceIsOpenable(readiness.value.runtime_service)) throw new Error('Desktop could not verify the restarted Runtime connection.');
      assertRuntimePlacementProcessIdentity(ready, readiness.value);
      await prepareDesktopModels(lease);
      startup = { ...lease.record.startup, ...readiness.value,
        local_ui_url: lease.record.startup.local_ui_url, local_ui_urls: lease.record.startup.local_ui_urls,
        runtime_control: lease.record.startup.runtime_control };
      runtimeHandle = lease.record.runtime_handle;
    }
    assertCurrent();
    opened = await createSessionRecord(pending.previous.target, startup, {
      runtimeTargetKey: pending.targetKey, runtimeHandle, attached: true,
      transportRecovery: lease?.record.session, reuseSessionWindow: pending.previous,
      restartHandoff: pending.handoff,
    });
    if (lease) {
      lease.attachSession(opened.session_key);
      opened.bridge_lease = lease;
    }
    const cancel = () => { void failOpeningSession(opened!, 'Desktop canceled workspace restoration.'); };
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    try { await waitForSessionInitialLoad(opened); }
    finally { signal.removeEventListener('abort', cancel); }
  } catch (error) {
    if (opened) await finalizeSessionClosure(opened.session_key, { expectedSession: opened, preserveRoot: true });
    await lease?.release();
    if (!currentRuntimeRestartWindow(pending)) return;
    await showRuntimeRestartStatus(pending, 'failed');
    throw error;
  }
}

function assertRuntimePlacementProcessIdentity(ready: RuntimePlacementReadyRecord, startup: StartupReport): void {
  if (!ready.runtime_pid || !ready.runtime_started_at_unix_ms
    || ready.runtime_pid !== startup.pid || ready.runtime_started_at_unix_ms !== startup.started_at_unix_ms) {
    throw new Error('The Runtime process changed after Desktop verified it. Refresh its status before reopening.');
  }
}

async function reopenRuntimeRestartWindow(pending: RuntimeRestartWindow): Promise<void> {
  if (!currentRuntimeRestartWindow(pending)) return;
  try {
    await runtimeLifecycleCoordinator.runOpen({
      target_key: pending.targetKey, operation_key: `${pending.previous.session_key}:restore`,
      fingerprint: runtimeLifecycleFingerprint({ operation: 'restore', ticket: pending.handoff.ticket }),
      execute: signal => restoreRuntimeRestartWindow(pending, signal),
    });
  } catch (error) {
    // Admission failures leave the existing status document in place. The
    // admitted restore path already presents its own recoverable failure.
    console.warn('[redeven:desktop-session] workspace restore failed', error instanceof Error ? error.message : String(error));
  }
}

async function handoffSessionToRuntimeLifecycle(input: Readonly<{
  operation: Exclude<RuntimeLifecycleWindowOperation, 'stop'>;
  sessionTarget: DesktopSessionTarget;
}>): Promise<void> {
  await openDesktopWelcomeWindow({
    entryReason: 'switch_environment',
    selectedEnvironmentID: input.sessionTarget.environment_id,
    stealAppFocus: true,
  });
  await closeEnvironmentSessionsForRuntimeLifecycle({
    operation: input.operation,
    scope: { kind: 'session_target', target: input.sessionTarget },
  });
}

function focusUtilityWindow(kind: DesktopUtilityWindowKind, options?: Readonly<{ stealAppFocus?: boolean }>): boolean {
  const win = liveUtilityWindow(kind);
  if (!win) {
    return false;
  }
  presentAppWindow(win, options);
  return true;
}

function focusEnvironmentSession(sessionKey: DesktopSessionKey, options?: Readonly<{ stealAppFocus?: boolean }>): boolean {
  const sessionRecord = liveSession(sessionKey);
  if (!sessionRecord || sessionRecord.lifecycle !== 'open') {
    return false;
  }
  const rootWindow = liveTrackedBrowserWindow(sessionRecord.root_window);
  if (!rootWindow) {
    return false;
  }
  lastFocusedSessionKey = sessionKey;
  presentAppWindow(rootWindow, options);
  return true;
}

async function emitDesktopWelcomeSnapshot(kind: DesktopUtilityWindowKind): Promise<void> {
  const win = liveUtilityWindow(kind);
  if (!win || win.webContents.isDestroyed()) {
    return;
  }
  const snapshotGeneration = reserveDesktopWelcomeSnapshotGeneration();
  const snapshot = await buildCurrentDesktopWelcomeSnapshot(kind);
  if (!shouldEmitDesktopWelcomeSnapshotGeneration(snapshotGeneration)) {
    return;
  }
  win.webContents.send(
    DESKTOP_LAUNCHER_SNAPSHOT_UPDATED_CHANNEL,
    stampDesktopWelcomeSnapshot(snapshot, snapshotGeneration),
  );
}

function broadcastDesktopWelcomeSnapshots(): void {
  for (const kind of UTILITY_WINDOW_KINDS) {
    void emitDesktopWelcomeSnapshot(kind);
  }
}

function handleLauncherOperationChange(snapshot: DesktopLauncherOperationSnapshot): void {
  const persistedProgress: DesktopLauncherActionProgress = launcherOperationProgress(snapshot);
  const launcher = liveUtilityWindow('launcher');
  if (launcher && !launcher.webContents.isDestroyed()) {
    launcher.webContents.send(DESKTOP_LAUNCHER_ACTION_PROGRESS_CHANNEL, persistedProgress);
  }
  void emitDesktopWelcomeSnapshot('launcher');
}

function rebroadcastLauncherOperationProgress(snapshot: DesktopLauncherOperationSnapshot | null | undefined): void {
  if (!snapshot) {
    return;
  }
  handleLauncherOperationChange(snapshot);
}

function launcherOperationIsActive(snapshot: DesktopLauncherOperationSnapshot | null): boolean {
  return snapshot?.status === 'running'
    || snapshot?.status === 'canceling'
    || snapshot?.status === 'cleanup_running';
}

function scheduleLauncherOperationRemoval(operationKey: string, delayMs = 4_000): void {
  const cleanOperationKey = compact(operationKey);
  if (cleanOperationKey === '') {
    return;
  }
  const snapshot = launcherOperations.get(cleanOperationKey);
  if (
    snapshot?.status === 'failed'
    || snapshot?.status === 'cleanup_failed'
    || snapshot?.status === 'needs_confirmation'
  ) {
    return;
  }
  const existingTimer = launcherOperationRemovalTimers.get(cleanOperationKey);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }
  const startedAtUnixMs = snapshot?.started_at_unix_ms;
  const timer = setTimeout(() => {
    launcherOperationRemovalTimers.delete(cleanOperationKey);
    const current = launcherOperations.get(cleanOperationKey);
    if (startedAtUnixMs !== undefined && current?.started_at_unix_ms !== startedAtUnixMs) {
      return;
    }
    removeLauncherOperation(cleanOperationKey);
    void emitDesktopWelcomeSnapshot('launcher');
  }, delayMs);
  launcherOperationRemovalTimers.set(cleanOperationKey, timer);
}

function removeLauncherOperation(operationKey: string): void {
  const cleanOperationKey = compact(operationKey);
  if (cleanOperationKey === '') {
    return;
  }
  const existingTimer = launcherOperationRemovalTimers.get(cleanOperationKey);
  if (existingTimer) {
    clearTimeout(existingTimer);
    launcherOperationRemovalTimers.delete(cleanOperationKey);
  }
  clearRuntimeLifecycleWorkflow(cleanOperationKey);
  launcherOperations.remove(cleanOperationKey);
}

function launcherOperationMatchesAttempt(
  snapshot: DesktopLauncherOperationSnapshot | null,
  owner: LauncherOperationAttemptIdentity,
): snapshot is DesktopLauncherOperationSnapshot {
  return !!snapshot
    && snapshot.action === owner.action
    && snapshot.started_at_unix_ms === owner.started_at_unix_ms;
}

function scheduleCurrentLauncherOperationRemoval(
  operationKey: string,
  owner: LauncherOperationAttemptIdentity,
  delayMs = 4_000,
): void {
  const snapshot = launcherOperations.get(operationKey);
  if (!launcherOperationMatchesAttempt(snapshot, owner)) {
    return;
  }
  if (
    snapshot.status === 'failed'
    || snapshot.status === 'cleanup_failed'
    || snapshot.status === 'needs_confirmation'
  ) {
    return;
  }
  const cleanOperationKey = compact(operationKey);
  if (cleanOperationKey === '') {
    return;
  }
  const existingTimer = launcherOperationRemovalTimers.get(cleanOperationKey);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }
  const timer = setTimeout(() => {
    launcherOperationRemovalTimers.delete(cleanOperationKey);
    const current = launcherOperations.get(cleanOperationKey);
    if (!launcherOperationMatchesAttempt(current, owner)) {
      return;
    }
    if (
      current.status === 'failed'
      || current.status === 'cleanup_failed'
      || current.status === 'needs_confirmation'
    ) {
      return;
    }
    removeLauncherOperation(cleanOperationKey);
    void emitDesktopWelcomeSnapshot('launcher');
  }, delayMs);
  launcherOperationRemovalTimers.set(cleanOperationKey, timer);
}

function setLauncherViewState(options: OpenDesktopWelcomeOptions = {}): DesktopUtilityWindowState {
  const current = currentUtilityWindowState('launcher');
  const nextState: DesktopUtilityWindowState = {
    surface: options.surface ?? 'connect_environment',
    entryReason: options.entryReason ?? (openSessionSummaries().length > 0 ? 'switch_environment' : 'app_launch'),
    issue: options.issue === undefined ? current.issue : options.issue,
    selectedEnvironmentID: options.selectedEnvironmentID ?? current.selectedEnvironmentID,
    navigationRevision: current.navigationRevision + 1,
    flowerSettingsFocusRevision: options.focusFlowerSettings
      ? current.flowerSettingsFocusRevision + 1
      : current.flowerSettingsFocusRevision,
  };
  setUtilityWindowState('launcher', nextState);
  return nextState;
}

function resetLauncherIssueState(): void {
  setUtilityWindowState('launcher', {
    ...currentUtilityWindowState('launcher'),
    entryReason: openSessionSummaries().length > 0 ? 'switch_environment' : 'app_launch',
    issue: null,
  });
}

function recordWindowLifecycle(
  diagnostics: DesktopDiagnosticsRecorder | null | undefined,
  kind: string,
  message: string,
  detail?: Record<string, unknown>,
): void {
  if (!diagnostics) {
    return;
  }
  void diagnostics.recordLifecycle(kind, message, detail);
}

function windowSurfaceForRole(role: CreateBrowserWindowArgs['role']): DesktopWindowSurface {
  return role === 'launcher' ? 'utility' : 'session';
}

let recordDevStartup: ReturnType<typeof devStartupTiming>;

function createBrowserWindow(args: CreateBrowserWindowArgs): DesktopTrackedWindow {
  const spec = resolveDesktopWindowSpec(args.targetURL, Boolean(args.parent));
  const attachToParent = Boolean(args.parent) && spec.attachToParent !== false;
  const actualParent = attachToParent ? args.parent : undefined;
  const surface = windowSurfaceForRole(args.role);
  const preloadPath = args.preload === 'none'
    ? ''
    : args.preload === 'web_service_browser'
      ? resolveWebServiceBrowserPreloadPath({ appPath: app.getAppPath() })
      : surface === 'utility'
        ? resolveUtilityPreloadPath({ appPath: app.getAppPath() })
        : resolveSessionPreloadPath({ appPath: app.getAppPath() });
  const usesDesktopChrome = args.chrome !== 'native';
  const themeSnapshot = desktopThemeState().getSnapshot();
  const restoredState = desktopStateStore().getWindowState(args.stateKey);
  const restoredBounds = restoreBrowserWindowBounds(spec, desktopStateStore(), args.stateKey);
  const restoredPosition = restoredBounds.x === undefined || restoredBounds.y === undefined
    ? {}
    : { x: restoredBounds.x, y: restoredBounds.y };
  const win = new BrowserWindow({
    ...restoredPosition,
    width: restoredBounds.width,
    height: restoredBounds.height,
    minWidth: spec.minWidth,
    minHeight: spec.minHeight,
    show: false,
    title: spec.title,
    ...(usesDesktopChrome
      ? buildDesktopWindowChromeOptions(process.platform, themeSnapshot.window)
      : { backgroundColor: themeSnapshot.window.backgroundColor }),
    parent: actualParent,
    webPreferences: {
      ...(preloadPath ? { preload: preloadPath } : {}),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
      ...(compact(args.sessionPartition) ? { partition: compact(args.sessionPartition) } : {}),
    },
  });
  const trackedWindow = trackBrowserWindow(win);
  attachDesktopEditContextMenu(win, () => desktopLanguageState().getSnapshot().resolved_locale, {
    actions: args.role === 'web_service_child' ? undefined : params => ownedWindowAskMenuItems(win.webContents, params),
  });

  if (usesDesktopChrome) {
    desktopThemeState().registerWindow(win);
    desktopLanguageState().registerWindow(win, {
      titleForSnapshot: args.role === 'launcher'
        ? (snapshot) => createDesktopI18n(snapshot.resolved_locale).t('desktop.title')
        : false,
    });
  }
  const disposeWindowChromeBroadcast = usesDesktopChrome
    ? attachDesktopWindowChromeBroadcast(win, process.platform)
    : () => {};
  applyRestoredWindowState(win, restoredState);
  registerWindowStatePersistence(win, args.stateKey);
  recordWindowLifecycle(args.diagnostics, 'window_created', 'browser window created', {
    role: args.role,
    surface,
  });
  const windowLifecycleContext = (): Record<string, unknown> => buildWindowLifecycleContext({
    role: args.role,
    surface,
    stateKey: args.stateKey,
    targetURL: args.targetURL,
    preloadPath,
    webContents: win.webContents,
  });

  if (args.onWindowOpen) {
    win.webContents.setWindowOpenHandler(({ url, frameName }) => {
      args.onWindowOpen?.(url, win, frameName);
      return { action: 'deny' };
    });
  }
  if (args.onWillNavigate) {
    win.webContents.on('will-navigate', (event, url) => {
      args.onWillNavigate?.(url, event);
    });
  }

  win.webContents.on('did-start-loading', () => {
    recordWindowLifecycle(args.diagnostics, 'loading_started', 'browser window started loading', { role: args.role });
  });
  win.webContents.on('did-finish-load', () => {
    recordWindowLifecycle(args.diagnostics, 'loading_finished', 'browser window finished loading', {
      role: args.role,
      url: stripSensitiveURLPayload(win.webContents.getURL()),
    });
    args.onDidFinishLoad?.(win);
  });
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    recordWindowLifecycle(args.diagnostics, 'loading_failed', errorDescription || 'browser window failed to load', {
      role: args.role,
      url: stripSensitiveURLPayload(validatedURL),
      error_code: errorCode,
      main_frame: isMainFrame,
    });
    args.onDidFailLoad?.({
      win,
      errorCode,
      errorDescription,
      validatedURL,
      isMainFrame,
    });
  });
  if (recordDevStartup && args.role === 'launcher') {
    win.once('show', () => { void recordDevStartup?.('visible'); });
  }
  win.webContents.on('console-message', (event) => {
    if (recordDevStartup && args.role === 'launcher' && event.message === '[dev-startup] launcher rendered'
      && event.frame === win.webContents.mainFrame && win.webContents.getURL() === args.targetURL) {
      void recordDevStartup('launcherRendered');
    }
    if (!shouldCaptureElectronBootstrapConsoleMessage(event)) {
      return;
    }
    recordWindowLifecycle(
      args.diagnostics,
      'electron_bootstrap_console',
      'browser window emitted Electron bootstrap console diagnostics',
      buildConsoleMessageDetail(windowLifecycleContext(), event),
    );
  });
  win.webContents.on('preload-error', (_event, failingPreloadPath, error) => {
    recordWindowLifecycle(
      args.diagnostics,
      'preload_error',
      error?.message || 'browser window preload failed',
      buildPreloadErrorDetail(windowLifecycleContext(), failingPreloadPath, error),
    );
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    recordWindowLifecycle(
      args.diagnostics,
      'render_process_gone',
      'browser window renderer process exited unexpectedly',
      buildRenderProcessGoneDetail(windowLifecycleContext(), details),
    );
  });

  if (desktopDevToolsEnabled && !args.parent) {
    win.webContents.on('did-finish-load', () => {
      if (!win.webContents.isDestroyed() && !win.webContents.isDevToolsOpened()) {
        win.webContents.openDevTools({ mode: 'detach', activate: false });
      }
    });
  }

  win.once('ready-to-show', () => {
    if (args.presentOnReadyToShow !== false) {
      presentAppWindow(win, { stealAppFocus: args.stealAppFocus });
    }
    recordWindowLifecycle(args.diagnostics, 'ready_to_show', 'browser window is ready to show', { role: args.role });
  });
  win.on('close', (event) => {
    if (confirmedFinalWindowCloseWebContentsIDs.delete(trackedWindow.webContentsID)) {
      return;
    }
    if (quitPhase !== 'idle') {
      return;
    }
    if (currentAppWindowCount() > 1) {
      return;
    }
    if (process.platform === 'darwin') {
      event.preventDefault();
      void requestFinalWindowClose(trackedWindow);
      return;
    }
    event.preventDefault();
    void requestQuit('last_window_close', win);
  });
  win.on('closed', () => {
    const closedWindow = closedWindowSnapshot(trackedWindow);
    confirmedFinalWindowCloseWebContentsIDs.delete(closedWindow.webContentsID);
    disposeWindowChromeBroadcast();
    cleanupWindowStatePersistence(win);
    recordWindowLifecycle(args.diagnostics, 'window_closed', 'browser window closed', { role: args.role });
    args.onClosed?.(closedWindow);
  });

  if (args.deferInitialLoad !== true) {
    void win.loadURL(args.targetURL);
  }
  return trackedWindow;
}

function isAllowedSessionNavigation(sessionKey: DesktopSessionKey, targetURL: string): boolean {
  const sessionRecord = sessionsByKey.get(sessionKey);
  if (!sessionRecord) {
    return false;
  }
  return isAllowedAppNavigation(targetURL, sessionRecord.allowed_base_url);
}

function openSessionChildWindow(
  sessionKey: DesktopSessionKey,
  targetURL: string,
  parent: BrowserWindow,
  frameName = '',
  focusExisting = false,
): BrowserWindow | null {
  const sessionRecord = sessionsByKey.get(sessionKey);
  if (!sessionRecord) {
    return null;
  }

  const childKey = childWindowIdentity(frameName, targetURL);
  const existing = sessionRecord.child_windows.get(childKey);
  const existingWindow = liveTrackedBrowserWindow(existing);
  if (existing && existingWindow) {
    if (!focusExisting || (frameName.startsWith('file-preview:') && new URL(targetURL).hash)) void existingWindow.loadURL(targetURL);
    presentAppWindow(existingWindow);
    return existingWindow;
  }
  if (existing) {
    sessionRecord.child_windows.delete(childKey);
    sessionKeyByWebContentsID.delete(existing.webContentsID);
  }

  const childWindow = createBrowserWindow({
    targetURL,
    parent,
    frameName,
    stateKey: sessionChildWindowStateKey(sessionKey, childKey),
    role: 'session_child',
    sessionPartition: sessionRecord.session_partition,
    diagnostics: sessionRecord.diagnostics,
    onWindowOpen: (nextURL, nextParent, nextFrameName) => {
      if (isAllowedSessionNavigation(sessionKey, nextURL)) {
        openSessionChildWindow(sessionKey, nextURL, nextParent, nextFrameName);
      } else {
        openExternal(nextURL);
      }
    },
    onWillNavigate: (nextURL, event) => {
      if (isAllowedSessionNavigation(sessionKey, nextURL)) {
        return;
      }
      event.preventDefault();
      openExternal(nextURL);
    },
    onClosed: (closedWindow) => {
      sessionRecord.child_windows.delete(childKey);
      sessionKeyByWebContentsID.delete(closedWindow.webContentsID);
    },
  });

  sessionRecord.child_windows.set(childKey, childWindow);
  sessionKeyByWebContentsID.set(childWindow.webContentsID, sessionKey);
  attachAskFlowerShortcut(childWindow.browserWindow.webContents, sessionRecord);
  return childWindow.browserWindow;
}

let nativeCodeSpaceProfiles: NativeCodeSpaceProfiles | undefined;
function codeSpaceProfiles(): NativeCodeSpaceProfiles {
  return nativeCodeSpaceProfiles ??= new NativeCodeSpaceProfiles(path.join(app.getPath('userData'), 'codespace-profiles.json'));
}

async function sessionCodeSpaceIdentity(record: DesktopSessionRecord, codeSpaceID: string): Promise<string> {
  const target = record.target;
  const account = target.kind === 'local_environment' && target.cloud_origin
    ? savedControlPlaneByIdentity(await loadDesktopPreferencesCached(), target.cloud_origin, target.cloud_id ?? '')?.account.user_public_id ?? '' : '';
  return nativeCodeSpaceIdentity(target, codeSpaceID, account);
}

async function createSessionCodeSpaceRoute(record: DesktopSessionRecord, codeSpaceID: string, signal: AbortSignal, authorization?: string) {
  const webSession = session.fromPartition(record.session_partition);
  return record.transport.kind === 'provider_remote'
    ? createRemoteNativeCodeSpaceRoute({ webSession, environmentOrigin: record.transport.baseURL, envPublicID: record.target.kind === 'local_environment' ? record.target.env_public_id ?? '' : '', codeSpaceID, authorization, signal })
    : createLocalNativeCodeSpaceRoute({ transport: record.transport, startup: record.startup, webSession, codeSpaceID, signal,
      connectionAgent: record.gateway_member_transport?.agent });
}

async function openSessionCodespaceLoadingWindow(
  sessionKey: DesktopSessionKey,
  codeSpaceID: string,
  copy: CodespaceLoadingWindowCopy = {},
): Promise<boolean> {
  const record = sessionsByKey.get(sessionKey);
  if (!record || record.closing) return false;
  const current = record.codespace_native.get(codeSpaceID);
  if (current) { await current.showLoading(copy); return true; }
  // A late setup failure must not resurrect a child that the user already closed.
  if (copy.state === 'error') return false;
  const identity = await sessionCodeSpaceIdentity(record, codeSpaceID);
  if (record.closing) return false;
  const concurrent = record.codespace_native.get(codeSpaceID);
  if (concurrent) { await concurrent.showLoading(copy); return true; }
  const partition = `persist:redeven-code:${identity}`;
  let owner: CodeSpaceNativeWindow;
  const tracked = createBrowserWindow({
    targetURL: buildCodespaceLoadingDocumentURL(codeSpaceID, desktopThemeState().getSnapshot(), { ...copy, locale: desktopLanguageState().getSnapshot().resolved_locale }),
    deferInitialLoad: true,
    stateKey: sessionCodespaceWindowStateKey(sessionKey, codeSpaceID), role: 'codespace_child',
    sessionPartition: partition, diagnostics: record.diagnostics, chrome: 'native', preload: 'none', stealAppFocus: true,
    onWindowOpen: (url) => {
      if (owner.allowsNavigation(url)) {
        // The window owner records bounded diagnostics for navigation failures.
        void owner.navigate(url).catch(() => undefined);
      } else { openExternal(url); }
    },
    onWillNavigate: (url, event) => { if (!owner.allowsNavigation(url)) { event.preventDefault(); openExternal(url); } },
    onClosed: () => {
      void owner.close(false);
      recordWindowLifecycle(record.diagnostics, 'codespace_native_closed', 'native CodeSpace closed', { code_space_id: codeSpaceID });
      if (record.codespace_native.get(codeSpaceID) === owner) record.codespace_native.delete(codeSpaceID);
    },
  });
  const window = tracked.browserWindow;
  attachAskFlowerShortcut(window.webContents, record);
  nativeFlowerOwners.set(window.webContents.id, record);
  window.webContents.once('destroyed', () => nativeFlowerOwners.delete(window.webContents.id));
  const webSession = session.fromPartition(partition);
  owner = new CodeSpaceNativeWindow({
    identity,
    window: {
      loadURL: (url) => window.loadURL(url),
      getURL: () => window.webContents.getURL(),
      isDestroyed: () => window.isDestroyed(),
      present: () => presentAppWindow(window, { stealAppFocus: true }),
      stop: () => window.webContents.stop(),
      destroy: () => window.destroy(),
      prepareSession: () => webSession.setProxy({ mode: 'direct' }),
      installSession: (gateway) => installNativeCodeSpaceSession(webSession, gateway, tracked.webContentsID),
    },
    profiles: codeSpaceProfiles,
    loadingURL: (nextCopy) => buildCodespaceLoadingDocumentURL(codeSpaceID, desktopThemeState().getSnapshot(), { ...nextCopy, locale: desktopLanguageState().getSnapshot().resolved_locale }),
    createRoute: (signal, authorization) => createSessionCodeSpaceRoute(record, codeSpaceID, signal, authorization),
    onReady: (port) => recordWindowLifecycle(record.diagnostics, 'codespace_native_ready', 'native CodeSpace ready', { code_space_id: codeSpaceID, transport: record.transport.kind, port }),
    onFailure: (failure) => recordCodeSpaceOpenFailure(record, codeSpaceID, failure),
  });
  record.codespace_native.set(codeSpaceID, owner);
  // Editor children have no shell IPC authority or privileged preload.
  await owner.showLoading(copy);
  return true;
}

function recordCodeSpaceOpenFailure(record: DesktopSessionRecord, codeSpaceID: string, failure: CodeSpaceNativeWindowError): void {
  if (failure.code === 'codespace_closed') return;
  recordWindowLifecycle(record.diagnostics, 'codespace_native_open_failed', 'CodeSpace opening failed', {
    code_space_id: codeSpaceID, transport: record.transport.kind, stage: failure.stage,
    error_code: failure.code, ...(failure.errno !== undefined ? { error_number: failure.errno } : {}),
  });
}

function refreshCodespaceLoadingDocuments(): void {
  for (const record of sessionsByKey.values()) {
    for (const owner of record.codespace_native.values()) {
      // Failures are observed and recorded by the window owner.
      void owner.refreshLoading().catch(() => undefined);
    }
  }
}

async function openCodespaceWindowFromShell(
  record: DesktopSessionRecord | null,
  request: DesktopShellOpenCodespaceWindowRequest,
): Promise<DesktopShellOpenCodespaceWindowResponse> {
  if (!record || record.closing) return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
  try {
    if (request.mode === 'loading') {
      const opened = await openSessionCodespaceLoadingWindow(record.session_key, request.code_space_id, request);
      return { ok: opened };
    }
    if (request.mode === 'browser') {
      const identity = await sessionCodeSpaceIdentity(record, request.code_space_id);
      if (record.closing) throw new Error('codespace_closed');
      await record.codespace_browser.open(request.code_space_id, {
        identity, profiles: codeSpaceProfiles(),
        createRoute: (signal) => createSessionCodeSpaceRoute(record, request.code_space_id, signal, request.authorization),
        openExternal: openExternalURL,
      });
      return { ok: true };
    }
    const owner = record.codespace_native.get(request.code_space_id);
    if (!owner) throw new Error('codespace_closed');
    await owner.open(request.authorization);
    return { ok: true };
  } catch (error) {
    const failure = codeSpaceWindowFailure(error, request.mode === 'loading' ? 'loading_document' : 'route');
    // Closing an opening editor is cancellation, not a late failure for a replacement window.
    if (request.mode === 'open' && failure.code === 'codespace_closed') return { ok: true };
    if (!(error instanceof CodeSpaceNativeWindowError)) recordCodeSpaceOpenFailure(record, request.code_space_id, failure);
    const i18n = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale);
    const message = failure.code === 'codespace_password_required' ? failure.code
      : i18n.t(failure.code === 'EADDRINUSE' ? 'codespaceNative.portInUse'
        : failure.code === 'codespace_profiles_invalid' ? 'codespaceNative.profileInvalid'
        : failure.stage === 'loading_document' || failure.stage === 'editor_navigation' || failure.code === 'codespace_closed' ? 'codespaceNative.openFailed'
        : 'codespaceNative.unavailable');
    return { ok: false, message };
  }
}

async function prepareWebServiceWindowPartition(
  sessionRecord: DesktopSessionRecord,
  partition: string,
  forwardID: string,
  loopbackGateway?: WebServiceLoopbackGateway,
  graphicalWindow = false,
): Promise<void> {
  await retiringServicePartitions.get(partition);
  const webSession = session.fromPartition(partition);
  installDesktopDiagnosticsHooks(webSession, forwardID, loopbackGateway, graphicalWindow, sessionRecord.transport.partition);
  if (loopbackGateway) await webSession.setProxy({ mode: 'direct' });
  else if (sessionRecord.gateway_member_transport) await prepareRuntimeAttachmentPartition(webSession, sessionRecord.gateway_member_transport);
  else {
    if (sessionRecord.transport.proxyPolicy === 'gateway') throw new Error('Gateway proxy transport is missing its session owner.');
    await webSession.setProxy({ mode: sessionRecord.transport.proxyPolicy });
  }
}

function clearWebServiceWindowPartition(partition: string): void {
  const webSession = session.fromPartition(partition);
  clearRuntimeAttachmentPartition(webSession);
  webSession.webRequest.onBeforeRequest(null);
  webSession.webRequest.onBeforeSendHeaders(null);
  webSession.webRequest.onHeadersReceived(null);
  webSession.webRequest.onCompleted(null);
  webSession.webRequest.onErrorOccurred(null);
  desktopDiagnosticsHookSessions.delete(webSession);
  if (partition.startsWith('persist:redeven-service-')) {
    webSession.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: true }));
    webSession.flushStorageData();
    void webSession.cookies.flushStore().catch(() => undefined);
    return;
  }
  const retired = Promise.all([
    webSession.clearStorageData(),
    webSession.clearCache(),
  ]).then(() => undefined);
  retiringServicePartitions.set(partition, retired);
  void retired.then(() => { if (retiringServicePartitions.get(partition) === retired) retiringServicePartitions.delete(partition); }, () => {});
}

function webServiceBrowserDocumentURL(): string {
  const locale = desktopLanguageState().getSnapshot().resolved_locale;
  const i18n = createDesktopI18n(locale);
  return buildWebServiceBrowserDocumentURL({
    locale,
    title: i18n.t('webServiceBrowser.title'),
    addressLabel: i18n.t('webServiceBrowser.addressLabel'),
    addressPlaceholder: i18n.t('webServiceBrowser.addressPlaceholder'),
    backLabel: i18n.t('webServiceBrowser.back'),
    forwardLabel: i18n.t('webServiceBrowser.forward'),
    reloadLabel: i18n.t('webServiceBrowser.reload'),
    stopLabel: i18n.t('webServiceBrowser.stop'),
    navigateLabel: i18n.t('webServiceBrowser.navigate'),
    developerToolsLabel: i18n.t('webServiceBrowser.developerTools'),
    openExternalLabel: i18n.t('webServiceBrowser.openInBrowser'),
    secureRouteLabel: i18n.t('webServiceBrowser.secureRoute'),
    loginLabel: i18n.t('serviceLogin.title'),
    saveLoginLabel: i18n.t('serviceLogin.save'),
    consent: { title: i18n.t('serviceLogin.question'), remember: i18n.t('serviceLogin.accept'), notNow: i18n.t('serviceLogin.notNow'), alsoSave: i18n.t('serviceLogin.alsoSave') },
  }, desktopThemeState().getSnapshot());
}

function webServiceUnavailableDocumentURL(targetAddress: string, applicationWindow = false, authenticationFailure = false, retriedService = false): string {
  const locale = desktopLanguageState().getSnapshot().resolved_locale;
  return localizedWebServiceUnavailableDocumentURL(locale, targetAddress, desktopThemeState().getSnapshot(), applicationWindow ? 'application' : 'browser', authenticationFailure ? 'authentication' : 'upstream', retriedService);
}

async function prepareManagedWebEntrance(
  owner: DesktopSessionRecord,
  request: NormalizedDesktopShellOpenWebServiceWindowRequest,
  refresh: boolean,
  signal?: AbortSignal,
): Promise<NormalizedDesktopShellOpenWebServiceWindowRequest> {
  const context = request.managed_entrance;
  if (!context) return request;
  const opening = await new Promise<{state?:string;app_path?:string;managed_entrance?:NormalizedDesktopShellOpenWebServiceWindowRequest['managed_entrance'];forward?:{forward_id?:string;target_url?:string}}>((resolve,reject) => {
    const requestID = crypto.randomUUID();
    const contents = owner.root_window.browserWindow.webContents;
    const cleanup = () => { clearTimeout(timeout); ipcMain.removeListener(MANAGED_ENTRANCE_RESPONSE, receive); contents.removeListener('destroyed', closed); signal?.removeEventListener('abort', closed); };
    const closed = () => {
      if (!contents.isDestroyed()) contents.send(MANAGED_ENTRANCE_CANCEL, requestID);
      cleanup(); reject(new Error('The environment session has closed.'));
    };
    const receive = (event: Electron.IpcMainEvent, id: unknown, raw: unknown) => {
      if (id !== requestID || event.sender !== contents || event.senderFrame !== contents.mainFrame) return;
      cleanup();
      try {
        if (typeof raw !== 'string' || raw.length > 65536 || owner.closing || !isAllowedSessionNavigation(owner.session_key, contents.getURL())) throw new Error('Invalid entrance response.');
        resolve(JSON.parse(raw));
      } catch { reject(new Error('The managed entrance is unavailable.')); }
    };
    const timeout = setTimeout(closed,610000);
    ipcMain.on(MANAGED_ENTRANCE_RESPONSE,receive);
    contents.once('destroyed',closed);
    signal?.addEventListener('abort',closed,{once:true});
    if(signal?.aborted) {closed();return;}
    contents.send(MANAGED_ENTRANCE_REQUEST,{request_id:requestID,service_id:context.service_id,refresh});
  });
  return applyManagedWebEntrance(request, opening);

}

function createWebServiceBrowserController(
  sessionRecord: DesktopSessionRecord,
  request: NormalizedDesktopShellOpenWebServiceWindowRequest,
  partition: string,
  loopbackGateway?: WebServiceLoopbackGateway,
  preparedWindow?: DesktopTrackedWindow,
  loginScope: string | null = null,
  temporaryLogin = false,
): DesktopWebServiceBrowserController {
  let errorMessage = '';
  let pendingExternalURL = '';
  let failureReason: 'upstream' | 'authentication' | 'reserved_path' = 'upstream';
  const entranceNavigation = new ManagedWebEntranceNavigation(request.managed_entrance);
  let entranceRequest = new AbortController();
  const browserEntryURL = loopbackGateway?.entryURL(request.url) ?? request.url;
  let requestedURL = browserEntryURL;
  let unavailableRequestURL = '';
  let retriedServiceURL = '';
  let unavailablePageURL = '';
  let loadingUnavailablePage = false;
  const webSession = session.fromPartition(partition);
  const targetAddress = new URL(request.target_url).origin;
  const applicationWindow = request.presentation !== 'browser';
  const remembered = partition.startsWith('persist:redeven-service-');
  const loginStore = new ServiceLoginStore(path.join(app.getPath('userData'), 'service-logins'));
  let offer: ServiceAccount | undefined;
  let attempt: ServiceLoginAttempt | undefined;
  let consent: { id: string; can_save: boolean } | undefined;
  let applyingConsent = false;
  let offerTimeout: NodeJS.Timeout | undefined;
  const dismissOffer = () => { clearTimeout(offerTimeout); attempt = undefined; consent = undefined; offer = undefined; layoutContent(); publishState(); };
  const onApplicationClosed = (closedWindow: Readonly<{ webContentsID: number }>) => {
    clearTimeout(offerTimeout);
    offer = undefined;
    entranceRequest.abort();
    webServiceBrowserByToolbarWebContentsID.delete(closedWindow.webContentsID);
    sessionKeyByWebContentsID.delete(closedWindow.webContentsID);
    sessionKeyByWebContentsID.delete(contentViewIdentity.webContentsID);
    const current = sessionRecord.web_service_windows.get(request.forward_id);
    if (current?.webContentsID !== closedWindow.webContentsID) return;
    sessionRecord.web_service_windows.delete(request.forward_id);
    const currentGateway = sessionRecord.web_service_loopback_gateways.get(request.forward_id);
    if (currentGateway && currentGateway === loopbackGateway) {
      sessionRecord.web_service_loopback_gateways.delete(request.forward_id);
      void currentGateway.close();
    }
    if (!contentWebContents.isDestroyed()) contentWebContents.close();
    clearWebServiceWindowPartition(partition);
  };
  const windowRecord = preparedWindow ?? createBrowserWindow({
    targetURL: applicationWindow ? 'about:blank' : webServiceBrowserDocumentURL(),
    stateKey: sessionWebServiceWindowStateKey(sessionRecord.session_key, request.forward_id),
    role: 'web_service_child',
    diagnostics: sessionRecord.diagnostics,
    chrome: 'desktop',
    preload: applicationWindow ? 'none' : 'web_service_browser',
    stealAppFocus: true,
    presentOnReadyToShow: !applicationWindow,
    // The target view owns every application pixel and the first presentation.
    // Loading a hidden blank host document would allocate an unused renderer.
    deferInitialLoad: applicationWindow,
    onClosed: onApplicationClosed,
  });
  const win = windowRecord.browserWindow;
  if (preparedWindow) win.once('closed', () => onApplicationClosed(windowRecord));
  const contentView = new WebContentsView({
    webPreferences: {
      partition,
      ...(applicationWindow ? { preload: resolveHostApplicationWindowPreloadPath({ appPath: app.getAppPath() }) } : loginScope && !temporaryLogin ? { preload: path.join(app.getAppPath(), 'dist', 'preload', 'service-login.js') } : {}),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  const contentWebContents = contentView.webContents;
  if (loginScope && !temporaryLogin) {
    const origin = new URL(browserEntryURL).origin;
    contentWebContents.on('dom-ready', () => {
      if (!sessionRecord.closing && new URL(contentWebContents.getURL()).origin === origin && !loginStore.read(loginScope).suppressOffers) contentWebContents.mainFrame.send('redeven:service-login-offers', origin);
    });
    contentWebContents.ipc.on('redeven:service-login-submitted', (event, value, destination) => {
      if (sessionRecord.closing || !event.senderFrame || event.senderFrame !== contentWebContents.mainFrame || new URL(event.senderFrame.url).origin !== origin || loginStore.read(loginScope).suppressOffers) return;
      if (typeof value?.username !== 'string' || typeof value.password !== 'string' || value.username.length > 512 || value.password.length > 8192 || typeof destination !== 'string' || !URL.canParse(destination) || new URL(destination).origin !== origin) return;
      const username = value.username || (offer?.password === '' ? offer.username : '');
      offer = { username, password: value.password };
      attempt = !remembered && value.password ? new ServiceLoginAttempt(origin, destination) : undefined;
      consent = undefined;
      layoutContent();
      clearTimeout(offerTimeout);
      offerTimeout = setTimeout(() => { offer = undefined; if (consent) consent = { ...consent, can_save: false }; else attempt = undefined; publishState(); }, 60000);
      publishState();
    });
    contentWebContents.ipc.on('redeven:service-login-landed', event => {
      const submitted = attempt;
      const frame = event.senderFrame;
      if (!submitted || !frame || frame !== contentWebContents.mainFrame || new URL(frame.url).origin !== origin) return;
      void webSession.cookies.get({ domain: new URL(origin).hostname }).then(cookies => {
        if (sessionRecord.closing || contentWebContents.isDestroyed() || frame.isDestroyed() || frame !== contentWebContents.mainFrame || submitted !== attempt || !submitted.canRemember(cookies)) return;
        consent = { id: submitted.id, can_save: !!offer?.password && serviceLoginVaultAvailable() };
        layoutContent(); publishState();
      }).catch(() => {});
    });
  }
  const contentViewIdentity = snapshotWebContentsIdentity(contentWebContents);
  sessionKeyByWebContentsID.set(contentViewIdentity.webContentsID, sessionRecord.session_key);
  win.contentView.addChildView(contentView);
  const refreshHostAppearance = applicationWindow ? attachHostApplicationWindow(win, contentView.webContents, browserEntryURL, () => ({
    theme: desktopRendererThemeSnapshot(desktopThemeState().getSnapshot()),
    locale: desktopLanguageState().getSnapshot().resolved_locale,
  }), () => {
    if (request.presentation !== 'desktop' || sessionRecord.root_window.browserWindow.isDestroyed()) return;
    const root = sessionRecord.root_window.browserWindow;
    root.webContents.send(REMOTE_DESKTOP_FILES_CHANNEL);
    presentAppWindow(root, { stealAppFocus: true });
  }, () => {
    // IMPORTANT: A viewer can open only its existing Env parent's Applications
    // settings. Never resolve another environment or start a missing Runtime.
    const root = sessionRecord.root_window.browserWindow;
    if (root.isDestroyed()) return;
    root.webContents.send(HOST_APPLICATION_SETTINGS_CHANNEL);
    presentAppWindow(root, { stealAppFocus: true });
  }) : () => {};

  const layoutContent = (): void => {
    if (win.isDestroyed() || contentView.webContents.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    contentView.setBounds(webServiceBrowserContentBounds(width, height, request.presentation, !!consent));
  };
  win.on('resize', layoutContent);
  layoutContent();

  const snapshot = (): DesktopWebServiceBrowserState => {
    const contents = contentView.webContents;
    const routeAddress = unavailableRequestURL || requestedURL;
    const address = (loopbackGateway
      ? desktopLoopbackBrowserDisplayURL(routeAddress, request.target_url, loopbackGateway.origin)
      : webServiceBrowserDisplayURL(routeAddress, request.target_url, request.forward_id))
      ?? targetAddress + '/';
    const title = contents.isDestroyed() ? '' : contents.getTitle();
    return {
      address: entranceNavigation.context ? redactManagedEntranceAddress(address) : address,
      title,
      loading: !contents.isDestroyed() && contents.isLoading(),
      can_go_back: !contents.isDestroyed() && contents.navigationHistory.canGoBack(),
      can_go_forward: !contents.isDestroyed() && contents.navigationHistory.canGoForward(),
      devtools_open: !contents.isDestroyed() && contents.isDevToolsOpened(),
      ...(loginScope ? { login_available: true, login_remembered: remembered } : {}),
      ...(offer?.password ? { login_offer: true } : {}),
      ...(consent ? { login_consent: consent } : {}),
      open_external_available: request.access_mode === 'unified_proxy' && failureReason !== 'reserved_path',
      ...(failureReason === 'reserved_path' ? {
        open_external_unavailable_reason: createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t('webServiceBrowser.reservedPathTitle'),
      } : request.access_mode === 'desktop_loopback' ? {
        open_external_unavailable_reason: createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale)
          .t('webServiceBrowser.desktopLoopbackExternalUnavailable'),
      } : {}),
      ...(errorMessage ? { error_message: errorMessage } : {}),
    };
  };
  const failureDocumentURL = (): string => failureReason === 'reserved_path'
    ? buildWebServiceReservedPathDocumentURL(desktopLanguageState().getSnapshot().resolved_locale, snapshot().address, desktopThemeState().getSnapshot())
    : webServiceUnavailableDocumentURL(targetAddress, applicationWindow, failureReason === 'authentication', retriedServiceURL !== '' && unavailableRequestURL === retriedServiceURL);
  const publishState = (): void => {
    if (applicationWindow) return;
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send(DESKTOP_WEB_SERVICE_BROWSER_STATE_UPDATED_CHANNEL, snapshot());
  };
  const loadRequestedURL = (targetURL: string, retryService = false): void => {
    entranceRequest.abort();
    retriedServiceURL = retryService ? targetURL : '';
    requestedURL = targetURL;
    unavailableRequestURL = '';
    unavailablePageURL = '';
    failureReason = 'upstream';
    loadingUnavailablePage = false;
    errorMessage = '';
    pendingExternalURL = '';
    publishState();
    void contentView.webContents.loadURL(targetURL);
  };
  const navigate = (address: string): DesktopWebServiceBrowserActionResponse => {
    const currentURL = unavailableRequestURL || requestedURL || browserEntryURL;
    const targetURL = loopbackGateway
      ? resolveDesktopLoopbackBrowserAddress(address, currentURL, request.target_url, loopbackGateway.origin)
      : resolveWebServiceBrowserAddress(address, currentURL, request.target_url, sessionRecord.allowed_base_url, request.forward_id);
    if (!targetURL) {
      return {
        ok: false,
        message: createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale)
          .t('webServiceBrowser.invalidAddress'),
      };
    }
    loadRequestedURL(targetURL);
    return { ok: true };
  };
  const navigateProtectedRoute = (url: string, entrance?: NormalizedDesktopShellOpenWebServiceWindowRequest['managed_entrance']): DesktopWebServiceBrowserActionResponse => {
    if (!isAllowedWebServiceWindowNavigation(url, sessionRecord.allowed_base_url, request.forward_id)) {
      return { ok: false, message: 'Desktop refused to navigate outside this Web Service route.' };
    }
    entranceNavigation.begin(entrance);
    failureReason = 'upstream';
    loadRequestedURL(loopbackGateway?.entryURL(url) ?? url);
    return { ok: true };
  };
  const toggleDevTools = (): void => {
    if (contentView.webContents.isDevToolsOpened()) {
      contentView.webContents.closeDevTools();
    } else {
      contentView.webContents.openDevTools({ mode: 'detach' });
    }
    publishState();
  };
  const refreshAppearance = (): void => {
    if (win.isDestroyed()) return;
    refreshHostAppearance();
    if (!unavailablePageURL || contentView.webContents.isDestroyed()) return;
    unavailablePageURL = failureDocumentURL();
    loadingUnavailablePage = true;
    void contentView.webContents.loadURL(unavailablePageURL);
  };
  const perform = async (action: DesktopWebServiceBrowserAction): Promise<DesktopWebServiceBrowserActionResponse> => {
    if (action.action === 'service_login' || action.action === 'service_login_consent') {
      if (!loginScope || win.isDestroyed()) return { ok: false };
      const i18n = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale);
      const current = () => !win.isDestroyed() && !sessionRecord.closing && sessionRecord.web_service_windows.get(request.forward_id) === windowRecord;
      const store = loginStore;
      try {
        const copy = { remember: i18n.t('serviceLogin.remember'), temporary: i18n.t('serviceLogin.temporary'), forget: i18n.t('serviceLogin.forget'), forgetAll: i18n.t('serviceLogin.forgetAll'), save: i18n.t('serviceLogin.save'), fill: i18n.t('serviceLogin.fill'), remove: i18n.t('serviceLogin.remove'), key: i18n.t('serviceLogin.key'), unavailable: i18n.t('serviceLogin.unavailable'), noForm: i18n.t('serviceLogin.noForm'), replace: i18n.t('serviceLogin.replace'), cancel: i18n.t('serviceLogin.cancel'), offers: i18n.t('serviceLogin.offers') };
        const reopen = async (mode: 'remember' | 'temporary' | 'forget' | 'forgetAll', submitted?: ServiceLoginAttempt) => {
          const authorized = () => current() && (!submitted || (attempt === submitted && consent?.id === submitted.id));
          if (!authorized()) return;
          const previous = store.read(loginScope).partition;
          if (mode === 'remember' && !previous) {
            const partitionID = crypto.randomUUID();
            const destination = session.fromPartition(`persist:redeven-service-${partitionID}`);
            let committed = false;
            try {
              if (!temporaryLogin) {
                const origin = new URL(browserEntryURL).origin;
                const cookies = await webSession.cookies.get({ domain: new URL(origin).hostname });
                if (submitted && !submitted.canRemember(cookies)) throw new Error('Service sign-in expired');
                for (const cookie of cookies) {
                  if (!authorized()) return;
                  const allowed = rememberedApplicationCookie(cookie, origin);
                  if (allowed) await destination.cookies.set(allowed);
                }
                await destination.cookies.flushStore();
              }
              if (!authorized()) return;
              store.remember(loginScope, partitionID);
              committed = true;
            } finally {
              if (!committed) await destination.clearData();
            }
          }
          if (!authorized()) return;
          if (mode === 'forget') store.forgetSession(loginScope);
          if (mode === 'forgetAll') store.forget(loginScope);
          win.destroy();
          if ((mode === 'forget' || mode === 'forgetAll') && previous) await session.fromPartition(`persist:redeven-service-${previous}`).clearData();
          if (!sessionRecord.closing && !sessionRecord.web_service_windows.has(request.forward_id)) {
            const response = await openWebServiceWindowFromShell(sessionRecord, { ...request, temporary_login: mode === 'temporary' });
            if (!response.ok) throw new Error('Service could not reopen');
          }
        };
        if (action.action === 'service_login_consent') {
          const submitted = attempt;
          if (applyingConsent || !current() || temporaryLogin || remembered || !consent || !submitted || consent.id !== action.id || (action.choice === 'remember_with_credential' && (!consent.can_save || !offer))) return { ok: false };
          if (action.choice === 'dismiss') { dismissOffer(); return { ok: true }; }
          const frame = contentWebContents.mainFrame;
          const origin = new URL(browserEntryURL).origin;
          const valid = () => current() && !frame.isDestroyed() && frame === contentWebContents.mainFrame && new URL(frame.url).origin === origin && attempt === submitted;
          applyingConsent = true;
          try {
            if (!valid()) return { ok: false };
            if (action.choice === 'remember_with_credential' && offer) await saveServiceLogin(win, loginScope, store, offer, valid, copy);
            if (valid()) await reopen('remember', submitted);
            return { ok: true };
          } finally { applyingConsent = false; }
        }
        openServiceLoginMenu({ window: win, content: contentWebContents, origin: new URL(browserEntryURL).origin, scope: loginScope, store, remembered, temporary: temporaryLogin, isCurrent: current, copy, reopen,
          takeOffer: () => { const value = offer?.password ? offer : undefined; dismissOffer(); return value; }, dismissOffer,
          report: message => { errorMessage = message; publishState(); },
        });
        return { ok: true };
      } catch { return { ok: false, message: i18n.t('serviceLogin.unavailable') }; }
    }
    if (contentView.webContents.isDestroyed()) {
      return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
    }
    switch (action.action) {
      case 'navigate':
        return navigate(action.address);
      case 'back':
        if (contentView.webContents.navigationHistory.canGoBack()) {
          contentView.webContents.navigationHistory.goBack();
        }
        return { ok: true };
      case 'forward':
        if (contentView.webContents.navigationHistory.canGoForward()) {
          contentView.webContents.navigationHistory.goForward();
        }
        return { ok: true };
      case 'reload':
        if (unavailablePageURL && failureReason === 'upstream' && !applicationWindow) retryUnavailableService();
        else if (unavailableRequestURL) loadRequestedURL(unavailableRequestURL);
        else contentView.webContents.reload();
        return { ok: true };
      case 'stop':
        entranceRequest.abort();
        contentView.webContents.stop();
        if (unavailablePageURL) {
          loadingUnavailablePage = true;
          void contentView.webContents.loadURL(unavailablePageURL);
        }
        publishState();
        return { ok: true };
      case 'toggle_devtools':
        toggleDevTools();
        return { ok: true };
      case 'open_external': {
        if (failureReason === 'reserved_path') {
          return { ok: false, message: createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t('webServiceBrowser.reservedPathTitle') };
        }
        if (request.access_mode === 'desktop_loopback') {
          const message = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale)
            .t('webServiceBrowser.desktopLoopbackExternalUnavailable');
          errorMessage = message;
          publishState();
          return { ok: false, message };
        }
        const currentRouteURL = unavailableRequestURL || requestedURL || request.url;
        try {
          await openWebServiceInSystemBrowser({
            currentRouteURL,
            ...(pendingExternalURL ? { pendingExternalURL } : {}),
            bridgeBaseURL: sessionRecord.startup.local_ui_bridge_url,
            bridgeToken: sessionRecord.startup.local_ui_bridge_token,
            allowedBaseURL: sessionRecord.allowed_base_url,
            forwardID: request.forward_id,
          }, { openURL: openExternalURL });
          pendingExternalURL = '';
          errorMessage = '';
          publishState();
          return { ok: true };
        } catch {
          const message = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale)
            .t('webServiceBrowser.openInBrowserFailed');
          errorMessage = message;
          publishState();
          return { ok: false, message };
        }
      }
    }
  };

  const allowTargetNavigation = (targetURL: string): boolean => loopbackGateway
    ? isDesktopLoopbackWebServiceURL(targetURL, loopbackGateway.origin)
      || routeDesktopLoopbackTargetRequest(targetURL, request.target_url, loopbackGateway.origin) !== null
    : isAllowedWebServiceWindowNavigation(targetURL, sessionRecord.allowed_base_url, request.forward_id)
      || routeWebServiceTargetRequest(targetURL, request.url, request.target_url, request.forward_id) !== null;
  const markRequestedNavigation = (targetURL: string): void => {
    retriedServiceURL = '';
    requestedURL = targetURL;
    unavailableRequestURL = '';
    unavailablePageURL = '';
    failureReason = 'upstream';
    loadingUnavailablePage = false;
  };
  const blockExternalNavigation = (targetURL: string): void => {
    try {
      const parsed = new URL(targetURL);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') pendingExternalURL = parsed.toString();
    } catch {
      // Invalid targets remain blocked and cannot replace the last reviewable URL.
    }
  };
  contentView.webContents.setWindowOpenHandler(({ url }) => {
    if (allowTargetNavigation(url)) {
      markRequestedNavigation(url);
      void contentView.webContents.loadURL(url);
    }
    else blockExternalNavigation(url);
    return { action: 'deny' };
  });
  const retryUnavailableService = (): void => {
    if (loadingUnavailablePage) return;
    const retryPageURL = unavailablePageURL;
    const retryRequestURL = unavailableRequestURL || requestedURL;
    loadingUnavailablePage = true;
    void showWebServiceRetryFeedback(contentView.webContents, retryPageURL,
      () => !win.isDestroyed() && unavailablePageURL === retryPageURL,
    ).then(async (current) => {
      if (!current) return;
      if(failureReason === 'authentication' && entranceNavigation.context) {
        entranceRequest.abort();
        entranceRequest = new AbortController();
        const prepared=await prepareManagedWebEntrance(sessionRecord,{...request,managed_entrance:entranceNavigation.context},true,entranceRequest.signal);
        if(win.isDestroyed() || contentView.webContents.isDestroyed() || unavailablePageURL!==retryPageURL)return;
        entranceNavigation.begin(prepared.managed_entrance);
        failureReason = 'upstream';
        loadRequestedURL(loopbackGateway?.entryURL(prepared.url) ?? prepared.url);
      } else loadRequestedURL(retryRequestURL, !applicationWindow && failureReason === 'upstream');
    }).catch(() => {
      if (unavailablePageURL !== retryPageURL) return;
      loadingUnavailablePage = true;
      void contentView.webContents.loadURL(retryPageURL);
      errorMessage = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t('webServiceBrowser.loadFailed');
      publishState();
    });
  };
  contentView.webContents.on('will-navigate', (event, targetURL) => {
    if (failureReason === 'reserved_path' && performWebServiceReservedPathIntent(targetURL, contentView.webContents.getURL(), unavailablePageURL, () => {
      clipboard.writeText(snapshot().address);
      void contentView.webContents.insertCSS(webServiceAddressCopiedCSS);
    })) {
      event.preventDefault();
      return;
    }
    if (failureReason !== 'reserved_path' && isWebServiceUnavailableRetryIntent(targetURL, contentView.webContents.getURL(), unavailablePageURL)) {
      event.preventDefault();
      retryUnavailableService();
      return;
    }
    if (targetURL === unavailablePageURL) return;
    if (allowTargetNavigation(targetURL)) {
      markRequestedNavigation(targetURL);
      return;
    }
    event.preventDefault();
    blockExternalNavigation(targetURL);
  });
  contentView.webContents.on('will-redirect', (event, targetURL) => {
    if (allowTargetNavigation(targetURL)) {
      markRequestedNavigation(targetURL);
      return;
    }
    event.preventDefault();
    blockExternalNavigation(targetURL);
  });
  if (applicationWindow) {
    // An empty native host document does not reliably emit ready-to-show.
    // Present when the isolated bootstrap can paint its own loading state.
    contentView.webContents.once('dom-ready', () => {
      if (!win.isDestroyed()) presentAppWindow(win, { stealAppFocus: true });
    });
  }
  contentView.webContents.on('did-start-loading', () => {
    if (consent) dismissOffer();
    pendingExternalURL = '';
    errorMessage = '';
    if (!loadingUnavailablePage) {
      unavailableRequestURL = '';
      unavailablePageURL = '';
      failureReason = 'upstream';
    }
    publishState();
  });
  contentView.webContents.on('did-stop-loading', publishState);
  contentView.webContents.on('did-navigate', (_event, targetURL) => {
    if (unavailablePageURL && targetURL === unavailablePageURL) loadingUnavailablePage = false;
    else {
      requestedURL = targetURL;
      retriedServiceURL = '';
    }
    publishState();
  });
  contentView.webContents.on('did-navigate-in-page', (_event, targetURL, isMainFrame) => {
    if (!isMainFrame) return;
    if (unavailablePageURL && targetURL === unavailablePageURL) {
      loadingUnavailablePage = false;
      publishState();
      return;
    }
    requestedURL = targetURL;
    publishState();
  });
  contentView.webContents.on('page-title-updated', (_event, title) => {
    const cleanTitle = compact(title);
    const browserTitle = createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale)
      .t('webServiceBrowser.title');
    win.setTitle(applicationWindow ? cleanTitle : cleanTitle ? `${cleanTitle} - ${browserTitle}` : browserTitle);
    publishState();
  });
  contentView.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (applicationWindow && !loadingUnavailablePage) {
      unavailableRequestURL = requestedURL;
      unavailablePageURL = webServiceUnavailableDocumentURL(targetAddress, true);
      loadingUnavailablePage = true;
      void contentView.webContents.loadURL(unavailablePageURL);
      return;
    }
    errorMessage = compact(errorDescription)
      || createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t('webServiceBrowser.loadFailed');
    publishState();
  });
  contentView.webContents.on('devtools-opened', publishState);
  contentView.webContents.on('devtools-closed', publishState);

  const handleDevToolsShortcut = (event: Electron.Event, input: Electron.Input): void => {
    if (input.type === 'keyDown' && input.shift && !input.alt && (input.meta || input.control) && input.key.toLowerCase() === 'j') {
      event.preventDefault(); askFlowerFromOwnedWindow(contentView.webContents); return;
    }
    if (!isWebServiceBrowserDevToolsShortcut(input)) return;
    event.preventDefault();
    toggleDevTools();
  };
  win.webContents.on('before-input-event', handleDevToolsShortcut);
  contentView.webContents.on('before-input-event', handleDevToolsShortcut);
  attachDesktopEditContextMenu(win, () => desktopLanguageState().getSnapshot().resolved_locale, {
    contents: contentView.webContents,
    actions: applicationWindow ? params => ownedWindowAskMenuItems(contentView.webContents, params) : undefined,
  });

  webSession.webRequest.onBeforeRequest((details, callback) => {
    const redirectURL = loopbackGateway
      ? routeDesktopLoopbackTargetRequest(details.url, request.target_url, loopbackGateway.origin)
      : routeWebServiceTargetRequest(details.url, request.url, request.target_url, request.forward_id);
    if (remembered && !redirectURL && !rememberedServiceRequestAllowed(details.url, browserEntryURL)) { callback({ cancel: true }); return; }
    callback(redirectURL ? { redirectURL } : {});
  });

  webSession.webRequest.onHeadersReceived((details, callback) => {
    const isTargetDocument = details.webContentsId !== undefined
      && electronWebContents.fromId(details.webContentsId) === contentView.webContents;
    if (isTargetDocument && details.resourceType === 'mainFrame') {
      if (details.statusCode >= 400 || new URL(details.url).origin !== new URL(browserEntryURL).origin) { if (offer || attempt) dismissOffer(); }
      else if (attempt && !attempt.response(details)) dismissOffer();
    }
    const bootstrapDocument = new URL(details.url).pathname.replace(/\/$/u, '') === '/_redeven_boot';
    const transportFailure = isMarkedWebServiceUpstreamUnavailable(details);
    const reservedPath = !applicationWindow && isMarkedWebServiceReservedPath(details);
    const authenticationRejected = isTargetDocument && !bootstrapDocument && !transportFailure && !reservedPath && entranceNavigation.observe(details.resourceType,details.statusCode);
    if (!isTargetDocument || (!authenticationRejected && !transportFailure && !reservedPath)) {
      callback({});
      return;
    }
    const failedRequestURL = requestedURL;
    const responseURL = new URL(details.url);
    responseURL.hash = new URL(failedRequestURL).hash;
    callback({ cancel: true });
    setImmediate(() => {
      if (win.isDestroyed() || contentView.webContents.isDestroyed() || requestedURL !== failedRequestURL) return;
      failureReason = reservedPath ? 'reserved_path' : authenticationRejected ? 'authentication' : 'upstream';
      unavailableRequestURL = responseURL.toString();
      unavailablePageURL = failureDocumentURL();
      loadingUnavailablePage = true;
      pendingExternalURL = '';
      errorMessage = '';
      publishState();
      void contentView.webContents.loadURL(unavailablePageURL);
    });
  });

  const controller: DesktopWebServiceBrowserController = {
    partition,
    loginScope,
    temporaryLogin,
    windowRecord,
    contentView,
    navigate,
    perform,
    refreshAppearance,
    snapshot,
    accessMode: request.access_mode,
    presentation: request.presentation,
    targetURL: request.target_url,
    navigateProtectedRoute,
  };
  webServiceBrowserByToolbarWebContentsID.set(windowRecord.webContentsID, controller);
  void contentView.webContents.loadURL(browserEntryURL);
  return controller;
}

async function openWebServiceWindowFromShellNow(
  sessionRecord: DesktopSessionRecord | null,
  request: NormalizedDesktopShellOpenWebServiceWindowRequest,
  preparationOwner?: string,
  temporaryLogin = !!request.temporary_login,
): Promise<DesktopShellOpenWebServiceWindowResponse> {
  if (!sessionRecord || sessionRecord.closing) {
    return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
  }
  if (!isAllowedWebServiceWindowNavigation(request.url, sessionRecord.allowed_base_url, request.forward_id)) {
    return {
      ok: false,
      message: 'Desktop refused to open a Web Service window outside this environment session.',
    };
  }

  // The Env App already holds the verified Runtime handoff. Only an explicit
  // authentication retry prepares it again, while the existing window stays closable.
  if (request.preparation_id && (!preparationOwner || !hostApplicationPreparations.get(preparationOwner, request.preparation_id))) return { ok: false, message: 'The application preparation window was closed.' };
  let loginScope: string | null = null;
  if (request.managed_service_id && !request.managed_entrance && request.presentation === 'browser' && request.access_mode === 'unified_proxy' && sessionRecord.transport.kind === 'native_local_bridge' && sessionRecord.target.kind === 'local_environment') {
    const owner = await sessionCodeSpaceIdentity(sessionRecord, 'managed-service-login').catch(() => '');
    loginScope = serviceLoginScope({ owner, instance: request.managed_service_id, forward: request.forward_id, target: request.target_url, url: request.url, dedicated: true });
  }
  if (sessionRecord.closing) return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
  const existing = sessionRecord.web_service_windows.get(request.forward_id);
  const existingWindow = liveTrackedBrowserWindow(existing);
  if (existing && existingWindow) {
    const controller = webServiceBrowserByToolbarWebContentsID.get(existing.webContentsID);
    if (controller?.accessMode === request.access_mode && controller.loginScope === loginScope && controller.temporaryLogin === temporaryLogin && controller.targetURL === request.target_url && controller.presentation === request.presentation) {
      const response = controller.navigateProtectedRoute(request.url,request.managed_entrance);
      if (!response.ok) return response;
      if (request.preparation_id && preparationOwner) hostApplicationPreparations.discard(preparationOwner, request.preparation_id);
      presentAppWindow(existingWindow, { stealAppFocus: true });
      return { ok: true };
    }
    existingWindow.destroy();
    const gateway = sessionRecord.web_service_loopback_gateways.get(request.forward_id);
    sessionRecord.web_service_loopback_gateways.delete(request.forward_id);
    await gateway?.close();
  }
  if (existing) {
    sessionRecord.web_service_windows.delete(request.forward_id);
    sessionKeyByWebContentsID.delete(existing.webContentsID);
  }

  const profile = loginScope && !temporaryLogin ? new ServiceLoginStore(path.join(app.getPath('userData'), 'service-logins')).read(loginScope).partition : undefined;
  const partition = profile ? `persist:redeven-service-${profile}` : sessionWebServicePartition(sessionRecord.session_key, request.forward_id) + (temporaryLogin ? '-temporary' : '');
  let loopbackGateway: WebServiceLoopbackGateway | undefined;
  try {
    if (request.access_mode === 'desktop_loopback') {
      const protectedRequestHeaders = desktopPrivateBridgeRequestHeaders(
        sessionRecord.transport,
        sessionRecord.startup,
        request.url,
        {},
        { webServiceForwardID: request.forward_id },
      ) as Record<string, string>;
      const protectedRouteURL = (
        sessionRecord.transport.kind === 'native_local_bridge'
        || sessionRecord.transport.kind === 'placement_bridge'
      )
        ? desktopLoopbackProtectedRouteURL(
          request.url,
          sessionRecord.transport.baseURL,
          request.forward_id,
        )
        : request.url;
      if (!protectedRouteURL) {
        throw new Error('Desktop could not resolve the protected Web Service route.');
      }
      loopbackGateway = await startWebServiceLoopbackGateway({
        forwardID: request.forward_id,
        protectedRouteURL,
        targetURL: request.target_url,
        protectedRequestHeaders,
        agent: sessionRecord.gateway_member_transport?.agent,
      });
      sessionRecord.web_service_loopback_gateways.set(request.forward_id, loopbackGateway);
    }
    await prepareWebServiceWindowPartition(sessionRecord, partition, request.forward_id, loopbackGateway, request.presentation !== 'browser');
  } catch {
    sessionRecord.web_service_loopback_gateways.delete(request.forward_id);
    await loopbackGateway?.close();
    return {
      ok: false,
      message: 'Desktop could not prepare the isolated Web Service network session.',
    };
  }
  if (sessionRecord.closing || sessionsByKey.get(sessionRecord.session_key) !== sessionRecord) {
    sessionRecord.web_service_loopback_gateways.delete(request.forward_id);
    await loopbackGateway?.close();
    return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
  }

  const preparedExisting = sessionRecord.web_service_windows.get(request.forward_id);
  const preparedExistingWindow = liveTrackedBrowserWindow(preparedExisting);
  if (preparedExisting && preparedExistingWindow) {
    const controller = webServiceBrowserByToolbarWebContentsID.get(preparedExisting.webContentsID);
    if (controller?.accessMode === request.access_mode && controller.loginScope === loginScope && controller.temporaryLogin === temporaryLogin && controller.targetURL === request.target_url && controller.presentation === request.presentation) {
      sessionRecord.web_service_loopback_gateways.delete(request.forward_id);
      await loopbackGateway?.close();
      const response = controller.navigateProtectedRoute(request.url,request.managed_entrance);
      if (!response.ok) return response;
      if (request.preparation_id && preparationOwner) hostApplicationPreparations.discard(preparationOwner, request.preparation_id);
      presentAppWindow(preparedExistingWindow, { stealAppFocus: true });
      return { ok: true };
    }
    preparedExistingWindow.destroy();
  }
  if (preparedExisting) {
    sessionRecord.web_service_windows.delete(request.forward_id);
    sessionKeyByWebContentsID.delete(preparedExisting.webContentsID);
  }

  const preparedWindow = request.preparation_id && preparationOwner
    ? hostApplicationPreparations.claim(preparationOwner, request.preparation_id) : null;
  if (request.preparation_id && !preparedWindow) {
    sessionRecord.web_service_loopback_gateways.delete(request.forward_id);
    await loopbackGateway?.close();
    clearWebServiceWindowPartition(partition);
    return { ok: false, message: 'The application preparation window was closed.' };
  }
  const controller = createWebServiceBrowserController(sessionRecord, request, partition, loopbackGateway, preparedWindow ?? undefined, loginScope, temporaryLogin);
  const { windowRecord } = controller;
  sessionRecord.web_service_windows.set(request.forward_id, windowRecord);
  sessionKeyByWebContentsID.set(windowRecord.webContentsID, sessionRecord.session_key);
  return { ok: true };
}

async function openWebServiceWindowFromShell(
  sessionRecord: DesktopSessionRecord | null,
  request: NormalizedDesktopShellOpenWebServiceWindowRequest,
  preparationOwner?: string,
): Promise<DesktopShellOpenWebServiceWindowResponse> {
  if (!sessionRecord) return openWebServiceWindowFromShellNow(sessionRecord, request, preparationOwner);
  const taskKey = `${sessionRecord.session_key}:${request.forward_id}`;
  const identity = JSON.stringify(request);
  const existing = webServiceWindowOpenTasks.get(taskKey);
  if (existing) {
    if (existing.identity === identity) return existing.task;
    await existing.task;
    return openWebServiceWindowFromShell(sessionRecord, request, preparationOwner);
  }
  const task = openWebServiceWindowFromShellNow(sessionRecord, request, preparationOwner);
  webServiceWindowOpenTasks.set(taskKey, { identity, task });
  try {
    return await task;
  } finally {
    if (webServiceWindowOpenTasks.get(taskKey)?.task === task) webServiceWindowOpenTasks.delete(taskKey);
  }
}

function sessionOpenFailureMessage(targetURL: string, errorDescription: string): string {
  const cleanDescription = compact(errorDescription);
  if (cleanDescription !== '') {
    return `Desktop could not finish opening ${targetURL}: ${cleanDescription}`;
  }
  return `Desktop could not finish opening ${targetURL}.`;
}

function localDesktopTransportFailure(
  targetLabel: string,
  technicalDetail: string,
  diagnostics: DesktopOperationFailurePresentation['diagnostics'] = [],
): DesktopOperationFailureError {
  const detail = compact(technicalDetail);
  return new DesktopOperationFailureError(desktopOperationFailurePresentation({
    code: 'environment_open_failed',
    title: 'Environment Open Failed',
    titleKey: 'progress.environmentOpenFailedTitle',
    summary: `Desktop could not open "${targetLabel}".`,
    summaryKey: 'progress.environmentOpenFailedSummary',
    detail: detail || 'Desktop protected local transport did not return a usable Environment App page.',
    detailKey: 'progress.environmentOpenLocalTransportDetail',
    recoveryHint: 'Restart the Runtime, then try again. VPN, Tailscale, and proxy software can remain enabled.',
    recoveryHintKey: 'progress.environmentOpenLocalTransportRecoveryHint',
    targetLabel,
    diagnostics,
  }));
}

function resolveSessionInitialLoadSuccess(
  sessionRecord: DesktopSessionRecord,
  options: Readonly<{ stealAppFocus?: boolean }> = {},
): void {
  if (sessionRecord.lifecycle !== 'opening') {
    return;
  }
  sessionRecord.lifecycle = 'open';
  if (sessionRecord.restart_handoff) {
    const pending = runtimeRestartWindows.get(sessionRecord.root_window.webContentsID);
    if (pending?.handoff === sessionRecord.restart_handoff) {
      pending.handoff.dispose();
      runtimeRestartWindows.delete(sessionRecord.root_window.webContentsID);
    }
    sessionRecord.restart_handoff = undefined;
  }
  const resolve = sessionRecord.resolve_initial_load;
  sessionRecord.resolve_initial_load = null;
  sessionRecord.reject_initial_load = null;
  sessionRecord.initial_load_failure_message = '';
  resolve?.();
  const rootWindow = liveTrackedBrowserWindow(sessionRecord.root_window);
  if (rootWindow) {
    presentAppWindow(rootWindow, { stealAppFocus: options.stealAppFocus });
  }
  broadcastDesktopWelcomeSnapshots();
}

function resolveSessionInitialLoadWhenReady(sessionRecord: DesktopSessionRecord): void {
  if (!sessionRecord.env_app_ready || (sessionRecord.restart_handoff && !sessionRecord.restart_handoff.ready(sessionRecord.document_generation))) {
    return;
  }
  resolveSessionInitialLoadSuccess(sessionRecord, {
    stealAppFocus: sessionRecord.steal_app_focus_on_ready,
  });
}

function normalizeSessionReadyTiming(value: unknown): number | undefined {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) && numberValue >= 0 && numberValue <= 300_000
    ? Math.round(numberValue)
    : undefined;
}

function normalizeDesktopSessionAppReadyPayload(value: unknown): DesktopSessionAppReadyPayload | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const state = String((value as Partial<DesktopSessionAppReadyPayload>).state ?? '').trim();
  if (state !== 'access_gate_interactive' && state !== 'runtime_connected' && state !== 'connection_failed') {
    return null;
  }
  const rawTimings = (value as Partial<DesktopSessionAppReadyPayload>).timings;
  const timings = rawTimings && typeof rawTimings === 'object'
    ? {
        bootstrap_ms: normalizeSessionReadyTiming(rawTimings.bootstrap_ms),
        access_ready_ms: normalizeSessionReadyTiming(rawTimings.access_ready_ms),
        protocol_connected_ms: normalizeSessionReadyTiming(rawTimings.protocol_connected_ms),
        shell_painted_ms: normalizeSessionReadyTiming(rawTimings.shell_painted_ms),
      }
    : {};
  const compactTimings = Object.fromEntries(Object.entries(timings).filter(([, timing]) => timing !== undefined));
  return {
    state,
    document_generation: compact((value as Partial<DesktopSessionAppReadyPayload>).document_generation),
    ...(Object.keys(compactTimings).length > 0 ? { timings: compactTimings } : {}),
  };
}

function desktopSessionContextSnapshot(sessionRecord: DesktopSessionRecord | null): DesktopSessionContextSnapshot | null {
  const snapshot = desktopSessionContextSnapshotFromTarget(sessionRecord?.target ?? null, sessionRecord?.startup.exposure, sessionRecord?.transport.kind);
  return snapshot && sessionRecord ? { ...snapshot, document_generation: sessionRecord.document_generation } : null;
}

function sendSessionTransportRecoverySnapshot(sessionRecord: DesktopSessionRecord): void {
  const window = liveTrackedBrowserWindow(sessionRecord.root_window);
  if (!window || !sessionRecord.transport_recovery_snapshot) {
    return;
  }
  window.webContents.send(
    DESKTOP_SESSION_TRANSPORT_RECOVERY_UPDATED_CHANNEL,
    sessionRecord.transport_recovery_snapshot,
  );
}

function attachSessionTransportRecovery(
  sessionRecord: DesktopSessionRecord,
  bridgeSession: RuntimePlacementBridgeSession,
): void {
  sessionRecord.unsubscribe_transport_recovery?.();
  sessionRecord.transport_recovery_session = bridgeSession;
  sessionRecord.transport_recovery_snapshot = bridgeSession.getRecoverySnapshot();
  sessionRecord.unsubscribe_transport_recovery = bridgeSession.subscribeRecovery((snapshot) => {
    if (sessionRecord.transport_recovery_session !== bridgeSession || sessionRecord.closing) {
      return;
    }
    const current = sessionRecord.transport_recovery_snapshot;
    if (
      current
      && (
        snapshot.generation < current.generation
        || (snapshot.generation === current.generation && snapshot.revision <= current.revision)
      )
    ) {
      return;
    }
    sessionRecord.transport_recovery_snapshot = snapshot;
    sessionRecord.diagnostics.recordLifecycle('transport_recovery', 'Environment transport recovery changed.', {
      recovery_generation: snapshot.generation,
      recovery_revision: snapshot.revision,
      ssh_transport_generation: snapshot.ssh_transport_generation,
      recovery_phase: snapshot.phase,
      recovery_attempt_count: snapshot.attempt_count,
      recovery_duration_ms: snapshot.started_at_unix_ms ? Date.now() - snapshot.started_at_unix_ms : 0,
      failure_code: snapshot.failure?.code,
    });
    sendSessionTransportRecoverySnapshot(sessionRecord);
  });
}

function sessionTransportRecoveryFailed(sessionRecord: DesktopSessionRecord): boolean {
  return sessionRecord.transport_recovery_snapshot?.phase === 'failed';
}

function failNativeLocalSessionTransport(
  record: DesktopSessionRecord,
  request: Readonly<{ url: string; error: string }>,
): void {
  if (record.closing || record.transport.kind !== 'native_local_bridge'
    || record.transport_recovery_snapshot?.phase === 'failed'
    || request.error !== 'net::ERR_CONNECTION_REFUSED') return;
  try {
    if (new URL(request.url).origin !== new URL(record.transport.allowedBaseURL).origin) return;
  } catch {
    return;
  }
  // A refused trusted listener cannot recover at this document's old port.
  // A new Runtime identity must come from the existing native lifecycle owner.
  record.transport_recovery_snapshot = {
    generation: (record.transport_recovery_snapshot?.generation ?? 0) + 1,
    revision: (record.transport_recovery_snapshot?.revision ?? 0) + 1,
    phase: 'failed', attempt_count: 0,
    failure: {
      code: 'transport_unavailable', error_name: 'LocalRuntimeBridgeUnavailable',
      technical_detail: 'The trusted Local Runtime bridge refused the connection. Reopen this Environment from Connection Center to restore the Runtime and workspace.',
    },
    actions: ['open_connection_center'],
  };
  void record.diagnostics.recordLifecycle('native_local_transport_unavailable', 'Local Runtime bridge is no longer available');
  sendSessionTransportRecoverySnapshot(record);
}

function failGatewaySessionTransport(record: DesktopSessionRecord, error: GatewayClientError): void {
  if (record.closing || record.target.kind !== 'gateway_environment') return;
  if (record.transport_recovery_snapshot?.failure?.code === 'gateway_member_removed') return;
  const code = error.code === 'ATTACHMENT_REMOVED' ? 'gateway_member_removed'
    : error.code === 'GATEWAY_TARGET_UNAVAILABLE' ? 'gateway_target_unavailable' : 'gateway_unavailable';
  record.transport_recovery_snapshot = { generation: 0, revision: (record.transport_recovery_snapshot?.revision ?? 0) + 1,
    phase: 'failed', attempt_count: 0, failure: { code, error_name: 'GatewayClientError', technical_detail: code },
    actions: ['open_connection_center'] };
  recordGatewayAccessResult(record.target.connection_id, record.target.gateway_env_id,
    code === 'gateway_member_removed' ? 'member_removed' : code === 'gateway_target_unavailable' ? 'target_unavailable' : 'gateway_unavailable');
  sendSessionTransportRecoverySnapshot(record);
  if (record.gateway_member_transport) void closeRuntimeAttachmentTransport(record.gateway_member_transport);
}

function markSessionAppReady(
  sessionRecord: DesktopSessionRecord,
  payload: DesktopSessionAppReadyPayload,
): void {
  if (payload.state === 'connection_failed') {
    if (sessionRecord.lifecycle === 'opening' && !sessionRecord.closing) {
      void sessionRecord.diagnostics.recordLifecycle('session_protocol_failed', 'Env App could not establish its secure Runtime session.');
      void failOpeningSession(sessionRecord, new DesktopOperationFailureError(desktopOperationFailurePresentation({
        code: 'environment_open_failed', title: 'Environment Open Failed', titleKey: 'progress.environmentOpenFailedTitle',
        summary: 'The environment page loaded, but its secure Runtime session could not be established.',
        summaryKey: 'progress.environmentSessionFailed', targetLabel: sessionRecord.target.label,
        diagnostics: [{ channel: 'transport', label: 'Transport', text: sessionRecord.transport.kind }],
      })));
    }
    return;
  }
  if (!sessionRecord.closing && !sessionTransportRecoveryFailed(sessionRecord) && sessionRecord.target.kind === 'gateway_environment') {
    recordGatewayAccessResult(sessionRecord.target.connection_id, sessionRecord.target.gateway_env_id,
      payload.state === 'access_gate_interactive' ? 'runtime_authentication_required' : 'ready');
  }
  if (sessionRecord.lifecycle !== 'opening') {
    return;
  }
  sessionRecord.app_ready_state = payload.state;
  sessionRecord.app_ready_timings = payload.timings;
  sessionRecord.env_app_ready = true;
  void sessionRecord.diagnostics.recordLifecycle(
    'session_app_ready',
    payload.state === 'runtime_connected'
      ? 'Env App runtime protocol connected.'
      : 'Env App access gate is interactive.',
    { state: payload.state, ...(payload.timings ?? {}) },
  );
  resolveSessionInitialLoadWhenReady(sessionRecord);
}

async function failOpeningSession(
  sessionRecord: DesktopSessionRecord,
  failure: string | Error,
): Promise<void> {
  if (sessionRecord.lifecycle !== 'opening') {
    return;
  }
  const error = failure instanceof Error
    ? failure
    : new Error(compact(failure) || 'Desktop could not open that environment window.');
  console.warn('[redeven:desktop-session] session open failed', {
    session_key: sessionRecord.session_key,
    target: sessionRecord.target.label,
    error: compact(error.message),
  });
  sessionRecord.initial_load_failure_message = compact(error.message) || 'Desktop could not open that environment window.';
  const reject = sessionRecord.reject_initial_load;
  sessionRecord.resolve_initial_load = null;
  sessionRecord.reject_initial_load = null;
  reject?.(error);
  const pending = runtimeRestartWindows.get(sessionRecord.root_window.webContentsID);
  await finalizeSessionClosure(sessionRecord.session_key, { preserveRoot: Boolean(pending), expectedSession: sessionRecord });
  // The restart restore owner presents its failure after this rejection. A
  // second navigation here can abort that status document and hide recovery.
}

async function waitForSessionInitialLoad(
  sessionRecord: DesktopSessionRecord,
): Promise<void> {
  const timeoutMessage = `Desktop timed out while opening ${sessionRecord.target.label}.`;
  const timeoutHandle = setTimeout(() => {
    void failOpeningSession(sessionRecord, timeoutMessage);
  }, DESKTOP_SESSION_INITIAL_LOAD_TIMEOUT_MS);
  try {
    await sessionRecord.initial_load_completion;
  } finally {
    clearTimeout(timeoutHandle);
  }
}

function elapsedSince(startedAtUnixMS: number, completedAtUnixMS: number | undefined): number | undefined {
  return completedAtUnixMS === undefined ? undefined : Math.max(0, completedAtUnixMS - startedAtUnixMS);
}

function recordEnvironmentOpenTiming(
  sessionRecord: DesktopSessionRecord,
  operation: DesktopLauncherOperationSnapshot | null,
  detail: Readonly<{
    runtime_probe_duration_ms?: number;
    runtime_probe_cache_decision?: RuntimeOpenPreflightCacheDecision;
    bridge_proxy_duration_ms?: number;
    desktop_model_source_duration_ms?: number;
  }> = {},
): void {
  const startedAt = sessionRecord.open_started_at_unix_ms;
  const rendererTimings = sessionRecord.app_ready_timings ?? {};
  void sessionRecord.diagnostics.recordLifecycle(
    'environment_open_timing',
    'Environment window became fully usable.',
    {
      total_duration_ms: Math.max(0, Date.now() - startedAt),
      ...(detail.runtime_probe_duration_ms !== undefined ? { runtime_probe_duration_ms: detail.runtime_probe_duration_ms } : {}),
      ...(detail.runtime_probe_cache_decision ? { runtime_probe_cache_decision: detail.runtime_probe_cache_decision } : {}),
      ...(detail.bridge_proxy_duration_ms !== undefined ? { bridge_proxy_duration_ms: detail.bridge_proxy_duration_ms } : {}),
      ...(detail.desktop_model_source_duration_ms !== undefined ? { desktop_model_source_duration_ms: detail.desktop_model_source_duration_ms } : {}),
      window_created_ms: elapsedSince(startedAt, sessionRecord.window_created_at_unix_ms),
      document_loaded_ms: elapsedSince(startedAt, sessionRecord.document_loaded_at_unix_ms),
      app_ready_state: sessionRecord.app_ready_state,
      ...rendererTimings,
      launcher_phases: operation?.open_timing?.completed_phases.map((phase) => ({
        phase: phase.phase,
        started_ms: Math.max(0, phase.started_at_unix_ms - startedAt),
        duration_ms: phase.duration_ms,
      })) ?? [],
    },
  );
}

function createSessionRootWindow(
  sessionKey: DesktopSessionKey,
  targetURL: string,
  diagnostics: DesktopDiagnosticsRecorder,
  options?: Readonly<{
    stealAppFocus?: boolean;
    sessionPartition?: string;
    presentOnReadyToShow?: boolean;
    deferInitialLoad?: boolean;
    onDidFinishLoad?: (win: BrowserWindow) => void;
    onDidFailLoad?: (details: Readonly<{
      win: BrowserWindow;
      errorCode: number;
      errorDescription: string;
      validatedURL: string;
      isMainFrame: boolean;
    }>) => void;
  }>,
): DesktopTrackedWindow {
  const rootWindow = createBrowserWindow({
    targetURL,
    stateKey: sessionWindowStateKey(sessionKey),
    role: 'session_root',
    diagnostics,
    stealAppFocus: options?.stealAppFocus,
    sessionPartition: options?.sessionPartition,
    presentOnReadyToShow: options?.presentOnReadyToShow,
    deferInitialLoad: options?.deferInitialLoad,
    onDidFinishLoad: options?.onDidFinishLoad,
    onDidFailLoad: options?.onDidFailLoad,
    onWindowOpen: (nextURL, parent, frameName) => {
      if (isAllowedSessionNavigation(sessionKey, nextURL)) {
        openSessionChildWindow(sessionKey, nextURL, parent, frameName);
      } else {
        openExternal(nextURL);
      }
    },
    onWillNavigate: (nextURL, event) => {
      const pending = runtimeRestartWindows.get(rootWindow.webContentsID);
      if (pending && (nextURL === pending.statusURL
        || nextURL === sessionRecordForWebContentsID(rootWindow.webContentsID)?.entry_url)) return;
      if (pending && rootWindow.browserWindow.webContents.getURL() === pending.statusURL) {
        event.preventDefault();
        if (nextURL === SESSION_RESTART_REOPEN_URL) void reopenRuntimeRestartWindow(pending);
        else if (nextURL === SESSION_RESTART_CENTER_URL) void openDesktopWelcomeWindow({
          entryReason: 'switch_environment', selectedEnvironmentID: pending.environmentID, stealAppFocus: true,
        });
        return;
      }
      const record = sessionsByKey.get(sessionKey);
      const action = record ? sessionRootNavigationAction(nextURL, record.allowed_base_url, record.entry_url) : 'block';
      if (action === 'allow') return;
      event.preventDefault();
      if (action === 'external') openExternal(nextURL);
    },
  });
  return rootWindow;
}

function desktopDiagnosticsStateDirForTarget(target: DesktopSessionTarget, startup: StartupReport): string {
  if (target.kind === 'local_environment') {
    return compact(startup.state_dir);
  }
  return path.join(app.getPath('userData'), 'session-diagnostics', desktopSessionStateKeyFragment(target.session_key));
}

async function prepareDesktopSessionTransport(transport: DesktopSessionTransport, gatewayMember?: RuntimeAttachmentTransport): Promise<void> {
  if (transport.proxyPolicy === 'gateway') {
    if (!gatewayMember) throw new Error('Gateway proxy transport is missing its session owner.');
    const webSession = session.fromPartition(transport.partition);
    installDesktopDiagnosticsHooks(webSession, undefined, undefined, false, transport.partition);
    await prepareRuntimeAttachmentPartition(webSession, gatewayMember);
    return;
  }
  if (transport.proxyPolicy !== 'direct') {
    const webSession = transport.partition ? session.fromPartition(transport.partition) : session.defaultSession;
    installDesktopDiagnosticsHooks(webSession, undefined, undefined, false, transport.partition);
    if (transport.partition) await webSession.setProxy({ mode: 'system' });
    return;
  }
  let task = directDesktopSessionTasks.get(transport.partition);
  if (!task) {
    task = (async () => {
      const webSession = session.fromPartition(transport.partition);
      installDesktopDiagnosticsHooks(webSession, undefined, undefined, false, transport.partition);
      await webSession.setProxy({ mode: 'direct' });
      return webSession;
    })();
    directDesktopSessionTasks.set(transport.partition, task);
    void task.catch(() => {
      if (directDesktopSessionTasks.get(transport.partition) === task) {
        directDesktopSessionTasks.delete(transport.partition);
      }
    });
  }
  await task;
}

async function releaseDesktopSessionTransport(transport: DesktopSessionTransport): Promise<void> {
  if (transport.proxyPolicy === 'system' && !transport.partition) {
    return;
  }
  const task = directDesktopSessionTasks.get(transport.partition);
  directDesktopSessionTasks.delete(transport.partition);
  const webSession = await (task ?? Promise.resolve(session.fromPartition(transport.partition))).catch(() => null);
  if (webSession) {
    await webSession.clearStorageData().catch(() => undefined);
  }
}

async function createSessionRecord(
  target: DesktopSessionTarget,
  startup: StartupReport,
  options: Readonly<{
    runtimeHandle?: DesktopSessionRuntimeHandle | null;
    attached?: boolean;
    stealAppFocus?: boolean;
    openStartedAtUnixMS?: number;
    runtimeLifecycleGenerationIdentityKeys?: readonly string[];
    runtimeLifecycleGenerationSnapshot?: string;
    transportRecovery?: RuntimePlacementBridgeSession | null;
    runtimeTargetKey?: string;
    reuseSessionWindow?: DesktopSessionRecord;
    restartHandoff?: RuntimeSessionHandoff;
    gatewayMember?: RuntimeAttachmentTransport;
    gatewayAttachmentVersion?: number;
  }> = {},
): Promise<DesktopSessionRecord> {
  const identityKeys = options.runtimeLifecycleGenerationIdentityKeys ?? [
    ...runtimeLifecycleIdentityKeysForTarget(target),
    ...(options.runtimeTargetKey ? [runtimeLifecycleIdentityKey(['runtime_target', options.runtimeTargetKey])] : []),
  ];
  const expectedGeneration = options.runtimeLifecycleGenerationSnapshot ?? runtimeLifecycleGenerationSnapshot(identityKeys);
  const assertRuntimeLifecycleGenerationUnchanged = (): void => {
    const currentGeneration = runtimeLifecycleGenerationSnapshot(identityKeys);
    if (
      currentGeneration !== expectedGeneration
    ) {
      console.warn('[redeven:desktop-session] session open canceled by lifecycle generation', {
        session_key: target.session_key,
        target: target.label,
        expected_generation: expectedGeneration,
        current_generation: currentGeneration,
      });
      throw new Error('Desktop canceled this Environment Open because Runtime maintenance started.');
    }
  };
  assertRuntimeLifecycleGenerationUnchanged();
  let transport: DesktopSessionTransport;
  try {
    transport = resolveDesktopSessionTransport(target, startup, {
      placementBridge: options.transportRecovery != null,
      gatewayMember: !!options.gatewayMember,
    });
  } catch (error) {
    if (target.kind === 'local_environment' && target.route === 'local_host') {
      const message = error instanceof Error ? error.message : String(error);
      throw localDesktopTransportFailure(target.label, message, [
        {
          channel: 'transport',
          label: 'Transport',
          text: 'native_local_bridge',
        },
        { channel: 'proxy_policy', label: 'Proxy policy', text: 'direct' },
        { channel: 'transport_contract', label: 'Transport contract', text: compact(message) || 'invalid trusted bridge state' },
      ]);
    }
    throw error;
  }
  if (options.reuseSessionWindow && (!liveTrackedBrowserWindow(options.reuseSessionWindow.root_window)
    || options.reuseSessionWindow.session_partition !== transport.partition)) {
    throw new Error('The retained Env App window cannot accept this session.');
  }
  await prepareDesktopSessionTransport(transport, options.gatewayMember);
  assertRuntimeLifecycleGenerationUnchanged();
  const diagnostics = options.reuseSessionWindow?.diagnostics ?? new DesktopDiagnosticsRecorder();
  await diagnostics.configureRuntime(startup, transport.allowedBaseURL, {
    stateDirOverride: desktopDiagnosticsStateDirForTarget(target, startup),
  });
  const entryURL = transport.entryURL;
  const safeEntryURL = stripSensitiveURLPayload(entryURL) || entryURL;
  const safeAllowedBaseURL = stripSensitiveURLPayload(transport.allowedBaseURL) || transport.allowedBaseURL;
  const safeDisplayURL = stripSensitiveURLPayload(transport.displayURL) || startup.local_ui_url;
  const sessionPartition = transport.partition;
  const initialLoad = createInitialLoadDeferred();
  let sessionRecord!: DesktopSessionRecord;
  assertRuntimeLifecycleGenerationUnchanged();
  const rootWindow = options.reuseSessionWindow?.root_window ?? createSessionRootWindow(target.session_key, entryURL, diagnostics, {
    stealAppFocus: options.stealAppFocus,
    sessionPartition,
    // A password-protected external target must expose its unlock gate before
    // the renderer can report app readiness; keeping it hidden would deadlock
    // the open action while the user is waiting for the password form.
    presentOnReadyToShow: startup.password_required === true,
    deferInitialLoad: true,
    onDidFinishLoad: () => {
      const current = sessionRecordForWebContentsID(sessionRecord.root_window.webContentsID);
      if (!current || current.closing || current.root_window.browserWindow.webContents.getURL() !== current.entry_url) return;
      current.document_loaded_at_unix_ms = Date.now();
      void current.diagnostics.recordLifecycle(
        'session_document_loaded',
        'Session document finished loading; waiting for Env App readiness.',
      );
    },
    onDidFailLoad: (details) => {
      const current = sessionRecordForWebContentsID(sessionRecord.root_window.webContentsID);
      if (!details.isMainFrame || !current || current.closing || details.validatedURL !== current.entry_url) return;
      const { transport, target } = current;
      console.warn('[redeven:desktop-session] session document failed to load', {
        session_key: target.session_key,
        target: target.label,
        error_code: details.errorCode,
        error: details.errorDescription,
        url: stripSensitiveURLPayload(details.validatedURL) || safeEntryURL,
      });
      if (transport.proxyPolicy === 'direct') {
        void failOpeningSession(
          current,
          localDesktopTransportFailure(target.label, details.errorDescription, [
            {
              channel: 'transport',
              label: 'Transport',
              text: transport.kind,
            },
            {
              channel: 'proxy_policy',
              label: 'Proxy policy',
              text: transport.proxyPolicy,
            },
            { channel: 'chromium_error', label: 'Chromium error', text: `${details.errorCode}: ${details.errorDescription}` },
          ]),
        );
        return;
      }
      void failOpeningSession(
        current,
        sessionOpenFailureMessage(stripSensitiveURLPayload(details.validatedURL) || safeEntryURL, details.errorDescription),
      );
    },
  });
  sessionRecord = {
    document_generation: crypto.randomUUID(),
    gateway_member_transport: options.gatewayMember,
    gateway_attachment_version: options.gatewayAttachmentVersion,
    runtime_target_key: options.runtimeTargetKey,
    restart_capable: false,
    restart_handoff: options.restartHandoff,
    session_key: target.session_key,
    target,
    startup,
    transport,
    entry_url: entryURL,
    display_url: transport.displayURL,
    allowed_base_url: safeAllowedBaseURL,
    root_window: rootWindow,
    child_windows: new Map(),
    codespace_browser: new CodeSpaceBrowserSessions(),
    codespace_native: new Map(),
    web_service_windows: new Map(),
    web_service_loopback_gateways: new Map(),
    session_partition: sessionPartition,
    diagnostics,
    runtime_handle: options.runtimeHandle ?? null,
    transport_recovery_session: null,
    transport_recovery_snapshot: options.transportRecovery?.getRecoverySnapshot() ?? null,
    unsubscribe_transport_recovery: null,
    steal_app_focus_on_ready: options.stealAppFocus === true,
    lifecycle: 'opening',
    initial_load_completion: initialLoad.promise,
    resolve_initial_load: initialLoad.resolve,
    reject_initial_load: initialLoad.reject,
    app_ready_state: '',
    env_app_ready: false,
    open_started_at_unix_ms: options.openStartedAtUnixMS ?? Date.now(),
    window_created_at_unix_ms: Date.now(),
    initial_load_failure_message: '',
    closing: false,
  };

  options.restartHandoff?.bind(sessionRecord.document_generation);
  if (!liveTrackedBrowserWindow(rootWindow)) throw new Error('The Env App window was closed.');
  sessionsByKey.set(target.session_key, sessionRecord);
  sessionKeyByWebContentsID.set(rootWindow.webContentsID, target.session_key);
  if (options.gatewayMember) {
    sessionRecord.gateway_failure_unsubscribe = options.gatewayMember.subscribe(snapshot => {
      if (snapshot.state === 'failed') failGatewaySessionTransport(sessionRecord, new GatewayClientError('GATEWAY_UNREACHABLE', 'Gateway member access requires attention.'));
    });
  }
  // Register the native owner before the Env App acquires its business session.
  // Opening an unrelated Gateway or public transport must not establish it.
  if (transport.kind === 'native_local_bridge' || transport.kind === 'placement_bridge') {
    const localRecord = localEnvironmentRuntimeRecord;
    const bridgeRecord = runtimePlacementBridgeRegistry.values().find(record =>
      record.startup.runtime_control?.base_url === startup.runtime_control?.base_url
      && record.startup.runtime_control?.token === startup.runtime_control?.token);
    const record = bridgeRecord ?? (localRecord?.startup.runtime_control?.base_url === startup.runtime_control?.base_url
      && localRecord?.startup.runtime_control?.token === startup.runtime_control?.token ? localRecord : null);
    if (record) {
      const preferences = await loadDesktopPreferencesCached();
      await ensureTessivenHost({ record, local_environment: record === localRecord ? preferences.local_environment : null })
        .catch(() => console.warn('Tessiven Desktop source is unavailable for this Runtime.'));
    }
  }
  void rootWindow.browserWindow.loadURL(entryURL).catch(error => failOpeningSession(sessionRecord, error));
  if (options.transportRecovery) {
    attachSessionTransportRecovery(sessionRecord, options.transportRecovery);
  }
  if (!options.reuseSessionWindow) {
    rootWindow.browserWindow.on('focus', () => {
      const current = sessionRecordForWebContentsID(rootWindow.webContentsID);
      if (current) lastFocusedSessionKey = current.session_key;
    });
    rootWindow.browserWindow.on('closed', () => {
      const current = sessionRecordForWebContentsID(rootWindow.webContentsID);
      const pending = runtimeRestartWindows.get(rootWindow.webContentsID);
      pending?.handoff.dispose();
      runtimeRestartWindows.delete(rootWindow.webContentsID);
      sessionKeyByWebContentsID.delete(rootWindow.webContentsID);
      if (current) void finalizeSessionClosure(current.session_key, { expectedSession: current });
    });
  }

  recordWindowLifecycle(
    diagnostics,
    target.kind === 'local_environment'
      ? options.attached === true
        ? 'runtime_attached'
        : 'runtime_started'
      : target.kind === 'ssh_environment'
        ? 'ssh_environment_connected'
        : target.kind === 'gateway_environment'
          ? 'gateway_environment_connected'
        : 'external_target_connected',
    target.kind === 'local_environment'
      ? options.attached === true
        ? target.local_environment_kind === 'controlplane'
          ? 'desktop attached to an existing Provider environment runtime'
          : 'desktop attached to an existing Local Environment runtime'
        : target.local_environment_kind === 'controlplane'
          ? 'desktop opened a Provider environment session'
          : 'desktop opened a Local Environment session'
      : target.kind === 'ssh_environment'
        ? 'desktop opened an SSH-bootstrapped environment session'
        : target.kind === 'gateway_environment'
          ? 'desktop opened an environment session through a Gateway'
        : 'desktop connected to an external Redeven Local UI target',
    {
      target_url: safeDisplayURL,
      transport_kind: transport.kind,
      proxy_policy: transport.proxyPolicy,
      attached: options.attached === true,
      effective_run_mode: startup.effective_run_mode ?? '',
    },
  );
  broadcastDesktopWelcomeSnapshots();
  return sessionRecord;
}

async function finalizeSessionClosure(
  sessionKey: DesktopSessionKey,
  options: Readonly<{
    closeWindows?: boolean;
    preserveRoot?: boolean;
    expectedSession?: DesktopSessionRecord;
    reason?: 'runtime_start' | 'runtime_stop' | 'runtime_restart' | 'runtime_update';
  }> = {},
): Promise<void> {
  const sessionRecord = sessionsByKey.get(sessionKey);
  if (!sessionRecord || (options.expectedSession && options.expectedSession !== sessionRecord)) return;
  const existingTask = sessionCloseTasks.get(sessionKey);
  if (existingTask) return existingTask;

  const task = (async () => {
    const wasOpening = sessionRecord.lifecycle === 'opening';
    sessionRecord.closing = true;
    sessionRecord.lifecycle = 'closing';
    sessionRecord.unsubscribe_transport_recovery?.();
    sessionRecord.unsubscribe_transport_recovery = null;
    sessionRecord.transport_recovery_session = null;
    if (wasOpening && (sessionRecord.resolve_initial_load || sessionRecord.reject_initial_load)) {
      const message = sessionRecord.initial_load_failure_message
        || `Desktop closed ${sessionRecord.target.label} before it finished opening.`;
      sessionRecord.initial_load_failure_message = message;
      const reject = sessionRecord.reject_initial_load;
      sessionRecord.resolve_initial_load = null;
      sessionRecord.reject_initial_load = null;
      reject?.(new Error(message));
    }
    sessionsByKey.delete(sessionKey);
    if (lastFocusedSessionKey === sessionKey) {
      lastFocusedSessionKey = null;
    }

    sessionKeyByWebContentsID.delete(sessionRecord.root_window.webContentsID);
    for (const childWindow of sessionRecord.child_windows.values()) {
      sessionKeyByWebContentsID.delete(childWindow.webContentsID);
      const browserWindow = liveTrackedBrowserWindow(childWindow);
      if (options.closeWindows !== false && browserWindow) {
        browserWindow.destroy();
      }
    }
    sessionRecord.child_windows.clear();

    await sessionRecord.codespace_browser.close();
    const nativeCodeSpaces = Array.from(sessionRecord.codespace_native.values());
    sessionRecord.codespace_native.clear();
    await Promise.all(nativeCodeSpaces.map((owner) => owner.close(options.closeWindows !== false)));

    for (const webServiceWindow of sessionRecord.web_service_windows.values()) {
      sessionKeyByWebContentsID.delete(webServiceWindow.webContentsID);
      const browserWindow = liveTrackedBrowserWindow(webServiceWindow);
      if (options.closeWindows !== false && browserWindow) browserWindow.destroy();
      else {
        const controller = webServiceBrowserByToolbarWebContentsID.get(webServiceWindow.webContentsID);
        if (controller) clearWebServiceWindowPartition(controller.partition);
      }
    }
    sessionRecord.web_service_windows.clear();
    await Promise.all(Array.from(sessionRecord.web_service_loopback_gateways.values(), (gateway) => gateway.close()));
    sessionRecord.web_service_loopback_gateways.clear();

    const rootWindow = liveTrackedBrowserWindow(sessionRecord.root_window);
    if (options.closeWindows !== false && !options.preserveRoot && rootWindow) {
      rootWindow.destroy();
    }

    broadcastDesktopWelcomeSnapshots();
    recordWindowLifecycle(
      sessionRecord.diagnostics,
      'session_closed',
      'desktop closed an environment session',
      {
        session_key: sessionRecord.session_key,
        target_kind: sessionRecord.target.kind,
        reason: options.reason ?? 'window_closed',
      },
    );

    await sessionRecord.bridge_lease?.release();
    sessionRecord.bridge_lease = undefined;

    if (sessionRecord.gateway_member_transport) {
      sessionRecord.gateway_failure_unsubscribe?.();
      await closeRuntimeAttachmentTransport(sessionRecord.gateway_member_transport);
      sessionRecord.gateway_member_transport = undefined;
    }


    sessionRecord.runtime_handle = null;
    sessionRecord.diagnostics.clearRuntime();
    await releaseDesktopSessionTransport(sessionRecord.transport);
  })().finally(() => {
    sessionCloseTasks.delete(sessionKey);
  });

  sessionCloseTasks.set(sessionKey, task);
  await task;
}

async function closeUtilityWindow(kind: DesktopUtilityWindowKind): Promise<void> {
  const windowRecord = utilityWindows.get(kind) ?? null;
  const win = liveTrackedBrowserWindow(windowRecord);
  if (!windowRecord || !win) {
    if (windowRecord) {
      utilityWindowKindByWebContentsID.delete(windowRecord.webContentsID);
    }
    utilityWindows.delete(kind);
    return;
  }
  utilityWindows.delete(kind);
  utilityWindowKindByWebContentsID.delete(windowRecord.webContentsID);
  if (!win.isDestroyed()) {
    win.close();
  }
}

async function openUtilityWindow(
  kind: DesktopUtilityWindowKind,
  options: OpenDesktopWelcomeOptions = {},
): Promise<DesktopLauncherActionResult> {
  setLauncherViewState(options);

  const existing = liveUtilityWindow(kind);
  if (existing) {
    await emitDesktopWelcomeSnapshot(kind);
    presentAppWindow(existing, { stealAppFocus: options.stealAppFocus });
    updateControlPlaneSyncPoller();
    updateGatewaySyncPoller();
    updateWelcomeRuntimePoller();
    if (kind === 'launcher') {
      void syncVisibleControlPlanesIfNeeded();
      void syncVisibleGatewaysIfNeeded();
      void pollWelcomeRuntimeState();
    }
    return launcherActionSuccess('focused_utility_window', {
      utilityWindowKind: kind,
    });
  }

  const win = createBrowserWindow({
    targetURL: desktopWelcomePageURL(),
    stateKey: utilityWindowStateKey(),
    role: 'launcher',
    stealAppFocus: options.stealAppFocus,
    onClosed: (closedWindow) => {
      void releaseRuntimeFlowerBridge();
      environmentSettingsConnections.destroy(closedWindow.webContentsID);
      gatewayManagementConnections.destroy(closedWindow.webContentsID);
      utilityWindows.delete(kind);
      utilityWindowKindByWebContentsID.delete(closedWindow.webContentsID);
      updateControlPlaneSyncPoller();
      updateGatewaySyncPoller();
      updateWelcomeRuntimePoller();
    },
  });

  utilityWindows.set(kind, win);
  utilityWindowKindByWebContentsID.set(win.webContentsID, kind);
  if (kind === 'launcher') {
    win.browserWindow.on('focus', () => {
      void pollWelcomeRuntimeState();
      void syncVisibleControlPlanesIfNeeded();
      void syncVisibleGatewaysIfNeeded();
    });
  }
  updateControlPlaneSyncPoller();
  updateGatewaySyncPoller();
  updateWelcomeRuntimePoller();
  if (kind === 'launcher') {
    void syncVisibleControlPlanesIfNeeded();
    void syncVisibleGatewaysIfNeeded();
    void pollWelcomeRuntimeState();
  }
  return launcherActionSuccess('opened_utility_window', {
    utilityWindowKind: kind,
  });
}

async function openDesktopWelcomeWindow(options: OpenDesktopWelcomeOptions = {}): Promise<void> {
  await openUtilityWindow('launcher', options);
}

async function completeDesktopStartup(startupPreferences: DesktopPreferences): Promise<void> {
  if (redevenCloudCleanupIssue) {
    setLauncherViewState({
      surface: 'connect_environment',
      entryReason: 'app_launch',
      issue: redevenCloudCleanupIssue,
    });
  }
  if (desktopPlatformCapabilities.wsl_environment) {
    await refreshDesktopWSLDiscovery();
  }
  await reinstallTargetCoordinator().discardUnstartedJournals();
  const localRuntimeAutoStart = autoStartLocalRuntimeOnDesktopLaunch(startupPreferences);
  if (pendingDesktopDeepLinks.length > 0) {
    while (pendingDesktopDeepLinks.length > 0) {
      const nextDeepLink = pendingDesktopDeepLinks.shift();
      if (!nextDeepLink) {
        continue;
      }
      await handleDesktopDeepLink(nextDeepLink);
    }
    if (openSessionSummaries().length <= 0 && !liveUtilityWindow('launcher')) {
      await openDesktopWelcomeWindow({ entryReason: 'app_launch' });
    }
    await localRuntimeAutoStart;
    return;
  }
  await openDesktopWelcomeWindow({ entryReason: 'app_launch' });
  await localRuntimeAutoStart;
}

async function autoStartLocalRuntimeOnDesktopLaunch(loadedPreferences?: DesktopPreferences): Promise<void> {
  if (!desktopPlatformCapabilities.native_local_environment || !desktopAutoStartRuntimeEnabled()) {
    return;
  }
  try {
    const preferences = loadedPreferences ?? await loadDesktopPreferencesCached();
    const environment = preferences.local_environment;
    const placement = localHostRuntimeLifecyclePlacement(environment);
    const result = await runEnvironmentRuntimeLifecycleFromLauncher({
      kind: 'start_environment_runtime',
      environment_id: environment.id,
      label: environment.label,
      runtime_target_id: desktopRuntimeTargetID({ kind: 'local_host' }, placement, environment.id),
      host_access: { kind: 'local_host' },
      placement,
      operation_key: `${environment.id}:auto_start`,
    });
    const repaired = result.ok || result.failure?.code !== 'runtime_update_required'
      ? result
      : await runEnvironmentRuntimeLifecycleFromLauncher({
          kind: 'update_environment_runtime',
          environment_id: environment.id,
          label: environment.label,
          runtime_target_id: desktopRuntimeTargetID({ kind: 'local_host' }, placement, environment.id),
          host_access: { kind: 'local_host' },
          placement,
          force_runtime_update: true,
          operation_key: `${environment.id}:auto_repair`,
        });
    if (!repaired.ok) {
      throw new DesktopOperationFailureError(repaired.failure ?? desktopOperationFailurePresentation({
          code: 'local_runtime_launch_failed',
          title: 'Local Environment startup failed',
          summary: repaired.message,
          targetLabel: environment.label,
        }));
    }
    await refreshWelcomeRuntimeHealthForEnvironment(environment.id, {
      force: true,
    });
    resetLauncherIssueState();
    broadcastDesktopWelcomeSnapshots();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const structuredFailure = isDesktopOperationFailureError(error) ? error.presentation : undefined;
    const diagnosticLines = (structuredFailure?.diagnostics ?? []).flatMap((diagnostic) => [
      `${diagnostic.channel}:`,
      diagnostic.text,
    ]);
    const reinstallRequired = structuredFailure?.code === 'reinstall_required';
    console.warn(`[redeven:desktop-startup] Local runtime auto-start failed: ${safeLogText(message, 512)}`);
    const preferences = await loadDesktopPreferencesCached().catch(() => null);
    if (reinstallRequired && preferences) {
      await markReinstallTargetRequired(preferences.local_environment.id, {
        gatewayID: '',
        reason: message,
      });
    }
    setLauncherViewState({
      surface: 'connect_environment',
      entryReason: reinstallRequired ? 'blocked' : 'app_launch',
      issue: {
        scope: reinstallRequired ? 'local_environment' : 'startup',
        code: reinstallRequired ? 'needs_reinstall' : structuredFailure?.code ?? 'local_environment_startup_failed',
        title: reinstallRequired
          ? 'Local Environment reinstall required'
          : 'Local Environment startup failed',
        title_key: reinstallRequired
          ? 'confirm.reinstallTargetTitle'
          : 'issue.startupFailedTitle',
        message: reinstallRequired
          ? 'This Local Environment has incompatible state. Reinstall is the only safe recovery.'
          : 'Redeven could not start this environment. Try again.',
        message_key: reinstallRequired
          ? 'confirm.reinstallRequiredDescription'
          : 'environmentOpenFlow.startFailedDetail',
        diagnostics_copy: [
          'status: blocked',
          `code: ${structuredFailure?.code ?? 'local_environment_startup_failed'}`,
          `message: ${message}`,
          ...diagnosticLines,
        ].join('\n'),
        target_url: '',
        environment_id: preferences?.local_environment.id,
      },
    });
    broadcastDesktopWelcomeSnapshots();
  }
}

function controlPlaneIssueForError(
  error: unknown,
  fallbackMessage: string,
): DesktopWelcomeIssue {
  if (error instanceof DesktopProviderRequestError) {
    return buildControlPlaneIssue(
      error.code,
      String(error.message ?? '').trim() || fallbackMessage,
      {
        cloudOrigin: error.cloudOrigin,
        status: error.status,
      },
    );
  }

  const message = error instanceof Error ? error.message : String(error);
  return buildControlPlaneIssue(
    'control_plane_request_failed',
    message || fallbackMessage,
  );
}

function preferredEnvironmentID(preferences: DesktopPreferences): string {
  if (lastFocusedSessionKey) {
    const sessionRecord = liveSession(lastFocusedSessionKey);
    const target = sessionRecord?.target;
    if (target?.kind === 'local_environment') {
      if (target.cloud_origin && target.env_public_id) {
        const providerEnvironment = preferences.cloud_environments.find((environment) => (
          environment.cloud_origin === target.cloud_origin
          && environment.cloud_id === target.cloud_id
          && environment.env_public_id === target.env_public_id
        )) ?? null;
        if (providerEnvironment) {
          return providerEnvironment.id;
        }
      }
      if (findLocalEnvironmentByID(preferences, target.environment_id)) {
        return target.environment_id;
      }
    }
  }
  return preferences.local_environment.id || (preferences.cloud_environments[0]?.id ?? '');
}

async function openAdvancedSettingsWindow(): Promise<void> {
  if (!desktopPlatformCapabilities.native_local_environment) {
    await openDesktopWelcomeWindow({
      surface: 'connect_environment',
      stealAppFocus: true,
    });
    return;
  }
  const preferences = await loadDesktopPreferencesCached();
  await openDesktopWelcomeWindow({
    surface: 'environment_settings',
    selectedEnvironmentID: preferredEnvironmentID(preferences),
    stealAppFocus: true,
  });
}

async function prepareExternalTarget(targetURL: string): Promise<PreparedExternalTargetResult> {
  try {
    const result = await probeExternalLocalUIStartup(targetURL);
    if (!result.ok) {
      return {
        ok: false,
        entryReason: 'connect_failed',
        issue: { ...buildRemoteConnectionIssue(
          targetURL,
          `external_target_${result.failure.kind}`,
          'Desktop could not reach that Redeven Environment. Make sure the target host is exposing Redeven Local UI and that its port is reachable from this device.',
        ), message_key: result.failure.kind === 'tls_error' ? 'issue.runtimeCertificateInvalid'
          : result.failure.kind === 'protocol_mismatch' ? 'issue.runtimeProtocolMismatch'
            : result.failure.kind === 'invalid_response' ? 'issue.runtimeResponseInvalid' : 'issue.runtimeUnreachable' },
      };
    }
    const startup = result.value;
    return {
      ok: true,
      startup,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      entryReason: 'connect_failed',
      issue: buildRemoteConnectionIssue(
        targetURL,
        'external_target_invalid',
        message || 'Desktop target is invalid.',
      ),
    };
  }
}

type ManagedTargetLaunch = Exclude<Awaited<ReturnType<typeof startManagedRuntime>>, Readonly<{ kind: 'blocked' }>>;

type PreparedManagedTargetResult = Readonly<
  | { ok: true; launch: ManagedTargetLaunch }
  | { ok: false; issue: DesktopWelcomeIssue }
>;

async function prepareManagedEnvironmentRuntime(input: Readonly<{
  environment: DesktopLocalEnvironmentState;
  signal?: AbortSignal;
  local_ui_bind?: string;
  force_runtime_update?: boolean;
  runtime_process_intent?: 'start' | 'restart' | 'update';
  before_runtime_replacement?: () => Promise<void>;
  on_progress?: (progress: ManagedRuntimeProgress) => void;
}>): Promise<PreparedManagedTargetResult> {
  const launchPlan = buildDesktopRuntimeLaunchPlan(input.environment, process.env, {
    localUIBind: input.local_ui_bind,
    bootstrap: null,
  });

  const runtimeEnv = {
    ...launchPlan.env,
    ...bundledComputerResources(),
  };
  const launch = await startManagedRuntime({
    executablePath: bundledRuntimeExecutablePath(),
    runtimeArgs: launchPlan.args,
    env: runtimeEnv,
    runtimeRoot: launchPlan.state_layout.stateDir,
    stateRoot: launchPlan.state_layout.stateRoot,
    forceRuntimeUpdate: input.force_runtime_update === true,
    runtimeProcessIntent: input.runtime_process_intent,
    beforeRuntimeReplacement: input.before_runtime_replacement,
    startupSecretsStdin: launchPlan.startup_secrets_stdin,
    signal: input.signal,
    tempRoot: app.getPath('temp'),
    onProgress: input.on_progress,
    onLog: (stream, chunk) => {
      const message = compact(chunk);
      if (message) {
        console.log(`[redeven:${stream}] ${message}`);
      }
    },
  });
  if (launch.kind === 'blocked') {
    const failure = desktopOperationFailureFromBlockedLaunchReport({
      report: launch.blocked,
      targetLabel: input.environment.label,
    });
    if (failure) {
      throw failure;
    }
    return {
      ok: false,
      issue: {
        ...buildBlockedLaunchIssue(launch.blocked),
        environment_id: input.environment.id,
      },
    };
  }
  const bridge = await probeLocalRuntimeBridgeHealth(launch.managedRuntime.startup, {
    timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
    signal: input.signal,
  });
  if (!bridge.ok) {
    if (launch.spawned) {
      await launch.managedRuntime.stop().catch(() => undefined);
    }
    throw new Error(createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale)
      .t('runtimeMessage.runtimeStatusCouldNotBeVerified'));
  }
  return {
    ok: true,
    launch: {
      ...launch,
      managedRuntime: {
        ...launch.managedRuntime,
        startup: {
          ...launch.managedRuntime.startup,
          ...bridge.value,
          local_ui_bridge_url: launch.managedRuntime.startup.local_ui_bridge_url,
        },
      },
    },
  };
}

async function attachLocalEnvironmentRuntime(
  environment: DesktopLocalEnvironmentState,
): Promise<LocalEnvironmentRuntimeRecord | null> {
  const verifiedRecord = await verifyCurrentLocalEnvironmentRuntimeRecord(environment);
  if (verifiedRecord) {
    return verifiedRecord;
  }

  const attachedRuntime = await attachManagedRuntimeFromStatus({
    executablePath: bundledRuntimeExecutablePath(),
    runtimeRoot: localEnvironmentRuntimeRoot(environment),
    stateRoot: localEnvironmentStateRoot(),
    runtimeAttachTimeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
    runtimeStartupTimeoutMs: DESKTOP_RUNTIME_STARTUP_TIMEOUT_MS,
  });
  if (!attachedRuntime) {
    return null;
  }
  const bridge = await probeLocalRuntimeBridgeHealth(attachedRuntime.startup, {
    timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
  });
  if (!bridge.ok) {
    return null;
  }
  return updateLocalEnvironmentRuntimeRecord(
    environment,
    {
      ...attachedRuntime.startup,
      ...bridge.value,
      local_ui_bridge_url: attachedRuntime.startup.local_ui_bridge_url,
    },
    desktopSessionRuntimeHandleFromManagedRuntime(attachedRuntime),
  );
}

let runtimeFlowerBridgeLease: RuntimePlacementBridgeLease | undefined;
async function releaseRuntimeFlowerBridge(): Promise<void> {
  const lease = runtimeFlowerBridgeLease;
  runtimeFlowerBridgeLease = undefined;
  await lease?.release();
}

async function ensureWSLRuntimeFlowerTarget(preferences: DesktopPreferences, prepareModels = true): Promise<RuntimeFlowerTarget> {
  const targetID = preferences.default_flower_runtime_target_id;
  const target = preferences.saved_runtime_targets.find(candidate => candidate.id === targetID);
  if (!target || target.host_access.kind !== 'wsl_host') throw new Error('Choose a default WSL Environment before opening Redi.');
  if (runtimeFlowerBridgeLease && (!runtimeFlowerBridgeLease.active || runtimeFlowerBridgeLease.record.environment_id !== target.id)) {
    await releaseRuntimeFlowerBridge();
  }
  if (!runtimeFlowerBridgeLease) {
    let lease = await acquireEnvironmentManagementConnection(target.id, 'flower');
    if (!lease) {
      const lifecycleResult = await startEnvironmentRuntimeFromLauncher({
        kind: 'start_environment_runtime', environment_id: target.id, runtime_target_id: target.id,
        placement_target_id: target.id, label: target.label, host_access: target.host_access, placement: target.placement,
      });
      if (!lifecycleResult.ok) throw new Error(lifecycleResult.message);
      lease = await acquireEnvironmentManagementConnection(target.id, 'flower');
    }
    if (!lease) throw new Error(`${target.label} did not become ready for Redi.`);
    try { assertRuntimeFlowerCompatible(lease.record.startup.runtime_service); }
    catch (error) { await lease.release(); throw error; }
    runtimeFlowerBridgeLease = lease;
  }
  if (prepareModels) await prepareDesktopModels(runtimeFlowerBridgeLease);
  return { record: runtimeFlowerBridgeLease.record, local_environment: null };
}

async function ensureRuntimeFlowerRecordUncoalesced(preferences: DesktopPreferences, prepareModels = true): Promise<RuntimeFlowerTarget> {
  if (desktopPlatformCapabilities.wsl_environment) {
    return ensureWSLRuntimeFlowerTarget(preferences, prepareModels);
  }
  const environment = preferences.local_environment;
  const targetKey = localHostRuntimeLifecycleTargetKey(environment);
  const attachReadyRecord = async (): Promise<RuntimeFlowerTarget | null> => {
    const attached = await attachLocalEnvironmentRuntime(environment);
    if (!attached) {
      return null;
    }
    const runtimePlan = buildDesktopLocalRuntimeOpenPlan(
      { kind: 'local_environment' },
      attached.startup,
    );
    if (runtimePlan.requires_restart) {
      throw new Error('Initialize this environment before restarting it.');
    }
    if (!runtimePlan.can_open) {
      throw new Error(runtimePlan.message || 'Local Runtime is not ready to open Redi.');
    }
    assertRuntimeFlowerCompatible(attached.startup.runtime_service);
    return {
      record: attached,
      local_environment: environment,
    };
  };
  const reattachAfterLifecycle = async (missingMessage: string): Promise<RuntimeFlowerTarget> => {
    const target = await attachReadyRecord();
    if (!target) {
      throw new Error(missingMessage);
    }
    runtimeFlowerAccessCookies.delete(runtimeFlowerBaseURL(target.record));
    return target;
  };

  const activeLifecycle = runtimeLifecycleCoordinator.active(targetKey);
  if (
    activeLifecycle
    && (
      activeLifecycle.intent === 'start'
      || activeLifecycle.intent === 'restart'
      || activeLifecycle.intent === 'update'
    )
  ) {
    markRuntimeLifecyclePresentationContext(activeLifecycle, 'flower_warmup');
    const lifecycleResult = await runtimeLifecycleCoordinator.waitForReadyMutation<DesktopLauncherActionResult>(targetKey);
    if (!lifecycleResult) {
      throw new Error('The local Runtime lifecycle operation ended before Redi could join it.');
    }
    requireSuccessfulRuntimeFlowerLifecycle(lifecycleResult);
    return reattachAfterLifecycle(
      'The local Runtime lifecycle operation completed without an attachable Runtime Service.',
    );
  }
  if (activeLifecycle?.intent === 'stop' || activeLifecycle?.intent === 'reinstall') {
    throw new RuntimeLifecycleInProgressError(activeLifecycle);
  }

  if (activeLifecycle) {
    try {
      const attachedTarget = await attachReadyRecord();
      if (attachedTarget) {
        return attachedTarget;
      }
    } catch {
      throw new RuntimeLifecycleInProgressError(activeLifecycle);
    }
    throw new RuntimeLifecycleInProgressError(activeLifecycle);
  }

  const attachedTarget = await attachReadyRecord();
  if (attachedTarget) {
    return attachedTarget;
  }

  const placement = localHostRuntimeLifecyclePlacement(environment);
  const targetID = desktopRuntimeTargetID({ kind: 'local_host' }, placement, environment.id);
  const lifecycleResult = await runEnvironmentRuntimeLifecycleFromLauncher({
    kind: 'start_environment_runtime',
    environment_id: environment.id,
    label: environment.label,
    runtime_target_id: targetID,
    host_access: { kind: 'local_host' },
    placement,
    operation_key: `${targetID}:flower_warmup`,
  }, {
    presentationContext: 'flower_warmup',
  });
  requireSuccessfulRuntimeFlowerLifecycle(lifecycleResult);
  return reattachAfterLifecycle(
    'Desktop started the local Runtime, but Redi could not attach to its Runtime Service.',
  );
}

// Tessiven borrows existing connection leases; the registry remains their owner.
const tessivenConnectionLeases = new Map<string, RuntimePlacementBridgeLease>();
function tessivenRuntimeGeneration(value: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex');
}
function tessivenRuntimeIdentity(
  startup: StartupReport | undefined,
): string | undefined {
  return (
    startup?.runtime_service?.bindings?.cloud_link
      ?.local_environment_public_id || undefined
  );
}
async function tessivenRuntimeInventory(
  source: RuntimeFlowerTarget,
  signal: AbortSignal,
  directOnly = false,
): Promise<TessivenRuntimeInventory> {
  const preferences = await loadDesktopPreferencesCached();
  const paths: TessivenRuntimePath[] = [];
  const sources: TessivenRuntimeInventory['sources'] = [
    { source: 'desktop', location: 'current_device', state: 'available' },
  ];
  const direct = [
    {
      id: preferences.local_environment.id,
      label: preferences.local_environment.label,
      host_access: { kind: 'local_host' } as DesktopRuntimeHostAccess,
      placement: localHostRuntimeLifecyclePlacement(
        preferences.local_environment,
      ),
      updated: 0,
      local: true,
    },
    ...preferences.saved_runtime_targets.map((target) => ({
      ...target,
      updated: target.updated_at_ms,
      local: false,
    })),
  ];
  for (const saved of direct) {
    const runtimeRef = saved.local
      ? desktopRuntimeConnectionTargetID('local_environment', saved.id)
      : runtimeConnectionTargetIDForSavedTarget(
          saved.host_access,
          saved.id as DesktopRuntimeTargetID,
        );
    const bridge = runtimePlacementBridgeRegistry.get(
      saved.id as DesktopRuntimeTargetID,
    );
    const local = saved.local
      ? currentLocalEnvironmentRuntimeRecord(preferences.local_environment)
      : null;
    const record = bridge ?? local;
    const presence =
      welcomeRuntimeHealthStore.snapshot().managedRuntimePresenceByTargetID[
        runtimeRef
      ] ??
      managedRuntimePresence({
        targetID: runtimeRef,
        placementTargetID: saved.id as DesktopRuntimeTargetID,
        kind: runtimeTargetKindForHostAccess(saved.host_access),
        environmentID: saved.id,
        label: saved.label,
        runtimeKey: saved.id,
        hostAccess: saved.host_access,
        placement: saved.placement,
        running: !!record,
        localUIURL: record?.startup.local_ui_url ?? '',
        runtimePlatform: record?.startup.runtime_platform,
        runtimeLinuxDistribution: record?.startup.runtime_linux_distribution,
        runtimeService: record?.startup.runtime_service,
        runtimeControlStatus: record?.startup.runtime_control
          ? desktopRuntimeControlStatusAvailable()
          : defaultRuntimeControlStatusForRunningState(!!record),
      });
    const target: TessivenRuntimeTarget = {
      runtime_ref: runtimeRef,
      generation: tessivenRuntimeGeneration([
        saved.id,
        saved.host_access,
        saved.placement,
        saved.updated,
        record?.startup.pid,
        record?.startup.started_at_unix_ms,
        bridge?.session.getRecoverySnapshot().generation,
      ]),
      identity: tessivenRuntimeIdentity(record?.startup),
      name: saved.label,
      source: 'desktop',
      location: 'current_device',
      observed_at: new Date(presence.checked_at_unix_ms).toISOString(),
      registered: true,
      online: record
        ? true
        : (welcomeRuntimeHealthStore.snapshot()
            .managedRuntimePresenceByTargetID[runtimeRef]?.running ?? null),
      connected: !!record,
      authenticated:
        !!record && presence.runtime_control_status.state === 'available',
      actions: [
        'status',
        'diagnose',
        'operation',
        'connect',
        ...(['start', 'stop', 'restart', 'update'] as const).filter(
          (action) => presence.operations[action].availability === 'available',
        ),
      ],
      ...(!record ? { reason: 'direct_disconnected' } : {}),
    };
    const path: TessivenRuntimePath = {
      target,
      connect: async (connectSignal, message) => {
        await preflightTessivenHostEffect(source, message, connectSignal);
        const fresh = await tessivenRuntimeInventory(source, connectSignal, true);
        const current = fresh.paths.filter(candidate => candidate.target.runtime_ref === runtimeRef);
        if (current.length !== 1 || current[0]?.target.generation !== target.generation
            || current[0]?.target.identity !== target.identity)
          throw new RuntimeControlError('TESSIVEN_RESOURCE_CONFLICT', 'The registered Runtime changed before connecting.', 409);
        if (saved.local) {
          const attached = currentLocalEnvironmentRuntimeRecord(
            preferences.local_environment,
          );
          if (!attached)
            throw new RuntimeControlError(
              'TESSIVEN_TARGET_UNAVAILABLE',
              'Start this registered Runtime in Desktop before connecting.',
              409,
            );
          return { runtime_ref: runtimeRef, status: 'connected' };
        }
        const lease = await acquireEnvironmentManagementConnection(
          saved.id,
          'tessiven-runtime',
          connectSignal,
        ).catch(async (error) => {
          if (
            !(error instanceof RuntimeControlError) ||
            ![
              'RUNTIME_CONTROL_UNREACHABLE',
              'SETTINGS_RUNTIME_INCOMPATIBLE',
              'SECURITY_RESTART_REQUIRED',
            ].includes(error.code)
          )
            throw error;
          return null;
        });
        if (!lease) {
          await openDesktopWelcomeWindow({
            surface: 'connect_environment',
            selectedEnvironmentID: saved.id,
          });
          return { runtime_ref: runtimeRef, status: 'recovery_required' };
        }
        const previous = tessivenConnectionLeases.get(runtimeRef);
        tessivenConnectionLeases.set(runtimeRef, lease);
        await previous?.release();
        return { runtime_ref: runtimeRef, status: 'connected' };
      },
      inspect: async (request) => {
        if (request.action === 'operation') {
          const operation = launcherOperations.get(
            String(request.operation_id ?? ''),
          );
          const targetID = desktopRuntimeTargetID(
            saved.host_access,
            saved.placement,
            saved.id,
          );
          if (
            !operation ||
            operation.subject_kind !== 'runtime_target' ||
            operation.subject_id !== targetID
          )
            throw new RuntimeControlError(
              'TESSIVEN_OPERATION_UNAVAILABLE',
              'The original Runtime operation is unavailable.',
              409,
            );
          return {
            runtime_ref: runtimeRef,
            status: operation.status,
            operation_id: operation.operation_key,
            operation: { status: operation.status, phase: operation.phase },
          };
        }
        return {
          runtime_ref: runtimeRef,
          status: target.connected ? 'connected' : 'disconnected',
          target,
          ...(request.action === 'diagnose'
            ? {
                diagnostics: {
                  runtime_version:
                    record?.startup.runtime_service?.runtime_version,
                  compatibility_epoch:
                    record?.startup.runtime_service?.compatibility_epoch,
                  control_state: presence.runtime_control_status.state,
                  control_reason:
                    presence.runtime_control_status.state === 'missing'
                      ? presence.runtime_control_status.reason_code
                      : undefined,
                },
              }
            : {}),
        };
      },
      lifecycle: async (request, lifecycleSignal, permissions, scope) => {
        const action = request.action as
          | 'start'
          | 'stop'
          | 'restart'
          | 'update';
        const kind =
          action === 'start'
            ? 'start_environment_runtime'
            : action === 'stop'
              ? 'stop_environment_runtime'
              : action === 'restart'
                ? 'restart_environment_runtime'
                : 'update_environment_runtime';
        const operationKey = `tessiven:${request.request_id}`;
        const targetID = desktopRuntimeTargetID(
          saved.host_access,
          saved.placement,
          saved.id,
        );
        const existing = launcherOperations.get(operationKey);
        if (existing) {
          if (existing.subject_id !== targetID || existing.action !== kind)
            throw new RuntimeControlError(
              'TESSIVEN_RESOURCE_CONFLICT',
              'The request ID belongs to a different operation.',
              409,
            );
          return {
            runtime_ref: runtimeRef,
            status: existing.status,
            operation_id: operationKey,
          };
        }
        const sourceHost = tessivenHostFor(source.record.startup);
        const sourceID = sourceHost?.host.source();
        const endpoint = source.record.startup.runtime_control;
        if (!sourceHost || !sourceID || !endpoint)
          throw new RuntimeControlError(
            'TESSIVEN_TARGET_UNAVAILABLE',
            'The Desktop source ended.',
            409,
          );
        const i18n = createDesktopI18n(
          desktopLanguageState().getSnapshot().resolved_locale,
        );
        const sourceIdentity = tessivenRuntimeIdentity(source.record.startup);
        const self = source.record.environment_id === saved.id
          || (!!sourceIdentity && sourceIdentity === target.identity);
        const confirmationTitle = i18n.t('tessivenRuntime.confirmTitle', {
          action: i18n.t(`tessivenRuntime.${action}`),
        });
        launcherOperations.create({
          operation_key: operationKey,
          action: kind,
          subject_kind: 'runtime_target',
          subject_id: targetID,
          environment_id: saved.id,
          environment_label: saved.label,
          status: 'needs_confirmation',
          phase: 'confirmation_required',
          title: confirmationTitle,
          detail: i18n.t(
            self
              ? 'tessivenRuntime.selfDetail'
              : 'tessivenRuntime.confirmDetail',
          ),
          active_progress_surface: 'runtime_lifecycle',
          cancelable: true,
        });
        // Native confirmation is presentation only. Do not hand off/close the
        // active Redi session until the user has explicitly confirmed.
        void completeTessivenRuntimeHandoff({
          confirm: async () =>
            (
              await dialog.showMessageBox({
                type: 'warning',
                title: confirmationTitle,
                message: `${confirmationTitle}\n${saved.label}`,
                detail: i18n.t(
                  self
                    ? 'tessivenRuntime.selfDetail'
                    : 'tessivenRuntime.confirmDetail',
                ),
                buttons: [
                  i18n.t('common.cancel'),
                  i18n.t('tessivenRuntime.continue'),
                ],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
              })
            ).response === 1,
          pending: () =>
            !lifecycleSignal.aborted &&
            launcherOperations.get(operationKey)?.status ===
              'needs_confirmation',
          validate: async () => {
            if (tessivenHostFor(source.record.startup) !== sourceHost || !sourceHost.host.active())
              throw new Error('The Desktop source changed.');
            await preflightTessivenSource(
              endpoint,
              sourceID,
              scope,
              permissions,
              'lifecycle',
              lifecycleSignal,
            );
            const fresh = await tessivenRuntimeInventory(
              source,
              lifecycleSignal,
              true,
            );
            const matches = fresh.paths.filter(
              (candidate) => candidate.target.runtime_ref === runtimeRef,
            );
            const current =
              matches.length === 1 ? matches[0]?.target : undefined;
            if (
              !current ||
              current.generation !== target.generation ||
              current.identity !== target.identity ||
              !current.actions.includes(action)
            )
              throw new Error('The Runtime target changed.');
          },
          execute: async () => {
            await openDesktopWelcomeWindow({
              surface: 'connect_environment',
              selectedEnvironmentID: saved.id,
            });
            await preflightTessivenSource(
              endpoint,
              sourceID,
              scope,
              permissions,
              'lifecycle',
              lifecycleSignal,
            );
            const result = await runEnvironmentRuntimeLifecycleFromLauncher(
              {
                kind,
                environment_id: saved.id,
                label: saved.label,
                runtime_target_id: saved.id as DesktopRuntimeTargetID,
                host_access: saved.host_access,
                placement: saved.placement,
                operation_key: operationKey,
              },
              {
                beforeExecution: async () => {
                  await preflightTessivenSource(
                    endpoint,
                    sourceID,
                    scope,
                    permissions,
                    'lifecycle',
                    lifecycleSignal,
                  );
                  const fresh = await tessivenRuntimeInventory(
                    source,
                    lifecycleSignal,
                    true,
                  );
                  const matches = fresh.paths.filter(
                    (path) => path.target.runtime_ref === runtimeRef,
                  );
                  if (
                    matches.length !== 1 ||
                    matches[0]?.target.generation !== target.generation ||
                    matches[0]?.target.identity !== target.identity
                  )
                    throw new Error(
                      'The Runtime target changed before admission.',
                    );
                },
              },
            );
            requireSuccessfulRuntimeFlowerLifecycle(result);
          },
          canceled: () => {
            launcherOperations.finish(operationKey, 'canceled', {
              phase: 'canceled',
              detail: i18n.t('common.cancel'),
            });
          },
          failed: () => {
            launcherOperations.finish(operationKey, 'failed', {
              phase: 'failed',
              detail: i18n.t('tessivenRuntime.changed'),
            });
          },
        });
        return {
          runtime_ref: runtimeRef,
          status: 'handoff_required',
          operation_id: operationKey,
        };
      },
    };
    paths.push(...withExecutionRuntimePath(path, source.record.environment_id === saved.id));
  }
  if (directOnly) return { paths, sources };
  const owners = Array.from(sessionsByKey.values()).filter(owner => liveSession(owner.session_key) === owner);
  for (const registered of registeredTessivenConnections(preferences, owners)) {
    const target = registered.target;
    paths.push({
      target,
      connect: async (connectSignal, message) => {
        await preflightTessivenHostEffect(source, message, connectSignal);
        const fresh = registeredTessivenConnections(await loadDesktopPreferencesCached(),
          Array.from(sessionsByKey.values()).filter(owner => liveSession(owner.session_key) === owner));
        const matches = fresh.filter(candidate => candidate.target.runtime_ref === target.runtime_ref);
        const current = matches.length === 1 ? matches[0] : undefined;
        if (!current || current.target.generation !== target.generation)
          throw new RuntimeControlError('TESSIVEN_RESOURCE_CONFLICT', 'The registered connection changed before connecting.', 409);
        const result = current.kind === 'url'
          ? await openRemoteEnvironmentFromLauncher({ kind: 'open_remote_environment',
              environment_id: current.registration.id, label: current.registration.label,
              external_local_ui_url: current.registration.local_ui_url })
          : await openCloudEnvironmentFromLauncher({ kind: 'open_provider_environment', environment_id: current.registration.id });
        if (!result.ok) throw new RuntimeControlError('TESSIVEN_TARGET_UNAVAILABLE', result.message, 409);
        return { runtime_ref: target.runtime_ref, status: 'authentication_required' };
      },
      inspect: async () => ({ runtime_ref: target.runtime_ref,
        status: target.connected ? 'connected' : 'disconnected', target }),
    });
  }
  const gatewayCatalogs = await Promise.all(
    (await gatewayStore().list()).map(async (gateway) => {
      const catalogSignal = AbortSignal.any([
        signal,
        AbortSignal.timeout(5000),
      ]);
      try {
        const client = await gatewayLifecycleManager().client(gateway, {
          startPolicy: 'require_ready',
          signal: catalogSignal,
        });
        return {
          gateway,
          catalog: await client.catalog(gateway, { signal: catalogSignal }),
        };
      } catch {
        return { gateway, catalog: null };
      }
    }),
  );
  const authenticatedSessions = new Map(
    await Promise.all(
      gatewayCatalogs.flatMap(({ gateway, catalog }) =>
        (catalog?.attachments ?? []).flatMap((member) => {
          const owner = liveGatewayEnvironmentSessions(
            gateway.connection_id,
            member.attachment_id,
          ).find(
            (value) =>
              value.gateway_attachment_version === member.attachment_version &&
              !sessionTransportRecoveryFailed(value),
          );
          return owner
            ? [
                tessivenGatewayAuthenticated(
                  owner,
                  AbortSignal.any([signal, AbortSignal.timeout(3000)]),
                ).then(
                  (authenticated) =>
                    [owner.session_key, authenticated] as const,
                ),
              ]
            : [];
        }),
      ),
    ),
  );
  signal.throwIfAborted();
  for (const { gateway, catalog } of gatewayCatalogs) {
    if (!catalog) {
      sources.push({
        source: `gateway:${gateway.connection_id}`,
        name: gateway.display_name,
        location: 'current_device',
        state: 'unavailable',
        reason: 'gateway_unavailable',
      });
      continue;
    }
    sources.push({
      source: `gateway:${gateway.connection_id}`,
      name: gateway.display_name,
      location: 'current_device',
      state: 'available',
    });
    for (const member of catalog.attachments.filter(
      (member) => member.state === 'active',
    )) {
      const runtimeRef = `gateway:${gateway.connection_id}:member:${member.attachment_id}`;
      const sessions = liveGatewayEnvironmentSessions(
        gateway.connection_id,
        member.attachment_id,
      ).filter(
        (value) =>
          value.gateway_attachment_version === member.attachment_version &&
          !sessionTransportRecoveryFailed(value),
      );
      const owner = sessions[0];
      const authenticated = owner
        ? authenticatedSessions.get(owner.session_key) === true
        : false;
      const target: TessivenRuntimeTarget = {
        runtime_ref: runtimeRef,
        generation: tessivenRuntimeGeneration([
          gateway.updated_at_ms,
          catalog.gateway.gateway_public_key_fingerprint,
          member.attachment_version,
          owner?.session_key,
          owner?.document_generation,
        ]),
        identity: member.runtime_public_id,
        name: member.display_name,
        source: `gateway:${gateway.connection_id}`,
        location: 'current_device',
        observed_at: new Date().toISOString(),
        registered: true,
        online: member.connected,
        connected: sessions.length > 0,
        authenticated,
        actions: [
          'status',
          'diagnose',
          ...(catalog.gateway.permissions.access && member.connected
            ? ['connect']
            : []),
        ],
        reason: 'gateway_business_only',
      };
      const gatewayPath: TessivenRuntimePath = {
        target,
        business: (message, businessSignal) =>
          executeTessivenGatewayBusiness(
            source,
            gateway,
            member,
            target,
            owner,
            message,
            businessSignal,
          ),
        connect: async (connectSignal, message) => {
          await preflightTessivenHostEffect(source, message, connectSignal);
          const result = await openGatewayEnvironmentFromLauncher({
            kind: 'open_gateway_environment',
            connection_id: gateway.connection_id,
            gateway_env_id: member.attachment_id,
            environment_id: member.runtime_public_id,
            label: member.display_name,
          });
          if (!result.ok)
            throw new RuntimeControlError(
              'TESSIVEN_TARGET_UNAVAILABLE',
              result.message,
              409,
            );
          return { runtime_ref: runtimeRef, status: 'authentication_required' };
        },
        inspect: async () => ({
          runtime_ref: runtimeRef,
          status: target.connected ? 'connected' : 'disconnected',
          target,
        }),
      };
      paths.push(gatewayPath);
      const alias = `gateway-host:${catalog.gateway.gateway_id}:member:${member.attachment_id}`;
      paths.push({
        ...gatewayPath,
        target: { ...target, runtime_ref: alias, source: 'gateway_host' },
        connect: async (connectSignal, message) => ({
          ...((await gatewayPath.connect(connectSignal, message)) as object),
          runtime_ref: alias,
        }),
        inspect: async (request, inspectSignal) => ({
          ...((await gatewayPath.inspect(request, inspectSignal)) as object),
          runtime_ref: alias,
        }),
      });
    }
  }
  return { paths, sources };
}

async function executeTessivenGatewayResource(
  source: RuntimeFlowerTarget,
  message: HostMessage,
  signal: AbortSignal,
): Promise<unknown> {
  if (
    !message.permissions.read ||
    (['open', 'start', 'stop', 'restart'].includes(message.request.action) &&
      (!message.permissions.write || !message.permissions.execute))
  )
    throw new RuntimeControlError(
      'TESSIVEN_PERMISSION_DENIED',
      'Service operation permission denied.',
      403,
    );
  const inventory = await tessivenRuntimeInventory(source, signal);
  const paths = inventory.paths.filter(
    (path) => path.target.runtime_ref === message.request.runtime_ref,
  );
  if (paths.length !== 1)
    throw new RuntimeControlError(
      'TESSIVEN_TARGET_UNAVAILABLE',
      'The exact Gateway path is unavailable or ambiguous.',
      409,
    );
  const path = paths[0]!;
  const mutation = ['open', 'start', 'stop', 'restart'].includes(
    message.request.action,
  );
  if (mutation && message.request.generation !== path.target.generation)
    throw new RuntimeControlError(
      'TESSIVEN_RESOURCE_CONFLICT',
      'The Gateway path changed. Inspect it before acting.',
      409,
    );
  if (!path.business)
    throw new RuntimeControlError(
      'TESSIVEN_TARGET_UNAVAILABLE',
      'The selected business path is unavailable.',
      409,
    );
  return path.business(message, signal);
}

async function tessivenGatewayAuthenticated(
  owner: DesktopSessionRecord,
  signal: AbortSignal,
): Promise<boolean> {
  const transport = owner.gateway_member_transport;
  if (!transport) return false;
  try {
    const cookies = await session
      .fromPartition(owner.session_partition)
      .cookies.get({ url: transport.origin });
    const response = await runtimeFlowerRequestHTTP(
      new URL('/api/local/access/status', transport.origin),
      { method: 'GET', path: '/api/local/access/status' },
      {
        agent: transport.agent,
        signal,
        headers: {
          Cookie: cookies
            .map((cookie) => `${cookie.name}=${cookie.value}`)
            .join('; '),
        },
        timeoutMs: 3000,
        maxBytes: 65536,
      },
    );
    const result = parseRuntimeFlowerJSON(response.body) as {
      ok?: boolean;
      data?: { unlocked?: boolean };
    };
    return (
      response.status === 200 &&
      result?.ok === true &&
      result.data?.unlocked === true
    );
  } catch {
    return false;
  }
}

async function executeTessivenGatewayBusiness(
  source: RuntimeFlowerTarget,
  gateway: GatewayRecord,
  observedMember: GatewayCatalogResponse['attachments'][number],
  target: TessivenRuntimeTarget,
  owner: DesktopSessionRecord | undefined,
  message: HostMessage,
  signal: AbortSignal,
): Promise<unknown> {
  const currentGateway = (await gatewayStore().list()).find(
    (value) => value.connection_id === gateway.connection_id,
  );
  if (!currentGateway || currentGateway.updated_at_ms !== gateway.updated_at_ms)
    throw new RuntimeControlError(
      'TESSIVEN_RESOURCE_CONFLICT',
      'The registered Gateway changed.',
      409,
    );
  const client = await gatewayLifecycleManager().client(currentGateway, {
    startPolicy: 'require_ready',
    signal,
  });
  const catalog = await client.catalog(currentGateway, { signal });
  const member = catalog.attachments.find(
    (value) =>
      value.state === 'active' && value.attachment_id === observedMember.attachment_id,
  );
  if (
    !catalog.gateway.permissions.access ||
    !member?.connected ||
    member.attachment_version !== observedMember.attachment_version ||
    member.runtime_public_id !== target.identity
  )
    throw new RuntimeControlError(
      'TESSIVEN_RESOURCE_CONFLICT',
      'The Gateway member identity or generation changed.',
      409,
    );
  if (
    !owner?.gateway_member_transport ||
    sessionsByKey.get(owner.session_key) !== owner ||
    owner.gateway_attachment_version !== member.attachment_version ||
    sessionTransportRecoveryFailed(owner) ||
    !(await tessivenGatewayAuthenticated(owner, signal))
  )
    throw new RuntimeControlError(
      'TESSIVEN_TARGET_UNAVAILABLE',
      'Connect and authenticate this exact Runtime through Tessiven.',
      409,
    );
  assertRuntimeFlowerCompatible(owner.startup.runtime_service);
  const transport = owner.gateway_member_transport;
  const documentGeneration = owner.document_generation;
  const cookies = await session
    .fromPartition(owner.session_partition)
    .cookies.get({ url: transport.origin });
  signal.throwIfAborted();
  if (
    sessionsByKey.get(owner.session_key) !== owner ||
    owner.document_generation !== documentGeneration ||
    sessionTransportRecoveryFailed(owner)
  )
    throw new RuntimeControlError(
      'TESSIVEN_RESOURCE_CONFLICT',
      'The authenticated Runtime session changed.',
      409,
    );
  await preflightTessivenHostEffect(source, message, signal);
  const response = await runtimeFlowerRequestHTTP(
    new URL('/_redeven_proxy/api/tessiven/business', transport.origin),
    {
      method: 'POST',
      path: '/_redeven_proxy/api/tessiven/business',
      body: {
        identity: member.runtime_public_id,
        request: { ...message.request, runtime_ref: 'local:local' },
      },
    },
    {
      agent: transport.agent,
      signal,
      headers: {
        Origin: transport.origin,
        Cookie: cookies
          .map((cookie) => `${cookie.name}=${cookie.value}`)
          .join('; '),
      },
      timeoutMs: 25000,
      maxBytes: 4 << 20,
    },
  );
  const parsed = parseRuntimeFlowerJSON(response.body);
  const error = runtimeFlowerEnvelopeError(parsed, response.status);
  if (error)
    throw new RuntimeControlError(
      error.code ?? 'TESSIVEN_TARGET_REQUEST_FAILED',
      error.message,
      response.status,
    );
  const result = (
    parsed as {
      data?: {
        runtime_ref: string;
        inspection?: Record<string, unknown>;
        resources?: Record<string, unknown>[];
        opening?: Record<string, unknown>;
      };
    }
  )?.data;
  if (!result || result.runtime_ref !== 'local:local')
    throw new Error('The target did not return a verified business result.');
  result.runtime_ref = message.request.runtime_ref;
  for (const item of [
    ...(result.resources ?? []),
    ...(result.inspection ? [result.inspection] : []),
  ]) {
    item.runtime_ref = message.request.runtime_ref;
    item.generation = target.generation;
  }
  if (message.request.action === 'open' && result.opening?.state === 'ready') {
    const opening = result.opening as {
      app_path?: string;
      forward?: {
        forward_id?: string;
        target_url?: string;
        access_mode?: string;
      };
    };
    const request = normalizeDesktopShellOpenWebServiceWindowRequest({
      url: new URL(opening.app_path ?? '', transport.origin).toString(),
      forward_id: opening.forward?.forward_id,
      target_url: opening.forward?.target_url,
      access_mode: opening.forward?.access_mode,
    });
    if (!request)
      throw new Error('The target returned an invalid service opening.');
    const opened = await openWebServiceWindowFromShell(owner, request);
    if (!opened.ok) throw new Error(opened.message);
    result.opening.opened_by_host = true;
  }
  return result;
}

async function preflightTessivenHostEffect(
  source: RuntimeFlowerTarget,
  message: HostMessage,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const endpoint = source.record.startup.runtime_control;
  const host = tessivenHostFor(source.record.startup);
  if (
    !endpoint ||
    !host?.host.active() ||
    host.endpoint !== endpoint.base_url ||
    host.token !== endpoint.token
  )
    throw new RuntimeControlError(
      'TESSIVEN_TARGET_UNAVAILABLE',
      'The Desktop source ended.',
      409,
    );
  const mutation = ['connect', 'open', 'start', 'stop', 'restart'].includes(
    message.request.action,
  );
  const effect =
    message.request.action === 'connect'
      ? 'connect'
      : mutation
        ? 'resource'
        : 'read';
  await preflightTessivenSource(
    endpoint,
    host.host.source(),
    message.scope,
    message.permissions,
    effect,
    signal,
  );
}

type TessivenHostRecord = { endpoint: string; token: string; host: TessivenHost; pending: boolean };
const tessivenHosts = new Map<string, TessivenHostRecord>();
function tessivenHostFor(startup: StartupReport): TessivenHostRecord | undefined {
  const endpoint = startup.runtime_control;
  const record = endpoint ? tessivenHosts.get(endpoint.base_url) : undefined;
  return record?.token === endpoint?.token && record?.host.active() ? record : undefined;
}
async function ensureTessivenHost(target: RuntimeFlowerTarget): Promise<void> {
  const endpoint = target.record.startup.runtime_control;
  if (!endpoint) return;
  const existing = tessivenHosts.get(endpoint.base_url);
  if (existing?.token === endpoint.token && (existing.pending || existing.host.active())) {
    await existing.host.ready;
    return;
  }
  tessivenHosts.get(endpoint.base_url)?.host.close();
  const host = connectTessivenHost(endpoint, async (message, signal) => {
    if (message.kind === 'runtime') {
      return new TessivenRuntimes((signal) =>
        tessivenRuntimeInventory(target, signal),
      ).execute(message, signal);
    }
    const runtime = message.request.runtime_ref;
    if (runtime.startsWith('gateway:') || runtime.startsWith('gateway-host:'))
      return executeTessivenGatewayResource(target, message, signal);
    // Select only an already-attached owner at the observed exact path. No
    // acquisition factory, target-name lookup or alternate route is permitted.
    const inventory = await tessivenRuntimeInventory(target, signal);
    const matchingPaths = inventory.paths.filter(path => path.target.runtime_ref === runtime);
    const observed = matchingPaths.length === 1 ? matchingPaths[0]?.target : undefined;
    if (!observed) throw new RuntimeControlError('TESSIVEN_TARGET_UNAVAILABLE',
      'The exact Runtime path is unavailable or ambiguous.', 409);
    if (
      ['open', 'start', 'stop', 'restart'].includes(message.request.action) &&
      (!observed || message.request.generation !== observed.generation)
    )
      throw new RuntimeControlError(
        'TESSIVEN_RESOURCE_CONFLICT',
        'The target connection changed. Inspect it before acting.',
        409,
      );
    const preferences = await loadDesktopPreferencesCached();
    const selected = attachedProviderRuntimeTargets(preferences).find(value => value.id === runtime);
    const record = selected?.record;
    if (record) assertRuntimeFlowerCompatible(record.startup.runtime_service);
    if (!selected || !record?.startup.runtime_control || !runtimeManagementTargetIsCurrent(selected))
      throw new RuntimeControlError('TESSIVEN_TARGET_UNAVAILABLE',
        'The exact Runtime target has no available authorized connection.', 409);
    const executionTarget: RuntimeFlowerTarget = {
      record, local_environment: 'session' in record ? null : preferences.local_environment,
    };
    const lease = await retainRuntimeFlowerTarget(executionTarget, 'tessiven-resource', false);
    try {
      signal.throwIfAborted();
      if (!runtimeManagementTargetIsCurrent(selected) || (lease && !lease.active))
        throw new Error('The Tessiven target connection changed.');
      await preflightTessivenHostEffect(target, message, signal);
      const refreshed = await tessivenRuntimeInventory(target, signal, true);
      const currentPaths = refreshed.paths.filter(path => path.target.runtime_ref === runtime);
      if (currentPaths.length !== 1 || currentPaths[0]?.target.generation !== observed.generation
        || !runtimeManagementTargetIsCurrent(selected))
        throw new RuntimeControlError('TESSIVEN_RESOURCE_CONFLICT', 'The selected Runtime path changed before dispatch.', 409);

      const result = await requestTessivenTarget(
        record.startup.runtime_control,
        { request: message.request, permissions: message.permissions },
        signal,
      );
      if (
        (lease && !lease.active) || !runtimeManagementTargetIsCurrent(selected)
      )
        throw new Error(
          'The target connection ended; inspect the operation before retrying.',
        );
      if (observed && result && typeof result === 'object') {
        const data = result as {
          inspection?: Record<string, unknown>;
          resources?: Record<string, unknown>[];
        };
        for (const item of [
          ...(data.resources ?? []),
          ...(data.inspection ? [data.inspection] : []),
        ])
          item.generation = observed.generation;
      }
      if (
        message.request.action === 'open' &&
        (await openTessivenManagedService(executionTarget, result))
      ) {
        const opening = (result as { opening: Record<string, unknown> })
          .opening;
        opening.opened_by_host = true;
      }
      return result;
    } finally {
      await lease?.release();
    }
  });
  const registration = { endpoint: endpoint.base_url, token: endpoint.token, host, pending: true };
  tessivenHosts.set(endpoint.base_url, registration);
  try { await host.ready; }
  catch (error) {
    if (tessivenHosts.get(endpoint.base_url) === registration) tessivenHosts.delete(endpoint.base_url);
    host.close();
    throw error;
  } finally { registration.pending = false; }
}

async function ensureRuntimeFlowerRecord(prepareModels = true): Promise<RuntimeFlowerTarget> {
  const preferences = await loadDesktopPreferencesCached();
  const targetKey = desktopPlatformCapabilities.wsl_environment
    ? `wsl:${preferences.default_flower_runtime_target_id || 'default'}`
    : `local:${localHostRuntimeLifecycleTargetKey(preferences.local_environment)}`;
  const preparationKey = `${targetKey}:${prepareModels ? "models" : "runtime"}`;
  const inFlight = runtimeFlowerTargetInFlight.get(preparationKey);
  if (inFlight) return inFlight;
  const request = ensureRuntimeFlowerRecordUncoalesced(preferences, prepareModels).then(async target => {
    // The host is independent of model configuration and remains useful to the
    // local Env App after the Welcome page is hidden.
    try { await ensureTessivenHost(target); } catch (error) { console.warn('Tessiven host connection unavailable:', error instanceof Error ? error.message : String(error)); }
    return target;
  });
  runtimeFlowerTargetInFlight.set(preparationKey, request);
  const release = () => {
    if (runtimeFlowerTargetInFlight.get(preparationKey) === request) {
      runtimeFlowerTargetInFlight.delete(preparationKey);
    }
  };
  void request.then(release, release);
  return request;
}

function requireSuccessfulRuntimeFlowerLifecycle(result: DesktopLauncherActionResult): void {
  if (result.ok) {
    return;
  }
  throw new DesktopOperationFailureError(result.failure ?? desktopOperationFailurePresentation({
    code: 'local_runtime_launch_failed',
    title: 'Local Runtime startup failed',
    summary: result.message,
  }));
}

function runtimeFlowerEnvelopeError(parsed: unknown, status: number): RuntimeFlowerError | null {
  const record = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  if (!record || record.ok !== false) {
    return status >= 400 ? runtimeFlowerError('runtime_flower_http_error', `Redi request failed with HTTP ${status}.`, status) : null;
  }
  const rawError = record.error;
  if (rawError && typeof rawError === 'object') {
    const error = rawError as Record<string, unknown>;
    return runtimeFlowerError(
      compact(error.code) || 'runtime_flower_request_failed',
      compact(error.message) || compact(error.redacted_detail) || `Redi request failed with HTTP ${status}.`,
      status,
      runtimeFlowerRetryAfterMs(error.retry_after_ms),
      record.data,
    );
  }
  return runtimeFlowerError(
    compact(record.error_code) || 'runtime_flower_request_failed',
    compact(rawError) || `Redi request failed with HTTP ${status}.`,
    status,
    runtimeFlowerRetryAfterMs(record.retry_after_ms),
    record.data,
  );
}

async function unlockRuntimeFlowerAccess(
  record: LocalEnvironmentRuntimeRecord | RuntimePlacementBridgeRecord,
  environment: DesktopLocalEnvironmentState | null,
): Promise<string> {
  const baseURL = runtimeFlowerBaseURL(record);
  if (!environment) {
    throw new Error('The selected WSL Environment requires access configuration that Desktop cannot unlock.');
  }
  const access = localEnvironmentAccess(environment);
  if (!access.local_ui_password_configured || !compact(access.local_ui_password)) {
    throw new Error('Local Environment requires the configured Local UI password before Redi can open.');
  }
  const response = await runtimeFlowerRequestHTTP(new URL('/api/local/access/unlock', baseURL), {
    method: 'POST',
    path: '/api/local/access/unlock',
    body: { password: access.local_ui_password },
  }, {
    headers: runtimeFlowerPrivateBridgeHeaders(record.startup),
  });
  const parsed = parseRuntimeFlowerJSON(response.body);
  const error = runtimeFlowerEnvelopeError(parsed, response.status);
  if (error || response.status < 200 || response.status >= 300) {
    throw (error ?? runtimeFlowerError(
      'runtime_flower_unlock_failed',
      `Local Environment access unlock failed with HTTP ${response.status}.`,
      response.status,
    ));
  }
  const cookie = localAccessCookieFromHeaders(response.headers);
  if (!cookie) {
    throw new Error('Local Environment did not return an access session for Redi.');
  }
  runtimeFlowerAccessCookies.set(baseURL, cookie);
  return cookie;
}

async function runtimeFlowerAccessHeaders(
  record: LocalEnvironmentRuntimeRecord | RuntimePlacementBridgeRecord,
  environment: DesktopLocalEnvironmentState | null,
): Promise<Record<string, string>> {
  const bridgeHeaders = runtimeFlowerPrivateBridgeHeaders(record.startup);
  if (environment && !('session' in record) && environment.id === record.environment_id) bridgeHeaders['X-Redeven-Host-Access'] = 'local_host';
  const host = tessivenHostFor(record.startup);
  if (host) bridgeHeaders['X-Redeven-Tessiven-Source'] = host.host.source();
  if (record.startup.password_required !== true) {
    return bridgeHeaders;
  }
  const baseURL = runtimeFlowerBaseURL(record);
  const cookie = runtimeFlowerAccessCookies.get(baseURL) || await unlockRuntimeFlowerAccess(record, environment);
  return {
    ...bridgeHeaders,
    Cookie: cookie,
  };
}

function runtimeFlowerBootstrapTimeout(path: string, method: RuntimeFlowerRequest['method']): number | undefined {
  if (method !== 'GET') return undefined;
  const pathname = new URL(path, 'http://runtime-flower.local').pathname;
  if (/^\/_redeven_proxy\/api\/ai\/threads\/[^/]+(?:\/subagents\/[^/]+\/detail)?$/.test(pathname)) return 15_000;
  return pathname === '/_redeven_proxy/api/settings'
    || pathname === '/_redeven_proxy/api/ai/models'
    || pathname === '/_redeven_proxy/api/ai/threads'
    ? RUNTIME_FLOWER_BOOTSTRAP_REQUEST_TIMEOUT_MS
    : undefined;
}

async function withRuntimeFlowerTimeout<T>(promise: Promise<T>, timeoutMs: number, code: string, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(runtimeFlowerTimeoutError(code, message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// Background resource and browser status requests use the current environment.
// They must never start a stopped Runtime or prepare model providers.
async function runningBrowserFlowerTarget(environmentID?: string): Promise<RuntimeFlowerTarget | null> {
  const preferences = await loadDesktopPreferencesCached();
  // IMPORTANT: Explicit reads and admitted uploads resolve only their captured
  // running target. Changing the default Redi owner cannot retarget them.
  if (environmentID && environmentID !== preferences.local_environment.id) {
    const record = runtimePlacementBridgeRegistry.values().find(entry => entry.environment_id === environmentID);
    return record ? { record, local_environment: null } : null;
  }
  if (!environmentID && desktopPlatformCapabilities.wsl_environment) {
    const record = runtimePlacementBridgeRegistry.get(preferences.default_flower_runtime_target_id!);
    return record ? { record, local_environment: null } : null;
  }
  const environment = preferences.local_environment;
  const record = currentLocalEnvironmentRuntimeRecord(environment);
  const lifecycle = runtimeLifecycleCoordinator.active(localHostRuntimeLifecycleTargetKey(environment));
  return record && (!lifecycle || lifecycle.intent === 'open' || lifecycle.intent === 'refresh')
    ? { record, local_environment: environment } : null;
}

async function localAppearanceTarget():Promise<RuntimeFlowerTarget | null> {
  const preferences = await loadDesktopPreferencesCached();
  if (!desktopPlatformCapabilities.wsl_environment) return runningBrowserFlowerTarget(preferences.local_environment.id);
  const selected = preferences.saved_runtime_targets.find(item => item.id === preferences.default_flower_runtime_target_id);
  if (selected?.host_access.kind !== 'wsl_host' || selected.placement.kind !== 'host_process') return null;
  const record = runtimePlacementBridgeRegistry.get(selected.id);
  return record?.session.host_access.kind === 'wsl_host' && record.environment_id === selected.id ? {record,local_environment:null} : null;
}

const requestLocalAppearance = createLocalAppearanceRequest(
  localAppearanceTarget,
  target => runtimeFlowerAccessHeaders(target.record, target.local_environment),
  runtimeFlowerAccessCookies,
);

async function retainRuntimeFlowerTarget(target: RuntimeFlowerTarget, owner: string, prepareModels = true): Promise<RuntimePlacementBridgeLease | undefined> {
  if (!('session' in target.record)) return undefined;
  const record = target.record;
  const lease = await runtimePlacementBridgeRegistry.acquire(record.session.placement_target_id, owner, async () => {
    throw new Error('The Redi Runtime connection has ended.');
  });
  if (lease.record.session !== record.session) {
    await lease.release();
    throw new Error('The Redi Runtime connection changed.');
  }
  if (prepareModels) await prepareDesktopModels(lease);
  return lease;
}

async function openTessivenManagedService(source: RuntimeFlowerTarget, data: unknown): Promise<boolean> {
  const result = data as { runtime_ref?: string; opening?: { opened_by_host?: boolean; state?: string; app_path?: string; forward?: { forward_id?: string; target_url?: string; access_mode?: string } } } | null;
  const opening = result?.opening;
  if (opening?.opened_by_host) return true;
  if (opening?.state !== 'ready') return false;
  const selected = result?.runtime_ref === 'local:local' ? undefined
    : attachedProviderRuntimeTargets(await loadDesktopPreferencesCached()).find(record => record.id === result?.runtime_ref);
  const target = result?.runtime_ref === 'local:local' ? source.record
    : selected && runtimeManagementTargetIsCurrent(selected) ? selected.record : undefined;
  if (!target || !opening.forward?.forward_id || !opening.app_path || !opening.forward.target_url) throw new Error('The exact service connection is unavailable.');
  const base = runtimeFlowerBaseURL(target);
  const route = new URL(opening.app_path, base);
  route.hostname = `pf-${opening.forward.forward_id}.localhost`;
  const request = normalizeDesktopShellOpenWebServiceWindowRequest({ url: route.toString(), forward_id: opening.forward.forward_id, target_url: opening.forward.target_url, access_mode: opening.forward.access_mode });
  if (!request) throw new Error('Runtime returned an invalid service opening.');
  let sessionRecord = [...sessionsByKey.values()].find(record => !record.closing && record.startup.local_ui_bridge_url === target.startup.local_ui_bridge_url);
  if (!sessionRecord && request.access_mode === 'desktop_loopback' && source.local_environment && target === source.record) {
    const opened = await openLocalEnvironmentRecord(await loadDesktopPreferencesCached(), source.local_environment, { stealAppFocus: false });
    if (!opened.ok) throw new Error(opened.message);
    sessionRecord = [...sessionsByKey.values()].find(record => !record.closing && record.startup.local_ui_bridge_url === target.startup.local_ui_bridge_url);
  }
  if (sessionRecord) {
    const response = await openWebServiceWindowFromShell(sessionRecord, request);
    if (!response.ok) throw new Error(response.message);
  } else {
    if (request.access_mode === 'desktop_loopback') throw new Error('Open this connected environment in Desktop to use its desktop-only service.');
    await openWebServiceInSystemBrowser({ currentRouteURL: route.toString(), bridgeBaseURL: target.startup.local_ui_bridge_url, bridgeToken: target.startup.local_ui_bridge_token, allowedBaseURL: base, forwardID: request.forward_id }, { openURL: openExternalURL });
  }
  return true;
}

const runtimeFlowerReads = createRuntimeFlowerReadOwner();

async function requestRuntimeFlower(request: RuntimeFlowerRequest, signal?: AbortSignal): Promise<RuntimeFlowerRequestResult> {
  const method = runtimeFlowerMethod(request.method);
  const path = runtimeFlowerPath(request.path);
  if (runtimeFlowerSideStreamPath.test(path) || !runtimeFlowerMethodAllowed(path, method)) {
    throw new Error('Redi runtime request method is not allowed for this path.');
  }
  signal?.throwIfAborted();
  const browserInstallation = path === '/_redeven_proxy/api/ai/computer/managed/browser';
  const sourceIcon = new URL(path, 'http://runtime-flower.local').pathname === '/_redeven_proxy/api/flower/source-icon';
  const flowerTarget = request.environment_id ? await resolveRunningSettingsTarget(request, runningBrowserFlowerTarget) : browserInstallation || sourceIcon ? await runningBrowserFlowerTarget() : await awaitRuntimeFlowerRead(withRuntimeFlowerTimeout(
    ensureRuntimeFlowerRecord(!isTessivenRuntimePath(path) && !isRuntimeFlowerReadinessPath(path)),
    RUNTIME_FLOWER_READINESS_TIMEOUT_MS,
    'runtime_flower_readiness_timeout',
    'Desktop could not prepare the Runtime for Redi in time.',
  ), signal);
  signal?.throwIfAborted();
  if (!flowerTarget || (request.environment_id && request.environment_id !== flowerTarget.record.environment_id)) {
    throw new Error('The browser installation environment session has ended.');
  }
  // IMPORTANT: Explicit-target reads/settings never start a runtime or prepare providers.
  const leaseRequest = retainRuntimeFlowerTarget(flowerTarget, 'flower-request', !request.environment_id && !sourceIcon && !isTessivenRuntimePath(path) && !isRuntimeFlowerReadinessPath(path));
  const lease = await awaitRuntimeFlowerRead(leaseRequest, signal).catch(error => {
    if (signal?.aborted) void leaseRequest.then(late => late?.release()).catch(() => console.warn('Redi cancelled read could not release its late Runtime lease.'));
    throw error;
  });
  try {
  signal?.throwIfAborted();
  const record = flowerTarget.record;
  const url = new URL(path, runtimeFlowerBaseURL(record));
  const environment = flowerTarget.local_environment;
  const stagingCapability = compact(request.staging_capability);
  const stagingScopeID = compact(request.staging_scope_id);
  const requestPathname = new URL(path, 'http://runtime-flower.local').pathname;
  const stagingReleaseMatch = /^\/_redeven_proxy\/api\/ai\/upload-staging-scopes\/([^/]+)$/u.exec(requestPathname);
  const isStagingRelease = method === 'DELETE' && stagingReleaseMatch !== null;
  const acceptsStagingAuthorization = isStagingRelease
    || (method === 'POST' && requestPathname === '/_redeven_proxy/api/ai/uploads')
    || (method === 'POST' && /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/turns$/u.test(requestPathname))
    || (method === 'POST' && !!request.environment_id && !!request.expected_runtime_started_at_unix_ms && /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?:start|(?!(?:deletion|start)\/)[\w-]+\/turns)$/u.test(requestPathname))
    || ((method === 'GET' || method === 'DELETE') && /^\/_redeven_proxy\/api\/ai\/uploads\/[^/]+(?:\/long_text)?$/u.test(requestPathname));
  if (stagingCapability && (stagingCapability.length > 1024 || /[\r\n\0]/u.test(stagingCapability))) {
    throw new Error('Redi attachment staging capability is invalid.');
  }
  if (stagingScopeID && (stagingScopeID.length > 200 || /[\r\n\0]/u.test(stagingScopeID))) {
    throw new Error('Redi attachment staging scope identity is invalid.');
  }
  if (Boolean(stagingScopeID) !== Boolean(stagingCapability)) {
    throw new Error('Redi attachment staging scope and capability must be supplied together.');
  }
  if (stagingCapability && !acceptsStagingAuthorization) {
    throw new Error('Redi attachment staging authorization is not allowed for this path.');
  }
  if (isStagingRelease && decodeURIComponent(stagingReleaseMatch[1]!) !== stagingScopeID) {
    throw new Error('Redi attachment staging scope does not match the release path.');
  }
  const withStagingCapability = (headers: Readonly<Record<string, string>>): Record<string, string> => ({
    ...headers,
    ...(stagingCapability ? {
      'Upload-Staging-Capability': stagingCapability,
      ...(!isStagingRelease ? { 'Upload-Staging-Scope-ID': stagingScopeID } : {}),
    } : {}),
  });
  const response = await requestRuntimeFlowerWithAccess({
    signal,
    authorize: async () => withStagingCapability(await runtimeFlowerAccessHeaders(record, environment)),
    invalidateAccess: () => { runtimeFlowerAccessCookies.delete(runtimeFlowerBaseURL(record)); },
    request: async headers => {
      try {
        return await runtimeFlowerRequestHTTP(url, { ...request, method, path }, {
          headers, signal, timeoutMs: runtimeFlowerBootstrapTimeout(path, method),
        });
      } catch (error) { throw new RuntimeFlowerTransportError(error); }
    },
  });
  signal?.throwIfAborted();
  if (method === 'GET' && /^\/_redeven_proxy\/api\/ai\/uploads\/[^/]+$/u.test(requestPathname) && (url.searchParams.get('preview') === '1' || (stagingCapability && !url.search)) && response.status === 200) {
    return { ok: true, data: runtimeFlowerMessageAttachment(response) };
  }
  if (requestPathname === '/_redeven_proxy/api/fs/file' && !url.searchParams.has('text_offset') && response.status === 200) {
    return { ok: true, data: runtimeFlowerMessageFile(response) };
  }
  const parsed = parseRuntimeFlowerJSON(response.body);
  const error = runtimeFlowerEnvelopeError(parsed, response.status);
  if (error) {
    return { ok: false, error, failureKind: 'response' };
  }
  if ((RUNTIME_FLOWER_COMPUTER_MEDIA_PATH.test(path) || path.startsWith('/_redeven_proxy/api/ai/computer/private-frame?')) && response.status === 200) {
    return { ok: true, data: runtimeFlowerComputerFrame(response) };
  }
  if (RUNTIME_FLOWER_TOOL_IMAGE_PATH.test(requestPathname) && response.status === 200) {
    return { ok: true, data: runtimeFlowerToolImage(response) };
  }
  const invalidJSONError = runtimeFlowerInvalidJSONError(response, parsed);
  if (invalidJSONError) {
    return {
      ok: false,
      error: invalidJSONError,
      failureKind: 'transport_unknown',
    };
  }
  const dataRecord = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  if (path === '/_redeven_proxy/api/tessiven/resources' && method === 'POST' && (request.body as { action?: string } | undefined)?.action === 'open') {
    const opened = await openTessivenManagedService(flowerTarget, dataRecord?.data);
    if (opened && dataRecord?.data && typeof dataRecord.data === 'object') {
      const data = dataRecord.data as { opening?: Record<string, unknown> };
      if (data.opening) data.opening.opened_by_host = true;
    }
  }
  const responseCapabilityRaw = response.headers['upload-staging-capability'];
  const responseCapability = compact(Array.isArray(responseCapabilityRaw) ? responseCapabilityRaw[0] : responseCapabilityRaw);
  if (responseCapability && (responseCapability.length > 1024 || /[\r\n\0]/u.test(responseCapability))) {
    return {
      ok: false,
      error: runtimeFlowerError('runtime_flower_invalid_staging_capability', 'Redi returned an invalid attachment staging capability.', response.status),
      failureKind: 'response',
    };
  }
  return {
    ok: true,
    data: dataRecord && Object.prototype.hasOwnProperty.call(dataRecord, 'data') ? dataRecord.data : parsed,
    ...(responseCapability ? { stagingCapability: responseCapability } : {}),
  };
  } finally { await lease?.release(); }
}

function runtimeFlowerStreamOperationKey(senderID: number, streamID: string): string {
  return `${senderID}:${streamID}`;
}

function emitRuntimeFlowerStreamEvent(operation: RuntimeFlowerStreamOperation, event: RuntimeFlowerStreamEvent): void {
  if (operation.settled || operation.sender.isDestroyed()) return;
  operation.sender.send(RUNTIME_FLOWER_STREAM_EVENT_CHANNEL, event);
}

function finishRuntimeFlowerStream(operation: RuntimeFlowerStreamOperation, destroyRequest = false): void {
  if (operation.settled) return;
  operation.settled = true;
  runtimeFlowerStreamOperations.delete(operation.key);
  void operation.bridgeLease?.release();
  operation.bridgeLease = undefined;
  operation.releaseOwner?.();
  operation.releaseOwner = undefined;
  if (destroyRequest && operation.request && !operation.request.destroyed) operation.request.destroy();
}

function cancelRuntimeFlowerStream(sender: WebContents, rawStreamID: unknown): void {
  const streamID = normalizeRuntimeFlowerStreamID(rawStreamID);
  if (!streamID) return;
  const operation = runtimeFlowerStreamOperations.get(runtimeFlowerStreamOperationKey(sender.id, streamID));
  if (operation) finishRuntimeFlowerStream(operation, true);
}

function runtimeFlowerStreamCountForSender(senderID: number): number {
  let count = 0;
  for (const operation of runtimeFlowerStreamOperations.values()) {
    if (operation.sender.id === senderID) count += 1;
  }
  return count;
}

async function openRuntimeFlowerStreamResponse(
  operation: RuntimeFlowerStreamOperation,
  url: URL,
  headers: Readonly<Record<string, string>>,
): Promise<IncomingMessage> {
  if (operation.settled) {
    throw Object.assign(new Error('Redi stream was cancelled.'), { code: 'runtime_flower_stream_cancelled' });
  }
  const stream = openRuntimeFlowerHTTPStream(url, { headers });
  operation.request = stream.request;
  return stream.response;
}

async function startRuntimeFlowerStream(
  sender: WebContents,
  rawRequest: unknown,
): Promise<RuntimeFlowerStreamStartResult> {
  const request = normalizeRuntimeFlowerStreamRequest(rawRequest);
  if (!request) {
    return { ok: false, error: runtimeFlowerError('runtime_flower_invalid_stream', 'Desktop received an invalid Redi stream request.') };
  }
  let path: string;
  try {
    path = runtimeFlowerPath(request.path);
  } catch (error) {
    return { ok: false, error: runtimeFlowerErrorFromUnknown(error) };
  }
  const scopedSide = runtimeFlowerSideStreamPath.test(path);
  if (!runtimeFlowerMethodAllowed(path, 'GET') || (scopedSide ? !request.environment_id || !request.expected_runtime_started_at_unix_ms || request.path !== path : !['/_redeven_proxy/api/ai/flower/stream', '/_redeven_proxy/api/tessiven/events'].includes(path))) {
    return { ok: false, error: runtimeFlowerError('runtime_flower_invalid_stream', 'Redi stream path is not allowed.') };
  }
  const key = runtimeFlowerStreamOperationKey(sender.id, request.stream_id);
  if (runtimeFlowerStreamOperations.has(key)) {
    return { ok: false, error: runtimeFlowerError('runtime_flower_stream_conflict', 'A Redi stream with this id is already active.') };
  }
  if (runtimeFlowerStreamOperations.size >= RUNTIME_FLOWER_STREAMS_GLOBAL
    || runtimeFlowerStreamCountForSender(sender.id) >= RUNTIME_FLOWER_STREAMS_PER_SENDER) {
    return { ok: false, error: runtimeFlowerError('runtime_flower_stream_limit', 'Too many Redi streams are active.', 429, 10_000) };
  }

  const operation: RuntimeFlowerStreamOperation = {
    key,
    streamID: request.stream_id,
    sender,
    settled: false,
  };
  runtimeFlowerStreamOperations.set(key, operation);
  operation.releaseOwner = bindRuntimeFlowerStreamOwner(sender, () => finishRuntimeFlowerStream(operation, true));

  try {
    const flowerTarget = request.environment_id ? await resolveRunningSettingsTarget({...request, method:'GET'}, runningBrowserFlowerTarget) : await ensureRuntimeFlowerRecord(!isTessivenRuntimePath(path));
    const lease = await retainRuntimeFlowerTarget(flowerTarget, `flower-stream:${key}`, !request.environment_id && !isTessivenRuntimePath(path));
    if (operation.settled) { await lease?.release(); return { ok: false, error: runtimeFlowerError('runtime_flower_stream_cancelled', 'Redi stream was cancelled.') }; }
    operation.bridgeLease = lease;
    const record = flowerTarget.record;
    const url = new URL(path, runtimeFlowerBaseURL(record));
    const environment = flowerTarget.local_environment;
    let accessHeaders = await runtimeFlowerAccessHeaders(record, environment);
    let response = await openRuntimeFlowerStreamResponse(operation, url, accessHeaders);
    if (response.statusCode === 423) {
      response.resume();
      runtimeFlowerAccessCookies.delete(runtimeFlowerBaseURL(record));
      accessHeaders = await runtimeFlowerAccessHeaders(record, environment);
      response = await openRuntimeFlowerStreamResponse(operation, url, accessHeaders);
    }
    if (operation.settled) {
      response.destroy();
      return { ok: false, error: runtimeFlowerError('runtime_flower_stream_cancelled', 'Redi stream was cancelled.') };
    }
    response.on('data', (chunk: Buffer) => {
      try {
        emitRuntimeFlowerStreamEvent(operation, {
          stream_id: operation.streamID,
          kind: 'chunk',
          chunk: new Uint8Array(chunk),
        });
      } catch {
        finishRuntimeFlowerStream(operation, true);
      }
    });
    response.once('end', () => {
      emitRuntimeFlowerStreamEvent(operation, {
        stream_id: operation.streamID,
        kind: 'end',
      });
      finishRuntimeFlowerStream(operation);
    });
    const fail = (error: unknown) => {
      emitRuntimeFlowerStreamEvent(operation, {
        stream_id: operation.streamID,
        kind: 'error',
        message: error instanceof Error ? error.message : compact(error) || 'Redi stream failed.',
      });
      finishRuntimeFlowerStream(operation, true);
    };
    response.once('aborted', () => fail(new Error('Redi stream response was interrupted.')));
    response.once('error', fail);
    const contentType = response.headers['content-type'];
    const retryAfter = response.headers['retry-after'];
    return {
      ok: true,
      status: response.statusCode ?? 0,
      ...(contentType
        ? {
            content_type: Array.isArray(contentType) ? contentType[0] : contentType,
          }
        : {}),
      ...(retryAfter
        ? {
            retry_after: Array.isArray(retryAfter) ? retryAfter[0] : retryAfter,
          }
        : {}),
    };
  } catch (error) {
    finishRuntimeFlowerStream(operation, true);
    return { ok: false, error: runtimeFlowerErrorFromUnknown(error) };
  }
}

async function fetchRuntimeFlowerAttachmentPreview(request: RuntimeFlowerAttachmentPreviewRequest): Promise<RuntimeFlowerHTTPResponse> {
  const flowerTarget = await ensureRuntimeFlowerRecord();
  const record = flowerTarget.record;
  const requestPath = runtimeFlowerPath(`/_redeven_proxy/api/ai/uploads/${encodeURIComponent(request.attachment_id)}`);
  const url = new URL(requestPath, runtimeFlowerBaseURL(record));
  const environment = flowerTarget.local_environment;
  const stagingHeaders = {
    'Upload-Staging-Scope-ID': request.staging_scope_id,
    'Upload-Staging-Capability': request.staging_capability,
  };
  let accessHeaders: Record<string, string> = { ...await runtimeFlowerAccessHeaders(record, environment), ...stagingHeaders };
  return requestRuntimeFlowerAttachmentPreviewWithAccess({
    request: () => runtimeFlowerRequestHTTP(url, { method: 'GET', path: requestPath }, {
      headers: accessHeaders,
      accept: '*/*',
    }),
    invalidateAccess: () => {
      runtimeFlowerAccessCookies.delete(runtimeFlowerBaseURL(record));
    },
    refreshAccess: async () => {
      accessHeaders = {
        ...await runtimeFlowerAccessHeaders(record, environment),
        ...stagingHeaders,
      };
    },
  });
}

async function previewRuntimeFlowerAttachment(request: RuntimeFlowerAttachmentPreviewRequest): Promise<void> {
  const response = await fetchRuntimeFlowerAttachmentPreview(request);
  if (response.status < 200 || response.status >= 300) {
    const parsed = parseRuntimeFlowerJSON(response.body);
    const error = runtimeFlowerEnvelopeError(parsed, response.status);
    throw new Error(error?.message || `Redi attachment preview failed with HTTP ${response.status}.`);
  }
  await materializeRuntimeFlowerAttachmentPreview({
    bytes: response.bytes,
    contentType: response.headers['content-type'],
    tempRoot: app.getPath('temp'),
    fileSystem: {
      createDirectory: (prefix) => fs.mkdtemp(prefix),
      writeExclusive: (filePath, bytes) => fs.writeFile(filePath, bytes, { mode: 0o600, flag: 'wx' }),
      removeDirectory: (directoryPath) => fs.rm(directoryPath, { recursive: true, force: true }),
      openPath: (filePath) => shell.openPath(filePath),
      scheduleCleanup: (cleanup, delayMS) => {
        const timer = setTimeout(cleanup, delayMS);
        timer.unref();
      },
    },
  });
}

function runtimeFlowerAttachmentOperationKey(senderID: number, operationID: string): string {
  return `${senderID}:${operationID}`;
}

function runtimeFlowerMultipartFilename(displayName: string): string {
  return encodeURIComponent(displayName).replace(/[!'()*]/gu, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function writeRuntimeFlowerAttachmentBytes(request: ClientRequest, chunk: Buffer): Promise<void> {
  if (request.destroyed) throw new Error('Redi attachment upload is no longer active.');
  if (!request.write(chunk)) {
    await once(request, 'drain');
  }
}

function emitRuntimeFlowerAttachmentProgress(
  operation: RuntimeFlowerAttachmentOperation,
  state: RuntimeFlowerAttachmentProgress['state'],
): void {
  if (operation.sender.isDestroyed()) return;
  operation.sender.send(RUNTIME_FLOWER_ATTACHMENT_PROGRESS_CHANNEL, {
    operation_id: operation.key.slice(operation.key.indexOf(':') + 1),
    loaded_bytes: operation.expectedOffset,
    total_bytes: operation.totalBytes,
    state,
  } satisfies RuntimeFlowerAttachmentProgress);
}

async function prepareRuntimeFlowerAttachmentUpload(
  sender: WebContents,
  input: RuntimeFlowerAttachmentPrepareRequest,
): Promise<RuntimeFlowerAttachmentPrepareResponse> {
  if (input.size_bytes > RUNTIME_FLOWER_ATTACHMENT_MAX_BYTES) {
    return {
      ok: false,
      message: 'Redi attachment exceeds the Desktop transfer limit.',
    };
  }
  const key = runtimeFlowerAttachmentOperationKey(sender.id, input.operation_id);
  if (runtimeFlowerAttachmentOperations.has(key)) {
    return {
      ok: false,
      message: 'A Redi attachment upload with this operation id is already active.',
    };
  }
  const flowerTarget = input.environment_id
    ? await resolveRunningSettingsTarget({method: 'POST', path: '/_redeven_proxy/api/ai/uploads', environment_id: input.environment_id, expected_runtime_started_at_unix_ms: input.expected_runtime_started_at_unix_ms}, runningBrowserFlowerTarget)
    : await ensureRuntimeFlowerRecord();
  const record = flowerTarget.record;
  const accessCacheKey = runtimeFlowerBaseURL(record);
  const accessHeaders = await runtimeFlowerAccessHeaders(record, flowerTarget.local_environment);
  const boundary = `redeven-${crypto.randomBytes(18).toString('hex')}`;
  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="source"\r\n\r\n${input.source}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="attachment"; filename*=UTF-8''${runtimeFlowerMultipartFilename(input.display_name)}\r\n` +
      `Content-Type: ${input.media_type}\r\n\r\n`,
    'utf8',
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const contentLength = preamble.byteLength + input.size_bytes + footer.byteLength;
  const url = new URL('/_redeven_proxy/api/ai/uploads', runtimeFlowerBaseURL(record));
  const client = url.protocol === 'https:' ? https : http;
  const lease = input.environment_id ? await retainRuntimeFlowerTarget(flowerTarget, `flower-upload:${key}`, false) : undefined;
  let request!: ClientRequest;
  const response = new Promise<RuntimeFlowerHTTPResponse>((resolve, reject) => {
    if (sender.isDestroyed() || runtimeFlowerAttachmentOperations.has(key)) throw new Error('The Redi attachment operation is no longer available.');
    request = client.request(url, {
      method: 'POST',
      timeout: 120_000,
      headers: {
        Accept: 'application/json',
        ...accessHeaders,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': String(contentLength),
        'Idempotency-Key': input.upload_request_id,
        'Upload-Staging-Scope-ID': input.staging_scope_id,
        'Upload-Staging-Capability': input.staging_capability,
        'Upload-Content-SHA256': input.content_sha256,
        'Upload-Content-Length': String(input.size_bytes),
        'Upload-Display-Name-SHA256': input.display_name_sha256,
      },
    }, (incoming) => {
      void readRuntimeFlowerHTTPResponse(incoming).then(resolve, reject);
    });
    request.once('timeout', () => request.destroy(new Error('Redi attachment upload timed out.')));
    request.once('error', reject);
  });
  void response.finally(() => lease?.release()).catch(() => undefined);
  if (!request) { await response; throw new Error('The Redi attachment transfer did not start.'); }
  const operation: RuntimeFlowerAttachmentOperation = {
    key,
    sender,
    request,
    response,
    expectedOffset: 0,
    totalBytes: input.size_bytes,
		footer,
		accessCacheKey,
		settled: false,
  };
  trackRuntimeFlowerAttachmentOperation(runtimeFlowerAttachmentOperations, operation, (active) => {
    active.request.destroy(new Error('Redi attachment renderer was closed.'));
  });
  try {
    await writeRuntimeFlowerAttachmentBytes(request, preamble);
  } catch (error) {
    request.destroy(error instanceof Error ? error : new Error(String(error)));
    finishRuntimeFlowerAttachmentOperation(runtimeFlowerAttachmentOperations, operation);
    throw error;
  }
  emitRuntimeFlowerAttachmentProgress(operation, 'uploading');
  return {
    ok: true,
    operation_id: input.operation_id,
    chunk_size_bytes: RUNTIME_FLOWER_ATTACHMENT_CHUNK_SIZE_BYTES,
  };
}

async function writeRuntimeFlowerAttachmentChunk(
  sender: WebContents,
  operationID: string,
  offsetBytes: number,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<RuntimeFlowerAttachmentChunkResponse> {
  const key = runtimeFlowerAttachmentOperationKey(sender.id, operationID);
	const operation = runtimeFlowerAttachmentOperations.get(key);
	if (!operation || operation.settled) return { ok: false, message: 'Redi attachment upload is not active.' };
	if (!beginRuntimeFlowerAttachmentWrite(operation)) return { ok: false, message: 'A Redi attachment upload chunk is already being written.' };
	try {
		if (offsetBytes !== operation.expectedOffset || bytes.byteLength <= 0 || operation.expectedOffset + bytes.byteLength > operation.totalBytes) {
			return { ok: false, message: 'Redi attachment upload chunk is out of sequence.' };
		}
		await writeRuntimeFlowerAttachmentBytes(operation.request, Buffer.from(bytes));
    operation.expectedOffset += bytes.byteLength;
    emitRuntimeFlowerAttachmentProgress(operation, 'uploading');
    return { ok: true, next_offset_bytes: operation.expectedOffset };
  } catch (error) {
    operation.request.destroy(error instanceof Error ? error : new Error(String(error)));
    emitRuntimeFlowerAttachmentProgress(operation, 'failed');
		finishRuntimeFlowerAttachmentOperation(runtimeFlowerAttachmentOperations, operation);
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
	} finally {
		endRuntimeFlowerAttachmentWrite(operation);
	}
}

async function commitRuntimeFlowerAttachmentUpload(
  sender: WebContents,
  operationID: string,
): Promise<RuntimeFlowerAttachmentCommitResponse> {
  const key = runtimeFlowerAttachmentOperationKey(sender.id, operationID);
  const operation = runtimeFlowerAttachmentOperations.get(key);
  if (!operation || operation.settled) {
    return { ok: false, failureKind: 'local', error: { message: 'Redi attachment upload is not active.' } };
  }
  if (!beginRuntimeFlowerAttachmentWrite(operation)) {
    return { ok: false, failureKind: 'local', error: { message: 'Another Redi attachment upload write is already in progress.' } };
  }
  if (operation.expectedOffset !== operation.totalBytes) {
    endRuntimeFlowerAttachmentWrite(operation);
    return { ok: false, failureKind: 'local', error: { message: 'Redi attachment upload is incomplete.' } };
  }
  try {
    await writeRuntimeFlowerAttachmentBytes(operation.request, operation.footer);
    operation.request.end();
		const response = await operation.response;
		invalidateRuntimeFlowerAccessOnStatus(runtimeFlowerAccessCookies, operation.accessCacheKey, response.status);
    const parsed = parseRuntimeFlowerJSON(response.body);
    const error = runtimeFlowerEnvelopeError(parsed, response.status);
    if (error) {
      emitRuntimeFlowerAttachmentProgress(operation, 'failed');
      return { ok: false, error, failureKind: 'response' };
    }
    const dataRecord = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
    emitRuntimeFlowerAttachmentProgress(operation, 'completed');
    return {
      ok: true,
      data: dataRecord && Object.prototype.hasOwnProperty.call(dataRecord, 'data') ? dataRecord.data : parsed,
    };
  } catch (error) {
    emitRuntimeFlowerAttachmentProgress(operation, 'failed');
    return {
      ok: false,
      error: runtimeFlowerErrorFromUnknown(error),
      failureKind: 'transport_unknown',
    };
  } finally {
    if (!operation.request.destroyed) operation.request.destroy();
    endRuntimeFlowerAttachmentWrite(operation);
    finishRuntimeFlowerAttachmentOperation(runtimeFlowerAttachmentOperations, operation);
  }
}

function cancelRuntimeFlowerAttachmentUpload(sender: WebContents, operationID: string): RuntimeFlowerAttachmentCancelResponse {
  const key = runtimeFlowerAttachmentOperationKey(sender.id, operationID);
  const operation = runtimeFlowerAttachmentOperations.get(key);
  if (!operation || operation.settled) return { ok: true, cancelled: false };
  emitRuntimeFlowerAttachmentProgress(operation, 'cancelled');
  operation.request.destroy(new Error('Redi attachment upload was cancelled.'));
  finishRuntimeFlowerAttachmentOperation(runtimeFlowerAttachmentOperations, operation);
  return { ok: true, cancelled: true };
}

function runtimeTargetDetail(
  hostAccess: DesktopRuntimeHostAccess,
  placement: DesktopRuntimePlacement,
): string {
  if (placement.kind === 'container_process') {
    const containerLabel = placement.container_label || placement.container_ref || placement.container_id;
    if (hostAccess.kind === 'ssh_host') {
      return `${desktopSSHAuthority(hostAccess.ssh)} · ${containerLabel}`;
    }
    return containerLabel;
  }
  if (hostAccess.kind === 'ssh_host') {
    return desktopSSHAuthority(hostAccess.ssh);
  }
  return 'This device';
}

type RuntimeLifecycleWorkflowAttempt = LauncherOperationAttemptIdentity & Readonly<{
  workflow: RuntimeLifecycleWorkflow;
}>;

const RUNTIME_LIFECYCLE_WORKFLOW_OWNER_STATUSES: readonly DesktopLauncherOperationSnapshot['status'][] = [
  'running',
  'canceling',
  'cleanup_running',
];

const runtimeLifecycleWorkflowAttemptsByKey = new Map<string, RuntimeLifecycleWorkflowAttempt>();

function launcherOperationCanOwnRuntimeLifecycleWorkflow(
  snapshot: DesktopLauncherOperationSnapshot | null,
): snapshot is DesktopLauncherOperationSnapshot {
  return !!snapshot && RUNTIME_LIFECYCLE_WORKFLOW_OWNER_STATUSES.includes(snapshot.status);
}

function runtimeLifecycleAttemptIdentity(
  snapshot: DesktopLauncherOperationSnapshot | null,
): LauncherOperationAttemptIdentity | null {
  if (!launcherOperationCanOwnRuntimeLifecycleWorkflow(snapshot)) {
    return null;
  }
  return {
    action: snapshot.action,
    started_at_unix_ms: snapshot.started_at_unix_ms,
  };
}

function runtimeLifecycleAttemptMatchesSnapshot(
  attempt: RuntimeLifecycleWorkflowAttempt,
  snapshot: DesktopLauncherOperationSnapshot | null,
  operation: DesktopRuntimeLifecycleOperation,
): boolean {
  if (attempt.workflow.progress().operation !== operation) {
    return false;
  }
  const identity = runtimeLifecycleAttemptIdentity(snapshot);
  return !!identity
    && attempt.action === identity.action
    && attempt.started_at_unix_ms === identity.started_at_unix_ms;
}

function runtimeLifecycleAttemptMatchesIdentity(
  attempt: RuntimeLifecycleWorkflowAttempt,
  identity: LauncherOperationAttemptIdentity,
): boolean {
  return attempt.action === identity.action
    && attempt.started_at_unix_ms === identity.started_at_unix_ms;
}

function runtimeLifecycleWorkflowFromInput(
  operationKey: string,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation: DesktopRuntimeLifecycleOperation;
    targetID?: string;
    targetLabel: string;
  }>,
): RuntimeLifecycleWorkflow {
  const key = compact(operationKey);
  return new RuntimeLifecycleWorkflow({
    location: desktopRuntimeLifecycleLocation(input.hostAccess, input.placement),
    operation: input.operation,
    target_id: compact(input.targetID) || key,
    target_label: input.targetLabel,
    target_detail: runtimeTargetDetail(input.hostAccess, input.placement),
  });
}

function beginRuntimeLifecycleWorkflowAttempt(
  operationKey: string,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation: DesktopRuntimeLifecycleOperation;
    targetID?: string;
    targetLabel: string;
  }>,
): RuntimeLifecycleWorkflow {
  const key = compact(operationKey);
  const snapshot = launcherOperations.get(key);
  const identity = runtimeLifecycleAttemptIdentity(snapshot);
  if (!identity) {
    throw new Error(`Runtime lifecycle operation "${key}" is not active.`);
  }
  const currentProgress = snapshot?.lifecycle_progress;
  const workflow = currentProgress?.operation === input.operation
    ? RuntimeLifecycleWorkflow.fromProgress(currentProgress)
    : runtimeLifecycleWorkflowFromInput(key, input);
  runtimeLifecycleWorkflowAttemptsByKey.set(key, {
    ...identity,
    workflow,
  });
  return workflow;
}

function runtimeLifecycleInitialPhase(
  location: ReturnType<typeof desktopRuntimeLifecycleLocation>,
): DesktopRuntimeLifecycleStepID {
  switch (location) {
    case 'local_host':
      return 'checking_existing_runtime';
    case 'local_container':
      return 'checking_container';
    case 'wsl_host':
    case 'ssh_host':
    case 'ssh_container':
      return 'checking_host';
  }
}

function _initializeRuntimeLifecycleOperation(
  operationKey: string,
  operation: DesktopLauncherOperationSnapshot,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    lifecycleOperation: DesktopRuntimeLifecycleOperation;
    targetID: string;
    targetLabel: string;
    detail: string;
  }>,
): LauncherOperationAttemptIdentity {
  const owner = {
    action: operation.action,
    started_at_unix_ms: operation.started_at_unix_ms,
  } satisfies LauncherOperationAttemptIdentity;
  const workflow = beginRuntimeLifecycleWorkflowAttempt(operationKey, {
    hostAccess: input.hostAccess,
    placement: input.placement,
    operation: input.lifecycleOperation,
    targetID: input.targetID,
    targetLabel: input.targetLabel,
  });
  workflow.commitPlan({
    state: 'executing',
    steps: workflow.currentStepIDs(),
  });
  const initialPhase = runtimeLifecycleInitialPhase(
    desktopRuntimeLifecycleLocation(input.hostAccess, input.placement),
  );
  workflow.beginStep(initialPhase, input.detail);
  const progress = workflow.progress();
  launcherOperations.updateCurrentAttempt(operationKey, owner, {
    phase: progress.active_step_id,
    detail: input.detail,
    active_progress_surface: 'runtime_lifecycle',
    lifecycle_progress: progress,
  });
  return owner;
}

function runtimeLifecycleWorkflowForOperation(
  operationKey: string,
  owner: LauncherOperationAttemptIdentity,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation: DesktopRuntimeLifecycleOperation;
    targetID?: string;
    targetLabel: string;
  }>,
): RuntimeLifecycleWorkflow {
  const key = compact(operationKey);
  const snapshot = launcherOperations.get(key);
  const existing = runtimeLifecycleWorkflowAttemptsByKey.get(key);
  if (
    existing
    && runtimeLifecycleAttemptMatchesIdentity(existing, owner)
    && runtimeLifecycleAttemptMatchesSnapshot(existing, snapshot, input.operation)
  ) {
    return existing.workflow;
  }
  if (existing && !runtimeLifecycleAttemptMatchesIdentity(existing, owner)) {
    return runtimeLifecycleWorkflowFromInput(key, input);
  }
  if (existing) {
    runtimeLifecycleWorkflowAttemptsByKey.delete(key);
  }
  const currentProgress = snapshot?.lifecycle_progress;
  const identity = runtimeLifecycleAttemptIdentity(snapshot);
  if (
    currentProgress
    && currentProgress.operation === input.operation
    && identity
    && identity.action === owner.action
    && identity.started_at_unix_ms === owner.started_at_unix_ms
  ) {
    const hydrated = RuntimeLifecycleWorkflow.fromProgress(currentProgress);
    runtimeLifecycleWorkflowAttemptsByKey.set(key, {
      ...identity,
      workflow: hydrated,
    });
    return hydrated;
  }
  const workflow = runtimeLifecycleWorkflowFromInput(key, input);
  if (
    identity
    && identity.action === owner.action
    && identity.started_at_unix_ms === owner.started_at_unix_ms
  ) {
    runtimeLifecycleWorkflowAttemptsByKey.set(key, {
      ...identity,
      workflow,
    });
  }
  return workflow;
}

type RuntimeLifecycleWorkflowFailureResult = Readonly<{
  step_failure: RuntimeLifecycleStepFailureError;
  lifecycle_progress: DesktopRuntimeLifecycleProgress;
}>;

function runtimeLifecycleWorkflowFailure(
  operationKey: string,
  owner: LauncherOperationAttemptIdentity,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation: DesktopRuntimeLifecycleOperation;
    targetID?: string;
    targetLabel: string;
    error: unknown;
    fallback: DesktopOperationFailurePresentation;
  }>,
): RuntimeLifecycleWorkflowFailureResult {
  const workflow = runtimeLifecycleWorkflowForOperation(operationKey, owner, input);
  const location = desktopRuntimeLifecycleLocation(input.hostAccess, input.placement);
  const reportedFailedStepID = runtimeLifecycleStepIDFromError(input.error);
  const activeStepID = workflow.progress().active_step_id;
  const activeStep = workflow.stepStates().find((step) => step.id === activeStepID);
  const failedStepID = activeStep?.tasks?.length
    ? activeStepID
    : reportedFailedStepID ?? activeStepID;
  if (activeStep?.tasks?.length && activeStep.status === 'running') {
    workflow.updateStepTasks(activeStepID, activeStep.tasks.map((task) => ({
      ...task,
      status: task.id === 'runtime' ? 'failed' : task.status === 'running' ? 'canceled' : task.status,
    })), input.fallback.summary);
  }
  const failurePlan = runtimeLifecyclePlanIncludingStep({
    location,
    operation: input.operation,
    currentSteps: workflow.currentStepIDs(),
    step: failedStepID,
  });
  workflow.ensureStepPlanned(failedStepID, {
    state: failurePlan.state,
    steps: failurePlan.steps.map((step) => step.id),
    omitted_steps: failurePlan.omitted_steps,
  });
  const stepFailure = workflow.failStep(input.error, input.fallback, failedStepID);
  return {
    step_failure: stepFailure,
    lifecycle_progress: workflow.progress(),
  };
}

function completeRuntimeLifecycleWorkflowProgress(
  operationKey: string,
  owner: LauncherOperationAttemptIdentity,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation: DesktopRuntimeLifecycleOperation;
    phase: DesktopRuntimeLifecyclePhase;
    targetID?: string;
    targetLabel: string;
    detail?: string;
  }>,
): DesktopRuntimeLifecycleProgress {
  const location = desktopRuntimeLifecycleLocation(input.hostAccess, input.placement);
  const workflow = runtimeLifecycleWorkflowForOperation(operationKey, owner, input);
  const completionPlan = runtimeLifecyclePlanIncludingStep({
    location,
    operation: input.operation,
    currentSteps: workflow.currentStepIDs(),
    step: input.phase,
  });
  workflow.ensureStepPlanned(input.phase, {
    state: completionPlan.state,
    steps: completionPlan.steps.map((step) => step.id),
    omitted_steps: completionPlan.omitted_steps,
  });
  const status = workflow.stepStates().find((step) => step.id === input.phase)?.status;
  if (status === 'succeeded') {
    return workflow.progress();
  }
  workflow.completeThrough(input.phase);
  return workflow.progress();
}

function _currentRuntimeLifecycleWorkflowProgress(
  operationKey: string,
  owner: LauncherOperationAttemptIdentity,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation: DesktopRuntimeLifecycleOperation;
    targetID?: string;
    targetLabel: string;
  }>,
): DesktopRuntimeLifecycleProgress {
  return runtimeLifecycleWorkflowForOperation(operationKey, owner, input).progress();
}

function clearRuntimeLifecycleWorkflow(
  operationKey: string,
  owner?: LauncherOperationAttemptIdentity,
): void {
  const key = compact(operationKey);
  const current = runtimeLifecycleWorkflowAttemptsByKey.get(key);
  if (owner && current && !runtimeLifecycleAttemptMatchesIdentity(current, owner)) {
    return;
  }
  runtimeLifecycleWorkflowAttemptsByKey.delete(key);
}

function updateRuntimeLifecycleOperation(
  operationKey: string,
  owner: LauncherOperationAttemptIdentity,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation?: DesktopRuntimeLifecycleOperation;
    phase: DesktopRuntimeLifecyclePhase;
    targetID?: string;
    targetLabel: string;
    title: string;
    titleKey?: DesktopLauncherOperationSnapshot['title_key'];
    detail: string;
    detailKey?: DesktopLauncherOperationSnapshot['detail_key'];
    status?: DesktopLauncherOperationSnapshot['status'];
    failedPhase?: DesktopRuntimeLifecyclePhase;
    planPatch?: RuntimeLifecyclePlanPatch;
    failure?: DesktopOperationFailurePresentation;
    cancelable?: boolean;
    tasks?: readonly DesktopComponentTaskProgress[];
  }>,
): void {
  const current = launcherOperations.get(operationKey);
  if (
    !current
    || current.action !== owner.action
    || current.started_at_unix_ms !== owner.started_at_unix_ms
    || (current.status !== 'running'
      && current.status !== 'canceling'
      && current.status !== 'cleanup_running')
  ) {
    return;
  }
  const operation = input.operation ?? current?.lifecycle_progress?.operation ?? 'start';
  const location = desktopRuntimeLifecycleLocation(input.hostAccess, input.placement);
  const workflow = runtimeLifecycleWorkflowForOperation(operationKey, owner, {
    hostAccess: input.hostAccess,
    placement: input.placement,
    operation,
    targetID: input.targetID,
    targetLabel: input.targetLabel,
  });
  if (input.failedPhase) {
    const failurePlan = runtimeLifecyclePlanIncludingStep({
      location,
      operation,
      currentSteps: workflow.currentStepIDs(),
      step: input.failedPhase,
    });
    workflow.ensureStepPlanned(input.failedPhase, {
      state: failurePlan.state,
      steps: failurePlan.steps.map((step) => step.id),
      omitted_steps: failurePlan.omitted_steps,
    });
    workflow.failStep(input.failure ?? new Error(input.detail), input.failure ?? desktopOperationFailurePresentation({
      code: 'operation_failed',
      title: input.title,
      summary: input.detail,
      targetLabel: input.targetLabel,
    }), input.failedPhase);
  } else {
    const planUpdate = input.planPatch
      ? workflow.commitPlan(runtimeLifecyclePlanPatchPreservingObservedHistory({
          currentSteps: workflow.stepStates(),
          patch: input.planPatch,
        }))
      : (() => {
          const currentStepStates = workflow.stepStates();
          const phaseAlreadyPlanned = currentStepStates.some((step) => step.id === input.phase);
          const phasePlan = runtimeLifecyclePlanIncludingStep({
            location,
            operation,
            currentSteps: phaseAlreadyPlanned
              ? workflow.currentStepIDs()
              : currentStepStates
                .filter((step) => step.status !== 'pending')
                .map((step) => step.id),
            step: input.phase,
          });
          return workflow.ensureStepPlanned(input.phase, {
            state: phasePlan.state,
            steps: phasePlan.steps.map((step) => step.id),
            omitted_steps: phasePlan.omitted_steps,
          });
        })();
    const currentStep = workflow.progress().active_step_id;
    const currentStatus = workflow.stepStates().find((step) => step.id === input.phase)?.status;
    const currentStepIndex = workflow.currentStepIDs().indexOf(currentStep);
    const nextStepIndex = workflow.currentStepIDs().indexOf(input.phase);
    let update: ReturnType<RuntimeLifecycleWorkflow['observeStep']> | ReturnType<RuntimeLifecycleWorkflow['beginStep']>;
    if (currentStep === input.phase && currentStatus === 'running') {
      update = workflow.observeStep(input.phase, input.detail);
    } else if (currentStatus === 'succeeded' || currentStatus === 'failed') {
      update = null;
    } else if (currentStepIndex >= 0 && nextStepIndex > currentStepIndex) {
      update = workflow.advanceToStep(input.phase, input.detail);
    } else {
      update = workflow.beginStep(input.phase, input.detail);
    }
    if (input.tasks && workflow.stepStates().find((step) => step.id === input.phase)?.status === 'running') {
      workflow.updateStepTasks(input.phase, input.tasks, input.detail);
    }
    if (!update && !planUpdate && !input.tasks) {
      return;
    }
  }
  const lifecycleProgress = workflow.progress();
  launcherOperations.updateCurrentAttempt(operationKey, owner, {
    ...(input.status ? { status: input.status } : {}),
    active_progress_surface: 'runtime_lifecycle',
    phase: lifecycleProgress.active_step_id,
    title: input.title,
    title_key: input.titleKey,
    detail: input.detail,
    detail_key: input.detailKey,
    lifecycle_progress: lifecycleProgress,
    ...(input.failure ? { failure: input.failure } : {}),
    ...(input.cancelable !== undefined ? { cancelable: input.cancelable } : {}),
  });
}

function runtimeLifecyclePhaseFromManagedRuntime(
  phase: ManagedRuntimeProgress['phase'],
): DesktopRuntimeLifecyclePhase {
  switch (phase) {
    case 'checking_existing_runtime': return 'checking_existing_runtime';
    case 'discovering_runtime_instances': return 'discovering_runtime_instances';
    case 'stopping_runtime_process': return 'stopping_runtime_process';
    case 'verifying_runtime_stopped': return 'verifying_runtime_stopped';
    case 'verifying_runtime_inventory': return 'verifying_runtime_inventory';
    case 'starting_runtime': return 'starting_runtime_process';
    case 'waiting_for_readiness':
    case 'runtime_ready': return 'checking_runtime_service';
  }
}

function runtimeLifecyclePhaseFromPlacement(
  phase: RuntimePlacementProgress['phase'],
): DesktopRuntimeLifecyclePhase {
  switch (phase) {
    case 'checking_host': return 'checking_host';
    case 'checking_container': return 'checking_container';
    case 'detecting_platform': return 'detecting_platform';
    case 'checking_runtime': return 'checking_runtime_package';
    case 'discovering_runtime_instances': return 'discovering_runtime_instances';
    case 'stopping_runtime_process': return 'stopping_runtime_process';
    case 'verifying_runtime_stopped': return 'verifying_runtime_stopped';
    case 'verifying_runtime_inventory': return 'verifying_runtime_inventory';
    case 'preparing_runtime_package': return 'preparing_runtime_package';
    case 'runtime_package_ready': return 'preparing_runtime_package';
    case 'installing_runtime': return 'installing_runtime_package';
    case 'starting_runtime_daemon': return 'starting_runtime_process';
    case 'waiting_runtime_daemon':
    case 'runtime_ready': return 'checking_runtime_service';
  }
}

function sshRuntimeLifecyclePhase(
  phase: DesktopSSHRuntimeProgress['phase'],
): DesktopRuntimeLifecyclePhase {
  switch (phase) {
    case 'ssh_connecting':
    case 'ssh_control_ready': return 'checking_host';
    case 'ssh_checking_runtime':
    case 'ssh_runtime_ready': return 'checking_runtime_package';
    case 'ssh_detecting_platform': return 'detecting_platform';
    case 'ssh_preparing_upload': return 'preparing_runtime_package';
    case 'ssh_runtime_package_ready': return 'preparing_runtime_package';
    case 'ssh_remote_installing':
    case 'ssh_creating_upload_dir':
    case 'ssh_uploading_archive':
    case 'ssh_installing_upload': return 'preparing_runtime_package';
    case 'ssh_activating_runtime_package': return 'installing_runtime_package';
    case 'ssh_discovering_runtime_instances': return 'discovering_runtime_instances';
    case 'ssh_stopping_runtime_process': return 'stopping_runtime_process';
    case 'ssh_verifying_runtime_stopped': return 'verifying_runtime_stopped';
    case 'ssh_verifying_runtime_inventory': return 'verifying_runtime_inventory';
    case 'ssh_starting_runtime': return 'starting_runtime_process';
    case 'ssh_waiting_report':
    case 'ssh_cleaning_startup_resources': return 'checking_runtime_service';
  }
}

type DirectRuntimeLifecycleProgressReporter = (
  phase: DesktopRuntimeLifecyclePhase,
  title: string,
  detail: string,
  planPatch?: RuntimeLifecyclePlanPatch,
  tasks?: readonly DesktopComponentTaskProgress[],
) => void;

function runtimePackageProgressReporter<Progress extends Readonly<{
  phase: string;
  title: string;
  detail: string;
  transfer?: import('../shared/desktopComponentTaskProgress').DesktopRuntimeTransferProgress;
}>>(input: Readonly<{
  strategy: DesktopComponentTaskProgress['strategy'];
  mapPhase: (phase: Progress['phase']) => DesktopRuntimeLifecyclePhase;
  runtimeReadyPhase: Progress['phase'];
  runtimeTaskPhase: (phase: Progress['phase']) => DesktopComponentTaskProgress['phase'] | null;
  update: DirectRuntimeLifecycleProgressReporter;
}>): (progress: Progress) => void {
  const publishRuntimeTask = (
    detail: string,
    status: DesktopComponentTaskProgress['status'],
    phase: DesktopComponentTaskProgress['phase'],
    transfer?: Progress['transfer'],
  ): void => {
    input.update(
      'preparing_runtime_package',
      'Preparing Runtime package',
      detail,
      undefined,
      [{ id: 'runtime', status, phase, strategy: input.strategy, ...transfer }],
    );
  };
  return (progress) => {
    if (progress.transfer) {
      publishRuntimeTask(progress.detail, 'running', 'transferring', progress.transfer);
      return;
    }
    const runtimePhase = input.runtimeTaskPhase(progress.phase);
    if (runtimePhase) {
      publishRuntimeTask(progress.detail, 'running', runtimePhase);
      return;
    }
    if (progress.phase === input.runtimeReadyPhase) {
      publishRuntimeTask(progress.detail, 'succeeded', 'ready');
      return;
    }
    input.update(input.mapPhase(progress.phase), progress.title, progress.detail);
  };
}

function buildOpenConnectionProgress(input: Readonly<{
  hostAccess: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
  phase: DesktopOpenConnectionPhase;
  environmentID: string;
  environmentLabel: string;
  targetID?: string;
  targetLabel?: string;
  targetDetail?: string;
  location?: DesktopOpenConnectionLocation;
}>): DesktopOpenConnectionProgress {
  return openConnectionProgress({
    location: input.location ?? desktopOpenConnectionLocation(input.hostAccess, input.placement),
    phase: input.phase,
    environmentID: input.environmentID,
    environmentLabel: input.environmentLabel,
    targetID: input.targetID,
    targetLabel: input.targetLabel,
    targetDetail: input.targetDetail ?? runtimeTargetDetail(input.hostAccess, input.placement),
  });
}

function updateOpenConnectionOperation(
  operationKey: string,
  input: Readonly<{
    hostAccess: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    phase: DesktopOpenConnectionPhase;
    environmentID: string;
    environmentLabel: string;
    targetID?: string;
    targetLabel?: string;
    title: string;
    detail: string;
    status?: DesktopLauncherOperationSnapshot['status'];
    failure?: DesktopOperationFailurePresentation;
    cancelable?: boolean;
  }>,
): void {
  launcherOperations.update(operationKey, {
    active_progress_surface: 'open',
    ...(input.status ? { status: input.status } : {}),
    phase: input.phase,
    title: input.title,
    detail: input.detail,
    open_progress: buildOpenConnectionProgress(input),
    ...(input.failure ? { failure: input.failure } : {}),
    ...(input.cancelable !== undefined ? { cancelable: input.cancelable } : {}),
  });
}

type DirectRuntimeStopProgressInput = Readonly<{
  operationKey: string;
  owner: LauncherOperationAttemptIdentity;
  hostAccess: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
  targetID: string;
  targetLabel: string;
  updateProgress: (
    phase: DesktopRuntimeLifecyclePhase,
    title: string,
    detail: string,
    planPatch?: RuntimeLifecyclePlanPatch,
  ) => void;
}>;

type DirectRuntimeStopInput = DirectRuntimeStopProgressInput & Readonly<{
  inspect: () => Promise<DesktopRuntimeProcessInventory>;
  stop: (inventory: DesktopRuntimeProcessInventory) => Promise<DesktopRuntimeProcessStopResult>;
}>;

function directRuntimeAlreadyStoppedPlan(input: DirectRuntimeStopProgressInput): RuntimeLifecyclePlanPatch {
  const workflow = runtimeLifecycleWorkflowForOperation(input.operationKey, input.owner, {
    hostAccess: input.hostAccess,
    placement: input.placement,
    operation: 'stop',
    targetID: input.targetID,
    targetLabel: input.targetLabel,
  });
  const plan = runtimeLifecyclePlanAfterProcessInventory({
    location: desktopRuntimeLifecycleLocation(input.hostAccess, input.placement),
    operation: 'stop',
    currentSteps: workflow.stepStates(),
    hasProcesses: false,
  });
  return {
    state: plan.state,
    steps: plan.steps.map((step) => step.id),
    omitted_steps: plan.omitted_steps,
  };
}

function markDirectRuntimeAlreadyStopped(
  input: DirectRuntimeStopProgressInput,
  detail: string,
): void {
  input.updateProgress(
    'runtime_already_stopped',
    'Runtime already stopped',
    detail,
    directRuntimeAlreadyStoppedPlan(input),
  );
}

async function executeDirectRuntimeStop(input: DirectRuntimeStopInput): Promise<void> {
  input.updateProgress(
    'discovering_runtime_instances',
    'Discovering Runtime processes',
    'Desktop is verifying the registered Runtime process identities.',
  );
  const inventory = await input.inspect();
  requireDesktopRuntimeProcessIdentity(inventory);
  if (inventory.instances.length === 0) {
    markDirectRuntimeAlreadyStopped(input, 'Desktop found no Redeven Runtime process for this target.');
    return;
  }

  input.updateProgress(
    'stopping_runtime_process',
    'Stopping Runtime processes',
    `Desktop is stopping ${desktopRuntimeProcessStopTargetCount(inventory)} verified Runtime process(es).`,
  );
  const stopped = await input.stop(inventory);
  input.updateProgress(
    'verifying_runtime_stopped',
    'Verifying Runtime stopped',
    'Desktop is confirming that no matching Redeven Runtime process remains.',
  );
  if (stopped.after.instances.length > 0) {
    throw new Error('Desktop could not verify an empty Redeven Runtime process inventory.');
  }
}

function runtimeLifecycleFailureToastTitle(
  operation: DesktopRuntimeLifecycleOperation = 'start',
): string {
  switch (operation) {
    case 'stop':
      return 'Runtime Stop Failed';
    case 'restart':
      return 'Runtime Restart Failed';
    case 'update':
      return 'Runtime Update Failed';
    default:
      return 'Runtime Start Failed';
  }
}

function runtimeLifecycleFailureSummary(
  operation: DesktopRuntimeLifecycleOperation = 'start',
): string {
  switch (operation) {
    case 'stop':
      return 'Stop Runtime did not complete.';
    case 'restart':
      return 'Restart Runtime did not complete.';
    case 'update':
      return 'Update Runtime did not complete.';
    default:
      return 'Start Runtime did not complete.';
  }
}

function runtimeStateIncompatibleNextActions(
  operationKey: string,
  environmentID: string,
): readonly DesktopLauncherOperationNextAction[] {
  return [
    {
      kind: 'retry',
      operation_key: operationKey,
      label: 'Review reinstall target',
      label_key: 'environmentAction.reinstallRedeven',
      retry_action: {
        kind: 'preview_reinstall_target',
        environment_id: environmentID,
        mode: 'wipe_data',
      },
    },
    {
      kind: 'copy_diagnostics',
      operation_key: operationKey,
      label: 'Copy log',
      label_key: 'progress.copyLog',
    },
    {
      kind: 'dismiss',
      operation_key: operationKey,
      label: 'Dismiss',
      label_key: 'progress.dismiss',
    },
  ];
}

function openConnectionFailureNextActions(
  operationKey: string,
  environmentID: string,
  options: Readonly<{
    includeUpdateRuntime?: boolean;
    includeDesktopUpdate?: boolean;
    desktopUpdateAvailable?: boolean;
    retryAction?: DesktopLauncherActionRequest;
    retryLabelKey?: DesktopTranslationKey;
    failureCode?: DesktopOperationFailurePresentation['code'];
  }> = {},
): readonly DesktopLauncherOperationNextAction[] {
  if (options.failureCode === 'reinstall_required') {
    return runtimeStateIncompatibleNextActions(operationKey, environmentID);
  }
  return [
    ...(options.includeUpdateRuntime && compact(environmentID) !== '' ? [{
      kind: 'update_runtime' as const,
      environment_id: compact(environmentID),
      label: 'Update runtime',
    }] : []),
    ...(options.includeDesktopUpdate && options.desktopUpdateAvailable === true && compact(environmentID) !== '' ? [{
      kind: 'manage_desktop_update' as const,
      environment_id: compact(environmentID),
      label: 'Update Redeven Desktop',
    }] : []),
    ...(options.retryAction ? [{
      kind: 'retry' as const,
      operation_key: operationKey,
      label: 'Try again',
      ...(options.retryLabelKey ? { label_key: options.retryLabelKey } : {}),
      retry_action: options.retryAction,
    }] : []),
    {
      kind: 'refresh_status',
      environment_id: compact(environmentID) || undefined,
      label: 'Refresh status',
    },
    {
      kind: 'copy_diagnostics',
      operation_key: operationKey,
      label: 'Copy log',
    },
    {
      kind: 'dismiss',
      operation_key: operationKey,
      label: 'Dismiss',
    },
  ];
}

function desktopUpdateHandoffAvailable(
  preferences: DesktopPreferences,
  environmentID: string,
): boolean {
  return Boolean(findLocalEnvironmentByID(preferences, environmentID));
}

function runtimeOpenFailureRecoveryActions(input: Readonly<{
  error?: unknown;
  failure?: DesktopOperationFailurePresentation;
  launcherFailure?: DesktopLauncherActionFailure | null;
  maintenance?: DesktopRuntimeMaintenanceRequirement | null;
  runtimeService?: RuntimeServiceSnapshot | null;
}>): Readonly<{
  includeUpdateRuntime: boolean;
  includeDesktopUpdate: boolean;
}> {
  const failureCode = input.failure?.code ?? input.launcherFailure?.failure?.code;
  if (failureCode === 'desktop_update_required') {
    return { includeUpdateRuntime: false, includeDesktopUpdate: true };
  }
  if (failureCode === 'runtime_update_required') {
    return { includeUpdateRuntime: true, includeDesktopUpdate: false };
  }
  if (input.maintenance?.recovery_action === 'update_runtime') {
    return { includeUpdateRuntime: true, includeDesktopUpdate: false };
  }
  return {
    includeUpdateRuntime: runtimeServiceNeedsRuntimeUpdate(input.runtimeService),
    includeDesktopUpdate: runtimeServiceNeedsDesktopUpdate(input.runtimeService),
  };
}

function resolveSSHRuntimeReleaseTag(): string {
  const versionCandidates = [
    process.env.REDEVEN_DESKTOP_SSH_RUNTIME_RELEASE_TAG,
    process.env.REDEVEN_DESKTOP_BUNDLE_VERSION,
    process.env.REDEVEN_DESKTOP_VERSION,
    app.getVersion(),
  ];
  const clean = versionCandidates
    .map((value) => String(value ?? '').trim())
    .find((value) => value !== '') ?? '';
  if (clean === '') {
    throw new Error('Desktop could not resolve the SSH runtime release tag. Set REDEVEN_DESKTOP_SSH_RUNTIME_RELEASE_TAG for dev SSH bootstrap, or use a packaged Desktop build with a release version.');
  }
  return clean.startsWith('v') ? clean : `v${clean}`;
}

function desktopRuntimePackageCacheRoot(): string {
  return runtimePackageCacheRoot(desktopProductCacheRoot());
}

function desktopCodeWorkspaceEnginePackageCacheRoot(): string {
  return codeWorkspaceEnginePackageCacheRoot(desktopProductCacheRoot());
}

type DesktopCodeWorkspaceEnginePackagePlatform = Parameters<typeof prepareCodeWorkspaceEnginePackage>[0]['platform'];

const desktopCodeWorkspaceEnginePackageJobTTLMS = 30 * 60 * 1000;
const desktopCodeWorkspaceEnginePackageArchiveLimitBytes = 2 * 1024 * 1024 * 1024;

type DesktopCodeWorkspacePreparationOperation = Readonly<{
  operationID: string;
  webContentsID: number;
  controller: AbortController;
}>;

const desktopCodeWorkspacePreparationOperations = new Map<string, DesktopCodeWorkspacePreparationOperation>();

function beginDesktopCodeWorkspacePreparationOperation(operationID: string, webContentsID: number): DesktopCodeWorkspacePreparationOperation | null {
  if (desktopCodeWorkspacePreparationOperations.has(operationID)) {
    return null;
  }
  const operation = {
    operationID,
    webContentsID,
    controller: new AbortController(),
  };
  desktopCodeWorkspacePreparationOperations.set(operationID, operation);
  return operation;
}

function finishDesktopCodeWorkspacePreparationOperation(operation: DesktopCodeWorkspacePreparationOperation): void {
  if (desktopCodeWorkspacePreparationOperations.get(operation.operationID) === operation) {
    desktopCodeWorkspacePreparationOperations.delete(operation.operationID);
  }
}

const desktopCodeWorkspaceEnginePackageJobs = new DesktopCodeWorkspacePackageJobStore({
  ttlMS: desktopCodeWorkspaceEnginePackageJobTTLMS,
  finishOperation: (operation) => finishDesktopCodeWorkspacePreparationOperation(operation as DesktopCodeWorkspacePreparationOperation),
});

function emitDesktopCodeWorkspaceProgress(
  sender: WebContents,
  operationID: string,
  progress: Omit<DesktopCodeWorkspaceProgress, 'operation_id' | 'updated_at_unix_ms'>,
): void {
  if (sender.isDestroyed()) return;
  sender.send(DESKTOP_CODE_WORKSPACE_PROGRESS_CHANNEL, {
    operation_id: operationID,
    ...progress,
    updated_at_unix_ms: Date.now(),
  } satisfies DesktopCodeWorkspaceProgress);
}

async function pruneDesktopRuntimePackageCacheForCurrentRelease(): Promise<void> {
  await pruneDesktopRuntimePackageCache({
    cacheRoot: desktopRuntimePackageCacheRoot(),
    activeReleaseTag: resolveSSHRuntimeReleaseTag(),
  });
}

async function markSavedExternalTargetUsed(environmentID: string, rawURL: string): Promise<void> {
  await mutateDesktopPreferences((current) => markSavedEnvironmentUsed(current, {
    environment_id: environmentID,
    local_ui_url: rawURL,
  }));
}

function savedRuntimePlacementSSHPassword(
  preferences: DesktopPreferences,
  hostAccess: DesktopRuntimeHostAccess,
  placement: DesktopRuntimePlacement,
  targetID: DesktopRuntimeTargetID,
  environmentID: string,
  requestPassword = '',
): string {
  if (hostAccess.kind !== 'ssh_host') {
    return '';
  }
  const savedTarget = preferences.saved_runtime_targets.find((target) => (
    target.id === targetID || target.id === compact(environmentID)
  )) ?? null;
  return savedTarget?.ssh_password_configured === true
    ? savedTarget.ssh_password ?? ''
    : compact(requestPassword);
}

function sshRuntimeMaintenanceFromStartup(
  startup: StartupReport,
  fallbackMessage: string,
): DesktopRuntimeMaintenanceRequirement {
  const runtimeService = startup.runtime_service;
  const needsUpdate = runtimeServiceNeedsRuntimeUpdate(runtimeService)
    || runtimeService?.open_readiness?.reason_code === 'runtime_update_required';
  const message = compact(runtimeService?.open_readiness?.message)
    || compact(runtimeService?.compatibility_message)
    || fallbackMessage;
  return buildDesktopRuntimeMaintenanceRequirement({
    kind: needsUpdate ? 'runtime_update_required' : 'runtime_restart_required',
    required_for: 'open',
    recovery_action: needsUpdate ? 'update_runtime' : 'restart_runtime',
    can_desktop_start: false,
    can_desktop_restart: Number.isInteger(startup.pid) && Number(startup.pid) > 0,
    has_active_work: runtimeServiceHasActiveWork(runtimeService),
    active_work_label: formatRuntimeServiceWorkload(runtimeService),
    active_workload: runtimeServiceWorkloadCounts(runtimeService),
    current_runtime_version: runtimeService?.runtime_version,
    target_runtime_version: resolveSSHRuntimeReleaseTag(),
    message,
  });
}

function savedControlPlaneByIdentity(
  preferences: DesktopPreferences,
  cloudOrigin: string,
  cloudID: string,
): DesktopSavedControlPlane | null {
  const key = desktopControlPlaneKey(cloudOrigin, cloudID);
  return preferences.control_planes.find((controlPlane) => (
    desktopControlPlaneKey(controlPlane.cloud.cloud_origin, controlPlane.cloud.cloud_id) === key
  )) ?? null;
}

function savedControlPlaneByOrigin(
  preferences: DesktopPreferences,
  cloudOrigin: string,
): DesktopSavedControlPlane | null {
  try {
    const normalizedOrigin = normalizeControlPlaneOrigin(cloudOrigin);
    return preferences.control_planes.find((controlPlane) => (
      controlPlane.cloud.cloud_origin === normalizedOrigin
    )) ?? null;
  } catch {
    return null;
  }
}

function controlPlaneRefreshToken(
  preferences: DesktopPreferences,
  cloudOrigin: string,
  cloudID: string,
): string {
  try {
    return String(preferences.control_plane_refresh_tokens[desktopControlPlaneKey(cloudOrigin, cloudID)] ?? '').trim();
  } catch {
    return '';
  }
}

function providerAccessPointForEnvironment(
  controlPlane: DesktopSavedControlPlane,
  environment: DesktopCloudEnvironmentRecord,
): DesktopSavedControlPlane['cloud']['access_points'][number] {
  const accessPoint = controlPlane.cloud.access_points.find((candidate) => (
    candidate.access_point_id === environment.access_point_id
    && candidate.region === environment.region
    && candidate.access_point_origin === environment.access_point_origin
  )) ?? null;
  if (!accessPoint) {
    throw new Error('This provider no longer lists the environment access point. Sync the provider and try again.');
  }
  return accessPoint;
}

function findCloudEnvironmentForAccessPointRoute(
  preferences: DesktopPreferences,
  controlPlane: DesktopSavedControlPlane,
  envPublicID: string,
  accessPointOrigin: string,
): DesktopCloudEnvironmentRecord | null {
  const normalizedAccessPointOrigin = normalizeControlPlaneOrigin(accessPointOrigin);
  const cleanEnvPublicID = compact(envPublicID);
  return preferences.cloud_environments.find((environment) => (
    environment.cloud_origin === controlPlane.cloud.cloud_origin
    && environment.cloud_id === controlPlane.cloud.cloud_id
    && environment.env_public_id === cleanEnvPublicID
    && environment.access_point_origin === normalizedAccessPointOrigin
  )) ?? null;
}

type CloudAccessPointEnvironmentSync = Readonly<{
  environments: readonly DesktopCloudEnvironment[];
  syncedAccessPoints: readonly DesktopCloudAccessPoint[];
  failures: readonly Readonly<{
    accessPoint: DesktopCloudAccessPoint;
    error: unknown;
  }>[];
}>;

async function fetchCloudEnvironmentsFromAccessPoints(
  provider: DesktopSavedControlPlane['cloud'],
  accessToken: string,
): Promise<CloudAccessPointEnvironmentSync> {
  const results = await Promise.all(provider.access_points.map(async (accessPoint) => {
    try {
      return {
        status: 'fulfilled' as const,
        accessPoint,
        environments: await fetchCloudEnvironments(provider, accessPoint, accessToken),
      };
    } catch (error) {
      return {
        status: 'rejected' as const,
        accessPoint,
        error,
      };
    }
  }));
  const environments: DesktopCloudEnvironment[] = [];
  const syncedAccessPoints: DesktopCloudAccessPoint[] = [];
  const failures: CloudAccessPointEnvironmentSync['failures'][number][] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') {
      syncedAccessPoints.push(result.accessPoint);
      environments.push(...result.environments);
      continue;
    }
    failures.push({ accessPoint: result.accessPoint, error: result.error });
  }
  if (syncedAccessPoints.length === 0) {
    const firstFailure = failures[0];
    if (firstFailure?.error instanceof Error) {
      throw firstFailure.error;
    }
    throw new Error('Desktop could not sync any provider access point.');
  }
  for (const failure of failures) {
    const message = failure.error instanceof Error ? failure.error.message : String(failure.error);
    console.warn(`[redeven:provider-sync] Access point ${failure.accessPoint.access_point_origin} did not sync: ${message}`);
  }
  return {
    environments,
    syncedAccessPoints,
    failures,
  };
}

function cachedControlPlaneAccessState(
  cloudOrigin: string,
  cloudID: string,
): DesktopControlPlaneAccessState | null {
  try {
    const key = desktopControlPlaneKey(cloudOrigin, cloudID);
    const cached = controlPlaneAccessStateByKey.get(key) ?? null;
    if (!cached) {
      return null;
    }
    if (cached.access_expires_at_unix_ms <= Date.now() + CONTROL_PLANE_ACCESS_TOKEN_EXPIRY_SKEW_MS) {
      controlPlaneAccessStateByKey.delete(key);
      return null;
    }
    return cached;
  } catch {
    return null;
  }
}

function rememberControlPlaneAccessState(
  cloudOrigin: string,
  cloudID: string,
  accessToken: string,
  accessExpiresAtUnixMS: number,
  authorizationExpiresAtUnixMS: number,
): void {
  const cleanAccessToken = String(accessToken ?? '').trim();
  if (cleanAccessToken === '' || !Number.isFinite(accessExpiresAtUnixMS) || accessExpiresAtUnixMS <= 0) {
    return;
  }
  controlPlaneAccessStateByKey.set(
    desktopControlPlaneKey(cloudOrigin, cloudID),
    {
      access_token: cleanAccessToken,
      access_expires_at_unix_ms: Math.floor(accessExpiresAtUnixMS),
      authorization_expires_at_unix_ms: Number.isFinite(authorizationExpiresAtUnixMS) && authorizationExpiresAtUnixMS > 0
        ? Math.floor(authorizationExpiresAtUnixMS)
        : 0,
    },
  );
}

function clearControlPlaneAccessState(cloudOrigin: string, cloudID: string): void {
  try {
    controlPlaneAccessStateByKey.delete(desktopControlPlaneKey(cloudOrigin, cloudID));
  } catch {
    // Ignore malformed identifiers during best-effort cleanup.
  }
}

function controlPlaneSyncRecordFromError(
  error: unknown,
  lastSyncAttemptAtMS: number,
): DesktopControlPlaneSyncRecord {
  if (error instanceof DesktopProviderRequestError) {
    if (error.status === 401 || error.status === 403) {
      return {
        sync_state: 'auth_required',
        last_sync_attempt_at_ms: lastSyncAttemptAtMS,
        last_sync_error_code: error.code,
        last_sync_error_message: error.message,
      };
    }
    if (
      error.code === 'provider_tls_untrusted'
      || error.code === 'provider_dns_failed'
      || error.code === 'provider_connection_failed'
      || error.code === 'provider_timeout'
      || error.code === 'provider_request_failed'
    ) {
      return {
        sync_state: 'provider_unreachable',
        last_sync_attempt_at_ms: lastSyncAttemptAtMS,
        last_sync_error_code: error.code,
        last_sync_error_message: error.message,
      };
    }
    if (error.code === 'provider_invalid_json' || error.code === 'provider_invalid_response') {
      return {
        sync_state: 'provider_invalid',
        last_sync_attempt_at_ms: lastSyncAttemptAtMS,
        last_sync_error_code: error.code,
        last_sync_error_message: error.message,
      };
    }
  }

  return {
    sync_state: 'sync_error',
    last_sync_attempt_at_ms: lastSyncAttemptAtMS,
    last_sync_error_code: 'control_plane_sync_failed',
    last_sync_error_message: error instanceof Error ? error.message : String(error),
  };
}

function defaultControlPlaneSyncRecord(controlPlane: DesktopSavedControlPlane): DesktopControlPlaneSyncRecord {
  if (
    controlPlane.account.authorization_expires_at_unix_ms > 0
    && controlPlane.account.authorization_expires_at_unix_ms <= Date.now()
  ) {
    return {
      sync_state: 'auth_required',
      last_sync_attempt_at_ms: controlPlane.last_synced_at_ms,
      last_sync_error_code: 'authorization_expired',
      last_sync_error_message: 'Reconnect this provider in your browser to restore access.',
    };
  }
  return {
    sync_state: controlPlane.last_synced_at_ms > 0 ? 'ready' : 'idle',
    last_sync_attempt_at_ms: controlPlane.last_synced_at_ms,
    last_sync_error_code: '',
    last_sync_error_message: '',
  };
}

function currentControlPlaneSyncRecord(controlPlane: DesktopSavedControlPlane): DesktopControlPlaneSyncRecord {
  const key = desktopControlPlaneKey(controlPlane.cloud.cloud_origin, controlPlane.cloud.cloud_id);
  return controlPlaneSyncStateByKey.get(key) ?? defaultControlPlaneSyncRecord(controlPlane);
}

function setControlPlaneSyncRecord(
  cloudOrigin: string,
  cloudID: string,
  nextRecord: DesktopControlPlaneSyncRecord,
): void {
  const key = desktopControlPlaneKey(cloudOrigin, cloudID);
  const previous = controlPlaneSyncStateByKey.get(key);
  if (
    previous
    && previous.sync_state === nextRecord.sync_state
    && previous.last_sync_attempt_at_ms === nextRecord.last_sync_attempt_at_ms
    && previous.last_sync_error_code === nextRecord.last_sync_error_code
    && previous.last_sync_error_message === nextRecord.last_sync_error_message
  ) {
    return;
  }
  controlPlaneSyncStateByKey.set(key, nextRecord);
  broadcastDesktopWelcomeSnapshots();
}

function clearControlPlaneSyncRecord(cloudOrigin: string, cloudID: string): void {
  try {
    const key = desktopControlPlaneKey(cloudOrigin, cloudID);
    if (controlPlaneSyncStateByKey.delete(key)) {
      broadcastDesktopWelcomeSnapshots();
    }
  } catch {
    // Ignore malformed identifiers during best-effort cleanup.
  }
}

function clearControlPlaneTransientState(cloudOrigin: string, cloudID: string): void {
  clearControlPlaneAccessState(cloudOrigin, cloudID);
  clearControlPlaneSyncRecord(cloudOrigin, cloudID);
  clearPendingControlPlaneAuthorizations(cloudOrigin);
  try {
    const key = desktopControlPlaneKey(cloudOrigin, cloudID);
    controlPlaneSyncTaskByKey.delete(key);
    providerRuntimeHealthByControlPlaneKey.delete(key);
  } catch {
    // Ignore malformed identifiers during best-effort cleanup.
  }
}

function providerEnvironmentRecordAsSummary(
  environment: DesktopCloudEnvironmentRecord,
): DesktopCloudEnvironment {
  const catalog = environment.remote_catalog_entry;
  return {
    cloud_id: environment.cloud_id,
    cloud_origin: environment.cloud_origin,
    env_public_id: environment.env_public_id,
    region: environment.region,
    access_point_id: environment.access_point_id,
    access_point_origin: environment.access_point_origin,
    label: environment.label,
    environment_url: catalog?.environment_url || undefined,
    description: catalog?.description ?? '',
    namespace_public_id: catalog?.namespace_public_id ?? '',
    namespace_name: catalog?.namespace_name ?? '',
    status: catalog?.status ?? '',
    lifecycle_status: catalog?.lifecycle_status ?? '',
    last_seen_at_unix_ms: catalog?.last_seen_at_unix_ms ?? 0,
    runtime_health: providerEnvironmentRuntimeHealthForControlPlane(
      environment.cloud_origin,
      environment.cloud_id,
      environment.env_public_id,
    ) ?? undefined,
  };
}

function controlPlaneSummary(
  controlPlane: DesktopSavedControlPlane,
  providerEnvironments: readonly DesktopCloudEnvironmentRecord[] = [],
): DesktopControlPlaneSummary {
  const syncRecord = currentControlPlaneSyncRecord(controlPlane);
  const environments = providerEnvironments
    .filter((environment) => (
      environment.cloud_origin === controlPlane.cloud.cloud_origin
      && environment.cloud_id === controlPlane.cloud.cloud_id
    ))
    .map((environment) => providerEnvironmentRecordAsSummary(environment));
  return {
    ...controlPlane,
    environments,
    sync_state: syncRecord.sync_state,
    last_sync_attempt_at_ms: syncRecord.last_sync_attempt_at_ms,
    last_sync_error_code: syncRecord.last_sync_error_code,
    last_sync_error_message: syncRecord.last_sync_error_message,
    catalog_freshness: desktopProviderCatalogFreshness(controlPlane.last_synced_at_ms),
  };
}

function currentControlPlaneSummaries(preferences: DesktopPreferences): readonly DesktopControlPlaneSummary[] {
  return preferences.control_planes.map((controlPlane) => controlPlaneSummary(controlPlane, preferences.cloud_environments));
}

function controlPlaneNeedsAutoSync(
  controlPlane: DesktopSavedControlPlane,
  providerEnvironments: readonly DesktopCloudEnvironmentRecord[] = [],
): boolean {
  const summary = controlPlaneSummary(controlPlane, providerEnvironments);
  if (summary.sync_state === 'syncing' || summary.sync_state === 'auth_required') {
    return false;
  }
  return summary.catalog_freshness !== 'fresh';
}

function updateControlPlaneSyncPoller(): void {
  const shouldPoll = !developmentCredentialRecovery && Boolean(liveUtilityWindow('launcher'));
  if (!shouldPoll) {
    if (controlPlaneSyncPollTimer) {
      clearInterval(controlPlaneSyncPollTimer);
      controlPlaneSyncPollTimer = null;
    }
    return;
  }
  if (controlPlaneSyncPollTimer) {
    return;
  }
  controlPlaneSyncPollTimer = setInterval(() => {
    void syncVisibleControlPlanesIfNeeded();
  }, CONTROL_PLANE_SYNC_POLL_INTERVAL_MS);
}

function updateGatewaySyncPoller(): void {
  const shouldPoll = !developmentCredentialRecovery && Boolean(liveUtilityWindow('launcher'));
  if (!shouldPoll) {
    if (gatewaySyncPollTimer) {
      clearInterval(gatewaySyncPollTimer);
      gatewaySyncPollTimer = null;
    }
    return;
  }
  if (gatewaySyncPollTimer) {
    return;
  }
  gatewaySyncPollTimer = setInterval(() => {
    void syncVisibleGatewaysIfNeeded();
  }, GATEWAY_CATALOG_SYNC_POLL_INTERVAL_MS);
}

async function syncVisibleControlPlanesIfNeeded(options: Readonly<{ force?: boolean }> = {}): Promise<void> {
  if (developmentCredentialRecovery) return;
  const launcher = liveUtilityWindow('launcher');
  if (!launcher || launcher.isDestroyed()) {
    updateControlPlaneSyncPoller();
    return;
  }
  const preferences = await loadDesktopPreferencesCached();
  const tasks = preferences.control_planes.flatMap((controlPlane) => {
    if (!options.force && !controlPlaneNeedsAutoSync(controlPlane, preferences.cloud_environments)) {
      return [];
    }
    return [syncSavedControlPlaneAccountWithState(
      controlPlane.cloud.cloud_origin,
      controlPlane.cloud.cloud_id,
      { force: options.force === true },
    ).catch(() => {
      // Sync state is already updated for the launcher UI; best-effort background polling should not surface a second error here.
    })];
  });
  await Promise.all(tasks);
}

async function refreshCloudEnvironmentRuntimeHealth(
  cloudOrigin: string,
  cloudID: string,
  envPublicIDs: readonly string[],
): Promise<void> {
  const cleanEnvPublicIDs = envPublicIDs.map((value) => compact(value)).filter((value) => value !== '');
  if (cleanEnvPublicIDs.length === 0) {
    return;
  }
  const preferences = await loadDesktopPreferencesCached();
  const controlPlane = savedControlPlaneByIdentity(preferences, cloudOrigin, cloudID);
  if (!controlPlane) {
    throw new Error('This provider is no longer saved in Desktop.');
  }
  const authorized = await ensureControlPlaneAccessToken(preferences, controlPlane);
  const environmentsByAccessPoint = new Map<string, DesktopCloudEnvironmentRecord[]>();
  for (const environment of authorized.preferences.cloud_environments) {
    if (
      environment.cloud_origin !== authorized.controlPlane.cloud.cloud_origin
      || environment.cloud_id !== authorized.controlPlane.cloud.cloud_id
      || !cleanEnvPublicIDs.includes(environment.env_public_id)
    ) {
      continue;
    }
    const key = `${environment.access_point_id}\n${environment.access_point_origin}`;
    environmentsByAccessPoint.set(key, [
      ...(environmentsByAccessPoint.get(key) ?? []),
      environment,
    ]);
  }
  const runtimeHealthByAccessPoint = await Promise.all([...environmentsByAccessPoint.values()].map(async (environments) => {
    const firstEnvironment = environments[0];
    if (!firstEnvironment) {
      return [];
    }
    const accessPoint = providerAccessPointForEnvironment(authorized.controlPlane, firstEnvironment);
    return queryCloudEnvironmentRuntimeHealth(
      authorized.controlPlane.cloud,
      accessPoint,
      authorized.accessToken,
        {
          env_public_ids: environments.map((environment) => environment.env_public_id),
        },
    );
  }));
  upsertProviderRuntimeHealth(cloudOrigin, cloudID, runtimeHealthByAccessPoint.flat());
}

async function syncLinkedProviderRuntimeHealthFromService(
  runtimeService: RuntimeServiceSnapshot | null | undefined,
): Promise<void> {
  const binding = runtimeServiceCloudLinkBinding(runtimeService);
  if (binding.state !== 'linked') {
    return;
  }
  const cloudOrigin = compact(binding.cloud_origin);
  const cloudID = compact(binding.cloud_id);
  const envPublicID = compact(binding.env_public_id);
  if (cloudOrigin === '' || cloudID === '' || envPublicID === '') {
    return;
  }
  try {
    await refreshCloudEnvironmentRuntimeHealth(cloudOrigin, cloudID, [envPublicID]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[redeven:cloud-link] Provider runtime health sync failed for ${envPublicID}: ${message}`);
  }
}

async function refreshAllCloudEnvironmentRuntimeHealth(): Promise<void> {
  const preferences = await loadDesktopPreferencesCached();
  await Promise.all(preferences.control_planes.map(async (controlPlane) => {
    const environments = preferences.cloud_environments.filter((environment) => (
      environment.cloud_origin === controlPlane.cloud.cloud_origin
      && environment.cloud_id === controlPlane.cloud.cloud_id
    ));
    await refreshCloudEnvironmentRuntimeHealth(
      controlPlane.cloud.cloud_origin,
      controlPlane.cloud.cloud_id,
      environments.map((environment) => environment.env_public_id),
    );
  }));
}

const cloudLinkIntentVersions = new Map<string, number>();
const explicitCloudLinkTargets = new Set<string>();

function attachedProviderRuntimeTargets(preferences: DesktopPreferences): RuntimeManagementTargetRecord[] {
  const local = currentLocalEnvironmentRuntimeRecord(preferences.local_environment);
  return [
    ...(local ? [{ kind: 'local_environment' as const, id: desktopRuntimeConnectionTargetID('local_environment', preferences.local_environment.id),
      label: preferences.local_environment.label, record: local }] : []),
    ...runtimePlacementBridgeRegistry.values().map(record => ({
      kind: desktopRuntimeTargetKindFromID(record.target_id), id: record.target_id, label: record.label, record,
    })),
  ];
}

function runtimeManagementTargetIsCurrent(target: RuntimeManagementTargetRecord): boolean {
  return 'session' in target.record
    ? runtimePlacementBridgeRegistry.get(target.record.session.placement_target_id)?.session === target.record.session
    : localEnvironmentRuntimeRecord?.startup.runtime_control === target.record.startup.runtime_control;
}

const welcomeRuntimePoller = new DesktopWelcomeRuntimePoller(
  options => refreshWelcomeRuntimeHealth(options).catch(() => {
    // The health store publishes target-specific failures to the launcher.
  }),
  () => refreshAllCloudEnvironmentRuntimeHealth().then(() => {
    broadcastDesktopWelcomeSnapshots();
  }),
);

async function pollWelcomeRuntimeState(): Promise<void> {
  if (developmentCredentialRecovery) return;
  const launcher = liveUtilityWindow('launcher');
  if (!launcher || launcher.isDestroyed()) {
    updateWelcomeRuntimePoller();
    return;
  }
  await welcomeRuntimePoller.poll();
}

function updateWelcomeRuntimePoller(): void {
  const shouldPoll = !developmentCredentialRecovery && Boolean(liveUtilityWindow('launcher'));
  if (!shouldPoll) {
    if (welcomeRuntimePollTimer) {
      clearInterval(welcomeRuntimePollTimer);
      welcomeRuntimePollTimer = null;
    }
    return;
  }
  if (welcomeRuntimePollTimer) {
    return;
  }
  welcomeRuntimePollTimer = setInterval(() => {
    void pollWelcomeRuntimeState();
  }, WELCOME_RUNTIME_POLL_INTERVAL_MS);
}

function controlPlaneAuthorizationNeedsReconnect(error: unknown): boolean {
  if (error instanceof RuntimeControlError && error.code === 'CLOUD_LINK_AUTHORIZATION_REQUIRED') {
    return true;
  }
  if (error instanceof DesktopProviderRequestError && error.status === 401) {
    return true;
  }
  return error instanceof Error
    && (
      error.message === DESKTOP_PROVIDER_RECONNECT_MESSAGE
      || error.message === 'Desktop authorization is missing. Reconnect this provider in your browser.'
    );
}

async function startControlPlaneAuthorization(args: Readonly<{
  cloudOrigin: string;
  expectedProviderID?: string;
  requestedEnvPublicID?: string;
  requestedAccessPointOrigin?: string;
  label?: string;
  displayLabel?: string;
}>): Promise<PendingControlPlaneAuthorization> {
  const policy = desktopRedevenCloudOriginPolicy();
  const cloudOrigin = requireRedevenCloudOrigin(args.cloudOrigin, policy);
  const provider = await fetchProviderDiscovery(cloudOrigin);
  requireRedevenCloudOrigin(provider.cloud_origin, policy);
  const expectedProviderID = compact(args.expectedProviderID);
  if (expectedProviderID !== '' && provider.cloud_id !== expectedProviderID) {
    throw new Error(`Provider ID mismatch: expected ${expectedProviderID}, got ${provider.cloud_id}.`);
  }
  const pendingAuthorization = createPendingControlPlaneAuthorization({
    cloudOrigin: provider.cloud_origin,
    cloudID: provider.cloud_id,
    requestedEnvPublicID: args.requestedEnvPublicID,
    requestedAccessPointOrigin: args.requestedAccessPointOrigin,
    label: args.label,
    displayLabel: args.displayLabel,
  });
  rememberPendingControlPlaneAuthorization(pendingAuthorization);
  await openExternalURL(buildControlPlaneAuthorizationBrowserURL(provider.cloud_origin, pendingAuthorization));
  return pendingAuthorization;
}

async function saveAuthorizedControlPlane(
  preferences: DesktopPreferences,
  cloudOrigin: string,
  expectedProviderID: string | undefined,
  authorizationCode: string,
  codeVerifier: string,
  displayLabel?: string,
): Promise<Readonly<{
  preferences: DesktopPreferences;
  controlPlane: DesktopSavedControlPlane;
}>> {
  const policy = desktopRedevenCloudOriginPolicy();
  const normalizedCloudOrigin = requireRedevenCloudOrigin(cloudOrigin, policy);
  const provider = await fetchProviderDiscovery(normalizedCloudOrigin);
  requireRedevenCloudOrigin(provider.cloud_origin, policy);
  const cleanExpectedProviderID = String(expectedProviderID ?? '').trim();
  if (cleanExpectedProviderID !== '' && provider.cloud_id !== cleanExpectedProviderID) {
    throw new Error(`Provider ID mismatch: expected ${cleanExpectedProviderID}, got ${provider.cloud_id}.`);
  }
  const exchange = await exchangeProviderDesktopConnectAuthorization(provider, {
    authorization_code: authorizationCode,
    code_verifier: codeVerifier,
  });
  const authorizedProvider = {
    ...provider,
    access_points: exchange.access_points,
  };
  launcherOperations.bumpSubjectGeneration('control_plane', desktopControlPlaneKey(authorizedProvider.cloud_origin, authorizedProvider.cloud_id));
  rememberControlPlaneAccessState(
    authorizedProvider.cloud_origin,
    authorizedProvider.cloud_id,
    exchange.access_token,
    exchange.access_expires_at_unix_ms,
    exchange.authorization_expires_at_unix_ms,
  );
  const environmentSync = await fetchCloudEnvironmentsFromAccessPoints(authorizedProvider, exchange.access_token);
  const nextPreferences = await mutateDesktopPreferences((current) => upsertSavedControlPlane(current, {
    cloud: authorizedProvider,
    account: exchange.account,
    environments: environmentSync.environments,
    synced_access_points: environmentSync.syncedAccessPoints,
    display_label: compact(displayLabel) || undefined,
    last_synced_at_ms: Date.now(),
    refresh_token: exchange.refresh_token,
  }));
  const controlPlane = savedControlPlaneByIdentity(nextPreferences, authorizedProvider.cloud_origin, authorizedProvider.cloud_id);
  if (!controlPlane) {
    throw new Error('Desktop failed to save the provider account.');
  }
  upsertProviderRuntimeHealth(
    authorizedProvider.cloud_origin,
    authorizedProvider.cloud_id,
    environmentSync.environments.flatMap((environment) => environment.runtime_health ? [environment.runtime_health] : []),
  );
  setControlPlaneSyncRecord(authorizedProvider.cloud_origin, authorizedProvider.cloud_id, {
    sync_state: 'ready',
    last_sync_attempt_at_ms: controlPlane.last_synced_at_ms,
    last_sync_error_code: '',
    last_sync_error_message: '',
  });
  return {
    preferences: nextPreferences,
    controlPlane,
  };
}

async function syncSavedControlPlaneAccount(
  preferences: DesktopPreferences,
  cloudOrigin: string,
  cloudID: string,
): Promise<Readonly<{
  preferences: DesktopPreferences;
  controlPlane: DesktopSavedControlPlane;
}>> {
  const subjectID = desktopControlPlaneKey(cloudOrigin, cloudID);
  const subjectGeneration = launcherOperations.currentSubjectGeneration('control_plane', subjectID);
  const assertCurrentSubject = () => {
    if (launcherOperations.currentSubjectGeneration('control_plane', subjectID) !== subjectGeneration) {
      throw new Error('This provider was removed while Desktop was syncing it.');
    }
  };
  const refreshToken = controlPlaneRefreshToken(preferences, cloudOrigin, cloudID);
  if (refreshToken === '') {
    throw new Error('Desktop authorization is missing. Reconnect this provider in your browser.');
  }

  const provider = await fetchProviderDiscovery(cloudOrigin);
  assertCurrentSubject();
  if (provider.cloud_id !== cloudID) {
    throw new Error(`Provider ID mismatch: expected ${cloudID}, got ${provider.cloud_id}.`);
  }

  const refreshed = await refreshProviderDesktopAccessToken(provider, refreshToken);
  assertCurrentSubject();
  rememberControlPlaneAccessState(
    provider.cloud_origin,
    provider.cloud_id,
    refreshed.access_token,
    refreshed.access_expires_at_unix_ms,
    refreshed.authorization_expires_at_unix_ms,
  );

  const [account, environmentSync] = await Promise.all([
    fetchProviderAccount(provider, refreshed.access_token),
    fetchCloudEnvironmentsFromAccessPoints(provider, refreshed.access_token),
  ]);
  assertCurrentSubject();
  const nextPreferences = await mutateDesktopPreferences((current) => upsertSavedControlPlane(current, {
    cloud: provider,
    account,
    environments: environmentSync.environments,
    synced_access_points: environmentSync.syncedAccessPoints,
    last_synced_at_ms: Date.now(),
    refresh_token: refreshToken,
  }));
  const controlPlane = savedControlPlaneByIdentity(nextPreferences, provider.cloud_origin, provider.cloud_id);
  if (!controlPlane) {
    throw new Error('Desktop failed to save the provider account.');
  }
  upsertProviderRuntimeHealth(
    provider.cloud_origin,
    provider.cloud_id,
    environmentSync.environments.flatMap((environment) => environment.runtime_health ? [environment.runtime_health] : []),
  );
  return {
    preferences: nextPreferences,
    controlPlane,
  };
}

async function syncSavedControlPlaneAccountWithState(
  cloudOrigin: string,
  cloudID: string,
  options: Readonly<{ force?: boolean }> = {},
): Promise<Readonly<{
  preferences: DesktopPreferences;
  controlPlane: DesktopSavedControlPlane;
}>> {
  const key = desktopControlPlaneKey(cloudOrigin, cloudID);
  const subjectGeneration = launcherOperations.currentSubjectGeneration('control_plane', key);
  const inFlight = controlPlaneSyncTaskByKey.get(key);
  if (inFlight) {
    return inFlight;
  }

  const task = (async () => {
    const preferences = await loadDesktopPreferencesCached();
    const controlPlane = savedControlPlaneByIdentity(preferences, cloudOrigin, cloudID);
    if (!controlPlane) {
      throw new Error('This provider is no longer saved in Desktop.');
    }

    const summary = controlPlaneSummary(controlPlane, preferences.cloud_environments);
    if (!options.force && summary.catalog_freshness === 'fresh' && summary.sync_state === 'ready') {
      return {
        preferences,
        controlPlane,
      };
    }

    const lastSyncAttemptAtMS = Date.now();
    setControlPlaneSyncRecord(cloudOrigin, cloudID, {
      sync_state: 'syncing',
      last_sync_attempt_at_ms: lastSyncAttemptAtMS,
      last_sync_error_code: '',
      last_sync_error_message: '',
    });

    try {
      const synced = await syncSavedControlPlaneAccount(preferences, cloudOrigin, cloudID);
      setControlPlaneSyncRecord(cloudOrigin, cloudID, {
        sync_state: 'ready',
        last_sync_attempt_at_ms: lastSyncAttemptAtMS,
        last_sync_error_code: '',
        last_sync_error_message: '',
      });
      return synced;
    } catch (error) {
      if (launcherOperations.currentSubjectGeneration('control_plane', key) === subjectGeneration) {
        setControlPlaneSyncRecord(
          cloudOrigin,
          cloudID,
          controlPlaneSyncRecordFromError(error, lastSyncAttemptAtMS),
        );
      }
      throw error;
    } finally {
      controlPlaneSyncTaskByKey.delete(key);
    }
  })();

  controlPlaneSyncTaskByKey.set(key, task);
  return task;
}

async function ensureControlPlaneAccessToken(
  preferences: DesktopPreferences,
  controlPlane: DesktopSavedControlPlane,
): Promise<Readonly<{
  accessToken: string;
  preferences: DesktopPreferences;
  controlPlane: DesktopSavedControlPlane;
}>> {
  const cached = cachedControlPlaneAccessState(
    controlPlane.cloud.cloud_origin,
    controlPlane.cloud.cloud_id,
  );
  if (cached) {
    return {
      accessToken: cached.access_token,
      preferences,
      controlPlane,
    };
  }

  const refreshToken = controlPlaneRefreshToken(
    preferences,
    controlPlane.cloud.cloud_origin,
    controlPlane.cloud.cloud_id,
  );
  if (refreshToken === '') {
    throw new Error('Desktop authorization is missing. Reconnect this provider in your browser.');
  }

  const accountKey = desktopControlPlaneKey(controlPlane.cloud.cloud_origin, controlPlane.cloud.cloud_id);
  const accountGeneration = launcherOperations.currentSubjectGeneration('control_plane', accountKey);
  const authorizationIsCurrent = (current: DesktopPreferences) =>
    launcherOperations.currentSubjectGeneration('control_plane', accountKey) === accountGeneration
    && controlPlaneRefreshToken(current, controlPlane.cloud.cloud_origin, controlPlane.cloud.cloud_id) === refreshToken;
  const refreshed = await refreshProviderDesktopAccessToken(controlPlane.cloud, refreshToken);
  if (!authorizationIsCurrent(await loadDesktopPreferencesCached())) {
    throw new RuntimeControlError('CLOUD_LINK_AUTHORIZATION_REQUIRED', 'Redeven Cloud authorization changed. Sign in again.');
  }
  rememberControlPlaneAccessState(
    controlPlane.cloud.cloud_origin,
    controlPlane.cloud.cloud_id,
    refreshed.access_token,
    refreshed.access_expires_at_unix_ms,
    refreshed.authorization_expires_at_unix_ms,
  );

  if (controlPlane.account.authorization_expires_at_unix_ms === refreshed.authorization_expires_at_unix_ms) {
    return {
      accessToken: refreshed.access_token,
      preferences,
      controlPlane,
    };
  }

  const nextPreferences = await mutateDesktopPreferences((current) => !authorizationIsCurrent(current) ? current : upsertSavedControlPlane(current, {
    cloud: controlPlane.cloud,
    account: {
      ...controlPlane.account,
      authorization_expires_at_unix_ms: refreshed.authorization_expires_at_unix_ms,
    },
    last_synced_at_ms: controlPlane.last_synced_at_ms,
    refresh_token: refreshToken,
  }));
  return {
    accessToken: refreshed.access_token,
    preferences: nextPreferences,
    controlPlane: savedControlPlaneByIdentity(
      nextPreferences,
      controlPlane.cloud.cloud_origin,
      controlPlane.cloud.cloud_id,
    ) ?? controlPlane,
  };
}

function controlPlaneRouteSnapshot(
  preferences: DesktopPreferences,
  cloudOrigin: string,
  cloudID: string,
  envPublicID: string,
): Readonly<{
  controlPlane: DesktopSavedControlPlane | null;
  summary: DesktopControlPlaneSummary | null;
  environment: DesktopCloudEnvironment | null;
  remoteRouteState: DesktopProviderRemoteRouteState;
}> {
  const controlPlane = savedControlPlaneByIdentity(preferences, cloudOrigin, cloudID);
  if (!controlPlane) {
    return {
      controlPlane: null,
      summary: null,
      environment: null,
      remoteRouteState: 'auth_required',
    };
  }
  const summary = controlPlaneSummary(controlPlane, preferences.cloud_environments);
  const environment = summary.environments.find((entry) => entry.env_public_id === envPublicID) ?? null;
  return {
    controlPlane,
    summary,
    environment,
    remoteRouteState: desktopProviderRemoteRouteState({
      syncState: summary.sync_state,
      environmentPresent: environment !== null,
      providerRuntimeStatus: environment?.runtime_health?.runtime_status,
      providerStatus: environment?.status,
      providerLifecycleStatus: environment?.lifecycle_status,
      lastSyncedAtMS: controlPlane.last_synced_at_ms,
    }),
  };
}

function launcherActionFailureForRemoteRouteState(
  remoteRouteState: DesktopProviderRemoteRouteState,
  options: Readonly<{
    environmentID?: string;
    cloudOrigin: string;
    cloudID: string;
    envPublicID: string;
  }>,
): DesktopLauncherActionFailure | null {
  switch (remoteRouteState) {
    case 'offline':
      return launcherActionFailure(
        'environment_offline',
        'environment',
        'This environment is currently offline in the provider.',
        {
          environmentID: options.environmentID,
          cloudOrigin: options.cloudOrigin,
          cloudID: options.cloudID,
          envPublicID: options.envPublicID,
        },
      );
    case 'stale':
    case 'unknown':
      return launcherActionFailure(
        remoteRouteState === 'stale' ? 'environment_status_stale' : 'provider_sync_required',
        'control_plane',
        remoteRouteState === 'stale'
          ? 'Remote status is stale. Refresh the provider before opening this environment.'
          : 'Desktop needs a fresh provider sync before opening this environment.',
        {
          environmentID: options.environmentID,
          cloudOrigin: options.cloudOrigin,
          cloudID: options.cloudID,
          envPublicID: options.envPublicID,
        },
      );
    case 'removed':
      return launcherActionFailure(
        'provider_environment_removed',
        'environment',
        'This environment is no longer published by the provider. Refresh the provider and try again.',
        {
          environmentID: options.environmentID,
          cloudOrigin: options.cloudOrigin,
          cloudID: options.cloudID,
          envPublicID: options.envPublicID,
          shouldRefreshSnapshot: true,
        },
      );
    case 'auth_required':
      return launcherActionFailure(
        'control_plane_auth_required',
        'control_plane',
        DESKTOP_PROVIDER_RECONNECT_MESSAGE,
        {
          environmentID: options.environmentID,
          cloudOrigin: options.cloudOrigin,
          cloudID: options.cloudID,
          envPublicID: options.envPublicID,
        },
      );
    case 'provider_unreachable':
      return launcherActionFailure(
        'provider_sync_required',
        'control_plane',
        'Desktop could not confirm the latest provider status. Retry sync, then open this environment again.',
        {
          environmentID: options.environmentID,
          cloudOrigin: options.cloudOrigin,
          cloudID: options.cloudID,
          envPublicID: options.envPublicID,
        },
      );
    case 'provider_invalid':
      return launcherActionFailure(
        'provider_invalid_response',
        'control_plane',
        'The provider returned an invalid response while Desktop refreshed status.',
        {
          environmentID: options.environmentID,
          cloudOrigin: options.cloudOrigin,
          cloudID: options.cloudID,
          envPublicID: options.envPublicID,
        },
      );
    default:
      return null;
  }
}

function launcherActionFailureForOpeningSession(
  sessionRecord: DesktopSessionRecord,
  options: Readonly<{
    environmentID?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
  }> = {},
): DesktopLauncherActionFailure {
  return launcherActionFailure(
    'environment_opening',
    'environment',
    `Desktop is still opening ${sessionRecord.target.label}. Wait a moment, then try again.`,
    {
      environmentID: options.environmentID ?? sessionRecord.target.environment_id,
      cloudOrigin: options.cloudOrigin,
      cloudID: options.cloudID,
      envPublicID: options.envPublicID,
    },
  );
}

function launcherActionFailureForRuntimeNotOpenable(
  startup: StartupReport,
  options: Readonly<{
    environmentID?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
    targetLabel?: string;
  }> = {},
): DesktopLauncherActionFailure {
  const summary = runtimeServiceOpenReadinessLabel(startup.runtime_service);
  const needsUpdate = runtimeServiceNeedsRuntimeUpdate(startup.runtime_service);
  const needsDesktopUpdate = runtimeServiceNeedsDesktopUpdate(startup.runtime_service);
  const failureCode = needsDesktopUpdate
    ? 'desktop_update_required' as const
    : needsUpdate
      ? 'runtime_update_required' as const
      : 'environment_open_failed' as const;
  const failure = desktopOperationFailurePresentation({
    code: failureCode,
    title: 'Open Failed',
    summary,
    targetLabel: options.targetLabel,
    ...(needsDesktopUpdate
      ? {
          summaryKey: 'runtimeMessage.updateDesktopBeforeOpeningEnvironment' as const,
          recoveryHintKey: 'runtimeMessage.updateDesktopBeforeOpeningEnvironment' as const,
        }
      : needsUpdate
        ? {
            summaryKey: 'runtimeMessage.updateRuntimeBeforeOpeningEnvironment' as const,
            recoveryHintKey: 'runtimeMessage.updateRuntimeFirst' as const,
          }
        : {}),
    detail: needsDesktopUpdate
      ? [
          `Installed runtime: ${startup.runtime_service?.runtime_version ?? 'unknown'}`,
          `Required Desktop: ${startup.runtime_service?.minimum_desktop_version ?? 'current Desktop'}`,
        ].join('\n')
      : needsUpdate
      ? [
          `Installed runtime: ${startup.runtime_service?.runtime_version ?? 'unknown'}`,
          `Required runtime: ${startup.runtime_service?.minimum_runtime_version ?? 'current Desktop runtime'}`,
        ].join('\n')
      : undefined,
    recoveryHint: needsDesktopUpdate
      ? 'Update Redeven Desktop, then try opening this environment again.'
      : needsUpdate
      ? 'Update runtime, then try opening this environment again.'
      : 'Start or restart the runtime, then try again.',
  });
  return launcherActionFailure(
    'runtime_not_ready',
    'environment',
    failure.summary,
    {
      ...options,
      shouldRefreshSnapshot: true,
      failure,
    },
  );
}

function launcherActionFailureForRuntimeHealthPreflight(
  health: DesktopRuntimeHealth | undefined,
  options: Readonly<{
    environmentID: string;
    targetLabel: string;
    maintenance?: DesktopRuntimeMaintenanceRequirement | null;
  }>,
): DesktopLauncherActionFailure {
  const maintenance = options.maintenance ?? health?.runtime_maintenance;
  const requiresUpdate = maintenance?.recovery_action === 'update_runtime'
    || maintenance?.kind === 'runtime_update_required';
  const requiresRestart = maintenance?.recovery_action === 'restart_runtime';
  const requiresStart = maintenance?.recovery_action === 'start_runtime'
    || health?.offline_reason_code === 'not_started'
    || health?.offline_reason_code === 'container_not_running';
  const message = compact(maintenance?.message) || compact(health?.offline_reason)
    || 'Desktop could not verify this runtime before opening it.';
  const failure = requiresUpdate
    ? desktopOperationFailurePresentation({
        code: 'runtime_update_required',
        title: 'Runtime Update Required',
        summary: message,
        summaryKey: 'runtimeMessage.updateRuntimeBeforeOpeningEnvironment',
        recoveryHint: 'Update the Runtime, verify it is ready, then open again.',
        recoveryHintKey: 'runtimeMessage.updateRuntimeFirst',
        targetLabel: options.targetLabel,
        ...(maintenance?.message ? { detail: maintenance.message } : {}),
      })
    : requiresRestart
      ? desktopOperationFailurePresentation({
          code: 'environment_open_failed',
          title: 'Runtime Restart Required',
          summary: message,
          recoveryHint: 'Restart the Runtime, verify it is ready, then open again.',
          targetLabel: options.targetLabel,
        })
      : requiresStart
        ? desktopOperationFailurePresentation({
            code: 'environment_open_failed',
            title: 'Runtime Start Required',
            summary: message,
            recoveryHint: 'Start the Runtime, verify it is ready, then open again.',
            targetLabel: options.targetLabel,
          })
        : desktopOperationFailurePresentation({
            code: 'environment_open_failed',
            title: 'Open Failed',
            summary: message,
            targetLabel: options.targetLabel,
            ...(maintenance?.message ? { detail: maintenance.message } : {}),
          });
  const code: DesktopLauncherActionFailureCode = requiresUpdate || requiresRestart || maintenance
    || health?.offline_reason_code === 'unverified'
    || health?.offline_reason_code === 'probe_failed'
    ? 'runtime_not_ready'
    : requiresStart
      ? 'runtime_not_started'
      : 'runtime_not_ready';
  return launcherActionFailure(
    code,
    'environment',
    message,
    {
      environmentID: options.environmentID,
      shouldRefreshSnapshot: true,
      ...(failure ? { failure } : {}),
    },
  );
}

function launcherActionFailureForRuntimeOpenPreflightMessage(
  code: DesktopLauncherActionFailureCode,
  message: string,
  options: Readonly<{
    environmentID: string;
    targetLabel: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
  }>,
): DesktopLauncherActionFailure {
  const summary = compact(message) || 'Desktop could not verify this runtime before opening it.';
  const failure = desktopOperationFailurePresentation({
    code: 'environment_open_failed',
    title: 'Open Failed',
    summary,
    targetLabel: options.targetLabel,
  });
  return launcherActionFailure(
    code,
    'environment',
    failure.summary,
    {
      environmentID: options.environmentID,
      cloudOrigin: options.cloudOrigin,
      cloudID: options.cloudID,
      envPublicID: options.envPublicID,
      shouldRefreshSnapshot: true,
      failure,
    },
  );
}

function launcherActionFailureFromSessionOpenError(
  error: unknown,
  options: Readonly<{
    environmentID?: string;
    cloudOrigin?: string;
    cloudID?: string;
    envPublicID?: string;
  }> = {},
): DesktopLauncherActionFailure {
  const failure = desktopFailureFromError(error, {
    code: 'environment_open_failed',
    title: 'Open Failed',
    summary: 'Desktop could not open that environment.',
  });
  return launcherActionFailure(
    'action_invalid',
    'environment',
    failure.summary,
    {
      ...options,
      failure,
    },
  );
}

type LocalHostOpenTarget = Readonly<{
  environmentID: string;
  environmentLabel: string;
  hostAccess: Extract<DesktopRuntimeHostAccess, Readonly<{ kind: 'local_host' }>>;
  placement: Extract<DesktopRuntimePlacement, Readonly<{ kind: 'host_process' }>>;
  targetID: DesktopRuntimeTargetID;
  targetLabel: string;
}>;

function localHostOpenTarget(environment: DesktopLocalEnvironmentState): LocalHostOpenTarget {
  const hostAccess: Extract<DesktopRuntimeHostAccess, Readonly<{ kind: 'local_host' }>> = { kind: 'local_host' };
  const placement = localHostRuntimeLifecyclePlacement(environment);
  return {
    environmentID: environment.id,
    environmentLabel: environment.label,
    hostAccess,
    placement,
    targetID: desktopRuntimeTargetID(hostAccess, placement, environment.id),
    targetLabel: environment.label,
  };
}

function localRuntimeHealthForOpenPreflight(environmentID: string): DesktopRuntimeHealth | undefined {
  return welcomeRuntimeHealthStore.snapshot().localRuntimeHealth[environmentID];
}

function localEnvironmentFailureContext(environment: DesktopLocalEnvironmentState): Readonly<{
  environmentID: string;
  cloudOrigin?: string;
  cloudID?: string;
  envPublicID?: string;
}> {
  return {
    environmentID: environment.id,
    cloudOrigin: localEnvironmentCloudOrigin(environment),
    cloudID: localEnvironmentCloudID(environment),
    envPublicID: localEnvironmentPublicID(environment),
  };
}

function finishLocalHostOpenFailure(
  operationKey: string,
  target: LocalHostOpenTarget,
  signal: AbortSignal | undefined,
  result: DesktopLauncherActionFailure,
  preferences: DesktopPreferences,
  restartRequired = localRuntimeMaintenanceByEnvironmentID.get(target.environmentID)?.recovery_action === 'restart_runtime',
): DesktopLauncherActionFailure {
  if (!restartRequired && result.failure && [...runtimeRestartWindows.values()].some(pending =>
    pending.targetKey === runtimeLifecycleTargetKey(target.hostAccess, target.placement) && pending.detached)) {
    result = { ...result, failure: { ...result.failure,
      recovery_hint: createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t('sessionRestart.reopenHint'),
      recovery_hint_key: 'sessionRestart.reopenHint',
    } };
  }
  launcherOperations.finish(operationKey, signal?.aborted ? 'canceled' : 'failed', {
    phase: signal?.aborted ? 'canceled' : 'failed',
    title: signal?.aborted ? 'Open canceled' : 'Open failed',
    detail: signal?.aborted ? 'Desktop canceled this open request.' : result.message,
    ...(signal?.aborted ? {} : { next_actions: openConnectionFailureNextActions(operationKey, target.environmentID, {
      ...runtimeOpenFailureRecoveryActions({
        failure: result.failure,
        launcherFailure: result,
      }),
      failureCode: result.failure?.code,
      desktopUpdateAvailable: desktopUpdateHandoffAvailable(preferences, target.environmentID),
      retryLabelKey: restartRequired
        ? 'environmentAction.restartRuntimeAndOpen' : 'sessionRestart.reopen',
      retryAction: {
        kind: 'open_local_environment',
        environment_id: target.environmentID,
        ...(restartRequired
          ? { runtime_recovery: 'restart' as const } : {}),
        route: 'local_host',
        runtime_target_id: target.targetID,
        host_access: target.hostAccess,
        placement: target.placement,
      },
    }) }),
    ...(signal?.aborted || !result.failure ? {} : { failure: result.failure }),
  });
  scheduleLauncherOperationRemoval(operationKey);
  return {
    ...result,
    operation_key: operationKey,
  };
}

async function openLocalEnvironmentRecord(
  preferences: DesktopPreferences,
  environment: DesktopLocalEnvironmentState,
  options: Readonly<{
    stealAppFocus?: boolean;
    runtimeRecovery?: 'restart';
  }> = {},
): Promise<DesktopLauncherActionResult> {
  const recoveryBlock = await reinstallRecoveryBlockForEnvironment(environment.id, environment.label);
  if (recoveryBlock) {
    return recoveryBlock;
  }
  const target = buildLocalEnvironmentDesktopTarget(environment, {
    route: 'local_host',
  });
  const operationKey = `${localHostOpenTarget(environment).targetID}:open`;
  const lifecycleTargetKey = localHostRuntimeLifecycleTargetKey(environment);
  try {
    return await runtimeLifecycleCoordinator.runOpen({
      target_key: lifecycleTargetKey,
      fingerprint: runtimeLifecycleFingerprint({
        operation: 'open',
        target: lifecycleTargetKey,
        runtime_recovery: options.runtimeRecovery,
      }),
      operation_key: operationKey,
      execute: () => openLocalEnvironmentRecordWithLifecycleOwner(preferences, environment, target, operationKey, options),
    });
  } catch (error) {
    const activeIntent = runtimeLifecycleCoordinator.active(lifecycleTargetKey)?.intent;
    return (
      launcherActionFailureFromRuntimeLifecycleError(error, {
        scope: 'environment',
        environmentID: environment.id,
      }) ??
      launcherActionFailureFromRuntimeStartError(error, {
        environmentID: environment.id,
        operation: runtimeStartFailureOperationForIntent(activeIntent),
      })
    );
  }
}

async function openLocalEnvironmentRecordWithLifecycleOwner(
  preferences: DesktopPreferences,
  environment: DesktopLocalEnvironmentState,
  target: DesktopSessionTarget,
  operationKey: string,
  options: Readonly<{ stealAppFocus?: boolean; runtimeRecovery?: 'restart' }>,
): Promise<DesktopLauncherActionResult> {
  const existingSession = liveSession(target.session_key);
  if (existingSession && !sessionTransportRecoveryFailed(existingSession) && options.runtimeRecovery !== 'restart') {
    if (existingSession.lifecycle === 'opening') {
      return launcherActionFailureForOpeningSession(existingSession, {
        environmentID: environment.id,
      });
    }
    resetLauncherIssueState();
    focusEnvironmentSession(existingSession.session_key, {
      stealAppFocus: options.stealAppFocus !== false,
    });
    if (findLocalEnvironmentByID(preferences, environment.id)) {
      await mutateDesktopPreferences((current) => rememberLocalEnvironmentUse(current, environment.id, 'local_host'));
    }
    return launcherActionSuccess('focused_environment_window', {
      sessionKey: existingSession.session_key,
    });
  }
  const openTarget = localHostOpenTarget(environment);
  const previousOpenOperation = launcherOperations.get(operationKey);
  if (
    !previousOpenOperation ||
    (previousOpenOperation.status !== 'running' && previousOpenOperation.status !== 'needs_confirmation')
  ) {
    managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(openTarget.targetID);
  }
  const checkingOpenPresentation = {
    status: 'running' as const,
    phase: 'checking_runtime_record',
    title: 'Checking runtime status',
    detail: 'Desktop is checking the runtime status before opening this environment.',
    open_progress: buildOpenConnectionProgress({
      hostAccess: openTarget.hostAccess,
      placement: openTarget.placement,
      phase: 'checking_runtime_record',
      environmentID: openTarget.environmentID,
      environmentLabel: openTarget.environmentLabel,
      targetID: openTarget.targetID,
      targetLabel: openTarget.targetLabel,
    }),
    cancelable: true,
    failure: undefined,
    next_actions: undefined,
  } as const;
  const operation =
    previousOpenOperation?.status === 'running'
      ? launcherOperations.update(operationKey, checkingOpenPresentation)!
      : launcherOperations.create({
          operation_key: operationKey,
          action: 'open_local_environment',
          subject_kind: 'local_environment',
          subject_id: environment.id,
          environment_id: environment.id,
          environment_label: environment.label,
          active_progress_surface: 'open',
          ...checkingOpenPresentation,
        });
  retireSupersededEnvironmentOperations([environment.id], operation.operation_key);
  const signal = launcherOperations.operationSignal(operation.operation_key) ?? undefined;
  const failureContext = localEnvironmentFailureContext(environment);
  let runtimeRecord: LocalEnvironmentRuntimeRecord | null = null;
  let coordinatedRuntimeRecord: LocalEnvironmentRuntimeRecord | null = null;
  let sessionRecord: DesktopSessionRecord | null = null;
  let restarted = false;
  let restoringWorkspace = false;

  try {
    // A restored Runtime retains its saved workspace when only window restoration fails.
    if (options.runtimeRecovery !== 'restart') {
      for (const pending of runtimeRestartWindows.values()) {
        if (pending.targetKey === localHostRuntimeLifecycleTargetKey(environment) && pending.detached) {
          restoringWorkspace = true;
          await restoreRuntimeRestartWindow(pending, signal ?? new AbortController().signal);
        }
      }
    }
    for (;;) {
      updateOpenConnectionOperation(operationKey, {
        hostAccess: openTarget.hostAccess,
        placement: openTarget.placement,
        phase: 'checking_runtime_record',
        environmentID: openTarget.environmentID,
        environmentLabel: openTarget.environmentLabel,
        targetID: openTarget.targetID,
        targetLabel: openTarget.targetLabel,
        title: 'Checking runtime status',
        detail: 'Desktop is checking the runtime status before opening this environment.',
      });
      if (coordinatedRuntimeRecord) {
        runtimeRecord = coordinatedRuntimeRecord;
        coordinatedRuntimeRecord = null;
      } else {
        await refreshWelcomeRuntimeHealthForEnvironment(environment.id);
        runtimeRecord = localRuntimeMaintenanceByEnvironmentID.get(environment.id)?.recovery_action === 'restart_runtime'
          ? null : await attachLocalEnvironmentRuntime(environment);
      }
      let preflightFailure = !runtimeRecord
        ? launcherActionFailureForRuntimeHealthPreflight(localRuntimeHealthForOpenPreflight(environment.id), {
            environmentID: environment.id,
            targetLabel: environment.label,
            maintenance: localRuntimeMaintenanceByEnvironmentID.get(environment.id),
          })
        : null;
      let requiredOperation: ManagedRuntimeLifecycleOperation | undefined =
        localRuntimeMaintenanceByEnvironmentID.get(environment.id)?.recovery_action === 'restart_runtime' ? 'restart' : undefined;
      if (runtimeRecord) {
        const runtimePlan = buildDesktopLocalRuntimeOpenPlan({ kind: 'local_environment' }, runtimeRecord.startup);
        if (runtimePlan.requires_restart || !runtimePlan.can_open) {
          preflightFailure = launcherActionFailureForRuntimeOpenPreflightMessage(
            'runtime_not_ready',
            runtimePlan.message,
            {
              ...failureContext,
              targetLabel: environment.label,
            },
          );
          requiredOperation = runtimeServiceNeedsRuntimeUpdate(runtimeRecord.startup.runtime_service)
            ? 'update_runtime'
            : 'restart';
        } else if (!runtimeServiceIsOpenable(runtimeRecord.startup.runtime_service)) {
          preflightFailure = launcherActionFailureForRuntimeNotOpenable(runtimeRecord.startup, {
            ...failureContext,
            targetLabel: environment.label,
          });
          requiredOperation = runtimeServiceNeedsRuntimeUpdate(runtimeRecord.startup.runtime_service)
            ? 'update_runtime'
            : 'restart';
        }
      }
      if (!preflightFailure && runtimeRecord) {
        runtimeRecord = await verifyLocalEnvironmentRuntimeRecord(environment, runtimeRecord);
        if (!runtimeRecord) {
          preflightFailure = launcherActionFailureForRuntimeOpenPreflightMessage(
            'runtime_not_ready',
            createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t(
              'runtimeMessage.runtimeRestartRequiredDetail',
              {
                subject: environment.label,
              },
            ),
            {
              ...failureContext,
              targetLabel: environment.label,
            },
          );
          requiredOperation = 'restart';
        }
      }
      if (!restarted && requiredOperation !== 'update_runtime'
        && (options.runtimeRecovery === 'restart' || !restoringWorkspace && existingSession && sessionTransportRecoveryFailed(existingSession))) {
        requiredOperation = 'restart';
        preflightFailure ??= launcherActionFailureForRuntimeOpenPreflightMessage(
          'runtime_not_ready',
          createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t('runtimeMessage.runtimeRestartRequiredDetail', { subject: environment.label }),
          { ...failureContext, targetLabel: environment.label },
        );
      }
      if (!preflightFailure) {
        break;
      }
      // Opening an existing Runtime never grants implicit permission to interrupt it.
      if (requiredOperation === 'restart' && (options.runtimeRecovery !== 'restart' || restarted)) {
        return finishLocalHostOpenFailure(operationKey, openTarget, signal, preflightFailure, preferences, true);
      }

      const recoveryAttempts = managedEnvironmentOpenRecoveryAttemptsByTargetID.get(openTarget.targetID) ?? 0;
      if (recoveryAttempts >= 2) {
        managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(openTarget.targetID);
        return finishLocalHostOpenFailure(operationKey, openTarget, signal, preflightFailure, preferences);
      }
      managedEnvironmentOpenRecoveryAttemptsByTargetID.set(openTarget.targetID, recoveryAttempts + 1);
      updateOpenConnectionOperation(operationKey, {
        hostAccess: openTarget.hostAccess,
        placement: openTarget.placement,
        phase: 'ensuring_runtime_ready',
        environmentID: openTarget.environmentID,
        environmentLabel: openTarget.environmentLabel,
        targetID: openTarget.targetID,
        targetLabel: openTarget.targetLabel,
        title:
          requiredOperation === 'update_runtime'
            ? 'Updating Runtime'
            : requiredOperation === 'restart'
              ? 'Restarting Runtime'
              : 'Preparing Runtime',
        detail: 'Desktop is completing the Runtime recovery required before opening this environment.',
      });
      const retryOpenRequest: Extract<DesktopLauncherActionRequest, { kind: 'open_local_environment' }> = {
        kind: 'open_local_environment',
        environment_id: environment.id,
        ...(options.runtimeRecovery ? { runtime_recovery: options.runtimeRecovery } : {}),
        route: 'local_host',
        runtime_target_id: openTarget.targetID,
        host_access: openTarget.hostAccess,
        placement: openTarget.placement,
      };
      const lifecycleResult = await runEnvironmentRuntimeLifecycleFromLauncher(
        {
          kind:
            requiredOperation === 'update_runtime'
              ? 'update_environment_runtime'
              : requiredOperation === 'restart'
                ? 'restart_environment_runtime'
                : 'start_environment_runtime',
          environment_id: environment.id,
          label: environment.label,
          runtime_target_id: openTarget.targetID,
          host_access: openTarget.hostAccess,
          placement: openTarget.placement,
        },
        {
          openRecovery: {
            operationKey,
            ...(requiredOperation ? { requiredOperation } : {}),
            confirmationContinuation: () => openLocalEnvironmentFromLauncher(retryOpenRequest),
          },
        },
      );
      if (!lifecycleResult.ok) {
        if (lifecycleResult.code === 'confirmation_required') {
          return lifecycleResult;
        }
        managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(openTarget.targetID);
        return finishLocalHostOpenFailure(operationKey, openTarget, signal, lifecycleResult, preferences,
          requiredOperation === 'restart' && ![...runtimeRestartWindows.values()].some(pending =>
            pending.targetKey === localHostRuntimeLifecycleTargetKey(environment) && pending.detached
              && currentLocalEnvironmentRuntimeRecord(environment)));
      }
      if (requiredOperation === 'restart') restarted = true;
      coordinatedRuntimeRecord = currentLocalEnvironmentRuntimeRecord(environment);
    }
    if (!runtimeRecord) {
      throw new Error('Runtime readiness completed without an attachable local Runtime record.');
    }

    updateOpenConnectionOperation(operationKey, {
      hostAccess: openTarget.hostAccess,
      placement: openTarget.placement,
      phase: 'checking_env_app_readiness',
      environmentID: openTarget.environmentID,
      environmentLabel: openTarget.environmentLabel,
      targetID: openTarget.targetID,
      targetLabel: openTarget.targetLabel,
      title: 'Checking app readiness',
      detail: 'Desktop is checking whether the local Env App is ready to open.',
    });
    updateOpenConnectionOperation(operationKey, {
      hostAccess: openTarget.hostAccess,
      placement: openTarget.placement,
      phase: 'opening_window',
      environmentID: openTarget.environmentID,
      environmentLabel: openTarget.environmentLabel,
      targetID: openTarget.targetID,
      targetLabel: openTarget.targetLabel,
      title: 'Opening environment',
      detail: 'Desktop is opening the local Env App window.',
    });
    sessionRecord = liveSession(target.session_key) ?? await createSessionRecord(target, runtimeRecord.startup, {
      runtimeTargetKey: localHostRuntimeLifecycleTargetKey(environment),
      runtimeHandle: runtimeRecord.runtime_handle,
      attached: runtimeRecord.runtime_handle.launch_mode === 'attached',
      stealAppFocus: options.stealAppFocus !== false,
    });
    await waitForSessionInitialLoad(sessionRecord);
    focusEnvironmentSession(sessionRecord.session_key, { stealAppFocus: options.stealAppFocus !== false });
  } catch (error) {
    const result = launcherActionFailureFromSessionOpenError(error, failureContext);
    return finishLocalHostOpenFailure(operationKey, openTarget, signal, result, preferences,
      !restoringWorkspace && !restarted && localRuntimeMaintenanceByEnvironmentID.get(environment.id)?.recovery_action === 'restart_runtime');
  }
  resetLauncherIssueState();
  managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(openTarget.targetID);
  await mutateDesktopPreferences((current) => rememberLocalEnvironmentUse(current, environment.id, 'local_host'));
  launcherOperations.finish(operationKey, 'succeeded', {
    phase: 'open_ready',
    title: 'Environment open',
    detail: 'Desktop opened this environment.',
    open_progress: buildOpenConnectionProgress({
      hostAccess: openTarget.hostAccess,
      placement: openTarget.placement,
      phase: 'open_ready',
      environmentID: openTarget.environmentID,
      environmentLabel: openTarget.environmentLabel,
      targetID: openTarget.targetID,
      targetLabel: openTarget.targetLabel,
    }),
  });
  scheduleLauncherOperationRemoval(operationKey);
  return launcherActionSuccess('opened_environment_window', {
    sessionKey: target.session_key,
  });
}

function remoteManagedSessionStartup(remoteSessionURL: string): StartupReport {
  return {
    local_ui_url: remoteSessionURL,
    local_ui_urls: [remoteSessionURL],
    effective_run_mode: 'remote_desktop',
    remote_enabled: true,
    runtime_service: {
      protocol_version: 'redeven-runtime-v2',
      compatibility_epoch: RUNTIME_SERVICE_COMPATIBILITY_EPOCH,
      effective_run_mode: 'remote_desktop',
      remote_enabled: true,
      compatibility: 'compatible',
      open_readiness: { state: 'openable' },
      active_workload: {
        terminal_count: 0,
        session_count: 0,
        task_count: 0,
        port_forward_count: 0,
      },
    },
  };
}

async function openGatewayEnvironmentFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'open_gateway_environment' }>>,
): Promise<DesktopLauncherActionResult> {
  const record = await gatewayStore().get(request.connection_id);
  if (!record) {
    return launcherActionFailure(
      'environment_missing',
      'environment',
      'This Gateway is no longer available.',
      {
        environmentID: request.environment_id,
        shouldRefreshSnapshot: true,
      },
    );
  }
  const targetID = `gateway:${encodeURIComponent(record.connection_id)}:env:${encodeURIComponent(request.gateway_env_id)}`;
  const operationKey = `${targetID}:open`;
  const progress = (phase: DesktopOpenConnectionPhase) => buildOpenConnectionProgress({
    hostAccess: { kind: 'local_host' }, placement: { kind: 'host_process', runtime_root: '' },
    phase, environmentID: request.environment_id, environmentLabel: request.label ?? request.gateway_env_id,
    targetID, targetLabel: request.label ?? request.gateway_env_id, targetDetail: record.display_name, location: 'runtime_gateway',
  });
  const operation = launcherOperations.create({
    operation_key: operationKey, action: 'open_gateway_environment', subject_kind: 'gateway', subject_id: record.connection_id,
    environment_id: request.environment_id, environment_label: request.label, connection_id: record.connection_id,
    active_progress_surface: 'open', phase: 'checking_runtime_record',
    title: 'Checking Gateway access', detail: 'Desktop is verifying Gateway trust and catalog access.',
    title_key: 'gatewayAccess.checkingAccess', detail_key: 'gatewayAccess.checkingAccessDetail',
    open_progress: progress('checking_runtime_record'), cancelable: true,
  });
  const signal = launcherOperations.operationSignal(operation.operation_key) ?? undefined;
  let access: GatewayEnvironmentAccess | undefined;
  let opened: DesktopSessionRecord | undefined;
  try {
    const source = await refreshGatewaySourceForAuthorizedAction(record, {
      signal,
      startPolicy: record.connection.kind === 'url' ? undefined : request.start_policy ?? 'require_ready',
    });
    if (source.trust_state !== 'paired') throw new GatewayTrustError('GATEWAY_PAIRING_REQUIRED', 'Pair this Gateway before opening its environments.');
    const client = await gatewayLifecycleManager().client(record, { startPolicy: 'require_ready', signal });
    const catalog = await client.catalog(record, { signal });
    const environment = catalog.attachments.find(member => member.attachment_id === request.gateway_env_id);
    if (!environment || environment.state !== 'active') throw new GatewayClientError('ATTACHMENT_REMOVED', 'This Runtime is no longer a Gateway member.');
    if (!catalog.gateway.permissions.access) throw new GatewayClientError('ACCESS_REQUIRED', 'Pair with Gateway access permission to open this member.');
    const existing = liveGatewayEnvironmentSessions(record.connection_id, request.gateway_env_id).find(candidate =>
      candidate.gateway_attachment_version === environment.attachment_version && !sessionTransportRecoveryFailed(candidate));
    if (existing) {
      if (existing.lifecycle === 'opening') throw new GatewayClientError('GATEWAY_OPEN_IN_PROGRESS', 'This Gateway environment is already opening.');
      focusEnvironmentSession(existing.session_key, { stealAppFocus: true });
      launcherOperations.finish(operationKey, 'succeeded', { phase: 'open_ready', title: 'Environment open', detail: 'Desktop focused this environment.', open_progress: progress('open_ready') });
      scheduleLauncherOperationRemoval(operationKey);
      return launcherActionSuccess('focused_environment_window', { sessionKey: existing.session_key });
    }
    launcherOperations.update(operationKey, { phase: 'checking_env_app_readiness', title: 'Checking Runtime access',
      detail: 'Desktop is checking the selected access route.', open_progress: progress('checking_env_app_readiness') });
    access = await prepareGatewayEnvironmentAccess(record, environment, catalog, client, app.getPath('userData'), signal);
    if (!runtimeServiceIsOpenable(access.startup.runtime_service)) {
      throw new GatewayClientError('GATEWAY_RUNTIME_NOT_READY', 'The target Runtime is not ready to open.');
    }
    const target = buildGatewayDesktopTarget({ gatewayID: record.connection_id, gatewayLabel: record.display_name,
      gatewayEnvID: environment.attachment_id, label: request.label ?? environment.display_name,
      gatewaySessionID: access.sessionID });
    launcherOperations.update(operationKey, { phase: 'opening_window', title: 'Opening environment',
      detail: 'Desktop is opening the Runtime environment.', open_progress: progress('opening_window') });
    signal?.throwIfAborted();
    opened = await createSessionRecord(target, access.startup, { stealAppFocus: true,
      gatewayMember: access.transport, gatewayAttachmentVersion: environment.attachment_version });
    const cancelOpen = () => { if (opened) void finalizeSessionClosure(opened.session_key); };
    signal?.addEventListener('abort', cancelOpen, { once: true });
    try {
      if (signal?.aborted) cancelOpen();
      await waitForSessionInitialLoad(opened);
    } finally { signal?.removeEventListener('abort', cancelOpen); }
    resetLauncherIssueState();
    launcherOperations.finish(operationKey, 'succeeded', { phase: 'open_ready', title: 'Environment open',
      detail: 'Desktop opened this environment.', open_progress: progress('open_ready') });
    scheduleLauncherOperationRemoval(operationKey);
    return launcherActionSuccess('opened_environment_window', { sessionKey: target.session_key });
  } catch (error) {
    if (opened) await finalizeSessionClosure(opened.session_key).catch(() => undefined);
    else if (access) await closeRuntimeAttachmentTransport(access.transport).catch(() => undefined);
    const code = error instanceof GatewayClientError || error instanceof GatewayTrustError ? error.code : gatewaySyncErrorCode(error);
    const gatewayUnavailable = error instanceof GatewayServiceUnavailableError || ['GATEWAY_UNREACHABLE', 'GATEWAY_TIMEOUT', 'GATEWAY_BRIDGE_UNAVAILABLE', 'GATEWAY_BRIDGE_FAILED', 'GATEWAY_BRIDGE_WRITE_FAILED'].includes(code);
    if (!signal?.aborted && (gatewayUnavailable || ['ATTACHMENT_REMOVED', 'GATEWAY_TARGET_UNAVAILABLE'].includes(code))) {
      recordGatewayAccessResult(record.connection_id, request.gateway_env_id,
        gatewayUnavailable ? 'gateway_unavailable' : code === 'ATTACHMENT_REMOVED' ? 'member_removed' : 'target_unavailable');
    }
    const summaryKey = gatewayUnavailable ? 'gatewayAccess.unavailable'
      : code === 'ATTACHMENT_REMOVED' ? 'gatewayAccess.memberRemoved'
      : error instanceof GatewayServiceUpdateRequiredError ? 'gatewayAccess.packageRepairRequired'
      : error instanceof GatewayServiceStartRequiredError ? 'toast.gatewayStartRequired'
      : code === 'GATEWAY_PROTOCOL_VERSION_UNSUPPORTED' ? 'gatewayAccess.protocolMismatch'
      : error instanceof GatewayTrustError ? code === 'GATEWAY_PAIRING_REQUIRED' || code === 'GATEWAY_TRUST_REVOKED'
        ? 'environmentCenter.gatewayGuidancePreparingTrustDetail' : 'environmentCenter.gatewayPanelTrustCheckFailedTitle'
      : code === 'GATEWAY_CAPABILITY_UNSUPPORTED' ? 'gatewayAccess.unsupported'
      : code === 'GATEWAY_TARGET_UNAVAILABLE' ? 'gatewayAccess.targetUnavailable'
      : 'progress.environmentOpenFailedSummary';
    const failure = desktopFailureFromError(error, { code: 'environment_open_failed', title: 'Open Failed',
      titleKey: 'progress.environmentOpenFailedTitle', summary: code, summaryKey, targetLabel: request.label ?? request.gateway_env_id });
    const actions: DesktopLauncherOperationNextAction[] = [{ kind: 'retry', operation_key: operationKey,
      label: 'Retry', label_key: error instanceof GatewayServiceStartRequiredError && error.service_state.can_start
        ? 'environmentCenter.gatewayActionStartService' : 'common.retry',
      retry_action: { ...request,
        ...(error instanceof GatewayServiceStartRequiredError && error.service_state.can_start ? { start_policy: 'start_if_needed' } : {}) } }];
    launcherOperations.finish(operationKey, signal?.aborted ? 'canceled' : 'failed', {
      phase: signal?.aborted ? 'canceled' : 'failed', title: signal?.aborted ? 'Open canceled' : 'Open failed',
      detail: signal?.aborted ? 'Desktop canceled this open request.' : failure.summary,
      ...(signal?.aborted ? {} : { failure, next_actions: actions }),
    });
    scheduleLauncherOperationRemoval(operationKey);
    return signal?.aborted ? launcherActionSuccess('canceled_launcher_operation') : launcherActionFailure(
      'environment_route_unavailable', 'environment', failure.summary, { environmentID: request.environment_id,
        gatewayID: record.connection_id, gatewayLabel: record.display_name, shouldRefreshSnapshot: true, failure });
  }
}

async function openProviderRemoteEnvironmentRecord(
  preferences: DesktopPreferences,
  environment: DesktopCloudEnvironmentRecord,
  args: Readonly<{
    remoteSessionURL: string;
    stealAppFocus?: boolean;
  }>,
): Promise<DesktopLauncherActionResult> {
  const target = buildCloudEnvironmentDesktopTarget(environment, {
    route: 'remote_desktop',
  });
  const runtimeLifecycleGeneration = runtimeLifecycleGenerationSnapshotForTarget(target);
  const existingSession = liveSession(target.session_key);
  if (existingSession) {
    if (existingSession.lifecycle === 'opening') {
      return launcherActionFailureForOpeningSession(existingSession, {
        environmentID: environment.id,
        cloudOrigin: environment.cloud_origin,
        cloudID: environment.cloud_id,
        envPublicID: environment.env_public_id,
      });
    }
    resetLauncherIssueState();
    focusEnvironmentSession(existingSession.session_key, {
      stealAppFocus: args.stealAppFocus !== false,
    });
    await mutateDesktopPreferences((current) => rememberCloudEnvironmentUse(current, environment.id));
    return launcherActionSuccess('focused_environment_window', {
      sessionKey: existingSession.session_key,
    });
  }

  const operationKey = `${target.session_key}:open`;
  const operation = launcherOperations.create({
    operation_key: operationKey,
    action: 'open_provider_environment',
    subject_kind: 'provider_environment',
    subject_id: environment.id,
    environment_id: environment.id,
    environment_label: environment.label,
    cloud_origin: environment.cloud_origin,
    cloud_id: environment.cloud_id,
    active_progress_surface: 'open',
    phase: 'checking_runtime_record',
    title: 'Checking provider route',
    detail: 'Desktop is checking the provider route before opening this environment.',
    open_progress: buildOpenConnectionProgress({
      hostAccess: { kind: 'local_host' },
      placement: { kind: 'host_process', runtime_root: '' },
      phase: 'checking_runtime_record',
      environmentID: environment.id,
      environmentLabel: environment.label,
      targetID: target.session_key,
      targetLabel: environment.label,
      targetDetail: 'Provider route',
      location: 'provider_remote',
    }),
    cancelable: true,
  });
  const signal = launcherOperations.operationSignal(operation.operation_key) ?? undefined;

  try {
    launcherOperations.update(operationKey, {
      phase: 'opening_window',
      title: 'Opening environment',
      detail: 'Desktop is opening the provider environment window.',
      open_progress: buildOpenConnectionProgress({
        hostAccess: { kind: 'local_host' },
        placement: { kind: 'host_process', runtime_root: '' },
        phase: 'opening_window',
        environmentID: environment.id,
        environmentLabel: environment.label,
        targetID: target.session_key,
        targetLabel: environment.label,
        targetDetail: 'Provider route',
        location: 'provider_remote',
      }),
    });
    const sessionRecord = await createSessionRecord(
      target,
      remoteManagedSessionStartup(args.remoteSessionURL),
      {
        stealAppFocus: args.stealAppFocus !== false,
        runtimeLifecycleGenerationSnapshot: runtimeLifecycleGeneration,
      },
    );
    await waitForSessionInitialLoad(sessionRecord);
  } catch (error) {
    const failure = desktopFailureFromError(error, {
      code: 'environment_open_failed',
      title: 'Open Failed',
      summary: 'Desktop could not open this provider environment.',
      targetLabel: environment.label,
    });
    launcherOperations.finish(operationKey, signal?.aborted ? 'canceled' : 'failed', {
      phase: signal?.aborted ? 'canceled' : 'failed',
      title: signal?.aborted ? 'Open canceled' : 'Open failed',
      detail: signal?.aborted ? 'Desktop canceled this open request.' : failure.summary,
      ...(signal?.aborted ? {} : { next_actions: openConnectionFailureNextActions(operationKey, environment.id, {
        ...runtimeOpenFailureRecoveryActions({ failure }),
        failureCode: failure.code,
        desktopUpdateAvailable: desktopUpdateHandoffAvailable(preferences, environment.id),
      }) }),
      ...(signal?.aborted ? {} : { failure }),
    });
    scheduleLauncherOperationRemoval(operationKey);
    return launcherActionFailure(
      'action_invalid',
      'environment',
      failure.summary,
      {
        environmentID: environment.id,
        cloudOrigin: environment.cloud_origin,
        cloudID: environment.cloud_id,
        envPublicID: environment.env_public_id,
        shouldRefreshSnapshot: true,
        failure,
      },
    );
  }
  resetLauncherIssueState();
  await mutateDesktopPreferences((current) => rememberCloudEnvironmentUse(current, environment.id));
  launcherOperations.finish(operationKey, 'succeeded', {
    phase: 'open_ready',
    title: 'Environment open',
    detail: 'Desktop opened this provider environment.',
    open_progress: buildOpenConnectionProgress({
      hostAccess: { kind: 'local_host' },
      placement: { kind: 'host_process', runtime_root: '' },
      phase: 'open_ready',
      environmentID: environment.id,
      environmentLabel: environment.label,
      targetID: target.session_key,
      targetLabel: environment.label,
      targetDetail: 'Provider route',
      location: 'provider_remote',
    }),
  });
  scheduleLauncherOperationRemoval(operationKey);
  return launcherActionSuccess('opened_environment_window', {
    sessionKey: target.session_key,
  });
}

async function openCloudEnvironmentWithOpenSession(args: Readonly<{
  cloudOrigin: string;
  cloudID?: string;
  envPublicID: string;
  remoteSessionURL?: string;
  label?: string;
}>): Promise<DesktopLauncherActionResult> {
  const preferences = await loadDesktopPreferencesCached();
  const cloudOrigin = normalizeControlPlaneOrigin(args.cloudOrigin);
  let cloudID = String(args.cloudID ?? '').trim();
  let controlPlane = cloudID === ''
    ? preferences.control_planes.find((entry) => entry.cloud.cloud_origin === cloudOrigin) ?? null
    : savedControlPlaneByIdentity(preferences, cloudOrigin, cloudID);
  if (cloudID === '') {
    if (controlPlane) {
      cloudID = controlPlane.cloud.cloud_id;
    } else {
      const provider = await fetchProviderDiscovery(cloudOrigin);
      cloudID = provider.cloud_id;
      controlPlane = savedControlPlaneByIdentity(preferences, provider.cloud_origin, provider.cloud_id);
    }
  }
  if (cloudID === '') {
    throw new Error('Desktop could not resolve the provider ID.');
  }
  const remoteSessionURL = compact(args.remoteSessionURL);
  if (remoteSessionURL === '') {
    throw new Error('Desktop could not obtain a remote session URL for that provider environment.');
  }
  const providerEnvironment = findCloudEnvironmentByID(
    preferences,
    desktopCloudEnvironmentID(cloudOrigin, args.envPublicID),
  );
  if (!providerEnvironment || providerEnvironment.cloud_id !== cloudID) {
    throw new Error('Desktop could not find this provider environment. Sync the provider and try again.');
  }
  return openProviderRemoteEnvironmentRecord(preferences, providerEnvironment, {
    remoteSessionURL,
    stealAppFocus: true,
  });
}

async function openDocumentFromLauncher(
  request: Extract<DesktopLauncherActionRequest, { kind: 'open_local_environment' }>,
  document: import('../shared/documentNavigation').DocumentDestination,
): Promise<DesktopLauncherActionResult> {
  const unavailable = () => launcherActionFailure('environment_missing', 'environment', 'This environment is no longer available.', {
    environmentID: request.environment_id, shouldRefreshSnapshot: true,
  });
  const source = await runningBrowserFlowerTarget(request.environment_id);
  if (!source || source.record.startup.started_at_unix_ms !== document.startedAt) return unavailable();
  const result = await openLocalEnvironmentFromLauncher(request);
  if (!result.ok) return result;
  const session = result.session_key && liveSession(result.session_key as DesktopSessionKey);
  if (!session) return unavailable();
  await waitForSessionInitialLoad(session);
  const root = liveTrackedBrowserWindow(session.root_window);
  if (!root || session.closing || !session.env_app_ready || session.startup.started_at_unix_ms !== document.startedAt ||
      session.startup.local_ui_bridge_url !== source.record.startup.local_ui_bridge_url ||
      !root.webContents.getURL().startsWith(new URL('/_redeven_proxy/env/', session.transport.baseURL).href)) return unavailable();
  root.webContents.send(OPEN_DOCUMENT_CHANNEL, document.target);
  return result;
}

async function openLocalEnvironmentFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'open_local_environment' }>>,
): Promise<DesktopLauncherActionResult> {
  const bridgeOpenResult = await openRuntimePlacementBridgeFromLauncher(request);
  if (bridgeOpenResult) {
    return bridgeOpenResult;
  }
  const preferences = await loadDesktopPreferencesCached();
  const environment = findLocalEnvironmentByID(preferences, request.environment_id);
  if (!environment) {
    return launcherActionFailure(
      'environment_missing',
      'environment',
      'This environment is no longer available.',
      {
        environmentID: request.environment_id,
        shouldRefreshSnapshot: true,
      },
    );
  }
  const requestedRoute = request.route === 'local_host' || request.route === 'remote_desktop'
    ? request.route
    : 'auto';
  if (localEnvironmentStateKind(environment) === 'controlplane') {
    if (requestedRoute === 'remote_desktop') {
      return launcherActionFailure(
        'environment_route_unavailable',
        'environment',
        'Open the separate provider environment card for remote access. This Local Environment card only opens the local runtime.',
        {
          environmentID: environment.id,
          cloudOrigin: localEnvironmentCloudOrigin(environment),
          cloudID: localEnvironmentCloudID(environment),
          envPublicID: localEnvironmentPublicID(environment),
        },
      );
    }
  }
  if (requestedRoute === 'remote_desktop') {
    return launcherActionFailure(
      'environment_route_unavailable',
      'environment',
      'Remote access is not available for this environment.',
      {
        environmentID: environment.id,
      },
    );
  }
  return openLocalEnvironmentRecord(preferences, environment, {
    stealAppFocus: true,
    runtimeRecovery: request.runtime_recovery,
  });
}

async function openRemoteEnvironmentFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'open_remote_environment' }>>,
): Promise<DesktopLauncherActionResult> {
  const normalizedTargetURL = String(request.external_local_ui_url ?? '').trim();
  if (!normalizedTargetURL) {
    throw new Error('Environment URL is required to open another Environment.');
  }

  const optimisticSessionKey = externalLocalUIDesktopSessionKey(normalizedTargetURL);
  const optimisticSession = liveSession(optimisticSessionKey);
  if (optimisticSession) {
    if (optimisticSession.lifecycle === 'opening') {
      return launcherActionFailureForOpeningSession(optimisticSession, {
        environmentID: request.environment_id,
      });
    }
    if (optimisticSession.target.kind === 'external_local_ui' && request.label) {
      optimisticSession.target = {
        ...optimisticSession.target,
        label: String(request.label).trim() || optimisticSession.target.label,
      };
    }
    resetLauncherIssueState();
    await markSavedExternalTargetUsed(optimisticSession.target.environment_id, optimisticSession.startup.local_ui_url);
    focusEnvironmentSession(optimisticSession.session_key, {
      stealAppFocus: true,
    });
    return launcherActionSuccess('focused_environment_window', {
      sessionKey: optimisticSession.session_key,
    });
  }

  const operationKey = `${optimisticSessionKey}:open`;
  const operation = launcherOperations.create({
    operation_key: operationKey,
    action: 'open_remote_environment',
    subject_kind: 'external_local_ui',
    subject_id: optimisticSessionKey,
    environment_id: request.environment_id ?? optimisticSessionKey,
    environment_label: request.label ?? normalizedTargetURL,
    active_progress_surface: 'open',
    phase: 'checking_runtime_record',
    title: 'Checking local UI target',
    detail: 'Desktop is checking the target before opening this Redeven URL.',
    open_progress: buildOpenConnectionProgress({
      hostAccess: { kind: 'local_host' },
      placement: { kind: 'host_process', runtime_root: '' },
      phase: 'checking_runtime_record',
      environmentID: request.environment_id ?? optimisticSessionKey,
      environmentLabel: request.label ?? normalizedTargetURL,
      targetID: optimisticSessionKey,
      targetLabel: request.label ?? normalizedTargetURL,
      targetDetail: normalizedTargetURL,
      location: 'external_local_ui',
    }),
    cancelable: true,
  });
  const signal = launcherOperations.operationSignal(operation.operation_key) ?? undefined;
  const preferences = await loadDesktopPreferencesCached();
  const failureEnvironmentID = request.environment_id ?? optimisticSessionKey;
  const finishRemoteOpenFailure = (result: DesktopLauncherActionFailure): DesktopLauncherActionFailure => {
    const canceled = signal?.aborted === true;
    launcherOperations.finish(operationKey, canceled ? 'canceled' : 'failed', {
      phase: canceled ? 'canceled' : 'failed',
      title: canceled ? 'Open canceled' : 'Open failed',
      detail: canceled ? 'Desktop canceled this open request.' : result.message,
      ...(canceled ? {} : { next_actions: openConnectionFailureNextActions(operationKey, failureEnvironmentID, {
        ...runtimeOpenFailureRecoveryActions({
          failure: result.failure,
          launcherFailure: result,
        }),
        failureCode: result.failure?.code,
        desktopUpdateAvailable: desktopUpdateHandoffAvailable(preferences, failureEnvironmentID),
      }) }),
      ...(canceled || !result.failure ? {} : { failure: result.failure }),
    });
    scheduleLauncherOperationRemoval(operationKey);
    return result;
  };

  const prepared = await prepareExternalTarget(normalizedTargetURL);
  if (!prepared.ok) {
    finishRemoteOpenFailure(launcherActionFailure(
      'environment_route_unavailable',
      'environment',
      prepared.issue.message,
      {
        environmentID: failureEnvironmentID,
        shouldRefreshSnapshot: true,
        failure: desktopFailureFromError(prepared.issue.message, {
          code: 'environment_open_failed',
          title: 'Open Failed',
          summary: prepared.issue.message,
          targetLabel: request.label ?? normalizedTargetURL,
        }),
      },
    ));
    if (signal?.aborted) {
      return launcherActionSuccess('canceled_launcher_operation');
    }
    return openUtilityWindow('launcher', {
      entryReason: prepared.entryReason,
      issue: prepared.issue,
      stealAppFocus: true,
    });
  }
  if (!runtimeServiceIsOpenable(prepared.startup.runtime_service)) {
    const result = launcherActionFailureForRuntimeNotOpenable(prepared.startup, {
      environmentID: request.environment_id,
      targetLabel: request.label,
    });
    return finishRemoteOpenFailure(result);
  }

  const target = buildExternalLocalUIDesktopTarget(prepared.startup.local_ui_url, {
    environmentID: request.environment_id,
    label: request.label,
  });
  const existingSession = liveSession(target.session_key);
  if (existingSession) {
    if (existingSession.lifecycle === 'opening') {
      return launcherActionFailureForOpeningSession(existingSession, {
        environmentID: request.environment_id,
      });
    }
    existingSession.target = target;
    resetLauncherIssueState();
    await markSavedExternalTargetUsed(existingSession.target.environment_id, existingSession.startup.local_ui_url);
    focusEnvironmentSession(existingSession.session_key, {
      stealAppFocus: true,
    });
    broadcastDesktopWelcomeSnapshots();
    launcherOperations.finish(operationKey, 'succeeded', {
      phase: 'open_ready',
      title: 'Environment open',
      detail: 'Desktop opened this Redeven URL window.',
      open_progress: buildOpenConnectionProgress({
        hostAccess: { kind: 'local_host' },
        placement: { kind: 'host_process', runtime_root: '' },
        phase: 'open_ready',
        environmentID: request.environment_id ?? optimisticSessionKey,
        environmentLabel: request.label ?? normalizedTargetURL,
        targetID: optimisticSessionKey,
        targetLabel: request.label ?? normalizedTargetURL,
        targetDetail: normalizedTargetURL,
        location: 'external_local_ui',
      }),
    });
    scheduleLauncherOperationRemoval(operationKey);
    return launcherActionSuccess('focused_environment_window', {
      sessionKey: existingSession.session_key,
    });
  }

  try {
    launcherOperations.update(operationKey, {
      phase: 'opening_window',
      title: 'Opening environment',
      detail: 'Desktop is opening the Redeven URL window.',
      open_progress: buildOpenConnectionProgress({
        hostAccess: { kind: 'local_host' },
        placement: { kind: 'host_process', runtime_root: '' },
        phase: 'opening_window',
        environmentID: request.environment_id ?? optimisticSessionKey,
        environmentLabel: request.label ?? normalizedTargetURL,
        targetID: optimisticSessionKey,
        targetLabel: request.label ?? normalizedTargetURL,
        targetDetail: normalizedTargetURL,
        location: 'external_local_ui',
      }),
    });
    const sessionRecord = await createSessionRecord(target, prepared.startup, {
      stealAppFocus: true,
    });
    await waitForSessionInitialLoad(sessionRecord);
  } catch (error) {
    const result = launcherActionFailureFromSessionOpenError(error, {
      environmentID: request.environment_id,
    });
    return finishRemoteOpenFailure(result);
  }
  resetLauncherIssueState();
  await markSavedExternalTargetUsed(target.environment_id, prepared.startup.local_ui_url);
  launcherOperations.finish(operationKey, 'succeeded', {
    phase: 'open_ready',
    title: 'Environment open',
    detail: 'Desktop opened this Redeven URL window.',
    open_progress: buildOpenConnectionProgress({
      hostAccess: { kind: 'local_host' },
      placement: { kind: 'host_process', runtime_root: '' },
      phase: 'open_ready',
      environmentID: request.environment_id ?? optimisticSessionKey,
      environmentLabel: request.label ?? normalizedTargetURL,
      targetID: optimisticSessionKey,
      targetLabel: request.label ?? normalizedTargetURL,
      targetDetail: normalizedTargetURL,
      location: 'external_local_ui',
    }),
  });
  scheduleLauncherOperationRemoval(operationKey);
  return launcherActionSuccess('opened_environment_window', {
    sessionKey: target.session_key,
  });
}

async function openSSHEnvironmentFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'open_ssh_environment' }>>,
): Promise<DesktopLauncherActionResult> {
  const bridgeOpenResult = await openRuntimePlacementBridgeFromLauncher(request);
  if (!bridgeOpenResult) {
    throw new Error('SSH environments require a Runtime Placement Bridge target.');
  }
  return bridgeOpenResult;
}

function thrownLauncherActionFailure(error: unknown): DesktopLauncherActionFailure | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const candidate = error as Partial<DesktopLauncherActionFailure>;
  if (candidate.ok === false && typeof candidate.message === 'string' && typeof candidate.code === 'string') {
    return candidate as DesktopLauncherActionFailure;
  }
  return null;
}

type DesktopLauncherRuntimeTargetRequest = Extract<
  DesktopLauncherActionRequest,
  Readonly<{ kind: 'start_environment_runtime' | 'restart_environment_runtime' | 'update_environment_runtime' | 'stop_environment_runtime' | 'refresh_environment_runtime' }>
>;

type DesktopLauncherOpenRuntimeTargetRequest = Extract<
  DesktopLauncherActionRequest,
  Readonly<{ kind: 'open_local_environment' | 'open_ssh_environment' }>
>;

type DesktopLauncherAnyRuntimeTargetRequest = DesktopLauncherRuntimeTargetRequest | DesktopLauncherOpenRuntimeTargetRequest;

function sshDetailsFromRuntimeTargetRequest(
  request: DesktopLauncherRuntimeTargetRequest,
): DesktopSSHEnvironmentDetails | null {
  if (request.host_access?.kind === 'ssh_host') {
    if (request.placement?.kind === 'container_process') {
      return null;
    }
    return normalizeDesktopSSHEnvironmentDetails({
      ...request.host_access.ssh,
      runtime_root: request.placement?.kind === 'host_process' ? request.placement.runtime_root : request.runtime_root,
      bootstrap_strategy: request.placement?.kind === 'host_process' ? request.placement.bootstrap_strategy : request.bootstrap_strategy,
      release_base_url: request.placement?.kind === 'host_process' ? request.placement.release_base_url : request.release_base_url,
    });
  }
  if (request.host_access?.kind === 'local_host') {
    return null;
  }
  if (!request.ssh_destination) {
    return null;
  }
  return normalizeDesktopSSHEnvironmentDetails({
    ssh_destination: request.ssh_destination,
    ssh_port: request.ssh_port,
    auth_mode: request.auth_mode,
    runtime_root: request.runtime_root,
    bootstrap_strategy: request.bootstrap_strategy,
    release_base_url: request.release_base_url,
    connect_timeout_seconds: request.connect_timeout_seconds,
  });
}

function sshDetailsFromRuntimePlacement(
  hostAccess: Extract<DesktopRuntimeHostAccess, Readonly<{ kind: 'ssh_host' }>>,
  placement: DesktopRuntimePlacement,
): DesktopSSHEnvironmentDetails {
  return normalizeDesktopSSHEnvironmentDetails({
    ...hostAccess.ssh,
    runtime_root: placement.runtime_root || DEFAULT_DESKTOP_SSH_RUNTIME_ROOT,
    bootstrap_strategy: placement.kind === 'host_process'
      ? placement.bootstrap_strategy ?? DEFAULT_DESKTOP_SSH_BOOTSTRAP_STRATEGY
      : DEFAULT_DESKTOP_SSH_BOOTSTRAP_STRATEGY,
    release_base_url: placement.kind === 'host_process'
      ? placement.release_base_url ?? DEFAULT_DESKTOP_SSH_RELEASE_BASE_URL
      : DEFAULT_DESKTOP_SSH_RELEASE_BASE_URL,
  });
}

function runtimeHostAccessFromRequest(
  request: DesktopLauncherAnyRuntimeTargetRequest,
): DesktopRuntimeHostAccess {
  if (request.host_access) {
    return request.host_access;
  }
  const sshDetails = 'ssh_destination' in request ? sshDetailsFromRuntimeTargetRequest(request as DesktopLauncherRuntimeTargetRequest) : null;
  return sshDetails ? { kind: 'ssh_host', ssh: sshDetails } : { kind: 'local_host' };
}

function runtimePlacementFromRequest(
  request: DesktopLauncherAnyRuntimeTargetRequest,
): DesktopRuntimePlacement {
  if (request.placement) {
    return request.placement;
  }
  const sshDetails = 'ssh_destination' in request
    ? sshDetailsFromRuntimeTargetRequest(request as DesktopLauncherRuntimeTargetRequest)
    : null;
  return sshDetails
    ? {
        kind: 'host_process',
        runtime_root: sshDetails.runtime_root,
        bootstrap_strategy: sshDetails.bootstrap_strategy,
        release_base_url: sshDetails.release_base_url,
      }
    : { kind: 'host_process', runtime_root: '' };
}

function authoritativeRuntimeTargetFromRequest(
  preferences: DesktopPreferences,
  environmentID: string,
  request: DesktopLauncherAnyRuntimeTargetRequest,
): Readonly<{
  hostAccess: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
}> {
  const localEnvironment = findLocalEnvironmentByID(preferences, environmentID);
  if (localEnvironment) {
    return {
      hostAccess: { kind: 'local_host' },
      placement: localHostRuntimeLifecyclePlacement(localEnvironment),
    };
  }
  return {
    hostAccess: runtimeHostAccessFromRequest(request),
    placement: runtimePlacementFromRequest(request),
  };
}

function runtimeTargetIDFromRequest(
  request: DesktopLauncherAnyRuntimeTargetRequest,
): DesktopRuntimeTargetID {
  if (request.placement_target_id) {
    return request.placement_target_id;
  }
  if (request.runtime_target_id) {
    return request.runtime_target_id;
  }
  return desktopRuntimeTargetID(
    runtimeHostAccessFromRequest(request),
    runtimePlacementFromRequest(request),
    compact(request.environment_id) || 'local',
  );
}

function runtimeTargetLabelFromRequest(
  request: DesktopLauncherAnyRuntimeTargetRequest,
): string {
  return compact(request.label) || compact(request.environment_id) || 'Runtime';
}

function runtimeTargetEnvironmentIDFromRequest(
  request: DesktopLauncherAnyRuntimeTargetRequest,
): string {
  return compact(request.environment_id) || runtimeTargetIDFromRequest(request);
}


function localHostRuntimeLifecycleTargetKey(environment: DesktopLocalEnvironmentState): string {
  return runtimeLifecycleTargetKey({ kind: 'local_host' }, localHostRuntimeLifecyclePlacement(environment));
}


function runtimePlacementBridgeRecordForRequest(
  request: DesktopLauncherAnyRuntimeTargetRequest,
): RuntimePlacementBridgeRecord | null {
  return runtimePlacementBridgeRegistry.get(runtimeTargetIDFromRequest(request));
}

function savedRuntimePlacementReadyRecord(
  targetID: DesktopRuntimeTargetID,
  environmentID: string,
  label: string,
  hostAccess: DesktopRuntimeHostAccess,
  placement: DesktopRuntimePlacement,
): RuntimePlacementReadyRecord | null {
  const placementReady = runtimePlacementReadyByTargetID.get(targetID) ?? null;
  if (placementReady || hostAccess.kind !== 'ssh_host' || placement.kind !== 'host_process') {
    return placementReady;
  }
  const sshReady = sshRuntimeReadyByKey.get(
    sshDesktopSessionKey(sshDetailsFromRuntimePlacement(hostAccess, placement)),
  ) ?? null;
  if (!sshReady) {
    return null;
  }
  const readyRecord: RuntimePlacementReadyRecord = {
    runtime_key: targetID,
    environment_id: environmentID,
    label,
    target_id: runtimeConnectionTargetIDForSavedTarget(hostAccess, targetID),
    host_access: hostAccess,
    // The bridge and Runtime daemon both accept the installation root. The
    // startup report's state_dir points at the nested local-environment state
    // directory, which is not a valid bridge --state-root.
    placement,
    runtime_pid: sshReady.startup.pid,
    runtime_started_at_unix_ms: sshReady.startup.started_at_unix_ms,
    runtime_service: sshReady.startup.runtime_service,
  };
  runtimePlacementReadyByTargetID.set(targetID, readyRecord);
  return readyRecord;
}

async function verifyManagedRuntimeLifecycleAccess(args: Readonly<{
  targetID: DesktopRuntimeTargetID;
  environmentID: string;
  label: string;
  hostAccess: DesktopRuntimeHostAccess;
  placement: DesktopRuntimePlacement;
  sshPassword?: string;
  signal?: AbortSignal;
}>): Promise<void> {
  if (args.hostAccess.kind === 'local_host' && args.placement.kind === 'host_process') {
    // The Local Environment launcher already verifies its trusted bridge and
    // Local UI before returning a ready Runtime record.
    return;
  }
  const ready = savedRuntimePlacementReadyRecord(
    args.targetID,
    args.environmentID,
    args.label,
    args.hostAccess,
    args.placement,
  );
  if (!ready?.runtime_service || !runtimeServiceIsOpenable(ready.runtime_service)) {
    throw new DesktopOperationFailureError(desktopOperationFailurePresentation({
      code: 'runtime_access_verification_failed',
      title: 'Runtime access verification failed',
      summary: `Desktop could not verify the bridge and Local UI on "${args.label}".`,
      detail: 'The lifecycle command finished without a ready Runtime Service record.',
      targetLabel: args.label,
    }));
  }
  const bridge = await startRuntimePlacementBridgeSession({
    host_access: args.hostAccess,
    placement: ready.placement,
    ssh_password: args.sshPassword,
    ssh_credential_scope: args.environmentID,
    ssh_transport_manager: desktopSSHTransportManager,
    fallback_local_id: args.environmentID,
    signal: args.signal,
  });
  try {
    const localUI = await probeLocalRuntimeBridgeStartup(bridge.startup, {
      timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
      signal: args.signal,
      shellCacheScope: args.targetID,
    });
    if (!localUI.ok || !runtimeServiceIsOpenable(localUI.value.runtime_service)) {
      throw new DesktopOperationFailureError(runtimeAccessVerificationFailure(args.label, localUI));
    }
  } finally {
    await bridge.disconnect().catch(() => undefined);
  }
}

function runtimeBridgeStartCanRecover(error: unknown): boolean {
  return !(error instanceof DesktopSSHTransportAuthenticationError) && (error instanceof DesktopSSHRemoteCommandError
    || error instanceof DesktopSSHTransportInterruptedError
    || error instanceof DesktopSSHTransportUnavailableError);
}


async function assertRuntimeTargetContainerRunning(
  hostAccess: DesktopRuntimeHostAccess,
  placement: Extract<DesktopRuntimePlacement, Readonly<{ kind: 'container_process' }>>,
  credentialScope: string,
  sshPassword?: string,
): Promise<Extract<DesktopRuntimePlacement, Readonly<{ kind: 'container_process' }>>> {
  const resolver = runtimeContainerResolver(hostAccess, credentialScope, undefined, sshPassword);
  const resolution = await resolveRuntimeContainerPlacement(resolver, placement)
    .finally(() => resolver.release());
  if (resolution.status === 'running') {
    return resolution.placement;
  }
  throw new Error(resolution.message);
}

async function prepareRuntimeContainerForLifecycle(
  hostAccess: DesktopRuntimeHostAccess,
  placement: Extract<DesktopRuntimePlacement, Readonly<{ kind: 'container_process' }>>,
  credentialScope: string,
  options: Readonly<{
    startIfNeeded: boolean;
    sshPassword?: string;
    signal?: AbortSignal;
    onProgress?: (phase: Extract<DesktopRuntimeLifecyclePhase, 'checking_container' | 'starting_runtime_process'>, detail: string) => void;
  }>,
): Promise<Awaited<ReturnType<typeof prepareRuntimeContainerLifecycleTarget>>> {
  const executor = runtimeHostExecutor(hostAccess, credentialScope, options.sshPassword);
  const commandOptions = () => ({
    ...(options.signal ? { signal: options.signal } : {}),
  });
  try {
    options.onProgress?.('checking_container', 'Desktop is checking the selected container before changing the Runtime.');
    return await prepareRuntimeContainerLifecycleTarget({
      inspect: async (engine, reference) => parseContainerInspectJSON(
        engine,
        (await executor.run(containerInspectCommand(engine, reference), commandOptions())).stdout,
      ),
      start: async (engine, reference) => {
        options.onProgress?.('starting_runtime_process', 'Desktop is starting the selected container before changing the Runtime.');
        await executor.run(containerStartCommand(engine, reference), commandOptions());
      },
    }, placement, options);
  } finally {
    await executor.release();
  }
}


async function openRuntimePlacementBridgeFromLauncher(
  request: DesktopLauncherOpenRuntimeTargetRequest,
): Promise<DesktopLauncherActionResult | null> {
  const environmentID = runtimeTargetEnvironmentIDFromRequest(request);
  const recoveryBlock = await reinstallRecoveryBlockForEnvironment(
    environmentID,
    runtimeTargetLabelFromRequest(request),
  );
  if (recoveryBlock) {
    return recoveryBlock;
  }
  const lifecycleHostAccess = runtimeHostAccessFromRequest(request);
  const lifecyclePlacement = runtimePlacementFromRequest(request);
  if (
    lifecyclePlacement.kind !== 'container_process' &&
    lifecycleHostAccess.kind !== 'ssh_host' &&
    lifecycleHostAccess.kind !== 'wsl_host'
  ) {
    return null;
  }
  const targetID = runtimeTargetIDFromRequest(request);
  const lifecycleTargetKey = runtimeLifecycleTargetKey(lifecycleHostAccess, lifecyclePlacement);
  const pendingOpen = pendingRuntimePlacementOpenByTargetID.get(targetID) ?? null;
  if (pendingOpen) {
    return pendingOpen;
  }
  const previousOpenOperation = launcherOperations.get(`${targetID}:open`);
  if (
    !previousOpenOperation ||
    (previousOpenOperation.status !== 'running' && previousOpenOperation.status !== 'needs_confirmation')
  ) {
    managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(targetID);
  }
  const openTaskRef: { task?: Promise<DesktopLauncherActionResult | null> } = {};
  const runOpenTask = async (): Promise<DesktopLauncherActionResult | null> => {
    const openStartedAtUnixMS = Date.now();
    let runtimeProbeDurationMS: number | undefined;
    let bridgeProxyDurationMS: number | undefined;
    let desktopModelSourceDurationMS: number | undefined;
    const hostAccess = lifecycleHostAccess;
    let placement = lifecyclePlacement;
    const environmentID = runtimeTargetEnvironmentIDFromRequest(request);
    const label = runtimeTargetLabelFromRequest(request);
    const sessionKey = desktopSessionKeyFromRuntimeTargetID(targetID);
    const existingSession = liveSession(sessionKey);
    if (existingSession) {
      if (sessionTransportRecoveryFailed(existingSession)) {
        await finalizeSessionClosure(existingSession.session_key);
      } else {
        if (existingSession.lifecycle === 'opening') {
          return launcherActionFailureForOpeningSession(existingSession, {
            environmentID,
          });
        }
        focusEnvironmentSession(existingSession.session_key, {
          stealAppFocus: true,
        });
        return launcherActionSuccess('focused_environment_window', {
          sessionKey: existingSession.session_key,
        });
      }
    }
    let readyRecord = savedRuntimePlacementReadyRecord(targetID, environmentID, label, hostAccess, placement);
    const cachedHealth = desktopWelcomeRuntimeHealthForEnvironment(
      welcomeRuntimeHealthStore.snapshot(),
      environmentID,
      targetID,
    );
    const reusedFreshRuntimePreflight = canReuseFreshRuntimeOpenPreflight(cachedHealth, readyRecord);
    const tryKnownBridge = hostAccess.kind === 'ssh_host' && canAttemptKnownRuntimeBridge(readyRecord);
    let runtimeProbeCacheDecision: RuntimeOpenPreflightCacheDecision = tryKnownBridge && !reusedFreshRuntimePreflight
      ? 'known_bridge_verified'
      : reusedFreshRuntimePreflight
      ? 'fresh_health_reused'
      : 'health_refreshed';
    const existingBridge = runtimePlacementBridgeRegistry.get(targetID);
    const effectiveHostAccess = readyRecord?.host_access ?? existingBridge?.session.host_access ?? hostAccess;
    const target =
      effectiveHostAccess.kind === 'ssh_host'
        ? buildSSHDesktopTarget(
            sshDetailsFromRuntimePlacement(
              effectiveHostAccess,
              readyRecord?.placement ?? existingBridge?.session.placement ?? placement,
            ),
            {
              environmentID,
              label,
              sessionKeyOverride: desktopSessionKeyFromRuntimeTargetID(targetID) as `ssh:${string}`,
            },
          )
        : effectiveHostAccess.kind === 'wsl_host'
          ? buildWSLDesktopTarget(effectiveHostAccess, targetID, label)
          : buildManagedLocalRuntimeDesktopTarget(environmentID, label);
    const operationKey = `${targetID}:open`;
    const checkingOpenPresentation = {
      status: 'running' as const,
      phase: 'checking_runtime_record',
      title: 'Checking runtime status',
      detail: 'Desktop is checking the runtime status before opening this environment.',
      open_progress: buildOpenConnectionProgress({
        hostAccess,
        placement,
        phase: 'checking_runtime_record',
        environmentID,
        environmentLabel: label,
        targetID,
        targetLabel: label,
      }),
      cancelable: true,
      failure: undefined,
      next_actions: undefined,
    } as const;
    const continuingOperation = launcherOperations.get(operationKey);
    const operation =
      continuingOperation?.status === 'running'
        ? launcherOperations.update(operationKey, checkingOpenPresentation)!
        : launcherOperations.create({
            operation_key: operationKey,
            action: 'open_local_environment',
            subject_kind: 'runtime_target',
            subject_id: targetID,
            environment_id: environmentID,
            environment_label: label,
            active_progress_surface: 'open',
            ...checkingOpenPresentation,
          });
    retireSupersededEnvironmentOperations([environmentID], operation.operation_key);
    const signal = launcherOperations.operationSignal(operation.operation_key) ?? undefined;
    const preferences = await loadDesktopPreferencesCached();
    let connectionBudget = createRuntimeOpenConnectionBudget(signal);
    let bridgeSession: RuntimePlacementBridgeSession | null = null;
    let bridgeLease: RuntimePlacementBridgeLease | undefined;
    let sessionRecord: DesktopSessionRecord | null = null;
    let record = existingBridge;
    try {
      const runtimeProbeStartedAtUnixMS = Date.now();
      if (!reusedFreshRuntimePreflight && !tryKnownBridge && !existingBridge) {
        await connectionBudget.wait(refreshWelcomeRuntimeHealthForEnvironment(environmentID));
        readyRecord = savedRuntimePlacementReadyRecord(targetID, environmentID, label, hostAccess, placement);
      }
      runtimeProbeDurationMS = Date.now() - runtimeProbeStartedAtUnixMS;

      if (record) {
        bridgeLease = await runtimePlacementBridgeRegistry.acquire(targetID, operationKey, async () => record!, connectionBudget.signal);
        record = bridgeLease.record;
      }
      if (!record) {
        if (!readyRecord) {
          updateOpenConnectionOperation(operationKey, {
            hostAccess,
            placement,
            phase: 'checking_runtime_record',
            environmentID,
            environmentLabel: label,
            targetID,
            targetLabel: label,
            title: 'Checking runtime status',
            detail: 'Desktop is checking the runtime status before opening this environment.',
          });
          if (!readyRecord) {
            const health = desktopWelcomeRuntimeHealthForEnvironment(welcomeRuntimeHealthStore.snapshot(), environmentID, targetID);
            if (!runtimeOpenHasManagementEvidence(health)) {
              throw new DesktopOperationFailureError(desktopOperationFailurePresentation({
                code: 'ssh_runtime_status_unavailable', title: 'Runtime status unavailable',
                titleKey: 'runtimeMessage.refreshStatusTitle', summary: 'Desktop could not confirm Runtime readiness yet.',
                summaryKey: 'runtimeMessage.runtimeReadinessUnavailable', targetLabel: label,
                recoveryHintKey: 'runtimeMessage.refreshStatusTitle',
              }));
            }

            const recoveryAttempts = managedEnvironmentOpenRecoveryAttemptsByTargetID.get(targetID) ?? 0;
            if (recoveryAttempts >= 2) {
              const failure = desktopOperationFailurePresentation({
                code: 'ssh_runtime_status_unavailable',
                title: 'Runtime Recovery Incomplete',
                summary: 'Desktop completed Runtime recovery but still could not verify the Env App connection.',
                recoveryHint:
                  'Refresh the Runtime status, then retry Open. If the Runtime remains unavailable, update it again from this Environment card.',
                targetLabel: label,
              });
              const result = launcherActionFailure('runtime_not_ready', 'environment', failure.summary, {
                environmentID,
                shouldRefreshSnapshot: true,
                failure,
              });
              launcherOperations.finish(operationKey, 'failed', {
                phase: 'failed',
                title: 'Runtime recovery incomplete',
                detail: failure.summary,
                next_actions: openConnectionFailureNextActions(operationKey, environmentID, {
                  includeUpdateRuntime: true,
                  failureCode: failure.code,
                  desktopUpdateAvailable: desktopUpdateHandoffAvailable(preferences, environmentID),
                  retryAction: request,
                }),
                failure,
              });
              managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(targetID);
              return {
                ...result,
                operation_key: operationKey,
              };
            }
            managedEnvironmentOpenRecoveryAttemptsByTargetID.set(targetID, recoveryAttempts + 1);
            updateOpenConnectionOperation(operationKey, {
              hostAccess,
              placement,
              phase: 'ensuring_runtime_ready',
              environmentID,
              environmentLabel: label,
              targetID,
              targetLabel: label,
              title: 'Preparing Runtime',
              detail:
                'Desktop is selecting and completing the safe Runtime recovery needed before opening this environment.',
            });
            const recoveryRequest = {
              ...request,
              kind: 'start_environment_runtime' as const,
              environment_id: environmentID,
              label,
            };
            connectionBudget.dispose();
            const lifecycleResult = await runEnvironmentRuntimeLifecycleFromLauncher(recoveryRequest, {
              openRecovery: {
                operationKey,
                confirmationContinuation: async () => {
                  const continued = await openRuntimePlacementBridgeFromLauncher(request);
                  return (
                    continued ??
                    launcherActionFailure(
                      'runtime_not_ready',
                      'environment',
                      'Desktop could not continue opening this Runtime target after confirmation.',
                      { environmentID, shouldRefreshSnapshot: true },
                    )
                  );
                },
              },
            });
            if (!lifecycleResult.ok) {
              if (lifecycleResult.code === 'confirmation_required') {
                return lifecycleResult;
              }
              const failure =
                lifecycleResult.failure ??
                desktopOperationFailurePresentation({
                  code: 'operation_failed',
                  title: 'Runtime Recovery Failed',
                  summary: lifecycleResult.message,
                  recoveryHint: 'Retry the Runtime recovery, or refresh status if the target changed outside Desktop.',
                  targetLabel: label,
                });
              launcherOperations.finish(operationKey, signal?.aborted ? 'canceled' : 'failed', {
                phase: signal?.aborted ? 'canceled' : 'failed',
                title: signal?.aborted ? 'Open canceled' : 'Runtime recovery failed',
                detail: signal?.aborted ? 'Desktop canceled this Open request.' : failure.summary,
                ...(signal?.aborted
                  ? {}
                  : {
                      next_actions: openConnectionFailureNextActions(operationKey, environmentID, {
                        includeUpdateRuntime: true,
                        failureCode: failure.code,
                        desktopUpdateAvailable: desktopUpdateHandoffAvailable(preferences, environmentID),
                        retryAction: request,
                      }),
                      failure,
                    }),
              });
              managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(targetID);
              return {
                ...lifecycleResult,
                operation_key: operationKey,
              };
            }
            connectionBudget = createRuntimeOpenConnectionBudget(signal);
            // This Open request intentionally advanced the lifecycle
            await connectionBudget.wait(refreshWelcomeRuntimeHealthForEnvironment(environmentID));
            readyRecord = savedRuntimePlacementReadyRecord(targetID, environmentID, label, hostAccess, placement);
            if (!readyRecord) {
              throw new GatewayClientError(
                'RUNTIME_RECOVERY_NOT_READY',
                'Runtime recovery completed, but Desktop could not verify the Runtime connection. Refresh status and retry Open.',
              );
            }
          }
        }
        placement = readyRecord!.placement;
        const sshPassword = savedRuntimePlacementSSHPassword(
          preferences,
          hostAccess,
          placement,
          targetID,
          environmentID,
          request.ssh_password,
        );
        updateOpenConnectionOperation(operationKey, {
          hostAccess,
          placement,
          phase: 'opening_bridge_proxy',
          environmentID,
          environmentLabel: label,
          targetID,
          targetLabel: label,
          title: 'Opening bridge proxy',
          detail: 'Desktop is opening the loopback Desktop bridge for this runtime.',
        });
        const bridgeProxyStartedAtUnixMS = Date.now();
        let bridgeStartupRetryAttempt = 0;
        let cachedPreflightRefreshAttempted = false;
        for (;;) {
          try {
            bridgeLease = await acquireRuntimePlacementBridgeForReadyRecord(readyRecord!, operationKey, connectionBudget.signal, sshPassword);
            bridgeSession = bridgeLease.record.session;
            break;
          } catch (error) {
            connectionBudget.signal.throwIfAborted();
            if (
              (reusedFreshRuntimePreflight || tryKnownBridge) &&
              !cachedPreflightRefreshAttempted &&
              hostAccess.kind === 'ssh_host' &&
              runtimeBridgeStartCanRecover(error)
            ) {
              cachedPreflightRefreshAttempted = true;
              runtimeProbeCacheDecision = 'fresh_health_retry_refreshed';
              const retryProbeStartedAtUnixMS = Date.now();
              await connectionBudget.wait(refreshWelcomeRuntimeHealthForEnvironment(environmentID));
              runtimeProbeDurationMS = (runtimeProbeDurationMS ?? 0) + (Date.now() - retryProbeStartedAtUnixMS);
              const refreshedReadyRecord = savedRuntimePlacementReadyRecord(
                targetID,
                environmentID,
                label,
                hostAccess,
                placement,
              );
              if (refreshedReadyRecord) {
                readyRecord = refreshedReadyRecord;
                placement = refreshedReadyRecord.placement;
                continue;
              }
            }
            const bridgeCanRetryDuringStartup =
              hostAccess.kind === 'ssh_host' &&
              runtimeBridgeStartCanRecover(error) &&
              bridgeStartupRetryAttempt < MANAGED_ENVIRONMENT_OPEN_BRIDGE_START_RETRY_DELAYS_MS.length;
            if (bridgeCanRetryDuringStartup) {
              const delayMS = MANAGED_ENVIRONMENT_OPEN_BRIDGE_START_RETRY_DELAYS_MS[bridgeStartupRetryAttempt];
              bridgeStartupRetryAttempt += 1;
              updateOpenConnectionOperation(operationKey, {
                hostAccess,
                placement,
                phase: 'opening_bridge_proxy',
                environmentID,
                environmentLabel: label,
                targetID,
                targetLabel: label,
                title: 'Waiting for Runtime',
                detail: 'Desktop is restoring the connection to the same Runtime.',
              });
              await new Promise<void>((resolve, reject) => {
                connectionBudget.signal.throwIfAborted();
                const timer = setTimeout(() => {
                  connectionBudget.signal.removeEventListener('abort', onAbort);
                  resolve();
                }, delayMS);
                const onAbort = () => {
                  clearTimeout(timer);
                  connectionBudget.signal.removeEventListener('abort', onAbort);
                  reject(connectionBudget.signal.reason ?? new DOMException('Open canceled.', 'AbortError'));
                };
                connectionBudget.signal.addEventListener('abort', onAbort, { once: true });
              });
              continue;
            }
            // A transport failure is not evidence that the Runtime stopped.
            throw error;
          }
        }
        bridgeProxyDurationMS = Date.now() - bridgeProxyStartedAtUnixMS;
        let readiness: Awaited<ReturnType<typeof probeLocalRuntimeBridgeStartup>>;
        for (;;) {
          updateOpenConnectionOperation(operationKey, {
            hostAccess,
            placement,
            phase: 'checking_env_app_readiness',
            environmentID,
            environmentLabel: label,
            targetID,
            targetLabel: label,
            title: 'Checking app readiness',
            detail:
              'Desktop is validating Runtime health, Env App HTML, static assets, and protocol readiness through the bridge.',
          });
          readiness = await probeLocalRuntimeBridgeStartup(bridgeSession.startup, {
            timeoutMs: DESKTOP_RUNTIME_PROBE_TIMEOUT_MS,
            signal: connectionBudget.signal,
            shellCacheScope: targetID,
          });
          if (readiness.ok) {
            break;
          }

          const readinessFailure = desktopFailureForRuntimePlacementBridgeReadiness(
            readiness.failure,
            bridgeSession.startup,
            label,
          );
          const recoveryAttempts = managedEnvironmentOpenRecoveryAttemptsByTargetID.get(targetID) ?? 0;
          if (recoveryAttempts >= 2 || !runtimeServiceNeedsRuntimeUpdate(bridgeSession.startup.runtime_service)) {
            throw new DesktopOperationFailureError(readinessFailure);
          }
          managedEnvironmentOpenRecoveryAttemptsByTargetID.set(targetID, recoveryAttempts + 1);
          const requiredOperation: ManagedRuntimeLifecycleOperation = 'update_runtime';
          await bridgeLease?.release();
          bridgeLease = undefined;
          bridgeSession = null;
          updateOpenConnectionOperation(operationKey, {
            hostAccess,
            placement,
            phase: 'ensuring_runtime_ready',
            environmentID,
            environmentLabel: label,
            targetID,
            targetLabel: label,
            title: 'Updating Runtime',
            detail: 'Desktop is repairing or updating the Runtime before retrying Open.',
          });
          connectionBudget.dispose();
          const lifecycleResult = await runEnvironmentRuntimeLifecycleFromLauncher(
            {
              ...request,
              kind: 'update_environment_runtime' as const,
              environment_id: environmentID,
              label,
            },
            {
              openRecovery: {
                operationKey,
                requiredOperation,
                confirmationContinuation: async () => {
                  const continued = await openRuntimePlacementBridgeFromLauncher(request);
                  return (
                    continued ??
                    launcherActionFailure(
                      'runtime_not_ready',
                      'environment',
                      'Desktop could not continue opening this Runtime target after confirmation.',
                      { environmentID, shouldRefreshSnapshot: true },
                    )
                  );
                },
              },
            },
          );
          if (!lifecycleResult.ok) {
            if (lifecycleResult.code === 'confirmation_required') {
              return lifecycleResult;
            }
            throw new DesktopOperationFailureError(lifecycleResult.failure ?? readinessFailure);
          }
          connectionBudget = createRuntimeOpenConnectionBudget(signal);
          await connectionBudget.wait(refreshWelcomeRuntimeHealthForEnvironment(environmentID));
          readyRecord = savedRuntimePlacementReadyRecord(targetID, environmentID, label, hostAccess, placement);
          if (!readyRecord) {
            throw new DesktopOperationFailureError(
              desktopOperationFailurePresentation({
                code: 'ssh_runtime_status_unavailable',
                title: 'Runtime Recovery Incomplete',
                summary: 'Runtime recovery completed, but Desktop could not verify the Runtime connection.',
                recoveryHint: 'Try the operation again, or refresh status and update the Runtime.',
                targetLabel: label,
              }),
            );
          }
          placement = readyRecord.placement;
          const nextBridgeStartedAtUnixMS = Date.now();
          bridgeLease = await acquireRuntimePlacementBridgeForReadyRecord(readyRecord!, operationKey, connectionBudget.signal, sshPassword);
          bridgeSession = bridgeLease.record.session;
          bridgeProxyDurationMS = (bridgeProxyDurationMS ?? 0) + (Date.now() - nextBridgeStartedAtUnixMS);
        }
        record = runtimePlacementBridgeRegistry.updateIfCurrent(targetID, bridgeSession, current => ({
          ...current,
          startup: { ...current.startup, ...readiness.value,
            local_ui_url: current.startup.local_ui_url, local_ui_urls: current.startup.local_ui_urls,
            runtime_control: current.startup.runtime_control },
        }));
        if (!record) throw new Error('Runtime connection ended while opening the environment.');
      }
      if (!runtimeServiceIsOpenable(record.startup.runtime_service)) {
        throw launcherActionFailureForRuntimeNotOpenable(record.startup, { environmentID: record.environment_id, targetLabel: record.label });
      }
      connectionBudget.signal.throwIfAborted();
      connectionBudget.dispose();
      const desktopModelSourceStartedAtUnixMS = Date.now();
      await prepareDesktopModels(bridgeLease!);
      desktopModelSourceDurationMS = Date.now() - desktopModelSourceStartedAtUnixMS;
      updateOpenConnectionOperation(operationKey, {
        hostAccess: record.session.host_access,
        placement: record.session.placement,
        phase: 'opening_window',
        environmentID: record.environment_id,
        environmentLabel: record.label,
        targetID,
        targetLabel: record.label,
        title: 'Opening environment',
        detail: 'Desktop is opening the Env App window.',
      });
      const openTarget =
        record.session.host_access.kind === 'ssh_host'
          ? buildSSHDesktopTarget(
              sshDetailsFromRuntimePlacement(record.session.host_access, record.session.placement),
              {
                environmentID: record.environment_id,
                label: record.label,
                sessionKeyOverride: desktopSessionKeyFromRuntimeTargetID(targetID) as `ssh:${string}`,
              },
            )
          : record.session.host_access.kind === 'wsl_host'
            ? buildWSLDesktopTarget(record.session.host_access, targetID, record.label)
            : target;
      sessionRecord = await createSessionRecord(openTarget, record.startup, {
        runtimeTargetKey: runtimeLifecycleTargetKey(record.session.host_access, record.session.placement),
        runtimeHandle: record.runtime_handle,
        stealAppFocus: true,
        openStartedAtUnixMS,
        transportRecovery: record.session,
      });
      bridgeLease!.attachSession(sessionRecord.session_key);
      sessionRecord.bridge_lease = bridgeLease;
      console.info('[redeven:desktop-session] waiting for session readiness', {
        session_key: sessionRecord.session_key,
        target: sessionRecord.target.label,
        transport: sessionRecord.transport.kind,
      });
      await waitForSessionInitialLoad(sessionRecord);
      console.info('[redeven:desktop-session] session ready', {
        session_key: sessionRecord.session_key,
        target: sessionRecord.target.label,
        app_ready_state: sessionRecord.app_ready_state,
      });
    } catch (caught) {
      const error = !signal?.aborted && connectionBudget.signal.aborted ? connectionBudget.signal.reason : caught;
      console.warn('[redeven:desktop-session] environment open failed', {
        session_key: sessionRecord?.session_key ?? sessionKey,
        target: label,
        error: error instanceof Error ? compact(error.message) : compact(error),
      });
      await bridgeLease?.release();
      const failure = desktopFailureFromError(error, {
        code: 'environment_open_failed',
        title: 'Open Failed',
        summary: 'Desktop could not open this environment.',
        targetLabel: label,
      });
      launcherOperations.finish(operationKey, signal?.aborted ? 'canceled' : 'failed', {
        phase: signal?.aborted ? 'canceled' : 'failed',
        title: signal?.aborted ? 'Open canceled' : 'Open failed',
        detail: signal?.aborted ? 'Desktop canceled this open request.' : failure.summary,
        ...(signal?.aborted
          ? {}
          : {
              next_actions: openConnectionFailureNextActions(operationKey, environmentID, {
                ...runtimeOpenFailureRecoveryActions({ error, failure }),
                failureCode: failure.code,
                desktopUpdateAvailable: desktopUpdateHandoffAvailable(preferences, environmentID),
                retryAction: request,
              }),
            }),
        ...(signal?.aborted ? {} : { failure }),
      });
      scheduleLauncherOperationRemoval(operationKey);
      return {
        ...launcherActionFailureFromSessionOpenError(error, {
          environmentID,
        }),
        operation_key: operationKey,
      };
    } finally {
      connectionBudget.dispose();
    }
    resetLauncherIssueState();
    managedEnvironmentOpenRecoveryAttemptsByTargetID.delete(targetID);
    await mutateDesktopPreferences((current) =>
      markSavedRuntimeTargetUsed(current, {
        environment_id: record!.session.placement_target_id,
        host_access: record!.session.host_access,
        placement: record!.session.placement,
      }),
    );
    const completedOperation = launcherOperations.finish(operationKey, 'succeeded', {
      phase: 'open_ready',
      title: 'Environment open',
      detail: 'Desktop opened this environment.',
      open_progress: buildOpenConnectionProgress({
        hostAccess: record!.session.host_access,
        placement: record!.session.placement,
        phase: 'open_ready',
        environmentID: record!.environment_id,
        environmentLabel: record!.label,
        targetID,
        targetLabel: record!.label,
      }),
    });
    recordEnvironmentOpenTiming(sessionRecord!, completedOperation, {
      runtime_probe_duration_ms: runtimeProbeDurationMS,
      runtime_probe_cache_decision: runtimeProbeCacheDecision,
      bridge_proxy_duration_ms: bridgeProxyDurationMS,
      desktop_model_source_duration_ms: desktopModelSourceDurationMS,
    });
    scheduleLauncherOperationRemoval(operationKey);
    return launcherActionSuccess('opened_environment_window', {
      sessionKey: sessionRecord!.session_key,
    });
  };
  const openTask = runtimeLifecycleCoordinator
    .runOpen({
      target_key: lifecycleTargetKey,
      fingerprint: runtimeLifecycleFingerprint({
        operation: 'open',
        target_id: targetID,
        host_access: lifecycleHostAccess,
        placement: lifecyclePlacement,
      }),
      operation_key: `${targetID}:open`,
      execute: runOpenTask,
    })
    .catch((error): DesktopLauncherActionResult | null => {
      const activeIntent = runtimeLifecycleCoordinator.active(lifecycleTargetKey)?.intent;
      return (
        launcherActionFailureFromRuntimeLifecycleError(error, {
          scope: 'environment',
          environmentID: runtimeTargetEnvironmentIDFromRequest(request),
        }) ??
        launcherActionFailureFromRuntimeStartError(error, {
          environmentID: runtimeTargetEnvironmentIDFromRequest(request),
          operation: runtimeStartFailureOperationForIntent(activeIntent),
        })
      );
    })
    .finally(() => {
      if (openTaskRef.task && pendingRuntimePlacementOpenByTargetID.get(targetID) === openTaskRef.task) {
        pendingRuntimePlacementOpenByTargetID.delete(targetID);
      }
    });
  openTaskRef.task = openTask;
  pendingRuntimePlacementOpenByTargetID.set(targetID, openTask);
  return openTask;
}

type EnvironmentRuntimeLifecycleExecutionOptions = Readonly<{
  beforeExecution?: () => Promise<void>;
  openRecovery?: Readonly<{
    operationKey: string;
    confirmationContinuation: () => Promise<DesktopLauncherActionResult>;
    requiredOperation?: ManagedRuntimeLifecycleOperation;
  }>;
  presentationContext?: DesktopLauncherOperationSnapshot['presentation_context'];
}>;

function markRuntimeLifecyclePresentationContext(
  lifecycle: RuntimeLifecycleOperationSnapshot,
  presentationContext: NonNullable<DesktopLauncherOperationSnapshot['presentation_context']>,
): void {
  const operation = launcherOperations.get(lifecycle.operation_key);
  if (!operation || !launcherOperationIsActive(operation)) {
    return;
  }
  launcherOperations.updateCurrentAttempt(
    lifecycle.operation_key,
    {
      action: operation.action,
      started_at_unix_ms: operation.started_at_unix_ms,
    },
    { presentation_context: presentationContext },
  );
}

function retireSupersededEnvironmentOperations(
  affectedEnvironmentIDs: readonly string[],
  currentOperationKey: string,
): void {
  for (const operationKey of supersededEnvironmentOperationKeys(
    launcherOperations.operations(),
    affectedEnvironmentIDs,
    currentOperationKey,
  )) {
    removeLauncherOperation(operationKey);
  }
}

async function executeDirectManagedEnvironmentLifecycle(
  input: Readonly<{
    request: Extract<
      DesktopLauncherActionRequest,
      Readonly<{
        kind:
          | 'start_environment_runtime'
          | 'restart_environment_runtime'
          | 'update_environment_runtime'
          | 'stop_environment_runtime';
      }>
    >;
    environment_id: string;
    label: string;
    host_access: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    operation: 'start' | 'stop' | 'restart' | 'update';
    operation_key: string;
    operation_owner: 'runtime_lifecycle' | 'open';
    lifecycle_signal: AbortSignal;
  }>,
): Promise<DesktopLauncherActionResult> {
  const targetID = desktopRuntimeTargetID(input.host_access, input.placement, input.environment_id);
  const lifecycleSignal = input.lifecycle_signal;
  const lifecycleTargetKey = runtimeLifecycleTargetKey(input.host_access, input.placement);
  let sessionsReleased = false;
  const existingOperation = launcherOperations.get(input.operation_key);
  if (!existingOperation) {
    throw new Error('Runtime lifecycle operation was not created before execution.');
  }
  const operation = existingOperation;
  const owner = {
    action: operation.action,
    started_at_unix_ms: operation.started_at_unix_ms,
  };
  try {
    _initializeRuntimeLifecycleOperation(input.operation_key, operation, {
      hostAccess: input.host_access,
      placement: input.placement,
      lifecycleOperation: input.operation,
      targetID,
      targetLabel: input.label,
      detail: 'Desktop is checking the registered direct Runtime target.',
    });
    const updateProgress = (
      phase: DesktopRuntimeLifecyclePhase,
      title: string,
      detail: string,
      planPatch?: RuntimeLifecyclePlanPatch,
      tasks?: readonly DesktopComponentTaskProgress[],
    ): void => {
      updateRuntimeLifecycleOperation(input.operation_key, owner, {
        hostAccess: input.host_access,
        placement: input.placement,
        operation: input.operation,
        phase,
        targetID,
        targetLabel: input.label,
        title,
        detail,
        planPatch,
        tasks,
      });
    };
    const reportContainerProgress = runtimePackageProgressReporter<RuntimePlacementProgress>({
      strategy: 'desktop_upload',
      mapPhase: runtimeLifecyclePhaseFromPlacement,
      runtimeReadyPhase: 'runtime_package_ready',
      runtimeTaskPhase: (phase) => (phase === 'preparing_runtime_package' ? 'preparing' : null),
      update: updateProgress,
    });
    const reportSSHProgress = runtimePackageProgressReporter<DesktopSSHRuntimeProgress>({
      strategy:
        input.host_access.kind === 'ssh_host' &&
        sshDetailsFromRuntimePlacement(input.host_access, input.placement).bootstrap_strategy === 'remote_install'
          ? 'remote_install'
          : 'desktop_upload',
      mapPhase: sshRuntimeLifecyclePhase,
      runtimeReadyPhase: 'ssh_runtime_package_ready',
      runtimeTaskPhase: (phase) => {
        switch (phase) {
          case 'ssh_preparing_upload':
          case 'ssh_creating_upload_dir':
            return 'preparing';
          case 'ssh_installing_upload':
            return 'verifying';
          default:
            return null;
        }
      },
      update: updateProgress,
    });
    const preferences = await loadDesktopPreferencesCached();
    const lifecycleSSHPassword = typeof input.request.ssh_password === 'string'
      ? input.request.ssh_password
      : savedRuntimePlacementSSHPassword(preferences, input.host_access, input.placement, targetID, input.environment_id) || undefined;
    if (input.operation === 'restart') {
      const access = input.host_access.kind === 'local_host' && input.placement.kind === 'host_process'
        ? localEnvironmentAccess(preferences.local_environment)
        : parseRuntimeAccessSettings(await runManagedRuntimeAuthority(input.environment_id, ['access', 'get'], undefined, lifecycleSSHPassword));
      await requireHTTPSCertificateBeforeRestart(access?.local_ui_protocol,
        (operation) => manageEnvironmentCertificate({ environment_id: input.environment_id, operation }, undefined, access?.local_ui_bind, lifecycleSSHPassword));
    }
    const closeOwnedSessions = async (): Promise<void> => {
      if (input.operation === 'start' || sessionsReleased) return;
      if (input.operation === 'restart') {
        await prepareRuntimeRestartWindows({
          targetKey: lifecycleTargetKey, environmentID: input.environment_id,
          hostAccess: input.host_access, placement: input.placement,
          operationKey: input.operation_key, signal: lifecycleSignal,
        });
      } else {
        await closeEnvironmentSessionsForRuntimeLifecycle({
          operation: input.operation,
          scope: { kind: 'runtime_target', target_key: lifecycleTargetKey },
          ...(input.operation_owner === 'open' ? { preserved_open_operation_key: input.operation_key } : {}),
        });
      }
      sessionsReleased = true;
      await clearRuntimePlacementTargetRecords(targetID);
    };
    if (input.operation === 'restart') {
      const stillRegistered = input.host_access.kind === 'local_host' && input.placement.kind === 'host_process'
        ? !!findLocalEnvironmentByID(preferences, input.environment_id)
        : preferences.saved_runtime_targets.some(target => target.id === input.environment_id
          && runtimeLifecycleTargetKey(target.host_access, target.placement) === lifecycleTargetKey);
      if (!stillRegistered) throw new Error('The registered Runtime target changed before restart.');
      await closeOwnedSessions();
    }

    if (input.host_access.kind === 'local_host' && input.placement.kind === 'host_process') {
      const environment = findLocalEnvironmentByID(preferences, input.environment_id);
      if (!environment) {
        throw new Error('The registered Local Environment is no longer available.');
      }
      if (input.operation === 'stop') {
        await closeOwnedSessions();
        await executeDirectRuntimeStop({
          operationKey: input.operation_key,
          owner,
          hostAccess: input.host_access,
          placement: input.placement,
          targetID,
          targetLabel: input.label,
          updateProgress,
          inspect: () =>
            inspectLocalManagedRuntimeProcesses({
              executablePath: bundledRuntimeExecutablePath(),
              runtimeRoot: input.placement.runtime_root,
              stateRoot: desktopRuntimePlacementStateRoot(input.placement),
              env: process.env,
            }),
          stop: (inventory) =>
            stopLocalManagedRuntimeProcesses({
              executablePath: bundledRuntimeExecutablePath(),
              runtimeRoot: input.placement.runtime_root,
              stateRoot: desktopRuntimePlacementStateRoot(input.placement),
              env: process.env,
              inventory,
              timeoutMs: 5_000,
            }),
        });
        clearLocalEnvironmentRuntimeRecord(environment);
      } else {
        const prepared = await prepareManagedEnvironmentRuntime({
          environment,
          signal: lifecycleSignal,
          local_ui_bind: compact(process.env.REDEVEN_DESKTOP_LOCAL_UI_BIND),
          force_runtime_update: input.operation === 'update',
          runtime_process_intent: input.operation,
          before_runtime_replacement: closeOwnedSessions,
          on_progress: (progress) =>
            updateProgress(runtimeLifecyclePhaseFromManagedRuntime(progress.phase), progress.title, progress.detail),
        });
        if (!prepared.ok) {
          throw new Error(prepared.issue.message);
        }
        updateLocalEnvironmentRuntimeRecord(
          environment,
          prepared.launch.managedRuntime.startup,
          desktopSessionRuntimeHandleFromManagedRuntime(prepared.launch.managedRuntime),
        );
      }
    } else if (input.placement.kind === 'container_process') {
      const preparedContainer = await prepareRuntimeContainerForLifecycle(
        input.host_access,
        input.placement,
        input.environment_id,
        {
          startIfNeeded: input.operation !== 'stop',
          sshPassword: lifecycleSSHPassword,
          signal: lifecycleSignal,
          onProgress: (phase, detail) => updateProgress(phase, 'Checking container', detail),
        },
      );
      if (input.operation === 'stop' && !preparedContainer.running) {
        await closeOwnedSessions();
        updateProgress(
          'discovering_runtime_instances',
          'Discovering Runtime processes',
          'The target container is stopped; Desktop is recording the empty Runtime inventory.',
        );
        markDirectRuntimeAlreadyStopped(
          {
            operationKey: input.operation_key,
            owner,
            hostAccess: input.host_access,
            placement: input.placement,
            targetID,
            targetLabel: input.label,
            updateProgress,
          },
          'The target container is already stopped; no Redeven Runtime process remains.',
        );
        await clearRuntimePlacementTargetRecords(targetID).catch(() => undefined);
      } else if (input.operation === 'stop') {
        await closeOwnedSessions();
        const executor = runtimeHostExecutor(
          input.host_access,
          input.environment_id,
          lifecycleSSHPassword || undefined,
        );
        try {
          const processArgs = {
            executor,
            placement: preparedContainer.placement as Extract<DesktopRuntimePlacement, { kind: 'container_process' }>,
            runtime_binary_path: 'redeven',
            signal: lifecycleSignal,
            on_progress: reportContainerProgress,
          };
          const processSession = await openContainerRuntimeProcessSession({
            ...processArgs,
            helper_binary_path: managedContainerRuntimeBinaryPath(preparedContainer.placement.runtime_root),
          });
          try {
            await executeDirectRuntimeStop({
              operationKey: input.operation_key,
              owner,
              hostAccess: input.host_access,
              placement: preparedContainer.placement,
              targetID,
              targetLabel: input.label,
              updateProgress,
              inspect: processSession.inspect,
              stop: processSession.stop,
            });
          } finally {
            await processSession.close();
          }
          runtimePlacementReadyByTargetID.delete(targetID);
        } finally {
          await executor.release();
        }
      } else {
        const ready = await ensureRuntimePlacementReady({
          host_access: input.host_access,
          placement: preparedContainer.placement,
          ssh_password: lifecycleSSHPassword,
          ssh_credential_scope: input.environment_id,
          ssh_transport_manager: desktopSSHTransportManager,
          runtime_release_tag: resolveSSHRuntimeReleaseTag(),
          release_base_url: PUBLIC_REDEVEN_RELEASE_BASE_URL,
          source_runtime_root: compact(process.env.REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT) || undefined,
          asset_cache_root: desktopRuntimePackageCacheRoot(),
          force_runtime_update: input.operation === 'update',
          runtime_process_intent: input.operation,
          signal: lifecycleSignal,
          before_runtime_replacement: closeOwnedSessions,
          on_progress: reportContainerProgress,
        });
        runtimePlacementReadyByTargetID.set(targetID, {
          runtime_key: targetID,
          environment_id: input.environment_id,
          label: input.label,
          target_id: runtimeConnectionTargetIDForSavedTarget(input.host_access, targetID),
          host_access: input.host_access,
          placement: ready.placement,
          runtime_pid: ready.startup?.pid,
          runtime_started_at_unix_ms: ready.startup?.started_at_unix_ms,
          runtime_service: ready.startup?.runtime_service,
        });
      }
    } else if (input.host_access.kind === 'wsl_host') {
      const executor = createWSLRuntimeHostExecutor(input.host_access);
      try {
        if (input.operation === 'stop') {
          await closeOwnedSessions();
          const probe = await probeManagedLinuxRuntime(
            executor,
            input.placement.runtime_root,
            resolveSSHRuntimeReleaseTag(),
            lifecycleSignal,
          );
          if (probe.status === 'missing_binary') {
            markDirectRuntimeAlreadyStopped(
              {
                operationKey: input.operation_key,
                owner,
                hostAccess: input.host_access,
                placement: input.placement,
                targetID,
                targetLabel: input.label,
                updateProgress,
              },
              'No Redeven Runtime is installed in this WSL Environment.',
            );
          } else {
            const processSession = openManagedLinuxRuntimeProcessSession({
              executor,
              runtime_root: input.placement.runtime_root,
              runtime_state_root: desktopRuntimePlacementStateRoot(input.placement),
              signal: lifecycleSignal,
            });
            await executeDirectRuntimeStop({
              operationKey: input.operation_key,
              owner,
              hostAccess: input.host_access,
              placement: input.placement,
              targetID,
              targetLabel: input.label,
              updateProgress,
              inspect: processSession.inspect,
              stop: processSession.stop,
            });
          }
          runtimePlacementReadyByTargetID.delete(targetID);
        } else {
          const ready = await ensureRuntimePlacementReady({
            host_access: input.host_access,
            placement: input.placement,
            runtime_release_tag: resolveSSHRuntimeReleaseTag(),
            release_base_url: PUBLIC_REDEVEN_RELEASE_BASE_URL,
            source_runtime_root: compact(process.env.REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT) || undefined,
            managed_runtime_archive_path: requireDesktopBundle().managed_wsl_archive_path,
            asset_cache_root: desktopRuntimePackageCacheRoot(),
            force_runtime_update: input.operation === 'update',
            runtime_process_intent: input.operation,
            signal: lifecycleSignal,
            before_runtime_replacement: closeOwnedSessions,
            on_progress: reportContainerProgress,
          });
          runtimePlacementReadyByTargetID.set(targetID, {
            runtime_key: targetID,
            environment_id: input.environment_id,
            label: input.label,
            target_id: runtimeConnectionTargetIDForSavedTarget(input.host_access, targetID),
            host_access: input.host_access,
            placement: ready.placement,
            runtime_pid: ready.startup?.pid,
            runtime_started_at_unix_ms: ready.startup?.started_at_unix_ms,
            runtime_service: ready.startup?.runtime_service,
          });
        }
      } finally {
        await executor.release();
      }
    } else {
      if (input.host_access.kind !== 'ssh_host') {
        throw new Error('The registered Runtime target has an unsupported host access mode.');
      }
      const sshDetails = sshDetailsFromRuntimePlacement(input.host_access, input.placement);
      const runtimeKey = sshDesktopSessionKey(sshDetails);
      const sshPassword = lifecycleSSHPassword;
      if (input.operation === 'stop') {
        await closeOwnedSessions();
        const inventoryArgs = {
          sshTransportManager: desktopSSHTransportManager,
          sshCredentialScope: input.environment_id,
          target: sshDetails,
          runtimeStateRoot: desktopRuntimePlacementStateRoot(input.placement),
          runtimeReleaseTag: resolveSSHRuntimeReleaseTag(),
          sshPassword,
          sourceRuntimeRoot: process.env.REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT,
          assetCacheRoot: desktopRuntimePackageCacheRoot(),
          tempRoot: app.getPath('temp'),
          signal: lifecycleSignal,
          onProgress: reportSSHProgress,
        };
        const processSession = await openManagedSSHRuntimeProcessSession({
          ...inventoryArgs,
          helperBinaryPath: 'managed',
        });
        try {
          await executeDirectRuntimeStop({
            operationKey: input.operation_key,
            owner,
            hostAccess: input.host_access,
            placement: input.placement,
            targetID,
            targetLabel: input.label,
            updateProgress,
            inspect: processSession.inspect,
            stop: processSession.stop,
          });
        } finally {
          await processSession.close();
        }
        clearSSHRuntimeReadyState(runtimeKey);
      } else {
        const ready = await ensureManagedSSHRuntimeReady({
          sshTransportManager: desktopSSHTransportManager,
          sshCredentialScope: input.environment_id,
          target: sshDetails,
          runtimeReleaseTag: resolveSSHRuntimeReleaseTag(),
          runtimeStateRoot: desktopRuntimePlacementStateRoot(input.placement),
          sshPassword,
          sourceRuntimeRoot: compact(process.env.REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT) || undefined,
          assetCacheRoot: desktopRuntimePackageCacheRoot(),
          forceRuntimeUpdate: input.operation === 'update',
          runtimeProcessIntent: input.operation,
          signal: lifecycleSignal,
          beforeRuntimeReplacement: closeOwnedSessions,
          onProgress: reportSSHProgress,
        });
        sshRuntimeReadyByKey.set(runtimeKey, {
          runtime_key: runtimeKey,
          environment_id: input.environment_id,
          label: input.label,
          details: sshDetails,
          startup: ready.startup,
        });
      }
    }
    if (input.operation !== 'stop') {
      updateProgress(
        'runtime_ready',
        'Verifying Runtime access',
        `Desktop is verifying the private bridge, Runtime Service, and Local UI on "${input.label}".`,
      );
      await verifyManagedRuntimeLifecycleAccess({
        targetID,
        environmentID: input.environment_id,
        label: input.label,
        hostAccess: input.host_access,
        placement: input.placement,
        sshPassword: lifecycleSSHPassword || undefined,
        signal: lifecycleSignal,
      });
    }
    if (input.operation === 'restart') {
      const restored = await Promise.allSettled([...runtimeRestartWindows.values()]
        .filter(pending => pending.targetKey === lifecycleTargetKey && pending.operationKey === input.operation_key)
        .map(pending => restoreRuntimeRestartWindow(pending, lifecycleSignal)));
      const failed = restored.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    }
    await refreshWelcomeRuntimeHealthForEnvironment(input.environment_id, {
      force: true,
    }).catch(() => undefined);
    const phase =
      input.operation === 'stop'
        ? 'runtime_stopped'
        : input.operation === 'update'
          ? 'runtime_updated'
          : input.operation === 'restart'
            ? 'runtime_restarted'
            : 'runtime_started';
    const completedLifecycleProgress = completeRuntimeLifecycleWorkflowProgress(input.operation_key, owner, {
      hostAccess: input.host_access,
      placement: input.placement,
      operation: input.operation,
      phase:
        input.operation === 'stop'
          ? 'runtime_stopped'
          : input.operation === 'update'
            ? 'runtime_up_to_date'
            : 'runtime_ready',
      targetID,
      targetLabel: input.label,
      detail: 'Desktop verified the direct Runtime target.',
    });
    const completedPresentation = {
      phase,
      title: input.operation === 'stop' ? 'Runtime stopped' : 'Runtime ready',
      detail: `Desktop ${input.operation === 'stop' ? 'stopped' : input.operation === 'update' ? 'updated' : input.operation === 'restart' ? 'restarted' : 'started'} the Runtime through the direct target channel.`,
      active_progress_surface: 'runtime_lifecycle',
      lifecycle_progress: completedLifecycleProgress,
    } as const;
    if (input.operation_owner === 'runtime_lifecycle') {
      launcherOperations.finishCurrentAttempt(input.operation_key, owner, 'succeeded', completedPresentation);
      scheduleCurrentLauncherOperationRemoval(input.operation_key, owner);
    } else {
      launcherOperations.updateCurrentAttempt(input.operation_key, owner, {
        ...completedPresentation,
        status: 'running',
      });
    }
    retireSupersededEnvironmentOperations([input.environment_id], input.operation_key);
    await clearReinstallTargetRequiredForEnvironment(input.environment_id).catch(() => undefined);
    resetLauncherIssueState();
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess(
      input.operation === 'stop'
        ? 'stopped_environment_runtime'
        : input.operation === 'update'
          ? 'updated_environment_runtime'
          : input.operation === 'restart'
            ? 'restarted_environment_runtime'
            : 'started_environment_runtime',
    );
  } catch (error) {
    for (const pending of runtimeRestartWindows.values()) {
      if (pending.targetKey !== lifecycleTargetKey || pending.operationKey !== input.operation_key || !pending.detached) continue;
      await finalizeSessionClosure(pending.previous.session_key, { preserveRoot: true });
      await showRuntimeRestartStatus(pending, 'failed');
    }
    const failure = desktopFailureFromError(error, {
      code: 'operation_failed',
      title: 'Environment Runtime Action Failed',
      summary: error instanceof Error ? error.message : String(error),
      targetLabel: input.label,
    });
    if (failure.code === 'reinstall_required') {
      await markReinstallTargetRequired(input.environment_id, {
        gatewayID: '',
        reason: failure.detail ?? failure.summary,
      }).catch((markerError) => {
        console.warn(
          `[redeven:runtime-lifecycle] Could not persist reinstall-required state: ${markerError instanceof Error ? markerError.message : String(markerError)}`,
        );
      });
    }
    const failurePresentation = {
      phase: lifecycleSignal.aborted ? 'canceled' : 'failed',
      title: lifecycleSignal.aborted ? 'Runtime action canceled' : failure.title,
      detail: lifecycleSignal.aborted ? 'Desktop canceled this Runtime operation.' : failure.summary,
      active_progress_surface: 'runtime_lifecycle',
      ...(lifecycleSignal.aborted
        ? {}
        : {
            lifecycle_progress: runtimeLifecycleWorkflowFailure(input.operation_key, owner, {
              hostAccess: input.host_access,
              placement: input.placement,
              operation: input.operation,
              targetID,
              targetLabel: input.label,
              error,
              fallback: failure,
            }).lifecycle_progress,
          }),
      ...(lifecycleSignal.aborted ? {} : { failure }),
      ...(lifecycleSignal.aborted || failure.code !== 'reinstall_required'
        ? {}
        : { next_actions: runtimeStateIncompatibleNextActions(input.operation_key, input.environment_id) }),
    } as const;
    if (input.operation_owner === 'runtime_lifecycle') {
      launcherOperations.finishCurrentAttempt(
        input.operation_key,
        owner,
        lifecycleSignal.aborted ? 'canceled' : 'failed',
        failurePresentation,
      );
    } else {
      launcherOperations.updateCurrentAttempt(input.operation_key, owner, {
        ...failurePresentation,
        status: lifecycleSignal.aborted ? 'canceling' : 'running',
      });
    }
    return launcherActionFailure('runtime_start_failed', 'environment', failure.summary, {
      environmentID: input.environment_id,
      operationKey: input.operation_key,
      failure,
      shouldRefreshSnapshot: true,
    });
  }
}

async function runEnvironmentRuntimeLifecycleFromLauncher(
  request: Extract<
    DesktopLauncherActionRequest,
    Readonly<{
      kind:
        | 'start_environment_runtime'
        | 'restart_environment_runtime'
        | 'update_environment_runtime'
        | 'stop_environment_runtime';
    }>
  >,
  options: EnvironmentRuntimeLifecycleExecutionOptions = {},
): Promise<DesktopLauncherActionResult> {
  const environmentID = runtimeTargetEnvironmentIDFromRequest(request);
  const label = runtimeTargetLabelFromRequest(request);
  if ('external_local_ui_url' in request && compact(request.external_local_ui_url) !== '') {
    return launcherActionFailure(
      'action_invalid',
      'environment',
      'URL connections open directly and do not support lifecycle actions.',
      { environmentID },
    );
  }
  const recoveryBlock = await reinstallRecoveryBlockForEnvironment(environmentID, label);
  if (recoveryBlock) {
    return recoveryBlock;
  }
  const preferences = await loadDesktopPreferencesCached();
  const { hostAccess, placement } = authoritativeRuntimeTargetFromRequest(preferences, environmentID, request);
  const requestedOperation: ManagedRuntimeLifecycleOperation =
    request.kind === 'start_environment_runtime'
      ? 'start'
      : request.kind === 'stop_environment_runtime'
        ? 'stop'
        : request.kind === 'restart_environment_runtime'
          ? 'restart'
          : 'update_runtime';
  const coordinatorIntent = requestedOperation === 'update_runtime' ? 'update' : requestedOperation;
  const coordinatorTargetKey = runtimeLifecycleTargetKey(hostAccess, placement);
  const coordinatorFingerprint = runtimeLifecycleFingerprint({
    host_access: hostAccess,
    placement,
    operation: coordinatorIntent,
  });
  const operationKey =
    options.openRecovery?.operationKey ?? (compact(request.operation_key) || `${environmentID}:${requestedOperation}`);
  const targetID = desktopRuntimeTargetID(hostAccess, placement, environmentID);
  const executeAcceptedOperation = async (lifecycleSignal: AbortSignal): Promise<DesktopLauncherActionResult> => {
    await options.beforeExecution?.();
    lifecycleSignal.throwIfAborted();
    if (requestedOperation !== 'start') await browserPackages.cancelEnvironment(environmentID);
    launcherOperations.create({
      operation_key: operationKey,
      action: request.kind,
      subject_kind: 'runtime_target',
      subject_id: targetID,
      environment_id: environmentID,
      environment_label: label,
      phase:
        hostAccess.kind === 'ssh_host' || hostAccess.kind === 'wsl_host'
          ? 'checking_host'
          : 'checking_existing_runtime',
      title:
        requestedOperation === 'stop'
          ? 'Stopping Runtime'
          : requestedOperation === 'update_runtime'
            ? 'Updating Runtime'
            : requestedOperation === 'restart'
              ? 'Restarting Runtime'
              : 'Starting Runtime',
      title_key: runtimeLifecycleTitleKey(
        requestedOperation === 'update_runtime' ? 'update_runtime' : requestedOperation,
      ),
      detail: 'Desktop is checking the registered direct Runtime target.',
      active_progress_surface: 'runtime_lifecycle',
      ...(options.presentationContext ? { presentation_context: options.presentationContext } : {}),
      cancelable: requestedOperation !== 'stop',
      started_at_unix_ms: request.operation_started_at_unix_ms,
    });
    retireSupersededEnvironmentOperations([environmentID], operationKey);
    return executeDirectManagedEnvironmentLifecycle({
      request,
      environment_id: environmentID,
      label,
      host_access: hostAccess,
      placement,
      operation: coordinatorIntent,
      operation_key: operationKey,
      operation_owner: 'runtime_lifecycle',
      lifecycle_signal: lifecycleSignal,
    });
  };

  if (options.openRecovery) {
    const openOwner = runtimeLifecycleCoordinator.active(coordinatorTargetKey);
    const openSignal = launcherOperations.operationSignal(operationKey);
    if (openOwner?.intent !== 'open' || openOwner.operation_key !== operationKey || !openSignal) {
      throw new Error('Open Runtime recovery requires the current Open operation to own this target.');
    }
    return executeDirectManagedEnvironmentLifecycle({
      request,
      environment_id: environmentID,
      label,
      host_access: hostAccess,
      placement,
      operation: coordinatorIntent,
      operation_key: operationKey,
      operation_owner: 'open',
      lifecycle_signal: openSignal,
    });
  }

  if (options.presentationContext) {
    const activeLifecycle = runtimeLifecycleCoordinator.active(coordinatorTargetKey);
    if (
      activeLifecycle?.intent === coordinatorIntent
      && activeLifecycle.fingerprint === coordinatorFingerprint
    ) {
      markRuntimeLifecyclePresentationContext(activeLifecycle, options.presentationContext);
    }
  }

  try {
    return await runtimeLifecycleCoordinator.run({
      target_key: coordinatorTargetKey,
      intent: coordinatorIntent,
      fingerprint: coordinatorFingerprint,
      operation_key: operationKey,
      execute: executeAcceptedOperation,
    });
  } catch (error) {
    const conflict = launcherActionFailureFromRuntimeLifecycleError(error, {
      scope: 'environment',
      environmentID,
    });
    if (conflict) {
      return conflict;
    }
    throw error;
  }
}

async function startEnvironmentRuntimeFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'start_environment_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  return runEnvironmentRuntimeLifecycleFromLauncher(request);
}

async function updateEnvironmentRuntimeFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'update_environment_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  return runEnvironmentRuntimeLifecycleFromLauncher({
    ...request,
    kind: 'update_environment_runtime',
    force_runtime_update: true,
  });
}

async function restartEnvironmentRuntimeFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'restart_environment_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  return runEnvironmentRuntimeLifecycleFromLauncher({
    ...request,
    kind: 'restart_environment_runtime',
    force_runtime_update: false,
  });
}

async function manageDesktopUpdateFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'manage_desktop_update' }>>,
): Promise<DesktopLauncherActionResult> {
  const preferences = await loadDesktopPreferencesCached();
  const environment = findLocalEnvironmentByID(preferences, request.environment_id);
  if (!environment) {
    if (findCloudEnvironmentByID(preferences, request.environment_id)) {
      return launcherActionFailure(
        'action_invalid',
        'environment',
        'Provider Environment cards do not manage Desktop-bundled runtime updates. Use the Local runtime card on the host device.',
        {
          environmentID: request.environment_id,
        },
      );
    }
    return launcherActionFailure(
      'environment_missing',
      'environment',
      'This environment is no longer available.',
      {
        environmentID: request.environment_id,
        shouldRefreshSnapshot: true,
      },
    );
  }
  await showDesktopUpdateHandoffDialog();
  return launcherActionSuccess('opened_desktop_update_handoff');
}

async function connectProviderRuntimeFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'connect_cloud_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  if (explicitCloudLinkTargets.has(request.runtime_target_id)) {
    return launcherActionFailure('cloud_link_failed', 'environment', 'A Cloud connection action is already in progress.');
  }
  explicitCloudLinkTargets.add(request.runtime_target_id);
  cloudLinkIntentVersions.set(request.runtime_target_id, (cloudLinkIntentVersions.get(request.runtime_target_id) ?? 0) + 1);
  try {
    return await connectProviderRuntimeOperation(request);
  } catch (error) {
    return launcherActionFailureFromCloudLinkError(error, { environmentID: request.provider_environment_id });
  }
  finally { explicitCloudLinkTargets.delete(request.runtime_target_id); }
}

async function connectProviderRuntimeOperation(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'connect_cloud_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  const intentVersion = cloudLinkIntentVersions.get(request.runtime_target_id) ?? 0;
  const preferences = await loadDesktopPreferencesCached();
  const environment = findCloudEnvironmentByID(preferences, request.provider_environment_id);
  if (!environment) {
    return launcherActionFailure(
      'environment_missing',
      'environment',
      'This provider environment is no longer available.',
      {
        environmentID: request.provider_environment_id,
        shouldRefreshSnapshot: true,
      },
    );
  }

  let runtimeTarget: RuntimeManagementTargetRecord | null;
  try {
    runtimeTarget = await resolveRuntimeManagementTarget(preferences, request.runtime_target_id);

  } catch (error) {
    return launcherActionFailureFromSessionOpenError(error, providerEnvironmentFailureContext(environment));
  }
  if (!runtimeTarget) {
    return launcherActionFailure(
      'runtime_not_started',
      'environment',
      'Start this runtime from its Local or SSH card before connecting it to a provider.',
      providerEnvironmentFailureContext(environment),
    );
  }
  try {
  const runtimeRecord = runtimeTarget.record;
  if (!runtimeRecord) {
    return launcherActionFailure(
      'runtime_not_started',
      'environment',
      'Start this runtime first, then connect it to this provider Environment.',
      providerEnvironmentFailureContext(environment),
    );
  }
  if (runtimeRecord.startup.runtime_control) {
    const observed = await getCloudLinkStatus(runtimeRecord.startup.runtime_control);
    updateProviderRuntimeTargetStartup(runtimeTarget, { runtime_service: observed.runtime_service });
  }
  const currentBinding = runtimeServiceCloudLinkBinding(runtimeRecord.startup.runtime_service);
  if (currentBinding.state === 'linked' && !localRuntimeMatchesProvider(runtimeRecord.startup, environment)) {
    return runtimeTargetProviderBindingFailure(environment, runtimeTarget.label, runtimeRecord.startup);
  }
  const occupyingRuntime = await providerEnvironmentOccupyingRuntime(preferences, environment, runtimeTarget.id);
  if (occupyingRuntime) {
    return providerEnvironmentOccupiedFailure(environment, occupyingRuntime.label);
  }
  const providerRoute = controlPlaneRouteSnapshot(
    preferences,
    environment.cloud_origin,
    environment.cloud_id,
    environment.env_public_id,
  );
  if (
    providerRoute.environment?.runtime_health?.runtime_status === 'online'
    && !localRuntimeMatchesProvider(runtimeRecord.startup, environment)
  ) {
    return providerEnvironmentOccupiedFailure(environment, '');
  }
  if (!runtimeServiceSupportsCloudLink(runtimeRecord.startup.runtime_service)) {
    return launcherActionFailure(
      'cloud_link_failed',
      'environment',
      `${runtimeTarget.label} does not support provider linking. Restart it from its runtime card with the current Desktop runtime, then connect again.`,
      providerEnvironmentFailureContext(environment),
    );
  }
  const runtimeControl = runtimeRecord.startup.runtime_control;
  if (!runtimeControl) {
    return launcherActionFailure(
      'cloud_link_failed',
      'environment',
      `${runtimeTarget.label} does not expose Desktop runtime-control. Restart it from its runtime card, then connect again.`,
      providerEnvironmentFailureContext(environment),
    );
  }
  const accountKey = desktopControlPlaneKey(environment.cloud_origin, environment.cloud_id);
  const accountGeneration = launcherOperations.currentSubjectGeneration('control_plane', accountKey);
  const isCurrent = () => launcherOperations.currentSubjectGeneration('control_plane', accountKey) === accountGeneration
    && (cloudLinkIntentVersions.get(request.runtime_target_id) ?? 0) === intentVersion
    && runtimeManagementTargetIsCurrent(runtimeTarget);
  try {
    if (!isCurrent()) throw new RuntimeControlError('CLOUD_LINK_BINDING_CHANGED', 'The saved connection changed.');
    const target = await resolveProviderDesktopSessionTarget(preferences, environment);
    const authorized = await ensureControlPlaneAccessToken(target.preferences, target.controlPlane);
    const accessPoint = providerAccessPointForEnvironment(authorized.controlPlane, environment);
    const runtimeLink = await requestCloudRuntimeLinkAuthorization(
      authorized.controlPlane.cloud,
      accessPoint,
      authorized.accessToken,
      environment.env_public_id,
    );
    if (!isCurrent()) throw new RuntimeControlError('CLOUD_LINK_BINDING_CHANGED', 'The saved connection changed.');
    const linked = await connectCloudLink(runtimeControl, {
      cloud_origin: authorized.controlPlane.cloud.cloud_origin,
      cloud_id: authorized.controlPlane.cloud.cloud_id,
      env_public_id: environment.env_public_id,
      runtime_link_ticket: runtimeLink.runtime_link_ticket,
      renew_current_binding: currentBinding.state === 'linked',
      expected_current_binding: currentBinding.state === 'linked'
        ? {
            cloud_origin: currentBinding.cloud_origin,
            cloud_id: currentBinding.cloud_id,
            env_public_id: currentBinding.env_public_id,
            access_point_origin: currentBinding.access_point_origin,
            binding_generation: currentBinding.binding_generation,
          }
        : undefined,
    });
    if (!isCurrent()) throw new RuntimeControlError('CLOUD_LINK_BINDING_CHANGED', 'The saved connection changed.');
    updateProviderRuntimeTargetStartup(runtimeTarget, {
      cloud_origin: linked.binding.cloud_origin,
      access_point_origin: linked.binding.access_point_origin,
      cloud_id: linked.binding.cloud_id,
      env_public_id: linked.binding.env_public_id,
      effective_run_mode: linked.runtime_service.effective_run_mode,
      remote_enabled: linked.runtime_service.remote_enabled,
      runtime_service: linked.runtime_service,
    });
    await mutateDesktopPreferences((current) => !isCurrent() ? current : runtimeTarget.kind === 'local_environment'
      ? persistLocalEnvironmentProviderBinding(rememberCloudEnvironmentUse(current, environment.id), environment)
      : rememberCloudEnvironmentUse(current, environment.id));
    await syncLinkedProviderRuntimeHealthFromService(linked.runtime_service);
    resetLauncherIssueState();
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess('connected_provider_runtime');
  } catch (error) {
    return thrownLauncherActionFailure(error)
      ?? launcherActionFailureFromProviderAuthError(error, providerEnvironmentFailureContext(environment))
      ?? launcherActionFailureFromCloudLinkError(error, providerEnvironmentFailureContext(environment));
  }
  } finally { await runtimeTarget.bridge_lease?.release(); }
}

async function disconnectProviderRuntimeFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'disconnect_cloud_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  if (explicitCloudLinkTargets.has(request.runtime_target_id)) {
    return launcherActionFailure('cloud_link_failed', 'environment', 'A Cloud connection action is already in progress.');
  }
  explicitCloudLinkTargets.add(request.runtime_target_id);
  cloudLinkIntentVersions.set(request.runtime_target_id, (cloudLinkIntentVersions.get(request.runtime_target_id) ?? 0) + 1);
  try {
    return await disconnectProviderRuntimeOperation(request);
  } catch (error) {
    return launcherActionFailureFromCloudLinkError(error, { environmentID: request.provider_environment_id });
  }
  finally { explicitCloudLinkTargets.delete(request.runtime_target_id); }
}

async function disconnectProviderRuntimeOperation(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'disconnect_cloud_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  const preferences = await loadDesktopPreferencesCached();
  const runtimeTarget = await resolveRuntimeManagementTarget(preferences, request.runtime_target_id);
  try {
  const runtimeRecord = runtimeTarget?.record ?? null;
  if (runtimeTarget && runtimeRecord?.startup.runtime_control) {
    const observed = await getCloudLinkStatus(runtimeRecord.startup.runtime_control);
    updateProviderRuntimeTargetStartup(runtimeTarget, { runtime_service: observed.runtime_service });
  }
  const currentBinding = runtimeServiceCloudLinkBinding(runtimeRecord?.startup.runtime_service);
  const providerEnvironmentID = compact(request.provider_environment_id);
  const environment = (() => {
    if (providerEnvironmentID !== '') {
      const candidate = findCloudEnvironmentByID(preferences, providerEnvironmentID);
      return candidate && desktopRuntimeProviderBindingMatches(currentBinding, {
        cloud_origin: candidate.cloud_origin,
        cloud_id: candidate.cloud_id,
        env_public_id: candidate.env_public_id,
        access_point_origin: candidate.access_point_origin,
      })
        ? candidate
        : null;
    }
    return preferences.cloud_environments.find((candidate) => desktopRuntimeProviderBindingMatches(currentBinding, {
      cloud_origin: candidate.cloud_origin,
      cloud_id: candidate.cloud_id,
      env_public_id: candidate.env_public_id,
      access_point_origin: candidate.access_point_origin,
    })) ?? null;
  })();
  if (!runtimeTarget || !runtimeRecord?.startup.runtime_control) {
    return launcherActionFailure(
      'runtime_not_started',
      'environment',
      'The selected runtime is not currently running.',
      environment
        ? providerEnvironmentFailureContext(environment)
        : providerBindingFailureContext(currentBinding, providerEnvironmentID),
    );
  }
  if (currentBinding.state !== 'linked') {
    return launcherActionFailure(
      'cloud_link_failed',
      'environment',
      `${runtimeTarget.label} is not linked to a provider Environment.`,
      environment
        ? providerEnvironmentFailureContext(environment)
        : providerBindingFailureContext(currentBinding, providerEnvironmentID),
    );
  }
  try {
    const unlinked = await disconnectCloudLink(runtimeRecord.startup.runtime_control);
    updateProviderRuntimeTargetStartup(runtimeTarget, {
      cloud_origin: '',
      access_point_origin: '',
      cloud_id: '',
      env_public_id: '',
      effective_run_mode: unlinked.runtime_service.effective_run_mode,
      remote_enabled: unlinked.runtime_service.remote_enabled,
      runtime_service: unlinked.runtime_service,
    });
    if (runtimeTarget.kind === 'local_environment') {
      await mutateDesktopPreferences((current) => ({
        ...current,
        local_environment: {
          ...current.local_environment,
          current_cloud_binding: undefined,
        },
      }));
    }
    if (environment) {
      await refreshCloudEnvironmentRuntimeHealth(
        environment.cloud_origin,
        environment.cloud_id,
        [environment.env_public_id],
      ).catch(() => {
        // Best-effort provider health refresh should not turn a completed runtime disconnect into a failed action.
      });
    }
    resetLauncherIssueState();
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess('disconnected_provider_runtime');
  } catch (error) {
    return thrownLauncherActionFailure(error)
      ?? launcherActionFailureFromCloudLinkError(error, environment
        ? providerEnvironmentFailureContext(environment)
        : providerBindingFailureContext(currentBinding, providerEnvironmentID));
  }
  } finally { await runtimeTarget?.bridge_lease?.release(); }
}

async function cancelLauncherOperationFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'cancel_launcher_operation' }>>,
): Promise<DesktopLauncherActionResult> {
  const operation = launcherOperations.get(request.operation_key);
  if (!operation) {
    return launcherActionFailure('operation_missing', 'global', 'That background task is no longer active.', {
      shouldRefreshSnapshot: true,
    });
  }
  if (!operation.cancelable) {
    return launcherActionFailure(
      'operation_not_cancelable',
      'global',
      'That background task cannot be canceled at this stage.',
      {
        shouldRefreshSnapshot: true,
      },
    );
  }
  const reason = 'User canceled the active Launcher operation.';
  const coordinatorOwned =
    operation.action === 'open_local_environment' ||
    operation.action === 'open_provider_environment' ||
    operation.action === 'open_gateway_environment' ||
    operation.action === 'open_remote_environment' ||
    operation.action === 'open_ssh_environment' ||
    operation.action === 'prepare_environment_open' ||
    operation.action === 'start_environment_runtime' ||
    operation.action === 'restart_environment_runtime' ||
    operation.action === 'update_environment_runtime';
  if (coordinatorOwned) {
    const owner = runtimeLifecycleCoordinator.operationOwner(request.operation_key);
    if (!owner) {
      const failure = desktopOperationFailurePresentation({
        code: 'operation_failed',
        title: 'Runtime operation ownership lost',
        summary: 'Desktop stopped tracking the authoritative Runtime lifecycle owner. Retry the operation.',
        targetLabel: operation.environment_label || operation.subject_id,
      });
      launcherOperations.finish(request.operation_key, 'failed', {
        phase: 'failed',
        title: failure.title,
        detail: failure.summary,
        failure,
      });
      broadcastDesktopWelcomeSnapshots();
      return launcherActionFailure('operation_missing', 'global', failure.summary, {
        operationKey: request.operation_key,
        shouldRefreshSnapshot: true,
        failure,
      });
    }
    runtimeLifecycleCoordinator.cancelByOperationKey(request.operation_key, new DOMException(reason, 'AbortError'));
  }
  launcherOperations.cancel(request.operation_key, reason);
  broadcastDesktopWelcomeSnapshots();
  return launcherActionSuccess('canceled_launcher_operation');
}

async function dismissLauncherOperationFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'dismiss_launcher_operation' }>>,
): Promise<DesktopLauncherActionResult> {
  const operation = launcherOperations.get(request.operation_key);
  if (!operation) {
    return launcherActionSuccess('dismissed_launcher_operation');
  }
  if (
    operation.status !== 'failed'
    && operation.status !== 'cleanup_failed'
    && operation.status !== 'canceled'
    && operation.status !== 'needs_confirmation'
    && operation.status !== 'succeeded'
  ) {
    return launcherActionFailure(
      'operation_not_cancelable',
      'global',
      'That background task cannot be dismissed at this stage.',
      {
        shouldRefreshSnapshot: true,
      },
    );
  }
  const existingTimer = launcherOperationRemovalTimers.get(request.operation_key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    launcherOperationRemovalTimers.delete(request.operation_key);
  }
  removeLauncherOperation(request.operation_key);
  broadcastDesktopWelcomeSnapshots();
  return launcherActionSuccess('dismissed_launcher_operation');
}

async function stopEnvironmentRuntimeFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'stop_environment_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  return runEnvironmentRuntimeLifecycleFromLauncher(request);
}

async function refreshEnvironmentRuntimeFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'refresh_environment_runtime' }>>,
): Promise<DesktopLauncherActionResult> {
  const preferences = await loadDesktopPreferencesCached();
  const environmentID = compact(request.environment_id);
  const providerEnvironment = environmentID ? findCloudEnvironmentByID(preferences, environmentID) : null;
  if (providerEnvironment) {
    await syncSavedControlPlaneAccountWithState(providerEnvironment.cloud_origin, providerEnvironment.cloud_id, {
      force: true,
    });
    await refreshCloudEnvironmentRuntimeHealth(
      providerEnvironment.cloud_origin,
      providerEnvironment.cloud_id,
      [providerEnvironment.env_public_id],
    );
    broadcastDesktopWelcomeSnapshots();
    return launcherActionSuccess('refreshed_environment_runtime');
  }

  const { hostAccess, placement } = authoritativeRuntimeTargetFromRequest(preferences, environmentID, request);
  const targetKey = runtimeLifecycleTargetKey(hostAccess, placement);
  const targetID = desktopRuntimeTargetID(hostAccess, placement, environmentID);
  const label = runtimeTargetLabelFromRequest(request);
  const operationKey = compact(request.operation_key) || `${environmentID}:refresh`;
  const initialPhase = runtimeLifecycleInitialPhase(desktopRuntimeLifecycleLocation(hostAccess, placement));
  const executeAcceptedOperation = async (signal: AbortSignal): Promise<DesktopLauncherActionResult> => {
    const operation = launcherOperations.create({
      operation_key: operationKey,
      action: 'refresh_environment_runtime',
      subject_kind: 'runtime_target',
      subject_id: targetID,
      environment_id: environmentID,
      environment_label: label,
      phase: initialPhase,
      title: 'Refreshing Runtime status',
      title_key: 'environmentAction.refreshRuntimeStatus',
      detail: 'Desktop is checking the registered direct Runtime target.',
      detail_key:
        hostAccess.kind === 'ssh_host'
          ? 'progress.checkingHost'
          : placement.kind === 'container_process'
            ? 'progress.checkingContainer'
            : 'progress.checkingExistingRuntime',
      active_progress_surface: 'runtime_lifecycle',
      cancelable: false,
      started_at_unix_ms: request.operation_started_at_unix_ms,
    });
    retireSupersededEnvironmentOperations([environmentID], operationKey);
    const owner = _initializeRuntimeLifecycleOperation(operationKey, operation, {
      hostAccess,
      placement,
      lifecycleOperation: 'refresh',
      targetID,
      targetLabel: label,
      detail: 'Desktop is checking the registered direct Runtime target.',
    });
    broadcastDesktopWelcomeSnapshots();
    try {
      if (signal.aborted) {
        throw signal.reason ?? new DOMException('Runtime status refresh canceled.', 'AbortError');
      }
      const localEnvironment = findLocalEnvironmentByID(preferences, environmentID);
      updateRuntimeLifecycleOperation(operationKey, owner, {
        hostAccess,
        placement,
        operation: 'refresh',
        phase: 'verifying_runtime_inventory',
        targetID,
        targetLabel: label,
        title: 'Refreshing Runtime status',
        titleKey: 'environmentAction.refreshRuntimeStatus',
        detail: 'Desktop is reading the current Runtime health through the direct target channel.',
        detailKey: 'progress.verifyingRuntimeInventory',
      });
      broadcastDesktopWelcomeSnapshots();
      await refreshWelcomeRuntimeHealthForEnvironment(environmentID);
      if (signal.aborted) {
        throw signal.reason ?? new DOMException('Runtime status refresh canceled.', 'AbortError');
      }

      if (placement.kind === 'container_process') {
        const targetID = runtimeTargetIDFromRequest(request);
        const runtimeRecord = runtimePlacementBridgeRecordForRequest(request);
        const readyRecord = runtimePlacementReadyByTargetID.get(targetID) ?? null;
        const runtimeService = runtimeRecord?.startup.runtime_service ?? readyRecord?.runtime_service;
        if (runtimeService) {
          await syncLinkedProviderRuntimeHealthFromService(runtimeService).catch(() => undefined);
        }
      } else if (hostAccess.kind === 'wsl_host') {
        const bridgeObservation = await observeRuntimePlacementBridgeRecord(targetID);
        const runtimeRecord = bridgeObservation.kind === 'absent' ? null : bridgeObservation.record;
        const readyRecord = runtimePlacementReadyByTargetID.get(targetID) ?? null;
        const runtimeService = runtimeRecord?.startup.runtime_service ?? readyRecord?.runtime_service;
        if (runtimeService) {
          await syncLinkedProviderRuntimeHealthFromService(runtimeService).catch(() => undefined);
        }
      } else {
        const sshDetails = sshDetailsFromRuntimeTargetRequest(request);
        if (sshDetails) {
          const runtimeKey = sshDesktopSessionKey(sshDetails);
          const sshHostAccess: DesktopRuntimeHostAccess = {
            kind: 'ssh_host',
            ssh: sshDetails,
          };
          const hostPlacement: DesktopRuntimePlacement = {
            kind: 'host_process',
            runtime_root: sshDetails.runtime_root,
          };
          const bridgeObservation = await observeRuntimePlacementBridgeRecord(
            desktopRuntimeTargetID(sshHostAccess, hostPlacement),
          );
          const runtimeRecord = bridgeObservation.kind === 'absent' ? null : bridgeObservation.record;
          const readyRecord = sshRuntimeReadyByKey.get(runtimeKey) ?? null;
          const runtimeService = runtimeRecord?.startup.runtime_service ?? readyRecord?.startup.runtime_service;
          if (runtimeService) {
            await syncLinkedProviderRuntimeHealthFromService(runtimeService).catch(() => undefined);
          }
        } else if (desktopPlatformCapabilities.native_host_runtime && localEnvironment?.local_hosting) {
          const runtimeRecord =
            (await verifyCurrentLocalEnvironmentRuntimeRecord(localEnvironment)) ??
            (await attachLocalEnvironmentRuntime(localEnvironment));
          if (runtimeRecord?.startup.runtime_service) {
            await syncLinkedProviderRuntimeHealthFromService(runtimeRecord.startup.runtime_service).catch(
              () => undefined,
            );
          }
        }
      }
      const lifecycleProgress = completeRuntimeLifecycleWorkflowProgress(operationKey, owner, {
        hostAccess,
        placement,
        operation: 'refresh',
        phase: 'verifying_runtime_inventory',
        targetID,
        targetLabel: label,
        detail: 'Desktop refreshed the current Runtime health through the direct target channel.',
      });
      launcherOperations.finishCurrentAttempt(operationKey, owner, 'succeeded', {
        phase: 'runtime_status_refreshed',
        title: 'Runtime status refreshed',
        title_key: 'environmentAction.refreshRuntimeStatus',
        detail: 'Desktop refreshed the current Runtime health through the direct target channel.',
        detail_key: 'progress.verifyingRuntimeInventory',
        active_progress_surface: 'runtime_lifecycle',
        lifecycle_progress: lifecycleProgress,
      });
      scheduleCurrentLauncherOperationRemoval(operationKey, owner);
      retireSupersededEnvironmentOperations([environmentID], operationKey);
      resetLauncherIssueState();
      broadcastDesktopWelcomeSnapshots();
      return launcherActionSuccess('refreshed_environment_runtime', {
        operationKey,
      });
    } catch (error) {
      const failure = desktopFailureFromError(error, {
        code: 'operation_failed',
        title: 'Runtime status refresh failed',
        summary: error instanceof Error ? error.message : String(error),
        targetLabel: label,
      });
      const lifecycleFailure = runtimeLifecycleWorkflowFailure(operationKey, owner, {
        hostAccess,
        placement,
        operation: 'refresh',
        targetID,
        targetLabel: label,
        error,
        fallback: failure,
      });
      launcherOperations.finishCurrentAttempt(operationKey, owner, 'failed', {
        phase: 'failed',
        title: failure.title,
        detail: failure.summary,
        active_progress_surface: 'runtime_lifecycle',
        lifecycle_progress: lifecycleFailure.lifecycle_progress,
        failure,
      });
      broadcastDesktopWelcomeSnapshots();
      return launcherActionFailure('runtime_start_failed', 'environment', failure.summary, {
        environmentID,
        operationKey,
        failure,
      });
    }
  };

  try {
    return await runtimeLifecycleCoordinator.run({
      target_key: targetKey,
      intent: 'refresh',
      fingerprint: runtimeLifecycleFingerprint({
        host_access: hostAccess,
        placement,
        operation: 'refresh',
      }),
      operation_key: operationKey,
      execute: executeAcceptedOperation,
    });
  } catch (error) {
    const conflict = launcherActionFailureFromRuntimeLifecycleError(error, {
      scope: 'environment',
      environmentID,
    });
    if (conflict) {
      return conflict;
    }
    throw error;
  }
}

async function refreshAllEnvironmentRuntimesFromLauncher(): Promise<DesktopLauncherActionResult> {
  await refreshWelcomeRuntimeHealth({ force: true, mode: 'manual' });
  await refreshAllCloudEnvironmentRuntimeHealth().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[redeven:provider-runtime] Provider runtime refresh failed: ${message}`);
  });
  broadcastDesktopWelcomeSnapshots();
  return launcherActionSuccess('refreshed_all_environment_runtimes');
}

async function startControlPlaneConnectFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'start_control_plane_connect' }>>,
): Promise<DesktopLauncherActionResult> {
  await startControlPlaneAuthorization({
    cloudOrigin: request.cloud_origin,
    displayLabel: request.display_label,
  });
  resetLauncherIssueState();
  broadcastDesktopWelcomeSnapshots();
  return launcherActionSuccess('started_control_plane_connect', {
    utilityWindowKind: 'launcher',
  });
}

async function refreshControlPlaneFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'refresh_control_plane' }>>,
): Promise<DesktopLauncherActionResult> {
  const preferences = await loadDesktopPreferencesCached();
  const controlPlane = savedControlPlaneByIdentity(preferences, request.cloud_origin, request.cloud_id);
  if (!controlPlane) {
    return launcherActionFailure(
      'control_plane_missing',
      'control_plane',
      'This provider is no longer saved in Desktop.',
      {
        cloudOrigin: request.cloud_origin,
        cloudID: request.cloud_id,
        shouldRefreshSnapshot: true,
      },
    );
  }
  try {
    await syncSavedControlPlaneAccountWithState(
      controlPlane.cloud.cloud_origin,
      controlPlane.cloud.cloud_id,
      { force: true },
    );
    resetLauncherIssueState();
    return launcherActionSuccess('refreshed_control_plane', {
      utilityWindowKind: 'launcher',
    });
  } catch (error) {
    return launcherActionFailureFromProviderAuthError(error, {
      cloudOrigin: controlPlane.cloud.cloud_origin,
      cloudID: controlPlane.cloud.cloud_id,
    }) ?? launcherActionFailure(
      'provider_unreachable',
      'control_plane',
      controlPlaneIssueForError(error, 'Desktop failed to refresh this provider.').message,
      {
        cloudOrigin: controlPlane.cloud.cloud_origin,
        cloudID: controlPlane.cloud.cloud_id,
      },
    );
  }
}

async function signOutControlPlaneFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'sign_out_control_plane' }>>,
): Promise<DesktopLauncherActionResult> {
  const preferences = await loadDesktopPreferencesCached();
  const controlPlane = savedControlPlaneByIdentity(preferences, request.cloud_origin, request.cloud_id);
  if (!controlPlane) {
    return launcherActionFailure(
      'control_plane_missing',
      'control_plane',
      'This provider is no longer saved in Desktop.',
      {
        cloudOrigin: request.cloud_origin,
        cloudID: request.cloud_id,
        shouldRefreshSnapshot: true,
      },
    );
  }
  const subjectID = desktopControlPlaneKey(request.cloud_origin, request.cloud_id);
  launcherOperations.markSubjectDeleted(
    'control_plane',
    subjectID,
  );
  const refreshToken = controlPlaneRefreshToken(preferences, request.cloud_origin, request.cloud_id);
  const cloudSessionKeys = [...sessionsByKey.values()]
    .filter((sessionRecord) => (
      !sessionRecord.closing
      && sessionRecord.target.kind === 'local_environment'
      && sessionRecord.target.cloud_origin === request.cloud_origin
      && sessionRecord.target.cloud_id === request.cloud_id
    ))
    .map((sessionRecord) => sessionRecord.session_key);
  await mutateDesktopPreferences((current) => signOutSavedControlPlane(current, request.cloud_origin, request.cloud_id));
  clearControlPlaneTransientState(request.cloud_origin, request.cloud_id);
  void cleanupSignedOutControlPlane(controlPlane, refreshToken, cloudSessionKeys);
  resetLauncherIssueState();
  return launcherActionSuccess('signed_out_control_plane', {
    utilityWindowKind: 'launcher',
  });
}

async function cleanupSignedOutControlPlane(
  controlPlane: DesktopSavedControlPlane,
  refreshToken: string,
  cloudSessionKeys: readonly DesktopSessionKey[],
): Promise<void> {
  if (refreshToken !== '') {
    try {
      await revokeProviderDesktopAuthorization(controlPlane.cloud, refreshToken);
    } catch (error) {
      console.warn('Redeven Desktop failed to revoke Redeven Cloud authorization after sign-out.', error);
    }
  }
  for (const sessionKey of cloudSessionKeys) {
    try {
      await finalizeSessionClosure(sessionKey);
    } catch (error) {
      console.warn('Redeven Desktop failed to close a Redeven Cloud session after sign-out.', error);
    }
  }
}

async function openCloudEnvironmentFromLauncher(
  request: Extract<DesktopLauncherActionRequest, Readonly<{ kind: 'open_provider_environment' }>>,
): Promise<DesktopLauncherActionResult> {
  const preferences = await loadDesktopPreferencesCached();
  const environment = findCloudEnvironmentByID(preferences, request.environment_id);
  if (!environment) {
    return launcherActionFailure(
      'environment_missing',
      'environment',
      'This provider environment is no longer available.',
      {
        environmentID: request.environment_id,
        shouldRefreshSnapshot: true,
      },
    );
  }
  const requestedRoute = request.route === 'local_host' || request.route === 'remote_desktop'
    ? request.route
    : 'auto';
  if (requestedRoute === 'local_host') {
    return launcherActionFailure(
      'environment_route_unavailable',
      'environment',
      'Provider Environment cards open through the provider tunnel. Use the Local or SSH runtime card to open a managed runtime directly.',
      providerEnvironmentFailureContext(environment),
    );
  }
  if (requestedRoute !== 'auto' && requestedRoute !== desktopCloudEnvironmentOpenRoute()) {
    return launcherActionFailure(
      'environment_route_unavailable',
      'environment',
      'Provider Environment cards open through the provider tunnel. Use the Local or SSH runtime card to open a managed runtime directly.',
      providerEnvironmentFailureContext(environment),
    );
  }

  try {
    const openSession = await prepareProviderRemoteOpenSession(preferences, environment);
    return openCloudEnvironmentWithOpenSession({
      cloudOrigin: openSession.controlPlane.cloud.cloud_origin,
      cloudID: openSession.controlPlane.cloud.cloud_id,
      envPublicID: environment.env_public_id,
      remoteSessionURL: openSession.remoteSessionURL,
      label: openSession.label,
    });
  } catch (error) {
    const failure = thrownLauncherActionFailure(error);
    if (failure) {
      return failure;
    }
    return launcherActionFailureFromProviderAuthError(error, {
      environmentID: environment.id,
      cloudOrigin: environment.cloud_origin,
      cloudID: environment.cloud_id,
      envPublicID: environment.env_public_id,
    }) ?? launcherActionFailureFromUnexpectedError(error);
  }
}

async function focusEnvironmentWindow(sessionKey: string): Promise<DesktopLauncherActionResult> {
  const cleanSessionKey = String(sessionKey ?? '').trim() as DesktopSessionKey;
  const sessionRecord = liveSession(cleanSessionKey);
  if (sessionRecord?.lifecycle === 'opening') {
    return launcherActionFailureForOpeningSession(sessionRecord, {
      environmentID: sessionRecord.target.environment_id,
    });
  }
  if (sessionRecord?.transport.kind === 'native_local_bridge'
    && sessionTransportRecoveryFailed(sessionRecord)) {
    return openLocalEnvironmentFromLauncher({
      kind: 'open_local_environment', environment_id: sessionRecord.target.environment_id, route: 'local_host',
    });
  }
  if (!focusEnvironmentSession(cleanSessionKey, { stealAppFocus: true })) {
    return launcherActionFailure(
      'session_stale',
      'environment',
      DESKTOP_STALE_WINDOW_MESSAGE,
      {
        shouldRefreshSnapshot: true,
      },
    );
  }
  resetLauncherIssueState();
  broadcastDesktopWelcomeSnapshots();
  return launcherActionSuccess('focused_environment_window', {
    sessionKey: cleanSessionKey,
  });
}

function runtimeMaintenanceActionPlan(args: Readonly<{
  availability: DesktopShellRuntimeMaintenanceActionPlan['availability'];
  method: DesktopShellRuntimeMaintenanceMethod;
  label: string;
  title: string;
  message: string;
  detail?: string;
  unavailableReasonCode?: string;
  requiresTargetVersion?: boolean;
}>): DesktopShellRuntimeMaintenanceActionPlan {
  return {
    availability: args.availability,
    method: args.method,
    label: args.label,
    title: args.title,
    message: args.message,
    detail: args.detail,
    unavailable_reason_code: args.unavailableReasonCode,
    requires_target_version: args.requiresTargetVersion,
  };
}

function unavailableRuntimeMaintenanceAction(
  kind: 'restart' | 'upgrade',
  message: string,
  reasonCode: string,
  availability: DesktopShellRuntimeMaintenanceActionPlan['availability'] = 'unavailable',
): DesktopShellRuntimeMaintenanceActionPlan {
  return runtimeMaintenanceActionPlan({
    availability,
    method: availability === 'external' ? 'host_device_handoff' : 'manual',
    label: kind === 'restart' ? 'Restart runtime' : 'Update Redeven',
    title: kind === 'restart' ? 'Restart Runtime Service' : 'Update Runtime Service',
    message,
    unavailableReasonCode: reasonCode,
    requiresTargetVersion: kind === 'upgrade',
  });
}

function runtimeMaintenanceContextFromSession(
  sessionRecord: DesktopSessionRecord | null,
): DesktopShellRuntimeMaintenanceContext {
  const missingMessage = 'Runtime maintenance is not available from this Desktop session.';
  if (!sessionRecord) {
    return {
      available: false,
      authority: 'manual',
      runtime_kind: 'unknown',
      management: {
        support: 'unknown',
        authorization: 'unknown',
        readiness: 'unknown',
        presentation_state: 'unknown',
        reason_code: 'desktop_session_missing',
      },
      upgrade_policy: 'manual',
      restart: unavailableRuntimeMaintenanceAction('restart', missingMessage, 'desktop_session_missing'),
      upgrade: unavailableRuntimeMaintenanceAction('upgrade', missingMessage, 'desktop_session_missing'),
    };
  }

  const runtimeHandle = sessionRecord.runtime_handle;
  const runtimeService = sessionRecord.startup.runtime_service;
  const activeWorkload = runtimeService?.active_workload;
  const base = {
    current_version: runtimeService?.runtime_version,
    active_workload: activeWorkload,
  };

  const directTarget = sessionRecord.target.kind === 'ssh_environment'
    || (sessionRecord.target.kind === 'local_environment' && sessionRecord.target.route === 'local_host');
  const unsupported = sessionRecord.target.kind === 'external_local_ui';
  const message = unsupported
    ? 'URL connections open directly and do not support lifecycle actions.'
    : directTarget
      ? 'Initialize this environment before using lifecycle actions.'
      : 'Lifecycle actions are not available for this session.';
  const reasonCode = unsupported
    ? 'runtime_operations_unsupported'
    : directTarget
      ? 'runtime_direct_setup_required'
      : 'runtime_operations_unknown';
  return {
    ...base,
    available: false,
    authority: 'manual',
    runtime_kind: runtimeHandle?.runtime_kind ?? (sessionRecord.target.kind === 'external_local_ui' ? 'external' : 'unknown'),
    management: {
      support: unsupported ? 'unsupported' : directTarget ? 'supported' : 'unknown',
      authorization: directTarget ? 'allowed' : 'unknown',
      readiness: directTarget ? 'setup_required' : 'unknown',
      presentation_state: unsupported ? 'unsupported' : directTarget ? 'setup_required' : 'unknown',
      reason_code: reasonCode,
    },
    upgrade_policy: 'manual',
    restart: unavailableRuntimeMaintenanceAction('restart', message, reasonCode),
    upgrade: unavailableRuntimeMaintenanceAction('upgrade', message, reasonCode),
  };
}

function desktopShellRuntimeActionUnavailable(
  messageOrFailure: string | DesktopOperationFailurePresentation,
  options: Readonly<{
    code?: DesktopShellRuntimeActionResponse['code'];
    operationKey?: string;
  }> = {},
): DesktopShellRuntimeActionResponse {
  const failure = typeof messageOrFailure === 'string' ? null : messageOrFailure;
  const message = failure?.summary ?? compact(messageOrFailure);
  return {
    ok: false,
    started: false,
    ...(options.code ? { code: options.code } : {}),
    ...(compact(options.operationKey) ? { operation_key: compact(options.operationKey) } : {}),
    message,
    ...(failure ? { failure } : {}),
  };
}

async function showDesktopUpdateHandoffDialog(): Promise<void> {
  await desktopUpdateCoordinator().perform({ kind: 'open_update_ui' });
}

async function manageDesktopUpdateFromShell(webContentsID: number): Promise<DesktopShellRuntimeActionResponse> {
  const sessionRecord = sessionRecordForWebContentsID(webContentsID);
  if (!sessionRecord || sessionRecord.target.kind !== 'local_environment') {
    return {
      ok: false,
      started: false,
      message: 'Desktop could not resolve the current environment.',
    };
  }
  if (sessionRecord.target.route === 'remote_desktop' || !sessionRecord.runtime_handle) {
    return {
      ok: false,
      started: false,
      message: 'This environment is hosted on another device. Run updates on the host device instead.',
    };
  }
  if (sessionRecord.runtime_handle.runtime_kind !== 'local_environment') {
    return {
      ok: false,
      started: false,
      message: 'Desktop could not prepare this environment for an update.',
    };
  }

  await showDesktopUpdateHandoffDialog();
  return {
    ok: true,
    started: false,
    message: 'Desktop opened application updates.',
  };
}

type DesktopCodeWorkspacePreparationContext = Readonly<{
  signal: AbortSignal;
  onProgress: (progress: DesktopCodeWorkspaceProgressSnapshot) => void;
}>;

async function prepareCodeWorkspaceEnginePackageJob(
  platform: DesktopCodeWorkspaceEnginePackagePlatform,
  context: DesktopCodeWorkspacePreparationContext,
  operation: DesktopCodeWorkspacePreparationOperation,
): Promise<DesktopCodeWorkspacePackagePrepareResponse> {
  let currentPhase: DesktopCodeWorkspaceProgressPhase = 'lookup';
  let lastProgress: DesktopCodeWorkspaceProgressSnapshot | undefined;
  const reportProgress = (progress: DesktopCodeWorkspaceProgressSnapshot): void => {
    currentPhase = progress.phase;
    lastProgress = progress;
    context.onProgress(progress);
  };
  try {
    desktopCodeWorkspaceEnginePackageJobs.prune();
    const preparedPackage = await prepareCodeWorkspaceEnginePackage({
      cacheRoot: desktopCodeWorkspaceEnginePackageCacheRoot(),
      platform,
      fetchPolicy: {
        timeout_ms: 60_000,
        download_idle_timeout_ms: 90_000,
        signal: context.signal,
        onProgress: reportProgress,
      },
    });
    const stat = await fs.stat(preparedPackage.archive_path);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error('Workspace engine package is empty.');
    }
    if (stat.size > desktopCodeWorkspaceEnginePackageArchiveLimitBytes) {
      throw new Error(`Workspace engine package is too large (${stat.size} bytes).`);
    }
    const jobID = `cwepkg_${crypto.randomBytes(18).toString('base64url')}`;
    desktopCodeWorkspaceEnginePackageJobs.add({
      jobID,
      archivePath: preparedPackage.archive_path,
      archiveSizeBytes: stat.size,
      chunkSizeBytes: DESKTOP_CODE_WORKSPACE_PACKAGE_CHUNK_SIZE_BYTES,
      createdAtMs: Date.now(),
      operation,
    });
    return {
      ok: true,
      job: {
        job_id: jobID,
        manifest: preparedPackage.manifest,
        archive_size_bytes: stat.size,
        chunk_size_bytes: DESKTOP_CODE_WORKSPACE_PACKAGE_CHUNK_SIZE_BYTES,
        from_cache: preparedPackage.from_cache,
      },
    };
  } catch (error) {
    context.onProgress(terminalDesktopCodeWorkspaceProgress(
      lastProgress,
      currentPhase,
      context.signal.aborted ? 'cancelled' : 'failed',
    ));
    return {
      ok: false,
      error_code: currentPhase === 'lookup' ? 'desktop_release_lookup' : 'desktop_package_cache',
      message: error instanceof Error ? error.message : 'Desktop could not prepare the workspace package.',
    };
  }
}

function disposeCodeWorkspaceEnginePackageJob(jobID: string): DesktopCodeWorkspacePackageDisposeResponse {
  desktopCodeWorkspaceEnginePackageJobs.dispose(jobID);
  return { ok: true };
}

async function performRuntimeMaintenanceFromShell(
  webContentsID: number,
  action: 'restart' | 'upgrade',
): Promise<DesktopShellRuntimeActionResponse> {
  const sessionRecord = sessionRecordForWebContentsID(webContentsID);
  const context = runtimeMaintenanceContextFromSession(sessionRecord);
  const plan = action === 'restart' ? context.restart : context.upgrade;
  if (!sessionRecord || plan.availability !== 'available') {
    return desktopShellRuntimeActionUnavailable(plan.message);
  }

  switch (plan.method) {
    case 'host_device_handoff':
    case 'manual':
    default:
      return desktopShellRuntimeActionUnavailable(plan.message);
  }
}

async function handleRuntimeMaintenanceStartedFromShell(
  webContentsID: number,
  operation: Exclude<RuntimeLifecycleWindowOperation, 'stop'>,
): Promise<void> {
  const sessionRecord = sessionRecordForWebContentsID(webContentsID);
  if (!sessionRecord) {
    return;
  }
  const sessionTarget = sessionRecord.target;
  await handoffSessionToRuntimeLifecycle({
    operation,
    sessionTarget,
  });
}

async function upsertSavedEnvironmentFromWelcome(
  environmentID: string,
  label: string,
  externalLocalUIURL: string,
  autoRuntimeProbeEnabled: boolean,
): Promise<void> {
  await mutateDesktopPreferences((current) => {
    const existing = current.saved_environments.find((environment) => environment.id === environmentID);
    return upsertSavedEnvironment(current, {
      environment_id: environmentID,
      label,
      local_ui_url: externalLocalUIURL,
      auto_runtime_probe_enabled: autoRuntimeProbeEnabled,
      last_used_at_ms: existing?.last_used_at_ms ?? Date.now(),
    });
  });
}

async function refreshDesktopWSLDiscovery(): Promise<DesktopWSLDiscoverySnapshot> {
  if (!desktopPlatformCapabilities.wsl_environment) {
    desktopWSLDiscoverySnapshot = {
      availability: 'failed',
      distributions: [],
      message: 'WSL Environment is available only in Redeven Desktop for Windows.',
    };
    return desktopWSLDiscoverySnapshot;
  }
  desktopWSLDiscoverySnapshot = await discoverDesktopWSLDistributions();
  broadcastDesktopWelcomeSnapshots();
  return desktopWSLDiscoverySnapshot;
}

async function registerDesktopWSLDistribution(distributionName: string): Promise<DesktopWSLActionResponse> {
  if (!desktopPlatformCapabilities.wsl_environment) {
    return {
      ok: false,
      message: 'WSL Environment is not supported on this Desktop platform.',
      message_key: 'environmentCenter.wslUnavailable',
    };
  }
  const name = compact(distributionName);
  const discovery = await refreshDesktopWSLDiscovery();
  const distribution = discovery.distributions.find((candidate) => candidate.distribution_name === name);
  if (!distribution) {
    return {
      ok: false,
      message: 'This WSL distribution is no longer registered with Windows. Refresh and try again.',
      message_key: 'environmentCenter.wslDistributionMissing',
      message_params: { distribution: name },
    };
  }
  if (distribution.registration_status !== 'eligible') {
    return {
      ok: false,
      message: distribution.registration_status === 'wsl1_unsupported'
        ? 'Redeven requires this distribution to use WSL 2.'
        : 'Redeven could not confirm that this distribution uses WSL 2.',
      message_key: distribution.registration_status === 'wsl1_unsupported'
        ? 'environmentCenter.wsl1Unsupported'
        : 'environmentCenter.wslVersionUnknown',
    };
  }
  try {
    const probe = await probeDesktopWSLDistribution(name);
    if (probe.missing_commands.length > 0) {
      return {
        ok: false,
        message: `Install the required Linux commands and retry: ${probe.missing_commands.join(', ')}`,
        message_key: 'environmentCenter.wslMissingCommands',
        message_params: { commands: probe.missing_commands.join(', ') },
      };
    }
    const hostAccess: Extract<DesktopRuntimeHostAccess, { kind: 'wsl_host' }> = {
      kind: 'wsl_host',
      distribution_name: probe.distribution_name,
      linux_user: probe.linux_user,
    };
    const placement: Extract<DesktopRuntimePlacement, { kind: 'host_process' }> = {
      kind: 'host_process',
      runtime_root: 'remote_default',
      runtime_state_root: 'remote_default',
      bootstrap_strategy: 'desktop_upload',
      release_base_url: PUBLIC_REDEVEN_RELEASE_BASE_URL,
    };
    const targetID = desktopRuntimeTargetID(hostAccess, placement);
    await mutateDesktopPreferences((current) => upsertSavedRuntimeTarget(current, {
      id: targetID,
      label: probe.distribution_name,
      host_access: hostAccess,
      placement,
      auto_runtime_probe_enabled: true,
      last_used_at_ms: Date.now(),
    }));
    broadcastDesktopWelcomeSnapshots();
    return {
      ok: true,
      message: `${probe.distribution_name} is registered as a WSL Environment.`,
      message_key: 'environmentCenter.wslRegisteredMessage',
      message_params: { distribution: probe.distribution_name },
      runtime_target_id: targetID,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      message: detail,
      message_key: 'environmentCenter.wslRegistrationFailed',
      message_params: { detail },
    };
  }
}

async function setDefaultDesktopWSLTarget(runtimeTargetID: unknown): Promise<DesktopWSLActionResponse> {
  const previousTargetID = (await loadDesktopPreferencesCached()).default_flower_runtime_target_id;
  const targetID = runtimeTargetID === null ? null : compact(runtimeTargetID) as DesktopRuntimeTargetID;
  try {
    await mutateDesktopPreferences((current) => {
      if (targetID !== null) {
        const target = current.saved_runtime_targets.find((candidate) => candidate.id === targetID);
        if (target?.host_access.kind !== 'wsl_host') {
          throw new Error('Choose a registered WSL Environment as the default Redi Runtime.');
        }
      }
      return setDefaultFlowerRuntimeTarget(current, targetID);
    });
    if (previousTargetID && previousTargetID !== targetID) await browserPackages.cancelEnvironment(previousTargetID);
    broadcastDesktopWelcomeSnapshots();
    return {
      ok: true,
      message: targetID === null
        ? 'The default Redi Runtime was cleared.'
        : 'The default WSL Environment was updated.',
      message_key: targetID === null
        ? 'environmentCenter.wslDefaultCleared'
        : 'environmentCenter.wslDefaultUpdated',
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      message: detail,
      message_key: 'environmentCenter.wslRegistrationFailed',
      message_params: { detail },
    };
  }
}

async function saveLocalEnvironmentSettingsFromWelcome(
  draft: DesktopSettingsDraft,
): Promise<{ access: RuntimeAccessSettings; startup: StartupReport | null }> {
  const preferences = await loadDesktopPreferencesCached();
  const existing = preferences.local_environment;
  const existingAccess = localEnvironmentAccess(existing);
  const startup = await nativeAccessSettingsStartup();
  requireEnvironmentAccessCompatible(startup);
  const baseline = startup?.runtime_control ? await getRuntimeAccessSettings(startup.runtime_control) : await runNativeRuntimeAuthority(['access', 'get']);
  const access = validateDesktopSettingsDraft(draft, {
    currentLocalUIPassword: existingAccess?.local_ui_password ?? '',
    currentLocalUIPasswordConfigured: baseline.local_ui_password_configured,
  });
  const passwordMode = !access.local_ui_password_configured ? 'clear' as const
      : draft.local_ui_password_mode === 'replace' ? 'replace' as const : 'keep' as const;
  const update = {
      local_ui_bind: access.local_ui_bind, local_ui_protocol: access.local_ui_protocol,
      local_ui_password_mode: passwordMode,
      local_ui_password: passwordMode === 'replace' || (passwordMode === 'keep' && !startup) ? access.local_ui_password : '',
    };
  const saved = await (startup?.runtime_control
    ? saveRuntimeAccessSettings(startup.runtime_control, { ...draft, ...update })
    : runNativeRuntimeAuthority(['access', 'set'], update));
  await mutateDesktopPreferences((current) => updateLocalEnvironmentSettings(current, {
    environmentID: current.local_environment.id,
    access,
  }));
  return { access: saved, startup };
}

async function setLocalEnvironmentPinnedFromWelcome(
  environmentID: string,
  pinned: boolean,
): Promise<void> {
  await mutateDesktopPreferences((current) => setLocalEnvironmentPinned(current, environmentID, pinned));
}

async function setCloudEnvironmentPinnedFromWelcome(
  environmentID: string,
  pinned: boolean,
): Promise<void> {
  await mutateDesktopPreferences((current) => setCloudEnvironmentPinned(current, environmentID, pinned));
}

async function setEnvironmentRegistrationPinnedFromWelcome(
  registrationRef: EnvironmentRegistrationRef,
  pinned: boolean,
): Promise<void> {
  if (registrationRef.kind === 'local_environment') {
    await setLocalEnvironmentPinnedFromWelcome(registrationRef.id, pinned);
    return;
  }
  if (registrationRef.kind === 'saved_environment') {
    await mutateDesktopPreferences((current) => {
      const existing = current.saved_environments.find((environment) => environment.id === registrationRef.id);
      if (!existing) throw new Error('The saved Environment registration no longer exists.');
      return setSavedEnvironmentPinned(current, {
        environment_id: existing.id,
        label: existing.label,
        local_ui_url: existing.local_ui_url,
        pinned,
        last_used_at_ms: existing.last_used_at_ms,
      });
    });
    return;
  }
  if (registrationRef.kind === 'gateway_environment') {
    throw new Error('Gateway-backed Environment registrations cannot be pinned by Desktop.');
  }
  await mutateDesktopPreferences((current) => {
    const existing = current.saved_runtime_targets.find((target) => target.id === registrationRef.id);
    if (!existing) throw new Error('The saved Runtime target registration no longer exists.');
    return setSavedRuntimeTargetPinned(current, {
      environment_id: existing.id,
      label: existing.label,
      pinned,
      host_access: existing.host_access,
      placement: existing.placement,
      last_used_at_ms: existing.last_used_at_ms,
    });
  });
}

async function upsertSavedRuntimeTargetFromWelcome(
  request: Extract<DesktopEnvironmentRegistrationUpsert, { registration_ref: { kind: 'runtime_target' } }>,
): Promise<string> {
  let placement = request.placement;
  if (request.placement.kind === 'container_process') {
    placement = await assertRuntimeTargetContainerRunning(
      request.host_access,
      request.placement,
      compact(request.registration_ref.id) || desktopRuntimeTargetID(request.host_access, request.placement),
      request.ssh_password_mode === 'replace' ? compact(request.ssh_password) : undefined,
    );
  }
  await mutateDesktopPreferences((current) => {
    const existing = current.saved_runtime_targets.find((target) => target.id === request.registration_ref.id);
    return upsertSavedRuntimeTarget(current, {
      id: request.registration_ref.id || undefined,
      label: request.label,
      host_access: request.host_access,
      placement,
      ssh_password: request.ssh_password_mode === 'replace' ? compact(request.ssh_password) : '',
      ...(request.ssh_password_mode === 'clear'
        ? { ssh_password_configured: false }
        : request.ssh_password_mode === 'replace'
          ? { ssh_password_configured: compact(request.ssh_password) !== '' }
          : {}),
      auto_runtime_probe_enabled: request.auto_runtime_probe_enabled,
      created_at_ms: existing?.created_at_ms,
      last_used_at_ms: existing?.last_used_at_ms ?? Date.now(),
    });
  });
  return desktopRuntimeTargetID(request.host_access, placement);
}

async function deleteSavedEnvironmentFromWelcome(environmentID: string): Promise<void> {
  await mutateDesktopPreferences((current) => {
    if (!current.saved_environments.some((environment) => environment.id === compact(environmentID))) {
      throw new Error('The saved Environment connection no longer exists.');
    }
    return deleteSavedEnvironment(current, environmentID);
  });
}

async function deleteSavedRuntimeTargetFromWelcome(environmentID: string): Promise<void> {
  const runtimeTargetID = compact(environmentID) as DesktopRuntimeTargetID;
  const deletion: { target: DesktopSavedRuntimeTarget | null } = {
    target: null,
  };
  await mutateDesktopPreferences((current) => {
    deletion.target = current.saved_runtime_targets.find((target) => target.id === runtimeTargetID) ?? null;
    if (!deletion.target) {
      throw new Error('The saved Runtime target no longer exists.');
    }
    return deleteSavedRuntimeTarget(current, runtimeTargetID);
  });
  const existingTarget = deletion.target;
  if (!existingTarget) {
    throw new Error('The saved Runtime target no longer exists.');
  }
  const targetKey = runtimeLifecycleTargetKey(existingTarget.host_access, existingTarget.placement);
  const active = targetKey ? runtimeLifecycleCoordinator.active(targetKey) : null;
  const activeOperation = active ? launcherOperations.get(active.operation_key) : null;
  if (active && (!activeOperation || activeOperation.cancelable === true)) {
    const reason = 'Runtime target removed. Desktop is canceling the runtime startup task in the background.';
    launcherOperations.cancel(active.operation_key, reason);
    runtimeLifecycleCoordinator.cancel(active.target_key, new DOMException(reason, 'AbortError'));
  }
  launcherOperations.markSubjectDeleted('runtime_target', runtimeTargetID);
  void (async () => {
    if (active) {
      await runtimeLifecycleCoordinator.waitForIdle(targetKey).catch(() => undefined);
    }
    const liveRuntimeSession = liveSession(desktopSessionKeyFromRuntimeTargetID(runtimeTargetID));
    if (liveRuntimeSession) {
      await finalizeSessionClosure(liveRuntimeSession.session_key).catch(() => undefined);
    }
    await clearRuntimePlacementTargetRecords(runtimeTargetID).catch(() => undefined);
  })();
}

async function upsertEnvironmentRegistrationFromWelcome(
  registration: DesktopEnvironmentRegistrationUpsert,
): Promise<DesktopLauncherActionResult> {
  switch (registration.registration_ref.kind) {
  case 'saved_environment': {
    const saved = registration as Extract<DesktopEnvironmentRegistrationUpsert, { registration_ref: { kind: 'saved_environment' } }>;
    await upsertSavedEnvironmentFromWelcome(
      saved.registration_ref.id,
      saved.label,
      saved.external_local_ui_url,
      saved.auto_runtime_probe_enabled,
    );
    return launcherActionSuccess('saved_environment', { environmentID: saved.registration_ref.id || desktopEnvironmentID(saved.external_local_ui_url) });
  }
  case 'runtime_target': {
    const runtimeTarget = registration as Extract<DesktopEnvironmentRegistrationUpsert, { registration_ref: { kind: 'runtime_target' } }>;
    if (!desktopPlatformCapabilities.native_host_runtime && runtimeTarget.host_access.kind === 'local_host') {
      throw new Error('Windows Desktop does not provide a native Local Runtime target. Register a WSL Environment instead.');
    }
    const environmentID = await upsertSavedRuntimeTargetFromWelcome(runtimeTarget);
    return launcherActionSuccess('saved_environment', { environmentID });
  }

  }
}

async function deleteEnvironmentRegistrationFromWelcome(
  registrationRef: EnvironmentRegistrationRef,
  replacementRouteID?: string,
): Promise<DesktopLauncherActionResult> {
  const snapshot = await buildCurrentDesktopWelcomeSnapshot('launcher');
  const removed = snapshot.environments.find(entry => registrationRef.kind === 'gateway_environment'
    ? entry.connection_id === registrationRef.connection_id && entry.gateway_env_id === registrationRef.gateway_env_id
    : 'id' in registrationRef && entry.id === registrationRef.id);
  const needsReplacement = removed && removalNeedsAccessReplacement(removed, [removed.id]);
  if (needsReplacement && !removed.access_routes?.some(route => route.id === replacementRouteID && route.environment_id !== removed.id)) {
    return launcherActionFailure('action_invalid', 'environment', 'Choose a replacement default connection before removing this route.', {
      failure: desktopOperationFailurePresentation({ code: 'operation_failed', title: 'Choose connection', titleKey: 'gatewayAccess.chooseDefault',
        summary: 'Choose a replacement default connection before removing this route.', summaryKey: 'gatewayAccess.removeDefaultHint' }),
    });
  }
  const complete = async (result: DesktopLauncherActionResult) => {
    if (result.ok && needsReplacement && replacementRouteID) await mutateDesktopPreferences(current =>
      selectEnvironmentAccessRoute(current, snapshot.environments, removed.id, replacementRouteID));
    return result;
  };
  if (registrationRef.kind === 'saved_environment') {
    await deleteSavedEnvironmentFromWelcome(registrationRef.id);
    return complete(launcherActionSuccess('deleted_environment'));
  }
  if (registrationRef.kind === 'runtime_target') {
    await deleteSavedRuntimeTargetFromWelcome(registrationRef.id);
    return complete(launcherActionSuccess('deleted_environment'));
  }
  if (registrationRef.kind === 'gateway_environment') {
    return launcherActionFailure('action_invalid', 'gateway', 'Remove this member from Gateway member settings.');
  }
  return launcherActionFailure(
    'action_invalid',
    'environment',
    'The built-in Local Environment registration cannot be removed.',
  );
}

async function listRuntimeContainersFromLauncher(
  request: unknown,
): Promise<DesktopRuntimeContainerListResponse> {
  const normalized = normalizeDesktopRuntimeContainerListRequest(request);
  if (!normalized) {
    return {
      ok: false,
      message: 'Choose a valid host and container engine first.',
    };
  }
  if (!desktopPlatformCapabilities.native_container_runtime && normalized.host_access.kind === 'local_host') {
    return {
      ok: false,
      message: 'Windows Desktop does not provide local container Runtime targets.',
    };
  }
  try {
    const executor = normalized.host_access.kind === 'ssh_host'
      ? createSSHRuntimeHostExecutor(desktopSSHTransportManager, normalized.host_access.ssh, {
          credentialScope: `runtime-container-list:${desktopSSHAuthority(normalized.host_access.ssh)}`,
        })
      : createLocalRuntimeHostExecutor();
    const result = await executor.run(containerListCommand(normalized.engine))
      .finally(() => executor.release());
    return {
      ok: true,
      containers: parseContainerListOutput(normalized.engine, result.stdout),
    };
  } catch (error) {
    const hostLabel = normalized.host_access.kind === 'ssh_host'
      ? ` on ${normalized.host_access.ssh.ssh_destination}`
      : '';
    const targetLabel = normalized.host_access.kind === 'ssh_host'
      ? desktopSSHAuthority(normalized.host_access.ssh)
      : 'Local Host';
    const permissionDenied = containerRuntimeCommandFailureStatus(error) === 'no_permission';
    const failure = desktopFailureFromError(error, {
      code: 'runtime_host_command_failed',
      title: 'Container List Failed',
      summary: `Desktop could not list running ${normalized.engine} containers${hostLabel}.`,
      recoveryHint: permissionDenied
        ? `Grant the SSH user permission to access ${normalized.engine} (for example, the Docker socket), or use an SSH account with container-engine access, then refresh and try again.`
        : normalized.host_access.kind === 'ssh_host'
        ? 'Check the SSH host, ~/.ssh/config alias, VPN, network connection, and authentication method.'
        : 'Check that the container engine is installed and running on this device.',
      targetLabel,
    });
    return {
      ok: false,
      message: failure.summary,
      failure,
    };
  }
}

async function performDesktopLauncherAction(request: DesktopLauncherActionRequest): Promise<DesktopLauncherActionResult> {
  if (developmentCredentialRecovery && request.kind !== 'migrate_development_credentials' && request.kind !== 'close_launcher_or_quit') {
    return launcherActionFailure('action_invalid', 'global', 'Development credentials require migration.');
  }
  switch (request.kind) {
    case 'migrate_development_credentials': {
      if (!developmentCredentialRecovery?.can_migrate) {
        return launcherActionFailure('action_invalid', 'global', 'Development credential migration is unavailable.');
      }
      let preferences: DesktopPreferences;
      try {
        preferencesCodec(true);
        preferences = await loadDesktopPreferencesCached();
      } catch (error) {
        developmentCredentialRecovery = {
          can_migrate: !(error instanceof DevelopmentSecretStorageError) || error.canMigrate,
          failed: true,
        };
        broadcastDesktopWelcomeSnapshots();
        return launcherActionFailure('action_invalid', 'global', 'Development credential migration failed. Existing credentials were preserved.');
      }
      developmentCredentialRecovery = undefined;
      updateControlPlaneSyncPoller();
      updateGatewaySyncPoller();
      updateWelcomeRuntimePoller();
      broadcastDesktopWelcomeSnapshots();
      await completeDesktopStartup(preferences);
      return launcherActionSuccess('saved_environment');
    }
    case 'open_local_environment':
      return request.document ? openDocumentFromLauncher(request, request.document) : openLocalEnvironmentFromLauncher(request);
    case 'open_remote_environment':
      return openRemoteEnvironmentFromLauncher(request);
    case 'open_ssh_environment':
      return openSSHEnvironmentFromLauncher(request);
    case 'prepare_environment_open':
      return launcherActionFailure(
        'action_invalid',
        'environment',
        'Open connection preparation is started by the Open action.',
        {
          environmentID: request.environment_id,
        },
      );
    case 'start_environment_runtime':
      return startEnvironmentRuntimeFromLauncher(request);
    case 'restart_environment_runtime':
      return restartEnvironmentRuntimeFromLauncher(request);
    case 'update_environment_runtime':
      return updateEnvironmentRuntimeFromLauncher(request);
    case 'manage_desktop_update':
      return manageDesktopUpdateFromLauncher(request);
    case 'connect_cloud_runtime':
      return connectProviderRuntimeFromLauncher(request);
    case 'disconnect_cloud_runtime':
      return disconnectProviderRuntimeFromLauncher(request);
    case 'cancel_launcher_operation':
      return cancelLauncherOperationFromLauncher(request);
    case 'dismiss_launcher_operation':
      return dismissLauncherOperationFromLauncher(request);
    case 'stop_environment_runtime':
      return stopEnvironmentRuntimeFromLauncher(request);
    case 'refresh_environment_runtime':
      return refreshEnvironmentRuntimeFromLauncher(request);
    case 'refresh_all_environment_runtimes':
      return refreshAllEnvironmentRuntimesFromLauncher();
    case 'start_control_plane_connect':
      return startControlPlaneConnectFromLauncher(request);
    case 'set_provider_environment_pinned':
      await setCloudEnvironmentPinnedFromWelcome(request.environment_id, request.pinned);
      return launcherActionSuccess('saved_environment');
    case 'set_environment_registration_pinned':
      await setEnvironmentRegistrationPinnedFromWelcome(request.registration_ref, request.pinned);
      return launcherActionSuccess('saved_environment');
    case 'open_environment_settings': {
      return openUtilityWindow('launcher', {
        surface: 'environment_settings',
        selectedEnvironmentID: request.environment_id,
        stealAppFocus: true,
      });
    }
    case 'open_flower':
      if (desktopPlatformCapabilities.wsl_environment) {
        try {
          await ensureRuntimeFlowerRecord();
        } catch (error) {
          const code = runtimeFlowerErrorFromUnknown(error).code;
          if (code !== 'runtime_update_required' && code !== 'desktop_update_required') {
            await openUtilityWindow('launcher', {
              surface: 'connect_environment',
              issue: null,
              stealAppFocus: true,
            });
            return launcherActionFailure(
              'runtime_not_ready',
              'global',
              error instanceof Error ? error.message : String(error),
              { shouldRefreshSnapshot: true },
            );
          }
        }
      }
      return openUtilityWindow('launcher', {
        surface: 'flower',
        issue: null,
        stealAppFocus: true,
      }).then((result) => (
        result.ok ? launcherActionSuccess('opened_flower', { utilityWindowKind: 'launcher' }) : result
      ));
    case 'open_environment_center':
      return openUtilityWindow('launcher', {
        surface: 'connect_environment',
        issue: null,
        stealAppFocus: true,
      }).then((result) => (
        result.ok ? launcherActionSuccess('opened_environment_center', { utilityWindowKind: 'launcher' }) : result
      ));
    case 'focus_environment_window':
      return focusEnvironmentWindow(request.session_key);
    case 'open_provider_environment':
      return openCloudEnvironmentFromLauncher(request);
    case 'open_gateway_environment':
      return openGatewayEnvironmentFromLauncher(request);
    case 'refresh_control_plane':
      return refreshControlPlaneFromLauncher(request);
    case 'sign_out_control_plane':
      return signOutControlPlaneFromLauncher(request);
    case 'upsert_gateway':
      try {
        const record = await upsertGatewayFromLauncher(request);
        if (record.trust_profile) {
          await syncGatewayRecord(record, { force: true, priority: 'foreground', mode: 'refresh_catalog', startPolicy: 'require_ready' }).catch(() => undefined);
        }
        return { ...launcherActionSuccess('saved_gateway'), connection_id: record.connection_id };
      } catch (error) {
        let saved: GatewayRecord | null = null;
        try {
          const gatewayID = compact(request.connection_id) || stableGatewayID(gatewayBindingAudience(gatewayConnectionFromSetup(request)));
          saved = await gatewayStore().get(gatewayID);
        } catch { /* Invalid coordinates or unavailable storage must retain the original failure. */ }
        if (saved && error instanceof GatewayServiceStartRequiredError) {
          const failure = gatewayActionFailure(saved, error);
          if (!failure.continuation_action) return failure;
          return { ...failure, failure: desktopOperationFailurePresentation({
            code: 'operation_failed', title: 'Gateway service required',
            titleKey: 'environmentCenter.gatewayPanelFactGatewayService',
            summary: 'Gateway connection saved. Start this Gateway, then save again to authorize management permissions.',
            summaryKey: 'gatewayAccess.setupServiceRequired', targetLabel: saved.display_name,
          }) };
        }
        return launcherActionFailure(
          'action_invalid',
          'dialog',
          String(redactGatewayDiagnosticValue(error instanceof Error ? error.message : String(error))),
          { shouldRefreshSnapshot: true, gatewayID: saved?.connection_id,
            failure: desktopOperationFailurePresentation({ code: 'operation_failed', title: 'Gateway setup failed',
              titleKey: 'connectionDialog.addGatewayTitle', summary: 'Gateway setup could not finish. Review the details, correct the connection, and retry.',
              summaryKey: 'gatewayAccess.setupFailed',
              detail: String(redactGatewayDiagnosticValue(error instanceof Error ? error.message : String(error))),
              diagnostics: isDesktopOperationFailureError(error)
                ? (redactGatewayDiagnosticValue(error.presentation) as DesktopOperationFailurePresentation).diagnostics : undefined,
            }) },
        );
      }
    case 'pair_gateway':
    case 'sync_gateway':
      return pairGatewayFromLauncher(request);
    case 'refresh_gateway':
      return refreshGatewayFromLauncher(request);
    case 'check_gateway':
      return checkGatewayFromLauncher(request);
    case 'set_gateway_enabled':
      return setGatewayEnabledFromLauncher(request);
    case 'manage_runtime_cloud':
      return manageRuntimeCloudFromLauncher(request);
    case 'manage_runtime_gateway':
      return manageRuntimeGatewayFromLauncher(request);
    case 'close_runtime_gateway':
      return launcherActionFailure('action_invalid', 'environment', 'Gateway dialog closure requires its owning window.');
    case 'start_gateway':
    case 'stop_gateway':
    case 'restart_gateway':
    case 'reinstall_gateway':
    case 'update_gateway':
      return runGatewayServiceActionFromLauncher(request);
    case 'preview_reinstall_target':
      return previewReinstallTargetFromLauncher(request);
    case 'reinstall_target':
      return reinstallTargetFromLauncher(request);
    case 'refresh_gateway_catalog':
      return refreshGatewayCatalogFromLauncher(request);
    case 'refresh_gateway_status':
      return refreshGatewayStatusFromLauncher(request);
    case 'delete_gateway': {
      const snapshot = await buildCurrentDesktopWelcomeSnapshot('launcher');
      const removed = snapshot.environments.filter(entry => entry.connection_id === request.connection_id);
      if (removed.some(entry => removalNeedsAccessReplacement(entry, removed.map(candidate => candidate.id)))) {
        return launcherActionFailure('action_invalid', 'gateway', 'Choose replacement default connections before removing this Gateway.', {
          failure: desktopOperationFailurePresentation({ code: 'operation_failed', title: 'Choose connection', titleKey: 'gatewayAccess.chooseDefault',
            summary: 'Choose replacement default connections before removing this Gateway.', summaryKey: 'gatewayAccess.removeGatewayDefaultHint' }),
        });
      }
      await deleteGatewayFromLauncher(request.connection_id);
      return launcherActionSuccess('deleted_gateway');
    }
    case 'upsert_environment_registration':
      try {
        return await upsertEnvironmentRegistrationFromWelcome(request.registration);
      } catch (error) {
        return launcherActionFailure(
          'action_invalid',
          'dialog',
          error instanceof Error ? error.message : String(error),
        );
      }
    case 'acknowledge_gateway_operation':
    case 'issue_gateway_access_code':
    case 'list_gateway_clients':
    case 'revoke_gateway_client':
    case 'invite_gateway_runtime':
    case 'update_gateway_endpoints':
    case 'update_gateway_network_settings':
    case 'remove_gateway_member':
    case 'reevaluate_gateway_egress':
    case 'update_gateway_policy':
    case 'update_gateway_members':
      return manageRuntimeAttachmentFromLauncher(request);
    case 'set_environment_access_route': {
      const snapshot = await buildCurrentDesktopWelcomeSnapshot('launcher');
      await mutateDesktopPreferences(current => selectEnvironmentAccessRoute(current, snapshot.environments, request.environment_id, request.route_id));
      return launcherActionSuccess('saved_environment', { environmentID: request.environment_id });
    }
    case 'delete_environment_registration':
      return deleteEnvironmentRegistrationFromWelcome(request.registration_ref, request.replacement_route_id);
    case 'close_launcher_or_quit':
      if (openSessionSummaries().length <= 0) {
        await requestQuit();
        return launcherActionSuccess('quit_app');
      }
      await closeUtilityWindow('launcher');
      return launcherActionSuccess('closed_launcher', {
        utilityWindowKind: 'launcher',
      });
    default: {
      const exhaustive: never = request;
      throw new Error(`Unsupported desktop launcher action: ${JSON.stringify(exhaustive)}`);
    }
  }
}

function senderUtilityWindowKind(webContentsID: number): DesktopUtilityWindowKind {
  return utilityWindowKindByWebContentsID.get(webContentsID) ?? 'launcher';
}

const nativeFlowerOwners = new Map<number, DesktopSessionRecord>();
function ownedWindowAskMenuItems(source: WebContents, params: Electron.ContextMenuParams): Electron.MenuItemConstructorOptions[] {
  const owner = nativeFlowerOwners.get(source.id) ?? sessionRecordForWebContentsID(source.id);
  const root = owner && !owner.closing ? liveTrackedBrowserWindow(owner.root_window) : null;
  if (!root || root.webContents === source) return [];
  const sourceURL = source.getURL();
  const selection = Array.from(params.selectionText || '').slice(0, 6000).join('');
  return [{ id: 'assistant.ask.flower', label: createDesktopI18n(desktopLanguageState().getSnapshot().resolved_locale).t('environmentCenter.askFlowerCardTitle'),
    click: () => { if (!source.isDestroyed() && source.getURL() === sourceURL) askFlowerFromOwnedWindow(source, owner ?? undefined, selection); } }];
}

// One ephemeral origin per receiving shell. Nothing is captured until its button is clicked.
const flowerWindowOrigins = new Map<number, { id: string; source: WebContents; url: string; record: DesktopSessionRecord; metadata: DesktopAskFlowerSource }>();
function clearFlowerWindowOrigin(this: WebContents): void { flowerWindowOrigins.delete(this.id); }
function attachAskFlowerShortcut(source: WebContents, record: DesktopSessionRecord): void {
  source.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.shift || input.alt || !(input.meta || input.control) || input.key.toLowerCase() !== 'j') return;
    event.preventDefault(); askFlowerFromOwnedWindow(source, record);
  });
}
function askFlowerFromOwnedWindow(source: WebContents, owner?: DesktopSessionRecord, selection = ''): void {
  const record = owner ?? sessionRecordForWebContentsID(source.id);
  const root = record && !record.closing ? liveTrackedBrowserWindow(record.root_window) : null;
  if (!root || !record || root.webContents === source || source.isDestroyed()) return;
  const preview = sessionRecordForWebContentsID(source.id) === record && isAllowedSessionNavigation(record.session_key, source.getURL())
    && isSessionFilePreviewURL(source.getURL(), record.entry_url);
  if (preview) {
    source.send(ASK_FLOWER_SOURCE_CHANNEL, { id: crypto.randomUUID(), title: source.getTitle(), url: '', captured_at_ms: Date.now() });
    return;
  }
  // Repeated invocations focus the existing draft without replacing its source.
  const current = flowerWindowOrigins.get(root.webContents.id);
  if (current?.record === record) {
    root.webContents.send(ASK_FLOWER_SOURCE_CHANNEL, current.metadata);
    root.show(); root.focus(); return;
  }
  const url = source.getURL();
  let publicURL: string;
  try { const parsed = new URL(url); parsed.username = ''; parsed.password = ''; parsed.search = ''; parsed.hash = ''; publicURL = ['http:', 'https:'].includes(parsed.protocol) ? parsed.toString() : ''; }
  catch { publicURL = ''; }
  const id = crypto.randomUUID();
  root.webContents.removeListener('destroyed', clearFlowerWindowOrigin);
  root.webContents.once('destroyed', clearFlowerWindowOrigin);
  root.webContents.removeListener('did-navigate', clearFlowerWindowOrigin);
  root.webContents.once('did-navigate', clearFlowerWindowOrigin);
  const metadata = { id, title: source.getTitle().slice(0, 512), url: publicURL, captured_at_ms: Date.now(), ...(selection ? { selection } : {}) };
  flowerWindowOrigins.set(root.webContents.id, { id, source, url, record, metadata });
  root.webContents.send(ASK_FLOWER_SOURCE_CHANNEL, metadata);
  root.show(); root.focus();
}

function sessionRecordForWebContentsID(webContentsID: number): DesktopSessionRecord | null {
  const sessionKey = sessionKeyByWebContentsID.get(webContentsID);
  if (!sessionKey) {
    return null;
  }
  return sessionsByKey.get(sessionKey) ?? null;
}

function installDesktopDiagnosticsHooks(
  webSession: Session,
  webServiceForwardID?: string,
  loopbackGateway?: WebServiceLoopbackGateway,
  graphicalWindow = false,
  ownerPartition?: string,
): void {
  if (desktopDiagnosticsHookSessions.has(webSession)) {
    return;
  }
  desktopDiagnosticsHookSessions.add(webSession);
  const requestOwner = (contentsID: number) => {
    if (contentsID >= 0) return sessionRecordForWebContentsID(contentsID);
    // Child workers have no webContents ID. Their isolated network partition
    // retains the same Runtime owner and request-origin restrictions.
    return ownerPartition
      ? [...sessionsByKey.values()].find(record => record.session_partition === ownerPartition) ?? null
      : null;
  };
  webSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const contentsID = (details as { webContentsId?: number }).webContentsId ?? -1;
    const sessionRecord = requestOwner(contentsID);
    const diagnosticHeaders = sessionRecord?.diagnostics.startRequest({
      requestID: details.id,
      method: details.method,
      url: details.url,
      requestHeaders: details.requestHeaders as Record<string, string | string[]>,
    });
    if (!sessionRecord) {
      callback({});
      return;
    }
    const requestHeaders = desktopPrivateBridgeRequestHeaders(
      sessionRecord.transport,
      sessionRecord.startup,
      details.url,
      diagnosticHeaders ?? details.requestHeaders as Record<string, string | string[]>,
      {
        webServiceForwardID, graphicalWindow,
        ...desktopRequestSourceScope(details, sessionRecord.startup),
        verifiedLocalHost: sessionRecord.target.kind === 'local_environment' && sessionRecord.target.route === 'local_host' && sessionRecord.transport.kind === 'native_local_bridge',
        tessivenSource: tessivenHostFor(sessionRecord.startup)?.host.source(),
        trustedEnvAppFrame: (contentsID === sessionRecord.root_window.webContentsID
          || [...sessionRecord.child_windows.values()].some(window => window.webContentsID === contentsID))
          && details.frame?.parent === null
          && details.frame.url.startsWith(new URL('/_redeven_proxy/env/', sessionRecord.transport.baseURL).toString()),
      },
    );
    for (const name of Object.keys(requestHeaders)) {
      if (name.toLowerCase() === loopbackGateway?.authorization_header.toLowerCase()) delete requestHeaders[name];
    }
    if (loopbackGateway && isDesktopLoopbackWebServiceURL(details.url, loopbackGateway.origin)) {
      requestHeaders[loopbackGateway.authorization_header] = loopbackGateway.authorization_token;
    }
    callback({ requestHeaders });
  });
  webSession.webRequest.onCompleted((details) => {
    const sessionRecord = requestOwner((details as { webContentsId?: number }).webContentsId ?? -1);
    if (!sessionRecord) {
      return;
    }
    void sessionRecord.diagnostics.completeRequest({
      requestID: details.id,
      url: details.url,
      statusCode: details.statusCode,
      responseHeaders: details.responseHeaders as Record<string, string | string[]> | undefined,
      fromCache: details.fromCache,
    });
    if (shouldFailDesktopSessionMainDocument({
      lifecycle: sessionRecord.lifecycle,
      resourceType: details.resourceType,
      statusCode: details.statusCode,
      webContentsID: (details as { webContentsId?: number }).webContentsId ?? -1,
      rootWebContentsID: sessionRecord.root_window.webContentsID,
    })) {
      const transport = sessionRecord.transport;
      const diagnostics: NonNullable<DesktopOperationFailurePresentation['diagnostics']> = [
        { channel: 'transport', label: 'Transport', text: transport.kind },
        {
          channel: 'proxy_policy',
          label: 'Proxy policy',
          text: transport.proxyPolicy,
        },
        {
          channel: 'http_status',
          label: 'HTTP status',
          text: String(details.statusCode),
        },
      ];
      void failOpeningSession(
        sessionRecord,
        transport.proxyPolicy === 'direct'
          ? localDesktopTransportFailure(
              sessionRecord.target.label,
              `The protected local transport returned HTTP ${details.statusCode}.`,
              diagnostics,
            )
          : new DesktopOperationFailureError(desktopOperationFailurePresentation({
              code: 'environment_open_failed',
              title: 'Environment Open Failed',
              titleKey: 'progress.environmentOpenFailedTitle',
              summary: `Desktop could not open "${sessionRecord.target.label}".`,
              summaryKey: 'progress.environmentOpenFailedSummary',
              targetLabel: sessionRecord.target.label,
              diagnostics,
            })),
      );
    }
  });
  webSession.webRequest.onErrorOccurred((details) => {
    const sessionRecord = requestOwner((details as { webContentsId?: number }).webContentsId ?? -1);
    if (!sessionRecord) {
      return;
    }
    void sessionRecord.diagnostics.failRequest({
      requestID: details.id,
      url: details.url,
      error: details.error,
    });
    failNativeLocalSessionTransport(sessionRecord, details);
  });
}

async function restoreBestAvailableWindow(options?: Readonly<{ stealAppFocus?: boolean }>): Promise<void> {
  if (focusUtilityWindow('launcher', options)) {
    return;
  }
  if (lastFocusedSessionKey && focusEnvironmentSession(lastFocusedSessionKey, options)) {
    return;
  }
  const firstSession = sessionsByKey.values().next().value as DesktopSessionRecord | undefined;
  if (firstSession && focusEnvironmentSession(firstSession.session_key, options)) {
    return;
  }
  await openDesktopWelcomeWindow({
    entryReason: 'app_launch',
    stealAppFocus: options?.stealAppFocus,
  });
}

async function shutdownDesktopWindowsAndSessions(): Promise<void> {
  for (const operation of runtimeLifecycleCoordinator.operations()) {
    const launcherOperation = launcherOperations.get(operation.operation_key);
    if (!launcherOperation || launcherOperation.cancelable === true) {
      const reason = 'Redeven Desktop is quitting and canceling this runtime lifecycle operation.';
      launcherOperations.cancel(operation.operation_key, reason);
      runtimeLifecycleCoordinator.cancel(operation.target_key, new DOMException(reason, 'AbortError'));
    }
  }
  await runtimeLifecycleCoordinator.waitForAll();
  await browserPackages.close();
  for (const pending of runtimeRestartWindows.values()) {
    pending.handoff.dispose();
    liveTrackedBrowserWindow(pending.previous.root_window)?.destroy();
  }
  runtimeRestartWindows.clear();
  const sessionClosePromises = [...sessionsByKey.keys()].map((sessionKey) => finalizeSessionClosure(sessionKey));
  sshRuntimeMaintenanceByKey.clear();
  runtimePlacementMaintenanceByTargetID.clear();
  for (const kind of UTILITY_WINDOW_KINDS) {
    const windowRecord = utilityWindows.get(kind) ?? null;
    const win = liveTrackedBrowserWindow(windowRecord);
    if (!windowRecord || !win) {
      if (windowRecord) {
        utilityWindowKindByWebContentsID.delete(windowRecord.webContentsID);
      }
      utilityWindows.delete(kind);
      continue;
    }
    utilityWindows.delete(kind);
    utilityWindowKindByWebContentsID.delete(windowRecord.webContentsID);
    if (!win.isDestroyed()) {
      win.destroy();
    }
  }
  await Promise.allSettled(sessionClosePromises);
  await Promise.allSettled([...sessionCloseTasks.values()]);
  await runtimePlacementBridgeRegistry.retireAll().catch(() => undefined);
  await remoteDesktopDeployment.dispose();
  await desktopSSHTransportManager.dispose();
}

type DesktopDeepLinkRequest =
  | Readonly<{ kind: 'open_flower_model_import' }>
  | Readonly<{
      kind: 'connect_control_plane';
      cloud_origin: string;
      cloud_id?: string;
    }>
  | Readonly<{
      kind: 'open_provider_environment';
      cloud_origin: string;
      cloud_id?: string;
      env_public_id: string;
      access_point_origin: string;
      label?: string;
    }>
  | Readonly<{
      kind: 'authorized_control_plane';
      cloud_origin: string;
      state: string;
      authorization_code: string;
    }>;

function detectDesktopDeepLink(argv: readonly string[]): string | null {
  return argv.find((value) => String(value ?? '').trim().toLowerCase().startsWith(`${DESKTOP_PROTOCOL_SCHEME}://`)) ?? null;
}

function parseDesktopDeepLink(rawURL: string): DesktopDeepLinkRequest | null {
  try {
    const parsed = new URL(String(rawURL ?? '').trim());
    if (parsed.protocol !== `${DESKTOP_PROTOCOL_SCHEME}:`) {
      return null;
    }

    if (parsed.href === `${DESKTOP_PROTOCOL_SCHEME}://flower/models/import`) {
      return { kind: 'open_flower_model_import' };
    }

    if (parsed.hostname === 'control-plane' && parsed.pathname === '/connect') {
      const cloudOrigin = String(parsed.searchParams.get('cloud_origin') ?? '').trim();
      if (cloudOrigin === '') {
        return null;
      }
      return {
        kind: 'connect_control_plane',
        cloud_origin: cloudOrigin,
        cloud_id: String(parsed.searchParams.get('cloud_id') ?? '').trim() || undefined,
      };
    }

    if (parsed.hostname === 'control-plane' && parsed.pathname === '/open') {
      const cloudOrigin = String(parsed.searchParams.get('cloud_origin') ?? '').trim();
      const accessPointOrigin = String(parsed.searchParams.get('access_point_origin') ?? '').trim();
      const envPublicID = String(parsed.searchParams.get('env_public_id') ?? '').trim();
      const label = String(parsed.searchParams.get('label') ?? '').trim();
      if (cloudOrigin === '' || accessPointOrigin === '' || envPublicID === '') {
        return null;
      }
      return {
        kind: 'open_provider_environment',
        cloud_origin: cloudOrigin,
        cloud_id: String(parsed.searchParams.get('cloud_id') ?? '').trim() || undefined,
        env_public_id: envPublicID,
        access_point_origin: accessPointOrigin,
        label: label || undefined,
      };
    }

    if (parsed.hostname === 'control-plane' && parsed.pathname === '/authorized') {
      const cloudOrigin = String(parsed.searchParams.get('cloud_origin') ?? '').trim();
      const state = String(parsed.searchParams.get('state') ?? '').trim();
      const authorizationCode = String(parsed.searchParams.get('authorization_code') ?? '').trim();
      if (cloudOrigin === '' || state === '' || authorizationCode === '') {
        return null;
      }
      return {
        kind: 'authorized_control_plane',
        cloud_origin: cloudOrigin,
        state,
        authorization_code: authorizationCode,
      };
    }
  } catch {
    return null;
  }

  return null;
}

async function connectControlPlaneFromDeepLink(
  request: Extract<DesktopDeepLinkRequest, Readonly<{ kind: 'connect_control_plane' }>>,
): Promise<void> {
  await startControlPlaneAuthorization({
    cloudOrigin: request.cloud_origin,
    expectedProviderID: request.cloud_id,
  });
  resetLauncherIssueState();
  broadcastDesktopWelcomeSnapshots();
}

async function openCloudEnvironmentFromDeepLink(
  request: Extract<DesktopDeepLinkRequest, Readonly<{ kind: 'open_provider_environment' }>>,
): Promise<void> {
  let preferences = await loadDesktopPreferencesCached();
  let controlPlane = request.cloud_id
    ? savedControlPlaneByIdentity(preferences, request.cloud_origin, request.cloud_id)
    : savedControlPlaneByOrigin(preferences, request.cloud_origin);
  if (!controlPlane) {
    await startControlPlaneAuthorization({
      cloudOrigin: request.cloud_origin,
      expectedProviderID: request.cloud_id,
      requestedEnvPublicID: request.env_public_id,
      requestedAccessPointOrigin: request.access_point_origin,
      label: request.label,
    });
    resetLauncherIssueState();
    broadcastDesktopWelcomeSnapshots();
    return;
  }

  try {
    let environment = findCloudEnvironmentForAccessPointRoute(
      preferences,
      controlPlane,
      request.env_public_id,
      request.access_point_origin,
    );
    if (!environment) {
      const synced = await syncSavedControlPlaneAccountWithState(
        controlPlane.cloud.cloud_origin,
        controlPlane.cloud.cloud_id,
        { force: true },
      );
      preferences = synced.preferences;
      controlPlane = synced.controlPlane;
      environment = findCloudEnvironmentForAccessPointRoute(
        preferences,
        controlPlane,
        request.env_public_id,
        request.access_point_origin,
      );
    }
    if (!environment) {
      throw new Error('Desktop could not find this provider environment in the selected access point.');
    }
    const authorized = await ensureControlPlaneAccessToken(preferences, controlPlane);
    const accessPoint = providerAccessPointForEnvironment(authorized.controlPlane, environment);
    const openSession = await requestDesktopOpenSession(
      authorized.controlPlane.cloud,
      accessPoint,
      authorized.accessToken,
      request.env_public_id,
    );
    const result = await openCloudEnvironmentWithOpenSession({
      cloudOrigin: authorized.controlPlane.cloud.cloud_origin,
      cloudID: authorized.controlPlane.cloud.cloud_id,
      envPublicID: request.env_public_id,
      remoteSessionURL: openSession.remote_session_url,
      label: request.label,
    });
    if (!result.ok) {
      throw new Error(result.message);
    }
    resetLauncherIssueState();
  } catch (error) {
    if (!controlPlaneAuthorizationNeedsReconnect(error)) {
      throw error;
    }
    await startControlPlaneAuthorization({
      cloudOrigin: controlPlane.cloud.cloud_origin,
      expectedProviderID: controlPlane.cloud.cloud_id,
      requestedEnvPublicID: request.env_public_id,
      requestedAccessPointOrigin: request.access_point_origin,
      label: request.label,
      displayLabel: controlPlane.display_label,
    });
    resetLauncherIssueState();
    broadcastDesktopWelcomeSnapshots();
  }
}

async function completeControlPlaneAuthorizationFromDeepLink(
  request: Extract<DesktopDeepLinkRequest, Readonly<{ kind: 'authorized_control_plane' }>>,
): Promise<void> {
  const pendingAuthorization = consumePendingControlPlaneAuthorization(request.state);
  if (!pendingAuthorization) {
    throw new Error('Desktop failed to match the provider authorization state.');
  }
  if (normalizeControlPlaneOrigin(request.cloud_origin) !== pendingAuthorization.cloud_origin) {
    throw new Error('Desktop failed to match the provider authorization target.');
  }

  const preferences = await loadDesktopPreferencesCached();
  const connected = await saveAuthorizedControlPlane(
    preferences,
    pendingAuthorization.cloud_origin,
    pendingAuthorization.cloud_id,
    request.authorization_code,
    pendingAuthorization.code_verifier,
    pendingAuthorization.display_label,
  );
  resetLauncherIssueState();

  if (!pendingAuthorization.requested_env_public_id || !pendingAuthorization.requested_access_point_origin) {
    await openDesktopWelcomeWindow({
      entryReason: openSessionSummaries().length > 0 ? 'switch_environment' : 'app_launch',
      stealAppFocus: true,
    });
    return;
  }

  const authorized = await ensureControlPlaneAccessToken(connected.preferences, connected.controlPlane);
  const environment = findCloudEnvironmentForAccessPointRoute(
    authorized.preferences,
    authorized.controlPlane,
    pendingAuthorization.requested_env_public_id,
    pendingAuthorization.requested_access_point_origin,
  );
  if (!environment) {
    throw new Error('Desktop could not find this provider environment in the selected access point.');
  }
  const accessPoint = providerAccessPointForEnvironment(authorized.controlPlane, environment);
  const openSession = await requestDesktopOpenSession(
    authorized.controlPlane.cloud,
    accessPoint,
    authorized.accessToken,
    pendingAuthorization.requested_env_public_id,
  );
  const result = await openCloudEnvironmentWithOpenSession({
    cloudOrigin: authorized.controlPlane.cloud.cloud_origin,
    cloudID: authorized.controlPlane.cloud.cloud_id,
    envPublicID: pendingAuthorization.requested_env_public_id,
    remoteSessionURL: openSession.remote_session_url,
    label: pendingAuthorization.label,
  });
  if (!result.ok) {
    throw new Error(result.message);
  }
}

async function handleDesktopDeepLink(rawURL: string): Promise<void> {
  const request = parseDesktopDeepLink(rawURL);
  if (!request) {
    await openDesktopWelcomeWindow({
      entryReason: 'connect_failed',
      issue: buildControlPlaneIssue('control_plane_invalid', 'Desktop received an invalid provider link.'),
      stealAppFocus: true,
    });
    return;
  }

  try {
    if (request.kind === 'open_flower_model_import') {
      await openUtilityWindow('launcher', { surface: 'flower', issue: null, focusFlowerSettings: true, stealAppFocus: true });
      return;
    }

    if (request.kind === 'connect_control_plane') {
      await connectControlPlaneFromDeepLink(request);
      return;
    }

    if (request.kind === 'authorized_control_plane') {
      await completeControlPlaneAuthorizationFromDeepLink(request);
      return;
    }

    await openCloudEnvironmentFromDeepLink(request);
  } catch (error) {
    await openDesktopWelcomeWindow({
      entryReason: 'connect_failed',
      issue: controlPlaneIssueForError(
        error,
        'Desktop failed to process the provider link.',
      ),
      stealAppFocus: true,
    });
  }
}

function queueDesktopDeepLink(rawURL: string): void {
  const clean = String(rawURL ?? '').trim();
  if (clean === '') {
    return;
  }
  pendingDesktopDeepLinks.push(clean);
  if (!app.isReady() || developmentCredentialRecovery) {
    return;
  }
  const nextURL = pendingDesktopDeepLinks.shift();
  if (nextURL) {
    void handleDesktopDeepLink(nextURL);
  }
}

function registerDesktopProtocolClient(): void {
  try {
    if (process.defaultApp) {
      app.setAsDefaultProtocolClient(DESKTOP_PROTOCOL_SCHEME, process.execPath, [app.getAppPath()]);
      return;
    }
    app.setAsDefaultProtocolClient(DESKTOP_PROTOCOL_SCHEME);
  } catch {
    // Best-effort only. Installed app metadata remains the source of truth.
  }
}

const configuredDesktopTempRoot = resolveConfiguredDesktopTempRoot();
if (configuredDesktopTempRoot) {
  mkdirSync(configuredDesktopTempRoot, { recursive: true, mode: 0o700 });
  app.setPath('temp', configuredDesktopTempRoot);
}
const configuredDesktopUserDataRoot = resolveConfiguredDesktopUserDataRoot();
if (configuredDesktopUserDataRoot) {
  mkdirSync(configuredDesktopUserDataRoot, { recursive: true, mode: 0o700 });
  app.setPath('userData', configuredDesktopUserDataRoot);
  app.setPath('sessionData', path.join(configuredDesktopUserDataRoot, 'session-data'));
}
const configuredDesktopCacheRoot = resolveConfiguredDesktopCacheRoot();
if (configuredDesktopCacheRoot) {
  mkdirSync(configuredDesktopCacheRoot, { recursive: true, mode: 0o700 });
  app.setPath('cache', configuredDesktopCacheRoot);
}

if (!app.requestSingleInstanceLock()) {
  requestImmediateQuit();
} else {
  const initialDesktopDeepLink = detectDesktopDeepLink(process.argv);
  if (initialDesktopDeepLink) {
    pendingDesktopDeepLinks.push(initialDesktopDeepLink);
  }

  app.on('second-instance', (_event, argv) => {
    const deepLink = detectDesktopDeepLink(argv);
    if (deepLink) {
      queueDesktopDeepLink(deepLink);
      return;
    }
    void restoreBestAvailableWindow({ stealAppFocus: true });
  });
  app.on('open-url', (event, url) => {
    event.preventDefault();
    queueDesktopDeepLink(url);
  });

  const resourceCache = new DesktopResourceCache(path.join(desktopProductCacheRoot(), 'resource-cache'));
  ipcMain.handle(DESKTOP_RESOURCE_CACHE_CHANNEL, async (event, request: unknown) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    if (!record || record.closing || event.senderFrame !== event.sender.mainFrame || record.root_window.webContentsID !== event.sender.id) {
      throw new Error('Resource cache requires the active environment document');
    }
    const target = record.target;
    const account = target.kind === 'local_environment' && target.cloud_origin
      ? savedControlPlaneByIdentity(await loadDesktopPreferencesCached(), target.cloud_origin, target.cloud_id ?? '')?.account.user_public_id ?? '' : '';
    const owner = nativeCodeSpaceIdentity(target, 'env-resource-cache', account);
    return resourceCache.handle(owner, request);
  });
  ipcMain.on(DESKTOP_STATE_GET_CHANNEL, (event, key) => {
    const cleanKey = normalizeDesktopStateKey(key);
    event.returnValue = cleanKey ? desktopStateStore().getRendererItem(cleanKey) : null;
  });
  ipcMain.on(DESKTOP_STATE_SET_CHANNEL, (event, payload) => {
    const normalized = normalizeDesktopStateSetPayload(payload);
    if (normalized && !isProtectedAppearanceKey(normalized.key)) {
      desktopStateStore().setRendererItem(normalized.key, normalized.value);
    }
    event.returnValue = null;
  });
  ipcMain.on(DESKTOP_STATE_REMOVE_CHANNEL, (event, key) => {
    const cleanKey = normalizeDesktopStateKey(key);
    if (cleanKey && !isProtectedAppearanceKey(cleanKey)) {
      desktopStateStore().removeRendererItem(cleanKey);
    }
    event.returnValue = null;
  });
  ipcMain.on(DESKTOP_STATE_KEYS_CHANNEL, (event) => {
    event.returnValue = desktopStateStore().rendererKeys();
  });
  ipcMain.on(DESKTOP_SESSION_CONTEXT_GET_CHANNEL, (event) => {
    const sessionRecord = sessionRecordForWebContentsID(event.sender.id);
    event.returnValue = desktopSessionContextSnapshot(sessionRecord);
  });
  const currentRestartDocument = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent, generation: unknown): DesktopSessionRecord | null => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    return record && !record.closing && record.root_window.webContentsID === event.sender.id
      && event.senderFrame === event.sender.mainFrame && runtimeRestartDocumentMatches(event.senderFrame.url, record.entry_url)
      && generation === record.document_generation ? record : null;
  };
  ipcMain.on(SESSION_RESTART_INIT, (event) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    event.returnValue = record && !record.closing && record.root_window.webContentsID === event.sender.id
      && event.senderFrame === event.sender.mainFrame && runtimeRestartDocumentMatches(event.senderFrame.url, record.entry_url)
      ? record.document_generation : null;
  });
  ipcMain.on(SESSION_RESTART_REGISTER, (event, generation: unknown) => {
    const record = currentRestartDocument(event, generation);
    if (record?.runtime_target_key) record.restart_capable = true;
  });
  ipcMain.handle(SESSION_RESTART_SUBMIT, (event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return false;
    const { generation, ticket, state } = payload as Record<string, unknown>;
    const record = currentRestartDocument(event, generation);
    const pending = record && runtimeRestartWindows.get(record.root_window.webContentsID);
    return !!pending && pending.previous === record && pending.handoff.submit(record.document_generation, String(ticket), state);
  });
  ipcMain.handle(SESSION_RESTART_READ, (event, generation: unknown) => {
    const record = currentRestartDocument(event, generation);
    const pending = record && runtimeRestartWindows.get(record.root_window.webContentsID);
    return record && pending ? pending.handoff.read(record.document_generation) : null;
  });
  ipcMain.handle(SESSION_RESTART_RESTORED, (event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return false;
    const { generation, ticket } = payload as Record<string, unknown>;
    const record = currentRestartDocument(event, generation);
    const pending = record && runtimeRestartWindows.get(record.root_window.webContentsID);
    if (!record || !pending || !pending.handoff.restored(record.document_generation, String(ticket))) return false;
    resolveSessionInitialLoadWhenReady(record);
    return true;
  });
  ipcMain.on(DESKTOP_SESSION_TRANSPORT_RECOVERY_GET_CHANNEL, (event) => {
    const sessionRecord = sessionRecordForWebContentsID(event.sender.id);
    event.returnValue = sessionRecord?.transport_recovery_snapshot ?? null;
  });
  ipcMain.on(DESKTOP_SESSION_APP_READY_CHANNEL, (event, payload) => {
    const readyPayload = normalizeDesktopSessionAppReadyPayload(payload);
    if (!readyPayload) {
      return;
    }
    const sessionRecord = sessionRecordForWebContentsID(event.sender.id);
    if (!sessionRecord || event.senderFrame !== event.sender.mainFrame
      || sessionRecord.root_window.webContentsID !== event.sender.id
      || readyPayload.document_generation !== sessionRecord.document_generation) return;
    markSessionAppReady(sessionRecord, readyPayload);
  });
  ipcMain.handle(DESKTOP_SESSION_TRANSPORT_RECOVERY_STOP_CHANNEL, (event) => {
    const sessionRecord = sessionRecordForWebContentsID(event.sender.id);
    return sessionRecord?.transport_recovery_session?.stopRecovery() ?? false;
  });
  ipcMain.handle(DESKTOP_MODEL_SOURCE_RETRY_CHANNEL, async (event) => {
    if (event.senderFrame !== event.sender.mainFrame) return false;
    const session = sessionRecordForWebContentsID(event.sender.id);
    const lease = session && !session.closing && session.root_window.webContentsID === event.sender.id
      ? session.bridge_lease
      : utilityWindowKindByWebContentsID.has(event.sender.id) ? runtimeFlowerBridgeLease : undefined;
    if (!lease?.active) return false;
    await prepareDesktopModels(lease, true);
    return true;
  });
  ipcMain.handle(DESKTOP_SESSION_TRANSPORT_RECOVERY_RETRY_CHANNEL, (event) => {
    const sessionRecord = sessionRecordForWebContentsID(event.sender.id);
    return sessionRecord?.transport_recovery_session?.requestRecoveryNow() ?? false;
  });
  ipcMain.handle(DESKTOP_PROVIDER_SESSION_RENEW_CHANNEL, async (event) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    if (!record || record.closing || record.transport.kind !== 'provider_remote'
      || record.target.kind !== 'local_environment' || record.target.local_environment_kind !== 'controlplane'
      || record.root_window.webContentsID !== event.sender.id || event.senderFrame !== event.sender.mainFrame) return false;
    const origin = new URL(record.allowed_base_url).origin;
    if (!isCloudSessionRenewalDocument(event.senderFrame.url, origin)) return false;
    let renew = cloudSessionRenewals.get(record);
    if (!renew) {
      const target = record.target;
      renew = createCloudSessionRenewal({
        origin, envPublicID: target.env_public_id ?? '',
        isCurrent: () => !record.closing && liveSession(record.session_key) === record && !event.sender.isDestroyed(),
        requestOpenSession: async () => {
          const preferences = await loadDesktopPreferencesCached();
          const environment = findCloudEnvironmentByID(preferences, target.environment_id);
          if (!environment || environment.cloud_origin !== target.cloud_origin
            || environment.cloud_id !== target.cloud_id || environment.env_public_id !== target.env_public_id) {
            throw new Error('The Cloud environment is no longer authorized.');
          }
          return (await prepareProviderRemoteOpenSession(preferences, environment)).remoteSessionURL;
        },
        fetch: (url, init) => event.sender.session.fetch(url, init),
      });
      cloudSessionRenewals.set(record, renew);
    }
    return renew();
  });
  ipcMain.on(DESKTOP_THEME_GET_SNAPSHOT_CHANNEL, (event) => {
    event.returnValue = desktopRendererThemeSnapshot(desktopThemeState().getSnapshot());
  });
  const appearanceForSender = (event:Electron.IpcMainInvokeEvent) => {
    const session = sessionRecordForWebContentsID(event.sender.id);
    const url = event.sender.getURL();
    const trusted = utilityWindowKindByWebContentsID.has(event.sender.id) || (session && !session.closing && (
      (session.root_window.webContentsID === event.sender.id && isSessionRootScreenshotURL(url,session.entry_url)) ||
      (isAllowedSessionNavigation(session.session_key,url) && isSessionFilePreviewURL(url,session.entry_url))));
    if (!trusted || event.senderFrame !== event.sender.mainFrame) throw new Error('Desktop appearance requires a product window');
    return desktopThemeState();
  };
  const choiceReply = async (request:ReturnType<DesktopThemeState['setSource']>) => {
    try { return desktopRendererThemeSnapshot(await request); }
    catch (error) { if (error instanceof AppearanceError) return {appearanceFailure:error.reason}; throw error; }
  };
  ipcMain.handle(DESKTOP_THEME_SET_SOURCE_CHANNEL, (event, source) => choiceReply(appearanceForSender(event).setSource(source)));
  ipcMain.handle(DESKTOP_THEME_SET_SHELL_THEME_CHANNEL, (event, mode, presetName) => choiceReply(appearanceForSender(event).setShellTheme(mode,presetName)));
  ipcMain.handle(DESKTOP_THEME_SAVE_CUSTOM_CHANNEL, async (event, document, existingID) => desktopRendererThemeSnapshot(await appearanceForSender(event).saveCustomTheme(document,existingID)));
  ipcMain.handle(DESKTOP_THEME_REMOVE_CUSTOM_CHANNEL, async (event, id) => desktopRendererThemeSnapshot(await appearanceForSender(event).removeCustomTheme(id)));
  ipcMain.on(DESKTOP_LANGUAGE_GET_SNAPSHOT_CHANNEL, (event) => {
    event.returnValue = desktopLanguageState().getSnapshot();
  });
  ipcMain.on(DESKTOP_LANGUAGE_SET_PREFERENCE_CHANNEL, (event, preference) => {
    event.returnValue = desktopLanguageState().setPreference(preference);
  });
  ipcMain.handle(DESKTOP_UPDATE_GET_SNAPSHOT_CHANNEL, (): DesktopUpdateSnapshot => (
    app.isReady()
      ? desktopUpdateCoordinator().snapshot()
      : unsupportedDesktopUpdateSnapshot(app.getVersion())
  ));
  ipcMain.handle(DESKTOP_UPDATE_PERFORM_ACTION_CHANNEL, async (_event, action): Promise<DesktopUpdateActionResponse> => {
    const normalized = normalizeDesktopUpdateAction(action);
    if (!normalized) {
      return {
        ok: false,
        snapshot: desktopUpdateCoordinator().snapshot(),
        message: 'Invalid Desktop update action.',
      };
    }
    return desktopUpdateCoordinator().perform(normalized);
  });
  ipcMain.on(DESKTOP_WINDOW_CHROME_GET_SNAPSHOT_CHANNEL, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    event.returnValue = desktopWindowChromeSnapshotForWindow(win, process.platform);
  });

  ipcMain.handle(DESKTOP_DOWNLOAD_PREPARE_CHANNEL, async (event, request) => {
    const normalized = normalizeDesktopDownloadPrepareRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid desktop download request.',
      };
    }
    return desktopDownloadWriter.prepare(BrowserWindow.fromWebContents(event.sender), normalized);
  });
  ipcMain.handle(DESKTOP_DOWNLOAD_WRITE_CHANNEL, async (_event, request) => {
    const normalized = normalizeDesktopDownloadWriteRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid desktop download chunk.',
      };
    }
    return desktopDownloadWriter.write(normalized);
  });
  ipcMain.handle(DESKTOP_DOWNLOAD_COMPLETE_CHANNEL, async (_event, request) => {
    const normalized = normalizeDesktopDownloadCompleteRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid desktop download completion request.',
      };
    }
    return desktopDownloadWriter.complete(normalized.token);
  });
  ipcMain.handle(DESKTOP_DOWNLOAD_ABORT_CHANNEL, async (_event, request) => {
    const normalized = normalizeDesktopDownloadAbortRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid desktop download abort request.',
      };
    }
    return desktopDownloadWriter.abort(normalized);
  });
  ipcMain.handle(DESKTOP_DOWNLOAD_REVEAL_CHANNEL, async (_event, request) => {
    const normalized = normalizeDesktopDownloadActionRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid desktop download reveal request.',
      };
    }
    return desktopDownloadWriter.reveal(normalized.token);
  });
  ipcMain.handle(DESKTOP_DOWNLOAD_OPEN_CHANNEL, async (_event, request) => {
    const normalized = normalizeDesktopDownloadActionRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid desktop download open request.',
      };
    }
    return desktopDownloadWriter.open(normalized.token);
  });

  ipcMain.handle(DESKTOP_SECURITY_CHANNEL, async (event, input) => {
    let environmentID = '';
    try {
      if (!utilityWindowKindByWebContentsID.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame) throw new Error('Security settings require the Desktop settings window.');
      watchEnvironmentManagementWindow(event.sender);
      const parsed = parseDesktopSecurityRequest(input);
      const { environment_id, dialog_token: _dialogToken, ...request } = parsed;
      environmentID = environment_id;
      const data = await environmentSettingsConnections.use(event.sender.id, parsed, async record =>
        withEnvironmentAccessOwner(await loadDesktopPreferencesCached(), environment_id,
          desktopPlatformCapabilities.native_host_runtime, async owner => {
            await requireEnvironmentAccessHostAvailable(owner, refreshDesktopWSLDiscovery);
            const startup = owner.kind === 'local' ? await nativeAccessSettingsStartup() : record?.startup;
            requireEnvironmentAccessCompatible(startup ?? null);
            if (!startup?.runtime_control) throw new RuntimeControlError('SECURITY_START_REQUIRED', 'Start this Runtime to manage two-factor authentication.');
            return manageRuntimeSecurity(startup.runtime_control, request);
          }));
      return { ok: true, data };
    } catch (error) {
      const code = error instanceof RuntimeControlError ? error.code : 'SECURITY_UNAVAILABLE';
      if (code !== 'SETTINGS_CLOSED') {
        const connection = runtimePlacementBridgeRegistry.get(environmentID as DesktopRuntimeTargetID);
        console.warn('[redeven:security]', {
          environment_id: environmentID, stage: 'runtime_security', code,
          ...(connection ? { runtime_started_at: connection.startup.started_at_unix_ms,
            connection_generation: connection.session.getRecoverySnapshot().generation } : {}),
          ...(error instanceof RuntimeControlError && error.statusCode !== null ? { status_code: error.statusCode } : {}),
        });
      }
      return { ok: false, code };
    }
  });
  ipcMain.handle(DESKTOP_CERTIFICATE_CHANNEL, async (event, request) => {
    if (!utilityWindowKindByWebContentsID.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Certificate management requires the Desktop settings window.');
    }
    return manageEnvironmentCertificate(parseDesktopCertificateRequest(request), BrowserWindow.fromWebContents(event.sender) ?? undefined);
  });
  ipcMain.handle(LOAD_DESKTOP_SETTINGS_CHANNEL, async (event, request): Promise<DesktopSettingsResult> => {
    try {
      if (!utilityWindowKindByWebContentsID.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame) {
        throw new Error('Access settings require the Desktop settings window.');
      }
      const parsed = parseDesktopSettingsRequest(request);
      const { environment_id } = parsed;
      watchEnvironmentManagementWindow(event.sender);
      return await environmentSettingsConnections.use(event.sender.id, parsed, async record =>
        withEnvironmentAccessOwner(await loadDesktopPreferencesCached(), environment_id,
          desktopPlatformCapabilities.native_host_runtime, async owner => {
            await requireEnvironmentAccessHostAvailable(owner, refreshDesktopWSLDiscovery);
            return { ok: true, snapshot: await environmentAccessSnapshot(owner, await readEnvironmentAccess(owner, record)) };
          }));
    } catch (error) { return environmentSettingsFailure(error); }
  });
  ipcMain.handle(SAVE_DESKTOP_SETTINGS_CHANNEL, async (event, request: SaveDesktopSettingsRequest): Promise<SaveDesktopSettingsResult> => {
    try {
      if (!utilityWindowKindByWebContentsID.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame) {
        throw new Error('Access settings require the Desktop settings window.');
      }
      const parsed = parseDesktopSettingsRequest(request);
      const { environment_id } = parsed;
      watchEnvironmentManagementWindow(event.sender);
      if (!request.draft || typeof request.draft !== 'object') throw new Error('Access settings are missing.');
      return await environmentSettingsConnections.use(event.sender.id, parsed, async record =>
        withEnvironmentAccessOwner(await loadDesktopPreferencesCached(), environment_id,
          desktopPlatformCapabilities.native_host_runtime, async owner => {
          await requireEnvironmentAccessHostAvailable(owner, refreshDesktopWSLDiscovery);
          let saved: { access: RuntimeAccessSettings; startup: StartupReport | null };
          if (owner.kind === 'local') {
            saved = await saveLocalEnvironmentSettingsFromWelcome(request.draft);
          } else {
            const access = record ? await saveRuntimeAccessSettings(record.startup.runtime_control!, request.draft)
              : parseRuntimeAccessSettings(await runManagedRuntimeAuthority(owner.environment_id, ['access', 'set'], {
                local_ui_bind: request.draft.local_ui_bind, local_ui_protocol: request.draft.local_ui_protocol,
                local_ui_password_mode: request.draft.local_ui_password_mode, local_ui_password: request.draft.local_ui_password,
              }));
            saved = { access, startup: record?.startup ?? null };
          }
          broadcastDesktopWelcomeSnapshots();
          return { ok: true, snapshot: await environmentAccessSnapshot(owner, saved) };
        }));
    } catch (error) { return environmentSettingsFailure(error); }
  });
  ipcMain.handle(REQUEST_RUNTIME_FLOWER_CHANNEL, async (event, request: RuntimeFlowerRequest): Promise<RuntimeFlowerRequestResult> => {
    try {
      return await runtimeFlowerReads.run(event.sender, request, signal => requestRuntimeFlower(request, signal), event.senderFrame ? event.senderFrame.processId + ':' + event.senderFrame.frameToken : '');
    } catch (error) {
      return {
        ok: false,
        error: runtimeFlowerErrorFromUnknown(error),
        failureKind: error instanceof RuntimeFlowerTransportError ? 'transport_unknown' : 'local',
      };
    }
  });
  ipcMain.on(CANCEL_RUNTIME_FLOWER_READ_CHANNEL, (event, readID) => {
    runtimeFlowerReads.cancel(event.sender, readID, event.senderFrame ? event.senderFrame.processId + ':' + event.senderFrame.frameToken : '');
  });
  ipcMain.handle(START_RUNTIME_FLOWER_STREAM_CHANNEL, async (event, request): Promise<RuntimeFlowerStreamStartResult> => (
    startRuntimeFlowerStream(event.sender, request)
  ));
  ipcMain.on(CANCEL_RUNTIME_FLOWER_STREAM_CHANNEL, (event, streamID) => {
    cancelRuntimeFlowerStream(event.sender, streamID);
  });
  ipcMain.handle(PREPARE_RUNTIME_FLOWER_ATTACHMENT_CHANNEL, async (event, request): Promise<RuntimeFlowerAttachmentPrepareResponse> => {
    const normalized = normalizeRuntimeFlowerAttachmentPrepareRequest(request);
      if (!normalized)
        return {
          ok: false,
          message: 'Desktop received an invalid Redi attachment upload request.',
        };
    try {
      return await prepareRuntimeFlowerAttachmentUpload(event.sender, normalized);
    } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        };
    }
  });
  ipcMain.handle(WRITE_RUNTIME_FLOWER_ATTACHMENT_CHUNK_CHANNEL, async (event, request): Promise<RuntimeFlowerAttachmentChunkResponse> => {
    const normalized = normalizeRuntimeFlowerAttachmentChunkRequest(request);
      if (!normalized)
        return {
          ok: false,
          message: 'Desktop received an invalid Redi attachment upload chunk.',
        };
    return writeRuntimeFlowerAttachmentChunk(
      event.sender,
      normalized.operation_id,
      normalized.offset_bytes,
      normalized.chunk,
    );
  });
  ipcMain.handle(COMMIT_RUNTIME_FLOWER_ATTACHMENT_CHANNEL, async (event, request): Promise<RuntimeFlowerAttachmentCommitResponse> => {
    const normalized = normalizeRuntimeFlowerAttachmentOperationRequest(request);
    if (!normalized) {
      return { ok: false, failureKind: 'local', error: { message: 'Desktop received an invalid Redi attachment upload commit.' } };
    }
    return commitRuntimeFlowerAttachmentUpload(event.sender, normalized.operation_id);
  });
  ipcMain.handle(CANCEL_RUNTIME_FLOWER_ATTACHMENT_CHANNEL, (event, request): RuntimeFlowerAttachmentCancelResponse => {
    const normalized = normalizeRuntimeFlowerAttachmentOperationRequest(request);
    if (!normalized) return { ok: false, cancelled: false, message: 'Desktop received an invalid Redi attachment cancellation.' };
    return cancelRuntimeFlowerAttachmentUpload(event.sender, normalized.operation_id);
  });
  ipcMain.handle(PREVIEW_RUNTIME_FLOWER_ATTACHMENT_CHANNEL, async (_event, request): Promise<RuntimeFlowerAttachmentPreviewResponse> => {
    const normalized = normalizeRuntimeFlowerAttachmentPreviewRequest(request);
    if (!normalized) return { ok: false, message: 'Desktop received an invalid Redi attachment preview request.' };
    try {
      await previewRuntimeFlowerAttachment(normalized);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle(DESKTOP_LAUNCHER_GET_SNAPSHOT_CHANNEL, async (event) => (
    buildStampedDesktopWelcomeSnapshot(senderUtilityWindowKind(event.sender.id))
  ));
  ipcMain.handle(DESKTOP_LAUNCHER_GET_SSH_CONFIG_HOSTS_CHANNEL, async () => (
    loadDesktopSSHConfigHosts()
  ));
  ipcMain.handle(DESKTOP_WSL_REFRESH_CHANNEL, async (): Promise<DesktopWSLDiscoverySnapshot> => (
    refreshDesktopWSLDiscovery()
  ));
  ipcMain.handle(DESKTOP_WSL_REGISTER_CHANNEL, async (_event, request): Promise<DesktopWSLActionResponse> => (
    registerDesktopWSLDistribution(compact((request as { distribution_name?: unknown } | null)?.distribution_name))
  ));
  ipcMain.handle(DESKTOP_WSL_SET_DEFAULT_CHANNEL, async (_event, request): Promise<DesktopWSLActionResponse> => (
    setDefaultDesktopWSLTarget((request as { runtime_target_id?: unknown } | null)?.runtime_target_id ?? null)
  ));
  ipcMain.handle(DESKTOP_LAUNCHER_LIST_RUNTIME_CONTAINERS_CHANNEL, async (_event, request): Promise<DesktopRuntimeContainerListResponse> => (
    listRuntimeContainersFromLauncher(request)
  ));
  ipcMain.handle(DESKTOP_LAUNCHER_PERFORM_ACTION_CHANNEL, async (_event, request): Promise<DesktopLauncherActionResult> => {
    if (quitPhase === 'update_installing') {
      return launcherActionFailure(
        'action_invalid',
        'global',
        'Desktop is preparing to install an update and cannot start another operation.',
      );
    }
    const normalized = normalizeDesktopLauncherActionRequest(request);
    if (!normalized) {
      return launcherActionFailure(
        'action_invalid',
        'global',
        'Desktop could not understand that action.',
      );
    }
    if (normalized.kind === 'migrate_development_credentials'
      && (utilityWindowKindByWebContentsID.get(_event.sender.id) !== 'launcher' || _event.senderFrame !== _event.sender.mainFrame)) {
      return launcherActionFailure('action_invalid', 'global', 'Credential migration requires the launcher.');
    }
    try {
      const result = normalized.kind === 'close_runtime_gateway' || normalized.kind === 'manage_runtime_gateway' && normalized.connection_token !== undefined
        ? await performRuntimeGatewayDialogAction(_event, normalized)
        : await performDesktopLauncherAction(normalized);
      scheduleWelcomeRuntimeHealthRefreshAfterLauncherAction(normalized, result);
      scheduleGatewaySyncAfterLauncherAction(normalized, result);
      return result;
    } catch (error) {
      return launcherActionFailureFromUnexpectedError(error);
    }
  });
  ipcMain.handle(DESKTOP_SHELL_OPEN_WINDOW_CHANNEL, async (_event, request) => {
    const normalized = normalizeDesktopShellOpenWindowRequest(request);
    if (!normalized) {
      return;
    }

    if (normalized.kind === 'connection_center') {
      await openDesktopWelcomeWindow({
        entryReason: openSessionSummaries().length > 0 ? 'switch_environment' : 'app_launch',
        stealAppFocus: true,
      });
      return;
    }

    if (normalized.kind === 'flower_settings') {
      await openUtilityWindow('launcher', {
        surface: 'flower',
        issue: null,
        focusFlowerSettings: true,
        stealAppFocus: true,
      });
      return;
    }

    await openAdvancedSettingsWindow();
  });
  ipcMain.on(RELEASE_FLOWER_SOURCE_CHANNEL, event => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    if (record && record.root_window.webContentsID === event.sender.id
      && event.senderFrame === event.sender.mainFrame && event.sender.getURL() === record.entry_url) flowerWindowOrigins.delete(event.sender.id);
  });
  ipcMain.handle(SOURCE_SCREENSHOT_CHANNEL, async (event, id: unknown) => {
    const origin = flowerWindowOrigins.get(event.sender.id);
    const record = sessionRecordForWebContentsID(event.sender.id);
    const valid = () => origin && typeof id === 'string' && origin.id === id && record && !record.closing
      && record.root_window.webContentsID === event.sender.id && event.senderFrame === event.sender.mainFrame
      && event.sender.getURL() === record.entry_url && sessionRecordForWebContentsID(event.sender.id) === record
      && flowerWindowOrigins.get(event.sender.id) === origin && !origin.source.isDestroyed() && origin.source.getURL() === origin.url
      && origin.record === record;
    if (!valid() || !origin) throw new Error('Screenshot source changed.');
    return captureAuthorizedPage(origin.source, { url: origin.url, valid: () => Boolean(valid()) });
  });
  ipcMain.handle(MANUAL_SCREENSHOT_CHANNEL, async (event, request) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    return captureManualPage(event, request, () => record
      ? !record.closing && sessionRecordForWebContentsID(event.sender.id) === record
        && ((record.root_window.webContentsID === event.sender.id && isSessionRootScreenshotURL(event.sender.getURL(), record.entry_url))
          || (isAllowedSessionNavigation(record.session_key, event.sender.getURL()) && isSessionFilePreviewURL(event.sender.getURL(), record.entry_url)))
      : utilityWindowKindByWebContentsID.has(event.sender.id));
  });
  ipcMain.handle(DESKTOP_SHELL_WINDOW_COMMAND_CHANNEL, async (event, request): Promise<DesktopShellWindowCommandResponse> => {
    const normalized = normalizeDesktopShellWindowCommandRequest(request);
    if (!normalized) {
      return {
        ok: false,
        performed: false,
        state: null,
        message: 'Invalid desktop window command.',
      };
    }

    return performDesktopShellWindowCommand(BrowserWindow.fromWebContents(event.sender), normalized.command);
  });
  ipcMain.handle(DESKTOP_SHELL_OPEN_EXTERNAL_URL_CHANNEL, async (_event, request): Promise<DesktopShellOpenExternalURLResponse> => {
    const normalized = normalizeDesktopShellOpenExternalURLRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid external URL.',
      };
    }

    try {
      const preferences = await loadDesktopPreferencesCached();
      const local = currentLocalEnvironmentRuntimeRecord(preferences.local_environment);
      const requested = new URL(normalized.url);
      const publicURLs = local ? [local.startup.local_ui_url, ...(local.startup.local_ui_urls ?? [])] : [];
      const localEntry = local && !requested.search && !requested.hash && ['/', '/_redeven_proxy/env/'].includes(requested.pathname)
        && publicURLs.some(value => { try { return new URL(value).origin === requested.origin; } catch { return false; } });
      if (localEntry) {
        const response = await fetch(new URL('/_redeven_desktop/local-runtime-browser-handoff', local.startup.local_ui_bridge_url), {
          method: 'POST', headers: { ...runtimeFlowerPrivateBridgeHeaders(local.startup), 'X-Redeven-Host-Access': 'local_host', 'Content-Type': 'application/json' },
          body: JSON.stringify({ entry_url: requested.toString() }), signal: AbortSignal.timeout(8_000), redirect: 'error',
        });
        if (!response.ok) throw new Error('Could not verify the local Runtime browser entry.');
        const entry = await response.json() as { entry_url: string };
        const handoff = new URL(entry.entry_url);
        if (handoff.origin !== requested.origin || handoff.pathname !== requested.pathname) throw new Error('Invalid local Runtime browser entry.');
        await openExternalURL(handoff.toString());
      } else {
        await openExternalURL(normalized.url);
      }
      return {
        ok: true,
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });
  ipcMain.handle(DESKTOP_SHELL_OPEN_CODESPACE_WINDOW_CHANNEL, async (event, request): Promise<DesktopShellOpenCodespaceWindowResponse> => {
    const normalized = normalizeDesktopShellOpenCodespaceWindowRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Invalid codespace window request.',
      };
    }

    const record = sessionRecordForWebContentsID(event.sender.id);
    if (!record || event.senderFrame !== event.sender.mainFrame || record.root_window.webContentsID !== event.sender.id) return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
    return openCodespaceWindowFromShell(record, normalized);
  });
  ipcMain.handle(DESKTOP_SHELL_OPEN_WEB_SERVICE_WINDOW_CHANNEL, async (event, request): Promise<DesktopShellOpenWebServiceWindowResponse> => {
    const normalized = normalizeDesktopShellOpenWebServiceWindowRequest(request);
    if (!normalized) {
      return { ok: false, message: 'Invalid Web Service window request.' };
    }
    const record = sessionRecordForWebContentsID(event.sender.id);
    if (normalized.preparation_id && (!record || event.senderFrame !== event.sender.mainFrame)) return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
    if (normalized.managed_service_id && (!record || event.sender.id !== record.root_window.webContentsID || event.senderFrame !== event.sender.mainFrame || !isSessionRootScreenshotURL(event.sender.getURL(), record.entry_url))) return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
    return openWebServiceWindowFromShell(record, normalized, record ? `${record.session_key}:${event.sender.id}` : undefined);
  });
  ipcMain.handle(OPEN_FILE_PREVIEW_WINDOW_CHANNEL, (event, request) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    const parent = BrowserWindow.fromWebContents(event.sender);
    return openFilePreviewWindow(request, record && !record.closing && parent ? {
      mainFrame: event.senderFrame === event.sender.mainFrame,
      allowed: isAllowedSessionNavigation(record.session_key, event.sender.getURL()),
      sourceURL: event.sender.getURL(), entryURL: record.entry_url,
      open: (url, identity) => openSessionChildWindow(record.session_key, url, parent, identity, true) !== null,
    } : null);
  });
  ipcMain.handle(DESKTOP_SHELL_OPEN_SERVICE_CANVAS_WINDOW_CHANNEL, (event, request): DesktopShellOpenServiceCanvasWindowResponse => {
    const normalized = normalizeDesktopShellOpenServiceCanvasWindowRequest(request);
    const record = sessionRecordForWebContentsID(event.sender.id);
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!normalized || !record || record.closing || !parent || event.senderFrame !== event.sender.mainFrame) return { ok: false };
    const sourceURL = event.sender.getURL();
    if (!isAllowedSessionNavigation(record.session_key, sourceURL) || new URL(sourceURL).pathname !== LOCAL_UI_ENV_APP_ENTRY_PATH) return { ok: false };
    try {
      const url = new URL(record.entry_url);
      url.hash = '';
      url.pathname = LOCAL_UI_ENV_APP_ENTRY_PATH;
      url.searchParams.set('surface', 'tessiven');
      url.searchParams.set('window', 'service-canvas');
      url.searchParams.delete('canvas');
      url.searchParams.delete('version');
      if (normalized.canvas_id) url.searchParams.set('canvas', normalized.canvas_id);
      if (normalized.version) url.searchParams.set('version', String(normalized.version));
      const opened = openSessionChildWindow(record.session_key, url.toString(), parent, 'redeven-service-canvas');
      return { ok: opened !== null };
    } catch (error) {
      recordWindowLifecycle(record.diagnostics, 'window_open_failed', 'Service Canvas window could not be opened.', {
        error: error instanceof Error ? error.message : String(error),
      });
      return { ok: false };
    }
  });
  ipcMain.handle(BROWSER_PACKAGE_CHANNEL, async (event, value: unknown) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    const launcherTarget = utilityWindowKindByWebContentsID.get(event.sender.id) === 'launcher' ? await runningBrowserFlowerTarget() : null;
    const ownership = browserPackageOwner(event, record, launcherTarget?.record.environment_id);
    const request = parseBrowserPackageRequest(value);
    if (!ownership || !request) return { ok: false, error: 'unavailable' };
    const owner = ownership.id;
    if (!browserPackageOwners.has(owner)) {
      browserPackageOwners.add(owner);
      event.sender.on('did-start-navigation', (_navigation, _url, inPlace, mainFrame) => {
        if (mainFrame && !inPlace) void browserPackages.cancel(owner);
      });
      event.sender.once('destroyed', () => { void browserPackages.cancel(owner); browserPackageOwners.delete(owner); });
    }
    try {
      return await browserPackages.request(owner, ownership.environmentID, request, progress => {
        if (!event.sender.isDestroyed()) event.sender.send(BROWSER_PACKAGE_PROGRESS_CHANNEL, progress);
      });
    } catch { return { ok: false, error: 'acquisition_failed' }; }
  });
  ipcMain.handle(REMOTE_DESKTOP_DEPLOYMENT_CHANNEL, async (event, value: unknown) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    const request = parseDesktopDeploymentRequest(value);
    if (!record || record.closing || record.root_window.webContentsID !== event.sender.id || event.senderFrame !== event.sender.mainFrame || !request) return { ok: false, code: 'invalid_request' };
    if (request.action === 'cancel') { await remoteDesktopDeployment.cancel(event.sender.id, request.operationId); return { ok: true }; }
    if (record.target.kind !== 'ssh_environment') return { ok: false, available: false, code: 'unsupported_target' };
    const target = record.target;
    if (request.action === 'capabilities') return { ok: true, available: true, host: target.ssh_destination };
    if (request.action === 'respond') return remoteDesktopDeployment.respond(event.sender.id, request);
    const owner = event.sender.id;
    if (!remoteDesktopDeploymentOwners.has(owner)) {
      remoteDesktopDeploymentOwners.add(owner);
      event.sender.on('did-start-navigation', (_navigation, _url, inPlace, mainFrame) => {
        if (mainFrame && !inPlace) void remoteDesktopDeployment.cancel(owner);
      });
      event.sender.once('destroyed', () => { void remoteDesktopDeployment.cancel(owner); remoteDesktopDeploymentOwners.delete(owner); });
    }
    const audit = async (phase: 'authorize' | 'verify' | 'result', outcome?: string, rollback?: string, signal?: AbortSignal, proof?: {challenge_id:string;policy_digest:string}) => {
      const url = new URL('/_redeven_proxy/api/remote-desktop/service/deployment', record.allowed_base_url).toString();
      const response = await event.sender.session.fetch(url, { method: 'POST',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
        headers: Object.fromEntries(Object.entries(desktopPrivateBridgeRequestHeaders(record.transport, record.startup, url, { 'Content-Type': 'application/json' }))
          .map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : value])),
        body: JSON.stringify({ operation: request.operation, operation_id:request.operationId, phase, ...proof, ...(outcome ? { outcome } : {}), ...(rollback ? { rollback } : {}) }),
      });
      const value = await response.json();
      if (!response.ok || value.ok !== true) throw new DesktopDeploymentPermissionError();
      if (phase === 'verify' && (value.data?.authorized !== true || value.data?.operation_id !== request.operationId || value.data?.challenge_id !== proof?.challenge_id || value.data?.policy_digest !== proof?.policy_digest)) throw new Error('Runtime verification response mismatch');
      return phase === 'authorize' ? { runtimePID: Number(value.data?.runtime_pid), runtimeUID: Number(value.data?.runtime_uid), runtimeGID: Number(value.data?.runtime_gid), runtimeStart: String(value.data?.runtime_start ?? ''), runtimeSHA256: String(value.data?.runtime_sha256 ?? '') } : undefined;
    };
    let lease: Awaited<ReturnType<typeof desktopSSHTransportManager.acquire>> | undefined;
    try {
      const result = await remoteDesktopDeployment.manage(owner, async signal => {
        // Placement bridge startup describes its carrier. The full-permission
        // authorization response identifies the Runtime executing this action.
        const authority = await audit('authorize', undefined, undefined, signal);
        const preferences = await loadDesktopPreferencesCached();
        const saved = preferences.saved_runtime_targets.find(savedTarget => savedTarget.id === target.environment_id);
        lease = await desktopSSHTransportManager.acquire({ target, credentialScope: target.environment_id,
          sshPassword: saved?.ssh_password_configured ? saved.ssh_password : undefined, signal });
        return { lease, runtimePID: Number(authority?.runtimePID), runtimeUID: Number(authority?.runtimeUID), runtimeGID: Number(authority?.runtimeGID), runtimeStart: authority?.runtimeStart ?? '', runtimeSHA256: authority?.runtimeSHA256 ?? '',
          verifyRuntime: async (_operationId, challengeId, policyDigest, signal) => { await audit('verify', undefined, undefined, signal, {challenge_id:challengeId,policy_digest:policyDigest}); },
          loadKit: async (architecture, signal, reportPackageProgress) => {
            const kit = await loadDesktopServiceKit(bundledRuntimeExecutablePath(), architecture, signal);
            if (request.operation !== 'ensure') return kit;
            reportPackageProgress({ stage: 'preparing_runtime_package' });
            let lastRuntimeProgressAt = 0;
            const asset = await prepareDesktopRuntimeUploadAsset({
              runtimeReleaseTag: resolveSSHRuntimeReleaseTag(), releaseBaseURL: target.release_base_url,
              assetCacheRoot: desktopRuntimePackageCacheRoot(),
              sourceRuntimeRoot: compact(process.env.REDEVEN_DESKTOP_SSH_RUNTIME_SOURCE_ROOT) || undefined,
              platform: resolveDesktopSSHRemotePlatform('Linux', architecture === 'amd64' ? 'x86_64' : 'aarch64'),
              fetchPolicy: runtimeReleaseFetchPolicy(45_000, signal), signal,
              onDownloadProgress: progress => {
                const now = Date.now();
                if (progress.completed_bytes !== undefined && (now - lastRuntimeProgressAt >= 200 || progress.total_bytes !== undefined && progress.completed_bytes >= progress.total_bytes)) {
                  lastRuntimeProgressAt = now;
                  reportPackageProgress({ stage: 'preparing_runtime_package', transfer_file: 'runtime', transfer_kind: 'download', received_bytes: progress.completed_bytes, ...(progress.total_bytes !== undefined ? { expected_bytes: progress.total_bytes } : {}) });
                }
              },
            });
            reportPackageProgress({ stage: 'preparing_runtime_package' });
            return {...kit, files:new Map([...kit.files, ['redeven', runtimeExecutableFromArchive(asset.archiveData)]])};
          } };
      }, request, progress => {
        if (!event.sender.isDestroyed()) event.sender.send(REMOTE_DESKTOP_DEPLOYMENT_PROGRESS, progress);
      });
      await audit('result', result.ok ? 'success' : result.code === 'canceled' ? 'canceled' : 'failure', result.rollback).catch(() => {});
      return result;
    } catch {
      await audit('result', 'failure', 'unknown').catch(() => {});
      return { ok: false, code: 'transport_interrupted' };
    } finally { await lease?.release().catch(() => {}); }
  });
  ipcMain.handle(HOST_APPLICATION_COMPONENTS_CHANNEL, async (event, value: unknown) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    if (!record || record.closing || record.root_window.webContentsID !== event.sender.id || event.senderFrame !== event.sender.mainFrame || !value || typeof value !== 'object') return { ok: false };
    const request = value as HostApplicationComponentsRequest;
    const owner = event.sender.id;
    if (!hostApplicationComponentOwners.has(owner)) {
      hostApplicationComponentOwners.add(owner);
      event.sender.on('did-start-navigation', (_navigation, _url, inPlace, mainFrame) => {
        if (mainFrame && !inPlace) void hostApplicationComponents.cancel(owner);
      });
      event.sender.once('destroyed', () => { void hostApplicationComponents.cancel(owner); hostApplicationComponentOwners.delete(owner); });
    }
    try {
      if (request.action === 'capabilities') return { ok: true, supports_transfer_plan: true, supports_cache_progress: true };
      if (request.action === 'cancel') { await hostApplicationComponents.cancel(owner); return { ok: true }; }
      if (request.action === 'read') return await hostApplicationComponents.read(owner, request.offset);
      if (request.action !== 'acquire' || !['amd64', 'arm64'].includes(request.architecture)) return { ok: false };
      return await hostApplicationComponents.acquire(owner, request.architecture, progress => {
        if (!event.sender.isDestroyed()) event.sender.send(HOST_APPLICATION_COMPONENTS_PROGRESS, progress);
      }, request.plan);
    } catch { return { ok: false }; }
  });
  ipcMain.handle(HOST_APPLICATION_PREPARATION_CHANNEL, async (event, value: unknown): Promise<HostApplicationPreparationResult> => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    if (!record || record.closing || event.senderFrame !== event.sender.mainFrame || record.root_window.webContentsID !== event.sender.id
      || !value || typeof value !== 'object') return { ok: false };
    const request = value as HostApplicationPreparationRequest;
    const owner = `${record.session_key}:${event.sender.id}`;
    if (request.action === 'create') {
      if (typeof request.application_id !== 'string' || !request.application_id || request.application_id.length > 4096
        || !validHostApplicationPreparationView(request.view)) return { ok: false };
      const theme = desktopThemeState().getSnapshot();
      const document = hostApplicationPreparationDocument(request.view, {
        background: theme.semantic.background, foreground: theme.semantic.foreground,
        muted: theme.semantic.mutedForeground, primary: theme.semantic.primary,
        border: theme.semantic.border, colorScheme: theme.resolvedTheme,
      });
      const entry = hostApplicationPreparations.reserve(owner, request.application_id, () => createBrowserWindow({
        targetURL: `data:text/html;charset=utf-8,${encodeURIComponent(document)}`,
        stateKey: sessionWebServiceWindowStateKey(record.session_key, 'preparing-application'),
        role: 'web_service_child', diagnostics: record.diagnostics, chrome: 'desktop', preload: 'none', stealAppFocus: true,
      }));
      if (!hostApplicationPreparationObservers.has(event.sender.id)) {
        hostApplicationPreparationObservers.add(event.sender.id);
        event.sender.on('did-start-navigation', (_navigation, _url, inPlace, mainFrame) => {
          if (mainFrame && !inPlace) hostApplicationPreparations.releaseOwner(owner);
        });
        event.sender.once('destroyed', () => {
          hostApplicationPreparations.releaseOwner(owner);
          hostApplicationPreparationObservers.delete(event.sender.id);
        });
      }
      if (!observedPreparationWindows.has(entry.window.browserWindow)) {
      observedPreparationWindows.add(entry.window.browserWindow);
      entry.window.browserWindow.once('closed', () => {
        hostApplicationPreparations.discard(owner, entry.id);
        if (!event.sender.isDestroyed()) event.sender.send(HOST_APPLICATION_PREPARATION_CLOSED_CHANNEL, entry.id);
      });
      }
      presentAppWindow(entry.window.browserWindow, { stealAppFocus: true });
      return { ok: true, id: entry.id };
    }
    if (!('id' in request) || typeof request.id !== 'string') return { ok: false };
    const window = hostApplicationPreparations.get(owner, request.id);
    if (!window) return { ok: false };
    if (request.action === 'check') return { ok: true, id: request.id };
    if (request.action === 'close') { hostApplicationPreparations.discard(owner, request.id); return { ok: true }; }
    if (request.action !== 'update' || !validHostApplicationPreparationView(request.view)) return { ok: false };
    try {
      await window.browserWindow.webContents.executeJavaScript(`(${updateHostApplicationPreparationDocument.toString()})(${JSON.stringify(request.view)})`);
      return { ok: true, id: request.id };
    } catch { return { ok: false }; }
  });
  ipcMain.handle(DESKTOP_WEB_SERVICE_BROWSER_GET_STATE_CHANNEL, (event): DesktopWebServiceBrowserState => {
    return webServiceBrowserByToolbarWebContentsID.get(event.sender.id)?.snapshot() ?? {
      address: '',
      title: '',
      loading: false,
      can_go_back: false,
      can_go_forward: false,
      devtools_open: false,
      open_external_available: false,
      error_message: DESKTOP_STALE_WINDOW_MESSAGE,
    };
  });
  ipcMain.handle(DESKTOP_WEB_SERVICE_BROWSER_ACTION_CHANNEL, async (event, request): Promise<DesktopWebServiceBrowserActionResponse> => {
    const action = normalizeDesktopWebServiceBrowserAction(request);
    if (!action) return { ok: false, message: 'Invalid Web Service browser action.' };
    const controller = webServiceBrowserByToolbarWebContentsID.get(event.sender.id);
    if (!controller) return { ok: false, message: DESKTOP_STALE_WINDOW_MESSAGE };
    if ((action.action === 'service_login' || action.action === 'service_login_consent') && (event.senderFrame !== event.sender.mainFrame || !event.sender.getURL().startsWith('data:text/html;charset=utf-8,'))) return { ok: false };
    return await controller.perform(action);
  });
  ipcMain.handle(DESKTOP_SHELL_OPEN_DASHBOARD_CHANNEL, async (): Promise<DesktopShellOpenExternalURLResponse> => {
    try {
      await openExternalURL(DESKTOP_DASHBOARD_URL);
      return {
        ok: true,
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });
  ipcMain.handle(DESKTOP_STORAGE_LOCATIONS_CHANNEL, (event): readonly DesktopStorageLocation[] => {
    if (!sessionRecordForWebContentsID(event.sender.id)) throw new Error('Desktop session unavailable');
    return [
      { id: 'desktop', owner: 'desktop', path: app.getPath('userData'), role: 'desktop_state', backup: 'device' },
      { id: 'desktop_cache', owner: 'device_cache', path: desktopProductCacheRoot(), role: 'cache', backup: 'rebuildable' },
    ];
  });
  ipcMain.handle(DESKTOP_SHELL_RUNTIME_MAINTENANCE_CONTEXT_CHANNEL, async (event): Promise<DesktopShellRuntimeMaintenanceContext> => {
    const sessionRecord = sessionRecordForWebContentsID(event.sender.id);
    return runtimeMaintenanceContextFromSession(sessionRecord);
  });
  ipcMain.on(DESKTOP_SHELL_RUNTIME_MAINTENANCE_STARTED_CHANNEL, (event, notification) => {
    const normalized = normalizeDesktopShellRuntimeMaintenanceStartedNotification(notification);
    if (!normalized) {
      return;
    }
    void handleRuntimeMaintenanceStartedFromShell(event.sender.id, normalized.kind).catch((error) => {
      console.warn('Redeven Desktop failed to close an Environment session after Runtime maintenance started.', error);
    });
  });
  ipcMain.handle(DESKTOP_SHELL_RUNTIME_ACTION_CHANNEL, async (event, request): Promise<DesktopShellRuntimeActionResponse> => {
    const normalized = normalizeDesktopShellRuntimeActionRequest(request);
    if (!normalized) {
      return {
        ok: false,
        started: false,
        message: 'Invalid desktop runtime action.',
      };
    }

    if (normalized.action === 'manage_desktop_update') {
      return manageDesktopUpdateFromShell(event.sender.id);
    }
    if (normalized.action === 'restart_runtime') {
      return performRuntimeMaintenanceFromShell(event.sender.id, 'restart');
    }
    if (normalized.action === 'upgrade_runtime') {
      return performRuntimeMaintenanceFromShell(event.sender.id, 'upgrade');
    }

    return {
      ok: false,
      started: false,
      message: 'Unsupported desktop runtime action.',
    };
  });
  const templateSources = new DesktopTemplateSources();
  const templateSourceOwners = new Set<number>();
  ipcMain.handle(TEMPLATE_SOURCE_ACQUIRE_CHANNEL, async (event, request) => {
    const record = sessionRecordForWebContentsID(event.sender.id);
    if (!record || record.root_window?.webContentsID !== event.sender.id || event.senderFrame !== event.sender.mainFrame) return { ok: false, error_code: 'PERMISSION_DENIED' };
    if (!templateSourceOwners.has(event.sender.id)) {
      const owner = event.sender.id;
      templateSourceOwners.add(owner);
      event.sender.once('destroyed', () => { templateSources.cancelOwner(owner); templateSourceOwners.delete(owner); });
    }
    return templateSources.acquire(event.sender.id, request);
  });
  ipcMain.handle(TEMPLATE_SOURCE_CANCEL_CHANNEL, (event, operationID) => { templateSources.cancel(event.sender.id, operationID); });
  ipcMain.handle(DESKTOP_CODE_WORKSPACE_PACKAGE_PREPARE_CHANNEL, async (event, request): Promise<DesktopCodeWorkspacePackagePrepareResponse> => {
    const normalized = normalizeDesktopCodeWorkspacePackagePrepareRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Desktop received an invalid workspace package request.',
      };
    }
    const operationID = normalized.operation_id;
    const operation = beginDesktopCodeWorkspacePreparationOperation(operationID, event.sender.id);
    if (!operation) {
      return {
        ok: false,
        message: 'A Browser Editor package preparation with this operation id is already running.',
      };
    }
    const response = await prepareCodeWorkspaceEnginePackageJob(normalized.platform, {
        signal: operation.controller.signal,
        onProgress: (progress) => emitDesktopCodeWorkspaceProgress(event.sender, operationID, progress),
      }, operation);
    if (!response.ok || !response.job) {
      finishDesktopCodeWorkspacePreparationOperation(operation);
    }
    return response;
  });
  ipcMain.handle(DESKTOP_CODE_WORKSPACE_PACKAGE_CHUNK_CHANNEL, async (_event, request): Promise<DesktopCodeWorkspacePackageChunkResponse> => {
    const normalized = normalizeDesktopCodeWorkspacePackageChunkRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Desktop received an invalid workspace package chunk request.',
      };
    }
    return desktopCodeWorkspaceEnginePackageJobs.read(normalized.job_id, normalized.offset_bytes, normalized.length_bytes);
  });
  ipcMain.handle(DESKTOP_CODE_WORKSPACE_PACKAGE_DISPOSE_CHANNEL, async (_event, request): Promise<DesktopCodeWorkspacePackageDisposeResponse> => {
    const normalized = normalizeDesktopCodeWorkspacePackageDisposeRequest(request);
    if (!normalized) {
      return {
        ok: false,
        message: 'Desktop received an invalid workspace package cleanup request.',
      };
    }
    return disposeCodeWorkspaceEnginePackageJob(normalized.job_id);
  });
  ipcMain.handle(DESKTOP_CODE_WORKSPACE_CANCEL_CHANNEL, async (event, request) => {
    const normalized = normalizeDesktopCodeWorkspaceCancelRequest(request);
    if (!normalized) {
      return {
        ok: false,
        cancelled: false,
        message: 'Desktop received an invalid workspace preparation cancellation request.',
      };
    }
    const operation = desktopCodeWorkspacePreparationOperations.get(normalized.operation_id);
    if (!operation || operation.webContentsID !== event.sender.id) {
      return { ok: true, cancelled: false };
    }
    operation.controller.abort();
    desktopCodeWorkspaceEnginePackageJobs.removeForOperation(operation);
    finishDesktopCodeWorkspacePreparationOperation(operation);
    return { ok: true, cancelled: true };
  });
  ipcMain.on(CANCEL_DESKTOP_SETTINGS_CHANNEL, (event, dialogToken: unknown) => {
    if (!utilityWindowKindByWebContentsID.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame || !Number.isSafeInteger(dialogToken)) return;
    environmentSettingsConnections.close(event.sender.id, dialogToken as number);
    setLauncherViewState({
      surface: 'connect_environment',
    });
    void emitDesktopWelcomeSnapshot('launcher');
  });

  app.whenReady().then(async () => {
    if (!app.isPackaged && process.env.REDEVEN_DESKTOP_DEV_INSTANCE_ID?.trim()) {
      recordDevStartup = devStartupTiming(path.join(preferencesPaths().stateRoot, 'desktop'),
        Number(process.env.REDEVEN_DEV_STARTED_MS), Number(process.env.REDEVEN_DEV_HANDOFF_MS));
      void recordDevStartup?.('electronReady');
    }
    installDesktopDiagnosticsHooks(session.defaultSession);
    void hostApplicationComponents.maintainCache().catch(error => { console.warn('[redeven:component-cache]', error); });
    registerDesktopProtocolClient();
    void pruneDesktopRuntimePackageCacheForCurrentRelease().catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[redeven:runtime-package-cache] Cache cleanup failed: ${message}`);
    });
    desktopUpdateCoordinator().scheduleStartup();
    installOrRefreshAppMenu();

    try {
      try {
        await loadDesktopBundleForStartup();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[redeven:desktop-startup] Desktop bundle validation failed: ${message}`);
        setLauncherViewState({
          surface: 'connect_environment',
          entryReason: 'app_launch',
          issue: {
            scope: 'startup',
            code: 'desktop_bundle_invalid',
            title: 'Redeven Desktop startup failed',
            title_key: 'issue.desktopStartupFailedTitle',
            message: 'Redeven could not prepare this environment. Repair or reinstall the application, then restart Desktop.',
            message_key: 'issue.desktopBundleInvalidMessage',
            diagnostics_copy: `status: blocked\ncode: desktop_bundle_invalid\nmessage: ${message}`,
            target_url: '',
          },
        });
        await openDesktopWelcomeWindow({ entryReason: 'app_launch' });
        return;
      }
      await fs.rm(path.join(preferencesPaths().stateRoot, 'maintenance', 'gateway-environment-migration.json'), { force: true });
      const startupPreferences = await loadDesktopPreferencesCached();
      await completeDesktopStartup(startupPreferences);
    } catch (error) {
      if (error instanceof DevelopmentSecretStorageError) {
        developmentCredentialRecovery = { can_migrate: error.canMigrate, failed: !error.canMigrate };
        console.error('[redeven:desktop-startup] Development credentials are unavailable; existing data is preserved.', error);
        await openDesktopWelcomeWindow({ entryReason: 'app_launch' });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox('Redeven Desktop failed to start', message || 'Unknown startup error.');
      requestImmediateQuit();
    }
  });

  app.on('activate', () => {
    desktopLanguageState().refreshSystemLocale();
    void syncVisibleControlPlanesIfNeeded().catch(() => {
      // Best-effort refresh when the app becomes active again.
    });
    void syncVisibleGatewaysIfNeeded().catch(() => {
      // Best-effort refresh when the app becomes active again.
    });
    void restoreBestAvailableWindow().catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox('Redeven Desktop failed to restore a window', message || 'Unknown restore error.');
      requestImmediateQuit();
    });
  });

  powerMonitor.on('resume', () => {
    desktopLanguageState().refreshSystemLocale();
    void syncVisibleControlPlanesIfNeeded({ force: true }).catch(() => {
      // Best-effort refresh after sleep/wake.
    });
    void syncVisibleGatewaysIfNeeded({ force: true }).catch(() => {
      // Best-effort refresh after sleep/wake.
    });
    scheduleWelcomeRuntimeHealthRefresh({ force: true });
  });

  app.on('before-quit', (event) => {
    if (quitPhase === 'update_installing') {
      return;
    }
    if (quitPhase === 'confirming') {
      event.preventDefault();
      return;
    }
    if (quitPhase === 'shutting_down') {
      return;
    }
    if (quitPhase === 'idle') {
      event.preventDefault();
      void requestQuit('system');
      return;
    }
    quitPhase = 'shutting_down';
    event.preventDefault();
    void shutdownDesktopWindowsAndSessions().finally(() => app.quit());
  });

  app.on('window-all-closed', () => {
    updateControlPlaneSyncPoller();
    updateGatewaySyncPoller();
    updateWelcomeRuntimePoller();
    if (process.platform !== 'darwin' && quitPhase === 'idle') {
      requestImmediateQuit();
    }
  });

  app.on('will-quit', () => {
    for (const record of tessivenHosts.values()) record.host.close();
    tessivenHosts.clear();
    desktopUpdateCoordinatorCache?.dispose();
    linuxPackageUpdateAdapterCache?.dispose();
  });
}


async function performRuntimeGatewayDialogAction(
  event: Electron.IpcMainInvokeEvent,
  request: Extract<DesktopLauncherActionRequest, { kind: 'manage_runtime_gateway' | 'close_runtime_gateway' }>,
): Promise<DesktopLauncherActionResult> {
  if (!utilityWindowKindByWebContentsID.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame) {
    return launcherActionFailure('action_invalid', 'environment', 'Gateway management requires its Desktop window.');
  }
  watchEnvironmentManagementWindow(event.sender);
  if (request.kind === 'close_runtime_gateway') {
    gatewayManagementConnections.close(event.sender.id, request.connection_token);
    return launcherActionSuccess('gateway_membership_updated');
  }
  try {
    return await gatewayManagementConnections.use(event.sender.id, {
      environment_id: desktopRuntimeTargetKey(request.runtime_target_id), dialog_token: request.connection_token!,
    }, () => manageRuntimeGatewayFromLauncher(request), request.operation === 'status' ? request.ssh_password : undefined);
  } catch (error) {
    const code = error instanceof RuntimeControlError ? error.code
      : error instanceof DesktopSSHTransportAuthenticationError ? 'SSH_AUTHENTICATION_REQUIRED' : 'RUNTIME_CONTROL_UNREACHABLE';
    return { ...launcherActionFailure('gateway_attachment_failed', 'environment', 'The Runtime management connection needs attention.'), gateway_error_code: code };
  }
}

async function manageRuntimeGatewayFromLauncher(request: Extract<DesktopLauncherActionRequest, { kind: 'manage_runtime_gateway' }>): Promise<DesktopLauncherActionResult> {
  const mutating = request.operation === 'replace' || request.operation === 'leave' && request.route_impact_acknowledged === true;
  if (mutating && explicitCloudLinkTargets.has(request.runtime_target_id)) return launcherActionFailure('gateway_attachment_failed', 'environment', 'A Cloud connection action is already in progress.');
  if (mutating) {
    explicitCloudLinkTargets.add(request.runtime_target_id);
    cloudLinkIntentVersions.set(request.runtime_target_id, (cloudLinkIntentVersions.get(request.runtime_target_id) ?? 0) + 1);
  }
  let target: RuntimeManagementTargetRecord | null = null;
  try {
    target = await resolveRuntimeManagementTarget(await loadDesktopPreferencesCached(), request.runtime_target_id);
    const endpoint = target?.record.startup.runtime_control;
    if (!target || !endpoint) return launcherActionFailure('runtime_not_started', 'environment', 'Start this Runtime through its trusted management connection first.');
    if (request.operation === 'preview') {
      const preview = await previewRuntimeGateway(endpoint, { address: request.address, code: request.code, purpose: request.purpose });
      if (!runtimeManagementTargetIsCurrent(target)) return { ...launcherActionFailure('gateway_attachment_failed','environment','The Runtime connection changed. Verify again.'), gateway_error_code: 'GATEWAY_PREVIEW_CHANGED' };
      return { ...launcherActionSuccess('gateway_membership_updated'), gateway_preview: preview };
    }
    const leavingMember = request.operation === 'leave'
      ? (await manageRuntimeGateway(endpoint, 'status')).attachments.find(member => member.gateway_id === request.gateway_id)
      : undefined;
    const result = await manageRuntimeGateway(endpoint, request.operation, request.preview_id, request.gateway_id, request.route_impact_acknowledged, request.attachment_id, request.pending_only);
    if (!runtimeManagementTargetIsCurrent(target)) return launcherActionFailure('gateway_attachment_failed', 'environment', 'The Runtime connection changed. Reconnect to inspect enrollment.');
    if (leavingMember) {
      for (const record of await gatewayStore().list()) {
        const sync = gatewaySyncStateByID.get(record.connection_id);
        if (!sync?.source) continue;
        const source = retireRuntimeAttachmentObservation(record, sync.source, leavingMember);
        if (source === sync.source) continue;
        supersedeGatewaySyncTask(record.connection_id);
        setGatewaySyncRecord(record, { ...sync, source, background_sync_running: false });
        gatewayAccessResults.delete(JSON.stringify([record.connection_id, leavingMember.attachment_id]));
      }
    }
    return { ...launcherActionSuccess('gateway_membership_updated'), gateway_membership: result };
  } catch (error) {
    return { ...launcherActionFailure('gateway_attachment_failed', 'environment', 'Gateway enrollment could not advance. Check the Gateway and retry.'), gateway_error_code: error instanceof RuntimeControlError ? error.code : 'GATEWAY_UNREACHABLE' };
  } finally {
    try { await target?.bridge_lease?.release(); }
    finally { if (mutating) explicitCloudLinkTargets.delete(request.runtime_target_id); }
  }
}

async function manageRuntimeCloudFromLauncher(request: Extract<DesktopLauncherActionRequest, {kind: 'manage_runtime_cloud'}>): Promise<DesktopLauncherActionResult> {
 let target: RuntimeManagementTargetRecord | null = null;
 try {
  target = await resolveRuntimeManagementTarget(await loadDesktopPreferencesCached(), request.runtime_target_id);
  const endpoint = target?.record.startup.runtime_control;
  if (!target || !endpoint) return launcherActionFailure('runtime_not_started','environment','Start the Runtime through its trusted management connection first.');
  const result = await manageRuntimeCloud(endpoint, request);
  if (!runtimeManagementTargetIsCurrent(target)) return launcherActionFailure('cloud_link_failed','environment','Runtime connection changed. Query the original route operation.');
  return {...launcherActionSuccess('gateway_membership_updated'), ...result};
 } catch (error) {
  return {...launcherActionFailure('cloud_link_failed','environment',error instanceof Error ? error.message : 'Cloud route request failed. Query its original operation before retrying.'), cloud_error_code: error instanceof RuntimeControlError ? error.code : 'CLOUD_UNREACHABLE'};
 } finally { await target?.bridge_lease?.release(); }
}
