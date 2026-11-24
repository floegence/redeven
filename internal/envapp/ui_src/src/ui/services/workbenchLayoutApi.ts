import { readSessionEvents } from './sessionHTTP';
import type { TerminalMove } from '../widgets/terminalWidgetViews';

export async function moveWorkbenchTerminalSession(input: TerminalMove, sourceRevision: number, destinationRevision: number, sourceView?: { id: string; revision: number }, targetRevision?: number) {
  const data = await fetchWorkbenchLayoutJSON<unknown[]>('/_redeven_proxy/api/workbench/actions/move_terminal_session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: input.sessionId, source_widget_id: input.source, destination_widget_id: input.destination,
      source_revision: sourceRevision, destination_revision: destinationRevision, source_view: sourceView?.id, source_view_revision: sourceView?.revision,
      target_view: input.targetView, target_revision: targetRevision, target_slot: input.targetSlot, target_layout: input.targetLayout }),
  });
  const states = data.map(normalizeRuntimeWorkbenchWidgetState);
  const expected = input.source && input.source !== input.destination ? [input.source, input.destination] : [input.destination];
  if (states.length !== expected.length || states.some((state, index) => state?.widget_id !== expected[index])) throw new Error('Invalid terminal move response');
  return states.filter((state): state is RuntimeWorkbenchWidgetState => state !== null);
}
import { prepareLocalApiRequestInit } from './localApi';
import { normalizeTerminalForegroundCommandDisplayName } from '@floegence/floeterm-terminal-web/sessions';
import {
  normalizeRuntimeWorkbenchLayoutEvent,
  normalizeRuntimeWorkbenchOpenPreviewResponse,
  normalizeRuntimeWorkbenchLayoutSnapshot,
  normalizeRuntimeWorkbenchTerminalWidgetSessionsCloseResponse,
  normalizeRuntimeWorkbenchWidgetState,
  type RuntimeWorkbenchLayoutEvent,
  type RuntimeWorkbenchOpenPreviewRequest,
  type RuntimeWorkbenchOpenGitDiffRequest,
  type RuntimeWorkbenchOpenGitDiffResponse,
  type RuntimeWorkbenchOpenPreviewResponse,
  type RuntimeWorkbenchOpenPluginRequest,
  type RuntimeWorkbenchOpenPluginResponse,
  type RuntimeWorkbenchLayoutPutRequest,
  type RuntimeWorkbenchLayoutSnapshot,
  type RuntimeWorkbenchTerminalCreateSessionRequest,
  type RuntimeWorkbenchTerminalCreateSessionResponse,
  type RuntimeWorkbenchTerminalForegroundCommandInfo,
  type RuntimeWorkbenchTerminalOutputActivityInfo,
  type RuntimeWorkbenchTerminalWidgetSessionsCloseResponse,
  type RuntimeWorkbenchWidgetState,
  type RuntimeWorkbenchWidgetStatePutRequest,
} from '../workbench/runtimeWorkbenchLayout';

const UNKNOWN_FOREGROUND_COMMAND: RuntimeWorkbenchTerminalForegroundCommandInfo = Object.freeze({
  phase: 'unknown',
  display_name: '',
  revision: 0,
  updated_at_ms: 0,
});

const UNKNOWN_OUTPUT_ACTIVITY: RuntimeWorkbenchTerminalOutputActivityInfo = Object.freeze({
  phase: 'unknown',
  revision: 0,
  updated_at_ms: 0,
});

