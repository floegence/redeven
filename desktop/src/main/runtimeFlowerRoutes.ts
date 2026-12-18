import { TESSIVEN_RUNTIME_ROUTES } from './runtimeTessivenRoutes';
import { RUNTIME_FLOWER_COMPUTER_MEDIA_PATH, RUNTIME_FLOWER_THREAD_READ_PATH, RUNTIME_FLOWER_TOOL_IMAGE_PATH, type RuntimeFlowerRequest } from '../shared/runtimeFlowerIPC';
import { runtimeFlowerDeleteQuery } from './runtimeFlowerHTTP';

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

type RuntimeFlowerRoute = Readonly<{
  path: string | RegExp;
  methods: readonly RuntimeFlowerRequest['method'][];
  allowsQuery?: (parsed: URL) => boolean;
}>;

const runtimeFlowerNoQuery = (parsed: URL): boolean => parsed.search === '';
export const runtimeFlowerSideStreamPath = /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?!(?:deletion|start)\/)[\w-]+\/stream$/u;
const sidePageQuery = (parsed: URL): boolean => [...parsed.searchParams].every(([key, value]) => parsed.searchParams.getAll(key).length === 1
  && (key === 'limit' ? /^(?:[1-9]\d?|100)$/u.test(value) : key === 'cursor' && /^[a-zA-Z0-9_-]{1,256}$/u.test(value)));
const runtimeFlowerLimitQuery = (parsed: URL): boolean => parsed.search === '' || /^\?limit=\d{1,4}$/u.test(parsed.search);
const runtimeFlowerSubagentDetailQuery = (parsed: URL): boolean => parsed.search === ''
  || /^\?after_ordinal=\d+$/u.test(parsed.search)
  || /^\?limit=\d{1,4}$/u.test(parsed.search)
  || /^\?after_ordinal=\d+&limit=\d{1,4}$/u.test(parsed.search)
  || /^\?limit=\d{1,4}&after_ordinal=\d+$/u.test(parsed.search);
const runtimeFlowerTerminalReadQuery = (parsed: URL): boolean => {
	const values = parsed.searchParams.getAll('after_seq');
	return [...parsed.searchParams.keys()].every((key) => key === 'after_seq' || key === 'thread_id')
		&& (!parsed.searchParams.has('thread_id') || parsed.searchParams.getAll('thread_id').length === 1 && Boolean(parsed.searchParams.get('thread_id')?.trim()))
		&& values.length === 1
		&& /^\d{1,18}$/u.test(values[0] ?? '');
};
const runtimeFlowerAttachmentCapabilityQuery = (parsed: URL): boolean => {
  const values = parsed.searchParams.getAll('model_id');
  return [...parsed.searchParams.keys()].every((key) => key === 'model_id')
    && values.length === 1
    && values[0]!.trim().length > 0
    && values[0]!.length <= 512;
};
const runtimeFlowerIdentifierQuery = (key: string) => (parsed: URL): boolean => {
  const values = parsed.searchParams.getAll(key);
  return [...parsed.searchParams.keys()].length === 1 && values.length === 1
    && values[0]!.trim().length > 0 && values[0]!.length <= 512;
};
const computerCandidatesQuery = (parsed: URL): boolean => {
  if (!parsed.searchParams.has('browser_source')) return runtimeFlowerIdentifierQuery('thread_id')(parsed);
  const scope = parsed.searchParams.getAll('browser_source');
  if (scope.length !== 1 || scope[0] !== 'system') return false;
  const rest = new URL(parsed.href);
  rest.searchParams.delete('browser_source');
  return runtimeFlowerIdentifierQuery('thread_id')(rest);
};
const runtimeFlowerSkillBrowseQuery = (kind: 'dir' | 'file') => (parsed: URL): boolean => {
  return [...parsed.searchParams.keys()].length === 2
    && parsed.searchParams.getAll('skill_path').length === 1
    && Boolean(parsed.searchParams.get('skill_path'))
    && parsed.searchParams.getAll(kind).length === 1
    && [...parsed.searchParams.values()].every(value => value.length <= 8192);
};
export function isRuntimeFlowerReadinessPath(path: string): boolean {
  return path === '/_redeven_proxy/api/ai/readiness'
    || path === '/_redeven_proxy/api/ai/readiness/stop'
    || path === '/_redeven_proxy/api/ai/readiness/retry';
}

