import { Button, Input } from '@floegence/floe-webapp-core/ui';
import {
  Archive,
  BookOpen,
  Check,
  ChevronsLeft,
  CodeXml,
  Download,
  FilePlus2,
  FileText,
  History,
  KeyRound,
  PanelLeft,
  PenLine,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Users,
} from 'lucide-solid';
import { createEffect, createMemo, createSignal, For, on, Show, untrack } from 'solid-js';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { readRendererScopedUIStorageItem, writeRendererScopedUIStorageItem } from '../services/uiStorage';
import { DocumentDialogs, type Panel } from './DocumentDialogs';
import { RediSidebar, type WritingAction, type WritingSession } from './RediSidebar';
import { SelectionTools } from './SelectionTools';
import { RichEditor } from './RichEditor';
import { createDocsWorkspace, type DocumentRequest, type EditTarget, type Label } from './workspace';
import './docs.css';

type Navigation = { request?: DocumentRequest; consumed?: (request: DocumentRequest) => void };
export default function DocsPage(props: { visible: boolean } & Navigation) {
  const env = useEnvContext();
  const i18n = useI18n();
  const access = () => env.resourceCacheAccess?.();
  // A revalidating connection may keep its own draft, never another principal's.
  const scope = createMemo<string | undefined>((previous) => {
    const auth = access();
    if (auth?.phase === 'ready') return auth.authenticatedScope;
    return auth?.phase === 'revalidating' ? previous : undefined;
  });
  return (
    <Show
      when={scope()}
      keyed
      fallback={
        <div class="docs-empty" role="status">
          <Show
            when={access()?.error || access()?.phase === 'denied' || access()?.phase === 'ready'}
            fallback={i18n.t('docs.offline')}
          >
            <span>{i18n.t('docs.failed')}</span>
            <Show when={access()?.retry}>
              {(retry) => <Button onClick={() => retry()()}>{i18n.t('docs.retry')}</Button>}
            </Show>
          </Show>
        </div>
      }
    >
      {(actor) => (
        <DocsLibrary
          scope={actor}
          request={props.request}
          consumed={props.consumed}
          visible={props.visible}
          ready={access()?.phase === 'ready'}
          write={!!env.env()?.permissions?.can_write}
          execute={!!env.env()?.permissions?.can_execute}
        />
      )}
    </Show>
  );
}

