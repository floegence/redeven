import '../index.css';
import './flower-feature.css';
import { commands, page, userEvent } from 'vitest/browser';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { createEffect, onCleanup, createSignal, type ComponentProps } from 'solid-js';
import { render } from 'solid-js/web';
import { ParentEventRow as ControlledParentEventRow, createParentEventReading } from '../../../../flower_ui/src/parentEvents';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import type { FlowerLiveStreamEnvelope, FlowerParentEvent, FlowerParentEventPage, FlowerRuntimeCurrentItem } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { activityItem, activityTimeline, adapter, liveBootstrap, openThreadStatus, renderSurfaceWithAdapterProps as mountSurface, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { SUPPORTED_LOCALES } from './i18n/localeMeta';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import type { EnvAppTranslationKey } from './i18n';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const touchCommands = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };

// The product shell constrains the transcript's flex height. Match that
// contract so reading-space compensation cannot grow an auto-height host.
function renderSurfaceWithAdapterProps(...args: Parameters<typeof mountSurface>) {
  const surface = mountSurface(...args);
  surface.style.height = '800px';
  return surface;
}

beforeEach(() => {
  const layoutErrors: string[] = [];
  const recordLayoutError = (event: ErrorEvent) => { if (event.message.includes('ResizeObserver')) layoutErrors.push(event.message); };
  window.addEventListener('error', recordLayoutError);
  onTestFinished(() => { window.removeEventListener('error', recordLayoutError); expect(layoutErrors).toEqual([]); });
});

function ParentEventRow(props: Omit<ComponentProps<typeof ControlledParentEventRow>, 'expanded' | 'onExpandedChange'>) {
  const [expanded, setExpanded] = createSignal(false);
  return <ControlledParentEventRow {...props} expanded={expanded()} onExpandedChange={setExpanded} />;
}

const copy = DEFAULT_FLOWER_SURFACE_COPY.subagents!;
const event = (id: string, kind: FlowerParentEvent['kind'] = 'report'): FlowerParentEvent => ({ id, parent_thread_id: 'parent', source_thread_id: 'child', source_turn_id: 'turn-child', source_run_id: 'run-child', source_entry_id: 'entry-' + id, kind, received_at: '2026-10-16T00:00:00Z', admitted: false });

it('keeps empty receipt coverage stable through live source updates', () => {
  const host = document.createElement('div'); document.body.append(host);
  const [source, setSource] = createSignal<FlowerParentEventPage>({ thread_id: 'parent', leaf_id: 'leaf-0', events: [] });
  let coverageRuns = 0; let eventRuns = 0;
  const dispose = render(() => {
    const reading = createParentEventReading({ threadID: 'parent', get page() { return source(); } });
    createEffect(() => { reading.missingIntervals(); coverageRuns++; });
    createEffect(() => { reading.events(); eventRuns++; });
    return null;
  }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  for (let index = 1; index <= 100; index++) setSource({ ...source(), leaf_id: 'leaf-' + index });
  expect({ coverageRuns, eventRuns }).toEqual({ coverageRuns: 1, eventRuns: 1 });
});

it('reads transcript positions only while the canonical source has receipts', () => {
  const host = document.createElement('div'); document.body.append(host);
  const empty = { thread_id: 'parent', leaf_id: 'leaf-0', events: [] };
  const [source, setSource] = createSignal<FlowerParentEventPage>(empty);
  const [first, setFirst] = createSignal(1);
  const interval = vi.fn(() => ({ first: first(), last: 1000, hasAfter: false }));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => {
    reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, get interval() { return interval(); } });
    return null;
  }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  for (let index = 1; index <= 100; index++) setFirst(index);
  expect(interval).not.toHaveBeenCalled();
  const early = { ...event('early'), canonical_ordinal: 25 }, late = { ...event('late'), canonical_ordinal: 125 };
  setSource({ ...empty, leaf_id: 'leaf-1', first_event_id: early.id, last_event_id: late.id, events: [early, late] });
  expect(reading.events().map(value => value.id)).toEqual([late.id]);
  expect(interval).toHaveBeenCalled();
  setSource({ ...empty, leaf_id: 'leaf-2' });
  expect(reading.events()).toEqual([]);
  interval.mockClear(); setFirst(250);
  expect(interval).not.toHaveBeenCalled();
});

it('aligns receipt reads to the displayed canonical interval instead of the default first page', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const all = Array.from({ length: 1000 }, (_, index) => ({ ...event('position-' + index, 'completed'), canonical_ordinal: index * 10 + 5 }));
  const pageOf = (events: FlowerParentEvent[]): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: 'receipt-leaf',
    first_event_id: all[0].id, last_event_id: all.at(-1)!.id, events });
  const [interval, setInterval] = createSignal({ first: 9800, last: 10000, hasAfter: false });
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string; after_ordinal?: number; before_ordinal?: number; limit?: number }) =>
    pageOf(all.filter(value => value.canonical_ordinal > (query.after_ordinal ?? 0)
      && (!query.before_ordinal || value.canonical_ordinal < query.before_ordinal)).slice(-(query.limit ?? 50))));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: pageOf(all.slice(0, 100)), read,
    get interval() { return interval(); } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  expect(reading.events().some(value => value.canonical_ordinal! < 9800)).toBe(false);
  await waitFor(() => reading.events().at(-1)?.id === 'position-999');
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0][1]).toMatchObject({ leaf_id: 'receipt-leaf', latest: true, limit: 50 });
  expect(reading.events()).toHaveLength(20);
  expect(reading.missingIntervals()).toEqual([{ after: -Infinity, before: 9800 }]);
  setInterval({ first: 4000, last: 4100, hasAfter: true });
  await waitFor(() => reading.events().length === 10 && reading.events()[0].id === 'position-400');
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[1][1]).toMatchObject({ after_ordinal: 3999, before_ordinal: 4101 });
  expect(reading.events().every(value => value.canonical_ordinal! >= 4000 && value.canonical_ordinal! <= 4100)).toBe(true);
  expect(reading.missingIntervals()).toEqual([{ after: -Infinity, before: 3999 }, { after: 4101, before: Infinity }]);
});

it('uses the complete baseline for the same tail and reads again after reconnect', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const events = [1, 12, 14].map(ordinal => ({ ...event(`receipt-${ordinal}`, 'completed'), canonical_ordinal: ordinal }));
  const baseline = { thread_id: 'parent', leaf_id: 'leaf', first_event_id: events[0].id, last_event_id: events.at(-1)!.id, events };
  const read = vi.fn(async (_thread: string, query: { latest?: boolean; after_ordinal?: number; before_ordinal?: number }) => ({ ...baseline,
    events: events.filter(value => value.canonical_ordinal > (query.after_ordinal ?? 0) && value.canonical_ordinal < (query.before_ordinal ?? Infinity)) }));
  const [epoch, setEpoch] = createSignal(1);
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: baseline, read,
    get connectionEpoch() { return epoch(); }, interval: { first: 10, last: 20, hasAfter: false, leafID: 'leaf' } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => reading.initialReady() && reading.events().length === 2);
  expect(reading.events().map(item => item.id)).toEqual(['receipt-12', 'receipt-14']);
  expect(read).not.toHaveBeenCalled();
  setEpoch(2);
  await waitFor(() => read.mock.calls.some(([, query]) => query.latest) && reading.initialReady());
  expect(read.mock.calls.filter(([, query]) => query.latest)).toHaveLength(1);
  expect(reading.events().map(item => item.id)).toEqual(['receipt-12', 'receipt-14']);
});

it.each(['different leaf', 'incomplete page', 'finite interval', 'disjoint spans'])('reads bounded receipt alignment for %s', async reason => {
  const host = document.createElement('div'); document.body.append(host);
  const events = [2, 4, 6].map(ordinal => ({ ...event(`receipt-${ordinal}`, 'completed'), canonical_ordinal: ordinal }));
  const complete = { thread_id: 'parent', leaf_id: 'leaf', first_event_id: events[0].id, last_event_id: events.at(-1)!.id, events };
  const page = reason === 'incomplete page' ? { ...complete, events: events.slice(0, 1), next_after_event_id: events[0].id } : complete;
  const read = vi.fn(async (_thread: string, query: { after_ordinal?: number; before_ordinal?: number }) => ({ ...complete,
    events: events.filter(value => value.canonical_ordinal > (query.after_ordinal ?? 0) && value.canonical_ordinal < (query.before_ordinal ?? Infinity)) }));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page, read,
    interval: { first: 1, last: 6, hasAfter: reason === 'finite interval', leafID: reason === 'different leaf' ? 'new-leaf' : 'leaf',
      spans: reason === 'disjoint spans' ? [{ first: 1, last: 2 }, { first: 6, last: 6 }] : undefined } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => read.mock.calls.length > 0 && reading.initialReady());
  expect(reading.events().map(item => item.canonical_ordinal)).toEqual(reason === 'disjoint spans' ? [2, 6] : [2, 4, 6]);
  expect(read).toHaveBeenCalledTimes(reason === 'disjoint spans' ? 2 : 1);
});

it('completes dense receipts only inside an explicitly expanded finite group', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const all = Array.from({ length: 350 }, (_, index) => ({ ...event('dense-' + index, 'completed'), canonical_ordinal: index + 1 }));
  const pageOf = (events: FlowerParentEvent[]): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: 'leaf', first_event_id: all[0].id, last_event_id: all.at(-1)!.id, events });
  const read = vi.fn(async (_thread: string, query: { action: string; after_ordinal?: number; before_ordinal?: number; limit?: number }) => {
    expect(query.action).toBe('list');
    return pageOf(all.filter(value => value.canonical_ordinal > (query.after_ordinal ?? 0) && value.canonical_ordinal < (query.before_ordinal ?? Infinity)).slice(-(query.limit ?? 50)));
  });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: pageOf(all.slice(-50)), read, interval: { first: 1, last: 350, hasAfter: false } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => reading.initialReady());
  const baseline = read.mock.calls.length;
  reading.complete('group', { first: 1, last: 350 });
  await waitFor(() => reading.events().length === 350);
  expect(read.mock.calls.length - baseline).toBeLessThanOrEqual(7);
  expect(reading.missingIntervals().some(gap => gap.after < 350 && gap.before > 1)).toBe(false);
  const calls = read.mock.calls.length;
  reading.complete('group');
  await new Promise(resolve => setTimeout(resolve, 80));
  expect(read).toHaveBeenCalledTimes(calls);
});

