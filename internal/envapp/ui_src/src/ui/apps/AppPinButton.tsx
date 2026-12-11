import { createSignal, type JSX } from 'solid-js';
import { cn, useNotification } from '@floegence/floe-webapp-core';
import { Button } from '@floegence/floe-webapp-core/ui';
import { PinIcon } from '../icons/PinIcon';
import { useI18n } from '../i18n';
import type { AppPinPlacement } from './appDockPins';

/** Placement is a Shell preference; this control never opens or authorizes a surface. */
export function AppPinButton(props: {
  appName: string;
  placement?: AppPinPlacement;
  pinned: boolean;
  disabled?: boolean;
  class?: string;
  onSetPinned: (pinned: boolean) => void | Promise<void>;
}): JSX.Element {
  const i18n = useI18n();
  const notify = useNotification();
  const [pending, setPending] = createSignal(false);
  const label = () => props.placement === 'workbench'
    ? i18n.t(props.pinned ? 'uiCopy.app.unpinFromWorkbenchDock' : 'uiCopy.app.pinToWorkbenchDock')
    : i18n.t(props.pinned ? 'uiCopy.app.unpinFromActivityBar' : 'uiCopy.app.pinToActivityBar');
  const toggle = async () => {
    if (pending() || props.disabled) return;
    setPending(true);
    try {
      await props.onSetPinned(!props.pinned);
    } catch (error) {
      notify.error(label(), error instanceof Error ? error.message : String(error));
    } finally {
      setPending(false);
    }
  };
  return <Button
    variant="ghost"
    size="icon"
    type="button"
    data-app-quick-pin
    aria-label={props.appName + ': ' + label()}
    aria-pressed={props.pinned}
    aria-busy={pending()}
    title={label()}
    disabled={pending() || props.disabled}
    class={cn(
      'h-11 w-11 shrink-0 sm:h-8 sm:w-8',
      props.pinned && 'text-primary',
      props.class,
    )}
    on:pointerdown={(event) => event.stopPropagation()}
    on:click={(event) => { event.stopPropagation(); void toggle(); }}
  >
    <PinIcon class="h-4 w-4" pinned={props.pinned} />
  </Button>;
}
