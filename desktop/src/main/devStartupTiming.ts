import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

// A successful launcher render and an actually visible window are independent
// signals. Loading HTML or showing a blank window alone is not readiness.
export function devStartupTiming(directory: string, start: number, handoff: number) {
  if (!Number.isSafeInteger(start) || start <= 0 || !Number.isSafeInteger(handoff) || handoff < start || handoff > Date.now()) return;
  const file = path.join(directory, 'dev-startup.json');
  const times: Record<string, number> = { handoff: handoff - start };
  let pending = Promise.resolve();
  return (stage: 'electronReady' | 'visible' | 'launcherRendered') => {
    if (stage in times) return pending;
    times[stage] = Date.now() - start;
    if ('visible' in times && 'launcherRendered' in times) times.launcherReady = Math.max(times.visible, times.launcherRendered);
    const data = JSON.stringify({ startedAtMs: start, elapsedMs: times }) + '\n';
    pending = pending.then(async () => {
      const temporary = file + '.' + randomUUID();
      await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
      try { await rename(temporary, file); }
      finally { await rm(temporary, { force: true }); }
    }).catch(() => { console.warn('[dev-startup] Could not save startup timings.'); });
    return pending;
  };
}