it('does not redownload settled dense receipt history when its source advances', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const all = Array.from({ length: 1000 }, (_, index) => ({ ...event('settled-' + index, 'completed'), admitted: true, canonical_ordinal: index + 1 }));
  const pageOf = (leaf: string, events: FlowerParentEvent[]): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: leaf,
    first_event_id: all[0].id, last_event_id: all.at(-1)!.id, events });
  const [source, setSource] = createSignal(pageOf('leaf-1', all.slice(-50)));
  let transmitted = 0;
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string; after_ordinal?: number; before_ordinal?: number; limit?: number }) => {
    const values = all.filter(value => value.canonical_ordinal > (query.after_ordinal ?? 0)
      && value.canonical_ordinal < (query.before_ordinal ?? Infinity)).slice(-(query.limit ?? 50));
    transmitted += values.length;
    return pageOf(query.leaf_id!, values);
  });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read,
    interval: { first: 1, last: 1000, hasAfter: false } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => reading.initialReady());
  reading.complete('group', { first: 1, last: 1000 });
  await waitFor(() => reading.events().length === 1000);
  const baseline = read.mock.calls.length, bytes = transmitted;
  setSource(pageOf('leaf-2', all.slice(0, 100)));
  await new Promise(resolve => setTimeout(resolve, 150));
  expect(reading.events()).toHaveLength(1000);
  expect(read.mock.calls.length - baseline).toBeLessThanOrEqual(1);
  expect(transmitted - bytes).toBeLessThanOrEqual(1);
  expect(reading.missingIntervals().some(gap => gap.after < 1000 && gap.before > 1)).toBe(false);
});

it('revalidates settled receipts after the canonical owner rejects their old path', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const first = { ...event('common', 'completed'), admitted: true, canonical_ordinal: 1 };
  const old = { ...event('old-settled', 'completed'), admitted: true, canonical_ordinal: 5 };
  const replacement = { ...old, id: 'new-settled' };
  const last = { ...event('tail', 'completed'), admitted: true, canonical_ordinal: 10 };
  const pageOf = (leaf: string, events: FlowerParentEvent[]): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: leaf,
    first_event_id: first.id, last_event_id: last.id, events });
  const [source, setSource] = createSignal(pageOf('old-path', [first, old, last]));
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string }) => {
    if (query.leaf_id === 'old-path') throw Object.assign(new Error('Removed path'), { code: 'history_source_changed' });
    return pageOf('new-path', [first, replacement, last]);
  });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  setSource(pageOf('new-path', [first]));
  await waitFor(() => reading.events().some(value => value.id === replacement.id));
  expect(reading.events().map(value => value.id)).toEqual([first.id, replacement.id, last.id]);
  expect(read.mock.calls.map(([, query]) => query.leaf_id)).toEqual(['old-path', 'new-path']);
});

it('does not fetch report bodies while every report is collapsed', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const events = { thread_id: 'parent', events: [event('report')], first_event_id: 'report', last_event_id: 'report' };
  const read = vi.fn(async () => ({ ...events, events: [{ ...event('report'), message: 'Deferred report' }] }));
  const dispose = render(() => { createParentEventReading({ threadID: 'parent', page: events, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(read).not.toHaveBeenCalled();
});

it('preserves receipt projection identity when unrelated cache metadata changes', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const tail = { ...event('tail', 'completed'), canonical_ordinal: 950 };
  const source: FlowerParentEventPage = { thread_id: 'parent', leaf_id: 'leaf', first_event_id: tail.id, last_event_id: tail.id, events: [tail] };
  const [metadata, setMetadata] = createSignal(0);
  let reading!: ReturnType<typeof createParentEventReading>;
  const read = vi.fn(async () => source);
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: source, read,
    get interval() { metadata(); return { first: 900, last: 1000, hasAfter: false, revision: 1, spans: [{ first: 900, last: 1000 }] }; } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => reading.initialReady());
  const accepted = reading.events();
  for (let index = 1; index <= 200; index++) setMetadata(index);
  expect(reading.events()).toBe(accepted);
  expect(read).toHaveBeenCalledTimes(1);
});

it('publishes one bounded receipt page without completing counts through extra history reads', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const all = Array.from({ length: 1000 }, (_, index) => ({ ...event('dense-' + index, 'completed'), canonical_ordinal: index + 1 }));
  const source: FlowerParentEventPage = { thread_id: 'parent', leaf_id: 'leaf', first_event_id: all[0].id,
    last_event_id: all.at(-1)!.id, events: all.slice(0, 100), next_after_event_id: all[99].id };
  const read = vi.fn(async (_thread: string, query: { latest?: boolean; after_ordinal?: number; before_ordinal?: number; limit?: number }) => {
    const eligible = all.filter(value => value.canonical_ordinal > (query.after_ordinal ?? 0)
      && (!query.before_ordinal || value.canonical_ordinal < query.before_ordinal));
    const events = query.latest || query.before_ordinal ? eligible.slice(-(query.limit ?? 50)) : eligible.slice(0, query.limit ?? 50);
    return { ...source, events, next_after_event_id: events.at(-1)?.id === source.last_event_id ? undefined : events.at(-1)?.id,
      previous_before_event_id: events[0]?.id === source.first_event_id ? undefined : events[0]?.id };
  });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: source, read,
    interval: { first: 100, last: 200, hasAfter: false } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => !reading.busy());
  expect(reading.events().map(value => value.id)).toEqual([all[99], ...all.slice(-50)].map(value => value.id));
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls.every(([, query]) => query.limit === 50)).toBe(true);
  expect(reading.cursor()).toBe('');
});

it('accepts newly appended receipts after an aligned empty interval', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const old = { ...event('old', 'completed'), canonical_ordinal: 5 };
  const appended = { ...event('appended', 'completed'), canonical_ordinal: 1100 };
  const [source, setSource] = createSignal<FlowerParentEventPage>({ thread_id: 'parent', leaf_id: 'before',
    first_event_id: old.id, last_event_id: old.id, events: [old] });
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string }) => ({ ...source(), leaf_id: query.leaf_id,
    events: query.leaf_id === 'before' ? [] : [appended] }));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read,
    interval: { first: 900, last: 1000, hasAfter: false } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => reading.initialReady());
  setSource({ ...source(), leaf_id: 'after', last_event_id: appended.id });
  await waitFor(() => !reading.busy());
  expect(reading.events().map(value => value.id)).toEqual([appended.id]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('shows an initial receipt failure outside the hidden preparing transcript', async () => {
  await page.viewport(1100, 850);
  const seed = thread({ thread_id: 'parent' });
  const base = liveBootstrap(seed, 1);
  const first = { ...event('first', 'completed'), canonical_ordinal: 1 };
  const last = { ...event('last', 'completed'), canonical_ordinal: 1000 };
  const initial = { ...base, current: { ...base.current,
    items: base.current.items!.map(item => ({ ...item, canonical_ordinal: 950 })),
    window: { first_item_id: 'm1', last_item_id: 'm1', has_before: true, has_after: false },
    parent_events: { thread_id: 'parent', leaf_id: 'receipt-leaf', events: [first], first_event_id: first.id, last_event_id: last.id, next_after_event_id: first.id },
  } };
  const read = vi.fn(async () => { throw Object.assign(new Error('Read denied'), { status: 403 }); });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed],
    loadHistory: async () => ({ ...initial, thread: applyFlowerRuntimeCurrentView(seed, initial.current) }), readParentEvents: read,
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'receipt-observer', summaries: [seed] };
      await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', () => resolve(), { once: true }); });
    },
  }, { focusThreadRequest: { request_id: 'receipt-failure', thread_id: seed.thread_id } });
  await waitFor(() => read.mock.calls.length === 1 && Boolean(root.querySelector('.flower-parent-event-reading')));
  const notice = root.querySelector<HTMLElement>('.flower-parent-event-reading')!;
  expect(notice.checkVisibility({ visibilityProperty: true, opacityProperty: true })).toBe(true);
  expect(notice.closest('[inert]')).toBeNull();
  expect(notice.textContent).toContain(copy.events.readFailed);
});

it('does not fill an evicted message gap with unrelated receipt history', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const all = Array.from({ length: 1000 }, (_, index) => ({ ...event('sparse-' + index, 'completed'), canonical_ordinal: index * 10 + 5 }));
  const source: FlowerParentEventPage = { thread_id: 'parent', leaf_id: 'leaf', first_event_id: all[0].id,
    last_event_id: all.at(-1)!.id, events: all.slice(0, 100), next_after_event_id: all[99].id };
  const read = vi.fn(async (_thread: string, query: { after_ordinal?: number; before_ordinal?: number; limit?: number }) => ({ ...source, next_after_event_id: undefined,
    events: all.filter(value => value.canonical_ordinal > (query.after_ordinal ?? 0)
      && (!query.before_ordinal || value.canonical_ordinal < query.before_ordinal)).slice(-(query.limit ?? 50)) }));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: source, read,
    interval: { first: 10, last: 9999, hasAfter: false, spans: [{ first: 10, last: 30 }, { first: 9900, last: 9999 }] } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => reading.events().some(value => value.id === 'sparse-999'));
  expect(reading.events().every(value => value.canonical_ordinal! <= 30 || value.canonical_ordinal! >= 9900)).toBe(true);
  expect(reading.events()).toHaveLength(12);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[0][1]).toMatchObject({ after_ordinal: 9, before_ordinal: 31 });
  expect(read.mock.calls[1][1]).toMatchObject({ latest: true });
});

it('finishes a frozen receipt alignment while live appends keep changing the default page', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const first = { ...event('first', 'completed'), canonical_ordinal: 5 };
  const current = { ...event('current', 'completed'), canonical_ordinal: 995 };
  const [source, setSource] = createSignal<FlowerParentEventPage>({ thread_id: 'parent', leaf_id: 'old-leaf',
    first_event_id: first.id, last_event_id: current.id, events: [first], next_after_event_id: first.id });
  let resolve!: (page: FlowerParentEventPage) => void;
  const read = vi.fn((_thread: string, query: { leaf_id?: string; after_ordinal?: number; before_ordinal?: number }, _signal?: AbortSignal) =>
    read.mock.calls.length === 1 ? new Promise<FlowerParentEventPage>(done => { resolve = done; }) : Promise.resolve({
      thread_id: 'parent', leaf_id: query.leaf_id, first_event_id: first.id, last_event_id: current.id, events: [current] }));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read,
    interval: { first: 900, last: 1000, hasAfter: true } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => read.mock.calls.length === 1);
  for (let index = 0; index < 50; index++) setSource({ ...source(), leaf_id: 'new-leaf-' + index, last_event_id: 'new-' + index });
  expect(read.mock.calls[0][2]?.aborted).toBe(false);
  resolve({ thread_id: 'parent', leaf_id: 'old-leaf', first_event_id: first.id, last_event_id: current.id, events: [current] });
  await waitFor(() => reading.events().some(value => value.id === current.id));
  expect(reading.failed()).toBe(false);
  expect(read.mock.calls.length).toBeLessThanOrEqual(2);
});

