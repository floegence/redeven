import { SettingsSelect as Select } from '../pages/settings/SettingsSelect';
import { For, Show, createEffect, createMemo, createResource, createSignal, onCleanup } from 'solid-js';
import { Refresh } from '@floegence/floe-webapp-core/icons';
import { PluginIcon } from './PluginPresentationPrimitives';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useSettingsPanelHost } from '../../../../../settings_ui/src/SettingsPanelHost';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { useEnvSettingsPage } from '../pages/settings/EnvSettingsPageContext';
import { SettingsResourceHeader, SettingsResourceList, SettingsResourceRow } from '../pages/settings/SettingsResources';
import { createEnvResourceCollection } from '../services/envResourceCache';
import { PluginAuthorAccess } from './PluginAuthorAccess';
import { listPluginDrafts, type PluginDraft } from './pluginCreationApi';
import { loadAuthorSettingsAvailability, type AuthorSettingsAvailability } from './pluginSettingsAvailability';
import { authorPreviewIdentity } from './pluginAuthorApi';
import { parsePluginSettingsResource, parseInstalledPluginSettingsResource, pluginAuthorSettingsResource, pluginInstalledSettingsResource, type PluginAuthorSettingsTarget } from './pluginSettingsTarget';
import { PluginConnectionsDialog, type PluginConnectionsAPI } from './PluginConnectionsDialog';
import type { PluginInventoryItem } from './pluginTypes';

export type PluginSettingsOwner = Readonly<{
  items: readonly PluginInventoryItem[]; ownerScope: object | false; loading: boolean;
  canManage: boolean; api: PluginConnectionsAPI; refresh: () => unknown;
}>;

