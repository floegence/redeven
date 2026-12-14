import http from 'node:http';
import { once } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import {
	invalidateRuntimeFlowerAccessOnStatus,
	openRuntimeFlowerHTTPStream,
	parseRuntimeFlowerJSON,
	requestRuntimeFlowerHTTP,
	readRuntimeFlowerHTTPResponse,
	runtimeFlowerDeleteQuery,
	runtimeFlowerInvalidJSONError,
	runtimeFlowerPrivateBridgeHeaders,
  runtimeFlowerComputerFrame,
  runtimeFlowerToolImage,
  runtimeFlowerMessageFile,
  requestRuntimeFlowerWithAccess,
} from './runtimeFlowerHTTP';
import { RUNTIME_FLOWER_COMPUTER_MEDIA_PATH, RUNTIME_FLOWER_TOOL_IMAGE_PATH } from '../shared/runtimeFlowerIPC';

describe('computer media transport', () => {
  it('admits only immutable thread-scoped native tool images', () => {
    const route = `/_redeven_proxy/api/ai/threads/thread_1/tool-media/${'a'.repeat(64)}/jpeg`;
    expect(RUNTIME_FLOWER_TOOL_IMAGE_PATH.test(route)).toBe(true);
    for (const value of [route + '?thread_id=other', route + '/extra', route.replace('/jpeg', '/svg')]) expect(RUNTIME_FLOWER_TOOL_IMAGE_PATH.test(value)).toBe(false);
    const response = { status: 200, headers: { 'content-type': 'image/jpeg' }, body: '', bytes: Buffer.from([255, 216, 255]) };
    expect(runtimeFlowerToolImage(response).bytes).toEqual(new Uint8Array(response.bytes));
    expect(() => runtimeFlowerToolImage({ ...response, headers: { 'content-type': 'image/svg+xml' } })).toThrow();
  });
  it('preserves bounded video and inert HTML bytes while rejecting active documents', () => {
    const response = { status: 200, headers: { 'content-type': 'video/mp4' }, body: '', bytes: Buffer.from([0, 128, 255]) };
    expect(runtimeFlowerMessageFile(response).bytes).toEqual(new Uint8Array([0, 128, 255]));
    expect(runtimeFlowerMessageFile({ ...response, headers: { 'content-type': 'text/plain; charset=utf-8' } }).mime_type).toBe('text/plain; charset=utf-8');
    for (const mime of ['text/html', 'image/svg+xml', 'application/javascript']) {
      expect(() => runtimeFlowerMessageFile({ ...response, headers: { 'content-type': mime } })).toThrow('invalid file media');
    }
  });
  it('admits bounded SVG only on the Runtime static file preview response', () => {
    const headers = { 'content-type': 'image/svg+xml', 'x-content-type-options': 'nosniff',
      'content-security-policy': "sandbox; default-src 'none'; style-src 'none'; script-src 'none'" };
    const response = { status: 200, headers, body: '', bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>Diagram</text></svg>') };
    expect(runtimeFlowerMessageFile(response)).toEqual({ bytes: new Uint8Array(response.bytes), mime_type: 'image/svg+xml' });
    expect(runtimeFlowerMessageFile({ ...response, bytes: Buffer.alloc(512 << 10) }).bytes.length).toBe(512 << 10);
    for (const invalid of [{ status: 206 }, { bytes: Buffer.alloc(0) }, { bytes: Buffer.alloc((512 << 10) + 1) },
      { headers: { ...headers, 'x-content-type-options': '' } }, { headers: { ...headers, 'content-security-policy': 'sandbox allow-scripts' } }]) {
      expect(() => runtimeFlowerMessageFile({ ...response, ...invalid })).toThrow('invalid file media');
    }
    expect(() => runtimeFlowerToolImage(response)).toThrow();
    expect(() => runtimeFlowerComputerFrame(response)).toThrow();
  });
  it('preserves binary bytes across the runtime response boundary', async () => {
    const bytes = Buffer.from([137, 80, 78, 71, 255, 0, 128]);
    const server = http.createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'image/png' });
      response.end(bytes);
    });
    const port = await listen(server);
    try {
      const frame = runtimeFlowerComputerFrame(await request(port));
      expect(frame.mime_type).toBe('image/png');
      expect(frame.bytes).toEqual(new Uint8Array(bytes));
    } finally { await close(server); }
  });

  it('allows only thread-scoped hash-addressed media paths', () => {
    const path = `/_redeven_proxy/api/ai/threads/thread-1/computer-media/browser-main/${'a'.repeat(64)}`;
    expect(RUNTIME_FLOWER_COMPUTER_MEDIA_PATH.test(path)).toBe(true);
    for (const value of [path + '?secret=1', path + '/extra', path.replace('browser-main', '..'), path.slice(0, -1)]) {
      expect(RUNTIME_FLOWER_COMPUTER_MEDIA_PATH.test(value)).toBe(false);
    }
  });

  it('accepts realistic screenshot sizes and rejects empty or oversized responses', () => {
    const response = { status: 200, headers: { 'content-type': 'image/png' }, body: '', bytes: Buffer.alloc(20_000) };
    expect(runtimeFlowerComputerFrame(response).bytes.length).toBe(20_000);
    for (const size of [0, (10 << 20) + 1]) {
      expect(() => runtimeFlowerComputerFrame({ ...response, bytes: Buffer.alloc(size) })).toThrow('invalid computer media');
    }
  });

  it.each(['text/html', 'application/json', 'image/svg+xml'])('rejects %s as computer media', (type) => {
    expect(() => runtimeFlowerComputerFrame({ status: 200, headers: { 'content-type': type }, body: '', bytes: Buffer.from('not a screenshot') })).toThrow('invalid computer media');
  });
});

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('test server did not expose a TCP address'));
        return;
      }
      resolve(address.port);
    });
  });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

