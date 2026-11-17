import { execFile as execFileCallback, spawn, type ChildProcessByStdio } from 'node:child_process';
import { once } from 'node:events';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Writable } from 'node:stream';
import { promisify } from 'node:util';

import {
  DesktopOperationFailureError,
  desktopOperationFailurePresentation,
  diagnosticsFromRecentLogs,
} from './desktopOperationFailure';
import { parseLaunchReport, type LaunchBlockedReport, type LaunchReport } from './launchReport';
import { type StartupReport } from './startup';
import { localEnvironmentStateLayout } from './statePaths';
import {
  runtimeServiceAllowsOpenAttempt,
  runtimeServiceOpenReadinessLabel,
  runtimeServiceIsOpenable,
} from '../shared/runtimeService';
import { sanitizeDesktopChildEnvironment, withBundledCLIEnvironment } from './desktopProcessEnvironment';
import {
  parseDesktopRuntimeProcessInventory,
  parseDesktopRuntimeProcessStopResult,
  requireDesktopRuntimeProcessIdentity,
  desktopRuntimeProcessInventoryHasSingleUsable,
  desktopRuntimeProcessStopTargetCount,
  runtimeProcessCommandErrorFromOutput,
  type DesktopRuntimeProcessInventory,
} from './runtimeProcessInventory';

const STARTUP_REPORT_POLL_MS = 100;
const DEFAULT_STARTUP_TIMEOUT_MS = 30_000;
const DEFAULT_STOP_TIMEOUT_MS = 5_000;
const DEFAULT_RUNTIME_ATTACH_TIMEOUT_MS = 1_500;
const RUNTIME_ATTACH_RETRY_POLL_MS = 100;
const DEFAULT_RUNTIME_INVENTORY_TIMEOUT_MS = 10_000;
const DEFAULT_RUNTIME_STABILITY_WINDOW_MS = 1_200;
const DEFAULT_RUNTIME_STABILITY_POLL_MS = 250;
const MAX_RECENT_LOG_CHARS = 8_000;
const execFile = promisify(execFileCallback);

export class BundledCLIUnavailableError extends Error {
  readonly code = 'CLI_UNAVAILABLE';

  constructor(readonly executablePath: string, cause?: unknown) {
    super(`The bundled Redeven CLI is unavailable at ${executablePath}.`, { cause });
    this.name = 'BundledCLIUnavailableError';
  }
}

export class BundledCLIVersionMismatchError extends Error {
  readonly code = 'CLI_VERSION_MISMATCH';

  constructor(readonly executablePath: string, readonly expected: string, readonly actual: string) {
    super(`The bundled Redeven CLI does not match the running Desktop bundle (expected ${expected}, got ${actual}).`);
    this.name = 'BundledCLIVersionMismatchError';
  }
}

async function validateBundledCLIIdentity(executablePath: string, env: NodeJS.ProcessEnv): Promise<void> {
  const expectedVersion = String(env.REDEVEN_DESKTOP_BUNDLE_VERSION ?? env.REDEVEN_DESKTOP_VERSION ?? '').trim();
  const expectedCommit = String(env.REDEVEN_DESKTOP_BUNDLE_COMMIT ?? '').trim();
  if (expectedVersion === '' && expectedCommit === '') return;
  let stdout: string;
  try {
    ({ stdout } = await execFile(executablePath, ['version'], { env, timeout: 5_000, windowsHide: true }));
  } catch (error) {
    throw new BundledCLIUnavailableError(executablePath, error);
  }
  const match = String(stdout).trim().match(/^redeven\s+(\S+)\s+\(([^)]+)\)/iu);
  const actualVersion = match?.[1] ?? '';
  const actualCommit = match?.[2] ?? '';
  const versionMatches = expectedVersion === '' || actualVersion.replace(/^v/iu, '') === expectedVersion.replace(/^v/iu, '');
  const commitMatches = expectedCommit === '' || actualCommit === expectedCommit || actualCommit.startsWith(expectedCommit) || expectedCommit.startsWith(actualCommit);
  if (!versionMatches || !commitMatches) {
    throw new BundledCLIVersionMismatchError(executablePath, [expectedVersion, expectedCommit].filter(Boolean).join(' '), [actualVersion, actualCommit].filter(Boolean).join(' '));
  }
}

type SpawnedRuntimeProcess = ChildProcessByStdio<Writable, null, null>;
type RuntimeProcessCommand = 'desktop-runtime-inventory' | 'desktop-runtime-stop';

export type ManagedRuntime = Readonly<{
  child: SpawnedRuntimeProcess | null;
  startup: StartupReport;
  reportDir: string | null;
  reportFile: string | null;
  attached: boolean;
  stop: () => Promise<void>;
}>;

export type StartManagedRuntimeArgs = Readonly<{
  executablePath: string;
  runtimeArgs: string[];
  tempRoot?: string;
  env?: NodeJS.ProcessEnv;
  runtimeRoot?: string;
  stateRoot?: string;
  startupTimeoutMs?: number;
  stopTimeoutMs?: number;
  runtimeAttachTimeoutMs?: number;
  runtimeInventoryTimeoutMs?: number;
  runtimeStabilityWindowMs?: number;
  runtimeStabilityPollMs?: number;
  forceRuntimeUpdate?: boolean;
  runtimeProcessIntent?: 'start' | 'restart' | 'update';
  beforeRuntimeReplacement?: () => Promise<void>;
  startupSecretsStdin?: string;
  signal?: AbortSignal;
  onProgress?: (progress: ManagedRuntimeProgress) => void;
  onLog?: (stream: 'stdout' | 'stderr', chunk: string) => void;
}>;

