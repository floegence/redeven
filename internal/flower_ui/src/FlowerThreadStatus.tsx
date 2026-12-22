import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup, untrack, type JSX } from 'solid-js';
import { Check, ChevronRight, Copy, Folder, Terminal } from '@floegence/floe-webapp-core/icons';
import { Button, FloatingWindow, createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { createFlowerActivityDisclosureMotion } from './activityDisclosure';
import { createFlowerMotionPreference } from './flowerMotionPreference';
import type { FlowerRunningCommand, FlowerSurfaceAdapter } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerStopIcon } from './icons/FlowerStopIcon';
import { writeTextToClipboard } from './clipboard';
import { FlowerShellCommandHighlight } from './shellCommandHighlight';
import { appendTerminalOutputDelta, createTerminalOutputViewportController, type TerminalVisibleOutputState } from './flowerTerminalOutput';
import './styles/thread-status.css';

type StatusProps = {
  thread: string; busy: boolean; writable: boolean; adapter: FlowerSurfaceAdapter; copy: FlowerSurfaceCopy;
};

export function StatusDisclosure(props: { open: boolean; children: JSX.Element; initialOpen?: boolean; reducedMotion?: () => boolean; afterExit?: () => void }) {
  const motion = createFlowerActivityDisclosureMotion(() => props.open, {
    initialOpen: props.initialOpen, reducedMotion: props.reducedMotion,
    onMotionEnd: () => { if (!props.open) props.afterExit?.(); },
  });
  return <div class="flower-status-disclosure" ref={motion.bindViewport} inert={!props.open} style={{ height: motion.height() }}>
    <Show when={motion.mounted()}><div ref={motion.bindContent}>{props.children}</div></Show>
  </div>;
}

// Keep each row mounted through its exit. A refresh can reverse the motion
// without replacing a focused button or replaying the initial panel entrance.
export function StatusRows<T>(props: {
  items: ReadonlyMap<string, T>;
  reducedMotion: () => boolean;
  children: (item: () => T, id: string) => JSX.Element;
}) {
  const initial = new Set(untrack(() => props.items).keys());
  const [visibleIDs, setVisibleIDs] = createSignal([...initial]);
  createEffect(() => {
    const current = props.items;
    setVisibleIDs(previous => {
      const next = [...current.keys()];
      previous.forEach((id, index) => { if (!current.has(id)) next.splice(index, 0, id); });
      return previous.length === next.length && previous.every((id, index) => id === next[index]) ? previous : next;
    });
  });
  return <For each={visibleIDs()}>{id => {
    const current = createMemo(() => props.items.get(id));
    const item = createMemo<T>(previous => current() ?? previous, untrack(current)!);
    const initialOpen = initial.delete(id);
    return <StatusDisclosure open={current() !== undefined} initialOpen={initialOpen} reducedMotion={props.reducedMotion}
      afterExit={() => setVisibleIDs(previous => previous.filter(key => key !== id))}>
      {props.children(item, id)}
    </StatusDisclosure>;
  }}</For>;
}

function RunningCommandList(props: {
  commands: readonly FlowerRunningCommand[]; label: string; count: number; elapsed: (started: number) => string;
  select: (command: FlowerRunningCommand, button: HTMLButtonElement) => void;
}) {
  const live = createMemo(() => new Map(props.commands.map(command => [command.process_id, command])));
  const reducedMotion = createFlowerMotionPreference();
  return <section class="flower-status-commands" aria-hidden={!props.commands.length}>
    <StatusDisclosure open={props.commands.length > 0} initialOpen={untrack(live).size > 0} reducedMotion={reducedMotion}>
      <div class="flower-status-commands-heading"><h3><span>{props.label}</span><small>{props.count}</small></h3></div>
    </StatusDisclosure>
    <StatusRows items={live()} reducedMotion={reducedMotion}>{(command, id) =>
      <button type="button" class="flower-status-row" title={command().command} aria-haspopup="dialog"
        onClick={event => { const value = live().get(id); if (value) props.select(value, event.currentTarget); }}>
        <Terminal/><span>{command().command}</span><time>{props.elapsed(command().started_at_ms)}</time>
      </button>
    }</StatusRows>
  </section>;
}

