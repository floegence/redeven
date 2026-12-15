import { createSignal, onCleanup } from 'solid-js';
import type { FlowerPermissionType } from '../contracts/flowerSurfaceContracts';

export function createPermissionHint() {
  const [visible, setVisible] = createSignal<FlowerPermissionType>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let press: PointerEvent | undefined;
  let suppressClick = false;
  let panel: HTMLElement | undefined;

  const cancelTimer = () => clearTimeout(timer);
  const hide = () => {
    cancelTimer();
    press = undefined;
    setVisible(undefined);
  };
  onCleanup(cancelTimer);

  const show = (mode: FlowerPermissionType) => {
    cancelTimer();
    setVisible(mode);
  };
  const hover = (mode: FlowerPermissionType) => {
    hide();
    timer = setTimeout(() => show(mode), 300);
  };
  const leave = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    cancelTimer();
    if (visible()) timer = setTimeout(hide, 140);
  };
  const startPress = (event: PointerEvent, mode: FlowerPermissionType) => {
    // Keep an inline preview in place until the new gesture resolves. Removing
    // it on pointer down can move another option under the release point.
    cancelTimer();
    press = undefined;
    suppressClick = !event.isPrimary;
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    press = event;
    timer = setTimeout(() => {
      suppressClick = true;
      show(mode);
    }, 450);
  };
  const movePress = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.pointerId) return;
    if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 8) {
      suppressClick = true;
      hide();
    }
  };
  const endPress = () => {
    if (!press) return;
    cancelTimer();
    press = undefined;
  };
  // A touch release can synthesize a click even after the preview appeared.
  // A new pointer down starts a fresh gesture. Keyboard activation has no click count.
  const shouldSelect = (event: MouseEvent) => !suppressClick || event.detail === 0;

  return {
    visible, show, hide, hover, leave, cancelTimer, startPress, movePress, endPress, shouldSelect,
    setPanel: (element: HTMLElement) => { panel = element; },
    contains: (target: Node | null) => panel?.isConnected && panel.contains(target),
  };
}