it('coalesces moving live message bounds without canceling the accepted receipt read', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const first = { ...event('start', 'completed'), canonical_ordinal: 1 };
  const current = { ...event('tail', 'completed'), canonical_ordinal: 1000 };
  const source: FlowerParentEventPage = { thread_id: 'parent', leaf_id: 'leaf', first_event_id: first.id, last_event_id: current.id, events: [first] };
  const [interval, setInterval] = createSignal({ first: 900, last: 1001, hasAfter: false, revision: 1 });
  let release!: () => void;
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string }, _signal?: AbortSignal) => {
    if (read.mock.calls.length === 1) await new Promise<void>(resolve => { release = resolve; });
    return { ...source, leaf_id: query.leaf_id, events: [current] };
  });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: source, read, get interval() { return interval(); } }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => read.mock.calls.length === 1);
  expect(reading.initialReady()).toBe(false);
  for (let index = 0; index < 50; index++) setInterval({ first: 901 + index, last: 1002 + index, hasAfter: false, revision: 1 });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0][2]?.aborted).toBe(false);
  release();
  await waitFor(() => !reading.busy());
  expect(read).toHaveBeenCalledTimes(1);
  expect(reading.initialReady()).toBe(true);
  expect(reading.failed()).toBe(false);
  expect(reading.events().map(value => value.id)).toEqual(['tail']);
});

it('recovers a transient expanded report read without another user action', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const events = { thread_id: 'parent', events: [event('report')], first_event_id: 'report', last_event_id: 'report' };
  const read = vi.fn(async () => {
    if (read.mock.calls.length === 1) throw Object.assign(new Error('Connection interrupted'), { code: 'connection_closed' });
    return { ...events, events: [{ ...event('report'), message: 'Recovered report' }] };
  });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: events, read }); return null; }, host);
  const release = reading.retainBody('report');
  onTestFinished(() => { release(); dispose(); host.remove(); });
  await waitFor(() => reading.bodyState('report') === 'ready');
  expect(read).toHaveBeenCalledTimes(2);
  expect(reading.events()[0].message).toBe('Recovered report');
});

it('does not retry a denied report or a collapsed transient request', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const events = { thread_id: 'parent', events: [event('report')], first_event_id: 'report', last_event_id: 'report' };
  let status = 403;
  const read = vi.fn(async () => { throw Object.assign(new Error('Read unavailable'), { status }); });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: events, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const release = reading.retainBody('report');
  await waitFor(() => reading.bodyState('report') === 'failed');
  expect(read).toHaveBeenCalledTimes(1);
  release(); status = 503;
  const releaseAgain = reading.retainBody('report');
  await waitFor(() => read.mock.calls.length === 2);
  releaseAgain();
  await new Promise(resolve => setTimeout(resolve, 350));
  expect(read).toHaveBeenCalledTimes(2);
});

it.each([292, 420, 960])('keeps event timestamps next to their content with one source action at %s px', async width => {
  // A narrow companion can also sit inside a wide desktop viewport.
  await page.viewport(width === 292 ? 320 : 1100, 850);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 1));
  onTestFinished(() => { vi.useRealTimers(); });
  const host = document.createElement('div'); host.style.width = width + 'px'; document.body.append(host);
  const onOpenSource = vi.fn();
  const [name, setName] = createSignal('US Culture Sports');
  const dispose = render(() => <>
    <ParentEventRow event={event('inline-completed', 'completed')} copy={copy} sourceName={name()} canOpenSource onOpenSource={onOpenSource} />
    <ParentEventRow event={event('inline-report')} copy={copy} sourceName={name()} canOpenSource onOpenSource={onOpenSource} />
    <ParentEventRow event={event('inline-unavailable', 'failed')} copy={copy} sourceName={name()} canOpenSource={false} onOpenSource={onOpenSource} />
  </>, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const checkGeometry = () => {
    for (const row of host.querySelectorAll<HTMLElement>('.flower-parent-event')) {
      const time = row.querySelector('time')!;
      const previous = time.previousElementSibling!.getBoundingClientRect();
      const box = time.getBoundingClientRect();
      expect(Math.abs(box.top + box.height / 2 - previous.top - previous.height / 2)).toBeLessThan(1);
      expect(box.left - previous.right).toBeGreaterThanOrEqual(0);
      expect(box.left - previous.right).toBeLessThanOrEqual(8);
      expect(time.getAttribute('datetime')).toBe(event('inline').received_at);
      expect(time.title).toBe(new Date(event('inline').received_at).toLocaleString());
      expect(time.innerText).toMatch(/^26-10-\d{2} \d{2}:\d{2}$/);
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    }
  };
  checkGeometry();
  expect(host.querySelector('.flower-parent-event-open')).toBeNull();
  expect(host.textContent).not.toContain(copy.events.open);
  const source = host.querySelector<HTMLButtonElement>('[data-parent-event="inline-completed"] button.flower-parent-event-source')!;
  await userEvent.click(source);
  source.focus(); await userEvent.keyboard('{Enter}');
  expect(onOpenSource).toHaveBeenCalledTimes(2);
  expect(host.querySelector('[data-parent-event="inline-unavailable"] button')).toBeNull();
  setName('Long research task — ' + 'Complete source verification '.repeat(6));
  checkGeometry();
  expect(host.querySelector('button.flower-parent-event-source')).toBe(source);
  expect(document.activeElement).toBe(source);
  await page.screenshot({ element: host, path: '__screenshots__/parent-events/inline-time-' + width + '.png' });
});

it('uses one tool-height header with separate navigation and whole-row disclosure targets', async () => {
  await page.viewport(700, 850);
  const host = document.createElement('div'); host.style.width = '620px'; document.body.append(host);
  const message = 'Verified source dates\n' + 'Complete findings with original formatting.\n'.repeat(12);
  const onOpenSource = vi.fn();
  const dispose = render(() => <ParentEventRow event={{ ...event('report'), message }} copy={copy}
    sourceName="Research" canOpenSource onOpenSource={onOpenSource} />, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const disclosure = host.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
  const source = host.querySelector<HTMLButtonElement>('.flower-parent-event-source')!;
  const heading = host.querySelector<HTMLElement>('.flower-parent-event-heading')!;
  const body = () => document.getElementById(disclosure.getAttribute('aria-controls')!);
  const box = heading.getBoundingClientRect();
  expect(host.getBoundingClientRect().height).toBe(32);
  expect(host.textContent).not.toContain(copy.events.read);
  expect(disclosure.getAttribute('aria-label')).toContain(copy.events.read);
  expect(body()).toBeNull();
  await userEvent.click(source);
  source.focus(); await userEvent.keyboard('{Enter}');
  expect(onOpenSource).toHaveBeenCalledTimes(2);
  expect(disclosure.getAttribute('aria-expanded')).toBe('false');
  for (const selector of ['.flower-parent-event-avatar', 'time']) {
    const rect = heading.querySelector(selector)!.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    expect(hit?.closest('button')).toBe(disclosure);
  }
  const target = document.elementFromPoint(box.right - 10, box.top + box.height / 2);
  expect(target).toBe(disclosure);
  (target as HTMLElement).click(); disclosure.focus();
  await expect.poll(() => body()?.dataset.state).toBe('open');
  expect(body()!.textContent).toBe(message);
  expect(host.textContent!.split('Verified source dates')).toHaveLength(2);
  expect(body()!.getBoundingClientRect().top).toBe(box.bottom);
  expect(body()!.scrollHeight).toBeLessThanOrEqual(body()!.clientHeight + 1);
  expect(getComputedStyle(body()!.firstElementChild!).userSelect).toBe('text');
  expect(disclosure.getAttribute('aria-label')).toContain(copy.events.collapse);
  expect(document.activeElement).toBe(disclosure);
  await page.screenshot({ element: host, path: '__screenshots__/parent-events/expanded-in-place.png' });
  await userEvent.keyboard('{Space}');
  expect(disclosure.getAttribute('aria-expanded')).toBe('false');
  await expect.poll(body).toBeNull();
  expect(host.getBoundingClientRect().height).toBe(32);
  expect(host.textContent).not.toContain('Verified source dates');
  expect(onOpenSource).toHaveBeenCalledTimes(2);
});

it.each(['mouse', 'keyboard'] as const)('keeps the report start visible on %s expansion and the action stable on collapse', async input => {
  await page.viewport(1100, 850);
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research' });
  const message = 'Verified source dates\n' + 'Complete findings with original formatting.\n'.repeat(80);
  const events = { thread_id: 'parent', events: Array.from({ length: 81 }, (_, index) => ({
    ...event('event-' + index, index === 66 ? 'report' : 'completed'),
    received_at: new Date(Date.UTC(2026, 9, 16, 0, 0, index)).toISOString(),
    ...(index === 66 ? { message } : {}),
  })), first_event_id: 'event-0', last_event_id: 'event-80' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: events });
  const base = liveBootstrap(parent, 1);
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [parent]),
    loadThread: vi.fn(async () => ({ ...base, current: { ...base.current, parent_events: events } })) },
  { focusThreadRequest: { request_id: 'focus-disclosure', thread_id: 'parent' } });
  runtime.style.height = '780px';
  await waitFor(() => Boolean(runtime.querySelector('[data-parent-event="event-66"] .flower-parent-event-disclosure')));
  const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const row = runtime.querySelector<HTMLElement>('[data-parent-event="event-66"]')!;
  const disclosure = row.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
  await waitFor(() => viewport.getAttribute('data-flower-tail-preparing') !== 'true');
  const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  await settle();
  // Enter reading mode before positioning the historical report.
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, bubbles: true }));
  row.scrollIntoView({ block: 'center', behavior: 'instant' });
  await settle();
  let actionTop = 0;
  const capturePosition = () => { actionTop = disclosure.getBoundingClientRect().top; };
  disclosure.addEventListener(input === 'mouse' ? 'pointerdown' : 'keydown', capturePosition);
  const activate = async () => {
    if (input === 'mouse') await userEvent.click(disclosure);
    else { disclosure.focus(); await settle(); await userEvent.keyboard('{Enter}'); }
    await settle();
  };
  await activate();
  expect(disclosure.getAttribute('aria-expanded')).toBe('true');
  await expect.poll(() => row.querySelector<HTMLElement>('.flower-activity-inline-details')?.dataset.state).toBe('open');
  const content = row.querySelector<HTMLElement>('[data-parent-event-body]')!;
  expect(Math.abs(disclosure.getBoundingClientRect().top - actionTop)).toBeLessThanOrEqual(1);
  expect(content.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
  expect(content.getBoundingClientRect().top).toBeLessThan(viewport.getBoundingClientRect().bottom);
  expect(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight).toBeGreaterThan(100);
  expect(row.textContent!.split('Verified source dates')).toHaveLength(2);
  await activate();
  expect(disclosure.getAttribute('aria-expanded')).toBe('false');
  await expect.poll(() => row.querySelector('[data-parent-event-body]')).toBeNull();
  await settle();
  expect(Math.abs(disclosure.getBoundingClientRect().top - actionTop)).toBeLessThanOrEqual(1);
  expect(document.activeElement).toBe(disclosure);
});

