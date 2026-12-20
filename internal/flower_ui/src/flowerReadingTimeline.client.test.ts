import { createComponent, createEffect, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, vi } from 'vitest';
import { DEFAULT_FLOWER_SURFACE_COPY } from './copy';
import { FlowerReadingTimeline } from './FlowerReadingTimeline';
import { FlowerReadingMessage } from './FlowerReadingMessage';
import { createFlowerReadingDocument, readingRoot, type ReadingKey, type ReadingNode, type ReadingPage } from './flowerReadingDocument';
import { createFlowerScrollTailController } from './flowerScrollTail';

it.each(['applied', 'cancelled'] as const)('settles a deferred steering row without opening details (%s)', async status => {
  const mount = document.body.appendChild(document.createElement('div'));
  const [revision, notify] = createSignal(0);
  let settled = false;
  const load = async ({ parent }: { parent: ReadingKey }): Promise<ReadingPage> => ({ thread_id: 'thread', generation: 1, leaf_id: settled ? 'retry' : 'start', parent,
    nodes: [{ key: { kind: 'item', id: 'guide' }, revision: 1, created_at: '2026-12-07T09:52:43Z', turn_id: 'turn', run_id: 'run',
      item: { kind: 'steering', text: 'continue', canonical_ordinal: 2, deferred: { steering: true, sha256: (settled ? 'b' : 'a').repeat(64) } } }] });
  const model = createFlowerReadingDocument('thread', load, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  await model.read(readingRoot, 'before');
  const details = vi.fn(async () => ({ steering: { status: settled ? status : 'pending' as const } }));
  const dispose = render(() => createComponent(FlowerReadingMessage, { threadID: 'thread', document: model, parent: readingRoot,
    get node() { revision(); return model.rows(readingRoot)[0]; }, transport: { page: (_id, request) => load(request), details, locate: async () => { throw new Error('unexpected locate'); } }, scroll, copy: DEFAULT_FLOWER_SURFACE_COPY.chat,
    render: entry => {
      const label = document.createTextNode('');
      createEffect(() => { label.data = entry().message.steering?.status ?? ''; });
      return label;
    } }), mount);
  try {
    await vi.waitFor(() => expect(mount.textContent).toBe('pending'));
    const row = mount.querySelector('[data-flower-reading-item="guide"]');
    settled = true;
    await model.refresh(true);
    await vi.waitFor(() => expect(mount.textContent).toBe(status));
    expect(mount.querySelector('[data-flower-reading-item="guide"]')).toBe(row);
    expect(mount.querySelector('button')).toBeNull();
    expect(details).toHaveBeenCalledTimes(2);
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); }
});

it('assigns historical answer actions to the last item in a complete final response', async () => {
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-07T09:52:43Z' };
  const answers: ReadingNode[] = ['answer-a', 'answer-b'].map((id, index) => ({
    key: { kind: 'item', id }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: process.created_at,
    item: { kind: 'assistant', text: `Final ${index}`, final: true, canonical_ordinal: index + 2 },
  }));
  const model = createFlowerReadingDocument('thread', async request => ({ thread_id: 'thread', generation: 1, leaf_id: 'leaf', parent: request.parent,
    nodes: request.parent.kind ? answers : [process],
    ...(!request.parent.kind ? { turns: { turn: { run_id: 'run', started_at: process.created_at, ended_at: process.created_at,
      outcome: 'completed' as const, final_boundary_complete: true, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } } } : {}),
  }), () => {});
  try {
    await model.read(readingRoot, 'before');
    await model.open(readingRoot, process.key);
    const final = model.finalResponseItems(process.key, 'turn', 'run');
    expect(final?.items.map(node => node.key.id)).toEqual(['answer-a', 'answer-b']);
    expect(final?.complete).toBe(true);
    expect(model.isLastFinalResponseItem(process.key, final!.items[0]!)).toBe(false);
    expect(model.isLastFinalResponseItem(process.key, final!.items[1]!)).toBe(true);
  } finally { model.dispose(); }
});

