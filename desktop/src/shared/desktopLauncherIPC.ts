import { documentDestination, type DocumentDestination } from './documentNavigation';
import { selectEnvironmentSnapshot } from '../envcenter/core';
import {normalizeRuntimeCloudOperation, type RuntimeCloudOperation, type CloudRouteOperation} from './runtimeCloud';
import { normalizeGatewayListenAddresses, normalizeGatewayNetworkSettings } from './gatewayNetworkSettings';
import type { GatewayNetworkSettings } from './gatewayMembership';
import type { GatewayEndpoint, RuntimeAttachment, GatewayClientAccessCode, GatewayAuthorizedClient, GatewayPolicy, GatewayInvitationCodeDelivery, RuntimeAttachmentOperationResult, GatewayEgressPermission } from './gatewayMembership';
import { type GatewayAttachmentSnapshot, type GatewayAttachmentOperation, type GatewayEnrollmentPurpose, type GatewayJoinPreview } from './gatewayJoin';
import type { EnvironmentAccessRoute } from './environmentAccess';
import type { DesktopControlPlaneSummary } from './cloud';
import { normalizeControlPlaneOrigin } from './cloud';
import {
  normalizeDesktopSSHConnectTimeoutSeconds,
  type DesktopSSHEnvironmentDetails,
} from './desktopSSH';
import type {
  DesktopControlPlaneSyncState,
  DesktopLocalRouteState,
  DesktopProviderCatalogFreshness,
  DesktopProviderRemoteRouteState,
} from './providerEnvironmentState';
import type {
  DesktopEnvironmentWindowState,
  DesktopRuntimeMaintenanceRequirement,
  DesktopRuntimeHealth,
} from './desktopRuntimeHealth';
import type { DesktopRuntimeOperationPlans } from './desktopRuntimeOperations';
import type { DesktopOpenConnectionProgress } from './desktopOpenConnectionProgress';
import type { DesktopOpenConnectionTiming } from './desktopOpenConnectionProgress';
import type { DesktopRuntimeLifecycleProgress } from './desktopRuntimeLifecycleProgress';
import type { DesktopOperationFailurePresentation } from './desktopOperationFailure';
import type { RuntimeServiceProviderConnectionState, RuntimeServiceSnapshot } from './runtimeService';
import type { DesktopTranslationKey } from './i18n/desktopI18n';
import type { DesktopComponentTaskProgress } from './desktopComponentTaskProgress';
import type { DesktopPlatformCapabilities } from './desktopPlatformCapabilities';
import type { DesktopRuntimePlatform } from './desktopRuntimePlatform';
import type { DesktopWSLDiscoverySnapshot } from './desktopWSL';
import type {
  DesktopEnvironmentSource,
  DesktopGatewayConnectionKind,
  DesktopGatewayAttachment,
  DesktopGatewayDiagnosis,
  DesktopGatewayServiceState,
  DesktopGatewaySource,
  DesktopGatewayStatus,
  DesktopGatewayTrustState,
} from './desktopGateway';
import {
  normalizeDesktopRuntimeHostAccess,
  normalizeDesktopRuntimePlacement,
  type DesktopRuntimeHostAccess,
  type DesktopRuntimePlacement,
  type DesktopRuntimeTargetID,
} from './desktopRuntimePlacement';
import type { DesktopCloudEnvironmentCandidate, DesktopRuntimeConnectionTarget } from "./runtimeConnectionTarget";
import { normalizeDesktopCloudRuntimeLinkRequestTarget } from './environmentManagementPrinciples';

export type { DesktopComponentTaskProgress } from './desktopComponentTaskProgress';

export const DESKTOP_LAUNCHER_GET_SNAPSHOT_CHANNEL = 'redeven-desktop:launcher-get-snapshot';
export const DESKTOP_LAUNCHER_PERFORM_ACTION_CHANNEL = 'redeven-desktop:launcher-perform-action';
export const DESKTOP_LAUNCHER_SNAPSHOT_UPDATED_CHANNEL = 'redeven-desktop:launcher-snapshot-updated';
export const DESKTOP_LAUNCHER_ACTION_PROGRESS_CHANNEL = 'redeven-desktop:launcher-action-progress';

export type DesktopTargetKind = 'local_environment' | 'wsl_environment' | 'external_local_ui' | 'ssh_environment' | 'gateway_environment';
export type DesktopWelcomeEntryReason = 'app_launch' | 'switch_environment' | 'connect_failed' | 'blocked';
export type DesktopWelcomeIssueScope = 'local_environment' | 'remote_environment' | 'startup';
export type DesktopLauncherSurface = 'connect_environment' | 'environment_settings' | 'flower' | 'tessiven';
export type DesktopLauncherProgressSurface = 'open' | 'runtime_lifecycle' | 'reinstall' | 'gateway';
export type DesktopEnvironmentEntryKind = 'local_environment' | 'wsl_environment' | 'provider_environment' | 'gateway_environment' | 'external_local_ui' | 'ssh_environment';
export type DesktopEnvironmentEntryTag = 'Open' | 'Saved' | 'Local' | 'Provider' | 'Gateway' | 'Resolve' | '';
export type DesktopEnvironmentEntryCategory = 'local' | 'provider' | 'gateway' | 'saved';
export type DesktopEnvironmentOpenAction = 'open' | 'opening' | 'focus';
export type DesktopLauncherCloseAction = 'quit' | 'close_launcher';
export type DesktopLocalEnvironmentStateRoute = 'local_host' | 'remote_desktop';
export type DesktopLocalRuntimeState = 'not_running' | 'running';
export type DesktopLocalCloseBehavior = 'detaches' | 'not_applicable';
export type DesktopLauncherSessionLifecycle = 'opening' | 'open' | 'closing';
export type DesktopLauncherOperationStatus =
  | 'running'
  | 'canceling'
  | 'canceled'
  | 'needs_confirmation'
  | 'cleanup_running'
  | 'cleanup_failed'
  | 'failed'
  | 'succeeded';
export type DesktopStepProgressStepStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'canceled';
export type DesktopStepProgressStep = Readonly<{
  id: string;
  backend_event?: string;
  label: string;
  label_key?: DesktopTranslationKey;
  status: DesktopStepProgressStepStatus;
  started_at_unix_ms?: number;
  detail?: string;
  detail_key?: DesktopTranslationKey;
  tasks?: readonly DesktopComponentTaskProgress[];
}>;
export type DesktopStepProgress = Readonly<{
  active_step_id: string;
  steps: readonly DesktopStepProgressStep[];
}>;
export type DesktopLauncherOperationSubjectKind =
  | 'local_environment'
  | 'provider_environment'
  | 'external_local_ui'
  | 'ssh_environment'
  | 'runtime_target'
  | 'gateway'
  | 'control_plane';
export type DesktopLauncherActionOutcome =
  | 'gateway_membership_updated'
  | 'opened_environment_window'
  | 'focused_environment_window'
  | 'started_environment_runtime'
  | 'runtime_maintenance_required'
  | 'restarted_environment_runtime'
  | 'updated_environment_runtime'
  | 'opened_desktop_update_handoff'
  | 'connected_provider_runtime'
  | 'disconnected_provider_runtime'
  | 'stopped_environment_runtime'
  | 'canceled_launcher_operation'
  | 'dismissed_launcher_operation'
  | 'refreshed_environment_runtime'
  | 'refreshed_all_environment_runtimes'
  | 'opened_utility_window'
  | 'focused_utility_window'
  | 'opened_flower'
  | 'opened_environment_center'
  | 'started_control_plane_connect'
  | 'refreshed_control_plane'
  | 'signed_out_control_plane'
  | 'saved_gateway'
  | 'enabled_gateway'
  | 'disabled_gateway'
  | 'checked_gateway'
  | 'gateway_sync_in_progress'
  | 'synced_gateway'
  | 'paired_gateway'
  | 'refreshed_gateway'
  | 'started_gateway'
  | 'stopped_gateway'
  | 'restarted_gateway'
  | 'updated_gateway'
  | 'reinstalled_gateway'
  | 'previewed_reinstall_target'
  | 'reinstall_target_in_progress'
  | 'reinstalled_target'
  | 'refreshed_gateway_catalog'
  | 'refreshed_gateway_status'
  | 'deleted_gateway'
  | 'gateway_invitation_created'
  | 'gateway_members_updated'
  | 'initialized_environment'
  | 'reconciled_runtime_operation'
  | 'saved_environment'
  | 'deleted_environment'
  | 'closed_launcher'
  | 'quit_app';
