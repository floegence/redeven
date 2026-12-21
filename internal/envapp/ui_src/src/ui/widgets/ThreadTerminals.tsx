import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, onMount, Show, untrack } from 'solid-js';
import { useResolvedFloeConfig, useResizeObserver, useTheme } from '@floegence/floe-webapp-core';
import { decodePresentation, TerminalLiveFrameType } from '@floegence/floeterm-terminal-web/live';
import {
  RendererSurface,
  validatePresentation,
  type SemanticPresentation,
} from '@floegence/floeterm-terminal-web/semantic';
import {
  ChevronDown,
  ChevronRight,
  CircleStop,
  CornerDownLeft,
  RotateCcw,
  ExternalLink,
  Eye,
  Keyboard,
  Pause,
  Timer,
  RefreshCw,
  Terminal,
} from 'lucide-solid';
import { useI18n } from '../i18n';
import { ensureTerminalPreferencesInitialized, useTerminalPreferences } from '../services/terminalPreferences';
import { createResolvedTerminalFont } from '../services/terminalFonts';
import { RediIcon } from '../icons/RediIcon';
import { StandaloneTerminal } from './StandaloneTerminal';
import type { TerminalSessionRuntimeActions } from './TerminalSessionRuntime';
import { PersistentFloatingWindow } from './PersistentFloatingWindow';
import { terminalPalette } from './semanticTerminalViewport';
import { createTerminalSharing, type TerminalSharing } from './TerminalSharing';
import './thread-terminals.css';

