import { createContext, useContext, createMemo, createSignal, createEffect, createResource, onCleanup, type Resource, type JSX, type Accessor } from 'solid-js';
import { useNotification } from '@floegence/floe-webapp-core';
import type { RuntimeServiceWorkload } from '../../protocol/redeven_v1/sdk/sys';
import { useProtocol } from '@floegence/floe-webapp-protocol';
import { useRuntimeUpdateContext } from '../../maintenance/RuntimeUpdateContext';
import { resolveAgentUpgradeState } from '../../maintenance/agentUpgradeState';
import { isReleaseVersion } from '../../maintenance/agentVersion';
import { formatAgentStatusLabel } from '../../maintenance/shared';
import { fetchLocalApiJSON } from '../../services/localApi';
import {
  cancelCodeRuntimeOperation,
  codeRuntimeOperationNeedsAttention,
  codeRuntimeOperationSucceeded,
  fetchCodeRuntimeStatus,
  removeCodeRuntimeVersion,
  selectCodeRuntimeVersion,
  type BrowserEditorInstallMethod,
  type CodeRuntimeStatus,
} from '../../services/codeRuntimeApi';
import {
  browserEditorLocalFailureFromError,
  type BrowserEditorSetupLocalFailure,
} from '../../services/browserEditorSetupActivity';
import { desktopCodeWorkspacePrepareAvailable } from '../../services/desktopCodeWorkspaceBridge';
import {
  browserEditorRuntimeOperationAbsenceConfirmed,
  createBrowserEditorSetupOrchestration,
  defaultBrowserEditorInstallMethod,
  cancelBrowserEditorSetup,
  type BrowserEditorSetupOrchestration,
} from '../../services/browserEditorSetup';
import {
  createBrowserEditorSetupOperationID,
  type BrowserEditorSetupProgress,
} from '../../services/browserEditorSetupProgress';
import { useEnvContext, type EnvSettingsSection } from '../EnvContext';
import type { AIPermissionType, AgentSettingsResponse, SettingsUpdateResponse, SettingsUpdateRequest } from './types';
import { useI18n } from '../../i18n';
import { updateDefaultAIPermission } from '../../services/aiDefaultPermission';

// ── Helpers ──

function isSettingsResponseLike(raw: unknown): raw is AgentSettingsResponse {
  if (!raw || typeof raw !== 'object') return false;
  const v = raw as any;
  return typeof v.config_path === 'string' && typeof v.connection === 'object' && typeof v.runtime === 'object';
}

function normalizeSettingsUpdateResponse(raw: unknown): { settings: AgentSettingsResponse | null; aiUpdate: any } {
  if (isSettingsResponseLike(raw)) return { settings: raw, aiUpdate: null };
  if (!raw || typeof raw !== 'object') return { settings: null, aiUpdate: null };
  const v = raw as any;
  const settings = isSettingsResponseLike(v.settings) ? (v.settings as AgentSettingsResponse) : null;
  const aiUpdate = v.ai_update && typeof v.ai_update === 'object' ? v.ai_update : null;
  return { settings, aiUpdate };
}

// ── Context Type ──

export interface EnvSettingsPageContextValue {
  env: ReturnType<typeof useEnvContext>;
  protocol: ReturnType<typeof useProtocol>;
  notify: ReturnType<typeof useNotification>;
  runtimeUpdate: ReturnType<typeof useRuntimeUpdateContext>;

  settings: Resource<AgentSettingsResponse | null>;
  refreshSettings: () => Promise<void>;
  mutateSettings: (v: AgentSettingsResponse | null) => void;
  saveSettings: (body: SettingsUpdateRequest) => Promise<SettingsUpdateResponse>;
  saveDefaultAIPermission: (permissionType: AIPermissionType) => Promise<SettingsUpdateResponse>;

  codeRuntimeStatus: Resource<CodeRuntimeStatus | null>;
  refreshCodeRuntimeStatus: () => void;

  canInteract: Accessor<boolean>;
  canAdmin: Accessor<boolean>;

  // Navigation
  activeSection: Accessor<EnvSettingsSection>;
  setActiveSection: (s: EnvSettingsSection) => void;

