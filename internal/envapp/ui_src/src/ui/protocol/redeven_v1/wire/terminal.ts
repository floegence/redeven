import type { TerminalGroupLauncher } from '../terminalGroupLaunchers';

export type wire_terminal_foreground_command_info = {
  phase: 'unknown' | 'idle' | 'running';
  display_name: string;
  revision: number;
  updated_at_ms: number;
};

export type wire_terminal_output_activity_info = {
  phase: 'unknown' | 'streaming' | 'settled';
  revision: number;
  updated_at_ms: number;
};

export type wire_terminal_location_info = {
  kind: 'unknown' | 'local' | 'remote';
  phase: 'unknown' | 'opening' | 'ready';
  label: string;
  authority: string;
  working_directory: string;
  source: 'unknown' | 'shell_integration' | 'osc7' | 'osc_title' | 'foreground_candidate';
};

export type wire_terminal_application_info = {
  kind: 'unknown' | 'shell' | 'agent_cli' | 'interactive_app';
  identity: string;
  display_name: string;
};

export type wire_terminal_execution_context_info = {
  location: wire_terminal_location_info;
  application: wire_terminal_application_info;
  revision: number;
  updated_at_ms: number;
};

export type wire_terminal_work_state_info = {
  phase: 'unknown' | 'idle' | 'working' | 'waiting_user';
  source: '' | 'semantic';
  context_revision: number;
  foreground_command_revision: number;
  revision: number;
  updated_at_ms: number;
};

export type wire_terminal_local_path_capability = {
  working_dir: string;
};

export type wire_terminal_agent_conversation = { agent: Exclude<TerminalGroupLauncher, ''>; title: string; window_title?: string; preview?: string; phase: 'unknown' | 'idle' | 'working' | 'waiting_user'; revision: number; context_revision?: number };
export type wire_terminal_session_info = {
  custom_title?: string;
  conversation?: wire_terminal_agent_conversation;
  id: string;
  group_id: string;
  name: string;
  working_dir: string;
  created_at_ms: number;
  last_active_at_ms: number;
  is_active: boolean;
  foreground_command?: wire_terminal_foreground_command_info;
  output_activity?: wire_terminal_output_activity_info;
  execution_context?: wire_terminal_execution_context_info;
  work_state?: wire_terminal_work_state_info;
  local_path_capability?: wire_terminal_local_path_capability;
};

export type wire_terminal_session_create_req = {
  project_id?: string;
  use_group_launcher?: boolean;
  name?: string;
  working_dir?: string;
  group_id?: string;
};

export type wire_terminal_session_create_resp = {
  session: wire_terminal_session_info;
};

export type wire_terminal_session_list_req = { project_id?: string };
export type wire_terminal_session_list_resp = {
  sessions: wire_terminal_session_info[];
};

export type wire_terminal_name_update_notify = {
  session_id: string;
  new_name: string;
  working_dir: string;
  local_path_capability: wire_terminal_local_path_capability | null;
};

export type wire_terminal_foreground_command_update_notify = {
  session_id: string;
  foreground_command: wire_terminal_foreground_command_info;
};

export type wire_terminal_output_activity_update_notify = {
  session_id: string;
  output_activity: wire_terminal_output_activity_info;
};

export type wire_terminal_execution_context_update_notify = {
  session_id: string;
  execution_context: wire_terminal_execution_context_info;
};

export type wire_terminal_work_state_update_notify = {
  conversation?: wire_terminal_agent_conversation;
  session_id: string;
  work_state: wire_terminal_work_state_info;
};

export type wire_terminal_history_req = {
  session_id: string;
  connection_id: string;
  transport_generation: number;
  continuation?: string;
  lane?: SemanticHistoryLane;
  anchor?: string;
  snapshot_id?: string;
  direction?: SemanticHistoryDirection;
  offset?: number;
  scroll_delta_rows?: number;
  target_offset?: number;
  viewport_rows?: number;
};

