import { Dropdown } from '@floegence/floe-webapp-core/ui';
import { Plus } from '@floegence/floe-webapp-core/icons';
import { Show, type JSX } from 'solid-js';
import { useI18n } from '../i18n';
import { pluginAddActions, type PluginAddActions } from './pluginAddActions';
import { DownloadStatus } from './PluginInstallStatus';
import type { PluginDownloadProgress } from './pluginTypes';

export function PluginAddCard(props: PluginAddActions & { progress?: PluginDownloadProgress }): JSX.Element {
  const i18n = useI18n();
  const actions = () => pluginAddActions(i18n, props);
  return (
    <Show when={props.progress} fallback={<Dropdown
      class="flex min-w-0 self-stretch"
      triggerClass="plugin-center-add-trigger flex min-h-[144px] w-full flex-col gap-3 items-center justify-center rounded-lg border border-dashed px-3 py-5 text-muted-foreground hover:bg-[var(--floe-state-hover)] hover:border-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      trigger={<><Plus class="h-5 w-5" /><span data-plugin-center-add class="text-[13px] font-medium text-foreground">{i18n.t('uiCopy.plugin.addPlugin')}</span></>}
      items={actions().map(action => ({ ...action, icon: () => <action.icon class="h-4 w-4" /> }))}
      onSelect={id => actions().find(action => action.id === id)?.onSelect()}
    />}>{progress => (
      <button type="button" data-plugin-transfer-open="external-source" onClick={props.onInstall}
        class="min-h-[144px] w-full min-w-0 rounded-lg border px-3 py-5 text-start hover:bg-[var(--floe-state-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span class="mb-2 block text-sm font-medium">{i18n.t('uiCopy.plugin.installFromSource')}</span>
        <DownloadStatus progress={progress()} />
      </button>
    )}</Show>
  );
}
