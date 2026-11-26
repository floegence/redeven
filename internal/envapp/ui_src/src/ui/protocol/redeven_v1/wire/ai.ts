import type { ContextActionEnvelope } from '../../../contextActions/protocol';
import type { FlowerReasoningSelection, FlowerTimelineDecoration } from '../../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { JsonValue } from '@floegence/flowersec-core';

export type wire_ai_attachment = {
  name: string;
  mime_type: string;
  url: string;
};

export type wire_ai_request_user_input_action = {
  type: string;
};

export type wire_ai_request_user_input_choice = {
  choice_id: string;
  label: string;
  description?: string;
  kind: 'select';
  actions?: wire_ai_request_user_input_action[];
};

export type wire_ai_request_user_input_question = {
  id: string;
  header: string;
  question: string;
  is_secret: boolean;
  response_mode: string;
  write_label?: string;
  write_placeholder?: string;
  choices?: wire_ai_request_user_input_choice[];
};

export type wire_ai_waiting_prompt = {
  prompt_id: string;
  message_id: string;
  tool_id: string;
  tool_name: string;
  reason_code?: string;
  reasoning_selection?: FlowerReasoningSelection;
  required_from_user?: string[];
  evidence_refs?: string[];
  public_summary?: string;
  contains_secret?: boolean;
  questions?: wire_ai_request_user_input_question[];
};

export type wire_ai_request_user_input_answer = {
  choice_id?: string;
  text?: string;
};

export type wire_ai_request_user_input_response = {
  prompt_id: string;
  answers: Record<string, wire_ai_request_user_input_answer>;
};

export type wire_ai_send_user_turn_req = {
  thread_id: string;
  model?: string;
  input: {
    text: string;
    attachments: wire_ai_attachment[];
    context_action?: ContextActionEnvelope;
  };
  options: {
    permission_type?: string;
    reasoning_selection?: FlowerReasoningSelection;
  };
};

export type wire_ai_send_user_turn_resp = {
  run_id: string;
  turn_id: string;
  kind: string;
  queue_id?: string;
  queue_position?: number;
};

export type wire_ai_submit_request_user_input_response_req = {
  thread_id: string;
  model?: string;
  response: wire_ai_request_user_input_response;
  input: {
    text: string;
    attachments: wire_ai_attachment[];
  };
  options: {
    permission_type?: string;
    reasoning_selection?: FlowerReasoningSelection;
  };
};

export type wire_ai_submit_request_user_input_response_resp = {
  run_id: string;
  turn_id: string;
  kind: string;
  consumed_waiting_prompt_id?: string;
};

export type wire_ai_event_notify = {
  event_type: 'stream_event' | 'thread_state' | 'thread_summary';
  endpoint_id: string;
  thread_id: string;
  turn_id?: string;
  run_id: string;
  at_unix_ms: number;
  stream_kind?: 'lifecycle' | 'assistant' | 'tool' | 'context';
  phase?: 'start' | 'state_change' | 'end' | 'error';
  diag?: Record<string, JsonValue>;
  stream_event?: JsonValue;
  run_status?: string;
  run_error_code?: string;
  run_error?: string;
  waiting_prompt?: wire_ai_waiting_prompt;

  // thread_summary only
  title?: string;
  updated_at_unix_ms?: number;
  last_message_preview?: string;
  last_message_at_unix_ms?: number;
  active_run_id?: string;
  permission_type?: string;
  queued_turn_count?: number;
};

type wire_ai_stop_target = { thread_id: string; turn_id: string; run_id: string };

export type wire_ai_stop_thread_req = {
  subtree?: { thread_id: string; request_key: string; targets: wire_ai_stop_target[] };
  expected_turn_id?: string;
  expected_run_id?: string;
  client_request_id?: string;
  thread_id: string;
};

export type wire_ai_stop_thread_resp = {
  ok: boolean;
  status?: 'stopping' | 'suppressed' | 'ended' | 'partial';
  result?: { admitted: wire_ai_stop_target[] | null; already_ended: wire_ai_stop_target[] | null; suppressed: wire_ai_stop_target[] | null };
};

export type wire_ai_list_messages_req = {
  thread_id: string;
  after_row_id?: number;
  tail?: boolean;
  limit?: number;
};

export type wire_ai_timeline_message_item = {
  row_id: number;
  message_json: JsonValue;
};

export type wire_ai_list_messages_resp = {
  messages: wire_ai_timeline_message_item[];
  timeline_decorations?: FlowerTimelineDecoration[];
  next_after_row_id?: number;
  has_more?: boolean;
};
