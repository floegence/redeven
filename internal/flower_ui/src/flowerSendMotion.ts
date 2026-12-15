import { onCleanup } from 'solid-js';

const ARRIVAL_MS = 160;

type Arrival = { start: number; rows: Set<HTMLElement>; timer: number };

// The preview and published row can mount in different timelines. Continue
// the same interval across that handoff, including a live-first publication.
export function createFlowerSendMotion() {
  const arrivals = new Map<string, Arrival>();
  const now = () => Number(document.timeline?.currentTime ?? performance.now());
  const finish = (arrival: Arrival) => {
    window.clearTimeout(arrival.timer);
    for (const [id, active] of arrivals) if (active === arrival) arrivals.delete(id);
    for (const row of arrival.rows) {
      delete row.dataset.flowerMessageArrival;
      row.style.removeProperty('--flower-arrival-duration');
      row.style.removeProperty('--flower-arrival-delay');
    }
  };
  const begin = (messageID: string) => {
    if (arrivals.has(messageID)) return;
    const arrival: Arrival = { start: now(), rows: new Set(), timer: 0 };
    arrivals.set(messageID, arrival);
    arrival.timer = window.setTimeout(() => finish(arrival), ARRIVAL_MS);
  };
  const transfer = (requestID: string, publishedKey: string) => {
    const arrival = arrivals.get(`user:${requestID}`);
    if (arrival) arrivals.set(`user:${publishedKey}`, arrival);
  };
  const bind = (row: HTMLElement, messageID: string) => {
    const arrival = arrivals.get(messageID.replace(/^steer:/, 'user:'));
    if (!arrival) return;
    const elapsed = Math.max(0, now() - arrival.start);
    if (elapsed >= ARRIVAL_MS) return;
    arrival.rows.add(row);
    row.dataset.flowerMessageArrival = '';
    row.style.setProperty('--flower-arrival-duration', `${ARRIVAL_MS}ms`);
    row.style.setProperty('--flower-arrival-delay', `${-elapsed}ms`);
  };
  onCleanup(() => { for (const arrival of arrivals.values()) finish(arrival); });
  return { begin, transfer, bind };
}
