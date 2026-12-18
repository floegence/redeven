import type { FlowerApprovalCommandResult, FlowerConversationPreferences, FlowerComputerInventory, FlowerTargetDescriptor, FlowerComputerAccess, FlowerGoal, FlowerPermissionType, FlowerRouterDecision, FlowerRuntimeCurrentView, FlowerSettingsSnapshot, FlowerSurfaceAdapter } from '../src/contracts/flowerSurfaceContracts';
import { createRuntimeFlowerSurfaceAdapter, type FlowerRuntimeTransport } from '../src/runtimeFlowerSurfaceAdapter';
import type { FlowerLiveTransportFrame } from '../src/flowerLiveWire';
import { readFlowerModelDirectory, withFlowerModelDirectory } from '../src/modelDirectory';
import { buildFlowerQueuedEditHTTPBody, buildFlowerTurnHTTPBody, flowerTurnAdmissionError, normalizeFlowerTurnLaunchReceipt, type FlowerTurnHTTPResponse } from '../src/flowerTurnAdmission';
import { serializeFlowerReasoningSelection } from '../src/reasoning';
import { createPluginFlowerMedia } from './pluginFlowerMedia';
import { createFlowerConversationPreferenceClient } from '../src/conversationPreferences';
import { createDirectoryFavoritesClient } from '../src/filePicker/directoryFavorites';
import { createSignal } from 'solid-js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export type PluginFlowerEffect = 'read' | 'write' | 'execute' | 'delete';
export type PluginFlowerConversationIdentity = { conversation_id: string; thread_id: string; revision: number };
type BindingDescription = { conversation_preferences: FlowerConversationPreferences; title: string; revision: number; models: unknown; computer_use_enabled: boolean; host_tools: string[] | null; permission_type: FlowerPermissionType; storage_generation: string };

/** Product transport over the released agent.conversation capability. It has no
 * URL, ambient session, provider key, or arbitrary RPC dispatcher. */
export type PluginFlowerTransport = Readonly<{
  mutationOutcome(error: unknown): 'committed' | 'not_committed' | 'unknown' | undefined;
  request<T>(effect: PluginFlowerEffect, operation: string, input: unknown, signal?: AbortSignal): Promise<T>;
  open(key: string, title?: string): Promise<{ conversation_id: string }>;
  fork(conversationID: string, input: { key: string; request_id: string; source_item_id?: string }): Promise<{ conversation_id: string }>;
  delete(conversationID: string, revision: number): Promise<void>;
  configure(area: 'models' | 'permissions' | 'computer' | 'tools' | 'skills' | 'mcp', conversationID?: string, proposal?: unknown): Promise<void>;
  approve(conversationID: string, input: unknown): Promise<FlowerApprovalCommandResult>;
  observe(signal: AbortSignal): AsyncIterable<FlowerLiveTransportFrame>;
}>;

