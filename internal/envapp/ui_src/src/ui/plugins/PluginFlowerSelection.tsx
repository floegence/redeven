import { For, Show, createEffect, createSignal, onCleanup, onMount, type Accessor } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';
import type { ConfirmationQueueEntry, PluginConfirmationQueue } from './PluginConfirmationQueue';
import './pluginReviewDialog.css';

const endpoint = '/_redeven_proxy/api/plugins/flower/selection';
type Candidate = { id: string; title: string };
export default function PluginFlowerSelection(props: { entry: ConfirmationQueueEntry; queue: PluginConfirmationQueue; onPresented: () => void; approvalArmed: Accessor<boolean> }) {
  const i18n = useI18n();
  const params = props.entry.intent.params ?? {};
  const scope = { installation: props.entry.owner.pluginInstanceID, binding_id: String(params.binding_id ?? '') };
  const [query, setQuery] = createSignal('');
  const [items, setItems] = createSignal<Candidate[]>([]);
  const [selected, select] = createSignal('');
  const [next, setNext] = createSignal('');
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal('');
  const [retryRead, setRetryRead] = createSignal(false);
  const life = new AbortController();
  let search: AbortController;
  onCleanup(() => life.abort());
  onMount(props.onPresented);
  async function read(text: string, signal: AbortSignal, cursor = '') {
    setLoading(true); setError(''); setRetryRead(false);
    try {
      const page = await fetchSessionJSON<{items: Candidate[]; next_cursor?: string}>(`${endpoint}?${new URLSearchParams({...scope, query: text, cursor})}`, {method: 'GET', signal});
      if (!signal.aborted) { setItems(previous => cursor ? [...previous, ...page.items] : page.items); setNext(page.next_cursor ?? ''); }
    } catch (e) {
      if (!signal.aborted) {
        const status = Number((e as {status?: number} | null)?.status);
        setRetryRead(!status || status === 409 || status === 429 || status >= 500);
        setError(i18n.t('storage.threadLoadFailed'));
      }
    }
    finally { if (!signal.aborted) setLoading(false); }
  }
  createEffect(() => {
    const text = query(); search = new AbortController(); const controller = search;
    select(''); setItems([]); setNext(''); setLoading(true); setError(''); setRetryRead(false);
    const timer = window.setTimeout(() => void read(text, controller.signal), text ? 160 : 0);
    onCleanup(() => { window.clearTimeout(timer); controller.abort(); });
  });
  const cancel = () => { if (!saving()) props.queue.dismissActive(props.entry.id); };
  const reload = () => { select(''); setItems([]); setNext(''); void read(query(), search.signal); };
  async function confirm() {
    if (!selected() || saving() || !props.approvalArmed() || !props.entry.owner.canConfirm()) return;
    setSaving(true); setError(''); setRetryRead(false);
    try {
      // Preparation alone grants nothing. The bridge consumes it on exact confirmed dispatch.
      await fetchSessionJSON(endpoint, { method: 'PUT', signal: life.signal, body: JSON.stringify({...scope, request_hash: props.entry.intent.requestHash, request_id: params.request_id, access: params.access, thread_id: selected()}) });
      if (!life.signal.aborted) props.queue.approveActive(props.entry.id);
    } catch { if (!life.signal.aborted) setError(i18n.t('uiCopy.pluginFlower.pickFailed')); }
    finally { setSaving(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open) cancel(); }} title={i18n.t('uiCopy.pluginFlower.pickTitle')} class="plugin-review-dialog bg-background"
    footer={<div class="flex justify-end gap-2"><Button variant="outline" disabled={saving()} onClick={cancel}>{i18n.t('common.actions.cancel')}</Button><Button loading={saving()} disabled={!selected() || !props.approvalArmed()} onClick={() => void confirm()}>{i18n.t('common.actions.confirm')}</Button></div>}>
    <div class="space-y-3"><p class="text-sm"><strong>{props.entry.owner.displayName || props.entry.owner.pluginID}</strong>{' · '}{i18n.t(params.access === 'continue' ? 'uiCopy.pluginFlower.pickContinue' : 'uiCopy.pluginFlower.pickRead')}</p>
      <input type="search" class="w-full rounded-md border bg-background px-3 py-2 text-sm" aria-label={i18n.t('shell.flowerCompanion.threadSwitcher.searchPlaceholder')} placeholder={i18n.t('shell.flowerCompanion.threadSwitcher.searchPlaceholder')} value={query()} disabled={saving()} onInput={e => setQuery(e.currentTarget.value)} />
      <fieldset disabled={saving()} class="plugin-review-thread-list"><For each={items()}>{item => <label class="flex cursor-pointer items-center gap-3 border-b px-2 py-2.5 text-sm hover:bg-muted" classList={{ 'bg-muted': selected() === item.id }}><input type="radio" name="flower-thread" checked={selected() === item.id} onChange={() => select(item.id)} /><span class="min-w-0 break-words">{item.title || i18n.t('storage.untitledThread')}</span></label>}</For>
      <Show when={next() && !error()}><Button variant="ghost" disabled={loading()} onClick={() => void read(query(), search.signal, next())}>{i18n.t('storage.loadMore')}</Button></Show></fieldset>
      <Show when={loading()}><p role="status" class="text-sm text-muted-foreground">{i18n.t('common.status.loading')}</p></Show><Show when={!loading() && !items().length && !error()}><p role="status" class="text-sm text-muted-foreground">{i18n.t('shell.flowerCompanion.threadSwitcher.empty')}</p></Show><Show when={error()}><div class="flex items-center justify-between gap-2"><p role="alert" class="text-sm text-destructive">{error()}</p><Show when={retryRead()}><Button size="sm" variant="outline" onClick={reload}>{i18n.t('common.actions.retry')}</Button></Show></div></Show>
    </div></Dialog>;
}
