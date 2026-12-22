import { showCompaction } from './chat/flowerContextPresentation';
import { readingRoot, type createFlowerReadingDocument, type ReadingExecution, type ReadingKey, type ReadingNode, type ReadingTool } from './flowerReadingDocument';
import { headingActive, publishedHeading, readingDraftHeadings, type ReadingHeading } from './flowerReadingHeadings';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import { flowerSequenceMembers, formsToolSequence, isSequenceCancellation } from './flowerToolSequences';
import { goalActivityKind } from './goalActivity';

export type ReadingDisplayNode = ReadingNode & { parts?: readonly ReadingNode[]; drafts?: readonly DraftMessage[]; canceled_count?: number; incomplete?: boolean };

export const readingApprovalFact = 64;
const errorPayloadFact = 2;
const errorWithoutFailureFact = 4;
const canceledFact = 32;
const unknownActivityFact = 8;

function readingActivity(node: ReadingNode, allowApproval = false) {
  if (node.key.kind === 'sequence') return 'sequence';
  const tool = node.tool;
  if (!tool) return;
  const goal = goalActivityKind(tool);
  // Floret publishes Goal calls separately with UnknownActivity. A typed set
  // supplies the operation. All other facts still apply, including approvals.
  const facts = (tool.facts ?? 0) & ~(goal === 'set' ? unknownActivityFact : 0);
  if (isSequenceCancellation(tool.status, tool.name, Boolean(node.approval_state
    || facts & ~(canceledFact | errorPayloadFact | errorWithoutFailureFact)))) return 'canceled';
  if (goal === 'completed_review') return facts & ~unknownActivityFact ? undefined : goal;
  if (goal === 'other' || tool.status !== 'success' && tool.status !== 'running' && tool.status !== 'error') return;
  if (facts & ~(errorPayloadFact | (allowApproval ? readingApprovalFact : 0))) return;
  return goal ?? 'tool';
}

export function foldableTurnActivity(node: ReadingDisplayNode) {
  if (node.drafts && node.key.kind === 'item') return node.drafts.every(entry => entry.blocks.every(block => block.type === 'activity' || block.type === 'tool_preview' || block.type === 'content' && block.block_type === 'thinking'));
  return Boolean(readingActivity(node, true));
}

export function blankAssistant(node: ReadingNode) {
  const item = node.item;
  return item?.kind === 'assistant' && !item.final && !item.body && !node.textRange && !item.text?.trim()
    && !item.deferred && !item.attachments?.length && !item.sources?.length && !item.references?.length
    && !item.context?.length && !item.rule_sources?.length && !item.interaction && !item.goal && !item.steering;
}

export function provisionalReadingAnswer(process: ReadingNode, member: ReadingNode) {
  const item = member.item;
  return Boolean(process.turn_id && process.run_id && member.key.kind === 'item'
    && member.turn_id === process.turn_id && member.run_id === process.run_id
    && item?.kind === 'assistant' && !item.final && (item.text || item.body || member.textRange)
    && !member.approval_state && !item.interaction && !item.goal && !item.steering
    && !item.deferred?.interaction && !item.deferred?.goal && !item.deferred?.steering);
}

export function directReadingAnswer(process: ReadingNode, members: readonly ReadingDisplayNode[]) {
  return members.length > 0 && members.every(member => provisionalReadingAnswer(process, member));
}

type DraftMessage = Extract<FlowerTimelineEntry, { type: 'message' }>;
type ProcessTail = { process: ReadingNode; threadID: string; entries: readonly DraftMessage[] };

export function readingToolPreviews(node: ReadingNode) {
  return node.tool ? [{ ...node.tool, item_id: node.key.id }] : node.sequence_previews;
}