function CommandWindow(props: StatusProps & { command: FlowerRunningCommand; live?: FlowerRunningCommand; open: boolean; close: () => void; refresh: () => void }) {
  const viewport = createTerminalOutputViewportController();
  let output: TerminalVisibleOutputState | undefined;
  const [hasOutput, setHasOutput] = createSignal(false);
  const [partial, setPartial] = createSignal(false);
  const [exitCode, setExitCode] = createSignal<number>();
  const [readFailed, setReadFailed] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  const [confirm, setConfirm] = createSignal(false);
  const confirmationID = createUniqueId();
  let stopTrigger: HTMLButtonElement | undefined;
  let cancelButton: HTMLButtonElement | undefined;
  const [stopping, setStopping] = createSignal(false);
  const [unknown, setUnknown] = createSignal(false);
  const [fullCommand, setFullCommand] = createSignal(props.command.command_complete ? props.command.command : undefined);
  const [missingCommand, setMissingCommand] = createSignal(false);
  const source = () => fullCommand() ?? props.command.command;
  const [copyState, setCopyState] = createSignal<'idle' | 'copied' | 'failed'>('idle');
  const copyLabel = () => copyState() === 'copied' ? props.copy.chat.commandCopied : props.copy.chat.copyCommand;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  onCleanup(() => { disposed = true; clearTimeout(copyTimer); viewport.dispose(); });
  const copyCommand = async () => {
    const text = fullCommand();
    if (!text) return;
    try {
      await writeTextToClipboard(text);
      if (disposed) return;
      clearTimeout(copyTimer);
      setCopyState('copied');
      copyTimer = setTimeout(() => setCopyState('idle'), 1800);
    } catch { if (!disposed) setCopyState('failed'); }
  };
  const watermark = createMemo(() => props.live?.latest_seq);
  createEffect(() => {
    attempt();
    const seq = watermark(), read = props.adapter.readTerminalProcess;
    if (!props.open || !read || (seq === 0 && untrack(fullCommand))) return;
    const thread = props.thread, { run_id, process_id } = props.command;
    const controller = new AbortController();
    setReadFailed(false);
    setMissingCommand(false);
    const readOutput = async () => {
      let after = output?.last_seq ?? 0;
      do {
        const frame = await read({ thread_id: thread, run_id, process_id, after_seq: after }, controller.signal);
        if (controller.signal.aborted) return;
        if (frame.process_id !== process_id || frame.observation === 'source_thread') throw new Error('Unavailable process');
        if (frame.command) setFullCommand(frame.command);
        else if (!fullCommand()) setMissingCommand(true);
        if (frame.observation === 'unavailable' || frame.output_availability === 'unavailable') throw new Error('Unavailable output');
        const next = appendTerminalOutputDelta(output, frame);
        const maxChars = 256 * 1024;
        output = next.output.length > maxChars ? { ...next, output: next.output.slice(-maxChars), truncated: true } : next;
        viewport.setOutput(output.output);
        setHasOutput(Boolean(output.output));
        setPartial(output.truncated);
        setExitCode(frame.exit_code);
        if (!frame.has_more || (seq !== undefined && frame.last_seq >= seq)) return;
        if (frame.last_seq <= after) throw new Error('Terminal output did not advance');
        after = frame.last_seq;
      } while (!controller.signal.aborted);
    };
    void readOutput().catch(() => { if (!controller.signal.aborted) setReadFailed(true); });
    onCleanup(() => controller.abort());
  });
  const canStop = () => Boolean(props.live && props.writable && props.adapter.stopRunningCommand && exitCode() === undefined);
  const status = createMemo(() => {
    const code = exitCode();
    if (code !== undefined) return { label: props.copy.chat.terminalExitCodeLabel(code) };
    if (unknown()) return { label: props.copy.threadStatus.unconfirmed };
    if (readFailed() || !props.adapter.readTerminalProcess || !props.live) return { label: props.copy.chat.toolStatuses.unknown };
    if (stopping()) return { label: props.copy.chat.stopping };
    return { label: props.copy.chat.toolStatuses.running, running: true };
  });
  const cancelStop = () => { setConfirm(false); stopTrigger?.focus({ preventScroll: true }); };
  const toggleConfirmation = () => {
    setConfirm(value => !value);
    if (confirm()) queueMicrotask(() => cancelButton?.focus({ preventScroll: true }));
  };
  const stop = async () => {
    if (!confirm() || !canStop() || !props.adapter.stopRunningCommand || stopping() || unknown()) return;
    setStopping(true); setConfirm(false);
    try { await props.adapter.stopRunningCommand(props.thread, props.command.run_id, props.command.process_id); }
    catch { if (!disposed) { setUnknown(true); setStopping(false); } }
    finally { if (!disposed) props.refresh(); }
  };
  return <FloatingWindow open={props.open} onOpenChange={open => { if (!open) { setConfirm(false); props.close(); } }} title={props.copy.chat.toolApprovalCommand}
    titleIcon={<Terminal/>} class="flower-command-window" defaultSize={{ width: 680, height: 400 }} minSize={{ width: 260, height: 240 }}
    compactBelow={480} viewportInsets={{ top: 12, right: 12, bottom: 12, left: 12 }}
    headerActions={<div class="flower-command-header-actions">
      <span role="status" class="flower-command-status" title={status().label} data-running={status().running}>{status().label}</span>
      <Show when={canStop()}><button ref={stopTrigger} type="button" class="flower-command-stop" title={props.copy.chat.toolActivityTerminateCommand}
        aria-label={props.copy.chat.toolActivityTerminateCommand} aria-expanded={confirm()} aria-controls={confirm() ? confirmationID : undefined}
        disabled={stopping() || unknown()} onClick={toggleConfirmation}><FlowerStopIcon/></button></Show>
    </div>}
    labels={{ close: props.copy.computer.close, maximize: props.copy.chat.computerStageMaximize, restore: props.copy.chat.computerStageRestoreSize }}>
    <StatusDisclosure open={confirm() && canStop()}><div class="flower-command-confirm" role="group" aria-label={props.copy.threadStatus.confirm} id={confirmationID}>
      <span>{props.copy.threadStatus.confirm}</span>
      <button type="button" class="flower-command-cancel" ref={cancelButton}
        onClick={cancelStop}>{props.copy.taskFiles.cancel}</button>
      <button type="button" class="flower-command-stop" aria-label={props.copy.chat.stop} title={props.copy.chat.stop} onClick={() => void stop()}><Check/></button>
    </div></StatusDisclosure>
    <Show when={props.command.access_mode}>{mode => <div class="flower-command-notice">
      {mode() === 'host_once' ? props.copy.settings.workspaceHost : props.copy.settings.permissionTypes.workspace.label}
      {mode() === 'workspace_once' ? ` · ${props.copy.settings.workspaceOnce}` : ''}
    </div>}</Show>
    <div class="flower-command-input">
      <span class="flower-command-prompt" aria-hidden="true">$</span>
      <pre tabindex="0" role="group" aria-label={props.copy.chat.toolApprovalCommand} dir="ltr">
        <FlowerShellCommandHighlight command={source()} class="flower-activity-terminal-command-code" tokenClassPrefix="flower-activity-terminal-command-token"/>
      </pre>
      <button type="button" class="flower-command-copy" aria-label={copyLabel()} title={copyLabel()} disabled={!fullCommand()} onClick={() => void copyCommand()}>
        <Show when={copyState() === 'copied'} fallback={<Copy/>}><Check/></Show>
      </button>
    </div>
    <Show when={!fullCommand() || copyState() === 'failed'}><div class="flower-command-notice" role="status">
      {copyState() === 'failed' ? props.copy.chat.toolActivity.copyFailed : missingCommand() || readFailed() || !props.adapter.readTerminalProcess ? props.copy.chat.toolActivity.previewFailed : props.copy.chat.toolActivity.previewLoading}
      <Show when={missingCommand() && !readFailed()}><Button size="sm" variant="ghost" onClick={() => setAttempt(value => value + 1)}>{props.copy.chat.toolActivity.previewRetry}</Button></Show>
    </div></Show>
    <Show when={readFailed() || !props.adapter.readTerminalProcess}><div class="flower-command-notice" role="status">{props.copy.chat.terminalObservationUnavailable}
      <Show when={readFailed()}><Button size="sm" variant="ghost" onClick={() => setAttempt(value => value + 1)}>{props.copy.chat.toolActivity.outputReload}</Button></Show>
    </div></Show>
    <div class="flower-command-console" ref={node => {
      viewport.bind(node);
      queueMicrotask(() => { if (node.isConnected && props.open) node.focus({ preventScroll: true }); });
    }} onScroll={viewport.onScroll} onWheel={viewport.onWheel} tabindex="0" role="region" aria-label={props.copy.chat.terminalOutputLabel}>
      <Show when={partial()}><p>{props.copy.chat.terminalPartialOutput}</p></Show>
      <pre ref={viewport.bindOutput}/>
      <Show when={!hasOutput() && !readFailed() && props.adapter.readTerminalProcess}><p>{props.live ? props.copy.chat.terminalWaitingOutput : props.copy.chat.terminalNoOutput}</p></Show>
    </div>
  </FloatingWindow>;
}

