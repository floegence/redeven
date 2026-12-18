import '../index.css';
import './flower-feature.css';
import { commands, page, userEvent } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { fixtureChunk, publishedItem, publishedTranscript, liveStream } from './FlowerSurface.publishedTranscript.testFixture';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it('places historical multi-item answer actions only on the last final item', async () => {
  const seed = thread({ thread_id: 'multi-final-history', messages: [] });
  const time = '2026-10-01T00:01:00Z';
  const items: FlowerRuntimeCurrentItem[] = [
    { id: 'prompt', kind: 'user', ordinal: 1, canonical_ordinal: 1, turn_id: 'turn', run_id: 'run', text: 'Run this task.' },
    { id: 'answer-a', kind: 'assistant', ordinal: 2, canonical_ordinal: 2, turn_id: 'turn', run_id: 'run', text: 'First paragraph.' },
    { id: 'answer-b', kind: 'assistant', ordinal: 3, canonical_ordinal: 3, turn_id: 'turn', run_id: 'run', text: 'Second paragraph.' },
  ];
  const history = publishedTranscript(seed, items.map(item => publishedItem(item, item.kind === 'assistant')), 0, { turns: {
    turn: { run_id: 'run', started_at: '2026-10-01T00:00:00Z', ended_at: time, outcome: 'completed',
      final_boundary_complete: true, elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000 },
  } });
  const live = liveStream({ thread_id: seed.thread_id, view_version: 1, activity: 'idle', items: [] });
  live.envelope({ schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'multi-final-history', summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, listThreads: async () => [seed], connectLiveStream: live.connect }, {
    focusThreadRequest: { request_id: 'multi-final-history', thread_id: seed.thread_id },
  });
  await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="answer-b"] .flower-answer-actions'))
    && Boolean(root.querySelector('[data-flower-message-id="answer-a"]'))
    && !root.querySelector('[data-flower-tail-preparing="true"]'));
  expect(root.querySelector('[data-flower-message-id="answer-a"] .flower-answer-actions')).toBeNull();
  expect(root.querySelectorAll('.flower-answer-actions')).toHaveLength(1);
  expect(root.querySelector('[data-flower-message-id="answer-b"] time')?.getAttribute('datetime')).toBe(new Date(time).toISOString());
});

