import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentView, FlowerThreadSnapshot, FlowerThreadView } from './contracts/flowerSurfaceContracts';
import { createLiveTransport } from './liveTransport';
import { applyFlowerRuntimeCurrentView } from './runtimeCurrentView';
import type { SideConversationAdapter } from './sideConversation';
import { createThreadCache, type ThreadObservation } from './threadCache';

export type SideDetail = Pick<FlowerThreadView, 'thread'> & {current: Pick<FlowerRuntimeCurrentView, 'activity' | 'turn_id' | 'run_id' | 'thread_id'>};

// One mounted side transcript owns one observer, with its own root reading
// slot. Closing the stream releases that slot without cancelling a turn.
export function observeSideConversation(api: SideConversationAdapter, parent: string, child: string,
  publish: (view: SideDetail) => void, failed: (error: unknown) => void): () => void {
  const connect = api.connect;
  if (!connect) { failed(new Error('Side conversation observation is unavailable.')); return () => {}; }
  const live = createLiveTransport<FlowerLiveStreamEnvelope>();
  let cache = createThreadCache().select(child);
  let observer: ThreadObservation | undefined;
  let attempt: AbortSignal;
  let current: SideDetail['current'] | undefined;
  const show = () => {
    const thread = cache.views.get(child)?.thread;
    if (current && thread) publish({current, thread});
  };
  const receive = (thread: FlowerThreadSnapshot, next: FlowerRuntimeCurrentView, detail: boolean) => {
    const candidate = {thread, version: next.view_version};
    const options = {current: next, observation: observer};
    const result = detail ? cache.receiveView(candidate, options) : cache.receiveCurrent(candidate, options);
    cache = result.cache;
    if (result.runtimeState !== 'stale') current = next;
    show();
  };
  return live.start({
    connect({signal}) { attempt = signal; return connect(parent, child, signal); },
    isReady: frame => frame.kind === 'ready',
    onBoundary() { observer = undefined; cache = cache.invalidateRuntimeVersions(); },
    onTerminalError: failed,
    async onCurrent(frame, epoch) {
      if (frame.thread_id && frame.thread_id !== child || frame.current && frame.current.thread_id !== child
        || frame.update && frame.update.thread_id !== child || frame.summaries?.some(row => row.thread_id !== child)
        || frame.subagent_current || frame.subagent_update) throw Object.assign(new Error('Unexpected side conversation observation.'), {status: 409});
      if (frame.kind === 'ready') {
        if (!frame.observer_id || observer) throw new Error('Missing or repeated side observer.');
        const signal = attempt;
        observer = {observerID: frame.observer_id, epoch, revision: 1, slot:'root'};
        const view = await api.open(parent, child, {observer_id: observer.observerID, reading_revision: observer.revision}, signal);
        if (signal.aborted || epoch !== live.connectionEpoch()) return;
        receive(view.thread, view.current, true);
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
        const result = cache.receiveUpdate(frame.update, {observation: observer});
        cache = result.cache;
        if (result.accepted && result.observation) { current = result.observation; show(); }
      }
    },
  });
}
