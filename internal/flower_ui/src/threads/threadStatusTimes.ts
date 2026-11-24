import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { FlowerHistoryPage, FlowerSurfaceAdapter, FlowerThreadListItem } from '../contracts/flowerSurfaceContracts';

export function statusTime(page: FlowerHistoryPage, item: FlowerThreadListItem): number | undefined {
  if (page.thread_id !== item.thread_id || !item.active_run_id) return;
  if (item.status === 'running') {
    const turn = page.turns?.find(turn => turn.run_id === item.active_run_id && !turn.ended_at);
    const start = Date.parse(turn?.started_at ?? '');
    return Number.isFinite(start) ? start : undefined;
  }
  if (item.status !== 'waiting_approval' && item.status !== 'waiting_user') return;
  const kind = item.status === 'waiting_approval' ? 'approval' : 'input';
  const times = page.items.filter(row => row.kind === 'interaction' && row.run_id === item.active_run_id && row.interaction?.kind === kind && !row.interaction.resolved)
    .map(row => Date.parse(row.created_at ?? '')).filter(Number.isFinite);
  if (times.length && (kind !== 'approval' || times.length >= (item.approval_pending_count ?? 1))) return Math.min(...times);
}

export function createStatusTimes(loader: () => FlowerSurfaceAdapter['loadHistoryPage'], rows: () => readonly FlowerThreadListItem[]) {
  const [times, setTimes] = createSignal<ReadonlyMap<string, number>>(new Map());
  const requests = createMemo<readonly FlowerThreadListItem[]>(() => rows().filter(item => item.active_run_id).sort((left, right) => left.thread_id.localeCompare(right.thread_id)), [], {
    equals: (left, right) => left.length === right.length && left.every((item, index) => {
      const next = right[index];
      return item.thread_id === next.thread_id && item.status === next.status && item.active_run_id === next.active_run_id && item.approval_pending_count === next.approval_pending_count;
    }),
  });
  createEffect(() => {
    const inputs = requests();
    const load = loader();
    setTimes(new Map());
    if (!load || !inputs.length) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    let cursor = 0;
    const result = new Map<string, number>();
    async function read() {
      while (!controller.signal.aborted && cursor < inputs.length) {
        const row = inputs[cursor++];
        try {
          const page = await load!(row.thread_id, { anchor_id: '', direction: 'before', limit: row.status === 'running' ? 1 : 16, preview_bytes: 128 }, controller.signal);
          const time = statusTime(page, row);
          if (time !== undefined) result.set(row.thread_id, time);
        } catch { /* A missing time does not hide an actionable conversation. */ }
      }
    }
    void Promise.all(Array.from({ length: Math.min(inputs.length, 3) }, read)).then(() => {
      if (!controller.signal.aborted) setTimes(result);
    });
  });
  return times;
}
