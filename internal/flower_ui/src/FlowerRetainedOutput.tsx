import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack, type Component } from 'solid-js';
import type { FlowerToolPreview, FlowerToolPreviewRequest } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerDiffGrid } from './FlowerDiffGrid';
import { historicalToolName } from './historicalToolName';
import { retainedEditDiff, type EditDiffCursor, type RetainedDiffFile } from './retainedEditDiff';

type Props = {
  request: FlowerToolPreviewRequest;
  load: (input: FlowerToolPreviewRequest) => Promise<FlowerToolPreview>;
  active: boolean;
  copy: FlowerSurfaceCopy['chat'];
  terminalBytes?: number;
  prefixBytes?: number;
  retention?: { retained_bytes: number; reason?: string };
};

function temporaryReadFailure(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const status = 'status' in error ? error.status : undefined;
  return error instanceof TypeError || [408, 429, 502, 503, 504].some(value => value === status)
    || 'failureKind' in error && error.failureKind === 'transport_unknown';
}

const OutputReader: Component<Props> = props => {
  const words = () => props.copy.toolActivity;
  const [description, setDescription] = createSignal<FlowerToolPreview>();
  const [page, setPage] = createSignal<NonNullable<FlowerToolPreview['output']> & { files?: RetainedDiffFile[] }>();
  const [busy, setBusy] = createSignal(false);
  const [firstOffset, setFirstOffset] = createSignal(0);
  const [failure, setFailure] = createSignal<'temporary' | 'unavailable'>();
  const [backOffsets, setBackOffsets] = createSignal<number[]>([]);
  const editCursors = new Map<number, EditDiffCursor>();
  const clearPage = () => {
    setPage(undefined);
    setBackOffsets([]);
    editCursors.clear();
  };
  let retry: (() => void) | undefined;
  let current = true;
  onCleanup(() => { current = false; });
  createEffect(() => {
    if (!props.active || untrack(description)) return;
    let active = true;
    onCleanup(() => { active = false; });
    void props.load({ ...props.request, describe_output: true }).then(value => {
      if (active) setDescription(value);
    }, () => {});
  });
  const more = () => props.terminalBytes !== undefined
    ? Math.max(props.retention?.retained_bytes ?? 0, description()?.terminal_retained_bytes ?? 0) > props.terminalBytes
    : description()?.can_read_output === true;
  const partial = () => Boolean(page()?.reason || props.retention?.reason || description()?.output_unavailable);
  const hasRetainedText = () => (page()?.retained_bytes ?? props.retention?.retained_bytes ?? description()?.terminal_retained_bytes ?? 0) > 0;
  const read = async (offset: number, previous: number[]) => {
    if (!props.active || busy()) return;
    setBusy(true);
    setFailure(undefined);
    retry = undefined;
    try {
      const { output, tool_name } = await props.load({ ...props.request, retained_output: true, offset });
      if (!current) return;
      if (!output || output.offset !== offset || output.next_offset < offset || output.has_more && output.next_offset === offset) {
        clearPage(); setFailure('unavailable'); return;
      }
      const tool = historicalToolName(tool_name);
      if (tool === 'file_apply_patch' || tool === 'file_write') {
        const formatted = retainedEditDiff(output.text, tool, output.has_more, editCursors.get(offset));
        if (output.has_more) editCursors.set(output.next_offset, formatted.cursor);
        setPage({ ...output, text: '', files: formatted.files });
      } else setPage(output);
      setBackOffsets(previous);
    } catch (error) {
      if (!current) return;
      if (temporaryReadFailure(error)) {
        retry = () => { void read(offset, previous); };
        setFailure('temporary');
      } else {
        clearPage(); setFailure('unavailable');
      }
    } finally {
      if (current) setBusy(false);
    }
  };
  return <Show when={more() || partial() || page() || busy() || failure()}>
    <section class="flower-retained-output" data-from-start={firstOffset() === 0 || undefined} aria-label={props.copy.terminalOutputLabel}>
      <Show when={page()}>{value => <Show when={value().files} fallback={<pre class="flower-retained-page" tabindex="0">{value().text}</pre>}>{files =>
        <div class="flower-activity-file-diff-list">
          <For each={files()} fallback={<div class="flower-activity-file-diff-empty">{props.copy.toolActivityNoTextualDiff}</div>}>{file =>
            <section class="flower-activity-file-diff-file">
              <div class="flower-activity-file-toolbar">
                <Show when={file.name}>{name => <span class="flower-activity-file-path">{name()}</span>}</Show>
                <Show when={file.truncated}><span class="flower-activity-file-truncated">{props.copy.toolActivityDiffTruncated}</span></Show>
              </div>
              <FlowerDiffGrid lines={file.lines} emptyLabel={props.copy.toolActivityNoTextualDiff} />
            </section>
          }</For>
        </div>
      }</Show>}</Show>
      <div class="flower-output-actions" aria-live="polite">
        <Show when={failure() || busy()} fallback={<>
          <Show when={more() && !page()}><button type="button" disabled={!props.active} onClick={() => { setFirstOffset(props.prefixBytes ?? 0); void read(firstOffset(), []); }}>{words().savedOutput}</button></Show>
          <Show when={page() && (backOffsets().length || page()?.has_more)}><nav aria-label={props.copy.terminalOutputLabel}>
            <button type="button" disabled={!props.active || !backOffsets().length} onClick={() => void read(backOffsets().at(-1)!, backOffsets().slice(0, -1))}>{words().outputPrevious}</button>
            <button type="button" disabled={!props.active || !page()?.has_more} onClick={() => void read(page()!.next_offset, [...backOffsets(), page()!.offset])}>{words().outputNext}</button>
          </nav></Show>
          <Show when={page()}><button type="button" onClick={clearPage}>{words().outputCollapse}</button></Show>
          <Show when={partial()}><span>{hasRetainedText() ? words().outputIncomplete : words().outputUnavailable}</span></Show>
        </>}>
          <span>{busy() ? words().outputLoading : failure() === 'temporary' ? words().outputLoadFailed : words().outputUnavailable}</span>
          <Show when={!busy() && failure() === 'temporary'}><button type="button" disabled={!props.active} onClick={() => retry?.()}>{words().outputReload}</button></Show>
        </Show>
      </div>
    </section>
  </Show>;
};

export const FlowerRetainedOutput: Component<Props> = props => {
  const identity = createMemo(() => JSON.stringify([props.request.thread_id, props.request.turn_id, props.request.run_id, props.request.tool_call_id]));
  return <Show when={identity()} keyed>{_identity => <OutputReader {...props} />}</Show>;
};
