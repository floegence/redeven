import assert from 'node:assert/strict';
import { appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

// Opt-in, before any tab is bound. Exercise real popup consent, new host
// processes and parallel Desktop requests. No retries or discarded samples.
export async function qualifyConnectionLoad({ popup, inventory, status, url, file, seconds }) {
  assert(Number.isInteger(seconds) && seconds > 0 && seconds <= 180);
  const send = message => popup.evaluate(input => globalThis.chrome.runtime.sendMessage(input), message);
  const { nativeHost, profileName } = await send({ command: 'status' });
  const start = performance.now();
  let cycles = 0;
  while (performance.now() - start < seconds * 1000) {
    const sample = { cycle: ++cycles, status: [], inventory: [] };
    const measure = async (field, read) => {
      const before = performance.now();
      const result = await read();
      const ms = Math.round(performance.now() - before);
      sample[field].push(ms);
      assert(ms < 12000, field + ' exceeded the recovery budget');
      return result;
    };
    const burst = () => Promise.all(Array.from({ length: 8 }, () => measure('status', status)));
    try {
      const stopped = await send({ command: 'disconnect' });
      assert(!stopped.connected && !stopped.error);
      const before = performance.now();
      const connect = send({ command: 'connect', nativeHost, profileName }).then(state => {
        sample.connect = Math.round(performance.now() - before);
        assert(state.connected && !state.error, state.error || 'handshake failed');
        assert(sample.connect < 5000, 'popup to ready exceeded five seconds');
      });
      await Promise.all([connect, burst()]);
      const [profiles, pages] = await Promise.all([burst(), Promise.all(Array.from({ length: 4 }, () => measure('inventory', inventory)))]);
      assert(profiles.every(s => s.profiles.length === 1));
      assert(pages.every(s => s.candidates.some(c => c.kind === 'browser.connected' && c.url === url + '/')));
      sample.passed = true;
    } finally {
      await appendFile(file, JSON.stringify(sample) + '\n');
    }
    await delay(350);
  }
  return { cycles, elapsedMs: Math.round(performance.now() - start) };
}
