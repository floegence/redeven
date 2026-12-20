// @vitest-environment jsdom

import { createDownloadManager } from '../downloads/createDownloadManager';
import { createRuntimeDownloadSource } from '../downloads/runtimeDownloadSource';
import { buildAskFlowerContextAction } from '../contextActions/askFlower';

import { bindTestSessionHTTP } from '../../test/sessionHTTPFixture';

import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';

import { modelDirectoryWireFixture } from '../../test/modelDirectoryWireFixture';
import type { AgentSettingsResponse } from '../pages/settings/types';
import { createEnvLocalFlowerSurfaceAdapter, mapEnvFlowerSettings } from './envLocalFlowerSurfaceAdapter';
import { flowerLiveWireFixture } from '../../../../../flower_ui/src/test/flowerLiveWireFixture';
import type {
  FlowerAttachmentStagingScope,
  FlowerApprovalCommandResult,
  FlowerPermissionType,
  FlowerSurfaceAdapter,
} from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { getLocalRuntime } from '../services/controlplaneApi';
import { clearLocalAccessResumeToken, writeLocalAccessResumeToken } from '../services/localAccessAuth';

vi.mock('../services/controlplaneApi', () => ({
  getLocalRuntime: vi.fn(async () => null),
}));

const fetchMock = vi.fn();
let fixtureSettings: AgentSettingsResponse;
let fixturePreferences: import('../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerConversationPreferences;
const preferenceRequests: Array<{ method: string; body?: Record<string, unknown> }> = [];

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  if (String(input) !== '/_redeven_proxy/api/ai/conversation_preferences') return fetchMock(input, init);
  const method = init?.method ?? 'GET';
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
  preferenceRequests.push({ method, body });
  if (method === 'PATCH') {
    expect(body?.expected_revision).toBe(fixturePreferences.revision);
    const { expected_revision: _revision, reasoning, ...fields } = body!;
    const choice = reasoning as { model_id: string; selection: import('../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerReasoningSelection } | undefined;
    fixturePreferences = { ...fixturePreferences, ...fields, revision: fixturePreferences.revision + 1,
      reasoning_by_model: { ...fixturePreferences.reasoning_by_model, ...(choice ? { [choice.model_id]: choice.selection } : {}) } };
  }
  return jsonResponse(fixturePreferences);
}) as typeof fetch;

beforeEach(() => {
	fetchMock.mockReset();
  fixturePreferences = { revision: 0, reasoning_by_model: {} };
  preferenceRequests.length = 0;
  vi.mocked(getLocalRuntime).mockResolvedValue(null);
  fixtureSettings = {} as AgentSettingsResponse;
	clearLocalAccessResumeToken();
});

function jsonResponse(data: unknown): Response {
  const value = data as Record<string, unknown> | null;
  if (value && ('ai' in value || 'ai_runtime' in value)) fixtureSettings = value as AgentSettingsResponse;
  if (value && ('models' in value || 'current_model' in value) && !('directory' in value)) data = modelDirectoryWireFixture(fixtureSettings, value);
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(data),
  } as Response;
}

it('guards composed file navigation and retains live mutation authority', async () => {
  const lifetime = new AbortController();
  const loadMessageFile = vi.fn(async () => new Blob(['report']));
  const openMessageFile = vi.fn(async () => {});
  let canMutate = true;
  const adapter = createEnvLocalFlowerSurfaceAdapter({
    envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never,
    signal: lifetime.signal, get canMutate() { return canMutate; },
    fileNavigation: () => ({ loadMessageFile, openMessageFile }),
  });
  const load = adapter.loadMessageFile!, open = adapter.openMessageFile!;
  canMutate = false;
  expect(adapter.canMutate).toBe(false);
  expect(adapter.forkThread).toBeUndefined();
  await expect(adapter.retryThread('thread')).rejects.toMatchObject({ name: 'NotAllowedError' });
  const input = { path: '/run/report.txt', signal: new AbortController().signal };
  expect(await (await load(input)).text()).toBe('report');
  await open({ path: input.path, action: 'preview' });
  lifetime.abort();
  await expect(load(input)).rejects.toMatchObject({ name: 'AbortError' });
  await expect(open({ path: input.path, action: 'preview' })).rejects.toMatchObject({ name: 'AbortError' });
  expect(loadMessageFile).toHaveBeenCalledOnce();
  expect(openMessageFile).toHaveBeenCalledOnce();
  expect(fetchMock).not.toHaveBeenCalled();
});

function errorResponse(code: string, data: unknown, status = 500): Response {
  return {
    ok: false,
    status,
    text: async () => JSON.stringify({
      ok: false,
      error: 'Thread delete failed.',
      error_code: code,
      data,
    }),
  } as Response;
}

const DESKTOP_MODEL_ID = `desktop:model_${'a'.repeat(64)}`;

it.each(['loadTaskFiles', 'loadTaskMaterials'] as const)('cancels %s discovery through authenticated fetch', async method => {
  fetchMock.mockImplementation((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
    init!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  const controller = new AbortController();
  const pending = adapter[method]!('thread/one', 'page/two', controller.signal);
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenCalledWith('/_redeven_proxy/api/ai/threads/thread%2Fone/' + (method === 'loadTaskFiles' ? 'task-files' : 'task-materials') + '?cursor=page%2Ftwo',
    expect.objectContaining({ method: 'GET', signal: controller.signal }));
  controller.abort(); await rejected;
});

it('round-trips Responses continuation through Env App settings and provider bundles', async () => {
  let settings = { ai: { current_model_id: 'openai/gpt-5-mini', providers: [
    { id: 'openai', type: 'openai', responses_continuation: true, models: [{ model_name: 'gpt-5-mini' }] },
  ] } } as AgentSettingsResponse;
  let bundle: { model_profile: NonNullable<AgentSettingsResponse['ai']> } | undefined;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/_redeven_proxy/api/settings') return jsonResponse(settings);
    if (url === '/_redeven_proxy/api/ai/provider_bundle' && init?.method === 'PUT') {
      bundle = JSON.parse(String(init.body));
      settings = { ...settings, ai: bundle!.model_profile };
      return jsonResponse({ settings });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  const snapshot = await adapter.loadSettings();
  expect(snapshot.model_profile!.providers[0].responses_continuation).toBe(true);
  const saved = await adapter.saveModelProfile({ model_profile: snapshot.model_profile! });
  expect(fetchMock.mock.calls.filter(([url]) => url === '/_redeven_proxy/api/settings')).toHaveLength(1);
  expect(bundle!.model_profile.providers![0].responses_continuation).toBe(true);
  expect(saved.model_profile!.providers[0].responses_continuation).toBe(true);
});

it('round-trips DeepSeek Fetch through Env App settings and provider bundles', async () => {
  let settings = { ai: { current_model_id: 'deepseek/deepseek-flash', providers: [
    { id: 'deepseek', type: 'deepseek', web_fetch: {source:'deepseek'}, web_search:{enabled:false,source:'native'}, models: [{ model_name: 'deepseek-flash' }] },
  ] } } as AgentSettingsResponse;
  let bundle: { model_profile: NonNullable<AgentSettingsResponse['ai']> } | undefined;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/_redeven_proxy/api/settings') return jsonResponse(settings);
    if (url === '/_redeven_proxy/api/ai/provider_bundle' && init?.method === 'PUT') {
      bundle = JSON.parse(String(init.body));
      settings = { ...settings, ai: bundle!.model_profile };
      return jsonResponse({ settings });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  const snapshot = await adapter.loadSettings();
  expect(snapshot.model_profile!.providers[0].web_fetch).toEqual({source:'deepseek'});
  const saved = await adapter.saveModelProfile({ model_profile: snapshot.model_profile! });
  expect(bundle!.model_profile.providers![0].web_fetch).toEqual({source:'deepseek'});
  expect(saved.model_profile!.providers[0].web_fetch).toEqual({source:'deepseek'});
});

it.each([
  ['env_local', 'env:local-environment'],
  ['env_remote', 'env:env_remote'],
])('submits conversation references with the admission identity for %s', async (envPublicID, runtimeID) => {
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID, envLabel: 'Environment', rpc: { ai: {} } as never });
  const decision = await adapter.resolveHandler();
  expect(adapter.runtime.runtime_id).toBe(runtimeID);
  expect(decision.selected_handler?.handler_id).toBe(runtimeID);
  expect(decision.runtime_presence?.runtime_id).toBe(runtimeID);
  const snapshot = { runtime_id: adapter.runtime.runtime_id, thread_id: 'thread_source', title: 'Review 中文',
    status: 'idle', working_dir: '/workspace', created_at_ms: 1, updated_at_ms: 2, captured_at_ms: 3 };
  const action = { schema_version: 2 as const, action_id: 'assistant.ask.flower' as const, provider: 'flower' as const,
    target: { target_id: 'current', locality: 'auto' as const }, source: { surface: 'flower_composer' as const },
    context: [{ kind: 'thread_reference' as const, thread: snapshot }], presentation: { label: 'Conversation', priority: 100 } };
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    // Match the runtime authority used by the real admission boundary, rather
    // than deriving the expected identity from the adapter under test.
    expect(body.input.context_action.context[0].thread.runtime_id).toBe(runtimeID);
    expect(body.input.context_action).toEqual(action);
    return jsonResponse({ client_request_id: body.client_request_id ?? body.create.client_request_id,
      thread_id: 'thread_target' });
  });
  for (const [index, prompt] of ['', 'What did this conversation investigate?'].entries()) {
    await expect(adapter.launchTurn({ client_request_id: `reference_${index}`, prompt, model_id: 'default/agent',
      ...(index ? { thread_id: 'thread_target' } : {}), context_action: action })).resolves.toMatchObject({ thread_id: 'thread_target' });
  }
  expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
    '/_redeven_proxy/api/ai/turns', '/_redeven_proxy/api/ai/threads/thread_target/turns',
  ]);
});

async function loadSettingsWithDirectory(adapter: FlowerSurfaceAdapter) {
  await adapter.loadSettings();
  await adapter.loadModelDirectory!();
  return adapter.loadSettings();
}

it('uses backend model defaults from settings independently of a failed directory request', async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url !== '/_redeven_proxy/api/settings') throw new Error('Model directory is offline.');
    return jsonResponse({ ai: { current_model_id: 'default/agent', providers: [{ id: 'default', type: 'openai_compatible', models: [{ model_name: 'agent' }] }] },
      ai_models: { current_model: 'default/agent', directory: {
        provider_defaults: { openai: [{ model_name: 'reviewed', context_window: 128000 }] },
        models: [{ id: 'default/agent', source: 'runtime_config', provider_id: 'default', model_name: 'agent', state: 'ready' }],
        sources: [{ id: 'default', kind: 'runtime_config', state: 'ready' }],
      } },
    });
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as any });
  const snapshot = await adapter.loadSettings();
  expect(snapshot.model_directory?.models[0].state).toBe('ready');
  expect(snapshot.defaults.auto_update_model_catalog).toBe(false);
  expect((await adapter.loadModelDirectory!(true)).models[0].state).toBe('ready');
});

it('loads authorized platform models without exposing editable provider credentials', async () => {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/_redeven_proxy/api/settings') return jsonResponse({ ai: null, ai_runtime: { platform_available: true } });
    if (url === '/_redeven_proxy/api/ai/models?mode=baseline' || url === '/_redeven_proxy/api/ai/current_model') return jsonResponse({
      current_model: 'platform/available', models: [{ id: 'platform/available', label: 'Redeven AI / Available', input_modalities: ['text', 'image'], context_window: 64000, max_output_tokens: 2048 }],
    });
    throw new Error(`Unexpected request: ${init?.method} ${url}`);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as any });
  const snapshot = await loadSettingsWithDirectory(adapter);
  expect(snapshot.model_profile).toBeNull();
  expect(snapshot.provider_secrets).toEqual([]);
  expect(snapshot.platform_model_source).toMatchObject({ current_model_id: 'platform/available', models: [{ id: 'platform/available', input_modalities: ['text', 'image'] }] });
  await adapter.persistDefaultModel?.('platform/available');
  expect(preferenceRequests).toContainEqual({ method: 'PATCH', body: { model_id: 'platform/available', expected_revision: 0 } });
  expect(fetchMock.mock.calls.some(([url]) => url === '/_redeven_proxy/api/ai/current_model')).toBe(false);
});