export function ThreadTerminals(props: {
  threadID: string;
  projectID?: string;
  locate?: (id: string) => void;
  registerStatus: (render?: () => JSX.Element) => void;
  open?: (id: string) => Promise<void>;
}) {
  const sharing = createTerminalSharing(
    () => true,
    () => props.projectID,
  );
  const copy = sharing.copy;
  const [selected, select] = createSignal('');
  const [expanded, expand] = createSignal(false);
  const grant = (id: string) => {
    const current = sharing.grant(id);
    return current?.thread_id === props.threadID ? current : undefined;
  };
  const active = createMemo(() =>
    Object.keys(sharing.sessions())
      .filter((id) => grant(id))
      .sort(),
  );
  const links = createMemo(() =>
    Object.keys(sharing.linked())
      .filter((id) => sharing.linked()[id].threads.includes(props.threadID))
      .sort(),
  );
  const ids = createMemo(() => [...new Set([...active(), ...links()])]);
  const available = (id: string) =>
    sharing.known() && !grant(id)?.pending && (!!grant(id) || !sharing.linked()[id]?.occupied);
  const label = (id: string) => grant(id)?.title?.trim() || sharing.linked()[id]?.title?.trim() || id.slice(-8);
  const suffix = (id: string) =>
    ids().some((other) => other !== id && label(other) === label(id)) ? ' · ' + id.slice(-6) : '';
  const status = (id: string) =>
    !sharing.known()
      ? copy().unknown
      : grant(id)?.pending
        ? copy().waiting
        : !grant(id)
          ? sharing.linked()[id]?.occupied
            ? copy().inUse
            : copy().idle
          : sharing.waitFor(id)
            ? copy().controlling
            : grant(id)?.input
              ? sharing.rediState(id)
              : copy().reading;
  const toggle = (id: string) => {
    if (available(id)) select(selected() === id ? '' : id);
  };
  const description = (id: string) => copy().live + ' · ' + label(id) + suffix(id) + ' · ' + status(id);
  const stoppedTurn = (id: string) => sharing.linked()[id]?.stopped?.[props.threadID];
  const reconnect = (id: string) => {
    const turn = stoppedTurn(id);
    if (turn && available(id))
      void sharing.change(id, 'control', {
        thread_id: props.threadID,
        turn_id: turn,
        can_input: true,
      });
  };
  const Status = () => (
    <section class="rt-catalog" data-status-terminals={props.threadID}>
      <h3>
        {copy().terminals}
        <small>{ids().length}</small>
      </h3>
      <For each={ids()}>
        {(id) => (
          <>
            <button
              type="button"
              class="flower-status-row"
              data-status-terminal={id}
              aria-haspopup={props.locate ? undefined : 'dialog'}
              data-status-dismiss={props.locate ? '' : undefined}
              title={description(id)}
              disabled={!available(id)}
              onClick={() => (props.locate ? props.locate(id) : toggle(id))}
            >
              <Terminal />
              <span>
                <bdi>{label(id)}</bdi>
                <Show when={suffix(id)}>
                  <bdi class="rt-suffix">{suffix(id)}</bdi>
                </Show>
              </span>
              <small classList={{ 'sr-only': !grant(id) && available(id) }}>{status(id)}</small>
              <ChevronRight />
            </button>
            <Show when={stoppedTurn(id)}>
              <div class="rt-reconnect">
                <small>{copy().stopped}</small>
                <button
                  type="button"
                  class="rt-action"
                  data-share-again={id}
                  disabled={sharing.busy() || !available(id)}
                  onClick={() => reconnect(id)}
                >
                  <RotateCcw size={13} />
                  {copy().shareAgain}
                </button>
              </div>
              <Show when={sharing.failed() === id}>
                <small role="alert">{sharing.failure(id)}</small>
              </Show>
            </Show>
          </>
        )}
      </For>
    </section>
  );
  const present = createMemo(() => !!ids().length);
  createEffect(() => {
    if (present()) {
      props.registerStatus(Status);
      onCleanup(() => props.registerStatus());
    }
  });
  createEffect(() => {
    if (!ids().includes(selected())) select('');
    if (active().length <= 2) expand(false);
  });
  return (
    <>
      <HandoffNotice
        sharing={sharing}
        threadID={props.threadID}
        locate={(id) => (props.locate ? props.locate(id) : select(id))}
      />
      <Show when={!props.locate && active().length}>
        <div
          class="rt-strip"
          role="group"
          aria-label={copy().shared}
          data-thread-terminals={props.threadID}
          data-expanded={expanded()}
        >
          <div class="rt-items">
            <For each={expanded() ? active() : active().slice(0, 2)}>
              {(id) => (
                <button
                  type="button"
                  class="rt-item"
                  data-thread-terminal={id}
                  disabled={!available(id)}
                  aria-pressed={selected() === id}
                  aria-label={description(id)}
                  aria-haspopup="dialog"
                  title={description(id)}
                  onClick={() => toggle(id)}
                >
                  <Terminal size={14} />
                  <bdi>{label(id)}</bdi>
                  <Show when={suffix(id)}>
                    <bdi class="rt-suffix">{suffix(id)}</bdi>
                  </Show>
                  <Show
                    when={grant(id)?.input}
                    fallback={sharing.waitFor(id) ? <Keyboard size={14} /> : <Eye size={14} />}
                  >
                    <Show when={sharing.held(id)} fallback={<RediIcon size={16} still />}>
                      <Pause size={14} />
                    </Show>
                  </Show>
                  <span>{status(id)}</span>
                </button>
              )}
            </For>
          </div>
          <Show when={active().length > 2}>
            <button
              type="button"
              class="rt-count"
              aria-label={copy().shared + ' · ' + active().length}
              aria-expanded={expanded()}
              onClick={() => expand(!expanded())}
            >
              {expanded() ? active().length : '+' + (active().length - 2)}
              <ChevronDown size={13} />
            </button>
          </Show>
        </div>
      </Show>
      <Show when={!props.locate && selected()} keyed>
        {(id) => (
          <TerminalPreview
            id={id}
            threadID={props.threadID}
            suffix={suffix(id)}
            sharing={sharing}
            open={props.open}
            close={() => select('')}
          />
        )}
      </Show>
    </>
  );
}

