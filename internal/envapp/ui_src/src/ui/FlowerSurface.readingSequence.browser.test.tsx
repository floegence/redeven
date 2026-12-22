import '../index.css';
import './flower-feature.css';
import './widgets/terminal-redi.css';
import './automation/automation-run.css';
import './automation/automation-flower.css';
import { FlowerConversationLayout } from '../../../../flower_ui/src/FlowerConversationLayout';
import { describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { createFlowerReadingSession } from '../../../../flower_ui/src/flowerReadingSession';
import { createFlowerScrollTailController } from '../../../../flower_ui/src/flowerScrollTail';
import { cdp, commands, page, userEvent } from 'vitest/browser';
import { createFlowerReadingDocument, readingRoot, type FlowerReadingTransport, type ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { projectReadingProcess, readingActivityGroups } from '../../../../flower_ui/src/flowerReadingActivityGroups';
import type { FlowerRuntimeCurrentItem, FlowerRuntimeUpdate, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, deferred, firstVisibleSideRow, openThreadStatus, renderSurfaceWithAdapterProps, renderSurfaceWithFocusController, subagentDetail, subagentSummary, thread } from './FlowerSurface.navigation.testHarness';
import { fixtureChunk, liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-06T09:00:00Z' };
const text = (id: string, value: string, ordinal: number): ReadingNode => ({ ...process, key: { kind: 'item', id }, item: { kind: 'assistant', text: value, canonical_ordinal: ordinal } });
const sequence = (id: string, calls: number, failures = 0): ReadingNode => ({ ...process, key: { kind: 'sequence', id }, tool_count: calls, failure_count: failures });
const tool = (id: string, status = 'success'): ReadingNode => ({ ...process, key: { kind: 'item', id }, tool: { name: 'terminal_exec', renderer: 'terminal', description: id, status } });
const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const thought: FlowerRuntimeCurrentItem = { id: 'thought', kind: 'thinking', live: true, turn_id: 'turn', run_id: 'run', ordinal: 2, text: 'First' };
const running = (description: string): FlowerRuntimeCurrentItem => ({ ...thought, kind: 'tool', id: 'call', ordinal: 1, activity: { item_id: 'call', tool_id: 'call', tool_name: 'terminal_exec', kind: 'tool', status: 'running', severity: 'quiet', needs_attention: false, requires_approval: false, attention_reasons: [], presentation: { renderer: 'terminal', description } } });

const occurrence = (call: string, ordinal: number, status: 'running' | 'success' = 'running'): FlowerRuntimeCurrentItem => {
  const item = running(`Inspect ${call}`);
  return { ...item, id: `tool:turn:${call}`, ordinal, activity: { ...item.activity, item_id: `tool:${call}`, tool_id: call, status,
    started_at_unix_ms: 1000, ...(status === 'success' && { ended_at_unix_ms: 6000 }) } };
};

type DetailTransport = Pick<FlowerSurfaceAdapter, 'loadActivityStructure' | 'loadActivityValue' | 'loadHistoryBody' | 'loadActivityField'>;

async function openPrivateThread(root: HTMLElement) {
  await openThreadStatus(root);
  await expect.poll(() => root.querySelector('.flower-side-trigger')).toBeTruthy();
  await userEvent.click(root.querySelector('.flower-side-trigger')!);
  await userEvent.click(await firstVisibleSideRow(root));
}

type TurnOpening = { history?: (seed: ReturnType<typeof thread>) => ReturnType<typeof publishedTranscript>; height?: number };

async function openTurn(children: Map<string, ReadingNode[]>, turn: () => ReadingNode = () => process, waitForSequence = true, initialItems: FlowerRuntimeCurrentItem[] = [], firstPage?: Promise<void>, pane = 'main', fields?: DetailTransport, opening?: TurnOpening) {
  const height = (opening?.height ?? 720) + 'px';
  const embedded = !['main', 'private', 'subagent'].includes(pane);
  const canvas = pane === 'tessiven' ? 'canvas' : undefined;
  const seed = thread({ thread_id: 'reading-sequence', messages: [], updated_at_ms: Date.parse(process.created_at), tessiven_canvas_id: canvas });
  let version = 1, leaf = 'initial', revision: number | undefined;
  let items = initialItems;
  let hold: ReturnType<typeof deferred<void>> | undefined;
  let heldParent = 'process';
  const parentID = 'parent';
  const summary = subagentSummary({ thread_id: seed.thread_id, parent_thread_id: parentID });
  const parent = thread({ thread_id: parentID, persistent_side_threads: 'create', messages: [], ...(pane === 'subagent' && { subagents: [summary] }) });
  const emptyParent = publishedTranscript(parent, pane === 'main' ? [text('peer', 'Other conversation.', 1)] : [], 0);
  let publication = opening?.history?.(seed);
  const history = () => publication ?? publishedTranscript(seed, [turn()], 0, { leaf, children, current: { activity: 'active', run_progress: { phase: 'streaming' }, turn_id: 'turn', run_id: 'run', view_version: version, items },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } } });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const stream = liveStream(await snapshot());
  const ready = () => stream.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: pane === 'main' ? [seed, parent] : [pane === 'subagent' ? parent : seed] });
  ready();
  const read = vi.fn<FlowerReadingTransport['page']>(async (...args) => {
    if (args[1].parent.kind === 'process') await firstPage;
    if (hold && args[1].parent.kind === heldParent) await hold.promise;
    return (args[0] === seed.thread_id ? history() : emptyParent).reading.page(...args);
  });
  const loadHistory: NonNullable<FlowerSurfaceAdapter['loadHistory']> = (id, request, signal) => {
    if (id === parentID) return emptyParent.loadHistory(id, request, signal);
    if (request.observer_id) revision = request.reading_revision;
    if (hold && heldParent === 'opening') return hold.promise.then(() => history().loadHistory(id, request, signal));
    return history().loadHistory(id, request, signal);
  };
  const reading = { ...history().reading, page: read };
  const [focus, setFocus] = createSignal({ request_id: 'select', thread_id: pane === 'main' ? seed.thread_id : parent.thread_id });
  const mount = renderSurfaceWithAdapterProps(pane === 'main' || embedded ? { ...adapter(true), ...fields, canMutate: pane !== 'automation-run', listThreads: async () => pane === 'main' ? [seed, parent] : [seed], connectLiveStream: stream.connect, loadHistory, reading }
    : pane === 'subagent' ? { ...adapter(true), ...fields, listThreads: async () => [parent], connectLiveStream: stream.connect, loadHistory: emptyParent.loadHistory, reading,
      async loadSubagentDetail(_parent, id, request, signal) { return subagentDetail({ summary, current: (await loadHistory(id, request!, signal!)).current }); } }
    : { ...adapter(), ...emptyParent, listThreads: async () => [parent], sideConversations: {
      list: async () => ({ threads: [seed] }), open: (_parent, id, req, signal) => loadHistory(id, req, signal), connect: (_parent, _id, signal) => stream.connect({ signal }),
      reading: () => ({ ...reading, loadHistoryBody: async () => { throw new Error('All fixture bodies are inline'); }, ...fields }),
      start: vi.fn(), stop: vi.fn(), send: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn(),
    } }, embedded ? {
      presentation: 'companion', engaged: true, transcriptVisible: true,
      embeddedConversation: {
        progressPlacement: pane === 'automation-run' ? 'conversation' : undefined,
        scope: pane === 'project' ? 'project:demo:role:review:thread:' + seed.thread_id
          : pane === 'terminal' ? 'ordinary:terminal:["local","term"]' : pane + ':canvas',
        threadID: seed.thread_id, tessivenCanvasID: canvas, allowFork: pane !== 'plugin-creation',
        render: parts => pane === 'automation-run' ? <>
          <div class="automation-run-flower flower-surface flower-surface-companion">
            <div class="flower-chat-main" data-flower-action-layout={parts.actionLayout()}>
              <div class="automation-flower-conversation">{parts.conversation}</div>
            </div>
          </div>{parts.actionOverlays}
        </> : pane === 'terminal' ? <div class="terminal-work-area" style={{ height, width: '600px' }}>
          <div class="tr-chat" style={{ height }}>
            <div class="flower-surface flower-surface-companion relative flex h-full min-h-0 flex-col">
              <FlowerConversationLayout parts={parts} transcriptClass="tr-transcript" composerClass="tr-composer" />
              {parts.actionOverlays}
            </div>
          </div>
        </div> : <div class="flower-surface flower-surface-companion" style={{ display: 'grid', height: '600px' }}>
          <div class="flower-chat-main">{parts.conversation}</div>
        </div>,
      },
    } : { get focusThreadRequest() { return focus(); } });
  mount.style.height = height;
  const click = async (selector: string) => {
    await expect.poll(() => mount.querySelector(selector)).toBeTruthy();
    await userEvent.click(mount.querySelector(selector)!);
  };
  if (pane === 'private') {
    await openPrivateThread(mount);
  } else if (pane === 'subagent') {
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: parentID, child_change: { thread_id: seed.thread_id, summary, count: 1 } });
    await openThreadStatus(mount);
    await click('[data-flower-subagent-row="0"]');
    await expect.poll(() => mount.ownerDocument.querySelector('[data-flower-subagent-detail="open"]')).toBeTruthy();
  }
  const surface = () => pane === 'subagent' ? mount.ownerDocument.querySelector<HTMLElement>('[data-flower-subagent-detail="open"]') : mount;
  const root = surface()!;
  const reopen = async () => {
    if (pane === 'main') {
      setFocus({ request_id: 'away', thread_id: parentID });
      await expect.poll(() => mount.innerText).toContain('Other conversation.');
      setFocus({ request_id: 'back', thread_id: seed.thread_id });
    } else if (pane === 'private') {
      await click('.flower-side-back');
      ready();
      await userEvent.click(await firstVisibleSideRow(mount));
    } else {
      await userEvent.click(page.getByRole('button', { name: 'Close', exact: true }));
      await expect.poll(surface).toBeNull();
      await openThreadStatus(mount);
      await click('[data-flower-subagent-row="0"]');
    }
    await expect.poll(() => surface()?.querySelector('.flower-tool-sequence-toggle')).toBeTruthy();
    return surface()!;
  };
  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle')];
  await expect.poll(() => Boolean(revision && (waitForSequence ? buttons().length : read.mock.calls.some(([, request]) => request.parent.kind === 'process')))).toBe(true);
  const turnButton = () => root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  const setHistory = (next: ReturnType<typeof publishedTranscript>) => { publication = next; };
  const show = async (next: ReturnType<typeof publishedTranscript>) => {
    setHistory(next);
    const current = await snapshot();
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: pane === 'subagent' ? parentID : seed.thread_id,
      reading_revision: revision, window: current.window, ...(pane === 'subagent' ? { subagent_current: current } : { current }) });
    await paint();
  };
  return { root, buttons, turnButton, read, setHistory, show, seed, reopen, hold: (parent = 'process') => { heldParent = parent; return (hold = deferred<void>()); }, async publish(next: FlowerRuntimeCurrentItem[], nextLeaf = leaf, asDelta = false, changed = false, disposition?: 'published' | 'withdrawn') {
    const previous = items;
    version++; leaf = nextLeaf; items = next;
    const current = await snapshot();
    const change: FlowerRuntimeUpdate = { thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: version - 1, view_version: version,
      reading_leaf: leaf, reading_changed: changed, facts: { activity: 'active', queue_count: 0, run_progress: { phase: changed || disposition ? 'finalizing' : 'streaming' } },
      items: [...previous.filter(item => !next.some(candidate => candidate.id === item.id)).map(item => ({ kind: 'remove' as const, item_id: item.id, draft_disposition: disposition })),
        ...next.map(item => ({ kind: previous.some(prior => prior.id === item.id) ? 'replace' as const : 'add' as const, item_id: item.id, item }))] };
    const observed = asDelta ? pane === 'subagent' ? { subagent_update: change } : { update: change }
      : { window: current.window, ...(pane === 'subagent' ? { subagent_current: current } : { current }) };
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: pane === 'subagent' ? parentID : seed.thread_id, reading_revision: revision, ...observed });
    await paint();
  } };
}

const readingPanes = ['main', 'private', 'subagent'] as const;

it.each(['main', 'private', 'subagent', 'reading', 'changed group', 'new count', 'running'] as const)(
  'keeps the last confirmed tool between calls without changing follow (%s)', async mode => {
    const prior = { ...text('before', 'Earlier answer.\n\n'.repeat(30), 1), turn_id: 'old', run_id: 'old' };
    const question: ReadingNode = { ...process, key: { kind: 'item', id: 'question' }, item: { kind: 'user', text: 'Question', canonical_ordinal: 2 } };
    const turn = { ...process, tool_count: 32, failure_count: 3 };
    const group = { ...sequence('batch', 32, 3), sequence_previews: [{ ...tool('call32', mode === 'running' ? 'running' : 'success').tool!, item_id: 'call32' }] };
    const children = new Map<string, ReadingNode[]>([['turn', [group]]]);
    const pane = mode === 'private' || mode === 'subagent' ? mode : 'main';
    const { show, seed, turnButton } = await openTurn(children, () => turn, false, [], undefined, pane);
    const view = turnButton().closest<HTMLElement>('.flower-chat-transcript, .flower-side-transcript, .flower-subagent-detail-transcript')!;
    const heading = () => view.querySelector<HTMLElement>('.flower-turn-activity-preview');
    const gap = () => view.scrollHeight - view.clientHeight - view.scrollTop;
    const latest = () => !!view.parentElement?.querySelector('[data-flower-scroll-to-latest]');
    let version = 1;
    const update = async (nodes: ReadingNode[], items: FlowerRuntimeCurrentItem[] = []) => {
      children.set('turn', nodes); version++;
      await show(publishedTranscript(seed, [prior, question, turn], 0, { leaf: 'step-' + version, children,
        current: { activity: 'active', turn_id: 'turn', run_id: 'run', view_version: version, items, run_progress: { phase: 'waiting_response' } },
        turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000 } },
      }));
    };
    await update([group]);
    await expect.poll(() => heading()?.innerText, { timeout: 3000 }).toContain('call32');
    await expect.poll(gap, { timeout: 3000 }).toBeLessThanOrEqual(1);
    if (mode === 'reading') {
      view.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -160 }));
      view.scrollTop -= 160; view.dispatchEvent(new Event('scroll'));
    }
    const start = view.scrollTop;
    // A page can end in non-rendered prose or thinking while the previous
    // tool no longer has a sequence preview. No member read is necessary.
    const waiting = { ...sequence(mode === 'changed group' ? 'another' : 'batch', mode === 'new count' ? 33 : 32, 3), revision: 2 };
    await update([waiting, text('empty', ' ', 34)]);
    const keep = mode !== 'changed group' && mode !== 'new count' && mode !== 'running';
    if (keep) {
      expect(heading()?.innerText).toContain('call32');
      expect(heading()?.querySelector('[data-floe-progress-shimmer]')).toBeNull();
      await update([waiting, { ...text('hidden', '', 35), item: { kind: 'thinking', canonical_ordinal: 35, text: 'Hidden' } }]);
      expect(heading()?.innerText).toContain('call32');
      expect(Math.abs(view.scrollTop - start)).toBeLessThanOrEqual(1);
    } else await expect.poll(heading).toBeNull();
    const next = { ...sequence('batch', 33, 3), revision: 3, sequence_previews: [{ ...tool('call33', 'running').tool!, item_id: 'call33' }] };
    await update([next]);
    await expect.poll(() => heading()?.innerText).toContain('call33');
    expect(view.innerText).not.toContain('call32');
    await update([next], [{ ...thought, id: 'answer', kind: 'assistant', ordinal: 37, text: 'Reply paragraph.\n\n'.repeat(35) + 'Last line' }]);
    await expect.poll(() => view.textContent, { timeout: 3000 }).toContain('Last line');
    if (mode === 'reading') {
      expect(latest()).toBe(true);
      expect(Math.abs(view.scrollTop - start)).toBeLessThanOrEqual(1);
    } else {
      await expect.poll(gap, { timeout: 3000 }).toBeLessThanOrEqual(1);
      expect(latest()).toBe(false);
    }
  }, 15000,
);

it('shows an active committed tool over a settled preview through the next group update', async () => {
  const initial = { ...sequence('batch', 32, 3), sequence_previews: [{ ...tool('previous').tool!, item_id: 'previous' }] };
  const children = new Map<string, ReadingNode[]>([['turn', [initial]]]);
  const { root, publish } = await openTurn(children, () => ({ ...process, tool_count: 32, failure_count: 3 }), false);
  const heading = () => root.querySelector<HTMLElement>('.flower-turn-activity-preview')?.innerText;
  await expect.poll(heading).toContain('previous');
  const current = { ...occurrence('current', 33), canonical_ordinal: 33 };
  await publish([current], 'live');
  await expect.poll(heading).toContain('Inspect current');
  children.set('turn', [{ ...sequence('batch', 33, 3), revision: 2, sequence_previews: [{ ...tool('current', 'running').tool!, item_id: current.id }] }]);
  await publish([current], 'published');
  await expect.poll(heading).toContain('Inspect current');
  children.set('turn', [{ ...sequence('batch', 33, 3), revision: 3 }]);
  await publish([current], 'retired');
  await expect.poll(heading).toContain('Inspect current');
  expect(root.querySelectorAll('.flower-turn-activity-preview')).toHaveLength(1);
});

it.each(['settled', 'unconfirmed'] as const)('does not revert to an earlier tool after a %s live handoff', async mode => {
  const initial = { ...sequence('batch', 32, 3), sequence_previews: [{ ...tool('previous').tool!, item_id: 'previous' }] };
  const children = new Map<string, ReadingNode[]>([['turn', [initial]]]);
  const { root, publish } = await openTurn(children, () => ({ ...process, tool_count: 32, failure_count: 3 }), false);
  const heading = () => root.querySelector<HTMLElement>('.flower-turn-activity-preview')?.innerText;
  await expect.poll(heading).toContain('previous');
  const current = { ...occurrence('current', 32), canonical_ordinal: 32 };
  const previews = mode === 'settled' ? [{ ...tool('current', 'running').tool!, item_id: current.id }] : undefined;
  children.set('turn', [{ ...sequence('batch', 32, 3), revision: 2, sequence_previews: previews }]);
  await publish([current], 'current');
  await expect.poll(heading).toContain('Inspect current');
  children.set('turn', [{ ...sequence('batch', 32, 3), revision: 3 }]);
  if (mode === 'settled') {
    await publish([{ ...occurrence('current', 32, 'success'), canonical_ordinal: 32 }], 'settled');
    await expect.poll(() => !!heading() && !root.querySelector('.flower-turn-activity-preview [data-floe-progress-shimmer]')).toBe(true);
  }
  await publish([], 'removed');
  if (mode === 'settled') {
    await expect.poll(heading).toContain('Inspect current');
    // The live and published copies can both arrive late after a gap.
    await publish([current], 'late');
    expect(root.querySelector('.flower-turn-activity-preview [data-floe-progress-shimmer]')).toBeNull();
    children.set('turn', [{ ...sequence('batch', 32, 3), revision: 4, sequence_previews: previews }]);
    await publish([], 'late-page');
    await expect.poll(heading).toContain('Inspect current');
    expect(root.querySelector('.flower-turn-activity-preview [data-floe-progress-shimmer]')).toBeNull();
  } else await expect.poll(heading).toBeUndefined();
});

it('prefers a confirmed parallel call to the settled tail of a folded turn', async () => {
  const call = { ...occurrence('parallel', 29), canonical_ordinal: 29 };
  const active = { ...sequence('first', 29, 3), sequence_previews: [{ ...tool('parallel', 'running').tool!, item_id: call.id }] };
  const approved: ReadingNode = { ...tool('approved'), approval_state: 'approved', tool: { ...tool('approved').tool!, facts: 64 } };
  const last = { ...sequence('last', 2), sequence_previews: [{ ...tool('done').tool!, item_id: 'done' }] };
  const children = new Map<string, ReadingNode[]>([['turn', [active, approved, last]]]);
  const { root, publish } = await openTurn(children, () => ({ ...process, tool_count: 32, failure_count: 3 }), false);
  await publish([call]);
  const title = () => root.querySelector<HTMLElement>('.flower-turn-activity-preview')?.innerText;
  await expect.poll(title).toContain('Inspect parallel');
  children.set('turn', [sequence('first', 29, 3), approved, last]);
  await publish([], 'completed');
  await expect.poll(title).toContain('done');
});

