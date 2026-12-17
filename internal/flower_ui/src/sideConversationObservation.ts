import { batch } from 'solid-js';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentView, FlowerThreadSnapshot, FlowerThreadView } from './contracts/flowerSurfaceContracts';
import type { ReadingPage } from './flowerReadingDocument';
import { createFlowerPresentationQueue } from './flowerPresentationQueue';
import { historyTransportRead, recoverHistoryRead } from './historyReadRecovery';
import { createLiveTransport } from './liveTransport';
import { applyFlowerRuntimeCurrentView } from './runtimeCurrentView';
import type { SideConversationAdapter } from './sideConversation';
import { createThreadCache, type ThreadCache, type ThreadObservation, type ThreadReadingPublication } from './threadCache';

export type SideDetail = Pick<FlowerThreadView, 'thread' | 'current'> & {cache: ThreadCache; lifetime: AbortSignal; observation: ThreadObservation; opening: ReadingPage; leaf: string; openingActivityRevision: number};

// One mounted side transcript owns one observer, with its own root reading
// slot. Closing the stream releases that slot without cancelling a turn.
export function observeSideConversation(api: SideConversationAdapter, parent: string, child: string,
  publish: (view: SideDetail, live: boolean, reading?: ThreadReadingPublication) => void, failed: (error: unknown) => void, pending: () => void) {
  const connect = api.connect;
  if (!connect) { failed(new Error('Side conversation observation is unavailable.')); return {close() {}}; }
  const live = createLiveTransport<FlowerLiveStreamEnvelope>();
  let cache = createThreadCache().select(child);
  let observer: ThreadObservation | undefined;
  let attempt: AbortSignal;
  let current: SideDetail['current'] | undefined;
  let opening: ReadingPage | undefined, leaf = '', openingActivityRevision = 0;
  const show = (live = false, reading?: ThreadReadingPublication) => {
    const thread = cache.views.get(child)?.thread;
    if (reading?.leaf) leaf = reading.leaf;
    if (opening && current && thread && observer) publish({cache, lifetime: attempt, current, thread, observation:observer, opening, leaf, openingActivityRevision}, live, reading);
  };
  const receive = (thread: FlowerThreadSnapshot, next: FlowerRuntimeCurrentView, detail: boolean) => batch(() => {
    const page = next.window?.reading_page;
    if ((detail || page) && (!page || page.thread_id !== child || page.generation !== next.window?.reading_generation || page.leaf_id !== next.window?.leaf_id)) throw Object.assign(new Error('Invalid side reading opening.'), {status: 409});
    const candidate = {thread, version: next.view_version};
    const options = {current: next, observation: observer};
    const result = detail ? cache.receiveView(candidate, options) : cache.receiveCurrent(candidate, options);
    cache = result.cache;
    if (result.runtimeState === 'stale') { show(); return; }
    current = next;
    if (detail && page) { opening = page; openingActivityRevision = thread.read_status.snapshot.activity_revision; }
    show(!detail, result.reading);
  });
  const read = async (initial: ThreadObservation) => {
    const signal = attempt;
    let target = initial;
    const view = await recoverHistoryRead(retry => {
      if (retry) {
        target = {...target, revision: target.revision + 1};
        observer = target;
      }
      return historyTransportRead(() => api.open(parent, child, {
        reading_tail: true, observer_id: target.observerID, reading_revision: target.revision,
      }, signal), signal);
    }, signal);
    if (signal.aborted || observer !== target) return;
    if (view.thread.thread_id !== child || view.current.thread_id !== child) throw Object.assign(new Error('Invalid side conversation identity.'), {status: 409});
    receive(view.thread, view.current, true);
  };
  let requested: ThreadObservation | undefined;
  const frames = createFlowerPresentationQueue(live, (frame, epoch) => {
    if (frame.kind === 'ready') {
      if (!frame.observer_id || observer) throw new Error('Missing or repeated side observer.');
      observer = {observerID: frame.observer_id, epoch, revision: 1, slot:'root'};
      requested = observer;
      return;
    }
    if (!observer || observer.epoch !== epoch) return;
    if (frame.kind === 'summary.batch') { cache = cache.replaceSummaries(frame.summaries ?? []); show(); return; }
    if (frame.kind === 'viewer.read_state' && frame.read_status) { cache = cache.applyReadStatus(child, frame.read_status); show(); return; }
    if (frame.facts_only || frame.reading_revision !== observer.revision) return;
    if (frame.history_invalidated) {
      observer = {...observer, revision: observer.revision + 1};
      requested = observer;
      return;
    }
    if (frame.thread_id !== child) return;
    if (frame.current) {
      const next = frame.window ? {...frame.current, window:frame.window} : frame.current;
      if (cache.matchesObservedBaseline(next, observer)) return;
      const base = cache.views.get(child)?.thread;
      if (base) receive(applyFlowerRuntimeCurrentView(base, next, frame), next, false);
    } else if (frame.update) {
      const update = frame.update;
      const changed = batch(() => {
        const result = cache.receiveUpdate(update, {observation: observer});
        cache = result.cache;
        if (!result.accepted) return false;
        if (result.observation) current = result.observation;
        show(true, result.reading);
        return result.reading?.changed;
      });
      if (changed) {
        observer = {...observer, revision: observer.revision + 1};
        requested = observer;
      }
    }
  });
  const close = live.start({
    connect({signal}) { attempt = signal; return connect(parent, child, signal); },
    isReady: frame => frame.kind === 'ready',
    onBoundary() {
      frames.boundary();
      requested = observer = undefined;
      current = opening = undefined;
      cache = cache.invalidateRuntimeVersions();
      pending();
    },
    onTerminalError: failed,
    onCurrent(frame, epoch) {
      // Reject foreign frames before they can be coalesced with local growth.
      if (frame.thread_id && frame.thread_id !== child || frame.current && frame.current.thread_id !== child
        || frame.update && frame.update.thread_id !== child || frame.summaries?.some(row => row.thread_id !== child)
        || frame.history_invalidated && (frame.history_invalidated.thread_id !== child || frame.history_invalidated.parent_thread_id)
        || frame.subagent_current || frame.subagent_update) throw Object.assign(new Error('Unexpected side conversation observation.'), {status: 409});
      const barrier = frame.kind === 'ready' || Boolean(frame.update?.reading_changed || frame.history_invalidated);
      const capacity = frames.receive(frame, epoch, barrier);
      if (!barrier) return capacity;
      // Install an exact observation before consuming frames for its revision.
      return Promise.resolve(capacity).then(() => {
        if (epoch !== live.connectionEpoch() || attempt.aborted || !requested) return;
        const target = requested;
        requested = undefined;
        return read(target);
      });
    },
  });
  return { close() { frames.dispose(); close(); } };
}