  // Runtime maintenance
  latestVersion: Accessor<any>;
  latestVersionLoading: Accessor<boolean>;
  latestVersionError: Accessor<any>;
  maintenanceContext: Accessor<any>;
  upgradeState: Accessor<any>;
  displayedStatus: Accessor<string>;
  maintenanceStage: Accessor<any>;
  maintenanceError: Accessor<any>;
  maintaining: Accessor<boolean>;
  isUpgrading: Accessor<boolean>;
  isRestarting: Accessor<boolean>;
  runtimeService: Accessor<any>;
  workloadLoading: Accessor<boolean>;
  workloadSample: Accessor<{ at: number; workload: RuntimeServiceWorkload } | null>;
  refreshWorkload: () => Promise<void>;
  runtimeDesktopModelSourceBinding: Accessor<any>;
  statusLabel: Accessor<string>;
  targetVersionInput: Accessor<string>;
  setTargetVersionInput: (v: string) => void;
  targetUpgradeVersion: Accessor<string>;
  targetUpgradeVersionValid: Accessor<boolean>;
  canStartRestart: Accessor<boolean>;
  canStartUpgrade: Accessor<boolean>;
  startRestart: () => Promise<void>;
  startUpgrade: () => Promise<void>;
  refreshSettingsPage: () => Promise<void>;

  // Code runtime maintenance
  codeRuntimeActionLoading: Accessor<boolean>;
  codeRuntimeCancelLoading: Accessor<boolean>;
  codeRuntimeSelectionLoadingVersion: Accessor<string | null>;
  codeRuntimeRemoveVersionLoading: Accessor<string | null>;
  codeRuntimeLocalPrepareFailure: Accessor<any>;
  codeRuntimeLocalPrepareCancelled: Accessor<boolean>;
  codeRuntimePrepareProgress: Accessor<BrowserEditorSetupProgress | null>;
  codeRuntimeInstallMethod: Accessor<BrowserEditorInstallMethod>;
  setCodeRuntimeInstallMethod: (method: BrowserEditorInstallMethod) => void;
  desktopCodeRuntimeTransferAvailable: Accessor<boolean>;
  canManageCodeRuntime: Accessor<boolean>;
  prepareManagedCodeRuntime: () => void;
  cancelManagedCodeRuntimeOperation: () => void;
  selectManagedCodeRuntimeVersion: (version: string) => void;
  removeManagedCodeRuntimeVersion: (version: string) => void;

  // Loading curtain
  showLoadingCurtain: (opts: { surface: string; eyebrow?: string; message?: string }) => void;
  hideLoadingCurtain: () => void;
}

export const EnvSettingsPageCtx = createContext<EnvSettingsPageContextValue>();

export function useEnvSettingsPage(): EnvSettingsPageContextValue {
  const ctx = useContext(EnvSettingsPageCtx);
  if (!ctx) throw new Error('useEnvSettingsPage must be used inside <EnvSettingsPageProvider>');
  return ctx;
}

// ── Provider ──