export type DesktopLauncherActionFailureScope = 'environment' | 'control_plane' | 'gateway' | 'dialog' | 'global';
export type DesktopLauncherActionFailureCode =
  | 'session_stale'
  | 'environment_opening'
  | 'environment_missing'
  | 'environment_in_use'
  | 'environment_route_unavailable'
  | 'environment_offline'
  | 'environment_status_stale'
  | 'runtime_not_started'
  | 'runtime_not_ready'
  | 'runtime_lifecycle_in_progress'
  | 'control_plane_missing'
  | 'control_plane_environment_missing'
  | 'provider_environment_removed'
  | 'control_plane_auth_required'
  | 'provider_sync_in_progress'
  | 'provider_sync_required'
  | 'provider_unreachable'
  | 'provider_invalid_response'
  | 'cloud_link_failed'
  | 'gateway_attachment_failed'
  | 'runtime_start_failed'
  | 'gateway_start_required'
  | 'gateway_update_required'
  | 'gateway_not_manageable'
  | 'gateway_service_unreachable'
  | 'gateway_container_unavailable'
  | 'gateway_bridge_unavailable'
  | 'gateway_service_start_failed'
  | 'gateway_service_stop_failed'
  | 'gateway_service_restart_failed'
  | 'gateway_service_update_failed'
  | 'gateway_reinstall_required'
  | 'gateway_pairing_required'
  | 'local_environment_reinstall_required'
  | 'reinstall_unsupported'
  | 'reinstall_preflight_expired'
  | 'reinstall_target_changed'
  | 'reinstall_failed'
  | 'gateway_catalog_failed'
  | 'confirmation_required'
  | 'operation_missing'
  | 'operation_not_cancelable'
  | 'action_invalid';
export type DesktopLauncherActionKind =
  | 'manage_runtime_cloud'
  | 'manage_runtime_gateway'
  | 'close_runtime_gateway'
  | 'open_local_environment'
  | 'open_provider_environment'
  | 'open_gateway_environment'
  | 'open_remote_environment'
  | 'open_ssh_environment'
  | 'prepare_environment_open'
  | 'start_environment_runtime'
  | 'restart_environment_runtime'
  | 'update_environment_runtime'
  | 'manage_desktop_update'
  | 'connect_cloud_runtime'
  | 'disconnect_cloud_runtime'
  | 'stop_environment_runtime'
  | 'refresh_environment_runtime'
  | 'refresh_all_environment_runtimes'
  | 'start_control_plane_connect'
  | 'set_provider_environment_pinned'
  | 'set_environment_registration_pinned'
  | 'open_environment_settings'
  | 'open_flower'
  | 'open_environment_center'
  | 'focus_environment_window'
  | 'refresh_control_plane'
  | 'sign_out_control_plane'
  | 'upsert_gateway'
  | 'set_gateway_enabled'
  | 'refresh_gateway'
  | 'check_gateway'
  | 'sync_gateway'
  | 'pair_gateway'
  | 'start_gateway'
  | 'stop_gateway'
  | 'restart_gateway'
  | 'update_gateway'
  | 'reinstall_gateway'
  | 'preview_reinstall_target'
  | 'reinstall_target'
  | 'refresh_gateway_catalog'
  | 'refresh_gateway_status'
  | 'delete_gateway'
  | 'upsert_environment_registration'
  | 'invite_gateway_runtime'
  | 'acknowledge_gateway_operation'
  | 'issue_gateway_access_code'
  | 'list_gateway_clients'
  | 'revoke_gateway_client'
  | 'update_gateway_endpoints'
  | 'update_gateway_network_settings'
  | 'remove_gateway_member'
  | 'reevaluate_gateway_egress'
  | 'update_gateway_policy'
  | 'update_gateway_members'

  | 'set_environment_access_route'
  | 'delete_environment_registration'
  | 'cancel_launcher_operation'
  | 'dismiss_launcher_operation'
  | 'migrate_development_credentials'
  | 'close_launcher_or_quit';

export type DesktopWelcomeIssue = Readonly<{
  scope: DesktopWelcomeIssueScope;
  code: string;
  title: string;
  title_key?: DesktopTranslationKey;
  message: string;
  message_key?: DesktopTranslationKey;
  diagnostics_copy: string;
  target_url: string;
  environment_id?: string;
  ssh_details?: DesktopSSHEnvironmentDetails;
}>;

export type DesktopOpenEnvironmentWindow = Readonly<{
  session_key: string;
  target_kind: DesktopTargetKind;
  environment_id: string;
  label: string;
  local_ui_url: string;
  lifecycle: Extract<DesktopLauncherSessionLifecycle, 'open'>;
}>;

export type DesktopLauncherRuntimeTarget = Readonly<
  Partial<{
    runtime_target_id: DesktopRuntimeTargetID;
    placement_target_id: DesktopRuntimeTargetID;
    host_access: DesktopRuntimeHostAccess;
    placement: DesktopRuntimePlacement;
    environment_id: string;
    cloud_origin: string;
    cloud_id: string;
    env_public_id: string;
    external_local_ui_url: string;
    label: string;
    force_runtime_update: boolean;
    auto_runtime_probe_enabled: boolean;
    ssh_password: string;
    ssh_password_mode: 'keep' | 'replace' | 'clear';
    operation_key: string;
    operation_started_at_unix_ms: number;
  }>
  & Partial<DesktopSSHEnvironmentDetails>
>;

export type DesktopGatewayStartPolicy = 'require_ready' | 'start_if_needed';

export type DesktopGatewayStartRequiredRetryAction = Readonly<
  | {
      kind: 'sync_gateway';
      connection_id: string;
      start_policy: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
    }
  | {
      kind: 'pair_gateway';
      connection_id: string;
      start_policy: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
    }
  | {
      kind: 'open_gateway_environment';
      environment_id: string;
      connection_id: string;
      gateway_env_id: string;
      label: string;
      start_policy: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
    }
>;
export type DesktopGatewayResolveFocus =
  | 'url_endpoint'
  | 'ssh_host'
  | 'ssh_auth'
  | 'container'
  | 'identity_trust';

export type DesktopGatewayStartRequiredPayload = Readonly<{
  connection_id: string;
  gateway_label: string;
  reason: 'sync_gateway' | 'pair_gateway' | 'open_gateway_environment';
  service_state?: DesktopGatewayServiceState;
  retry_action: DesktopGatewayStartRequiredRetryAction;
}>;

export type EnvironmentRegistrationRef =
  | Readonly<{ kind: 'local_environment'; id: string }>
  | Readonly<{ kind: 'runtime_target'; id: DesktopRuntimeTargetID }>
  | Readonly<{ kind: 'saved_environment'; id: string }>
  | Readonly<{ kind: 'gateway_environment'; connection_id: string; gateway_env_id: string }>;

export type DesktopEnvironmentRegistrationUpsert = Readonly<
  | {
      registration_ref: Extract<EnvironmentRegistrationRef, { kind: 'saved_environment' }>;
      label: string;
      external_local_ui_url: string;
      auto_runtime_probe_enabled: boolean;
    }
  | ({
      registration_ref: Extract<EnvironmentRegistrationRef, { kind: 'runtime_target' }>;
      label: string;
      auto_runtime_probe_enabled: boolean;
    } & Required<Pick<DesktopLauncherRuntimeTarget, 'host_access' | 'placement'>>
      & Pick<DesktopLauncherRuntimeTarget, 'ssh_password' | 'ssh_password_mode'>)

>;

export type DesktopEnvironmentEntry = Readonly<{
  verified_runtime_identity?: string;
  gateway_identity_fingerprint?: string;
  access_group_id?: string;
  access_preference_key?: string;
  access_routes?: readonly EnvironmentAccessRoute[];
  default_access_route_id?: string;
  default_access_route_missing?: boolean;
  id: string;
  kind: DesktopEnvironmentEntryKind;
  /** Authoritative registration owner; never infer storage from the presentation kind. */
  registration_ref?: EnvironmentRegistrationRef;
  label: string;
  local_ui_url: string;
  secondary_text: string;
  local_environment_kind?: 'local' | 'controlplane';
  local_environment_ui_bind?: string;
  local_ui_urls?: readonly string[];
  local_environment_ui_password_configured?: boolean;
  local_environment_runtime_state?: DesktopLocalRuntimeState;
  local_environment_runtime_url?: string;
  local_environment_runtime_service?: RuntimeServiceSnapshot;
  local_environment_close_behavior?: DesktopLocalCloseBehavior;
  local_environment_has_local_hosting?: boolean;
  local_environment_has_remote_desktop?: boolean;
  reinstall_required?: boolean;
  local_environment_preferred_open_route?: 'auto' | DesktopLocalEnvironmentStateRoute;
  default_open_route?: DesktopLocalEnvironmentStateRoute;
  open_local_session_key?: string;
  open_local_session_lifecycle?: DesktopLauncherSessionLifecycle;
  open_remote_session_key?: string;
  open_remote_session_lifecycle?: DesktopLauncherSessionLifecycle;
  runtime_connection_target?: DesktopRuntimeConnectionTarget;
  provider_environment_candidates?: readonly DesktopCloudEnvironmentCandidate[];
  managed_runtime_target_id?: DesktopRuntimeTargetID;
  managed_runtime_placement_target_id?: DesktopRuntimeTargetID;
  managed_runtime_host_access?: DesktopRuntimeHostAccess;
  managed_runtime_placement?: DesktopRuntimePlacement;
  managed_runtime_open_connection_required?: boolean;
  cloud_linked_runtime_summary?: Readonly<{
    runtime_target_id: DesktopRuntimeTargetID;
    runtime_kind: DesktopRuntimeConnectionTarget['kind'];
    label: string;
    provider_connection_state: RuntimeServiceProviderConnectionState;
  }>;
  cloud_origin?: string;
  cloud_id?: string;
  env_public_id?: string;
  provider_source_id?: string;
  remote_environment_url?: string;
  provider_status?: string;
  provider_lifecycle_status?: string;
  provider_last_seen_at_unix_ms?: number;
  control_plane_sync_state?: DesktopControlPlaneSyncState;
  local_route_state?: DesktopLocalRouteState;
  remote_route_state?: DesktopProviderRemoteRouteState;
  remote_catalog_freshness?: DesktopProviderCatalogFreshness;
  remote_state_reason?: string;
  ssh_details?: DesktopSSHEnvironmentDetails;
  ssh_password_configured?: boolean;
  connection_id?: string;
  gateway_label?: string;
  gateway_env_id?: string;
  gateway_status?: DesktopGatewayStatus;
  gateway_connection_kind?: DesktopGatewayConnectionKind;
  gateway_trust_state?: DesktopGatewayTrustState;
  gateway_status_message?: string;
  gateway_endpoint_label?: string;
  gateway_member?: RuntimeAttachment;
  gateway_access_result?: DesktopGatewayAttachment['last_access_result'];
  gateway_sync_state?: DesktopGatewaySource['sync_state'];
  environment_source?: DesktopEnvironmentSource;
  pinned: boolean;
  control_plane_label?: string;
  tag: DesktopEnvironmentEntryTag;
  category: DesktopEnvironmentEntryCategory;
  window_state: DesktopEnvironmentWindowState;
  is_open: boolean;
  is_opening: boolean;
  runtime_health: DesktopRuntimeHealth;
  runtime_service?: RuntimeServiceSnapshot;
  runtime_started_at_unix_ms?: number;
  runtime_platform?: DesktopRuntimePlatform;
  runtime_linux_distribution?: string;
  runtime_maintenance?: DesktopRuntimeMaintenanceRequirement;
  runtime_operations: DesktopRuntimeOperationPlans;
  auto_runtime_probe_enabled?: boolean;
  auto_runtime_probe_configurable?: boolean;
  open_session_key: string;
  open_session_lifecycle?: DesktopLauncherSessionLifecycle;
  open_action: DesktopEnvironmentOpenAction;
  can_edit: boolean;
  can_delete: boolean;
  created_at_ms: number;
  last_used_at_ms: number;
}>;