it.each([390, 1280])('publishes long Markdown only after every UTF-8 chunk arrives at %i px', async width => {
  await page.viewport(width, 850);
  const seed = thread({ thread_id: 'long-diagrams', messages: [] });
  const diagram = '```html preview\n<div><svg viewBox="0 0 120 60"><text x="4" y="20">Diagram</text></svg></div>\n```';
  const encoder = new TextEncoder();
  const section = (i: number) => `## Step ${i}\n\n${diagram}\n\n`;
  const fill = (bytes: number) => '中文🌸 '.repeat(Math.floor(bytes / 11)) + 'x'.repeat(bytes % 11);
  const first = '# Overview 🌸\n\n' + [1, 2, 3].map(section).join('');
  const last = [5, 6].map(section).join('') + '![First](/project/one.png)\n\n![Second](/project/two.png)\n\n'
    + '| Stage | Status |\n| --- | --- |\n| Last | **Complete** |\n\nEnd of reply.';
  // The first reverse read begins inside the fourth SVG. The next splits Chinese prose.
  const fourth = '\n\n' + section(4);
  const cut = fourth.indexOf('viewBox');
  const text = first + fill(38212 - 16384 - encoder.encode(first).length - cut) + fourth
    + fill(16384 - (fourth.length - cut) - 2 - encoder.encode(last).length) + '\n\n' + last;
  const bytes = encoder.encode(text).length;
  expect(bytes).toBe(38212);
  const node = publishedItem({ id: 'answer', kind: 'assistant', ordinal: 1, canonical_ordinal: 1, run_id: 'run', turn_id: 'turn',
    body: { field: 'content', source_id: 'answer', bytes, preview_bytes: 0 } }, true);
  const history = publishedTranscript(seed, [node], 0, { turns: {
    turn: { run_id: 'run', started_at: node.created_at, outcome: 'completed', final_boundary_complete: true, elapsed_ms: 1, waiting_ms: 0, work_duration_ms: 1 },
  } });
  const held = deferred<void>();
  const offsets: number[] = [];
  const loadHistoryBody: NonNullable<FlowerSurfaceAdapter['loadHistoryBody']> = async (id, input) => {
    offsets.push(input.offset_bytes);
    if (offsets.length === 2) await held.promise;
    return fixtureChunk(id, input, text);
  };
  const live = liveStream({ thread_id: seed.thread_id, view_version: 1, activity: 'idle', items: [] });
  live.envelope({ schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'diagrams', summaries: [seed] });
  const loadMessageFile = vi.fn(async () => new Promise<Blob>(resolve => {
    document.createElement('canvas').toBlob(blob => resolve(blob!), 'image/png');
  }));
  let exported = '';
  const exportFile = async (file: Blob) => { exported = await file.text(); };
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, loadHistoryBody, loadMessageFile, exportFile, listThreads: async () => [seed], connectLiveStream: live.connect },
    { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.height = '810px';
  const row = () => root.querySelector<HTMLElement>('[data-flower-reading-item="answer"]');
  try {
    await expect.poll(() => offsets.length).toBe(2);
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(row()?.querySelector('.flower-message-plain-text, .flower-chat-md-content') ?? null).toBeNull();
    held.resolve();
    await expect.poll(() => row()?.querySelector('table strong')?.textContent).toBe('Complete');
    expect(row()?.querySelector('h1')?.textContent).toBe('Overview 🌸');
    expect(row()?.querySelectorAll('h2')).toHaveLength(6);
    expect(row()?.querySelectorAll('.chat-html-canvas')).toHaveLength(6);
    expect(row()?.querySelector('.flower-history-body-control, .flower-message-plain-text')).toBeNull();
    expect(row()?.querySelectorAll('.flower-answer-actions')).toHaveLength(1);
    expect(row()?.innerText).toContain('End of reply.');
    expect(row()?.innerText).not.toContain('<svg');
    expect(offsets[1]).toBe(bytes - 16384);
    expect(offsets).toHaveLength(3);
    expect(new Set(offsets).size).toBe(offsets.length);
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight * 2);
    await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
    await expect.poll(() => row()?.querySelectorAll('img[data-flower-media-loaded]').length).toBe(2);
    expect(loadMessageFile).toHaveBeenCalledTimes(2);
    const preview = row()!.querySelectorAll('.chat-html-canvas')[3];
    expect(preview.querySelector('iframe')).toBeNull();
    preview.scrollIntoView({ block: 'center' });
    await expect.poll(() => preview.querySelector('iframe')?.getAttribute('sandbox')).toBe('allow-scripts allow-pointer-lock');
    expect(row()!.scrollWidth).toBeLessThanOrEqual(row()!.clientWidth + 1);
    const toolbar = row()!.querySelector<HTMLElement>('.flower-answer-actions')!;
    await userEvent.click(toolbar.querySelector('[aria-label="View original"]')!);
    const original = () => document.querySelector<HTMLElement>('pre.flower-answer-original');
    await expect.poll(() => original()?.textContent).toBe(text);
    expect(original()!.querySelector('svg, iframe, img')).toBeNull();
    expect(original()!.getBoundingClientRect().right).toBeLessThanOrEqual(width);
    const copy = [...document.querySelectorAll('[role="dialog"] button')].find(button => button.textContent === 'Copy Markdown')!;
    await userEvent.click(copy);
    await expect.poll(() => clipboard.mock.calls.at(-1)?.[0]).toBe(text);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(toolbar.querySelector('[aria-label="Export HTML"]')!);
    await expect.poll(() => exported.includes('End of reply.')).toBe(true);
    const html = new DOMParser().parseFromString(exported, 'text/html');
    expect(html.querySelectorAll('h2')).toHaveLength(6);
    expect(html.querySelector('table strong')?.textContent).toBe('Complete');
    expect(offsets).toHaveLength(3);
  } finally { held.resolve(); clipboard.mockRestore(); }
});