function request(port: number, maxBytes = Infinity): Promise<ReturnType<typeof readRuntimeFlowerHTTPResponse>> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/' }, (response) => {
      resolve(readRuntimeFlowerHTTPResponse(response, maxBytes));
    });
    req.once('error', reject);
  });
}

describe('readRuntimeFlowerHTTPResponse', () => {
  it('rejects and closes a response as soon as its byte limit is exceeded', async () => {
    let closed: Promise<unknown> | undefined;
    const server = http.createServer((_request, response) => {
      closed = once(response, 'close');
      response.writeHead(200, { 'Content-Type': 'video/mp4' });
      response.write(Buffer.alloc(9));
    });
    const port = await listen(server);
    try {
      await expect(request(port, 8)).rejects.toThrow('media response is too large');
      await closed;
    } finally { await close(server); }
  });

  it('reads a complete response', async () => {
    const server = http.createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end('{"ok":true}');
    });
    const port = await listen(server);
    try {
      await expect(request(port)).resolves.toMatchObject({ status: 200, body: '{"ok":true}' });
    } finally {
      await close(server);
    }
  });

  it('rejects when a response is interrupted after headers and a partial body', async () => {
    const server = http.createServer((_request, response) => {
      response.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': '1024',
      });
      response.flushHeaders();
      response.write('{"ok":true,"data":');
      setImmediate(() => response.socket?.destroy());
    });
    const port = await listen(server);
    try {
      await expect(request(port)).rejects.toThrow(/aborted|closed before completion/);
    } finally {
      await close(server);
    }
  });

  it.each([
    ['empty', ''],
    ['HTML', '<!doctype html><title>proxy error</title>'],
    ['malformed JSON', '{"ok":true'],
  ])('classifies a real successful %s response as typed invalid JSON', async (_label, body) => {
    const server = http.createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(body);
    });
    const port = await listen(server);
    try {
      const response = await request(port);
      const parsed = parseRuntimeFlowerJSON(response.body);
      expect(runtimeFlowerInvalidJSONError(response, parsed)).toEqual({
        code: 'runtime_flower_invalid_json',
        message: 'Flower returned an invalid JSON response.',
        status: 200,
      });
    } finally {
      await close(server);
    }
  });
});

describe('requestRuntimeFlowerHTTP', () => {
  it('keeps a slow response owned until completion without a socket timeout', async () => {
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    let calls = 0;
    const server = http.createServer((_request, response) => {
      calls++; started(); release = () => response.end('{"ok":true}');
    });
    const port = await listen(server);
    const spy = vi.spyOn(http, 'request');
    try {
      const pending = requestRuntimeFlowerHTTP(new URL(`http://127.0.0.1:${port}/threads`), { method: 'GET', path: '/threads' });
      await ready;
      expect(spy.mock.calls.at(-1)?.[1]).toMatchObject({ timeout: 0 });
      await new Promise(resolve => setTimeout(resolve, 60));
      release();
      await expect(pending).resolves.toMatchObject({ status: 200, body: '{"ok":true}' });
      expect(calls).toBe(1);
    } finally { spy.mockRestore(); await close(server); }
  });

  it('honors a request-specific timeout for bootstrap reads', async () => {
    const server = http.createServer((_request, _response) => {
      // Keep the socket open until the client-side deadline fires.
    });
    const port = await listen(server);
    try {
      const pending = requestRuntimeFlowerHTTP(
        new URL(`http://127.0.0.1:${port}/threads`),
        { method: 'GET', path: '/threads' },
        { timeoutMs: 20 },
      );
      await expect(pending).rejects.toThrow(/timed out/i);
      await pending.catch((error: unknown) => {
        expect((error as { code?: string }).code).toBe('runtime_flower_timeout');
      });
    } finally {
      await close(server);
    }
  });
});

