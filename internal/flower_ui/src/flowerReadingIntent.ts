import { createSignal, untrack } from 'solid-js';

export type PendingReturn = Readonly<{ current: () => boolean; cancel: () => void }>;

// A reader owns its destination. Loading a replacement delays the move to that
// destination. Presses, disclosure motion and DOM lifetimes have no vote here.
export function createFlowerReadingIntent(selected: () => boolean) {
  // A ticket already means latest. It delays position writes until the
  // replacement is installed, without an intermediate history notification.
  const [state, setState] = createSignal<'latest' | 'history' | PendingReturn>('latest');
  let interruption = 0;
  const wantsLatest = () => state() !== 'history';
  const waiting = () => typeof state() === 'object';
  const follow = () => { setState('latest'); };
  const read = () => {
    interruption++;
    setState('history');
  };
  const defer = (): PendingReturn => {
    const request: PendingReturn = {
      current: () => state() === request && !selected(),
      cancel: () => { if (untrack(state) === request) setState('history'); },
    };
    setState(request);
    return request;
  };
  const detach = () => {
    const previous = untrack(state);
    if (typeof previous === 'object') previous.cancel();
  };
  return { wantsLatest, waiting, follow, read, defer, revision: () => interruption, detach };
}
