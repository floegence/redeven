import { modelDirectoryWireFixture } from '../../../internal/envapp/ui_src/src/test/modelDirectoryWireFixture';
import type { RuntimeFlowerAttachmentPrepareRequest } from '../../src/shared/runtimeFlowerAttachmentIPC';
import { render } from 'solid-js/web';
import { DesktopWelcomeShell, type DesktopWelcomeRuntime } from '../../src/welcome/App';
import type { DesktopWelcomeSnapshot } from '../../src/shared/desktopLauncherIPC';
import type { RuntimeFlowerStreamEvent } from '../../src/shared/runtimeFlowerIPC';
import type { FlowerGoal, FlowerGoalInput, FlowerHistoryBodyRequest, FlowerHistoryRequest, FlowerRuntimeCurrentView } from '../../../internal/flower_ui/src/contracts/flowerSurfaceContracts';
import { flowerLiveWireFixture } from '../../../internal/flower_ui/src/test/flowerLiveWireFixture';
import { sideFirstMessageKey } from '../../../internal/flower_ui/src/sideConversation';
import { mediaReadingView } from './flower-media-reading.mjs';
import '../../src/welcome/index.css';
import { INTERFACE_DENSITY_MARKDOWN } from '../../../internal/envapp/ui_src/src/ui/FlowerSurface.interfaceDensity.fixture';

declare global {
  interface Window {
    navigationSnapshot: DesktopWelcomeSnapshot;
    navigationFixture: {
      requests: string[];
      turnRequests: unknown[];
      uploads: RuntimeFlowerAttachmentPrepareRequest[];
      streams: number;
      sideStreams: number;
      sideReads: FlowerHistoryRequest[];
      sideStarts: string[];
      sideBodies: FlowerHistoryBodyRequest[];
      growSide: (extent: number) => void;
      refreshFacts: () => void;
      invalidateSide: () => void;
      completeSide: () => void;
      cancellations: number;
      prematureRequests: number;
      goalReads: number;
      goalRequests: FlowerGoalInput[];
      holdGoalReads: boolean;
      releaseGoalRead: (fail?: boolean) => void;
      publishGoal: (text: string, live?: boolean) => void;
      releaseRuntime: () => void;
      releaseBaseline: () => void;
      releaseFirstPage: () => void;
      invalidatePeerSummary: () => void;
      invalidateReading: () => void;
      publishRecoveredReply: () => void;
      disconnectStream: () => void;
      refreshHealth: () => void;
      publishHTML: (text: string, generating: boolean) => void;
      fileHTML?: string;
      fileImages?: Map<string, { mime_type: string; bytes: Uint8Array }>;
      historyRequests: FlowerHistoryRequest[];
      growSentReply: () => void;
      publish: (patch: Partial<DesktopWelcomeSnapshot>) => void;
      dispose: () => void;
    };
  }
}

let snapshot = window.navigationSnapshot;
let receive: ((value: DesktopWelcomeSnapshot) => void) | undefined;
const streamListeners = new Set<(event: RuntimeFlowerStreamEvent) => void>();
const receiveStream = (event: RuntimeFlowerStreamEvent) => { for (const listener of streamListeners) listener(event); };
let sideStreamID = '';
let sideReadFailures = 0;
let sideView: FlowerRuntimeCurrentView;
let sideText = '';
const sideEncoder = new TextEncoder();
const sideID = 'side-reading';
const sideSummary = () => ({ ...thread, thread_id: sideID, title: 'Side conversation', persistent_side_threads: undefined, run_status: sideView.activity === 'active' ? 'running' : 'success',
  turn_id: 'child-turn', run_id: 'child-run', active_run_id: sideView.activity === 'active' ? 'child-run' : '', run_progress: undefined });
