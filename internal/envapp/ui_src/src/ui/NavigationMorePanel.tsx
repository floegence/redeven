import { For, Show, createEffect, createMemo, createSignal, onCleanup, untrack, type Component } from 'solid-js';
import { Button, SurfaceAnchoredLayer, createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { WorkbenchDockPopoverSurface, type WorkbenchDockEntry } from '@floegence/floe-webapp-core/workbench';
import { PinIcon } from './icons/PinIcon';
import { useI18n } from './i18n';
import { ENV_APP_FLOATING_LAYER } from './utils/envAppLayers';
import './activity-more-panel.css';

export type NavigationMoreEntry = Readonly<{
  id: string;
  label: string;
  icon: Component<{ class?: string; active?: boolean }>;
  beginDrag?: WorkbenchDockEntry['beginDrag'];
}>;

/** Product destinations and preferences; Floe owns viewport placement and presence. */
export function NavigationMorePanel(props: {
  open: boolean;
  trigger: HTMLButtonElement | null;
  entries: readonly NavigationMoreEntry[];
  activeID: string;
  placement?: 'activity' | 'workbench';
  onEmpty?: (id: string) => void;
  onClose: () => void;
  onOpen: (id: string, trigger: HTMLButtonElement) => void;
  onPin: (id: string) => void;
  onDragCancel?: (id: string) => void;
  focusID?: string;
}) {
  const i18n = useI18n();
  const [panel, setPanel] = createSignal<HTMLDivElement>();
  const [retainedEntries, setRetainedEntries] = createSignal<readonly NavigationMoreEntry[]>([]);
  createEffect(() => {
    const next = props.entries;
    const current = untrack(retainedEntries);
    // Retain only retiring rows until their shared presence transition completes.
    const retained = [...next];
    current.forEach((entry, index) => {
      if (!next.some(item => item.id === entry.id)) retained.splice(Math.min(index, retained.length), 0, entry);
    });
    setRetainedEntries(retained);
  });
  const presence = createFloatingPresence({
    open: () => props.open,
    element: panel,
  });
  createEffect(() => {
    if (props.open && props.entries.length === 0) props.onClose();
  });
  const close = (restoreFocus = false) => {
    props.onClose();
    if (restoreFocus) props.trigger?.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (!props.open) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && !panel()?.contains(target) && !props.trigger?.contains(target)) close();
    };
    const blur = () => close();
    const visibility = () => {
      if (document.hidden) close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    onCleanup(() => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
    });
  });
  createEffect(() => {
    const element = panel();
    if (!props.open || !element) return;
    let canceled = false;
    // SurfaceAnchoredLayer positions before its next animation frame.
    const frame = requestAnimationFrame(() => {
      if (!canceled && props.open)
        (
          [...element.querySelectorAll<HTMLButtonElement>('[data-activity-more-open]')].find(button => button.dataset.activityMoreOpen === props.focusID) ??
          element.querySelector<HTMLButtonElement>('[aria-current="page"]') ??
          element.querySelector<HTMLButtonElement>('[data-activity-more-open]')
        )?.focus({ preventScroll: true });
    });
    onCleanup(() => {
      canceled = true;
      cancelAnimationFrame(frame);
    });
  });
  const pinLabel = () =>
    i18n.t(props.placement === 'workbench' ? 'uiCopy.app.pinToWorkbenchDock' : 'uiCopy.app.pinToActivityBar');
  const pin = (id: string) => {
    const index = props.entries.findIndex((entry) => entry.id === id);
    props.onPin(id);
    queueMicrotask(() => {
      if (!props.entries.length) {
        close();
        props.onEmpty?.(id);
        return;
      }
      const rows = [...(panel()?.querySelectorAll<HTMLButtonElement>('[data-activity-more-open]') ?? [])].filter(
        (button) => !button.closest('[inert]'),
      );
      rows[Math.min(index, rows.length - 1)]?.focus({ preventScroll: true });
    });
  };
  const content = () => (
    <div
      id={`redeven-${props.placement ?? 'activity'}-more`}
      ref={setPanel}
      role="dialog"
      aria-label={i18n.t('shell.mobileTools.more')}
      class={`activity-more-panel rounded-2xl p-2 text-popover-foreground ${props.placement === 'workbench' ? '' : 'border bg-popover shadow-2xl'}`}
      data-floating-presence={presence.state()}
      inert={!props.open}
      aria-hidden={!props.open || undefined}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close(true);
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-activity-more-open]'),
        ].filter((button) => !button.closest('[inert]'));
        if (!controls.length) return;
        const index = controls.findIndex((control) => control.parentElement?.contains(document.activeElement));
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? controls.length - 1
              : (index + (event.key === 'ArrowUp' ? -1 : 1) + controls.length) % controls.length;
        event.preventDefault();
        controls[next]?.focus({ preventScroll: true });
      }}
    >
      <h2 class="px-2 pb-2 pt-1 text-xs font-medium text-muted-foreground">{i18n.t('shell.mobileTools.more')}</h2>
      <For each={retainedEntries().map(entry => entry.id)}>
        {(id) => {
          // A row retains its last record through the reactive disposal boundary.
          const entry = createMemo<NavigationMoreEntry>(previous => retainedEntries().find(item => item.id === id) ?? previous!,
            untrack(() => retainedEntries().find(item => item.id === id)!));
          return <NavigationMoreRow
            entry={entry()}
            visible={props.entries.some(item => item.id === id)}
            active={props.activeID === id}
            pinLabel={pinLabel()}
            onOpen={button => {
              close(panel()?.contains(document.activeElement));
              props.onOpen(id, button);
            }}
            onPin={() => pin(id)}
            onPointerDown={event => entry().beginDrag?.(event, {
              onStart: () => close(),
              onEnd: result => {
                if (!result.dropped && !['window_blur', 'document_hidden', 'lost_pointer_capture'].includes(result.reason))
                  props.onDragCancel?.(id);
              },
            })}
            onExited={() => setRetainedEntries(items => items.filter(item => item.id !== id))}
          />;
        }}
      </For>
    </div>
  );
  return (
    <Show when={presence.mounted()}>
      <Show
        when={props.placement === 'workbench' && props.trigger}
        fallback={
          <SurfaceAnchoredLayer
            anchor={props.trigger ?? undefined}
            portalScope="viewport"
            placement="right"
            gap={12}
            onAnchorDisconnect={() => close()}
            class="activity-more-anchor"
            style={{
              width: '264px',
              'z-index': ENV_APP_FLOATING_LAYER.pluginPanel,
            }}
          >
            {content()}
          </SurfaceAnchoredLayer>
        }
      >
        {(owner) => (
          <WorkbenchDockPopoverSurface
            owner={owner()}
            gap={12}
            estimatedSize={{ width: 264, height: 240 }}
            onOwnerDisconnect={() => close()}
            class="navigation-more-workbench rounded-2xl shadow-2xl"
            style={{ width: '264px' }}
          >
            {content()}
          </WorkbenchDockPopoverSurface>
        )}
      </Show>
    </Show>
  );
}

