import type { FlowerTaskFiles, FlowerTaskMaterials, FlowerTaskMaterial } from "./contracts/flowerSurfaceContracts";
import { flowerTurnAdmissionError } from './flowerTurnAdmission';
import { historyTransportRead } from './historyReadRecovery';
import { mapFlowerStopReceipt, mapFlowerStopScope } from './flowerStopScope';
import { sideConversationAdapter, type SideAttachmentHost, type SideRequest } from './sideConversation';
import { isComputerSafetyAssistanceKind } from './computerAssistance';
import type { FlowerModelCatalogDiscovery } from './contracts/flowerSurfaceContracts';
import type {
  FlowerApprovalCommandResult,
  FlowerCanonicalReferenceOpenRequest,
  FlowerForkThreadInput,
  FlowerLinkedContextPathOpenRequest,
  FlowerModelSourceRecovery,
  FlowerPermissionType,
  FlowerReasoningSelection,
  FlowerResolveHandlerInput,
  FlowerRetryTarget,
  FlowerRouterDecision,
  FlowerTurnLaunchInput,
  FlowerTurnLaunchReceipt,
  FlowerWorkingDirectoryEntry,
  FlowerWorkingDirectoryListInput,
  FlowerWorkingDirectoryPathContext,
  FlowerSettingsDraft,
  FlowerSettingsSnapshot,
  FlowerSubagentDetail,
  FlowerSubagentInputOperation,
  FlowerSubmitApprovalRequest,
  FlowerSubmitInputRequest,
  FlowerSurfaceAdapter,
  FlowerStopThreadInput,
  FlowerQueuedTurnEditInput,
  FlowerMessageEditDraft,
  FlowerMessageEditInput,
  FlowerMessageEditHistory,
  FlowerQueuedDraft,
  FlowerQueuedDraftInput,
  FlowerSubmitInputReceipt,
  FlowerSurfaceRuntimeDescriptor,
  FlowerTerminalProcessSnapshot,
  FlowerToolPreview,
  FlowerToolPreviewRequest,
  FlowerThreadActivitySnapshot,
  FlowerThreadReadStatus,
  FlowerThreadSnapshot, FlowerThreadSummary,
  FlowerThreadView,
  FlowerThreadPinMetadata,
  FlowerThreadPinPosition, FlowerWorkspaceAccess,
  FlowerLiveStreamConnectInput,
  FlowerLiveStreamEnvelope,
  FlowerHistoryRequest, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerRuntimeUpdate, FlowerParentEventQuery, FlowerParentEventPage,
} from './contracts/flowerSurfaceContracts';
import {
  mapFlowerContextCompactions,
  mapFlowerReadStatus,
  mapFlowerSubagents,
  mapFlowerThread, mapFlowerThreadSummary,
  mapFlowerTimelineDecorations,
  mapContextUsage,
  mapModelContext,
  type FlowerLiveThreadMapperOptions,
} from './flowerLiveMapper';
import { applyFlowerRuntimeCurrentView } from './runtimeCurrentView';
import { assembleFlowerLiveEnvelopes, type FlowerLiveTransportFrame } from './flowerLiveWire';

export type RuntimeThreadPinMetadata = Readonly<{
  thread_id: string;
  pinned_at_unix_ms: number;
  pin_rank: number;
  settings_revision: number;
}>;

function mapThreadPinMetadata(value: unknown): FlowerThreadPinMetadata {
  const pin = value as RuntimeThreadPinMetadata | undefined;
  if (!pin || typeof pin.thread_id !== 'string' || !pin.thread_id.trim()
    || ![pin.pinned_at_unix_ms, pin.pin_rank, pin.settings_revision].every((number) => Number.isSafeInteger(number) && number >= 0)) {
    throw new Error('Invalid pinned conversation metadata.');
  }
  return { thread_id: pin.thread_id, pinned_at_ms: pin.pinned_at_unix_ms, pin_rank: pin.pin_rank, settings_revision: pin.settings_revision };
}

type ThreadView = Readonly<{
  thread_id?: string;
  read_status: FlowerThreadReadStatus;
} & Record<string, unknown>>;

type ListThreadsResponse = Readonly<{
  threads?: readonly ThreadView[];
  next_cursor?: string;
}>;

type LoadThreadResponse = Readonly<{
  client_request_id?: string;
  thread?: ThreadView;
  current?: FlowerRuntimeCurrentView;
}>;

type MarkThreadReadResponse = Readonly<{
  read_status: FlowerThreadReadStatus;
}>;

type LoadSubagentDetailResponse = Readonly<{
  detail?: FlowerSubagentDetail;
}>;

type MarkThreadReadInput = Readonly<{
  snapshot: Readonly<{
    activity_revision: number;
  }>;
}>;

export type RuntimeThreadPatchResponse = LoadThreadResponse | { thread: RuntimeThreadPinMetadata; pins: readonly RuntimeThreadPinMetadata[] };

type ThreadPatchInput = Readonly<{
  title?: string;
  model_id?: string;
  pinned?: boolean;
  permission_type?: FlowerPermissionType;
  stop_incompatible_processes?: boolean;
  reasoning_selection?: FlowerReasoningSelection | null;
}>;

export const FLOWER_LIVE_EVENT_WAIT_MS = 10_000;

type RuntimeApprovalSubmitInput = FlowerSubmitApprovalRequest;

export type FlowerRuntimeTransport = Readonly<{
  sideRequest?: SideRequest;
  sideAttachments?: SideAttachmentHost;
  connectSideStream?: (path: string, signal: AbortSignal) => AsyncIterable<FlowerLiveTransportFrame>;
  listThreads(input?: { cursor?: string; limit?: number; signal?: AbortSignal }): Promise<ListThreadsResponse>;
  loadThread(threadID: string, signal: AbortSignal): Promise<unknown>;
  releaseHistory?(threadID: string, input: { observer_id: string; reading_revision: number; subagent?: boolean }): Promise<void>;
  reading?: FlowerSurfaceAdapter['reading'];
  loadHistoryPage?(threadID: string, input: import('./contracts/flowerSurfaceContracts').FlowerHistoryPageRequest & { turn_request?: true }, signal: AbortSignal): Promise<import('./contracts/flowerSurfaceContracts').FlowerHistoryPage>;
  loadHistory?(threadID: string, input: FlowerHistoryRequest, signal: AbortSignal): Promise<unknown>;
  loadActivityValue?(threadID: string, input: import('./contracts/flowerSurfaceContracts').FlowerActivityValueRequest, signal: AbortSignal): Promise<import('./contracts/flowerSurfaceContracts').FlowerActivityValue>;
  loadActivityStructure?(threadID: string, input: import('./contracts/flowerSurfaceContracts').FlowerActivityStructureRequest, signal: AbortSignal): Promise<import('./contracts/flowerSurfaceContracts').FlowerActivityStructurePage>;
  loadActivityField?(threadID: string, input: import('./contracts/flowerSurfaceContracts').FlowerActivityFieldRequest, signal: AbortSignal): Promise<import('./contracts/flowerSurfaceContracts').FlowerActivityFieldChunk>;
  loadTurnError?(threadID: string, turnID: string, runID: string, signal: AbortSignal): Promise<import('./contracts/flowerSurfaceContracts').FlowerThreadError | null>;
  loadHistoryItem?(threadID: string, itemID: string, signal: AbortSignal): Promise<FlowerRuntimeCurrentItem>;
  loadHistoryBody?(threadID: string, input: import('./contracts/flowerSurfaceContracts').FlowerHistoryBodyRequest, signal: AbortSignal): Promise<import('./contracts/flowerSurfaceContracts').FlowerHistoryBodyChunk>;
  connectLiveStream?: (input: FlowerLiveStreamConnectInput) => AsyncIterable<FlowerLiveTransportFrame>;
  readParentEvents?(threadID: string, query: FlowerParentEventQuery, signal?: AbortSignal): Promise<FlowerParentEventPage>;
  loadSubagentDetail(parentThreadID: string, childThreadID: string, input?: FlowerHistoryRequest, signal?: AbortSignal): Promise<LoadSubagentDetailResponse>;
  operateSubagentInput?(parentThreadID: string, childThreadID: string, input: FlowerSubagentInputOperation): Promise<LoadSubagentDetailResponse>;
  loadTaskFiles?(threadID: string, cursor?: string, signal?: AbortSignal): Promise<FlowerTaskFiles>;
  loadTaskMaterials?(threadID: string, cursor?: string, signal?: AbortSignal): Promise<FlowerTaskMaterials>;
  cleanTaskFiles?(threadID: string): Promise<void>;
  loadTaskFile?: FlowerSurfaceAdapter['loadTaskFile'];
  downloadTaskFile?(threadID: string, path: string, working: boolean): Promise<void>;
  downloadTaskMaterial?(threadID: string, item: FlowerTaskMaterial): Promise<void>;
  hasActiveTaskFileDownloads?(threadID: string): boolean;
  loadToolPreview?(input: FlowerToolPreviewRequest): Promise<FlowerToolPreview>;
  readTerminalProcess?(runID: string, processID: string, input: { after_seq: number; thread_id?: string }, signal?: AbortSignal): Promise<FlowerTerminalProcessSnapshot>;
  listRunningCommands?: FlowerSurfaceAdapter['listRunningCommands'];
  stopRunningCommand?: FlowerSurfaceAdapter['stopRunningCommand'];
  markThreadRead(threadID: string, input: MarkThreadReadInput): Promise<MarkThreadReadResponse>;
  patchThread(threadID: string, input: ThreadPatchInput): Promise<RuntimeThreadPatchResponse>;
  workspaceAccess?: FlowerWorkspaceAccess;
  movePinnedThread?(threadID: string, input: FlowerThreadPinPosition): Promise<{ pins: readonly RuntimeThreadPinMetadata[] }>;
  reorderQueuedTurns?(threadID: string, orderedQueueIDs: readonly string[]): Promise<unknown>;
  deleteQueuedTurn?(threadID: string, queueID: string): Promise<unknown>;
  prepareQueuedTurnDraft?(threadID: string, queueID: string, input: FlowerQueuedDraftInput): Promise<FlowerQueuedDraft>;
  takeBackQueuedTurn?(threadID: string, queueID: string, fingerprint: string): Promise<FlowerRuntimeCurrentView>;
  predictComposer?: FlowerSurfaceAdapter['predictComposer'];
  prepareMessageEdit?(threadID: string, signal?: AbortSignal): Promise<FlowerMessageEditDraft>;
  editLastMessage?(threadID: string, input: FlowerMessageEditInput): Promise<unknown>;
  loadMessageEditHistory?(threadID: string, revisionKey: string, signal?: AbortSignal): Promise<FlowerMessageEditHistory>;
  editQueuedTurn?(threadID: string, queueID: string, input: FlowerQueuedTurnEditInput): Promise<unknown>;
  sendQueuedTurnNow?(threadID: string, queueID: string): Promise<unknown>;
  forkThread(threadID: string, input: FlowerForkThreadInput): Promise<LoadThreadResponse>;
  deleteThread?(threadID: string): Promise<void>;
  submitApproval(input: RuntimeApprovalSubmitInput): Promise<FlowerApprovalCommandResult>;
}>;