const statusWidthRem = 13.5;
const statusInsetRem = 0.625;

// The viewport outlives keyed thread cards. Measure only on inline resize, against
// the unshifted column width so opening a card cannot change its own eligibility.
export function createFlowerStatusLayout(pending: () => string, hasActions: () => boolean) {
  const [toggle, registerToggle] = createSignal<HTMLButtonElement>();
  const [fits, setFits] = createSignal(false);
  const [dockOpen, setDockOpen] = createSignal(true);
  const [animate, setAnimate] = createSignal(false);
  // A layout read can occur between disposal and registration of keyed buttons.
  // Reserve known actions immediately. The button also covers command-only cards.
  const available = createMemo<boolean>(previous => pending() ? previous : hasActions() || !!toggle(), false);
  createEffect(() => { if (!available()) setAnimate(false); });
  const placement = createMemo(() => {
    if (!fits() || !available()) return undefined;
    return dockOpen() ? 'docked' : 'closed';
  });
  const resize = (viewport: HTMLElement) => {
    const column = viewport.firstElementChild;
    if (!(column instanceof HTMLElement)) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const space = (statusWidthRem + statusInsetRem) * rem;
    // Enter at 2rem on either side. Keep a 0.5rem buffer while dragging a pane.
    const margin = (fits() ? 1.5 : 2) * rem;
    const next = viewport.offsetWidth - column.offsetWidth >= space + 2 * margin;
    if (next === fits()) return;
    // A placement change can unmount the focused control synchronously.
    if ((!next || !dockOpen()) && viewport.parentElement?.querySelector(':scope > .flower-status-track:focus-within')) {
      toggle()?.focus({ preventScroll: true });
    }
    setAnimate(false);
    setFits(next);
  };
  const setOpen = (open: boolean) => {
    setAnimate(true);
    setDockOpen(open);
  };
  return {
    toggle, registerToggle, fits, placement, dockOpen, setOpen, resize, animate,
    space: `${statusWidthRem + statusInsetRem}rem`,
  };
}