export type DesktopWelcomeSnapshot = Readonly<{
  credential_recovery?: Readonly<{ can_migrate: boolean; failed: boolean }>;
  snapshot_revision?: number;
  snapshot_generation?: number;
  /** Explicit host navigation; ordinary snapshot refreshes do not change pages. */
  navigation_revision?: number;
  flower_settings_focus_revision?: number;
  platform_capabilities: DesktopPlatformCapabilities;
  wsl_discovery: DesktopWSLDiscoverySnapshot | null;
  default_flower_runtime_target_id: DesktopRuntimeTargetID | null;
  surface: DesktopLauncherSurface;
  entry_reason: DesktopWelcomeEntryReason;
  close_action: DesktopLauncherCloseAction;
  open_windows: readonly DesktopOpenEnvironmentWindow[];
  environments: readonly DesktopEnvironmentEntry[];
  gateway_sources: readonly DesktopGatewaySource[];
  redeven_cloud_origins: readonly string[];
  control_planes: readonly DesktopControlPlaneSummary[];
  action_progress: readonly DesktopLauncherActionProgress[];
  operations: readonly DesktopLauncherOperationSnapshot[];
  suggested_remote_url: string;
  issue: DesktopWelcomeIssue | null;
  settings_environment_id: string;
}>;

export function desktopWelcomeSnapshotIsAtLeastGeneration(
  snapshot: Pick<DesktopWelcomeSnapshot, 'snapshot_generation'>,
  currentGeneration: number,
): boolean {
  return (snapshot.snapshot_generation ?? 0) >= currentGeneration;
}

export function desktopWelcomeSnapshotGeneration(
  snapshot: Pick<DesktopWelcomeSnapshot, 'snapshot_generation'>,
): number {
  const generation = Number(snapshot.snapshot_generation);
  return Number.isFinite(generation) && generation > 0 ? generation : 0;
}

export function desktopWelcomeSnapshotRevision(
  snapshot: Pick<DesktopWelcomeSnapshot, 'snapshot_revision'>,
): number {
  const revision = Number(snapshot.snapshot_revision);
  return Number.isFinite(revision) && revision > 0 ? revision : 0;
}

export function selectLatestDesktopWelcomeSnapshot<T extends Pick<
  DesktopWelcomeSnapshot,
  'snapshot_generation' | 'snapshot_revision'
>>(
  current: T,
  next: T,
): T {
  return selectEnvironmentSnapshot(current, next, value => ({
    generation: desktopWelcomeSnapshotGeneration(value), revision: desktopWelcomeSnapshotRevision(value),
  }));
}

export type DesktopLauncherOperationSnapshot = Readonly<{
  operation_key: string;
  action: DesktopLauncherActionKind;
  subject_kind: DesktopLauncherOperationSubjectKind;
  subject_id: string;
  subject_generation: number;
  environment_id?: string;
  environment_label?: string;
  connection_id?: string;
  gateway_environment_id?: string;
  cloud_origin?: string;
  cloud_id?: string;
  started_at_unix_ms: number;
  updated_at_unix_ms: number;
  operation_revision?: number;
  status: DesktopLauncherOperationStatus;
  phase: string;
  title: string;
  title_key?: DesktopTranslationKey;
  detail: string;
  detail_key?: DesktopTranslationKey;
  active_progress_surface?: DesktopLauncherProgressSurface;
  lifecycle_progress?: DesktopRuntimeLifecycleProgress;
  open_progress?: DesktopOpenConnectionProgress;
  open_timing?: DesktopOpenConnectionTiming;
  step_progress?: DesktopStepProgress;
  reinstall_preview?: DesktopReinstallTargetPreview;
  gateway_diagnosis?: DesktopGatewayDiagnosis;
  presentation_context?: 'flower_warmup';
  cancelable: boolean;
  deleted_subject: boolean;
  next_actions?: readonly DesktopLauncherOperationNextAction[];
  failure?: DesktopOperationFailurePresentation;
}>;

export type DesktopLauncherOperationNextAction = Readonly<
  | {
      kind: 'retry';
      operation_key: string;
      label: string;
      label_key?: DesktopTranslationKey;
      retry_action?: DesktopLauncherActionRequest;
    }
  | {
      kind: 'refresh_status';
      environment_id?: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'refresh_gateway';
      connection_id: string;
    }
  | {
      kind: 'check_gateway';
      connection_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'refresh_gateway_status';
      connection_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'refresh_gateway_catalog';
      connection_id: string;
      start_policy?: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'copy_diagnostics';
      operation_key: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'dismiss';
      operation_key: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'update_runtime';
      environment_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'start_gateway';
      connection_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'stop_gateway';
      connection_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'restart_gateway';
      connection_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'update_gateway' | 'reinstall_gateway';
      connection_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'reinstall_target';
      environment_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
      mode?: 'wipe_data' | 'preserve_data';
      preflight_id?: string;
      operation_key?: string;
    }
  | {
      kind: 'resolve_gateway';
      connection_id: string;
      resolve_focus?: DesktopGatewayResolveFocus;
      label: string;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'open_gateway_environment';
      connection_id: string;
      environment_id: string;
      gateway_env_id: string;
      label: string;
      start_policy?: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
      label_key?: DesktopTranslationKey;
    }
  | {
      kind: 'manage_desktop_update';
      environment_id: string;
      label: string;
      label_key?: DesktopTranslationKey;
    }
>;

