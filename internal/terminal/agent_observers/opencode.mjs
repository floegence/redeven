import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export default {
  id: 'redeven.session-title',
  tui: async (api) => {
    if (typeof api?.state?.session?.get !== 'function' || typeof api.lifecycle?.onDispose !== 'function') return;
    const dir = process.env.REDEVEN_OPENCODE_STATE_DIR;
    if (!dir) return;
    const target = join(dir, `opencode-${process.pid}.json`);
    const temporary = target + '.next';
    let last;
    let lastWrite = 0;
    let writing = false;
    let disposed = false;
    async function sample() {
      if (disposed || writing) return;
      let identity = '';
      let title = '';
      try {
        const route = api.route.current;
        if (route.name === 'session' && typeof route.params?.sessionID === 'string') {
          identity = route.params.sessionID;
          title = api.state.session.get(identity)?.title?.slice(0, 160) || '';
        }
      } catch { identity = ''; }
      const snapshot = JSON.stringify({ identity, title });
      const observedAt = Date.now();
      if (last === snapshot && observedAt - lastWrite < 2000) return;
      writing = true;
      try {
        await writeFile(temporary, JSON.stringify({identity, title, observedAt}), {mode: 0o600});
        await rename(temporary, target);
        last = snapshot;
        lastWrite = observedAt;
      } catch {} finally { writing = false; }
    }
    const timer = setInterval(sample, 250);
    timer.unref?.();
    api.lifecycle.onDispose(() => { disposed = true; clearInterval(timer); });
    void sample();
  },
};
