import { createContext, createEffect, createSignal, onCleanup, useContext, type JSX } from 'solid-js';
import { FlowerThreadWave } from './FlowerThreadWave';

export function createHistoryLoadingScope(readingPage: () => boolean) {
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
  return { visible, read: (viewport: HTMLElement, direction: Edge['direction']) => setEdge(previous =>
    previous?.viewport === viewport && previous.direction === direction ? previous : { viewport, direction }),
  finish: () => setEdge(undefined), retain: () => {
    setCount(value => value + 1);
    onCleanup(() => setCount(value => value - 1));
  } };
}

export const HistoryLoadingContext = createContext<() => void>();

export function HistoryReadPending(props: { children?: JSX.Element }) {
  const retain = useContext(HistoryLoadingContext);
  if (!retain) return props.children;
  retain();
  return null;
}

export function FlowerHistoryLoading(props: { label: string; child?: boolean }) {
  return <div class="flower-history-loading-notice flower-chat-notice" classList={{ 'flower-thread-loading': !props.child, 'flower-subagent-detail-loading': props.child }} role="status" aria-live="polite" aria-label={props.label}>
    <FlowerThreadWave /><span>{props.label}</span>
  </div>;
}
