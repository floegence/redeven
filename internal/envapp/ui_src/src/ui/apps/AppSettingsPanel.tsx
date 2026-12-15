import { SettingsSelect as Select } from '../pages/settings/SettingsSelect';
import { For, Show, createEffect, createMemo, createResource, createSignal, onCleanup } from 'solid-js';
import { Refresh } from '@floegence/floe-webapp-core/icons';
import { AppIcon } from './AppPresentationPrimitives';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useSettingsPanelHost } from '../../../../../settings_ui/src/SettingsPanelHost';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { useEnvSettingsPage } from '../pages/settings/EnvSettingsPageContext';
import { SettingsResourceHeader, SettingsResourceList, SettingsResourceRow } from '../pages/settings/SettingsResources';
import { createEnvResourceCollection } from '../services/envResourceCache';
import { AppAuthorAccess } from './AppAuthorAccess';
import { listAppDrafts, type AppDraft } from './appCreationApi';
import { loadAuthorSettingsAvailability, type AuthorSettingsAvailability } from './appSettingsAvailability';
import { authorPreviewIdentity } from './appAuthorApi';
import { parseAppSettingsResource, parseInstalledAppSettingsResource, appAuthorSettingsResource, appInstalledSettingsResource, type AppAuthorSettingsTarget } from './appSettingsTarget';
import { AppConnectionsDialog, type AppConnectionsAPI } from './AppConnectionsDialog';
import type { AppInventoryItem } from './appTypes';

export type AppSettingsOwner = Readonly<{
  items: readonly AppInventoryItem[]; ownerScope: object | false; loading: boolean; failed?: boolean;
  canManage: boolean; api: AppConnectionsAPI; refresh: () => unknown;
}>;

