import { createSignal } from 'solid-js';

export type FlowerTimelineReceipt = Readonly<{ live: boolean; restoration: number }>;

export function createFlowerTimelineReceipt() {
  const [receipt, set] = createSignal<FlowerTimelineReceipt>({ live: false, restoration: 0 });
  const observe = (live: boolean) => set(previous => live
    ? previous.live ? previous : { ...previous, live: true }
    : { live: false, restoration: previous.restoration + 1 });
  return { receipt, observe };
}
