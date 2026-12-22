import { historicalToolName } from './historicalToolName';
import { goalActivityKind } from './goalActivity';
import { computerObservationInterruption } from './computerActivityOutcome';
import { toolActivityEnUS, type FlowerToolActivityCopy } from './toolActivityCopy';
import type {
  FlowerApprovalAction,
  FlowerActivityTargetRef,
  FlowerActivityItem,
  FlowerActivityRenderer,
  FlowerSubagentSummary,
} from './contracts/flowerSurfaceContracts';
import type { FlowerSubagentsCopy, FlowerWebSearchCopy } from './copy';
import { DEFAULT_FLOWER_SURFACE_COPY } from './copy';
import { trimString } from './flowerSurfaceModel';

export type FlowerActivityDetailLine = Readonly<{
  label: string;
  value: string;
  tone?: 'code' | 'muted';
}>;

export type FlowerActivityStructuredRow = Readonly<{
  title: string;
  meta: string;
  content: string;
  format: 'text' | 'markdown' | 'code';
  language?: string;
  truncated?: boolean;
  redacted?: boolean;
  invalid_utf8_replaced?: boolean;
  target?: FlowerActivityTargetRef;
  fileRead?: boolean;
}>;

export type FlowerActivityTodoStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export type FlowerActivityTodoItem = Readonly<{
  content: string;
  status: FlowerActivityTodoStatus;
}>;

export type FlowerActivityTitle =
  | Readonly<{
    kind: 'file';
    verb: 'Read' | 'Edit' | 'Delete';
    display_name: string;
  }>
  | Readonly<{
    kind: 'command';
    command: string;
  }>
  | Readonly<{
    kind: 'plain';
    text: string;
  }>
  | Readonly<{
    kind: 'web_search';
    text: string;
    operation: string;
    url: string;
  }>
  | Readonly<{
    kind: 'web_fetch';
    url: string;
  }>;

export type FlowerActivityFileAction = Readonly<{
  path: string;
  target_kind: string;
  display_name: string;
  can_preview: boolean;
  can_browse_directory: boolean;
}>;


/**
 * Approval queue items are authoritative for the command while a tool waits.
 * The activity projection can legitimately arrive first with only its tool id.
 */
export function pendingApprovalCommandForActivityItem(
  item: FlowerActivityItem,
  actions: readonly FlowerApprovalAction[],
): string {
  if (item.status !== 'waiting' || item.requires_approval !== true || item.approval_state !== 'requested') return '';
  const action = actions.find((candidate) => (
    candidate.status === 'pending'
    && candidate.state === 'requested'
    && candidate.tool_id === item.tool_id
  ));
  return trimString(action?.summary.command);
}

export type FlowerActivityDiffFile = Readonly<{
  display_name: string;
  old_path: string;
  new_path: string;
  change_type: string;
  action: FlowerActivityFileAction;
  additions: number;
  deletions: number;
  patch_text: string;
  truncated: boolean;
  diff_unavailable_reason: string;
}>;

export type FlowerActivityTerminalDetail = Readonly<{
  operation: string;
  command: string;
  output: string;
  status: FlowerActivityItem['status'];
  process_id: string;
  exit_code?: number;
  first_seq: number;
  last_seq: number;
  latest_seq: number;
  has_more: boolean;
  truncated: boolean;
  timed_out: boolean;
  terminated: boolean;
}>;

export type FlowerActivityWebSearchEntry = Readonly<{
  title: string;
  url: string;
  snippet: string;
  source: string;
}>;

export type FlowerActivityWebSearchDetail = Readonly<{
  query: string;
  provider: string;
  count?: number;
  results: readonly FlowerActivityWebSearchEntry[];
  sources: readonly FlowerActivityWebSearchEntry[];
  matches: readonly FlowerActivityWebSearchEntry[];
  sections: readonly FlowerActivityWebSearchEntry[];
}>;

export type FlowerWebOperationDetail = Readonly<{
  results: readonly FlowerActivityWebSearchEntry[];
}>;

export type FlowerActivityWebFetchDetail = Readonly<{
  url: string;
  final_url: string;
  status_code?: number;
  content_type: string;
  format: string;
  content_preview: string;
  preview_truncated: boolean;
  bytes_read?: number;
  truncated: boolean;
}>;

export type FlowerActivityQuestionChoice = Readonly<{
  label: string;
  description: string;
}>;

export type FlowerActivityQuestionItem = Readonly<{
  id: string;
  question: string;
  choices: readonly FlowerActivityQuestionChoice[];
  write_label: string;
}>;

export type FlowerActivityQuestionDetail = Readonly<{
  reason: string;
  required: readonly string[];
  questions: readonly FlowerActivityQuestionItem[];
  answers: readonly FlowerActivityQuestionAnswer[];
  contains_secret: boolean;
}>;

export type FlowerActivityQuestionAnswer = Readonly<{
  question_id: string;
  values: readonly string[];
  redacted: boolean;
}>;

export type FlowerActivityErrorDetail = Readonly<{
  diagnostic?: Readonly<{ code: string; message: string }>;
  observation_interruption?: boolean;
  budget_interruption?: boolean;
  message: string;
  code?: string;
  target_kind?: string;
  target_state?: string;
  repair_action?: string;
  suggested_targets?: readonly string[];
}>;

export type FlowerActivitySubagentMessageAction = Readonly<{
  thread_id: string;
}>;

export type FlowerActivitySubagentDetailItem = Readonly<{
  thread_id: string;
  name: string;
  description: string;
  raw_status: string;
  status: string;
  show_status: boolean;
  open_messages?: FlowerActivitySubagentMessageAction;
}>;

export type FlowerActivitySubagentsDetail = Readonly<{
  action: string;
  status: string;
  task_preview: string;
  items: readonly FlowerActivitySubagentDetailItem[];
}>;

export type FlowerActivityDetailBlock =
  | Readonly<{ kind: 'goal'; text: string; evidence: string }>
  | Readonly<{ kind: 'parent_report'; message: string; accepted: boolean; parentThreadID: string; eventID: string }>
  | Readonly<{ kind: 'image'; resource_ref: string; name: string }>
  | Readonly<{
    kind: 'structured';
    lines: readonly FlowerActivityDetailLine[];
  }>
  | Readonly<{
    kind: 'structured_rows';
    section?: 'inputs' | 'results';
    preview?: boolean;
    previewMeta?: boolean;
    notice?: string;
    rows: readonly FlowerActivityStructuredRow[];
  }>
  | Readonly<{
    kind: 'error';
    error: FlowerActivityErrorDetail;
  }>
  | Readonly<{
    kind: 'subagents';
    subagents: FlowerActivitySubagentsDetail;
  }>
  | Readonly<{
    kind: 'terminal_output';
    terminal: FlowerActivityTerminalDetail;
  }>
  | Readonly<{
    kind: 'web_search';
    search: FlowerActivityWebSearchDetail;
  }>
  | Readonly<{
    kind: 'web_operation';
    search: FlowerWebOperationDetail;
  }>
  | Readonly<{
    kind: 'web_fetch';
    fetch: FlowerActivityWebFetchDetail;
  }>
  | Readonly<{
    kind: 'question';
    question: FlowerActivityQuestionDetail;
  }>
  | Readonly<{
    kind: 'todos';
    items: readonly FlowerActivityTodoItem[];
  }>
  | Readonly<{
    kind: 'file_read';
    action: FlowerActivityFileAction;
    content: string;
    line_offset: number;
    line_count: number;
    total_lines: number;
    truncated: boolean;
  }>
  | Readonly<{
    kind: 'file_diff';
    files: readonly FlowerActivityDiffFile[];
  }>;

export type FlowerActivityPresentation = Readonly<{
  label: string;
  fileVerbLabel?: string;
  title: FlowerActivityTitle;
  meta: string;
  changeStats?: Readonly<{
    additions: number;
    deletions: number;
  }>;
  primaryAction?: FlowerActivityFileAction;
  detailLines: readonly FlowerActivityDetailLine[];
  detailBlocks: readonly FlowerActivityDetailBlock[];
  suppressEmptyDisclosure?: boolean;
  subagentThreadIDs?: readonly string[];
}>;

type FlowerActivityPresentationCopy = Readonly<{
  tools?: FlowerToolActivityCopy;
  webSearch?: FlowerWebSearchCopy;
  statuses?: Readonly<Record<FlowerActivityItem['status'], string>>;
  subagents?: FlowerSubagentsCopy;
  subagentSummaries?: readonly FlowerSubagentSummary[];
  goal?: Pick<typeof DEFAULT_FLOWER_SURFACE_COPY.chat, 'goalReviewing' | 'goalReviewIncomplete' | 'goalReviewBlocked' | 'goalReviewChecked' | 'goalReviewFailed' | 'goalReviewUnavailable' | 'goalReviewCanceled' | 'goalEmpty' | 'goalSetByAgent' | 'goalSetNotApplied' | 'goalDeleted'>;
  terminal?: Readonly<{
    runCommand: string;
    readCommandOutput: string;
    writeCommandInput: string;
    terminateCommand: string;
  }>;
}>;

const DEFAULT_TERMINAL_ACTIVITY_COPY = {
  runCommand: 'Run command',
  readCommandOutput: 'View command output',
  writeCommandInput: 'Send input to command',
  terminateCommand: 'Terminate command execution',
} as const;

const DETAIL_LABELS: Readonly<Record<string, string>> = {
  truncated: 'truncated',
  summary: 'summary',
};

function scalarText(value: unknown): string {
  if (typeof value === 'string') return trimString(value);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return '';
}

function payloadValue(payload: Readonly<Record<string, unknown>> | undefined, ...keys: readonly string[]): string {
  if (!payload) return '';
  for (const key of keys) {
    const text = scalarText(payload[key]);
    if (text) return text;
  }
  return '';
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : {};
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function compactJSON(value: unknown): string {
  if (value === undefined || value === null) return '';
  const scalar = scalarText(value);
  if (scalar) return scalar;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '';
  }
}

function numericValue(value: unknown): number {
  const raw = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

function optionalNumericValue(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : undefined;
}

function boolValue(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '').trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function rawTextValue(value: unknown): string {
  if (typeof value === 'string') return value.replace(/\r\n?/g, '\n');
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return '';
}

function rawPayloadText(payload: Readonly<Record<string, unknown>> | undefined, ...keys: readonly string[]): string {
  if (!payload) return '';
  for (const key of keys) {
    const value = rawTextValue(payload[key]);
    if (value.trim()) return value;
  }
  return '';
}

function compactTextArray(value: unknown): readonly string[] {
  const source = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return source.map((entry) => compactJSON(entry).trim()).filter(Boolean);
}

function isContentRefSuffix(value: string): boolean {
  return /^(?:[a-f0-9]{8,}|L\d+)$/i.test(value);
}

function displayFileName(value: string): string {
  let out = trimString(value);
  while (out.includes('#')) {
    const hashIndex = out.lastIndexOf('#');
    const suffix = out.slice(hashIndex + 1);
    if (!isContentRefSuffix(suffix)) break;
    out = trimString(out.slice(0, hashIndex));
  }
  return out;
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value;
  return scalarText(value);
}

function normalizeTodoStatus(value: unknown): FlowerActivityTodoStatus {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'completed' || normalized === 'complete' || normalized === 'done') return 'completed';
  if (normalized === 'in_progress' || normalized === 'in progress' || normalized === 'active' || normalized === 'running') return 'in_progress';
  if (normalized === 'cancelled' || normalized === 'canceled') return 'cancelled';
  return 'pending';
}

