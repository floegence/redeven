import { useOverlayMask } from '@floegence/floe-webapp-core';
import { SurfaceAnchoredLayer } from '@floegence/floe-webapp-core/ui';
import { Info } from 'lucide-solid';
import { Show, createSignal, createUniqueId, onCleanup, type JSX } from 'solid-js';

export function FlowerAccessHint(props: { text: string; descriptionID?: string; children: JSX.Element }) {
  const id = props.descriptionID ?? createUniqueId();
  let trigger!: HTMLButtonElement;
  let panel: HTMLDivElement | undefined;
  let dismiss: ReturnType<typeof setTimeout> | undefined;
  const [open, setOpen] = createSignal(false);
  const cancelDismiss = () => clearTimeout(dismiss);
  const close = () => { cancelDismiss(); setOpen(false); };
  const show = () => { cancelDismiss(); setOpen(true); };
  const leave = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    cancelDismiss();
    dismiss = setTimeout(() => { if (!trigger.matches(':focus-visible')) close(); }, 120);
  };
  useOverlayMask({
    open, root: () => panel,
    containsTarget: target => target instanceof Node && Boolean(trigger.contains(target) || panel?.contains(target)),
    onClose: close, onInteractOutside: close,
    lockBodyScroll: false, trapFocus: false, autoFocus: false, restoreFocus: false, blockHotkeys: false,
  });
  onCleanup(cancelDismiss);
  return <>
    <button ref={trigger} type="button" class="flower-access-hint" aria-describedby={id}
      onPointerEnter={event => { if (event.pointerType === 'mouse') show(); }} onPointerLeave={leave}
      onFocus={() => { if (trigger.matches(':focus-visible')) show(); }} onBlur={close}
      onClick={event => {
        if (event instanceof PointerEvent && event.pointerType === 'mouse') show();
        else if (open()) close();
        else show();
      }}>
      {props.children}<Info aria-hidden="true" />
    </button>
    <span hidden id={id}>{props.text}</span>
    <Show when={open()}>
      <SurfaceAnchoredLayer anchor={trigger} gap={6} onAnchorDisconnect={close} class="flower-access-hint-layer">
        <div ref={panel} class="flower-access-tooltip" role="tooltip" onPointerEnter={cancelDismiss} onPointerLeave={leave}>{props.text}</div>
      </SurfaceAnchoredLayer>
    </Show>
  </>;
}
