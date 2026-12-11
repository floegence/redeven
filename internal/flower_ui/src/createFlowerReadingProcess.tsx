import { Match, Switch, createMemo, type Accessor, type JSX } from 'solid-js';
import { FlowerKeyedList } from './FlowerKeyedList';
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
    const text = new Map<string, string>();
    if (!owner) return text;
    for (const entry of tail()) {
      if (entry.type !== 'message') continue;
      const message = entry.message;
      if (message.thread_id !== owner.threadID || message.role !== 'assistant' || !message.turn_id || !message.run_id
        || !entry.blocks.some(block => block.type === 'content' && block.block_type !== 'thinking')
        || !owner.document.awaitingText({ turn_id: message.turn_id, run_id: message.run_id }, message.id)) continue;
      text.set(JSON.stringify([message.turn_id, message.run_id, message.id]), message.content);
    }
    return text;
  });
  const presentedText = (node: ReadingNode) => node.item?.kind === 'assistant'
    ? liveText().get(JSON.stringify([node.turn_id, node.run_id, node.key.id])) : undefined;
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
  const projection = createMemo(() => {
    session.revision();
    const owner = session.current(), process = activeProcess();
    if (owner && process) return projectReadingProcess(owner.document, process.key, owner.document.turn(readingRoot, process.turn_id!)?.outcome
      ? undefined : { process, threadID: owner.threadID, entries: unsettledEntries() });
  });
  const draftCalls = createMemo(() => {
    const process = activeProcess(), owner = session.current();
    if (owner && process && unsettledEntries().length) return readingDraftCalls(unsettledEntries(), projection()?.entries.length ?? 0, owner.threadID, process);
  });
  const hasDraftCalls = createMemo(() => Boolean(draftCalls()?.size));
  const draftApprovalIDs = createMemo(() => Array.from(draftCalls() ?? []).filter(([, call]) => call.approval).map(([id]) => id));
  const publishedCalls = createMemo(() => {
    if (!hasDraftCalls()) return;
    session.revision();
    const process = activeProcess(), owner = session.current();
    if (owner && process) return readingPublishedCalls(projection()?.rows ?? [], process, owner.document.rows);
  });
  const draftGroup = createMemo(() => {
    const parent = projection()?.parent;
    return parent?.kind === 'sequence' ? parent.id : undefined;
  });
  const activeCounts = (row: ReadingDisplayNode) => {
    const process = activeProcess();
    if (!process || process.turn_id !== row.turn_id || process.run_id !== row.run_id) return row;
    if (row.key.kind !== 'process' && draftGroup() !== row.key.id) return row;
    const calls = publishedCalls(), drafts = draftCalls();
    return calls && drafts ? readingCallTotals(row, calls, drafts) : row;
  };
  const draftBody = (renderEntry: ProcessRenderers['entry']) => {
    const members = createMemo(() => {
      session.revision();
      const rows = projection()?.rows, document = session.current()?.document;
      const published = new Set<string>();
      if (!rows || !document) return published;
      const last = rows.at(-1);
      const parts = draftGroup() && last ? last.parts ?? [last] : rows;
      for (const part of parts) {
        if (part.key.kind !== 'sequence') published.add(part.key.id);
        else if (document.initialized(part.key)) for (const member of document.rows(part.key)) published.add(member.key.id);
        else for (const tool of part.sequence_previews ?? []) published.add(tool.item_id);
      }
      return published;
    });
    const entries = createMemo(() => projection()?.entries.filter(entry => {
      const id = entry.message.id, owner = publishedCalls()?.owners.get(id);
      return !members().has(id) && (!owner || owner === draftGroup());
    }) ?? []);
    return <FlowerKeyedList scope={thread()?.thread_id} each={entries()} identity={entry => entry.key}>{entry =>
      <div data-flower-reading-draft={entry().message.id}>{renderEntry(entry)}</div>}
    </FlowerKeyedList>;
  };
  const placement = createMemo(() => {
    const process = activeProcess(), rows = rootRows(), owner = session.current();
    const rest = unsettledEntries().slice(projection()?.entries.length ?? 0).filter(entry => entry.type !== 'message' || entry.message.role !== 'assistant'
      || !liveText().has(JSON.stringify([entry.message.turn_id, entry.message.run_id, entry.message.id])));
    const owned: Extract<FlowerTimelineEntry, { type: 'message' }>[] = [];
    if (!owner || !process) return { owned, rest };
    const afterProcess = rows!.slice(rows!.indexOf(process) + 1);
    const publishedText = new Set([...afterProcess, ...owner.document.rows(process.key)].filter(node => node.item).map(node => node.key.id));
    const remaining = rest.filter(entry => entry.type !== 'message' || entry.message.turn_id !== process.turn_id || entry.message.run_id !== process.run_id
      || !publishedText.has(entry.message.id));
    let through = -1;
    for (const [index, entry] of remaining.entries()) {
      if (entry.type !== 'message' || entry.message.role !== 'assistant' || entry.message.turn_id !== process.turn_id || entry.message.run_id !== process.run_id) break;
      if (entry.blocks.some(block => block.type === 'activity' || block.type === 'tool_preview')) through = index;
    }
    for (const entry of remaining.slice(0, through + 1)) if (entry.type === 'message') owned.push(entry);
    return { owned, rest: remaining.slice(through + 1) };
  });
  const remainingTail = createMemo(() => placement().rest);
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
    const processDraftIDs = createMemo(() => {
      const current = projection();
      const drafts = current?.parent?.kind === 'process' ? current.entries : [];
      return [...drafts, ...placement().owned].map(entry => entry.message.id);
    });
    const draftHeadings = createMemo(() => readingDraftHeadings(projection()?.entries ?? []));
    const renderHeading = (heading: Accessor<ReadingHeading>) => <Switch><Match when={heading().argument}>{render.preview}</Match><Match when={heading().tool}>{render.tool}</Match></Switch>;
    const draftTail = createMemo(() => {
      const current = projection();
      if (current?.parent && current.entries.length) return { parent: current.parent, headings: draftHeadings(), body: () => draftBody(render.entry) };
    });
    return {
      get processOwner() { return activeProcess(); },
      get processDraftIDs() { return processDraftIDs(); },
      get activeRows() { return projection()?.rows; },
      renderHeading,
      get observedHeadings() { return observedHeadings(); },
      renderProcessTail: () => <FlowerKeyedList each={placement().owned} identity={entry => entry.key}>{entry =>
        <div data-flower-reading-draft={entry().message.id}>{render.entry(entry)}</div>}</FlowerKeyedList>,
      activeCounts,
      get mixedDraft() { return mixedDraft(); },
      get hasDraftWork() { return hasDraftWork(); },
      get draftApprovalIDs() { return draftApprovalIDs(); },
      get draftTail() { return draftTail(); },
      preserveLiveText: (node: ReadingNode) => presentedText(node) !== undefined,
    };
  }
  return { rootRows, publishedRuns, presentedText, remainingTail, timelineProps, toolTitle };
}
