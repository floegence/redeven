import { Show, batch, createContext, createEffect, createSignal, onCleanup, useContext, type JSX } from 'solid-js';
import type { createFlowerReadingSession } from './flowerReadingSession';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerFailureRetry } from './FlowerInlineFailure';
import { FlowerThreadWave } from './FlowerThreadWave';

type ReadFailure = { retry?: () => void; label?: string; retryLabel?: string };

export function createHistoryLoadingScope(readingPage: () => boolean) {
  // The reader that failed owns its retry. Leaving the view, changing the
  // source or recovering removes that action with the Solid owner.
  const [failures, setFailures] = createSignal<readonly ReadFailure[]>([]);
  function failure(retry?: () => void, label?: string, retryLabel?: string) {
    const entry = { retry, label, retryLabel };
    setFailures(entries => [...entries, entry]);
    onCleanup(() => setFailures(entries => entries.filter(value => value !== entry)));
  }
  function retry() {
    batch(() => { for (const entry of failures()) if (failures().includes(entry)) entry.retry?.(); });
  }
  const [count, setCount] = createSignal(0);
  const [visible, setVisible] = createSignal(false);
  type Edge = { viewport: HTMLElement; direction: 'before' | 'after' | 'gap' };
  const [edge, setEdge] = createSignal<Edge>();
  createEffect(() => {
    const background = count() ? undefined : edge();
    if (!background && !count() && !readingPage()) { setVisible(false); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const blocked = () => {
      if (!background) return true;
      const { viewport, direction } = background;
      if (direction !== 'gap') return (direction === 'after' ? viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop : viewport.scrollTop) <= 2;
      const bounds = viewport.getBoundingClientRect();
      return bounds.height > 0 && [...viewport.querySelectorAll('[data-flower-history-gap]')].some(node => {
        const rect = node.getBoundingClientRect();
        return Math.min(rect.bottom, bounds.bottom) - Math.max(rect.top, bounds.top) >= bounds.height / 2;
      });
    };
    const evaluate = () => {
      if (!blocked()) {
        clearTimeout(timer); timer = undefined;
        setVisible(false);
        return;
      }
      timer ??= setTimeout(() => { timer = undefined; setVisible(blocked()); }, background ? 350 : 150);
    };
    evaluate();
    background?.viewport?.addEventListener('scroll', evaluate, { passive: true });
    onCleanup(() => { clearTimeout(timer); background?.viewport?.removeEventListener('scroll', evaluate); });
  });
  return { failed: () => failures().length > 0, failures, failure, retry, visible, read: (viewport: HTMLElement, direction: Edge['direction']) => setEdge(previous =>
    previous?.viewport === viewport && previous.direction === direction ? previous : { viewport, direction }),
  finish: () => setEdge(undefined), retain: () => {
    setCount(value => value + 1);
    onCleanup(() => setCount(value => value - 1));
  } };
}

export const HistoryLoadingContext = createContext<ReturnType<typeof createHistoryLoadingScope>>();

export function HistoryReadFailure(props: ReadFailure & { children?: JSX.Element }) {
  const scope = useContext(HistoryLoadingContext);
  if (!scope) return props.children;
  createEffect(() => scope.failure(props.retry, props.label, props.retryLabel));
  return null;
}

export function FlowerHistoryFailure(props: { scope: ReturnType<typeof createHistoryLoadingScope>; session?: ReturnType<typeof createFlowerReadingSession>; copy: FlowerSurfaceCopy['chat'] }) {
  createEffect(() => {
    const session = props.session, owner = session?.current();
    if (!session || !owner) return;
    if (owner.failure()) props.scope.failure(() => void session.open());
    const latest = owner.latestRetry();
    if (latest) props.scope.failure(latest);
  });
  const single = () => props.scope.failures().length === 1 ? props.scope.failures()[0] : undefined;
  return <Show when={props.scope.failed()}>
    <div class="flower-history-navigation flower-chat-notice" role="alert">
      <span>{single()?.label ?? props.copy.history.failed}</span>
      <Show when={props.scope.failures().some(entry => entry.retry)}>
        <FlowerFailureRetry onClick={props.scope.retry}>{single()?.retryLabel ?? props.copy.handlerRetry}</FlowerFailureRetry>
      </Show>
    </div>
  </Show>;
}

export function HistoryReadPending(props: { children?: JSX.Element }) {
  const scope = useContext(HistoryLoadingContext);
  if (!scope) return props.children;
  scope.retain();
  return null;
}

export function FlowerHistoryLoading(props: { label: string; child?: boolean }) {
  return <div class="flower-history-loading-notice flower-chat-notice" classList={{ 'flower-thread-loading': !props.child, 'flower-subagent-detail-loading': props.child }} role="status" aria-live="polite" aria-label={props.label}>
    <FlowerThreadWave /><span>{props.label}</span>
  </div>;
}
