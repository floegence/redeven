import { openReplyDetails, closeReplyDetails } from './flowerReplyOutcome.testHarness';
import '../index.css';
import './flower-feature.css';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { FlowerParentEvent, FlowerRuntimeCurrentView, FlowerRuntimeTurn, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { canonicalProcessFixture } from '../../../../flower_ui/src/flowerCanonicalProcess.testFixture';
import { readingIdentity, type ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { openPublishedProcess } from './FlowerSurface.publishedProcess.testFixture';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import { parentProcessEvents, parentProcessPage } from '../../../../flower_ui/src/flowerParentEventProcess.testFixture';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { createLocalizedFlowerSurfaceCopy, type FlowerSurfaceTranslator } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import type { FlowerSurfaceCopy } from '../../../../flower_ui/src/copy';
import { SUPPORTED_LOCALES } from './i18n/localeMeta';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import { adapter, liveBootstrap, openThreadStatus, readStatus, renderSurfaceWithAdapter, renderSurfaceWithAdapterProps, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it('shows the current tool heading on a folded published sequence until the turn settles', async () => {
  await page.viewport(850, 720);
  const seed = thread({ thread_id: 'working-tools', messages: [] });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T16:00:00Z' };
  const older: ReadingNode = { ...process, key: { kind: 'sequence', id: 'older' }, tool_count: 12 };
  let version = 1, settled = false;
  const heading = (id: number) => id === 3
    ? { item_id: 'tool-3', name: 'terminal_read', renderer: 'terminal', description: 'Check command output', status: 'running' }
    : id === 4 ? { item_id: 'tool-4', name: 'file_apply_patch', renderer: 'patch', status: 'running', edit: { display_name: 'App.tsx', line: 13322, files: 1, additions: 13, deletions: 22 } }
    : { item_id: `tool-${id}`, name: 'terminal_exec', renderer: 'terminal', description: `Inspect build ${id}`, status: 'running' };
  const group = (): ReadingNode => ({ ...process, key: { kind: 'sequence', id: 'current' }, tool_count: 320, sequence_previews: settled ? undefined : version === 2 ? [heading(2), heading(1)] : [heading(version)] });
  const example = (): ReadingNode => ({ ...process, key: { kind: 'item', id: `tool-${version}` }, tool: heading(version) });
  const standalone = (): ReadingNode => ({ ...process, key: { kind: 'item', id: `single-${version}` }, tool: { ...heading(version), description: `Verify result ${version}` } });
  const prose: ReadingNode = { ...process, key: { kind: 'item', id: 'report' }, item: { kind: 'assistant', text: 'Checking the result.', canonical_ordinal: 20 } };
  const history = () => publishedTranscript(seed, [process], 0, { leaf: `leaf-${version}`, current: { activity: settled ? 'idle' : 'active', view_version: version,
    turn_id: 'turn', run_id: 'run', ...(settled ? { last_outcome: 'completed' as const } : { run_progress: { phase: 'streaming' as const } }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, ...(settled && { outcome: 'completed' as const, ended_at: process.created_at }) } },
    children: new Map([['turn', [older, group(), prose, standalone()]], ['current', [example()]]]) });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const stream = liveStream(await snapshot());
  stream.envelope({ schema_version: 3, kind: 'ready', observer_id: 'tool-reader', baseline_complete: true, summaries: [seed] });
  let readingRevision: number | undefined;
  const read = vi.fn<NonNullable<FlowerSurfaceAdapter['reading']>['page']>((...args) => history().reading.page(...args));
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: stream.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) readingRevision = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: read } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '675px';
  const toggles = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle')];
  await expect.poll(() => toggles()[1]?.innerText).toContain('Inspect build 1');
  const [previous, current] = toggles();
  const titleFocus = (row: HTMLElement) => row.querySelector('.flower-activity-inline-title')?.getAnimations().find(animation => animation.id === 'flower-heading-focus');
  const single = () => root.querySelector<HTMLElement>(`[data-flower-reading-node="${CSS.escape(readingIdentity(standalone().key))}"]`)!;
  expect(titleFocus(current)).toBeUndefined();
  expect(titleFocus(single())).toBeUndefined();
  expect(previous.innerText).toContain('12');
  expect(current.innerText).not.toContain('320');
  expect(current.getAttribute('aria-expanded')).toBe('false');
  const publish = async () => { version++; const current = await snapshot(); stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: readingRevision }); };
  await publish();
  await expect.poll(() => current.innerText).toContain('Inspect build 2');
  const concurrent = [...current.querySelectorAll<HTMLElement>('[data-flower-sequence-preview]')];
  expect(concurrent.map(tool => tool.innerText.trim())).toEqual(['Run command: Inspect build 2', 'Run command: Inspect build 1']);
  expect(Math.abs(concurrent[0].getBoundingClientRect().top - concurrent[1].getBoundingClientRect().top)).toBeLessThanOrEqual(1);
  expect(titleFocus(concurrent[0])).toBeUndefined();
  expect(current.querySelector('.flower-tool-sequence-summary')?.getAnimations().some(animation => animation.id === 'flower-heading-focus')).toBe(true);
  expect(titleFocus(concurrent[1])).toBeUndefined();
  expect(titleFocus(single())).toBeDefined();
  expect(read.mock.calls.every(([, request]) => request.parent.kind !== 'sequence')).toBe(true);
  await userEvent.click(current);
  await expect.poll(() => current.innerText).toContain('320');
  await expect.poll(() => current.closest('.flower-tool-sequence-node')?.querySelector('.flower-activity-inline-button')?.textContent).toContain('Inspect build 2');
  await userEvent.click(current);
  expect(current.innerText).toContain('Inspect build 2');
  expect(titleFocus(current)).toBeUndefined();
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  await publish();
  await expect.poll(() => current.innerText).toContain('Check command output');
  expect(current.querySelectorAll('[data-flower-sequence-preview]')).toHaveLength(1);
  expect(titleFocus(current)).toBeUndefined();
  expect(titleFocus(single())).toBeUndefined();
  const childReads = read.mock.calls.filter(([, request]) => request.parent.kind === 'sequence').length;
  await publish();
  await expect.poll(() => current.innerText).toContain('App.tsx:13322');
  expect(current.innerText).toMatch(/\+13\s*\/\s*[−-]22/);
  expect(current.getAttribute('aria-expanded')).toBe('false');
  expect(read.mock.calls.filter(([, request]) => request.parent.kind === 'sequence')).toHaveLength(childReads);
  settled = true;
  await publish();
  await expect.poll(() => current.innerText).toContain('320');
  expect(current.innerText).not.toContain('Inspect build');
  expect(current.getAttribute('aria-expanded')).toBe('false');
});

it.each(['single', 'agent-goal'])('excludes reasoning from the process edge and the folded %s sequence heading', async shape => {
  const seed = thread({ thread_id: 'thinking-owner', messages: [] });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T16:00:00Z' };
  const thought = (id: string) => ({ id, ordinal: 1, turn_id: 'turn', run_id: 'run', kind: 'thinking' as const, live: true, text: `Thought ${id}`, created_at: process.created_at });
  const first: ReadingNode = { ...process, key: { kind: 'item', id: 'first' }, item: { kind: 'thinking', text: 'Thought first', canonical_ordinal: 1 } };
  const group: ReadingNode = { ...process, key: { kind: 'sequence', id: 'first' }, tool_count: 4 };
  const goal: ReadingNode = { ...process, key: { kind: 'item', id: 'goal-tool' }, tool: { name: 'goal_manage', status: 'success', facts: 8, goal: { operation: 'set', version: 1, applied: true } } };
  const receipt: ReadingNode = { ...process, key: { kind: 'item', id: 'goal-receipt' }, item: { kind: 'goal', source_tool_item_id: goal.key.id, canonical_ordinal: 5 } };
  const trailing: ReadingNode = { ...group, key: { kind: 'sequence', id: 'trailing' }, tool_count: 2 };
  const grouped = shape === 'single' ? [group] : [goal, group, receipt, trailing];
  const tools = (prefix: string, count: number): ReadingNode[] => Array.from({ length: count }, (_, index) => ({ ...process,
    key: { kind: 'item', id: `${prefix}-${index}` }, tool: { name: 'terminal_exec', status: 'success', description: `Inspect ${prefix} ${index}` } }));
  let stage = 0, revision: number | undefined;
  const history = () => publishedTranscript(seed, [process], 0, { leaf: `leaf-${Math.min(stage, 2)}`, current: { view_version: stage + 1, activity: 'active', turn_id: 'turn', run_id: 'run', run_progress: { phase: 'streaming' },
    items: stage === 0 ? [thought('first')] : stage >= 3 ? [thought('second')] : [] }, turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
    children: new Map([['turn', stage === 0 ? [] : stage === 1 ? [first] : grouped], ['first', [first, ...tools('first', 4)]], ['trailing', tools('trailing', 2)]]) });
  const current = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(await current());
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'thinking', baseline_complete: true, summaries: [seed] });
  const read = vi.fn<NonNullable<FlowerSurfaceAdapter['reading']>['page']>((...args) => history().reading.page(...args));
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) revision = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: read } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '720px';
  const publish = async () => { stage++; const snapshot = await current(); live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current: snapshot, window: snapshot.window, reading_revision: revision }); };
  const header = () => root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  const checkPrivate = () => {
    expect(root.querySelector('.flower-thinking-toggle, [data-flower-thinking-id]')).toBeNull();
    expect(root.querySelector('.flower-chat-transcript')!.textContent).not.toMatch(/Thought first|Thought second|Thinking|Thought process/);
  };
  const processReads = () => read.mock.calls.filter(([, request]) => request.parent.kind === 'process').length;
  await waitFor(() => Boolean(revision && processReads() && root.querySelector('[data-flower-progress-run-id="run"]')));
  const processRow = root.querySelector<HTMLElement>('[data-flower-turn-id="turn"]')!;
  expect(processRow.getBoundingClientRect().height).toBe(0);
  expect(header()).toBeNull();
  checkPrivate();
  await publish();
  await expect.poll(processReads).toBeGreaterThanOrEqual(2);
  checkPrivate();
  expect(header(), 'publishing reasoning alone must not create an empty disclosure').toBeNull();
  expect(processRow.getBoundingClientRect().height).toBe(0);
  await publish();
  await expect.poll(processReads).toBeGreaterThanOrEqual(3);
  await waitFor(() => !!header());
  expect(header().getAttribute('aria-expanded')).toBe('false');
  const initial = header().getBoundingClientRect().top;
  await publish();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  checkPrivate();
  expect(Math.abs(header().getBoundingClientRect().top - initial)).toBeLessThanOrEqual(1);
  expect(read.mock.calls.filter(([, request]) => request.parent.kind === 'sequence')).toHaveLength(0);
  await userEvent.click(header());
  await expect.poll(() => root.querySelectorAll('.flower-tool-sequence-body [data-flower-activity-status]').length).toBe(shape === 'single' ? 4 : 7);
  expect(root.querySelectorAll('.flower-thinking-record')).toHaveLength(1);
  checkPrivate();
});

it('keeps the reply paragraphs and table stationary as the active draft is published', async () => {
  await page.viewport(1200, 900);
  const seed = thread({ thread_id: 'weather', messages: [] });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T16:00:00Z' };
  const group: ReadingNode = { ...process, key: { kind: 'sequence', id: 'tools' }, tool_count: 2 };
  const text = '**Weather**\n\nFirst paragraph.\n\n| Date | Forecast |\n| --- | --- |\n| Friday | Sunny |\n\nSource.';
  const reply = { id: 'forecast', kind: 'assistant' as const, ordinal: 4, turn_id: 'turn', run_id: 'run', created_at: process.created_at, text };
  let published = false, subscription: number | undefined;
  const answer: ReadingNode = { ...process, key: { kind: 'item', id: reply.id }, item: { text, kind: 'assistant', canonical_ordinal: 4 } };
  const history = () => publishedTranscript(seed, [process], 0, { leaf: published ? 'published' : 'generating', current: { view_version: published ? 2 : 1, activity: 'active', turn_id: 'turn', run_id: 'run', run_progress: { phase: published ? 'finalizing' : 'streaming' },
    items: published ? [] : [{ ...reply, id: 'latest-thought', kind: 'thinking', ordinal: 3, text: 'Validate forecast.' }, { ...reply, live: true }] },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } }, children: new Map([['turn', published ? [group, answer] : [group]]]) });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(await snapshot());
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'weather', baseline_complete: true, summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistory: (id, request, signal) => { if (request.observer_id) subscription = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '850px';
  const positions = () => {
    const message = root.querySelector('[data-flower-message-id="forecast"] .flower-chat-md-content');
    return [message?.querySelector('strong'), [...message?.querySelectorAll('p') ?? []].find(paragraph => paragraph.textContent === 'First paragraph.'), message?.querySelector('table')].map(element => element?.getBoundingClientRect().top);
  };
  await expect.poll(() => positions().every(value => value !== undefined)).toBe(true);
  await expect.poll(() => root.querySelector('.flower-tool-sequence-toggle')?.textContent).toBe('2 tool calls');
  expect(root.textContent).not.toContain('Validate forecast.');
  const initial = positions(), frames = [initial];
  let sampling = true;
  const sample = () => { if (sampling) { frames.push(positions()); requestAnimationFrame(sample); } };
  requestAnimationFrame(sample);
  try {
    published = true;
    const current = await snapshot();
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: subscription });
    await waitFor(() => Boolean(root.querySelector('[data-flower-reading-item="forecast"] table')));
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(frames.every(frame => frame.every(value => value !== undefined))).toBe(true);
    expect(Math.max(...frames.flatMap(frame => frame.map((value, index) => Math.abs(value! - initial[index]!))))).toBeLessThanOrEqual(1);
  } finally { sampling = false; }
});

it('folds the agent goal and both adjacent sequences into one six-call disclosure', async () => {
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T16:00:00Z' };
  const tool = (id: string): ReadingNode => ({ ...process, key: { kind: 'item', id }, tool: { name: 'terminal_exec', status: 'success', description: id } });
  const goal: ReadingNode = { ...tool('goal-item'), tool: { name: 'goal_manage', status: 'success', facts: 8, goal: { operation: 'set', version: 0, applied: true } } };
  const sequence = (id: string, count: number): ReadingNode => ({ ...process, key: { kind: 'sequence', id }, tool_count: count });
  const first = sequence('first', 3), second = sequence('second', 2);
  const receipt: ReadingNode = { ...process, key: { kind: 'item', id: 'receipt' }, item: { kind: 'goal', source_tool_item_id: 'goal-item', canonical_ordinal: 5, deferred: { sha256: 'goal', goal: true } } };
  const user: ReadingNode = { ...process, key: { kind: 'item', id: 'user-goal' }, item: { kind: 'goal', canonical_ordinal: 9, goal: { operation: 'set', actor: 'user', at: process.created_at, goal: { version: 2, status: 'active', actor: 'user', text: 'A user goal' } } } };
  const children = new Map([[readingIdentity(process.key), [goal, first, receipt, second, user]], [readingIdentity(first.key), ['one', 'two', 'three'].map(tool)], [readingIdentity(second.key), ['four', 'five'].map(tool)]]);
  const { root } = await openPublishedProcess([process], children, { turn: turn() });
  await userEvent.click(root.querySelector<HTMLButtonElement>('[data-flower-turn-header] button')!);
  await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle')));
  const toggle = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  expect(root.querySelectorAll('.flower-tool-sequence-toggle')).toHaveLength(1);
  expect(toggle.innerText).toContain('6');
  expect(root.querySelector('.flower-goal-history')?.textContent).toContain('A user goal');
  expect(root.querySelector('[data-flower-activity-item-id="goal-item"]')).toBeNull();
  await userEvent.click(toggle);
  await expect.poll(() => root.querySelectorAll('.flower-tool-sequence-body .flower-activity-inline-row').length).toBe(6);
  expect(root.querySelector('.flower-tool-sequence-body [data-flower-activity-item-id="goal-item"]')?.textContent).toContain('Agent set a goal');
  expect(root.querySelectorAll('.flower-goal-history')).toHaveLength(1);
  await userEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

it('shows a published single call with its receipt directly, including after reopening at 320px', async () => {
  await page.viewport(320, 760);
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T16:00:00Z', tool_count: 1 };
  const sequence: ReadingNode = { ...process, key: { kind: 'sequence', id: 'first' } };
  const text: ReadingNode = { ...process, key: { kind: 'item', id: 'prose' }, item: { kind: 'assistant', text: 'Checking files.', canonical_ordinal: 1 } };
  const content = 'Reading files. ' + 'x'.repeat(260);
  const read = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (thread_id, request) => ({
    ...request, thread_id, text: content, bytes: content.length,
  }));
  const first: ReadingNode = { ...process, revision: 3, key: { kind: 'item', id: 'first' }, item: { kind: 'thinking', canonical_ordinal: 2, thinking_detail_bytes: content.length,
    output_started_at: process.created_at, output_ended_at: '2026-11-29T16:01:59.999Z', text: 'Private historical reasoning' } };
  const call: ReadingNode = { ...process, key: { kind: 'item', id: 'call' }, tool: { name: 'terminal_exec', status: 'success', description: 'List files' } };
  const { root, requests } = await openPublishedProcess([process], new Map([[readingIdentity(process.key), [text, sequence]],
    [readingIdentity(sequence.key), [first, call]]]), { turn: turn() }, undefined, read);
  const toggle = root.querySelector<HTMLButtonElement>('[data-flower-turn-header] button')!;
  expect(requests).toHaveLength(0);
  for (let i = 0; i < 2; i++) {
    await userEvent.click(toggle);
    await expect.poll(() => root.querySelector('.flower-thinking-record time')?.textContent).toContain('2 minutes');
    expect(root.querySelectorAll('.flower-thinking-record')).toHaveLength(1);
    expect(root.querySelectorAll('[data-flower-activity-status]')).toHaveLength(1);
    expect(root.querySelector('.flower-tool-sequence-toggle')).toBeNull();
    expect(root.innerHTML).not.toContain('Private historical reasoning');
    const thought = root.querySelector<HTMLButtonElement>('.flower-thinking-record button')!;
    expect(thought.getAttribute('aria-expanded')).toBe('false');
    expect(read).toHaveBeenCalledTimes(i);
    await userEvent.click(thought);
    await expect.poll(() => root.querySelector('.flower-thinking-content')?.textContent).toBe(content);
    expect(read.mock.calls.at(-1)?.slice(0, 2)).toMatchObject(['published', { item_id: 'first', field: 'reasoning',
      reading: { parent: sequence.key, generation: 1, revision: 3 } }]);
    expect(root.innerHTML).not.toContain('Private historical reasoning');
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth + 1);
    await userEvent.click(toggle);
    await expect.poll(() => root.querySelector('.flower-thinking-record')).toBeNull();
  }
});

