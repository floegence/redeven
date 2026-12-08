import { createSignal, onCleanup, onMount } from 'solid-js';
import { createThreadRailResize } from './threadRailResize';

const preference = 'redeven.flower.sideConversationWidth';
const minimum = 300;
const maximum = 760;
const parentMinimum = 440;

export function FlowerSideResizeHandle(props: {label: string}) {
  let handle!: HTMLDivElement;
  const [width, setWidth] = createSignal(minimum);
  const [limit, setLimit] = createSignal(maximum);
  const apply = (value: number) => handle.parentElement!.style.setProperty('--flower-side-preference', `${value}px`);
  const gesture = createThreadRailResize({
    width: () => Math.round(handle.parentElement!.getBoundingClientRect().width),
    minWidth: minimum, maxWidth: limit, fromRight: true, setWidth: apply,
    save(value) { try { localStorage.setItem(preference, String(value)); } catch { /* Keep the current layout. */ } },
  });
  onMount(() => {
    const pane = handle.parentElement!, host = pane.parentElement!;
    try {
      const saved = Number(localStorage.getItem(preference));
      if (Number.isFinite(saved) && saved >= minimum) apply(Math.min(saved, maximum));
    } catch { /* Use the responsive default. */ }
    const measure = () => {
      setWidth(Math.round(pane.getBoundingClientRect().width));
      setLimit(Math.max(minimum, Math.min(maximum, Math.floor(host.clientWidth - parentMinimum))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane); observer.observe(host);
    onCleanup(() => { observer.disconnect(); gesture.stop(); });
  });
  return <div ref={handle} class="flower-side-resize" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={props.label} aria-valuemin={minimum} aria-valuemax={limit()} aria-valuenow={width()}
    onPointerDown={gesture.start} onKeyDown={event => {
      const delta = {ArrowLeft: 16, ArrowRight: -16, Home: -maximum, End: maximum}[event.key];
      if (delta === undefined) return;
      event.preventDefault(); gesture.nudge(delta);
    }} />;
}