async function openFoldedTools(pane: string, mode: 'bridged' | 'noop' | 'unavailable') {
  await page.viewport(1200, 900);
  const first = tool('first');
  const turn = { ...process, tool_count: 2 };
  const earlier = { ...text('earlier', 'Previous answer.\n\n'.repeat(30), 1), turn_id: 'prior', run_id: 'prior-run' };
  const question: ReadingNode = { ...process, key: { kind: 'item', id: 'question' }, item: { kind: 'user', text: 'Read this screen.', canonical_ordinal: 2 } };
  const noop: ReadingNode = { ...process, key: { kind: 'compaction', id: 'auto' }, compaction: {
    phase: 'noop', status: 'noop', trigger: 'pre_request', reason: 'insufficient_savings',
  } };
  const rows = (waiting: boolean) => {
    const second = { ...tool('second', waiting ? 'success' : 'running'), revision: waiting ? 2 : 1 };
    const group = { ...sequence('first', 2), revision: second.revision,
      sequence_previews: waiting && mode === 'unavailable' ? undefined : [{ ...second.tool!, item_id: 'second' }] };
    const members = mode === 'bridged' ? [first, text('blank', ' ', 3), second] : waiting && mode === 'noop' ? [group, noop] : [group];
    return new Map<string, ReadingNode[]>([['turn', members], ['first', [first, second]]]);
  };
  const { root, turnButton, read, seed, show } = await openTurn(rows(false), () => turn, false, [], undefined, pane);
  root.style.width = '600px';
  const update = (waiting: boolean) => show(publishedTranscript(seed, [earlier, question, turn], 0, {
    leaf: waiting ? 'waiting' : 'running', children: rows(waiting), current: { activity: 'active', turn_id: 'turn', run_id: 'run',
      view_version: waiting ? 3 : 2, items: [], run_progress: { phase: waiting ? 'waiting_response' : 'tool_execution' } },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000 } },
  }));
  await update(false);
  const preview = () => root.querySelector<HTMLElement>('.flower-turn-activity-preview');
  const viewport = turnButton().closest<HTMLElement>('.flower-chat-transcript, .flower-side-transcript, .flower-subagent-detail-transcript')!;
  const body = () => turnButton().closest('.flower-turn-row')!.querySelector<HTMLElement>('.flower-reading-process-viewport')!;
  const space = () => parseFloat(getComputedStyle(viewport, '::after').height) || 0;
  await expect.poll(() => preview()?.innerText).toContain('second');
  await expect.poll(() => viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight).toBeLessThanOrEqual(1);
  const expand = async () => {
    expect(turnButton().getAttribute('aria-expanded')).toBe('false');
    expect(turnButton().textContent).toContain('2 tool calls');
    expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
    await userEvent.click(turnButton());
    await expect.poll(() => turnButton().getAttribute('aria-expanded')).toBe('true');
    await expect.poll(() => [...body().querySelectorAll<HTMLElement>('[data-flower-reading-node]')]
      .filter(row => row.checkVisibility() && row.offsetHeight)
      .map(row => JSON.parse(row.dataset.flowerReadingNode!)).filter(([kind]) => kind === 'item').map(([, id]) => id)).toEqual(['first', 'second']);
  };
  return { settle: () => update(true), expand, preview, body, space, turnButton };
}

it.each([...readingPanes, 'terminal'].flatMap(pane => (['bridged', 'noop'] as const).map(mode => ({ pane, mode }))))(
  'keeps the folded tool visible while waiting in $pane ($mode)', async ({ pane, mode }) => {
    const { settle, expand, preview, body, space } = await openFoldedTools(pane, mode);
    const height = body().offsetHeight;
    expect(height).toBeGreaterThan(30);
    const frames: number[] = [];
    let frame = 0;
    const sample = () => {
      const heading = preview();
      frames.push(heading?.checkVisibility({ opacityProperty: true }) && heading.innerText.includes('second') ? body().offsetHeight : 0);
      frame = requestAnimationFrame(sample);
    };
    sample();
    try {
      await settle();
      await expect.poll(() => Boolean(preview()?.querySelector('[data-floe-progress-shimmer]'))).toBe(false);
      await paint();
    } finally { cancelAnimationFrame(frame); }
    expect(new Set(frames)).toEqual(new Set([height]));
    expect(space()).toBe(0);
    await expand();
  },
);

it('retains the pressed disclosure when a live heading leaves without a replacement', async () => {
  const { settle, expand, preview, space } = await openFoldedTools('terminal', 'unavailable');
  await settle();
  await expect.poll(preview).toBeNull();
  await expect.poll(space).toBeGreaterThan(0);
  await expand();
  await expect.poll(space).toBe(0);
});

const livePanes = [...readingPanes, 'automation', 'automation-run', 'tessiven', 'plugin-creation', 'project', 'terminal'];

const followCases = [
  ...livePanes.map(pane => ({ pane, mode: 'publication' })),
  ...readingPanes.flatMap(pane => ['cold', 'cold-live', 'reference'].map(mode => ({ pane, mode }))),
  ...['compact', 'compact-reduced', 'threshold', 'threshold-reduced'].map(mode => ({ pane: 'terminal', mode })),
  { pane: 'automation-run', mode: 'reduced' },
  { pane: 'main', mode: 'cold-pair' },
  { pane: 'main', mode: 'cold-boundary' },
  { pane: 'main', mode: 'next-run' },
  ...['short', 'boundary', 'reflow', 'inline', 'finishing', 'reduced'].map(mode => ({ pane: 'main', mode })),
  { pane: 'subagent', mode: 'reduced' },
];

it.each(followCases)('anchors unattended output through the turn fold in $pane ($mode)', async ({ pane, mode }) => {
  await page.viewport(1180, 960);
  const media = commands as unknown as { emulateMediaPreferences(preference: { reducedMotion: 'reduce' | 'no-preference' }): Promise<void> };
  const cold = mode.startsWith('cold');
  const boundary = mode.endsWith('boundary');
  const compact = mode.startsWith('compact');
  const reduced = mode.endsWith('reduced');
  const work = mode === 'cold-pair' ? [tool('fetch'), tool('compare')] : [tool('fetch')];
  const turn = { ...process, tool_count: work.length };
  const children = new Map<string, ReadingNode[]>([['turn', work]]);
  const paragraphs = mode === 'short' ? 1 : boundary ? 9 : 23;
  const earlier = { ...text('earlier', 'Earlier reply.\n\n'.repeat(paragraphs), 1), turn_id: 'earlier', run_id: 'old' };
  const question: ReadingNode = { ...process, key: { kind: 'item', id: 'question' }, item: { kind: 'user', canonical_ordinal: 2, text: 'Compare these options.' } };
  const draft = { ...thought, id: 'answer', ordinal: 4, kind: 'assistant' as const, text: 'Persistent paragraph.\n\nOriginal last paragraph.' };
  if (mode === 'reference') draft.text += '\n\n[document]:';
  const preceding = cold && !boundary ? [question] : [earlier, question];
  let revision = cold ? 0 : 1;
  const history = (source: ReturnType<typeof thread>, stage: 'writing' | 'provisional' | 'growth' | 'done') => {
    const done = stage === 'done';
    const final = text(draft.id, draft.text, draft.ordinal);
    children.set('turn', [...work, ...(stage === 'provisional' ? [final] : [])]);
    return publishedTranscript(source, [...preceding, turn, ...(done ? [{ ...final, item: { ...final.item!, final: true } }] : [])], 0, {
      leaf: stage, children, current: { view_version: ++revision, turn_id: 'turn', run_id: 'run',
        ...(done ? { activity: 'idle', last_outcome: 'completed', items: [] } : { activity: 'active', run_progress: { phase: stage === 'provisional' ? 'finalizing' : 'streaming' }, items: stage === 'provisional' ? [] : [{ ...draft }] }) },
      turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 5000, waiting_ms: 0, work_duration_ms: 5000,
        ...(done && { outcome: 'completed', ended_at: '2026-12-06T09:00:05Z', final_boundary_complete: true }) } },
    });
  };
  const { root, seed, show, turnButton } = await openTurn(children, () => turn, false, [], undefined, pane, undefined, {
    height: compact ? 359 : mode.startsWith('threshold') ? 360 : pane === 'automation-run' ? 600 : undefined,
    history: cold ? source => history(source, mode === 'cold-live' ? 'writing' : 'provisional') : undefined,
  });
  const publish = (stage: Parameters<typeof history>[1]) => show(history(seed, stage));
  if (!cold) await publish('writing');
  const reply = '[data-flower-message-id="answer"]';
  const last = () => [...root.querySelectorAll(reply + ' p')].filter(row => row.textContent === 'Original last paragraph.');
  await expect.poll(() => last().length).toBe(1);
  await document.fonts.ready;
  const viewport = last()[0].closest<HTMLElement>('.flower-chat-transcript, .flower-side-transcript, .flower-subagent-detail-transcript')!;
  const preview = turnButton().closest('.flower-turn-row')!.querySelector<HTMLElement>('.flower-reading-process-viewport')!;
  const prior = root.querySelector<HTMLElement>(mode === 'inline' ? reply + ' p' : '[data-flower-message-id="earlier"] p')!;
  const reflow = mode === 'reflow' || mode === 'inline';
  if (reflow) prior.style.paddingBottom = '24px';
  const settled = () => Math.abs(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight) <= 1;
  const toolsHeight = 44 * work.length;
  if (cold && mode !== 'cold-live') {
    await expect.poll(() => preview.contains(last()[0]) && preview.offsetHeight > toolsHeight).toBe(true);
  } else await expect.poll(() => preview.offsetHeight).toBe(toolsHeight);
  await expect.poll(settled, { timeout: 5000 }).toBe(true);
  if (boundary) root.style.height = (root.offsetHeight + viewport.scrollTop - 18) + 'px';
  if (reduced) await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  if (pane === 'subagent') {
    const panel = root.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
    await expect.poll(() => panel.dataset.floatingPresence).toBe('open');
    await Promise.all(panel.getAnimations().map(animation => animation.finished));
    await expect.poll(async () => {
      const before = last()[0].getBoundingClientRect().bottom;
      await paint(); await paint();
      return last()[0].getBoundingClientRect().bottom - before;
    }).toBe(0);
  }
  await paint(); await paint();
  const sample = () => {
    const rows = last();
    const bounds = viewport.getBoundingClientRect();
    const rect = rows[0]?.getBoundingClientRect();
    return { question: root.querySelector('[data-flower-message-id="question"]')!.getBoundingClientRect().top,
      header: turnButton().getBoundingClientRect().top, bottom: rect?.bottom ?? -Infinity, preview: preview.offsetHeight, height: viewport.clientHeight,
      visible: rows.length === 1 && !!rect && rect.height > 0 && rect.bottom <= bounds.bottom + 1 && rect.top >= bounds.top - 1
        && rows[0].checkVisibility({ visibilityProperty: true, opacityProperty: true }) };
  };
  const initial = sample();
  const positions = [initial];
  const pulse = document.createElement('div');
  pulse.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden;pointer-events:none';
  document.body.append(pulse);
  const observer = new ResizeObserver(() => positions.push(sample()));
  observer.observe(pulse);
  let handle = requestAnimationFrame(function tick() {
    pulse.style.width = pulse.style.width === '1px' ? '2px' : '1px';
    handle = requestAnimationFrame(tick);
  });
  try {
    if (boundary) expect(viewport.scrollTop).toBeCloseTo(18, 0);
    if (mode === 'reference') {
      expect(root.querySelectorAll(reply + ' p')).toHaveLength(3);
      draft.text += ' https://example.org/doc';
      await publish('growth');
      await expect.poll(() => root.querySelectorAll(reply + ' p').length).toBe(2);
      await paint();
    }
    if (reflow) {
      prior.style.removeProperty('padding-bottom');
      await paint(); await paint();
    }
    if (mode === 'publication' || mode === 'boundary') {
      await publish('provisional');
      await expect.poll(() => preview.contains(last()[0])).toBe(true);
      await paint();
    }
    if (mode === 'finishing') {
      draft.text += '\n\nNew paragraph.'.repeat(3);
      await publish('growth');
      await paint();
      expect(settled()).toBe(false);
    }
    await publish('done');
    await expect.poll(() => preview.hidden && settled(), { timeout: 5000 }).toBe(true);
    await paint(); await paint();
    positions.push(sample());
    const end = positions.at(-1)!;
    const deltas = positions.slice(1).map((entry, index) => positions[index].bottom - entry.bottom);
    let highestBottom = initial.bottom, lowestHeader = initial.header, lowestQuestion = initial.question;
    let rebound = 0, reversal = 0;
    for (const entry of positions) {
      highestBottom = Math.min(highestBottom, entry.bottom);
      lowestHeader = Math.max(lowestHeader, entry.header);
      lowestQuestion = Math.max(lowestQuestion, entry.question);
      rebound = Math.max(rebound, entry.bottom - highestBottom);
      reversal = Math.max(reversal, lowestHeader - entry.header, lowestQuestion - entry.question);
    }
    const report = JSON.stringify({ initial, end, rebound, reversal, deltas });
    expect(positions.every(entry => entry.visible), report).toBe(true);
    expect(rebound, report).toBeLessThanOrEqual(1);
    if (mode === 'finishing') {
      expect(initial.bottom - end.bottom).toBeGreaterThan(90);
      expect(Math.max(...deltas), report).toBeLessThan((initial.bottom - end.bottom) / 2);
    } else {
      expect(Math.max(...positions.map(entry => Math.abs(entry.bottom - initial.bottom))), report).toBeLessThanOrEqual(1);
      expect(reversal, report).toBeLessThanOrEqual(1);
      const released = toolsHeight + (mode === 'inline' ? 24 : 0);
      expect(end.header - initial.header).toBeCloseTo(released, 0);
      expect(end.question - initial.question).toBeCloseTo(released, 0);
    }
    const gain = pane === 'automation-run' ? 40 : compact ? 26 : 0;
    expect(end.height - initial.height).toBe(gain);
    const retained = parseFloat(viewport.style.getPropertyValue('--flower-reading-tail-space')) || 0;
    if (mode === 'reference') expect(retained).toBeGreaterThan(20);
    else expect(retained).toBeCloseTo(gain, 0);
    if (pane === 'automation-run') {
      root.style.height = '800px';
      await expect.poll(() => viewport.clientHeight).toBe(800);
      await paint();
      expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe('');
      expect(settled()).toBe(true);
    }
    if (mode === 'next-run') {
      const execution = { turn_id: 'second', run_id: 'next-run' };
      const nextTurn = { ...turn, ...execution, key: { kind: 'process' as const, id: 'second' } };
      const nextQuestion = { ...question, ...execution, key: { kind: 'item' as const, id: 'second-question' } };
      const final = text(draft.id, draft.text, draft.ordinal);
      const timing = { started_at: process.created_at, elapsed_ms: 5000, waiting_ms: 0, work_duration_ms: 5000 };
      const completed = { outcome: 'completed' as const, ended_at: '2026-12-06T09:00:05Z', final_boundary_complete: true };
      children.set('second', [{ ...tool('second-call'), ...execution }]);
      const next = (done: boolean) => publishedTranscript(seed, [...preceding, turn, { ...final, item: { ...final.item!, final: true } }, nextQuestion, nextTurn], 0, {
        children, leaf: done ? 'second-done' : 'second-live',
        turns: { turn: { ...timing, run_id: 'run', ...completed }, second: { ...timing, run_id: execution.run_id, ...(done && completed) } },
        current: { ...execution, view_version: ++revision, items: [], ...(done ? { activity: 'idle', last_outcome: 'completed' }
          : { activity: 'active', run_progress: { phase: 'waiting_response' } }) },
      });
      await show(next(false));
      const second = () => [...root.querySelectorAll<HTMLElement>('.flower-reading-process-viewport')].at(-1)!;
      await expect.poll(() => second().offsetHeight).toBe(44);
      await expect.poll(settled).toBe(true);
      await show(next(true));
      await expect.poll(() => second().hidden && settled()).toBe(true);
      await paint();
      expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe('');
    }
  } finally {
    cancelAnimationFrame(handle);
    observer.disconnect();
    pulse.remove();
    if (reduced) await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  }
});

const checkpoint = (running: boolean): ReadingNode => ({ ...process, key: { kind: 'compaction', id: 'checkpoint' }, revision: running ? 2 : 3,
  compaction: running ? { phase: 'start', status: 'running' } : { phase: 'complete', status: 'compacted' } });

it.each(livePanes)('keeps a published tool in its original group when previews retire in %s', async pane => {
  const last = occurrence('last', 14);
  const group = sequence('first', 14);
  const intro = text('intro', 'Checking sources', 1);
  const children = new Map([['turn', [intro, { ...group, sequence_previews: [{ ...tool(last.id, 'running').tool!, item_id: last.id }] }]]]);
  const { root, publish, buttons, read } = await openTurn(children, () => ({ ...process, tool_count: 14 }), true, [last], undefined, pane);
  const header = buttons()[0];
  await expect.poll(() => header.textContent).toContain('Inspect last');
  children.set('turn', [intro, { ...group, revision: 2 }, checkpoint(true)]);
  await publish([last], 'summarizing', true);
  await expect.poll(() => root.querySelector('[data-flower-compaction-status="compacting"]')).toBeTruthy();
  expect(root.textContent).not.toContain('Inspect last');
  expect(buttons()).toEqual([header]);
  expect(header.textContent).toContain('14 tool calls');
  expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
});

