import { createDownloadManager } from '../../../../internal/envapp/ui_src/src/ui/downloads/createDownloadManager';
import type { DesktopDownloadWriteRequest } from '../../shared/desktopDownloadIPC';
import { modelDirectoryWireFixture } from '../../../../internal/envapp/ui_src/src/test/modelDirectoryWireFixture';
import { resolveFlowerProviderModels } from '../../../../internal/flower_ui/src/settings/modelSelection';
import { freezeSideTurn } from '../../../../internal/flower_ui/src/sideConversation';
import { flowerLiveWireFixture } from '../../../../internal/flower_ui/src/test/flowerLiveWireFixture';
import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { render } from 'solid-js/web';
import { FlowerTurnLauncherPanel, type FlowerTurnLauncherSubmitInput } from '../../../../internal/flower_ui/src/FlowerTurnLauncherWindow';
import type { FlowerTurnLauncherIntent } from '../../../../internal/flower_ui/src/contracts/flowerSurfaceContracts';
import { describe, expect, it, vi } from 'vitest';
import { awaitRuntimeFlowerRead, createRuntimeFlowerReadOwner } from '../../main/runtimeFlowerReadOwner';
import { runtimeFlowerMethodAllowed, runtimeFlowerPath } from '../../main/runtimeFlowerRoutes';
import type { BrowserPackageBridge } from '../../shared/browserPackageIPC';
import type { FlowerBrowserInstallation, FlowerBrowserInstallationSnapshot, FlowerBrowserInstallRequest } from '../../../../internal/flower_ui/src/contracts/flowerSurfaceContracts';

import {
  createLocalEnvironmentFlowerSurfaceAdapter,
  createDesktopFlowerModelReadResource,
  createDesktopDirectoryFavoritesClient,
  launchLocalEnvironmentFlowerTurn,
  prepareLocalEnvironmentFlowerTurnInput,
  mapFlowerSettingsDraftToRuntimeBundle,
  mapRuntimeFlowerSettings,
  type DesktopSettingsBridge,
} from './localEnvironmentFlowerSurfaceAdapter';
import type { RuntimeFlowerRequest, RuntimeFlowerRequestResult } from '../../shared/runtimeFlowerIPC';
import type { RuntimeFlowerStreamEvent, RuntimeFlowerStreamRequest } from '../../shared/runtimeFlowerIPC';
import type { AgentSettingsResponse } from '../../../../internal/envapp/ui_src/src/ui/pages/settings/types';

const stagingScope = (threadID: string) => ({
  staging_scope_id: `staging_${threadID}`,
  target_id: threadID,
  capability: `secret_${threadID}`,
  expires_at_unix_ms: 10_000,
});

function readStatus(isUnread = false, revision = 2, _status = 'idle') {
  return {
    is_unread: isUnread,
    snapshot: { activity_revision: revision },
    read_state: {
      last_seen_activity_revision: isUnread ? Math.max(0, revision - 1) : revision,
    },
  };
}

function settingsResponse(): AgentSettingsResponse {
  return {
    config_path: '/Users/me/.redeven/local-environment/config.json',
    connection: {
      access_point_origin: '',
      environment_id: 'local-environment',
      agent_instance_id: 'agent-local',
      direct: {
        artifact_provisioned: false,
        expires_at_unix_s: 0,
      },
    },
    runtime: { agent_home_dir: '/Users/me/.redeven/local-environment', shell: '/bin/zsh' },
    logging: { log_format: 'plain', log_level: 'info' },
    codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
    permission_policy: null,
    ai: {
      current_model_id: 'default/gpt-4.1',
      providers: [{
        id: 'default',
        type: 'openai_compatible' as const,
      base_url: 'https://api.example.test/v1',
      web_search: { enabled: true, source: 'brave' as const },
      models: [{
          model_name: 'gpt-4.1',
          context_window: 128000,
          max_output_tokens: 16384,
          effective_context_window_percent: 70,
          input_modalities: ['text', 'image'] as const,
        }],
      }],
      permission_type: 'approval_required',
      computer_use_enabled: true,
      auto_update_model_catalog: false,
    },
    ai_secrets: {
      provider_api_key_set: { default: true },
      web_search_provider_api_key_set: { default: true },
    },
  };
}

function threadView(overrides: Record<string, unknown> = {}) {
  return {
    thread_id: 'thread-1',
    title: 'Conversation',
    title_status: 'ready', title_generation: 1,
    model_id: 'default/gpt-4.1',
    run_status: 'idle',
    working_dir: '/workspace/redeven',
    pinned_at_unix_ms: 123,
    created_at_unix_ms: 1,
    updated_at_unix_ms: 2,
    last_message_at_unix_ms: 2,
    last_message_preview: 'hi',
    read_status: readStatus(false),
    ...overrides,
  };
}

function currentView(overrides: Record<string, unknown> = {}) {
  return {
    thread_id: 'thread-1',
    view_version: 1,
    activity: 'idle',
    run_id: 'run-1',
    items: [],
    queue: [],
    interactions: [],
    ...overrides,
  };
}

function detailView(overrides: Record<string, unknown> = {}, currentOverrides: Record<string, unknown> = {}) {
  const thread = threadView(overrides);
  return { thread, current: currentView({ thread_id: thread.thread_id, ...currentOverrides }) };
}

function bridgeFor(handler: (request: RuntimeFlowerRequest) => unknown | Promise<unknown>): DesktopSettingsBridge {
  let settings = settingsResponse();
  let preferences: import('../../../../internal/flower_ui/src/contracts/flowerSurfaceContracts').FlowerConversationPreferences = { revision: 0, reasoning_by_model: {} };
  return {
    ...attachmentBridgeStubs(),
    save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
    requestRuntimeFlower: vi.fn(async (request: RuntimeFlowerRequest) => {
      if (request.path === '/_redeven_proxy/api/ai/conversation_preferences') {
        if (request.method === 'PATCH') {
          const patch = request.body as { expected_revision: number; model_id?: string; working_dir?: string; reasoning?: { model_id: string; selection: import('../../../../internal/flower_ui/src/contracts/flowerSurfaceContracts').FlowerReasoningSelection } };
          expect(patch.expected_revision).toBe(preferences.revision);
          preferences = { ...preferences, ...(patch.model_id ? { model_id: patch.model_id } : {}), ...(patch.working_dir ? { working_dir: patch.working_dir } : {}), revision: preferences.revision + 1,
            reasoning_by_model: { ...preferences.reasoning_by_model, ...(patch.reasoning ? { [patch.reasoning.model_id]: patch.reasoning.selection } : {}) } };
        }
        return { ok: true as const, data: preferences };
      }
      const data = await handler(request);
      if (request.path === '/_redeven_proxy/api/settings') settings = data as AgentSettingsResponse;
      return { ok: true as const, data: request.path.startsWith('/_redeven_proxy/api/ai/models') ? modelDirectoryWireFixture(settings, data as Record<string, unknown>) : data };
    }),
    cancel: vi.fn(),
  };
}

function attachmentBridgeStubs() {
  return {
    cancelRuntimeFlowerRead: vi.fn(),
    load: vi.fn(async () => ({ ok: false as const, error: 'No access fixture' })),
    startRuntimeFlowerStream: vi.fn(async () => ({ ok: true as const, status: 200, content_type: 'text/event-stream' })),
    cancelRuntimeFlowerStream: vi.fn(),
    subscribeRuntimeFlowerStream: vi.fn(() => () => undefined),
    prepareRuntimeFlowerAttachment: vi.fn(async () => ({ ok: false, message: 'not configured' })),
    writeRuntimeFlowerAttachmentChunk: vi.fn(async () => ({ ok: false, message: 'not configured' })),
    commitRuntimeFlowerAttachment: vi.fn(async () => ({ ok: false, failureKind: 'local' as const })),
    cancelRuntimeFlowerAttachment: vi.fn(async () => ({ ok: true, cancelled: true })),
    subscribeRuntimeFlowerAttachmentProgress: vi.fn(() => () => undefined),
    previewRuntimeFlowerAttachment: vi.fn(async () => ({ ok: true })),
  };
}

// Exercise the same read ownership and route boundary as the Desktop main IPC handler.
function bridgeWithMainReadOwnership(bridge: DesktopSettingsBridge): DesktopSettingsBridge {
  const owner = createRuntimeFlowerReadOwner();
  const sender = Object.assign(new EventEmitter(), { id: 1 }) as unknown as WebContents;
  return {
    ...bridge,
    requestRuntimeFlower: vi.fn(async (request: RuntimeFlowerRequest): Promise<RuntimeFlowerRequestResult> => {
      try {
        return await owner.run(sender, request, async signal => {
          const path = runtimeFlowerPath(request.path);
          if (!runtimeFlowerMethodAllowed(path, request.method)) throw new Error('Method is not allowed.');
          return awaitRuntimeFlowerRead(bridge.requestRuntimeFlower(request), signal);
        }, 'document-1');
      } catch (cause) {
        return { ok: false, failureKind: 'local', error: { message: (cause as Error).message } };
      }
    }),
    cancelRuntimeFlowerRead: vi.fn(readID => owner.cancel(sender, readID, 'document-1')),
  };
}

