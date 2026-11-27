import type { JsonValue } from '@floegence/flowersec-core';
import { mapFlowerThread, type FlowerLiveThreadMapperOptions } from '../../../../../../../flower_ui/src/flowerLiveMapper';
import { mapRuntimeThreadView } from '../../../../../../../flower_ui/src/runtimeFlowerSurfaceAdapter';
import { sideWireRecord as record } from './sideConversation';

export function decodeSideList(raw: JsonValue, parent: string, options: FlowerLiveThreadMapperOptions) {
  if (!record(raw) || !Array.isArray(raw.threads) || raw.threads.length > 100 || (raw.next_cursor !== undefined && typeof raw.next_cursor !== 'string')) throw new Error('Invalid side conversation page.');
  const seen = new Set<string>([parent]);
  const threads = raw.threads.map(row => {
    if (!record(row) || typeof row.thread_id !== 'string' || !row.thread_id || seen.has(row.thread_id)) throw new Error('Invalid side conversation identity.');
    seen.add(row.thread_id);
    return mapFlowerThread(row, [], options, row.read_status);
  });
  if (raw.next_cursor && raw.next_cursor !== threads.at(-1)?.thread_id) throw new Error('Invalid side conversation cursor.');
  return {threads, nextCursor: raw.next_cursor};
}

export function decodeSideDetail(raw: JsonValue, child: string, options: FlowerLiveThreadMapperOptions) {
  if (!record(raw) || !record(raw.thread) || raw.thread.thread_id !== child || !record(raw.current) || raw.current.thread_id !== child || !record(raw.window)) throw new Error('Unexpected side conversation baseline.');
  return mapRuntimeThreadView(raw, {mapperOptions: options});
}
