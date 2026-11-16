import { For, Show, createEffect, createSignal, onCleanup, type Component } from 'solid-js';
import { Button, SurfaceAnchoredLayer, createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { Pin } from '@floegence/floe-webapp-core/icons';
import { useI18n } from './i18n';
import type { ActivityMorePage } from './services/activityBuiltinPins';
import { ENV_APP_FLOATING_LAYER } from './utils/envAppLayers';
import './activity-more-panel.css';

export type ActivityMoreEntry = Readonly<{
  id: ActivityMorePage;
  label: string;
  icon: Component<{ class?: string; active?: boolean }>;
}>;

/** Product destinations and preferences; Floe owns viewport placement and presence. */
export function ActivityMorePanel(props: {
  open: boolean;
  trigger: HTMLButtonElement | null;
  entries: readonly ActivityMoreEntry[];
  activeID: string;
  pins: readonly ActivityMorePage[];
  onClose: () => void;
  onOpen: (page: ActivityMorePage) => void;
  onSetPinned: (page: ActivityMorePage, pinned: boolean) => void;
}) {
  const i18n = useI18n();
  const [panel, setPanel] = createSignal<HTMLDivElement>();
  const presence = createFloatingPresence({ open: () => props.open, element: panel });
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
    const visibility = () => { if (document.hidden) close(); };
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
      if (!canceled && props.open) (element.querySelector<HTMLButtonElement>('[aria-current="page"]')
        ?? element.querySelector<HTMLButtonElement>('[data-activity-more-open]'))?.focus({ preventScroll: true });
    });
    onCleanup(() => { canceled = true; cancelAnimationFrame(frame); });
  });
  const pinLabel = (pinned: boolean) => i18n.t(pinned ? 'uiCopy.plugin.unpinFromActivityBar' : 'uiCopy.plugin.pinToActivityBar');
  return <Show when={presence.mounted()}>
    <SurfaceAnchoredLayer anchor={props.trigger ?? undefined} portalScope="viewport" placement="right" gap={12}
      onAnchorDisconnect={() => close()} class="activity-more-anchor" style={{ width: '264px', 'z-index': ENV_APP_FLOATING_LAYER.pluginPanel }}>
      <div id="redeven-activity-more" ref={setPanel} role="dialog" aria-label={i18n.t('shell.mobileTools.more')}
        class="activity-more-panel rounded-2xl border bg-popover p-2 text-popover-foreground shadow-2xl"
        data-floating-presence={presence.state()} inert={!props.open} aria-hidden={!props.open || undefined}
        onKeyDown={event => {
          if (event.defaultPrevented || event.isComposing) return;
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          const controls = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-activity-more-open]')];
          const index = controls.findIndex(control => control.parentElement?.contains(document.activeElement));
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
            : (index + (event.key === 'ArrowUp' ? -1 : 1) + controls.length) % controls.length;
          event.preventDefault(); controls[next]?.focus({ preventScroll: true });
        }}>
        <h2 class="px-2 pb-2 pt-1 text-xs font-medium text-muted-foreground">{i18n.t('shell.mobileTools.more')}</h2>
        <For each={props.entries}>{entry => {
          const pinned = () => props.pins.includes(entry.id);
          return <div class="activity-more-row flex items-center gap-1 rounded-lg" data-active={props.activeID === entry.id}>
            <button type="button" data-activity-more-open={entry.id} aria-current={props.activeID === entry.id ? 'page' : undefined}
              class="activity-more-open flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => { close(true); props.onOpen(entry.id); }}>
              <entry.icon class="h-5 w-5 shrink-0" active={props.activeID === entry.id} />
              <span class="truncate">{entry.label}</span>
            </button>
            <Button variant="ghost" size="icon" type="button" class={`mr-1 h-8 w-8 shrink-0 ${pinned() ? 'text-primary' : 'text-muted-foreground'}`}
              aria-label={`${entry.label}: ${pinLabel(pinned())}`} title={pinLabel(pinned())} aria-pressed={pinned()}
              onClick={() => props.onSetPinned(entry.id, !pinned())}>
              <Pin class={`h-3.5 w-3.5 ${pinned() ? 'fill-current' : ''}`} />
            </Button>
          </div>;
        }}</For>
      </div>
    </SurfaceAnchoredLayer>
  </Show>;
}