export type RuntimeFlowerSurfaceAdapterOptions = Readonly<{
  supportsWorkerReportRetry?: boolean;
  sandboxNetwork?: FlowerSurfaceAdapter['sandboxNetwork'];
  globalRules?: FlowerSurfaceAdapter['globalRules'];
  prepareThreadDeletion?: FlowerSurfaceAdapter['prepareThreadDeletion'];
  extensions?: FlowerSurfaceAdapter['extensions'];
  runtime: FlowerSurfaceRuntimeDescriptor;
  signal?: AbortSignal;
  canMutate?: boolean;
  transport: FlowerRuntimeTransport;
  mapperOptions: FlowerLiveThreadMapperOptions;
  chatGPTAuth?: FlowerSurfaceAdapter['chatGPTAuth'];
  loadChatGPTAccounts?: FlowerSurfaceAdapter['loadChatGPTAccounts'];
  discoverProviderModels?: FlowerModelCatalogDiscovery;
  loadSettings: FlowerSurfaceAdapter['loadSettings'];
  loadModelDirectory?: FlowerSurfaceAdapter['loadModelDirectory'];
  recoverModelSource?: FlowerSurfaceAdapter['recoverModelSource'];
  subscribeModelDirectory?: FlowerSurfaceAdapter['subscribeModelDirectory'];
  saveDefaultPermission: (permissionType: FlowerPermissionType) => Promise<FlowerSettingsSnapshot>;
  saveComputerUseEnabled?: (enabled: boolean) => Promise<FlowerSettingsSnapshot>;
  saveAutoUpdateModelCatalog?: (enabled: boolean) => Promise<FlowerSettingsSnapshot>;
  modelFile?: FlowerSurfaceAdapter['modelFile'];
  saveModelProfile: (draft: FlowerSettingsDraft) => Promise<FlowerSettingsSnapshot>;
  persistDefaultModel: (modelID: string) => Promise<FlowerSettingsSnapshot>;
  saveConversationPreferences?: FlowerSurfaceAdapter['saveConversationPreferences'];
  resolveHandler: (input?: FlowerResolveHandlerInput) => Promise<FlowerRouterDecision>;
  loadAttachmentCapability?: FlowerSurfaceAdapter['loadAttachmentCapability'];
  createAttachmentStagingScope?: FlowerSurfaceAdapter['createAttachmentStagingScope'];
  bindAttachmentStagingScope?: FlowerSurfaceAdapter['bindAttachmentStagingScope'];
  releaseAttachmentStagingScope?: FlowerSurfaceAdapter['releaseAttachmentStagingScope'];
  uploadAttachment?: FlowerSurfaceAdapter['uploadAttachment'];
  deleteStagedAttachment?: FlowerSurfaceAdapter['deleteStagedAttachment'];
  readStagedLongText?: FlowerSurfaceAdapter['readStagedLongText'];
  loadStagedAttachmentPreview?: FlowerSurfaceAdapter['loadStagedAttachmentPreview'];
  previewStagedAttachment?: FlowerSurfaceAdapter['previewStagedAttachment'];
  loadComputerFrame?: FlowerSurfaceAdapter['loadComputerFrame'];
  loadToolImage?: FlowerSurfaceAdapter['loadToolImage'];
  resolveSourceIcon?: FlowerSurfaceAdapter['resolveSourceIcon'];
  loadMessageAttachment?: FlowerSurfaceAdapter['loadMessageAttachment'];
  openDocument?: FlowerSurfaceAdapter['openDocument'];
  openMessageFile?: FlowerSurfaceAdapter['openMessageFile'];
  openMessageURL?: FlowerSurfaceAdapter['openMessageURL'];
  messageLink?: FlowerSurfaceAdapter['messageLink'];
  loadMessageFile?: FlowerSurfaceAdapter['loadMessageFile'];
  nativePreview?: FlowerSurfaceAdapter['nativePreview'];
  computerFrameRate?: FlowerSurfaceAdapter['computerFrameRate'];
  computerManagement?: FlowerSurfaceAdapter['computerManagement'];
  setComputerViewer?: FlowerSurfaceAdapter['setComputerViewer'];
  inputComputerControl?: FlowerSurfaceAdapter['inputComputerControl'];
  resolveStorageGeneration?: () => Promise<string>;
  launchTurn: (input: FlowerTurnLaunchInput) => Promise<FlowerTurnLaunchReceipt>;
  compactThreadContext?: FlowerSurfaceAdapter['compactThreadContext'];
  manageGoal?: FlowerSurfaceAdapter['manageGoal'];
  retryThread: (threadID: string, target?: FlowerRetryTarget) => Promise<unknown>;
  confirmTurnFinish?: FlowerSurfaceAdapter['confirmTurnFinish'];
  resumeThread?: FlowerSurfaceAdapter['resumeThread'];
  stopThread: (threadID: string, input: FlowerStopThreadInput) => Promise<unknown>;
  submitInput: (input: FlowerSubmitInputRequest) => Promise<FlowerSubmitInputReceipt>;
  directoryFavorites?: FlowerSurfaceAdapter['directoryFavorites'];
  getWorkingDirectoryPathContext?: () => Promise<FlowerWorkingDirectoryPathContext>;
  listWorkingDirectoryEntries?: (input: FlowerWorkingDirectoryListInput) => Promise<readonly FlowerWorkingDirectoryEntry[]>;
  /** Create one absolute directory through the authenticated filesystem write service. */
  createWorkingDirectory?: (path: string) => Promise<void>;
  openCanonicalReference?: (request: FlowerCanonicalReferenceOpenRequest) => Promise<void>;
  resolveCanonicalReference?: FlowerSurfaceAdapter['resolveCanonicalReference'];
  openLinkedFilePreview?: (request: FlowerLinkedContextPathOpenRequest) => Promise<void>;
  openWorkingDirectoryInFileBrowser?: FlowerSurfaceAdapter['openWorkingDirectoryInFileBrowser'];
  openSharedTerminal?: FlowerSurfaceAdapter['openSharedTerminal'];
  openWorkingDirectoryInTerminal?: FlowerSurfaceAdapter['openWorkingDirectoryInTerminal'];
  workingDirectoryActionAvailability?: FlowerSurfaceAdapter['workingDirectoryActionAvailability'];
  openLinkedDirectoryBrowser?: (request: FlowerLinkedContextPathOpenRequest) => Promise<void>;
  modelSourceRecovery?: FlowerModelSourceRecovery;
  missingThreadID?: string;
  failedToCreateThread?: string;
}>;