it.each([true, false])('displays the exact published report with the receipt in the current event page: %s', async inPage => {
  const receipt = { ...event('published-report'), canonical_ordinal: 8 };
  const message = 'Verified findings\n  完整原文 <source> & details.';
  const parent = thread({ thread_id: 'parent', messages: [] });
  const detail = { thread_id: parent.thread_id, first_event_id: receipt.id, last_event_id: receipt.id, events: [receipt] };
  const history = publishedTranscript(parent, [
    { key: { kind: 'receipt', id: receipt.id }, receipt, revision: 1, created_at: receipt.received_at },
  ], 0, { current: { parent_events: inPage ? detail : undefined } });
  const read = vi.fn(async () => ({ ...detail, events: [{ ...receipt, message }] }));
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, listThreads: async () => [parent], readParentEvents: read },
    { focusThreadRequest: { request_id: 'published-report', thread_id: parent.thread_id } });
  const selector = '[data-flower-reading-node] [data-parent-event="published-report"]';
  await waitFor(() => Boolean(runtime.querySelector(selector)));
  const row = runtime.querySelector(selector)!;
  const toggle = row.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
  expect(read).not.toHaveBeenCalled();
  toggle.click();
  const body = () => row.querySelector('[data-parent-event-body]');
  await expect.poll(() => body()?.getAttribute('aria-busy')).toBe('false');
  expect(read).toHaveBeenCalledWith('parent', { action: 'read', event_id: receipt.id }, expect.any(AbortSignal));
  expect(body()?.textContent).toBe(message);
  toggle.click();
  await expect.poll(body).toBeNull();
  toggle.click();
  await expect.poll(() => body()?.textContent).toBe(message);
  expect(read).toHaveBeenCalledTimes(1);
  expect(runtime.querySelectorAll('[data-parent-event]')).toHaveLength(1);
});

it.each(['empty', 'failure'])('keeps the published report open through a slow read, %s and explicit retry', async outcome => {
  const receipt = { ...event('retry-report'), canonical_ordinal: 8 };
  const parent = thread({ thread_id: 'fork', messages: [] });
  const history = publishedTranscript(parent, [
    { key: { kind: 'receipt', id: receipt.id }, receipt, revision: 1, created_at: receipt.received_at },
  ], 0);
  const response = (message: string) => ({ thread_id: parent.thread_id, first_event_id: receipt.id, last_event_id: receipt.id,
    events: [{ ...receipt, message }] });
  let settle!: () => void;
  const read = vi.fn().mockImplementationOnce(() => new Promise((resolve, reject) => {
    settle = () => outcome === 'empty' ? resolve(response('  \n')) : reject(new Error('Read failed'));
  })).mockResolvedValue(response('Recovered report'));
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), ...history, listThreads: async () => [parent], readParentEvents: read },
    { focusThreadRequest: { request_id: 'retry-report', thread_id: parent.thread_id } });
  await waitFor(() => Boolean(runtime.querySelector('.flower-parent-event-disclosure')));
  const toggle = runtime.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
  toggle.click();
  await waitFor(() => read.mock.calls.length === 1);
  const body = runtime.querySelector('[data-parent-event-body]')!;
  expect(body.getAttribute('aria-busy')).toBe('true');
  expect(body.textContent).toBe(DEFAULT_FLOWER_SURFACE_COPY.chat.history.loading);
  settle();
  await expect.poll(() => body.getAttribute('aria-busy')).toBe('false');
  expect(body.textContent).toContain(outcome === 'empty' ? copy.events.unavailable : copy.events.reportFailed);
  const retry = body.querySelector('button')!;
  expect(retry.textContent).toBe(copy.detailRetry);
  await userEvent.click(retry);
  await expect.poll(() => body.textContent).toBe('Recovered report');
  expect(document.activeElement).toBe(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(read.mock.calls.map(args => args.slice(0, 2))).toEqual(Array(2).fill(['fork', { action: 'read', event_id: receipt.id }]));
});

it('shows reports and terminal events with child avatars in the parent transcript before opening the dropdown', async () => {
  await page.viewport(1100, 850);
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research', status: 'failed' });
  const events = { thread_id: 'parent', events: [event('report'), event('failed', 'failed')], first_event_id: 'report', last_event_id: 'failed' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: events });
  const initial = liveBootstrap(parent, 1);
  const bootstrap = { ...initial, current: { ...initial.current, parent_events: events } };
  const read = vi.fn(async () => ({ thread_id: 'parent', first_event_id: 'report', last_event_id: 'report', events: [{ ...event('report'), message: 'Verified source dates\nComplete findings' }] }));
  const loadChild = vi.fn(async () => { throw new Error('Child details unavailable'); });
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [parent]), loadThread: vi.fn(async () => bootstrap), readParentEvents: read, loadSubagentDetail: loadChild }, { focusThreadRequest: { request_id: 'focus-events', thread_id: 'parent' } });
  runtime.style.height = '100dvh';
  await waitFor(() => Boolean(runtime.querySelector('[data-parent-event="report"] .flower-parent-event-disclosure')));
  expect(read).not.toHaveBeenCalled();
  runtime.querySelector<HTMLButtonElement>('[data-parent-event="report"] .flower-parent-event-disclosure')!.click();
  await waitFor(() => runtime.querySelector('[data-parent-event="report"] [data-parent-event-body]')?.textContent?.includes('Verified source dates') === true);
  expect(runtime.querySelectorAll('.flower-transcript-stack [data-parent-event]')).toHaveLength(2);
  const avatars = [...runtime.querySelectorAll('[data-parent-event] [data-flower-subagent-avatar]')];
  expect(avatars).toHaveLength(2);
  expect(avatars[0].getAttribute('data-flower-subagent-avatar')).toBe(avatars[1].getAttribute('data-flower-subagent-avatar'));
  expect(runtime.textContent).not.toContain(copy.events.admitted);
  expect(runtime.textContent).not.toContain(copy.events.received);
  await page.screenshot({ element: runtime, path: '__screenshots__/parent-events/transcript.png' });
  await openThreadStatus(runtime);
  await waitFor(() => Boolean(document.querySelector('.flower-status-subagents')));
  expect(document.querySelector('.flower-status-subagents [data-parent-event]')).toBeNull();
  expect(document.querySelector('.flower-status-subagents [data-flower-subagent-avatar]')?.getAttribute('data-flower-subagent-avatar')).toBe(avatars[0].getAttribute('data-flower-subagent-avatar'));
  runtime.querySelector<HTMLButtonElement>('[data-parent-event="failed"] button.flower-parent-event-source')!.click();
  await waitFor(() => loadChild.mock.calls.length > 0);
});

it.each([1100, 390])('measures top-level spacing around waiting tools and SubAgent reports at %i px', async width => {
  const coarse = width === 390;
  await page.viewport(width, 850);
  await touchCommands.emulateTouchInput(coarse);
  onTestFinished(() => touchCommands.emulateTouchInput(false));
  const waiting = activityItem({ item_id: 'subagent-wait', tool_id: 'subagent-wait', tool_name: 'subagent_manage', renderer: 'subagent_operation',
    status: 'waiting', severity: 'blocking', needs_attention: true, attention_reasons: ['waiting'],
    payload: { action: 'wait', requested_count: 2 } });
  const parentEvents = [
    { ...event('report-one'), canonical_ordinal: 2, message: 'First child report.' },
    { ...event('report-two'), canonical_ordinal: 3, message: 'Second child report.' },
    { ...event('child-completed', 'completed'), canonical_ordinal: 4 },
  ];
  const parent = thread({ thread_id: 'parent', messages: [
    { id: 'wait-message', turn_id: 'turn', run_id: 'run', role: 'assistant', content: '', status: 'complete', created_at_ms: 1, canonical_ordinal: 1,
      blocks: [activityTimeline({ thread_id: 'parent', turn_id: 'turn', run_id: 'run', items: [waiting] })] },
    { id: 'answer', turn_id: 'turn', run_id: 'run', role: 'assistant', content: 'Final parent response.', status: 'complete', created_at_ms: 2, canonical_ordinal: 5 },
  ], parent_events: { thread_id: 'parent', events: parentEvents, first_event_id: parentEvents[0]!.id, last_event_id: parentEvents.at(-1)!.id } });
  const bootstrap = liveBootstrap(parent, 1);
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [parent]),
    loadThread: vi.fn(async () => ({ ...bootstrap, current: { ...bootstrap.current, parent_events: parent.parent_events } })) },
  { focusThreadRequest: { request_id: 'spacing-parent-events', thread_id: 'parent' } });
  onTestFinished(() => runtime.remove());
  await waitFor(() => Boolean(runtime.querySelector('[data-flower-activity-item-id="subagent-wait"]'))
    && Boolean(runtime.querySelector('[data-parent-event="report-one"]'))
    && Boolean(runtime.querySelector('[data-flower-message-id="answer"]')));
  const boxes = [runtime.querySelector<HTMLElement>('[data-flower-activity-item-id="subagent-wait"]')!,
    ...['report-one', 'report-two', 'child-completed'].map(id => runtime.querySelector<HTMLElement>(`[data-parent-event="${id}"]`)!),
    runtime.querySelector<HTMLElement>('[data-flower-message-id="answer"]')!];
  boxes.sort((left, right) => left.getBoundingClientRect().top - right.getBoundingClientRect().top);
  const gaps = boxes.slice(1).map((box, index) => box.getBoundingClientRect().top - boxes[index]!.getBoundingClientRect().bottom);
  expect(gaps).toEqual([12, 12, 12, 12]);
});

it('preserves the mounted report, expansion and keyboard focus across canonical current updates', async () => {
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research' });
  const events = { thread_id: 'parent', events: [event('report')], first_event_id: 'report', last_event_id: 'report' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: events });
  const base = liveBootstrap(parent, 1);
  const current = { ...base.current, parent_events: events };
  const queued: FlowerLiveStreamEnvelope[] = [{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [parent] }];
  let wake: (() => void) | undefined;
  const connectLiveStream = async function* ({ signal }: { signal: AbortSignal }): AsyncIterable<FlowerLiveStreamEnvelope> {
    while (!signal.aborted) {
      const next = queued.shift();
      if (next) { yield next; continue; }
      await new Promise<void>(resolve => { wake = resolve; signal.addEventListener('abort', () => resolve(), { once: true }); });
    }
  };
  const read = vi.fn(async () => ({ ...events, events: [{ ...event('report'), message: 'Verified finding\nComplete report' }] }));
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), connectLiveStream, listThreads: vi.fn(async () => [parent]),
    loadThread: vi.fn(async () => ({ ...base, current })), readParentEvents: read },
  { focusThreadRequest: { request_id: 'focus-live-events', thread_id: 'parent' } });
  await waitFor(() => Boolean(runtime.querySelector('.flower-parent-event-disclosure')));
  const row = runtime.querySelector('[data-parent-event="report"]')!;
  const disclosure = row.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
  disclosure.click(); disclosure.focus();
  await waitFor(() => row.querySelector('[data-parent-event-body]')?.textContent === 'Verified finding\nComplete report');
  const body = row.querySelector('[data-parent-event-body]');
  queued.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'parent', current: { ...current, view_version: 2,
    parent_events: { ...events, events: [{ ...event('report'), admitted: true }, event('completed', 'completed')], last_event_id: 'completed' } } });
  wake?.();
  await waitFor(() => Boolean(runtime.querySelector('[data-parent-event="completed"]')));
  expect(runtime.querySelector('[data-parent-event="report"]')).toBe(row);
  expect(row.querySelector('[data-parent-event-body]')).toBe(body);
  expect(body?.textContent).toBe('Verified finding\nComplete report');
  expect(disclosure.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(disclosure);
});

