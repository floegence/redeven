import { uploadEnvFlowerAttachment } from './uploadEnvFlowerAttachment';
import { appDraftForThread, deleteAppDraft } from '../apps/appCreationApi';
import { createWorkspaceEffectRpc } from '../services/workspaceEffects';
import { createFlowerDownloads } from '../downloads/flowerDownloads';
import type { DownloadManager } from '../downloads/types';
import { loadFlowerTaskFile, flowerTaskFilePath, type FlowerTaskFileChunk } from '../downloads/flowerTaskFileDownload';
import { withFlowerReadDeadline } from '../../../../../flower_ui/src/requestDeadline';
import { createFlowerConversationPreferenceClient } from '../../../../../flower_ui/src/conversationPreferences';
import type { FlowerConversationPreferences } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createFlowerSourceIconResolver } from '../../../../../flower_ui/src/chat/markdown/flowerSourceIcons';
import { flowerExtensionsAdapter } from '../../../../../flower_ui/host/extensionsAdapter';
import { computerManagementAdapter } from '../../../../../flower_ui/host/computerUseAdapter';
import { computerFramePath } from '../../../../../flower_ui/host/computerFramePath';
import { toolImagePath } from '../../../../../flower_ui/host/toolImagePath';
import { loadScopedPreview, type MessageTextPage } from '../../../../../flower_ui/host/messageFilePath';
import { messageAttachmentPath } from '../../../../../flower_ui/host/messageAttachmentPath';
import { envComputerViewerFrameRate } from '../services/computerViewerPreferences';
import type { FlowerComputerFrameSource } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createFlowerModelReadResource, readFlowerModelDirectory, withFlowerModelDirectory, type FlowerModelReadResource } from '../../../../../flower_ui/src/modelDirectory';
import type { RedevenV1Rpc } from '../protocol/redeven_v1';
import { readSessionEvents, envDirectoryFavorites, fetchSessionHTTP } from '../services/sessionHTTP';
import {
  readApiJSONResponse,
  LocalApiError,
  prepareLocalApiRequestInit,
  type LocalStagedAttachmentResponse,
} from '../services/localApi';
// All Redi requests use the authenticated environment connection, including
// the ordinary Env page (which has no custom turn route).
async function fetchFlowerHTTP(input: string, init: RequestInit = {}): Promise<Response> {
  return fetchSessionHTTP(input, await prepareLocalApiRequestInit(init));
}
const fetchFlowerHTTPBase = fetchFlowerHTTP;
async function fetchFlowerJSONResponse<T>(input: string, init: RequestInit) {
  return readApiJSONResponse<T>(await fetchFlowerHTTP(input, init));
}
async function fetchFlowerJSON<T>(input: string, init: RequestInit): Promise<T> {
  return (await fetchFlowerJSONResponse<T>(input, init)).data;
}
import type { AgentSettingsResponse, AIConfig, AIModelProfile } from '../pages/settings/types';
import type {
  FlowerApprovalCommandResult,
  FlowerAttachmentCapability,
  FlowerAttachmentStagingScope,
  FlowerCanonicalReferenceOpenRequest,
  FlowerProvider,
  FlowerProviderModel,
  FlowerPermissionType,
  FlowerRouterDecision,
  FlowerTurnLaunchInput,
  FlowerRuntimeCurrentView,
  FlowerGoalResult,
  FlowerSettingsDraft,
  FlowerSettingsSnapshot,
  FlowerModelDirectory,
  FlowerModelSourceRecovery,
  FlowerSurfaceAdapter,
  FlowerSubmitInputReceipt,
  FlowerStagedAttachment,
  FlowerStagedLongTextReadResult,
  FlowerTerminalProcessSnapshot,
  FlowerToolPreview,
  FlowerThreadReadStatus,
  FlowerLiveStreamConnectInput,
} from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { FlowerCanonicalReferenceNavigationTarget } from './linkedContextNavigation';
import { requireAskFlowerContextActionEnvelope } from '../contextActions/protocol';
import { flowerRuntimeIDForEnvironment } from '../../../../../flower_ui/src/flowerRuntimeIdentity';
import {
  createRuntimeFlowerSurfaceAdapter,
  type RuntimeThreadPatchResponse,
} from '../../../../../flower_ui/src/runtimeFlowerSurfaceAdapter';
import {
  createFlowerClientRequestID,
} from '../../../../../flower_ui/src/flowerRequestIdentity';
import {
  buildFlowerTurnHTTPBody,
  buildFlowerMessageEditHTTPBody, buildFlowerQueuedEditHTTPBody,
  flowerTurnAdmissionError,
  normalizeFlowerTurnLaunchReceipt,
  type FlowerTurnHTTPResponse,
} from '../../../../../flower_ui/src/flowerTurnAdmission';
import {
  normalizeFlowerReasoningCapability,
  serializeFlowerReasoningSelection,
} from '../../../../../flower_ui/src/reasoning';
import { normalizeFlowerAttachmentCapability } from '../../../../../flower_ui/src/attachments/flowerAttachmentModel';
import {
  flowerAttachmentStagingHeaders,
  flowerStagingCapabilityHeaderName,
  normalizeFlowerAttachmentStagingScope,
} from '../../../../../flower_host_ui/src/flowerAttachmentStaging';
type EnvLocalFlowerSurfaceAdapterOptions = Readonly<{
  prepareInitialThread?: (requestID: string, modelID: string, permissionType?: FlowerPermissionType, directories?: readonly string[]) => Promise<string>;
  prepareTurnRoute?: (requestID: string, modelID?: string) => Promise<string>;
  projectID?: string;
  envPublicID: string;
  downloadManager?: DownloadManager;
  signal?: AbortSignal;
  revealHostApplication?: (applicationID: string) => void;
  envLabel: string;
  desktopSessionTargetRoute?: 'local_host' | 'remote_desktop';
  rpc: RedevenV1Rpc;
  workspaceClientIdentity?: () => object | null | undefined;
  canMutate?: boolean;
  canManageExtensions?: () => boolean;
  settingsRevision?: () => string | number;
  modelReadResource?: FlowerModelReadResource;
  isAvailable?: () => boolean;
  browserTransferAvailable?: () => boolean;
  browserTransferScope?: string;
  copy?: EnvLocalFlowerSurfaceAdapterCopy;
  onSettingsChanged?: () => void | Promise<unknown>;
  uploadAttachment?: FlowerSurfaceAdapter['uploadAttachment'];
  openDocument?: FlowerSurfaceAdapter['openDocument'];
  openMessageFile?: FlowerSurfaceAdapter['openMessageFile'];
  fileNavigation?: (defaults: Pick<FlowerSurfaceAdapter, 'loadMessageFile' | 'openMessageFile'>) => Pick<FlowerSurfaceAdapter, 'loadMessageFile' | 'openMessageFile'>;
  openMessageURL?: FlowerSurfaceAdapter['openMessageURL'];
  messageLink?: FlowerSurfaceAdapter['messageLink'];
  openCanonicalReferenceTarget?: (target: FlowerCanonicalReferenceNavigationTarget) => Promise<void>;
  openLinkedFilePreview?: FlowerSurfaceAdapter['openLinkedFilePreview'];
  openWorkingDirectoryInFileBrowser?: FlowerSurfaceAdapter['openWorkingDirectoryInFileBrowser'];
  openSharedTerminal?: FlowerSurfaceAdapter['openSharedTerminal'];
  openWorkingDirectoryInTerminal?: FlowerSurfaceAdapter['openWorkingDirectoryInTerminal'];
  workingDirectoryActionAvailability?: FlowerSurfaceAdapter['workingDirectoryActionAvailability'];
  openLinkedDirectoryBrowser?: FlowerSurfaceAdapter['openLinkedDirectoryBrowser'];
  retryModelSource?: () => Promise<void>;
  modelSourceRecovery?: FlowerModelSourceRecovery;
}>;

