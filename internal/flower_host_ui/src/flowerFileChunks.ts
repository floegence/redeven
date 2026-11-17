export type FlowerFileChunk = Readonly<{ bytes: string; next_offset: number; size: number; version: string; media_type?: string }>;
/** One validated, cancellable read path for downloads and in-dialog previews. */
export async function* readFlowerFileChunks(
  read: (offset: number) => Promise<FlowerFileChunk>,
  signal: AbortSignal,
): AsyncGenerator<{ bytes: Uint8Array<ArrayBuffer>; size: number }> {
  let offset = 0,
    version: string | undefined,
    size: number | undefined;
  for (;;) {
    signal.throwIfAborted();
    const chunk = await read(offset);
    signal.throwIfAborted();
    const bytes = Uint8Array.from(atob(chunk.bytes), (c) => c.charCodeAt(0));
    if (
      !Number.isSafeInteger(chunk.size) ||
      chunk.size < 0 ||
      chunk.next_offset !== offset + bytes.length ||
      chunk.next_offset > chunk.size ||
      bytes.length > 256 * 1024 ||
      (bytes.length === 0 && offset !== chunk.size) ||
      !chunk.version ||
      (version !== undefined && chunk.version !== version) ||
      (size !== undefined && chunk.size !== size)
    )
      throw new Error('File changed during download.');
    version = chunk.version;
    size = chunk.size;
    yield { bytes, size };
    offset = chunk.next_offset;
    if (offset === chunk.size) break;
  }
}
