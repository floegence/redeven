import { For, Show, createSignal, createUniqueId } from 'solid-js';
import { ShieldCheck } from 'lucide-solid';
import { useI18n } from '../i18n';
import { capabilityPermissionCopy, humanizeTechnicalIdentifier } from './pluginCapabilityPermissionCopy';
import type { PluginInventoryItem } from './pluginTypes';

export function createInstallPermissionChoices() {
  const [permissions, setPermissions] = createSignal<string[]>([]), [selected, setSelected] = createSignal<string[]>([]);
  const review = (offered: readonly string[], update: boolean, item?: PluginInventoryItem) => {
    const auth = update ? item?.authorization : undefined;
    const previous = new Map(auth?.permissions.map(permission => [permission.permissionID, permission]));
    const decisions = new Map(auth?.grants.map(grant => [grant.permission_id, grant]));
    const allowed = auth?.policy?.allowed_permissions;
    const choices = offered.filter(id => (!allowed?.length || allowed.includes(id)) && !previous.get(id)?.grantBlockedByPolicy && !previous.get(id)?.granted);
    setPermissions(choices);
    setSelected(choices.filter(id => !previous.get(id)?.deniedByGrant && !decisions.get(id)?.revoked_at));
  };
  return { permissions, selected, setSelected, review };
}

export function InstallPermissionChoices(props: {
  permissions: readonly string[];
  selected: readonly string[];
  disabled?: boolean;
  onChange: (selected: string[]) => void;
}) {
  const i18n = useI18n(), heading = createUniqueId();
  return <Show when={props.permissions.length}>
    <fieldset disabled={props.disabled} aria-labelledby={heading} class="min-w-0 space-y-2" data-install-permission-choices>
      <legend id={heading} class="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={16} aria-hidden="true" />{i18n.t('uiCopy.plugin.external.installAccess')}</legend>
      <div class="divide-y rounded-lg border bg-muted/10">
        <For each={props.permissions}>{id => {
          const copy = () => capabilityPermissionCopy(id, i18n);
          const label = () => copy()?.label ?? humanizeTechnicalIdentifier(id);
          return <label class="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/40 focus-within:bg-muted/40 motion-reduce:transition-none">
            <span class="min-w-0 flex-1"><span class="block break-words text-sm font-medium">{label()}</span>
              <Show when={copy()?.description}>{description => <span class="mt-0.5 block text-xs leading-5 text-muted-foreground">{description()}</span>}</Show>
            </span>
            <input type="checkbox" value={id} aria-label={label()} class="h-4 w-4 shrink-0 accent-primary" checked={props.selected.includes(id)}
              onChange={event => props.onChange(props.permissions.filter(permission => permission === id ? event.currentTarget.checked : props.selected.includes(permission)))} />
          </label>;
        }}</For>
      </div>
      <p class="text-xs leading-5 text-muted-foreground">{i18n.t('uiCopy.plugin.external.installAccessHint')}</p>
    </fieldset>
  </Show>;
}