it('retains the five weather tools and their failures with two private sources represented by labels only', async () => {
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T16:00:00Z' };
  const group: ReadingNode = { ...process, key: { kind: 'sequence', id: 'fetch-1' }, tool_count: 5, failure_count: 2 };
  const tool = (id: string, name: string, status: string): ReadingNode => ({ ...process, key: { kind: 'item', id }, tool: { name, renderer: name, status } });
  const thought = (id: string, ordinal: number): ReadingNode => ({ ...process, key: { kind: 'item', id }, item: { kind: 'thinking', text: id, canonical_ordinal: ordinal } });
  const rows = [...['error', 'success', 'error', 'success'].map((status, index) => tool(`fetch-${index + 1}`, 'web_fetch', status)), thought('first', 6), tool('search', 'web_search', 'success'), thought('last', 8)];
  const { root, requests } = await openPublishedProcess([{ ...process, tool_count: 5, failure_count: 2 }], new Map([[readingIdentity(process.key), [group]], [readingIdentity(group.key), rows]]), { turn: turn() });
  const toggle = () => root.querySelector<HTMLButtonElement>('[data-flower-turn-header] button')!;
  await expect.poll(() => toggle()?.getAttribute('aria-expanded')).toBe('false');
  expect(toggle().innerText).toMatch(/5 tool calls/i);
  expect(toggle().innerText).toMatch(/2 failed/i);
  expect(requests.some(request => request.parent.kind === 'sequence')).toBe(false);
  expect(root.querySelectorAll('.flower-thinking-toggle')).toHaveLength(0);
  await userEvent.click(toggle());
  await expect.poll(() => root.querySelectorAll('.flower-tool-sequence-body [data-flower-activity-status]').length).toBe(5);
  const records = [...root.querySelectorAll('.flower-thinking-record')];
  expect(records.map(node => node.textContent)).toEqual(['Thought', 'Thought']);
  const search = root.querySelector('[data-flower-activity-item-id="search"]')!;
  expect(records[0].compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(records[1].compareDocumentPosition(search) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  expect(toggle().innerText).toMatch(/5 tool calls/i);
  expect(toggle().innerText).toMatch(/2 failed/i);
  expect(root.querySelectorAll('.flower-tool-sequence-body .flower-thinking-toggle')).toHaveLength(0);
  expect([...root.querySelectorAll<HTMLElement>('.flower-tool-sequence-body [data-flower-activity-item-id]')].map(row => row.dataset.flowerActivityItemId))
    .toEqual(['fetch-1', 'fetch-2', 'fetch-3', 'fetch-4', 'search']);
  expect(root.querySelector('.flower-tool-sequence-body')?.textContent).not.toContain('Outcome unknown');
  await userEvent.click(toggle());
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
});

it('separates single and grouped tools from surrounding prose with quiet titles', async () => {
  const base: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T16:00:00Z' };
  const prose = (id: string): ReadingNode => ({ ...base, key: { kind: 'item', id }, item: { kind: 'assistant', text: id, canonical_ordinal: 1 } });
  const single: ReadingNode = { ...base, key: { kind: 'item', id: 'tool' }, tool: { name: 'terminal_exec', renderer: 'terminal', description: 'Inspect build', status: 'success' } };
  const group: ReadingNode = { ...base, key: { kind: 'sequence', id: 'tools' }, tool_count: 99 };
  const rows = [prose('before'), single, prose('middle'), group, prose('after')];
  const { root } = await openPublishedProcess([base], new Map([[readingIdentity(base.key), rows]]), { turn: turn() });
  root.querySelector<HTMLButtonElement>('[data-flower-turn-header] button')!.click();
  await waitFor(() => !!root.querySelector('.flower-tool-sequence-toggle'));
  const boxes = rows.map(row => root.querySelector<HTMLElement>(`[data-flower-reading-node="${CSS.escape(readingIdentity(row.key))}"]`)!);
  for (let index = 1; index < boxes.length; index++) expect(boxes[index].getBoundingClientRect().top - boxes[index - 1].getBoundingClientRect().bottom).toBeGreaterThanOrEqual(8);
  const muted = document.createElement('span'); muted.style.color = 'var(--muted-foreground)'; boxes[0].append(muted);
  const quiet = document.createElement('span'); quiet.style.color = 'var(--flower-activity-tool-row-quiet)'; boxes[0].append(quiet);
  expect(getComputedStyle(quiet).color).not.toBe(getComputedStyle(muted).color);
  for (const selector of ['.flower-activity-inline-title', '.flower-tool-sequence-label']) expect(getComputedStyle(root.querySelector(selector)!).color).toBe(getComputedStyle(quiet).color);
});

it.each([{ width: 1200, touch: false }, { width: 390, touch: true }])('spaces prose, tool groups and goal rows uniformly at $width px', async ({ width, touch }) => {
  await page.viewport(width, 840);
  await media.emulateTouchInput(touch);
  onTestFinished(() => media.emulateTouchInput(false));
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-08T16:00:00Z' };
  const intro: ReadingNode = { ...process, key: { kind: 'item', id: 'intro' }, item: { kind: 'assistant', canonical_ordinal: 1, text: 'Checking the results.' } };
  const group: ReadingNode = { ...process, key: { kind: 'sequence', id: 'tools' }, tool_count: 2 };
  const review: ReadingNode = { ...process, key: { kind: 'item', id: 'review' }, tool: { name: 'goal_manage', status: 'success', facts: 8, goal: { operation: 'review', outcome: 'completed', applied: true, version: 2 } } };
  const receipt: ReadingNode = { ...process, key: { kind: 'item', id: 'done' }, item: { kind: 'goal', canonical_ordinal: 5, goal: { operation: 'completed', actor: 'model', at: process.created_at, goal: { version: 2, status: 'completed', actor: 'model', text: 'Verify the results' } } } };
  const final: ReadingNode = { ...process, key: { kind: 'item', id: 'final' }, item: { kind: 'assistant', canonical_ordinal: 6, final: true, text: 'All checks passed.' } };
  const members: ReadingNode[] = ['one', 'two'].map(id => ({ ...process, key: { kind: 'item', id }, tool: { name: 'terminal_exec', status: 'success' } }));
  const children = new Map([[readingIdentity(process.key), [intro, group, review, receipt]], [readingIdentity(group.key), members]]);
  const { root } = await openPublishedProcess([process, final], children, { turn: turn() });
  root.style.height = '780px';
  const header = root.querySelector<HTMLButtonElement>('[data-flower-turn-header] button')!;
  header.click();
  await expect.poll(() => root.ownerDocument.getElementById(header.getAttribute('aria-controls')!)?.style.height).toBe('auto');
  const blocks = ['[data-flower-reading-item="intro"] p', '.flower-tool-sequence-node', '[data-flower-activity-item-id="review"] .flower-activity-inline-button', '.flower-goal-history', '[data-flower-reading-item="final"] p'];
  const gaps = () => {
    const boxes = blocks.map(selector => root.querySelector(selector)?.getBoundingClientRect());
    return boxes.slice(1).map((box, index) => box && boxes[index] && Math.round(box.top - boxes[index]!.bottom));
  };
  await expect.poll(gaps).toEqual([12, 12, 12, 12]);
  const toggle = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
  const goal = root.querySelector<HTMLElement>('.flower-goal-history summary')!;
  for (const control of [toggle, root.querySelector(blocks[2])!, goal]) expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(touch ? 44 : 32);
  toggle.click();
  await expect.poll(() => root.querySelector('[data-flower-activity-item-id="two"]')?.checkVisibility()).toBe(true);
  goal.click();
  await expect.poll(gaps).toEqual([12, 12, 12, 12]);
  goal.click();
  toggle.click();
  await expect.poll(gaps).toEqual([12, 12, 12, 12]);
});

it('shows the frozen request range and threshold when reopening a paged compaction', async () => {
  const legacy = { phase: 'complete', status: 'compacted', tokens_before: 149959, tokens_after_estimate: 33754 } as const;
  const row: ReadingNode = { key: { kind: 'compaction', id: 'compressed' }, revision: 1, created_at: '2026-12-06T18:40:52Z', compaction: {
    ...legacy, trigger: 'pre_request', reason: 'threshold', pressure: { compaction_needed: true, projected_input_tokens: 290948, threshold_tokens: 290430, context_window_tokens: 322700 }, after_pressure: { projected_input_tokens: 48408 },
  } };
  const older: ReadingNode = { ...row, key: { kind: 'compaction', id: 'older' }, compaction: legacy };
  const { root } = await openPublishedProcess([older, row], new Map(), {});
  const dividers = () => Array.from(root.querySelectorAll<HTMLElement>('.flower-compaction-divider-pill'));
  await expect.poll(() => dividers().map(divider => divider.textContent)).toEqual(['Context compacted', 'Context compacted: 290.9k -> 48.4k']);
  dividers()[1].focus();
  await expect.poll(() => document.querySelector('[role="tooltip"]')?.textContent).toContain('290.4k');
});

it('follows a growing turn past its first sibling page, protects selected text and resumes read receipts at Latest', async () => {
  await page.viewport(1280, 800);
  const baseTime = Date.parse('2026-11-29T16:00:00Z');
  const seed = thread({ thread_id: 'growing', messages: [], status: 'running', active_run_id: 'run', updated_at_ms: baseTime, read_status: readStatus(false, baseTime) });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: new Date(baseTime).toISOString() };
  const children: ReadingNode[] = [];
  const append = () => {
    const ordinal = children.length + 1;
    children.push({ ...process, key: { kind: 'item', id: `reply-${ordinal}` }, created_at: new Date(baseTime + ordinal).toISOString(),
      item: { kind: 'assistant', text: `Progress ${ordinal}.`, canonical_ordinal: ordinal } });
  };
  append();
  const history = () => publishedTranscript(seed, [process], 0, { leaf: `leaf-${children.length}`, current: { activity: 'active', view_version: children.length,
    turn_id: 'turn', run_id: 'run', run_progress: { phase: 'streaming' } }, turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } }, children: new Map([['turn', children]]) });
  const snapshot = () => history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000));
  const stream = liveStream((await snapshot()).current);
  stream.envelope({ schema_version: 3, kind: 'ready', observer_id: 'growing-reader', baseline_complete: true, summaries: [seed] });
  let revision: number | undefined;
  const read = vi.fn<FlowerSurfaceAdapter['markThreadRead']>(async (_id, receipt) => readStatus(false, receipt.activity_revision));
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: stream.connect, markThreadRead: read,
    loadHistory: (id, request, signal) => { if (request.observer_id) revision = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) } }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '620px';
  await waitFor(() => Boolean(root.querySelector('.flower-chat-transcript')));
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const publishSummary = () => {
    const activity = baseTime + children.length;
    stream.envelope({ schema_version: 3, kind: 'summary.batch', summaries: [{ ...seed,
      read_status: { is_unread: true, snapshot: { activity_revision: activity }, read_state: seed.read_status.read_state } }] });
  };
  const publish = async (amount: number, deferSummary = false) => {
    for (let index = 0; index < amount; index++) append();
    if (!deferSummary) publishSummary();
    const { current } = await snapshot();
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: revision });
  };
  const acknowledged = () => read.mock.calls.at(-1)?.[1].activity_revision;
  const shown = (id: number) => {
    const row = root.querySelector(`[data-flower-message-id="reply-${id}"] .flower-chat-md-content`);
    const rect = row?.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
    return !!rect?.height && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1;
  };
  await waitFor(() => !!revision && shown(1));
  for (const amount of [18, 19, 9]) {
    const deferSummary = amount === 18;
    await publish(amount, deferSummary);
    if (deferSummary) {
      await expect.poll(() => viewport.querySelector('[data-flower-message-id="reply-19"]')).toBeTruthy();
      // Visible rows alone do not authorize a receipt ahead of the server.
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      expect(read).not.toHaveBeenCalled();
      publishSummary();
    }
    await expect.poll(() => shown(children.length)).toBe(true);
    await expect.poll(acknowledged).toBe(baseTime + children.length);
  }
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -290, bubbles: true }));
  viewport.scrollTop -= 290;
  viewport.dispatchEvent(new Event('scroll'));
  const paragraph = [...viewport.querySelectorAll<HTMLElement>('.flower-chat-md-content p')].find(element => {
    const rect = element.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
    return rect.top > bounds.top + 25 && rect.bottom < bounds.bottom - 25;
  })!;
  const range = document.createRange(); range.selectNodeContents(paragraph);
  const selection = document.getSelection()!;
  selection.removeAllRanges(); selection.addRange(range);
  const selected = selection.toString(), top = range.getBoundingClientRect().top;
  await publish(4);
  await new Promise(resolve => setTimeout(resolve, 150));
  expect(selection.toString()).toBe(selected);
  expect(Math.abs(range.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  expect(acknowledged()).toBe(baseTime + 47);
  selection.removeAllRanges();
  const latest = root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')!;
  await userEvent.click(latest);
  await expect.poll(() => shown(51)).toBe(true);
  await publish(1);
  await expect.poll(() => shown(52)).toBe(true);
  await expect.poll(acknowledged).toBe(baseTime + 52);
});

it('opens the latest stopped turn at its last progress while older stops and tool groups stay closed', async () => {
  await page.viewport(1280, 800);
  const seed = thread({ thread_id: 'interrupted-tail', messages: [] });
  const timestamp = '2026-11-29T10:00:00Z';
  const outline = (id: string): ReadingNode => ({ key: { kind: 'process', id }, turn_id: id, run_id: `${id}-run`, revision: 1, created_at: timestamp });
  const earlier = outline('earlier');
  const latest = outline('latest');
  const progress: ReadingNode[] = Array.from({ length: 45 }, (_, index) => ({ ...latest, key: { kind: 'item', id: `progress-${index}` },
    item: { kind: 'assistant', text: `Recorded progress step ${index + 1}.`, canonical_ordinal: index + 1 } }));
  const group: ReadingNode = { ...latest, key: { kind: 'sequence', id: 'latest-tools' }, tool_count: 3500 };
  const stopped = (run_id: string) => ({ run_id, started_at: timestamp, ended_at: timestamp, outcome: 'cancelled' as const,
    cancellation_source: 'runtime_shutdown', elapsed_ms: 0, work_duration_ms: 0, waiting_ms: 0 });
  const history = publishedTranscript(seed, [earlier, latest], 0, { turnContent: { latest_assistant_item_id: 'progress-44', has_final_text: false }, current: { turn_id: latest.turn_id, run_id: latest.run_id, activity: 'idle', last_outcome: 'cancelled' },
    turns: { earlier: stopped('earlier-run'), latest: stopped('latest-run') }, children: new Map([['latest', [...progress, group]]]) });
  const peer = thread({ thread_id: 'peer', messages: [] });
  const other = publishedTranscript(peer, [], 0);
  const surface = { ...adapter(), ...history, listThreads: async () => [seed, peer], loadHistory: (...args: Parameters<typeof history.loadHistory>) =>
    (args[0] === peer.thread_id ? other : history).loadHistory(...args) };
  const focus = { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } };
  const root = renderSurfaceWithAdapterProps(surface, focus);
  root.style.height = '780px';
  const toggle = (id: string) => root.querySelector<HTMLButtonElement>(`[data-flower-turn-header="${id}"] button`);
  await waitFor(() => !!toggle('latest'));
  await expect.poll(() => toggle('latest')?.getAttribute('aria-expanded')).toBe('true');
  await waitFor(() => root.innerText.includes('Recorded progress step 45.'));
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const lastProgress = root.querySelector<HTMLElement>('[data-flower-message-id="progress-44"]')!;
  await expect.poll(() => {
    const bounds = viewport.getBoundingClientRect(), message = lastProgress.getBoundingClientRect();
    return message.height > 0 && message.top >= bounds.top && message.bottom <= bounds.bottom;
  }).toBe(true);
  expect(toggle('earlier')?.getAttribute('aria-expanded')).toBe('false');
  expect(parseFloat(getComputedStyle(viewport, '::after').height) || 0).toBe(0);
  expect(viewport.getBoundingClientRect().bottom - root.querySelector('.flower-tool-sequence-toggle')!.getBoundingClientRect().bottom).toBeLessThan(40);
  expect(root.querySelector('.flower-tool-sequence-toggle')?.getAttribute('aria-expanded')).toBe('false');
  expect(history.reading.page.mock.calls.map(([, request]) => [request.parent, request.direction, request.cursor?.anchor.id])).toEqual([[latest.key, 'before', undefined]]);
  toggle('latest')!.click();
  expect(toggle('latest')?.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById(toggle('latest')!.getAttribute('aria-controls')!)!.inert).toBe(true);
  await waitFor(() => !root.innerText.includes('Recorded progress step 45.'));
  expect(history.reading.page).toHaveBeenCalledTimes(1);
  root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
  await waitFor(() => other.loadHistory.mock.calls.length > 0 && !toggle('latest'));
  root.querySelector<HTMLButtonElement>('[data-thread-id="interrupted-tail"] button')!.click();
  await waitFor(() => !!toggle('latest'));
  expect(toggle('latest')?.getAttribute('aria-expanded')).toBe('false');
  expect(history.reading.page).toHaveBeenCalledTimes(1);
  const reader = renderSurfaceWithAdapterProps(surface, focus);
  reader.style.height = '780px';
  await waitFor(() => reader.innerText.includes('Recorded progress step 45.'));
  expect(reader.querySelector('[data-flower-turn-header="latest"] button')?.getAttribute('aria-expanded')).toBe('true');
  expect(toggle('latest')?.getAttribute('aria-expanded')).toBe('false');
});

