import * as childProcess from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import type { DesktopRuntimeHostAccess } from '../shared/desktopRuntimePlacement';
import { desktopSSHAuthority, type DesktopSSHHostAccessDetails } from '../shared/desktopSSH';
import type { DesktopFailureCode, DesktopFailureDiagnostic } from '../shared/desktopOperationFailure';
import {
  DesktopOperationFailureError,
  desktopOperationFailurePresentation,
  operationFailureFromUnknown,
} from './desktopOperationFailure';
import {
  DesktopHostCommandNotFoundError,
  desktopHostCommandEnvironment,
  isDesktopHostCommandNotFoundError,
  resolveDesktopHostCommand,
} from './desktopHostCommand';
import { sanitizeDesktopChildEnvironment } from './desktopProcessEnvironment';
import type {
  DesktopSSHTransportLease,
  DesktopSSHTransportManager,
} from './sshTransportManager';
import { DesktopSSHCommandTimeoutError, DesktopSSHTransportAuthenticationError, DesktopSSHTransportUnavailableError } from './sshTransportManager';

export type RuntimeHostCommandResult = Readonly<{
  stdout: string;
  stderr: string;
}>;

export const DEFAULT_RUNTIME_HOST_COMMAND_TIMEOUT_MS = 30_000;
export const DEFAULT_RUNTIME_HOST_TRANSFER_TIMEOUT_MS = 10 * 60_000;

export type RuntimeHostAccessExecutor = Readonly<{
  host_access: DesktopRuntimeHostAccess;
  run: (argv: readonly string[], options?: RuntimeHostCommandOptions) => Promise<RuntimeHostCommandResult>;
  stream?: (argv: readonly string[], options?: RuntimeHostCommandOptions) => Promise<RuntimeHostStreamingCommand>;
  release: () => Promise<void>;
}>;

export type RuntimeHostCommandOptions = Readonly<{
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdinData?: Buffer;
  signal?: AbortSignal;
  timeout_ms?: number;
  onStdinProgress?: (completedBytes: number, totalBytes: number) => void;
  onStderr?: (chunk: string) => void;
}>;

type SpawnedCommand = ChildProcessByStdio<Writable | null, Readable | null, Readable | null>;
type SpawnedStreamingCommand = ChildProcessByStdio<Writable, Readable, Readable>;
type RuntimeHostFailureContext = Readonly<{
  code?: DesktopFailureCode;
  title: string;
  summary: string;
  detail?: string;
  recoveryHint?: string;
  targetLabel?: string;
}>;
type SpawnPreparation = Readonly<{
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
}>;

export type RuntimeHostStreamingCommand = Readonly<{
  verifyTransport?: DesktopSSHTransportLease['verifyTransport'];
  transport_generation?: number;
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  closed: Promise<void>;
  kill: (signal?: NodeJS.Signals) => void;
}>;

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

function shellQuote(value: string): string {
  if (value === '') {
    return "''";
  }
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}

function sshRemoteCommand(argv: readonly string[]): string {
  return argv.map((part) => shellQuote(String(part ?? ''))).join(' ');
}

function sshRemoteEnvPrefix(env: NodeJS.ProcessEnv | undefined): string {
  const entries = Object.entries(env ?? {})
    .map(([key, value]) => [compact(key), value == null ? '' : String(value)] as const)
    .filter(([key]) => /^[A-Za-z_][A-Za-z0-9_]*$/u.test(key));
  if (entries.length === 0) {
    return '';
  }
  return `env ${entries.map(([key, value]) => `${key}=${shellQuote(value)}`).join(' ')} `;
}

function sshRemoteCommandWithEnv(argv: readonly string[], env: NodeJS.ProcessEnv | undefined): string {
  return `${sshRemoteEnvPrefix(env)}${sshRemoteCommand(argv)}`;
}

