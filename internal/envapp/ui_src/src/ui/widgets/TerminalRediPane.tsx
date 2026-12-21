import { batch, createEffect, createSignal, lazy, on, onCleanup, Show, Suspense, ErrorBoundary, type JSX } from 'solid-js';
import { Dropdown, Switch } from '@floegence/floe-webapp-core/ui';
import { ChevronDown, ExternalLink, History, SquarePen, Terminal, X, Plus } from 'lucide-solid';
import type { FlowerConversationParts, FlowerEmbeddedConversation } from '../../../../../flower_ui/src';
import { FlowerConversationLayout } from '../../../../../flower_ui/src/FlowerConversationLayout';
import { RediIcon } from '../icons/RediIcon';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import type { TerminalSharing, TerminalEligibility } from './TerminalSharing';
import { createTerminalReferenceSource } from './terminalReferenceSource';
import type { SemanticTerminalViewportHandle } from './semanticTerminalViewport';
import { terminalReferenceText } from '../i18n/locales/terminalReferences';
import { useTerminalPreferences } from '../services/terminalPreferences';
import './terminal-redi.css';

const EnvAIPage = lazy(() => import('../pages/EnvAIPage').then((m) => ({ default: m.EnvAIPage })));
export type TerminalComposer = NonNullable<FlowerEmbeddedConversation['terminal']>;
export type TerminalProjectTarget = {
  id: string;
  title: string;
  composer: TerminalComposer;
  thread: string;
  valid: () => boolean;
};
export type ProjectChatDestination = {
  title: string;
  replacement?: string;
  open: (target: TerminalProjectTarget) => void;
};

type Props = {
  id: string;
  title: string;
  visible: boolean;
  selected: boolean;
  sharing: TerminalSharing;
  viewport: () => SemanticTerminalViewportHandle | undefined;
  close: () => void;
  locate: (sessionID: string) => void;
  useProject?: ProjectChatDestination;
};

