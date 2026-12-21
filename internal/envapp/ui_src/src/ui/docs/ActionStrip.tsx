import { Ellipsis } from 'lucide-solid';
import { createMemo, createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { WorkspacePanel } from './WorkspacePanel';
import type { Label } from './workspace';

export type ToolAction = {
  label: Label | (() => Label);
  icon: () => JSX.Element;
  run: () => void;
  group?: boolean;
  disabled?: () => boolean;
  pressed?: () => boolean;
  expanded?: () => boolean;
};

// Keep whole controls on the strip. A single ordered list owns both the
// visible actions and the labeled overflow, including their live edit state.
export function ActionStrip(props: { tools: ToolAction[]; t: (key: Label) => string; preserveSelection?: boolean }) {
  let strip!: HTMLDivElement;
  const [width, resize] = createSignal(0);
  onMount(() => {
    const observer = new ResizeObserver(() => resize(strip.clientWidth));
    observer.observe(strip);
    resize(strip.clientWidth);
    onCleanup(() => observer.disconnect());
  });
  const count = createMemo(() => {
    let used = 0;
    for (let i = 0; i < props.tools.length; i++) {
      used += 32 + (props.tools[i].group ? 10 : 0);
      if (used + (i < props.tools.length - 1 ? 32 : 0) > width()) return i;
    }
    return props.tools.length;
  });
  const action = (item: ToolAction, close?: () => void) => {
    const label = () => props.t(typeof item.label === 'function' ? item.label() : item.label);
    return (
      <>
        <Show when={item.group && (!close || props.tools[count()] !== item)}>
          <hr />
        </Show>
        <button
          type="button"
          classList={{ 'docs-icon': !close, 'sheets-menu-toggle': !!item.expanded }}
          title={label()}
          aria-label={label()}
          disabled={item.disabled?.()}
          aria-pressed={item.pressed?.()}
          aria-expanded={item.expanded?.()}
          onMouseDown={(e) => {
            if (props.preserveSelection) e.preventDefault();
          }}
          onClick={() => {
            close?.();
            item.run();
          }}
        >
          {item.icon()}
          {close ? label() : null}
        </button>
      </>
    );
  };
  return (
    <div ref={strip} class="docs-action-strip">
      <For each={props.tools.slice(0, count())}>{(item) => action(item)}</For>
      <Show when={count() < props.tools.length}>
        <WorkspacePanel end label={props.t('sheetNextTools')} class="docs-icon docs-overflow" trigger={<Ellipsis />}>
          {(close) => <For each={props.tools.slice(count())}>{(item) => action(item, close)}</For>}
        </WorkspacePanel>
      </Show>
    </div>
  );
}
