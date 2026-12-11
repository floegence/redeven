import { batch } from 'solid-js';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentView, FlowerThreadSnapshot, FlowerThreadView } from './contracts/flowerSurfaceContracts';
import type { ReadingPage } from './flowerReadingDocument';
import { createLiveTransport } from './liveTransport';
import { applyFlowerRuntimeCurrentView } from './runtimeCurrentView';
import type { SideConversationAdapter } from './sideConversation';
import { createThreadCache, type ThreadObservation } from './threadCache';

export type SideDetail = Pick<FlowerThreadView, 'thread' | 'current'> & {observation: ThreadObservation; opening: ReadingPage; leaf: string; openingActivityRevision: number};

// One mounted side transcript owns one observer, with its own root reading
// slot. Closing the stream releases that slot without cancelling a turn.
export function observeSideConversation(api: SideConversationAdapter, parent: string, child: string,
  publish: (view: SideDetail, live: boolean, page?: ReadingPage) => void, failed: (error: unknown) => void, pending: () => void) {
  const connect = api.connect;
  if (!connect) { failed(new Error('Side conversation observation is unavailable.')); return {close() {}}; }
  const live = createLiveTransport<FlowerLiveStreamEnvelope>();
  let cache = createThreadCache().select(child);
  let observer: ThreadObservation | undefined;
  let attempt: AbortSignal;
  let current: SideDetail['current'] | undefined;
  let opening: ReadingPage | undefined, leaf = '', openingActivityRevision = 0;
  const show = (live = false, page?: ReadingPage) => {
    const thread = cache.views.get(child)?.thread;
    if (opening && current && thread && observer) publish({current, thread, observation:observer, opening, leaf, openingActivityRevision}, live, page);
  };
  const receive = (thread: FlowerThreadSnapshot, next: FlowerRuntimeCurrentView, detail: boolean) => batch(() => {
    const page = next.window?.reading_page;
    if ((detail || page) && (!page || page.thread_id !== child || page.generation !== next.window?.reading_generation || page.leaf_id !== next.window?.leaf_id)) throw new Error('Invalid side reading opening.');
    const candidate = {thread, version: next.view_version};
    const options = {current: next, observation: observer};
    const result = detail ? cache.receiveView(candidate, options) : cache.receiveCurrent(candidate, options);
    cache = result.cache;
    if (result.runtimeState === 'stale') { show(); return; }
    current = next;
    if (result.runtimeState === 'accepted' && next.window?.leaf_id) leaf = next.window.leaf_id;
    if (detail && page) { opening = page; openingActivityRevision = thread.read_status.snapshot.activity_revision; }
    show(!detail, page);
  });
  let serial = Promise.resolve();
  const enqueue = (work:()=>Promise<void>) => { const next=serial.then(work); serial=next.catch(()=>{}); return next; };
  const read = async (target: ThreadObservation) => {
    const signal = attempt;
    const view = await api.open(parent, child, {reading_tail:true,observer_id:target.observerID,reading_revision:target.revision},signal);
    if (signal.aborted || observer !== target) return;
    receive(view.thread,view.current,true);
  };
  const close = live.start({
    connect({signal}) { attempt = signal; return connect(parent, child, signal); },
    isReady: frame => frame.kind === 'ready',
    onBoundary() { observer = undefined; current = undefined; opening = undefined; cache = cache.invalidateRuntimeVersions(); pending(); },
    onTerminalError: failed,
    onCurrent(frame, epoch) { return enqueue(async () => {
      if (epoch !== live.connectionEpoch()) return;
      if (frame.thread_id && frame.thread_id !== child || frame.current && frame.current.thread_id !== child
        || frame.update && frame.update.thread_id !== child || frame.summaries?.some(row => row.thread_id !== child)
        || frame.subagent_current || frame.subagent_update) throw Object.assign(new Error('Unexpected side conversation observation.'), {status: 409});
      if (frame.kind === 'ready') {
        if (!frame.observer_id || observer) throw new Error('Missing or repeated side observer.');
        observer = {observerID: frame.observer_id, epoch, revision: 1, slot:'root'};
        await read(observer);
        return;
      }
      if (!observer || observer.epoch !== epoch) return;
      if (frame.kind === 'summary.batch') { cache = cache.replaceSummaries(frame.summaries ?? []); show(); return; }
      if (frame.kind === 'viewer.read_state' && frame.read_status) { cache = cache.applyReadStatus(child, frame.read_status); show(); return; }
      if (frame.history_invalidated?.thread_id === child) throw new Error('Side history observation was invalidated.');
      if (frame.facts_only || frame.reading_revision !== observer.revision || frame.thread_id !== child) return;
      if (frame.current) {
        const next = frame.window ? {...frame.current, window:frame.window} : frame.current;
        if (cache.matchesObservedBaseline(next, observer)) return;
        const base = cache.views.get(child)?.thread;
        if (base) receive(applyFlowerRuntimeCurrentView(base, next, frame), next, false);
      } else if (frame.update) {
        const update = frame.update;
        const accepted = batch(() => {
          const result = cache.receiveUpdate(update, {observation: observer});
          cache = result.cache;
          if (!result.accepted) return false;
          if (update.reading_leaf) leaf = update.reading_leaf;
          if (result.observation) current = result.observation;
          show(true);
          return true;
        });
        if (accepted && update.reading_changed) {
          observer = {...observer, revision:observer.revision+1}; await read(observer);
        }
      }
    }); },
  });
  return {close};
}