it('keeps ChatGPT account authentication unavailable in a remote Desktop session', async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/_redeven_proxy/api/settings') return jsonResponse({
      ai: {
        providers: [{
          id: 'openai', type: 'openai', auth_method: 'chatgpt', account_id: 'saved-account',
          models: [{ model_name: 'gpt-6.1-sol' }],
        }],
      },
      auth_capabilities: { openai_chatgpt: { available: true, binding_id: 'stale-local-binding' } },
      chatgpt_accounts: { openai: { account_id: 'saved-account', email: 'person@example.com', state: 'ready' } },
    });
    throw new Error(`Unexpected request: ${url}`);
  });

  const adapter = createEnvLocalFlowerSurfaceAdapter({
    envPublicID: 'remote-env',
    envLabel: 'Remote Environment',
    rpc: { ai: {} } as any,
    desktopSessionTargetRoute: 'remote_desktop',
  });

  const snapshot = await adapter.loadSettings();
  expect(snapshot.auth_capabilities?.openai_chatgpt).toMatchObject({
    available: false,
    reason: 'local_host_required',
  });
  expect(snapshot.chatgpt_accounts).toBeUndefined();
  expect(snapshot.auth_capabilities?.openai_chatgpt.binding_id).toBeUndefined();
  expect(adapter.chatGPTAuth).toBeUndefined();
  expect(adapter.loadChatGPTAccounts).toBeUndefined();
  expect(snapshot.model_profile?.providers[0]).toMatchObject({ auth_method: 'chatgpt' });
});

it('keeps platform synchronization failures silent and refreshes the current snapshot', async () => {
  let recovered = false;
  let modelReads = 0;
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/_redeven_proxy/api/settings') return jsonResponse({ ai: null, ai_runtime: { platform_available: true } });
    if (url.startsWith('/_redeven_proxy/api/ai/models')) {
      modelReads++;
      return jsonResponse({ current_model: 'platform/selected', models: recovered ? [{ id: 'platform/selected', name: 'Selected', source: 'platform', available: true }] : [], runtime: recovered ? {} : { platform_error: 'Redeven AI unavailable' } });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as any });
  expect((await adapter.loadSettings()).platform_model_source?.error).toBeUndefined();
  recovered = true;
  expect((await adapter.loadSettings()).platform_model_source?.error).toBeUndefined();
  await adapter.loadModelDirectory?.();
  const previousReads = modelReads;
  await adapter.loadModelDirectory?.(true);
  const snapshot = await loadSettingsWithDirectory(adapter);
  expect(snapshot.platform_model_source?.error).toBeUndefined();
  expect(snapshot.platform_model_source?.models).toHaveLength(1);
  expect(modelReads).toBe(previousReads + 1);
});

it.each([false, true])('preserves an unavailable selection with replacement platform models: %s', async (hasReplacement) => {
  const models = hasReplacement ? [{ id: 'platform/replacement', label: 'Replacement', input_modalities: ['text'] }] : [];
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/_redeven_proxy/api/settings') return jsonResponse({ ai: null, ai_runtime: { platform_available: true } });
    if (url === '/_redeven_proxy/api/ai/models?mode=baseline') return jsonResponse({ current_model: 'platform/selected', models, runtime: { platform_error: 'Redeven AI unavailable' } });
    throw new Error(`Unexpected request: ${url}`);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as any });
  const snapshot = await loadSettingsWithDirectory(adapter);
  expect(snapshot.platform_model_source).toMatchObject({ current_model_id: 'platform/selected', models });
});

function stagingScope(targetID: string): FlowerAttachmentStagingScope {
  return {
    staging_scope_id: `staging_${targetID}`,
    target_id: targetID,
    capability: `secret_${targetID}`,
    expires_at_unix_ms: 10_000,
  };
}

function readStatus(_status = 'idle') {
  return {
    is_unread: false,
    snapshot: { activity_revision: 2 },
    read_state: { last_seen_activity_revision: 2 },
  };
}

function liveBootstrap(threadID: string, status = 'canceled') {
  const runID = `run:${threadID}`;
  const thread = {
    thread_id: threadID,
    title: 'Stopped thread',
    title_status: 'ready', title_generation: 1,
    model_id: 'default/gpt-4.1',
    status,
    run_status: status,
    ...(status === 'running' ? { active_run_id: runID } : {}),
    ...(status === 'running' ? {
      run_progress: { phase: 'preparing' as const, run_id: runID, turn_id: `turn:${threadID}` },
    } : {}),
    permission_type: 'approval_required' as FlowerPermissionType,
    created_at_unix_ms: 1,
    updated_at_unix_ms: 2,
    last_message_at_unix_ms: 2,
    read_status: readStatus(status),
  };
  return {
    thread,
    current: {
      thread_id: threadID,
      view_version: 3,
      activity: status === 'running' ? 'active' : 'idle',
      ...(status === 'running' ? { run_id: runID } : {}),
      ...(status === 'running' ? { turn_id: `turn:${threadID}` } : {}),
      ...(status === 'running' ? { run_progress: { phase: 'preparing' as const } } : {}),
      ...(status === 'canceled' ? { last_outcome: 'cancelled' } : {}),
      items: [],
      queue: [],
      interactions: [],
    },
  };
}

function typedCommandResponse(
  clientRequestID: string,
  threadID: string,
  turnID: string,
  text = '',
) {
  return {
    client_request_id: clientRequestID,
    thread_id: threadID,
    current: {
      thread_id: threadID,
      view_version: 1,
      activity: 'active',
      run_id: `run:${turnID}`,
      turn_id: turnID,
      run_progress: { phase: 'preparing' as const },
      items: [{
        id: `user:${clientRequestID}`,
        turn_id: turnID,
        kind: 'user',
        text,
      }],
      queue: [],
      interactions: [],
    },
  };
}

