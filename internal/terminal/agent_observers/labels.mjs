import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const path = process.env.REDEVEN_PI_STATE || (process.env.REDEVEN_PI_STATE_DIR && join(process.env.REDEVEN_PI_STATE_DIR, `pi-${process.pid}.json`));
const labels = process.env.REDEVEN_PI_LABELS === 'true';
const allowPreview = labels && process.env.REDEVEN_PI_PREVIEW === 'true';
let pending;
let writing = false;
let generation = 0;

async function flush() {
  if (writing) return;
  writing = true;
  try {
    while (pending) {
      const snapshot = pending;
      pending = undefined;
      try {
        await writeFile(path + '.next', JSON.stringify(snapshot), {mode: 0o600});
        await rename(path + '.next', path);
      } catch {}
    }
  } finally { writing = false; }
}

export default function register(api) {
  if (!path || typeof api?.on !== 'function') return;
  const owner = ++generation;
  let preview = '';
  let phase = 'unknown';
  function publish(ctx, next) {
    if (owner !== generation) return;
    try {
      const session = ctx.sessionManager;
      const identity = session.getSessionId();
      if (!identity) return;
      phase = next;
      const title = labels ? (session.getSessionName() || '').slice(0, 160) : '';
      if (allowPreview && !title && !preview) {
        const entry = session.getEntries().find(entry => entry.type === 'message' && entry.message?.role === 'user');
        const content = entry?.message?.content;
        const text = typeof content === 'string' ? content : content?.find?.(part => part.type === 'text')?.text;
        preview = text?.trim().split('\n', 1)[0].slice(0, 160) || '';
      }
      pending = {identity, phase, ...(labels && {title}), ...(allowPreview && {preview: title ? '' : preview}), ...(!process.env.REDEVEN_PI_STATE && {observedAt: Date.now()})};
      void flush();
    } catch {}
  }
  api.on('session_start', (_, ctx) => { preview = ''; publish(ctx, 'idle'); });
  api.on('session_info_changed', (_, ctx) => publish(ctx, phase));
  api.on('agent_start', (_, ctx) => publish(ctx, 'working'));
  api.on('agent_settled', (_, ctx) => publish(ctx, 'idle'));
  api.on('ui_prompt_start', (_, ctx) => publish(ctx, 'waiting_user'));
  api.on('ui_prompt_end', (_, ctx) => { try { publish(ctx, ctx.isIdle() ? 'idle' : 'working'); } catch {} });
}
