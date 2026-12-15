import { Show, createMemo, createUniqueId } from 'solid-js';
import { Button, KeyedFor, SettingsList } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Lock } from '@floegence/floe-webapp-core/icons';
import type { DesktopEnvironmentEntry } from '../shared/desktopLauncherIPC';
import type { DesktopI18n } from '../shared/i18n';
import { EnvironmentPlatformIcon } from './EnvironmentCards';
import { environmentSettingsLabel } from './environmentAccessPresentation';

export function canOpenEnvironmentSettings(environment: DesktopEnvironmentEntry) {
  return environment.can_edit || (environment.access_routes?.length ?? 0) > 1 || !!environment.default_access_route_missing;
}

function sourceLabel(environment: DesktopEnvironmentEntry, i18n: DesktopI18n): string {
  const host = environment.managed_runtime_host_access;
  if (environment.gateway_label) return environment.gateway_label;
  if (host?.kind === 'ssh_host') {
    return host.ssh.ssh_destination === environment.label ? i18n.t('environmentFacts.sshHost') : host.ssh.ssh_destination;
  }
  if (host?.kind === 'wsl_host') return host.distribution_name;
  if (environment.control_plane_label) return environment.control_plane_label;
  const address = URL.parse(environment.cloud_origin || environment.local_ui_url);
  return address?.host ?? '';
}

export function EnvironmentSettingsList(props: {
  environments: readonly DesktopEnvironmentEntry[];
  i18n: DesktopI18n;
  draft?: DesktopEnvironmentEntry;
  switchingTo?: DesktopEnvironmentEntry;
  saving: boolean;
  onOpen: (environmentID: string) => void;
  onAdd: () => void;
  onDiscardAndSwitch: () => void;
}) {
  const label = (entry: DesktopEnvironmentEntry) => environmentSettingsLabel(entry, props.i18n);
  const entries = createMemo(() => {
    const draft = props.draft;
    return draft && !props.environments.some(entry => entry.id === draft.id) ? [draft, ...props.environments] : props.environments;
  });
  const labels = createMemo(() => {
    const groups = new Map<string, DesktopEnvironmentEntry[]>();
    for (const entry of entries()) {
      const name = label(entry).trim();
      const group = groups.get(name) ?? [];
      group.push(entry);
      groups.set(name, group);
    }
    const result = new Map<string, string>();
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      // Use a stable ordinal for indistinguishable sources. Registration IDs may contain private URLs.
      const sources = group.map(entry => sourceLabel(entry, props.i18n));
      const ids = group.map(entry => entry.id).sort();
      group.forEach((entry, index) => {
        const source = sources[index];
        const repeated = !source || sources.indexOf(source) !== sources.lastIndexOf(source);
        result.set(entry.id, repeated ? `${source} #${ids.indexOf(entry.id) + 1}`.trim() : source);
      });
    }
    return result;
  });
  const identity = (entry: DesktopEnvironmentEntry) => [label(entry), labels().get(entry.id)].filter(Boolean).join(' · ');
  // IMPORTANT: Inventory navigation is one published settings group. Rows keep
  // exact environment identities; opening never changes connection authority.
  return <Show when={entries().length} fallback={
    <div class="environment-settings-information">
      <p>{props.i18n.t('settings.emptyEnvironments')}</p>
      <Button size="sm" onClick={props.onAdd}>{props.i18n.t('environmentCenter.newEnvironmentTitle')}</Button>
    </div>
  }>
    <Show when={props.draft && props.switchingTo}>
      <div class="environment-settings-switch" role="group" aria-label={props.i18n.t('settings.unsavedChanges')}>
        <p role="alert">{props.i18n.t('settings.switchDraft', { from: identity(props.draft!), to: identity(props.switchingTo!) })}</p>
        <div class="flex flex-wrap gap-2">
          <Button size="sm" ref={element => queueMicrotask(() => element.focus())} onClick={() => props.onOpen(props.draft!.id)}>{props.i18n.t('settings.continueEditing')}</Button>
          <Button size="sm" variant="outline" disabled={props.saving} onClick={props.onDiscardAndSwitch}>{props.i18n.t('settings.discardAndSwitch')}</Button>
        </div>
      </div>
    </Show>
    <SettingsList class="environment-settings-list" data-environment-settings-list role="group" aria-label={props.i18n.t('settings.settingsWindowTitle')}>
      <KeyedFor each={entries()} by={entry => entry.id}>{environment => {
        const statusID = createUniqueId();
        const dirty = () => props.draft?.id === environment().id;
        const readOnly = () => !dirty() && !canOpenEnvironmentSettings(environment());
        const status = () => dirty() ? props.i18n.t(props.saving ? 'settings.savingSettings' : 'settings.unsavedChanges')
          : readOnly() ? props.i18n.t(environment().kind === 'gateway_environment' ? 'settings.gatewayReadOnly' : 'settings.readOnly') : '';
        return <Button variant="ghost" class="environment-settings-list-row" disabled={readOnly() || props.saving && !dirty()}
          aria-label={props.i18n.t('environmentCenter.settingsForLabel', { label: identity(environment()) })}
          aria-describedby={status() ? statusID : undefined}
          onClick={() => props.onOpen(environment().id)}>
          <span class="environment-settings-list-identity">
            <EnvironmentPlatformIcon platform={environment().runtime_platform} linuxDistribution={environment().runtime_linux_distribution} i18n={props.i18n} />
            <span class="environment-settings-list-name">
              {label(environment())}
              <Show when={labels().get(environment().id)}>{source => <small>{source()}</small>}</Show>
              <Show when={status()}>{text => <small id={statusID} classList={{ 'text-primary': dirty() }}>{text()}</small>}</Show>
            </span>
          </span>
          <Show when={readOnly()} fallback={<ChevronRight class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}>
            <Lock class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Show>
        </Button>;
      }}</KeyedFor>
    </SettingsList>
  </Show>;
}
