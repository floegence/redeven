import { showCompaction } from './chat/flowerContextPresentation';
import { historicalToolName } from './historicalToolName';
import { untrack } from 'solid-js';
import { readPresentationValue } from './presentationIdentity';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';
import type {
  FlowerActivityItem,
  FlowerActivityTimelineBlock,
  FlowerChatMessage,
  FlowerCitationSource,
  FlowerInputRequest,
  FlowerParentEvent,
  FlowerQueuedTurn,
  FlowerTimelineDecoration,
  FlowerThreadError,
  FlowerThreadSnapshot,
} from './contracts/flowerSurfaceContracts';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import { trimString } from './flowerSurfaceModel';
import { flowerAttachmentDisplayKind, safeFlowerAttachmentURL } from './attachments/flowerAttachmentPresentation';

export type FlowerRenderableMessageBlock =
  | Readonly<{
    type: 'tool_preview';
    key: string;
    block_index: number;
    block: Extract<NonNullable<FlowerChatMessage['blocks']>[number], { type: 'tool-call-preview' }>;
  }>
  | Readonly<{
    type: 'content';
    key: string;
    block_index: number;
    block_type: 'markdown' | 'text' | 'thinking';
    sources?: readonly FlowerCitationSource[];
    content: string;
  }>
  | Readonly<{
    type: 'activity';
    key: string;
    block_index: number;
    block: FlowerActivityTimelineBlock;
  }>
  | Readonly<{
    type: 'input_response';
    key: string;
    block_index: number;
    block: Extract<NonNullable<FlowerChatMessage['blocks']>[number], { type: 'input-response' }>;
  }>
  | Readonly<{
    type: 'image';
    key: string;
    block_index: number;
    src: string;
    alt?: string;
  }>
  | Readonly<{
    type: 'file';
    key: string;
    block_index: number;
    name: string;
    size?: number;
    mimeType: string;
    url?: string;
  }>;

export type FlowerTimelineEntry =
  | Readonly<{ type: 'parent_event'; key: string; event: FlowerParentEvent }>
  | Readonly<{
    type: 'message';
    key: string;
    message: FlowerChatMessage;
    blocks: readonly FlowerRenderableMessageBlock[];
  }>
  | Readonly<{
    type: 'input_request';
    key: string;
    request: FlowerInputRequest;
  }>
  | Readonly<{
    type: 'queued_turn';
    key: string;
    turn: FlowerQueuedTurn;
    blocks: readonly FlowerRenderableMessageBlock[];
  }>
  | Readonly<{
    type: 'context_compaction';
    key: string;
    decoration: Extract<FlowerTimelineDecoration, { kind: 'context_compaction' }>;
  }>
  | Readonly<{
    type: 'error';
    key: string;
    error: FlowerThreadError;
  }>;

export function flowerTimelineHasUserRejectedTool(entries: readonly FlowerTimelineEntry[]): boolean {
  return entries.some((entry) => (
    entry.type === 'message'
    && entry.blocks.some((block) => (
      block.type === 'activity'
      && block.block.items.some((item) => item.approval_state === 'rejected' || item.status === 'declined')
    ))
  ));
}

function activityRenderableKey(threadID: string, messageID: string, block: FlowerActivityTimelineBlock): string {
  const firstItem = block.items[0];
  if (!firstItem) {
    throw new Error('Redi activity block requires at least one item.');
  }
  if (!block.thread_id || block.thread_id !== threadID || !block.run_id || !block.turn_id) {
    throw new Error(`Redi activity block ${messageID} requires exact thread, run, and turn identity.`);
  }
  return `activity:${flowerActivityIdentity({
    threadID: block.thread_id,
    runID: block.run_id,
    turnID: block.turn_id,
    itemID: firstItem.item_id,
  })}`;
}

// User admission may become either an ordinary message or same-task steering.
// Keep the render identity independent from that canonical admission decision.
function messageRenderID(message: FlowerChatMessage): string {
  return message.role === 'user' && message.id.startsWith('steer:') ? `user:${message.id.slice(6)}` : message.id;
}

const transcriptMessages = new WeakMap<FlowerChatMessage, FlowerChatMessage>();
function transcriptMessage(message: FlowerChatMessage): FlowerChatMessage {
  if (!message.blocks?.some(block => block.type === 'thinking')) return message;
  const retained = transcriptMessages.get(message);
  if (retained) return retained;
  const projected = new Proxy(message, {
    get(target, key, receiver) {
      if (key === 'blocks') return target.blocks?.filter(block => block.type !== 'thinking');
      return Reflect.get(target, key, receiver);
    },
  });
  transcriptMessages.set(message, projected);
  return projected;
}

