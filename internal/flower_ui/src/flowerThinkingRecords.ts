import type { FlowerChatMessage, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import type { ReadingNode, ReadingVersion } from './flowerReadingDocument';
import { readPresentationValue } from './presentationIdentity';
import { recordedThinkingTiming } from './thinkingTiming';

type Timing = FlowerChatMessage['thinking_timing'];
type Source = Readonly<{ id: string; bytes: number; reading?: ReadingVersion }>;
export type ThinkingRecord = Readonly<{ duration?: number; sources?: readonly Source[] }>;
type Records = { before?: ThinkingRecord; after?: ThinkingRecord };
export type ThinkingRecords = ReadonlyMap<string, Records>;
const empty: ThinkingRecords = new Map();
type Scope = Pick<FlowerChatMessage, 'turn_id' | 'run_id' | 'logical_request_id' | 'attempt_epoch'>;

// Measure only observed intervals. Gaps between sources are not compute time.
function summarize(sources: ReadonlyMap<string, Timing>): ThinkingRecord {
  const intervals: [number, number][] = [];
  for (const timing of sources.values()) {
    if (timing?.source !== 'runtime' || !Number.isSafeInteger(timing.started_at_ms) || timing.started_at_ms <= 0
      || !timing.ended_at_ms || !Number.isSafeInteger(timing.ended_at_ms) || timing.ended_at_ms <= timing.started_at_ms) return {};
    intervals.push([timing.started_at_ms, timing.ended_at_ms]);
  }
  let end = 0, duration = 0;
  for (const [first, last] of intervals.sort((a, b) => a[0] - b[0])) {
    duration += Math.max(0, last - Math.max(first, end));
    end = Math.max(last, end);
  }
  return { duration };
}

// Decorate existing tool occurrences without adding messages or group members.
// An unknown page edge cannot prove a complete reasoning interval.
function collect(missingBefore: boolean) {
  const result = new Map<string, Records>();
  const pending = new Map<string, Timing>();
  const details = new Map<string, Source>();
  let previous: string | undefined, prior: Scope | undefined;
  let incomplete = missingBefore;
  function boundary(tool?: string, gap = false) {
    const owner = tool ?? previous;
    if (owner && pending.size && !incomplete && !gap) {
      const pair = result.get(owner) ?? {};
      const timing = summarize(pending);
      pair[tool ? 'before' : 'after'] = details.size ? { ...timing, sources: [...details.values()] } : timing;
      result.set(owner, pair);
    }
    pending.clear();
    details.clear();
    previous = tool;
    incomplete = gap;
  }
  return {
    result, boundary,
    enter(scope: Scope) {
      if (prior && (prior.turn_id !== scope.turn_id || prior.run_id !== scope.run_id
        || prior.logical_request_id !== scope.logical_request_id || prior.attempt_epoch !== scope.attempt_epoch)) boundary();
      prior = scope;
      if (scope.turn_id && scope.run_id) return true;
      boundary();
      return false;
    },
    thought(id: string, timing: Timing, bytes?: number, reading?: ReadingVersion) {
      pending.set(id, timing);
      if (id && bytes && Number.isSafeInteger(bytes) && bytes > 0) details.set(id, { id, bytes, reading });
    },
  };
}

export function readingThinkingRecords(rows: readonly ReadingNode[], before: boolean, after: boolean, page?: Omit<ReadingVersion, 'revision'>): ThinkingRecords {
  if (!rows.some(node => node.item?.kind === 'thinking')) return empty;
  const records = collect(before);
  for (const node of rows) {
    if (!records.enter(node)) continue;
    if (node.item?.kind === 'thinking') {
      const pin = page && Number.isSafeInteger(page.generation) && page.generation > 0 && Number.isSafeInteger(node.revision) && node.revision > 0
        ? { ...page, revision: node.revision } : undefined;
      records.thought(node.key.id, recordedThinkingTiming(node.item), pin && node.item.thinking_detail_bytes, pin);
    } else records.boundary(node.tool && node.tool.name !== 'user_ask' ? node.key.id : undefined);
  }
  records.boundary(undefined, after);
  return records.result;
}

export function currentThinkingRecords(thread: FlowerThreadSnapshot, breaks?: ReadonlySet<string>): ThinkingRecords {
  // As in the timeline, membership replacement owns structural changes. An
  // append to the live text source cannot affect a settled record.
  const messages = readPresentationValue(thread.messages);
  if (!messages.some(message => message.blocks?.length === 1 && message.blocks[0].type === 'thinking' && !message.live)) return empty;
  const window = thread.history_window;
  const records = collect(Boolean(window?.has_before));
  const before = new Set(window?.sequence_gaps?.map(gap => gap.after_id));
  const after = new Set(window?.sequence_gaps?.map(gap => gap.before_id));
  for (const { anchor } of thread.timeline_decorations ?? []) {
    (anchor.edge === 'before' ? before : after).add(anchor.message_id);
  }
  // The ordinary transcript also interleaves separately delivered receipts
  // and compactions at their canonical positions. Never pair across one.
  const fences = [...(thread.parent_events?.events ?? []), ...(thread.context_compactions ?? [])]
    .map(event => event.canonical_ordinal).filter((n): n is number => n !== undefined).sort((a, b) => a - b);
  let fence = 0;
  const ordered = messages.every((message, i) => !i || (message.canonical_ordinal ?? Infinity) >= (messages[i - 1].canonical_ordinal ?? Infinity));
  for (const message of ordered ? messages : [...messages].sort((a, b) => (a.canonical_ordinal ?? Infinity) - (b.canonical_ordinal ?? Infinity))) {
    while (fence < fences.length && fences[fence] <= (message.canonical_ordinal ?? Infinity)) {
      records.boundary();
      fence++;
    }
    if (before.has(message.id) || breaks?.has(message.id)) records.boundary(undefined, true);
    if (message.role !== 'assistant' || message.thread_id !== thread.thread_id || !records.enter(message)) {
      records.boundary();
      continue;
    }
    // Mixed blocks stay entirely on the prose path. No access to reasoning
    // text, body locators, signatures or token estimates is needed here.
    const block = message.blocks?.length === 1 ? message.blocks[0] : undefined;
    if (block?.type === 'thinking' && !message.content) {
      if (message.live || message.status !== 'complete') records.boundary(undefined, true);
      else records.thought(message.id, message.thinking_timing, message.canonical_ordinal ? message.thinking_detail_bytes : undefined);
    } else if (block?.type === 'activity-timeline' && block.thread_id === thread.thread_id
      && block.turn_id === message.turn_id && block.run_id === message.run_id && block.items.length) {
      for (const item of block.items) {
        records.boundary((item.kind === 'tool' || item.kind === 'hosted_tool') && item.tool_name !== 'user_ask'
          ? flowerActivityIdentity({ threadID: block.thread_id, turnID: block.turn_id, runID: block.run_id, itemID: item.item_id }) : undefined);
      }
    } else records.boundary();
    if (after.has(message.id)) records.boundary(undefined, true);
  }
  records.boundary(undefined, Boolean(window?.has_after || thread.status === 'running'));
  return records.result.size ? records.result : empty;
}
