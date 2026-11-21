let phase = 'unknown';
let title = '';
let activeTurn = '';
async function publish(api) {
  await api.fs.write(__STATE_PATH__, JSON.stringify({ title, phase }));
}
export function register(on) {
  on('classic.SessionStart', async (api, event, next) => {
    if (event.source !== 'compact') { title = event.session_title || ''; phase = 'idle'; activeTurn = ''; await publish(api); }
    return next(event);
  });
  on('classic.UserPromptSubmit', async (api, event, next) => {
    if (typeof event.session_title === 'string') { title = event.session_title; await publish(api); }
    return next(event);
  });
  on('turn.start', async (api, event, next) => {
    if (!event.agentId) { activeTurn = event.turnId; phase = 'working'; await publish(api); }
    return next(event);
  });
  on('turn.complete', async (api, event, next) => {
    if (!event.agentId && activeTurn === event.turnId) { activeTurn = ''; phase = 'idle'; await publish(api); }
    return next(event);
  });
  on('command.run', { command: 'rename' }, async (api, event, next) => {
    const result = await next(event);
    if (event.args.trim()) { title = event.args.trim().slice(0, 160); await publish(api); }
    return result;
  });
  on('session.end', async (api, event, next) => {
    activeTurn = ''; title = ''; phase = 'unknown'; await publish(api); return next(event);
  });
}
