import { Show, createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import { AlertTriangle, Copy } from '@floegence/floe-webapp-core/icons';
import { Button, Dialog, StableText } from '@floegence/floe-webapp-core/ui';
import type { FlowerSurfaceAdapter, FlowerTerminalProcessSnapshot, FlowerThreadError } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { writeTextToClipboard } from './clipboard';

export function FlowerTerminalExit(props: {
  threadID: string; runID: string; exit: NonNullable<FlowerThreadError['terminal_exits']>[number];
  read: FlowerSurfaceAdapter['readTerminalProcess']; copy: FlowerSurfaceCopy['chat'];
}) {
  const [offsets, setOffsets] = createSignal([0]);
  const [revision, setRevision] = createSignal(0);
  const [page, setPage] = createSignal<FlowerTerminalProcessSnapshot>();
  const [state, setState] = createSignal<'loading' | 'ready' | 'failed' | 'unavailable'>('loading');
  const words = () => props.copy.toolActivity;
  createEffect(() => {
    void revision();
    const after = offsets().at(-1)!;
    const processID = props.exit.process_id;
    setPage(undefined);
    if (!props.read) { setState('unavailable'); return; }
    const controller = new AbortController();
    setState('loading');
    void props.read({ thread_id: props.threadID, run_id: props.runID, process_id: processID, after_seq: after }, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      if (value.process_id !== processID || value.observation === 'source_thread' || value.output_availability === 'unavailable'
        || !Number.isSafeInteger(value.last_seq) || value.last_seq < after || (value.has_more && value.last_seq === after)) {
        setState('unavailable'); return;
      }
      setPage(value); setState('ready');
    }, () => { if (!controller.signal.aborted) setState('failed'); });
    onCleanup(() => controller.abort());
  });
  return <section class="flower-retained-output" aria-label={props.copy.terminalOutputLabel}>
    <strong>{props.copy.terminalExitCodeLabel(props.exit.exit_code)}</strong> <code>{props.exit.process_id}</code>
    <Show when={page()}>{value => <>
      <Show when={value().output} fallback={<span>{props.copy.terminalNoOutput}</span>}>{text => <pre class="flower-retained-page" tabindex="0">{text().replace(/\r\n?/g, '\n')}</pre>}</Show>
      <Show when={value().truncated || value().retention?.reason}><span>{words().outputIncomplete}</span></Show>
    </>}</Show>
    <div class="flower-output-actions" aria-live="polite">
      <Show when={state() === 'loading'}>{words().outputLoading}</Show>
      <Show when={state() === 'unavailable'}>{words().outputUnavailable}</Show>
      <Show when={state() === 'failed'}>{words().outputLoadFailed}<button type="button" onClick={() => setRevision(prior => prior + 1)}>{words().outputReload}</button></Show>
      <Show when={offsets().length > 1 || page()?.has_more}><nav aria-label={props.copy.terminalOutputLabel}>
        <button type="button" disabled={offsets().length < 2 || state() === 'loading'} onClick={() => setOffsets(prior => prior.slice(0, -1))}>{words().outputPrevious}</button>
        <button type="button" disabled={!page()?.has_more} onClick={() => setOffsets(prior => [...prior, page()!.last_seq])}>{words().outputNext}</button>
      </nav></Show>
    </div>
  </section>;
}

export function FlowerReplyOutcome(props: {
  label: string; detailsLabel: string; closeLabel: string; action?: JSX.Element;
  class?: string; current?: boolean; children?: (close: () => void) => JSX.Element;
}) {
  const [open, setOpen] = createSignal(false);
  return <div class={`flower-inline-failure flower-reply-outcome ${props.class ?? ''}`}>
    <div class="flower-error-actions">
      <span class="flower-failure-label" role={props.current ? 'status' : undefined}><AlertTriangle size={14} aria-hidden="true" />{props.label}</span>
      {props.action}
      <Show when={props.children}>{content => <>
        <button type="button" class="flower-turn-error-trigger" aria-haspopup="dialog" aria-expanded={open()} onClick={() => setOpen(true)}>{props.detailsLabel}</button>
        <Dialog open={open()} onOpenChange={setOpen} title={props.detailsLabel} closeLabel={props.closeLabel} presentation="dialog"
          class="flower-turn-error-dialog" contentClass="flower-turn-error-content">
          {open() && content()(() => setOpen(false))}
        </Dialog>
      </>}</Show>
    </div>
  </div>;
}

export function FlowerTurnError(props: {
  load: (signal: AbortSignal) => Promise<FlowerThreadError | null>;
  summary: (error: FlowerThreadError) => JSX.Element;
  evidence?: (error: FlowerThreadError) => JSX.Element;
  loadingLabel: string;
  failedLabel: string;
  retryLabel: string;
  copyLabel: string;
  copiedLabel: string;
  onCopyError: (error: unknown) => void;
}) {
  const [copied, setCopied] = createSignal(false);
  const [error, setError] = createSignal<FlowerThreadError>();
  const [failed, setFailed] = createSignal(false);
  const [revision, setRevision] = createSignal(0);
  createEffect(() => {
    void revision();
    const controller = new AbortController();
    setError(undefined); setFailed(false);
    void props.load(controller.signal).then(value => {
      if (controller.signal.aborted) return;
      if (value) setError(value); else setFailed(true);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    onCleanup(() => controller.abort());
  });
  const copyDetails = async () => {
    try {
      const value = error();
      if (!value) return;
      await writeTextToClipboard(value.detail || value.message);
      setCopied(true);
    } catch (error) { props.onCopyError(error); }
  };
  return <Show when={error()} fallback={<Show when={failed()} fallback={<p role="status">{props.loadingLabel}</p>}>
    <p role="alert">{props.failedLabel}</p><Button size="sm" variant="ghost" onClick={() => setRevision(value => value + 1)}>{props.retryLabel}</Button>
  </Show>}>{value => <>
    <div class="flower-turn-error-summary">{props.summary(value())}</div>
    {props.evidence?.(value())}
    <Show when={value().detail}><pre class="flower-turn-error-detail">{value().detail}</pre></Show>
    <Button size="sm" variant="ghost" icon={Copy} onClick={() => void copyDetails()}>
      <StableText reserve={[props.copiedLabel, props.copyLabel]}>{copied() ? props.copiedLabel : props.copyLabel}</StableText>
    </Button>
  </>}</Show>;
}