function wslGuestCommand(
  hostAccess: Extract<DesktopRuntimeHostAccess, Readonly<{ kind: 'wsl_host' }>>,
  argv: readonly string[],
  env: NodeJS.ProcessEnv | undefined,
): readonly string[] {
  const command = argv.map((part) => compact(part));
  if (command.length === 0 || command[0] === '') {
    throw new Error('Runtime host command argv must be non-empty.');
  }
  const guestEnvironment = Object.entries(env ?? {})
    .map(([key, value]) => [compact(key), value == null ? '' : String(value)] as const)
    .filter(([key]) => /^[A-Za-z_][A-Za-z0-9_]*$/u.test(key))
    .map(([key, value]) => `${key}=${value}`);
  return [
    '--distribution',
    hostAccess.distribution_name,
    '--user',
    hostAccess.linux_user,
    '--exec',
    ...(guestEnvironment.length > 0 ? ['env', ...guestEnvironment] : []),
    ...command,
  ];
}

function commandFailureDiagnostics(args: Readonly<{
  command: string;
  reason: string;
  stdout?: string;
  stderr?: string;
}>): readonly DesktopFailureDiagnostic[] {
  return [
    {
      channel: 'process_exit',
      label: 'Process exit',
      text: args.reason,
    },
    {
      channel: 'command',
      label: 'Command',
      text: args.command,
    },
    {
      channel: 'stdout',
      label: 'Command stdout',
      text: compact(args.stdout),
    },
    {
      channel: 'stderr',
      label: 'Command stderr',
      text: compact(args.stderr),
    },
  ].filter((item) => item.text !== '');
}

function runtimeHostCommandFailure(
  context: RuntimeHostFailureContext,
  args: Readonly<{
    command: string;
    reason: string;
    code?: DesktopFailureCode;
    stdout?: string;
    stderr?: string;
    cause?: unknown;
  }>,
): DesktopOperationFailureError {
  return new DesktopOperationFailureError(desktopOperationFailurePresentation({
    code: args.code ?? context.code ?? 'runtime_host_command_failed',
    title: context.title,
    summary: context.summary,
    detail: context.detail,
    recoveryHint: context.recoveryHint,
    targetLabel: context.targetLabel,
    diagnostics: commandFailureDiagnostics(args),
  }), { cause: args.cause });
}

// IMPORTANT: Host command stdout/stderr are diagnostics. Runtime host access
// must not splice command output into Error.message for UI-facing paths.

function mergedProcessEnvironment(options: RuntimeHostCommandOptions): NodeJS.ProcessEnv {
  return sanitizeDesktopChildEnvironment({
    ...process.env,
    ...options.env,
  });
}

function prepareSpawnCommand(
  command: string,
  args: readonly string[],
  options: RuntimeHostCommandOptions,
): SpawnPreparation {
  const baseEnv = mergedProcessEnvironment(options);
  const resolution = resolveDesktopHostCommand(command, { env: baseEnv });
  return {
    command: resolution.command,
    args,
    env: desktopHostCommandEnvironment(baseEnv),
  };
}

function commandSpawnError(command: string, error: unknown): Error {
  const nodeError = error && typeof error === 'object'
    ? error as NodeJS.ErrnoException
    : null;
  if (nodeError?.code === 'ENOENT') {
    return new DesktopHostCommandNotFoundError(command, []);
  }
  return error instanceof Error ? error : new Error(String(error));
}

function rejectSpawnError(
  reject: (reason?: unknown) => void,
  failureContext: RuntimeHostFailureContext,
  command: string,
  error: unknown,
  output: Readonly<{
    stdout?: string;
    stderr?: string;
  }> = {},
): void {
  const spawnError = commandSpawnError(command, error);
  if (isDesktopHostCommandNotFoundError(spawnError)) {
    reject(spawnError);
    return;
  }
  reject(runtimeHostCommandFailure(failureContext, {
    command,
    reason: spawnError.message,
    stdout: output.stdout,
    stderr: output.stderr,
    cause: spawnError,
  }));
}