it('retries the missing chunk of a large answer without publishing a suffix or reloading accepted bytes', async () => {
  const seed = thread({ thread_id: 'retry-markdown', messages: [] });
  const paragraphs = Array.from({ length: 1200 }, (_, i) => `${i + 1} - ${'A complete paragraph. '.repeat(10)}`.trim());
  const text = ['# Restored', ...paragraphs, '**End marker**'].join('\n\n');
  const bytes = new TextEncoder().encode(text).length;
  const node = publishedItem({ id: 'answer', kind: 'assistant', ordinal: 1, canonical_ordinal: 1, run_id: 'run', turn_id: 'turn',
    body: { field: 'content', source_id: 'answer', bytes, preview_bytes: 0 } }, true);
  const history = publishedTranscript(seed, [node], 0);
  const offsets: number[] = [];
  const live = liveStream({ thread_id: seed.thread_id, view_version: 1, activity: 'idle', items: [] });
  live.envelope({ schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'retry', summaries: [seed] });
  const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, listThreads: async () => [seed], connectLiveStream: live.connect,
    loadHistoryBody: async (id, input) => {
      offsets.push(input.offset_bytes);
      if (offsets.length === 2) throw new Error('Document unavailable');
      return fixtureChunk(id, input, text);
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  const retry = () => root.querySelector<HTMLButtonElement>('.flower-chat-notices .flower-history-navigation button');
  await expect.poll(() => retry()?.checkVisibility()).toBe(true);
  expect(root.querySelector('[data-flower-reading-item="answer"]')).toBeNull();
  expect(root.querySelector('[data-flower-prose-boundary] button')).toBeNull();
  expect(offsets).toEqual([bytes, bytes - 16384]);
  retry()!.click();
  await expect.poll(() => root.querySelector('[data-flower-reading-item="answer"] strong')?.textContent).toBe('End marker');
  expect(root.querySelector('[data-flower-reading-item="answer"] h1')?.textContent).toBe('Restored');
  const rendered = [...root.querySelectorAll('[data-flower-reading-item="answer"] p')];
  expect(rendered.slice(0, -1).map(p => p.textContent)).toEqual(paragraphs);
  const expected = Array.from({ length: Math.ceil(bytes / 16384) }, (_, i) => bytes - i * 16384);
  expected.splice(1, 0, bytes - 16384);
  expect(offsets).toEqual(expected);
  expect(retry()).toBeNull();
});

it('keeps a long reply formatted across reconnect and a warm round trip', async () => {
  await page.viewport(1280, 820);
  const seeds = ['first', 'other'].map(thread_id => thread({ thread_id, messages: [] }));
  const text = '# Opening\n\n' + 'Body text. '.repeat(3000) + '\n\n**Canonical end**';
  const [first, other] = seeds.map((seed, index) => publishedTranscript(seed, [publishedItem({
    id: seed.thread_id, kind: 'assistant', ordinal: 1, canonical_ordinal: 1, turn_id: 'turn', run_id: 'run',
    ...(!index ? { body: { field: 'content' as const, source_id: 'first', bytes: text.length, preview_bytes: 0 } } : { text: 'Other conversation' }),
  }, true)], 0));
  const disconnect = deferred<void>();
  let attempts = 0;
  const read = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (id, request) => fixtureChunk(id, request, text));
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => seeds, loadHistoryBody: read,
    loadHistory: (id, input, signal) => (id === 'first' ? first : other).loadHistory(id, input, signal),
    reading: { ...first.reading, page: (id, input, signal) => (id === 'first' ? first : other).reading.page(id, input, signal) },
    async *connectLiveStream({ signal }) {
      const attempt = ++attempts;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: `reader-${attempt}`, summaries: seeds };
      if (attempt === 1) { await disconnect.promise; return; }
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: 'first' } });
  root.style.height = '780px';
  const heading = () => root.querySelector('[data-flower-reading-item="first"] h1');
  const tail = () => root.querySelector('[data-flower-reading-item="first"] strong');
  const choose = (id: string) => root.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] .flower-thread-card-select-button`)!.click();
  try {
    await expect.poll(() => tail()?.textContent).toBe('Canonical end');
    const paragraph = tail();
    const field = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    field.value = 'Keep this draft';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const selection = document.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(paragraph!);
    selection.removeAllRanges();
    selection.addRange(range);
    disconnect.resolve();
    await expect.poll(() => first.loadHistory.mock.calls.some(([, request]) => request.observer_id === 'reader-2'), { timeout: 5000 }).toBe(true);
    expect(tail()).toBe(paragraph);
    expect(selection.toString()).toBe('Canonical end');
    selection.removeAllRanges();
    expect(root.querySelector('.flower-composer textarea')).toBe(field);
    expect(field.value).toBe('Keep this draft');
    choose('other');
    await expect.poll(() => root.querySelector('[data-flower-reading-item="other"] p')?.textContent).toBe('Other conversation');
    expect(heading()).toBeNull();
    choose('first');
    await expect.poll(() => heading()?.textContent).toBe('Opening');
    expect(tail()?.textContent).toBe('Canonical end');
    expect(root.querySelector('[data-flower-reading-item="first"] .flower-message-plain-text')).toBeNull();
    expect(read).toHaveBeenCalledTimes(Math.ceil(text.length / 16384));
  } finally { disconnect.resolve(); }
});

it('shows cached reply and composer before a held warm refresh, then displays the new reply', async () => {
  await page.viewport(1440, 900);
  const seeds = ['alpha', 'beta'].map(thread_id => thread({ thread_id, updated_at_ms: Date.parse('2026-10-01T00:00:00Z'), messages: [] }));
  const held = deferred<void>();
  let hold = false, refreshing = false;
  const fixture = (id: string) => {
    const seed = seeds.find(candidate => candidate.thread_id === id)!;
    const version = id === 'alpha' && hold ? 2 : 1;
    const rows = Array.from({ length: version }, (_, index) => publishedItem({ id: `${id}-${index + 1}`, kind: 'assistant',
      ordinal: index + 1, canonical_ordinal: index + 1, turn_id: `turn-${index}`, run_id: `run-${index}`, text: `Answer ${id}-${index + 1}` }, true));
    return publishedTranscript(seed, rows, 0, { leaf: `${id}-${version}`, current: { view_version: version } });
  };
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => seeds,
    async loadHistory(id, request, signal) {
      if (id === 'alpha' && hold) { refreshing = true; await held.promise; }
      return fixture(id).loadHistory(id, request, signal);
    },
    reading: { ...fixture('alpha').reading, async page(id, request, signal) {
      return fixture(id).reading.page(id, request, signal);
    } },
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'warm', summaries: seeds };
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: 'alpha' } });
  const choose = (id: string) => root.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] .flower-thread-card-select-button`)!.click();
  const visible = (id: string) => root.querySelector<HTMLElement>(`[data-flower-message-id="${id}"] .flower-chat-md-content`)?.checkVisibility({ visibilityProperty: true }) === true;
  try {
    await waitFor(() => visible('alpha-1'));
    choose('beta'); await waitFor(() => visible('beta-1'));
    hold = true; choose('alpha');
    await waitFor(() => refreshing);
    await waitFor(() => visible('alpha-1'));
    expect(visible('beta-1')).toBe(false);
    expect(root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!.disabled).toBe(false);
    held.resolve(); await waitFor(() => visible('alpha-2'));
    expect(visible('alpha-1')).toBe(true);
  } finally { held.resolve(); }
});