it('seeks directly to stopped progress across a root boundary and hundreds of later tool groups', async () => {
  await page.viewport(1280, 800);
  const seed = thread({ thread_id: 'stopped-behind-receipts', messages: [] });
  const base = { turn_id: 'stopped', run_id: 'run', revision: 1, created_at: '2026-11-29T10:00:00Z' };
  const turn: ReadingNode = { ...base, key: { kind: 'process', id: 'stopped' } };
  const progress: ReadingNode = { ...base, key: { kind: 'item', id: 'last-text' }, item: { kind: 'assistant', canonical_ordinal: 2, text: 'Found the source of the missing message.' } };
  const trailing: ReadingNode[] = Array.from({ length: 400 }, (_, index) => ({ ...base, key: { kind: 'sequence', id: `group-${index}` }, tool_count: 8 }));
  const unowned: ReadingNode[] = Array.from({ length: 200 }, (_, index) => ({ revision: 1, created_at: base.created_at, key: { kind: 'item', id: `note-${index}` },
    item: { kind: 'user', canonical_ordinal: 405 + index, text: `Note ${index}` } }));
  const history = publishedTranscript(seed, [turn, ...unowned], 161, { turnContent: { latest_assistant_item_id: progress.key.id, has_final_text: false },
    current: { activity: 'idle', last_outcome: 'interrupted', turn_id: 'stopped', run_id: 'run' },
    turns: { stopped: { run_id: 'run', started_at: base.created_at, ended_at: base.created_at, outcome: 'interrupted', elapsed_ms: 0, work_duration_ms: 0, waiting_ms: 0 } },
    children: new Map([['stopped', [progress, ...trailing]]]) });
  const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, listThreads: async () => [seed] }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '780px';
  const viewport = () => root.querySelector<HTMLElement>('.flower-chat-transcript');
  await expect.poll(() => {
    const content = root.querySelector<HTMLElement>('[data-flower-message-id="last-text"]');
    const bounds = viewport()?.getBoundingClientRect(), message = content?.getBoundingClientRect();
    return !!bounds && !!message?.height && message.top >= bounds.top - 1 && message.bottom <= bounds.bottom + 1 && content?.innerText.includes(progress.item!.text!);
  }).toBe(true);
  expect(root.querySelector('[data-flower-turn-header="stopped"] button')?.getAttribute('aria-expanded')).toBe('true');
  const requests = history.reading.page.mock.calls.map(([, request]) => request);
  expect(requests.some(request => !request.parent.kind && request.start_at?.id === turn.key.id)).toBe(true);
  expect(requests.some(request => request.parent.id === turn.key.id && request.start_at?.id === progress.key.id)).toBe(true);
  expect(requests.every(request => request.parent.kind !== 'sequence' && !request.cursor)).toBe(true);
});