function spawnCommand(
  command: string,
  args: readonly string[],
  options: RuntimeHostCommandOptions,
  failureContext: RuntimeHostFailureContext,
): Promise<RuntimeHostCommandResult> {
  if (compact(command) === '') {
    return Promise.reject(new Error('Runtime host command argv must be non-empty.'));
  }
  let prepared: SpawnPreparation;
  try {
    prepared = prepareSpawnCommand(command, args, options);
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(prepared.command, prepared.args, {
      cwd: compact(options.cwd) || undefined,
      env: prepared.env,
      stdio: [options.stdinData ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      signal: options.signal,
    }) as SpawnedCommand;
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timeoutMs = Number(options.timeout_ms);
    const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => {
          if (settled) return;
          settled = true;
          child.kill('SIGTERM');
          reject(runtimeHostCommandFailure(failureContext, {
            command,
            reason: `timed out after ${Math.floor(timeoutMs)} ms`,
            code: 'runtime_host_command_timeout',
            stdout,
            stderr,
          }));
        }, timeoutMs)
      : undefined;
    const clearCommandTimeout = () => {
      if (timeout) clearTimeout(timeout);
    };

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
      options.onStderr?.(chunk);
    });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearCommandTimeout();
      rejectSpawnError(reject, failureContext, command, error, { stdout, stderr });
    });
    if (options.stdinData && child.stdin) {
      if (!options.onStdinProgress) child.stdin.end(options.stdinData);
      else {
        const data = options.stdinData;
        let offset = 0;
        const failInput = (error: Error) => {
          if (settled) return;
          settled = true;
          clearCommandTimeout();
          child.kill('SIGTERM');
          rejectSpawnError(reject, failureContext, command, error, { stdout, stderr });
        };
        options.onStdinProgress(0, data.length);
        const writeNext = () => {
          if (settled) return;
          if (offset === data.length) { child.stdin?.end(); return; }
          const end = Math.min(offset + 256 * 1024, data.length);
          child.stdin?.write(data.subarray(offset, end), error => {
            if (settled) return;
            if (error) { failInput(error); return; }
            offset = end;
            options.onStdinProgress?.(offset, data.length);
            writeNext();
          });
        };
        child.stdin.once('error', failInput);
        writeNext();
      }
    }
    child.once('close', (exitCode, closeSignal) => {
      if (settled) return;
      settled = true;
      clearCommandTimeout();
      if (exitCode === 0 && !closeSignal) {
        resolve({ stdout, stderr });
        return;
      }
      const reason = closeSignal ? `signal ${closeSignal}` : `exit code ${exitCode ?? 'unknown'}`;
      reject(runtimeHostCommandFailure(failureContext, {
        command,
        reason,
        stdout,
        stderr,
      }));
    });
  });
}

function spawnStreamingCommand(
  command: string,
  args: readonly string[],
  options: RuntimeHostCommandOptions,
  failureContext: RuntimeHostFailureContext,
): RuntimeHostStreamingCommand {
  if (compact(command) === '') {
    throw new Error('Runtime host command argv must be non-empty.');
  }
  const prepared = prepareSpawnCommand(command, args, options);
  const child = childProcess.spawn(prepared.command, prepared.args, {
    cwd: compact(options.cwd) || undefined,
    env: prepared.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    signal: options.signal,
  }) as SpawnedStreamingCommand;
  let settled = false;
  let timedOut = false;
  let stderr = '';
  const timeoutMs = Number(options.timeout_ms);
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => {
          if (settled) return;
          timedOut = true;
          child.kill('SIGTERM');
      }, timeoutMs)
      : undefined;
  // stdout is the caller-owned streaming protocol channel. Do not decode or
  // observe it here: a data listener would consume bridge frames, and UTF-8
  // decoding would corrupt their binary length prefix.
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr += chunk; });
  const closed = new Promise<void>((resolve, reject) => {
    child.once('error', (error) => {
      if (timedOut) {
        settled = true;
        if (timeout) clearTimeout(timeout);
        reject(runtimeHostCommandFailure(failureContext, {
          command,
          reason: `timed out after ${Math.floor(timeoutMs)} ms`,
          code: 'runtime_host_command_timeout',
          stderr,
        }));
        return;
      }
      settled = true;
      if (timeout) clearTimeout(timeout);
      rejectSpawnError(reject, failureContext, command, error);
    });
    child.once('close', (exitCode, closeSignal) => {
      if (timedOut) {
        settled = true;
        if (timeout) clearTimeout(timeout);
        reject(runtimeHostCommandFailure(failureContext, {
          command,
          reason: `timed out after ${Math.floor(timeoutMs)} ms`,
          code: 'runtime_host_command_timeout',
          stderr,
        }));
        return;
      }
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (exitCode === 0 && !closeSignal) {
        resolve();
        return;
      }
      const reason = closeSignal ? `signal ${closeSignal}` : `exit code ${exitCode ?? 'unknown'}`;
      reject(runtimeHostCommandFailure(failureContext, {
        command,
        reason,
      }));
    });
  });
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    closed,
    kill: (signal = 'SIGTERM') => {
      child.kill(signal);
    },
  };
}