it('reads only demanded Unicode reports and retains them through admission updates', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const first = event('first'), last = event('last');
  const [value, setValue] = createSignal<FlowerParentEventPage>({ thread_id: 'parent', events: [first], first_event_id: first.id, last_event_id: last.id, next_after_event_id: first.id });
  const message = '核验摘要\n' + '界'.repeat(2700);
  const read = vi.fn(async (_thread: string, query: { event_id?: string; after_event_id?: string }) => query.event_id
    ? { thread_id: 'parent', events: [{ ...first, message }], first_event_id: first.id, last_event_id: first.id }
    : { thread_id: 'parent', events: [last], first_event_id: first.id, last_event_id: last.id });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return value(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const release = reading.retainBody('first');
  await waitFor(() => reading.events()[0].message === message);
  await reading.more();
  expect(read.mock.calls.at(-1)?.[1]).toEqual({ action: 'list', after_event_id: 'first', limit: 50 });
  expect(reading.events()).toHaveLength(2);
  setValue({ ...value(), events: [{ ...first, admitted: true }] });
  expect(reading.events()).toHaveLength(2);
  expect(read).toHaveBeenCalledTimes(2);
  expect(reading.events()[0].message).toBe(message);
  release();
});

it('cancels a collapsed report and ignores its late response after reopening', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const events = { thread_id: 'parent', events: [event('first')], first_event_id: 'first', last_event_id: 'first' };
  const pending: { signal: AbortSignal; resolve: (value: FlowerParentEventPage) => void }[] = [];
  const read = vi.fn((_thread: string, _query: unknown, signal?: AbortSignal) => new Promise<FlowerParentEventPage>(resolve => pending.push({ signal: signal!, resolve })));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: events, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const first = reading.retainBody('first');
  await waitFor(() => pending.length === 1);
  first();
  expect(pending[0].signal.aborted).toBe(true);
  const second = reading.retainBody('first');
  await waitFor(() => pending.length === 2);
  pending[1].resolve({ ...events, events: [{ ...event('first'), message: 'Current report' }] });
  await waitFor(() => reading.events()[0].message === 'Current report');
  pending[0].resolve({ ...events, events: [{ ...event('first'), message: 'Abandoned report' }] });
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(reading.events()[0].message).toBe('Current report');
  second();
});

it('ignores a late body after changing the parent and retries demanded details on reconnection', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const [id, setID] = createSignal('parent');
  const [epoch, setEpoch] = createSignal(1);
  const [value, setValue] = createSignal<FlowerParentEventPage>({ thread_id: 'parent', events: [event('first')], first_event_id: 'first', last_event_id: 'first' });
  let resolve!: (page: FlowerParentEventPage) => void;
  const read = vi.fn().mockImplementationOnce(() => new Promise<FlowerParentEventPage>(done => { resolve = done; })).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ thread_id: 'other', events: [{ ...event('second'), parent_thread_id: 'other', message: 'Other report' }], first_event_id: 'second', last_event_id: 'second' });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => {
    reading = createParentEventReading({ get threadID() { return id(); }, get page() { return value(); }, get connectionEpoch() { return epoch(); }, read });
    createEffect(() => { epoch(); const release = reading.retainBody(id() === 'parent' ? 'first' : 'second'); onCleanup(release); });
    return null;
  }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => read.mock.calls.length === 1);
  setID('other');
  setValue({ thread_id: 'other', events: [{ ...event('second'), parent_thread_id: 'other' }], first_event_id: 'second', last_event_id: 'second' });
  await waitFor(() => reading.bodyState('second') === 'failed');
  resolve({ thread_id: 'parent', events: [{ ...event('first'), message: 'Stale report' }] });
  await Promise.resolve();
  expect(reading.events().some(event => event.message === 'Stale report')).toBe(false);
  setEpoch(2);
  await waitFor(() => reading.events()[0]?.message === 'Other report');
  expect(reading.bodyState('second')).toBe('ready');
});

it('keeps report actions readable and non-overlapping in every shipped locale', async () => {
  await page.viewport(320, 780);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 1));
  onTestFinished(() => { vi.useRealTimers(); });
  for (const locale of SUPPORTED_LOCALES) {
    const i18n = createTestI18nHelpers(locale);
    const localized = createLocalizedFlowerSurfaceCopy({ locale,
      t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) }).subagents!;
    const host = document.createElement('div'); host.style.width = '292px'; document.body.append(host);
    const dispose = render(() => <>
      <ParentEventRow event={{ ...event('localized'), message: 'Finding\nComplete report' }}
        copy={localized} sourceName="Research" canOpenSource onOpenSource={() => {}} />
      {(['completed', 'failed', 'timed_out', 'input_required', 'approval_required', 'interrupted', 'cancelled'] as const).map(kind =>
        <ParentEventRow event={event('localized-' + kind, kind)} copy={localized} sourceName="Research" canOpenSource onOpenSource={() => {}} />)}
    </>, host);
    try {
      const disclosure = host.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
      expect(host.querySelector('.flower-parent-event-open')).toBeNull();
      for (const heading of host.querySelectorAll<HTMLElement>('.flower-parent-event-heading')) {
        expect(heading.scrollWidth, locale).toBeLessThanOrEqual(heading.clientWidth + 1);
        const time = heading.querySelector('time')!.getBoundingClientRect();
        const previous = heading.querySelector('time')!.previousElementSibling!.getBoundingClientRect();
        expect(time.left - previous.right, locale).toBeLessThanOrEqual(8);
        expect(heading.querySelector('.flower-parent-event-source')!.getBoundingClientRect().width, locale).toBeGreaterThan(12);
      }
      for (const expanded of [false, true]) {
        if (expanded) disclosure.click();
        expect(disclosure.scrollWidth, locale).toBeLessThanOrEqual(disclosure.clientWidth + 1);
        expect(disclosure.getBoundingClientRect().height, locale).toBeGreaterThanOrEqual(32);
        expect(host.scrollWidth, locale).toBeLessThanOrEqual(host.clientWidth + 1);
      }
    } finally { dispose(); host.remove(); }
  }
});

for (const theme of ['light', 'dark']) it('keeps report actions inline and event avatars consistent on a narrow ' + theme + ' surface', async () => {
  await page.viewport(380, 780);
  document.documentElement.classList.add(theme);
  onTestFinished(() => document.documentElement.classList.remove(theme));
  const host = document.createElement('div'); host.style.width = '320px'; document.body.append(host);
  const dispose = render(() => <>
    <ParentEventRow event={{ ...event('report'), message: 'A verified finding\n' + 'Complete report '.repeat(500) }} copy={copy} sourceName="Power Research Verification" canOpenSource onOpenSource={() => {}} />
    <ParentEventRow event={event('failed', 'failed')} copy={copy} sourceName="Power Research Verification" canOpenSource onOpenSource={() => {}} />
  </>, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const disclosure = host.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!;
  expect(host.querySelector('.flower-parent-event-open')).toBeNull();
  const source = host.querySelector<HTMLElement>('button.flower-parent-event-source')!;
  expect(getComputedStyle(source).cursor).toBe('pointer');
  const status = host.querySelector<HTMLElement>('.flower-parent-event-status')!.getBoundingClientRect();
  const time = host.querySelector<HTMLElement>('[data-parent-event="failed"] time')!.getBoundingClientRect();
  expect(Math.abs((status.top + status.height / 2) - (time.top + time.height / 2))).toBeLessThan(1);
  expect(time.left - status.right).toBeLessThanOrEqual(8);
  disclosure.click();
  expect(host.querySelector('[data-parent-event-body]')?.textContent?.length).toBeGreaterThan(7000);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth + 1);
  disclosure.click();
  await expect.poll(() => host.querySelector('[data-parent-event-body]')).toBeNull();
  await page.screenshot({ element: host, path: '__screenshots__/parent-events/' + theme + '.png' });
});


it.each([['zh-CN', 320, 'light'], ['zh-CN', 390, 'dark'], ['en-US', 1100, 'light'], ['ja-JP', 320, 'dark']] as const)(
  'keeps report tools static and vertically aligned in %s at %s px (%s)', async (locale, width, theme) => {
    await page.viewport(width, 850);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    onTestFinished(() => document.documentElement.classList.remove('dark'));
    const i18n = createTestI18nHelpers(locale);
    const localized = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const items = ['read', 'list'].map((action, index) => activityItem({ item_id: action, tool_id: action, tool_name: 'subagent_events', renderer: 'structured', label: action,
      started_at_unix_ms: 1000, ended_at_unix_ms: 1250,
      payload: { operation: action, rows_provided: true, inputs: [{ title: 'action', content: action, format: 'text' }] },
      target_refs: (index ? ['child-a'] : ['child-a', 'child-a', 'child-b']).map(id => ({ kind: 'subagent', label: id, resource_ref: id })),
    }));
    const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child-a', task_name: 'Research' });
    const seed = thread({ thread_id: 'parent', subagents: [child, subagentSummary({ parent_thread_id: 'parent', thread_id: 'unrelated' })], messages: [{
      id: 'tools', turn_id: 'turn-tools', run_id: 'run-tools', role: 'assistant', status: 'complete', content: '', created_at_ms: 1,
      blocks: [activityTimeline({ thread_id: 'parent', turn_id: 'turn-tools', run_id: 'run-tools', items })],
    }] });
    const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed) }, { copy: localized,
      focusThreadRequest: { request_id: 'report-rows', thread_id: seed.thread_id } });
    surface.style.cssText = 'width:' + width + 'px;height:800px;position:relative;';
    await waitFor(() => Boolean(surface.querySelector('[data-flower-activity-item-id="read"]')));
    for (const action of ['read', 'list']) {
      const row = surface.querySelector<HTMLElement>('[data-flower-activity-item-id="' + action + '"]')!;
      expect(row.querySelector('button, [aria-expanded], .flower-activity-inline-chevron, .flower-activity-inline-details, .flower-activity-inline-detail')).toBeNull();
      expect(row.querySelectorAll('[data-flower-report-source]')).toHaveLength(action === 'read' ? 2 : 1);
      expect(row.querySelector('[data-flower-report-source="unrelated"]')).toBeNull();
      const title = row.querySelector<HTMLElement>('.flower-activity-inline-title')!;
      expect(title.textContent).toBe(action === 'read' ? localized.chat.toolActivity.subagentReportsRead : localized.chat.toolActivity.subagentReportsList);
      const box = title.getBoundingClientRect();
      for (const avatar of row.querySelectorAll('[data-flower-subagent-avatar]')) {
        const rect = avatar.getBoundingClientRect();
        expect(Math.abs(rect.top + rect.height / 2 - box.top - box.height / 2)).toBeLessThan(1);
      }
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
      expect(getComputedStyle(row.querySelector('.flower-activity-inline-button')!).cursor).toBe('default');
      row.querySelector<HTMLElement>('.flower-activity-inline-button')!.click();
      expect(row.querySelector('.flower-activity-inline-details')).toBeNull();
    }
    await page.screenshot({ element: surface, path: '__screenshots__/parent-events/tool-rows-' + locale + '-' + width + '-' + theme + '.png' });
  },
);


