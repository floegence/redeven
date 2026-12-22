import { For, createEffect, createMemo, createSignal, createUniqueId, onCleanup, onMount, type Component } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import {
  SurfaceFloatingLayer,
  ContextMenuActionIcon,
  useContextMenuActions,
  handleMenuKeyboardNavigation,
  type MenuDismissReason,
} from '@floegence/floe-webapp-core/ui';
import { redevenDividerRoleClass, redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { FloatingContextSubmenu, type FloatingSubmenuItem } from './FloatingContextSubmenu';

export const FLOATING_CONTEXT_MENU_WIDTH_PX = 180;

const FLOATING_CONTEXT_MENU_VERTICAL_PADDING_PX = 16;
const FLOATING_CONTEXT_MENU_ACTION_HEIGHT_PX = 30;
const FLOATING_CONTEXT_MENU_SEPARATOR_HEIGHT_PX = 9;
const FLOATING_CONTEXT_MENU_BOUNDARY_MARGIN_PX = 8;
const FLOATING_CONTEXT_MENU_MAX_HEIGHT_PX = 512;

type FloatingContextMenuActionItem = Readonly<{
  id: string;
  contextActionId?: string;
  shortcut?: string;
  kind: 'action';
  label: string;
  icon: Component<{ class?: string }>;
  onSelect: () => void;
  disabled?: boolean;
  disabledReason?: string;
  destructive?: boolean;
}>;

type FloatingContextMenuSeparatorItem = Readonly<{
  id: string;
  kind: 'separator';
}>;

export type FloatingContextMenuItem = FloatingContextMenuActionItem | FloatingContextMenuSeparatorItem | FloatingSubmenuItem;
export type FloatingContextMenuDismissReason = MenuDismissReason
  | 'outside-pointer'
  | 'outside-focus'
  | 'viewport-change'
  | 'window-blur';

export interface FloatingContextMenuProps {
  id?: string;
  x: number;
  y: number;
  ariaLabel: string;
  focusAnchor?: HTMLElement | null;
  /** Shell navigation menus share the viewport with global launchers. */
  portalScope?: 'surface' | 'viewport';
  /** A toggle button shares the menu's pointer and focus boundary. */
  toggleAnchor?: HTMLElement | null;
  boundarySize?: Readonly<{ width: number; height: number }>;
  width?: number;
  focusDisabledItems?: boolean;
  /** Pointer menus can take focus without preselecting a command. */
  focusContainer?: boolean;
  restoreFocusOnEscape?: boolean;
  restoreFocusOnTab?: boolean;
  zIndex?: number;
  contextMenuKind?: string;
  items: readonly FloatingContextMenuItem[];
  menuRef?: (el: HTMLDivElement | null) => void;
  onDismiss: (reason: FloatingContextMenuDismissReason) => void;
}

function isActionItem(item: FloatingContextMenuItem): item is FloatingContextMenuActionItem {
  return item.kind === 'action';
}

export function estimateFloatingContextMenuHeight(actionCount: number, separatorCount = 0): number {
  return FLOATING_CONTEXT_MENU_VERTICAL_PADDING_PX
    + Math.max(1, actionCount) * FLOATING_CONTEXT_MENU_ACTION_HEIGHT_PX
    + Math.max(0, separatorCount) * FLOATING_CONTEXT_MENU_SEPARATOR_HEIGHT_PX;
}

function eventOccursWithin(event: Event, element: HTMLElement | null): boolean {
  if (!element) return false;
  if (event.composedPath().includes(element)) return true;
  return event.target instanceof Node && element.contains(event.target);
}

export const FloatingContextMenu: Component<FloatingContextMenuProps> = (props) => {
  const sharedActions = useContextMenuActions()?.claim()?.actions ?? [];
  const menuItems = createMemo<readonly FloatingContextMenuItem[]>(() => {
    const existing = new Set(props.items.map(item => item.kind === 'action' && item.contextActionId ? item.contextActionId : item.id === 'ask-flower' ? 'assistant.ask.flower' : item.id));
    return [...sharedActions.filter(action => !existing.has(action.id)).map(action => ({
      id: action.id, kind: 'action' as const, label: action.label, disabled: action.disabled,
      icon: (iconProps: { class?: string }) => <ContextMenuActionIcon icon={action.icon} class={iconProps.class} />, onSelect: () => { props.onDismiss('outside-pointer'); action.onSelect(); },
    })), ...props.items.map(item => {
      if (item.kind !== 'action') return item;
      const sharedID = item.contextActionId ?? (item.id === 'ask-flower' ? 'assistant.ask.flower' : item.id);
      return sharedActions.some(action => action.id === sharedID && action.disabled) ? { ...item, disabled: true } : item;
    })];
  });
  let menuEl: HTMLDivElement | null = null;
  let dismissalRequested = false;
  let lastFocusedItemId: string | null = null;
  let lastFocusedItemIndex = 0;
  const disabledDescriptionPrefix = createUniqueId();
  // floe's floating-presence contract: start in `entering`, then settle to
  // `open` on the next frame so the enter transition actually runs. Dismissal
  // unmounts the layer, so there is no exit state to hold.
  const [presence, setPresence] = createSignal<'entering' | 'open'>('entering');
  const itemsById = createMemo(() => new Map(menuItems().map((item) => [item.id, item])));

  const dismiss = (reason: FloatingContextMenuDismissReason) => {
    if (dismissalRequested) return;
    dismissalRequested = true;
    const focusAnchor = props.focusAnchor;
    const restoreFocus = reason === 'tab'
      || reason === 'shift-tab'
      || (reason === 'escape' && props.restoreFocusOnEscape);
    props.onDismiss(reason);
    if (restoreFocus && focusAnchor?.isConnected) {
      focusAnchor.focus({ preventScroll: true });
    }
  };

  onMount(() => {
    // Two frames: one to paint the `entering` geometry, one to promote it.
    const enterFrame = requestAnimationFrame(() => {
      requestAnimationFrame(() => setPresence('open'));
    });
    onCleanup(() => cancelAnimationFrame(enterFrame));
    let focusDismissalArmed = false;
    let viewportDismissalArmed = false;
    const frame = requestAnimationFrame(() => {
      const selector = props.focusDisabledItems
        ? '[role="menuitem"]:not([disabled])'
        : '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])';
      if (menuEl && !menuEl.contains(document.activeElement)) {
        const initial = props.focusContainer ? menuEl : menuEl.querySelector<HTMLElement>(selector);
        initial?.focus({ preventScroll: true });
      }
      focusDismissalArmed = true;
      viewportDismissalArmed = true;
    });
    const onPointerDown = (event: PointerEvent) => {
      if (!eventOccursWithin(event, menuEl) && !eventOccursWithin(event, props.toggleAnchor ?? null)) {
        dismiss('outside-pointer');
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (focusDismissalArmed && !eventOccursWithin(event, menuEl) && !eventOccursWithin(event, props.toggleAnchor ?? null)) {
        dismiss('outside-focus');
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !eventOccursWithin(event, menuEl)) dismiss('escape');
    };
    const onScroll = (event: Event) => {
      if (viewportDismissalArmed && !eventOccursWithin(event, menuEl)) dismiss('viewport-change');
    };
    const onResize = () => {
      if (viewportDismissalArmed) dismiss('viewport-change');
    };
    const onWindowBlur = () => dismiss('window-blur');

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onWindowBlur);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onWindowBlur);
    });
  });

  onCleanup(() => props.menuRef?.(null));

  createEffect(() => {
    const focusTopology = menuItems().map((item) => (
      item.kind !== 'separator'
        ? `${item.id}:${Boolean(item.disabled || item.disabledReason)}:${Boolean(props.focusDisabledItems)}`
        : `${item.id}:separator`
    )).join('|');
    if (!focusTopology || !lastFocusedItemId) return;
    queueMicrotask(() => {
      if (!menuEl?.isConnected || !lastFocusedItemId) return;
      const active = document.activeElement;
      const focusableItems = Array.from(menuEl.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not([disabled])',
      ));
      if (active instanceof HTMLButtonElement && focusableItems.includes(active)) return;
      if (active !== document.body && !menuEl.contains(active)) return;

      const sameItem = focusableItems.find(
        (item) => item.dataset.floatingMenuItemId === lastFocusedItemId,
      );
      const nextItem = sameItem ?? focusableItems.find((item) => {
        const itemIndex = menuItems().findIndex(
          (candidate) => candidate.id === item.dataset.floatingMenuItemId,
        );
        return itemIndex >= lastFocusedItemIndex;
      }) ?? focusableItems.at(-1);
      nextItem?.focus({ preventScroll: true });
    });
  });

  return (
    <SurfaceFloatingLayer
      id={props.id}
      owner={props.focusAnchor}
      portalScope={props.portalScope}
      layerRef={(element) => {
        menuEl = element;
        props.menuRef?.(element);
      }}
      position={{ x: props.x, y: props.y }}
      estimatedSize={{
        width: props.width ?? FLOATING_CONTEXT_MENU_WIDTH_PX,
        height: FLOATING_CONTEXT_MENU_VERTICAL_PADDING_PX
          + Math.max(1, menuItems().filter((item) => item.kind !== 'separator').length)
            * FLOATING_CONTEXT_MENU_ACTION_HEIGHT_PX
          + menuItems().filter((item) => item.kind === 'separator').length
            * FLOATING_CONTEXT_MENU_SEPARATOR_HEIGHT_PX,
      }}
      role="menu"
      tabIndex={props.focusContainer ? -1 : undefined}
      aria-label={props.ariaLabel}
      data-context-menu-kind={props.contextMenuKind}
      style={{
        'z-index': props.zIndex,
        width: props.width ? `${props.width}px` : undefined,
        'max-width': `${Math.max(
          0,
          (props.boundarySize?.width || document.documentElement.clientWidth || window.innerWidth)
            - FLOATING_CONTEXT_MENU_BOUNDARY_MARGIN_PX * 2,
        )}px`,
        'max-height': `${Math.min(
          FLOATING_CONTEXT_MENU_MAX_HEIGHT_PX,
          Math.max(
            0,
            (props.boundarySize?.height || document.documentElement.clientHeight || window.innerHeight)
              - FLOATING_CONTEXT_MENU_BOUNDARY_MARGIN_PX * 2,
          ),
        )}px`,
      }}
      // The floating surface uses the same frame, elevation and enter motion as
      // floe's own menus, so a context menu and a dropdown read as one control.
      class={cn(
        'min-w-[180px] overflow-y-auto p-1',
        'border border-[var(--floe-line)] rounded-panel shadow-[var(--floe-elevation-float)]',
        'floe-floating-presence floe-floating-menu',
        redevenSurfaceRoleClass('overlay'),
      )}
      data-floating-presence={presence()}
      onContextMenu={(event) => event.preventDefault()}
      onFocusIn={(event) => {
        const item = (event.target as Element | null)?.closest<HTMLElement>('[data-floating-menu-item-id]');
        if (!item?.dataset.floatingMenuItemId) return;
        lastFocusedItemId = item.dataset.floatingMenuItemId;
        lastFocusedItemIndex = Math.max(0, menuItems().findIndex((candidate) => candidate.id === lastFocusedItemId));
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented) return;
        handleMenuKeyboardNavigation(event, {
          includeAriaDisabledItems: props.focusDisabledItems,
          onActivate: (item) => item.click(),
          onDismiss: dismiss,
          preventDefaultOnTab: props.restoreFocusOnTab,
        });
      }}
    >
      <For each={menuItems().map((item) => item.id)}>
        {(itemId, index) => {
          const item = () => itemsById().get(itemId)!;
          if (item().kind === 'submenu') {
            return <FloatingContextSubmenu item={item() as FloatingSubmenuItem} onDismiss={dismiss} preventDefaultOnTab={props.restoreFocusOnTab} />;
          }
          if (!isActionItem(item())) {
            return <div role="separator" aria-orientation="horizontal" class={cn('my-1 h-px border-0 bg-[var(--floe-line-quiet)]', redevenDividerRoleClass('strong'))} />;
          }

          const actionItem = () => item() as FloatingContextMenuActionItem;
          const Icon = actionItem().icon;
          const itemDisabled = () => Boolean(actionItem().disabled || actionItem().disabledReason);
          const focusableDisabled = () => Boolean(props.focusDisabledItems && itemDisabled());
          const disabledDescriptionID = () => actionItem().disabledReason
            ? `${disabledDescriptionPrefix}-disabled-${index()}`
            : undefined;
          const itemClass = () => actionItem().destructive
            ? 'w-full flex items-center gap-2 px-2 py-1.5 text-xs cursor-pointer rounded-sm transition-colors duration-[var(--floe-duration-fast)] ease-[var(--floe-ease-out)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:bg-destructive/10 focus-visible:text-destructive'
            : 'w-full flex items-center gap-2 px-2 py-1.5 text-xs cursor-pointer rounded-sm transition-colors duration-[var(--floe-duration-fast)] ease-[var(--floe-ease-out)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 hover:bg-[var(--floe-state-hover)] hover:text-[var(--floe-ink)] focus-visible:bg-[var(--floe-state-hover)] focus-visible:text-[var(--floe-ink)]';
          return (
            <button
              type="button"
              role="menuitem"
              class={itemClass()}
              disabled={itemDisabled() && !focusableDisabled()}
              aria-disabled={focusableDisabled() ? 'true' : undefined}
              aria-describedby={disabledDescriptionID()}
              title={actionItem().disabledReason || (props.width ? actionItem().label : undefined)}
              data-floating-menu-item-id={itemId}
              data-context-action-id={actionItem().contextActionId ?? (itemId === 'ask-flower' ? 'assistant.ask.flower' : itemId)}
              onClick={() => {
                if (!itemDisabled()) actionItem().onSelect();
              }}
            >
              <Icon class="w-3.5 h-3.5 shrink-0 text-[var(--floe-ink-quiet)]" />
              <span class={props.width ? 'min-w-0 flex-1 truncate text-left' : 'flex-1 text-left'}>{actionItem().label}</span>
              {actionItem().shortcut && <kbd aria-hidden="true" class="shrink-0 font-sans text-[var(--floe-ink-soft)]">{actionItem().shortcut}</kbd>}
              {actionItem().disabledReason ? (
                <span id={disabledDescriptionID()} class="sr-only">{actionItem().disabledReason}</span>
              ) : null}
            </button>
          );
        }}
      </For>
    </SurfaceFloatingLayer>
  );
};
