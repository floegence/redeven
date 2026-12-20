import { batch, createEffect, createMemo, createSignal, For, lazy, on, onCleanup, Show, type JSX } from 'solid-js';
import { useResizeObserver } from '@floegence/floe-webapp-core';
import { ResizeHandle } from '@floegence/floe-webapp-core/layout';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronsRight,
  ExternalLink,
  History,
  Monitor,
  PanelsTopLeft,
  SquarePen,
  Terminal,
  X,
} from 'lucide-solid';
import type { FlowerConversationParts, FlowerEmbeddedConversation } from '../../../../../flower_ui/src';
import { FlowerConversationLayout } from '../../../../../flower_ui/src/FlowerConversationLayout';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';
import type { TerminalSharing, TerminalEligibility } from './TerminalSharing';
import './terminal-redi.css';

const TerminalPreview = lazy(() => import('./ThreadTerminals').then((m) => ({ default: m.TerminalPreview })));
const EnvAIPage = lazy(() => import('../pages/EnvAIPage').then((m) => ({ default: m.EnvAIPage })));
const sides = ['right', 'bottom', 'left', 'top'] as const;
type Edge = (typeof sides)[number] | 'overlay';
type Mode = 'view' | 'input' | 'off';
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
  runtime: () => import('./TerminalSessionRuntime').TerminalSessionRuntimeActions | undefined;
  id: string;
  title: string;
  panel: string;
  visible: boolean;
  sharing: TerminalSharing;
  children: JSX.Element;
  useProject?: ProjectChatDestination;
};

