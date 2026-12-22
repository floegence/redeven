import { FlowerMarkdownBlock } from '../../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import {
  FlowerComposerTextarea,
  submitComposerOnEnter,
} from '../../../../../flower_ui/src/composer/FlowerComposerTextarea';
import { FlowerStopIcon } from '../../../../../flower_ui/src/icons/FlowerStopIcon';
import { ArrowUp } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';
import {
  MessageCircle,
  AtSign,
  Check,
  ChevronDown,
  History,
  Languages,
  ListCollapse,
  MessageSquarePlus,
  PenLine,
  StretchHorizontal,
  WandSparkles,
  X,
} from 'lucide-solid';
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { useI18n } from '../i18n';
import { JointDialog } from './JointDialog';
import { mentionKey, mentionBoundary } from './References';
import { ChangeReview } from './ChangeReview';
import { bytes, reviewedMarkdown } from './documentText';
import type { DocsWorkspace, Label } from './workspace';
import { createWriting, type WritingSession } from './writing';
import { WritingHistory } from './WritingHistory';

export const writingActions = [
  ['polish', WandSparkles, 'polishPrompt'],
  ['expand', StretchHorizontal, 'expandPrompt'],
  ['summarize', ListCollapse, 'summarizePrompt'],
  ['translate', Languages, 'translatePrompt'],
] as const;
export type WritingAction = (typeof writingActions)[number][2];
export type { WritingSession } from './writing';
export function RediSidebar(props: {
  session: WritingSession & { action?: WritingAction };
  open: boolean;
  suspended: boolean;
  w: DocsWorkspace;
  t: (key: Label) => string;
  close: () => void;
  restart: () => void;
}) {
  const {
    w,
    t,
    session: { base, action },
  } = props;
  const i18n = useI18n();
  const [joint, setJoint] = createSignal(false);
  function mention(e: KeyboardEvent | InputEvent) {
    if (
      !mentionKey(e) ||
      unavailable() ||
      pending() ||
      composing() ||
      !mentionBoundary(input.value.slice(0, input.selectionStart))
    )
      return;
    e.preventDefault();
    setJoint(true);
  }
  const [history, setHistory] = createSignal(false);
  const [prompt, setPrompt] = createSignal('');
  const chat = createWriting(
    w,
    props.session,
    () => props.open,
    props.restart,
    () => !!prompt(),
  );
  const { turns, parts, thread } = chat;
  const [ask, setAsk] = createSignal(false);
  const [pending, setPending] = createSignal('');
  const [error, setError] = createSignal<Label>();
  const [applied, setApplied] = createSignal(false);
  const [composing, setComposing] = createSignal(false);
  const stale = () => !chat.attached() || w.head() !== base || w.dirty() || !!w.remote();
  const unavailable = () =>
    !!chat.failure() || chat.loading() || chat.syncing() || stale() || !w.editable() || w.composing() || applied();
  const tooLarge = createMemo(() => bytes(chat.passage()) > 65536);
  const promptTooLong = createMemo(() => bytes(prompt().trim()) > 4096);
  const canSend = () =>
    !unavailable() &&
    !tooLarge() &&
    !pending() &&
    !composing() &&
    !!prompt().trim() &&
    !promptTooLong() &&
    prompt().trim() !== t('translatePrompt').trim();
  let input!: HTMLTextAreaElement;
  let log!: HTMLDivElement;
  let request: AbortController | undefined;
  const focus = () =>
    queueMicrotask(() => {
      if (props.open) input?.focus();
    });
  function preset(key: WritingAction) {
    setAsk(false);
    setPrompt(t(key) + (key === 'translatePrompt' ? ' ' : ''));
    focus();
  }
  if (action) preset(action);
  function stop() {
    request?.abort();
    request = undefined;
    if (pending() && !prompt()) setPrompt(pending());
    setPending('');
  }
  onCleanup(() => request?.abort());
  createEffect(() => {
    if (props.open) focus();
  });
  createEffect(() => {
    if (stale()) stop();
  });
  function revealLatest() {
    queueMicrotask(() => {
      const latest = log?.lastElementChild as HTMLElement | undefined;
      if (latest) log.scrollTop = latest.offsetTop;
    });
  }
  createEffect(
    on(
      () => thread().total,
      (count, previous) => {
        if (count && (!previous || log.scrollHeight - log.scrollTop - log.clientHeight < 180)) revealLatest();
      },
    ),
  );
  async function send() {
    if (!canSend()) return;
    const controller = new AbortController();
    request = controller;
    const message = prompt().trim();
    const question = ask();
    setPending(message);
    setPrompt('');
    setError(undefined);
    revealLatest();
    try {
      await chat.send(message, question, controller.signal);
      if (controller.signal.aborted || stale()) return;
      revealLatest();
    } catch (e) {
      if (controller.signal.aborted) return;
      const status = (e as { status?: number })?.status;
      setError(status === 409 ? 'chatConflict' : status === 413 ? 'editLimit' : 'rediFailed');
      if (status === 404 || status === 409) void w.refresh();
      setPrompt(message);
    } finally {
      if (request === controller) {
        request = undefined;
        setPending('');
        if (input?.closest('.docs-redi')?.contains(document.activeElement)) focus();
      }
    }
  }
  function apply(selected: number[]) {
    if (unavailable() || pending()) return;
    try {
      if (!chat.attached()?.replace(reviewedMarkdown(parts(), selected))) {
        setError('stale');
        return;
      }
      setApplied(true);
      void w.publishSuggestion();
    } catch {
      setError('failed');
    }
  }
  const lastEdit = createMemo(() =>
    turns()
      .map((turn) => turn.ask)
      .lastIndexOf(false),
  );
  return (
    <section
      class="docs-redi docs-writing-chat"
      hidden={props.suspended}
      aria-label={t('redi')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          props.close();
        }
      }}
    >
      <header>
        <RediIcon size={24} scene={pending() ? 'working' : 'idle'} still={!props.open} />
        <strong>{i18n.t('shell.nav.flower')}</strong>
        <span class="docs-space" />
        <button
          type="button"
          class="docs-icon"
          aria-label={t('chats')}
          title={t('chats')}
          disabled={!!pending() || chat.loading()}
          onClick={() => {
            setHistory(true);
            void chat.refresh();
          }}
        >
          <History />
        </button>
        <button
          class="docs-icon"
          type="button"
          title={t('newChat')}
          aria-label={t('newChat')}
          disabled={w.busy() || w.composing() || !!w.remote()}
          onClick={props.restart}
        >
          <MessageSquarePlus />
        </button>
        <button class="docs-icon" type="button" aria-label={i18n.t('common.actions.close')} onClick={props.close}>
          <X />
        </button>
      </header>
      <Show when={joint() && props.open}>
        <JointDialog
          w={w}
          t={t}
          initial={prompt()}
          close={() => {
            setJoint(false);
            focus();
          }}
          sent={() => setPrompt('')}
          done={() => {
            setJoint(false);
            props.restart();
          }}
        />
      </Show>
      <Show when={history() && props.open}>
        <WritingHistory
          t={t}
          chat={chat}
          close={() => setHistory(false)}
          chosen={() => {
            setHistory(false);
            setApplied(false);
            setPrompt('');
            setError();
            revealLatest();
            focus();
          }}
        />
      </Show>
      <div class="docs-redi-scope">
        <details open={thread().kind !== 'body'}>
          <summary>
            <ChevronDown size={14} />
            <span>{t(thread().kind === 'body' ? 'whole' : 'selection')}</span>
            <small>#{thread().revision}</small>
          </summary>
          <div class="docs-passage">{chat.attached()?.excerpt || chat.passage()}</div>
        </details>
      </div>
      <div class="docs-turns" ref={log} role="log" aria-label={t('redi')}>
        <Show when={chat.loading()}>
          <p role="status">{i18n.t('common.status.loading')}</p>
        </Show>
        <Show when={chat.failure()}>
          <button type="button" class="docs-retry" onClick={() => void chat.refresh()}>
            {t('failed')} · {t('retry')}
          </button>
        </Show>
        <Show when={chat.first() > 1}>
          <Button
            size="sm"
            variant="ghost"
            loading={chat.syncing()}
            onClick={async () => {
              const old = log.scrollHeight;
              if (await chat.earlier()) log.scrollTop += log.scrollHeight - old;
            }}
          >
            {t('earlier')}
          </Button>
        </Show>
        <Show when={!chat.loading() && !turns().length && !pending()}>
          <div class="docs-ideas">
            <RediIcon size={68} portrait scene={prompt() ? 'listen' : 'hello'} still={!props.open} />
            <p>{t('prompt')}</p>
            <For each={writingActions}>
              {([name, Icon, key]) => (
                <button type="button" disabled={unavailable()} onClick={() => preset(key)}>
                  <Icon size={15} />
                  {t(name)}
                </button>
              )}
            </For>
          </div>
        </Show>
        <For each={turns()}>
          {(turn, index) => (
            <article>
              <div class="docs-user-turn">{turn.request}</div>
              <Show
                when={!turn.ask}
                fallback={
                  <div class="docs-answer docs-redi-answer" dir="auto">
                    <FlowerMarkdownBlock
                      webLinksOnly
                      mediaEnabled={false}
                      codePreviews={false}
                      htmlPreviews={false}
                      userLineBreaks
                      content={turn.reply}
                      copyCodeLabel={i18n.t('chatChrome.copyCode')}
                      codeCopiedLabel={i18n.t('chatChrome.copied')}
                    />
                  </div>
                }
              >
                <Show
                  when={index() === lastEdit() && !applied() && (parts().length > 0 || !stale())}
                  fallback={
                    <details>
                      <summary>{t('review')}</summary>
                      <div class="docs-answer">{turn.reply}</div>
                    </details>
                  }
                >
                  <Show when={parts().length} fallback={<p role="status">{t('unchanged')}</p>}>
                    <ChangeReview t={t} parts={parts()} disabled={unavailable() || !!pending()} apply={apply} />
                  </Show>
                </Show>
              </Show>
            </article>
          )}
        </For>
        <Show when={pending()}>
          <article>
            <div class="docs-user-turn">{pending()}</div>
            <div class="docs-working" role="status">
              <RediIcon size={16} scene="working" />
              {t('thinking')}
            </div>
          </article>
        </Show>
      </div>
      <footer>
        <Show when={stale() && !applied() && prompt()}>
          <div class="docs-passage">{prompt()}</div>
        </Show>
        <Show when={applied() || stale() || tooLarge() || promptTooLong() || error()}>
          <p role="status">
            <Show when={applied()}>
              <Check size={15} />
            </Show>
            {t(
              applied()
                ? 'applied'
                : stale()
                  ? 'stale'
                  : tooLarge()
                    ? 'editLimit'
                    : promptTooLong()
                      ? 'promptLimit'
                      : error()!,
            )}
          </p>
        </Show>
        <Show
          when={!applied() && !stale()}
          fallback={
            <Button
              size="sm"
              variant="outline"
              disabled={w.busy() || w.composing() || !!w.remote()}
              onClick={props.restart}
            >
              {t('newChat')}
            </Button>
          }
        >
          <div class="docs-compose" data-floe-input-surface="" data-floe-surface="inset">
            <div class="docs-compose-entry">
              <FlowerComposerTextarea
                bindEditor={(node) => {
                  input = node;
                }}
                rows={1}
                maxLength={4096}
                aria-label={t('prompt')}
                placeholder={t(ask() ? 'question' : 'prompt')}
                value={prompt()}
                readOnly={!!pending() || chat.loading()}
                onBeforeInput={(e) => mention(e as InputEvent)}
                onInput={(e) => setPrompt(e.currentTarget.value)}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={() => setComposing(false)}
                onEditorKeyDown={(e) => {
                  mention(e);
                  submitComposerOnEnter(e, () => void send());
                }}
              />
            </div>
            <div class="docs-compose-controls">
              <button
                type="button"
                aria-pressed={!ask()}
                disabled={!!pending()}
                onClick={() => {
                  setAsk(false);
                  focus();
                }}
              >
                <PenLine size={13} />
                {t('editMode')}
              </button>
              <button
                type="button"
                aria-pressed={ask()}
                disabled={!!pending()}
                onClick={() => {
                  setAsk(true);
                  focus();
                }}
              >
                <MessageCircle size={14} />
                {t('askMode')}
              </button>
              <button
                type="button"
                class="docs-joint-open"
                aria-label={t('joint')}
                title={t('joint')}
                disabled={unavailable() || !!pending()}
                onClick={() => setJoint(true)}
              >
                <AtSign size={15} />
              </button>
              <span class="docs-space" />
              <Show
                when={pending()}
                fallback={
                  <Button
                    size="icon"
                    variant="primary"
                    icon={ArrowUp}
                    type="button"
                    class="docs-send rounded-full"
                    aria-label={t(ask() ? 'sendQuestion' : 'propose')}
                    title={t(ask() ? 'sendQuestion' : 'propose')}
                    disabled={!canSend()}
                    onClick={() => void send()}
                  />
                }
              >
                <Button
                  size="icon"
                  variant="primary"
                  icon={FlowerStopIcon}
                  type="button"
                  class="docs-send rounded-full"
                  aria-label={t('stop')}
                  title={t('stop')}
                  onClick={stop}
                />
              </Show>
            </div>
          </div>
        </Show>
      </footer>
    </section>
  );
}
