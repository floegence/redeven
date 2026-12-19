import { Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowUp, Clock, Play } from '@floegence/floe-webapp-core/icons';
import { FlowerStopIcon } from '../icons/FlowerStopIcon';
import type { FlowerThreadSnapshot } from '../contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from '../copy';

export function threadExecutionBlocksRecovery(thread: FlowerThreadSnapshot) {
  return thread.error?.code === 'floret_effect_outcome_unknown'
    || Boolean(thread.active_run_id || thread.input_request || thread.approval_pending || thread.queued_turn_count)
    || ['running', 'waiting_approval', 'waiting_user'].includes(thread.status);
}

export type ComposerAction = 'send' | 'stop' | 'resume' | 'compact' | 'goal' | 'cancel_long_text';

export function composerAction(input: {
  occupied: boolean; canStop: boolean; canResume: boolean;
  preparingLongText?: boolean; command?: 'goal' | 'compact';
}): ComposerAction {
  if (input.preparingLongText) return 'cancel_long_text';
  if (input.canStop && !input.occupied) return 'stop';
  if (input.command) return input.command;
  return input.canResume && !input.occupied ? 'resume' : 'send';
}

const icons = {send: ArrowUp, stop: FlowerStopIcon, resume: Play, compact: Clock, goal: Clock, cancel_long_text: FlowerStopIcon};

export function FlowerComposerActions(props: {
  sendLabel?: string;
  action: ComposerAction; chat: FlowerSurfaceCopy['chat']; disabled: boolean;
  sending: boolean; resuming: boolean; preparingSend?: boolean; commandLabel?: string;
  canStop: boolean; stopLabel: string; stopping: boolean;
  target: (action: ComposerAction) => unknown;
  activate: (action: ComposerAction) => void;
}) {
  const stopAction = () => props.action === 'stop' || props.action === 'cancel_long_text';
  const loading = () => props.resuming || props.stopping || (!stopAction() && (props.sending || !!props.preparingSend));
  const label = () => {
    if (props.resuming) return props.chat.resumingTask;
    if (props.action === 'resume') return props.chat.resumeTask;
    if (stopAction()) return props.stopLabel;
    if (props.preparingSend) return props.chat.preparingSend;
    if (props.sending) return props.chat.pendingSending;
    if (props.action === 'goal' || props.action === 'compact') return props.commandLabel ?? props.chat.compactContext;
    return props.sendLabel || props.chat.send;
  };
  // Pointer activation spans two events. A stream update can change the
  // action or its destination while the button is held down.
  const handlers = (getAction: () => ComposerAction) => {
    let pressed: {action: ComposerAction; target: unknown} | undefined;
    return {
      onPointerDown() { const action = getAction(); pressed = {action, target: props.target(action)}; },
      onPointerCancel() { pressed = undefined; },
      onKeyDown() { pressed = undefined; },
      onClick() {
        const previous = pressed, action = getAction();
        pressed = undefined;
        if (previous && (previous.action !== action || previous.target !== props.target(action))) return;
        props.activate(action);
      },
    };
  };
  const primary = handlers(() => props.action), inline = handlers(() => 'stop');
  return <>
    <Show when={props.canStop && !stopAction()}>
      <Button variant="secondary" icon={FlowerStopIcon} size="icon" class="flower-composer-stop flower-composer-stop-inline rounded-full"
        aria-label={props.stopLabel} title={props.stopLabel} disabled={props.stopping} loading={props.stopping} {...inline} />
    </Show>
    <Show when={props.action === 'send' && props.sendLabel} fallback={<Button variant="primary" icon={icons[props.action]} size="icon" class="flower-composer-submit rounded-full"
      aria-label={label()} title={label()} disabled={props.disabled} loading={loading()}
      data-flower-primary-action={props.action} {...primary} />}>
      <Button variant="primary" size="sm" class="terminal-redi-submit" aria-label={label()} title={label()} disabled={props.disabled} loading={loading()}
        data-flower-primary-action="send" {...primary}>{props.sendLabel}</Button>
    </Show>
  </>;
}