export async function createPluginFlowerSurfaceAdapter(options: {
  transport: PluginFlowerTransport; bindingID: string; conversationID: string; signal: AbortSignal;
}): Promise<{ adapter: FlowerSurfaceAdapter; threadID: string }> {
  const bridge = options.transport;
  const request = <T,>(effect: PluginFlowerEffect, operation: string, input: unknown, signal?: AbortSignal) => bridge.request<T>(effect, operation, input, signal ? AbortSignal.any([signal, options.signal]) : options.signal);
  const thread = <T,>(effect: PluginFlowerEffect, operation: string, threadID: string, input: unknown = {}, signal?: AbortSignal) => request<T>(effect, operation, { thread_id: threadID, input }, signal);
  const listCandidates = (id: string, source?: 'system') => thread<FlowerComputerInventory>('read','computer.candidates',id, source ? { browser_source: source } : {});
  const identity = (threadID: string) => thread<PluginFlowerConversationIdentity>('read', 'thread.conversation', threadID);
  const resolve = (conversationID: string) => request<PluginFlowerConversationIdentity>('read', 'conversation.resolve', { id: conversationID });
  const [initial, description] = await Promise.all([resolve(options.conversationID), request<BindingDescription>('read', 'binding.describe', {})]);
  options.signal.throwIfAborted();
  const [grantedTools,setGrantedTools]=createSignal(description.host_tools ?? []);
  const [environmentComputerEnabled, setEnvironmentComputerEnabled] = createSignal(description.computer_use_enabled);
  const media = createPluginFlowerMedia(bridge, options.signal);
  const preferences = createFlowerConversationPreferenceClient({
    load: signal => request('read','preferences.get',{},signal),
    patch: patch => request('write','preferences.patch',patch),
  }, {signal: options.signal});
  let favorites: ReturnType<typeof createDirectoryFavoritesClient> | undefined;
  const directoryFavorites: NonNullable<FlowerSurfaceAdapter['directoryFavorites']> = message => {
    favorites ??= createDirectoryFavoritesClient((method,path,signal) => method==='GET' ? request('read','workspace.favorites',{},signal) : request('write','workspace.favorite.set',{path,favorite:method==='PUT'},signal));
    return favorites.view(message);
  };
  options.signal.addEventListener('abort',()=>favorites?.dispose(),{once:true});
  const runtimeID = `plugin-flower:${options.bindingID}`;
  const runtime = { runtime_id: runtimeID, runtime_kind: 'env_local' as const, carrier_kind: 'runtime' as const, display_name: description.title || 'Redi', subtitle: '' };
  const loadThread: FlowerRuntimeTransport['loadThread'] = (id, signal) => thread('read', 'thread.get', id, {}, signal);
  const configureThread = async (area: 'models' | 'permissions' | 'computer', threadID: string, proposal?: unknown) => {
    const scope = await identity(threadID);
    await bridge.configure(area, scope.conversation_id, proposal);
  };
  const loadSettings: FlowerSurfaceAdapter['loadSettings'] = async (_refresh, signal) => {
    const current = await request<BindingDescription>('read', 'binding.describe', {}, signal);
    setGrantedTools(current.host_tools ?? []);
    setEnvironmentComputerEnabled(current.computer_use_enabled);
    if (!grantedTools().includes('file_read')) { favorites?.dispose();favorites=undefined; }
    const directory = readFlowerModelDirectory(current.models);
    return withFlowerModelDirectory({
      defaults: { permission_type: current.permission_type, computer_use_enabled: current.computer_use_enabled && (current.host_tools ?? []).some(tool => tool.startsWith('computer_') || tool.startsWith('browser_')) },
      conversation_preferences: current.conversation_preferences,
      model_profile: { schema_version: 1, current_model_id: directory.current_model_id, providers: [] }, provider_secrets: [],
    }, directory);
  };
  const settingsAfter = async (apply: () => Promise<void>): Promise<FlowerSettingsSnapshot> => { await apply(); return loadSettings(true); };
  const reviewNewPermission = async (permission?: FlowerPermissionType) => {
    if (!permission) return;
    const current = await request<BindingDescription>('read', 'binding.describe', {});
    if (permission === 'workspace' || permission === 'auto_approval' || current.permission_type === 'workspace' || current.permission_type === 'auto_approval') throw flowerTurnAdmissionError('rejected', new Error('Workspace access is unavailable to plugins.'));
    const rank = { readonly: 1, approval_required: 2, full_access: 3 };
    if (rank[permission] <= rank[current.permission_type]) return;
    await bridge.configure('permissions', undefined, { permission_type: permission });
    const reviewed = await request<BindingDescription>('read', 'binding.describe', {});
    if (reviewed.permission_type === 'workspace' || reviewed.permission_type === 'auto_approval' || rank[permission] > rank[reviewed.permission_type]) throw flowerTurnAdmissionError('rejected', new Error('The selected conversation permission was not approved.'));
  };
  const transport: FlowerRuntimeTransport = {
    listThreads: input => request('read', 'threads.list', { ...(input?.cursor ? { cursor: input.cursor } : {}), ...(input?.limit ? { limit: input.limit } : {}) }, input?.signal),
    loadThread,
    releaseHistory: async (id, input) => { await thread('read', 'history.release', id, input); },
    loadHistory: (id, input, signal) => thread('read', 'history.window', id, input, signal),
    reading: {
      reviewStop: (id, signal) => thread('read', 'reading.stop_scope', id, {}, signal),
      controls: (id, cursor, signal) => thread('read', 'reading.controls', id, cursor, signal),
      children: (id, cursor, signal) => thread('read', 'reading.children', id, cursor ? { cursor } : { include_highlights: true }, signal),
      page: (id, input, signal) => thread('read', 'reading.page', id, input, signal),
      locate: (id, key, signal) => thread('read', 'reading.locate', id, key, signal),
      details: (id, input, signal) => thread('read', 'reading.details', id, input, signal),
    },
    loadHistoryPage: (id, input, signal) => thread('read', 'history.page', id, input, signal),
    loadHistoryItem: (id, itemID, signal) => thread('read', 'history.item', id, { id: itemID }, signal),
    loadHistoryBody: (id, input, signal) => thread('read', 'history.body', id, input, signal),
    loadActivityValue: (id, input, signal) => thread('read', 'activity.value', id, input, signal),
    loadActivityStructure: (id, input, signal) => thread('read', 'activity.structure', id, input, signal),
    loadActivityField: (id, input, signal) => thread('read', 'activity.field', id, input, signal),
    loadTurnError: (id, turnID, runID, signal) => thread('read', 'turn.error', id, { turn_id: turnID, run_id: runID }, signal),
    connectLiveStream: input => bridge.observe(input.signal),
    readParentEvents: (id, input, signal) => thread('read', 'parent.events', id, input, signal),
    loadSubagentDetail: (id, childID, input, signal) => thread('read', 'subagent.history', id, { child_id: childID, request: input ?? {} }, signal),
    operateSubagentInput: (id, childID, input) => thread('execute', 'subagent.input', id, { child_id: childID, request: input }),
    loadTaskFiles: (id, cursor, signal) => thread('read', 'files.list', id, { ...(cursor ? { cursor } : {}) }, signal),
    loadTaskMaterials: (id, cursor, signal) => thread('read', 'materials.list', id, { ...(cursor ? { cursor } : {}) }, signal),
    loadTaskFile: media.loadTaskFile,
    cleanTaskFiles: async id => { await thread('delete', 'files.clean', id); },
    loadToolPreview: ({ thread_id, ...input }) => thread('read', 'tool.preview', thread_id, input),
    readTerminalProcess: (runID, processID, input, signal) => thread('read', 'terminal.read', input.thread_id ?? '', { run_id: runID, process_id: processID, after_seq: input.after_seq }, signal),
    markThreadRead: (id, input) => thread('read', 'thread.read', id, input),
    patchThread: async (id, input) => {
      if (input.permission_type !== undefined) await configureThread('permissions', id, { permission_type: input.permission_type });
      if (input.title !== undefined) await thread('write', 'thread.rename', id, { title: input.title });
      if (input.model_id !== undefined) await thread('write', 'thread.model', id, { model_id: input.model_id });
      if (input.reasoning_selection !== undefined) await thread('write', 'thread.reasoning', id, input.reasoning_selection ?? {});
      if (input.pinned !== undefined) return thread('write', 'thread.pin', id, { pinned: input.pinned });
      return await loadThread(id, options.signal) as Awaited<ReturnType<FlowerRuntimeTransport['patchThread']>>;
    },
    movePinnedThread: async (id, input) => ({ pins: await thread('write', 'thread.move_pin', id, { anchor_id: input.anchor_thread_id, placement: input.placement }) }),
    reorderQueuedTurns: (id, ids) => thread('write', 'queue.reorder', id, { ordered_queue_ids: ids }),
    deleteQueuedTurn: (id, queueID) => thread('delete', 'queue.delete', id, { id: queueID }),
    prepareQueuedTurnDraft: (id, queueID, input) => thread('write', 'queue.prepare', id, { queue_id: queueID, request: input }),
    takeBackQueuedTurn: (id, queueID, fingerprint) => thread('write', 'queue.take_back', id, { queue_id: queueID, fingerprint }),
    editQueuedTurn: (id, queueID, input) => thread('write', 'queue.edit', id, { queue_id: queueID, request: buildFlowerQueuedEditHTTPBody(input) }),
    sendQueuedTurnNow: (id, queueID) => thread('execute', 'queue.send', id, { id: queueID }),
    prepareMessageEdit: (id, signal) => thread('read', 'message.prepare', id, {}, signal),
    loadMessageEditHistory: (id, revisionKey, signal) => thread('read', 'message.history', id, { id: revisionKey }, signal),
    editLastMessage: (id, input) => thread('execute', 'message.edit', id, input),
    forkThread: async (id, input) => {
      const original = await identity(id);
      const forked = await bridge.fork(original.conversation_id, { key: input.client_request_id, request_id: input.client_request_id, ...(input.source_item_id ? { source_item_id: input.source_item_id } : {}) });
      const created = await resolve(forked.conversation_id);
      if (input.title) await thread('write', 'thread.rename', created.thread_id, { title: input.title });
      return await loadThread(created.thread_id, options.signal) as Awaited<ReturnType<FlowerRuntimeTransport['forkThread']>>;
    },
    deleteThread: async id => { const scope = await identity(id); await bridge.delete(scope.conversation_id, scope.revision); },
    submitApproval: async input => { const scope = await identity(input.thread_id); return bridge.approve(scope.conversation_id, input); },
  };
  const decision = (): FlowerRouterDecision => ({
    decision_id: runtimeID, decision_revision: 1, route: 'env_local', reason_code: 'plugin_binding',
    selected_handler: { handler_id: runtimeID, handler_kind: 'env_local', display_name: runtime.display_name, carrier_kind: 'runtime', state: 'online', selection_source: 'router_default', supports_thread_kinds: ['chat', 'task'] },
    available_handlers: [], unavailable_handlers: [], handler_selection: { can_switch: false, lock_reason: 'plugin_binding', requires_user_visible_confirmation: true },
    decision_scope: { thread_kind: 'chat', client_surface: 'plugin_flower' },
    runtime_presence: { schema_version: 1, ...runtime, state: 'online', endpoint: { visibility: 'runtime' }, capabilities: ['chat', 'task'], last_seen_at_unix_ms: Date.now() },
    allowed_actions: ['start_thread'], ui_chips: [], blocker: null, created_at_unix_ms: Date.now(),
  });
  const adapter = createRuntimeFlowerSurfaceAdapter({
    ...media,
    runtime, signal: options.signal, transport,
    mapperOptions: { runtimeID, runtimeKind: 'env_local', sourceLabel: runtime.display_name, targetLabels: [runtime.display_name], originEnvPublicID: options.bindingID },
    loadSettings, loadModelDirectory: async () => readFlowerModelDirectory((await request<BindingDescription>('read', 'binding.describe', {})).models),
    saveConversationPreferences: patch => preferences.save(patch),
    saveDefaultPermission: type => settingsAfter(() => bridge.configure('permissions', undefined, { permission_type: type })),
    saveComputerUseEnabled: enabled => settingsAfter(() => bridge.configure('computer', undefined, { enabled })),
    saveModelProfile: draft => settingsAfter(() => bridge.configure('models', undefined, draft)),
    persistDefaultModel: modelID => settingsAfter(() => bridge.configure('models', undefined, { model_id: modelID })),
    resolveHandler: async () => decision(),
    getWorkingDirectoryPathContext: () => request('read','workspace.context',{}),
    createWorkingDirectory: async path => { await request('write','workspace.directory.create',{path}); },
    directoryFavorites,
    listWorkingDirectoryEntries: async input => (await request<{entries:import('../src/contracts/flowerSurfaceContracts').FlowerWorkingDirectoryEntry[]}>('read','workspace.list',{path:input.path,show_hidden:input.showHidden===true})).entries,
    resolveCanonicalReference: input => { const {thread_id,...reference}=input; return thread('read','reference.resolve',thread_id,reference); },
    resolveStorageGeneration: async () => (await request<BindingDescription>('read', 'binding.describe', {})).storage_generation,
    launchTurn: async input => {
      let threadID = input.thread_id;
      if (!threadID) {
        await reviewNewPermission(input.permission_type);
        const conversation = await request<PluginFlowerConversationIdentity>('write', 'conversation.open', { key: input.client_request_id, preferences: {
          ...(input.model_id ? { model_id: input.model_id } : {}), ...(input.permission_type ? { permission_type: input.permission_type } : {}),
          ...(input.working_dir !== undefined ? { working_dir: input.working_dir } : {}), ...(input.reasoning_selection ? { reasoning_selection: serializeFlowerReasoningSelection(input.reasoning_selection) } : {}),
        } });
        threadID = conversation.thread_id;
      }
      if (input.staging_scope && input.staging_scope.target_id !== threadID) {
        if (input.thread_id || !input.staging_scope.target_id.startsWith(`plugin-draft:${options.bindingID}:`)) throw flowerTurnAdmissionError('rejected', new Error('Attachment staging targets a different conversation.'));
        await media.bindAttachmentStagingScope!(input.staging_scope, threadID);
      }
      const body = buildFlowerTurnHTTPBody({ launch: { ...input, thread_id: threadID }, modelID: input.model_id ?? '', permissionType: input.permission_type, contextAction: input.context_action, attachmentIDs: input.attachment_ids ?? [], reasoningSelection: serializeFlowerReasoningSelection(input.reasoning_selection) });
      try {
        const receipt = await request<FlowerTurnHTTPResponse>('execute', 'turn.send', { ...body, thread_id: threadID, ...(input.staging_scope ? { staging_capability: input.staging_scope.capability } : {}) });
        return normalizeFlowerTurnLaunchReceipt(receipt, { clientRequestID: input.client_request_id, existingThreadID: threadID });
      } catch (error) { throw flowerTurnAdmissionError(bridge.mutationOutcome(error) === 'not_committed' ? 'rejected' : 'unknown', error); }
    },
    compactThreadContext: (id, input) => thread('execute', 'context.compact', id, input),
    manageGoal: async input => {
      let threadID = input.thread_id;
      if (!threadID) {
        await reviewNewPermission(input.new_thread?.permission_type);
        const { tessiven_canvas_id: _canvas, reasoning_selection: reasoning, ...preferences } = input.new_thread ?? {};
        const conversation = await request<PluginFlowerConversationIdentity>('write', 'conversation.open', { key: input.client_request_id, preferences: { ...preferences, ...(reasoning ? { reasoning_selection: serializeFlowerReasoningSelection(reasoning) } : {}) } });
        threadID = conversation.thread_id;
      }
      const { new_thread: _newThread, ...body } = input;
      const response = await request<{ result: { goal: FlowerGoal; conflict: boolean; replayed?: boolean }; current: FlowerRuntimeCurrentView }>('execute', 'goal.manage', { ...body, thread_id: threadID });
      return { ...response.result, current: response.current, thread_id: threadID, client_request_id: input.client_request_id };
    },
    retryThread: id => thread('execute', 'turn.retry', id),
    resumeThread: async (id, input) => { await thread('execute', 'turn.resume', id, input); },
    stopThread: (id, input) => thread('execute', 'turn.stop', id, input),
    submitInput: async input => {
      const response = await request<{ kind: string; consumed_waiting_prompt_id?: string; current?: FlowerRuntimeCurrentView }>('execute', 'turn.input', {
        thread_id: input.thread_id,
        response: { prompt_id: input.prompt_id, answers: input.answers },
        input: { text: '', attachments: [] },
        options: { ...(input.reasoning_selection ? { reasoning_selection: serializeFlowerReasoningSelection(input.reasoning_selection) } : {}) },
      });
      if (response.kind !== 'accepted' || response.consumed_waiting_prompt_id !== input.prompt_id) throw new Error('Redi input response did not confirm prompt consumption.');
      return { thread_id: input.thread_id, consumed_prompt_id: input.prompt_id, current: response.current };
    },
  });
  return { adapter: { ...adapter,
    get saveComputerUseEnabled() { return environmentComputerEnabled() ? adapter.saveComputerUseEnabled : undefined; },
    get getWorkingDirectoryPathContext(){return grantedTools().includes('file_read')?adapter.getWorkingDirectoryPathContext:undefined;},
    get listWorkingDirectoryEntries(){return grantedTools().includes('file_read')?adapter.listWorkingDirectoryEntries:undefined;},
    get directoryFavorites(){return grantedTools().includes('file_read')?adapter.directoryFavorites:undefined;},
    get createWorkingDirectory(){return grantedTools().includes('file_read')&&grantedTools().includes('file_write')?adapter.createWorkingDirectory:undefined;},
    get loadMessageFile(){return grantedTools().includes('file_read')?media.loadMessageFile:undefined;},
    get resolveCanonicalReference(){return grantedTools().includes('file_read')?adapter.resolveCanonicalReference:undefined;},
    openComputerSettings: (id,kind) => configureThread('computer',id,{kind}),
    computerManagement: {
      loadEnvironment: () => thread('read','computer.environment',initial.thread_id),
      listCandidates,
      selectCandidate: async (id,candidateRef,source) => {
        const inventory = await listCandidates(id,source);
        const candidate = inventory.candidates.find(item=>item.candidate_ref===candidateRef);
        if (!candidate?.target_id) throw new Error('The requested computer target is unavailable.');
        await configureThread('computer',id,{candidate_ref:candidateRef});
        const target = await thread<FlowerTargetDescriptor>('read','computer.target',id);
        if (target.id!==candidate.target_id) throw new Error('The requested computer target was not selected.');
        return target;
      },
      loadAccess: id => thread('read','computer.access',id),
      saveAccess: async (id,access) => {
        await configureThread('computer',id,{access});
        const saved = await thread<FlowerComputerAccess>('read','computer.access',id);
        if (access.origins.some(value => !saved.origins.includes(value)) || access.apps.some(value => !saved.apps.includes(value)) || (access.allow_foreground && !saved.allow_foreground)) throw new Error('The requested computer access was not approved.');
      },
    },
    canonicalTurnRequestID: (id, requestID) =>
    'plugin-' + bytesToHex(sha256(new TextEncoder().encode([options.bindingID, id, 'client.send', requestID].join('\0')))),
  }, threadID: initial.thread_id };
}