export type EnvLocalFlowerSurfaceAdapterCopy = Readonly<{
  currentEnvironment: string;
  usingCurrentEnvironment: string;
  environmentLocalSubtitle: string;
  missingThreadID: string;
  enterMessageBeforeSending: string;
  selectModelBeforeChat: string;
  failedToCreateChat: string;
  pluginDeleteTitle?: string; pluginDeleteBody?: string; pluginDeleteConfirm?: string;
}>;

type ThreadView = Readonly<{
  thread_id?: string;
  read_status: ThreadReadStatus;
} & Record<string, unknown>>;

type ThreadReadStatus = FlowerThreadReadStatus;

type LoadThreadResponse = Readonly<{
  client_request_id?: string;
  thread?: ThreadView;
}>;

type SubmitInputResponse = Readonly<{
  kind?: string;
  consumed_waiting_prompt_id?: string;
  current?: FlowerSubmitInputReceipt['current'];
}>;

type MarkThreadReadResponse = Readonly<{
  read_status: ThreadReadStatus;
}>;
type FlowerSecretPatch = Readonly<{ provider_id: string; api_key: string | null }>;

function trim(value: unknown): string {
  return String(value ?? '').trim();
}

async function loadEnvComputerFrame(input: FlowerComputerFrameSource & Readonly<{ signal: AbortSignal }>, projectID?: string): Promise<Blob> {
  const headers = new Headers();
  if (projectID) headers.set('X-Redeven-Project-ID', projectID);
  const response = await fetchFlowerHTTPBase(computerFramePath(input), { method: 'GET', signal: input.signal, headers });
  if (!response.ok) throw new LocalApiError({ message: 'Computer frame is unavailable.', status: response.status });
  const body = await response.blob();
  if (!body.type.startsWith('image/')) throw new Error('Computer frame returned an unsupported media type.');
  return body;
}

function mapEnvStagedLongText(raw: unknown, expected: FlowerStagedAttachment): FlowerStagedLongTextReadResult {
  const record = raw && typeof raw === 'object' ? raw as Readonly<{
    attachment?: unknown;
    text?: unknown;
    content_sha256?: unknown;
  }> : {};
  const attachment = record.attachment && typeof record.attachment === 'object'
    ? record.attachment as Readonly<{
      attachment_id?: unknown;
      display_name?: unknown;
      detected_media_type?: unknown;
      size_bytes?: unknown;
      content_sha256?: unknown;
    }>
    : {};
  const digest = trim(record.content_sha256 ?? attachment.content_sha256).toLowerCase();
  if (trim(attachment.attachment_id) !== expected.attachment_id
    || trim(attachment.display_name) !== expected.name
    || trim(attachment.detected_media_type) !== expected.mime_type
    || Number(attachment.size_bytes) !== expected.size_bytes
    || digest !== expected.digest_sha256
    || typeof record.text !== 'string') {
    throw new Error('Redi long-text restore returned mismatched attachment metadata.');
  }
  return { attachment: expected, text: record.text };
}

async function loadEnvAttachmentCapability(modelID: string): Promise<FlowerAttachmentCapability> {
  const capability = normalizeFlowerAttachmentCapability(await fetchFlowerJSON<unknown>(
    `/_redeven_proxy/api/ai/attachments/capabilities?model_id=${encodeURIComponent(trim(modelID))}`, {method:'GET'}));
  if (capability.model_id !== trim(modelID)) throw new Error('Redi attachment capability returned a different model identity.');
  return capability;
}

async function createEnvAttachmentStagingScope(targetID?: string): Promise<FlowerAttachmentStagingScope> {
  const resolvedTargetID = trim(targetID) || createFlowerClientRequestID();
  const response = await fetchFlowerJSONResponse<unknown>(
    '/_redeven_proxy/api/ai/upload-staging-scopes',
    { method: 'POST', body: JSON.stringify({ target_id: resolvedTargetID }) },
  );
  return normalizeFlowerAttachmentStagingScope(
    response.data,
    response.headers.get(flowerStagingCapabilityHeaderName()),
    resolvedTargetID,
  );
}

async function releaseEnvAttachmentStagingScope(scope: FlowerAttachmentStagingScope): Promise<void> {
  const headers = flowerAttachmentStagingHeaders(scope);
  await fetchFlowerJSON<unknown>(
    `/_redeven_proxy/api/ai/upload-staging-scopes/${encodeURIComponent(scope.staging_scope_id)}`,
    { method: 'DELETE', headers: { 'Upload-Staging-Capability': headers['Upload-Staging-Capability'] } },
  );
}

async function loadEnvStagedAttachmentPreview(
  attachment: FlowerStagedAttachment,
  scope: FlowerAttachmentStagingScope,
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await fetchFlowerHTTP(
    `/_redeven_proxy/api/ai/uploads/${encodeURIComponent(trim(attachment.attachment_id))}`,
    {
      method: 'GET',
      signal,
      headers: { ...flowerAttachmentStagingHeaders(scope), Accept: '*/*' },
    },
  );
  if (!response.ok) {
    throw new LocalApiError({
      message: `Attachment preview failed with HTTP ${response.status}.`,
      status: response.status,
      code: 'ATTACHMENT_PREVIEW_FAILED',
    });
  }
  const contentType = trim(response.headers.get('content-type')).toLowerCase();
  const safeType = contentType === 'application/pdf'
    || contentType === 'application/octet-stream'
    || contentType === 'image/png'
    || contentType === 'image/jpeg'
    || contentType === 'image/gif'
    || contentType === 'image/webp'
    || contentType === 'text/plain'
    || contentType === 'text/plain; charset=utf-8';
  if (!safeType) throw new Error('Redi returned an unsupported attachment preview content type.');
  return response.blob();
}

async function loadEnvMessageAttachment(url: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetchFlowerHTTP(messageAttachmentPath(url), {
    method: 'GET',
    signal,
    headers: { Accept: 'text/plain, image/png, image/jpeg, image/gif, image/webp, application/pdf, application/octet-stream' },
  });
  if (!response.ok) {
    throw new LocalApiError({
      message: `Attachment preview failed with HTTP ${response.status}.`,
      status: response.status,
      code: 'ATTACHMENT_PREVIEW_FAILED',
    });
  }
  return response.blob();
}

async function previewEnvStagedAttachment(
  attachment: FlowerStagedAttachment,
  scope: FlowerAttachmentStagingScope,
): Promise<void> {
  const objectURL = URL.createObjectURL(await loadEnvStagedAttachmentPreview(attachment, scope));
  window.open(objectURL, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(objectURL), 60_000);
}

function parseCanonicalReferenceOpenTarget(raw: unknown): FlowerCanonicalReferenceNavigationTarget {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Redi canonical reference open target is invalid.');
  }
  const target = raw as Record<string, unknown>;
  const kind = trim(target.kind);
  const path = trim(target.path);
  if ((kind !== 'file' && kind !== 'directory') || !path || (target.label !== undefined && typeof target.label !== 'string')) {
    throw new Error('Redi canonical reference open target is invalid.');
  }
  return {
    kind,
    label: trim(target.label),
    path,
  };
}