function trim(value: unknown): string {
  return String(value ?? '').trim();
}

function missingThreadIDMessage(options: RuntimeFlowerSurfaceAdapterOptions): string {
  return trim(options.missingThreadID) || 'Missing thread id.';
}

function mapRuntimeThread(thread: ThreadView, options: Pick<RuntimeFlowerSurfaceAdapterOptions, 'mapperOptions'>): FlowerThreadSnapshot {
	return mapFlowerThread(thread, [], options.mapperOptions, thread.read_status);
}

function mapRuntimeThreadDetailBase(thread: ThreadView, options: Pick<RuntimeFlowerSurfaceAdapterOptions, 'mapperOptions'>): FlowerThreadSnapshot {
  return mapRuntimeThread({
    ...thread,
    run_status: 'idle',
    active_run_id: undefined,
    run_progress: undefined,
    cancellation: undefined,
    run_error: undefined,
    run_error_code: undefined,
    run_error_detail: undefined,
  }, options);
}

function mapCatalogPage(rows: unknown, options: RuntimeFlowerSurfaceAdapterOptions): FlowerThreadSummary[] {
  if (!Array.isArray(rows)) throw new Error('Redi contract error: summaries must be an array.');
  const seen = new Set<string>();
  return rows.map(thread => {
    const id = thread?.thread_id;
    if (typeof id !== 'string' || !id || id !== id.trim() || seen.has(id)) {
      throw new Error('Redi contract error: summary page requires distinct thread identities.');
    }
    seen.add(id);
    try {
      return mapFlowerThreadSummary(thread, [], options.mapperOptions);
    } catch {
      const { runtimeID, runtimeKind, originEnvPublicID, sourceLabel, targetLabels } = options.mapperOptions;
      return { thread_id: id, status: 'read_only', summary_unavailable: { code: 'summary_read_failed' },
        title: '', title_status: 'unset', title_generation: 0, model_id: '', working_dir: '', settings_revision: 0,
        created_at_ms: 0, updated_at_ms: 0, messages: [], home_runtime_id: runtimeID, home_runtime_kind: runtimeKind,
        origin_env_public_id: originEnvPublicID, source_label: sourceLabel, target_labels: targetLabels };
    }
  });
}

function mapHistoryWindow(raw: unknown, current?: FlowerRuntimeCurrentView): NonNullable<FlowerRuntimeCurrentView['window']> {
  const value = raw as NonNullable<FlowerRuntimeCurrentView['window']> | undefined;
  if (!value || typeof value.has_before !== 'boolean' || typeof value.has_after !== 'boolean'
    || value.outline_supported !== undefined && typeof value.outline_supported !== 'boolean'
    || value.first_item_id !== undefined && typeof value.first_item_id !== 'string'
    || value.last_item_id !== undefined && typeof value.last_item_id !== 'string') throw new Error('Redi contract error: invalid history window.');
  const skipped = value.skipped_range;
  if (value.reading_page && (!current || value.reading_page.thread_id !== current.thread_id || value.reading_page.leaf_id !== (value.leaf_id ?? '')
    || value.reading_page.generation !== value.reading_generation || value.reading_page.parent?.kind !== '' || value.reading_page.parent.id !== '' || !Array.isArray(value.reading_page.nodes) || value.reading_page.nodes.length > 40)) {
    throw new Error('Redi contract error: invalid reading opening.');
  }
  if (value.folded_ranges !== undefined) {
    if (!current || !value.leaf_id || !Array.isArray(value.folded_ranges) || value.folded_ranges.length > 24) throw new Error('Invalid history outline.');
    const members = new Map(current.items?.map(item => [item.id, item]));
    let end = 0;
    for (const span of value.folded_ranges) {
      const first = members.get(span?.first_item_id), last = members.get(span?.last_item_id);
      if (!first || !last || span.thread_id !== current.thread_id || span.leaf_id !== value.leaf_id || !span.turn_id || !span.run_id
        || [first, last].some(item => item.turn_id !== span.turn_id || item.run_id !== span.run_id || item.live)
        || first.ordinal !== span.first_ordinal || last.ordinal !== span.last_ordinal || first.ordinal <= end || last.ordinal <= first.ordinal + 1
        || [span.counts?.assistant, span.counts?.thinking, span.counts?.tool, span.activity?.success, span.activity?.error].some(count => !Number.isSafeInteger(count) || count < 0)
        || span.counts.assistant + span.counts.thinking + span.counts.tool !== last.ordinal - first.ordinal + 1
        || span.activity.success + span.activity.error !== span.counts.tool) throw new Error('Invalid history outline membership.');
      end = last.ordinal;
    }
  }
  if (skipped && (!value.leaf_id || skipped.leaf_id !== value.leaf_id
    || [skipped.turn_id, skipped.run_id, skipped.first_item_id, skipped.last_item_id].some(id => typeof id !== 'string' || !id)
    || !Number.isSafeInteger(skipped.first_ordinal) || skipped.first_ordinal < 1
    || !Number.isSafeInteger(skipped.last_ordinal) || skipped.last_ordinal < skipped.first_ordinal)) {
    throw new Error('Redi contract error: invalid skipped history range.');
  }
  if (value.sequence_gaps !== undefined) {
    const fail = (): never => { throw new Error('Redi contract error: invalid history sequence gaps.'); };
    const identity = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.trim() === id
      && !Array.from(id).some(character => character.charCodeAt(0) <= 32);
    if (!Array.isArray(value.sequence_gaps) || value.sequence_gaps.length > 0 && !identity(value.leaf_id)) fail();
    let last = 0;
    const beforeIDs = new Set<string>(), afterIDs = new Set<string>();
    for (const gap of value.sequence_gaps) {
      if (!gap || [gap.before_id, gap.after_id, gap.turn_id, gap.run_id].some(id => !identity(id))
        || gap.before_id === gap.after_id || beforeIDs.has(gap.before_id) || afterIDs.has(gap.after_id)
        || !Number.isSafeInteger(gap.first) || gap.first < 2 || gap.first <= last
        || !Number.isSafeInteger(gap.last) || gap.last <= gap.first) fail();
      beforeIDs.add(gap.before_id);
      afterIDs.add(gap.after_id);
      last = gap.last;
    }
  }
  const prefix = value.opening_page;
  if (prefix && (!skipped || !value.has_before || value.has_after || prefix.leaf_id !== value.leaf_id || !prefix.has_after
    || !Array.isArray(prefix.items) || ![2, 4].includes(prefix.items.length) || prefix.first_item_id !== prefix.items[0]?.id
    || prefix.last_item_id !== skipped.first_item_id || prefix.items.at(-1)?.id !== skipped.first_item_id
    || prefix.items.at(-2)?.kind !== 'user' || prefix.items.at(-2)?.ordinal !== skipped.first_ordinal - 1)) {
    throw new Error('Redi contract error: invalid opening history page.');
  }
  return value;
}

export function mapRuntimeThreadView(raw: unknown, options: Pick<RuntimeFlowerSurfaceAdapterOptions, 'mapperOptions'>): FlowerThreadView {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const current = value.current && typeof value.current === 'object'
    ? value.current as FlowerRuntimeCurrentView
    : undefined;
  const productThread = value.thread && typeof value.thread === 'object'
    ? value.thread as ThreadView
    : undefined;
  if (current && productThread) {
    const base = mapRuntimeThreadDetailBase(productThread, options);
    const bounded = value.window ? { ...current, window: mapHistoryWindow(value.window, current) } : current;
    const thread = applyFlowerRuntimeCurrentView(base, bounded);
    return { thread, current: bounded };
  }
  throw new Error('Redi thread detail requires product metadata and a typed current view.');
}

