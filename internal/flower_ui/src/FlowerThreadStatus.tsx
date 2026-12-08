import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup, type JSX } from 'solid-js';
import { ChevronDown, FileText, Link, Terminal } from '@floegence/floe-webapp-core/icons';
import { createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { createFlowerActivityDisclosureMotion } from './activityDisclosure';
import type { FlowerHistoryPage, FlowerRunningCommand, FlowerRuntimeCurrentItem, FlowerSurfaceAdapter } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { replaceTerminalOutputSnapshot } from './flowerTerminalOutput';
import './styles/thread-status.css';

type StatusProps = {
  thread: string; busy: boolean; writable: boolean; adapter: FlowerSurfaceAdapter; copy: FlowerSurfaceCopy;
  reveal?: (id: string) => void;
};

function StatusDisclosure(props: { open: boolean; children: JSX.Element }) {
  const motion = createFlowerActivityDisclosureMotion(() => props.open);
  return <div class="flower-status-disclosure" ref={motion.bindViewport} inert={!props.open} style={{ height: motion.height() }}>
    <Show when={motion.mounted()}><div ref={motion.bindContent}>{props.children}</div></Show>
  </div>;
}

export function statusHistoryRows(items: readonly FlowerRuntimeCurrentItem[]) {
  const changes: { id: string; name: string; run?: string; turn?: string; path?: string; added?: number; removed?: number }[] = [];
  const references: { id: string; label: string; text?: string }[] = [];
  for (const item of [...items].reverse()) {
    if (item.kind === 'user' || item.kind === 'steering') {
      for (const ref of item.references ?? []) references.push({ id: item.id, label: ref.label, text: 'text' in ref ? ref.text : undefined });
      for (const file of item.attachments ?? []) references.push({ id: item.id, label: file.name });
    }
    for (const source of item.sources ?? []) references.push({ id: item.id, label: source.title || source.url, text: source.url });
    const summary = item.activity_summary;
    if (item.activity?.status !== 'success' || !summary || summary.has_error || summary.uncertain_effect || !['patch','file'].includes(summary.renderer ?? '')) continue;
    const field = (name: string) => summary.values?.[name] ?? summary.fields?.find(value => value.path === name)?.value;
    const change = field('/payload/change_type') ?? field('/payload/mutations/0/change_type');
    if (change === 'noop' || (summary.renderer === 'file' && !change)) continue;
    const name = field('/payload/mutations/0/display_name') ?? field('/payload/display_name') ?? summary.label;
    const added = field('/payload/additions'), removed = field('/payload/deletions');
    const singlePatch = summary.fields?.some(value => value.path === '/payload/mutations' && value.count === 1);
    const path = summary.renderer === 'file' ? '/payload' : singlePatch ? '/payload/mutations/0' : undefined;
    if (typeof name === 'string' && name) changes.push({ id: item.id, name, turn: item.turn_id, run: item.run_id, path, added: typeof added === 'number' ? added : undefined, removed: typeof removed === 'number' ? removed : undefined });
  }
  return { changes, references };
}

function ChangePreview(props: StatusProps & { change: ReturnType<typeof statusHistoryRows>['changes'][number] }) {
  const [diff, setDiff] = createSignal('');
  createEffect(() => {
    const { id, turn, run, path } = props.change;
    if (!path || !turn || !run || !props.adapter.loadActivityValue) return;
    const controller = new AbortController();
    const thread = props.thread;
    void props.adapter.loadActivityValue(thread, { item_id: id, path, maximum_bytes: 16384, maximum_nodes: 16, fields: ['unified_diff'] }, controller.signal).then(snapshot => {
      if (controller.signal.aborted || snapshot.thread_id !== thread || snapshot.turn_id !== turn || snapshot.run_id !== run || snapshot.item_id !== id || snapshot.path !== path) return;
      const value = snapshot.value;
      if (value && typeof value === 'object' && 'unified_diff' in value && typeof value.unified_diff === 'string') setDiff(value.unified_diff);
    }).catch(() => {});
    onCleanup(() => controller.abort());
  });
  return <Show when={diff()}><pre class="flower-status-patch"><For each={diff().split('\n')}>{line => <span data-sign={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'remove' : undefined}>{line}{'\n'}</span>}</For></pre></Show>;
}

function StatusHistory(props: StatusProps & { close: () => void }) {
  const [position, setPosition] = createSignal({ anchor: '', leaf: '' });
  const [page, setPage] = createSignal<FlowerHistoryPage>();
  const [failed, setFailed] = createSignal(false);
  const [retry, setRetry] = createSignal(0);
  const [expanded, setExpanded] = createSignal('');
  createEffect(() => {
    retry();
    void props.busy;
    const reader = props.adapter.loadHistoryPage;
    const { anchor, leaf } = position();
    const thread = props.thread;
    if (!reader) return;
    const controller = new AbortController();
    setPage(undefined); setFailed(false);
    void reader(thread, { anchor_id: anchor, ancestor_leaf_id: leaf || undefined, direction: 'before', limit: 40, preview_bytes: 128 }, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.thread_id !== thread || result.has_before && (!result.first_item_id || result.first_item_id === anchor)) throw new Error('Invalid history page');
      setPage(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    onCleanup(() => controller.abort());
  });
  const rows = createMemo(() => statusHistoryRows(page()?.items ?? []));
  const sourceAction = (id: string) => <Show when={props.reveal}>{reveal =>
    <button type="button" onClick={() => { props.close(); reveal()(id); }}>{props.copy.taskFiles.source}</button>
  }</Show>;
  return <Show when={props.adapter.loadHistoryPage}>
    <Show when={page()} fallback={<div role="status">{failed() ? <button onClick={() => { setPosition({anchor:'',leaf:''}); setRetry(value => value + 1); }}>{props.copy.threadStatus.failed} · {props.copy.taskFiles.retry}</button> : props.copy.chat.history.loading}</div>}>
      <Show when={rows().changes.length}><section><h3>{props.copy.threadStatus.changes}</h3><For each={rows().changes}>{change => <><button type="button" class="flower-status-row" onClick={() => setExpanded(expanded() === change.id ? '' : change.id)} aria-expanded={expanded() === change.id} title={change.name}>
        <FileText/><span>{change.name}</span><small class="flower-status-delta"><Show when={change.added !== undefined}><ins>+{change.added}</ins></Show><Show when={change.removed !== undefined}><del>−{change.removed}</del></Show></small>
      </button><StatusDisclosure open={expanded() === change.id}><ChangePreview {...props} change={change}/>{sourceAction(change.id)}</StatusDisclosure></>}</For></section></Show>
      <Show when={rows().references.length}><section><h3>{props.copy.threadStatus.references}</h3><For each={rows().references}>{ref => {
        const [opened, setOpened] = createSignal(false);
        const label = () => <><Link/><span>{ref.label}</span></>;
        return <Show when={ref.text || props.reveal} fallback={<div class="flower-status-row">{label()}</div>}>
          <button type="button" class="flower-status-row" aria-expanded={opened()} onClick={() => setOpened(value => !value)}>{label()}</button>
          <StatusDisclosure open={opened()}><Show when={ref.text}><pre>{ref.text}</pre></Show>{sourceAction(ref.id)}</StatusDisclosure>
        </Show>;
      }}</For></section></Show>
      <Show when={!rows().references.length && !rows().changes.length}><p>{props.copy.threadStatus.empty}</p></Show>
      <Show when={page()?.has_before}><button type="button" onClick={() => setPosition({anchor:page()!.first_item_id!,leaf:page()!.leaf_id})}>{props.copy.threadStatus.earlier}</button></Show>
      <Show when={position().anchor}><button type="button" onClick={() => setPosition({anchor:'',leaf:''})}>{props.copy.chat.history.latest}</button></Show>
    </Show>
  </Show>;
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
  const [historyOpen, setHistoryOpen] = createSignal(false);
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
  createEffect(() => { if (!presence.mounted()) { setSelected(''); setHistoryOpen(false); } });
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
      {props.children}
      <Show when={failed()}><button onClick={refresh}>{props.copy.threadStatus.failed} · {props.copy.taskFiles.retry}</button></Show>
      <Show when={commands().length}><section><h3>{props.copy.threadStatus.commands}<small>{commands().length}</small></h3><For each={ids()}>{id => {
        const cmd = () => commands().find(value=>value.process_id===id)!;
        return <><button type="button" class="flower-status-row" title={cmd().command} aria-expanded={selected()===id} onClick={() => setSelected(selected()===id?'':id)}><Terminal/><span>{cmd().command}</span><time>{elapsed(cmd().started_at_ms)}</time></button><StatusDisclosure open={selected()===id}><CommandDetails {...props} command={cmd()} refresh={refresh}/></StatusDisclosure></>;
      }}</For></section></Show>
      <Show when={props.adapter.loadHistoryPage}><section>
        <button type="button" class="flower-status-row flower-status-history" aria-expanded={historyOpen()} onClick={() => setHistoryOpen(value => !value)}>
          <span>{props.copy.chat.history.label}</span><ChevronDown aria-hidden="true"/>
        </button>
        <StatusDisclosure open={historyOpen()}><StatusHistory {...props} close={collapse}/></StatusDisclosure>
      </section></Show>
      </div>
    </div></Show>
  </aside>;
}