it('keeps a newly discovered tool sequence folded when paging past a visible standalone tool', async () => {
  const seed = thread({ thread_id: 'tool-reader', messages: [] });
  const tool = (id: string, ordinal: number): FlowerRuntimeCurrentItem => ({ id, ordinal, canonical_ordinal: ordinal, kind: 'tool',
    turn_id: 'finished', run_id: 'past', activity: { item_id: id, tool_id: id, kind: 'tool', tool_name: 'terminal_exec', status: 'success',
      severity: 'quiet', needs_attention: false, requires_approval: false, presentation: { label: id, renderer: 'terminal', payload: { command: 'pwd' } } } });
  const tools = [tool('older', 1), tool('member', 2)];
  const answer: FlowerRuntimeCurrentItem = { id: 'answer', kind: 'assistant', ordinal: 3, canonical_ordinal: 3, turn_id: 'finished', run_id: 'past', text: 'Final answer.\n\n'.repeat(80) };
  const held = deferred<void>();
  const group = { key: { kind: 'sequence' as const, id: 'sequence' }, tool_count: 2, revision: 1, created_at: '2026-10-01T00:00:00Z' };
  const history = publishedTranscript(seed, [group, publishedItem(tool('edge', 4)), publishedItem(answer)], 1,
    { beforeRead: () => held.promise, children: new Map([[group.key.id, tools.map(item => publishedItem(item))]]) });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, listThreads: async () => [seed],
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'tool-reader', summaries: [seed] };
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  try {
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="edge"]')) && !root.querySelector('[data-flower-tail-preparing=true]'));
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const edge = root.querySelector<HTMLElement>('[data-flower-activity-item-id="edge"]')!;
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    viewport.scrollTop = 0; viewport.dispatchEvent(new Event('scroll'));
    await waitFor(() => history.reading.page.mock.calls.some(([, request]) => !request.parent.kind && request.direction === 'before'));
    expect(edge.getBoundingClientRect().bottom).toBeGreaterThan(viewport.getBoundingClientRect().top);
    expect(edge.getBoundingClientRect().top).toBeLessThan(viewport.getBoundingClientRect().bottom);
    expect(root.querySelector('.flower-tool-sequence-toggle')).toBeNull();
    held.resolve();
    const header = () => root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle');
    await waitFor(() => Boolean(header()));
    expect(header()!.getAttribute('aria-expanded')).toBe('false');
    expect(header()!.hasAttribute('data-flower-manual-open')).toBe(false);
    expect(root.querySelector('[data-flower-activity-item-id="older"]')).toBeNull();
    expect(history.reading.page.mock.calls.filter(([, request]) => request.parent.kind)).toHaveLength(0);
    header()!.click();
    await waitFor(() => header()?.getAttribute('aria-expanded') === 'true');
    expect(edge.closest('[inert]')).toBeNull();
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="older"]')));
    expect(history.reading.page.mock.calls.filter(([, request]) => request.parent.id === group.key.id)).toHaveLength(1);
  } finally { held.resolve(); }
});