export type wire_terminal_history_resp = {
  snapshotId: string;
  continuation?: string;
  lane?: SemanticHistoryLane;
  chunkIndex: number;
  chunkCount: number;
  payloadBytes: number;
  payloadSha256: string;
  payload: string;
  revision: number;
  transportGeneration: number;
  contentEpoch: number;
  geometryGeneration: number;
  cols: number;
  rows: number;
  anchor: string;
  firstAvailable: string;
  lastAvailable: string;
  screenStart: string;
  offset: number;
  totalRows: number;
  screenStartOffset: number;
  historyEpoch?: number;
  firstRowOrdinal?: number;
  screenStartRowOrdinal?: number;
  hasPrevious: boolean;
  hasNext: boolean;
};

export type wire_terminal_clear_req = {
  session_id: string;
  connection_id: string;
  transport_generation: number;
};

export type wire_terminal_clear_resp = {
  presentation_sequence: number;
  content_epoch: number;
};

export type wire_terminal_session_delete_req = {
  project_id?: string;
  session_id: string;
};

export type wire_terminal_session_delete_resp = {
  ok: boolean;
};

export type wire_terminal_session_title_resp = { title: string };

export type wire_terminal_group = {
  shell?: string;
  launcher?: TerminalGroupLauncher;
  agent_labels?: boolean;
  agent_preview?: boolean;
  claude_naming?: boolean;
  id: string;
  project_id?: string;
  name: string;
  default_working_dir: string;
  sort_order: number;
  created_at_ms: number;
  updated_at_ms: number;
  is_default: boolean;
};

export type wire_terminal_group_list_resp = {
  project_id?: string;
  shell_inventory?: { default: string; choices: {name: string; path: string}[]; installed_agents?: string[] };
  revision: number;
  groups: wire_terminal_group[];
};

export type wire_terminal_group_create_req = {
  project_id?: string;
  shell_choices?: boolean;
  shell?: string;
  scoped_names?: boolean;
  launcher?: TerminalGroupLauncher;
  agent_labels?: boolean;
  agent_preview?: boolean;
  claude_naming?: boolean;
  name: string;
  default_working_dir: string;
};

export type wire_terminal_group_update_req = {
  project_id?: string;
  shell_choices?: boolean;
  shell?: string;
  scoped_names?: boolean;
  launcher?: TerminalGroupLauncher;
  agent_labels?: boolean;
  agent_preview?: boolean;
  claude_naming?: boolean;
  group_id: string;
  name?: string;
  default_working_dir?: string;
};

export type wire_terminal_group_mutation_resp = {
  revision: number;
  group: wire_terminal_group;
};

export type wire_terminal_group_delete_req = { project_id?: string; group_id: string };
export type wire_terminal_group_delete_resp = { revision: number; failed_session_ids: string[] };
export type wire_terminal_group_reorder_req = { project_id?: string; group_id: string; before_group_id?: string; scoped_names?: boolean; shell_choices?: boolean };
export type wire_terminal_session_move_req = { project_id?: string; session_id: string; group_id: string };
export type wire_terminal_session_move_resp = { revision: number; session_id: string; group_id: string };

export type wire_terminal_group_catalog_changed_notify = {
  reason: 'created' | 'updated' | 'deleted' | 'reordered' | 'session_moved';
  group_id?: string;
  session_id?: string;
  revision: number;
};

export type wire_terminal_sessions_changed_notify = {
  reason: 'created' | 'renamed' | 'closing' | 'closed' | 'deleted' | 'close_failed_hidden';
  session_id?: string;
  timestamp_ms?: number;
  lifecycle?: 'open' | 'closing' | 'closed' | 'close_failed_hidden';
  hidden?: boolean;
  owner_widget_id?: string;
  failure_code?: string;
  failure_message?: string;
};
import type {
  SemanticHistoryDirection,
  SemanticHistoryLane,
} from '@floegence/floeterm-terminal-web/semantic';