function HandoffNotice(props: { sharing: TerminalSharing; threadID: string; locate: (id: string) => void }) {
  const sharing = props.sharing,
    copy = sharing.copy;
  const i18n = useI18n();
  const minutes = createMemo(
    () => new Intl.NumberFormat(i18n.locale(), { style: 'unit', unit: 'minute', unitDisplay: 'short' }),
  );
  const holds = createMemo(() =>
    sharing
      .waits()
      .filter((h) => h.thread_id === props.threadID)
      .sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id)),
  );
  const [now, tick] = createSignal(Date.now());
  createEffect(() => {
    if (!holds().length) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 10000);
    onCleanup(() => clearInterval(timer));
  });
  const disabled = () => !sharing.known() || sharing.busy();
  const giveAll = async () => {
    // Freeze the user's selection. A new takeover or controller revision is
    // never part of this click. Keep the first failed handback actionable.
    const pending = holds().map((h) => ({
      h,
      g: sharing.grant(h.terminal_ref),
    }));
    for (const { h, g } of pending) {
      const id = h.terminal_ref;
      if (!sharing.known() || props.threadID !== h.thread_id) break;
      if (
        !g?.can_input ||
        g.thread_id !== h.thread_id ||
        g.turn_id !== h.turn_id ||
        sharing.waitFor(id)?.id !== h.id ||
        sharing.grant(id)?.revision !== g.revision
      )
        continue;
      if (!(await sharing.change(id, 'give', g))) break;
    }
  };
  const summary = () =>
    !sharing.known() ? copy().unknown : holds().some((h) => h.pausing) ? copy().pausing : copy().paused;
  return (
    <Show when={holds().length}>
      <section class="rt-hold" data-turn-hold={props.threadID}>
        <Show when={holds().length > 1}>
          <div class="rt-hold-header">
            <div class="rt-hold-summary" role="status">
              <Pause size={13} fill="currentColor" />
              <strong>
                {summary()} · {holds().length}
              </strong>
            </div>
            <button
              type="button"
              data-handoff-all=""
              class="rt-action rt-primary"
              disabled={disabled()}
              onClick={() => void giveAll()}
            >
              <CornerDownLeft size={14} />
              {copy().giveAll}
            </button>
          </div>
        </Show>
        <For each={holds()}>
          {(h) => {
            const id = h.terminal_ref;
            const live = () => {
              const g = sharing.grant(id);
              return g?.thread_id === h.thread_id && g.turn_id === h.turn_id && sharing.waitFor(id)?.id === h.id
                ? g
                : undefined;
            };
            const title = () => h.title + ' · ' + id;
            return (
              <div class="rt-hold-row" data-terminal-wait={id} role="group" aria-label={title()}>
                <div class="rt-hold-summary" role="status">
                  <Show when={holds().length > 1} fallback={<Pause size={13} fill="currentColor" />}>
                    <span class="rt-hold-name" title={title()}>
                      <Terminal size={14} />
                      <bdi>{h.title || id.slice(-8)}</bdi>
                      <Show when={h.title}>
                        <bdi class="rt-suffix"> · {id.slice(-6)}</bdi>
                      </Show>
                    </span>
                  </Show>
                  <Show when={holds().length === 1}>
                    <strong>{summary()}</strong>
                  </Show>
                </div>
                <Show when={h.deadline - now() <= 300000}>
                  <button
                    type="button"
                    class="rt-action"
                    disabled={disabled()}
                    onClick={() => void sharing.change(id, 'extend', h)}
                  >
                    <Timer size={13} />
                    {copy().extend} · {minutes().format(Math.max(0, Math.ceil((h.deadline - now()) / 60000)))}
                  </button>
                </Show>
                <button
                  type="button"
                  class="rt-action"
                  classList={{ 'rt-primary': holds().length === 1 }}
                  data-handoff-return={id}
                  title={sharing.giveLabel(id)}
                  disabled={disabled() || !live()?.can_input}
                  onClick={() => {
                    const g = live();
                    if (g) void sharing.change(id, 'give', g);
                  }}
                >
                  <CornerDownLeft size={14} />
                  {copy().giveBack}
                </button>
                <Show when={sharing.failed() === id}>
                  <div class="rt-hold-error" role="alert">
                    {sharing.failure(id)}
                    <Show when={live()}>
                      <button type="button" class="rt-action" onClick={() => props.locate(id)}>
                        <Terminal size={14} />
                        {copy().live}
                      </button>
                    </Show>
                  </div>
                </Show>
              </div>
            );
          }}
        </For>
      </section>
    </Show>
  );
}