export function createLocalRuntimeHostExecutor(): RuntimeHostAccessExecutor {
  return {
    host_access: { kind: 'local_host' },
    run: async (argv, options = {}) => {
      if (argv.length === 0) {
        throw new Error('Runtime host command argv must be non-empty.');
      }
      const [command, ...args] = argv.map((part) => compact(part));
      return spawnCommand(command!, args, {
        ...options,
        timeout_ms: options.timeout_ms ?? DEFAULT_RUNTIME_HOST_COMMAND_TIMEOUT_MS,
      }, {
        title: 'Runtime Host Command Failed',
        summary: 'Desktop could not run the runtime host command on this device.',
        detail: 'The local command did not complete successfully.',
        targetLabel: 'Local Host',
      });
    },
    stream: async (argv, options = {}) => spawnLocalRuntimeHostCommand(argv, options),
    release: async () => undefined,
  };
}

export function createWSLRuntimeHostExecutor(
  hostAccess: Extract<DesktopRuntimeHostAccess, Readonly<{ kind: 'wsl_host' }>>,
  options: Readonly<{
    wslBinary?: string;
  }> = {},
): RuntimeHostAccessExecutor {
  const wslBinary = compact(options.wslBinary) || 'wsl';
  const targetLabel = `${hostAccess.distribution_name} (${hostAccess.linux_user})`;
  const failureContext: RuntimeHostFailureContext = {
    title: 'WSL Host Command Failed',
    summary: `WSL command in "${targetLabel}" failed.`,
    detail: 'Desktop could not run the requested Runtime management command in this WSL distribution.',
    recoveryHint: 'Open the distribution once to finish Linux user setup, confirm it uses WSL 2, then retry.',
    targetLabel,
  };
  return {
    host_access: hostAccess,
    run: async (argv, commandOptions = {}) => spawnCommand(
      wslBinary,
      wslGuestCommand(hostAccess, argv, commandOptions.env),
      {
        ...commandOptions,
        env: undefined,
        timeout_ms: commandOptions.timeout_ms ?? DEFAULT_RUNTIME_HOST_COMMAND_TIMEOUT_MS,
      },
      failureContext,
    ),
    stream: async (argv, commandOptions = {}) => spawnStreamingCommand(
      wslBinary,
      wslGuestCommand(hostAccess, argv, commandOptions.env),
      {
        ...commandOptions,
        env: undefined,
      },
      failureContext,
    ),
    release: async () => undefined,
  };
}

export function spawnLocalRuntimeHostCommand(
  argv: readonly string[],
  options: RuntimeHostCommandOptions = {},
): RuntimeHostStreamingCommand {
  if (argv.length === 0) {
    throw new Error('Runtime host command argv must be non-empty.');
  }
  const [command, ...args] = argv.map((part) => compact(part));
  return spawnStreamingCommand(command!, args, options, {
    title: 'Runtime Host Command Failed',
    summary: 'Desktop could not run the runtime host command on this device.',
    detail: 'The local streaming command did not complete successfully.',
    targetLabel: 'Local Host',
  });
}

export async function spawnWSLRuntimeHostCommand(
  hostAccess: Extract<DesktopRuntimeHostAccess, Readonly<{ kind: 'wsl_host' }>>,
  argv: readonly string[],
  options: RuntimeHostCommandOptions = {},
): Promise<RuntimeHostStreamingCommand> {
  const executor = createWSLRuntimeHostExecutor(hostAccess);
  const stream = executor.stream;
  if (!stream) {
    throw new Error('WSL Runtime host streaming is unavailable.');
  }
  return stream(argv, options);
}

