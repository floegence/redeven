import { historicalToolName } from './historicalToolName';
import { isPresentedToolFailure } from './computerActivityOutcome';
import { createComputed, createMemo, createSignal, mapArray, untrack, type Accessor } from 'solid-js';
import { readPresentationValue } from './presentationIdentity';
import type { FlowerContextCompaction, FlowerRuntimeTurn } from './contracts/flowerSurfaceContracts';
import type { HistoryReadingGap } from './historyReadingWindow';
import type { FlowerRenderableMessageBlock, FlowerTimelineEntry } from './flowerTimelineProjection';
import type { FlowerTurnDisclosurePolicy } from './flowerTurnPresentation';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';

type SequenceNode = Readonly<{
  key: string;
  entryKey: string;
  scope: string;
  turnID?: string;
  kind: 'tool' | 'thinking' | 'subagent_event';
  label?: string;
  active: boolean;
  failed: boolean;
  readFailure?: string;
  uncertain?: boolean;
}>;

type SequenceToken = SequenceNode | { outputScope: string; contentKey: string } | { gap: true } | { continuity: HistoryReadingGap } | null;
type MessageEntry = Extract<FlowerTimelineEntry, { type: 'message' }>;
const sequenceInputs = new WeakMap<FlowerToolSequence, Readonly<{ nodes: readonly SequenceNode[]; entries: readonly FlowerTimelineEntry[]; settled: boolean; trailing: boolean }>>();

const sequenceBoundaryToolNames = new Set(['user_ask']);
const sequenceableParentEventKinds = new Set(['report', 'completed', 'failed', 'cancelled', 'interrupted', 'timed_out']);

function isSequenceTool(toolName: string | undefined): boolean {
  return !sequenceBoundaryToolNames.has(historicalToolName(toolName ?? ''));
}

export type FlowerToolSequence = Readonly<{
  key: string;
  nodeKeys: readonly string[];
  entryKeys: readonly string[];
  countsComplete: boolean;
  firstCanonicalOrdinal?: number;
  lastCanonicalOrdinal?: number;
  firstMessageID?: string;
  lastMessageID?: string;
  missingBefore: boolean;
  missingAfter: boolean;
  missingItemAfter?: string;
  missingItemBefore?: string;
  toolCount: number;
  latestToolLabel?: string;
  failedCount: number;
  uncertainCount: number;
  failedSubagentEventCount: number;
  subagentEventCount: number;
  runningCount: number;
  disclosure: FlowerTurnDisclosurePolicy;
  followingContentKeys: readonly string[];
}>;
export type FlowerToolSequenceMember = Readonly<{ group: FlowerToolSequence; first: boolean; last: boolean }>;
export type FlowerToolSequenceProjection = Readonly<{
  groups: ReadonlyMap<string, FlowerToolSequence>;
  members: ReadonlyMap<string, FlowerToolSequenceMember>;
  continuingEntries: ReadonlySet<string>;
  headerKeys: ReadonlySet<string>;
}>;

type SequenceTurn = Pick<FlowerRuntimeTurn, 'turn_id' | 'run_id' | 'outcome' | 'ended_at'>;

// Tool grouping consumes identity and settlement, not growing prose membership.
// Keep that dependency narrow so an intermediate-item update does not revisit
// every retained group before the actual new timeline entry arrives.
export function createFlowerSequenceTurns(turns: Accessor<readonly FlowerRuntimeTurn[]>) {
  return createMemo<readonly SequenceTurn[]>(() => readPresentationValue(turns()).map(turn => ({
    turn_id: turn.turn_id, run_id: turn.run_id, outcome: turn.outcome, ended_at: turn.ended_at,
  })), [], { equals: (before, after) => before.length === after.length && after.every((turn, index) => {
    const prior = before[index];
    return prior.turn_id === turn.turn_id && prior.run_id === turn.run_id && prior.outcome === turn.outcome && prior.ended_at === turn.ended_at;
  }) });
}

function uniqueTurnsByID(turns: readonly SequenceTurn[]): ReadonlyMap<string, SequenceTurn> {
  const byID = new Map<string, SequenceTurn>();
  const ambiguous = new Set<string>();
  for (const turn of turns) {
    if (!turn.turn_id || !turn.run_id || ambiguous.has(turn.turn_id)) continue;
    if (byID.has(turn.turn_id)) {
      byID.delete(turn.turn_id);
      ambiguous.add(turn.turn_id);
      continue;
    }
    byID.set(turn.turn_id, turn);
  }
  return byID;
}