function decodeRuntimeTerminalForegroundCommand(value: unknown): RuntimeWorkbenchTerminalForegroundCommandInfo | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const phase = candidate.phase;
  const displayName = candidate.display_name;
  const revision = candidate.revision;
  const updatedAtMs = candidate.updated_at_ms;
  if (phase !== 'unknown' && phase !== 'idle' && phase !== 'running') return null;
  if (typeof displayName !== 'string') return null;
  if (!Number.isSafeInteger(revision) || Number(revision) < 0) return null;
  if (!Number.isSafeInteger(updatedAtMs) || Number(updatedAtMs) < 0) return null;
  if (phase !== 'running' && displayName !== '') return null;
  if (displayName && normalizeTerminalForegroundCommandDisplayName(displayName) !== displayName) return null;
  return {
    phase,
    display_name: phase === 'running' ? displayName : '',
    revision: Number(revision),
    updated_at_ms: Number(updatedAtMs),
  };
}

function decodeRuntimeTerminalOutputActivity(value: unknown): RuntimeWorkbenchTerminalOutputActivityInfo | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const phase = candidate.phase;
  const revision = candidate.revision;
  const updatedAtMs = candidate.updated_at_ms;
  if (phase !== 'unknown' && phase !== 'streaming' && phase !== 'settled') return null;
  if (!Number.isSafeInteger(revision) || Number(revision) < 0) return null;
  if (!Number.isSafeInteger(updatedAtMs) || Number(updatedAtMs) < 0) return null;
  return {
    phase,
    revision: Number(revision),
    updated_at_ms: Number(updatedAtMs),
  };
}

export class WorkbenchLayoutConflictError extends Error {
  currentRevision: number;

  constructor(message: string, currentRevision: number) {
    super(message);
    this.name = 'WorkbenchLayoutConflictError';
    this.currentRevision = currentRevision;
  }
}

export class WorkbenchWidgetStateConflictError extends Error {
  widgetId: string;
  currentRevision: number;

  constructor(message: string, widgetId: string, currentRevision: number) {
    super(message);
    this.name = 'WorkbenchWidgetStateConflictError';
    this.widgetId = widgetId;
    this.currentRevision = currentRevision;
  }
}

function localApiErrorMessage(data: any, status: number): string {
  const nested = String(data?.error?.message ?? '').trim();
  if (nested) return nested;
  const flat = String(data?.error ?? '').trim();
  if (flat && flat !== '[object Object]') return flat;
  return `HTTP ${status}`;
}

function localApiErrorCode(data: any): string {
  return String(data?.error_code ?? data?.error?.code ?? '').trim();
}

async function fetchWorkbenchLayoutJSON<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, await prepareLocalApiRequestInit(init));
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // ignore
  }
  if (!response.ok || data?.ok === false) {
    const message = localApiErrorMessage(data, response.status);
    const errorCode = localApiErrorCode(data);
    if (errorCode === 'WORKBENCH_LAYOUT_REVISION_CONFLICT') {
      throw new WorkbenchLayoutConflictError(message, Number(data?.data?.current_revision ?? 0));
    }
    if (errorCode === 'WORKBENCH_WIDGET_STATE_REVISION_CONFLICT') {
      throw new WorkbenchWidgetStateConflictError(
        message,
        String(data?.data?.widget_id ?? '').trim(),
        Number(data?.data?.current_revision ?? 0),
      );
    }
    throw new Error(message);
  }
  return (data?.data ?? data) as T;
}

export async function getWorkbenchLayoutSnapshot(): Promise<RuntimeWorkbenchLayoutSnapshot> {
  return normalizeRuntimeWorkbenchLayoutSnapshot(
    await fetchWorkbenchLayoutJSON('/_redeven_proxy/api/workbench/layout/snapshot', { method: 'GET' }),
  );
}

