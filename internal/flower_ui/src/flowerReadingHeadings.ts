import type { FlowerActivityItem, FlowerToolCallPreviewBlock } from './contracts/flowerSurfaceContracts';
import type { ReadingToolPreview } from './flowerReadingDocument';
import { readingToolHeading } from './flowerReadingTool';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';

export type ReadingHeading = Readonly<{ id: string; tool: FlowerActivityItem; argument?: never } | { id: string; argument: FlowerToolCallPreviewBlock; tool?: never }>;

export function readingDraftHeadings(entries: readonly Extract<FlowerTimelineEntry, { type: 'message' }>[]) {
  const headings: ReadingHeading[] = [];
  for (const entry of entries) for (const block of entry.blocks) {
    if (block.type === 'tool_preview') headings.push({ id: entry.message.id, argument: block.block });
    if (block.type === 'activity') for (const tool of block.block.items) headings.push({ id: tool.item_id, tool });
  }
  return headings.reverse();
}

export function publishedHeading(preview: ReadingToolPreview, draft?: ReadingHeading): ReadingHeading {
  if (draft && preview.status === 'running') return draft;
  return { id: preview.item_id, tool: { ...readingToolHeading(preview.item_id, preview), started_at_unix_ms: preview.started_at_unix_ms, ended_at_unix_ms: preview.ended_at_unix_ms } };
}

export const headingActive = (heading: ReadingHeading) => !heading.tool || ['pending', 'running', 'waiting'].includes(heading.tool.status);

export function readingHeadings(previews: readonly ReadingToolPreview[] = [], drafts: readonly ReadingHeading[] = [], observed?: ReadonlyMap<string, ReadingHeading>) {
  const heads = new Map(drafts.map(heading => [heading.id, heading]));
  for (const preview of previews) heads.set(preview.item_id, publishedHeading(preview, observed?.get(preview.item_id)));
  const values = [...heads.values()], active = values.filter(headingActive);
  return active.length ? active : values.slice(0, 1);
}
