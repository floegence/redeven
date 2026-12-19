import { batch, createRoot, createSignal } from 'solid-js';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { createFlowerReadingSession } from './flowerReadingSession';
import { createFlowerReadingTail } from './flowerReadingTail';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import { createFlowerScrollTailController } from './flowerScrollTail';
import { readingRoot, type FlowerReadingTransport, type ReadingKey, type ReadingPage } from './flowerReadingDocument';

const processKey = { kind: 'process', id: 'turn' } as const;
const execution = { turn_id: 'turn', run_id: 'run' };
const row = { ...execution, created_at: '2026-12-14T00:00:00Z' };

afterEach(() => vi.useRealTimers());

async function reader() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const [thread, select] = createSignal('thread');
  let leaf = 'running';
  const page = (parent: ReadingKey, generation = 1): ReadingPage => ({
    thread_id: thread(), leaf_id: leaf, generation, parent,
    nodes: [{ ...row, revision: leaf === 'running' ? 1 : 2, ...(parent.kind === '' ? { key: processKey } : {
      key: { kind: 'item', id: 'tool' }, tool: { name: 'inspect', status: leaf === 'running' ? 'running' : 'success' },
    }) }],
  });
  const read = vi.fn<FlowerReadingTransport['page']>(async (_id, request) => page(request.parent));
  const transport = { page: read, locate: vi.fn(), details: vi.fn() };
  const session = createRoot(dispose => {
    const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame, cancelAnimationFrame });
    onTestFinished(() => { dispose(); scroll.dispose(); });
    return createFlowerReadingSession(thread, () => transport, scroll, () => 'runtime', () => execution);
  });
  const publish = (value: string, generation?: number) => {
    leaf = value;
    session.publish({ threadID: thread(), leaf, opening: generation ? {
      thread_id: thread(), ...execution, activity: 'active', view_version: generation, items: [],
      window: { has_before: false, has_after: false, leaf_id: leaf, reading_generation: generation, reading_page: page(readingRoot, generation) },
    } : undefined }, true);
  };
  publish(leaf, 1);
  const document = session.current()!.document;
  await document.open(readingRoot, processKey);
  read.mockClear();
  const displayed = () => [document.leaf(), document.rows(readingRoot)[0]?.revision, document.rows(processKey)[0]?.tool?.status];
  return { read, publish, select, session, displayed, document };
}

it.each(['withdrawal', 'opening', 'generation', 'selection'])('bounds the last visible draft by its authorized %s', async boundary => {
  const { session, publish, select, read } = await reader();
  const entry: FlowerTimelineEntry = { type: 'message', key: 'draft', message: { ...execution, id: 'draft', thread_id: 'thread',
    role: 'assistant', live: true, status: 'streaming', content: 'Visible', created_at_ms: 1 },
    blocks: [{ type: 'content', key: 'body', block_index: 0, block_type: 'markdown', content: 'Visible' }] };
  const [entries, update] = createSignal<FlowerTimelineEntry[]>([entry]);
  const tail = createRoot(dispose => {
    onTestFinished(dispose);
    return createFlowerReadingTail(session, () => ({ current_execution: { ...execution, status: 'running' } }), entries);
  });
  expect(tail()).toEqual([entry]);
  batch(() => {
    session.publish({ threadID: 'thread', leaf: 'running', changed: boundary !== 'withdrawal' }, true);
    update([]);
  });
  if (boundary !== 'withdrawal') {
    publish('running');
    expect(tail()).toEqual([entry]);
    if (boundary === 'selection') select('other');
    else publish('running', boundary === 'generation' ? 2 : 1);
  }
  expect(tail()).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});