export function PluginSettingsPanel(props: { resource?: string; installed?: PluginSettingsOwner }) {
  const i18n = useI18n(), env = useEnvContext(), ctx = useEnvSettingsPage(), host = useSettingsPanelHost();
  const resources = createEnvResourceCollection(env);
  const active = () => !host || host.present() && host.target()?.section === 'plugins';
  let disposed = false;
  onCleanup(() => { disposed = true; });
  const target = createMemo(() => parsePluginSettingsResource(props.resource));
  const installedID = createMemo(() => parseInstalledPluginSettingsResource(props.resource));
  // IMPORTANT: EnvSettingsDialog remounts this panel when the environment scope
  // changes. A transport session is only write admission, never draft ownership;
  // reconnects must preserve each exact instance's draft and original CAS revision.
  const installedOwnerScope = {};
  const installedItems = createMemo(() => props.installed?.items.filter(item => item.pluginInstanceID) ?? []);
  const installedItem = () => installedItems().find(item => item.pluginInstanceID === installedID());
  const [visitedInstalled, setVisitedInstalled] = createSignal<readonly PluginInventoryItem[]>([]);
  createEffect(() => { const item = installedItem(); if (item?.networkConnectors?.length) setVisitedInstalled(previous => previous.some(entry => entry.pluginInstanceID === item.pluginInstanceID) ? previous : [...previous, item]); });
  const [refresh, setRefresh] = createSignal(0);
  // IMPORTANT: The author APIs own their data. Generic agent-settings loading
  // cannot revoke their authority or replace retained connection drafts.
  const authority = () => resources.ready() ? resources.access().generation + 1 : false;
  const [draftAvailability, setDraftAvailability] = createSignal<Readonly<Record<string, AuthorSettingsAvailability | null>>>({});
  createEffect(() => { authority(); setDraftAvailability({}); });
  const DraftRow = (row: { draft: PluginDraft }) => {
    let request: AbortController | undefined;
    let live = true;
    const [availability] = createResource(() => active() && authority() ? `${authority()}:${refresh()}` : false, async () => {
      request?.abort();
      const current = new AbortController(); request = current;
      const generation = authority();
      const result = await loadAuthorSettingsAvailability(row.draft.workspace_id!, current.signal);
      if (!live || current.signal.aborted || !active() || generation !== authority()) throw new DOMException('Settings authority changed', 'AbortError');
      setDraftAvailability(previous => ({ ...previous, [row.draft.workspace_id!]: result }));
      return result;
    });
    createEffect(() => { if (!active() || !authority()) request?.abort(); });
    onCleanup(() => { live = false; request?.abort(); });
    const data = () => availability.error ? undefined : availability();
    const configurable = () => active() && !!authority() && !availability.loading && data()?.hasOptions;
    const name = () => row.draft.title.trim() || i18n.t('uiCopy.plugin.creation.untitled');
    const status = () => availability.loading ? i18n.t('common.status.loading') : availability.error ? i18n.t('settings.plugins.unavailable')
      : data() === null ? i18n.t('settings.plugins.previewEmpty') : !data()?.hasOptions ? i18n.t('settings.plugins.noOptions') : '';
    return <SettingsResourceRow label={name()} onClick={configurable() ? () => {
      if (configurable()) choose(pluginAuthorSettingsResource({ draftID: row.draft.id, workspaceID: row.draft.workspace_id!, pluginInstanceID: data()!.pluginInstanceID }));
    } : undefined}>
      <PluginIcon item={{ iconURL: row.draft.icon_url }} size="card" />
      <span class="settings-resource-copy"><span class="settings-resource-name">{name()}</span><Show when={status()}><span class="settings-resource-status" role="status">{status()}</span></Show></span>
    </SettingsResourceRow>;
  };
  const [drafts] = createResource(() => active() && authority() ? `${authority()}:${refresh()}` : false, async () => {
    const generation = resources.access().generation;
    const result = await listPluginDrafts();
    if (disposed || !resources.ready() || resources.access().generation !== generation) throw new DOMException('Settings authority changed', 'AbortError');
    return result.filter(draft => draft.lifecycle === 'active' && !!draft.workspace_id);
  });
  const draftData = () => drafts.error ? undefined : drafts();
  const selectedDraft = () => draftData()?.find(draft => draft.id === target()?.draftID && draft.workspace_id === target()?.workspaceID);
  const [preview] = createResource(() => {
    const selected = selectedDraft();
    return active() && authority() && selected && target() ? JSON.stringify([authority(), selected.id, selected.workspace_id, props.resource, refresh()]) : false;
  }, async () => {
    const selected = target()!, generation = resources.access().generation;
    const result = await authorPreviewIdentity(selected.workspaceID);
    if (disposed || !resources.ready() || resources.access().generation !== generation) throw new DOMException('Settings authority changed', 'AbortError');
    return { ...selected, pluginInstanceID: result.preview.plugin_instance_id, generation };
  });
  const previewData = () => preview.error ? undefined : preview();
  const [resolvedSelections, setResolvedSelections] = createSignal<Readonly<Record<string, string>>>({});
  const confirmed = () => {
    const requested = target(), current = previewData();
    return authority() && selectedDraft() && current && requested && current.draftID === requested.draftID && current.workspaceID === requested.workspaceID
      && current.pluginInstanceID && (!requested.pluginInstanceID || requested.pluginInstanceID === current.pluginInstanceID)
      && (!resolvedSelections()[props.resource!] || resolvedSelections()[props.resource!] === current.pluginInstanceID)
      && current.generation === resources.access().generation ? current as PluginAuthorSettingsTarget & { pluginInstanceID: string } : undefined;
  };
  const exactKey = () => { const value = confirmed(); return value ? pluginAuthorSettingsResource(value) : undefined; };
  const [visited, setVisited] = createSignal<readonly { key: string; target: PluginAuthorSettingsTarget & { pluginInstanceID: string } }[]>([]);
  createEffect(() => {
    const value = confirmed(), key = exactKey();
    if (value && !target()?.pluginInstanceID && props.resource && !resolvedSelections()[props.resource]) setResolvedSelections(previous => ({ ...previous, [props.resource!]: value.pluginInstanceID }));
    if (value && key) setVisited(previous => previous.some(entry => entry.key === key) ? previous : [...previous, { key, target: value }]);
  });
  // IMPORTANT: Settings only reads the existing draft and author preview. Exact
  // workspace + instance identity can never fall through to an installed plugin,
  // resume a workspace, or silently retarget after an artifact replacement.
  const choose = (value: string) => {
    if (!active()) return;
    const installed = parseInstalledPluginSettingsResource(value);
    if (installed && !installedItems().find(item => item.pluginInstanceID === installed)?.networkConnectors?.length) return;
    const author = parsePluginSettingsResource(value);
    if (author && draftAvailability()[author.workspaceID] !== undefined && !draftAvailability()[author.workspaceID]?.hasOptions) return;
    setResolvedSelections(previous => { const next = { ...previous }; delete next[value]; return next; });
    env.openSettings('plugins', value ? { resource: value } : undefined);
  };
  const retry = () => { if (!active() || !authority()) return; setRefresh(value => value + 1); void props.installed?.refresh(); };
  // IMPORTANT: Select reads these props from event handlers. Compute conditional
  // option/value state under this panel's owner so those reads allocate no roots.
  const resourceValue = createMemo(() => selectedDraft() ? pluginAuthorSettingsResource({ draftID: selectedDraft()!.id, workspaceID: selectedDraft()!.workspace_id! }) : props.resource ?? '');
  const resourceOptions = createMemo(() => [{ value: '', label: i18n.t('settings.plugins.target') },
    ...installedItems().map(item => ({ value: pluginInstalledSettingsResource(item.pluginInstanceID!), label: item.displayName, disabled: !item.networkConnectors?.length, group: 'installed', groupLabel: i18n.t('settings.plugins.installed') })),
    ...(props.resource && !selectedDraft() && !installedItem() ? [{ value: props.resource, label: i18n.t('settings.targetUnavailable'), disabled: true }] : []),
    ...(draftData() ?? []).map(draft => ({ value: pluginAuthorSettingsResource({ draftID: draft.id, workspaceID: draft.workspace_id! }),
      label: draft.title.trim() || i18n.t('uiCopy.plugin.creation.untitled'), disabled: draftAvailability()[draft.workspace_id!] !== undefined && !draftAvailability()[draft.workspace_id!]?.hasOptions, group: 'plugin-generation', groupLabel: i18n.t('settings.plugins.generation') }))]);
  // IMPORTANT: Settings owns connection configuration only. Plugin Center's
  // catalog, installation, updates and removal remain in its standalone modal.
  return <div class="redeven-settings-stack" data-plugin-settings>
    <SettingsResourceHeader active={active()} path={<Show when={props.resource}><div data-settings-resource-picker><Select section="plugins" class="w-full" ariaLabel={i18n.t('settings.plugins.target')}
        value={resourceValue()} options={resourceOptions()}
        // IMPORTANT: Explicit reselection alone releases a pinned preview identity.
        onOptionSelect={option => choose(option.value)} /></div></Show>}><div class="settings-resource-header">
      <Button size="icon" variant="ghost" icon={Refresh} aria-label={i18n.t('common.actions.refresh')} title={i18n.t('common.actions.refresh')} disabled={!authority() || drafts.loading || preview.loading} onClick={retry} />
    </div></SettingsResourceHeader>
    <Show when={drafts.error}><div role="alert" class="text-sm text-destructive">{i18n.t('uiCopy.plugin.creation.draftsLoadFailed')} <Button variant="ghost" onClick={retry}>{i18n.t('common.actions.retry')}</Button></div></Show>
    <Show when={!props.resource}>
      <Show when={installedItems().length}><SettingsResourceList label={i18n.t('settings.plugins.installed')}>
        <For each={installedItems()}>{item => <SettingsResourceRow label={item.displayName} onClick={item.networkConnectors?.length ? () => choose(pluginInstalledSettingsResource(item.pluginInstanceID!)) : undefined}><PluginIcon item={item} size="card" /><span class="settings-resource-copy"><span class="settings-resource-name">{item.displayName}</span><Show when={!item.networkConnectors?.length}><span class="settings-resource-status">{i18n.t('settings.plugins.noOptions')}</span></Show></span></SettingsResourceRow>}</For>
      </SettingsResourceList></Show>
      <Show when={draftData()?.length}><section class="space-y-2"><h3 class="text-xs font-medium text-muted-foreground">{i18n.t('settings.plugins.generation')}</h3><SettingsResourceList label={i18n.t('settings.plugins.generation')}>
        <For each={draftData()}>{draft => <DraftRow draft={draft} />}</For>
      </SettingsResourceList></section></Show>
      <Show when={!props.installed?.loading && !drafts.loading && !drafts.error && !installedItems().length && !draftData()?.length}><p class="text-xs text-muted-foreground">{i18n.t('uiCopy.plugin.connections.empty')}</p></Show>
    </Show>
    <Show when={installedID() && !props.installed?.loading && !installedItem()}><p role="alert">{i18n.t('settings.targetUnavailable')}</p></Show>
    <Show when={installedItem() && !installedItem()?.networkConnectors?.length}><p role="status" class="text-xs text-muted-foreground">{i18n.t('settings.plugins.noOptions')}</p></Show>
    <Show when={props.installed}>{owner => <For each={visitedInstalled()}>{captured => {
      const item = () => installedItems().find(entry => entry.pluginInstanceID === captured.pluginInstanceID);
      const current = createMemo(() => authority() && !!item()?.networkConnectors?.length && !!owner().ownerScope);
      const visible = createMemo(() => active() && installedID() === captured.pluginInstanceID && !!current());
      const admittedAuthority = createMemo(() => current() ? authority() : false);
      const canManage = createMemo(() => !!current() && owner().canManage);
      return <PluginConnectionsDialog embedded open refreshRevision={refresh()} visible={visible()}
        item={item() ?? captured} ownerScope={installedOwnerScope} authorityKey={admittedAuthority()}
        canManage={canManage()} api={owner().api} onOpenChange={() => {}} />;
    }}</For>}</Show>
    <Show when={props.resource && !installedID()}>
      <Show when={drafts.loading || preview.loading}><p role="status" class="text-sm text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
      <Show when={!drafts.loading && !preview.loading && !confirmed()}><p role="alert" class="text-sm text-destructive">{i18n.t(selectedDraft() && previewData() && !previewData()?.pluginInstanceID ? 'settings.plugins.previewEmpty' : 'settings.targetUnavailable')}</p></Show>
    </Show>
    <For each={visited()}>{entry => <div hidden={exactKey() !== entry.key || !props.resource} class="min-w-0">
      <PluginAuthorAccess workspaceID={entry.target.workspaceID} pluginInstanceID={entry.target.pluginInstanceID}
        embeddedConnections visible={active() && exactKey() === entry.key && !!props.resource}
        authorityKey={authority()} refreshRevision={refresh()} canManage={!!authority() && ctx.canAdmin()}
        onChanged={async () => { env.bumpSettingsSeq(); }} onError={error => ctx.notify.error(i18n.t('uiCopy.plugin.creation.accessLoadFailed'), String(error))} />
    </div>}</For>
  </div>;
}