it('shows report-read failures inline without making the compact row expandable', async () => {
  const failed = activityItem({ item_id: 'report-error', tool_id: 'report-error', tool_name: 'subagent_events', renderer: 'structured', status: 'error', label: 'read', payload: { error: { message: 'Report access was revoked.' } } });
  const seed = thread({ thread_id: 'report-error-parent', messages: [{ id: 'error-tools', turn_id: 'turn', run_id: 'run', role: 'assistant', status: 'complete', content: '', created_at_ms: 1,
    blocks: [activityTimeline({ thread_id: 'report-error-parent', turn_id: 'turn', run_id: 'run', items: [failed] })] }] });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed) }, {
    focusThreadRequest: { request_id: 'report-error-focus', thread_id: seed.thread_id } });
  await waitFor(() => Boolean(surface.querySelector('[data-flower-activity-item-id="report-error"] .flower-activity-error-message')));
  const row = surface.querySelector('[data-flower-activity-item-id="report-error"]')!;
  expect(row.querySelector('.flower-activity-error-message')?.textContent).toBe('Report access was revoked.');
  expect(row.querySelector('[aria-expanded], .flower-activity-inline-chevron, .flower-activity-inline-details')).toBeNull();
});

it.each([false, true])('locates the canonical parent report from its accepted child receipt with folded work: %s', async (folded) => {
  await page.viewport(1100, 850);
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research' });
  const events = { thread_id: 'parent', events: [{ ...event('receipt-event'), parent_turn_id: folded ? 'parent-turn' : undefined, message: 'Verified finding' }], first_event_id: 'receipt-event', last_event_id: 'receipt-event' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: events, turns: [{
    turn_id: 'parent-turn', run_id: 'parent-run', started_at: '2026-10-15T23:59:58Z', ended_at: '2026-10-15T23:59:59Z',
    outcome: 'completed', elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000, final_item_ids: [], final_boundary_complete: false,
  }] });
  const base = liveBootstrap(parent, 1);
  const childCurrent = { thread_id: 'child', view_version: 1, activity: 'idle' as const, last_outcome: 'completed' as const, items: [{
    id: 'submitted-report', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1, kind: 'tool' as const,
    activity: { item_id: 'submitted-report', tool_id: 'report-call', tool_name: 'report_to_parent', kind: 'tool', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
      presentation: { renderer: 'structured', target_refs: [{ kind: 'parent_event', label: 'parent', resource_ref: 'receipt-event' }], payload: { inputs: [{ title: 'message', content: 'Verified finding', format: 'text' }], rows_provided: true } } },
  }] };
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent], loadThread: async () => ({ ...base, current: { ...base.current, parent_events: events } }),
    loadSubagentDetail: async () => ({ summary: child, current: childCurrent }) }, { focusThreadRequest: { request_id: 'receipt-parent', thread_id: 'parent' } });
  await waitFor(() => Boolean(surface.querySelector('[data-flower-row-event-id="receipt-event"]')));
  const report = () => surface.querySelector<HTMLElement>('[data-parent-event="receipt-event"]')!;
  if (folded) {
    expect(surface.querySelector('[data-flower-row-event-id="receipt-event"] .flower-turn-row-viewport[inert]')).not.toBeNull();
    await openThreadStatus(surface);
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-row]')));
    document.querySelector<HTMLButtonElement>('[data-flower-subagent-row]')!.click();
  } else report().querySelector<HTMLButtonElement>('.flower-parent-event-source')!.click();
  await waitFor(() => Boolean(document.querySelector('[data-flower-activity-item-id="submitted-report"]')));
  const row = document.querySelector('[data-flower-activity-item-id="submitted-report"]')!;
  expect(row.querySelector('.flower-activity-inline-title')?.textContent).toBe('Report to parent task');
  expect(row.querySelector('.flower-activity-inline-detail')?.textContent).toBe('Accepted');
  row.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!.click();
  await waitFor(() => row.textContent!.includes('The report was recorded in the parent task.'));
  const view = [...row.querySelectorAll('button')].find(button => button.textContent === 'View report in parent task')!;
  expect(view).toBeTruthy();
  expect(row.textContent!.split('Verified finding')).toHaveLength(2);
  view.click();
  await waitFor(() => surface.querySelector('[data-parent-event="receipt-event"] .flower-parent-event-disclosure')?.getAttribute('aria-expanded') === 'true');
  if (folded) {
    await waitFor(() => report()?.closest('.flower-turn-row-viewport')?.getAttribute('data-state') === 'open');
    await waitFor(() => document.querySelector('[data-flower-subagent-detail="open"]') === null);
    expect(surface.querySelector('.flower-turn-summary-button')?.getAttribute('aria-expanded')).toBe('true');
    expect(report().closest('[inert], [aria-hidden="true"]')).toBeNull();
    expect(report().getBoundingClientRect().height).toBeGreaterThan(0);
    expect(document.activeElement).toBe(report().querySelector('.flower-parent-event-disclosure'));
  }
});

it('continues parent events by scrolling without a load-more button', async () => {
  await page.viewport(1100, 850);
  const events = { thread_id: 'parent', events: [event('first', 'completed')], first_event_id: 'first', last_event_id: 'last', next_after_event_id: 'first' };
  const parent = thread({ thread_id: 'parent', parent_events: events });
  const initial = liveBootstrap(parent, 1);
  const read = vi.fn(async () => ({ thread_id: 'parent', events: [event('last', 'completed')], first_event_id: 'first', last_event_id: 'last' }));
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [parent]),
    loadThread: vi.fn(async () => ({ ...initial, current: { ...initial.current, parent_events: events } })), readParentEvents: read },
    { focusThreadRequest: { request_id: 'continuous-events', thread_id: 'parent' } });
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="first"]')));
  expect([...surface.querySelectorAll('button')].some(button => button.textContent?.trim() === copy.events.more)).toBe(false);
  const viewport = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
  viewport.scrollTop = viewport.scrollHeight; viewport.dispatchEvent(new Event('scroll'));
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="last"]')));
  expect(read).toHaveBeenCalledTimes(1);
});

it('bounds retained parent events and returns to evicted earlier events', async () => {
  const all = Array.from({ length: 500 }, (_, index) => ({ ...event('receipt-' + index, 'completed'), canonical_ordinal: index * 3 + 1 }));
  const result = (start: number, end: number): FlowerParentEventPage => ({ thread_id: 'parent', first_event_id: all[0].id, last_event_id: all.at(-1)!.id,
    events: all.slice(start, end), ...(start > 0 ? { previous_before_event_id: all[start].id } : {}), ...(end < all.length ? { next_after_event_id: all[end - 1].id } : {}) });
  const host = document.createElement('div'); document.body.append(host);
  const read = vi.fn(async (_thread: string, query: { after_event_id?: string; before_event_id?: string }) => {
    const before = query.before_event_id ? all.findIndex(row => row.id === query.before_event_id) : undefined;
    const start = before !== undefined ? Math.max(0, before - 50) : all.findIndex(row => row.id === query.after_event_id) + 1;
    return result(start, before ?? Math.min(all.length, start + 50));
  });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', page: result(0, 50), read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  for (let index = 0; index < 9; index++) {
    await reading.more();
    expect(reading.events().length).toBeLessThanOrEqual(150);
    expect(reading.gaps()).toHaveLength(0);
  }
  expect(reading.events().at(-1)?.id).toBe(all.at(-1)!.id);
  expect(reading.beforeCursor()).toBe('receipt-350');
  for (let index = 0; index < 7; index++) {
    await reading.previous();
    expect(reading.events().length).toBeLessThanOrEqual(150);
    expect(reading.gaps()).toHaveLength(0);
  }
  expect(reading.events()[0].id).toBe('receipt-0');
  expect(reading.cursor()).toBe('receipt-149');
  const reads = read.mock.calls.length;
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(read).toHaveBeenCalledTimes(reads);
});

it('ignores a superseded parent page after switching threads', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const [id, setID] = createSignal('parent');
  const [source, setSource] = createSignal<FlowerParentEventPage>({ thread_id: 'parent', events: [event('first')], first_event_id: 'first', last_event_id: 'last', next_after_event_id: 'first' });
  let resolve!: (page: FlowerParentEventPage) => void;
  let aborted = false;
  const read = vi.fn((_thread: string, _query: unknown, signal?: AbortSignal) => new Promise<FlowerParentEventPage>(done => { resolve = done; signal?.addEventListener('abort', () => { aborted = true; }); }));
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ get threadID() { return id(); }, get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const pending = reading.more();
  await waitFor(() => read.mock.calls.length === 1);
  setID('other'); setSource({ thread_id: 'other', events: [] });
  resolve({ thread_id: 'parent', events: [event('last')], first_event_id: 'first', last_event_id: 'last' });
  await pending;
  expect(aborted).toBe(true);
  expect(reading.events()).toHaveLength(0);
});