describe('Env local Redi surface adapter', () => {
  it('forwards message-file preview and reveal through the runtime adapter', async () => {
    const openMessageFile = vi.fn(async () => undefined);
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_media', envLabel: 'Media', rpc: { ai: {} } as any, openMessageFile });
    await adapter.openMessageFile!({ path: '/workspace/image.png', action: 'preview' });
    await adapter.openMessageFile!({ path: '/workspace/image.png', action: 'reveal' });
    expect(openMessageFile.mock.calls).toEqual([
      [{ path: '/workspace/image.png', action: 'preview' }],
      [{ path: '/workspace/image.png', action: 'reveal' }],
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('distinguishes inline requests, authorized text pages and terminal HTTP failures', async () => {
    const load = createEnvLocalFlowerSurfaceAdapter({envPublicID:'env_media',envLabel:'Files',rpc:{ai:{}} as any}).loadMessageFile!;
    const signal = new AbortController().signal;
    fetchMock.mockResolvedValueOnce(Response.json({ok:false,error_code:'html_preview_deferred',data:{size:3 << 20}},{status:413}));
    await expect(load({path:'/a.html',signal,inline:true})).rejects.toMatchObject({code:'html_preview_deferred',data:{size:3 << 20}});
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining('&preview=1&inline=1'),expect.objectContaining({signal}));
    fetchMock.mockResolvedValueOnce(Response.json({ok:false,error_code:'text_preview_paged'},{status:413}))
      .mockResolvedValueOnce(Response.json({ok:true,data:{offset:0,size:3 << 20,text:'first page'}}));
    const page = await load({path:'/file.log',signal});
    expect(page.textPage).toEqual({offset:0,size:3 << 20});
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining('&preview=1&text_offset=0'),expect.objectContaining({signal}));
    fetchMock.mockResolvedValueOnce(new Response(null,{status:403}));
    await expect(load({path:'/file.log',signal,offset:2 << 20})).rejects.toMatchObject({status:403});
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('loads media through authenticated preview reads and preserves cancellation', async () => {
    const blob = new Blob(['preview'], { type: 'text/plain' });
    fetchMock.mockResolvedValueOnce({ ok: true, blob: async () => blob });
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_media', envLabel: 'Media', rpc: { ai: {} } as any });
    const controller = new AbortController();
    expect(await adapter.loadMessageFile!({ path: '/workspace/report #1.html', signal: controller.signal })).toBe(blob);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Freport+%231.html&preview=1', expect.objectContaining({ method: 'GET', signal: controller.signal }));
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' });
    fetchMock.mockResolvedValueOnce({ ok: true, blob: async () => svg });
    expect(await adapter.loadMessageFile!({ path: '/workspace/map.svg', signal: controller.signal })).toBe(svg);
    expect(fetchMock).toHaveBeenLastCalledWith('/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Fmap.svg&preview=1', expect.objectContaining({ signal: controller.signal }));
    for (const [response, code] of [
      [Response.json({ ok: false, error_code: 'svg_preview_too_large' }, { status: 413 }), 'svg_preview_too_large'],
      [Response.json({ ok: false, error_code: 'svg_preview_unsupported' }, { status: 415 }), 'svg_preview_unsupported'],
      [Response.json({ ok: false, error_code: 'html_preview_too_large' }, { status: 413 }), 'html_preview_too_large'],
      [new Response('Request too large', { status: 413 }), 'HTTP_ERROR'],
      [new Response('Permission denied', { status: 403 }), 'HTTP_ERROR'],
    ] as const) {
      fetchMock.mockResolvedValueOnce(response);
      await expect(adapter.loadMessageFile!({ path: '/workspace/report.html', signal: controller.signal })).rejects.toMatchObject({ status: response.status, code });
    }
  });

  it('loads persisted message attachments with the local access resume credential', async () => {
    const blob = new Blob(['attachment'], { type: 'text/plain' });
    vi.mocked(getLocalRuntime).mockResolvedValue({} as never);
    writeLocalAccessResumeToken('resume_attachment_123');
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, blob: async () => blob });
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_media', envLabel: 'Media', rpc: { ai: {} } as any });
    const controller = new AbortController();

    expect(await adapter.loadMessageAttachment!({
      url: '/_redeven_proxy/api/ai/uploads/upl_text?thread_id=thread_text&turn_id=turn_text&preview=1',
      signal: controller.signal,
    })).toBe(blob);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('preview=1');
    expect(init.signal).toBe(controller.signal);
    expect(new Headers(init.headers).get('X-Redeven-Access-Resume')).toBe('resume_attachment_123');
  });

  it.each(['https://external.example/_redeven_proxy/api/ai/uploads/upl_text', '/_redeven_proxy/api/settings'])('rejects attachment URLs outside the runtime upload route: %s', async (url) => {
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_media', envLabel: 'Media', rpc: { ai: {} } as any });
    await expect(adapter.loadMessageAttachment!({ url, signal: new AbortController().signal })).rejects.toThrow('Invalid');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves canonical queue identities in attachment previews', async () => {
    const blob = new Blob(['queued text'], { type: 'text/plain' });
    fetchMock.mockResolvedValueOnce({ ok: true, blob: async () => blob });
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_media', envLabel: 'Media', rpc: { ai: {} } as any });
    const url = '/_redeven_proxy/api/ai/uploads/upl_text?thread_id=thread_1&queue_id=queue%3Arequest-second';
    expect(await adapter.loadMessageAttachment!({ url, signal: new AbortController().signal })).toBe(blob);
    expect(fetchMock.mock.calls[0][0]).toBe(`${url}&preview=1`);
  });

  it('sends a relative pin move and maps only revisioned pin metadata', async () => {
    const pin = { thread_id: 'thread/source', pinned_at_unix_ms: 10, pin_rank: 3, settings_revision: 20 };
    fetchMock.mockResolvedValueOnce(jsonResponse({ pins: [pin] }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_a', envLabel: 'Demo Env', rpc: { ai: {} } as any });
    const input = { anchor_thread_id: 'thread/anchor', placement: 'before' as const };
    expect(await adapter.movePinnedThread!('thread/source', input)).toEqual([{ thread_id: pin.thread_id, pinned_at_ms: 10, pin_rank: 3, settings_revision: 20 }]);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/_redeven_proxy/api/ai/threads/thread%2Fsource/pin-position', expect.objectContaining({ method: 'PATCH', body: JSON.stringify(input) }));
  });
  it('creates one directory through the write RPC and preserves rejection without retry', async () => {
    const mkdir = vi.fn(async () => ({ success: true }));
    const identity = {};
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_create', envLabel: 'Create', rpc: { fs: { mkdir } } as any, workspaceClientIdentity: () => identity });
    await adapter.createWorkingDirectory!('/Volumes/team/new project');
    expect(mkdir).toHaveBeenCalledExactlyOnceWith({ path: '/Volumes/team/new project', createParents: false });
    mkdir.mockRejectedValueOnce({ code: 409, message: 'path already exists' });
    await expect(adapter.createWorkingDirectory!('/Volumes/team/new project')).rejects.toMatchObject({ code: 409 });
    expect(mkdir).toHaveBeenCalledTimes(2);
    const readonly = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_create', envLabel: 'Create', canMutate: false, rpc: { fs: { mkdir } } as any, workspaceClientIdentity: () => identity });
    await expect(readonly.createWorkingDirectory!('/Volumes/team/denied')).rejects.toMatchObject({ code: 403 });
    expect(mkdir).toHaveBeenCalledTimes(2);
  });

  it('passes declared roots and external absolute directory requests through unchanged', async () => {
    const context = { homePathAbs: '/Users/alice', agentHomePathAbs: '/Users/alice', defaultRootId: 'project', roots: [
      { id: 'project', label: 'Project', pathAbs: '/Volumes/team', kind: 'custom', permissions: { read: true, write: false } },
    ] };
    const entries = [{ name: 'project', path: '/Volumes/team/project', isDirectory: true }];
    const fs = { getPathContext: vi.fn(async () => context), list: vi.fn(async () => ({ entries })) };
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_external', envLabel: 'External', rpc: { fs } as any });
    expect(await adapter.getWorkingDirectoryPathContext!()).toEqual(context);
    expect(await adapter.listWorkingDirectoryEntries!({ path: '/Volumes/team', showHidden: true })).toEqual(entries);
    expect(fs.list).toHaveBeenCalledExactlyOnceWith({ path: '/Volumes/team', showHidden: true });
  });

	it('deletes a canonical queued turn through the queue route without a hidden read', async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse({ ok: true }))
			.mockResolvedValueOnce(jsonResponse(liveBootstrap('thread/delete', 'running')));
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});

		await adapter.deleteQueuedTurn?.('thread/delete', 'queue/middle');

		expect(fetchMock).toHaveBeenNthCalledWith(1,
			'/_redeven_proxy/api/ai/threads/thread%2Fdelete/queue/queue%2Fmiddle',
			expect.objectContaining({ method: 'DELETE' }),
		);
    expect(fetchMock).toHaveBeenCalledTimes(1);
	});

  it('prepares resources before conditionally taking a queued message back', async () => {
    const draft = { prompt: 'Original input', references: [], attachments: [] };
    const current = { thread_id: 'thread/draft', view_version: 3, activity: 'active', queue: [] };
    fetchMock.mockResolvedValueOnce(jsonResponse(draft)).mockResolvedValueOnce(jsonResponse(current));
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_a', envLabel: 'Demo Env', rpc: { ai: {} } as any });
    const fingerprint = 'a'.repeat(64);
    const scope = { staging_scope_id: 'draft-scope', target_id: 'thread/draft', capability: 'draft-secret', expires_at_unix_ms: Date.now() + 60_000 };
    await expect(adapter.prepareQueuedTurnDraft!('thread/draft', 'queue/first', { expected_input_fingerprint: fingerprint, staging_scope: scope })).resolves.toEqual(draft);
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/_redeven_proxy/api/ai/threads/thread%2Fdraft/queue/queue%2Ffirst/prepare-edit', expect.objectContaining({ method: 'POST', body: JSON.stringify({ expected_input_fingerprint: fingerprint, staging_scope_id: scope.staging_scope_id }) }));
    expect(fetchMock.mock.calls[0]![1]!.body).not.toContain('draft-secret');
    await expect(adapter.takeBackQueuedTurn!('thread/draft', 'queue/first', fingerprint)).resolves.toEqual(current);
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/_redeven_proxy/api/ai/threads/thread%2Fdraft/queue/queue%2Ffirst/take-back', expect.objectContaining({ method: 'POST', body: JSON.stringify({ expected_input_fingerprint: fingerprint }) }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
	it('sends one canonical queued turn now through the send-now route without a hidden read', async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse({ ok: true }))
			.mockResolvedValueOnce(jsonResponse(liveBootstrap('thread/send-now', 'running')));
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});

		await adapter.sendQueuedTurnNow?.('thread/send-now', 'queue/first');

		expect(fetchMock).toHaveBeenNthCalledWith(1,
			'/_redeven_proxy/api/ai/threads/thread%2Fsend-now/queue/queue%2Ffirst/send-now',
			expect.objectContaining({ method: 'POST' }),
		);
    expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not retain the legacy live polling transport', () => {
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});

		expect('listThreadLiveEvents' in adapter).toBe(false);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('cancels the fetch-SSE reader immediately when the caller aborts', async () => {
		let cancelled = false;
		fetchMock.mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
			init?.signal?.addEventListener('abort', () => {
				cancelled = true;
				reject(new DOMException('aborted', 'AbortError'));
			}, { once: true });
		}));
		const controller = new AbortController();
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a', envLabel: 'Demo Env', rpc: { ai: {} } as any,
		});
		const iterator = adapter.connectLiveStream!({
			signal: controller.signal,
		})[Symbol.asyncIterator]();
		const pending = iterator.next();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		controller.abort();
		await expect(pending).rejects.toThrow();
		expect(cancelled).toBe(true);
	});

	it('consumes one cancellable workspace fetch-SSE stream without replay cursors', async () => {
		fetchMock.mockResolvedValue(new Response(
			`data: ${flowerLiveWireFixture({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [] })[0]!.data}\n\n`,
			{ status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
		));
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});
		const controller = new AbortController();
		const frames = [];
		for await (const frame of adapter.connectLiveStream!({
			signal: controller.signal,
		})) frames.push(frame);

		expect(frames).toEqual([expect.objectContaining({ kind: 'ready', summaries: [] })]);
		const url = String(fetchMock.mock.calls[0]?.[0]);
		expect(url).toBe('/_redeven_proxy/api/ai/flower/stream');
		expect(url).not.toContain('thread_id=');
		expect(url).not.toContain('thread_after_seq=');
		expect(url).not.toContain('summary_after_seq=');
		expect(url).not.toContain('thread_generation=');
		expect(url).not.toContain('summary_generation=');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

  it('surfaces an explicit stream synchronization failure through the Env App SSE reader', async () => {
    fetchMock.mockResolvedValue(new Response('event: error\ndata: {"code":"flower_live_sync_error"}\n\n', {
      status: 200, headers: { 'Content-Type': 'text/event-stream' },
    }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as any });
    const iterator = adapter.connectLiveStream!({ signal: new AbortController().signal })[Symbol.asyncIterator]();
    await expect(iterator.next()).rejects.toMatchObject({ code: 'flower_live_sync_error' });
  });

	it('creates and releases attachment staging scopes without exposing the capability', async () => {
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/_redeven_proxy/api/ai/upload-staging-scopes' && init?.method === 'POST') {
				return {
					ok: true,
					status: 200,
					headers: new Headers({ 'Upload-Staging-Capability': 'secret-from-response-header' }),
					text: async () => JSON.stringify({
						data: {
							staging_scope_id: 'staging_thread-staged',
							target_id: 'thread-staged',
							expires_at_unix_ms: 123_456,
						},
					}),
				} as Response;
			}
			if (url === '/_redeven_proxy/api/ai/upload-staging-scopes/staging_thread-staged' && init?.method === 'DELETE') {
				return {
					ok: true,
					status: 204,
					headers: new Headers(),
					text: async () => '',
				} as Response;
			}
			throw new Error(`unexpected fetch: ${url}`);
		});
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});

		const scope = await adapter.createAttachmentStagingScope?.('thread-staged');
		expect(scope).toEqual({
			staging_scope_id: 'staging_thread-staged',
			target_id: 'thread-staged',
			capability: 'secret-from-response-header',
			expires_at_unix_ms: 123_456,
		});
		await adapter.releaseAttachmentStagingScope?.(scope!);

		const createBody = String(fetchMock.mock.calls[0]?.[1]?.body);
		expect(JSON.parse(createBody)).toEqual({ target_id: 'thread-staged' });
		expect(createBody).not.toContain('secret-from-response-header');
		const releaseURL = String(fetchMock.mock.calls[1]?.[0]);
		const releaseInit = fetchMock.mock.calls[1]?.[1];
		expect(releaseURL).toBe('/_redeven_proxy/api/ai/upload-staging-scopes/staging_thread-staged');
		expect(releaseURL).not.toContain('secret-from-response-header');
		expect(releaseInit?.body).toBeUndefined();
		const releaseHeaders = new Headers(releaseInit?.headers);
		expect(releaseHeaders.get('Upload-Staging-Capability')).toBe('secret-from-response-header');
		expect(releaseHeaders.get('Upload-Staging-Scope-ID')).toBeNull();
	});

	it('rejects attachment staging responses that target another thread', async () => {
		fetchMock.mockResolvedValue({
			ok: true,
			status: 200,
			headers: new Headers({ 'Upload-Staging-Capability': 'secret-from-response-header' }),
			text: async () => JSON.stringify({
			data: {
					staging_scope_id: 'staging_wrong',
					target_id: 'thread-other',
					expires_at_unix_ms: 123_456,
				},
			}),
		} as Response);
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});

		await expect(adapter.createAttachmentStagingScope?.('thread-requested')).rejects.toThrow('invalid');
	});

	it.each(['text/plain', 'application/octet-stream'])('opens staged %s previews through an authenticated object URL without exposing credentials', async (mediaType) => {
		const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
		const previousCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
		const previousRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
		const open = vi.fn();
		const createObjectURL = vi.fn(() => 'blob:flower-preview');
		const revokeObjectURL = vi.fn();
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			value: {
				location: { href: 'http://127.0.0.1:23998/_redeven_proxy/env/' },
				open,
				setTimeout: vi.fn(),
			},
		});
		Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
		Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
		writeLocalAccessResumeToken('resume_preview_123');
		try {
			fetchMock.mockResolvedValue({
				ok: true,
				status: 200,
				headers: new Headers({ 'content-type': mediaType }),
				blob: async () => new Blob(['notes'], { type: mediaType }),
			} as Response);
			const adapter = createEnvLocalFlowerSurfaceAdapter({
				envPublicID: 'env_a',
				envLabel: 'Demo Env',
				rpc: { ai: {} } as any,
			});
			await adapter.previewStagedAttachment?.({
				attachment_id: 'upl_preview_1',
				name: 'notes.txt',
				mime_type: mediaType,
				size_bytes: 5,
				digest_sha256: 'a'.repeat(64),
				locator: 'attachment://v1/upl_preview_1/notes.txt',
				source: 'file',
				capability_revision: 'capability_1',
			}, stagingScope('thread_preview'));
			expect(fetchMock).toHaveBeenCalledWith(
				'/_redeven_proxy/api/ai/uploads/upl_preview_1',
				expect.objectContaining({ method: 'GET' }),
			);
			const previewHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
			expect(previewHeaders.get('Upload-Staging-Scope-ID')).toBe('staging_thread_preview');
			expect(previewHeaders.get('Upload-Staging-Capability')).toBe('secret_thread_preview');
			expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain('secret_thread_preview');
			expect(open).toHaveBeenCalledWith('blob:flower-preview', '_blank', 'noopener,noreferrer');
			expect(createObjectURL).toHaveBeenCalledOnce();
		} finally {
			clearLocalAccessResumeToken();
			if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
			else Reflect.deleteProperty(globalThis, 'window');
			if (previousCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', previousCreateObjectURL);
			else Reflect.deleteProperty(URL, 'createObjectURL');
			if (previousRevokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', previousRevokeObjectURL);
			else Reflect.deleteProperty(URL, 'revokeObjectURL');
		}
	});

  it.each([
    ['not_configured', {
      binding_state: 'bound', connected: true, configured: false, available: false, model_count: 0, missing_key_provider_ids: [],
    }],
    ['missing_keys', {
      binding_state: 'bound', connected: true, configured: true, available: false, model_count: 0, missing_key_provider_ids: ['openai'],
    }],
    ['empty', {
      binding_state: 'bound', connected: true, configured: true, available: false, model_count: 0, missing_key_provider_ids: [],
    }],
    ['connecting', {
      binding_state: 'connecting', connected: false, available: false, model_count: 0,
    }],
    ['unbound', {
      binding_state: 'unbound', connected: false, available: false, model_count: 0,
    }],
    ['expired', {
      binding_state: 'expired', connected: false, available: false, model_count: 0,
    }],
    ['error', {
      binding_state: 'error', connected: false, available: false, model_count: 0, last_error: 'Desktop source disconnected',
    }],
  ] as const)('maps Desktop source state %s without contradictory readiness fields', async (expectedState, source) => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: { permission_type: 'approval_required' },
          ai_runtime: { desktop_model_source: source },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({ models: [] });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    const sourceStatus = (await loadSettingsWithDirectory(adapter)).model_source;

    expect(sourceStatus).toMatchObject({
      kind: 'desktop_model_source',
      state: expectedState,
      label: 'Desktop',
    });
    expect(sourceStatus).not.toHaveProperty('ready');
    expect(sourceStatus).not.toHaveProperty('model_count');
    if (expectedState === 'not_configured') {
      expect(fetchMock.mock.calls.some(([url]) => url === '/_redeven_proxy/api/ai/models?mode=baseline')).toBe(true);
    }
  });

  it('maps a missing Runtime Desktop capability to unsupported', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      ai: { permission_type: 'approval_required' },
      ai_runtime: {},
    }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    expect((await adapter.loadSettings()).model_source).toBeUndefined();
  });

  it('rejects a Desktop catalog entry from an unexpected source', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: { permission_type: 'approval_required' },
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'bound', connected: true, available: true, model_count: 3,
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({
          current_model: DESKTOP_MODEL_ID,
          models: [
            { id: DESKTOP_MODEL_ID, label: 'Desktop / Valid', source: 'desktop_model_source' },
            { id: `desktop:model_${'b'.repeat(64)}`, label: 'Wrong source', source: 'runtime_config' },
          ],
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    expect((await adapter.loadSettings()).model_directory).toBeUndefined();
    await expect(adapter.loadModelDirectory!()).rejects.toThrow();
  });

  it('rejects a Desktop catalog entry with an invalid opaque id', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: { permission_type: 'approval_required' },
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'bound', connected: true, available: true, model_count: 1,
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({
          models: [{ id: 'desktop:model_legacy', source: 'desktop_model_source' }],
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    expect((await adapter.loadSettings()).model_directory).toBeUndefined();
    await expect(adapter.loadModelDirectory!()).rejects.toThrow();
  });

  it('reports model catalog request failures as Desktop source errors', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: { permission_type: 'approval_required' },
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'bound', connected: true, available: true, model_count: 1,
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        throw new Error('catalog unavailable');
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    expect((await adapter.loadSettings()).model_directory).toBeUndefined();
    await expect(adapter.loadModelDirectory!()).rejects.toThrow();
  });

  it('rejects a malformed Desktop model catalog response', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: { permission_type: 'approval_required' },
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'bound', connected: true, available: true, model_count: 1,
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({ models: 'invalid' });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    expect((await adapter.loadSettings()).model_directory).toBeUndefined();
    await expect(adapter.loadModelDirectory!()).rejects.toThrow();
  });

  it('loads permission-only settings independently of a failed directory read', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: { permission_type: 'readonly' },
          ai_runtime: { remote_configured: false },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    const snapshot = await adapter.loadSettings();

    expect(snapshot.defaults.permission_type).toBe('readonly');
    expect(snapshot.model_profile).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith('/_redeven_proxy/api/ai/models?mode=baseline', expect.anything());
  });

  it('deduplicates settings and model catalog reads across concurrent initial launches', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/gpt-5.4',
            permission_type: 'approval_required',
            providers: [{ id: 'default', type: 'openai', models: [{ model_name: 'gpt-5.4' }] }],
          },
          ai_secrets: {
            provider_api_key_set: { default: true },
            web_search_provider_api_key_set: {},
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({ current_model: 'default/gpt-5.4' });
      }
      if (url === '/_redeven_proxy/api/ai/turns' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          create: { client_request_id: string };
          input: { text?: string };
        };
        const suffix = body.create.client_request_id;
        return jsonResponse(typedCommandResponse(
          suffix,
          `thread_${suffix}`,
          `turn_${suffix}`,
          body.input.text,
        ));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: { subscribeThread: vi.fn(async () => ({ runId: '' })) } } as any,
    });

    await Promise.all([
      adapter.loadSettings(),
      adapter.launchTurn({ client_request_id: 'client_cache_a', prompt: 'first' }),
      adapter.launchTurn({ client_request_id: 'client_cache_b', prompt: 'second' }),
    ]);

    expect(fetchMock.mock.calls.filter(([url]) => url === '/_redeven_proxy/api/settings')).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/_redeven_proxy/api/ai/models?mode=baseline')).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/_redeven_proxy/api/ai/turns')).toHaveLength(2);
  });

  it('invalidates the settings cache after saving the default permission', async () => {
    let permissionType: FlowerPermissionType = 'approval_required';
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({ ai: { permission_type: permissionType } });
      }
      if (url === '/_redeven_proxy/api/ai/default_permission' && init?.method === 'PUT') {
        permissionType = 'full_access';
        return jsonResponse({
          settings: {
            config_path: '/tmp/config.json',
            connection: { access_point_origin: '', environment_id: '', agent_instance_id: '', direct: { artifact_provisioned: false, expires_at_unix_s: 0 } },
            runtime: { agent_home_dir: '/workspace', shell: '/bin/sh' },
            ai: { permission_type: permissionType },
          },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    await adapter.loadSettings();
    await adapter.loadSettings();
    const updated = await adapter.saveDefaultPermission!('full_access');

    expect(updated.defaults.permission_type).toBe('full_access');
    expect(fetchMock.mock.calls.filter(([url]) => url === '/_redeven_proxy/api/settings')).toHaveLength(2);
  });

  it('invalidates the settings cache when the external settings revision changes', async () => {
    let permissionType: FlowerPermissionType = 'approval_required';
    let settingsRevision = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({ ai: { permission_type: permissionType } });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      settingsRevision: () => settingsRevision,
      rpc: { ai: {} } as any,
    });

    expect((await adapter.loadSettings()).defaults.permission_type).toBe('approval_required');
    permissionType = 'full_access';
    settingsRevision += 1;

    expect((await adapter.loadSettings()).defaults.permission_type).toBe('full_access');
    expect(fetchMock.mock.calls.filter(([url]) => url === '/_redeven_proxy/api/settings')).toHaveLength(2);
  });

  it('keeps a disconnected Desktop model source in the settings contract', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: { permission_type: 'approval_required' },
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'error',
              connected: false,
              available: false,
              model_source: 'desktop_local_environment',
              model_count: 0,
              last_error: 'Desktop source disconnected',
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline') return jsonResponse({ models: [] });
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    const snapshot = await loadSettingsWithDirectory(adapter);

    expect(snapshot.model_profile).toBeNull();
    expect(snapshot.model_source).toMatchObject({
      kind: 'desktop_model_source',
      state: 'error',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the remote model profile and Desktop catalog together for remote Desktop sessions', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: {
            current_model_id: 'remote/gpt-5.4',
            permission_type: 'approval_required',
            providers: [{
              id: 'remote',
              name: 'Remote Provider',
              type: 'openai',
              models: [{ model_name: 'gpt-5.4', context_window: 400000 }],
            }],
          },
          ai_secrets: {
            provider_api_key_set: { remote: true },
            web_search_provider_api_key_set: { remote: false },
          },
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'bound',
              connected: true,
              available: true,
              model_source: 'desktop_local_environment',
              model_count: 1,
              missing_key_provider_ids: [],
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({
          current_model: 'remote/gpt-5.4',
          models: [
            {
              id: 'remote/gpt-5.4',
              label: 'Remote Provider / gpt-5.4',
              source: 'runtime_config',
            },
            {
              id: DESKTOP_MODEL_ID,
              label: 'Desktop / Local Model',
              source: 'desktop_model_source',
            },
          ],
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    const snapshot = await loadSettingsWithDirectory(adapter);

    expect(snapshot.model_profile).toMatchObject({
      current_model_id: 'remote/gpt-5.4',
      providers: [expect.objectContaining({ id: 'remote' })],
    });
    expect(snapshot.provider_secrets).toEqual([expect.objectContaining({
      provider_id: 'remote',
      provider_api_key_configured: true,
    })]);
    expect(snapshot.model_source).toMatchObject({
      kind: 'desktop_model_source',
      state: 'ready',
    });
    if (snapshot.model_source?.state !== 'ready') throw new Error('Expected ready Desktop model source.');
    expect(snapshot.model_source.current_model_id).toBeUndefined();
    expect(snapshot.model_source.models).toEqual([
      expect.objectContaining({ id: DESKTOP_MODEL_ID }),
    ]);
  });

  it.each(['local_host', undefined] as const)(
    'ignores unbound Desktop diagnostics for %s sessions',
    async (desktopSessionTargetRoute) => {
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
          return jsonResponse({
            ai: {
              current_model_id: 'remote/gpt-5.4',
              providers: [{
                id: 'remote',
                type: 'openai',
                models: [{ model_name: 'gpt-5.4' }],
              }],
            },
            ai_secrets: {
              provider_api_key_set: { remote: true },
              web_search_provider_api_key_set: {},
            },
            ai_runtime: {
              desktop_model_source: {
                binding_state: 'unbound',
                connected: false,
                available: false,
                model_source: 'desktop_local_environment',
                model_count: 0,
              },
            },
          });
        }
        if (url === '/_redeven_proxy/api/ai/models?mode=baseline') return jsonResponse({ models: [{ id: 'remote/gpt-5.4', web_search: { status: 'available', reason: 'catalog_supported' } }] });
        throw new Error(`unexpected fetch: ${url}`);
      });
      const adapter = createEnvLocalFlowerSurfaceAdapter({
        envPublicID: 'env_a',
        envLabel: 'Demo Env',
        rpc: { ai: {} } as any,
        desktopSessionTargetRoute,
      });

      const snapshot = await loadSettingsWithDirectory(adapter);

      expect(snapshot.model_profile?.current_model_id).toBe('remote/gpt-5.4');
      expect(snapshot.model_source).toBeUndefined();
      expect(snapshot.model_directory?.models[0].web_search?.status).toBe('available');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it('maps typed current detail into the shared Redi surface state', async () => {
    const bootstrap = {
      ...liveBootstrap('thread_context', 'running'),
      window: { first_item_id: 'user:req-context', last_item_id: 'assistant:turn-context', has_before: true, has_after: false },
      current: {
        thread_id: 'thread_context',
        view_version: 11,
        activity: 'active' as const,
        run_id: 'run_context',
        turn_id: 'turn_context',
        run_progress: { phase: 'streaming' as const },
        items: [
          { id: 'user:req-context', turn_id: 'turn_context', run_id: 'run_context', ordinal: 1, kind: 'user' as const, text: 'Inspect context' },
          { id: 'assistant:turn-context', turn_id: 'turn_context', run_id: 'run_context', ordinal: 2, kind: 'assistant' as const, text: 'Working' },
        ],
        queue: [],
        interactions: [],
      },
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/threads/thread_context/history' && init?.method === 'POST') {
        return jsonResponse(bootstrap);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    const mapped = await adapter.loadThread('thread_context', new AbortController().signal);

    expect(mapped.current.view_version).toBe(11);
    expect(mapped.thread.history_window).toEqual(bootstrap.window);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: JSON.stringify({ reading_tail: true }) });
    expect(mapped.thread.status).toBe('running');
    expect(mapped.thread.active_run_id).toBe('run_context');
    expect(mapped.thread.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'user:req-context', role: 'user', content: 'Inspect context' }),
      expect.objectContaining({ id: 'assistant:turn-context', role: 'assistant', content: 'Working' }),
    ]));
  });

	it('stops a thread through one acknowledgement-only cancel request', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/threads/thread_1/cancel' && init?.method === 'POST') {
        return jsonResponse({ ok: true, data: { ok: true } });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
        },
      } as any,
    });

    const target = { expected_turn_id: 'turn-stop', expected_run_id: 'run-stop', client_request_id: 'stop-action' };
    await expect(adapter.stopThread('thread_1', target)).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(
      '/_redeven_proxy/api/ai/threads/thread_1/cancel',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(target) }),
    );
  });

  it('retries only the canonical provider continuation and reloads live bootstrap', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/threads/thread_retry/retry' && init?.method === 'POST') {
        return jsonResponse({ ok: true });
      }
      if (url === '/_redeven_proxy/api/ai/threads/thread_retry' && init?.method === 'GET') {
        return jsonResponse(liveBootstrap('thread_retry', 'running'));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    const bootstrap = await adapter.retryThread(' thread_retry ');

    expect(fetchMock).toHaveBeenNthCalledWith(1,
      '/_redeven_proxy/api/ai/threads/thread_retry/retry',
      expect.objectContaining({ method: 'POST', body: '{}' }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bootstrap).toBeUndefined();
  });

  it('preserves the terminal prompt and sends only the confirmed retry target', async () => {
    const pinned = { turn_id: 'failed', run_id: 'run' };
    const data = { ...pinned, reason: 'available', targets: [{ terminal_ref: 'one', input: true, original: true, title: 'Shell' }] };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error_code: 'TERMINAL_RETRY_REQUIRED', data }), { status: 409 }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_a', envLabel: 'Demo Env', rpc: { ai: {} } as any });
    await expect(adapter.retryThread('thread', pinned)).rejects.toMatchObject({ code: 'TERMINAL_RETRY_REQUIRED', data });
    const choice = { ...pinned, terminal: { mode: 'share' as const, terminal_ref: 'one', input: true } };
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await adapter.retryThread('thread', choice);
    expect(fetchMock).toHaveBeenLastCalledWith('/_redeven_proxy/api/ai/threads/thread/retry', expect.objectContaining({ method: 'POST', body: JSON.stringify(choice) }));
  });

  it('deletes a thread with force through the synchronous contract', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    await expect(adapter.deleteThread?.('thread /1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      '/_redeven_proxy/api/ai/threads/thread%20%2F1?force=true',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('returns the typed current view from the local approval API', async () => {
    const result: FlowerApprovalCommandResult = {
      ok: true,
      current: { thread_id: 'thread_receipt', view_version: 42, activity: 'active', run_id: 'run_receipt', interactions: [{ id: 'approval_receipt', turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval', resolved: true, approved: true }] },
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/threads/thread_receipt/approvals' && init?.method === 'POST') {
        return jsonResponse(result);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    const receipt = await adapter.submitApproval({
      thread_id: 'thread_receipt',
      interaction_id: 'approval_receipt',
      approved: true,
    });

    expect(receipt).toEqual(result);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      thread_id: 'thread_receipt',
      interaction_id: 'approval_receipt',
      approved: true,
    });
  });

  it('maps connected Desktop models into the read-only Redi model source catalog', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: null,
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'bound',
              connected: true,
              available: true,
              model_source: 'desktop_local_environment',
              model_count: 2,
              missing_key_provider_ids: [],
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({
          current_model: DESKTOP_MODEL_ID,
          models: [
            {
              id: DESKTOP_MODEL_ID,
              label: 'Desktop / DeepSeek / deepseek-v4-pro',
              source: 'desktop_model_source',
              context_window: 950000,
              max_output_tokens: 384000,
              input_modalities: ['text'],
              reasoning_capability: {
                kind: 'effort',
                supported_levels: ['high', 'max'],
                default_level: 'high',
                wire_shape: 'deepseek_reasoning_effort',
              },
            },
            {
              id: `desktop:model_${'f'.repeat(64)}`,
              label: 'Desktop / Plain',
              source: 'desktop_model_source',
              context_window: 128000,
              max_output_tokens: 4096,
              input_modalities: ['text', 'image'],
            },
            {
              id: 'runtime/local-only',
              label: 'Runtime only',
              source: 'runtime_config',
            },
          ],
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      desktopSessionTargetRoute: 'remote_desktop',
    });

    const snapshot = await loadSettingsWithDirectory(adapter);

    expect(snapshot.model_profile).toBeNull();
    expect(snapshot.model_source?.state).toBe('ready');
    if (snapshot.model_source?.state !== 'ready') throw new Error('Expected ready Desktop model source.');
    expect(snapshot.model_source.current_model_id).toBe(DESKTOP_MODEL_ID);
    expect(snapshot.model_source).toMatchObject({
      kind: 'desktop_model_source',
      state: 'ready',
    });
    expect(snapshot.model_source.models).toEqual([
      expect.objectContaining({
        id: DESKTOP_MODEL_ID,
        context_window: 950000,
        reasoning_capability: expect.objectContaining({
          supported_levels: ['high', 'max'],
          default_level: 'high',
        }),
      }),
      expect.objectContaining({
        id: `desktop:model_${'f'.repeat(64)}`,
        input_modalities: ['text', 'image'],
      }),
    ]);
  });

  it('admits the generated global Ask context through the real launch adapter', async () => {
    const facts = 'File Browser (files)\n\nkind: navigation';
    const action = buildAskFlowerContextAction({ source: 'flower_composer', context_items: [
      { kind: 'text_snapshot', title: 'File Browser', content: facts },
    ] });
    let body: any;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      expect(url).toBe('/_redeven_proxy/api/ai/turns');
      expect(init?.method).toBe('POST');
      body = JSON.parse(String(init?.body));
      return jsonResponse(typedCommandResponse('global-context', 'global-thread', 'global-turn', 'Explain this'));
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_a', envLabel: 'Demo', rpc: { ai: {} } as any });
    await expect(adapter.launchTurn({ client_request_id: 'global-context', model_id: 'fixture/model',
      prompt: 'Explain this', context_action: action })).resolves.toMatchObject({ thread_id: 'global-thread' });
    expect(body.input.context_action.context).toEqual([{ kind: 'text_snapshot', title: 'File Browser', content: facts }]);
    expect(body.create.model_id).toBe('fixture/model');
  });

  it('rejects invalid explicit context actions instead of dropping linked context', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/gpt-4.1',
            providers: [{
              id: 'default',
              type: 'openai_compatible',
              models: [{ model_name: 'gpt-4.1' }],
            }],
          },
          ai_secrets: {
            provider_api_key_set: { default: true },
            web_search_provider_api_key_set: {},
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline') {
        return jsonResponse({ current_model: 'default/gpt-4.1' });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const sendUserTurn = vi.fn(async () => ({ runId: 'run_1', turnId: 'turn_1', kind: 'start' }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
          subscribeThread: vi.fn(async () => ({ runId: '' })),
          sendUserTurn,
        },
      } as any,
    });

    await expect(adapter.launchTurn({
      client_request_id: 'client_invalid_context',
      prompt: 'inspect env',
      thread_id: 'thread_1',
      context_action: {
        schema_version: 2,
        action_id: 'assistant.ask.flower',
        provider: 'other',
        target: { target_id: 'current', locality: 'auto' },
        source: { surface: 'file_browser' },
        context: [],
        presentation: { label: 'Ask Redi', priority: 100 },
      },
    })).rejects.toThrow('Invalid Redi context action.');
    expect(sendUserTurn).not.toHaveBeenCalled();
  });

  it('serializes staged attachment ids into the strict turn input without mixing them into linked context', async () => {
    const turnBodies: unknown[] = [];
    const turnHeaders: HeadersInit[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: { current_model_id: 'default/gpt-4.1', providers: [] },
          ai_secrets: { provider_api_key_set: {}, web_search_provider_api_key_set: {} },
        });
      }
      if (url === '/_redeven_proxy/api/ai/threads/thread_upload/turns' && init?.method === 'POST') {
        turnBodies.push(JSON.parse(String(init.body)));
        turnHeaders.push(init.headers ?? {});
        return jsonResponse(typedCommandResponse('client_upload', 'thread_upload', 'turn_upload', 'review notes'));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const uploadAttachment = vi.fn<NonNullable<FlowerSurfaceAdapter['uploadAttachment']>>(async (input) => ({
      attachment_id: 'upl_notes',
      name: input.file.name,
      mime_type: input.file.type,
      size_bytes: input.file.size,
      digest_sha256: 'a'.repeat(64),
      locator: 'attachment://v1/upl_notes/notes.txt',
      source: input.source,
      capability_revision: input.capability_revision,
    }));
    const subscribeThread = vi.fn(async () => ({ runId: '' }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      uploadAttachment,
      rpc: {
        ai: {
          subscribeThread,
        },
      } as any,
    });
    const contextAction = {
      schema_version: 2,
      action_id: 'assistant.ask.flower',
      provider: 'flower',
      target: { target_id: 'current', locality: 'auto' },
      source: { surface: 'file_preview' },
      context: [{ kind: 'file_path', path: '/workspace/notes.txt', is_directory: false }],
      presentation: { label: 'Ask Redi', priority: 100 },
    };

    await adapter.launchTurn({
      client_request_id: 'client_upload',
      thread_id: 'thread_upload',
      staging_scope: stagingScope('thread_upload'),
      prompt: 'review notes',
      attachment_ids: ['upl_notes'],
      context_action: contextAction,
    });

    expect(uploadAttachment).not.toHaveBeenCalled();
    expect(subscribeThread).not.toHaveBeenCalled();
    expect(turnBodies[0]).toMatchObject({
      client_request_id: 'client_upload',
      staging_scope_id: 'staging_thread_upload',
      input: {
        text: 'review notes',
        attachments: [{ attachment_id: 'upl_notes' }],
        context_action: contextAction,
      },
    });
    expect(turnBodies[0]).not.toHaveProperty('thread_id');
    expect(new Headers(turnHeaders[0]).get('Upload-Staging-Capability')).toBe('secret_thread_upload');
    expect(JSON.stringify(turnBodies[0])).not.toContain('secret_thread_upload');
    expect(turnBodies[0]).not.toHaveProperty('draft_id');
    expect(turnBodies[0]).not.toHaveProperty('expected_draft_revision');
    expect((turnBodies[0] as { input: Record<string, unknown> }).input).not.toHaveProperty('attachment_ids');
  });

  it('allows attachment-only admission and rejects a truly empty turn', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: { current_model_id: 'default/gpt-4.1', providers: [] },
          ai_secrets: { provider_api_key_set: {}, web_search_provider_api_key_set: {} },
        });
      }
      if (url === '/_redeven_proxy/api/ai/threads/thread_upload/turns' && init?.method === 'POST') {
        return jsonResponse(typedCommandResponse('client_upload', 'thread_upload', 'turn_upload'));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: { subscribeThread: vi.fn(async () => ({ runId: '' })) } } as any,
    });
    await expect(adapter.launchTurn({
      client_request_id: 'client_upload',
      thread_id: 'thread_upload',
      staging_scope: stagingScope('thread_upload'),
      prompt: '',
      attachment_ids: ['upl_notes'],
    })).resolves.toMatchObject({
      thread_id: 'thread_upload',
      current: { turn_id: 'turn_upload' },
    });
    await expect(adapter.launchTurn({
      client_request_id: 'client_empty',
      thread_id: 'thread_upload',
      prompt: '',
    })).rejects.toThrow();
  });

  it('creates a project thread only for its first turn and follows up on the selected thread', async () => {
    const prepareInitialThread = vi.fn(async () => 'role-thread');
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a', envLabel: 'Demo Env', rpc: { ai: {} } as never,
      projectID: 'project-a', prepareInitialThread,
    });
    const submissions: string[] = [];
    const context = {
      schema_version: 2, action_id: 'assistant.ask.flower', provider: 'flower',
      target: { target_id: 'current', locality: 'auto' }, source: { surface: 'flower_composer' },
      context: [
        { kind: 'file_path', path: '/workspace/guide.md', is_directory: false },
        { kind: 'file_path', path: '/workspace/studio', is_directory: true },
      ],
      presentation: { label: 'Ask Redi', priority: 100 },
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      expect(url).toBe('/_redeven_proxy/api/ai/threads/role-thread/turns');
      expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('project-a');
      const body = JSON.parse(String(init?.body));
      expect(body).not.toHaveProperty('create');
      expect(body.input.context_action).toEqual(body.client_request_id === 'initial' ? context : undefined);
      submissions.push(body.client_request_id);
      return jsonResponse(typedCommandResponse(body.client_request_id, 'role-thread', 'turn-' + body.client_request_id));
    });
    await adapter.launchTurn({client_request_id:'initial', prompt:'Open work', model_id:'beacon/sol', permission_type:'full_access', context_action:context});
    await adapter.launchTurn({client_request_id:'followup', thread_id:'role-thread', prompt:'Review work'});
    expect(prepareInitialThread.mock.calls).toEqual([['initial', 'beacon/sol', 'full_access', ['/workspace/studio']]]);
    expect(submissions).toEqual(['initial','followup']);
  });

  it('serializes a reference-only composer action in one create-and-admit request', async () => {
    const rawBodies: string[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/gpt-4.1',
            permission_type: 'full_access',
            providers: [{
              id: 'default',
              type: 'openai_compatible',
              models: [{ model_name: 'gpt-4.1' }],
            }],
          },
          ai_secrets: {
            provider_api_key_set: { default: true },
            web_search_provider_api_key_set: {},
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline') {
        return jsonResponse({ current_model: 'default/gpt-4.1' });
      }
      if (url === '/_redeven_proxy/api/ai/turns' && init?.method === 'POST') {
        rawBodies.push(String(init.body));
        return jsonResponse(typedCommandResponse('client_reference', 'thread_reference', 'turn_reference'));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const subscribeThread = vi.fn(async () => ({ runId: '' }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: { subscribeThread } } as any,
    });
    const contextAction = {
      schema_version: 2,
      action_id: 'assistant.ask.flower',
      provider: 'flower',
      target: { target_id: 'current', locality: 'auto' },
      source: { surface: 'flower_composer' },
      context: [{ kind: 'file_path', path: '/workspace/src', is_directory: true }],
      presentation: { label: 'Ask Redi', priority: 100 },
    } as const;

    await expect(adapter.launchTurn({
      client_request_id: 'client_reference',
      staging_scope: stagingScope('client_reference'),
      prompt: '',
      context_action: contextAction,
    })).resolves.toMatchObject({
      thread_id: 'thread_reference',
      current: { turn_id: 'turn_reference' },
    });

    expect(rawBodies).toHaveLength(1);
    const [turnBody] = rawBodies.map((body) => JSON.parse(body) as Record<string, unknown>);
    expect(turnBody).toMatchObject({
      staging_scope_id: 'staging_client_reference',
      create: {
        client_request_id: 'client_reference',
        model_id: 'default/gpt-4.1',
      },
      input: {
        text: '',
        context_action: contextAction,
      },
    });
    expect(subscribeThread).not.toHaveBeenCalled();
  });

  it('sends the stable client request id for an existing thread turn', async () => {
    let body: Record<string, unknown> | undefined;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/threads/thread_existing/turns' && init?.method === 'POST') {
        body = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse(typedCommandResponse('client_existing_send', 'thread_existing', 'turn_existing', 'hello'));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    await adapter.launchTurn({
      client_request_id: 'client_existing_send',
      thread_id: 'thread_existing',
      prompt: 'hello',
    });

    expect(body).toMatchObject({
      client_request_id: 'client_existing_send',
      input: { text: 'hello' },
    });
    expect(body).not.toHaveProperty('thread_id');
  });

  it('passes reasoning selection through create thread and turn launch', async () => {
    const subscribeThread = vi.fn(async () => ({ runId: '' }));
    const turnBodies: unknown[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/gpt-5.4',
            providers: [{
              id: 'default',
              type: 'openai',
              models: [{
                model_name: 'gpt-5.4',
                reasoning_capability: {
                  kind: 'effort',
                  supported_levels: ['low', 'medium', 'high'],
                  default_level: 'medium',
                  wire_shape: 'openai_responses_reasoning_effort',
                  source_urls: ['https://developers.openai.com/api/docs/guides/reasoning'],
                  source_checked_at: '2026-06-23',
                  fixture: 'openai_responses_reasoning_effort',
                },
                default_reasoning_selection: { level: 'medium' },
              }],
            }],
          },
          ai_secrets: {
            provider_api_key_set: { default: true },
            web_search_provider_api_key_set: {},
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline') {
        return jsonResponse({ current_model: 'default/gpt-5.4' });
      }
      if (url === '/_redeven_proxy/api/ai/turns' && init?.method === 'POST') {
        turnBodies.push(JSON.parse(String(init.body)));
        return jsonResponse(typedCommandResponse(
          'client_reasoning',
          'thread_reasoning',
          'turn_reasoning',
          'reason about this',
        ));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
          subscribeThread,
        },
      } as any,
    });

    const receipt = await adapter.launchTurn({
      client_request_id: 'client_reasoning',
      staging_scope: stagingScope('client_reasoning'),
      prompt: 'reason about this',
      reasoning_selection: { level: 'high' },
    });

    expect(receipt.thread_id).toBe('thread_reasoning');
    expect(receipt.current?.turn_id).toBe('turn_reasoning');
    expect(turnBodies[0]).toMatchObject({
      staging_scope_id: 'staging_client_reasoning',
      create: {
        client_request_id: 'client_reasoning',
        model_id: 'default/gpt-5.4',
        reasoning_selection: { level: 'high' },
      },
      model: 'default/gpt-5.4',
      input: {
        text: 'reason about this',
        attachments: [],
      },
      options: expect.objectContaining({
        reasoning_selection: { level: 'high' },
      }),
    });
    expect(subscribeThread).not.toHaveBeenCalled();
  });

  it('rejects an acceptance receipt that changes the echoed client request identity', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/gpt-5.4',
            providers: [{ id: 'default', type: 'openai', models: [{ model_name: 'gpt-5.4' }] }],
          },
          ai_secrets: {
            provider_api_key_set: { default: true },
            web_search_provider_api_key_set: {},
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline') {
        return jsonResponse({ current_model: 'default/gpt-5.4' });
      }
      if (url === '/_redeven_proxy/api/ai/threads/thread_existing/turns' && init?.method === 'POST') {
        return jsonResponse(typedCommandResponse('client_other', 'thread_existing', 'turn_other', 'send once'));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
          subscribeThread: vi.fn(async () => ({ runId: '' })),
        },
      } as any,
    });

    await expect(adapter.launchTurn({
      client_request_id: 'client_existing',
      thread_id: 'thread_existing',
      prompt: 'send once',
    })).rejects.toMatchObject({
      message: 'Redi send returned an invalid acceptance receipt.',
    });
  });

  it('accepts matching identities and discards an unusable current view', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/threads/thread_existing/turns' && init?.method === 'POST') {
        const response = typedCommandResponse('client_existing', 'thread_existing', 'turn_existing', 'send once');
        return jsonResponse({
          ...response,
          current: { ...response.current, thread_id: 'thread_other' },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
          subscribeThread: vi.fn(async () => ({ runId: '' })),
        },
      } as any,
    });

    await expect(adapter.launchTurn({
      client_request_id: 'client_existing',
      thread_id: 'thread_existing',
      prompt: 'send once',
    })).resolves.toEqual({
      client_request_id: 'client_existing',
      thread_id: 'thread_existing',
    });
  });

  it('reports command and transport failures while recovering a missing current view', async () => {
    let turnOutcome: 'definite' | 'transport' | 'malformed' | 'invalid_json' | 'server' = 'definite';
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/gpt-5.4',
            providers: [{ id: 'default', type: 'openai', models: [{ model_name: 'gpt-5.4' }] }],
          },
          ai_secrets: { provider_api_key_set: { default: true }, web_search_provider_api_key_set: {} },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline') {
        return jsonResponse({ current_model: 'default/gpt-5.4' });
      }
      if (url === '/_redeven_proxy/api/ai/threads/thread_existing/turns' && init?.method === 'POST') {
        if (turnOutcome === 'definite') return errorResponse('turn_rejected', { message: 'Turn rejected.' }, 400);
        if (turnOutcome === 'transport') throw new Error('transport disconnected');
        if (turnOutcome === 'server') return errorResponse('INTERNAL_ERROR', { message: 'Receipt unavailable.' }, 500);
        if (turnOutcome === 'invalid_json') {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'text/html' }),
            text: async () => '<html>not json</html>',
          } as Response;
        }
        return jsonResponse({
          client_request_id: 'client_malformed',
          thread_id: 'thread_existing',
          turn_id: 'turn_malformed',
          kind: 'start',
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const createAdapter = () => createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
          subscribeThread: vi.fn(async () => ({ runId: '' })),
        },
      } as any,
    });

    const definiteFailure = await createAdapter().launchTurn({
      client_request_id: 'client_definite',
      thread_id: 'thread_existing',
      prompt: 'send once',
    }).catch((error: unknown) => error);
    expect(definiteFailure).toMatchObject({
      name: 'FlowerTurnAdmissionError',
      admission_kind: 'rejected',
      code: 'turn_rejected',
    });
    expect(definiteFailure).not.toHaveProperty('uncertain_admission');

    turnOutcome = 'server';
    await expect(createAdapter().launchTurn({ client_request_id: 'client_server', thread_id: 'thread_existing', prompt: 'send once' }))
      .rejects.toMatchObject({ admission_kind: 'unknown', code: 'INTERNAL_ERROR' });

    turnOutcome = 'transport';
    await expect(createAdapter().launchTurn({
      client_request_id: 'client_transport',
      thread_id: 'thread_existing',
      prompt: 'send once',
    })).rejects.toMatchObject({ message: 'transport disconnected', admission_kind: 'unknown' });

    turnOutcome = 'malformed';
    await expect(createAdapter().launchTurn({
      client_request_id: 'client_malformed',
      thread_id: 'thread_existing',
      prompt: 'send once',
    })).resolves.toEqual({
      client_request_id: 'client_malformed',
      thread_id: 'thread_existing',
    });

    turnOutcome = 'invalid_json';
    await expect(createAdapter().launchTurn({
      client_request_id: 'client_invalid_json',
      thread_id: 'thread_existing',
      prompt: 'send once',
    })).rejects.toMatchObject({
      code: 'INVALID_JSON_RESPONSE',
      admission_kind: 'unknown',
    });
  });

  it('omits the global current model when launching a turn in an existing thread', async () => {
    const subscribeThread = vi.fn(async () => ({ runId: '' }));
    const turnBodies: unknown[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/global-model',
            providers: [{
              id: 'default',
              type: 'openai',
              models: [{ model_name: 'global-model' }],
            }],
          },
          ai_secrets: {
            provider_api_key_set: { default: true },
            web_search_provider_api_key_set: {},
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/threads/thread_existing/turns' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        turnBodies.push(body);
        return jsonResponse(typedCommandResponse(
          'client_existing',
          'thread_existing',
          'turn_existing',
          'continue existing thread',
        ));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
          subscribeThread,
        },
      } as any,
    });

    await adapter.launchTurn({
      client_request_id: 'client_existing',
      thread_id: 'thread_existing',
      prompt: 'continue existing thread',
    });

    expect(turnBodies[0]).toEqual(expect.not.objectContaining({
      model: expect.anything(),
    }));
    expect(turnBodies[0]).toEqual(expect.objectContaining({
      client_request_id: 'client_existing',
      input: expect.objectContaining({
        text: 'continue existing thread',
        attachments: [],
      }),
    }));
    expect(turnBodies[0]).not.toHaveProperty('thread_id');
    expect((turnBodies[0] as { input: Record<string, unknown> }).input).not.toHaveProperty('attachment_ids');
  });

	it('submits input responses through the HTTP admission path without waiting for RPC notifications', async () => {
		const inputBodies: unknown[] = [];
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
				if (url === '/_redeven_proxy/api/ai/threads/thread_waiting/input_response' && init?.method === 'POST') {
					inputBodies.push(JSON.parse(String(init.body ?? '{}')));
					return jsonResponse({
						kind: 'accepted',
						consumed_waiting_prompt_id: 'prompt_1',
						current: typedCommandResponse(
							'input:prompt_1',
							'thread_waiting',
							'turn_continue',
						).current,
					});
			}
			throw new Error(`input admission must not perform another request: ${url}`);
		});
		const submitRequestUserInputResponse = vi.fn(async () => {
			throw new Error('structured input admission must not share the realtime RPC stream');
		});
		const subscribeThread = vi.fn(async () => ({}));
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: {
        ai: {
          submitRequestUserInputResponse,
			subscribeThread,
        },
      } as any,
    });

    const receipt = await adapter.submitInput({
      thread_id: 'thread_waiting',
      prompt_id: 'prompt_1',
      answers: { next: { choice_id: 'continue' } },
      reasoning_selection: { level: 'high' },
    });

    expect(receipt).toEqual({
      thread_id: 'thread_waiting',
      consumed_prompt_id: 'prompt_1',
      current: expect.objectContaining({
        turn_id: 'turn_continue',
        thread_id: 'thread_waiting',
      }),
    });
		expect(submitRequestUserInputResponse).not.toHaveBeenCalled();
		expect(subscribeThread).not.toHaveBeenCalled();
		expect(inputBodies).toEqual([{
			response: {
				prompt_id: 'prompt_1',
				answers: { next: { choice_id: 'continue' } },
			},
			input: { text: '', attachments: [] },
			options: { reasoning_selection: { level: 'high' } },
		}]);
	});

	it('rejects an invalid HTTP input response admission receipt before reloading bootstrap', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ run_id: 'run_continue', kind: 'start' }));
		const submitRequestUserInputResponse = vi.fn(async () => {
			throw new Error('structured input admission must not use RPC');
		});
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: { submitRequestUserInputResponse } } as any,
		});

		await expect(adapter.submitInput({
			thread_id: 'thread_waiting',
			prompt_id: 'prompt_1',
			answers: { next: { choice_id: 'continue' } },
		})).rejects.toThrow('Redi input response did not confirm prompt consumption.');

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(submitRequestUserInputResponse).not.toHaveBeenCalled();
	});

	it('sends null when resetting thread reasoning selection', async () => {
		const patchBodies: unknown[] = [];
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/_redeven_proxy/api/ai/threads/thread_reasoning' && init?.method === 'PATCH') {
				patchBodies.push(JSON.parse(String(init.body ?? '{}')));
				return jsonResponse(liveBootstrap('thread_reasoning', 'idle'));
			}
			throw new Error(`unexpected fetch: ${url}`);
		});
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});

		await adapter.setThreadReasoningSelection?.('thread_reasoning', undefined);

		expect(patchBodies).toEqual([{ reasoning_selection: null }]);
	});

	it('patches a thread permission type through the local API', async () => {
		const patchBodies: unknown[] = [];
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url === '/_redeven_proxy/api/ai/threads/thread_permission' && init?.method === 'PATCH') {
				patchBodies.push(JSON.parse(String(init.body ?? '{}')));
					const detail = liveBootstrap('thread_permission', 'running');
					detail.thread = {
						...detail.thread,
						permission_type: 'full_access',
					};
					return jsonResponse(detail);
			}
			throw new Error(`unexpected fetch: ${url}`);
		});
		const adapter = createEnvLocalFlowerSurfaceAdapter({
			envPublicID: 'env_a',
			envLabel: 'Demo Env',
			rpc: { ai: {} } as any,
		});

		const live = await adapter.setThreadPermissionType?.('thread_permission', 'full_access');

		expect(patchBodies).toEqual([{ permission_type: 'full_access' }]);
		expect(live?.thread.permission_type).toBe('full_access');
	});

  it('patches a thread model through the local API', async () => {
    const patchBodies: unknown[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/threads/thread_model' && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body ?? '{}')));
        const detail = liveBootstrap('thread_model', 'idle');
        detail.thread = {
          ...detail.thread,
          model_id: 'default/gpt-5.4',
        };
        return jsonResponse(detail);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
    });

    const live = await adapter.setThreadModel?.('thread_model', 'default/gpt-5.4');

    expect(patchBodies).toEqual([{ model_id: 'default/gpt-5.4' }]);
    expect(live?.thread.model_id).toBe('default/gpt-5.4');
  });

  it('publishes an isolated preference save to other mounted Redi surfaces', async () => {
    const onSettingsChanged = vi.fn();
    const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_a', envLabel: 'Demo Env', rpc: { ai: {} } as any, onSettingsChanged });
    const saved = await adapter.saveConversationPreferences!({ reasoning: { model_id: 'default/gpt-5.4', selection: { level: 'off' } } });
    expect(saved.reasoning_by_model['default/gpt-5.4']).toEqual({ level: 'off' });
    expect(saved.model_id).toBeUndefined();
    expect(onSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it('remembers the personal model through the local API without changing the Env default', async () => {
    const currentModelBodies: unknown[] = [];
    const onSettingsChanged = vi.fn();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/ai/current_model' && init?.method === 'PUT') {
        currentModelBodies.push(JSON.parse(String(init.body ?? '{}')));
        return jsonResponse({ current_model: 'default/gpt-5.4', models: [{ id: 'default/gpt-5.4' }] });
      }
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: {
            current_model_id: 'default/gpt-5.4',
            providers: [{
              id: 'default',
              type: 'openai',
              models: [{ model_name: 'gpt-5.4' }],
            }],
          },
          ai_secrets: {
            provider_api_key_set: { default: true },
            web_search_provider_api_key_set: {},
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({ current_model: 'default/gpt-5.4', models: [{ id: 'default/gpt-5.4' }] });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      onSettingsChanged,
    });

    const snapshot = await adapter.persistDefaultModel('default/gpt-5.4');

    expect(currentModelBodies).toEqual([]);
    expect(snapshot.conversation_preferences?.model_id).toBe('default/gpt-5.4');
    expect(onSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it('persists Desktop model identity as a personal preference without changing the Env default', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/_redeven_proxy/api/settings' && init?.method === 'GET') {
        return jsonResponse({
          ai: {
            current_model_id: 'remote/gpt-5.4',
            providers: [{
              id: 'remote',
              type: 'openai',
              models: [{ model_name: 'gpt-5.4' }],
            }],
          },
          ai_secrets: {
            provider_api_key_set: { remote: true },
            web_search_provider_api_key_set: {},
          },
          ai_runtime: {
            desktop_model_source: {
              binding_state: 'bound',
              connected: true,
              available: true,
              model_count: 1,
            },
          },
        });
      }
      if (url === '/_redeven_proxy/api/ai/models?mode=baseline' && init?.method === 'GET') {
        return jsonResponse({
          current_model: DESKTOP_MODEL_ID,
          models: [{ id: DESKTOP_MODEL_ID, source: 'desktop_model_source' }],
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      desktopSessionTargetRoute: 'remote_desktop',
      rpc: { ai: {} } as any,
    });

    await expect(adapter.persistDefaultModel(DESKTOP_MODEL_ID)).resolves.toMatchObject({
      conversation_preferences: { model_id: DESKTOP_MODEL_ID },
    });
    expect(preferenceRequests).toContainEqual({ method: 'PATCH', body: { model_id: DESKTOP_MODEL_ID, expected_revision: 0 } });
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/_redeven_proxy/api/ai/current_model',
      expect.anything(),
    );
  });

  it('resolves canonical references by exact identity before invoking host navigation', async () => {
    const openCanonicalReferenceTarget = vi.fn(async () => undefined);
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url !== '/_redeven_proxy/api/ai/threads/thread%2Fcanonical/reference-open-target' || init?.method !== 'POST') {
        throw new Error(`unexpected fetch: ${url}`);
      }
      const body = JSON.parse(String(init.body ?? '')) as Record<string, unknown>;
      return jsonResponse(body.reference_id === 'ref-directory'
        ? { kind: 'directory', label: 'Source files', path: '/workspace/src' }
        : { kind: 'file', label: 'main.ts', path: '/workspace/src/main.ts' });
    });
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      openCanonicalReferenceTarget,
    });

    await adapter.openCanonicalReference?.({
      thread_id: ' thread/canonical ',
      turn_id: ' turn-canonical ',
      reference_id: ' ref-file ',
    });
    await adapter.openCanonicalReference?.({
      thread_id: 'thread/canonical',
      turn_id: 'turn-canonical',
      reference_id: 'ref-directory',
    });

    expect(fetchMock).toHaveBeenNthCalledWith(1,
      '/_redeven_proxy/api/ai/threads/thread%2Fcanonical/reference-open-target',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ turn_id: 'turn-canonical', reference_id: 'ref-file' }),
      }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      turn_id: 'turn-canonical',
      reference_id: 'ref-file',
    });
    expect(openCanonicalReferenceTarget).toHaveBeenNthCalledWith(1, {
      kind: 'file',
      label: 'main.ts',
      path: '/workspace/src/main.ts',
    });
    expect(openCanonicalReferenceTarget).toHaveBeenNthCalledWith(2, {
      kind: 'directory',
      label: 'Source files',
      path: '/workspace/src',
    });
    await expect(adapter.resolveCanonicalReference?.({ thread_id: 'thread/canonical', queue_id: 'queue:first', reference_id: 'ref-directory' })).resolves.toEqual({
      kind: 'directory', label: 'Source files', path: '/workspace/src',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({ queue_id: 'queue:first', reference_id: 'ref-directory' });
    expect(openCanonicalReferenceTarget).toHaveBeenCalledTimes(2);
    await expect(adapter.resolveCanonicalReference?.({ thread_id: 'thread/canonical', turn_id: 'turn-canonical', queue_id: 'queue:first', reference_id: 'ref-directory' })).rejects.toThrow('Missing exact Redi reference scope.');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rejects malformed canonical open targets without invoking host navigation', async () => {
    const openCanonicalReferenceTarget = vi.fn(async () => undefined);
    fetchMock.mockResolvedValue(jsonResponse({ kind: 'file', label: 'main.ts', path: '' }));
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      openCanonicalReferenceTarget,
    });

    await expect(adapter.openCanonicalReference?.({
      thread_id: 'thread-canonical',
      turn_id: 'turn-canonical',
      reference_id: 'ref-file',
    })).rejects.toThrow('Redi canonical reference open target is invalid.');
    expect(openCanonicalReferenceTarget).not.toHaveBeenCalled();
  });

  it('exposes queued linked-context host capabilities without changing activity file actions', async () => {
    const openMessageFile = vi.fn(async () => undefined);
    const openLinkedFilePreview = vi.fn(async () => undefined);
    const openLinkedDirectoryBrowser = vi.fn(async () => undefined);
    const adapter = createEnvLocalFlowerSurfaceAdapter({
      envPublicID: 'env_a',
      envLabel: 'Demo Env',
      rpc: { ai: {} } as any,
      openMessageFile,
      openLinkedFilePreview,
      openLinkedDirectoryBrowser,
    });
    const linkedRequest = {
      path: '/workspace/src/app.ts',
      thread_id: 'thread_1',
      message_id: 'message_1',
      context_index: 0,
      source_surface: 'file_preview' as const,
      target: 'current',
    };

    await adapter.openLinkedFilePreview?.(linkedRequest);
    await adapter.openLinkedDirectoryBrowser?.({ ...linkedRequest, path: '/workspace/src' });

    expect(openLinkedFilePreview).toHaveBeenCalledWith(linkedRequest);
    expect(openLinkedDirectoryBrowser).toHaveBeenCalledWith({ ...linkedRequest, path: '/workspace/src' });
    expect(openMessageFile).not.toHaveBeenCalled();
  });
});

