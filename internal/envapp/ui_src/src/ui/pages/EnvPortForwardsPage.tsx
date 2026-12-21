import { createMarketOrder, type MarketSort } from '../market/adoption';
import { SettingsSelect as Select } from './settings/SettingsSelect';
import { SettingsResourceHeader, SettingsResourceList, SettingsResourceRow } from './settings/SettingsResources';
import {createServiceTemplateMarket} from './serviceTemplateMarket';
import type { MarketTemplate } from '@floegence/redeven-service-templates';
import { useSettingsPanelHost, useSettingsPresentation } from '../../../../../settings_ui/src/SettingsPanelHost';
import { managedServiceFlowerContext, portForwardFlowerContext } from './webServiceFlowerContext';
import { createFlowerContextTarget, registerFlowerPageReader } from '../flower/FlowerContextSource';
import type { FlowerPageContextRegistrar } from '../flower/flowerPageContext';
import {
  FeedbackIndicator,
  StableText,
  LinearProgress,
  createFloatingPresence,
  Button,
  Checkbox,
  DialogPlacementProvider,
  Dropdown,
  Input,
  Textarea,
  Tag,
  SegmentedControl,
  RadioGroup,
  RadioOption,
  type DropdownItem,
  DirectoryPicker,
} from '@floegence/floe-webapp-core/ui';
import { WebServicesHeader, WebServicesListSkeleton } from './WebServicesPresentation';
import { createManagedServiceSession } from '../services/managedServiceSession';
import { openWebServiceTarget, requestAddressSession, type ForwardSession } from '../services/webServiceOpening';
import { parseSupportedWebServiceTarget } from '../services/webServiceAddress';
export { resolveWebServiceOpenRoute, type WebServiceOpenRoute } from '../services/webServiceWindows';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import { createManagedServiceUpdatePreparation } from './managedServiceUpdatePreparation';
import { createManagedServiceInstallPreparation } from './managedServiceInstallPreparation';
import { GitTemplateImport, type SourcePreview } from './GitTemplateImport';
import { inspectTemplateSource, type TemplateSourceTransferMode } from './templateSourceAcquisition';
import type { ManagedWebEntranceContext } from '../../../../../../desktop/src/shared/desktopShellWebServiceWindowIPC';
import type { ResolvedSource } from '@floegence/redeven-service-templates';
import { For, Show, batch, createEffect, createMemo, createSignal, createUniqueId, untrack, on, onCleanup, type JSX } from 'solid-js';
import { cn, useNotification, useViewActivation } from '@floegence/floe-webapp-core';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle, Clock, Copy, Info, Package, Terminal, ChevronDown, ChevronRight, ExternalLink, Loader2, Filter, FileText, FolderOpen, Globe, MoreHorizontal, Pencil, Plus, RefreshIcon, Save, Search, ShieldCheck, Trash, Play, Stop, Refresh } from '@floegence/floe-webapp-core/icons';
import { Skeleton, SnakeLoader } from '@floegence/floe-webapp-core/loading';
import { ConfirmDialog, Dialog } from '../primitives/EnvAppModal';
import { ManagedServiceManagementDrawer, managementStatusKey, managementProblemKey, type ManagementAction, type ManagementRequest } from './ManagedServiceManagementDrawer';
import { EnvAppDrawer } from '../primitives/EnvAppDrawer';

import { fetchLocalApiJSON, LocalApiError } from '../services/localApi';
import { readUIStorageJSON, removeUIStorageItem } from '../services/uiStorage';
import { writeTextToClipboard } from '../utils/clipboard';
import { requestContainerResourceNavigation } from '../services/containerResourceNavigation';
import { Tooltip } from '../primitives/Tooltip';
import { redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchWheelInteractive';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { useEnvContext } from './EnvContext';
import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import {
  ServiceTemplateCatalog,
  ServiceTemplateNavigation,
  matchesServiceTemplate,
  type ServiceTemplateCollection,
  HostLifecyclePlanDetails,
  ServiceTemplateIdentity,
  TemplateKindIcon,
  type HostLifecyclePlan,
  type ServiceTemplateCategory,
  type ServiceTemplateKind,
  type ServiceTemplateIcon,
  type ServiceTemplatePresentation,
  type ServiceTemplateRuntimeSpec,
} from './ServiceTemplateCatalog';
import { ServiceTemplateActions } from './ServiceTemplateActions';
import { ServiceDeploymentChoice } from './ServiceDeploymentChoice';
import {
  ManagedServiceSettingsDrawer,
  type ManagedServiceReconfigureDraft,
} from './ManagedServiceSettingsDrawer';
import {
  type ManagedOperation,
} from './managedServiceOperationController';
import {
  createManagedServiceOperationPresentation,
  type ManagedOperationPresentationPhase,
} from './managedServiceOperationPresentation';
import {
  desktopShellWebServiceWindowOpenAvailable,
} from '../services/desktopShellBridge';

// ============================================================================
// Types
// ============================================================================

type Health = Readonly<{
  status: 'healthy' | 'unreachable' | 'unknown';
  last_checked_at_unix_ms: number;
  latency_ms: number;
  last_error: string;
}>;

type WebServiceAccessMode = 'unified_proxy' | 'desktop_loopback';

export type PortForward = Readonly<{
  managed_service_id?: string;
  temporary_login?: boolean;
  forward_id: string;
  target_url: string;
  default_app_path?: string;
  name: string;
  description: string;
  health_path: string;
  insecure_skip_verify: boolean;
  created_at_unix_ms: number;
  updated_at_unix_ms: number;
  last_opened_at_unix_ms: number;
  access_mode?: WebServiceAccessMode;
  health: Health;
}>;

type ForwardMetadataTarget = Readonly<
  | { mode: 'save'; session: ForwardSession }
  | { mode: 'edit'; forward: PortForward }
>;

export type ManagedService = Readonly<{
 management_state?: string;
 status?: string;
 primary_action?: string;
 problem_code?: string;
  service_id: string;
  template_id: string;
  name: string;
  description?: string;
  template_source: 'builtin' | 'custom' | 'git';
  default_locale?: string;
  deployment: ManagedDeployment;
  workspace_path: string;
  workspace_ownership: 'pending' | 'redeven_created' | 'user_selected';
  desired_state: string;
  observed_state: string;
  forward_id: string;
  runtime_port: number;
  last_failure?: Readonly<{
    action?: ManagedOperation['action'];
    stage?: string;
    error_code: string;
    message: string;
    artifact_reference?: string;
    operation_id?: string;
    occurred_at_unix_ms?: number;
  }>;
  localizations?: Readonly<Record<string, ManagedTemplateLocalization>>;
  icon?: ServiceTemplateIcon;
  active_operation?: ManagedOperation;
  access_mode?: WebServiceAccessMode;
  container_resources?: ReadonlyArray<Readonly<{
    kind: 'container' | 'image' | 'compose_project';
    engine: 'docker';
    endpoint_id?: string;
    view: 'containers' | 'images' | 'compose-projects';
    identity: string;
  }>>;
  release_status: ManagedReleaseStatus;
  actions?: ManagedServiceActions;
  opening?: Readonly<{ state: string; error_code?: string }>;
  pending_changes?: boolean;
}>;

type ManagedReleaseIdentity = Readonly<{
	schema_version: 1;
	kind: 'none' | 'npm' | 'oci';
	source?: string;
	registry?: string;
	version?: string;
	tag?: string;
	digest?: string;
	integrity?: string;
	platform?: string;
	trust?: string;
}>;

type ManagedReleaseCandidate = Readonly<{
	schema_version: 2;
	candidate_id: string;
	source_kind: 'npm' | 'oci';
	source: string;
	registry?: string;
	version?: string;
	tag?: string;
	published_at_unix_ms?: number;
	channel: 'stable' | 'preview' | 'special';
	deprecated?: boolean;
	deprecation_message?: string;
	trust: string;
	selectable: boolean;
	reason_code?: string;
	reason?: string;
	platform?: string;
	index_digest?: string;
	digest?: string;
	integrity?: string;
	tag_moved?: boolean;
	is_current?: boolean;
	is_recommended?: boolean;
	recommendation_status?: 'pending' | 'available' | 'unavailable';
	digest_verified?: boolean;
	is_latest_stable?: boolean;
	is_latest_preview?: boolean;
	relation: 'newer' | 'same' | 'older' | 'unknown';
	verification_status: 'pending' | 'verified' | 'unavailable';
}>;

const managedReleaseCandidateIdentity = (candidate: ManagedReleaseCandidate) => JSON.stringify([
	candidate.source_kind,
	candidate.source,
	candidate.registry ?? '',
	candidate.version ?? '',
	candidate.tag ?? '',
	candidate.digest ?? '',
	candidate.integrity ?? '',
	candidate.platform ?? '',
]);

type ManagedReleaseCandidateResult = Readonly<{
	schema_version: 2;
	current_release?: ManagedReleaseIdentity;
	recommended_release?: ManagedReleaseIdentity;
	latest_stable_release?: ManagedReleaseCandidate;
	latest_preview_release?: ManagedReleaseCandidate;
	candidates: ReadonlyArray<ManagedReleaseCandidate>;
	catalog_status: 'loading' | 'complete' | 'partial' | 'stale' | 'error';
	recommendation_unchecked?: boolean;
	lookup_candidate?: ManagedReleaseCandidate;
	has_more: boolean;
	cursor_id?: string;
	loaded_count: number;
	check_status: 'fresh' | 'stale' | 'error' | 'pending';
	checked_at_unix_ms: number;
	next_check_at_unix_ms?: number;
	last_error_code?: string;
}>;

type ManagedReleaseStatus = Readonly<{
	schema_version: 2;
  current_release?: ManagedReleaseIdentity;
  recommended_release?: ManagedReleaseIdentity;
  latest_stable_release?: ManagedReleaseIdentity;
  latest_preview_release?: ManagedReleaseIdentity;
  latest_stable_relation?: 'newer' | 'same' | 'older' | 'unknown';
  latest_preview_relation?: 'newer' | 'same' | 'older' | 'unknown';
  check_status: 'fresh' | 'stale' | 'error' | 'pending';
  checked_at_unix_ms?: number;
  next_check_at_unix_ms?: number;
	last_error_code?: string;
}>;

export type ManagedUpdatePlan = Readonly<{
	runtime_changes?: ReadonlyArray<{field: string; details?: readonly string[]}>;
	requires_runtime_consent?: boolean;
	requires_admin?: boolean;
	missing_parameters?: ReadonlyArray<{name: string; label: string; description?: string; type: string}>;
	localizations?: Readonly<Record<string, ManagedTemplateLocalization>>;
	default_locale?: string;
	schema_version: 4;
  accepted_notice_revisions?: Readonly<Record<string, number>>;
	update_plan_id: string;
	current_release: ManagedReleaseIdentity;
	target_release: ManagedReleaseIdentity;
  notices?: ReadonlyArray<ManagedTemplateNotice>;
  risk_ids?: ReadonlyArray<string>;
  requires_stopped?: boolean;
  expires_at_unix_ms: number;
}>;

const updateChangeLabels: Record<string, EnvAppTranslationKey> = {
  mounts: 'webServices.managed.settings.section.storage', environment: 'webServices.managed.settings.section.environment',
  command: 'webServices.managed.settings.section.lifecycle', ports: 'webServices.managed.settings.additionalPorts',
  endpoint: 'webServices.managed.settings.section.network', startup: 'webServices.managed.settings.section.lifecycle',
  parameters: 'webServices.managed.settings.templateParameters', files: 'webServices.sources.changedFiles',
  labels: 'webServices.managed.settings.labels', privileged: 'webServices.managed.settings.privileged', devices: 'webServices.managed.settings.devices',
  capAdd: 'webServices.managed.settings.capAdd', capDrop: 'webServices.managed.settings.capDrop', securityOptions: 'webServices.managed.settings.securityOptions',
  restartPolicy: 'webServices.managed.settings.restartPolicy', networkMode: 'webServices.managed.settings.networkMode', pidMode: 'webServices.managed.settings.pidMode', ipcMode: 'webServices.managed.settings.ipcMode',
  containerUser: 'webServices.managed.settings.containerUser', readOnlyRoot: 'webServices.managed.settings.readOnlyRoot', cpus: 'webServices.managed.settings.cpus',
  memoryBytes: 'webServices.managed.settings.memoryBytes', pidsLimit: 'webServices.managed.settings.pidsLimit', sharedMemoryBytes: 'webServices.managed.settings.sharedMemoryBytes', runtimeProfile: 'webServices.managed.details.runtimeProfile',
};

type ManagedOpenSession = Readonly<{
  managed_service_id?: string;
 managed_entrance?: ManagedWebEntranceContext;
	state: 'ready' | 'preparing';
	forward?: PortForward;
	app_path?: string;
	operation?: ManagedOperation;
}>;

type ManagedReleasePickerTarget = Readonly<{
	kind: 'template' | 'service';
	id: string;
	name: string;
	service?: ManagedService;
	authTokenParameter?: string;
}>;

type SelectedTemplateRelease = Readonly<{
	candidate: ManagedReleaseCandidate;
	parameters: Readonly<Record<string, string>>;
}>;

type ManagedContainerResource = NonNullable<ManagedService['container_resources']>[number];

type ManagedDeployment = 'host' | 'container' | 'compose';
type ManagedAction = 'start' | 'stop' | 'restart' | 'retry';
type ManagedActionCapability = Readonly<{ available: boolean; reason_code?: string }>;
type ManagedServiceActions = Readonly<Record<ManagedAction, ManagedActionCapability> & { open?: ManagedActionCapability; restore_management?: ManagedActionCapability; inspect?: ManagedActionCapability; recover?: ManagedActionCapability; detach?: ManagedActionCapability; uninstall?: ManagedActionCapability }>;
type ManagedTemplateLocalization = Readonly<{
  name: string;
  description: string;
  notices?: Readonly<Record<string, Readonly<{ title: string; description: string }>>>;
}>;
type ManagedTemplateNotice = Readonly<{
  id: string;
  revision: number;
  severity: 'info' | 'warning';
  acknowledgement_required: boolean;
  title?: string;
  description?: string;
}>;

type ManagedTemplateSpec = ServiceTemplateRuntimeSpec;

export type ManagedCatalogTemplate = Readonly<{
  default_locale?: string;
  source_sha256?: string;
  git_source?: ResolvedSource & {sha256: string; document_template_id: string; document_family_id: string};
  template_id: string;
  name: string;
  description: string;
  recommended_release?: ManagedReleaseIdentity;
  release_source?: 'npm' | 'oci';
  developer_preview: boolean;
  disk_bytes: number;
  data_location: string;
  source_url: string;
  docker_source_url: string;
  localizations?: Readonly<Record<string, ManagedTemplateLocalization>>;
  icon?: ServiceTemplateIcon;
  notices?: ReadonlyArray<ManagedTemplateNotice>;
  source: 'builtin' | 'custom' | 'git';
  deployment: ManagedDeployment;
  container_mode?: 'single' | 'compose';
  revision: number;
  editable: boolean;
  duplicateable: boolean;
  runtime_locked?: boolean;
  derived_from_template_id?: string;
  service_family_id: string;
  available: boolean;
  reason_code?: string;
  reason?: string;
  deployments: ReadonlyArray<{ deployment: ManagedDeployment; available: boolean; reason_code?: string; reason?: string }>;
  default_workspace_path: string;
  workspace_roots: ReadonlyArray<{ id: string; label: string; path: string }>;
  default_access_mode?: WebServiceAccessMode;
  spec?: ManagedTemplateSpec;
  effective_spec?: ManagedTemplateSpec;
  host_lifecycle_plan?: HostLifecyclePlan;
}>;

type HostManagementReview = Readonly<{ service_id: string; saved_identity: string; fingerprint: string; pid: number; process_group: number; executable: string; user_id: string; birth: string }>;

type ManagedReconfigureRequest = Readonly<{
  draft: ManagedServiceReconfigureDraft;
  plan_digest: string;
  accepted_risk_ids: string[];
}>;
type ManagedInstallReceipt = Readonly<{
  service: Pick<ManagedService, 'service_id' | 'template_id' | 'workspace_path' | 'observed_state'>;
  operation: ManagedOperation;
}>;
export type ManagedInstallSubmission = Readonly<{
  sourcePreview?: SourcePreview;
  marketItem?: MarketTemplate;
  requestID: string;
  serviceID: string;
  template: ManagedCatalogTemplate;
  presentation: ServiceTemplatePresentation;
  workspace: string;
  usesManagedWorkspace: boolean;
  accessMode: WebServiceAccessMode;
  parameters: Readonly<Record<string, string>>;
  notices: Readonly<Record<string, boolean>>;
  release: SelectedTemplateRelease | null;
  phase: 'submitting' | 'accepted' | 'failed' | 'unknown';
  message?: string;
}>;

export function ManagedInstallSubmissionRow(props: {
  submission: ManagedInstallSubmission;
  operation?: ManagedOperation | null;
  onReview: () => void;
  onCheck: () => void;
  checking: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onCancel: () => void;
}) {
  const i18n = useI18n();
  let element: HTMLDivElement | undefined;
  const serviceID = props.submission.serviceID;
  onCleanup(() => {
    if (!element?.contains(document.activeElement)) return;
    window.requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>(`[data-managed-service-id="${serviceID}"] [data-install-focus]`)?.focus({preventScroll: true});
    });
  });
  const label = () => props.submission.phase === 'failed' ? i18n.t('webServices.managed.installSubmissionFailed')
    : props.submission.phase === 'unknown' ? i18n.t('webServices.managed.installSubmissionUnknown')
    : props.operation ? managedOperationActivityLabel(props.operation, i18n) : i18n.t('webServices.managed.operationStarting');
  return <div ref={element} class="web-service-managed" data-testid="managed-install-submission" data-managed-service-id={props.submission.serviceID}>
    <div class={serviceRowGridClass}>
      <div class="web-service-identity"><ServiceTemplateIdentity template={props.submission.presentation} compact metadata={<div class="web-service-metadata"><span>{props.submission.presentation.deploymentLabel}</span><span class="web-service-workspace" title={props.submission.workspace}><FolderOpen class="h-3 w-3 shrink-0" aria-hidden="true" /><span>{workspaceBasename(props.submission.workspace)}</span></span></div>} /></div>
      <div class="web-service-status" role="status" aria-live="polite" tabIndex={-1} data-install-focus>
        <Show when={props.submission.phase === 'submitting' || (props.submission.phase === 'accepted' && (!props.operation || managedOperationActive(props.operation)))}><ManagedOperationSpinner /></Show>
        <Show when={props.operation} fallback={<span class="web-service-state">{label()}</span>}>
          <button type="button" class="web-service-status-trigger" aria-expanded={props.expanded} onClick={() => props.onExpandedChange(!props.expanded)}>{label()}<ChevronDown class="h-3 w-3 shrink-0" aria-hidden="true" /></button>
        </Show>
      </div>
      <div class={serviceRowActionsClass}>
        <Show when={props.submission.phase === 'failed'}><Button size="sm" variant="outline" class="web-service-button web-service-manage" onClick={props.onReview}>{i18n.t('webServices.managed.installReviewAgain')}</Button></Show>
        <Show when={props.submission.phase === 'unknown'}><Button size="sm" variant="outline" class="web-service-button web-service-manage" disabled={props.checking} onClick={props.onCheck}>{i18n.t('webServices.managed.installCheckStatus')}</Button></Show>
      </div>
    </div>
    <Show when={props.expanded && props.operation}>{operation => <ManagedOperationDisclosure operation={operation()} presentationPhase="visible" deployment={props.submission.template.deployment} expanded canCancel onExpandedChange={props.onExpandedChange} onCancel={props.onCancel} />}</Show>
    <Show when={props.submission.message}><div class="web-service-notice" role={props.submission.phase === 'failed' ? 'alert' : 'status'}>{props.submission.message}</div></Show>
  </div>;
}

type TemplateDrawerView = 'catalog' | 'install' | 'editor';
export type TemplateEditorDraft = {
  templateID?: string;
  name: string;
  description: string;
  kind: 'host' | 'container' | 'compose';
  scheme: 'http' | 'https';
  path: string;
  healthPath: string;
  containerPort: string;
  installScript: string;
  startScript: string;
  afterStartScript: string;
  openScript: string;
  outputMode: 'discard' | 'private_file';
  stopScript: string;
  uninstallScript: string;
  npmPackageName: string;
  npmPackageVersion: string;
  npmRegistryURL: string;
  npmExecutable: string;
  npmAuthTokenParameter: string;
  image: string;
  entrypoint: string;
  command: string;
  environment: string;
  composeYAML: string;
  mainService: string;
  originalSpec?: ManagedTemplateSpec;
  runtimeLocked?: boolean;
  hostLifecyclePlan?: HostLifecyclePlan;
};

export type TemplateEditorField = 'name' | 'description' | 'path' | 'healthPath' | 'startScript' | 'npmPackageName' | 'npmPackageVersion' | 'npmRegistryURL' | 'npmExecutable' | 'npmAuthTokenParameter' | 'image' | 'containerPort' | 'environment' | 'mainService' | 'composeYAML';
export type TemplateEditorError = 'required' | 'nameInvalid' | 'descriptionTooLong' | 'pathInvalid' | 'portInvalid' | 'imageInvalid' | 'environmentInvalid' | 'serviceNameInvalid' | 'npmPackageInvalid' | 'npmVersionInvalid' | 'npmRegistryInvalid' | 'npmExecutableInvalid' | 'parameterNameInvalid';

function containsASCIIControl(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
}

export function validateTemplateDraft(draft: TemplateEditorDraft): Partial<Record<TemplateEditorField, TemplateEditorError>> {
  const errors: Partial<Record<TemplateEditorField, TemplateEditorError>> = {};
  const name = draft.name.trim();
  if (!name) errors.name = 'required';
  else if (Array.from(name).length > 80 || containsASCIIControl(name)) errors.name = 'nameInvalid';
  if (draft.description.length > 1000) errors.description = 'descriptionTooLong';
  if (draft.path.trim() && !draft.path.trim().startsWith('/')) errors.path = 'pathInvalid';
  if (draft.healthPath.trim() && !draft.healthPath.trim().startsWith('/')) errors.healthPath = 'pathInvalid';

  if (draft.kind === 'host') {
    if (!draft.startScript.trim()) errors.startScript = 'required';
    const hasNPM = [draft.npmPackageName, draft.npmPackageVersion, draft.npmExecutable, draft.npmAuthTokenParameter].some((value) => value.trim());
    if (hasNPM) {
      if (!/^(@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*|[a-z0-9][a-z0-9._-]*)$/u.test(draft.npmPackageName.trim())) errors.npmPackageName = 'npmPackageInvalid';
      if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(draft.npmPackageVersion.trim())) errors.npmPackageVersion = 'npmVersionInvalid';
      try {
        const registry = new URL(draft.npmRegistryURL.trim());
        if (registry.protocol !== 'https:' || registry.username || registry.password || registry.search || registry.hash) errors.npmRegistryURL = 'npmRegistryInvalid';
      } catch {
        errors.npmRegistryURL = 'npmRegistryInvalid';
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(draft.npmExecutable.trim())) errors.npmExecutable = 'npmExecutableInvalid';
      if (draft.npmAuthTokenParameter.trim() && !/^[A-Z][A-Z0-9_]{0,63}$/u.test(draft.npmAuthTokenParameter.trim())) errors.npmAuthTokenParameter = 'parameterNameInvalid';
      const existingParameter = draft.originalSpec?.parameters?.find((parameter) => parameter.name === draft.npmAuthTokenParameter.trim());
      if (existingParameter && existingParameter.type !== 'secret') errors.npmAuthTokenParameter = 'parameterNameInvalid';
    }
  }
  if (draft.kind === 'container') {
    const image = draft.image.trim();
    if (!image) errors.image = 'required';
    else if (image.length > 512 || /\s/u.test(image) || containsASCIIControl(image)) errors.image = 'imageInvalid';
    if (!validTemplateEnvironment(draft.environment)) errors.environment = 'environmentInvalid';
  }
  if (draft.kind !== 'host') {
    const port = Number(draft.containerPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) errors.containerPort = 'portInvalid';
  }
  if (draft.kind === 'compose') {
    const service = draft.mainService.trim();
    if (!service) errors.mainService = 'required';
    else if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/u.test(service)) errors.mainService = 'serviceNameInvalid';
    if (!draft.composeYAML.trim()) errors.composeYAML = 'required';
  }
  return errors;
}

function validTemplateEnvironment(raw: string): boolean {
  for (const line of raw.split(/\r?\n/u)) {
    if (!line.trim()) continue;
    const separator = line.indexOf('=');
    if (separator <= 0 || !/^[A-Z][A-Z0-9_]{0,63}$/u.test(line.slice(0, separator).trim())) return false;
    if (containsASCIIControl(line.slice(separator + 1))) return false;
  }
  return true;
}

function emptyTemplateDraft(kind: 'host' | 'container' | 'compose'): TemplateEditorDraft {
  return {
    name: '', description: '', kind, scheme: 'http', path: '/', healthPath: '/', containerPort: '3000',
    afterStartScript: '', openScript: '', outputMode: 'discard',
    installScript: '', startScript: kind === 'host' ? 'exec your-server --host "$REDEVEN_SERVICE_HOST" --port "$REDEVEN_SERVICE_PORT"' : '', stopScript: '', uninstallScript: '',
    npmPackageName: '', npmPackageVersion: '', npmRegistryURL: 'https://registry.npmjs.org/', npmExecutable: '', npmAuthTokenParameter: '',
    image: '', entrypoint: '', command: '', environment: '',
    composeYAML: 'services:\n  web:\n    image: nginx:stable-alpine\n', mainService: 'web',
  };
}

function draftFromTemplate(template: ManagedCatalogTemplate): TemplateEditorDraft {
  const spec = template.spec;
  const kind = spec?.kind ?? template.deployment;
  const draft = emptyTemplateDraft(kind);
  return {
    ...draft,
    templateID: template.template_id,
    name: template.name,
    description: template.description ?? '',
    scheme: spec?.endpoint.scheme ?? 'http',
    path: spec?.endpoint.path ?? '/',
    healthPath: spec?.endpoint.health_path ?? '/',
    containerPort: String(spec?.endpoint.container_port ?? 3000),
    afterStartScript: spec?.host?.after_start_script ?? '',
    openScript: spec?.host?.open_script ?? '',
    outputMode: spec?.host?.output_mode ?? 'discard',
    installScript: spec?.host?.install_script ?? '',
    startScript: spec?.host?.start_script ?? draft.startScript,
    stopScript: spec?.host?.stop_script ?? '',
    uninstallScript: spec?.host?.uninstall_script ?? '',
    npmPackageName: spec?.host?.npm?.package_name ?? '',
    npmPackageVersion: spec?.host?.npm?.version ?? '',
    npmRegistryURL: spec?.host?.npm?.registry_url ?? 'https://registry.npmjs.org/',
    npmExecutable: spec?.host?.npm?.executable ?? '',
    npmAuthTokenParameter: spec?.host?.npm?.auth_token_parameter ?? '',
    image: spec?.container?.image ?? '',
    entrypoint: spec?.container?.entrypoint?.[0] ?? '',
    command: spec?.container?.command?.join('\n') ?? '',
    environment: Object.entries(spec?.container?.environment ?? {}).map(([key, value]) => `${key}=${value}`).join('\n'),
    composeYAML: spec?.compose?.yaml ?? draft.composeYAML,
    mainService: spec?.compose?.main_service ?? draft.mainService,
    originalSpec: spec,
    runtimeLocked: template.runtime_locked,
    hostLifecyclePlan: template.host_lifecycle_plan,
  };
}

function parseTemplateEnvironment(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/u)) {
    if (!line.trim()) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) throw new Error('TEMPLATE_ENV_INVALID');
    result[line.slice(0, separator).trim()] = line.slice(separator + 1);
  }
  return result;
}

function templateEditorErrorMessage(error: TemplateEditorError | undefined, i18n: WebServicesI18n): string {
  if (!error) return '';
  return i18n.t(`webServices.managed.validation.${error}` as EnvAppTranslationKey);
}

function TemplateEditorLabel(props: Readonly<{ for: string; label: string; required?: boolean }>) {
  return (
    <label class="mb-1 block text-xs font-medium" for={props.for}>
      {props.label}<Show when={props.required}> <span class="text-destructive" aria-hidden="true">*</span></Show>
    </label>
  );
}

function TemplateEditorGuidance(props: Readonly<{
  id: string;
  help: string;
  error?: TemplateEditorError;
  visible: boolean;
}>) {
  const i18n = useI18n();
  const message = () => props.visible && props.error ? templateEditorErrorMessage(props.error, i18n) : props.help;
  return <p id={props.id} class={cn('mt-1 min-h-4 text-[11px] leading-4', props.visible && props.error ? 'text-destructive' : 'text-muted-foreground')}>{message()}</p>;
}

function templateRequestFromDraft(draft: TemplateEditorDraft, requestID: string) {
  const original = draft.originalSpec;
  if (draft.runtimeLocked && original) return {request_id:requestID,name:draft.name.trim(),description:draft.description.trim(),spec:original};
  const hasNPM = draft.kind === 'host' && [draft.npmPackageName, draft.npmPackageVersion, draft.npmExecutable, draft.npmAuthTokenParameter].some((value) => value.trim());
  const parameters = [...(original?.parameters ?? [])];
  const authTokenParameter = draft.npmAuthTokenParameter.trim();
  if (hasNPM && authTokenParameter && !parameters.some((parameter) => parameter.name === authTokenParameter)) {
    parameters.push({ name: authTokenParameter, label: authTokenParameter, type: 'secret', required: true });
  }
  const endpoint = {
    ...(original?.endpoint ?? {}),
    scheme: draft.scheme,
    path: draft.path.trim() || '/',
    health_path: draft.healthPath.trim() || '/',
    startup_timeout_sec: original?.endpoint.startup_timeout_sec || 60,
    ...(draft.kind === 'host' ? {} : { container_port: Number(draft.containerPort) }),
  };
  // Source compatibility belongs to the SDK; editor writes use its current schema.
  const common = { ...original, schema_version: 7 as const, kind: draft.kind, endpoint, parameters };
  const spec: ManagedTemplateSpec = draft.kind === 'host'
    ? { ...common, host: { ...original?.host, install_script: draft.installScript, start_script: draft.startScript, stop_script: draft.stopScript, uninstall_script: draft.uninstallScript, ...(original?.host?.environment ? { environment: original.host.environment } : {}), after_start_script: draft.afterStartScript, open_script: draft.openScript, output_mode: draft.outputMode, artifact: !hasNPM ? original?.host?.artifact : undefined, npm: hasNPM ? { package_name: draft.npmPackageName.trim(), version: draft.npmPackageVersion.trim(), registry_url: draft.npmRegistryURL.trim(), executable: draft.npmExecutable.trim(), ...(authTokenParameter ? { auth_token_parameter: authTokenParameter } : {}) } : undefined } }
    : draft.kind === 'container'
	  ? { ...common, container: { ...original?.container, image: draft.image.trim(), entrypoint: draft.entrypoint === (original?.container?.entrypoint?.[0] ?? '') ? original?.container?.entrypoint : draft.entrypoint.trim() ? [draft.entrypoint.trim()] : [], command: draft.command === (original?.container?.command?.join('\n') ?? '') ? original?.container?.command : draft.command.split(/\r?\n/u).filter(Boolean), environment: parseTemplateEnvironment(draft.environment), mounts: original?.container?.mounts ?? [{ type: 'workspace', target: '/workspace' }, { type: 'volume', source: 'data', target: '/data' }, { type: 'tmpfs', target: '/tmp' }], user: original?.container?.user ?? '', read_only_root: original?.container?.read_only_root ?? true, memory_bytes: original?.container?.memory_bytes, cpus: original?.container?.cpus, pids_limit: original?.container?.pids_limit } }
      : { ...common, compose: { ...original?.compose, yaml: draft.composeYAML, main_service: draft.mainService.trim() } };
  return { request_id: requestID, name: draft.name.trim(), description: draft.description.trim(), spec };
}

type WebServicesI18n = Pick<ReturnType<typeof useI18n>, 'formatDateTime' | 'formatRelativeTime' | 'locale' | 't'>;

// ============================================================================
// Utility Functions
// ============================================================================

function fmtRelativeTime(ms: number, i18n: WebServicesI18n): string {
  if (!ms) return i18n.t('webServices.time.never');
  try {
    return i18n.formatRelativeTime(ms);
  } catch {
    return String(ms);
  }
}

function fmtTime(ms: number, i18n: WebServicesI18n): string {
  if (!ms) return i18n.t('webServices.time.never');
  try {
    return i18n.formatDateTime(ms);
  } catch {
    return String(ms);
  }
}

export function isSupportedWebServiceTarget(raw: string): boolean {
  return parseSupportedWebServiceTarget(raw) !== null;
}

function forwardDefaultURL(forward: PortForward): string {
  const path = forward.default_app_path || '/';
  return path === '/' ? forward.target_url : new URL(path, forward.target_url).toString();
}

// ============================================================================
// Sub-components
// ============================================================================

/**
 * InlineButtonSnakeLoading - A compact snake loader for button loading states
 */
function InlineButtonSnakeLoading(props: { class?: string }) {
  return (
    <span class={cn('relative inline-flex w-3.5 h-3.5 shrink-0', props.class)} aria-hidden="true">
      <span class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 scale-[0.66] origin-center">
        <SnakeLoader size="sm" />
      </span>
    </span>
  );
}

type ServiceStatusTone = 'success' | 'error' | 'warning' | 'neutral';

function ServiceStatusIndicator(props: { label: string; tone: ServiceStatusTone; class?: string }) {
  return (
    <span
      class={cn(
        'web-service-state inline-flex items-center gap-1.5 text-xs font-medium',
        props.tone === 'success' && 'text-[var(--redeven-status-success-foreground)]',
        props.tone === 'error' && 'text-destructive',
        props.tone === 'warning' && 'text-[var(--redeven-status-warning-foreground)]',
        props.tone === 'neutral' && 'text-muted-foreground',
        props.class,
      )}
    >
      <span class="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center" aria-hidden="true"><Show when={props.tone === 'warning' || props.tone === 'error'} fallback={
        <span class={cn('h-1.5 w-1.5 shrink-0 rounded-full', props.tone === 'success' ? 'bg-[var(--redeven-status-success)]' : 'bg-muted-foreground/55')} aria-hidden="true" />
      }><AlertTriangle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" /></Show></span>
      <span class="min-w-0 truncate" title={props.label}>{props.label}</span>
    </span>
  );
}

function HealthStatus(props: { health?: Health }) {
  const status = () => props.health?.status ?? 'unknown';
  const latency = () => props.health?.latency_ms;
  const lastError = () => props.health?.last_error;
  const i18n = useI18n();

  const tone = (): ServiceStatusTone => {
    switch (status()) {
      case 'healthy':
        return 'success';
      case 'unreachable':
        return 'error';
      default:
        return 'neutral';
    }
  };

  const label = () => {
    switch (status()) {
      case 'healthy':
        return i18n.t('webServices.health.healthy');
      case 'unreachable':
        return i18n.t('webServices.health.unreachable');
      default:
        return i18n.t('webServices.health.unknown');
    }
  };

  const tooltipContent = () => {
    const parts: string[] = [];
    if (status() === 'healthy' && latency()) {
      parts.push(i18n.t('webServices.health.latency', { latency: latency() ?? 0 }));
    }
    if (lastError()) {
      parts.push(`${i18n.t('webServices.health.error')}: ${lastError()}`);
    }
    return parts.length > 0 ? parts.join('\n') : i18n.t('webServices.health.status', { status: label() });
  };

  return (
    <Tooltip content={tooltipContent()} placement="top">
      <span class="cursor-default"><ServiceStatusIndicator label={label()} tone={tone()} /></span>
    </Tooltip>
  );
}

/**
 * EmptyState - Displayed when no web services exist
 */
function EmptyState(props: { onCreateClick: () => void; disabled?: boolean }) {
  const i18n = useI18n();

  return (
    <div class="flex flex-col items-center justify-center py-12 px-4">
      <div class="w-16 h-16 rounded-full bg-muted/50 flex items-center justify-center mb-4">
        <Globe class="w-8 h-8 text-muted-foreground" />
      </div>
      <h3 class="text-sm font-medium text-foreground mb-1">{i18n.t('webServices.empty.title')}</h3>
      <p class="text-xs text-muted-foreground text-center max-w-xs mb-4">
        {i18n.t('webServices.empty.description')}
      </p>
      <Button size="sm" variant="default" onClick={props.onCreateClick} disabled={props.disabled}>
        {i18n.t('webServices.actions.addService')}
      </Button>
    </div>
  );
}

const serviceRowGridClass = 'web-service-row';
const serviceRowActionsClass = 'web-service-actions';

function workspaceBasename(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
}

function managedStatusTone(status: string): ServiceStatusTone {
  if (status === 'running') return 'success';
  if (['uninstall_pending', 'recovery_required', 'confirmation_required', 'inspection_unavailable'].includes(status)) return 'warning';
  return 'neutral';
}

