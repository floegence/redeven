import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import {
  DefaultDesktopSSHTransportManager,
  DesktopSSHTransportAuthenticationError,
  DesktopSSHTransportInterruptedError,
} from './sshTransportManager';

type FakeProcess = EventEmitter & {
  stdin: Writable | null;
  stdout: PassThrough | null;
  stderr: PassThrough;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  kill: ReturnType<typeof vi.fn<(signal?: NodeJS.Signals) => boolean>>;
};

function fakeProcess(options: Readonly<{ longLived?: boolean; stdout?: string; stderr?: string; exitCode?: number }> = {}): FakeProcess {
  const process = new EventEmitter() as FakeProcess;
  process.stdin = new PassThrough();
  process.stdout = new PassThrough();
  process.stderr = new PassThrough();
  process.exitCode = null;
  process.signalCode = null;
  const close = (exitCode: number | null, signal: NodeJS.Signals | null) => {
    if (process.exitCode !== null || process.signalCode) return;
    process.exitCode = exitCode;
    process.signalCode = signal;
    process.stdout?.end();
    process.stderr.end();
    process.emit('close', exitCode, signal);
  };
  process.kill = vi.fn((signal: NodeJS.Signals = 'SIGTERM') => {
    close(null, signal);
    return true;
  });
  if (!options.longLived) {
    queueMicrotask(() => {
      if (options.stdout) process.stdout?.write(options.stdout);
      if (options.stderr) process.stderr.write(options.stderr);
      close(options.exitCode ?? 0, null);
    });
  }
  return process;
}

function target(authMode: 'key_agent' | 'password' = 'key_agent') {
  return {
    ssh_destination: 'devbox',
    ssh_port: 22,
    auth_mode: authMode,
    connect_timeout_seconds: 15,
  } as const;
}

function managerFixture() {
  const masters: FakeProcess[] = [];
  const calls: string[][] = [];
  const spawnProcess = vi.fn((_command: string, args: readonly string[]) => {
    calls.push([...args]);
    if (args.includes('-M')) {
      const master = fakeProcess({ longLived: true });
      masters.push(master);
      return master;
    }
    if (args.includes('-O')) {
      return fakeProcess({ exitCode: masters.at(-1)?.exitCode === null ? 0 : 255 });
    }
    return fakeProcess({ stdout: 'ok\n' });
  });
  const rm = vi.fn(async () => undefined);
  const manager = new DefaultDesktopSSHTransportManager({
    platform: 'darwin',
    idleCloseMs: 90_000,
    readyPollMs: 1,
    dependencies: {
      spawnProcess: spawnProcess as never,
      mkdtemp: vi.fn(async () => `/tmp/transport-${masters.length}`) as never,
      writeFile: vi.fn(async () => undefined) as never,
      rm: rm as never,
    },
  });
  return { manager, masters, calls, spawnProcess, rm };
}

function windowsManagerFixture() {
  const calls: Array<{ args: readonly string[]; options: import('node:child_process').SpawnOptions }> = [];
  const spawnProcess = vi.fn((_command: string, args: readonly string[], options: import('node:child_process').SpawnOptions) => {
    calls.push({ args, options });
    return fakeProcess({ stdout: 'ok\n' });
  });
  const manager = new DefaultDesktopSSHTransportManager({
    platform: 'win32',
    windowsAskPassExecutable: 'C:\\Redeven\\native\\redeven-ssh-askpass.exe',
    dependencies: {
      spawnProcess: spawnProcess as never,
      mkdtemp: vi.fn(async () => 'C:\\Temp\\transport') as never,
      writeFile: vi.fn(async () => undefined) as never,
      rm: vi.fn(async () => undefined) as never,
    },
  });
  return { manager, calls, spawnProcess };
}

