import { children, Show, type JSX } from 'solid-js';
import { Button, SettingsList } from '@floegence/floe-webapp-core/ui';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import './settings-resources.css';

export { SettingsResourceHeader, SettingsResourceHeaderContext, type SettingsResourceHeaderContent } from '../../../../../../settings_ui/src/SettingsResourceHeader';

export function SettingsResourceList(props: { label: string; children: JSX.Element }) {
  return <SettingsList class="settings-resource-list" data-settings-resource-list role="group" aria-label={props.label}>{props.children}</SettingsList>;
}

export function SettingsResourceRow(props: { label: string; onClick?: () => void; children: JSX.Element; disabled?: boolean }) {
  // IMPORTANT: Resource identities come from their owning inventory. This
  // adapter only composes published controls; it never selects a fallback ID.
  const content = children(() => props.children);
  return <Show when={props.onClick} fallback={<div class="settings-resource-row" data-settings-resource-static><span class="settings-resource-identity">{content()}</span></div>}>
    <Button variant="ghost" class="settings-resource-row" aria-label={props.label} disabled={props.disabled} onClick={() => props.onClick?.()}>
      <span class="settings-resource-identity">{content()}</span><ChevronRight class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Button>
  </Show>;
}