function ServiceOpenButton(props: { busy: boolean; busyText?: string; canOpen: boolean; reason?: string; onOpen: () => void }) {
  const i18n = useI18n();
  const descriptionID = createUniqueId();
  const restricted = () => !props.canOpen;
  const reason = () => props.reason || i18n.t('webServices.managed.actionUnavailable.SERVICE_STATE_UNAVAILABLE');
  return <Tooltip content={restricted() ? reason() : props.busyText || props.reason || i18n.t('webServices.actions.openServiceTooltip')}
    placement="top" anchorClass="web-service-open" delay={0} clickToToggle={restricted()}>
    <span class="web-service-open-control" onKeyDown={event => { if (restricted() && ['Enter', ' '].includes(event.key)) { event.preventDefault(); event.currentTarget.click(); } }} tabindex={restricted() ? 0 : undefined} aria-label={restricted() ? i18n.t('webServices.actions.open') + ': ' + reason() : undefined}>
    <Button size="sm" variant="default" class="web-service-button" classList={{ 'web-service-open-restricted': restricted() }}
      disabled={restricted() || props.busy} aria-disabled={restricted() || props.busy || undefined} aria-busy={props.busy || undefined}
      aria-describedby={restricted() ? descriptionID : undefined}
      onClick={(event) => { if (restricted() || props.busy) { event.preventDefault(); return; } props.onOpen(); }}>
      <Show when={props.busy} fallback={<ExternalLink class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}><InlineButtonSnakeLoading class="mr-1.5" /></Show>
      {i18n.t('webServices.actions.open')}
    </Button>
    </span>
    <Show when={restricted()}><span id={descriptionID} class="sr-only">{reason()}</span></Show>
  </Tooltip>;
}

