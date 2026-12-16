import { describe, expect, it, vi } from 'vitest';
import { openReadFileStreamChannel, openFileByteStream, readFileBytesOnce, streamFileBytes } from './fileStreamReader';

function createSession(meta: Record<string, unknown>, bytes: Uint8Array) {
  const body = new TextEncoder().encode(`${JSON.stringify(meta)}\n`);
  const firstRead = new Uint8Array(body.byteLength + bytes.byteLength);
  firstRead.set(body);
  firstRead.set(bytes, body.byteLength);
  const stream = {
    read: vi.fn<() => Promise<Uint8Array | null>>().mockResolvedValueOnce(firstRead).mockResolvedValue(null),
    write: vi.fn(async (data: Uint8Array) => data.byteLength),
    closeWrite: vi.fn(async () => undefined),
    reset: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };
  const session = { openStream: vi.fn(async () => stream) };
  return { session, stream };
}

describe('fileStreamReader', () => {
  it('cancels while waiting for metadata and requests a complete document', async () => {
    const {session, stream} = createSession({}, new Uint8Array());
    const controller = new AbortController();
    stream.read.mockReset().mockImplementationOnce(async () => {
      controller.abort();
      return new TextEncoder().encode('{"ok":true,"content_len":1}\n');
    });
    await expect(openReadFileStreamChannel({client: session as never, path: '/report.html',
      maxBytes: 20 << 20, requireComplete: true, signal: controller.signal})).rejects.toMatchObject({name: 'AbortError'});
    expect(JSON.parse(new TextDecoder().decode(stream.write.mock.calls[0][0]))).toEqual({
      path: '/report.html', offset: 0, max_bytes: 20 << 20, require_complete: true,
    });
    expect(stream.reset).toHaveBeenCalledOnce();
    expect(stream.close).toHaveBeenCalledOnce();
  });
  it.each([0, 3])('finishes both directions before closing a completed %i-byte read', async (size) => {
    const bytes = new Uint8Array(size);
    const { session, stream } = createSession({ ok: true, content_len: size }, bytes);
    const result = await readFileBytesOnce({ client: session as any, path: '/preview' });
    expect(result.bytes).toEqual(bytes);
    expect(stream.write).toHaveBeenCalledBefore(stream.closeWrite);
    expect(stream.closeWrite).toHaveBeenCalledBefore(stream.read);
    expect(stream.read).toHaveBeenCalledTimes(2);
    expect(stream.read.mock.invocationCallOrder[1]).toBeLessThan(stream.close.mock.invocationCallOrder[0]);
    expect(stream.reset).not.toHaveBeenCalled();
  });

  it('closes a partially consumed download without waiting for more bytes', async () => {
    const { session, stream } = createSession({ ok: true, content_len: 4 }, new Uint8Array(4));
    const file = await openFileByteStream({ client: session as any, path: '/preview', chunkSize: 2 });
    await file.chunks.next();
    await file.chunks.return(file.meta);
    expect(stream.read).toHaveBeenCalledOnce();
    expect(stream.close).toHaveBeenCalledOnce();
  });

  it('releases the stream when the final read fails after the full body', async () => {
    const { session, stream } = createSession({ ok: true, content_len: 1 }, new Uint8Array([42]));
    stream.read.mockRejectedValueOnce(new Error('closed'));
    const { bytes } = await readFileBytesOnce({ client: session as any, path: '/preview' });
    expect([...bytes]).toEqual([42]);
    expect(stream.read).toHaveBeenLastCalledWith({ signal: expect.any(AbortSignal) });
    expect(stream.close).toHaveBeenCalledOnce();
  });

  it('sends one complete request across short SDK writes', async () => {
    const { session, stream } = createSession({ ok: true, content_len: 0 }, new Uint8Array());
    const accepted: number[] = [];
    stream.write.mockImplementation(async bytes => {
      const part = bytes.subarray(0, 3);
      accepted.push(...part);
      return part.byteLength;
    });
    const file = await openFileByteStream({ client: session as any, path: '/preview' });
    await file.chunks.next();
    expect(new TextDecoder().decode(Uint8Array.from(accepted))).toBe('{"path":"/preview","offset":0,"max_bytes":0}\n');
  });

  it('closes on a failed partial write without retrying the frame', async () => {
    const { session, stream } = createSession({ ok: true, content_len: 0 }, new Uint8Array());
    stream.write.mockResolvedValueOnce(3).mockRejectedValueOnce(new Error('write failed'));
    await expect(openFileByteStream({ client: session as any, path: '/preview' })).rejects.toThrow('write failed');
    expect(stream.write).toHaveBeenCalledTimes(2);
    expect(stream.closeWrite).not.toHaveBeenCalled();
    expect(stream.close).toHaveBeenCalledOnce();
  });

  it('streams file bytes in configured chunks and closes the channel', async () => {
	const { session, stream } = createSession({ ok: true, content_len: 5, file_size: 5 }, new Uint8Array(5));

    const chunks: Array<{ length: number; bytesRead: number }> = [];
    for await (const part of streamFileBytes({
	  client: session as any,
      path: '/workspace/app.log',
      chunkSize: 2,
    })) {
      chunks.push({ length: part.bytes.byteLength, bytesRead: part.bytesRead });
    }

	expect(new TextDecoder().decode(stream.write.mock.calls[0]?.[0])).toBe('{"path":"/workspace/app.log","offset":0,"max_bytes":0}\n');
    expect(chunks).toEqual([
      { length: 2, bytesRead: 2 },
      { length: 2, bytesRead: 4 },
      { length: 1, bytesRead: 5 },
    ]);
    expect(stream.closeWrite).toHaveBeenCalledOnce();
    expect(stream.read).toHaveBeenCalledTimes(2);
    expect(stream.close).toHaveBeenCalledTimes(1);
  });

  it('absorbs a rejected reset when an abort signal interrupts consumption', async () => {
		const { session, stream: byteStream } = createSession({ ok: true, content_len: 4, file_size: 4 }, new Uint8Array(4));
		byteStream.reset.mockRejectedValueOnce(new Error('RPC transport or response decode error'));
	const controller = new AbortController();

    const stream = await openFileByteStream({
	  client: session as any,
      path: '/workspace/app.log',
      chunkSize: 2,
      signal: controller.signal,
    });
    controller.abort();

    await expect(async () => {
      for await (const _part of stream.chunks) {
        // No-op.
      }
    }).rejects.toThrow('Download canceled.');
	expect(byteStream.reset).toHaveBeenCalledTimes(1);
	expect(byteStream.close).toHaveBeenCalledTimes(1);
  });
});