const sequenceScope = (threadID: string | undefined, turnID: string | undefined, runID: string | undefined) =>
  threadID && turnID && runID ? JSON.stringify([threadID, turnID, runID]) : '';

function messageSequenceTokens(entry: MessageEntry,
  hasContent: (block: Extract<FlowerRenderableMessageBlock, { type: 'content' }>) => boolean = block => Boolean(block.content.trim()),
): readonly SequenceToken[] {
  const tokens: SequenceToken[] = [];
  const message = readPresentationValue(entry.message);
  if (message.role !== 'assistant' || message.goal) return [null];
  const scope = sequenceScope(message.thread_id, message.turn_id, message.run_id);
  const sameScope = (ownerThreadID: string | undefined, turnID: string | undefined, runID: string | undefined) =>
    Boolean(scope) && scope === sequenceScope(ownerThreadID, turnID, runID);
  for (const block of entry.blocks) {
    if (block.type === 'content') {
      if (block.block_type === 'thinking') {
        tokens.push({ key: block.key, entryKey: entry.key, scope, turnID: message.turn_id, kind: 'thinking', active: entry.message.live === true, failed: false });
      } else if (hasContent(block)) {
        tokens.push({ outputScope: scope, contentKey: block.key });
      } else if (entry.message.body_pending?.kind === 'text') {
        tokens.push({ gap: true });
      }
    } else if (block.type === 'tool_preview') {
      // Preview calls advance in place; retain that narrow subscription.
      const source = block.block.call;
      const call = readPresentationValue(source);
      tokens.push(sameScope(call.thread_id, call.turn_id, call.run_id) && isSequenceTool(call.name)
        ? { key: flowerToolCallPreviewIdentity(call), entryKey: entry.key, scope, turnID: message.turn_id, kind: 'tool', label: source.preview?.display_name || call.name, active: true, failed: false } : null);
    } else if (block.type === 'activity') {
      const activity = readPresentationValue(block.block);
      for (const item of activity.items) {
        const failed = item.status === 'error';
        const presentedFailure = isPresentedToolFailure(item);
        const uncertain = item.status === 'unknown' || Boolean(item.field_summary?.uncertain_effect || item.chips?.some(chip => chip.kind === 'effect_outcome' && chip.value === 'uncertain'));
        const attentionReasons = item.attention_reasons ?? [];
        const subagentWait = item.tool_name === 'subagent_manage' && item.renderer === 'subagent_operation'
          && (item.field_summary?.action ?? item.payload?.action) === 'wait' && (item.status === 'running' || item.status === 'waiting');
        const runningAttention = item.status === 'running' && attentionReasons.length > 0
          && attentionReasons.every(reason => reason === 'running');
        const waitingAttention = subagentWait && item.status === 'waiting'
          && attentionReasons.every(reason => reason === 'waiting' || reason === 'running');
        const attentionAllowed = failed || runningAttention || waitingAttention || !item.needs_attention && attentionReasons.length === 0;
        const statusAllowed = ['success', 'pending', 'running'].includes(item.status) || failed || subagentWait;
        const foldable = sameScope(activity.thread_id, activity.turn_id, activity.run_id)
          && (item.kind === 'tool' || item.kind === 'hosted_tool')
          && isSequenceTool(item.tool_name)
          && statusAllowed
          && attentionAllowed
          && !item.requires_approval && !item.approval_state
          && (!(item.field_summary?.has_error || item.payload?.error) || failed)
          && (!['warning', 'error', 'blocking'].includes(item.severity) || failed || waitingAttention)
          && (!uncertain || failed);
        tokens.push(foldable ? {
          key: flowerActivityIdentity({ threadID: activity.thread_id, runID: activity.run_id, turnID: activity.turn_id,
            itemID: item.kind === 'tool' && item.tool_id ? item.tool_id : item.item_id }),
          entryKey: entry.key, scope, turnID: message.turn_id, kind: 'tool', label: item.label || item.tool_name,
          active: item.status === 'pending' || item.status === 'running' || subagentWait,
          failed: presentedFailure,
          readFailure: failed && !uncertain && item.tool_name === 'automation_read_definition'
            ? item.chips?.find(chip => chip.kind === 'read_validation')?.value : undefined,
          uncertain,
        } : null);
      }
    } else {
      tokens.push(null);
    }
  }
  return tokens;
}