describe('Local Environment Redi surface adapter', () => {
  it('carries the side workspace choice and typed busy response through the same runtime', async () => {
    const bridge = bridgeFor(() => detailView({persistent_side_threads: 'create', side_context_only: true}));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, {runtimeEnvironmentID: 'env-test', sideRuntimeStartedAt: 42});
    const view = await adapter.loadThread('thread-1', new AbortController().signal);
    expect(view.thread.side_context_only).toBe(true);
    const input = {nonce: 'draft', question: 'Explain the terminal output.', storage_generation: '', staging_scope_id: '', passages: [], attachment_ids: []};
    const copy = await freezeSideTurn('thread-1', input);
    const error = {status: 409, code: 'SIDE_PARENT_WORKSPACE_BUSY', message: 'Workspace in use'};
    const request = vi.mocked(bridge.requestRuntimeFlower);
    request.mockResolvedValueOnce({ok: false, failureKind: 'response', error});
    await expect(adapter.sideConversations!.start('thread-1', copy)).rejects.toMatchObject(error);
    const fresh = await freezeSideTurn('thread-1', {...input, context_only: true});
    const receipt = {parent_id: 'thread-1', child_id: 'child', first_turn_ack: {client_request_id: fresh.client_request_id, kind: 'start'}};
    request.mockResolvedValueOnce({ok: true, data: receipt});
    await expect(adapter.sideConversations!.start('thread-1', fresh)).resolves.toEqual(receipt);
    const target = {method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread-1/side/start', environment_id: 'env-test', expected_runtime_started_at_unix_ms: 42};
    expect(request.mock.calls.slice(-2)).toEqual([[{...target, body: copy}], [{...target, body: fresh}]]);
  });

  it('preserves a history observer conflict and reads the snapshot from the same environment without a command', async () => {
    const bridge = bridgeFor(() => detailView());
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'env-selected' });
    const error = { status: 409, code: 'flower_history_observer_unavailable', message: 'Closed observer' };
    vi.mocked(bridge.requestRuntimeFlower).mockResolvedValueOnce({ ok: false, error, failureKind: 'response' });
    const signal = new AbortController().signal;
    const observed = { reading_tail: true, observer_id: 'closed', reading_revision: 1 };
    await expect(adapter.loadHistory!('thread-1', observed, signal)).rejects.toMatchObject(error);
    const snapshot = { reading_tail: true };
    expect((await adapter.loadHistory!('thread-1', snapshot, signal)).thread.thread_id).toBe('thread-1');
    const request = { method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread-1/history', environment_id: 'env-selected', read_id: expect.any(String) };
    expect(vi.mocked(bridge.requestRuntimeFlower).mock.calls).toEqual([[{ ...request, body: observed }], [{ ...request, body: snapshot }]]);
  });

  it('uses the confirmed provider bundle without depending on another settings read', async () => {
    const initial = settingsResponse();
    const settings = { ...initial, ai: { ...initial.ai!, providers: initial.ai!.providers!.map(provider => ({ ...provider, enabled: false })) } };
    const bridge = bridgeFor(request => {
      if (request.path.endsWith('/provider_bundle') && request.method === 'PUT') return { settings, account_sign_outs: [] };
      throw new Error('Read unavailable');
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    const saved = await adapter.saveModelProfile({ model_profile: mapRuntimeFlowerSettings(settings).model_profile! });
    expect(saved.model_profile?.providers[0].enabled).toBe(false);
    expect(saved.model_profile?.current_model_id).toBe(initial.ai!.current_model_id);
    expect(saved.account_sign_outs).toEqual([]);
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledOnce();
  });
  it('removes one local ChatGPT registration and refreshes the settings surface', async () => {
    const requests: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor(request => { requests.push(request); return {}; });
    const onSettingsChanged = vi.fn();
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { onSettingsChanged });
    await adapter.chatGPTAuth!('remove', { scope_id: 'dialog', account_id: 'signed-out-account' });
    expect(requests).toEqual([expect.objectContaining({ method: 'POST', path: '/_redeven_proxy/api/ai/auth/chatgpt/remove', body: { scope_id: 'dialog', account_id: 'signed-out-account' } })]);
    expect(onSettingsChanged).toHaveBeenCalledOnce();
  });
  it('round-trips Responses continuation through settings and provider bundles', () => {
    const base = settingsResponse();
    const settings: AgentSettingsResponse = { ...base, ai: { ...base.ai, providers: [
      { id: 'openai', type: 'openai', responses_continuation: true, models: [{ model_name: 'gpt-5-mini' }] },
    ] } };
    const snapshot = mapRuntimeFlowerSettings(settings);
    expect(snapshot.model_profile!.providers[0].responses_continuation).toBe(true);
    const bundle = mapFlowerSettingsDraftToRuntimeBundle({ model_profile: snapshot.model_profile! });
    expect(bundle.model_profile.providers[0].responses_continuation).toBe(true);
  });

  it('round-trips DeepSeek Fetch through settings and provider bundles', () => {
    const base = settingsResponse();
    const settings: AgentSettingsResponse = { ...base, ai: { ...base.ai, providers: [
      { id: 'deepseek', type: 'deepseek', web_fetch: {source:'deepseek'}, web_search:{enabled:false,source:'native'}, models: [{ model_name: 'deepseek-flash' }] },
    ] } };
    const snapshot = mapRuntimeFlowerSettings(settings);
    expect(snapshot.model_profile!.providers[0].web_fetch).toEqual({source:'deepseek'});
    const bundle = mapFlowerSettingsDraftToRuntimeBundle({ model_profile: snapshot.model_profile! });
    expect(bundle.model_profile.providers[0].web_fetch).toEqual({source:'deepseek'});
  });

  it('uses backend model defaults from settings while model IPC is unavailable', async () => {
    const directory = { provider_defaults: { openai_compatible: [{ model_name: 'gpt-4.1', context_window: 128000 }] },
      provider_catalogs: { default: [{ model_name: 'gpt-4.1', context_window: 128000 }] },
      models: [{ id: 'default/gpt-4.1', source: 'runtime_config' as const, provider_id: 'default', model_name: 'gpt-4.1', state: 'ready' as const }],
      sources: [{ id: 'default', kind: 'runtime_config' as const, state: 'ready' as const }],
    };
    const bridge = bridgeFor(request => {
      if (request.path === '/_redeven_proxy/api/settings') return { ...settingsResponse(), ai_models: { current_model: 'default/gpt-4.1', directory } };
      throw new Error('Model IPC is offline.');
    });
    const surfaceAdapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    const snapshot = await surfaceAdapter.loadSettings();
    expect(snapshot.model_directory?.models[0].state).toBe('ready');
    expect(snapshot.model_profile?.providers[0].model_defaults?.[0].context_window).toBe(128000);
    expect((await surfaceAdapter.loadModelDirectory!(true)).models[0].state).toBe('ready');
    expect(snapshot.defaults.auto_update_model_catalog).toBe(false);
  });

  it('keeps a slow model read owned and rejects its completion after invalidation', async () => {
    let finish!: (value: unknown) => void;
    let scope = 'first';
    const bridge = bridgeWithMainReadOwnership(bridgeFor(request => {
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      return new Promise(resolve => { finish = resolve; });
    }));
    const resource = createDesktopFlowerModelReadResource(bridge, () => scope);
    const pending = resource.loadDirectory();
    const rejected = expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    scope = 'replacement'; resource.invalidate();
    finish({ current_model: 'old/model', directory: { models: [], sources: [] } });
    await rejected;
    expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalled();
  });

  it('updates runtime copy without replacing the adapter or transport', () => {
    let label = 'Local Environment';
    let subtitle = 'Local workspace';
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridgeFor(() => undefined), {
      get runtimeDisplayName() { return label; },
      get runtimeSubtitle() { return subtitle; },
    });
    const transport = adapter.connectLiveStream;
    expect(adapter.runtime.display_name).toBe(label);
    label = 'Updated environment';
    subtitle = 'Updated workspace';
    expect(adapter.runtime.display_name).toBe(label);
    expect(adapter.runtime.subtitle).toBe(subtitle);
    expect(adapter.connectLiveStream).toBe(transport);
  });

  it('refreshes dynamic catalogs without enabling new models or losing missing selections', async () => {
    for (const type of ['ollama', 'openrouter'] as const) {
      const base = settingsResponse();
      const settings: AgentSettingsResponse = { ...base, ai: { ...base.ai, current_model_id: 'dynamic/agent', providers: [{
        id: 'dynamic', type, base_url: 'http://localhost:11434/v1', models: [], model_selection: { selected_models: ['agent'] },
      }] } };
      let available = true;
      const bridge = bridgeFor((request) => {
        if (request.path === '/_redeven_proxy/api/settings') return settings;
        if (request.path.startsWith('/_redeven_proxy/api/ai/models')) {
          return { current_model: 'dynamic/agent', directory: { models: [{
            id: 'dynamic/agent', label: 'Agent', source: 'runtime_config', provider_id: 'dynamic', provider_type: type, model_name: 'agent',
            state: available ? 'ready' : 'unavailable', quantization: 'Q8_0', alias_group: 'digest',
          }], sources: [{ id: 'dynamic', kind: 'runtime_config', state: 'ready' }] } };
        }
        throw new Error(`Unexpected request ${request.path}`);
      });
      const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
      await adapter.loadSettings();
      await adapter.loadModelDirectory!();
      const initial = await adapter.loadSettings();
      expect(initial.model_directory?.models[0].state).toBe('ready');
      expect((await adapter.loadModelDirectory!()).models).toEqual([expect.objectContaining({ model_name: 'agent', alias_group: 'digest', quantization: 'Q8_0', state: 'ready' })]);
      available = false;
      expect((await adapter.loadModelDirectory!(true)).models[0].state).toBe('unavailable');
      const missing = await adapter.loadSettings();
      const bundle = mapFlowerSettingsDraftToRuntimeBundle({ model_profile: { ...missing.model_profile!, providers: missing.model_profile!.providers.map(provider => ({ ...provider, models: resolveFlowerProviderModels(provider) })) } });
      expect(bundle.model_profile.providers[0].model_selection?.selected_models).toEqual(['agent']);
      available = true;
      expect((await adapter.loadModelDirectory!(true)).models[0].state).toBe('ready');
    }
  });

  it('preserves scoped SVG bytes and typed preview rejections through the bridge', async () => {
    const bytes = new Uint8Array(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><text>Label</text></svg>'));
    const bridge = bridgeFor(() => ({ bytes, mime_type: 'image/svg+xml' }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'environment_files' });
    const input = { path: '/workspace/overview #1.svg', signal: new AbortController().signal };
    const blob = await adapter.loadMessageFile!(input);
    expect(blob.type).toBe('image/svg+xml');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledWith(expect.objectContaining({
      path: '/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Foverview+%231.svg&preview=1',
    }));
    for (const [status, code] of [[413, 'svg_preview_too_large'], [415, 'svg_preview_unsupported']] as const) {
      vi.mocked(bridge.requestRuntimeFlower).mockResolvedValueOnce({ ok: false, failureKind: 'response', error: { status, code, message: 'Unavailable' } });
      await expect(adapter.loadMessageFile!(input)).rejects.toMatchObject({ status, code });
    }
  });

  it('defers large inline files and reads a requested log section in the original environment', async () => {
    const bridge = bridgeFor(() => ({offset: 2 << 20, size: (2 << 20) + 4, text:'tail'}));
    const load = createLocalEnvironmentFlowerSurfaceAdapter(bridge, {runtimeEnvironmentID:'environment_files'}).loadMessageFile!;
    const signal = new AbortController().signal;
    vi.mocked(bridge.requestRuntimeFlower).mockResolvedValueOnce({ok:false, failureKind:'response', error:{
      status:413, message:'Open to preview', code:'html_preview_deferred', data:{size:3 << 20},
    }});
    await expect(load({path:'/report.html', signal, inline:true})).rejects.toMatchObject({data:{size:3 << 20},code:'html_preview_deferred'});
    expect(bridge.requestRuntimeFlower).toHaveBeenLastCalledWith(expect.objectContaining({path:'/_redeven_proxy/api/fs/file?path=%2Freport.html&preview=1&inline=1'}));
    const result = await load({path:'/app.log',signal,offset:2 << 20});
    expect(result.textPage?.offset).toBe(2 << 20);
    expect(await result.text()).toBe('tail');
    expect(bridge.requestRuntimeFlower).toHaveBeenLastCalledWith(expect.objectContaining({
      path:'/_redeven_proxy/api/fs/file?path=%2Fapp.log&preview=1&text_offset=2097152',environment_id:'environment_files', read_id:expect.any(String),
    }));
  });

  it('loads local media through the bounded preview route and honors cancellation', async () => {
    const bytes = new Uint8Array([0, 128, 255]);
    const bridge = bridgeFor(() => ({ bytes, mime_type: 'video/mp4' }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'environment_files' });
    const controller = new AbortController();
    const blob = await adapter.loadMessageFile!({ path: '/project/a b.mp4', signal: controller.signal });
    expect(blob.type).toBe('video/mp4');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledWith({ method: 'GET', path: '/_redeven_proxy/api/fs/file?path=%2Fproject%2Fa+b.mp4&preview=1', environment_id: 'environment_files', read_id: expect.any(String) });
    controller.abort();
    await expect(adapter.loadMessageFile!({ path: '/project/a b.mp4', signal: controller.signal })).rejects.toThrow();
  });

  it.each(['image/png', 'text/plain', 'application/pdf'])('loads admitted %s attachments through the exact runtime bridge', async mimeType => {
    const bytes = new Uint8Array([0, 128, 255]);
    const bridge = bridgeFor(() => ({ bytes, mime_type: mimeType }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'environment_1' });
    const controller = new AbortController();
    const input = { url: '/_redeven_proxy/api/ai/uploads/upl_preview?thread_id=thread_1&turn_id=turn_1', signal: controller.signal };
    const blob = await adapter.loadMessageAttachment!(input);
    expect(blob.type).toBe(mimeType);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledExactlyOnceWith({ method: 'GET', path: `${input.url}&preview=1`, environment_id: 'environment_1', read_id: expect.any(String) });
    controller.abort();
    await expect(adapter.loadMessageAttachment!(input)).rejects.toThrow();
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledTimes(1);
  });
  it('sends relative pin moves through the runtime bridge without loading detail', async () => {
    const pin = { thread_id: 'thread/source', pinned_at_unix_ms: 10, pin_rank: 3, settings_revision: 20 };
    const bridge = bridgeFor(() => ({ pins: [pin] }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    const input = { anchor_thread_id: 'thread/anchor', placement: 'after' as const };
    expect(await adapter.movePinnedThread!('thread/source', input)).toEqual([{ thread_id: pin.thread_id, pinned_at_ms: 10, pin_rank: 3, settings_revision: 20 }]);
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledExactlyOnceWith({ method: 'PATCH', path: '/_redeven_proxy/api/ai/threads/thread%2Fsource/pin-position', body: input });
  });
  it('limits JPEG transport to transient native frames and keeps remote preferences separate', async () => {
    const bridge = bridgeFor(() => ({ bytes: new Uint8Array([255, 216, 255]), mime_type: 'image/jpeg' }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    const input = { thread_id: 'thread-1', target_id: 'macos-window-one', viewer_revision: 2, sequence: 10,
      resource_ref: 'computer://macos-window-one/' + 'a'.repeat(64), sha256: 'a'.repeat(64), signal: new AbortController().signal };
    expect((await adapter.loadComputerFrame!(input)).type).toBe('image/jpeg');
    await expect(adapter.loadComputerFrame!({ ...input, viewer_revision: undefined })).rejects.toThrow();
    await expect(adapter.loadComputerFrame!({ ...input, target_id: 'browser-main' })).rejects.toThrow();
    expect(createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'remote' }).nativePreview).toBeUndefined();
  });
  it('loads computer media through the Desktop runtime bridge', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const bridge = bridgeFor(() => ({ bytes, mime_type: 'image/png' }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    expect(adapter.loadComputerFrame).toBeTypeOf('function');
    const blob = await adapter.loadComputerFrame!({ thread_id: 'thread-1', target_id: 'browser-main',
      resource_ref: `computer://browser-main/${'a'.repeat(64)}`, sha256: 'a'.repeat(64), signal: new AbortController().signal });
    expect(blob.type).toBe('image/png');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledWith({ method: 'GET',
      path: `/_redeven_proxy/api/ai/threads/thread-1/computer-media/browser-main/${'a'.repeat(64)}` });
  });
  it('streams live events through Desktop IPC without the removed long-poll route', async () => {
    let streamListener: ((event: RuntimeFlowerStreamEvent) => void) | undefined;
    const startRuntimeFlowerStream = vi.fn(async (request: RuntimeFlowerStreamRequest) => {
      queueMicrotask(() => {
        const data = flowerLiveWireFixture({ schema_version: 3, kind: 'ready', baseline_complete: true })[0]!.data;
        streamListener?.({ stream_id: request.stream_id, kind: 'chunk', chunk: new TextEncoder().encode(`data: ${data}\n\n`) });
        streamListener?.({ stream_id: request.stream_id, kind: 'end' });
      });
      return { ok: true as const, status: 200, content_type: 'text/event-stream' };
    });
    const bridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(),
      startRuntimeFlowerStream,
      subscribeRuntimeFlowerStream: vi.fn((listener) => {
        streamListener = listener;
        return () => { streamListener = undefined; };
      }),
      cancel: vi.fn(),
    };
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    const controller = new AbortController();
    const frames = [];
    for await (const frame of adapter.connectLiveStream!({ signal: controller.signal })) frames.push(frame);

    expect(frames).toEqual([{
      schema_version: 3,
      kind: 'ready', baseline_complete: true,
    }]);
    expect(startRuntimeFlowerStream).toHaveBeenCalledWith(expect.objectContaining({
      path: '/_redeven_proxy/api/ai/flower/stream',
    }));
  });

  it('delivers each current update before the Desktop IPC stream ends', async () => {
    let listener: ((event: RuntimeFlowerStreamEvent) => void) | undefined;
    let id = '';
    const bridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(), cancel: vi.fn(),
      startRuntimeFlowerStream: vi.fn(async request => {
        id = request.stream_id;
        return { ok: true as const, status: 200, content_type: 'text/event-stream' };
      }),
      subscribeRuntimeFlowerStream: vi.fn(receive => { listener = receive; return () => { listener = undefined; }; }),
    };
    const controller = new AbortController();
    const iterator = createLocalEnvironmentFlowerSurfaceAdapter(bridge).connectLiveStream!({ signal: controller.signal })[Symbol.asyncIterator]();
    const first = iterator.next();
    await vi.waitFor(() => expect(id).not.toBe(''));
    for (let index = 0; index < 3; index++) {
      const next = index ? iterator.next() : first;
      const value = { schema_version: 3, kind: 'thread.batch', thread_id: 'thread-1', current: {
        thread_id: 'thread-1', view_version: index + 1, activity: 'active', turn_id: 'turn', run_id: 'run',
        queue: [], interactions: [], items: [{ id: 'reply', kind: 'assistant', ordinal: 1, turn_id: 'turn', run_id: 'run', live: true, text: 'Live reply '.repeat(index + 1) }],
      } };
      for (const frame of flowerLiveWireFixture(value, `update-${index}`)) {
        listener?.({ stream_id: id, kind: 'chunk', chunk: new TextEncoder().encode(`data: ${frame.data}\n\n`) });
      }
      expect(await next).toEqual({ done: false, value });
      expect(listener).toBeDefined();
    }
    listener?.({ stream_id: id, kind: 'end' });
    expect((await iterator.next()).done).toBe(true);
    expect(listener).toBeUndefined();
  });

  it('keeps a silent Desktop stream alive on heartbeats and detects a stalled stream', async () => {
    vi.useFakeTimers();
    let listener: ((event: RuntimeFlowerStreamEvent) => void) | undefined;
    let id = '';
    const bridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(), cancel: vi.fn(),
      startRuntimeFlowerStream: vi.fn(async request => {
        id = request.stream_id;
        return { ok: true as const, status: 200, content_type: 'text/event-stream' };
      }),
      subscribeRuntimeFlowerStream: vi.fn(receive => { listener = receive; return () => { listener = undefined; }; }),
    };
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    const iterator = createLocalEnvironmentFlowerSurfaceAdapter(bridge)
      .connectLiveStream!({ signal: new AbortController().signal })[Symbol.asyncIterator]();
    try {
      const pending = iterator.next();
      await vi.waitFor(() => expect(id).not.toBe(''));
      let settled = false;
      void pending.then(() => { settled = true; }, () => { settled = true; });
      visibility.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(settled).toBe(false);
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(30_000);
      listener?.({ stream_id: id, kind: 'chunk', chunk: new TextEncoder().encode(': heartbeat\n\n') });
      await vi.advanceTimersByTimeAsync(55_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(5_001);
      await expect(pending).rejects.toMatchObject({ code: 'flower_live_watchdog_timeout' });
      expect(listener).toBeUndefined();
    } finally {
      await iterator.return?.();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('surfaces an explicit synchronization error from Desktop IPC and closes its reader', async () => {
    let listener: ((event: RuntimeFlowerStreamEvent) => void) | undefined;
    let streamID = '';
    const bridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(), cancel: vi.fn(),
      startRuntimeFlowerStream: vi.fn(async (request) => {
        streamID = request.stream_id;
        return { ok: true as const, status: 200, content_type: 'text/event-stream' };
      }),
      subscribeRuntimeFlowerStream: vi.fn((receive) => { listener = receive; return () => { listener = undefined; }; }),
    };
    const iterator = createLocalEnvironmentFlowerSurfaceAdapter(bridge).connectLiveStream!({ signal: new AbortController().signal })[Symbol.asyncIterator]();
    const pending = iterator.next();
    await vi.waitFor(() => expect(streamID).not.toBe(''));
    listener?.({ stream_id: streamID, kind: 'chunk', chunk: new TextEncoder().encode('event: error\ndata: {"code":"flower_live_sync_error"}\n\n') });
    await expect(pending).rejects.toMatchObject({ code: 'flower_live_sync_error' });
    expect(listener).toBeUndefined();
  });

  it('creates and releases attachment staging scopes without putting capabilities in URL or body', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const requestRuntimeFlower = vi.fn(async (request: RuntimeFlowerRequest) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/ai/upload-staging-scopes') {
        return {
          ok: true as const,
          data: {
            staging_scope_id: 'staging_thread-staged',
            target_id: 'thread-staged',
            expires_at_unix_ms: 123_456,
          },
          stagingCapability: 'secret-from-response-header',
        };
      }
      if (request.path === '/_redeven_proxy/api/ai/upload-staging-scopes/staging_thread-staged') {
        return { ok: true as const, data: null };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const bridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower,
      cancel: vi.fn(),
    };
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    const scope = await adapter.createAttachmentStagingScope?.('thread-staged');
    expect(scope).toEqual({
      staging_scope_id: 'staging_thread-staged',
      target_id: 'thread-staged',
      capability: 'secret-from-response-header',
      expires_at_unix_ms: 123_456,
    });
    await adapter.releaseAttachmentStagingScope?.(scope!);

    expect(calls[0]).toEqual({
      method: 'POST',
      path: '/_redeven_proxy/api/ai/upload-staging-scopes',
      body: { target_id: 'thread-staged' },
    });
    expect(calls[1]).toEqual({
      method: 'DELETE',
      path: '/_redeven_proxy/api/ai/upload-staging-scopes/staging_thread-staged',
      staging_scope_id: 'staging_thread-staged',
      staging_capability: 'secret-from-response-header',
    });
    expect(JSON.stringify(calls[0])).not.toContain('secret-from-response-header');
    expect(calls[1]?.path).not.toContain('secret-from-response-header');
    expect(calls[1]).not.toHaveProperty('body');
  });

  it('rejects attachment staging responses that target another thread', async () => {
    const bridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(async () => ({
        ok: true as const,
        data: {
          staging_scope_id: 'staging_wrong',
          thread_id: 'thread-other',
          expires_at_unix_ms: 123_456,
        },
        stagingCapability: 'secret-from-response-header',
      })),
      cancel: vi.fn(),
    };

    await expect(createLocalEnvironmentFlowerSurfaceAdapter(bridge)
      .createAttachmentStagingScope?.('thread-requested')).rejects.toThrow('invalid');
  });

  it('maps runtime settings to the shared Redi snapshot without dropping model metadata', () => {
    const snapshot = mapRuntimeFlowerSettings(settingsResponse());

    expect(snapshot.defaults.computer_use_enabled).toBe(true);
    expect(snapshot.defaults.auto_update_model_catalog).toBe(false);
    expect(snapshot.model_profile?.providers[0].models[0]).toEqual({
      model_name: 'gpt-4.1',
      context_window: 128000,
      max_output_tokens: 16384,
      effective_context_window_percent: 70,
      input_modalities: ['text', 'image'],
    });
    expect(snapshot.provider_secrets).toEqual([{
      provider_id: 'default',
      provider_api_key_configured: true,
      web_search_api_key_configured: true,
    }]);
  });

  it('exposes the computer-use setting through the Desktop runtime route', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor(async (request) => {
      calls.push(request);
      if (request.method === 'GET' && request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      return {};
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await adapter.saveComputerUseEnabled?.(false);

    expect(calls[0]).toEqual({ method: 'PUT', path: '/_redeven_proxy/api/ai/computer_use', body: { enabled: false } });
    expect(calls.some((request) => request.method === 'GET' && request.path === '/_redeven_proxy/api/settings')).toBe(true);
  });

  it('exposes the opt-in model catalog update setting through the Desktop runtime route', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor(async (request) => {
      calls.push(request);
      if (request.method === 'GET' && request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      return {};
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await adapter.saveAutoUpdateModelCatalog?.(true);

    expect(calls[0]).toEqual({ method: 'PUT', path: '/_redeven_proxy/api/ai/model_catalog_auto_update', body: { enabled: true } });
  });

  it('builds provider bundle updates for the runtime gateway', () => {
    const draft = {
      model_profile: {
        ...mapRuntimeFlowerSettings(settingsResponse()).model_profile!,
        providers: [{
          ...mapRuntimeFlowerSettings(settingsResponse()).model_profile!.providers[0],
          provider_api_key: 'sk-test',
          web_search_api_key: 'brave-test',
        }],
      },
    };

    expect(mapFlowerSettingsDraftToRuntimeBundle(draft)).toMatchObject({
      model_profile: {
        current_model_id: 'default/gpt-4.1',
        providers: [{ id: 'default', models: [{ model_name: 'gpt-4.1' }] }],
      },
      provider_api_key_patches: [{ provider_id: 'default', api_key: 'sk-test' }],
      web_search_provider_key_patches: [{ provider_id: 'default', api_key: 'brave-test' }],
    });
  });

  it('sends null secret patches when the settings draft clears provider keys', () => {
    const draft = {
      model_profile: {
        ...mapRuntimeFlowerSettings(settingsResponse()).model_profile!,
        providers: [{
          ...mapRuntimeFlowerSettings(settingsResponse()).model_profile!.providers[0],
          provider_api_key: null,
          web_search_api_key: null,
        }],
      },
    };

    expect(mapFlowerSettingsDraftToRuntimeBundle(draft)).toMatchObject({
      provider_api_key_patches: [{ provider_id: 'default', api_key: null }],
      web_search_provider_key_patches: [{ provider_id: 'default', api_key: null }],
    });
  });

  it('maps runtime threads to runtime ownership metadata', async () => {
    const surface = createLocalEnvironmentFlowerSurfaceAdapter(bridgeFor(() => ({ threads: [threadView()] })));
    const mapped = (await surface.listThreads())[0];

    expect(mapped).toMatchObject({
      thread_id: 'thread-1',
      title_status: 'ready', title_generation: 1,
      home_runtime_id: 'env:local-environment',
      home_runtime_kind: 'local_environment',
      source_label: 'Local Environment',
      target_labels: ['Local Environment'],
    });
    expect(mapped.read_status.is_unread).toBe(false);
  });

  it('maps runtime run_error_code into shared thread error metadata', async () => {
    const mapped = (await createLocalEnvironmentFlowerSurfaceAdapter(bridgeFor(() => ({ threads: [threadView({
      run_status: 'failed',
      run_error_code: 'provider_auth_failed',
      run_error: 'The selected AI provider rejected the saved credentials.',
    })] }))).listThreads())[0];

    expect(mapped.status).toBe('failed');
    expect(mapped.error).toEqual({
      code: 'provider_auth_failed',
      message: 'The selected AI provider rejected the saved credentials.',
    });

    const interrupted = (await createLocalEnvironmentFlowerSurfaceAdapter(bridgeFor(() => ({ threads: [threadView({
      run_status: 'canceled',
      run_error_code: 'runtime_restarted',
      run_error: 'The local runtime restarted before this reply finished.',
    })] }))).listThreads())[0];
    expect(interrupted.status).toBe('canceled');
    expect(interrupted.error).toEqual({
      code: 'runtime_restarted',
      message: 'The local runtime restarted before this reply finished.',
    });
  });

  it('freezes configured defaults when Ask Redi has no personal record', async () => {
    const bridge = bridgeFor(request => {
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/fs/path_context') return { agent_home_path_abs: '/home/agent', default_root_id: 'home', roots: [{ id: 'home', path_abs: '/home/agent' }] };
      throw new Error(`unexpected path: ${request.path}`);
    });
    const prepared = await prepareLocalEnvironmentFlowerTurnInput(bridge, { client_request_id: 'default-memory', prompt: 'hello' });
    expect(prepared).toMatchObject({ model_id: 'default/gpt-4.1', working_dir: '', permission_type: 'approval_required', reasoning_selection: { level: 'default' } });
    expect(vi.mocked(bridge.requestRuntimeFlower).mock.calls.every(([request]) => request.method === 'GET')).toBe(true);
  });

  it('freezes all Ask Redi preferences across an unknown-admission retry without writing one-shot overrides', async () => {
    const bodies: unknown[] = [];
    const baseBridge = bridgeFor(request => {
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      throw new Error(`unexpected path: ${request.path}`);
    });
    const bridge: DesktopSettingsBridge = { ...baseBridge, requestRuntimeFlower: vi.fn(async request => {
      if (request.method !== 'POST' || request.path !== '/_redeven_proxy/api/ai/turns') return baseBridge.requestRuntimeFlower(request);
      bodies.push(request.body);
      if (bodies.length === 1) return { ok: false as const, failureKind: 'transport_unknown' as const, error: { code: 'runtime_flower_transport_error', message: 'response lost' } };
      return { ok: true as const, data: { client_request_id: 'retry-memory', thread_id: 'th_retry', current: currentView({ thread_id: 'th_retry' }) } };
    }) };
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    await adapter.saveConversationPreferences!({ model_id: 'default/gpt-5.4', working_dir: '/remembered', reasoning: { model_id: 'default/gpt-5.4', selection: { level: 'default', budget_tokens: 4096 } } });
    const prepared = await prepareLocalEnvironmentFlowerTurnInput(bridge, { client_request_id: 'retry-memory', prompt: 'hello', working_dir: '/one-shot' });
    await expect(launchLocalEnvironmentFlowerTurn(bridge, prepared)).rejects.toMatchObject({ failureKind: 'transport_unknown' });
    await adapter.saveConversationPreferences!({ model_id: 'default/gpt-4.1', working_dir: '/changed', reasoning: { model_id: 'default/gpt-5.4', selection: { level: 'off' } } });
    await launchLocalEnvironmentFlowerTurn(bridge, prepared);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[1]).toMatchObject({ model: 'default/gpt-5.4', create: { model_id: 'default/gpt-5.4', working_dir: '/one-shot', reasoning_selection: { level: 'default', budget_tokens: 4096 } } });
    expect((await adapter.loadSettings()).conversation_preferences?.working_dir).toBe('/changed');
  });

  it('uses personal model memory for standalone launches without persisting one-shot launch overrides', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor(request => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/ai/turns') return {
        client_request_id: 'client-memory', thread_id: 'th_memory',
        current: currentView({ thread_id: 'th_memory', activity: 'active', turn_id: 'turn-memory' }),
      };
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    await adapter.saveConversationPreferences!({ model_id: 'default/gpt-5.4' });
    await launchLocalEnvironmentFlowerTurn(bridge, { client_request_id: 'client-memory', prompt: 'hello', working_dir: '/one-shot' });
    expect(calls.find(call => call.path === '/_redeven_proxy/api/ai/turns')?.body).toMatchObject({
      model: 'default/gpt-5.4', create: { model_id: 'default/gpt-5.4', working_dir: '/one-shot' },
    });
    expect(vi.mocked(bridge.requestRuntimeFlower).mock.calls.filter(([request]) => request.method === 'PATCH' && request.path.endsWith('/conversation_preferences'))).toHaveLength(1);
  });

  it('loads settings and threads, then returns the immediate typed current view from Send', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeWithMainReadOwnership(bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1', models: [{ id: 'default/gpt-4.1' }] };
      if (request.path === '/_redeven_proxy/api/ai/threads?limit=25') return { threads: [threadView()] };
      if (request.path === '/_redeven_proxy/api/ai/turns') {
        return {
          client_request_id: 'client_desktop-message',
          thread_id: 'th_desktop_new',
          current: currentView({ thread_id: 'th_desktop_new', activity: 'active', turn_id: 'turn-1' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await adapter.loadSettings();
    await adapter.listThreads();
    const receipt = await adapter.launchTurn({
      client_request_id: 'client_desktop-message',
      staging_scope: stagingScope('client_desktop-message'),
      prompt: 'hello',
      working_dir: '/Volumes/team/redeven',
    });

    expect(receipt).toEqual({
      client_request_id: 'client_desktop-message',
      thread_id: 'th_desktop_new',
      current: currentView({ thread_id: 'th_desktop_new', activity: 'active', turn_id: 'turn-1' }),
    });
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /_redeven_proxy/api/settings',
      'GET /_redeven_proxy/api/ai/models?mode=baseline',
      'GET /_redeven_proxy/api/ai/threads?limit=25',
      'POST /_redeven_proxy/api/ai/turns',
    ]);
    expect(calls.find((call) => call.path === '/_redeven_proxy/api/ai/turns')?.body).toMatchObject({
      staging_scope_id: 'staging_client_desktop-message',
      model: 'default/gpt-4.1',
      input: { text: 'hello', attachments: [] },
      options: {},
      create: { client_request_id: 'client_desktop-message', title: '', model_id: 'default/gpt-4.1', working_dir: '/Volumes/team/redeven' },
    });
    expect(calls.at(-1)).toMatchObject({
      staging_scope_id: 'staging_client_desktop-message',
      staging_capability: 'secret_client_desktop-message',
    });
  });

  it.each(['retry', 'close'])('keeps an explicitly failed Welcome preflight recoverable via %s', async recovery => {
    const calls: RuntimeFlowerRequest[] = [];
    let failSettings = true;
    const bridge = bridgeWithMainReadOwnership(bridgeFor(request => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/settings') {
        if (failSettings) { failSettings = false; throw new Error('Runtime temporarily unavailable.'); }
        return settingsResponse();
      }
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path !== '/_redeven_proxy/api/ai/turns') throw new Error(`Unexpected path: ${request.path}`);
      return {
        client_request_id: request.body && (request.body as { create?: { client_request_id?: string } }).create?.client_request_id,
        thread_id: 'thread-retried',
        current: currentView({ thread_id: 'thread-retried', activity: 'active', turn_id: 'turn-retried' }),
      };
    }));
    const intent: FlowerTurnLauncherIntent = {
      id: 'desktop-launcher-recovery', source_surface: 'file_preview', initial_prompt: 'Keep this message',
      suggested_working_dir: '/workspace/redeven', context_items: [], notes: [],
    };
    const onClose = vi.fn();
    const onSubmit = async (input: FlowerTurnLauncherSubmitInput) => {
      const prepared = await prepareLocalEnvironmentFlowerTurnInput(bridge, {
        client_request_id: input.client_request_id, prompt: input.prompt, working_dir: '/workspace/redeven',
      });
      await launchLocalEnvironmentFlowerTurn(bridge, prepared);
    };
    const dispose = render(() => <FlowerTurnLauncherPanel open intent={intent} onClose={onClose} onSubmit={onSubmit} />, document.body);
    try {
      const send = () => document.querySelector<HTMLButtonElement>('[data-testid="flower-turn-launcher-inline-send"]')!.click();
      send();
      await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('Runtime temporarily unavailable.'));
      expect(document.querySelector('textarea')).toMatchObject({ value: 'Keep this message', disabled: false });
      expect(document.querySelector<HTMLButtonElement>('[data-testid="flower-turn-launcher-inline-send"]')?.disabled).toBe(false);
      expect(onClose).not.toHaveBeenCalled();
      expect(calls.filter(call => call.path === '/_redeven_proxy/api/ai/turns')).toHaveLength(0);

      const close = [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'Close');
      expect(close?.disabled).toBe(false);
      if (recovery === 'close') {
        close?.click();
        expect(onClose).toHaveBeenCalledOnce();
      } else {
        send();
        await vi.waitFor(() => expect(calls.filter(call => call.path === '/_redeven_proxy/api/ai/turns')).toHaveLength(1));
        expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { input: { text: 'Keep this message' } } });
        expect(calls.at(-1)?.read_id).toBeUndefined();
        await vi.waitFor(() => expect(document.querySelector<HTMLButtonElement>('[data-testid="flower-turn-launcher-inline-send"]')?.disabled).toBe(false));
        expect(document.querySelector('[role="alert"]')).toBeNull();
      }
    } finally {
      dispose();
      document.body.innerHTML = '';
    }
  });

  it('cancels settings, model directory, and conversation preference GETs through the read bridge', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const transport = bridgeFor(() => undefined);
    vi.mocked(transport.requestRuntimeFlower).mockImplementation(request => {
      calls.push(request);
      return new Promise(() => {});
    });
    const bridge = bridgeWithMainReadOwnership(transport);
    const resource = createDesktopFlowerModelReadResource(bridge, () => 'read-cancellation');
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { modelReadResource: resource });
    const controller = new AbortController();
    const loading = adapter.loadSettings!(false, controller.signal);
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls.map(({ method, path, read_id }) => ({ method, path, read_id }))).toEqual([
      { method: 'GET', path: '/_redeven_proxy/api/settings', read_id: expect.any(String) },
      { method: 'GET', path: '/_redeven_proxy/api/ai/models?mode=baseline', read_id: expect.any(String) },
      { method: 'GET', path: '/_redeven_proxy/api/ai/conversation_preferences', read_id: expect.any(String) },
    ]);

    controller.abort();
    resource.invalidate();
    await expect(loading).rejects.toMatchObject({ name: 'AbortError' });
    expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledTimes(3);
    expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledWith(calls[0]!.read_id);
    expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledWith(calls[1]!.read_id);
    expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledWith(calls[2]!.read_id);
  });

  it('accepts a new-thread receipt while canonical detail is still unavailable', async () => {
    const bridge = bridgeFor((request) => {
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/ai/turns') {
        return {
          client_request_id: 'client-new',
          thread_id: 'thread-new',
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      client_request_id: 'client-new',
      prompt: 'send once',
    })).resolves.toEqual({
      client_request_id: 'client-new',
      thread_id: 'thread-new',
    });
  });

  it('rejects an acceptance receipt that changes the echoed client request identity', async () => {
    const bridge = bridgeFor((request) => {
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') {
        return {
          client_request_id: 'client-other',
          thread_id: 'thread-existing',
          current: currentView({ thread_id: 'thread-existing', activity: 'active', turn_id: 'turn-other' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-request',
      prompt: 'send once',
    })).rejects.toThrow('Redi send returned an invalid acceptance receipt.');
  });

  it('rejects an existing-thread receipt that changes the thread identity', async () => {
    const bridge = bridgeFor((request) => {
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') {
        return {
          client_request_id: 'client-request',
          thread_id: 'thread-other',
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-request',
      prompt: 'send once',
    })).rejects.toThrow('Redi send returned an invalid acceptance receipt.');
  });

  it('sends the stable client request identity for an existing thread', async () => {
    let requestBody: Record<string, unknown> | undefined;
    const bridge = bridgeFor((request) => {
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') {
        requestBody = request.body as Record<string, unknown>;
        const echoedRequestID = String(requestBody.client_request_id ?? '').trim() || 'send_generated_by_server';
        return {
          client_request_id: echoedRequestID,
          thread_id: 'thread-existing',
          current: currentView({ thread_id: 'thread-other', activity: 'active', turn_id: 'turn-other' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-request',
      prompt: 'send once',
    })).resolves.toEqual({
      client_request_id: 'client-request',
      thread_id: 'thread-existing',
    });
    expect(requestBody).toMatchObject({
      client_request_id: 'client-request',
      input: { text: 'send once', attachments: [] },
    });
    expect(requestBody).not.toHaveProperty('thread_id');
  });

  it.each([
    ['client request identity', { thread_id: 'thread-existing' }],
    ['thread identity', { client_request_id: 'client-request' }],
  ])('rejects an existing-thread receipt missing its %s', async (_label, response) => {
    const bridge = bridgeFor((request) => {
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') return response;
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-request',
      prompt: 'send once',
    })).rejects.toThrow('Redi send returned an invalid acceptance receipt.');
  });

  it('propagates runtime command failures without creating local admission state', async () => {
    const requestRuntimeFlower = vi.fn(async (request: RuntimeFlowerRequest) => {
      if (request.path === '/_redeven_proxy/api/settings') {
        return { ok: true as const, data: settingsResponse() };
      }
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') {
        return { ok: true as const, data: { current_model: 'default/gpt-4.1' } };
      }
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') {
        return {
          ok: false as const,
          error: { code: 'turn_rejected', message: 'Turn rejected.', status: 409 },
          failureKind: 'response' as const,
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const definiteBridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower,
      cancel: vi.fn(),
    };
    const definiteFailure = await launchLocalEnvironmentFlowerTurn(definiteBridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-definite',
      prompt: 'send once',
    }).catch((error: unknown) => error);
    expect(definiteFailure).toMatchObject({ message: 'Turn rejected.', code: 'turn_rejected', status: 409 });
    expect(definiteFailure).not.toHaveProperty('uncertain_admission');

    const transportBridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(async (request) => {
        if (request.path === '/_redeven_proxy/api/settings') {
          return { ok: true as const, data: settingsResponse() };
        }
        if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') {
          return { ok: true as const, data: { current_model: 'default/gpt-4.1' } };
        }
        if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') {
          return {
            ok: false as const,
            error: { code: 'runtime_flower_transport_error', message: 'runtime response lost' },
            failureKind: 'transport_unknown' as const,
          };
        }
        throw new Error(`unexpected path: ${request.path}`);
      }),
      cancel: vi.fn(),
    };
    await expect(launchLocalEnvironmentFlowerTurn(transportBridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-transport',
      prompt: 'send once',
    })).rejects.toMatchObject({
      code: 'runtime_flower_transport_error',
      message: 'runtime response lost',
      failureKind: 'transport_unknown',
    });

    const malformedBridge = bridgeFor((request) => {
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') {
        return { client_request_id: 'client-malformed', thread_id: 'thread-existing' };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    await expect(launchLocalEnvironmentFlowerTurn(malformedBridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-malformed',
      prompt: 'send once',
    })).resolves.toEqual({
      client_request_id: 'client-malformed',
      thread_id: 'thread-existing',
    });

    const invalidJSONBridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(async (request) => {
        if (request.path === '/_redeven_proxy/api/settings') {
          return { ok: true as const, data: settingsResponse() };
        }
        if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') {
          return { ok: true as const, data: { current_model: 'default/gpt-4.1' } };
        }
        if (request.path === '/_redeven_proxy/api/ai/threads/thread-existing/turns') {
          return {
            ok: false as const,
            error: {
              code: 'runtime_flower_invalid_json',
              message: 'Redi returned an invalid JSON response.',
              status: 200,
            },
            failureKind: 'transport_unknown' as const,
          };
        }
        throw new Error(`unexpected path: ${request.path}`);
      }),
      cancel: vi.fn(),
    };
    await expect(launchLocalEnvironmentFlowerTurn(invalidJSONBridge, {
      thread_id: 'thread-existing',
      client_request_id: 'client-invalid-json',
      prompt: 'send once',
    })).rejects.toMatchObject({ code: 'runtime_flower_invalid_json' });
  });

  it('propagates invalid new-thread responses without a second admission identity', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const clientRequestID = 'client-desktop-invalid-json';
    const bridge: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(async (request) => {
        calls.push(request);
        if (request.path === '/_redeven_proxy/api/settings') {
          return { ok: true as const, data: settingsResponse() };
        }
        if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') {
          return { ok: true as const, data: modelDirectoryWireFixture(settingsResponse(), { current_model: 'default/gpt-4.1' }) };
        }
        if (request.path === '/_redeven_proxy/api/ai/turns') {
          return {
            ok: false as const,
            error: {
              code: 'runtime_flower_invalid_json',
              message: 'Redi returned an invalid JSON response.',
              status: 200,
            },
            failureKind: 'response' as const,
          };
        }
        if (request.path === '/_redeven_proxy/api/ai/conversation_preferences') {
          return { ok: true as const, data: { revision: 0, reasoning_by_model: {} } };
        }
        throw new Error('unexpected runtime Redi path');
      }),
      cancel: vi.fn(),
    };

    const failure = await launchLocalEnvironmentFlowerTurn(bridge, {
      client_request_id: clientRequestID,
      staging_scope: stagingScope(clientRequestID),
      prompt: 'new conversation',
    }).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      message: 'Redi returned an invalid JSON response.',
      code: 'runtime_flower_invalid_json',
    });
    expect(failure).not.toHaveProperty('uncertain_admission');
    const turnRequest = calls.find((call) => call.method === 'POST' && call.path.endsWith('/turns'));
    expect(turnRequest).toMatchObject({
      path: '/_redeven_proxy/api/ai/turns',
      staging_scope_id: 'staging_client-desktop-invalid-json',
      body: {
        staging_scope_id: 'staging_client-desktop-invalid-json',
        input: { text: 'new conversation', attachments: [] },
        create: {
          client_request_id: clientRequestID,
          title: '',
          model_id: 'default/gpt-4.1',
        },
      },
    });
  });

  it('publishes an isolated preference save to other mounted Redi surfaces', async () => {
    const onSettingsChanged = vi.fn();
    const bridge = bridgeFor(request => { throw new Error(`unexpected path: ${request.path}`); });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { onSettingsChanged });
    const saved = await adapter.saveConversationPreferences!({ reasoning: { model_id: 'default/gpt-5.4', selection: { level: 'off' } } });
    expect(saved.reasoning_by_model['default/gpt-5.4']).toEqual({ level: 'off' });
    expect(saved.model_id).toBeUndefined();
    expect(onSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it('remembers the personal model through runtime Redi IPC', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const onSettingsChanged = vi.fn();
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path.startsWith('/_redeven_proxy/api/ai/models')) return { current_model: 'default/gpt-5.4' };
      if (request.path === '/_redeven_proxy/api/ai/current_model') {
        return { current_model: 'default/gpt-5.4', models: [{ id: 'default/gpt-5.4' }] };
      }
      if (request.path === '/_redeven_proxy/api/settings') {
        const settings = settingsResponse();
        const provider = settings.ai?.providers?.[0];
        return {
          ...settings,
          ai: settings.ai && provider
            ? {
                ...settings.ai,
                current_model_id: 'default/gpt-5.4',
                providers: [{
                  ...provider,
                  models: [{ model_name: 'gpt-5.4' }],
                }],
              }
            : settings.ai,
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { onSettingsChanged });

    const snapshot = await adapter.persistDefaultModel('default/gpt-5.4');

    expect(calls).toEqual([
      { method: 'GET', path: '/_redeven_proxy/api/settings', read_id: expect.any(String) },
      { method: 'GET', path: '/_redeven_proxy/api/ai/models?mode=baseline', read_id: expect.any(String) },
    ]);
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledWith({
      method: 'PATCH', path: '/_redeven_proxy/api/ai/conversation_preferences',
      body: { expected_revision: 0, model_id: 'default/gpt-5.4' },
    });
    expect(snapshot.conversation_preferences?.model_id).toBe('default/gpt-5.4');
    expect(onSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it('creates a directory in the exact selected runtime without retrying the write', async () => {
    const bridge = bridgeFor(() => ({ path: '/Volumes/team/new project' }));
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'env-selected' });
    await adapter.createWorkingDirectory!('/Volumes/team/new project');
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledExactlyOnceWith({ method: 'POST', path: '/_redeven_proxy/api/fs/mkdir', body: { path: '/Volumes/team/new project' }, environment_id: 'env-selected' });
    vi.mocked(bridge.requestRuntimeFlower).mockResolvedValueOnce({ ok: false, error: { message: 'path already exists', status: 409 }, failureKind: 'http' } as never);
    await expect(adapter.createWorkingDirectory!('/Volumes/team/new project')).rejects.toMatchObject({ status: 409 });
    expect(bridge.requestRuntimeFlower).toHaveBeenCalledTimes(2);
  });

  it('loads working directory picker data through read-only runtime FS IPC', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/fs/path_context') {
        return {
          agent_home_path_abs: '/Users/alice/.redeven/local-environment',
          home_path_abs: '/Users/alice',
          default_root_id: 'home',
          roots: [{
            id: 'home',
            label: 'Home',
            path_abs: '/Users/alice',
            kind: 'home',
            permissions: { read: true, write: true },
          }],
        };
      }
      if (request.path === '/_redeven_proxy/api/fs/list') {
        return {
          entries: [{
            name: 'redeven',
            path: '/Volumes/team/redeven',
            is_directory: true,
            size: 0,
            modified_at: 1234,
          }],
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    const context = await adapter.getWorkingDirectoryPathContext?.();
    const entries = await adapter.listWorkingDirectoryEntries?.({
      path: '/Volumes/team',
      showHidden: true,
    });

    expect(context).toEqual({
      agentHomePathAbs: '/Users/alice/.redeven/local-environment',
      homePathAbs: '/Users/alice',
      defaultRootId: 'home',
      roots: [{
        id: 'home',
        label: 'Home',
        pathAbs: '/Users/alice',
        kind: 'home',
        permissions: { read: true, write: true },
      }],
    });
    expect(entries).toEqual([{
      name: 'redeven',
      path: '/Volumes/team/redeven',
      isDirectory: true,
      size: 0,
      modifiedAt: 1234,
    }]);
    expect(calls).toEqual([
      { method: 'GET', path: '/_redeven_proxy/api/fs/path_context' },
      {
        method: 'POST',
        path: '/_redeven_proxy/api/fs/list',
        body: { path: '/Volumes/team', show_hidden: true },
      },
    ]);
  });

  it('returns the accepted input current view without issuing a detail reload', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-1/input_response') {
        return {
          kind: 'accepted',
          consumed_waiting_prompt_id: 'prompt-1',
          current: currentView({ view_version: 3, activity: 'active', turn_id: 'turn-continue' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    const receipt = await adapter.submitInput({
      thread_id: 'thread-1',
      prompt_id: 'prompt-1',
      answers: {
        target: { choice_id: 'staging', text: 'Staging' },
      },
    });

    expect(receipt).toEqual({
      thread_id: 'thread-1',
      consumed_prompt_id: 'prompt-1',
      current: currentView({ view_version: 3, activity: 'active', turn_id: 'turn-continue' }),
    });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/_redeven_proxy/api/ai/threads/thread-1/input_response',
      body: {
        thread_id: 'thread-1',
        response: {
          prompt_id: 'prompt-1',
          answers: {
            target: { choice_id: 'staging', text: 'Staging' },
          },
        },
      },
    });
    expect(calls.map((call) => call.path)).toEqual([
      '/_redeven_proxy/api/ai/threads/thread-1/input_response',
    ]);
  });

  it('rejects an accepted input current view for a different waiting prompt', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-1/input_response') {
        return {
          kind: 'accepted',
          consumed_waiting_prompt_id: 'prompt-other',
          current: currentView({ view_version: 3, activity: 'active', turn_id: 'turn-continue' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await expect(adapter.submitInput({
      thread_id: 'thread-1',
      prompt_id: 'prompt-1',
      answers: { target: { choice_id: 'staging' } },
    })).rejects.toThrow('Redi input response did not confirm prompt consumption.');

    expect(calls.map((call) => call.path)).toEqual([
      '/_redeven_proxy/api/ai/threads/thread-1/input_response',
    ]);
  });

  it('stops threads through one acknowledgement-only runtime cancel request', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-1/cancel') return { ok: true };
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    const target = { expected_turn_id: 'turn-stop', expected_run_id: 'run-stop', client_request_id: 'stop-action' };
    await expect(adapter.stopThread('thread-1', target)).resolves.toBeUndefined();

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'POST /_redeven_proxy/api/ai/threads/thread-1/cancel',
    ]);
    expect(calls[0].body).toEqual(target);
  });

  it('keeps the frozen subtree and validates a partial runtime receipt', async () => {
    const leaf = { thread_id: 'leaf', turn_id: 'turn', run_id: 'run' };
    const sibling = { ...leaf, thread_id: 'sibling' };
    const input = { subtree: { thread_id: 'root', request_key: 'tree', targets: [leaf, sibling] }, client_request_id: 'click' };
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor(request => {
      calls.push(request);
      return calls.length === 1 ? { ok: false, status: 'partial', result: { admitted: [leaf], suppressed: null, already_ended: null } } : { ok: true };
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    await expect(adapter.stopThread('root', input)).resolves.toEqual({ ok: false, status: 'partial', result: { admitted: [leaf], suppressed: [], already_ended: [] } });
    await expect(adapter.stopThread('root', input)).rejects.toThrow('invalid subtree Stop evidence');
    expect(calls.map(({ method, path, body }) => ({ method, path, body }))).toEqual(Array(2).fill({ method: 'POST', path: '/_redeven_proxy/api/ai/threads/root/cancel', body: input }));
  });

  it('retries the canonical provider continuation and loads canonical detail', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-1/retry') return { ok: true };
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-1') {
        return detailView({
          run_status: 'running',
          active_run_id: 'run-retry',
          run_progress: { run_id: 'run-retry', turn_id: 'turn-retry', phase: 'retrying' },
        }, {
          view_version: 5,
          activity: 'active',
          run_id: 'run-retry',
          turn_id: 'turn-retry',
          run_progress: { phase: 'retrying' },
        });
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    const detail = await adapter.retryThread(' thread-1 ');

    expect(detail).toBeUndefined();
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'POST /_redeven_proxy/api/ai/threads/thread-1/retry',
    ]);
    expect(calls[0].body).toEqual({});
  });

  it('preserves a retry conflict with the exact failed execution over Desktop IPC', async () => {
    const bridge = bridgeFor(() => ({ ok: true }));
    const request = vi.mocked(bridge.requestRuntimeFlower);
    const error = { code: 'THREAD_RETRY_UNAVAILABLE', status: 409, message: 'This reply can no longer be retried.' };
    request.mockResolvedValueOnce({ ok: false, failureKind: 'response', error });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    const target = { turn_id: 'resume', run_id: 'failed-run' };
    await expect(adapter.retryThread('thread', target)).rejects.toMatchObject(error);
    expect(request.mock.calls.map(([r]) => r.body)).toEqual([target]);
  });

  it('preserves the terminal challenge and pins the explicit retry decision over Desktop IPC', async () => {
    const bridge = bridgeFor(() => ({ ok: true }));
    const pinned = { turn_id: 'failed', run_id: 'run' };
    const error = { code: 'TERMINAL_RETRY_REQUIRED', status: 409, message: 'Choose a terminal', data: { ...pinned, reason: 'busy', targets: [] } };
    const request = vi.mocked(bridge.requestRuntimeFlower);
    request.mockResolvedValueOnce({ ok: false, failureKind: 'response', error });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    await expect(adapter.retryThread('thread', pinned)).rejects.toMatchObject(error);
    const choice = { ...pinned, terminal: { mode: 'without' as const } };
    await adapter.retryThread('thread', choice);
    expect(request.mock.calls.map(([r]) => r.body)).toEqual([pinned, choice]);
  });

  it('manages queued inputs through Desktop IPC and reloads canonical detail', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path.startsWith('/_redeven_proxy/api/ai/threads/thread%20%2F1/queue/')) return { ok: true };
      if (request.path === '/_redeven_proxy/api/ai/threads/thread%20%2F1') {
        return detailView({ thread_id: 'thread /1', queued_turn_count: 0, queued_turns: [] }, {
          thread_id: 'thread /1', view_version: 6,
        });
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await adapter.reorderQueuedTurns?.('thread /1', ['queue /2', 'queue /3']);
    await adapter.deleteQueuedTurn?.('thread /1', 'queue /2');
    const bootstrap = await adapter.sendQueuedTurnNow?.('thread /1', 'queue /3');

    expect(bootstrap).toBeUndefined();
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'PATCH /_redeven_proxy/api/ai/threads/thread%20%2F1/queue/order',
      'DELETE /_redeven_proxy/api/ai/threads/thread%20%2F1/queue/queue%20%2F2',
      'POST /_redeven_proxy/api/ai/threads/thread%20%2F1/queue/queue%20%2F3/send-now',
    ]);
    expect(calls[0].body).toEqual({ ordered_queue_ids: ['queue /2', 'queue /3'] });
  });

  it('deletes threads through the force-only runtime endpoint', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      return { ok: true };
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await expect(adapter.deleteThread?.('thread /1')).resolves.toBeUndefined();
    expect(calls).toEqual([{
      method: 'DELETE',
      path: '/_redeven_proxy/api/ai/threads/thread%20%2F1?force=true',
    }]);
  });

  it('returns the named fork receipt without a second IPC request for details', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      return {
        client_request_id: 'fork-request',
        thread: {
          thread_id: 'fork-result', title: 'Source · Fork', title_status: 'ready', title_generation: 1,
          run_status: 'idle', created_at_unix_ms: 1, updated_at_unix_ms: 2,
          read_status: readStatus(), model_id: 'default/gpt-4.1', working_dir: '/workspace',
        },
      };
    });
    const input = { client_request_id: 'fork-request', title: 'Source · Fork' };
    const result = await createLocalEnvironmentFlowerSurfaceAdapter(bridge).forkThread!('thread /1', input);
    expect(result.thread_id).toBe('fork-result');
    expect(result.title).toBe(input.title);
    expect(calls).toEqual([{ method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread%20%2F1/fork', body: input }]);
  });

  it('propagates synchronous thread deletion failures', async () => {
    const diagnostic = { stage: 'product_cleanup', retryable: true };
    const bridgeForFailure: DesktopSettingsBridge = {
      ...attachmentBridgeStubs(),
      save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })),
      requestRuntimeFlower: vi.fn(async () => ({
        ok: false as const,
        error: { code: 'AI_THREAD_DELETE_FAILED', message: 'Thread delete failed.', status: 500, data: diagnostic },
        failureKind: 'response' as const,
      })),
      cancel: vi.fn(),
    };

    await expect(createLocalEnvironmentFlowerSurfaceAdapter(
      bridgeForFailure,
    ).deleteThread?.('thread-1')).rejects.toMatchObject({
      code: 'AI_THREAD_DELETE_FAILED',
      data: diagnostic,
      failureKind: 'response',
    });
  });

  it('loads a typed current view from the canonical history endpoint', async () => {
    const bridge = bridgeFor((request) => {
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-1/history') {
        return detailView({
          run_status: 'running',
          active_run_id: 'run-1',
          run_progress: { run_id: 'run-1', turn_id: 'turn-1', phase: 'streaming' },
        }, {
          view_version: 9,
          activity: 'active',
          run_progress: { phase: 'streaming' },
          turn_id: 'turn-1',
          items: [{
            id: 'assistant-live',
            turn_id: 'turn-1',
            run_id: 'run-1',
            kind: 'assistant',
            text: 'working live',
            live: true,
            created_at: '2026-08-12T00:00:42Z',
          }],
        });
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    const snapshot = await adapter.loadThread('thread-1', new AbortController().signal);

    expect(snapshot.thread.status).toBe('running');
    expect(snapshot.thread.messages[0]).toMatchObject({
      id: 'assistant-live',
      role: 'assistant',
      content: 'working live',
      status: 'streaming',
    });
    expect(snapshot.current).toEqual(currentView({
      view_version: 9,
      activity: 'active',
      turn_id: 'turn-1',
      run_progress: { phase: 'streaming' },
      items: [{
        id: 'assistant-live', turn_id: 'turn-1', run_id: 'run-1', kind: 'assistant',
        text: 'working live', live: true, created_at: '2026-08-12T00:00:42Z',
      }],
    }));
  });

  it('submits typed approval decisions through the runtime thread endpoint', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-1/approvals') {
        return { ok: true, current: currentView({ view_version: 10 }) };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await adapter.submitApproval({
      thread_id: 'thread-1',
      interaction_id: 'appr-1',
      approved: true,
    });

    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/_redeven_proxy/api/ai/threads/thread-1/approvals',
      body: {
        thread_id: 'thread-1',
        interaction_id: 'appr-1',
        approved: true,
      },
    });
  });

  it('launches environment card turns through the shared runtime launch contract', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const contextAction = {
      schema_version: 2,
      action_id: 'assistant.ask.flower',
      provider: 'flower',
      target: {
        target_id: 'local:local',
        locality: 'auto',
      },
      source: {
        surface: 'desktop_welcome_environment_card',
        surface_id: 'local',
      },
      execution_context: {
        current_target_id: 'local:local',
        runtime_hint: 'auto',
        session_source: 'local_runtime',
      },
      context: [{
        kind: 'text_snapshot',
        title: 'Local Environment',
        detail: 'Local · Ready',
        content: 'Environment: Local Environment\nKind: local_environment\nEnvironment ID: local',
      }],
      presentation: {
        label: 'Ask Redi',
        priority: 100,
      },
    };
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/ai/turns') {
        return {
          client_request_id: 'client-card',
          thread_id: 'th_card',
          current: currentView({ thread_id: 'th_card', activity: 'active', turn_id: 'turn-card' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });

    await launchLocalEnvironmentFlowerTurn(bridge, {
      client_request_id: 'client-card',
      staging_scope: stagingScope('client-card'),
      prompt: 'inspect env',
      context_action: contextAction,
      working_dir: '/workspace/redeven',
      attachment_ids: ['upl_notes'],
      permission_type: 'readonly',
    });

    expect(calls.find((call) => call.path === '/_redeven_proxy/api/ai/turns')?.body).toMatchObject({
      staging_scope_id: 'staging_client-card',
      create: {
        client_request_id: 'client-card',
        working_dir: '/workspace/redeven',
        permission_type: 'readonly',
      },
    });
    expect(calls.find((call) => call.path === '/_redeven_proxy/api/ai/turns')?.body).toEqual({
      staging_scope_id: 'staging_client-card',
      model: 'default/gpt-4.1',
      input: {
        text: 'inspect env',
        attachments: [{ attachment_id: 'upl_notes' }],
        context_action: contextAction,
      },
      options: {
        permission_type: 'readonly',
      },
      create: {
        client_request_id: 'client-card',
        title: '',
        model_id: 'default/gpt-4.1',
        permission_type: 'readonly',
        working_dir: '/workspace/redeven',
      },
    });
  });

  it('admits a reference-only Redi composer turn through the Desktop bridge', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const contextAction = {
      schema_version: 2,
      action_id: 'assistant.ask.flower',
      provider: 'flower',
      target: { target_id: 'current', locality: 'auto' },
      source: { surface: 'flower_composer' },
      context: [{ kind: 'file_path', path: '/workspace/main.ts', is_directory: false }],
      presentation: { label: 'Ask Redi', priority: 100 },
    } as const;
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/ai/turns') {
        return {
          client_request_id: 'client-reference',
          thread_id: 'th_reference',
          current: currentView({ thread_id: 'th_reference', activity: 'active', turn_id: 'turn-reference' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      client_request_id: 'client-reference',
      staging_scope: stagingScope('client-reference'),
      prompt: '',
      context_action: contextAction,
    })).resolves.toMatchObject({
      thread_id: 'th_reference',
      current: { thread_id: 'th_reference', turn_id: 'turn-reference', activity: 'active' },
    });

    expect(calls.find((call) => call.path === '/_redeven_proxy/api/ai/turns')?.body)
      .toMatchObject({
        staging_scope_id: 'staging_client-reference',
        input: { text: '', attachments: [], context_action: contextAction },
        create: { client_request_id: 'client-reference', model_id: 'default/gpt-4.1' },
      });
  });

  it('rejects invalid explicit context actions instead of dropping linked context', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      client_request_id: 'client-invalid-context',
      prompt: 'inspect env',
      context_action: {
        schema_version: 2,
        action_id: 'assistant.ask.flower',
        provider: 'other',
        target: { target_id: 'local:local', locality: 'auto' },
        source: { surface: 'desktop_welcome_environment_card' },
        context: [],
        presentation: { label: 'Ask Redi', priority: 100 },
      },
    })).rejects.toThrow('Invalid Redi context action.');

    expect(calls).toEqual([]);
  });

  it('admits an attachment-only turn from a previously staged upload', async () => {
    const calls: RuntimeFlowerRequest[] = [];
    const bridge = bridgeFor((request) => {
      calls.push(request);
      if (request.path === '/_redeven_proxy/api/settings') return settingsResponse();
      if (request.path === '/_redeven_proxy/api/ai/models?mode=baseline') return { current_model: 'default/gpt-4.1' };
      if (request.path === '/_redeven_proxy/api/ai/threads/thread-upload/turns') {
        return {
          client_request_id: 'client-upload',
          thread_id: 'thread-upload',
          current: currentView({ thread_id: 'thread-upload', activity: 'active', turn_id: 'turn-upload' }),
        };
      }
      throw new Error(`unexpected path: ${request.path}`);
    });

    await expect(launchLocalEnvironmentFlowerTurn(bridge, {
      client_request_id: 'client-upload',
      thread_id: 'thread-upload',
      staging_scope: stagingScope('thread-upload'),
      prompt: '',
      attachment_ids: ['upl_notes'],
    })).resolves.toMatchObject({
      thread_id: 'thread-upload',
      current: { thread_id: 'thread-upload', turn_id: 'turn-upload', activity: 'active' },
    });

    expect(calls.map((call) => call.path)).toEqual([
      '/_redeven_proxy/api/ai/threads/thread-upload/turns',
    ]);
  });

  it('previews staged attachments through authenticated Desktop IPC only', async () => {
    const previewRuntimeFlowerAttachment = vi.fn(async () => ({ ok: true as const }));
    const bridge = {
      ...bridgeFor(() => ({})),
      previewRuntimeFlowerAttachment,
    };
    const directOpen = vi.fn();
    vi.stubGlobal('open', directOpen);
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
    const attachment = {
      attachment_id: 'upl_preview_notes',
      name: '../release-notes.txt',
      mime_type: 'text/plain',
      size_bytes: 13,
      digest_sha256: 'c'.repeat(64),
      locator: 'attachment://v1/upl_preview_notes/release-notes.txt',
      source: 'file' as const,
      capability_revision: 'capability-1',
    };

    await expect(adapter.previewStagedAttachment?.(attachment, stagingScope('thread-preview'))).resolves.toBeUndefined();
    expect(previewRuntimeFlowerAttachment).toHaveBeenCalledWith({
      attachment_id: 'upl_preview_notes',
      staging_scope_id: 'staging_thread-preview',
      staging_capability: 'secret_thread-preview',
      display_name: '../release-notes.txt',
    });
    expect(directOpen).not.toHaveBeenCalled();
  });

  it('surfaces Desktop attachment preview failures', async () => {
    const bridge = {
      ...bridgeFor(() => ({})),
      previewRuntimeFlowerAttachment: vi.fn(async () => ({ ok: false as const, message: 'Preview access expired.' })),
    };
    const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);

    await expect(adapter.previewStagedAttachment?.({
      attachment_id: 'upl_preview_expired',
      name: 'notes.txt',
      mime_type: 'text/plain',
      size_bytes: 5,
      digest_sha256: 'd'.repeat(64),
      locator: 'attachment://v1/upl_preview_expired/notes.txt',
      source: 'file',
      capability_revision: 'capability-1',
    }, stagingScope('thread-preview'))).rejects.toThrow('Preview access expired.');
  });
});