it('fetches the current restore generation only when explicitly requested', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, data: { storage_generation: 'a'.repeat(32) } }));
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env_a', envLabel: 'Demo', rpc: { ai: {} } as any });
  expect(fetchMock).not.toHaveBeenCalled();
  await expect(adapter.resolveStorageGeneration?.()).resolves.toBe('a'.repeat(32));
  expect(fetchMock).toHaveBeenCalledWith('/_redeven_proxy/api/ai/storage-generation', expect.objectContaining({ method: 'GET' }));
  fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, data: { storage_generation: 'invalid' } }));
  await expect(adapter.resolveStorageGeneration?.()).rejects.toThrow();
});

it('offers automatic installation only when the Desktop acquisition bridge exists', () => {
  const bridge = { request: vi.fn(), subscribe: vi.fn(() => () => undefined) };
  for (const available of [false, true]) {
    Object.defineProperty(window, 'redevenBrowserPackage', { configurable: true, value: available ? bridge : undefined });
    for (const desktopSessionTargetRoute of [undefined, 'local_host', 'remote_desktop'] as const) {
      const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: `browser-${available}-${desktopSessionTargetRoute}`, envLabel: 'Browser', rpc: { ai: {} } as any, desktopSessionTargetRoute });
      expect(adapter.computerManagement?.browserDesktopAvailable).toBe(available);
    }
  }
  Reflect.deleteProperty(window, 'redevenBrowserPackage');
  expect(fetchMock).not.toHaveBeenCalled(); expect(bridge.request).not.toHaveBeenCalled();
});