// Presentation only: source entries and canonical execution facts are never changed.
export function projectFlowerToolSequences(
  entries: readonly FlowerTimelineEntry[],
  threadID?: string,
  turns: readonly SequenceTurn[] = [],
  previous?: FlowerToolSequenceProjection,
  breakBefore: ReadonlySet<string> = new Set(),
  coverage: Readonly<{ hasBefore: boolean; hasAfter: boolean; missingEvents?: readonly Readonly<{ after: number; before: number }>[];
    sequenceGaps?: ReadonlyMap<string, HistoryReadingGap>; compactions?: readonly FlowerContextCompaction[] }> = { hasBefore: false, hasAfter: false },
  messageTokens?: ReadonlyMap<MessageEntry, readonly SequenceToken[]>,
): FlowerToolSequenceProjection {
  // Read the mounted token snapshot once. Subscribing to a memo per retained
  // entry rebuilds thousands of Solid dependency edges on every new row.
  const tokensFor = messageTokens ? (entry: MessageEntry) => messageTokens.get(entry)! : messageSequenceTokens;
  const turnsByID = uniqueTurnsByID(readPresentationValue(turns));
  const entryPositions = new Map(entries.map((entry, index) => [entry.key, index]));
  const parentEventNode = (entry: Extract<FlowerTimelineEntry, { type: 'parent_event' }>): SequenceNode | null => {
    const { event } = entry;
    if (!threadID || event.parent_thread_id !== threadID || !event.parent_turn_id
      || !sequenceableParentEventKinds.has(event.kind) || event.reason_code === 'effect_outcome_unknown') return null;
    const turn = turnsByID.get(event.parent_turn_id);
    const scope = sequenceScope(event.parent_thread_id, turn?.turn_id, turn?.run_id);
    return scope ? { key: entry.key, entryKey: entry.key, scope, turnID: turn?.turn_id, kind: 'subagent_event', active: false,
      failed: event.kind === 'failed' || event.kind === 'timed_out' } : null;
  };

  const runs: { nodes: SequenceNode[]; followingContentKeys: string[]; countsComplete: boolean; missingBefore: boolean; missingAfter: boolean; gap?: HistoryReadingGap }[] = [];
  let followingRun: typeof runs[number] | undefined;
  const headerKeys = new Set<string>();
  let pending: SequenceNode[] = [];
  let hasAction = false;
  let readFailure: string | undefined;
  let pendingGap: HistoryReadingGap | undefined;
  let startComplete = !coverage.hasBefore;
  const flush = (endComplete: boolean, outputScope = '', contentKey?: string) => {
    // Reserve the first candidate's disclosure column, including leading
    // thinking. The shared first row cannot depend on later group membership.
    if (pending.length) headerKeys.add(pending[0].key);
    followingRun = undefined;
    if (pending.some(node => node.kind !== 'thinking')) {
      const run = { nodes: pending, countsComplete: startComplete && endComplete && !pendingGap, missingBefore: !startComplete, missingAfter: !endComplete, gap: pendingGap,
        followingContentKeys: outputScope && pending[0].scope === outputScope && contentKey ? [contentKey] : [] };
      runs.push(run);
      if (run.followingContentKeys.length) followingRun = run;
    }
    pending = [];
    hasAction = false;
    readFailure = undefined;
    pendingGap = undefined;
    startComplete = endComplete;
  };
  const visit = (node: SequenceToken) => {
    if (node && 'continuity' in node) {
      if (pending.length) pendingGap ??= node.continuity; else flush(false);
      return;
    }
    if (node && 'gap' in node) { flush(false); return; }
    if (node && 'outputScope' in node) {
      if (pending.length) flush(true, node.outputScope, node.contentKey);
      else if (followingRun?.nodes[0].scope === node.outputScope) followingRun.followingContentKeys.push(node.contentKey);
      else followingRun = undefined;
      startComplete = true;
      return;
    }
    if (!node) { flush(true); return; }
    followingRun = undefined;
    if (pending.length && pending[0].scope !== node.scope) flush(true);
    if (node.kind !== 'thinking') {
      if (hasAction && readFailure !== node.readFailure) flush(!pendingGap);
      hasAction = true;
      readFailure = node.readFailure;
    }
    pending.push(node);
  };
  for (const [index, entry] of entries.entries()) {
    if (breakBefore.has(entry.key)) {
      const gap = coverage.sequenceGaps?.get(entry.key), prior = entries[index - 1];
      const before = prior?.type === 'message' ? readPresentationValue(prior.message) : undefined;
      const after = entry.type === 'message' ? readPresentationValue(entry.message) : undefined;
      const lower = before?.canonical_ordinal, upper = after?.canonical_ordinal;
      const scoped = (message: typeof before) => message && message.thread_id === threadID
        && message.turn_id === gap?.sequence?.turnID && message.run_id === gap?.sequence?.runID;
      // Kind counts certify omitted item continuity, never omitted receipts or
      // compactions. Known decorations still pass through the normal tokenizer.
      const certified = gap?.sequence && before?.id === gap.beforeID && after?.id === gap.afterID
        && scoped(before) && scoped(after) && lower !== undefined && upper !== undefined && lower < upper
        && !coverage.compactions?.some(value => value.canonical_ordinal > lower && value.canonical_ordinal < upper)
        && !coverage.missingEvents?.some(value => lower < value.before && upper > value.after);
      visit(certified ? { continuity: gap } : { gap: true });
    }
    if (entry.type === 'parent_event') {
      visit(parentEventNode(entry));
      continue;
    }
    if (entry.type === 'message') for (const token of tokensFor(entry)) visit(token);
    else visit(null);
  }

  flush(!coverage.hasAfter);

  const groups = new Map<string, FlowerToolSequence>();
  const members = new Map<string, FlowerToolSequenceMember>();
  const continuingEntries = new Set<string>();
  const settledTurns = new Set([...turnsByID.values()].filter((turn) => turn.outcome && turn.ended_at)
    .map((turn) => turn.turn_id));
  const publish = (group: FlowerToolSequence, nodes: readonly SequenceNode[]) => {
    groups.set(group.key, group);
    for (let index = 0; index < group.entryKeys.length - 1; index++) continuingEntries.add(group.entryKeys[index]);
    nodes.forEach((node, nodeIndex) => {
      const priorMember = previous?.members.get(node.key);
      members.set(node.key, priorMember?.group === group ? priorMember
        : { group, first: nodeIndex === 0, last: nodeIndex === nodes.length - 1 });
    });
  };
  runs.forEach(({ nodes, followingContentKeys, countsComplete, missingBefore, missingAfter, gap }, index) => {
    if (nodes.length < 2) return;
    // Tokens retain document order, including multiple nodes in one entry.
    const firstEntry = entryPositions.get(nodes[0].entryKey) ?? 0;
    const lastEntry = entryPositions.get(nodes.at(-1)!.entryKey) ?? firstEntry;
    const sourceLength = lastEntry - firstEntry + 1;
    const ordinal = (entry: FlowerTimelineEntry | undefined) => entry?.type === 'message' ? readPresentationValue(entry.message).canonical_ordinal
      : entry?.type === 'parent_event' ? entry.event.canonical_ordinal
        : entry?.type === 'context_compaction' ? entry.decoration.compaction.canonical_ordinal : undefined;
    const lower = firstEntry > 0 ? ordinal(entries[firstEntry - 1]) : -Infinity;
    const upper = lastEntry + 1 < entries.length ? ordinal(entries[lastEntry + 1]) : Infinity;
    const missingEvents = coverage.missingEvents?.some(gap => lower === undefined || upper === undefined
      || lower < gap.before && upper > gap.after);
    const settled = Boolean(nodes[0].turnID && settledTurns.has(nodes[0].turnID));
    // Keep disclosure identity when pagination prepends the missing prefix.
    const retainedKey = nodes.find(node => previous?.groups.has(node.key) && !groups.has(node.key))?.key;
    const key = retainedKey ?? nodes[0].key;
    const prior = previous?.groups.get(key);
    const inputs = prior && sequenceInputs.get(prior);
    const trailing = !followingContentKeys.length && index === runs.length - 1;
    // Token owners publish new immutable facts only at their own boundaries.
    // Reuse settled summaries before counting and classifying every old group.
    if (prior && inputs && inputs.settled === settled && inputs.trailing === trailing
      && inputs.nodes.length === nodes.length && nodes.every((node, i) => node === inputs.nodes[i])
      && inputs.entries.length === sourceLength && inputs.entries.every((entry, i) => entry === entries[firstEntry + i])
      && prior.countsComplete === (countsComplete && !missingEvents) && prior.missingBefore === missingBefore && prior.missingAfter === missingAfter
      && prior.missingItemAfter === gap?.beforeID && prior.missingItemBefore === gap?.afterID
      && prior.firstCanonicalOrdinal === ordinal(entries[firstEntry]) && prior.lastCanonicalOrdinal === ordinal(entries[lastEntry])
      && prior.followingContentKeys.length === followingContentKeys.length && followingContentKeys.every((value, i) => value === prior.followingContentKeys[i])) {
      publish(prior, nodes);
      return;
    }
    const sourceEntries = entries.slice(firstEntry, lastEntry + 1);
    const tools = nodes.filter(node => node.kind === 'tool');
    const repeatedReadFailure = countsComplete && !missingEvents && tools.length > 1 && Boolean(tools[0].readFailure);
    const subagentEvents = nodes.filter(node => node.kind === 'subagent_event');
    const entryKeys = sourceEntries.map(entry => entry.key);
    const messageEntries = sourceEntries.filter((entry): entry is MessageEntry => entry.type === 'message');
    let group: FlowerToolSequence = {
      key,
      countsComplete: countsComplete && !missingEvents,
      missingBefore, missingAfter,
      missingItemAfter: gap?.beforeID, missingItemBefore: gap?.afterID,
      firstCanonicalOrdinal: ordinal(entries[firstEntry]),
      lastCanonicalOrdinal: ordinal(entries[lastEntry]),
      firstMessageID: messageEntries[0]?.message.id,
      lastMessageID: messageEntries.at(-1)?.message.id,
      nodeKeys: nodes.map(node => node.key),
      entryKeys,
      toolCount: tools.length,
      latestToolLabel: tools.at(-1)?.label,
      failedCount: tools.filter(node => node.failed).length,
      uncertainCount: tools.filter(node => node.uncertain).length,
      failedSubagentEventCount: subagentEvents.filter(node => node.failed).length,
      subagentEventCount: subagentEvents.length,
      runningCount: tools.filter(node => node.active).length,
      followingContentKeys,
      disclosure: nodes.some(node => node.active) || !repeatedReadFailure && !settled && !followingContentKeys.length && trailing ? 'manual' : 'automatic',
    };
    if (prior && (Object.keys(group) as (keyof FlowerToolSequence)[]).every(key => {
      const value = group[key], old = prior[key];
      return Array.isArray(value) && Array.isArray(old)
        ? value.length === old.length && value.every((item, index) => item === old[index])
        : value === old;
    })) group = prior;
    sequenceInputs.set(group, { nodes, entries: sourceEntries, settled, trailing });
    publish(group, nodes);
  });
  const previousKeys = previous ? [...previous.groups.keys()] : [];
  if (previous && groups.size === previous.groups.size && members.size === previous.members.size
    && [...groups].every(([key, group], index) => previousKeys[index] === key && previous.groups.get(key) === group)
    && headerKeys.size === previous.headerKeys.size && [...headerKeys].every(key => previous.headerKeys.has(key))
    && continuingEntries.size === previous.continuingEntries.size
    && [...continuingEntries].every(key => previous.continuingEntries.has(key))) return previous;
  return { groups, members, continuingEntries, headerKeys };
}