export function DocsLibrary(
  props: Navigation & {
    scope: string;
    visible: boolean;
    ready: boolean;
    write: boolean;
    execute: boolean;
  },
) {
  const i18n = useI18n();
  const t = (key: Label) => i18n.t(('docs.' + key) as `docs.${Label}`);
  const w = createDocsWorkspace({
    scope: props.scope,
    ready: () => props.ready,
    visible: () => props.visible,
    writable: () => props.write,
  });
  const [filter, setFilter] = createSignal<'all' | 'shared' | 'archived'>('all');
  const [query, setQuery] = createSignal('');
  const [source, setSource] = createSignal(false);
  const [collapsed, setCollapsed] = createSignal(false);
  const [detail, setDetail] = createSignal(false);
  const [panel, setPanel] = createSignal<Panel>();
  const [reviewID, setReviewID] = createSignal<string>();
  const [writing, setWriting] = createSignal<WritingSession>();
  const [expanded, setExpanded] = createSignal(false);
  let askButton: HTMLButtonElement | undefined;
  let opening = 0;
  const sidebar = () => !!writing() && expanded();
  const hideSidebar = () => {
    opening++;
    setExpanded(false);
    queueMicrotask(() => askButton?.focus());
  };
  function resetWriting() {
    opening++;
    setExpanded(false);
    setWriting(undefined);
  }
  const [bound, setBound] = createSignal(false);
  const canAsk = () => props.execute && w.editable() && (source() || bound()) && !w.composing();
  const key = 'redeven.docs.current:' + props.scope;
  let container!: HTMLElement;
  let capture: ((whole?: boolean) => EditTarget) | undefined;
  let text: HTMLTextAreaElement | undefined, title: HTMLInputElement | undefined;
  let newTitle = false;
  const rows = createMemo(() =>
    w
      .library()
      .filter(
        (row) =>
          row.archived === (filter() === 'archived') &&
          (filter() !== 'shared' || !row.owner) &&
          (row.title || t('blank')).toLocaleLowerCase().includes(query().trim().toLocaleLowerCase()),
      ),
  );
  const close = () => {
    setPanel(undefined);
    setReviewID(undefined);
    w.reviewing(false);
  };
  createEffect(
    on(w.loaded, (loaded) => {
      if (!loaded || w.head() || w.busy() || props.request?.scope === props.scope) return;
      const last = readRendererScopedUIStorageItem(key);
      const first =
        w.library().find((row) => row.id === last && !row.archived) ?? w.library().find((row) => !row.archived);
      if (first) void w.open(first.id);
    }),
  );
  createEffect(
    on(w.epoch, () => {
      if (panel() === 'join' || panel() === 'compare') {
        setDetail(true);
        setFilter('all');
        setQuery('');
      }
      close();
      const doc = w.head();
      if (!doc || writing()?.base.id !== doc.id) resetWriting();
      if (!doc) {
        setDetail(false);
        setCollapsed(false);
        return;
      }
      writeRendererScopedUIStorageItem(key, doc.id);
      if (newTitle) {
        newTitle = false;
        queueMicrotask(() => title?.focus());
      }
    }),
  );
  createEffect(
    on(
      () => props.ready,
      (ready) => {
        if (!ready) close();
      },
    ),
  );
  createEffect(() => {
    const req = props.request;
    if (!req || !props.visible || !props.ready || !w.loaded() || w.busy() || w.composing() || panel()) return;
    untrack(() => {
      props.consumed?.(req);
      if (req.scope !== props.scope) return;
      void w.open(req.id).then((ok) => {
        if (!ok || w.head()?.id !== req.id || props.request || !props.visible) return;
        setDetail(true);
        setQuery('');
        setFilter(w.head()?.archived ? 'archived' : 'all');
        if (req.proposalID) void show('review', req.proposalID);
      });
    });
  });
  createEffect(() => {
    if (!props.execute || !props.write || !props.ready || !w.head()?.editable || w.remote()?.editable === false)
      resetWriting();
  });
  function captureTarget(whole: boolean): EditTarget | undefined {
    if (!source()) return capture?.(whole);
    if (!text) return;
    const before = text.value,
      from = whole ? 0 : text.selectionStart,
      to = whole ? 0 : text.selectionEnd;
    return {
      range: from !== to ? from + '-' + to : undefined,
      selection: from !== to ? before.slice(from, to) : undefined,
      replace(value) {
        if (before !== w.draft().markdown || !w.editable()) return false;
        w.update({ markdown: from === to ? value : before.slice(0, from) + value + before.slice(to) });
        return true;
      },
    };
  }
  async function startWriting(kind: 'header' | 'selection' | 'new', action?: WritingAction) {
    if (!canAsk() || w.remote()) return;
    if (kind === 'header' && sidebar()) {
      hideSidebar();
      return;
    }
    const target = captureTarget(kind === 'new');
    if (!target || (kind === 'selection' && !target.selection)) return;
    if (
      kind === 'header' &&
      writing() &&
      (!target.selection || (writing()!.base === w.head() && writing()!.target.range === target.range))
    ) {
      setExpanded(true);
      return;
    }
    const token = ++opening,
      epoch = w.epoch(),
      original = w.draft();
    if (
      !(await w.flush()) ||
      token !== opening ||
      epoch !== w.epoch() ||
      w.remote() ||
      !canAsk() ||
      original !== w.draft() ||
      !props.visible
    )
      return;
    setWriting({ base: w.head()!, target, action });
    setExpanded(true);
    setDetail(true);
  }
  async function show(mode: Panel, proposalID?: string) {
    const id = w.head()?.id;
    const before = w.epoch();
    if (mode !== 'compare' && (!(await w.flush()) || id !== w.head()?.id || before !== w.epoch() || w.remote())) return;
    w.reviewing(mode === 'history' || mode === 'review');
    setReviewID(proposalID);
    setPanel(mode);
  }
  async function create() {
    newTitle = true;
    const ok = await w.create();
    newTitle = false;
    if (ok) {
      setQuery('');
      setFilter('all');
      setDetail(true);
    }
  }
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([w.draft().markdown], { type: 'text/markdown;charset=utf-8' }));
    link.download = (w.draft().title || t('blank')) + '.md';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function retry() {
    w.setFailure(undefined);
    await w.refresh();
    if (w.dirty() && !w.failure()) void w.save();
  }
  const status = (): Label =>
    w.offline() || !props.ready
      ? 'offline'
      : w.saving()
        ? 'saving'
        : w.dirty()
          ? 'pending'
          : w.head()?.archived
            ? 'archived'
            : w.editable()
              ? 'saved'
              : 'viewer';
  const toggleLibrary = () => {
    if (sidebar() && container.clientWidth <= 1080) {
      setExpanded(false);
      setCollapsed(false);
      setDetail(false);
      return;
    }
    setDetail(false);
    setCollapsed(container.clientWidth > 660 && !collapsed());
  };
  function choose(id: string) {
    if (id === w.head()?.id) {
      setDetail(true);
      return;
    }
    void w.open(id).then((ok) => {
      if (ok) setDetail(true);
    });
  }
  return (
    <section
      ref={container}
      class="docs-page"
      aria-label={t('title')}
      data-detail={detail()}
      data-collapsed={collapsed()}
      data-writing={sidebar()}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          void w.save();
        }
      }}
    >
      <aside aria-label={t('access')}>
        <header>
          <BookOpen size={18} />
          <strong>{t('title')}</strong>
          <span class="docs-space" />
          <button
            class="docs-icon"
            type="button"
            title={t('join')}
            aria-label={t('join')}
            onClick={() => void show('join')}
            disabled={w.busy() || !props.ready}
          >
            <KeyRound />
          </button>
          <Show when={props.write}>
            <button
              class="docs-icon"
              type="button"
              title={t('create')}
              aria-label={t('create')}
              disabled={w.busy() || !props.ready}
              onClick={() => void create()}
            >
              <Plus />
            </button>
          </Show>
        </header>
        <div class="docs-search">
          <Input
            aria-label={t('search')}
            placeholder={t('search')}
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
        </div>
        <div class="docs-filters">
          <For each={['all', 'shared', 'archived'] as const}>
            {(kind) => (
              <button
                type="button"
                title={t(kind)}
                aria-label={t(kind)}
                aria-pressed={filter() === kind}
                onClick={() => setFilter(kind)}
              >
                <Show when={kind !== 'all'} fallback={<span>{t(kind)}</span>}>
                  {kind === 'archived' ? <Archive size={15} /> : <Users size={15} />}
                </Show>
              </button>
            )}
          </For>
        </div>
        <div class="docs-rows" aria-busy={!w.loaded()}>
          <For
            each={rows()}
            fallback={
              <Show when={w.loaded()}>
                <p>{t('empty')}</p>
              </Show>
            }
          >
            {(row) => {
              const selected = () => row.id === w.head()?.id;
              const name = () => (selected() ? w.draft().title : row.title) || t('blank');
              return (
                <button
                  type="button"
                  class="docs-row"
                  aria-current={selected() ? 'page' : undefined}
                  disabled={w.busy()}
                  onClick={() => choose(row.id)}
                >
                  {row.owner ? <FileText size={16} /> : <Users size={16} aria-label={t('shared')} />}
                  <span>
                    <span title={name()}>{name()}</span>
                    <small>
                      {i18n.formatDateTime(row.updated, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </small>
                  </span>
                  <Show when={row.proposal_id}>
                    <Sparkles size={15} class="docs-spark" aria-label={t('review')} />
                  </Show>
                </button>
              );
            }}
          </For>
        </div>
        <Show when={w.failure() && !w.remote()}>
          <button type="button" class="docs-retry" onClick={retry}>
            {t(w.failure()!)} · {t('retry')}
          </button>
        </Show>
        <Show when={w.remote()}>
          <Button size="sm" class="docs-sidebar-compare" onClick={() => void show('compare')}>
            {t('compare')}
          </Button>
        </Show>
      </aside>
      <main onCompositionStart={() => w.compose(true)} onCompositionEnd={() => w.compose(false)}>
        <Show
          when={w.head()}
          fallback={
            <div class="docs-empty">
              <FilePlus2 size={38} />
              <h2>{t(w.failure() ?? (w.loaded() ? 'empty' : 'title'))}</h2>
              <Show when={props.write}>
                <Button disabled={!props.ready || w.busy()} onClick={() => void create()}>
                  {t('create')}
                </Button>
              </Show>
            </div>
          }
        >
          {(doc) => (
            <>
              <header>
                <button
                  class="docs-icon"
                  type="button"
                  aria-label={t('access')}
                  title={t('access')}
                  onClick={toggleLibrary}
                >
                  <Show when={!collapsed()} fallback={<PanelLeft />}>
                    <ChevronsLeft />
                  </Show>
                </button>
                <span class="docs-status" role="status">
                  <Show when={status() === 'saved'}>
                    <Check size={14} />
                  </Show>
                  {t(status())}
                </span>
                <span class="docs-space" />
                <Show when={props.execute && doc().editable && props.write}>
                  <button
                    ref={askButton}
                    class="docs-ask"
                    aria-expanded={sidebar()}
                    type="button"
                    disabled={!canAsk() || !!w.remote()}
                    onMouseDown={(e) => e.preventDefault()}
                    aria-label={t('redi')}
                    title={t('redi')}
                    onClick={() => void startWriting('header')}
                  >
                    <Sparkles size={15} />
                    <span>{t('redi')}</span>
                  </button>
                </Show>
                <button
                  type="button"
                  class="docs-icon"
                  disabled={w.composing()}
                  aria-label={t(source() ? 'rich' : 'source')}
                  title={t(source() ? 'rich' : 'source')}
                  aria-pressed={source()}
                  onClick={() => {
                    resetWriting();
                    setSource((s) => !s);
                  }}
                >
                  {source() ? <PenLine /> : <CodeXml />}
                </button>
                <button
                  type="button"
                  class="docs-icon"
                  aria-label={t('history')}
                  title={t('history')}
                  onClick={() => void show('history')}
                >
                  <History />
                </button>
                <button type="button" class="docs-icon" aria-label={t('export')} title={t('export')} onClick={download}>
                  <Download />
                </button>
                <Show when={props.write && doc().owner}>
                  <Show
                    when={!doc().archived}
                    fallback={
                      <button
                        type="button"
                        class="docs-icon"
                        aria-label={t('restore')}
                        title={t('restore')}
                        onClick={() =>
                          void w.mutate({ archived: false }).then((ok) => {
                            if (ok) setFilter('all');
                          })
                        }
                      >
                        <RotateCcw />
                      </button>
                    }
                  >
                    <button
                      type="button"
                      class="docs-icon"
                      aria-label={t('share')}
                      title={t('share')}
                      onClick={() => void show('share')}
                    >
                      <Share2 />
                    </button>
                    <button
                      type="button"
                      class="docs-icon"
                      aria-label={t('archive')}
                      title={t('archive')}
                      onClick={() => void show('archive')}
                    >
                      <Archive />
                    </button>
                  </Show>
                </Show>
              </header>
              <Show when={w.remote() || w.failure()}>
                <div class="docs-warning" role="alert">
                  <span>{t(w.remote() ? 'conflict' : w.failure()!)}</span>
                  <Button size="sm" variant="outline" onClick={() => (w.remote() ? void show('compare') : retry())}>
                    {t(w.remote() ? 'compare' : 'retry')}
                  </Button>
                </div>
              </Show>
              <Show when={!w.remote() && !w.failure() && w.proposalID()}>
                {(id) => (
                  <div class="docs-suggestion" role="status">
                    <Sparkles size={16} aria-hidden="true" />
                    <span>{t('review')}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={w.busy() || w.composing() || !props.ready}
                      onClick={() => void show('review', id())}
                    >
                      {t('compare')}
                    </Button>
                  </div>
                )}
              </Show>
              <SelectionTools
                t={t}
                enabled={props.visible && canAsk() && !w.remote() && !panel()}
                open={(key) => void startWriting('selection', key)}
              />
              <div class="docs-scroll">
                <div class="docs-sheet">
                  <input
                    ref={title}
                    class="docs-title"
                    aria-label={t('title')}
                    maxLength={240}
                    value={w.draft().title}
                    placeholder={t('blank')}
                    readOnly={!w.editable()}
                    onInput={(e) => w.update({ title: e.currentTarget.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.isComposing) {
                        e.preventDefault();
                        e.currentTarget
                          .closest('.docs-sheet')
                          ?.querySelector<HTMLElement>('.ProseMirror,textarea')
                          ?.focus();
                      }
                    }}
                  />
                  <Show when={w.epoch()} keyed>
                    {(_epoch) => (
                      <Show
                        when={!source()}
                        fallback={
                          <textarea
                            ref={text}
                            aria-label={t('source')}
                            value={w.draft().markdown}
                            class="docs-source"
                            readOnly={!w.editable()}
                            spellcheck={false}
                            onInput={(e) => w.update({ markdown: e.currentTarget.value })}
                          />
                        }
                      >
                        <RichEditor
                          initial={untrack(w.draft).markdown}
                          editable={w.editable()}
                          label={t}
                          change={(markdown) => w.update({ markdown })}
                          failure={w.setFailure}
                          fallback={() => {
                            setSource(true);
                            w.setFailure('failed');
                          }}
                          bind={(value) => {
                            capture = value;
                            setBound(!!value);
                          }}
                        />
                      </Show>
                    )}
                  </Show>
                </div>
              </div>
            </>
          )}
        </Show>
      </main>
      <Show when={writing()} keyed>
        {(session) => (
          <RediSidebar
            session={session}
            w={w}
            t={t}
            open={expanded()}
            close={hideSidebar}
            restart={() => void startWriting('new')}
          />
        )}
      </Show>
      <Show when={panel()} keyed>
        {(mode) => (
          <DocumentDialogs mode={mode} w={w} reviewID={reviewID()} t={t} editable={w.editable()} close={close} />
        )}
      </Show>
    </section>
  );
}
