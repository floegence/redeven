// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

import { redevenV1TypeIds } from '../protocol/redeven_v1/typeIds';
import {
  captureDebugConsoleProtocolCall,
  getDebugConsoleClientEventRingSnapshot,
  installDebugConsoleBrowserCapture,
  publishDebugConsoleStructuredEvent,
  resetDebugConsoleCaptureForTests,
  setDebugConsoleCaptureEnabled,
  subscribeDebugConsoleClientEvents,
} from './debugConsoleCapture';

afterEach(() => {
  resetDebugConsoleCaptureForTests();
});

describe('debugConsoleCapture', () => {
  it('keeps parent-scoped Flower traffic outside the global diagnostic ring', async () => {
    const original = globalThis.fetch;
    const transport = vi.fn(async () => new Response('private child response'));
    globalThis.fetch = transport as typeof fetch;
    const live = vi.fn();
    const unsubscribe = subscribeDebugConsoleClientEvents(live);
    try {
      setDebugConsoleCaptureEnabled(true);
      installDebugConsoleBrowserCapture();
      const url = 'http://localhost/_redeven_proxy/api/ai/threads/parent/side/child/history';
      expect(await (await fetch(url, {method: 'POST', body: '{}'})).text()).toBe('private child response');
      expect(transport).toHaveBeenCalledTimes(1);
      for (const typeID of [redevenV1TypeIds.ai.listSideThreads, redevenV1TypeIds.ai.openSideThread, redevenV1TypeIds.ai.deleteSideThread, redevenV1TypeIds.ai.startSideTurn, redevenV1TypeIds.ai.sendSideTurn, redevenV1TypeIds.ai.stopSideThread]) {
        const execute = vi.fn(async () => ({text: 'private child response'}));
        expect((await captureDebugConsoleProtocolCall({typeID, payload: {child_id: 'child'}, execute})).text).toBe('private child response');
        expect(execute).toHaveBeenCalledTimes(1);
      }
      await new Promise(resolve => window.setTimeout(resolve, 0));
      expect(live).not.toHaveBeenCalled();
      expect(getDebugConsoleClientEventRingSnapshot().events).toHaveLength(0);
    } finally {
      unsubscribe();
      resetDebugConsoleCaptureForTests();
      globalThis.fetch = original;
    }
  });

  it('captures local API fetch request and response payloads', async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      data: {
        thread: {
          id: 'thread_1',
        },
      },
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Redeven-Debug-Trace-ID': 'trace-http-1',
      },
    }));
    globalThis.fetch = fetchMock as typeof fetch;

    const events: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents((event) => events.push(event));
    setDebugConsoleCaptureEnabled(true);
    installDebugConsoleBrowserCapture();

    await fetch('http://localhost/_redeven_proxy/api/ai/threads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Inspect request payloads',
      }),
    });

    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect(events[0]?.trace_id).toBe('trace-http-1');
    expect(events[0]?.detail?.request?.payload?.title).toBe('Inspect request payloads');
    expect(events[0]?.detail?.response?.payload?.data?.thread?.id).toBe('thread_1');

    unsubscribe();
    globalThis.fetch = originalFetch;
  });

  it('captures protocol rpc payload and response payloads', async () => {
    const events: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents((event) => events.push(event));
    setDebugConsoleCaptureEnabled(true);

    const response = await captureDebugConsoleProtocolCall({
      typeID: redevenV1TypeIds.ai.sendUserTurn,
      payload: {
        thread_id: 'thread_1',
        text: 'Hello world',
      },
      execute: async () => ({
        message_id: 'msg_1',
        run_id: 'run_1',
      }),
    });

    expect(response.run_id).toBe('run_1');
    expect(events).toHaveLength(1);
    expect(events[0]?.path).toBe('rpc://redeven_v1/ai.sendUserTurn');
    expect(events[0]?.detail?.request?.payload?.thread_id).toBe('thread_1');
    expect(events[0]?.detail?.response?.payload?.run_id).toBe('run_1');

    unsubscribe();
  });

  it('redacts archive passwords while retaining non-sensitive extraction fields', async () => {
    const secret = 'archive-password-secret-1b87';
    const events: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents((event) => events.push(event));
    setDebugConsoleCaptureEnabled(true);

    await captureDebugConsoleProtocolCall({
      typeID: redevenV1TypeIds.fs.extract,
      payload: {
        source_path: '/workspace/bundle.zip',
        destination_parent_path: '/workspace/output',
        destination_name: 'bundle',
        password: secret,
      },
      execute: async () => ({
        destination_path: '/workspace/output/bundle',
        result_kind: 'directory',
        archive_format: 'zip',
      }),
    });

    expect(events).toHaveLength(1);
    expect(events[0]?.detail?.request?.payload).toEqual({
      source_path: '/workspace/bundle.zip',
      destination_parent_path: '/workspace/output',
      destination_name: 'bundle',
      password: '[redacted]',
    });
    expect(JSON.stringify(events[0])).not.toContain(secret);
    unsubscribe();
  });

  it('projects terminal history to recovery metadata without retaining output chunks', async () => {
    const secret = 'terminal-history-secret-5e427';
    const events: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents((event) => events.push(event));
    setDebugConsoleCaptureEnabled(true);

    await captureDebugConsoleProtocolCall({
      typeID: redevenV1TypeIds.terminal.semanticHistory,
      payload: {
        session_id: 'session-sensitive',
        connection_id: 'connection-sensitive',
        transport_generation: 7,
        anchor: `anchor-${secret}`,
        direction: 'backward',
        limit: 256,
      },
      execute: async () => ({
        revision: 11,
        anchor: `response-anchor-${secret}`,
        firstAvailable: 'first',
        lastAvailable: 'last',
        screenStart: 'screen',
        offset: 3,
        totalRows: 256,
        screenStartOffset: 224,
        hasPrevious: true,
        hasNext: false,
        frame: { rows: [{ cells: [{ grapheme: secret }] }] },
      }),
    });

    expect(events).toHaveLength(1);
    expect(events[0]?.detail?.request?.payload).toEqual({
      transport_generation: 7,
      direction: 'backward',
      limit: 256,
      has_anchor: true,
    });
    expect(events[0]?.detail?.response?.payload).toEqual({
      revision: 11,
      offset: 3,
      total_rows: 256,
      screen_start_offset: 224,
      has_previous: true,
      has_next: false,
      has_anchor: true,
      has_frame: true,
    });
    const serialized = JSON.stringify(events[0]);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain('session-sensitive');
    expect(serialized).not.toContain('connection-sensitive');

    unsubscribe();
  });

  it('projects terminal list and create calls without retaining session context or paths', async () => {
    const secret = 'terminal-context-secret-7f34';
    const events: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents((event) => events.push(event));
    setDebugConsoleCaptureEnabled(true);

    const session = {
      id: `session-${secret}`,
      name: `name-${secret}`,
      working_dir: `/workspace/${secret}`,
      created_at_ms: 1,
      last_active_at_ms: 2,
      is_active: true,
      local_path_capability: { working_dir: `/trusted/${secret}` },
      execution_context: {
        location: {
          kind: 'remote', phase: 'ready', label: `root@${secret}`, authority: secret,
          working_directory: `/remote/${secret}`, source: 'osc7',
        },
        application: { kind: 'agent_cli', identity: 'agent', display_name: 'Agent CLI' },
        revision: 7,
        updated_at_ms: 8,
      },
    };

    await captureDebugConsoleProtocolCall({
      typeID: redevenV1TypeIds.terminal.sessionList,
      payload: {},
      execute: async () => ({ sessions: [session] }),
    });
    await captureDebugConsoleProtocolCall({
      typeID: redevenV1TypeIds.terminal.sessionCreate,
      payload: { name: `name-${secret}`, working_dir: `/workspace/${secret}` },
      execute: async () => ({ session }),
    });

    expect(events).toHaveLength(2);
    expect(events[0]?.detail?.request?.payload).toEqual({});
    expect(events[0]?.detail?.response?.payload).toEqual({ session_count: 1, active_session_count: 1 });
    expect(events[1]?.detail?.request?.payload).toEqual({ has_name: true, has_working_directory: true });
    expect(events[1]?.detail?.response?.payload).toEqual({ session_count: 1, active_session_count: 1 });
    expect(JSON.stringify(events)).not.toContain(secret);

    unsubscribe();
  });

  it('does not retain terminal content embedded in protocol failure messages', async () => {
    const secret = 'terminal-failure-secret-a767';
    const encodedSecret = btoa(secret);
    const events: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents((event) => events.push(event));
    setDebugConsoleCaptureEnabled(true);

    await expect(captureDebugConsoleProtocolCall({
      typeID: redevenV1TypeIds.terminal.semanticHistory,
      payload: {
        session_id: 'session-sensitive',
        connection_id: 'connection-sensitive',
        transport_generation: 3,
        direction: 'end',
        limit: 24,
      },
      execute: async () => {
        throw new Error(`history failed after ${secret} ${encodedSecret}`);
      },
    })).rejects.toThrow(secret);

    expect(events).toHaveLength(1);
    expect(events[0]?.message).toBe('Terminal history request failed');
    expect(events[0]?.detail?.response?.error_message).toBe('Terminal history request failed');
    const serialized = JSON.stringify(events[0]);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(encodedSecret);
    expect(serialized).not.toContain('session-sensitive');

    unsubscribe();
  });

  it('does not retain raw RPC events in the structured ring', async () => {
    const execute = vi.fn(async () => ({ run_id: 'run-disabled' }));

    setDebugConsoleCaptureEnabled(true);
    await captureDebugConsoleProtocolCall({
      typeID: redevenV1TypeIds.ai.sendUserTurn,
      payload: { text: 'raw payload must not be retained' },
      execute,
    });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(getDebugConsoleClientEventRingSnapshot()).toEqual({
      capacity: 160,
      droppedCount: 0,
      events: [],
    });
  });

  it('retains structured events while capture is disabled and replays the bounded ring', () => {
    for (let index = 0; index < 161; index += 1) {
      publishDebugConsoleStructuredEvent({
        created_at: new Date(index).toISOString(),
        source: 'ui',
        scope: 'terminal_recovery',
        kind: 'phase_transition',
        detail: { index },
      });
    }

    const snapshot = getDebugConsoleClientEventRingSnapshot();
    expect(snapshot.capacity).toBe(160);
    expect(snapshot.droppedCount).toBe(1);
    expect(snapshot.events).toHaveLength(160);
    expect(snapshot.events[0]?.detail?.index).toBe(1);
    expect(snapshot.events.at(-1)?.detail?.index).toBe(160);

    const replayed: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents((event) => replayed.push(event));
    expect(replayed).toEqual(snapshot.events);

    publishDebugConsoleStructuredEvent({
      created_at: new Date(162).toISOString(),
      source: 'ui',
      scope: 'terminal_recovery',
      kind: 'degraded',
      detail: { error_code: 'history_fetch_failed' },
    });
    expect(replayed.at(-1)?.kind).toBe('degraded');
    expect(getDebugConsoleClientEventRingSnapshot().droppedCount).toBe(2);

    unsubscribe();
  });

  it('allows callers to subscribe without replaying existing structured events', () => {
    publishDebugConsoleStructuredEvent({
      created_at: new Date(1).toISOString(),
      source: 'ui',
      scope: 'terminal_recovery',
      kind: 'baseline_ready',
    });
    const events: any[] = [];
    const unsubscribe = subscribeDebugConsoleClientEvents(
      (event) => events.push(event),
      { replayExisting: false },
    );

    expect(events).toEqual([]);
    publishDebugConsoleStructuredEvent({
      created_at: new Date(2).toISOString(),
      source: 'ui',
      scope: 'terminal_recovery',
      kind: 'live',
    });
    expect(events.map((event) => event.kind)).toEqual(['live']);

    unsubscribe();
  });
});
