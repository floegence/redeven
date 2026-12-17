import type { FlowerChatMessage, FlowerThreadStatus } from '../contracts/flowerSurfaceContracts';
import type { FlowerLiveProgressKind } from '../flowerLiveProgress';

const progressScenes = {
  preparing: 'working', waiting_response: 'wait', streaming: 'write', retrying: 'retry',
  finalizing: 'finish', awaiting_confirmation: 'confirm', tool_execution: 'tool', compacting: 'compact',
} as const satisfies Record<FlowerLiveProgressKind, string>;

export type RediScene = typeof progressScenes[FlowerLiveProgressKind]
  | 'idle' | 'hello' | 'peek' | 'listen' | 'send' | 'sync' | 'think' | 'search'
  | 'approval' | 'ask' | 'done' | 'failed' | 'stop';

const searches = new Set(['web_search', 'web_search_pages', 'file_search', 'path_find', 'tool_output_search', 'tessiven_search_canvas', 'okf_search']);

export function rediProgressScene(progress: Readonly<{ kind: string; runID: string; request?: { first_output_at?: string } }> | null,
  latest?: FlowerChatMessage): RediScene {
  if (!progress) return 'idle';
  const { kind, runID } = progress;
  // Only the live tail may refine the phase. Never scan or interpret transcript text.
  if (latest?.run_id === runID) {
    const block = latest.blocks?.at(-1);
    if (kind === 'streaming' && latest.live && block?.type === 'thinking') return 'think';
    if (kind === 'tool_execution' && block?.type === 'activity-timeline') {
      const item = block.items.at(-1);
      if (item?.status === 'running' && (item.web_search || searches.has(item.tool_name ?? ''))) return 'search';
    }
  }
  if (kind === 'streaming' || (kind === 'waiting_response' && progress.request?.first_output_at)) {
    const visible = latest?.run_id === runID && latest.role === 'assistant' && (latest.content || latest.text_source?.length);
    return visible || (!latest && progress.request?.first_output_at) ? 'write' : 'working';
  }
  return Object.hasOwn(progressScenes, kind) ? progressScenes[kind as FlowerLiveProgressKind] : 'working';
}

export function rediDecisionScene(status: FlowerThreadStatus): RediScene {
  switch (status) {
    case 'waiting_user': return 'ask';
    case 'waiting_approval': return 'approval';
    case 'success': return 'done';
    case 'failed': return 'failed';
    case 'canceled': return 'stop';
    case 'running': return 'working';
    default: return 'idle';
  }
}