it.each(['withdrawn', 'canceled', 'failed', 'read_only', 'retry', 'turn', 'run', 'selection', 'generation'] as const)(
  'never restores an outgoing draft after %s', async boundary => {
    const { session, publish, select } = await reader();
    const entry: FlowerTimelineEntry = { type: 'message', key: 'draft', message: { ...execution, id: 'draft', thread_id: 'thread',
      role: 'assistant', live: true, status: 'streaming', content: 'Visible', created_at_ms: 1,
      draft_disposition: boundary === 'withdrawn' ? 'withdrawn' : 'published' },
      blocks: [{ type: 'content', key: 'body', block_index: 0, block_type: 'markdown', content: 'Visible' }] };
    const [entries, update] = createSignal<FlowerTimelineEntry[]>([entry]);
    const [retired, retire] = createSignal(false);
    const tail = createRoot(dispose => {
      onTestFinished(dispose);
      return createFlowerReadingTail(session, () => ({
        current_execution: {
          turn_id: retired() && boundary === 'turn' ? 'another' : execution.turn_id,
          run_id: retired() && boundary === 'run' ? 'another' : execution.run_id,
          status: retired() && (boundary === 'canceled' || boundary === 'failed' || boundary === 'read_only') ? boundary : 'running',
        },
        run_progress: retired() && boundary === 'retry' ? { ...execution, phase: 'retrying',
          retry: { retry: 1, max_retries: 2, next_attempt_at: row.created_at, reason: 'retry', replaced_attempt_epoch: 1 } } : undefined,
      }), entries);
    });
    expect(tail()).toEqual([entry]);
    batch(() => {
      session.publish({ threadID: 'thread', leaf: 'running', changed: boundary === 'withdrawn' }, true);
      update([]);
    });
    expect(tail()).toEqual(boundary === 'withdrawn' ? [] : [entry]);
    if (boundary === 'selection') select('other');
    else if (boundary === 'generation') publish('running', 2);
    else retire(true);
    expect(tail()).toEqual([]);
    retire(false);
    select('thread');
    expect(tail()).toEqual([]);
  });

it('resamples the whole open document after a failed child read and coalesces intervening leaves', async () => {
  const { read, publish, displayed, session } = await reader();
  const load = read.getMockImplementation()!;
  read.mockImplementationOnce(load).mockRejectedValueOnce({ status: 503 }).mockRejectedValueOnce({ code: 'transport' });
  publish('committed');
  await vi.advanceTimersByTimeAsync(0);
  expect(displayed()).toEqual(['running', 1, 'running']);
  expect(read).toHaveBeenCalledTimes(2);
  for (let index = 0; index < 50; index++) publish('next-' + index);
  await vi.advanceTimersByTimeAsync(799);
  expect(displayed()).toEqual(['running', 1, 'running']);
  expect(session.failure()).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(displayed()).toEqual(['next-49', 2, 'success']);
  publish('next-49');
  await vi.advanceTimersByTimeAsync(60000);
  expect(read.mock.calls.map(([, request]) => request.parent.kind)).toEqual(['', 'process', '', '', 'process']);
});

