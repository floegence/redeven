import { FloeProvider } from '@floegence/floe-webapp-core';
import { fetchServerSentEvents } from '@floegence/floe-webapp-boot';
import { createSignal, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { FlowerSurface } from '../../src/FlowerSurface';
import { buildFlowerMessageEditHTTPBody } from '../../src/flowerTurnAdmission';
import { createFlowerComposerDraftCoordinator } from '../../src/composer/createFlowerComposerDraftCoordinator';
import { createRuntimeFlowerSurfaceAdapter } from '../../src/runtimeFlowerSurfaceAdapter';
import { LongThreadWindows } from '../performance/LongThreadWindows';
import { streamingFixture } from '../streamingFixture';
import '../../src/styles/flower.css';

const id = new URLSearchParams(location.search).get('thread')!;
const readStatus = { is_unread: false, snapshot: { activity_revision: 1 }, read_state: { last_seen_activity_revision: 1 } };
const liveReadState = new URLSearchParams(location.search).has('live-read-state');
async function api(op: string, threadID = id, body?: unknown, signal?: AbortSignal) {
  const response = await fetch('/fixture?op=' + op + '&id=' + encodeURIComponent(threadID), {
    method: body ? 'POST' : 'GET', signal,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const failure = response.headers.get('content-type')?.includes('application/json')
      ? await response.json() : { error: await response.text() };
    throw Object.assign(new Error(failure.error), { status: response.status, code: failure.error_code });
  }
  const value = await response.json();
  // The product HTTP boundary adds viewer-owned read metadata after Service.
  if (!liveReadState && value?.thread) value.thread = { ...value.thread, read_status: readStatus };
  if (!liveReadState && value?.threads) value.threads = value.threads.map((thread: object) => ({ ...thread, read_status: readStatus }));
  return value;
}
const defaults = streamingFixture().adapter;
const unavailable = async (): Promise<never> => { throw new Error('Outside qualification scope'); };
const adapter = createRuntimeFlowerSurfaceAdapter({
  runtime: defaults.runtime,
  canMutate: new URLSearchParams(location.search).has('cpu'),
  mapperOptions: { runtimeID: 'fixture', runtimeKind: 'env_local', sourceLabel: 'Isolated runtime', targetLabels: [] },
  loadSettings: defaults.loadSettings, saveDefaultPermission: defaults.saveDefaultPermission,
  saveModelProfile: defaults.saveModelProfile, persistDefaultModel: defaults.persistDefaultModel,
  resolveHandler: defaults.resolveHandler,
  transport: {
    listThreads: () => api('list'),
    ...(!new URLSearchParams(location.search).has('history') ? { connectLiveStream: async function* ({ signal }: { signal: AbortSignal }) {
      yield* fetchServerSentEvents('/live', { signal });
    }
    } : {}),
    loadThread: (threadID, signal) => api('detail', threadID, undefined, signal),
    reading: {
      reviewStop: (id, signal) => api('reading_stop_scope', id, {}, signal),
      page: (id, input, signal) => api('reading_page', id, input, signal),
      locate: (id, key, signal) => api('reading_locate', id, key, signal),
      details: (id, input, signal) => api('reading_details', id, input, signal),
    },
    ...(new URLSearchParams(location.search).has('cpu') || new URLSearchParams(location.search).has('window') ? {
      loadHistory: (threadID: string, input: unknown, signal: AbortSignal) => api('history', threadID, input, signal),
      loadHistoryPage: (threadID: string, input: unknown, signal: AbortSignal) => api('history_page', threadID, input, signal),
      loadHistoryItem: (threadID: string, itemID: string, signal: AbortSignal) => api('history_item', threadID, { item_id: itemID }, signal),
      loadHistoryBody: (threadID: string, input: unknown, signal: AbortSignal) => api('history_body', threadID, input, signal),
      releaseHistory: async (threadID: string, input: unknown) => { await api('history_release', threadID, input); },
    } : {}),
    loadActivityValue: (threadID, input, signal) => api('activity_value', threadID, input, signal),
    loadActivityField: (threadID, input, signal) => api('activity_field', threadID, input, signal),
    loadActivityStructure: (threadID, input, signal) => api('activity_structure', threadID, input, signal),
    readParentEvents: (threadID, query, signal) => api('parent_events', threadID, query, signal),
    ...(new URLSearchParams(location.search).has('edit-reads') ? {
      prepareMessageEdit: (threadID: string, signal?: AbortSignal) => api('message_edit', threadID, undefined, signal),
      editLastMessage: (threadID, input) => api('message_edit', threadID, buildFlowerMessageEditHTTPBody(input)),
    } : {}),
    forkThread: unavailable,

    loadSubagentDetail: (parentID, childID, input, signal) => api('subagent_detail', childID, input ? { ...input, parent: parentID } : undefined, signal),
    markThreadRead: (threadID, input) => liveReadState ? api('read', threadID, input) : Promise.resolve({ read_status: readStatus }),
    patchThread: unavailable, submitApproval: unavailable,
  },
  launchTurn: unavailable, retryThread: unavailable, stopThread: new URLSearchParams(location.search).has('cpu') ? (threadID, input) => api('cancel', threadID, input) : unavailable, submitInput: unavailable,
});
const loadThread = adapter.loadThread;
const qualified = { ...adapter, loadThread: async (threadID: string, signal: AbortSignal) => { try { return await loadThread(threadID, signal); } catch (error) { console.error('qualification detail:', String(error)); throw error; } } };
let disposeSurface: (() => void) | undefined;
let releaseDrafts: (() => void) | undefined;
function mountSurface(threadID = id) {
  disposeSurface?.();
  releaseDrafts?.();
  const [notice, setNotice] = createSignal('');
  const [visible, setVisible] = createSignal(true);
  const draftCoordinator = createFlowerComposerDraftCoordinator();
  releaseDrafts = () => draftCoordinator.dispose();
  Object.assign(window, { flowerQualification: {
    setVisible,
    reset: mountSurface,
    dispose: () => { disposeSurface?.(); disposeSurface = undefined; releaseDrafts?.(); releaseDrafts = undefined; },
  } });
  document.getElementById('root')!.style.height = '100vh';
  disposeSurface = render(() => <FloeProvider>
    <Show when={notice()}><div role="status">{notice()}</div></Show>
    <Show when={visible()}><FlowerSurface adapter={qualified} notify={message => setNotice(message.message)}
      draftCoordinator={draftCoordinator}
      focusThreadRequest={{ request_id: 'qualification', thread_id: threadID }} /></Show>
    <Show when={new URLSearchParams(location.search).has('long-thread')}><LongThreadWindows /></Show>
  </FloeProvider>, document.getElementById('root')!);
}
mountSurface();