function emitStream(stream: string, message: object) {
  for (const frame of flowerLiveWireFixture({ schema_version: 3, ...message }, crypto.randomUUID()))
    receiveStream({ stream_id: stream, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
}
let receiveStreamID = '';
let aiReady = false;
const goalMode = new URLSearchParams(location.search).has('goal');
const modelPickerMode = new URLSearchParams(location.search).has('model-picker');
let modelPreference: string | undefined;
const progressiveMode = new URLSearchParams(location.search).has('progressive');
const delayedFirstPage = new URLSearchParams(location.search).has('delayed-first-page');
const settledHistory = new URLSearchParams(location.search).has('settled-history');
const densityMode = new URLSearchParams(location.search).has('density');
const activeTail = new URLSearchParams(location.search).has('active-tail');
const sendLatest = new URLSearchParams(location.search).has('send-latest');
const summaryIsolation = new URLSearchParams(location.search).has('summary-isolation');
let invalidPeerSummary = false;
let unavailableReadings = 0;
const unavailableReading = () => ({ ok: false, failureKind: 'response', error: { status: 503, code: 'flower_history_rebuilding', message: 'Reading observation is unavailable' } } as const);
let readingInterest: FlowerHistoryRequest = {};
let goal: FlowerGoal = { version: 1, text: 'Confirm the release and preserve every requirement.', actor: 'user', status: 'active' };
let releaseGoalRead: ((fail: boolean) => void) | undefined;
const unavailable = () => ({ ok: false as const, error: { code: 'AI_SERVICE_UNAVAILABLE', status: 503,
  message: 'AI service is unavailable', data: { readiness: { state: 'inspecting', retryable: false, safe_to_retry: false } } } });
const fixture = window.navigationFixture = {
  turnRequests: [] as unknown[], uploads: [] as RuntimeFlowerAttachmentPrepareRequest[],
  requests: [] as string[], streams: 0, cancellations: 0, prematureRequests: 0, dispose: () => {},
  sideStreams: 0, sideReads: [] as FlowerHistoryRequest[], sideStarts: [] as string[],
  sideBodies: [] as FlowerHistoryBodyRequest[],
  growSide(extent: number) {
    const base = sideView.view_version;
    const id = 'child-answer';
    const identity = { turn_id: 'child-turn', run_id: 'child-run' };
    const first = !sideText;
    const preview = 'Side reply in progress.\n\n' + '索引示例。'.repeat(32) + '说明:';
    const line = '中文检索与增量显示🌸 '.repeat(10) + '\n\n';
    if (first) sideText = preview;
    const remaining = Math.max(0, extent - sideEncoder.encode(sideText).length);
    sideText += line.repeat(Math.ceil(remaining / sideEncoder.encode(line).length));
    sideText += '\n\n| 内容 | 读取进度 |\n|---|---|\n| 子对话 | Live ' + extent + ' |\n\n';
    const body = { field: 'content', source_id: id, run_id: identity.run_id, preview_bytes: sideEncoder.encode(preview).length, bytes: sideEncoder.encode(sideText).length };
    const item = { id, ...identity, kind: 'assistant' as const, ordinal: 2, live: true, text: preview, body };
    sideView = { ...sideView, view_version: base + 1, items: sideView.items?.map(row => row.id === id ? item : row) };
    emitStream(sideStreamID, { kind: 'thread.batch', thread_id: sideID, reading_revision: fixture.sideReads.at(-1)?.reading_revision,
      update: { thread_id: sideID, ...identity, base_version: base, view_version: base + 1,
        facts: { activity: 'active', queue_count: 0, run_progress: sideView.run_progress },
        items: [first ? { kind: 'replace', item_id: id, item } : { kind: 'body', item_id: id, body }] } });
  },
  refreshFacts() {
    emitStream(receiveStreamID, { kind: 'summary.batch', observer_id: readingInterest.observer_id, summaries: [peerSummary(), liveSummary(thread)] });
    emitStream(sideStreamID, { kind: 'summary.batch', observer_id: fixture.sideReads.at(-1)?.observer_id, summaries: [liveSummary(sideSummary())] });
  },
  invalidateSide() {
    sideReadFailures = 2;
    const notice = { kind: 'thread.batch', thread_id: sideID, reading_revision: fixture.sideReads.at(-1)?.reading_revision, history_invalidated: { thread_id: sideID } };
    emitStream(sideStreamID, notice);
    emitStream(sideStreamID, notice);
  },
  completeSide() {
    const base = sideView.view_version;
    sideView = { ...sideView, view_version: base + 1, activity: 'idle', last_outcome: 'completed', run_progress: undefined,
      items: sideView.items?.map(row => row.kind === 'assistant' ? { ...row, body: undefined, text: sideText + 'Final side response.', live: false } : row) };
    emitStream(sideStreamID, { kind: 'thread.batch', thread_id: sideID, reading_revision: fixture.sideReads.at(-1)?.reading_revision,
      update: { thread_id: sideID, turn_id: 'child-turn', run_id: 'child-run', base_version: base, view_version: base + 1,
        reading_changed: true, reading_leaf: 'media-' + sideView.view_version, facts: { activity: 'idle', last_outcome: 'completed', queue_count: 0 } } });
  },
  historyRequests: [] as FlowerHistoryRequest[],
  growSentReply() {
    current = { ...current, view_version: current.view_version + 1,
      items: [...current.items ?? [], { id: 'sent-growth', ordinal: 333, kind: 'assistant', turn_id: 'sent-turn', run_id: 'sent-run', text: 'Further live output.\n\n'.repeat(20), live: true }] };
    const next = selectReadingWindow(readingInterest);
    for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'thread.batch', thread_id: thread.thread_id,
      reading_revision: readingInterest.reading_revision, current: next, window: next.window }, 'send-' + current.view_version))
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
  },
  goalReads: 0, goalRequests: [] as FlowerGoalInput[], holdGoalReads: false,
  releaseGoalRead(fail = false) { releaseGoalRead?.(fail); releaseGoalRead = undefined; },
  publishGoal(text: string, live = true) {
    goal = { version: goal.version + 1, text, status: 'active', actor: 'model' };
    thread.goal = goal;
    current = { ...current, view_version: current.view_version + 1, goal };
    if (live) for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'thread.batch', thread_id: thread.thread_id, current }, 'goal-' + current.view_version))
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
  },
  releaseFirstPage() {
    const summaries = summaryIsolation ? [peerSummary(), liveSummary(thread)] : [thread];
    const observer = summaryIsolation ? { observer_id: `observer-${fixture.streams}` } : sendLatest ? { observer_id: 'desktop-send-observer' } : {};
    for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'ready', baseline_complete: !progressiveMode, summaries, ...observer }, 'navigation-ready'))
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
  },
  invalidatePeerSummary() {
    invalidPeerSummary = true;
    for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'summary.batch', summaries: [peerSummary(), thread] }, 'peer-update'))
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
  },
  invalidateReading() {
    unavailableReadings = 2;
    for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'thread.batch', thread_id: thread.thread_id,
      reading_revision: readingInterest.reading_revision, history_invalidated: { thread_id: thread.thread_id } }, 'local-invalidation'))
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
  },
  publishRecoveredReply() {
    const base = current.view_version;
    const sent = current.items!.find(item => item.id === 'sent-reply')!;
    const text = ' Live after local recovery.';
    current = { ...current, view_version: base + 1, items: current.items!.map(item => item === sent ? { ...item, text: sent.text + text } : item) };
    const update = { thread_id: thread.thread_id, turn_id: current.turn_id, run_id: current.run_id, base_version: base, view_version: current.view_version,
      facts: { activity: 'active', queue_count: 0, run_progress: current.run_progress },
      items: [{ kind: 'append', item_id: sent.id, append: { offset_bytes: new TextEncoder().encode(sent.text).length, text } }] };
    for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'thread.batch', thread_id: thread.thread_id,
      reading_revision: readingInterest.reading_revision, update }, 'recovered-reading'))
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
  },
  disconnectStream() { receiveStream?.({ stream_id: receiveStreamID, kind: 'end' }); },
  releaseBaseline() {
    for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'summary.batch', baseline_complete: true, summaries: [{ ...thread, thread_id: 'older-thread', title: 'Older conversation' }] }, 'navigation-complete'))
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: ' + frame.data + '\n\n') });
  },
  releaseRuntime() {
    aiReady = true;
    fixture.publish({ environments: snapshot.environments.map(entry => ({ ...entry,
      ...(entry.runtime_service ? { runtime_service: { ...entry.runtime_service, ai_readiness: { state: 'ready' as const } } } : {}),
    })) });
  },
  publishHTML(text: string, generating: boolean) {
    const previous = current;
    const previousText = previous.items?.find(item => item.id === 'density-reading')?.text ?? '';
    current = { ...current, view_version: current.view_version + 1, activity: generating ? 'active' : 'idle',
      turn_id: 'navigation-turn', run_id: 'navigation-run', run_progress: generating ? { phase: 'streaming' } : null,
      items: current.items?.map(item => item.id === 'density-reading' ? { ...item, text, live: generating } : item) };
    const content = generating && previous.activity === 'active' && text.startsWith(previousText)
      ? { update: { thread_id: thread.thread_id, turn_id: 'navigation-turn', run_id: 'navigation-run',
        base_version: previous.view_version, view_version: current.view_version,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } },
        items: [{ kind: 'append', item_id: 'density-reading', append: { offset_bytes: new TextEncoder().encode(previousText).length, text: text.slice(previousText.length) } }] } }
      : { current: mediaReadingView(current) };
    for (const frame of flowerLiveWireFixture({ schema_version: 3, kind: 'thread.batch', thread_id: thread.thread_id, ...content }, 'html-'+current.view_version)) {
      receiveStream?.({ stream_id: receiveStreamID, kind: 'chunk', chunk: new TextEncoder().encode('data: '+frame.data+'\n\n') });
    }
  },
  publish(patch: Partial<DesktopWelcomeSnapshot>) {
    snapshot = { ...snapshot, ...patch, snapshot_revision: (snapshot.snapshot_revision ?? 0) + 1 };
    receive?.(snapshot);
  },
  refreshHealth() {
    fixture.publish({ environments: snapshot.environments.map(entry => ({ ...entry,
      runtime_health: { status: 'online', source: 'local_runtime_probe', freshness: 'fresh', checked_at_unix_ms: Date.now() },
    })) });
  },
};
const thread = {
  ...(summaryIsolation ? { persistent_side_threads: 'create' } : {}),
  thread_id: 'navigation-thread', title: 'Keep this conversation', title_status: 'ready', title_generation: 1,
  model_id: 'fixture/gpt-4.1', run_status: 'idle', working_dir: '/workspace', goal: goalMode ? goal : undefined,
  created_at_unix_ms: 1, updated_at_unix_ms: 2, last_message_at_unix_ms: 2,
  read_status: { is_unread: false, snapshot: { activity_revision: 1 }, read_state: { last_seen_activity_revision: 1 } },
};
function liveSummary(row: typeof thread) {
  return row.run_status === 'running' ? { ...row, last_message_at_unix_ms: row.updated_at_unix_ms + 1 } : row;
}
function peerSummary() {
  return { ...thread, thread_id: 'peer-thread', title: 'Completed conversation', run_status: 'success', active_run_id: '',
    ...(invalidPeerSummary ? { run_progress: { phase: 'finalizing', turn_id: 'peer-turn', run_id: 'peer-run' } } : {}) };
}
const mediaMode = new URLSearchParams(location.search).has('media');
const mediaRef = `computer://browser-main/${'a'.repeat(64)}`;
const mediaHTML = '<h1>Daily brief</h1><input aria-label="Reading note"><button onclick="this.textContent=\'Updated\'">Update report</button><a href="#economy">Economy</a><a href="https://example.com/news">News source</a><a href="javascript:alert(1)">Unsupported link</a><section id="economy" style="margin-top:1200px">Economy section</section>';