export class ManagedRuntimeStartupCleanupError extends Error {
  constructor(message: string, options: ErrorOptions = {}) {
    super(message, options);
    this.name = 'ManagedRuntimeStartupCleanupError';
  }
}

export type ManagedRuntimeProgressPhase =
  | 'checking_existing_runtime'
  | 'discovering_runtime_instances'
  | 'stopping_runtime_process'
  | 'verifying_runtime_stopped'
  | 'verifying_runtime_inventory'
  | 'starting_runtime'
  | 'waiting_for_readiness'
  | 'runtime_ready';

export type ManagedRuntimeProgress = Readonly<{
  phase: ManagedRuntimeProgressPhase;
  title: string;
  detail: string;
}>;

export type ManagedRuntimeLaunch = Readonly<
  | {
      kind: 'ready';
      managedRuntime: ManagedRuntime;
      spawned: boolean;
    }
  | {
      kind: 'blocked';
      blocked: LaunchBlockedReport;
      spawned: boolean;
    }
>;

export function launchStartedFreshManagedRuntime(launch: ManagedRuntimeLaunch): boolean {
  return launch.kind === 'ready' && launch.spawned && !launch.managedRuntime.attached;
}

type RecentLogs = {
  stdout: string;
  stderr: string;
};

function runtimeAbortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Runtime lifecycle operation was canceled.', 'AbortError');
}

function throwIfRuntimeAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw runtimeAbortError(signal);
  }
}

