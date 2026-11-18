import { PluginPlatformClient, type FetchLike } from '@floegence/redevplugin-ui';
import { fetchAuthenticatedReDevPlugin, redevPluginAPIPath } from './pluginPlatform';
import type { ExternalPluginInspection, ReDevPluginRecord } from './pluginTypes';
import type { PluginAuthorSettingsTarget } from './pluginSettingsTarget';
export type AuthorCapabilityInspection = Readonly<{
  scope: 'author_preview';
  state: 'unavailable' | 'not_applied' | 'observed';
  platform_version: string;
  code?: string;
  settings_target?: PluginAuthorSettingsTarget;
  preview?: {
    workspace_id: string; artifact_id: string; generation: number;
    latest_rejection?: { method: string; reason: string; business_error_code?: string; occurred_at: string };
    diagnostics_state?: 'available' | 'unavailable';
    capabilities?: {
      plugin_instance_id: string; plugin_version: string; package_sha256: string; observed_at: string;
      bindings: readonly {
        binding_id: string;
        contract: { contract_id: string; contract_version: string };
        contract_available: boolean; adapter_registered: boolean; official_view: boolean;
        methods: readonly {
          method: string; declared: boolean; confirmation_required: boolean;
          required_permissions: readonly string[]; missing_permissions: readonly string[]; blockers: readonly string[];
        }[];
      }[];
    };
  };
}>;
export type AuthorArtifact = Readonly<{
  artifact_id: string;
  plugin_id: string;
  version: string;
  source_sha256: string;
  package_sha256: string;
  created_at: string;
  stages: readonly { name: string; status: string; detail?: string }[];
}>;
export type AuthorSnapshot = Readonly<{
  artifacts: readonly AuthorArtifact[];
  build?: {
    status: string;
    error?: string;
    stages: readonly { name: string; status: string }[];
    commands: readonly { arguments: readonly string[]; output: string; truncated: boolean }[];
  };
  preview: { artifact_id?: string; plugin_instance_id?: string; generation: number };
  plugins: readonly ReDevPluginRecord[];
}>;
export type AuthorInstallOperation = Readonly<{
  request_id: string;
  mutation_outcome: string;
  execution: {
    execution_id: string;
    plugin_instance_id: string;
    status: string;
    failure_code?: string;
    error?: { code?: string; message?: string };
  };
}>;
export const authorWorkspacePath = (id: string) => `${redevPluginAPIPath}/author/workspaces/${encodeURIComponent(id)}`;
async function request<T>(id: string, action: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetchAuthenticatedReDevPlugin(`${authorWorkspacePath(id)}/${action}`, {
    method: data === undefined ? 'GET' : 'POST',
    ...(signal ? { signal } : {}),
    ...(data === undefined ? {} : { body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } }),
  });
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(
      new Error(
        result.message ?? result.error?.message ?? result.error ?? `Plugin author request failed (${response.status})`,
      ),
      {
        status: response.status,
        code: result.code ?? result.error?.code,
        mutationOutcome: result.error?.mutation_outcome ?? result.mutation_outcome,
      },
    );
  return result.data ?? result;
}
export function createAuthorPlatformClient(id: string): PluginPlatformClient {
  const fetch: FetchLike = (path, init) => {
    const url = new URL(path, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith(`${redevPluginAPIPath}/`))
      throw new TypeError('Invalid preview platform route');
    return fetchAuthenticatedReDevPlugin(`${authorWorkspacePath(id)}/platform${url.pathname}${url.search}`, init);
  };
  return new PluginPlatformClient({ fetch });
}
const loadCatalog = async (id: string) => (await createAuthorPlatformClient(id).catalog()).plugins;
// IMPORTANT: Settings discovery only reads identity; never resume, apply, or create a preview.
export const authorPreviewIdentity = (id: string, signal?: AbortSignal) =>
  request<Pick<AuthorSnapshot, 'preview'>>(id, 'status', undefined, signal);
export const inspectAuthorCapabilities = (id: string, signal?: AbortSignal) =>
  request<AuthorCapabilityInspection>(id, 'capabilities', undefined, signal);
export const authorStatus = async (id: string): Promise<AuthorSnapshot> => {
  const state = await request<Omit<AuthorSnapshot, 'plugins'>>(id, 'status');
  return { ...state, plugins: state.preview.plugin_instance_id ? await loadCatalog(id) : [] };
};
export const checkAuthorArtifact = (id: string, artifactID: string) =>
  request<ExternalPluginInspection>(id, 'check', { artifact_id: artifactID });
export const applyAuthorArtifact = async (id: string, artifactID: string): Promise<AuthorSnapshot> => ({
  ...(await request<Omit<AuthorSnapshot, 'plugins'>>(id, 'apply', { artifact_id: artifactID })),
  plugins: await loadCatalog(id),
});
export const inspectAuthorArtifact = (id: string, artifactID: string) =>
  request<ExternalPluginInspection>(id, 'inspect', { artifact_id: artifactID });
export const installAuthorArtifact = (
  id: string,
  artifactID: string,
  inspectionID: string,
  requestID: string,
  revision: number,
  approvedPermissions: readonly string[] = [],
) =>
  request<AuthorInstallOperation>(id, 'install', {
    artifact_id: artifactID,
    inspection_id: inspectionID,
    request_id: requestID,
    ...(approvedPermissions.length ? { approved_permissions: approvedPermissions } : {}),
    revision,
  });
export const queryAuthorInstall = (id: string, requestID: string) =>
  request<AuthorInstallOperation>(id, 'installation', { request_id: requestID });