// A passive window fits the existing grid. Only an explicit user takeover
// mounts a live Floeterm view, pinned to this grant and this client.
function TerminalPreview(props: {
  threadID: string;
  id: string;
  suffix?: string;
  sharing: TerminalSharing;
  open?: (id: string) => Promise<void>;
  close: () => void;
}) {
  const { id, sharing } = props;
  const i18n = useI18n(),
    theme = useTheme();
  ensureTerminalPreferencesInitialized(useResolvedFloeConfig().persist);
  const prefs = useTerminalPreferences(),
    font = createResolvedTerminalFont(prefs.fontFamilyId);
  const palette = createMemo(() => terminalPalette(prefs.themeColors(theme)));
  const copy = sharing.copy;
  const grant = () => sharing.grant(id);
  const link = () => sharing.linked()[id];
  const title = () => grant()?.title?.trim() || link()?.title?.trim() || id.slice(-8);
  const [frame, setFrame] = createSignal<SemanticPresentation>();
  const [failed, fail] = createSignal(false);
  const [retry, reload] = createSignal(0);
  const [host, setHost] = createSignal<HTMLDivElement>();
  const size = useResizeObserver(host);
  // Floeterm measures the canvas parent for its backing store. Only scale
  // the outside of that full-size grid, never the drawing viewport itself.
  const grid = document.createElement('div');
  grid.className = 'rt-frame';
  const canvas = document.createElement('canvas');
  grid.append(canvas);
  const renderer = new RendererSurface(canvas, () => fail(true));
  const metrics = createMemo(() =>
    renderer.setTypography({ fontSizeCssPx: prefs.fontSize(), fontFamily: font().family }),
  );
  const width = () => Math.ceil((frame()?.geometry.cols ?? 80) * metrics().cellWidthCssPx);
  const height = () => Math.ceil((frame()?.geometry.rows ?? 24) * metrics().cellHeightCssPx);
  const scale = () => Math.min(1, (size()?.width || width()) / width(), (size()?.height || height()) / height());
  const owner = untrack(grant);
  const idle = !owner;
  const linked = createMemo(() => idle && !link()?.occupied && !!link()?.threads.includes(props.threadID));
  const [editing, edit] = createSignal('');
  const [handingBack, handing] = createSignal(false);
  const [ready, setReady] = createSignal(false);
  const interactive = createMemo(
    () => !!editing() && sharing.known() && !grant()?.input && (linked() || grant()?.revision === editing()),
  );
  const busy = () => sharing.busy() || handingBack();
  let actions: TerminalSessionRuntimeActions | null = null;
  let disposed = false;
  const trigger = document.activeElement;
  onCleanup(() => {
    disposed = true;
    renderer.dispose();
    if (trigger instanceof HTMLElement && trigger.isConnected && document.activeElement === document.body)
      trigger.focus({ preventScroll: true });
  });
  const revision = createMemo(() => grant()?.revision);
  createEffect(() => {
    const epoch = revision();
    retry();
    const g = untrack(grant);
    if (idle ? !linked() || !!g : !g || !epoch || g.thread_id !== props.threadID || g.turn_id !== owner?.turn_id) {
      props.close();
      return;
    }
    if (interactive()) {
      renderer.setVisible(false);
      return;
    }
    if (editing()) edit('');
    if (!sharing.known()) {
      setFrame(undefined);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    onCleanup(() => {
      controller.abort();
      clearTimeout(timer);
    });
    fail(false);
    const read = async (after = 0) => {
      try {
        const wire = await sharing.screen(id, props.threadID, g, after, controller.signal);
        if (controller.signal.aborted) return;
        if (wire) {
          const next = validatePresentation(
            decodePresentation({
              type: TerminalLiveFrameType.Presentation,
              flags: 0,
              payload: new TextEncoder().encode(wire),
            }),
          );
          setFrame(next);
          after = next.sequence;
        }
        // Coalesce bursts. Idle terminals block in WaitPresentation.
        timer = setTimeout(() => void read(after), 80);
      } catch {
        if (!controller.signal.aborted) {
          setFrame(undefined);
          fail(true);
        }
      }
    };
    void read();
  });
  createEffect(() => {
    const root = host()?.closest<HTMLElement>('[data-floe-floating-window-surface]');
    if (!root) return;
    const colors = palette();
    root.style.setProperty('--rt-bg', colors.background);
    root.style.setProperty('--rt-fg', colors.foreground);
    root.style.colorScheme = prefs.themeMode(theme);
    renderer.setPalette(colors);
  });
  createEffect(() => {
    const p = frame();
    if (!host() || !p || interactive()) return;
    grid.style.width = width() + 'px';
    grid.style.height = height() + 'px';
    grid.style.transform = 'scale(' + scale() + ')';
    renderer.setVisible(true);
    renderer.resize();
    renderer.apply(p);
  });
  const release = () => {
    setReady(false);
    edit('');
  };
  const take = async () => {
    const g = grant();
    if (busy() || !sharing.known()) return;
    if (linked() && !g && link()?.can_operate) {
      setReady(false);
      edit('user');
      return;
    }
    if (!g?.can_operate) return;
    const scope = host()?.closest('[data-floe-floating-window-surface]');
    const ok = await sharing.change(id, 'take', g);
    // The operator may have moved on to another pane while access was changing.
    if (document.activeElement !== document.body && !scope?.contains(document.activeElement)) return;
    const next = grant();
    if (
      !ok ||
      disposed ||
      !next ||
      !sharing.known() ||
      next.input ||
      next.thread_id !== g.thread_id ||
      next.turn_id !== g.turn_id
    )
      return;
    setReady(false);
    edit(next.revision);
  };
  const give = async () => {
    const g = grant();
    if (!g?.can_input || busy() || !interactive() || !ready() || !actions) return;
    handing(true);
    try {
      if (await sharing.change(id, 'give', g, actions)) {
        release();
        if (!disposed && document.activeElement === document.body)
          host()?.parentElement?.querySelector<HTMLButtonElement>('.rt-primary')?.focus({ preventScroll: true });
      }
    } finally {
      handing(false);
    }
  };
  // Floe's titlebar and drag handles can focus themselves. Restore only
  // the editor that had focus before this pointer gesture, never on output.
  createEffect(() => {
    const root = host()?.closest<HTMLElement>('[data-floe-floating-window-surface]')?.parentElement;
    if (!root || !interactive()) return;
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const input = () => root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge]');
    let gesture: number | undefined;
    const begin = (e: PointerEvent) => {
      const target = e.target;
      if (
        !(target instanceof Element) ||
        document.activeElement !== input() ||
        !target.closest('[data-floe-floating-window-resize-handle], [data-floe-floating-window-titlebar]') ||
        target.closest('.rt-action, [data-floe-floating-window-control=close]')
      )
        return;
      gesture = e.pointerId;
    };
    const end = (e: PointerEvent) => {
      if (gesture !== e.pointerId) return;
      gesture = undefined;
      requestAnimationFrame(() => {
        if (
          !controller.signal.aborted &&
          interactive() &&
          !busy() &&
          (document.activeElement === document.body || root.contains(document.activeElement))
        )
          input()?.focus({ preventScroll: true });
      });
    };
    root.addEventListener('pointerdown', begin, options);
    window.addEventListener('pointerup', end, options);
    window.addEventListener('pointercancel', end, options);
    onCleanup(() => controller.abort());
  });
  const open = async () => {
    try {
      await props.open?.(id);
      props.close();
    } catch {
      fail(true);
    }
  };
  const dims = () => frame()?.geometry;
  const [initial, setInitial] = createSignal<{ width: number; height: number }>();
  createEffect(() => {
    if (initial() || (!frame() && !failed() && sharing.known())) return;
    const fit = Math.min(1, (window.innerWidth * 0.9 - 26) / width(), (window.innerHeight * 0.88 - 92) / height());
    setInitial({
      width: Math.max(360, Math.ceil(width() * fit) + 26),
      height: Math.max(220, Math.ceil(height() * fit) + 92),
    });
  });
  // Allow closing even while waiting for the first frame.
  onMount(() => {
    const timer = setTimeout(() => {
      if (!initial()) setInitial({ width: Math.max(360, width() + 26), height: height() + 102 });
    }, 350);
    onCleanup(() => clearTimeout(timer));
  });
  return (
    <Show when={initial()}>
      {(bounds) => (
        <PersistentFloatingWindow
          open
          onOpenChange={(visible) => {
            if (!visible) props.close();
          }}
          class="rt-window"
          stackLayer="flowerContext"
          title={copy().live + ' · ' + title() + (props.suffix ?? '')}
          defaultSize={bounds()}
          viewportInsets={{ top: 16, left: 16, bottom: 16, right: 16 }}
          minSize={{ width: 320, height: 190 }}
          compactBelow={480}
          titleContent={
            <div class="rt-heading">
              <Terminal size={15} />
              <bdi>{title()}</bdi>
              <Show when={props.suffix}>{(code) => <bdi class="rt-suffix">{code()}</bdi>}</Show>
              <Show when={dims()}>
                {(d) => (
                  <span>
                    {d().cols} × {d().rows}
                  </span>
                )}
              </Show>
            </div>
          }
          headerActions={
            <Show when={props.open}>
              <button
                class="rt-action"
                type="button"
                title={copy().openTerminal}
                aria-label={copy().openTerminal}
                onClick={() => void open()}
              >
                <ExternalLink size={15} />
              </button>
            </Show>
          }
        >
          <div
            class="rt-body"
            data-terminal-preview={id}
            data-interactive={interactive() ? 'true' : 'false'}
            data-sequence={frame()?.sequence}
            data-cols={dims()?.cols}
            data-rows={dims()?.rows}
          >
            <div class="rt-grid" ref={setHost}>
              <Show when={interactive()}>
                <div class="rt-editor" inert={handingBack()}>
                  <StandaloneTerminal
                    class="rt-terminal"
                    sessionID={id}
                    name={title()}
                    active={interactive}
                    registerActions={(value) => {
                      actions = value;
                    }}
                    onFrame={(value) => setFrame(value)}
                    onControllerReady={() => setReady(true)}
                    onControlLost={release}
                    onSessionGone={props.close}
                  />
                </div>
              </Show>
              <Show when={!interactive()}>
                <Show
                  when={frame() && !failed()}
                  fallback={
                    <Show when={failed()} fallback={<span role="status">{copy().waiting}</span>}>
                      <button class="rt-action" type="button" onClick={() => reload((v) => v + 1)}>
                        <RefreshCw size={15} />
                        {i18n.t('common.actions.retry')}
                      </button>
                    </Show>
                  }
                >
                  {grid}
                </Show>
              </Show>
            </div>
            <Show when={sharing.failed() === id}>
              <div role="alert" class="rt-warning">
                {sharing.failure(id)}
              </div>
            </Show>
            <div class="rt-footer" aria-busy={busy()}>
              <span role="status" title={!idle && interactive() ? copy().privacy : undefined}>
                <Show when={interactive() || grant()?.input} fallback={<Eye size={14} />}>
                  <Keyboard size={14} />
                </Show>
                {!sharing.known()
                  ? copy().unknown
                  : idle
                    ? interactive()
                      ? ready()
                        ? copy().controlling
                        : copy().waiting
                      : copy().idle
                    : interactive()
                      ? ready()
                        ? sharing.waitFor(id)
                          ? sharing.waitLabel(id)
                          : copy().controlling + ' · ' + copy().reading
                        : copy().waiting
                      : grant()?.input
                        ? sharing.rediState(id)
                        : sharing.waitFor(id)
                          ? sharing.waitLabel(id)
                          : copy().reading}
              </span>
              <Show when={(grant()?.can_operate || (linked() && link()?.can_operate)) && !interactive()}>
                <button
                  class="rt-action rt-primary"
                  type="button"
                  disabled={!sharing.known() || busy()}
                  onClick={() => void take()}
                >
                  {grant()?.input ? copy().take : copy().operate}
                </button>
              </Show>
              <Show when={sharing.waitFor(id)}>
                <button
                  type="button"
                  class="rt-action"
                  disabled={busy() || !sharing.known()}
                  title={copy().keepKeys}
                  aria-label={copy().keepKeys}
                  onClick={() => void sharing.change(id, 'readonly', grant())}
                >
                  <Eye size={15} />
                  <span class="rt-optional">{copy().keepKeys}</span>
                </button>
              </Show>
              <Show when={interactive() && grant()?.can_input}>
                <button
                  class="rt-action rt-primary"
                  type="button"
                  disabled={busy() || !ready()}
                  onClick={() => void give()}
                >
                  {sharing.giveLabel(id)}
                </button>
              </Show>
              <Show when={!idle}>
                <button
                  class="rt-action"
                  type="button"
                  aria-label={copy().stop}
                  title={copy().stop}
                  disabled={!sharing.known() || sharing.busy()}
                  onClick={() => void sharing.change(id, 'stop', grant())}
                >
                  <CircleStop size={15} />
                </button>
              </Show>
            </div>
          </div>
        </PersistentFloatingWindow>
      )}
    </Show>
  );
}