let releaseTestTransport: (() => void) | undefined;
beforeEach(async () => {
  releaseTestTransport = await bindTestSessionHTTP((input, init) => globalThis.fetch(input, init));
});
afterEach(() => releaseTestTransport?.());

it.each([true, false, undefined])('uses the dedicated compact route with only operation identity and preserves unknown admission errors', async continueGoal => {
  const current = { thread_id: 'thread-compact', view_version: 3, activity: 'active', turn_kind: 'context_compaction' };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/_redeven_proxy/api/ai/threads/thread-compact/context/compact');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ storage_generation: 'generation', client_request_id: 'compact-key', ...(continueGoal === undefined ? {} : { continue_goal: continueGoal }) });
    return jsonResponse({ ok: true, data: { current } });
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  expect(await adapter.compactThreadContext!('thread-compact', { storage_generation: 'generation', client_request_id: 'compact-key', ...(continueGoal === undefined ? {} : { continue_goal: continueGoal }) })).toEqual(current);
  fetchMock.mockRejectedValueOnce(new TypeError('Network disconnected'));
  await expect(adapter.compactThreadContext!('thread-compact', { storage_generation: 'generation', client_request_id: 'compact-key', ...(continueGoal === undefined ? {} : { continue_goal: continueGoal }) })).rejects.toMatchObject({ admission_kind: 'unknown' });
  fetchMock.mockResolvedValueOnce(errorResponse('context_compaction_busy', null, 409));
  await expect(adapter.compactThreadContext!('thread-compact', { storage_generation: 'generation', client_request_id: 'compact-key', ...(continueGoal === undefined ? {} : { continue_goal: continueGoal }) })).rejects.toMatchObject({ admission_kind: 'rejected', code: 'context_compaction_busy' });
});