it('reads the restored data generation through the Desktop runtime bridge', async () => {
  const requestRuntimeFlower = vi.fn(async () => ({ ok: true as const, data: { storage_generation: 'b'.repeat(32) } }));
  const bridge: DesktopSettingsBridge = { ...attachmentBridgeStubs(), save: vi.fn(async () => ({ ok: true as const, snapshot: {} as never })), requestRuntimeFlower, cancel: vi.fn() };
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
  expect(requestRuntimeFlower).not.toHaveBeenCalled();
  await expect(adapter.resolveStorageGeneration?.()).resolves.toBe('b'.repeat(32));
  expect(requestRuntimeFlower).toHaveBeenCalledWith(expect.objectContaining({ method: 'GET', path: '/_redeven_proxy/api/ai/storage-generation' }));
});

it.each([true, false, undefined])('admits compaction through the dedicated runtime route without a conversation input', async continueGoal => {
  const current = { thread_id: 'thread-compact', view_version: 2, activity: 'active', turn_kind: 'context_compaction' };
  const bridge = bridgeFor(request => {
    expect(request.path).toBe('/_redeven_proxy/api/ai/threads/thread-compact/context/compact');
    expect(request.method).toBe('POST');
    expect(request.body).toEqual({ storage_generation: 'generation', client_request_id: 'compact-key', ...(continueGoal === undefined ? {} : { continue_goal: continueGoal }) });
    return { current };
  });
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
  expect(await adapter.compactThreadContext!('thread-compact', { storage_generation: 'generation', client_request_id: 'compact-key', ...(continueGoal === undefined ? {} : { continue_goal: continueGoal }) })).toEqual(current);
});

