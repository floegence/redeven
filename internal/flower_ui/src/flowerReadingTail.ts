import { createMemo, type Accessor } from 'solid-js';
import type { FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { createFlowerReadingDocument } from './flowerReadingDocument';
import type { createFlowerReadingSession } from './flowerReadingSession';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';

type AssistantRow = Extract<FlowerTimelineEntry, { type: 'message' }>;

export function canRetainReadingDrafts(thread: Pick<FlowerThreadSnapshot, 'current_execution' | 'run_progress'>) {
  const status = thread.current_execution?.status, retry = thread.run_progress?.retry;
  return status !== 'canceled' && status !== 'failed' && status !== 'read_only'
    && retry?.replaced_attempt_epoch === undefined && !retry?.replaced_attempt_id;
}

export function belongsInReadingTail(entry: FlowerTimelineEntry): boolean {
  switch (entry.type) {
    case 'message': return Boolean(entry.message.live || !entry.message.canonical_ordinal);
    case 'parent_event': return !entry.event.canonical_ordinal;
    case 'context_compaction': return !entry.decoration.compaction.canonical_ordinal;
    default: return true;
  }
}

export function createFlowerReadingTail(session: ReturnType<typeof createFlowerReadingSession>,
  thread: Accessor<Pick<FlowerThreadSnapshot, 'current_execution' | 'run_progress'> | undefined | null>, liveEntries: Accessor<readonly FlowerTimelineEntry[]>) {
  let priorDraft: { document: ReturnType<typeof createFlowerReadingDocument>; generation: number; leaf: string; turnID: string; runID: string; messages: AssistantRow[] } | undefined;
  return createMemo(() => {
    const entries = liveEntries();
    session.revision();
    const owner = session.current(), current = thread(), execution = current?.current_execution;
    const leaf = owner?.document.leaf();
    if (!owner || !execution || !leaf) {
      priorDraft = undefined;
      return entries;
    }
    const generation = owner.document.generation();
    const previous = priorDraft?.document === owner.document && priorDraft.generation === generation
      && priorDraft.turnID === execution.turn_id && priorDraft.runID === execution.run_id ? priorDraft : undefined;
    const belongs = (entry: FlowerTimelineEntry): entry is AssistantRow => entry.type === 'message' && entry.message.role === 'assistant'
      && entry.message.thread_id === owner.threadID && entry.message.turn_id === execution.turn_id && entry.message.run_id === execution.run_id;
    let result = entries, messages = entries.filter(belongs);
    if (previous && canRetainReadingDrafts(current)
      && previous.messages.some((entry, index) => entry.key !== messages[index]?.key)) {
      const incoming = new Map(entries.map(entry => [entry.key, entry]));
      const pending = owner.pending();
      const awaitingPage = pending !== undefined && pending !== 'opening' && pending.leaf !== leaf;
      const keep = previous.messages.filter(entry => {
        if (incoming.has(entry.key) || entry.message.draft_disposition === 'withdrawn') return false;
        if (entry.blocks.some(block => block.type === 'content' && block.block_type !== 'thinking')) {
          const state = owner.document.answerState(execution, entry.message.id);
          if (state !== 'absent') return state === 'loading';
          return awaitingPage || pending === 'opening' || entry.message.draft_disposition === 'published' && previous.leaf === leaf;
        }
        return awaitingPage && previous.leaf === leaf;
      });
      if (keep.length) {
        const retained = new Set(keep);
        const prefix = previous.messages.flatMap(entry => {
          const next = incoming.get(entry.key);
          incoming.delete(entry.key);
          return next ? [next] : retained.has(entry) ? [entry] : [];
        });
        result = [...prefix, ...incoming.values()];
        messages = result.filter(belongs);
      }
    }
    priorDraft = { document: owner.document, generation, leaf, turnID: execution.turn_id, runID: execution.run_id, messages };
    return result;
  });
}
