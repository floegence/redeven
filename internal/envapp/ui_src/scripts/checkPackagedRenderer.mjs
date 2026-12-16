#!/usr/bin/env node

import { createHash, X509Certificate } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer as createHTTPServer } from 'node:http';
import { createServer as createHTTPSServer } from 'node:https';
import { mkdtemp, mkdir, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { findUnapprovedWasmAssets } from './packagedWasmPolicy.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '../../../..');
const distDir = path.resolve(scriptDir, '../../ui/dist/env');
const terminalAgentIconManifestPath = path.join(repoRoot, 'assets/terminal_agent_icons.json');
const flowersecSmokePeerDir = path.join(scriptDir, 'flowersec-smoke-peer');
const entryPath = '/_redeven_proxy/env/';
const assetPrefix = `${entryPath}assets/`;
const pluginMarketCatalogPath = '/_redeven_proxy/api/app-market/catalog';
const pluginMarketRefreshPath = `${pluginMarketCatalogPath}/refresh`;
const pluginMarketEventsPath = `${pluginMarketCatalogPath}/events`;
const hashedAssetPattern = /-[A-Za-z0-9_-]{8,}\.(?:css|js)$/;
const builtPluginPackageHashes = Object.freeze({
  package_sha256: 'sha256:954894fbc63c3490fe011c9a6baf8985258a3c9c98a16827ed8342aaf438ed32',
  manifest_sha256: 'sha256:ab8c23c53758bba5165fd4d50c7972e94791dd1ccff75de02c51c554767fb12b',
  entries_sha256: 'sha256:8b043db413f20ae08be6252f74bbd82fc17a82592192d40c9947a5fcb9983c0f',
});
const builtPluginRelease = Object.freeze({
  channel: 'stable', publisher_id: 'github.repo.1289352675', app_id: 'github.repo.1289352675.metrics', version: '4.4.9',
  ...Object.fromEntries(Object.entries(builtPluginPackageHashes).map(([key, value]) => [key, value.slice('sha256:'.length)])),
  source: { provider: 'github', repository_id: 1289352675, repository_owner: 'floegence',
    repository_name: 'redeven-official-plugins', release_id: 21, tag: 'metrics-v4.4.9', target_commit: 'a'.repeat(40) },
  asset: { asset_id: 22, name: 'metrics-4.4.9.redevplugin', size: 42, sha256: 'b'.repeat(64),
    url: 'https://github.com/floegence/redeven-official-plugins/releases/download/metrics-v4.4.9/metrics-4.4.9.redevplugin' },
});
const builtPluginInstanceID = 'plugini_built_renderer';
const builtPluginPresentationSHA256 = `sha256:${'1'.repeat(64)}`;
const builtPluginReleaseIdentityDigest = 'sha256:824e51f410a597845d546835e61271b8a530044c51e2d14a098eb847adf1e181';
const builtPluginContractSetSHA256 = 'sha256:9229d7b5a76273a40818deb9fedb64ee83146cf11ec66edda20743c38eebd9ab';
const builtPluginSummarySHA256 = 'sha256:ef067082e92647c5e5ab73787bc2f5e6d83ce9a60be56daf738293103e9d9673';
const builtPluginSecuritySummary = {
  summary_sha256: builtPluginSummarySHA256,
  permissions: [{ permission_id: 'metrics.read', methods: ['metrics.list'], required: true, effects: ['read'] }],
  methods: [], capability_contracts: [], workers: [], network: [], storage: [], secret_refs: [], core_actions: [], intents: [], surfaces: [],
};
const builtPluginInstallPreview = {
  release: builtPluginRelease, security_summary: builtPluginSecuritySummary,
  release_identity_digest: builtPluginReleaseIdentityDigest, manifest_sha256: builtPluginPackageHashes.manifest_sha256,
  contract_set_sha256: builtPluginContractSetSHA256, summary_sha256: builtPluginSummarySHA256,
};
const builtPluginInspectRequest = {
  intent: { action: 'install' },
  expected_archive_sha256: builtPluginRelease.asset.sha256,
  expected_app_id: builtPluginRelease.app_id, expected_publisher_id: builtPluginRelease.publisher_id,
  expected_version: builtPluginRelease.version, expected_package_sha256: builtPluginPackageHashes.package_sha256,
  expected_security_summary_sha256: builtPluginSummarySHA256, expected_contract_set_sha256: builtPluginContractSetSHA256,
  source: { kind: 'github_repository', url: 'https://github.com/floegence/redeven-official-plugins', host: 'redeven',
    tag: builtPluginRelease.source.tag, app_id: builtPluginRelease.app_id,
    repository_id: '1289352675', release_id: '21', asset_id: '22' },
};
const builtPluginProvenance = {
  kind: 'github_repository', repository_id: '1289352675', release_id: '21', asset_id: '22',
  repository_url: builtPluginInspectRequest.source.url, owner: 'floegence', repository: 'redeven-official-plugins',
  resolved_commit_sha: builtPluginRelease.source.target_commit, release_tag: builtPluginRelease.source.tag,
  asset_name: builtPluginRelease.asset.name, package_sha256: builtPluginPackageHashes.package_sha256,
  resolved_at: '2026-11-06T00:00:00Z',
};
const builtPluginInspection = {
  inspection_id: 'inspection_built_renderer', expires_at: '2099-01-01T00:00:00Z',
  intent: { action: 'install', plugin_instance_id: builtPluginInstanceID },
  publisher_id: builtPluginRelease.publisher_id, app_id: builtPluginRelease.app_id, version: builtPluginRelease.version,
  inspected_hashes: builtPluginPackageHashes, source_provenance: builtPluginProvenance,
  execution_approval: { state: 'pending', reason_codes: [], assessed_at: '2026-11-06T00:00:00Z' },
  update_eligibility: { state: 'manual_only', reason_codes: [], assessed_at: '2026-11-06T00:00:00Z' },
  security_summary: builtPluginSecuritySummary, presentation: builtPluginPresentationCatalog(),
};
const pluginMarketDetailPath = `/_redeven_proxy/api/app-market/apps/${builtPluginRelease.app_id}`;
const builtPluginPackageURL = builtPluginRelease.asset.url;

const builtDistProxyRuntimeProjection = JSON.stringify({
  scope: 'proxy.runtime',
  scope_version: 2,
  critical: true,
  payload: {
    appBasePath: entryPath,
    http: { additionalPathPrefixes: ['/_redeven_proxy/api/', '/_redevplugin/api/plugins'], extraRequestHeaders: ['X-ReDevPlugin-CSRF', 'X-ReDevPlugin-Expected-Management-Revision'] },
    limits: { maxBodyBytes: 256 * 1024 * 1024 },
    mode: 'service_worker',
    serviceWorker: {
      scope: entryPath,
      scriptUrl: `${entryPath}_redeven_sw.js`,
    },
    version: 2,
  },
});
const builtDistTargetBinding = Object.freeze({
  v: 1,
  kind: 'env',
  env_public_id: 'env_local',
  floe_app: 'com.floegence.redeven.agent',
  launcher_kind: 'env',
  launcher_id: 'env_local',
});

function sha256Base64URL(value) {
  return createHash('sha256').update(value).digest('base64url');
}

function builtDistSpendScope({ artifactJSON, origin, expiresAt }) {
  return {
    v: 1,
    receipt: `r1.built-dist.${sha256Base64URL(`receipt:${artifactJSON}`)}`,
    artifact_digest_b64u: sha256Base64URL(artifactJSON),
    projection_digest_b64u: sha256Base64URL(builtDistProxyRuntimeProjection),
    launcher_origin: origin,
    runtime_origin: origin,
    app_origin: origin,
    consumer: 'trusted',
    target_binding: builtDistTargetBinding,
    expires_at: expiresAt,
  };
}

async function createBuiltDistTLS() {
  const directory = await mkdtemp(path.join(tmpdir(), 'redeven-built-dist-flowersec-'));
  const certificatePath = path.join(directory, 'certificate.pem');
  const privateKeyPath = path.join(directory, 'private-key.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-days', '1', '-sha256', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', privateKeyPath, '-out', certificatePath,
  ], { stdio: 'ignore' });
  const certificate = await readFile(certificatePath, 'utf8');
  const privateKey = await readFile(privateKeyPath, 'utf8');
  const parsedCertificate = new X509Certificate(certificate);
  const certificateHash = createHash('sha256').update(parsedCertificate.raw).digest('base64');
  const certificateSPKIHash = createHash('sha256').update(parsedCertificate.publicKey.export({
    type: 'spki',
    format: 'der',
  })).digest('base64');
  return {
    directory,
    certificatePath,
    privateKeyPath,
    certificate,
    privateKey,
    certificateHash,
    certificateSPKIHash,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}

async function startFlowersecSmokePeer({ tls, allowedOrigin, httpUpstream, onEvent, gitReady = false, visualWorkspace = false, fileContinuity = false }) {
  if (!tls?.certificatePath || !tls?.privateKeyPath) {
    throw new Error('Flowersec smoke peer requires an explicit TLS identity');
  }
  const child = spawn('go', [
    'run', '.',
    '--certificate', tls.certificatePath,
    '--private-key', tls.privateKeyPath,
    '--allowed-origin', allowedOrigin,
    ...(httpUpstream ? ['--http-upstream', httpUpstream] : []),
    ...(gitReady ? ['--visual-git'] : []),
    ...(visualWorkspace ? ['--visual-git-workspace'] : []),
    ...(fileContinuity ? ['--file-continuity'] : []),
  ], {
    cwd: flowersecSmokePeerDir,
    env: { ...process.env, GOWORK: 'off' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const lines = createInterface({ input: child.stdout });
  let ready;
  try {
    ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Flowersec smoke peer startup timed out')), 30_000);
      const rejectOnExit = (code, signal) => {
        clearTimeout(timer);
        reject(new Error(`Flowersec smoke peer exited before ready (${code ?? signal}): ${stderr.trim()}`));
      };
      child.once('exit', rejectOnExit);
      lines.on('line', (line) => {
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          return;
        }
        if (message.type === 'event') {
          onEvent?.(message.event);
          return;
        }
        if (message.type === 'ready') {
          clearTimeout(timer);
          child.off('exit', rejectOnExit);
          resolve(message);
        }
      });
    });
  } catch (error) {
    lines.close();
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
    if (child.exitCode === null) child.kill('SIGTERM');
    throw error;
  }
  let closed = false;
  return {
    ...ready,
    close: async () => {
      if (closed) return;
      closed = true;
      const exited = new Promise((resolve, reject) => {
        const timer = setTimeout(() => child.kill('SIGKILL'), 5_000);
        child.once('exit', (code, signal) => {
          clearTimeout(timer);
          lines.close();
          if (code === 0) resolve();
          else reject(new Error(`Flowersec smoke peer failed (${code ?? signal}): ${stderr.trim()}`));
        });
      });
      child.stdin.end();
      await exited;
    },
  };
}

async function trustBuiltDistWebTransport(page, tls) {
  await page.addInitScript(({ certificateHash }) => {
    const NativeWebTransport = globalThis.WebTransport;
    if (typeof NativeWebTransport !== 'function') return;
    const certificateBytes = Uint8Array.from(atob(certificateHash), (character) => character.charCodeAt(0));
    globalThis.WebTransport = class BuiltDistWebTransport extends NativeWebTransport {
      constructor(url, options = {}) {
        super(url, {
          ...options,
          serverCertificateHashes: [{ algorithm: 'sha-256', value: certificateBytes }],
        });
      }
    };
  }, { certificateHash: tls.certificateHash });
}

function parseReportPath(args) {
  const index = args.indexOf('--report');
  if (index === -1) return '';
  const value = String(args[index + 1] ?? '').trim();
  if (!value) throw new Error('--report requires a file path');
  return path.resolve(value);
}

function contentType(filePath) {
  switch (path.extname(filePath).toLowerCase()) {
    case '.css': return 'text/css; charset=utf-8';
    case '.html': return 'text/html; charset=utf-8';
    case '.js': return 'text/javascript; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.png': return 'image/png';
    case '.svg': return 'image/svg+xml';
    case '.woff': return 'font/woff';
    case '.woff2': return 'font/woff2';
    default: return 'application/octet-stream';
  }
}

async function readExpectedTerminalAgentIconFiles() {
  const manifest = JSON.parse(await readFile(terminalAgentIconManifestPath, 'utf8'));
  if (manifest.schema_version !== 2 || !Array.isArray(manifest.assets)) {
    throw new Error('terminal Agent CLI icon manifest is invalid');
  }
  const files = manifest.assets.flatMap((asset) => [asset.file, asset.light_file, asset.dark_file]
    .filter((file) => file != null)
    .map((file) => String(file)));
  if (files.some((file) => !/^[a-z-]+\.svg$/u.test(file)) || new Set(files).size !== files.length) {
    throw new Error('terminal Agent CLI icon manifest contains invalid or duplicate files');
  }
  return files.sort();
}

function jsonResponse(response, value) {
  response.writeHead(200, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(value));
}

async function readJSONRequest(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}


function builtPluginMarketSnapshot() {
  return {
    schema_version: 'redeven.app_market_snapshot.v1',
    generation: 1,
    etag: '"catalog-g1"',
    cached_at: '2026-08-01T10:00:00Z',
    stale: false,
    source: 'remote',
    apps: [{
      app_id: builtPluginRelease.app_id,
      publisher_id: builtPluginRelease.publisher_id,
      source_kind: 'official',
      presentation: {
        default_locale: 'en-US',
        locales: [{
          locale: 'en-US',
          app_name: 'Fixture Plugin',
          publisher_name: 'Fixture Publisher',
          summary: 'A repository-bound plugin fixture for renderer verification.',
          keywords: ['fixture'],
        }],
      },
      categories: ['development'],
      channels: ['stable'],
      latest: {
        channel: 'stable',
        version: builtPluginRelease.version,
        availability_status: 'visible',
        install_preview: builtPluginInstallPreview,
      },
      release: builtPluginRelease,
    }],
  };
}

function builtPluginPresentationCatalog() {
  return {
    default_locale: 'en-US',
    locales: [{
      locale: 'en-US',
      app_name: 'Fixture Plugin',
      publisher_name: 'Fixture Publisher',
      summary: 'A repository-bound plugin fixture for renderer verification.',
      description: ['This fixture exercises the verified plugin presentation path.'],
      highlights: ['Provides deterministic renderer verification data.'],
      keywords: ['fixture'],
      surfaces: [{ surface_id: 'plugin.primary', label: 'Fixture Surface' }],
      settings: [],
    }],
  };
}

function builtPluginMarketDetail() {
  const presentation = builtPluginPresentationCatalog();
  return {
    app_id: builtPluginRelease.app_id,
    publisher_id: builtPluginRelease.publisher_id,
    presentation: {
      default_locale: presentation.default_locale,
      locales: presentation.locales,
    },
    categories: ['development'],
    channels: ['stable'],
    repository: {
      provider: 'github',
      repository_id: 1289352675,
      owner: 'floegence',
      name: 'redeven-official-plugins',
      url: builtPluginInspectRequest.source.url,
    },
    status: 'visible',
    latest: [{ channel: 'stable', version: builtPluginRelease.version, availability_status: 'visible' }],
  };
}

function builtPluginInstalledPlugin() {
  return {
    plugin_instance_id: builtPluginInstanceID,
    publisher_id: builtPluginRelease.publisher_id,
    app_id: builtPluginRelease.app_id,
    version: builtPluginRelease.version,
    active_fingerprint: builtPluginPackageHashes.package_sha256,
    package_hash: builtPluginPackageHashes.package_sha256,
    manifest_hash: builtPluginPackageHashes.manifest_sha256,
    entries_hash: builtPluginPackageHashes.entries_sha256,
    source_provenance: builtPluginProvenance,
    execution_approval: { state: 'user_approved', reason_codes: [], assessed_at: '2026-11-06T00:00:00Z' },
    update_eligibility: builtPluginInspection.update_eligibility,
    security_summary: builtPluginSecuritySummary,
    automatic_updates: false,
    enable_state: 'enabled',
    action_state: {
      can_open: true,
      can_enable: false,
      can_disable: true,
      can_uninstall: true,
    },
    policy_revision: 1,
    management_revision: 1,
    revoke_epoch: 0,
    manifest: {
      schema_version: 'redevplugin.manifest.v10',
      publisher: { publisher_id: builtPluginRelease.publisher_id, display_name: 'Fixture Publisher' },
      app: {
        app_id: builtPluginRelease.app_id,
        display_name: 'Fixture Plugin',
        version: builtPluginRelease.version,
      },
      api: { major: 1 },
      permissions: [],
      presentation: {
        locales: { default: 'en-US' },
      },
      surfaces: [{
        surface_id: 'plugin.primary',
        kind: 'view',
        intent: 'primary',
        label: 'Fixture Surface',
        entry: 'ui/index.html', web: { root: 'ui', spa: false },
      }],
      workers: [],
      methods: [],
    },
    presentation: builtPluginPresentationCatalog(),
    presentation_sha256: builtPluginPresentationSHA256,
    package_entries: [],
    installed_at: '2026-07-24T10:01:00Z',
    updated_at: '2026-07-24T10:01:00Z',
  };
}

async function createBuiltDistServer({ accessReady = false, pluginInstallFlow = false, pluginInitiallyInstalled = false, gitReady = false, visualWorkspace = false, fileContinuity = false, tls = null, flowersecPeerFactory = startFlowersecSmokePeer, assetDirectory = distDir, handleRequest, renewPeerOnConnect = false, personalUI = {} } = {}) {
  if (accessReady && (!tls?.certificate || !tls?.privateKey)) {
    throw new Error('connected built Env App dist server requires an explicit TLS identity');
  }
  let baseURL = '';
  let installedPlugin = pluginInitiallyInstalled ? builtPluginInstalledPlugin() : null;
  let inspectedPlugin = false;
  let installOperation = null;
  let directArtifact = null;
  let directArtifactJSON = '';
  let directArtifactExpiresAt = '';
  let flowersecPeer = null;
  let proxyUpstream = null;
  let issuedArtifacts = 0;
  let peerRenewal = Promise.resolve();
  const renewPeer = () => (peerRenewal = peerRenewal.then(async () => {
    await flowersecPeer?.close();
    flowersecPeer = await flowersecPeerFactory({
      httpUpstream: `http://127.0.0.1:${proxyUpstream.address().port}`, tls, gitReady, visualWorkspace, fileContinuity,
      allowedOrigin: new URL(baseURL).origin,
      onEvent: (event) => lifecycleEvents.push(event),
    });
    directArtifactJSON = flowersecPeer.artifact;
    directArtifact = JSON.parse(directArtifactJSON);
    directArtifactExpiresAt = flowersecPeer.expires_at;
  }));
  const lifecycleEvents = [];
  const artifactSpendRequests = [];
  const pluginRequests = [];
  const flowerRequests = [];
  let recovered;
  const runtimeRecovery = new Promise((resolve) => { recovered = resolve; });
  const requestHandler = async (request, response) => {
    try {
      const requestURL = new URL(request.url ?? '/', baseURL || 'http://127.0.0.1');
      if (requestURL.pathname.startsWith('/_redeven_proxy/api/ai/')) flowerRequests.push(requestURL.pathname);
      if (await handleRequest?.(request, response, requestURL)) return;
      if (accessReady && requestURL.pathname === '/_redeven_proxy/api/ui-cache-scope') {
        jsonResponse(response,{ok:true,data:{scope_id:'c'.repeat(64)}}); return;
      }
      if (accessReady && /^\/_redeven_proxy\/api\/personal-ui(?:\/client\/(?:environment|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}))?$/.test(requestURL.pathname)) {
        if (request.method === 'PUT') {
          const {section,revision,value}=await readJSONRequest(request);
          if ((personalUI[section]?.revision ?? 0)!==revision) { response.writeHead(409); response.end(); return; }
          personalUI[section]={revision:revision+1,value};
        }
        jsonResponse(response,{ok:true,data:personalUI}); return;
      }
      const pluginRequest = requestURL.pathname.startsWith('/_redevplugin/api/plugins');
      const pluginPayload = pluginRequest && request.method === 'POST' ? await readJSONRequest(request) : null;
      if (pluginRequest) pluginRequests.push({ method: request.method, path: requestURL.pathname, payload: pluginPayload });
      if (requestURL.pathname === '/api/local/access/status') {
        jsonResponse(response, { password_required: !accessReady, unlocked: accessReady });
        return;
      }
      if (requestURL.pathname === '/api/local/runtime') {
        jsonResponse(response, {
          env_public_id: 'env_built_dist_shell',
          effective_run_mode: 'local',
        });
        return;
      }
      if (accessReady && requestURL.pathname === '/api/local/environment') {
        jsonResponse(response, {
          public_id: 'env_built_dist_shell',
          name: 'Built dist shell',
          namespace_public_id: 'ns_built_dist_shell',
          status: 'online',
          lifecycle_status: 'running',
          permissions: {
            can_read: true,
            can_write: true,
            can_execute: true,
            can_admin: true,
            is_owner: true,
          },
        });
        return;
      }
      if (accessReady && requestURL.pathname === '/api/local/direct/connect_artifact') {
        if (renewPeerOnConnect && issuedArtifacts > 0) await renewPeer();
        issuedArtifacts += 1;
        lifecycleEvents.push('artifact_issued');
        jsonResponse(response, {
          v: 1,
          app_session_credential: 'built-dist-plugin-session',
          channel_id: directArtifact.session.channel_id,
          connect_artifact: directArtifactJSON,
          critical_scope_projection_json: builtDistProxyRuntimeProjection,
          spend_scope: builtDistSpendScope({
            artifactJSON: directArtifactJSON,
            origin: new URL(baseURL).origin,
            expiresAt: directArtifactExpiresAt,
          }),
        });
        return;
      }
      if (accessReady && requestURL.pathname === '/api/local/direct/artifact/spend') {
        const body = await readJSONRequest(request);
        const spendScope = builtDistSpendScope({
          artifactJSON: directArtifactJSON,
          origin: new URL(baseURL).origin,
          expiresAt: directArtifactExpiresAt,
        });
        const expected = {
          attempt_id: body.attempt_id,
          receipt: spendScope.receipt,
          artifact_digest_b64u: spendScope.artifact_digest_b64u,
          projection_digest_b64u: spendScope.projection_digest_b64u,
          launcher_origin: spendScope.launcher_origin,
          runtime_origin: spendScope.runtime_origin,
          app_origin: spendScope.app_origin,
          consumer: spendScope.consumer,
          target_binding: spendScope.target_binding,
          expires_at: spendScope.expires_at,
        };
        if (request.method !== 'POST'
          || !/^[A-Za-z0-9_-]{43}$/u.test(body.attempt_id)
          || JSON.stringify(body) !== JSON.stringify(expected)) {
          throw new Error(`unexpected built direct artifact spend request: ${JSON.stringify(body)}`);
        }
        artifactSpendRequests.push(body);
        lifecycleEvents.push('artifact_spent');
        response.writeHead(204);
        response.end();
        return;
      }
      if (accessReady && requestURL.pathname === '/_redeven_proxy/api/ai/threads') {
        jsonResponse(response, { threads: [] });
        return;
      }
      if (accessReady && requestURL.pathname === '/_redeven_proxy/api/settings') {
        // The composer lifecycle fixture represents a configured environment.
        // An empty settings object correctly opens product setup instead of chat.
        jsonResponse(response, {
          ai: {
            current_model_id: 'fixture/fixture-model',
            providers: [{
              id: 'fixture', type: 'openai_compatible',
              models: [{ model_name: 'fixture-model', context_window: 128000 }],
            }],
          },
          ai_secrets: { provider_api_key_set: { fixture: true } },
        });
        return;
      }
      if (accessReady && requestURL.pathname === '/_redeven_proxy/api/ai/models') {
        jsonResponse(response, {
          current_model: 'fixture/fixture-model',
          directory: {
            models: [{ id: 'fixture/fixture-model', label: 'Fixture model', source: 'runtime_config', state: 'ready', provider_id: 'fixture', provider_name: 'Fixture', provider_type: 'openai_compatible', model_name: 'fixture-model', input_modalities: ['text'] }],
            sources: [{ id: 'fixture', kind: 'runtime_config', state: 'ready' }],
          },
        });
        return;
      }
      if (accessReady && requestURL.pathname === '/_redeven_proxy/api/ai/conversation_preferences') {
        // IMPORTANT: The real adapter consumes a complete preference record;
        // a generic empty success is not a valid personal-settings response.
        assert.equal(request.method, 'GET');
        jsonResponse(response, { revision: 1, model_id: 'fixture/fixture-model', working_dir: '/workspace', reasoning_by_model: {} });
        return;
      }
      if (accessReady && [
        '/_redeven_proxy/api/ai/flower/stream',
        '/_redeven_proxy/api/workbench/layout/events',
      ].includes(requestURL.pathname)) {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        response.write(': connected\n\n');
        if (requestURL.pathname === '/_redeven_proxy/api/ai/flower/stream') {
          // Flower becomes interactive only after its fragmented workspace baseline.
          const baseline = Buffer.from(JSON.stringify({
            schema_version: 3,
            kind: 'ready',
            baseline_complete: true,
            viewer_baseline_complete: true,
            summaries: [],
            observer_id: 'built-renderer-observer',
          }));
          response.write(`data: ${JSON.stringify({
            envelope_id: 'built-renderer-ready',
            fragment_index: 0,
            fragment_count: 1,
            total_bytes: baseline.length,
            data_base64: baseline.toString('base64'),
          })}\n\n`);
        }
        const heartbeat = setInterval(() => response.write(': keepalive\n\n'), 10_000);
        request.on('close', () => clearInterval(heartbeat));
        return;
      }
      if (accessReady && requestURL.pathname === '/_redeven_proxy/api/ai/readiness') {
        jsonResponse(response, {
          state: 'ready',
          reason_code: '',
          retryable: false,
          safe_to_retry: false,
          committed: false,
          rolled_back: false,
        });
        return;
      }
      if (requestURL.pathname === pluginMarketCatalogPath) {
        jsonResponse(response, { ok: true, data: builtPluginMarketSnapshot() });
        return;
      }
      if (requestURL.pathname === pluginMarketRefreshPath) {
        if (request.method !== 'POST') throw new Error(`unexpected plugin market refresh method: ${request.method}`);
        jsonResponse(response, { ok: true, data: builtPluginMarketSnapshot() });
        return;
      }
      if (requestURL.pathname === pluginMarketEventsPath) {
        response.writeHead(200, {
          'cache-control': 'no-store',
          'content-type': 'text/event-stream',
        });
        response.write('event: message\n');
        response.write('data: {"seq":1,"state":"ready","generation":1,"stale":false,"checked_at":"2026-08-01T10:00:00Z"}\n\n');
        request.on('close', () => response.end());
        return;
      }
      if (requestURL.pathname === pluginMarketDetailPath) {
        jsonResponse(response, { ok: true, meta: { generation: 1 }, data: builtPluginMarketDetail() });
        return;
      }
      if (accessReady && (
        requestURL.pathname.startsWith('/api/')
        || requestURL.pathname.startsWith('/_redeven_proxy/api/')
      )) {
        jsonResponse(response, {});
        return;
      }
      if (requestURL.pathname === '/_redevplugin/api/plugins/catalog/query') {
        jsonResponse(response, { ok: true, data: { plugins: installedPlugin ? [installedPlugin] : [] } });
        return;
      }
      if (requestURL.pathname === '/_redevplugin/api/plugins/permissions/query') {
        const body = pluginPayload;
        const expected = { active_only: true };
        if (JSON.stringify(body) !== JSON.stringify(expected)) {
          throw new Error(`unexpected active permissions request: ${JSON.stringify({ expected, actual: body })}`);
        }
        jsonResponse(response, {
          ok: true,
          data: {
            permissions: installedPlugin ? [{
              plugin_instance_id: builtPluginInstanceID,
              permission_id: 'metrics.read',
              effect: 'grant',
              granted_at: '2026-08-05T08:00:02Z',
            }] : [],
          },
        });
        return;
      }
      if (requestURL.pathname === '/_redevplugin/api/plugins/security-policies/query') {
        const body = pluginPayload;
        if (JSON.stringify(body) !== '{}') {
          throw new Error(`unexpected security policies request: ${JSON.stringify(body)}`);
        }
        jsonResponse(response, { ok: true, data: { security_policies: [] } });
        return;
      }
      if (requestURL.pathname === '/_redevplugin/api/plugins/permissions/requirements/query') {
        const body = pluginPayload;
        const expected = { plugin_instance_id: builtPluginInstanceID };
        if (JSON.stringify(body) !== JSON.stringify(expected)) {
          throw new Error(`unexpected permission requirements request: ${JSON.stringify({ expected, actual: body })}`);
        }
        jsonResponse(response, {
          ok: true,
          data: {
            plugin_instance_id: expected.plugin_instance_id,
            plugin_version: builtPluginRelease.version,
            active_fingerprint: builtPluginPackageHashes.package_sha256,
            management_revision: 1,
            required_permissions: ['metrics.read'],
            contracts: [],
          },
        });
        return;
      }
      if (requestURL.pathname === '/_redevplugin/api/plugins/runtime/recover-enabled') {
        lifecycleEvents.push('recover_enabled');
        const body = pluginPayload;
        if (JSON.stringify(body) !== '{}') {
          throw new Error(`unexpected plugin recovery request: ${JSON.stringify(body)}`);
        }
        jsonResponse(response, { ok: true, data: { revision: 1, complete: true, results: [] } });
        recovered();
        return;
      }
      if (pluginInstallFlow && requestURL.pathname === '/_redevplugin/api/plugins/external-packages/inspect') {
        const { transfer_id, ...selection } = pluginPayload;
        assert.match(transfer_id, /^[0-9a-f-]{36}$/u);
        assert.deepEqual(selection, builtPluginInspectRequest);
        inspectedPlugin = true;
        jsonResponse(response, { ok: true, data: builtPluginInspection });
        return;
      }
      if (pluginInstallFlow && requestURL.pathname === '/_redevplugin/api/plugins/external-packages/install-operations/list') {
        assert.deepEqual(pluginPayload, { limit: 500, cursor: 0 });
        jsonResponse(response, { ok: true, data: { operations: installOperation ? [installOperation] : [], next_cursor: 0 } });
        return;
      }
      if (pluginInstallFlow && requestURL.pathname === '/_redevplugin/api/plugins/external-packages/install-operations') {
        assert.equal(inspectedPlugin, true);
        const expected = { request_id: pluginPayload.request_id, inspection_id: builtPluginInspection.inspection_id,
          expected_package_sha256: builtPluginPackageHashes.package_sha256 };
        assert.match(pluginPayload.request_id, /^[0-9a-f-]{36}$/u);
        assert.deepEqual(pluginPayload, expected);
        installOperation = {
          execution: { execution_id: 'install_built_renderer', plugin_instance_id: builtPluginInstanceID,
            kind: 'operation', status: 'running', cursor: 1, cancelable: true,
            created_at: '2026-11-06T00:00:00Z', updated_at: '2026-11-06T00:00:01Z' },
          request_id: expected.request_id, inspection_id: expected.inspection_id,
          app_id: builtPluginRelease.app_id, version: builtPluginRelease.version,
          package_sha256: expected.expected_package_sha256, mutation_outcome: 'unknown',
        };
        jsonResponse(response, { ok: true, data: installOperation });
        return;
      }
      if (pluginInstallFlow && requestURL.pathname === '/_redevplugin/api/plugins/external-packages/install-operations/query') {
        assert.ok(installOperation);
        assert.deepEqual(pluginPayload, { request_id: installOperation.request_id });
        installedPlugin = builtPluginInstalledPlugin();
        installOperation = { ...installOperation, mutation_outcome: 'committed',
          execution: { ...installOperation.execution, status: 'completed', cursor: 2, cancelable: false,
            updated_at: '2026-11-06T00:00:02Z', terminal_at: '2026-11-06T00:00:02Z' } };
        jsonResponse(response, { ok: true, data: installOperation });
        return;
      }

      if (!requestURL.pathname.startsWith(entryPath)) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('not found');
        return;
      }

      const relativeURLPath = requestURL.pathname === entryPath
        ? 'index.html'
        : decodeURIComponent(requestURL.pathname.slice(entryPath.length));
      const normalizedRelativePath = path.posix.normalize(relativeURLPath);
      if (normalizedRelativePath.startsWith('../') || path.isAbsolute(normalizedRelativePath)) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('invalid path');
        return;
      }
      const filePath = path.join(assetDirectory, normalizedRelativePath);
      const fileHandle = await open(filePath, 'r');
      let data;
      try {
        const fileStat = await fileHandle.stat();
        if (!fileStat.isFile()) throw new Error(`not a file: ${normalizedRelativePath}`);
        data = await fileHandle.readFile();
      } finally {
        await fileHandle.close();
      }
      response.writeHead(200, {
        'cache-control': normalizedRelativePath === 'index.html'
          ? 'no-store'
          : 'public, max-age=31536000, immutable',
        'content-length': String(data.byteLength),
        'content-type': contentType(filePath),
      });
      response.end(data);
    } catch (error) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(error instanceof Error ? error.message : 'not found');
    }
  };
  const server = accessReady
    ? createHTTPSServer({ cert: tls.certificate, key: tls.privateKey }, requestHandler)
    : createHTTPServer(requestHandler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('built Env App dist server did not bind a TCP port');
  baseURL = `${accessReady ? 'https' : 'http'}://127.0.0.1:${address.port}/`;
  if (accessReady) {
    // The browser and session proxy exercise the same fixture handlers.
    proxyUpstream = createHTTPServer(requestHandler);
    await new Promise((resolve, reject) => {
      proxyUpstream.once('error', reject);
      proxyUpstream.listen(0, '127.0.0.1', resolve);
    });
    await renewPeer();
  }
  return {
    baseURL,
    artifactSpendRequests: () => [...artifactSpendRequests],
    pluginRequests,
    flowerRequests,
    runtimeRecovery,
    disconnectTransport: () => flowersecPeer?.close(),
    close: async () => {
      await peerRenewal;
      await flowersecPeer?.close();
      if (proxyUpstream) {
        proxyUpstream.closeAllConnections();
        await new Promise((resolve, reject) => proxyUpstream.close((error) => (error ? reject(error) : resolve())));
      }
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    },
    lifecycleEvents: () => [...lifecycleEvents],
  };
}

