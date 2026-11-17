import { Show, createEffect, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import './automation-change-value.css';

/** Keep comparisons scannable without hiding values clipped by a narrow panel. */
export function AutomationChangeValue(props: {
  text: string;
  fullTextLabel: string;
  excerpt?: JSX.Element;
  fullContent?: JSX.Element;
  previewId?: string;
  abbreviated?: boolean;
}) {
  let preview: HTMLDivElement | undefined;
  const [overflows, setOverflows] = createSignal(false);
  const [expanded, setExpanded] = createSignal(false);
  const measure = () => {
    if (preview?.isConnected) setOverflows(preview.scrollHeight > preview.clientHeight + 1);
  };
  onMount(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(preview!);
    onCleanup(() => observer.disconnect());
  });
  createEffect(() => {
    // Text can change without changing the clamped element's dimensions.
    void props.text;
    queueMicrotask(measure);
  });
  return <div class="automation-change-value">
    <div ref={preview} id={props.previewId} class="automation-change-preview">{props.excerpt ?? props.text}</div>
    <Show when={props.abbreviated || overflows() || expanded()}>
      <details onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary>{props.fullTextLabel}</summary>
        <pre>{props.fullContent ?? props.text}</pre>
      </details>
    </Show>
  </div>;
}
