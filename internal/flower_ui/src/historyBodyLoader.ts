import { withFlowerReadDeadline } from './requestDeadline';
import { historyReadRetryDelay, recoverableHistoryRead } from './historyReadRecovery';
import { type ActivityReadQueue, createActivityReadQueue, type ActivityReadPriority } from './activityReadQueue';

export const HISTORY_BODY_CONCURRENCY = 2;
export const HISTORY_BODY_VIEWPORT_MARGIN_PX = 160;

type BodyRead = {
  identity: object | string;
  signal: AbortSignal;
  read: (signal: AbortSignal) => Promise<void | boolean | 'source_changed'>;
  state: 'queued' | 'loading' | 'waiting' | 'failed';
  failures: number;
  priority: ActivityReadPriority;
  queuedAt: number;
  recoverable: boolean;
  timer?: ReturnType<typeof setTimeout>;
  cancel: () => void;
  releaseOwners: () => void;
  controller: AbortController;
};

// One surface owns the queue. Visible text and explicit tool disclosures share
// two physical read slots. Cancellation releases UI ownership immediately while
// a transport which ignores abort keeps its slot until its promise settles.
export function createHistoryBodyLoader(timeoutMessage: () => string, changed: () => void = () => undefined, queue: ActivityReadQueue = createActivityReadQueue()) {
  const reads = new Map<string, BodyRead>();
  let active = 0;
  let sequence = 0;
  let dispatches = 0;
  const priorities = { background: 0, visible: 1, interactive: 2 };
  const remove = (key: string, entry: BodyRead, cancel = true) => {
    entry.releaseOwners();
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    entry.timer = undefined;
    if (cancel) entry.controller.abort();
    if (reads.get(key) === entry) { reads.delete(key); changed(); }
  };
  const pump = () => {
    const queued = [...reads].filter(([, entry]) => entry.state === 'queued').sort(([, a], [, b]) =>
      (priorities[b.priority] + Math.floor((dispatches - b.queuedAt) / 8)) - (priorities[a.priority] + Math.floor((dispatches - a.queuedAt) / 8)));
    for (const [key, entry] of queued) {
      if (active >= HISTORY_BODY_CONCURRENCY) break;
      if (entry.state !== 'queued') continue;
      if (entry.signal.aborted) { remove(key, entry); continue; }
      active++; dispatches++; entry.state = 'loading'; changed();
      void withFlowerReadDeadline(signal => queue.run('body:' + ++sequence, signal, entry.read, entry.priority), timeoutMessage(), entry.signal, 0).then(
        more => {
          entry.failures = 0;
          if (more === 'source_changed' && !entry.signal.aborted && reads.get(key) === entry) {
            // A confirmed sealed source waits for its canonical observation.
            // Byte notifications for the retired identity cannot poll it.
            entry.state = 'waiting';
          } else if (more && !entry.signal.aborted && reads.get(key) === entry) {
            // A chunk yields its slot to queued visible items. New extent
            // notifications coalesce into the same read owner.
            entry.state = 'queued'; entry.queuedAt = dispatches; reads.delete(key); reads.set(key, entry);
          } else remove(key, entry, false);
        },
        error => {
          if (entry.signal.aborted) remove(key, entry);
          else if (reads.get(key) === entry) {
            entry.recoverable = recoverableHistoryRead(error);
            const delay = historyReadRetryDelay(entry.failures++);
            if (entry.recoverable) {
              entry.state = 'waiting';
              entry.timer = setTimeout(() => {
                entry.timer = undefined;
                if (reads.get(key) !== entry || entry.signal.aborted) return;
                entry.state = 'queued';
                reads.delete(key); reads.set(key, entry);
                changed(); pump();
              }, delay);
            } else entry.state = 'failed';
            changed();
          }
        },
      ).finally(() => { active--; pump(); });
    }
  };
  return {
    resume() {
      for (const entry of reads.values()) {
        if (entry.state !== 'failed' || !entry.recoverable || entry.signal.aborted) continue;
        entry.failures = 0; entry.state = 'queued';
      }
      changed(); pump();
    },
    retry(key: string) {
      const entry = reads.get(key);
      if (!entry || entry.state !== 'failed' || entry.signal.aborted) return;
      entry.failures = 0; entry.state = 'queued';
      changed(); pump();
    },
    dispose() { for (const [key, entry] of reads) remove(key, entry); },
    state(key: string): 'loading' | 'failed' | undefined {
      const state = reads.get(key)?.state;
      return state === 'queued' || state === 'waiting' ? 'loading' : state;
    },
    request(key: string, identity: object | string, signal: AbortSignal | readonly AbortSignal[], read: BodyRead['read'], priority: ActivityReadPriority = 'visible') {
      const signals: readonly AbortSignal[] = Array.isArray(signal) ? signal : [signal as AbortSignal];
      if (signals.some(value => value.aborted)) return;
      const previous = reads.get(key);
      if (previous?.identity === identity) {
        if (priorities[priority] > priorities[previous.priority]) previous.priority = priority;
        return;
      }
      if (previous) remove(key, previous);
      const controller = new AbortController();
      // Completed reads detach from their long-lived parents immediately.
      // Native composite signals retain dependencies until collection; a
      // streaming body can complete thousands of reads before leaving view.
      const owners = [...new Set(signals)];
      const entry: BodyRead = { identity, signal: controller.signal, controller, read, priority, queuedAt: dispatches, state: 'queued', failures: 0, recoverable: false,
        cancel: () => { remove(key, entry); pump(); },
        releaseOwners: () => { for (const owner of owners) owner.removeEventListener('abort', entry.cancel); },
      };
      reads.set(key, entry);
      for (const owner of owners) owner.addEventListener('abort', entry.cancel, { once: true });
      changed(); pump();
    },
  };
}

// Share one observer per scroll viewport, rather than a scroll handler or layout
// scan for every message. Offscreen bodies never enter the download queue.
export function createHistoryBodyVisibility(margin = HISTORY_BODY_VIEWPORT_MARGIN_PX) {
  const roots = new Map<Element, { observer: IntersectionObserver; callbacks: Map<Element, (visible: boolean) => void> }>();
  return {
    observe(element: Element, root: Element, callback: (visible: boolean) => void) {
      let owner = roots.get(root);
      if (!owner) {
        const callbacks = new Map<Element, (visible: boolean) => void>();
        const observer = new IntersectionObserver(entries => {
          for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
        }, { root, rootMargin: `${margin}px 0px` });
        owner = { observer, callbacks }; roots.set(root, owner);
      }
      owner.callbacks.set(element, callback); owner.observer.observe(element);
      return () => {
        owner.callbacks.delete(element); owner.observer.unobserve(element);
        if (!owner.callbacks.size) { owner.observer.disconnect(); roots.delete(root); }
      };
    },
  };
}