let current: FlowerRuntimeCurrentView = { thread_id: thread.thread_id, view_version: 1, activity: 'idle', items: [{ id: 'navigation-input', kind: 'user', turn_id: 'navigation-turn', run_id: 'navigation-run', ordinal: 1, text: 'Inspect this workspace' }, { id: 'density-reading', kind: 'assistant', turn_id: 'navigation-turn', run_id: 'navigation-run', ordinal: 2, text: mediaMode ? `Here is the workspace preview.\n\n![Workspace](${mediaRef})\n\n\`\`\`html preview\n${mediaHTML}\n\`\`\`\n\nReady for your next step.` : INTERFACE_DENSITY_MARKDOWN }], queue: [], interactions: [] };
if (sendLatest) current = { ...current, items: Array.from({ length: 330 }, (_, index) => ({
  id: `history-${index}`, ordinal: index + 1, kind: 'assistant', turn_id: 'navigation-turn', run_id: 'navigation-run',
  text: `Historical response ${index}\n\nA paragraph for reading earlier conversation messages.`,
})) };
function publishedReading(view: FlowerRuntimeCurrentView) {
  const { window, turns, ...draft } = mediaReadingView(view);
  const metadata = Object.fromEntries((turns ?? []).map(({ turn_id, ...turn }) => [turn_id, turn]));
  return { current: draft, window: { ...window, reading_page: { ...window.reading_page, turns: metadata } } };
}
function selectReadingWindow(input: FlowerHistoryRequest): FlowerRuntimeCurrentView {
  const items = current.items ?? [];
  const anchor = input.anchor_id ? items.findIndex(item => item.id === input.anchor_id) : items.length;
  const limit = input.limit ?? 150;
  const selected = input.item_ids ? items.filter(item => input.item_ids!.includes(item.id))
    : input.direction === 'after' ? items.slice(anchor + 1, anchor + 1 + limit) : items.slice(Math.max(0, anchor - limit), anchor);
  return { ...current, items: selected, window: { first_item_id: selected[0]?.id, last_item_id: selected.at(-1)?.id,
    has_before: selected[0]?.id !== items[0]?.id, has_after: selected.at(-1)?.id !== items.at(-1)?.id } };
}
if (settledHistory) current = { ...current, last_outcome: 'completed',
  items: current.items?.map(item => item.id === 'density-reading' ? { ...item, text: `${item.text}\n\n${'Completed historical paragraph.\n\n'.repeat(60)}` } : item),
  turns: [{
  turn_id: 'navigation-turn', run_id: 'navigation-run', started_at: '2026-10-23T12:00:00Z', ended_at: '2026-10-23T12:01:00Z',
  outcome: 'completed', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000,
  intermediate_item_ids: [], final_item_ids: ['density-reading'], final_boundary_complete: true,
}] };
if (activeTail) current = { ...current, activity: 'active', turn_id: 'active-turn', run_id: 'active-run',
  run_progress: { phase: 'streaming' },
  items: [...(current.items ?? []), { id: 'active-reading', kind: 'assistant', turn_id: 'active-turn', run_id: 'active-run', ordinal: 3,
    text: 'Current response paragraph.\n\n'.repeat(40) }],
  turns: [...(current.turns ?? []), { turn_id: 'active-turn', run_id: 'active-run', started_at: '2026-10-23T12:02:00Z',
    elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, final_item_ids: [], final_boundary_complete: false }],
};
const settings: DesktopWelcomeRuntime['settings'] = {
  async load() { return { ok: false, error: 'No environment settings in this fixture.' }; },
  async save() { return { ok: false, error: 'No settings mutations in this fixture.' }; },
  cancel() {},
  async requestRuntimeFlower(request) {
    const url = new URL(request.path, 'http://fixture.invalid');
    const route = url.pathname.replace('/_redeven_proxy/api/', '');
    fixture.requests.push(`${request.method} ${route}`);
    if (route === 'fs/file' && request.method === 'GET' && url.searchParams.get('preview') === '1') {
      const path = url.searchParams.get('path') ?? '';
      const image = window.navigationFixture.fileImages?.get(path);
      if (image) return { ok: true, data: image };
      if (path === '/workspace/review.html' && window.navigationFixture.fileHTML) {
        return { ok: true, data: { mime_type: 'text/plain; charset=utf-8', bytes: new TextEncoder().encode(window.navigationFixture.fileHTML) } };
      }
    }
    if (route === 'settings') return { ok: true, data: {
      ai: { current_model_id: 'fixture/gpt-4.1', permission_type: 'approval_required', computer_use_enabled: new URLSearchParams(location.search).has('computer-use'),
        providers: [{ id: 'fixture', name: 'Fixture', type: 'openai_compatible', base_url: 'https://fixture.invalid',
          models: [{ model_name: 'gpt-4.1', context_window: 128000, max_output_tokens: 4096, input_modalities: ['text'] }] }] },
      ai_secrets: { provider_api_key_set: { fixture: true } },
    } };
    if (route.startsWith('ai/') && !aiReady) { fixture.prematureRequests++; return unavailable(); }
    if (route === 'ai/models' && modelPickerMode) return { ok: true, data: modelDirectoryWireFixture({ ai: { current_model_id: 'gateway/short' } }, { models: [
      { id: 'gateway/short', label: 'Gateway / Sol', provider_name: 'Gateway', provider_type: 'openai', model_name: 'short', display_name: 'Sol' },
      { id: 'cc-switch/short', label: 'CC-Switch / Sol', provider_name: 'CC-Switch', provider_type: 'openai_compatible', model_name: 'short', state: 'unavailable', reason: 'provider_disabled' },
      { id: 'deepseek/deepseek-flash', label: 'DeepSeek / DeepSeek V4.1 Flash 1214', provider_name: 'DeepSeek', provider_type: 'deepseek', model_name: 'deepseek-flash', display_name: 'DeepSeek V4.1 Flash 1214',
        reasoning_capability: { kind: 'effort', supported_levels: ['high'], default_level: 'high', disable_supported: true } },
    ] }) };
    if (route === 'ai/models') return { ok: true, data: modelDirectoryWireFixture({ ai: { current_model_id: 'fixture/gpt-4.1' } }, { models: [
      { id: 'fixture/gpt-4.1', label: 'OpenAI / gpt-4.1', provider_name: 'OpenAI', provider_type: 'openai' },
      { id: 'anthropic/claude-sonnet-4.5', label: 'Anthropic / claude-sonnet-4.5', provider_name: 'Anthropic', provider_type: 'anthropic' },
      { id: 'gateway/claude-sonnet-4.5', label: 'Team Gateway / claude-sonnet-4.5', provider_name: 'Team Gateway', provider_type: 'openai_compatible' },
    ] }) };
    if (route === 'ai/conversation_preferences') {
      if (request.method === 'PATCH') modelPreference = (request.body as { model_id?: string }).model_id ?? modelPreference;
      return { ok: true, data: { revision: modelPreference ? 1 : 0, model_id: modelPreference, reasoning_by_model: {} } };
    }
    if (route === 'ai/threads') return { ok: true, data: { threads: [thread] } };
    const sidePath = 'ai/threads/navigation-thread/side';
    if (summaryIsolation && route === sidePath) return { ok: true, data: { threads: sideView ? [sideSummary()] : [] } };
    if (summaryIsolation && route === sidePath + '/start') {
      const input = request.body as { client_request_id: string; question: string };
      fixture.sideStarts.push(input.client_request_id);
      const key = await sideFirstMessageKey(input.client_request_id);
      sideView = { thread_id: sideID, turn_id: 'child-turn', run_id: 'child-run', view_version: 1, activity: 'active', run_progress: { phase: 'streaming' }, queue: [], interactions: [],
        items: [{ id: 'user:' + key, ordinal: 1, kind: 'user', turn_id: 'child-turn', run_id: 'child-run', text: input.question },
          { id: 'child-answer', ordinal: 2, kind: 'assistant', turn_id: 'child-turn', run_id: 'child-run', text: 'Side reply in progress.', live: true }] };
      return { ok: true, data: { parent_id: thread.thread_id, child_id: sideID, first_turn_ack: { client_request_id: input.client_request_id, kind: 'start', turn_id: 'child-turn', run_id: 'child-run' } } };
    }
    if (summaryIsolation && route === sidePath + '/' + sideID + '/history-body') {
      const input = request.body as FlowerHistoryBodyRequest;
      if (!request.read_id || input.item_id !== 'child-answer' || input.run_id !== 'child-run' || input.source_id !== input.item_id) throw new Error('Unexpected private body request');
      fixture.sideBodies.push(input);
      if (fixture.sideBodies.length === 1) return unavailableReading();
      const bytes = sideEncoder.encode(sideText);
      let end = Math.min(input.offset_bytes + 16384, input.through_bytes);
      while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
      const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(input.offset_bytes, end));
      return { ok: true, data: { ...input, thread_id: sideID, bytes: bytes.length, text } };
    }
    if (summaryIsolation && route === sidePath + '/' + sideID + '/history') {
      fixture.sideReads.push(request.body as FlowerHistoryRequest);
      if (sideReadFailures > 0) { sideReadFailures--; return unavailableReading(); }
      return { ok: true, data: { thread: sideSummary(), ...publishedReading(sideView) } };
    }
    if (summaryIsolation && route === sidePath + '/' + sideID + '/read') return { ok: true, data: { read_status: thread.read_status } };
    if (route === 'ai/storage-generation') return { ok: true, data: { storage_generation: 'a'.repeat(32) } };
    if (summaryIsolation && route === 'ai/threads/peer-thread/history' && invalidPeerSummary) return unavailableReading();
    if (summaryIsolation && route === 'ai/threads/peer-thread/history') return { ok: true, data: {
      thread: peerSummary(), ...publishedReading({ thread_id: 'peer-thread', view_version: 1, activity: 'idle', last_outcome: 'completed',
        items: [{ id: 'peer-answer', ordinal: 1, kind: 'assistant', turn_id: 'peer-turn', run_id: 'peer-run', text: 'The peer has completed.' }], queue: [], interactions: [] }),
    } };
    if (summaryIsolation && route === 'ai/threads/peer-thread/history-release') return { ok: true, data: {} };
    if (summaryIsolation && route === 'ai/threads/peer-thread/read') return { ok: true, data: { read_status: thread.read_status } };
    if (route === 'ai/thread-goal' && goalMode) {
      const input = request.body as FlowerGoalInput;
      fixture.goalRequests.push(input);
      const conflict = input.expected_version !== goal.version;
      if (!conflict) {
        goal = { version: goal.version + 1, ...(input.operation !== 'delete' ? { text: input.text } : {}), status: input.operation === 'delete' ? 'absent' : 'active', actor: 'user' };
        thread.goal = goal;
        current = { ...current, view_version: current.view_version + 1, goal };
      }
      return { ok: true, data: { client_request_id: input.client_request_id, thread_id: thread.thread_id, goal, current, conflict } };
    }
    if (route === `ai/threads/${thread.thread_id}` || route === `ai/threads/${thread.thread_id}/history`) {
      if ((mediaMode || densityMode) && (request.body as FlowerHistoryRequest | undefined)?.reading_tail) {
        return { ok: true, data: { thread, current: mediaReadingView(current) } };
      }
      if (sendLatest || summaryIsolation) {
        const input = request.body as FlowerHistoryRequest ?? {};
        fixture.historyRequests.push(input);
        if (input.observer_id && unavailableReadings > 0) {
          unavailableReadings--;
          return unavailableReading();
        }
        if (input.observer_id) readingInterest = input;
        if (summaryIsolation) {
          const view = publishedReading(current);
          if (input.committed_only) view.current.view_version = 0;
          return { ok: true, data: { thread, ...view } };
        }
        return { ok: true, data: { thread, current: selectReadingWindow(input) } };
      }
      fixture.goalReads++;
      if (fixture.holdGoalReads) {
        const failed = await new Promise<boolean>(resolve => { releaseGoalRead = resolve; });
        if (failed) return { ok: false, error: { code: 'fixture_read_failed', message: 'Goal confirmation is unavailable.' } };
      }
      return { ok: true, data: { thread, current: { ...current, ...(goalMode ? { goal } : {}) } } };
    }
    if (route === `ai/threads/${thread.thread_id}/read`) {
      const body = request.body as { snapshot: { activity_revision: number } };
      thread.read_status = { is_unread: false, snapshot: body.snapshot,
        read_state: { last_seen_activity_revision: body.snapshot.activity_revision } };
      return { ok: true, data: { read_status: thread.read_status } };
    }
    if (route === `ai/threads/${thread.thread_id}/computer-media/browser-main/${'a'.repeat(64)}`) {
      const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 440;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#e1ebe7'; context.fillRect(0, 0, 960, 440);
      context.fillStyle = '#294f40'; context.font = '40px sans-serif'; context.fillText('Your workspace, ready.', 60, 200);
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'));
      return { ok: true, data: { mime_type: 'image/png', bytes: new Uint8Array(await blob.arrayBuffer()) } };
    }
    if (route === 'fs/path_context') return { ok: true, data: { home_path_abs: '/workspace', agent_home_path_abs: '/workspace/.redeven', default_root_id: 'home', roots: [{ id: 'home', label: 'Home', path_abs: '/workspace' }] } };
    if (route === 'ai/attachments/capabilities') return { ok: true, data: { model_id: url.searchParams.get('model_id'), revision: '1', enabled: true,
      supports_long_text: true, max_count: 10, max_item_bytes: 1000000, max_turn_bytes: 5000000, media_types: [] } };
    if (route === 'ai/upload-staging-scopes') return { ok: true, stagingCapability: 'fixture-capability', data: {
      staging_scope_id: 'scope-1', target_id: (request.body as { target_id: string }).target_id, expires_at_unix_ms: Date.now() + 60000 } };
    if (route === 'ai/turns' || (sendLatest || summaryIsolation) && route === `ai/threads/${thread.thread_id}/turns`) {
      fixture.turnRequests.push(request.body);
      if (summaryIsolation) {
        const input = request.body as { client_request_id: string; input: { text: string } };
        Object.assign(thread, { run_status: 'running', active_run_id: 'sent-run', run_id: 'sent-run', turn_id: 'sent-turn',
          run_progress: { phase: 'streaming', turn_id: 'sent-turn', run_id: 'sent-run' } });
        current = { ...current, view_version: current.view_version + 1, last_outcome: undefined, activity: 'active',
          turn_id: 'sent-turn', run_id: 'sent-run', run_progress: { phase: 'streaming' },
          items: [...current.items ?? [],
          { id: `user:${input.client_request_id}`, ordinal: 3, kind: 'user', turn_id: 'sent-turn', run_id: 'sent-run', text: input.input.text },
          { id: 'sent-reply', ordinal: 4, kind: 'assistant', turn_id: 'sent-turn', run_id: 'sent-run', text: 'Command received.', live: true }] };
        return { ok: true, data: { client_request_id: input.client_request_id, thread_id: thread.thread_id } };
      }
      if (sendLatest) {
        const input = request.body as { client_request_id: string; input: { text: string } };
        thread.run_status = 'running';
        current = { ...current, view_version: current.view_version + 1, activity: 'active', turn_id: 'sent-turn', run_id: 'sent-run',
          run_progress: { phase: 'streaming' }, items: [...current.items ?? [],
            { id: `user:${input.client_request_id}`, ordinal: 331, kind: 'user', turn_id: 'sent-turn', run_id: 'sent-run', text: input.input.text },
            { id: 'sent-reply', ordinal: 332, kind: 'assistant', turn_id: 'sent-turn', run_id: 'sent-run', text: 'New reply after sending.\n\n'.repeat(24), live: true }] };
        return { ok: true, data: { client_request_id: input.client_request_id, thread_id: thread.thread_id } };
      }
      return { ok: false, failureKind: 'transport_unknown', error: { message: 'Delivery is still being confirmed.' } };
    }
    if ((sendLatest || summaryIsolation) && route === `ai/threads/${thread.thread_id}/history-release`) return { ok: true, data: {} };
    return { ok: false, error: { code: 'fixture_unexpected_route', message: `Unexpected fixture route: ${route}` } };
  },
  async prepareRuntimeFlowerAttachment(request) {
    fixture.uploads.push(request); return { ok: true, operation_id: request.operation_id, chunk_size_bytes: 262144 };
  },
  async writeRuntimeFlowerAttachmentChunk(request) { return { ok: true, next_offset_bytes: request.offset_bytes + request.chunk.byteLength }; },
  async commitRuntimeFlowerAttachment(request) {
    const file = fixture.uploads.find(upload => upload.operation_id === request.operation_id)!;
    return { ok: true, data: { attachment_id: 'upload-1', display_name: file.display_name, detected_media_type: file.media_type,
      size_bytes: file.size_bytes, content_sha256: file.content_sha256, logical_locator: 'attachment://v1/upload-1/notes.txt', capability_revision: '1' } };
  },
  async cancelRuntimeFlowerAttachment() { return { ok: true, cancelled: true }; },
  subscribeRuntimeFlowerAttachmentProgress() { return () => {}; },
  async startRuntimeFlowerStream(request) {
    if (summaryIsolation && request.path.includes('/side/' + sideID + '/stream')) {
      sideStreamID = request.stream_id;
      fixture.sideStreams++;
      queueMicrotask(() => emitStream(request.stream_id, { kind: 'ready', observer_id: 'side-' + fixture.sideStreams, baseline_complete: true, summaries: [sideSummary()] }));
      return { ok: true, status: 200, content_type: 'text/event-stream' };
    }
    fixture.streams++;
    receiveStreamID = request.stream_id;
    if (!aiReady) { fixture.prematureRequests++; return unavailable(); }
    if (!delayedFirstPage) queueMicrotask(() => fixture.releaseFirstPage());
    return { ok: true, status: 200, content_type: 'text/event-stream' };
  },
  cancelRuntimeFlowerStream() { fixture.cancellations++; },
  subscribeRuntimeFlowerStream(listener) { streamListeners.add(listener); return () => { streamListeners.delete(listener); }; },
};

document.documentElement.style.setProperty('--redeven-desktop-titlebar-height', '40px');
fixture.dispose = render(() => <DesktopWelcomeShell snapshot={snapshot} runtime={{ settings, launcher: {
  getSnapshot: () => { fixture.requests.push('snapshot'); return new Promise<never>(() => {}); },
  performAction: request => { fixture.requests.push(request.kind); return new Promise<never>(() => {}); },
  subscribeSnapshot(listener) { receive = listener; return () => { receive = undefined; }; },
} }} />, document.getElementById('root')!);