it.each(livePanes)('publishes the previous boundary before the next live tool in %s', async pane => {
  const children = new Map([['turn', [sequence('first', 14), checkpoint(true)]]]);
  const { root, hold, publish } = await openTurn(children, () => ({ ...process, tool_count: 14 }), true, [], undefined, pane);
  const divider = () => root.querySelector<HTMLElement>('[data-flower-compaction-status]');
  await expect.poll(() => divider()?.dataset.flowerCompactionStatus).toBe('compacting');
  const before = divider();
  const next = occurrence('next', 15);
  const outOfOrder: string[] = [];
  let frame = requestAnimationFrame(function observe() {
    if (root.textContent?.includes('Inspect next') && divider()?.dataset.flowerCompactionStatus !== 'compacted') outOfOrder.push('premature tool');
    frame = requestAnimationFrame(observe);
  });
  const blocked = hold();
  children.set('turn', [sequence('first', 14), checkpoint(false)]);
  try {
    await publish([next], 'resumed', true);
    expect(root.textContent).not.toContain('Inspect next');
    blocked.resolve();
    await expect.poll(() => divider()?.dataset.flowerCompactionStatus).toBe('compacted');
    await expect.poll(() => root.textContent).toContain('Inspect next');
    await paint();
  } finally { blocked.resolve(); cancelAnimationFrame(frame); }
  expect(outOfOrder).toEqual([]);
  expect(divider()).toBe(before);
  const row = root.querySelector('[data-flower-reading-draft="tool:turn:next"]')!;
  expect(divider()!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('keeps a committed live occurrence in its folded sequence on a cold opening', async () => {
  const old = { ...occurrence('old', 2), canonical_ordinal: 2 };
  const children = new Map([['turn', [sequence('first', 2), text('progress', 'Next step', 3)]], ['first', [tool('first'), tool(old.id)]]]);
  const { root, buttons, read } = await openTurn(children, () => ({ ...process, tool_count: 2 }), true, [old, occurrence('next', 4)]);
  await expect.poll(() => root.textContent).toContain('Inspect next');
  const rows = () => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')].map(row => row.dataset.flowerActivityItemId);
  expect(rows()).toEqual(['tool:turn:next']);
  expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
  const header = buttons()[0];
  await userEvent.click(header);
  await expect.poll(rows).toEqual(['first', old.id, 'tool:turn:next']);
  expect(root.querySelector('[data-flower-activity-item-id="tool:turn:old"]')?.getAttribute('data-flower-activity-status')).toBe('success');
});

it('retains a confirmed member and its outcome when disclosure releases the page', async () => {
  const call = occurrence('member', 2);
  const group = sequence('first', 2);
  const children = new Map([['turn', [group, text('progress', 'Next step', 3)]], ['first', [tool('first'), tool(call.id)]]]);
  const { root, buttons, publish, read } = await openTurn(children, () => ({ ...process, tool_count: 2 }));
  const header = buttons()[0];
  await userEvent.click(header);
  const rows = () => [...root.querySelectorAll('[data-flower-activity-item-id="tool:turn:member"]')];
  await expect.poll(() => rows().length).toBe(1);
  await publish([call]);
  expect(rows().map(row => row.getAttribute('data-flower-activity-status'))).toEqual(['success']);
  await userEvent.click(header);
  await expect.poll(() => rows().length).toBe(0);
  await publish([call, occurrence('next', 4)]);
  await expect.poll(() => root.textContent).toContain('Inspect next');
  expect(rows()).toEqual([]);
  expect(buttons()).toEqual([header]);
  expect(read.mock.calls.filter(([, request]) => request.parent.kind === 'sequence')).toHaveLength(1);
});

it('waits for the matching observation when the page overtakes the live stream', async () => {
  const group = sequence('first', 2);
  const children = new Map([['turn', [group, text('before', 'Before', 3)]]]);
  const { root, publish, read } = await openTurn(children, () => ({ ...process, tool_count: 2 }));
  const load = read.getMockImplementation()!;
  read.mockImplementation(async (...args) => ({ ...await load(...args), leaf_id: 'ahead' }));
  children.set('turn', [group, text('after', 'After publication', 4)]);
  const next = occurrence('next', 5);
  await publish([next], 'intermediate', true);
  await expect.poll(() => root.textContent).toContain('After publication');
  expect(root.textContent).not.toContain('Inspect next');
  const reads = read.mock.calls.length;
  await publish([next], 'ahead', true);
  await expect.poll(() => root.textContent).toContain('Inspect next');
  expect(read.mock.calls.length).toBe(reads);
});

it('updates a mounted call in place and publishes only the newest ordered tail', async () => {
  const intro = text('intro', 'Start', 1);
  const children = new Map([['turn', [intro]]]);
  const { root, publish, hold } = await openTurn(children, () => process, false, [occurrence('first', 2)]);
  const row = () => root.querySelector('[data-flower-activity-item-id="tool:turn:first"]');
  await expect.poll(() => row()?.getAttribute('data-flower-activity-status')).toBe('running');
  const first = row()!.closest('[data-flower-reading-draft]');
  expect(first).toBeTruthy();
  const settled = occurrence('first', 2, 'success');
  const after = { ...thought, kind: 'assistant' as const, id: 'after', ordinal: 5, text: 'Following prose' };
  const blocked = hold();
  try {
    await publish([settled, occurrence('withdrawn', 4), after], 'middle', true);
    expect(row()?.closest('[data-flower-reading-draft]')).toBe(first);
    expect(row()?.getAttribute('data-flower-activity-status')).toBe('success');
    expect(root.textContent).not.toContain('Following prose');
    expect(root.textContent).not.toContain('Inspect withdrawn');
    children.set('turn', [intro, tool(settled.id), text('progress', 'Published progress', 3)]);
    await publish([settled, occurrence('next', 4), after], 'latest', true, false, 'withdrawn');
    expect(root.textContent).not.toContain('Inspect next');
  } finally { blocked.resolve(); }
  await expect.poll(() => root.textContent).toMatch(/Published progress.*Inspect next.*Following prose/s);
  expect(root.textContent).not.toContain('Inspect withdrawn');
  expect(root.querySelectorAll('[data-flower-activity-item-id="tool:turn:first"]')).toHaveLength(1);
});

it.each(readingPanes)('keeps a paused answer stable across the automatic tool fold in %s', async pane => {
  await page.viewport(1180, 900);
  const turn = { ...process, tool_count: 1 };
  const children = new Map<string, ReadingNode[]>([['turn', [tool('fetch')]]]);
  const { root, seed, show, turnButton } = await openTurn(children, () => turn, false, [], undefined, pane);
  const earlier = { ...text('earlier', 'Earlier reply.\n\n'.repeat(30), 1), turn_id: 'earlier', run_id: 'old' };
  const question: ReadingNode = { ...process, key: { kind: 'item', id: 'question' }, item: { kind: 'user', canonical_ordinal: 2, text: 'Compare these options.' } };
  const table = '| Stage | Approach |\n| --- | --- |\n' +
    '| Embeddings | For example, [`multilingual-e5-small`](https://huggingface.co/intfloat/multilingual-e5-small) |\n' +
    '| Vectors | An embedded index with [`sqlite-vec`](https://github.com/asg017/sqlite-vec) |';
  const draft = { ...thought, id: 'answer', ordinal: 4, kind: 'assistant' as const, text: 'Options:\n\n' + table + '\n\nMore details.'.repeat(40) };
  const final = text(draft.id, draft.text, draft.ordinal);
  const history = (done: boolean) => publishedTranscript(seed, [earlier, question, turn, ...(done ? [{ ...final, item: { ...final.item!, final: true } }] : [])], 0, {
    leaf: done ? 'done' : 'writing', children, current: { view_version: done ? 3 : 2, turn_id: 'turn', run_id: 'run',
      ...(done ? { activity: 'idle', last_outcome: 'completed', items: [] } : { activity: 'active', run_progress: { phase: 'streaming' }, items: [draft] }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 5000, waiting_ms: 0, work_duration_ms: 5000,
      ...(done && { outcome: 'completed', ended_at: '2026-12-06T09:00:05Z', final_boundary_complete: true }) } },
  });
  await show(history(false));
  const answer = () => root.querySelector<HTMLElement>('[data-flower-message-id="answer"]')!;
  await expect.poll(() => answer()?.querySelectorAll('td a').length).toBe(2);
  const viewport = answer().closest<HTMLElement>('.flower-chat-transcript, .flower-side-transcript, .flower-subagent-detail-transcript')!;
  const preview = () => turnButton().closest('.flower-turn-row')!.querySelector<HTMLElement>('.flower-reading-process-viewport')!;
  await expect.poll(() => preview().offsetHeight).toBeGreaterThan(30);
  await expect.poll(() => viewport.scrollTop > 0 && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1, { timeout: 5000 }).toBe(true);
  const toolsTop = () => turnButton().getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  const input = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
  await input.wheelScrollRegion({ regionSelector: '.' + viewport.classList[0], deltaY: toolsTop() - 100, preserveScroll: true });
  await expect.poll(toolsTop).toBeCloseTo(100, -1);
  await paint();
  const position = () => answer()?.querySelector('table')?.getBoundingClientRect().top ?? -Infinity;
  const samples = [position()];
  const record = new ResizeObserver(() => samples.push(position()));
  record.observe(preview());
  try {
    expect([...answer().querySelectorAll('td a')].map(link => link.getAttribute('data-flower-link-icon'))).toEqual(['color', 'mono']);
    await show(history(true));
    await expect.poll(() => preview().hidden).toBe(true);
    await paint();
    samples.push(position());
    expect(toolsTop()).toBeGreaterThan(125);
    expect(Math.max(...samples) - Math.min(...samples), samples.join(',')).toBeLessThanOrEqual(1);
    expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe('');
  } finally { record.disconnect(); }
});

it.each(readingPanes.flatMap(pane => [false, true, 'mixed'].map(intermediate => ({ pane, intermediate }))))(
  'holds the last line steady when answer actions appear in $pane (intermediate: $intermediate)', async ({ pane, intermediate }) => {
  await page.viewport(1180, 900);
  const mixed = intermediate === 'mixed';
  const prefix = mixed ? [text('intro', 'Checking.', 1), tool('check')] : [];
  const group = mixed ? { ...process, tool_count: 1 } : process;
  const children = new Map<string, ReadingNode[]>([['turn', prefix]]);
  const draft = { ...thought, id: 'answer', kind: 'assistant' as const, ordinal: mixed ? 3 : 2, text: 'Streamed paragraph.\n\n'.repeat(48) + 'Last line' };
  const { root, seed, show, publish } = await openTurn(children, () => group, false, [draft], undefined, pane);
  const last = () => [...root.querySelectorAll('[data-flower-message-id="answer"] p')].find(row => row.textContent === 'Last line');
  await expect.poll(last).toBeTruthy();
  if (pane === 'subagent') {
    const panel = root.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
    await expect.poll(() => panel.dataset.floatingPresence).toBe('open');
    await Promise.all(panel.getAnimations().map(animation => animation.finished));
  }
  const viewport = last()!.closest<HTMLElement>('.flower-chat-transcript, .flower-side-transcript, .flower-subagent-detail-transcript')!;
  const atTail = () => viewport.scrollTop > 0 && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1;
  const bottom = () => last()?.getBoundingClientRect().bottom ?? -Infinity;
  // Opening a long live draft can still be scrolling when its last paragraph mounts.
  // Start the publication trace only at a stationary, fully followed tail.
  await expect.poll(async () => {
    if (!atTail()) return false;
    const prior = bottom();
    await paint();
    return atTail() && Math.abs(prior - bottom()) < 0.1;
  }, { timeout: 5000 }).toBe(true);
  expect(viewport.querySelector('.flower-answer-actions')).toBeNull();
  const positions = [bottom()];
  const final = text(draft.id, draft.text, draft.ordinal);
  let unexpectedHeaders = 0;
  let frame = requestAnimationFrame(function measure() {
    positions.push(bottom());
    if (Boolean(viewport.querySelector('[data-flower-turn-header]')) !== mixed) unexpectedHeaders++;
    frame = requestAnimationFrame(measure);
  });
  try {
    if (intermediate) {
      children.set('turn', [...prefix, final]);
      await publish([], 'publishing', true, false, 'published');
      await expect.poll(() => viewport.querySelector('.flower-reading-process-body [data-flower-message-id="answer"] p')).toBeTruthy();
      await paint(); await paint();
      expect(getComputedStyle(viewport, '::after').height).toBe('0px');
      children.set('turn', prefix);
    }
    await show(publishedTranscript(seed, [...(mixed ? [group] : []), { ...final, item: { ...final.item!, final: true } }], 0, {
      leaf: 'done', children, current: { view_version: intermediate ? 3 : 2, turn_id: 'turn', run_id: 'run', items: [], activity: 'idle', last_outcome: 'completed' },
      turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
        outcome: 'completed', ended_at: process.created_at, final_boundary_complete: true } },
    }));
    await expect.poll(() => viewport.querySelector('.flower-answer-actions')).toBeTruthy();
    await expect.poll(atTail).toBe(true);
    await paint();
    positions.push(bottom());
    expect.soft(unexpectedHeaders).toBe(0);
    expect(Math.max(...positions) - Math.min(...positions), positions.join(',')).toBeLessThanOrEqual(1);
  } finally { cancelAnimationFrame(frame); }
});

it.each(readingPanes)('starts disclosing provisional prose only when real work arrives in %s', async pane => {
  const thinking: ReadingNode = { ...process, key: { kind: 'item', id: 'thought' }, item: { kind: 'thinking', canonical_ordinal: 1, text: 'Consider options' } };
  const children = new Map([['turn', [thinking, text('first', 'Checking.', 2), text('second', 'A second paragraph.', 3)]]]);
  const { root, turnButton, publish } = await openTurn(children, () => process, false, [], undefined, pane);
  const first = () => root.querySelector('[data-flower-reading-item="first"] p');
  await expect.poll(first).toBeTruthy();
  const paragraph = first();
  expect.soft(turnButton()).toBeNull();
  expect(paragraph?.closest('[data-flower-answer-tail]')).toBeTruthy();
  await publish([{ ...thought, id: 'later', kind: 'assistant', ordinal: 4, text: 'More prose.' }], 'initial', true);
  await expect.poll(() => root.querySelector('[data-flower-answer-tail] [data-flower-message-id="later"]')).toBeTruthy();
  expect(paragraph?.closest('[data-flower-answer-tail]')).toBeNull();
  expect(turnButton()).toBeNull();
  await publish([occurrence('inspect', 4)], 'initial', true);
  await expect.poll(() => turnButton()?.getAttribute('aria-expanded')).toBe('true');
  expect(first()).toBe(paragraph);
  expect(paragraph?.closest('[data-flower-answer-tail]')).toBeNull();
  await userEvent.click(turnButton());
  await expect.poll(() => turnButton()?.getAttribute('aria-expanded')).toBe('false');
  await publish([], 'initial', true, false, 'withdrawn');
  expect(turnButton().getAttribute('aria-expanded')).toBe('false');
  await userEvent.click(turnButton());
  await expect.poll(() => first()?.textContent).toBe('Checking.');
  expect(turnButton().getAttribute('aria-expanded')).toBe('true');
});

it.each(['approval', 'failed'] as const)('keeps the disclosure for %s even when all loaded members are prose', async state => {
  const children = new Map([['turn', [text('note', 'Checking the result.', 1)]]]);
  const { root, seed, show, turnButton } = await openTurn(children, () => process, false);
  await expect.poll(() => root.querySelector('[data-flower-reading-item="note"] p')).toBeTruthy();
  expect(turnButton()).toBeNull();
  await show(publishedTranscript(seed, [process], 0, {
    leaf: state, children, current: { view_version: 2, turn_id: 'turn', run_id: 'run', items: [],
      ...(state === 'approval' ? { activity: 'active', attention: { approval_count: 1 } } : { activity: 'idle', last_outcome: 'failed' }) },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      ...(state === 'failed' && { outcome: 'failed', ended_at: process.created_at, has_failure: true }) } },
  }));
  await expect.poll(() => turnButton()?.checkVisibility()).toBe(true);
  expect(root.querySelector('[data-flower-reading-item="note"] p')?.textContent).toBe('Checking the result.');
  expect(root.querySelector('[data-flower-answer-tail]')).toBeNull();
});

it.each(livePanes)('keeps the common prefix clear and reveals the disclosure last in %s', async pane => {
  await page.viewport(1180, 900);
  const started = Date.now() - 1200;
  const file = (name: string, ordinal: number) => {
    const item = occurrence(name, ordinal);
    return { ...item, activity: { ...item.activity!, started_at_unix_ms: started } };
  };
  const previous = file('frames.go', 3);
  const { buttons, publish } = await openTurn(new Map([['turn', [text('intro', 'Checking', 1), sequence('earlier', 2)]]]),
    () => process, true, [previous], undefined, pane);
  const button = buttons()[0];
  if (pane === 'subagent') {
    const panel = button.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
    await expect.poll(() => panel.dataset.floatingPresence).toBe('open');
    await Promise.all(panel.getAnimations().map(animation => animation.finished));
  }
  await document.fonts.ready;
  const chevron = button.querySelector('.flower-tool-sequence-chevron')!;
  const focus = () => button.getAnimations({ subtree: true }).find(animation => animation.id === 'flower-heading-focus');
  expect(focus()).toBeUndefined();
  const baseline = () => button.querySelector<HTMLElement>('.flower-activity-inline-title')!.offsetTop;
  const top = baseline();
  const height = button.offsetHeight;
  await publish([file('frames_test.go', 4)]);
  expect(button.textContent).toContain('Inspect frames_test.go');
  const animation = focus()!;
  expect(animation).toBeDefined();
  animation.pause();
  animation.currentTime = Number(animation.effect!.getTiming().duration) * 0.45;
  const target = (animation.effect as KeyframeEffect).target!;
  const title = button.querySelector('.flower-activity-inline-title-target')!;
  const prefix = document.createRange();
  prefix.setStart(title.firstChild!, 0);
  prefix.setEnd(title.firstChild!, title.textContent!.indexOf('_test'));
  const boundary = prefix.getBoundingClientRect().right - target.getBoundingClientRect().left;
  expect(parseFloat(getComputedStyle(target).getPropertyValue('--flower-focus-start'))).toBeCloseTo(boundary, 0);
  expect(getComputedStyle(target, '::after').backdropFilter).toContain('blur');
  expect(getComputedStyle(chevron).opacity).toBe('0');
  if (pane === 'main' && import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') {
    await page.screenshot({ element: button, path: '__screenshots__/flower-focus-midpoint.png' });
  }
  expect(baseline()).toBe(top);
  expect(button.offsetHeight).toBe(height);
  await publish([file('frames_test.go', 4)]);
  expect(focus()).toBe(animation);
  const edge = () => parseFloat(getComputedStyle(target).getPropertyValue('--flower-focus-edge'));
  const painted = edge();
  await publish([file('frames_test.go extended', 5)]);
  expect(focus()).toBe(animation);
  expect(edge()).toBeCloseTo(painted, 0);
  expect(getComputedStyle(chevron).opacity).toBe('0');
  expect(button.textContent).toContain('frames_test.go extended');
  animation.currentTime = Number(animation.effect!.getTiming().duration) * 0.9;
  await publish([file('frames_tests.go', 6)]);
  const edited = button.querySelector('.flower-activity-inline-title-target')!;
  prefix.setStart(edited.firstChild!, 0);
  prefix.setEnd(edited.firstChild!, edited.textContent!.indexOf('s.go'));
  expect(parseFloat(getComputedStyle(target).getPropertyValue('--flower-focus-start')))
    .toBeCloseTo(prefix.getBoundingClientRect().right - target.getBoundingClientRect().left, 0);
  expect(getComputedStyle(chevron).opacity).toBe('0');
  focus()!.finish();
  await expect.poll(() => getComputedStyle(chevron).opacity).toBe('1');
  expect(button.querySelector('[data-flower-focus]')).toBeNull();
  expect(buttons()[0]).toBe(button);
});

async function openStreamingTools(pane: string) {
  await page.viewport(1180, 900);
  const prose = (id: string, count: number) => Array.from({ length: count }, (_, i) => id + ' paragraph ' + i).join('\n\n');
  const rows = [text('lead', prose('Earlier', 30), 1), sequence('batch', 10), text('note', 'Checking the next file.', 12), tool('last')];
  const children = new Map<string, ReadingNode[]>([['turn', rows], ['batch', Array.from({ length: 10 }, (_, i) => tool('check-' + i))]]);
  const { buttons, publish } = await openTurn(children, () => process, true, [], undefined, pane);
  const button = buttons()[0];
  const viewport = button.closest<HTMLElement>('.flower-chat-transcript, .flower-side-transcript, .flower-subagent-detail-transcript')!;
  const atLatest = () => viewport.scrollTop > 0 && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1
    && !viewport.style.getPropertyValue('--flower-reading-tail-space') && !viewport.parentElement?.querySelector('[data-flower-scroll-to-latest]');
  await expect.poll(atLatest).toBe(true);
  const toggle = async (state: 'open' | 'closed') => {
    await userEvent.click(button);
    const body = document.getElementById(button.getAttribute('aria-controls')!)!;
    await expect.poll(() => body.dataset.motion, { timeout: 3000 }).toBe(state);
    return body;
  };
  const wheel = async (deltaY: number) => {
    const input = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
    await input.wheelScrollRegion({ regionSelector: '.' + viewport.classList[0], deltaY, preserveScroll: true });
  };
  const append = async (nudge = false) => {
    const note = (id: string, ordinal: number) => ({ ...thought, kind: 'assistant' as const, id, ordinal, text: prose(id, 10) });
    const next = [note('checkpoint', 14), occurrence('first', 15, 'success'), occurrence('second', 16)];
    await publish(next);
    await expect.poll(() => buttons().length).toBe(2);
    if (nudge) await wheel(8);
    await publish([...next, note('newest', 17)]);
    await expect.poll(() => viewport.innerText).toContain('newest paragraph 9');
  };
  const appendAndFollow = async (nudge = false) => {
    const top = viewport.scrollTop;
    await append(nudge);
    const distance = viewport.scrollHeight - viewport.clientHeight - top;
    expect(distance).toBeGreaterThan(0);
    await expect.poll(() => viewport.scrollTop - top).toBeGreaterThan(distance / 2);
    await expect.poll(atLatest).toBe(true);
  };
  return { viewport, button, atLatest, toggle, wheel, append, appendAndFollow, publish };
}

it.each(livePanes)('keeps following fresh output with tools expanded in %s', async pane => {
  const { viewport, button, toggle, publish, atLatest } = await openStreamingTools(pane);
  await toggle('open');
  for (const count of [12, 28]) {
    const text = Array.from({ length: count }, (_, index) => 'Tool update ' + index).join('\n\n');
    await publish([{ ...thought, kind: 'assistant', id: 'continued', ordinal: 14, text }], 'initial', count === 28);
    await expect.poll(() => viewport.innerText).toContain('Tool update ' + (count - 1));
    await expect.poll(atLatest, { timeout: 3000 }).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('true');
  }
});

it.each(livePanes)('protects selection, yields to reading and follows again at the native bottom in %s', async pane => {
  const { viewport, atLatest, wheel, publish } = await openStreamingTools(pane);
  const items: FlowerRuntimeCurrentItem[] = [];
  const grow = async (label: string) => {
    items.push({ ...thought, kind: 'assistant', id: label, ordinal: 14 + items.length, text: (label + ' paragraph.\n\n').repeat(8) });
    await publish([...items], 'initial', true);
    await expect.poll(() => viewport.innerText).toContain(label + ' paragraph.');
    await paint();
  };
  const top = viewport.scrollTop;
  const paragraph = [...viewport.querySelectorAll('p')].find(row => row.textContent === 'Checking the next file.')!;
  const selection = document.getSelection()!;
  try {
    selection.selectAllChildren(paragraph);
    await paint();
    await grow('selected');
    expect(selection.toString()).toBe('Checking the next file.');
    expect(Math.abs(viewport.scrollTop - top)).toBeLessThanOrEqual(1);
  } finally { selection.removeAllRanges(); }
  await wheel(4000);
  await expect.poll(atLatest).toBe(true);
  await wheel(-85);
  await expect.poll(atLatest).toBe(false);
  const paused = viewport.scrollTop;
  await grow('paused');
  expect(Math.abs(viewport.scrollTop - paused)).toBeLessThanOrEqual(1);
  await wheel(4000);
  await expect.poll(atLatest).toBe(true);
  await wheel(-0.05);
  await grow('resumed');
  await expect.poll(atLatest).toBe(true);
  expect(viewport.scrollTop).toBeGreaterThan(paused + 300);
});

