import { For, Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useFlowerExtensions } from './context';
import { AgentPluginIcon, pluginDescription } from './AgentPluginDetails';
import { SettingsPill } from './primitives';
import type { OfficialAgentPlugin } from './agentPluginTypes';

export function AgentPluginOfficialGallery(props: {
  plugins: OfficialAgentPlugin[];
  canManage: boolean;
  busy: boolean;
  onInstall: (id: string) => void;
  onOpen: (id: string) => void;
  onUpdate: (id: string) => void;
}) {
  const t = useFlowerExtensions().i18n.t;
  return <div class="flower-plugin-official-list">
    <For each={props.plugins}>{item => {
      const installed = item.installed_id;
      const status = item.update_available ? 'plugins.updateBadge' : item.enabled ? 'plugins.installed' : 'disabled';
      return <article class="flower-plugin-official" aria-label={item.id}>
        <AgentPluginIcon identity={'official:' + item.id} name={item.id} official />
        <div class="flower-plugin-official-copy">
          <div class="flower-plugin-official-title">
            <h3>{item.id}</h3>
            <span>{t('plugins.officialDetail', { detail: item.version })}</span>
            <Show when={installed}><span role="status"><SettingsPill tone={item.enabled ? 'success' : 'default'}>{t(status)}</SettingsPill></span></Show>
          </div>
          <p>{pluginDescription(item.id, item.description, true, t)}</p>
        </div>
        <Show when={installed} fallback={
          <Button size="sm" disabled={!props.canManage} loading={props.busy} onClick={() => props.onInstall(item.id)}>{t('plugins.installEnable')}</Button>
        }>{id => <Show when={item.update_available && props.canManage} fallback={
          <Button size="sm" variant="outline" onClick={() => props.onOpen(id())}>{t('plugins.manage')}</Button>
        }>
          <Button size="sm" variant="outline" onClick={() => props.onUpdate(id())}>{t('plugins.resume')}</Button>
        </Show>}</Show>
      </article>;
    }}</For>
  </div>;
}