export function PortForwardRow(props: {
  forward: PortForward;
  busy: boolean;
  busyText?: string;
  canOpen?: boolean;
  openUnavailableReason?: string;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const i18n = useI18n();

  return (
    <div
      ref={createFlowerContextTarget(() => portForwardFlowerContext(props.forward))}
      class={serviceRowGridClass}
      data-testid="port-forward-row"
      data-forward-id={props.forward.forward_id}
    >
      <div class="web-service-identity">
        <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-muted/20 text-muted-foreground">
          <Globe class="h-4 w-4" aria-hidden="true" />
        </div>
        <div class="web-service-identity-content min-w-0">
          <div class="truncate text-[length:var(--floe-type-body)] font-semibold leading-5">{props.forward.name || i18n.t('webServices.card.fallbackName', { id: props.forward.forward_id })}</div>
          <div class="mt-0.5 truncate font-mono text-xs leading-4 text-muted-foreground" title={forwardDefaultURL(props.forward)}>{forwardDefaultURL(props.forward)}</div>
      <div class="web-service-metadata web-service-forward-meta" data-testid="port-forward-secondary">
        <Tooltip content={fmtTime(props.forward.last_opened_at_unix_ms, i18n)} placement="top">
          <span class="cursor-default whitespace-nowrap">{i18n.t('webServices.fields.lastOpened')} · {fmtRelativeTime(props.forward.last_opened_at_unix_ms, i18n)}</span>
        </Tooltip>
        <span aria-hidden="true">·</span>
        <span class="truncate" title={props.forward.access_mode === 'desktop_loopback' ? i18n.t('webServices.accessMode.desktopLoopbackDescription') : i18n.t('webServices.accessMode.unifiedProxyDescription')}>
          {props.forward.access_mode === 'desktop_loopback' ? i18n.t('webServices.accessMode.desktopLoopbackShort') : i18n.t('webServices.accessMode.unifiedProxyShort')}
        </span>
      </div>

        </div>
      </div>


      <div class="web-service-status" data-testid="port-forward-status">
        <HealthStatus health={props.forward.health} />
      </div>

      <div class={serviceRowActionsClass} data-testid="port-forward-actions">
        <ServiceOpenButton busy={props.busy} busyText={props.busyText} canOpen={props.canOpen !== false}
          reason={props.openUnavailableReason} onOpen={props.onOpen} />
        <Tooltip content={i18n.t('webServices.actions.editServiceTooltip')} placement="top" anchorClass="web-service-manage">
          <Button
            size="icon"
            variant="ghost"
            onClick={props.onEdit}
            disabled={props.busy}
            class="text-muted-foreground hover:text-foreground"
            aria-label={`${props.forward.name}: ${i18n.t('webServices.actions.editServiceTooltip')}`}
          >
            <Pencil class="h-3.5 w-3.5" />
          </Button>
        </Tooltip>
        <Tooltip content={i18n.t('webServices.actions.deleteServiceTooltip')} placement="top" anchorClass="web-service-more">
          <Button
            size="icon"
            variant="ghost"
            onClick={props.onDelete}
            disabled={props.busy}
            class="text-muted-foreground hover:text-destructive"
            aria-label={`${props.forward.name}: ${i18n.t('webServices.actions.deleteServiceTooltip')}`}
          >
            <Trash class="h-3.5 w-3.5" />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}


function managedStageLabel(stage: string, i18n: WebServicesI18n): string {
  switch (stage) {
    case 'release_validation': return i18n.t('webServices.managed.stages.releaseValidation');
    case 'environment_check': return i18n.t('webServices.managed.stages.environmentCheck');
    case 'downloading': return i18n.t('webServices.managed.stages.downloading');
    case 'node_runtime': return i18n.t('webServices.managed.nodeRuntime');
    case 'npm_application': return i18n.t('webServices.managed.npmApplication');
    case 'switch_release': return i18n.t('webServices.managed.switchRelease');
    case 'pulling': return i18n.t('webServices.managed.stages.pulling');
    case 'verifying': return i18n.t('webServices.managed.stages.verifying');
    case 'installing': return i18n.t('webServices.managed.stages.installing');
    case 'starting': return i18n.t('webServices.managed.stages.starting');
    case 'health_check': return i18n.t('webServices.managed.stages.healthCheck');
    case 'stopping': return i18n.t('webServices.managed.stages.stopping');
    case 'uninstalling': return i18n.t('webServices.managed.stages.uninstalling');
    case 'workspace_cleanup': return i18n.t('webServices.managed.stages.workspaceCleanup');
    case 'update_preparing': return i18n.t('webServices.managed.stages.updatePreparing');
    case 'reconfigure_preflight': return i18n.t('webServices.managed.stages.reconfigurePreflight');
    case 'applying_configuration': return i18n.t('webServices.managed.stages.applyingConfiguration');
    case 'removing_runtime': return i18n.t('webServices.managed.stages.removingRuntime');
    case 'rebuilding_runtime': return i18n.t('webServices.managed.stages.rebuildingRuntime');
    case 'verifying_runtime': return i18n.t('webServices.managed.stages.verifyingRuntime');
    case 'cancelled': return i18n.t('webServices.managed.stages.cancelled');
    case 'interrupted': return i18n.t('webServices.managed.stages.interrupted');
    case 'failed': return i18n.t('webServices.managed.stages.failed');
    default: return i18n.t('webServices.managed.stages.completed');
  }
}

function managedActionLabel(action: ManagedOperation['action'], i18n: WebServicesI18n): string {
  switch (action) {
    case 'install': return i18n.t('webServices.managed.stages.installing');
    case 'start': return i18n.t('webServices.managed.start');
    case 'stop': return i18n.t('webServices.managed.stop');
    case 'restart': return i18n.t('webServices.managed.restart');
    case 'retry': return i18n.t('webServices.managed.retry');
    case 'retry_install': return i18n.t('webServices.managed.retryInstall');
    case 'update': return i18n.t('webServices.managed.update');
    case 'reconfigure': return i18n.t('webServices.managed.reconfigure');
    case 'uninstall': return i18n.t('webServices.managed.uninstall');
    case 'detach': return i18n.t('webServices.management.actions.detach');
    case 'restore': return i18n.t('webServices.management.actions.restore');
    case 'recover': return i18n.t('webServices.management.actions.recover');
  }
}

function managedActionFailureTitle(action: ManagedOperation['action'], i18n: WebServicesI18n): string {
  switch (action) {
    case 'start': return i18n.t('webServices.managed.startFailed');
    case 'stop': return i18n.t('webServices.managed.stopFailed');
    case 'restart': return i18n.t('webServices.managed.restartFailed');
    case 'retry': return i18n.t('webServices.managed.retryFailed');
    case 'retry_install': return i18n.t('webServices.managed.retryFailed');
    case 'update': return i18n.t('webServices.managed.updateFailed');
    case 'reconfigure': return i18n.t('webServices.managed.reconfigureFailed');
    case 'uninstall': return i18n.t('webServices.notifications.failedToDeleteTitle');
    default: return i18n.t('webServices.notifications.failedToAddTitle');
  }
}

function managedFailureDescription(operation: ManagedOperation, i18n: WebServicesI18n) {
  const failure = operation.progress_detail?.update_failure;
  const cause = managedFailureMessage(failure?.cause_code || operation.error_code || '', i18n);
  if (!failure) return { cause };
  const outcome = failure.recovery === 'restored' ? 'restoredVersion' : failure.recovery === 'unchanged' ? 'unchangedVersion' : failure.recovery === 'stopped' ? 'stoppedVersion' : 'unconfirmedVersion';
  return { cause, target: failure.target_version, recovery: i18n.t(`webServices.managed.${outcome}`, { version: failure.previous_version }) };
}

function managedOperationFailureMessage(operation: ManagedOperation, i18n: WebServicesI18n): string {
  const { cause, target, recovery } = managedFailureDescription(operation, i18n);
  return recovery ? `${target}: ${cause} ${recovery}` : cause;
}

function managedFailureMessage(errorCode: string, i18n: WebServicesI18n): string {
  if (errorCode.startsWith('RELEASE_SOURCE_') || errorCode === 'RECOMMENDED_RELEASE_UNAVAILABLE') return releaseSourceErrorLabel(errorCode, i18n);
  const releaseReasons = new Set(['NODE_RANGE_UNSUPPORTED', 'NODE_VERSION_UNAVAILABLE', 'PLATFORM_UNAVAILABLE', 'RELEASE_IDENTITY_UNVERIFIABLE', 'RELEASE_NOT_FOUND']);
  if (releaseReasons.has(errorCode)) return i18n.t(`webServices.managed.releaseReason.${errorCode}` as EnvAppTranslationKey);
  switch (errorCode) {
    case 'HOST_EXITED_BEFORE_READY': return i18n.t('webServices.managed.exitedBeforeReady');
    case 'HEALTH_CHECK_FAILED': return i18n.t('webServices.managed.readinessFailed');
    case 'TEMPLATE_SOURCE_REVIEW_STALE': return i18n.t('webServices.sources.stale');
    case 'ADMIN_REQUIRED': return i18n.t('webServices.management.problems.adminRequired');
    case 'CURRENT_TEMPLATE_PARAMETERS_INCOMPATIBLE':
    case 'MANAGED_DATA_ANCHOR_LOCKED': return i18n.t('webServices.managed.updateSettingsConflict');
    case 'STOP_SCRIPT_FAILED':
    case 'STOP_SCRIPT_UNAVAILABLE':
    case 'UNINSTALL_SCRIPT_FAILED':
    case 'UNINSTALL_SCRIPT_UNAVAILABLE': return i18n.t('webServices.management.problems.hookFailed');
    case 'RESOURCE_PLAN_STALE':
    case 'RELEASE_CANDIDATE_CHANGED':
    case 'RELEASE_CANDIDATE_EXPIRED':
    case 'RELEASE_CANDIDATE_UNVERIFIED':
    case 'UPDATE_PLAN_EXPIRED':
    case 'UPDATE_PLAN_STALE':
    case 'NOTICE_ACKNOWLEDGEMENT_REQUIRED':
    case 'NOTICE_ACKNOWLEDGEMENT_STALE': return i18n.t('webServices.managed.updatePreparationChanged');
    case 'INSTANCE_ALREADY_EXISTS':
    case 'RESOURCE_IN_USE': return i18n.t(managementProblemKey(errorCode));
    case 'DOCKER_UNAVAILABLE': return i18n.t('webServices.managed.unavailable.docker');
    case 'COMPOSE_UNAVAILABLE': return i18n.t('webServices.managed.unavailable.compose');
    case 'OPERATION_CONFLICT': return i18n.t('webServices.managed.openUnavailableOperation');
    case 'UI_REQUEST_FAILED': return i18n.t('webServices.collection.requestFailed');
    case 'IMAGE_PULL_TIMEOUT': return i18n.t('webServices.managed.imagePullTimeout');
    case 'IMAGE_REGISTRY_UNAVAILABLE': return i18n.t('webServices.managed.imageRegistryUnavailable');
    case 'IMAGE_UNAVAILABLE': return i18n.t('webServices.managed.imageUnavailable');
    case 'IMAGE_REGISTRY_ACCESS_DENIED': return i18n.t('webServices.managed.imageRegistryAccessDenied');
    case 'IMAGE_REGISTRY_RATE_LIMITED': return i18n.t('webServices.managed.imageRegistryRateLimited');
    case 'IMAGE_PULL_STORAGE_EXHAUSTED': return i18n.t('webServices.managed.imagePullStorageExhausted');
    case 'IMAGE_PULL_FAILED': return i18n.t('webServices.managed.imagePullFailed');
    case 'CONTAINER_INSPECTION_FAILED': return i18n.t('webServices.managed.containerInspectionFailed');
    case 'CONTAINER_IDENTITY_MISSING': return i18n.t('webServices.managed.containerMissing');
    case 'CONTAINER_IDENTITY_MISMATCH': return i18n.t('webServices.managed.containerIdentityChanged');
    case 'CONTAINER_NAME_MISMATCH': return i18n.t('webServices.managed.containerNameChanged');
    case 'CONTAINER_IMAGE_MISMATCH': return i18n.t('webServices.managed.containerImageChanged');
    case 'CONTAINER_LABEL_MISMATCH': return i18n.t('webServices.managed.containerOwnershipChanged');
    case 'CONTAINER_CONFIGURATION_MISMATCH':
    case 'CONTAINER_CAPABILITY_MISMATCH':
    case 'CONTAINER_MOUNT_MISMATCH':
    case 'CONTAINER_DEVICE_MISMATCH':
    case 'CONTAINER_NETWORK_MISMATCH': return i18n.t('webServices.managed.containerConfigurationChanged');
    case 'DATA_IDENTITY_MISSING': return i18n.t('webServices.managed.dataIdentityMissing');
    case 'DATA_IDENTITY_INVALID': return i18n.t('webServices.managed.dataIdentityInvalid');
    case 'DATA_VOLUME_MISSING': return i18n.t('webServices.managed.dataVolumeMissing');
    case 'DATA_IDENTITY_MISMATCH': return i18n.t('webServices.managed.dataIdentityChanged');
    case 'DATA_IDENTITY_UNAVAILABLE': return i18n.t('webServices.managed.dataIdentityUnavailable');
    case 'DATA_VOLUME_CREATE_FAILED': return i18n.t('webServices.managed.dataVolumeCreateFailed');
    case 'WORKSPACE_CREATE_FAILED': return i18n.t('webServices.managed.workspaceCreateFailed');
    case 'WORKSPACE_MISSING': return i18n.t('webServices.managed.workspaceMissing');
    case 'WORKSPACE_UNAVAILABLE': return i18n.t('webServices.managed.workspaceUnavailable');
    case 'WORKSPACE_DELETE_FAILED': return i18n.t('webServices.managed.workspaceDeleteFailed');
    case 'WORKSPACE_DELETE_UNSAFE': return i18n.t('webServices.managed.workspaceDeleteUnsafe');
    case 'WORKSPACE_IN_USE': return i18n.t('webServices.managed.workspaceInUse');
    case 'HOST_RUNTIME_PREPARE_FAILED':
    case 'HOST_LOG_PREPARE_FAILED': return i18n.t('webServices.managed.hostRuntimePrepareFailed');
    case 'DEPENDENCY_LAYOUT_INVALID': return i18n.t('webServices.managed.dependencyLayoutInvalid');
    case 'HOST_PROCESS_IDENTITY_MISMATCH':
    case 'HOST_PROCESS_IDENTITY_UNAVAILABLE': return i18n.t('webServices.managed.hostProcessIdentityChanged');
    case 'HOST_RECOVERY_UNAVAILABLE':
    case 'HOST_RECOVERY_NOT_REQUIRED':
    case 'HOST_RECOVERY_CONFIRMATION_REQUIRED': return i18n.t('webServices.managed.managementRecoveryUnavailable');
    case 'SERVICE_ENDPOINT_UNAVAILABLE': return i18n.t('webServices.managed.endpointUnavailable');
    case 'SERVICE_OPEN_TARGET_INVALID':
    case 'HOST_OPEN_TARGET_INVALID': return i18n.t('webServices.managed.hostOpenTargetInvalid');
    case 'HOST_OPEN_HOOK_FAILED':
    case 'HOST_AFTER_START_HOOK_FAILED': return i18n.t('webServices.managed.openingRetryHint');
    case 'HOST_OPEN_TARGET_MISSING': return i18n.t('webServices.managed.hostOpenTargetMissing');
    case 'SERVICE_OPEN_TARGET_UNAVAILABLE':
    case 'HOST_OPEN_TARGET_UNAVAILABLE': return i18n.t('webServices.managed.hostOpenTargetUnavailable');
    case 'MANAGED_WEB_SERVICE_INTERNAL': return i18n.t('webServices.managed.operationFailed');
    default: return i18n.t('webServices.managed.operationFailed');
  }
}

const managedOperationActive = (operation: ManagedOperation | null | undefined) => Boolean(operation && ['submitting', 'pending', 'running', 'cancelling'].includes(operation.state));

function managedOperationActivityLabel(operation: ManagedOperation, i18n: WebServicesI18n): string {
  if (operation.observation_error) return operation.observation_error;
  const stage = ['failed', 'interrupted', 'cancelled'].includes(operation.state) ? operation.state : operation.stage;
  return operation.state === 'submitting'
    ? i18n.t('webServices.managed.operationStarting')
    : `${managedActionLabel(operation.action, i18n)} · ${managedStageLabel(stage, i18n)}`;
}

function managedOperationStages(operation: ManagedOperation, deployment: ManagedDeployment): readonly string[] {
  switch (operation.action) {
    case 'start': return ['starting', 'health_check', 'completed'];
    case 'stop': return ['stopping', 'completed'];
    case 'restart': return ['stopping', 'starting', 'health_check', 'completed'];
    case 'update': return deployment === 'host' ? ['update_preparing', 'node_runtime', 'npm_application', 'switch_release', 'starting', 'health_check', 'completed'] : ['update_preparing', 'pulling', 'stopping', 'installing', 'starting', 'health_check', 'completed'];
    case 'reconfigure': return ['reconfigure_preflight', 'removing_runtime', 'rebuilding_runtime', 'verifying_runtime', 'completed'];
    case 'uninstall': return ['stopping', 'uninstalling', 'completed'];
    default:
      return [
        'release_validation',
        'environment_check',
        deployment === 'host' ? 'downloading' : 'pulling',
        'verifying',
        'installing',
        'starting',
        'health_check',
        'completed',
      ];
  }
}

function managedOperationStep(operation: ManagedOperation, steps: readonly string[]): string | undefined {
  const stage = operation.progress_detail?.update_failure?.stage || operation.stage;
  return steps.includes(stage) ? stage : steps[operation.progress_current - 1];
}

function managedOperationStepState(operation: ManagedOperation, steps: readonly string[], index: number): 'complete' | 'active' | 'pending' | 'failed' {
  if (operation.state === 'succeeded') return 'complete';
  const failed = ['failed', 'cancelled', 'interrupted'].includes(operation.state);
  const stage = managedOperationStep(operation, steps);
  if (!stage && failed) return 'pending';
  const activeIndex = stage ? steps.indexOf(stage) : Math.max(0, Math.min(steps.length - 1, operation.progress_current - 1));
  if (index < activeIndex) return 'complete';
  if (index === activeIndex) return failed ? 'failed' : 'active';
  return 'pending';
}

function formatManagedBytes(value: number | undefined): string {
  const bytes = Math.max(0, Number(value ?? 0));
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let scaled = bytes;
  let unit = 'B';
  for (const candidate of units) {
    scaled /= 1000;
    unit = candidate;
    if (scaled < 1000) break;
  }
  return `${scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2)} ${unit}`;
}

function formatManagedElapsed(startedAt: number | undefined, updatedAt: number | undefined): string {
  if (!startedAt) return '—';
  const seconds = Math.max(0, Math.round(((updatedAt || Date.now()) - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

function managedTransferProgress(operation: ManagedOperation): Readonly<{ current: number; total: number }> {
  const transfer = operation.progress_detail?.transfer;
  if ((transfer?.total_bytes ?? 0) > 0) return { current: transfer?.downloaded_bytes ?? 0, total: transfer!.total_bytes! };
  return { current: 0, total: 0 };
}

function ManagedOperationSpinner() {
  return <span class="service-operation-spinner flex h-3.5 w-3.5 shrink-0 items-center justify-center" data-managed-operation-spinner aria-hidden="true"><Loader2 class="h-3.5 w-3.5" /></span>;
}

function ManagedOperationFailure(props: Readonly<{ operation: ManagedOperation; stage?: string; elapsed?: string }>) {
  const i18n = useI18n();
  const detail = () => props.operation.progress_detail?.update_failure;
  const description = createMemo(() => managedFailureDescription(props.operation, i18n));
  const [copyResult, setCopyResult] = createSignal<{ id: string; copied: boolean }>();
  const feedback = () => copyResult()?.id === props.operation.operation_id ? copyResult()?.copied : undefined;
  const copyLabel = () => i18n.t(feedback() ? 'webServices.managed.failureDiagnosticCopied' : 'webServices.managed.copyFailureDiagnostic');
  const copyDiagnostic = async () => {
    const op = props.operation;
    const failure = detail();
    try {
      await writeTextToClipboard(JSON.stringify({ operation_id: op.operation_id, service_id: op.service_id, error_code: op.error_code,
        stage: failure?.stage ?? props.stage, target_version: failure?.target_version, previous_version: failure?.previous_version,
        cause_code: failure?.cause_code, exit_code: failure?.exit_code, recovery: failure?.recovery, recovery_code: failure?.recovery_code }, null, 2));
      setCopyResult({ id: op.operation_id, copied: true });
    } catch { setCopyResult({ id: op.operation_id, copied: false }); }
  };
  return <div class="service-operation-result">
    <div class="service-operation-result-body" role="alert" aria-atomic="true">
      <div class="service-operation-result-context"><AlertTriangle aria-hidden="true" /><span>{managedStageLabel(props.stage ?? props.operation.state, i18n)}</span>
        <Show when={description().target}>{target => <span class="service-operation-result-version">{i18n.t('webServices.managed.selectedRelease')} <code>{target()}</code></span>}</Show>
      </div>
      <h4>{description().cause}</h4>
      <Show when={description().recovery}>{recovery => <p class="service-operation-result-recovery" data-restored={detail()?.recovery === 'restored' || undefined}>
        <Show when={detail()?.recovery === 'restored'} fallback={<Info aria-hidden="true" />}><CheckCircle aria-hidden="true" /></Show>{recovery()}
      </p>}</Show>
    </div>
    <div class="service-operation-result-tools">
      <Button type="button" size="sm" variant="outline" onClick={() => void copyDiagnostic()}>
        <Show when={feedback() === true} fallback={<Copy aria-hidden="true" />}><Check aria-hidden="true" /></Show><StableText reserve={[i18n.t('webServices.managed.copyFailureDiagnostic'), i18n.t('webServices.managed.failureDiagnosticCopied')]}>{copyLabel()}</StableText>
      </Button>
      <span role="status" classList={{ 'sr-only': feedback() !== false }}>{feedback() === undefined ? '' : i18n.t(feedback() ? 'webServices.managed.failureDiagnosticCopied' : 'webServices.managed.failureDiagnosticCopyFailedMessage')}</span>
      <Show when={props.elapsed}><span class="service-operation-elapsed" title={i18n.t('webServices.managed.operationElapsed')}><Clock aria-hidden="true" />{props.elapsed}</span></Show>
    </div>
  </div>;
}

function ManagedOperationDisclosure(props: Readonly<{
  operation: ManagedOperation;
  presentationPhase: ManagedOperationPresentationPhase;
  deployment: ManagedDeployment;
  expanded: boolean;
  canCancel: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onCancel: () => void;
  drawer?: boolean;
  detailsOnly?: boolean;
  onElement?: (element: HTMLDivElement) => void;
  onDetails?: () => void;
  releaseChange?: Readonly<{ current?: string; target: string }>;
}>) {
  const i18n = useI18n();
  let outputViewport: HTMLDivElement | undefined;
  let timeline: HTMLOListElement | undefined;
  let followOutput = true;
  const [currentTimeUnixMs, setCurrentTimeUnixMs] = createSignal(Date.now());
  const elapsedTimer = window.setInterval(() => setCurrentTimeUnixMs(Date.now()), 1_000);
  onCleanup(() => window.clearInterval(elapsedTimer));
  const transfer = () => props.operation.progress_detail?.transfer;
  const hostTransfer = () => props.deployment === 'host';
  const terminal = () => ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(props.operation.state);
  const succeeded = () => props.operation.state === 'succeeded';
  const failed = () => props.operation.state === 'failed' || props.operation.state === 'interrupted';
  const progress = () => managedTransferProgress(props.operation);
  const steps = createMemo(() => managedOperationStages(props.operation, props.deployment));
  const elapsed = () => formatManagedElapsed(
    props.operation.created_at_unix_ms ?? props.operation.progress_detail?.stage_started_at_unix_ms,
    terminal() ? props.operation.finished_at_unix_ms ?? props.operation.updated_at_unix_ms ?? props.operation.progress_detail?.updated_at_unix_ms : currentTimeUnixMs(),
  );
  const commands = () => props.operation.progress_detail?.commands ?? [];
  const currentStep = () => managedOperationStep(props.operation, steps());
  const result = () => <ManagedOperationFailure operation={props.operation} stage={currentStep()} elapsed={!props.drawer && elapsed() !== '—' ? elapsed() : undefined} />;
  const output = () => props.operation.progress_detail?.output ?? [];
  const transcript = createMemo(() => {
    const entries = new Map<string, { command?: NonNullable<NonNullable<ManagedOperation['progress_detail']>['commands']>[number]; line?: NonNullable<NonNullable<ManagedOperation['progress_detail']>['output']>[number] }>();
    const remaining = new Map(commands().map(command => [command.command_id, command]));
    // Insert each command before its first line; retain canonical output order,
    // including interleaved output from concurrent commands.
    for (const line of output()) {
      const command = remaining.get(line.command_id);
      if (command) { entries.set('command:' + command.command_id, { command }); remaining.delete(command.command_id); }
      entries.set('output:' + line.sequence, { line });
    }
    for (const command of remaining.values()) entries.set('command:' + command.command_id, { command });
    return entries;
  });
  const transcriptIDs = createMemo(() => [...transcript().keys()]);
  createEffect(on(() => [currentStep(), props.expanded] as const, () => {
    const frame = window.requestAnimationFrame(() => {
      const active = timeline?.querySelector<HTMLElement>('[aria-current="step"]');
      if (!timeline || !active || timeline.scrollWidth <= timeline.clientWidth) return;
      const rail = timeline.getBoundingClientRect(), step = active.getBoundingClientRect();
      if (step.left < rail.left || step.right > rail.right) timeline.scrollLeft += step.left - rail.left - (rail.width - step.width) / 2;
    });
    onCleanup(() => window.cancelAnimationFrame(frame));
  }));
  const lastOutputSequence = () => output()[output().length - 1]?.sequence ?? 0;
  createEffect(on(() => [props.expanded, lastOutputSequence()] as const, ([expanded]) => {
    if (!expanded || !followOutput || !outputViewport) return;
    window.requestAnimationFrame(() => {
      if (outputViewport && followOutput) outputViewport.scrollTop = outputViewport.scrollHeight;
    });
  }));
  const disclosureID = createUniqueId();
  const detailsID = () => `managed-operation-details-${disclosureID}`;
  return (
    <div
      ref={props.onElement}
      class="service-operation"
      aria-hidden={props.presentationPhase === 'exiting' || undefined}
      data-testid="managed-operation-disclosure"
      data-presentation-state={props.presentationPhase}
      data-drawer={props.drawer || undefined}
    >
      <div class="relative min-h-0 overflow-hidden border-t border-border/70 bg-muted/15">
        <Show when={!props.drawer}>
        <div class="service-operation-row" data-testid="managed-operation-header" data-failure={failed() || undefined}>
          <button type="button" class="service-operation-trigger" aria-expanded={props.expanded} aria-controls={detailsID()}
            onClick={() => props.onExpandedChange(!props.expanded)} data-testid="managed-service-operation-trigger">
            <Show when={!terminal()} fallback={<span class={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full', succeeded() ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive')} data-testid="managed-operation-terminal-icon">
              <Show when={succeeded()} fallback={<AlertTriangle class="h-3 w-3" />}><Check class="h-3 w-3" /></Show>
            </span>}>
              <ManagedOperationSpinner />
            </Show>
            <span>{managedOperationActivityLabel(props.operation, i18n)}</span>
          </button>
          <div class="service-operation-track" aria-hidden="true"><For each={steps()}>{(_, index) => <span data-state={managedOperationStepState(props.operation, steps(), index())} />}</For></div>
          <span class="service-operation-fraction">{Math.min(props.operation.progress_current, props.operation.progress_total)}/{props.operation.progress_total}</span>
          <button type="button" class="service-operation-row-details" aria-label={i18n.t('webServices.management.executionDetails')} aria-expanded={props.expanded} aria-controls={detailsID()} onClick={() => props.onExpandedChange(!props.expanded)}><ChevronRight class={cn('h-3.5 w-3.5', props.expanded && 'rotate-90')} /></button>
        </div>
        </Show>
        <Show when={props.drawer}>
          <div class="service-operation-summary" data-details={props.detailsOnly || undefined}>
            <div class="service-operation-heading" role="status">
              <span><Show when={!terminal()}><ManagedOperationSpinner /></Show>{managedOperationActivityLabel(props.operation, i18n)}</span>
              <span class="tabular-nums text-muted-foreground">{Math.min(props.operation.progress_current, props.operation.progress_total)}/{props.operation.progress_total}<Show when={props.detailsOnly}>{' · '}{elapsed()}</Show></span>
            </div>
            <Show when={props.releaseChange}>{(release) => <div class="service-operation-release"><span>{release().current || i18n.t('webServices.management.notInstalled')}</span><ArrowRight class="h-3.5 w-3.5" aria-hidden="true" /><code>{release().target}</code></div>}</Show>
            <Show when={!props.detailsOnly}><div class="service-operation-track" aria-hidden="true">
              <For each={steps()}>{(_, index) => <span data-state={managedOperationStepState(props.operation, steps(), index())} />}</For>
            </div>
            <div class="service-operation-summary-actions">
              <span class="text-muted-foreground">{i18n.t('webServices.managed.operationElapsed')}{' '}{elapsed()}</span>
              <button type="button" onClick={() => props.onDetails?.()}>
                {i18n.t('webServices.management.executionDetails')}<ChevronRight class="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
            <Show when={failed()}>{result()}</Show></Show>
          </div>
        </Show>
        <Show when={props.detailsOnly || (!props.drawer && props.expanded)}>
        <div id={detailsID()} class="service-operation-details" data-testid="managed-service-operation-details" data-failure={failed() || undefined}>
          <ol ref={timeline} class="service-operation-timeline" aria-label={managedActionLabel(props.operation.action, i18n)} {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}>
            <For each={steps()}>{(stage, index) => {
              const state = () => managedOperationStepState(props.operation, steps(), index());
              return <li data-managed-operation-step data-state={state()} aria-current={state() === 'active' || state() === 'failed' ? 'step' : undefined}>
                <span class="service-operation-step-mark" aria-hidden="true">
                  <Show when={state() === 'complete'} fallback={<Show when={state() === 'failed'} fallback={<span class="service-operation-step-dot" />}><AlertTriangle class="h-3 w-3" /></Show>}><Check class="h-3 w-3" /></Show>
                </span>
                <span>{managedStageLabel(stage, i18n)}</span>
              </li>;
            }}</For>
          </ol>
          <div class="service-operation-stage" data-testid="managed-operation-stage-detail" data-stage={props.operation.stage} data-failure={failed() || undefined}>
            <Show when={!failed()} fallback={result()}>
            <div class="service-operation-stage-title">
              <div class="service-operation-stage-identity"><span class="service-operation-live-mark" data-state={props.operation.state} aria-hidden="true" /><h4 class="service-operation-stage-heading"><StableText reserve={steps().map(stage => managedStageLabel(stage, i18n))}>{managedStageLabel(props.operation.stage, i18n)}</StableText></h4></div>
              <span class="service-operation-elapsed" title={i18n.t('webServices.managed.operationElapsed')} data-testid="managed-operation-elapsed"><Clock class="h-3 w-3" aria-hidden="true" />{elapsed()}</span>
            </div>
            </Show>
            <Show when={transfer()}>{(item) => (
              <div class="service-operation-transfer">
                <div class="service-operation-artifact"><span class="sr-only">{i18n.t(hostTransfer() ? 'webServices.managed.softwarePackage' : 'webServices.managed.containerImage')}</span><Package class="service-operation-artifact-icon" aria-hidden="true" /><code title={item().artifact_reference}>{item().artifact_reference || '—'}</code><Show when={(item().artifact_total ?? 0) > 1}><span class="service-operation-artifact-sequence">{i18n.t('webServices.managed.operationImageSequence', { current: item().artifact_index ?? 0, total: item().artifact_total ?? 0 })}</span></Show></div>
                <div class="service-operation-transfer-progress" role="group" aria-label={i18n.t('webServices.managed.operationTransferProgress')}>
                  <LinearProgress value={progress().current} max={progress().total || 100} indeterminate={progress().total === 0 && !terminal()} size="sm" />
                </div>
                <dl class="service-operation-transfer-facts">
                  <div><dt>{i18n.t('webServices.managed.operationDownloaded')}</dt><dd>{(item().total_bytes ?? 0) > 0 ? formatManagedBytes(item().downloaded_bytes) + ' / ' + formatManagedBytes(item().total_bytes) : (item().downloaded_bytes ?? 0) > 0 || item().phase === 'cached' ? formatManagedBytes(item().downloaded_bytes) : '—'}</dd></div>
                  <Show when={(item().bytes_per_second ?? 0) > 0 || (item().downloaded_bytes ?? 0) > 0 || item().phase === 'cached'}><div><dt>{i18n.t('webServices.managed.operationSpeed')}</dt><dd>{formatManagedBytes(item().bytes_per_second) + '/s'}</dd></div></Show>
                  <Show when={!hostTransfer()}><div><dt>{i18n.t('webServices.managed.operationLayers')}</dt><dd>{(item().total_layers ?? 0) > 0 ? (item().completed_layers ?? 0) + ' / ' + (item().total_layers ?? 0) : '—'}</dd></div></Show>
                </dl>
              </div>
            )}</Show>
            <Show when={!failed() || transcriptIDs().length > 0 || props.operation.progress_detail?.output_truncated}>
            <section class="service-operation-console" data-testid="managed-operation-command-output">
              <div class="service-operation-console-bar"><h5><Terminal class="h-3.5 w-3.5" aria-hidden="true" />{i18n.t('webServices.managed.operationCommandOutput')}</h5><Show when={props.operation.progress_detail?.output_truncated}><span class="service-operation-truncated">{i18n.t('webServices.managed.operationOutputTruncated')}</span></Show></div>
              <div
                {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
                ref={outputViewport}
                class="service-operation-output"
                tabindex="0"
                role="log"
                aria-label={i18n.t('webServices.managed.operationOutput')}
                data-testid="managed-operation-output"
                onScroll={() => {
                  if (!outputViewport) return;
                  followOutput = outputViewport.scrollHeight - outputViewport.scrollTop - outputViewport.clientHeight <= 24;
                }}
              >
                <For each={transcriptIDs()}>{id => {
                  const command = () => transcript().get(id)?.command;
                  const line = () => transcript().get(id)?.line;
                  return <>
                    <Show when={command()}>{item => <div class="service-operation-command" data-state={item().state}>
                      <span class="service-operation-command-prompt" aria-hidden="true">$</span><code>{item().display}</code>
                      <span class="service-operation-command-status" title={i18n.t('webServices.managed.operationCommandState.' + item().state as EnvAppTranslationKey)}>
                        <span class="sr-only">{i18n.t('webServices.managed.operationCommandState.' + item().state as EnvAppTranslationKey)}</span>
                        <Show when={item().state === 'running'} fallback={<Show when={item().state === 'succeeded'} fallback={<AlertTriangle class="h-3 w-3" aria-hidden="true" />}><Check class="h-3 w-3" aria-hidden="true" /></Show>}><ManagedOperationSpinner /></Show>
                      </span>
                    </div>}</Show>
                    <Show when={line()}>{item => <div class="service-operation-output-line" data-stream={item().stream} data-sequence={item().sequence}>
                      <span class="sr-only">{i18n.t('webServices.managed.operationStream.' + item().stream as EnvAppTranslationKey)}: </span>{item().text}
                    </div>}</Show>
                  </>;
                }}</For>
                <Show when={output().length === 0 && !failed()}><div class="service-operation-output-empty">{i18n.t('webServices.managed.operationNoOutput')}</div></Show>
              </div>
            </section>
            </Show>
          </div>
        </div>
        </Show>
      </div>
    </div>
  );
}

function managedDeploymentLabel(deployment: ManagedDeployment, i18n: WebServicesI18n): string {
  switch (deployment) {
    case 'host': return i18n.t('webServices.managed.hostDeployment');
    case 'compose': return i18n.t('webServices.managed.composeDeployment');
    default: return i18n.t('webServices.managed.containerDeployment');
  }
}

function managedTemplateKind(template: ManagedCatalogTemplate): ServiceTemplateKind {
  if (template.deployment === 'host') return 'host';
  if (template.deployment === 'compose' || template.container_mode === 'compose') return 'compose';
  return 'container';
}

function managedLocalization(
  localizations: Readonly<Record<string, ManagedTemplateLocalization>> | undefined,
  locale: string,
  defaultLocale = 'en-US',
): ManagedTemplateLocalization | undefined {
  return localizations?.[locale] ?? localizations?.[locale.split('-')[0]] ?? localizations?.[defaultLocale];
}

function managedTemplateLocalizedIdentity(template: ManagedCatalogTemplate, i18n: WebServicesI18n): Readonly<{ name: string; description: string }> {
  const localized = managedLocalization(template.localizations, i18n.locale(), template.default_locale);
  return { name: localized?.name || template.name, description: localized?.description || template.description };
}

function managedServiceLocalizedIdentity(service: ManagedService, i18n: WebServicesI18n): Readonly<{ name: string; description: string }> {
  const localized = managedLocalization(service.localizations, i18n.locale(), service.default_locale);
  return { name: localized?.name || service.name || service.template_id, description: localized?.description || service.description || '' };
}

function localizedManagedNotices(
  notices: readonly ManagedTemplateNotice[] | undefined,
  localizations: Readonly<Record<string, ManagedTemplateLocalization>> | undefined,
  locale: string,
  defaultLocale = 'en-US',
): ManagedTemplateNotice[] {
  const localized = managedLocalization(localizations, locale, defaultLocale)?.notices ?? {};
  return (notices ?? []).map((notice) => ({ ...notice, title: localized[notice.id]?.title, description: localized[notice.id]?.description }));
}

function acceptedNoticeRevisions(notices: readonly ManagedTemplateNotice[] | undefined, accepted: Readonly<Record<string, boolean>>): Record<string, number> {
  return Object.fromEntries((notices ?? []).filter((notice) => accepted[notice.id]).map((notice) => [notice.id, notice.revision]));
}

function requiredNoticesAccepted(notices: readonly ManagedTemplateNotice[] | undefined, accepted: Readonly<Record<string, boolean>>): boolean {
  return (notices ?? []).every((notice) => !notice.acknowledgement_required || accepted[notice.id]);
}

export function ManagedTemplateNotices(props: {
  notices: readonly ManagedTemplateNotice[];
  accepted: Readonly<Record<string, boolean>>;
  disabled: boolean;
  onAcceptedChange: (noticeID: string, accepted: boolean) => void;
  presentation?: 'card' | 'inline';
}) {
  const i18n = useI18n();
  return (
    <div class={props.presentation === 'inline' ? 'space-y-4' : 'space-y-2'} data-testid="managed-template-notices">
      <For each={props.notices}>{(notice) => {
        return (
          <div class={cn('text-xs', props.presentation === 'inline' ? 'managed-release-inline-notice' : 'rounded-lg border p-3', props.presentation !== 'inline' && (notice.severity === 'warning' ? 'border-warning/30 bg-warning/[0.07]' : 'border-border bg-muted/25'))} data-notice-id={notice.id}>
            <div class="flex items-start gap-2.5">
              <span class={cn('mt-0.5 flex shrink-0 items-center justify-center', props.presentation === 'inline' ? 'h-4 w-4 text-muted-foreground' : 'h-6 w-6 rounded-md', props.presentation !== 'inline' && (notice.severity === 'warning' ? 'bg-warning/15 text-warning' : 'bg-primary/10 text-primary'))} aria-hidden="true">
                <Show when={notice.severity === 'warning'} fallback={<ShieldCheck class="h-3.5 w-3.5" />}><AlertTriangle class="h-3.5 w-3.5" /></Show>
              </span>
              <div class="min-w-0 flex-1">
                <div class="font-medium text-foreground">{notice.title || notice.id}</div>
                <p class="mt-1 leading-5 text-muted-foreground">{notice.description || '—'}</p>
                <Show when={notice.acknowledgement_required}>
                  <div class={props.presentation === 'inline' ? 'mt-2 flex items-start' : 'mt-3 flex items-start border-t border-warning/20 pt-3'}>
                    <Checkbox
                      checked={Boolean(props.accepted[notice.id])}
                      onChange={(checked) => props.onAcceptedChange(notice.id, Boolean(checked))}
                      label={i18n.t('webServices.managed.noticeAcceptance')}
                      size="sm"
                      disabled={props.disabled}
                    />
                  </div>
                </Show>
              </div>
            </div>
          </div>
        );
      }}</For>
    </div>
  );
}

type ManagedReleaseDefaultKind = 'redeven' | 'template';

type ManagedReleaseRequestPhase = 'idle' | 'initial' | 'refresh' | 'load_more' | 'lookup' | 'verification_queued' | 'verification';

function releaseRiskHintIDs(candidate: ManagedReleaseCandidate | undefined, defaultKind: ManagedReleaseDefaultKind = 'redeven'): string[] {
	if (!candidate) return [];
	return [
		...(candidate.source_kind === 'npm' ? ['npm_lifecycle_scripts'] : []),
		...(!candidate.is_recommended && defaultKind === 'redeven' ? ['non_recommended_release'] : []),
		...(candidate.channel === 'preview' ? ['preview_release'] : []),
		...(candidate.deprecated ? ['deprecated_release'] : []),
		...(candidate.relation === 'older' ? ['downgrade'] : []),
		...(candidate.relation === 'unknown' && !candidate.is_current ? ['version_order_unknown'] : []),
		...(candidate.tag_moved ? ['tag_digest_moved'] : []),
	];
}

function releaseRiskHintLabel(id: string, i18n: WebServicesI18n): string {
	return i18n.t(`webServices.managed.releaseRisk.${id}` as EnvAppTranslationKey);
}

function ManagedReleaseRiskHints(props: Readonly<{ riskIDs: ReadonlyArray<string>; quiet?: boolean }>): JSX.Element {
	const i18n = useI18n();
	return (
		<Show when={props.riskIDs.length > 0}>
			<ul class={cn("space-y-1.5 text-[11px] leading-5 text-muted-foreground", props.quiet && "list-disc pl-4")} data-testid="managed-release-risk-hints">
				<For each={props.riskIDs}>{(risk) => (
					<li class={props.quiet ? 'pl-0.5' : 'flex items-start gap-1.5'}>
						<Show when={!props.quiet}><AlertTriangle class="mt-1 h-3 w-3 shrink-0 text-warning" aria-hidden="true" /></Show>
						<span>{releaseRiskHintLabel(risk, i18n)}</span>
					</li>
				)}</For>
			</ul>
		</Show>
	);
}

function releaseTrustLabel(trust: string, i18n: WebServicesI18n): string {
	const known = new Set(['catalog_reviewed_source', 'upstream_registry', 'user_configured_registry', 'registry_verified']);
	return i18n.t(`webServices.managed.releaseTrust.${known.has(trust) ? trust : 'registry'}` as EnvAppTranslationKey);
}

function releaseReasonLabel(candidate: ManagedReleaseCandidate, i18n: WebServicesI18n): string {
	const known = new Set(['NODE_RANGE_UNSUPPORTED', 'NODE_VERSION_UNAVAILABLE', 'PLATFORM_UNAVAILABLE', 'RELEASE_IDENTITY_UNVERIFIABLE', 'RELEASE_DEPRECATED', 'RELEASE_NOT_FOUND', 'RECOMMENDED_TAG_UNAVAILABLE_DIGEST_VERIFIED']);
	if (candidate.reason_code && known.has(candidate.reason_code)) {
		return i18n.t(`webServices.managed.releaseReason.${candidate.reason_code}` as EnvAppTranslationKey);
	}
	return i18n.t('webServices.managed.releaseReason.unavailable');
}

function releaseSourceErrorLabel(error: unknown, i18n: WebServicesI18n): string {
	const code = typeof error === 'string' ? error : error instanceof LocalApiError ? error.code : '';
	if (code === 'RELEASE_NOT_FOUND') return i18n.t('webServices.managed.releaseReason.RELEASE_NOT_FOUND');
	if (code === 'RELEASE_LOOKUP_LIMIT') return i18n.t('webServices.managed.releaseLookupLimit');
	const known = new Set([
		'RELEASE_SOURCE_AUTH_UNAVAILABLE',
		'RELEASE_SOURCE_AUTH_REQUIRED',
		'RELEASE_SOURCE_NOT_FOUND',
		'RELEASE_SOURCE_RATE_LIMITED',
		'RELEASE_SOURCE_TIMEOUT',
		'RELEASE_SOURCE_NETWORK_UNAVAILABLE',
		'RELEASE_SOURCE_RESPONSE_INVALID',
		'RELEASE_SOURCE_UNAVAILABLE',
		'RECOMMENDED_RELEASE_UNAVAILABLE',
	]);
	return i18n.t(`webServices.managed.releaseSourceError.${known.has(code) ? code : 'unavailable'}` as EnvAppTranslationKey);
}

function releaseIdentityLabel(identity: ManagedReleaseIdentity): string {
	return identity.version || identity.tag || identity.digest || identity.integrity || '—';
}

export function ManagedReleaseCandidates(props: Readonly<{
  onRefresh?: () => void;
	result: ManagedReleaseCandidateResult | null;
	loading: boolean;
	requestPhase?: ManagedReleaseRequestPhase;
	queuedVerificationCount?: number;
	verificationCount?: number;
	error: string;
	query: string;
	filter: 'all' | 'stable' | 'preview';
	selectedID: string;
	onQueryChange: (value: string) => void;
	onFilterChange: (value: 'all' | 'stable' | 'preview') => void;
	onSelect: (candidateID: string) => void;
	onVerify?: (candidateID: string) => void;
	onVisible?: (candidateIDs: string[]) => void;
	onLoadMore?: () => void;
	onLookup?: (tag: string) => void;
	checkingVerificationIDs?: ReadonlyArray<string>;
	queuedVerificationIDs?: ReadonlyArray<string>;
	renderSelectedContent?: () => JSX.Element;
  compact?: boolean;
  disabled?: boolean;
	showRiskHints?: boolean;
	defaultKind?: ManagedReleaseDefaultKind;
}>): JSX.Element {
	const i18n = useI18n();
	let scrollViewport: HTMLDivElement | undefined;
	let detailViewport: HTMLDivElement | undefined;
	let viewportFrame: number | undefined;
	const candidates = createMemo(() => (props.result?.candidates ?? []).filter((candidate) => {
		if (props.filter !== 'all' && candidate.channel !== props.filter) return false;
		const query = props.query.trim().toLowerCase();
		return !query || `${candidate.version ?? ''} ${candidate.tag ?? ''} ${candidate.source} ${candidate.registry ?? ''}`.toLowerCase().includes(query);
	}));
	const selected = createMemo(() => props.result?.candidates.find((candidate) => candidate.candidate_id === props.selectedID));
	const canLookup = () => Boolean(props.onLookup && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/u.test(props.query.trim()) && !props.result?.candidates.some(candidate => candidate.tag === props.query.trim()));
	const lookup = () => { if (canLookup() && !props.loading && !props.disabled) props.onLookup?.(props.query.trim()); };
  const selectedVisible = createMemo(() => candidates().some((candidate) => candidate.candidate_id === props.selectedID));
	const checkingVerificationIDs = createMemo(() => new Set(props.checkingVerificationIDs ?? []));
	const queuedVerificationIDs = createMemo(() => new Set(props.queuedVerificationIDs ?? []));
	const requestPhase = createMemo<ManagedReleaseRequestPhase>(() => props.requestPhase ?? (props.loading ? 'initial' : 'idle'));
	const statusText = createMemo(() => {
		if (props.error) return props.error;
		const loadedCount = props.result?.loaded_count ?? 0;
		const selectedCandidate = selected();
		const selectedLabel = selectedCandidate?.version || selectedCandidate?.tag || '';
		switch (requestPhase()) {
			case 'initial': return i18n.t('webServices.managed.releaseLoadingInitial', { count: loadedCount });
			case 'refresh': return i18n.t('webServices.managed.releaseRefreshing');
			case 'lookup': return i18n.t('webServices.managed.releaseLookupProgress');
			case 'load_more': return i18n.t('webServices.managed.releaseLoadingMore', { count: loadedCount });
			case 'verification_queued': return selectedCandidate?.verification_status === 'pending' && queuedVerificationIDs().has(selectedCandidate.candidate_id)
				? i18n.t('webServices.managed.releaseSelectedVerificationQueued', { version: selectedLabel })
				: i18n.t('webServices.managed.releaseVerificationQueued', { count: props.queuedVerificationCount ?? 0 });
			case 'verification': return selectedCandidate?.verification_status === 'pending' && checkingVerificationIDs().has(selectedCandidate.candidate_id)
				? i18n.t('webServices.managed.releaseSelectedVerificationProgress', { version: selectedLabel })
				: i18n.t('webServices.managed.releaseVerificationProgress', { count: props.verificationCount ?? 0 });
			default:
				if (props.result?.has_more) return i18n.t('webServices.managed.releaseLoadMoreHint', { count: loadedCount });
				if (props.result?.catalog_status === 'partial') return i18n.t('webServices.managed.releasePartial', { count: loadedCount });
				if (props.result) return i18n.t('webServices.managed.releaseLoadedSummary', { count: loadedCount });
				return '';
		}
	});
	const statusBusy = createMemo(() => requestPhase() !== 'idle' && !props.error);
	const versionLabel = (candidate: ManagedReleaseCandidate): EnvAppTranslationKey | undefined => {
		if (candidate.is_current) return 'webServices.managed.releaseBadge.current';
		if (candidate.verification_status === 'pending') return;
		const verified = candidate.verification_status === 'verified' && candidate.selectable;
		const recommendation = verified && candidate.is_recommended && candidate.recommendation_status === 'available';
		if (props.compact) {
			if (props.result?.check_status === 'fresh' && !props.result.recommendation_unchecked && recommendation && candidate.relation === 'newer' && candidate.channel === 'stable') return 'webServices.managed.updateAvailable';
		} else if (recommendation && props.defaultKind !== 'template') return 'webServices.managed.releaseBadge.recommended';
		const latest = verified && props.result?.catalog_status === 'complete' && (!props.compact || (props.result.check_status === 'fresh' && candidate.relation === 'newer'));
		if (latest && candidate.is_latest_stable) return 'webServices.managed.releaseBadge.latestStable';
		if (latest && candidate.is_latest_preview) return 'webServices.managed.releaseBadge.latestPreview';
		return `webServices.managed.releaseChannel.${candidate.channel}`;
	};
	const scanViewport = () => {
		viewportFrame = undefined;
		if (!scrollViewport || scrollViewport.clientHeight <= 0 || props.loading) return;
		const viewportBounds = scrollViewport.getBoundingClientRect();
		const visible = Array.from(scrollViewport.querySelectorAll<HTMLButtonElement>('button[data-release-id][data-verification-status="pending"]'))
			.filter((candidate) => {
				const bounds = candidate.getBoundingClientRect();
				return bounds.bottom >= viewportBounds.top - 64 && bounds.top <= viewportBounds.bottom + 64;
			})
			.slice(0, 20)
			.map((candidate) => candidate.dataset.releaseId ?? '')
			.filter(Boolean);
		if (visible.length > 0) props.onVisible?.(visible);
		if (!props.query.trim() && props.result?.has_more && scrollViewport.scrollHeight-scrollViewport.scrollTop-scrollViewport.clientHeight <= 192) {
			props.onLoadMore?.();
		}
	};
	const scheduleViewportScan = () => {
		if (viewportFrame !== undefined || typeof window === 'undefined') return;
		viewportFrame = window.requestAnimationFrame(scanViewport);
	};
	createEffect(() => {
		const result = props.result;
		const loading = props.loading;
		candidates();
		if (result || !loading) scheduleViewportScan();
	});
	onCleanup(() => {
		if (viewportFrame !== undefined) window.cancelAnimationFrame(viewportFrame);
	});
	return (
		<div class="managed-release-browser flex h-full min-h-0 flex-col gap-3" data-testid="managed-release-candidates" data-compact={props.compact || undefined}>
      <Show when={!props.compact && props.result?.current_release?.kind !== 'none' && props.result?.current_release}>{(identity) => (
        <details class="managed-release-current">
          <summary><span>{i18n.t('webServices.managed.currentRelease')}</span><code>{releaseIdentityLabel(identity())}</code><ChevronDown class="h-3.5 w-3.5 shrink-0" aria-hidden="true" /></summary>
          <code class="block break-all pt-2">{identity().integrity || identity().digest}</code>
        </details>
      )}</Show>
			<Show when={props.result?.last_error_code}>{(code) => <div class="shrink-0 rounded-lg border border-warning/30 bg-warning/[0.06] p-3 text-xs text-warning"><div>{releaseSourceErrorLabel(code(), i18n)}</div><div class="mt-1 text-[10px] text-muted-foreground">{i18n.t('webServices.managed.releaseCheckStale')}</div></div>}</Show>
			<div class="managed-release-browser-toolbar flex shrink-0 flex-wrap gap-2">
				<div class="min-w-48 flex-1"><Input leftIcon={<Search class="size-4" aria-hidden="true" />} value={props.query} onInput={(event) => props.onQueryChange(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.isComposing && canLookup()) { event.preventDefault(); lookup(); } }} placeholder={i18n.t('webServices.managed.releaseSearch')} aria-label={i18n.t('webServices.managed.releaseSearch')} class="w-full" /></div>
        <SegmentedControl
          value={props.filter}
          onChange={(value) => props.onFilterChange(value as 'all' | 'stable' | 'preview')}
          aria-label={i18n.t('webServices.managed.releaseFilterLabel')}
          options={(['all', 'stable', 'preview'] as const).map((value) => ({ value, label: i18n.t('webServices.managed.releaseFilter.' + value as EnvAppTranslationKey) }))}
        />
        <Show when={props.onRefresh}><Button size="sm" variant="ghost" class="ml-auto" onClick={() => props.onRefresh?.()} disabled={props.loading || props.disabled} title={i18n.t('common.actions.refresh')} aria-label={i18n.t('common.actions.refresh')}><Refresh class="size-4" /></Button></Show>
			</div>
      <div class="managed-release-workspace" data-split="true">
      <div class="managed-release-list-pane">
      <div class="flex min-h-7 items-center justify-between gap-1"><h3 class="managed-release-list-heading flex-1 gap-2">{i18n.t('webServices.managed.releaseListLabel')}<span class="tabular-nums">{i18n.formatNumber(candidates().length)}</span></h3>
        <Show when={canLookup()}><Button type="button" size="xs" variant="ghost" disabled={props.loading || props.disabled} onClick={lookup}><Search class="size-3" aria-hidden="true" />{i18n.t('webServices.managed.releaseLookup')}</Button></Show></div>
			<div class="flex min-h-0 flex-1 flex-col gap-2">
				<Show when={props.result} fallback={<div class={cn('flex min-h-0 flex-1 items-center justify-center rounded-lg border p-3 text-[length:var(--floe-type-body)]', props.error ? 'border-destructive/30 bg-destructive/[0.06] text-destructive' : 'text-muted-foreground')}>{props.error || i18n.t('common.status.loading')}</div>}>
					<div
						{...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
						ref={(element) => { scrollViewport = element; scheduleViewportScan(); }}
						class="managed-release-candidate-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border [overflow-anchor:none] [scrollbar-gutter:stable] [-webkit-overflow-scrolling:touch] [touch-action:pan-y_pinch-zoom]"
						data-testid="managed-release-candidate-scroll"
						tabindex="0"
						onScroll={scheduleViewportScan}
						onWheel={(event) => {
							if (!scrollViewport || event.deltaY === 0) return;
							event.preventDefault();
							event.stopPropagation();
							scrollViewport.scrollTop = Math.max(0, Math.min(scrollViewport.scrollHeight - scrollViewport.clientHeight, scrollViewport.scrollTop + event.deltaY));
						}}
					>
            <div class="managed-release-options" role="radiogroup" aria-label={i18n.t('webServices.managed.releaseListLabel')} onKeyDown={(event) => {
              if (!(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'radio' || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
              const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)'));
              if (!items.length) return;
              event.preventDefault();
              const index = items.indexOf(event.target as HTMLButtonElement);
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
              items[next]?.focus(); items[next]?.click();
            }}>
						<For each={candidates()} fallback={<div class="py-8 text-center text-[length:var(--floe-type-body)] text-muted-foreground">{i18n.t('webServices.managed.noReleaseMatches')}</div>}>{(candidate) => {
			const isSelected = () => props.selectedID === candidate.candidate_id;
			const isChecking = () => checkingVerificationIDs().has(candidate.candidate_id);
			const isQueued = () => queuedVerificationIDs().has(candidate.candidate_id);
      return <div class={cn('managed-release-option', isSelected() && 'managed-release-option-selected')}><button type="button" role="radio" class={cn('managed-release-compact-row w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', candidate.verification_status === 'unavailable' && 'cursor-not-allowed opacity-65')} disabled={props.disabled || candidate.verification_status === 'unavailable'} tabindex={isSelected() || (!selectedVisible() && candidate === candidates()[0]) ? 0 : -1} aria-checked={isSelected()} aria-busy={isChecking() || isQueued() || undefined} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
								event.stopPropagation();
								if (!isSelected() && detailViewport) detailViewport.scrollTop = 0;
								props.onSelect(candidate.candidate_id);
								if (candidate.verification_status === 'pending') props.onVerify?.(candidate.candidate_id);
							}} data-release-id={candidate.candidate_id} data-verification-status={candidate.verification_status}>
                <span class="managed-release-version-label" title={candidate.version || candidate.tag} data-testid="managed-release-version-label">{candidate.version || candidate.tag}</span>
                <Show when={isSelected()}><Check class="managed-release-selection-mark" aria-hidden="true" /></Show>
                <div class="managed-release-verification">
                  <Show when={candidate.verification_status === 'pending'}><span>{i18n.t('webServices.managed.releaseVerification.' + (isChecking() ? 'active' : isQueued() ? 'queued' : 'pending') as EnvAppTranslationKey)}</span></Show>
                  <Show when={versionLabel(candidate)}>{label => <span classList={{ 'text-success': candidate.is_current }}>{i18n.t(label())}</span>}</Show>
                  <Show when={!props.compact && candidate.recommendation_status === 'unavailable'}><span class="text-warning">{i18n.t('webServices.managed.releaseBadge.recommendedUnavailable')}</span></Show>
                  <Show when={candidate.deprecated}><span class="text-warning">{i18n.t('webServices.managed.deprecated')}</span></Show>
                </div>
                <Show when={candidate.tag_moved || candidate.verification_status === 'unavailable' || candidate.reason_code}>
                  <p class="text-[11px] leading-4 text-warning">{[candidate.tag_moved ? i18n.t('webServices.managed.releaseTagMoved') : '', candidate.verification_status === 'unavailable' || candidate.reason_code ? releaseReasonLabel(candidate, i18n) : ''].filter(Boolean).join(' · ')}</p>
                </Show>
							</button>

              </div>;
						}}</For>
            </div>

					</div>
				</Show>

			</div>
      </div>
        <div {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS} ref={detailViewport} role="region" aria-label={i18n.t('webServices.managed.targetRelease')} class="managed-release-plan-pane" data-testid="managed-release-plan-pane" tabindex="0">
          <Show when={selected()} fallback={<p class="managed-release-plan-placeholder"><Package class="size-6" aria-hidden="true" />{i18n.t(props.compact ? 'webServices.managed.chooseUpdateVersion' : 'webServices.managed.chooseVersion')}</p>}>
            {(candidate) => <>
              <Show when={candidate().candidate_id} keyed>{(id) => <div class="managed-release-plan-heading" data-candidate-id={id}>
                <span class="text-xs text-muted-foreground">{i18n.t('webServices.managed.targetRelease')}</span>
                <h3>{candidate().version || candidate().tag}</h3>
                <div class="managed-release-detail-badges">
                  <Tag size="sm" tone="soft" variant={candidate().channel === 'preview' ? 'warning' : 'neutral'}>{i18n.t('webServices.managed.releaseChannel.' + candidate().channel as EnvAppTranslationKey)}</Tag>
                  <Show when={candidate().digest_verified}><Tag size="sm" tone="soft" variant="success">{i18n.t('webServices.managed.releaseBadge.verifiedDigest')}</Tag></Show>
                </div>
              </div>}</Show>
              <Show when={props.renderSelectedContent} fallback={<Show when={props.compact || candidate().verification_status !== 'verified'}><p class="managed-release-selection-note">{candidate().is_current || candidate().relation === 'same' ? i18n.t('webServices.managed.updateNotRequired') : candidate().verification_status === 'unavailable' ? releaseReasonLabel(candidate(), i18n) : i18n.t('webServices.managed.verifyingUpdate')}</p></Show>}>
                {props.renderSelectedContent?.()}
              </Show>
              <section class="managed-release-provenance" aria-label={i18n.t('webServices.managed.releaseDetails')}>
                <div class="managed-release-trust"><ShieldCheck class="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{releaseTrustLabel(candidate().trust, i18n)}</span></div>
                <dl class="managed-release-identity-facts">
                  <div><dt>{i18n.t('webServices.managed.releaseSource')}</dt><dd><code>{candidate().source}</code><Show when={candidate().registry}><span class="managed-release-registry">{candidate().registry}</span></Show></dd></div>
                  <div><dt>{i18n.t('webServices.managed.releasePlatform')}</dt><dd>{candidate().platform || i18n.t('webServices.managed.platformAny')}</dd></div>
                </dl>
                <Show when={candidate().published_at_unix_ms}>{(published) => <p class="managed-release-published">{i18n.t('webServices.managed.releasePublishedAt', { date: i18n.formatDateTime(published(), { dateStyle: 'medium' }) })}</p>}</Show>
                <details class="managed-release-artifact-details">
                  <summary>{i18n.t('webServices.managed.releaseExactIdentity')}<ChevronDown class="h-3.5 w-3.5" aria-hidden="true" /></summary>
                  <dl class="managed-release-identity-facts">
                    <div><dt>{i18n.t('webServices.managed.releaseExactIdentity')}</dt><dd><code>{candidate().integrity || candidate().digest || i18n.t('webServices.managed.releaseVerification.pending')}</code></dd></div>
                    <Show when={props.result?.checked_at_unix_ms}>{(checked) => <div><dt>{i18n.t('webServices.managed.releaseCheckedAt')}</dt><dd>{i18n.formatDateTime(checked(), { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>}</Show>
                  </dl>
                </details>
              </section>
              <Show when={props.showRiskHints}><ManagedReleaseRiskHints riskIDs={releaseRiskHintIDs(candidate(), props.defaultKind)} /></Show>
            </>}
          </Show>
        </div>
      </div>
				<div class="managed-release-list-status" data-loading={statusBusy()} data-error={Boolean(props.error)} data-phase={requestPhase()} data-testid="managed-release-more-sentinel" role="status" aria-live="polite" aria-busy={statusBusy() || undefined}>
					<Show when={statusBusy()}>
						<span class="managed-release-list-status__spinner" data-testid="managed-release-loading-spinner" aria-hidden="true" />
					</Show>
					<span class="managed-release-list-status__message min-w-0 text-xs leading-5" title={statusText()}>{statusText()}</span>

				</div>
		</div>
	);
}

function managedServicePresentation(service: ManagedService, i18n: WebServicesI18n): ServiceTemplatePresentation {
  const identity = managedServiceLocalizedIdentity(service, i18n);
  const kind = service.deployment === 'host'
    ? 'host'
    : service.deployment === 'compose'
      ? 'compose'
      : 'container';
  return {
    id: service.template_id,
    name: identity.name,
    description: identity.description,
    source: service.template_source || 'custom',
    kind,
    icon: service.icon,
    deploymentLabel: managedDeploymentLabel(service.deployment, i18n),
    defaultReleaseLabel: service.release_status.current_release ? releaseIdentityLabel(service.release_status.current_release) : undefined,
    revision: 0,
    developerPreview: false,
    available: true,
    installed: true,
    duplicateable: false,
    editable: false,
  };
}

function managedActionUnavailableReason(capability: ManagedActionCapability, i18n: WebServicesI18n): string {
  if (capability.available) return '';
  const known = new Set(['OPERATION_ACTIVE', 'SERVICE_STATE_UNAVAILABLE', 'NO_RETRYABLE_FAILURE', 'RESELECT_RELEASE_REQUIRED', 'REFLIGHT_REQUIRED', 'RUNTIME_BINDING_INVALID', 'RUNTIME_UNAVAILABLE']);
  const code = capability.reason_code && known.has(capability.reason_code) ? capability.reason_code : 'SERVICE_STATE_UNAVAILABLE';
  return i18n.t(`webServices.managed.actionUnavailable.${code}` as EnvAppTranslationKey);
}

export function ManagedServiceRow(props: { service: ManagedService; selected?: boolean; operation?: ManagedOperation | null; operationPhase?: ManagedOperationPresentationPhase; operationExpanded: boolean; busy: boolean; busyText?: string; canOpen: boolean; openUnavailableReason?: string; canManage: boolean; onOpen: () => void; onOpenTemporary?: () => void; onOpenResource: (resource: ManagedContainerResource) => void; onAction: (action: ManagedAction) => void; onOperationExpandedChange: (operationID: string, expanded: boolean) => void; onCancelOperation?: () => void; onDiagnosticCopyFailure?: (message: string) => void; onSettings?: () => void; onRestoreManagement?: () => void; onVersions?: () => void; onLogs: () => void; onUninstall: () => void; onInspect?: () => void }) {
  const i18n = useI18n();
  const presentation = () => managedServicePresentation(props.service, i18n);
  const operation = () => props.operation ?? null;
  let operationElement: HTMLDivElement | undefined;
  const operationPresence = createFloatingPresence({
    open: () => props.operationExpanded && Boolean(operation()),
    element: () => operationElement,
  });
  const activeOperation = () => managedOperationActive(props.operation) ? props.operation ?? null : null;
  const statusLabel = createMemo(() => {
    const current = activeOperation();
    if (!current) return i18n.t(managementStatusKey(props.service.status ?? props.service.observed_state));
    if (current.observation_error) return current.observation_error;
    return current.state === 'submitting' ? i18n.t('webServices.managed.operationStarting') : managedStageLabel(current.stage, i18n);
  });
  const busy = () => props.busy || managedOperationActive(props.operation);
  const actionCapability = (action: ManagedAction): ManagedActionCapability => props.service.actions?.[action] ?? { available: false, reason_code: 'SERVICE_STATE_UNAVAILABLE' };
  const primaryAction = (): string => props.service.primary_action ?? 'inspect';
  const primaryFullLabel = () => primaryAction() === 'start' ? i18n.t('webServices.managed.start') : primaryAction() === 'stop' ? i18n.t('webServices.managed.stop') : primaryAction() === 'recover' ? i18n.t('webServices.management.actions.recover') : i18n.t('webServices.management.title');
  const archived = () => Boolean(props.service.management_state && props.service.management_state !== 'active');
  const primaryLabel = () => archived()
    ? i18n.t(props.service.management_state === 'detached' ? 'webServices.collection.restore' : 'webServices.collection.viewData')
    : primaryAction() === 'start' || primaryAction() === 'stop' ? primaryFullLabel()
    : i18n.t(primaryAction() === 'recover' ? 'webServices.collection.recover' : 'webServices.collection.review');
  const notices = createMemo(() => {
    const messages: string[] = [];
    if (props.service.status === 'uninstall_pending') messages.push(i18n.t('webServices.management.problems.cleanupBlocked'));
    else if (props.service.problem_code) messages.push(i18n.t(managementProblemKey(props.service.problem_code)));
    else if (props.service.opening?.state === 'error' && props.service.opening.error_code) messages.push(managedFailureMessage(props.service.opening.error_code, i18n));
    if (props.service.pending_changes) messages.push(i18n.t('webServices.managed.pendingChanges'));
    return [...new Set(messages)];
  });
  const operationFailed = () => operation()?.action !== 'update' && (operation()?.state === 'failed' || operation()?.state === 'interrupted');
  const primaryCapability = (): ManagedActionCapability => primaryAction() === 'inspect' || primaryAction() === 'recover' ? props.service.actions?.inspect ?? { available: true } : actionCapability(primaryAction() as ManagedAction);
  const openAvailable = () => !activeOperation() && Boolean(props.service.actions?.open?.available) && props.canOpen;
  const startIsPrimary = () => !archived() && !openAvailable() && primaryAction() === 'start' && primaryCapability().available && props.canManage;
  const executePrimary = () => { const action = primaryAction(); if (action === 'start' || action === 'stop') props.onAction(action); else props.onInspect?.(); };
  const actionLabel = (action: ManagedAction): string => {
    const label = action === 'restart' ? i18n.t(props.service.pending_changes ? 'webServices.managed.applyAndRestart' : 'webServices.managed.restart') : i18n.t('webServices.managed.retry');
    const reason = managedActionUnavailableReason(actionCapability(action), i18n);
    return reason ? `${label} — ${reason}` : label;
  };
  const moreItems = (): DropdownItem[] => [
 { id: 'inspect', label: i18n.t('webServices.management.title') },
    ...(props.service.actions?.restore_management?.available ? [{ id: 'restore-management', label: i18n.t('webServices.managed.restoreManagement'), disabled: busy() || !props.canManage }] : []),
    ...(props.service.container_resources ?? []).map((resource) => ({
      id: `resource:${resource.kind}`,
      label: resource.kind === 'image'
        ? i18n.t('containers.views.images')
        : resource.kind === 'compose_project'
          ? i18n.t('containers.views.compose-projects')
          : i18n.t('containers.views.containers'),
    })),
		...(props.service.release_status.current_release?.kind === 'npm' || props.service.release_status.current_release?.kind === 'oci' ? [{
			id: 'versions',
			label: i18n.t('webServices.managed.versions'),
			disabled: busy() || !props.canManage,
		}] : []),
    ...(props.onOpenTemporary && openAvailable() ? [{ id: 'temporary', label: i18n.t('webServices.actions.openTemporary'), disabled: busy() }] : []),
    ...(props.onSettings ? [{
      id: 'settings',
      label: i18n.t('common.actions.settings'),
      disabled: busy() || !props.canManage,
    }] : []),
    ...(!archived() ? [{
      id: 'restart',
      label: actionLabel('restart'),
      disabled: busy() || !props.canManage || !actionCapability('restart').available,
    }] : []),
    {
      id: 'logs',
      label: i18n.t('webServices.managed.logs'),
      disabled: false,
    },
    {
      id: 'uninstall',
      label: i18n.t(props.service.management_state === 'uninstalled' ? 'webServices.management.cleanupRetained' : 'webServices.managed.uninstall'),
      disabled: busy() || !props.canManage || props.service.actions?.uninstall?.available === false,
    },
  ];
  const selectMoreItem = (id: string) => {
    if (id === 'temporary') { props.onOpenTemporary?.(); return; }
    if (id === 'inspect') { props.onInspect?.(); return; }
    if (id === 'restore-management') { props.onRestoreManagement?.(); return; }
    if (id.startsWith('resource:')) {
      const resource = props.service.container_resources?.find((item) => `resource:${item.kind}` === id);
      if (resource) props.onOpenResource(resource);
    }
		else if (id === 'versions') props.onVersions?.();
    else if (id === 'settings') props.onSettings?.();
    else if (id === 'restart' || id === 'retry') props.onAction(id);
    else if (id === 'logs') props.onLogs();
    else if (id === 'uninstall') props.onUninstall();
  };
  return (
    <div ref={createFlowerContextTarget(() => managedServiceFlowerContext(props.service))} class="web-service-managed" data-selected={props.selected || undefined}
      data-testid="managed-service-row"
      data-managed-service-id={props.service.service_id}
    >
      <div class={serviceRowGridClass}>
        <div class="web-service-identity"><ServiceTemplateIdentity template={presentation()} compact metadata={
          <div class="web-service-metadata" data-testid="managed-service-secondary">
            <span>{presentation().deploymentLabel}</span>
            <Tooltip placement="top" content={<div class="max-w-72 space-y-1 text-left text-xs">
              <div>{i18n.t('webServices.managed.currentRelease')}: {props.service.release_status.current_release ? releaseIdentityLabel(props.service.release_status.current_release) : '—'}</div>
              <Show when={props.service.release_status.checked_at_unix_ms}><div>{i18n.t('webServices.managed.releaseCheckedAt')}: {i18n.formatDateTime(props.service.release_status.checked_at_unix_ms!, { dateStyle: 'medium', timeStyle: 'short' })}<Show when={props.service.release_status.check_status === 'stale' || props.service.release_status.check_status === 'error'}> · {i18n.t('webServices.managed.releaseCheckStale')}</Show></div></Show>
            </div>}>
              <button type="button" class="web-service-version" onClick={props.onVersions} disabled={busy() || !props.canManage || !props.onVersions}
                aria-label={`${props.service.name}: ${i18n.t('webServices.managed.versions')}`} data-testid="managed-service-version">
                {props.service.release_status.current_release ? releaseIdentityLabel(props.service.release_status.current_release) : '—'}
                <Show when={props.service.release_status.check_status === 'fresh'}>
                  <Show when={props.service.release_status.latest_stable_relation === 'newer'}><span class="web-service-update-label">{i18n.t('webServices.managed.updateAvailable')}<Show when={props.service.release_status.latest_stable_release}>{(release) => <> · {release().version || release().tag}</>}</Show></span></Show>
                  <Show when={props.service.release_status.latest_stable_relation !== 'newer' && props.service.release_status.latest_preview_relation === 'newer'}><span class="web-service-preview">{i18n.t('webServices.managed.releaseChannel.preview')}</span></Show>
                </Show>
              </button>
            </Tooltip>
            <span class="web-service-workspace" title={props.service.workspace_path} data-testid="managed-service-workspace"><FolderOpen class="h-3 w-3 shrink-0" aria-hidden="true" /><span>{workspaceBasename(props.service.workspace_path)}</span></span>
            <span class="web-service-access">{i18n.t(props.service.access_mode === 'desktop_loopback' ? 'webServices.accessMode.desktopLoopbackShort' : 'webServices.accessMode.unifiedProxyShort')}</span>
          </div>
        } /></div>
        <div class="web-service-status" data-testid="managed-service-status" role="status" aria-live="polite" tabIndex={-1} data-install-focus>
          <Show when={operation() || notices().length} fallback={<ServiceStatusIndicator label={statusLabel()} tone={managedStatusTone(props.service.status ?? props.service.observed_state)} />}>
          <Tooltip content={[operation() ? managedOperationActivityLabel(operation()!, i18n) : '', ...notices()].filter(Boolean).join('\n') || statusLabel()}
            placement="top" anchorClass="web-service-status-anchor" delay={0} clickToToggle={!operation() && notices().length > 0}>
            <button type="button" class="web-service-status-trigger" aria-expanded={operation() ? props.operationExpanded : undefined}
              aria-label={operation() ? operation()!.action === 'update' && !activeOperation() ? `${statusLabel()}: ${managedOperationActivityLabel(operation()!, i18n)}` : managedOperationActivityLabel(operation()!, i18n) : undefined}
              onClick={() => { const current = operation(); if (current) props.onOperationExpandedChange(current.operation_id, !props.operationExpanded); }}>
              <ServiceStatusIndicator label={operationFailed() ? managedOperationActivityLabel(operation()!, i18n) : statusLabel()} tone={operationFailed() ? 'error' : activeOperation() ? 'neutral' : notices().length ? 'warning' : managedStatusTone(props.service.status ?? props.service.observed_state)} />
              <Show when={operation()}><ChevronDown class="h-3 w-3 shrink-0" aria-hidden="true" /></Show>
            </button>
          </Tooltip>
          </Show>
        </div>

        <div class={serviceRowActionsClass} data-archived={archived() || undefined} data-testid="managed-service-actions">
          <Show when={!archived()}><ServiceOpenButton busy={props.busy} busyText={props.busyText}
            canOpen={openAvailable()}
            reason={activeOperation() ? managedOperationActivityLabel(activeOperation()!, i18n) : !props.canOpen ? props.openUnavailableReason : !props.service.actions?.open?.available
              ? startIsPrimary() ? i18n.t('webServices.managed.openUnavailableStartRequired') : managedActionUnavailableReason(props.service.actions?.open ?? { available: false, reason_code: 'SERVICE_STATE_UNAVAILABLE' }, i18n)
              : props.openUnavailableReason}
            onOpen={props.onOpen} /></Show>
          <Tooltip content={managedActionUnavailableReason(primaryCapability(), i18n)} placement="top" anchorClass="web-service-manage" disabled={primaryCapability().available}>
            <Button data-testid="managed-service-primary" size="sm" variant={startIsPrimary() ? 'default' : 'outline'} class="web-service-button" aria-label={`${props.service.name}: ${primaryFullLabel()}`} onClick={executePrimary} disabled={!primaryCapability().available || ((primaryAction() === 'start' || primaryAction() === 'stop') && (busy() || !props.canManage))}>
              <Show when={primaryAction() === 'stop'}><Stop class="mr-1.5 h-3.5 w-3.5" /></Show>
              <Show when={primaryAction() === 'start'}><Play class="mr-1.5 h-3.5 w-3.5" /></Show>
              <Show when={primaryAction() !== 'start' && primaryAction() !== 'stop'}><Search class="mr-1.5 h-3.5 w-3.5" /></Show>
              {primaryLabel()}
            </Button>
          </Tooltip>
          <Dropdown
            align="end"
            items={moreItems()}
            onSelect={selectMoreItem}
            triggerAriaLabel={`${props.service.name}: ${i18n.t('webServices.managed.moreActions')}`}
            triggerClass="web-service-more shrink-0 rounded-md"
            trigger={(
              <span
                class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="managed-service-more"
                title={i18n.t('webServices.managed.moreActions')}
              >
                <MoreHorizontal class="h-4 w-4" aria-hidden="true" />
              </span>
            )}
          />
        </div>
      </div>
      <div class="web-service-activity">
      <div class="web-service-notice-region" data-expanded={notices().length > 0 || undefined} aria-hidden={notices().length === 0 || undefined} data-testid="managed-service-notice">
        <div class="web-service-notice-clip"><div class="web-service-notice">
          <AlertTriangle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <div><For each={notices()}>{(message) => <p>{message}</p>}</For></div>
        </div></div>
      </div>
      <Show when={operationPresence.mounted() && operation()}>{(activeOperation) => (
        <ManagedOperationDisclosure
          onElement={(element) => { operationElement = element; }}
          operation={activeOperation()}
          presentationPhase={operationPresence.exiting() ? 'exiting' : props.operationPhase ?? 'visible'}
          deployment={props.service.deployment}
          expanded
          canCancel={props.canManage}
          onExpandedChange={(expanded) => props.onOperationExpandedChange(activeOperation().operation_id, expanded)}
          onCancel={() => props.onCancelOperation?.()}
        />
      )}</Show>
      </div>
    </div>
  );
}

function AccessModePicker(props: Readonly<{
  value: WebServiceAccessMode;
  targetURL: string;
  compact?: boolean;
  disabled?: boolean;
  onChange: (mode: WebServiceAccessMode) => void;
}>) {
  const i18n = useI18n();
  const loopbackAvailable = () => parseSupportedWebServiceTarget(props.targetURL)?.protocol !== 'https:';
  const options = (): ReadonlyArray<Readonly<{
    value: WebServiceAccessMode;
    title: string;
    description: string;
    disabled: boolean;
  }>> => [
    {
      value: 'unified_proxy',
      title: i18n.t('webServices.accessMode.unifiedProxyTitle'),
      description: i18n.t('webServices.accessMode.unifiedProxyDescription'),
      disabled: false,
    },
    {
      value: 'desktop_loopback',
      title: i18n.t('webServices.accessMode.desktopLoopbackTitle'),
      description: loopbackAvailable()
        ? i18n.t('webServices.accessMode.desktopLoopbackDescription')
        : i18n.t('webServices.accessMode.desktopLoopbackHTTPOnly'),
      disabled: !loopbackAvailable(),
    },
  ];

  createEffect(() => {
    if (!loopbackAvailable() && props.value === 'desktop_loopback') props.onChange('unified_proxy');
  });

  return (
    <fieldset data-testid="web-service-access-mode">
      <legend class="mb-1.5 text-xs font-medium">{i18n.t('webServices.accessMode.label')}</legend>
      <Show when={props.compact} fallback={<div class="grid gap-2 sm:grid-cols-2">
        <For each={options()}>{(option) => {
          const selected = () => props.value === option.value;
          return (
            <button
              type="button"
              role="radio"
              aria-checked={selected()}
              disabled={props.disabled || option.disabled}
              class={cn(
                'cursor-pointer rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-55',
                selected() ? 'border-[var(--redeven-selection-source)]/55 bg-[var(--floe-state-selected)]' : 'border-border bg-muted/15 hover:border-foreground/25 hover:bg-muted/30',
              )}
              data-access-mode={option.value}
              onClick={() => props.onChange(option.value)}
            >
              <span class="flex items-center gap-2 text-xs font-medium text-foreground">
                <span class={cn('h-2 w-2 rounded-full ring-2 ring-offset-2 ring-offset-background', selected() ? 'bg-[var(--redeven-selection-source)] ring-[var(--redeven-selection-source)]/35' : 'bg-muted-foreground/35 ring-transparent')} aria-hidden="true" />
                {option.title}
              </span>
              <span class="mt-1 block pl-4 text-[11px] leading-4 text-muted-foreground">{option.description}</span>
            </button>
          );
        }}</For>
      </div>}>
        <RadioGroup size="sm" variant="button" orientation="horizontal" value={props.value} disabled={props.disabled}
          aria-label={i18n.t('webServices.accessMode.label')}
          onChange={value => props.onChange(value as WebServiceAccessMode)}>
          <For each={options()}>{option => <RadioOption value={option.value} disabled={props.disabled || option.disabled} label={i18n.t(option.value === 'unified_proxy' ? 'webServices.accessMode.unifiedProxyShort' : 'webServices.accessMode.desktopLoopbackShort')} />}</For>
        </RadioGroup>
        <p class="mt-2 text-xs leading-5 text-muted-foreground">{options().find(option => option.value === props.value)?.description}</p>
      </Show>
    </fieldset>
  );
}

/**
 * CreateForwardDialog - Dialog for registering a new runtime web service
 */
export function CreateForwardDialog(props: {
  open: boolean;
  loading: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (target: string, name: string, description: string, accessMode: WebServiceAccessMode) => void;
}) {
  const [target, setTarget] = createSignal('');
  const [name, setName] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [accessMode, setAccessMode] = createSignal<WebServiceAccessMode>('unified_proxy');
  const outlineControlClass = redevenSurfaceRoleClass('control');
  const i18n = useI18n();

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setTarget('');
      setName('');
      setDescription('');
      setAccessMode('unified_proxy');
    }
    props.onOpenChange(open);
  };

  const handleCreate = () => {
    const targetVal = target().trim();
    if (!targetVal || !isSupportedWebServiceTarget(targetVal) || !name().trim()) return;
    props.onCreate(targetVal, name().trim(), description().trim(), accessMode());
  };

  const isValid = () => {
    const val = target().trim();
    return val.length > 0
      && isSupportedWebServiceTarget(val)
      && name().trim().length > 0
      && Array.from(name().trim()).length <= 64
      && Array.from(description().trim()).length <= 256;
  };

  const showScopeRestriction = () => target().trim().length > 0 && !isSupportedWebServiceTarget(target());

  return (
    <Dialog
      open={props.open}
      onOpenChange={handleOpenChange}
      title={i18n.t('webServices.dialog.addTitle')}
      footer={
        <div class="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => handleOpenChange(false)} disabled={props.loading} class={outlineControlClass}>
            {i18n.t('webServices.actions.cancel')}
          </Button>
          <Button size="sm" variant="default" onClick={handleCreate} loading={props.loading} disabled={props.loading || !isValid()}>
            {i18n.t('webServices.actions.addService')}
          </Button>
        </div>
      }
    >
      <div class="space-y-4">
        <div>
          <label class="block text-xs font-medium mb-1">
            {i18n.t('webServices.fields.target')} <span class="text-destructive">*</span>
          </label>
          <Input
            value={target()}
            onInput={(e) => setTarget(e.currentTarget.value)}
            placeholder={i18n.t('webServices.dialog.targetPlaceholder')}
            aria-invalid={showScopeRestriction() ? 'true' : undefined}
            aria-describedby="web-service-dialog-target-guidance"
            size="sm"
            class={cn(
              'w-full font-mono',
              showScopeRestriction() && 'border-warning/45',
            )}
            data-testid="web-service-dialog-target"
          />
          <div
            id="web-service-dialog-target-guidance"
            class={cn(
              'mt-1.5 text-[11px]',
              showScopeRestriction()
                ? 'flex items-start gap-2 rounded-md border border-warning/25 bg-warning/[0.06] px-2.5 py-2 text-foreground'
                : 'leading-4 text-muted-foreground',
            )}
            role={showScopeRestriction() ? 'alert' : undefined}
            data-testid="web-service-dialog-target-guidance"
          >
            <Show
              when={showScopeRestriction()}
              fallback={i18n.t('webServices.dialog.targetHelp')}
            >
              <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-warning/12 text-warning" aria-hidden="true">
                <AlertTriangle class="h-3 w-3" />
              </span>
              <span class="min-w-0">
                <span class="block font-medium leading-4">{i18n.t('webServices.address.invalidTitle')}</span>
                <span class="block leading-4 text-muted-foreground">{i18n.t('webServices.address.invalid')}</span>
                <span class="mt-0.5 block font-mono text-[10px] leading-4 text-foreground/80">{i18n.t('webServices.address.examples')}</span>
              </span>
            </Show>
          </div>
        </div>
        <div>
          <label class="block text-xs font-medium mb-1">{i18n.t('webServices.fields.name')} <span class="text-destructive">*</span></label>
          <Input value={name()} maxlength={64} onInput={(e) => setName(e.currentTarget.value)} placeholder={i18n.t('webServices.dialog.namePlaceholder')} size="sm" class="w-full" />
          <p class="text-[11px] text-muted-foreground mt-1">{i18n.t('webServices.dialog.nameHelp')}</p>
        </div>
        <div>
          <label class="block text-xs font-medium mb-1">{i18n.t('webServices.fields.description')}</label>
          <Input
            value={description()}
            maxlength={256}
            onInput={(e) => setDescription(e.currentTarget.value)}
            placeholder={i18n.t('webServices.dialog.descriptionPlaceholder')}
            size="sm"
            class="w-full"
          />
          <p class="text-[11px] text-muted-foreground mt-1">{i18n.t('webServices.dialog.descriptionHelp')}</p>
        </div>
        <AccessModePicker value={accessMode()} targetURL={target()} disabled={props.loading} onChange={setAccessMode} />
      </div>
    </Dialog>
  );
}

export function ForwardMetadataDialog(props: Readonly<{
  open: boolean;
  mode: 'save' | 'edit';
  editorKey: string;
  initialName: string;
  initialDescription: string;
  initialAccessMode?: WebServiceAccessMode;
  targetURL: string;
  loading: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (target: string, name: string, description: string, accessMode: WebServiceAccessMode) => void;
}>) {
  const i18n = useI18n();
  const [target, setTarget] = createSignal('');
  const [name, setName] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [accessMode, setAccessMode] = createSignal<WebServiceAccessMode>('unified_proxy');
  const [validationVisible, setValidationVisible] = createSignal(false);
  let loadedKey = '';

  createEffect(() => {
    if (!props.open) {
      loadedKey = '';
      return;
    }
    const nextKey = `${props.mode}:${props.editorKey}`;
    if (loadedKey === nextKey) return;
    loadedKey = nextKey;
    setTarget(props.targetURL);
    setName(props.initialName);
    setDescription(props.initialDescription);
    setAccessMode(props.initialAccessMode || 'unified_proxy');
    setValidationVisible(false);
  });

  const targetError = () => isSupportedWebServiceTarget(target())
    ? ''
    : i18n.t('webServices.dialog.targetError');
  const nameError = () => {
    const value = name().trim();
    if (!value) return i18n.t('webServices.dialog.nameRequired');
    if (Array.from(value).length > 64) return i18n.t('webServices.dialog.nameTooLong');
    return '';
  };
  const descriptionError = () => Array.from(description().trim()).length > 256
    ? i18n.t('webServices.dialog.descriptionTooLong')
    : '';
  const submit = () => {
    setValidationVisible(true);
    if (targetError() || nameError() || descriptionError()) return;
    props.onSubmit(target().trim(), name().trim(), description().trim(), accessMode());
  };
  const showScopeRestriction = () => target().trim().length > 0 && Boolean(targetError());
  const showMissingTarget = () => validationVisible() && target().trim().length === 0;

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.mode === 'save' ? i18n.t('webServices.dialog.saveTitle') : i18n.t('webServices.dialog.editTitle')}
      footer={(
        <div class="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => props.onOpenChange(false)} disabled={props.loading}>{i18n.t('webServices.actions.cancel')}</Button>
          <Button size="sm" variant="default" onClick={submit} loading={props.loading} disabled={props.loading}>
            {props.mode === 'save' ? i18n.t('webServices.actions.saveService') : i18n.t('webServices.actions.saveChanges')}
          </Button>
        </div>
      )}
    >
      <div class="space-y-4" data-testid="web-service-metadata-dialog">
        <div>
          <label class="mb-1 block text-xs font-medium" for="web-service-metadata-target">{i18n.t('webServices.fields.url')} <span class="text-destructive">*</span></label>
          <Input
            id="web-service-metadata-target"
            value={target()}
            onInput={(event) => setTarget(event.currentTarget.value)}
            placeholder={i18n.t('webServices.dialog.targetPlaceholder')}
            aria-invalid={showScopeRestriction() || showMissingTarget() ? 'true' : undefined}
            aria-describedby="web-service-metadata-target-guidance"
            class={cn(
              'w-full font-mono',
              showScopeRestriction() && 'border-warning/45',
            )}
          />
          <div
            id="web-service-metadata-target-guidance"
            class={cn(
              'mt-1.5 min-h-4 text-[11px]',
              showScopeRestriction()
                ? 'flex items-start gap-2 rounded-md border border-warning/25 bg-warning/[0.06] px-2.5 py-2 text-foreground'
                : showMissingTarget() ? 'text-destructive' : 'leading-4 text-muted-foreground',
            )}
            role={showScopeRestriction() ? 'alert' : undefined}
          >
            <Show
              when={showScopeRestriction()}
              fallback={showMissingTarget() ? i18n.t('webServices.dialog.targetError') : i18n.t('webServices.dialog.targetHelp')}
            >
              <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-warning/12 text-warning" aria-hidden="true">
                <AlertTriangle class="h-3 w-3" />
              </span>
              <span class="min-w-0">
                <span class="block font-medium leading-4">{i18n.t('webServices.address.invalidTitle')}</span>
                <span class="block leading-4 text-muted-foreground">{i18n.t('webServices.address.invalid')}</span>
                <span class="mt-0.5 block font-mono text-[10px] leading-4 text-foreground/80">{i18n.t('webServices.address.examples')}</span>
              </span>
            </Show>
          </div>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium" for="web-service-metadata-name">{i18n.t('webServices.fields.name')} <span class="text-destructive">*</span></label>
          <Input
            id="web-service-metadata-name"
            value={name()}
            maxlength={64}
            onInput={(event) => setName(event.currentTarget.value)}
            placeholder={i18n.t('webServices.dialog.namePlaceholder')}
            aria-invalid={validationVisible() && Boolean(nameError()) ? 'true' : undefined}
            aria-describedby="web-service-metadata-name-guidance"
            autofocus
          />
          <p id="web-service-metadata-name-guidance" class={cn('mt-1 min-h-4 text-[11px]', validationVisible() && nameError() ? 'text-destructive' : 'text-muted-foreground')}>
            {validationVisible() && nameError() ? nameError() : i18n.t('webServices.dialog.nameHelp')}
          </p>
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium" for="web-service-metadata-description">{i18n.t('webServices.fields.description')}</label>
          <Textarea
            id="web-service-metadata-description"
            value={description()}
            maxlength={256}
            rows={3}
            onInput={(event) => setDescription(event.currentTarget.value)}
            placeholder={i18n.t('webServices.dialog.descriptionPlaceholder')}
            aria-invalid={validationVisible() && Boolean(descriptionError()) ? 'true' : undefined}
            aria-describedby="web-service-metadata-description-guidance"
          />
          <p id="web-service-metadata-description-guidance" class={cn('mt-1 min-h-4 text-[11px]', validationVisible() && descriptionError() ? 'text-destructive' : 'text-muted-foreground')}>
            {validationVisible() && descriptionError() ? descriptionError() : i18n.t('webServices.dialog.descriptionHelp')}
          </p>
        </div>
        <AccessModePicker value={accessMode()} targetURL={target()} disabled={props.loading} onChange={setAccessMode} />
      </div>
    </Dialog>
  );
}

// ============================================================================
// Open web service logic
// ============================================================================

// ============================================================================
// Main Component
// ============================================================================

export function EnvPortForwardsPage(props: { registerPageContext?: FlowerPageContextRegistrar; settingsOnly?: boolean; focusAddressOnActivation?: boolean } = {}) {
  const settingsPresented = useSettingsPresentation('services');
  const presented = () => !props.settingsOnly || settingsPresented();
  let collectionHeading: HTMLHeadingElement | undefined;
  let pageRoot: HTMLDivElement | undefined;
  let addressInput: HTMLInputElement | undefined;
  const ctx = useEnvContext();
  const settingsHost = useSettingsPanelHost();
  const notify = useNotification();
  const outlineControlClass = redevenSurfaceRoleClass('control');
  const i18n = useI18n();
  const initialFocus = readUIStorageJSON<{ version?: number; serviceID?: string }>('webServices:focus', {});
  const [focusedManagedServiceID, setFocusedManagedServiceID] = createSignal(String(initialFocus.serviceID ?? '').trim());

  // Permission checks
  const permissionReady = () => ctx.env.state === 'ready';
  const canRead = () => Boolean(ctx.env()?.permissions?.can_read);
  const canExecute = () => forwardResource.ready() && Boolean(ctx.env()?.permissions?.can_execute);
  const canManageManagedService = () => managedResource.ready() && Boolean(ctx.env()?.permissions?.can_read && ctx.env()?.permissions?.can_write && ctx.env()?.permissions?.can_execute);
  const activation = (() => {
    try {
      return useViewActivation();
    } catch {
      // Standalone and embedded surfaces can mount outside the activity activation provider.
      return { active: () => true, activationSeq: () => 0 };
    }
  })();

  // Search/filter state
  const [searchQuery, setSearchQuery] = createSignal('');
  registerFlowerPageReader(() => ({ view: archiveView(), query: searchQuery() }), props.registerPageContext);
  const [address, setAddress] = createSignal('');
  const [addressValidationVisible, setAddressValidationVisible] = createSignal(false);
  const [recentSession, setRecentSession] = createSignal<ForwardSession | null>(null);
  const [forwardMetadataTarget, setForwardMetadataTarget] = createSignal<ForwardMetadataTarget | null>(null);
  const [forwardMetadataSaving, setForwardMetadataSaving] = createSignal(false);

  createEffect(on(() => [activation.active(), activation.activationSeq()], () => {
    if (props.focusAddressOnActivation === false || !activation.active() || !canExecute()) return;

    const frame = window.requestAnimationFrame(() => {
      if (!addressInput?.isConnected || addressInput.disabled) return;
      addressInput.focus({ preventScroll: true });
    });
    onCleanup(() => window.cancelAnimationFrame(frame));
  }));

  const serviceSession = ctx.managedServiceSession ?? createManagedServiceSession(ctx, {
    streamFailedMessage: () => i18n.t('webServices.managed.operationStreamFailed'),
  });
  const { forwardResource, managedResource } = serviceSession;
  const [refreshSeq, setRefreshSeq] = createSignal(0);
  const bumpRefresh = () => { if (!forwardResource.ready()) forwardResource.retry(); forwardResource.invalidate(); setRefreshSeq(n => n + 1); };
  const refreshForwards = () => forwardResource.refresh(async signal => {
    const out = await fetchLocalApiJSON<{ forwards: PortForward[] }>('/_redeven_proxy/api/forwards', { method: 'GET', signal });
    return Array.isArray(out?.forwards) ? out.forwards : [];
  });
  createEffect(() => {
    forwardResource.identity(); refreshSeq();
    const active = activation.active(); activation.activationSeq();
    if (forwardResource.ready() && permissionReady() && canExecute() && active) void refreshForwards().catch(() => undefined);
    if (permissionReady() && !ctx.env()?.permissions?.can_execute) forwardResource.invalidate(true);
  });
  const forwardsRefreshing = () => forwardResource.snapshot().refreshing;
  const collectionRetained = () => forwardResource.data() !== undefined || managedResource.data() !== undefined;
  const collectionRenderable = () => installSubmissions().length > 0 || Boolean(forwardResource.data()?.length || managedResource.data()?.length)
    || ((forwardResource.data() !== undefined || !!forwardResource.snapshot().error || (permissionReady() && !ctx.env()?.permissions?.can_execute))
      && (managedResource.data() !== undefined || !!managedResource.snapshot().error || (permissionReady() && !canRead())));
  const initialForwardsLoading = () => !collectionRenderable()
    && (forwardResource.restoring() || managedResource.restoring() || forwardsRefreshing() || managedLoading());
  const forwardsRenderable = () => forwardResource.data() !== undefined;
  const forwardsCheckFailed = () => Boolean(forwardResource.snapshot().error);
  const managedState = () => managedResource.data() ?? [];
  const forwardsByID = createMemo(() => new Map((forwardResource.data() ?? []).map(forward => [forward.forward_id, forward])));
  const [managedTemplates, setManagedTemplates] = createSignal<ManagedCatalogTemplate[]>([]);
  const [managedLoading, setManagedLoading] = createSignal(false);
  const [managedLoadError, setManagedLoadError] = createSignal(false);
  const [expandedManagedOperations, setExpandedManagedOperations] = createSignal<Record<string, boolean>>({});
  const managedOperationPresentation = createManagedServiceOperationPresentation({
    isExpanded: (operationID) => Boolean(expandedManagedOperations()[operationID]),
  });
  const managedOperations = serviceSession.operations;
  const unsubscribeOperations = managedOperations.subscribe({
    streamFailedMessage: () => i18n.t('webServices.managed.operationStreamFailed'),
    onOperationUpdated: managedOperationPresentation.update,
    onOperationReleased: managedOperationPresentation.release,
    onSubmittingOperationAccepted: (submittingOperationID, operationID) => {
      setExpandedManagedOperations((current) => {
        if (!Object.prototype.hasOwnProperty.call(current, submittingOperationID)) return current;
        const next = { ...current, [operationID]: current[submittingOperationID] ?? false };
        delete next[submittingOperationID];
        return next;
      });
    },
  });
  onCleanup(unsubscribeOperations);
  const [managedInstallSubmitting, setManagedInstallSubmitting] = createSignal(false);
  const { installSubmissions, setInstallSubmissions } = serviceSession;
  const [checkingInstallRequests, setCheckingInstallRequests] = createSignal<readonly string[]>([]);
  const patchInstallSubmission = (requestID: string, patch: Partial<ManagedInstallSubmission>) => setInstallSubmissions(current => current.map(item => item.requestID === requestID ? {...item, ...patch} : item));
  const dropInstallSubmission = (requestID: string) => setInstallSubmissions(current => current.filter(item => item.requestID !== requestID));
  const installSubmissionForID = (requestID: string) => installSubmissions().find(item => item.requestID === requestID)!;
  const visibleInstallSubmissions = createMemo(() => installSubmissions().filter(item => !managedState().some(service => service.service_id === item.serviceID) && archiveView() === 'active'));
  let disposed = false;
  onCleanup(() => { disposed = true; });
	const [installParameters,setInstallParameters]=createSignal<Record<string,string>>({});
  const [workspacePath, setWorkspacePath] = createSignal('');
  const [managedAccessMode, setManagedAccessMode] = createSignal<WebServiceAccessMode>('unified_proxy');
  const [workspacePickerOpen, setWorkspacePickerOpen] = createSignal(false);
  const [gitImportOpen, setGitImportOpen] = createSignal(false);
  const [gitImportTemplate, setGitImportTemplate] = createSignal<ManagedCatalogTemplate>();
  const [templateDrawerOpen, setTemplateDrawerOpen] = createSignal(false);
  const [templateDrawerView, setTemplateDrawerView] = createSignal<TemplateDrawerView>('catalog');
  const [templateCategory, setTemplateCategory] = createSignal<ServiceTemplateCategory>('all');
  const [templateSearch, setTemplateSearch] = createSignal('');
  const [templateSort, setTemplateSort] = createSignal<MarketSort>('popular');
  const [templateSortRevision, setTemplateSortRevision] = createSignal(0);
  const [templateCollection, setTemplateCollection] = createSignal<ServiceTemplateCollection>('discover');
  const market = createServiceTemplateMarket(() => templateDrawerOpen() && templateCollection() !== 'library', () => JSON.stringify([managedResource.identity(), ctx.resourceCacheAccess?.().generation]), canManageManagedService);
  const marketItems = market.items, marketLoading = market.loading, marketStale = market.stale, marketError = market.error;
  const [marketSource, setMarketSource] = createSignal<{source: MarketTemplate['source'];expected:{repository_id:number;commit_sha:string;sha256:string}}>();
  const [sourceReviewPurpose, setSourceReviewPurpose] = createSignal<'deploy' | 'copy'>('deploy');
  const [copySourcePreview, setCopySourcePreview] = createSignal<SourcePreview>();
  let copyRequestID = '';
  let copyGeneration = 0;
  const clearCopySource = () => {
    const previous = copySourcePreview(); setCopySourcePreview(undefined);
    if (previous) void fetchLocalApiJSON(`/_redeven_proxy/api/managed-web-service-templates/source-previews/${encodeURIComponent(previous.candidate_id)}`, {method:'DELETE'}).catch(() => undefined);
  };
  const cancelTemplateDuplicate = () => {setTemplateDuplicate(null); clearCopySource();};
  const [installSourcePreview, setInstallSourcePreview] = createSignal<SourcePreview>();
  const [deploymentMarketItem, setDeploymentMarketItem] = createSignal<MarketTemplate>();
  const [deploymentSourceLoading, setDeploymentSourceLoading] = createSignal(false);
  const [deploymentSourceError, setDeploymentSourceError] = createSignal('');
  const [deploymentSourceMode, setDeploymentSourceMode] = createSignal<TemplateSourceTransferMode>('remote_download');
  const [deploymentSourceToken, setDeploymentSourceToken] = createSignal('');
  let deploymentSourceController: AbortController | undefined;
  const cancelDeploymentSource = () => {
    deploymentSourceController?.abort();
    deploymentSourceController = undefined;
    setDeploymentSourceLoading(false);
    setDeploymentSourceError('');
    setDeploymentSourceToken('');
    setDeploymentMarketItem(undefined);
  };
  onCleanup(cancelDeploymentSource);
  const releaseInstallSource = () => {
    const previous = installSourcePreview();
    if (previous) void fetchLocalApiJSON(`/_redeven_proxy/api/managed-web-service-templates/source-previews/${encodeURIComponent(previous.candidate_id)}`, {method:'DELETE'}).catch(() => undefined);
  };
  const clearInstallSource = () => { releaseInstallSource(); setInstallSourcePreview(undefined); };
  const installSource = () => {
    const preview = installSourcePreview();
    return preview ? {candidate_id:preview.candidate_id, sha256:preview.sha256, expected_sha256:preview.expected_sha256} : undefined;
  };
  const [selectedTemplateID, setSelectedTemplateID] = createSignal<string | null>(null);
  const [catalogTemplateID, setCatalogTemplateID] = createSignal<string | null>(null);
  let templateDrawerElement: HTMLDivElement | undefined;
  const [installNoticeAcceptances, setInstallNoticeAcceptances] = createSignal<Record<string, boolean>>({});
  const [templateDraft, setTemplateDraft] = createSignal<TemplateEditorDraft | null>(null);
  const [templateValidationVisible, setTemplateValidationVisible] = createSignal(false);
  const [templateSaving, setTemplateSaving] = createSignal(false);
  const [templateDuplicate, setTemplateDuplicate] = createSignal<ManagedCatalogTemplate | null>(null);
  const [templateDuplicateName, setTemplateDuplicateName] = createSignal('');
  const [templateDelete, setTemplateDelete] = createSignal<ManagedCatalogTemplate | null>(null);
  const [managementReview, setManagementReview] = createSignal<HostManagementReview | null>(null);
  const [managementRestoreBusy, setManagementRestoreBusy] = createSignal(false);
  const [managedLogIsHost, setManagedLogIsHost] = createSignal(false);
  const [managedLogs, setManagedLogs] = createSignal<string[] | null>(null);
  const [updateNoticeAcceptances, setUpdateNoticeAcceptances] = createSignal<Record<string, number>>({});
  const [managementExecution, setManagementExecution] = createSignal(false);
  const { operationReleases, setOperationReleases } = serviceSession;
  const [managementTarget, setManagementTarget] = createSignal<{ service: ManagedService; action: ManagementAction } | null>(null);
  createEffect(on(() => managementTarget()?.service.service_id, () => setManagementExecution(false)));
  const closeManagement = () => {
    const id = managementTarget()?.service.service_id;
    const rows = Array.from(pageRoot?.querySelectorAll<HTMLElement>('[data-managed-service-id]') ?? []);
    const index = rows.findIndex((row) => row.dataset.managedServiceId === id);
    const original = rows[index];
    const neighbors = [rows[index + 1], rows[index - 1]];
    setManagementTarget(null);
    setManagementReview(null);
    window.requestAnimationFrame(() => {
      if (original?.isConnected) return; // The shared Dialog restores a surviving trigger.
      const next = neighbors.find((row) => row?.isConnected)?.querySelector<HTMLElement>('[data-testid="managed-service-primary"]');
      (next ?? pageRoot?.querySelector<HTMLElement>('#web-services-collection-title'))?.focus({ preventScroll: true });
    });
  };
  const [archiveView, setArchiveView] = createSignal('active');
  const [managedSettingsService, setManagedSettingsService] = createSignal<ManagedService | null>(null);
  const [managedSettingsRevision, setManagedSettingsRevision] = createSignal(0);
  const [visitedSettingsServices, setVisitedSettingsServices] = createSignal<readonly ManagedService[]>([]);
	const [releasePickerTarget, setReleasePickerTarget] = createSignal<ManagedReleasePickerTarget | null>(null);
	const [releaseCandidates, setReleaseCandidates] = createSignal<ManagedReleaseCandidateResult | null>(null);
	const [releaseCandidatesLoading, setReleaseCandidatesLoading] = createSignal(false);
	const [releaseRequestPhase, setReleaseRequestPhase] = createSignal<ManagedReleaseRequestPhase>('idle');
	const [releaseVerificationQueuedIDs, setReleaseVerificationQueuedIDs] = createSignal<string[]>([]);
	const [releaseVerificationActiveIDs, setReleaseVerificationActiveIDs] = createSignal<string[]>([]);
	const [releaseCandidatesError, setReleaseCandidatesError] = createSignal('');
	const [templateRecommendationUnavailable, setTemplateRecommendationUnavailable] = createSignal(false);
	const [releaseQuery, setReleaseQuery] = createSignal('');
	const [releaseLookupError, setReleaseLookupError] = createSignal('');
	let exactReleaseRows: ManagedReleaseCandidate[] = [];
	const [releaseFilter, setReleaseFilter] = createSignal<'all' | 'stable' | 'preview'>('all');
	const [selectedReleaseID, setSelectedReleaseID] = createSignal('');
	const [releaseSecretParameters, setReleaseSecretParameters] = createSignal<Record<string, string>>({});
	const [managedReleaseSubmitting, setManagedReleaseSubmitting] = createSignal(false);
  let releasePickerSession = 0;
	const [managedUpdatePlanError, setManagedUpdatePlanError] = createSignal('');
	const [selectedTemplateRelease, setSelectedTemplateRelease] = createSignal<SelectedTemplateRelease | null>(null);
	let releasePickerRequest: AbortController | null = null;
	let releasePickerGeneration = 0;
	let releaseVerificationTimer: ReturnType<typeof setTimeout> | undefined;
	let releaseRequestFeedbackTimer: ReturnType<typeof setTimeout> | undefined;
	let releaseRequestFeedbackStartedAt = 0;
	let releaseRequestFeedbackGeneration = 0;
	const queuedReleaseVerifications = new Set<string>();
	const attemptedVisibleReleaseVerifications = new Set<string>();
	const resetReleaseRequestFeedback = () => {
		if (releaseRequestFeedbackTimer !== undefined) clearTimeout(releaseRequestFeedbackTimer);
		releaseRequestFeedbackTimer = undefined;
		releaseRequestFeedbackGeneration += 1;
		releaseRequestFeedbackStartedAt = 0;
		setReleaseRequestPhase('idle');
		setReleaseVerificationQueuedIDs([]);
		setReleaseVerificationActiveIDs([]);
	};
	const startReleaseRequestFeedback = (phase: Exclude<ManagedReleaseRequestPhase, 'idle'>) => {
		if (releaseRequestFeedbackTimer !== undefined) clearTimeout(releaseRequestFeedbackTimer);
		releaseRequestFeedbackTimer = undefined;
		releaseRequestFeedbackGeneration += 1;
		releaseRequestFeedbackStartedAt = Date.now();
		setReleaseRequestPhase(phase);
	};
	const finishReleaseRequestFeedback = () => {
		if (releaseRequestFeedbackTimer !== undefined) clearTimeout(releaseRequestFeedbackTimer);
		const feedbackGeneration = releaseRequestFeedbackGeneration;
		const remaining = Math.max(0, 280 - (Date.now() - releaseRequestFeedbackStartedAt));
		const finish = () => {
			if (feedbackGeneration !== releaseRequestFeedbackGeneration || releaseCandidatesLoading() || queuedReleaseVerifications.size > 0) return;
			releaseRequestFeedbackTimer = undefined;
			setReleaseRequestPhase('idle');
		};
		if (remaining === 0) finish();
		else releaseRequestFeedbackTimer = setTimeout(finish, remaining);
	};
	onCleanup(() => {
		releasePickerRequest?.abort();
		if (releaseVerificationTimer !== undefined) clearTimeout(releaseVerificationTimer);
		if (releaseRequestFeedbackTimer !== undefined) clearTimeout(releaseRequestFeedbackTimer);
	});
  const managedRowOperation = (serviceID: string) => managedOperations.operationForService(serviceID);
  const managedPresentedOperation = (serviceID: string) => managedOperationPresentation.operationForService(serviceID);
  const setManagedOperationExpanded = (operationID: string, expanded: boolean) => {
    setExpandedManagedOperations((current) => ({ ...current, [operationID]: expanded }));
    managedOperationPresentation.reconcileExpansion(operationID);
  };
  createEffect(() => {
    const visible = new Set(managedOperationPresentation.operationIDs());
    setExpandedManagedOperations((current) => {
      const next = Object.fromEntries(Object.entries(current).filter(([operationID]) => visible.has(operationID)));
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  });

  const workspacePicker = useEnvFilesystemPicker();
  createEffect(() => { if (!templateDrawerOpen()) setWorkspacePickerOpen(false); });

  const openWorkspacePicker = () => {
    setWorkspacePickerOpen(true);
  };


  let managedLoadGeneration = 0;
  const loadManaged = async (refreshCatalog = true, listOnly = false) => {
    if (disposed || !permissionReady() || !canRead() || !managedResource.ready()) return;
    const generation = ++managedLoadGeneration;
    setManagedLoading(true);
    try {
      if (!listOnly && (refreshCatalog || untrack(managedTemplates).length === 0)) {
        // Template discovery has an independent lifetime; it must not hold the service list back.
        void fetchLocalApiJSON<{ templates: ManagedCatalogTemplate[] }>('/_redeven_proxy/api/managed-web-services/catalog', { method: 'GET' })
          .then(catalog => { if (generation === managedLoadGeneration) setManagedTemplates(Array.isArray(catalog.templates) ? catalog.templates : []); })
          .catch(() => { if (generation === managedLoadGeneration) setManagedLoadError(true); });
      }
      if (!refreshCatalog) managedResource.invalidate();
      const nextServices = await managedResource.refresh(async signal => {
        const response = await fetchLocalApiJSON<{ services: ManagedService[] }>('/_redeven_proxy/api/managed-web-services', { method: 'GET', signal });
        return Array.isArray(response.services) ? response.services : [];
      });
      if (generation !== managedLoadGeneration) return;
      managedOperationPresentation.pruneServices(new Set([...nextServices.map(service => service.service_id), ...installSubmissions().map(item => item.serviceID)]));
      setManagedLoadError(false);
      const serviceIDs = new Set(nextServices.map(service => service.service_id));
      for (const submission of installSubmissions()) {
        if (!serviceIDs.has(submission.serviceID)) continue;
        const operation = managedOperations.operationForService(submission.serviceID);
        if (operation && !managedOperationActive(operation)) managedOperations.clear(operation.operation_id);
      }
      setInstallSubmissions(current => current.filter(item => !serviceIDs.has(item.serviceID)));

    } catch (error) {
      if (generation === managedLoadGeneration && !(error instanceof DOMException && error.name === 'AbortError')) setManagedLoadError(true);
    } finally { if (generation === managedLoadGeneration) setManagedLoading(false); }
  };

  const openManagedContainerResource = (link: ManagedContainerResource) => {
    requestContainerResourceNavigation({
      engine: link.engine,
      endpointID: link.endpoint_id,
      view: link.view,
      identity: link.identity,
    });
    ctx.goActivity('containers');
  };

  const managedRequestID = () => `envapp-${secureRandomUUID()}`;

  const selectedTemplate = createMemo(() => (installSourcePreview()?.template.template_id === selectedTemplateID() ? installSourcePreview()?.template : undefined) ?? managedTemplates().find((template) => template.template_id === selectedTemplateID()) ?? null);

	const requestManagedOpenSession = async (service: ManagedService, refresh = false) => {
    try { return await fetchLocalApiJSON<ManagedOpenSession>(
		`/_redeven_proxy/api/managed-web-services/${encodeURIComponent(service.service_id)}/open-session`,
		{ method: 'POST', body: JSON.stringify({ request_id: managedRequestID(), refresh }) },
	); } catch (error) { if (error instanceof LocalApiError) throw new Error(managedFailureMessage(error.code, i18n)); throw error; }
  };

	const resolveManagedForwardSession = async (service: ManagedService, refresh = false): Promise<Pick<ForwardSession, 'forward' | 'app_path' | 'managed_entrance'>> => {
		let result = await requestManagedOpenSession(service, refresh);
		if (result.state === 'preparing') {
			if (!result.operation) throw new Error(i18n.t('webServices.managed.openPreparationFailed'));
			const preparingOperation = result.operation;
			setOpenRequests((current) => ({ ...current, [`managed:${service.service_id}`]: i18n.t('webServices.managed.preparingService') }));
			let operation: ManagedOperation;
			try {
				operation = await managedOperations.track(preparingOperation);
				await loadManaged(false);
			} finally {
				managedOperations.clear(preparingOperation.operation_id);
			}
			if (operation.state !== 'succeeded') throw new Error(managedOperationFailureMessage(operation, i18n));
			result = await requestManagedOpenSession(service);
		}
		if (result.state !== 'ready' || !result.forward || !result.app_path) {
			throw new Error(i18n.t('webServices.managed.openPreparationFailed'));
		}
		return { forward: { ...result.forward, managed_service_id: result.managed_service_id === service.service_id ? service.service_id : undefined }, app_path: result.app_path, managed_entrance:result.managed_entrance };
	};

  const [installReviewSession, setInstallReviewSession] = createSignal(0);
  let templateDrawerPresent = false;
  let templateClosePending = false;
  const finishTemplateClose = () => {
    if (!templateClosePending) return;
    templateClosePending = false;
    cancelDeploymentSource();
    setInstallSourcePreview(undefined);
    cancelTemplateDuplicate();
    setInstallReviewSession(value => value + 1);
    setManagedInstallSubmitting(false);
    setInstallParameters({});
    setTemplateDrawerView('catalog');
    setSelectedTemplateID(null);
    setTemplateDraft(null);
    setInstallNoticeAcceptances({});
		setTemplateValidationVisible(false);
		setSelectedTemplateRelease(null);
		setTemplateRecommendationUnavailable(false);
  };
  const dismissTemplateDrawer = (transferSource: boolean) => {
    if (templateClosePending) return;
    templateClosePending = true;
    deploymentSourceController?.abort();
    deploymentSourceController = undefined;
    if (!transferSource) releaseInstallSource();
    setTemplateDrawerOpen(false);
    if (!templateDrawerPresent) finishTemplateClose();
  };
  const closeTemplateDrawer = () => dismissTemplateDrawer(false);

  const acceptInstallReceipt = (submission: ManagedInstallSubmission, result: ManagedInstallReceipt, authority: () => boolean) => {
    if (!authority()) return;
    if (result.service.service_id !== submission.serviceID || result.operation.service_id !== submission.serviceID || result.operation.action !== 'install') {
      patchInstallSubmission(submission.requestID, { phase: 'unknown', message: i18n.t('webServices.managed.installSubmissionUnknownDetail') });
      return;
    }
    patchInstallSubmission(submission.requestID, { phase: 'accepted', message: undefined });
    const operationPromise = managedOperations.track(result.operation);
    void operationPromise.then(async operation => {
      if (!authority()) return;
      await loadManaged(false);
      if (!authority()) return;
      bumpRefresh();
      if (operation.state !== 'succeeded') {
        notify.error(i18n.t('webServices.notifications.failedToAddTitle'), managedOperationFailureMessage(operation, i18n));
      } else notify.success(i18n.t('webServices.notifications.serviceAddedTitle'), i18n.t('webServices.notifications.serviceAddedMessage'));
    }).catch(error => {
      if (!authority() || (error instanceof DOMException && error.name === 'AbortError')) return;
      patchInstallSubmission(submission.requestID, {phase: 'unknown', message: i18n.t('webServices.managed.operationStreamFailed')});
      void loadManaged(false);
    }).finally(() => { if (authority() && managedState().some(service => service.service_id === submission.serviceID)) managedOperations.clear(result.operation.operation_id); });
    const target = submission.release?.candidate;
    const targetLabel = target?.version || target?.tag || submission.presentation.defaultReleaseLabel;
    if (targetLabel) setOperationReleases(current => ({...current, [result.operation.operation_id]: {target: targetLabel}}));
    void loadManaged(false);
  };

  const checkInstallSubmission = async (submission: ManagedInstallSubmission) => {
    if (!canManageManagedService() || checkingInstallRequests().includes(submission.requestID)) return;
    const authority = serviceSession.captureAuthority();
    setCheckingInstallRequests(current => [...current, submission.requestID]);
    try {
      const result = await fetchLocalApiJSON<{receipt: ManagedInstallReceipt | null}>(`/_redeven_proxy/api/managed-web-services/install-requests/${encodeURIComponent(submission.requestID)}`, {method: 'GET'});
      if (!authority()) return;
      if (result.receipt) acceptInstallReceipt(submission, result.receipt, authority);
      else patchInstallSubmission(submission.requestID, {phase: 'unknown', message: i18n.t('webServices.managed.installSubmissionUnknownDetail')});
    } catch {
      if (authority()) patchInstallSubmission(submission.requestID, {phase: 'unknown', message: i18n.t('webServices.managed.installSubmissionUnknownDetail')});
    } finally { if (authority()) setCheckingInstallRequests(current => current.filter(id => id !== submission.requestID)); }
  };

  const reviewInstallSubmission = (submission: ManagedInstallSubmission) => {
    if (submission.phase !== 'failed') return;
    finishTemplateClose();
    cancelDeploymentSource();
    clearInstallSource();
    setDeploymentMarketItem(submission.marketItem);
    setDeploymentSourceMode(window.redevenDesktopTemplateSources ? 'desktop_transfer' : 'remote_download');
    if (submission.sourcePreview) setInstallSourcePreview(submission.sourcePreview);
    beginTemplateInstall(submission.template);
    setWorkspacePath(submission.usesManagedWorkspace ? '' : submission.workspace);
    setManagedAccessMode(submission.accessMode);
    setInstallParameters({...submission.parameters});
    setInstallNoticeAcceptances({...submission.notices});
    setSelectedTemplateRelease(submission.release);
    setTemplateDrawerOpen(true);
    dropInstallSubmission(submission.requestID);
  };

  const installManaged = async () => {
    const template = selectedTemplate();
    if (!template || managedInstallSubmitting() || !template.available || templateRecommendationUnavailable() || !requiredNoticesAccepted(template.notices, installNoticeAcceptances()) || installedServiceForTemplate(template.template_id) || installSubmissions().some(item => item.template.service_family_id === template.service_family_id && item.phase !== 'failed') || !canManageManagedService()) return;
    const authority = serviceSession.captureAuthority();
    const prepared = installPreparation.current();
    if (!prepared) return;
    const {request, plan: review} = prepared;
    setManagedInstallSubmitting(true);
    const requestID = managedRequestID();
    const body = JSON.stringify({...request, request_id: requestID, plan_digest: review.plan_digest});
    const secretNames = new Set((template.effective_spec?.parameters ?? template.spec?.parameters ?? []).filter(parameter => parameter.type === 'secret').map(parameter => parameter.name));
    const release = selectedTemplateRelease();
    const submission: ManagedInstallSubmission = {
      sourcePreview: installSourcePreview(),
      marketItem: deploymentMarketItem(),
      requestID, serviceID: review.service_id, template, presentation: templatePresentation(template), workspace: review.workspace_path, usesManagedWorkspace: !workspacePath(), accessMode: managedAccessMode(),
      parameters: Object.fromEntries(Object.entries(request.parameters).filter(([name]) => !secretNames.has(name))), notices: {...installNoticeAcceptances()},
      release: release ? {candidate: release.candidate, parameters: {}} : null, phase: 'submitting',
    };
    batch(() => {
      setInstallSubmissions(current => [...current, submission]);
      setSearchQuery('');
      setArchiveView('active');
      // The submission owns its source candidate until receipt reconciliation.
      dismissTemplateDrawer(true);
    });
    window.requestAnimationFrame(() => {
      if (!authority() || disposed || templateDrawerOpen()) return;
      const row = pageRoot?.querySelector<HTMLElement>(`[data-managed-service-id="${submission.serviceID}"]`);
      row?.querySelector<HTMLElement>('[data-install-focus]')?.focus({preventScroll: true});
      row?.scrollIntoView?.({block: 'nearest', behavior: 'auto'});
    });
    try {
      const result = await fetchLocalApiJSON<ManagedInstallReceipt>('/_redeven_proxy/api/managed-web-services', {method: 'POST', body});
      acceptInstallReceipt(submission, result, authority);
    } catch (error) {
      if (!authority()) return;
      const rejected = error instanceof LocalApiError && error.code !== 'HTTP_ERROR' && error.status >= 400 && error.status < 500 && error.status !== 408;
      const message = rejected ? managedFailureMessage(error.code, i18n) : i18n.t('webServices.managed.installSubmissionUnknownDetail');
      patchInstallSubmission(requestID, {phase: rejected ? 'failed' : 'unknown', message});
    }
  };

	const managedAction = async (serviceID: string, action: ManagedAction | 'update', noticeRevisions: Readonly<Record<string, number>> = {}, updatePlanID = '', callbacks?: Readonly<{ onAccepted?: (operation: ManagedOperation) => void; onFailure?: (error: unknown) => boolean }>, updateOptions?: Readonly<{stop_for_update?: boolean; accept_runtime_changes?: boolean; update_parameters?: Record<string,string>}>) => {
    if (!canManageManagedService() || managedOperationActive(managedRowOperation(serviceID))) return;
    const authority = serviceSession.captureAuthority();
    const submission = managedOperations.begin(serviceID, action);
    let operationID = submission.operation_id;
    try {
		const result = await serviceSession.admit(submission, { request_id: managedRequestID(), action, accepted_notice_revisions: noticeRevisions, ...(updatePlanID ? { update_plan_id: updatePlanID, ...updateOptions } : {}) });
      if (!authority()) return;
      operationID = result.operation_id;
      const operationPromise = managedOperations.track(result);
      if (!disposed) callbacks?.onAccepted?.(result);
      await loadManaged(false);
      const operation = await operationPromise;
      if (!authority()) return;
      await loadManaged(false);
      if (operation.state !== 'succeeded') throw new LocalApiError({ code: operation.error_code, message: managedOperationFailureMessage(operation, i18n) });
      if (action === 'update') {
        notify.success(i18n.t('webServices.managed.updateComplete'), i18n.t('webServices.managed.updateCompleteMessage'));
      }
    } catch (error) {
      if (!authority()) return;
      const requestFailed = operationID === submission.operation_id;
      const errorCode = error instanceof LocalApiError ? error.code : 'UI_REQUEST_FAILED';
      const message = requestFailed ? managedFailureMessage(errorCode, i18n) : error instanceof Error ? error.message : String(error);
      if (requestFailed && !(error instanceof DOMException && error.name === 'AbortError')) {
        managedOperations.reject(submission, errorCode);
      }
      if (!authority()) return;
      if (disposed || !callbacks?.onFailure?.(error)) notify.error(managedActionFailureTitle(action, i18n), message);
    }
    finally { if (authority() && operationID) managedOperations.clear(operationID); }
  };

  const reconfigureManagedService = async (serviceID: string, request: ManagedReconfigureRequest) => {
    if (!canManageManagedService()) throw new Error(i18n.t('webServices.permission.executeRequired'));
    const authority = serviceSession.captureAuthority();
    const submission = managedOperations.begin(serviceID, 'reconfigure');
    let operationID = submission.operation_id;
    try {
      const result = await serviceSession.admit(submission, { request_id: managedRequestID(), action: 'reconfigure', reconfigure: request });
      if (!authority()) throw new DOMException('Environment retired', 'AbortError');
      operationID = result.operation_id;
      const operationPromise = managedOperations.track(result);
      await loadManaged(false);
      const operation = await operationPromise;
      if (!authority()) return;
      await loadManaged(false);
      if (operation.state !== 'succeeded') throw new Error(managedOperationFailureMessage(operation, i18n));
    } catch (error) {
      if (!authority()) throw error;
      if (operationID === submission.operation_id && !(error instanceof DOMException && error.name === 'AbortError')) managedOperations.reject(submission, error instanceof LocalApiError ? error.code : 'UI_REQUEST_FAILED');
      notify.error(managedActionFailureTitle('reconfigure', i18n), error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      if (authority() && operationID) managedOperations.clear(operationID);
    }
  };

  const reviewManagement = async (service: ManagedService) => {
    if (!canManageManagedService()) return;
    const operationCurrent = managedResource.captureAuthority();
		setManagementTarget({service,action:'restore'});
    try {
      const review = await fetchLocalApiJSON<HostManagementReview>(`/_redeven_proxy/api/managed-web-services/${encodeURIComponent(service.service_id)}/management-review`, { method: 'POST', body: '{}' });
      if (operationCurrent()) setManagementReview(review);
    } catch (error) { notify.error(i18n.t('webServices.managed.restoreManagement'), error instanceof LocalApiError ? managedFailureMessage(error.code, i18n) : error instanceof Error ? error.message : String(error)); }
  };
  const restoreManagement = async () => {
    const review = managementReview();
    if (!canManageManagedService() || !review || managementRestoreBusy()) return;
    const authority = serviceSession.captureAuthority();
    const target = managementTarget();
    setManagementRestoreBusy(true);
    try {
      await fetchLocalApiJSON(`/_redeven_proxy/api/managed-web-services/${encodeURIComponent(review.service_id)}/restore-management`, { method: 'POST', body: JSON.stringify({ saved_identity: review.saved_identity, fingerprint: review.fingerprint, confirmed: true }) });
      if (!authority()) return;
      if (!disposed && managementTarget() === target) setManagementReview(null);
      await serviceSession.refresh();
    } catch (error) { notify.error(i18n.t('webServices.managed.restoreManagement'), error instanceof LocalApiError ? managedFailureMessage(error.code, i18n) : error instanceof Error ? error.message : String(error)); }
    finally { setManagementRestoreBusy(false); }
  };

  const openManaged = async (service: ManagedService, refresh = false, temporary = false) => {
    await runOpenTransaction(
      `managed:${service.service_id}`,
      `redeven_managed_${service.service_id}`,
      i18n.t('webServices.status.opening'),
      async () => {
        const session = await resolveManagedForwardSession(service, refresh);
        return { forward: { ...session.forward, temporary_login: temporary }, appPath: session.app_path, managedEntrance:session.managed_entrance };
      },
    );
  };

  const cancelManagedOperation = async (operation: ManagedOperation | null | undefined) => {
    if (!canManageManagedService()) return;
    if (!operation || !['pending', 'running', 'cancelling'].includes(operation.state)) return;
    try {
      await managedOperations.cancel(operation);
    } catch (error) {
      notify.error(i18n.t('webServices.managed.cancelFailed'), error instanceof Error ? error.message : String(error));
    }
  };

  const templateUnavailableReason = (template: ManagedCatalogTemplate | null | undefined) => {
    switch (template?.reason_code) {
      case 'TEMPLATE_SCHEMA_UNSUPPORTED': return i18n.t('webServices.sources.upgradeRequired');
      case 'TEMPLATE_SOURCE_UNAVAILABLE':
      case 'TEMPLATE_SOURCE_DIGEST_MISMATCH': return i18n.t('webServices.sources.failed');
      case 'PLATFORM_UNSUPPORTED': return i18n.t('webServices.managed.unavailable.platform');
      case 'CATALOG_TRUST_UNAVAILABLE': return i18n.t('webServices.managed.unavailable.catalogTrust');
      case 'CATALOG_UNAVAILABLE': return i18n.t('webServices.managedCatalogUnavailable');
      case 'NESTED_DOCKER_UNSUPPORTED': return i18n.t('webServices.managed.unavailable.nestedDocker');
      case 'DOCKER_UNAVAILABLE': return i18n.t('webServices.managed.unavailable.docker');
      case 'COMPOSE_UNAVAILABLE': return i18n.t('webServices.managed.unavailable.compose');
      default: return template?.reason ?? '';
    }
  };

  createEffect(on(() => [managedResource.identity(), canManageManagedService()], () => {
    // Review candidates belong to the previous authenticated environment. Let
    // them expire there instead of sending cleanup through a new connection.
    setInstallSourcePreview(undefined);
    copyGeneration += 1;
    setCopySourcePreview(undefined);
    setTemplateSaving(false);
    setTemplateDuplicate(null);
    setGitImportOpen(false);
    setMarketSource(undefined);
    closeTemplateDrawer();
    finishTemplateClose();
    managedOperationPresentation.pruneServices(new Set());
    setCheckingInstallRequests([]);
    setManagedInstallSubmitting(false);
  }, {defer: true}));

  const installedServiceForTemplate = (templateID: string) => managedState().find((service) => (service.management_state ?? 'active') === 'active' && service.template_id === templateID);
  const templateOpenUnavailableReason = (service: ManagedService | undefined) => {
    if (!service) return '';
    if (managedOperationActive(managedRowOperation(service.service_id))) return i18n.t('webServices.managed.openUnavailableOperation');
    if (service.observed_state !== 'running') return i18n.t('webServices.managed.openUnavailableNotRunning');
    if (!canExecute()) return i18n.t('webServices.permission.executeRequired');
    if (openBusy(`managed:${service.service_id}`)) return i18n.t('webServices.status.opening');
    if (service.access_mode === 'desktop_loopback' && !desktopShellWebServiceWindowOpenAvailable()) return i18n.t('webServices.managed.openUnavailableDesktopLoopback');
    return '';
  };
  const openInstalledTemplate = (templateID: string) => {
    const service = installedServiceForTemplate(templateID);
    if (!service || templateOpenUnavailableReason(service)) return;
    void openManaged(service);
  };
  const templatePresentation = (template: ManagedCatalogTemplate): ServiceTemplatePresentation => {
    const identity = managedTemplateLocalizedIdentity(template, i18n);
    const installedService = installedServiceForTemplate(template.template_id);
    const openUnavailableReason = templateOpenUnavailableReason(installedService);
    return {
      id: template.template_id,
      name: identity.name,
      description: identity.description,
      source: template.source,
      kind: managedTemplateKind(template),
      icon: template.icon,
      deploymentLabel: managedDeploymentLabel(template.deployment, i18n),
	  defaultReleaseLabel: template.recommended_release ? releaseIdentityLabel(template.recommended_release) : undefined,
      revision: template.revision,
      diskBytes: template.disk_bytes,
      dataLocation: template.data_location,
      sourceURL: template.git_source ? `https://github.com/${template.git_source.repository}/tree/${template.git_source.commit_sha}/${template.git_source.path}` : template.source_url,
      searchText: [template.git_source?.repository, template.git_source?.path, ...Object.values(template.localizations ?? {}).flatMap(locale => [locale.name, locale.description])].join(' '),
      dockerSourceURL: template.docker_source_url,
      defaultWorkspacePath: template.default_workspace_path,
      defaultAccessMode: template.default_access_mode,
      runtimeSpec: template.effective_spec,
      hostLifecyclePlan: template.host_lifecycle_plan,
      developerPreview: template.developer_preview,
      available: template.available,
      availabilityReason: templateUnavailableReason(template),
      installed: Boolean(installedService),
      openable: Boolean(installedService) && !openUnavailableReason,
      openUnavailableReason,
      duplicateable: template.duplicateable,
      editable: template.editable,
    };
  };
  const templatePresentations = createMemo(() => {
    if (templateCollection() === 'library') return managedTemplates().filter(template => template.source !== 'builtin').map(templatePresentation);
    const discovered: ServiceTemplatePresentation[] = marketItems().map(item => {
      const locale = item.localizations[i18n.locale()] ?? item.localizations[item.default_locale];
      const installedService = installedServiceForTemplate(item.template_id);
      const openUnavailableReason = templateOpenUnavailableReason(installedService);
      return {
        id: item.template_id, adoption:item.adoption, updatedAt:item.updated_at, name: locale?.name ?? item.document_template_id, description: locale?.description ?? '',
        source: 'git', classification: item.classification, marketplace: true, kind: item.deployment as ServiceTemplateKind,
        icon: item.icon?.media_type === 'image/svg+xml' ? {...item.icon, media_type: 'image/svg+xml'} : undefined,
        deploymentLabel: managedDeploymentLabel(item.deployment as ManagedDeployment, i18n), revision: item.revision,
        defaultReleaseLabel: item.recommended_version, developerPreview: item.developer_preview,
        available: item.status === 'available', availabilityReason: item.status !== 'available' ? i18n.t('webServices.market.unavailable') : undefined,
        installed: Boolean(installedService), openable: Boolean(installedService) && !openUnavailableReason, openUnavailableReason,
        duplicateable: item.status === 'available', editable: false,
        sourceURL: `https://github.com/${item.source.repository}/tree/${item.source.commit_sha}/${item.source.path}`,
        supportedPlatforms: item.supported_platforms,
        searchText: [item.document_template_id, item.source.repository, ...Object.values(item.localizations).flatMap(locale => [locale.name, locale.description])].join(' '),
      };
    });
    return discovered.filter(item => templateCollection() === 'discover' || item.classification === templateCollection());
  });
  const templateCounts = createMemo(() => templatePresentations().reduce(
    (counts, template) => {
      if (matchesServiceTemplate(template, templateSearch())) counts[template.kind] += 1;
      return counts;
    },
    { host: 0, container: 0, compose: 0 },
  ));
  const matchingTemplates = createMemo(() => templatePresentations().filter(template =>
    (templateCategory() === 'all' || template.kind === templateCategory()) && matchesServiceTemplate(template, templateSearch()),
  ));
  const rankedTemplates = createMarketOrder(
    matchingTemplates, item => item, templateSort,
    () => `${i18n.locale()}:${templateCollection()}:${templateSearch()}:${templateCategory()}:${templateSortRevision()}`,
    () => JSON.stringify([managedResource.identity(), ctx.resourceCacheAccess?.().generation]),
  );
  const filteredTemplates = () => templateCollection() === 'library' ? matchingTemplates() : rankedTemplates();
  const deploymentIdentity = createMemo(() => {
    const template = selectedTemplate();
    if (template) return templatePresentation(template);
    const item = deploymentMarketItem();
    if (!item) return null;
    return {
      name: item.localizations[i18n.locale()]?.name ?? item.localizations[item.default_locale]?.name ?? item.document_template_id,
      kind: item.deployment, deploymentLabel: managedDeploymentLabel(item.deployment, i18n), source: 'git',
      icon: item.icon?.media_type === 'image/svg+xml' ? {...item.icon, media_type: 'image/svg+xml' as const} : undefined,
    };
  });
  const installSelection = createMemo(() => {
    const template = selectedTemplate();
    if (!templateDrawerOpen() || templateDrawerView() !== 'install' || deploymentSourceLoading() || deploymentSourceError() || !template?.available || installedServiceForTemplate(template.template_id) || installSubmissions().some(item => item.template.service_family_id === template.service_family_id && item.phase !== 'failed') || !canManageManagedService()) return null;
    const parameters = {...selectedTemplateRelease()?.parameters, ...installParameters()};
    const workspaceOnly = templateRecommendationUnavailable() || !requiredNoticesAccepted(template.notices, installNoticeAcceptances()) || (template.effective_spec?.parameters ?? template.spec?.parameters ?? []).some(parameter => parameter.required && !(parameters[parameter.name] ?? parameter.default ?? '').trim());
    if (workspaceOnly && workspacePath()) return null;
    return {
      workspaceOnly,
      identity: JSON.stringify([installReviewSession(), managedResource.identity(), ctx.resourceCacheAccess?.().generation, template.template_id, template.revision, template.source_sha256]),
      request: {source:installSource(), template_id: template.template_id, deployment: template.deployment, workspace_path: workspacePath().trim(), access_mode: managedAccessMode(), parameters: workspaceOnly ? {} : parameters, accepted_notice_revisions: workspaceOnly ? {} : acceptedNoticeRevisions(template.notices, installNoticeAcceptances()), target_release_id: selectedTemplateRelease()?.candidate.candidate_id},
    };
  });
  const installPreparation = createManagedServiceInstallPreparation(installSelection);
  const installWorkspacePath = createMemo<string>(previous => templateDrawerOpen() ? installPreparation.workspacePath() ?? workspacePath() : previous, '');
  const installPreparationError = () => {
    const error = installPreparation.error();
    if (installWorkspaceReviewLost()) return i18n.t('webServices.managed.installWorkspaceReviewLost');
    if (error instanceof LocalApiError && error.code === 'WORKSPACE_UNAVAILABLE') return i18n.t('webServices.managed.workspacePlaceholder');
    return error instanceof LocalApiError ? managedFailureMessage(error.code, i18n) : error ? i18n.t('webServices.managed.installPreparationFailed') : '';
  };
  const installWorkspaceReviewLost = () => {
    const error = installPreparation.error();
    return !workspacePath() && error instanceof LocalApiError && (error.code === 'RESOURCE_PLAN_STALE' || error.code === 'WORKSPACE_UNAVAILABLE');
  };
  const deploymentBlocker = () => {
    const code = deploymentSourceError();
    if (code) return i18n.t(code === 'TEMPLATE_SOURCE_RATE_LIMITED' ? 'webServices.sources.rateLimited' : code === 'TEMPLATE_SCHEMA_UNSUPPORTED' ? 'webServices.sources.upgradeRequired' : 'webServices.sources.failed');
    const template = selectedTemplate();
    if (template && !template.available) return templateUnavailableReason(template) || i18n.t('webServices.managed.unavailableToDeploy');
    if (template && installedServiceForTemplate(template.template_id)) return i18n.t('webServices.managed.templateInstalled');
    if (template && installSubmissions().some(item => item.template.service_family_id === template.service_family_id && item.phase !== 'failed')) return i18n.t('webServices.managed.openUnavailableOperation');
    return installPreparationError();
  };
  const retryDeployment = () => {
    const error = installPreparation.error();
    if (deploymentMarketItem() && (deploymentSourceError() || !selectedTemplate()?.available || error instanceof LocalApiError && error.code === 'TEMPLATE_SOURCE_REVIEW_STALE')) void prepareMarketDeployment();
    else if (installWorkspaceReviewLost()) installPreparation.restart();
    else installPreparation.refresh();
  };
  const workspaceUsesRecommendedPath = createMemo(() => {
    const template = selectedTemplate();
    return workspacePath() === (template?.default_workspace_path ?? "");
  });
  const workspacePickerInitialPath = createMemo(() => {
    if (!workspaceUsesRecommendedPath()) return workspacePath();
    const template = selectedTemplate();
    const recommended = template?.default_workspace_path ?? '';
    if (!recommended) return template?.workspace_roots[0]?.path ?? '/';
    const roots = [...(template?.workspace_roots ?? [])].sort((left, right) => right.path.length - left.path.length);
    return roots.find((root) => {
      const prefix = root.path.replace(/[\\/]+$/, '');
      return recommended === root.path || recommended.startsWith(`${prefix}/`) || recommended.startsWith(`${prefix}\\`);
    })?.path ?? '/';
  });
	const templateByID = (templateID: string) => (installSourcePreview()?.template.template_id === templateID ? installSourcePreview()?.template : undefined) ?? managedTemplates().find((template) => template.template_id === templateID);
	const selectedReleaseCandidate = createMemo(() => releaseCandidates()?.candidates.find((candidate) => candidate.candidate_id === selectedReleaseID()));
	const selectedReleaseDefaultKind = createMemo<ManagedReleaseDefaultKind>(() => {
		const target = releasePickerTarget();
		if (!target) return 'redeven';
		const source = target.kind === 'template' ? templateByID(target.id)?.source : target.service?.template_source;
		return source === 'builtin' ? 'redeven' : 'template';
	});
  const releasePickerService = createMemo(() => {
    const target = releasePickerTarget();
    return target?.kind === 'service' ? managedState().find((service) => service.service_id === target.id) : undefined;
  });
  const updateSelection = createMemo(() => {
    const target = releasePickerTarget();
    const candidate = selectedReleaseCandidate();
    if (target?.kind !== 'service' || !canManageManagedService() || !candidate?.selectable || candidate.verification_status !== 'verified' || candidate.is_current || candidate.relation === 'same') return null;
    return { serviceID: target.id, candidateID: candidate.candidate_id, identity: JSON.stringify([candidate.digest, candidate.integrity, candidate.tag, candidate.version, releasePickerService()?.release_status.current_release]) };
  });
  const updatePreparation = createManagedServiceUpdatePreparation(updateSelection);
  const managedUpdatePlan = updatePreparation.plan;
  const [runtimeConsent, setRuntimeConsent] = createSignal(false);
  const [updateParameters, setUpdateParameters] = createSignal<Record<string,string>>({});
  createEffect(on(() => managedUpdatePlan()?.update_plan_id, () => {
    setRuntimeConsent(false);
    setUpdateParameters({});
    if (managedUpdatePlan()?.localizations) setUpdateNoticeAcceptances({});
  }));
  const updateAdminRequired = () => managedUpdatePlan()?.requires_admin && !ctx.env()?.permissions?.can_admin && !ctx.env()?.permissions?.is_owner;
  const updateRiskIDs = createMemo(() => (managedUpdatePlan()?.risk_ids ?? []).filter(id => id !== 'non_default_release'));
  const managedUpdatePlanLoading = updatePreparation.loading;
  const updateNotices = createMemo(() => (managedUpdatePlan()?.notices ?? []).filter((notice) => managedUpdatePlan()?.accepted_notice_revisions?.[notice.id] !== notice.revision));
  const updateNoticeChecks = createMemo(() => Object.fromEntries(updateNotices().map((notice) => [notice.id, updateNoticeAcceptances()[notice.id] === notice.revision])));
  const pendingUpdateNotices = () => updateNotices().filter((notice) => notice.acknowledgement_required && !updateNoticeChecks()[notice.id]);
  const managedUpdatePlanNoticesAccepted = () => pendingUpdateNotices().length === 0;
  const releaseServiceStopped = () => releasePickerService()?.desired_state === 'stopped' && releasePickerService()?.observed_state === 'stopped';
  const managedUpdatePlanRequiresStopped = () => Boolean((managedUpdatePlan()?.requires_stopped || ['older', 'unknown'].includes(selectedReleaseCandidate()?.relation ?? '')) && !releaseServiceStopped());
  const releaseOperationActive = () => Boolean(releasePickerTarget()?.kind === 'service' && managedOperationActive(managedRowOperation(releasePickerTarget()!.id)));
  const updateError = () => {
    const error = updatePreparation.error();
    return managedUpdatePlanError() || (error instanceof LocalApiError ? managedFailureMessage(error.code ?? '', i18n) : error ? i18n.t('webServices.managed.updatePreparationFailed') : '');
  };
  const selectedVersionLabel = () => selectedReleaseCandidate()?.version || selectedReleaseCandidate()?.tag || '';
  const updateActionLabel = (version = selectedVersionLabel()) => {
    if (managedReleaseSubmitting() || releaseOperationActive()) return i18n.t('webServices.managed.operationStarting');
    if (selectedReleaseCandidate()?.verification_status === 'pending' || managedUpdatePlanLoading()) return i18n.t('webServices.managed.verifyingUpdate');
    if (selectedReleaseCandidate()?.verification_status === 'unavailable') return i18n.t('webServices.managed.releaseSelectionUnavailable');
    if (managedUpdatePlanRequiresStopped()) return i18n.t('webServices.managed.stopForUpdate', { version });
    const candidate = selectedReleaseCandidate();
    if (!candidate) return i18n.t('webServices.managed.update');
    const key = candidate?.tag_moved ? 'updateImageTo' : candidate?.relation === 'older' ? 'downgradeTo' : candidate?.relation === 'unknown' ? 'switchTo' : 'updateTo';
    return i18n.t(`webServices.managed.${key}` as EnvAppTranslationKey, { version });
  };
  const updateActionParts = createMemo(() => updateActionLabel("\uFFFC").split("\uFFFC"));
  const updateActionDisabled = () => !canManageManagedService() || !releasePickerService() || !managedUpdatePlan() || managedUpdatePlanLoading() || managedReleaseSubmitting() || releaseOperationActive() || !managedUpdatePlanNoticesAccepted() || (managedUpdatePlanRequiresStopped() && releasePickerService()?.actions?.stop?.available === false) || Boolean(updateAdminRequired()) || Boolean(managedUpdatePlan()?.requires_runtime_consent && !runtimeConsent()) || Boolean(managedUpdatePlan()?.missing_parameters?.some(parameter => !updateParameters()[parameter.name]?.trim()));
  const focusUpdateNotices = () => {
    const checkbox = document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input[type="checkbox"]:not(:checked)');
    checkbox?.scrollIntoView({ block: 'nearest' });
    checkbox?.focus({ preventScroll: true });
  };
	const installReleaseRiskHints = createMemo(() => {
		const selected = selectedTemplateRelease()?.candidate;
		if (selected) return releaseRiskHintIDs(selected, selectedTemplate()?.source === 'builtin' ? 'redeven' : 'template');
		const template = selectedTemplate();
		const release = template?.recommended_release;
		if (!release || release.kind === 'none') return [];
		const value = (release.version || release.tag || '').replace(/^v/u, '');
		const semantic = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(value);
		return [
			...(release.kind === 'npm' ? ['npm_lifecycle_scripts'] : []),
			...(semantic && value.includes('-') ? ['preview_release'] : []),
			...(!semantic ? ['version_order_unknown'] : []),
		];
	});
	const closeReleasePicker = () => {
    releasePickerSession += 1;
    setManagedReleaseSubmitting(false);
		releasePickerGeneration += 1;
		releasePickerRequest?.abort();
		releasePickerRequest = null;
		if (releaseVerificationTimer !== undefined) clearTimeout(releaseVerificationTimer);
		releaseVerificationTimer = undefined;
		queuedReleaseVerifications.clear();
		attemptedVisibleReleaseVerifications.clear();
		resetReleaseRequestFeedback();
		setReleaseCandidatesLoading(false);
		setReleasePickerTarget(null);
		setReleaseCandidates(null);
		setReleaseCandidatesError('');
		setSelectedReleaseID('');
		setManagedUpdatePlanError('');
		setUpdateNoticeAcceptances({});
		setReleaseQuery('');
		setReleaseLookupError('');
		exactReleaseRows = [];
		setReleaseFilter('all');
	};
	const beginReleasePickerRequest = (target: ManagedReleasePickerTarget) => {
		releasePickerRequest?.abort();
		const controller = new AbortController();
		releasePickerRequest = controller;
		const generation = ++releasePickerGeneration;
		const isCurrent = () => {
			const current = releasePickerTarget();
			return !controller.signal.aborted && releasePickerGeneration === generation && current?.kind === target.kind && current.id === target.id;
		};
		return { controller, isCurrent };
	};
	const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError';
	const flushVisibleReleaseVerifications = () => {
		releaseVerificationTimer = undefined;
		const target = releasePickerTarget();
		if (!target || releaseCandidatesLoading()) return;
		const selectedID = selectedReleaseID();
		const candidateIDs = [
			...(queuedReleaseVerifications.has(selectedID) ? [selectedID] : []),
			...Array.from(queuedReleaseVerifications).filter((candidateID) => candidateID !== selectedID),
		].slice(0, 20);
		if (candidateIDs.length === 0) return;
		candidateIDs.forEach((candidateID) => {
			queuedReleaseVerifications.delete(candidateID);
			attemptedVisibleReleaseVerifications.add(candidateID);
		});
		setReleaseVerificationQueuedIDs(Array.from(queuedReleaseVerifications));
		setReleaseVerificationActiveIDs(candidateIDs);
		void loadReleaseCandidates(target, 'verify', { candidateIDs });
	};
	const scheduleVisibleReleaseVerification = (candidateIDs: string[]) => {
		for (const candidateID of candidateIDs) {
			if (!attemptedVisibleReleaseVerifications.has(candidateID)) queuedReleaseVerifications.add(candidateID);
		}
		setReleaseVerificationQueuedIDs(Array.from(queuedReleaseVerifications));
		if (!releaseCandidatesLoading() && queuedReleaseVerifications.size > 0) setReleaseRequestPhase('verification_queued');
		if (releaseVerificationTimer !== undefined || queuedReleaseVerifications.size === 0) return;
		releaseVerificationTimer = setTimeout(flushVisibleReleaseVerifications, 50);
	};
	const prioritizeReleaseVerification = (candidateID: string) => {
		if (releaseVerificationActiveIDs().includes(candidateID)) return;
		attemptedVisibleReleaseVerifications.delete(candidateID);
		queuedReleaseVerifications.add(candidateID);
		setReleaseVerificationQueuedIDs(Array.from(queuedReleaseVerifications));
		if (releaseCandidatesLoading()) return;
		setReleaseRequestPhase('verification_queued');
		if (releaseVerificationTimer !== undefined) clearTimeout(releaseVerificationTimer);
		releaseVerificationTimer = setTimeout(flushVisibleReleaseVerifications, 0);
	};

	const loadReleaseCandidates = async (
		target = releasePickerTarget(),
		action: 'open' | 'refresh' | 'continue' | 'verify' | 'lookup' = 'open',
		options: Readonly<{ cursorID?: string; candidateIDs?: string[]; tag?: string }> = {},
	) => {
		if (!target) return;
		const request = beginReleasePickerRequest(target);
		let refreshAfterOpen = false;
		let requestFailed = false;
		const requestPhase = action === 'open' ? 'initial' : action === 'refresh' ? 'refresh' : action === 'continue' ? 'load_more' : action === 'lookup' ? 'lookup' : 'verification';
		startReleaseRequestFeedback(requestPhase);
		if (action !== 'verify') setReleaseVerificationActiveIDs([]);
		setReleaseCandidatesLoading(true);
		setReleaseCandidatesError('');
		if (action === 'open' || action === 'refresh' || action === 'lookup') setReleaseLookupError('');
		try {
			const endpoint = target.kind === 'template'
				? `/_redeven_proxy/api/managed-web-service-templates/${encodeURIComponent(target.id)}/release-candidates`
				: `/_redeven_proxy/api/managed-web-services/${encodeURIComponent(target.id)}/release-candidates`;
			const result = await fetchLocalApiJSON<ManagedReleaseCandidateResult>(endpoint, {
				method: 'POST',
				signal: request.controller.signal,
				body: JSON.stringify({
					action,
          source: target.kind === 'template' && installSourcePreview()?.template.template_id === target.id ? installSource() : undefined,
					parameters: target.kind === 'template' ? releaseSecretParameters() : undefined,
					cursor_id: options.cursorID,
					candidate_ids: options.candidateIDs,
					tag: options.tag,
				}),
			});
			if (!request.isCurrent() || (action === 'lookup' && options.tag !== releaseQuery().trim())) return;
			const previousSelectionID = selectedReleaseID();
			const previousSelection = releaseCandidates()?.candidates.find((candidate) => candidate.candidate_id === previousSelectionID);
			if (action === 'open' || (action === 'refresh' && result.check_status === 'fresh')) exactReleaseRows = [];
			if (result.lookup_candidate) exactReleaseRows = [result.lookup_candidate, ...exactReleaseRows.filter(row => row.candidate_id === previousSelectionID && row.tag !== result.lookup_candidate?.tag)];
			const extras = exactReleaseRows.filter(row => !result.candidates.some(candidate => candidate.tag === row.tag && candidate.verification_status === 'verified'));
			const rows = extras.length ? [...extras, ...result.candidates.filter(candidate => !extras.some(row => row.tag === candidate.tag))] : result.candidates;
			const refreshedSelection = previousSelection
				? rows.find((candidate) => candidate.candidate_id === previousSelectionID)
					?? rows.find((candidate) => managedReleaseCandidateIdentity(candidate) === managedReleaseCandidateIdentity(previousSelection))
				: undefined;
			batch(() => {
				setReleaseCandidates({ ...result, candidates: rows });
				if (result.lookup_candidate && releaseFilter() !== 'all' && result.lookup_candidate.channel !== releaseFilter()) setReleaseFilter('all');
				if (previousSelection) setSelectedReleaseID(refreshedSelection?.candidate_id ?? '');
			});
			if (target.kind === 'template') {
				const recommendation = result.candidates.find((candidate) => candidate.recommendation_status === 'unavailable' || candidate.recommendation_status === 'available');
				if (recommendation?.recommendation_status === 'unavailable') setTemplateRecommendationUnavailable(true);
				if (recommendation?.recommendation_status === 'available') setTemplateRecommendationUnavailable(false);
			}
			const recommended = target.kind === 'template'
				? result.candidates.find((candidate) => candidate.selectable && candidate.is_recommended)
				: undefined;
			if (action === 'open' && !selectedReleaseID() && recommended) setSelectedReleaseID(recommended.candidate_id);
			refreshAfterOpen = action === 'open' && result.check_status === 'stale';
		} catch (error) {
			if (isAbortError(error) && action === 'verify') {
				for (const candidateID of options.candidateIDs ?? []) {
					attemptedVisibleReleaseVerifications.delete(candidateID);
				}
			}
			if (request.isCurrent() && !isAbortError(error)) {
				requestFailed = true;
				if (action !== 'lookup') setReleaseCandidatesError(releaseSourceErrorLabel(error, i18n));
				else if (options.tag === releaseQuery().trim()) setReleaseLookupError(releaseSourceErrorLabel(error, i18n));
			}
		} finally {
			if (request.isCurrent()) {
				releasePickerRequest = null;
				if (refreshAfterOpen) {
					void loadReleaseCandidates(target, 'refresh');
				} else {
					setReleaseCandidatesLoading(false);
					if (action === 'verify') setReleaseVerificationActiveIDs([]);
					if (queuedReleaseVerifications.size > 0 && releaseVerificationTimer === undefined) {
						setReleaseRequestPhase('verification_queued');
						releaseVerificationTimer = setTimeout(flushVisibleReleaseVerifications, 0);
					} else if (requestFailed) {
						setReleaseRequestPhase('idle');
					} else {
						finishReleaseRequestFeedback();
					}
				}
			}
		}
	};

	const openTemplateReleasePicker = (templateID: string) => {
		const template = templateByID(templateID);
		if (!template) return;
		const authTokenParameter = template.spec?.host?.npm?.auth_token_parameter;
		const target: ManagedReleasePickerTarget = { kind: 'template', id: templateID, name: managedTemplateLocalizedIdentity(template, i18n).name, authTokenParameter };
		queuedReleaseVerifications.clear();
		attemptedVisibleReleaseVerifications.clear();
		setReleaseVerificationQueuedIDs([]);
		setReleaseVerificationActiveIDs([]);
		setReleasePickerTarget(target);
		setReleaseSecretParameters({});
		if (!authTokenParameter) void loadReleaseCandidates(target, 'open');
	};

	const openServiceReleasePicker = (service: ManagedService) => {
    closeReleasePicker();
		const target: ManagedReleasePickerTarget = { kind: 'service', id: service.service_id, name: managedServiceLocalizedIdentity(service, i18n).name, service };
		queuedReleaseVerifications.clear();
		attemptedVisibleReleaseVerifications.clear();
		setReleaseVerificationQueuedIDs([]);
		setReleaseVerificationActiveIDs([]);
		setReleasePickerTarget(target);
		setReleaseSecretParameters({});
		void loadReleaseCandidates(target, 'open');
	};

	const releaseSelectionActionLabel = (readyKey: EnvAppTranslationKey) => {
		const candidate = selectedReleaseCandidate();
		if (candidate?.verification_status === 'pending') return i18n.t('webServices.managed.releaseSelectionPending');
		if (candidate?.verification_status === 'unavailable') return i18n.t('webServices.managed.releaseSelectionUnavailable');
		return i18n.t(readyKey);
	};

  const submitManagedUpdatePlan = async () => {
    const target = releasePickerTarget();
    const plan = managedUpdatePlan();
    if (target?.kind !== 'service' || !plan || updateActionDisabled()) return;
    if (plan.expires_at_unix_ms <= Date.now()) { updatePreparation.refresh(); return; }
    const session = releasePickerSession;
    const stopping = managedUpdatePlanRequiresStopped();
    setManagedReleaseSubmitting(true);
    setManagedUpdatePlanError('');
    await managedAction(target.id, 'update', acceptedNoticeRevisions(updateNotices(), updateNoticeChecks()), plan.update_plan_id, {
      onAccepted: (operation) => {
          setOperationReleases(current => ({ ...current, [operation.operation_id]: { current: releaseIdentityLabel(plan.current_release), target: releaseIdentityLabel(plan.target_release) } }));
          if (session === releasePickerSession) { closeReleasePicker(); setManagementTarget({ service: target.service!, action: 'inspect' }); }
      },
      onFailure: (error) => {
        if (session !== releasePickerSession) return false;
        const code = error instanceof LocalApiError ? error.code : 'UI_REQUEST_FAILED';
        setManagedUpdatePlanError(managedFailureMessage(code, i18n));
        if (['UPDATE_PLAN_EXPIRED', 'UPDATE_PLAN_STALE', 'NOTICE_ACKNOWLEDGEMENT_STALE', 'NOTICE_ACKNOWLEDGEMENT_REQUIRED'].includes(code)) updatePreparation.refresh();
        return true;
      },
    }, {stop_for_update: stopping || undefined, accept_runtime_changes: plan.requires_runtime_consent || undefined, update_parameters: plan.missing_parameters?.length ? updateParameters() : undefined});
    if (session === releasePickerSession) setManagedReleaseSubmitting(false);
  };

  const openTemplateCatalog = () => {
    finishTemplateClose();
    setInstallReviewSession(value => value + 1);
    setManagedInstallSubmitting(false);
    setTemplateDrawerView('catalog');
    setSelectedTemplateID(null);
    setTemplateDraft(null);
    setTemplateValidationVisible(false);
    setInstallNoticeAcceptances({});
    setTemplateDrawerOpen(true);
  };

  const returnToTemplateCatalog = () => {
    cancelDeploymentSource();
    clearInstallSource();
    setInstallReviewSession(value => value + 1);
    setTemplateDrawerView('catalog');
    setSelectedTemplateID(null);
    setTemplateDraft(null);
    setTemplateValidationVisible(false);
    setInstallNoticeAcceptances({});
    setTemplateRecommendationUnavailable(false);
    queueMicrotask(() => templateDrawerElement?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.focus());
  };

	const beginTemplateInstall = (template: ManagedCatalogTemplate, preserveRelease = false) => {
    finishTemplateClose();
    setInstallReviewSession(value => value + 1);
    setManagedInstallSubmitting(false);
		if (!preserveRelease) {
			setSelectedTemplateRelease(null);
			setTemplateRecommendationUnavailable(false);
		}
    setSelectedTemplateID(template.template_id);
    setCatalogTemplateID(template.template_id);
		setInstallParameters({});
    setWorkspacePath(template.default_workspace_path ?? "");
    setManagedAccessMode(template.default_access_mode || 'unified_proxy');
    setInstallNoticeAcceptances({});
    setTemplateDrawerView('install');
    setTemplateDrawerOpen(true);
  };

  const prepareMarketDeployment = async () => {
    const item = deploymentMarketItem();
    if (!item || deploymentSourceLoading() || !canManageManagedService()) return;
    const authority = managedResource.captureAuthority();
    const controller = new AbortController();
    deploymentSourceController?.abort();
    deploymentSourceController = controller;
    const hadPreview = Boolean(installSourcePreview());
    batch(() => { setDeploymentSourceLoading(true); setDeploymentSourceError(''); });
    try {
      const preview = await inspectTemplateSource({source: item.source, expected: {repository_id: item.source.repository_id, commit_sha: item.source.commit_sha, sha256: item.sha256}, mode: deploymentSourceMode(), token: deploymentSourceToken()}, controller.signal);
      if (controller.signal.aborted || deploymentSourceController !== controller || !authority() || disposed) return;
      batch(() => {
        clearInstallSource();
        setInstallSourcePreview(preview);
        if (!hadPreview) beginTemplateInstall(preview.template);
        setDeploymentSourceToken('');
      });
    } catch (error) {
      if (!controller.signal.aborted && authority() && !disposed) setDeploymentSourceError(error instanceof LocalApiError ? error.code : 'TEMPLATE_SOURCE_UNAVAILABLE');
    } finally {
      if (deploymentSourceController === controller) { deploymentSourceController = undefined; setDeploymentSourceLoading(false); }
    }
  };

  const beginMarketDeployment = (item: MarketTemplate) => {
    cancelDeploymentSource();
    clearInstallSource();
    batch(() => {
      setDeploymentMarketItem(item);
      setDeploymentSourceMode(window.redevenDesktopTemplateSources ? 'desktop_transfer' : 'remote_download');
      setSelectedTemplateID(null);
      setTemplateDrawerView('install');
      setTemplateDrawerOpen(true);
    });
    void prepareMarketDeployment();
  };

	const confirmReleaseSelection = () => {
		const target = releasePickerTarget();
		const candidate = selectedReleaseCandidate();
		if (target?.kind !== 'template' || !candidate || !candidate.selectable) return;
		const template = templateByID(target.id);
		if (!template) return;
		setSelectedTemplateRelease({ candidate, parameters: releaseSecretParameters() });
		setTemplateRecommendationUnavailable(false);
		closeReleasePicker();
		beginTemplateInstall(template, true);
	};

  const beginTemplateCreate = (kind: 'host' | 'container' | 'compose') => {
    setTemplateDraft(emptyTemplateDraft(kind));
    setTemplateValidationVisible(false);
    setTemplateDrawerView('editor');
  };

  const beginTemplateDuplicate = (template: ManagedCatalogTemplate) => {
    const identity = managedTemplateLocalizedIdentity(template, i18n);
    copyRequestID = managedRequestID();
    setTemplateDuplicate(template);
    setTemplateDuplicateName(i18n.t('webServices.managed.copyName', { name: identity.name }));
  };

  const beginTemplateEdit = (template: ManagedCatalogTemplate) => {
    if (!template.editable) return;
    finishTemplateClose();
    setTemplateDraft(draftFromTemplate(template));
    setTemplateValidationVisible(false);
    setTemplateDrawerView('editor');
  };

  const templateDraftErrors = createMemo(() => {
    const draft = templateDraft();
    return draft ? validateTemplateDraft(draft) : {};
  });

  const saveTemplate = async () => {
    const draft = templateDraft();
    if (!draft || !canManageManagedService()) return;
    const errors = validateTemplateDraft(draft);
    const firstInvalidField = (Object.keys(errors) as TemplateEditorField[])[0];
    if (firstInvalidField) {
      setTemplateValidationVisible(true);
      queueMicrotask(() => document.querySelector<HTMLElement>(`[data-template-field="${firstInvalidField}"]`)?.focus());
      return;
    }
    setTemplateSaving(true);
    try {
      const body = templateRequestFromDraft(draft, managedRequestID());
      if (draft.templateID) {
        await fetchLocalApiJSON(`/_redeven_proxy/api/managed-web-service-templates/${encodeURIComponent(draft.templateID)}`, { method: 'PUT', body: JSON.stringify(body) });
      } else {
        await fetchLocalApiJSON('/_redeven_proxy/api/managed-web-service-templates', { method: 'POST', body: JSON.stringify(body) });
      }
      await loadManaged(true);
      setTemplateDraft(null);
      setTemplateValidationVisible(false);
      setTemplateDrawerView('catalog');
      setTemplateCollection('library');
      setTemplateCategory('all');
      setTemplateSearch('');
      notify.success(i18n.t('webServices.managed.templateSaved'), i18n.t('webServices.managed.templateSavedMessage'));
    } catch (error) {
      const message = error instanceof Error && error.message === 'TEMPLATE_ENV_INVALID' ? i18n.t('webServices.managed.environmentInvalid') : error instanceof Error ? error.message : String(error);
      notify.error(i18n.t('webServices.managed.templateSaveFailed'), message);
    } finally { setTemplateSaving(false); }
  };

  const duplicateTemplate = async () => {
    const source = templateDuplicate();
    if (!source || !templateDuplicateName().trim() || !canManageManagedService()) return;
    setTemplateSaving(true);
    const identity = JSON.stringify([managedResource.identity(), ctx.resourceCacheAccess?.().generation]);
    const generation = copyGeneration;
    const active = () => !disposed && generation === copyGeneration && identity === JSON.stringify([managedResource.identity(), ctx.resourceCacheAccess?.().generation]);
    try {
      const preview = copySourcePreview();
      const copied = await fetchLocalApiJSON<ManagedCatalogTemplate>(`/_redeven_proxy/api/managed-web-service-templates/${encodeURIComponent(source.template_id)}/duplicate`, { method: 'POST', body: JSON.stringify({ request_id: copyRequestID || managedRequestID(), name: templateDuplicateName().trim(), ...(preview ? {source:{candidate_id:preview.candidate_id,sha256:preview.sha256,expected_sha256:preview.expected_sha256}} : {}) }) });
      if (!active()) return;
      clearCopySource();
      setTemplateCollection('library'); setTemplateCategory('all'); setTemplateSearch('');
      setCatalogTemplateID(copied.template_id);
      beginTemplateEdit(copied);
      setTemplateDuplicate(null);
      setTemplateDuplicateName('');
      await loadManaged(true);
      if (!active()) return;
      notify.success(i18n.t('webServices.managed.templateDuplicated'), i18n.t('webServices.managed.templateDuplicatedMessage'));
    } catch (error) {
      if (!active()) return;
      notify.error(i18n.t('webServices.managed.templateDuplicateFailed'), error instanceof Error ? error.message : String(error));
    } finally { if (active()) setTemplateSaving(false); }
  };

  const deleteTemplate = async () => {
    const target = templateDelete();
    if (!target || !canManageManagedService()) return;
    setTemplateSaving(true);
    try {
      await fetchLocalApiJSON(`/_redeven_proxy/api/managed-web-service-templates/${encodeURIComponent(target.template_id)}`, { method: 'DELETE' });
      setTemplateDelete(null);
      await loadManaged(true);
      notify.success(i18n.t('webServices.managed.templateDeleted'), i18n.t('webServices.managed.templateDeletedMessage'));
    } catch (error) {
      notify.error(i18n.t('webServices.managed.templateDeleteFailed'), error instanceof Error ? error.message : String(error));
    } finally { setTemplateSaving(false); }
  };

  const loadManagedLogs = async (serviceID: string) => {
    try { const result = await fetchLocalApiJSON<{ lines: string[] }>(`/_redeven_proxy/api/managed-web-services/${encodeURIComponent(serviceID)}/logs`, { method: 'GET' }); setManagedLogIsHost(managedState().find((service) => service.service_id === serviceID)?.deployment === 'host'); setManagedLogs(result.lines ?? []); }
    catch (error) { notify.error(i18n.t('webServices.notifications.failedToOpenTitle'), error instanceof Error ? error.message : String(error)); }
  };

  // Filtered and sorted services
  const unmanagedForwards = createMemo(() => {
    const managedForwardIDs = new Set(managedState().map((service) => service.forward_id));
    return (forwardResource.data() ?? []).filter((forward) => !managedForwardIDs.has(forward.forward_id));
  });

  const filteredForwards = createMemo(() => {
    const query = searchQuery().trim().toLowerCase();
    const list = archiveView() === 'active' ? unmanagedForwards() : [];

    // Filter by search query
    const filtered = query
      ? list.filter((f) => {
          const hay = `${f.name ?? ''}\n${f.description ?? ''}\n${forwardDefaultURL(f)}\n${f.forward_id ?? ''}`.toLowerCase();
          return hay.includes(query);
        })
      : list;

    return [...filtered].sort((a, b) => a.created_at_unix_ms - b.created_at_unix_ms || a.forward_id.localeCompare(b.forward_id));
  });

  const filteredManagedServices = createMemo(() => {
    const query = searchQuery().trim().toLowerCase();
    return managedState().filter((service) => (service.management_state ?? 'active') === archiveView()).filter((service) => !query || `${service.name}\n${service.description ?? ''}\n${service.workspace_path}\n${service.template_id}`.toLowerCase().includes(query));
  });
  const managedServicesByID = createMemo(() => new Map(managedState().map((service) => [service.service_id, service])));
  const managementService = createMemo(() => {
    const target = managementTarget();
    return target ? managedServicesByID().get(target.service.service_id) ?? target.service : null;
  });
  const managementPresentationService = createMemo<ManagedService | null>((previous) => managementService() ?? previous, null);
  const managementPresentationOperation = createMemo<ManagedOperation | null>((previous) => {
    const service = managementService();
    return service ? managedPresentedOperation(service.service_id) : previous;
  }, null);
  const filteredManagedServiceIDs = createMemo(() => filteredManagedServices().map((service) => service.service_id));
  const managedServiceForID = (serviceID: string) => managedServicesByID().get(serviceID) ?? null;

  createEffect(() => {
    const serviceID = focusedManagedServiceID();
    if (!serviceID) return;
    const service = managedState().find((item) => item.service_id === serviceID);
    if (!service) return;
    setSearchQuery(service.name);
    removeUIStorageItem('webServices:focus');
    setFocusedManagedServiceID('');
    window.requestAnimationFrame(() => {
      const card = Array.from(document.querySelectorAll<HTMLElement>('[data-managed-service-id]'))
        .find((item) => item.dataset.managedServiceId === serviceID);
      card?.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    });
  });

  const [openRequests, setOpenRequests] = createSignal<Record<string, string>>({});
  const [openErrors, setOpenErrors] = createSignal<Record<string, string>>({});
  const openBusy = (id: string) => Object.prototype.hasOwnProperty.call(openRequests(), id);
  const openStatus = (id: string) => openRequests()[id] ?? '';
  const addressOpening = () => openBusy('new-session');

  // Create dialog state
  const [createOpen, setCreateOpen] = createSignal(false);
  const [createLoading, setCreateLoading] = createSignal(false);

  // Delete dialog state
  const [deleteID, setDeleteID] = createSignal<string | null>(null);
  const [deleting, setDeleting] = createSignal(false);

  createEffect(() => {
    managedResource.identity();
    const active = activation.active(); activation.activationSeq();
    if (managedResource.ready() && permissionReady() && canRead() && active) void loadManaged();
    if (permissionReady() && !canRead()) managedResource.invalidate(true);
  });
  onCleanup(() => {
    managedLoadGeneration += 1;
    clearCopySource();
    managedOperationPresentation.dispose();
  });

  createEffect(() => {
    if (!props.settingsOnly || settingsHost?.target()?.section !== 'services') return;
    const id = settingsHost.target()?.resource;
    const service = managedState().find(item => item.service_id === id);
    if (service && !untrack(visitedSettingsServices).some(item => item.service_id === id)) setVisitedSettingsServices(items => [...items, service]);
    if (untrack(managedSettingsService)?.service_id !== service?.service_id) setManagedSettingsService(service ?? null);
  });

  const settingsListPending = () => !permissionReady() || (canRead() &&
    (managedLoading() || managedResource.restoring() || (managedResource.data() === undefined && !managedResource.snapshot().error)));
  const settingsListFailed = () => !settingsListPending() && canRead() && Boolean(managedResource.snapshot().error);
  const settingsListReady = () => !settingsListPending() && canRead() && !settingsListFailed();

  // Duplicate display names keep their real workspace/instance identity visible.
  const settingsServiceDescription = (service: ManagedService) => managedState().filter(item => managedServicePresentation(item, i18n).name === managedServicePresentation(service, i18n).name).length > 1
    ? service.workspace_path || service.service_id : undefined;

  // Create service handler
  const doCreate = async (target: string, name: string, description: string, accessMode: WebServiceAccessMode) => {
    if (!canExecute()) return;
    if (!target) {
      notify.error(i18n.t('webServices.notifications.missingTargetTitle'), i18n.t('webServices.notifications.missingTargetMessage'));
      return;
    }
    setCreateLoading(true);
    try {
      await fetchLocalApiJSON('/_redeven_proxy/api/forwards', {
        method: 'POST',
        body: JSON.stringify({ target, name, description, access_mode: accessMode }),
      });
      setCreateOpen(false);
      bumpRefresh();
      notify.success(
        i18n.t('webServices.notifications.serviceAddedTitle'),
        name ? i18n.t('webServices.notifications.serviceAddedMessageWithName', { name }) : i18n.t('webServices.notifications.serviceAddedMessage'),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      notify.error(i18n.t('webServices.notifications.failedToAddTitle'), msg);
    } finally {
      setCreateLoading(false);
    }
  };

  const resolveCurrentForward = async (forward: PortForward): Promise<PortForward> => {
    if (!forwardResource.ready()) throw new DOMException('Resource identity is pending', 'AbortError');
    const operationCurrent = forwardResource.captureAuthority();
    const current = (forwardResource.snapshot().stale || forwardResource.snapshot().refreshing)
      ? (await refreshForwards()).find(item => item.forward_id === forward.forward_id) : forward;
    if (!operationCurrent()) throw new DOMException('Resource scope changed', 'AbortError');
    if (!current) throw new Error(i18n.t('webServices.errors.loadFailedPrefix'));
    return current;
  };
  const reviewForward = async (forward: PortForward, action: 'edit' | 'delete') => {
    const id = forward.forward_id;
    if (openBusy(id)) return;
    setOpenRequests(current => ({ ...current, [id]: i18n.t('webServices.status.updating') }));
    try {
      const current = await resolveCurrentForward(forward);
      if (action === 'edit') setForwardMetadataTarget({ mode: 'edit', forward: current });
      else setDeleteID(current.forward_id);
    } catch (error) {
      notify.error(i18n.t('webServices.errors.loadFailedPrefix'), error instanceof Error ? error.message : String(error));
    } finally {
      setOpenRequests(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
    }
  };

  // Delete service handler
  const doDelete = async (id: string) => {
    if (!canExecute()) return;
    const fid = String(id ?? '').trim();
    if (!fid) return;
    setDeleting(true);
    try {
      if (forwardResource.snapshot().stale && !(await refreshForwards()).some(item => item.forward_id === fid)) return;
      await fetchLocalApiJSON(`/_redeven_proxy/api/forwards/${encodeURIComponent(fid)}`, { method: 'DELETE' });
      bumpRefresh();
      notify.success(i18n.t('webServices.notifications.serviceDeletedTitle'), i18n.t('webServices.notifications.serviceDeletedMessage'));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      notify.error(i18n.t('webServices.notifications.failedToDeleteTitle'), msg);
    } finally {
      setDeleting(false);
      setDeleteID(null);
    }
  };

  const runOpenTransaction = async (
    transactionID: string,
    popupName: string,
    initialStatus: string,
    resolveTarget: () => Promise<Readonly<{ forward: PortForward; appPath: string; managedEntrance?: ManagedWebEntranceContext }>>,
  ) => {
    if (openBusy(transactionID)) return;
    const setStatus = (status: string) => setOpenRequests((current) => ({ ...current, [transactionID]: status }));
    const finish = () => setOpenRequests((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== transactionID)));
    setStatus(initialStatus);
    setOpenErrors((current) => ({ ...current, [transactionID]: '' }));
    const current = forwardResource.captureAuthority();
    try {
      await openWebServiceTarget({ i18n, popupName, setStatus, resolveTarget, assertCurrent: () => {
        if (!current()) throw new DOMException(i18n.t('webServices.errors.missingEnvContext'), 'AbortError');
      } });
      bumpRefresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setOpenErrors((current) => ({ ...current, [transactionID]: msg }));
      notify.error(i18n.t('webServices.notifications.failedToOpenTitle'), msg);
    } finally {
      finish();
    }
  };

  // Open service handler
  const doOpen = async (f: PortForward, appPath = f.default_app_path || '/') => {
    const fid = String(f?.forward_id ?? '').trim();
    if (!fid) return;
    await runOpenTransaction(
      fid,
      `redeven_web_service_${fid}`,
      i18n.t('webServices.status.opening'),
      async () => {
        const current = await resolveCurrentForward(f);
        return { forward: current, appPath: current.default_app_path || appPath };
      },
    );
  };

  const doOpenAddress = async () => {
    const target = address().trim();
    if (addressOpening()) return;
    if (!isSupportedWebServiceTarget(target)) {
      setAddressValidationVisible(true);
      return;
    }
    setAddressValidationVisible(false);
    await runOpenTransaction(
      'new-session',
      '_blank',
      i18n.t('webServices.status.creatingSession'),
      async () => {
        const current = forwardResource.captureAuthority();
        const session = await requestAddressSession(target);
        if (!current()) throw new DOMException(i18n.t('webServices.errors.missingEnvContext'), 'AbortError');
        setRecentSession(session);
        setAddress(new URL(session.app_path, session.forward.target_url).toString());
        return { forward: session.forward, appPath: session.app_path, managedEntrance:session.managed_entrance };
      },
    );
  };

  const doSaveRecentSession = async (session: ForwardSession, target: string, name: string, description: string, accessMode: WebServiceAccessMode) => {
    if (!session.ephemeral || forwardMetadataSaving()) return;
    setForwardMetadataSaving(true);
    try {
      const forward = await fetchLocalApiJSON<PortForward>(`/_redeven_proxy/api/forward-sessions/${encodeURIComponent(session.forward.forward_id)}/save`, {
        method: 'POST',
        body: JSON.stringify({ target, name, description, access_mode: accessMode }),
      });
      setRecentSession({ ...session, forward, app_path: forward.default_app_path || '/', ephemeral: false });
      setForwardMetadataTarget(null);
      bumpRefresh();
      notify.success(i18n.t('webServices.notifications.sessionSavedTitle'), i18n.t('webServices.notifications.sessionSavedMessage', { name }));
    } catch (error) {
      notify.error(i18n.t('webServices.notifications.failedToSaveTitle'), error instanceof Error ? error.message : String(error));
    } finally {
      setForwardMetadataSaving(false);
    }
  };

  const doUpdateForwardMetadata = async (forward: PortForward, target: string, name: string, description: string, accessMode: WebServiceAccessMode) => {
    if (forwardMetadataSaving()) return;
    setForwardMetadataSaving(true);
    try {
      await fetchLocalApiJSON<PortForward>(`/_redeven_proxy/api/forwards/${encodeURIComponent(forward.forward_id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ target, name, description, access_mode: accessMode }),
      });
      setForwardMetadataTarget(null);
      bumpRefresh();
      notify.success(i18n.t('webServices.notifications.serviceUpdatedTitle'), i18n.t('webServices.notifications.serviceUpdatedMessage', { name }));
    } catch (error) {
      notify.error(i18n.t('webServices.notifications.failedToUpdateTitle'), error instanceof Error ? error.message : String(error));
    } finally {
      setForwardMetadataSaving(false);
    }
  };

  const submitForwardMetadata = (targetURL: string, name: string, description: string, accessMode: WebServiceAccessMode) => {
    const target = forwardMetadataTarget();
    if (!target) return;
    if (target.mode === 'save') void doSaveRecentSession(target.session, targetURL, name, description, accessMode);
    else void doUpdateForwardMetadata(target.forward, targetURL, name, description, accessMode);
  };

  // Find the service being deleted for the confirmation dialog
  const deleteTarget = createMemo(() => {
    const id = deleteID();
    if (!id) return null;
    return forwardResource.data()?.find((f) => f.forward_id === id) ?? null;
  });

  const forwardMetadataDialog = createMemo(() => {
    const target = forwardMetadataTarget();
    if (!target) return null;
    if (target.mode === 'save') {
      const forward = target.session.forward;
      return {
        mode: target.mode,
        editorKey: forward.forward_id,
        initialName: forward.name || new URL(forward.target_url).host,
        initialDescription: forward.description,
        initialAccessMode: forward.access_mode || 'unified_proxy',
        targetURL: target.session.app_path === '/' ? forward.target_url : new URL(target.session.app_path, forward.target_url).toString(),
      } as const;
    }
    return {
      mode: target.mode,
      editorKey: target.forward.forward_id,
      initialName: target.forward.name,
      initialDescription: target.forward.description,
      initialAccessMode: target.forward.access_mode || 'unified_proxy',
      targetURL: forwardDefaultURL(target.forward),
    } as const;
  });

  return (
    <div ref={pageRoot} {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS} class={props.settingsOnly ? 'redeven-settings-stack' : cn('web-services flex h-full min-h-0 flex-col overflow-hidden', redevenSurfaceRoleClass('main'))}>
      <Show when={props.settingsOnly} fallback={<>
      <WebServicesHeader actions={<>

            <Button
              size="md"
              variant="outline"
              onClick={openTemplateCatalog}
              disabled={managedLoading() || (permissionReady() && !canRead())}
              class={cn(outlineControlClass)}
              aria-label={i18n.t('webServices.managed.serviceTemplates')}
              title={i18n.t('webServices.managed.serviceTemplates')}
              data-testid="service-templates-button"
            >
              <FileText class="mr-1.5 h-3.5 w-3.5" />
              <span>{i18n.t('webServices.managed.serviceTemplates')}</span>
            </Button>
            <Button
              size="md"
              variant="default"
              onClick={() => setCreateOpen(true)}
              disabled={permissionReady() && !ctx.env()?.permissions?.can_execute}
              aria-label={i18n.t('webServices.actions.addService')}
              title={i18n.t('webServices.actions.addService')}
            >
              <Plus class="mr-1.5 h-3.5 w-3.5" />
              <span>{i18n.t('webServices.actions.addService')}</span>
            </Button>
                </>} />

      <main {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS} class="web-services-main min-h-0 flex-1 overflow-auto" data-floe-reload-scroll="web-services">
        <div class="web-services-content" data-env-reload-state={collectionRenderable() ? forwardsRenderable() || managedResource.data() !== undefined ? 'content' : 'error' : forwardsCheckFailed() || managedLoadError() ? 'error' : 'pending'}>
          <section aria-label={i18n.t('webServices.address.label')}>
            <form
              class="w-full"
              onSubmit={(event) => {
                event.preventDefault();
                void doOpenAddress();
              }}
              data-testid="web-service-address-form"
            >
              <div class="web-services-address">
                <div class="relative min-w-0 flex-1" data-testid="web-service-address-input-shell">
                  <Globe class="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    ref={(element) => { addressInput = element; }}
                    value={address()}
                    onInput={(event) => {
                      setAddress(event.currentTarget.value);
                      setAddressValidationVisible(false);
                    }}
                    onBlur={() => {
                      if (address().trim() && !isSupportedWebServiceTarget(address())) setAddressValidationVisible(true);
                    }}
                    placeholder={i18n.t('webServices.address.placeholder')}
                    aria-label={i18n.t('webServices.address.label')}
                    aria-invalid={addressValidationVisible() ? 'true' : undefined}
                    aria-describedby="web-service-address-guidance"
                    autocomplete="url"
                    spellcheck={false}
                    size="sm"
                    class={cn(
                      'h-10 w-full pl-10 pr-12 font-mono text-[length:var(--floe-type-body)]',
                      addressValidationVisible() && 'border-warning/45',
                    )}
                    disabled={!canExecute() || addressOpening()}
                    data-testid="web-service-address-input"
                  />
                  <Button
                    type="submit"
                    size="icon"
                    variant="ghost"
                    class="web-service-address-submit absolute right-1 top-1/2 -translate-y-1/2 p-0 text-foreground/80 transition-colors hover:text-foreground focus-visible:text-foreground"
                    disabled={!canExecute() || addressOpening()}
                    aria-busy={addressOpening() || undefined}
                    aria-label={addressOpening() ? openStatus('new-session') : i18n.t('webServices.actions.openAddress')}
                    title={i18n.t('webServices.actions.openAddress')}
                    data-testid="web-service-address-open"
                  >
                    <Show when={addressOpening()} fallback={<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>}>
                      <InlineButtonSnakeLoading />
                    </Show>
                  </Button>
                </div>
                <Tooltip clickToToggle content={i18n.t('webServices.address.scopeDescription')} anchorClass="web-services-address-help">
                  <Button type="button" variant="ghost" size="icon" aria-label={i18n.t('webServices.address.scopeTitle')}><Globe class="h-4 w-4" /></Button>
                </Tooltip>
              </div>
              <div
                id="web-service-address-guidance"
                class={cn(
                  'web-services-address-guidance mt-2 text-xs',
                  addressValidationVisible()
                    ? 'flex items-start gap-2.5 rounded-md border border-warning/25 bg-warning/[0.06] px-3 py-2.5 text-foreground'
                    : 'flex items-center gap-2 px-0.5 leading-5 text-muted-foreground',
                )}
                role={addressValidationVisible() ? 'alert' : undefined}
                data-testid="web-service-address-guidance"
              >
                <Show
                  when={addressValidationVisible()}
                  fallback={<>
                    <Globe class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span><span class="font-medium text-foreground">{i18n.t('webServices.address.scopeTitle')}</span>{' '}{i18n.t('webServices.address.scopeDescription')}</span>
                  </>}
                >
                  <span class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-warning/12 text-warning" aria-hidden="true">
                    <AlertTriangle class="h-3.5 w-3.5" />
                  </span>
                  <span class="min-w-0">
                    <span class="block font-medium leading-5">{i18n.t('webServices.address.invalidTitle')}</span>
                    <span class="block leading-5 text-muted-foreground">{i18n.t('webServices.address.invalid')}</span>
                    <span class="mt-1 block font-mono text-[11px] leading-4 text-foreground/80">{i18n.t('webServices.address.examples')}</span>
                  </span>
                </Show>
              </div>

              <Show when={openErrors()['new-session']}><p class="mt-2 text-xs text-warning" role="alert">{openErrors()['new-session']}</p></Show>
              <Show when={recentSession()?.ephemeral && recentSession()} keyed>
                {(session) => (
                  <div class="mt-3 flex flex-col gap-2 rounded-lg bg-muted/30 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div class="flex min-w-0 items-center gap-2">
                      <Tag variant="neutral" tone="soft" size="sm">{i18n.t('webServices.session.temporary')}</Tag>
                      <span class="truncate font-mono text-xs text-foreground">{session.forward.target_url}{session.app_path === '/' ? '' : session.app_path}</span>
                    </div>
                    <Button type="button" size="md" variant="ghost" class="shrink-0" onClick={() => setForwardMetadataTarget({ mode: 'save', session })} disabled={forwardMetadataSaving()}>
                      <Save class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {i18n.t('webServices.actions.saveService')}
                    </Button>
                  </div>
                )}
              </Show>
            </form>
          </section>

          <Show when={permissionReady() && !ctx.env()?.permissions?.can_execute}>
            <div class="flex items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
              <svg class="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
                />
              </svg>
              <span>{i18n.t('webServices.permission.executeRequired')}</span>
            </div>
          </Show>

          <section class="space-y-3" data-testid="web-services-collection" aria-labelledby="web-services-collection-title">
              <div class="web-services-toolbar">
                <div class="web-services-toolbar-heading">
                  <h2 ref={collectionHeading} id="web-services-collection-title" tabindex="-1" title={archiveView() === 'active' ? i18n.t('webServices.collection.title') : i18n.t(`webServices.management.archive.${archiveView()}` as EnvAppTranslationKey)}>{archiveView() === 'active' ? i18n.t('webServices.collection.title') : i18n.t(`webServices.management.archive.${archiveView()}` as EnvAppTranslationKey)}</h2>
                  <FeedbackIndicator label={i18n.t('webServices.collection.title')} closeLabel={i18n.t('common.actions.close')} restoreFocus={() => collectionHeading} entries={collectionRetained() && (forwardsCheckFailed() || managedLoadError()) ? [{ id: 'collection', severity: 'error', summary: i18n.t('webServices.collection.refreshFailed'), detail: <><Show when={forwardResource.snapshot().error}>{error => <p>{String(error())}</p>}</Show><Show when={managedResource.snapshot().error}>{error => <p>{String(error())}</p>}</Show></>, actions: <Button size="sm" variant="outline" disabled={forwardsRefreshing() || managedLoading()} onClick={() => { bumpRefresh(); void loadManaged(true); }}>{i18n.t('common.actions.retry')}</Button> }] : []} />
                  <Show when={forwardResource.data() !== undefined || managedResource.data() !== undefined}><span class="text-xs tabular-nums text-muted-foreground">{filteredForwards().length + filteredManagedServices().length + visibleInstallSubmissions().length}</span></Show>
                </div>
                <div class="web-services-toolbar-actions" data-testid="web-services-toolbar-actions">

                  <Show when={archiveView() !== 'active'}><Button variant="ghost" size="icon" onClick={() => setArchiveView('active')} aria-label={i18n.t('webServices.collection.back')}><ArrowLeft class="h-4 w-4" /></Button></Show>
                  <div class="web-services-search" data-testid="web-services-search">
                    <Search class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                      value={searchQuery()}
                      onInput={(e) => setSearchQuery(e.currentTarget.value)}
                      placeholder={i18n.t('webServices.search.placeholder')}
                      size="sm"
                      class="h-9 w-full pl-9 pr-9"
                    />
                    <Show when={searchQuery()}>
                      <Button size="sm" variant="ghost" onClick={() => setSearchQuery('')} class="absolute right-0.5 top-1/2 h-8 -translate-y-1/2 px-2" aria-label={i18n.t('webServices.search.clear')}>
                        <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                          <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                      </Button>
                    </Show>
                  </div>
                  <Dropdown align="end" triggerAriaLabel={i18n.t('webServices.collection.archives')}
                    items={(['detached', 'uninstalled'] as const).map((state) => ({ id: state, label: i18n.t('webServices.collection.archiveCount', { name: i18n.t(`webServices.management.archive.${state}`), count: managedState().filter((service) => service.management_state === state).length }) }))}
                    onSelect={(id) => setArchiveView(id)}
                    triggerClass="web-services-menu-trigger" trigger={<span><Filter class="web-services-archive-icon h-4 w-4" aria-hidden="true" /><span class="web-services-archive-label">{i18n.t('webServices.collection.archives')}</span><ChevronDown class="web-services-archive-label ml-1.5 h-3.5 w-3.5" aria-hidden="true" /></span>} />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => { bumpRefresh(); void loadManaged(true); }}
                    disabled={forwardsRefreshing() || managedLoading()}
                    aria-label={i18n.t('webServices.actions.refresh')}
                    aria-busy={forwardsRefreshing() || managedLoading() ? 'true' : undefined}
                    title={i18n.t('webServices.actions.refresh')}
                    class="h-9 w-9 shrink-0 px-0"
                    data-testid="web-services-refresh"
                  >
                    <RefreshIcon class={cn('h-4 w-4', (forwardsRefreshing() || managedLoading()) && 'animate-spin motion-reduce:animate-none')} />
                  </Button>
                </div>
              </div>

            <div
              class="relative"
              style={{ 'min-height': '200px' }}
              aria-busy={forwardsRefreshing() || managedLoading() ? 'true' : undefined}
              data-testid="web-services-list-region"
            >
              <Show when={!collectionRetained() && (forwardsCheckFailed() || managedLoadError())}><div class="web-services-refresh-error" role="status"><AlertTriangle class="h-4 w-4 shrink-0" aria-hidden="true" /><p>{i18n.t(forwardsRenderable() || managedState().length ? 'webServices.collection.refreshFailed' : 'webServices.errors.loadFailedPrefix')}</p></div></Show>
              <Show when={initialForwardsLoading()}><WebServicesListSkeleton /></Show>

              <Show when={collectionRenderable() && (installSubmissions().length > 0 || collectionRetained() || !(forwardsCheckFailed() || managedLoadError()))}>
                <Show when={unmanagedForwards().length > 0 || managedState().length > 0 || visibleInstallSubmissions().length > 0} fallback={<EmptyState onCreateClick={() => setCreateOpen(true)} disabled={permissionReady() && !ctx.env()?.permissions?.can_execute} />}>
                  <Show when={filteredForwards().length > 0 || filteredManagedServices().length > 0 || visibleInstallSubmissions().length > 0} fallback={
                    <div class="flex flex-col items-center justify-center px-4 py-12">
                      <p class="text-[length:var(--floe-type-body)] text-muted-foreground">{searchQuery() ? i18n.t('webServices.search.noMatches', { query: searchQuery() }) : i18n.t('webServices.collection.archiveEmpty')}</p>
                      <Show when={searchQuery()}><Button size="sm" variant="ghost" onClick={() => setSearchQuery('')} class="mt-2">{i18n.t('webServices.search.clear')}</Button></Show>
                    </div>
                  }>
                    <div class={cn('web-service-list', redevenSurfaceRoleClass('panel'))} data-testid="unified-web-services-list">
                      <For each={filteredManagedServiceIDs()}>{(serviceID) => (
                        <Show when={managedServiceForID(serviceID)}>{(service) => (
                          <ManagedServiceRow
                            service={service()}
                            selected={managementTarget()?.service.service_id === serviceID}
                            operation={managedPresentedOperation(serviceID)}
                            operationPhase={managedOperationPresentation.phaseForService(serviceID)}
                            operationExpanded={Boolean(expandedManagedOperations()[managedPresentedOperation(serviceID)?.operation_id ?? ''])}
                            busy={openBusy(`managed:${serviceID}`)}
                            busyText={openStatus(`managed:${serviceID}`)}
                            canOpen={canExecute() && (service().access_mode !== 'desktop_loopback' || desktopShellWebServiceWindowOpenAvailable())}
                            openUnavailableReason={!canExecute() ? i18n.t('webServices.permission.executeRequired') : (service().access_mode === 'desktop_loopback' && !desktopShellWebServiceWindowOpenAvailable()
                              ? i18n.t('webServices.managed.openUnavailableDesktopLoopback')
                              : undefined)}
                            canManage={canManageManagedService()}
                            onOpen={() => void openManaged(service())}
                            onOpenTemporary={desktopShellWebServiceWindowOpenAvailable() ? () => void openManaged(service(), false, true) : undefined}
                            onRestoreManagement={() => void reviewManagement(service())}
                            onOpenResource={openManagedContainerResource}
                            onAction={(action) => void managedAction(serviceID, action)}
                            onOperationExpandedChange={setManagedOperationExpanded}
                            onCancelOperation={() => void cancelManagedOperation(managedRowOperation(serviceID))}
                            onDiagnosticCopyFailure={(message) => notify.error(i18n.t('webServices.managed.failureDiagnosticCopyFailedTitle'), message)}
                            onSettings={() => ctx.openSettings('services', { resource: service().service_id })}
                            onVersions={() => openServiceReleasePicker(service())}
                            onLogs={() => void loadManagedLogs(serviceID)}
                            onUninstall={() => setManagementTarget({ service: service(), action: 'uninstall' })}
                            onInspect={() => setManagementTarget({ service: service(), action: 'inspect' })}
                          />
                        )}</Show>
                      )}</For>
                      <For each={visibleInstallSubmissions().map(item => item.requestID)}>{requestID => {
                        const submission = () => installSubmissionForID(requestID);
                        const operation = () => managedPresentedOperation(submission().serviceID);
                        return <ManagedInstallSubmissionRow
                          submission={submission()} operation={operation()}
                          expanded={Boolean(expandedManagedOperations()[operation()?.operation_id ?? ''])}
                          onExpandedChange={expanded => { const current = operation(); if (current) setManagedOperationExpanded(current.operation_id, expanded); }}
                          onCancel={() => void cancelManagedOperation(managedRowOperation(submission().serviceID))}
                          checking={checkingInstallRequests().includes(requestID)}
                          onReview={() => reviewInstallSubmission(submission())}
                          onCheck={() => void checkInstallSubmission(submission())}
                        />;
                      }}</For>
                      <For each={filteredForwards().map(forward => forward.forward_id)}>{(forwardID) => {
                        const forward = () => forwardsByID().get(forwardID)!;
                        return (
                        <PortForwardRow
                          forward={forward()}
                          busy={openBusy(forwardID)}
                          busyText={openStatus(forwardID)}
                          canOpen={forward().access_mode !== 'desktop_loopback' || desktopShellWebServiceWindowOpenAvailable()}
                          openUnavailableReason={(forward().access_mode === 'desktop_loopback' && !desktopShellWebServiceWindowOpenAvailable()
                            ? i18n.t('webServices.errors.desktopLoopbackRequiresDesktop')
                            : openErrors()[forwardID])}
                          onOpen={() => void doOpen(forward())}
                          onEdit={() => void reviewForward(forward(), 'edit')}
                          onDelete={() => void reviewForward(forward(), 'delete')}
                        />
                      ); }}</For>
                    </div>
                  </Show>
                </Show>
              </Show>
            </div>
          </section>
        </div>
      </main>

      </>}><SettingsResourceHeader active={!!settingsHost?.present() && settingsHost.target()?.section === 'services'} path={<Show when={settingsHost?.target()?.resource}><div data-settings-resource-picker><Select section="services" ariaLabel={i18n.t('webServices.collection.title')} value={settingsHost?.target()?.resource ?? ''}
          options={[{ value: '', label: i18n.t('webServices.collection.title') }, ...managedState().map(service => ({ value: service.service_id, label: managedServicePresentation(service, i18n).name, description: settingsServiceDescription(service) })), ...(settingsHost?.target()?.resource && !managedSettingsService() ? [{ value: settingsHost.target()!.resource!, label: settingsListReady() ? i18n.t('settings.targetUnavailable') : settingsHost.target()!.resource!, disabled: true }] : [])]}
          onChange={id => ctx.openSettings('services', { resource: id || undefined })} /></div></Show>}><div class="settings-resource-header">
        <Button variant="ghost" size="icon" aria-label={i18n.t('common.actions.refresh')} title={i18n.t('common.actions.refresh')} disabled={managedLoading()} onClick={() => { if (!settingsHost?.present() || settingsHost.target()?.section !== 'services') return; void loadManaged(false); setManagedSettingsRevision(value => value + 1); }}><RefreshIcon class="size-3.5" /></Button>
      </div></SettingsResourceHeader>
      <Show when={settingsListPending()}><p role="status" class="text-xs text-muted-foreground">{i18n.t('webServices.loadingMessage')}</p></Show>
      <Show when={permissionReady() && !canRead()}><p role="alert" class="text-xs">{i18n.t('runtimeMonitor.permissionTitle')}</p></Show>
      <Show when={settingsListFailed()}>
        <div role="alert" class="flex flex-wrap items-center gap-2 text-xs text-destructive">
          <AlertTriangle class="size-4" aria-hidden="true" />
          <span>{i18n.t(managedResource.data() === undefined ? 'webServices.errors.loadFailedPrefix' : 'webServices.collection.refreshFailed')}</span>
          <Button size="sm" variant="outline" onClick={() => void loadManaged(false, true)}>{i18n.t('common.actions.retry')}</Button>
        </div>
      </Show>
      <Show when={!settingsHost?.target()?.resource}>
        <Show when={settingsListReady() && !managedState().length}><p role="status" class="text-xs text-muted-foreground">{i18n.t('webServices.empty.title')}</p></Show>
        <Show when={managedState().length}><SettingsResourceList label={i18n.t('webServices.collection.title')}><For each={managedState()}>{service => <SettingsResourceRow label={managedServicePresentation(service, i18n).name} onClick={() => { if (!settingsHost?.present() || settingsHost.target()?.section !== 'services') return; setManagedSettingsService(service); ctx.openSettings('services', { resource: service.service_id }); }}><ServiceTemplateIdentity template={managedServicePresentation(service, i18n)} compact metadata={<Show when={settingsServiceDescription(service)}>{identity => <span class="block truncate text-xs text-muted-foreground" title={identity()}>{identity()}</span>}</Show>} /></SettingsResourceRow>}</For></SettingsResourceList></Show>
      </Show><Show when={settingsListReady() && settingsHost?.target()?.resource && !managedSettingsService()}><p role="alert">{i18n.t('settings.targetUnavailable')}</p></Show></Show>
      {/* Create dialog */}
      <CreateForwardDialog open={createOpen()} loading={createLoading()} onOpenChange={setCreateOpen} onCreate={doCreate} />
      <ForwardMetadataDialog
        open={Boolean(forwardMetadataDialog())}
        mode={forwardMetadataDialog()?.mode ?? 'edit'}
        editorKey={forwardMetadataDialog()?.editorKey ?? ''}
        initialName={forwardMetadataDialog()?.initialName ?? ''}
        initialDescription={forwardMetadataDialog()?.initialDescription ?? ''}
        initialAccessMode={forwardMetadataDialog()?.initialAccessMode ?? 'unified_proxy'}
        targetURL={forwardMetadataDialog()?.targetURL ?? ''}
        loading={forwardMetadataSaving()}
        onOpenChange={(open) => { if (!open && !forwardMetadataSaving()) setForwardMetadataTarget(null); }}
        onSubmit={submitForwardMetadata}
      />

      <ManagedServiceManagementDrawer
        service={managementService()}
        initialAction={managementTarget()?.action ?? 'inspect'}
		operation={(() => {const operation=managementTarget() ? managedRowOperation(managementTarget()!.service.service_id) : null;return operation && managedOperationActive(operation) ? {cancellable:canManageManagedService() && !operation.cancel_requested && !['submitting', 'cancelling'].includes(operation.state)}:null;})()}
		onCancelOperation={() => void cancelManagedOperation(managementTarget() ? managedRowOperation(managementTarget()!.service.service_id) : null)}
        canManage={canManageManagedService()}
        showExecutionDetails={managementExecution()}
        onBack={() => setManagementExecution(false)}
        identity={<Show when={managementPresentationService()}>{(service) => <div class="service-management-identity"><ServiceTemplateIdentity template={{ ...managedServicePresentation(service(), i18n), name: managedDeploymentLabel(service().deployment, i18n) }} compact metadata={<span>{i18n.t(service().access_mode === 'desktop_loopback' ? 'webServices.accessMode.desktopLoopbackShort' : 'webServices.accessMode.unifiedProxyShort')}</span>} /><code>{service().release_status.current_release ? releaseIdentityLabel(service().release_status.current_release!) : '—'}</code></div>}</Show>}
        operationContent={<Show when={managementPresentationOperation()}>{(operation) => <ManagedOperationDisclosure
          operation={operation()} deployment={managementPresentationService()!.deployment} presentationPhase="visible" drawer
          expanded={false} onDetails={() => setManagementExecution(true)} releaseChange={operationReleases()[operation().operation_id]}
          onExpandedChange={() => undefined} canCancel={canManageManagedService()} onCancel={() => void cancelManagedOperation(operation())}
        />}</Show>}
        executionDetails={<Show when={managementPresentationOperation()}>{(operation) => <ManagedOperationDisclosure
          operation={operation()} deployment={managementPresentationService()!.deployment} presentationPhase="visible" drawer detailsOnly
          expanded={managementExecution()} onExpandedChange={() => undefined} releaseChange={operationReleases()[operation().operation_id]}
          canCancel={canManageManagedService()} onCancel={() => void cancelManagedOperation(operation())}
        />}</Show>}
        onVersions={['npm', 'oci'].includes(managementService()?.release_status.current_release?.kind ?? '') ? () => { const target = managementTarget(); if (target) { setManagementTarget(null); openServiceReleasePicker(managedServiceForID(target.service.service_id) ?? target.service); } } : undefined}
        administrator={Boolean(ctx.env()?.permissions?.can_admin || ctx.env()?.permissions?.is_owner)}
        onClose={closeManagement}
		onService={(id) => {setManagementTarget(null);setArchiveView('active');const service=managedServiceForID(id);if(service)setSearchQuery(service.name);}}
        onResource={(identity) => openManagedContainerResource({ kind: 'container', engine: 'docker', view: 'containers', identity })}
        onSettings={() => { const target = managementTarget(); if (target) { setManagementTarget(null); ctx.openSettings('services', { resource: target.service.service_id }); } }}
        onOpen={(refresh) => {const target=managementTarget();if(target){setManagementTarget(null);void openManaged(target.service,refresh);}}}
        onStart={() => {const target=managementTarget();if(target){setManagementTarget(null);void managedAction(target.service.service_id,'start');}}}
        onRestart={() => {const target=managementTarget();if(target){setManagementTarget(null);void managedAction(target.service.service_id,'restart');}}}
        onLogs={() => {const target=managementTarget();if(target){setManagementTarget(null);void loadManagedLogs(target.service.service_id);}}}
        canLegacyRestore={managementTarget()?.service.deployment === 'host' && Boolean(managementTarget()?.service.actions?.restore_management?.available)}
        canReinstall={Boolean(managementTarget() && templateByID(managementTarget()!.service.template_id)?.available)}
        onReinstall={() => { const target = managementTarget(); if (!target) return; const template = templateByID(target.service.template_id); if (!template) return; setManagementTarget(null); beginTemplateInstall(template); setTemplateDrawerOpen(true); }}
        onLegacyRestore={() => { const target = managementTarget(); if (target) void reviewManagement(target.service); }}
		ownershipReview={<Show when={managementReview()?.service_id === managementTarget()?.service.service_id && managementReview()}>{(review) => <div class="space-y-3 rounded-lg border p-3"><p class="text-[length:var(--floe-type-body)]">{i18n.t('webServices.managed.restoreManagementHelp')}</p><p class="break-all font-mono text-xs">{i18n.t('webServices.managed.processFacts', { pid: review().pid, group: review().process_group, executable: review().executable, user: review().user_id, birth: review().birth })}</p><Button size="sm" onClick={() => void restoreManagement()} disabled={managementRestoreBusy()}>{i18n.t('webServices.managed.confirmProcess')}</Button></div>}</Show>}
        onExecute={async (request: ManagementRequest & { plan_digest: string }) => {
          const target = managementTarget(); if (request.action === 'inspect' || !target || managedOperationActive(managedRowOperation(target.service.service_id))) return;
          const authority = serviceSession.captureAuthority();
          const submission = managedOperations.begin(target.service.service_id, request.action);
          let operationID = submission.operation_id;
          try {
            const result = await serviceSession.admit(submission, { ...request, request_id: managedRequestID() });
            if (!authority()) return;
            operationID = result.operation_id;
            const completed = await managedOperations.track(result);
            if (!authority()) return;
            await loadManaged(false); bumpRefresh();
            if (completed.state !== 'succeeded') throw new LocalApiError({ message: completed.error_message ?? '', code: completed.error_code ?? 'OPERATION_FAILED', status: 409 });
            if (!disposed && managementTarget() === target) closeManagement();
          } catch (error) {
            if (!authority()) return;
            if (operationID === submission.operation_id && !(error instanceof DOMException && error.name === 'AbortError')) managedOperations.reject(submission, error instanceof LocalApiError ? error.code : 'UI_REQUEST_FAILED');
            if (disposed || managementTarget() !== target) notify.error(managedActionFailureTitle(request.action, i18n), error instanceof LocalApiError ? managedFailureMessage(error.code, i18n) : String(error));
            throw error;
          } finally {
            if (authority()) managedOperations.clear(operationID);
          }
        }}
      />
      <Show when={props.settingsOnly || !settingsHost}><For each={props.settingsOnly ? visitedSettingsServices() : managedSettingsService() ? [managedSettingsService()!] : []}>{captured => {
        const current = () => props.settingsOnly ? managedState().find(service => service.service_id === captured.service_id) : managedSettingsService();
        const active = () => current()?.service_id === captured.service_id && managedSettingsService()?.service_id === captured.service_id && (!props.settingsOnly || (!!settingsHost?.present() && settingsHost.target()?.section === 'services' && settingsHost.target()?.resource === captured.service_id));
        const canEdit = createMemo(() => active() && canManageManagedService());
        return <div hidden={!active()} inert={!active()} class={props.settingsOnly ? "min-w-0" : "h-full min-h-0"}><ManagedServiceSettingsDrawer
        refreshRevision={managedSettingsRevision()}
        embedded={props.settingsOnly}
        open={active()}
        serviceID={captured.service_id}
        serviceName={current()?.name ?? captured.name}
        canManage={canEdit()}
        onOpenChange={(open) => { if (!open) { settingsHost?.open({ section: 'services' }); setManagedSettingsService(null); } }}
        onChanged={() => { void loadManaged(false); bumpRefresh(); }}
        onRequestStop={async () => {
          const service = active() ? current() : null;
          if (!service) return;
          await managedAction(service.service_id, 'stop');
          if (active()) setManagedSettingsRevision(value => value + 1);
        }}
        onApply={async (request) => {
          const service = active() ? current() : null;
          if (!service) throw new Error(i18n.t('settings.targetUnavailable'));
          await reconfigureManagedService(service.service_id, request);
        }}
        onEditTemplate={current() && templateByID(current()!.template_id)?.editable ? () => {
          if (!active()) return;
          const template=templateByID(captured.template_id);
          if (!template) return;
          settingsHost?.open({ section: 'services' }); setManagedSettingsService(null);beginTemplateEdit(template);setTemplateDrawerOpen(true);
        } : undefined}
        onDuplicateTemplate={() => {
          const service = active() ? current() : null;
          const template = service ? managedTemplates().find((item) => item.template_id === service.template_id) : null;
          if (!template) return;
          settingsHost?.open({ section: 'services' }); setManagedSettingsService(null);
          beginTemplateDuplicate(template);
          setTemplateDrawerOpen(true);
        }}
      /></div>;
      }}</For></Show>

      <EnvAppDrawer
        open={presented() && (templateDrawerOpen())}
        class={templateDrawerView() === 'install' ? 'service-template-install-drawer' : 'service-template-explorer-drawer'}
        onPresenceChange={present => {
          templateDrawerPresent = present;
          if (!present) untrack(finishTemplateClose);
        }}
        bodyClass="h-full"
        onOpenChange={(open) => {
          if (templateSaving()) return;
          if (open) setTemplateDrawerOpen(true);
          else closeTemplateDrawer();
        }}
        title={templateDrawerView() === 'catalog' ? i18n.t('webServices.managed.serviceTemplates') : templateDrawerView() === 'install' ? i18n.t('webServices.managed.deployTemplate') : templateDraft()?.templateID ? i18n.t('webServices.managed.editTemplate') : i18n.t('webServices.managed.newTemplate')}
        footer={templateDrawerView() === 'catalog' ? undefined : (
          <ServiceTemplateActions class={templateDrawerView() === 'install' ? 'service-install-footer relative' : undefined} secondary={<>
            <Button size="lg" variant="ghost" icon={ArrowLeft} onClick={returnToTemplateCatalog} disabled={templateSaving()}>{i18n.t('webServices.managed.backToTemplates')}</Button>
            <Show when={templateDrawerView() !== 'install'}><Button size="lg" variant="outline" onClick={closeTemplateDrawer} disabled={templateSaving()}>{i18n.t('webServices.actions.cancel')}</Button></Show>
          </>}>
            <Show when={templateDrawerView() === 'install'}>
              <Show when={deploymentBlocker()}><div class="service-install-blocker" role="alert" data-testid="managed-install-blocker">
                <div class="flex items-start gap-2"><AlertTriangle class="mt-0.5 size-4 shrink-0" /><span>{deploymentBlocker()}</span></div>
                <Show when={deploymentSourceError()}><code class="text-[10px]">{deploymentSourceError()}</code></Show>
                <Show when={deploymentSourceError()}><details class="service-install-options">
                  <summary>{i18n.t('webServices.sources.downloadMode')}</summary>
                  <div class="grid gap-3 pt-3">
                    <Show when={window.redevenDesktopTemplateSources}><RadioGroup value={deploymentSourceMode()} onChange={(value) => setDeploymentSourceMode(value as TemplateSourceTransferMode)} aria-label={i18n.t('webServices.sources.downloadMode')}>
                      <RadioOption value="desktop_transfer" label={i18n.t('webServices.sources.desktop_transfer')} />
                      <RadioOption value="remote_download" label={i18n.t('webServices.sources.remote_download')} />
                    </RadioGroup></Show>
                    <label class="grid gap-1">{i18n.t('webServices.sources.token')}<Input type="password" autocomplete="off" value={deploymentSourceToken()} onInput={event => setDeploymentSourceToken(event.currentTarget.value)} /></label>
                    <p>{i18n.t(deploymentSourceMode() === 'desktop_transfer' ? 'webServices.sources.desktopCredential' : 'webServices.sources.remoteCredential')}</p>
                  </div>
                </details></Show>
                <Show when={!selectedTemplate() || (!installedServiceForTemplate(selectedTemplate()!.template_id) && !installSubmissions().some(item => item.template.service_family_id === selectedTemplate()!.service_family_id && item.phase !== 'failed'))}><Button size="sm" variant="outline" onClick={retryDeployment} disabled={deploymentSourceLoading()}>{i18n.t('webServices.managed.retry')}</Button></Show>
              </div></Show>
              <Button data-testid="managed-install-submit" size="lg" variant="default" onClick={() => void installManaged()} disabled={managedInstallSubmitting() || deploymentSourceLoading() || Boolean(deploymentBlocker()) || !installPreparation.current()} loading={deploymentSourceLoading() || installPreparation.loading()} aria-busy={deploymentSourceLoading() || installPreparation.loading()}>{i18n.t('webServices.managed.deploy')}</Button>
            </Show>
            <Show when={templateDrawerView() === 'editor'}>
              <Button size="lg" variant="default" onClick={() => void saveTemplate()} disabled={templateSaving() || !canManageManagedService()}><StableText reserve={[i18n.t('webServices.managed.savingTemplate'), i18n.t('webServices.managed.saveTemplate')]}>{templateSaving() ? i18n.t('webServices.managed.savingTemplate') : i18n.t('webServices.managed.saveTemplate')}</StableText></Button>
            </Show>
          </ServiceTemplateActions>
        )}
      >
        <div ref={templateDrawerElement} class="service-template-drawer-shell h-full min-h-0 space-y-4 p-1" data-view={templateDrawerView()} data-testid="service-template-drawer">
          <Show when={templateDrawerView() === 'catalog'}>
            <ServiceTemplateCatalog
              toolbar={<ServiceTemplateNavigation collection={templateCollection()} onChange={setTemplateCollection}
                refreshing={marketLoading()} stale={marketStale()} error={marketError()}
                canRefresh={canManageManagedService()} onRefresh={() => void market.refresh().finally(() => setTemplateSortRevision(v => v + 1))} />}
              category={templateCategory()}
              query={templateSearch()}
              sort={templateSort()} onSortChange={templateCollection() === 'library' ? undefined : setTemplateSort}
              hostCount={templateCounts().host}
              containerCount={templateCounts().container}
              composeCount={templateCounts().compose}
              templates={filteredTemplates()}
              loading={managedLoading() || (templateCollection() !== 'library' && marketLoading() && !market.hasSnapshot())}
              canManage={canManageManagedService()}
              selection={{templateID: catalogTemplateID(), onChange: setCatalogTemplateID}}
              onCategoryChange={setTemplateCategory}
              onQueryChange={setTemplateSearch}
              onResetFilters={() => {setTemplateSearch('');setTemplateCategory('all');setTemplateCollection('discover');}}
              onCreate={beginTemplateCreate}
              onImport={() => {setSourceReviewPurpose('deploy');setMarketSource(undefined);setGitImportTemplate(undefined);setGitImportOpen(true);}}
              onCheckSource={(id) => {setSourceReviewPurpose('deploy');setMarketSource(undefined);setGitImportTemplate(templateByID(id));setGitImportOpen(true);}}
              onDeploy={(templateID) => {
                setSourceReviewPurpose('deploy');
                const item = templateCollection() !== 'library' ? marketItems().find(item => item.template_id === templateID) : undefined;
                if (item) beginMarketDeployment(item);
                else { const template = templateByID(templateID); if (template) beginTemplateInstall(template); }
              }}
              onOpen={openInstalledTemplate}
			  onVersions={openTemplateReleasePicker}
              onDuplicate={(templateID) => {
                const item = templateCollection() !== 'library' ? marketItems().find(item => item.template_id === templateID) : undefined;
                if (item) {clearCopySource();setSourceReviewPurpose('copy');setGitImportTemplate(undefined);setMarketSource({source:item.source,expected:{repository_id:item.source.repository_id,commit_sha:item.source.commit_sha,sha256:item.sha256}});setGitImportOpen(true);}
                else { const template = templateByID(templateID); if (template) beginTemplateDuplicate(template); }
              }}
              onEdit={(templateID) => { const template = templateByID(templateID); if (template) beginTemplateEdit(template); }}
              onDelete={(templateID) => { const template = templateByID(templateID); if (template) setTemplateDelete(template); }}
            />
          </Show>

          <Show when={templateDrawerView() === 'install'}>
            <div class="service-install" data-testid={selectedTemplate() ? 'managed-install-form' : 'managed-install-preparing'} aria-busy={deploymentSourceLoading()}>
              <Show when={deploymentIdentity()}>{presentation => (
                <header class="service-install-identity">
                  <span class="service-install-identity__mark"><TemplateKindIcon kind={presentation().kind} icon={presentation().icon} class="size-7 object-contain" /></span>
                  <div class="min-w-0"><h3 dir="auto">{presentation().name}</h3><div class="service-install-context">
                      <span>{presentation().deploymentLabel}</span><span aria-hidden="true">·</span>
                      <span>{ctx.env()?.name || ctx.env_id()}</span>
                      <Show when={presentation().source === 'builtin'}><span aria-hidden="true">·</span><span>{i18n.t('webServices.managed.builtIn')}</span></Show>
                  </div></div>
                </header>
              )}</Show>
              <Show when={selectedTemplate()} keyed fallback={<><div class="service-install-fields" aria-hidden="true">
                <Show when={deploymentMarketItem()?.deployment !== 'compose'}><ServiceDeploymentChoice label={i18n.t('webServices.managed.versions')} icon={<Package />}><Skeleton class="h-3 w-20" /></ServiceDeploymentChoice></Show>
                <ServiceDeploymentChoice label={i18n.t('webServices.managed.workspaceSection')} icon={<FolderOpen />}><Skeleton class="h-3 w-3/4" /></ServiceDeploymentChoice>
              </div><Show when={deploymentMarketItem()}>{item => <p class="break-all text-xs text-muted-foreground">{item().source.repository} · {item().source.path}</p>}</Show></>}>{template => {
                const canChooseVersion = managedTemplateKind(template) === 'container' || Boolean(template.spec?.host?.npm);
                return <>
              <div class="service-install-fields">
                <Show when={canChooseVersion || (template.recommended_release && template.recommended_release.kind !== 'none')}><section class="service-install-field" data-testid="managed-install-version">
                  <ServiceDeploymentChoice label={i18n.t('webServices.managed.versions')} action={i18n.t('webServices.managed.chooseVersion')} icon={<Package />}
                    onChoose={canChooseVersion ? () => openTemplateReleasePicker(template.template_id) : undefined} disabled={managedInstallSubmitting()}>
                    <span class="service-install-release">
                    <span class="font-mono">{selectedTemplateRelease()?.candidate.version || selectedTemplateRelease()?.candidate.tag || (template.recommended_release ? releaseIdentityLabel(template.recommended_release) : '—')}</span>
                    <Show when={!selectedTemplateRelease() && template.source === 'builtin'}><Tag size="sm" tone="soft">{i18n.t('webServices.managed.recommended')}</Tag></Show>
                    </span>
                  </ServiceDeploymentChoice>
                  <Show when={templateRecommendationUnavailable()}><p class="service-install-warning" role="status">{i18n.t('webServices.managed.releaseSourceError.RECOMMENDED_RELEASE_UNAVAILABLE')}</p></Show>
                </section></Show>

                <section class="service-install-field" data-testid="managed-install-workspace">
                  <ServiceDeploymentChoice label={i18n.t('webServices.managed.workspaceSection')} action={i18n.t('webServices.managed.chooseWorkspace')} icon={<FolderOpen />}
                    testID="managed-workspace-picker-trigger" onChoose={openWorkspacePicker} disabled={managedInstallSubmitting()}>
                    <span class="service-install-workspace" dir="auto" title={installWorkspacePath()} data-testid="managed-workspace-path" data-path={installWorkspacePath()} aria-busy={!installWorkspacePath() && installPreparation.loading()}>{installWorkspacePath() || i18n.t('webServices.managed.defaultWorkspace')}</span>
                  </ServiceDeploymentChoice>
                  <Show when={!workspaceUsesRecommendedPath()}>
                    <p class="service-install-warning"><AlertTriangle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{i18n.t('webServices.managed.workspaceCustomDescription')}</p>
                    <Button type="button" size="sm" variant="ghost" class="service-install-reset" onClick={() => setWorkspacePath(template.default_workspace_path ?? "")} disabled={managedInstallSubmitting()}><Refresh class="mr-1.5 h-3 w-3" aria-hidden="true" />{i18n.t('webServices.managed.restoreRecommendedWorkspace')}</Button>
                  </Show>
                </section>

                <For each={template.effective_spec?.parameters ?? template.spec?.parameters ?? []}>{parameter => <div class="service-install-parameter">
                  <label for={`install-parameter-${parameter.name}`}>{parameter.label || parameter.name}{parameter.required ? ' *' : ''}</label>
                  <Input id={`install-parameter-${parameter.name}`} type={parameter.type === 'secret' ? 'password' : 'text'} autocomplete="off" required={parameter.required} value={installParameters()[parameter.name] ?? selectedTemplateRelease()?.parameters[parameter.name] ?? parameter.default ?? ''} onInput={event => setInstallParameters(current => ({...current, [parameter.name]: event.currentTarget.value}))} />
                  <Show when={parameter.description}><p class="text-xs text-muted-foreground">{parameter.description}</p></Show>
                </div>}</For>
              </div>

              <div class="service-install-details"><details class="service-install-options" data-testid="managed-install-options">
                <summary><ChevronRight class="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{i18n.t('webServices.managed.deploymentInformation')}</span><span class="service-install-options__value">{i18n.t(managedAccessMode() === 'desktop_loopback' ? 'webServices.accessMode.desktopLoopbackShort' : 'webServices.accessMode.unifiedProxyShort')}</span></summary>
                <div class="service-install-options__body">
                  <AccessModePicker compact value={managedAccessMode()} targetURL={`${template.spec?.endpoint.scheme ?? 'http'}://127.0.0.1`} disabled={managedInstallSubmitting()} onChange={setManagedAccessMode} />
                  <dl><div><dt>{i18n.t('webServices.managed.dataLocation')}</dt><dd>{i18n.t('webServices.managed.managedPrivateData')}</dd></div></dl>
                  <Show when={workspaceUsesRecommendedPath()}><p class="text-xs leading-5 text-muted-foreground">{i18n.t('webServices.managed.workspaceCreatedOnDeploy')}</p></Show>
                  <Show when={template.source_url}><a class="inline-flex items-center gap-1 text-xs text-primary hover:underline" href={template.source_url} target="_blank" rel="noreferrer">{i18n.t('webServices.managed.sourceCode')}<ExternalLink class="h-3 w-3" /></a></Show>
                </div>
              </details>
              <Show when={installSourcePreview()}>{source => <details class="service-install-options" data-testid="managed-install-source">
                <summary><ChevronRight class="h-3.5 w-3.5 shrink-0" /><span>{i18n.t('webServices.sources.sourceDetails')}</span></summary>
                <div class="service-install-options__body">
                  <dl><div><dt>{i18n.t('webServices.sources.commit')}</dt><dd class="break-all font-mono">{template.git_source?.commit_sha}</dd></div><div><dt>SHA-256</dt><dd class="break-all font-mono">{source().sha256}</dd></div></dl>
                  <Show when={template.git_source}><a href={`https://github.com/${template.git_source!.repository}/tree/${template.git_source!.commit_sha}/${template.git_source!.path}`} target="_blank" rel="noreferrer" class="text-xs text-primary hover:underline">{i18n.t('webServices.managed.sourceCode')}</a></Show>
                  <details><summary class="cursor-pointer text-xs">{i18n.t('webServices.sources.executionChanges')}</summary><pre class="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-all text-[11px]">{JSON.stringify(template.effective_spec ?? template.spec, null, 2)}</pre></details>
                </div>
              </details>}</Show></div>

              <Show when={installReleaseRiskHints().length > 0 || (template.notices?.length ?? 0) > 0}>
                <div class="service-install-notices">
                  <ManagedReleaseRiskHints riskIDs={installReleaseRiskHints()} quiet />
                  <Show when={(template.notices?.length ?? 0) > 0}><ManagedTemplateNotices presentation="inline" notices={localizedManagedNotices(template.notices, template.localizations, i18n.locale(), template.default_locale)} accepted={installNoticeAcceptances()} disabled={managedInstallSubmitting()} onAcceptedChange={(noticeID, accepted) => setInstallNoticeAcceptances(current => ({...current, [noticeID]: accepted}))} /></Show>
                </div>
              </Show>
              </>}}</Show>
            </div>
          </Show>

          <Show when={templateDrawerView() === 'editor' && templateDraft()}>{(currentDraft) => {
            const draft = () => currentDraft() as TemplateEditorDraft;
            const error = (field: TemplateEditorField) => templateDraftErrors()[field];
            const invalid = (field: TemplateEditorField) => templateValidationVisible() && Boolean(error(field));
            const update = (patch: Partial<TemplateEditorDraft>) => setTemplateDraft({ ...draft(), ...patch });
            return (
              <div class="service-template-editor space-y-5">
                <div class="rounded-lg border border-warning/25 bg-warning/[0.05] px-3.5 py-3 text-xs leading-5 text-muted-foreground">{i18n.t('webServices.managed.customTemplateSafety')}</div>
                <section class="service-template-editor__section">
                  <h3 class="text-xs font-semibold uppercase tracking-[0.08em] text-foreground">{i18n.t('webServices.managed.templateBasics')}</h3>
                  <div class="mt-3 grid gap-x-4 gap-y-3">
                    <div>
                      <TemplateEditorLabel for="template-editor-name" label={i18n.t('webServices.managed.templateName')} required />
                      <Input id="template-editor-name" data-template-field="name" value={draft().name} maxlength={80} placeholder={i18n.t('webServices.managed.placeholders.templateName')} aria-invalid={invalid('name') ? 'true' : undefined} aria-describedby="template-editor-name-help" onInput={(event) => update({ name: event.currentTarget.value })} />
                      <TemplateEditorGuidance id="template-editor-name-help" help={i18n.t('webServices.managed.help.templateName')} error={error('name')} visible={templateValidationVisible()} />
                    </div>
                  </div>
                  <div class="mt-3">
                    <TemplateEditorLabel for="template-editor-description" label={i18n.t('webServices.managed.templateDescriptionLabel')} />
                    <Textarea id="template-editor-description" data-template-field="description" value={draft().description} maxlength={1000} rows={3} placeholder={i18n.t('webServices.managed.placeholders.templateDescription')} aria-invalid={invalid('description') ? 'true' : undefined} aria-describedby="template-editor-description-help" onInput={(event) => update({ description: event.currentTarget.value })} />
                    <TemplateEditorGuidance id="template-editor-description-help" help={i18n.t('webServices.managed.help.templateDescription')} error={error('description')} visible={templateValidationVisible()} />
                  </div>
                </section>

                <Show when={draft().runtimeLocked}><p role="note" class="text-xs leading-5 text-muted-foreground">{i18n.t('webServices.managed.reviewedRuntimeLocked')}</p></Show>
                <fieldset disabled={draft().runtimeLocked} class="min-w-0 space-y-5 disabled:opacity-60">
                <section class="service-template-editor__section">
                  <h3 class="text-xs font-semibold uppercase tracking-[0.08em] text-foreground">{i18n.t('webServices.managed.endpointSettings')}</h3>
                  <div class="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-[180px_1fr_1fr]">
                    <div>
                      <div class="mb-1 text-xs font-medium">{i18n.t('webServices.managed.webScheme')} <span class="text-destructive" aria-hidden="true">*</span></div>
                      <div class="service-template-scheme-picker grid h-9 grid-cols-2 gap-1 rounded-md p-1" role="radiogroup" aria-label={i18n.t('webServices.managed.webScheme')}>
                        <For each={['http', 'https'] as const}>{(scheme) => <button type="button" role="radio" aria-checked={draft().scheme === scheme} class="service-template-scheme-picker__option cursor-pointer rounded px-2 text-xs font-semibold uppercase" onClick={() => update({ scheme })}>{scheme}</button>}</For>
                      </div>
                      <TemplateEditorGuidance id="template-editor-scheme-help" help={i18n.t('webServices.managed.help.webScheme')} visible={false} />
                    </div>
                    <div>
                      <TemplateEditorLabel for="template-editor-path" label={i18n.t('webServices.managed.webPath')} />
                      <Input id="template-editor-path" data-template-field="path" value={draft().path} placeholder={i18n.t('webServices.managed.placeholders.webPath')} class="font-mono" aria-invalid={invalid('path') ? 'true' : undefined} aria-describedby="template-editor-path-help" onInput={(event) => update({ path: event.currentTarget.value })} />
                      <TemplateEditorGuidance id="template-editor-path-help" help={i18n.t('webServices.managed.help.webPath')} error={error('path')} visible={templateValidationVisible()} />
                    </div>
                    <div>
                      <TemplateEditorLabel for="template-editor-health-path" label={i18n.t('webServices.managed.healthPath')} />
                      <Input id="template-editor-health-path" data-template-field="healthPath" value={draft().healthPath} placeholder={i18n.t('webServices.managed.placeholders.healthPath')} class="font-mono" aria-invalid={invalid('healthPath') ? 'true' : undefined} aria-describedby="template-editor-health-path-help" onInput={(event) => update({ healthPath: event.currentTarget.value })} />
                      <TemplateEditorGuidance id="template-editor-health-path-help" help={i18n.t('webServices.managed.help.healthPath')} error={error('healthPath')} visible={templateValidationVisible()} />
                    </div>
                  </div>
                </section>

                <section class="service-template-editor__section">
                  <h3 class="text-xs font-semibold uppercase tracking-[0.08em] text-foreground">{i18n.t('webServices.managed.serviceRuntimeSettings')}</h3>
                  <Show when={draft().kind === 'host'}>
                    <p class="mt-2 text-xs leading-5 text-muted-foreground">{i18n.t('webServices.managed.hostScriptNote')}</p>
                    <details class="service-template-editor__advanced mt-3" open={Boolean(draft().afterStartScript || draft().openScript || draft().outputMode === 'private_file')}>
                      <summary class="cursor-pointer text-xs font-medium">{i18n.t('webServices.managed.openingHooks')}</summary>
                      <p class="mt-2 text-xs text-muted-foreground">{i18n.t('webServices.managed.openingHooksHelp')}</p>
                      <div class="mt-3 space-y-3">
                        <div><TemplateEditorLabel for="template-editor-output-mode" label={i18n.t('webServices.managed.outputMode')} /><select id="template-editor-output-mode" class="w-full" value={draft().outputMode} onChange={(event) => update({ outputMode: event.currentTarget.value as 'discard' | 'private_file' })}><option value="discard">{i18n.t('webServices.managed.outputDiscard')}</option><option value="private_file">{i18n.t('webServices.managed.outputPrivateFile')}</option></select></div>
                        <div><TemplateEditorLabel for="template-editor-after-start" label={i18n.t('webServices.managed.afterStartScript')} /><Textarea id="template-editor-after-start" value={draft().afterStartScript} rows={5} class="font-mono text-xs" onInput={(event) => update({ afterStartScript: event.currentTarget.value })} /></div>
                        <div><TemplateEditorLabel for="template-editor-open-script" label={i18n.t('webServices.managed.openScript')} /><Textarea id="template-editor-open-script" value={draft().openScript} rows={3} class="font-mono text-xs" onInput={(event) => update({ openScript: event.currentTarget.value })} /></div>
                      </div>
                    </details>
                    <details class="service-template-editor__advanced mt-3" open={Boolean(draft().npmPackageName)}>
                      <summary class="cursor-pointer py-2 text-xs font-medium text-muted-foreground">{i18n.t('webServices.managed.npmPackageSettings')}</summary>
                      <div class="grid gap-x-4 gap-y-3 pb-1 pt-2 sm:grid-cols-2">
                        <div>
                          <TemplateEditorLabel for="template-editor-npm-package" label={i18n.t('webServices.managed.npmPackageName')} />
                          <Input id="template-editor-npm-package" data-template-field="npmPackageName" value={draft().npmPackageName} class="font-mono" placeholder={i18n.t('webServices.managed.placeholders.npmPackageName')} aria-invalid={invalid('npmPackageName') ? 'true' : undefined} aria-describedby="template-editor-npm-package-help" onInput={(event) => update({ npmPackageName: event.currentTarget.value })} />
                          <TemplateEditorGuidance id="template-editor-npm-package-help" help={i18n.t('webServices.managed.help.npmPackage')} error={error('npmPackageName')} visible={templateValidationVisible()} />
                        </div>
                        <div>
                          <TemplateEditorLabel for="template-editor-npm-version" label={i18n.t('webServices.managed.npmPackageVersion')} />
                          <Input id="template-editor-npm-version" data-template-field="npmPackageVersion" value={draft().npmPackageVersion} class="font-mono" placeholder={i18n.t('webServices.managed.placeholders.npmPackageVersion')} aria-invalid={invalid('npmPackageVersion') ? 'true' : undefined} aria-describedby="template-editor-npm-version-help" onInput={(event) => update({ npmPackageVersion: event.currentTarget.value })} />
                          <TemplateEditorGuidance id="template-editor-npm-version-help" help={i18n.t('webServices.managed.help.npmVersion')} error={error('npmPackageVersion')} visible={templateValidationVisible()} />
                        </div>
                        <div>
                          <TemplateEditorLabel for="template-editor-npm-registry" label={i18n.t('webServices.managed.npmRegistryURL')} />
                          <Input id="template-editor-npm-registry" data-template-field="npmRegistryURL" value={draft().npmRegistryURL} class="font-mono" placeholder={i18n.t('webServices.managed.placeholders.npmRegistryURL')} aria-invalid={invalid('npmRegistryURL') ? 'true' : undefined} aria-describedby="template-editor-npm-registry-help" onInput={(event) => update({ npmRegistryURL: event.currentTarget.value })} />
                          <TemplateEditorGuidance id="template-editor-npm-registry-help" help={i18n.t('webServices.managed.help.npmRegistry')} error={error('npmRegistryURL')} visible={templateValidationVisible()} />
                        </div>
                        <div>
                          <TemplateEditorLabel for="template-editor-npm-executable" label={i18n.t('webServices.managed.npmExecutable')} />
                          <Input id="template-editor-npm-executable" data-template-field="npmExecutable" value={draft().npmExecutable} class="font-mono" placeholder={i18n.t('webServices.managed.placeholders.npmExecutable')} aria-invalid={invalid('npmExecutable') ? 'true' : undefined} aria-describedby="template-editor-npm-executable-help" onInput={(event) => update({ npmExecutable: event.currentTarget.value })} />
                          <TemplateEditorGuidance id="template-editor-npm-executable-help" help={i18n.t('webServices.managed.help.npmExecutable')} error={error('npmExecutable')} visible={templateValidationVisible()} />
                        </div>
                        <div class="sm:col-span-2">
                          <TemplateEditorLabel for="template-editor-npm-token-parameter" label={i18n.t('webServices.managed.npmAuthTokenParameter')} />
                          <Input id="template-editor-npm-token-parameter" data-template-field="npmAuthTokenParameter" value={draft().npmAuthTokenParameter} class="font-mono" placeholder={i18n.t('webServices.managed.placeholders.npmAuthTokenParameter')} aria-invalid={invalid('npmAuthTokenParameter') ? 'true' : undefined} aria-describedby="template-editor-npm-token-parameter-help" onInput={(event) => update({ npmAuthTokenParameter: event.currentTarget.value })} />
                          <TemplateEditorGuidance id="template-editor-npm-token-parameter-help" help={i18n.t('webServices.managed.help.npmAuthTokenParameter')} error={error('npmAuthTokenParameter')} visible={templateValidationVisible()} />
                        </div>
                      </div>
                    </details>
                    <Show when={draft().hostLifecyclePlan} fallback={(
                      <section class="service-template-lifecycle-plan mt-4" data-testid="host-lifecycle-plan-pending">
                        <h4 class="text-[11px] font-semibold leading-5 text-foreground">{i18n.t('webServices.managed.managedLifecycle')}</h4>
                        <p class="mt-1 text-[11px] leading-4 text-muted-foreground">{i18n.t('webServices.managed.lifecyclePlanAfterSave')}</p>
                      </section>
                    )}>{(plan) => (
                      <div class="mt-4">
                        <HostLifecyclePlanDetails plan={plan()} templateCommands="reference" />
                      </div>
                    )}</Show>
                    <div class="mt-3">
                      <TemplateEditorLabel for="template-editor-start-script" label={i18n.t('webServices.managed.startScript')} required />
                      <Textarea id="template-editor-start-script" data-template-field="startScript" value={draft().startScript} rows={7} class="font-mono text-xs" placeholder={i18n.t('webServices.managed.placeholders.startScript')} aria-invalid={invalid('startScript') ? 'true' : undefined} aria-describedby="template-editor-start-script-help" onInput={(event) => update({ startScript: event.currentTarget.value })} />
                      <TemplateEditorGuidance id="template-editor-start-script-help" help={i18n.t('webServices.managed.help.startScript')} error={error('startScript')} visible={templateValidationVisible()} />
                    </div>
                    <details class="service-template-editor__advanced mt-3" open={Boolean(draft().installScript || draft().stopScript || draft().uninstallScript)}>
                      <summary class="cursor-pointer py-2 text-xs font-medium text-muted-foreground">{i18n.t('webServices.managed.lifecycleHooks')}</summary>
                      <div class="space-y-3 pb-1 pt-2">
                        <div>
                          <TemplateEditorLabel
                            for="template-editor-install-script"
                            label={i18n.t(draft().hostLifecyclePlan?.install.steps.some((step) => step.kind === 'prepare_verified_package' || step.kind === 'prepare_verified_node_runtime') ? 'webServices.managed.afterInstallHook' : 'webServices.managed.installScript')}
                          />
                          <Textarea id="template-editor-install-script" value={draft().installScript} rows={5} class="font-mono text-xs" placeholder={i18n.t('webServices.managed.placeholders.installScript')} aria-describedby="template-editor-install-script-help" onInput={(event) => update({ installScript: event.currentTarget.value })} />
                          <p id="template-editor-install-script-help" class="mt-1 text-[11px] leading-4 text-muted-foreground">
                            {i18n.t(draft().hostLifecyclePlan?.install.steps.some((step) => step.kind === 'prepare_verified_package' || step.kind === 'prepare_verified_node_runtime') ? 'webServices.managed.help.afterInstallHook' : 'webServices.managed.help.installScript')}
                            <Show when={!draft().installScript.trim()}> {i18n.t('webServices.managed.noAdditionalCommand')}</Show>
                          </p>
                        </div>
                        <div class="grid gap-3 sm:grid-cols-2">
                          <div>
                            <TemplateEditorLabel for="template-editor-stop-script" label={i18n.t('webServices.managed.beforeStopHook')} />
                            <Textarea id="template-editor-stop-script" value={draft().stopScript} rows={4} class="font-mono text-xs" placeholder={i18n.t('webServices.managed.placeholders.stopScript')} aria-describedby="template-editor-stop-script-help" onInput={(event) => update({ stopScript: event.currentTarget.value })} />
                            <p id="template-editor-stop-script-help" class="mt-1 text-[11px] leading-4 text-muted-foreground">
                              {i18n.t('webServices.managed.help.beforeStopHook')}<Show when={!draft().stopScript.trim()}> {i18n.t('webServices.managed.noAdditionalCommand')}</Show>
                            </p>
                          </div>
                          <div>
                            <TemplateEditorLabel for="template-editor-uninstall-script" label={i18n.t('webServices.managed.beforeUninstallHook')} />
                            <Textarea id="template-editor-uninstall-script" value={draft().uninstallScript} rows={4} class="font-mono text-xs" placeholder={i18n.t('webServices.managed.placeholders.uninstallScript')} aria-describedby="template-editor-uninstall-script-help" onInput={(event) => update({ uninstallScript: event.currentTarget.value })} />
                            <p id="template-editor-uninstall-script-help" class="mt-1 text-[11px] leading-4 text-muted-foreground">
                              {i18n.t('webServices.managed.help.beforeUninstallHook')}<Show when={!draft().uninstallScript.trim()}> {i18n.t('webServices.managed.noAdditionalCommand')}</Show>
                            </p>
                          </div>
                        </div>
                      </div>
                    </details>
                  </Show>

                  <Show when={draft().kind === 'container'}>
                    <div class="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-[1fr_160px]">
                      <div>
                        <TemplateEditorLabel for="template-editor-image" label={i18n.t('webServices.managed.containerImage')} required />
                        <Input id="template-editor-image" data-template-field="image" value={draft().image} class="font-mono" placeholder={i18n.t('webServices.managed.placeholders.containerImage')} aria-invalid={invalid('image') ? 'true' : undefined} aria-describedby="template-editor-image-help" onInput={(event) => update({ image: event.currentTarget.value })} />
                        <TemplateEditorGuidance id="template-editor-image-help" help={i18n.t('webServices.managed.help.containerImage')} error={error('image')} visible={templateValidationVisible()} />
                      </div>
                      <div>
                        <TemplateEditorLabel for="template-editor-port" label={i18n.t('webServices.managed.containerPort')} required />
                        <Input id="template-editor-port" data-template-field="containerPort" type="number" min="1" max="65535" value={draft().containerPort} placeholder={i18n.t('webServices.managed.placeholders.containerPort')} inputmode="numeric" aria-invalid={invalid('containerPort') ? 'true' : undefined} aria-describedby="template-editor-port-help" onInput={(event) => update({ containerPort: event.currentTarget.value })} />
                        <TemplateEditorGuidance id="template-editor-port-help" help={i18n.t('webServices.managed.help.containerPort')} error={error('containerPort')} visible={templateValidationVisible()} />
                      </div>
                    </div>
                    <details class="service-template-editor__advanced mt-3" open={Boolean(draft().entrypoint || draft().command || draft().environment)}>
                      <summary class="cursor-pointer py-2 text-xs font-medium text-muted-foreground">{i18n.t('webServices.managed.optionalContainerSettings')}</summary>
                      <div class="space-y-3 pb-1 pt-2">
                        <div><TemplateEditorLabel for="template-editor-entrypoint" label={i18n.t('webServices.managed.entrypoint')} /><Input id="template-editor-entrypoint" value={draft().entrypoint} class="font-mono" placeholder={i18n.t('webServices.managed.placeholders.entrypoint')} onInput={(event) => update({ entrypoint: event.currentTarget.value })} /></div>
                        <div class="grid gap-3 sm:grid-cols-2">
                          <div><TemplateEditorLabel for="template-editor-command" label={i18n.t('webServices.managed.commandArguments')} /><Textarea id="template-editor-command" value={draft().command} rows={5} class="font-mono text-xs" placeholder={i18n.t('webServices.managed.placeholders.commandArguments')} onInput={(event) => update({ command: event.currentTarget.value })} /></div>
                          <div><TemplateEditorLabel for="template-editor-environment" label={i18n.t('webServices.managed.environmentVariables')} /><Textarea id="template-editor-environment" data-template-field="environment" value={draft().environment} rows={5} class="font-mono text-xs" placeholder={i18n.t('webServices.managed.placeholders.environmentVariables')} aria-invalid={invalid('environment') ? 'true' : undefined} aria-describedby="template-editor-environment-help" onInput={(event) => update({ environment: event.currentTarget.value })} /><TemplateEditorGuidance id="template-editor-environment-help" help={i18n.t('webServices.managed.help.environmentVariables')} error={error('environment')} visible={templateValidationVisible()} /></div>
                        </div>
                      </div>
                    </details>
                  </Show>

                  <Show when={draft().kind === 'compose'}>
                    <div class="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-[1fr_180px]">
                      <div>
                        <TemplateEditorLabel for="template-editor-main-service" label={i18n.t('webServices.managed.composeMainService')} required />
                        <Input id="template-editor-main-service" data-template-field="mainService" value={draft().mainService} placeholder={i18n.t('webServices.managed.placeholders.composeMainService')} aria-invalid={invalid('mainService') ? 'true' : undefined} aria-describedby="template-editor-main-service-help" onInput={(event) => update({ mainService: event.currentTarget.value })} />
                        <TemplateEditorGuidance id="template-editor-main-service-help" help={i18n.t('webServices.managed.help.composeMainService')} error={error('mainService')} visible={templateValidationVisible()} />
                      </div>
                      <div>
                        <TemplateEditorLabel for="template-editor-compose-port" label={i18n.t('webServices.managed.containerPort')} required />
                        <Input id="template-editor-compose-port" data-template-field="containerPort" type="number" min="1" max="65535" value={draft().containerPort} placeholder={i18n.t('webServices.managed.placeholders.containerPort')} inputmode="numeric" aria-invalid={invalid('containerPort') ? 'true' : undefined} aria-describedby="template-editor-compose-port-help" onInput={(event) => update({ containerPort: event.currentTarget.value })} />
                        <TemplateEditorGuidance id="template-editor-compose-port-help" help={i18n.t('webServices.managed.help.containerPort')} error={error('containerPort')} visible={templateValidationVisible()} />
                      </div>
                    </div>
                    <div class="mt-3">
                      <TemplateEditorLabel for="template-editor-compose-yaml" label={i18n.t('webServices.managed.composeYAML')} required />
                      <Textarea id="template-editor-compose-yaml" data-template-field="composeYAML" value={draft().composeYAML} rows={14} class="font-mono text-xs" placeholder={i18n.t('webServices.managed.placeholders.composeYAML')} aria-invalid={invalid('composeYAML') ? 'true' : undefined} aria-describedby="template-editor-compose-yaml-help" onInput={(event) => update({ composeYAML: event.currentTarget.value })} />
                      <TemplateEditorGuidance id="template-editor-compose-yaml-help" help={i18n.t('webServices.managed.help.composeYAML')} error={error('composeYAML')} visible={templateValidationVisible()} />
                    </div>
                  </Show>
                </section>
                </fieldset>
              </div>
            );
          }}</Show>
        </div>
      </EnvAppDrawer>

      <DirectoryPicker
        open={presented() && (templateDrawerOpen() && workspacePickerOpen())}
        onOpenChange={setWorkspacePickerOpen}
        {...workspacePicker}
        initialPath={workspacePickerInitialPath() || "/"}
        title={i18n.t('webServices.managed.selectWorkspace')}
        confirmText={i18n.t('common.actions.confirm')}
        cancelText={i18n.t('common.actions.cancel')}
        onSelect={setWorkspacePath}
      />

      <GitTemplateImport
        open={presented() && (gitImportOpen())}
        environmentName={ctx.env()?.name || ctx.env_id()}
        template={gitImportTemplate()}
        marketSource={marketSource()}
        reviewIdentity={JSON.stringify([managedResource.identity(), ctx.resourceCacheAccess?.().generation])}
        reviewPurpose={sourceReviewPurpose()}
        onReviewed={marketSource() ? (preview) => {
          if (sourceReviewPurpose() === 'copy') {clearCopySource();setCopySourcePreview(preview);beginTemplateDuplicate(preview.template);}
          else {clearInstallSource();setInstallSourcePreview(preview);beginTemplateInstall(preview.template);}
        } : undefined}
        onClose={() => setGitImportOpen(false)}
        onImported={() => {
          setTemplateCollection('library');
          setTemplateCategory('all');
          setTemplateSearch('');
          void loadManaged(true);
          notify.success(i18n.t('webServices.managed.templateSaved'), i18n.t('webServices.managed.templateSavedMessage'));
        }}
        serviceName={(id) => managedState().find((item) => item.service_id === id)?.name || id}
      />
      <Dialog open={presented() && (templateDuplicate() !== null)} onOpenChange={(open) => { if (!open && !templateSaving()) cancelTemplateDuplicate(); }} title={i18n.t('webServices.managed.duplicateTemplate')} footer={<div class="flex justify-end gap-2"><Button size="sm" variant="outline" onClick={cancelTemplateDuplicate} disabled={templateSaving()}>{i18n.t('webServices.actions.cancel')}</Button><Button size="sm" variant="default" onClick={() => void duplicateTemplate()} disabled={templateSaving() || !templateDuplicateName().trim()}>{i18n.t('webServices.managed.duplicate')}</Button></div>}><div class="space-y-3"><p class="text-[length:var(--floe-type-body)] text-muted-foreground">{i18n.t('webServices.managed.duplicateNote')}</p><div><label for="template-copy-name" class="mb-1 block text-xs font-medium">{i18n.t('webServices.managed.templateName')}</label><Input id="template-copy-name" disabled={templateSaving()} maxlength={80} value={templateDuplicateName()} onInput={(event) => {copyRequestID=managedRequestID();setTemplateDuplicateName(event.currentTarget.value);}} autofocus /></div></div></Dialog>

      <ConfirmDialog open={presented() && (templateDelete() !== null)} onOpenChange={(open) => { if (!open) setTemplateDelete(null); }} title={i18n.t('webServices.managed.deleteTemplate')} confirmText={i18n.t('webServices.actions.delete')} variant="destructive" loading={templateSaving()} onConfirm={() => void deleteTemplate()}><p class="text-[length:var(--floe-type-body)]">{i18n.t('webServices.managed.deleteTemplateQuestion', { name: templateDelete()?.name ?? '' })}</p></ConfirmDialog>

      <Dialog open={presented() && (managedLogs() !== null)} onOpenChange={(open) => { if (!open) setManagedLogs(null); }} title={i18n.t('webServices.managed.logsTitle')} footer={<div class="flex justify-end"><Button size="sm" variant="outline" onClick={() => setManagedLogs(null)}>{i18n.t('webServices.actions.cancel')}</Button></div>}><Show when={managedLogIsHost()}><p class="mb-3 text-xs text-muted-foreground">{i18n.t('webServices.managed.logScope')}</p></Show><pre class="max-h-96 overflow-auto rounded-md bg-muted/40 p-3 text-[11px] whitespace-pre-wrap">{(managedLogs() ?? []).join('\n') || i18n.t('webServices.managed.noLogs')}</pre></Dialog>

      <DialogPlacementProvider mode="global">
        <EnvAppDrawer
          open={presented() && (releasePickerTarget() !== null)}
          class="managed-service-version-drawer"
          bodyClass="h-full min-h-0"
          onOpenChange={(open) => { if (!open) closeReleasePicker(); }}
          title={releasePickerTarget()?.kind === 'service'
            ? `${releasePickerTarget()?.name} · ${i18n.t('webServices.managed.chooseVersion')}`
            : i18n.t('webServices.managed.releaseTitle', { name: releasePickerTarget()?.name ?? '' })}
          footer={<div class="w-full space-y-3" data-testid="managed-release-footer">
            <Show when={releasePickerTarget()?.kind === 'service'}>
              <div class="space-y-2" aria-live="polite">
                <Show when={selectedReleaseCandidate()}>
                  <p class="text-xs leading-5 text-muted-foreground" data-testid="managed-release-impact">{selectedReleaseCandidate()?.is_current || selectedReleaseCandidate()?.relation === 'same'
                    ? i18n.t('webServices.managed.updateNotRequired')
                    : managedUpdatePlanRequiresStopped() ? i18n.t('webServices.managed.stopBeforeSwitch')
                    : releaseServiceStopped() ? i18n.t('webServices.managed.updateKeepsStopped') : i18n.t('webServices.managed.updateInterruptsService')}</p>
                </Show>
                <Show when={pendingUpdateNotices().length > 0}><button type="button" class="cursor-pointer text-xs font-medium text-warning underline underline-offset-4" onClick={focusUpdateNotices}>{i18n.t('webServices.managed.reviewNewNotices')}</button></Show>
                <Show when={updateError()}><div role="alert" class="flex items-start justify-between gap-3 text-xs leading-5 text-destructive"><span>{updateError()}</span><Show when={updatePreparation.error()}><button type="button" class="shrink-0 cursor-pointer underline underline-offset-4" onClick={() => updatePreparation.refresh()}>{i18n.t('webServices.managed.retry')}</button></Show></div></Show>
              </div>
            </Show>
            <ServiceTemplateActions class="managed-release-actions" secondary={<>
              <Button size="lg" variant="outline" onClick={closeReleasePicker}>{i18n.t('webServices.actions.cancel')}</Button>
            </>}>
              <Show when={releasePickerTarget()?.kind === 'template'}><Button size="lg" variant="default" onClick={confirmReleaseSelection} disabled={!canManageManagedService() || !selectedReleaseCandidate()?.selectable}>{releaseSelectionActionLabel('webServices.managed.deploySelectedRelease')}</Button></Show>
              <Show when={releasePickerTarget()?.kind === 'service'}><Button size="lg" variant="default" class="managed-release-submit min-w-0" data-testid="managed-release-submit" title={updateActionLabel()} aria-label={updateActionLabel()} onClick={() => void submitManagedUpdatePlan()} disabled={updateActionDisabled()}><span class="flex min-w-0 items-center"><Show when={updateActionParts().length === 2} fallback={<span class="truncate">{updateActionLabel()}</span>}><span class="shrink-0 whitespace-pre">{updateActionParts()[0]}</span><span class="min-w-0 truncate">{selectedVersionLabel()}</span><span class="shrink-0 whitespace-pre">{updateActionParts()[1]}</span></Show></span></Button></Show>
            </ServiceTemplateActions>
          </div>}
        >
          <div class="flex h-full min-h-0 flex-col gap-3 overflow-hidden p-1" data-testid="managed-release-drawer-body">
            <Show when={releasePickerTarget()?.kind === 'service' && releasePickerService()?.release_status.current_release}>{(identity) => <div class="flex shrink-0 items-center gap-2 text-xs text-muted-foreground"><span>{i18n.t('webServices.managed.currentRelease')}</span><span class="min-w-0 truncate font-mono font-medium text-foreground" title={releaseIdentityLabel(identity())}>{releaseIdentityLabel(identity())}</span><span class="ml-auto shrink-0">{i18n.t(managementStatusKey(releasePickerService()?.status ?? releasePickerService()?.observed_state ?? 'inspection_unavailable'))}</span></div>}</Show>
            <Show when={releasePickerTarget()?.authTokenParameter}>{(parameterName) => <div class="shrink-0 rounded-lg border p-3"><label class="mb-1 block text-xs font-medium" for="managed-release-token">{i18n.t('webServices.managed.registryToken', { parameter: parameterName() })}</label><Input id="managed-release-token" type="password" autocomplete="off" value={releaseSecretParameters()[parameterName()] ?? ''} onInput={(event) => setReleaseSecretParameters((current) => ({ ...current, [parameterName()]: event.currentTarget.value }))} /><p class="mt-1 text-[11px] text-muted-foreground">{i18n.t('webServices.managed.registryTokenDescription')}</p><Show when={!releaseCandidates() && !releaseCandidatesLoading()}><p class="mt-2 text-[11px] text-foreground">{i18n.t('webServices.managed.releaseTokenRefreshPrompt')}</p></Show></div>}</Show>
            <div class="min-h-0 flex-1">
              <ManagedReleaseCandidates
                result={releaseCandidates()} loading={releaseCandidatesLoading()} requestPhase={releaseRequestPhase()}
                onRefresh={() => void loadReleaseCandidates(releasePickerTarget(), 'refresh')}
                queuedVerificationCount={releaseVerificationQueuedIDs().length} verificationCount={releaseVerificationActiveIDs().length}
                queuedVerificationIDs={releaseVerificationQueuedIDs()} checkingVerificationIDs={releaseVerificationActiveIDs()}
                error={releaseLookupError() || releaseCandidatesError()} query={releaseQuery()} filter={releaseFilter()} selectedID={selectedReleaseID()}
                onQueryChange={(value) => { setReleaseQuery(value); setReleaseLookupError(''); }} onFilterChange={setReleaseFilter}
                onLookup={releaseCandidates() && (releasePickerTarget()?.service?.deployment === 'container' || templateByID(releasePickerTarget()?.id ?? '')?.deployment === 'container') ? (tag) => void loadReleaseCandidates(releasePickerTarget(), 'lookup', { tag }) : undefined}
                onSelect={(candidateID) => { setSelectedReleaseID(candidateID); setManagedUpdatePlanError(''); }}
                onVerify={prioritizeReleaseVerification} onVisible={scheduleVisibleReleaseVerification}
                onLoadMore={() => { const result = releaseCandidates(); if (!releaseCandidatesLoading() && result?.has_more && result.cursor_id) void loadReleaseCandidates(releasePickerTarget(), 'continue', { cursorID: result.cursor_id }); }}
                showRiskHints={releasePickerTarget()?.kind === 'template'} defaultKind={selectedReleaseDefaultKind()}
                compact={releasePickerTarget()?.kind === 'service'} disabled={managedReleaseSubmitting() || releaseOperationActive()}
                renderSelectedContent={managedUpdatePlan() ? () => <Show when={releasePickerTarget()?.kind === 'service' && managedUpdatePlan()}><section class="space-y-4" data-testid="managed-update-plan">
                  <Show when={managedUpdatePlan()?.runtime_changes?.length}><section class="managed-release-changes">
                    <h4>{i18n.t('webServices.sources.executionChanges')}</h4>
                    <dl><For each={managedUpdatePlan()?.runtime_changes}>{change => <div><dt>{i18n.t(updateChangeLabels[change.field] ?? 'webServices.sources.executionChanges')}</dt><For each={change.details}>{detail => <dd>{detail}</dd>}</For></div>}</For></dl>
                    <Show when={managedUpdatePlan()?.requires_runtime_consent}><Checkbox size="sm" checked={runtimeConsent()} disabled={managedReleaseSubmitting() || Boolean(updateAdminRequired())} onChange={setRuntimeConsent} label={i18n.t('webServices.managed.acceptRuntimeChanges')} /></Show>
                    <Show when={updateAdminRequired()}><p>{i18n.t('webServices.management.problems.adminRequired')}</p></Show>
                  </section></Show>
                  <For each={managedUpdatePlan()?.missing_parameters}>{parameter => <label class="grid gap-1.5 text-xs"><span class="font-medium">{parameter.label || parameter.name}</span><Input type={parameter.type === 'secret' ? 'password' : 'text'} required autocomplete="off" disabled={managedReleaseSubmitting()} value={updateParameters()[parameter.name] ?? ''} onInput={event => setUpdateParameters(previous => ({...previous,[parameter.name]:event.currentTarget.value}))}/><Show when={parameter.description}><span class="text-muted-foreground">{parameter.description}</span></Show></label>}</For>
                  <Show when={updateNotices().length > 0}><ManagedTemplateNotices presentation="inline" notices={localizedManagedNotices(updateNotices(), managedUpdatePlan()?.localizations ?? releasePickerService()?.localizations, i18n.locale(), managedUpdatePlan()?.default_locale ?? releasePickerService()?.default_locale)} accepted={updateNoticeChecks()} disabled={managedReleaseSubmitting()} onAcceptedChange={(id, accepted) => setUpdateNoticeAcceptances((current) => ({ ...current, [id]: accepted ? updateNotices().find((notice) => notice.id === id)!.revision : 0 }))} /></Show>
                  <Show when={updateRiskIDs().length > 0}><div class={cn(updateNotices().length > 0 && 'border-t border-border/60 pt-3')}><ManagedReleaseRiskHints quiet riskIDs={updateRiskIDs()} /></div></Show>
                  <details class="managed-release-details text-xs"><summary class="cursor-pointer text-muted-foreground">{i18n.t('webServices.managed.releaseDetails')}</summary><dl class="mt-3 grid gap-2 text-xs">
                    <div><dt class="text-muted-foreground">{i18n.t('webServices.management.workspace')}</dt><dd class="mt-1 break-all font-mono">{releasePickerService()?.workspace_path}</dd></div>

                  </dl></details>
                </section></Show> : undefined}
              />
            </div>
          </div>
        </EnvAppDrawer>
      </DialogPlacementProvider>

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        open={!!deleteID()}
        onOpenChange={(open) => {
          if (!open) setDeleteID(null);
        }}
        title={i18n.t('webServices.dialog.deleteTitle')}
        confirmText={i18n.t('webServices.actions.delete')}
        variant="destructive"
        loading={deleting()}
        onConfirm={() => void doDelete(deleteID() || '')}
      >
        <div class="space-y-2">
          <p class="text-[length:var(--floe-type-body)]">
            {i18n.t('webServices.dialog.deleteQuestionPrefix')}{' '}
            <span class="font-semibold">"{deleteTarget()?.name || deleteTarget()?.forward_id}"</span>?
          </p>
          <p class="text-xs text-muted-foreground">
            {i18n.t('webServices.dialog.deleteNotePrefix')}{' '}
            <span class="font-mono">{deleteTarget()?.target_url}</span> {i18n.t('webServices.dialog.deleteNoteSuffix')}
          </p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