describe('SSH package upload deadlines', () => {
  it.each(['reported failure', 'clean exit', 'stalled exit'])('handles a broken upload pipe followed by a %s', async scenario => {
    vi.useFakeTimers();
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'upload' });
      const child = fakeProcess({ longLived: true });
      fixture.spawnProcess.mockImplementationOnce(() => child);
      const transfer = lease.run('cat > package', {
        stdinData: Buffer.alloc(512 * 1024), stdin_progress_timeout_ms: 30_000,
      });
      const error = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
      child.stdin?.emit('error', error);
      if (scenario === 'reported failure') {
        child.stderr.write('write failed');
        child.emit('close', 1, null);
        await expect(transfer).resolves.toMatchObject({ exit_code: 1, stderr: 'write failed' });
      } else {
        const rejected = expect(transfer).rejects.toBe(error);
        if (scenario === 'clean exit') child.emit('close', 0, null);
        else {
          await vi.advanceTimersByTimeAsync(1_000);
          expect(child.kill).toHaveBeenCalledWith('SIGTERM');
        }
        await rejected;
      }
    } finally {
      await fixture.manager.dispose();
      vi.useRealTimers();
    }
  });

  it('allows a slow progressing upload beyond the command deadline', async () => {
    vi.useFakeTimers();
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'slow-upload' });
      const child = fakeProcess({ longLived: true });
      let received = 0;
      child.stdin = new Writable({
        write(data, _encoding, callback) {
          setTimeout(() => { received += data.length; callback(); }, 40 * data.length / (256 * 1024));
        },
        final(callback) { callback(); queueMicrotask(() => { child.exitCode = 0; child.emit('close', 0, null); }); },
      });
      fixture.spawnProcess.mockImplementationOnce(() => child);
      const onStdinProgress = vi.fn();
      const upload = lease.run('cat > package', { stdinData: Buffer.alloc(512 * 1024), timeout_ms: 50, stdin_progress_timeout_ms: 50, onStdinProgress });
      const observed = upload.then(result => ({ result }), error => ({ error }));
      await vi.advanceTimersByTimeAsync(85);
      expect(await observed).toMatchObject({ result: { exit_code: 0 } });
      expect(received).toBe(512 * 1024);
      expect(onStdinProgress.mock.calls.map(([completed]) => completed)).toEqual([0, 256 * 1024, 512 * 1024]);
      expect(onStdinProgress.mock.calls.every(([, total]) => total === 512 * 1024)).toBe(true);
      expect(child.kill).not.toHaveBeenCalled();
      await lease.release();
    } finally { await fixture.manager.dispose(); vi.useRealTimers(); }
  });

  it('ends a stalled upload and keeps ordinary command deadlines bounded', async () => {
    vi.useFakeTimers();
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'stalled-upload' });
      const child = fakeProcess({ longLived: true });
      child.stdin = new Writable({ write() {} });
      fixture.spawnProcess.mockImplementationOnce(() => child);
      const onStdinProgress = vi.fn();
      const failure = expect(lease.run('cat > package', { stdinData: Buffer.alloc(512 * 1024), timeout_ms: 50, stdin_progress_timeout_ms: 50, onStdinProgress })).rejects.toMatchObject({ timeoutMs: 50 });
      await vi.advanceTimersByTimeAsync(51); await failure;
      expect(child.kill).toHaveBeenCalledOnce();
      expect(onStdinProgress.mock.calls).toEqual([[0, 512 * 1024]]);
      const command = fakeProcess({ longLived: true });
      fixture.spawnProcess.mockImplementationOnce(() => command);
      const commandFailure = expect(lease.run('sleep', { timeout_ms: 50 })).rejects.toMatchObject({ timeoutMs: 50 });
      await vi.advanceTimersByTimeAsync(51); await commandFailure;
      expect(command.kill).toHaveBeenCalledOnce();
      await lease.release();
    } finally { await fixture.manager.dispose(); vi.useRealTimers(); }
  });

  it('bounds remote completion after a progressing upload has finished', async () => {
    vi.useFakeTimers();
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'upload-completion' });
      const child = fakeProcess({ longLived: true });
      child.stdin = new Writable({
        write(_data, _encoding, callback) { setTimeout(callback, 40); },
      });
      fixture.spawnProcess.mockImplementationOnce(() => child);
      const failure = expect(lease.run('cat > package', { stdinData: Buffer.alloc(512 * 1024), timeout_ms: 50, stdin_progress_timeout_ms: 50 })).rejects.toMatchObject({ timeoutMs: 50 });
      await vi.advanceTimersByTimeAsync(129);
      expect(child.stdin.writableFinished).toBe(true);
      expect(child.kill).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2); await failure;
      expect(child.kill).toHaveBeenCalledOnce();
      await lease.release();
    } finally { await fixture.manager.dispose(); vi.useRealTimers(); }
  });
});