it.each(['following', 'reading', 'focus', 'manual'] as const)('keeps the delivered final reply visible through completion while %s', async mode => {
  const mount = document.body.appendChild(document.createElement('div'));
  const [revision, notify] = createSignal(0);
  const execution = { turn_id: 'turn', run_id: 'run' };
  const row = { key: { kind: 'process' as const, id: 'process' }, ...execution, created_at: '2026-01-01T00:00:00Z', revision: 1 };
  let finished = false;
  const model = createFlowerReadingDocument('test', async ({ parent }) => ({ thread_id: 'test', parent, generation: 1, leaf_id: finished ? 'done' : 'work', nodes: parent.kind ? [
    { key: { kind: 'item' as const, id: 'detail' }, created_at: row.created_at, revision: finished ? 2 : 1,
      item: { kind: 'assistant', canonical_ordinal: 2, text: finished ? 'Delivered final reply' : 'Progress', final: finished } }] : [row],
    turns: parent.kind ? undefined : { turn: { ...execution, started_at: row.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      ...(finished ? { ended_at: row.created_at, outcome: 'completed' as const } : {}) } } }), () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll, activeExecution: execution, copy: DEFAULT_FLOWER_SURFACE_COPY.chat,
    renderNode: (_parent, node) => {
      const button = document.createElement('button');
      createEffect(() => { button.textContent = node().item?.text ?? ''; });
      return button;
    } }), mount);
  try {
    await model.read(readingRoot, 'before');
    await vi.waitFor(() => expect(model.rows(row.key)).toHaveLength(1));
    const header = mount.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    if (mode === 'reading') scroll.stopFollowing();
    if (mode === 'focus') mount.querySelector<HTMLButtonElement>('[data-flower-reading-node] [data-flower-reading-node] button')!.focus();
    if (mode === 'manual') { header.click(); header.click(); await vi.waitFor(() => expect(model.rows(row.key)).toHaveLength(1)); }
    finished = true;
    await model.refresh(scroll.followingLatest(), execution);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(mount.textContent).toContain('Delivered final reply');
    scroll.startFollowing(); header.blur();
    await model.refresh(true);
    expect(mount.textContent).toContain('Delivered final reply');
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); }
});

it('restores a measured offscreen reply inside an open turn without rendering its body until it approaches', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const process = { key: { kind: 'process' as const, id: 'turn' }, revision: 1, created_at: '2026-11-29T00:00:00Z' };
  const reply = { ...process, key: { kind: 'item' as const, id: 'previous' } };
  const id = JSON.stringify(['item', 'previous']);
  const load = async ({ parent }: { parent: ReadingKey }) => ({ thread_id: 'test', parent, generation: 1, leaf_id: 'leaf', nodes: parent.kind ? [reply] : [process] });
  const previous = createFlowerReadingDocument('test', load, () => {});
  await previous.read(readingRoot, 'before');
  await previous.open(readingRoot, process.key);
  previous.trackRows(() => new Map([[id, 56]]));
  const model = createFlowerReadingDocument('test', load, () => {}, undefined, undefined, previous.retain());
  previous.dispose();
  const observe = new Map<Element, () => void>();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: IntersectionObserverCallback) {}
    observe(element: Element) { observe.set(element, () => this.callback([{ target: element, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver)); }
    unobserve(element: Element) { observe.delete(element); }
    disconnect() {}
  });
  const renderReply = vi.fn(() => 'Previous reply');
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision: () => 0, scroll, copy: DEFAULT_FLOWER_SURFACE_COPY.chat, renderNode: renderReply }), mount);
  try {
    expect(renderReply).not.toHaveBeenCalled();
    const slot = mount.querySelector<HTMLElement>('[data-flower-reading-node][aria-hidden="true"]')!;
    expect(slot.style.height).toBe('56px');
    observe.get(slot)!();
    expect(mount.textContent).toContain('Previous reply');
    expect(renderReply).toHaveBeenCalledTimes(1);
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); vi.unstubAllGlobals(); }
});

it('keeps historical diagnostics reachable while the process is folded', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const [revision, notify] = createSignal(0);
  const calls: ReadingKey[] = [];
  const key: ReadingKey = { kind: 'process', id: 'turn' };
  const copy = DEFAULT_FLOWER_SURFACE_COPY.chat;
  const model = createFlowerReadingDocument('test', async request => {
    calls.push(request.parent);
    return { thread_id: 'test', generation: 1, leaf_id: 'leaf', parent: request.parent,
      nodes: (request.parent.kind ? ['question', 'compression', 'command', 'reply'].map(id => ({ kind: 'item' as const, id })) : [key]).map(key => ({ key, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-11-29T00:00:00Z' })),
      turns: { turn: { run_id: 'run', started_at: '2026-11-29T00:00:00Z', ended_at: '2026-11-29T00:02:38Z', outcome: 'failed', has_failure: true, elapsed_ms: 158000, waiting_ms: 20000, work_duration_ms: 138000 } } };
  }, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const diagnose = vi.fn((turn: string, run: string) => `${turn}/${run}`);
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll, copy, renderNode: (_, node) => node().key.id, renderFailure: diagnose }), mount);
  try {
    await model.read(readingRoot, 'before');
    const button = mount.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    expect(button.textContent).toContain(copy.turnProcess.total([copy.turnProcess.minute(2), copy.turnProcess.second(38)].join(' ')));
    expect(button.title).toContain(copy.turnProcess.second(20));
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(diagnose).toHaveBeenCalledOnce();
    expect(calls).toEqual([readingRoot]);
    button.click();
    await vi.waitFor(() => expect(mount.textContent).toContain('questioncompressioncommandreply'));
    expect(mount.textContent).toContain('turn/run');
    button.click();
    expect(mount.querySelectorAll('[data-flower-turn-header]')).toHaveLength(1);
    expect(mount.textContent).toContain('turn/run');
    expect(mount.textContent).not.toMatch(/question|compression|command|reply/);
    expect(calls).toEqual([readingRoot, key]);
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); }
});