it('keeps the focused final answer toolbar and following message spacing when scrolling into a smaller history preview', async () => {
  await page.viewport(1100, 820);
  const seed = thread({ thread_id: 'answer-reader', messages: [] });
  const text = 'Historical answer. '.repeat(96);
  const answer: FlowerRuntimeCurrentItem = { id: 'answer', kind: 'assistant', ordinal: 2, canonical_ordinal: 2,
    turn_id: 'finished', run_id: 'past', text };
  const previous = { ...answer, id: 'earlier', kind: 'user' as const, ordinal: 1, canonical_ordinal: 1, text: 'Previous question.' };
  const following = { ...previous, id: 'following', ordinal: 3, canonical_ordinal: 3, turn_id: 'next', run_id: 'running', text: 'Next question.' };
  const live = { id: 'draft', kind: 'assistant' as const, ordinal: 4, turn_id: 'next', run_id: 'running', live: true, text: 'In progress.' };
  const turns = [{ turn_id: 'finished', run_id: 'past', outcome: 'completed' as const, final_boundary_complete: true, final_item_ids: ['answer'],
    started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:01:00Z', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000 }];
  const held = deferred<void>();
  const history = publishedTranscript(seed, [publishedItem(previous), publishedItem(answer, true), publishedItem(following)], 1, {
    current: { activity: 'active', turn_id: 'next', run_id: 'running', run_progress: { phase: 'streaming' }, items: [live] },
    turns: { finished: turns[0] }, beforeRead: () => held.promise,
  });
  const body = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async () => { throw new Error('Unexpected body read'); });
  const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, listThreads: async () => [seed], loadHistoryBody: body,
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'reader', summaries: [seed] };
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  try {
    const toolbar = () => root.querySelector<HTMLElement>('[data-flower-message-id=answer] .flower-answer-actions');
    await waitFor(() => Boolean(toolbar()) && !root.querySelector('[data-flower-tail-preparing=true]'));
    const original = toolbar()!;
    const copy = original.querySelector<HTMLButtonElement>('button')!;
    const prose = root.querySelector<HTMLElement>('[data-flower-message-id=answer] .flower-chat-md-content')!;
    const next = root.querySelector<HTMLElement>('[data-flower-message-id=following]')!;
    const spacing = () => next.getBoundingClientRect().top - prose.getBoundingClientRect().bottom;
    const before = spacing();
    copy.focus({ preventScroll: true });
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    viewport.scrollTop = 0; viewport.dispatchEvent(new Event('scroll'));
    await waitFor(() => history.reading.page.mock.calls.length === 1);
    held.resolve();
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=earlier]')));
    for (let frame = 0; frame < 3; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      expect(toolbar()).toBe(original);
      expect(document.activeElement).toBe(copy);
      expect(copy.disabled).toBe(false);
      expect(copy.getAttribute('aria-disabled')).toBe('true');
      expect(Math.abs(spacing() - before)).toBeLessThanOrEqual(1);
    }
    expect(history.reading.page.mock.calls[0][1].cursor?.anchor.id).toBe(answer.id);
    expect(body).not.toHaveBeenCalled();
  } finally { held.resolve(); }
});

it.each([false, true])('never paints a clipped answer on either side of a historical question (cold opening window: %s)', async cold => {
  await page.viewport(1280, 900);
  const seed = thread({ thread_id: 'two-answers', messages: [] });
  const prefix = '历史观察：';
  const complete = prefix + '继续核对消息记录。'.repeat(23);
  const size = (text: string) => new TextEncoder().encode(text).length;
  const items: FlowerRuntimeCurrentItem[] = ['first', 'between', 'second', 'tail'].map((id, index) => ({ id,
    ordinal: index + 1, canonical_ordinal: index + 1, turn_id: 'turn-' + index, run_id: 'run-' + index,
    kind: index % 2 === 0 ? 'assistant' : 'user', text: index % 2 === 0 ? prefix : id,
    ...(index % 2 === 0 ? { body: { field: 'content' as const, source_id: id, bytes: size(complete), preview_bytes: size(prefix) } } : {}),
  }));
  const held = { first: deferred<void>(), second: deferred<void>() };
  const history = publishedTranscript(seed, items.map(item => publishedItem(item)), cold ? 0 : items.length - 1);
  let retry = !cold;
  const body = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (threadID, input) => {
    const id = input.item_id;
    await held[id as keyof typeof held].promise;
    if (retry && id === 'first') { retry = false; throw new Error('Document unavailable'); }
    return fixtureChunk(threadID, input, complete);
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, listThreads: async () => [seed], loadHistoryBody: body,
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'two-answers', summaries: [seed] };
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  let frame = 0, partialPaints = 0;
  const prose = (id: string) => root.querySelector<HTMLElement>(`[data-flower-message-id="${id}"] .flower-chat-md-content p`);
  const sample = () => {
    for (const id of ['first', 'second']) { const node = prose(id); if (node && node.textContent !== complete) partialPaints++; }
    frame = requestAnimationFrame(sample);
  };
  sample();
  try {
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=tail]')) && !root.querySelector('[data-flower-tail-preparing=true]'));
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
    await waitFor(() => body.mock.calls.some(([, input]) => input.item_id === 'second'));
    expect(prose('second')).toBeNull();
    held.second.resolve();
    await waitFor(() => body.mock.calls.some(([, input]) => input.item_id === 'first'));
    const second = prose('second')!, between = root.querySelector<HTMLElement>('[data-flower-message-id=between]')!;
    const distance = () => second.getBoundingClientRect().top - between.getBoundingClientRect().top;
    const before = distance();
    expect(second.textContent).toBe(complete);
    expect(prose('first')).toBeNull();
    held.first.resolve();
    if (!cold) {
      await waitFor(() => Boolean(root.querySelector('.flower-chat-notices .flower-history-navigation button')));
      root.querySelector<HTMLButtonElement>('.flower-chat-notices .flower-history-navigation button')!.click();
    }
    await waitFor(() => prose('first')?.textContent === complete);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(prose('second')).toBe(second);
    expect(Math.abs(distance() - before)).toBeLessThanOrEqual(1);
    expect(partialPaints).toBe(0);
  } finally { cancelAnimationFrame(frame); held.second.resolve(); held.first.resolve(); }
});

