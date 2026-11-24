import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

function observe(currentSession, sessionTitle) {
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
      const id = currentSession();
      if (typeof id === 'string' && id) {
        identity = id;
        title = sessionTitle(id)?.slice(0, 160) || '';
      }
    } catch { identity = ''; }
    const snapshot = JSON.stringify({ identity, title });
    const observedAt = Date.now();
    if (last === snapshot && observedAt - lastWrite < 2000) return;
    writing = true;
    try {
      await writeFile(temporary, JSON.stringify({ identity, title, observedAt }), { mode: 0o600 });
      await rename(temporary, target);
      last = snapshot;
      lastWrite = observedAt;
    } catch {} finally { writing = false; }
  }
  const timer = setInterval(sample, 250);
  timer.unref?.();
  void sample();
  return () => { disposed = true; clearInterval(timer); };
}

export default {
  id: 'redeven.session-title',
  setup(ctx) {
    if (typeof ctx?.ui?.router?.current !== 'function' || typeof ctx.data?.session?.get !== 'function') return;
    return observe(() => {
      const route = ctx.ui.router.current();
      return route.type === 'session' ? route.sessionID : undefined;
    }, id => ctx.data.session.get(id)?.title);
  },
  tui: async api => {
    if (typeof api?.state?.session?.get !== 'function' || typeof api.lifecycle?.onDispose !== 'function') return;
    const stop = observe(() => {
      const route = api.route.current;
      return route.name === 'session' ? route.params?.sessionID : undefined;
    }, id => api.state.session.get(id)?.title);
    if (stop) api.lifecycle.onDispose(stop);
  },
};
