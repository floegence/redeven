import '../index.css';
import './flower-feature.css';
import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { FlowerReadingTransport, ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { readingActivityGroups } from '../../../../flower_ui/src/flowerReadingActivityGroups';
import type { FlowerRuntimeCurrentItem } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-06T09:00:00Z' };
const text = (id: string, value: string, ordinal: number): ReadingNode => ({ ...process, key: { kind: 'item', id }, item: { kind: 'assistant', text: value, canonical_ordinal: ordinal } });
const sequence = (id: string, calls: number, failures = 0): ReadingNode => ({ ...process, key: { kind: 'sequence', id }, tool_count: calls, failure_count: failures });
const tool = (id: string, status = 'success'): ReadingNode => ({ ...process, key: { kind: 'item', id }, tool: { name: 'terminal_exec', renderer: 'terminal', description: id, status } });
const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const thought: FlowerRuntimeCurrentItem = { id: 'thought', kind: 'thinking', live: true, turn_id: 'turn', run_id: 'run', ordinal: 2, text: 'First' };
const running = (description: string): FlowerRuntimeCurrentItem => ({ ...thought, kind: 'tool', id: 'call', ordinal: 1, activity: { item_id: 'call', tool_id: 'call', tool_name: 'terminal_exec', kind: 'tool', status: 'running', severity: 'quiet', needs_attention: false, requires_approval: false, attention_reasons: [], presentation: { renderer: 'terminal', description } } });

async function openTurn(children: Map<string, ReadingNode[]>) {
  const seed = thread({ thread_id: 'reading-sequence', messages: [] });
  let version = 1, leaf = 'initial', revision: number | undefined;
  let items: FlowerRuntimeCurrentItem[] = [];
  let hold: ReturnType<typeof deferred<void>> | undefined;
  const history = () => publishedTranscript(seed, [process], 0, { leaf, children, current: { activity: 'active', run_progress: { phase: 'streaming' }, turn_id: 'turn', run_id: 'run', view_version: version, items },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } } });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const stream = liveStream(await snapshot());
  stream.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const read = vi.fn<FlowerReadingTransport['page']>(async (...args) => {
    if (hold && args[1].parent.kind === 'process') await hold.promise;
    return history().reading.page(...args);
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: stream.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) revision = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: read } }, { focusThreadRequest: { request_id: 'select', thread_id: seed.thread_id } });
  root.style.height = '720px';
  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle')];
  await expect.poll(() => Boolean(revision && buttons().length)).toBe(true);
  return { root, buttons, read, hold: () => (hold = deferred<void>()), async publish(next: FlowerRuntimeCurrentItem[], nextLeaf = leaf) {
    version++; leaf = nextLeaf; items = next;
    const current = await snapshot();
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: revision });
    await paint();
  } };
}

it.each([390, 1200])('removes confirmed blank rows and preserves the stopped call and reading gaps at %i px', async width => {
  await page.viewport(width, 820);
  const parts = [sequence('a', 3), sequence('b', 4, 1), sequence('c', 1), sequence('d', 1), sequence('e', 3, 2)];
  const rows = [text('intro', 'Progress', 1), parts[0], text('space', ' ', 6), parts[1], text('empty', '', 14), tool('stopped', 'canceled'), parts[2], text('newline', '\n', 17), parts[3], text('tab', '\t', 20), parts[4], text('end', 'Next work', 26)];
  const members = parts.map((part): [string, ReadingNode[]] => [part.key.id, Array.from({ length: part.tool_count! }, (_, index) => tool(`${part.key.id}-${index}`, index < (part.failure_count ?? 0) ? 'error' : 'success'))]);
  members[0][1].splice(1, 0, text('inside', '\n', 3));
  const { root, buttons, read } = await openTurn(new Map([['turn', rows], ...members]));
  expect(buttons().map(button => button.innerText)).toEqual([expect.stringMatching(/7 tool calls.*1 failed/s), expect.stringMatching(/5 tool calls.*2 failed/s)]);
  const body = root.querySelector('.flower-reading-process-body')!;
  const bounds = [...body.children].map(row => row.getBoundingClientRect());
  expect(bounds).toHaveLength(5);
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  for (const [index, space] of [1, 0.625, 0.625, 1].entries()) expect(Math.abs(bounds[index + 1].top - bounds[index].bottom - rem * space)).toBeLessThanOrEqual(1);
  expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
  await userEvent.click(buttons()[0]);
  await expect.poll(() => [...body.querySelectorAll('.flower-tool-sequence-body [data-flower-reading-node]')].map(row => row.getAttribute('data-flower-reading-node'))).toEqual(['a-0', 'a-1', 'a-2', 'b-0', 'b-1', 'b-2', 'b-3'].map(id => JSON.stringify(['item', id])));
});

