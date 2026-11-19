import { createContext, createEffect, createSignal, onCleanup, useContext, type JSX } from 'solid-js';
import { FlowerThreadWave } from './FlowerThreadWave';

export function createHistoryLoadingScope(readingPage: () => boolean, preview: () => { viewport?: HTMLElement | null; after: boolean } | undefined) {
  const [count, setCount] = createSignal(0);
  const [visible, setVisible] = createSignal(false);
  createEffect(() => {
    const background = count() === 0 && readingPage() ? preview() : undefined;
    setVisible(false);
    if (!count() && !readingPage()) return;
    let timer: ReturnType<typeof setTimeout>;
    const evaluate = () => {
      clearTimeout(timer);
      if (background) {
        const { viewport, after } = background;
        if (!viewport || (after ? viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop : viewport.scrollTop) > 2) {
          setVisible(false);
          return;
        }
      }
      timer = setTimeout(() => setVisible(true), background ? 350 : 150);
    };
    evaluate();
    background?.viewport?.addEventListener('scroll', evaluate, { passive: true });
    onCleanup(() => { clearTimeout(timer); background?.viewport?.removeEventListener('scroll', evaluate); });
  });
  return { visible, retain: () => {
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