export type DesktopLauncherActionRequest = Readonly<
  | ({kind: 'manage_runtime_cloud'; runtime_target_id: DesktopRuntimeTargetID} & RuntimeCloudOperation)
  | { kind: 'close_runtime_gateway'; runtime_target_id: DesktopRuntimeTargetID; connection_token: number }
  | { kind: 'manage_runtime_gateway'; runtime_target_id: DesktopRuntimeTargetID; connection_token?: number; operation: 'preview'; address: string; code: string; purpose: GatewayEnrollmentPurpose }
  | { kind: 'manage_runtime_gateway'; runtime_target_id: DesktopRuntimeTargetID; connection_token?: number; ssh_password?: string; operation: GatewayAttachmentOperation; preview_id?: string; gateway_id?: string; attachment_id?: string; pending_only?: boolean; route_impact_acknowledged?: boolean }
  | {
      kind: 'open_local_environment';
      document?: DocumentDestination;
      environment_id: string;
      route?: 'auto' | DesktopLocalEnvironmentStateRoute;
      runtime_recovery?: 'restart';
    } & DesktopLauncherRuntimeTarget
  | {
      kind: 'open_provider_environment';
      environment_id: string;
      route?: 'auto' | DesktopLocalEnvironmentStateRoute;
    }
  | {
      kind: 'open_gateway_environment';
      environment_id: string;
      connection_id: string;
      gateway_env_id: string;
      label: string;
      start_policy?: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
    }
  | {
      kind: 'open_remote_environment';
      external_local_ui_url: string;
      environment_id?: string;
      label?: string;
    }
  | ({
      kind: 'prepare_environment_open';
    } & DesktopLauncherRuntimeTarget)
  | ({
      kind: 'open_ssh_environment';
      environment_id?: string;
      label?: string;
    } & DesktopSSHEnvironmentDetails & DesktopLauncherRuntimeTarget)
  | ({
      kind: 'start_environment_runtime';
    } & DesktopLauncherRuntimeTarget)
  | ({
      kind: 'restart_environment_runtime';
    } & DesktopLauncherRuntimeTarget)
  | ({
      kind: 'update_environment_runtime';
    } & DesktopLauncherRuntimeTarget)
  | {
      kind: 'manage_desktop_update';
      environment_id: string;
      label?: string;
    }
  | {
      kind: 'connect_cloud_runtime';
      provider_environment_id: string;
      runtime_target_id: DesktopRuntimeTargetID;
  }
  | {
      kind: 'disconnect_cloud_runtime';
      provider_environment_id?: string;
      runtime_target_id: DesktopRuntimeTargetID;
  }
  | ({
      kind: 'stop_environment_runtime';
    } & DesktopLauncherRuntimeTarget)
  | ({
      kind: 'refresh_environment_runtime';
    } & DesktopLauncherRuntimeTarget)
  | {
      kind: 'refresh_all_environment_runtimes';
    }
  | {
      kind: 'start_control_plane_connect';
      cloud_origin: string;
      display_label?: string;
    }
  | {
      kind: 'set_provider_environment_pinned';
      environment_id: string;
      pinned: boolean;
    }
  | {
      kind: 'set_environment_registration_pinned';
      registration_ref: EnvironmentRegistrationRef;
      pinned: boolean;
    }
  | {
      kind: 'open_environment_settings';
      environment_id: string;
    }
  | {
      kind: 'open_flower';
    }
  | {
      kind: 'open_environment_center';
    }
  | {
      kind: 'focus_environment_window';
      session_key: string;
    }
  | {
      kind: 'refresh_control_plane';
      cloud_origin: string;
      cloud_id: string;
    }
  | {
      kind: 'sign_out_control_plane';
      cloud_origin: string;
      cloud_id: string;
    }
  | {
      kind: 'upsert_gateway';
      connection_id?: string;
      display_name: string;
      connection_kind: 'url';
      gateway_url: string;
      access_code?: string;
      allow_loopback_http: boolean;
    }
  | {
      kind: 'upsert_gateway';
      connection_id?: string;
      display_name: string;
      connection_kind: Exclude<DesktopGatewayConnectionKind, 'url'>;
      host_access: DesktopRuntimeHostAccess;
      placement: DesktopRuntimePlacement;
      ssh_password?: string;
      ssh_password_mode?: 'keep' | 'replace' | 'clear';
    }
  | {
      kind: 'refresh_gateway';
      connection_id: string;
    }
  | {
      kind: 'check_gateway';
      connection_id: string;
    }
  | {
      kind: 'pair_gateway';
      connection_id: string;
      start_policy?: DesktopGatewayStartPolicy;
    }
  | {
      kind: 'sync_gateway';
      connection_id: string;
      start_policy?: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
    }
  | {
      kind: 'set_gateway_enabled';
      connection_id: string;
      enabled: boolean;
    }
  | {
      kind: 'start_gateway';
      connection_id: string;
    }
  | {
      kind: 'stop_gateway';
      connection_id: string;
      impact_acknowledged?: boolean;
    }
  | {
      kind: 'restart_gateway';
      connection_id: string;
      impact_acknowledged?: boolean;
    }
  | {
      kind: 'update_gateway';
      connection_id: string;
      impact_acknowledged?: boolean;
    }
  | {
      kind: 'reinstall_gateway';
      connection_id: string;
      reset_configuration?: boolean;
      listen_addresses?: string[];
      impact_acknowledged?: boolean;
    }
  | {
      kind: 'preview_reinstall_target';
      environment_id: string;
      mode?: 'wipe_data' | 'preserve_data';
    }
  | {
      kind: 'reinstall_target';
      environment_id: string;
      preflight_id: string;
      operation_key?: string;
      mode?: 'wipe_data' | 'preserve_data';
      impact_acknowledged: true;
    }
  | {
      kind: 'refresh_gateway_status';
      connection_id: string;
    }
  | {
      kind: 'upsert_environment_registration';
      registration: DesktopEnvironmentRegistrationUpsert;
    }
  | { kind: 'invite_gateway_runtime'; connection_id: string }
  | { kind: 'acknowledge_gateway_operation'; connection_id: string; operation_id: string }
  | { kind: 'issue_gateway_access_code'; connection_id: string }
  | { kind: 'list_gateway_clients'; connection_id: string }
  | { kind: 'revoke_gateway_client'; connection_id: string; client_key_id: string }
  | { kind: 'update_gateway_network_settings'; connection_id: string; expected_network_version?: string; settings: GatewayNetworkSettings }
  | { kind: 'update_gateway_endpoints'; connection_id: string; expected_network_version?: string; endpoints: readonly GatewayEndpoint[] }
  | { kind: 'remove_gateway_member'; connection_id: string; attachment_id: string; attachment_version: number }
  | { kind: 'reevaluate_gateway_egress'; connection_id: string; attachment_id: string; attachment_version: number }
  | { kind: 'update_gateway_policy'; connection_id: string; policy: GatewayPolicy }
  | { kind: 'update_gateway_members'; connection_id: string; items: readonly { attachment_id: string; expected_attachment_version: number; expected_egress_permission: GatewayEgressPermission; egress_permission: GatewayEgressPermission }[] }
  | { kind: 'set_environment_access_route'; environment_id: string; route_id: string }
  | {
      kind: 'delete_environment_registration';
      registration_ref: EnvironmentRegistrationRef;
      replacement_route_id?: string;
    }
  | {
      kind: 'refresh_gateway_catalog';
      connection_id: string;
      start_policy?: Extract<DesktopGatewayStartPolicy, 'start_if_needed'>;
    }
  | {
      kind: 'delete_gateway';
      connection_id: string;
    }
  | {
      kind: 'cancel_launcher_operation';
      operation_key: string;
    }
  | {
      kind: 'dismiss_launcher_operation';
      operation_key: string;
    }
  | { kind: 'migrate_development_credentials' }
  | {
      kind: 'close_launcher_or_quit';
    }
>;

export type DesktopLauncherActionSuccess = Readonly<{
  connection_id?: string;
  gateway_access_code?: GatewayClientAccessCode;
  gateway_clients?: readonly GatewayAuthorizedClient[];
  gateway_invitation_code?: GatewayInvitationCodeDelivery;
 cloud_error_code?: string;
 cloud_route_operation?: CloudRouteOperation;
 gateway_preview?: GatewayJoinPreview;
  gateway_member_results?: readonly RuntimeAttachmentOperationResult[];
  gateway_membership?: GatewayAttachmentSnapshot;
  gateway_endpoints?: readonly GatewayEndpoint[];
  gateway_network_settings?: Readonly<{ network_version?: string; settings: GatewayNetworkSettings; restart_required: boolean }>;
  ok: true;
  outcome: DesktopLauncherActionOutcome;
  environment_id?: string;
  operation_key?: string;
  operation_started_at_unix_ms?: number;
  session_key?: string;
  utility_window_kind?: 'launcher' | 'environment_settings';
  reinstall_preview?: DesktopReinstallTargetPreview;
}>;

export type DesktopReinstallTargetPreview = Readonly<{
  preflight_id: string;
  operation_key: string;
  environment_id: string;
  label: string;
  target_kind: 'local_host' | 'wsl_host' | 'ssh_host' | 'local_container' | 'ssh_container';
  host_label: string;
  container_id?: string;
  container_engine?: string;
  target_root: string;
  target_exists: boolean;
  target_exists_known: boolean;
  affected_environment_ids: readonly string[];
  processes: readonly Readonly<{
    pid: number;
    parent_pid?: number;
    process_started_at_unix_ms: number;
    role: string;
    executable_path: string;
    identity_status: 'verified' | 'incomplete';
    stop_authority: 'automatic' | 'blocked';
    reason_code?: string;
  }>[];
  deleted_data_keys: readonly (
    | 'runtime_managed_packages'
    | 'workspace_projects_application_data'
    | 'floret_redevplugin_data'
    | 'trust_identity_catalog_environment_config'
  )[];
  expires_at_unix_ms: number;
  mode: 'wipe_data' | 'preserve_data';
}>;

export type DesktopLauncherActionFailure = Readonly<{
 cloud_error_code?: string;
 gateway_error_code?: string;
 gateway_operation_id?: string;
  ok: false;
  code: DesktopLauncherActionFailureCode;
  scope: DesktopLauncherActionFailureScope;
  message: string;
  environment_id?: string;
  connection_id?: string;
  gateway_label?: string;
  gateway_environment_id?: string;
  operation_key?: string;
  cloud_origin?: string;
  cloud_id?: string;
  env_public_id?: string;
  should_refresh_snapshot?: boolean;
  failure?: DesktopOperationFailurePresentation;
  retry_action?: DesktopLauncherActionRequest;
  continuation_action?: DesktopLauncherActionRequest;
  resolve_focus?: DesktopGatewayResolveFocus;
  gateway_start_required_payload?: DesktopGatewayStartRequiredPayload;
}>;