it('follows continuous text and tool batches without input through publication', async () => {
  const { viewport, atLatest, publish } = await openStreamingTools('main');
  const items: FlowerRuntimeCurrentItem[] = [];
  for (let index = 0; index < 16; index++) {
    const ordinal = 14 + items.length;
    items.push({ ...thought, kind: 'assistant', id: 'step-' + index, ordinal, text: 'Progress update ' + index },
      occurrence('read-' + index, ordinal + 1, 'success'), occurrence('list-' + index, ordinal + 2, 'success'));
    await publish([...items], 'initial', true);
    expect(viewport.parentElement?.querySelector('[data-flower-scroll-to-latest]')).toBeNull();
  }
  await expect.poll(() => viewport.innerText).toContain('Progress update 15');
  await expect.poll(atLatest, { timeout: 5000 }).toBe(true);
});

describe('expanded detail continuity', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, index) => 'Reading line ' + index + '.').join('\n\n');
  const lead = text('lead', lines(30), 1);
  const note = text('note', lines(7), 4);
  const id = 'tool:turn:inspect';
  const identity = { thread_id: 'reading-sequence', item_id: id, turn_id: 'turn', run_id: 'run' };
  const reasoning = 'Previously recorded reasoning.\n'.repeat(60);
  const goal = { operation: 'review', applied: false, version: 3, outcome: 'continue' } as const;
  const output = (revision: number) => 'Result ' + revision + '\n' + lines(16);

  async function inspect(pane: string, type: 'terminal' | 'thinking' | 'goal' = 'terminal') {
    await page.viewport(1180, 900);
    const activity: ReadingNode = type === 'goal' ? { ...tool(id), tool: { name: 'goal_manage', status: 'success', renderer: 'structured', goal, facts: 8 } } : tool(id);
    const record: ReadingNode = { ...process, key: { kind: 'item', id: 'record' }, item: {
      kind: 'thinking', canonical_ordinal: 3, thinking_detail_bytes: reasoning.length,
    } };
    const rows = [lead, activity, ...(type === 'thinking' ? [record] : []), note];
    const children = new Map([['turn', rows]]);
    const structure = vi.fn<NonNullable<DetailTransport['loadActivityStructure']>>(async (_thread, request) => ({
      ...identity, tool_call_id: 'inspect', version: 'same-shape', field: { path: '/payload', kind: 'object', count: 1 },
      children: type === 'goal' ? [{ path: '/payload/goal', kind: 'object', count: 4 }]
        : [{ path: '/payload/output', kind: 'string', bytes: output(request.reading!.revision).length }], next: 1, has_more: false,
    }));
    const value = vi.fn<NonNullable<DetailTransport['loadActivityValue']>>(async (_thread, request) => ({
      ...identity, path: request.path, ...(type === 'goal' ? { value: goal, text_fields: [
        { path: '/payload/goal/text', kind: 'string' as const, bytes: lines(4).length, inline_text: lines(4) },
      ] } : { value: { output: output(request.reading!.revision) } }),
    }));
    const body = vi.fn<NonNullable<DetailTransport['loadHistoryBody']>>(async (threadID, request) => fixtureChunk(threadID, request, reasoning));
    const { root, publish } = await openTurn(children, () => process, false, [], undefined, pane, {
      loadActivityStructure: structure, loadActivityValue: value, loadHistoryBody: body,
    });
    const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
    const selector = '[data-flower-activity-item-id="' + id + '"] button.flower-activity-inline-button';
    await expect.poll(() => !!find(selector)).toBe(true);
    const trigger = find(selector);
    const viewport = trigger.closest<HTMLElement>('.flower-chat-transcript, .flower-subagent-detail-transcript, .flower-side-transcript')!;
    await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
    const open = async (button: HTMLElement) => {
      await userEvent.click(button);
      const panel = root.ownerDocument.getElementById(button.getAttribute('aria-controls')!)!;
      await expect.poll(() => panel.dataset.state, { timeout: 3500 }).toBe('open');
      return panel;
    };
    const panel = await open(trigger);
    const content = () => panel.querySelector<HTMLElement>(type === 'goal' ? '.flower-goal-review-text' : '.flower-activity-terminal-output')!;
    await expect.poll(() => content()?.textContent).toContain(type === 'goal' ? 'Reading line 3' : 'Result 1');
    if (type === 'thinking') {
      await open(find('.flower-thinking-record button'));
      await expect.poll(() => find('.flower-thinking-content')?.textContent).toBe(reasoning);
    }
    await paint();
    return { rows, publish, find, trigger, panel, content, viewport, structure, value, body };
  }

  const inspections = [...readingPanes, 'terminal', 'thinking', 'goal'].flatMap(mode =>
    (['following', 'reading'] as const).map(intent => ({ mode, intent })));
  it.each(inspections)('retains inspected details through streaming and refresh in $mode while $intent', async ({ mode, intent }) => {
    const type = mode === 'thinking' || mode === 'goal' ? mode : 'terminal';
    const { rows, publish, find, trigger, panel, content, viewport, structure, value, body } = await inspect(type === 'terminal' ? mode : 'main', type);
    const result = content();
    const inspected = type === 'thinking' ? find('.flower-thinking-content') : result;
    const following = find('[data-flower-reading-item="note"]');
    const focused = document.activeElement;
    inspected.scrollTop = 43;
    await paint();
    const start = viewport.scrollTop;
    if (intent === 'reading') {
      // The inner field owns its scroll. Establish separate, actual upward
      // travel in the transcript before expecting a stationary screen anchor.
      const settled = new Promise<void>(resolve => viewport.addEventListener('scrollend', () => resolve(), { once: true }));
      await userEvent.keyboard('{ArrowUp}');
      await settled;
      expect(viewport.scrollTop).toBeLessThan(start - 10);
    }
    const visible = () => inspected.isConnected && result.isConnected && trigger.getAttribute('aria-expanded') === 'true'
      && panel.dataset.state === 'open' && document.activeElement === focused && content() === result;
    const geometry = () => {
      // While following, only the viewport moves. During history reading both
      // the on-screen positions and the viewport offset must remain fixed.
      const offset = intent === 'following' ? viewport.scrollTop : 0;
      return [panel.getBoundingClientRect().height, trigger.getBoundingClientRect().top + offset,
        inspected.getBoundingClientRect().top + offset, inspected.scrollTop, following.getBoundingClientRect().top + offset,
        viewport.scrollTop - offset];
    };
    const initial = geometry();
    expect(visible()).toBe(true);
    if (type !== 'goal') expect(inspected.scrollTop).toBe(43);
    const frames: number[][] = [];
    let frame = requestAnimationFrame(function sample() {
      frames.push(visible() ? geometry() : []);
      frame = requestAnimationFrame(sample);
    });
    try {
      const drafts: FlowerRuntimeCurrentItem[] = [];
      for (let index = 0; index < 8; index++) {
        drafts.push(occurrence('other-' + index, 5 + index, 'success'));
        await publish([...drafts], 'initial', true);
      }
      for (let index = 0; index < 3; index++) {
        rows.push(text('progress-' + index, 'Published progress ' + index, 14 + index));
        await publish([], 'published-' + index, true);
        await expect.poll(() => viewport.innerText).toContain('Published progress ' + index);
      }
      await paint();
      const gap = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
      if (intent === 'following') {
        await expect.poll(gap).toBeLessThanOrEqual(1);
        expect(viewport.scrollTop).toBeGreaterThan(start + 10);
      } else expect(gap()).toBeGreaterThan(10);
    } finally { cancelAnimationFrame(frame); }
    expect(structure).toHaveBeenCalledTimes(1);
    expect(value).toHaveBeenCalledTimes(1);
    expect(body).toHaveBeenCalledTimes(type === 'thinking' ? 1 : 0);
    expect(frames.length).toBeGreaterThan(15);
    expect(frames.every(values => values.length === initial.length)).toBe(true);
    expect(Math.max(...frames.flatMap(values => values.map((entry, index) => Math.abs(entry - initial[index]))))).toBeLessThanOrEqual(1);
  });

  it('keeps accepted output mounted while the same call changes revision in two steps', async () => {
    const { rows, publish, panel, content, structure, value } = await inspect('main');
    const shape = deferred<void>(), fields = deferred<void>();
    const readShape = structure.getMockImplementation()!, readValue = value.getMockImplementation()!;
    structure.mockImplementationOnce(async (...args) => { await shape.promise; return readShape(...args); });
    value.mockImplementationOnce(async (...args) => { await fields.promise; return readValue(...args); });
    const original = content();
    original.scrollTop = 43;
    const height = panel.getBoundingClientRect().height;
    const stable = () => {
      expect(content()).toBe(original);
      expect(original.textContent).toContain('Result 1');
      expect(original.scrollTop).toBe(43);
      expect(panel.getBoundingClientRect().height).toBeCloseTo(height, 0);
    };
    try {
      rows[1] = { ...rows[1], revision: 2 };
      await publish([], 'new-version', true);
      await expect.poll(() => structure.mock.calls.length).toBe(2);
      await paint(); stable();
      shape.resolve();
      await expect.poll(() => value.mock.calls.length).toBe(2);
      await paint(); stable();
    } finally { shape.resolve(); fields.resolve(); }
    await expect.poll(() => content()?.textContent).toContain('Result 2');
    expect(content()).toBe(original);
    expect(value.mock.calls.map(([, request]) => request.reading!.revision)).toEqual([1, 2]);
  });

  it.each(['tool', 'thinking'])('retains a manually inspected %s in a direct group until the last inspection closes', async type => {
    const record: ReadingNode = { ...process, key: { kind: 'item', id: 'thought-record' }, item: {
      kind: 'thinking', canonical_ordinal: 2, thinking_detail_bytes: reasoning.length,
    } };
    const group = sequence(id, 2);
    const members = [tool(id), record, tool('second')];
    const children = new Map([['turn', [group]], [id, members]]);
    const { root, buttons, publish, turnButton } = await openTurn(children, () => ({ ...process, tool_count: 2 }), false, [], undefined, 'main', {
      loadHistoryBody: async (threadID, request) => fixtureChunk(threadID, request, reasoning),
      loadActivityStructure: async () => ({ ...identity, version: 'shape', field: { path: '/payload', kind: 'object', count: 1 },
        children: [{ path: '/payload/output', kind: 'string', bytes: 8 }], next: 1, has_more: false }),
      loadActivityValue: async (_thread, request) => ({ ...identity, path: request.path, value: { output: 'terminal' } }),
    });
    await userEvent.click(turnButton());
    const toolButton = () => root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="' + id + '"] .flower-activity-inline-button')!;
    await expect.poll(() => !!toolButton()).toBe(true);
    const inspected = type === 'tool' ? toolButton() : root.querySelector<HTMLButtonElement>('.flower-thinking-record button')!;
    await userEvent.click(inspected);
    const content = () => root.querySelector<HTMLElement>(type === 'tool' ? '.flower-activity-terminal-output' : '.flower-thinking-content');
    await expect.poll(() => content()?.textContent).toContain(type === 'tool' ? 'terminal' : reasoning);
    const original = content();
    const top = inspected.getBoundingClientRect().top;
    children.set('turn', [group, text('prose', 'New mixed prose.', 4)]);
    await publish([], 'mixed', true);
    await expect.poll(() => root.innerText).toContain('New mixed prose.');
    expect(content()).toBe(original);
    expect(inspected.getBoundingClientRect().top).toBeCloseTo(top, 0);
    expect(buttons()).toHaveLength(0);
    expect(document.activeElement).toBe(inspected);
    await userEvent.click(inspected);
    await expect.poll(() => buttons()[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(content()).toBeNull();
  });

  it('keeps accepted content and retries a failed refresh only on request', async () => {
    const { rows, publish, find, panel, content, value } = await inspect('main');
    const original = content();
    value.mockRejectedValueOnce(new Error('Invalid output range.'));
    rows[1] = { ...rows[1], revision: 2 };
    await publish([], 'refresh', true);
    const retry = () => find('.flower-chat-notices .flower-history-navigation button');
    await expect.poll(() => retry()?.textContent).toContain('Retry');
    await publish([occurrence('other', 5)], 'refresh', true);
    expect(value).toHaveBeenCalledTimes(2);
    expect(content()).toBe(original);
    expect(panel.textContent).toContain('Result 1');
    await userEvent.click(retry());
    await expect.poll(() => content()?.textContent).toContain('Result 2');
    expect(content()).toBe(original);
    expect(value).toHaveBeenCalledTimes(3);
  });

  it.each(['forbidden', 'retired', 'other call', 'other run', 'other item'])('drops the accepted view on %s and never publishes another owner', async mode => {
    const { rows, publish, panel, structure, value } = await inspect('main');
    const readShape = structure.getMockImplementation()!;
    if (mode === 'other call') structure.mockImplementationOnce(async (...args) => ({ ...await readShape(...args), tool_call_id: 'different' }));
    else if (mode === 'other run') value.mockResolvedValueOnce({ ...identity, run_id: 'different', path: '/payload', value: { output: 'foreign output' } });
    else if (mode === 'other item') value.mockResolvedValueOnce({ ...identity, item_id: 'other', path: '/payload', value: { output: 'foreign output' } });
    else value.mockRejectedValueOnce({ status: mode === 'forbidden' ? 403 : 410 });
    rows[1] = { ...rows[1], revision: 2 };
    await publish([], 'invalid', true);
    await expect.poll(() => panel.textContent).not.toContain('Result 1');
    await publish([occurrence('other', 5)], 'invalid', true);
    expect(panel.textContent).not.toContain('foreign output');
    expect(panel.textContent).not.toContain('Result 2');
    expect(value).toHaveBeenCalledTimes(mode === 'other call' ? 1 : 2);
  });

  it('cancels a pending revision on close and reads only the latest when reopened', async () => {
    const { rows, publish, trigger, panel, value } = await inspect('main');
    const held = deferred<void>();
    const readValue = value.getMockImplementation()!;
    value.mockImplementationOnce(async (...args) => { await held.promise; return readValue(...args); });
    try {
      rows[1] = { ...rows[1], revision: 2 };
      await publish([], 'second', true);
      await expect.poll(() => value.mock.calls.length).toBe(2);
      await userEvent.click(trigger);
      await expect.poll(() => value.mock.calls[1][2]?.aborted).toBe(true);
      await expect.poll(() => panel.isConnected).toBe(false);
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      rows[1] = { ...rows[1], revision: 3 };
      await publish([], 'third', true);
      expect(value).toHaveBeenCalledTimes(2);
      await userEvent.click(trigger);
      await expect.poll(() => trigger.ownerDocument.getElementById(panel.id)?.textContent).toContain('Result 3');
    } finally { held.resolve(); }
    await paint();
    expect(trigger.ownerDocument.getElementById(panel.id)?.textContent).toContain('Result 3');
    expect(value.mock.calls.map(([, request]) => request.reading!.revision)).toEqual([1, 2, 3]);
  });

  it('preserves selected Goal text when an identical field is republished under reduced motion', async () => {
    const media = commands as unknown as { emulateMediaPreferences(preference: { reducedMotion: 'reduce' | 'no-preference' }): Promise<void> };
    const selection = document.getSelection()!;
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    try {
      const { rows, publish, content, value } = await inspect('main', 'goal');
      const field = content();
      const chunk = field.querySelector('[data-field-offset]')!;
      selection.selectAllChildren(chunk);
      expect(selection.toString()).toContain('Reading line 3');
      rows[1] = { ...rows[1], revision: 2 };
      await publish([], 'refreshed', true);
      await expect.poll(() => value.mock.calls.length).toBe(2);
      await paint();
      expect(content()).toBe(field);
      expect(chunk.isConnected).toBe(true);
      expect(selection.toString()).toContain('Reading line 3');
    } finally {
      selection.removeAllRanges();
      await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    }
  });

  it.each([false, true])('pauses following on native goal disclosure and respects manual reading (%s) after close', async interrupted => {
    const record: ReadingNode = { ...process, key: { kind: 'item', id: 'user-goal' }, item: { kind: 'goal', canonical_ordinal: 2,
      goal: { operation: 'set', actor: 'user', at: process.created_at, goal: { version: 2, status: 'active', actor: 'user', text: lines(8) } } } };
    const { root, publish } = await openTurn(new Map([['turn', [lead, record, note]]]), () => process, false);
    const summary = () => root.querySelector<HTMLElement>('.flower-goal-history summary')!;
    await expect.poll(() => !!summary()).toBe(true);
    const button = summary();
    const viewport = button.closest<HTMLElement>('.flower-chat-transcript')!;
    const gap = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
    await expect.poll(gap).toBeLessThanOrEqual(1);
    const top = button.getBoundingClientRect().top;
    await userEvent.click(button);
    await paint();
    expect(button.closest('details')?.open).toBe(true);
    await publish([{ ...thought, kind: 'assistant', id: 'reply', ordinal: 5, text: 'Streaming goal update.\n\n' + lines(12) }], 'initial', true);
    await expect.poll(() => viewport.innerText).toContain('Streaming goal update.');
    expect(button.getBoundingClientRect().top).toBeCloseTo(top, 0);
    expect(gap()).toBeGreaterThan(200);
    if (interrupted) {
      const input = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
      await input.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -60, preserveScroll: true });
      await expect.poll(() => button.getBoundingClientRect().top).toBeGreaterThan(top + 10);
    }
    const readingTop = viewport.scrollTop;
    button.focus({ preventScroll: true });
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => button.closest('details')?.open).toBe(false);
    if (!interrupted) await expect.poll(gap).toBeLessThanOrEqual(1);
    else {
      await paint();
      expect(viewport.scrollTop).toBeCloseTo(readingTop, 0);
      expect(gap()).toBeGreaterThan(200);
    }
  });
});

describe('tool disclosure scroll continuity', () => {
  it.each(livePanes)('follows interleaved output after collapsing a live tool group at the bottom in %s', async pane => {
    const { atLatest, toggle, wheel, appendAndFollow } = await openStreamingTools(pane);
    await toggle('open');
    await wheel(1000);
    await expect.poll(atLatest).toBe(true);
    await toggle('closed');
    await expect.poll(atLatest).toBe(true);
    await appendAndFollow();
  });

  it('settles a partial tool collapse immediately with reduced motion', async () => {
    const media = commands as unknown as { emulateMediaPreferences(preference: { reducedMotion: 'reduce' | 'no-preference' }): Promise<void> };
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    try {
      const { button, toggle, wheel, atLatest, appendAndFollow } = await openStreamingTools('main');
      await toggle('open');
      await wheel(160);
      expect(atLatest()).toBe(false);
      button.focus({ preventScroll: true });
      await userEvent.keyboard('{Enter}');
      await paint();
      expect(document.activeElement).toBe(button);
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(atLatest()).toBe(true);
      await appendAndFollow();
    } finally { await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); }
  });

  it('keeps the real range when an upward scroll interrupts closing a tool group', async () => {
    const { viewport, button, toggle, wheel, append } = await openStreamingTools('main');
    const body = await toggle('open');
    const initial = viewport.scrollTop;
    await wheel(200);
    button.click();
    const motion = body.getAnimations()[0];
    motion.pause();
    motion.currentTime = 40;
    await wheel(-50);
    expect(viewport.scrollTop - initial).toBeCloseTo(150, 0);
    motion.play();
    await expect.poll(() => body.dataset.motion).toBe('closed');
    await paint();
    expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe('');
    await append();
    await expect.poll(() => viewport.parentElement?.querySelector('[data-flower-scroll-to-latest]')).toBeTruthy();
    expect(viewport.scrollTop).toBe(initial);
  });

  it('holds the open tool height before the first active collapse frame', async () => {
    const { viewport, button, toggle, wheel } = await openStreamingTools('main');
    const body = await toggle('open');
    await wheel(160);
    const height = body.offsetHeight;
    const top = viewport.scrollTop;
    button.click();
    const motion = body.getAnimations()[0];
    motion.pause();
    motion.currentTime = -0.05;
    await paint();
    expect(body.offsetHeight).toBe(height);
    expect(viewport.scrollTop).toBe(top);
    motion.finish();
    await expect.poll(() => body.dataset.motion).toBe('closed');
  });

  it.each(readingPanes.flatMap(pane => ['halfway', 'near end'].map(position => ({ pane, position }))))(
    'bounds a partially scrolled tool collapse to real content at $position in $pane', async ({ pane, position }) => {
      const { viewport, atLatest, toggle, wheel, appendAndFollow } = await openStreamingTools(pane);
      await toggle('open');
      await paint();
      const opened = viewport.scrollTop;
      const remaining = viewport.scrollHeight - viewport.clientHeight - opened;
      const delta = position === 'halfway' ? Math.round(remaining / 2) : remaining - 2;
      await wheel(delta);
      await paint();
      const before = viewport.scrollTop;
      expect(Math.abs(before - opened - delta)).toBeLessThanOrEqual(1);
      expect(viewport.scrollHeight - viewport.clientHeight - before).toBeGreaterThan(1);
      const samples: { top: number; bottom: number; space: number }[] = [];
      let frame = requestAnimationFrame(function measure() {
        const space = parseFloat(viewport.style.getPropertyValue('--flower-reading-tail-space')) || 0;
        samples.push({ top: viewport.scrollTop, bottom: viewport.scrollHeight - viewport.clientHeight - space, space });
        frame = requestAnimationFrame(measure);
      });
      try {
        await toggle('closed');
        await paint();
      } finally { cancelAnimationFrame(frame); }
      expect(Math.max(...samples.map(sample => sample.space))).toBe(0);
      expect(Math.max(...samples.map(({ top, bottom }) => Math.abs(top - Math.min(before, bottom))))).toBeLessThanOrEqual(1);
      expect(samples.some(({ top }) => top < before && top > viewport.scrollTop)).toBe(true);
      expect(atLatest()).toBe(true);
      await appendAndFollow();
    },
  );

  it.each(['scroll up', 'new content'])('respects reading intent when closing after a partial scroll and %s', async mode => {
    const { viewport, toggle, wheel, append } = await openStreamingTools('main');
    const initial = viewport.scrollTop;
    await toggle('open');
    await wheel(160);
    if (mode === 'scroll up') await wheel(-60);
    else await append();
    const before = viewport.scrollTop;
    expect(before).toBeGreaterThan(initial);
    await toggle('closed');
    await paint();
    if (mode === 'scroll up') await append();
    await expect.poll(() => viewport.parentElement?.querySelector('[data-flower-scroll-to-latest]')).toBeTruthy();
    expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe('');
    expect(Math.abs(viewport.scrollTop - (mode === 'scroll up' ? initial : before))).toBeLessThanOrEqual(1);
  });

  it('resumes following when a temporary inspection ends and a downward wheel overtakes the next reply', async () => {
    const { atLatest, toggle, appendAndFollow } = await openStreamingTools('main');
    await toggle('open');
    expect(atLatest()).toBe(false);
    await toggle('closed');
    await expect.poll(atLatest).toBe(true);
    await appendAndFollow(true);
  });

  it.each(['blur', 'plain click', 'wheel without movement'])('resumes a live group after %s and collapse', async action => {
    const { viewport, toggle, appendAndFollow } = await openStreamingTools('main');
    await toggle('open');
    if (action === 'blur') window.dispatchEvent(new Event('blur'));
    if (action === 'plain click') await userEvent.click([...viewport.querySelectorAll('p')].find(p => p.textContent === 'Checking the next file.')!);
    if (action === 'wheel without movement') viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -0.05 }));
    await paint();
    await toggle('closed');
    await paint();
    await appendAndFollow();
  });

  it.each(['reading', 'selection'])('keeps the reading position after tool inspection interrupted by %s', async mode => {
    const { viewport, toggle, wheel, append } = await openStreamingTools('main');
    await toggle('open');
    if (mode === 'reading') await wheel(-60);
    if (mode === 'selection') {
      const paragraph = [...viewport.querySelectorAll('p')].at(-1)!;
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      expect(document.getSelection()?.toString()).toBe('Checking the next file.');
      await paint();
    }
    try {
      const top = viewport.scrollTop;
      await toggle('closed');
      await append();
      await expect.poll(() => viewport.parentElement?.querySelector('[data-flower-scroll-to-latest]')).toBeTruthy();
      expect(Math.abs(viewport.scrollTop - top)).toBeLessThanOrEqual(1);
    } finally {
      document.getSelection()?.removeAllRanges();
    }
  });
});

