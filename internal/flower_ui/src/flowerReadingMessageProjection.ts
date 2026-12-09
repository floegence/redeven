import type { ReadingNode } from './flowerReadingDocument';
import { contentBlocksFromMessage, type FlowerTimelineEntry } from './flowerTimelineProjection';
import { projectFlowerMessageItems } from './runtimeCurrentView';

export function readingMessage(threadID: string, node: ReadingNode): Extract<FlowerTimelineEntry, { type: 'message' }> | undefined {
  const item = node.item;
  if (!item || item.kind === 'thinking' || (item.kind === 'goal' && !item.goal && item.deferred?.goal)) return;
  const [message] = projectFlowerMessageItems({ thread_id: threadID, updated_at_ms: Date.parse(node.created_at) },
    [{ ...item, id: node.key.id, turn_id: node.turn_id, run_id: node.run_id, created_at: node.created_at }], 'reading');
  if (message) return { type: 'message', key: `message:${message.id}`, message, blocks: contentBlocksFromMessage(threadID, message) };
}
