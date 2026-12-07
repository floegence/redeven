import type {
  FlowerTurnLauncherContextItem,
  FlowerTurnLauncherIntent,
  FlowerTurnLauncherSourceSurface,
} from '../../../../../flower_ui/src';
import {
  CONTEXT_ACTION_SCHEMA_VERSION,
  createCurrentRuntimeTarget,
  type ContextActionContextItem,
  type ContextActionEnvelope,
  type ContextActionExecutionContext,
  type ContextActionSurface,
  type ContextActionTarget,
} from './protocol';

export type EnvFlowerTurnLauncherContextItem = Exclude<
  FlowerTurnLauncherContextItem,
  Readonly<{ kind: 'environment' }> | Readonly<{ kind: 'attachment' }> | Readonly<{ kind: 'file_selection' }>
>;

export type EnvFlowerTurnLauncherIntent = Omit<FlowerTurnLauncherIntent, 'context_items' | 'source_surface'> & Readonly<{
  source_surface: FlowerTurnLauncherSourceSurface;
  context_items: readonly EnvFlowerTurnLauncherContextItem[];
}>;

function toContextActionItem(item: EnvFlowerTurnLauncherContextItem, source: ContextActionSurface): ContextActionContextItem {
  if (item.kind === 'thread_reference') return item;
  if (item.kind === 'file_path') {
    return {
      kind: 'file_path',
      path: item.path,
      is_directory: item.is_directory,
      ...(source !== 'flower_composer' && source !== 'tessiven' && item.root_label !== undefined ? { root_label: item.root_label } : {}),
    };
  }
  if (item.kind === 'terminal_selection') {
    return {
      kind: 'terminal_selection',
      ...(item.working_dir ? { working_dir: item.working_dir } : {}),
      selection: item.selection,
      selection_chars: item.selection_chars,
    };
  }
  if (item.kind === 'process_snapshot') {
    return {
      kind: 'process_snapshot',
      pid: item.pid,
      name: item.name,
      username: item.username,
      cpu_percent: item.cpu_percent,
      memory_bytes: item.memory_bytes,
      platform: String(item.platform ?? '').trim(),
      captured_at_ms: Number(item.captured_at_ms ?? 0),
    };
  }
  if (item.kind === 'text_snapshot') {
    return {
      kind: 'text_snapshot',
      title: item.title,
      ...(source !== 'flower_composer' && item.detail !== undefined ? { detail: item.detail } : {}),
      content: item.content,
    };
  }
  const exhaustive: never = item;
  return exhaustive;
}
export function buildAskFlowerContextAction(params: {
  source: ContextActionSurface;
  context_items: readonly EnvFlowerTurnLauncherContextItem[];
  suggested_working_dir?: string;
  target?: ContextActionTarget;
  surfaceId?: string;
  executionContext?: ContextActionExecutionContext;
}): ContextActionEnvelope {
  return {
    schema_version: CONTEXT_ACTION_SCHEMA_VERSION,
    action_id: 'assistant.ask.flower',
    provider: 'flower',
    target: params.target ?? createCurrentRuntimeTarget('auto'),
    source: {
      surface: params.source,
      surface_id: params.surfaceId,
    },
    execution_context: params.executionContext,
    context: params.context_items.map((item) => toContextActionItem(item, params.source)),
    presentation: {
      label: 'Ask Flower',
      priority: 100,
    },
    ...(params.suggested_working_dir
      ? { suggested_working_dir_abs: params.suggested_working_dir }
      : {}),
  };
}

export function attachAskFlowerContextAction<T extends EnvFlowerTurnLauncherIntent>(intent: T, surfaceId?: string): T {
  return {
    ...intent,
    context_action: buildAskFlowerContextAction({
      source: intent.source_surface,
      context_items: intent.context_items,
      suggested_working_dir: intent.suggested_working_dir,
      surfaceId,
    }),
  } as T;
}