it.each(livePanes)(
  'keeps earlier progress and tools out of the next response in %s', async pane => {
    const progress = { ...thought, kind: 'assistant' as const, id: 'progress', ordinal: 1, text: 'Inspecting the first request' };
    const calls = [occurrence('a', 2, 'success'), occurrence('b', 3)];
    const children = new Map<string, ReadingNode[]>([['turn', []]]);
    const { root, buttons, show, seed } = await openTurn(children, () => process, true, [progress, ...calls], undefined, pane);
    await expect.poll(() => root.innerText).toContain(progress.text);
    expect(buttons()).toHaveLength(1);

    const answer = { ...text('answer', 'First answer', 4), item: { kind: 'assistant', text: 'First answer', canonical_ordinal: 4, final: true } } as const;
    const prior = [{ ...process, tool_count: 2 }, answer];
    children.set('turn', [text(progress.id, progress.text, 1), sequence(calls[0].id, 2)]);
    children.set(calls[0].id, calls.map(call => tool(call.id)));
    const timing = { started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 };
    const completed = { ...timing, run_id: 'run', outcome: 'completed' as const, ended_at: process.created_at, final_boundary_complete: true };
    await show(publishedTranscript(seed, prior, 0, { children, leaf: 'settled', turns: { turn: completed },
      current: { view_version: 2, activity: 'idle', turn_id: 'turn', run_id: 'run', last_outcome: 'completed', items: [] } }));
    await expect.poll(() => root.innerText).toContain('First answer');

    const execution = { turn_id: 'second', run_id: 'next-run' };
    const question: ReadingNode = { ...process, ...execution, key: { kind: 'item', id: 'follow-up' },
      item: { kind: 'user', text: 'Follow-up question', canonical_ordinal: 5 } };
    const reply = { ...progress, ...execution, id: 'next-answer', ordinal: 6, text: 'Second answer' };
    const followUp = (streaming: boolean) => publishedTranscript(seed, [...prior, question], 0, {
      children, leaf: 'next-send', turns: { turn: completed, second: { ...timing, run_id: execution.run_id } },
      current: { ...execution, view_version: streaming ? 4 : 3, activity: 'active', items: streaming ? [reply] : [],
        run_progress: { phase: streaming ? 'streaming' : 'waiting_response' } },
    });
    const verifyTail = () => {
      const marker = root.querySelector('[data-flower-message-id="follow-up"]')!;
      const tail = document.createRange();
      tail.selectNodeContents(root);
      tail.setStartAfter(marker);
      const content = tail.cloneContents();
      expect(content.textContent).not.toContain(progress.text);
      expect(content.textContent).not.toContain('First answer');
      expect(content.querySelector('.flower-tool-sequence-toggle, [data-flower-activity-status]')).toBeNull();
      expect(root.querySelectorAll('[data-flower-message-id="answer"]')).toHaveLength(1);
    };
    await show(followUp(false));
    await expect.poll(() => root.querySelector('[data-flower-message-id="follow-up"]')).toBeTruthy();
    verifyTail();
    await show(followUp(true));
    await expect.poll(() => root.innerText).toContain(reply.text);
    verifyTail();
  },
);

it.each(['main', 'private', 'subagent'])('keeps each live tool sequence after intermediate prose through settlement in %s', async pane => {
  const children = new Map<string, ReadingNode[]>([['turn', []]]);
  const { root, buttons, publish } = await openTurn(children, () => process, false, [], undefined, pane);
  const note = (id: string, ordinal: number) => ({ ...thought, kind: 'assistant' as const, id, ordinal, text: `Checkpoint ${id}` });
  const first = note('one', 1), second = note('two', 4);
  const calls = [occurrence('a', 2, 'success'), occurrence('b', 3, 'success'), occurrence('c', 5, 'success'), occurrence('d', 6)];
  await publish([first, ...calls.slice(0, 2), second, ...calls.slice(2)]);
  await expect.poll(() => buttons().length).toBe(2);
  const [before, after] = buttons();
  expect(before.textContent).toContain('Inspect b');
  expect(after.textContent).toContain('Inspect d');
  const preview = { ...tool(calls[3].id).tool!, description: 'Inspect d', item_id: calls[3].id, started_at_unix_ms: 1000, ended_at_unix_ms: 1128 };
  children.set('turn', [text('one', first.text, 1), sequence(calls[0].id, 2), text('two', second.text, 4), { ...sequence(calls[2].id, 2), sequence_previews: [preview] }]);
  children.set(calls[2].id, calls.slice(2).map(call => tool(call.id)));
  await publish([], 'result', true);
  await expect.poll(() => after.querySelector('.flower-activity-inline-duration')?.textContent).toBe('128ms');
  expect(buttons()).toEqual([before, after]);
  await userEvent.click(after);
  const body = root.ownerDocument.getElementById(after.getAttribute('aria-controls')!)!;
  await expect.poll(() => [...body.querySelectorAll('[data-flower-activity-status="success"]')].map(node => node.closest('[data-flower-reading-node]')?.getAttribute('data-flower-reading-node')))
    .toEqual(calls.slice(2).map(call => JSON.stringify(['item', call.id])));
});

it.each(['main', 'subagent'])('shows published messages and discloses a delayed nested failure in %s', async pane => {
  await page.viewport(1200, 860);
  const children = new Map<string, ReadingNode[]>([['turn', []]]);
  const { root, show, seed, hold, read, turnButton, buttons } = await openTurn(children, () => process, false, [], undefined, pane);
  const question: ReadingNode = { ...process, key: { kind: 'item', id: 'original' },
    item: { kind: 'user', text: 'Read the public contract.', canonical_ordinal: 1 } };
  const answer: ReadingNode = { ...process, key: { kind: 'item', id: 'answer' },
    item: { kind: 'assistant', text: 'Verified after a retry.', canonical_ordinal: 5, final: true } };
  children.set('turn', [text('progress', 'Checking the adapter.', 2), sequence('checks', 2, 1)]);
  children.set('checks', [tool('first'), tool('second', 'error')]);
  const turn = { started_at: process.created_at, elapsed_ms: 1000, work_duration_ms: 1000, waiting_ms: 0,
    run_id: 'run', outcome: 'completed' as const, ended_at: '2026-12-06T09:00:01Z', final_boundary_complete: true };
  await show(publishedTranscript(seed, [question, { ...process, revision: 2, tool_count: 2, failure_count: 1 }, answer], 0, {
    children, leaf: 'settled', turns: { turn }, current: { view_version: 2, activity: 'idle', turn_id: 'turn', run_id: 'run', last_outcome: 'completed', items: [] },
  }));
  await expect.poll(() => root.innerText).toContain(answer.item!.text);
  expect(root.innerText).toContain(question.item!.text);
  expect(root.querySelector('.flower-message-copy-button-user')).toBeTruthy();
  expect(turnButton().querySelector('[data-flower-stat="failed"]')?.textContent).toContain('1 failed');
  if (turnButton().getAttribute('aria-expanded') === 'false') await userEvent.click(turnButton());
  await expect.poll(() => root.innerText).toContain('Checking the adapter.');
  await expect.poll(() => buttons().length).toBe(1);
  const pending = hold('sequence');
  await userEvent.click(buttons()[0]);
  await expect.poll(() => read.mock.calls.some(([, req]) => req.parent.id === 'checks')).toBe(true);
  await paint();
  pending.resolve();
  await expect.poll(() => root.querySelector('.flower-activity-inline-row-error')?.checkVisibility()).toBe(true);
  expect(root.querySelectorAll('[data-flower-message-id="answer"]')).toHaveLength(1);
});

it('keeps the reply visible when an earlier page lands between removal and publication', async () => {
  const draft = { ...thought, kind: 'assistant' as const, id: 'answer', text: 'Latest paragraph.' };
  const children = new Map<string, ReadingNode[]>([['turn', []]]);
  const { root, read, publish } = await openTurn(children, () => process, false, [draft]);
  const copies = () => [...root.querySelectorAll('p')].filter(node => node.textContent === draft.text).length;
  await expect.poll(copies).toBe(1);
  const sampled = deferred<void>(), intermediate = deferred<void>(), final = deferred<void>(), requested = deferred<void>();
  const load = read.getMockImplementation()!;
  read.mockImplementation(async (...args) => {
    const page = await load(...args);
    if (page.leaf_id === 'previous' && page.parent.kind === 'process') { sampled.resolve(); await intermediate.promise; }
    if (page.leaf_id === 'published') { requested.resolve(); await final.promise; }
    return page;
  });
  try {
    await publish([draft], 'previous', true);
    await sampled.promise;
    children.set('turn', [text(draft.id, draft.text, 2)]);
    await publish([], 'published', true);
    expect(copies()).toBe(1);
    intermediate.resolve();
    await requested.promise;
    await paint();
    expect.soft(copies()).toBe(1);
    final.resolve();
    await expect.poll(() => root.querySelector('[data-flower-reading-item="answer"] p')?.textContent).toBe(draft.text);
    expect(copies()).toBe(1);
  } finally { intermediate.resolve(); final.resolve(); }
});

it.each(readingPanes.flatMap(pane => [true, false].map(late => ({ pane, late }))))('keeps the last paragraph visible across a delayed reading opening in $pane (late notification: $late)', async ({ pane, late }) => {
  const draft = { ...thought, kind: 'assistant' as const, id: 'answer', text: 'Final paragraph.' };
  const { root, seed, hold, publish, setHistory } = await openTurn(new Map([['turn', []]]), () => process, false, [draft], undefined, pane);
  const visible = () => [...root.querySelectorAll('p')].filter(node => node.textContent === draft.text && node.getBoundingClientRect().height > 0).length;
  await expect.poll(visible).toBe(1);
  const opening = hold('opening');
  const counts: number[] = [];
  let frame = requestAnimationFrame(function observe() { counts.push(visible()); frame = requestAnimationFrame(observe); });
  try {
    if (late) {
      await publish([], 'initial', true, false, 'published');
      await paint();
      expect(visible()).toBe(1);
    }
    await publish([], 'initial', true, true);
    await paint();
    expect(visible()).toBe(1);
    setHistory(publishedTranscript(seed, [text(draft.id, draft.text, 2)], 0, { leaf: 'complete', current: {
      view_version: late ? 4 : 3, activity: 'idle', last_outcome: 'completed', turn_id: 'turn', run_id: 'run', items: [],
    } }));
    opening.resolve();
    await expect.poll(() => root.querySelector('[data-flower-reading-item="answer"] p')?.textContent, { timeout: 3000 }).toBe(draft.text);
    await paint();
    expect(new Set(counts)).toEqual(new Set([1]));
  } finally { opening.resolve(); cancelAnimationFrame(frame); }
});

it.each(readingPanes)('paces successive streamed paragraphs in %s', async pane => {
  const { viewport, atLatest, publish } = await openStreamingTools(pane);
  const draft = { ...thought, kind: 'assistant' as const, id: 'answer', ordinal: 14, text: 'First paragraph.' };
  await publish([draft], 'initial', true);
  await expect.poll(() => viewport.innerText).toContain(draft.text);
  await expect.poll(atLatest).toBe(true);
  const positions = [viewport.scrollTop];
  await publish([{ ...draft, text: draft.text + '\n\nNext paragraph.' }], 'initial', true);
  for (let index = 0; index < 70; index++) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    positions.push(viewport.scrollTop);
    if (atLatest() && viewport.innerText.includes('Next paragraph.')) break;
  }
  expect(viewport.innerText).toContain('Next paragraph.');
  expect(atLatest()).toBe(true);
  expect(new Set(positions).size).toBeGreaterThan(4);
  expect(positions).toEqual([...positions].sort((left, right) => left - right));
});

it.each(readingPanes.flatMap(pane => ['quiet', 'overtaken'].map(mode => ({ pane, mode }))))(
  'recovers published tool status after a page failure in $pane ($mode)', async ({ pane, mode }) => {
    const id = 'tool:turn:inspect', started = Date.now() - 9000;
    const note = text('note', 'Checking the results.', 1);
    const group = (done: boolean): ReadingNode => ({ ...sequence('first', 2), revision: done ? 2 : 1, sequence_previews: [{
      ...tool(id, done ? 'success' : 'running').tool!, item_id: id, description: 'Inspect last', started_at_unix_ms: started,
      ...(done && { ended_at_unix_ms: started + 5000 }),
    }] });
    const children = new Map([['turn', [note, group(false)]]]);
    const { root, buttons, publish, read, reopen } = await openTurn(children, () => ({ ...process, tool_count: 2 }), true, [], undefined, pane);
    const heading = buttons()[0];
    const busy = () => Boolean(heading.querySelector('[data-floe-progress-shimmer]'));
    const duration = () => heading.querySelector('.flower-activity-inline-duration')?.textContent;
    await expect.poll(busy).toBe(true);
    const response = deferred<never>(), requested = deferred<void>();
    read.mockImplementationOnce(() => { requested.resolve(); return response.promise; });
    const answer = { ...thought, kind: 'assistant' as const, id: 'answer', ordinal: 4, text: 'Fresh answer' };
    children.set('turn', [note, group(true)]);
    await publish([answer], 'result', true);
    await requested.promise;
    if (mode === 'overtaken') await publish([{ ...answer, text: 'Fresh answer extended' }], 'newer', true);
    await expect.poll(() => root.innerText).toContain(mode === 'quiet' ? answer.text : 'Fresh answer extended');
    const reads = read.mock.calls.length;
    response.reject(Object.assign(new Error('Temporarily unavailable'), { status: 503 }));
    await paint();
    if (mode === 'overtaken') await publish([{ ...answer, text: 'Fresh answer complete' }], 'latest');
    await expect.poll(duration, { timeout: 2500 }).toBe('5s');
    expect(busy()).toBe(false);
    expect(buttons()).toHaveLength(1);
    expect(buttons()[0]).toBe(heading);
    expect(root.querySelector('.flower-transcript-flow > .flower-history-gap-button')).toBeNull();
    expect(root.querySelectorAll('[data-flower-message-id="answer"]')).toHaveLength(1);
    expect(root.innerText).toContain(mode === 'quiet' ? answer.text : 'Fresh answer complete');
    expect(read.mock.calls.length - reads).toBeLessThanOrEqual(2);
    const visibleState = (host: HTMLElement) => ({
      groups: [...host.querySelectorAll('.flower-tool-sequence-toggle')].map(button => ({
        ids: [...button.querySelectorAll<HTMLElement>('[data-flower-sequence-preview]')].map(item => item.dataset.flowerSequencePreview),
        time: button.querySelector('.flower-activity-inline-duration')?.textContent,
        busy: Boolean(button.querySelector('[data-floe-progress-shimmer]')),
      })),
      answers: [...host.querySelectorAll('[data-flower-message-id="answer"] p')].map(paragraph => paragraph.textContent),
    });
    const stayed = visibleState(root);
    expect(stayed.groups).toEqual([{ ids: [id], time: '5s', busy: false }]);
    expect(stayed.answers).toHaveLength(1);
    const returned = await reopen();
    await expect.poll(() => visibleState(returned)).toEqual(stayed);
  },
);

it('settles an observed leaf when navigation releases the reading document without another update', async () => {
  const target = thread({ thread_id: 'navigation', messages: [] });
  const before = publishedTranscript(target, [tool('cmd', 'running')], 0, { leaf: 'started' });
  const after = publishedTranscript(target, [{ ...tool('cmd'), revision: 2 }], 0, { leaf: 'finished' });
  const locating = deferred<never>();
  const api = { ...after.reading, locate: () => locating.promise };
  const { session, dispose } = createRoot(dispose => {
    const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame, cancelAnimationFrame });
    return { session: createFlowerReadingSession(() => target.thread_id, () => api, scroll, () => target, () => undefined), dispose: () => { scroll.dispose(); dispose(); } };
  });
  try {
    const { current } = await before.loadHistory(target.thread_id, { reading_tail: true }, AbortSignal.timeout(5000));
    session.publish({ threadID: target.thread_id, opening: current, leaf: 'started' }, false);
    const navigation = session.reveal({ kind: 'item', id: 'missing' });
    session.publish({ threadID: target.thread_id, leaf: 'finished' }, true);
    await paint();
    locating.reject(new Error('Target not found'));
    await expect(navigation).rejects.toThrow('Target not found');
    await expect.poll(() => session.current()?.document.leaf()).toBe('finished');
    expect(session.current()?.document.rows(readingRoot)[0].tool?.status).toBe('success');
  } finally { dispose(); }
});

