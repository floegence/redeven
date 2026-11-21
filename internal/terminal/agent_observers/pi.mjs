import { writeFileSync, renameSync } from 'node:fs';

export default function register(pi) {
  const path = __STATE_PATH__;
  let phase = 'unknown';
  let active = true;
  const publish = (ctx, next) => {
    if (!active) return;
    phase = next;
    try {
      const title = (ctx.sessionManager.getSessionName() || '').slice(0, 160);
      writeFileSync(path + '.next', JSON.stringify({ title, phase }), { mode: 0o600 });
      renameSync(path + '.next', path);
    } catch {}
  };
  pi.on('session_start', (_, ctx) => { active = true; publish(ctx, ctx.isIdle() ? 'idle' : 'working'); });
  pi.on('session_info_changed', (_, ctx) => publish(ctx, phase));
  pi.on('agent_start', (_, ctx) => publish(ctx, 'working'));
  pi.on('agent_settled', (_, ctx) => publish(ctx, 'idle'));
  pi.on('ui_prompt_start', (_, ctx) => publish(ctx, 'waiting_user'));
  pi.on('ui_prompt_end', (_, ctx) => publish(ctx, ctx.isIdle() ? 'idle' : 'working'));
  pi.on('session_shutdown', (_, ctx) => { publish(ctx, 'unknown'); active = false; });
}
