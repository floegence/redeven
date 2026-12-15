import { For, Show, createEffect, createSignal, onCleanup, untrack } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../../i18n';
import { fetchLocalApiJSON } from '../../services/localApi';
import { desktopShellBridgeAvailable, getDesktopStorageLocations } from '../../services/desktopShellBridge';
import { CopyButton } from './SettingsPrimitives';
import { storageActionLabel, storageDestination, type StorageDestination, type StorageEntry } from './storageOverview';

type Binding = Readonly<{ id: string; owner: string; path: string; role: string; backup: string }>;
type Page = Readonly<{ entries: readonly Binding[]; next_cursor: string }>;
export function StorageLocations(props: { active: boolean; scope: string; onManage: (destination: StorageDestination) => void }) {
  const i18n = useI18n();
  const [source, setSource] = createSignal('workflows');
  const [pages, setPages] = createSignal<Page[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let epoch = 0;
  let abort: AbortController | undefined;
  const t = (key: string) => i18n.t(`storage.placement.${key}` as Parameters<typeof i18n.t>[0]);
  const load = async (cursor = '') => {
    if (!props.active || loading()) return;
    const current = epoch;
    abort = new AbortController(); setLoading(true); setFailed(false);
    try {
      const page = source() === 'desktop' ? { entries: await getDesktopStorageLocations(), next_cursor: '' }
        : await fetchLocalApiJSON<Page>(`/_redeven_proxy/api/storage/locations?source=${source()}&cursor=${encodeURIComponent(cursor)}`, { method: 'GET', signal: abort.signal });
      if (current === epoch && props.active) setPages(previous => cursor ? [...previous, page] : [page]);
    } catch { if (current === epoch) setFailed(true); }
    finally { if (current === epoch) setLoading(false); }
  };
  createEffect(() => {
    void props.scope; void source();
    epoch++; abort?.abort(); setPages([]); setLoading(false); setFailed(false);
    if (props.active) untrack(() => void load());
  });
  onCleanup(() => { epoch++; abort?.abort(); });
  const next = () => pages().at(-1)?.next_cursor ?? '';
  const owner = (item: Binding) => i18n.t(`storage.owners.${item.owner}` as Parameters<typeof i18n.t>[0]);
  const destination = (item: Binding) => storageDestination({ id: item.owner } as StorageEntry);
  return <section class="storage-bound-locations">
    <label class="storage-source"><span>{t('externalLocations')}</span><select value={source()} onChange={event => setSource(event.currentTarget.value)}>
      <For each={['workflows', 'publications', 'runs', 'services', 'mcp', 'skills', 'browser', 'installation', ...(desktopShellBridgeAvailable() ? ['desktop'] : [])]}>{id => <option value={id}>{t(id)}</option>}</For>
    </select></label>
    <p class="storage-overview-note">{t('externalNote')}</p>
    <For each={pages().flatMap(page => page.entries)}>{item => <article class="storage-binding">
      <div class="storage-detail-heading"><strong>{owner(item)}</strong><span>{t(item.role)}</span></div>
      <div class="storage-detail-location"><code>{item.path}</code><CopyButton value={item.path} /></div>
      <div class="storage-detail-footer"><span>{t('backupLabel')}: {t(item.backup)}</span><Show when={destination(item)}>{target => <Button size="sm" variant="outline" disabled={!props.active} onClick={() => props.onManage(target())}>{storageActionLabel(i18n, target(), owner(item))}</Button>}</Show></div>
    </article>}</For>
    <Show when={loading()}><p role="status">{i18n.t('storage.loading')}</p></Show>
    <Show when={failed()}><p role="alert">{i18n.t('storage.failed')}</p><Button variant="outline" onClick={() => void load(next())}>{i18n.t('common.actions.retry')}</Button></Show>
    <Show when={!loading() && !failed() && pages().length && !pages().some(page => page.entries.length)}><p>{i18n.t('storage.absent')}</p></Show>
    <Show when={next() && !failed()}><Button variant="outline" disabled={loading()} onClick={() => void load(next())}>{i18n.t('storage.loadMore')}</Button></Show>
  </section>;
}