export function contentBlocksFromMessage(threadID: string, message: FlowerChatMessage): readonly FlowerRenderableMessageBlock[] {
  const projectedBlocks = (message.blocks ?? []).flatMap((block, index): readonly FlowerRenderableMessageBlock[] => {
    if (block.type === 'thinking') return [];
    if (block.type === 'tool-call-preview') {
      if (block.call.thread_id !== threadID || block.call.run_id !== message.run_id || block.call.turn_id !== message.turn_id) {
        throw new Error('Redi contract error: tool argument preview and message identities differ.');
      }
      return [{ type: 'tool_preview', key: `activity:${flowerToolCallPreviewIdentity(block.call)}`, block_index: index, block }];
    }
    if (block.type === 'activity-timeline') {
      if (block.items.length === 0) return [];
      return [{ type: 'activity', key: activityRenderableKey(threadID, message.id, block), block_index: index, block }];
    }
    if (block.type === 'input-response') {
      return [{ type: 'input_response', key: `${messageRenderID(message)}:block:${index}`, block_index: index, block }];
    }
    if (block.type === 'image') {
      return [{
        type: 'image', key: `${messageRenderID(message)}:block:${index}`, block_index: index,
        src: block.src, ...(block.alt ? { alt: block.alt } : {}),
      }];
    }
    if (block.type === 'file') {
      return [{
        type: 'file', key: `${messageRenderID(message)}:block:${index}`, block_index: index,
        name: block.name, size: block.size, mimeType: block.mimeType, url: block.url,
      }];
    }
    const content = String(block.content ?? '');
    return content.trim() || message.live || message.body_pending?.kind === 'text' ? [{ type: 'content', key: `${messageRenderID(message)}:block:${index}`, block_index: index, block_type: block.type, get content() { return String((message.blocks?.[index] as { content?: string })?.content ?? ''); }, get sources() { return (message.blocks?.[index] as { sources?: readonly FlowerCitationSource[] })?.sources; } }] : [];
  });
  // Attachments do not represent the independent canonical message body.
  if (projectedBlocks.some(block => block.type !== 'image' && block.type !== 'file')) return projectedBlocks;

  const content = String(message.content ?? '');
  const hasThinking = message.blocks?.some(block => block.type === 'thinking') === true;
  return content.trim() || !hasThinking && (message.live || message.body_pending?.kind === 'text')
    ? [...projectedBlocks, {
      type: 'content',
      key: `${messageRenderID(message)}:content`,
      block_index: message.blocks?.length ?? 0,
      block_type: 'markdown',
      get content() { return String(message.content ?? ''); },
      get sources() { return message.sources; },
    }]
    : projectedBlocks;
}

function queuedTurnBlocks(turn: FlowerQueuedTurn): readonly FlowerRenderableMessageBlock[] {
  const queueID = trimString(turn.queue_id);
  const blocks: FlowerRenderableMessageBlock[] = (turn.attachments ?? []).map((attachment, index) => {
    const mimeType = trimString(attachment.mime_type);
    const url = safeFlowerAttachmentURL(attachment.url);
    const attachmentID = trimString(attachment.attachment_id);
    const name = trimString(attachment.name);
    if (!attachmentID || !name || !mimeType || !Number.isFinite(attachment.size_bytes) || attachment.size_bytes < 0) {
      throw new Error(`Redi contract error: queued turn ${queueID} attachment ${index} is invalid.`);
    }
    if (flowerAttachmentDisplayKind(mimeType) === 'image' && url) {
      return {
        type: 'image', key: `queued-turn:${queueID}:attachment:${attachmentID}`, block_index: index,
        src: url, alt: name,
      };
    }
    return {
      type: 'file', key: `queued-turn:${queueID}:attachment:${attachmentID}`, block_index: index,
      name, size: attachment.size_bytes, mimeType, ...(url ? { url } : {}),
    };
  });
  const prompt = turn.prompt ?? '';
  if (prompt) {
    blocks.push({
      type: 'content', key: `queued-turn:${queueID}:content`, block_index: blocks.length,
      block_type: 'markdown', content: prompt,
    });
  }
  return blocks;
}

