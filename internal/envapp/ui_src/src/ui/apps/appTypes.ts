import type { AdoptionCount } from '../market/adoption';
export type AppLifecycleState =
  | 'not_installed'
  | 'installed'
  | 'enabled'
  | 'disabled'
  | 'needs_attention';

export type AppSourceBadge = 'official' | 'community' | 'file' | 'draft';

export type AppAttentionReason =
  | 'permission_required'
  | 'policy_restricted'
  | 'runtime_missing'
  | 'disabled'
  | 'diagnostic_error'
  | 'catalog_revoked'
  | 'catalog_disabled'
  | 'install_unavailable';

export type AppProcessStatusState =
  | 'starting'
  | 'running'
  | 'exited'
  | 'blocked'
  | 'crashed'
  | 'stream_gap';

export type PluginProcessStatus = Readonly<{
  state: AppProcessStatusState;
  eventType: string;
  occurredAt?: string;
  operation?: string;
  stream?: string;
  code?: string;
}>;

export type { AppCategory as PluginPresentationCategory } from '@floegence/redevplugin-contracts';
import type { AppCategory as PluginPresentationCategory } from '@floegence/redevplugin-contracts';

export type AppPermissionGroup =
  | 'read'
  | 'execute'
  | 'delete'
  | 'write'
  | 'network'
  | 'other';

export type OfficialAppDistribution = {
  installSource: ExternalAppSourcePreset;
};

export type AppMarketLatestRelease = {
  app_id: string;
  publisher_id: string;
  channel: string;
  version: string;
  source: { provider: 'github'; repository_id: number; repository_owner: string; repository_name: string; release_id: number; tag: string; target_commit: string };
  asset: { asset_id: number; name: string; url: string; size: number; sha256: string };
  package_sha256: string;
  manifest_sha256: string;
  entries_sha256: string;
  release_identity_digest: string;
  install_preview?: AppMarketInstallPreview;
};

export type AppMarketInstallPreview = Readonly<{
  release: AppMarketLatestRelease;
  security_summary: AppExternalPackageSecuritySummary;
  release_identity_digest: string;
  manifest_sha256: string;
  contract_set_sha256: string;
  summary_sha256: string;
}>;

export type AppMarketSnapshot = {
  schema_version: 'redeven.app_market_snapshot.v1';
  generation: number;
  etag?: string;
  cached_at: string;
  stale: boolean;
  source: 'remote' | 'cache';
  apps: Array<{
    install_permission_options?: readonly string[];
    adoption?: AdoptionCount;
    updated_at?: string;
    app_id: string;
    publisher_id: string;
    source_kind: 'official' | 'community';
    presentation: AppMarketPresentation;
    categories: string[];
    channels: string[];
    latest: {
      channel: string;
      version: string;
      availability_status: 'visible' | 'disabled' | 'revoked';
      install_preview?: AppMarketInstallPreview;
    };
    release?: AppMarketLatestRelease;
  }>;
};

export type AppMarketRefreshEvent = Readonly<{
  seq: number;
  state: 'refreshing' | 'ready' | 'refresh_failed';
  generation: number;
  stale: boolean;
  checked_at?: string;
  next_refresh_at?: string;
}>;

export type AppMarketPresentationLocale = Readonly<{
  locale: string;
  app_name: string;
  publisher_name?: string;
  summary: string;
  keywords: readonly string[];
}>;

export type AppMarketPresentation = Readonly<{
  default_locale: string;
  locales: readonly AppMarketPresentationLocale[];
  icon?: AppMarketIcon;
}>;

export type AppMarketIcon = Readonly<{
  url: string;
  media_type: 'image/png' | 'image/webp';
  width: number;
  height: number;
  sha256: string;
}>;

export type AppMarketPresentationFullLocale = AppMarketPresentationLocale & Readonly<{
  description: readonly string[];
  highlights: readonly string[];
  surfaces: readonly { surface_id: string; label: string }[];
  settings: readonly { key: string; label: string; options: readonly { value: string; label: string }[] }[];
}>;

