import { createRoot } from 'solid-js';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createTerminalSharing } from './TerminalSharing';

const http = vi.hoisted(() => vi.fn());
vi.mock('../i18n', () => ({ useI18n: () => ({ locale: () => 'en-US' }) }));
vi.mock('../pages/EnvContext', () => {
  const env = { env_id: () => 'test' };
  return { useEnvContext: () => env };
});
vi.mock('../services/sessionHTTP', () => ({ fetchSessionHTTP: http }));
vi.mock('../services/localApi', () => ({
  prepareLocalApiRequestInit: (init: RequestInit) => init,
  readApiJSONResponse: (data: unknown) => ({ data }),
}));

it.each([false, true])(
  'applies a late Stop to every pane only while the grant remains absent (replaced=%s)',
  async (replaced) => {
    const current = { thread_id: 'thread', turn_id: 'turn', can_input: true, input: true, revision: '1' };
    const deferred = () => {
      let resolve!: (value: unknown) => void;
      const promise = new Promise<unknown>((done) => {
        resolve = done;
      });
      return { resolve, promise };
    };
    const pending = deferred();
    const reply = deferred();
    http.mockImplementation((_url, init) => {
      const { action, revision } = JSON.parse(init.body);
      if (action === 'stop') return reply.promise;
      if (!revision) return { revision: '1', sessions: { shell: current } };
      if (revision === '1') return pending.promise;
      return new Promise(() => {});
    });
    const [header, chat] = createRoot((dispose) => {
      onTestFinished(dispose);
      return [0, 1].map(() =>
        createTerminalSharing(
          () => true,
          () => undefined,
        ),
      );
    });
    await vi.waitFor(() => expect(header!.grant('shell')).toEqual(current));
    const stop = header!.change('shell', 'stop', current);
    pending.resolve({
      revision: '3',
      sessions: { other: current, ...(replaced ? { shell: { ...current, revision: '3' } } : {}) },
    });
    await vi.waitFor(() => expect(chat!.grant('other')).toEqual(current));
    reply.resolve({ revision: '2', sessions: {} });
    expect(await stop).toBe(!replaced);
    for (const pane of [header!, chat!]) {
      expect(pane.stopped('shell')).toBe(!replaced);
      expect(pane.grant('other')).toEqual(current);
      expect(pane.grant('shell')?.revision).toBe(replaced ? '3' : undefined);
    }
  },
);

it('detaches the local composer on a stop from another client', async () => {
  const shell = { thread_id: 'thread', turn_id: 'turn', can_input: true, input: false, revision: '1' };
  http.mockImplementation((_url, init) => {
    const { revision } = JSON.parse(init.body);
    if (!revision) return { revision: '1', sessions: { shell } };
    if (revision === '1')
      return {
        revision: '2',
        sessions: {},
        linked: { shell: { threads: ['thread'], stopped: { thread: 'turn' } } },
      };
    return new Promise(() => {});
  });
  const pane = createRoot((dispose) => {
    onTestFinished(dispose);
    return createTerminalSharing(
      () => true,
      () => undefined,
    );
  });
  await vi.waitFor(() => expect(pane.stopped('shell')).toBe(true));
  expect(pane.grant('shell')).toBeUndefined();
  expect(pane.linked().shell?.stopped).toEqual({ thread: 'turn' });
});