function mapRuntimeUpdate(raw: unknown): FlowerRuntimeUpdate {
  const fail = (): never => { throw Object.assign(new Error('Redi live update violates the published contract.'), { code: 'flower_live_contract_error' }); };
  const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : fail();
  const integer = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
  const identity = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.trim() === value && !Array.from(value).some(character => character.charCodeAt(0) <= 32);
  const value = record(raw);
  if (!identity(value.thread_id) || !integer(value.base_version) || !integer(value.view_version) || value.view_version <= value.base_version
    || value.turn_id !== undefined && !identity(value.turn_id) || value.run_id !== undefined && !identity(value.run_id)) fail();
  const facts = record(value.facts);
  if (!['idle', 'active'].includes(String(facts.activity)) || !integer(facts.queue_count)) fail();
  if (facts.attention !== undefined) {
    const attention = record(facts.attention);
    if (!integer(attention.approval_count) || !integer(attention.input_count)) fail();
  }
  if (facts.activity === 'active' && (!identity(value.turn_id) || !identity(value.run_id))) fail();
  if (value.items !== undefined) {
    if (!Array.isArray(value.items)) fail();
    for (const rawChange of value.items as unknown[]) {
      const change = record(rawChange);
      if (!identity(change.item_id)) fail();
      if (change.draft_disposition !== undefined && (change.kind !== 'remove'
        || change.draft_disposition !== 'published' && change.draft_disposition !== 'withdrawn')) fail();
      if (change.kind === 'append') {
        const append = record(change.append);
        if (change.item !== undefined || !integer(append.offset_bytes) || typeof append.text !== 'string') fail();
      } else if (change.kind === 'add' || change.kind === 'replace') {
        const item = record(change.item);
        if (change.append !== undefined || item.id !== change.item_id || !integer(item.ordinal)
          || !['user', 'steering', 'thinking', 'assistant', 'tool', 'interaction', 'goal'].includes(String(item.kind))
          || item.kind !== 'goal' && (!identity(item.turn_id) || !identity(item.run_id))
          || item.text !== undefined && typeof item.text !== 'string' || item.live !== undefined && typeof item.live !== 'boolean') fail();
      } else if (change.kind === 'body') {
        const body = record(change.body);
        if (change.item !== undefined || change.append !== undefined || !integer(body.bytes) || !integer(body.preview_bytes) || body.bytes < body.preview_bytes) fail();
      } else if (change.kind !== 'remove' || change.item !== undefined || change.append !== undefined || change.body !== undefined) fail();
    }
  }
  for (const name of ['item_order', 'turns', 'queue', 'interactions', 'tool_call_previews', 'restored_inputs', 'goal', 'parent_events', 'context']) {
    if (value[name] === undefined) continue;
    const component = record(value[name]);
    if (Object.keys(component).length !== 1 || !Object.hasOwn(component, 'value')) fail();
    if (['item_order', 'turns', 'queue', 'interactions', 'tool_call_previews', 'restored_inputs'].includes(name)
      && component.value !== null && !Array.isArray(component.value)) fail();
    if (name === 'item_order' && (!Array.isArray(component.value) || !component.value.every(identity))) fail();
  }
  const update = value as FlowerRuntimeUpdate;
  if (!update.context) return update;
  const context = record(update.context.value);
  return { ...update, context: { value: {
    ...(Object.hasOwn(context, 'model_context') ? { model_context: mapModelContext(context.model_context) ?? null } : {}),
    ...(Object.hasOwn(context, 'context_usage') ? { context_usage: mapContextUsage(context.context_usage) } : {}),
    ...(Object.hasOwn(context, 'context_compactions') ? { context_compactions: mapFlowerContextCompactions(context.context_compactions) ?? [] } : {}),
    ...(Object.hasOwn(context, 'timeline_decorations') ? { timeline_decorations: mapFlowerTimelineDecorations(context.timeline_decorations) ?? [] } : {}),
  } } };
}