it('round-trips disabled providers without discarding their default or secret references', () => {
  const settings = settingsResponse();
  const disabled = { ...settings, ai: { ...settings.ai, providers: settings.ai!.providers!.map(provider => ({ ...provider, enabled: false })) } };
  const snapshot = mapRuntimeFlowerSettings(disabled);
  expect(snapshot.model_profile?.providers[0].enabled).toBe(false);
  const bundle = mapFlowerSettingsDraftToRuntimeBundle({ model_profile: snapshot.model_profile! });
  expect(bundle.model_profile.providers[0].enabled).toBe(false);
  expect(bundle.model_profile.current_model_id).toBe(settings.ai?.current_model_id);
  expect(bundle.provider_api_key_patches).toEqual([]);
});

it('edits full queued content and resolves preview targets through scoped Desktop IPC', async () => {
  const calls: RuntimeFlowerRequest[] = [];
  const bridge = bridgeFor(request => {
    calls.push(request);
    if (request.path.endsWith('/reference-open-target')) return { kind: 'directory', label: 'src', path: '/workspace/src' };
    if (request.method === 'PATCH') return { ok: true };
    return detailView({}, { view_version: 2 });
  });
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
  await adapter.editQueuedTurn!('thread-1', 'queue:first', { client_request_id: 'edit-1', expected_input_fingerprint: 'a'.repeat(64), prompt: 'updated', retained_attachment_ids: ['image'], retained_reference_ids: ['directory'], attachment_ids: ['new-image'], staging_scope: stagingScope('thread-1') });
  expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/_redeven_proxy/api/ai/threads/thread-1/queue/queue%3Afirst', body: { client_request_id: 'edit-1', content: { text: 'updated', retained_attachment_ids: ['image'], retained_reference_ids: ['directory'], attachments: [{ attachment_id: 'new-image' }], staging_scope_id: 'staging_thread-1' } }, staging_scope_id: 'staging_thread-1', staging_capability: 'secret_thread-1' });
  expect(JSON.stringify(calls[0].body)).not.toContain('secret');
  await expect(adapter.resolveCanonicalReference!({ thread_id: 'thread-1', queue_id: 'queue:first', reference_id: 'directory' })).resolves.toEqual({ kind: 'directory', label: 'src', path: '/workspace/src' });
  expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread-1/reference-open-target', body: { queue_id: 'queue:first', reference_id: 'directory' } });
  await expect(adapter.resolveCanonicalReference!({ thread_id: 'thread-1', turn_id: 'turn', queue_id: 'queue:first', reference_id: 'directory' })).rejects.toThrow('exact Redi reference scope');
});

