import { batch, createComputed, createMemo, createRoot, createSignal } from 'solid-js';
import { createThreadCacheSignals } from './threadCache';
import { createStore } from 'solid-js/store';
import { expect, it, vi } from 'vitest';
import { createFlowerHistoryGapSubscriptions, createFlowerTurnEndSubscriptions, createFlowerKeyedSubscriptions, createFlowerMembershipSubscriptions, createFlowerEntrySubscriptions, createFlowerProcessSubscriptions, createFlowerFinalAnswerActionSubscriptions, createFlowerValueSubscription } from './flowerPresentationSubscriptions';
import { projectFlowerTurnProcess } from './flowerTurnPresentation';
import type { FlowerRuntimeTurn, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';

it('reads the committed selection inside a batch without notifying selection readers on unrelated cache writes', () => createRoot(dispose => {
  try {
    const state = createThreadCacheSignals();
    const observed: string[] = [];
    createComputed(() => { observed.push(state.selectedThreadID()); });
    batch(() => {
      state.setThreadCache(cache => cache.select('first'));
      expect(state.selectedThreadID()).toBe('first');
      state.setThreadCache(cache => cache.select('second'));
      expect(state.selectedThreadID()).toBe('second');
      expect(state.selectedThread()).toBeNull();
    });
    state.setThreadCache(cache => cache.invalidateRuntimeVersions());
    expect(observed).toEqual(['', 'second']);
  } finally { dispose(); }
}));

it('publishes thread replacement while preserving local field updates and document ownership', () => createRoot(dispose => {
  try {
    const [first, setFirst] = createStore({ thread_id: 'first', status: 'running' } as { -readonly [K in keyof FlowerThreadSnapshot]: FlowerThreadSnapshot[K] });
    const [document, setDocument] = createSignal({ thread: first, rows: 1 });
    const thread = createFlowerValueSubscription(() => document().thread);
    let identityChanges = 0, statusChanges = 0;
    createComputed(() => { thread(); identityChanges++; });
    createComputed(() => { void thread().status; statusChanges++; });
    for (let rows = 2; rows <= 600; rows++) setDocument({ thread: first, rows });
    expect(identityChanges).toBe(1); expect(statusChanges).toBe(1);
    setFirst('status', 'success');
    expect(identityChanges).toBe(1); expect(statusChanges).toBe(2);
    const second = { ...first, thread_id: 'second' };
    setDocument({ thread: second, rows: 1 });
    expect(thread()).toBe(second); expect(identityChanges).toBe(2); expect(statusChanges).toBe(3);
  } finally { dispose(); }
}));

it('does not rescan absent row facts when an empty keyed projection stays empty', () => createRoot(dispose => {
  try {
    const [source, setSource] = createSignal<ReadonlyMap<string, boolean>>(new Map());
    const subscribe = createFlowerKeyedSubscriptions(source);
    const readers = Array.from({ length: 600 }, (_, i) => subscribe('row-' + i));
    const empty = new Map<string, boolean>();
    const get = vi.spyOn(empty, 'get');
    setSource(empty);
    expect(get).not.toHaveBeenCalled();
    setSource(new Map([['row-300', true]]));
    expect(readers[300]()).toBe(true);
    const unchanged = new Map([['row-300', true]]);
    const unchangedGet = vi.spyOn(unchanged, 'get');
    setSource(unchanged);
    expect(unchangedGet).not.toHaveBeenCalled();
    expect(readers[300]()).toBe(true);
    unchangedGet.mockRestore();
    setSource(new Map());
    expect(readers[300]()).toBeUndefined();
    get.mockRestore();
  } finally { dispose(); }
}));

it('publishes changed rows without invalidating retained row dependency graphs', () => createRoot(dispose => {
  try {
    const row = (key: string): FlowerTimelineEntry => ({ type: 'message', key, blocks: [],
      message: { id: key, role: 'assistant', content: key, status: 'complete', created_at_ms: 1 } });
    const historical = row('history'), active = row('active');
    const [entries, setEntries] = createSignal<readonly FlowerTimelineEntry[]>([historical, active]);
    const subscribe = createFlowerEntrySubscriptions(entries);
    const history = subscribe('history'), tail = subscribe('active');
    let historyRuns = 0, tailRuns = 0;
    const historyContent = createMemo(() => { historyRuns++; return history()?.key; });
    const tailContent = createMemo(() => { tailRuns++; return tail()?.key; });
    createComputed(historyContent); createComputed(tailContent);
    for (let index = 0; index < 100; index++) setEntries([historical, row('active')]);
    expect(history()).toBe(historical);
    expect({ historyRuns, tailRuns }).toEqual({ historyRuns: 1, tailRuns: 101 });
    setEntries([row('prepended'), historical, entries()[1]]);
    expect(historyRuns).toBe(1);
    setEntries([]);
    expect(history()).toBe(historical);
    expect(tail()?.key).toBe('active');
  } finally { dispose(); }
}));

it('notifies only changed process roles while a long active turn grows', () => createRoot(dispose => {
  try {
    const row = (key: string): FlowerTimelineEntry => ({ type: 'message', key, blocks: [],
      message: { id: key, turn_id: 'turn', run_id: 'run', role: 'assistant', content: key, status: 'complete', created_at_ms: 1 } });
    const rows = Array.from({ length: 600 }, (_, i) => row('row-' + i));
    const turn: FlowerRuntimeTurn = { turn_id: 'turn', run_id: 'run', started_at: '2026-10-28T00:00:00Z', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      intermediate_item_ids: rows.map(row => row.key), final_item_ids: [], final_boundary_complete: false };
    const [projection, setProjection] = createSignal(projectFlowerTurnProcess(rows, [turn], ['turn']));
    const subscribe = createFlowerProcessSubscriptions(projection);
    const retained = subscribe('row-300');
    let runs = 0;
    createComputed(() => { retained(); runs++; });
    const next = row('next');
    setProjection(projectFlowerTurnProcess([...rows, next], [{ ...turn, intermediate_item_ids: [...turn.intermediate_item_ids!, next.key] }], ['turn'], projection()));
    expect(runs).toBe(1);
    expect(retained()?.process).toBe(true);
    setProjection(projectFlowerTurnProcess([...rows, next], [{ ...turn, intermediate_item_ids: [], final_item_ids: [next.key], final_boundary_complete: true,
      outcome: 'completed', ended_at: '2026-10-28T00:00:01Z', elapsed_ms: 1000, work_duration_ms: 1000 }], [], projection()));
    expect(runs).toBe(2);
    expect(retained()).toMatchObject({ process: false, historical: true });
  } finally { dispose(); }
}));

it('projects process roles only for subscribed keys on admission and replacement', () => createRoot(dispose => {
  try {
    const rows: FlowerTimelineEntry[] = Array.from({ length: 600 }, (_, index) => ({ type: 'message', key: `part-${index}`, blocks: [],
      message: { id: `part-${index}`, role: 'assistant', turn_id: 'turn', content: 'Answer', status: 'complete', created_at_ms: 1 } }));
    const original = projectFlowerTurnProcess(rows);
    const group = original.groups.get('turn')!;
    const visited = vi.spyOn(group.processMembers, 'has');
    const [projection, setProjection] = createSignal(original);
    const subscribe = createFlowerProcessSubscriptions(projection);
    const active = subscribe('part-300');
    expect(active()?.turnID).toBe('turn');
    expect(visited.mock.calls.flat()).toEqual(['part-300']);
    const replacement = { ...group, processMembers: new Set(['part-300']) };
    const changed = vi.spyOn(replacement.processMembers, 'has');
    setProjection({ groups: new Map([['turn', replacement]]), rows: new Map(rows.map(row => [row.key, replacement])) });
    expect(active()?.process).toBe(true);
    expect(changed.mock.calls.flat()).toEqual(['part-300']);
    expect(subscribe('part-22')()?.process).toBe(false);
    setProjection({ groups: new Map(), rows: new Map() });
    expect(active()).toBeUndefined();
  } finally { dispose(); }
}));

it('does not reindex retained process subscriptions when one row arrives', () => createRoot(dispose => {
  try {
    const row = (key: string, turnID: string): FlowerTimelineEntry => ({ type: 'message', key, blocks: [],
      message: { id: key, turn_id: turnID, role: 'assistant', content: key, status: 'complete', created_at_ms: 1 } });
    const rows = Array.from({ length: 600 }, (_, index) => row(`history-${index}`, 'prior'));
    const first = projectFlowerTurnProcess(rows);
    const [projection, publish] = createSignal(first);
    const subscribe = createFlowerProcessSubscriptions(projection);
    const readers = rows.map(entry => subscribe(entry.key));
    const added = subscribe('tail');
    const next = projectFlowerTurnProcess([...rows, row('tail', 'live')], [], [], first);
    const writes = vi.spyOn(Map.prototype, 'set');
    try {
      publish(next);
      expect(writes.mock.calls.filter(([key]) => typeof key === 'string' && key.startsWith('history-')).length).toBe(0);
    } finally { writes.mockRestore(); }
    expect(added()?.turnID).toBe('live');
    expect(readers.every(read => read()?.turnID === 'prior')).toBe(true);
    publish(projectFlowerTurnProcess([row(rows[0].key, 'replacement')], [], [], next));
    expect(readers[0]()?.turnID).toBe('replacement');
    expect(readers[1]()).toBeUndefined();
    expect(added()).toBeUndefined();
  } finally { dispose(); }
}));

it('tracks final answer ownership across run changes and explicit clearing', () => createRoot(dispose => {
  try {
    const turn: FlowerRuntimeTurn = { turn_id: 'turn', run_id: 'run', started_at: '2026-10-28T00:00:00Z', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false };
    const [thread, setThread] = createSignal({ thread_id: 'thread', turns: [turn] } as Pick<FlowerThreadSnapshot, 'thread_id' | 'turns'>);
    const subscribe = createFlowerFinalAnswerActionSubscriptions(thread);
    const first = subscribe('thread', 'turn', 'run', 'answer');
    const earlier = subscribe('thread', 'turn', 'run', 'earlier');
    const report = createFlowerFinalAnswerActionSubscriptions(thread, 'first')('thread', 'turn', 'run', 'earlier');
    const next = subscribe('thread', 'turn', 'next', 'answer');
    expect(first()).toBeUndefined();
    setThread({ ...thread(), turns: [{ ...turn, final_boundary_complete: true, final_item_ids: ['earlier', 'answer'] }] });
    expect(first()).toBe(true); expect(next()).toBeUndefined();
    expect(earlier()).toBeUndefined();
    expect(report()).toBe(true);
    setThread({ ...thread(), turns: [{ ...turn, run_id: 'next', final_boundary_complete: true, final_item_ids: ['answer'] }] });
    expect(first()).toBeUndefined(); expect(next()).toBe(true);
    expect(report()).toBeUndefined();
    setThread({ ...thread(), turns: [] });
    expect(next()).toBeUndefined();
  } finally { dispose(); }
}));

it('keeps mounted section and membership subscribers local and releases departed owners', () => createRoot(dispose => {
  try {
    const [source, setSource] = createSignal<ReadonlyMap<string, string>>(new Map([['history', 'same'], ['tail', 'first']]));
    const subscribe = createFlowerKeyedSubscriptions(source);
    let runs = 0; let disposedRuns = 0;
    const retained = subscribe('history');
    createComputed(() => { retained(); runs++; });
    const unmount = createRoot(unmount => { const read = subscribe('tail'); createComputed(() => { read(); disposedRuns++; }); return unmount; });
    unmount();
    for (let i = 0; i < 100; i++) setSource(new Map([['history', 'same'], ['tail', String(i)]]));
    expect(runs).toBe(1); expect(disposedRuns).toBe(1);
    expect(subscribe('tail')()).toBe('99');
    const [keys, setKeys] = createSignal<ReadonlySet<string>>(new Set(['history']));
    const member = createFlowerMembershipSubscriptions(keys)('history');
    let membershipRuns = 0; createComputed(() => { member(); membershipRuns++; });
    for (let i = 0; i < 100; i++) setKeys(new Set(['history', String(i)]));
    expect(membershipRuns).toBe(1);
    setKeys(new Set<string>()); expect(member()).toBeUndefined(); expect(membershipRuns).toBe(2);
  } finally { dispose(); }
}));

it('keeps historical answer time subscribers stable while active turn facts change', () => createRoot(dispose => {
  try {
    const history: FlowerRuntimeTurn = { turn_id: 'history', run_id: 'run', started_at: '2026-10-28T00:00:00Z', ended_at: '2026-10-28T00:00:01Z',
      elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000, final_item_ids: ['answer'], final_boundary_complete: true };
    const [thread, setThread] = createSignal({ thread_id: 'thread', turns: [history] });
    const end = createFlowerTurnEndSubscriptions(thread)('thread', 'history');
    let runs = 0; createComputed(() => { end(); runs++; });
    for (let i = 0; i < 100; i++) setThread({ thread_id: 'thread', turns: [history, { ...history, turn_id: 'active', elapsed_ms: i }] });
    expect(runs).toBe(1); expect(end()).toBe(history.ended_at);
    setThread({ thread_id: 'thread', turns: [{ ...history, ended_at: '2026-10-28T00:00:02Z' }] });
    expect(runs).toBe(2); expect(end()).toBe('2026-10-28T00:00:02Z');
  } finally { dispose(); }
}));

it('keeps gap subscriptions local across 600 retained rows and streaming updates', () => createRoot(dispose => {
  try {
    const row = (id: string): FlowerTimelineEntry => ({ type: 'message', key: id, blocks: [],
      message: { id, role: 'assistant', content: id, status: 'complete', created_at_ms: 1 } });
    const rows = Array.from({ length: 600 }, (_, i) => row(String(i)));
    const [entries, setEntries] = createSignal<readonly FlowerTimelineEntry[]>(rows);
    const gap = { beforeID: '10', afterID: '11', first: 11, last: 40, height: 44, folded: true };
    const [gaps, setGaps] = createSignal([gap]);
    const index = createFlowerHistoryGapSubscriptions(entries, gaps);
    const counts = Array.from({ length: 600 }, () => 0);
    rows.forEach((entry, i) => { const read = index.subscribe(entry.key); createComputed(() => { read(); counts[i]++; }); });
    for (let i = 0; i < 100; i++) setEntries([...rows, row('tail-' + i)]);
    expect(counts.every(count => count === 1)).toBe(true);
    expect([...index.breaks()]).toEqual(['11']);
    setGaps([{ ...gap, height: 60 }]);
    expect(counts[11]).toBe(2);
    expect(counts.filter(count => count > 1)).toHaveLength(1);
    setEntries([]);
    expect(index.subscribe('11')()).toBeUndefined();
  } finally { dispose(); }
}));
