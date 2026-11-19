import { createEffect, createMemo, createResource, createSignal, on, onCleanup, Show, untrack, type Component } from 'solid-js';
import type { FlowerToolPreview, FlowerToolPreviewRequest } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { HistoryReadPending } from './FlowerHistoryLoading';

// One bounded page is retained. Opening Activity alone never fetches a source.
export const FlowerRetainedOutput: Component<{
  request: FlowerToolPreviewRequest;
  load: (input: FlowerToolPreviewRequest) => Promise<FlowerToolPreview>;
  active: boolean;
  copy: FlowerSurfaceCopy['chat'];
}> = (props) => {
  const [offset, setOffset] = createSignal<number>();
  const [previous, setPrevious] = createSignal<number[]>([]);
  const [saved, setSaved] = createSignal<FlowerToolPreview>();
  const identity = createMemo(() => JSON.stringify([props.request.thread_id, props.request.turn_id, props.request.run_id, props.request.tool_call_id]));
  let generation = 0;
  onCleanup(() => { generation += 1; });
  createEffect(on(identity, () => {
    generation += 1;
    setOffset(undefined);
    setPrevious([]);
    setSaved(undefined);
  }, { defer: true }));
  const words = () => props.copy.toolActivity;
  const [page, { refetch }] = createResource(offset, async value => {
    const attempt = ++generation;
    const key = untrack(identity);
    const request = { ...props.request, retained_output: true, offset: value };
    setSaved(undefined);
    const result = await props.load(request);
    if (attempt !== generation || key !== untrack(identity)) return undefined;
    if (result.output && (result.output.offset !== value || result.output.next_offset < value || result.output.has_more && result.output.next_offset <= value)) throw new Error('Retained output page identity changed.');
    setSaved(result);
    return result;
  });
  const next = () => {
    const output = saved()?.output;
    if (!props.active || page.loading || !output?.has_more) return;
    setPrevious(values => [...values, output.offset]);
    setOffset(output.next_offset);
  };
  const back = () => {
    if (!props.active || page.loading || !previous().length) return;
    const values = previous();
    setOffset(values[values.length - 1]);
    setPrevious(values.slice(0, -1));
  };
  return <section class="flower-retained-output" aria-label={words().savedOutput}>
    <Show when={offset() !== undefined} fallback={
      <button type="button" class="flower-activity-detail-expand" disabled={!props.active} onClick={() => { if (props.active) setOffset(0); }}>{words().savedOutput}</button>
    }>
      <Show when={page.loading && props.active}><HistoryReadPending><p role="status" class="flower-activity-detail-notice">{words().previewLoading}</p></HistoryReadPending></Show>
      <Show when={page.error}><p role="status" class="flower-activity-detail-notice">{words().previewFailed}</p>
        <button type="button" class="flower-activity-detail-expand" disabled={!props.active || page.loading} onClick={() => { void refetch(); }}>{words().previewRetry}</button>
      </Show>
      <Show when={saved()}>{result => <>
        <pre style={{ 'white-space': 'pre-wrap', 'overflow-wrap': 'anywhere', 'max-height': '24rem', overflow: 'auto' }}>{result().output?.text ?? result().rows.map(row => row.content ?? '').join('\n')}</pre>
        <Show when={result().output}>{output => <p class="flower-activity-detail-notice">
          {words().outputBytes.replace('{count}', String(output().retained_bytes))} · {output().complete ? words().outputComplete : words().outputIncomplete}
        </p>}</Show>
        <Show when={result().output_unavailable}><p class="flower-activity-detail-notice">{words().outputUnavailable}</p></Show>
        <Show when={result().output}><nav aria-label={words().savedOutput}>
          <button type="button" class="flower-activity-detail-expand" disabled={!props.active || page.loading || Boolean(page.error) || !previous().length} onClick={back}>{words().outputPrevious}</button>
          <button type="button" class="flower-activity-detail-expand" disabled={!props.active || page.loading || Boolean(page.error) || !result().output?.has_more} onClick={next}>{words().outputNext}</button>
        </nav></Show>
      </>}</Show>
    </Show>
  </section>;
};
