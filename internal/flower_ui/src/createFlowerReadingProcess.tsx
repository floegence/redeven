import { Match, Switch, createMemo, type Accessor, type JSX } from 'solid-js';
import { FlowerKeyedList } from './FlowerKeyedList';
import { readingRoot, type ReadingExecution, type ReadingNode } from './flowerReadingDocument';
import type { createFlowerReadingSession } from './flowerReadingSession';
import { createFlowerReadingTail } from './flowerReadingTail';
import { readingCallTotals, readingDraftCalls, readingProcessGroups, readingProcessTail, readingPublishedCalls, type ReadingDisplayNode } from './flowerReadingActivityGroups';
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
  thread: Accessor<FlowerThreadSnapshot | undefined | null>, liveEntries: Accessor<readonly FlowerTimelineEntry[]>,
  activeReadingExecution: (threadID: string) => ReadingExecution | undefined) {
  const rootRows = createMemo(() => {
    session.revision();
    return session.current()?.document.rows(readingRoot);
  });
  const publishedRuns = createMemo(() => new Set(rootRows()?.flatMap(node => node.key.kind === 'process' && node.run_id ? [node.run_id] : [])));
  const activeProcess = createMemo(() => {
    session.revision();
    const owner = session.current();
    const process = rootRows()?.at(-1);
    if (!owner || process?.key.kind !== 'process' || owner.document.hasMore(readingRoot, 'after')) return;
    const active = activeReadingExecution(owner.threadID);
    if (!active || process.turn_id !== active.turn_id || process.run_id !== active.run_id) return;
    return process;
  });
  const tail = createFlowerReadingTail(session, thread, liveEntries);
  const liveAssistantIDs = createMemo(() => {
    const owner = session.current();
    if (!owner) return new Set<string>();
    return new Set(tail().flatMap(entry => {
      if (entry.type !== 'message') return [];
      const message = entry.message;
      if (message.thread_id !== owner.threadID || message.role !== 'assistant' || !message.turn_id || !message.run_id
        || !entry.blocks.some(block => block.type === 'content' && block.block_type !== 'thinking')
        || !owner.document.awaitingText({ turn_id: message.turn_id, run_id: message.run_id }, message.id)) return [];
      return [JSON.stringify([message.turn_id, message.run_id, message.id])];
    }));
  });
  const preservesLiveText = (node: ReadingNode) => {
    if (node.item?.kind !== 'assistant' || !node.turn_id || !node.run_id) return false;
    return liveAssistantIDs().has(JSON.stringify([node.turn_id, node.run_id, node.key.id]));
  };
  const isPendingAssistantText = (entry: FlowerTimelineEntry) => entry.type === 'message' && entry.message.role === 'assistant'
    && entry.message.turn_id && entry.message.run_id
    && liveAssistantIDs().has(JSON.stringify([entry.message.turn_id, entry.message.run_id, entry.message.id]));
  const activeGroups = createMemo(() => {
    session.revision();
    const owner = session.current(), process = activeProcess();
    if (!owner || !process) return;
    return readingProcessGroups(owner.document, process.key);
  });
  const projection = createMemo(() => {
    session.revision();
    const owner = session.current(), process = activeProcess(), rows = activeGroups();
    if (owner && process && rows) return readingProcessTail(rows, process, owner.threadID, tail(), !owner.document.hasMore(process.key, 'after'));
  });
  const draftCalls = createMemo(() => {
    const process = activeProcess(), owner = session.current();
    if (owner && process && tail().length) return readingDraftCalls(tail(), projection()?.entries.length ?? 0, owner.threadID, process);
  });
  const hasDraftCalls = createMemo(() => Boolean(draftCalls()?.size));
  const draftApprovalIDs = createMemo(() => Array.from(draftCalls() ?? []).filter(([, call]) => call.approval).map(([id]) => id));
  const publishedCalls = createMemo(() => {
    if (!hasDraftCalls()) return;
    session.revision();
    const process = activeProcess(), owner = session.current();
    if (owner && process) return readingPublishedCalls(activeGroups() ?? [], process, owner.document.rows);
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
      const rows = activeGroups(), document = session.current()?.document;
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
  const remainingTail = createMemo(() => tail().slice(projection()?.entries.length ?? 0));
  const hasDraftWork = createMemo(() => {
    const process = activeProcess();
    if (!process) return false;
    return remainingTail().some(entry => {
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
    return Boolean(process && remainingTail().some(entry => entry.type === 'message' && entry.message.turn_id === process.turn_id && entry.message.run_id === process.run_id
      && entry.blocks.some(block => block.type === 'content' && block.block_type !== 'thinking')));
  });
  function timelineProps(render: ProcessRenderers) {
    type DraftHeading = { preview?: FlowerToolCallPreviewBlock; tool?: FlowerActivityItem };
    const draftHeadings = createMemo(() => {
      const result = new Map<string, DraftHeading>();
      let recent: FlowerActivityItem | undefined;
      for (const entry of projection()?.entries ?? []) for (const block of entry.blocks) {
        if (block.type === 'tool_preview') result.set(entry.message.id, { preview: block.block });
        if (block.type === 'activity') for (const item of block.block.items) {
          if (item.status === 'pending' || item.status === 'running' || item.status === 'waiting') result.set(item.item_id, { tool: item });
          recent = item;
        }
      }
      if (!result.size && recent) result.set(recent.item_id, { tool: recent });
      return result;
    });
    const draftHeading = (id: string) => {
      const heading = () => draftHeadings().get(id);
      return <Switch><Match when={heading()?.preview}>{render.preview}</Match><Match when={heading()?.tool}>{render.tool}</Match></Switch>;
    };
    const draftTail = createMemo(() => {
      const current = projection();
      if (current?.entries.length) return { parent: current.parent, previewIDs: [...draftHeadings().keys()], heading: draftHeading, body: () => draftBody(render.entry) };
    });
    return {
      get activeRows() { return projection()?.rows; },
      activeCounts,
      get mixedDraft() { return mixedDraft(); },
      get hasDraftWork() { return hasDraftWork(); },
      get draftApprovalIDs() { return draftApprovalIDs(); },
      get draftTail() { return draftTail(); },
      preserveLiveText: preservesLiveText,
    };
  }
  return { rootRows, publishedRuns, tail, remainingTail, timelineProps, isPendingAssistantText };
}