function mapRuntimeLiveStreamEnvelope(raw: unknown, options: RuntimeFlowerSurfaceAdapterOptions): FlowerLiveStreamEnvelope {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const kind = trim(value.kind);
  if (value.schema_version !== 3) throw Object.assign(new Error('Redi live stream returned an unsupported schema version. Refresh or upgrade the application.'), { code: 'flower_live_version_error' });
  if (kind !== 'ready' && kind !== 'summary.batch' && kind !== 'thread.batch' && kind !== 'viewer.read_state' && kind !== 'computer.frame' && kind !== 'computer.status' && kind !== 'model_directory.changed' && kind !== 'settings.changed') {
    throw new Error('Redi live stream returned an unsupported envelope.');
  }
  if (kind === 'model_directory.changed' || kind === 'settings.changed') {
    if (Object.keys(value).some(key => key !== 'kind' && key !== 'schema_version' && key !== 'observer_id')) {
      throw new Error('Redi model directory notification is invalid.');
    }
    return { schema_version: 3, kind };
  }
  if (kind === 'ready' && typeof value.baseline_complete !== 'boolean'
    || value.baseline_complete !== undefined && (typeof value.baseline_complete !== 'boolean' || kind !== 'ready' && kind !== 'summary.batch')) {
    throw new Error('Redi live stream returned an invalid baseline boundary.');
  }
  const summaries = value.summaries === undefined ? undefined : mapCatalogPage(value.summaries, options);
  if (value.viewer_baseline_complete !== undefined && (value.viewer_baseline_complete !== true || !(kind === 'viewer.read_state' && trim(value.thread_id) && value.read_status
    || (kind === 'ready' || kind === 'summary.batch') && value.baseline_complete === true && !summaries?.length))) {
    throw new Error('Redi live stream returned an invalid viewer baseline boundary.');
  }
  const current = value.current && typeof value.current === 'object'
    ? value.current as FlowerRuntimeCurrentView
    : undefined;
  const subagentCurrent = value.subagent_current && typeof value.subagent_current === 'object'
    ? value.subagent_current as FlowerRuntimeCurrentView
    : undefined;
  const contextCompactions = mapFlowerContextCompactions(value.context_compactions);
  const timelineDecorations = mapFlowerTimelineDecorations(value.timeline_decorations);
  const modelContext = mapModelContext(value.model_context);
  const contextUsage = mapContextUsage(value.context_usage);
  const rawFrame = value.computer_frame && typeof value.computer_frame === 'object' ? value.computer_frame as Record<string, unknown> : undefined;
  const pointer = parseComputerPointer(rawFrame?.pointer);
  const computerFrame = rawFrame && (rawFrame.pointer === undefined || pointer) && typeof rawFrame.session_id === 'string' && typeof rawFrame.target_id === 'string'
    && typeof rawFrame.mime_type === 'string' && Number.isSafeInteger(rawFrame.viewer_revision)
    ? {
      session_id: rawFrame.session_id,
      ...(typeof rawFrame.viewport_key === 'string' && rawFrame.viewport_key.length === 36 ? { viewport_key: rawFrame.viewport_key } : {}),
      ...(pointer ? { pointer } : {}),
      ...(rawFrame.busy === true ? { busy: true } : {}),
      ...(rawFrame.suspended === true ? { suspended: true } : {}),
      target_id: rawFrame.target_id,
      viewer_revision: Number(rawFrame.viewer_revision),
      ...(typeof rawFrame.resource_ref === 'string' ? { resource_ref: rawFrame.resource_ref } : {}),
      ...(typeof rawFrame.sha256 === 'string' ? { sha256: rawFrame.sha256 } : {}),
      ...(typeof rawFrame.interaction_id === 'string' ? { interaction_id: rawFrame.interaction_id } : {}),
      ...(typeof rawFrame.frame_id === 'string' ? { frame_id: rawFrame.frame_id } : {}),
      ...(typeof rawFrame.error_code === 'string' ? { error_code: rawFrame.error_code } : {}),
      ...(isComputerSafetyAssistanceKind(rawFrame.assistance_kind) ? { assistance_kind: rawFrame.assistance_kind } : {}),
      mime_type: rawFrame.mime_type,
      ...(Number.isFinite(Number(rawFrame.width)) ? { width: Number(rawFrame.width) } : {}),
      ...(Number.isFinite(Number(rawFrame.height)) ? { height: Number(rawFrame.height) } : {}),
      sequence: Math.max(0, Math.floor(Number(rawFrame.sequence))),
      ...(Number.isFinite(Number(rawFrame.captured_at_ms)) ? { captured_at_ms: Number(rawFrame.captured_at_ms) } : {}),
    }
    : undefined;
  const review = value.workspace_review as Record<string, unknown> | undefined;
  const workspaceReview = kind === 'thread.batch' && review && trim(value.thread_id)
    && trim(review.run_id) && trim(review.tool_id) && typeof review.active === 'boolean'
    ? { run_id: trim(review.run_id), tool_id: trim(review.tool_id), active: review.active } : undefined;
  const rawStatus = value.computer_status && typeof value.computer_status === 'object' ? value.computer_status as Record<string, unknown> : undefined;
  const statusReason = typeof rawStatus?.reason_code === 'string' && ['connection_required', 'target_closed', 'source_fault', 'target_unavailable'].includes(rawStatus.reason_code)
    ? rawStatus.reason_code
    : undefined;
  const computerStatus = rawStatus && typeof rawStatus.thread_id === 'string' && typeof rawStatus.target_id === 'string'
    && ['available', 'unavailable', 'changed'].includes(String(rawStatus.state)) && Number.isFinite(Number(rawStatus.at_unix_ms))
    ? {
      thread_id: rawStatus.thread_id,
      ...(typeof rawStatus.interaction_id === 'string' ? { interaction_id: rawStatus.interaction_id } : {}),
      target_id: rawStatus.target_id,
      state: String(rawStatus.state) as 'available' | 'unavailable' | 'changed',
      ...(statusReason ? { reason_code: statusReason } : {}),
      at_unix_ms: Number(rawStatus.at_unix_ms),
    }
    : undefined;
  const update = value.update === undefined ? undefined : mapRuntimeUpdate(value.update);
  const subagentUpdate = value.subagent_update === undefined ? undefined : mapRuntimeUpdate(value.subagent_update);
  if ((update || subagentUpdate) && (kind !== 'thread.batch' || !trim(value.thread_id) || current || subagentCurrent || update && subagentUpdate || update && update.thread_id !== value.thread_id)) {
    throw Object.assign(new Error('Redi live update envelope has conflicting identity or payloads.'), { code: 'flower_live_contract_error' });
  }
  const invalidated = value.history_invalidated === undefined ? undefined : (value.history_invalidated && typeof value.history_invalidated === 'object' ? value.history_invalidated as Record<string, unknown> : {});
  if (invalidated && (kind !== 'thread.batch' || typeof invalidated.thread_id !== 'string' || invalidated.parent_thread_id !== undefined && (typeof invalidated.parent_thread_id !== 'string' || !trim(invalidated.parent_thread_id)) || !trim(invalidated.thread_id) || invalidated.thread_id !== value.thread_id || !Number.isSafeInteger(value.reading_revision) || Number(value.reading_revision) <= 0 || update || subagentUpdate || current || subagentCurrent)) {
    throw Object.assign(new Error('Redi history invalidation is invalid.'), { code: 'flower_live_contract_error' });
  }
  let childChange: FlowerLiveStreamEnvelope['child_change'];
  if (value.child_change !== undefined) {
    const change = value.child_change as Record<string, unknown> | null;
    const summary = change?.summary === null ? null : mapFlowerSubagents([change?.summary], 'live.child_change.summary')?.[0];
    if (kind !== 'thread.batch' || !trim(value.thread_id) || !trim(change?.thread_id) || !Number.isSafeInteger(change?.count) || Number(change?.count) < 0
      || summary === undefined || summary && (summary.thread_id !== change?.thread_id || summary.parent_thread_id !== value.thread_id)) {
      throw new Error('Redi contract error: invalid live child change.');
    }
    childChange = { thread_id: trim(change!.thread_id), count: Number(change!.count), summary };
  }
  return {
    schema_version: Math.floor(Number(value.schema_version)),
    ...(invalidated ? { history_invalidated: { thread_id: trim(invalidated.thread_id), ...(trim(invalidated.parent_thread_id) ? { parent_thread_id: trim(invalidated.parent_thread_id) } : {}) } } : {}),
    ...(value.facts_only === true ? { facts_only: true } : {}),
    ...(typeof value.baseline_complete === 'boolean' ? { baseline_complete: value.baseline_complete } : {}),
    ...(value.viewer_baseline_complete === true ? { viewer_baseline_complete: true } : {}),
    ...(Number.isSafeInteger(value.reading_revision) ? { reading_revision: Number(value.reading_revision) } : {}),
    ...(value.window ? { window: mapHistoryWindow(value.window) } : {}),
    kind,
    ...(trim(value.observer_id) ? { observer_id: trim(value.observer_id) } : {}),
    ...(trim(value.thread_id) ? { thread_id: trim(value.thread_id) } : {}),
    ...(summaries ? { summaries } : {}),
    ...(current ? { current } : {}),
    ...(update ? { update } : {}),
    ...(subagentCurrent ? { subagent_current: subagentCurrent } : {}),
    ...(subagentUpdate ? { subagent_update: subagentUpdate } : {}),
    ...(childChange ? { child_change: childChange } : {}),
    ...(value.stop_scope !== undefined ? { stop_scope: mapFlowerStopScope(value.stop_scope, trim(value.thread_id)) } : {}),
    ...(value.model_context !== undefined ? { model_context: modelContext ?? null } : {}),
    ...(value.context_usage !== undefined ? { context_usage: contextUsage } : {}),
    ...(contextCompactions ? { context_compactions: contextCompactions } : {}),
    ...(timelineDecorations ? { timeline_decorations: timelineDecorations } : {}),
    ...(computerFrame ? { computer_frame: computerFrame } : {}),
    ...(computerStatus ? { computer_status: computerStatus } : {}),
    ...(workspaceReview ? { workspace_review: workspaceReview } : {}),
    ...(kind === 'viewer.read_state' ? { read_status: mapFlowerReadStatus(value.read_status) } : {}),
  } as FlowerLiveStreamEnvelope;
}

function mapSubagentDetail(raw: LoadSubagentDetailResponse): FlowerSubagentDetail {
  if (!raw.detail?.current || !raw.detail.summary) throw new Error('Missing subagent detail.');
  const summary = mapFlowerSubagents([raw.detail.summary], 'subagent.detail.summary')?.[0];
  if (!summary) throw new Error('Redi contract error: missing subagent summary.');
  return { ...raw.detail, ...(raw.detail.window ? { window: mapHistoryWindow(raw.detail.window, raw.detail.current) } : {}), summary, model_context: raw.detail.model_context === undefined ? undefined : mapModelContext(raw.detail.model_context) ?? null, context_usage: raw.detail.context_usage === undefined ? undefined : mapContextUsage(raw.detail.context_usage), context_compactions: mapFlowerContextCompactions(raw.detail.context_compactions), timeline_decorations: mapFlowerTimelineDecorations(raw.detail.timeline_decorations) };
}

