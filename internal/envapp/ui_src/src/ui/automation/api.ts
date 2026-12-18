import { parseAutomationJSON } from "./exactJSON";
import { fetchSessionJSON } from '../services/sessionHTTP';
export type FlowNode = {
  model?: string; reasoning_level?: string; attachment_ids?: string[];
  origin?: string;
  groups?: string[];
  assigned_item?: { id: string; label?: string };
  iteration?: number;
  id: string;
  title: string;
  kind:
    | 'task'
    | 'trigger'
    | 'loop'
    | 'wait'
    | 'agent'
    | 'parallel'
    | 'tool'
    | 'condition'
    | 'join'
    | 'render'
    | 'deliver';
  depends_on?: string[] | null;
  steps?: FlowNode[];
  branches?: Record<string, "true" | "false">;
  references?: FlowReference[];
  trigger?: { input?: unknown; mode: "manual" | "schedule" | "event" | "call" | "completion"; cadence?: Schedule["cadence"]; overlap: "allow" | "queue" | "skip"; capacity: number; queue_limit: number; max_runs?: number; stop_at?: string; continue_on_failure?: boolean };
  loop?: { max_iterations: number; until?: FlowNode["condition"] };
  wait?: { mode: "duration" | "event" | "approval"; seconds?: number; event?: string };
  instruction?: string;
  tool?: string;
  parameters?: unknown;
  items?: { id: string; label: string; data: unknown }[];
  items_from?: string;
  concurrency?: number;
  condition?: { node_id: string; field: string; equals: unknown };
  template?: string;
  join_policy?: 'all' | 'partial';
  minimum_success?: number;
  require_review?: boolean;
  output_schema?: unknown;
};
export type FlowReference = { id: string; kind: "text" | "file" | "directory" | "url"; label: string; value: string; mode: "fixed" | "latest" };
export type Definition = {
  attachments?: FlowReference[]; reasoning_level?: string;
  format?: number;
  references?: FlowReference[];
  input_schema?: unknown;
  title: string;
  goal: string;
  model: string;
  working_directory?: string; // Historical definitions only.
  nodes: FlowNode[];
  max_concurrent: number;
  timeout_seconds: number;
  allow_partial: boolean;
};
export type Workflow = {
  activity?: RunSummary;
  active_runs?: number;
  trigger_states?: Record<string, { title?: string; enabled: boolean; version: number; revision: number; mode: string; next_at?: string; queued: number; unresolved: number; capacity: number; cadence: Schedule["cadence"] }>;
  archived?: boolean;
  plugin?: { work_id: string; request_id: string };
  id: string;
  revision: number;
  published_version: number;
  published_revision?: number;
  definition: Definition;
  created_at: string;
  updated_at: string;
};
export type Contribution = {
  origin?: {node_id: string; path: string; item_id?: string; iteration?: number}[]; body_bytes?: number;
  id: string;
  kind: string;
  node_id?: string;
  attempt_id?: string;
  text: string;
  data?: unknown;
  basis: number;
  revision: number;
  invalidated?: boolean;
  created_at: string;
};
export type Attempt = {
  effects?: {turn_id:string;run_id:string;call_id:string}[];
  fixed_invocation?: {turn_id:string;run_id:string;call_id:string};
  stale?: boolean; result_bytes?: number; wake_at?: string;
  started_at?: string;
  finished_at?: string;
  invalidated?: boolean;
  id: string;
  node_id: string;
  item?: { id: string; label: string };
  number: number;
  thread_id?: string;
  state: string;
  error?: string;
  result?: unknown;
  context_revision: number;
};
export type Artifact = {
  invalidated?: boolean;
  id: string;
  node_id: string;
  media_type: string;
  content: string;
  digest: string;
  context_revision: number;
};
export type RetryRequest = { id: string; revision: number; instruction: string };
export type Run = {
  source?: string;
  error?: string; deadline_at?: string; export_state?: string; export_directory?: string;
  queue?: { ahead: number; capacity: number };
  actions?: { terminal: boolean; stop: boolean; contribute: boolean; retry: boolean; approve?: string[]; reason?: string; steps?: string[] };
  cancel_requested?: boolean;
  retries?: RetryRequest[];
  workspace_ready?: boolean;
  directory?: string;
  previous_directory?: string;
  execution?: FlowNode[];
  id: string;
  workflow_id: string;
  definition_version: number;
  definition: Definition;
  status: string;
  revision: number;
  context_revision: number;
  scheduled_at: string;
  attempts: Attempt[];
  contributions: Contribution[];
  artifacts: Artifact[];
};
export type Schedule = {
  trigger_id?: string;
  version?: number;
  id: string;
  revision: number;
  enabled: boolean;
  cadence: {
    kind: string;
    interval_ms?: number;
    weekday?: number;
    timezone?: string;
    hour?: number;
    minute?: number;
  };
  overlap: string;
  missed: string;
  queue_limit: number;
  next_at?: string;
};
export const base = '/_redeven_proxy/api/automation';
export const request = <T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  projectID?: string,
): Promise<T> =>
  fetchSessionJSON<T>(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...(projectID ? { headers: { 'X-Redeven-Project-ID': projectID } } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal ? { signal } : {}),
  }, parseAutomationJSON);
// Root nodes from retained definitions may omit dependencies or serialize them as null.
export const dependencies = (node: FlowNode | undefined): string[] => node?.depends_on ?? [];

export function layoutNodes(nodes: FlowNode[]) {
  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (node: FlowNode): number => {
    if (depths.has(node.id)) return depths.get(node.id)!;
    if (visiting.has(node.id)) return 0;
    visiting.add(node.id);
    const result = Math.max(
      0,
      ...dependencies(node).map((id) => {
        const parent = nodes.find((n) => n.id === id);
        return parent ? depth(parent) + 1 : 0;
      }),
    );
    visiting.delete(node.id);
    depths.set(node.id, result);
    return result;
  };
  const counts = new Map<number, number>();
  return nodes.map((node) => {
    const column = depth(node),
      row = counts.get(column) ?? 0;
    counts.set(column, row + 1);
    return { node, x: 48 + column * 272, y: 56 + row * 144 };
  });
}
export function descendants(nodes: FlowNode[], id: string): Set<string> {
  const out = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes)
      if (!out.has(node.id) && dependencies(node).some((d) => out.has(d))) {
        out.add(node.id);
        changed = true;
      }
  }
  return out;
}
export function latestAttempts(run: Run, nodeID: string): Attempt[] {
  const out = new Map<string, Attempt>();
  for (const a of run.attempts)
    if (a.node_id === nodeID && !a.invalidated) out.set(a.item?.id ?? '', a);
  return [...out.values()];
}
export function reportDocument(content: string): string {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">${content}`;
}

export type RunSummary = Pick<
  Run,
  'id' | 'status' | 'definition_version' | 'revision' | 'scheduled_at' | 'source'
> & {usage?: import('./runUsage').HistoryUsage};

export type GlobalRunSummary = RunSummary & { workflow_id: string; workflow_title: string };

export type RunHistory = { items: RunSummary[]; next_cursor?: string };

export function referenceFromText(raw: string): FlowReference | undefined {
  const value = raw.trim();
  if (!value || value.length > 65536) return undefined;
  let url: URL | undefined;
  try { const parsed = new URL(value); if (["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password) url = parsed; } catch { /* Plain text is a supported reference. */ }
  return { id: crypto.randomUUID(), kind: url ? "url" : "text", label: url?.hostname ?? value.split("\n")[0].slice(0, 60), value, mode: "fixed" };
}
