import { Check, Clock, Copy, Eye, FileText, Pencil } from '@floegence/floe-webapp-core/icons';
import { Show, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { writeTextToClipboard } from '../clipboard';
import type { FlowerSurfaceCopy } from '../copy';
import { formatMessageTime } from './FlowerQueuedMessage';

export type UserEditActions = {
  request: () => void;
  edit?: () => void;
  version?: () => void;
  busy?: boolean;
  reading?: boolean;
  syncing?: boolean;
};

export type UserMessageEditScope = {
  editing: (id: string) => boolean;
  actions: (entry: Extract<import('../flowerTimelineProjection').FlowerTimelineEntry, {type: 'message'}>, latest: boolean) => UserEditActions | undefined;
  editor: () => JSX.Element;
};

export function FlowerUserMessageActions(props: {
  id?: string; createdAt: number; labels: FlowerSurfaceCopy['chat']; original?: (signal: AbortSignal) => string | Promise<string>;
  copyPending?: boolean; formatted: boolean; toggle?: () => void; formatPending?: boolean;
  editing?: UserEditActions; onError: (error: unknown) => void; children?: JSX.Element;
}) {
  const time = createMemo(() => formatMessageTime(props.createdAt));
  const [copied, setCopied] = createSignal(false), [loading, setLoading] = createSignal(false);
  const lifetime = new AbortController();
  let timer: number | undefined;
  onCleanup(() => { lifetime.abort(); clearTimeout(timer); });
  const copyLabel = () => copied() ? props.labels.messageCopied : props.labels.copyOriginal;
  const formatLabel = () => props.formatted ? props.labels.viewOriginal : props.labels.previewMarkdown;
  // Read computed action props under the row owner. Event callbacks can outlive a render.
  const editing = createMemo(() => props.editing);
  const original = createMemo(() => props.original);
  const toggle = createMemo(() => props.toggle);
  const copy = async () => {
    const read = original();
    if (!read || loading()) return;
    setLoading(true);
    try {
      const text = await read(lifetime.signal);
      lifetime.signal.throwIfAborted();
      if (!text) return;
      await writeTextToClipboard(text);
      if (lifetime.signal.aborted) return;
      clearTimeout(timer); setCopied(true); timer = window.setTimeout(() => setCopied(false), 1600);
    } catch (error) { if (!lifetime.signal.aborted) props.onError(error); }
    finally { if (!lifetime.signal.aborted) setLoading(false); }
  };
  const request = () => editing()?.request();
  return <div class="flower-message-action-row flower-message-action-row-user" onPointerEnter={request} onFocusIn={request} onPointerDown={request}>
    <Show when={time()}>{value => <time class="flower-message-time" datetime={new Date(props.createdAt).toISOString()}>{value()}</time>}</Show>
    <Show when={original() || props.copyPending}><button type="button" class="flower-message-action flower-message-copy-button flower-message-copy-button-user"
      data-copied={copied()} disabled={!original() || loading()} aria-busy={loading()} aria-label={copyLabel()} title={copyLabel()} onClick={() => void copy()}>
      <Copy class="flower-message-copy-icon flower-message-copy-icon-idle h-3.5 w-3.5"/><Check class="flower-message-copy-icon flower-message-copy-icon-copied h-3.5 w-3.5"/>
    </button></Show>
    <Show when={toggle()}><button type="button" class="flower-message-action" aria-pressed={props.formatted} disabled={props.formatPending}
      aria-label={formatLabel()} title={formatLabel()} onClick={() => toggle()?.()}>
      <Show when={props.formatted} fallback={<Eye class="h-3.5 w-3.5" aria-hidden="true"/>}><FileText class="h-3.5 w-3.5" aria-hidden="true"/></Show>
    </button></Show>
    <Show when={editing()?.edit}><button type="button" class="flower-message-action" data-flower-message-edit={props.id} aria-busy={Boolean(editing()?.reading || editing()?.syncing)} aria-disabled={editing()?.syncing || undefined} disabled={editing()?.busy}
      aria-label={props.labels.messageEditTitle} title={props.labels.messageEditTitle} onClick={() => editing()?.edit?.()}><Pencil class="h-3.5 w-3.5" aria-hidden="true"/></button></Show>
    <Show when={editing()?.version}><button type="button" class="flower-message-action" aria-busy={editing()?.syncing || undefined} aria-disabled={editing()?.syncing || undefined} disabled={editing()?.busy}
      aria-label={props.labels.messageEditPrevious} title={props.labels.messageEditPrevious} onClick={() => editing()?.version?.()}><Clock class="h-3.5 w-3.5" aria-hidden="true"/></button></Show>
    {props.children}
  </div>;
}