export function FlowerThreadStatusIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
      <circle cx="5.5" cy="6.5" r="3"/><circle cx="5.5" cy="17.5" r="3"/><path d="M13 6.5h8.5M13 17.5h8.5"/>
    </svg>
  );
}

export function FlowerThreadStatusCard(props: StatusProps & {
  children?: JSX.Element;
  registerToggle?: (button: HTMLButtonElement | undefined) => void;
  layout?: ReturnType<typeof createFlowerStatusLayout>;
  suspended?: boolean;
  shortcuts?: boolean;
  onOpenFiles?: () => void;
  childLabel?: string;
}) {
  const register = props.layout?.registerToggle ?? props.registerToggle;
  const inGutter = () => props.layout?.fits() ?? !register;
  const [localOpen, setLocalOpen] = createSignal(!register);
  const panelID = createUniqueId();
  let floating!: HTMLElement;
  let panel: HTMLDivElement | undefined;
  const [commands, setCommands] = createSignal<readonly FlowerRunningCommand[]>([]);
  const [failed, setFailed] = createSignal(false);
  const available = createMemo(() => !register || !!(props.shortcuts || props.childLabel || commands().length || failed()));
  const open = createMemo(() => available() && (props.layout && inGutter() ? props.layout.dockOpen() : localOpen()));
  const setOpen = (value: boolean) => {
    if (props.layout && inGutter()) props.layout.setOpen(value);
    else setLocalOpen(value);
  };
  const panelInGutter = createMemo<boolean>(previous => open() ? inGutter() : previous, false);
  const presence = createFloatingPresence({ open, element: () => panel });
  // A keyed card can inherit an already open dock. Only subsequent opens fade in.
  const panelState = createMemo<ReturnType<typeof presence.state>>(previous => {
    const state = presence.state();
    return previous === undefined && props.layout && state === 'entering' ? 'open' : state;
  });
  const displayedCount = createMemo<number>(previous => commands().length || previous, 0);
  let badge: HTMLElement | undefined;
  const badgePresence = createFloatingPresence({ open: () => !open() && commands().length > 0, element: () => badge });
  const [selected, setSelected] = createSignal<FlowerRunningCommand>();
  const [windowOpen, setWindowOpen] = createSignal(false);
  let commandTrigger: HTMLButtonElement | undefined;
  const closeWindow = () => {
    setWindowOpen(false);
    const target = commandTrigger?.isConnected && !commandTrigger.closest('[inert]') ? commandTrigger : trigger;
    target?.focus({ preventScroll: true });
  };
  const [revision, setRevision] = createSignal(0);
  const [now, setNow] = createSignal(Date.now());
  const refresh = () => setRevision(value => value + 1);
  createEffect(() => {
    if (props.suspended) return;
    revision();
    const busy = props.busy, thread = props.thread, reader = props.adapter.listRunningCommands;
    const expanded = open();
    if (!thread || !reader || props.adapter.canMutate === false) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const read = async () => {
      try {
        const values = await reader(thread, controller.signal);
        if (controller.signal.aborted) return;
        setCommands(values); setFailed(false);
        if (busy || values.length) timer = setTimeout(() => void read(), expanded ? 2000 : 5000);
      } catch { if (!controller.signal.aborted) { setFailed(true); setCommands([]); setWindowOpen(false); setSelected(undefined); } }
    };
    void read();
    onCleanup(() => { clearTimeout(timer); controller.abort(); });
  });
  const ticking = createMemo(() => !props.suspended && open() && !!commands().length);
  createEffect(() => { if (!ticking()) return; setNow(Date.now()); const timer = setInterval(() => setNow(Date.now()), 1000); onCleanup(() => clearInterval(timer)); });
  const elapsed = (started: number) => { const seconds = Math.max(0,Math.floor((now()-started)/1000)); return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`; };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open() || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    trigger.focus({ preventScroll: true });
  };
  const label = () => [props.copy.threadStatus.title, commands().length && `${props.copy.threadStatus.commands} ${commands().length}`,
    props.childLabel].filter(Boolean).join(' · ');
  const trigger = <button type="button" class="flower-thread-status-toggle flower-header-icon-button" aria-expanded={open()}
    aria-controls={open() ? panelID : undefined} title={label()} aria-label={label()}
    onMouseDown={event => {
      if (event.button !== 0 || !props.layout || !inGutter()) return;
      if (document.activeElement?.closest('.flower-composer') || document.getSelection()?.isCollapsed === false) event.preventDefault();
    }}
    onKeyDown={event => {
      escape(event);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setOpen(true);
      } else if (event.key !== 'Tab' || event.shiftKey || !open() || inGutter()) return;
      const action = panel?.querySelector<HTMLButtonElement>('button:enabled:not([inert] *)');
      action?.focus({ preventScroll: true });
      if (action && document.activeElement === action) event.preventDefault();
    }} onClick={() => {
      setOpen(!open());
      if (!props.layout || !inGutter()) trigger.focus({ preventScroll: true });
    }}>
    <FlowerThreadStatusIcon />
    <Show when={badgePresence.mounted()} fallback={<Show when={!open() && props.childLabel}><span class="flower-status-indicator" aria-hidden="true"/></Show>}>
      <small ref={badge} aria-hidden="true" data-presence={badgePresence.state()}>{displayedCount()}</small>
    </Show>
  </button> as HTMLButtonElement;
  createEffect(() => {
    if (!register) return;
    if (!available()) { setLocalOpen(false); return; }
    register(trigger);
    onCleanup(() => register(undefined));
  });
  createEffect(() => { if (inGutter() && register) setLocalOpen(false); });
  createEffect(() => {
    if (inGutter() || !open()) return;
    // The side pane is a sibling of the chat shell. Following a shortcut
    // into it should dismiss the temporary sheet, including on narrow screens.
    const host = floating.closest('.flower-component-main') ?? floating.closest('.flower-chat-shell');
    // A split header is outside the conversation. Dismiss on sibling pane input too.
    const shell = host?.contains(trigger) ? host : floating.ownerDocument;
    const dismiss = (event: Event) => {
      const path = event.composedPath();
      if (path.includes(floating) || path.includes(trigger)) return;
      if (event.type === 'wheel' && floating.contains(document.activeElement)) trigger.focus({ preventScroll: true });
      setLocalOpen(false);
    };
    shell.addEventListener('pointerdown', dismiss, true);
    shell.addEventListener('focusin', dismiss, true);
    shell.addEventListener('wheel', dismiss, { capture: true, passive: true });
    onCleanup(() => {
      shell.removeEventListener('pointerdown', dismiss, true);
      shell.removeEventListener('focusin', dismiss, true);
      shell.removeEventListener('wheel', dismiss, true);
    });
  });
  return <>{!register && trigger}<aside ref={floating} class="flower-status-float" data-placement={inGutter() ? 'gutter' : 'sheet'} data-expanded={open()} aria-hidden={!open()} aria-label={props.copy.threadStatus.title}
    style={{ '--flower-status-width': `${statusWidthRem}rem`, '--flower-status-inset': `${statusInsetRem}rem` }}
    onKeyDown={escape} onClick={event => {
      if (inGutter() || !(event.target instanceof Element) || !event.target.closest('[data-status-dismiss]')) return;
      setOpen(false);
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    }}>
    <Show when={presence.mounted() && panelInGutter() === inGutter()}><div ref={panel} id={panelID} tabIndex={-1} class="flower-status-panel" data-presence={panelState()} inert={!open()}>
      <h2 class="flower-status-heading">{props.copy.threadStatus.title}</h2>
      <div class="flower-status-card">
        <div class="flower-status-groups">
          <Show when={failed()}><button onClick={refresh}>{props.copy.threadStatus.failed} · {props.copy.taskFiles.retry}</button></Show>
          <RunningCommandList commands={commands()} label={props.copy.threadStatus.commands} count={displayedCount()} elapsed={elapsed} select={(command, button) => {
            commandTrigger = button;
            setSelected({ ...command }); setWindowOpen(true);
          }}/>
          {props.children}
        </div>
        <Show when={props.onOpenFiles}>
          <footer class="flower-status-footer">
            <button type="button" class="flower-status-shortcut" aria-label={props.copy.taskFiles.title} aria-haspopup="dialog" disabled={!props.thread} onClick={props.onOpenFiles}>
              <Folder aria-hidden="true"/><span>{props.copy.taskFiles.title}</span><ChevronRight aria-hidden="true"/>
            </button>
          </footer>
        </Show>
      </div>
    </div></Show>
  </aside><Show when={selected()} keyed>{command => <CommandWindow {...props} command={command} open={windowOpen()} close={closeWindow} refresh={refresh}
    live={commands().find(item => item.run_id === command.run_id && item.process_id === command.process_id)}/>}</Show></>;
}
