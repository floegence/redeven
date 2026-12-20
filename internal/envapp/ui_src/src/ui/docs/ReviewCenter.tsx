import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, Bell, CheckCheck, AtSign, MessageSquare, GitPullRequest, PenLine } from 'lucide-solid';
import { createSignal, createMemo, createEffect, onCleanup, untrack, For, Show } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { Avatar, personName } from './People';
import { Diff, ChangeReview } from './ChangeReview';
import type { Person } from './collaboration';
import type { ReviewPart } from './documentText';
import type { DocsWorkspace, Label } from './workspace';

type Common = { w: DocsWorkspace; t: (l: Label) => string };
type Entry = { seq: number; author: Person; created: number };
export type Notice = Entry & { doc: string; kind: Label; target: string; seen: boolean };
type Revision = Entry & {
  id: string;
  state: 'pending' | 'accepted' | 'rejected' | 'withdrawn' | 'outdated';
  base: number;
  mine: boolean;
  parts: ReviewPart[];
  selected?: number[];
  published?: number;
  reviewer?: Person;
  decided?: number;
};
export const reviewNotice = (n: Notice) => ['reviewNotice', 'accepted', 'rejected'].includes(n.kind);

// Keep pagination anchored to the last loaded entry. A new event refreshes
// the visible page without acknowledging unseen events on another client.
function pages<T extends Entry>(w: DocsWorkspace, path: () => string) {
  const [list, setList] = createSignal<T[]>([]),
    [loading, load] = createSignal(false),
    [error, fail] = createSignal(false),
    [retry, reload] = createSignal(0),
    [more, setMore] = createSignal(false);
  let fetchMore: (() => void) | undefined,
    last = '';
  createEffect(() => {
    const prefix = path();
    w.changed();
    retry();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    if (prefix !== last) {
      last = prefix;
      setList([]);
      setMore(false);
    }
    async function get(append: boolean) {
      load(true);
      fail(false);
      try {
        const previous = untrack(list);
        const desired = append ? previous.length + 50 : Math.max(previous.length, 50);
        const items = append ? [...previous] : [];
        let full: boolean;
        do {
          const page = await w.request<T[]>(prefix + (items.at(-1)?.seq ?? 0), 'GET', undefined, controller.signal);
          if (controller.signal.aborted) return;
          items.push(...page);
          full = page.length === 50;
        } while (full && items.length < desired);
        setList(items);
        setMore(full);
      } catch {
        if (!controller.signal.aborted) fail(true);
      } finally {
        if (!controller.signal.aborted) load(false);
      }
    }
    fetchMore = () => void get(true);
    void get(false);
  });
  return { list, error, loading, more, next: () => fetchMore?.(), retry: () => reload((v) => v + 1) };
}
function Stamp(props: { time: number }) {
  const i18n = useI18n();
  return <small>{i18n.formatDateTime(props.time, { dateStyle: 'short', timeStyle: 'short' })}</small>;
}
export function Inbox(props: Common & { write: boolean; open: (n: Notice) => Promise<boolean> }) {
  const { w, t } = props,
    i18n = useI18n();
  const [open, show] = createSignal(false),
    [only, setOnly] = createSignal(false);
  return (
    <>
      <button
        type="button"
        class="docs-icon docs-badge-button"
        title={t('inbox')}
        aria-label={t('inbox')}
        onClick={() => show(true)}
      >
        <Bell />
        <Show when={w.unread()}>
          <small>{w.unread() > 99 ? '99+' : w.unread()}</small>
        </Show>
      </button>
      <Show when={open()}>
        {(_visible) => {
          const feed = pages<Notice>(w, () => '/inbox/' + (only() ? 'unread/' : 'all/'));
          const [busy, setBusy] = createSignal(false),
            [error, setError] = createSignal(false);
          async function visit(item: Notice, all = false, readOnly = false) {
            if (busy() || !item) return;
            setBusy(true);
            setError(false);
            try {
              if (!all && !readOnly) {
                if (!(await props.open(item))) {
                  setError(true);
                  return;
                }
                show(false);
              }
              if (props.write && (all || !item.seen)) {
                await w.request('/inbox', 'POST', { seq: item.seq, all });
                void w.refresh();
              }
            } catch {
              setError(true);
            } finally {
              setBusy(false);
            }
          }
          return (
            <Dialog
              open
              class="max-w-lg docs-inbox-modal"
              title={t('inbox')}
              closeLabel={i18n.t('common.actions.close')}
              onOpenChange={(v) => show(v)}
            >
              <div class="docs-modal docs-team-dialog">
                <div class="docs-thread-tabs">
                  <For each={[false, true]}>
                    {(yes) => (
                      <button type="button" aria-pressed={yes === only()} onClick={() => setOnly(yes)}>
                        {yes ? t('unread') + ' · ' + w.unread() : t('allNotices')}
                      </button>
                    )}
                  </For>
                  <span class="docs-space" />
                  <Show when={props.write && w.unread() && feed.list().length}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy()}
                      onClick={() => void visit(feed.list()[0], true)}
                    >
                      <CheckCheck size={14} />
                      {t('markAll')}
                    </Button>
                  </Show>
                </div>
                <div class="docs-inbox-list">
                  <For each={feed.list()}>
                    {(n) => {
                      const Icon = reviewNotice(n)
                        ? GitPullRequest
                        : n.kind.endsWith('Mention')
                          ? AtSign
                          : MessageSquare;
                      return (
                        <div data-unread={!n.seen}>
                          <button type="button" disabled={busy()} onClick={() => void visit(n)}>
                            <Icon size={16} />
                            <span>
                              <strong>
                                {personName(n.author, t)} · {t(n.kind)}
                              </strong>
                              <span>{w.library().find((r) => r.id === n.doc)?.title || t('blank')}</span>
                              <Stamp time={n.created} />
                            </span>
                          </button>
                          <Show when={!n.seen && props.write}>
                            <button
                              type="button"
                              class="docs-dot"
                              aria-label={t('markRead')}
                              title={t('markRead')}
                              onClick={() => void visit(n, false, true)}
                              disabled={busy()}
                            />
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                  <Show when={!feed.loading() && !feed.error() && !feed.list().length}>
                    <p class="docs-empty-discussions">{t('caughtUp')}</p>
                  </Show>
                </div>
                <Show when={feed.error() || error()}>
                  <button
                    type="button"
                    role="alert"
                    onClick={() => {
                      setError(false);
                      feed.retry();
                    }}
                  >
                    {t('failed')} · {t('retry')}
                  </button>
                </Show>
                <Show when={feed.more()}>
                  <Button size="sm" disabled={feed.loading()} onClick={feed.next}>
                    {t('moreHits')}
                  </Button>
                </Show>
              </div>
            </Dialog>
          );
        }}
      </Show>
    </>
  );
}
export function Revisions(props: Common & { target: string; close: () => void; start: () => void; write: boolean }) {
  const { w, t } = props,
    i18n = useI18n(),
    base = w.head()!;
  const prefix = '/' + base.id + '/revisions/';
  const feed = pages<Revision>(w, () => prefix);
  const [target, setTarget] = createSignal(props.target),
    [detail, setDetail] = createSignal<Revision>(),
    [busy, setBusy] = createSignal(false),
    [failed, fail] = createSignal<Label>(),
    [retry, refresh] = createSignal(0);
  const authoring = () => props.write && (w.head()?.editable || w.head()?.role === 'commenter') && !w.remote();
  const active = createMemo(() => feed.list().find((r) => r.id === target())?.state);
  createEffect(() => {
    const id = target();
    active();
    retry();
    setDetail(undefined);
    fail(undefined);
    if (!id) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void w
      .request<Revision[]>(prefix + id, 'GET', undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDetail(result[0]);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail('failed');
      });
  });
  async function decide(action: string, r: Revision, selected?: number[]) {
    if (busy() || w.dirty() || w.remote()) return;
    setBusy(true);
    try {
      await w.request('/' + base.id + '/revisions', 'POST', {
        action,
        id: r.id,
        base: r.base,
        grant: base.grant,
        selected,
      });
      await w.refresh();
      props.close();
    } catch (e) {
      fail((e as { status?: number }).status === 409 ? 'retiredReview' : 'failed');
      void w.refresh();
    } finally {
      setBusy(false);
    }
  }
  const state = (r: Revision) =>
    r.state === 'pending' ? 'pendingReview' : r.state === 'outdated' ? 'retiredReview' : r.state;
  return (
    <Dialog
      open
      class="max-w-2xl docs-review-modal"
      title={t('revisions')}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v && !busy()) props.close();
      }}
    >
      <div class="docs-modal docs-team-dialog">
        <Show
          when={!target()}
          fallback={
            <button type="button" class="docs-prev" disabled={busy()} onClick={() => setTarget('')}>
              <ArrowLeft size={15} />
              {t('revisions')}
            </button>
          }
        >
          <Show when={authoring()}>
            <Button size="sm" onClick={props.start}>
              <PenLine size={14} />
              {t('startSuggest')}
            </Button>
          </Show>
          <div class="docs-inbox-list">
            <For each={feed.list()}>
              {(r) => (
                <div data-unread={r.state === 'pending'}>
                  <button type="button" onClick={() => setTarget(r.id)}>
                    <Avatar person={r.author} t={t} />
                    <span>
                      <strong>
                        {personName(r.author, t)} · {t(state(r))}
                      </strong>
                      <Stamp time={r.created} />
                    </span>
                    <small>
                      #{r.base}
                      {r.published ? ' → #' + r.published : ''}
                    </small>
                  </button>
                </div>
              )}
            </For>
            <Show when={!feed.loading() && !feed.list().length}>
              <p class="docs-empty-discussions">{t('noRevisions')}</p>
            </Show>
          </div>
          <Show when={feed.more()}>
            <Button variant="ghost" size="sm" disabled={feed.loading()} onClick={feed.next}>
              {t('moreHits')}
            </Button>
          </Show>
        </Show>
        <Show when={detail()} keyed>
          {(r) => (
            <>
              <div class="docs-review-meta">
                <Avatar person={r.author} t={t} />
                <strong>{personName(r.author, t)}</strong>
                <Stamp time={r.created} />
                <span class="docs-space" />
                <span>#{r.base}</span>
              </div>
              <div class="docs-review-meta">
                <strong>{t(state(r))}</strong>
                <Show when={r.reviewer}>{(p) => <span>{personName(p(), t)}</span>}</Show>
                <Show when={r.decided}>
                  <Stamp time={r.decided!} />
                </Show>
                <Show when={r.published}>
                  <strong>#{r.published}</strong>
                </Show>
              </div>
              <Show
                when={r.state === 'pending' && w.editable() && props.write && r.base === w.head()?.revision}
                fallback={
                  <div class="docs-changes">
                    <For each={r.parts}>
                      {(p, i) => (
                        <Show when={p.after !== undefined}>
                          <section class="docs-change">
                            <Show when={r.selected}>
                              <small>{t(r.selected?.includes(i()) ? 'accepted' : 'rejected')}</small>
                            </Show>
                            <Diff before={p.before} after={p.after!} />
                          </section>
                        </Show>
                      )}
                    </For>
                  </div>
                }
              >
                <ChangeReview
                  t={t}
                  parts={r.parts}
                  disabled={busy() || !!w.remote()}
                  apply={(selected) => void decide('accepted', r, selected)}
                  actions={() => (
                    <Button size="sm" variant="outline" disabled={busy()} onClick={() => void decide('rejected', r)}>
                      {t('rejectRevision')}
                    </Button>
                  )}
                />
              </Show>
              <Show when={r.mine && r.state === 'pending' && authoring()}>
                <Button variant="ghost" size="sm" disabled={busy()} onClick={() => void decide('withdrawn', r)}>
                  {t('withdraw')}
                </Button>
              </Show>
            </>
          )}
        </Show>
        <Show when={feed.error() || failed()}>
          <button
            type="button"
            role="alert"
            onClick={() => {
              feed.retry();
              refresh((n) => n + 1);
            }}
          >
            {t(failed() ?? 'failed')} · {t('retry')}
          </button>
        </Show>
      </div>
    </Dialog>
  );
}
export function SuggestionBar(props: Common) {
  const { w, t } = props,
    i18n = useI18n();
  const [mode, setMode] = createSignal<'send' | 'cancel'>();
  return (
    <div class="docs-suggestion docs-suggest-mode" role="status">
      <PenLine size={15} />
      <span>{t('suggestHint')}</span>
      <Button
        size="sm"
        variant="ghost"
        disabled={w.busy()}
        onClick={() => (w.dirty() ? setMode('cancel') : w.cancelSuggestion())}
      >
        {i18n.t('common.actions.cancel')}
      </Button>
      <Button
        size="sm"
        disabled={!w.dirty() || w.busy() || !!w.remote() || w.composing()}
        onClick={() => setMode('send')}
      >
        {t('compare')}
      </Button>
      <Show when={mode()}>
        <Dialog
          open
          class="max-w-2xl"
          title={t(mode() === 'send' ? 'sendSuggestion' : 'discardSuggestion')}
          closeLabel={i18n.t('common.actions.close')}
          onOpenChange={(v) => {
            if (!v && !w.busy()) setMode();
          }}
        >
          <div class="docs-modal docs-team-dialog">
            <For each={['title', 'markdown'] as const}>
              {(field) => (
                <Show when={w.head()![field] !== w.draft()[field]}>
                  <Diff before={w.head()![field]} after={w.draft()[field]} />
                </Show>
              )}
            </For>
            <Show when={w.remote() || w.failure()}>
              <p role="alert">{t(w.remote() ? 'stale' : w.failure()!)}</p>
            </Show>
            <div class="docs-controls">
              <Button variant="ghost" disabled={w.busy()} onClick={() => setMode()}>
                {i18n.t('common.actions.cancel')}
              </Button>
              <Show
                when={mode() === 'send'}
                fallback={
                  <Button variant="destructive" onClick={w.cancelSuggestion}>
                    {t('discardSuggestion')}
                  </Button>
                }
              >
                <Button loading={w.busy()} disabled={!!w.remote()} onClick={() => void w.submitSuggestion()}>
                  {t('sendSuggestion')}
                </Button>
              </Show>
            </div>
          </div>
        </Dialog>
      </Show>
    </div>
  );
}
