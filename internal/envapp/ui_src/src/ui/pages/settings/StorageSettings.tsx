import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup, untrack } from 'solid-js';
import { Button, SettingsList } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, RefreshIcon, Database, Folder, Code, Terminal, Shield, Globe, Zap, FileCode } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../../i18n';
import { fetchLocalApiJSON } from '../../services/localApi';
import { CopyButton, SettingsSection } from './SettingsPrimitives';
import { formatStorageBytes, groupStorageEntries, isFlowerStorageEntry, orderStorageEntries, storageActionLabel, storageDestination, type StorageDestination, type StorageEntry, type StorageSnapshot } from './storageOverview';
import { FlowerIcon } from '../../icons/FlowerIcon';
import { Dynamic } from 'solid-js/web';
import './storage-overview.css';
import { StorageHelp, storagePartHelp } from './StorageHelp';
import { Tooltip } from '../../primitives/Tooltip';
import { StorageTasks, StorageCaches } from './StorageManagement';
import { StorageLocations } from './StorageLocations';

const ownerIcon = (id: string) => {
  if (id === 'flower') return FlowerIcon;
  if (['credentials', 'audit'].includes(id)) return Shield;
  if (['task_files', 'favorites'].includes(id)) return Folder;
  if (['apps', 'app_drafts', 'services', 'service_registry', 'code'].includes(id)) return Code;
  if (id === 'terminal') return Terminal;
  if (id === 'computer') return Globe;
  if (['skills', 'automation'].includes(id)) return Zap;
  if (id === 'configuration') return FileCode;
  return Database;
};