describe('SSH transport verification', () => {
  it('retires a live but unresponsive generation once and never replays business commands', async () => {
    vi.useFakeTimers();
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'recovery' });
      const peer = await fixture.manager.acquire({ target: target(), credentialScope: 'recovery' });
      const child = fakeProcess({ longLived: true });
      fixture.spawnProcess.mockImplementationOnce(() => child);
      const verification = lease.verifyTransport({ timeoutMs: 25 });
      const concurrent = peer.verifyTransport({ timeoutMs: 25 });
      await vi.advanceTimersByTimeAsync(26);
      expect(await verification).toBe('retired');
      expect(await concurrent).toBe('retired');
      expect(fixture.masters[0]!.kill).toHaveBeenCalledOnce();
      await expect(peer.run('mutate')).rejects.toBeInstanceOf(DesktopSSHTransportInterruptedError);
      const fresh = await fixture.manager.acquire({ target: target(), credentialScope: 'recovery' });
      expect(fresh.generation).toBeGreaterThan(lease.generation);
      expect(await lease.verifyTransport()).toBe('superseded');
      expect(fixture.masters[1]!.kill).not.toHaveBeenCalled();
      expect(fixture.calls.some(args => args.at(-1) === 'mutate')).toBe(false);
      await Promise.all([lease.release(), peer.release(), fresh.release()]);
    } finally { await fixture.manager.dispose(); vi.useRealTimers(); }
  });

  it('isolates password retirement and preserves the saved credential on replacement', async () => {
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target('password'), credentialScope: 'a', sshPassword: 'a-secret' });
      const other = await fixture.manager.acquire({ target: target('password'), credentialScope: 'b', sshPassword: 'b-secret' });
      fixture.spawnProcess.mockImplementationOnce(() => fakeProcess({ exitCode: 255 }));
      expect(await lease.verifyTransport()).toBe('retired');
      const next = await fixture.manager.acquire({ target: target('password'), credentialScope: 'a' });
      expect(next.generation).toBeGreaterThan(lease.generation);
      expect(fixture.masters[1]!.kill).not.toHaveBeenCalled();
      await expect(other.run('true')).resolves.toMatchObject({ exit_code: 0 });
      const options = (fixture.spawnProcess.mock.calls as unknown as Array<[string, string[], { env: NodeJS.ProcessEnv }]>).slice().reverse().find(([, args]) => args.includes('-M'))?.[2];
      expect(options?.env.REDEVEN_DESKTOP_SSH_PASSWORD).toBe('a-secret');
      expect(fixture.calls.flat().join(' ')).not.toContain('secret');
    } finally { await fixture.manager.dispose(); }
  });

  it('rejects canceled verification before probing and cancels only its waiter once shared work begins', async () => {
    vi.useFakeTimers();
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'recovery' });
      const count = fixture.spawnProcess.mock.calls.length;
      await expect(lease.verifyTransport({ signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
      expect(fixture.spawnProcess).toHaveBeenCalledTimes(count);
      fixture.spawnProcess.mockImplementationOnce(() => fakeProcess({ longLived: true }));
      const cancel = new AbortController();
      const first = lease.verifyTransport({ signal: cancel.signal, timeoutMs: 25 });
      const canceled = expect(first).rejects.toMatchObject({ name: 'AbortError' });
      const second = lease.verifyTransport({ timeoutMs: 25 });
      cancel.abort();
      await canceled;
      await vi.advanceTimersByTimeAsync(26);
      expect(await second).toBe('retired');
      expect(fixture.masters[0]!.kill).toHaveBeenCalledOnce();
    } finally { await fixture.manager.dispose(); vi.useRealTimers(); }
  });

  it('verifies the generation after the ended bridge releases its lease', async () => {
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'recovery' });
      await lease.release();
      fixture.spawnProcess.mockImplementationOnce(() => fakeProcess({ exitCode: 255 }));
      expect(await lease.verifyTransport()).toBe('retired');
      expect(fixture.masters[0]!.kill).toHaveBeenCalledOnce();
      const replacement = await fixture.manager.acquire({ target: target(), credentialScope: 'recovery' });
      expect(replacement.generation).toBeGreaterThan(lease.generation);
    } finally { await fixture.manager.dispose(); }
  });

  it('keeps a responsive shared master and scopes retirement to the failed host', async () => {
    const fixture = managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'recovery' });
      expect(await lease.verifyTransport()).toBe('healthy');
      expect(fixture.calls.at(-1)?.at(-1)).toBe('true');
      expect(fixture.masters[0]!.kill).not.toHaveBeenCalled();
      const other = await fixture.manager.acquire({ target: { ...target(), ssh_destination: 'other' }, credentialScope: 'other' });
      fixture.spawnProcess.mockImplementationOnce(() => fakeProcess({ exitCode: 255 }));
      expect(await lease.verifyTransport()).toBe('retired');
      expect(fixture.masters[1]!.kill).not.toHaveBeenCalled();
      await expect(other.run('true')).resolves.toMatchObject({ exit_code: 0 });
    } finally { await fixture.manager.dispose(); }
  });
});

