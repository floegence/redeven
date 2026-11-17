import { For, Show, createMemo, createSignal, onMount, onCleanup, type JSX } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, ArrowRight, History, Plus, Refresh, Search } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { listPluginDrafts, type PluginDraft } from './pluginCreationApi';
import { PluginIcon } from './PluginPresentationPrimitives';
import './plugin-creation-workspace.css';
import './plugin-creation-history.css';

export function PluginDraftLibrary(props: { shellNavigation?: boolean; onOpen: (id: string) => void; onBack: () => void }): JSX.Element {
  const i18n = useI18n();
  const [history, setHistory] = createStore<{ drafts: readonly PluginDraft[] }>({ drafts: [] });
  const drafts = () => history.drafts;
  const [loading, setLoading] = createSignal(true);
  const [failed, setFailed] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const title = (draft: PluginDraft) => draft.title.trim() || i18n.t('uiCopy.plugin.creation.untitled');
  const workStatus = (draft: PluginDraft) => failed() ? 'unavailable' : draft.work_status ?? 'unavailable';
  const statusLabel = (draft: PluginDraft) => {
    switch (workStatus(draft)) {
      case 'running': return i18n.t('flowerChat.sidebar.status.running');
      case 'queued': return i18n.t('flowerChat.sidebar.status.queued');
      case 'waiting_user': return i18n.t('flowerChat.sidebar.status.waitingInput');
      case 'waiting_approval': return i18n.t('flowerChat.sidebar.status.waitingApproval');
      case 'success': return i18n.t('flowerChat.sidebar.status.done');
      case 'failed': return i18n.t('flowerChat.sidebar.status.failed');
      case 'canceled': return i18n.t('flowerChat.sidebar.status.canceled');
      case 'idle': return i18n.t('flowerChat.sidebar.status.idle');
      case 'preparing': return i18n.t('uiCopy.plugin.creation.preparingHistory');
      case 'deleting': return i18n.t('uiCopy.plugin.creation.deleting');
      default: return i18n.t('uiCopy.plugin.creation.statusUnavailable');
    }
  };
  const visibleDrafts = createMemo(() => {
    const search = query().trim().toLocaleLowerCase(i18n.locale());
    return drafts().filter(draft => draft.lifecycle !== 'deleted' && title(draft).toLocaleLowerCase(i18n.locale()).includes(search))
      .sort((left, right) => right.updated_at - left.updated_at || left.id.localeCompare(right.id));
  });
  const hasHistory = () => drafts().some(draft => draft.lifecycle !== 'deleted');
  let searchRef: HTMLInputElement | undefined;
  let disposed = false;
  let reading = false;
  const refetch = async (quiet = false) => {
    if (reading) return;
    reading = true;
    if (!quiet) setLoading(true);
    try {
      const values = await listPluginDrafts();
      if (!disposed) { setHistory('drafts', reconcile(values, { key: 'id' })); setFailed(false); }
    } catch {
      if (!disposed) setFailed(true);
    } finally {
      reading = false;
      if (!disposed) setLoading(false);
    }
  };
  const onFocus = () => { if (document.visibilityState === 'visible') void refetch(true); };
  let timer: ReturnType<typeof setInterval> | undefined;
  onMount(() => {
    void refetch();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    timer = setInterval(onFocus, 5000);
  });
  onCleanup(() => {
    disposed = true; clearInterval(timer);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onFocus);
  });
  const renderActions = () => <>
        <Button variant="ghost" size="icon" class="h-11 w-11 shrink-0 sm:h-8 sm:w-8" disabled={loading()} onClick={() => void refetch()} aria-label={i18n.t('common.actions.refresh')}>
          <Refresh class="h-3.5 w-3.5" />
        </Button>
        <Button size="sm" class="plugin-history-create shrink-0" onClick={() => props.onOpen('new')} aria-label={i18n.t('uiCopy.plugin.creationTitle')} title={i18n.t('uiCopy.plugin.creationTitle')}>
          <Plus class="h-3.5 w-3.5" /><span>{i18n.t('uiCopy.plugin.creationTitle')}</span>
        </Button>
  </>;
  return (
    <section class="redeven-plugin-creation-page plugin-creation-history" data-plugin-draft-library>
      <Show when={!props.shellNavigation}><header class="plugin-creation-toolbar">
        <Button variant="ghost" size="icon" class="h-11 w-11 shrink-0 sm:h-8 sm:w-8" onClick={props.onBack} aria-label={i18n.t('uiCopy.plugin.backToCenter')}>
          <ArrowLeft class="h-4 w-4" />
        </Button>
        <h1 class="min-w-0 flex-1 truncate text-[13px] font-medium" title={i18n.t('uiCopy.plugin.creation.drafts')}>{i18n.t('uiCopy.plugin.creation.drafts')}</h1>
        {renderActions()}
      </header></Show>
      <div class="plugin-history-scroll">
        <div class="plugin-history-content">
          <Show when={hasHistory() || props.shellNavigation}>
            <div class="plugin-history-tools" data-shell-navigation={props.shellNavigation}>
              <span class="plugin-history-order"><History class="h-3.5 w-3.5" aria-hidden="true" />{i18n.t('uiCopy.plugin.creation.recentlyEdited')}</span>
              <Show when={props.shellNavigation}><div class="plugin-history-actions">{renderActions()}</div></Show>
              <Show when={hasHistory()}>
                <div class="plugin-history-search-control"><Input ref={searchRef} type="search" value={query()} onInput={event => setQuery(event.currentTarget.value)}
                  aria-label={i18n.t('uiCopy.plugin.creation.searchHistory')} placeholder={i18n.t('uiCopy.plugin.creation.searchHistory')}
                  leftIcon={<Search class="h-3.5 w-3.5" />} class="plugin-history-search" /></div>
              </Show>
            </div>
          </Show>
          <Show when={failed()}>
            <div class="plugin-history-error" role="alert">
              <p>{i18n.t('uiCopy.plugin.creation.draftsLoadFailed')}</p>
              <Button variant="ghost" size="sm" onClick={() => void refetch()}>{i18n.t('common.actions.retry')}</Button>
            </div>
          </Show>
          <Show when={loading()}>
            <span role="status" class="sr-only">{i18n.t('common.status.loading')}</span>
            <Show when={!hasHistory()}>
              <div class="plugin-history-skeleton" aria-hidden="true"><For each={[1, 2, 3]}>{() => <div class="flex h-20 items-center gap-3 px-3 py-4"><span class="h-9 w-9 rounded-lg bg-muted" /><span class="flex w-2/3 max-w-56 flex-col gap-2.5"><span class="h-2.5 rounded bg-muted" /><span class="h-2 w-2/3 rounded bg-muted" /></span></div>}</For></div>
            </Show>
          </Show>
          <Show when={hasHistory()}>
            <ul class="plugin-history-list" aria-label={i18n.t('uiCopy.plugin.creation.drafts')} aria-busy={loading()}>
              <For each={visibleDrafts()}>{draft => (
                <li>
                  <button type="button" class="plugin-history-entry" data-plugin-history-entry={draft.id} onClick={() => props.onOpen(draft.id)}>
                    <PluginIcon item={{ iconURL: draft.icon_url }} class="plugin-history-mark" />
                    <span class="plugin-history-identity">
                      <span class="plugin-history-title" title={title(draft)} dir="auto">{title(draft)}</span>
                      <span class="plugin-history-meta">
                        <span class="plugin-history-status" data-status={workStatus(draft)} title={statusLabel(draft)}>
                          <i aria-hidden="true" /><span>{statusLabel(draft)}</span>
                        </span>
                        <span class="plugin-history-version" title={draft.version ? i18n.t('uiCopy.plugin.creation.historyVersion', { version: draft.version }) : i18n.t('uiCopy.plugin.creation.noHistoryVersion')}>
                          <Show when={draft.version} fallback={<span aria-label={i18n.t('uiCopy.plugin.creation.noHistoryVersion')}>—</span>}>
                            <span aria-label={i18n.t('uiCopy.plugin.creation.historyVersion', { version: draft.version ?? '' })}>v{draft.version}</span>
                          </Show>
                        </span>
                        <time class="plugin-history-time" dateTime={new Date(draft.updated_at).toISOString()}>
                          {i18n.formatDateTime(draft.updated_at, { dateStyle: 'medium', timeStyle: 'short' })}
                        </time>
                      </span>
                    </span>
                    <span class="plugin-history-action"><span>{draft.lifecycle === 'deleting' ? i18n.t('uiCopy.plugin.creation.deleting') : i18n.t('uiCopy.plugin.creation.continue')}</span><ArrowRight class="h-3.5 w-3.5 shrink-0" aria-hidden="true" /></span>
                  </button>
                </li>
              )}</For>
            </ul>
          </Show>
          <Show when={!loading() && !failed() && visibleDrafts().length === 0}>
            <div class="plugin-history-empty" role="status">
              <span class="plugin-history-empty-mark" aria-hidden="true"><Show when={hasHistory()} fallback={<History class="h-5 w-5" />}><Search class="h-5 w-5" /></Show></span>
              <p>{hasHistory() ? i18n.t('uiCopy.plugin.creation.noMatchingHistory') : i18n.t('uiCopy.plugin.creation.noDrafts')}</p>
              <Show when={hasHistory()} fallback={<Button variant="secondary" size="sm" onClick={() => props.onOpen('new')}><Plus class="h-3.5 w-3.5" />{i18n.t('uiCopy.plugin.creationTitle')}</Button>}>
                <Button variant="ghost" size="sm" onClick={() => { setQuery(''); searchRef?.focus(); }}>{i18n.t('uiCopy.plugin.creation.clearSearch')}</Button>
              </Show>
            </div>
          </Show>
        </div>
      </div>
    </section>
  );
}