export type AppMarketDetail = Readonly<{
  generation?: number;
  app_id: string;
  publisher_id: string;
  presentation: Readonly<{ default_locale: string; locales: readonly AppMarketPresentationFullLocale[]; icon?: AppMarketIcon }>;
  categories: readonly string[];
  channels: readonly string[];
  repository: Readonly<{ provider: string; repository_id: number; owner: string; name: string; url: string }>;
  status: string;
  latest: readonly {
    channel: string;
    version: string;
    availability_status: 'visible' | 'disabled' | 'revoked';
    install_preview?: AppMarketInstallPreview;
  }[];
}>;

export type AppAuthorPresentation = PluginRecord['presentation'];

export type OfficialAppPermission = {
  permissionID: string;
  group: AppPermissionGroup;
  requiredToOpen: boolean;
  methods: readonly string[];
  requiredToOpenMethods?: readonly string[];
};

export type OfficialAppCatalogItem = {
  adoption?: AdoptionCount;
  updatedAt?: string;
  appID: string;
  publisherID: string;
  sourceKind: 'official' | 'community';
  appInstanceID: string;
  displayName: string;
  description: string;
  presentation?: AppMarketPresentation;
  publisher: string;
  marketGeneration?: number;
  latestVersion: string;
  stableVersion: string;
  rolloutState: 'stable' | 'staged' | 'disabled' | 'revoked';
  iconURL?: string;
  iconFallback: 'database' | 'github' | 'generic';
  category: PluginPresentationCategory;
  searchKeywords: readonly string[];
  permissions?: readonly OfficialAppPermission[];
  installPreview?: AppMarketInstallPreview;
  distribution: OfficialAppDistribution;
};

export type AppPackageIdentity = Readonly<{
  packageHash: string;
  manifestHash: string;
  entriesHash: string;
}>;

export type AppPermissionState = OfficialAppPermission & {
  granted: boolean;
  deniedByGrant: boolean;
  blockedByPolicy: boolean;
  grantBlockedByPolicy: boolean;
  blockedToOpen: boolean;
};

export type AppAuthorizationInventory = {
  grants: readonly PluginPermissionGrant[];
  policy?: PluginSecurityPolicy;
  permissions: readonly AppPermissionState[];
  revisions: {
    policyRevision: number;
    managementRevision: number;
    revokeEpoch: number;
  };
};

export type AppSurfaceLaunchTarget = {
  appID: string;
  appInstanceID: string;
  surfaceID: string;
  displayName?: string;
  expectedManagementRevision: number;
};

export type AppInventoryItem = {
  inventoryKey: string;
  appID: string;
  appInstanceID?: string;
  displayName: string;
  description: string;
  iconURL?: string;
  iconFallback: 'database' | 'github' | 'generic';
  category: PluginPresentationCategory;
  searchKeywords: readonly string[];
  publisher: string;
  version?: string;
  managementRevision?: number;
  installedPackage?: AppPackageIdentity;
  networkConnectors?: readonly { connectorID: string; transport: string; configurable: boolean; httpMethods: string[] }[];
  recoveryIdentity?: Pick<PlatformAppRecord,
    'plugin_instance_id' | 'active_fingerprint' | 'installed_at' |
    'management_revision' | 'enable_state' | 'deleted_at'>;
  canDisable?: boolean;
  canEnable?: boolean;
  hasUpdate?: boolean;
  canCheckForUpdate?: boolean;
  draftID?: string;
  runtimeRecovery?: AppRuntimeRecoveryPresentation;
  lifecycleState: AppLifecycleState;
  sourceKind: AppSourceBadge;
  pinned: boolean;
  lastOpenedAt?: string;
  defaultLaunchTarget?: AppSurfaceLaunchTarget;
  launchTargets?: readonly AppSurfaceLaunchTarget[];
  declaredSurfaceIDs?: readonly string[];
  attentionReason?: AppAttentionReason;
  authorization?: AppAuthorizationInventory;
  officialCatalog?: OfficialAppCatalogItem;
  presentation?: AppAuthorPresentation;
  externalPackage?: {
    sourceProvenance: AppExternalPackageSourceProvenance;
    executionApproval: AppExternalPackageExecutionApproval;
    updateEligibility: AppExternalPackageUpdateEligibility;
    securitySummary: AppExternalPackageSecuritySummary;
  };
  processStatus?: PluginProcessStatus;
  automaticUpdates?: boolean;
  backgroundInterval?: PlatformAppRecord['background_interval'];
};