it('prepares queued draft resources and conditionally takes back through Desktop IPC', async () => {
  const calls: RuntimeFlowerRequest[] = [];
  const draft = { prompt: 'Original input', references: [], attachments: [] };
  const current = { thread_id: 'thread-1', view_version: 3, activity: 'active', queue: [] };
  const bridge = bridgeFor(request => {
    calls.push(request);
    return request.path.endsWith('/prepare-edit') ? draft : current;
  });
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
  const fingerprint = 'a'.repeat(64);
  await expect(adapter.prepareQueuedTurnDraft!('thread-1', 'queue:first', { expected_input_fingerprint: fingerprint, staging_scope: stagingScope('thread-1') })).resolves.toEqual(draft);
  expect(calls[0]).toMatchObject({ method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread-1/queue/queue%3Afirst/prepare-edit', body: { expected_input_fingerprint: fingerprint, staging_scope_id: 'staging_thread-1' }, staging_scope_id: 'staging_thread-1', staging_capability: 'secret_thread-1' });
  expect(JSON.stringify(calls[0].body)).not.toContain('secret');
  await expect(adapter.takeBackQueuedTurn!('thread-1', 'queue:first', fingerprint)).resolves.toEqual(current);
  expect(calls[1]).toMatchObject({ method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread-1/queue/queue%3Afirst/take-back', body: { expected_input_fingerprint: fingerprint } });
});

it('reads full parent events using the current recipient runtime route', async () => {
 const query = { action: 'read' as const, event_id: 'event' };
 const result = { events: [{ id: 'event', message: '界'.repeat(2700) }] };
 const bridge = bridgeFor(() => result);
 const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
 await expect(adapter.readParentEvents!('parent/id', query)).resolves.toEqual(result);
 expect(bridge.requestRuntimeFlower).toHaveBeenCalledExactlyOnceWith({ method: 'POST', path: '/_redeven_proxy/api/ai/threads/parent%2Fid/subagent-events', body: query });
});

it('maps Goal commands without creating a user Turn and preserves conflict results', async () => {
  const input = { storage_generation: 'generation', client_request_id: 'goal-request', thread_id: 'thread-1', operation: 'set' as const, expected_version: 2, text: 'Verify the result' };
  const result = { client_request_id: input.client_request_id, thread_id: 'thread-1', current: currentView(), goal: { version: 3, text: 'Changed elsewhere', status: 'active', actor: 'user' }, conflict: true };
  const bridge = bridgeFor(request => { expect(request.path).toBe('/_redeven_proxy/api/ai/thread-goal'); expect(request.method).toBe('POST'); expect(request.body).toEqual(input); return result; });
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
  expect(await adapter.manageGoal!(input)).toEqual(result);
  expect(bridge.requestRuntimeFlower).toHaveBeenCalledTimes(1);
});

it.each([
  [503, 'AI_GOAL_OUTCOME_UNKNOWN', 'unknown'],
  [500, 'INTERNAL_ERROR', 'unknown'],
  [409, 'AI_STORAGE_RESTORED', 'rejected'],
])('preserves Goal outcome recovery through Desktop for HTTP %s', async (status, code, kind) => {
  const bridge = bridgeFor(() => ({}));
  vi.mocked(bridge.requestRuntimeFlower).mockResolvedValue({ ok: false, error: { code, status, message: 'Goal response unavailable' }, failureKind: 'response' });
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
  await expect(adapter.manageGoal!({ storage_generation: 'generation', client_request_id: 'same-goal-request', thread_id: 'thread', operation: 'set', expected_version: 0, text: 'Verify result' })).rejects.toMatchObject({ admission_kind: kind, code });
});

it.each([{}, { retained_output: true, offset: 8000 }])('loads saved tool previews through the exact scoped Desktop route: %j', async mode => {
  const preview = { tool_name: 'thread_query', inputs: [], rows: [], total: 0, has_more: false };
  const bridge = bridgeFor(request => {
    expect(request).toMatchObject({ method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread-1/tool-preview',
      body: { turn_id: 'turn-1', run_id: 'run-1', tool_call_id: 'call-1', ...mode } });
    return preview;
  });
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
  await expect(adapter.loadToolPreview!({ thread_id: 'thread-1', turn_id: 'turn-1', run_id: 'run-1', tool_call_id: 'call-1', ...mode })).resolves.toEqual(preview);
});

it('cancels only the active detail IPC and ignores a late unmappable response', async () => {
  let finish!: (result: { ok: true; data: unknown }) => void;
  const bridge = bridgeFor(() => { throw new Error('unexpected mapping'); });
  const request = vi.fn((_input: RuntimeFlowerRequest) => new Promise<{ ok: true; data: unknown }>(resolve => { finish = resolve; }));
  const cancel = vi.fn();
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter({ ...bridge, requestRuntimeFlower: request, cancelRuntimeFlowerRead: cancel });
  const controller = new AbortController();
  const result = adapter.loadThread('thread-1', controller.signal);
  const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(request).toHaveBeenCalledOnce();
  const readID = request.mock.calls[0]![0].read_id;
  expect(readID).toEqual(expect.any(String));
  controller.abort();
  await rejected;
  expect(cancel).toHaveBeenCalledExactlyOnceWith(readID);
  finish({ ok: true, data: { invalid: 'late response must not be mapped' } });
  await Promise.resolve();
  expect(cancel).toHaveBeenCalledTimes(1);
});

it.each(['loadTaskFiles', 'loadTaskMaterials', 'loadMessageAttachment', 'loadTaskFile'] as const)('cancels %s through Desktop read ownership', async method => {
  let finish!: (value: unknown) => void;
  const bridge = bridgeFor(() => new Promise(resolve => { finish = resolve; }));
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'files-runtime' });
  const controller = new AbortController();
  const result = method === 'loadMessageAttachment'
    ? adapter.loadMessageAttachment!({ url: '/_redeven_proxy/api/ai/uploads/upl_file?thread_id=one&turn_id=turn', signal: controller.signal })
    : method === 'loadTaskFile' ? adapter.loadTaskFile!('thread/one', '/scratch/test.txt', true, controller.signal)
    : adapter[method]!('thread/one', 'page/two', controller.signal);
  const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(bridge.requestRuntimeFlower).toHaveBeenCalledTimes(1);
  const request = vi.mocked(bridge.requestRuntimeFlower).mock.calls[0]![0];
  expect(request).toEqual(expect.objectContaining({ method: 'GET', environment_id: 'files-runtime', read_id: expect.any(String) }));
  if (method === 'loadTaskFile') {
    const url = new URL(request.path, 'http://local');
    expect(url.pathname).toBe('/_redeven_proxy/api/ai/threads/thread%2Fone/task-file-content');
    expect(url.searchParams.get('kind')).toBe('working');
  } else if (method !== 'loadMessageAttachment') expect(request.path).toBe('/_redeven_proxy/api/ai/threads/thread%2Fone/' + (method === 'loadTaskFiles' ? 'task-files' : 'task-materials') + '?cursor=page%2Ftwo');
  controller.abort(); await rejected;
  expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledExactlyOnceWith(request.read_id);
  finish({ invalid: 'Late replies must be ignored' });
  await Promise.resolve();
  expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledTimes(1);
});

it('does not dispatch a detail read that was already cancelled', async () => {
  const bridge = bridgeFor(() => ({}));
  const controller = new AbortController(); controller.abort();
  await expect(createLocalEnvironmentFlowerSurfaceAdapter(bridge).loadThread('thread-1', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(bridge.requestRuntimeFlower).not.toHaveBeenCalled();
  expect(bridge.cancelRuntimeFlowerRead).not.toHaveBeenCalled();
});

describe('Desktop directory favorite transport', () => {
  it('cancels favorite reads across IPC but never gives write requests read cancellation IDs', async () => {
    let finishRead!: (value: unknown) => void;
    const finishWrites: Array<(value: unknown) => void> = [];
    const bridge = bridgeFor(request => new Promise(resolve => {
      if (request.method === 'GET') finishRead = resolve;
      else finishWrites.push(resolve);
    }));
    const client = createDesktopDirectoryFavoritesClient(bridge, 'environment_1');
    const view = client.view(() => 'Favorites unavailable');
    try {
      const reading = view.onRefresh!();
      await vi.waitFor(() => expect(bridge.requestRuntimeFlower).toHaveBeenCalledOnce());
      const readRequest = vi.mocked(bridge.requestRuntimeFlower).mock.calls[0]![0];
      expect(readRequest).toMatchObject({ method: 'GET', read_id: expect.any(String) });
      client.dispose();
      await reading;
      expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledExactlyOnceWith(readRequest.read_id);

      for (const [index, favorite] of [true, false].entries()) {
        const writeClient = createDesktopDirectoryFavoritesClient(bridge, 'environment_1');
        const writeView = writeClient.view(() => 'Favorites unavailable');
        const writing = writeView.onSetFavorite!('/work/project', favorite);
        await vi.waitFor(() => expect(bridge.requestRuntimeFlower).toHaveBeenCalledTimes(index + 2));
        const writeRequest = vi.mocked(bridge.requestRuntimeFlower).mock.calls[index + 1]![0];
        expect(writeRequest).toMatchObject({ method: favorite ? 'PUT' : 'DELETE', path: '/_redeven_proxy/api/fs/directory_favorites', body: { path: '/work/project' } });
        expect(writeRequest.read_id).toBeUndefined();
        writeClient.dispose();
        await writing;
      }
      expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledOnce();
      finishRead?.({ ok: true, data: { paths: [], revision: 0 } });
      finishWrites.forEach(finish => finish({ ok: true, data: { paths: ['/work/project'], revision: 1 } }));
    } finally {
      client.dispose();
    }
  });

  it('shares both Redi surfaces and retains the captured target Runtime', async () => {
    const bridge = bridgeWithMainReadOwnership(bridgeFor(request => {
      expect(request.path).toBe('/_redeven_proxy/api/fs/directory_favorites');
      expect(request.environment_id).toBe('environment_1');
      return {paths:request.method === 'PUT' ? ['/work/project'] : [],revision:request.method === 'DELETE' ? 2 : request.method === 'PUT' ? 1 : 0};
    }));
    const client = createDesktopDirectoryFavoritesClient(bridge,'environment_1');
    try {
      const one = createLocalEnvironmentFlowerSurfaceAdapter(bridge,{runtimeEnvironmentID:'environment_1',directoryFavoritesClient:client});
      const two = createLocalEnvironmentFlowerSurfaceAdapter(bridge,{runtimeEnvironmentID:'environment_1',directoryFavoritesClient:client});
      const first = one.directoryFavorites!(() => 'Failed')!;
      const second = two.directoryFavorites!(() => 'Failed')!;
      await first.onRefresh!();
      await first.onSetFavorite!('/work/project',true);
      expect(second.paths).toEqual(['/work/project']);
      expect(bridge.requestRuntimeFlower).toHaveBeenCalledWith(expect.objectContaining({
        method:'PUT',path:'/_redeven_proxy/api/fs/directory_favorites',environment_id:'environment_1',body:{path:'/work/project'},
      }));
      await second.onSetFavorite!('/work/project',false);
      expect(first.paths).toEqual([]);
      for (const [request] of vi.mocked(bridge.requestRuntimeFlower).mock.calls) {
        expect(request.read_id).toEqual(request.method === 'GET' ? expect.any(String) : undefined);
      }
      client.dispose();
      await expect(second.onSetFavorite!('/work/old',true)).rejects.toMatchObject({name:'AbortError'});
    } finally {client.dispose();}
  });
});

it('tracks native conversation downloads without losing the selected runtime or thread scope', async () => {
  const destination = { token: 'download-token', file_name: 'report.txt', display_path: '/Downloads/report.txt' };
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const native = {
    prepare: vi.fn(async () => ({ ok: true, destination })),
    write: vi.fn(async (_request: DesktopDownloadWriteRequest) => { await gate; return { ok: true }; }),
    complete: vi.fn(async () => ({ ok: true, destination })),
    abort: vi.fn(async () => ({ ok: true })),
  };
  const previous = window.redevenDesktopDownloads;
  window.redevenDesktopDownloads = native;
  const bridge = bridgeFor(() => ({ bytes: btoa('report'), size: 6, next_offset: 6, version: 'v1' }));
  const manager = createDownloadManager({});
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'files-runtime', downloadManager: manager });
  const companion = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'files-runtime', downloadManager: manager });
  try {
    const pending = adapter.downloadTaskFile!('thread/one', '/scratch/report.txt', true);
    expect(adapter.hasActiveTaskFileDownloads!('thread/one')).toBe(true);
    expect(companion.hasActiveTaskFileDownloads!('thread/one')).toBe(true);
    expect(manager.tasks()).toHaveLength(1);
    await vi.waitFor(() => expect(native.write).toHaveBeenCalledOnce());
    const request = vi.mocked(bridge.requestRuntimeFlower).mock.calls[0][0];
    const url = new URL(request.path, 'http://local');
    expect(request.environment_id).toBe('files-runtime');
    expect(url.pathname).toBe('/_redeven_proxy/api/ai/threads/thread%2Fone/task-file-content');
    expect(url.searchParams.get('kind')).toBe('working');
    expect(url.searchParams.get('path')).toBe('/scratch/report.txt');
    expect(native.prepare).toHaveBeenCalledWith(expect.objectContaining({ task_id: expect.stringMatching(/^download-/u), suggested_name: 'report.txt' }));
    expect(native.write.mock.calls[0][0].token).toBe(destination.token);
    expect(Array.from(native.write.mock.calls[0][0].chunk as Uint8Array)).toEqual([114, 101, 112, 111, 114, 116]);
    finish(); await pending;
    expect(adapter.hasActiveTaskFileDownloads!('thread/one')).toBe(false);
    expect(manager.tasks()[0]).toMatchObject({ status: 'completed', bytesRead: 6 });
    expect(native.complete).toHaveBeenCalledOnce(); expect(native.abort).not.toHaveBeenCalled();
  } finally { finish(); window.redevenDesktopDownloads = previous; }
});