it('retains the exact mounted text range when an older sibling page arrives', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const [revision, notify] = createSignal(0);
  const model = createFlowerReadingDocument('test', async request => {
    const key: ReadingKey = { kind: 'item', id: request.cursor ? 'earlier' : 'visible' };
    return { thread_id: 'test', leaf_id: 'leaf', generation: 1, parent: readingRoot, nodes: [{key, revision: 1, created_at: '2026-11-28T00:00:00Z'}],
      next: request.cursor ? undefined : {thread_id: 'test', generation: 1, parent: readingRoot, anchor: key, scope: 'reader'} };
  }, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll, copy: DEFAULT_FLOWER_SURFACE_COPY.chat,
    renderNode: (_parent, row) => { const paragraph = document.createElement('p'); paragraph.textContent = row().key.id; return paragraph; } }), mount);
  try {
    await model.read(readingRoot, 'before');
    const text = mount.querySelector('p')!.firstChild!;
    const range = document.createRange(); range.selectNodeContents(text);
    await model.read(readingRoot, 'before');
    expect(mount.querySelectorAll('p')).toHaveLength(2);
    expect(mount.querySelectorAll('p')[1].firstChild).toBe(text);
    expect(range.toString()).toBe('visible');
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); }
});

it('never opens historical processes from an absent outcome, including a previous run of the current turn', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const [revision, notify] = createSignal(0);
  const rows = ['previous', 'current'].map(run => ({ key: { kind: 'process' as const, id: run }, run_id: run, turn_id: 'turn', created_at: '2026-11-28T00:00:00Z', revision: 1 }));
  const reply: ReadingNode = { ...rows[0], key: { kind: 'item', id: 'previous-reply' }, item: { kind: 'assistant', canonical_ordinal: 1, text: 'Progress' } };
  const call: ReadingNode = { ...rows[0], key: { kind: 'item', id: 'previous-call' }, tool: { name: 'file_read', status: 'success' } };
  const calls: ReadingKey[] = [];
  const model = createFlowerReadingDocument('test', async request => {
    calls.push(request.parent);
    return { thread_id: 'test', generation: 1, leaf_id: 'leaf', parent: request.parent, nodes: request.parent.kind ? [reply, call] : rows,
      turns: request.parent.kind ? undefined : { turn: { run_id: 'previous' } } } as ReadingPage;
  }, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const [active, setActive] = createSignal<{ turn_id: string; run_id: string }>();
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll, get activeExecution() { return active(); }, copy: DEFAULT_FLOWER_SURFACE_COPY.chat, renderNode: () => null }), mount);
  try {
    await model.read(readingRoot, 'before');
    expect(calls).toEqual([readingRoot]);
    expect(mount.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(2);
    setActive({ turn_id: 'turn', run_id: 'current' });
    await Promise.resolve();
    expect(calls).toEqual([readingRoot]);
    setActive({ turn_id: 'turn', run_id: 'previous' });
    await vi.waitFor(() => expect(calls).toEqual([readingRoot, rows[0].key]));
    const opened = await vi.waitFor(() => {
      const button = mount.querySelector<HTMLButtonElement>('button[aria-expanded="true"]');
      expect(button).toBeTruthy();
      return button!;
    });
    opened.click();
    setActive({ turn_id: 'turn', run_id: 'previous' });
    await Promise.resolve();
    expect(mount.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(2);
    expect(calls).toHaveLength(2);
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); }
});