async function delay(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfRuntimeAborted(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(runtimeAbortError(signal!));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function appendRecentLog(existing: string, chunk: string): string {
  const next = existing + String(chunk ?? '');
  if (next.length <= MAX_RECENT_LOG_CHARS) {
    return next;
  }
  return next.slice(next.length - MAX_RECENT_LOG_CHARS);
}

function emitManagedRuntimeProgress(
  callback: StartManagedRuntimeArgs['onProgress'],
  phase: ManagedRuntimeProgressPhase,
  title: string,
  detail: string,
): void {
  callback?.({
    phase,
    title,
    detail,
  });
}

function emitFinalManagedRuntimeInventoryProgress(
  onProgress: StartManagedRuntimeArgs['onProgress'],
): void {
  emitManagedRuntimeProgress(
    onProgress,
    'verifying_runtime_inventory',
    'Verifying runtime process inventory',
    'Desktop is confirming the final local Runtime process identity.',
  );
}

const LOCAL_RUNTIME_LOG_LABELS: Record<keyof RecentLogs, string> = {
  stderr: 'Runtime stderr',
  stdout: 'Runtime stdout',
};

function readinessFailure(
  message: string,
  logs: RecentLogs,
  options: Readonly<{
    title?: string;
    detail?: string;
    recoveryHint?: string;
  }> = {},
): Error {
  return new DesktopOperationFailureError(desktopOperationFailurePresentation({
    code: 'local_runtime_launch_failed',
    title: options.title ?? 'Local Runtime Start Failed',
    summary: message,
    detail: options.detail,
    recoveryHint: options.recoveryHint,
    diagnostics: diagnosticsFromRecentLogs(logs, LOCAL_RUNTIME_LOG_LABELS),
  }));
}

async function readLaunchReport(reportFile: string): Promise<LaunchReport | null> {
  try {
    const raw = await fs.readFile(reportFile, 'utf8');
    return parseLaunchReport(raw);
  } catch (error: unknown) {
    const nodeError = error as NodeJS.ErrnoException;
    if (nodeError?.code === 'ENOENT' || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

async function readRuntimeStatus(args: Readonly<{
  executablePath: string;
  stateRoot?: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}>): Promise<LaunchReport | null> {
  const executablePath = String(args.executablePath ?? '').trim();
  if (!executablePath) {
    return null;
  }
  const commandArgs = ['desktop-runtime-status'];
  const stateRoot = String(args.stateRoot ?? '').trim();
  if (stateRoot) {
    commandArgs.push('--state-root', stateRoot);
  }
  const timeoutMs = Math.max(100, Math.floor(args.timeoutMs));
  return await new Promise((resolve, reject) => {
    const child = spawn(executablePath, commandArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: args.env,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill('SIGKILL');
      resolve(null);
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.once('error', (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        if (stderr.trim()) {
          reject(new Error(stderr.trim()));
          return;
        }
        resolve(null);
        return;
      }
      try {
        resolve(parseLaunchReport(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}

async function runRuntimeProcessCommand(args: Readonly<{
  executablePath: string;
  commandArgs: readonly [RuntimeProcessCommand, ...string[]];
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}>): Promise<string> {
  return await new Promise((resolve, reject) => {
    const child = spawn(args.executablePath, args.commandArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: args.env,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timeoutMs = Math.max(100, Math.floor(args.timeoutMs));
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error(`Runtime process command "${args.commandArgs[0]}" timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => { stdout += chunk; });
    child.stderr.on('data', (chunk: string) => { stderr += chunk; });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(runtimeProcessCommandErrorFromOutput(
        stdout,
        stderr,
        `Runtime process command exited with code ${code ?? 'unknown'}.`,
      ));
    });
  });
}

export async function inspectLocalManagedRuntimeProcesses(args: Readonly<{
  executablePath: string;
  runtimeRoot?: string;
  stateRoot: string;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
}>): Promise<DesktopRuntimeProcessInventory> {
  return parseDesktopRuntimeProcessInventory(await runRuntimeProcessCommand({
    executablePath: args.executablePath,
    commandArgs: [
      'desktop-runtime-inventory',
      '--runtime-root', args.runtimeRoot ?? args.stateRoot,
      '--state-root', args.stateRoot,
      '--current-executable', args.executablePath,
    ],
    env: args.env,
    timeoutMs: args.timeoutMs ?? DEFAULT_RUNTIME_INVENTORY_TIMEOUT_MS,
  }));
}

export async function stopLocalManagedRuntimeProcesses(args: Readonly<{
  executablePath: string;
  runtimeRoot?: string;
  stateRoot: string;
  env: NodeJS.ProcessEnv;
  inventory: DesktopRuntimeProcessInventory;
  timeoutMs: number;
}>): Promise<ReturnType<typeof parseDesktopRuntimeProcessStopResult>> {
  const result = parseDesktopRuntimeProcessStopResult(await runRuntimeProcessCommand({
    executablePath: args.executablePath,
    commandArgs: [
      'desktop-runtime-stop',
      '--runtime-root', args.runtimeRoot ?? args.stateRoot,
      '--state-root', args.stateRoot,
      '--current-executable', args.executablePath,
      '--all-matching',
      '--expected-inventory-digest', args.inventory.inventory_digest,
      '--grace-period', `${Math.max(1, Math.ceil(args.timeoutMs / 1000))}s`,
      '--json',
    ],
    env: args.env,
    timeoutMs: args.timeoutMs + 6_000,
  }));
  if (result.after.instances.length > 0) {
    throw new Error('Desktop could not verify an empty local runtime process inventory.');
  }
  return result;
}

function localManagedRuntimeStop(args: Readonly<{
  executablePath: string;
  runtimeRoot?: string;
  stateRoot: string;
  env: NodeJS.ProcessEnv;
  inventoryTimeoutMs: number;
  stopTimeoutMs: number;
}>): () => Promise<void> {
  return async () => {
    const inventory = await inspectLocalManagedRuntimeProcesses({
      executablePath: args.executablePath,
      runtimeRoot: args.runtimeRoot,
      stateRoot: args.stateRoot,
      env: args.env,
      timeoutMs: args.inventoryTimeoutMs,
    });
    requireDesktopRuntimeProcessIdentity(inventory);
    if (inventory.instances.length === 0) {
      return;
    }
    await stopLocalManagedRuntimeProcesses({
      executablePath: args.executablePath,
      runtimeRoot: args.runtimeRoot,
      stateRoot: args.stateRoot,
      env: args.env,
      timeoutMs: args.stopTimeoutMs,
      inventory,
    });
  };
}

export async function loadManagedRuntimeStartupFromStatus(args: Readonly<{
  executablePath: string;
  stateRoot?: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}>): Promise<StartupReport | null> {
  const report = await readRuntimeStatus(args);
  if (!report || report.status === 'blocked') {
    return null;
  }
  return report.startup;
}

async function waitForLaunchReport(
  reportFile: string,
  child: SpawnedRuntimeProcess,
  timeoutMs: number,
  logs: RecentLogs,
  getSpawnError: () => Error | null,
  signal?: AbortSignal,
): Promise<LaunchReport> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    throwIfRuntimeAborted(signal);
    const spawnError = getSpawnError();
    if (spawnError) {
      throw readinessFailure(`Failed to start redeven: ${spawnError.message}`, logs);
    }
    const launchReport = await readLaunchReport(reportFile);
    if (launchReport) {
      return launchReport;
    }
    if (child.exitCode !== null) {
      const finalReport = await readLaunchReport(reportFile);
      if (finalReport) {
        return finalReport;
      }
      throw readinessFailure(`redeven exited before reporting readiness (exit code: ${child.exitCode})`, logs);
    }
    if (child.signalCode) {
      const finalReport = await readLaunchReport(reportFile);
      if (finalReport) {
        return finalReport;
      }
      throw readinessFailure(`redeven exited before reporting readiness (signal: ${child.signalCode})`, logs);
    }
    if (Date.now() >= deadline) {
      const finalReport = await readLaunchReport(reportFile);
      if (finalReport) {
        return finalReport;
      }
      throw readinessFailure('Timed out waiting for redeven desktop launch report.', logs);
    }
    await delay(STARTUP_REPORT_POLL_MS, signal);
  }
}

async function stopChildProcess(child: SpawnedRuntimeProcess, timeoutMs: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode) {
    return;
  }

  const exitResult = new Promise<'exited' | 'timeout'>((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve('exited');
    };
    const timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      resolve('timeout');
    }, timeoutMs);
    child.once('exit', onExit);
  });
  child.kill('SIGTERM');
  const result = await exitResult;
  if (result === 'timeout' && child.exitCode === null) {
    const forcedExit = once(child, 'exit').then(() => undefined);
    child.kill('SIGKILL');
    await forcedExit;
  }
}

async function cleanupManagedRuntimeStartup(args: Readonly<{
  child: SpawnedRuntimeProcess;
  reportDir: string;
  stopTimeoutMs: number;
  reconcileInventory?: (() => Promise<void>) | null;
  cause?: unknown;
}>): Promise<void> {
  const cleanupErrors: Error[] = [];
  try {
    await stopChildProcess(args.child, args.stopTimeoutMs);
  } catch (error) {
    cleanupErrors.push(error instanceof Error ? error : new Error(String(error)));
  }
  if (args.reconcileInventory) {
    try {
      await args.reconcileInventory();
    } catch (error) {
      cleanupErrors.push(error instanceof Error ? error : new Error(String(error)));
    }
  }
  try {
    await fs.rm(args.reportDir, { recursive: true, force: true });
  } catch (error) {
    cleanupErrors.push(error instanceof Error ? error : new Error(String(error)));
  }
  if (cleanupErrors.length > 0) {
    throw new ManagedRuntimeStartupCleanupError(
      `Desktop could not clean up the local runtime startup: ${cleanupErrors.map((item) => item.message).join('; ')}`,
      { cause: args.cause },
    );
  }
}

function processExists(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;
    return nodeError?.code === 'EPERM';
  }
}

function runtimeExitedReadinessFailure(
  child: SpawnedRuntimeProcess | null,
  logs: RecentLogs,
): Error | null {
  if (!child) {
    return null;
  }
  if (child.exitCode !== null) {
    return readinessFailure(
      `Redeven runtime exited during startup readiness checks (exit code: ${child.exitCode}).`,
      logs,
    );
  }
  if (child.signalCode) {
    return readinessFailure(
      `Redeven runtime exited during startup readiness checks (signal: ${child.signalCode}).`,
      logs,
    );
  }
  return null;
}

function runtimePIDExited(startup: StartupReport): boolean {
  const pid = Number(startup.pid ?? Number.NaN);
  return Number.isInteger(pid) && pid > 0 && !processExists(pid);
}

function assertRuntimePIDAlive(startup: StartupReport, logs: RecentLogs): void {
  if (!runtimePIDExited(startup)) {
    return;
  }
  throw readinessFailure(
    'Start Runtime found a stale Runtime process.',
    logs,
  );
}

function runtimeOpenReadinessFailure(startup: StartupReport, logs: RecentLogs): Error | null {
  if (runtimeServiceIsOpenable(startup.runtime_service)) {
    return null;
  }
  const readiness = startup.runtime_service?.open_readiness;
  const message = runtimeServiceOpenReadinessLabel(startup.runtime_service);
  if (readiness?.state === 'blocked') {
    return readinessFailure(`Redeven runtime is not openable: ${message}`, logs);
  }
  return readinessFailure(`Redeven runtime is not ready to open yet: ${message}`, logs);
}

function assertRuntimeOpenable(startup: StartupReport, logs: RecentLogs): void {
  const failure = runtimeOpenReadinessFailure(startup, logs);
  if (failure) {
    throw failure;
  }
}

async function waitForRuntimeProcessStability(args: Readonly<{
  startup: StartupReport;
  stabilityWindowMs: number;
  pollIntervalMs: number;
  child: SpawnedRuntimeProcess | null;
  logs: RecentLogs;
  getSpawnError?: () => Error | null;
  signal?: AbortSignal;
}>): Promise<StartupReport> {
  const stabilityWindowMs = Math.max(0, Math.floor(args.stabilityWindowMs));
  const pollIntervalMs = Math.max(50, Math.floor(args.pollIntervalMs));
  let stableSince: number | null = null;

  for (;;) {
    throwIfRuntimeAborted(args.signal);
    const spawnError = args.getSpawnError?.() ?? null;
    if (spawnError) {
      throw readinessFailure(`Redeven runtime failed during startup readiness checks: ${spawnError.message}`, args.logs);
    }
    const exitFailure = runtimeExitedReadinessFailure(args.child, args.logs);
    if (exitFailure) {
      throw exitFailure;
    }

    const now = Date.now();
    stableSince ??= now;
    if (now - stableSince >= stabilityWindowMs) {
      return args.startup;
    }

    await delay(pollIntervalMs, args.signal);
  }
}

async function refreshManagedRuntimeStartupAfterLaunch(args: Readonly<{
  startup: StartupReport;
  executablePath: string;
  stateRoot?: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}>): Promise<StartupReport> {
  // The launch report is authoritative for process ownership. A status read
  // is only a best-effort readiness refresh; a transient timeout must never
  // turn a running child into a failed launch or trigger cleanup.
  try {
    const refreshed = await loadManagedRuntimeStartupFromStatus({
      executablePath: args.executablePath,
      stateRoot: args.stateRoot,
      env: args.env,
      timeoutMs: args.timeoutMs,
    });
    return refreshed ?? args.startup;
  } catch {
    return args.startup;
  }
}

function attachedStop(startup: StartupReport, timeoutMs: number): () => Promise<void> {
  void startup;
  void timeoutMs;
  return async () => undefined;
}

async function waitForManagedRuntimeStatusPublication(
  args: Readonly<{
    executablePath: string;
    stateRoot?: string;
    env: NodeJS.ProcessEnv;
    probeTimeoutMs: number;
    startupTimeoutMs: number;
    signal?: AbortSignal;
  }>,
): Promise<StartupReport | null> {
  const deadline = Date.now() + Math.max(0, Math.floor(args.startupTimeoutMs));
  for (;;) {
    throwIfRuntimeAborted(args.signal);
    const startup = await loadManagedRuntimeStartupFromStatus({
      executablePath: args.executablePath,
      stateRoot: args.stateRoot,
      env: args.env,
      timeoutMs: args.probeTimeoutMs,
    });
    if (startup || Date.now() >= deadline) {
      return startup;
    }
    await delay(Math.min(RUNTIME_ATTACH_RETRY_POLL_MS, Math.max(1, deadline - Date.now())), args.signal);
  }
}

async function verifyManagedLocalRuntimeProcessIdentity(args: Readonly<{
  executablePath: string;
  runtimeRoot?: string;
  stateRoot?: string;
  env: NodeJS.ProcessEnv;
  startup: StartupReport;
  runtimeProcessIntent: 'start' | 'restart' | 'update';
  beforeInventory: DesktopRuntimeProcessInventory | null;
  inventoryTimeoutMs: number;
}>): Promise<void> {
  const stateRoot = String(args.stateRoot ?? '').trim();
  if (!stateRoot) {
    return;
  }
  const inventory = await inspectLocalManagedRuntimeProcesses({
    executablePath: args.executablePath,
    runtimeRoot: args.runtimeRoot,
    stateRoot,
    env: args.env,
    timeoutMs: args.inventoryTimeoutMs,
  });
  const instance = inventory.instances[0];
  const expectedVersion = String(args.startup.runtime_service?.runtime_version ?? '').trim();
  const expectedRuntimeRoot = String(args.runtimeRoot ?? '').trim();
  const issues = [
    ...(inventory.summary.blocked > 0 ? [`blocked=${inventory.summary.blocked}`] : []),
    ...(!desktopRuntimeProcessInventoryHasSingleUsable(inventory) ? ['process_identity=invalid'] : []),
    ...(inventory.instances.length !== 1 ? [`instances=${inventory.instances.length}`] : []),
    ...(!instance ? ['instance=missing'] : []),
    ...(instance && instance.pid !== args.startup.pid ? [`pid=${instance.pid}, expected=${args.startup.pid}`] : []),
    ...(instance && instance.state_root !== inventory.scope.state_root ? ['state_root=mismatch'] : []),
    ...(expectedRuntimeRoot !== '' && inventory.scope.runtime_root !== expectedRuntimeRoot
      ? [`runtime_root=${inventory.scope.runtime_root}, expected=${expectedRuntimeRoot}`]
      : []),
    ...(instance && instance.namespace_id !== inventory.scope.namespace_id ? ['namespace=mismatch'] : []),
    ...(instance && expectedVersion !== '' && (args.runtimeProcessIntent !== 'start' || instance.runtime_version) && String(instance.runtime_version ?? '').trim() !== expectedVersion
      ? [`version=${instance.runtime_version ?? 'missing'}, expected=${expectedVersion}`]
      : []),
  ];
  if (
    instance
    && args.runtimeProcessIntent !== 'start'
    && args.beforeInventory?.instances.some((before) => (
      before.pid === instance.pid
      && before.process_started_at_unix_ms === instance.process_started_at_unix_ms
    ))
  ) {
    issues.push('process_identity=unchanged');
  }
  if (issues.length > 0) {
    throw new Error(`Desktop could not verify a single current local runtime process after startup (${issues.join('; ')}).`);
  }
}

async function writeStartupSecretsToStdin(child: SpawnedRuntimeProcess, envelope: string): Promise<void> {
  const stdin = child.stdin;
  if (!stdin || stdin.destroyed || !stdin.writable) {
    throw new Error('redeven stdin pipe is unavailable for Desktop startup secrets');
  }

  await new Promise<void>((resolve, reject) => {
    stdin.write(envelope, (error) => {
      if (error) {
        reject(error);
        return;
      }
      stdin.end((endError?: Error | null) => {
        if (endError) {
          reject(endError);
          return;
        }
        resolve();
      });
    });
  });
}

export async function startManagedRuntime(args: StartManagedRuntimeArgs): Promise<ManagedRuntimeLaunch> {
  throwIfRuntimeAborted(args.signal);
  const executablePath = path.resolve(String(args.executablePath ?? '').trim());
  try {
    await fs.access(executablePath, fsSync.constants.X_OK);
  } catch (error) {
    throw new BundledCLIUnavailableError(executablePath, error);
  }
  const mergedEnv = withBundledCLIEnvironment(sanitizeDesktopChildEnvironment({
    ...process.env,
    ...args.env,
  }), executablePath);
  await validateBundledCLIIdentity(executablePath, mergedEnv);
  const stateRoot = String(args.stateRoot ?? '').trim() || undefined;
  const runtimeRoot = String(args.runtimeRoot ?? stateRoot ?? '').trim() || undefined;
  const runtimeAttachTimeoutMs = args.runtimeAttachTimeoutMs ?? DEFAULT_RUNTIME_ATTACH_TIMEOUT_MS;
  const runtimeInventoryTimeoutMs = args.runtimeInventoryTimeoutMs ?? DEFAULT_RUNTIME_INVENTORY_TIMEOUT_MS;
  const runtimeProcessIntent = args.runtimeProcessIntent
    ?? (args.forceRuntimeUpdate === true ? 'update' : 'start');
  const inventoryStop = stateRoot
    ? localManagedRuntimeStop({
        executablePath: args.executablePath,
        runtimeRoot,
        stateRoot,
        env: mergedEnv,
        inventoryTimeoutMs: runtimeInventoryTimeoutMs,
        stopTimeoutMs: args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
      })
    : null;
  emitManagedRuntimeProgress(
    args.onProgress,
    'checking_existing_runtime',
    'Checking existing runtime',
    'Desktop is checking whether a verified current local Runtime is already running.',
  );
  let observedInventory: DesktopRuntimeProcessInventory | null = null;
  if (stateRoot) {
    throwIfRuntimeAborted(args.signal);
    emitManagedRuntimeProgress(
      args.onProgress,
      'discovering_runtime_instances',
      'Discovering runtime processes',
      'Desktop is verifying local Runtime process identities.',
    );
    observedInventory = await inspectLocalManagedRuntimeProcesses({
      executablePath: args.executablePath,
      runtimeRoot,
      stateRoot,
      env: mergedEnv,
      timeoutMs: runtimeInventoryTimeoutMs,
    });
    requireDesktopRuntimeProcessIdentity(observedInventory);
    if (runtimeProcessIntent === 'start' && observedInventory.instances.length > 1) {
      throw readinessFailure(
        `Desktop found ${observedInventory.instances.length} verified local Runtime processes. Restart or update the Runtime before opening it.`,
        { stdout: '', stderr: '' },
      );
    }
    if (runtimeProcessIntent !== 'start') {
      await args.beforeRuntimeReplacement?.();
      throwIfRuntimeAborted(args.signal);
    }
    if (runtimeProcessIntent !== 'start' && observedInventory.instances.length > 0) {
      emitManagedRuntimeProgress(
        args.onProgress,
        'stopping_runtime_process',
        'Stopping Runtime processes',
        `Desktop is stopping ${desktopRuntimeProcessStopTargetCount(observedInventory)} verified local Runtime process(es).`,
      );
      await stopLocalManagedRuntimeProcesses({
        executablePath: args.executablePath,
        runtimeRoot,
        stateRoot,
        env: mergedEnv,
        inventory: observedInventory,
        timeoutMs: args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
      });
      emitManagedRuntimeProgress(
        args.onProgress,
        'verifying_runtime_stopped',
        'Verifying runtime stopped',
        'Desktop confirmed that no matching local runtime process remains.',
      );
    }
  }
  let existingRuntime = await loadManagedRuntimeStartupFromStatus({
    executablePath: args.executablePath,
    stateRoot,
    env: mergedEnv,
    timeoutMs: runtimeAttachTimeoutMs,
  });
  if (!existingRuntime && runtimeProcessIntent === 'start' && observedInventory?.instances.length) {
    emitManagedRuntimeProgress(
      args.onProgress,
      'waiting_for_readiness',
      'Waiting for runtime readiness',
      'A verified local Runtime process is starting. Desktop is waiting for it to publish Runtime Service status.',
    );
    existingRuntime = await waitForManagedRuntimeStatusPublication({
      executablePath: args.executablePath,
      stateRoot,
      env: mergedEnv,
      probeTimeoutMs: runtimeAttachTimeoutMs,
      startupTimeoutMs: args.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS,
      signal: args.signal,
    });
  }
  throwIfRuntimeAborted(args.signal);
  if (existingRuntime) {
    assertRuntimePIDAlive(existingRuntime, { stdout: '', stderr: '' });
    emitManagedRuntimeProgress(
      args.onProgress,
      'waiting_for_readiness',
      'Checking runtime readiness',
      'Desktop found a verified current local Runtime and is checking whether it can open the Environment App.',
    );
    if (!runtimeServiceAllowsOpenAttempt(existingRuntime.runtime_service)) {
      assertRuntimeOpenable(existingRuntime, { stdout: '', stderr: '' });
    }
    emitFinalManagedRuntimeInventoryProgress(args.onProgress);
    await verifyManagedLocalRuntimeProcessIdentity({
      executablePath: args.executablePath,
      runtimeRoot,
      stateRoot,
      env: mergedEnv,
      startup: existingRuntime,
      runtimeProcessIntent,
      beforeInventory: observedInventory,
      inventoryTimeoutMs: runtimeInventoryTimeoutMs,
    });
    emitManagedRuntimeProgress(
      args.onProgress,
      'runtime_ready',
      'Runtime ready',
      'The local runtime is ready to open.',
    );
    return {
      kind: 'ready',
      managedRuntime: {
        child: null,
        startup: existingRuntime,
        reportDir: null,
        reportFile: null,
        attached: true,
        stop: inventoryStop ?? attachedStop(existingRuntime, args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS),
      },
      spawned: false,
    };
  }

  if (runtimeProcessIntent === 'start' && observedInventory && observedInventory.instances.length > 0) {
    throw readinessFailure(
      'Desktop found a live local runtime process, but its Runtime Service status is unavailable. Restart or update the runtime before opening it.',
      { stdout: '', stderr: '' },
    );
  }

  emitManagedRuntimeProgress(
    args.onProgress,
    'starting_runtime',
    'Starting runtime',
    'Desktop is launching the bundled Redeven runtime on this device.',
  );
  const reportDir = await fs.mkdtemp(path.join(args.tempRoot ?? os.tmpdir(), 'redeven-desktop-'));
  const reportFile = path.join(reportDir, 'startup-report.json');
  // Handshake files are temporary; retained process logs belong to diagnostics.
  const diagnosticsRoot = path.join(localEnvironmentStateLayout(mergedEnv, undefined, stateRoot).diagnosticsDir, 'desktop-runtime');
  await fs.mkdir(diagnosticsRoot, { recursive: true, mode: 0o700 });
  const logsDir = await fs.mkdtemp(path.join(diagnosticsRoot, 'launch-'));
  const stdoutLog = fsSync.openSync(path.join(logsDir, 'stdout.log'), 'ax', 0o600);
  let stderrLog: number | undefined;
  let child: SpawnedRuntimeProcess;
  try {
    stderrLog = fsSync.openSync(path.join(logsDir, 'stderr.log'), 'ax', 0o600);
    child = spawn(args.executablePath, [...args.runtimeArgs, '--startup-report-file', reportFile], {
      stdio: ['pipe', stdoutLog, stderrLog],
      detached: true,
      env: mergedEnv,
    }) as SpawnedRuntimeProcess;
  } finally {
    fsSync.closeSync(stdoutLog);
    if (stderrLog !== undefined) fsSync.closeSync(stderrLog);
  }
  let spawnError: Error | null = null;
  const recentLogs: RecentLogs = { stdout: '', stderr: '' };

  child.once('error', (error) => {
    spawnError = error instanceof Error ? error : new Error(String(error));
  });

  const offsets = { stdout: 0, stderr: 0 };
  const readLogs = () => {
    for (const stream of ['stdout', 'stderr'] as const) {
      const logPath = path.join(logsDir, `${stream}.log`);
      try {
        const fd = fsSync.openSync(logPath, fsSync.constants.O_RDONLY | fsSync.constants.O_NOFOLLOW);
        let chunk: string;
        try {
          const size = fsSync.fstatSync(fd).size;
          const start = Math.max(offsets[stream], size - 64 * 1024);
          if (start >= size) continue;
          const buffer = Buffer.alloc(size - start);
          const bytesRead = fsSync.readSync(fd, buffer, 0, buffer.length, start);
          offsets[stream] = start + bytesRead;
          chunk = buffer.subarray(0, bytesRead).toString('utf8');
        } finally { fsSync.closeSync(fd); }
        recentLogs[stream] = appendRecentLog(recentLogs[stream], chunk);
        args.onLog?.(stream, chunk);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          recentLogs.stderr = appendRecentLog(recentLogs.stderr, `Runtime log read failed: ${String(error)}\n`);
        }
      }
    }
  };
  const logWatcher = fsSync.watch(logsDir, { persistent: false }, readLogs);
  readLogs();
  child.once('exit', () => { readLogs(); logWatcher.close(); });
  child.once('error', () => logWatcher.close());

  const startupSecretsStdin = String(args.startupSecretsStdin ?? '');
  try {
    throwIfRuntimeAborted(args.signal);
    if (startupSecretsStdin !== '') {
      try {
        await writeStartupSecretsToStdin(child, startupSecretsStdin);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw readinessFailure(`Failed to send redeven Desktop startup secrets: ${message}`, recentLogs);
      }
    } else {
      child.stdin.end();
    }

    emitManagedRuntimeProgress(
      args.onProgress,
      'waiting_for_readiness',
      'Waiting for runtime readiness',
      'Redeven is starting locally and writing its startup report.',
    );
    const launchReport = await waitForLaunchReport(
      reportFile,
      child,
      args.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS,
      recentLogs,
      () => spawnError,
      args.signal,
    );

    if (launchReport.status === 'blocked') {
      await cleanupManagedRuntimeStartup({
        child,
        reportDir,
        stopTimeoutMs: args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
        reconcileInventory: inventoryStop,
      });
      return {
        kind: 'blocked',
        blocked: launchReport,
        spawned: true,
      };
    }

    const startup = launchReport.startup;
    if (launchReport.status === 'attached') {
      await cleanupManagedRuntimeStartup({
        child,
        reportDir,
        stopTimeoutMs: args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
      });
      const attachedStartup = startup;
      assertRuntimePIDAlive(attachedStartup, recentLogs);
      if (!runtimeServiceAllowsOpenAttempt(attachedStartup.runtime_service)) {
        assertRuntimeOpenable(attachedStartup, recentLogs);
      }
      emitFinalManagedRuntimeInventoryProgress(args.onProgress);
      await verifyManagedLocalRuntimeProcessIdentity({
        executablePath: args.executablePath,
        runtimeRoot,
        stateRoot,
        env: mergedEnv,
        startup: attachedStartup,
        runtimeProcessIntent,
        beforeInventory: observedInventory,
        inventoryTimeoutMs: runtimeInventoryTimeoutMs,
      });
      emitManagedRuntimeProgress(
        args.onProgress,
        'runtime_ready',
        'Runtime ready',
        'The local runtime is ready to open.',
      );
      return {
        kind: 'ready',
        managedRuntime: {
          child: null,
          startup: attachedStartup,
          reportDir: null,
          reportFile: null,
          attached: true,
          stop: inventoryStop ?? attachedStop(attachedStartup, args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS),
        },
        spawned: true,
      };
    }

    const launchSpawnError: Error | null = spawnError;
    if (launchSpawnError || child.exitCode !== null || child.signalCode) {
      throw readinessFailure(
        launchSpawnError
          ? `Start Runtime failed after reporting readiness: ${String(launchSpawnError)}`
          : 'Start Runtime did not complete because the runtime process exited after reporting readiness.',
        recentLogs,
      );
    }

    if (!runtimeServiceAllowsOpenAttempt(startup.runtime_service)) {
      assertRuntimeOpenable(startup, recentLogs);
    }
    const stableStartup = await waitForRuntimeProcessStability({
      startup,
      stabilityWindowMs: args.runtimeStabilityWindowMs ?? DEFAULT_RUNTIME_STABILITY_WINDOW_MS,
      pollIntervalMs: args.runtimeStabilityPollMs ?? DEFAULT_RUNTIME_STABILITY_POLL_MS,
      child,
      logs: recentLogs,
      getSpawnError: () => spawnError,
      signal: args.signal,
    });
    const verifiedStartup = await refreshManagedRuntimeStartupAfterLaunch({
      startup: stableStartup,
      executablePath: args.executablePath,
      stateRoot,
      env: mergedEnv,
      timeoutMs: runtimeAttachTimeoutMs,
    });
    emitFinalManagedRuntimeInventoryProgress(args.onProgress);
    await verifyManagedLocalRuntimeProcessIdentity({
      executablePath: args.executablePath,
      runtimeRoot,
      stateRoot,
      env: mergedEnv,
      startup: verifiedStartup,
      runtimeProcessIntent,
      beforeInventory: observedInventory,
      inventoryTimeoutMs: runtimeInventoryTimeoutMs,
    });
    emitManagedRuntimeProgress(
      args.onProgress,
      'runtime_ready',
      'Runtime ready',
      'The local runtime is ready to open.',
    );
    child.unref();
    return {
      kind: 'ready',
      managedRuntime: {
        child,
        startup: verifiedStartup,
        reportDir,
        reportFile,
        attached: false,
        stop: () => cleanupManagedRuntimeStartup({
          child,
          reportDir,
          stopTimeoutMs: args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
          reconcileInventory: inventoryStop,
        }),
      },
      spawned: true,
    };
  } catch (error) {
    if (error instanceof ManagedRuntimeStartupCleanupError) {
      throw error;
    }
    await cleanupManagedRuntimeStartup({
      child,
      reportDir,
      stopTimeoutMs: args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
      reconcileInventory: inventoryStop,
      cause: error,
    });
    throw error;
  }
}

export async function attachManagedRuntimeFromStatus(args: Readonly<{
  executablePath: string;
  runtimeRoot?: string;
  stateRoot?: string;
  env?: NodeJS.ProcessEnv;
  runtimeAttachTimeoutMs?: number;
  runtimeStartupTimeoutMs?: number;
  runtimeInventoryTimeoutMs?: number;
  stopTimeoutMs?: number;
}>): Promise<ManagedRuntime | null> {
  const env = sanitizeDesktopChildEnvironment({
    ...process.env,
    ...args.env,
  });
  const stateRoot = String(args.stateRoot ?? '').trim();
  const runtimeRoot = String(args.runtimeRoot ?? stateRoot).trim();
  const inventoryStop = stateRoot
    ? localManagedRuntimeStop({
        executablePath: args.executablePath,
        runtimeRoot,
        stateRoot,
        env,
        inventoryTimeoutMs: args.runtimeInventoryTimeoutMs ?? DEFAULT_RUNTIME_INVENTORY_TIMEOUT_MS,
        stopTimeoutMs: args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
      })
    : null;
  const inventory = stateRoot
    ? await inspectLocalManagedRuntimeProcesses({
        executablePath: args.executablePath,
        runtimeRoot,
        stateRoot,
        env,
        timeoutMs: args.runtimeInventoryTimeoutMs ?? DEFAULT_RUNTIME_INVENTORY_TIMEOUT_MS,
      })
    : null;
  if (inventory) {
    requireDesktopRuntimeProcessIdentity(inventory);
  }
  let startup = await loadManagedRuntimeStartupFromStatus({
    executablePath: args.executablePath,
    stateRoot: args.stateRoot,
    env,
    timeoutMs: args.runtimeAttachTimeoutMs ?? DEFAULT_RUNTIME_ATTACH_TIMEOUT_MS,
  });
  if (!startup && inventory && inventory.instances.length > 0) {
    startup = await waitForManagedRuntimeStatusPublication({
      executablePath: args.executablePath,
      stateRoot: args.stateRoot,
      env,
      probeTimeoutMs: args.runtimeAttachTimeoutMs ?? DEFAULT_RUNTIME_ATTACH_TIMEOUT_MS,
      startupTimeoutMs: args.runtimeStartupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS,
    });
  }
  if (!startup) {
    if (inventory && inventory.instances.length > 0) {
      throw new Error('Desktop found a live local runtime process, but its Runtime Service status is unavailable.');
    }
    return null;
  }
  // A persisted status report is not an ownership signal. With a state root,
  // only attach when the current process inventory confirms the same target is
  // still running; otherwise this may resurrect a dead bridge from an old run.
  if (stateRoot && (!inventory || inventory.instances.length === 0)) {
    return null;
  }
  if (inventory && (!desktopRuntimeProcessInventoryHasSingleUsable(inventory) || inventory.instances[0]?.pid !== startup.pid)) {
    throw new Error('The local Runtime status does not match its verified process identity. Refresh the environment and try again.');
  }
  return {
    child: null,
    startup,
    reportDir: null,
    reportFile: null,
    attached: true,
    stop: inventoryStop ?? attachedStop(startup, args.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS),
  };
}
