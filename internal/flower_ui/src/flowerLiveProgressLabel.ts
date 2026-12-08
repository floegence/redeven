import { DEFAULT_FLOWER_SURFACE_COPY, type FlowerSurfaceCopy } from './copy';
import type { FlowerRunProgressPhase } from './contracts/flowerSurfaceContracts';
import { trimString } from './flowerSurfaceModel';
import { flowerRetrySeconds, type FlowerLiveProgress, type FlowerLiveProgressKind } from './flowerLiveProgress';

function modelStatusLabel(copy: FlowerSurfaceCopy, phase: FlowerRunProgressPhase): string {
  const modelStatus = copy.chat.modelStatus;
  const fallback = DEFAULT_FLOWER_SURFACE_COPY.chat.modelStatus;
  const labels: Record<FlowerRunProgressPhase, string> = {
    preparing: trimString(modelStatus.preparing) || fallback.preparing,
    waiting_response: trimString(modelStatus.waitingResponse) || fallback.waitingResponse,
    streaming: trimString(modelStatus.streaming) || fallback.streaming,
    retrying: trimString(modelStatus.retrying) || fallback.retrying,
    finalizing: trimString(modelStatus.finalizing) || fallback.finalizing,
    awaiting_confirmation: modelStatus.awaitingConfirmation,
    tool_execution: trimString(copy.chat.liveProgressTool) || DEFAULT_FLOWER_SURFACE_COPY.chat.liveProgressTool,
  };
  return labels[phase];
}
export function flowerLiveProgressLabel(copy: FlowerSurfaceCopy, now: number, kind: FlowerLiveProgressKind, retry?: FlowerLiveProgress['retry']): string {
  if (kind === 'retrying' && retry) {
    const seconds = flowerRetrySeconds(retry.next_attempt_at, now);
    const label = retry.reason === 'stream_interrupted' ? copy.chat.providerRetryRegenerating : copy.chat.providerRetryWaiting;
    return label(seconds, retry.retry, retry.max_retries);
  }
  return kind === 'compacting' ? copy.chat.compactionDivider.compacting : modelStatusLabel(copy, kind);
}