it.each([{ offset: 40, chunked: false }, { offset: -28, chunked: false }, { offset: 40, chunked: true }, { offset: -28, chunked: true }])('keeps a visible table row fixed as an older clipped document becomes readable (%j)', async ({ offset, chunked }) => {
  await page.viewport(1440, 1000);
  const seed = thread({ thread_id: 'visible-table-reader', messages: [] });
  const heading = '## Historical weather\n\n| City | Weather | Detail |\n| --- | --- | --- |\n';
  const rows = Array.from({ length: 36 }, (_, i) => '| City ' + i + ' | Clear | Recorded observation ' + i + ' |');
  const preview = heading + rows.slice(0, 12).join('\n');
  const text = heading + rows.join('\n') + '\n\nThe full table is available.';
  const held = deferred<void>();
  const old: FlowerRuntimeCurrentItem = { id: 'visible-table', kind: 'assistant', ordinal: 2, canonical_ordinal: 2,
    turn_id: 'table-turn', run_id: 'table-run', text: preview,
    body: { field: 'content', source_id: 'visible-table', bytes: text.length, preview_bytes: preview.length } };
  const items: FlowerRuntimeCurrentItem[] = [
    { id: 'table-user', kind: 'user', ordinal: 1, canonical_ordinal: 1, turn_id: 'table-turn', run_id: 'table-run', text: 'Read the historical table.' }, old,
    { id: 'following-user', kind: 'assistant', ordinal: 3, canonical_ordinal: 3, turn_id: 'following-turn', run_id: 'following-run', text: heading + rows.slice(0, 12).join('\n') },
    { id: 'following-answer', kind: 'assistant', ordinal: 4, canonical_ordinal: 4, turn_id: 'following-turn', run_id: 'following-run', text: 'Later answer.\n\n'.repeat(16) },
  ];
  const history = publishedTranscript(seed, items.map(item => publishedItem(item)), 2);
  const chunks = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (threadID, input) => {
    await held.promise;
    return fixtureChunk(threadID, input, text, chunked ? Math.ceil(text.length / 2) : text.length);
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed],
    ...history, loadHistoryBody: chunks,
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'visible-table-reader', summaries: [seed] };
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  }, { focusThreadRequest: { request_id: 'open-visible-table', thread_id: seed.thread_id } });
  root.style.height = '880px';
  await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=following-answer]')) && !root.querySelector('[data-flower-tail-preparing=true]'));
  const viewport = root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -80, bubbles: true }));
  viewport.scrollTop = 0; viewport.dispatchEvent(new Event('scroll'));
  await waitFor(() => Boolean(root.querySelector('[data-flower-prose-boundary=before]')));
  const row = () => root.querySelectorAll<HTMLElement>('[data-flower-message-id=following-user] tbody tr')[1];
  const targetTop = viewport.getBoundingClientRect().top + offset;
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -80, bubbles: true }));
  viewport.scrollTop += row().getBoundingClientRect().top - targetTop;
  viewport.dispatchEvent(new Event('scroll'));
  await waitFor(() => chunks.mock.calls.length > 0);
  await new Promise(resolve => setTimeout(resolve, 150));
  const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
  await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -20, preserveScroll: true });
  await new Promise(resolve => setTimeout(resolve, 150));
  const top = row().getBoundingClientRect().top;
  expect(top).toBeGreaterThan(viewport.getBoundingClientRect().top - 20);
  expect(top).toBeLessThan(viewport.getBoundingClientRect().top + 100);
  const frames: { top: number; missing: boolean; malformed: boolean }[] = []; let sampling = true;
  const tableOwner = root.querySelector('[data-flower-message-id=following-user]');
  expect(root.querySelector('[data-flower-message-id=visible-table]')).toBeNull();
  const sample = () => {
    if (!sampling) return;
    const current = row();
    const cells = current ? [...current.children].map(cell => cell.getBoundingClientRect()) : [];
    frames.push({ top: current?.getBoundingClientRect().top ?? NaN,
      missing: !current || root.querySelector('[data-flower-message-id=following-user]') !== tableOwner || !current.checkVisibility(),
      malformed: cells.length !== 3 || cells.some((cell, index) => cell.height <= 0 || index > 0 && cell.left < cells[index - 1].right - 1),
    });
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  try {
    held.resolve();
    await waitFor(() => root.textContent?.includes('The full table is available.') === true);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(frames.length).toBeGreaterThan(5);
    expect(frames.every(frame => !frame.missing && !frame.malformed)).toBe(true);
    expect(Math.max(...frames.map(frame => Math.abs(frame.top - top)))).toBeLessThanOrEqual(1);
    expect(root.querySelector('.flower-history-text-loading')).toBeNull();
    expect(root.querySelectorAll('[data-flower-message-id=visible-table] tbody tr')).toHaveLength(36);
    expect(chunks).toHaveBeenCalledTimes(chunked ? 2 : 1);
  } finally { sampling = false; held.resolve(); }
});