function activityCounts(items: readonly FlowerActivityTimelineBlock['items'][number][]): FlowerActivityTimelineBlock['summary']['counts'] {
  const counts: Record<string, number> = {};
  for (const item of items) {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
    if (item.requires_approval) counts.approval = (counts.approval ?? 0) + 1;
  }
  return counts as FlowerActivityTimelineBlock['summary']['counts'];
}

function activityBlockSlice(
  threadID: string,
  messageID: string,
  block: Extract<FlowerRenderableMessageBlock, { type: 'activity' }>,
  start: number,
  end: number,
): Extract<FlowerRenderableMessageBlock, { type: 'activity' }> | null {
  const from = Math.max(0, Math.floor(start));
  const to = Math.max(from, Math.min(block.block.items.length, Math.floor(end)));
  const items = block.block.items.slice(from, to);
  if (items.length === 0) return null;
  const key = activityRenderableKey(threadID, messageID, {
    ...block.block,
    items,
  });
  return {
    type: 'activity',
    key,
    block_index: block.block_index,
    block: {
      ...block.block,
      summary: {
        ...block.block.summary,
        total_items: items.length,
        counts: activityCounts(items),
      },
      items,
    },
  };
}

type FlowerTimelineDecorationEntry = Extract<FlowerTimelineEntry, { type: 'context_compaction' }>;

function timelineDecorationEntry(decoration: FlowerTimelineDecoration): FlowerTimelineDecorationEntry {
  if (!trimString(decoration.decoration_id)) {
    throw new Error('Redi contract error: timeline decoration requires decoration_id.');
  }
  if (!trimString(decoration.compaction.operation_id)) {
    throw new Error('Redi contract error: context compaction decoration requires compaction payload.');
  }
  return {
    type: 'context_compaction',
    key: `timeline-decoration:${decoration.decoration_id}`,
    decoration,
  };
}

function timelineAnchorKey(decoration: FlowerTimelineDecoration): string {
  const anchor = decoration.anchor;
  const targetKind = trimString(anchor.target_kind);
  const messageID = trimString(anchor.message_id);
  const edge = trimString(anchor.edge);
  if (!messageID || (edge !== 'before' && edge !== 'after')) {
    throw new Error('Redi contract error: timeline decoration requires a valid timeline anchor.');
  }
  if (targetKind === 'message') {
    return `message:${messageID}:${edge}`;
  }
  if (targetKind === 'block' && anchor.block_index !== undefined) {
    return `block:${messageID}:${Math.max(0, Math.floor(Number(anchor.block_index)))}:${edge}`;
  }
  if (targetKind === 'activity_item' && anchor.block_index !== undefined && trimString(anchor.activity_item_id)) {
    return `activity-item:${messageID}:${Math.max(0, Math.floor(Number(anchor.block_index)))}:${trimString(anchor.activity_item_id)}:${edge}`;
  }
  throw new Error('Redi contract error: timeline decoration requires a valid timeline anchor.');
}

function decorationsByTimelineAnchor(
  decorations: readonly FlowerTimelineDecoration[],
): ReadonlyMap<string, readonly FlowerTimelineDecorationEntry[]> {
  const byAnchor = new Map<string, FlowerTimelineDecorationEntry[]>();
  const entries = decorations
    .filter(item => showCompaction(item.compaction))
    .map(timelineDecorationEntry)
    .sort((left, right) => left.decoration.compaction.canonical_ordinal - right.decoration.compaction.canonical_ordinal
      || left.decoration.decoration_id.localeCompare(right.decoration.decoration_id));

  for (const entry of entries) {
    const key = timelineAnchorKey(entry.decoration);
    byAnchor.set(key, [...(byAnchor.get(key) ?? []), entry]);
  }

  return byAnchor;
}

function timelineAnchorEntries(
  decorations: ReadonlyMap<string, readonly FlowerTimelineDecorationEntry[]>,
  key: string,
): readonly FlowerTimelineDecorationEntry[] {
  return decorations.get(key) ?? [];
}