it('keeps an evicted-history tail mounted when an unrelated early receipt updates', async () => {
  const all = Array.from({ length: 400 }, (_, index) => ({ ...event('receipt-' + index, 'completed'), canonical_ordinal: index + 1 }));
  const result = (start: number, end: number): FlowerParentEventPage => ({ thread_id: 'parent', first_event_id: all[0].id, last_event_id: all.at(-1)!.id,
    events: all.slice(start, end), ...(start > 0 ? { previous_before_event_id: all[start].id } : {}), ...(end < all.length ? { next_after_event_id: all[end - 1].id } : {}) });
  const host = document.createElement('div'); document.body.append(host);
  const [source, setSource] = createSignal(result(0, 50));
  const read = vi.fn(async (_thread: string, query: { after_event_id?: string }) => { const start = all.findIndex(row => row.id === query.after_event_id) + 1; return result(start, Math.min(all.length, start + 50)); });
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  for (let i = 0; i < 7; i++) await reading.more();
  setSource({ ...source(), events: source().events.map(event => ({ ...event, admitted: true })) });
  expect(reading.events().map(event => event.id)).toEqual(all.slice(-150).map(event => event.id));
  expect(reading.cursor()).toBe('');
  all.push({ ...event('receipt-400', 'completed'), canonical_ordinal: 401 });
  setSource(result(0, 50));
  expect(reading.events().map(event => event.id)).toEqual(all.slice(250, 400).map(event => event.id));
  expect(reading.cursor()).toBe('receipt-399');
});

it('preserves the visible receipt anchor while prepending by ordinary upward scroll', async () => {
  await page.viewport(1100, 850);
  const all = Array.from({ length: 180 }, (_, i) => ({ ...event('anchor-' + i, 'completed'), canonical_ordinal: i + 1 }));
  const result = (start: number, end: number): FlowerParentEventPage => ({ thread_id: 'parent', events: all.slice(start, end), first_event_id: all[0].id, last_event_id: all.at(-1)!.id,
    ...(start > 0 ? { previous_before_event_id: all[start].id } : {}), ...(end < all.length ? { next_after_event_id: all[end - 1].id } : {}) });
  const events = result(130, 180);
  const parent = thread({ thread_id: 'parent', parent_events: events });
  const initial = liveBootstrap(parent, 1);
  const read = vi.fn(async (_thread: string, query: { before_event_id?: string }) => {
    const end = all.findIndex(event => event.id === query.before_event_id);
    return result(Math.max(0, end - 50), end);
  });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [parent]),
    loadThread: vi.fn(async () => ({ ...initial, current: { ...initial.current, parent_events: events } })), readParentEvents: read },
    { focusThreadRequest: { request_id: 'receipt-anchor', thread_id: 'parent' } });
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="anchor-179"]')));
  const viewport = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
  viewport.style.height = '420px'; viewport.style.maxHeight = '420px'; viewport.style.overflowY = 'auto';
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, bubbles: true }));
  viewport.scrollTop = 200; viewport.dispatchEvent(new Event('scroll'));
  const bounds = viewport.getBoundingClientRect();
  const anchor = [...viewport.querySelectorAll<HTMLElement>('[data-parent-event]')].find(row => row.getBoundingClientRect().top >= bounds.top)!;
  const top = anchor.getBoundingClientRect().top;
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="anchor-80"]')));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(anchor.isConnected).toBe(true);
  expect(Math.abs(anchor.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0]).toMatchObject(['parent', {before_event_id: 'anchor-130'}, expect.any(AbortSignal)]);
});

it('keeps the child destination hidden until receipt alignment finishes', async () => {
  await page.viewport(1100, 850);
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research' });
  const parentEvents = { thread_id: 'parent', events: [event('open-child', 'completed')], first_event_id: 'open-child', last_event_id: 'open-child' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: parentEvents });
  const initial = liveBootstrap(parent, 1);
  const first = { ...event('child-first', 'completed'), parent_thread_id: 'child', canonical_ordinal: 1 };
  const last = { ...event('child-last', 'completed'), parent_thread_id: 'child', canonical_ordinal: 1000 };
  const childEvents = { thread_id: 'child', leaf_id: 'child-leaf', events: [first], first_event_id: first.id, last_event_id: last.id, next_after_event_id: first.id };
  let finish!: (page: FlowerParentEventPage) => void;
  const read = vi.fn(() => new Promise<FlowerParentEventPage>(resolve => { finish = resolve; }));
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent],
    loadHistory: async () => ({ ...initial, current: { ...initial.current, parent_events: parentEvents } }),
    readParentEvents: read,
    loadSubagentDetail: async () => ({ summary: child, current: { thread_id: 'child', view_version: 1,
      activity: 'idle', last_outcome: 'completed', items: [{ id: 'child-text', kind: 'assistant', turn_id: 'child-turn', run_id: 'child-run',
        ordinal: 1, canonical_ordinal: 950, text: 'The final child message' }], parent_events: childEvents },
      window: { first_item_id: 'child-text', last_item_id: 'child-text', has_before: true, has_after: false } }),
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'child-receipt-observer', summaries: [parent] };
      await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', () => resolve(), { once: true }); });
    },
  }, { focusThreadRequest: { request_id: 'child-receipt-readiness', thread_id: 'parent' } });
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="open-child"] button.flower-parent-event-source')));
  surface.querySelector<HTMLButtonElement>('[data-parent-event="open-child"] button.flower-parent-event-source')!.click();
  await waitFor(() => read.mock.calls.length === 1 && Boolean(document.querySelector('[data-flower-message-id="child-text"]')));
  const message = document.querySelector<HTMLElement>('[data-flower-message-id="child-text"]')!;
  const viewport = document.querySelector<HTMLElement>('.flower-subagent-detail-transcript')!;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(message.checkVisibility({ visibilityProperty: true })).toBe(false);
  expect(message.closest('[inert]')).not.toBeNull();
  expect(viewport.getAttribute('aria-busy')).toBe('true');
  finish({ ...childEvents, events: [last], next_after_event_id: undefined, previous_before_event_id: last.id });
  await waitFor(() => message.checkVisibility({ visibilityProperty: true }) && !message.closest('[inert]'));
  expect(message.isConnected).toBe(true);
  expect(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight).toBeLessThanOrEqual(1);
  const top = message.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(Math.abs(message.getBoundingClientRect().top - viewport.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
});

it.each(['complete', 'close'] as const)('owns child destination body reads through %s', async (outcome) => {
  await page.viewport(1100, 850);
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research' });
  const parentEvents = { thread_id: 'parent', events: [event('open-child', 'completed')], first_event_id: 'open-child', last_event_id: 'open-child' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: parentEvents });
  const initial = liveBootstrap(parent, 1);
  const item: FlowerRuntimeCurrentItem = { id: 'child-body', kind: 'assistant', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1,
    text: 'The com', body: { field: 'content', source_id: 'child-body', bytes: 23, preview_bytes: 7 } };
  let finish!: (item: FlowerRuntimeCurrentItem) => void;
  let bodySignal: AbortSignal | undefined;
  const read = vi.fn((_thread: string, _item: string, signal: AbortSignal) => {
    bodySignal = signal;
    return new Promise<FlowerRuntimeCurrentItem>(resolve => { finish = resolve; });
  });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent],
    loadHistory: async () => ({ ...initial, current: { ...initial.current, parent_events: parentEvents } }),
    loadHistoryItem: read,
    loadSubagentDetail: async () => ({ summary: child, current: { thread_id: 'child', view_version: 1,
      activity: 'idle', last_outcome: 'completed', items: [item] },
      window: { first_item_id: item.id, last_item_id: item.id, has_before: false, has_after: false } }),
  }, { focusThreadRequest: { request_id: 'child-body-readiness-' + outcome, thread_id: 'parent' } });
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="open-child"] button.flower-parent-event-source')));
  surface.querySelector<HTMLButtonElement>('[data-parent-event="open-child"] button.flower-parent-event-source')!.click();
  await waitFor(() => read.mock.calls.length === 1);
  expect(read.mock.calls[0].slice(0, 2)).toEqual(['child', item.id]);
  expect(bodySignal?.aborted).toBe(false);
  const panel = document.querySelector<HTMLElement>('[data-flower-subagent-detail="open"]')!;
  const message = panel.querySelector<HTMLElement>('[data-flower-message-id="child-body"]')!;
  expect(message.checkVisibility({ visibilityProperty: true })).toBe(false);
  expect(message.closest('[inert]')).not.toBeNull();
  if (outcome === 'close') {
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await waitFor(() => bodySignal?.aborted === true);
  }
  finish({ ...item, body: undefined, text: 'The complete child body' });
  if (outcome === 'complete') {
    await waitFor(() => Boolean(panel.textContent?.includes('The complete child body')) && message.checkVisibility({ visibilityProperty: true }) && !message.closest('[inert]'));
    expect(panel.querySelector('.flower-subagent-detail-loading')).toBeNull();
  } else {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await waitFor(() => document.querySelector('[data-flower-subagent-detail="open"]') === null);
  }
  expect(read).toHaveBeenCalledTimes(1);
});

it('shows child receipt failure outside the hidden preparing transcript', async () => {
  await page.viewport(1100, 850);
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research' });
  const parentEvents = { thread_id: 'parent', events: [event('open-child', 'completed')], first_event_id: 'open-child', last_event_id: 'open-child' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: parentEvents });
  const initial = liveBootstrap(parent, 1);
  const first = { ...event('child-first', 'completed'), parent_thread_id: 'child', canonical_ordinal: 1 };
  const read = vi.fn(async () => { throw Object.assign(new Error('Read denied'), { status: 403 }); });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent],
    loadHistory: async () => ({ ...initial, current: { ...initial.current, parent_events: parentEvents } }),
    readParentEvents: read,
    loadSubagentDetail: async () => ({ summary: child, current: { thread_id: 'child', view_version: 1, activity: 'idle',
      items: [{ id: 'child-text', kind: 'assistant', turn_id: 'child-turn', run_id: 'child-run', ordinal: 1, canonical_ordinal: 950, text: 'A child message' }],
      parent_events: { thread_id: 'child', leaf_id: 'leaf', events: [first], first_event_id: first.id, last_event_id: 'last', next_after_event_id: first.id } },
      window: { first_item_id: 'child-text', last_item_id: 'child-text', has_before: true, has_after: false } }),
  }, { focusThreadRequest: { request_id: 'child-receipt-failure', thread_id: 'parent' } });
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="open-child"] button.flower-parent-event-source')));
  surface.querySelector<HTMLButtonElement>('[data-parent-event="open-child"] button.flower-parent-event-source')!.click();
  await waitFor(() => read.mock.calls.length === 1 && Boolean(document.querySelector('[data-flower-subagent-detail="open"] .flower-parent-event-reading')));
  const notice = document.querySelector<HTMLElement>('[data-flower-subagent-detail="open"] .flower-parent-event-reading')!;
  expect(notice.checkVisibility({ visibilityProperty: true })).toBe(true);
  expect(notice.closest('[inert]')).toBeNull();
  expect(notice.textContent).toContain(copy.events.readFailed);
});