export function createSSHRuntimeHostExecutor(
  transportManager: DesktopSSHTransportManager,
  ssh: DesktopSSHHostAccessDetails,
  options: Readonly<{
    sshBinary?: string;
    sshPassword?: string;
    credentialScope: string;
  }>,
): RuntimeHostAccessExecutor {
  let leaseTask: Promise<DesktopSSHTransportLease> | null = null;
  let released = false;
  const acquireLease = async (signal?: AbortSignal): Promise<DesktopSSHTransportLease> => {
    if (released) {
      throw new Error('SSH runtime host executor has been released.');
    }
    if (!leaseTask) {
      leaseTask = transportManager.acquire({
        target: ssh,
        credentialScope: options.credentialScope,
        sshPassword: options.sshPassword,
        sshBinary: options.sshBinary,
        signal,
      }).catch((error: unknown) => {
        if (signal?.aborted) throw error;
        const targetLabel = desktopSSHAuthority(ssh);
        const stderr = error instanceof DesktopSSHTransportUnavailableError || error instanceof DesktopSSHCommandTimeoutError
          ? compact(error.stderr) : '';
        const failure = desktopOperationFailurePresentation({
          code: 'ssh_connection_failed',
          title: 'SSH Connection Failed', titleKey: 'progress.sshConnectionFailedTitle',
          summary: `SSH connection to "${targetLabel}" failed.`, summaryKey: 'progress.sshConnectionFailedSummary',
          recoveryHintKey: 'progress.sshConnectionInterruptedRecoveryHint',
          targetLabel,
          diagnostics: stderr ? [{ channel: 'ssh_stderr', label: 'SSH stderr', text: stderr }] : [{
            channel: 'ssh_transport', label: 'SSH transport', text: error instanceof Error ? error.message : String(error),
          }],
        });
        throw new DesktopOperationFailureError(error instanceof DesktopSSHTransportAuthenticationError
          ? operationFailureFromUnknown(error, failure) : failure, { cause: error });
      });
    }
    return leaseTask;
  };
  return {
    host_access: { kind: 'ssh_host', ssh },
    run: async (argv, commandOptions = {}) => {
      if (argv.length === 0) {
        throw new Error('Runtime host command argv must be non-empty.');
      }
      const targetLabel = desktopSSHAuthority(ssh);
      try {
        const lease = await acquireLease(commandOptions.signal);
        const result = await lease.run(sshRemoteCommandWithEnv(argv, commandOptions.env), {
          stdinData: commandOptions.stdinData,
          signal: commandOptions.signal,
          timeout_ms: commandOptions.timeout_ms ?? DEFAULT_RUNTIME_HOST_COMMAND_TIMEOUT_MS,
          ...(commandOptions.onStdinProgress ? {
            onStdinProgress: commandOptions.onStdinProgress,
            stdin_progress_timeout_ms: commandOptions.timeout_ms ?? DEFAULT_RUNTIME_HOST_TRANSFER_TIMEOUT_MS,
          } : {}),
          onStderr: commandOptions.onStderr,
        });
        if (result.exit_code === 0 && !result.signal) {
          return { stdout: result.stdout, stderr: result.stderr };
        }
        throw runtimeHostCommandFailure({
          title: 'SSH Host Command Failed',
          summary: `SSH command on "${targetLabel}" failed.`,
          detail: 'Desktop could not run the requested runtime management command on this SSH host.',
          recoveryHint: 'Check the SSH host, ~/.ssh/config alias, VPN, network connection, and authentication method.',
          targetLabel,
        }, {
          command: argv.join(' '),
          reason: result.signal ? `signal ${result.signal}` : `exit code ${result.exit_code ?? 'unknown'}`,
          stdout: result.stdout,
          stderr: result.stderr,
        });
      } catch (error) {
        if (error instanceof DesktopOperationFailureError) {
          throw error;
        }
        if (error instanceof DesktopSSHCommandTimeoutError) {
          throw runtimeHostCommandFailure({
            title: 'SSH Host Command Timed Out',
            summary: `SSH command on "${targetLabel}" timed out.`,
            detail: 'Desktop stopped waiting for the runtime management command so the operation can be retried safely.',
            recoveryHint: 'Retry the operation after checking the SSH host and network connection.',
            targetLabel,
          }, {
            command: argv.join(' '),
            reason: error.message,
            code: 'runtime_host_command_timeout',
            stdout: error.stdout,
            stderr: error.stderr,
            cause: error,
          });
        }
        throw runtimeHostCommandFailure({
          title: 'SSH Host Command Failed',
          summary: `SSH command on "${targetLabel}" failed.`,
          detail: 'Desktop could not run the requested runtime management command on this SSH host.',
          recoveryHint: 'Check the SSH host, ~/.ssh/config alias, VPN, network connection, and authentication method.',
          targetLabel,
        }, {
          command: argv.join(' '),
          reason: error instanceof Error ? error.message : String(error),
          cause: error,
        });
      }
    },
    stream: async (argv, commandOptions = {}) => spawnSSHRuntimeHostCommand(
      transportManager,
      ssh,
      argv,
      {
        ...commandOptions,
        sshBinary: options.sshBinary,
        sshPassword: options.sshPassword,
        credentialScope: options.credentialScope,
      },
    ),
    release: async () => {
      if (released) {
        return;
      }
      released = true;
      await leaseTask?.then((lease) => lease.release()).catch(() => undefined);
    },
  };
}