function messageSegmentEntry(
  message: FlowerChatMessage,
  blocks: readonly FlowerRenderableMessageBlock[],
  segmentIndex: number,
  totalSegments: number,
): Extract<FlowerTimelineEntry, { type: 'message' }> | null {
  if (blocks.length === 0 && !message.goal && !message.references?.length && message.active_cursor !== true) return null;
  const activity = blocks.find((block) => block.type === 'activity' || block.type === 'tool_preview');
  return {
    type: 'message',
    key: activity?.key ?? (totalSegments <= 1 ? `message:${messageRenderID(message)}` : `message:${messageRenderID(message)}:segment:${segmentIndex}`),
    message: transcriptMessage(message),
    blocks,
  };
}

function messageTimelineEntries(
  threadID: string,
  message: FlowerChatMessage,
  decorations: ReadonlyMap<string, readonly FlowerTimelineDecorationEntry[]>,
): readonly FlowerTimelineEntry[] {
  const blocks = contentBlocksFromMessage(threadID, message);
  // User input is one presentation owner for its body, media, references and
  // actions. A context boundary must not manufacture a second reference-only
  // message. Assistant activity retains its finer-grained segmentation below.
  if (message.role === 'user') {
    const before = timelineAnchorEntries(decorations, `message:${message.id}:before`);
    const within = blocks.flatMap(block => [
      ...timelineAnchorEntries(decorations, `block:${message.id}:${block.block_index}:before`),
      ...timelineAnchorEntries(decorations, `block:${message.id}:${block.block_index}:after`),
    ]);
    const entry = messageSegmentEntry(message, blocks, 0, 1);
    return [...before, ...(entry ? [entry] : []), ...within, ...timelineAnchorEntries(decorations, `message:${message.id}:after`)];
  }
  type RawTimelineEntry = readonly FlowerRenderableMessageBlock[] | FlowerTimelineDecorationEntry;
  const isMessageSegment = (entry: RawTimelineEntry): entry is readonly FlowerRenderableMessageBlock[] => Array.isArray(entry);
  const rawEntries: RawTimelineEntry[] = [];
  let currentBlocks: FlowerRenderableMessageBlock[] = [];
  let activeActivityBlock: Extract<FlowerRenderableMessageBlock, { type: 'activity' }> | null = null;
  let activeActivityStart = 0;
  let activeActivityEnd = 0;

  const flushActivity = () => {
    if (!activeActivityBlock) return;
    const sliced = activityBlockSlice(threadID, message.id, activeActivityBlock, activeActivityStart, activeActivityEnd);
    if (sliced) currentBlocks.push(sliced);
    activeActivityBlock = null;
    activeActivityStart = 0;
    activeActivityEnd = 0;
  };
  const flushMessageSegment = () => {
    flushActivity();
    if (message.goal || currentBlocks.length > 0 || message.references?.length || message.active_cursor === true) {
      rawEntries.push(currentBlocks);
      currentBlocks = [];
    }
  };
  const addDecorations = (entries: readonly FlowerTimelineDecorationEntry[]) => {
    if (entries.length === 0) return;
    flushMessageSegment();
    rawEntries.push(...entries);
  };
  const appendActivityItem = (block: Extract<FlowerRenderableMessageBlock, { type: 'activity' }>, itemIndex: number) => {
    if (activeActivityBlock !== block || itemIndex !== activeActivityEnd) {
      flushActivity();
      activeActivityBlock = block;
      activeActivityStart = itemIndex;
      activeActivityEnd = itemIndex;
    }
    activeActivityEnd = itemIndex + 1;
  };

  addDecorations(timelineAnchorEntries(decorations, `message:${message.id}:before`));
  for (const block of blocks) {
    const blockKeyBefore = `block:${message.id}:${block.block_index}:before`;
    const blockKeyAfter = `block:${message.id}:${block.block_index}:after`;
    addDecorations(timelineAnchorEntries(decorations, blockKeyBefore));
    if (block.type !== 'activity') {
      flushActivity();
      currentBlocks.push(block);
    } else {
      block.block.items.forEach((item, itemIndex) => {
        addDecorations(timelineAnchorEntries(decorations, `activity-item:${message.id}:${block.block_index}:${item.item_id}:before`));
        appendActivityItem(block, itemIndex);
        addDecorations(timelineAnchorEntries(decorations, `activity-item:${message.id}:${block.block_index}:${item.item_id}:after`));
      });
    }
    addDecorations(timelineAnchorEntries(decorations, blockKeyAfter));
  }
  addDecorations(timelineAnchorEntries(decorations, `message:${message.id}:after`));
  flushMessageSegment();

  const messageSegments = rawEntries.filter(Array.isArray) as readonly (readonly FlowerRenderableMessageBlock[])[];
  const totalSegments = messageSegments.length;
  let segmentIndex = 0;
  return rawEntries.flatMap((entry): readonly FlowerTimelineEntry[] => {
    if (!isMessageSegment(entry)) return [entry];
    const segment = messageSegmentEntry(message, entry, segmentIndex, totalSegments);
    segmentIndex += 1;
    return segment ? [segment] : [];
  });
}

