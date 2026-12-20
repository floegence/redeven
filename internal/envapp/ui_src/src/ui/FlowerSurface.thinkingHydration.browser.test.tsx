import '../index.css';
import './flower-feature.css';
import { page } from 'vitest/browser';
import { afterEach, expect, it, vi } from 'vitest';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { adapter, deferred, disposeRenderedSurface, renderSurfaceWithAdapter, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const text = 'Synthetic reasoning with retained context. '.repeat(45);
const thinking = (id: string): FlowerRuntimeCurrentItem => ({ id, kind: 'thinking', ordinal: 0, turn_id: 'turn', run_id: 'run',
  text: text.slice(0, 1024), body: { source_id: id, field: 'reasoning', bytes: text.length, preview_bytes: 1024 } });
const tool = (id: string): FlowerRuntimeCurrentItem => ({ id, kind: 'tool', ordinal: 0, turn_id: 'turn', run_id: 'run',
  activity_bodies: [{ entry_id: id, bytes: 10000, sha256: 'synthetic' }],
  activity: { item_id: id, tool_id: id, tool_name: 'terminal_exec', kind: 'tool', status: 'success', severity: 'quiet',
    needs_attention: false, requires_approval: false, presentation: { label: 'Inspect ' + id, renderer: 'terminal', payload: { command: 'inspect ' + id } } } });
const frames = async (count = 3) => { for (let i = 0; i < count; i++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); };
afterEach(() => vi.restoreAllMocks());

async function mount(items: FlowerRuntimeCurrentItem[], live = false) {
  await page.viewport(1280, 900);
  let current: FlowerRuntimeCurrentView = { thread_id: 'thinking-hydration', view_version: 1, turn_id: 'turn', run_id: 'run',
    activity: live ? 'active' : 'idle', ...(live ? { run_progress: { phase: 'streaming' as const } } : { last_outcome: 'completed' as const }), turns: [], interactions: [], queue: [],
    items: [...items, { id: 'answer', kind: 'assistant' as const, ordinal: 0, turn_id: 'turn', run_id: 'run', text: 'Completed answer.' }]
      .map((item, index) => ({ ...item, ordinal: index + 1, canonical_ordinal: index + 1,
        ...(live && item.kind === 'thinking' ? { live: true, body: { ...item.body!, run_id: 'run' } } : {}) })),
    window: { first_item_id: items[0].id, last_item_id: 'answer', has_before: false, has_after: false } };
  const seed = thread({ thread_id: current.thread_id, title: 'Thinking hydration', messages: [] });
  const result = () => ({ thread: applyFlowerRuntimeCurrentView(seed, current), current });
  const read = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (_tid, input, signal) => {
    signal.throwIfAborted();
    return { ...input, thread_id: current.thread_id, bytes: text.length, text: text.slice(input.offset_bytes, input.through_bytes) };
  });
  const itemRead = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryItem']>>(async () => { throw new Error('No hidden tool or full item read is expected'); });
  const values: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  const root = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [seed]),
    loadThread: vi.fn(async () => result()), loadHistory: vi.fn(async () => result()), loadHistoryItem: itemRead, loadHistoryBody: read,
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [seed] };
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) { const next = values.shift(); if (next) yield next; else await new Promise<void>(resolve => { wake = resolve; }); } }
      finally { signal.removeEventListener('abort', abort); }
    } });
  root.style.height = '780px';
  await waitFor(() => Boolean(root.querySelector('[data-thread-id="thinking-hydration"] button')));
  root.querySelector<HTMLButtonElement>('[data-thread-id="thinking-hydration"] button')!.click();
  await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle')));
  await waitFor(() => root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  await frames();
  const header = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  const openGroup = async () => {
    if (header.getAttribute('aria-expanded') === 'false') header.click();
    await waitFor(() => header.closest('.flower-tool-sequence-node')?.getAttribute('data-state') === 'open');
    await frames();
  };
  return { root, header, openGroup, read, itemRead, seal() {
    current = { ...current, view_version: current.view_version + 1, activity: 'idle', last_outcome: 'completed', run_progress: undefined,
      items: current.items?.map(item => ({ ...item, live: false })) };
    values.push({ schema_version: 3, kind: 'thread.batch', thread_id: current.thread_id, current }); wake?.();
  } };
}

it.each(['leading', 'middle', 'last'] as const)('keeps %s reasoning out of expanded groups and the history read queue', async position => {
  const items = [tool('tool-a'), tool('tool-b')];
  items.splice(position === 'leading' ? 0 : position === 'middle' ? 1 : 2, 0, thinking('reasoning'));
  const { root, header, openGroup, read, itemRead } = await mount(items);
  read.mockRejectedValue({ status: 403 });
  for (let visit = 0; visit < 2; visit++) {
    await openGroup();
    expect(root.querySelector('.flower-activity-inline-button')).not.toBeNull();
    expect(root.querySelector('[data-flower-thinking-id], .flower-thinking-toggle, .flower-chat-notices [role="alert"]')).toBeNull();
    expect(root.textContent).not.toContain('Synthetic reasoning');
    expect(root.textContent).toContain('Completed answer.');
    header.click(); await frames(15);
  }
  expect(read).not.toHaveBeenCalled();
  expect(itemRead).not.toHaveBeenCalled();
});

const inspectable = (bytes: number): FlowerRuntimeCurrentItem => ({ ...thinking('sealed'), text: undefined, body: undefined, thinking_detail_bytes: bytes });