function todoItemsFromPayload(payload: Readonly<Record<string, unknown>> | undefined): readonly FlowerActivityTodoItem[] {
  if (!payload) return [];
  const source = asArray(payload.items);
  return source.map((entry) => {
    const record = asRecord(entry);
    const content = payloadValue(record, 'text');
    if (!content) return null;
    return {
      content,
      status: normalizeTodoStatus(record.status),
    };
  }).filter((todo): todo is FlowerActivityTodoItem => todo !== null);
}

function rendererForItem(item: FlowerActivityItem): FlowerActivityRenderer {
  if (['command_run', 'command_read_output', 'command_write_stdin', 'command_terminate'].includes(trimString(item.tool_name))) return 'terminal';
  return item.renderer ?? 'structured';
}

function isApprovalLifecycleText(value: string): boolean {
  const normalized = trimString(value).toLowerCase().replace(/[_:-]+/g, ' ').replace(/\s+/g, ' ');
  return /^(?:tool )?approval(?: (?:requested|approved|rejected|timed out|canceled))?$/.test(normalized)
    || /^(?:requested|approved|rejected|timed out|canceled)$/.test(normalized);
}

function defaultLabelForItem(item: FlowerActivityItem): string {
  const label = trimString(item.label);
  const toolName = trimString(item.tool_name);
  if (label && label !== toolName && !isApprovalLifecycleText(label)) return label;
  return toolName || 'tool';
}

function operationFromPayload(payload: Readonly<Record<string, unknown>> | undefined): string {
  return payloadValue(payload, 'operation', 'change_type').toLowerCase();
}

function isDeleteOperation(value: string): boolean {
  const normalized = trimString(value).toLowerCase();
  return normalized === 'delete' || normalized === 'deleted' || normalized === 'remove' || normalized === 'removed';
}

function fileVerbForOperation(operation: string): 'Read' | 'Edit' | 'Delete' {
  if (operation === 'read') return 'Read';
  if (isDeleteOperation(operation)) return 'Delete';
  return 'Edit';
}

function displayNameFromPayload(payload: Readonly<Record<string, unknown>> | undefined, label = ''): string {
  const explicit = displayFileName(payloadValue(payload, 'display_name'));
  if (explicit) return explicit;
  return displayFileName(label);
}

const FILE_TITLE_CHIP_KINDS = new Set(['operation', 'display_name', 'change_type']);

function actionFromPayload(
  payload: Readonly<Record<string, unknown>> | undefined,
  verb: 'Read' | 'Edit' | 'Delete',
  label: string,
): FlowerActivityFileAction {
  const target = asRecord(payload?.target);
  const path = trimString(typeof target.path === 'string' ? target.path : '');
  const kind = trimString(typeof target.kind === 'string' ? target.kind : '');
  return {
    path, target_kind: kind,
    display_name: displayNameFromPayload(payload, label),
    can_browse_directory: Boolean(path && (kind === 'file' || kind === 'directory')),
    can_preview: Boolean(path && kind === 'file' && verb !== 'Delete'),
  };
}

function titleText(title: FlowerActivityTitle): string {
  switch (title.kind) {
    case 'file':
      return [title.verb, title.display_name].filter(Boolean).join(' ');
    case 'command':
      return title.command;
    case 'plain':
      return title.text;
    case 'web_search':
      return title.text;
    case 'web_fetch':
      return title.url ? `Web fetch · ${title.url}` : 'Web fetch';
  }
}

function chipText(item: FlowerActivityItem, hiddenKinds?: ReadonlySet<string>): readonly string[] {
  return (item.chips ?? []).map((chip) => {
    if (hiddenKinds?.has(trimString(chip.kind))) return '';
    const label = trimString(chip.label);
    const value = trimString(chip.value);
    return value ? `${label} ${value}` : label;
  }).filter(Boolean);
}

function metaForItem(item: FlowerActivityItem, hiddenChipKinds?: ReadonlySet<string>): string {
  const desc = trimString(item.description);
  const parts = [
    ...(isApprovalLifecycleText(desc) ? [] : [desc]),
    ...chipText(item, hiddenChipKinds),
  ].filter(Boolean);
  return Array.from(new Set(parts.filter(value => !repeatsItemError(item, value)))).join(' · ');
}

function diffStats(files: readonly FlowerActivityDiffFile[]): FlowerActivityPresentation['changeStats'] {
  if (files.length === 0) return undefined;
  const additions = files.reduce((total, file) => total + file.additions, 0);
  const deletions = files.reduce((total, file) => total + file.deletions, 0);
  return { additions, deletions };
}

function metaForTerminalItem(item: FlowerActivityItem): string {
  const executionFacts = (item.chips ?? [])
    .filter((chip) => chip.kind === 'target' || chip.kind === 'execution_location')
    .map((chip) => trimString(chip.value));
  return [...executionFacts, trimString(typeof item.payload?.execution_location === 'string' ? item.payload.execution_location : '')]
    .filter(Boolean)
    .filter((value, index, values) => value !== 'local_runtime' && values.indexOf(value) === index)
    .join(' · ');
}

function detailLabel(key: string): string {
  return DETAIL_LABELS[key] ?? key;
}

function errorMessageFromPayload(payload: Readonly<Record<string, unknown>> | undefined): string {
  if (!payload) return '';
  const error = asRecord(payload.error);
  const nestedMessage = payloadValue(error, 'message');
  if (nestedMessage) return nestedMessage;
  const scalarError = scalarText(payload.error);
  if (scalarError) return scalarError;
  return payloadValue(payload, 'message', 'reason');
}

function repeatsItemError(item: FlowerActivityItem, value: string): boolean {
  return item.status === 'error' && trimString(value) === errorMessageFromPayload(item.payload);
}

function errorDetailBlockForItem(item: FlowerActivityItem, payload: Readonly<Record<string, unknown>> | undefined): Extract<FlowerActivityDetailBlock, { kind: 'error' }> | null {
  if (item.approval_state === 'rejected') return null;
	// Output exhaustion is a bounded delivery interruption. The canonical item
	// remains an error and retains its error code/data, while the activity body
	// presents the confirmed prefix and budget fact instead of a generic failure
	// block. This keeps the user-visible state factual without hiding the cause.
	if (computerObservationInterruption(item) === 'output') return null;
  const message = errorMessageFromPayload(payload);
  if (!message) return null;
  const error = asRecord(payload?.error);
  const meta = asRecord(error?.meta);
  const validationDetails = asRecord(meta?.validation_details);
  const suggestedTargets = asArray(validationDetails?.suggested_targets ?? meta?.suggested_targets)
    .map((value) => trimString(String(value)))
    .filter(Boolean);
  const code = trimString(String(error?.code ?? ''));
  const targetKind = trimString(String(validationDetails?.target_kind ?? meta?.target_kind ?? ''));
  const targetState = trimString(String(validationDetails?.target_state ?? meta?.target_state ?? ''));
  const repairAction = trimString(String(validationDetails?.repair_action ?? meta?.repair_action ?? ''));
  const detail: {
    message: string;
    observation_interruption?: boolean;
    budget_interruption?: boolean;
    code?: string;
    target_kind?: string;
    target_state?: string;
    repair_action?: string;
    suggested_targets?: readonly string[];
  } = { message };
  if (targetKind) detail.target_kind = targetKind;
  if (targetState) detail.target_state = targetState;
  if (repairAction) detail.repair_action = repairAction;
  if (suggestedTargets.length > 0) detail.suggested_targets = suggestedTargets;
  if (computerObservationInterruption(item)) detail.observation_interruption = true;
  if (['budget','output'].includes(computerObservationInterruption(item) ?? '')) detail.budget_interruption = true;
  if (code && (detail.observation_interruption || targetKind || targetState || repairAction || suggestedTargets.length > 0)) detail.code = code;
  return {
    kind: 'error',
    error: detail,
  };
}

function isNonInformativeSuccessText(value: string): boolean {
  const normalized = trimString(value).toLowerCase().replace(/\s+/g, ' ');
  if (isApprovalLifecycleText(normalized)) return true;
  if (normalized === 'tool execution completed'
    || normalized === 'tool completed'
    || normalized === 'execution completed'
    || normalized === 'tool execution failed'
    || normalized === 'tool failed'
    || normalized === 'completed'
    || normalized === 'success'
    || normalized === 'ok'
    || normalized === 'done'
    || normalized === 'tool.error'
    || normalized === 'tool.timeout'
    || normalized === 'tool.aborted'
    || normalized === 'permission_denied') return true;
  return /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/.test(normalized);
}

function shouldHideDetailLine(key: string, value: string): boolean {
  if (!isNonInformativeSuccessText(value)) return false;
  return key === 'status' || key === 'summary' || key === 'details' || key === 'message';
}

function detailLineFromPayload(payload: Readonly<Record<string, unknown>>, key: string): FlowerActivityDetailLine | null {
  if (!(key in payload)) return null;
  const value = compactJSON(payload[key]);
  if (!value) return null;
  if (shouldHideDetailLine(key, value)) return null;
  return {
    label: detailLabel(key),
    value,
  };
}

