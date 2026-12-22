import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { createSignal, createMemo, createEffect, Show, For, onCleanup, onMount } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowUp, History, MessageSquarePlus, Check, Square } from 'lucide-solid';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import type { DocsWorkspace, Label, Snapshot } from './workspace';
import { createWriting } from './writing';
import { WritingHistory } from './WritingHistory';
import { stamps } from './boardSources';
import { BoardCanvas, type Translate } from './BoardCanvas';
import type { Workbook } from './workbook';
import { kinds, labels, type Board } from './board';
import { bytes } from './documentText';

type Props = {
  w: DocsWorkspace;
  t: Translate;
  docs: Snapshot[];
  books: Record<string, Workbook>;
  close: () => void;
  apply: (v: Board) => void;
};
export default function BoardRedi(props: Props) {
  const { t } = props,
    i18n = useI18n();
  const [session, start] = createSignal({ resume: true });
  return (
    <Dialog
      open
      class="max-w-6xl"
      title={t('sheetBoardGenerate')}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v) props.close();
      }}
    >
      <Show when={session()} keyed>
        {(v) => <Conversation {...props} resume={v.resume} restart={() => start({ resume: false })} />}
      </Show>
    </Dialog>
  );
}
function Conversation(props: Props & { resume: boolean; restart: () => void }) {
  const { w, t } = props,
    base = w.head()!,
    board = base.board!,
    docs = props.docs;
  const [prompt, write] = createSignal(''),
    [pending, busy] = createSignal(''),
    [error, fail] = createSignal<Label>(),
    [history, list] = createSignal(false),
    [original, showOriginal] = createSignal(false),
    [ready, allow] = createSignal(false);
  let controller: AbortController | undefined, log!: HTMLDivElement, input!: HTMLTextAreaElement;
  const chat = createWriting(
    w,
    { editor: 'dashboard', base, sources: stamps(docs), resume: props.resume },
    () => true,
    props.restart,
    () => !!prompt().trim(),
  );
  const stale = () =>
    base.revision !== w.head()?.revision ||
    base.grant !== w.head()?.grant ||
    chat.thread().revision !== base.revision ||
    w.dirty() ||
    !!w.remote() ||
    docs !== props.docs;
  const locked = () => stale() || chat.loading() || chat.syncing() || !!chat.failure() || !!pending();
  const preview = createMemo<Board | undefined>(() => {
    const last = chat.turns().at(-1);
    return last && !stale() ? { ...board, ...JSON.parse(last.reply) } : undefined;
  });
  const design = () => (original() ? board : (preview() ?? board));
  onMount(() => queueMicrotask(() => input?.focus()));
  onCleanup(() => controller?.abort());
  createEffect(() => {
    chat.turns();
    pending();
    queueMicrotask(() => (log.scrollTop = log.scrollHeight));
  });
  createEffect(() => {
    if (stale()) controller?.abort();
  });
  function stop() {
    controller?.abort();
    write(pending());
    busy('');
  }
  async function send() {
    const question = prompt().trim();
    if (!question || locked() || bytes(question) > 4096) return;
    const token = new AbortController();
    controller = token;
    busy(question);
    write('');
    fail();
    try {
      await chat.send(question, false, token.signal);
      if (!token.signal.aborted) showOriginal(false);
    } catch (e) {
      if (!token.signal.aborted) {
        const code = (e as { status: number }).status;
        write(question);
        fail(code === 409 ? 'chatConflict' : code === 502 ? 'sheetResponse' : code === 503 ? 'rediFailed' : 'failed');
        if (code === 409) void w.refresh();
      }
    } finally {
      if (controller === token) {
        busy('');
        controller = undefined;
        input?.focus({ preventScroll: true });
      }
    }
  }
  return (
    <div class="bi-redesign">
      <div class="bi-review">
        <div class="docs-controls">
          <strong>{base.title || t('sheetBoard')}</strong>
          <span>#{base.revision}</span>
          <span class="docs-space" />
          <Show when={preview()}>
            <button
              type="button"
              class="board-chip"
              aria-pressed={original()}
              onClick={() => showOriginal(!original())}
            >
              {t(original() ? 'jointDraft' : 'sheetOriginal')}
            </button>
          </Show>
        </div>
        <div class="board-preview">
          <BoardCanvas t={t} board={design()} books={props.books} ready={allow} />
        </div>
      </div>
      <div class="bi-chat">
        <div class="docs-controls">
          <RediIcon size={20} />
          <strong>{t('chats')}</strong>
          <span class="docs-space" />
          <button
            class="docs-icon"
            type="button"
            title={t('chats')}
            aria-label={t('chats')}
            disabled={!!pending() || chat.loading()}
            onClick={() => list(true)}
          >
            <History size={16} />
          </button>
          <button
            class="docs-icon"
            type="button"
            title={t('newChat')}
            aria-label={t('newChat')}
            disabled={!!pending()}
            onClick={props.restart}
          >
            <MessageSquarePlus size={16} />
          </button>
        </div>
        <div class="bi-log" ref={log} role="log">
          <p>{t('sheetBoardContext')}</p>
          <Show when={chat.first() > 1}>
            <button type="button" onClick={() => void chat.earlier()}>
              {t('more')}
            </button>
          </Show>
          <For each={chat.turns()}>
            {(v) => {
              const draft = JSON.parse(v.reply) as Board;
              const fields = labels(board.source);
              const charts = [
                ...new Set(draft.cards.filter((c) => c.by).map((c) => t(kinds[c.kind]) + ' · ' + fields[c.by - 1])),
              ];
              return (
                <>
                  <div class="bi-question">{v.request}</div>
                  <div class="bi-response">
                    <RediIcon size={16} scene="working" />
                    <div>
                      <b>
                        {t('sheetCard')} × {draft.cards.length} · {t('sheetSlicer')} × {draft.slicers.length}
                      </b>
                      <p>{draft.metrics.map((m) => m.name).join(' · ')}</p>
                      <p>{charts.join('  /  ')}</p>
                      <Show when={draft.slicers.length}>
                        <p>
                          {t('sheetSlicer')} · {draft.slicers.map((i) => fields[i - 1]).join(', ')}
                        </p>
                      </Show>
                    </div>
                  </div>
                </>
              );
            }}
          </For>
          <Show when={pending()}>
            <div class="bi-question">{pending()}</div>
          </Show>
          <Show when={pending() || chat.loading()}>
            <small>{t('sheetBusy')}</small>
          </Show>
        </div>
        <Show when={chat.failure()}>
          <button type="button" onClick={() => void chat.refresh()}>
            {t('retry')}
          </button>
        </Show>
        <Show when={stale() || error()}>
          <div role="alert">{t(stale() ? 'jointStale' : error()!)}</div>
        </Show>
        <div class="bi-compose">
          <textarea
            ref={input}
            rows={3}
            maxLength={1000}
            aria-label={t('sheetRefine')}
            placeholder={t('sheetRefine')}
            value={prompt()}
            onInput={(e) => write(e.currentTarget.value)}
            readOnly={locked()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button
            type="button"
            aria-label={t(pending() ? 'stop' : 'sendQuestion')}
            disabled={!pending() && (locked() || !prompt().trim())}
            onClick={() => (pending() ? stop() : void send())}
          >
            {pending() ? <Square size={14} /> : <ArrowUp size={16} />}
          </button>
        </div>
        <Show when={preview()}>
          <Button size="sm" disabled={locked() || original() || !ready()} onClick={() => props.apply(preview()!)}>
            <Check size={15} />
            {t('sheetApply')}
          </Button>
        </Show>
      </div>
      <Show when={history()}>
        <WritingHistory
          t={t}
          chat={chat}
          close={() => list(false)}
          chosen={() => {
            list(false);
            showOriginal(false);
            fail();
          }}
        />
      </Show>
    </div>
  );
}