// One controller per source, independent of layout and focus. Only a visible
// pane loads the conversation surface. A view never stores a thread or grant.
export function createTerminalRedi(props: Props) {
  const env = useEnvContext(),
    i18n = useI18n();
  const sharing = props.sharing,
    copy = sharing.copy;
  const grant = () => sharing.grant(props.id);
  const preferences = useTerminalPreferences();
  const references = createTerminalReferenceSource({
    title: () => props.title, viewport: () => disposed ? undefined : props.viewport(),
    locale: i18n.locale, copy: () => terminalReferenceText[i18n.locale()],
    mode: preferences.referenceMode, save: preferences.setReferenceMode,
  });
  const [attached, attach] = createSignal(true);
  const [viewOnly, setViewOnly] = createSignal(false);
  const [mounted, setMounted] = createSignal(false);
  const [opened, setOpened] = createSignal(false);
  const [details, setDetails] = createSignal<TerminalEligibility | null>();
  const [menu, setMenu] = createSignal(false);
  const [tasks, setTasks] = createSignal<Awaited<ReturnType<TerminalSharing['choices']>>>([]);
  const [thread, setThread] = createSignal('');
  const [titles, setTitles] = createSignal<Record<string, string>>({});
  const [recent, setRecent] = createSignal<string[]>([]);
  const [checking, check] = createSignal(0);
  const [parts, setParts] = createSignal<FlowerConversationParts>();
  const [focus, requestFocus] = createSignal(0);
  const [refreshing, setRefreshing] = createSignal(false);

  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  createEffect(
    on(
      sharing.scope,
      () => {
        setMenu(false);
        setMounted(false);
        setOpened(false);
        setDetails(undefined);
        references.reset();
        setViewOnly(false);
        setRecent([]);
        setTitles({});
        setThread('');
        attach(true);
      },
      { defer: true },
    ),
  );
  createEffect(() => {
    if (sharing.stopped(props.id)) attach(false);
  });
  createEffect(() => {
    if (props.visible) setOpened(true);
    else setMenu(false);
  });
  const focusComposer = () => requestFocus((n) => n + 1);
  function ask(request: ReturnType<typeof references.prepare>) {
    batch(() => {
      if (props.useProject) openProject(grant()?.thread_id || '');
      else {
        if (grant() && !sending()) selectThread(grant().thread_id);
        focusComposer();
      }
      if (request) references.setRequest(request);
    });
  }
  function remember(id: string, title?: string) {
    if (id) setRecent((list) => [id, ...list.filter((v) => v !== id)].slice(0, 12));
    if (id && title) setTitles((current) => ({ ...current, [id]: title }));
  }
  createEffect(() => {
    const id = parts()?.threadID(),
      title = parts()?.threadTitle?.();
    if (id && title && id === thread()) setTitles((current) => ({ ...current, [id]: title }));
  });
  const titleOf = (id: string) => titles()[id] || tasks().find((task) => task.thread_id === id)?.title || copy().new;
  const sending = () => !!parts()?.sending?.();
  function selectThread(id: string) {
    if (sending()) return;
    if (id !== thread()) {
      const request = id ? undefined : references.prepare();
      batch(() => {
        setThread(id);
        if (!id) parts()?.newConversation?.();
        references.setRequest(request);
      });
    }
    remember(id);
    setMenu(false);
    requestFocus((n) => n + 1);
  }
  createEffect(() => {
    if (!opened() || props.useProject || mounted() || (!grant() && (details() === undefined || refreshing()))) return;
    const pending = env.flowerDraftCoordinator?.unsentOrdinaryScopes().has('__new_thread__:' + embedded.scope);
    const target = grant()?.thread_id || (!pending && details()?.thread_id);
    if (target) {
      setThread(target);
      remember(target, details()?.thread_id === target ? details()?.title : undefined);
    }
    setMounted(true);
  });
  createEffect(
    on([focus, parts], () => {
      const p = parts();
      if (!p || !focus() || window.matchMedia('(pointer:coarse)').matches) return;
      const id = requestAnimationFrame(() => {
        if (props.visible && props.selected && parts() === p) p.focusComposer?.();
      });
      onCleanup(() => cancelAnimationFrame(id));
    }),
  );
  createEffect(() => {
    if (!menu() || grant()) return;
    const controller = new AbortController();
    const signal = controller.signal;
    setTasks([]);
    void sharing
      .choices(signal)
      .then((items) => {
        if (!signal.aborted) setTasks(items);
      })
      .catch(() => {});
    onCleanup(() => controller.abort());
  });
  createEffect(() => {
    checking();
    if (!opened()) return;
    sharing.known();
    const c = new AbortController();
    onCleanup(() => c.abort());
    setRefreshing(true);
    void sharing
      .inspect(props.id, c.signal)
      .then((result) => {
        if (c.signal.aborted) return;
        setDetails(result);
        setRefreshing(false);
        if (result.thread_id) remember(result.thread_id, result.title);
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setDetails(null);
          setRefreshing(false);
        }
      });
  });
  createEffect(
    on(
      () => grant()?.revision,
      (_, before) => {
        const g = grant();
        if (g) {
          attach(true);
          sharing.resetStop(props.id);
          remember(g.thread_id);
          if (mounted() && !sending()) setThread(g.thread_id);
        }
        if (before && !g) check((n) => n + 1);
      },
    ),
  );
  const join = async (task: ReturnType<typeof tasks>[number]) => {
    if (await sharing.change(props.id, !viewOnly() && task.can_input && details()?.can_input ? 'control' : 'observe', task))
      selectThread(task.thread_id);
  };
  const unavailable = (permission?: string) => permission === 'workspace' || permission === 'auto_approval';
  const enableSharing = () => {
    sharing.resetStop(props.id);
    attach(true);
    check((n) => n + 1);
  };
  const composer: TerminalComposer = {
    get attached() {
      return attached();
    },
    get sourceID() {
      return props.id;
    },
    references: references.source,
    capture(permission, running, queue, currentThread) {
      if (!attached()) return;
      if (disposed) return copy().blocked;
      if (queue) return copy().queue;
      if (!sharing.known() || refreshing()) return copy().unknown;
      const g = grant();
      if (g) {
        if (g.pending || !running || g.thread_id !== currentThread) return copy().occupied;
        return;
      }
      if (running || details()?.occupied) return copy().occupied;
      if (!details() || unavailable(permission)) return copy().blocked;
      return {
        terminal_ref: props.id,
        input: Boolean(!viewOnly() && details()?.can_input && permission !== 'readonly'),
        project_id: sharing.project(),
      };
    },
    render: (permission, running) => (
      <Show when={!grant()}>
        <div class="tr-context" data-terminal-context={props.id}>
          <Show
            when={!props.useProject}
            fallback={
              <Show
                when={attached()}
                fallback={
                  <button class="tr-attach" type="button" onClick={enableSharing}>
                    <Plus size={13} />
                    {copy().share}
                  </button>
                }
              >
                <div class="tr-chip">
                  <Terminal size={14} />
                  <bdi>{props.title}</bdi>
                  <button type="button" aria-label={copy().plain} title={copy().plain} onClick={() => attach(false)}>
                    <X size={13} />
                  </button>
                </div>
              </Show>
            }
          >
            <Show when={!thread()}>
              <button
                type="button"
                class="flower-status-row"
                data-status-dismiss
                title={props.title}
                onClick={() => props.locate(props.id)}
              >
                <Terminal />
                <span class="truncate">
                  <bdi>{props.title}</bdi>
                </span>
              </button>
            </Show>
            <Switch
              size="sm"
              class="tr-share-option"
              labelPosition="left"
              checked={attached()}
              label={copy().share}
              description={thread() ? props.title : undefined}
              aria-label={copy().share + ' · ' + props.title}
              disabled={sending()}
              onChange={(value) => (value ? enableSharing() : attach(false))}
            />
          </Show>
          <Show when={attached()}>
            <Show when={details()?.can_input && !unavailable(permission) && permission !== 'readonly' && !running && !details()?.occupied}>
              <div class="tr-share-modes" role="group" aria-label={copy().share}>
                <button type="button" aria-pressed={!viewOnly()} disabled={sending()} onClick={() => setViewOnly(false)}>{copy().cooperate}</button>
                <button type="button" aria-pressed={viewOnly()} disabled={sending()} onClick={() => setViewOnly(true)}>{copy().viewOnly}</button>
              </div>
            </Show>
            <Show when={details() === null || unavailable(permission) || details()?.occupied || running}>
              <small>{details()?.occupied || running ? copy().occupied : copy().blocked}</small>
              <Show when={details() === null || details()?.occupied}>
                <button type="button" onClick={() => check((n) => n + 1)}>
                  {i18n.t('common.actions.retry')}
                </button>
              </Show>
            </Show>
          </Show>
          <Show when={sharing.failed() === props.id}>
            <small role="alert">{sharing.failure(props.id)}</small>
          </Show>
        </div>
      </Show>
    ),
  };
  const openProject = (id: string) => {
    const scope = sharing.scope();
    setOpened(true);
    props.useProject?.open({
      id: props.id,
      title: props.title,
      composer,
      thread: id,
      valid: () => !disposed && sharing.scope() === scope,
    });
  };
  const render = (p: FlowerConversationParts) => {
    setParts(p);
    onCleanup(() => setParts((current) => (current === p ? undefined : current)));
    return (
      <div class="flower-surface flower-surface-companion relative flex h-full min-h-0 flex-col">
        <FlowerConversationLayout parts={p} transcriptClass="tr-transcript" composerClass="tr-composer" />
        {p.actionOverlays}
      </div>
    );
  };
  const embedded: FlowerEmbeddedConversation = {
    controlledThread: true,
    get focusEnabled() {
      return props.visible && props.selected;
    },
    ordinaryDraft: true,
    get scope() {
      return 'ordinary:terminal:' + JSON.stringify([sharing.scope(), props.id]);
    },
    get threadID() {
      return thread();
    },
    terminal: composer,
    locateTerminal: props.locate,
    get placeholder() {
      return copy().ask;
    },
    get emptyContent() {
      return (
        <div class="tr-welcome">
          <RediIcon size={24} scene="hello" still={!props.visible} />
          <strong>{copy().ask}</strong>
          <button type="button" title={copy().example} onClick={() => parts()?.replaceDraftText?.('', copy().example)}>
            <span>{copy().example}</span>
          </button>
        </div>
      );
    },
    get onAccepted() {
      const scope = sharing.scope(),
        source = thread();
      return (receipt: { thread_id: string }) => {
        if (disposed || scope !== sharing.scope()) return;
        remember(receipt.thread_id);
        if (thread() !== source && thread() !== receipt.thread_id) return;
        setThread(receipt.thread_id);
      };
    },
    render,
  };
  const Header = (header: { splitButton: JSX.Element }) => (
    <div class="tr-header" data-redi-header={props.id}>
      <RediIcon size={16} still />
      <Dropdown
        align="start"
        open={menu()}
        onOpenChange={setMenu}
        class="tr-history"
        trigger={
          <button type="button" title={thread() ? titleOf(thread()) : i18n.t('aiChrome.flowerTitle')}>
            <bdi>{thread() ? titleOf(thread()) : i18n.t('aiChrome.flowerTitle')}</bdi>
            <ChevronDown size={12} />
          </button>
        }
        items={() => [
          { id: 'new', label: copy().new, disabled: sending() || !!grant(), icon: () => <SquarePen data-redi-command="" size={14} /> },
          ...recent().map((id) => ({
            id: 'history:' + id,
            label: titleOf(id),
            disabled: sending() || (!!grant() && grant().thread_id !== id),
            icon: () => <History size={14} />,
          })),
          ...(!grant() && details() && tasks().length
            ? [
                { id: 'divider', separator: true, label: '' },
                {
                  id: 'join',
                  label: copy().connect,
                  icon: () => <Plus size={14} />,
                  children: tasks().map((task) => ({
                    id: 'task:' + task.turn_id,
                    label: task.title || task.thread_id,
                    icon: () => <RediIcon size={14} still />,
                    disabled:
                      sending() ||
                      sharing.busy() ||
                      sharing.waits().some(
                        (h) => h.terminal_ref === props.id && h.turn_id === task.turn_id && h.thread_id === task.thread_id,
                      ),
                  })),
                },
              ]
            : []),
        ]}
        value={thread() ? 'history:' + thread() : undefined}
        onSelect={(id) => {
          const task = tasks().find((task) => 'task:' + task.turn_id === id);
          if (task) void join(task);
          else if (id === 'new' || id.startsWith('history:')) selectThread(id.slice(8));
        }}
      />
      <span class="flex-1" />
      {header.splitButton}
      {parts()?.statusToggle?.()}
      <Show when={thread()}>
        <button
          type="button"
          title={copy().chat}
          aria-label={copy().chat}
          onClick={() => env.openFlowerConversation(thread())}
        >
          <ExternalLink size={14} />
        </button>
      </Show>
      <button
        type="button"
        title={i18n.t('terminalWorkspace.closePane')}
        aria-label={i18n.t('terminalWorkspace.closePane')}
        onClick={props.close}
      >
        <X size={14} />
      </button>
    </div>
  );
  const Body = () => (
    <aside
      class="tr-chat"
      data-floe-dialog-surface-host="true"
      data-floe-surface-portal-layer="true"
      data-terminal-redi={props.id}
      inert={!props.visible}
      aria-label={copy().chat}
    >
      <ErrorBoundary
        fallback={(_, reset) => (
          <button class="m-auto text-sm" onClick={reset}>
            {i18n.t('common.actions.retry')}
          </button>
        )}
      >
        <Suspense
          fallback={
            <div class="tr-loading" role="status">
              <RediIcon size={20} scene="sync" still={!props.visible} />
              {i18n.t('aiChrome.flowerTitle')}
            </div>
          }
        >
          <Show when={mounted() && env.flowerDraftCoordinator}>
            {(drafts) => (
              <EnvAIPage
                class="min-h-0 flex-1"
                draftCoordinator={drafts()}
                embeddedConversation={embedded}
                engaged={props.visible}
                transcriptVisible={props.visible}
              />
            )}
          </Show>
        </Suspense>
      </ErrorBoundary>
    </aside>
  );
  function prepare(selected?: string) {
    if (!selected?.trim() && (grant() || (!props.useProject && thread()))) return;
    return references.prepare(selected);
  }
  return { id: props.id, Header, Body, ask, prepare, focusComposer };
}