function uniqueDetailLines(lines: readonly FlowerActivityDetailLine[]): readonly FlowerActivityDetailLine[] {
  const seen = new Set<string>();
  const out: FlowerActivityDetailLine[] = [];
  for (const line of lines) {
    const key = `${line.label}\x1e${line.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

function structuredRowsFromPayload(payload: Readonly<Record<string, unknown>> | undefined, field: 'inputs' | 'rows' = 'rows'): readonly FlowerActivityStructuredRow[] {
  return asArray(payload?.[field]).flatMap((value) => {
    const record = asRecord(value);
    const title = typeof record.title === 'string' ? trimString(record.title) : '';
    const meta = typeof record.meta === 'string' ? trimString(record.meta) : '';
    const content = typeof record.content === 'string' ? record.content : '';
    const format = typeof record.format === 'string' ? trimString(record.format) : 'text';
    if ((!title && !meta && !content) || (format !== 'text' && format !== 'markdown' && format !== 'code')) return [];
    return [{ title, meta, content, format, ...(asRecord(record.target).path ? { target: record.target as FlowerActivityTargetRef } : {}), ...(typeof record.language === 'string' ? { language: record.language } : {}), ...(record.truncated === true ? { truncated: true } : {}), ...(record.redacted===true?{redacted:true}:{}), ...(record.invalid_utf8_replaced===true?{invalid_utf8_replaced:true}:{}) }];
  });
}

function meaningfulStructuredSummary(item: FlowerActivityItem, title: FlowerActivityTitle): readonly FlowerActivityDetailLine[] {
  const summary = payloadValue(item.payload, 'summary');
  if (!summary || shouldHideDetailLine('summary', summary) || repeatsItemError(item, summary)) return [];
  const normalizedSummary = trimString(summary).toLowerCase();
  const repeatedValues = [titleText(title), item.label, item.description]
    .map((value) => trimString(value).toLowerCase())
    .filter(Boolean);
  if (repeatedValues.includes(normalizedSummary)) return [];
  return [{ label: detailLabel('summary'), value: summary }];
}

function subagentsCopy(copy?: FlowerActivityPresentationCopy): FlowerSubagentsCopy {
  return copy?.subagents ?? DEFAULT_FLOWER_SURFACE_COPY.subagents!;
}

function subagentStatusLabel(status: string, copy?: FlowerActivityPresentationCopy): string {
  const labels = subagentsCopy(copy).statusLabels;
  switch (trimString(status)) {
    case 'queued':
      return labels.queued;
    case 'running':
      return labels.running;
    case 'waiting_input':
    case 'waiting':
      return labels.waiting_input;
    case 'completed':
      return labels.completed;
    case 'failed':
      return labels.failed;
    case 'canceled':
    case 'cancelled':
      return labels.canceled;
    case 'timed_out':
      return labels.timed_out;
    default:
      return labels.unknown;
  }
}

function subagentItemRecords(payload: Readonly<Record<string, unknown>> | undefined): readonly Readonly<Record<string, unknown>>[] {
  return asArray(payload?.targets)
    .map((entry) => asRecord(entry))
    .filter((record) => Object.keys(record).length > 0);
}

function normalizedSubagentStatus(value: string): string {
  switch (trimString(value).toLowerCase()) {
    case 'queued':
    case 'running':
    case 'waiting_input':
    case 'completed':
    case 'failed':
    case 'canceled':
    case 'timed_out':
      return trimString(value).toLowerCase();
    case 'waiting':
    case 'interrupted':
      return 'waiting_input';
    case 'cancelled':
    case 'closed':
      return 'canceled';
    default:
      return '';
  }
}

function subagentStatusFromItemStatus(status: FlowerActivityItem['status']): string {
  switch (status) {
    case 'running':
      return 'running';
    case 'waiting':
    case 'pending':
      return 'queued';
    case 'error':
      return 'failed';
    case 'canceled':
      return 'canceled';
    default:
      return '';
  }
}

function subagentDisplayStatus(raw: string, copy?: FlowerActivityPresentationCopy): string {
  const status = normalizedSubagentStatus(raw);
  return status ? subagentStatusLabel(status, copy) : '';
}

function subagentThreadID(record: Readonly<Record<string, unknown>>): string {
  return payloadValue(record, 'thread_id');
}

function subagentNameFromRecord(record: Readonly<Record<string, unknown>>): string {
  const threadID = subagentThreadID(record);
  const task = payloadValue(record, 'task_name');
  return task && task !== threadID ? task : '';
}

function subagentDescriptionFromRecord(record: Readonly<Record<string, unknown>>, fallback: Readonly<Record<string, unknown>>): string {
  return payloadValue(record, 'task_description') || payloadValue(fallback, 'task_description');
}

function shouldShowSubagentStatus(status: string): boolean {
  switch (normalizedSubagentStatus(status)) {
    case 'failed':
    case 'canceled':
    case 'timed_out':
    case 'waiting_input':
      return true;
    default:
      return false;
  }
}

function subagentActionItems(item: FlowerActivityItem, payload: Readonly<Record<string, unknown>>): readonly Readonly<Record<string, unknown>>[] {
  const nested = subagentItemRecords(payload);
  if (nested.length > 0) return nested;
  return item.renderer === 'subagent' ? [payload] : [];
}

function subagentDetailItemFromRecord(
  record: Readonly<Record<string, unknown>>,
  item: FlowerActivityItem,
  payload: Readonly<Record<string, unknown>>,
  copy?: FlowerActivityPresentationCopy,
): FlowerActivitySubagentDetailItem | null {
  const rawStatus = payloadValue(record, 'status') || payloadValue(payload, 'status') || subagentStatusFromItemStatus(item.status);
  const normalizedStatus = normalizedSubagentStatus(rawStatus);
  const status = subagentDisplayStatus(rawStatus, copy);
  const threadID = subagentThreadID(record) || subagentThreadID(payload);
  const name = subagentNameFromRecord(record) || (threadID ? subagentsCopy(copy).activity.labels.subagent : '');
  const description = subagentDescriptionFromRecord(record, payload);
  if (!name) return null;
  return {
    thread_id: threadID,
    name,
    description,
    raw_status: normalizedStatus,
    status,
    show_status: item.renderer === 'subagent_operation' ? Boolean(status) : shouldShowSubagentStatus(rawStatus),
    ...(threadID && copy?.subagentSummaries?.some(summary => trimString(summary.thread_id) === threadID) ? {
      open_messages: {
        thread_id: threadID,
      },
    } : {}),
  };
}

function subagentTaskRecord(summary: FlowerSubagentSummary): Readonly<Record<string, unknown>> {
  return {
    thread_id: summary.thread_id,
    task_name: summary.task_name,
    task_description: summary.task_description,
  };
}

function uniqueSubagentDetailItems(items: readonly FlowerActivitySubagentDetailItem[]): readonly FlowerActivitySubagentDetailItem[] {
  const seen = new Set<string>();
  const out: FlowerActivitySubagentDetailItem[] = [];
  for (const item of items) {
    const key = [item.thread_id, item.name, item.description].join('\x1e');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function subagentsDetailItemsFromPayload(
  item: FlowerActivityItem,
  payload: Readonly<Record<string, unknown>>,
  copy?: FlowerActivityPresentationCopy,
): readonly FlowerActivitySubagentDetailItem[] {
  const summariesByThreadID = new Map(
    (copy?.subagentSummaries ?? []).map((summary) => [trimString(summary.thread_id), summary] as const),
  );
  const payloadItems = uniqueSubagentDetailItems(
    subagentActionItems(item, payload)
      .map((record) => {
        const summary = summariesByThreadID.get(subagentThreadID(record));
        const resolved = summary ? { ...subagentTaskRecord(summary), ...record } : record;
        return subagentDetailItemFromRecord(resolved, item, payload, copy);
      })
      .filter((entry): entry is FlowerActivitySubagentDetailItem => entry !== null),
  );
  return payloadItems;
}

function subagentNeedsAttention(items: readonly FlowerActivitySubagentDetailItem[]): boolean {
  return items.some((entry) => entry.show_status);
}

function subagentPayloadCount(payload: Readonly<Record<string, unknown>>, key: string): number {
  const value = optionalNumericValue(payload[key]);
  return value === undefined ? 0 : Math.max(0, Math.trunc(value));
}

function subagentActionTitle(
  action: string,
  items: readonly FlowerActivitySubagentDetailItem[],
  item: FlowerActivityItem,
  payload: Readonly<Record<string, unknown>>,
  copy?: FlowerActivityPresentationCopy,
): string {
  const activityCopy = subagentsCopy(copy).activity;
  const normalizedAction = trimString(action);
  const requestedCount = Math.max(subagentPayloadCount(payload, 'requested_count'), items.length);
  const completedCount = Math.max(
    subagentPayloadCount(payload, 'completed_count'),
    items.filter((entry) => entry.raw_status === 'completed').length,
  );
  const missingCount = subagentPayloadCount(payload, 'missing_count');
  const countText = String(requestedCount || items.length);
  const isActive = item.status === 'pending' || item.status === 'running' || item.status === 'waiting';
  const timedOut = boolValue(payload.timed_out);
  const actionTitle = activityCopy.actions[normalizedAction as keyof typeof activityCopy.actions];
  const statusTitle = (status: string, fallback: string): string => (
    actionTitle && normalizedAction !== 'unknown' ? `${actionTitle} · ${status}` : fallback
  );
  if (item.status === 'canceled') return statusTitle(subagentsCopy(copy).statusLabels.canceled, activityCopy.titles.operation);
  if (normalizedAction === 'spawn') {
    if (item.status === 'error') return activityCopy.titles.createFailed;
    return item.status === 'success' ? activityCopy.titles.started : activityCopy.titles.starting;
  }
  if (item.status === 'error') return statusTitle(subagentsCopy(copy).statusLabels.failed, activityCopy.titles.failed);
  if (items.some((entry) => entry.raw_status === 'waiting_input')) {
    return statusTitle(subagentsCopy(copy).statusLabels.waiting_input, activityCopy.titles.needsInput);
  }
  if (!isActive && missingCount > 0) return statusTitle(activityCopy.labels.missing, activityCopy.titles.operation);
  if (normalizedAction === 'wait') {
    if (requestedCount === 0) return timedOut ? activityCopy.titles.timedOut : activityCopy.actions.wait;
    if (timedOut) return activityCopy.titles.waitTimedOut(String(completedCount), countText);
    if (isActive && requestedCount === 1) {
      const record = subagentActionItems(item, payload)[0];
      const refs = item.target_refs?.filter(ref => ref.kind === 'subagent');
      const id = record ? subagentThreadID(record) : refs?.length === 1 ? trimString(refs[0]?.resource_ref) : '';
      const summary = id ? copy?.subagentSummaries?.find(child => trimString(child.thread_id) === id) : undefined;
      const name = (record && subagentNameFromRecord(record)) || (summary && subagentNameFromRecord(subagentTaskRecord(summary)));
      return name ? activityCopy.titles.waitingNamed(name) : activityCopy.titles.waitingSingle;
    }
    if (isActive) return activityCopy.titles.waiting(countText);
    if (requestedCount > 0 && completedCount === requestedCount && missingCount === 0) {
      return activityCopy.titles.completed(countText);
    }
    return `${activityCopy.actions.wait} · ${completedCount}/${countText}`;
  }
  if (timedOut) return statusTitle(subagentsCopy(copy).statusLabels.timed_out, activityCopy.titles.timedOut);
  if (!actionTitle || normalizedAction === 'unknown') return activityCopy.titles.operation;
  return actionTitle;
}

function subagentTaskPreview(items: readonly FlowerActivitySubagentDetailItem[], copy?: FlowerActivityPresentationCopy): string {
  if (items.length === 0) return '';
  if (items.length > 1) return subagentsCopy(copy).activity.agentsCount(String(items.length));
  const item = items[0];
  return item.description;
}

function subagentMetaText(items: readonly FlowerActivitySubagentDetailItem[]): string {
  if (items.length === 0) return '';
  if (items.length > 1) {
    const names = items.map((item) => item.name).filter(Boolean);
    return [...names.slice(0, 2), ...(names.length > 2 ? [`+${names.length - 2}`] : [])].join(' · ');
  }
  const item = items[0];
  return [item.name, item.description].filter(Boolean).join(' · ');
}

function subagentsDetailFromPayload(item: FlowerActivityItem, payload: Readonly<Record<string, unknown>>, copy?: FlowerActivityPresentationCopy): FlowerActivitySubagentsDetail {
  const action = payloadValue(payload, 'action');
  const items = subagentsDetailItemsFromPayload(item, payload, copy);
  const firstStatus = items.find((entry) => entry.show_status)?.status ?? '';
  return {
    action,
    status: subagentNeedsAttention(items) ? firstStatus : '',
    task_preview: subagentTaskPreview(items, copy),
    items,
  };
}

function presentationForSubagents(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): FlowerActivityPresentation {
  const payload = item.payload ?? {};
  const detail = subagentsDetailFromPayload(item, payload, copy);
  const titleText = item.renderer === 'subagent'
    ? subagentsCopy(copy).activity.labels.subagent
    : subagentActionTitle(detail.action, detail.items, item, payload, copy);
  const title: FlowerActivityTitle = { kind: 'plain', text: titleText };
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  const errorBlock = errorDetailBlockForItem(item, payload);
  if (detail.items.length > 0 || detail.task_preview || detail.status) {
    detailBlocks.push({ kind: 'subagents', subagents: detail });
  }
  if (errorBlock) detailBlocks.push(errorBlock);
  return {
    label: title.text,
    title,
    meta: detail.action === 'spawn' && detail.items.length === 1
      ? detail.items[0]?.description ?? ''
      : subagentMetaText(detail.items),
    detailLines: [],
    detailBlocks,
  };
}

function fileStatusLines(payload: Readonly<Record<string, unknown>> | undefined): readonly FlowerActivityDetailLine[] {
  const lines: FlowerActivityDetailLine[] = [];
  if (payload && boolValue(payload.truncated)) {
    const line = detailLineFromPayload(payload, 'truncated');
    if (line) lines.push(line);
  }
  return uniqueDetailLines(lines);
}

function resultStatusLines(payload: Readonly<Record<string, unknown>> | undefined): readonly FlowerActivityDetailLine[] {
  const lines: FlowerActivityDetailLine[] = [];
  if (payload && boolValue(payload.truncated)) {
    const line = detailLineFromPayload(payload, 'truncated');
    if (line) lines.push(line);
  }
  return uniqueDetailLines(lines);
}

function diffFileFromMutation(
  item: FlowerActivityItem,
  mutation: Readonly<Record<string, unknown>>,
  defaultDisplayName: string,
): FlowerActivityDiffFile | null {
  const hasMutationDetail = mutation.change_type === 'noop' || ['additions', 'deletions', 'unified_diff', 'diff_unavailable_reason']
    .some((key) => mutation[key] !== undefined);
  if (!hasMutationDetail) return null;
  const changeType = payloadValue(mutation, 'change_type') || operationFromPayload(item.payload) || 'update';
  const verb = fileVerbForOperation(changeType);
  const target = mutation.target ?? (item.renderer === 'file' ? item.target_refs?.find(ref => ref.path && ['file','directory'].includes(ref.kind)) : undefined);
  const action = actionFromPayload({...mutation, target}, verb, displayNameFromPayload(mutation, defaultDisplayName));
  const displayName = trimString(action.display_name) || defaultDisplayName;
  return {
    display_name: displayName,
    old_path: '',
    new_path: '',
    change_type: changeType,
    action,
    additions: numericValue(mutation.additions),
    deletions: numericValue(mutation.deletions),
    patch_text: contentText(mutation.unified_diff ?? mutation.patch_text),
    truncated: boolValue(mutation.truncated),
    diff_unavailable_reason: payloadValue(mutation, 'diff_unavailable_reason'),
  };
}

function diffFilesFromPayload(item: FlowerActivityItem): readonly FlowerActivityDiffFile[] {
  const payload = item.payload ?? {};
  const defaultDisplayName = payloadValue(payload, 'display_name') || trimString(item.label);
  const mutationSource = asArray(payload.mutations).length > 0 ? asArray(payload.mutations) : item.renderer === 'patch' ? [] : [payload];
  return mutationSource.map((entry) => diffFileFromMutation(item, asRecord(entry), defaultDisplayName))
    .filter((file): file is FlowerActivityDiffFile => file !== null && trimString(file.display_name) !== '');
}

function titleForPatchItem(item: FlowerActivityItem, files: readonly FlowerActivityDiffFile[]): FlowerActivityTitle {
  const count = patchFileCount(item);
  if (count > 1) return { kind: 'file', verb: 'Edit', display_name: `${count} files` };
  const summaryName = payloadValue(item.field_summary?.values, '/payload/mutations/0/display_name');
  if (count === 1 && summaryName) {
    const operation = payloadValue(item.field_summary?.values, '/payload/mutations/0/change_type');
    return { kind: 'file', verb: fileVerbForOperation(operation), display_name: summaryName };
  }
  if (files.length === 1) {
    const file = files[0];
    return { kind: 'file', verb: fileVerbForOperation(file.change_type), display_name: file.display_name };
  }
  if (files.length > 1) {
    return { kind: 'file', verb: 'Edit', display_name: `${files.length} files` };
  }
  const previewName = trimString(item.argument_preview?.display_name);
  if (['pending', 'running', 'waiting'].includes(item.status) && previewName) {
    return { kind: 'file', verb: 'Edit', display_name: previewName };
  }
  const fallbackName = trimString(item.label);
  return { kind: 'file', verb: 'Edit', display_name: (fallbackName && fallbackName !== 'file_apply_patch' ? fallbackName : 'files') };
}

function patchFileCount(item: FlowerActivityItem): number {
  const field = item.field_summary?.fields.find(field => field.path === '/payload/mutations' && field.kind === 'array');
  return field?.count ?? (Array.isArray(item.payload?.mutations) ? item.payload.mutations.length : numericValue(item.payload?.files_changed));
}

function presentationForFile(item: FlowerActivityItem, words: FlowerToolActivityCopy): FlowerActivityPresentation {
  const payload = item.payload ?? {};
  const operation = operationFromPayload(payload) || 'edit';
  const verb = fileVerbForOperation(operation);
  const action = actionFromPayload({ ...payload, target: item.target_refs?.find(target => target.path && (target.kind === 'file' || target.kind === 'directory')) }, verb, trimString(item.label));
  let displayName = action.display_name || trimString(item.label) || defaultLabelForItem(item);
  if (displayName === 'file_read_many') displayName = 'files';
  if (displayName === 'file_apply_patch') displayName = 'files';
  const title: FlowerActivityTitle = { kind: 'file', verb, display_name: displayName };
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  let files: readonly FlowerActivityDiffFile[] = [];
  const errorBlock = errorDetailBlockForItem(item, payload);
  const content = contentText(payload.content);
  const emptyRead = item.status === 'success' && !errorBlock && !item.field_summary?.has_error
    && !item.field_summary?.fields.some(field => field.path === '/payload/content' && (field.bytes ?? 0) > 0)
    && (payload.content === '' || payload.line_count === 0 || (numericValue(payload.line_offset) > 0 && !numericValue(payload.line_count)));
  if (verb === 'Read' && (content || emptyRead)) {
    detailBlocks.push({
      kind: 'file_read',
      action,
      content,
      line_offset: numericValue(payload.line_offset) || 1,
      line_count: numericValue(payload.line_count),
      total_lines: numericValue(payload.total_lines),
      truncated: boolValue(payload.truncated),
    });
  } else if (verb !== 'Read') {
    files = diffFilesFromPayload(item);
    if (files.length > 0) {
      detailBlocks.push({ kind: 'file_diff', files });
    }
  }
  const statusLines = fileStatusLines(payload);
  if (statusLines.length > 0) {
    detailBlocks.push({ kind: 'structured', lines: statusLines });
  }
  const changeStats = verb === 'Read' ? undefined : diffStats(files);
  if (errorBlock) {
    let message = errorBlock.error.message;
    if (verb === 'Read') {
      const code = asRecord(payload.error).code;
      const lineLimit = /^line ([1-9]\d{0,8}) exceeds the ([1-9]\d{0,8})-byte page limit; use a specialized reader for this line$/u.exec(message);
      if (code === 'FILE_READ_NOT_TEXT') message = words.fileReadNotText;
      else if (lineLimit && (code === 'UNKNOWN' || code === 'FILE_READ_LINE_TOO_LONG')) {
        message = words.fileReadLineLimit.replace('{line}', lineLimit[1]).replace('{limit}', Number(lineLimit[2]).toLocaleString());
      }
    }
    detailBlocks.push({ ...errorBlock, error: { ...errorBlock.error, message } });
  }
  return {
    label: titleText(title),
    title,
    meta: verb === 'Read' ? '' : metaForItem(item, FILE_TITLE_CHIP_KINDS),
    ...(changeStats ? { changeStats } : {}),
    primaryAction: action,
    detailLines: statusLines,
    detailBlocks,
  };
}

function presentationForPatch(item: FlowerActivityItem): FlowerActivityPresentation {
  const files = diffFilesFromPayload(item);
  const title = titleForPatchItem(item, files);
  const payload = item.payload ?? {};
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  const errorBlock = errorDetailBlockForItem(item, payload);
  if (files.length > 0) {
    detailBlocks.push({ kind: 'file_diff', files });
  }
  const statusLines = fileStatusLines(payload);
  if (statusLines.length > 0) {
    detailBlocks.push({ kind: 'structured', lines: statusLines });
  }
  const hasPatchTotals = ['files_changed', 'additions', 'deletions'].some(key => typeof payload[key] === 'number')
    || payloadValue(item.field_summary?.values, '/payload/mutations/0/change_type') === 'noop';
  const changeStats = hasPatchTotals
    ? { additions: numericValue(payload.additions), deletions: numericValue(payload.deletions) } : diffStats(files);
  const target = item.edit?.files === 1 ? item.target_refs?.find(ref => ref.path) : undefined;
  if (errorBlock) detailBlocks.push(errorBlock);
  return {
    label: titleText(title),
    title,
    meta: metaForItem(item, FILE_TITLE_CHIP_KINDS),
    ...(changeStats ? { changeStats } : {}),
    primaryAction: files.length === 1 ? files[0].action : target ? actionFromPayload({ target }, 'Edit', item.edit?.display_name || target.label) : undefined,
    detailLines: statusLines,
    detailBlocks,
  };
}

function presentationForTodos(item: FlowerActivityItem): FlowerActivityPresentation {
  const title: FlowerActivityTitle = { kind: 'plain', text: trimString(item.label) || 'Todos' };
  const items = todoItemsFromPayload(item.payload);
  const errorBlock = errorDetailBlockForItem(item, item.payload);
  const statusLines = errorBlock ? [] : resultStatusLines(item.payload);
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  if (items.length > 0) {
    detailBlocks.push({ kind: 'todos', items });
  }
  if (statusLines.length > 0) {
    detailBlocks.push({ kind: 'structured', lines: statusLines });
  }
  const counts = items.reduce<Record<FlowerActivityTodoStatus, number>>((acc, todo) => {
    acc[todo.status] += 1;
    return acc;
  }, { pending: 0, in_progress: 0, completed: 0, cancelled: 0 });
  const meta = ([
    items.length > 0 ? `${counts.completed}/${items.length} completed` : '',
    counts.in_progress > 0 ? `in progress ${counts.in_progress}` : '',
    counts.pending > 0 ? `pending ${counts.pending}` : '',
    counts.cancelled > 0 ? `cancelled ${counts.cancelled}` : '',
  ]).filter(Boolean).join(' · ');
  if (errorBlock) detailBlocks.push(errorBlock);
  return {
    label: title.text,
    title,
    meta,
    detailLines: statusLines,
    detailBlocks,
  };
}

function terminalOperationLabel(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): string {
  const terminalCopy = copy?.terminal ?? DEFAULT_TERMINAL_ACTIVITY_COPY;
  switch (payloadValue(item.payload, 'operation') || trimString(item.tool_name)) {
    case 'command_read_output':
    case 'read': return terminalCopy.readCommandOutput;
    case 'command_write_stdin':
    case 'write': return terminalCopy.writeCommandInput;
    case 'command_terminate':
    case 'terminate': return terminalCopy.terminateCommand;
    default: return terminalCopy.runCommand;
  }
}

function terminalTitleForItem(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): FlowerActivityTitle {
  const operation = terminalOperationLabel(item, copy);
  const label = trimString(item.label);
  const description = trimString(item.description);
  const generic = new Set<string>([...Object.values(DEFAULT_TERMINAL_ACTIVITY_COPY), trimString(item.tool_name), payloadValue(item.payload, 'command')]);
  if (['exec', 'command_run'].includes(payloadValue(item.payload, 'operation') || item.tool_name || '')) {
    const prefix = `${DEFAULT_TERMINAL_ACTIVITY_COPY.runCommand}: `;
    const purpose = description && !repeatsItemError(item, description) && !generic.has(description) ? description : '';
    if (purpose || label && !generic.has(label) && !label.startsWith(prefix)) {
      const text = purpose || label;
      return { kind: 'plain', text: text.startsWith(prefix) ? text : `${operation}: ${text}` };
    }
  }
  if (label && !generic.has(label)) return { kind: 'plain', text: label };
  return { kind: 'plain', text: description && !repeatsItemError(item, description) ? description : operation };
}

function terminalOutputFromPayload(payload: Readonly<Record<string, unknown>>): string {
  return rawPayloadText(payload, 'output');
}

function terminalErrorRepeatsResult(error: FlowerActivityErrorDetail, terminal: FlowerActivityTerminalDetail): boolean {
  if (error.repair_action || error.suggested_targets?.length || error.target_state || error.target_kind) return false;
  const message = error.message;
  if (terminal.operation !== 'write' && !terminal.timed_out && !terminal.terminated && terminal.exit_code !== undefined && terminal.exit_code !== 0
    && message === `Terminal process exited with code ${terminal.exit_code}`) return true;
  return terminal.operation !== 'write' && terminal.timed_out
    && (message === 'Timed out' || /^Tool execution timed out after \d+ ms$/.test(message));
}

function presentationForTerminal(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): FlowerActivityPresentation {
  const payload = item.payload ?? {};
  const title = terminalTitleForItem(item, copy);
  const detailLines: readonly FlowerActivityDetailLine[] = [];
  const terminal: FlowerActivityTerminalDetail = {
    operation: payloadValue(payload, 'operation'),
    command: payloadValue(payload, 'command'),
    output: payloadValue(payload, 'operation') === 'write' ? '' : terminalOutputFromPayload(payload),
    status: item.status,
    process_id: payloadValue(payload, 'process_id'),
    exit_code: optionalNumericValue(payload.exit_code),
    first_seq: optionalNumericValue(payload.first_seq) ?? 0,
    last_seq: optionalNumericValue(payload.last_seq) ?? 0,
    latest_seq: optionalNumericValue(payload.latest_seq) ?? optionalNumericValue(payload.last_seq) ?? 0,
    has_more: boolValue(payload.has_more),
    truncated: boolValue(payload.truncated),
    timed_out: boolValue(payload.timed_out),
    terminated: boolValue(payload.terminated),
  };
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  const errorBlock = item.status === 'canceled' || item.approval_state === 'rejected' ? null : errorDetailBlockForItem(item, payload);
  detailBlocks.push({ kind: 'terminal_output', terminal });
  if (detailLines.length > 0) detailBlocks.push({ kind: 'structured', lines: detailLines });
  if (errorBlock && !terminalErrorRepeatsResult(errorBlock.error, terminal)) detailBlocks.push(errorBlock);
  return {
    label: titleText(title),
    title,
    meta: metaForTerminalItem(item),
    detailLines,
    detailBlocks,
  };
}

function entryFromRecord(value: unknown): FlowerActivityWebSearchEntry | null {
  const record = asRecord(value);
  if (Object.keys(record).length === 0) {
    const title = scalarText(value);
    return title ? { title, url: '', snippet: '', source: '' } : null;
  }
  const title = payloadValue(record, 'title', 'name', 'concept_title', 'label', 'url', 'uri', 'source');
  const url = payloadValue(record, 'url', 'uri', 'href');
  const snippet = payloadValue(record, 'snippet', 'summary', 'text', 'content', 'body', 'description');
  const source = payloadValue(record, 'source', 'provider', 'concept', 'section');
  if (!title && !url && !snippet && !source) return null;
  return { title: title || url || source || snippet, url, snippet, source };
}

function webEntries(payload: Readonly<Record<string, unknown>>, key: string): readonly FlowerActivityWebSearchEntry[] {
  return asArray(payload[key]).map(entryFromRecord).filter((entry): entry is FlowerActivityWebSearchEntry => entry !== null);
}

function firstAvailableEntries(payload: Readonly<Record<string, unknown>>, keys: readonly string[]): readonly FlowerActivityWebSearchEntry[] {
  for (const key of keys) {
    const entries = webEntries(payload, key);
    if (entries.length > 0) return entries;
  }
  return [];
}

function countFromPayload(payload: Readonly<Record<string, unknown>>): number | undefined {
  for (const key of ['count', 'result_count', 'total_results', 'total_matches', 'match_count', 'total_sections']) {
    const value = optionalNumericValue(payload[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function presentationForKnowledgeSearch(item: FlowerActivityItem): FlowerActivityPresentation {
  const payload = item.payload ?? {};
  const title = titleForGenericItem(item, 'web_search');
  const errorBlock = errorDetailBlockForItem(item, payload);
  const detailLines = errorBlock ? resultStatusLines(payload).filter((line) => line.label !== 'summary' && line.label !== 'details') : resultStatusLines(payload);
  const search: FlowerActivityWebSearchDetail = {
    query: payloadValue(payload, 'query') || trimString(item.label),
    provider: payloadValue(payload, 'provider', 'okf_version'),
    count: countFromPayload(payload),
    results: firstAvailableEntries(payload, ['results', 'items', 'cards', 'rows']),
    sources: firstAvailableEntries(payload, ['sources', 'links', 'backlinks']),
    matches: firstAvailableEntries(payload, ['matches']),
    sections: firstAvailableEntries(payload, ['sections']),
  };
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  detailBlocks.push({ kind: 'web_search', search });
  if (detailLines.length > 0) detailBlocks.push({ kind: 'structured', lines: detailLines });
  if (errorBlock) detailBlocks.push(errorBlock);
  return {
    label: titleText(title),
    title,
    meta: metaForItem(item),
    detailLines,
    detailBlocks,
  };
}

function presentationForWebSearch(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): FlowerActivityPresentation {
  if (item.tool_name?.startsWith('okf_') || item.tool_name === 'source_list') return presentationForKnowledgeSearch(item);
  const words = copy?.webSearch ?? DEFAULT_FLOWER_SURFACE_COPY.chat.webSearch;
  const payload = item.payload ?? {};
  const query = payloadValue(payload, 'query');
  const queries = query.split('\n').map((value) => value.trim()).filter(Boolean);
  const url = payloadValue(payload, 'url') || webFetchTargetRefURL(item);
  const pattern = payloadValue(payload, 'pattern') || item.web_search?.pattern;
  const operation = payloadValue(payload, 'operation');
  const safeURL = safeWebFetchURL(url);
  const domain = safeURL ? new URL(safeURL).host : url;
  const results = asArray(payload.results).map((value) => {
    const result = asRecord(value);
    return {title:payloadValue(result, 'title'), url:payloadValue(result, 'url'), snippet:payloadValue(result, 'snippet'), source:''};
  }).filter((result) => result.url);
  const firstQuery = queries[0] || item.web_search?.query;
  const queryCount = queries.length || item.web_search?.query_count || 0;
  const queryText = firstQuery && queryCount > 1 ? `${firstQuery} +${queryCount - 1}` : firstQuery;
  const titleParts = operation === 'open_page' ? [words.openPage, url]
    : operation === 'find_in_page' ? [words.findInPage, pattern ? `“${pattern}”` : '', safeURL ? `@site:${domain}` : url]
      : [operation === 'search' ? words.search : '', queryText];
  const title: FlowerActivityTitle = {kind:'web_search', text:titleParts.filter(Boolean).join(' ') || words.search, operation, url};
  const active = item.status === 'running' || item.status === 'pending' || item.status === 'waiting';
  const failed = item.status === 'error' || item.status === 'canceled' || item.status === 'declined';
  const status = (copy?.statuses ?? DEFAULT_FLOWER_SURFACE_COPY.chat.toolStatuses)[item.status];
  const count = results.length || item.web_search?.source_count || item.field_summary?.fields.find(field => field.path === '/payload/results' && field.kind === 'array')?.count;
  const meta = [count ? words.sources(count) : '', active || failed ? status : ''].filter(Boolean).join(' · ');
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  const error = errorDetailBlockForItem(item, payload);
  if (queries.length > 1) detailBlocks.push({kind: 'structured', lines: queries.map(value => ({label: (copy?.tools ?? toolActivityEnUS).inputQuery, value}))});
  if (results.length) detailBlocks.push({kind:'web_operation', search:{results}});
  if (error) detailBlocks.push(error);
  return {label: titleText(title), title, meta, detailLines:[], detailBlocks};
}

export function safeWebFetchURL(value: string): string {
  const raw = trimString(value);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function webFetchTargetRefURL(item: FlowerActivityItem): string {
  for (const target of item.target_refs ?? []) {
    if (trimString(typeof target.kind === 'string' ? target.kind : '').toLowerCase() !== 'url') continue;
    const uri = trimString(target.uri);
    if (safeWebFetchURL(uri)) return uri;
  }
  return '';
}

function presentationForWebFetch(item: FlowerActivityItem): FlowerActivityPresentation {
  const payload = item.payload ?? {};
  const requestedURL = payloadValue(payload, 'url') || webFetchTargetRefURL(item);
  const finalURL = payloadValue(payload, 'final_url');
  const title: FlowerActivityTitle = requestedURL
    ? { kind: 'web_fetch', url: requestedURL }
    : { kind: 'plain', text: 'Web fetch' };
  const errorBlock = errorDetailBlockForItem(item, payload);
  const fetch: FlowerActivityWebFetchDetail = {
    url: requestedURL,
    final_url: finalURL,
    status_code: optionalNumericValue(payload.status_code),
    content_type: payloadValue(payload, 'content_type'),
    format: payloadValue(payload, 'format'),
    content_preview: rawPayloadText(payload, 'content_preview'),
    preview_truncated: boolValue(payload.preview_truncated),
    bytes_read: optionalNumericValue(payload.bytes_read),
    truncated: boolValue(payload.truncated),
  };
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  if (fetch.url || fetch.final_url || fetch.status_code !== undefined || fetch.content_type || fetch.format
    || fetch.content_preview || fetch.bytes_read !== undefined || fetch.truncated) {
    detailBlocks.push({ kind: 'web_fetch', fetch });
  }
  if (errorBlock) detailBlocks.push(errorBlock);
  return {
    label: titleText(title),
    title,
    meta: metaForItem(item),
    detailLines: [],
    detailBlocks,
  };
}

function questionChoices(value: unknown): readonly FlowerActivityQuestionChoice[] {
  return asArray(value).map((entry) => {
    const record = asRecord(entry);
    const label = payloadValue(record, 'label', 'value', 'id', 'text') || scalarText(entry);
    if (!label) return null;
    return {
      label,
      description: payloadValue(record, 'description', 'help', 'detail'),
    };
  }).filter((choice): choice is FlowerActivityQuestionChoice => choice !== null);
}

function questionItems(payload: Readonly<Record<string, unknown>>): readonly FlowerActivityQuestionItem[] {
  const questions = asArray(payload.questions).map((entry) => {
    const record = asRecord(entry);
    const question = payloadValue(record, 'question', 'prompt', 'label', 'text');
    if (!question) return null;
    return {
      id: payloadValue(record, 'id'),
      question,
      choices: questionChoices(record.choices ?? record.options),
      write_label: payloadValue(record, 'write_label', 'writeLabel', 'input_label'),
    };
  }).filter((question): question is FlowerActivityQuestionItem => question !== null);
  if (questions.length > 0) return questions;
  const question = payloadValue(payload, 'question', 'prompt', 'summary');
  return question ? [{
    id: '',
    question,
    choices: questionChoices(payload.choices ?? payload.options),
    write_label: payloadValue(payload, 'write_label', 'writeLabel', 'input_label'),
  }] : [];
}

function questionAnswers(payload: Readonly<Record<string, unknown>>): readonly FlowerActivityQuestionAnswer[] {
  return asArray(payload.answers).map((entry) => {
    const record = asRecord(entry);
    const questionID = payloadValue(record, 'question_id', 'id');
    if (!questionID) return null;
    const redacted = boolValue(record.redacted);
    const values = redacted ? [] : compactTextArray(record.values ?? record.value);
    if (!redacted && values.length === 0) return null;
    return { question_id: questionID, values, redacted };
  }).filter((answer): answer is FlowerActivityQuestionAnswer => answer !== null);
}

function presentationForQuestion(item: FlowerActivityItem): FlowerActivityPresentation {
  const payload = item.payload ?? {};
  const title = titleForGenericItem(item, 'question');
  const errorBlock = errorDetailBlockForItem(item, payload);
  const detailLines = errorBlock ? resultStatusLines(payload).filter((line) => line.label !== 'summary' && line.label !== 'details') : resultStatusLines(payload);
  const question: FlowerActivityQuestionDetail = {
    reason: repeatsItemError(item, payloadValue(payload, 'reason_code', 'reason')) ? '' : payloadValue(payload, 'reason_code', 'reason'),
    required: compactTextArray(payload.required_from_user),
    questions: questionItems(payload),
    answers: questionAnswers(payload),
    contains_secret: boolValue(payload.contains_secret),
  };
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  detailBlocks.push({ kind: 'question', question });
  if (detailLines.length > 0) detailBlocks.push({ kind: 'structured', lines: detailLines });
  if (errorBlock) detailBlocks.push(errorBlock);
  return {
    label: titleText(title),
    title,
    meta: metaForItem(item),
    detailLines,
    detailBlocks,
  };
}

function titleWithToolContext(toolName: string, explicit: string, fallback: string): string {
  const meaningful = explicit && explicit !== toolName && !isApprovalLifecycleText(explicit) ? explicit : '';
  const label = meaningful || fallback;
  switch (toolName) {
    case 'okf_search': return meaningful ? `OKF search "${meaningful}"` : 'OKF search';
    case 'okf_open': return meaningful ? `OKF concept "${meaningful}"` : 'OKF concept';
    case 'okf_get_index': return meaningful ? `OKF index · ${meaningful}` : 'OKF index';
    case 'file_search': return meaningful ? `file_search "${meaningful}"` : 'file_search';
    case 'find': return meaningful ? `find ${meaningful}` : 'find';
    case 'web_search_pages': return meaningful ? `Web search "${meaningful}"` : 'Web search';
    case 'web_fetch': return meaningful ? `Web fetch ${meaningful}` : 'Web fetch';
    case 'skill_use': return meaningful ? `Skill ${meaningful}` : 'Skill';
    default: {
      if (meaningful) return label;
      if (toolName === 'command_run') return fallback;
      const semantic = toolName.replace(/[._:-]+/g, ' ').trim();
      return semantic ? `Called ${semantic}` : 'Called tool';
    }
  }
}

function titleForGenericItem(item: FlowerActivityItem, renderer: FlowerActivityRenderer): FlowerActivityTitle {
  const explicit = trimString(item.label);
  const toolName = trimString(item.tool_name);
  const meaningful = (text: string) => text && text !== 'Tool approval' ? text : '';
  switch (renderer) {
    case 'web_search':
      return { kind: 'plain', text: titleWithToolContext(toolName, explicit, defaultLabelForItem(item)) };
    case 'question':
      return { kind: 'plain', text: meaningful(explicit) || trimString(item.description) || payloadValue(item.payload, 'question', 'summary') || defaultLabelForItem(item) };
    default:
      return { kind: 'plain', text: titleWithToolContext(toolName, explicit, defaultLabelForItem(item)) };
  }
}

type FlowerActivityRendererContext = Readonly<{
  copy?: FlowerActivityPresentationCopy;
}>;

type FlowerActivityRendererHandler = (
  item: FlowerActivityItem,
  context: FlowerActivityRendererContext,
) => FlowerActivityPresentation;

const TOOL_ACTIONS: Readonly<Record<string, keyof FlowerToolActivityCopy>> = {
  automation_read_schema: 'canvasSchema', automation_read_definition: 'canvasRead', automation_edit_definition: 'canvasEdit',
  'tessiven_read_schema': 'canvasSchema', 'tessiven_list_canvases': 'canvasList', 'tessiven_read_canvas': 'canvasRead',
  'tessiven_search_canvas': 'canvasSearch', 'tessiven_edit_canvas': 'canvasEdit', 'tessiven_validate_canvas': 'canvasValidate',
  'tessiven_save_canvas': 'canvasSave', 'tessiven_list_versions': 'canvasVersions',
  'tessiven_inspect_resource': 'serviceInspect', 'tessiven_manage_instance': 'serviceAction',
  'computer_list_targets': 'discoverTargets', 'computer_select_target': 'selectTarget',
  'computer_exec': 'execute', 'computer_observe': 'observe', 'computer_capture_screenshot': 'screenshot',
  'computer_click': 'click', 'computer_double_click': 'doubleClick', 'computer_type_text': 'type',
  'computer_press_key': 'key', 'computer_scroll': 'scroll', 'computer_drag': 'drag', 'computer_wait': 'wait',
  'browser_navigate': 'navigate', 'browser_go_back': 'back', 'browser_reload': 'reload',
  'image_read': 'viewImage',
  file_search: 'searchFiles', path_find: 'findFiles', file_read_many: 'readFiles', skill_use: 'skill',
  docs_find: 'docsFind', docs_read: 'docsRead', docs_create: 'docsCreate', sheets_create: 'sheetsCreate', docs_propose: 'docsPropose',
  extension_query: 'extensionQuery', extension_change: 'extensionChange',
  'okf_get_index': 'knowledgeIndex', 'okf_search': 'knowledgeSearch', 'okf_open': 'knowledgeOpen',
  source_list: 'sources', user_ask: 'question', todo_write: 'todos', web_fetch: 'fetch',
};

const TOOL_INPUT_LABELS: Readonly<Record<string, keyof FlowerToolActivityCopy>> = {
  summary: 'summary', query: 'inputQuery', paths: 'inputPaths', path: 'inputPaths', root: 'inputPaths', name: 'inputName',
  limit: 'inputLimit', max_results: 'inputLimit', max_matches: 'inputLimit', body_limit: 'inputLimit',
  glob: 'inputGlob', context_lines: 'inputContext', max_depth: 'inputDepth', type: 'inputType',
  tags: 'inputTags', section: 'inputSection', include_evidence: 'inputEvidence', body_offset: 'inputOffset',
  reason: 'inputReason', screenshot: 'inputScreenshot', key: 'inputKey', url: 'inputURL',
  x: 'inputX', y: 'inputY', delta_x: 'inputDeltaX', delta_y: 'inputDeltaY',
  from_x: 'inputFromX', from_y: 'inputFromY', to_x: 'inputToX', to_y: 'inputToY',
  duration_ms: 'inputDuration', milliseconds: 'inputDuration',
};

// Use only the successful runtime receipt, never free-form message links or call arguments.
export function documentActivityTarget(item: FlowerActivityItem) {
  if (item.status !== 'success' || !['docs_create', 'sheets_create', 'docs_read', 'docs_propose'].includes(item.tool_name ?? '')) return;
  const id = item.chips?.find(chip => chip.kind === 'document_id')?.value;
  const proposalID = item.chips?.find(chip => chip.kind === 'proposal_id')?.value;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (!id || !uuid.test(id) || (proposalID && !uuid.test(proposalID)) || (item.tool_name === 'docs_propose' && !proposalID)) return;
  return { id, proposalID };
}

function structuredTitle(item: FlowerActivityItem, words: FlowerToolActivityCopy): FlowerActivityTitle {
  const tool = trimString(item.tool_name);
  if ((tool === 'file_apply_patch' || tool === 'file_write') && item.payload?.operation === 'rule_context_required') {
    return { kind: 'plain', text: words.ruleContextRequired };
  }
  if (tool === 'automation_read_definition' && item.payload?.operation === 'read_edit_receipt') {
    return { kind: 'plain', text: words.canvasEditReceipt };
  }
  const action = TOOL_ACTIONS[tool];
  const target = item.target_refs?.find(ref => ref.kind === 'computer_target' || ref.kind === 'computer_control' || ref.kind === 'computer_frame');
  const label = trimString(item.label);
  if (tool === 'content_read') {
    const operation = payloadValue(item.payload, 'operation');
    const action = operation === 'read_command_output' ? words.readSavedCommandOutput
      : operation === 'read_tool_output' ? words.readSavedToolOutput
      : operation === 'read_conversation' ? words.readConversationHistory : words.readSavedContent;
    const intent = label && !/^content[ _]read$/iu.test(label) && !/(?:field|output):v1:/iu.test(label)
      && !isApprovalLifecycleText(label) ? label : '';
    return { kind: 'plain', text: [action, intent].filter(Boolean).join(' · ') };
  }
  if (tool === 'thread_query' || tool === 'thread_read') {
    const prefix = tool === 'thread_query' ? 'Thread Query' : 'Thread Read';
    const intent = label && label !== tool && !isApprovalLifecycleText(label) ? label : '';
    return { kind: 'plain', text: intent ? `${prefix}: ${intent}` : prefix };
  }
  if (tool.startsWith('computer_') || tool.startsWith('browser_')) {
    const intent = label && label !== tool && label !== target?.label && label !== target?.resource_ref
      && label !== payloadValue(item.payload, 'operation') && !isApprovalLifecycleText(label) ? label : '';
    const input = structuredRowsFromPayload(item.payload, 'inputs');
    const object = input.find(row => row.title === 'url' || row.title === 'key')?.content;
    const browser = tool.startsWith('browser_') || item.renderer === 'browser'
      || item.chips?.some(chip => chip.kind === 'browser_source' && ['browser.connected', 'browser.managed'].includes(chip.value ?? ''));
    return { kind: 'plain', text: `${browser ? 'BrowserUse' : 'ComputerUse'}: ${intent || [words[action ?? 'called'], object].filter(Boolean).join(' ')}` };
  }
  if (tool.startsWith('tessiven_') && action) {
    const canvasID = payloadValue(item.payload, 'canvas_id');
    const object = label && label !== tool && label !== canvasID && !/^[a-f0-9]{8}-[a-f0-9-]{27}$/iu.test(label)
      && !isApprovalLifecycleText(label) ? label : '';
    return { kind: 'plain', text: [words[action], object].filter(Boolean).join(' · ') };
  }
  if (action) {
    const object = label && label !== tool && !isApprovalLifecycleText(label) ? label : '';
    return { kind: 'plain', text: [words[action], object].filter(Boolean).join(' ') };
  }
  return { kind: 'plain', text: label && label !== tool && !isApprovalLifecycleText(label) ? label : [words.called, tool.replace(/[._:-]+/g, ' ')].filter(Boolean).join(' ') };
}

function fileDiagnosticMessage(tool: string, code: string, message: string, words: FlowerToolActivityCopy): string | undefined {
  // Older journals stored only UNKNOWN and the literal diagnostic. These two
  // exact translations affect display only, never status or retry decisions.
  if (tool === 'image_read') {
    if (code === 'invalid_image_crop') return words.imageCropInvalid;
    if (code === 'invalid_image_source') return words.imageSourceInvalid;
    if (code === 'UNKNOWN' && message === 'crop requires locator mode') return words.imageCropHistorical;
  }
  if (tool === 'file_present') {
    if (code === 'scratch_not_deliverable') return words.filePresentScratch;
    if (code === 'state_not_deliverable') return words.filePresentState;
    if (code === 'automation_output_required') return words.filePresentOutputs;
    if (code === 'UNKNOWN' && message === "final files must be outside application state or in this automation run's outputs directory") return words.filePresentHistorical;
  }
}

function presentationForStructured(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): FlowerActivityPresentation {
  const words = copy?.tools ?? toolActivityEnUS;
  if (item.tool_name === 'subagent_report') {
    const label = words.parentReportSubmit;
    const receipt = item.target_refs?.find(ref => ref.kind === 'parent_event');
    const message = structuredRowsFromPayload(item.payload, 'inputs').find(row => row.title === 'message')?.content ?? '';
    const error = errorDetailBlockForItem(item, item.payload);
    return { label, title: { kind: 'plain', text: label }, meta: receipt ? words.parentReportAccepted : '', detailLines: [], suppressEmptyDisclosure: true,
      detailBlocks: [...(receipt || message ? [{ kind: 'parent_report' as const, message, accepted: Boolean(receipt), parentThreadID: receipt?.label ?? '', eventID: receipt?.resource_ref ?? '' }] : []), ...(error ? [error] : [])] };
  }
  if (item.tool_name === 'subagent_read_events') {
    const savedAction = payloadValue(item.payload, 'operation');
    const action = ['list', 'read'].includes(savedAction) ? savedAction
      : structuredRowsFromPayload(item.payload, 'inputs').find(row => row.title === 'action')?.content || trimString(item.label);
    const label = action === 'read' ? words.subagentReportsRead : action === 'list' ? words.subagentReportsList : words.subagentReports;
    const error = errorDetailBlockForItem(item, item.payload);
    const subagentThreadIDs = [...new Set((item.target_refs ?? [])
      .filter(ref => ref.kind === 'subagent' && ref.resource_ref?.trim() && ref.resource_ref === ref.resource_ref.trim())
      .map(ref => ref.resource_ref!))];
    return { label, title: { kind: 'plain', text: label }, meta: '', detailLines: [],
      detailBlocks: error ? [error] : [], suppressEmptyDisclosure: true, subagentThreadIDs };
  }
  const title = structuredTitle(item, words);
  const computer = trimString(item.tool_name).startsWith('computer_') || trimString(item.tool_name).startsWith('browser_');
  const uncertain = item.chips?.some(chip => chip.kind === 'effect_outcome' && chip.value === 'uncertain');
  const outcome = item.chips?.find(chip => chip.kind === 'computer_result')?.value;
  const rowMeta = (meta: string) => meta.split(' ').map(token => ({
    default: words.computerDefault, new_tab: words.computerNewTab,
    button: words.computerButton, link: words.computerLink, textbox: words.computerField, searchbox: words.computerField, combobox: words.computerField,
    checkbox: words.computerControl, radio: words.computerControl, switch: words.computerControl, tab: words.computerControl, option: words.computerControl,
    page: '', page_changes: words.computerPageChanges, completed_actions: words.computerCompletedActions,
    unavailable: words.computerUnavailable,
  } as Record<string, string>)[token] ?? '').filter(Boolean).join(' · ');
  let errorBlock = errorDetailBlockForItem(item, item.payload);
  if (errorBlock && item.status === 'error') {
    const code = payloadValue(asRecord(item.payload?.error), 'code');
    const message = fileDiagnosticMessage(item.tool_name ?? '', code, errorBlock.error.message, words);
    if (message) errorBlock = { kind: 'error', error: { ...errorBlock.error, message, diagnostic: { code, message: errorBlock.error.message } } };
  }
  const savedScreenshot = isSavedComputerScreenshot(item);
  const fileList = item.tool_name === 'file_read_many';
  const rows = structuredRowsFromPayload(item.payload).filter(row => (!savedScreenshot || row.content.trim()) && (!errorBlock || row.title || row.meta || !repeatsItemError(item, row.content))).map(row =>
    fileList ? { ...row, fileRead: true, ...(row.format === 'code' ? { content: '', format: 'text' as const, language: undefined, truncated: false } : {}) }
      : item.tool_name === 'skill_use' && row.format === 'markdown' ? { ...row, title: '', meta: '' } : computer ? { ...row, meta: rowMeta(row.meta) } : row);
  const inputs = (fileList && (rows.length > 0 || item.payload?.rows_provided === true) ? [] : structuredRowsFromPayload(item.payload, 'inputs')).map(row => ({
    ...row, title: TOOL_INPUT_LABELS[row.title] ? words[TOOL_INPUT_LABELS[row.title]] : row.title,
  }));
  const active = item.status === 'running' || item.status === 'pending' || item.status === 'waiting';
  const detailLines = computer || rows.length > 0 ? [] : meaningfulStructuredSummary(item, title).map(line => ({ ...line, label: words.summary }));
  const detailBlocks: FlowerActivityDetailBlock[] = [];
  if (uncertain) detailBlocks.push({ kind: 'structured_rows', section: 'results', rows: [], notice: words.effectUncertain });
  if (inputs.length > 0) detailBlocks.push({ kind: 'structured_rows', section: 'inputs', rows: inputs });
  else if (item.tool_name === 'computer_exec' && !active && !item.field_summary?.fields.some(field => field.path === '/payload/inputs' && (field.count ?? 0) > 0)) detailBlocks.push({ kind: 'structured_rows', section: 'inputs', rows: [], notice: words.inputUnavailable });
  if (rows.length > 0) detailBlocks.push({ kind: 'structured_rows', section: 'results', rows, ...(!errorBlock && (item.status === 'error' || item.status === 'canceled') ? { notice: words.partialOutput } : {}) });
  else if (item.tool_name === 'computer_exec' && active && !item.field_summary?.fields.some(field => field.path === '/payload/rows' && (field.count ?? 0) > 0)) detailBlocks.push({ kind: 'structured_rows', section: 'results', rows: [], notice: words.waitingResult });
  else if (!active && !item.field_summary?.fields.some(field => field.path === '/payload/rows' && (field.count ?? 0) > 0) && (!computer || item.payload?.rows_provided !== true) && (!errorBlock || item.chips?.some(chip => chip.kind === 'partial_execution'))) detailBlocks.push({ kind: 'structured_rows', section: 'results', rows: [], notice: item.chips?.some(chip => chip.kind === 'partial_execution') ? words.partialOutput : item.target_refs?.some(ref => ref.kind === 'computer_frame' || ref.kind === 'tool_image') ? undefined : item.payload?.rows_provided === true ? words.noOutput : words.detailsUnavailable });
  if (detailLines.length > 0) detailBlocks.push({ kind: 'structured', lines: detailLines });
  const image = item.target_refs?.find(ref => ref.kind === 'tool_image' && (/^media:v1:[a-f0-9]{64}$/u.test(ref.resource_ref ?? '') || /^image:\/\/[a-f0-9]{64}\/(png|jpeg|webp)$/u.test(ref.resource_ref ?? '')));
  if (image?.resource_ref) detailBlocks.push({ kind: 'image', resource_ref: image.resource_ref, name: image.label || trimString(item.label) });
  let meta = trimString(item.description) !== titleText(title) && !repeatsItemError(item, trimString(item.description)) ? trimString(item.description) : '';
  if (computer) {
    const { frame } = computerActivityResource(item);
    meta = !active && item.status === 'success' ? outcome === 'empty_page' ? words.computerBlankPage : outcome === 'no_targets' ? words.computerNoTargets : '' : '';
    if (frame) detailBlocks.push({ kind: 'image', resource_ref: frame, name: '' });
    if (item.tool_name === 'computer_capture_screenshot' && !active && !frame && !errorBlock) {
      const index = detailBlocks.findIndex(block => block.kind === 'structured_rows' && block.section === 'results');
      const notice = { kind: 'structured_rows' as const, section: 'results' as const, rows, notice: words.screenshotUnavailable };
      if (index >= 0) detailBlocks[index] = notice;
      else detailBlocks.push(notice);
    }
  }
  if(computer&&!active){
    const facts: FlowerActivityDetailLine[]=[];
    if(item.chips?.some(chip=>chip.kind==='computer_read'&&chip.value==='completed'))facts.push({label:words.computerReadCompleted,value:words.computerReadScope});
    if(item.chips?.some(chip=>chip.kind==='computer_context'&&chip.value==='reset'))facts.push({label:words.computerContext,value:words.computerContextReset});
    const failed=item.chips?.find(chip=>chip.kind==='computer_failed_operation')?.value;
    if(failed!==undefined)facts.push({label:words.computerFailedOperation,value:failed});
    if(facts.length)detailBlocks.push({kind:'structured',lines:facts});
  }
  if (computer && !active) {
    const phase = item.chips?.find(chip => chip.kind === 'computer_failure_phase')?.value;
    const phaseCopy: Record<string, string> = {not_dispatched: words.computerNotDispatched, validation: words.computerInputRejected, prepared: words.computerPreparedOnly, partial_input: words.computerInputIncomplete, effect_confirmed: words.computerEffectConfirmed, unknown: words.effectUncertain};
    if (phase) meta = phaseCopy[phase] ?? meta;
  }
  const interruption = computerObservationInterruption(item);
  if (interruption) meta = {not_dispatched:words.computerNotDispatched,output:words.computerOutputLimitReached,budget:words.computerBudgetExhausted,read_failed:words.computerActionReadFailed,effect_confirmed:words.computerActionObservedUnavailable,prepared:words.computerPreparedOnly,partial_input:words.computerInputIncomplete,unavailable:words.computerObservationUnavailable}[interruption];
  if (uncertain) meta = words.effectUncertain;
  const missingPresenter = ['thread_query', 'content_read', 'thread_read', 'threads.aggregate', 'computer_list_targets',
    'tessiven_list_runtimes', 'tessiven_inspect_runtime', 'tessiven_manage_runtime', 'tessiven_inspect_resource', 'tessiven_manage_instance'].includes(item.tool_name ?? '');
  if (missingPresenter) {
    const secondaryInputs = new Set(['object', 'limit', 'group_by', 'roles', 'statuses', 'version', 'expected_version', 'before']);
    for (let index = detailBlocks.length - 1; index >= 0; index--) {
      const block = detailBlocks[index];
      if (block.kind !== 'structured_rows') continue;
      const visibleRows = block.section === 'inputs'
        ? block.rows.filter(row => !secondaryInputs.has(row.title) && row.title !== words.inputLimit && row.title !== words.inputOffset)
        : block.rows.filter(row => row.title !== 'total' || block.rows.length === 1);
      if (block.section === 'inputs' && !visibleRows.length) detailBlocks.splice(index, 1);
      else if (block.section === 'results' && !visibleRows.length && (errorBlock || detailLines.length)) detailBlocks.splice(index, 1);
      else detailBlocks[index] = { ...block, rows: visibleRows, preview: true, ...(computer ? { previewMeta: true } : {}),
        ...(!visibleRows.length ? { notice: active ? words.waitingResult : words.previewUnavailable } : {}),
      };
    }
    if (active && !detailBlocks.some(block => block.kind === 'structured_rows' && block.section === 'results')) {
      detailBlocks.push({ kind: 'structured_rows', section: 'results', rows: [], preview: true, notice: words.waitingResult });
    }
  }
  if (errorBlock) detailBlocks.push(errorBlock);
  if (computer) {
    // The returned page is the useful detail. Keep the literal script and its
    // existing copy/expand behavior available after the result.
    detailBlocks.sort((a, b) => Number(a.kind === 'structured_rows' && a.section === 'inputs') - Number(b.kind === 'structured_rows' && b.section === 'inputs'));
    if (errorBlock) { const index = detailBlocks.indexOf(errorBlock); detailBlocks.splice(index, 1); detailBlocks.push(errorBlock); }
  }
  return { label: titleText(title), title, meta, detailLines, detailBlocks, primaryAction: actionFromPayload({ target: item.target_refs?.find(target => target.path) }, 'Read', trimString(item.label)), ...(computer ? { suppressEmptyDisclosure: item.payload?.rows_provided === true } : {}) };
}

export function isSavedComputerScreenshot(item: FlowerActivityItem): boolean {
  return item.tool_name === 'computer_capture_screenshot' && Boolean(computerActivityResource(item).frame);
}

export function computerActivityResource(item: FlowerActivityItem) {
  const refs = item.target_refs ?? [];
  const capture = refs.find(ref => ref.kind === 'computer_frame' && /^computer:\/\/([a-zA-Z0-9_-]+)\/[a-f0-9]{64}$/u.test(ref.resource_ref ?? ''));
  const frame = capture?.resource_ref;
  const control = refs.find(ref => ref.kind === 'computer_control');
  const target = refs.find(ref => ref.kind === 'computer_target');
  const target_id = /^computer:\/\/([^/]+)\/[a-f0-9]{64}$/u.exec(frame ?? '')?.[1] || control?.resource_ref || target?.resource_ref;
  return { frame, target_id, target: target?.label || control?.label || capture?.label || '' };
}

const FLOWER_ACTIVITY_RENDERERS: Readonly<Record<FlowerActivityRenderer, FlowerActivityRendererHandler>> = {
  structured: (item, context) => presentationForStructured(item, context.copy),
  terminal: (item, context) => presentationForTerminal(item, context.copy),
  file: (item, context) => presentationForFile(item, context.copy?.tools ?? toolActivityEnUS),
  patch: (item) => presentationForPatch(item),
  web_search: (item, context) => presentationForWebSearch(item, context.copy),
  web_fetch: (item) => presentationForWebFetch(item),
  todos: (item) => presentationForTodos(item),
  question: (item) => presentationForQuestion(item),
  subagent: (item, context) => presentationForSubagents(item, context.copy),
  subagent_operation: (item, context) => presentationForSubagents(item, context.copy),
  computer: (item, context) => presentationForStructured(item, context.copy),
  browser: (item, context) => presentationForStructured(item, context.copy),
};

function presentationForGoal(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): FlowerActivityPresentation {
  const words = copy?.goal ?? DEFAULT_FLOWER_SURFACE_COPY.chat;
  const raw = item.payload?.goal ?? item.field_summary?.values?.['/payload/goal'];
  const goal = raw && typeof raw === 'object' ? raw as Record<string, unknown> : undefined;
  const text = typeof goal?.text === 'string' ? goal.text : '';
  const evidence = typeof goal?.evidence === 'string' ? goal.evidence : '';
  const error = errorDetailBlockForItem(item, item.payload);
  const active = item.status === 'pending' || item.status === 'running' || item.status === 'waiting';
  const reason = error?.kind === 'error' ? error.error.message : evidence;
  const detailBlocks: FlowerActivityDetailBlock[] = text || reason ? [{ kind: 'goal', text, evidence: reason }] : [];
  const present = (label: string, meta: string): FlowerActivityPresentation => ({
    label, title: { kind: 'plain', text: label }, meta, detailLines: [], detailBlocks, suppressEmptyDisclosure: true,
  });
  if (goalActivityKind(item) === 'set') {
    if (active) return present(words.goalEmpty, '');
    const statuses = copy?.statuses ?? DEFAULT_FLOWER_SURFACE_COPY.chat.toolStatuses;
    if (item.status !== 'success') return present(words.goalEmpty, reason || statuses[item.status]);
    if (typeof goal?.applied !== 'boolean') return present(words.goalEmpty, reason || statuses.unknown);
    return present(goal.applied ? words.goalSetByAgent : words.goalSetNotApplied, reason || text);
  }
  const label = item.status === 'error' || item.status === 'declined' ? words.goalReviewFailed
    : item.status === 'canceled' ? words.goalReviewCanceled
    : active ? words.goalReviewing
    : goal?.operation === 'review' && goal.outcome === 'continue' ? words.goalReviewIncomplete
    : goal?.operation === 'review' && goal.outcome === 'blocked' ? words.goalReviewBlocked
    : goal?.operation === 'review' && goal.outcome === 'completed' ? words.goalReviewChecked
    : goal?.operation === 'delete' && goal.applied === true && item.status === 'success' ? words.goalDeleted
    : words.goalReviewUnavailable;
  return present(label, active ? '' : reason);
}

export function presentFlowerActivityItem(item: FlowerActivityItem, copy?: FlowerActivityPresentationCopy): FlowerActivityPresentation {
  const name = historicalToolName(item.tool_name ?? "");
  if (name !== item.tool_name) item = { ...item, label: item.label === item.tool_name ? name : item.label, tool_name: name };
  if (item.tool_name === 'goal_manage') return presentationForGoal(item, copy);
  const renderer = rendererForItem(item);
  let result = FLOWER_ACTIVITY_RENDERERS[renderer](item, { copy });
  if (item.status === 'unknown') result = { ...result, meta: (copy?.statuses ?? DEFAULT_FLOWER_SURFACE_COPY.chat.toolStatuses).unknown };

  const words = copy?.tools ?? toolActivityEnUS;
  const sharedOperation = name === 'shared_terminal_create' ? words.sharedTerminalCreate
    : name === 'shared_terminal_observe_screen' ? words.sharedTerminalObserve
    : name === 'shared_terminal_send_input' ? words.sharedTerminalSend : '';
  if (sharedOperation) {
    const purpose = trimString(item.description) || trimString(item.label);
    const label = purpose && purpose !== name && purpose !== sharedOperation && !repeatsItemError(item, purpose)
      ? [sharedOperation, purpose].join(' · ') : sharedOperation;
    return { ...result, label, title: { kind: 'plain', text: label } };
  }
  if (result.title.kind === 'file') {
    const count = item.edit?.files ?? (renderer === 'patch' ? patchFileCount(item) : result.detailBlocks.find(block => block.kind === 'file_diff')?.files.length);
    const firstMutation = asRecord(asArray(item.payload?.mutations)[0]);
    const runningPatchName = renderer === 'patch' && item.status === 'running' && item.label !== item.tool_name ? trimString(item.label) : '';
    const firstName = item.edit?.display_name || payloadValue(item.field_summary?.values, '/payload/mutations/0/display_name') || payloadValue(firstMutation, 'display_name') || runningPatchName;
    const changeType = renderer === 'patch' && count === 1 ? payloadValue(item.field_summary?.values, '/payload/mutations/0/change_type') || payloadValue(firstMutation, 'change_type') : payloadValue(item.payload, 'change_type');
    const changeStats = item.edit && (item.edit.additions !== undefined || item.edit.deletions !== undefined) ? { additions: item.edit.additions ?? 0, deletions: item.edit.deletions ?? 0 } : result.changeStats;
    const edited = item.status === 'success' && changeType !== 'noop' && (changeStats?.additions || changeStats?.deletions || ['update', 'create', 'rename'].includes(changeType));
    const verb = item.tool_name === 'parent_file_copy' ? words.parentFileCopy
      : words[result.title.verb === 'Read' ? 'read' : result.title.verb === 'Delete' ? 'delete' : edited ? 'edited' : 'edit'];
    const target = firstName && item.edit?.line ? `${firstName}:${item.edit.line}` : firstName;
    const name = count && count > 1 ? target ? `${target} (+${count - 1})` : words.fileCount.replace('{count}', String(count)) : target || (result.title.display_name === 'files' ? words.files : result.title.display_name);
    return { ...result, changeStats, title: { ...result.title, display_name: name }, fileVerbLabel: verb, label: [verb, name].filter(Boolean).join(' ') };
  }
  if (renderer === 'todos' || renderer === 'question' || renderer === 'web_fetch' || item.tool_name === 'source_list') {
    const action = renderer === 'todos' ? words.todos : renderer === 'question' ? words.question : item.tool_name === 'source_list' ? words.sources : words.fetch;
    const label = result.title.kind === 'web_fetch' ? `${action} ${result.title.url}` : action;
    return { ...result, label, title: result.title.kind === 'web_fetch' ? result.title : { kind: 'plain', text: label } };
  }
  if (renderer === 'patch' && result.title.kind === 'plain') return { ...result, label: words.patch, title: { kind: 'plain', text: words.patch } };
  return result;
}