it.each([[320, 'main'], [390, 'private'], [768, 'subagent'], [1280, 'main']] as const)('carries the preview into late members and back frame by frame at %i in %s', async (width, pane) => {
  await page.viewport(width, 850);
  const members = Array.from({ length: 10 }, (_, index) => tool(`step-${index}`));
  const group = { ...sequence('step-0', members.length), sequence_previews: [{ ...members[9].tool!, item_id: 'step-9' }] };
  const { root, turnButton, hold } = await openTurn(new Map([['turn', [group]], ['step-0', members]]), () => ({ ...process, tool_count: 10 }), false, [], undefined, pane);
  await expect.poll(() => root.querySelector('.flower-turn-activity-preview')?.textContent).toContain('step-9');
  const button = turnButton(), body = root.querySelector<HTMLElement>(`[id="${button.getAttribute('aria-controls')}"]`)!;
  const windowSurface = button.closest('.floe-floating-window-motion');
  if (windowSurface) await expect.poll(() => {
    const style = getComputedStyle(windowSurface);
    return style.opacity === '1' && (style.transform === 'none' || new DOMMatrixReadOnly(style.transform).isIdentity);
  }).toBe(true);
  for (let parent: HTMLElement | null = button; parent; parent = parent.parentElement) {
    await Promise.all(parent.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
  }
  const settle = async () => {
    await paint();
    await Promise.all(body.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
    await paint();
  };
  await settle();
  const start = button.getBoundingClientRect().top, height = () => body.getBoundingClientRect().height;
  const preview = height();
  const pending = hold('sequence');
  const sample = async (change: () => void) => {
    const frames = [height()], deltas: number[] = [];
    let drift = 0, last = 0, handle = 0, blank = 0;
    const tasks: number[] = [];
    const observer = new PerformanceObserver(list => tasks.push(...list.getEntries().map(entry => entry.duration)));
    observer.observe({ type: 'longtask' });
    const bounds = new ResizeObserver(() => {
      frames.push(height());
      if (!body.querySelector('.flower-activity-inline-title')?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) blank++;
      drift = Math.max(drift, Math.abs(button.getBoundingClientRect().top - start));
    });
    bounds.observe(body);
    const measure = (time: number) => {
      if (last) deltas.push(time - last);
      last = time;
      drift = Math.max(drift, Math.abs(button.getBoundingClientRect().top - start));
      handle = requestAnimationFrame(measure);
    };
    handle = requestAnimationFrame(measure);
    try { change(); await settle(); } finally {
      cancelAnimationFrame(handle); bounds.disconnect();
      tasks.push(...observer.takeRecords().map(entry => entry.duration)); observer.disconnect();
    }
    frames.push(height());
    const distance = frames.at(-1)! - frames[0];
    const steps = frames.slice(1).map((value, index) => (value - frames[index]) * Math.sign(distance));
    const p95 = [...deltas].sort((left, right) => left - right)[Math.ceil(deltas.length * 0.95) - 1];
    console.info('Redi manual frames', JSON.stringify({ width, pane, frames, deltas, drift, blank, tasks, p95 }));
    expect(blank).toBe(0);
    expect(tasks).toEqual([]);
    expect(p95).toBeLessThanOrEqual(20);
    expect(drift).toBeLessThanOrEqual(1);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...steps)).toBeLessThan(Math.abs(distance) * 0.4);
    expect(new Set(frames).size).toBeGreaterThan(4);
    expect(turnButton()).toBe(button);
  };
  button.click();
  await settle();
  expect(body.querySelector('[data-flower-member-preview]')).not.toBeNull();
  expect(height()).toBeCloseTo(preview, 0);
  await sample(() => pending.resolve());
  expect([...body.querySelectorAll('.flower-activity-inline-title')].map(title => title.textContent?.match(/step-\d+/)?.[0])).toEqual(members.map(member => member.key.id));
  expect(height()).toBeGreaterThanOrEqual(320);
  await sample(() => button.click());
  expect(height()).toBeCloseTo(preview, 0);
  expect(button.getAttribute('aria-expanded')).toBe('false');
});

it.each([0, 50, 150, 180, 220, 350, 800, 2000])('does not collapse or flash during a %i ms member handoff', async delay => {
  await page.viewport(390, 850);
  const members = Array.from({ length: 8 }, (_, index) => tool(`load-${index}`));
  const group = { ...sequence('load-0', members.length), sequence_previews: [{ ...members[7].tool!, item_id: 'load-7' }] };
  const { root, turnButton, hold, read } = await openTurn(new Map([['turn', [group]], ['load-0', members]]), () => ({ ...process, tool_count: 8 }), false);
  await expect.poll(() => root.querySelector('.flower-turn-activity-preview')?.textContent).toContain('load-7');
  const button = turnButton(), body = document.getElementById(button.getAttribute('aria-controls')!)!;
  await expect.poll(() => body.dataset.motion).toBe('open');
  const initial = body.offsetHeight, top = button.getBoundingClientRect().top;
  const gate = hold('sequence');
  const samples: number[] = [];
  let drift = 0, blank = 0;
  const observer = new ResizeObserver(() => samples.push(body.getBoundingClientRect().height));
  observer.observe(body);
  let frame = requestAnimationFrame(function tick() {
    if (!body.querySelector('.flower-activity-inline-title')?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) blank++;
    drift = Math.max(drift, Math.abs(button.getBoundingClientRect().top - top));
    frame = requestAnimationFrame(tick);
  });
  try {
    button.focus({ preventScroll: true }); button.click();
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    expect(body.offsetHeight).toBe(initial);
    gate.resolve();
    await expect.poll(() => body.querySelectorAll('[data-flower-activity-item-id]').length).toBe(8);
    await expect.poll(() => body.dataset.motion).toBe('open');
    await paint();
    expect(document.activeElement).toBe(button);
    expect(read.mock.calls.filter(([, request]) => request.parent.kind === 'sequence')).toHaveLength(1);
    expect(drift).toBeLessThanOrEqual(1);
    expect(blank).toBe(0);
    expect(body.offsetHeight - initial).toBe(7 * 32);
    const deltas = samples.slice(1).map((height, index) => height - samples[index]);
    expect(Math.min(...deltas)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...deltas)).toBeLessThan((body.offsetHeight - initial) * 0.4);
  } finally { gate.resolve(); observer.disconnect(); cancelAnimationFrame(frame); }
});

it('updates the count without repainting unchanged turn fields or moving the title baseline', async () => {
  const { turnButton, publish } = await openTurn(new Map([['turn', []]]), () => ({ ...process, tool_count: 0 }), false, [occurrence('one', 1)]);
  const header = turnButton();
  const status = header.querySelector<HTMLElement>('[data-flower-stat="status"]')!;
  const calls = header.querySelector<HTMLElement>('[data-flower-stat="calls"]')!;
  expect(status.textContent).toContain('In progress');
  const top = status.getBoundingClientRect().top;
  await publish([occurrence('one', 1), occurrence('two', 2)]);
  expect(header.querySelector('[data-flower-stat="calls"]')).toBe(calls);
  expect(calls.textContent).toContain('2 tool calls');
  const label = header.querySelector('.flower-turn-header-label')!;
  const chevron = header.querySelector('.flower-turn-summary-chevron')!;
  const focus = () => label.getAnimations().find(animation => animation.id === 'flower-heading-focus')!;
  expect(focus()).toBeDefined();
  expect(getComputedStyle(chevron).opacity).toBe('0');
  expect(status.getAnimations()).toHaveLength(0);
  expect(status.getBoundingClientRect().top).toBeCloseTo(top, 1);
  const nine = Array.from({ length: 9 }, (_, index) => occurrence(`tool-${index}`, index + 1));
  await publish(nine);
  expect(calls.textContent).toContain('9 tool calls');
  const digit = calls.querySelector('span')!;
  await focus().finished;
  await publish([...nine, occurrence('tenth', 10)]);
  expect(calls.querySelector('span')).toBe(digit);
  expect(digit.textContent).toBe('10');
  expect(focus()).toBeDefined();
  expect(parseFloat(getComputedStyle(label).getPropertyValue('--flower-focus-start'))).toBeCloseTo(digit.getBoundingClientRect().left - label.getBoundingClientRect().left, 0);
  expect(status.getAnimations()).toHaveLength(0);
  expect(calls.getAnimations()).toHaveLength(0);
  expect(status.getBoundingClientRect().top).toBeCloseTo(top, 1);
  expect(getComputedStyle(chevron).opacity).toBe('0');
  focus().finish();
  await expect.poll(() => getComputedStyle(chevron).opacity).toBe('1');
});

it('keeps the focused tool control but rejects an earlier revision that finishes after the new detail', async () => {
  const id = 'tool:turn:revision';
  const intro = text('intro', 'Checking output', 1);
  const children = new Map([['turn', [intro, tool(id)]]]);
  const held = deferred<void>();
  const identity = { thread_id: 'reading-sequence', item_id: id, turn_id: 'turn', run_id: 'run' };
  const requested: number[] = [];
  const { root, publish } = await openTurn(children, () => process, false, [], undefined, 'main', {
    loadActivityStructure: async (_thread, request) => ({ ...identity, version: `v${request.reading!.revision}`,
      field: { path: '/payload', kind: 'object', count: 1 }, children: [{ path: '/payload/output', kind: 'string', bytes: 8 }], next: 1, has_more: false }),
    loadActivityValue: async (_thread, request) => {
      const revision = request.reading!.revision;
      requested.push(revision);
      if (revision === 1) await held.promise;
      expect(request.fields).toEqual(['output']);
      return { ...identity, path: request.path, value: { output: `result-${revision}` } };
    },
  });
  const row = () => root.querySelector<HTMLElement>(`[data-flower-activity-item-id="${id}"]`)!;
  const button = () => root.querySelector<HTMLButtonElement>(`[data-flower-activity-item-id="${id}"] .flower-activity-inline-button`)!;
  await expect.poll(() => Boolean(button())).toBe(true);
  const original = button();
  original.focus(); original.click();
  try {
    await expect.poll(() => requested).toEqual([1]);
    children.set('turn', [intro, { ...tool(id), revision: 2 }]);
    await publish([], 'revision-2');
    await expect.poll(() => row().textContent).toContain('result-2');
  } finally { held.resolve(); }
  await paint();
  expect(requested).toEqual([1, 2]);
  expect(row().textContent).not.toContain('result-1');
  expect(row().textContent).toContain('result-2');
  expect(button()).toBe(original);
  expect(original.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(original);
});

it('replaces the folded heading in place when the next occurrence starts', async () => {
  const { root, publish } = await openTurn(new Map([['turn', [sequence('earlier', 2)]]]), () => process, false);
  const heading = () => root.querySelector<HTMLElement>('.flower-turn-activity-preview')?.innerText;
  await publish([occurrence('first', 3)]);
  await expect.poll(heading).toContain('Inspect first');
  await publish([occurrence('second', 4)]);
  expect(heading()).toContain('Inspect second');
  await publish([{ ...occurrence('third', 5), canonical_ordinal: 5 }]);
  expect(heading()).toContain('Inspect third');
});

const motionWith = (root: Element, property: string) => root.getAnimations({ subtree: true }).find(animation =>
  (animation.effect as KeyframeEffect).getKeyframes().some(frame => property in frame));

async function openFoldedTurnForMotion() {
  const turn = await openTurn(new Map([['turn', [sequence('earlier', 2)]]]), () => process, false);
  await expect.poll(() => turn.root.querySelector('.flower-chat-transcript:not([data-flower-tail-preparing="true"]) .flower-reading-process-viewport[data-motion="closed"]')).toBeTruthy();
  await paint();
  return turn;
}

it('makes room progressively for the first live folded turn preview', async () => {
  const { root, turnButton, publish } = await openFoldedTurnForMotion();
  const button = turnButton(), row = button.closest<HTMLElement>('[data-flower-reading-node]')!;
  const before = row.getBoundingClientRect().height;
  await publish([occurrence('first', 3)]);
  expect(root.querySelector('.flower-turn-activity-preview')?.textContent).toContain('Inspect first');
  expect(root.querySelector('.flower-turn-activity-preview [data-flower-focus]')).not.toBeNull();
  const growth = motionWith(row, 'height');
  expect(growth, 'the following content should travel through intermediate positions').toBeDefined();
  growth!.pause(); growth!.currentTime = 0;
  expect(row.getBoundingClientRect().height).toBeCloseTo(before, 0);
  growth!.currentTime = Number(growth!.effect!.getTiming().duration) / 2;
  const between = row.getBoundingClientRect().height;
  growth!.finish();
  expect(between).toBeGreaterThan(before);
  expect(between).toBeLessThan(row.getBoundingClientRect().height);
  expect(turnButton()).toBe(button);
});

it.each([['turn', 'main'], ['sequence', 'main'], ['turn', 'private'], ['sequence', 'private']])('focuses a live %s heading replacement in %s without blanking it or replaying a clock update', async (kind, pane) => {
  const children = new Map([['turn', [...(kind === 'sequence' ? [text('intro', 'Checking', 1)] : []), sequence('earlier', 2)]]]);
  const { root, buttons, turnButton, publish } = await openTurn(children, () => process, kind === 'sequence', [occurrence('first', 3)], undefined, pane);
  const button = kind === 'sequence' ? buttons()[0] : turnButton();
  const heading = () => kind === 'sequence' ? button : root.querySelector<HTMLElement>('.flower-turn-activity-preview')!;
  await expect.poll(() => heading()?.textContent).toContain('Inspect first');
  const transition = () => heading().getAnimations({ subtree: true }).find(animation => {
    const effect = animation.effect as KeyframeEffect;
    return effect.target?.contains(heading().querySelector('.flower-activity-inline-title')) && animation.id === 'flower-heading-focus';
  });
  expect(transition()).toBeUndefined();
  const baseline = () => heading().querySelector('.flower-activity-inline-title')!.getBoundingClientRect().top;
  const top = baseline();
  await publish([occurrence('second-longer-label', 4)]);
  const active = transition();
  expect(active, 'a content handoff, not a cut between two labels').toBeDefined();
  active!.pause(); active!.currentTime = 0;
  expect(baseline()).toBeCloseTo(top, 1);
  expect(heading().textContent).toContain('Inspect second-longer-label');
  expect(heading().textContent).not.toContain('Inspect first');
  expect(Number(getComputedStyle((active!.effect as KeyframeEffect).target!).opacity)).toBeGreaterThan(0.65);
  expect(motionWith(heading(), 'clipPath')).toBeUndefined();
  await publish([occurrence('second-longer-label', 4)]);
  expect(transition()).toBe(active);
  await publish([occurrence('third', 5)]);
  expect(heading().textContent).toContain('Inspect third');
  expect(transition()).toBe(active);
  active!.finish();
  expect(kind === 'sequence' ? buttons()[0] : turnButton()).toBe(button);
});

it.each(['turn', 'sequence'])('introduces the new live %s disclosure progressively, but not on manual reopen', async kind => {
  await page.viewport(390, 820);
  const { root, publish, buttons, turnButton } = await openTurn(new Map([['turn', kind === 'sequence' ? [text('intro', 'Checking', 1)] : []]]), () => process, false);
  await expect.poll(() => root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing')).not.toBe('true');
  const get = () => kind === 'turn' ? turnButton() : buttons()[0];
  expect(get()).toBeFalsy();
  await publish([occurrence('first', 2), occurrence('second', 3)]);
  const button = get(), row = button.closest<HTMLElement>('[data-flower-reading-node]')!;
  const focus = button.getAnimations({ subtree: true }).find(animation => animation.id === 'flower-heading-focus');
  expect(focus).toBeDefined();
  expect(getComputedStyle(button.querySelector('.flower-turn-summary-chevron, .flower-tool-sequence-chevron')!).opacity).toBe('0');
  const growth = row.getAnimations({ subtree: true }).filter(animation => (animation.effect as KeyframeEffect).getKeyframes().some(frame => 'height' in frame));
  expect(growth).toHaveLength(kind === 'turn' ? 2 : 1);
  for (const animation of growth) { animation.pause(); animation.currentTime = 0; }
  expect(row.getBoundingClientRect().height).toBeLessThan(1);
  for (const animation of growth) animation.currentTime = 75;
  const between = row.getBoundingClientRect().height;
  for (const animation of growth) animation.finish();
  expect(between).toBeGreaterThan(1);
  expect(between).toBeLessThan(row.getBoundingClientRect().height);
  await userEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  await userEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(row.querySelector('.flower-reading-fold')!.getAnimations({ subtree: true }).filter(animation => animation.id === 'flower-heading-focus' || (animation.effect as KeyframeEffect).getKeyframes().some(frame => 'height' in frame))).toEqual([]);
});

it.each(['drag', 'resize'])('keeps the active Redi heading readable through %s and restores disclosure motion', async kind => {
  const { turnButton, publish } = await openTurn(new Map([['turn', []]]), () => process, false, [occurrence('one', 1)]);
  const header = turnButton();
  const chevron = header.querySelector('.flower-turn-summary-chevron')!;
  const style = () => getComputedStyle(chevron);
  const top = header.getBoundingClientRect().top;
  await publish([occurrence('one', 1), occurrence('two', 2)]);
  expect(style().opacity).toBe('0');
  try {
    document.documentElement.setAttribute('data-floe-hot-interaction', kind);
    expect(style().transitionProperty).toBe('none');
    expect(style().filter).toBe('none');
    expect(style().opacity).toBe('1');
    await paint();
    expect(header.textContent).toContain('2 tool calls');
    expect(header.getBoundingClientRect().top).toBeCloseTo(top, 1);
  } finally { document.documentElement.removeAttribute('data-floe-hot-interaction'); }
  await expect.poll(() => style().transitionProperty).toContain('opacity');
  expect(turnButton()).toBe(header);
});

it('honors reduced motion during a folded transition and on subsequent arrivals', async () => {
  const media = commands as unknown as { emulateMediaPreferences(preference: { reducedMotion: 'reduce' | 'no-preference' }): Promise<void> };
  const { root, publish } = await openFoldedTurnForMotion();
  await publish([occurrence('first', 3)]);
  const row = root.querySelector('.flower-turn-activity-preview')!.closest('[data-flower-reading-node]')!;
  const growth = motionWith(row, 'height')!;
  expect(growth, 'a folded transition must start before reduced motion is enabled').toBeDefined();
  growth.pause();
  try {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    await expect.poll(() => growth.playState).toBe('idle');
    await publish([occurrence('second', 4)]);
    expect(row.textContent).toContain('Inspect second');
    expect(row.getAnimations({ subtree: true }).some(animation => animation.id === 'flower-heading-focus')).toBe(false);
  } finally { await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); }
});

it('settles the exact occurrence without a second timer during the final answer', async () => {
  const id = 'tool:turn:last';
  const children = new Map([['turn', [text('prose', 'Looking up history', 1), { ...sequence('first', 9), sequence_previews: [{ ...tool(id, 'running').tool!, item_id: id, started_at_unix_ms: 1000 }] }]]]);
  const { root, publish, buttons } = await openTurn(children, () => ({ ...process, tool_count: 9 }));
  await publish([occurrence('last', 10, 'success'), { ...thought, kind: 'assistant', id: 'answer', ordinal: 11, text: 'Here is the result.' }]);
  const heading = buttons()[0];
  expect(root.innerText).toContain('Here is the result.');
  expect([...heading.querySelectorAll<HTMLElement>('[data-flower-sequence-preview]')].map(row => row.dataset.flowerSequencePreview)).toEqual([id]);
  expect(heading.querySelector('[data-floe-progress-shimmer]')).toBeNull();
  expect(heading.querySelector('.flower-activity-inline-duration')?.textContent).toBe('5s');
  children.set('first', [tool(id, 'running')]);
  await userEvent.click(heading);
  await expect.poll(() => root.querySelector(`[data-flower-activity-item-id="${id}"]`)?.getAttribute('data-flower-activity-status')).toBe('success');
});

it.each([
  { width: 1200, mode: 'play' }, { width: 390, mode: 'play' }, { width: 1200, mode: 'sample' }, { width: 390, mode: 'reduce' },
  { width: 1200, mode: 'reopen' }, { width: 390, mode: 'preview' }, { width: 1200, mode: 'fast' },
  { width: 390, mode: 'dropped-frame' },
])('settles the weather tools without a jump at $width px ($mode)', async ({ width, mode }) => {
  await page.viewport(width, 850);
  const media = commands as unknown as { emulateMediaPreferences(preference: { reducedMotion: 'reduce' | 'no-preference' }): Promise<void> };
  const withAnswer = mode !== 'preview' && mode !== 'fast';
  const seed = thread({ thread_id: 'forecast', title: 'Weather today', updated_at_ms: Date.parse(process.created_at), messages: [] });
  const prior: ReadingNode = { ...process, turn_id: 'prior', run_id: 'prior-run', key: { kind: 'item', id: 'previous' }, item: { kind: 'assistant', text: 'Which day should I check?', canonical_ordinal: 1, final: true } };
  const question: ReadingNode = { ...process, key: { kind: 'item', id: 'question' }, item: { kind: 'user', text: 'Weather today?', canonical_ordinal: 2 } };
  const reply = { ...thought, kind: 'assistant' as const, id: 'answer', ordinal: 4, text: '**Today’s forecast**\n\nCloudy with light rain.' };
  const answer: ReadingNode = { ...text(reply.id, reply.text, 4), item: { kind: 'assistant', text: reply.text, canonical_ordinal: 4, final: true } };
  const first = tool('search'), last = tool('fetch');
  const target = 'https://example.com/forecast';
  const preview = { name: 'web_fetch', renderer: 'web_fetch', target_url: target, status: 'success', item_id: 'fetch', started_at_unix_ms: 1000, ended_at_unix_ms: 3000 };
  const turn = { ...process, tool_count: 2 };
  let done = false, streaming = false, revision: number | undefined;
  const history = () => publishedTranscript(seed, done && withAnswer ? [prior, question, turn, answer] : [prior, question, turn], 0, {
    leaf: done ? 'complete' : mode === 'fast' && !streaming ? 'starting' : 'working', current: { turn_id: 'turn', run_id: 'run', view_version: done ? 3 : streaming ? 2 : 1,
      ...(done ? { activity: 'idle', last_outcome: 'completed' } : { activity: 'active', run_progress: { phase: 'streaming' }, items: streaming && withAnswer ? [reply] : [] }) },
    turns: { prior: { run_id: 'prior-run', outcome: 'completed', started_at: process.created_at, ended_at: process.created_at, elapsed_ms: 0, work_duration_ms: 0, waiting_ms: 0, final_boundary_complete: true },
      turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 5000, work_duration_ms: 5000, waiting_ms: 0,
      ...(done && { outcome: 'completed', ended_at: '2026-12-06T09:00:05Z', final_boundary_complete: true }) } },
    children: new Map<string, ReadingNode[]>([['turn', [{ ...sequence('search', 2), sequence_previews: done || mode === 'fast' && !streaming ? [] : [preview] }]], ['search', [first, last]]]),
  });
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(await snapshot());
  live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [seed] });
  const read = vi.fn<FlowerReadingTransport['page']>((...args) => history().reading.page(...args));
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], connectLiveStream: live.connect, prepareMessageEdit: vi.fn(), editLastMessage: vi.fn(),
    loadHistory: (id, request, signal) => { if (request.observer_id) revision = request.reading_revision; return history().loadHistory(id, request, signal); },
    reading: { ...history().reading, page: read } }, { focusThreadRequest: { request_id: 'weather', thread_id: seed.thread_id } });
  root.style.height = '800px';
  const title = () => root.querySelector<HTMLElement>('.flower-activity-inline-title');
  await expect.poll(() => root.querySelector('.flower-turn-summary-button')).toBeTruthy();
  if (mode !== 'fast') await expect.poll(() => title()?.innerText).toContain(target);
  await document.fonts.ready;
  const publish = async () => {
    const current = await snapshot();
    live.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: revision });
  };
  const baseline = title()?.getBoundingClientRect().top;
  streaming = true;
  await publish();
  if (withAnswer) await expect.poll(() => root.querySelector('[data-flower-message-id="answer"] strong')).toBeTruthy();
  await expect.poll(() => title()?.innerText).toContain(target);
  if (baseline !== undefined) expect(title()!.getBoundingClientRect().top).toBeCloseTo(baseline, 0);
  const button = root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  const row = button.closest<HTMLElement>('.flower-turn-row')!;
  const questionTop = () => root.querySelector('[data-flower-message-id="question"]')!.getBoundingClientRect().top;
  const anchorTop = () => withAnswer ? root.querySelector('[data-flower-message-id="answer"] strong')?.getBoundingClientRect().top : questionTop();
  const position = () => withAnswer ? -questionTop() : row.getBoundingClientRect().bottom;
  if (mode === 'fast') {
    const growth = motionWith(row, 'height')!;
    growth.pause(); growth.currentTime = 50;
  } else await Promise.all(row.getAnimations({ subtree: true }).filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished.catch(() => {})));
  await paint();
  const anchor = anchorTop()!, top = position();
  const capture = async (phase: string) => {
    if (mode === 'sample' && import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: root, path: `__screenshots__/flower-weather-${phase}.png` });
  };
  await capture('before');
  const travel = mode === 'fast' ? top - button.getBoundingClientRect().bottom : 44;
  if (mode === 'fast') {
    expect(travel).toBeGreaterThan(1);
    expect(travel).toBeLessThan(43);
  }
  const positions = [top], violations: string[] = [];
  const bounds = new ResizeObserver(() => {
    const current = position();
    if (current) positions.push(current);
    const fixed = anchorTop();
    if (fixed === undefined || Math.abs(fixed - anchor) > 1) violations.push('lost answer or question anchor');
  });
  bounds.observe(row);
  let frame = requestAnimationFrame(function tick() {
    const current = position();
    if (!current || anchorTop() === undefined || !button.isConnected) violations.push('lost answer or question anchor');
    if (current && current > top - travel / 3 && !title()?.textContent?.includes(target)) violations.push('tool title removed before fade');
    frame = requestAnimationFrame(tick);
  });
  try {
    if (mode === 'reduce') await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    done = true;
    await publish();
    await expect.poll(() => button.innerText).toContain('Completed');
    expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
    if (mode === 'dropped-frame') {
      const fold = motionWith(row, 'height')!;
      await fold.ready;
      fold.currentTime = Number(fold.currentTime) + 130;
    }
    if (mode === 'sample') {
      const fold = motionWith(row, 'height')!;
      fold.pause();
      const duration = Number(fold.effect!.getTiming().duration);
      const intervals = Math.ceil(duration / (1000 / 60));
      const samples: number[] = [];
      for (let index = 0; index <= intervals; index++) {
        fold.currentTime = duration * index / intervals;
        await paint();
        samples.push(position());
        expect(Math.abs(anchorTop()! - anchor)).toBeLessThanOrEqual(1);
        const opacity = Number(getComputedStyle((fold.effect as KeyframeEffect).target!).opacity);
        if (index === 0) expect(opacity).toBe(1);
        if (index < intervals && top - samples[index] > travel / 3) expect(opacity).toBe(0);
        if (index === Math.floor(intervals / 4)) await capture('during');
      }
      const deltas = samples.slice(1).map((next, index) => samples[index] - next);
      expect(samples[0]).toBeCloseTo(top, 0);
      expect(samples.at(-1)).toBeCloseTo(top - travel, 0);
      expect(Math.max(...deltas)).toBeLessThan(8);
      expect(Math.min(...deltas)).toBeGreaterThanOrEqual(0);
      fold.finish();
    }
    if (mode === 'reopen') {
      const fold = motionWith(row, 'height')!;
      expect(fold).toBeDefined();
      button.focus(); button.click();
      await expect.poll(() => row.querySelectorAll('[data-flower-activity-item-id]').length).toBe(2);
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(button);
      expect(fold.playState).toBe('idle');
      return;
    }
    await expect.poll(() => row.querySelector<HTMLElement>('.flower-reading-process-viewport')?.hidden, { timeout: 2000 }).toBe(true);
    await paint();
    const end = position();
    expect(Math.abs(anchorTop()! - anchor)).toBeLessThanOrEqual(1);
    positions.push(end);
    expect(top - end).toBeCloseTo(travel, 0);
    if (mode === 'sample') { await capture('after'); return; }
    expect(violations).toEqual([]);
    const steps = positions.slice(1).map((value, index) => positions[index] - value);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1);
    if (mode === 'reduce') expect(steps.filter(step => step > 1)).toHaveLength(1);
    else {
      expect(Math.max(...steps), positions.join(', ')).toBeLessThan(travel / 2);
      expect(new Set(positions).size).toBeGreaterThan(3);
    }
    expect(title()).toBeNull();
    console.info('Weather fold', { width, mode, frames: steps.length, maximumStep: Math.max(...steps), travel: top - end });
  } finally {
    bounds.disconnect();
    cancelAnimationFrame(frame);
    if (mode === 'reduce') await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  }
});

