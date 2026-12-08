import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup, type JSX } from 'solid-js';
import { Terminal } from '@floegence/floe-webapp-core/icons';
import { createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { createFlowerActivityDisclosureMotion } from './activityDisclosure';
import type { FlowerRunningCommand, FlowerSurfaceAdapter } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { replaceTerminalOutputSnapshot } from './flowerTerminalOutput';
import './styles/thread-status.css';

type StatusProps = {
  thread: string; busy: boolean; writable: boolean; adapter: FlowerSurfaceAdapter; copy: FlowerSurfaceCopy;
};

export function StatusDisclosure(props: { open: boolean; children: JSX.Element }) {
  const motion = createFlowerActivityDisclosureMotion(() => props.open);
  return <div class="flower-status-disclosure" ref={motion.bindViewport} inert={!props.open} style={{ height: motion.height() }}>
    <Show when={motion.mounted()}><div ref={motion.bindContent}>{props.children}</div></Show>
  </div>;
}

function CommandDetails(props: StatusProps & { command: FlowerRunningCommand; refresh: () => void }) {
  const [output, setOutput] = createSignal('');
  const [readFailed, setReadFailed] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  const [confirm, setConfirm] = createSignal(false);
  const [stopping, setStopping] = createSignal(false);
  const [unknown, setUnknown] = createSignal(false);
  let disposed = false;
  onCleanup(() => { disposed = true; });
  const watermark = createMemo(() => props.command.latest_seq);
  const runID = createMemo(() => props.command.run_id);
  const processID = createMemo(() => props.command.process_id);
  createEffect(() => {
    attempt();
    const seq = watermark(), thread = props.thread, read = props.adapter.readTerminalProcess;
    const run = runID(), process = processID();
    if (!read || !seq) return;
    const controller = new AbortController();
    setReadFailed(false);
    void read({ thread_id: thread, run_id: run, process_id: process, after_seq: seq - 1 }, controller.signal).then(frame => {
      if (controller.signal.aborted) return;
      if (frame.process_id !== process || frame.observation === 'source_thread' || frame.output_availability === 'unavailable' || frame.last_seq < seq) throw new Error('Unavailable output');
      setOutput(replaceTerminalOutputSnapshot(undefined, frame).output);
    }).catch(() => { if (!controller.signal.aborted) setReadFailed(true); });
    onCleanup(() => controller.abort());
  });
  const stop = async () => {
    if (!props.writable || !props.adapter.stopRunningCommand || stopping()) return;
    setStopping(true); setConfirm(false);
    try { await props.adapter.stopRunningCommand(props.thread, props.command.run_id, props.command.process_id); }
    catch { if (!disposed) setUnknown(true); }
    finally { if (!disposed) { setStopping(false); props.refresh(); } }
  };
  return <div class="flower-status-detail"><code>{props.command.command}</code>
    <Show when={output()} fallback={<p>{props.command.latest_seq ? props.copy.chat.terminalOutputLabel : props.copy.chat.terminalNoOutput}</p>}><pre>{output()}</pre></Show>
    <Show when={readFailed()}><button onClick={() => setAttempt(value => value+1)}>{props.copy.chat.toolActivity.outputReload}</button></Show>
    <Show when={unknown()}><p role="alert">{props.copy.threadStatus.unconfirmed}</p></Show>
    <Show when={props.writable && props.adapter.stopRunningCommand}><Show when={confirm()} fallback={<button disabled={stopping() || unknown()} onClick={() => setConfirm(true)}>{props.copy.chat.stop}</button>}>
      <p>{props.copy.threadStatus.confirm}</p><button onClick={() => setConfirm(false)}>{props.copy.taskFiles.cancel}</button> <button onClick={() => void stop()}>{props.copy.chat.stop}</button>
    </Show></Show></div>;
}

export function FlowerThreadStatusCard(props: StatusProps & { children?: JSX.Element }) {
  const [open, setOpen] = createSignal(true);
  const panelID = createUniqueId();
  let trigger!: HTMLButtonElement;
  let panel: HTMLDivElement | undefined;
  const presence = createFloatingPresence({ open, element: () => panel });
  const [commands, setCommands] = createSignal<readonly FlowerRunningCommand[]>([]);
  const [selected, setSelected] = createSignal('');
  const [failed, setFailed] = createSignal(false);
  const [revision, setRevision] = createSignal(0);
  const [now, setNow] = createSignal(Date.now());
  const refresh = () => setRevision(value => value + 1);
  createEffect(() => {
    revision();
    const busy = props.busy, thread = props.thread, reader = props.adapter.listRunningCommands;
    const expanded = open();
    if (!reader || props.adapter.canMutate === false) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const read = async () => {
      try {
        const values = await reader(thread, controller.signal);
        if (controller.signal.aborted) return;
        setCommands(values); setFailed(false);
        setSelected(prior => values.some(cmd => cmd.process_id === prior) ? prior : '');
        if (busy || values.length) timer = setTimeout(() => void read(), expanded ? 2000 : 5000);
      } catch { if (!controller.signal.aborted) { setFailed(true); setCommands([]); setSelected(''); } }
    };
    void read();
    onCleanup(() => { clearTimeout(timer); controller.abort(); });
  });
  const ids = createMemo(() => commands().map(cmd=>cmd.process_id), undefined, { equals: (left,right) => !!left && left.length === right.length && left.every((id,index)=>id === right[index]) });
  const ticking = createMemo(() => open() && !!commands().length);
  createEffect(() => { if (!ticking()) return; setNow(Date.now()); const timer = setInterval(() => setNow(Date.now()), 1000); onCleanup(() => clearInterval(timer)); });
  const elapsed = (started: number) => { const seconds = Math.max(0,Math.floor((now()-started)/1000)); return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`; };
  const collapse = () => {
    setOpen(false);
    trigger.focus({ preventScroll: true });
  };
  createEffect(() => { if (!presence.mounted()) setSelected(''); });
  return <aside class="flower-status-float" data-expanded={open()} aria-label={props.copy.threadStatus.title}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !open() || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      collapse();
    }}>
      <button ref={trigger} type="button" class="flower-thread-status-toggle" aria-expanded={open()} aria-controls={presence.mounted() ? panelID : undefined}
        title={props.copy.threadStatus.title} aria-label={`${props.copy.threadStatus.title}${commands().length ? ` · ${props.copy.threadStatus.commands} ${commands().length}` : ''}`}
        onClick={() => open() ? collapse() : setOpen(true)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <circle cx="5.5" cy="6.5" r="3"/><circle cx="5.5" cy="17.5" r="3"/><path d="M13 6.5h8.5M13 17.5h8.5"/>
        </svg>
        <Show when={!open() && commands().length}><small>{commands().length}</small></Show>
      </button>
    <Show when={presence.mounted()}><div ref={panel} id={panelID} class="flower-status-panel" data-presence={presence.state()} inert={!open()}>
      <h2 class="flower-status-heading">{props.copy.threadStatus.title}</h2>
      <div class="flower-status-card">
      <Show when={failed()}><button onClick={refresh}>{props.copy.threadStatus.failed} · {props.copy.taskFiles.retry}</button></Show>
      <Show when={commands().length}><section><h3>{props.copy.threadStatus.commands}<small>{commands().length}</small></h3><For each={ids()}>{id => {
        const cmd = () => commands().find(value=>value.process_id===id)!;
        return <><button type="button" class="flower-status-row" title={cmd().command} aria-expanded={selected()===id} onClick={() => setSelected(selected()===id?'':id)}><Terminal/><span>{cmd().command}</span><time>{elapsed(cmd().started_at_ms)}</time></button><StatusDisclosure open={selected()===id}><CommandDetails {...props} command={cmd()} refresh={refresh}/></StatusDisclosure></>;
      }}</For></section></Show>
      {props.children}
      </div>
    </div></Show>
  </aside>;
}