export async function openWorkbenchPlugin(request: RuntimeWorkbenchOpenPluginRequest): Promise<RuntimeWorkbenchOpenPluginResponse> {
  const data = await fetchWorkbenchLayoutJSON<RuntimeWorkbenchOpenPluginResponse>('/_redeven_proxy/api/workbench/actions/open_plugin', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
  });
  const snapshot = normalizeRuntimeWorkbenchLayoutSnapshot(data.snapshot);
  const widgetState = normalizeRuntimeWorkbenchWidgetState(data.widget_state);
  if (!widgetState || widgetState.widget_type !== 'redeven.plugin' || widgetState.widget_id !== data.widget_id
    || widgetState.state.kind !== 'plugin'
    || widgetState.state.plugin_id !== request.state.plugin_id
    || widgetState.state.plugin_instance_id !== request.state.plugin_instance_id
    || widgetState.state.surface_id !== request.state.surface_id
    || !snapshot.widget_states.some((state) => state.widget_id === data.widget_id && state.state.kind === 'plugin'
      && state.state.plugin_id === request.state.plugin_id && state.state.plugin_instance_id === request.state.plugin_instance_id && state.state.surface_id === request.state.surface_id)
    || !snapshot.widgets.some((widget) => widget.widget_id === data.widget_id && widget.widget_type === 'redeven.plugin')) {
    throw new Error('Invalid plugin placement response');
  }
  return { widget_id: data.widget_id, created: data.created === true, snapshot, widget_state: widgetState };
}

export async function removeWorkbenchPluginWidgets(pluginInstanceID: string): Promise<RuntimeWorkbenchLayoutSnapshot> {
  return normalizeRuntimeWorkbenchLayoutSnapshot(await fetchWorkbenchLayoutJSON('/_redeven_proxy/api/workbench/actions/remove_plugin', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plugin_instance_id: pluginInstanceID }),
  }));
}

export async function putWorkbenchLayout(
  input: RuntimeWorkbenchLayoutPutRequest,
): Promise<RuntimeWorkbenchLayoutSnapshot> {
  return normalizeRuntimeWorkbenchLayoutSnapshot(
    await fetchWorkbenchLayoutJSON('/_redeven_proxy/api/workbench/layout', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  );
}

export async function putWorkbenchWidgetState(
  widgetId: string,
  input: RuntimeWorkbenchWidgetStatePutRequest,
): Promise<RuntimeWorkbenchWidgetState> {
  const state = normalizeRuntimeWorkbenchWidgetState(
    await fetchWorkbenchLayoutJSON(
      `/_redeven_proxy/api/workbench/widgets/${encodeURIComponent(String(widgetId ?? '').trim())}/state`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      },
    ),
  );
  if (!state) {
    throw new Error('Invalid workbench widget state response');
  }
  return state;
}

export async function openWorkbenchGitDiff(input: RuntimeWorkbenchOpenGitDiffRequest): Promise<RuntimeWorkbenchOpenGitDiffResponse> {
  const data = await fetchWorkbenchLayoutJSON<RuntimeWorkbenchOpenGitDiffResponse>('/_redeven_proxy/api/workbench/actions/open_git_diff', {
    method: 'POST', body: JSON.stringify(input),
  });
  const snapshot = normalizeRuntimeWorkbenchLayoutSnapshot(data.snapshot);
  const state = normalizeRuntimeWorkbenchWidgetState(data.widget_state);
  if (!state || state.widget_type !== 'redeven.git-diff' || state.state.kind !== 'git_diff' || state.widget_id !== data.widget_id
    || !snapshot.widgets.some((widget) => widget.widget_id === data.widget_id && widget.widget_type === 'redeven.git-diff')) {
    throw new Error('Invalid workbench diff open response');
  }
  return { ...data, snapshot, widget_state: state };
}