const emptyDecorations: readonly FlowerTimelineDecoration[] = [];
type MessageProjection = Readonly<{
  facts: FlowerChatMessage;
  messageID: string;
  threadID: string;
  activeCursor: boolean;
  decorations: readonly FlowerTimelineDecoration[];
  entries: readonly FlowerTimelineEntry[];
  goalActivity: boolean;
}>;
const messageProjections = new WeakMap<FlowerChatMessage, MessageProjection>();
const reactiveMessageProjections = new WeakMap<FlowerChatMessage, MessageProjection>();
const decorationProjections = new WeakMap<readonly FlowerTimelineDecoration[], ReadonlyMap<string, readonly FlowerTimelineDecorationEntry[]>>();
const decorationsByMessage = new WeakMap<readonly FlowerTimelineDecoration[], ReadonlyMap<string, readonly FlowerTimelineDecoration[]>>();
const parentEventProjections = new WeakMap<FlowerParentEvent, Extract<FlowerTimelineEntry, { type: 'parent_event' }>>();
const timelineProjections = new WeakMap<readonly FlowerChatMessage[], Readonly<{
  threadID: string;
  cursorID: string;
  decorations: readonly FlowerTimelineDecoration[];
  queued: FlowerThreadSnapshot['queued_turns'];
  input: FlowerThreadSnapshot['input_request'];
  error: FlowerThreadSnapshot['error'];
  execution: FlowerThreadSnapshot['current_execution'];
  status: FlowerThreadSnapshot['status'];
  parentEvents: readonly FlowerParentEvent[];
  entries: readonly FlowerTimelineEntry[];
}>>();
const queueProjections = new WeakMap<FlowerQueuedTurn, Readonly<{ threadID: string; entry: FlowerTimelineEntry }>>();

const emptyParentEvents: readonly FlowerParentEvent[] = [];