export type DesktopLauncherActionResult = DesktopLauncherActionSuccess | DesktopLauncherActionFailure;

export type DesktopLauncherActionProgress = Readonly<{
  action: DesktopLauncherActionKind;
  environment_id?: string;
  environment_label?: string;
  connection_id?: string;
  gateway_environment_id?: string;
  operation_key?: string;
  subject_kind?: DesktopLauncherOperationSubjectKind;
  subject_id?: string;
  started_at_unix_ms?: number;
  updated_at_unix_ms?: number;
  operation_revision?: number;
  status?: DesktopLauncherOperationStatus;
  phase: string;
  title: string;
  title_key?: DesktopTranslationKey;
  detail: string;
  detail_key?: DesktopTranslationKey;
  active_progress_surface?: DesktopLauncherProgressSurface;
  lifecycle_progress?: DesktopRuntimeLifecycleProgress;
  open_progress?: DesktopOpenConnectionProgress;
  open_timing?: DesktopOpenConnectionTiming;
  step_progress?: DesktopStepProgress;
  reinstall_preview?: DesktopReinstallTargetPreview;
  gateway_diagnosis?: DesktopGatewayDiagnosis;
  presentation_context?: 'flower_warmup';
  cancelable?: boolean;
  deleted_subject?: boolean;
  next_actions?: readonly DesktopLauncherOperationNextAction[];
  failure?: DesktopOperationFailurePresentation;
}>;

export function isDesktopLauncherActionFailure(
  result: DesktopLauncherActionResult | null | undefined,
): result is DesktopLauncherActionFailure {
  return result?.ok === false;
}

export function isDesktopLauncherActionSuccess(
  result: DesktopLauncherActionResult | null | undefined,
): result is DesktopLauncherActionSuccess {
  return result?.ok === true;
}

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizeSSHPasswordMode(value: unknown): 'keep' | 'replace' | 'clear' {
  const mode = compact(value);
  return mode === 'keep' || mode === 'clear' ? mode : 'replace';
}

function normalizeGatewayStartPolicy(
  value: unknown,
  allowed: readonly DesktopGatewayStartPolicy[],
): DesktopGatewayStartPolicy | undefined {
  const policy = compact(value) as DesktopGatewayStartPolicy;
  return allowed.includes(policy) ? policy : undefined;
}

function normalizeEnvironmentRegistrationRef(
  value: unknown,
  options: Readonly<{ allow_empty_id?: boolean }> = {},
): EnvironmentRegistrationRef | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  const kind = compact(candidate.kind);
  const allowEmptyID = options.allow_empty_id === true;
  if (kind === 'gateway_environment') {
    const gatewayID = compact(candidate.connection_id);
    const gatewayEnvID = compact(candidate.gateway_env_id);
    return gatewayID !== '' && (allowEmptyID || gatewayEnvID !== '')
      ? { kind, connection_id: gatewayID, gateway_env_id: gatewayEnvID }
      : null;
  }
  if (kind === 'local_environment' || kind === 'runtime_target' || kind === 'saved_environment') {
    const id = compact(candidate.id);
    if (!allowEmptyID && id === '') return null;
    return kind === 'runtime_target'
      ? { kind, id: id as DesktopRuntimeTargetID }
      : { kind, id };
  }
  return null;
}


function normalizeDesktopLauncherRuntimeTarget(
  candidate: Record<string, unknown>,
): DesktopLauncherRuntimeTarget | null {
  const allowedFields = new Set([
    'kind', 'runtime_target_id', 'placement_target_id', 'host_access', 'placement',
    'environment_id', 'cloud_origin', 'cloud_id', 'env_public_id', 'external_local_ui_url',
    'route',
    'label', 'force_runtime_update', 'auto_runtime_probe_enabled', 'ssh_password', 'ssh_password_mode',
    'operation_key', 'operation_started_at_unix_ms',
    'ssh_destination', 'ssh_port', 'auth_mode', 'connect_timeout_seconds', 'runtime_root',
    'bootstrap_strategy', 'release_base_url',
  ]);
  if (Object.keys(candidate).some((field) => !allowedFields.has(field))) {
    return null;
  }
  const runtimeTargetID = compact(candidate.runtime_target_id);
  const placementTargetID = compact(candidate.placement_target_id);
  let hostAccess: DesktopRuntimeHostAccess | undefined;
  let placement: DesktopRuntimePlacement | undefined;
  if (candidate.host_access != null) {
    try {
      hostAccess = normalizeDesktopRuntimeHostAccess(candidate.host_access);
    } catch {
      return null;
    }
  }
  if (candidate.placement != null) {
    try {
      placement = normalizeDesktopRuntimePlacement(candidate.placement);
    } catch {
      return null;
    }
  }
  const environmentID = compact(candidate.environment_id);
  const cloudOriginRaw = compact(candidate.cloud_origin);
  const cloudID = compact(candidate.cloud_id);
  const envPublicID = compact(candidate.env_public_id);
  const externalLocalUIURL = compact(candidate.external_local_ui_url);
  const label = compact(candidate.label);
  const operationKey = compact(candidate.operation_key);
  const operationStartedAtUnixMS = Number(candidate.operation_started_at_unix_ms);
  const sshDestination = compact(candidate.ssh_destination);
  const sshPortText = compact(candidate.ssh_port);
  const sshAuthMode = compact(candidate.auth_mode);
  const remoteInstallDir = compact(candidate.runtime_root);
  const bootstrapStrategy = compact(candidate.bootstrap_strategy);
  const releaseBaseURL = compact(candidate.release_base_url);
  let cloudOrigin = '';
  if (cloudOriginRaw !== '') {
    try {
      cloudOrigin = normalizeControlPlaneOrigin(cloudOriginRaw);
    } catch {
      return null;
    }
  }

  const target: DesktopLauncherRuntimeTarget = {
    ...(runtimeTargetID.startsWith('local:') || runtimeTargetID.startsWith('ssh:')
      ? { runtime_target_id: runtimeTargetID as DesktopRuntimeTargetID }
      : {}),
    ...(placementTargetID.startsWith('local:') || placementTargetID.startsWith('ssh:')
      ? { placement_target_id: placementTargetID as DesktopRuntimeTargetID }
      : {}),
    ...(hostAccess ? { host_access: hostAccess } : {}),
    ...(placement ? { placement } : {}),
    ...(environmentID !== '' ? { environment_id: environmentID } : {}),
    ...(cloudOrigin !== '' ? { cloud_origin: cloudOrigin } : {}),
    ...(cloudID !== '' ? { cloud_id: cloudID } : {}),
    ...(envPublicID !== '' ? { env_public_id: envPublicID } : {}),
    ...(externalLocalUIURL !== '' ? { external_local_ui_url: externalLocalUIURL } : {}),
    ...(label !== '' ? { label } : {}),
    ...(sshDestination !== '' ? { ssh_destination: sshDestination } : {}),
    ...(candidate.ssh_port != null || sshPortText !== ''
      ? {
          ssh_port: sshPortText === ''
            ? null
            : Number.parseInt(sshPortText, 10),
        }
      : {}),
    ...(sshAuthMode !== '' ? { auth_mode: sshAuthMode as DesktopSSHEnvironmentDetails['auth_mode'] } : {}),
    ...(remoteInstallDir !== '' ? { runtime_root: remoteInstallDir } : {}),
    ...(bootstrapStrategy !== '' ? { bootstrap_strategy: bootstrapStrategy as DesktopSSHEnvironmentDetails['bootstrap_strategy'] } : {}),
    ...(releaseBaseURL !== '' ? { release_base_url: releaseBaseURL } : {}),
    ...(candidate.connect_timeout_seconds != null ? { connect_timeout_seconds: normalizeDesktopSSHConnectTimeoutSeconds(candidate.connect_timeout_seconds) } : {}),
    ...(candidate.force_runtime_update === true ? { force_runtime_update: true } : {}),
    ...(candidate.auto_runtime_probe_enabled === true ? { auto_runtime_probe_enabled: true } : {}),
    ...(operationKey !== '' ? { operation_key: operationKey } : {}),
    ...(Number.isFinite(operationStartedAtUnixMS) && operationStartedAtUnixMS > 0
      ? { operation_started_at_unix_ms: Math.floor(operationStartedAtUnixMS) }
      : {}),
  };

  if (
    !target.environment_id
    && !target.runtime_target_id
    && !target.cloud_origin
    && !target.external_local_ui_url
    && !target.ssh_destination
  ) {
    return null;
  }
  return target;
}

