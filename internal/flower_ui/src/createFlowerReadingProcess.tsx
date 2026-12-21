import { Match, Switch, createMemo, type Accessor, type JSX } from 'solid-js';
import type { ReadingHeading } from './flowerReadingHeadings';
import { readingToolTitle } from './flowerReadingTool';
import { readingRoot, type ReadingNode } from './flowerReadingDocument';
import type { createFlowerReadingSession } from './flowerReadingSession';
import { canRetainReadingDrafts, createFlowerReadingTail } from './flowerReadingTail';
import { projectReadingProcess, provisionalReadingAnswer, readingCallTotals, readingDraftCalls, reconcileReadingCalls, type ReadingDisplayNode } from './flowerReadingActivityGroups';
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
  const calls = createMemo<ReturnType<typeof reconcileReadingCalls> | undefined>(previous => {
    session.revision();
    const owner = session.current(), current = thread(), execution = current?.current_execution;
    if (!owner || !execution || owner.threadID !== current.thread_id) return;
    const observed = owner.pending() === 'opening' ? '' : owner.observed();
    return reconcileReadingCalls(owner.document, owner.threadID, execution, activeProcess(), observed, tail(), canRetainReadingDrafts(current) ? previous : undefined);
  });
  const toolTitle = (node: ReadingNode) => {
    const title = readingToolTitle(node), observed = calls()?.headings.get(node.key.id)?.tool;
    if (observed && node.turn_id === activeProcess()?.turn_id && node.run_id === activeProcess()?.run_id && title.status === 'running') {
      return { ...title, status: observed.status, started_at_unix_ms: observed.started_at_unix_ms, ended_at_unix_ms: observed.ended_at_unix_ms };
    }
    return title;
  };
  const placement = createMemo(() => {
    session.revision();
    const process = activeProcess(), rows = rootRows(), owner = session.current();
    type Message = Extract<FlowerTimelineEntry, { type: 'message' }>;
    const owned: Message[] = [];
    let pendingAnswers: Map<string, Message[]> | undefined;
    const rest = (calls()?.entries ?? tail()).filter(entry => {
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
    if (!owner || !process) return;
    const { owned, rest, pendingAnswers } = placement();
    const { rows } = projectReadingProcess(owner.document, process.key, { process, threadID: owner.threadID, entries: owned });
    // The last visible answer owns the action space even in a mixed process.
    // Completion can precede the page that replaces it with the real footer.
    const last = rows.at(-1), execution = thread()?.current_execution;
    const answerTail = Boolean(last && execution && (execution.status === 'running' || execution.status === 'success')
      && rootRows()?.at(-1) === process && !rest.length && !pendingAnswers?.has(process.key.id)
      && !owner.document.hasMore(process.key, 'after') && !owner.document.turn(readingRoot, execution.turn_id)?.outcome
      && provisionalReadingAnswer(process, last));
    return { id: process.key.id, rows, answerTail };
  });
  const draftCalls = createMemo(() => readingDraftCalls(projection()?.rows ?? []));
  const draftApprovalIDs = createMemo(() => Array.from(draftCalls()).filter(([, call]) => call.approval).map(([id]) => id));
  const activeCounts = (row: ReadingDisplayNode) => {
    const process = activeProcess(), published = calls();
    if (!draftCalls().size || !published || !process || process.turn_id !== row.turn_id || process.run_id !== row.run_id || row.key.kind !== 'process' && !row.drafts) return row;
    return readingCallTotals(row, published, draftCalls());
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
      get activeProcess() { return projection(); },
      get pendingAnswers() { return pendingAnswers(); },
      renderHeading,
      get observedHeadings() { return calls()?.headings; },
      get turnHeading() { return calls()?.turnHeading; },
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