// The terminal stays mounted at a stable DOM position. This presentation split
// never enters the shared terminal catalog or its session mutation path.
export function TerminalRediPane(props: Props) {
  const env = useEnvContext(),
    i18n = useI18n();
  const sharing = props.sharing,
    copy = sharing.copy;
  const grant = () => sharing.grant(props.id);
  const [root, setRoot] = createSignal<HTMLDivElement>();
  const size = useResizeObserver(root, { preserveWhenHidden: true });
  const width = () => size()?.width || root()?.clientWidth || 0;
  const height = () => size()?.height || root()?.clientHeight || 0;
  const fits = (side: Edge) =>
    side === 'overlay' ||
    (side === 'left' || side === 'right' ? width() >= 756 && height() >= 300 : height() >= 510 && width() >= 328);
  const storage = () => JSON.stringify(['terminal-redi', sharing.scope(), props.panel, props.id]);
  type Position = { edge: Edge; ratio: number };
  const saved = readUIStorageJSON<Partial<Position> | null>(storage(), null);
  const [position, setPosition] = createSignal<Position | undefined>(
    saved && saved.edge && [...sides, 'overlay'].includes(saved.edge)
      ? { edge: saved.edge, ratio: Number(saved.ratio) || 0.36 }
      : undefined,
  );
  const [opened, setOpened] = createSignal(false);
  const [mounted, setMounted] = createSignal(false);
  const [preview, setPreview] = createSignal<Edge>();
  const [details, setDetails] = createSignal<TerminalEligibility | null>();
  const [menu, setMenu] = createSignal(false);
  const [tasks, setTasks] = createSignal<Awaited<ReturnType<TerminalSharing['choices']>>>([]);
  const [thread, setThread] = createSignal('');
  const [titles, setTitles] = createSignal<Record<string, string>>({});
  const [recent, setRecent] = createSignal<string[]>([]);
  const [mode, setMode] = createSignal<Mode>('view');
  const [checking, check] = createSignal(0);
  const [moving, move] = createSignal(false);
  const [parts, setParts] = createSignal<FlowerConversationParts>();
  const [focus, requestFocus] = createSignal(0);
  const [refreshing, setRefreshing] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);
  const placing = () => props.visible && sharing.selected() === props.id;
  const [closing, setClosing] = createSignal(false);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  const [disposed, dispose] = createSignal(false);
  const [activating, setActivating] = createSignal(false);
  const active = () => opened() && !closing() && props.visible;
  onCleanup(() => {
    dispose(true);
    clearTimeout(closeTimer);
  });
  createEffect(
    on(
      sharing.scope,
      () => {
        clearTimeout(closeTimer);
        setClosing(false);
        setOpened(false);
        setMounted(false);
        setActivating(false);
        setPosition(undefined);
        setDetails(undefined);
        setQuote(undefined);
        setRecent([]);
        setTitles({});
        setThread('');
        setMode('view');
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      () => sharing.stopped(props.id),
      (stopped) => {
        if (stopped) setMode('off');
      },
    ),
  );
  const label = (d: Edge) =>
    d === 'overlay' ? copy().float : i18n.t(('terminalWorkspace.' + d) as 'terminalWorkspace.left');
  const direction = () => {
    const d = position()?.edge;
    return d && fits(d) ? d : 'overlay';
  };
  const horizontal = () => direction() === 'left' || direction() === 'right';
  const extent = () => (horizontal() ? width() : height());
  const clamp = (n: number) => Math.max(horizontal() ? 336 : 240, Math.min(n, extent() - (horizontal() ? 420 : 240)));
  const pixels = () => clamp(extent() * (position()?.ratio || 0.36));
  const save = (value: Position) => {
    setPosition(value);
    writeUIStorageJSON(storage(), value);
  };
  const resize = (delta: number) => {
    if (!extent()) return;
    const sign = direction() === 'right' || direction() === 'bottom' ? -1 : 1;
    save({ edge: direction(), ratio: clamp(pixels() + sign * delta) / extent() });
  };
  const [quote, setQuote] = createSignal<ReturnType<typeof sharing.selection>>();
  function acceptQuote() {
    const selection = sharing.selection();
    if (selection) setQuote(selection);
  }
  function dismiss() {
    sharing.select('');
    move(false);
    setMenu(false);
    setPreview(undefined);
  }
  function restoreFocus() {
    const container = root()?.closest('[data-terminal-panel-variant]');
    const target = Array.from(container?.querySelectorAll<HTMLButtonElement>('[data-terminal-share]') ?? []).find(
      (el) => el.dataset.terminalShare === props.id,
    );
    target?.focus({ preventScroll: true });
  }
  function close() {
    setPreviewOpen(false);
    dismiss();
    restoreFocus();
    clearTimeout(closeTimer);
    const finish = () => {
      setOpened(false);
      setClosing(false);
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return;
    }
    setClosing(true);
    closeTimer = setTimeout(finish, 140);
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
      if (mode() !== 'off') setMode('view');
      setThread(id);
      if (!id) parts()?.newConversation?.();
    }
    remember(id);
    dismiss();
    requestFocus((n) => n + 1);
  }
  function open(d: Edge, restore = false) {
    if (!restore && !fits(d)) return;
    clearTimeout(closeTimer);
    setClosing(false);
    batch(() => {
      if (!restore)
        save({
          edge: d,
          ratio:
            position()?.edge === d
              ? position()!.ratio
              : d === 'top' || d === 'bottom'
                ? 0.4
                : Math.min(0.36, 480 / Math.max(1, width())),
        });
      if (!mounted()) setActivating(true);
      else if (grant()?.thread_id && !sending()) setThread(grant().thread_id);
      acceptQuote();
      setOpened(true);
      dismiss();
      requestFocus((n) => n + 1);
    });
  }
  createEffect(() => {
    if (!activating() || (sharing.known() && !grant() && (details() === undefined || refreshing()))) return;
    const pending = env.flowerDraftCoordinator?.unsentOrdinaryScopes().has('__new_thread__:' + embedded.scope);
    const target = grant()?.thread_id || (!pending && details()?.thread_id);
    if (target) {
      setThread(target);
      remember(target, details()?.thread_id === target ? details()?.title : undefined);
    }
    setMounted(true);
    setActivating(false);
  });
  createEffect(
    on([focus, parts], () => {
      const p = parts();
      if (!p || !focus() || !active() || window.matchMedia('(pointer:coarse)').matches) return;
      const id = requestAnimationFrame(() => {
        if (active() && parts() === p) p.focusComposer?.();
      });
      onCleanup(() => cancelAnimationFrame(id));
    }),
  );
  let popup: HTMLDivElement | undefined;
  createEffect(
    on(placing, (show) => {
      if (!show) return;
      if (!moving() && !sharing.project() && position()) {
        if (active()) {
          acceptQuote();
          if (grant()?.thread_id) selectThread(grant().thread_id);
          else dismiss();
          parts()?.focusComposer?.();
        } else open(position()!.edge, true);
        return;
      }
      const edge = sides.find(fits) ?? 'overlay';
      setPreview(edge);
      queueMicrotask(() =>
        popup?.querySelector<HTMLButtonElement>('button[data-edge="' + edge + '"]')?.focus({ preventScroll: true }),
      );
    }),
  );
  createEffect(() => {
    if (!placing() && !menu()) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const outside = (e: PointerEvent) => {
      if (
        !(e.target instanceof Element) ||
        e.target.closest('[data-terminal-share]') ||
        popup?.contains(e.target) ||
        e.target.closest('.tr-history')
      )
        return;
      dismiss();
    };
    const key = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
        restoreFocus();
        return;
      }
      if (!placing()) return;
      const edge = (
        { ArrowUp: 'top', ArrowDown: 'bottom', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, Edge>
      )[e.key];
      if (edge && fits(edge)) {
        e.preventDefault();
        e.stopPropagation();
        popup?.querySelector<HTMLButtonElement>('button[data-edge="' + edge + '"]')?.focus();
      }
    };
    document.addEventListener('keydown', key, { capture: true, signal });
    document.addEventListener('pointerdown', outside, { capture: true, signal });
    setTasks([]);
    void sharing
      .choices(signal)
      .then((items) => {
        if (!signal.aborted) setTasks(items);
      })
      .catch(() => {});
    onCleanup(() => controller.abort());
  });
  const inspecting = createMemo(() => placing() || mounted() || activating());
  createEffect(() => {
    checking();
    if (!sharing.known() || !inspecting()) return;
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
          setMode('view');
          sharing.resetStop(props.id);
          remember(g.thread_id);
          if (mounted() && !sending()) setThread(g.thread_id);
        }
        if (before && !g) check((n) => n + 1);
      },
    ),
  );
  const change = async (action: string) => {
    const g = grant();
    if (!g) return;
    const ok = await sharing.change(props.id, action, g, props.runtime());
    if (ok && action === 'stop') setMode('off');
    return ok;
  };
  const join = async (task: ReturnType<typeof tasks>[number], input: boolean) => {
    if (!(await sharing.change(props.id, input ? 'control' : 'observe', task))) return;
    if (props.useProject) openProject(task.thread_id);
    else if (sharing.selection()) {
      acceptQuote();
      if (!opened()) open(position()?.edge ?? sides.find(fits) ?? 'overlay');
      else selectThread(task.thread_id);
    } else if (opened()) selectThread(task.thread_id);
    else dismiss();
  };
  const unavailable = (permission?: string) => permission === 'workspace' || permission === 'auto_approval';
  const [previewOpen, setPreviewOpen] = createSignal(false);
  createEffect(() => {
    if (!grant() || (!props.visible && !props.useProject)) setPreviewOpen(false);
  });
  const composer: TerminalComposer = {
    get sourceID() {
      return props.id;
    },
    get selection() {
      const value = quote();
      return value
        ? { ...value, label: copy().selection + ' · ' + props.title, consume: () => setQuote(undefined) }
        : undefined;
    },
    label: (permission, running) =>
      grant() || mode() === 'off' || running || unavailable(permission) || !details() || details()?.occupied
        ? undefined
        : mode() === 'input'
          ? copy().sendInput
          : copy().send,
    capture(permission, running, queue, currentThread) {
      if (mode() === 'off') return;
      if (disposed()) return copy().blocked;
      if (queue) return copy().queue;
      if (!sharing.known() || refreshing()) return copy().unknown;
      const g = grant();
      if (g) {
        if (g.pending || !running || g.thread_id !== currentThread) return copy().occupied;
        return;
      }
      if (running || details()?.occupied) return copy().occupied;
      if (
        !details() ||
        unavailable(permission) ||
        (mode() === 'input' && (!details()?.can_input || permission === 'readonly'))
      )
        return copy().blocked;
      return { terminal_ref: props.id, input: mode() === 'input', project_id: sharing.project() };
    },
    render: (permission, running) => (
      <div class="tr-context" data-terminal-context={props.id}>
        <div class="tr-chip">
          <Show
            when={grant() && !grant()?.pending}
            fallback={
              <>
                <Terminal size={14} />
                <bdi>{props.title}</bdi>
              </>
            }
          >
            <button
              type="button"
              class="tr-live-name"
              data-thread-terminal={props.id}
              title={copy().live}
              onClick={() => setPreviewOpen(true)}
            >
              <Terminal size={14} />
              <bdi>{props.title}</bdi>
            </button>
            <Show when={previewOpen()}>
              <TerminalPreview id={props.id} sharing={sharing} close={() => setPreviewOpen(false)} />
            </Show>
          </Show>
          <Show
            when={grant()}
            fallback={
              <>
                <select
                  aria-label={copy().share}
                  value={mode()}
                  onChange={(event) => setMode(event.currentTarget.value as Mode)}
                >
                  <option value="view">{copy().observe}</option>
                  <option
                    value="input"
                    disabled={!details()?.can_input || permission === 'readonly' || unavailable(permission)}
                  >
                    {copy().give}
                  </option>
                  <option value="off">{copy().plain}</option>
                </select>
                <Show when={mode() !== 'off'}>
                  <button type="button" aria-label={copy().plain} onClick={() => setMode('off')}>
                    <X size={13} />
                  </button>
                </Show>
              </>
            }
          >
            {(g) => (
              <>
                <span>
                  {!sharing.known()
                    ? copy().unknown
                    : g().pending
                      ? copy().waiting
                      : g().input
                        ? copy().writing
                        : sharing.waitFor(props.id)
                          ? sharing.waitLabel(props.id)
                          : copy().reading}
                </span>
                <Show when={g().can_input}>
                  <button
                    type="button"
                    disabled={sharing.busy() || !sharing.known()}
                    onClick={() => void change(g().input ? 'take' : 'give')}
                  >
                    {g().input ? copy().take : sharing.giveLabel(props.id)}
                  </button>
                </Show>
                <Show when={sharing.waitFor(props.id)}>
                  <button
                    type="button"
                    disabled={sharing.busy() || !sharing.known()}
                    onClick={() => void change('readonly')}
                  >
                    {copy().keepKeys}
                  </button>
                </Show>
                <button type="button" disabled={sharing.busy() || !sharing.known()} onClick={() => void change('stop')}>
                  {copy().stop}
                </button>
              </>
            )}
          </Show>
        </div>
        <Show when={mode() !== 'off' && !grant()}>
          <small>
            {!sharing.known() || refreshing()
              ? copy().unknown
              : unavailable(permission) || !details()
                ? copy().blocked
                : details()?.occupied || running
                  ? copy().occupied
                  : mode() === 'input'
                    ? copy().keys
                    : copy().view}
          </small>
          <Show when={details() === null || details()?.occupied}>
            <button type="button" onClick={() => check((n) => n + 1)}>
              {i18n.t('common.actions.retry')}
            </button>
          </Show>
        </Show>
        <Show when={sharing.failed() === props.id}>
          <small role="alert">{sharing.failure(props.id)}</small>
        </Show>
        <Show when={grant() && !grant()?.input}>
          <small>{copy().privacy}</small>
        </Show>
      </div>
    ),
  };
  const openProject = (id: string) => {
    const scope = sharing.scope();
    if (mode() === 'input') setMode('view');
    setMounted(true);
    acceptQuote();
    dismiss();
    props.useProject?.open({
      id: props.id,
      title: props.title,
      composer,
      thread: id,
      valid: () => !disposed() && sharing.scope() === scope,
    });
  };
  const render = (p: FlowerConversationParts) => {
    setParts(p);
    onCleanup(() => setParts((current) => (current === p ? undefined : current)));
    return (
      <div class="flower-surface flower-surface-companion flex h-full min-h-0 flex-col">
        <FlowerConversationLayout parts={p} transcriptClass="tr-transcript" composerClass="tr-composer" />
        {p.actionOverlays}
      </div>
    );
  };
  const embedded: FlowerEmbeddedConversation = {
    controlledThread: true,
    ordinaryDraft: true,
    get scope() {
      return 'ordinary:terminal:' + JSON.stringify([sharing.scope(), props.id]);
    },
    get threadID() {
      return thread();
    },
    terminal: composer,
    get placeholder() {
      return copy().ask;
    },
    get emptyContent() {
      return (
        <div class="tr-welcome">
          <Bot size={29} />
          <strong>{copy().ask}</strong>
          <button type="button" onClick={() => parts()?.replaceDraftText?.('', copy().example)}>
            {copy().example}
          </button>
        </div>
      );
    },
    get onAccepted() {
      const scope = sharing.scope(),
        source = thread();
      return (receipt: { thread_id: string }) => {
        if (disposed() || scope !== sharing.scope()) return;
        remember(receipt.thread_id);
        if (thread() !== source && thread() !== receipt.thread_id) return;
        setThread(receipt.thread_id);
        if (mode() === 'input') setMode('view');
      };
    },
    render,
  };
  const Tasks = () => (
    <Show when={!grant() && tasks().length && details()}>
      <div class="tr-tasks">
        <strong>{copy().connect}</strong>
        <For each={tasks()}>
          {(task) => (
            <div>
              <bdi title={task.title || task.thread_id}>{task.title || task.thread_id}</bdi>
              <button type="button" disabled={sharing.busy()} onClick={() => void join(task, false)}>
                {copy().observe}
              </button>
              <Show when={task.can_input && details()?.can_input}>
                <button type="button" disabled={sharing.busy()} onClick={() => void join(task, true)}>
                  {copy().give}
                </button>
              </Show>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
  const openFull = (id: string) => {
    dismiss();
    if (id) env.openFlowerConversation(id);
  };
  const limits = createMemo(() => direction() === 'overlay');
  return (
    <div
      class="tr-root"
      ref={setRoot}
      data-edge={opened() ? direction() : undefined}
      data-resizing={dragging() ? '' : undefined}
      style={{ '--tr-size': pixels() + 'px' }}
    >
      <div class="tr-screen">{props.children}</div>
      <Show when={placing()}>
        <Show when={!props.useProject}>
          <div class="tr-preview" data-side={preview()} aria-hidden="true">
            <span>
              <Bot size={16} />
              Redi
            </span>
          </div>
        </Show>
        <div ref={popup} class="tr-place" role="group" aria-label={copy().place}>
          <div class="tr-row">
            <strong>{copy().place}</strong>
            <button
              type="button"
              aria-label={i18n.t('common.actions.cancel')}
              onClick={() => {
                dismiss();
                restoreFocus();
              }}
            >
              <X size={14} />
            </button>
          </div>
          <Show
            when={props.useProject}
            fallback={
              <>
                <div class="tr-edges">
                  <For each={sides.filter(fits)}>
                    {(d) => (
                      <button
                        type="button"
                        data-edge={d}
                        aria-pressed={preview() === d}
                        onPointerEnter={() => setPreview(d)}
                        onFocus={() => setPreview(d)}
                        onClick={() => open(d)}
                      >
                        <span class="tr-tile" />
                        {label(d)}
                      </button>
                    )}
                  </For>
                </div>
                <button
                  type="button"
                  class="tr-wide"
                  data-edge="overlay"
                  onFocus={() => setPreview('overlay')}
                  onPointerEnter={() => setPreview('overlay')}
                  onClick={() => open('overlay')}
                >
                  <Monitor size={15} />
                  {copy().float}
                </button>
              </>
            }
          >
            <button
              class="tr-wide"
              type="button"
              data-edge="project"
              onClick={() => openProject(grant()?.thread_id || '')}
            >
              <Bot size={16} />
              <bdi>
                {copy().project} · {grant()?.thread_id ? titleOf(grant().thread_id) : props.useProject?.title}
              </bdi>
            </button>
            <Show when={props.useProject?.replacement && props.useProject.replacement !== props.title}>
              <small>
                {props.useProject?.replacement} → {props.title}
              </small>
            </Show>
          </Show>
          <Show when={details() === null}>
            <small>{copy().blocked}</small>
          </Show>
          <Show when={grant()}>
            {(g) => (
              <div class="tr-row">
                <Show when={!sharing.project()}>
                  <button type="button" onClick={() => openFull(g().thread_id)}>
                    <ExternalLink size={14} />
                    {copy().chat}
                  </button>
                </Show>
                <Show when={sharing.waitFor(props.id)}>
                  <button type="button" disabled={sharing.busy()} onClick={() => void change('readonly')}>
                    {copy().keepKeys}
                  </button>
                </Show>
                <Show when={!g().input && g().can_input}>
                  <button
                    type="button"
                    disabled={sharing.busy()}
                    onClick={() =>
                      void change('give').then((ok) => {
                        if (ok) dismiss();
                      })
                    }
                  >
                    {sharing.giveLabel(props.id)}
                  </button>
                </Show>
              </div>
            )}
          </Show>
          <Tasks />
          <Show when={sharing.failed() === props.id}>
            <small role="alert">{sharing.failure(props.id)}</small>
          </Show>
        </div>
      </Show>
      <Show when={mounted() && !props.useProject}>
        <Show when={opened() && !limits()}>
          <div
            class="tr-divider"
            role="separator"
            tabIndex={0}
            aria-label={i18n.t('terminalWorkspace.resize')}
            aria-orientation={horizontal() ? 'vertical' : 'horizontal'}
            aria-valuenow={Math.round((100 * pixels()) / extent())}
            onKeyDown={(event) => {
              const delta = horizontal() ? { ArrowLeft: -16, ArrowRight: 16 } : { ArrowUp: -16, ArrowDown: 16 };
              const n = delta[event.key as keyof typeof delta];
              if (n) {
                event.preventDefault();
                resize(n);
              }
            }}
            onDblClick={() => save({ edge: direction(), ratio: 0.36 })}
          >
            <ResizeHandle
              direction={horizontal() ? 'horizontal' : 'vertical'}
              onResize={resize}
              onResizeStart={() => setDragging(true)}
              onResizeEnd={() => setDragging(false)}
            />
          </div>
        </Show>
        <aside
          class="tr-chat"
          data-floe-dialog-surface-host="true"
          data-floe-surface-portal-layer="true"
          data-closing={closing() ? '' : undefined}
          data-terminal-redi={props.id}
          hidden={!opened()}
          inert={!active()}
          aria-label={copy().chat}
        >
          <header>
            <Bot size={16} />
            <div class="tr-history">
              <button type="button" aria-expanded={menu()} onClick={() => setMenu(!menu())}>
                <bdi>{thread() ? titleOf(thread()) : 'Redi'}</bdi> <ChevronDown size={13} />
              </button>
              <Show when={menu()}>
                <div class="tr-list">
                  <button
                    type="button"
                    class="tr-wide"
                    disabled={sending() || !!grant()}
                    onClick={() => selectThread('')}
                  >
                    <SquarePen size={15} />
                    {copy().new}
                  </button>
                  <For each={recent()}>
                    {(id) => (
                      <button
                        type="button"
                        class="tr-wide"
                        disabled={sending() || (!!grant() && grant().thread_id !== id)}
                        onClick={() => selectThread(id)}
                      >
                        <History size={14} />
                        <bdi title={titleOf(id)}>{titleOf(id)}</bdi>
                        <Show when={thread() === id}>
                          <Check size={14} />
                        </Show>
                      </button>
                    )}
                  </For>
                  <Tasks />
                </div>
              </Show>
            </div>
            <div class="tr-spacer" />
            <Show when={thread()}>
              <button type="button" title={copy().chat} aria-label={copy().chat} onClick={() => openFull(thread())}>
                <ExternalLink size={15} />
              </button>
            </Show>
            <button
              type="button"
              title={copy().move}
              aria-label={copy().move}
              onClick={() => {
                move(true);
                sharing.show(props.id);
              }}
            >
              <PanelsTopLeft size={15} />
            </button>
            <button type="button" title={copy().hide} aria-label={copy().hide} onClick={close}>
              <ChevronsRight class="tr-collapse" size={16} />
            </button>
          </header>
          <Show when={env.flowerDraftCoordinator}>
            {(drafts) => (
              <EnvAIPage
                class="min-h-0 flex-1"
                draftCoordinator={drafts()}
                embeddedConversation={embedded}
                engaged={active()}
                transcriptVisible={active()}
              />
            )}
          </Show>
        </aside>
      </Show>
    </div>
  );
}
