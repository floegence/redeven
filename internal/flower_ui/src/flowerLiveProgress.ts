import type {
  FlowerRunProgress,
  FlowerRunProgressPhase,
  FlowerProviderRequestProgress,
  FlowerThreadSnapshot,
} from './contracts/flowerSurfaceContracts';
import { trimString } from './flowerSurfaceModel';

export type FlowerLiveProgressKind = FlowerRunProgressPhase | 'compacting' | 'thinking';

export type FlowerLiveProgress = Readonly<{
  kind: FlowerLiveProgressKind;
  runID: string;
  turnID: string;
  identity: string;
  compaction?: FlowerRunProgress['compaction'];
  retry?: FlowerRunProgress['retry'];
  request?: FlowerProviderRequestProgress;
  transport?: FlowerRunProgress['transport'];
}>;

export function flowerRunProgress(
  thread: FlowerThreadSnapshot | null | undefined,
): FlowerLiveProgress | null {
  if (!thread || thread.status !== 'running' || !thread.run_progress) return null;
  const runID = trimString(thread.run_progress.run_id);
  const turnID = trimString(thread.run_progress.turn_id);
  if (!runID || !turnID || runID !== trimString(thread.active_run_id)) {
    throw new Error('Redi contract error: run progress does not match the active run identity.');
  }
  const { phase, compaction } = thread.run_progress;
  const compacting = compaction || (phase !== 'retrying' && phase !== 'awaiting_confirmation'
    && thread.context_compactions?.some(item => item.run_id === runID && item.turn_id === turnID && item.status === 'compacting'));
  // A live reasoning segment signals activity only. Its contents stay out of the UI.
  const tail = phase === 'streaming' && !compacting ? thread.messages.at(-1) : undefined;
  const thinking = tail?.live && tail.role === 'assistant' && tail.turn_id === turnID
    && tail.run_id === runID && tail.blocks?.at(-1)?.type === 'thinking';
  return {
    kind: compacting ? 'compacting' : thinking ? 'thinking' : phase,
    compaction,
    request: thread.run_progress.request,
    transport: thread.run_progress.transport,
    runID,
    turnID,
    identity: [thread.thread_id, runID].join('\x1f'),
    ...(thread.run_progress.retry ? { retry: thread.run_progress.retry } : {}),
  };
}

// Derive countdowns from the authoritative absolute deadline, including after
// reopening a view. The host never schedules or dispatches retries.
export function flowerRetrySeconds(nextAttemptAt: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(nextAttemptAt) - now) / 1000));
}