function projectReadingActivities(rows: readonly ReadingNode[], tail?: ProcessTail) {
  const result: ReadingDisplayNode[] = [];
  let drafts: DraftMessage[] = [], draftMembers = 0, draftTools = 0, priorFailure: string | undefined;
  let parts: ReadingNode[] = [], turn: string | undefined, run: string | undefined, bridge = false;
  const draftRow = (entry: DraftMessage): ReadingDisplayNode => ({ key: { kind: 'item', id: entry.message.id }, revision: 0, created_at: tail!.process.created_at, turn_id: entry.message.turn_id, run_id: entry.message.run_id, drafts: [entry] });
  function flush(atActiveTail = false) {
    if (formsToolSequence(parts.length + draftMembers, draftTools > 0 || parts.some(part => part.tool || part.key.kind === 'sequence'))) {
      const first = parts[0] ?? tail!.process;
      const key = { kind: 'sequence' as const, id: parts[0]?.key.id ?? drafts[0].message.id };
      const running = parts.flatMap(part => readingToolPreviews(part)?.filter(tool => tool.status === 'running') ?? []);
      const last = parts.at(-1);
      const kind = last && readingActivity(last);
      const recent = atActiveTail && last && kind !== 'canceled' && kind !== 'completed_review' ? readingToolPreviews(last) : last?.sequence_previews;
      const group = parts.length === 1 && first.key.kind === 'sequence' ? first : { ...first, item: undefined, tool: undefined, parts, key,
        tool_count: parts.reduce((sum, part) => sum + (part.tool_count ?? Number(Boolean(part.tool))), 0),
        canceled_count: parts.filter(part => part.tool?.status === 'canceled').length,
        failure_count: parts.reduce((sum, part) => sum + (part.failure_count ?? Number(part.tool?.status === 'error')), 0), sequence_previews: running.length ? running : recent };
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
    const kind = readingActivity(row);
    if (!turn || !run || !kind) { flush(); result.push(row); continue; }
    const connects = kind === 'set' || kind === 'completed_review' || kind === 'canceled';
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
  flush(Boolean(tail));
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

type ReadingCalls = {
  document: ReturnType<typeof createFlowerReadingDocument>; generation: number; execution: ReadingExecution; leaf: string;
  owners: Map<string, string>; sizes: Map<string, number>; headings: Map<string, ReadingHeading>;
  placed: Set<string>; turnHeading?: ReadingHeading; entries: readonly FlowerTimelineEntry[];
  confirmed?: { group: string; count: number; failures: number; heading: ReadingHeading };
};

// A page owns positions. Observations update the same occurrence, or extend the
// tail of the page they were observed against. A disclosure only changes which
// members we can see, never whether an already published call is a new draft.
export function reconcileReadingCalls(document: ReadingCalls['document'], threadID: string, execution: ReadingExecution,
  process: ReadingNode | undefined, observed: string, entries: readonly FlowerTimelineEntry[], prior?: ReadingCalls): ReadingCalls {
  const generation = document.generation();
  const matches = (row: { turn_id?: string; run_id?: string }) => row.turn_id === execution.turn_id && row.run_id === execution.run_id;
  const previous = prior?.document === document && prior.generation === generation && matches(prior.execution) ? prior : undefined;
  const belongs = (entry: FlowerTimelineEntry): entry is DraftMessage => entry.type === 'message' && entry.message.thread_id === threadID
    && entry.message.role === 'assistant' && matches(entry.message);
  const live = readingDraftHeadings(entries.filter(belongs));
  const headings = new Map(live.map(heading => [heading.id, heading]));
  const owners = new Map<string, string>();
  const published = (owner: string, id: string, tool: ReadingTool) => {
    owners.set(id, owner);
    if (tool.status !== 'running' && ('item_id' in tool || headings.has(id) || previous?.headings.has(id))) {
      headings.set(id, publishedHeading({ ...tool, item_id: id }));
    }
  };
  let last: ReadingNode | undefined;
  for (const row of process ? document.rows(process.key) : []) {
    if (row.item?.kind !== 'thinking' && !blankAssistant(row) && (!row.compaction || showCompaction(row.compaction))) last = row;
    if (!matches(row)) continue;
    if (row.tool) published(row.key.id, row.key.id, row.tool);
    if (row.key.kind !== 'sequence') continue;
    // The group key identifies its first member, which may also be thinking.
    if (headings.has(row.key.id)) owners.set(row.key.id, row.key.id);
    for (const preview of row.sequence_previews ?? []) published(row.key.id, preview.item_id, preview);
    for (const member of document.rows(row.key)) {
      if (member.tool && matches(member)) published(row.key.id, member.key.id, member.tool);
    }
  }
  const rootLeaf = document.tailLeaf(readingRoot);
  const leaf = (process && document.tailLeaf(process.key)) ?? rootLeaf ?? '';
  const atTail = !document.hasMore(readingRoot, 'after') && (!process || !document.hasMore(process.key, 'after'));
  const aligned = Boolean(observed && observed === leaf && leaf === rootLeaf);
  const turn = document.turn(readingRoot, execution.turn_id);
  const settled = turn?.run_id === execution.run_id && turn.outcome;
  const placed = new Set<string>();
  const group = !settled && atTail && last?.key.kind === 'sequence' && matches(last) ? last : undefined;
  const proof = previous?.confirmed;
  const retained = proof && group && proof.group === group.key.id && proof.count === group.tool_count
    && proof.failures === (group.failure_count ?? 0) ? proof : undefined;
  if (retained) {
    const { heading } = retained;
    // A delayed live or page copy can reappear after both were absent.
    // Retain the proof of ownership alongside the settled title.
    if (!owners.has(heading.id)) owners.set(heading.id, retained.group);
    const current = headings.get(heading.id);
    if (!current || headingActive(current)) headings.set(heading.id, heading);
  }
  // Retain only proven overlaps still in the bounded live window. Never load a
  // folded group or infer identity from the number of tools in it.
  for (const { id } of live) {
    const owner = previous?.owners.get(id);
    if (owner && !owners.has(id)) owners.set(id, owner);
  }
  const sizes = new Map<string, number>();
  for (const [id, owner] of owners) {
    sizes.set(owner, (sizes.get(owner) ?? 0) + 1);
    // Neither a delayed page nor a stale observation can restart a settled call.
    const last = previous?.headings.get(id), current = headings.get(id);
    if (last && !headingActive(last) && (!current || headingActive(current))) headings.set(id, last);
  }
  let turnHeading: ReadingHeading | undefined;
  const offer = (heading: ReadingHeading) => {
    const earlier = heading.tool?.ended_at_unix_ms, lastEnd = turnHeading?.tool?.ended_at_unix_ms;
    if (!turnHeading || headingActive(heading) || !headingActive(turnHeading) && !(earlier && lastEnd && earlier < lastEnd)) turnHeading = heading;
  };
  if (retained) offer(retained.heading);
  let waiting = false;
  const visible = entries.filter(entry => {
    if (!belongs(entry)) return true;
    const { id, canonical_ordinal } = entry.message;
    const heading = headings.get(id);
    if (!heading) return !waiting;
    if (settled) return false;
    if (owners.has(id)) {
      // Row ownership prevents duplicate calls. It does not retire a still
      // observed title when a page stops sending the group's preview.
      if (aligned && group && owners.get(id) === group.key.id && canonical_ordinal) offer(heading);
      return false;
    }
    const mounted = previous?.leaf === leaf && previous.placed.has(id);
    if (!atTail || !aligned && !mounted) waiting = true;
    if (waiting) return false;
    // A committed live tool can describe its turn even if its member is on an
    // unloaded page. Its ordinal precludes adding another row at the end.
    if (canonical_ordinal && aligned) {
      offer(heading);
      return false;
    }
    placed.add(id);
    return true;
  });
  // A non-rendered trailing node may remove the server preview between
  // calls. Carry only an explicitly settled title in the same unchanged
  // tail group. Never extend an unconfirmed spinner or open members to guess.
  let confirmed: ReadingCalls['confirmed'];
  if (group?.tool_count && !placed.size && !(turnHeading && headingActive(turnHeading))) {
    const preview = group.sequence_previews?.[0];
    const heading = preview ? publishedHeading(preview, headings.get(preview.item_id)) : turnHeading;
    const failures = group.failure_count ?? 0;
    if (heading && (preview || owners.get(heading.id) === group.key.id)
      && (heading.tool?.status === 'success' || heading.tool?.status === 'error')) {
      confirmed = { group: group.key.id, count: group.tool_count, failures, heading };
    }
  }
  return { document, generation, execution: { turn_id: execution.turn_id, run_id: execution.run_id }, leaf, owners, sizes, headings, placed, turnHeading, confirmed, entries: visible };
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

export function readingCallTotals(node: ReadingDisplayNode, publishedCalls: ReadingCalls, drafts: ReturnType<typeof readingDraftCalls>) {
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
  const known = process ? owners.size : (node.parts ?? [node]).reduce((sum, part) => sum + (sizes.get(part.key.id) ?? 0), 0);
  if (known > published || (added && known < published)) return {};
  return { tool_count: published + added, failure_count: failed, canceled_count: canceled };
}
