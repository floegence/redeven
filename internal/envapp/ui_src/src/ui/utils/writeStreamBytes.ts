import type { ByteStream } from '@floegence/flowersec-core';

export async function writeStreamBytes(stream: Pick<ByteStream, 'write'>, bytes: Uint8Array): Promise<void> {
  for (let offset = 0; offset < bytes.byteLength;) {
    const remaining = bytes.subarray(offset);
    const written = await stream.write(remaining);
    if (!Number.isSafeInteger(written) || written <= 0 || written > remaining.byteLength) {
      throw new Error('Invalid stream write count');
    }
    offset += written;
  }
}
