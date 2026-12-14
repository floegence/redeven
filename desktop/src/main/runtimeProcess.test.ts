import { spawn, type ChildProcess } from 'node:child_process';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { build } from 'esbuild';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

let isolatedStateRoot: string;
beforeEach(async () => { isolatedStateRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-log-state-')); vi.stubEnv('REDEVEN_STATE_ROOT', isolatedStateRoot); });
afterEach(async () => { vi.unstubAllEnvs(); await fs.rm(isolatedStateRoot, { recursive: true, force: true }); });

import { RUNTIME_SERVICE_COMPATIBILITY_EPOCH } from '../shared/runtimeService';
import { DesktopOperationFailureError } from './desktopOperationFailure';
import {
  attachManagedRuntimeFromStatus,
  BundledCLIUnavailableError,
  inspectLocalManagedRuntimeProcesses,
  launchStartedFreshManagedRuntime,
  startManagedRuntime,
} from './runtimeProcess';
import {
  RuntimeProcessCommandError,
  runtimeProcessCommandErrorFromOutput,
} from './runtimeProcessInventory';
import { parseStartupReport } from './startup';

function runtimeStatusPayloadForEpoch(
  baseURL: string,
  readiness: 'starting' | 'openable',
  runtimeServiceOverrides: Record<string, unknown>,
  compatibilityEpoch: number,
): Record<string, unknown> {
  const activeWorkload = runtimeServiceOverrides.active_workload
    && typeof runtimeServiceOverrides.active_workload === 'object'
    ? runtimeServiceOverrides.active_workload
    : {};
  const compatibility = typeof runtimeServiceOverrides.compatibility === 'string'
    ? runtimeServiceOverrides.compatibility
    : 'compatible';
  const openReadiness = runtimeServiceOverrides.open_readiness
    ?? (readiness === 'openable'
      ? { state: 'openable' }
      : {
          state: 'starting',
          reason_code: 'env_app_app_server_starting',
          message: 'Env App app server is starting.',
        });
  return {
    status: 'ready',
    local_ui_url: baseURL,
    local_ui_urls: [baseURL],
    password_required: false,
    effective_run_mode: 'local',
    remote_enabled: false,
    diagnostics_enabled: true,
    pid: process.pid,
    runtime_service: {
      protocol_version: 'redeven-runtime-v2',
      compatibility_epoch: compatibilityEpoch,
      effective_run_mode: 'local',
      remote_enabled: false,
      ...runtimeServiceOverrides,
      compatibility,
      open_readiness: openReadiness,
      active_workload: activeWorkload,
    },
  };
}

function runtimeStatusPayload(
  baseURL: string,
  readiness: 'starting' | 'openable' = 'openable',
  runtimeServiceOverrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return runtimeStatusPayloadForEpoch(
    baseURL,
    readiness,
    runtimeServiceOverrides,
    RUNTIME_SERVICE_COMPATIBILITY_EPOCH,
  );
}

async function writeJSON(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function waitForFile(file: string): Promise<void> {
  const deadline = Date.now() + 5_000;
  for (;;) {
    try {
      await fs.stat(file);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || Date.now() >= deadline) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function processInventoryPayload(input: Readonly<{
  stateRoot: string;
  executablePath: string;
  authority: 'automatic' | 'blocked';
  pid?: number;
}>): Record<string, unknown> {
  const automatic = input.authority === 'automatic';
  const blocked = input.authority === 'blocked';
  return {
    schema_version: 3,
    scope: {
      runtime_root: input.stateRoot,
      state_root: input.stateRoot,
      user_identity: 'tester',
    },
    inventory_digest: 'a'.repeat(64),
    instances: [{
      pid: input.pid ?? 999_999,
      process_started_at_unix_ms: 1000,
      state_root: input.stateRoot,
      executable_path: input.executablePath,
      executable_device: 1,
      executable_inode: 2,
      identity_status: blocked ? 'incomplete' : 'verified',
      layout_status: blocked ? 'unknown' : 'current',
      stop_authority: input.authority,
      ...(!automatic ? { reason_code: 'runtime_identity_incomplete' } : {}),
    }],
    summary: {
      automatic: automatic ? 1 : 0,
      blocked: blocked ? 1 : 0,
    },
  };
}

// A short probe may expire before the child can initialize Node and write a counter.
function observeRuntimeSpawns(executablePath: string): ChildProcess[] {
  const children: ChildProcess[] = [];
  const observe = (message: unknown) => {
    const child = (message as { process: ChildProcess }).process;
    child.once('spawn', () => {
      if (child.spawnfile === executablePath) children.push(child);
    });
  };
  subscribe('child_process', observe);
  onTestFinished(() => { unsubscribe('child_process', observe); });
  return children;
}

async function writeFakeRuntimeExecutable(dir: string): Promise<string> {
  const scriptPath = path.join(dir, 'fake-runtime.cjs');
  await fs.writeFile(scriptPath, `#!/usr/bin/env node
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || '') : '';
}

function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\\n');
}

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const statusFile = process.env.REDEVEN_TEST_STATUS_FILE;
const counterFile = process.env.REDEVEN_TEST_STATUS_COUNTER_FILE;
const statusPayloadFile = process.env.REDEVEN_TEST_STATUS_PAYLOAD_FILE;
const inventoryFile = process.env.REDEVEN_TEST_PROCESS_INVENTORY_FILE;

function commandDelayMs(name) {
  const key = name === 'desktop-runtime-inventory'
    ? 'REDEVEN_TEST_INVENTORY_DELAY_MS'
    : name === 'desktop-runtime-status'
      ? 'REDEVEN_TEST_STATUS_DELAY_MS'
      : '';
  return key ? Math.max(0, Number(process.env[key]) || 0) : 0;
}

function runCommand(name, callback) {
  const delayMs = commandDelayMs(name);
  if (delayMs > 0) {
    setTimeout(callback, delayMs);
    return;
  }
  callback();
}

function emptyInventory() {
  return {
    schema_version: 3,
    scope: {
      runtime_root: argValue('--runtime-root') || argValue('--state-root') || process.cwd(),
      state_root: argValue('--state-root') || process.cwd(),
      user_identity: process.env.USER || 'tester',
    },
    inventory_digest: 'b'.repeat(64),
    instances: [],
    summary: { automatic: 0, blocked: 0 },
  };
}

function readInventory() {
  if (!inventoryFile || !fs.existsSync(inventoryFile)) return emptyInventory();
  return readJSON(inventoryFile);
}

if (process.argv[2] === 'desktop-runtime-inventory') {
  runCommand('desktop-runtime-inventory', () => {
    const expectedRuntimeRoot = process.env.REDEVEN_TEST_EXPECT_RUNTIME_ROOT || '';
    if (expectedRuntimeRoot && argValue('--runtime-root') !== expectedRuntimeRoot) {
      process.stderr.write('unexpected runtime root: ' + argValue('--runtime-root') + '\\n');
      process.exit(2);
    }
    process.stdout.write(JSON.stringify(readInventory()) + '\\n');
    process.exit(0);
  });
  return;
}

if (process.argv[2] === 'desktop-runtime-stop') {
  const before = readInventory();
  const expectedDigest = argValue('--expected-inventory-digest');
  if (expectedDigest !== before.inventory_digest) {
    process.stdout.write(JSON.stringify({ schema_version: before.schema_version, error: { code: 'runtime_inventory_changed', message: 'runtime process inventory changed before stop' } }) + '\\n');
    process.exit(1);
  }
  for (const instance of before.instances || []) {
    try { process.kill(Number(instance.pid), 'SIGINT'); } catch {}
  }
  if (inventoryFile) fs.rmSync(inventoryFile, { force: true });
  if (statusFile) fs.rmSync(statusFile, { force: true });
  const after = emptyInventory();
  process.stdout.write(JSON.stringify({ schema_version: before.schema_version, before, after, stopped: before.instances || [] }) + '\\n');
  process.exit(0);
}

if (process.argv[2] === 'desktop-runtime-status') {
  runCommand('desktop-runtime-status', () => {
    if (!statusFile || !fs.existsSync(statusFile)) {
      process.stdout.write(JSON.stringify({ status: 'blocked', code: 'not_running', message: 'Runtime daemon is not running.' }) + '\\n');
      process.exit(0);
    }
    if (counterFile) {
      const count = fs.existsSync(counterFile) ? Number(fs.readFileSync(counterFile, 'utf8')) || 0 : 0;
      fs.writeFileSync(counterFile, String(count + 1));
      if (process.env.REDEVEN_TEST_RUNTIME_MODE === 'status_after_inventory'
        && count === 0
        && statusPayloadFile
        && statusFile
        && fs.existsSync(statusPayloadFile)) {
        writeJSON(statusFile, readJSON(statusPayloadFile));
        process.stdout.write(JSON.stringify({ status: 'blocked', code: 'not_running', message: 'Runtime daemon is not running.' }) + '\\n');
        process.exit(0);
      }
      const payload = readJSON(statusFile);
      if (process.env.REDEVEN_TEST_RUNTIME_MODE === 'attach_existing_update_required' && count === 0) {
        process.stdout.write(JSON.stringify({ status: 'blocked', code: 'not_running', message: 'Runtime daemon is not running.' }) + '\\n');
        process.exit(0);
      }
      if (count >= 2 && payload.runtime_service) {
        payload.runtime_service.open_readiness = { state: 'openable' };
        writeJSON(statusFile, payload);
        process.stdout.write(JSON.stringify(payload) + '\\n');
        process.exit(0);
      }
    }
    process.stdout.write(fs.readFileSync(statusFile, 'utf8'));
    process.exit(0);
  });
  return;
}

if (process.env.REDEVEN_TEST_RUNTIME_MODE === 'attach_existing_update_required') {
  process.exit(0);
}

const startupInputFile = process.env.REDEVEN_TEST_STARTUP_INPUT_FILE;
let startupInput = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { startupInput += chunk; });
process.stdin.on('end', () => {
  if (startupInputFile) {
    writeJSON(startupInputFile, {
      stdin: startupInput,
      secret_env: {
        local_ui_password: process.env.REDEVEN_LOCAL_UI_PASSWORD || '',
        bootstrap_ticket: process.env.REDEVEN_BOOTSTRAP_TICKET || '',
        legacy_desktop_ticket: process.env.REDEVEN_DESKTOP_BOOTSTRAP_TICKET || '',
      },
    });
  }
});

const reportFile = argValue('--startup-report-file');
const mode = process.env.REDEVEN_TEST_RUNTIME_MODE || 'openable';
if (mode === 'survive_parent_exit') {
  setInterval(() => process.stdout.write('runtime remains online\\n'), 50);
}
if (mode === 'stderr_exit') {
  process.stderr.write('runtime stderr detail that should stay diagnostic\\n');
  process.exit(42);
}
const server = http.createServer((request, response) => {
  if (request.url === '/_redeven_proxy/env/') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<!doctype html><html><body><div id="root"></div><script type="module" src="/_redeven_proxy/env/assets/index.js"></script></body></html>');
    return;
  }
  if (request.url === '/_redeven_proxy/env/assets/index.js') {
    response.writeHead(200, { 'content-type': 'application/javascript' });
    response.end(request.method === 'HEAD' ? undefined : 'console.log("env");');
    return;
  }
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end('{}');
});

server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  const baseURL = 'http://127.0.0.1:' + address.port + '/';
  const payload = ${runtimeStatusPayloadForEpoch.toString()}(
    baseURL,
    mode === 'starting_then_openable' ? 'starting' : 'openable',
    {},
    ${RUNTIME_SERVICE_COMPATIBILITY_EPOCH},
  );
  payload.pid = process.pid;
  if (statusFile) {
    if (mode === 'status_after_inventory') {
      setTimeout(
        () => writeJSON(statusFile, payload),
        Math.max(0, Number(process.env.REDEVEN_TEST_STATUS_PUBLISH_DELAY_MS) || 1_500),
      );
    } else {
      writeJSON(statusFile, payload);
    }
  }
  if (inventoryFile) {
    writeJSON(inventoryFile, {
      schema_version: 3,
      scope: { runtime_root: process.env.REDEVEN_TEST_EXPECT_RUNTIME_ROOT || argValue('--state-root') || process.cwd(), state_root: argValue('--state-root') || process.cwd(), user_identity: process.env.USER || 'tester' },
      inventory_digest: 'a'.repeat(64),
      instances: [{ pid: process.pid, process_started_at_unix_ms: Date.now(), state_root: argValue('--state-root') || process.cwd(), executable_path: process.argv[1], executable_device: 1, executable_inode: process.pid + 1000, identity_status: 'verified', layout_status: 'current', stop_authority: 'automatic' }],
      summary: { automatic: 1, blocked: 0 },
    });
  }
  if (mode === 'delayed_report') {
    setTimeout(() => writeJSON(reportFile, payload), 5_000);
  } else {
    writeJSON(reportFile, payload);
  }
});

function stopRuntime() {
  server.close(() => process.exit(0));
}
process.on('SIGINT', stopRuntime);
process.on('SIGTERM', stopRuntime);
`, 'utf8');
  await fs.chmod(scriptPath, 0o755);
  return scriptPath;
}

describe('runtimeProcess', () => {
  it('keeps a logging Runtime alive after the initiating Desktop process exits', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-independent-'));
    let runtimePID = 0;
    try {
      const executablePath = await writeFakeRuntimeExecutable(dir);
      const modulePath = path.join(dir, 'runtime-process.cjs');
      await build({ entryPoints: [path.resolve('src/main/runtimeProcess.ts')], outfile: modulePath, bundle: true, platform: 'node', format: 'cjs' });
      const resultPath = path.join(dir, 'parent-result.json');
      const parentSource = `const {startManagedRuntime}=require(${JSON.stringify(modulePath)});
        startManagedRuntime(${JSON.stringify({executablePath, runtimeArgs: [], tempRoot: dir, env: {REDEVEN_TEST_RUNTIME_MODE: 'survive_parent_exit'}})})
        .then(result => { if (result.kind !== 'ready') throw new Error('Runtime did not start'); require('node:fs').writeFileSync(${JSON.stringify(resultPath)}, JSON.stringify({pid: result.managedRuntime.startup.pid, url: result.managedRuntime.startup.local_ui_url})); process.exit(0); })
        .catch(error => { console.error(error); process.exit(1); });`;
      const parent = spawn(process.execPath, ['-e', parentSource], { stdio: ['ignore', 'pipe', 'pipe'] });
      let errors = '';
      parent.stderr.on('data', (chunk) => { errors += String(chunk); });
      const [code] = await once(parent, 'exit');
      expect(code, errors).toBe(0);
      const result = JSON.parse(await fs.readFile(resultPath, 'utf8')) as { pid: number; url: string };
      runtimePID = result.pid;
      await new Promise((resolve) => setTimeout(resolve, 250));
      const port = Number(new URL(result.url).port);
      expect(result.url).toBe(`http://127.0.0.1:${port}/`);
      expect((await fetch(`http://127.0.0.1:${port}/`, { redirect: 'error', signal: AbortSignal.timeout(2_000) })).status).toBe(200);
      const diagnostics = path.join(isolatedStateRoot, 'local-environment', 'diagnostics', 'desktop-runtime');
      const launches = await fs.readdir(diagnostics);
      expect(launches).toHaveLength(1);
      expect((await fs.readdir(path.join(diagnostics, launches[0]))).sort()).toEqual(['stderr.log', 'stdout.log']);
      for (const name of await fs.readdir(dir)) if (name.startsWith('redeven-desktop-')) expect(await fs.readdir(path.join(dir, name))).toEqual(['startup-report.json']);
    } finally {
      if (runtimePID) { try { process.kill(runtimePID, 'SIGTERM'); } catch { /* The fixture may already have exited. */ } }
      await fs.rm(dir, { recursive: true, force: true });
    }
  }, 10_000);

  it('keeps runtime inventory scope distinct from the persisted state root', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-scope-'));
    const runtimeRoot = path.join(dir, 'runtime-root');
    const stateRoot = path.join(dir, 'state-root');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      const inventory = await inspectLocalManagedRuntimeProcesses({
        executablePath,
        runtimeRoot,
        stateRoot,
        env: process.env,
      });

      expect(inventory.scope).toMatchObject({
        runtime_root: runtimeRoot,
        state_root: stateRoot,
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('fails closed when the bundled runtime/CLI is missing', async () => {
    await expect(startManagedRuntime({
      executablePath: path.join(os.tmpdir(), 'redeven-missing-bundled-cli'),
      runtimeArgs: [],
    })).rejects.toBeInstanceOf(BundledCLIUnavailableError);
  });

  it('rejects a bundled CLI whose version does not match Desktop', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-cli-version-'));
    const executablePath = path.join(dir, 'redeven');
    await fs.writeFile(executablePath, '#!/bin/sh\nprintf "redeven v0.0.1 (oldcommit) build\\n"\n', 'utf8');
    await fs.chmod(executablePath, 0o755);
    try {
      await expect(startManagedRuntime({
        executablePath,
        runtimeArgs: [],
        env: { REDEVEN_DESKTOP_BUNDLE_VERSION: 'v0.0.2', REDEVEN_DESKTOP_BUNDLE_COMMIT: 'newcommit' },
      })).rejects.toMatchObject({ code: 'CLI_VERSION_MISMATCH' });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps cold inventory execution independent from the short status probe budget', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const stateRoot = path.join(dir, 'state');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    const children = observeRuntimeSpawns(executablePath);
    try {
      const attached = await attachManagedRuntimeFromStatus({
        executablePath,
        stateRoot,
        runtimeAttachTimeoutMs: 100,
        env: {
          REDEVEN_TEST_INVENTORY_DELAY_MS: '1650',
          REDEVEN_TEST_STATUS_DELAY_MS: '300',
        },
      });

      expect(attached).toBeNull();
      expect(children.map(child => child.spawnargs[1])).toEqual(['desktop-runtime-inventory', 'desktop-runtime-status']);
      expect(children[1].killed).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects status published by a different PID than the verified directory inventory', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-wrong-status-'));
    const stateRoot = path.join(dir, 'state');
    const statusFile = path.join(dir, 'status.json');
    const inventoryFile = path.join(dir, 'inventory.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      await writeJSON(statusFile, runtimeStatusPayload('http://127.0.0.1:43123/'));
      await writeJSON(inventoryFile, processInventoryPayload({ stateRoot, executablePath, authority: 'automatic', pid: 999999 }));
      await expect(attachManagedRuntimeFromStatus({
        executablePath, stateRoot,
        env: { REDEVEN_TEST_STATUS_FILE: statusFile, REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile },
      })).rejects.toThrow('does not match its verified process identity');
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });

  it('attaches verified alternate installations without version or owner metadata', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-alternate-'));
    const stateRoot = path.join(dir, 'state');
    const statusFile = path.join(dir, 'status.json');
    const inventoryFile = path.join(dir, 'inventory.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      const status = runtimeStatusPayload('http://127.0.0.1:43123/');
      await writeJSON(statusFile, status);
      for (const layout_status of ['verified_alternate', 'unknown']) {
        const inventory = processInventoryPayload({ stateRoot, executablePath: '/another/install/redeven', authority: 'automatic', pid: Number(status.pid) });
        const instances = inventory.instances as Record<string, unknown>[];
        instances[0]!.layout_status = layout_status;
        await writeJSON(inventoryFile, inventory);
        const attached = await attachManagedRuntimeFromStatus({
          executablePath, stateRoot, env: { REDEVEN_TEST_STATUS_FILE: statusFile, REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile },
        });
        expect(attached?.attached).toBe(true);
        expect(attached?.startup.pid).toBe(status.pid);
        expect(attached?.child).toBeNull();
      }
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });

  it('does not attach a persisted status report without a live runtime inventory', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-stale-status-'));
    const stateRoot = path.join(dir, 'state');
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      await writeJSON(statusFile, runtimeStatusPayload('http://127.0.0.1:43123/'));
      const attached = await attachManagedRuntimeFromStatus({
        executablePath,
        stateRoot,
        runtimeAttachTimeoutMs: 5_000,
        env: { REDEVEN_TEST_STATUS_FILE: statusFile },
      });
      expect(attached).toBeNull();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('reports the timed-out inventory phase without retrying the command', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const stateRoot = path.join(dir, 'state');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    const children = observeRuntimeSpawns(executablePath);
    try {
      await expect(inspectLocalManagedRuntimeProcesses({
        executablePath,
        stateRoot,
        env: {
          ...process.env,
          REDEVEN_TEST_INVENTORY_DELAY_MS: '1500',
        },
        timeoutMs: 500,
      })).rejects.toThrow('Runtime process command "desktop-runtime-inventory" timed out after 500 ms.');
      expect(children.map(child => child.spawnargs[1])).toEqual(['desktop-runtime-inventory']);
      expect(children[0].killed).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('preserves structured runtime inventory command conflicts', () => {
    const error = runtimeProcessCommandErrorFromOutput(
      JSON.stringify({
        schema_version: 3,
        error: {
          code: 'runtime_inventory_changed',
          message: 'runtime process inventory changed before stop',
        },
      }),
      '',
      'fallback',
    );

    expect(error).toBeInstanceOf(RuntimeProcessCommandError);
    expect(error).toMatchObject({
      code: 'runtime_inventory_changed',
      message: 'runtime process inventory changed before stop',
    });
  });

  it('parses the startup report payload returned by the bundled runtime', () => {
    expect(parseStartupReport(JSON.stringify({
      local_ui_url: 'http://127.0.0.1:43123/',
      local_ui_urls: ['http://127.0.0.1:43123/'],
      runtime_control: {
        protocol_version: 'redeven-runtime-control-v1',
        base_url: 'http://127.0.0.1:43124',
        token: 'rtctl_test',
        expires_at_unix_ms: 1778750000000,
      },
      password_required: true,
      effective_run_mode: 'hybrid',
      remote_enabled: true,
      started_at_unix_ms: 1778751234567,
    }))).toMatchObject({
      local_ui_url: 'http://127.0.0.1:43123/',
      runtime_control: {
        protocol_version: 'redeven-runtime-control-v1',
        base_url: 'http://127.0.0.1:43124',
        token: 'rtctl_test',
      },
      password_required: true,
      started_at_unix_ms: 1778751234567,
    });
  });

  it('blocks Start when a local Runtime process has incomplete identity', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const stateRoot = path.join(dir, 'state');
    const inventoryFile = path.join(dir, 'inventory.json');
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    await writeJSON(inventoryFile, processInventoryPayload({
      stateRoot,
      executablePath,
      authority: 'blocked',
    }));
    try {
      await expect(startManagedRuntime({
        executablePath,
        runtimeArgs: ['--state-root', stateRoot],
        stateRoot,
        runtimeProcessIntent: 'start',
        env: {
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile,
        },
        tempRoot: dir,
        runtimeAttachTimeoutMs: 5_000,
      })).rejects.toMatchObject({ name: 'RuntimeProcessIdentityBlockedError' });
      await expect(fs.stat(statusFile)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('reconciles verified Runtime processes before Restart', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const stateRoot = path.join(dir, 'state');
    const inventoryFile = path.join(dir, 'inventory.json');
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    const progressPhases: string[] = [];
    await writeJSON(inventoryFile, processInventoryPayload({
      stateRoot,
      executablePath,
      authority: 'automatic',
    }));
    let launch: Awaited<ReturnType<typeof startManagedRuntime>> | null = null;
    try {
      launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: ['--state-root', stateRoot],
        stateRoot,
        runtimeProcessIntent: 'restart',
        env: {
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile,
        },
        tempRoot: dir,
        runtimeAttachTimeoutMs: 5_000,
        runtimeStabilityWindowMs: 20,
        runtimeStabilityPollMs: 10,
        onProgress: (progress) => progressPhases.push(progress.phase),
      });
      expect(launch.kind).toBe('ready');
      expect(progressPhases).toEqual(expect.arrayContaining([
        'discovering_runtime_instances',
        'stopping_runtime_process',
        'verifying_runtime_stopped',
        'verifying_runtime_inventory',
        'starting_runtime',
      ]));
      const inventory = JSON.parse(await fs.readFile(inventoryFile, 'utf8')) as { instances?: Array<{ pid?: number }> };
      expect(inventory.instances?.[0]?.pid).not.toBe(999_999);
    } finally {
      if (launch?.kind === 'ready') {
        await launch.managedRuntime.stop().catch(() => undefined);
      }
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('writes one Desktop secrets envelope and strips secret environment variables', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const statusFile = path.join(dir, 'status.json');
    const startupInputFile = path.join(dir, 'startup-input.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    const envelope = JSON.stringify({
      version: 1,
      local_ui_password: 'password-secret',
      bootstrap_ticket: 'ticket-secret',
    });
    try {
      const launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: ['--startup-secrets-stdin'],
        env: {
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_STARTUP_INPUT_FILE: startupInputFile,
          REDEVEN_LOCAL_UI_PASSWORD: 'inherited-password',
          REDEVEN_BOOTSTRAP_TICKET: 'inherited-ticket',
          REDEVEN_DESKTOP_BOOTSTRAP_TICKET: 'legacy-ticket',
        },
        startupSecretsStdin: envelope,
        tempRoot: dir,
        runtimeAttachTimeoutMs: 5_000,
        runtimeStabilityWindowMs: 20,
        runtimeStabilityPollMs: 10,
      });
      expect(launch.kind).toBe('ready');
      const deadline = Date.now() + 2_000;
      let captured: {
        stdin: string;
        secret_env: Record<string, string>;
      } | null = null;
      while (Date.now() < deadline && captured === null) {
        try {
          captured = JSON.parse(await fs.readFile(startupInputFile, 'utf8')) as typeof captured;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }
      expect(captured).toEqual({
        stdin: envelope,
        secret_env: {
          local_ui_password: '',
          bootstrap_ticket: '',
          legacy_desktop_ticket: '',
        },
      });
      if (launch.kind === 'ready') {
        await launch.managedRuntime.stop();
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('reuses an existing runtime reported by the runtime status command', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      await writeJSON(statusFile, runtimeStatusPayload('http://127.0.0.1:43123/'));
      const launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: [],
        env: { REDEVEN_TEST_STATUS_FILE: statusFile },
        runtimeAttachTimeoutMs: 5_000,
      });
      expect(launch.kind).toBe('ready');
      if (launch.kind !== 'ready') {
        return;
      }
      expect(launch.spawned).toBe(false);
      expect(launch.managedRuntime.attached).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('retries a live runtime whose status is published just after its process inventory', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const stateRoot = path.join(dir, 'state');
    const statusFile = path.join(dir, 'status.json');
    const inventoryFile = path.join(dir, 'inventory.json');
    const statusCounterFile = path.join(dir, 'status-count.txt');
    const statusPayloadFile = path.join(dir, 'status-payload.json');
    const reportFile = path.join(dir, 'startup-report.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    await writeJSON(statusPayloadFile, runtimeStatusPayload('http://127.0.0.1:43123/'));
    const child = spawn(executablePath, ['--state-root', stateRoot, '--startup-report-file', reportFile], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        REDEVEN_TEST_RUNTIME_MODE: 'status_after_inventory',
        REDEVEN_TEST_STATUS_FILE: statusFile,
        REDEVEN_TEST_STATUS_COUNTER_FILE: statusCounterFile,
        REDEVEN_TEST_STATUS_PAYLOAD_FILE: statusPayloadFile,
        REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile,
        REDEVEN_TEST_STATUS_PUBLISH_DELAY_MS: '2500',
      },
    });
    try {
      await waitForFile(inventoryFile);
      const payload = JSON.parse(await fs.readFile(statusPayloadFile, 'utf8')) as Record<string, unknown>;
      payload.pid = child.pid;
      await writeJSON(statusPayloadFile, payload);
      const attached = await attachManagedRuntimeFromStatus({
        executablePath,
        stateRoot,
        runtimeAttachTimeoutMs: 100,
        runtimeStartupTimeoutMs: 3_000,
        env: {
          REDEVEN_TEST_RUNTIME_MODE: 'status_after_inventory',
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_STATUS_COUNTER_FILE: statusCounterFile,
          REDEVEN_TEST_STATUS_PAYLOAD_FILE: statusPayloadFile,
          REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile,
          REDEVEN_TEST_STATUS_PUBLISH_DELAY_MS: '2500',
        },
      });
      expect(attached?.attached).toBe(true);
      expect(attached?.startup.runtime_service?.open_readiness?.state).toBe('openable');
      expect(Number(await fs.readFile(statusCounterFile, 'utf8'))).toBeGreaterThan(1);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
      }
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolve();
          return;
        }
        child.once('close', () => resolve());
      });
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('reuses an existing local runtime even when its bundled identity differs', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      await writeJSON(statusFile, runtimeStatusPayload('http://127.0.0.1:43123/', 'openable', {
        runtime_version: 'v0.5.9',
        runtime_commit: 'old-runtime',
        runtime_build_time: '2026-01-01T00:00:00Z',
      }));
      const launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: [],
        env: { REDEVEN_TEST_STATUS_FILE: statusFile },
        runtimeAttachTimeoutMs: 5_000,
      });
      expect(launch.kind).toBe('ready');
      if (launch.kind !== 'ready') {
        return;
      }
      expect(launch.spawned).toBe(false);
      expect(launch.managedRuntime.attached).toBe(true);
      expect(launch.managedRuntime.startup.runtime_service?.runtime_commit).toBe('old-runtime');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('reuses an existing local runtime that reports a compatibility update block', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      await writeJSON(statusFile, runtimeStatusPayload('http://127.0.0.1:43123/', 'openable', {
        compatibility: 'update_required',
        runtime_version: 'v0.5.9',
        open_readiness: {
          state: 'blocked',
          reason_code: 'runtime_update_required',
          message: 'Redeven Desktop has a newer bundled runtime.',
        },
      }));
      const launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: [],
        env: { REDEVEN_TEST_STATUS_FILE: statusFile },
        runtimeAttachTimeoutMs: 5_000,
      });
      expect(launch.kind).toBe('ready');
      if (launch.kind !== 'ready') {
        return;
      }
      expect(launch.spawned).toBe(false);
      expect(launch.managedRuntime.attached).toBe(true);
      expect(launch.managedRuntime.startup.runtime_service?.compatibility).toBe('update_required');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('does not attach an unrelated runtime after a fresh child exits', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const statusFile = path.join(dir, 'status.json');
    const counterFile = path.join(dir, 'status-count.txt');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      await writeJSON(statusFile, runtimeStatusPayload('http://127.0.0.1:43123/', 'openable', {
        compatibility: 'update_required',
        runtime_version: 'v0.5.9',
        open_readiness: {
          state: 'blocked',
          reason_code: 'runtime_update_required',
          message: 'Redeven Desktop has a newer bundled runtime.',
        },
      }));
      await expect(startManagedRuntime({
        executablePath,
        runtimeArgs: [],
        env: {
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_STATUS_COUNTER_FILE: counterFile,
          REDEVEN_TEST_RUNTIME_MODE: 'attach_existing_update_required',
        },
        tempRoot: dir,
        startupTimeoutMs: 500,
        runtimeAttachTimeoutMs: 5_000,
      })).rejects.toMatchObject({
        presentation: expect.objectContaining({
          summary: 'redeven exited before reporting readiness (exit code: 0)',
        }),
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps the startup report when readiness is still starting', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const statusFile = path.join(dir, 'status.json');
    const counterFile = path.join(dir, 'status-count.txt');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    const progressPhases: string[] = [];
    try {
      const launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: [],
        env: {
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_STATUS_COUNTER_FILE: counterFile,
          REDEVEN_TEST_RUNTIME_MODE: 'starting_then_openable',
        },
        tempRoot: dir,
        runtimeAttachTimeoutMs: 5_000,
        runtimeStabilityWindowMs: 40,
        runtimeStabilityPollMs: 20,
        onProgress: (progress) => progressPhases.push(progress.phase),
      });
      expect(launch.kind).toBe('ready');
      if (launch.kind !== 'ready') {
        return;
      }
      expect(launchStartedFreshManagedRuntime(launch)).toBe(true);
      expect(launch.managedRuntime.startup.runtime_service?.open_readiness?.state).toBe('starting');
      expect(progressPhases).toEqual([
        'checking_existing_runtime',
        'starting_runtime',
        'waiting_for_readiness',
        'verifying_runtime_inventory',
        'runtime_ready',
      ]);
      await launch.managedRuntime.stop();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('does not stop a healthy child when the post-launch status probe times out', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const stateRoot = path.join(dir, 'state');
    const statusFile = path.join(dir, 'status.json');
    const inventoryFile = path.join(dir, 'inventory.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    const children = observeRuntimeSpawns(executablePath);
    let launch: Awaited<ReturnType<typeof startManagedRuntime>> | null = null;
    try {
      launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: ['--state-root', stateRoot],
        stateRoot,
        env: {
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_STATUS_DELAY_MS: '1000',
          REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile,
        },
        tempRoot: dir,
        runtimeAttachTimeoutMs: 100,
        runtimeStabilityWindowMs: 20,
        runtimeStabilityPollMs: 10,
      });
      expect(launch.kind).toBe('ready');
      const probes = children.filter(child => child.spawnargs[1] === 'desktop-runtime-status');
      expect(probes).toHaveLength(2);
      expect(probes[1].killed).toBe(true);
      if (launch.kind === 'ready') {
        expect(launch.spawned).toBe(true);
      }
    } finally {
      if (launch?.kind === 'ready') {
        await launch.managedRuntime.stop().catch(() => undefined);
      }
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('verifies a fresh local Runtime with a nested Runtime root and outer state root', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-roots-'));
    const stateRoot = path.join(dir, 'state');
    const runtimeRoot = path.join(stateRoot, 'local-environment');
    const inventoryFile = path.join(dir, 'inventory.json');
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    let launch: Awaited<ReturnType<typeof startManagedRuntime>> | null = null;
    try {
      launch = await startManagedRuntime({
        executablePath,
        runtimeArgs: ['--state-root', stateRoot],
        runtimeRoot,
        stateRoot,
        env: {
          REDEVEN_TEST_EXPECT_RUNTIME_ROOT: runtimeRoot,
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile,
        },
        tempRoot: dir,
        runtimeAttachTimeoutMs: 5_000,
        runtimeStabilityWindowMs: 20,
        runtimeStabilityPollMs: 10,
      });

      expect(launch.kind).toBe('ready');
      const inventory = JSON.parse(await fs.readFile(inventoryFile, 'utf8')) as {
        scope?: { runtime_root?: string; state_root?: string };
      };
      expect(inventory.scope).toEqual(expect.objectContaining({
        runtime_root: runtimeRoot,
        state_root: stateRoot,
      }));
    } finally {
      if (launch?.kind === 'ready') {
        await launch.managedRuntime.stop().catch(() => undefined);
      }
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('cancels a spawned local runtime and verifies empty inventory before settling', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const stateRoot = path.join(dir, 'state');
    const inventoryFile = path.join(dir, 'inventory.json');
    const statusFile = path.join(dir, 'status.json');
    const executablePath = await writeFakeRuntimeExecutable(dir);
    const controller = new AbortController();
    let launch: ReturnType<typeof startManagedRuntime> | null = null;
    try {
      let resolveStartingRuntime!: () => void;
      const startingRuntime = new Promise<void>((resolve) => {
        resolveStartingRuntime = resolve;
      });
      launch = startManagedRuntime({
        executablePath,
        runtimeArgs: ['--state-root', stateRoot],
        stateRoot,
        env: {
          REDEVEN_TEST_RUNTIME_MODE: 'delayed_report',
          REDEVEN_TEST_STATUS_FILE: statusFile,
          REDEVEN_TEST_PROCESS_INVENTORY_FILE: inventoryFile,
        },
        tempRoot: dir,
        signal: controller.signal,
        onProgress: (progress) => {
          if (progress.phase === 'starting_runtime') {
            resolveStartingRuntime();
          }
        },
      });
      const unexpectedLaunchSettlement = launch.then(
        () => { throw new Error('Runtime launch settled before the cancellation fixture aborted it.'); },
        (error: unknown) => { throw error; },
      );
      await Promise.race([
        startingRuntime,
        unexpectedLaunchSettlement,
      ]);
      await Promise.race([
        waitForFile(inventoryFile),
        unexpectedLaunchSettlement,
      ]);
      const inventory = JSON.parse(await fs.readFile(inventoryFile, 'utf8')) as { instances?: Array<{ pid?: number }> };
      const pid = Number(inventory.instances?.[0]?.pid ?? 0);
      expect(pid).toBeGreaterThan(0);

      controller.abort(new DOMException('User canceled startup.', 'AbortError'));

      await expect(launch).rejects.toMatchObject({ name: 'AbortError' });
      await expect(fs.stat(inventoryFile)).rejects.toMatchObject({
        code: 'ENOENT',
      });
      await expect(fs.stat(statusFile)).rejects.toMatchObject({
        code: 'ENOENT',
      });
      expect((await fs.readdir(dir)).filter((entry) => entry.startsWith('redeven-desktop-'))).toEqual([]);
      expect(() => process.kill(pid, 0)).toThrow();
    } finally {
      controller.abort(new DOMException('Test cleanup.', 'AbortError'));
      const settledLaunch = await launch?.catch(() => null);
      if (settledLaunch?.kind === 'ready') {
        await settledLaunch.managedRuntime.stop();
      }
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps local runtime stderr as diagnostics instead of the visible failure summary', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-runtime-process-'));
    const executablePath = await writeFakeRuntimeExecutable(dir);
    try {
      try {
        await startManagedRuntime({
          executablePath,
          runtimeArgs: [],
          env: { REDEVEN_TEST_RUNTIME_MODE: 'stderr_exit' },
          tempRoot: dir,
          startupTimeoutMs: 5_000,
          runtimeAttachTimeoutMs: 100,
        });
        throw new Error('expected runtime startup failure');
      } catch (error) {
        expect(error).toBeInstanceOf(DesktopOperationFailureError);
        const failure = (error as DesktopOperationFailureError).presentation;
        expect(failure.summary).toBe('redeven exited before reporting readiness (exit code: 42)');
        expect(failure.summary).not.toContain('stderr:');
        expect(failure.diagnostics).toEqual(expect.arrayContaining([
          expect.objectContaining({
            channel: 'stderr',
            label: 'Runtime stderr',
            text: 'runtime stderr detail that should stay diagnostic',
          }),
        ]));
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
