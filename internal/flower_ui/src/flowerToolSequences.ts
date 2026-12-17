import { showCompaction } from './chat/flowerContextPresentation';
import { historicalToolName } from './historicalToolName';
import { isPresentedToolFailure } from './computerActivityOutcome';
import { createComputed, createMemo, createSignal, mapArray, onCleanup, untrack, type Accessor } from 'solid-js';
import { readPresentationValue } from './presentationIdentity';
import type { FlowerContextCompaction, FlowerRuntimeTurn } from './contracts/flowerSurfaceContracts';
import type { HistoryReadingGap } from './historyReadingWindow';
import type { FlowerRenderableMessageBlock, FlowerTimelineEntry } from './flowerTimelineProjection';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';

type SequenceNode = Readonly<{
  key: string;
  entryKey: string;
  scope: string;
  turnID?: string;
  kind: 'tool' | 'thinking' | 'subagent_event';
  active: boolean;
  startedAt?: number;
  endedAt?: number;
  failed: boolean;
  canceled?: boolean;
  readFailure?: string;
  uncertain?: boolean;
}>;

type SequenceToken = SequenceNode | { gap: true } | { continuity: HistoryReadingGap } | null;
type MessageEntry = Extract<FlowerTimelineEntry, { type: 'message' }>;
const sequenceInputs = new WeakMap<FlowerToolSequence, Readonly<{ nodes: readonly SequenceNode[]; entries: readonly FlowerTimelineEntry[]; settled: boolean }>>();

const sequenceBoundaryToolNames = new Set(['user_ask']);
const sequenceableParentEventKinds = new Set(['report', 'completed', 'failed', 'cancelled', 'interrupted', 'timed_out']);

function isSequenceTool(toolName: string | undefined): boolean {
  return !sequenceBoundaryToolNames.has(historicalToolName(toolName ?? ''));
}

export function sequenceGoalOperation(status: string | undefined, goal: unknown) {
  if (status !== 'success' || !goal || typeof goal !== 'object' || !('operation' in goal) || !('applied' in goal)) return;
  if (goal.operation === 'set' && goal.applied === true) return 'set';
  if (goal.operation === 'review' && goal.applied === false && 'outcome' in goal && goal.outcome === 'completed') return 'review';
}

export function isSequenceCancellation(status: string | undefined, name: string | undefined, hasBoundary: boolean) {
  return status === 'canceled' && isSequenceTool(name) && !hasBoundary;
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
  failedCount: number;
  canceledCount: number;
  uncertainCount: number;
  failedSubagentEventCount: number;
  subagentEventCount: number;
  runningCount: number;
  activeKeys: readonly string[];
  recentToolKey?: string;
}>;
export type FlowerToolSequenceMember = Readonly<{ group: FlowerToolSequence; first: boolean; last: boolean; active: boolean }>;
export type FlowerToolSequenceProjection = Readonly<{
  groups: ReadonlyMap<string, FlowerToolSequence>;
  members: ReadonlyMap<string, FlowerToolSequenceMember>;
  continuingEntries: ReadonlySet<string>;
  groupedEntries: ReadonlySet<string>;
  deferredRows: ReadonlySet<string>;
  standaloneActiveTools: ReadonlySet<string>;
}>;