async function verifyBuiltFlowerLifecycle(browser, tls) {
  const server = await createBuiltDistServer({ accessReady: true, tls });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
  });
  await trustBuiltDistWebTransport(page, tls);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  try {
    const entryURL = new URL(entryPath.slice(1), server.baseURL).toString();
    await page.goto(entryURL, { waitUntil: 'load', timeout: 30_000 });

    const companion = page.locator('#redeven-activity-flower-companion');
    const product = page.locator('#redeven-activity-flower-product');
    const surface = page.locator('#redeven-flower-surface');
    const composer = page.locator('.flower-composer textarea');
    const resumeIsland = async () => {
      const trigger = companion.locator('.flower-island-trigger');
      await trigger.waitFor({ state: 'visible' });
      await trigger.click();
      await companion.locator('[data-island-resume]').click();
      await composer.waitFor({ state: 'visible' });
      await composer.focus();
    };
    // IMPORTANT: Removing the redundant top-bar shortcut must keep the canonical
    // Settings entry usable in the actual bundled shell, not only in fixtures.
    for (const mode of ['Workbench', 'Activity']) {
      await page.locator('[data-floe-shell-slot="top-bar"]:visible').getByRole('tab', { name: mode, exact: true }).click();
      const topBar = page.getByRole('banner', { name: mode === 'Workbench' ? 'Display mode top bar' : 'Redeven environment toolbar', exact: true });
      await topBar.waitFor({ state: 'visible' });
      await topBar.getByRole('tab', { name: mode, exact: true, selected: true }).waitFor({ state: 'visible' });
      assert.equal(await topBar.getByRole('button', { name: 'Notes overlay', exact: true }).count(), 0);
      assert.equal(await topBar.getByRole('button', { name: /^(Settings|Runtime Settings|Appearance|Theme)/i }).count(), 0);
    }
    await page.getByRole('button', { name: 'Runtime Settings', exact: true }).click();
    const appearanceDialog = page.getByRole('dialog', { name: 'Settings', exact: true });
    await appearanceDialog.locator('[data-testid="settings-section-appearance"]').waitFor({ state: 'visible' });
    await appearanceDialog.locator('.redeven-env-settings-dialog-close').click();
    await appearanceDialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Monitoring', exact: true }).click();
    await page.locator('.runtime-monitor-panel').waitFor({ state: 'visible' });
    const verifyCollapsedOutline = async () => {
      const appearance = await page.evaluate(() => {
        const frame = globalThis.getComputedStyle(globalThis.document.querySelector('#redeven-activity-flower-companion'));
        const input = globalThis.getComputedStyle(globalThis.document.querySelector('.flower-composer'));
        const widths = (style) => ['top', 'right', 'bottom', 'left'].map((side) => style.getPropertyValue(`border-${side}-width`));
        return {
          frameWidths: widths(frame), inputWidths: widths(input), radius: input.borderRadius,
          background: input.backgroundColor, shadow: input.boxShadow, filter: input.backdropFilter,
        };
      });
      if (appearance.frameWidths.some((width) => width !== '1px')
        || appearance.inputWidths.some((width) => width !== '0px')
        || appearance.radius !== '0px' || appearance.background !== 'rgba(0, 0, 0, 0)'
        || appearance.shadow !== 'none' || appearance.filter !== 'none') {
        throw new Error(`built Flower collapsed outline has competing decoration: ${JSON.stringify(appearance)}`);
      }
    };
    await companion.waitFor({ state: 'visible', timeout: 15_000 });
    await surface.waitFor({ state: 'attached', timeout: 15_000 });
    await composer.waitFor({ state: 'attached', timeout: 15_000 });

    for (const [name, locator] of Object.entries({ companion, product, surface, composer })) {
      const count = await locator.count();
      if (count !== 1) throw new Error(`built Flower ${name} count = ${count}, expected 1`);
    }

    const collapsedBox = await companion.boundingBox();
    if (!collapsedBox || collapsedBox.width < 180 || collapsedBox.width > 280 || collapsedBox.height !== 24) {
      throw new Error(`built Flower collapsed companion has invalid geometry: ${JSON.stringify(collapsedBox)}`);
    }
    const shellGeometry = await page.evaluate(() => {
      const viewport = globalThis.document.querySelector('[data-floe-app-viewport]').getBoundingClientRect();
      const main = globalThis.document.querySelector('[data-floe-shell-slot="main"]').getBoundingClientRect();
      const header = [...globalThis.document.querySelectorAll('[data-floe-shell-slot="top-bar"]')].find(element => element.getBoundingClientRect().width > 0 && !element.closest('[inert]'));
      return { viewportBottom: viewport.bottom, mainBottom: main.bottom, headerBottom: header.getBoundingClientRect().bottom,
        bottomBarCount: globalThis.document.querySelectorAll('[data-floe-shell-slot="bottom-bar"]').length };
    });
    if (shellGeometry.bottomBarCount !== 0
      || Math.abs(shellGeometry.viewportBottom - shellGeometry.mainBottom) > 1
      || collapsedBox.y + collapsedBox.height > shellGeometry.headerBottom) {
      throw new Error(`built Activity must reclaim the footer and keep the compact island in the header: ${JSON.stringify(shellGeometry)}`);
    }
    assert.equal(await composer.boundingBox(), null);
    await verifyCollapsedOutline();
    const captureIsland = async name => {
      if (!process.env.REDEVEN_ISLAND_CAPTURE_DIR) return;
      await mkdir(process.env.REDEVEN_ISLAND_CAPTURE_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.REDEVEN_ISLAND_CAPTURE_DIR, `${name}.png`) });
    };
    await companion.locator('.flower-island-vitals').getByText('64 kB/s', { exact: true }).waitFor();
    assert.match(await companion.locator('.flower-island-vitals').innerText(), /CPU\s*12%\s*64 kB\/s\s*2.5 MB\/s/);
    await captureIsland('compact');
    const requestsBeforePreview = server.flowerRequests.length;
    await companion.locator('.flower-island-trigger').hover();
    await companion.locator('[data-island-page="recent"]').waitFor({ state: 'visible' });
    await page.waitForFunction(() => globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'expanded');
    await captureIsland('recent');
    await companion.locator('.flower-island-link').click();
    await companion.getByRole('button', { name: 'Unread', exact: true }).click();
    await page.waitForTimeout(600);
    assert.equal(await companion.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running').length), 0);
    assert.deepEqual(server.flowerRequests.slice(requestsBeforePreview), []);
    await companion.getByRole('button', { name: 'Collapse Flower' }).click();
    await page.mouse.move(10, 120);
    await page.waitForFunction(() => globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed');
    await page.evaluate(() => {
      globalThis.__redevenBuiltFlowerIdentity = {
        surface: globalThis.document.querySelector('#redeven-flower-surface'),
        composer: globalThis.document.querySelector('.flower-composer textarea'),
      };
    });

    const { motionSamples, baseline } = await page.evaluate(async () => {
      const frame = globalThis.document.querySelector('#redeven-activity-flower-companion');
      const skin = frame.querySelector('.flower-island-shell');
      const chat = frame.querySelector('.flower-island-chat');
      const samples = [], baseline = [];
      while (baseline.length < 24) baseline.push(await new Promise(globalThis.requestAnimationFrame));
      const started = baseline.at(-1);
      frame.querySelector('.flower-island-trigger').click();
      frame.querySelector('[data-island-resume]').click();
      while (performance.now() - started < 450) {
        const timestamp = await new Promise(globalThis.requestAnimationFrame);
        const rect = skin.getBoundingClientRect();
        samples.push({ width: rect.width, height: rect.height, top: rect.top, layoutWidth: chat.clientWidth, time: timestamp - started });
      }
      return { motionSamples: samples, baseline };
    });
    const changing = motionSamples.filter(sample => sample.width > collapsedBox.width + 2 && sample.width < 542);
    assert.ok(changing.length >= 4, 'the shell morph spans multiple painted frames');
    assert.ok(new Set(changing.map(sample => sample.layoutWidth)).size <= 2, 'chat must not reflow with each animation frame');
    const intervals = times => times.slice(1).map((time, index) => time - times[index]).sort((first, second) => first - second);
    const quantile = (values, fraction) => values[Math.ceil(values.length * fraction) - 1];
    const refresh = quantile(intervals(baseline), .5);
    const animationIntervals = intervals([0, ...motionSamples.map(sample => sample.time)]);
    const cadence = { baselineMedianMs: refresh, p95Ms: quantile(animationIntervals, .95), maxMs: animationIntervals.at(-1), late: animationIntervals.filter(duration => duration > refresh * 1.5).length };
    if (process.env.REDEVEN_ISLAND_CAPTURE_DIR) await writeFile(path.join(process.env.REDEVEN_ISLAND_CAPTURE_DIR, 'motion.json'), JSON.stringify({ cadence, motionSamples }, null, 2));
    assert.ok(cadence.p95Ms <= refresh * 2.1, `island animation missed repeated refresh intervals: ${JSON.stringify(cadence)}`);
    if (!motionSamples.some((sample) => sample.width > collapsedBox.width + 2 && sample.width < 542)
      || motionSamples.some((sample) => Math.abs(sample.top - collapsedBox.y) > 0.1)) {
      throw new Error('built Flower must widen continuously from the island with a fixed top edge');
    }
    await page.waitForFunction(() => (
      globalThis.document
        .querySelector('#redeven-activity-flower-product')
        ?.getAttribute('data-presentation') === 'expanded'
    ));
    await page.waitForFunction(() => (
      globalThis.document
        .querySelector('#redeven-activity-flower-companion')
        ?.getAttribute('data-companion-phase') === 'expanded'
    ));
    const settleIsland = () => companion.evaluate(async el => {
      await new Promise(resolve => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)));
      await Promise.allSettled(el.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
    });
    const verifyComposerFooter = async () => {
      await settleIsland();
      const geometry = await companion.evaluate(el => {
        const button = el.querySelector('.flower-composer-submit');
        const rect = button.getBoundingClientRect();
        const target = globalThis.document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return { bottomGap: el.getBoundingClientRect().bottom - rect.bottom, hit: button.disabled ? button.parentElement.contains(target) : button.contains(target), height: el.clientHeight, target: target?.className?.toString() };
      });
      assert.ok(geometry.bottomGap >= 6 && geometry.hit && geometry.height < 350, `draft footer must fit its island: ${JSON.stringify(geometry)}`);
    };
    await verifyComposerFooter();
    await captureIsland('conversation');
    assert.equal(await companion.locator('.flower-chat-header:visible').count(), 0, 'the island owns the only conversation header');
    const back = companion.locator('[data-island-back]');
    await composer.fill('A draft survives the return to conversations');
    await verifyComposerFooter();
    await back.click();
    await companion.locator('[data-island-page="list"]').waitFor();
    await companion.locator('[data-island-resume]').click();
    assert.equal(await composer.inputValue(), 'A draft survives the return to conversations');
    await composer.fill('');
    await settleIsland();
    const expandedCompanionBox = await companion.boundingBox();
    const expandedComposerBox = await page.locator('.flower-composer').boundingBox();
    const expandedTextareaBox = await composer.boundingBox();
    if (!expandedCompanionBox || !expandedComposerBox || !expandedTextareaBox) {
      throw new Error(`built Flower expanded companion is missing geometry: ${JSON.stringify({
        companion: expandedCompanionBox,
        composer: expandedComposerBox,
        textarea: expandedTextareaBox,
        pageErrors,
        content: await product.innerText(),
      })}`);
    }
    const expandedBottom = expandedCompanionBox.y + expandedCompanionBox.height;
    const composerBottom = expandedComposerBox.y + expandedComposerBox.height;
    const textareaBottom = expandedTextareaBox.y + expandedTextareaBox.height;
    if (
      expandedComposerBox.width <= 0
      || expandedComposerBox.height <= 0
      || expandedTextareaBox.width <= 0
      || expandedTextareaBox.height <= 0
      || expandedComposerBox.y < expandedCompanionBox.y
      || expandedTextareaBox.y < expandedCompanionBox.y
      || composerBottom > expandedBottom + 1
      || textareaBottom > expandedBottom + 1
    ) {
      throw new Error(`built Flower composer is outside the expanded companion: ${JSON.stringify({
        companion: expandedCompanionBox,
        composer: expandedComposerBox,
        textarea: expandedTextareaBox,
      })}`);
    }

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed'
    ));
    if (!await companion.locator('.flower-island-trigger').evaluate(element => element === globalThis.document.activeElement)) {
      throw new Error('Escape must return focus to the header island');
    }
    await resumeIsland();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'expanded'
    ));

    await page.getByRole('button', { name: 'Collapse Flower', exact: true }).click();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed'
    ));
    await verifyCollapsedOutline();
    const restoredCollapsedBox = await companion.boundingBox();
    if (!restoredCollapsedBox || Object.keys(collapsedBox).some((key) => Math.abs(restoredCollapsedBox[key] - collapsedBox[key]) > 1)) {
      throw new Error(`built Flower collapsed geometry changed: ${JSON.stringify({ collapsedBox, restoredCollapsedBox })}`);
    }

    await page.getByRole('button', { name: 'Monitoring', exact: true }).click();
    await page.locator('.runtime-monitor-panel').waitFor({ state: 'visible' });
    await page.locator('.runtime-monitor-panel').getByRole('button', { name: 'Memory', exact: true }).click();
    await resumeIsland();
    await composer.fill('Explain this origin page');
    const pageReference = page.locator('[data-reference-kind="page_context"]');
    await pageReference.waitFor({ state: 'visible' });
    await pageReference.locator('.flower-composer-reference-chip-preview').click();
    const preview = page.locator('.flower-context-preview-window');
    const readPreviewSnapshot = async () => {
      const snapshot = preview.locator('[data-flower-context-preview-text]');
      await snapshot.waitFor({ state: 'visible' });
      await snapshot.focus();
      assert.equal(await snapshot.evaluate(element => element === globalThis.document.activeElement), true);
      return snapshot.textContent();
    };
    await preview.waitFor({ state: 'visible' });
    const frozenPageText = await readPreviewSnapshot();
    assert.match(frozenPageText, /^Monitoring \(monitor\)\n/u);
    assert.match(frozenPageText, /env_[a-z_]+/u);
    assert.match(frozenPageText, /\nsort: /u);
    if (await pageReference.locator('[data-island-glyph="quote"]').count() !== 1) {
      throw new Error('the island must identify frozen page context with its quotation glyph');
    }
    const previewRoot = preview.locator('xpath=ancestor-or-self::*[@data-floe-geometry-surface="floating-window"]');
    if (Number(await previewRoot.evaluate(element => element.style.zIndex)) <= 2000) {
      throw new Error('the shared context window must be above the expanded companion');
    }
    const beforeDrag = await previewRoot.boundingBox();
    const titlebar = await preview.locator('[data-floe-floating-window-titlebar]').boundingBox();
    await page.mouse.move(titlebar.x + 80, titlebar.y + titlebar.height / 2);
    await page.mouse.down();
    await page.mouse.move(titlebar.x + 104, titlebar.y + titlebar.height / 2 + 12);
    await page.mouse.up();
    const afterDrag = await previewRoot.boundingBox();
    if (Math.abs(afterDrag.x - beforeDrag.x - 24) > 1 || Math.abs(afterDrag.y - beforeDrag.y - 12) > 1) {
      throw new Error('the shared context preview must remain draggable');
    }
    const handle = await previewRoot.locator('[data-floe-floating-window-resize-handle="se"]').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + 20, handle.y + handle.height / 2 + 16);
    await page.mouse.up();
    const afterResize = await previewRoot.boundingBox();
    if (afterResize.width < afterDrag.width + 19 || afterResize.height < afterDrag.height + 15) {
      throw new Error('the shared context preview must remain resizable');
    }
    if (await companion.getAttribute('data-companion-phase') !== 'expanded') {
      throw new Error('page reference preview interaction must remain owned by Flower');
    }
    // FloatingWindow only dismisses Escape from its own interaction surface.
    // Resizing can leave keyboard focus on the retained composer beneath it.
    await preview.locator('[data-flower-context-preview-text]').focus();
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden' });
    if (await companion.getAttribute('data-companion-phase') !== 'expanded') {
      throw new Error('Escape must dismiss the page preview before collapsing Flower');
    }
    await page.locator('[data-floe-shell-slot="activity-bar"]').getByRole('button', { name: 'File Browser', exact: true }).click();
    if (!(await pageReference.innerText()).includes('Monitoring')) {
      throw new Error('page navigation alone must not refresh the origin');
    }
    await resumeIsland();
    await pageReference.locator('.flower-composer-reference-chip-preview').click();
    await preview.waitFor({ state: 'visible' });
    const refreshedPageText = await readPreviewSnapshot();
    if (!refreshedPageText.startsWith('File Browser (files)\n') || refreshedPageText === frozenPageText) {
      throw new Error('reopening a new conversation must capture the current Files page');
    }
    if (await composer.inputValue() !== 'Explain this origin page') throw new Error('reopening must retain the pending text');
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden' });
    await pageReference.locator('.flower-composer-reference-chip-remove').click();
    await pageReference.waitFor({ state: 'detached' });
    await composer.fill('Continue after removing the page reference');
    if (await pageReference.count() !== 0) throw new Error('editing must not replenish a removed page reference');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed'
    ));
    await resumeIsland();
    await pageReference.waitFor({ state: 'visible' });
    await pageReference.locator('.flower-composer-reference-chip-preview').click();
    await preview.waitFor({ state: 'visible' });
    const reopenedPageText = await readPreviewSnapshot();
    // The readable snapshot intentionally omits capture timestamps. Re-capturing
    // unchanged page facts can produce identical text; the removed chip must
    // still return with the current page identity and preserved pending draft.
    if (!reopenedPageText.startsWith('File Browser (files)\n')) {
      throw new Error('reopening must replace a removed page reference with a fresh capture');
    }
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    await pageReference.locator('.flower-composer-reference-chip-preview').click();
    await preview.waitFor({ state: 'visible' });
    const newPageText = await readPreviewSnapshot();
    if (!newPageText.startsWith('File Browser (files)\n')) {
      throw new Error('each explicit New must refresh the current page reference');
    }
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden' });

    const flowerEntry = page.getByRole('button', { name: 'Flower', exact: true });
    await flowerEntry.click();
    await page.waitForFunction(() => (
      globalThis.document
        .querySelector('#redeven-activity-flower-product')
        ?.getAttribute('data-presentation') === 'full_page'
    ));

    const fullPageHost = page.locator('[data-activity-flower-full-page-host]');
    const fullPageBox = await fullPageHost.boundingBox();
    const fullPageProductBox = await product.boundingBox();
    const fullPageSurfaceBox = await surface.boundingBox();
    const fullPageIdentity = await page.evaluate(() => ({
      sameSurface: globalThis.__redevenBuiltFlowerIdentity?.surface === globalThis.document.querySelector('#redeven-flower-surface'),
      sameComposer: globalThis.__redevenBuiltFlowerIdentity?.composer === globalThis.document.querySelector('.flower-composer textarea'),
      presentation: globalThis.document.querySelector('#redeven-flower-surface')?.getAttribute('data-flower-presentation'),
    }));
    if (!fullPageBox || fullPageBox.width <= 0 || fullPageBox.height <= 0) {
      throw new Error(`built Flower full-page host has invalid geometry: ${JSON.stringify(fullPageBox)}`);
    }
    if (!fullPageProductBox || fullPageProductBox.width <= 0 || fullPageProductBox.height <= 0) {
      throw new Error(`built Flower full-page product has invalid geometry: ${JSON.stringify(fullPageProductBox)}`);
    }
    if (!fullPageSurfaceBox || fullPageSurfaceBox.width <= 0 || fullPageSurfaceBox.height <= 0) {
      throw new Error(`built Flower full-page surface has invalid geometry: ${JSON.stringify(fullPageSurfaceBox)}`);
    }
    if (!fullPageIdentity.sameSurface || !fullPageIdentity.sameComposer || fullPageIdentity.presentation !== 'full') {
      throw new Error(`built Flower did not preserve its full-page identity: ${JSON.stringify(fullPageIdentity)}`);
    }

    await composer.fill('Retained settings transition draft');
    await composer.evaluate(element => element.setSelectionRange(2, 8));
    await page.getByRole('button', { name: 'Flower settings', exact: true }).evaluate(element => {
      globalThis.__redevenBuiltFlowerSettingsTrigger = element;
    });
    await page.getByRole('button', { name: 'Flower settings', exact: true }).click();
    // IMPORTANT: Env configuration belongs to the one global Settings dialog.
    // A retained Flower side panel must not substitute for the product owner.
    const settingsDialog = page.getByRole('dialog', { name: 'Settings', exact: true });
    const settingsPanel = settingsDialog.locator('[data-testid="settings-section-ai"]');
    await settingsDialog.waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).searchParams.get('settings'), 'ai');
    assert.equal(await page.locator('.redeven-unified-settings-dialog').count(), 1);
    await settingsPanel.locator('.flower-settings-surface').waitFor({ state: 'visible' });
    await page.evaluate(() => {
      globalThis.__redevenBuiltFlowerSettings = globalThis.document.querySelector('.flower-settings-surface');
    });
    const retainedEditor = await composer.evaluate(element => ({
      same: element === globalThis.__redevenBuiltFlowerIdentity.composer,
      laidOut: element.getClientRects().length > 0,
      ariaHidden: !!element.closest('[aria-hidden="true"]'),
      inert: !!element.closest('[inert]'),
      selection: [element.selectionStart, element.selectionEnd],
    }));
    if (!retainedEditor.same || !retainedEditor.laidOut || !retainedEditor.ariaHidden || !retainedEditor.inert
      || retainedEditor.selection.join(',') !== '2,8') {
      throw new Error(`built Flower settings must retain the inactive editor: ${JSON.stringify(retainedEditor)}`);
    }
    // Expand the provider disclosure so this checks retained state as well as identity.
    const providersPanel = settingsDialog.locator('[data-testid="settings-section-flower_providers"]');
    const openProviders = async () => {
      await settingsDialog.locator('[data-settings-nav-item="flower_providers"]').click();
      await providersPanel.locator('.flower-settings-provider-add').waitFor({ state: 'visible' });
      assert.equal(new URL(page.url()).searchParams.get('settings'), 'flower_providers');
    };
    await openProviders();
    const settingsDisclosure = providersPanel.locator('.flower-settings-provider-disclosure').first();
    await settingsDisclosure.click();
    if (await settingsDisclosure.getAttribute('aria-expanded') !== 'true') {
      throw new Error('built Flower provider disclosure must expand before retention checks');
    }
    await settingsDialog.locator('.redeven-env-settings-dialog-close').click();
    await settingsDialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => (
      globalThis.document.activeElement === globalThis.__redevenBuiltFlowerSettingsTrigger
      && !globalThis.__redevenBuiltFlowerSettingsTrigger.closest('[inert], [aria-hidden="true"]')
    ));
    await page.locator('[data-floe-shell-slot="activity-bar"]').getByRole('button', { name: 'File Browser', exact: true }).click();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed'
      && globalThis.document.querySelector('#redeven-flower-surface')?.getAttribute('data-flower-side-panel') === 'chat'
    ));
    await providersPanel.waitFor({ state: 'hidden' });
    const entryAfterSettings = await companion.boundingBox();
    if (!entryAfterSettings || entryAfterSettings.height <= 0 || await composer.inputValue() !== 'Retained settings transition draft') {
      throw new Error('leaving built Flower settings must restore the ordinary compact entry and draft');
    }
    await resumeIsland();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'expanded'
    ));
    await page.getByRole('button', { name: 'Flower settings', exact: true }).click();
    await settingsPanel.waitFor({ state: 'visible' });
    await openProviders();
    const settingsRetained = await providersPanel.evaluate(element => ({
      same: element.querySelector('.flower-settings-surface') === globalThis.__redevenBuiltFlowerSettings,
      disclosureOpen: element.querySelector('.flower-settings-provider-disclosure')?.getAttribute('aria-expanded') === 'true',
    }));
    if (!settingsRetained.same || !settingsRetained.disclosureOpen) {
      throw new Error(`built Flower must retain settings form state: ${JSON.stringify(settingsRetained)}`);
    }
    await settingsDialog.locator('.redeven-env-settings-dialog-close').click();
    await settingsDialog.waitFor({ state: 'hidden' });
    assert.equal(await composer.inputValue(), 'Retained settings transition draft');
    // Floe hides an exiting dialog from accessibility before its presence ends.
    // Background interaction intentionally resumes only after that exit.
    await page.waitForFunction(() => !globalThis.document.querySelector('[data-env-work-surfaces]')?.inert);
    const restoredCompanion = await page.evaluate(() => ({
      phase: globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase'),
      placement: globalThis.document.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation'),
      collapseControls: [...globalThis.document.querySelectorAll('[aria-label="Collapse Flower"]')].map(element => ({
        visible: element.getClientRects().length > 0, parent: element.parentElement?.className,
        companion: Boolean(element.closest('#redeven-activity-flower-companion')), inert: Boolean(element.closest('[inert]')),
      })),
    }));
    if (restoredCompanion.phase !== 'expanded' || !restoredCompanion.collapseControls.some(control => control.visible && control.companion && !control.inert)) {
      throw new Error(`built Settings must restore the expanded Flower companion: ${JSON.stringify(restoredCompanion)}`);
    }
    await companion.getByRole('button', { name: 'Collapse Flower', exact: true }).click();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed'
    ));
    await providersPanel.waitFor({ state: 'hidden' });
    await resumeIsland();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'expanded'
    ));
    await flowerEntry.click();

    const draftBeforeTessiven = await composer.inputValue();
    await page.locator('[aria-controls="redeven-activity-more"]').click();
    await page.locator('[data-activity-more-open="tessiven"]').click();
    await page.locator('.tessiven').waitFor({ state: 'visible' });
    await companion.locator('.flower-island-trigger').waitFor();
    const tessivenPlacement = await product.evaluate(element => ({
      // The full-page host retains layout behind other Activity pages.
      retained: !!element.closest('[data-activity-flower-full-page-host]'),
      inactive: element.inert && element.getAttribute('aria-hidden') === 'true' && element.dataset.presentation === 'collapsed',
      sameSurface: globalThis.__redevenBuiltFlowerIdentity.surface === element.querySelector('#redeven-flower-surface'),
      sameComposer: globalThis.__redevenBuiltFlowerIdentity.composer === element.querySelector('.flower-composer textarea'),
    }));
    if (!tessivenPlacement.retained || !tessivenPlacement.inactive || !tessivenPlacement.sameSurface || !tessivenPlacement.sameComposer
      || await composer.inputValue() !== draftBeforeTessiven) {
      throw new Error(`Tessiven must retain the global draft behind the collapsed island: ${JSON.stringify(tessivenPlacement)}`);
    }
    await companion.locator('.flower-island-trigger').focus();
    await page.keyboard.press('ArrowDown');
    await companion.locator('[data-island-ask]').click();
    await page.waitForFunction(() => globalThis.document.activeElement?.matches('.tessiven textarea'));
    assert.equal(await page.locator('[data-floe-prompt-card]:visible').count(), 0);
    await page.getByRole('button', { name: 'Canvases', exact: true }).click();

    await page.getByRole('button', { name: 'Terminal', exact: true }).click();
    const terminalAnchor = page.locator('[data-floe-shell-slot="top-bar"]:visible [data-flower-header-anchor]');
    await terminalAnchor.waitFor({ state: 'visible' });
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed'
    ));
    const verifyTerminalFooter = async () => {
      const geometry = await page.evaluate(() => {
        const anchor = [...globalThis.document.querySelectorAll('[data-flower-header-anchor]')].find(element => !element.closest('[inert]') && element.getBoundingClientRect().width > 0);
        const header = anchor.closest('header');
        const frame = globalThis.document.querySelector('#redeven-activity-flower-companion');
        const bounds = header.getBoundingClientRect();
        const entry = anchor.getBoundingClientRect();
        const companion = frame.getBoundingClientRect();
        return { headerHeight: bounds.height, entryWidth: entry.width, entryHeight: entry.height,
          centered: Math.abs(entry.left + entry.width / 2 - bounds.left - bounds.width / 2) < 1,
          inside: Math.abs(companion.top - anchor.parentElement.getBoundingClientRect().top) < 1 && companion.top >= bounds.top && companion.bottom <= bounds.bottom,
          aligned: Math.abs(companion.bottom - entry.bottom) < 1,
          footerAnchor: Boolean(globalThis.document.querySelector('[data-terminal-flower-anchor]')),
          sameComposer: globalThis.__redevenBuiltFlowerIdentity.composer === globalThis.document.querySelector('.flower-composer textarea'),
          count: globalThis.document.querySelectorAll('.flower-composer textarea').length };
      });
      if (geometry.headerHeight > 41 || geometry.entryHeight !== collapsedBox.height || geometry.entryWidth !== collapsedBox.width
        || !geometry.centered || !geometry.inside || !geometry.aligned || geometry.footerAnchor
        || !geometry.sameComposer || geometry.count !== 1) {
        throw new Error(`built Activity Terminal must retain its editor and header anchor: ${JSON.stringify(geometry)}`);
      }
    };
    await verifyTerminalFooter();
    await page.setViewportSize({ width: 900, height: 700 });
    await page.waitForTimeout(450);
    await verifyTerminalFooter();
    await page.setViewportSize({ width: 1280, height: 800 });
    await resumeIsland();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'expanded'
    ));
    await page.locator('[data-floe-shell-slot="main"]:visible').click({ position: { x: 16, y: 80 } });
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-companion')?.getAttribute('data-companion-phase') === 'collapsed'
    ));
    await verifyTerminalFooter();
    await page.getByRole('button', { name: 'Flower', exact: true }).click();
    await page.waitForFunction(() => (
      globalThis.document.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation') === 'full_page'
    ));
    const restoredIdentity = await page.evaluate(() => ({
      sameSurface: globalThis.__redevenBuiltFlowerIdentity?.surface === globalThis.document.querySelector('#redeven-flower-surface'),
      sameComposer: globalThis.__redevenBuiltFlowerIdentity?.composer === globalThis.document.querySelector('.flower-composer textarea'),
      surfaceCount: globalThis.document.querySelectorAll('#redeven-flower-surface').length,
      composerCount: globalThis.document.querySelectorAll('.flower-composer textarea').length,
    }));
    if (!restoredIdentity.sameSurface || !restoredIdentity.sameComposer
      || restoredIdentity.surfaceCount !== 1 || restoredIdentity.composerCount !== 1) {
      throw new Error(`built Flower did not preserve one restored instance: ${JSON.stringify(restoredIdentity)}`);
    }
    if (pageErrors.length > 0) throw new Error(`built Flower page errors: ${JSON.stringify(pageErrors)}`);

    return {
      companion_count: 1,
      surface_count: restoredIdentity.surfaceCount,
      composer_count: restoredIdentity.composerCount,
      collapsed_width: collapsedBox.width,
      collapsed_height: collapsedBox.height,
      collapsed_composer_visible: false,
      expanded_composer_bottom_gap: expandedBottom - composerBottom,
      full_page_width: fullPageSurfaceBox.width,
      full_page_height: fullPageSurfaceBox.height,
      identity_preserved: true,
      single_collapsed_outline: true,
      frozen_page_context_verified: true,
      settings_panel_and_editor_retained: true,
      header_settings_shortcut_absent: true,
      activity_settings_entry_verified: true,
      tessiven_island_routes_to_canvas: true,
    };
  } finally {
    await page.close();
    await server.close();
  }
}

