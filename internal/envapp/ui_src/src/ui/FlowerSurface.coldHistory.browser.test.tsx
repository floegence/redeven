import '../index.css';
import './flower-feature.css';
import { commands, page } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import type { FlowerHistoryRequest, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it('keeps a newly discovered tool sequence folded when paging past a visible standalone tool', async () => {
  const seed = thread({ thread_id: 'tool-reader', messages: [] });
  const tool = (id: string, ordinal: number): FlowerRuntimeCurrentItem => ({ id, ordinal, canonical_ordinal: ordinal, kind: 'tool',
    turn_id: 'finished', run_id: 'past', activity: { item_id: id, tool_id: id, kind: 'tool', tool_name: 'terminal_exec', status: 'success',
      severity: 'quiet', needs_attention: false, requires_approval: false, presentation: { label: id, renderer: 'terminal', payload: { command: 'pwd' } } } });
  const tools = [tool('older', 1), tool('edge', 2)];
  const answer: FlowerRuntimeCurrentItem = { id: 'answer', kind: 'assistant', ordinal: 3, canonical_ordinal: 3, turn_id: 'finished', run_id: 'past', text: 'Final answer.\n\n'.repeat(80) };
  const held = deferred<void>();
  const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
    const paging = Boolean(request.anchor_id || request.item_ids);
    if (paging) await held.promise;
    const items = [...(paging ? tools : tools.slice(1)), answer];
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, view_version: 1, activity: 'idle', last_outcome: 'completed', items,
      window: { leaf_id: 'leaf', first_item_id: items[0].id, last_item_id: answer.id, has_before: !paging, has_after: false } };
    return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history,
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
    await waitFor(() => history.mock.calls.some(([, request]) => Boolean(request.anchor_id || request.item_ids)));
    expect(edge.getBoundingClientRect().bottom).toBeGreaterThan(viewport.getBoundingClientRect().top);
    expect(edge.getBoundingClientRect().top).toBeLessThan(viewport.getBoundingClientRect().bottom);
    expect(root.querySelector('.flower-tool-sequence-toggle')).toBeNull();
    held.resolve();
    const header = () => root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle');
    await waitFor(() => header()?.dataset.flowerLoadedMembers === '2');
    expect(header()!.getAttribute('aria-expanded')).toBe('false');
    expect(header()!.hasAttribute('data-flower-manual-open')).toBe(false);
    expect(edge.closest('[inert]')).not.toBeNull();
    header()!.click();
    await waitFor(() => header()?.getAttribute('aria-expanded') === 'true');
    expect(edge.closest('[inert]')).toBeNull();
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
  const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
    const paging = Boolean(request.anchor_id || request.item_ids);
    const selected = paging ? [previous, { ...answer, text: text.slice(0, 1024), body: { source_id: answer.id, field: 'content', bytes: text.length, preview_bytes: 1024 } }, following, live] : [answer, following, live];
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, view_version: 1, activity: 'active', turn_id: 'next', run_id: 'running', run_progress: { phase: 'streaming' },
      turns, items: selected, window: { leaf_id: 'leaf', first_item_id: selected[0].id, last_item_id: live.id, has_before: !paging, has_after: false } };
    return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
  });
  const held = deferred<void>();
  const body = vi.fn(async () => { await held.promise; return answer; });
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [seed], loadHistory: history, loadHistoryItem: body,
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
    await waitFor(() => Boolean(root.querySelector('[data-flower-message-id=earlier]')));
    for (let frame = 0; frame < 3; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      expect(toolbar()).toBe(original);
      expect(document.activeElement).toBe(copy);
      expect(copy.disabled).toBe(false);
      expect(Math.abs(spacing() - before)).toBeLessThanOrEqual(1);
    }
    expect(history.mock.calls.some(([, request]) => request.item_ids?.includes(answer.id))).toBe(true);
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
  const history = async (_id: string, request: FlowerHistoryRequest) => {
    const selected = cold || request.anchor_id || request.item_ids ? items : items.slice(-1);
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, last_outcome: 'completed', items: selected,
      window: { leaf_id: 'leaf', first_item_id: selected[0].id, last_item_id: 'tail', has_before: selected.length === 1, has_after: false } };
    return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
  };
  let retry = !cold;
  const body = vi.fn(async (_tid: string, id: string) => {
    await held[id as keyof typeof held].promise;
    if (retry && id === 'first') { retry = false; throw new Error('Document unavailable'); }
    return { ...items.find(item => item.id === id)!, text: complete, body: undefined };
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [seed], loadHistory: history, loadHistoryItem: body,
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
    await waitFor(() => body.mock.calls.some(([, id]) => id === 'second'));
    expect(prose('second')).toBeNull();
    held.second.resolve();
    await waitFor(() => body.mock.calls.some(([, id]) => id === 'first'));
    const second = prose('second')!, between = root.querySelector<HTMLElement>('[data-flower-message-id=between]')!;
    const distance = () => second.getBoundingClientRect().top - between.getBoundingClientRect().top;
    const before = distance();
    expect(second.textContent).toBe(complete);
    expect(prose('first')).toBeNull();
    held.first.resolve();
    if (!cold) {
      await waitFor(() => Boolean(root.querySelector('[data-flower-prose-boundary] button')));
      root.querySelector<HTMLButtonElement>('[data-flower-prose-boundary] button')!.click();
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
  const history = async (_id: string, request: FlowerHistoryRequest) => {
    const selected = request.anchor_id || request.item_ids ? items : items.slice(2);
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, view_version: 1, activity: 'idle', last_outcome: 'completed', items: selected,
      window: { first_item_id: selected[0].id, last_item_id: selected.at(-1)!.id, has_before: selected[0].id !== 'table-user', has_after: false } };
    return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
  };
  const body = vi.fn(async () => { await held.promise; return { ...old, body: undefined, text }; });
  const chunks = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (_tid, input) => {
    await held.promise;
    return { ...input, thread_id: seed.thread_id, bytes: text.length, text: text.slice(input.offset_bytes) };
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed],
    loadHistory: history, loadHistoryItem: body, ...(chunked ? { loadHistoryBody: chunks } : {}),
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
  await waitFor(() => chunked ? chunks.mock.calls.length > 0 : body.mock.calls.length > 0);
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
    if (chunked) { expect(chunks).toHaveBeenCalledOnce(); expect(body).not.toHaveBeenCalled(); }
    else expect(body).toHaveBeenCalledOnce();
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
  const history = vi.fn(async (_id: string, request: FlowerHistoryRequest) => {
    const selected = request.anchor_id || request.item_ids ? items : items.slice(3);
    const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, view_version: version, activity: 'active',
      turn_id: 'active-turn', run_id: 'active-run', run_progress: { phase: 'streaming' }, items: selected, interactions: [], queue: [],
      turns: [{ turn_id: 'old-turn', run_id: 'old-run', outcome: 'completed' as const, final_boundary_complete: true, final_item_ids: ['old-answer'],
        started_at: '2026-10-01T00:00:00Z', ended_at: '2026-10-01T00:01:00Z', elapsed_ms: 60000, waiting_ms: 0, work_duration_ms: 60000 }].filter(() => selected.some(item => item.id === 'old-answer')),
      window: { first_item_id: selected[0].id, last_item_id: selected.at(-1)!.id, has_before: selected[0].id !== 'old-user', has_after: false } };
    return { current, thread: applyFlowerRuntimeCurrentView(seed, current) };
  });
  const body = vi.fn(async () => { await held.promise; return { ...old, body: undefined, text }; });
  const chunks = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (_tid, input) => {
    const first = input.offset_bytes === preview.length;
    if (!first) await held.promise;
    const end = first ? preview.length + 200 : text.length;
    return { ...input, thread_id: seed.thread_id, bytes: text.length, text: text.slice(input.offset_bytes, end) };
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadHistory: history, loadHistoryItem: body, forkThread: vi.fn(), ...(chunked ? { loadHistoryBody: chunks } : {}),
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
    await waitFor(() => chunked ? chunks.mock.calls.length === 2 : body.mock.calls.length > 0);
    expect(root.querySelector('[data-flower-message-id=old-answer]')).toBeNull();
    expect(root.querySelector('[data-flower-prose-boundary=before]')).not.toBeNull();
    const answer = items.at(-1)!; const suffix = 'Live updates continue.\n\n';
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, reading_revision: history.mock.calls.at(-1)![1].reading_revision,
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
    expect(buttons).toHaveLength(3);
    expect(buttons.every(button => button.isConnected && !button.disabled)).toBe(true);
    expect(oldRow.querySelectorAll('tbody tr')).toHaveLength(36);
    expect(oldRow.querySelector('[data-flower-history-body-pending]')).toBeNull();
    expect(root.querySelector('textarea')).toBe(editor);
    expect(editor.value).toBe('Preserve the next request');
    expect(document.activeElement).toBe(editor);
    if (chunked) { expect(chunks).toHaveBeenCalledTimes(2); expect(body).not.toHaveBeenCalled(); }
    else expect(body).toHaveBeenCalledOnce();
  } finally { sampling = false; held.resolve(); media.mockRestore(); }
});