type SequenceTurn = Pick<FlowerRuntimeTurn, 'turn_id' | 'run_id' | 'outcome' | 'ended_at'>;
type SequencePrefix = {
  threadID?: string; turns: readonly SequenceTurn[]; hasBefore: boolean; value: FlowerToolSequenceProjection;
  rows: readonly { entry: MessageEntry; tokens: readonly SequenceToken[]; message: MessageEntry['message']; ordinal?: number }[];
};
const sequencePrefixes = new WeakMap<FlowerToolSequenceProjection, SequencePrefix>();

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
        tokens.push(null);
      } else if (entry.message.body_pending?.kind === 'text') {
        tokens.push({ gap: true });
      }
    } else if (block.type === 'tool_preview') {
      // Preview calls advance in place; retain that narrow subscription.
      const call = readPresentationValue(block.block.call);
      tokens.push(sameScope(call.thread_id, call.turn_id, call.run_id) && isSequenceTool(call.name)
        ? { key: flowerToolCallPreviewIdentity(call), entryKey: entry.key, scope, turnID: message.turn_id, kind: 'tool', active: true, failed: false } : null);
    } else if (block.type === 'activity') {
      const activity = readPresentationValue(block.block);
      for (const item of activity.items) {
        const failed = item.status === 'error';
        const presentedFailure = isPresentedToolFailure(item);
        const uncertain = item.status === 'unknown' || Boolean(item.field_summary?.uncertain_effect || item.chips?.some(chip => chip.kind === 'effect_outcome' && chip.value === 'uncertain'));
        const attentionReasons = item.attention_reasons ?? [];
        const canceled = isSequenceCancellation(item.status, item.tool_name, Boolean(uncertain || item.requires_approval || item.approval_state
          || item.needs_attention || attentionReasons.length || item.severity === 'blocking'));
        const subagentWait = item.tool_name === 'subagent_manage' && item.renderer === 'subagent_operation'
          && (item.field_summary?.action ?? item.payload?.action) === 'wait' && (item.status === 'running' || item.status === 'waiting');
        const runningAttention = item.status === 'running' && attentionReasons.length > 0
          && attentionReasons.every(reason => reason === 'running');
        const waitingAttention = subagentWait && item.status === 'waiting'
          && attentionReasons.every(reason => reason === 'waiting' || reason === 'running');
        const attentionAllowed = failed || runningAttention || waitingAttention || !item.needs_attention && attentionReasons.length === 0;
        const statusAllowed = ['success', 'pending', 'running'].includes(item.status) || failed || canceled || subagentWait;
        const foldable = sameScope(activity.thread_id, activity.turn_id, activity.run_id)
          && (item.kind === 'tool' || item.kind === 'hosted_tool')
          && isSequenceTool(item.tool_name)
          && (historicalToolName(item.tool_name ?? '') !== 'goal_manage' || canceled || sequenceGoalOperation(item.status, item.field_summary?.values?.['/payload/goal'] ?? item.payload?.goal))
          && statusAllowed
          && attentionAllowed
          && !item.requires_approval && !item.approval_state
          && (!(item.field_summary?.has_error || item.payload?.error) || failed || canceled)
          && (!['warning', 'error', 'blocking'].includes(item.severity) || failed || canceled || waitingAttention)
          && (!uncertain || failed);
        tokens.push(foldable ? {
          key: flowerActivityIdentity({ threadID: activity.thread_id, runID: activity.run_id, turnID: activity.turn_id,
            itemID: item.item_id }),
          entryKey: entry.key, scope, turnID: message.turn_id, kind: 'tool',
          active: item.status === 'pending' || item.status === 'running' || subagentWait,
          startedAt: item.started_at_unix_ms,
          endedAt: item.ended_at_unix_ms,
          failed: presentedFailure,
          canceled,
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

export function flowerSequenceMembers(entry: MessageEntry) {
  const tokens = messageSequenceTokens(entry);
  if (tokens.length && tokens.every((token): token is SequenceNode => token !== null && 'kind' in token)) return tokens;
}

export const formsToolSequence = (members: number, hasAction: boolean) => members >= 2 && hasAction;

// Presentation only: source entries and canonical execution facts are never changed.
export function projectFlowerToolSequences(
  entries: readonly FlowerTimelineEntry[],
  threadID?: string,
  turns: readonly SequenceTurn[] = [],
  previous?: FlowerToolSequenceProjection,
  breakBefore: ReadonlySet<string> = new Set(),
  coverage: Readonly<{ hasBefore: boolean; hasAfter: boolean; missingEvents?: readonly Readonly<{ after: number; before: number }>[];
    sequenceGaps?: ReadonlyMap<string, HistoryReadingGap>; compactions?: readonly FlowerContextCompaction[];
    workingExecution?: Pick<SequenceTurn, 'turn_id' | 'run_id'> }> = { hasBefore: false, hasAfter: false },
  messageTokens?: Pick<ReadonlyMap<MessageEntry, readonly SequenceToken[]>, 'get'>,
): FlowerToolSequenceProjection {
  // Read the mounted token snapshot once. Subscribing to a memo per retained
  // entry rebuilds thousands of Solid dependency edges on every new row.
  const tokensFor = messageTokens ? (entry: MessageEntry) => messageTokens.get(entry)! : messageSequenceTokens;
  const contiguous = messageTokens && !breakBefore.size && !coverage.missingEvents?.length;
  let prefix = previous && contiguous ? sequencePrefixes.get(previous) : undefined;
  if (prefix && (prefix.threadID !== threadID || prefix.turns !== turns || prefix.hasBefore !== coverage.hasBefore
    || entries.length < prefix.rows.length || !prefix.rows.every((row, index) => entries[index] === row.entry
      && messageTokens!.get(row.entry) === row.tokens && row.message.canonical_ordinal === row.ordinal))) prefix = undefined;
  const start = prefix?.rows.length ?? 0;
  let boundary = start;
  if (contiguous && entries.length - start >= 64) {
    for (let index = start; index < entries.length; index++) {
      const entry = entries[index];
      if (entry.type !== 'message') break;
      const tokens = tokensFor(entry);
      if (tokens.length === 1 && tokens[0] === null) boundary = index + 1;
    }
  }
  const turnsByID = uniqueTurnsByID(readPresentationValue(turns));
  const settledTurns = new Set([...turnsByID.values()].filter(turn => turn.outcome && turn.ended_at).map(turn => turn.turn_id));
  const standaloneActiveTools = new Set(prefix?.value.standaloneActiveTools);
  let boundaryRuns = -1, boundaryStandalone: Set<string> | undefined;
  const entryPositions = new Map<string, number>();
  const parentEventNode = (entry: Extract<FlowerTimelineEntry, { type: 'parent_event' }>): SequenceNode | null => {
    const { event } = entry;
    if (!threadID || event.parent_thread_id !== threadID || !event.parent_turn_id
      || !sequenceableParentEventKinds.has(event.kind) || event.reason_code === 'effect_outcome_unknown') return null;
    const turn = turnsByID.get(event.parent_turn_id);
    const scope = sequenceScope(event.parent_thread_id, turn?.turn_id, turn?.run_id);
    return scope ? { key: entry.key, entryKey: entry.key, scope, turnID: turn?.turn_id, kind: 'subagent_event', active: false,
      failed: event.kind === 'failed' || event.kind === 'timed_out' } : null;
  };

  const runs: { nodes: SequenceNode[]; countsComplete: boolean; missingBefore: boolean; missingAfter: boolean; gap?: HistoryReadingGap }[] = [];
  let pending: SequenceNode[] = [];
  let hasAction = false;
  let readFailure: string | undefined;
  let pendingGap: HistoryReadingGap | undefined;
  let startComplete = Boolean(prefix) || !coverage.hasBefore;
  const flush = (endComplete: boolean) => {
    if (formsToolSequence(pending.length, hasAction)) {
      runs.push({ nodes: pending, countsComplete: startComplete && endComplete && !pendingGap, missingBefore: !startComplete, missingAfter: !endComplete, gap: pendingGap });
    } else if (pending.length === 1 && pending[0].kind === 'tool' && pending[0].active && !settledTurns.has(pending[0].turnID ?? '')) {
      standaloneActiveTools.add(pending[0].key);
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
    if (!node) { flush(true); return; }
    if (pending.length && pending[0].scope !== node.scope) flush(true);
    if (node.kind !== 'thinking') {
      if (hasAction && readFailure !== node.readFailure) flush(!pendingGap);
      hasAction = true;
      readFailure = node.readFailure;
    }
    pending.push(node);
  };
  for (let index = start; index < entries.length; index++) {
    const entry = entries[index];
    entryPositions.set(entry.key, index);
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
        && !coverage.compactions?.some(value => showCompaction(value) && value.canonical_ordinal > lower && value.canonical_ordinal < upper)
        && !coverage.missingEvents?.some(value => lower < value.before && upper > value.after);
      visit(certified ? { continuity: gap } : { gap: true });
    }
    if (entry.type === 'parent_event') {
      visit(parentEventNode(entry));
      continue;
    }
    if (entry.type === 'message') for (const token of tokensFor(entry)) visit(token);
    else visit(null);
    if (index + 1 === boundary) {
      boundaryRuns = runs.length;
      boundaryStandalone = new Set(standaloneActiveTools);
    }
  }

  const execution = coverage.workingExecution;
  const workingTail = execution && !coverage.hasAfter && !settledTurns.has(execution.turn_id)
    && pending[0]?.scope === sequenceScope(threadID, execution.turn_id, execution.run_id) ? pending : undefined;
  flush(!coverage.hasAfter);

  const groups = new Map(prefix?.value.groups);
  const members = new Map(prefix?.value.members);
  const continuingEntries = new Set(prefix?.value.continuingEntries);
  const groupedEntries = new Set(prefix?.value.groupedEntries);
  const deferredRows = new Set(prefix?.value.deferredRows);
  const rememberBoundary = () => {
    const rows = [...prefix?.rows ?? []];
    for (let index = start; index < boundary; index++) {
      const entry = entries[index] as MessageEntry, message = readPresentationValue(entry.message);
      rows.push({ entry, message, ordinal: message.canonical_ordinal, tokens: tokensFor(entry) });
    }
    prefix = { threadID, turns, hasBefore: coverage.hasBefore, rows, value: {
      groups: new Map(groups), members: new Map(members), continuingEntries: new Set(continuingEntries), groupedEntries: new Set(groupedEntries), deferredRows: new Set(deferredRows), standaloneActiveTools: boundaryStandalone!,
    } };
  };
  const publish = (group: FlowerToolSequence, nodes: readonly SequenceNode[], settled: boolean) => {
    groups.set(group.key, group);
    for (const entryKey of group.entryKeys) groupedEntries.add(entryKey);
    for (let index = 0; index < group.entryKeys.length - 1; index++) continuingEntries.add(group.entryKeys[index]);
    nodes.forEach((node, nodeIndex) => {
      const priorMember = previous?.members.get(node.key);
      const active = !settled && node.active;
      members.set(node.key, priorMember?.group === group && priorMember.active === active ? priorMember
        : { group, first: nodeIndex === 0, last: nodeIndex === nodes.length - 1, active });
    });
    // Strict interior message rows are wholly inside this run. Keep both ends
    // (mixed prose, controls and bottom spacing), page boundaries and previews.
    const first = group.entryKeys[0], last = group.entryKeys.at(-1);
    const previews = new Set(nodes.filter(node => !settled && node.active || node.key === group.recentToolKey).map(node => node.entryKey));
    for (const node of nodes) {
      if (node.entryKey !== first && node.entryKey !== last && node.kind !== 'subagent_event' && !previews.has(node.entryKey)
        && !breakBefore.has(node.entryKey)) deferredRows.add(node.entryKey);
    }
  };
  runs.forEach(({ nodes, countsComplete, missingBefore, missingAfter, gap }, index) => {
    if (index === boundaryRuns) rememberBoundary();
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
    // Keep disclosure identity when pagination prepends the missing prefix.
    const retainedKey = nodes.find(node => previous?.groups.has(node.key) && !groups.has(node.key))?.key;
    const key = retainedKey ?? nodes[0].key;
    const prior = previous?.groups.get(key);
    const inputs = prior && sequenceInputs.get(prior);
    const settled = settledTurns.has(nodes[0].turnID ?? '');
    let recentTool: SequenceNode | undefined;
    if (nodes === workingTail && !nodes.some(node => node.active)) {
      for (const node of nodes) {
        if (node.kind === 'tool' && (!recentTool || (node.endedAt ?? 0) >= (recentTool.endedAt ?? 0))) recentTool = node;
      }
    }
    // Token owners publish new immutable facts only at their own boundaries.
    // Reuse settled summaries before counting and classifying every old group.
    if (prior && inputs && inputs.settled === settled && prior.recentToolKey === recentTool?.key
      && inputs.nodes.length === nodes.length && nodes.every((node, i) => node === inputs.nodes[i])
      && inputs.entries.length === sourceLength && inputs.entries.every((entry, i) => entry === entries[firstEntry + i])
      && prior.countsComplete === (countsComplete && !missingEvents) && prior.missingBefore === missingBefore && prior.missingAfter === missingAfter
      && prior.missingItemAfter === gap?.beforeID && prior.missingItemBefore === gap?.afterID
      && prior.firstCanonicalOrdinal === ordinal(entries[firstEntry]) && prior.lastCanonicalOrdinal === ordinal(entries[lastEntry])) {
      publish(prior, nodes, settled);
      return;
    }
    const sourceEntries = entries.slice(firstEntry, lastEntry + 1);
    const tools = nodes.filter(node => node.kind === 'tool');
    const active = settled ? [] : nodes.filter(node => node.active);
    const runningTools = active.filter(node => node.kind === 'tool');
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
      failedCount: tools.filter(node => node.failed).length,
      canceledCount: tools.filter(node => node.canceled).length,
      uncertainCount: tools.filter(node => node.uncertain).length,
      failedSubagentEventCount: subagentEvents.filter(node => node.failed).length,
      subagentEventCount: subagentEvents.length,
      runningCount: active.filter(node => node.kind === 'tool').length,
      activeKeys: (runningTools.length ? runningTools : active.slice(-1)).map(node => node.key),
      recentToolKey: recentTool?.key,
    };
    if (prior && (Object.keys(group) as (keyof FlowerToolSequence)[]).every(key => {
      const value = group[key], old = prior[key];
      return Array.isArray(value) && Array.isArray(old)
        ? value.length === old.length && value.every((item, index) => item === old[index])
        : value === old;
    })) group = prior;
    sequenceInputs.set(group, { nodes, entries: sourceEntries, settled });
    publish(group, nodes, settled);
  });
  if (runs.length === boundaryRuns) rememberBoundary();
  const previousKeys = previous ? [...previous.groups.keys()] : [];
  const value = previous && groups.size === previous.groups.size && members.size === previous.members.size
    && [...groups].every(([key, group], index) => previousKeys[index] === key && previous.groups.get(key) === group)
    && [...members].every(([key, member]) => previous.members.get(key) === member)
    && standaloneActiveTools.size === previous.standaloneActiveTools.size && [...standaloneActiveTools].every(key => previous.standaloneActiveTools.has(key))
    && continuingEntries.size === previous.continuingEntries.size
    && [...continuingEntries].every(key => previous.continuingEntries.has(key)) && deferredRows.size === previous.deferredRows.size
    && [...deferredRows].every(key => previous.deferredRows.has(key)) ? previous : { groups, members, continuingEntries, groupedEntries, deferredRows, standaloneActiveTools };
  if (prefix) sequencePrefixes.set(value, prefix);
  else sequencePrefixes.delete(value);
  return value;
}

// Each mounted entry classifies only its own mutable boundaries. Rebuilding the
// ordered projection reuses completed tool/thinking facts without walking them
// again. mapArray disposes subscriptions as entries leave the reading document.
export function createFlowerSequenceTokens(entries: Accessor<readonly FlowerTimelineEntry[]>) {
  const [revision, setRevision] = createSignal(0);
  const mounted = new Map<MessageEntry, { users: number; tokens: readonly SequenceToken[] }>();
  const lookup = { get: (entry: MessageEntry) => mounted.get(entry)?.tokens };
  const records = mapArray(entries, entry => {
    if (entry.type !== 'message') return undefined;
    const content = new Map(entry.blocks.flatMap(block => block.type === 'content' && block.block_type !== 'thinking'
      ? [[block, createMemo(() => Boolean(block.content.trim()))] as const] : []));
    const tokens = createMemo(() => messageSequenceTokens(entry, block => content.get(block)!()));
    let previous = untrack(tokens);
    const record = mounted.get(entry) ?? { users: 0, tokens: previous };
    if (record.users === 0) mounted.set(entry, record);
    record.users++;
    onCleanup(() => { if (--record.users === 0) mounted.delete(entry); });
    // The mounted entry owns mutable boundaries. Notify the ordered snapshot
    // only when its facts change; membership already publishes initial facts.
    createComputed(() => {
      const next = tokens();
      if (next === previous) return;
      record.tokens = previous = next;
      setRevision(value => value + 1);
    });
  });
  return createMemo(() => {
    records();
    revision();
    return lookup;
  }, undefined, { equals: false });
}
