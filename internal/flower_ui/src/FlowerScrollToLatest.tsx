import { ChevronDown } from '@floegence/floe-webapp-core/icons';
import { Show } from 'solid-js';

export function FlowerScrollToLatest(props: {
  visible: boolean;
  label: string;
  blocked?: boolean;
  onPointerDown: (event: PointerEvent) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  activate: () => void;
}) {
  return <Show when={props.visible}>
    <div class="flower-scroll-to-latest-float">
      <button type="button" class="flower-scroll-to-latest-button" data-flower-scroll-to-latest
        data-pointer-blocked={props.blocked ? 'true' : undefined}
        onPointerDown={props.onPointerDown} onKeyDown={props.onKeyDown}
        aria-label={props.label} title={props.label} onClick={props.activate}>
        <ChevronDown class="h-4 w-4" />
      </button>
    </div>
  </Show>;
}