it.each(['selection', 'generation'])('retires a pending retry on a new %s', async reason => {
  const { read, publish, select, session } = await reader();
  read.mockRejectedValueOnce({ status: 503 });
  publish('old');
  await vi.advanceTimersByTimeAsync(0);
  const signal = read.mock.calls[0][2];
  expect(signal.aborted).toBe(false);
  if (reason === 'selection') select('other');
  publish('replacement', 2);
  expect(signal.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(60000);
  expect(read).toHaveBeenCalledOnce();
  expect(session.current()!.document.leaf()).toBe('replacement');
  expect(session.failure()).toBeUndefined();
});

it('accepts a newer authorized opening while the previous page is being rejected', async () => {
  const { read, publish, session, displayed } = await reader();
  read.mockRejectedValueOnce({ status: 409, code: 'flower_reading_cursor_invalid' });
  publish('old');
  publish('fresh', 1);
  expect(read.mock.calls[0][2].aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(session.failure()).toBeUndefined();
  expect(displayed()).toEqual(['fresh', 2, 'success']);
});

it.each([
  { status: 409, code: 'flower_reading_cursor_invalid' },
  { status: 404, code: 'flower_reading_node_unavailable' },
].flatMap(error => ['before', 'after'].map(timing => ({ ...error, timing }))))('replaces an obsolete boundary with a newer delta arriving $timing $status', async ({ status, code, timing }) => {
  const { read, publish, session, displayed } = await reader();
  read.mockRejectedValueOnce({ status, code });
  publish('obsolete');
  if (timing === 'after') {
    await vi.advanceTimersByTimeAsync(10000);
    expect(read).toHaveBeenCalledOnce();
    expect(session.failure()).toMatchObject({ status, code });
  }
  publish('fresh');
  await vi.advanceTimersByTimeAsync(0);
  expect(session.failure()).toBeUndefined();
  expect(displayed()).toEqual(['fresh', 2, 'success']);
  expect(read).toHaveBeenCalledTimes(3);
});

it('keeps denied reads actionable without retrying on deltas or replacing the last complete page', async () => {
  const { read, publish, session, displayed } = await reader();
  const denied = Object.assign(new Error('Denied'), { status: 403 });
  read.mockRejectedValueOnce(denied);
  publish('committed');
  await vi.advanceTimersByTimeAsync(0);
  publish('later');
  await vi.advanceTimersByTimeAsync(60000);
  expect(read).toHaveBeenCalledOnce();
  expect(session.failure()).toBe(denied);
  expect(displayed()).toEqual(['running', 1, 'running']);
  await session.open();
  expect(displayed()).toEqual(['later', 2, 'success']);
  expect(session.failure()).toBeUndefined();
});

it('requires an authorized replacement after retirement and never polls the retired body', async () => {
  const { read, session, document: model, publish } = await reader();
  const source = { ...row, key: { kind: 'item', id: 'answer' } as const, revision: 3,
    item: { kind: 'assistant' as const, canonical_ordinal: 3, body: { field: 'content', source_id: 'answer', bytes: 6, preview_bytes: 0 } } };
  const page = (parent: ReadingKey, done: boolean): ReadingPage => ({ thread_id: 'thread', generation: 1, parent,
    leaf_id: done ? 'final' : 'process', nodes: parent.kind ? (done ? [] : [source]) : [{ ...row, key: processKey, revision: 3 },
      ...(done ? [{ ...source, revision: 4, item: { ...source.item, final: true } }] : [])] });
  read.mockImplementation(async (_id, request) => page(request.parent, false));
  publish('process');
  await vi.advanceTimersByTimeAsync(0);
  read.mockClear();
  const response = { thread_id: 'thread', item_id: 'answer', bytes: 0, field: '', text: '', offset_bytes: 0, through_bytes: 0,
    source_changed: true, reading_leaf: 'final' };
  const signal = new AbortController().signal;
  for (const invalid of [{ reading_leaf: '' }, { thread_id: 'other' }, { item_id: 'other' }, { text: 'data' }, { offset_bytes: 1 }, { reading_leaf: 'process' }]) {
    await expect(model.hydrateText(processKey, source, async () => ({ ...response, ...invalid }), signal)).rejects.toThrow();
  }
  expect(read).not.toHaveBeenCalled();
  const body = vi.fn(async () => response);
  expect(await model.hydrateText(processKey, source, body, signal)).toBe('source_changed');
  await vi.advanceTimersByTimeAsync(60000);
  expect(session.failure()).toBeInstanceOf(Error);
  expect(read).toHaveBeenCalledTimes(2);
  expect(body).toHaveBeenCalledOnce();
  read.mockImplementation(async (_id, request) => page(request.parent, true));
  await session.open();
  expect(session.failure()).toBeUndefined();
  expect(model.rows(readingRoot).at(-1)?.revision).toBe(4);
  expect(model.rows(processKey)).toEqual([]);
  publish('final');
  await vi.advanceTimersByTimeAsync(0);
  expect(read).toHaveBeenCalledTimes(4);
  expect(body).toHaveBeenCalledOnce();
});