export function createRuntimeFlowerSurfaceAdapter(options: RuntimeFlowerSurfaceAdapterOptions): FlowerSurfaceAdapter {
  const loadThread = async (threadID: string, signal: AbortSignal): Promise<FlowerThreadView> => {
    const tid = trim(threadID);
    if (!tid) throw new Error(missingThreadIDMessage(options));
    signal.throwIfAborted();
    const raw = await (options.transport.loadHistory ? options.transport.loadHistory(tid, { reading_tail: true }, signal) : options.transport.loadThread(tid, signal));
    signal.throwIfAborted();
    return mapRuntimeThreadView(raw, options);
  };

  const markThreadRead = async (threadID: string, snapshot: FlowerThreadActivitySnapshot): Promise<FlowerThreadReadStatus> => {
    const tid = trim(threadID);
    if (!tid) throw new Error(missingThreadIDMessage(options));
    const result = await options.transport.markThreadRead(tid, {
      snapshot: {
        activity_revision: Math.floor(Number(snapshot.activity_revision)),
      },
    });
    if (!result.read_status) throw new Error('Missing read status.');
    return mapFlowerReadStatus(result.read_status);
  };

  const adapter: FlowerSurfaceAdapter = {
    sideConversations: options.transport.sideRequest ? sideConversationAdapter(options.transport.sideRequest,
      raw => mapRuntimeThread(raw, options), raw => mapRuntimeThreadView(raw, options),
      options.transport.connectSideStream ? async function* (path, signal) {
        for await (const raw of assembleFlowerLiveEnvelopes(options.transport.connectSideStream!(path, signal))) yield mapRuntimeLiveStreamEnvelope(raw, options);
      } : undefined, options.transport.sideAttachments) : undefined,
    runtime: options.runtime,
    get canMutate() { return !options.signal?.aborted && options.canMutate !== false; },
    supportsWorkerReportRetry: options.supportsWorkerReportRetry,
    keepLiveWhenHidden: Boolean(options.transport.connectLiveStream),
    loadSettings: options.loadSettings,
    globalRules: options.globalRules,
    loadModelDirectory: options.loadModelDirectory,
    recoverModelSource: options.recoverModelSource,
    subscribeModelDirectory: options.subscribeModelDirectory,
    chatGPTAuth: options.chatGPTAuth,
    loadChatGPTAccounts: options.loadChatGPTAccounts,
    discoverProviderModels: options.discoverProviderModels,
    sandboxNetwork: options.sandboxNetwork,
    saveDefaultPermission: options.saveDefaultPermission,
    ...(options.saveComputerUseEnabled ? { saveComputerUseEnabled: options.saveComputerUseEnabled } : {}),
    ...(options.saveAutoUpdateModelCatalog ? { saveAutoUpdateModelCatalog: options.saveAutoUpdateModelCatalog } : {}),
    saveModelProfile: options.saveModelProfile,
    modelFile: options.modelFile,
    listThreads: async (read = {}) => {
      const threads = new Map<string, FlowerThreadSnapshot>();
      const signals = [read.signal, options.signal].filter((signal): signal is AbortSignal => signal !== undefined);
      const signal = signals.length ? AbortSignal.any(signals) : undefined;
      const cursors = new Set<string>();
      let cursor = '';
      do {
        signal?.throwIfAborted();
        const result = await options.transport.listThreads({ cursor, limit: 25, signal });
        signal?.throwIfAborted();
        const rows = result.threads ?? [];
        mapCatalogPage(rows, options).forEach((summary, index) => {
          threads.set(summary.thread_id, { ...summary, read_status: mapFlowerReadStatus(rows[index].read_status) });
        });
        read.onPage?.([...threads.values()]);
        cursor = trim(result.next_cursor);
        if (cursor && cursors.has(cursor)) throw new Error('Conversation pagination did not advance.');
        cursors.add(cursor);
      } while (cursor);
      return [...threads.values()];
    },
    loadThread,
    releaseHistory: options.transport.releaseHistory,
    reading: options.transport.reading && {
      controls: options.transport.reading.controls,
      reviewStop: options.transport.reading.reviewStop && (async (id, signal) => mapFlowerStopScope(await options.transport.reading!.reviewStop!(id, signal), id)),
      children: options.transport.reading.children && (async (id, cursor, signal) => {
        const page = await historyTransportRead(() => options.transport.reading!.children!(id, cursor, signal), signal);
        const children = mapFlowerSubagents(page.children, 'reading.children');
        const highlights = page.highlights === undefined ? [] : mapFlowerSubagents(page.highlights, 'reading.highlights');
        if (!highlights || highlights.length > 4 || highlights.some(child => child.parent_thread_id !== id)
          || highlights.length && (cursor || !page.next)) throw new Error('Invalid child reading highlights.');
        if (!children || children.length > 24 || children.some(child => child.parent_thread_id !== id)
          || page.next && (page.next.parent !== id || page.next.after !== children.at(-1)?.thread_id || !page.next.scope)) throw new Error('Invalid child reading page.');
        return { children, highlights, next: page.next };
      }),
      page: (id, input, signal) => historyTransportRead(() => options.transport.reading!.page(id, input, signal), signal),
      locate: (id, key, signal) => historyTransportRead(() => options.transport.reading!.locate(id, key, signal), signal),
      details: (id, input, signal) => historyTransportRead(() => options.transport.reading!.details(id, input, signal), signal),
    },
    loadHistoryPage: options.transport.loadHistoryPage ? async (threadID, input, signal) =>
      historyTransportRead(() => options.transport.loadHistoryPage!(threadID, input, signal), signal) : undefined,
    loadTurnRequest: options.transport.loadHistoryPage ? (threadID, input, signal) =>
      historyTransportRead(() => options.transport.loadHistoryPage!(threadID, { ...input, turn_request: true }, signal), signal) : undefined,
    loadHistory: options.transport.loadHistory ? async (threadID, input, signal) => {
      signal.throwIfAborted();
      const raw = await historyTransportRead(() => options.transport.loadHistory!(threadID, input, signal), signal);
      return mapRuntimeThreadView(raw, options);
    } : undefined,
    loadActivityValue: options.transport.loadActivityValue ? async (threadID, input, signal) =>
      historyTransportRead(() => options.transport.loadActivityValue!(threadID, input, signal), signal) : undefined,
    loadActivityStructure: options.transport.loadActivityStructure ? async (threadID, input, signal) =>
      historyTransportRead(() => options.transport.loadActivityStructure!(threadID, input, signal), signal) : undefined,
    loadActivityField: options.transport.loadActivityField ? async (threadID, input, signal) =>
      historyTransportRead(() => options.transport.loadActivityField!(threadID, input, signal), signal) : undefined,
    loadTurnError: options.transport.loadTurnError ? async (threadID, turnID, runID, signal) =>
      historyTransportRead(() => options.transport.loadTurnError!(threadID, turnID, runID, signal), signal) : undefined,
    loadHistoryItem: options.transport.loadHistoryItem ? async (threadID, itemID, signal) =>
      historyTransportRead(() => options.transport.loadHistoryItem!(threadID, itemID, signal), signal) : undefined,
    loadHistoryBody: options.transport.loadHistoryBody ? async (threadID, input, signal) =>
      historyTransportRead(() => options.transport.loadHistoryBody!(threadID, input, signal), signal) : undefined,
    ...(options.transport.connectLiveStream ? {
      connectLiveStream: async function* (input: FlowerLiveStreamConnectInput): AsyncIterable<FlowerLiveStreamEnvelope> {
        for await (const envelope of assembleFlowerLiveEnvelopes(options.transport.connectLiveStream!(input))) {
          yield mapRuntimeLiveStreamEnvelope(envelope, options);
        }
      },
    } : {}),
    readParentEvents: options.transport.readParentEvents ? (threadID, query, signal) => options.transport.readParentEvents!(threadID, query, signal) : undefined,
    loadSubagentDetail: async (parentThreadID, childThreadID, input, signal) => {
      const parentID = trim(parentThreadID);
      const childID = trim(childThreadID);
      if (!parentID || !childID) throw new Error(missingThreadIDMessage(options));
      return mapSubagentDetail(await options.transport.loadSubagentDetail(parentID, childID, input ?? { reading_tail: true }, signal));
    },
    ...(options.transport.operateSubagentInput ? {
      operateSubagentInput: async (parentThreadID: string, childThreadID: string, input: FlowerSubagentInputOperation) => {
        const parentID = trim(parentThreadID), childID = trim(childThreadID);
        if (!parentID || !childID) throw new Error(missingThreadIDMessage(options));
        return mapSubagentDetail(await options.transport.operateSubagentInput!(parentID, childID, input));
      },
    } : {}),
    markThreadRead,
    renameThread: async (threadID: string, title: string) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      return mapRuntimeThreadView(await options.transport.patchThread(tid, { title }), options);
    },
    setThreadPinned: async (threadID: string, pinned: boolean) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      const result = await options.transport.patchThread(tid, { pinned });
      if (!('pins' in result) || !Array.isArray(result.pins)) throw new Error('Invalid pinned conversation metadata.');
      const pins = result.pins.map(mapThreadPinMetadata);
      const target = mapThreadPinMetadata(result.thread);
      if (target.thread_id !== tid || new Set(pins.map(pin => pin.thread_id)).size !== pins.length
        || !pins.some(pin => pin.thread_id === tid && pin.pinned_at_ms === target.pinned_at_ms
        && pin.pin_rank === target.pin_rank && pin.settings_revision === target.settings_revision)) throw new Error('Invalid pinned conversation metadata.');
      return pins;
    },
    ...(options.transport.movePinnedThread ? {
      movePinnedThread: async (threadID: string, input: FlowerThreadPinPosition) => {
        const result = await options.transport.movePinnedThread!(threadID, input);
        return result.pins.map(mapThreadPinMetadata);
      },
    } : {}),
    workspaceAccess: options.transport.workspaceAccess,
    setThreadPermissionType: async (threadID: string, permissionType: FlowerPermissionType, stopIncompatibleProcesses?: boolean) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      return mapRuntimeThreadView(
        await options.transport.patchThread(tid, { permission_type: permissionType, ...(stopIncompatibleProcesses ? { stop_incompatible_processes: true } : {}) }),
        options,
      );
    },
    saveConversationPreferences: options.saveConversationPreferences,
    persistDefaultModel: async (modelID) => {
      const mid = trim(modelID);
      if (!mid) throw new Error('Missing model id.');
      return options.persistDefaultModel(mid);
    },
    setThreadModel: async (threadID: string, modelID: string) => {
      const tid = trim(threadID);
      const mid = trim(modelID);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      if (!mid) throw new Error('Missing model id.');
      return mapRuntimeThreadView(await options.transport.patchThread(tid, { model_id: mid }), options);
    },
    setThreadReasoningSelection: async (threadID: string, selection: FlowerReasoningSelection | undefined) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      return mapRuntimeThreadView(
        await options.transport.patchThread(tid, { reasoning_selection: selection ?? null }),
        options,
      );
    },
    ...(options.transport.reorderQueuedTurns ? {
      reorderQueuedTurns: async (threadID: string, orderedQueueIDs: readonly string[]) => {
        const tid = trim(threadID);
        const queueIDs = orderedQueueIDs.map(trim);
        if (!tid) throw new Error(missingThreadIDMessage(options));
        if (queueIDs.length < 2 || queueIDs.some((queueID) => !queueID) || new Set(queueIDs).size !== queueIDs.length) {
          throw new Error('Invalid Redi queued turn order.');
        }
        await options.transport.reorderQueuedTurns!(tid, queueIDs);
        return;
      },
    } : {}),
    ...(options.transport.deleteQueuedTurn ? {
      deleteQueuedTurn: async (threadID: string, queueID: string) => {
        const tid = trim(threadID);
        const qid = trim(queueID);
        if (!tid) throw new Error(missingThreadIDMessage(options));
        if (!qid) throw new Error('Missing Redi queued turn id.');
        await options.transport.deleteQueuedTurn!(tid, qid);
        return;
      },
    } : {}),
    ...(options.transport.prepareQueuedTurnDraft && options.transport.takeBackQueuedTurn ? {
      prepareQueuedTurnDraft: (threadID: string, queueID: string, input: FlowerQueuedDraftInput) => options.transport.prepareQueuedTurnDraft!(threadID, queueID, input),
      takeBackQueuedTurn: async (threadID: string, queueID: string, fingerprint: string) => {
        const tid = trim(threadID), qid = trim(queueID);
        for (let attempt = 0; ; attempt++) {
          if (options.signal?.aborted || options.canMutate === false) {
            throw flowerTurnAdmissionError(attempt ? 'unknown' : 'rejected', options.signal?.aborted
              ? new DOMException('Redi lifetime ended.', 'AbortError')
              : new DOMException('Redi access is read-only.', 'NotAllowedError'));
          }
          try {
            return await options.transport.takeBackQueuedTurn!(tid, qid, fingerprint);
          } catch (error) {
            const status = Number((error as { status?: number })?.status ?? 0);
            if ((status >= 400 && status < 500) || (error as { failureKind?: string })?.failureKind === 'response') throw flowerTurnAdmissionError('rejected', error);
            // Reconcile one lost response through the same idempotent removal.
            if (attempt > 0) throw flowerTurnAdmissionError('unknown', error);
          }
        }
      },
    } : {}),
    predictComposer: options.transport.predictComposer,
    ...(options.transport.prepareMessageEdit && options.transport.editLastMessage ? {
      prepareMessageEdit: (threadID: string, signal?: AbortSignal) => options.transport.prepareMessageEdit!(trim(threadID), signal),
      editLastMessage: async (threadID: string, input: FlowerMessageEditInput) => {
        if (options.canMutate === false || options.signal?.aborted) throw flowerTurnAdmissionError('rejected', new DOMException('Redi is unavailable.', 'NotAllowedError'));
        try { await options.transport.editLastMessage!(trim(threadID), input); }
        catch (error) { const failure = error as { status?: number; failureKind?: string };
          throw flowerTurnAdmissionError((failure.status ?? 0) >= 400 && (failure.status ?? 0) < 500 ? 'rejected' : 'unknown', error); }
      },
      ...(options.transport.loadMessageEditHistory ? { loadMessageEditHistory: (threadID: string, key: string, signal?: AbortSignal) => options.transport.loadMessageEditHistory!(trim(threadID), key, signal) } : {}),
    } : {}),
    ...(options.transport.editQueuedTurn ? {
      editQueuedTurn: async (threadID: string, queueID: string, input: FlowerQueuedTurnEditInput) => {
        const tid = trim(threadID), qid = trim(queueID);
        if (!tid || !qid) throw new Error('Missing Redi queue edit identity.');
        try {
          await options.transport.editQueuedTurn!(tid, qid, input);
        } catch (error) {
          const failure = error as { status?: number; failureKind?: string };
          const rejected = failure?.failureKind === 'response' || ((failure?.status ?? 0) >= 400 && (failure?.status ?? 0) < 500);
          throw flowerTurnAdmissionError(rejected ? 'rejected' : 'unknown', error);
        }
      },
    } : {}),
    ...(options.transport.sendQueuedTurnNow ? {
      sendQueuedTurnNow: async (threadID: string, queueID: string) => {
        const tid = trim(threadID);
        const qid = trim(queueID);
        if (!tid) throw new Error(missingThreadIDMessage(options));
        if (!qid) throw new Error('Missing Redi queued turn id.');
        await options.transport.sendQueuedTurnNow!(tid, qid);
        return;
      },
    } : {}),
    forkThread: async (threadID, input) => {
      const tid = trim(threadID);
      const requestID = trim(input.client_request_id);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      if (!requestID) throw new Error('Missing client request id.');
      const threadResp = await options.transport.forkThread(tid, { ...input, client_request_id: requestID });
      if (trim(threadResp.client_request_id) !== requestID) {
        throw new Error('Redi fork returned a different client request identity.');
      }
      const nextID = trim(threadResp.thread?.thread_id);
      if (!nextID || nextID === tid) throw new Error(trim(options.failedToCreateThread) || 'Failed to create Redi chat.');
      return mapRuntimeThread(threadResp.thread!, options);
    },
    ...(options.prepareThreadDeletion ? { prepareThreadDeletion: options.prepareThreadDeletion } : {}),
    ...(options.transport.deleteThread ? {
      deleteThread: async (threadID) => {
        const tid = trim(threadID);
        if (!tid) throw new Error(missingThreadIDMessage(options));
        await options.transport.deleteThread!(tid);
      },
    } : {}),
    resolveHandler: options.resolveHandler,
    ...(options.loadAttachmentCapability ? { loadAttachmentCapability: options.loadAttachmentCapability } : {}),
    ...(options.createAttachmentStagingScope ? { createAttachmentStagingScope: options.createAttachmentStagingScope } : {}),
    ...(options.bindAttachmentStagingScope ? { bindAttachmentStagingScope: options.bindAttachmentStagingScope } : {}),
    ...(options.releaseAttachmentStagingScope ? { releaseAttachmentStagingScope: options.releaseAttachmentStagingScope } : {}),
    ...(options.uploadAttachment ? { uploadAttachment: options.uploadAttachment } : {}),
    ...(options.deleteStagedAttachment ? { deleteStagedAttachment: options.deleteStagedAttachment } : {}),
    ...(options.readStagedLongText ? { readStagedLongText: options.readStagedLongText } : {}),
    ...(options.loadStagedAttachmentPreview ? { loadStagedAttachmentPreview: options.loadStagedAttachmentPreview } : {}),
    ...(options.previewStagedAttachment ? { previewStagedAttachment: options.previewStagedAttachment } : {}),
    ...(options.nativePreview ? { nativePreview: options.nativePreview } : {}),
    ...(options.computerFrameRate ? { computerFrameRate: options.computerFrameRate } : {}),
    ...(options.loadComputerFrame ? { loadComputerFrame: options.loadComputerFrame } : {}),
    ...(options.loadToolImage ? { loadToolImage: options.loadToolImage } : {}),
    ...(options.resolveSourceIcon ? { resolveSourceIcon: options.resolveSourceIcon } : {}),
    ...(options.loadMessageAttachment ? { loadMessageAttachment: options.loadMessageAttachment } : {}),
    ...(options.openDocument ? { openDocument: options.openDocument } : {}),
    ...(options.openMessageFile ? { openMessageFile: options.openMessageFile } : {}),
    ...(options.openMessageURL ? { openMessageURL: options.openMessageURL } : {}),
    messageLink: options.messageLink,
    ...(options.loadMessageFile ? { loadMessageFile: options.loadMessageFile } : {}),
    ...(options.inputComputerControl ? { inputComputerControl: options.inputComputerControl } : {}),
    ...(options.setComputerViewer ? { setComputerViewer: options.setComputerViewer } : {}),
    ...(options.computerManagement ? { computerManagement: options.computerManagement } : {}),
    ...(options.extensions ? { extensions: options.extensions } : {}),
    resolveStorageGeneration: options.resolveStorageGeneration,
    launchTurn: options.launchTurn,
    ...(options.manageGoal ? { manageGoal: options.manageGoal } : {}),
    ...(options.compactThreadContext ? {
      compactThreadContext: async (threadID, input) => {
        const tid = trim(threadID);
        if (!tid) throw new Error(missingThreadIDMessage(options));
        const current = await options.compactThreadContext!(tid, input);
        if (trim(current.thread_id) !== tid) throw new Error('Redi context compaction returned a different thread.');
        return current;
      },
    } : {}),
    retryThread: async (threadID, target) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      await options.retryThread(tid, target);
      return;
    },
    ...(options.confirmTurnFinish ? { confirmTurnFinish: options.confirmTurnFinish } : {}),
    ...(options.resumeThread ? { resumeThread: options.resumeThread } : {}),
    stopThread: async (threadID, input) => {
      const tid = trim(threadID);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      const response = await options.stopThread(tid, input);
      if (input.subtree) return mapFlowerStopReceipt(response, input.subtree);
    },
    submitInput: options.submitInput,
    submitApproval: async (input: FlowerSubmitApprovalRequest) => {
      const tid = trim(input.thread_id);
      if (!tid) throw new Error(missingThreadIDMessage(options));
      const interactionID = trim(input.interaction_id);
      const interactionIDs = input.interaction_ids?.map(trim);
      if (interactionIDs !== undefined) {
        if (interactionID || input.reject_all || !interactionIDs.length || interactionIDs.some((id) => !id) || new Set(interactionIDs).size !== interactionIDs.length) {
          throw new Error('Invalid approval interaction selection.');
        }
      } else if (!interactionID && !input.reject_all) throw new Error('Missing approval interaction id.');
      return options.transport.submitApproval({
        thread_id: tid,
        ...(interactionIDs ? { interaction_ids: interactionIDs } : interactionID ? { interaction_id: interactionID } : {}),
        approved: Boolean(input.approved),
        ...(input.reject_all ? { reject_all: true } : {}),
      });
    },
    ...(options.transport.loadTaskFiles ? { loadTaskFiles: (id: string, cursor?: string, signal?: AbortSignal) => options.transport.loadTaskFiles!(id, cursor, signal) } : {}),
    ...(options.transport.loadTaskMaterials ? { loadTaskMaterials: (id: string, cursor?: string, signal?: AbortSignal) => options.transport.loadTaskMaterials!(id, cursor, signal) } : {}),
    ...(options.transport.cleanTaskFiles ? { cleanTaskFiles: (id: string) => options.transport.cleanTaskFiles!(id) } : {}),
    ...(options.transport.loadTaskFile ? { loadTaskFile: options.transport.loadTaskFile } : {}),
    ...(options.transport.downloadTaskFile ? { downloadTaskFile: options.transport.downloadTaskFile } : {}),
    ...(options.transport.downloadTaskMaterial ? { downloadTaskMaterial: options.transport.downloadTaskMaterial } : {}),
    ...(options.transport.hasActiveTaskFileDownloads ? { hasActiveTaskFileDownloads: options.transport.hasActiveTaskFileDownloads } : {}),
    ...(options.transport.loadToolPreview ? {
      loadToolPreview: (input) => options.transport.loadToolPreview!(input),
    } : {}),
    listRunningCommands: options.transport.listRunningCommands,
    stopRunningCommand: options.transport.stopRunningCommand,
    ...(options.transport.readTerminalProcess ? {
      readTerminalProcess: async (input, signal) => {
        const runID = trim(input.run_id);
        const processID = trim(input.process_id);
        if (!runID) throw new Error('Missing run id.');
        if (!processID) throw new Error('Missing terminal process id.');
		const afterSeq = Number(input.after_seq);
		if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) {
		  throw new Error('Invalid terminal output sequence.');
		}
        return options.transport.readTerminalProcess!(runID, processID, {
		  after_seq: afterSeq,
          ...(input.thread_id ? { thread_id: input.thread_id } : {}),
        }, signal);
      },
    } : {}),
    ...(options.directoryFavorites ? { directoryFavorites: options.directoryFavorites } : {}),
    ...(options.getWorkingDirectoryPathContext ? { getWorkingDirectoryPathContext: options.getWorkingDirectoryPathContext } : {}),
    ...(options.listWorkingDirectoryEntries ? { listWorkingDirectoryEntries: options.listWorkingDirectoryEntries } : {}),
    ...(options.createWorkingDirectory ? { createWorkingDirectory: options.createWorkingDirectory } : {}),
    ...(options.openCanonicalReference ? { openCanonicalReference: options.openCanonicalReference } : {}),
    ...(options.resolveCanonicalReference ? { resolveCanonicalReference: options.resolveCanonicalReference } : {}),
    ...(options.openLinkedFilePreview ? { openLinkedFilePreview: options.openLinkedFilePreview } : {}),
    ...(options.openWorkingDirectoryInFileBrowser ? { openWorkingDirectoryInFileBrowser: options.openWorkingDirectoryInFileBrowser } : {}),
    openSharedTerminal: options.openSharedTerminal,
    ...(options.openWorkingDirectoryInTerminal ? { openWorkingDirectoryInTerminal: options.openWorkingDirectoryInTerminal } : {}),
    ...(options.workingDirectoryActionAvailability ? { workingDirectoryActionAvailability: options.workingDirectoryActionAvailability } : {}),
    ...(options.openLinkedDirectoryBrowser ? { openLinkedDirectoryBrowser: options.openLinkedDirectoryBrowser } : {}),
    ...(options.modelSourceRecovery ? { modelSourceRecovery: options.modelSourceRecovery } : {}),
  };
  // Read-only affordances and captured commands observe the same current authority.
  const mutations = new Set<keyof FlowerSurfaceAdapter>([
    'operateSubagentInput', 'renameThread', 'setThreadPinned', 'movePinnedThread', 'workspaceAccess', 'setThreadPermissionType',
    'setThreadModel', 'setThreadReasoningSelection', 'reorderQueuedTurns', 'deleteQueuedTurn', 'prepareQueuedTurnDraft',
    'predictComposer', 'prepareMessageEdit', 'editLastMessage', 'loadMessageEditHistory', 'takeBackQueuedTurn', 'editQueuedTurn', 'sendQueuedTurnNow', 'forkThread', 'deleteThread',
    'loadAttachmentCapability', 'createAttachmentStagingScope', 'bindAttachmentStagingScope', 'releaseAttachmentStagingScope',
    'uploadAttachment', 'deleteStagedAttachment', 'readStagedLongText', 'loadStagedAttachmentPreview',
    'previewStagedAttachment', 'inputComputerControl', 'manageGoal', 'compactThreadContext', 'resumeThread',
  ]);
  const requiredMutations = new Set<keyof FlowerSurfaceAdapter>([
    'launchTurn', 'retryThread', 'stopThread', 'submitInput', 'submitApproval',
    'saveDefaultPermission', 'saveComputerUseEnabled', 'saveAutoUpdateModelCatalog',
    'modelFile', 'saveModelProfile', 'saveConversationPreferences', 'persistDefaultModel', 'chatGPTAuth',
  ]);
  for (const key of Object.keys(adapter) as (keyof FlowerSurfaceAdapter)[]) {
    const operation = adapter[key];
    if (typeof operation !== 'function' || ['subscribeModelDirectory', 'connectLiveStream', 'workingDirectoryActionAvailability'].includes(key)) continue;
    const guarded = (...args: unknown[]) => {
      if (options.signal?.aborted || ((mutations.has(key) || requiredMutations.has(key)) && options.canMutate === false)) {
        return Promise.reject(options.signal?.aborted ? new DOMException('Redi lifetime ended.', 'AbortError') : new DOMException('Redi access is read-only.', 'NotAllowedError'));
      }
      return (operation as (...input: unknown[]) => unknown)(...args);
    };
    Object.defineProperty(adapter, key, { enumerable: true, get: () => mutations.has(key) && options.canMutate === false ? undefined : guarded });
  }
  return adapter;
}

function parseComputerPointer(value: unknown): import('./contracts/flowerSurfaceContracts').FlowerComputerPointer | undefined {
  if (!value || typeof value !== 'object') return;
  const { viewport_key, kind, x, y, button, count, dx, dy } = value as Record<string, unknown>;
  if (typeof viewport_key !== 'string' || viewport_key.length !== 36
    || typeof x !== 'number' || !(x >= 0 && x < 1) || typeof y !== 'number' || !(y >= 0 && y < 1)) return;
  if (kind !== 'move' && kind !== 'press' && kind !== 'release' && kind !== 'drag' && kind !== 'scroll' && kind !== 'hide') return;
  return { viewport_key, kind, x, y,
    ...(button === 'left' || button === 'right' || button === 'middle' ? { button } : {}),
    ...(count === 1 || count === 2 || count === 3 ? { count } : {}),
    ...(dx === 1 || dx === -1 ? { dx } : {}), ...(dy === 1 || dy === -1 ? { dy } : {}) };
}
