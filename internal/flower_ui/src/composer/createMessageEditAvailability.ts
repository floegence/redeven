import { createEffect, createSignal, on, onCleanup, type Accessor } from 'solid-js';
import type { FlowerMessageEditDraft } from '../contracts/flowerSurfaceContracts';

// A transcript has one canonical edit target, not one eligibility read per row.
// A displayed candidate is only an invitation to read; it never authorizes an edit.
export function createMessageEditAvailability(identity: Accessor<string>, load: (signal: AbortSignal) => Promise<FlowerMessageEditDraft>) {
  const [draft, setDraft] = createSignal<FlowerMessageEditDraft>();
  const [pending, setPending] = createSignal(false);
  let read: Promise<FlowerMessageEditDraft> | undefined;
  let controller: AbortController | undefined;
  createEffect(on(identity, () => {
    read = undefined; setDraft(undefined); setPending(false);
    controller = new AbortController();
    onCleanup(() => controller?.abort());
  }));
  const request = (retry = false) => {
    const owner = controller!;
    if (!read || retry && !pending() && !draft()) {
      setPending(true);
      read = load(owner.signal).then(result => {
        owner.signal.throwIfAborted(); setDraft(result); return result;
      }).finally(() => { if (!owner.signal.aborted) setPending(false); });
    }
    return read;
  };
  return { draft, pending, request };
}