export type AppUpdateIntent = Readonly<{
  inventoryKey: string;
  appID: string;
  appInstanceID: string;
  expectedManagementRevision: number;
}>;

export type AppUpdateCandidate = Readonly<{
  intent: AppUpdateIntent;
  displayName: string;
  publisher: string;
  installedVersion: string;
  targetVersion: string;
  kind: 'version_update' | 'noop' | 'blocked';
  target: AppPackageIdentity;
  reviewEvidence: Readonly<{ kind: 'external_inspection'; inspection: ExternalAppInspection }>;
}>;

export type AppInventoryProjection = {
  items: AppInventoryItem[];
  marketUnavailable?: boolean;
};

export type AppInstallObservation =
  | 'starting'
  | 'watching'
  | 'reconnecting'
  | 'failed'
  | 'finalizing'
  | 'refresh_failed';

export type AppInstallFailureSource = 'execution' | 'inventory';

export type AppInstallFailureRecovery =
  | 'review_again'
  | 'refresh_inventory'
  | 'none';

export type AppInstallFailure = Readonly<{
  source: AppInstallFailureSource;
  code: string;
  stage?: PluginInstallProgressEvent['stage'];
  retryable: boolean;
  recovery: AppInstallFailureRecovery;
}>;

export type AppInstallExecutionProjection = Readonly<{
  appID: string;
  appInstanceID: string;
  observation: AppInstallObservation;
  execution?: PluginExecution;
  receipt?: PluginInspectedInstallOperation;
  progress: readonly PluginInstallProgressEvent[];
  failure?: AppInstallFailure;
}>;

export type AppPanelTile =
  | {
      kind: 'open_center';
      id: 'plugin-center';
      label: 'App Center';
    }
  | {
      kind: 'app';
      item: AppInventoryItem;
      action: 'open_surface' | 'open_details';
    };

export type AppPanelModel = {
  loading: boolean;
  errorMessage?: string;
  tiles: AppPanelTile[];
};

export type AppCenterTab = 'installed' | 'discover' | 'updates';

export type AppCenterModel = {
  activeTab: AppCenterTab;
  installed: AppInventoryItem[];
  discover: AppInventoryItem[];
  updates: AppInventoryItem[];
  selectedInventoryKey?: string;
};

export type ExternalAppSourceKind = 'package_url' | 'github_repository' | 'package_upload';

export type AppDownloadProgress = Readonly<{
  stage: 'connecting' | 'downloading' | 'verifying' | 'review' | 'installing' | 'failed';
  received: number;
  total?: number;
}>;

export type ExternalAppSourcePreset =
  | { sourceKind: 'package_url'; url: string }
  | { sourceKind: 'github_repository'; url: string; tag?: string; appID?: string; repositoryID?: string; releaseID?: string; assetID?: string; expected?: AppMarketInstallPreview; permissionOptions?: readonly string[] };

export type ExternalAppInspectionRequest =
  | { sourceKind: 'installed_source'; appInstanceID: string; expectedManagementRevision: number }
  | {
      sourceKind: 'package_url';
      url: string;
      intent: PluginUploadedExternalPackageIntent;
    }
  | {
      sourceKind: 'github_repository';
      url: string;
      tag?: string;
      appID?: string;
      repositoryID?: string;
      releaseID?: string;
      assetID?: string;
      expected?: AppMarketInstallPreview;
      intent: PluginUploadedExternalPackageIntent;
    }
  | {
      sourceKind: 'package_upload';
      file: File;
      intent: PluginUploadedExternalPackageIntent;
    };