async function verifyBuiltMobileFlowerVisibility(browser, tls) {
  const scenarios = [];
  for (const colorScheme of ['light', 'dark']) {
    for (const startsLocked of [true, false]) {
      let unlocked = !startsLocked;
      const server = await createBuiltDistServer({
        accessReady: true, fileContinuity: true, tls,
        handleRequest: async (_request, response, url) => {
          if (url.pathname === '/api/local/access/status') {
            jsonResponse(response, { password_required: true, unlocked });
          } else if (url.pathname === '/api/local/access/unlock') {
            unlocked = true;
            jsonResponse(response, { unlocked: true, resume_token: 'built-mobile-resume' });
          } else if (url.pathname === '/__fixture/files/1010') {
            jsonResponse(response, {
              agent_home_path_abs: '/workspace', home_path_abs: '/workspace', default_root_id: 'home',
              roots: [{ id: 'home', label: 'Home', kind: 'home', path_abs: '/workspace', permissions: { read: true, write: true } }],
            });
          } else if (url.pathname === '/__fixture/files/1001') {
            jsonResponse(response, { entries: [{ name: 'visible-file.txt', path: '/workspace/visible-file.txt', is_directory: false, entry_type: 'file', resolved_type: 'file', size: 128, modified_at: 1, created_at: 1 }] });
          } else return false;
          return true;
        },
      });
      const context = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, colorScheme });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      try {
        await trustBuiltDistWebTransport(page, tls);
        await page.addInitScript(() => {
          globalThis.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
          globalThis.localStorage.setItem('redeven-envapp:env_local-activity-navigation', JSON.stringify({
            version: 1, target: { kind: 'builtin', page: 'files' }, recentBuiltins: ['files', 'ai'],
          }));
        });
        await page.goto(new URL(entryPath.slice(1), server.baseURL).href);
        if (startsLocked) {
          await page.getByRole('heading', { name: 'Unlock local runtime', exact: true }).waitFor();
          await page.locator('input[type="password"]').fill('fixture-password');
          await page.getByRole('button', { name: 'Unlock', exact: true }).click();
        }
        const product = page.locator('#redeven-activity-flower-product');
        const composer = page.locator('.flower-composer textarea');
        const file = page.locator('[data-file-browser-item-id="/workspace/visible-file.txt"]').first();
        const assertHiddenProduct = async () => {
          await composer.waitFor({ state: 'attached' });
          await page.waitForFunction(() => globalThis.document.querySelector('#redeven-activity-flower-product')?.getAttribute('aria-hidden') === 'true');
          // aria-hidden and inert do not suppress paint. Check actual layout boxes
          // with the production Flower CSS, including the retained composer.
          for (const locator of [product, composer]) {
            assert.equal(await locator.evaluate(element => element.getClientRects().length), 0, 'Retained mobile Flower must not paint over the active page');
          }
          await file.waitFor({ state: 'visible' });
          for (const slot of ['main', 'mobile-tab-bar']) {
            await page.locator(`[data-floe-shell-slot="${slot}"]`).waitFor({ state: 'visible' });
          }
          await page.locator('[data-floe-shell-slot="top-bar"]').waitFor({ state: 'hidden' });
          assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollHeight <= globalThis.innerHeight), true, 'The shell must not create document scrolling');
        };
        await assertHiddenProduct();
        await page.getByRole('tab', { name: 'Flower', exact: true }).click();
        await page.locator('.flower-mobile-thread-drawer').waitFor();
        await page.getByRole('tab', { name: 'Flower', exact: true }).click();
        await page.locator('.flower-mobile-thread-drawer').waitFor({ state: 'detached' });
        await composer.waitFor({ state: 'visible' });
        await composer.fill('Keep this mobile draft');
        await composer.evaluate(element => {
          element.setSelectionRange(5, 9);
          globalThis.__builtMobileFlowerIdentity = {
            product: globalThis.document.querySelector('#redeven-activity-flower-product'),
            composer: element,
          };
        });
        const assertRetainedDraft = async () => {
          assert.deepEqual(await composer.evaluate(element => ({
            sameProduct: globalThis.__builtMobileFlowerIdentity.product === globalThis.document.querySelector('#redeven-activity-flower-product'),
            sameComposer: globalThis.__builtMobileFlowerIdentity.composer === element,
            value: element.value, start: element.selectionStart, end: element.selectionEnd,
          })), { sameProduct: true, sameComposer: true, value: 'Keep this mobile draft', start: 5, end: 9 });
        };
        await page.getByRole('tab', { name: 'File Browser', exact: true }).click();
        await assertHiddenProduct();
        await assertRetainedDraft();
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.locator('[data-floe-shell-slot="top-bar"]').waitFor({ state: 'visible' });
        const companion = page.locator('#redeven-activity-flower-companion');
        await companion.locator('.flower-island-trigger').waitFor({ state: 'visible' });
        await composer.waitFor({ state: 'hidden' });
        await assertRetainedDraft();
        await companion.locator('.flower-island-trigger').click();
        await companion.locator('[data-island-resume]').click();
        await composer.waitFor({ state: 'visible' });
        await assertRetainedDraft();
        await page.setViewportSize({ width: 393, height: 852 });
        await page.getByRole('tab', { name: 'File Browser', exact: true }).waitFor();
        await assertHiddenProduct();
        await page.getByRole('tab', { name: 'Flower', exact: true }).click();
        await page.locator('.flower-mobile-thread-drawer').waitFor();
        await page.getByRole('tab', { name: 'Flower', exact: true }).click();
        await page.locator('.flower-mobile-thread-drawer').waitFor({ state: 'detached' });
        await composer.waitFor({ state: 'visible' });
        await assertRetainedDraft();
        assert.deepEqual(errors, [], 'The built mobile unlock and Flower flow must not produce application errors');
        scenarios.push({ color_scheme: colorScheme, starts_locked: startsLocked, active_page_visible: true, draft_and_identity_preserved: true, page_error_count: errors.length });
      } catch (error) {
        throw new Error(`built mobile Flower visibility failed: ${JSON.stringify({ colorScheme, startsLocked, error: error.message, errors, body: (await page.locator('body').innerText()).slice(0, 1500) })}`, { cause: error });
      } finally {
        await context.close();
        await server.close();
      }
    }
  }
  return scenarios;
}

