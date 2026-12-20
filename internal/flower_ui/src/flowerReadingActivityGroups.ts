import { showCompaction } from './chat/flowerContextPresentation';
import type { createFlowerReadingDocument, ReadingKey, ReadingNode } from './flowerReadingDocument';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import { flowerSequenceMembers, formsToolSequence, isSequenceCancellation, sequenceGoalOperation } from './flowerToolSequences';
import { historicalToolName } from './historicalToolName';

export type ReadingDisplayNode = ReadingNode & { parts?: readonly ReadingNode[]; drafts?: readonly DraftMessage[]; canceled_count?: number; incomplete?: boolean };

export const readingApprovalFact = 64;
const errorPayloadFact = 2;
const errorWithoutFailureFact = 4;
const canceledFact = 32;
const goalFactMask = 8;

function settledCancellation(node: ReadingNode) {
  const tool = node.tool;
  return isSequenceCancellation(tool?.status, tool?.name, Boolean(node.approval_state
    || (tool?.facts ?? 0) & ~(canceledFact | errorPayloadFact | errorWithoutFailureFact)));
}

const isGoalTool = (node: ReadingNode) => historicalToolName(node.tool?.name ?? '') === 'goal_manage';
const goalOperation = (node: ReadingNode) => isGoalTool(node) && ((node.tool?.facts ?? 0) & ~goalFactMask) === 0 && sequenceGoalOperation(node.tool?.status, node.tool?.goal);

export function foldableTurnActivity(node: ReadingDisplayNode) {
  if (node.drafts && node.key.kind === 'item') return node.drafts.every(entry => entry.blocks.every(block => block.type === 'activity' || block.type === 'tool_preview' || block.type === 'content' && block.block_type === 'thinking'));
  if (node.key.kind === 'sequence' || settledCancellation(node)) return true;
  if (isGoalTool(node)) return goalOperation(node) === 'review';
  const tool = node.tool;
  return Boolean(tool && (tool.status === 'success' || tool.status === 'running' || tool.status === 'error')
    && ((tool.facts ?? 0) & ~(readingApprovalFact | errorPayloadFact)) === 0);
}

const activityBridge = (node: ReadingNode) => Boolean(goalOperation(node)) || settledCancellation(node);
const sequenceable = (node: ReadingNode) => node.key.kind === 'sequence' || activityBridge(node)
  || node.tool && !isGoalTool(node) && (node.tool.status === 'success' || node.tool.status === 'running' || node.tool.status === 'error') && ((node.tool.facts ?? 0) & ~errorPayloadFact) === 0;

export function blankAssistant(node: ReadingNode) {
  const item = node.item;
  return item?.kind === 'assistant' && !item.final && !item.body && !node.textRange && !item.text?.trim()
    && !item.deferred && !item.attachments?.length && !item.sources?.length && !item.references?.length
    && !item.context?.length && !item.rule_sources?.length && !item.interaction && !item.goal && !item.steering;
}

export function directReadingAnswer(process: ReadingNode, members: readonly ReadingDisplayNode[]) {
  return Boolean(process.turn_id && process.run_id && members.length && members.every(member => {
    const item = member.item;
    return member.key.kind === 'item' && member.turn_id === process.turn_id && member.run_id === process.run_id
      && item?.kind === 'assistant' && !item.final && (item.text || item.body || member.textRange)
      && !member.approval_state && !item.interaction && !item.goal && !item.steering
      && !item.deferred?.interaction && !item.deferred?.goal && !item.deferred?.steering;
  }));
}

type DraftMessage = Extract<FlowerTimelineEntry, { type: 'message' }>;
type ProcessTail = { process: ReadingNode; threadID: string; entries: readonly DraftMessage[] };

