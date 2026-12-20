import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, untrack } from 'solid-js';
import { useResolvedFloeConfig, useResizeObserver, useTheme } from '@floegence/floe-webapp-core';
import { decodePresentation, TerminalLiveFrameType } from '@floegence/floeterm-terminal-web/live';
import {
  RendererSurface,
  validatePresentation,
  type SemanticPresentation,
} from '@floegence/floeterm-terminal-web/semantic';
import { CircleStop, ExternalLink, Eye, Keyboard, RefreshCw, Terminal } from 'lucide-solid';
import { useI18n } from '../i18n';
import { ensureTerminalPreferencesInitialized, useTerminalPreferences } from '../services/terminalPreferences';
import { createResolvedTerminalFont } from '../services/terminalFonts';
import { StandaloneTerminal } from './StandaloneTerminal';
import type { TerminalSessionRuntimeActions } from './TerminalSessionRuntime';
import { PersistentFloatingWindow } from './PersistentFloatingWindow';
import { terminalPalette } from './semanticTerminalViewport';
import { createTerminalSharing, type TerminalSharing } from './TerminalSharing';
import './thread-terminals.css';

export function ThreadTerminals(props: {
  threadID: string;
  projectID?: string;
  sourceID?: string;
  open?: (id: string) => Promise<void>;
}) {
  const sharing = createTerminalSharing(
    () => true,
    () => props.projectID,
  );
  const [selected, select] = createSignal('');
  const ids = createMemo(() =>
    Object.keys(sharing.sessions())
      .filter(
        (id) => id !== props.sourceID && sharing.grant(id).thread_id === props.threadID && !sharing.grant(id).pending,
      )
      .sort(),
  );
  createEffect(() => {
    if (!ids().includes(selected())) select('');
  });
  const label = (id: string) => sharing.grant(id)?.title?.trim() || id.slice(-8);
  const suffix = (id: string) =>
    ids().some((other) => other !== id && label(other) === label(id)) ? ' · ' + id.slice(-6) : '';
  return (
    <Show when={ids().length}>
      <div class="rt-strip" role="group" aria-label={sharing.copy().shared} data-thread-terminals={props.threadID}>
        <span class="rt-count">
          <Terminal size={15} />
          {sharing.copy().shared}
          <Show when={ids().length > 1}> · {ids().length}</Show>
        </span>
        <For each={ids()}>
          {(id) => {
            const status = () =>
              !sharing.known()
                ? sharing.copy().unknown
                : sharing.grant(id)?.input
                  ? sharing.copy().writing
                  : sharing.copy().reading;
            return (
              <button
                type="button"
                class="rt-item"
                data-thread-terminal={id}
                disabled={!sharing.known()}
                aria-pressed={selected() === id}
                title={sharing.copy().live + ' · ' + label(id) + suffix(id) + ' · ' + status()}
                onClick={() => select(selected() === id ? '' : id)}
              >
                <Show when={sharing.grant(id)?.input} fallback={<Eye size={14} />}>
                  <Keyboard size={14} />
                </Show>
                <bdi>{label(id)}</bdi>
                <Show when={suffix(id)}>{(code) => <bdi class="rt-suffix">{code()}</bdi>}</Show>
                <span>{status()}</span>
              </button>
            );
          }}
        </For>
      </div>
      <Show when={selected()} keyed>
        {(id) => (
          <TerminalPreview id={id} suffix={suffix(id)} sharing={sharing} open={props.open} close={() => select('')} />
        )}
      </Show>
    </Show>
  );
}

// A passive window fits the existing grid. Only an explicit user takeover
// mounts a live Floeterm view, pinned to this grant and this client.
export function TerminalPreview(props: {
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
  const title = () => grant()?.title?.trim() || id.slice(-8);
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
  const [editing, edit] = createSignal('');
  const [handingBack, handing] = createSignal(false);
  const [unconfirmed, warn] = createSignal(false);
  const [ready, setReady] = createSignal(false);
  const interactive = createMemo(
    () => !!editing() && sharing.known() && !grant()?.input && grant()?.revision === editing(),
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
    if (!g || !epoch || g.thread_id !== owner?.thread_id || g.turn_id !== owner?.turn_id) {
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
        const wire = await sharing.screen(id, g, after, controller.signal);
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
    if (!g?.can_operate || busy() || !sharing.known()) return;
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
    warn(false);
    setReady(false);
    edit(next.revision);
  };
  const give = async () => {
    const g = grant();
    if (!g?.can_input || busy() || !interactive() || !ready() || !actions) return;
    handing(true);
    warn(false);
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const confirmed = await Promise.race([
        actions.flushInput(),
        new Promise<boolean>((resolve) => {
          deadline = setTimeout(() => resolve(false), 5000);
        }),
      ]);
      if (disposed || !interactive() || grant()?.revision !== g.revision) return;
      if (!confirmed) {
        warn(true);
        return;
      }
      if (await sharing.change(id, 'give', g)) {
        release();
        if (!disposed && document.activeElement === document.body)
          host()?.parentElement?.querySelector<HTMLButtonElement>('.rt-primary')?.focus({ preventScroll: true });
      }
    } catch {
      if (!disposed && interactive()) warn(true);
    } finally {
      clearTimeout(deadline);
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
            <Show when={unconfirmed()}>
              <div role="alert" class="rt-warning">
                {copy().unconfirmed}
              </div>
            </Show>
            <div class="rt-footer" aria-busy={busy()}>
              <span role="status" title={interactive() ? copy().privacy : undefined}>
                <Show when={interactive() || grant()?.input} fallback={<Eye size={14} />}>
                  <Keyboard size={14} />
                </Show>
                {sharing.failed() === id
                  ? copy().failed
                  : !sharing.known()
                    ? copy().unknown
                    : interactive()
                      ? ready()
                        ? copy().controlling + ' · ' + copy().reading
                        : copy().waiting
                      : grant()?.input
                        ? copy().writing
                        : copy().reading}
              </span>
              <Show when={grant()?.can_operate && !interactive()}>
                <button
                  class="rt-action rt-primary"
                  type="button"
                  disabled={!sharing.known() || busy()}
                  onClick={() => void take()}
                >
                  {grant()?.input ? copy().take : copy().operate}
                </button>
              </Show>
              <Show when={interactive() && grant()?.can_input}>
                <button
                  class="rt-action rt-primary"
                  type="button"
                  disabled={busy() || !ready()}
                  onClick={() => void give()}
                >
                  {copy().giveBack}
                </button>
              </Show>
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
            </div>
          </div>
        </PersistentFloatingWindow>
      )}
    </Show>
  );
}
