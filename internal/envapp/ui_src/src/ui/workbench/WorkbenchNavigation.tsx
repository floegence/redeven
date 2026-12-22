import { Show, createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import type {
  BarItemContextMenuRequest,
  WorkbenchDockCustomization,
  WorkbenchDockEntry,
} from '@floegence/floe-webapp-core/workbench';
import { ActivityBarMoreIcon } from '../icons/ActivityBarDockIcons';
import { PinIcon } from '../icons/PinIcon';
import { useI18n } from '../i18n';
import { NavigationMorePanel } from '../DeferredNavigationMorePanel';
import { setBarOrder, setBarPinned, type BarPlacement } from '../services/navigationPlacement';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { FloatingContextMenu } from '../widgets/FloatingContextMenu';

/** Floe owns Dock geometry, gestures and activation; Redeven owns placement policy. */
export function WorkbenchNavigation(props: {
  placement: BarPlacement;
  enabled: boolean;
  onChange: (value: BarPlacement) => void;
  children: (customization: WorkbenchDockCustomization) => JSX.Element;
}) {
  const i18n = useI18n();
  const [open, setOpen] = createSignal(false);
  const [focusID, setFocusID] = createSignal<string>();
  const [trigger, setTrigger] = createSignal<HTMLButtonElement | null>(null);
  const [menu, setMenu] = createSignal<{
    entry: WorkbenchDockEntry;
    request: BarItemContextMenuRequest;
  }>();
  let lastPinned: WorkbenchDockEntry | undefined;
  createEffect(() => {
    if (!props.enabled) {
      setOpen(false);
      setMenu(undefined);
    }
  });
  const localizedEntry = (entry: WorkbenchDockEntry) =>
    entry.id === 'sticky-note' ? { ...entry, label: i18n.t('shell.navigation.stickyNote') } : entry;
  const Overflow = (overflow: { entries: readonly WorkbenchDockEntry[] }) => {
    onCleanup(() => {
      setOpen(false);
      setTrigger(null);
    });
    return (
      <>
        <Show when={overflow.entries.length > 0}>
          <button
            type="button"
            ref={setTrigger}
            class="workbench-dock__item workbench-dock__action"
            data-workbench-dock-action="more"
            aria-label={i18n.t('shell.mobileTools.more')}
            aria-expanded={open()}
            aria-controls="redeven-workbench-more"
            aria-haspopup="dialog"
            onClick={() => { setFocusID(undefined); setOpen((value) => !value); }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                setOpen(true);
              } else if (event.key === 'Escape') setOpen(false);
            }}
          >
            <span class="workbench-dock__tile">
              <ActivityBarMoreIcon class="workbench-dock__icon" />
            </span>
          </button>
        </Show>
        <NavigationMorePanel
          placement="workbench"
          open={open()}
          trigger={trigger()}
          activeID=""
          focusID={focusID()}
          entries={overflow.entries.map((entry) => ({
            ...localizedEntry(entry),
            id: entry.key,
          }))}
          onClose={() => setOpen(false)}
          onDragCancel={id => {
            if (!props.enabled) return;
            setFocusID(id);
            setOpen(true);
          }}
          onOpen={(key, button) => overflow.entries.find((entry) => entry.key === key)?.activate(button)}
          onPin={(key) => {
            lastPinned = overflow.entries.find((entry) => entry.key === key);
            props.onChange(setBarPinned(props.placement, key, true));
          }}
          onEmpty={() => lastPinned?.focus()}
        />
      </>
    );
  };
  const customization: WorkbenchDockCustomization = {
    get order() {
      return props.placement.order;
    },
    get hidden() {
      return props.placement.hidden;
    },
    onOrderChange: (keys) => props.onChange(setBarOrder(props.placement, keys)),
    onContextMenu: (entry, request) => {
      if (entry.kind === 'host' || entry.id === 'apps') return;
      setOpen(false);
      setMenu({ entry: localizedEntry(entry), request });
    },
    overflow: Overflow,
  };
  return (
    <>
      {props.children(customization)}
      <Show when={menu()}>
        {(current) => (
          <FloatingContextMenu
            x={current().request.clientX}
            y={current().request.clientY}
            focusAnchor={current().request.trigger}
            ariaLabel={current().entry.label}
            contextMenuKind="workbench-builtin-pin"
            portalScope="viewport"
            zIndex={ENV_APP_FLOATING_LAYER.pluginContextMenu}
            restoreFocusOnEscape
            restoreFocusOnTab
            onDismiss={() => setMenu(undefined)}
            items={[
              {
                id: 'unpin',
                kind: 'action',
                label: i18n.t('uiCopy.app.unpinFromWorkbenchDock'),
                icon: PinIcon,
                onSelect: () => {
                  const key = current().entry.key;
                  setMenu(undefined);
                  props.onChange(setBarPinned(props.placement, key, false));
                  queueMicrotask(() => trigger()?.focus({ preventScroll: true }));
                },
              },
            ]}
          />
        )}
      </Show>
    </>
  );
}
