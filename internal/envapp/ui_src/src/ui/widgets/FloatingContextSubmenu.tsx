import { For, Show, createSignal, createUniqueId, onCleanup, type Component } from 'solid-js';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import { DIALOG_SURFACE_HOST_ATTR, focusMenuItem, handleMenuKeyboardNavigation, intersectSurfaceRects, type MenuDismissReason } from '@floegence/floe-webapp-core/ui';
import { readViewportSnapshot } from '@floegence/floe-webapp-core/viewport';
import { redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';

export interface FloatingSubmenuItem {
  kind: 'submenu';
  id: string;
  label: string;
  icon: Component<{ class?: string }>;
  disabled?: boolean;
  disabledReason?: string;
  children: readonly { id: string; label: string; icon: Component<{ class?: string }>; disabled?: boolean; disabledReason?: string; onSelect: () => void }[];
}

const rowClass = 'w-full flex items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs text-inherit hover:bg-[var(--floe-state-hover)] focus-visible:bg-[var(--floe-state-hover)] focus:outline-none disabled:opacity-40';
const iconClass = 'h-3.5 w-3.5 shrink-0 text-[var(--floe-ink-quiet)]';

export function FloatingContextSubmenu(props: { item: FloatingSubmenuItem; onDismiss: (reason: MenuDismissReason) => void; preventDefaultOnTab?: boolean }) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  let layer: HTMLDivElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelTimer = () => clearTimeout(timer);
  onCleanup(cancelTimer);
  const close = (restore = false) => {
    cancelTimer();
    if (restore) trigger.focus({ preventScroll: true });
    setOpen(false);
  };
  const show = (focus: boolean) => {
    cancelTimer();
    if (props.item.disabled) return;
    setOpen(true);
    if (!layer?.isConnected) return;
    layer.showPopover();
    const rect = trigger.getBoundingClientRect();
    const { visible, safeArea } = readViewportSnapshot(window);
    const viewport = new DOMRect(visible.left + safeArea.left, visible.top + safeArea.top,
      visible.width - safeArea.left - safeArea.right, visible.height - safeArea.top - safeArea.bottom);
    const host = trigger.closest(`[${DIALOG_SURFACE_HOST_ATTR}]`);
    const bounds = host ? intersectSurfaceRects(viewport, host.getBoundingClientRect()) : viewport;
    layer.style.maxHeight = `${Math.min(512, bounds.height - 16)}px`;
    layer.style.maxWidth = `min(22rem, ${bounds.width - 16}px)`;
    const size = layer.getBoundingClientRect();
    const x = rect.right + size.width <= bounds.right - 8 ? rect.right : rect.left - size.width;
    layer.style.left = `${Math.max(bounds.left + 8, Math.min(x, bounds.right - 8 - size.width))}px`;
    layer.style.top = `${Math.max(bounds.top + 8, Math.min(rect.top, bounds.bottom - 8 - size.height))}px`;
    if (focus) focusMenuItem(layer);
  };
  const leave = () => { cancelTimer(); timer = setTimeout(() => close(Boolean(layer?.contains(document.activeElement))), 180); };
  return <div onMouseLeave={leave} onFocusOut={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <button type="button" role="menuitem" ref={trigger} class={rowClass} classList={{ 'bg-[var(--floe-state-hover)]': open() }}
      aria-haspopup="menu" aria-expanded={open()} aria-controls={open() ? id : undefined} data-floating-menu-item-id={props.item.id}
      disabled={props.item.disabled} title={props.item.disabledReason}
      onMouseEnter={() => show(false)} onClick={() => show(true)} onKeyDown={event => {
        if (['Enter', ' ', 'ArrowRight'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); show(true); }
        else if (open()) { close(); if (event.key === 'Escape' || event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); } }
      }}>
      <props.item.icon class={iconClass} /><span class="min-w-0 flex-1 truncate">{props.item.label}</span><ChevronRight class="h-3 w-3 shrink-0" />
    </button>
    <Show when={open() && !props.item.disabled}>
      <div ref={layer} popover="manual" id={id} role="menu" aria-label={props.item.label}
        class={`fixed inset-auto m-0 w-max min-w-[min(11.25rem,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-panel border border-[var(--floe-line)] p-1 text-popover-foreground shadow-[var(--floe-elevation-float)] ${redevenSurfaceRoleClass('overlay')}`}
        onMouseEnter={cancelTimer} onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Escape' || event.key === 'ArrowLeft') { event.preventDefault(); close(true); return; }
          handleMenuKeyboardNavigation(event, { onActivate: button => button.click(), onDismiss: props.onDismiss, preventDefaultOnTab: props.preventDefaultOnTab });
        }}>
        <For each={props.item.children.map(child => child.id)}>{childId => {
          const child = () => props.item.children.find(candidate => candidate.id === childId)!;
          const Icon = child().icon;
          return <button type="button" role="menuitem" class={rowClass} title={child().disabledReason ?? child().label}
            disabled={child().disabled} aria-description={child().disabledReason}
            onMouseDown={event => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.focus({ preventScroll: true });
            }}
            onClick={() => child().onSelect()}>
            <Icon class={iconClass} /><span class="min-w-0 truncate">{child().label}</span>
          </button>;
        }}</For>
      </div>
    </Show>
  </div>;
}