it('maps a disabled provider without replacing its saved default', () => {
  const snapshot = mapEnvFlowerSettings({ ai: { current_model_id: 'local/agent', providers: [{ id: 'local', type: 'openai_compatible', enabled: false, base_url: 'http://localhost:1234/v1', models: [{ model_name: 'agent' }] }] } } as AgentSettingsResponse);
  expect(snapshot.model_profile?.providers[0].enabled).toBe(false);
  expect(snapshot.model_profile?.current_model_id).toBe('local/agent');
});

it('preserves backend-verified browser admission without requiring a Desktop bridge or a hostname heuristic', async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith('/settings')) return jsonResponse({ ai: { providers: [] }, auth_capabilities: { openai_chatgpt: { available: true, binding_id: 'native-browser-handoff' } } });
    if (url.endsWith('/accounts')) return jsonResponse({ accounts: {}, saved_accounts: [] });
    throw new Error(`Unexpected request: ${url}`);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'local', envLabel: 'Local', rpc: { ai: {} } as any });
  expect((await adapter.loadSettings()).auth_capabilities?.openai_chatgpt).toEqual({ available: true, binding_id: 'native-browser-handoff' });
  expect(await adapter.loadChatGPTAccounts?.()).toEqual({ accounts: {}, saved_accounts: [] });
});