describe('Windows native SSH transport', () => {
  it('reports a closed upload pipe through the command promise', async () => {
    const fixture = windowsManagerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'pipe-check' });
      const child = fakeProcess({ longLived: true });
      fixture.spawnProcess.mockImplementationOnce(() => child);
      const transfer = lease.run('cat > transferred-file', { stdinData: Buffer.from('qualification') });
      const failure = expect(transfer).rejects.toMatchObject({ code: 'EPIPE' });
      child.stdin?.emit('error', Object.assign(new Error('Upload pipe closed'), { code: 'EPIPE' }));
      await failure;
      child.kill();
      await lease.release();
    } finally { await fixture.manager.dispose(); }
  });
  it('authenticates and runs commands without a ControlMaster or shell password script', async () => {
    const fixture = windowsManagerFixture();
    try {
      const lease = await fixture.manager.acquire({
        target: target('password'), credentialScope: 'windows', sshPassword: ' secret $value ', readyTimeoutMs: 20,
      });
      await expect(lease.run('uname -m')).resolves.toMatchObject({ exit_code: 0, stdout: 'ok\n' });
      expect(fixture.calls).toHaveLength(2);
      for (const call of fixture.calls) {
        expect(call.args).not.toEqual(expect.arrayContaining(['-M']));
        expect(call.args).not.toEqual(expect.arrayContaining(['-S']));
        expect(call.args).not.toEqual(expect.arrayContaining(['-O']));
        expect(call.args.join(' ')).not.toContain('secret');
        expect(call.options.windowsHide).toBe(true);
        expect(call.options.env?.SSH_ASKPASS).toBe('C:\\Redeven\\native\\redeven-ssh-askpass.exe');
        expect(call.options.env?.REDEVEN_DESKTOP_SSH_PASSWORD).toBe(' secret $value ');
      }
      await lease.release();
    } finally { await fixture.manager.dispose(); }
  });

  it('returns remote command failures once and classifies authentication failures', async () => {
    const fixture = windowsManagerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'windows', readyTimeoutMs: 20 });
      fixture.spawnProcess.mockImplementationOnce(() => fakeProcess({ exitCode: 7, stderr: 'remote command failed' }));
      await expect(lease.run('false')).resolves.toMatchObject({ exit_code: 7 });
      fixture.spawnProcess.mockImplementationOnce(() => fakeProcess({ exitCode: 255, stderr: 'Permission denied (password).' }));
      await expect(lease.run('true')).rejects.toBeInstanceOf(DesktopSSHTransportAuthenticationError);
      expect(fixture.spawnProcess).toHaveBeenCalledTimes(3);
    } finally { await fixture.manager.dispose(); }
  });

  it('closes only its streaming processes and invalidates leases on disposal', async () => {
    const fixture = windowsManagerFixture();
    const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'windows', readyTimeoutMs: 20 });
    const child = fakeProcess({ longLived: true });
    fixture.spawnProcess.mockImplementationOnce(() => child);
    const stream = lease.stream('desktop-bridge');
    const closed = expect(stream.closed).rejects.toBeInstanceOf(DesktopSSHTransportInterruptedError);
    await fixture.manager.dispose();
    await closed;
    expect(child.kill).toHaveBeenCalledOnce();
    await expect(lease.run('true')).rejects.toBeInstanceOf(DesktopSSHTransportInterruptedError);
  });

  it('cancels pending Windows authentication and allows a fresh credential retry', async () => {
    const fixture = windowsManagerFixture();
    const pending = fakeProcess({ longLived: true });
    fixture.spawnProcess.mockImplementationOnce(() => pending);
    const controller = new AbortController();
    const acquisition = fixture.manager.acquire({
      target: target('password'), credentialScope: 'windows', sshPassword: 'old', signal: controller.signal,
    });
    const rejection = expect(acquisition).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(fixture.spawnProcess).toHaveBeenCalledOnce());
    controller.abort();
    await rejection;
    expect(pending.kill).toHaveBeenCalledOnce();
    const lease = await fixture.manager.acquire({ target: target('password'), credentialScope: 'windows', sshPassword: 'new' });
    await lease.run('true');
    expect(fixture.calls.at(-1)?.options.env?.REDEVEN_DESKTOP_SSH_PASSWORD).toBe('new');
    await lease.release();
    await fixture.manager.dispose();
  });

  it('keeps simultaneous Windows password environments in separate credential scopes', async () => {
    const fixture = windowsManagerFixture();
    const first = await fixture.manager.acquire({ target: target('password'), credentialScope: 'first', sshPassword: 'first-only' });
    const second = await fixture.manager.acquire({ target: target('password'), credentialScope: 'second', sshPassword: 'second-only' });
    const third = await fixture.manager.acquire({ target: target('password'), credentialScope: 'third' });
    await first.run('true');
    await second.run('true');
    await third.run('true');
    expect(fixture.calls.slice(-3).map((call) => call.options.env?.REDEVEN_DESKTOP_SSH_PASSWORD))
      .toEqual(['first-only', 'second-only', '']);
    await first.release();
    await second.release();
    await third.release();
    await fixture.manager.dispose();
  });
});