export type AppManagementCommand =
  | { type: 'enable'; appInstanceID: string; expectedManagementRevision: number }
  | { type: 'disable'; appInstanceID: string; expectedManagementRevision: number }
  | { type: 'uninstall'; appInstanceID: string; expectedManagementRevision: number; dataRetention: 'keep_data' | 'delete_data' }
  | {
      type: 'grant_permission';
      appInstanceID: string;
      permissionID: string;
      expectedPolicyRevision: number;
      expectedManagementRevision: number;
      expectedRevokeEpoch: number;
    }
  | {
      type: 'revoke_permission';
      appInstanceID: string;
      permissionID: string;
      expectedPolicyRevision: number;
      expectedManagementRevision: number;
      expectedRevokeEpoch: number;
    };


export type AppOpenSurfaceCommand = {
  type: 'open_surface';
  appID: string;
  appInstanceID: string;
  surfaceID: string;
  expectedManagementRevision: number;
};

export type AppLifecycleCommand = AppManagementCommand | AppOpenSurfaceCommand;
export type AppPendingCommandType = AppLifecycleCommand['type'] | 'install' | 'update';

export type PlatformAppRecord = Omit<PluginRecord, 'presentation' | 'presentation_sha256'> & {
  presentation?: PluginRecord['presentation'];
  presentation_sha256?: string;
  action_state?: PluginCatalogRecord['action_state'];
  background_interval?: PluginCatalogRecord['background_interval'];
};

export type PlatformCatalogResult = PluginCatalogResult;

export type ExternalAppInspection = Omit<PluginExternalPackageInspection, 'presentation' | 'presentation_sha256' | 'security_summary'> & {
  presentation?: PluginExternalPackageInspection['presentation'];
  presentation_sha256?: string;
  security_summary: AppExternalPackageSecuritySummary;
};
export type ExternalAppCommitResult = { plugin?: PlatformAppRecord; operation: PluginInspectedInstallOperation };
export type AppExternalPackageSourceProvenance = ExternalAppInspection['source_provenance'];
export type AppExternalPackageExecutionApproval = ExternalAppInspection['execution_approval'];
export type AppExternalPackageUpdateEligibility = ExternalAppInspection['update_eligibility'];

export type AppExternalPackageProcessMethodAccessSummary = Readonly<{
  method: string;
  operations: readonly string[];
}>;

export type AppExternalPackageProcessSummary = Readonly<{
  resource_limits: Readonly<{
    output_buffer_bytes: number;
    max_runtime_ms: number;
  }>;
  method_access: readonly AppExternalPackageProcessMethodAccessSummary[];
}>;

export type AppExternalPackageBackgroundSummary = NonNullable<PluginExternalPackageInspection['security_summary']['background']>;

export type AppExternalPackageSecuritySummary = PluginExternalPackageInspection['security_summary'] & Readonly<{
  process?: AppExternalPackageProcessSummary;
  background?: AppExternalPackageBackgroundSummary;
}>;
import type {
  PluginCatalogResult,
  PluginCatalogRecord,
  PluginExternalPackageInspection,
  PluginInspectedInstallOperation,
  PluginExecution,
  PluginPermissionGrant,
  PluginRecord,
  PluginInstallProgressEvent,
  PluginRecoveryResult,
  PluginSecurityPolicy,
  PluginUploadedExternalPackageIntent,
} from '@floegence/redevplugin-ui';

export type AppRuntimeRecoveryReason = NonNullable<PluginRecoveryResult['reason']>;
export type AppRuntimeRecoveryAction = NonNullable<PluginRecoveryResult['action']>;
export type AppRuntimeRecoveryPresentation = Readonly<
  | { state: 'recovering'; error?: undefined; reason?: undefined; action?: undefined }
  | { state: 'ready'; error?: undefined; reason?: undefined; action?: undefined }
  | {
    state: 'failed';
    error?: string;
    reason?: AppRuntimeRecoveryReason;
    action?: AppRuntimeRecoveryAction;
  }
>;
