import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ResourceIcon } from './ResourceIcon';
import { AtSign, Check, LockKeyhole, PenLine, X } from 'lucide-solid';
import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { Diff } from './ChangeReview';
import { bytes, type ReviewPart } from './documentText';
import { ReferencePicker, mentionBoundary, mentionKey } from './References';
import type { DocsWorkspace, Label, Summary } from './workspace';

type Source = { id: string; title: string; revision: number; edit: boolean; parts?: ReviewPart[] };
type Review = { id: string; request: string; answer: string; sources: Source[] };
const reference = (row: Summary): Source => ({ id: row.id, title: row.title, revision: row.revision, edit: false });
export function JointDialog(props: {
  w: DocsWorkspace;
  t: (l: Label) => string;
  initial: string;
  close: () => void;
  sent: () => void;
  done: () => void;
}) {
  const { w, t } = props;
  const i18n = useI18n();
  const root = reference(w.head()!);
  const path = '/' + root.id + '/joint';
  const [sources, setSources] = createSignal([root]);
  const [review, setReview] = createSignal<Review>();
  const [previous, setPrevious] = createSignal('');
  const [message, setMessage] = createSignal(props.initial);
  const [picking, setPicking] = createSignal(true);
  const [loading, setLoading] = createSignal(true);
  const [pending, setPending] = createSignal<'generate' | 'apply' | 'dismiss'>();
  const [error, setError] = createSignal<Label>();
  const [chosen, setChosen] = createSignal<Record<string, number[]>>({});
  const [refresh, reload] = createSignal(0);
  const library = createMemo(() => new Map(w.library().map((row) => [row.id, row])));
  const duplicate = (s: Source) => sources().some((other) => other.id !== s.id && other.title === s.title);
  const current = () => w.head()?.id === root.id && !w.dirty() && !w.remote() && w.head()?.revision === root.revision;
  const available = (s: Source) => {
    const row = library().get(s.id);
    return row && !row.archived && row.revision === s.revision && (!s.edit || row.editable);
  };
  const valid = () => current() && sources().every(available);
  const targets = createMemo(() => sources().filter((s) => s.edit));
  const changes = createMemo(() =>
    targets().flatMap((s) => (s.parts ?? []).flatMap((p, index) => (p.after === undefined ? [] : [{ s, p, index }]))),
  );
  const selected = createMemo(() => Object.fromEntries(Object.entries(chosen()).filter(([, v]) => v.length)));
  const count = () => Object.keys(selected()).length;
  const tooLong = () => bytes(message().trim()) > 4096;
  let input: HTMLTextAreaElement | undefined;
  let active: AbortController | undefined;
  let serial = 0;
  let disposed = false;
  createEffect(() => {
    if (pending() === 'generate' && !valid()) active?.abort();
  });
  onCleanup(() => {
    disposed = true;
    active?.abort();
  });
  function focus() {
    queueMicrotask(() => input?.focus());
  }
  function selectAll() {
    const groups: Record<string, number[]> = {};
    for (const { s, index } of changes()) (groups[s.id] ??= []).push(index);
    setChosen(groups);
  }
  function show(result: Review) {
    if (result.id === (review()?.id ?? previous())) return;
    batch(() => {
      setPrevious('');
      setReview(result);
      setSources(result.sources);
      setPicking(false);
      setError();
    });
    selectAll();
  }
  function reuse() {
    const prior = review();
    if (!prior) return;
    batch(() => {
      setPrevious(prior.id);
      setReview();
      setSources(prior.sources.map((s) => ({ ...s, parts: undefined, edit: false })));
      setChosen({});
      setError();
    });
    focus();
  }
  function reset() {
    setPrevious('');
    setReview();
    setSources([root]);
    setPicking(true);
    setChosen({});
    setError();
  }
  createEffect(
    on([w.library, refresh], () => {
      if (pending()) return;
      const ticket = ++serial;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      void w
        .request<Review>(path, 'GET', undefined, controller.signal)
        .then((result) => {
          if (ticket !== serial || controller.signal.aborted) return;
          if (result.id) show(result);
          else if (review() || previous()) {
            reset();
            setError('jointStale');
          }
          setLoading(false);
        })
        .catch(() => {
          if (ticket === serial && !controller.signal.aborted) {
            setLoading(false);
            setError('failed');
          }
        });
    }),
  );
  async function run(action: 'generate' | 'apply' | 'dismiss') {
    if (pending() || loading() || !valid()) return;
    ++serial;
    setError();
    setPending(action);
    const controller = new AbortController();
    active = controller;
    try {
      if (action === 'generate') {
        const result = await w.request<Review>(
          path,
          'POST',
          {
            previous: previous(),
            request: message().trim(),
            sources: sources().map(({ id, revision, edit }) => ({ id, revision, edit })),
          },
          controller.signal,
        );
        if (disposed || controller.signal.aborted) return;
        props.sent();
        setMessage('');
        show(result);
      } else if (action === 'dismiss') {
        await w.request(path, 'DELETE', { id: review()!.id }, controller.signal);
        if (!disposed) reset();
      } else {
        const ok = await w.applyJoint(root.id, review()!.id, selected());
        if (disposed) return;
        if (ok) {
          props.done();
          return;
        }
        setError('jointStale');
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        const status = (e as { status?: number }).status;
        setError(status === 404 || status === 409 ? 'jointStale' : status === 413 ? 'jointLimit' : 'rediFailed');
        if (status === 404 || status === 409) void w.refresh();
      }
    } finally {
      if (!disposed) {
        active = undefined;
        setPending();
        reload((n) => n + 1);
      }
    }
  }
  function add(row: Summary) {
    if (sources().length >= 5 || sources().some((s) => s.id === row.id)) return;
    setSources([...sources(), reference(row)]);
    setPicking(false);
    focus();
  }
  function mention(e: KeyboardEvent | InputEvent) {
    if (
      !pending() &&
      mentionKey(e) &&
      input &&
      sources().length < 5 &&
      mentionBoundary(input.value.slice(0, input.selectionStart))
    ) {
      e.preventDefault();
      setPicking(true);
    }
  }
  const close = () => {
    if (!pending()) props.close();
  };
  return (
    <Dialog
      open
      title={t('joint')}
      class="max-w-2xl"
      footer={
        review() && valid() ? (
          <div class="docs-modal docs-joint docs-joint-footer">
            <Show when={changes().length}>
              <p>{t('jointApplyHint')}</p>
            </Show>
            <div class="docs-controls">
              <Button size="sm" variant="ghost" disabled={!!pending()} onClick={() => void run('dismiss')}>
                {t('discardJoint')}
              </Button>
              <Show when={review()?.answer}>
                <Button size="sm" variant="outline" disabled={!!pending()} onClick={reuse}>
                  {t('reuseDocs')}
                </Button>
              </Show>
              <Show when={changes().length}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!pending()}
                  onClick={() => (count() ? setChosen({}) : selectAll())}
                >
                  {t(count() ? 'clearAll' : 'selectAll')}
                </Button>
                <Button
                  size="sm"
                  disabled={!count() || !!pending()}
                  loading={pending() === 'apply'}
                  onClick={() => void run('apply')}
                >
                  <Check size={15} />
                  {t('jointApply')} · {count()}
                </Button>
              </Show>
            </div>
          </div>
        ) : undefined
      }
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <div class="docs-modal docs-joint">
        <Show when={error() || !valid()}>
          <p role="alert">{t(!valid() ? 'jointStale' : error()!)}</p>
        </Show>
        <Show when={!loading()} fallback={<p role="status">{i18n.t('common.status.loading')}</p>}>
          <Show when={valid()}>
            <Show when={!review()}>
              <div class="docs-joint-list">
                <For each={sources()}>
                  {(source, index) => (
                    <div class="docs-joint-source" data-edit={source.edit}>
                      <ResourceIcon kind="document" size={22} />
                      <span>
                        <strong>{source.title || t('blank')}</strong>
                        <small>
                          #{source.revision}
                          {duplicate(source) ? ' · ' + source.id.slice(0, 8) : ''}
                        </small>
                      </span>
                      <Show
                        when={library().get(source.id)?.editable && !review()}
                        fallback={<small>{source.edit ? t('editor') : t('viewer')}</small>}
                      >
                        <button
                          type="button"
                          aria-pressed={source.edit}
                          disabled={!!pending()}
                          onClick={() =>
                            setSources(sources().map((s) => (s.id === source.id ? { ...s, edit: !s.edit } : s)))
                          }
                        >
                          {source.edit ? <PenLine size={13} /> : <LockKeyhole size={13} />}
                          {t(source.edit ? 'editor' : 'viewer')}
                        </button>
                      </Show>
                      <Show when={index() > 0 && !review()}>
                        <button
                          type="button"
                          aria-label={t('removeRef') + ' · ' + (source.title || t('blank'))}
                          disabled={!!pending()}
                          onClick={() => setSources(sources().filter((s) => s.id !== source.id))}
                        >
                          <X size={14} />
                        </button>
                      </Show>
                    </div>
                  )}
                </For>
              </div>
            </Show>
            <Show
              when={review()}
              keyed
              fallback={
                <>
                  <p>{t(previous() ? 'replaceAnswer' : 'jointHint')}</p>
                  <Show
                    when={picking()}
                    fallback={
                      <>
                        <Show when={sources().length < 5}>
                          <button
                            type="button"
                            class="docs-add-ref"
                            disabled={!!pending()}
                            onClick={() => setPicking(true)}
                          >
                            <AtSign size={15} />
                            {t('addRef')}
                          </button>
                        </Show>
                        <textarea
                          ref={input}
                          rows={3}
                          aria-label={t('jointPrompt')}
                          placeholder={t('jointPrompt')}
                          value={message()}
                          maxLength={4096}
                          readOnly={!!pending()}
                          onInput={(e) => setMessage(e.currentTarget.value)}
                          onKeyDown={mention}
                          onBeforeInput={(e) => mention(e as InputEvent)}
                        />
                        <Show when={tooLong()}>
                          <p role="alert">{t('promptLimit')}</p>
                        </Show>
                        <div class="docs-controls">
                          <Show
                            when={!pending()}
                            fallback={
                              <Button variant="outline" onClick={() => active?.abort()}>
                                {t('stop')}
                              </Button>
                            }
                          >
                            <Button variant="ghost" onClick={close}>
                              {i18n.t('common.actions.cancel')}
                            </Button>
                          </Show>
                          <Button
                            loading={!!pending()}
                            disabled={tooLong() || !message().trim() || sources().length < 2 || !!pending()}
                            onClick={() => void run('generate')}
                          >
                            <RediIcon size={16} scene="working" />
                            {targets().length ? t('jointDraft') + ' · ' + targets().length : t('sendQuestion')}
                          </Button>
                        </div>
                      </>
                    }
                  >
                    <ReferencePicker
                      w={w}
                      t={t}
                      exclude={[
                        ...sources().map((s) => s.id),
                        ...w
                          .library()
                          .filter((r) => r.spreadsheet || r.dashboard)
                          .map((r) => r.id),
                      ]}
                      choose={(r) => {
                        if (r) add(r);
                      }}
                    />
                    <Show when={sources().length > 1}>
                      <div class="docs-controls">
                        <Button variant="ghost" size="sm" onClick={() => setPicking(false)}>
                          {i18n.t('common.actions.cancel')}
                        </Button>
                      </div>
                    </Show>
                  </Show>
                </>
              }
            >
              {(result) => (
                <>
                  <div class="docs-source-tags">
                    <For each={sources()}>
                      {(s) => (
                        <span title={s.title}>
                          {s.edit ? <PenLine size={13} /> : <LockKeyhole size={13} />}
                          <strong>{s.title || t('blank')}</strong> #{s.revision}
                        </span>
                      )}
                    </For>
                  </div>
                  <div class="docs-joint-review">
                    <div class="docs-user-turn">{result.request}</div>
                    <Show when={!result.answer} fallback={<div class="docs-answer">{result.answer}</div>}>
                      <For each={targets()}>
                        {(s) => (
                          <section>
                            <strong>
                              {s.title || t('blank')}
                              {duplicate(s) ? ' · ' + s.id.slice(0, 8) : ''}
                            </strong>
                            <For each={changes().filter((c) => c.s === s)} fallback={<p>{t('unchanged')}</p>}>
                              {({ p, index }, i) => (
                                <div class="docs-change" data-selected={chosen()[s.id]?.includes(index)}>
                                  <label>
                                    <input
                                      type="checkbox"
                                      disabled={!!pending()}
                                      checked={chosen()[s.id]?.includes(index)}
                                      onChange={(e) => {
                                        const before = chosen()[s.id] ?? [];
                                        setChosen({
                                          ...chosen(),
                                          [s.id]: e.currentTarget.checked
                                            ? [...before, index].sort((a, b) => a - b)
                                            : before.filter((v) => v !== index),
                                        });
                                      }}
                                    />
                                    {t('change')} {i() + 1}
                                  </label>
                                  <Diff before={p.before} after={p.after!} />
                                </div>
                              )}
                            </For>
                          </section>
                        )}
                      </For>
                    </Show>
                  </div>
                </>
              )}
            </Show>
          </Show>
        </Show>
      </div>
    </Dialog>
  );
}
