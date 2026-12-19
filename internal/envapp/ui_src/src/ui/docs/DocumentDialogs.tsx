import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Button, Input, Textarea } from '@floegence/floe-webapp-core/ui';
import { diffWordsWithSpace } from 'diff';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { bytes, type EditTarget, type Label, type Proposal, type Snapshot, type Summary } from './workspace';

export type Panel = 'archive' | 'history' | 'join' | 'share' | 'compare' | 'redi' | 'review';
export type DocsWorkspace = ReturnType<typeof import('./workspace').createDocsWorkspace>;

function Diff(props: { before: string; after: string }) {
  const chunks = createMemo(
    () =>
      diffWordsWithSpace(props.before, props.after, { maxEditLength: 240, timeout: 60 }) ?? [
        { removed: true, added: false, value: props.before },
        { removed: false, added: true, value: props.after },
      ],
  );
  return (
    <div class="docs-diff">
      <For each={chunks()}>
        {(part) => (part.added ? <ins>{part.value}</ins> : part.removed ? <del>{part.value}</del> : part.value)}
      </For>
    </div>
  );
}

export function DocumentDialogs(props: {
  mode: Panel;
  w: DocsWorkspace;
  t: (key: Label) => string;
  close: () => void;
  target?: EditTarget;
  reviewID?: string;
  editable: boolean;
  redi: boolean;
}) {
  const { t, w, mode } = props;
  const { request } = w;
  const i18n = useI18n();
  const base = w.head();
  const id = '/' + base?.id;
  const controller = new AbortController();
  const signal = controller.signal;
  onCleanup(() => controller.abort());
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<Label>();
  const [message, setMessage] = createSignal<Label>();
  const [code, setCode] = createSignal('');
  const [edit, setEdit] = createSignal(false);
  const [history, setHistory] = createSignal<Summary[]>([]);
  const [more, setMore] = createSignal(false);
  const [past, setPast] = createSignal<Snapshot>();
  const [prompt, setPrompt] = createSignal('');
  const [review, setReview] = createSignal<Proposal>();
  const available = () => !!props.reviewID && props.reviewID === w.proposalID() && w.remote()?.editable !== false;
  const [proposal, setProposal] = createSignal('');
  const stale = () => w.head() !== base || !!w.remote() || w.dirty();
  async function run(task: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await task();
    } catch (e) {
      if (!signal.aborted) {
        const status = (e as { status?: number })?.status;
        setError(status === 409 ? 'stale' : status === 413 ? 'editLimit' : mode === 'redi' ? 'rediFailed' : 'failed');
        if (status === 404 || status === 409) void w.refresh();
      }
    } finally {
      setBusy(false);
    }
  }
  async function change(task: Promise<boolean>) {
    if (await task) props.close();
    else setError(w.failure() ?? 'failed');
  }
  function load() {
    void run(async () => {
      const rows = await request<Summary[]>(
        id + '/history/' + (history().at(-1)?.revision ?? 0),
        'GET',
        undefined,
        signal,
      );
      setHistory((prev) => [...prev, ...rows]);
      setMore(rows.length === 50);
    });
  }
  onMount(() => {
    if (mode === 'history') load();
    if (mode === 'review' && available())
      void run(async () => {
        const p = await request<Proposal>(id + '/proposal/' + props.reviewID, 'GET', undefined, signal);
        if (!signal.aborted && p.id === props.reviewID) setReview(p);
      });
  });
  async function suggest() {
    const selection = props.target?.selection;
    if (bytes(selection ?? base!.markdown) > 65536) {
      setError('editLimit');
      return;
    }
    const data = await request<{ markdown: string }>(
      id + '/suggest',
      'POST',
      { revision: base!.revision, selection, request: prompt().trim() },
      signal,
    );
    if (!signal.aborted) setProposal(data.markdown);
  }
  const close = () => {
    if (mode === 'redi' || (mode === 'review' && !w.busy()) || !busy()) props.close();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t(mode)}
      closeLabel={i18n.t('common.actions.close')}
      class={['compare', 'redi', 'history', 'review'].includes(mode) ? 'max-w-3xl' : 'max-w-md'}
    >
      <div class="docs-modal">
        <Show when={mode === 'join'}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (code().trim()) void run(() => change(w.join(code().trim())));
            }}
          >
            <Input
              value={code()}
              aria-label={t('code')}
              placeholder={t('code')}
              onInput={(e) => setCode(e.currentTarget.value)}
              autocomplete="off"
              disabled={busy()}
            />
            <Button type="submit" loading={busy()} disabled={!code().trim()}>
              {t('join')}
            </Button>
          </form>
        </Show>
        <Show when={mode === 'archive'}>
          <p>{t('archiveAsk')}</p>
          <div class="docs-controls">
            <Button variant="ghost" onClick={close}>
              {i18n.t('common.actions.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={!props.editable || stale()}
              loading={busy()}
              onClick={() => void run(() => change(w.mutate({ archived: true })))}
            >
              {t('archive')}
            </Button>
          </div>
        </Show>
        <Show when={mode === 'share'}>
          <strong>{base?.title || t('blank')}</strong>
          <p>{t('inviteHint')}</p>
          <div class="docs-controls">
            <For each={['viewer', 'editor'] as const}>
              {(role) => (
                <Button
                  size="sm"
                  variant={edit() === (role === 'editor') ? 'secondary' : 'ghost'}
                  aria-pressed={edit() === (role === 'editor')}
                  disabled={busy()}
                  onClick={() => {
                    setEdit(role === 'editor');
                    setCode('');
                    setMessage(undefined);
                  }}
                >
                  {t(role)}
                </Button>
              )}
            </For>
            <Button
              size="sm"
              loading={busy()}
              disabled={!props.editable}
              onClick={() =>
                void run(async () => {
                  const invitation = await request<{ code: string }>(
                    id + '/invite',
                    'POST',
                    { editable: edit() },
                    signal,
                  );
                  setCode(invitation.code);
                })
              }
            >
              {t('invite')}
            </Button>
          </div>
          <Show when={code()}>
            <Input value={code()} aria-label={t('code')} readOnly onFocus={(e) => e.currentTarget.select()} />
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(code());
                  setMessage('copied');
                })
              }
            >
              {t('copy')}
            </Button>
          </Show>
          <Button
            size="sm"
            variant="ghost"
            disabled={!props.editable || busy()}
            onClick={() =>
              void run(async () => {
                await request(id + '/access', 'DELETE', undefined, signal);
                setCode('');
                setMessage('revoked');
              })
            }
          >
            {t('revoke')}
          </Button>
        </Show>
        <Show when={mode === 'compare' && w.remote()}>
          {(latest) => (
            <>
              <p>{t('conflict')}</p>
              <div class="docs-compare">
                <For each={['mine', 'remote'] as const}>
                  {(kind) => {
                    const value = () => (kind === 'mine' ? w.draft() : latest());
                    return (
                      <section>
                        <strong>{t(kind)}</strong>
                        <div class="docs-diff">
                          {value().title}
                          <br />
                          {value().markdown}
                        </div>
                      </section>
                    );
                  }}
                </For>
              </div>
              <div class="docs-controls">
                <Button
                  variant="outline"
                  disabled={busy()}
                  onClick={() => {
                    w.discard();
                    props.close();
                  }}
                >
                  {t('useRemote')}
                </Button>
                <Button loading={busy()} onClick={() => void run(() => change(w.create(true)))}>
                  {t('keep')}
                </Button>
              </div>
            </>
          )}
        </Show>
        <Show when={mode === 'history'}>
          <div class="docs-history">
            <div role="group" aria-label={t('history')}>
              <For each={history()}>
                {(v) => (
                  <button
                    type="button"
                    disabled={busy()}
                    aria-pressed={(past()?.revision ?? base?.revision) === v.revision}
                    onClick={() =>
                      void run(async () =>
                        setPast(await request<Snapshot>(id + '/version/' + v.revision, 'GET', undefined, signal)),
                      )
                    }
                  >
                    <strong>
                      {'#' + v.revision} {v.revision === base?.revision ? t('current') : ''}
                    </strong>
                    <small>{i18n.formatDateTime(v.updated, { dateStyle: 'medium', timeStyle: 'medium' })}</small>
                  </button>
                )}
              </For>
              <Show when={more()}>
                <Button variant="ghost" size="sm" onClick={load}>
                  {t('more')}
                </Button>
              </Show>
            </div>
            <section>
              <strong>{(past() ?? base)?.title || t('blank')}</strong>
              <div class="docs-diff">{(past() ?? base)?.markdown}</div>
            </section>
          </div>
          <Show when={props.editable && past() && past()!.revision !== base?.revision}>
            <Button
              loading={busy()}
              disabled={stale()}
              onClick={() => void run(() => change(w.mutate({ restore: past()!.revision })))}
            >
              {t('restore') + ' #' + past()!.revision}
            </Button>
          </Show>
        </Show>
        <Show when={mode === 'review'}>
          <Show when={available()} fallback={<p role="status">{t('resolved')}</p>}>
            <Show
              when={review()}
              keyed
              fallback={
                <Show when={busy()}>
                  <p role="status">{i18n.t('common.status.loading')}</p>
                </Show>
              }
            >
              {(p) => {
                const outdated = () => stale() || base!.revision !== p.base_revision;
                return (
                  <>
                    <div class="docs-version-pair">
                      <span>
                        {t('current')} #{w.remote()?.revision ?? base!.revision}
                      </span>
                      <span>
                        {t('basedOn')} #{p.base_revision}
                      </span>
                    </div>
                    <Show when={outdated()}>
                      <p role="alert">{t('outdated')}</p>
                    </Show>
                    <Show
                      when={(w.remote() ?? base!).title !== p.title}
                      fallback={<strong>{p.title || t('blank')}</strong>}
                    >
                      <Diff before={(w.remote() ?? base!).title || t('blank')} after={p.title || t('blank')} />
                    </Show>
                    <Diff before={(w.remote() ?? base!).markdown} after={p.markdown} />
                    <div class="docs-controls">
                      <Button
                        variant="ghost"
                        disabled={!props.editable || busy() || w.dirty()}
                        onClick={() => void run(() => change(w.resolveProposal(p, false)))}
                      >
                        {t('dismiss')}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={!props.editable || busy()}
                        onClick={() => void run(() => change(w.create(true, p)))}
                      >
                        {t('keep')}
                      </Button>
                      <Button
                        disabled={!props.editable || busy() || outdated()}
                        onClick={() => void run(() => change(w.resolveProposal(p, true)))}
                      >
                        {t('accept')}
                      </Button>
                    </div>
                  </>
                );
              }}
            </Show>
          </Show>
        </Show>
        <Show when={mode === 'redi'}>
          <strong>
            {t(props.target?.selection === undefined ? 'whole' : 'selection')} · {base?.title || t('blank')}
          </strong>
          <Show when={props.target?.selection}>
            <div class="docs-passage">{props.target?.selection}</div>
          </Show>
          <Textarea
            rows={3}
            maxLength={4096}
            aria-label={t('prompt')}
            value={prompt()}
            onInput={(e) => {
              setPrompt(e.currentTarget.value);
              setProposal('');
            }}
            disabled={busy()}
            placeholder={t('prompt')}
          />
          <Show when={proposal()}>
            <Diff before={props.target?.selection ?? base!.markdown} after={proposal()} />
          </Show>
          <div class="docs-controls">
            <Button
              variant="outline"
              disabled={stale() || !props.redi || !prompt().trim()}
              loading={busy()}
              onClick={() => void run(suggest)}
            >
              {t('propose')}
            </Button>
            <Show when={proposal()}>
              <Button
                disabled={stale() || busy() || !props.redi}
                onClick={() =>
                  void run(async () => {
                    if (stale() || !props.target?.replace(proposal())) {
                      setError('stale');
                      return;
                    }
                    props.close();
                    void w.save();
                  })
                }
              >
                {t('accept')}
              </Button>
            </Show>
          </div>
        </Show>
        <Show when={error() || ((mode === 'redi' || mode === 'history') && stale() ? 'stale' : undefined)}>
          {(reason) => <p role="alert">{t(reason())}</p>}
        </Show>
        <Show when={message()}>{(status) => <p role="status">{t(status())}</p>}</Show>
      </div>
    </Dialog>
  );
}