export function normalizeDesktopLauncherActionRequest(value: unknown): DesktopLauncherActionRequest | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Partial<DesktopLauncherActionRequest>;
  const kind = compact(candidate.kind) as DesktopLauncherActionKind;
  if (kind !== 'manage_runtime_gateway' && 'gateway_id' in candidate) return null;
  switch (kind) {
    case 'acknowledge_gateway_operation': {
      const input = candidate as Record<string, unknown>, connection_id = compact(input.connection_id), operation_id = compact(input.operation_id);
      return connection_id && /^[A-Za-z0-9_-]{16,128}$/u.test(operation_id) ? { kind, connection_id, operation_id } : null;
    }
    case 'revoke_gateway_client': {
      const gatewayID = compact((candidate as { connection_id?: unknown }).connection_id);
      const clientKeyID = compact((candidate as { client_key_id?: unknown }).client_key_id);
      return gatewayID && /^[A-Za-z0-9_-]{1,160}$/u.test(clientKeyID) ? { kind, connection_id: gatewayID, client_key_id: clientKeyID } : null;
    }
    case 'issue_gateway_access_code':
    case 'list_gateway_clients':
    case 'invite_gateway_runtime': {
      const connection_id = compact((candidate as { connection_id?: unknown }).connection_id);
      return connection_id ? { kind, connection_id } : null;
    }
    case 'update_gateway_network_settings': {
      const input = candidate as Record<string, unknown>, connection_id = compact(input.connection_id);
      const settings = normalizeGatewayNetworkSettings(input.settings);
      const expected_network_version = compact(input.expected_network_version);
      if (input.expected_network_version !== undefined && !/^[0-9a-f]{64}$/u.test(expected_network_version)) return null;
      return connection_id && settings ? {kind, connection_id, settings, ...(expected_network_version ? {expected_network_version} : {})} : null;
    }
    case 'update_gateway_endpoints': {
      const input = candidate as Record<string, unknown>, connection_id = compact(input.connection_id);
      const expected_network_version = compact(input.expected_network_version);
      if (input.expected_network_version !== undefined && !/^[0-9a-f]{64}$/u.test(expected_network_version)) return null;
      if (!connection_id || !Array.isArray(input.endpoints) || input.endpoints.length > 16) return null;
      const endpoints: GatewayEndpoint[] = [];
      for (const raw of input.endpoints) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const item = raw as Record<string, unknown>;
        const endpoint_id = compact(item.endpoint_id), address = compact(item.address), scope = compact(item.scope);
        if (!/^[A-Za-z0-9_-]{1,64}$/u.test(endpoint_id) || !/^https:\/\/[^/?#]+$/u.test(address)
          || !['lan', 'overlay', 'public'].includes(scope) || !Number.isSafeInteger(item.priority) || Number(item.priority) < 0 || Number(item.priority) > 1000) return null;
        try { const parsed = new URL(address); if (parsed.origin !== address || parsed.username || parsed.password) return null; } catch { return null; }
        endpoints.push({ endpoint_id, address, scope: scope as GatewayEndpoint['scope'], priority: Number(item.priority) });
      }
      return new Set(endpoints.map(item => item.endpoint_id)).size === endpoints.length
        && new Set(endpoints.map(item => item.address)).size === endpoints.length
        ? { kind, connection_id, endpoints, ...(expected_network_version ? {expected_network_version} : {}) } : null;
    }
    case 'remove_gateway_member':
    case 'reevaluate_gateway_egress': {
      const input = candidate as Record<string, unknown>;
      const connection_id = compact(input.connection_id), attachment_id = compact(input.attachment_id);
      const attachment_version = input.attachment_version;
      return connection_id && attachment_id && Number.isSafeInteger(attachment_version) && Number(attachment_version) > 0
        ? { kind, connection_id, attachment_id, attachment_version: Number(attachment_version) } : null;
    }
    case 'update_gateway_policy': {
      const input = candidate as Record<string, unknown>, policy = input.policy as Partial<GatewayPolicy> | undefined;
      const connection_id = compact(input.connection_id);
      if (!connection_id || !policy || !Number.isSafeInteger(policy.revision) || Number(policy.revision) < 1
        || typeof policy.default_egress_allowed !== 'boolean' || (!Array.isArray(policy.destinations) || policy.destinations.length > 64 || policy.destinations.some(value => typeof value !== 'string' || value.length > 260))) return null;
      return { kind, connection_id, policy: { revision: Number(policy.revision), default_egress_allowed: policy.default_egress_allowed, destinations: [...policy.destinations!] } };
    }
    case 'update_gateway_members': {
      const input = candidate as Record<string, unknown>, connection_id = compact(input.connection_id);
      if (!connection_id || !Array.isArray(input.items) || !input.items.length || input.items.length > 1024) return null;
      const items: { attachment_id: string; expected_attachment_version: number; expected_egress_permission: GatewayEgressPermission; egress_permission: GatewayEgressPermission }[] = [];
      for (const raw of input.items) {
        if (!raw || typeof raw !== 'object') return null;
        const item = raw as Record<string, unknown>, attachment_id = compact(item.attachment_id);
        if (!attachment_id || !Number.isSafeInteger(item.expected_attachment_version) || Number(item.expected_attachment_version) < 1
          || !['inherit', 'allow', 'deny'].includes(String(item.expected_egress_permission))
          || !['inherit', 'allow', 'deny'].includes(String(item.egress_permission))) return null;
        items.push({ attachment_id, expected_attachment_version: Number(item.expected_attachment_version), expected_egress_permission: item.expected_egress_permission as GatewayEgressPermission, egress_permission: item.egress_permission as GatewayEgressPermission });
      }
      return new Set(items.map(item => item.attachment_id)).size === items.length ? { kind, connection_id, items } : null;
    }
    case 'set_environment_access_route': {
      const input = candidate as { environment_id?: unknown; route_id?: unknown };
      const environment_id = compact(input.environment_id);
      const route_id = compact(input.route_id);
      return environment_id && route_id ? { kind, environment_id, route_id } : null;
    }
    case 'migrate_development_credentials':
    case 'close_launcher_or_quit':
      return { kind };
    case 'open_flower':
      return { kind };
    case 'open_environment_center':
      return { kind };
    case 'open_environment_settings': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      if (environmentID === '') {
        return null;
      }
      return {
        kind,
        environment_id: environmentID,
      };
    }
    case 'open_local_environment': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      if (environmentID === '') {
        return null;
      }
      const recovery = (candidate as { runtime_recovery?: unknown }).runtime_recovery;
      if (recovery !== undefined && recovery !== 'restart') return null;
      const target = normalizeDesktopLauncherRuntimeTarget(candidate as Record<string, unknown>);
      const document = 'document' in candidate ? documentDestination(candidate.document) : undefined;
      if ('document' in candidate && (!document || recovery || !('route' in candidate) || candidate.route !== 'local_host')) return null;
      return {
        kind,
        environment_id: environmentID,
        ...(document ? { document } : {}),
        ...(recovery === 'restart' ? { runtime_recovery: recovery } : {}),
        ...(target ?? {}),
        route: (() => {
          const route = compact((candidate as { route?: unknown }).route);
          if (route === 'local_host' || route === 'remote_desktop') {
            return route;
          }
          return 'auto';
        })(),
      } as DesktopLauncherActionRequest;
    }
    case 'open_provider_environment': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      if (environmentID === '') {
        return null;
      }
      return {
        kind,
        environment_id: environmentID,
        route: (() => {
          const route = compact((candidate as { route?: unknown }).route);
          if (route === 'local_host' || route === 'remote_desktop') {
            return route;
          }
          return 'auto';
        })(),
      };
    }
    case 'open_gateway_environment': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      const gatewayID = compact((candidate as { connection_id?: unknown }).connection_id);
      const gatewayEnvID = compact((candidate as { gateway_env_id?: unknown }).gateway_env_id);
      const label = compact((candidate as { label?: unknown }).label);
      if (environmentID === '' || gatewayID === '' || gatewayEnvID === '' || label === '') {
        return null;
      }
      const startPolicy = normalizeGatewayStartPolicy(
        (candidate as { start_policy?: unknown }).start_policy,
        ['start_if_needed'],
      );
      return {
        kind,
        environment_id: environmentID,
        connection_id: gatewayID,
        gateway_env_id: gatewayEnvID,
        label,
        ...(startPolicy ? { start_policy: startPolicy as Extract<DesktopGatewayStartPolicy, 'start_if_needed'> } : {}),
      };
    }
    case 'connect_cloud_runtime':
    case 'disconnect_cloud_runtime': {
      // IMPORTANT: Provider-link IPC must preserve the exact runtime target the
      // user selected from a Local/SSH card. Do not infer or fallback to another
      // runtime from the provider environment alone.
      const target = normalizeDesktopCloudRuntimeLinkRequestTarget({
        provider_environment_id: (candidate as { provider_environment_id?: unknown }).provider_environment_id,
        runtime_target_id: (candidate as { runtime_target_id?: unknown }).runtime_target_id,
      });
      if (!target) {
        return null;
      }
      if (kind === 'connect_cloud_runtime' && !target.provider_environment_id) {
        return null;
      }
      return {
        kind,
        ...target,
      } as DesktopLauncherActionRequest;
    }
    case 'start_environment_runtime':
    case 'restart_environment_runtime':
    case 'update_environment_runtime':
    case 'refresh_environment_runtime':
    case 'stop_environment_runtime': {
      const target = normalizeDesktopLauncherRuntimeTarget(candidate as Record<string, unknown>);
      if (!target) {
        return null;
      }
      return {
        kind,
        ...target,
        ...(kind !== 'refresh_environment_runtime' && kind !== 'stop_environment_runtime' && 'ssh_password' in candidate && typeof candidate.ssh_password === 'string' ? { ssh_password: candidate.ssh_password } : {}),
      } as DesktopLauncherActionRequest;
    }
    case 'manage_desktop_update': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      if (environmentID === '') {
        return null;
      }
      return {
        kind,
        environment_id: environmentID,
        label: compact((candidate as { label?: unknown }).label) || undefined,
      };
    }
    case 'refresh_all_environment_runtimes':
      return { kind };
    case 'prepare_environment_open': {
      const target = normalizeDesktopLauncherRuntimeTarget(candidate as Record<string, unknown>);
      if (!target) {
        return null;
      }
      return {
        kind,
        ...target,
      } as DesktopLauncherActionRequest;
    }
    case 'open_remote_environment':
      return {
        kind,
        external_local_ui_url: compact((candidate as { external_local_ui_url?: unknown }).external_local_ui_url),
        environment_id: compact((candidate as { environment_id?: unknown }).environment_id) || undefined,
        label: compact((candidate as { label?: unknown }).label) || undefined,
      };
    case 'open_ssh_environment':
      {
        const sshPortText = compact((candidate as { ssh_port?: unknown }).ssh_port);
        const target = normalizeDesktopLauncherRuntimeTarget(candidate as Record<string, unknown>);
      return {
        kind,
        environment_id: compact((candidate as { environment_id?: unknown }).environment_id) || undefined,
        label: compact((candidate as { label?: unknown }).label) || undefined,
        ...(target ?? {}),
        ssh_destination: compact((candidate as { ssh_destination?: unknown }).ssh_destination),
        ssh_port: (candidate as { ssh_port?: unknown }).ssh_port == null || sshPortText === ''
          ? null
          : Number.parseInt(sshPortText, 10),
        auth_mode: compact((candidate as { auth_mode?: unknown }).auth_mode) as DesktopSSHEnvironmentDetails['auth_mode'],
        runtime_root: compact((candidate as { runtime_root?: unknown }).runtime_root),
        bootstrap_strategy: compact((candidate as { bootstrap_strategy?: unknown }).bootstrap_strategy) as DesktopSSHEnvironmentDetails['bootstrap_strategy'],
        release_base_url: compact((candidate as { release_base_url?: unknown }).release_base_url),
        connect_timeout_seconds: normalizeDesktopSSHConnectTimeoutSeconds((candidate as { connect_timeout_seconds?: unknown }).connect_timeout_seconds),
      };
      }
    case 'start_control_plane_connect':
      {
        const cloudOrigin = compact((candidate as { cloud_origin?: unknown }).cloud_origin);
        if (cloudOrigin === '') {
          return null;
        }
        try {
          return {
            kind,
            cloud_origin: normalizeControlPlaneOrigin(cloudOrigin),
            display_label: compact((candidate as { display_label?: unknown }).display_label) || undefined,
          };
        } catch {
          return null;
        }
      }
    case 'set_provider_environment_pinned': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      if (environmentID === '') {
        return null;
      }
      return {
        kind,
        environment_id: environmentID,
        pinned: (candidate as { pinned?: unknown }).pinned === true,
      };
    }
    case 'set_environment_registration_pinned': {
      const registrationRef = normalizeEnvironmentRegistrationRef(
        (candidate as { registration_ref?: unknown }).registration_ref,
      );
      if (!registrationRef || registrationRef.kind === 'gateway_environment') return null;
      return {
        kind,
        registration_ref: registrationRef,
        pinned: (candidate as { pinned?: unknown }).pinned === true,
      };
    }
    case 'focus_environment_window': {
      const sessionKey = compact((candidate as { session_key?: unknown }).session_key);
      if (sessionKey === '') {
        return null;
      }
      return {
        kind,
        session_key: sessionKey,
      };
    }
    case 'refresh_control_plane':
    case 'sign_out_control_plane': {
      const cloudOrigin = compact((candidate as { cloud_origin?: unknown }).cloud_origin);
      const cloudID = compact((candidate as { cloud_id?: unknown }).cloud_id);
      if (cloudOrigin === '' || cloudID === '') {
        return null;
      }
      return {
        kind,
        cloud_origin: cloudOrigin,
        cloud_id: cloudID,
      };
    }
    case 'upsert_gateway': {
      const gatewayID = compact((candidate as { connection_id?: unknown }).connection_id) || undefined;
      const displayName = compact((candidate as { display_name?: unknown }).display_name);
      if ((candidate as { permissions?: unknown }).permissions !== undefined) return null;
      const connectionKind = compact((candidate as { connection_kind?: unknown }).connection_kind);
      if (connectionKind === '' || connectionKind === 'url') {
        const gatewayURL = compact((candidate as { gateway_url?: unknown }).gateway_url);
        if (gatewayURL === '') {
          return null;
        }
        return {
          kind,
          connection_id: gatewayID,
          display_name: displayName,
          connection_kind: 'url',
          gateway_url: gatewayURL,
          ...(compact((candidate as { access_code?: unknown }).access_code)
            ? { access_code: compact((candidate as { access_code?: unknown }).access_code) }
            : {}),
          allow_loopback_http: (candidate as { allow_loopback_http?: unknown }).allow_loopback_http === true,
        };
      }
      if (!['local_host', 'local_container', 'ssh_host', 'ssh_container'].includes(connectionKind)) return null;
      try {
        const raw = candidate as Record<string, unknown>;
        if (!raw.host_access || !raw.placement
          || !['local_host', 'ssh_host'].includes(String((raw.host_access as { kind?: unknown }).kind))
          || !['host_process', 'container_process'].includes(String((raw.placement as { kind?: unknown }).kind))
          || (raw.placement as { runtime_state_root?: unknown }).runtime_state_root !== undefined) return null;
        const hostAccess = normalizeDesktopRuntimeHostAccess(raw.host_access);
        const placement = normalizeDesktopRuntimePlacement(raw.placement);
        if (hostAccess.kind === 'wsl_host') return null;
        const expected = hostAccess.kind === 'ssh_host'
          ? placement.kind === 'container_process' ? 'ssh_container' : 'ssh_host'
          : placement.kind === 'container_process' ? 'local_container' : 'local_host';
        if (connectionKind !== expected) return null;
        const passwordMode = compact(raw.ssh_password_mode);
        if (passwordMode && !['keep', 'replace', 'clear'].includes(passwordMode)) return null;
        return { kind, connection_id: gatewayID, display_name: displayName, connection_kind: expected,
          host_access: hostAccess, placement,
          ssh_password: typeof raw.ssh_password === 'string' ? raw.ssh_password : undefined,
          ssh_password_mode: (passwordMode || 'keep') as 'keep' | 'replace' | 'clear' };
      } catch { return null; }
    }
    case 'refresh_gateway':
    case 'check_gateway':
    case 'pair_gateway':
    case 'sync_gateway':
    case 'set_gateway_enabled':
    case 'refresh_gateway_status':
    case 'refresh_gateway_catalog':
    case 'delete_gateway': {
      const gatewayID = compact((candidate as { connection_id?: unknown }).connection_id);
      if (gatewayID === '') {
        return null;
      }
      if (kind === 'pair_gateway') {
        const startPolicy = normalizeGatewayStartPolicy(
          (candidate as { start_policy?: unknown }).start_policy,
          ['require_ready', 'start_if_needed'],
        );
        return {
          kind,
          connection_id: gatewayID,
          ...(startPolicy ? { start_policy: startPolicy } : {}),
        };
      }
      if (kind === 'refresh_gateway' || kind === 'check_gateway') {
        return {
          kind,
          connection_id: gatewayID,
        };
      }
      if (kind === 'sync_gateway') {
        const startPolicy = normalizeGatewayStartPolicy((candidate as { start_policy?: unknown }).start_policy, ['start_if_needed']);
        return {
          kind,
          connection_id: gatewayID,
          ...(startPolicy ? { start_policy: startPolicy as Extract<DesktopGatewayStartPolicy, 'start_if_needed'> } : {}),
        };
      }
      if (kind === 'set_gateway_enabled') {
        return {
          kind,
          connection_id: gatewayID,
          enabled: (candidate as { enabled?: unknown }).enabled !== false,
        };
      }
      if (kind === 'refresh_gateway_catalog') {
        const startPolicy = normalizeGatewayStartPolicy((candidate as { start_policy?: unknown }).start_policy, ['start_if_needed']);
        return {
          kind,
          connection_id: gatewayID,
          ...(startPolicy ? { start_policy: startPolicy as Extract<DesktopGatewayStartPolicy, 'start_if_needed'> } : {}),
        };
      }
      if (kind === 'refresh_gateway_status') {
        return {
          kind,
          connection_id: gatewayID,
        };
      }
      return {
        kind,
        connection_id: gatewayID,
      };
    }
    case 'manage_runtime_cloud': {
      const input = candidate as Record<string, unknown>;
      const runtimeTargetID = compact(input.runtime_target_id);
      if (!/^(local|ssh|wsl):.+$/u.test(runtimeTargetID)) return null;
      const {kind: _kind, runtime_target_id: _target, ...operation} = input;
      const request = normalizeRuntimeCloudOperation(operation);
      return request ? {kind, runtime_target_id: runtimeTargetID as DesktopRuntimeTargetID, ...request} : null;
    }
    case 'close_runtime_gateway': {
      const input = candidate as Record<string, unknown>;
      if (Object.keys(input).some(key => !['kind', 'runtime_target_id', 'connection_token'].includes(key))
        || typeof input.runtime_target_id !== 'string' || !/^(local|ssh|wsl):.+$/u.test(input.runtime_target_id)
        || !Number.isSafeInteger(input.connection_token) || Number(input.connection_token) <= 0) return null;
      return { kind, runtime_target_id: input.runtime_target_id as DesktopRuntimeTargetID, connection_token: Number(input.connection_token) };
    }
    case 'manage_runtime_gateway': {
      const input = candidate as Record<string, unknown>;
      const runtimeTargetID = compact(input.runtime_target_id), operation = compact(input.operation);
      if (input.connection_token !== undefined && (!Number.isSafeInteger(input.connection_token) || Number(input.connection_token) <= 0)) return null;
      if (input.ssh_password !== undefined && (operation !== 'status' || input.connection_token === undefined || !runtimeTargetID.startsWith('ssh:')
        || typeof input.ssh_password !== 'string' || input.ssh_password.length > 4096)) return null;
      const connection = input.connection_token === undefined ? {} : { connection_token: Number(input.connection_token) };
      if (!/^(local|ssh|wsl):.+$/u.test(runtimeTargetID)) return null;
      if (operation === 'preview') {
        if (Object.keys(input).some(key => !['kind','runtime_target_id','operation','purpose','address','code','connection_token'].includes(key))
          || !['join','replace','update-endpoints'].includes(String(input.purpose)) || typeof input.address !== 'string' || input.address.length > 512 || typeof input.code !== 'string' || !input.code.trim() || input.code.length > 128) return null;
        try { const url = new URL(input.address); if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null; } catch { return null; }
        return { kind, runtime_target_id: runtimeTargetID as DesktopRuntimeTargetID, operation, ...connection, address: input.address, code: input.code, purpose: input.purpose as GatewayEnrollmentPurpose };
      }
      const confirming = operation === 'join' || operation === 'replace' || operation === 'update-endpoints';
      if (Object.keys(input).some(key => !['kind','runtime_target_id','operation','preview_id','gateway_id','attachment_id','pending_only','route_impact_acknowledged','connection_token','ssh_password'].includes(key))
        || !['join','replace','update-endpoints','status','retry','retry-removals','leave'].includes(operation)
        || (confirming ? typeof input.preview_id !== 'string' || !/^[a-zA-Z0-9_-]{43}$/u.test(input.preview_id) : input.preview_id !== undefined)) return null;
      const gatewayID = compact(input.gateway_id);
      if (input.gateway_id !== undefined && (!['retry','leave'].includes(operation) || !gatewayID || gatewayID.length > 256)) return null;
      if (input.attachment_id !== undefined && (operation !== 'leave' || !gatewayID || typeof input.attachment_id !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/u.test(input.attachment_id))) return null;
      if (input.pending_only !== undefined && (!input.attachment_id || input.pending_only !== true || input.route_impact_acknowledged)) return null;
      if (input.route_impact_acknowledged !== undefined && (operation !== 'leave' || typeof input.route_impact_acknowledged !== 'boolean')) return null;
      return { kind, runtime_target_id: runtimeTargetID as DesktopRuntimeTargetID, operation: operation as GatewayAttachmentOperation, ...connection,
        ...(typeof input.ssh_password === 'string' ? { ssh_password: input.ssh_password } : {}), ...(gatewayID ? {gateway_id: gatewayID} : {}), ...(typeof input.attachment_id === 'string' ? {attachment_id:input.attachment_id} : {}), ...(input.pending_only ? {pending_only:true} : {}), ...(input.route_impact_acknowledged === true ? {route_impact_acknowledged: true} : {}), ...(confirming ? { preview_id: input.preview_id as string } : {}) };
    }
    case 'start_gateway':
    case 'stop_gateway':
    case 'restart_gateway':
    case 'update_gateway':
    case 'reinstall_gateway': {
      const gatewayID = compact((candidate as { connection_id?: unknown }).connection_id);
      if (!gatewayID) return null;
      if (kind === 'start_gateway') return { kind, connection_id: gatewayID };
      if (kind === 'reinstall_gateway') {
        const input = candidate as { reset_configuration?: unknown; impact_acknowledged?: unknown; listen_addresses?: unknown };
        if (input.reset_configuration !== undefined && typeof input.reset_configuration !== 'boolean') return null;
        if (input.reset_configuration === true && input.impact_acknowledged !== true) return null;
        const listen = input.listen_addresses === undefined ? undefined : normalizeGatewayListenAddresses(input.listen_addresses);
        if (listen === null || listen && input.impact_acknowledged !== true) return null;
        return { kind, connection_id: gatewayID, ...(input.reset_configuration === true ? { reset_configuration: true } : {}),
          ...(listen ? { listen_addresses: listen } : {}), impact_acknowledged: input.impact_acknowledged === true };
      }
      return { kind, connection_id: gatewayID, impact_acknowledged: (candidate as { impact_acknowledged?: unknown }).impact_acknowledged === true };
    }
    case 'preview_reinstall_target': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      if (environmentID === '') {
        return null;
      }
      const mode = (candidate as { mode?: unknown }).mode;
      return {
        kind,
        environment_id: environmentID,
        ...(mode === 'wipe_data' || mode === 'preserve_data' ? { mode } : {}),
      };
    }
    case 'reinstall_target': {
      const environmentID = compact((candidate as { environment_id?: unknown }).environment_id);
      const preflightID = compact((candidate as { preflight_id?: unknown }).preflight_id);
      const operationKey = compact((candidate as { operation_key?: unknown }).operation_key);
      const mode = (candidate as { mode?: unknown }).mode;
      if (environmentID === '' || !/^reinstall_[0-9a-f-]{36}$/iu.test(preflightID)) {
        return null;
      }
      if ((candidate as { impact_acknowledged?: unknown }).impact_acknowledged !== true) {
        return null;
      }
      return {
        kind,
        environment_id: environmentID,
        preflight_id: preflightID,
        ...(operationKey ? { operation_key: operationKey } : {}),
        ...(mode === 'wipe_data' || mode === 'preserve_data' ? { mode } : {}),
        impact_acknowledged: true,
      };
    }
    case 'upsert_environment_registration': {
      const registrationRaw = (candidate as { registration?: unknown }).registration;
      if (!registrationRaw || typeof registrationRaw !== 'object') return null;
      const registrationCandidate = registrationRaw as Record<string, unknown>;
      const registrationRef = normalizeEnvironmentRegistrationRef(registrationCandidate.registration_ref, {
        allow_empty_id: true,
      });
      if (!registrationRef) return null;
      if (registrationRef.kind === 'saved_environment') {
        return {
          kind,
          registration: {
            registration_ref: registrationRef,
            label: compact(registrationCandidate.label),
            external_local_ui_url: compact(registrationCandidate.external_local_ui_url),
            auto_runtime_probe_enabled: registrationCandidate.auto_runtime_probe_enabled === true,
          },
        };
      }
      if (registrationRef.kind === 'runtime_target') {
        let hostAccess: DesktopRuntimeHostAccess;
        let placement: DesktopRuntimePlacement;
        try {
          hostAccess = normalizeDesktopRuntimeHostAccess(registrationCandidate.host_access);
          placement = normalizeDesktopRuntimePlacement(registrationCandidate.placement);
        } catch {
          return null;
        }
        return {
          kind,
          registration: {
            registration_ref: registrationRef,
            label: compact(registrationCandidate.label),
            host_access: hostAccess,
            placement,
            ssh_password: String(registrationCandidate.ssh_password ?? ''),
            ssh_password_mode: normalizeSSHPasswordMode(registrationCandidate.ssh_password_mode),
            auto_runtime_probe_enabled: registrationCandidate.auto_runtime_probe_enabled === true,
          },
        };
      }
      return null;
    }
    case 'delete_environment_registration': {
      const registrationRef = normalizeEnvironmentRegistrationRef(
        (candidate as { registration_ref?: unknown }).registration_ref,
      );
      if (!registrationRef || registrationRef.kind === 'local_environment' || registrationRef.kind === 'gateway_environment') return null;
      return {
        kind,
        registration_ref: registrationRef,
        ...(compact((candidate as { replacement_route_id?: unknown }).replacement_route_id)
          ? { replacement_route_id: compact((candidate as { replacement_route_id?: unknown }).replacement_route_id) } : {}),
      };
    }
    case 'cancel_launcher_operation': {
      const operationKey = compact((candidate as { operation_key?: unknown }).operation_key);
      if (operationKey === '') {
        return null;
      }
      return {
        kind,
        operation_key: operationKey,
      };
    }
    case 'dismiss_launcher_operation': {
      const operationKey = compact((candidate as { operation_key?: unknown }).operation_key);
      if (operationKey === '') {
        return null;
      }
      return {
        kind,
        operation_key: operationKey,
      };
    }
    default:
      return null;
  }
}
