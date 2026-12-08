import type { FlowerLiveStreamEnvelope, FlowerSubagentSummary } from './contracts/flowerSurfaceContracts';

export type FlowerChildChange = NonNullable<FlowerLiveStreamEnvelope['child_change']>;

export function applyFlowerChildChange(items: readonly FlowerSubagentSummary[], change: FlowerChildChange): readonly FlowerSubagentSummary[] {
  const index = items.findIndex(item => item.thread_id === change.thread_id);
  if (!change.summary) return index < 0 ? items : items.filter(item => item.thread_id !== change.thread_id);
  if (index >= 0) return items.map((item, position) => position === index ? change.summary! : item);
  return [...items, change.summary];
}
