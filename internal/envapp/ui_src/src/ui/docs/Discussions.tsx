import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowUp } from '@floegence/floe-webapp-core/icons';
import { AtSign, Check, MessageSquare, MessagesSquare, Reply, RotateCcw, TextQuote, X } from 'lucide-solid';
import {
  FlowerComposerTextarea,
  composerQueueShortcut,
} from '../../../../../flower_ui/src/composer/FlowerComposerTextarea';
import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { useI18n } from '../i18n';
import { createClientId } from '../utils/clientId';
import { MemberPicker } from './MemberPicker';
import { Avatar, personName } from './People';
import { bytes } from './documentText';
import { moveQuote, moveTags, commentBody, type CommentTag, type Person } from './collaboration';
import type { TextSurface } from './textSurface';
import type { DocsWorkspace, Label, Span } from './workspace';

type Comment = { id: string; author: Person; message: string; created: number; seq: number };
export type Discussion = {
  cell?: string;
  id: string;
  quote: string;
  offset: number;
  resolved: boolean;
  version: number;
  total: number;
  can_resolve: boolean;
  first: Comment;
};
type List = { revision: number; items: Discussion[] };
type Anchor = { cell?: string; offset: number; quote: string; revision: number };
export function commentSpan(item: Discussion): Span {
  return { start: item.offset, end: item.offset + item.quote.length };
}
export function createDiscussions(
  w: DocsWorkspace,
  visible: () => boolean,
  write: () => boolean,
  surface: () => TextSurface | undefined,
  expand: () => void,
) {
  const [open, setOpen] = createSignal(false),
    [resolved, setResolved] = createSignal(false),
    [selected, setSelected] = createSignal(''),
    [anchor, setAnchor] = createSignal<Anchor>();
  const [drafts, setDrafts] = createSignal<Record<string, string>>({});
  const tags = new Map<string, CommentTag[]>();
  const messageBody = () => commentBody(text(), tags.get(selected()) ?? []);
  const attempts = new Map<string, { id: string; message: string }>();
  const [list, setList] = createSignal<List>();
  const [failed, setFailed] = createSignal<Label>();
  const [busy, setBusy] = createSignal(false);
  const [reload, retry] = createSignal(0);
  const docKey = createMemo(() => {
    const d = w.head();
    return d && !d.archived ? d.id + '/' + (d.grant ?? '') : '';
  });
  const id = () => w.head()?.id;
  const canPost = () =>
    write() && !w.remote() && !w.head()?.archived && (w.head()?.editable || w.head()?.role === 'commenter');
  const threads = () => list()?.items ?? [];
  const active = createMemo(() => threads().filter((item) => !item.resolved));
  const current = () => threads().find((item) => item.id === selected());
  const anchored = () => list()?.revision === w.head()?.revision && !w.dirty() && !w.remote();
  const text = () => drafts()[selected()] ?? '';
  function setText(value: string, tag?: CommentTag) {
    const key = selected();
    const refs = moveTags(text(), value, tags.get(key) ?? []);
    if (tag) refs.push(tag);
    if (refs.length)
      tags.set(
        key,
        refs.sort((a, b) => a.start - b.start),
      );
    else tags.delete(key);
    setDrafts((prev) => ({ ...prev, [key]: value }));
  }
  const refresh = () => retry((n) => n + 1);
  function close() {
    setOpen(false);
  }
  createEffect(
    on(docKey, () => {
      batch(() => {
        close();
        pendingCell = undefined;
        setSelected('');
        setAnchor();
        setList();
        setFailed();
        setDrafts({});
        attempts.clear();
        tags.clear();
        setResolved(false);
        setBusy(false);
      });
    }),
  );
  createEffect(
    on(w.head, (next, previous) => {
      const a = anchor();
      if (
        !a ||
        !next ||
        !previous ||
        previous.id !== next.id ||
        previous.grant !== next.grant ||
        previous.revision !== a.revision ||
        !next.floor ||
        next.floor > a.revision ||
        next.revision <= a.revision
      )
        return;
      if (a.cell) {
        const tab = next.workbook?.sheets.find((s) => s.id === a.cell!.split('!')[0]);
        if (tab) setAnchor({ ...a, revision: next.revision, quote: tab.name + ' · ' + a.cell.split('!')[1] });
        return;
      }
      const offset = moveQuote(previous.markdown, next.markdown, a.offset, a.quote);
      if (offset !== undefined) setAnchor({ ...a, offset, revision: next.revision });
    }),
  );
  createEffect(() => {
    const key = docKey();
    w.changed();
    reload();
    if (!key || !visible()) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void w
      .request<List>('/' + key.split('/')[0] + '/comments', 'GET', undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setList(result);
          if (failed() === 'failed') setFailed();
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed('failed');
      });
  });
  function show() {
    expand();
    setOpen(true);
  }
  function select(item: Discussion, jump = true) {
    setSelected(item.id);
    setResolved(item.resolved);
    setFailed();
    show();
    if (jump && item.offset >= 0 && anchored()) {
      if (item.cell) jumpCell(item.cell);
      else surface()?.reveal(commentSpan(item));
    }
    queueMicrotask(() => document.getElementById('discussion-' + item.id)?.scrollIntoView({ block: 'nearest' }));
  }
  let navigate: ((id: string, key: string) => void) | undefined;
  let pendingCell: string | undefined;
  function jumpCell(cell: string) {
    const [tab, ref] = cell.split('!');
    if (navigate) navigate(tab, ref);
    else pendingCell = cell;
  }
  function bindCell(fn?: typeof navigate) {
    navigate = fn;
    if (fn && pendingCell) {
      jumpCell(pendingCell);
      pendingCell = undefined;
    }
  }
  async function startCell(tab: string, ref: string) {
    const key = docKey();
    if (!canPost() || busy() || !(await w.flush()) || !canPost() || key !== docKey()) return;
    const sheet = w.head()?.workbook?.sheets.find((s) => s.id === tab);
    if (!sheet) return;
    if (drafts()[''] && anchor()?.cell !== tab + '!' + ref) {
      setSelected('');
      setResolved(false);
      show();
      return;
    }
    attempts.delete('');
    setAnchor({ cell: tab + '!' + ref, offset: 0, quote: sheet.name + ' · ' + ref, revision: w.head()!.revision });
    setSelected('');
    setResolved(false);
    setFailed();
    show();
  }
  async function start() {
    if (!canPost() || busy()) return;
    const range = surface()?.selected();
    const original = w.draft(),
      key = docKey();
    if (!range || range.start === range.end) {
      setFailed('selectText');
      show();
      return;
    }
    const quote = original.markdown.slice(range.start, range.end);
    if (!quote.trim() || bytes(quote) > 4096) {
      setFailed('selectText');
      show();
      return;
    }
    if (!(await w.flush()) || key !== docKey() || !canPost() || w.draft() !== original) return;
    // An unfinished note still belongs to its original passage.
    if (drafts()[''] && anchor() && (anchor()?.offset !== range.start || anchor()?.quote !== quote)) {
      tab(false);
      show();
      return;
    }
    attempts.delete('');
    setAnchor({ offset: range.start, quote, revision: w.head()!.revision });
    setSelected('');
    setResolved(false);
    setFailed();
    show();
  }
  function tab(done: boolean) {
    setResolved(done);
    setSelected('');
    setFailed();
  }
  async function send(done?: boolean) {
    const item = current(),
      root = anchor(),
      message = messageBody(),
      key = docKey(),
      dest = selected();
    if (!canPost() || busy() || !key) return;
    // A disappearing reply target must never turn a reply into a new comment.
    if (dest ? !item || item.resolved !== resolved() : !root || root.revision !== w.head()?.revision) return;
    if (done === undefined && (!message || bytes(message) > 4096)) return;
    setBusy(true);
    setFailed();
    try {
      if (!(await w.flush()) || key !== docKey() || !canPost() || (!item && root?.revision !== w.head()?.revision)) {
        if (key === docKey()) setFailed('stale');
        return;
      }
      const earlier = attempts.get(dest);
      const cid = earlier?.message === message ? earlier.id : createClientId();
      if (done === undefined) attempts.set(dest, { id: cid, message });
      await w.request('/' + id() + '/comments', 'POST', {
        revision: w.head()!.revision,
        ...(item ? { thread: item.id, version: item.version } : root?.cell ? { cell: root.cell } : root),
        ...(done === undefined ? { id: cid, message } : { resolved: done }),
      });
      if (key !== docKey()) return;
      if (done === undefined) {
        attempts.delete(dest);
        tags.delete(dest);
        setDrafts((prev) => ({ ...prev, [dest]: '' }));
        if (!item) {
          setAnchor();
          if (selected() === dest) setSelected(cid);
        }
      } else if (selected() === dest) setSelected('');
      refresh();
    } catch (e) {
      if (key === docKey()) {
        setFailed((e as { status?: number }).status === 409 ? 'stale' : 'failed');
        refresh();
      }
    } finally {
      if (key === docKey()) setBusy(false);
    }
  }
  return {
    open,
    close,
    show,
    select,
    tab,
    threads,
    active,
    anchored,
    canPost,
    selected,
    current,
    resolved,
    anchor,
    startCell,
    bindCell,
    start,
    text,
    setText,
    messageBody,
    send,
    busy,
    failed,
    refresh,
    reload,
    discard: () => {
      attempts.delete('');
      tags.delete('');
      setAnchor();
      setText('');
      setFailed();
    },
  };
}

