/** Runtime Cloud wire contract: authorization and route are independent facts. */
export type CloudRouteSelection = Readonly<{kind: 'direct' | 'gateway'; attachment_id?: string}>;
export type RuntimeCloudStatus = Readonly<{
  association_revision: number; enabled: boolean;
  approval_state: 'approved' | 'pending' | 'revoked' | 'identity_required' | 'action_required';
  reason_code?: string; connection_state: string; route: CloudRouteSelection;
  route_revision: number; next_attempt_at_unix_ms?: number;
}>;
export type CloudRouteOperation = Readonly<{
  operation_id: string; expected_route_revision: number; association_revision: number;
  selection: CloudRouteSelection; state: 'awaiting_confirmation' | 'committed' | 'cancelled';
  expires_at_unix_ms: number; committed_route_revision?: number; reason_code?: string;
}>;
export type FlowerAccessMode = 'off' | 'read' | 'collaborate';
export type FlowerWorkspaceAccess = Readonly<{
  mode: FlowerAccessMode; plugins: boolean; version: string; can_grant: boolean; cloud_origin: string;
  binding: Readonly<{public_id: string; generation: number; runtime_public_id: string; env_public_id: string; cloud_id: string; namespace_public_id: string; owner_kind: 'user' | 'namespace'; owner_public_id: string}>;
}>;
export type RuntimeCloudOperation =
  | Readonly<{operation: 'get_workspace_access'}>
  | Readonly<{operation: 'set_workspace_access'; expected_version: string; mode: FlowerAccessMode; plugins: boolean}>
  | Readonly<{operation: 'preflight'; operation_id: string; expected_route_revision: number; selection: CloudRouteSelection}>
  | Readonly<{operation: 'commit' | 'query' | 'cancel'; operation_id: string}>
  | Readonly<{operation: 'retry'; expected_association_revision: number}>;
const record = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const accessMode = (mode: unknown): mode is FlowerAccessMode => mode === 'off' || mode === 'read' || mode === 'collaborate';
const accessVersion = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
export function normalizeFlowerWorkspaceAccess(value: unknown): FlowerWorkspaceAccess | null {
  const data = record(value), binding = record(data?.binding);
  if (!data || !binding || Object.keys(data).some(key => !['binding','mode','plugins','version','can_grant','cloud_origin'].includes(key))
    || Object.keys(binding).some(key => !['public_id','generation','runtime_public_id','env_public_id','cloud_id','namespace_public_id','owner_kind','owner_public_id'].includes(key))
    || !accessMode(data.mode) || !accessVersion(data.version) || typeof data.can_grant !== 'boolean' || typeof data.plugins !== 'boolean'
    || typeof data.cloud_origin !== 'string' || !positive(binding.generation)
    || !['public_id','runtime_public_id','env_public_id','cloud_id','namespace_public_id','owner_public_id'].every(key => {
      const id = binding[key]; return typeof id === 'string' && id.length > 0 && id.length <= 128 && id === id.trim();
    }) || !(binding.owner_kind === 'user' || binding.owner_kind === 'namespace' && binding.owner_public_id === binding.namespace_public_id)) return null;
  try { const url = new URL(data.cloud_origin); if (url.protocol !== 'https:' || url.origin !== data.cloud_origin) return null; } catch { return null; }
  return data as FlowerWorkspaceAccess;
}
export function normalizeCloudRouteSelection(value: unknown): CloudRouteSelection | null {
  const v = record(value);
  if (!v || Object.keys(v).some(key => !['kind','attachment_id'].includes(key))) return null;
  if (v.kind === 'direct' && v.attachment_id === undefined) return {kind: 'direct'};
  if (v.kind === 'gateway' && typeof v.attachment_id === 'string' && v.attachment_id.length > 0 && v.attachment_id.length <= 128) return {kind: 'gateway', attachment_id: v.attachment_id};
  return null;
}
export function normalizeRuntimeCloudStatus(value: unknown): RuntimeCloudStatus | undefined {
  const v = record(value), route = normalizeCloudRouteSelection(v?.route);
  if (!v || !route || !positive(v.association_revision) || !positive(v.route_revision) || typeof v.enabled !== 'boolean'
    || !['approved','pending','revoked','identity_required','action_required'].includes(String(v.approval_state))
    || typeof v.connection_state !== 'string' || v.connection_state.length > 64
    || v.reason_code !== undefined && (typeof v.reason_code !== 'string' || v.reason_code.length > 128)
    || v.next_attempt_at_unix_ms !== undefined && !positive(v.next_attempt_at_unix_ms)) return undefined;
  return {...v, route} as RuntimeCloudStatus;
}
export function normalizeCloudRouteOperation(value: unknown): CloudRouteOperation | null {
  const v = record(value), selection = normalizeCloudRouteSelection(v?.selection);
  if (!v || !selection || !/^[A-Za-z0-9_-]{43}$/u.test(String(v.operation_id)) || !(Number.isSafeInteger(v.association_revision) && Number(v.association_revision)>=0)
    || !(Number.isSafeInteger(v.expected_route_revision) && Number(v.expected_route_revision)>=0) || !positive(v.expires_at_unix_ms)
    || !['awaiting_confirmation','committed','cancelled'].includes(String(v.state))
    || v.state === 'committed' && (!positive(v.committed_route_revision) || v.committed_route_revision !== Number(v.expected_route_revision)+1)) return null;
  return {...v, selection} as CloudRouteOperation;
}
export function normalizeRuntimeCloudOperation(value: unknown): RuntimeCloudOperation | null {
  const v = record(value);
  if (!v) return null;
  if (v.operation === 'get_workspace_access' && Object.keys(v).length === 1) return {operation: v.operation};
  if (v.operation === 'set_workspace_access' && accessVersion(v.expected_version) && accessMode(v.mode) && typeof v.plugins === 'boolean' && Object.keys(v).length === 4) return {operation: v.operation, expected_version: v.expected_version, mode: v.mode, plugins: v.plugins};
  if (v.operation === 'retry' && positive(v.expected_association_revision) && Object.keys(v).every(key => ['operation','expected_association_revision'].includes(key))) return v as RuntimeCloudOperation;
  if (!/^[A-Za-z0-9_-]{43}$/u.test(String(v.operation_id))) return null;
  if (['commit','query','cancel'].includes(String(v.operation)) && Object.keys(v).every(key => ['operation','operation_id'].includes(key))) return v as RuntimeCloudOperation;
  const selection = normalizeCloudRouteSelection(v.selection);
  if (v.operation === 'preflight' && Number.isSafeInteger(v.expected_route_revision) && Number(v.expected_route_revision)>=0 && selection && Object.keys(v).every(key => ['operation','operation_id','expected_route_revision','selection'].includes(key))) return {...v, selection} as RuntimeCloudOperation;
  return null;
}