export function StorageSettings(props: { canAdmin: boolean; unavailable?: 'disconnected' | 'loading' | 'failed'; canClean?: boolean; active: boolean; scope: string; onManage: (destination: StorageDestination) => void }) {
  const i18n = useI18n();
  const [view, setView] = createSignal<"environment" | "device" | "external">("environment");
  const [snapshot, setSnapshot] = createSignal<StorageSnapshot | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [expanded, setExpanded] = createSignal<string | null>(null);
  const [order, setOrder] = createSignal<string[]>([]);
  let epoch = 0;
  let abort: AbortController | undefined;
  let poll: ReturnType<typeof setTimeout> | undefined;
  let attempted = false;
  const authorized = () => props.canAdmin && !props.unavailable;
  const allowed = () => authorized() && props.active;
  const unavailableMessage = () => {
    switch (props.unavailable) {
      case 'disconnected': return i18n.t('settingsDesign.reconnectStorage');
      case 'loading': return i18n.t('floeControls.loading');
      case 'failed': return i18n.t('settingsDesign.settingsReadFailed');
      default: return i18n.t('storage.adminOnly');
    }
  };
  const stop = () => { epoch++; abort?.abort(); clearTimeout(poll); };
  const load = async (refresh = false) => {
    if (!allowed() || loading() || view() === "external") return;
    clearTimeout(poll);
    const current = epoch;
    attempted = true;
    abort = new AbortController();
    setLoading(true); setFailed(false);
    try {
      const result = await fetchLocalApiJSON<StorageSnapshot>(`/_redeven_proxy/api/storage${view() === "device" ? `?scope=device${refresh ? "&refresh=1" : ""}` : refresh ? "?refresh=1" : ""}`, { method: 'GET', signal: abort.signal });
      if (current !== epoch || !allowed()) return;
      setSnapshot(result);
      if (result.scanning) poll = setTimeout(() => void load(), 750);
    } catch { if (current === epoch && allowed()) setFailed(true); }
    finally { if (current === epoch) setLoading(false); }
  };
  // IMPORTANT: Retained pages are not read authority. Scope/access loss clears
  // sensitive paths; hiding aborts in-flight reads and cannot publish a late reply.
  createEffect(() => {
    void props.scope; void authorized(); void view();
    stop(); attempted = false;
    setSnapshot(null); setOrder([]); setExpanded(null); setLoading(false); setFailed(false);
  });
  createEffect(() => {
    void props.scope; void view();
    if (!props.active) { stop(); attempted = false; setLoading(false); return; }
    if (authorized()) untrack(() => { if (!attempted) void load(); });
  });
  onCleanup(stop);
  createEffect(() => {
    const value = snapshot();
    const selected = expanded();
    if (!value) return;
    // Keep rows and focus in place during a scan or while inspecting a location.
    if (!untrack(order).length || (!value.scanning && !selected)) setOrder(orderStorageEntries(groupStorageEntries(value.entries)).map(entry => entry.id));
  });
  const grouped = createMemo(() => groupStorageEntries(snapshot()?.entries ?? []));
  const byID = createMemo(() => new Map(grouped().map(entry => [entry.id, entry])));
  const observed = createMemo<string[]>((previous) => order().filter(id => { const entry = byID().get(id); return !!entry && (entry.present || !entry.complete || (expanded() === id && previous.includes(id))); }), []);
  const absent = createMemo(() => order().filter(id => !observed().includes(id)));
  const max = createMemo(() => Math.max(1, ...[...byID().values()].filter(entry => entry.complete).map(entry => entry.bytes)));
  const label = (group: 'owners' | 'kinds', key: string) => i18n.t(`storage.${group}.${key}` as Parameters<typeof i18n.t>[0]);
  const bytes = (value: number) => formatStorageBytes(value, i18n.locale());
  const time = (value: number) => new Intl.DateTimeFormat(i18n.locale(), { dateStyle: 'short', timeStyle: 'short' }).format(value);
  const pending = (entry: StorageEntry) => entry.sampled_at === 0;
  const size = (entry: StorageEntry) => pending(entry) ? i18n.t('storage.waiting') : !entry.complete ? i18n.t('storage.unavailable')
    : !entry.present ? i18n.t('storage.absent') : bytes(entry.bytes);
  const UsageRow = (row: { id: string }) => {
    const entry = () => byID().get(row.id)!;
    const open = () => expanded() === row.id;
    const detailID = createUniqueId();
    const [tasksOpen, setTasksOpen] = createSignal(false);
    const ownerHelp = () => ['containers', 'access', 'access_identity', 'tls', 'web_entry', 'gateway', 'catalog', 'shared', 'device_cache', 'installations', 'tools', 'gateways', 'maintenance', 'device_runtime'].includes(row.id) ? i18n.t('storage.help.ownedItem', { owner: label('owners', row.id) }) : i18n.t(`storage.help.owners.${row.id}` as Parameters<typeof i18n.t>[0]);
    return <li class="storage-usage-row" data-expanded={open()}>
      <Tooltip content={ownerHelp()} disabled={!allowed()} anchorClass="storage-owner-hint" class="storage-help-tooltip">
      <Button variant="ghost" class="storage-usage-main storage-usage-link" disabled={!allowed()} aria-expanded={open()} aria-controls={detailID}
        onClick={() => setExpanded(open() ? null : row.id)} aria-label={i18n.t('storage.viewDetails', { owner: label('owners', row.id) })}>
        <span class="storage-usage-icon" data-owner={row.id}><Dynamic component={ownerIcon(row.id)} /></span>
        <span class="storage-usage-name">{label('owners', row.id)}</span>
        <span class="storage-usage-measure"><span class="storage-usage-size">{size(entry())}</span>
          <Show when={entry().complete && entry().present && entry().bytes > 0}><span class="storage-usage-track" aria-hidden="true"><span style={{ width: `${entry().bytes / max() * 100}%` }} /></span></Show>
        </span>
        <span class="storage-usage-action"><ChevronRight aria-hidden="true" /></span>
      </Button></Tooltip>
      <Show when={open()}><section id={detailID} class="storage-detail" aria-label={i18n.t('storage.detailsFor', { owner: label('owners', row.id) })}>
        <div class="storage-detail-heading"><h3><StorageHelp label={i18n.t('storage.breakdown')} content={ownerHelp()} active={allowed()} /></h3><StorageHelp label={label('kinds', entry().kind)} content={i18n.t(`storage.help.kinds.${entry().kind}` as Parameters<typeof i18n.t>[0])} active={allowed()} /></div>
        <Show when={entry().complete && !pending(entry())} fallback={<p class="storage-overview-note">{i18n.t(pending(entry()) ? 'storage.pendingDetail' : 'storage.unavailableDetail')}</p>}>
          <dl class="storage-detail-metrics">
            <div><dt><StorageHelp label={i18n.t('storage.fileSize')} content={i18n.t('storage.measurementNote')} active={allowed()} /></dt><dd>{bytes(entry().bytes)}</dd></div>
            <div><dt><StorageHelp label={i18n.t('storage.files')} content={i18n.t('storage.help.files')} active={allowed()} /></dt><dd>{entry().files.toLocaleString(i18n.locale())}</dd></div>
            <div><dt><StorageHelp label={i18n.t('storage.folders')} content={i18n.t('storage.help.folders')} active={allowed()} /></dt><dd>{entry().directories.toLocaleString(i18n.locale())}</dd></div>
          </dl>
          <Show when={row.id !== 'flower'}><Show when={entry().parts?.length} fallback={<p class="storage-overview-note">{i18n.t(entry().present ? 'storage.noChildren' : 'storage.absent')}</p>}>
            <div class="storage-parts"><For each={entry().parts}>{part => <div class="storage-part">
              <span class="storage-part-name"><Dynamic component={part.kind === 'directory' ? Folder : FileCode} /><StorageHelp label={part.name} content={i18n.t(storagePartHelp(row.id, part.name), { owner: label('owners', row.id) })} active={allowed()} /></span>
              <span class="storage-part-size">{bytes(part.bytes)}</span>
              <span class="storage-part-track" aria-hidden="true"><span style={{ width: `${part.bytes / Math.max(1, entry().bytes) * 100}%` }} /></span>
            </div>}</For>
              <Show when={entry().other_count > 0}><div class="storage-part storage-part-other"><StorageHelp label={i18n.t('storage.otherItems', { count: entry().other_count })} content={i18n.t('storage.help.otherItems')} active={allowed()} /><span class="storage-part-size">{bytes(entry().other_bytes)}</span></div></Show>
            </div>
          </Show></Show>
        </Show>
        <Show when={row.id === 'flower'}>
          <div class="storage-flower-locations"><For each={snapshot()?.entries.filter(isFlowerStorageEntry)}>{item => <div data-storage-component={item.id}><div><strong>
            <StorageHelp label={i18n.t(item.id === 'flower' ? 'storage.conversationData' : item.id === 'flower_media' ? 'storage.retainedImages' : 'storage.workingFiles')}
              content={i18n.t(item.id === 'flower' ? 'storage.help.kinds.persistent' : item.id === 'flower_media' ? 'storage.help.keyframes' : 'storage.workingCleanupScope')} active={allowed()} />
          </strong><span>{size(item)}</span></div><div class="storage-flower-location-path"><code>{item.path}</code><CopyButton value={item.path} /></div></div>}</For></div>
          <Button variant="outline" class="storage-threads-disclosure" aria-expanded={tasksOpen()} onClick={() => setTasksOpen(!tasksOpen())}>{i18n.t('storage.workingFilesByThread')}<ChevronRight class="size-4" /></Button>
          <Show when={tasksOpen()}><StorageTasks active={allowed()} scope={props.scope} canClean={!!props.canClean} onManage={props.onManage} onChanged={() => void load(true)} /></Show>
        </Show>
        <Show when={row.id === 'computer' || row.id === 'cache'}><StorageCaches owner={row.id as 'computer' | 'cache'} active={allowed()} scope={props.scope} canClean={!!props.canClean} onManage={props.onManage} onChanged={() => void load(true)} /></Show>
        <Show when={row.id !== 'flower'}><For each={[entry().path, ...(entry().related_paths ?? [])]}>{path => <div class="storage-detail-location"><code>{path}</code><CopyButton value={path} /></div>}</For></Show>
        <p class="storage-overview-note">{i18n.t('storage.placement.backupLabel')}: {i18n.t(`storage.placement.${entry().backup}` as Parameters<typeof i18n.t>[0])}</p>
        <div class="storage-detail-footer"><span><Show when={entry().sampled_at}><StorageHelp label={i18n.t('storage.updatedAt', { time: time(entry().sampled_at) })} content={i18n.t('storage.help.inspect')} active={allowed()} /></Show></span>
          <Show when={storageDestination(entry())}>{destination => <Button size="sm" variant="outline" disabled={!allowed()}
            onClick={() => { if (allowed()) props.onManage(destination()); }}>{storageActionLabel(i18n, destination(), label('owners', row.id))}<ChevronRight class="size-3.5" /></Button>}</Show>
        </div>
      </section></Show>
    </li>;
  };
  return <SettingsSection variant="page" title={i18n.t('storage.title')}>
    <div class="storage-overview">
      <Show when={authorized()} fallback={<p role="status" class="storage-overview-note">{unavailableMessage()}</p>}>
      <nav class="storage-view-tabs" aria-label={i18n.t('storage.title')}><For each={['environment', 'device', 'external'] as const}>{id => <Button variant={view() === id ? 'secondary' : 'ghost'} aria-pressed={view() === id} onClick={() => setView(id)}>{i18n.t(id === 'environment' ? 'storage.environmentData' : id === 'device' ? 'storage.placement.deviceData' : 'storage.placement.externalLocations')}</Button>}</For></nav>
      <Show when={view() !== 'external'} fallback={<StorageLocations active={allowed()} scope={props.scope} onManage={props.onManage} />}>
        <div class="storage-overview-heading"><div><h2>{i18n.t('storage.usage')}</h2></div>
          <Tooltip content={i18n.t('storage.help.inspect')} disabled={!allowed()} class="storage-help-tooltip"><Button size="icon" variant="ghost" icon={RefreshIcon} disabled={!allowed() || loading() || (!!snapshot()?.scanning && !failed())} aria-label={i18n.t('storage.inspect')} onClick={() => void load(true)} /></Tooltip>
        </div>
        <Show when={failed()}><div class="storage-error" role="alert"><span>{i18n.t('storage.failed')}</span><Button size="sm" variant="outline" onClick={() => void load()} disabled={loading() || !allowed()}>{i18n.t('common.actions.retry')}</Button></div></Show>
        <Show when={snapshot() || !failed()}>
        <div class="storage-capacity">
          <div class="storage-capacity-top"><span class="storage-capacity-icon"><Database /></span><StorageHelp label={i18n.t('storage.diskCapacity')} content={i18n.t('storage.diskScope')} active={allowed()} /></div>
          <Show when={snapshot()?.volume} fallback={<p class="storage-overview-note">{i18n.t(snapshot() ? 'storage.unavailable' : 'storage.loading')}</p>}>{volume => <>
            <div class="storage-capacity-values"><div><strong>{bytes(volume().free)}</strong><span>{i18n.t('storage.available')}</span></div><span>{i18n.t('storage.diskTotal', { size: bytes(volume().total) })}</span></div>
            <div class="storage-capacity-track" aria-hidden="true"><span style={{ width: `${Math.min(100, volume().used / Math.max(1, volume().total) * 100)}%` }} /></div>
          </>}</Show>
          <p>{i18n.t('storage.diskScope')}</p>
        </div>
        <div class="storage-list-heading"><h3><StorageHelp label={i18n.t(view() === 'device' ? 'storage.placement.deviceData' : 'storage.environmentData')} content={i18n.t('storage.scope')} active={allowed()} /></h3><span role="status">
          {failed() ? i18n.t('storage.paused') : snapshot()?.scanning ? i18n.t('storage.progress', { count: snapshot()!.completed, total: snapshot()!.entries.length })
            : snapshot()?.sampled_at ? i18n.t('storage.updatedAt', { time: time(snapshot()!.sampled_at) }) : loading() ? i18n.t('storage.loading') : ''}
        </span></div>
        <Show when={snapshot()} fallback={<div class="storage-skeleton" aria-hidden="true"><For each={[1, 2, 3, 4]}>{() => <div><span /><span /><span /></div>}</For></div>}>
          {/* IMPORTANT: Only completed location measurements produce numbers and
              bars. Failed reads stay unavailable; no partial prefix is a size. */}
          <Show when={observed().length}><SettingsList class="storage-usage-group"><ul class="storage-usage-list"><For each={observed()}>{id => <UsageRow id={id} />}</For></ul></SettingsList></Show>
          <Show when={absent().length}><details class="storage-overview-details"><summary>{i18n.t('storage.absent')} <span>{absent().length}</span></summary><SettingsList class="storage-usage-group"><ul class="storage-usage-list"><For each={absent()}>{id => <UsageRow id={id} />}</For></ul></SettingsList></details></Show>
          <p class="storage-overview-footnote">{i18n.t('storage.measurementNote')}</p>
        </Show>
        </Show>
      </Show>
      </Show>
    </div>
  </SettingsSection>;
}
