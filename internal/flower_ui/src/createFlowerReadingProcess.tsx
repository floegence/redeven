import { Match, Switch, createMemo, type Accessor, type JSX } from 'solid-js';
import { readingDraftHeadings, type ReadingHeading } from './flowerReadingHeadings';
import { readingToolTitle } from './flowerReadingTool';
import { readingRoot, type ReadingNode } from './flowerReadingDocument';
import type { createFlowerReadingSession } from './flowerReadingSession';
import { createFlowerReadingTail } from './flowerReadingTail';
import { projectReadingProcess, readingCallTotals, readingDraftCalls, readingPublishedCalls, type ReadingDisplayNode } from './flowerReadingActivityGroups';
import type { FlowerActivityItem, FlowerThreadSnapshot, FlowerToolCallPreviewBlock } from './contracts/flowerSurfaceContracts';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';

type ProcessRenderers = {
  entry: (entry: Accessor<Extract<FlowerTimelineEntry, {type: 'message'}>>) => JSX.Element;
  preview: (block: Accessor<FlowerToolCallPreviewBlock>) => JSX.Element;
  tool: (tool: Accessor<FlowerActivityItem>) => JSX.Element;
};

// Determine membership from the owning document and exact execution. Each surface
// supplies presentation callbacks with only the actions available to its reader.
export function createFlowerReadingProcess(session: ReturnType<typeof createFlowerReadingSession>,
  thread: Accessor<FlowerThreadSnapshot | undefined | null>, liveEntries: Accessor<readonly FlowerTimelineEntry[]>) {
  const rootRows = createMemo(() => {
    session.revision();
    return session.current()?.document.rows(readingRoot);
  });
  const publishedRuns = createMemo(() => new Set(rootRows()?.flatMap(node => node.key.kind === 'process' && node.run_id ? [node.run_id] : [])));
  const activeProcess = createMemo(() => {
    session.revision();
    const owner = session.current();
    const execution = thread()?.current_execution;
    if (!owner || !execution || owner.document.hasMore(readingRoot, 'after')) return;
    return rootRows()?.find(node => node.key.kind === 'process' && node.turn_id === execution.turn_id && node.run_id === execution.run_id);
  });
  const tail = createFlowerReadingTail(session, thread, liveEntries);
  const liveText = createMemo(() => {
    session.revision();
    const owner = session.current();
    const text = new Map<string, string | undefined>();
    if (!owner) return text;
    for (const entry of tail()) {
      if (entry.type !== 'message') continue;
      const message = entry.message;
      if (message.thread_id !== owner.threadID || message.role !== 'assistant' || !message.turn_id || !message.run_id
        || !entry.blocks.some(block => block.type === 'content' && block.block_type !== 'thinking')) continue;
      const state = owner.document.answerState({ turn_id: message.turn_id, run_id: message.run_id }, message.id);
      if (state !== 'absent') text.set(JSON.stringify([message.turn_id, message.run_id, message.id]), state === 'loading' ? message.content : undefined);
    }
    return text;
  });
  const presentedText = (node: ReadingNode) => node.item?.kind === 'assistant'
    ? session.current()?.document.presentedAnswer(node) ?? liveText().get(JSON.stringify([node.turn_id, node.run_id, node.key.id])) : undefined;
  const observedHeadings = createMemo(() => {
    const process = activeProcess();
    const entries = process ? tail().filter((entry): entry is Extract<FlowerTimelineEntry, { type: 'message' }> => entry.type === 'message'
      && entry.message.turn_id === process.turn_id && entry.message.run_id === process.run_id) : [];
    return new Map(readingDraftHeadings(entries).map(heading => [heading.id, heading]));
  });
  const toolTitle = (node: ReadingNode) => {
    const title = readingToolTitle(node), observed = observedHeadings().get(node.key.id)?.tool;
    if (observed && node.turn_id === activeProcess()?.turn_id && node.run_id === activeProcess()?.run_id && title.status === 'running') {
      return { ...title, status: observed.status, started_at_unix_ms: observed.started_at_unix_ms, ended_at_unix_ms: observed.ended_at_unix_ms };
    }
    return title;
  };
  const unsettledEntries = createMemo(() => {
    session.revision();
    const process = activeProcess(), document = session.current()?.document, entries = tail();
    if (!document || !process || !observedHeadings().size) return entries;
    const settled = document.turn(readingRoot, process.turn_id!)?.outcome;
    const { owners } = readingPublishedCalls(document.rows(process.key), process, document.rows);
    return entries.filter(entry => entry.type !== 'message' || !observedHeadings().has(entry.message.id) || !settled && !owners.has(entry.message.id));
  });
  const placement = createMemo(() => {
    session.revision();
    const process = activeProcess(), rows = rootRows(), owner = session.current();
    type Message = Extract<FlowerTimelineEntry, { type: 'message' }>;
    const owned: Message[] = [];
    let pendingAnswers: Map<string, Message[]> | undefined;
    const rest = unsettledEntries().filter(entry => {
      if (entry.type !== 'message') return true;
      const message = entry.message;
      if (message.role === 'assistant') return !liveText().has(JSON.stringify([message.turn_id, message.run_id, message.id]));
      if (!owner || message.thread_id !== owner.threadID || message.status !== 'sending' || !message.turn_id
        || !entry.blocks.some(block => block.type === 'input_response')) return true;
      const parent = rows?.find(node => node.key.kind === 'process' && node.turn_id === message.turn_id);
      if (!parent) return thread()?.current_execution?.turn_id === message.turn_id;
      pendingAnswers ??= new Map();
      const answers = pendingAnswers.get(parent.key.id) ?? [];
      answers.push(entry);
      pendingAnswers.set(parent.key.id, answers);
      return false;
    });
    if (!owner || !process || owner.document.hasMore(process.key, 'after')) return { owned, rest, pendingAnswers };
    const afterProcess = rows!.slice(rows!.indexOf(process) + 1);
    const publishedText = new Set([...afterProcess, ...owner.document.rows(process.key)].filter(node => node.item).map(node => node.key.id));
    const remaining = rest.filter(entry => entry.type !== 'message' || entry.message.turn_id !== process.turn_id || entry.message.run_id !== process.run_id
      || !publishedText.has(entry.message.id));
    let through = -1;
    for (const [index, entry] of remaining.entries()) {
      if (entry.type !== 'message' || entry.message.role !== 'assistant' || entry.message.thread_id !== owner.threadID || entry.message.turn_id !== process.turn_id || entry.message.run_id !== process.run_id) break;
      if (entry.blocks.some(block => block.type === 'activity' || block.type === 'tool_preview' || block.type === 'content' && block.block_type === 'thinking')) through = index;
    }
    for (const entry of remaining.slice(0, through + 1)) if (entry.type === 'message') owned.push(entry);
    return { owned, rest: remaining.slice(through + 1), pendingAnswers };
  });
  const projection = createMemo(() => {
    session.revision();
    const owner = session.current(), process = activeProcess();
    if (owner && process) return projectReadingProcess(owner.document, process.key, { process, threadID: owner.threadID, entries: placement().owned });
  });
  const draftCalls = createMemo(() => readingDraftCalls(projection()?.rows ?? []));
  const draftApprovalIDs = createMemo(() => Array.from(draftCalls()).filter(([, call]) => call.approval).map(([id]) => id));
  const publishedCalls = createMemo(() => {
    if (!draftCalls().size) return;
    session.revision();
    const process = activeProcess(), owner = session.current();
    if (owner && process) return readingPublishedCalls(projection()?.rows ?? [], process, owner.document.rows);
  });
  const activeCounts = (row: ReadingDisplayNode) => {
    const process = activeProcess(), calls = publishedCalls();
    if (!calls || !process || process.turn_id !== row.turn_id || process.run_id !== row.run_id || row.key.kind !== 'process' && !row.drafts) return row;
    return readingCallTotals(row, calls, draftCalls());
  };
  const remainingTail = createMemo(() => placement().rest);
  const pendingAnswers = createMemo(() => placement().pendingAnswers);
  const hasDraftWork = createMemo(() => {
    const process = activeProcess();
    if (!process) return false;
    return placement().owned.length > 0 || remainingTail().some(entry => {
      if (entry.type === 'parent_event') return entry.event.parent_turn_id === process.turn_id;
      if (entry.type === 'context_compaction') {
        const compaction = entry.decoration.compaction;
        return compaction.turn_id === process.turn_id && (!compaction.run_id || compaction.run_id === process.run_id);
      }
      if (entry.type !== 'message' || entry.message.turn_id !== process.turn_id || entry.message.run_id !== process.run_id) return false;
      return entry.blocks.some(block => block.type === 'tool_preview' || block.type === 'activity' || block.type === 'input_response');
    });
  });
  const mixedDraft = createMemo(() => {
    const process = activeProcess();
    return Boolean(process && [...placement().owned, ...remainingTail()].some(entry => entry.type === 'message' && entry.message.turn_id === process.turn_id && entry.message.run_id === process.run_id
      && entry.blocks.some(block => block.type === 'content' && block.block_type !== 'thinking')));
  });
  function timelineProps(render: ProcessRenderers) {
    const renderHeading = (heading: Accessor<ReadingHeading>) => <Switch><Match when={heading().argument}>{render.preview}</Match><Match when={heading().tool}>{render.tool}</Match></Switch>;
    return {
      get processOwner() { return activeProcess(); },
      get pendingAnswers() { return pendingAnswers(); },
      get activeRows() { return projection()?.rows; },
      renderHeading,
      get observedHeadings() { return observedHeadings(); },
      renderDraft: render.entry,
      activeCounts,
      get mixedDraft() { return mixedDraft(); },
      get hasDraftWork() { return hasDraftWork(); },
      get draftApprovalIDs() { return draftApprovalIDs(); },
      preserveLiveText: (node: ReadingNode) => presentedText(node) !== undefined,
    };
  }
  return { rootRows, publishedRuns, presentedText, remainingTail, timelineProps, toolTitle };
}