function projectReadingActivities(rows: readonly ReadingNode[], tail?: ProcessTail) {
  const result: ReadingDisplayNode[] = [];
  let drafts: DraftMessage[] = [], draftMembers = 0, draftTools = 0, priorFailure: string | undefined;
  let parts: ReadingNode[] = [], turn: string | undefined, run: string | undefined, bridge = false;
  const draftRow = (entry: DraftMessage): ReadingDisplayNode => ({ key: { kind: 'item', id: entry.message.id }, revision: 0, created_at: tail!.process.created_at, turn_id: entry.message.turn_id, run_id: entry.message.run_id, drafts: [entry] });
  function flush() {
    if (formsToolSequence(parts.length + draftMembers, draftTools > 0 || parts.some(part => part.tool || part.key.kind === 'sequence'))) {
      const first = parts[0] ?? tail!.process;
      const key = { kind: 'sequence' as const, id: parts[0]?.key.id ?? drafts[0].message.id };
      const running = parts.flatMap(part => part.tool?.status === 'running' ? [{ ...part.tool, item_id: part.key.id }] : part.sequence_previews?.filter(tool => tool.status === 'running') ?? []);
      const group = parts.length === 1 && first.key.kind === 'sequence' ? first : { ...first, item: undefined, tool: undefined, parts, key,
        tool_count: parts.reduce((sum, part) => sum + (part.tool_count ?? Number(Boolean(part.tool))), 0),
        canceled_count: parts.filter(part => part.tool?.status === 'canceled').length,
        failure_count: parts.reduce((sum, part) => sum + (part.failure_count ?? Number(part.tool?.status === 'error')), 0), sequence_previews: running.length ? running : parts.at(-1)?.sequence_previews };
      result.push(drafts.length ? { ...group, drafts } : group);
    } else result.push(...parts, ...drafts.map(draftRow));
    parts = []; drafts = []; draftMembers = 0; draftTools = 0; priorFailure = undefined; bridge = false;
  }
  for (const row of rows) {
    if (row.compaction && !showCompaction(row.compaction)) continue;
    if (row.turn_id !== turn || row.run_id !== run) flush();
    turn = row.turn_id; run = row.run_id;
    if (row.item?.kind === 'thinking') continue;
    if (row.item?.source_tool_item_id || blankAssistant(row)) { bridge = true; continue; }
    if (!turn || !run || !sequenceable(row)) { flush(); result.push(row); continue; }
    const connects = activityBridge(row);
    if (!bridge && !connects) flush();
    parts.push(row);
    bridge = connects;
  }
  if (tail) {
    const { process } = tail;
    if (turn !== process.turn_id || run !== process.run_id) flush();
    const published = new Set(rows.filter(row => row.turn_id === process.turn_id && row.run_id === process.run_id && row.key.kind === 'item').map(row => row.key.id));
    for (const entry of tail.entries) {
      if (entry.message.thread_id !== tail.threadID || entry.message.turn_id !== process.turn_id || entry.message.run_id !== process.run_id) { flush(); break; }
      if (published.has(entry.message.id)) continue;
      const members = flowerSequenceMembers(entry);
      if (!members) { flush(); result.push(draftRow(entry)); continue; }
      const tools = members.filter(member => member.kind === 'tool');
      if (tools.some(tool => tool.readFailure !== tools[0].readFailure)) { flush(); result.push(draftRow(entry)); continue; }
      if (tools.length && (draftTools || parts.some(part => part.tool || part.key.kind === 'sequence')) && tools[0].readFailure !== priorFailure) flush();
      if (tools.length) priorFailure = tools[0].readFailure;
      drafts.push(entry);
      draftMembers += members.length;
      draftTools += tools.length;
    }
  }
  flush();
  return result;
}

export function readingActivityGroups(rows: readonly ReadingNode[]) {
  return projectReadingActivities(rows);
}

export function projectReadingProcess(document: Pick<ReturnType<typeof createFlowerReadingDocument>, 'rows' | 'hasMore' | 'initialized'>, parent: ReadingKey, tail?: ProcessTail) {
  const before = !document.initialized(parent) || document.hasMore(parent, 'before'), after = document.hasMore(parent, 'after');
  const rows = projectReadingActivities(document.rows(parent), after ? undefined : tail);
  return { rows: before || after ? rows.map((row, index) => row.key.kind === 'sequence' && (index === 0 && before || index === rows.length - 1 && after)
    ? { ...row, incomplete: true } : row) : rows };
}

export function readingPublishedCalls(rows: readonly ReadingDisplayNode[], process: ReadingNode, members: (parent: ReadingKey) => readonly ReadingNode[]) {
  const owners = new Map<string, string>();
  for (const row of rows) {
    if (row.turn_id !== process.turn_id || row.run_id !== process.run_id) continue;
    for (const part of row.parts ?? [row]) {
      if (part.tool) owners.set(part.key.id, row.key.id);
      if (part.key.kind !== 'sequence') continue;
      for (const preview of part.sequence_previews ?? []) owners.set(preview.item_id, row.key.id);
      for (const member of members(part.key)) if (member.tool) owners.set(member.key.id, row.key.id);
    }
  }
  const sizes = new Map<string, number>();
  for (const owner of owners.values()) sizes.set(owner, (sizes.get(owner) ?? 0) + 1);
  return { owners, sizes };
}

export function readingDraftCalls(rows: readonly ReadingDisplayNode[]) {
  const calls = new Map<string, { owner: string; failed: boolean; canceled: boolean; approval: boolean }>();
  for (const row of rows) for (const entry of row.drafts ?? []) {
    for (const block of entry.blocks) if (block.type === 'activity') for (const item of block.block.items) {
      if (item.kind === 'tool' || item.kind === 'hosted_tool') calls.set(item.item_id, { owner: row.key.id, failed: item.status === 'error', canceled: item.status === 'canceled', approval: Boolean(item.requires_approval || item.approval_state) });
    }
  }
  return calls;
}

export function readingCallTotals(node: ReadingDisplayNode, publishedCalls: ReturnType<typeof readingPublishedCalls>, drafts: ReturnType<typeof readingDraftCalls>) {
  const { owners, sizes } = publishedCalls;
  const process = node.key.kind === 'process';
  let added = 0, failed = node.failure_count ?? 0, canceled = node.canceled_count ?? 0;
  for (const [id, call] of drafts) {
    if ((!process && call.owner !== node.key.id) || owners.has(id)) continue;
    added++;
    if (call.failed) failed++;
    if (call.canceled) canceled++;
  }
  const published = node.tool_count ?? 0;
  const known = process ? owners.size : sizes.get(node.key.id) ?? 0;
  if (known > published || (added && known < published)) return {};
  return { tool_count: published + added, failure_count: failed, canceled_count: canceled };
}
