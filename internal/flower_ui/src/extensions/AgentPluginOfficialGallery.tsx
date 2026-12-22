import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Plus, Wand } from '@floegence/floe-webapp-core/icons';
import { useFlowerExtensions } from './context';
import { AgentPluginIcon } from './AgentPluginDetails';
import { cliAgentsVersion, pluginDescription } from './catalogPresentation';
import { PluginExamples } from './PluginExamples';
import { SettingsPill } from './primitives';
import type { OfficialAgentPlugin } from './agentPluginTypes';

export function AgentPluginOfficialGallery(props: {
  plugins: OfficialAgentPlugin[];
  canManage: boolean;
  busy: boolean;
  error: string;
  onInstall: (id: string) => void;
  onOpen: (id: string) => void;
  onUpdate: (id: string) => void;
}) {
  const ctx = useFlowerExtensions();
  const t = ctx.i18n.t;
  const description = (item: OfficialAgentPlugin) => pluginDescription({ name: item.id, version: item.version, description: item.description }, true, t);
  const [preview, setPreview] = createSignal('');
  const selected = createMemo(() => props.plugins.find(plugin => plugin.id === preview() && !plugin.installed_id));
  createEffect(() => { if (preview() && !selected()) setPreview(''); });
  const install = (id: string) => <Button size="sm" icon={Plus} disabled={!props.canManage} loading={props.busy} onClick={() => props.onInstall(id)}>{t('plugins.installEnable')}</Button>;
  return <>
    <div class="flower-plugin-official-list">
      <For each={props.plugins}>{item => {
        const status = item.update_available ? 'plugins.updateBadge' : item.enabled ? 'plugins.installed' : 'disabled';
        const open = () => item.installed_id ? props.onOpen(item.installed_id) : setPreview(item.id);
        return <article class="flower-plugin-official" aria-label={item.id}>
          <div class="flower-plugin-official-title">
            <AgentPluginIcon identity={'official:' + item.id} name={item.id} official />
            <div>
              <h3 aria-label={item.id}><button type="button" aria-label={t('details', { name: item.id })} onClick={open}>{item.id}<ChevronRight class="size-4" aria-hidden="true" /></button></h3>
              <span>{t('plugins.officialDetail', { detail: item.version })}</span>
            </div>
          </div>
          <p>{description(item)}</p>
          <div class="flower-plugin-actions">
            <Show when={item.installed_id} fallback={install(item.id)}>{id => <>
              <Button size="sm" variant="outline" onClick={() => props.onOpen(id())}>{t('plugins.manage')}</Button>
              <Show when={item.update_available}><Button size="sm" disabled={!props.canManage} onClick={() => props.onUpdate(id())}>{t('plugins.resume')}</Button></Show>
              <span role="status"><SettingsPill tone={item.enabled ? 'success' : 'default'}>{t(status)}</SettingsPill></span>
            </>}</Show>
          </div>
          <Show when={item.id === 'cli-agents'}><div class="flower-plugin-art" aria-hidden="true"><div><i /><i /><i /><strong>❯</strong><b /><b /><b /><b /></div></div></Show>
        </article>;
      }}</For>
    </div>
    <Dialog open={ctx.isPresented?.('plugins') !== false && !!selected()} onOpenChange={open => { if (!open && !props.busy) setPreview(''); }}
      title={preview()} class="flower-extension-dialog flower-plugin-detail-dialog w-[min(42rem,94vw)]">
      <Show when={selected()}>{item => <div class="flower-plugin-detail">
        <div class="flower-plugin-detail-summary">
          <AgentPluginIcon name={item().id} identity={'official:' + item().id} official />
          <div><strong>{t('plugins.officialDetail', { detail: item().version })}</strong><p>{description(item())}</p></div>
          {install(item().id)}
        </div>
        <Show when={props.error}><p role="alert" class="flower-extension-error">{props.error}</p></Show>
        <Show when={item().id === 'cli-agents'}>
          <Show when={item().version === cliAgentsVersion}><PluginExamples /></Show>
          <section class="flower-plugin-detail-section"><h3>{t('skills')}</h3>
            <div class="flower-plugin-component-title"><span class="flower-plugin-component-icon"><Wand class="size-4" /></span><div><strong>{item().id}</strong><p>{t('plugins.cliAgentsSkill')}</p></div></div>
          </section>
        </Show>
      </div>}</Show>
    </Dialog>
  </>;
}