it.each([
  { moving: false, chunked: false, reduced: false, native: false },
  { moving: true, chunked: false, reduced: false, native: false },
  { moving: false, chunked: true, reduced: true, native: false },
  { moving: true, chunked: true, reduced: false, native: false },
  { moving: true, chunked: false, reduced: false, native: true },
  { moving: true, chunked: true, reduced: true, native: true },
])('keeps cold history continuous during live generation (%j)', async ({ moving, chunked, reduced, native }) => {
  await page.viewport(1440, 1000);
  const matchMedia = window.matchMedia.bind(window);
  const media = vi.spyOn(window, 'matchMedia').mockImplementation(query => {
    const result = matchMedia(query);
    if (query.includes('prefers-reduced-motion')) Object.defineProperty(result, 'matches', { value: reduced });
    return result;
  });
  const seed = thread({ thread_id: 'cold-history', messages: [] });
  const preview = '## Earlier report\n\nA completed report with a long results table.\n\n';
  const text = preview + '| City | Weather | Detail |\n| --- | --- | --- |\n'
    + Array.from({ length: 36 }, (_, i) => `| City ${i} | Clear | Recorded historical observation ${i} |`).join('\n')
    + '\n\nThe complete report ends here.';
  const held = deferred<void>();
  const old: FlowerRuntimeCurrentItem = { id: 'old-answer', kind: 'assistant', ordinal: 2, canonical_ordinal: 2,
    turn_id: 'old-turn', run_id: 'old-run', text: preview, body: { field: 'content', source_id: 'old-answer', bytes: text.length, preview_bytes: preview.length } };
  const items: FlowerRuntimeCurrentItem[] = [
    { id: 'old-user', kind: 'user', ordinal: 1, canonical_ordinal: 1, turn_id: 'old-turn', run_id: 'old-run', text: 'Prepare a report.' }, old,
    { id: 'ready-neighbor', kind: 'user', ordinal: 3, canonical_ordinal: 3, turn_id: 'ready-turn', run_id: 'ready-run', text: 'Readable neighbor.\n\n'.repeat(5) },
    { id: 'active-user', kind: 'user', ordinal: 4, canonical_ordinal: 4, turn_id: 'active-turn', run_id: 'active-run', text: 'Continue with the next task.' },
    ...Array.from({ length: 24 }, (_, i): FlowerRuntimeCurrentItem => ({ id: `tool-${i}`, kind: 'tool', ordinal: i + 5,
      turn_id: 'active-turn', run_id: 'active-run', activity: { item_id: `tool-${i}`, tool_id: `tool-${i}`, tool_name: 'terminal_exec',
        status: 'success', kind: 'tool', severity: 'quiet', needs_attention: false, requires_approval: false } })),
    { id: 'active-answer', kind: 'assistant', ordinal: 29, turn_id: 'active-turn', run_id: 'active-run', live: true,
      text: 'Current progress.\n\n'.repeat(32) },
  ];
  let version = 1;
  const events: FlowerLiveStreamEnvelope[] = []; let wake: (() => void) | undefined;
  const history = publishedTranscript(seed, items.filter(item => item.canonical_ordinal).map(item => publishedItem(item, item.id === old.id)), 3, {
    current: { activity: 'active', turn_id: 'active-turn', run_id: 'active-run', run_progress: { phase: 'streaming' }, items: items.filter(item => !item.canonical_ordinal) },
    turns: { 'old-turn': { run_id: 'old-run', outcome: 'completed', final_boundary_complete: true,
      started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:01:00Z', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000 } },
  });
  const chunks = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (threadID, input) => {
    await held.promise;
    return fixtureChunk(threadID, input, text, chunked ? Math.ceil(text.length / 2) : text.length);
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, listThreads: async () => [seed], loadHistoryBody: chunks, forkThread: vi.fn(),
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'cold-observer', summaries: [seed] };
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) { const event = events.shift(); if (event) yield event; else await new Promise<void>(resolve => { wake = resolve; }); } }
      finally { signal.removeEventListener('abort', abort); }
    },
  }, { focusThreadRequest: { request_id: 'open-cold', thread_id: seed.thread_id } });
  root.style.height = '880px';
  await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=active-answer]')) && !root.querySelector('[data-flower-tail-preparing=true]'));
  const viewport = root.querySelector<HTMLDivElement>('.flower-chat-transcript')!;
  await new Promise(resolve => setTimeout(resolve, 100));
  const editor = root.querySelector<HTMLTextAreaElement>('textarea')!;
  editor.focus(); editor.value = 'Preserve the next request'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
  const anchor = root.querySelector<HTMLElement>('[data-flower-message-id=active-user]')!;
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
  viewport.scrollTop = 0; viewport.dispatchEvent(new Event('scroll'));
  let expectedTop = anchor.getBoundingClientRect().top;
  let nativeMovement = false;
  const samples: { drift: number; skeleton: boolean; missing: boolean; blank: boolean; duplicate: boolean }[] = []; let sampling = true;
  const sample = () => {
    if (!sampling) return;
    const bounds = viewport.getBoundingClientRect();
    const visible = [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')].filter(node => {
      const box = node.getBoundingClientRect();
      return box.height > 0 && box.bottom > bounds.top && box.top < bounds.bottom && node.checkVisibility();
    });
    const ids = visible.map(node => node.dataset.flowerMessageId);
    samples.push({ drift: Math.max(0, expectedTop - anchor.getBoundingClientRect().top, anchor.getBoundingClientRect().top - expectedTop - (nativeMovement ? 60 : 0)),
      skeleton: Boolean(viewport.querySelector('.flower-history-text-loading')),
      missing: !anchor.isConnected || root.querySelector('[data-flower-message-id=active-user]') !== anchor,
      blank: visible.length === 0, duplicate: new Set(ids).size !== ids.length,
    });
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  try {
    await waitFor(() => chunks.mock.calls.length === 1);
    expect(root.querySelector('[data-flower-message-id=old-answer]')).toBeNull();
    expect(root.querySelector('[data-flower-prose-boundary=before]')).not.toBeNull();
    const answer = items.at(-1)!; const suffix = 'Live updates continue.\n\n';
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: history.loadHistory.mock.calls.at(-1)![1].reading_revision,
      update: { thread_id: seed.thread_id, turn_id: 'active-turn', run_id: 'active-run', base_version: version++, view_version: version,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } },
        items: [{ kind: 'append', item_id: answer.id, append: { offset_bytes: answer.text!.length, text: suffix } }] } }); wake?.();
    await new Promise(resolve => setTimeout(resolve, 100));
    if (native) {
      nativeMovement = true;
      viewport.addEventListener('wheel', () => held.resolve(), { once: true });
      const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
      await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -60, preserveScroll: true });
    } else if (moving) {
      const before = viewport.scrollTop;
      viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, bubbles: true }));
      viewport.scrollTop -= 60;
      expectedTop -= viewport.scrollTop - before;
      viewport.dispatchEvent(new Event('scroll'));
    }
    held.resolve();
    await waitFor(() => root.textContent?.includes('The complete report ends here.') === true);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(samples.length).toBeGreaterThan(5);
    expect(Math.max(...samples.map(sample => sample.drift))).toBeLessThanOrEqual(1);
    expect(samples.every(sample => !sample.skeleton && !sample.missing && !sample.blank && !sample.duplicate)).toBe(true);
    if (native) expect(anchor.getBoundingClientRect().top - expectedTop).toBeCloseTo(60, 0);
    expect(root.textContent).toContain(suffix.trim());
    const oldRow = root.querySelector<HTMLElement>('[data-flower-message-id=old-answer]')!;
    const toolbar = oldRow.querySelector<HTMLElement>('.flower-answer-actions')!;
    expect(toolbar.querySelector('time')).not.toBeNull();
    const buttons = [...toolbar.querySelectorAll('button')];
    expect(buttons).toHaveLength(4);
    expect(toolbar.querySelector('[aria-label="View original"]')).not.toBeNull();
    expect(buttons.every(button => button.isConnected && !button.disabled)).toBe(true);
    expect(oldRow.querySelectorAll('tbody tr')).toHaveLength(36);
    expect(oldRow.querySelector('[data-flower-history-body-pending]')).toBeNull();
    expect(root.querySelector('textarea')).toBe(editor);
    expect(editor.value).toBe('Preserve the next request');
    expect(document.activeElement).toBe(editor);
    expect(chunks).toHaveBeenCalledTimes(chunked ? 2 : 1);
  } finally { sampling = false; held.resolve(); media.mockRestore(); }
});