// Join only loaded facts, before tool grouping. Neither arrival order nor
// a review of the same version identifies the invocation that changed a Goal.
function coalesceGoalActivity(entries: readonly FlowerTimelineEntry[]): readonly FlowerTimelineEntry[] {
  const receipts = new Map<string, { entry: FlowerTimelineEntry; text: string; operation: string; ambiguous: boolean; item?: FlowerActivityItem }>();
  const identity = (message: FlowerChatMessage, call: string) => JSON.stringify([message.thread_id, message.turn_id, message.run_id, call]);
  for (const entry of entries) {
    if (entry.type !== 'message') continue;
    const message = readPresentationValue(entry.message);
    const goal = message.goal;
    if (!message.thread_id || !message.turn_id || !message.run_id || goal?.actor !== 'model' || goal.goal.actor !== 'model'
      || (goal.operation !== 'set' && goal.operation !== 'delete') || typeof goal.source_tool_call_id !== 'string' || !goal.source_tool_call_id.trim()) continue;
    const key = identity(message, goal.source_tool_call_id);
    receipts.set(key, { entry, text: goal.goal.text ?? '', operation: goal.operation, ambiguous: receipts.has(key) });
  }
  if (!receipts.size) return entries;
  const matches = new Set<FlowerActivityItem>();
  for (const entry of entries) {
    if (entry.type !== 'message') continue;
    const message = readPresentationValue(entry.message);
    for (const block of entry.blocks) {
      if (block.type !== 'activity') continue;
      for (const item of readPresentationValue(block.block).items) {
        if (!item.tool_id || historicalToolName(item.tool_name ?? '') !== 'goal_manage') continue;
        const receipt = receipts.get(identity(message, item.tool_id));
        if (!receipt || receipt.ambiguous) continue;
        if (receipt.item) { matches.delete(receipt.item); receipt.ambiguous = true; continue; }
        receipt.item = item;
        const goal = item.payload?.goal ?? item.field_summary?.values?.['/payload/goal'];
        if (goal && typeof goal === 'object' && 'operation' in goal && goal.operation === receipt.operation && 'applied' in goal && goal.applied === true
          && item.status === 'success' && !item.needs_attention && !item.requires_approval && !item.approval_state && !item.attention_reasons?.length
          && !item.payload?.error && !item.field_summary?.has_error && !item.field_summary?.uncertain_effect
          && !item.chips?.some(chip => chip.kind === 'effect_outcome' && chip.value === 'uncertain')
          && (item.severity === 'normal' || item.severity === 'quiet')) matches.add(item);
      }
    }
  }
  if (!matches.size) return entries;
  const paired = new Map([...receipts.values()].filter(receipt => receipt.operation === 'set' && receipt.item && matches.has(receipt.item)).map(receipt => [receipt.item!, receipt]));
  const represented = new Set([...paired.values()].map(receipt => receipt.entry));
  return entries.flatMap((entry): readonly FlowerTimelineEntry[] => {
    if (represented.has(entry)) return [];
    if (entry.type !== 'message' || !entry.blocks.some(block => block.type === 'activity' && readPresentationValue(block.block).items.some(item => matches.has(item)))) return [entry];
    const blocks = entry.blocks.flatMap((block): readonly FlowerRenderableMessageBlock[] => {
      if (block.type !== 'activity') return [block];
      const source = readPresentationValue(block.block);
      const items = source.items.flatMap(item => {
        const receipt = paired.get(item);
        if (!receipt) return matches.has(item) ? [] : [item];
        const goal = item.payload?.goal ?? item.field_summary?.values?.['/payload/goal'];
        return [{ ...item, payload: { ...item.payload, goal: { ...(goal as object), text: receipt.text } } }];
      });
      if (items.every((item, index) => item === source.items[index]) && items.length === source.items.length) return [block];
      return items.length ? [{ ...block, block: { ...source, items, summary: { ...source.summary, total_items: items.length, counts: activityCounts(items) } } }] : [];
    });
    const message = readPresentationValue(entry.message);
    return blocks.length || message.goal || message.references?.length || entry.message.active_cursor === true ? [{ ...entry, blocks }] : [];
  });
}

type TimelinePrefix = {
  threadID: string; reactive: boolean;
  rows: { source: FlowerChatMessage; facts: FlowerChatMessage; ordinal: number }[];
  ids: Set<string>; entries: FlowerTimelineEntry[]; positions: number[];
};

