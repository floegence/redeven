import { For, Show, createEffect, createSignal, onCleanup, untrack, useContext } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, RefreshIcon } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../../i18n';
import { fetchLocalApiJSON, LocalApiError } from '../../services/localApi';
import { DownloadContext } from '../../downloads/DownloadContext';
import { ConfirmDialog } from '../../primitives/EnvAppModal';
import { StorageHelp } from './StorageHelp';
import { CopyButton } from './SettingsPrimitives';
import { formatStorageBytes, type StorageCache, type StorageDestination, type StorageTask, type StorageTaskPage } from './storageOverview';

type ManagementProps = { active: boolean; scope: string; canClean: boolean; onChanged: () => void; onManage: (destination: StorageDestination) => void };

export function StorageTasks(props: ManagementProps) {
  const i18n = useI18n();
  const downloads = useContext(DownloadContext);
  const downloading = (id: string) => downloads?.tasks().some(task => task.command.source.kind === 'flower_file' && task.command.source.threadID === id && !['completed', 'failed', 'canceled'].includes(task.status)) ?? false;
  const [items, setItems] = createSignal<readonly StorageTask[]>([]);
  const [cursor, setCursor] = createSignal('');
  const [loading, setLoading] = createSignal(false), [failed, setFailed] = createSignal(false);
  const [selected, setSelected] = createSignal<StorageTask | null>(null);
  const [cleaning, setCleaning] = createSignal(false), [outcome, setOutcome] = createSignal<'success' | 'unknown' | 'busy' | null>(null);
  let epoch = 0, abort: AbortController | undefined;
  let retryMore = false;
  const load = async (more = false) => {
    if (!props.active || loading()) return;
    const current = epoch;
    retryMore = more;
    const retainCount = more ? 0 : items().length;
    abort = new AbortController(); setLoading(true); setFailed(false);
    try {
      const refreshed: StorageTask[] = [];
      let next = more ? cursor() : '';
      do {
        const result = await fetchLocalApiJSON<StorageTaskPage>(`/_redeven_proxy/api/storage/tasks${next ? `?cursor=${encodeURIComponent(next)}` : ''}`, { method: 'GET', signal: abort.signal });
        if (current !== epoch || !props.active) return;
        if (result.next_cursor && result.next_cursor === next) throw new Error('Repeated storage cursor');
        refreshed.push(...result.entries); next = result.next_cursor;
      } while (!more && next && refreshed.length < retainCount);
      setItems(previous => more ? [...previous, ...refreshed.filter(entry => !previous.some(item => item.id === entry.id))] : refreshed);
      setCursor(next);
    } catch { if (current === epoch && props.active) setFailed(true); }
    finally { if (current === epoch) setLoading(false); }
  };
  createEffect(() => {
    void props.scope; const active = props.active;
    epoch++; abort?.abort(); setLoading(false); setSelected(null); setCleaning(false); setOutcome(null);
    setItems([]); setCursor(''); setFailed(false);
    if (active) untrack(() => void load());
  });
  createEffect(() => { if (!props.canClean) setSelected(null); });
  onCleanup(() => { epoch++; abort?.abort(); });
  const clean = async () => {
    const item = selected(), current = epoch;
    if (!item || !item.can_clean || !props.active || !props.canClean || cleaning()) return;
    if (downloading(item.id)) { setOutcome('busy'); setSelected(null); return; }
    setCleaning(true); setOutcome(null);
    try {
      await fetchLocalApiJSON(`/_redeven_proxy/api/ai/threads/${encodeURIComponent(item.id)}/task-files`, { method: 'DELETE' });
      if (current === epoch && props.active) { setOutcome('success'); props.onChanged(); void load(); }
    } catch (error) {
      if (current === epoch && props.active) { setOutcome(error instanceof LocalApiError && error.code === 'TASK_FILES_IN_USE' ? 'busy' : 'unknown'); props.onChanged(); void load(); }
    } finally { if (current === epoch) { setCleaning(false); setSelected(null); } }
  };
  const title = (item: StorageTask) => item.available ? item.title || i18n.t('storage.untitledThread') : i18n.t('storage.threadUnavailable');
  return <div class="storage-management">
    <div class="storage-detail-heading"><h4><StorageHelp label={i18n.t('storage.conversations')} content={i18n.t('storage.workingCleanupScope')} active={props.active} /></h4><Button size="icon" variant="ghost" icon={RefreshIcon} aria-label={i18n.t('storage.refreshThreads')} disabled={loading() || cleaning()} onClick={() => void load()} /></div>
    <Show when={outcome()}><p role={outcome() === 'success' ? 'status' : 'alert'} class="storage-management-message">{i18n.t(outcome() === 'success' ? 'storage.workingCleaned' : outcome() === 'busy' ? 'flowerSurface.taskFiles.busy' : 'storage.cleanupUnconfirmed')}</p></Show>
    <Show when={failed()}><div role="alert" class="storage-error"><span>{i18n.t('storage.threadLoadFailed')}</span><Button size="sm" variant="outline" disabled={loading()} onClick={() => void load(retryMore)}>{i18n.t('common.actions.retry')}</Button></div></Show>
    <ul class="storage-task-list"><For each={items()}>{item => <li>
      <div class="storage-task-heading"><Button variant="ghost" class="storage-task-open" disabled={!item.available || !props.active} onClick={() => props.onManage({ kind: 'thread', threadID: item.id, ...(item.tessiven_canvas_id ? { tessivenCanvasID: item.tessiven_canvas_id } : {}) })} aria-label={i18n.t('storage.openThread', { title: title(item) })}><span>{title(item)}</span><ChevronRight /></Button><span>{item.complete ? formatStorageBytes(item.bytes, i18n.locale()) : i18n.t('storage.unavailable')}</span></div>
      <div class="storage-task-meta"><code title={item.id}>{item.id}</code><CopyButton value={item.id} /><Show when={item.available && item.complete && item.files > 0}><span class="storage-clean-action"><Button size="sm" variant="ghost" disabled={!props.canClean || !item.can_clean || downloading(item.id) || cleaning() || loading()} onClick={() => setSelected(item)}>{i18n.t('storage.clearWorkingFiles')}</Button><StorageHelp iconOnly label={`${i18n.t('storage.clearWorkingFiles')} · ${title(item)}`} active={props.active} content={i18n.t(!props.canClean ? 'storage.help.permission' : !item.can_clean || downloading(item.id) ? 'flowerSurface.taskFiles.busy' : cleaning() || loading() ? 'storage.loading' : 'storage.workingCleanupScope')} /></span></Show></div>
      <Show when={props.canClean && item.available && (!item.can_clean || downloading(item.id)) && item.files > 0}><p class="storage-overview-note">{i18n.t('flowerSurface.taskFiles.busy')}</p></Show>
    </li>}</For></ul>
    <Show when={loading()}><p role="status" class="storage-overview-note">{i18n.t('storage.loading')}</p></Show>
    <Show when={!loading() && !failed() && !items().length}><p class="storage-overview-note">{i18n.t('storage.noWorkingFiles')}</p></Show>
    <Show when={cursor()}><Button size="sm" variant="outline" disabled={loading()} onClick={() => void load(true)}>{i18n.t('storage.loadMore')}</Button></Show>
    <ConfirmDialog open={props.active && !!selected()} onOpenChange={open => { if (!open && !cleaning()) setSelected(null); }} title={i18n.t('storage.clearWorkingFiles')} confirmText={i18n.t('storage.clearWorkingFiles')} cancelText={i18n.t('common.actions.cancel')} variant="destructive" loading={cleaning()} onConfirm={() => void clean()}>
      <Show when={selected()}>{item => <>
        <p class="storage-confirm-target">{title(item())}</p>
        <code class="block select-text break-all text-xs">{item().id}</code>
        <dl class="my-3 flex flex-wrap gap-x-6 gap-y-1 text-xs">
          <div class="flex gap-2"><dt class="text-muted-foreground">{i18n.t('storage.files')}</dt><dd>{item().files.toLocaleString(i18n.locale())}</dd></div>
          <div class="flex gap-2"><dt class="text-muted-foreground">{i18n.t('storage.fileSize')}</dt><dd>{formatStorageBytes(item().bytes, i18n.locale())}</dd></div>
        </dl>
        <p>{i18n.t('storage.workingCleanupScope')}</p>
      </>}</Show>
    </ConfirmDialog>
  </div>;
}