it('binds a contextual browser opening to its captured runtime incarnation', async () => {
  let startedAt = 100;
  const bridge = bridgeFor(() => ({}));
  const opening = () => { const captured = startedAt; return createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'same-id', expectedRuntimeStartedAt: captured, isAvailable: () => captured === startedAt }); };
  const first = opening();
  await first.computerManagement!.saveAccess('thread', { origins: [], apps: [], allow_foreground: false });
  expect(bridge.requestRuntimeFlower).toHaveBeenLastCalledWith(expect.objectContaining({ environment_id: 'same-id', expected_runtime_started_at_unix_ms: 100 }));
  startedAt = 200;
  await expect(first.computerManagement!.saveAccess('thread', { origins: [], apps: [], allow_foreground: false })).rejects.toThrow('unavailable');
  expect(first.canMutate).toBe(false);
  const second = opening(); await second.computerManagement!.saveAccess('thread', { origins: [], apps: [], allow_foreground: false });
  expect(bridge.requestRuntimeFlower).toHaveBeenLastCalledWith(expect.objectContaining({ environment_id: 'same-id', expected_runtime_started_at_unix_ms: 200 }));
});

it.each([false, true])('keeps admitted browser bytes bound to their runtime after owner selection changes (restart=%s)', async restart => {
  const environmentID = `upload-${restart}`;
  const lifetime = new AbortController();
  let selected = environmentID;
  let incarnation = 100;
  const pkg = { id: 'chromium-test', name: 'Chromium', version: '148', platform: 'linux', architecture: 'arm64', url: 'https://example.test/browser.zip', sha256: 'a'.repeat(64), size_bytes: 300000, installed_bytes: 600000 };
  let state: FlowerBrowserInstallation = { enabled: true, state: 'not_installed', launch: { state: 'installation_required' }, package: pkg, directory: '/browser', received_bytes: 0, storage_bytes: 0 };
  let observed: FlowerBrowserInstallationSnapshot | undefined;
  const actions: string[] = [];
  const bridge = bridgeFor(request => {
    expect(request.environment_id).toBe(environmentID);
    expect(request.expected_runtime_started_at_unix_ms).toBe(100);
    const input = request.body as FlowerBrowserInstallRequest | undefined;
    if (request.method === 'POST' && input) {
      actions.push(input.action);
      if (input.action === 'start') state = { ...state, state: 'uploading', operation_id: 'operation', received_bytes: 0 };
      if (input.action === 'chunk') state = { ...state, received_bytes: input.offset! + atob(input.data!).length };
      if (input.action === 'complete') state = { ...state, state: 'installed', launch: { state: 'ready' } };
    }
    return { ...state };
  });
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  const desktop: BrowserPackageBridge = { request: vi.fn(async input => {
    if (input.action === 'acquire') { await paused; return { ok: true, package: pkg }; }
    if (input.action === 'read') return { ok: true, data: new Uint8Array(Math.min(262144, pkg.size_bytes - input.offset)) };
    return { ok: true };
  }), subscribe: () => () => {} };
  const browserWindow = window as Window & { redevenBrowserPackage?: BrowserPackageBridge };
  const prior = browserWindow.redevenBrowserPackage;
  browserWindow.redevenBrowserPackage = desktop;
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: environmentID, expectedRuntimeStartedAt: 100, signal: lifetime.signal,
    isAvailable: () => selected === environmentID && incarnation === 100, browserTransferAvailable: () => incarnation === 100 });
  const unsubscribe = adapter.computerManagement!.subscribeBrowserInstallation!(value => { observed = value; });
  try {
    await adapter.computerManagement!.installBrowser!({ action: 'start', source: 'upload', package_id: pkg.id });
    await vi.waitFor(() => expect(desktop.request).toHaveBeenCalled());
    selected = 'another-environment';
    lifetime.abort();
    if (restart) incarnation = 200;
    release();
    await vi.waitFor(() => expect(observed?.transfer_active).toBe(false));
    if (restart) expect(actions).toEqual([]);
    else { expect(actions).toEqual(['start', 'chunk', 'chunk', 'complete']); expect(observed?.state).toBe('installed'); }
    await expect(adapter.computerManagement!.installBrowser!({ action: 'start', source: 'upload', package_id: pkg.id })).rejects.toThrow();
  } finally { release(); unsubscribe(); browserWindow.redevenBrowserPackage = prior; }
});