export function EnvSettingsPageProvider(props: { children: JSX.Element; initialSection?: EnvSettingsSection }) {
  const env = useEnvContext();
  const runtimeUpdate = useRuntimeUpdateContext();
  const protocol = useProtocol();
  const notify = useNotification();
  const i18n = useI18n();

  // Navigation
  const [activeSection, setActiveSection] = createSignal<EnvSettingsSection>(props.initialSection ?? 'appearance');

  createEffect(() => {
    const focusSeq = env.settingsFocusSeq();
    if (focusSeq <= 0) return;
    setActiveSection(env.settingsFocusSection() ?? 'appearance');
  });

  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const authorityReady = () => !lifetime.signal.aborted && protocol.status() === 'connected' && (!env.resourceCacheAccess || env.resourceCacheAccess().phase === 'ready');
  const authority = () => JSON.stringify([env.env_id?.(), env.resourceCacheAccess?.().generation]);
  const assertAuthority = (captured = authority()) => {
    if (!authorityReady() || !canAdmin() || authority() !== captured) throw new DOMException('Settings authority changed.', 'NotAllowedError');
  };
  const key = createMemo<number | null>(() => (authorityReady() ? env.settingsSeq() : null));

  const [settings, { mutate: mutateSettings, refetch }] = createResource<AgentSettingsResponse | null, number | null>(
    () => key(),
    async (k) => {
      if (k == null) return null;
      const captured = authority();
      const result = await fetchLocalApiJSON<AgentSettingsResponse>('/_redeven_proxy/api/settings', { method: 'GET', signal: lifetime.signal });
      if (!authorityReady() || captured !== authority()) throw new DOMException('Settings read superseded.', 'AbortError');
      return result;
    },
  );
  const [codeRuntimeStatus, { mutate: mutateCodeRuntimeStatus, refetch: refetchCodeRuntimeStatus }] = createResource<CodeRuntimeStatus | null, number | null>(
    () => activeSection() === 'codespaces' ? key() : null,
    async (k) => (k == null ? null : await fetchCodeRuntimeStatus()),
  );

  const readCodeRuntimeStatus = () => codeRuntimeStatus.error ? null : codeRuntimeStatus();

  // IMPORTANT: Loading gates controls that consume this resource; it is not an
  // authorization grant. Independently loaded editors use canAdmin directly.
  const canInteract = createMemo(() => authorityReady() && !settings.loading && !settings.error);
  const canManageCodeRuntime = createMemo(() => Boolean(env.env()?.permissions?.can_read && env.env()?.permissions?.can_write && env.env()?.permissions?.can_execute));
  const canAdmin = createMemo(() => authorityReady() && (!!env.env()?.permissions?.can_admin || !!env.env()?.permissions?.is_owner));

  // Runtime maintenance
  const latestVersion = createMemo(() => runtimeUpdate.version.latestMeta());
  const latestVersionLoading = createMemo(() => runtimeUpdate.version.latestMetaLoading());
  const latestVersionError = createMemo(() => runtimeUpdate.version.latestMetaError());
  const maintenanceContext = createMemo(() => runtimeUpdate.maintenanceContext());
  const upgradeState = createMemo(() => resolveAgentUpgradeState(latestVersion(), maintenanceContext()));
  const displayedStatus = createMemo(() => runtimeUpdate.maintenance.displayedStatus());
  const maintenanceStage = createMemo(() => runtimeUpdate.maintenance.stage());
  const maintenanceError = createMemo(() => runtimeUpdate.maintenance.error());
  const maintaining = createMemo(() => runtimeUpdate.maintenance.maintaining());
  const isUpgrading = createMemo(() => runtimeUpdate.maintenance.isUpgrading());
  const isRestarting = createMemo(() => runtimeUpdate.maintenance.isRestarting());
  const runtimeService = createMemo(() => runtimeUpdate.version.runtimeService());
  const [workloadLoading, setWorkloadLoading] = createSignal(false);
  const [workloadSample, setWorkloadSample] = createSignal<{ at: number; workload: RuntimeServiceWorkload } | null>(null);
  let sampleRevision = 0;
  const refreshWorkload = async () => {
    const revision = ++sampleRevision;
    setWorkloadLoading(true);
    setWorkloadSample(null);
    try {
      const ping = await runtimeUpdate.version.refetchCurrentVersion();
      const workload = ping?.runtimeService?.activeWorkload;
      if (revision === sampleRevision && workload) setWorkloadSample({ at: Date.now(), workload });
    } catch {
      // A failed sample must not present the last successful read as current.
      if (revision === sampleRevision) setWorkloadSample(null);
    } finally {
      if (revision === sampleRevision) setWorkloadLoading(false);
    }
  };
  const runtimeDesktopModelSourceBinding = createMemo(() => runtimeService()?.bindings?.desktopModelSource);
  const statusLabel = createMemo(() => formatAgentStatusLabel(displayedStatus()));

  const [targetVersionInput, setTargetVersionInput] = createSignal('');
  const preferredUpgradeVersion = createMemo(() => runtimeUpdate.version.preferredTargetVersion());
  const targetUpgradeVersion = createMemo(() => String(targetVersionInput() ?? '').trim());
  const targetUpgradeVersionValid = createMemo(() => isReleaseVersion(targetUpgradeVersion()));

  createEffect(() => {
    const preferred = preferredUpgradeVersion();
    if (!preferred) return;
    if (String(targetVersionInput() ?? '').trim()) return;
    setTargetVersionInput(preferred);
  });

  // Code runtime
  const [codeRuntimeActionLoading, setCodeRuntimeActionLoading] = createSignal(false);
  const [codeRuntimeCancelLoading, setCodeRuntimeCancelLoading] = createSignal(false);
  const [codeRuntimeLocalPrepareFailure, setCodeRuntimeLocalPrepareFailure] = createSignal<BrowserEditorSetupLocalFailure | null>(null);
  const [codeRuntimeLocalPrepareCancelled, setCodeRuntimeLocalPrepareCancelled] = createSignal(false);
  const [codeRuntimePrepareProgress, setCodeRuntimePrepareProgress] = createSignal<BrowserEditorSetupProgress | null>(null);
  const [codeRuntimeInstallMethod, setCodeRuntimeInstallMethod] = createSignal<BrowserEditorInstallMethod>(defaultBrowserEditorInstallMethod());
  let codeRuntimeSetupOrchestration: BrowserEditorSetupOrchestration | null = null;
  const [codeRuntimeSelectionLoadingVersion, setCodeRuntimeSelectionLoadingVersion] = createSignal<string | null>(null);
  const [codeRuntimeRemoveVersionLoading, setCodeRuntimeRemoveVersionLoading] = createSignal<string | null>(null);
  const [pendingRuntimeSuccessAction, setPendingRuntimeSuccessAction] = createSignal<'' | 'prepare_workspace_engine' | 'remove_local_environment_version'>('');

  createEffect(() => {
    if (readCodeRuntimeStatus()?.operation.state !== 'running') return;
    setCodeRuntimeLocalPrepareFailure(null);
    const timer = window.setInterval(() => { void refetchCodeRuntimeStatus(); }, 1000);
    onCleanup(() => { window.clearInterval(timer); });
  });

  createEffect(() => {
    const status = readCodeRuntimeStatus();
    if (!status) return;
    if (codeRuntimeOperationSucceeded(status)) {
      setCodeRuntimeLocalPrepareFailure(null);
      setCodeRuntimeLocalPrepareCancelled(false);
    }
  });

  createEffect(() => {
    const pendingAction = pendingRuntimeSuccessAction();
    if (!pendingAction) return;
    const status = readCodeRuntimeStatus();
    if (!status) return;
    const operationAction = String((status as any).operation?.action ?? '').trim();
    if ((status as any).operation?.state === 'running') return;
    if (codeRuntimeOperationSucceeded(status) && operationAction === pendingAction) {
      if (pendingAction === 'remove_local_environment_version') {
        notify.success(i18n.t('codeRuntime.notifications.versionRemovedTitle'), i18n.t('codeRuntime.notifications.versionRemovedMessage'));
      } else {
        notify.success(i18n.t('codeRuntime.notifications.readyTitle'), i18n.t('codeRuntime.notifications.readyMessage'));
      }
      setPendingRuntimeSuccessAction('');
      return;
    }
    if (codeRuntimeOperationNeedsAttention(status) && operationAction === pendingAction) {
      setPendingRuntimeSuccessAction('');
    }
  });

  // Loading curtain
  const [, setLoadingCurtain] = createSignal<{ visible: boolean; surface: string; eyebrow?: string; message?: string }>({ visible: false, surface: '' });
  const showLoadingCurtain = (opts: { surface: string; eyebrow?: string; message?: string }) => setLoadingCurtain({ visible: true, ...opts });
  const hideLoadingCurtain = () => setLoadingCurtain({ visible: false, surface: '' });

  const saveSettings = async (body: SettingsUpdateRequest): Promise<SettingsUpdateResponse> => {
    // IMPORTANT: Hidden retained controls never retain a permission grant.
    const captured = authority(); assertAuthority(captured);
    const json = await fetchLocalApiJSON<any>('/_redeven_proxy/api/settings', {
      method: 'PUT', signal: lifetime.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assertAuthority(captured);
    const normalized = normalizeSettingsUpdateResponse(json);
    if (normalized.settings) mutateSettings(normalized.settings);
    env.bumpSettingsSeq();
    return normalized as any;
  };

  const saveDefaultAIPermission = async (permissionType: AIPermissionType): Promise<SettingsUpdateResponse> => {
    const captured = authority(); assertAuthority(captured);
    const response = await updateDefaultAIPermission(permissionType);
    assertAuthority(captured);
    mutateSettings(response.settings);
    env.bumpSettingsSeq();
    return response;
  };

  const refreshSettingsPage = async () => {
    await Promise.allSettled([
      refetch(),
      activeSection() === 'codespaces' ? refetchCodeRuntimeStatus() : undefined,
      activeSection() === 'agent' ? refreshWorkload() : undefined,
      runtimeUpdate.version.refetchLatestVersion(),
    ]);
  };

  // The shared maintenance controller owns execution and recovery.
  const canStartRestart = createMemo(() => canAdmin() && canInteract() && !maintaining());
  const canStartUpgrade = createMemo(() => canAdmin() && canInteract() && !maintaining() && upgradeState().allowsUpgradeAction && (!upgradeState().requiresTargetVersion || targetUpgradeVersionValid()));
  const startRestart = async () => { if (canStartRestart()) await runtimeUpdate.maintenance.startRestart(); };
  const startUpgrade = async () => { if (canStartUpgrade()) await runtimeUpdate.maintenance.startUpgrade(targetUpgradeVersion()); };
  const prepareManagedCodeRuntime = async () => {
    const operationID = createBrowserEditorSetupOperationID();
    const installMethod = codeRuntimeInstallMethod();
    setCodeRuntimeActionLoading(true);
    setPendingRuntimeSuccessAction('prepare_workspace_engine');
    setCodeRuntimeLocalPrepareFailure(null);
    setCodeRuntimeLocalPrepareCancelled(false);
    setCodeRuntimePrepareProgress(null);
    const orchestration = createBrowserEditorSetupOrchestration({
      operationID,
      installMethod,
      status: readCodeRuntimeStatus(),
      onSnapshot: (snapshot) => {
        setCodeRuntimeInstallMethod(snapshot.operation.installMethod);
        setCodeRuntimePrepareProgress(snapshot.localProgress);
        if (snapshot.operationObserved) {
          setCodeRuntimeLocalPrepareFailure(null);
          setCodeRuntimeLocalPrepareCancelled(false);
        }
        if (snapshot.runtimeStatus) mutateCodeRuntimeStatus(snapshot.runtimeStatus);
      },
    });
    codeRuntimeSetupOrchestration = orchestration;
    try {
      const result = await orchestration.run();
      if (result.state === 'cancelled') {
        setPendingRuntimeSuccessAction('');
        if (!result.status) setCodeRuntimeLocalPrepareCancelled(true);
        return;
      }
      if (result.state === 'blocked') {
        setPendingRuntimeSuccessAction('');
        return;
      }
      if (result.state === 'failed') {
        setPendingRuntimeSuccessAction('');
        notify.error(i18n.t('codeRuntime.notifications.setupFailedTitle'), result.message);
        return;
      }
    } catch (e) {
      setPendingRuntimeSuccessAction('');
      if (orchestration.isCancellationRequested()) return;
      const snapshot = orchestration.snapshot();
      const failure = browserEditorLocalFailureFromError(e, snapshot.operation.installMethod);
      if (!snapshot.operationObserved && browserEditorRuntimeOperationAbsenceConfirmed(e)) {
        setCodeRuntimeLocalPrepareFailure(failure);
      }
      notify.error(i18n.t('codeRuntime.notifications.setupFailedTitle'), failure.message);
    } finally {
      if (codeRuntimeSetupOrchestration === orchestration) {
        codeRuntimeSetupOrchestration = null;
        setCodeRuntimeActionLoading(false);
        setCodeRuntimePrepareProgress(null);
        setCodeRuntimeInstallMethod(defaultBrowserEditorInstallMethod());
      }
    }
  };
  const cancelManagedCodeRuntimeOperation = async () => {
    setCodeRuntimeCancelLoading(true);
    try {
      if (codeRuntimeSetupOrchestration) {
        await codeRuntimeSetupOrchestration.cancel();
      } else {
        const operation = readCodeRuntimeStatus()?.operation;
        if (
          operation?.action === 'prepare_workspace_engine'
          && operation.operation_id
          && operation.install_method
        ) {
          mutateCodeRuntimeStatus(await cancelBrowserEditorSetup(operation.operation_id, operation.install_method));
        } else if (operation?.action === 'remove_local_environment_version') {
          await cancelCodeRuntimeOperation();
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      notify.error(i18n.t('codeRuntime.notifications.cancelFailedTitle'), msg || i18n.t('codeRuntime.notifications.requestFailed'));
    } finally {
      await refetchCodeRuntimeStatus();
      setCodeRuntimeCancelLoading(false);
    }
  };
  const selectManagedCodeRuntimeVersion = async (version: string) => {
    setCodeRuntimeSelectionLoadingVersion(version);
    setCodeRuntimeLocalPrepareFailure(null);
    try {
      await selectCodeRuntimeVersion(version);
      await refetchCodeRuntimeStatus();
      notify.success(i18n.t('codeRuntime.notifications.updatedTitle'), i18n.t('codeRuntime.notifications.updatedMessage', { version }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      notify.error(i18n.t('codeRuntime.notifications.selectionFailedTitle'), msg || i18n.t('codeRuntime.notifications.requestFailed'));
    } finally {
      setCodeRuntimeSelectionLoadingVersion(null);
    }
  };
  const removeManagedCodeRuntimeVersion = async (version: string) => {
    setCodeRuntimeRemoveVersionLoading(version);
    setPendingRuntimeSuccessAction('remove_local_environment_version');
    setCodeRuntimeLocalPrepareFailure(null);
    try {
      await removeCodeRuntimeVersion(version);
      await refetchCodeRuntimeStatus();
    } catch (e) {
      setPendingRuntimeSuccessAction('');
      const msg = e instanceof Error ? e.message : String(e);
      notify.error(i18n.t('codeRuntime.notifications.versionRemovalFailedTitle'), msg || i18n.t('codeRuntime.notifications.requestFailed'));
    } finally {
      setCodeRuntimeRemoveVersionLoading(null);
    }
  };

  const value: EnvSettingsPageContextValue = {
    env, protocol, notify, runtimeUpdate,
    settings, refreshSettings: refreshSettingsPage, mutateSettings, saveSettings, saveDefaultAIPermission,
    codeRuntimeStatus, refreshCodeRuntimeStatus: () => { void refetchCodeRuntimeStatus(); },
    canInteract, canAdmin,
    activeSection, setActiveSection,
    latestVersion, latestVersionLoading, latestVersionError,
    maintenanceContext, upgradeState, displayedStatus,
    maintenanceStage, maintenanceError, maintaining, isUpgrading, isRestarting,
    runtimeService, workloadLoading, workloadSample, refreshWorkload, runtimeDesktopModelSourceBinding,
    statusLabel, targetVersionInput, setTargetVersionInput,
    targetUpgradeVersion, targetUpgradeVersionValid,
    canStartRestart, canStartUpgrade, startRestart, startUpgrade,
    refreshSettingsPage,
    codeRuntimeActionLoading, codeRuntimeCancelLoading,
    codeRuntimeSelectionLoadingVersion, codeRuntimeRemoveVersionLoading,
    codeRuntimeLocalPrepareFailure, codeRuntimeLocalPrepareCancelled, codeRuntimePrepareProgress, canManageCodeRuntime,
    codeRuntimeInstallMethod, setCodeRuntimeInstallMethod,
    desktopCodeRuntimeTransferAvailable: () => desktopCodeWorkspacePrepareAvailable(),
    prepareManagedCodeRuntime, cancelManagedCodeRuntimeOperation,
    selectManagedCodeRuntimeVersion, removeManagedCodeRuntimeVersion,
    showLoadingCurtain, hideLoadingCurtain,
  };

  return (
    <EnvSettingsPageCtx.Provider value={value}>
      {props.children}
    </EnvSettingsPageCtx.Provider>
  );
}
