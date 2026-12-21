import { createSignal } from 'solid-js';

export type FlowerTimelineReceipt = Readonly<{ live: boolean; restoration: number }>;

export function createFlowerTimelineReceipt(published: () => void) {
  const [receipt, set] = createSignal<FlowerTimelineReceipt>({ live: false, restoration: 0 });
  // Only runtime receipts release a transient inspection. Hydrating earlier
  // body text or paging a disclosure is a local layout change.
  const observe = (live: boolean, runtime = true) => {
    if (runtime) published();
    set(previous => live
      ? previous.live ? previous : { ...previous, live: true }
      : { live: false, restoration: previous.restoration + 1 });
  };
  return { receipt, observe };
}