it('transports message revisions through the actual Desktop route allowlist',async()=>{
 const calls:RuntimeFlowerRequest[]=[];
 const draft={storage_generation:'generation',item_id:'user:old',turn_id:'old',input_fingerprint:'a'.repeat(64),prompt:'old',references:[],reference_ids:[],attachments:[]};
 const bridge=bridgeFor(request=>{expect(runtimeFlowerPath(request.path)).toBe(request.path);expect(runtimeFlowerMethodAllowed(request.path,request.method)).toBe(true);calls.push(request);return draft;});
 const adapter=createLocalEnvironmentFlowerSurfaceAdapter(bridge);
 expect(await adapter.prepareMessageEdit!('thread-1')).toEqual(draft);
 await adapter.loadMessageEditHistory!('thread-1','edit-message:key');
 await adapter.editLastMessage!('thread-1',{client_request_id:'key',storage_generation:'generation',item_id:'user:old',stop_active:true,expected_input_fingerprint:draft.input_fingerprint,prompt:'new',retained_attachment_ids:['image'],retained_reference_ids:['ref'],attachment_ids:['added-image'],staging_scope:stagingScope('thread-1')});
 expect(calls[1].path).toBe('/_redeven_proxy/api/ai/threads/thread-1/message-edit?revision_request_key=edit-message%3Akey');
 expect(calls[2]).toMatchObject({method:'POST',path:'/_redeven_proxy/api/ai/threads/thread-1/message-edit',staging_scope_id:'staging_thread-1',staging_capability:'secret_thread-1',body:{storage_generation:'generation',item_id:'user:old',stop_active:true,content:{text:'new',retained_attachment_ids:['image'],retained_reference_ids:['ref'],attachments:[{attachment_id:'added-image'}]}}});
 expect(JSON.stringify(calls[2].body)).not.toContain('secret');
});