it.each([
  ['main', 'delta'], ['private', 'delta'], ['main', 'current'], ['private', 'current'],
] as const)('keeps nine invocations before the answer through publication, settlement and switching away and back (%s, %s)', async (pane, updateKind) => {
  const seed = thread({ thread_id: 'continuity', updated_at_ms: Date.parse(process.created_at), messages: [] }), other = thread({ thread_id: 'other', persistent_side_threads: 'create', messages: [] });
  const calls = Array.from({ length: 9 }, (_, index) => occurrence(`command-${index}`, index + 2, 'success'));
  const resultText = 'The verified result.';
  const final: ReadingNode = { ...text('answer', resultText, 11), item: { kind: 'assistant', canonical_ordinal: 11, final: true, body: { field: 'content', source_id: 'answer', bytes: resultText.length, preview_bytes: 0 } } };
  const members = calls.map(call => ({ ...tool(call.id), tool: { ...tool(call.id).tool!, description: `Inspect ${call.activity!.tool_id}` } }));
  let version = 1, revision: number | undefined, leaf = 'commands', done = false;
  const preview = (index: number, status: 'running' | 'success') => ({ ...members[index].tool, item_id: calls[index].id, status, started_at_unix_ms: 1000, ...(status === 'success' && { ended_at_unix_ms: 6000 }) });
  const group = () => ({ ...sequence(calls[0].id, 9), sequence_previews: done ? [] : leaf === 'commands' ? [preview(8, 'running'), preview(7, 'running')] : [preview(8, 'success')] });
  const blocked = deferred<void>(), readStarted = deferred<void>();
  const bodyBlocked = deferred<void>();
  const loadHistoryBody = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (id, req) => {
    await bodyBlocked.promise; return fixtureChunk(id, req, resultText);
  });
  const turn = { ...process, tool_count: 9 };
  const history = () => publishedTranscript(seed, done ? [turn, final] : [turn], 0, { leaf,
    current: { activity: done ? 'idle' : 'active', run_progress: done ? undefined : { phase: 'tool_execution' }, last_outcome: done ? 'completed' : undefined, turn_id: 'turn', run_id: 'run', view_version: version, items: [] },
    turns: { turn: { run_id: 'run', started_at: process.created_at, elapsed_ms: 84000, work_duration_ms: 84000, waiting_ms: 0, ...(done && { outcome: 'completed', ended_at: '2026-12-06T09:01:24Z', final_boundary_complete: true }) } },
    children: new Map<string, ReadingNode[]>([['turn', [group()]], [calls[0].id, members]]) });
  const second = publishedTranscript(other, [text('other-row', 'Other conversation.', 1)], 0);
  const baseline = (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const live = liveStream(baseline);
  const ready = () => live.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: pane === 'main' ? [seed, other] : [seed] });
  const loadHistory: NonNullable<FlowerSurfaceAdapter['loadHistory']> = (id, req, signal) => {
    if (id === seed.thread_id && req.observer_id) revision = req.reading_revision;
    return (id === seed.thread_id ? history() : second).loadHistory(id, req, signal);
  };
  const reading: FlowerReadingTransport = { ...second.reading, page: async (id, req, signal) => {
    if (id === seed.thread_id && leaf === 'first-result' && req.parent.kind === 'process') leaf = 'both-results';
    if (done && id === seed.thread_id) { readStarted.resolve(); await blocked.promise; }
    return (id === seed.thread_id ? history() : second).reading.page(id, req, signal);
  } };
  ready();
  const { runtime: root, setFocusThreadRequest } = renderSurfaceWithFocusController(pane === 'main'
    ? { ...adapter(true), listThreads: async () => [seed, other], connectLiveStream: live.connect, loadHistory, loadHistoryBody, reading }
    : { ...adapter(), ...second, listThreads: async () => [other], sideConversations: {
      list: async () => ({ threads: [seed] }), open: (_parent, id, req, signal) => loadHistory(id, req, signal), connect: (_parent, _id, signal) => live.connect({ signal }),
      reading: () => ({ ...reading, loadHistoryBody }), start: vi.fn(), stop: vi.fn(), send: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn(),
    } }, { request_id: 'open', thread_id: pane === 'main' ? seed.thread_id : other.thread_id });
  root.style.height = '720px';
  const click = async (selector: string) => { await expect.poll(() => root.querySelector(selector)).toBeTruthy(); await userEvent.click(root.querySelector(selector)!); };
  if (pane === 'private') await openPrivateThread(root);
  const delta = (items: NonNullable<FlowerRuntimeUpdate['items']>) => {
    live.envelope({ schema_version: 3, kind: 'thread.batch', reading_revision: revision, thread_id: seed.thread_id, update: { thread_id: seed.thread_id, turn_id: 'turn', run_id: 'run', base_version: version, view_version: ++version,
      reading_leaf: leaf, facts: { activity: done ? 'idle' : 'active', queue_count: 0, ...(done ? { last_outcome: 'completed' } : { run_progress: { phase: 'streaming' } }) }, items } });
  };
  const heading = () => root.querySelector<HTMLElement>('.flower-turn-activity-preview');
  await expect.poll(() => heading()?.querySelector('[data-floe-progress-shimmer]')).toBeTruthy();
  leaf = 'first-result';
  if (updateKind === 'delta') delta([]);
  else {
    const { window, ...current } = baseline;
    const { reading_page: _opening, ...bounds } = window!;
    live.envelope({ schema_version: 3, kind: 'thread.batch', reading_revision: revision, thread_id: seed.thread_id,
      current: { ...current, view_version: ++version }, window: { ...bounds, leaf_id: leaf } });
  }
  await expect.poll(() => heading()?.querySelector('.flower-activity-inline-duration')?.textContent).toBe('5s');
  expect(heading()?.querySelector('[data-floe-progress-shimmer]')).toBeNull();
  const draft = { ...thought, kind: 'assistant' as const, id: 'answer', ordinal: 11, text: resultText };
  const last = calls[8];
  delta([{ kind: 'add', item_id: last.id, item: last }, { kind: 'add', item_id: draft.id, item: draft }]);
  const answers = () => [...root.querySelectorAll<HTMLElement>('[data-flower-message-id="answer"] p, [data-flower-reading-item="answer"] p, [data-flower-reading-item="answer"] [data-flower-text-offset], .flower-side-message[data-role="assistant"] p')].filter(row => row.checkVisibility() && row.textContent === draft.text);
  const answer = () => answers()[0];
  await expect.poll(() => answer()?.textContent).toBe(draft.text);
  const violations: string[] = [];
  const sample = () => {
    const row = answer();
    if (!row) { violations.push('answer disappeared'); return; }
    if (answers().length !== 1) violations.push('answer duplicated');
    for (const tool of root.querySelectorAll<HTMLElement>('.flower-tool-sequence-preview, .flower-activity-inline-row')) {
      if (tool.checkVisibility() && tool.getBoundingClientRect().top >= row.getBoundingClientRect().bottom) violations.push('command below answer');
    }
  };
  const summary = () => root.querySelector<HTMLElement>('[data-flower-turn-header]')?.innerText;
  const header = root.querySelector<HTMLElement>('[data-flower-turn-header]')!;
  const offset = () => {
    const range = document.createRange();
    range.selectNodeContents(answer()!);
    return range.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
  };
  const start = offset();
  const originalTop = answer()!.getBoundingClientRect().top;
  const originalHeader = header.getBoundingClientRect().top;
  const offsets = [start];
  const processBody = header.closest('.flower-turn-row')!.querySelector<HTMLElement>('.flower-reading-process-viewport')!;
  const lastHeading = processBody.querySelector<HTMLElement>('.flower-tool-sequence-toggle')!;
  expect(lastHeading.innerText).toContain('Inspect command-8');
  let frame = requestAnimationFrame(function tick() { sample(); if (answer()) offsets.push(offset()); frame = requestAnimationFrame(tick); });
  try {
    leaf = 'complete'; done = true;
    delta([last, draft].map(item => ({ kind: 'remove' as const, item_id: item.id })));
    await readStarted.promise; await paint();
    const fold = motionWith(processBody, 'height')!;
    expect(fold).toBeDefined();
    fold.pause();
    fold.currentTime = Number(fold.effect!.getTiming().duration) / 3;
    expect(processBody.inert).toBe(true);
    expect(lastHeading.innerText).toContain('Inspect command-8');
    blocked.resolve();
    await expect.poll(summary).toContain('Completed'); await paint(); sample();
    await expect.poll(() => loadHistoryBody.mock.calls.length).toBeGreaterThan(0);
    expect(answer()?.closest('[data-flower-reading-item="answer"]')).toBeTruthy();
    expect(answer()?.tagName).toBe('P');
    bodyBlocked.resolve(); await expect.poll(() => answer()?.tagName).toBe('P'); await paint(); sample();
    expect(motionWith(processBody, 'height')).toBe(fold);
    expect(lastHeading.innerText).toContain('Inspect command-8');
    fold.play();
    await fold.finished;
    await expect.poll(() => processBody.hidden).toBe(true);
    await paint();
    const end = offset();
    expect(answer()!.getBoundingClientRect().top).toBeCloseTo(originalTop, 0);
    expect(header.getBoundingClientRect().top - originalHeader).toBeCloseTo(44, 0);
    expect(start - end).toBeCloseTo(44, 0);
    expect(offsets.filter(value => value < start - 1 && value > end + 1).length, offsets.join(', ')).toBeGreaterThan(1);
    expect(offsets.every((value, index) => !index || value <= offsets[index - 1] + 1), offsets.join(', ')).toBe(true);
    expect(violations).toEqual([]);
  } finally { cancelAnimationFrame(frame); blocked.resolve(); bodyBlocked.resolve(); }
  const before = summary();
  expect(before).toContain('9 tool calls');
  if (pane === 'main') {
    setFocusThreadRequest({ request_id: 'away', thread_id: other.thread_id });
    await expect.poll(() => root.innerText).toContain('Other conversation.');
    setFocusThreadRequest({ request_id: 'back', thread_id: seed.thread_id });
  } else {
    await click('.flower-side-back'); ready(); await userEvent.click(await firstVisibleSideRow(root));
  }
  await expect.poll(() => answer()?.textContent).toBe(draft.text);
  expect(summary()).toBe(before);
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!);
  await expect.poll(() => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-status]')].filter(row => row.checkVisibility()).map(row => row.closest<HTMLElement>('[data-flower-reading-node]')?.dataset.flowerReadingNode)).toEqual(calls.map(call => JSON.stringify(['item', call.id])));
});

it.each([390, 1200])('keeps approval-separated activity in one turn disclosure at %i px', async width => {
  await page.viewport(width, 820);
  const first: ReadingNode = { ...process, key: { kind: 'item', id: 'first-thought' }, item: { kind: 'thinking', canonical_ordinal: 1, text: 'Inspect the environment' } };
  const command: ReadingNode = { ...tool('inspect'), approval_state: 'approved', tool: { ...tool('inspect').tool!, facts: 64 } };
  const current = { ...tool('latest', 'running').tool!, item_id: 'latest', description: 'Inspect output' };
  const children = new Map([['turn', [first, command, { ...sequence('next', 8), sequence_previews: [current] }]]]);
  const { root, buttons, publish } = await openTurn(children, () => ({ ...process, tool_count: 9 }), false);
  const header = root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  await publish([thought]);
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(header.innerText).toContain('9 tool calls');
  expect(header.innerText).toContain('Approval checks: 1');
  expect(header.innerText).not.toContain('Thinking');
  const preview = root.querySelector<HTMLElement>('.flower-turn-activity-preview')!;
  expect(preview.innerText).toContain('Inspect output');
  expect(preview.getBoundingClientRect().top).toBeGreaterThanOrEqual(header.getBoundingClientRect().bottom);
  expect(buttons()).toHaveLength(0);
  await userEvent.click(header);
  expect(root.querySelector('[data-flower-activity-item-id="inspect"]')?.textContent).toContain('Approval: Approved');
  expect(root.querySelector('.flower-turn-activity-preview')).toBeNull();
  expect(buttons()[0].innerText).not.toContain('8 tool calls');
  expect(buttons()[0].innerText).toContain('Inspect output');
  await publish([{ ...thought, text: 'Next observation' }]);
  expect(header.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(header);
});

it.each([
  { width: 390, touch: false },
  { width: 1200, touch: false },
  { width: 390, touch: true },
  { width: 1200, touch: true },
])('separates the folded turn from the current tool at $width px (touch: $touch)', async ({ width, touch }) => {
  const touchCommands = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  await touchCommands.emulateTouchInput(touch);
  try {
    await page.viewport(width, 820);
    const target = 'https://learn.microsoft.com/en-us/azure/foundry/agents/how-to/tools/agent-to-agent';
    const activeTool = { name: 'web_search', renderer: 'web_search', operation: 'open_page', status: 'running', target_url: target };
    const group = { ...sequence('start', 26), sequence_previews: [{ ...activeTool, item_id: 'fetch' }] };
    const members = [...Array.from({ length: 25 }, (_, index) => tool(index ? `call-${index}` : 'start')), { ...tool('fetch'), tool: activeTool }];
    const { root, turnButton, publish } = await openTurn(new Map([['turn', [group]], ['start', members]]), () => ({ ...process, tool_count: 26 }), false);
    const preview = () => root.querySelector<HTMLElement>('.flower-turn-activity-preview');
    await expect.poll(() => preview()?.innerText).toContain(target);
    const header = turnButton();
    const summary = header.closest<HTMLElement>('.flower-turn-summary')!;
    expect(header.innerText).toContain('26 tool calls');
    expect(header.innerText).not.toContain(target);
    expect(preview()!.closest('button')).toBeNull();
    const summaryGap = (row: HTMLElement) => row.getBoundingClientRect().top - summary.getBoundingClientRect().bottom;
    const foldedPreviewGap = summaryGap(preview()!);
    expect(foldedPreviewGap).toBe(12);
    expect(preview()!.getBoundingClientRect().right).toBeLessThanOrEqual(root.getBoundingClientRect().right + 1);
    await userEvent.click(preview()!);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    await publish([running('Inspect fresh draft')]);
    expect(preview()!.innerText).toContain('Inspect fresh draft');
    expect(header.innerText).not.toContain('Inspect fresh draft');
    expect(summaryGap(preview()!)).toBe(foldedPreviewGap);
    header.focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => root.querySelector('[data-flower-activity-item-id="fetch"]')?.checkVisibility()).toBe(true);
    await expect.poll(() => root.querySelector('[data-flower-activity-item-id="start"]')?.checkVisibility()).toBe(true);
    const firstActivity = root.querySelector<HTMLElement>('[data-flower-activity-item-id="start"]')!;
    const processBody = root.ownerDocument.getElementById(header.getAttribute('aria-controls')!)!.querySelector<HTMLElement>('.flower-reading-process-body')!;
    const firstActivityBlock = processBody.firstElementChild as HTMLElement;
    expect(summaryGap(firstActivityBlock)).toBe(foldedPreviewGap);
    expect(summaryGap(firstActivity)).toBe(foldedPreviewGap);
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(header);
    expect(header.getBoundingClientRect().height).toBeGreaterThanOrEqual(touch ? 44 : 32);
  } finally {
    await touchCommands.emulateTouchInput(false);
  }
});

