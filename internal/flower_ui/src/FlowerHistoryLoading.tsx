import { createContext, createEffect, createMemo, createSignal, onCleanup, useContext, type JSX } from 'solid-js';
import { FlowerThreadWave } from './FlowerThreadWave';

export function createHistoryLoadingScope(readingPage: () => boolean) {
  const [count, setCount] = createSignal(0);
  const pending = createMemo(() => readingPage() || count() > 0);
  const [visible, setVisible] = createSignal(false);
  createEffect(() => {
    if (!pending()) { setVisible(false); return; }
    const timer = setTimeout(() => setVisible(true), 150);
    onCleanup(() => clearTimeout(timer));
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