const RUNTIME_FLOWER_ROUTES: readonly RuntimeFlowerRoute[] = [
  { path: runtimeFlowerSideStreamPath, methods: ['GET'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side$/u, methods: ['GET'], allowsQuery: sidePageQuery },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/start$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/deletion$/u, methods: ['GET', 'POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?!(?:deletion|start)$)[\w-]+$/u, methods: ['GET'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?!(?:deletion|start)$)[\w-]+$/u, methods: ['DELETE'], allowsQuery: runtimeFlowerDeleteQuery },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?!(?:deletion|start)\/)[\w-]+\/(history|history-page|history-item|history-body|history-release|reading-page|reading-locate|reading-details|reading-controls|turn-error|read|turns|cancel|retry|resume)$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?!(?:deletion|start)\/)[\w-]+\/message-edit$/u, methods: ['GET', 'POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[\w-]+\/side\/(?!(?:deletion|start)\/)[\w-]+\/message-edit$/u, methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('revision_request_key') },
  ...TESSIVEN_RUNTIME_ROUTES,
  { path: '/_redeven_proxy/api/ai/agent-plugins', methods: ['GET', 'PUT', 'DELETE'] },
  { path: '/_redeven_proxy/api/ai/agent-plugins/prepare', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/agent-plugins/commit', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/agent-plugins/official/install', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/agent-plugins/check', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/agent-plugins/credentials', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/agent-plugins/sources', methods: ['POST', 'DELETE'] },
  { path: '/_redeven_proxy/api/ai/agent-plugins/operation', methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('id') },
  { path: '/_redeven_proxy/api/ai/agent-plugins/catalog', methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('id') },
  { path: '/_redeven_proxy/api/flower/source-icon', methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('origin') },
  { path: '/_redeven_proxy/api/ai/mcp', methods: ['GET', 'PUT', 'DELETE'] },
  { path: '/_redeven_proxy/api/ai/mcp/check', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/skills', methods: ['GET', 'POST', 'DELETE'] },
  { path: '/_redeven_proxy/api/ai/skills/sources', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/skills/reload', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/skills/toggles', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/skills/reinstall', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/skills/import/github', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/skills/import/github/validate', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/skills/browse/tree', methods: ['GET'], allowsQuery: runtimeFlowerSkillBrowseQuery('dir') },
  { path: '/_redeven_proxy/api/ai/skills/browse/file', methods: ['GET'], allowsQuery: runtimeFlowerSkillBrowseQuery('file') },
  { path: '/_redeven_proxy/api/settings', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/readiness', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/readiness/stop', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/readiness/retry', methods: ['POST'] },
  { path: '/_redeven_proxy/api/fs/directory_favorites', methods: ['GET', 'PUT', 'DELETE'] },
  { path: '/_redeven_proxy/api/fs/path_context', methods: ['GET'] },
  { path: '/_redeven_proxy/api/fs/list', methods: ['POST'] },
  { path: '/_redeven_proxy/api/fs/mkdir', methods: ['POST'] },
  { path: '/_redeven_proxy/api/fs/file', methods: ['GET'], allowsQuery: parsed => {
    const count = [...parsed.searchParams.keys()].length;
    const offset = parsed.searchParams.get('text_offset');
    const inline = parsed.searchParams.get('inline') === '1';
    return (count === 2 || (count === 3 && (inline || (offset !== null && /^(0|[1-9][0-9]*)$/.test(offset) && Number.isSafeInteger(Number(offset))))))
      && parsed.searchParams.getAll('path').length === 1
      && Boolean(parsed.searchParams.get('path'))
      && (parsed.searchParams.get('path')?.length ?? 0) <= 8192
      && parsed.searchParams.getAll('preview').length === 1
      && parsed.searchParams.get('preview') === '1';
  } },
  { path: '/_redeven_proxy/api/ai/conversation_preferences', methods: ['GET', 'PATCH'] },
  { path: '/_redeven_proxy/api/ai/global_rules', methods: ['GET', 'PUT'] },
  { path: '/_redeven_proxy/api/ai/sandbox_network', methods: ['GET', 'PUT', 'POST'] },
  { path: '/_redeven_proxy/api/ai/default_permission', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/computer_use', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/model_catalog_auto_update', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/browser/installation', methods: ['GET', 'PUT', 'POST'] },
  { path: '/_redeven_proxy/api/ai/computer/environment', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/computer/desktop/verify', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/managed/browser', methods: ['GET', 'PUT', 'POST'] },
  { path: '/_redeven_proxy/api/ai/computer/candidates', methods: ['GET'], allowsQuery: computerCandidatesQuery },
  { path: '/_redeven_proxy/api/ai/computer/candidates', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/reveal', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/select', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/targets', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/computer/tabs', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/disconnect', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/target', methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('thread_id') },
  { path: '/_redeven_proxy/api/ai/computer/target', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/computer/access', methods: ['GET', 'PUT'], allowsQuery: runtimeFlowerIdentifierQuery('thread_id') },
  { path: '/_redeven_proxy/api/ai/computer/managed/profiles', methods: ['GET', 'POST'] },
  { path: '/_redeven_proxy/api/ai/computer/managed/tabs', methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('profile_id') },
  { path: '/_redeven_proxy/api/ai/computer/extension/open', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/extension/setup', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/extension/status', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/computer/extension/tabs', methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('profile_id') },
  { path: '/_redeven_proxy/api/ai/computer/connect', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/view', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/computer/input', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/computer/private-frame', methods: ['GET'], allowsQuery: (parsed) => {
    const keys = ['observer_id', 'viewer_revision', 'thread_id', 'interaction_id', 'frame_id'];
    return [...parsed.searchParams.keys()].length === keys.length && keys.every(key => parsed.searchParams.getAll(key).length === 1 && Boolean(parsed.searchParams.get(key)))
      && /^\d+$/u.test(parsed.searchParams.get('viewer_revision')!) && /^\d+$/u.test(parsed.searchParams.get('frame_id')!);
  } },
  { path: RUNTIME_FLOWER_COMPUTER_MEDIA_PATH, methods: ['GET'] },
  { path: RUNTIME_FLOWER_TOOL_IMAGE_PATH, methods: ['GET'], allowsQuery: parsed => !parsed.search || runtimeFlowerIdentifierQuery('item_id')(parsed) },
  { path: /^\/_redeven_proxy\/api\/ai\/auth\/chatgpt\/(start|status|cancel|sign-out|remove|acknowledge|retry)$/u, methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/provider_bundle', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/model-profile', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/current_model', methods: ['PUT'] },
  { path: '/_redeven_proxy/api/ai/auth/chatgpt/accounts', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/models', methods: ['GET'], allowsQuery: parsed => parsed.search === '' || parsed.search === '?mode=baseline' },
  { path: '/_redeven_proxy/api/ai/model_catalog', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/storage-generation', methods: ['GET'] },
  { path: '/_redeven_proxy/api/ai/turns', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/thread-goal', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/attachments/capabilities', methods: ['GET'], allowsQuery: runtimeFlowerAttachmentCapabilityQuery },
  { path: '/_redeven_proxy/api/ai/upload-staging-scopes', methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/upload-staging-scopes\/[^/]+$/u, methods: ['PATCH', 'DELETE'] },
  { path: '/_redeven_proxy/api/ai/uploads', methods: ['POST'] },
  { path: '/_redeven_proxy/api/ai/threads', methods: ['GET', 'POST'], allowsQuery: runtimeFlowerLimitQuery },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/task-files$/u, methods: ['GET', 'DELETE'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/task-files$/u, methods: ['GET'], allowsQuery: parsed => parsed.search === '' || (parsed.searchParams.size === 1 && parsed.searchParams.getAll('cursor').length === 1 && Boolean(parsed.searchParams.get('cursor')) && parsed.search.length < 8192) },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/task-materials$/u, methods: ['GET'], allowsQuery: parsed => parsed.search === '' || (parsed.searchParams.size === 1 && parsed.searchParams.getAll('cursor').length === 1 && Boolean(parsed.searchParams.get('cursor')) && parsed.search.length < 8192) },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/task-file-content$/u, methods: ['GET'], allowsQuery: parsed => parsed.searchParams.size === 3 && ['path','kind','offset'].every(key=>parsed.searchParams.getAll(key).length===1) && Boolean(parsed.searchParams.get('path')) && parsed.search.length < 16384 && ['working','delivered'].includes(parsed.searchParams.get('kind')!) && /^\d{1,16}$/u.test(parsed.searchParams.get('offset')!) },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+$/u, methods: ['GET', 'PATCH'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+$/u, methods: ['DELETE'], allowsQuery: runtimeFlowerDeleteQuery },
  { path: RUNTIME_FLOWER_THREAD_READ_PATH, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/history-release$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/message-edit$/u, methods: ['GET', 'POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/message-edit$/u, methods: ['GET'], allowsQuery: runtimeFlowerIdentifierQuery('revision_request_key') },
  { path: '/_redeven_proxy/api/ai/flower/stream', methods: ['GET'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/subagents\/[^/]+\/detail$/u, methods: ['GET', 'POST'], allowsQuery: runtimeFlowerSubagentDetailQuery },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/subagents\/[^/]+\/input$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/read$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/turns$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/context\/compact$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/fork$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/input_response$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/approvals$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/pin-position$/u, methods: ['PATCH'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/workspace-access$/u, methods: ['GET', 'PATCH'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/reference-open-target$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/tool-preview$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/queue\/order$/u, methods: ['PATCH'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/queue\/[^/]+$/u, methods: ['DELETE', 'PATCH'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/queue\/[^/]+\/promote$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/retry$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/confirm-finish$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/resume$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/cancel$/u, methods: ['POST'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/commands$/u, methods: ['GET'] },
  { path: /^\/_redeven_proxy\/api\/ai\/threads\/[^/]+\/commands\/[^/]+\/[^/]+$/u, methods: ['DELETE'] },
  { path: /^\/_redeven_proxy\/api\/ai\/runs\/[^/]+\/terminal\/[^/]+\/read$/u, methods: ['GET'], allowsQuery: runtimeFlowerTerminalReadQuery },
  { path: /^\/_redeven_proxy\/api\/ai\/uploads\/[^/]+$/u, methods: ['GET', 'DELETE'] },
  { path: /^\/_redeven_proxy\/api\/ai\/uploads\/upl_[A-Za-z0-9_-]+$/u, methods: ['GET'], allowsQuery: parsed => {
    const scopeKey = parsed.searchParams.has('turn_id') ? 'turn_id' : 'queue_id';
    const parent = parsed.searchParams.getAll('side_parent_id');
    return (!parent.length || (parent.length === 1 && scopeKey === 'turn_id' && /^[\w-]+$/u.test(parent[0]!)))
      && [...parsed.searchParams.keys()].length === 3 + parent.length
      && ['thread_id', scopeKey, 'preview'].every(key => parsed.searchParams.getAll(key).length === 1)
      && ['thread_id', scopeKey].every(key => Boolean(parsed.searchParams.get(key)?.trim()) && !/[\r\n\0]/u.test(parsed.searchParams.get(key)!))
      && parsed.searchParams.get('preview') === '1';
  } },
  { path: /^\/_redeven_proxy\/api\/ai\/uploads\/[^/]+\/long_text$/u, methods: ['GET'] },
];

function runtimeFlowerRouteMatches(route: RuntimeFlowerRoute, parsed: URL): boolean {
  const pathMatches = typeof route.path === 'string' ? parsed.pathname === route.path : route.path.test(parsed.pathname);
  return pathMatches && (route.allowsQuery ?? runtimeFlowerNoQuery)(parsed);
}

function runtimeFlowerAllowedRoute(parsed: URL): RuntimeFlowerRoute | null {
  return RUNTIME_FLOWER_ROUTES.find((route) => runtimeFlowerRouteMatches(route, parsed)) ?? null;
}

export function runtimeFlowerPath(rawPath: unknown): string {
  const raw = compact(rawPath);
  if (!raw.startsWith('/')) {
    throw new Error('Redi runtime request path must be absolute.');
  }
  const parsed = new URL(raw, 'http://runtime-flower.local');
  if (parsed.origin !== 'http://runtime-flower.local' || parsed.hash || !runtimeFlowerAllowedRoute(parsed)) {
    throw new Error('Redi runtime request path is not allowed.');
  }
  return `${parsed.pathname}${parsed.search}`;
}

export function runtimeFlowerMethodAllowed(path: string, method: RuntimeFlowerRequest['method']): boolean {
  const parsed = new URL(path, 'http://runtime-flower.local');
  const route = runtimeFlowerAllowedRoute(parsed);
  return !!route && route.methods.includes(method);
}

export function runtimeFlowerMethod(rawMethod: unknown): RuntimeFlowerRequest['method'] {
  const method = compact(rawMethod).toUpperCase();
  switch (method) {
    case 'GET':
    case 'POST':
    case 'PUT':
    case 'PATCH':
    case 'DELETE':
      return method;
    default:
      throw new Error('Redi runtime request method is not allowed.');
  }
}