it('reads nested child reports with the child owner and cancels them when its panel closes', async () => {
  await page.viewport(1100, 850);
  const child = subagentSummary({ parent_thread_id: 'parent', thread_id: 'child', task_name: 'Research' });
  const parentEvents = { thread_id: 'parent', events: [event('open-child', 'completed')], first_event_id: 'open-child', last_event_id: 'open-child' };
  const parent = thread({ thread_id: 'parent', subagents: [child], parent_events: parentEvents });
  const initial = liveBootstrap(parent, 1);
  const receipt = { ...event('nested-report'), parent_thread_id: 'child', source_thread_id: 'grandchild' };
  const childEvents = { thread_id: 'child', events: [receipt], first_event_id: receipt.id, last_event_id: receipt.id };
  let detailSignal: AbortSignal | undefined;
  const read = vi.fn(async (threadID: string, _query: unknown, signal?: AbortSignal) => {
    expect(threadID).toBe('child');
    detailSignal = signal;
    return new Promise<FlowerParentEventPage>((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [parent],
    loadThread: async () => ({ ...initial, current: { ...initial.current, parent_events: parentEvents } }),
    readParentEvents: read,
    loadSubagentDetail: async () => ({ summary: child, current: { thread_id: 'child', view_version: 1,
      activity: 'idle', last_outcome: 'completed', items: [], parent_events: childEvents } }),
  }, { focusThreadRequest: { request_id: 'nested-receipt', thread_id: 'parent' } });
  await waitFor(() => Boolean(surface.querySelector('[data-parent-event="open-child"] button.flower-parent-event-source')));
  surface.querySelector<HTMLButtonElement>('[data-parent-event="open-child"] button.flower-parent-event-source')!.click();
  await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-detail="open"] [data-parent-event="nested-report"]')));
  const panel = document.querySelector<HTMLElement>('[data-flower-subagent-detail="open"]')!;
  expect(read).not.toHaveBeenCalled();
  panel.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure')!.click();
  await waitFor(() => read.mock.calls.length === 1);
  expect(detailSignal?.aborted).toBe(false);
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await waitFor(() => document.querySelector('[data-flower-subagent-detail="open"]') === null);
  await waitFor(() => detailSignal?.aborted === true);
});

it('revalidates retained receipt status outside the default page when its source advances', async () => {
  const all = Array.from({ length: 250 }, (_, i) => ({ ...event('receipt-' + i, 'completed'), canonical_ordinal: i + 1 }));
  let leaf = 'leaf-1';
  const result = (values: typeof all): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: leaf,
    first_event_id: all[0].id, last_event_id: all.at(-1)!.id, events: values,
    ...(values[0]?.id !== all[0].id ? { previous_before_event_id: values[0].id } : {}),
    ...(values.at(-1)?.id !== all.at(-1)!.id ? { next_after_event_id: values.at(-1)!.id } : {}) });
  const initial = result(all.slice(0, 50));
  const [source, setSource] = createSignal(initial);
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string; after_event_id?: string; after_ordinal?: number; before_ordinal?: number; limit?: number }) => {
    expect(query.leaf_id).toBe(leaf);
    if (query.after_ordinal !== undefined) return result(all.filter(item => item.canonical_ordinal > query.after_ordinal!
      && (!query.before_ordinal || item.canonical_ordinal < query.before_ordinal)).slice(-query.limit!));
    const start = all.findIndex(item => item.id === query.after_event_id) + 1;
    return result(all.slice(start, start + 50));
  });
  const host = document.createElement('div'); document.body.append(host);
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  for (let i = 0; i < 4; i++) await reading.more();
  expect(reading.events().map(item => item.id)).toEqual(all.slice(100).map(item => item.id));
  all[200] = { ...all[200], admitted: true };
  leaf = 'leaf-2'; setSource(result(all.slice(0, 50)));
  await waitFor(() => reading.events().find(item => item.id === 'receipt-200')?.admitted === true);
  expect(reading.events().map(item => item.id)).toEqual(all.slice(100).map(item => item.id));
  expect(read.mock.calls.filter(([, query]) => query.leaf_id === 'leaf-2')).toHaveLength(2);
});

it('finishes an accepted receipt refresh while newer source notifications coalesce', async () => {
  const all = Array.from({ length: 60 }, (_, i) => ({ ...event('coalesce-' + i, 'completed'), canonical_ordinal: i + 1 }));
  let release!: () => void;
  const result = (leaf: string, values = all): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: leaf,
    first_event_id: all[0].id, last_event_id: all.at(-1)!.id, events: values,
    ...(values.at(-1)?.id !== all.at(-1)!.id ? { next_after_event_id: values.at(-1)!.id } : {}) });
  const [source, setSource] = createSignal(result('leaf-1'));
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string; limit?: number }) => {
    if (query.leaf_id === 'leaf-2' && query.limit !== 1) await new Promise<void>(resolve => { release = resolve; });
    return result(query.leaf_id!, all.map(value => ({ ...value, admitted: true })).slice(0, query.limit ?? all.length));
  });
  const host = document.createElement('div'); document.body.append(host);
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  setSource(result('leaf-2', all.slice(0, 10)));
  await waitFor(() => read.mock.calls.length === 1);
  for (let i = 3; i <= 10; i++) setSource(result('leaf-' + i, all.slice(0, 10).map(value => ({ ...value, admitted: true }))));
  expect(read).toHaveBeenCalledTimes(1);
  release();
  await waitFor(() => read.mock.calls.length === 2 && reading.events().every(value => value.admitted));
  expect(read.mock.calls.map(([, query]) => query.leaf_id)).toEqual(['leaf-2', 'leaf-2']);
  expect(read.mock.calls[1][1]).toMatchObject({ action: 'list', limit: 1 });
  expect(reading.events()).toHaveLength(60);
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(read).toHaveBeenCalledTimes(2);
});

it('drops replaced-path receipts when the first receipt identity stays the same', async () => {
  const first = { ...event('common', 'completed'), canonical_ordinal: 1 };
  const old = { ...event('old', 'completed'), canonical_ordinal: 10 };
  const next = { ...event('replacement', 'completed'), canonical_ordinal: 10 };
  const pageOf = (leaf: string, last: FlowerParentEvent, complete = false): FlowerParentEventPage => ({
    thread_id: 'parent', leaf_id: leaf, first_event_id: first.id, last_event_id: last.id,
    events: complete ? [first, last] : [first], ...(complete ? {} : { next_after_event_id: first.id }),
  });
  const [source, setSource] = createSignal(pageOf('old-leaf', old, true));
  const read = vi.fn(async () => pageOf('replacement-leaf', next, true));
  const host = document.createElement('div'); document.body.append(host);
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  setSource(pageOf('replacement-leaf', next));
  await waitFor(() => read.mock.calls.length === 1 && !reading.events().some(value => value.id === old.id));
  expect(reading.events().map(value => value.id)).toEqual([first.id, next.id]);
  expect(reading.cursor()).toBe('');
  expect(reading.beforeCursor()).toBe('');
});

it('does not resurrect evicted receipts when navigation overtakes a retained refresh', async () => {
  const all = Array.from({ length: 300 }, (_, i) => ({ ...event('race-' + i, 'completed'), canonical_ordinal: i + 1 }));
  const pageOf = (leaf: string, values: typeof all): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: leaf,
    first_event_id: all[0].id, last_event_id: all.at(-1)!.id, events: values,
    ...(values.length && values[0].id !== all[0].id ? { previous_before_event_id: values[0].id } : {}),
    ...(values.length && values.at(-1)!.id !== all.at(-1)!.id ? { next_after_event_id: values.at(-1)!.id } : {}) });
  const [source, setSource] = createSignal(pageOf('first', all.slice(0, 100)));
  let release!: () => void;
  let held = false;
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string; after_event_id?: string; after_ordinal?: number; before_ordinal?: number; limit?: number }) => {
    if (query.after_ordinal !== undefined) {
      if (!held) { held = true; await new Promise<void>(resolve => { release = resolve; }); }
      return pageOf(query.leaf_id!, all.filter(value => value.canonical_ordinal > query.after_ordinal!
        && value.canonical_ordinal < query.before_ordinal!).slice(-query.limit!));
    }
    const start = all.findIndex(value => value.id === query.after_event_id) + 1;
    return pageOf(query.leaf_id!, all.slice(start, start + 50));
  });
  const host = document.createElement('div'); document.body.append(host);
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await reading.more();
  setSource(pageOf('second', all.slice(0, 100)));
  await waitFor(() => held);
  await reading.more();
  const navigated = reading.events().map(value => value.id);
  expect(navigated).toEqual(all.slice(50, 200).map(value => value.id));
  release();
  await waitFor(() => read.mock.calls.filter(([, query]) => query.after_ordinal !== undefined).length === 2);
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(reading.events().map(value => value.id)).toEqual(navigated);
  expect(reading.events()).toHaveLength(150);
});

it('does not resurrect replacement identities from an interval evicted during refresh', async () => {
  const all = Array.from({ length: 300 }, (_, i) => ({ ...event('race-' + i, 'completed'), canonical_ordinal: i + 1 }));
  const pageOf = (leaf: string, values: typeof all): FlowerParentEventPage => ({ thread_id: 'parent', leaf_id: leaf,
    first_event_id: all[0].id, last_event_id: all.at(-1)!.id, events: values,
    ...(values.length && values[0].id !== all[0].id ? { previous_before_event_id: values[0].id } : {}),
    ...(values.length && values.at(-1)!.id !== all.at(-1)!.id ? { next_after_event_id: values.at(-1)!.id } : {}) });
  const [source, setSource] = createSignal(pageOf('first', all.slice(0, 100)));
  let release!: () => void;
  let held = false;
  const read = vi.fn(async (_thread: string, query: { leaf_id?: string; after_event_id?: string; after_ordinal?: number; before_ordinal?: number; limit?: number }) => {
    if (query.after_ordinal !== undefined) {
      if (!held) { held = true; await new Promise<void>(resolve => { release = resolve; }); }
      return pageOf(query.leaf_id!, all.filter(value => value.canonical_ordinal > query.after_ordinal!
        && value.canonical_ordinal < query.before_ordinal!).slice(-query.limit!));
    }
    const start = all.findIndex(value => value.id === query.after_event_id) + 1;
    return pageOf(query.leaf_id!, all.slice(start, start + 50));
  });
  const host = document.createElement('div'); document.body.append(host);
  let reading!: ReturnType<typeof createParentEventReading>;
  const dispose = render(() => { reading = createParentEventReading({ threadID: 'parent', get page() { return source(); }, read }); return null; }, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await reading.more();
  for (let i = 1; i < 50; i++) all[i] = { ...all[i], id: 'replacement-' + i };
  setSource(pageOf('second', all.slice(0, 1)));
  await waitFor(() => held);
  await reading.more();
  const navigated = reading.events().map(value => value.id);
  expect(navigated).toEqual(all.slice(50, 200).map(value => value.id));
  release();
  await waitFor(() => read.mock.calls.filter(([, query]) => query.after_ordinal !== undefined).length === 2);
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(reading.events().map(value => value.id)).toEqual(navigated);
  expect(reading.events()).toHaveLength(150);
});