describe('openRuntimeFlowerHTTPStream', () => {
  it('delivers the first SSE chunk before the response ends and releases on cancellation', async () => {
    let responseEnded = false;
    const server = http.createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.flushHeaders();
      response.write('data: {"kind":"ready"}\n\n');
      response.once('close', () => { responseEnded = true; });
    });
    const port = await listen(server);
    try {
      const spy = vi.spyOn(http, 'request');
      const stream = openRuntimeFlowerHTTPStream(new URL(`http://127.0.0.1:${port}/stream`));
      expect(spy.mock.calls.at(-1)?.[1]).toMatchObject({ timeout: 0 });
      spy.mockRestore();
      const incoming = await stream.response;
      const [chunk] = await once(incoming, 'data') as [Buffer];
      expect(chunk.toString('utf8')).toContain('"kind":"ready"');
      expect(responseEnded).toBe(false);
      const closed = once(incoming, 'close');
      stream.request.destroy();
      incoming.destroy();
      await closed;
    } finally {
      await close(server);
    }
  });
});

describe('runtimeFlowerDeleteQuery', () => {
  it('accepts only the exact force=true query', () => {
    expect(runtimeFlowerDeleteQuery(new URL('http://runtime.test/thread?force=true'))).toBe(true);
  });

  it.each([
    '',
    '?force=false',
    '?force=1',
    '?force=True',
    '?force=true&force=true',
    '?force=true&extra=1',
    '?extra=1&force=true',
    '?force=%74rue',
  ])('rejects non-canonical delete query %s', (query) => {
    expect(runtimeFlowerDeleteQuery(new URL(`http://runtime.test/thread${query}`))).toBe(false);
  });
});

describe('invalidateRuntimeFlowerAccessOnStatus', () => {
	it('invalidates only the challenged runtime cookie after a streamed upload returns 423', () => {
		const cache = new Map([
			['http://runtime-a.test', 'expired-cookie'],
			['http://runtime-b.test', 'other-cookie'],
		]);
		expect(invalidateRuntimeFlowerAccessOnStatus(cache, 'http://runtime-a.test', 200)).toBe(false);
		expect(cache.get('http://runtime-a.test')).toBe('expired-cookie');

		expect(invalidateRuntimeFlowerAccessOnStatus(cache, 'http://runtime-a.test', 423)).toBe(true);
		expect(cache.has('http://runtime-a.test')).toBe(false);
		expect(cache.get('http://runtime-b.test')).toBe('other-cookie');
	});
});

describe('runtimeFlowerPrivateBridgeHeaders', () => {
	const token = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

	it('injects the validated private bridge token and replaces caller-supplied variants', () => {
		expect(runtimeFlowerPrivateBridgeHeaders(
			{ local_ui_bridge_token: token },
			{ Accept: 'application/json', 'x-redeven-desktop-bridge-token': 'spoofed' },
		)).toEqual({
			Accept: 'application/json',
			'X-Redeven-Desktop-Bridge-Token': token,
		});
	});

	it('fails closed when the startup report has no valid private bridge token', () => {
		expect(() => runtimeFlowerPrivateBridgeHeaders({})).toThrow(
			/Desktop startup report is missing private Local UI bridge authorization/u,
		);
	});
});

it.each(['headers', 'body'])('cancels a detail HTTP request during %s', async phase => {
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  const server = http.createServer((_request, response) => {
    if (phase === 'body') { response.writeHead(200, { 'Content-Type': 'application/json' }); response.write('{'); }
    ready();
  });
  const port = await listen(server); const controller = new AbortController();
  try {
    const pending = requestRuntimeFlowerHTTP(new URL('http://127.0.0.1:' + port + '/'), { method: 'GET', path: '/' }, { signal: controller.signal });
    const rejected = expect(pending).rejects.toThrow(/abort|cancel/i);
    await started; controller.abort(); await rejected;
  } finally { server.closeAllConnections(); await close(server); }
});

it('cancels a 423 authorization wait without dispatching a late retry', async () => {
  const controller = new AbortController();
  let finish!: (headers: Record<string, string>) => void;
  const authorize = vi.fn().mockResolvedValueOnce({ Authorization: 'first' }).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const response = { status: 423, body: '{}', bytes: Buffer.from('{}'), headers: {} };
  const request = vi.fn(async () => response);
  const invalidateAccess = vi.fn();
  const pending = requestRuntimeFlowerWithAccess({ signal: controller.signal, authorize, request, invalidateAccess });
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(authorize).toHaveBeenCalledTimes(2));
  controller.abort(); await rejected;
  finish({ Authorization: 'late' }); await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(1); expect(invalidateAccess).toHaveBeenCalledOnce();
});
it('releases shared preparation listeners when authorization fails or a read is already cancelled', async () => {
  const controller = new AbortController(); controller.abort(); const authorize = vi.fn(); const request = vi.fn();
  await expect(requestRuntimeFlowerWithAccess({ signal: controller.signal, authorize, request, invalidateAccess: vi.fn() })).rejects.toMatchObject({ name: 'AbortError' });
  expect(authorize).not.toHaveBeenCalled(); expect(request).not.toHaveBeenCalled();
});
