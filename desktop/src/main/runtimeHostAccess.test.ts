import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';
import { createDesktopI18n } from '../shared/i18n';
import { buildWelcomeOperationFailureDisplay } from '../welcome/operationFailureDisplay';

import {
  createLocalRuntimeHostExecutor,
  createSSHRuntimeHostExecutor,
  createWSLRuntimeHostExecutor,
} from './runtimeHostAccess';
import { DesktopOperationFailureError } from './desktopOperationFailure';
import { DesktopSSHTransportAuthenticationError, DesktopSSHTransportUnavailableError, type DesktopSSHTransportManager } from './sshTransportManager';

function fakeTransportManager(
  run: (command: string, options?: Readonly<{ stdinData?: Buffer }>) => Promise<Readonly<{
    exit_code: number | null;
    signal: NodeJS.Signals | null;
    stdout: string;
    stderr: string;
  }>> = async () => ({ exit_code: 0, signal: null, stdout: '', stderr: '' }),
) {
  const runMock = vi.fn(run);
  const release = vi.fn(async () => undefined);
  const acquire = vi.fn(async (input) => ({
    generation: 1,
    verifyTransport: vi.fn(async () => 'healthy' as const),
    target: input.target,
    run: runMock,
    stream: vi.fn(),
    release,
  }));
  return {
    manager: { acquire, dispose: vi.fn(async () => undefined) } as DesktopSSHTransportManager,
    acquire,
    run: runMock,
    release,
  };
}