it('groups cold opening calls before a click and keeps their members through publication and reopening', async () => {
  const intro = text('intro', 'Progress', 1);
  const calls = ['first', 'second'].map((id, index) => {
    const call = running(id);
    return { ...call, id, ordinal: index + 2, activity: { ...call.activity!, item_id: id, tool_id: id } };
  });
  const children = new Map([['turn', [intro]], ['first', calls.map(call => tool(call.id))]]);
  const gate = deferred<void>();
  const { root, buttons, read, publish } = await openTurn(children, () => process, false, calls, gate.promise);
  const visible = () => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')].filter(row => row.checkVisibility()).map(row => row.dataset.flowerActivityItemId);
  try {
    expect(root.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded')).toBe('false');
    expect(visible()).toEqual([]);
  } finally { gate.resolve(); }
  await expect.poll(() => buttons().length).toBe(1);
  const header = buttons()[0];
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(visible()).toEqual([]);
  expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
  await userEvent.click(header);
  await expect.poll(visible).toEqual(['first', 'second']);
  expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
  children.set('turn', [intro, sequence('first', 2)]);
  await publish(calls, 'published');
  await expect.poll(() => root.querySelectorAll('[data-flower-reading-node=\'["item","second"]\']').length).toBe(1);
  expect(buttons()).toEqual([header]);
  expect(visible()).toEqual(['first', 'second']);
  await publish([]);
  await userEvent.click(header);
  await expect.poll(visible).toEqual([]);
  await userEvent.click(header);
  await expect.poll(visible).toEqual(['first', 'second']);
});

it('does not turn a direct member read into a manually expanded sequence', async () => {
  const group = sequence('first', 2), members = [tool('first'), tool('second')];
  const children = new Map([['turn', [group]], ['first', members]]);
  const { root, turnButton, buttons, publish, read } = await openTurn(children, () => ({ ...process, tool_count: 2 }), false);
  await userEvent.click(turnButton());
  const visible = () => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')].filter(row => row.checkVisibility()).map(row => row.dataset.flowerActivityItemId);
  await expect.poll(visible).toEqual(['first', 'second']);
  expect(buttons()).toHaveLength(0);
  children.set('turn', [group, text('prose', 'Progress', 4)]);
  await publish([], 'mixed');
  await expect.poll(() => buttons()[0]?.getAttribute('aria-expanded')).toBe('false');
  await expect.poll(visible).toEqual([]);
  const before = read.mock.calls.length;
  await userEvent.click(buttons()[0]);
  await expect.poll(visible).toEqual(['first', 'second']);
  expect(read.mock.calls.slice(before).map(([, request]) => request.parent.kind)).toEqual(['sequence']);
});

it('counts ten live searches beside a goal and transfers their identities through publication', async () => {
  let turn = { ...process, tool_count: 3 };
  const goal = { ...tool('goal'), tool: { name: 'goal_manage', status: 'success', goal: { operation: 'set', applied: true } } } as ReadingNode;
  const before = [{ ...sequence('a', 2), sequence_previews: ['a', 'b'].map(id => ({ ...tool(id).tool!, item_id: id })) }, text('intro', 'Progress', 3), goal];
  const children = new Map([['turn', before], ['a', [tool('a'), tool('b')]]]);
  const { root, buttons, read, publish } = await openTurn(children, () => turn);
  const searches = Array.from({ length: 10 }, (_, index) => {
    const item = running('Search');
    const id = `search-${index}`;
    return { ...item, id, ordinal: index + 1, activity: { ...item.activity!, item_id: id, tool_id: id, kind: 'hosted_tool' as const, tool_name: 'web_search' } };
  });
  const beforeCalls = read.mock.calls.length;
  await publish([...searches, thought]);
  const header = buttons()[1];
  await userEvent.click(header);
  const body = root.querySelector<HTMLElement>(`[id="${header.getAttribute('aria-controls')}"]`)!;
  await expect.poll(() => body.querySelectorAll('[data-flower-activity-item-id]').length).toBe(11);
  expect(header.innerText).toContain('11 tool calls');
  expect(root.querySelector('[data-flower-turn-header]')?.textContent).toContain('13 tool calls');
  await publish([...searches, { ...thought, text: 'Streaming thought' }]);
  expect(read.mock.calls.length).toBe(beforeCalls);
  turn = { ...turn, tool_count: 13, revision: 2 };
  children.set('turn', [...before, { ...process, key: { kind: 'item', id: 'receipt' }, item: { kind: 'goal', source_tool_item_id: 'goal', canonical_ordinal: 5 } }, sequence('search-0', 10)]);
  children.set('search-0', searches.map(item => tool(item.id)));
  await publish(searches, 'published');
  await expect.poll(() => buttons().at(-1)?.innerText).toContain('11 tool calls');
  expect(buttons().at(-1)).toBe(header);
  await expect.poll(() => body.querySelectorAll('[data-flower-activity-item-id]').length).toBe(11);
  await expect.poll(() => root.querySelector('[data-flower-turn-header]')?.textContent).toContain('13 tool calls');
  await publish([]);
  expect(buttons().at(-1)?.innerText).toContain('11 tool calls');
});

it('keeps published tool previews visible through a failed member read and retry without exposing reasoning', async () => {
  const files = ['read-1', 'read-2', 'read-3'].map(id => ({ ...tool(id), tool: { name: 'file_read', description: id, status: 'success' } }));
  const group = { ...sequence('read-1', 3), sequence_previews: [{ ...files[2].tool, item_id: 'read-3' }] };
  const { root, turnButton, hold, read, publish } = await openTurn(new Map<string, ReadingNode[]>([['turn', [group]], ['read-1', files]]), () => ({ ...process, tool_count: 3 }), false);
  await publish([thought]);
  const pending = hold('sequence'), header = turnButton();
  await userEvent.click(header);
  const body = root.querySelector<HTMLElement>(`[id="${header.getAttribute('aria-controls')}"]`)!;
  expect(header.innerText).toContain('3 tool calls');
  await expect.poll(() => root.querySelector('.flower-chat-notices .flower-history-loading-notice')?.textContent).toBe('Loading…');
  expect(body.querySelector('[role="status"]')).toBeNull();
  expect(body.querySelector('[data-flower-member-preview="read-3"]')?.checkVisibility()).toBe(true);
  expect(body.querySelector('[data-flower-reading-draft="thought"]')).toBeNull();
  pending.reject(new Error('reading failed'));
  const retry = () => root.querySelector<HTMLButtonElement>('.flower-chat-notices .flower-history-navigation button');
  await expect.poll(() => retry()?.textContent).toContain('Retry');
  expect(body.querySelector('.flower-history-gap-button')).toBeNull();
  expect(body.querySelector('[data-flower-member-preview="read-3"]')?.checkVisibility()).toBe(true);
  const beforeRetry = read.mock.calls.length;
  const next = hold('sequence');
  await userEvent.click(retry()!);
  next.resolve();
  await expect.poll(() => body.querySelectorAll('[data-flower-activity-item-id]').length).toBe(3);
  expect(body.querySelector('[data-flower-member-preview], .flower-history-gap-button')).toBeNull();
  expect(read.mock.calls.length).toBe(beforeRetry + 1);
});

it('resolves uncertain overlap from the opened members without a count-driven read', async () => {
  const members = [tool('first'), tool('call'), tool('last')];
  const { root, turnButton, read, publish, hold } = await openTurn(new Map([['turn', [sequence('first', 3)]], ['first', members]]), () => ({ ...process, tool_count: 3 }), false);
  const before = read.mock.calls.length;
  await publish([running('Live overlapping call')]);
  const processHeader = root.querySelector('[data-flower-turn-header]')!;
  expect(processHeader.textContent).not.toMatch(/\d+ tool call/);
  expect(read.mock.calls.length).toBe(before);
  const pending = hold('sequence');
  const header = turnButton();
  await userEvent.click(header);
  expect(header.innerText).not.toMatch(/\d+ tool call/);
  pending.resolve();
  await expect.poll(() => header.innerText).toContain('3 tool calls');
  expect(processHeader.textContent).toContain('3 tool calls');
  expect(read.mock.calls.length).toBe(before + 1);
});

it('keeps streaming and disclosure reads bounded across repeated updates', async () => {
  const members = [tool('one'), tool('two'), tool('three')];
  const children = new Map([['turn', [sequence('one', 3)]], ['one', members]]);
  const { turnButton, read, publish } = await openTurn(children, () => ({ ...process, tool_count: 3 }), false);
  const header = turnButton();
  const clickTimes: number[] = [], streamTimes: number[] = [];
  const session = cdp() as import('@vitest/browser-playwright').CDPSession;
  await session.send('Performance.enable');
  const taskMs = async () => (await session.send('Performance.getMetrics')).metrics.find(metric => metric.name === 'TaskDuration')!.value * 1000;
  try {
    const started = await taskMs();
    for (let index = 0; index < 25; index++) {
      const click = performance.now();
      header.click();
      await paint();
      clickTimes.push(performance.now() - click);
      const update = performance.now();
      await publish([running('Check output'), { ...thought, text: `Thinking ${index}` }]);
      streamTimes.push(performance.now() - update);
    }
    const p95 = (values: number[]) => values.sort((left, right) => left - right)[Math.ceil(values.length * 0.95) - 1];
    const pages = read.mock.calls.filter(([, request]) => request.parent.kind === 'sequence').length;
    console.info(`reading sequence: disclosure two-frame p95=${p95(clickTimes)} ms, update two-frame p95=${p95(streamTimes)} ms, renderer task total=${await taskMs() - started} ms, member pages=${pages}`);
    expect(pages).toBe(13);
  } finally {
    await session.send('Performance.disable');
  }
});

it.each([390, 1200])('keeps confirmed blanks and a stopped call inside one disclosure at %i px', async width => {
  await page.viewport(width, 820);
  const parts = [sequence('a', 3), sequence('b', 4, 1), sequence('c', 1), sequence('d', 1), sequence('e', 3, 2)];
  const rows = [text('intro', 'Progress', 1), parts[0], text('space', ' ', 6), parts[1], text('empty', '', 14), tool('stopped', 'canceled'), parts[2], text('newline', '\n', 17), parts[3], text('tab', '\t', 20), parts[4], text('end', 'Next work', 26)];
  const members = parts.map((part): [string, ReadingNode[]] => [part.key.id, Array.from({ length: part.tool_count! }, (_, index) => tool(`${part.key.id}-${index}`, index < (part.failure_count ?? 0) ? 'error' : 'success'))]);
  members[0][1].splice(1, 0, text('inside', '\n', 3));
  const { root, buttons, read } = await openTurn(new Map([['turn', rows], ...members]));
  expect(buttons().map(button => button.innerText)).toEqual([expect.stringMatching(/13 tool calls.*3 failed.*1 canceled/s)]);
  const body = root.querySelector('.flower-reading-process-body')!;
  const bounds = [...body.children].map(row => row.getBoundingClientRect());
  expect(bounds).toHaveLength(3);
  for (const index of [0, 1]) expect(Math.round(bounds[index + 1].top - bounds[index].bottom)).toBe(12);
  expect(read.mock.calls.some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
  await userEvent.click(buttons()[0]);
  await expect.poll(() => [...body.querySelectorAll('.flower-tool-sequence-body [data-flower-reading-node]')].map(row => row.getAttribute('data-flower-reading-node'))).toEqual(['a-0', 'a-1', 'a-2', 'b-0', 'b-1', 'b-2', 'b-3', 'stopped', 'c-0', 'd-0', 'e-0', 'e-1', 'e-2'].map(id => JSON.stringify(['item', id])));
});

it('retains the disclosure and its ordered calls after a late cancellation and on reopen', async () => {
  const calls = ['a', 'b', 'c', 'command', 'e', 'f', 'g'].map(id => tool(id, id === 'f' ? 'error' : 'success'));
  const intro = text('intro', 'Progress', 1), end = text('end', 'Next', 9);
  const children = new Map([['turn', [intro, sequence('a', 7, 1), end]], ['a', calls]]);
  const { root, buttons, publish } = await openTurn(children);
  const header = buttons()[0];
  await userEvent.click(header);
  const canceled = { ...calls[3], revision: 2, tool: { ...calls[3].tool!, status: 'canceled', facts: 32 } };
  children.set('a', calls.slice(0, 3));
  children.set('e', calls.slice(4));
  children.set('turn', [intro, { ...sequence('a', 3), revision: 2 }, canceled, sequence('e', 3, 1), end]);
  await publish([], 'settled');
  await expect.poll(() => header.innerText).toMatch(/7 tool calls.*1 failed.*1 canceled/s);
  const visible = () => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')].filter(node => node.checkVisibility());
  const checkCalls = async () => {
    await expect.poll(() => visible().map(node => node.dataset.flowerActivityItemId)).toEqual(calls.map(call => call.key.id));
    expect(visible()[3].innerText).toMatch(/canceled/i);
    expect(buttons()).toEqual([header]);
  };
  await checkCalls();
  await userEvent.click(header);
  await userEvent.click(header);
  await checkCalls();
});

it('keeps a running goal set in the same tool group through settlement and publication', async () => {
  const before = sequence('first', 2);
  const intro = text('intro', 'Checking files.', 1);
  const children = new Map([['turn', [intro, before]], ['first', [tool('first'), tool('second')]]]);
  const goal = { operation: 'set', applied: false, version: 0 } as const;
  const active = running('Set goal');
  const draft = { ...active, activity: { ...active.activity!, tool_name: 'goal_manage', presentation: { renderer: 'structured' as const, payload: { goal } } } };
  const { root, buttons, publish } = await openTurn(children, () => ({ ...process, tool_count: 3 }));
  const header = buttons()[0];
  await publish([draft]);
  const checkGroup = async (preview: 'active' | 'recent') => {
    await expect.poll(() => header.querySelector(`[data-preview="${preview}"] [data-flower-sequence-preview="call"]`)).toBeTruthy();
    expect(buttons()).toEqual([header]);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('[data-flower-activity-item-id="call"]')).toBeNull();
    expect(root.querySelector('.flower-goal-history')).toBeNull();
  };
  await checkGroup('active');
  const call: ReadingNode = { ...tool('call'), tool: { name: 'goal_manage', status: 'running', renderer: 'structured', facts: 8, goal } };
  children.set('turn', [intro, before, call]);
  await publish([], 'running');
  await checkGroup('active');
  children.set('turn', [intro, before, { ...call, revision: 2, tool: { ...call.tool!, status: 'success', goal: { ...goal, applied: true } } },
    { ...process, key: { kind: 'item', id: 'receipt' }, item: { kind: 'goal', source_tool_item_id: 'call', canonical_ordinal: 5 } }]);
  await publish([], 'settled');
  await checkGroup('recent');
  await userEvent.click(header);
  await expect.poll(() => header.innerText).toContain('3 tool calls');
  await expect.poll(() => [...root.querySelectorAll<HTMLElement>('.flower-tool-sequence-body [data-flower-activity-item-id]')]
    .map(row => row.dataset.flowerActivityItemId)).toEqual(['first', 'second', 'call']);
});

it('keeps a confirmed no-op goal review inside adjacent published tool groups', async () => {
  const before = sequence('before-review', 3), after = sequence('after-review', 4), goal = tool('review-goal');
  const review: ReadingNode = { ...goal, tool: { ...goal.tool!, name: 'goal_manage', facts: 8,
    goal: { operation: 'review', applied: false, version: 1, outcome: 'completed' } } };
  const beforeTools = ['before-1', 'before-2', 'before-3'].map(id => tool(id));
  const afterTools = ['after-1', 'after-2', 'after-3', 'after-4'].map(id => tool(id));
  const children = new Map([['turn', [before, review, after]], ['before-review', beforeTools], ['after-review', afterTools]]);
  const { root, buttons, turnButton } = await openTurn(children, () => ({ ...process, tool_count: 8 }), false);
  const header = turnButton();
  await expect.poll(() => header.innerText).toContain('8 tool calls');
  await userEvent.click(header);
  await expect.poll(() => buttons()).toHaveLength(0);
  await expect.poll(() => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')]
    .filter(item => item.checkVisibility()).map(item => item.dataset.flowerActivityItemId))
    .toEqual(['before-1', 'before-2', 'before-3', 'review-goal', 'after-1', 'after-2', 'after-3', 'after-4']);
  expect(header.getAttribute('aria-expanded')).toBe('true');
});

it.each(['before', 'after'] as const)('joins split reading pages in %s order on a fresh thread open', async direction => {
  const left = sequence('a', 3), right = sequence('e', 3, 1), command = tool('command', 'canceled');
  const seed = thread({ thread_id: 'paged-calls', messages: [] });
  const children = new Map([['turn', [left, command, right]], ['a', ['a', 'b', 'c'].map(id => tool(id))], ['e', ['e', 'f', 'g'].map(id => tool(id, id === 'f' ? 'error' : 'success'))]]);
  const transport = publishedTranscript(seed, [process], 0, { children }).reading;
  const document = createFlowerReadingDocument(seed.thread_id, (request, signal) => transport.page(seed.thread_id, { ...request, limit: 2 }, signal), () => {});
  try {
    await document.read(readingRoot, direction);
    await document.open(readingRoot, process.key, direction);
    expect(projectReadingProcess(document, process.key).rows).toMatchObject([{ incomplete: true }]);
    await document.read(process.key, direction);
    const groups = projectReadingProcess(document, process.key).rows;
    expect(groups).toMatchObject([{ tool_count: 7, failure_count: 1, canceled_count: 1 }]);
    expect(groups[0].incomplete).toBeUndefined();
    const ids: string[] = [];
    for (const part of groups[0].parts!) {
      if (part.tool) ids.push(part.key.id);
      else {
        await document.open(process.key, part.key, direction);
        await document.read(part.key, direction);
        ids.push(...document.rows(part.key).map(row => row.key.id));
      }
    }
    expect(ids).toEqual(['a', 'b', 'c', 'command', 'e', 'f', 'g']);
  } finally { document.dispose(); }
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
  const sample = () => {
    frames++;
    if (buttons().length !== 1 || buttons()[0] !== header) violations.push('header replaced');
    if (document.activeElement !== header) violations.push('focus lost');
    if (header.getAttribute('aria-expanded') !== 'false') violations.push('disclosure opened');
    if (Math.abs(header.getBoundingClientRect().top - initialTop) > 1) violations.push('geometry changed');
    if ([...root.querySelectorAll('.flower-thinking-toggle')].some(row => row.checkVisibility())) violations.push('separate thinking row');
    if (header.querySelector('[data-flower-sequence-preview="thought"]')) violations.push('exposed thought');
  };
  let frame = requestAnimationFrame(function tick() { sample(); frame = requestAnimationFrame(tick); });
  const gate = hold();
  try {
    await publish([...prefix, thought]);
    expect([...header.querySelectorAll<HTMLElement>('[data-flower-sequence-preview]')].map(row => row.dataset.flowerSequencePreview)).toEqual(withTool ? ['call'] : ['set-goal']);
    await publish([...(withTool ? [running('Check updated output')] : []), { ...thought, text: 'First second' }]);
    if (withTool) expect(header.innerText).toContain('Check updated output');
    children.set('turn', [...before, sequence('next', withTool ? 2 : 1)]);
    await publish([], 'published');
    await paint();
    gate.resolve();
    await expect.poll(() => header.innerText).toContain(`${withTool ? 6 : 5} tool calls`);
    await paint();
    expect(frames).toBeGreaterThanOrEqual(4);
    expect(violations).toEqual([]);
    expect(read.mock.calls.slice(priorReads).some(([, request]) => request.parent.kind === 'sequence')).toBe(false);
  } finally { gate.resolve(); cancelAnimationFrame(frame); }
  await userEvent.click(header);
  await expect.poll(() => root.querySelectorAll('.flower-tool-sequence-body [data-flower-activity-item-id="finish"]').length).toBe(1);
  expect(root.querySelector('[data-flower-reading-item="thought"]')).toBeNull();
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
  const members = () => [...body.querySelectorAll(':scope > .flower-reading-sequence-content > *')].map(row => row.getAttribute('data-flower-reading-node') ?? row.getAttribute('data-flower-reading-draft'));
  await expect.poll(members).toEqual(['["item","start"]', 'call']);
  children.set('turn', [...prefix, group]);
  await publish(live, 'tool-published');
  await expect.poll(members).toEqual(['["item","start"]', '["item","call"]']);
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
