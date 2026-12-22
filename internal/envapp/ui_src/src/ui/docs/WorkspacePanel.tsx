import { createSignal, onMount, Show, type JSX } from 'solid-js';
import { Popover } from '@floegence/floe-webapp-core/ui';
// Keep toolbar panels in the shell's overlay boundary, including in an embedded board.
export function WorkspacePanel(props: {
  label: string;
  title?: string;
  panelClass?: string;
  end?: boolean;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  shortcut?: string;
  trigger: JSX.Element;
  class: string;
  children: (close: () => void) => JSX.Element;
}) {
  // Keep the content mounted for Floe's exit animation. Reopen with a fresh
  // draft even if the previous panel has not finished fading out yet.
  const [session, start] = createSignal(0);
  let trigger!: HTMLButtonElement;
  let showing = false;
  return (
    <Popover
      onOpenChange={(visible) => {
        showing = visible;
        props.onOpenChange?.(visible);
        if (visible) start((n) => n + 1);
      }}
      placement={props.end ? 'bottom-end' : 'bottom-start'}
      ariaLabel={props.label}
      class={props.panelClass ?? 'docs-command-panel'}
      trigger={(binding) => (
        <button
          type="button"
          ref={trigger}
          class={props.class}
          {...binding}
          aria-keyshortcuts={props.shortcut}
          disabled={props.disabled}
          aria-label={props.label}
          title={props.title ?? props.label}
        >
          {props.trigger}
        </button>
      )}
    >
      {(close) => {
        return (
          <Show keyed when={session()}>
            {(id) => {
              const dismiss = () => {
                // Async actions can replace the trigger or outlive this opening.
                if (!showing || session() !== id) return;
                close();
                if (trigger.isConnected) trigger.focus({ preventScroll: true });
              };
              return <PanelBody close={dismiss}>{props.children(dismiss)}</PanelBody>;
            }}
          </Show>
        );
      }}
    </Popover>
  );
}
function PanelBody(props: { close: () => void; children: JSX.Element }) {
  let panel!: HTMLDivElement;
  const controls = () => Array.from(panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled'));
  onMount(() =>
    queueMicrotask(() => {
      if (panel.isConnected)
        (panel.querySelector<HTMLElement>('[data-initial-focus]') ?? controls()[0])?.focus({ preventScroll: true });
    }),
  );
  return (
    <div
      ref={panel}
      onKeyDown={(e) => {
        if (e.isComposing) return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          props.close();
          return;
        }
        if (
          !e.defaultPrevented &&
          e.target instanceof HTMLButtonElement &&
          ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
        ) {
          const buttons = controls().filter((b) => b instanceof HTMLButtonElement);
          const n = buttons.length;
          if (!n) return;
          e.preventDefault();
          const next =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? n - 1
                : (buttons.indexOf(e.target) + n + (e.key === 'ArrowDown' ? 1 : -1)) % n;
          buttons[next]?.focus();
          return;
        }
        if (e.key !== 'Tab') return;
        const items = controls();
        if (e.target === (e.shiftKey ? items[0] : items.at(-1))) {
          e.preventDefault();
          props.close();
        }
      }}
    >
      {props.children}
    </div>
  );
}