export function StorageCaches(props: ManagementProps & { owner: 'computer' | 'cache' }) {
  const i18n = useI18n();
  const [items, setItems] = createSignal<readonly StorageCache[]>([]);
  const [loading, setLoading] = createSignal(false), [failed, setFailed] = createSignal(false);
  const [selected, setSelected] = createSignal<StorageCache | null>(null);
  const [cleaning, setCleaning] = createSignal(false);
  const [outcome, setOutcome] = createSignal<string | null>(null);
  const [unknown, setUnknown] = createSignal(false);
  let epoch = 0, abort: AbortController | undefined;
  const load = async () => {
    if (!props.active || loading()) return;
    const current = epoch; abort = new AbortController(); setLoading(true); setFailed(false);
    try {
      const result = await fetchLocalApiJSON<{ entries: readonly StorageCache[] }>('/_redeven_proxy/api/storage/caches', { method: 'GET', signal: abort.signal });
      if (current === epoch && props.active) { setItems(result.entries.filter(entry => entry.owner === props.owner)); setUnknown(false); }
    } catch { if (current === epoch && props.active) setFailed(true); }
    finally { if (current === epoch) setLoading(false); }
  };
  createEffect(() => {
    void props.scope; const active = props.active;
    epoch++; abort?.abort(); setLoading(false); setSelected(null); setCleaning(false); setOutcome(null); setUnknown(false); setItems([]); setFailed(false);
    if (active) untrack(() => void load());
  });
  createEffect(() => { if (!props.canClean) setSelected(null); });
  onCleanup(() => { epoch++; abort?.abort(); });
  const name = (item: StorageCache) => item.id === 'source-icons' ? i18n.t('storage.sourceIcons') : item.name || i18n.t('storage.browserCache');
  const clean = async () => {
    const item = selected(), current = epoch;
    if (!item || !props.active || !props.canClean || cleaning()) return;
    setCleaning(true); setOutcome(null);
    try {
      const result = await fetchLocalApiJSON<{ bytes: number }>('/_redeven_proxy/api/storage/caches', { method: 'POST', body: JSON.stringify({ id: item.id }) });
      if (current !== epoch || !props.active) return;
      setOutcome(i18n.t('storage.cacheCleaned', { size: formatStorageBytes(result.bytes, i18n.locale()) })); props.onChanged(); void load();
    } catch (error) {
      if (current !== epoch || !props.active) return;
      setUnknown(true); setOutcome(i18n.t(error instanceof LocalApiError && error.code === 'STORAGE_CACHE_IN_USE' && props.owner === 'computer' ? 'storage.cacheInUse' : 'storage.cleanupUnconfirmed')); props.onChanged();
    } finally { if (current === epoch) { setCleaning(false); setSelected(null); } }
  };
  return <div class="storage-management storage-cache-management">
    <div class="storage-detail-heading"><h4><StorageHelp label={i18n.t('storage.removableCaches')} content={i18n.t(props.owner === 'computer' ? 'storage.browserCleanupScope' : 'storage.iconCleanupScope')} active={props.active} /></h4><Button size="icon" variant="ghost" icon={RefreshIcon} disabled={loading() || cleaning()} aria-label={i18n.t('storage.refreshCaches')} onClick={() => void load()} /></div>
    <p class="storage-overview-note">{i18n.t(props.owner === 'computer' ? 'storage.browserCleanupScope' : 'storage.iconCleanupScope')}</p>
    <Show when={outcome()}><p role={unknown() ? 'alert' : 'status'} class="storage-management-message">{outcome()}</p></Show>
    <Show when={failed()}><div role="alert" class="storage-error"><span>{i18n.t('storage.cacheLoadFailed')}</span><Button size="sm" variant="outline" disabled={loading()} onClick={() => void load()}>{i18n.t('common.actions.retry')}</Button></div></Show>
    <ul class="storage-cache-list"><For each={items()}>{item => <li>
      <div><strong><StorageHelp label={name(item)} content={i18n.t(item.state === 'unavailable' ? 'storage.cacheLoadFailed' : item.state === 'in_use' ? 'storage.cacheInUse' : props.owner === 'computer' ? 'storage.browserCleanupScope' : 'storage.iconCleanupScope')} active={props.active} /></strong><span>{item.state === 'unavailable' ? i18n.t('storage.unavailable') : formatStorageBytes(item.bytes, i18n.locale())}</span>
        <Show when={item.state === 'in_use'}><p>{i18n.t('storage.cacheInUse')}</p></Show>
      </div>
      <Show when={item.state === 'ready' && item.files > 0}><span class="storage-clean-action"><Button size="sm" variant="outline" disabled={!props.canClean || cleaning() || loading() || unknown()} onClick={() => setSelected(item)}>{i18n.t('storage.clearCache')}</Button><StorageHelp iconOnly label={`${i18n.t('storage.clearCache')} · ${name(item)}`} active={props.active} content={i18n.t(!props.canClean ? 'storage.help.permission' : unknown() ? 'storage.cleanupUnconfirmed' : cleaning() || loading() ? 'storage.loading' : props.owner === 'computer' ? 'storage.browserCleanupScope' : 'storage.iconCleanupScope')} /></span></Show>
      <Show when={item.state === 'in_use'}><Button size="sm" variant="outline" onClick={() => props.onManage({ kind: 'settings', section: 'browser' })}>{i18n.t('storage.manageBrowsers')}</Button></Show>
    </li>}</For></ul>
    <Show when={loading()}><p role="status" class="storage-overview-note">{i18n.t('storage.loading')}</p></Show>
    <Show when={!loading() && !failed() && !items().length}><p class="storage-overview-note">{i18n.t('storage.noCaches')}</p></Show>
    <ConfirmDialog open={props.active && !!selected()} onOpenChange={open => { if (!open && !cleaning()) setSelected(null); }} title={i18n.t('storage.clearCache')} confirmText={i18n.t('storage.clearCache')} cancelText={i18n.t('common.actions.cancel')} loading={cleaning()} onConfirm={() => void clean()}>
      <p class="storage-confirm-target">{selected() ? name(selected()!) : ''}</p><p>{i18n.t(props.owner === 'computer' ? 'storage.browserCleanupScope' : 'storage.iconCleanupScope')}</p>
    </ConfirmDialog>
  </div>;
}