function projectFlowerTimelineEntries(thread: FlowerThreadSnapshot | null | undefined, parentEvents = thread?.parent_events ? thread.parent_events.events : emptyParentEvents,
  retained?: { prefix?: TimelinePrefix }): readonly FlowerTimelineEntry[] {
  if (!thread) return [];
  const threadID = thread.thread_id;
  const threadRunning = thread.status === 'running';
  let activeCursorMessageID = '';
  if (threadRunning) {
    const messages = readPresentationValue(thread.messages);
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = readPresentationValue(messages[index]);
      if (message.role === 'assistant' && message.active_cursor === true) { activeCursorMessageID = message.id; break; }
    }
  }
  const sourceDecorations = thread.timeline_decorations ?? emptyDecorations;
  const input = thread.status === 'waiting_user' ? thread.input_request : undefined;
  const previous = timelineProjections.get(thread.messages);
  if (previous && previous.threadID === thread.thread_id && previous.cursorID === activeCursorMessageID
    && previous.decorations === sourceDecorations && previous.queued === thread.queued_turns
    && previous.input === input && previous.error === thread.error && previous.status === thread.status
    && previous.execution?.turn_id === thread.current_execution?.turn_id && previous.execution?.run_id === thread.current_execution?.run_id
    && previous.parentEvents === parentEvents) return previous.entries;
  let decorations = decorationProjections.get(sourceDecorations);
  if (!decorations) {
    decorations = decorationsByTimelineAnchor(sourceDecorations);
    decorationProjections.set(sourceDecorations, decorations);
  }
  let messageDecorations = decorationsByMessage.get(sourceDecorations);
  if (!messageDecorations) {
    const byMessage = new Map<string, FlowerTimelineDecoration[]>();
    for (const decoration of sourceDecorations) {
      const id = decoration.anchor.message_id;
      const values = byMessage.get(id);
      if (values) values.push(decoration); else byMessage.set(id, [decoration]);
    }
    messageDecorations = byMessage;
    decorationsByMessage.set(sourceDecorations, byMessage);
  }
  const sources = readPresentationValue(thread.messages);
  const reactiveMembership = sources !== thread.messages;
  const retainPrefix = retained && threadRunning && !sourceDecorations.length && !parentEvents.length;
  let prefix = retainPrefix ? retained.prefix : undefined;
  if (prefix && (prefix.threadID !== threadID || prefix.reactive !== reactiveMembership
    || prefix.ids.has(activeCursorMessageID)
    || !prefix.rows.every((row, index) => sources[index] === row.source && row.facts.canonical_ordinal === row.ordinal))) prefix = undefined;
  if (retained) retained.prefix = prefix;
  const seenMessageIDs = new Set<string>();
  const positions: number[] = prefix?.positions.slice() ?? [];
  let lastPosition = positions.at(-1) ?? -Infinity;
  let ordered = true;
  const appendEntry = (entry: FlowerTimelineEntry, ordinal?: number) => {
    const position = ordinal ?? Infinity;
    if (position < lastPosition) ordered = false;
    lastPosition = position;
    positions.push(position);
    entries.push(entry);
  };
  // Membership replacement is the structural boundary. Reuse each cached row
  // from raw source identity without reopening thousands of store proxies.
  // Newly projected rows still receive the reactive message owner for growth.
  const projections = reactiveMembership ? reactiveMessageProjections : messageProjections;
  const entries: FlowerTimelineEntry[] = prefix?.entries.slice() ?? [];
  let goalActivity = false;
  const start = prefix?.rows.length ?? 0;
  let extending = Boolean(retainPrefix && sources.length - start >= 64);
  let lastOrdinal = prefix?.rows.at(-1)?.ordinal ?? 0;
  for (let index = start; index < sources.length; index++) {
    const source = sources[index];
    // A plain snapshot and a store can share raw facts, but only the store
    // projection may own live getters. Solid retains one proxy per raw object.
    const prior = projections.get(source);
    const facts = prior?.facts ?? readPresentationValue(source);
    const messageID = prior?.messageID ?? trimString(facts.id);
    if (!messageID || prefix?.ids.has(messageID) || seenMessageIDs.has(messageID)) { extending = false; continue; }
    seenMessageIDs.add(messageID);
    const activeCursor = messageID === activeCursorMessageID;
    const localDecorations = messageDecorations.get(messageID) ?? emptyDecorations;
    let messageEntries: readonly FlowerTimelineEntry[];
    if (prior && prior.threadID === threadID && prior.activeCursor === activeCursor
      && prior.decorations.length === localDecorations.length
      && prior.decorations.every((value, index) => value === localDecorations[index])) {
      messageEntries = prior.entries;
      goalActivity ||= prior.goalActivity;
    } else {
      const message = thread.messages[index];
      const projectedMessage = activeCursor === (facts.active_cursor === true)
        ? message
        // Cursor decoration must not snapshot reactive text/body fields.
        // This view lives as long as the cached message projection.
        : new Proxy(message, { get: (target, key, receiver) => key === 'active_cursor' ? activeCursor : Reflect.get(target, key, receiver) });
      messageEntries = messageTimelineEntries(threadID, projectedMessage, decorations);
      const hasGoalActivity = Boolean(facts.goal) || messageEntries.some(entry => entry.type === 'message'
        && entry.blocks.some(block => block.type === 'activity' && readPresentationValue(block.block).items.some(item => historicalToolName(item.tool_name ?? '') === 'goal_manage')));
      goalActivity ||= hasGoalActivity;
      projections.set(source, { facts, messageID, threadID, activeCursor, decorations: localDecorations, entries: messageEntries, goalActivity: hasGoalActivity });
    }
    for (const entry of messageEntries) {
      const ordinal = facts.canonical_ordinal !== undefined && entry.type === 'context_compaction' && entry.decoration.anchor.target_kind === 'message'
        && entry.decoration.anchor.edge === 'after'
        ? entry.decoration.compaction.canonical_ordinal : facts.canonical_ordinal;
      appendEntry(entry, ordinal);
    }
    if (extending) {
      const ordinal = facts.canonical_ordinal;
      if (!ordinal || ordinal < lastOrdinal || activeCursor || goalActivity || facts.live) extending = false;
      else {
        prefix ??= { threadID, reactive: reactiveMembership, rows: [], ids: new Set(), entries: [], positions: [] };
        prefix.rows.push({ source, facts, ordinal });
        prefix.ids.add(messageID);
        for (const entry of messageEntries) { prefix.entries.push(entry); prefix.positions.push(ordinal); }
        lastOrdinal = ordinal;
        retained!.prefix = prefix;
      }
    }
  }
  // Canonical Path positions order messages, their anchored decorations and
  // receipts together. Uncommitted tail rows retain their original order.
  const seenEvents = new Set<string>();
  for (const event of parentEvents) {
    if (seenEvents.has(event.id)) continue;
    seenEvents.add(event.id);
    const key = 'parent-event:' + event.id;
    let projected = parentEventProjections.get(event);
    if (!projected) { projected = { type: 'parent_event', key, event }; parentEventProjections.set(event, projected); }
    appendEntry(projected, event.canonical_ordinal);
  }
  // Most runtime documents already have canonical order. Retain that order
  // without a comparison sort; receipts/decorations still sort when required.
  if (!ordered) {
    const order = entries.map((_, index) => index).sort((a, b) => positions[a] - positions[b]);
    const sorted = order.map(index => entries[index]);
    for (let index = 0; index < entries.length; index++) entries[index] = sorted[index];
  }

  const queuedIDs = new Set<string>();
  for (const turn of thread.queued_turns ?? []) {
    const queueID = trimString(turn.queue_id);
    if (!queueID) throw new Error('Redi contract error: queued turn requires queue_id.');
    if (queuedIDs.has(queueID)) throw new Error(`Redi contract error: queued turn ${queueID} is duplicated.`);
    queuedIDs.add(queueID);
    const retained = queueProjections.get(turn);
    if (retained?.threadID === thread.thread_id) {
      entries.push(retained.entry);
      continue;
    }
    const blocks = queuedTurnBlocks(turn);
    if (blocks.length === 0) throw new Error(`Redi contract error: queued turn ${queueID} has no content.`);
    const entry: FlowerTimelineEntry = {
      type: 'queued_turn',
      key: `queued-turn:${thread.thread_id}:${queueID}`,
      turn,
      blocks,
    };
    queueProjections.set(turn, { threadID: thread.thread_id, entry });
    entries.push(entry);
  }
  if (thread.status === 'waiting_user' && thread.input_request) {
    entries.push({
      type: 'input_request',
      key: `input:${thread.input_request.prompt_id}`,
      request: thread.input_request,
    });
  }
  const error = thread.error ?? (thread.status === 'failed' ? { message: '' } : null);
  if (error && (thread.status === 'failed' || trimString(error.message))) {
    entries.push({
      type: 'error',
      key: `error:${JSON.stringify([thread.thread_id, thread.current_execution?.turn_id, thread.current_execution?.run_id, error.code, error.message])}`,
      error,
    });
  }
  const visibleEntries = goalActivity ? coalesceGoalActivity(entries) : entries;
  timelineProjections.set(thread.messages, {
    threadID: thread.thread_id, cursorID: activeCursorMessageID, decorations: sourceDecorations,
    queued: thread.queued_turns, input, error: thread.error, execution: thread.current_execution, status: thread.status, parentEvents, entries: visibleEntries,
  });
  return visibleEntries;
}

// Content lives in indexed reactive records. Only structural inputs invalidate
// the timeline, so text growth never re-groups all historical turns or rows.
export function createFlowerTimelineProjection() {
  let prior: readonly unknown[] | undefined;
  let entries: readonly FlowerTimelineEntry[] = [];
  const retained: { prefix?: TimelinePrefix } = {};
  return (thread: FlowerThreadSnapshot | null | undefined, parentEvents = thread?.parent_events?.events ?? emptyParentEvents) => {
    const inputs = [thread?.thread_id, thread?.messages, thread?.status, thread?.timeline_decorations, thread?.queued_turns, thread?.input_request, thread?.error, parentEvents];
    if (prior && inputs.every((value, index) => value === prior![index])) return entries;
    prior = inputs;
    entries = untrack(() => projectFlowerTimelineEntries(thread, parentEvents, retained));
    return entries;
  };
}

export function buildFlowerTimelineEntries(thread: FlowerThreadSnapshot | null | undefined, parentEvents = thread?.parent_events?.events ?? emptyParentEvents) {
  return untrack(() => projectFlowerTimelineEntries(thread, parentEvents));
}