describe('runtimeHostAccess', () => {
  it('describes local host access without placement details', () => {
    expect(createLocalRuntimeHostExecutor().host_access).toEqual({ kind: 'local_host' });
  });

  it('describes SSH host access separately from runtime placement', () => {
    const transport = fakeTransportManager();
    const executor = createSSHRuntimeHostExecutor(transport.manager, {
      ssh_destination: 'devbox',
      ssh_port: 2222,
      auth_mode: 'key_agent',
      connect_timeout_seconds: 15,
    }, { credentialScope: 'environment-a' });

    expect(executor.host_access).toMatchObject({
      kind: 'ssh_host',
      ssh: {
        ssh_destination: 'devbox',
        ssh_port: 2222,
      },
    });
  });

  it('passes WSL identity and guest commands as argv without shell interpolation', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-wsl-host-test-'));
    const outputPath = path.join(tempDir, 'argv.txt');
    const wslPath = path.join(tempDir, 'wsl-test');
    await fs.writeFile(wslPath, [
      '#!/bin/sh',
      `printf '%s\\n' "$@" > '${outputPath}'`,
    ].join('\n'), { mode: 0o755 });
    const executor = createWSLRuntimeHostExecutor({
      kind: 'wsl_host',
      distribution_name: 'Ubuntu 24.04; echo unsafe',
      linux_user: 'dev user',
    }, { wslBinary: wslPath });

    await executor.run(['redeven', '', 'desktop-bridge'], {
      env: {
        REDEVEN_TEST_CONTEXT: 'value with spaces',
        'BAD-NAME': 'ignored',
      },
    });

    expect((await fs.readFile(outputPath, 'utf8')).trim().split('\n')).toEqual([
      '--distribution',
      'Ubuntu 24.04; echo unsafe',
      '--user',
      'dev user',
      '--exec',
      'env',
      'REDEVEN_TEST_CONTEXT=value with spaces',
      'redeven',
      '',
      'desktop-bridge',
    ]);
  });

  it('surfaces missing local host commands as structured command-not-found errors', async () => {
    await expect(createLocalRuntimeHostExecutor().run([
      'redeven-missing-host-command-for-test',
    ], {
      env: { PATH: '' },
    })).rejects.toMatchObject({
      name: 'DesktopHostCommandNotFoundError',
      command_name: 'redeven-missing-host-command-for-test',
      message: 'redeven-missing-host-command-for-test was not found. Install it or make it available to Redeven Desktop, then try again.',
    });
  });

  it('preserves empty positional arguments for local host commands', async () => {
    const result = await createLocalRuntimeHostExecutor().run([
      process.execPath,
      '-e',
      'process.stdout.write(JSON.stringify(process.argv.slice(1)))',
      '',
      'session-token',
    ]);

    expect(JSON.parse(result.stdout)).toEqual(['', 'session-token']);
  });

  it('fails a local host command that does not return before its deadline', async () => {
    await expect(createLocalRuntimeHostExecutor().run([
      process.execPath,
      '-e',
      'setTimeout(() => {}, 60_000)',
    ], { timeout_ms: 20 })).rejects.toMatchObject({
      name: 'DesktopOperationFailureError',
      presentation: expect.objectContaining({
        diagnostics: expect.arrayContaining([
          expect.objectContaining({ text: expect.stringContaining('timed out after 20 ms') }),
        ]),
      }),
    });
  });

  it('cancels a local host command through the same bounded process path', async () => {
    const controller = new AbortController();
    const command = createLocalRuntimeHostExecutor().run([
      process.execPath,
      '-e',
      'setTimeout(() => {}, 60_000)',
    ], { signal: controller.signal, timeout_ms: 10_000 });
    controller.abort(new DOMException('cancel test', 'AbortError'));
    await expect(command).rejects.toBeInstanceOf(DesktopOperationFailureError);
  });

  it('bounds a local streaming host command only when a timeout is requested', async () => {
    const executor = createLocalRuntimeHostExecutor();
    const command = await executor.stream?.([
      process.execPath,
      '-e',
      'setTimeout(() => {}, 60_000)',
    ], { timeout_ms: 20 });
    await expect(command?.closed).rejects.toMatchObject({
      name: 'DesktopOperationFailureError',
      presentation: expect.objectContaining({
        code: 'runtime_host_command_timeout',
      }),
    });
  });

  it('preserves binary stdout for the HTTP/2 transport consumer', async () => {
    const encoded = Buffer.alloc(0xae, 0x80);
    const command = await createLocalRuntimeHostExecutor().stream?.([
      process.execPath,
      '-e',
      'process.stdout.write(Buffer.from(process.argv[1], "base64"))',
      encoded.toString('base64'),
    ]);
    expect(command).toBeDefined();

    const chunks: Buffer[] = [];
    for await (const chunk of command!.stdout) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    await command!.closed;

    expect(Buffer.concat(chunks)).toEqual(Buffer.alloc(0xae, 0x80));
  });

  it('passes explicit bridge environment variables to the remote SSH command', async () => {
    const transport = fakeTransportManager();
    const executor = createSSHRuntimeHostExecutor(transport.manager, {
      ssh_destination: 'devbox',
      ssh_port: null,
      auth_mode: 'key_agent',
      connect_timeout_seconds: 15,
    }, { credentialScope: 'environment-a' });
    await executor.run(['docker', 'exec', '-i', 'dev', 'redeven', 'desktop-bridge'], {
      env: {
        REDEVEN_TEST_CONTEXT: 'desktop-test',
        'BAD-NAME': 'ignored',
      },
    });
    const remoteCommand = transport.run.mock.calls[0]?.[0] ?? '';
    expect(remoteCommand).toBe(
      "env REDEVEN_TEST_CONTEXT='desktop-test' 'docker' 'exec' '-i' 'dev' 'redeven' 'desktop-bridge'",
    );
    expect(remoteCommand).not.toContain('-L');
    expect(remoteCommand).not.toContain('ExitOnForwardFailure');
    await executor.release();
  });

  it('uses a locally supplied SSH password through askpass without sending it in argv', async () => {
    const transport = fakeTransportManager();
    const executor = createSSHRuntimeHostExecutor(transport.manager, {
      ssh_destination: 'devbox',
      ssh_port: null,
      auth_mode: 'password',
      connect_timeout_seconds: 15,
    }, {
      sshPassword: 'stored-secret',
      credentialScope: 'saved-environment-a',
    });
    await executor.run(['true']);

    expect(transport.acquire).toHaveBeenCalledWith(expect.objectContaining({
      credentialScope: 'saved-environment-a',
      sshPassword: 'stored-secret',
    }));
    expect(transport.run.mock.calls[0]?.[0]).not.toContain('stored-secret');
    await executor.release();
  });

  it('streams stdin data through local and SSH host executors', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'redeven-host-stdin-test-'));
    const localOut = path.join(tempDir, 'local.bin');
    await createLocalRuntimeHostExecutor().run([
      process.execPath,
      '-e',
      "const fs=require('node:fs');const chunks=[];process.stdin.on('data',c=>chunks.push(c));process.stdin.on('end',()=>fs.writeFileSync(process.env.REDEVEN_TEST_OUTPUT_PATH, Buffer.concat(chunks)));",
    ], {
      env: {
        REDEVEN_TEST_OUTPUT_PATH: localOut,
      },
      stdinData: Buffer.from('local-archive'),
    });
    expect(await fs.readFile(localOut, 'utf8')).toBe('local-archive');

    let sshArchive = '';
    const transport = fakeTransportManager(async (_command, options) => {
      sshArchive = options?.stdinData?.toString('utf8') ?? '';
      return { exit_code: 0, signal: null, stdout: '', stderr: '' };
    });
    const executor = createSSHRuntimeHostExecutor(transport.manager, {
      ssh_destination: 'devbox',
      ssh_port: null,
      auth_mode: 'key_agent',
      connect_timeout_seconds: 15,
    }, { credentialScope: 'environment-a' });
    await executor.run(['docker', 'exec', '-i', 'dev', 'sh'], {
      stdinData: Buffer.from('ssh-archive'),
    });
    expect(sshArchive).toBe('ssh-archive');
    await executor.release();
  });

  it.each([
    [new DesktopSSHTransportUnavailableError('Control socket not ready.', 'ssh: connect to host devbox port 22: Operation timed out'), 'ssh_connection_failed'],
    [new DesktopSSHTransportAuthenticationError('Control socket not ready.', 'Permission denied (publickey).'), 'ssh_authentication_failed'],
  ] as const)('reports the SSH cause without presenting an unexecuted command: %s', async (error, code) => {
    const transport = fakeTransportManager();
    transport.acquire.mockRejectedValueOnce(error);
    const executor = createSSHRuntimeHostExecutor(transport.manager, {
      ssh_destination: 'devbox', ssh_port: null, auth_mode: 'key_agent', connect_timeout_seconds: 15,
    }, { credentialScope: 'environment-a' });
    try {
      const failure = await executor.run(['sh', '-c', 'never-executed']).catch((cause: unknown) => {
        if (!(cause instanceof DesktopOperationFailureError)) throw cause;
        return cause.presentation;
      });
      if (!('code' in failure)) throw new Error('Expected an SSH failure');
      expect(failure).toMatchObject({ code, target_label: 'devbox' });
      const display = buildWelcomeOperationFailureDisplay({ i18n: createDesktopI18n('zh-CN'), failure, fallback_title: 'Failure' });
      expect(display.summary).toContain('devbox');
      expect(display.recovery_hint).toBeTruthy();
      expect(display.diagnostics).toEqual([expect.objectContaining({ channel: 'ssh_stderr', text: error.stderr })]);
      expect(JSON.stringify(display)).not.toContain('never-executed');
      expect(transport.run).not.toHaveBeenCalled();
    } finally {
      await executor.release();
    }
  });

  it('keeps SSH host command stderr as diagnostics instead of the visible summary', async () => {
    const transport = fakeTransportManager(async () => ({
      exit_code: 255,
      signal: null,
      stdout: '',
      stderr: 'ssh: Could not resolve hostname dify\n',
    }));
    const executor = createSSHRuntimeHostExecutor(transport.manager, {
      ssh_destination: 'dify',
      ssh_port: null,
      auth_mode: 'key_agent',
      connect_timeout_seconds: 15,
    }, { credentialScope: 'environment-dify' });

    try {
      await executor.run(['docker', 'ps']);
      throw new Error('expected host command failure');
    } catch (error) {
      expect(error).toBeInstanceOf(DesktopOperationFailureError);
      const failure = (error as DesktopOperationFailureError).presentation;
      expect(failure.summary).toBe('SSH command on "dify" failed.');
      expect(failure.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          channel: 'stderr',
          text: 'ssh: Could not resolve hostname dify',
        }),
      ]));
    } finally {
      await executor.release();
    }
  });
});