export function AppSettingsPanel(props: { resource?: string; installed?: AppSettingsOwner }) {
  const i18n = useI18n(), env = useEnvContext(), ctx = useEnvSettingsPage(), host = useSettingsPanelHost();
  const resources = createEnvResourceCollection(env);
  const active = () => !host || host.present() && host.target()?.section === 'apps';
  let disposed = false;
  onCleanup(() => { disposed = true; });
  const target = createMemo(() => parseAppSettingsResource(props.resource));
  const installedID = createMemo(() => parseInstalledAppSettingsResource(props.resource));
  // IMPORTANT: EnvSettingsDialog remounts this panel when the environment scope
  // changes. A transport session is only write admission, never draft ownership;
  // reconnects must preserve each exact instance's draft and original CAS revision.
  const installedOwnerScope = {};
  const inventoryFailed = () => !!props.installed?.failed;
  const installedItems = createMemo(() => inventoryFailed() ? [] : props.installed?.items.filter(item => item.appInstanceID) ?? []);
  const installedItem = () => installedItems().find(item => item.appInstanceID === installedID());
  const [visitedInstalled, setVisitedInstalled] = createSignal<readonly AppInventoryItem[]>([]);
  createEffect(() => { const item = installedItem(); if (item?.networkConnectors?.length) setVisitedInstalled(previous => previous.some(entry => entry.appInstanceID === item.appInstanceID) ? previous : [...previous, item]); });
  const [refresh, setRefresh] = createSignal(0);
  // IMPORTANT: The author APIs own their data. Generic agent-settings loading
  // cannot revoke their authority or replace retained connection drafts.
  const authority = () => resources.ready() ? resources.access().generation + 1 : false;
  const [draftAvailability, setDraftAvailability] = createSignal<Readonly<Record<string, AuthorSettingsAvailability | null>>>({});
  createEffect(() => { authority(); setDraftAvailability({}); });
  const DraftRow = (row: { draft: AppDraft }) => {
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
    const name = () => draftLabel(row.draft);
    const status = () => availability.loading ? i18n.t('common.status.loading') : availability.error ? i18n.t('settings.apps.unavailable')
      : data() === null ? i18n.t('settings.apps.previewEmpty') : !data()?.hasOptions ? i18n.t('settings.apps.noOptions') : '';
    return <SettingsResourceRow label={name()} onClick={configurable() ? () => {
      if (configurable()) choose(appAuthorSettingsResource({ draftID: row.draft.id, workspaceID: row.draft.workspace_id!, appInstanceID: data()!.appInstanceID }));
    } : undefined}>
      <AppIcon item={{ iconURL: row.draft.icon_url }} size="card" />
      <span class="settings-resource-copy"><span class="settings-resource-name">{name()}</span><Show when={status()}><span class="settings-resource-status" role="status">{status()}</span></Show></span>
    </SettingsResourceRow>;
  };
  const [drafts, { refetch: refetchDrafts }] = createResource(() => active() && authority() ? `${authority()}:${refresh()}` : false, async () => {
    const generation = resources.access().generation;
    const result = await listAppDrafts();
    if (disposed || !resources.ready() || resources.access().generation !== generation) throw new DOMException('Settings authority changed', 'AbortError');
    return result.filter(draft => draft.lifecycle === 'active' && !!draft.workspace_id);
  });
  const draftData = () => drafts.error ? undefined : drafts();
  const titles = createMemo(() => {
    const groups = new Map<string, string[]>();
    for (const { title, id } of [
      ...installedItems().map(item => ({ title: item.displayName, id: item.appInstanceID! })),
      ...(draftData() ?? []).map(draft => ({ title: draftTitle(draft), id: draft.workspace_id! })),
    ]) {
      const ids = groups.get(title) ?? [];
      ids.push(id);
      groups.set(title, ids);
    }
    return groups;
  });
  function draftTitle(draft: AppDraft) { return draft.title.trim() || i18n.t('uiCopy.app.creation.untitled'); }
  function distinguish(title: string, id: string) {
    const ids = titles().get(title) ?? [];
    if (ids.length < 2) return title;
    const suffix = id.slice(-10);
    const ambiguous = ids.some(other => other !== id && other.endsWith(suffix));
    return `${title} · ${ambiguous || id.length <= 10 ? id : `…${suffix}`}`;
  }
  const installedLabel = (item: AppInventoryItem) => distinguish(item.displayName, item.appInstanceID!);
  const draftLabel = (draft: AppDraft) => distinguish(draftTitle(draft), draft.workspace_id!);
  const selectedDraft = () => draftData()?.find(draft => draft.id === target()?.draftID && draft.workspace_id === target()?.workspaceID);
  const [preview] = createResource(() => {
    const selected = selectedDraft();
    return active() && authority() && selected && target() ? JSON.stringify([authority(), selected.id, selected.workspace_id, props.resource, refresh()]) : false;
  }, async () => {
    const selected = target()!, generation = resources.access().generation;
    const result = await authorPreviewIdentity(selected.workspaceID);
    if (disposed || !resources.ready() || resources.access().generation !== generation) throw new DOMException('Settings authority changed', 'AbortError');
    return { ...selected, appInstanceID: result.preview.plugin_instance_id, generation };
  });
  const previewData = () => preview.error ? undefined : preview();
  const [resolvedSelections, setResolvedSelections] = createSignal<Readonly<Record<string, string>>>({});
  const confirmed = () => {
    const requested = target(), current = previewData();
    return authority() && selectedDraft() && current && requested && current.draftID === requested.draftID && current.workspaceID === requested.workspaceID
      && current.appInstanceID && (!requested.appInstanceID || requested.appInstanceID === current.appInstanceID)
      && (!resolvedSelections()[props.resource!] || resolvedSelections()[props.resource!] === current.appInstanceID)
      && current.generation === resources.access().generation ? current as AppAuthorSettingsTarget & { appInstanceID: string } : undefined;
  };
  const exactKey = () => { const value = confirmed(); return value ? appAuthorSettingsResource(value) : undefined; };
  const [visited, setVisited] = createSignal<readonly { key: string; target: AppAuthorSettingsTarget & { appInstanceID: string } }[]>([]);
  createEffect(() => {
    const value = confirmed(), key = exactKey();
    if (value && !target()?.appInstanceID && props.resource && !resolvedSelections()[props.resource]) setResolvedSelections(previous => ({ ...previous, [props.resource!]: value.appInstanceID }));
    if (value && key) setVisited(previous => previous.some(entry => entry.key === key) ? previous : [...previous, { key, target: value }]);
  });
  // IMPORTANT: Settings only reads the existing draft and author preview. Exact
  // workspace + instance identity can never fall through to an installed plugin,
  // resume a workspace, or silently retarget after an artifact replacement.
  const choose = (value: string) => {
    if (!active()) return;
    const installed = parseInstalledAppSettingsResource(value);
    if (installed && !installedItems().find(item => item.appInstanceID === installed)?.networkConnectors?.length) return;
    const author = parseAppSettingsResource(value);
    if (author && draftAvailability()[author.workspaceID] !== undefined && !draftAvailability()[author.workspaceID]?.hasOptions) return;
    setResolvedSelections(previous => { const next = { ...previous }; delete next[value]; return next; });
    env.openSettings('apps', value ? { resource: value } : undefined);
  };
  const retry = () => { if (!active() || !authority()) return; setRefresh(value => value + 1); void props.installed?.refresh(); };
  // IMPORTANT: Select reads these props from event handlers. Compute conditional
  // option/value state under this panel's owner so those reads allocate no roots.
  const resourceValue = createMemo(() => selectedDraft() ? appAuthorSettingsResource({ draftID: selectedDraft()!.id, workspaceID: selectedDraft()!.workspace_id! }) : props.resource ?? '');
  const waitingForTarget = () => installedID() ? props.installed?.loading : drafts.loading || preview.loading;
  const targetFailure = () => installedID() ? inventoryFailed() : !!drafts.error;
  const targetLabel = () => waitingForTarget() ? i18n.t('common.status.loading') : targetFailure() ? i18n.t('settings.apps.unavailable') : i18n.t('settings.targetUnavailable');
  const resourceOptions = createMemo(() => [{ value: '', label: i18n.t('settings.apps.target') },
    ...installedItems().map(item => ({ value: appInstalledSettingsResource(item.appInstanceID!), label: installedLabel(item), disabled: !item.networkConnectors?.length, group: 'installed', groupLabel: i18n.t('settings.apps.installed') })),
    ...(props.resource && !selectedDraft() && !installedItem() ? [{ value: props.resource, label: targetLabel(), disabled: true }] : []),
    ...(draftData() ?? []).map(draft => ({ value: appAuthorSettingsResource({ draftID: draft.id, workspaceID: draft.workspace_id! }),
      label: draftLabel(draft), disabled: draftAvailability()[draft.workspace_id!] !== undefined && !draftAvailability()[draft.workspace_id!]?.hasOptions, group: 'plugin-generation', groupLabel: i18n.t('settings.apps.generation') }))]);
  // IMPORTANT: Settings owns connection configuration only. Plugin Center's
  // catalog, installation, updates and removal remain in its standalone modal.
  return <div class="redeven-settings-stack" data-app-settings>
    <SettingsResourceHeader active={active()} path={<Show when={props.resource}><div data-settings-resource-picker><Select section="apps" class="w-full" ariaLabel={i18n.t('settings.apps.target')}
        value={resourceValue()} options={resourceOptions()}
        // IMPORTANT: Explicit reselection alone releases a pinned preview identity.
        onOptionSelect={option => choose(option.value)} /></div></Show>}><div class="settings-resource-header">
      <Button size="icon" variant="ghost" icon={Refresh} aria-label={i18n.t('common.actions.refresh')} title={i18n.t('common.actions.refresh')} disabled={!authority() || drafts.loading || preview.loading} onClick={retry} />
    </div></SettingsResourceHeader>
    <Show when={props.installed?.loading || (!props.resource && drafts.loading)}><p role="status" class="text-sm text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
    <Show when={inventoryFailed() && !props.installed?.loading}><div role="alert" class="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
      {i18n.t('uiCopy.app.connections.inventoryFailed')}
      <Button size="sm" variant="outline" disabled={!authority()} onClick={() => { if (active() && authority()) void props.installed?.refresh(); }}>{i18n.t('common.actions.retry')}</Button>
    </div></Show>
    <Show when={drafts.error}><div role="alert" class="text-sm text-destructive">{i18n.t('uiCopy.app.creation.draftsLoadFailed')} <Button variant="ghost" disabled={!authority()} onClick={() => { if (active() && authority()) void refetchDrafts(); }}>{i18n.t('common.actions.retry')}</Button></div></Show>
    <Show when={!props.resource}>
      <Show when={installedItems().length}><SettingsResourceList label={i18n.t('settings.apps.installed')}>
        <For each={installedItems()}>{item => <SettingsResourceRow label={installedLabel(item)} onClick={item.networkConnectors?.length ? () => choose(appInstalledSettingsResource(item.appInstanceID!)) : undefined}><AppIcon item={item} size="card" /><span class="settings-resource-copy"><span class="settings-resource-name">{installedLabel(item)}</span><Show when={!item.networkConnectors?.length}><span class="settings-resource-status">{i18n.t('settings.apps.noOptions')}</span></Show></span></SettingsResourceRow>}</For>
      </SettingsResourceList></Show>
      <Show when={draftData()?.length}><section class="space-y-2"><h3 class="text-xs font-medium text-muted-foreground">{i18n.t('settings.apps.generation')}</h3><SettingsResourceList label={i18n.t('settings.apps.generation')}>
        <For each={draftData()}>{draft => <DraftRow draft={draft} />}</For>
      </SettingsResourceList></section></Show>
      <Show when={!inventoryFailed() && !props.installed?.loading && !drafts.loading && !drafts.error && !installedItems().length && !draftData()?.length}><p class="text-xs text-muted-foreground">{i18n.t('uiCopy.app.connections.empty')}</p></Show>
    </Show>
    <Show when={installedID() && !inventoryFailed() && !props.installed?.loading && !installedItem()}><p role="alert">{i18n.t('settings.targetUnavailable')}</p></Show>
    <Show when={installedItem() && !installedItem()?.networkConnectors?.length}><p role="status" class="text-xs text-muted-foreground">{i18n.t('settings.apps.noOptions')}</p></Show>
    <Show when={props.installed}>{owner => <For each={visitedInstalled()}>{captured => {
      const item = () => installedItems().find(entry => entry.appInstanceID === captured.appInstanceID);
      const current = createMemo(() => authority() && !!item()?.networkConnectors?.length && !!owner().ownerScope);
      const visible = createMemo(() => active() && installedID() === captured.appInstanceID && !!current());
      const admittedAuthority = createMemo(() => current() ? authority() : false);
      const canManage = createMemo(() => !!current() && owner().canManage);
      return <AppConnectionsDialog embedded open refreshRevision={refresh()} visible={visible()}
        item={item() ?? captured} ownerScope={installedOwnerScope} authorityKey={admittedAuthority()}
        canManage={canManage()} api={owner().api} onOpenChange={() => {}} />;
    }}</For>}</Show>
    <Show when={props.resource && !installedID()}>
      <Show when={drafts.loading || preview.loading}><p role="status" class="text-sm text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
      <Show when={!drafts.error && !drafts.loading && !preview.loading && !confirmed()}><p role="alert" class="text-sm text-destructive">{i18n.t(selectedDraft() && previewData() && !previewData()?.appInstanceID ? 'settings.apps.previewEmpty' : 'settings.targetUnavailable')}</p></Show>
    </Show>
    <For each={visited()}>{entry => <div hidden={exactKey() !== entry.key || !props.resource} class="min-w-0">
      <AppAuthorAccess workspaceID={entry.target.workspaceID} appInstanceID={entry.target.appInstanceID}
        embeddedConnections visible={active() && exactKey() === entry.key && !!props.resource}
        authorityKey={authority()} refreshRevision={refresh()} canManage={!!authority() && ctx.canAdmin()} />
    </div>}</For>
  </div>;
}