it.each([false, true])('fills a short page or waits for upward intent when a full tail is already visible (%s)', async fullTail => {
  const mount = document.body.appendChild(document.createElement('div'));
  Object.defineProperties(mount, { scrollHeight: { value: fullTail ? 3500 : 460 }, clientHeight: { value: 500 } });
  const root = mount.appendChild(document.createElement('div'));
  const rect = { top: 0, bottom: 500, height: 500, left: 0, right: 800, width: 800, x: 0, y: 0, toJSON: () => ({}) };
  const geometry = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: IntersectionObserverCallback) {}
    observe(target: Element) { this.callback([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
    unobserve() {}
    disconnect() {}
  });
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const calls: ReadingKey[] = [];
  const [revision, notify] = createSignal(0);
  const model = createFlowerReadingDocument('test', async request => {
    calls.push(request.parent);
    const key = { kind: 'process' as const, id: `process-${4 - calls.length}` };
    return { thread_id: 'test', leaf_id: 'leaf', generation: 1, parent: readingRoot, nodes: [{ key, revision: 1, created_at: '2026-11-28T00:00:00Z' }],
      next: calls.length < 3 ? { thread_id: 'test', generation: 1, parent: readingRoot, anchor: key, scope: 'reader' } : undefined };
  }, () => notify(value => value + 1));
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll: { ...scroll, viewport: () => mount }, copy: DEFAULT_FLOWER_SURFACE_COPY.chat, renderNode: () => null }), root);
  try {
    await model.read(readingRoot, 'before');
    if (fullTail) {
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(calls).toEqual([readingRoot]);
      scroll.stopFollowing();
    }
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls).toEqual([readingRoot, readingRoot, readingRoot]);
    expect(root.querySelectorAll('[aria-expanded="false"]')).toHaveLength(3);
  } finally { dispose(); model.dispose(); scroll.dispose(); geometry.mockRestore(); vi.unstubAllGlobals(); mount.remove(); }
});

it('keeps the mounted button and its focus when a closed group receives a late response', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const rootRows: ReadingNode[] = Array.from({length: 24}, (_, index) => ({ key: { kind: 'process', id: `process-${index}` }, revision: 1, created_at: '2026-11-28T00:00:00Z', turn_id: `turn-${index}`, tool_count: 5000 }));
  const pages: ReadingKey[] = [];
  const [revision, notify] = createSignal(0);
  const makePage = (parent: ReadingKey, nodes: readonly ReadingNode[]): ReadingPage => ({ thread_id: 'test', leaf_id: 'leaf', generation: 1, parent, nodes });
  let deliver!: (page: ReadingPage) => void;
  const model = createFlowerReadingDocument('test', async request => {
    pages.push(request.parent);
    return !request.parent.kind ? makePage(request.parent, rootRows) : new Promise(done => { deliver = done; });
  }, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll, copy: DEFAULT_FLOWER_SURFACE_COPY.chat, renderNode: (_parent, row) => row().key.id }), mount);
  try {
    await model.read(readingRoot, 'before');
    const buttons = mount.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]');
    expect(buttons.length).toBe(24); expect(pages).toEqual([readingRoot]);
    const button = buttons[7]; button.focus(); button.click();
    await Promise.resolve(); expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(pages).toEqual([readingRoot, rootRows[7].key]);
    button.click();
    deliver(makePage(rootRows[7].key, [{ key: { kind: 'item', id: 'late-child' }, revision: 1, created_at: rootRows[7].created_at }]));
    await Promise.resolve(); await Promise.resolve();
    expect(mount.textContent).not.toContain('late-child');
    expect(button.getAttribute('aria-expanded')).toBe('false'); expect(document.activeElement).toBe(button);
    expect(mount.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(24);
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); }
});

it('keeps automatic noops in the reading document without rendering rows on reopen', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const [revision, notify] = createSignal(0);
  const nodes: ReadingNode[] = ['legacy', 'auto', 'manual', 'done'].map(id => ({
    key: { kind: 'compaction', id }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-17T00:00:00Z',
    compaction: { phase: 'complete', status: id === 'done' ? 'compacted' : 'noop',
      trigger: id === 'manual' ? 'manual' : id === 'legacy' ? undefined : 'pre_request' },
  }));
  const model = createFlowerReadingDocument('test', async ({ parent }) => ({ thread_id: 'test', generation: 1, leaf_id: 'leaf', parent, nodes }), () => notify(n => n + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const shown: string[] = [];
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll, copy: DEFAULT_FLOWER_SURFACE_COPY.chat,
    renderNode: (_, node) => { shown.push(node().key.id); return node().key.id; } }), mount);
  try {
    await model.read(readingRoot, 'before');
    expect(model.rows(readingRoot)).toHaveLength(4);
    expect(shown).toEqual(['manual', 'done']);
  } finally { dispose(); mount.remove(); }
});