const media = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void>; emulateMediaPreferences: (input: { reducedMotion?: 'reduce' | 'no-preference'; forcedColors?: 'active' | 'none' }) => Promise<void> };
const turn = (changes: Partial<FlowerRuntimeTurn> = {}): FlowerRuntimeTurn => ({
  turn_id: 'turn', run_id: 'run', started_at: '2026-10-11T12:00:00Z', ended_at: '2026-10-11T12:02:38Z',
  outcome: 'completed', elapsed_ms: 158000, waiting_ms: 20000, work_duration_ms: 138000,
  intermediate_item_ids: ['progress'], final_item_ids: ['final-a', 'final-b'], final_boundary_complete: true, ...changes,
});
function current(terminal = false, changes: Partial<FlowerRuntimeCurrentView> = {}): FlowerRuntimeCurrentView {
  return {
    thread_id: 'process', view_version: terminal ? 2 : 1, turn_id: 'turn', run_id: 'run', activity: terminal ? 'idle' : 'active',
    ...(terminal ? { last_outcome: 'completed' as const } : { run_progress: { phase: 'streaming' as const } }),
    turns: [terminal ? turn() : turn({ ended_at: undefined, outcome: undefined, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })],
    items: [
      { id: 'user', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'user', text: 'User request' },
      { id: 'thinking', turn_id: 'turn', run_id: 'run', ordinal: 2, kind: 'thinking', text: 'Inspecting the evidence.', live: !terminal },
      { id: 'progress', turn_id: 'turn', run_id: 'run', ordinal: 3, kind: 'assistant', text: 'Intermediate progress report.' },
      { id: 'tool', turn_id: 'turn', run_id: 'run', ordinal: 4, kind: 'tool', activity: {
        item_id: 'tool', tool_id: 'tool', tool_name: 'terminal_exec', kind: 'tool', status: 'error', severity: 'error', needs_attention: false,
        requires_approval: false, presentation: { label: 'Inspect files', renderer: 'terminal', payload: { operation: 'exec', command: 'ls', output: 'Command failed' } },
      } },
      { id: 'final-a', turn_id: 'turn', run_id: 'run', ordinal: 5, kind: 'assistant', text: 'Final conclusion with a stable node.', live: !terminal },
      ...(terminal ? [{ id: 'final-b', turn_id: 'turn', run_id: 'run', ordinal: 6, kind: 'assistant' as const, text: 'Second final segment.' }] : []),
    ], ...changes,
  };
}
function continued(stopped: FlowerRuntimeCurrentView): FlowerRuntimeCurrentView {
  return { ...stopped, view_version: 3, activity: 'active', turn_id: 'next', run_id: 'next-run', last_outcome: undefined,
    run_progress: { phase: 'streaming' },
    turns: [...stopped.turns!, turn({ turn_id: 'next', run_id: 'next-run', ended_at: undefined, outcome: undefined, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })],
    items: [...stopped.items!, { id: 'next-user', turn_id: 'next', run_id: 'next-run', ordinal: 7, kind: 'user', text: 'Continue or retry the task' }],
  };
}
async function mount(initial = current(), copy?: FlowerSurfaceCopy, overrides: Partial<FlowerSurfaceAdapter> = {}) {
  await page.viewport(1280, 900);
  const seed = applyFlowerRuntimeCurrentView(thread({ thread_id: 'process', title: 'Process disclosure', messages: [] }), initial);
  const peer = thread({ thread_id: 'peer', title: 'Another conversation' });
  const live = liveStream(initial);
  live.envelope({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [seed, peer] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [applyFlowerRuntimeCurrentView(seed, live.current()), peer]),
    loadThread: vi.fn(async (id) => id === peer.thread_id ? liveBootstrap(peer) : { thread: applyFlowerRuntimeCurrentView(seed, live.current()), current: live.current() }), connectLiveStream: live.connect, ...overrides }, { copy });
  root.style.height = '780px';
  await waitFor(() => Boolean(root.querySelector('[data-thread-id="process"] button')));
  root.querySelector<HTMLButtonElement>('[data-thread-id="process"] button')!.click();
  await waitFor(() => Boolean(messageRow(root, initial.items!.at(-1)!.id)));
  await waitFor(() => root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  return { root, live };
}
// Reading protection requires a viewport that can actually leave the tail.
async function inspectTranscript(root: HTMLElement, target = root.querySelector<HTMLElement>('[data-flower-message-id="progress"]')!) {
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  viewport.style.height = '80px';
  viewport.style.maxHeight = '80px';
  viewport.style.flex = 'none';
  await waitFor(() => viewport.scrollHeight > viewport.clientHeight + 20);
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  viewport.scrollTop = viewport.scrollHeight;
  const before = viewport.scrollTop;
  // A short final row can already be visible at the tail. Move up even in
  // that case so this exercises reading protection with real displacement.
  const deltaY = Math.min(-10, target.getBoundingClientRect().top - viewport.getBoundingClientRect().top);
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true }));
  viewport.scrollTop += deltaY;
  expect(viewport.scrollTop).toBeLessThan(before);
  viewport.dispatchEvent(new Event('scroll'));
}
const message = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-flower-message-id="${id}"]`)!;
const summary = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.flower-turn-summary-button');
const messageRow = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-flower-row-message-id="${id}"]`)!;
const hidden = (root: HTMLElement, id: string) => messageRow(root, id)?.querySelector('.flower-turn-row-viewport')?.getAttribute('aria-hidden') === 'true';
function expectEndedPresentation(notice: HTMLElement, label: string) {
  expect(notice.textContent).toBe(label);
  expect(notice.getAttribute('role')).toBe('status');
  expect(getComputedStyle(notice).fontSize).toBe('13px');
  expect(getComputedStyle(notice).lineHeight).toBe('20px');
  const icon = notice.querySelector<HTMLElement>('.flower-turn-ended-icon')!;
  expect(icon).not.toBeNull();
  expect(icon.getAttribute('aria-hidden')).toBe('true');
  const glyph = icon.querySelector('svg')!.getBoundingClientRect();
  const text = notice.querySelector<HTMLElement>('.flower-turn-ended-label')!.getBoundingClientRect();
  expect(glyph.width).toBe(16);
  expect(glyph.height).toBe(16);
  expect(text.left - glyph.right).toBeGreaterThanOrEqual(6);
  expect(Math.abs(glyph.top + glyph.height / 2 - text.top - 10)).toBeLessThanOrEqual(1);
  expect(notice.scrollWidth).toBeLessThanOrEqual(notice.clientWidth + 1);
}
afterEach(async () => { document.getSelection()?.removeAllRanges(); await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' }); });

describe('completed turn process disclosure', () => {
  it('opens a large historical process without measuring animations throughout the document', async () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'reports' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: turn().started_at };
    const progress = Array.from({ length: 160 }, (_, index): ReadingNode => ({ ...process, key: { kind: 'item', id: 'report-' + index },
      item: { kind: 'assistant', canonical_ordinal: index + 2, text: 'Progress paragraph ' + index } }));
    const { root, requests } = await openPublishedProcess([process], new Map([[readingIdentity(process.key), progress]]), { turn: turn() });
    const button = summary(root)!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(requests).toHaveLength(0);
    const measured = new Set<Element>();
    const original = Element.prototype.getBoundingClientRect;
    const reads = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function(this: Element) {
      const row = this.closest('[data-flower-reading-node]');
      if (row) measured.add(row);
      return original.call(this);
    });
    try {
      await userEvent.click(button);
      await waitFor(() => Boolean(message(root, progress[0].key.id)));
      expect(measured.size).toBeLessThanOrEqual(24);
      reads.mockRestore();
      for (const item of progress) {
        if (!message(root, item.key.id)) {
          const next = root.querySelector<HTMLButtonElement>('[data-flower-reading-boundary="after"]');
          next?.scrollIntoView();
          await waitFor(() => Boolean(message(root, item.key.id)));
        }
        expect(message(root, item.key.id).textContent).toContain(item.item!.text);
      }
      expect(requests).toHaveLength(4);
      expect(requests.every(request => request.parent.id === process.key.id && request.limit === 40)).toBe(true);
      expect(button.getAttribute('aria-expanded')).toBe('true');
    } finally { reads.mockRestore(); }
  });

  it('defers inspection of newly classified live prose until the turn can actually fold', async () => {
    const { root, live } = await mount();
    const row = messageRow(root, 'progress');
    const query = vi.spyOn(row.querySelector('.flower-turn-row-content')!, 'querySelector');
    const active = current(false, { view_version: 2, turns: [{ ...current().turns![0], intermediate_item_ids: ['progress'] }] });
    live.push(active);
    await waitFor(() => row.getAttribute('data-flower-turn-process') === 'true');
    expect(query.mock.calls.filter(([selector]) => selector === 'details[open]')).toHaveLength(0);
    expect(hidden(root, 'progress')).toBe(false);
    const range = document.createRange();
    range.selectNodeContents(message(root, 'progress'));
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    live.push(current(true, { view_version: 3 }));
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'true');
    expect(document.getSelection()?.toString()).toContain('Intermediate progress report.');
    expect(hidden(root, 'progress')).toBe(false);
  });

  it('keeps one continuous entrance through a fast reply while restored history stays static', async () => {
    const initial = current(true);
    const { root, live } = await mount(initial);
    const historical = root.querySelector<HTMLElement>('.flower-turn-header-text')!;
    expect(historical.getAnimations()).toHaveLength(0);
    const next = continued(initial);
    live.push(next);
    await waitFor(() => Boolean(root.querySelector('[data-flower-turn-header="next"]')));
    const header = root.querySelector<HTMLElement>('[data-flower-turn-header="next"]')!;
    const text = header.querySelector<HTMLElement>('.flower-turn-header-text')!;
    await waitFor(() => text.getAnimations().length === 1);
    const admission = text.getAnimations()[0];
    admission.pause();
    const entrance = header.getAnimations().find(animation => (animation.effect as KeyframeEffect).getKeyframes().some(frame => 'height' in frame))!;
    entrance.pause();
    entrance.currentTime = Number(entrance.effect!.getTiming().duration) / 2;
    const height = header.getBoundingClientRect().height;
    expect(height).toBeGreaterThan(0);
    expect(height).toBeLessThan(header.scrollHeight);
    live.push({ ...next, view_version: 4, activity: 'idle', last_outcome: 'completed', run_progress: undefined,
      turns: [initial.turns![0], turn({ turn_id: 'next', run_id: 'next-run', ended_at: '2026-10-11T12:00:00.800Z', elapsed_ms: 800, work_duration_ms: 800, waiting_ms: 0,
        intermediate_item_ids: [], final_item_ids: ['next-final'] })],
      items: [...next.items!, { id: 'next-final', turn_id: 'next', run_id: 'next-run', ordinal: 8, kind: 'assistant', text: 'Hi! How can I help?' }],
    });
    await waitFor(() => Boolean(header.textContent?.includes('Completed · Total less than a second')));
    await waitFor(() => text.getAnimations().length === 1);
    expect(text.getAnimations()[0]).toBe(admission);
    expect(getComputedStyle(text).clipPath).toBe('none');
    const completion = text.getAnimations()[0];
    completion.pause();
    expect(header.querySelector('.flower-turn-header-text')).toBe(text);
    expect(header.querySelector('button')).toBeNull();
    expect(header.getAnimations()).toContain(entrance);
    expect(header.getBoundingClientRect().height).toBe(height);
    entrance.finish();
    await waitFor(() => header.getAnimations().length === 0);
    expect(header.getBoundingClientRect().height).toBe(header.scrollHeight);
    expect(message(root, 'next-final').textContent).toContain('Hi! How can I help?');
    expect(historical.getAnimations()).toHaveLength(0);
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') {
      const duration = Number(completion.effect!.getTiming().duration);
      for (const progress of [0, 0.5, 1]) {
        completion.currentTime = duration * progress;
        await page.screenshot({ element: header, path: '__screenshots__/flower-header-transition-' + progress + '.png' });
      }
    }
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    await waitFor(() => text.getAnimations().length === 0);
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    expect(text.getAnimations()).toHaveLength(0);
  });

  it('shows an admitted turn before any provider output and retains its header when output arrives', async () => {
    const initial = current(false, { items: current().items!.slice(0, 1), run_progress: { phase: 'preparing' } });
    const { root, live } = await mount(initial);
    const header = root.querySelector<HTMLElement>('.flower-turn-summary')!;
    expect(header.textContent).toBe('In progress');
    expect(header.getBoundingClientRect().top).toBeGreaterThanOrEqual(message(root, 'user').getBoundingClientRect().bottom);
    expect(header.querySelector('button')).toBeNull();
    const height = header.getBoundingClientRect().height;
    live.push({ ...current(), view_version: 2 });
    await waitFor(() => Boolean(message(root, 'progress') && message(root, 'final-a')));
    expect(message(root, 'thinking')).toBeNull();
    expect(root.querySelector('.flower-turn-summary')).toBe(header);
    expect(header.getBoundingClientRect().height).toBe(height);
  });

  it('ticks only local elapsed text without requesting more data or replacing process content', async () => {
    const started = Date.now() - 59000;
    const source = current(false, { sampled_at_ms: started + 59000,
      items: current().items!.map(item => ({ ...item, created_at: new Date(started).toISOString() })),
      turns: [turn({ started_at: new Date(started).toISOString(), ended_at: undefined, outcome: undefined,
        elapsed_ms: 0, work_duration_ms: 0, waiting_ms: 0, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })] });
    const loads = vi.fn(async () => ({ thread: applyFlowerRuntimeCurrentView(thread({ thread_id: 'process', title: 'Process disclosure', messages: [] }), source), current: source }));
    const lists = vi.fn(async () => [applyFlowerRuntimeCurrentView(thread({ thread_id: 'process', title: 'Process disclosure', messages: [] }), source)]);
    const { root, live } = await mount(source, undefined, { loadThread: loads, listThreads: lists });
    const header = root.querySelector<HTMLElement>('.flower-turn-summary')!;
    header.scrollIntoView();
    const time = header.querySelector('.flower-turn-header-time')!;
    await waitFor(() => Boolean(time.textContent?.includes('59 seconds')));
    const content = message(root, 'progress');
    const height = header.getBoundingClientRect().height;
    const loadCount = loads.mock.calls.length, listCount = lists.mock.calls.length;
    await waitFor(() => Boolean(time.textContent?.includes('1 minute')), 4000);
    expect(message(root, 'progress')).toBe(content);
    expect(header.querySelector('.flower-turn-header-time')).toBe(time);
    expect(header.getBoundingClientRect().height).toBe(height);
    expect(loads).toHaveBeenCalledTimes(loadCount);
    expect(lists).toHaveBeenCalledTimes(listCount);
    expect(time.closest('[aria-live]')).toBeNull();
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: root, path: '__screenshots__/flower-live-turn-header.png' });
    content.querySelector('button')?.focus();
    live.push({ ...source, view_version: 2, sampled_at_ms: undefined, interactions: [
      { id: 'question', turn_id: 'turn', run_id: 'run', kind: 'input', input: { summary: '', questions: [{ id: 'q', prompt: 'Continue?', kind: 'write' }] } },
    ] });
    await waitFor(() => Boolean(header.textContent?.includes('Waiting for your reply')));
    expect(header.querySelector('button')).toBeNull();
    expect(header.getBoundingClientRect().height).toBe(height);
    live.push({ ...source, view_version: 3, sampled_at_ms: undefined, interactions: [
      { id: 'approval', turn_id: 'turn', run_id: 'run', kind: 'approval', approval: { label: 'Inspect', tool_name: 'file_read', tool_call_id: 'call' } },
    ] });
    await waitFor(() => Boolean(header.textContent?.includes('Waiting for approval')));
    expect(header.getBoundingClientRect().height).toBe(height);
    live.push(current(true, { view_version: 4, turns: [turn({ started_at: new Date(started).toISOString(), ended_at: new Date(started + 70000).toISOString(),
      elapsed_ms: 70000, work_duration_ms: 10000, waiting_ms: 60000 })] }));
    await waitFor(() => Boolean(summary(root)));
    expect(header.textContent).toContain('Completed · Total 1 minute 10 seconds');
    expect(summary(root)?.getAttribute('aria-description')).toBe('Processing: 10 seconds · Waiting: 1 minute');
    expect(header.getBoundingClientRect().height).toBe(height);
  });

  it('shows the live turn header and settles it without shifting retained content', async () => {
    const { root, live } = await mount();
    const first = messageRow(root, 'user');
    const header = first.querySelector<HTMLElement>('.flower-turn-summary');
    expect(header).not.toBeNull();
    expect(getComputedStyle(header!).visibility).toBe('visible');
    expect(header!.textContent).toContain('In progress');
    expect(summary(root)).toBeNull();
    const height = header!.getBoundingClientRect().height;
    const toolButton = message(root, 'tool').querySelector<HTMLButtonElement>('.flower-activity-inline-button')!;
    toolButton.focus({ preventScroll: true });
    const top = message(root, 'progress').getBoundingClientRect().top;
    live.push(current(true, { turns: [turn({ final_item_ids: ['final-a'] })], items: current(true).items!.filter(item => item.id !== 'final-b') }));
    await waitFor(() => Boolean(summary(root)));
    expect(first.querySelector('.flower-turn-summary')).toBe(header);
    expect(header!.getBoundingClientRect().height).toBe(height);
    expect(Math.abs(message(root, 'progress').getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it('keeps the turn toggle before visible prose and independent of that row visibility', async () => {
    const done = current(true);
    const initial = { ...done, items: [done.items![0],
      { id: 'unknown-opening', turn_id: 'turn', run_id: 'old-run', ordinal: 1.5, kind: 'assistant' as const, text: 'Unconfirmed earlier response.' },
      ...done.items!.slice(1)].map((item, index) => ({ ...item, ordinal: index + 1 })) };
    const { root } = await mount(initial);
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    expect(summary(root)!.closest('.flower-turn-row')).toBe(messageRow(root, 'user'));
    expect(hidden(root, 'unknown-opening')).toBe(false);
    expect(summary(root)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(message(root, 'unknown-opening').getBoundingClientRect().top + 1);
    summary(root)!.click();
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'true' && !hidden(root, 'progress'));
    summary(root)!.click();
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false' && hidden(root, 'progress'));
    expect(hidden(root, 'unknown-opening')).toBe(false);
    expect(hidden(root, 'final-a')).toBe(false);
  });

  it('retains focus and the closed choice when a prepend relocates the header', async () => {
    const done = current(true, { turns: [turn({ intermediate_item_ids: [] })] });
    const initial = { ...done, items: done.items!.filter(item => ['tool', 'final-a', 'final-b'].includes(item.id)) };
    const { root, live } = await mount(initial);
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    const prior = summary(root)!;
    prior.focus({ preventScroll: true });
    live.push({ ...done, view_version: 3, items: [done.items![0],
      { id: 'earlier-prose', turn_id: 'turn', run_id: 'old-run', kind: 'assistant', ordinal: 2, text: 'Earlier unconfirmed output.' },
      ...initial.items] });
    await waitFor(() => summary(root)?.closest('.flower-turn-row') === messageRow(root, 'user'));
    expect(document.activeElement).toBe(summary(root));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(hidden(root, 'tool')).toBe(true);
    expect(hidden(root, 'earlier-prose')).toBe(false);
    summary(root)!.click();
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'true');
    expect(hidden(root, 'tool')).toBe(false);
  });

  it('mounts process content on demand and preserves inspected nodes while folded', async () => {
    const { root } = await mount(current(true));
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    await new Promise(resolve => setTimeout(resolve, 250));
    expect(root.querySelector('[data-flower-message-id="progress"]')).toBeNull();
    expect(root.querySelector('[data-flower-activity-item-id="tool"]')).toBeNull();
    expect(message(root, 'final-a')).not.toBeNull();
    summary(root)!.click();
    await waitFor(() => Boolean(message(root, 'progress')));
    const inspected = message(root, 'progress');
    summary(root)!.click();
    await waitFor(() => hidden(root, 'progress'));
    expect(message(root, 'progress')).toBe(inspected);
    summary(root)!.click();
    await waitFor(() => Boolean(message(root, 'progress')));
    expect(message(root, 'final-a')).not.toBeNull();
  });

  it('keeps a compaction-only process recoverable and accepts context with its current version', async () => {
    const initial = current(false, { items: current(false).items!.filter(item => ['user', 'final-a'].includes(item.id)) });
    const { root, live } = await mount(initial);
    const terminal = current(true, {
      turns: [turn({ intermediate_item_ids: [] })],
      items: current(true).items!.filter(item => ['user', 'final-a', 'final-b'].includes(item.id)),
    });
    const decoration = {
      decoration_id: 'only-compaction', kind: 'context_compaction' as const, ordinal: 0,
      anchor: { target_kind: 'message' as const, message_id: 'user', edge: 'after' as const },
      compaction: { operation_id: 'only', turn_id: 'turn', canonical_ordinal: 2,
        phase: 'complete' as const, status: 'compacted' as const, updated_at_ms: 1 },
    };
    const send = (version: number, decorations = [decoration]) => live.envelope({
      schema_version: 3, kind: 'thread.batch', thread_id: 'process',
      current: { ...terminal, view_version: version }, timeline_decorations: decorations,
    });
    send(2);
    const row = () => root.querySelector<HTMLElement>('[data-flower-decoration-id="only-compaction"]');
    await waitFor(() => Boolean(summary(root)) && Boolean(root.querySelector('[data-flower-row-decoration-id="only-compaction"]')));
    expect(summary(root)!.getAttribute('aria-expanded')).toBe('false');
    summary(root)!.click();
    await waitFor(() => row()?.closest('.flower-turn-row-viewport')?.getAttribute('aria-hidden') !== 'true');
    expect(row()!.closest('.flower-turn-row-viewport')?.hasAttribute('inert')).toBe(false);
    send(1, []); send(1, []);
    // A later accepted frame with omitted context preserves the prior snapshot.
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: 'process', current: { ...terminal, view_version: 3,
      items: terminal.items!.map(item => item.id === 'final-a' ? { ...item, text: 'Version three accepted.' } : item),
    } });
    await waitFor(() => message(root, 'final-a')?.textContent?.includes('Version three accepted.') === true);
    expect(row()).not.toBeNull();
    // Same-version context is independently authoritative, including clearing.
    send(3, []);
    await waitFor(() => !row());
    expect(summary(root)).toBeNull();
    expect(message(root, 'final-a')).not.toBeNull();
  });

  it.each(['reduce', 'no-preference'] as const)('keeps three automatic compactions inside disclosure, resets tooltips and retains manual ownership with %s motion', async reducedMotion => {
    await media.emulateMediaPreferences({ reducedMotion });
    const { root, live } = await mount();
    const decoration = (id: string, turnID = 'turn', ordinal = 7) => ({
      decoration_id: id, kind: 'context_compaction' as const, ordinal: 0,
      anchor: { target_kind: 'message' as const, message_id: 'progress', edge: 'after' as const },
      compaction: { operation_id: id, turn_id: turnID, canonical_ordinal: ordinal, phase: 'complete' as const,
        status: 'compacted' as const, tokens_before: 150000, tokens_after_estimate: 20000, updated_at_ms: 1,
        trigger: turnID === 'manual' ? 'manual' : 'pre_request', reason: turnID === 'manual' ? 'manual' : 'threshold',
        decision: turnID === 'manual' ? undefined : { pressure: { compaction_needed: true, projected_input_tokens: 291778, threshold_tokens: 290430 } } },
    });
    const decorations = [decoration('first', 'turn', 7), decoration('second', 'turn', 8), decoration('third', 'turn', 9), decoration('manual', 'manual', 10)];
    const terminal = current(true, { turns: [turn(), turn({ turn_id: 'manual', run_id: 'manual-run', kind: 'context_compaction', intermediate_item_ids: [], final_item_ids: [] })] });
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: 'process', current: terminal, timeline_decorations: decorations });
    const divider = (id: string) => root.querySelector<HTMLElement>('[data-flower-decoration-id="' + id + '"]')!;
    const collapsed = (id: string) => root.querySelector(`[data-flower-row-decoration-id="${id}"] .flower-turn-row-viewport`)?.getAttribute('aria-hidden') === 'true';
    await waitFor(() => Boolean(summary(root)));
    await waitFor(() => collapsed('third'));
    expect(['first', 'second', 'third'].every(collapsed)).toBe(true);
    expect(collapsed('manual')).toBe(false);
    summary(root)!.click();
    await waitFor(() => !collapsed('third'));
    const trigger = divider('third').querySelector<HTMLElement>('[role="button"]')!;
    trigger.focus();
    const tooltip = () => document.getElementById(trigger.getAttribute('aria-describedby') ?? '');
    await waitFor(() => tooltip()?.getAttribute('role') === 'tooltip');
    expect(tooltip()?.textContent).toBe('Estimated input ≈ 291.8k · Compression threshold 290.4k tokens');
    expect(divider('manual').querySelector('[role="button"]')).toBeNull();
    summary(root)!.click();
    await waitFor(() => collapsed('third'));
    expect(tooltip()).toBeNull();
    expect(document.querySelector('[role="tooltip"]:not([inert])')).toBeNull();
    await expect.poll(() => document.querySelector('[role="tooltip"]')).toBeNull();
    expect(document.activeElement).toBe(summary(root));
    expect(root.querySelector('[data-flower-row-decoration-id="third"] .flower-turn-row-viewport')?.hasAttribute('inert')).toBe(true);
    summary(root)!.click(); summary(root)!.click(); summary(root)!.click();
    await waitFor(() => !collapsed('third'));
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: 'process', current: { ...terminal, view_version: 3 }, timeline_decorations: decorations.map(d => ({ ...d, compaction: { ...d.compaction, updated_at_ms: 2 } })) });
    await waitFor(() => divider('third')?.getAttribute('data-flower-compaction-status') === 'compacted');
    expect(collapsed('third')).toBe(false);
    expect(root.querySelectorAll('[data-flower-decoration-id]')).toHaveLength(4);
  });

  const eventRow = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>('[data-parent-event="' + id + '"]')!;
  const eventHidden = (root: HTMLElement, id: string) => root.querySelector(`[data-flower-row-event-id="${id}"] .flower-turn-row-viewport`)?.getAttribute('aria-hidden') === 'true';
  it.each([0, 1, 2])('folds reported failed structure after its user at Fork depth %s', async depth => {
    const fixture = canonicalProcessFixture(depth);
    const items = fixture.items!.map((item, index) => ({ ...item, id: ['user', 'progress', 'tool', 'second-progress', 'final-a'][index], turn_id: 'turn', run_id: 'run' }));
    const events = fixture.parent_events!.events.map(event => ({ ...event, parent_turn_id: 'turn' }));
    const { root } = await mount(current(true, { last_outcome: 'failed', items, turns: [turn({ outcome: 'failed', intermediate_item_ids: ['progress', 'second-progress'], final_item_ids: [], final_boundary_complete: false })], parent_events: parentProcessPage(events) }));
    const user = message(root, 'user');
    expect(user.compareDocumentPosition(summary(root)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(hidden(root, 'progress')).toBe(true);
    expect(hidden(root, 'second-progress')).toBe(true);
    expect(events.every(event => eventHidden(root, event.id))).toBe(true);
    expect(hidden(root, 'user')).toBe(false);
    expect(root.querySelector('.flower-run-error')?.closest('[inert]')).toBeNull();
    summary(root)!.click();
    expect(hidden(root, 'progress')).toBe(false);
    expect(events.every(event => !eventHidden(root, event.id))).toBe(true);
  });
  it.each(['selection', 'focus', 'reading'] as const)('protects %s when canonical prose classification arrives after terminal settlement', async protection => {
    const initial = current(true, { turns: [turn({ intermediate_item_ids: [] })] });
    const { root, live } = await mount(initial);
    const prose = message(root, 'progress');
    expect(hidden(root, 'progress')).toBe(false);
    if (protection === 'selection') {
      (document.activeElement as HTMLElement | null)?.blur();
      const range = document.createRange(); range.selectNodeContents(prose);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      expect(document.getSelection()?.toString()).toContain('Intermediate progress report.');
    } else if (protection === 'focus') { prose.tabIndex = 0; prose.focus(); }
    else await inspectTranscript(root);
    live.push(current(true, { view_version: 3 }));
    await waitFor(() => prose.closest('.flower-turn-row')?.getAttribute('data-flower-turn-process') === 'true');
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(hidden(root, 'progress')).toBe(false);
    expect(message(root, 'progress')).toBe(prose);
    document.getSelection()?.removeAllRanges();
    summary(root)!.click();
    expect(hidden(root, 'progress')).toBe(false);
    summary(root)!.click();
    expect(hidden(root, 'progress')).toBe(true);
    expect(hidden(root, 'final-a')).toBe(false);
  });
  it('defers folded report reads and recovers a disclosed failure on re-expansion', async () => {
    const report = parentProcessEvents[0];
    const read = vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(parentProcessPage([report]));
    const initial = parentProcessPage(parentProcessEvents.map(event => ({ ...event, message: undefined })));
    const { root } = await mount(current(true, { parent_events: initial }), undefined, { readParentEvents: read });
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    expect(read).not.toHaveBeenCalled();
    expect(root.querySelector('.flower-transcript-stack > button.flower-parent-event-action')).toBeNull();
    summary(root)!.click();
    root.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle[aria-expanded="false"]').forEach(button => button.click());
    await waitFor(() => Boolean(eventRow(root, report.id)));
    const disclosure = () => eventRow(root, report.id).querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
    disclosure().click();
    await waitFor(() => read.mock.calls.length === 1 && eventRow(root, report.id).querySelector('[data-parent-event-body]')?.getAttribute('aria-busy') === 'false');
    expect(eventRow(root, report.id).textContent).not.toContain(report.message!);
    disclosure().click(); disclosure().click();
    await waitFor(() => eventRow(root, report.id).textContent?.includes(report.message!) === true);
    expect(read.mock.calls[0].slice(0, 2)).toEqual(['process', { action: 'read', event_id: report.id }]);
    expect(read.mock.calls[1].slice(0, 2)).toEqual(read.mock.calls[0].slice(0, 2));
    summary(root)!.click();
    await waitFor(() => parentProcessEvents.every(event => eventHidden(root, event.id)));
    expect(summary(root)?.textContent).toContain('11 subtask updates');
    summary(root)!.click();
    await waitFor(() => eventRow(root, report.id)?.textContent?.includes(report.message!) === true);
    expect(disclosure().getAttribute('aria-expanded')).toBe('true');
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('folds all eleven child dynamics with failed work and preserves reports, order and late updates', async () => {
    const failed = current(true, { last_outcome: 'failed', turns: [turn({ outcome: 'failed', intermediate_item_ids: ['progress'], final_item_ids: [], final_boundary_complete: false })], parent_events: parentProcessPage(parentProcessEvents.slice(0, 9)) });
    const { root, live } = await mount(failed);
    summary(root)!.click();
    root.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle[aria-expanded="false"]').forEach(button => button.click());
    await waitFor(() => root.querySelectorAll('[data-parent-event]').length === 9);
    const report = eventRow(root, 'event-0');
    let full = report.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
    full.click();
    expect(full.getAttribute('aria-expanded')).toBe('true');
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('true');
    expect(summary(root)?.textContent).toContain('9 subtask updates');
    const order = [...root.querySelectorAll('[data-parent-event]')].map((node) => node.getAttribute('data-parent-event'));
    const final = message(root, 'final-a');
    summary(root)!.click();
    await waitFor(() => eventHidden(root, 'event-0'));
    live.push({ ...failed, view_version: 3, parent_events: parentProcessPage() });
    await waitFor(() => root.querySelectorAll('[data-flower-row-event-id]').length === 11);
    expect(summary(root)?.textContent).toContain('11 subtask updates');
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(parentProcessEvents.every((event) => eventHidden(root, event.id))).toBe(true);
    await waitFor(() => eventHidden(root, 'event-0'));
    expect(message(root, 'final-a')).toBe(final);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(hidden(root, 'user')).toBe(false);
    expect(summary(root)?.getAttribute('aria-controls')).toContain(root.querySelector('[data-flower-row-event-id="event-10"] .flower-turn-row-viewport')!.id);
    summary(root)!.click();
    await waitFor(() => !eventHidden(root, 'event-10'));
    full = eventRow(root, 'event-0').querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
    expect([...root.querySelectorAll('[data-parent-event]')].slice(0, 9).map((node) => node.getAttribute('data-parent-event'))).toEqual(order);
    expect(full.getAttribute('aria-expanded')).toBe('true');
    full.focus(); summary(root)!.click();
    expect(document.activeElement).toBe(summary(root));
  });
  it('keeps unresolved admitted actions, unknown effects and unowned events visible under collapsed successful work', async () => {
    const base = parentProcessEvents[0];
    const events: FlowerParentEvent[] = [base,
      { ...base, id: 'input', kind: 'input_required', interaction_id: 'ask', message: undefined },
      { ...base, id: 'approval', kind: 'approval_required', interaction_id: 'approve', message: undefined },
      { ...base, id: 'unsafe', kind: 'failed', reason_code: 'effect_outcome_unknown', message: undefined },
      { ...base, id: 'unowned', parent_turn_id: undefined },
    ];
    const { root, live } = await mount(current(true, { parent_events: parentProcessPage(events) }));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(eventHidden(root, base.id)).toBe(true);
    for (const id of ['input', 'approval', 'unsafe', 'unowned']) expect(eventHidden(root, id)).toBe(false);
    live.push(current(true, { view_version: 3, parent_events: parentProcessPage(events.map((event) => event.id === 'input' ? { ...event, resolved: true } : event)) }));
    await waitFor(() => eventHidden(root, 'input'));
    expect(eventHidden(root, 'approval')).toBe(false);
    expect(eventHidden(root, 'unsafe')).toBe(false);
    expect(summary(root)?.textContent).toContain('2 subtask updates');
  });
  it.each(['selection', 'focus', 'pointer', 'keyboard', 'menu', 'reading'] as const)('protects %s before a resolved event becomes foldable', async (protection) => {
    const pending: FlowerParentEvent = { ...parentProcessEvents[0], id: 'pending', kind: 'input_required', interaction_id: 'ask', message: undefined };
    const initial = current(true, { parent_events: parentProcessPage([pending]) });
    const { root, live } = await mount(initial);
    const row = eventRow(root, pending.id);
    expect(eventHidden(root, pending.id)).toBe(false);
    if (protection === 'selection') {
      (document.activeElement as HTMLElement | null)?.blur();
      document.getSelection()!.removeAllRanges();
      const range = document.createRange(); range.selectNodeContents(row); document.getSelection()!.addRange(range);
      expect(document.getSelection()?.isCollapsed).toBe(false);
    } else if (protection === 'focus') { row.tabIndex = 0; row.focus(); }
    else if (protection === 'pointer') row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    else if (protection === 'keyboard') row.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
    else if (protection === 'menu') {
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      const menu = document.createElement('div'); menu.setAttribute('role', 'menu'); root.append(menu);
    } else await inspectTranscript(root, row);
    live.push(current(true, { view_version: 3, parent_events: parentProcessPage([{ ...pending, resolved: true }]) }));
    await waitFor(() => summary(root)?.textContent?.includes('1 subtask update') === true);
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(eventHidden(root, pending.id)).toBe(false);
    expect(row.closest('[inert]')).toBeNull();
    if (protection === 'focus') expect(document.activeElement).toBe(row);
    document.getSelection()?.removeAllRanges();
    root.querySelector('[role="menu"]')?.remove();
    document.dispatchEvent(new PointerEvent('pointerup'));
    document.dispatchEvent(new KeyboardEvent('keyup'));
    summary(root)!.click();
    expect(eventHidden(root, pending.id)).toBe(false);
    summary(root)!.click();
    expect(eventHidden(root, pending.id)).toBe(true);
    live.push(current(true, { view_version: 4, parent_events: parentProcessPage([{ ...pending, resolved: true }]) }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
  });
  it('shows answer actions and time only after canonical final completion', async () => {
    const { root, live } = await mount();
    expect(message(root, 'progress').querySelector('.flower-answer-actions')).toBeNull();
    expect(message(root, 'progress').querySelector('time')).toBeNull();
    expect(message(root, 'final-a').querySelector('.flower-answer-actions')).toBeNull();
    live.push(current(true));
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="final-b"] .flower-answer-actions')));
    const final = message(root, 'final-b');
    expect(message(root, 'final-a').querySelector('.flower-answer-actions')).toBeNull();
    expect(final.querySelector('time')?.dateTime).toBe('2026-10-11T12:02:38.000Z');
    expect(message(root, 'final-b')).toBe(final);
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(message(root, 'progress').querySelector('.flower-answer-actions')).toBeNull();
    expect(message(root, 'progress').querySelector('time')).toBeNull();
  });
  it.each(['missing', 'incomplete', 'failed', 'cancelled', 'interrupted'] as const)('omits final answer actions for %s final authority', async (authority) => {
    const { root } = await mount(current(true, {
      turns: authority === 'missing' ? undefined : [turn({
        outcome: authority === 'failed' || authority === 'cancelled' || authority === 'interrupted' ? authority : 'completed',
        intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false,
      })],
      ...(authority === 'failed' || authority === 'cancelled' || authority === 'interrupted' ? { last_outcome: authority } : {}),
    }));
    expect(root.querySelector('.flower-answer-actions')).toBeNull();
    expect(message(root, 'progress').querySelector('time')).toBeNull();
    expect(message(root, 'final-a').querySelector('time')).toBeNull();
  });
  it('retains earlier final actions while a later turn is active', async () => {
    const done = current(true);
    const { root, live } = await mount(done);
    const toolbar = message(root, 'final-b').querySelector('.flower-answer-actions');
    expect(message(root, 'final-a').querySelector('.flower-answer-actions')).toBeNull();
    live.push({ ...done, view_version: 3, turn_id: 'next-turn', run_id: 'next-run', activity: 'active',
      last_outcome: undefined, run_progress: { phase: 'streaming' }, turns: [turn(), turn({
        turn_id: 'next-turn', run_id: 'next-run', started_at: '2026-10-11T12:03:00Z', ended_at: undefined, outcome: undefined,
        elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false,
      })], items: [...done.items!,
        { id: 'next-user', turn_id: 'next-turn', run_id: 'next-run', ordinal: 7, kind: 'user', text: 'Continue the review.' },
        { id: 'next-progress', turn_id: 'next-turn', run_id: 'next-run', ordinal: 8, kind: 'assistant', text: 'Inspecting the next result.', live: true },
      ],
    });
    await waitFor(() => Boolean(message(root, 'next-progress')));
    expect(toolbar).not.toBeNull();
    expect(message(root, 'final-a').querySelector('.flower-answer-actions')).toBeNull();
    expect(message(root, 'final-b').querySelector('.flower-answer-actions')).toBe(toolbar);
    expect(message(root, 'next-progress').querySelector('.flower-answer-actions')).toBeNull();
    expect(message(root, 'next-progress').querySelector('time')).toBeNull();
  });
  it.each(['canonical', 'legacy'] as const)('removes all inter-row spacing from long %s collapsed work', async (policy) => {
    const done = current(true);
    const thinking = done.items!.find((item) => item.id === 'thinking')!;
    const items = [done.items![0], ...Array.from({ length: 28 }, (_, index) => ({ ...thinking, id: `thinking-${index}` })),
      done.items!.find((item) => item.id === 'tool')!, ...done.items!.filter((item) => item.id.startsWith('final-'))];
    const { root } = await mount({ ...done, items: items.map((item, index) => ({ ...item, ordinal: index + 1 })),
      turns: [policy === 'canonical' ? turn({ intermediate_item_ids: [] }) : turn({ intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })] });
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => [...root.querySelectorAll('.flower-turn-row-viewport[aria-hidden="true"]')].every((row) => getComputedStyle(row).display === 'none'));
    expect(message(root, 'final-a').getBoundingClientRect().top - summary(root)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(32);
  });
  it('automatically folds successful live work, preserving final DOM and both final segments', async () => {
    const { root, live } = await mount();
    expect(summary(root)).toBeNull();
    const final = message(root, 'final-a');
    live.push(current(true));
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    expect(summary(root)?.textContent).toContain('2 minutes 38 seconds');
    expect(hidden(root, 'progress')).toBe(true);
    expect(hidden(root, 'tool')).toBe(true);
    expect(hidden(root, 'user')).toBe(false);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(hidden(root, 'final-b')).toBe(false);
    expect(message(root, 'final-a')).toBe(final);
    const button = summary(root)!;
    await waitFor(() => hidden(root, 'progress'));
    await new Promise(resolve => setTimeout(resolve, 240));
    const top = button.getBoundingClientRect().top;
    await userEvent.click(button);
    await waitFor(() => !hidden(root, 'progress'));
    expect(button.parentElement?.children).toHaveLength(1);
    expect(root.querySelector('.flower-turn-timing')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 240));
    expect(Math.abs(button.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    const internal = message(root, 'tool').querySelector<HTMLButtonElement>('button')!;
    internal.focus(); button.click();
    expect(document.activeElement).toBe(button);
    expect(message(root, 'final-a')).toBe(final);
  });
  it.each([1280, 390])('keeps a thinking-only reply stationary when it completes at %i pixels', async width => {
    const simple = (terminal: boolean) => current(terminal, {
      items: current(terminal).items!.filter(item => ['user', 'thinking', 'final-a'].includes(item.id)),
      turns: [turn({ ...(terminal ? { ended_at: '2026-10-11T12:00:00.400Z', work_duration_ms: 400, elapsed_ms: 400, waiting_ms: 0 } : { ended_at: undefined, outcome: undefined, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, final_boundary_complete: false }), intermediate_item_ids: [], final_item_ids: terminal ? ['final-a'] : [] })],
    });
    const { root, live } = await mount(simple(false));
    await page.viewport(width, 900);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const final = message(root, 'final-a');
    expect(root.querySelector('.flower-thinking-disclosure, [data-flower-message-id="thinking"]')).toBeNull();
    const top = final.getBoundingClientRect().top;
    const samples: number[] = [];
    let sampling = true;
    const sample = () => { samples.push(final.getBoundingClientRect().top); if (sampling) requestAnimationFrame(sample); };
    requestAnimationFrame(sample);
    live.push(simple(true));
    await new Promise(resolve => setTimeout(resolve, 350));
    sampling = false;
    expect(summary(root)).toBeNull();
    expect(root.querySelector('.flower-thinking-disclosure, [data-flower-message-id="thinking"]')).toBeNull();
    expect(message(root, 'final-a')).toBe(final);
    expect(Math.max(...samples.map(value => Math.abs(value - top)))).toBeLessThanOrEqual(1);
  });

  it.each([
    { reducedMotion: 'reduce', width: 1280, outcome: 'completed' },
    { reducedMotion: 'no-preference', width: 1280, outcome: 'completed' },
    { reducedMotion: 'reduce', width: 390, outcome: 'completed' },
    { reducedMotion: 'no-preference', width: 390, outcome: 'completed' },
    { reducedMotion: 'no-preference', width: 1280, outcome: 'failed' },
    { reducedMotion: 'no-preference', width: 1280, outcome: 'cancelled' },
    { reducedMotion: 'no-preference', width: 1280, outcome: 'interrupted' },
  ] as const)('keeps an existing final answer visible as a long turn folds: %o', async ({ reducedMotion, width, outcome }) => {
    await media.emulateMediaPreferences({ reducedMotion });
    const base = current();
    const initial = { ...base, items: base.items!.map(item => item.id === 'progress' ? { ...item, text: 'Substantial work already shown. '.repeat(250) } : item) };
    const { root, live } = await mount(initial);
    await page.viewport(width, 900);
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const final = message(root, 'final-a');
    await waitFor(() => Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop) <= 1);
    expect(viewport.scrollTop).toBeGreaterThan(viewport.clientHeight);
    const done = current(true, { last_outcome: outcome, items: initial.items!.map(item => ({ ...item, live: false })),
      turns: [turn({ outcome, final_item_ids: outcome === 'completed' ? ['final-a'] : [], final_boundary_complete: outcome === 'completed' })] });
    const measure = (time: number) => {
      const bounds = viewport.getBoundingClientRect();
      const rect = final.getBoundingClientRect();
      const prose = final.querySelector('p')!.getBoundingClientRect();
      return { time, state: messageRow(root, 'progress').querySelector('.flower-turn-row-viewport')!.getAttribute('data-state'),
        bottom: rect.bottom - bounds.top, top: rect.top - bounds.top, textBottom: prose.bottom - bounds.top,
        actions: Boolean(final.querySelector('.flower-answer-actions')), tail: parseFloat(viewport.style.getPropertyValue('--flower-reading-tail-space')) || 0 };
    };
    // Always include the live frame, even when completion lands before the next paint.
    const samples = [measure(performance.now())];
    live.push(done);
    for (let i = 0; i < 80; i++) {
      await new Promise<void>(resolve => requestAnimationFrame(time => {
        samples.push(measure(time));
        resolve();
      }));
      if (samples.length >= 3 && samples.slice(-3).every(sample => sample.state === 'closed')) break;
    }
    expect(message(root, 'final-a')).toBe(final);
    expect(samples.every(sample => sample.top >= 0 && sample.textBottom > sample.top && sample.bottom <= viewport.clientHeight + 1 && sample.tail === 0), JSON.stringify(samples)).toBe(true);
    if (outcome === 'completed') {
      expect(samples[0].actions).toBe(false);
      expect(samples.at(-1)!.actions).toBe(true);
    }
    expect(samples.at(-1)!.state).toBe('closed');
    if (reducedMotion === 'no-preference') {
      expect(samples.some(sample => sample.state === 'closing')).toBe(true);
      // The action bar extends the message below the prose on completion.
      // Track the same text edge throughout, and also the bar once mounted.
      const steps = samples.slice(1).map((sample, i) => ({ dt: sample.time - samples[i].time,
        delta: sample.textBottom - samples[i].textBottom, boxDelta: sample.bottom - samples[i].bottom,
        addedActions: sample.actions && !samples[i].actions }));
      expect(Math.max(...steps.filter(step => step.dt <= 25).flatMap(step => [Math.abs(step.delta), Math.abs(step.boxDelta)])), JSON.stringify(samples)).toBeLessThan(viewport.clientHeight / 5);
      expect(steps.every(step => step.delta <= 3 && (step.addedActions || step.boxDelta <= 3)), JSON.stringify(samples)).toBe(true);
      const lastMoving = samples.map(sample => sample.state).lastIndexOf('closing');
      // Bound the last normal frame independently of the preceding long fold.
      // A dropped frame is covered by the visibility and monotonicity checks.
      if (samples[lastMoving + 1].time - samples[lastMoving].time <= 25) {
        expect(Math.abs(samples[lastMoving + 1].bottom - samples[lastMoving].bottom)).toBeLessThanOrEqual(4);
      }
      const settled = samples.slice(lastMoving + 1);
      expect(Math.max(...settled.map(sample => Math.abs(sample.bottom - settled[0].bottom)))).toBeLessThanOrEqual(1);
    } else expect(samples.every(sample => sample.state !== 'closing')).toBe(true);
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: root, path: '__screenshots__/flower-fold-answer-' + width + '-' + reducedMotion + '-' + outcome + '.png' });
    summary(root)!.click();
    await waitFor(() => messageRow(root, 'progress').querySelector('.flower-turn-row-viewport')!.getAttribute('data-state') === 'open');
    const buttonTop = summary(root)!.getBoundingClientRect().top;
    summary(root)!.click();
    await waitFor(() => messageRow(root, 'progress').querySelector('.flower-turn-row-viewport')!.getAttribute('data-state') === 'closed');
    expect(Math.abs(summary(root)!.getBoundingClientRect().top - buttonTop)).toBeLessThanOrEqual(1);
  });

  it('folds completed live activity without a terminal-frame jump', async () => {
    const active = current(false);
    const progressText = 'Earlier progress remains readable while the final answer streams. '.repeat(180);
    const initial = { ...active, items: active.items!.filter(item => item.id !== 'tool').map(item => item.id === 'progress' ? { ...item, text: progressText } : item) };
    const { root, live } = await mount(initial);
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const final = message(root, 'final-a');
    await waitFor(() => Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop) <= 1);
    const samples: { time: number; top: number; state: string | null }[] = [];
    const processBody = () => root.querySelector<HTMLElement>('[data-flower-turn-process="true"] .flower-turn-row-viewport');
    const sample = (time: number) => {
      samples.push({ time, top: final.getBoundingClientRect().top, state: processBody()?.getAttribute('data-state') ?? null });
    };
    await new Promise<void>(resolve => requestAnimationFrame(time => { sample(time); resolve(); }));
    const done = current(true, { items: current(true).items!.filter(item => item.id !== 'final-b').map(item => ({ ...item, ...(item.id === 'progress' ? { text: progressText } : {}), live: false })),
      turns: [turn({ final_item_ids: ['final-a'] })] });
    live.push(done);
    for (let index = 0; index < 70; index++) {
      await new Promise<void>(resolve => requestAnimationFrame(time => { sample(time); resolve(); }));
      if (processBody()?.getAttribute('data-state') === 'closed') break;
    }
    expect(message(root, 'final-a')).toBe(final);
    expect(Boolean(message(root, 'tool'))).toBe(true);
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(samples.length).toBeGreaterThan(1);
    expect(samples.some(sample => sample.state === 'closing')).toBe(true);
    expect(processBody()?.getAttribute('data-state')).toBe('closed');
    const deltas = samples.slice(1).map((sample, index) => ({ delta: Math.abs(sample.top - samples[index].top), elapsed: sample.time - samples[index].time }));
    expect(Math.max(...deltas.filter(step => step.elapsed <= 25).map(step => step.delta)), JSON.stringify(samples)).toBeLessThan(viewport.clientHeight / 6);
    expect(parseFloat(viewport.style.getPropertyValue('--flower-reading-tail-space')) || 0).toBe(0);
    expect(Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop)).toBeLessThanOrEqual(1);
  });

  it('shows one failure explanation while preserving older failed-turn status', async () => {
    const done = current(true);
    const oldItems = done.items!.filter((item) => item.id === 'user').map((item) => ({ ...item, id: 'old-user', turn_id: 'old-turn', run_id: 'old-run' }));
    const { root } = await mount(current(true, {
      last_outcome: 'failed', run_error_code: 'provider_server_error', error: 'The model provider returned a server error.',
      run_error_detail: JSON.stringify({ provider: 'openai', http_status: 500, message: 'The model is overloaded.' }),
      items: [...oldItems, ...done.items!],
      turns: [turn({ turn_id: 'old-turn', run_id: 'old-run', outcome: 'failed', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false }), turn({ outcome: 'failed', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })],
    }));
    await waitFor(() => Boolean(root.querySelector('.flower-error-card')));
    expect(root.querySelectorAll('.flower-error-card')).toHaveLength(1);
    expect(root.querySelector('[data-flower-turn-id="turn"] .flower-turn-ended')).toBeNull();
    expectEndedPresentation(root.querySelector<HTMLElement>('[data-flower-turn-id="old-turn"] .flower-turn-ended')!, 'Redi could not complete this turn.');
    expect((await openReplyDetails(root)).textContent).toContain('The model is overloaded.');
  });
  it.each(['failed', 'interrupted'] as const)('retains closed %s diagnostics without changing timeline layout', async outcome => {
    const detail = JSON.stringify({ provider: 'openai', http_status: 503, message: 'Provider unavailable', original_body_text: '<script>untrusted</script>\n' + 'long diagnostic '.repeat(500) });
    const error = { code: 'provider_server_error', message: 'Provider unavailable', detail };
    const stopped = current(true, { last_outcome: outcome, run_error_code: error.code, error: error.message, run_error_detail: detail,
      turns: [{ ...turn({ outcome, final_item_ids: [], final_boundary_complete: false }), has_failure: true }],
    });
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    onTestFinished(() => clipboard.mockRestore());
    const loadTurnError = vi.fn(async () => error);
    const retryThread = vi.fn(async () => undefined);
    const { root, live } = await mount(stopped, undefined, { loadTurnError, retryThread });
    expect(loadTurnError).not.toHaveBeenCalled();
    expect(root.querySelectorAll('.flower-run-error')).toHaveLength(1);
    const active = root.querySelector<HTMLElement>('.flower-run-error')!;
    const status = active.querySelector<HTMLElement>('.flower-failure-label')!;
    const details = active.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!;
    expect(status?.textContent).toBe('Model service unavailable');
    const retry = [...active.querySelectorAll('button')].find(button => button.textContent === 'Retry reply')!;
    expect([...active.querySelectorAll('button')].filter(button => button.checkVisibility())).toEqual([retry, details]);
    expect(retry.offsetLeft - status.offsetLeft - status.offsetWidth).toBeLessThanOrEqual(16);
    expect((await openReplyDetails(active)).querySelector('pre')?.innerText).toBe(detail);
    await closeReplyDetails();
    if (outcome === 'failed') {
      retry.click(); retry.click();
      await waitFor(() => retryThread.mock.calls.length === 1);
    }
    const next = { ...continued(stopped), error: undefined, run_error_code: undefined, run_error_detail: undefined };
    live.push(next);
    await waitFor(() => Boolean(message(root, 'next-user')));
    const check = async () => {
      const trigger = root.querySelector<HTMLButtonElement>('[data-flower-turn-id="turn"] .flower-turn-error-trigger')!;
      expect(trigger).not.toBeNull();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('.flower-turn-error-detail')).toBeNull();
      await page.viewport(390, 900);
      const notice = trigger.closest<HTMLElement>('.flower-turn-ended')!;
      expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
      expect(notice.querySelectorAll('button')).toHaveLength(1);
      expect(notice.querySelector('.flower-turn-ended-icon')).toBeNull();
      expect(notice.querySelector('.flower-failure-label')?.textContent).toBe(outcome === 'failed' ? 'Redi could not complete this turn.' : 'This turn was interrupted.');
      const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
      const height = transcript.scrollHeight;
      const calls = loadTurnError.mock.calls.length;
      trigger.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => Boolean(document.querySelector('.flower-turn-error-detail')));
      expect(loadTurnError).toHaveBeenCalledTimes(calls + 1);
      expect(loadTurnError).toHaveBeenLastCalledWith('process', 'turn', 'run', expect.any(AbortSignal));
      const dialog = document.querySelector<HTMLElement>('.flower-turn-error-dialog')!;
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(dialog.textContent).toContain(error.message);
      expect(dialog.querySelector('pre')!.textContent).toBe(detail);
      expect(dialog.querySelector('script')).toBeNull();
      expect(transcript.scrollHeight).toBe(height);
      const copyButton = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(button => button.innerText === 'Copy details')!;
      expect(copyButton.innerText).toBe('Copy details');
      copyButton.click();
      await waitFor(() => clipboard.mock.calls.length > 0);
      expect(clipboard).toHaveBeenLastCalledWith(detail);
      expect(root.querySelectorAll('.flower-run-error')).toHaveLength(0);
      expect(root.querySelector('[data-flower-turn-id="next"] .flower-turn-error-trigger')).toBeNull();
      expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
      if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: dialog, path: `__screenshots__/flower-historical-${outcome}.png` });
      await userEvent.keyboard('{Escape}');
      await waitFor(() => trigger.getAttribute('aria-expanded') === 'false');
      await waitFor(() => document.activeElement === trigger);
      expect(transcript.scrollHeight).toBe(height);
      expect(document.querySelector('.flower-turn-error-detail')).toBeNull();
    };
    await check();
    await page.viewport(1280, 900);
    await waitFor(() => Boolean(root.querySelector('[data-thread-id="peer"] button')));
    root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
    await waitFor(() => !message(root, 'next-user'));
    root.querySelector<HTMLButtonElement>('[data-thread-id="process"] button')!.click();
    await waitFor(() => Boolean(message(root, 'next-user')));
    await check();
  });
  it('localizes historical reply ownership failures and copies evidence without retrying', async () => {
    const stopped = current(true, { turns: [turn({ outcome: 'failed', has_failure: true, final_item_ids: [], final_boundary_complete: false })] });
    const copy = createLocalizedFlowerSurfaceCopy(createTestI18nHelpers('zh-CN') as unknown as FlowerSurfaceTranslator);
    const detail = JSON.stringify({ failure_code: 'storage', reason: 'final_response_ownership' });
    const loadTurnError = vi.fn(async () => ({ code: 'floret_authority_consistency_failed', message: 'private failure', detail }));
    const retryThread = vi.fn(async () => {});
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    onTestFinished(() => clipboard.mockRestore());
    const { root } = await mount(continued(stopped), copy, { loadTurnError, retryThread });
    root.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!.click();
    await waitFor(() => document.querySelector('.flower-turn-error-detail')?.textContent === detail);
    const dialog = document.querySelector<HTMLElement>('.flower-turn-error-dialog')!;
    expect(dialog.innerText).toContain(copy.chat.runErrors.floretAuthorityConsistencyFailed);
    expect(dialog.innerText).not.toContain(copy.chat.runErrors.storageFailed);
    expect(dialog.innerText).not.toContain(copy.chat.retryReply);
    expect(dialog.innerText).not.toContain('private failure');
    [...dialog.querySelectorAll('button')].find(button => button.innerText === copy.chat.runErrorCopyDetails)!.click();
    await waitFor(() => clipboard.mock.calls.length === 1);
    expect(clipboard).toHaveBeenCalledWith(detail);
    expect(retryThread).not.toHaveBeenCalled();
  });

  it('reads diagnostics only while open and retries a failed read explicitly', async () => {
    const stopped = current(true, { turns: [turn({ outcome: 'failed', has_failure: true, final_item_ids: [], final_boundary_complete: false })] });
    const copy = createLocalizedFlowerSurfaceCopy(createTestI18nHelpers('zh-CN') as unknown as FlowerSurfaceTranslator);
    const loadTurnError = vi.fn<NonNullable<FlowerSurfaceAdapter['loadTurnError']>>()
      .mockImplementationOnce(async (_thread, _turn, _run, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ code: 'provider_server_error', message: 'Original failure', detail: 'retained diagnostic' });
    const { root } = await mount(continued(stopped), copy, { loadTurnError });
    const trigger = root.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!;
    expect(trigger.textContent).toBe(copy.chat.runErrorDetails);
    expect(loadTurnError).not.toHaveBeenCalled();
    trigger.click();
    await waitFor(() => loadTurnError.mock.calls.length === 1);
    const signal = loadTurnError.mock.calls[0][3];
    await userEvent.keyboard('{Escape}');
    await waitFor(() => signal.aborted);
    trigger.click();
    await waitFor(() => Boolean(document.querySelector('.flower-turn-error-dialog [role="alert"]')));
    expect(loadTurnError).toHaveBeenCalledTimes(2);
    const retry = Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-turn-error-dialog button')).find(button => button.textContent === copy.chat.toolActivity.reloadDetails)!;
    retry.click();
    await waitFor(() => document.querySelector('.flower-turn-error-detail')?.textContent === 'retained diagnostic');
    expect(loadTurnError).toHaveBeenCalledTimes(3);
    await userEvent.keyboard('{Escape}');
  });
  it('retains the interruption label when the generic failure notice is hidden', async () => {
    const { root } = await mount(current(true, {
      last_outcome: 'interrupted', run_error_code: 'floret_turn_interrupted', error: 'Runtime interrupted.',
      turns: [turn({ outcome: 'interrupted', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })],
    }));
    expect(root.querySelector('.flower-error-card')).toBeNull();
    expectEndedPresentation(root.querySelector<HTMLElement>('[data-flower-turn-id="turn"] .flower-turn-ended')!, 'This turn was interrupted.');
  });
  it.each(['failed', 'cancelled', 'interrupted'] as const)('automatically folds %s work and keeps partial output visible', async (outcome) => {
    const { root, live } = await mount();
    expect(messageRow(root, 'thinking')).toBeNull();
    expect(hidden(root, 'tool')).toBe(false);
    live.push(current(true, { last_outcome: outcome, turns: [turn({ outcome, intermediate_item_ids: ['progress'], final_item_ids: [], final_boundary_complete: false })] }));
    const outcomeNotice = () => root.querySelector(outcome === 'cancelled' ? '.flower-turn-ended' : '.flower-run-error');
    await waitFor(() => Boolean(outcomeNotice()));
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    expect(messageRow(root, 'thinking')).toBeNull();
    expect(hidden(root, 'tool')).toBe(true);
    expect(hidden(root, 'progress')).toBe(true);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(outcomeNotice()?.textContent).toBeTruthy();
    expect(root.querySelectorAll('.flower-run-error')).toHaveLength(outcome === 'cancelled' ? 0 : 1);
  });
  it.each(['failed', 'cancelled', 'interrupted'] as const)('preserves expanded %s work when a newer ordinary turn starts', async outcome => {
    const stopped = current(true, { last_outcome: outcome, turns: [turn({ outcome, final_item_ids: [], final_boundary_complete: false })] });
    const { root, live } = await mount(stopped);
    summary(root)!.click();
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('true');
    const partial = message(root, 'final-a');
    live.push(continued(stopped));
    await waitFor(() => Boolean(message(root, 'next-user')));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('true');
    expect(messageRow(root, 'thinking')).toBeNull();
    expect(hidden(root, 'tool')).toBe(false);
    expect(hidden(root, 'progress')).toBe(false);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(hidden(root, 'next-user')).toBe(false);
    expect(message(root, 'final-a')).toBe(partial);
    expect(root.querySelector('.flower-turn-ended')).not.toBeNull();
    summary(root)!.click();
    expect(hidden(root, 'tool')).toBe(true);
  });
  it.each(['selection', 'focus', 'tool', 'pointer', 'keyboard', 'menu', 'reading', 'manual-open', 'manual-collapse'] as const)('preserves %s inspection or choice when abnormal work becomes historical', async protection => {
    const stopped = current(true, { last_outcome: 'failed', turns: [turn({ outcome: 'failed', final_item_ids: [], final_boundary_complete: false })] });
    const { root, live } = await mount(stopped);
    summary(root)!.click();
    await waitFor(() => !hidden(root, 'progress'));
    const process = message(root, 'progress');
    if (protection === 'selection') {
      (document.activeElement as HTMLElement | null)?.blur();
      const range = document.createRange(); range.selectNodeContents(process);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    } else if (protection === 'focus') { process.tabIndex = 0; process.focus(); }
    else if (protection === 'tool') message(root, 'tool').querySelector<HTMLButtonElement>('button')!.click();
    else if (protection === 'pointer') process.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    else if (protection === 'keyboard') process.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
    else if (protection === 'menu') {
      process.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      const menu = document.createElement('div'); menu.setAttribute('role', 'menu'); root.append(menu);
    } else if (protection === 'reading') await inspectTranscript(root);
    else { summary(root)!.click(); if (protection === 'manual-open') summary(root)!.click(); }
    live.push(continued(stopped));
    await waitFor(() => Boolean(message(root, 'next-user')));
    const expanded = protection !== 'manual-collapse';
    expect(summary(root)?.getAttribute('aria-expanded')).toBe(String(expanded));
    expect(hidden(root, 'progress')).toBe(!expanded);
    expect(message(root, 'progress')).toBe(process);
    document.getSelection()?.removeAllRanges();
    (document.activeElement as HTMLElement | null)?.blur();
    root.querySelector('[role="menu"]')?.remove();
    process.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    process.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
    live.push({ ...live.current(), view_version: 4 });
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe(String(expanded));
    root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="m1"]')));
    root.querySelector<HTMLButtonElement>('[data-thread-id="process"] button')!.click();
    await waitFor(() => Boolean(summary(root)));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe(String(expanded));
    if (expanded) summary(root)!.click();
    expect(hidden(root, 'progress')).toBe(true);
  });
  it('folds Goal tools and owned changes while keeping independent edits and the Goal editor reachable', async () => {
    const done = current(true);
    const goal = { version: 2, text: 'Verify the deployment', status: 'completed' as const, actor: 'model' as const };
    const items = [
      { id: 'independent-goal', kind: 'goal' as const, goal: { goal: { ...goal, version: 1, actor: 'user' as const, status: 'active' as const }, operation: 'set' as const, actor: 'user' as const, at: '2026-10-11T11:59:00Z' } },
      done.items![0],
      { id: 'goal-set', turn_id: 'turn', run_id: 'run', kind: 'goal' as const, goal: { goal: { ...goal, status: 'active' as const }, operation: 'set' as const, actor: 'model' as const, at: '2026-10-11T12:00:00Z' } },
      ...done.items!.slice(1, 4).map(item => item.kind === 'tool' ? { ...item, activity: { item_id: 'tool', tool_id: 'tool', tool_name: 'goal', kind: 'tool', status: 'success', presentation: { label: 'Review Goal', renderer: 'structured', payload: { goal: { operation: 'review', outcome: 'completed', text: 'Verify the deployment', evidence: 'Deployment verified' } } } } } : item),
      { id: 'goal-completed', turn_id: 'turn', run_id: 'run', kind: 'goal' as const, goal: { goal, operation: 'completed' as const, actor: 'model' as const, at: '2026-10-11T12:02:38Z' } },
      ...done.items!.slice(4),
    ].map((item, index) => ({ ...item, ordinal: index + 1 }));
    const { root, live } = await mount({ ...done, items, goal });
    const final = message(root, 'final-a');
    expect(root.querySelectorAll('[data-flower-goal-change]')).toHaveLength(1);
    expect(['goal-set', 'goal-completed'].every(id => hidden(root, id))).toBe(true);
    expect(hidden(root, 'tool')).toBe(true);
    expect(message(root, 'user').compareDocumentPosition(summary(root)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root.querySelector('.flower-goal-tag')).toBeNull();
    const nextGoal = { version: 3, text: 'Verify the next deployment', status: 'active' as const, actor: 'user' as const };
    live.push({ ...done, items, goal: nextGoal, view_version: 3 });
    await waitFor(() => Boolean(root.querySelector('.flower-goal-tag')));
    const editor = root.querySelector<HTMLButtonElement>('.flower-goal-tag')!;
    expect(editor.closest('[inert], [aria-hidden="true"]')).toBeNull();
    editor.click();
    await waitFor(() => Boolean(document.querySelector('.flower-goal-input')));
    expect(document.querySelector('.flower-goal-input')?.closest('[inert], [aria-hidden="true"]')).toBeNull();
    await userEvent.keyboard('{Escape}');
    summary(root)!.click();
    await waitFor(() => root.querySelectorAll('[data-flower-goal-change]').length === 3);
    const tool = message(root, 'tool');
    tool.querySelector<HTMLButtonElement>('button')!.click();
    const details = tool.querySelector('[aria-expanded="true"]');
    expect(details).not.toBeNull();
    summary(root)!.click();
    live.push({ ...done, items, goal: nextGoal, view_version: 4 });
    await waitFor(() => hidden(root, 'tool'));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    summary(root)!.click();
    await waitFor(() => Boolean(message(root, 'tool')));
    expect(message(root, 'tool').querySelector('[aria-expanded="true"]')).not.toBeNull();
    expect(message(root, 'final-a')).toBe(final);
  });
  it('does not supersede the latest failed turn for context compaction', async () => {
    const stopped = current(true, { last_outcome: 'failed', turns: [turn({ outcome: 'failed', final_item_ids: [], final_boundary_complete: false })] });
    const { root, live } = await mount(stopped);
    live.push({ ...stopped, view_version: 3, turns: [...stopped.turns!, turn({ turn_id: 'compact', run_id: 'compact-run', kind: 'context_compaction', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })] });
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(hidden(root, 'progress')).toBe(true);
  });
  it.each(['selection', 'focus', 'tool', 'pointer', 'keyboard', 'menu', 'reading'] as const)('protects %s inspection once at completion', async (protection) => {
    const { root, live } = await mount();
    const process = message(root, 'progress');
    let pointer: PointerEvent | undefined;
    if (protection === 'selection') {
      (document.activeElement as HTMLElement | null)?.blur();
      const range = document.createRange(); range.selectNodeContents(process);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      expect(document.getSelection()?.toString()).toContain('Intermediate progress report.');
    } else if (protection === 'focus') {
      const button = message(root, 'tool').querySelector<HTMLButtonElement>('button')!; button.focus();

    } else if (protection === 'tool') {
      message(root, 'tool').querySelector<HTMLButtonElement>('button')!.click();
    } else if (protection === 'pointer') {
      pointer = new PointerEvent('pointerdown', { bubbles: true, pointerId: 42 }); process.dispatchEvent(pointer);
    } else if (protection === 'keyboard') {
      process.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
    } else if (protection === 'menu') {
      process.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      const menu = document.createElement('div'); menu.setAttribute('role', 'menu'); root.append(menu);
    } else {
      await inspectTranscript(root);
    }
    live.push(current(true));
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'true');
    expect(hidden(root, 'progress')).toBe(false);
    expect(messageRow(root, 'thinking')).toBeNull();
    expect(root.textContent).not.toContain('Inspecting the evidence.');
    if (protection === 'tool') expect(message(root, 'tool').querySelector('[aria-expanded="true"]')).not.toBeNull();
    if (protection === 'selection') expect(document.getSelection()?.toString()).toContain('Intermediate progress report.');
    if (pointer) document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 42 }));
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' })); root.querySelector('[role="menu"]')?.remove();
    document.getSelection()?.removeAllRanges(); (document.activeElement as HTMLElement | null)?.blur();
    live.push(current(true, { view_version: 3 }));
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('true');
  });
  it('preserves an inspected tool through completion and outer folding without exposing reasoning', async () => {
    const { root, live } = await mount();
    const inspected = message(root, 'tool').querySelector<HTMLButtonElement>('button.flower-activity-inline-button')!;
    inspected.click();
    await waitFor(() => inspected.getAttribute('aria-expanded') === 'true');
    const checkInspection = () => {
      expect(message(root, 'tool').querySelector('button.flower-activity-inline-button')).toBe(inspected);
      expect(inspected.getAttribute('aria-expanded')).toBe('true');
      expect(messageRow(root, 'thinking')).toBeNull();
    };
    (document.activeElement as HTMLElement | null)?.blur();
    live.push(current(true));
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'true');
    checkInspection();
    summary(root)!.click();
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => !inspected.checkVisibility());
    summary(root)!.click();
    await waitFor(() => inspected.checkVisibility());
    checkInspection();
    live.push(current(true, { view_version: 3 }));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    checkInspection();
  });
  it('preserves manual disclosure across chat selection and complete detail replacement', async () => {
    const { root, live } = await mount(current(true));
    summary(root)!.click();
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('true');
    root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="m1"]')));
    root.querySelector<HTMLButtonElement>('[data-thread-id="process"] button')!.click();
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'true');
    live.push(current(true, { view_version: 3 }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('true');
  });
  it('keeps the conclusion anchored when process above the reader completes', async () => {
    const initial = current();
    const content = initial.items!.map((item) => item.id === 'progress'
      ? { ...item, text: Array.from({ length: 90 }, (_, i) => `Process line ${i}.`).join('\n\n') }
      : item.id === 'final-a' ? { ...item, text: Array.from({ length: 80 }, (_, i) => `Conclusion paragraph ${i}.`).join('\n\n') } : item);
    const { root, live } = await mount({ ...initial, items: content });
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const final = message(root, 'final-a');
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    viewport.scrollTop += final.getBoundingClientRect().top - viewport.getBoundingClientRect().top + 24;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(message(root, 'progress').getBoundingClientRect().bottom).toBeLessThan(viewport.getBoundingClientRect().top);
    const top = final.getBoundingClientRect().top;
    live.push({ ...current(true), items: [...content.map((item) => ({ ...item, live: false })), current(true).items!.at(-1)!] });
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    expect(messageRow(root, 'thinking')).toBeNull();
    await waitFor(() => ['progress', 'tool'].every(id =>
      messageRow(root, id).querySelector('.flower-turn-row-viewport')?.getAttribute('data-state') === 'closed'));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(Math.abs(final.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    expect(message(root, 'final-a')).toBe(final);
  });
  it('collapses historical stopped work independently of the latest successful turn', async () => {
    const done = current(true);
    const oldItems = done.items!.filter((item) => !item.id.startsWith('final-')).map((item) => ({ ...item, id: `old-${item.id}`, turn_id: 'old-turn', run_id: 'old-run' }));
    const { root } = await mount({ ...done, items: [...oldItems, ...done.items!], turns: [turn({ turn_id: 'old-turn', run_id: 'old-run', outcome: 'cancelled', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false }), turn()] });
    expect(root.querySelectorAll('.flower-turn-summary-button')).toHaveLength(2);
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(messageRow(root, 'old-thinking')).toBeNull();
    expect(hidden(root, 'old-tool')).toBe(true);
    expect(hidden(root, 'old-progress')).toBe(false);
    expectEndedPresentation(root.querySelector<HTMLElement>('.flower-turn-ended')!, 'Stopped');
    expect(hidden(root, 'progress')).toBe(true);
  });
  it.each(['history', 'live'] as const)('folds resolved clarification receipts with %s work while keeping the request and final visible', async source => {
    const done = current(true);
    const receipt = { id: 'answer', turn_id: 'turn', run_id: 'run', ordinal: 4, kind: 'interaction' as const, interaction: {
      id: 'answer', turn_id: 'turn', run_id: 'run', kind: 'input' as const, resolved: true,
      input: { summary: 'Choose a route', questions: [{ id: 'route', kind: 'write' as const, prompt: 'Which route?' }] },
      resolution: { accepted: true, input: { route: 'Scenic' } },
    } };
    const terminal = { ...done, items: [...done.items!.slice(0, 4), receipt, ...done.items!.slice(4)].map((item, index) => ({ ...item, ordinal: index + 1, ...(item.id === 'user' ? { attachments: [{ name: 'notes.txt', mime_type: 'text/plain', size_bytes: 7 }] } : {}) })) };
    const { root, live } = await mount(source === 'history' ? terminal : current(false, { items: terminal.items }));
    if (source === 'live') {
      expect(hidden(root, 'answer')).toBe(false);
      expect(message(root, 'answer').textContent).toContain('Scenic');
      live.push(terminal);
    }
    await waitFor(() => hidden(root, 'answer'));
    expect(hidden(root, 'user')).toBe(false);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(hidden(root, 'final-b')).toBe(false);
    expect(message(root, 'user').textContent).toContain('notes.txt');
    summary(root)!.click();
    await waitFor(() => !hidden(root, 'answer'));
    expect(message(root, 'answer').textContent).toContain('Which route?');
    expect(message(root, 'answer').textContent).toContain('Scenic');
  });
  it.each(['reduce', 'no-preference'] as const)('folds answered interactions with the turn and restores nested choices with %s motion', async reducedMotion => {
    await media.emulateMediaPreferences({ reducedMotion });
    const done = current(true);
    const sourceTool = done.items!.find((item) => item.id === 'tool')!;
    const toolItem = (id: string, ordinal: number, status: 'success' | 'error' = 'success') => ({
      ...sourceTool,
      id,
      ordinal,
      activity: {
        ...sourceTool.activity!,
        item_id: id,
        tool_id: id,
        status,
        severity: status === 'error' ? 'error' : 'quiet',
      },
    });
    const receipt = { id: 'answer', turn_id: 'turn', run_id: 'run', ordinal: 4, kind: 'interaction' as const, interaction: {
      id: 'input-1', turn_id: 'turn', run_id: 'run', kind: 'input' as const, resolved: true,
      input: { summary: 'Choose a route', questions: [{ id: 'route', kind: 'write' as const, prompt: 'Which route?' }] },
      resolution: { accepted: true, input: { route: 'Scenic' } },
    } };
    const initial = current(true, {
      last_outcome: 'interrupted',
      turns: [turn({ outcome: 'interrupted', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })],
      items: [
        { ...done.items!.find((item) => item.id === 'user')!, ordinal: 1 },
        toolItem('before-one', 2), toolItem('before-two', 3), receipt,
        toolItem('after-one', 5), toolItem('after-two', 6, 'error'),
        { ...done.items!.find((item) => item.id === 'final-a')!, ordinal: 7, text: 'The run stopped after the response.' },
      ],
    });
    const { root } = await mount(initial);
    const overview = () => summary(root);
    const toolGroups = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle')];
    await waitFor(() => overview()?.getAttribute('aria-expanded') === 'false');
    expect(hidden(root, 'answer')).toBe(true);
    expect(hidden(root, 'final-a')).toBe(false);
    overview()!.click();
    await waitFor(() => overview()?.textContent?.includes('4 tool calls') === true && toolGroups().length === 2
      && toolGroups().every((button) => button.getAttribute('aria-expanded') === 'false'));

    expect(summary(root)?.getAttribute('aria-expanded')).toBe('true');
    expect(overview()?.textContent).toContain('1 user response');
    expect(overview()?.textContent).toContain('1 failed');
    expect(hidden(root, 'before-one')).toBe(false);
    expect(hidden(root, 'after-one')).toBe(false);
    expect(hidden(root, 'answer')).toBe(false);
    expect(message(root, 'answer').textContent).toContain('Scenic');
    expect(messageRow(root, 'answer').dataset.flowerInputCheckpoint).toBe('true');
    expect(messageRow(root, 'before-two').compareDocumentPosition(messageRow(root, 'answer')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(messageRow(root, 'answer').compareDocumentPosition(messageRow(root, 'after-one')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    toolGroups()[0]!.click();
    await waitFor(() => toolGroups()[0]?.getAttribute('aria-expanded') === 'true');
    expect(toolGroups()[1]?.getAttribute('aria-expanded')).toBe('false');
    expect(message(root, 'before-one')).not.toBeNull();
    const afterSequence = message(root, 'after-one')?.querySelector('.flower-tool-sequence-viewport');
    expect(afterSequence?.getAttribute('aria-hidden')).toBe('true');
    expect(afterSequence?.hasAttribute('inert')).toBe(true);

    await userEvent.click(page.elementLocator(summary(root)!));
    await waitFor(() => hidden(root, 'before-one') && hidden(root, 'after-one') && hidden(root, 'answer'));
    const answerViewport = messageRow(root, 'answer').querySelector<HTMLElement>('.flower-turn-row-viewport')!;
    expect(answerViewport.hasAttribute('inert')).toBe(true);
    await waitFor(() => answerViewport.getAttribute('data-state') === 'closed');
    expect(messageRow(root, 'answer').getBoundingClientRect().height).toBe(0);
    expect(hidden(root, 'user')).toBe(false);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(message(root, 'answer').textContent).toContain('Scenic');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => !hidden(root, 'before-one') && !hidden(root, 'after-one') && !hidden(root, 'answer'));
    expect(answerViewport.hasAttribute('inert')).toBe(false);
    expect(message(root, 'answer').textContent).toContain('Which route?');
    expect(message(root, 'answer').textContent).toContain('Scenic');
    expect(toolGroups()[0]?.getAttribute('aria-expanded')).toBe('true');
    expect(toolGroups()[1]?.getAttribute('aria-expanded')).toBe('false');
    await page.viewport(390, 844);
    const label = overview()!.querySelector<HTMLElement>('span')!;
    expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(root.getBoundingClientRect().right + 1);
  });
  it('folds continuation-run tools and answered checkpoints together', async () => {
    const done = current(true);
    const sourceUser = done.items!.find((item) => item.id === 'user')!;
    const sourceTool = done.items!.find((item) => item.id === 'tool')!;
    const toolItem = (id: string, ordinal: number, runID: string, status: 'success' | 'error' = 'success') => ({
      ...sourceTool, id, turn_id: 'turn', run_id: runID, ordinal,
      activity: {
        ...sourceTool.activity!, item_id: id, tool_id: id, status,
        severity: status === 'error' ? 'error' : 'quiet',
      },
    });
    const receipt = { id: 'answer', turn_id: 'turn', run_id: 'run-a', ordinal: 4, kind: 'interaction' as const, interaction: {
      id: 'input-1', turn_id: 'turn', run_id: 'run-a', kind: 'input' as const, resolved: true,
      input: { summary: 'Choose a route', questions: [{ id: 'route', kind: 'write' as const, prompt: 'Which route?' }] },
      resolution: { accepted: true, input: { route: 'Scenic' } },
    } };
    const initial = current(true, {
      run_id: 'run-b', last_outcome: 'interrupted',
      turns: [turn({ run_id: 'run-b', outcome: 'interrupted', intermediate_item_ids: ['old-intro'], final_item_ids: [], final_boundary_complete: false })],
      items: [
        { ...sourceUser, run_id: 'run-a', ordinal: 1 },
        { id: 'old-intro', kind: 'assistant' as const, turn_id: 'turn', run_id: 'run-a', ordinal: 2, text: 'Opening before the interaction.' },
        { id: 'old-goal', kind: 'goal' as const, turn_id: 'turn', run_id: 'run-a', ordinal: 3, goal: { actor: 'model' as const, operation: 'set' as const, at: '2026-10-11T12:00:00Z', goal: { version: 1, text: 'Inspect the route', status: 'active' as const, actor: 'model' as const } } },
        toolItem('before-one', 2, 'run-a'), toolItem('before-two', 3, 'run-a'), receipt,
        toolItem('after-one', 5, 'run-b'), toolItem('after-two', 6, 'run-b', 'error'),
        { ...done.items!.find((item) => item.id === 'final-a')!, turn_id: 'turn', run_id: 'run-b', ordinal: 7,
          text: 'The run stopped after the response.' },
      ].map((item, index) => ({ ...item, ordinal: index + 1 })),
    });
    const { root } = await mount(initial);
    const overview = () => summary(root);
    const toolGroups = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle')];
    await waitFor(() => overview()?.getAttribute('aria-expanded') === 'false');
    expect(hidden(root, 'answer')).toBe(true);
    overview()!.click();
    await waitFor(() => overview()?.textContent?.includes('4 tool calls') === true && toolGroups().length === 2
      && toolGroups().every((button) => button.getAttribute('aria-expanded') === 'false'));
    expect(overview()?.textContent).toContain('1 user response');
    expect(overview()?.textContent).toContain('1 failed');
    expect(message(root, 'answer').textContent).toContain('Scenic');
    expect(messageRow(root, 'answer').dataset.flowerInputCheckpoint).toBe('true');
    expect(message(root, 'before-one')).not.toBeNull();
    expect(message(root, 'after-one')).not.toBeNull();
    expect(overview()!.closest('.flower-turn-row')).toBe(messageRow(root, 'user'));
    overview()!.click();
    await waitFor(() => overview()?.getAttribute('aria-expanded') === 'false');
    expect(hidden(root, 'old-intro')).toBe(true);
    expect(hidden(root, 'old-goal')).toBe(true);
    expect(hidden(root, 'answer')).toBe(true);
    overview()!.click();
    await waitFor(() => overview()?.getAttribute('aria-expanded') === 'true');
    expect(hidden(root, 'old-intro')).toBe(false);
    expect(hidden(root, 'old-goal')).toBe(false);
    expect(hidden(root, 'answer')).toBe(false);
    expect(message(root, 'answer').textContent).toContain('Scenic');
  });
  it.each(['canonical', 'legacy'] as const)('defaults %s child work to collapsed while preserving the parent background entry', async (history) => {
    await page.viewport(1280, 900);
    const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'process', status: 'completed' });
    const parent = thread({ thread_id: 'parent', subagents: [child] });
    const live = liveStream(liveBootstrap(parent).current);
    live.envelope({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [parent] });
    const root = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [parent]),
      loadThread: vi.fn(async () => liveBootstrap(parent, 1)), connectLiveStream: live.connect,
      loadSubagentDetail: vi.fn(async () => ({ summary: child, current: current(true, history === 'legacy'
        ? { turns: [turn({ intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })] } : {}) })) });
    root.style.height = '780px';
    await waitFor(() => Boolean(root.querySelector('[data-thread-id="parent"] button')));
    root.querySelector<HTMLButtonElement>('[data-thread-id="parent"] button')!.click();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="m1"]')));
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: 'parent', child_change: { thread_id: child.thread_id, summary: child, count: 1 } });
    await openThreadStatus(root);
    await waitFor(() => Boolean(root.querySelector('[data-flower-subagent-count="1"]')));
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-row="0"]')));
    document.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!.click();
    await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-transcript .flower-turn-summary-button')));
    const detail = document.querySelector<HTMLElement>('.flower-subagent-detail-transcript')!;
    expect(summary(detail)?.getAttribute('aria-expanded')).toBe('false');
    expect(messageRow(detail, 'thinking')).toBeNull();
    expect(hidden(detail, 'progress')).toBe(history === 'canonical'); expect(hidden(detail, 'final-a')).toBe(false);
    const final = message(detail, 'final-a'); summary(detail)!.click();
    expect(message(detail, 'final-a')).toBe(final);
    expect(root.querySelector('[data-flower-subagent-row]')).not.toBeNull();
  });
  it('loads successful history collapsed without an initial animation', async () => {
    const common = { turn_id: 'turn', run_id: 'run', revision: 1, created_at: turn().started_at };
    const question: ReadingNode = { ...common, key: { kind: 'item', id: 'question' }, item: { kind: 'user', text: 'Original request', canonical_ordinal: 1 } };
    const process: ReadingNode = { ...common, key: { kind: 'process', id: 'turn' } };
    const intermediate: ReadingNode = { ...common, key: { kind: 'item', id: 'progress' }, item: { kind: 'assistant', text: 'Working on it', canonical_ordinal: 2 } };
    const final: ReadingNode = { ...common, key: { kind: 'item', id: 'final-a' }, item: { kind: 'assistant', text: 'Final answer', canonical_ordinal: 3, final: true } };
    const finalTail: ReadingNode = { ...common, key: { kind: 'item', id: 'final-b' }, item: { kind: 'assistant', text: 'Second part', canonical_ordinal: 4, final: true } };
    const { root, requests } = await openPublishedProcess([question, process, final, finalTail], new Map([[readingIdentity(process.key), [intermediate]]]), { turn: turn() });
    const visibleOrder = () => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id],.flower-turn-summary-button')]
      .filter(element => element.checkVisibility()).map(element => element.dataset.flowerMessageId ?? 'disclosure');
    const collapsed = ['question', 'disclosure', 'final-a', 'final-b'];
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(message(root, 'progress')).toBeNull();
    expect(message(root, 'final-a').checkVisibility()).toBe(true);
    expect(summary(root)!.getAnimations({ subtree: true })).toHaveLength(0);
    expect(requests).toHaveLength(0);
    expect(visibleOrder()).toEqual(collapsed);
    summary(root)!.click();
    await waitFor(() => Boolean(message(root, 'progress')?.checkVisibility()));
    expect(visibleOrder()).toEqual(['question', 'disclosure', 'progress', 'final-a', 'final-b']);
    expect(requests.map(request => request.parent)).toEqual([process.key]);
    summary(root)!.click();
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    await waitFor(() => !message(root, 'progress')?.checkVisibility());
    expect(visibleOrder()).toEqual(collapsed);
  });
  it('collapses typed legacy process while retaining every assistant reply and manual choice', async () => {
    const legacy = current(true, { turns: [turn({ intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })] });
    const { root, live } = await mount(legacy);
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    expect(hidden(root, 'progress')).toBe(false);
    expect(messageRow(root, 'thinking')).toBeNull();
    expect(hidden(root, 'tool')).toBe(true);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(hidden(root, 'final-b')).toBe(false);
    summary(root)!.click();
    await waitFor(() => message(root, 'tool').closest('.flower-turn-row-viewport')?.getAttribute('data-state') === 'open');
    const toolButton = message(root, 'tool').querySelector<HTMLButtonElement>('button')!;
    toolButton.focus(); summary(root)!.click();
    expect(document.activeElement).toBe(summary(root));
    expect(messageRow(root, 'thinking')).toBeNull();
    expect(hidden(root, 'tool')).toBe(true);
    expect(hidden(root, 'progress')).toBe(false);
    expect(hidden(root, 'final-a')).toBe(false);
    expect(hidden(root, 'final-b')).toBe(false);
    root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="m1"]')));
    root.querySelector<HTMLButtonElement>('[data-thread-id="process"] button')!.click();
    await waitFor(() => summary(root)?.getAttribute('aria-expanded') === 'false');
    live.push({ ...legacy, view_version: 3 });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(summary(root)?.getAttribute('aria-expanded')).toBe('false');
    const reloadedFinal = message(root, 'final-a');
    live.push({ ...legacy, view_version: 4 });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(message(root, 'final-a')).toBe(reloadedFinal);
  });
  it('collapses historical stopped and successful work while preserving unknown Desktop replies', async () => {
    const done = current(true);
    const oldItems = done.items!.map((item) => ({ ...item, id: `old-${item.id}`, turn_id: 'old-turn', run_id: 'old-run' }));
    const { root } = await mount({ ...done, items: [...oldItems, ...done.items!], turns: [
      turn({ turn_id: 'old-turn', run_id: 'old-run', outcome: 'cancelled', elapsed_ms: 91730, waiting_ms: 0, work_duration_ms: 91730,
        ended_at: '2026-10-11T12:01:31.730Z', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false }),
      turn({ elapsed_ms: 8541, waiting_ms: 0, work_duration_ms: 8541, ended_at: '2026-10-11T12:00:08.541Z', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false }),
    ] });
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.flower-turn-summary-button')];
    expect(buttons.map((button) => button.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
    expect(buttons[0].textContent).toContain('1 minute 31 seconds');
    expect(buttons[1].textContent).toContain('8 seconds');
    expect(messageRow(root, 'old-thinking')).toBeNull();
    expect(hidden(root, 'old-tool')).toBe(true);
    expect(hidden(root, 'old-final-a')).toBe(false);
    expect(hidden(root, 'old-final-b')).toBe(false);
    expect(root.querySelector('.flower-turn-ended')?.textContent).toBe('Stopped');
    expect(buttons[1].getAttribute('aria-expanded')).toBe('false');
    expect(messageRow(root, 'thinking')).toBeNull();
    expect(hidden(root, 'final-a')).toBe(false);
    buttons[0].click();
    expect(hidden(root, 'old-tool')).toBe(false);
  });
  it('supports reduced motion, forced colors, and a narrow window', async () => {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    const { root } = await mount(current(true, { parent_events: parentProcessPage() }));
    await page.viewport(420, 900);
    const button = summary(root)!; button.click();
    await waitFor(() => messageRow(root, 'progress').querySelector('.flower-turn-row-viewport')?.getAttribute('data-state') === 'open');
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
    expect(button.getAttribute('aria-controls')).toBeTruthy();
    button.click();
    await waitFor(() => messageRow(root, 'progress').querySelector('.flower-turn-row-viewport')?.getAttribute('data-state') === 'closed');
    expect(messageRow(root, 'progress').querySelector('[inert]')).not.toBeNull();
  });
  it('uses a quiet inline label and trailing chevron with native keyboard disclosure', async () => {
    const { root } = await mount(current(true));
    const button = summary(root)!;
    const text = button.querySelector('.flower-turn-header-text')!;
    const chevron = button.querySelector('.flower-turn-summary-chevron')!;
    expect(chevron.querySelector('path')).not.toBeNull();
    const gap = chevron.getBoundingClientRect().left - text.getBoundingClientRect().right;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(8);
    expect(getComputedStyle(button).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(parseFloat(getComputedStyle(button).borderTopWidth)).toBe(0);
    expect(getComputedStyle(button).boxShadow).toBe('none');
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(32);
    const header = button.closest<HTMLElement>('.flower-turn-summary')!;
    expect(getComputedStyle(header).borderBottomWidth).toBe('0px');
    expect(header.getBoundingClientRect().height).toBe(button.getBoundingClientRect().height);
    const final = message(root, 'final-a');
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(getComputedStyle(button).outlineStyle).toBe('solid');
    expect(parseFloat(getComputedStyle(button).outlineWidth)).toBeGreaterThanOrEqual(2);
    await userEvent.keyboard(' ');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(message(root, 'final-a')).toBe(final);
  });
  it('keeps the disclosure aligned and compact in representative themed layouts', async () => {
    const copy = createLocalizedFlowerSurfaceCopy(createTestI18nHelpers('zh-CN') as unknown as FlowerSurfaceTranslator);
    const done = current(true, { parent_events: parentProcessPage() });
    const outcomes = ['failed', 'cancelled', 'interrupted'] as const;
    const { root } = await mount({ ...done,
      items: [...outcomes.map(outcome => ({ id: `old-${outcome}`, turn_id: `old-${outcome}`, run_id: `old-${outcome}`, kind: 'user' as const, text: '继续' })), ...done.items!].map((item, index) => ({ ...item, ordinal: index + 1 })),
      turns: [...outcomes.map(outcome => turn({ turn_id: `old-${outcome}`, run_id: `old-${outcome}`, outcome, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })), ...done.turns!],
    }, copy);
    const themeRoot = document.documentElement;
    const previousStyle = themeRoot.getAttribute('style');
    const previousClass = themeRoot.getAttribute('class');
    const previousTheme = themeRoot.getAttribute('data-floe-shell-theme');
    const previousMaterial = themeRoot.getAttribute('data-floe-surface-style');
    try {
      for (const [name, material, width] of [
        ['classic-dark', 'standard', 1280],
        ['classic-light', 'standard', 320],
        ['paper', 'standard', 1280],
        ['porcelain-dark', 'standard', 1280],
        ['porcelain-light', 'soft-neumorphic', 1280],
        ['graphite', 'soft-neumorphic', 1280],
        ['hc-light', 'standard', 420],
      ] as const) {
        const preset = builtInShellThemePresets.find((preset) => preset.name === name)!;
        themeRoot.removeAttribute('style');
        themeRoot.classList.toggle('dark', preset.mode === 'dark');
        themeRoot.classList.toggle('light', preset.mode === 'light');
        themeRoot.dataset.floeShellTheme = name;
        themeRoot.dataset.floeSurfaceStyle = material;
        for (const [token, value] of Object.entries(preset.semanticTokens ?? {})) {
          if (value) themeRoot.style.setProperty(token, value);
        }
        await page.viewport(width, 900);
        for (const outcome of outcomes) {
          expectEndedPresentation(root.querySelector<HTMLElement>(`[data-flower-turn-id="old-${outcome}"] .flower-turn-ended`)!, copy.chat.turnProcess[outcome]);
        }
        const button = summary(root)!;
        const final = message(root, 'final-a');
        for (const expanded of [false, true]) {
          if (button.getAttribute('aria-expanded') !== String(expanded)) button.click();
          await waitFor(() => messageRow(root, 'progress').querySelector('.flower-turn-row-viewport')?.getAttribute('data-state') === (expanded ? 'open' : 'closed'));
          expect(Math.abs(button.getBoundingClientRect().left - final.getBoundingClientRect().left)).toBeLessThanOrEqual(1);
          expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
          expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
          await page.screenshot({ element: root, path: `__screenshots__/flower-process-${name}-${material}-${expanded ? 'expanded' : 'collapsed'}.png` });
        }
      }
    } finally {
      for (const [name, value] of [['style', previousStyle], ['class', previousClass], ['data-floe-shell-theme', previousTheme], ['data-floe-surface-style', previousMaterial]]) {
        if (value === null) themeRoot.removeAttribute(name!); else themeRoot.setAttribute(name!, value!);
      }
    }
  });
  it.each(SUPPORTED_LOCALES)('renders localized durations and accessible controls at narrow width in %s', async (locale) => {
    const copy = createLocalizedFlowerSurfaceCopy(createTestI18nHelpers(locale) as unknown as FlowerSurfaceTranslator);
    const done = current(true, { parent_events: parentProcessPage() });
    const { root } = await mount({ ...done,
      items: [{ id: 'old-user', turn_id: 'old-turn', run_id: 'old-run', kind: 'user' as const, text: 'Previous request' }, ...done.items!].map((item, index) => ({ ...item, ordinal: index + 1 })),
      turns: [turn({ turn_id: 'old-turn', run_id: 'old-run', outcome: 'failed', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false }), ...done.turns!],
    }, copy);
    await page.viewport(420, 900);
    expectEndedPresentation(root.querySelector<HTMLElement>('.flower-turn-ended')!, copy.chat.turnProcess.failed);
    const button = summary(root)!;
    const worked = copy.chat.turnProcess.completed + ' · ' + copy.chat.turnProcess.total(`${copy.chat.turnProcess.minute(2)} ${copy.chat.turnProcess.second(38)}`);
    expect(button.textContent).toBe(worked + ' · ' + copy.chat.turnProcess.subtaskUpdates(11));
    expect(button.getAttribute('aria-label')).toContain(copy.chat.turnProcess.expand);
    const chevron = button.querySelector<SVGSVGElement>('.flower-turn-summary-chevron')!;
    const iconWidth = chevron.getBoundingClientRect().width;
    button.click();
    await waitFor(() => button.getAttribute('aria-expanded') === 'true');
    expect(button.getAttribute('aria-label')).toContain(copy.chat.turnProcess.collapse);
    expect(button.parentElement?.children).toHaveLength(1);
    const rotation = chevron.getAnimations({ subtree: true }).find(effect => effect instanceof CSSTransition && effect.transitionProperty === 'transform');
    expect(rotation).toBeDefined();
    rotation!.pause();
    rotation!.currentTime = Number(rotation!.effect!.getTiming().duration) / 2;
    expect(chevron.getBoundingClientRect().width).toBe(iconWidth);
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
    expect(root.textContent).not.toContain('flowerSurface.chat.turnProcess');
  });
});
