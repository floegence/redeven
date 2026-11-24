import { Button } from '@floegence/floe-webapp-core/ui';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import { createUniqueId, Show, type JSX } from 'solid-js';

export function ServiceDeploymentChoice(props: {
  label: string;
  icon: JSX.Element;
  children: JSX.Element;
  action?: string;
  onChoose?: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const valueID = createUniqueId();
  const content = () => <span class="service-install-choice__layout">
    <span class="service-install-choice__icon" aria-hidden="true">{props.icon}</span>
    <span class="service-install-choice__copy">
      <span class="service-install-choice__label">{props.label}</span>
      <span class="service-install-choice__value" id={valueID}>{props.children}</span>
    </span>
    <Show when={props.onChoose}><ChevronRight class="service-install-choice__arrow" aria-hidden="true" /></Show>
  </span>;
  return <Show when={props.onChoose} fallback={<div class="service-install-choice">{content()}</div>}>
    <Button type="button" variant="ghost" class="service-install-choice" data-testid={props.testID}
      aria-label={props.action} aria-describedby={valueID} aria-haspopup="dialog" disabled={props.disabled} onClick={() => props.onChoose?.()}>{content()}</Button>
  </Show>;
}
