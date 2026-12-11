import { fetchSessionJSON } from '../services/sessionHTTP';
export type AppDraft = Readonly<{
  id: string;
  title: string;
  icon_url?: string;
  version?: string;
  build_status?: string;
  work_status?: 'preparing' | 'queued' | 'running' | 'waiting_user' | 'waiting_approval' | 'success' | 'failed' | 'canceled' | 'idle' | 'deleting' | 'deleted' | 'unavailable';
  revision: number;
  lifecycle: 'preparing' | 'active' | 'deleting' | 'deleted';
  launch_pending?: boolean;
  installed_app_instance_id?: string;
  install_request_id?: string;
  install_artifact_id?: string;
  install_inspection_id?: string;
  workspace_id?: string;
  thread_id?: string;
  cleanup_stage?: string;
  created_at: number;
  updated_at: number;
}>;
export const appCreationAPI = '/_redeven_proxy/api/app-creation';
export const listAppDrafts = (signal?: AbortSignal) =>
  fetchSessionJSON<readonly AppDraft[]>(`${appCreationAPI}/drafts`, { method: 'GET', ...(signal ? { signal } : {}) });
export const getAppDraft = (id: string) =>
  fetchSessionJSON<AppDraft>(`${appCreationAPI}/drafts/${encodeURIComponent(id)}`, { method: 'GET' });
export const appDraftForThread = (id: string) =>
  fetchSessionJSON<AppDraft>(`${appCreationAPI}/threads/${encodeURIComponent(id)}`, { method: 'GET' });
export const createAppDraft = (requestID: string) =>
  fetchSessionJSON<AppDraft>(`${appCreationAPI}/drafts`, {
    method: 'POST',
    body: JSON.stringify({ request_id: requestID }),
  });
export const deleteAppDraft = (draft: AppDraft) =>
  fetchSessionJSON<AppDraft>(`${appCreationAPI}/drafts/${encodeURIComponent(draft.id)}/delete`, {
    method: 'POST',
    body: JSON.stringify({ revision: draft.revision }),
  });
export const renameAppDraft = (draft: AppDraft, title: string) =>
  fetchSessionJSON<AppDraft>(`${appCreationAPI}/drafts/${encodeURIComponent(draft.id)}/rename`, {
    method: 'POST',
    body: JSON.stringify({ revision: draft.revision, title }),
  });
export const resumeAppDraft = (id: string) =>
  fetchSessionJSON<AppDraft>(`${appCreationAPI}/drafts/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    body: '{}',
  });