it('cancels a thinking read on close or group folding and ignores a late result after reopening', async () => {
  const { root, openGroup, header, read, itemRead } = await mount([tool('first'), inspectable(text.length), tool('last')]);
  await openGroup();
  const button = () => root.querySelector<HTMLButtonElement>('.flower-thinking-toggle')!;
  const pending = deferred<void>();
  read.mockImplementationOnce(async (thread_id, request) => {
    await pending.promise;
    return { ...request, thread_id, bytes: request.through_bytes, text: 'X'.repeat(text.length) };
  });
  expect(read).not.toHaveBeenCalled();
  button().click();
  await waitFor(() => read.mock.calls.length === 1);
  button().click();
  expect(read.mock.calls[0][2].aborted).toBe(true);
  button().click();
  await expect.poll(() => root.querySelector('.flower-thinking-content')?.textContent).toBe(text);
  pending.resolve(); await frames();
  expect(root.innerHTML).not.toContain('XXXXXXXX');
  button().click();
  const late = deferred<void>();
  read.mockImplementationOnce(async (thread_id, request) => {
    await late.promise;
    return { ...request, thread_id, bytes: request.through_bytes, text };
  });
  button().click();
  await waitFor(() => read.mock.calls.length === 3);
  header.click();
  await waitFor(() => read.mock.calls[2][2].aborted);
  late.resolve();
  await openGroup();
  expect(button().getAttribute('aria-expanded')).toBe('false');
  expect(root.textContent).not.toContain(text);
  expect(itemRead).not.toHaveBeenCalled();
});

it('revalidates a reversed close and clears its mounted text on denial', async () => {
  const { root, openGroup, read } = await mount([tool('first'), inspectable(text.length), tool('last')]);
  await openGroup();
  const button = root.querySelector<HTMLButtonElement>('.flower-thinking-toggle')!;
  button.click();
  await waitFor(() => root.querySelector('.flower-thinking-content')?.textContent === text);
  await waitFor(() => !!root.querySelector('.flower-thinking-viewport[data-state="open"]'));
  const panel = root.querySelector<HTMLElement>('.flower-thinking-content')!;
  panel.focus();
  read.mockRejectedValueOnce({ status: 403 });
  button.click();
  expect(document.activeElement).toBe(button);
  button.click();
  await waitFor(() => !!root.querySelector('.flower-thinking-content [role="alert"]'));
  expect(read).toHaveBeenCalledTimes(2);
  expect(root.textContent).not.toContain(text);
});

it('rejects mismatched thinking chunks and retries locally from UTF-8 byte zero', async () => {
  const { root, openGroup, read, itemRead } = await mount([tool('first'), inspectable(7), tool('last')]);
  await openGroup();
  read.mockImplementation(async (thread_id, request) => ({ ...request, thread_id, bytes: 7, text: request.offset_bytes ? '🌍' : '读' }))
    .mockImplementationOnce(async (thread_id, request) => ({ ...request, thread_id, bytes: 7, source_id: 'other', text: 'EXPOSED' }));
  const button = root.querySelector<HTMLButtonElement>('.flower-thinking-toggle')!;
  button.click();
  await waitFor(() => !!root.querySelector('.flower-thinking-record [role="alert"] button'));
  expect(root.innerHTML).not.toContain('EXPOSED');
  root.querySelector<HTMLButtonElement>('.flower-thinking-record [role="alert"] button')!.click();
  await expect.poll(() => root.querySelector('.flower-thinking-content')?.textContent).toBe('读🌍');
  expect(read.mock.calls.map(([, request]) => request.offset_bytes)).toEqual([0, 0, 3]);
  expect(document.activeElement).toBe(button);
  expect(itemRead).not.toHaveBeenCalled();
});

it('keeps long unopened tool sequences and collapsed thinking free of body reads and thinking visibility observers', async () => {
  const observe = vi.spyOn(IntersectionObserver.prototype, 'observe');
  const items = Array.from({ length: 120 }, (_, index) => index % 10 === 9 ? { ...inspectable(text.length), id: 'reasoning-' + index } : tool('tool-' + index));
  const { root, header, openGroup, read, itemRead } = await mount(items);
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(root.querySelector('.flower-thinking-disclosure, .flower-activity-inline-button')).toBeNull();
  await frames(12);
  expect(read).not.toHaveBeenCalled(); expect(itemRead).not.toHaveBeenCalled();
  await openGroup();
  const scroll = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  scroll.scrollTop = 0; scroll.dispatchEvent(new Event('scroll')); await frames();
  scroll.scrollTop = scroll.scrollHeight; scroll.dispatchEvent(new Event('scroll')); await frames();
  expect(read).not.toHaveBeenCalled(); expect(itemRead).not.toHaveBeenCalled();
  expect(observe.mock.calls.filter(([element]) => element.matches('.flower-history-message, .flower-thinking-disclosure'))).toHaveLength(0);
  header.click(); await frames(12);
  expect(read).not.toHaveBeenCalled(); expect(itemRead).not.toHaveBeenCalled();
});

it('keeps hidden reasoning out of live and completed body reads across folding and disposal', async () => {
  const observe = vi.spyOn(IntersectionObserver.prototype, 'observe');
  const { root, header, openGroup, read, itemRead, seal } = await mount([tool('first'), thinking('reasoning'), tool('last')], true);
  await openGroup();
  expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
  seal(); await frames(12);
  expect(root.textContent).toContain('Completed answer.');
  expect(root.textContent).not.toContain('Synthetic reasoning');
  expect(root.querySelector('[data-flower-thinking-id], .flower-chat-notices [role="alert"]')).toBeNull();
  if (header.getAttribute('aria-expanded') === 'true') header.click();
  await frames(12);
  disposeRenderedSurface(root); await frames();
  expect(observe.mock.calls.filter(([element]) => element.matches('[data-flower-thinking-id], .flower-thinking-disclosure'))).toHaveLength(0);
  expect(read).not.toHaveBeenCalled();
  expect(itemRead).not.toHaveBeenCalled();
});