export type State = ReturnType<typeof createDiscussions>;
type Props = { w: DocsWorkspace; t: (l: Label) => string; state: State };
function Message(props: { value: Comment; t: Props['t'] }) {
  const i18n = useI18n();
  return (
    <div class="docs-comment">
      <div>
        <Avatar person={props.value.author} t={props.t} />
        <strong>{personName(props.value.author, props.t)}</strong>
        <small>
          {i18n.formatDateTime(props.value.created, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </small>
      </div>
      <p>
        <For each={props.value.message.split(/(\[@[^\]\r\n]{1,80}\]\(#member\/[a-f0-9]{20}\))/g)}>
          {(chunk, i) => (i() % 2 ? <span class="docs-person-ref">{chunk.slice(1, chunk.indexOf(']'))}</span> : chunk)}
        </For>
      </p>
    </div>
  );
}
function Replies(props: Props & { thread: Discussion }) {
  const [replies, setReplies] = createSignal<Comment[]>([]);
  const [failed, setFailed] = createSignal(false),
    [before, setBefore] = createSignal(0);
  const key = createMemo(() => props.thread.id + '/' + props.thread.total);
  createEffect(
    on([key, before, props.state.reload], () => {
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      const n = before(),
        doc = props.w.head()?.id,
        thread = props.thread;
      if (!doc || thread.total < 2) return;
      void props.w
        .request<Comment[]>('/' + doc + '/comments/' + thread.id + '/' + n, 'GET', undefined, controller.signal)
        .then((rows) => {
          if (controller.signal.aborted) return;
          setFailed(false);
          setReplies((prev) => (n ? [...rows.reverse(), ...prev.filter((r) => r.seq >= n)] : rows.reverse()));
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        });
    }),
  );
  createEffect(on(key, () => setBefore(0)));
  return (
    <>
      <Show when={failed()}>
        <button type="button" class="docs-retry" onClick={props.state.refresh}>
          {props.t('retry')}
        </button>
      </Show>
      <Show when={replies()[0]?.seq > 2}>
        <Button size="sm" variant="ghost" onClick={() => setBefore(replies()[0].seq)}>
          {props.t('earlier')}
        </Button>
      </Show>
      <For each={replies()}>{(c) => <Message value={c} t={props.t} />}</For>
    </>
  );
}
function Compose(props: Props & { newThread?: boolean }) {
  const { state: c, t, w } = props;
  const i18n = useI18n();
  const label = () => t(props.newThread ? 'addComment' : 'reply');
  const stale = () => props.newThread && c.anchor()?.revision !== w.head()?.revision;
  const tooLong = () => bytes(c.messageBody()) > 4096;
  const [pick, setPick] = createSignal<number>();
  function finish(label?: string, id?: string) {
    const pos = pick();
    setPick();
    if (pos === undefined) return;
    let end = pos + 1;
    if (label && id) {
      c.setText(c.text().slice(0, pos) + label + ' ' + c.text().slice(pos + 1), { start: pos, label, id });
      end = pos + label.length + 1;
    }
    queueMicrotask(() => {
      if (input?.isConnected) {
        input.focus();
        input.setSelectionRange(end, end);
      }
    });
  }
  function at() {
    input.setRangeText('@', input.selectionStart, input.selectionEnd, 'end');
    c.setText(input.value);
    setPick(input.selectionStart - 1);
  }
  let input!: HTMLTextAreaElement;
  queueMicrotask(() => {
    if (input?.isConnected && props.newThread) input.focus();
  });
  return (
    <div class="docs-comment-input" data-floe-input-surface="" data-floe-surface="inset">
      <Show when={props.newThread}>
        <div class="docs-anchor">
          <TextQuote size={15} />
          <span dir="auto">{c.anchor()?.quote}</span>
        </div>
      </Show>
      <FlowerComposerTextarea
        rows={1}
        bindEditor={(node) => {
          input = node;
        }}
        placeholder={label()}
        aria-label={label()}
        maxLength={4096}
        value={c.text()}
        readOnly={c.busy()}
        onInput={(e) => {
          const node = e.currentTarget;
          setPick();
          c.setText(node.value);
          const pos = node.selectionStart - 1;
          if (!e.isComposing && e.data === '@' && w.entry()?.shared && (pos === 0 || /\s/.test(node.value[pos - 1])))
            setPick(pos);
        }}
        onEditorKeyDown={(e) => {
          if (pick() === undefined && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
            e.preventDefault();
            void c.send();
          }
        }}
      />
      <Show when={pick() !== undefined}>
        <MemberPicker w={w} t={t} close={() => finish()} thread={c.selected()} pick={finish} />
      </Show>
      <Show when={stale() || tooLong()}>
        <p role="alert">{t(stale() ? 'stale' : 'promptLimit')}</p>
      </Show>
      <div class="docs-controls">
        <Show when={w.entry()?.shared}>
          <button
            type="button"
            class="docs-icon"
            aria-label={t('pickMember')}
            title={t('pickMember')}
            disabled={c.busy() || pick() !== undefined}
            onClick={at}
          >
            <AtSign />
          </button>
        </Show>
        <span class="docs-space" />
        <Show when={props.newThread}>
          <Button variant="ghost" size="sm" disabled={c.busy()} onClick={c.discard}>
            {i18n.t('common.actions.cancel')}
          </Button>
        </Show>
        <Button
          size="icon"
          icon={ArrowUp}
          class="docs-send rounded-full"
          aria-label={label()}
          title={label() + ' · ' + composerQueueShortcut()}
          loading={c.busy()}
          disabled={pick() !== undefined || !c.text().trim() || stale() || tooLong() || c.busy()}
          onClick={() => void c.send()}
        />
      </div>
    </div>
  );
}
export function Discussions(props: Props & { dismiss: () => void }) {
  const { state: c, t, w } = props;
  const i18n = useI18n();
  const ids = createMemo(() =>
    c
      .threads()
      .filter((v) => v.resolved === c.resolved())
      .map((v) => v.id),
  );
  return (
    <section
      class="docs-discussions"
      aria-label={t('comments')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.isComposing) {
          e.stopPropagation();
          props.dismiss();
        }
      }}
    >
      <header>
        <MessageSquare size={16} />
        <strong>{t('comments')}</strong>
        <span class="docs-space" />
        <button type="button" class="docs-icon" aria-label={i18n.t('common.actions.close')} onClick={props.dismiss}>
          <X />
        </button>
      </header>
      <div class="docs-thread-tabs" data-resolved={c.resolved()}>
        <For each={[false, true]}>
          {(done) => {
            const count = () => (done ? c.threads().length - c.active().length : c.active().length);
            const title = () => t(done ? 'doneThreads' : 'openThreads');
            return (
              <button
                type="button"
                aria-pressed={c.resolved() === done}
                aria-label={title() + ' · ' + count()}
                disabled={c.busy()}
                onClick={() => c.tab(done)}
              >
                {title()}
                <Show when={count() > 0}>
                  <span>{count()}</span>
                </Show>
              </button>
            );
          }}
        </For>
      </div>
      <div class="docs-thread-list">
        <Show when={c.failed()}>{(error) => <p role="alert">{t(error())}</p>}</Show>
        <Show when={c.anchor() && c.canPost() && !c.resolved() && !c.selected()}>
          <article class="docs-note">
            <Compose w={w} t={t} state={c} newThread />
          </article>
        </Show>
        <Show when={!ids().length && (c.resolved() || !c.anchor() || !c.canPost()) && !c.failed()}>
          <p class="docs-empty-discussions">
            <MessagesSquare size={31} strokeWidth={1.5} />
            {t(
              c.resolved()
                ? 'noResolved'
                : c.canPost()
                  ? w.head()?.spreadsheet
                    ? 'sheetDiscussHint'
                    : 'selectText'
                  : 'noComments',
            )}
          </p>
        </Show>
        <For each={ids()}>
          {(id) => {
            const thread = () => c.threads().find((v) => v.id === id)!;
            const active = () => c.selected() === id;
            function expandReplies() {
              c.select(thread(), false);
              queueMicrotask(() => {
                const field = document.getElementById('discussion-' + id)?.querySelector('textarea');
                if (active() && c.open()) field?.focus();
              });
            }
            return (
              <article class="docs-thread" id={'discussion-' + id} data-active={active()}>
                <div class="docs-thread-head">
                  <button
                    type="button"
                    class="docs-anchor"
                    aria-expanded={active()}
                    disabled={c.busy()}
                    onClick={() => (active() ? c.tab(c.resolved()) : c.select(thread()))}
                  >
                    <TextQuote size={15} />
                    <span dir="auto">{thread().quote}</span>
                  </button>
                  <Show when={active() && c.canPost() && thread().can_resolve}>
                    <button
                      class="docs-icon"
                      type="button"
                      aria-label={t(c.resolved() ? 'reopen' : 'resolve')}
                      title={t(c.resolved() ? 'reopen' : 'resolve')}
                      disabled={c.busy()}
                      onClick={() => void c.send(!c.resolved())}
                    >
                      {c.resolved() ? <RotateCcw /> : <Check />}
                    </button>
                  </Show>
                </div>
                <Show when={thread().offset < 0}>
                  <small>{t('detached')}</small>
                </Show>
                <Message value={thread().first} t={t} />
                <Show
                  when={active()}
                  fallback={
                    <Show when={thread().total > 1 || (c.canPost() && !c.resolved())}>
                      <button type="button" class="docs-more-replies" disabled={c.busy()} onClick={expandReplies}>
                        <Reply size={14} />
                        {thread().total > 1 ? t('replies') + ' · ' + (thread().total - 1) : t('reply')}
                      </button>
                    </Show>
                  }
                >
                  <Replies w={w} state={c} t={t} thread={thread()} />
                  <Show when={c.canPost() && !c.resolved()}>
                    <Compose w={w} state={c} t={t} />
                  </Show>
                </Show>
              </article>
            );
          }}
        </For>
      </div>
    </section>
  );
}
