import { Show, createSignal, createUniqueId, type JSX } from 'solid-js';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';
import { RotateCw } from 'lucide-solid';

export function FlowerFailureRetry(props: {
  class?: string; disabled?: boolean; loading?: boolean; onClick: () => void; children: JSX.Element;
}) {
  return <Button class={`flower-failure-retry ${props.class ?? ''}`} size="sm" variant="ghost" icon={RotateCw}
    disabled={props.disabled} loading={props.loading} onClick={props.onClick}>{props.children}</Button>;
}

export function FlowerInlineFailure(props: {
  label: string; detailsLabel: string; hasDetails?: boolean; class?: string; action?: JSX.Element; children: JSX.Element;
}) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  return <div role="alert" class={`flower-error-card flower-inline-failure ${props.class ?? ''}`}>
    <div class="flower-error-actions">
      <Show when={props.hasDetails !== false} fallback={<span class="flower-failure-label">{props.label}</span>}>
        <button type="button" class="flower-failure-label" aria-expanded={open()} aria-controls={id} title={props.detailsLabel}
          onClick={() => setOpen(value => !value)}>{props.label}<ChevronRight size={12} aria-hidden="true" /></button>
      </Show>
      {props.action}
    </div>
    <Show when={props.hasDetails !== false}><div id={id} class="flower-error-details" hidden={!open()}>{props.children}</div></Show>
  </div>;
}