it('reads complete parent events through the authorized recipient route', async () => {
 const message = '界'.repeat(2700);
 const event = { id: 'event', message };
 fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
  expect(url).toBe('/_redeven_proxy/api/ai/threads/parent%2Fid/subagent-events');
  expect(init?.method).toBe('POST');
  expect(JSON.parse(String(init?.body))).toEqual({ action: 'read', event_id: 'event' });
  return jsonResponse({ events: [event] });
 });
 const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
 await expect(adapter.readParentEvents!('parent/id', { action: 'read', event_id: 'event' })).resolves.toEqual({ events: [event] });
});

it.each([
  [503, 'AI_GOAL_OUTCOME_UNKNOWN', 'unknown'],
  [500, 'INTERNAL_ERROR', 'unknown'],
  [409, 'AI_STORAGE_RESTORED', 'rejected'],
])('preserves Goal outcome recovery for HTTP %s', async (status, code, kind) => {
  fetchMock.mockResolvedValue({ ok: false, status, text: async () => JSON.stringify({ ok: false, error: 'Goal response unavailable', error_code: code }) } as Response);
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  await expect(adapter.manageGoal!({ storage_generation: 'generation', client_request_id: 'same-goal-request', thread_id: 'thread', operation: 'set', expected_version: 0, text: 'Verify result' })).rejects.toMatchObject({ admission_kind: kind, code });
});