export async function openWorkbenchPreview(
  input: RuntimeWorkbenchOpenPreviewRequest,
): Promise<RuntimeWorkbenchOpenPreviewResponse> {
  const response = normalizeRuntimeWorkbenchOpenPreviewResponse(
    await fetchWorkbenchLayoutJSON('/_redeven_proxy/api/workbench/actions/open_preview', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  );
  if (!response) {
    throw new Error('Invalid workbench preview open response');
  }
  return response;
}

export async function createWorkbenchTerminalSession(
  widgetId: string,
  input: RuntimeWorkbenchTerminalCreateSessionRequest,
): Promise<RuntimeWorkbenchTerminalCreateSessionResponse> {
  const data = await fetchWorkbenchLayoutJSON<any>(
    `/_redeven_proxy/api/workbench/widgets/${encodeURIComponent(String(widgetId ?? '').trim())}/terminal/sessions`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  const widgetState = normalizeRuntimeWorkbenchWidgetState(data?.widget_state);
  if (!widgetState) {
    throw new Error('Invalid workbench terminal session response');
  }
  const sessionId = String(data?.session?.id ?? '').trim();
  const groupId = String(data?.session?.group_id ?? '').trim();
  if (!sessionId || !groupId) {
    throw new Error('Invalid workbench terminal session response');
  }
  const foregroundCommand = data?.session?.foreground_command == null
    ? UNKNOWN_FOREGROUND_COMMAND
    : decodeRuntimeTerminalForegroundCommand(data.session.foreground_command);
  if (!foregroundCommand) {
    throw new Error('Invalid workbench terminal session response');
  }
  const outputActivity = data?.session?.output_activity == null
    ? UNKNOWN_OUTPUT_ACTIVITY
    : decodeRuntimeTerminalOutputActivity(data.session.output_activity) ?? UNKNOWN_OUTPUT_ACTIVITY;
  return {
    session: {
      id: sessionId,
      group_id: groupId,
      ...(data.session.conversation ? {conversation: data.session.conversation} : {}),
      ...(data.session.custom_title ? {custom_title: data.session.custom_title} : {}),
      name: String(data?.session?.name ?? '').trim(),
      working_dir: String(data?.session?.working_dir ?? '').trim(),
      created_at_ms: Number(data?.session?.created_at_ms ?? 0),
      last_active_at_ms: Number(data?.session?.last_active_at_ms ?? 0),
      is_active: Boolean(data?.session?.is_active),
      foreground_command: { ...foregroundCommand },
      output_activity: { ...outputActivity },
    },
    widget_state: widgetState,
  };
}

export async function deleteWorkbenchTerminalSession(
  widgetId: string,
  sessionId: string,
): Promise<RuntimeWorkbenchWidgetState> {
  const state = normalizeRuntimeWorkbenchWidgetState(
    await fetchWorkbenchLayoutJSON(
      `/_redeven_proxy/api/workbench/widgets/${encodeURIComponent(String(widgetId ?? '').trim())}/terminal/sessions/${encodeURIComponent(String(sessionId ?? '').trim())}`,
      { method: 'DELETE' },
    ),
  );
  if (!state) {
    throw new Error('Invalid workbench widget state response');
  }
  return state;
}

export async function closeWorkbenchTerminalWidgetSessions(
  widgetId: string,
  baseRevision?: number,
): Promise<RuntimeWorkbenchTerminalWidgetSessionsCloseResponse> {
  const response = normalizeRuntimeWorkbenchTerminalWidgetSessionsCloseResponse(
    await fetchWorkbenchLayoutJSON(
      `/_redeven_proxy/api/workbench/widgets/${encodeURIComponent(String(widgetId ?? '').trim())}/terminal/sessions${baseRevision === undefined ? '' : `?base_revision=${baseRevision}`}`,
      { method: 'DELETE' },
    ),
  );
  if (!response) {
    throw new Error('Invalid workbench terminal widget session close response');
  }
  return response;
}

export async function connectWorkbenchLayoutEventStream(args: {
  afterSeq?: number;
  signal: AbortSignal;
  onEvent: (event: RuntimeWorkbenchLayoutEvent) => void;
}): Promise<void> {
  for await (const frame of readSessionEvents(`/_redeven_proxy/api/workbench/layout/events?after_seq=${encodeURIComponent(String(args.afterSeq ?? 0))}`, { method: 'GET', signal: args.signal })) {
    if (!frame.data) continue;
    const event = normalizeRuntimeWorkbenchLayoutEvent(JSON.parse(frame.data));
    if (event) args.onEvent(event);
  }
}