function NavigationMoreRow(props: {
  entry: NavigationMoreEntry;
  visible: boolean;
  active: boolean;
  pinLabel: string;
  onOpen: (button: HTMLButtonElement) => void;
  onPin: () => void;
  onPointerDown: (event: PointerEvent) => void;
  onExited: () => void;
}) {
  const [element, setElement] = createSignal<HTMLDivElement>();
  const presence = createFloatingPresence({
    open: () => props.visible,
    element,
  });
  createEffect(() => {
    if (!props.visible && !presence.mounted()) props.onExited();
  });
  return (
    <div
      ref={setElement}
      class="navigation-more-row-motion"
      data-floating-presence={presence.state()}
      inert={!props.visible}
      aria-hidden={!props.visible || undefined}
    >
      <div class="min-h-0 overflow-hidden">
        <div class="activity-more-row flex items-center gap-1 rounded-lg" data-active={props.active}>
          <button
            type="button"
            data-activity-more-open={props.entry.id}
            aria-current={props.active ? 'page' : undefined}
            class="activity-more-open flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 text-left text-sm outline-none focus-visible:bg-[var(--floe-state-hover)]"
            classList={{ 'cursor-grab': Boolean(props.entry.beginDrag) }}
            style={{ 'touch-action': props.entry.beginDrag ? 'none' : undefined }}
            onPointerDown={props.onPointerDown}
            onDragStart={event => event.preventDefault()}
            onClick={(event) => props.onOpen(event.currentTarget)}
          >
            <props.entry.icon class="h-5 w-5 shrink-0" active={props.active} />
            <span class="truncate">{props.entry.label}</span>
          </button>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            class="mr-1 h-8 w-8 shrink-0 text-muted-foreground"
            aria-label={`${props.entry.label}: ${props.pinLabel}`}
            title={props.pinLabel}
            onClick={props.onPin}
          >
            <PinIcon class="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