export async function spawnSSHRuntimeHostCommand(
  transportManager: DesktopSSHTransportManager,
  ssh: DesktopSSHHostAccessDetails,
  argv: readonly string[],
  options: RuntimeHostCommandOptions & Readonly<{
    sshBinary?: string;
    sshPassword?: string;
    credentialScope: string;
  }>,
): Promise<RuntimeHostStreamingCommand> {
  if (argv.length === 0) {
    throw new Error('Runtime host command argv must be non-empty.');
  }
  const targetLabel = desktopSSHAuthority(ssh);
  const lease = await transportManager.acquire({
    target: ssh,
    credentialScope: options.credentialScope,
    sshPassword: options.sshPassword,
    sshBinary: options.sshBinary,
    persistent: true,
    signal: options.signal,
  });
  let command: ReturnType<DesktopSSHTransportLease['stream']>;
  try {
    command = lease.stream(sshRemoteCommandWithEnv(argv, options.env), {
      signal: options.signal,
      timeout_ms: options.timeout_ms,
    });
  } catch (error) {
    await lease.release();
    throw runtimeHostCommandFailure({
      title: 'SSH Host Command Failed',
      summary: `SSH command on "${targetLabel}" failed.`,
      detail: 'Desktop could not keep the requested runtime management stream open on this SSH host.',
      recoveryHint: 'Check the SSH host, ~/.ssh/config alias, VPN, network connection, and authentication method.',
      targetLabel,
    }, {
      command: argv.join(' '),
      reason: error instanceof Error ? error.message : String(error),
      cause: error,
    });
  }
  const closed = command.closed.catch((error) => {
    if (error instanceof DesktopSSHCommandTimeoutError) {
      throw runtimeHostCommandFailure({
        title: 'SSH Host Command Timed Out',
        summary: `SSH command on "${targetLabel}" timed out.`,
        detail: 'Desktop stopped waiting for the runtime management stream so the operation can be retried safely.',
        recoveryHint: 'Retry the operation after checking the SSH host and network connection.',
        targetLabel,
      }, {
        command: argv.join(' '),
        reason: error.message,
        code: 'runtime_host_command_timeout',
        cause: error,
      });
    }
    throw error;
  }).finally(() => lease.release());
  return {
    stdin: command.stdin,
    stdout: command.stdout,
    stderr: command.stderr,
    closed,
    kill: command.kill,
    verifyTransport: lease.verifyTransport,
    transport_generation: lease.generation,
  };
}