it.each([{}, { retained_output: true, offset: 8000 }])('loads saved tool previews through the exact scoped Env App route: %j', async mode => {
  const preview = { tool_name: 'thread_query', inputs: [], rows: [], total: 0, has_more: false };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/_redeven_proxy/api/ai/threads/thread-1/tool-preview');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ turn_id: 'turn-1', run_id: 'run-1', tool_call_id: 'call-1', ...mode });
    return jsonResponse(preview);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  await expect(adapter.loadToolPreview!({ thread_id: 'thread-1', turn_id: 'turn-1', run_id: 'run-1', tool_call_id: 'call-1', ...mode })).resolves.toEqual(preview);
});

it('keeps labels and localized errors live without replacing its adapter', async () => {
  let label = 'First environment';
  let subtitle = 'First subtitle';
  let emptyPrompt = 'First empty prompt';
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', get envLabel() { return label; }, rpc: { ai: {} } as never,
    get copy() { return { currentEnvironment: label, usingCurrentEnvironment: label, missingThreadID: 'Missing thread id.', selectModelBeforeChat: 'Select a model.', failedToCreateChat: 'Failed to create chat.', environmentLocalSubtitle: subtitle, enterMessageBeforeSending: emptyPrompt }; } });
  expect(adapter.runtime.display_name).toBe(label);
  label = 'Renamed environment'; subtitle = 'Localized subtitle'; emptyPrompt = 'Localized empty prompt';
  expect(adapter.runtime.display_name).toBe(label);
  expect(adapter.runtime.subtitle).toBe(subtitle);
  await expect(adapter.launchTurn({ client_request_id: 'empty', prompt: '' })).rejects.toThrow(emptyPrompt);
  expect(fetchMock).not.toHaveBeenCalled();
});


it('previews temporary files through the existing authorized chunk endpoint', async () => {
  fetchMock.mockResolvedValue(jsonResponse({ bytes: btoa('print(1)'), size: 8, next_offset: 8, version: 'v1' }));
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  const controller = new AbortController();
  const blob = await adapter.loadTaskFile!('thread/one', '/state/scratch/helper.py', true, controller.signal);
  expect(await blob.text()).toBe('print(1)');
  expect(blob.type).toBe('text/plain');
  const url = new URL(fetchMock.mock.calls[0][0] as string, 'http://local');
  expect(url.pathname).toBe('/_redeven_proxy/api/ai/threads/thread%2Fone/task-file-content');
  expect(url.searchParams.get('kind')).toBe('working');
  expect(url.searchParams.get('path')).toBe('/state/scratch/helper.py');
  expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
});


it('records conversation downloads in the shell manager with the authorized source', async () => {
  const destination = { label: 'report.txt', canReveal: false, canOpen: false };
  const write = vi.fn(async () => {}), complete = vi.fn(async () => destination);
  const manager = createDownloadManager({ source: createRuntimeDownloadSource(() => null),
    sink: { kind: 'web_file_system', prepare: async () => ({ destination, write, complete, abort: async () => {} }) } });
  fetchMock.mockResolvedValue(jsonResponse({ bytes: btoa('report'), size: 6, next_offset: 6, version: 'v1' }));
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never,
    downloadManager: manager });
  const pending = adapter.downloadTaskFile!('thread/one', '/project/report.txt', false);
  expect(manager.tasks()).toHaveLength(1);
  await pending;
  expect(manager.tasks()[0]).toMatchObject({ status: 'completed', bytesRead: 6, command: { source: { name: 'report.txt' } } });
  expect(write).toHaveBeenCalledOnce(); expect(complete).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/threads/thread%2Fone/task-file-content?'), expect.objectContaining({ signal: expect.any(AbortSignal) }));
});

it('reviews an associated draft before committing coordinated deletion',async()=>{
 const draft={id:'draft-one',title:'Timer',revision:7,lifecycle:'active',workspace_id:'workspace-one',thread_id:'thread-one',created_at:1,updated_at:1};
 fetchMock.mockImplementation(async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/threads/thread-one'))return jsonResponse(draft);
  if(url.endsWith('/drafts/draft-one/delete')){expect(JSON.parse(String(init?.body))).toEqual({revision:7});return jsonResponse({...draft,lifecycle:'deleted'});}
  throw new Error(`Unexpected path ${url}`);
 });
 const adapter=createEnvLocalFlowerSurfaceAdapter({envPublicID:'env_a',envLabel:'Demo',rpc:{ai:{}} as any});
 const review=await adapter.prepareThreadDeletion?.('thread-one');expect(review?.description).toContain('Installed apps are kept');
 expect(fetchMock.mock.calls.every(([,init])=>init?.method!=='POST')).toBe(true);
 // A failed local cache cleanup must not retry the already committed deletion.
 await expect(review?.commit()).resolves.toBeUndefined();
 expect(fetchMock.mock.calls.filter(([url])=>String(url).endsWith('/delete'))).toHaveLength(1);
});
it('falls back to ordinary thread deletion only after authoritative absence',async()=>{
 const adapter=createEnvLocalFlowerSurfaceAdapter({envPublicID:'env_a',envLabel:'Demo',rpc:{ai:{}} as any});
 fetchMock.mockResolvedValue(errorResponse('APP_DRAFT_NOT_FOUND',{},404));await expect(adapter.prepareThreadDeletion?.('ordinary')).resolves.toBeUndefined();
 fetchMock.mockResolvedValue(errorResponse('UNAVAILABLE',{},503));await expect(adapter.prepareThreadDeletion?.('ordinary')).rejects.toThrow();
});


it('submits plugin draft turns over the authenticated environment carrier', async () => {
  const route = '/_redeven_proxy/api/app-creation/drafts/draft-one/turns';
  const carrier = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    return jsonResponse({ client_request_id: body.create?.client_request_id ?? body.client_request_id, thread_id: 'author-thread' });
  });
  releaseTestTransport?.();
  releaseTestTransport = await bindTestSessionHTTP(carrier);
  fetchMock.mockRejectedValue(new Error('Plugin authoring must not use the synthetic Local UI session'));
  const prepare = vi.fn(async () => route);
  const adapter = createEnvLocalFlowerSurfaceAdapter({
    envPublicID: 'env_local', envLabel: 'Environment', rpc: { ai: {} } as never,
    prepareTurnRoute: prepare,
  });
  for (const thread_id of [undefined, 'author-thread']) {
    await expect(adapter.launchTurn({ client_request_id: 'author-' + (thread_id ?? 'new'),
      prompt: 'Create a focus timer', model_id: 'default/agent', thread_id,
    })).resolves.toMatchObject({ thread_id: 'author-thread' });
  }
  expect(carrier).toHaveBeenCalledTimes(2);
  expect(prepare).toHaveBeenCalledWith('author-new', 'default/agent');
  expect(carrier.mock.calls.every(([url]) => url === route)).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
});


it('keeps plugin input and context continuations on the authenticated carrier', async () => {
  const carrier = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ kind: 'accepted', consumed_waiting_prompt_id: 'question', current: { thread_id: 'author-thread', view_version: 2 } }));
  releaseTestTransport?.();
  releaseTestTransport = await bindTestSessionHTTP(carrier);
  fetchMock.mockRejectedValue(new Error('Synthetic session must not replace author execution authority'));
  const adapter = createEnvLocalFlowerSurfaceAdapter({
    envPublicID: 'env_local', envLabel: 'Environment', rpc: { ai: {} } as never,
    prepareTurnRoute: async () => '/_redeven_proxy/api/app-creation/drafts/draft-one/turns',
  });
  await adapter.compactThreadContext!('author-thread', { storage_generation: 'generation', client_request_id: 'compact-author', continue_goal: false });
  await adapter.submitInput({ thread_id: 'author-thread', prompt_id: 'question', answers: { choice: { text: 'Continue' } } });
  expect(carrier.mock.calls.map(call => String(call[0]))).toEqual([
    '/_redeven_proxy/api/ai/threads/author-thread/context/compact',
    '/_redeven_proxy/api/ai/threads/author-thread/input_response',
  ]);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('uploads attachments once through the bound session with honest progress and cancellation', async () => {
  const adapter = createEnvLocalFlowerSurfaceAdapter({envPublicID:'env', envLabel:'Env', rpc:{ai:{}} as never});
  const controller = new AbortController();
  const progress = vi.fn();
  let finish!: (response: Response) => void;
  fetchMock.mockImplementation((_url, init) => new Promise<Response>(resolve => {
    expect(init).toMatchObject({sessionBound:true,signal:controller.signal,method:'POST'});
    expect(new Headers(init.headers).get('Idempotency-Key')).toBe('upload-one');
    expect(init.body).toBeInstanceOf(FormData);
    finish=resolve;
  }));
  const file=new File(['hello'],'notes.txt',{type:'text/plain'});
  const pending=adapter.uploadAttachment!({file,model_id:'model',source:'file',request_id:'upload-one',attempt_id:'attempt-one',capability_revision:'revision',
    staging_scope:{staging_scope_id:'scope',target_id:'turn',capability:'secret',expires_at_unix_ms:Date.now()+60000},
    signal:controller.signal,on_progress:progress});
  await vi.waitFor(()=>expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(progress).toHaveBeenLastCalledWith({attempt_id:'attempt-one',loaded:0,indeterminate:true});
  finish(jsonResponse({attachment_id:'upl_one',display_name:'notes.txt',detected_media_type:'text/plain',size_bytes:5,content_sha256:'a'.repeat(64),logical_locator:'attachment://v1/upl_one/notes.txt'}));
  await expect(pending).resolves.toMatchObject({attachment_id:'upl_one',size_bytes:5});
  expect(progress).toHaveBeenLastCalledWith({attempt_id:'attempt-one',loaded:5,total:5,indeterminate:false});
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('transports frozen message edits and immutable history through scoped HTTP',async()=>{
 const draft={storage_generation:'generation',item_id:'user:old',turn_id:'old',input_fingerprint:'a'.repeat(64),prompt:'old',references:[],reference_ids:[],attachments:[]};
 fetchMock.mockImplementation(async (_url:string,init?:RequestInit)=>jsonResponse(init?.method==='POST'?{accepted:true}:draft));
 const adapter=createEnvLocalFlowerSurfaceAdapter({envPublicID:'env',envLabel:'Environment',rpc:{ai:{}} as never});
 const controller = new AbortController();
 expect(await adapter.prepareMessageEdit!('thread/one', controller.signal)).toEqual(draft);
 expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
 await adapter.loadMessageEditHistory!('thread/one','edit-message:key');
 await adapter.editLastMessage!('thread/one',{client_request_id:'key',storage_generation:'generation',item_id:'user:old',stop_active:true,restore_revision_key:'edit-message:previous',expected_input_fingerprint:draft.input_fingerprint,prompt:'new',retained_attachment_ids:['old-image'],retained_reference_ids:['ref'],attachment_ids:['new-image'],staging_scope:stagingScope('thread/one')});
 expect(fetchMock.mock.calls[0][0]).toBe('/_redeven_proxy/api/ai/threads/thread%2Fone/message-edit');
 expect(fetchMock.mock.calls[1][0]).toBe('/_redeven_proxy/api/ai/threads/thread%2Fone/message-edit?revision_request_key=edit-message%3Akey');
 const [url,init]=fetchMock.mock.calls[2] as [string,RequestInit];
 expect(url).toBe('/_redeven_proxy/api/ai/threads/thread%2Fone/message-edit');expect(init.method).toBe('POST');
 expect(JSON.parse(String(init.body))).toMatchObject({client_request_id:'key',storage_generation:'generation',item_id:'user:old',stop_active:true,restore_revision_key:'edit-message:previous',content:{text:'new',expected_input_fingerprint:draft.input_fingerprint,retained_attachment_ids:['old-image'],retained_reference_ids:['ref'],attachments:[{attachment_id:'new-image'}]}});
 expect(new Headers(init.headers).get('Upload-Staging-Capability')).toBe('secret_thread/one');expect(String(init.body)).not.toContain('secret_thread/one');
});

it('posts a pinned prediction with the composer cancellation signal', async () => {
  const signal = new AbortController().signal;
  const input = { expected_turn_id: 'turn', expected_run_id: 'run', expected_settings_revision: 4 };
  const output = { source_turn_id: 'turn', source_run_id: 'run', suggestion: null };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/_redeven_proxy/api/ai/threads/thread%2Fid/composer-prediction');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(input);
    expect(init?.signal).toBe(signal);
    return jsonResponse(output);
  });
  const adapter = createEnvLocalFlowerSurfaceAdapter({ envPublicID: 'env', envLabel: 'Environment', rpc: { ai: {} } as never });
  await expect(adapter.predictComposer!('thread/id', input, signal)).resolves.toEqual(output);
});
