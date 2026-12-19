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

// This window never attaches a Floeterm view or sends input. Its canvas uses
// the existing grid and a local CSS scale, independent of PTY geometry.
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
  const trigger = document.activeElement;
  onCleanup(() => {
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
    if (!host() || !p) return;
    grid.style.width = width() + 'px';
    grid.style.height = height() + 'px';
    grid.style.transform = 'scale(' + scale() + ')';
    renderer.setVisible(true);
    renderer.resize();
    renderer.apply(p);
  });
  const action = async (kind: 'take' | 'stop') => {
    const g = grant();
    if (g) await sharing.change(id, kind, g);
  };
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
            data-sequence={frame()?.sequence}
            data-cols={dims()?.cols}
            data-rows={dims()?.rows}
          >
            <div class="rt-grid" ref={setHost}>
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
            </div>
            <div class="rt-footer">
              <span role="status">
                <Show when={grant()?.input} fallback={<Eye size={14} />}>
                  <Keyboard size={14} />
                </Show>
                {sharing.failed() === id
                  ? copy().failed
                  : !sharing.known()
                    ? copy().unknown
                    : grant()?.input
                      ? copy().writing
                      : copy().reading}
              </span>
              <Show when={grant()?.input}>
                <button
                  class="rt-action"
                  type="button"
                  disabled={!sharing.known() || sharing.busy()}
                  onClick={() => void action('take')}
                >
                  {copy().take}
                </button>
              </Show>
              <button
                class="rt-action"
                type="button"
                aria-label={copy().stop}
                title={copy().stop}
                disabled={!sharing.known() || sharing.busy()}
                onClick={() => void action('stop')}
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
