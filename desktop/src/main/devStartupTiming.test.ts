import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { devStartupTiming } from './devStartupTiming';

it.each(['visible', 'launcherRendered'] as const)('requires a visible, rendered launcher with %s first', async first => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dev-timing-'));
  const file = path.join(dir, 'dev-startup.json');
  const now = vi.spyOn(Date, 'now').mockReturnValue(4000);
  try {
    expect(devStartupTiming(dir, NaN, 3000)).toBeUndefined();
    expect(devStartupTiming(dir, 3000, 2000)).toBeUndefined();
    const mark = devStartupTiming(dir, 1000, 3000)!;
    void mark('electronReady');
    await mark(first);
    const read = async () => JSON.parse(await readFile(file, 'utf8')).elapsedMs;
    expect(await read()).toEqual({ handoff: 2000, electronReady: 3000, [first]: 3000 });
    now.mockReturnValue(5200);
    await mark(first === 'visible' ? 'launcherRendered' : 'visible');
    now.mockReturnValue(6300);
    await mark(first);
    expect(await read()).toMatchObject({ launcherReady: 4200, [first]: 3000 });
    expect((await stat(file)).mode & 0o077).toBe(0);
  } finally {
    now.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});
