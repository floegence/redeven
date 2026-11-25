// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const registeredSource = Object.freeze({ acquire: vi.fn() });
const privateRegisteredSource = Object.freeze({ acquire: vi.fn() });
const createControlplaneArtifactSource = vi.fn((_options: Record<string, unknown>) => registeredSource);
const createPrivateLoopbackControlplaneArtifactSource = vi.fn(
  (_options: Record<string, unknown>) => privateRegisteredSource,
);

vi.mock('@floegence/floe-webapp-boot/artifact-source', () => ({
  createControlplaneArtifactSource,
  createPrivateLoopbackControlplaneArtifactSource,
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify({ data: body }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(message: string, status: number, extras?: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ error: { message, ...extras } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function validDirectArtifact(): unknown {
	return JSON.parse('{"correlation":{"tags":[],"v":5},"path":{"candidates":[{"carrier":"websocket","id":"issuer-ws","tls":{"mode":"ca"},"url":"wss://issuer.example/flowersec/v5/direct","wire_profile":"flowersec-direct/5"}],"kind":"direct","listener_audience":"issuer-audience","rendezvous_group_id":"issuer-group","routing_token":"QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI"},"profile":"flowersec/5","scoped":[],"session":{"allowed_suites":[1,2],"channel_id":"issuer-shared","contract_hash_b64u":"xp-mfuQwg2CBB0q3Sg4qbB_dSJTPETdhU7V1TdSNf7s","default_suite":1,"e2ee_psk_b64u":"QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI","establish_timeout_seconds":30,"idle_timeout_seconds":60,"init_expire_at_unix_s":2000000000,"max_inbound_streams":32,"rekey_completion_timeout_seconds":30,"rekey_prepare_timeout_seconds":10,"selected_features":0},"v":5}');
}

describe('controlplaneApi local access flow', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    registeredSource.acquire.mockClear();
    createControlplaneArtifactSource.mockClear();
    createPrivateLoopbackControlplaneArtifactSource.mockClear();
    window.history.replaceState(null, document.title, '/_redeven_proxy/env/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects local runtime from public access status even while locked', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/local/access/status') {
        expect(init?.credentials).toBe('same-origin');
        return jsonResponse({ password_required: true, unlocked: false });
      }
      if (String(input) === '/api/local/runtime') {
        expect(init?.credentials).toBe('same-origin');
        return errorResponse('access password required', 423, { code: 'ACCESS_PASSWORD_REQUIRED' });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const runtime = await mod.getLocalRuntime();

    expect(runtime).toMatchObject({
      mode: 'local',
      env_public_id: 'env_local',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('loads desktop-managed runtime metadata after the local session is unlocked', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/local/access/status') {
        expect(init?.credentials).toBe('same-origin');
        return jsonResponse({ password_required: true, unlocked: true });
      }
      if (String(input) === '/api/local/runtime') {
        expect(init?.credentials).toBe('same-origin');
        return jsonResponse({
          mode: 'local',
          env_public_id: 'env_local',
          effective_run_mode: 'hybrid',
          remote_enabled: true,
        });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const runtime = await mod.refreshLocalRuntime();

    expect(runtime).toEqual({
      mode: 'local',
      env_public_id: 'env_local',
      effective_run_mode: 'hybrid',
      remote_enabled: true,
      runtime_service: undefined,
      access_status: { password_required: true, unlocked: true },
    });
  });

  it('shares one runtime load across concurrent first reads', async () => {
    let resolveAccess!: (response: Response) => void;
    const accessResponse = new Promise<Response>((resolve) => {
      resolveAccess = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/local/access/status') return accessResponse;
      if (String(input) === '/api/local/runtime') {
        return jsonResponse({ mode: 'local', env_public_id: 'env_local' });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const first = mod.getLocalRuntime();
    const second = mod.getLocalRuntime();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveAccess(jsonResponse({ password_required: false, unlocked: true }));
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries runtime discovery after an in-flight load fails', async () => {
    let runtimeRequests = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/local/access/status') {
        return jsonResponse({ password_required: false, unlocked: true });
      }
      if (String(input) === '/api/local/runtime') {
        runtimeRequests += 1;
        if (runtimeRequests === 1) throw new Error('runtime unavailable');
        return jsonResponse({ mode: 'local', env_public_id: 'env_local' });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    await expect(mod.getLocalRuntime()).rejects.toThrow('runtime unavailable');
    await expect(mod.getLocalRuntime()).resolves.toMatchObject({ mode: 'local' });
    expect(runtimeRequests).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('does not let an older first read overwrite a refreshed runtime', async () => {
    let resolveInitialRuntime!: (response: Response) => void;
    const initialRuntimeResponse = new Promise<Response>((resolve) => {
      resolveInitialRuntime = resolve;
    });
    let runtimeRequests = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/local/access/status') {
        return jsonResponse({ password_required: false, unlocked: true });
      }
      if (String(input) === '/api/local/runtime') {
        runtimeRequests += 1;
        if (runtimeRequests === 1) return initialRuntimeResponse;
        return jsonResponse({ mode: 'local', env_public_id: 'env_refreshed' });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const initial = mod.getLocalRuntime();
    await vi.waitFor(() => expect(runtimeRequests).toBe(1));

    await expect(mod.refreshLocalRuntime()).resolves.toMatchObject({ env_public_id: 'env_refreshed' });
    resolveInitialRuntime(jsonResponse({ mode: 'local', env_public_id: 'env_initial' }));
    await expect(initial).resolves.toMatchObject({ env_public_id: 'env_initial' });
    await expect(mod.getLocalRuntime()).resolves.toMatchObject({ env_public_id: 'env_refreshed' });
    expect(runtimeRequests).toBe(2);
  });

  it('posts unlock with same-origin credentials so the local session cookie can be stored', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/local/access/unlock');
      expect(init?.method).toBe('POST');
      expect(init?.credentials).toBe('same-origin');
      expect(String(init?.body)).toBe(JSON.stringify({ password: 'secret' }));
      return jsonResponse({ unlocked: true, resume_token: 'resume123' });
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const out = await mod.unlockLocalAccess('secret');

    expect(out).toEqual({ unlocked: true, resume_token: 'resume123' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('accepts unlock responses that only return a resume token', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ resume_token: 'resume123' }));
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const out = await mod.unlockLocalAccess('secret');

    expect(out).toEqual({ unlocked: true, resume_token: 'resume123' });
  });

  it('preserves retry-after metadata for unlock cooldown responses', async () => {
    const fetchMock = vi.fn(async () => errorResponse('Too many incorrect password attempts.', 429, {
      code: 'ACCESS_PASSWORD_RETRY_LATER',
      retry_after_ms: 30_000,
    }));
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    await expect(mod.unlockLocalAccess('wrong')).rejects.toMatchObject({
      message: 'Too many incorrect password attempts.',
      retryAfterMs: 30_000,
      status: 429,
      code: 'ACCESS_PASSWORD_RETRY_LATER',
    });
  });

  it('returns one stable local source whose acquire fetch stages the matching plugin credential', async () => {
    const auth = await import('./localAccessAuth');
    auth.writeLocalAccessResumeToken('resume123');
    const controller = new AbortController();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/local/direct/connect_artifact');
      expect(init?.method).toBe('POST');
      expect(init?.credentials).toBe('same-origin');
      expect(init?.signal?.aborted).toBe(false);
      expect(new Headers(init?.headers).get(auth.getLocalAccessResumeHeaderName())).toBe('resume123');
      return jsonResponse({
        plugin_session_credential: 'plugin-generation-secret',
        channel_id: 'ch_local',
        v: 1,
        connect_artifact: JSON.stringify(validDirectArtifact()),
        critical_scope_projection_json: '{"scope":"proxy.runtime"}',
        spend_scope: {
          v: 1,
          receipt: 'r1.local.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          artifact_digest_b64u: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          projection_digest_b64u: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
          launcher_origin: window.location.origin,
          runtime_origin: window.location.origin,
          app_origin: window.location.origin,
          consumer: 'trusted',
          target_binding: {
            v: 1,
            kind: 'env',
            env_public_id: 'env_local',
            floe_app: 'com.floegence.redeven.agent',
            launcher_kind: 'env',
            launcher_id: 'env_local',
          },
          expires_at: '2033-05-18T03:33:20Z',
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const beforeAcquire = vi.fn();
    const afterCredentialStaged = vi.fn();
    const mod = await import('./controlplaneApi');
    const source = await mod.createLocalDirectArtifactSource({
      transport: 'public_tls',
      beforeAcquire,
      afterCredentialStaged,
    });

    expect(source).toBe(registeredSource);
    expect(createControlplaneArtifactSource).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: window.location.origin,
      endpointId: 'env_local',
      fetch: expect.any(Function),
      commitSpend: expect.any(Function),
      validateSpendBinding: expect.any(Function),
    }));
    const sourceOptions = createControlplaneArtifactSource.mock.calls[0]?.[0] as {
      fetch: typeof globalThis.fetch;
    };
    const acquisitionResponse = await sourceOptions.fetch('http://localhost:3000/v1/connect/artifact', {
      method: 'POST',
      signal: controller.signal,
    });
    expect(acquisitionResponse.ok).toBe(true);
    await expect(acquisitionResponse.json()).resolves.toMatchObject({
      v: 1,
      critical_scope_projection_json: '{"scope":"proxy.runtime"}',
    });
    expect(beforeAcquire).toHaveBeenCalledWith({ signal: controller.signal });
    expect(afterCredentialStaged).toHaveBeenCalledTimes(1);
    const binding = afterCredentialStaged.mock.calls[0]?.[0];
    expect(binding).toMatchObject({ channelID: 'ch_local', generation: expect.any(Number) });
    const pluginCredential = await import('./pluginSessionCredential');
    expect(pluginCredential.readPluginSessionCredential()).toBe('');
    expect(pluginCredential.activatePluginSessionCredential(binding)).toBe(true);
    expect(pluginCredential.readPluginSessionCredential()).toBe('plugin-generation-secret');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('selects the private artifact source only for the explicit Desktop transport', async () => {
    const mod = await import('./controlplaneApi');
    const source = await mod.createLocalDirectArtifactSource({
      transport: 'desktop_private_bridge_v2',
    });

    expect(source).toBe(privateRegisteredSource);
    expect(createPrivateLoopbackControlplaneArtifactSource).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: window.location.origin,
        endpointId: 'env_local',
      }),
    );
    expect(createControlplaneArtifactSource).not.toHaveBeenCalled();
  });

  it('waits for the exact plugin binding and accepts the empty 204 readiness response', async () => {
    const auth = await import('./localAccessAuth');
    auth.writeLocalAccessResumeToken('resume-ready');
    const pluginCredential = await import('./pluginSessionCredential');
    const binding = pluginCredential.replacePendingPluginSessionCredential('ch-ready', 'ready-secret');
    expect(binding).toMatchObject({ channelID: 'ch-ready', generation: expect.any(Number) });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/local/plugin/session/ready');
      expect(init?.method).toBe('POST');
      expect(init?.credentials).toBe('same-origin');
      expect(String(init?.body)).toBe(JSON.stringify({ channel_id: 'ch-ready' }));
      expect(new Headers(init?.headers).get('X-Redeven-Plugin-Session')).toBe('ready-secret');
      expect(new Headers(init?.headers).get(auth.getLocalAccessResumeHeaderName())).toBe('resume-ready');
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    await expect(mod.waitForLocalPluginSessionReady(binding!, new AbortController().signal)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preserves the server retry deadline on local artifact failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429, headers: { 'retry-after': '12' } })));
    const mod = await import('./controlplaneApi');
    await mod.createLocalDirectArtifactSource({ transport: 'public_tls' });
    const options = createControlplaneArtifactSource.mock.calls[0]![0] as { fetch: typeof fetch };
    const response = await options.fetch('ignored');
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('12');
  });

  it('preserves local access expiry as a terminal artifact-source response', async () => {
    const fetchMock = vi.fn(async () => errorResponse('access password required', 423, {
      code: 'ACCESS_PASSWORD_REQUIRED',
    }));
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    await mod.createLocalDirectArtifactSource({ transport: 'public_tls' });
    const sourceOptions = createControlplaneArtifactSource.mock.calls[0]?.[0] as {
      fetch: typeof globalThis.fetch;
    };
    const response = await sourceOptions.fetch('https://localhost:3000/v1/connect/artifact', {
      method: 'POST',
      signal: new AbortController().signal,
    });

    expect(response.status).toBe(423);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'access_password_required' },
    });

    const actualBoot = await vi.importActual<typeof import('@floegence/floe-webapp-boot/artifact-source')>(
      '@floegence/floe-webapp-boot/artifact-source',
    );
    const actualSource = actualBoot.createControlplaneArtifactSource(
      sourceOptions as Parameters<typeof actualBoot.createControlplaneArtifactSource>[0],
    );
    await expect(actualSource.acquire({ signal: new AbortController().signal })).resolves.toEqual({
      kind: 'failure',
      code: 'connection_failed',
      disposition: { kind: 'terminal' },
    });
  });

  it('keeps the Local UI spend body complete and applies local access authority', async () => {
    const auth = await import('./localAccessAuth');
    auth.writeLocalAccessResumeToken('resume-spend');
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    await mod.createLocalDirectArtifactSource({ transport: 'public_tls' });
    const sourceOptions = createControlplaneArtifactSource.mock.calls[0]?.[0] as {
      commitSpend: (request: Record<string, any>, signal?: AbortSignal) => Promise<void>;
    };
    const signal = new AbortController().signal;
    const targetBinding = { v: 1, kind: 'env', env_public_id: 'env_local' };
    await sourceOptions.commitSpend({
      attemptId: 'attempt-local',
      receipt: 'receipt-local',
      artifactDigestB64u: 'artifact-local',
      projectionDigestB64u: 'projection-local',
      launcherOrigin: window.location.origin,
      runtimeOrigin: window.location.origin,
      appOrigin: window.location.origin,
      consumer: 'trusted',
      targetBinding,
      expiresAt: '2033-05-18T03:33:20Z',
    }, signal);

    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(input)).toBe('/api/local/direct/artifact/spend');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.signal).toBe(signal);
    expect(new Headers(init?.headers).get(auth.getLocalAccessResumeHeaderName())).toBe('resume-spend');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(JSON.parse(String(init?.body))).toEqual({
      attempt_id: 'attempt-local',
      receipt: 'receipt-local',
      artifact_digest_b64u: 'artifact-local',
      projection_digest_b64u: 'projection-local',
      launcher_origin: window.location.origin,
      runtime_origin: window.location.origin,
      app_origin: window.location.origin,
      consumer: 'trusted',
      target_binding: targetBinding,
      expires_at: '2033-05-18T03:33:20Z',
    });
  });

  it('loads local environment detail only when the caller selects the local source explicitly', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/local/environment') {
        expect(init?.credentials).toBe('same-origin');
        return jsonResponse({
          public_id: 'env_local',
          name: 'Local Environment',
          namespace_public_id: 'ns_local',
          status: 'online',
          lifecycle_status: 'running',
        });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const out = await mod.getEnvironment({ source: 'local', envId: 'env_provider' });

    expect(out).toMatchObject({
      public_id: 'env_local',
      name: 'Local Environment',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('routes controlplane environment detail explicitly even when local runtime is reachable', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/srv/v1/floeproxy/environments/env_provider') {
        expect(init?.credentials).toBe('include');
        return jsonResponse({
          public_id: 'env_provider',
          name: 'Provider Demo',
          namespace_public_id: 'ns_provider',
          status: 'online',
          lifecycle_status: 'running',
        });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const out = await mod.getEnvironment({ source: 'controlplane', envId: 'env_provider' });

    expect(out).toMatchObject({
      public_id: 'env_provider',
      name: 'Provider Demo',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/local/environment', expect.anything());
  });

  it('loads local latest-version metadata only when the caller selects the local source explicitly', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/local/agent/version/latest') {
        expect(init?.credentials).toBe('same-origin');
        return jsonResponse({
          latest_version: 'v1.2.0',
          recommended_version: 'v1.2.0',
          upgrade_policy: 'self_upgrade',
        });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const out = await mod.getAgentLatestVersion({ source: 'local', envId: 'env_provider' });

    expect(out).toMatchObject({
      latest_version: 'v1.2.0',
      recommended_version: 'v1.2.0',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('routes controlplane latest-version metadata explicitly even when local runtime is reachable', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/srv/v1/floeproxy/environments/env_provider/agent/version/latest') {
        expect(init?.credentials).toBe('include');
        return jsonResponse({
          latest_version: 'v2.0.0',
          recommended_version: 'v2.0.0',
          upgrade_policy: 'desktop_release',
        });
      }
      throw new Error(`unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const mod = await import('./controlplaneApi');
    const out = await mod.getAgentLatestVersion({ source: 'controlplane', envId: 'env_provider' });

    expect(out).toMatchObject({
      latest_version: 'v2.0.0',
      recommended_version: 'v2.0.0',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/local/agent/version/latest', expect.anything());
  });
});