it.each(['draft', 'history'])('cancels message-edit %s through Desktop read ownership', async kind => {
 const bridge = bridgeFor(() => new Promise(() => {}));
 const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge);
 const controller = new AbortController();
 const pending = kind === 'draft' ? adapter.prepareMessageEdit!('thread-1', controller.signal)
  : adapter.loadMessageEditHistory!('thread-1', 'revision', controller.signal);
 const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
 await vi.waitFor(() => expect(bridge.requestRuntimeFlower).toHaveBeenCalled());
 const request = vi.mocked(bridge.requestRuntimeFlower).mock.calls[0]![0];
 expect(request.read_id).toEqual(expect.any(String));
 controller.abort(); await rejected;
 expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledWith(request.read_id);
});

it('cancels a pending prediction on its original runtime and thread', async () => {
  const bridge = bridgeFor(() => new Promise(() => {}));
  const adapter = createLocalEnvironmentFlowerSurfaceAdapter(bridge, { runtimeEnvironmentID: 'env-selected' });
  const controller = new AbortController();
  const body = { expected_turn_id: 'turn', expected_run_id: 'run', expected_settings_revision: 4 };
  const pending = adapter.predictComposer!('thread/id', body, controller.signal);
  const request = vi.mocked(bridge.requestRuntimeFlower).mock.calls[0]![0];
  expect(request).toEqual({ method: 'POST', path: '/_redeven_proxy/api/ai/threads/thread%2Fid/composer-prediction',
    environment_id: 'env-selected', body, read_id: expect.any(String) });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(bridge.cancelRuntimeFlowerRead).toHaveBeenCalledExactlyOnceWith(request.read_id);
});
