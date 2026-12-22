import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, onMount, Show, untrack } from 'solid-js';
import { useResolvedFloeConfig, useResizeObserver, useTheme } from '@floegence/floe-webapp-core';
import { decodePresentation, TerminalLiveFrameType } from '@floegence/floeterm-terminal-web/live';
import {
  RendererSurface,
  validatePresentation,
  type SemanticPresentation,
} from '@floegence/floeterm-terminal-web/semantic';
import {
  ChevronRight,
  CircleStop,
  RotateCcw,
  ExternalLink,
  RefreshCw,
  Terminal,
} from 'lucide-solid';
import { RediIcon } from '../icons/RediIcon';
import { useI18n } from '../i18n';
import { ensureTerminalPreferencesInitialized, useTerminalPreferences } from '../services/terminalPreferences';
import { createResolvedTerminalFont } from '../services/terminalFonts';
import { StandaloneTerminal } from './StandaloneTerminal';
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
  const shared = (id: string) => sharing.binding(id)?.thread_id === props.threadID;
  const canShare = (id: string) => available(id) && !shared(id) && !!sharing.linked()[id]?.revision && sharing.linked()[id]?.can_operate;
  const status = (id: string) => {
    if (!sharing.known()) return copy().unknown;
    if (shared(id)) return sharing.label(id);
    return sharing.linked()[id]?.occupied || sharing.binding(id) ? copy().inUse : copy().stopped;
  };
  const toggle = (id: string) => {
    if (available(id)) select(selected() === id ? '' : id);
  };
  const description = (id: string) => copy().live + ' · ' + label(id) + suffix(id) + ' · ' + status(id);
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
              data-status-dismiss=""
              aria-label={description(id)}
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
              <small>
                {status(id)}
              </small>
              <ChevronRight />
            </button>
            <Show when={canShare(id)}>
              <button
                type="button"
                class="rt-action rt-return"
                data-share-again={id}
                title={sharing.binding(id) ? copy().transfer : copy().privacy}
                disabled={sharing.busy() || !available(id)}
                onClick={() => sharing.reconnect(id, props.threadID)}
              >
                <RotateCcw size={13} />
                {sharing.binding(id) ? copy().transfer : copy().shareAgain}
              </button>
            </Show>
            <Show when={sharing.failed() === id && canShare(id)}>
              <small role="alert">{copy().failed}</small>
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
  });
  return (
    <>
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

// Preserve the existing grid until the user focuses this terminal.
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
  const shared = () => sharing.binding(id)?.thread_id === props.threadID;
  const openedShared = untrack(shared);
  const linked = createMemo(() => !grant() && !link()?.occupied && !!link()?.threads.includes(props.threadID));
  const [editing, edit] = createSignal(false);
  const canEdit = () => sharing.known() && (linked() ? link()?.can_operate : grant()?.can_operate);
  const interactive = createMemo(
    () => editing() && !!canEdit() && (linked() || grant()?.thread_id === props.threadID),
  );
  const trigger = document.activeElement;
  onCleanup(() => {
    renderer.dispose();
    if (trigger instanceof HTMLElement && trigger.isConnected && document.activeElement === document.body)
      trigger.focus({ preventScroll: true });
  });
  const revision = createMemo(() => grant()?.revision);
  createEffect(() => {
    revision();
    retry();
    const g = untrack(grant);
    if ((openedShared && !shared()) || (g ? g.thread_id !== props.threadID : !linked())) {
      props.close();
      return;
    }
    if (interactive()) {
      renderer.setVisible(false);
      return;
    }
    if (editing()) edit(false);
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
  const release = () => edit(false);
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
                <div class="rt-editor">
                  <StandaloneTerminal
                    class="rt-terminal"
                    sessionID={id}
                    name={title()}
                    active={interactive}
                    onFrame={(value) => setFrame(value)}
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
                  <Show when={canEdit()}>
                    <button
                      type="button"
                      class="rt-focus"
                      aria-label={copy().operate}
                      onClick={() => edit(true)}
                    />
                  </Show>
                </Show>
              </Show>
            </div>
            <Show when={sharing.failed() === id}>
              <div role="alert" class="rt-warning">
                {copy().failed}
              </div>
            </Show>
            <div class="rt-footer" aria-busy={sharing.busy()}>
              <span role="status" title={shared() ? copy().privacy : undefined}>
                <Show when={shared() && sharing.known()}><RediIcon size={16} scene={grant() ? 'working' : 'listen'} /></Show>
                {!sharing.known() ? copy().unknown : shared() ? sharing.label(id) : sharing.binding(id) ? copy().inUse : copy().stopped}
              </span>
              <Show when={shared()} fallback={
                <Show when={link()?.revision && !sharing.binding(id) && link()?.can_operate}>
                  <button class="rt-action" type="button" disabled={!sharing.known() || sharing.busy()}
                    onClick={() => sharing.reconnect(id, props.threadID)}>
                    <RotateCcw size={14} />{copy().shareAgain}
                  </button>
                </Show>
              }>
                <button
                  class="rt-action"
                  type="button"
                  aria-label={copy().stop}
                  title={copy().stop}
                  disabled={!sharing.known() || sharing.busy()}
                  onClick={() => { const target = sharing.binding(id); if (target?.thread_id === props.threadID) void sharing.change(id, 'stop', target); }}
                >
                  <CircleStop size={15} />{copy().stop}
                </button>
              </Show>
            </div>
          </div>
        </PersistentFloatingWindow>
      )}
    </Show>
  );
}