// Each mounted entry classifies only its own mutable boundaries. Rebuilding the
// ordered projection reuses completed tool/thinking facts without walking them
// again. mapArray disposes subscriptions as entries leave the reading document.
export function createFlowerSequenceTokens(entries: Accessor<readonly FlowerTimelineEntry[]>) {
  const [revision, setRevision] = createSignal(0);
  const records = mapArray(entries, entry => {
    if (entry.type !== 'message') return undefined;
    const content = new Map(entry.blocks.flatMap(block => block.type === 'content' && block.block_type !== 'thinking'
      ? [[block, createMemo(() => Boolean(block.content.trim()))] as const] : []));
    const tokens = createMemo(() => messageSequenceTokens(entry, block => content.get(block)!()));
    const record = { entry, tokens: untrack(tokens) };
    // The mounted entry owns mutable boundaries. Notify the ordered snapshot
    // only when its facts change; membership already publishes initial facts.
    createComputed(() => {
      const next = tokens();
      if (next === record.tokens) return;
      record.tokens = next;
      setRevision(value => value + 1);
    });
    return record;
  });
  return createMemo(() => {
    revision();
    const result = new Map<MessageEntry, readonly SequenceToken[]>();
    for (const value of records()) if (value) result.set(value.entry, value.tokens);
    return result;
  });
}