async function verifyBuiltPluginInstallRouting(browser, tls) {
  const server = await createBuiltDistServer({ accessReady: true, pluginInstallFlow: true, tls });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
  });
  await trustBuiltDistWebTransport(page, tls);
  const pluginRequests = server.pluginRequests;
  const pageErrors = [];
  const consoleMessages = [];
  const webSockets = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => consoleMessages.push({ type: message.type(), text: message.text() }));
  page.on('websocket', (socket) => {
    const trace = { url: socket.url(), events: ['created'] };
    webSockets.push(trace);
    socket.on('socketerror', (error) => trace.events.push(`error:${error}`));
    socket.on('close', () => trace.events.push('closed'));
  });
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/_redevplugin/api/plugins')) {
      pageErrors.push('Plugin request bypassed the current session');
    }
  });

  try {
    const entryURL = new URL(entryPath.slice(1), server.baseURL).toString();
    await page.goto(entryURL, { waitUntil: 'load', timeout: 30_000 });
    await page.locator('#root > *').first().waitFor({ state: 'visible', timeout: 10_000 });
    try {
      let timeout;
      try {
        await Promise.race([server.runtimeRecovery, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Session plugin recovery timed out')), 30_000);
        })]);
      } finally { clearTimeout(timeout); }
    } catch (error) {
      throw new Error(`built plugin runtime recovery did not complete: ${JSON.stringify({
        bodyText: (await page.locator('body').innerText()).slice(0, 2_000),
        pageErrors,
        pluginRequests,
        consoleMessages: consoleMessages.slice(-50),
        lifecycleEvents: server.lifecycleEvents(),
        webSockets,
      })}`, { cause: error });
    }
    const lifecycleEvents = server.lifecycleEvents();
    const expectedLifecycle = [
      'artifact_issued',
      'artifact_spent',
      'websocket_authorized',
      'session_established',
      'session_serving',
      'runtime_ready',
      'recover_enabled',
    ];
    let lifecycleCursor = -1;
    for (const event of expectedLifecycle) {
      const eventCount = lifecycleEvents.filter((actual) => actual === event).length;
      const eventIndex = lifecycleEvents.indexOf(event);
      if (eventCount !== 1 || eventIndex <= lifecycleCursor) {
        throw new Error(`built secure session lifecycle was incomplete or reordered: ${JSON.stringify({
          expected: expectedLifecycle,
          actual: lifecycleEvents,
        })}`);
      }
      lifecycleCursor = eventIndex;
    }
    if (server.artifactSpendRequests().length !== 1) {
      throw new Error(`built direct artifact spend count = ${server.artifactSpendRequests().length}, expected 1`);
    }

    await page.getByRole('button', { name: 'Apps', exact: true }).press('ArrowDown');
    const pluginCenterAction = page.locator('[data-app-center-market-action]');
    try {
      await pluginCenterAction.waitFor({ state: 'visible', timeout: 10_000 });
    } catch (error) {
      throw new Error(`unlocked built Plugin Center action did not become visible: ${JSON.stringify({
        bodyText: (await page.locator('body').innerText()).slice(0, 2_000),
        pageErrors,
        pluginRequests,
      })}`, { cause: error });
    }
    await pluginCenterAction.click();

    const pluginCenter = page.locator('[data-app-center-view]');
    await pluginCenter.waitFor({ state: 'visible', timeout: 10_000 });
    await pluginCenter.locator('[data-app-center-list][aria-busy="false"]').waitFor({
      state: 'visible',
      timeout: 10_000,
    });
    const pluginItems = pluginCenter.locator('[data-app-center-item]');
    const pluginItemCount = await pluginItems.count();
    if (pluginItemCount !== 1) {
      throw new Error(`built plugin catalog item count = ${pluginItemCount}, expected 1`);
    }
    const pluginItem = pluginItems.first();
    await pluginItem.press('Enter');
    const pluginDetails = pluginCenter.locator('[data-app-center-details]');
    await pluginDetails.waitFor({ state: 'visible', timeout: 10_000 });
    await pluginDetails.getByText('This fixture exercises the verified plugin presentation path.', { exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 });
    const pluginInstall = pluginCenter.locator('[data-app-action="install"]');
    if (await pluginInstall.count() !== 1) {
      throw new Error(`built plugin Install action count = ${await pluginInstall.count()}, expected 1`);
    }
    if (await pluginInstall.isDisabled()) {
      throw new Error(`built plugin Install action remained disabled after secure session recovery: ${JSON.stringify({
        lifecycleEvents: server.lifecycleEvents(),
        pluginRequests,
      })}`);
    }
    await pluginInstall.click();

    const installReview = page.locator('[data-external-plugin-dialog]');
    try {
      await installReview.waitFor({ state: 'visible', timeout: 10_000 });
    } catch (error) {
      throw new Error(`built plugin Install review did not become visible: ${JSON.stringify({
        lifecycleEvents: server.lifecycleEvents(),
        pluginRequests,
        pluginCenterText: (await pluginCenter.innerText()).slice(0, 2_000),
        pageErrors,
      })}`, { cause: error });
    }
    const installDialog = page.locator('[role="dialog"]').filter({ has: installReview });
    await installDialog.locator('[data-app-download-preview]').waitFor();
    assert.ok(!pluginRequests.some((request) => request.path.endsWith('/external-packages/inspect')));
    await installDialog.getByRole('button', { name: 'Install app', exact: true }).click();
    await installDialog.getByText('Fixture Plugin was installed.', { exact: true }).waitFor({
      state: 'visible',
      timeout: 10_000,
    });
    await installDialog.getByText('Close', { exact: true }).click();
    await installReview.waitFor({ state: 'detached', timeout: 10_000 });
    await pluginCenter.locator('[data-app-center-list][aria-busy="false"]').waitFor({
      state: 'visible',
      timeout: 10_000,
    });
    await pluginCenter.locator('[role="tab"][id$="-tab-installed"]').click();
    await pluginCenter.locator('[data-app-center-list][aria-busy="false"]').waitFor({
      state: 'visible',
      timeout: 10_000,
    });
    const installedPluginItem = pluginCenter.locator('[data-app-center-item]').first();
    try {
      await installedPluginItem.waitFor({ state: 'visible', timeout: 10_000 });
    } catch (error) {
      throw new Error(`built plugin install did not refresh inventory: ${JSON.stringify({
        pluginRequests,
        pluginCenterText: (await pluginCenter.innerText()).slice(0, 2_000),
        pageErrors,
      })}`, { cause: error });
    }
    await installedPluginItem.getByText('Enabled', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
    await installedPluginItem.press('Enter');
    const installedDetails = pluginCenter.locator('[data-app-center-details]');
    await installedDetails.getByText('Official', { exact: true }).first().waitFor({ state: 'visible', timeout: 10_000 });
    const normalizedPluginRequests = pluginRequests.map((request) => {
      const payload = request.payload != null
        && typeof request.payload === 'object'
        && !Array.isArray(request.payload)
        && typeof request.payload.request_id === 'string'
        && /^[0-9a-f-]{36}$/u.test(request.payload.request_id)
        ? { ...request.payload, request_id: ':requestID' }
        : request.payload;
      if (request.path.endsWith('/external-packages/inspect') && payload?.transfer_id) {
        const { transfer_id, ...selection } = payload;
        assert.match(transfer_id, /^[0-9a-f-]{36}$/u);
        return { ...request, payload: selection };
      }
      return { ...request, payload };
    });
    // Inventory and runtime recovery have independent startup owners. Both must
    // precede installation; their relative network arrival order is not a contract.
    const inspectionIndex = normalizedPluginRequests.findIndex((request) => request.path === '/_redevplugin/api/plugins/external-packages/inspect');
    assert.ok(normalizedPluginRequests.slice(0, inspectionIndex).some((request) => isDeepStrictEqual(request, {
      method: 'POST', path: '/_redevplugin/api/plugins/catalog/query', payload: {},
    })), 'Plugin inventory must load before package inspection');
    const requiredPluginRequests = [
      { method: 'POST', path: '/_redevplugin/api/plugins/runtime/recover-enabled', payload: {} },
      { method: 'POST', path: '/_redevplugin/api/plugins/external-packages/inspect', payload: builtPluginInspectRequest },
      { method: 'POST', path: '/_redevplugin/api/plugins/external-packages/install-operations', payload: {
        request_id: ':requestID', inspection_id: builtPluginInspection.inspection_id,
        expected_package_sha256: builtPluginPackageHashes.package_sha256,
      } },
      { method: 'POST', path: '/_redevplugin/api/plugins/external-packages/install-operations/query', payload: { request_id: ':requestID' } },
      { method: 'POST', path: '/_redevplugin/api/plugins/catalog/query', payload: {} },
    ];
    let requestCursor = 0;
    for (const requiredRequest of requiredPluginRequests) {
      const nextIndex = normalizedPluginRequests.findIndex(
        (request, index) => index >= requestCursor && isDeepStrictEqual(request, requiredRequest),
      );
      if (nextIndex < 0) {
        throw new Error(`built plugin Install omitted or reordered a required plugin request: ${JSON.stringify({
          missing: requiredRequest,
          after_index: requestCursor - 1,
          actual: normalizedPluginRequests,
        })}`);
      }
      requestCursor = nextIndex + 1;
    }
    const exactRequestCounts = new Map([
      ['POST /_redevplugin/api/plugins/runtime/recover-enabled', 1],
      ['POST /_redevplugin/api/plugins/external-packages/inspect', 1],
      ['POST /_redevplugin/api/plugins/external-packages/install-operations', 1],
    ]);
    for (const [requestIdentity, expectedCount] of exactRequestCounts) {
      const count = normalizedPluginRequests.filter(
        (request) => `${request.method} ${request.path}` === requestIdentity,
      ).length;
      if (count !== expectedCount) {
        throw new Error(`built plugin Install request ${requestIdentity} count = ${count}, expected ${expectedCount}`);
      }
    }
    if (pageErrors.length > 0) throw new Error(`built plugin install page errors: ${JSON.stringify(pageErrors)}`);

    return {
      market_snapshot_loaded: true,
      installed_state: 'enabled_verified_after_permission_review',
      package_url: builtPluginPackageURL,
      release_install_execution_called: true,
      request_count: pluginRequests.length,
      secure_session_lifecycle: lifecycleEvents.filter((event) => expectedLifecycle.includes(event)),
    };
  } finally {
    await page.close();
    await server.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const reportPath = parseReportPath(args);
  const indexHTML = await readFile(path.join(distDir, 'index.html'), 'utf8');
  const initialAssetPaths = Array.from(indexHTML.matchAll(/(?:src|href)="(\/_redeven_proxy\/env\/assets\/[^"]+)"/g))
    .map((match) => match[1]);
  if (initialAssetPaths.length === 0) throw new Error('built Env App index does not reference any assets');
  for (const assetPath of initialAssetPaths.filter((value) => /\.(?:css|js)$/.test(value))) {
    if (!hashedAssetPattern.test(path.basename(assetPath))) {
      throw new Error(`initial production asset is not content hashed: ${assetPath}`);
    }
  }

  // Only the published graph router and approved XLSX parser may ship as WASM.
  // Both the emitted name and installed package bytes must match.
  const removedBrowserTerminalAssets = await findUnapprovedWasmAssets(path.join(distDir, 'assets'));
  if (removedBrowserTerminalAssets.length > 0) {
    throw new Error(`built Env App dist contains removed browser terminal WASM assets: ${removedBrowserTerminalAssets.join(', ')}`);
  }
  const expectedTerminalAgentIconFiles = await readExpectedTerminalAgentIconFiles();
  const terminalAgentIconFiles = (await readdir(path.join(distDir, 'agent-cli-icons')))
    .filter((entry) => entry.endsWith('.svg'))
    .sort();
  if (JSON.stringify(terminalAgentIconFiles) !== JSON.stringify(expectedTerminalAgentIconFiles)) {
    throw new Error(`built Env App terminal Agent CLI icons do not match the audited manifest: ${JSON.stringify({
      expected: expectedTerminalAgentIconFiles,
      actual: terminalAgentIconFiles,
    })}`);
  }

  const tls = await createBuiltDistTLS();
  const server = await createBuiltDistServer();
  const browser = await chromium.launch({
    headless: true,
    args: [`--ignore-certificate-errors-spki-list=${tls.certificateSPKIHash}`],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
  });
  const consoleProblems = [];
  const pageErrors = [];
  const requestFailures = [];
  const badResponses = [];
  const loadedAssets = new Map();
  const pluginRequests = [];

  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      consoleProblems.push({ type: message.type(), text: message.text() });
    }
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('requestfailed', (request) => {
    requestFailures.push({
      path: new URL(request.url()).pathname,
      error: request.failure()?.errorText ?? 'request failed',
    });
  });
  page.on('request', (request) => {
    const requestPath = new URL(request.url()).pathname;
    if (requestPath.startsWith('/_redevplugin/api/plugins')) {
      pluginRequests.push({ method: request.method(), path: requestPath });
    }
  });
  page.on('response', (response) => {
    const responseURL = new URL(response.url());
    if (responseURL.origin !== new URL(server.baseURL).origin) return;
    if (responseURL.pathname.startsWith(assetPrefix) && response.status() === 200) {
      loadedAssets.set(responseURL.pathname, response.status());
    }
    if (response.status() >= 400) {
      badResponses.push({ path: responseURL.pathname, status: response.status() });
    }
  });

  let report;
  try {
    const entryURL = new URL(entryPath.slice(1), server.baseURL).toString();
    await page.goto(entryURL, { waitUntil: 'load', timeout: 30_000 });
    await page.locator('#root > *').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.waitForTimeout(250);

    const title = await page.title();
    if (title !== 'Redeven') throw new Error(`unexpected built Env App title: ${title}`);
    const rootSnapshot = await page.locator('#root').evaluate((element) => ({
      childElementCount: element.childElementCount,
      textLength: (element.textContent ?? '').trim().length,
    }));
    if (rootSnapshot.childElementCount === 0 || rootSnapshot.textLength === 0) {
      throw new Error(`built Env App root is blank: ${JSON.stringify(rootSnapshot)}`);
    }

    const lockedFlowerSurfaceCount = await page.locator([
      '[data-activity-flower-companion-anchor]',
      '#redeven-activity-flower-companion',
      '#redeven-activity-flower-product',
      '#redeven-flower-surface',
      '.flower-composer textarea',
    ].join(',')).count();
    if (lockedFlowerSurfaceCount !== 0) {
      throw new Error(`locked built Env App Flower surface count = ${lockedFlowerSurfaceCount}, expected 0`);
    }

    await page.getByRole('heading', { name: 'Unlock local runtime', exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 });
    // IMPORTANT: Rendered copy alone is insufficient: the initial access gate
    // must remain interactive outside the inert protected workspace.
    const accessPassword = page.getByLabel('Access password', { exact: true });
    await accessPassword.fill('built-dist-access-probe');
    assert.equal(await accessPassword.inputValue(), 'built-dist-access-probe');
    assert.equal(await page.getByRole('button', { name: 'Unlock', exact: true }).isEnabled(), true);
    const pluginPanelTileCount = await page.locator('[data-app-panel-tile]').count();
    if (pluginPanelTileCount !== 0) {
      throw new Error(`locked built Plugin panel tile count = ${pluginPanelTileCount}, expected 0`);
    }
    // Locked local sessions must not issue privileged plugin inventory requests.
    const expectedPluginRequests = [];
    if (JSON.stringify(pluginRequests) !== JSON.stringify(expectedPluginRequests)) {
      throw new Error(`built Plugin request contract mismatch: ${JSON.stringify({
        expected: expectedPluginRequests,
        actual: pluginRequests,
      })}`);
    }

    const overlayCount = await page.locator([
      'vite-error-overlay',
      'nextjs-portal',
      '#webpack-dev-server-client-overlay',
      '[data-nextjs-dialog-overlay]',
    ].join(',')).count();
    if (overlayCount !== 0) throw new Error(`framework error overlay count = ${overlayCount}`);

    const terminalAgentIconResults = await page.evaluate(async ({ iconFiles, iconPrefix }) => Promise.all(
      iconFiles.map(async (file) => {
        const response = await fetch(`${iconPrefix}${file}`);
        const blob = await response.blob();
        const objectURL = URL.createObjectURL(blob);
        const image = new globalThis.Image();
        image.src = objectURL;
        try {
          await image.decode();
          return {
            file,
            status: response.status,
            contentType: response.headers.get('content-type'),
            width: image.naturalWidth,
            height: image.naturalHeight,
          };
        } finally {
          URL.revokeObjectURL(objectURL);
        }
      }),
    ), {
      iconFiles: terminalAgentIconFiles,
      iconPrefix: `${entryPath}agent-cli-icons/`,
    });
    const invalidTerminalAgentIcons = terminalAgentIconResults.filter((result) => (
      result.status !== 200
      || result.contentType !== 'image/svg+xml'
      || result.width <= 0
      || result.height <= 0
    ));
    if (invalidTerminalAgentIcons.length > 0) {
      throw new Error(`terminal Agent CLI icon load failed: ${JSON.stringify(invalidTerminalAgentIcons)}`);
    }

    const loadedKinds = {
      css: Array.from(loadedAssets.keys()).filter((value) => value.endsWith('.css')),
      js: Array.from(loadedAssets.keys()).filter((value) => value.endsWith('.js')),
    };
    for (const [kind, assets] of Object.entries(loadedKinds)) {
      if (assets.length === 0) throw new Error(`no built-dist ${kind.toUpperCase()} asset completed successfully`);
      if (assets.some((value) => !hashedAssetPattern.test(path.basename(value)))) {
        throw new Error(`non-hashed built-dist ${kind.toUpperCase()} asset loaded: ${assets.join(', ')}`);
      }
    }
    const genericResourceConsoleProblems = consoleProblems.filter(({ type, text: messageText }) => (
      type === 'error'
      && messageText === 'Failed to load resource: the server responded with a status of 404 (Not Found)'
    ));
    const unexpectedConsoleProblems = consoleProblems.filter((problem) => (
      !genericResourceConsoleProblems.includes(problem)
    ));
    const unexpectedBadResponses = badResponses;
    if (unexpectedConsoleProblems.length > 0) {
      throw new Error(`renderer console problems: ${JSON.stringify({
        consoleProblems: unexpectedConsoleProblems,
        badResponses: unexpectedBadResponses,
      })}`);
    }
    if (pageErrors.length > 0) throw new Error(`renderer page errors: ${JSON.stringify(pageErrors)}`);
    if (requestFailures.length > 0) throw new Error(`renderer request failures: ${JSON.stringify(requestFailures)}`);
    if (unexpectedBadResponses.length > 0) {
      throw new Error(`renderer HTTP failures: ${JSON.stringify(unexpectedBadResponses)}`);
    }

    const pluginInstall = await verifyBuiltPluginInstallRouting(browser, tls);
    const flowerLifecycle = await verifyBuiltFlowerLifecycle(browser, tls);
    const mobileFlowerVisibility = await verifyBuiltMobileFlowerVisibility(browser, tls);

    report = {
      schema_version: 1,
      entry_path: entryPath,
      title,
      root: rootSnapshot,
      framework_overlay_count: overlayCount,
      plugin_ui: {
        locked_access_gate_visible: true,
        locked_panel_tile_count: pluginPanelTileCount,
        request_count: pluginRequests.length,
        plugin_install: pluginInstall,
      },
      assets: {
        css: loadedKinds.css.map((value) => path.basename(value)),
        js: loadedKinds.js.map((value) => path.basename(value)),
        terminal_agent_icons: {
          count: terminalAgentIconResults.length,
          files: terminalAgentIconResults.map((result) => result.file),
        },
      },
      console_problem_count: 0,
      page_error_count: 0,
      request_failure_count: 0,
      flower_lifecycle: flowerLifecycle,
      mobile_flower_visibility: mobileFlowerVisibility,
      status: 'passed',
    };
  } finally {
    await page.close();
    await browser.close();
    await server.close();
    await tls.cleanup();
  }

  if (reportPath) {
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  process.stdout.write(`${JSON.stringify(report)}\n`);
}

export { createBuiltDistServer, createBuiltDistTLS, trustBuiltDistWebTransport, verifyBuiltFlowerLifecycle, verifyBuiltMobileFlowerVisibility, verifyBuiltPluginInstallRouting };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(async (error) => {
    const failure = {
      schema_version: 1,
      entry_path: entryPath,
      status: 'failed',
      error_code: 'built_dist_shell_smoke_failed',
    };
    try {
      const reportPath = parseReportPath(process.argv.slice(2));
      if (reportPath) {
        await mkdir(path.dirname(reportPath), { recursive: true });
        await writeFile(reportPath, `${JSON.stringify(failure, null, 2)}\n`);
      }
    } catch {
      // Keep the original renderer failure as the command result.
    }
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
