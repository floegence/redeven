import { createRoot } from 'solid-js';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createTerminalSharing } from './TerminalSharing';

const http = vi.hoisted(() => vi.fn());
vi.mock('../i18n', () => ({ useI18n: () => ({ locale: () => 'en-US' }) }));
vi.mock('../pages/EnvContext', () => {
  const env = { env_id: () => 'test' };
  return { useEnvContext: () => env };
});
const owners = vi.hoisted(() =>
  vi.fn(() => [] as { controllers: () => Map<string, string>; flushInput: () => Promise<unknown> }[]),
);
vi.mock('../services/terminalSettingsTargets', () => ({ useTerminalSettingsAttachments: () => ({ entries: owners }) }));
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

it.each(['missing receipt', 'multiple owners', 'wait replaced', 'owner confirmed'])(
  'returns the keyboard from the notice only with current input and wait identity (%s)',
  async (mode) => {
    const grant = { thread_id: 'thread', turn_id: 'turn', can_input: true, input: false, revision: 'g' };
    const wait = { thread_id: 'thread', turn_id: 'turn', id: 'original', terminal_ref: 'shell' };
    const view = { revision: '1', sessions: { shell: grant }, waits: [wait] };
    let publish!: (state: unknown) => void;
    const next = new Promise((resolve) => {
      publish = resolve;
    });
    const give = vi.fn();
    http.mockImplementation((_url, init) => {
      const params = JSON.parse(init.body);
      if (params.action === 'give') {
        give(params);
        return { revision: '3', sessions: {} };
      }
      if (!params.revision) return view;
      if (params.revision === '1') return next;
      return new Promise(() => {});
    });
    let confirm!: (state: unknown) => void;
    const sent = new Promise((resolve) => {
      confirm = resolve;
    });
    const owner = { controllers: () => new Map([['shell', 'epoch']]), flushInput: vi.fn(() => sent) };
    owners.mockReturnValue(mode === 'multiple owners' ? [owner, owner] : [owner]);
    onTestFinished(() => {
      owners.mockReturnValue([]);
    });
    const chat = createRoot((dispose) => {
      onTestFinished(dispose);
      return createTerminalSharing(
        () => true,
        () => undefined,
      );
    });
    await vi.waitFor(() => expect(chat.waitFor('shell')?.id).toBe('original'));
    const pending = chat.change('shell', 'give', chat.grant('shell'));
    if (mode === 'wait replaced') {
      publish({ ...view, revision: '2', waits: [{ ...wait, id: 'new' }] });
      await vi.waitFor(() => expect(chat.waitFor('shell')?.id).toBe('new'));
    }
    confirm(mode === 'missing receipt' ? false : { controller_epoch: 3, generation: 4 });
    expect(await pending).toBe(mode === 'owner confirmed');
    if (mode === 'owner confirmed') {
      expect(give).toHaveBeenCalledWith({
        action: 'give',
        thread_id: 'thread',
        turn_id: 'turn',
        terminal_ref: 'shell',
        wait_id: 'original',
        revision: 'g',
        controller_epoch: 3,
        generation: 4,
      });
    } else {
      expect(give).not.toHaveBeenCalled();
      expect(chat.failed()).toBe('shell');
    }
    if (mode === 'multiple owners') expect(owner.flushInput).not.toHaveBeenCalled();
  },
);

it('detaches the local composer on a stop from another client without reviving a wait', async () => {
  const shell = { thread_id: 'thread', turn_id: 'turn', can_input: true, input: false, revision: '1' };
  const wait = { thread_id: 'thread', turn_id: 'turn', id: 'held', terminal_ref: 'shell' };
  http.mockImplementation((_url, init) => {
    const { revision } = JSON.parse(init.body);
    if (!revision) return { revision: '1', sessions: { shell }, waits: [wait] };
    if (revision === '1')
      return {
        revision: '2',
        sessions: {},
        waits: [],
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
  expect(pane.waitFor('shell')).toBeUndefined();
  expect(pane.linked().shell?.stopped).toEqual({ thread: 'turn' });
});