function adapterCopy(options: EnvLocalFlowerSurfaceAdapterOptions): EnvLocalFlowerSurfaceAdapterCopy {
  return {
    get currentEnvironment() { return options.copy?.currentEnvironment ?? 'This environment'; },
    get usingCurrentEnvironment() { return options.copy?.usingCurrentEnvironment ?? 'Using this environment'; },
    get environmentLocalSubtitle() { return options.copy?.environmentLocalSubtitle ?? 'Environment-local Redi'; },
    get missingThreadID() { return options.copy?.missingThreadID ?? 'Missing thread id.'; },
    get enterMessageBeforeSending() { return options.copy?.enterMessageBeforeSending ?? 'Enter a message before sending.'; },
    get selectModelBeforeChat() { return options.copy?.selectModelBeforeChat ?? 'Select a Redi model before starting a chat.'; },
    get failedToCreateChat() { return options.copy?.failedToCreateChat ?? 'Failed to create Redi chat.'; },
  };
}

function positiveInteger(raw: unknown): number | undefined {
  const value = Number(raw ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function normalizePermissionType(raw: unknown): FlowerPermissionType {
  const value = trim(raw).toLowerCase();
  if (value === 'workspace' || value === 'auto_approval' || value === 'readonly' || value === 'full_access') return value;
  return 'approval_required';
}

function mapProviderModel(model: NonNullable<NonNullable<AIConfig['providers']>[number]['models']>[number]): FlowerProviderModel {
  return {
    model_name: trim(model.model_name),
    web_search_enabled: model.web_search_enabled, supports_tools: model.supports_tools,
    display_name: model.display_name, status: model.status,
    model_digest: model.model_digest, quantization: model.quantization, unavailable: model.unavailable,
    ...(trim(model.wire_model_name) ? { wire_model_name: trim(model.wire_model_name) } : {}),
    ...(positiveInteger(model.context_window) ? { context_window: positiveInteger(model.context_window) } : {}),
    ...(positiveInteger(model.max_output_tokens) ? { max_output_tokens: positiveInteger(model.max_output_tokens) } : {}),
    ...(positiveInteger(model.effective_context_window_percent) ? { effective_context_window_percent: positiveInteger(model.effective_context_window_percent) } : {}),
    ...(Array.isArray(model.input_modalities) ? { input_modalities: model.input_modalities.map(trim).filter(Boolean) } : {}),
    ...(normalizeFlowerReasoningCapability(model.reasoning_capability) ? { reasoning_capability: normalizeFlowerReasoningCapability(model.reasoning_capability) } : {}),
    ...(serializeFlowerReasoningSelection(model.default_reasoning_selection) ? { default_reasoning_selection: serializeFlowerReasoningSelection(model.default_reasoning_selection) } : {}),
  };
}

function mapProvider(provider: NonNullable<AIConfig['providers']>[number]): FlowerProvider {
  return {
    enabled: provider.enabled,
    id: trim(provider.id),
    ...(trim(provider.name) ? { name: trim(provider.name) } : {}),
    type: provider.type,
    ...(trim(provider.base_url) ? { base_url: trim(provider.base_url) } : {}),
    ...(provider.responses_continuation === true ? { responses_continuation: true } : {}),
    ...(provider.web_search ? { web_search: { ...provider.web_search } } : {}),
    ...(provider.web_fetch ? { web_fetch: { ...provider.web_fetch } } : {}),
    model_selection: provider.model_selection,
    auth_method: provider.auth_method, account_id: provider.account_id,
    require_api_key: provider.require_api_key, strict_tool_schema: provider.strict_tool_schema,
    models: (provider.models ?? []).map(mapProviderModel).filter((model) => model.model_name),
  };
}

function restrictChatGPTForRemoteDesktop(snapshot: FlowerSettingsSnapshot, remoteDesktop: boolean): FlowerSettingsSnapshot {
  if (!remoteDesktop) return snapshot;
  return {
    ...snapshot,
    ...(snapshot.auth_capabilities ? {
      auth_capabilities: {
        ...snapshot.auth_capabilities,
        openai_chatgpt: {
          available: false,
          reason: 'local_host_required',
        },
      },
    } : {}),
    chatgpt_accounts: undefined,
    saved_chatgpt_accounts: undefined,
  };
}

export function mapEnvFlowerSettings(settings: AgentSettingsResponse): FlowerSettingsSnapshot {
  const ai = settings.ai;
  const modelProfile = ai && (ai.providers ?? []).length > 0
    ? {
        schema_version: 1 as const,
        current_model_id: trim(ai.current_model_id),
        providers: (ai.providers ?? []).map(mapProvider).filter((provider) => provider.id),
      }
    : null;
  const providerSecrets = settings.ai_secrets?.provider_api_key_set ?? {};
  const webSecrets = settings.ai_secrets?.web_search_provider_api_key_set ?? {};
  const snapshot: FlowerSettingsSnapshot = {
    auth_capabilities: settings.auth_capabilities,
    chatgpt_accounts: settings.chatgpt_accounts,
    defaults: {
      permission_type: normalizePermissionType(ai?.permission_type),
      computer_use_enabled: ai?.computer_use_enabled !== false,
      auto_update_model_catalog: ai?.auto_update_model_catalog === true,
    },
    model_profile: modelProfile,
    provider_secrets: (modelProfile?.providers ?? []).map((provider) => ({
      provider_id: provider.id,
      provider_api_key_configured: Boolean(providerSecrets[provider.id]),
      web_search_api_key_configured: Boolean(webSecrets[provider.id]),
    })),
  };
  return settings.ai_models ? withFlowerModelDirectory(snapshot, readFlowerModelDirectory(settings.ai_models)) : snapshot;
}

async function draftToModelProfile(draft: FlowerSettingsDraft): Promise<AIModelProfile> {
  const { serializeFlowerProvider } = await import('../../../../../flower_ui/src/settings/modelSelection');
  return {
    current_model_id: trim(draft.model_profile.current_model_id),
    providers: draft.model_profile.providers.map((provider) => serializeFlowerProvider(provider) as NonNullable<AIConfig['providers']>[number]),
  };
}

function envLiveMapperOptions(options: EnvLocalFlowerSurfaceAdapterOptions) {
  const envID = trim(options.envPublicID) || 'current';
  return {
    runtimeID: flowerRuntimeIDForEnvironment(envID),
    runtimeKind: 'env_local' as const,
    get sourceLabel() { return trim(options.envLabel) || adapterCopy(options).currentEnvironment; },
    get targetLabels() { return [trim(options.envLabel) || adapterCopy(options).currentEnvironment]; },
    originEnvPublicID: envID,
  };
}

function decision(options: EnvLocalFlowerSurfaceAdapterOptions): FlowerRouterDecision {
  const copy = adapterCopy(options);
  const envID = trim(options.envPublicID) || 'current';
  const envLabel = trim(options.envLabel) || copy.currentEnvironment;
  const now = Date.now();
  return {
    decision_id: `env-local-${envID}-${now}`,
    decision_revision: 1,
    route: 'env_local',
    reason_code: 'current_env_only',
    selected_handler: {
      handler_id: flowerRuntimeIDForEnvironment(envID),
      handler_kind: 'env_local',
      display_name: envLabel,
      carrier_kind: 'runtime',
      state: 'online',
      selection_source: 'router_default',
      supports_thread_kinds: ['chat', 'task'],
    },
    available_handlers: [],
    unavailable_handlers: [],
    handler_selection: {
      can_switch: false,
      lock_reason: 'env_local_surface',
      requires_user_visible_confirmation: true,
    },
    decision_scope: {
      thread_kind: 'chat',
      client_surface: 'env_app_flower_surface',
    },
    runtime_presence: {
      schema_version: 1,
      runtime_id: flowerRuntimeIDForEnvironment(envID),
      runtime_kind: 'env_local',
      carrier_kind: 'runtime',
      display_name: envLabel,
      state: 'online',
      endpoint: { visibility: 'runtime' },
      capabilities: ['chat', 'task'],
      last_seen_at_unix_ms: now,
    },
    allowed_actions: ['start_thread'],
    ui_chips: [
      { kind: 'runtime', label: copy.usingCurrentEnvironment, tone: 'normal' },
      { kind: 'source', label: envLabel, tone: 'normal' },
    ],
    blocker: null,
    created_at_unix_ms: now,
  };
}

export function createEnvFlowerModelReadResource(scope: () => string): FlowerModelReadResource {
  return createFlowerModelReadResource({
    scope,
    loadConfiguration: async signal => mapEnvFlowerSettings(await fetchFlowerJSON<AgentSettingsResponse>('/_redeven_proxy/api/settings', { method: 'GET', signal })),
    loadDirectory: async (baseline, signal) => readFlowerModelDirectory(await fetchFlowerJSON('/_redeven_proxy/api/ai/models' + (baseline ? '?mode=baseline' : ''), { method: 'GET', signal })),
  });
}

function visibleDirectory(directory: FlowerModelDirectory, exposeDesktop: boolean): FlowerModelDirectory {
  if (exposeDesktop) return directory;
  return { ...directory, current_model_id: directory.current_model_id.startsWith('desktop:') ? '' : directory.current_model_id,
    models: directory.models.filter(model => model.source !== 'desktop_model_source'),
    sources: directory.sources.filter(source => source.kind !== 'desktop_model_source'),
  };
}

export function createEnvLocalFlowerSurfaceAdapter(options: EnvLocalFlowerSurfaceAdapterOptions): FlowerSurfaceAdapter {
  const withProjectScope = (init: RequestInit = {}): RequestInit => {
    if (!options.projectID) return init;
    const headers = new Headers(init.headers);
    headers.set('X-Redeven-Project-ID', options.projectID);
    return { ...init, headers };
  };
  const fetchFlowerHTTP = (input: string, init: RequestInit = {}) => fetchFlowerHTTPBase(input, withProjectScope(init));
  const fetchFlowerJSON = async <T,>(input: string, init: RequestInit): Promise<T> => (
    await readApiJSONResponse<T>(await fetchFlowerHTTP(input, init))
  ).data;
  const settingsJSON = async <T,>(path: string, init: RequestInit): Promise<T> => {
    options.signal?.throwIfAborted();
    if (options.isAvailable?.() === false || init.method !== 'GET' && options.canMutate === false) throw new DOMException('Settings authority is unavailable.', 'NotAllowedError');
    const initSignal = init.signal ?? undefined;
    const signal = initSignal && options.signal ? AbortSignal.any([initSignal, options.signal]) : initSignal ?? options.signal;
    const result = await fetchFlowerJSON<T>(path, { ...init, signal });
    options.signal?.throwIfAborted();
    if (options.isAvailable?.() === false) throw new DOMException('Settings authority changed.', 'AbortError');
    return result;
  };
  const copy = adapterCopy(options);
  // Every continuation in a managed draft must retain the authenticated channel.
  const resolveCanonicalReference = async (request: FlowerCanonicalReferenceOpenRequest): Promise<FlowerCanonicalReferenceNavigationTarget> => {
    const threadID = trim(request.thread_id);
    const turnID = trim(request.turn_id);
    const queueID = trim(request.queue_id);
    const referenceID = trim(request.reference_id);
    if (!threadID) throw new Error(copy.missingThreadID);
    if (Boolean(turnID) === Boolean(queueID)) throw new Error('Missing exact Redi reference scope.');
    if (!referenceID) throw new Error('Missing Redi reference id.');
    return parseCanonicalReferenceOpenTarget(await fetchFlowerJSON<unknown>(
      `/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/reference-open-target`,
      {
        method: 'POST',
        body: JSON.stringify({ ...(turnID ? { turn_id: turnID } : { queue_id: queueID }), reference_id: referenceID }),
      },
    ));
  };
  const openCanonicalReferenceTarget = options.openCanonicalReferenceTarget;
  const openCanonicalReference = openCanonicalReferenceTarget
    ? async (request: FlowerCanonicalReferenceOpenRequest): Promise<void> => {
        await openCanonicalReferenceTarget(await resolveCanonicalReference(request));
      }
    : undefined;

  const resource = options.modelReadResource ?? createEnvFlowerModelReadResource(() => String(options.settingsRevision?.() ?? 0));
  const directoryForSurface = (directory: FlowerModelDirectory) => visibleDirectory(directory, options.desktopSessionTargetRoute === 'remote_desktop');
  const settingsForSurface = (snapshot: FlowerSettingsSnapshot) => {
    const guarded = restrictChatGPTForRemoteDesktop(snapshot, options.desktopSessionTargetRoute === 'remote_desktop');
    return guarded.model_directory ? withFlowerModelDirectory(guarded, directoryForSurface(guarded.model_directory)) : guarded;
  };
  const preferences = createFlowerConversationPreferenceClient({
    load: signal => fetchFlowerJSON<FlowerConversationPreferences>('/_redeven_proxy/api/ai/conversation_preferences', { method: 'GET', signal }),
    patch: patch => fetchFlowerJSON<FlowerConversationPreferences>('/_redeven_proxy/api/ai/conversation_preferences', { method: 'PATCH', body: JSON.stringify(patch) }),
  }, { signal: options.signal, canMutate: () => options.canMutate !== false });
  const loadSettings: FlowerSurfaceAdapter['loadSettings'] = async (refresh = false, signal) => withFlowerReadDeadline(async readSignal => {
    options.signal?.throwIfAborted();
    const [settings, conversation_preferences] = await Promise.all([resource.loadSettings(refresh), preferences.load(readSignal)]);
    options.signal?.throwIfAborted();
    const snapshot = { ...settings, conversation_preferences };
    if (options.isAvailable?.() === false) throw new DOMException('Redi settings load cancelled.', 'AbortError');
    return settingsForSurface(snapshot);
  }, 'Redi settings read timed out.', signal && options.signal ? AbortSignal.any([signal, options.signal]) : signal ?? options.signal, 0);

  const messageFiles: Pick<FlowerSurfaceAdapter, 'loadMessageFile' | 'openMessageFile'> = {
    loadMessageFile: ({ path, signal, ...read }) => loadScopedPreview(path, read, signal, async url => {
      signal.throwIfAborted();
      const response = await fetchFlowerHTTP(url, { method: 'GET', signal });
      if (!response.ok) await readApiJSONResponse(response);
      if (!read.progress || !response.body || response.headers.get('content-encoding')) return response.blob();
      const total = Number(response.headers.get('content-length'));
      if (!total) return response.blob();
      const reader = response.body.getReader();
      const parts: Uint8Array<ArrayBuffer>[] = [];
      let loaded = 0;
      try {
        for (;;) {
          signal.throwIfAborted();
          const chunk = await reader.read();
          if (chunk.done) break;
          loaded += chunk.value.byteLength;
          if (loaded > total) throw new Error('File changed during preview.');
          parts.push(chunk.value);
          read.progress({loaded, total});
        }
        if (loaded !== total) throw new Error('Incomplete preview.');
        return new Blob(parts, { type: response.headers.get('content-type') ?? '' });
      } finally { await reader.cancel().catch(() => undefined); }
    }, url => fetchFlowerJSON<MessageTextPage>(url, {method: 'GET', signal})),
    ...(options.openMessageFile ? { openMessageFile: options.openMessageFile } : {}),
  };
  const uploadAttachment: NonNullable<FlowerSurfaceAdapter['uploadAttachment']> = options.uploadAttachment
    ?? (input => uploadEnvFlowerAttachment(input, fetchFlowerJSON<LocalStagedAttachmentResponse>));
  // Compose host routing before the runtime installs lifetime/authority guards.
  return createRuntimeFlowerSurfaceAdapter({
    signal: options.signal,
    runtime: {
      runtime_id: flowerRuntimeIDForEnvironment(options.envPublicID),
      runtime_kind: 'env_local',
      carrier_kind: 'runtime',
      get display_name() { return trim(options.envLabel) || copy.currentEnvironment; },
      get subtitle() { return copy.environmentLocalSubtitle; },
    },
    get canMutate() { return options.canMutate !== false; },
    supportsWorkerReportRetry: Boolean(options.projectID),
    prepareThreadDeletion: async threadID => {
      try {
        const draft = await appDraftForThread(threadID);
        const { removeAppComposer } = await import('../apps/appComposerPersistence');
        return { title: options.copy?.pluginDeleteTitle ?? 'Delete this app draft?', description: options.copy?.pluginDeleteBody ?? 'This deletes the dedicated conversation, source and preview. Installed apps are kept.', confirmLabel: options.copy?.pluginDeleteConfirm ?? 'Delete draft', commit: async () => {await deleteAppDraft(draft); await removeAppComposer(draft.id).catch(() => {});} };
      } catch(error) { if(error instanceof LocalApiError && error.status===404)return undefined;throw error; }
    },
    transport: {
      sideRequest: (method, path, body, staging, signal) => fetchFlowerJSON(path, { method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }), ...(staging ? { headers: flowerAttachmentStagingHeaders(staging) } : {}) }),
      sideAttachments: {loadAttachmentCapability: loadEnvAttachmentCapability, createAttachmentStagingScope: createEnvAttachmentStagingScope,
        loadMessageAttachment: ({url, signal}) => loadEnvMessageAttachment(url, signal), loadStagedAttachmentPreview: loadEnvStagedAttachmentPreview,
        uploadAttachment, releaseAttachmentStagingScope: releaseEnvAttachmentStagingScope},
      connectSideStream: (path, signal) => readSessionEvents(path, {...withProjectScope(), method: 'GET', signal: signal ?? undefined}),
      listThreads: input => fetchFlowerJSON('/_redeven_proxy/api/ai/threads?' + new URLSearchParams({ limit: String(input?.limit ?? 25), ...(input?.cursor ? { cursor: input.cursor } : {}) }), { method: 'GET', signal: input?.signal }),
      loadThread: (threadID, signal) => fetchFlowerJSON<unknown>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}`, { method: 'GET', signal }),
      releaseHistory: async (threadID, input) => { await fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/history-release', { method: 'POST', body: JSON.stringify(input) }); },
      loadHistory: (threadID, input, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/history', { method: 'POST', body: JSON.stringify(input), signal }),
      reading: {
        controls: (id, cursor, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/reading-controls`, { method: 'POST', body: JSON.stringify(cursor), signal }),
        reviewStop: (id, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/reading-stop-scope`, { method: 'POST', body: '{}', signal }),
        children: (id, cursor, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/reading-children`, { method: 'POST', body: JSON.stringify(cursor ? { cursor } : { include_highlights: true }), signal }),
        page: (id, input, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/reading-page`, { method: 'POST', body: JSON.stringify(input), signal }),
        locate: (id, key, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/reading-locate`, { method: 'POST', body: JSON.stringify(key), signal }),
        details: (id, input, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/reading-details`, { method: 'POST', body: JSON.stringify(input), signal }),
      },
      loadHistoryPage: (threadID, input, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/history-page', { method: 'POST', body: JSON.stringify(input), signal }),
      loadActivityValue: (threadID, input, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/activity-value', { method: 'POST', body: JSON.stringify(input), signal }),
      loadActivityStructure: (threadID, input, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/activity-structure', { method: 'POST', body: JSON.stringify(input), signal }),
      loadActivityField: (threadID, input, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/activity-field', { method: 'POST', body: JSON.stringify(input), signal }),
      loadTurnError: (threadID, turnID, runID, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/turn-error', { method: 'POST', body: JSON.stringify({ turn_id: turnID, run_id: runID }), signal }),
      loadHistoryItem: (threadID, itemID, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/history-item', { method: 'POST', body: JSON.stringify({ item_id: itemID }), signal }),
      loadHistoryBody: (threadID, input, signal) => fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/history-body', { method: 'POST', body: JSON.stringify(input), signal }),
      connectLiveStream: async function* (input: FlowerLiveStreamConnectInput) {
        // Workspace SSE owns observation for every thread. Selection and
        // recovery are client cache concerns; never send replay cursors.
        for await (const frame of readSessionEvents('/_redeven_proxy/api/ai/flower/stream', {
          ...withProjectScope(), method: 'GET', signal: input.signal ?? undefined,
        })) {
          yield frame;
        }
      },
      predictComposer: (threadID, input, signal) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/composer-prediction`,
        { method: 'POST', body: JSON.stringify(input), signal },
      ),
      readParentEvents: (threadID, query, signal) => fetchFlowerJSON(
        '/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/subagent-events',
        { method: 'POST', body: JSON.stringify(query), signal },
      ),
      loadSubagentDetail: (parentThreadID, childThreadID, input, signal) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(parentThreadID)}/subagents/${encodeURIComponent(childThreadID)}/detail`,
        { method: input ? 'POST' : 'GET', ...(input ? { body: JSON.stringify(input) } : {}), signal },
      ),
      loadTaskFiles: (threadID, cursor, signal) => fetchFlowerJSON(
        '/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/task-files' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { method: 'GET', signal }),
      loadTaskMaterials: (threadID, cursor, signal) => fetchFlowerJSON(
        '/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/task-materials' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { method: 'GET', signal }),
      cleanTaskFiles: async (threadID) => { await fetchFlowerJSON('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(threadID) + '/task-files', { method: 'DELETE' }); },
      loadTaskFile: (threadID, path, working, signal, options) => loadFlowerTaskFile(path, offset => fetchFlowerJSON<FlowerTaskFileChunk>(flowerTaskFilePath(threadID,path,working,offset), {method:'GET',signal}),signal,options),
      ...(options.downloadManager ? createFlowerDownloads(options.downloadManager, {
        readTaskFile: (threadID, path, working, offset, signal) => fetchFlowerJSON<FlowerTaskFileChunk>(
          flowerTaskFilePath(threadID, path, working, offset), { method: 'GET', signal }),
        loadAttachment: loadEnvMessageAttachment,
      }) : {}),
      loadToolPreview: ({ thread_id, ...input }) => fetchFlowerJSON<FlowerToolPreview>(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(thread_id)}/tool-preview`,
        { method: 'POST', body: JSON.stringify(input) },
      ),
      listRunningCommands: (id, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/commands`, { method: 'GET', signal }),
      stopRunningCommand: async (id, run, process) => { await fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(id)}/commands/${encodeURIComponent(run)}/${encodeURIComponent(process)}`, { method: 'DELETE' }); },
      readTerminalProcess: (runID, processID, input, signal) => {
        const params = new URLSearchParams();
        params.set('after_seq', String(input.after_seq));
        if (input.thread_id) params.set('thread_id', input.thread_id);
        return fetchFlowerJSON<FlowerTerminalProcessSnapshot>(
          `/_redeven_proxy/api/ai/runs/${encodeURIComponent(runID)}/terminal/${encodeURIComponent(processID)}/read?${params.toString()}`,
          { method: 'GET', signal },
        );
      },
      operateSubagentInput: (parentThreadID, childThreadID, input) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(parentThreadID)}/subagents/${encodeURIComponent(childThreadID)}/input`,
        { method: 'POST', body: JSON.stringify(input) },
      ),
      markThreadRead: (threadID, body) => fetchFlowerJSON<MarkThreadReadResponse>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/read`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      patchThread: (threadID, body) => fetchFlowerJSON<RuntimeThreadPatchResponse>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
      workspaceAccess: (threadID, change) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/workspace-access`,
        change ? { method: 'PATCH', body: JSON.stringify(change) } : { method: 'GET' },
      ),
      movePinnedThread: (threadID, input) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/pin-position`,
        { method: 'PATCH', body: JSON.stringify(input) },
      ),
      reorderQueuedTurns: (threadID, orderedQueueIDs) => fetchFlowerJSON(
		`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/queue/order`,
        {
          method: 'PATCH',
		  body: JSON.stringify({ ordered_queue_ids: orderedQueueIDs }),
        },
      ),
      deleteQueuedTurn: (threadID, queueID) => fetchFlowerJSON(
		`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/queue/${encodeURIComponent(queueID)}`,
        { method: 'DELETE' },
      ),
      prepareQueuedTurnDraft: (threadID, queueID, input) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/queue/${encodeURIComponent(queueID)}/prepare-edit`,
        { method: 'POST', body: JSON.stringify({ expected_input_fingerprint: input.expected_input_fingerprint,
            ...(input.staging_scope ? { staging_scope_id: input.staging_scope.staging_scope_id } : {}) }),
          ...(input.staging_scope ? { headers: flowerAttachmentStagingHeaders(input.staging_scope) } : {}) },
      ),
      takeBackQueuedTurn: (threadID, queueID, fingerprint) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/queue/${encodeURIComponent(queueID)}/take-back`,
        { method: 'POST', body: JSON.stringify({ expected_input_fingerprint: fingerprint }) },
      ),
      prepareMessageEdit: (threadID, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/message-edit`, { method: 'GET', signal }),
      loadMessageEditHistory: (threadID, key, signal) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/message-edit?revision_request_key=${encodeURIComponent(key)}`, { method: 'GET', signal }),
      editLastMessage: async (threadID, input) => fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/message-edit`, {
        method: 'POST', body: JSON.stringify(buildFlowerMessageEditHTTPBody(input)),
        ...(input.staging_scope ? { headers: flowerAttachmentStagingHeaders(input.staging_scope) } : {}),
      }),
      editQueuedTurn: (threadID, queueID, input) => fetchFlowerJSON(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/queue/${encodeURIComponent(queueID)}`,
        { method: 'PATCH', body: JSON.stringify(buildFlowerQueuedEditHTTPBody(input)),
          ...(input.staging_scope ? { headers: flowerAttachmentStagingHeaders(input.staging_scope) } : {}) },
      ),
      sendQueuedTurnNow: (threadID, queueID) => fetchFlowerJSON(
		`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/queue/${encodeURIComponent(queueID)}/send-now`,
        { method: 'POST' },
      ),
      forkThread: (threadID, body) => fetchFlowerJSON<LoadThreadResponse>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/fork`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      deleteThread: async (threadID) => {
        await fetchFlowerJSON<unknown>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}?force=true`, {
          method: 'DELETE',
        });
      },
      submitApproval: (body) => fetchFlowerJSON<FlowerApprovalCommandResult>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(body.thread_id)}/approvals`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    },
    mapperOptions: envLiveMapperOptions(options),
    extensions: flowerExtensionsAdapter((method, path, body) => settingsJSON(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { canInteract: () => options.isAvailable?.() ?? true, canAdmin: () => options.canManageExtensions?.() ?? false }),
    loadSettings,
    globalRules: {
      environment: trim(options.envLabel) || options.envPublicID,
      load: signal => settingsJSON('/_redeven_proxy/api/ai/global_rules', { method: 'GET', signal }),
      save: (document, signal) => settingsJSON('/_redeven_proxy/api/ai/global_rules', { method: 'PUT', body: JSON.stringify(document), signal }),
    },
    loadModelDirectory: async refresh => directoryForSurface(await resource.loadDirectory(refresh)),
    recoverModelSource: options.retryModelSource,
    subscribeModelDirectory: listener => resource.subscribe(directory => listener(directoryForSurface(directory))),
    loadChatGPTAccounts: options.desktopSessionTargetRoute === 'remote_desktop' ? undefined : () => settingsJSON('/_redeven_proxy/api/ai/auth/chatgpt/accounts', { method: 'GET' }),
    chatGPTAuth: options.desktopSessionTargetRoute === 'remote_desktop' ? undefined : async (action, input) => {
      const result = await settingsJSON<Awaited<ReturnType<NonNullable<FlowerSurfaceAdapter['chatGPTAuth']>>>>(`/_redeven_proxy/api/ai/auth/chatgpt/${action}`, { method: 'POST', body: JSON.stringify(input) });
      if (action === 'sign-out' || action === 'retry') {
        resource.invalidate();
        options.signal?.throwIfAborted();
        if (options.onSettingsChanged) void Promise.resolve(options.onSettingsChanged()).catch(() => undefined);
      }
      return result;
    },
    discoverProviderModels: (input) => settingsJSON('/_redeven_proxy/api/ai/model_catalog', { method: 'POST', body: JSON.stringify(input) }),
    sandboxNetwork: {
      load: signal => settingsJSON('/_redeven_proxy/api/ai/sandbox_network', { method: 'GET', signal }),
      test: (input, signal) => settingsJSON('/_redeven_proxy/api/ai/sandbox_network', { method: 'POST', body: JSON.stringify(input), signal }),
      save: (input, signal) => settingsJSON('/_redeven_proxy/api/ai/sandbox_network', { method: 'PUT', body: JSON.stringify(input), signal }),
    },
    saveDefaultPermission: async (permissionType) => {
      await settingsJSON('/_redeven_proxy/api/ai/default_permission', { method: 'PUT', body: JSON.stringify({ permission_type: normalizePermissionType(permissionType) }) });
      resource.invalidate();
      const snapshot = await loadSettings();
      options.signal?.throwIfAborted();
      if (options.onSettingsChanged) void Promise.resolve(options.onSettingsChanged()).catch(() => undefined);
      return snapshot;
    },
    resolveSourceIcon: createFlowerSourceIconResolver(origin => settingsJSON('/_redeven_proxy/api/flower/source-icon?' + new URLSearchParams({ origin }), { method: 'GET' })),
    computerManagement: { ...computerManagementAdapter((method, path, body, signal) => settingsJSON(path, { method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), `environment:${options.envPublicID}:${options.browserTransferScope ?? ''}`, options.revealHostApplication, async (method, path, body) => {
      if (!(options.browserTransferAvailable?.() ?? options.isAvailable?.() ?? true)) throw new DOMException('Browser transfer target is unavailable.', 'NotAllowedError');
      return fetchFlowerJSON(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    }) },
    saveComputerUseEnabled: async (enabled) => {
      await settingsJSON<unknown>('/_redeven_proxy/api/ai/computer_use', {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      });
      resource.invalidate();
      const snapshot = await loadSettings();
      options.signal?.throwIfAborted();
      if (options.onSettingsChanged) void Promise.resolve(options.onSettingsChanged()).catch(() => undefined);
      return snapshot;
    },
    saveAutoUpdateModelCatalog: async (enabled) => {
      await settingsJSON<unknown>('/_redeven_proxy/api/ai/model_catalog_auto_update', {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      });
      resource.invalidate();
      const snapshot = await loadSettings();
      options.signal?.throwIfAborted();
      if (options.onSettingsChanged) void Promise.resolve(options.onSettingsChanged()).catch(() => undefined);
      return snapshot;
    },
    modelFile: async command => {
      const result = await settingsJSON<import('../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerModelFileResult>('/_redeven_proxy/api/ai/model-profile', { method: 'POST', body: JSON.stringify(command) });
      options.signal?.throwIfAborted();
      if (command.action === 'apply') { resource.invalidate(); await options.onSettingsChanged?.(); }
      return result;
    },
    saveModelProfile: async (draft) => {
      const providerAPIKeyPatches: FlowerSecretPatch[] = draft.model_profile.providers.flatMap((provider): FlowerSecretPatch[] => {
        if (provider.provider_api_key === undefined) return [];
        const providerID = trim(provider.id);
        if (!providerID) return [];
        if (provider.provider_api_key === null) return [{ provider_id: providerID, api_key: null }];
        const apiKey = trim(provider.provider_api_key);
        return apiKey ? [{ provider_id: providerID, api_key: apiKey }] : [];
      });
      const webSearchKeyPatches: FlowerSecretPatch[] = draft.model_profile.providers.flatMap((provider): FlowerSecretPatch[] => {
        if (provider.web_search_api_key === undefined) return [];
        const providerID = trim(provider.id);
        if (!providerID) return [];
        if (provider.web_search_api_key === null) return [{ provider_id: providerID, api_key: null }];
        const apiKey = trim(provider.web_search_api_key);
        return apiKey ? [{ provider_id: providerID, api_key: apiKey }] : [];
      });
      const modelProfile = await draftToModelProfile(draft);
      options.signal?.throwIfAborted();
      if (options.canMutate === false) throw new DOMException('Redi access is read-only.', 'NotAllowedError');
      const result = await settingsJSON<{ settings: AgentSettingsResponse; account_sign_outs?: FlowerSettingsSnapshot['account_sign_outs'] }>('/_redeven_proxy/api/ai/provider_bundle', {
        method: 'PUT',
        body: JSON.stringify({
          auth_schema_version: 1,
          model_profile: modelProfile,
          provider_api_key_patches: providerAPIKeyPatches,
          web_search_provider_key_patches: webSearchKeyPatches,
        }),
      });
      resource.invalidate();
      return { ...settingsForSurface(mapEnvFlowerSettings(result.settings)), account_sign_outs: result.account_sign_outs };
    },
    saveConversationPreferences: async patch => {
      const saved = await preferences.save(patch);
      options.signal?.throwIfAborted();
      if (options.onSettingsChanged) void Promise.resolve(options.onSettingsChanged()).catch(() => undefined);
      return saved;
    },
    persistDefaultModel: async (modelID) => {
      const mid = trim(modelID);
      if (!mid) throw new Error('Missing model id.');
      await preferences.save({ model_id: mid });
      resource.invalidate();
      const snapshot = await loadSettings();
      options.signal?.throwIfAborted();
      if (options.onSettingsChanged) void Promise.resolve(options.onSettingsChanged()).catch(() => undefined);
      return snapshot;
    },
    directoryFavorites: envDirectoryFavorites,
    getWorkingDirectoryPathContext: () => options.rpc.fs.getPathContext(),
    createWorkingDirectory: async path => {
      if (options.canMutate === false) throw Object.assign(new Error('Write permission denied'), { code: 403 });
      options.signal?.throwIfAborted();
      const identity = options.workspaceClientIdentity?.();
      if (!identity) throw new Error('Filesystem connection unavailable');
      const fs = createWorkspaceEffectRpc(identity, options.rpc).fs;
      await fs.mkdir({ path, createParents: false });
    },
    listWorkingDirectoryEntries: async (input) => {
      const response = await options.rpc.fs.list({
        path: trim(input.path),
        showHidden: input.showHidden === true,
      });
      return response.entries;
    },
    resolveHandler: async () => decision(options),
    loadAttachmentCapability: loadEnvAttachmentCapability,
    createAttachmentStagingScope: createEnvAttachmentStagingScope,
    bindAttachmentStagingScope: async (scope, threadID) => {
      const bound = await fetchFlowerJSON<Omit<FlowerAttachmentStagingScope, 'capability'>>(
        '/_redeven_proxy/api/ai/upload-staging-scopes/' + encodeURIComponent(scope.staging_scope_id),
        { method: 'PATCH', headers: flowerAttachmentStagingHeaders(scope), body: JSON.stringify({ expected_target_id: scope.target_id, thread_id: threadID }) },
      );
      return { ...bound, capability: scope.capability };
    },
    releaseAttachmentStagingScope: releaseEnvAttachmentStagingScope,
    uploadAttachment,
    deleteStagedAttachment: async (attachmentID, scope) => {
      await fetchFlowerJSON<unknown>(
        `/_redeven_proxy/api/ai/uploads/${encodeURIComponent(trim(attachmentID))}`,
        { method: 'DELETE', headers: flowerAttachmentStagingHeaders(scope) },
      );
    },
    readStagedLongText: async (attachment, scope) => mapEnvStagedLongText(
      await fetchFlowerJSON<unknown>(
        `/_redeven_proxy/api/ai/uploads/${encodeURIComponent(trim(attachment.attachment_id))}/long_text`,
        { method: 'GET', headers: flowerAttachmentStagingHeaders(scope) },
      ),
      attachment,
    ),
    loadStagedAttachmentPreview: (attachment, scope, signal) => loadEnvStagedAttachmentPreview(attachment, scope, signal),
    previewStagedAttachment: previewEnvStagedAttachment,
    loadComputerFrame: input => loadEnvComputerFrame(input, options.projectID),
    loadToolImage: async (input) => {
      const response = await fetchFlowerHTTP(toolImagePath(input), { method: 'GET', signal: input.signal });
      if (!response.ok) throw new Error('Image preview is unavailable.');
      const blob = await response.blob();
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) || blob.size > (10 << 20)) throw new Error('Invalid tool image.');
      return blob;
    },
    loadMessageAttachment: ({ url, signal }) => loadEnvMessageAttachment(url, signal),
    ...(options.fileNavigation ? options.fileNavigation(messageFiles) : messageFiles),
    computerFrameRate: envComputerViewerFrameRate,
    inputComputerControl: async (input) => {
      await fetchFlowerJSON('/_redeven_proxy/api/ai/computer/input', { method: 'POST', body: JSON.stringify(input) });
    },
    setComputerViewer: async (input) => { await fetchFlowerJSON('/_redeven_proxy/api/ai/computer/view', { method: 'PUT', body: JSON.stringify(input) }); },
    resolveStorageGeneration: async () => {
      const result = await fetchFlowerJSON<{ storage_generation: string }>('/_redeven_proxy/api/ai/storage-generation', { method: 'GET' });
      if (typeof result.storage_generation !== 'string' || (result.storage_generation && !/^[a-f0-9]{32}$/u.test(result.storage_generation))) throw new Error('Invalid Redi storage generation.');
      return result.storage_generation;
    },
    launchTurn: async (input: FlowerTurnLaunchInput) => {
      const copy = adapterCopy(options);
      const prompt = input.prompt;
      const attachmentIDs = (input.attachment_ids ?? []).map(trim).filter(Boolean);
      const contextAction = requireAskFlowerContextActionEnvelope(input.context_action);
      if (!prompt.trim() && attachmentIDs.length === 0 && !contextAction) throw new Error(copy.enterMessageBeforeSending);
      const existingThreadID = trim(input.thread_id);
      const snapshot = !existingThreadID && !trim(input.model_id) ? await loadSettings() : null;
      const permissionType = trim(input.permission_type)
        ? normalizePermissionType(input.permission_type)
        : undefined;
      const clientRequestID = trim(input.client_request_id);
      if (!clientRequestID) throw new Error('Missing client request id.');
      const stagingScope = input.staging_scope;
      const expectedStagingTargetID = existingThreadID || clientRequestID;
      if (stagingScope && trim(stagingScope.target_id) !== expectedStagingTargetID) {
        throw new Error('Redi attachment staging scope targets a different request.');
      }
      if (attachmentIDs.length > 0 && !stagingScope) {
        throw new Error('Redi attachments require a staging scope.');
      }
      let turnModelID = trim(input.model_id);
      if (!existingThreadID) {
        turnModelID = turnModelID || trim(snapshot?.conversation_preferences?.model_id) || trim(snapshot?.model_directory?.current_model_id) || trim(snapshot?.model_profile?.current_model_id);
        if (!turnModelID) throw new Error(copy.selectModelBeforeChat);
      }
      options.signal?.throwIfAborted();
      if (options.canMutate === false) throw new DOMException('Redi access is read-only.', 'NotAllowedError');
      const stagingHeaders = stagingScope ? flowerAttachmentStagingHeaders(stagingScope) : undefined;
      let targetThreadID = existingThreadID;
      if (!targetThreadID && options.prepareInitialThread) {
        const directories = contextAction?.context.flatMap(item => item.kind === 'file_path' && item.is_directory ? [item.path] : []);
        targetThreadID = trim(await options.prepareInitialThread(clientRequestID, turnModelID, permissionType, directories));
        if (!targetThreadID) throw new Error(copy.missingThreadID);
        options.signal?.throwIfAborted();
      }
      const requestBody = buildFlowerTurnHTTPBody({
        launch: targetThreadID ? { ...input, thread_id: targetThreadID } : input,
        modelID: turnModelID,
        permissionType,
        contextAction,
        attachmentIDs,
        reasoningSelection: serializeFlowerReasoningSelection(input.reasoning_selection),
      });
      let response: FlowerTurnHTTPResponse;
      const route = options.prepareTurnRoute ? await options.prepareTurnRoute(clientRequestID, turnModelID) : undefined;
      try {
        response = await fetchFlowerJSON<FlowerTurnHTTPResponse>(
          route ?? (targetThreadID
            ? `/_redeven_proxy/api/ai/threads/${encodeURIComponent(targetThreadID)}/turns`
            : '/_redeven_proxy/api/ai/turns'),
          {
            method: 'POST',
            ...(stagingHeaders ? { headers: stagingHeaders } : {}),
            body: JSON.stringify(requestBody),
          },
        );
      } catch (error) {
        if (error instanceof LocalApiError) {
          const responseWasUnusable = error.code === 'INVALID_JSON_RESPONSE'
            && error.status >= 200
            && error.status < 300;
          throw flowerTurnAdmissionError(responseWasUnusable || error.status >= 500 ? 'unknown' : 'rejected', error);
        }
        throw flowerTurnAdmissionError('unknown', error, 'Redi response was not received.');
      }
      return normalizeFlowerTurnLaunchReceipt(response, { clientRequestID, existingThreadID: targetThreadID });
    },
    manageGoal: async (input) => {
      try {
        return await fetchFlowerJSON<FlowerGoalResult>('/_redeven_proxy/api/ai/thread-goal', { method: 'POST', body: JSON.stringify(input) });
      } catch (error) {
        if (error instanceof LocalApiError) {
          const unusableSuccess = error.code === 'INVALID_JSON_RESPONSE' && error.status >= 200 && error.status < 300;
          throw flowerTurnAdmissionError(unusableSuccess || error.code === 'AI_GOAL_OUTCOME_UNKNOWN' || error.status >= 500 ? 'unknown' : 'rejected', error);
        }
        throw flowerTurnAdmissionError('unknown', error, 'Redi response was not received.');
      }
    },
    compactThreadContext: async (threadID, input) => {
      try {
        const response = await fetchFlowerJSON<{ current: FlowerRuntimeCurrentView }>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/context/compact`, {
          method: 'POST', body: JSON.stringify(input),
        });
        return response.current;
      } catch (error) {
        if (error instanceof LocalApiError) {
          const unusableSuccess = error.code === 'INVALID_JSON_RESPONSE' && error.status >= 200 && error.status < 300;
          throw flowerTurnAdmissionError(unusableSuccess || error.status >= 500 ? 'unknown' : 'rejected', error);
        }
        throw flowerTurnAdmissionError('unknown', error, 'Redi response was not received.');
      }
    },
    confirmTurnFinish: async (threadID, input) => {
      await fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/confirm-finish`, { method: 'POST', body: JSON.stringify(input) });
    },
    resumeThread: async (threadID, input) => {
      await fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(threadID)}/resume`, { method: 'POST', body: JSON.stringify(input) });
    },
    retryThread: async (threadID, target) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(adapterCopy(options).missingThreadID);
      await fetchFlowerJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(tid)}/retry`, {
        method: 'POST',
        body: JSON.stringify(target ?? {}),
      });
    },
    stopThread: async (threadID, input) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(adapterCopy(options).missingThreadID);
      return fetchFlowerJSON<unknown>(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(tid)}/cancel`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    submitInput: async (input) => {
      const tid = trim(input.thread_id);
      const promptID = trim(input.prompt_id);
      if (!tid) throw new Error(adapterCopy(options).missingThreadID);
      if (!promptID) throw new Error('Missing input prompt id.');
      const reasoningSelection = serializeFlowerReasoningSelection(input.reasoning_selection);
      const response = await fetchFlowerJSON<SubmitInputResponse>(
        `/_redeven_proxy/api/ai/threads/${encodeURIComponent(tid)}/input_response`,
        {
          method: 'POST',
          body: JSON.stringify({
            response: {
              prompt_id: promptID,
              answers: Object.fromEntries(Object.entries(input.answers).map(([questionID, answer]) => [
                questionID,
                {
                  choice_id: trim(answer.choice_id) || undefined,
                  text: trim(answer.text) || undefined,
                },
              ])),
            },
            input: {
              text: '',
              attachments: [],
            },
            options: {
              ...(reasoningSelection ? { reasoning_selection: reasoningSelection } : {}),
            },
          }),
        },
      );
      if (
        trim(response.kind) !== 'accepted'
        || trim(response.consumed_waiting_prompt_id) !== promptID
      ) {
        throw new Error('Redi input response did not confirm prompt consumption.');
      }
      return {
        thread_id: tid,
        consumed_prompt_id: promptID,
        current: response.current,
      } satisfies FlowerSubmitInputReceipt;
    },
    get missingThreadID() { return copy.missingThreadID; },
    get failedToCreateThread() { return copy.failedToCreateChat; },
    ...(options.openDocument ? { openDocument: options.openDocument } : {}),
    ...(options.openMessageURL ? { openMessageURL: options.openMessageURL } : {}),
    messageLink: options.messageLink,
    resolveCanonicalReference,
    ...(openCanonicalReference ? { openCanonicalReference } : {}),
    ...(options.openLinkedFilePreview ? { openLinkedFilePreview: options.openLinkedFilePreview } : {}),
    ...(options.openWorkingDirectoryInFileBrowser ? { openWorkingDirectoryInFileBrowser: options.openWorkingDirectoryInFileBrowser } : {}),
    openSharedTerminal: options.openSharedTerminal,
    ...(options.openWorkingDirectoryInTerminal ? { openWorkingDirectoryInTerminal: options.openWorkingDirectoryInTerminal } : {}),
    ...(options.workingDirectoryActionAvailability ? { workingDirectoryActionAvailability: options.workingDirectoryActionAvailability } : {}),
    ...(options.openLinkedDirectoryBrowser ? { openLinkedDirectoryBrowser: options.openLinkedDirectoryBrowser } : {}),
    ...(options.modelSourceRecovery ? { modelSourceRecovery: options.modelSourceRecovery } : {}),
  });
}