it.each([false, true])('keeps the same disclosure through a goal receipt, draft tool prefix (%s), thought and publication', async withTool => {
  const group = sequence('tools', 3), goal = tool('set-goal');
  const before: ReadingNode[] = [text('intro', 'Progress', 1), group, { ...goal, tool: { ...goal.tool!, facts: 8, name: 'goal_manage', goal: { operation: 'set', applied: true, version: 1 } } },
    { ...process, key: { kind: 'item', id: 'receipt' }, item: { kind: 'goal', source_tool_item_id: goal.key.id, canonical_ordinal: 7 } }];
  const prefix = withTool ? [running('Check output')] : [];
  const children = new Map([['turn', before], ['tools', [tool('start')]], ['next', [...(withTool ? [tool('call')] : []), { ...process, key: { kind: 'item' as const, id: 'thought' }, item: { kind: 'thinking' as const, text: 'First second', canonical_ordinal: 9 } }, tool('finish')]]]);
  const { root, buttons, read, publish, hold } = await openTurn(children);
  const header = buttons()[0];
  await expect.poll(() => root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing')).not.toBe('true');
  await userEvent.click(header);
  await expect.poll(() => root.querySelector('.flower-tool-sequence-body [data-flower-reading-node]')).toBeTruthy();
  await userEvent.click(header);
  await paint();
  expect(document.activeElement).toBe(header);
  const priorReads = read.mock.calls.length;
  const initialTop = header.getBoundingClientRect().top;
  let frames = 0;
  const violations: string[] = [];
  let checkPreview = false;
  const sample = () => {
    frames++;
    if (buttons().length !== 1 || buttons()[0] !== header) violations.push('header replaced');
    if (document.activeElement !== header) violations.push('focus lost');
    if (header.getAttribute('aria-expanded') !== 'false') violations.push('disclosure opened');
    if (Math.abs(header.getBoundingClientRect().top - initialTop) > 1) violations.push('geometry changed');
    if ([...root.querySelectorAll('.flower-thinking-toggle')].some(row => row.checkVisibility())) violations.push('separate thinking row');
    if (checkPreview && !header.querySelector('[data-flower-sequence-preview="thought"]')) violations.push('missing thought');
  };
  let frame = requestAnimationFrame(function tick() { sample(); frame = requestAnimationFrame(tick); });
  const gate = hold();
  try {
    await publish([...prefix, thought]);
    expect([...header.querySelectorAll<HTMLElement>('[data-flower-sequence-preview]')].map(row => row.dataset.flowerSequencePreview)).toEqual(withTool ? ['call', 'thought'] : ['thought']);
    checkPreview = true;
    await publish([...(withTool ? [running('Check updated output')] : []), { ...thought, text: 'First second' }]);
    if (withTool) expect(header.innerText).toContain('Check updated output');
    children.set('turn', [...before, sequence('next', withTool ? 2 : 1)]);
    await publish([], 'published');
    await paint();
    checkPreview = false; gate.resolve();
    await expect.poll(() => header.innerText).toContain(`${withTool ? 6 : 5} tool calls`);
    await paint();
    expect(frames).toBeGreaterThanOrEqual(4);
    expect(violations).toEqual([]);
    expect(read.mock.calls.slice(priorReads).some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
  } finally { gate.resolve(); cancelAnimationFrame(frame); }
  await userEvent.click(header);
  await expect.poll(() => root.querySelectorAll('.flower-tool-sequence-body [data-flower-reading-item="thought"]').length).toBe(1);
});

it('keeps an opened singleton disclosure and renders overlapping draft and published members once', async () => {
  const start = tool('start'), group = { ...sequence('start', 2), sequence_previews: [{ ...tool('call').tool!, item_id: 'call', started_at_unix_ms: 1_000, ended_at_unix_ms: 4_000 }] };
  const prefix = [sequence('older', 2), text('prose', 'Progress', 3)];
  const children = new Map([['turn', [...prefix, start]], ['start', [start, tool('call', 'running')]]]);
  const { root, buttons, publish } = await openTurn(children);
  const live = [running('Check output'), thought];
  await publish(live);
  const header = buttons()[1];
  await userEvent.click(header);
  const body = root.querySelector<HTMLElement>(`[id="${header.getAttribute('aria-controls')}"]`)!;
  const members = () => [...body.children].map(row => row.getAttribute('data-flower-reading-node') ?? row.getAttribute('data-flower-reading-draft'));
  await expect.poll(members).toEqual(['["item","start"]', 'call', 'thought']);
  children.set('turn', [...prefix, group]);
  await publish(live, 'tool-published');
  await expect.poll(members).toEqual(['["item","start"]', '["item","call"]', 'thought']);
  expect(buttons()[1]).toBe(header);
  expect(header.getAttribute('aria-expanded')).toBe('true');
  await userEvent.click(header);
  expect(header.getAttribute('aria-expanded')).toBe('false');
  await publish([]);
  await expect.poll(() => header.querySelector('.flower-activity-inline-duration')?.textContent).toContain('3');
});

it('requires a confirmed bridge within one execution and retains visible or uninspected boundaries', () => {
  const left = sequence('left', 2), right = sequence('right', 2), blank = text('blank', ' ', 4);
  const visible = text('prose', 'Progress', 4);
  const boundaries: ReadingNode[] = [visible, { ...blank, item: { ...blank.item!, final: true } },
    { ...blank, item: { ...blank.item!, deferred: { sha256: 'details', attachments: 1 } } },
    { ...blank, textRange: { start: 0, end: 1, extent: 20, parts: [{ start: 0, text: ' ' }] } },
    { ...blank, item: { ...blank.item!, kind: 'user' } }, { ...tool('approval'), tool: { name: 'terminal_exec', status: 'success', facts: 64 } },
    { ...process, key: { kind: 'compaction', id: 'compact' }, compaction: { phase: 'complete', status: 'compacted' } }];
  for (const boundary of boundaries) expect(readingActivityGroups([left, blank, boundary, blank, right])).toEqual([left, boundary, right]);
  const otherRun = { ...right, run_id: 'other' };
  expect(readingActivityGroups([left, blank, otherRun])).toEqual([left, otherRun]);
  expect(readingActivityGroups([blank, left, right])).toEqual([left, right]);
});