describe('DefaultDesktopSSHTransportManager', () => {
  it.each(['darwin', 'win32'] as const)('uses noninteractive %s authentication when no password is available', async platform => {
    const fixture = platform === 'win32' ? windowsManagerFixture() : managerFixture();
    try {
      const lease = await fixture.manager.acquire({ target: target('password'), credentialScope: 'environment-a' });
      await lease.run('true');
      for (const [, args] of fixture.spawnProcess.mock.calls) {
        expect(args).toContain('BatchMode=yes');
        expect(args).not.toContain('NumberOfPasswordPrompts=3');
      }
      await lease.release();
    } finally { await fixture.manager.dispose(); }
  });

  it('coalesces concurrent acquisitions and reuses one ControlMaster', async () => {
    const fixture = managerFixture();
    const [first, second] = await Promise.all([
      fixture.manager.acquire({ target: target(), credentialScope: 'environment-a' }),
      fixture.manager.acquire({ target: target(), credentialScope: 'environment-b' }),
    ]);

    expect(fixture.calls.filter((args) => args.includes('-M'))).toHaveLength(1);
    expect(first.generation).toBe(second.generation);
    await first.release();
    await second.release();
    await fixture.manager.dispose();
  });

  it.each(['darwin', 'win32'] as const)('reuses %s credentials in the same scope when no new password is supplied', async platform => {
    const fixture = platform === 'win32' ? windowsManagerFixture() : managerFixture();
    try {
      const first = await fixture.manager.acquire({ target: target('password'), credentialScope: 'environment-a', sshPassword: 'transient' });
      const connectionCalls = fixture.spawnProcess.mock.calls.length;
      const reused = await fixture.manager.acquire({ target: target('password'), credentialScope: 'environment-a' });
      expect(reused.generation).toBe(first.generation);
      expect(fixture.spawnProcess).toHaveBeenCalledTimes(connectionCalls);
      await first.release();
      expect(await reused.run('true')).toMatchObject({ exit_code: 0 });
      await expect(fixture.manager.acquire({ target: target('password'), credentialScope: 'environment-a', sshPassword: 'changed' }))
        .rejects.toThrow('SSH credentials changed');
      await expect(fixture.manager.acquire({ target: target('password'), credentialScope: 'environment-a', sshPassword: '' }))
        .rejects.toThrow('SSH credentials changed');
      await reused.release();
      const idle = await fixture.manager.acquire({ target: target('password'), credentialScope: 'environment-a' });
      expect(idle.generation).toBe(first.generation);
      await idle.release();
    } finally { await fixture.manager.dispose(); }
  });

  it('isolates password transports by credential scope without putting the password in argv', async () => {
    const fixture = managerFixture();
    const first = await fixture.manager.acquire({
      target: target('password'),
      credentialScope: 'secret-a',
      sshPassword: 'first-secret',
    });
    const second = await fixture.manager.acquire({
      target: target('password'),
      credentialScope: 'secret-b',
      sshPassword: 'second-secret',
    });

    expect(fixture.calls.filter((args) => args.includes('-M'))).toHaveLength(2);
    expect(fixture.calls.flat().join(' ')).not.toContain('first-secret');
    expect(fixture.calls.flat().join(' ')).not.toContain('second-secret');
    await first.release();
    await second.release();
    await fixture.manager.dispose();
  });

  it('invalidates a fixed-generation lease after its master exits', async () => {
    const fixture = managerFixture();
    const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'environment-a' });
    fixture.masters[0]!.kill('SIGKILL');

    await expect(lease.run('true')).rejects.toBeInstanceOf(DesktopSSHTransportInterruptedError);
    const replacement = await fixture.manager.acquire({ target: target(), credentialScope: 'environment-a' });
    expect(replacement.generation).toBeGreaterThan(lease.generation);
    await lease.release();
    await replacement.release();
    await fixture.manager.dispose();
  });

  it('bounds a remote command without killing the reusable control master', async () => {
    vi.useFakeTimers();
    try {
      const fixture = managerFixture();
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'environment-a' });
      const original = fixture.spawnProcess.getMockImplementation()!;
      fixture.spawnProcess.mockImplementationOnce((_command: string, args: readonly string[]) => {
        fixture.calls.push([...args]);
        return fakeProcess({ longLived: true });
      });
      fixture.spawnProcess.mockImplementation(original);

      const command = lease.run('hang', { timeout_ms: 20 });
      const rejection = expect(command).rejects.toThrow('timed out after 20 ms');
      await vi.advanceTimersByTimeAsync(20);
      await rejection;
      expect(fixture.masters[0]!.kill).not.toHaveBeenCalled();
      await lease.release();
      await fixture.manager.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not replay a failed command while the master remains healthy', async () => {
    const fixture = managerFixture();
    fixture.spawnProcess.mockImplementationOnce(fixture.spawnProcess.getMockImplementation()!);
    const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'environment-a' });
    const original = fixture.spawnProcess.getMockImplementation()!;
    fixture.spawnProcess.mockImplementationOnce((_command: string, args: readonly string[]) => {
      fixture.calls.push([...args]);
      return fakeProcess({ exitCode: 7, stderr: 'remote failure\n' });
    });
    fixture.spawnProcess.mockImplementation(original);

    const result = await lease.run('false');
    expect(result.exit_code).toBe(7);
    expect(fixture.calls.filter((args) => args.at(-1) === 'false')).toHaveLength(1);
    await lease.release();
    await fixture.manager.dispose();
  });

  it('closes an idle master after the configured delay and disposes persistent leases explicitly', async () => {
    vi.useFakeTimers();
    try {
      const fixture = managerFixture();
      const lease = await fixture.manager.acquire({
        target: target(),
        credentialScope: 'environment-a',
        persistent: true,
      });
      await lease.release();
      expect(fixture.masters[0]!.kill).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(89_999);
      expect(fixture.masters[0]!.kill).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(fixture.masters[0]!.kill).toHaveBeenCalledWith('SIGTERM');
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs streaming commands through the existing master and releases all resources on dispose', async () => {
    const fixture = managerFixture();
    const lease = await fixture.manager.acquire({
      target: target(),
      credentialScope: 'environment-a',
      persistent: true,
    });
    const command = lease.stream('cat');

    await expect(command.result).resolves.toMatchObject({ exit_code: 0, signal: null });
    await expect(command.closed).resolves.toBeUndefined();
    expect(fixture.calls.filter((args) => args.includes('-M'))).toHaveLength(1);
    expect(fixture.calls.filter((args) => args.at(-1) === 'cat')).toHaveLength(1);

    await fixture.manager.dispose();
    expect(fixture.masters[0]!.kill).toHaveBeenCalledWith('SIGTERM');
    expect(fixture.rm).toHaveBeenCalledWith(expect.stringContaining('/tmp/transport-'), {
      recursive: true,
      force: true,
    });
  });

  it('opts into a private PTY and omits sensitive stderr from retained results and callbacks', async () => {
    const fixture=managerFixture();
    const lease=await fixture.manager.acquire({target:target(),credentialScope:'environment-a'});
    const ordinary=lease.stream('ordinary');await ordinary.closed;
    const child=fakeProcess({longLived:true});
    fixture.spawnProcess.mockImplementationOnce((_command,args)=>{fixture.calls.push([...args]);return child;});
    const onStderr=vi.fn();
    const secret=lease.stream('private-authorize',{pty:true,sensitive:true,onStderr});
    child.stderr.write('private PAM output');child.kill('SIGTERM');
    expect(await secret.result).toMatchObject({stderr:''});await secret.closed.catch(()=>{});
    expect(onStderr).not.toHaveBeenCalled();
    expect(fixture.calls.find(args=>args.at(-1)==='ordinary')).toContain('RequestTTY=no');
    expect(fixture.calls.find(args=>args.at(-1)==='private-authorize')).toEqual(expect.arrayContaining(['-tt','RequestTTY=force']));
    expect(fixture.calls.find(args=>args.at(-1)==='private-authorize')).toContain('LogLevel=ERROR');
    await lease.release();await fixture.manager.dispose();
  });

  it('treats an explicitly killed streaming command as caller-owned closure', async () => {
    const fixture = managerFixture();
    const lease = await fixture.manager.acquire({
      target: target(),
      credentialScope: 'environment-a',
    });
    const original = fixture.spawnProcess.getMockImplementation()!;
    fixture.spawnProcess.mockImplementationOnce((_command: string, args: readonly string[]) => {
      fixture.calls.push([...args]);
      return fakeProcess({ longLived: true });
    });
    fixture.spawnProcess.mockImplementation(original);

    const command = lease.stream('long-running-command');
    command.kill('SIGTERM');

    await expect(command.result).resolves.toMatchObject({ exit_code: null, signal: 'SIGTERM' });
    await expect(command.closed).resolves.toBeUndefined();
    expect(fixture.calls.filter((args) => args.includes('-O'))).toHaveLength(1);

    await lease.release();
    await fixture.manager.dispose();
  });

  it('times out a streaming command without closing the reusable control master', async () => {
    vi.useFakeTimers();
    try {
      const fixture = managerFixture();
      const lease = await fixture.manager.acquire({ target: target(), credentialScope: 'environment-a' });
      const original = fixture.spawnProcess.getMockImplementation()!;
      fixture.spawnProcess.mockImplementationOnce((_command: string, args: readonly string[]) => {
        fixture.calls.push([...args]);
        return fakeProcess({ longLived: true });
      });
      fixture.spawnProcess.mockImplementation(original);

      const command = lease.stream('long-running-command', { timeout_ms: 20 });
      const rejection = expect(command.closed).rejects.toThrow('timed out after 20 ms');
      await vi.advanceTimersByTimeAsync(20);
      await rejection;
      expect(fixture.masters[0]!.kill).not.toHaveBeenCalled();
      await lease.release();
      await fixture.manager.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects an already-aborted acquisition without creating transport resources', async () => {
    const fixture = managerFixture();
    const controller = new AbortController();
    controller.abort(new DOMException('Canceled.', 'AbortError'));

    await expect(fixture.manager.acquire({
      target: target(),
      credentialScope: 'environment-a',
      signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fixture.spawnProcess).not.toHaveBeenCalled();
    await fixture.manager.dispose();
  });

  it('classifies authentication failure before any lease is issued', async () => {
    const spawnProcess = vi.fn((_command: string, args: readonly string[]) => {
      if (args.includes('-M')) {
        return fakeProcess({ stderr: 'Permission denied (publickey,password).\n', exitCode: 255 });
      }
      return fakeProcess({ stderr: 'Control socket unavailable.\n', exitCode: 255 });
    });
    const manager = new DefaultDesktopSSHTransportManager({
      platform: 'darwin',
      readyPollMs: 1,
      dependencies: {
        spawnProcess: spawnProcess as never,
        mkdtemp: vi.fn(async () => '/tmp/transport-auth') as never,
        writeFile: vi.fn(async () => undefined) as never,
        rm: vi.fn(async () => undefined) as never,
      },
    });

    await expect(manager.acquire({
      target: target('password'),
      credentialScope: 'saved-secret-a',
      sshPassword: 'wrong-secret',
    })).rejects.toBeInstanceOf(DesktopSSHTransportAuthenticationError);
    await manager.dispose();
  });
});
