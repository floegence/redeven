import { batch, createComputed, createMemo, createSignal, onCleanup, untrack, type Accessor } from 'solid-js';
import { readPresentationValue } from './presentationIdentity';
import type { FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { HistoryReadingGap } from './historyReadingWindow';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import type { FlowerTurnProcess, FlowerTurnProcessProjection } from './flowerTurnPresentation';
import type { FlowerToolSequenceMember, FlowerToolSequenceProjection } from './flowerToolSequences';

// A document projection changes when rows arrive, while its reactive thread
// owner usually stays the same. Publish that identity before notifying the
// mounted document, instead of marking every row's memo chain pending first.
export function createFlowerValueSubscription<T>(source: Accessor<T>): Accessor<T> {
  const [value, publish] = createSignal<T>(untrack(source));
  createComputed(() => { const next = source(); publish(() => next); });
  return value;
}

// These are mounted presentation subscriptions, not another transcript. Publish
// only changed keyed values: a memo over a whole map still marks every descendant
// pending before equality is known, including all retained offscreen Markdown.
export function createFlowerKeyedSubscriptions<T>(source: Accessor<ReadonlyMap<string, T>>, equals: (a: T | undefined, b: T | undefined) => boolean = Object.is, retainRemoved = false) {
  return createProjectedSubscriptions<T, T>(source, (_key, value) => value, equals, retainRemoved);
}

function createProjectedSubscriptions<Input, T>(source: Accessor<ReadonlyMap<string, Input>>,
  project: (key: string, value: Input | undefined, previous: T | undefined) => T | undefined,
  equals: (before: T | undefined, after: T | undefined) => boolean = Object.is, retainRemoved = false) {
  const listeners = new Map<string, { read: Accessor<T | undefined>; write: (value: Input | undefined) => void; users: number }>();
  const current = createMemo(source);
  let previous: ReadonlyMap<string, Input> = new Map();
  createComputed(() => {
    const values = current();
    untrack(() => batch(() => {
      // Optional facts often cover only a few of thousands of mounted rows.
      // Visit their source keys instead of broadcasting absence to every row.
      if (values.size + previous.size < listeners.size) {
        for (const [key, value] of values) if (!previous.has(key) || !Object.is(previous.get(key), value)) listeners.get(key)?.write(value);
        if (!retainRemoved) for (const key of previous.keys()) if (!values.has(key)) listeners.get(key)?.write(undefined);
      } else {
        for (const [key, listener] of listeners) if (!retainRemoved || values.has(key)) listener.write(values.get(key));
      }
    }));
    previous = values;
  });
  return (key: string): Accessor<T | undefined> => {
    let listener = listeners.get(key);
    if (!listener) {
      const [read, set] = createSignal<T | undefined>(undefined, { equals: false });
      let input: Input | undefined;
      let published: T | undefined;
      listener = { read, write: value => {
        if (Object.is(input, value)) return;
        input = value;
        const next = project(key, value, published);
        if (equals(published, next)) return;
        published = next;
        set(() => next);
      }, users: 0 };
      listener.write(untrack(current).get(key));
      listeners.set(key, listener);
    }
    const subscribed = listener;
    subscribed.users++;
    onCleanup(() => { if (--subscribed.users === 0) listeners.delete(key); });
    return subscribed.read;
  };
}

export function createFlowerEntrySubscriptions(entries: Accessor<readonly FlowerTimelineEntry[]>) {
  // The keyed DOM list disposes departed rows. Keep their last renderable
  // value until disposal, since synchronous publication precedes list removal.
  return createFlowerKeyedSubscriptions(() => new Map(entries().map(entry => [entry.key, entry])), Object.is, true);
}

export function createFlowerSequenceSubscriptions(projection: Accessor<FlowerToolSequenceProjection>) {
  return createFlowerKeyedSubscriptions<FlowerToolSequenceMember>(() => projection().members);
}

export function createFlowerFinalAnswerActionSubscriptions(
  thread: Accessor<Pick<FlowerThreadSnapshot, 'thread_id' | 'turns'> | null | undefined>,
  boundary: 'first' | 'last' = 'last',
) {
  const subscribe = createFlowerKeyedSubscriptions(() => {
    const current = thread();
    const items = new Map<string, true>();
    for (const turn of readPresentationValue(current?.turns ?? [])) if (turn.final_boundary_complete) {
      const id = boundary === 'first' ? turn.final_item_ids[0] : turn.final_item_ids.at(-1);
      if (id) items.set(JSON.stringify([current!.thread_id, turn.turn_id, turn.run_id, id]), true);
    }
    return items;
  });
  return (threadID: string | undefined, turnID: string | undefined, runID: string | undefined, itemID: string) =>
    subscribe(JSON.stringify([threadID, turnID, runID, itemID]));
}

type ProcessRow = Readonly<{
  turnID: string;
  process: boolean;
  disclosure: FlowerTurnProcess['disclosure'];
  interleavedInputs: boolean;
  historical: boolean;
  immediateMotion: boolean;
  outcome?: NonNullable<FlowerTurnProcess['turn']>['outcome'];
  failureRunID?: string;
  summary?: FlowerTurnProcess;
}>;
export function createFlowerProcessSubscriptions(projection: Accessor<FlowerTurnProcessProjection>) {
  const motionEdges = new WeakMap<FlowerTurnProcess, ReadonlySet<string>>();
  const immediateMotionFor = (group: FlowerTurnProcess, key: string) => {
    const edge = 12;
    if (group.disclosure === 'none' || group.processKeys.length <= edge * 2) return false;
    let edges = motionEdges.get(group);
    if (!edges) {
      edges = new Set([...group.processKeys.slice(0, edge), ...group.processKeys.slice(-edge)]);
      motionEdges.set(group, edges);
    }
    return !edges.has(key);
  };
  return createProjectedSubscriptions<FlowerTurnProcess, ProcessRow>(() => projection().rows, (key, group, prior) => {
    if (!group) return undefined;
    const process = group.processMembers.has(key), historical = Boolean(group.turn?.ended_at);
    const immediateMotion = process && immediateMotionFor(group, key);
    const outcome = group.terminalKey === key ? group.turn?.outcome : undefined;
    const failureRunID = group.terminalKey === key && group.turn?.has_failure ? group.turn.run_id : undefined;
    const summary = group.summaryKey === key && group.turn?.kind !== 'context_compaction' ? group : undefined;
    return prior && prior.turnID === group.turnID && prior.process === process && prior.disclosure === group.disclosure
      && prior.interleavedInputs === group.interleavedInputs && prior.historical === historical && prior.immediateMotion === immediateMotion && prior.outcome === outcome && prior.failureRunID === failureRunID && prior.summary === summary
      ? prior : { turnID: group.turnID, process, disclosure: group.disclosure,
        interleavedInputs: group.interleavedInputs, historical, immediateMotion, outcome, failureRunID, summary };
  });
}

export function createFlowerMembershipSubscriptions(keys: Accessor<ReadonlySet<string>>) {
  return createFlowerKeyedSubscriptions(() => new Map([...keys()].map(key => [key, true] as const)));
}

export function createFlowerTurnEndSubscriptions(thread: Accessor<Pick<FlowerThreadSnapshot, 'thread_id' | 'turns'> | null | undefined>) {
  const subscribe = createFlowerKeyedSubscriptions(() => {
    const current = thread();
    return new Map(readPresentationValue(current?.turns ?? []).map(turn => [JSON.stringify([current!.thread_id, turn.turn_id]), turn.ended_at]));
  });
  return (threadID: string | undefined, turnID: string | undefined) => subscribe(JSON.stringify([threadID, turnID]));
}

// One bounded index per reading window; mounted rows subscribe only to their
// own gap. Streaming text never invalidates every row's gap lookup.
export function createFlowerHistoryGapSubscriptions(entries: Accessor<readonly FlowerTimelineEntry[]>, gaps: Accessor<readonly HistoryReadingGap[]>) {
  type Gap = Readonly<{ gap: HistoryReadingGap; entryKey: string; nested: boolean }>;
  const current = createMemo(() => {
    const missing = new Map(gaps().map(gap => [gap.afterID, gap]));
    const result = new Map<string, Gap>();
    if (missing.size) for (const entry of entries()) {
      if (entry.type !== 'message' || result.has(entry.message.id)) continue;
      const gap = missing.get(entry.message.id);
      if (gap) result.set(entry.message.id, { gap, entryKey: entry.key,
        nested: entry.blocks.some(block => block.type === 'activity' || block.type === 'content' && block.block_type === 'thinking') });
    }
    return result;
  });
  return { subscribe: createFlowerKeyedSubscriptions(current, (a, b) => a === b || Boolean(a && b
    && a.entryKey === b.entryKey && a.nested === b.nested && a.gap.beforeID === b.gap.beforeID
    && a.gap.afterID === b.gap.afterID && a.gap.first === b.gap.first && a.gap.last === b.gap.last
    && a.gap.height === b.gap.height && a.gap.folded === b.gap.folded && a.gap.requestGap === b.gap.requestGap
    && a.gap.sequence?.turnID === b.gap.sequence?.turnID && a.gap.sequence?.runID === b.gap.sequence?.runID)),
    sequences: createMemo(() => new Map([...current().values()].filter(value => value.gap.sequence).map(value => [value.entryKey, value.gap]))),
    outlines: createMemo(() => new Map([...current().values()].filter(value => value.gap.outline).map(value => [value.entryKey, value.gap]))),
    breaks: createMemo(() => new Set([...current().values()].map(value => value.entryKey))) };
}
