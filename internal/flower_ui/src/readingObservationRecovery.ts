import { historyReadRetryDelay } from './historyReadRecovery';

// One pending repair per displayed reading interest. Failed publications fence
// their revision immediately; retries are paced without a lifetime retry limit.
export function createReadingObservationRecovery() {
  let key = '';
  let attempt = 0;
  let pending: { controller: AbortController; cancel: () => void; running: boolean; again: boolean } | undefined;
  const cancel = () => { pending?.cancel(); pending = undefined; };
  return {
    schedule(scope: string, signal: AbortSignal, read: (signal: AbortSignal) => Promise<void>): boolean {
      if (signal.aborted) return false;
      if (key !== scope) { cancel(); key = scope; attempt = 0; }
      if (pending) { if (pending.running) { pending.again = true; return true; } return false; }
      const controller = new AbortController();
      const owner = { controller, running: false, again: false, cancel: () => {
        clearTimeout(timer); signal.removeEventListener('abort', owner.cancel); controller.abort();
        if (pending === owner) pending = undefined;
      } };
      const timer = setTimeout(() => {
        owner.running = true;
        void read(controller.signal).finally(() => {
          signal.removeEventListener('abort', owner.cancel);
          if (pending === owner) {
            pending = undefined;
            if (owner.again && !signal.aborted) this.schedule(scope, signal, read);
          }
        });
      }, historyReadRetryDelay(attempt++));
      pending = owner;
      signal.addEventListener('abort', owner.cancel, { once: true });
      return true;
    },
    healthy() { attempt = 0; },
    reset() { cancel(); key = ''; attempt = 0; },
  };
}
