import { describe, expect, it } from 'vitest';
import { readingMessage } from './flowerReadingMessageProjection';
import { createFlowerReadingDocument, readingRoot, type ReadingNode } from './flowerReadingDocument';
import type { FlowerHistoryBodyRequest } from './contracts/flowerSurfaceContracts';

const row = (item: NonNullable<ReadingNode['item']>): ReadingNode => ({ key: { kind: 'item', id: 'msg' }, created_at: '2026-01-01T00:00:00Z', revision: 7, turn_id: 'turn', run_id: 'run', item });

describe('committed reading messages', () => {
  it('publishes the moved answer with its process on one leaf and stops after one continuation', async () => {
    const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, revision: 1, turn_id: 'turn', run_id: 'run', created_at: '2026-01-01T00:00:00Z' };
    const answer = row({ kind: 'assistant', canonical_ordinal: 2, final: true, text: 'Finished' });
    const page = { thread_id: 'thread', generation: 1, parent: readingRoot };
    const cursor = (anchor: ReadingNode) => ({ ...page, scope: 'test', anchor: anchor.key });
    let changed = 0, calls = 0, nextLeaf = 'newer';
    const document = createFlowerReadingDocument('thread', async request => {
      calls++;
      expect(request.direction).toBe('after');
      if (!request.cursor) return { ...page, leaf_id: 'final', nodes: [{ ...process, revision: 2 }], next: cursor(process) };
      expect(request.cursor.anchor).toEqual(process.key);
      return { ...page, leaf_id: nextLeaf, nodes: [answer], next: cursor(answer) };
    }, () => { changed++; });
    try {
      document.acceptOpening({ ...page, leaf_id: 'streaming', nodes: [process] });
      const initial = changed;
      expect(await document.refresh(false)).toEqual({ from: 'final', to: 'newer' });
      expect(document.rows(readingRoot)).toEqual([process]);
      expect(changed).toBe(initial);
      nextLeaf = 'final';
      expect(await document.refresh(false)).toBe(true);
      expect(changed).toBe(initial + 1);
      expect(document.rows(readingRoot)).toEqual([{ ...process, revision: 2 }, answer]);
      expect(document.hasMore(readingRoot, 'after')).toBe(true);
      expect(calls).toBe(4);
    } finally { document.dispose(); }
  });

  it.each(['before', 'after'] as const)('requires every committed UTF-8 chunk when reading %s', async direction => {
    const answer = row({ kind: 'assistant', canonical_ordinal: 1, body: { source_id: 'msg', field: 'content', bytes: 10, preview_bytes: 0 } });
    const document = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', parent, generation: 1, leaf_id: 'leaf', nodes: [answer] }), () => {});
    const read = async (_id: string, request: FlowerHistoryBodyRequest) => {
      const start = request.before ? new Map([[10, 4], [4, 0]]).get(request.offset_bytes)! : request.offset_bytes;
      expect([0, 4]).toContain(start);
      return { ...request, offset_bytes: start, thread_id: 'thread', bytes: 10, through_bytes: 10, text: start === 0 ? '🌸' : '终。' };
    };
    try {
      await document.read(readingRoot, 'before');
      await document.hydrateText(readingRoot, answer, read, new AbortController().signal, direction);
      const partial = document.rows(readingRoot)[0];
      expect(partial.item?.text).toBeUndefined();
      expect(partial.textRange?.parts).toEqual([direction === 'before' ? { start: 4, text: '终。' } : { start: 0, text: '🌸' }]);
      await document.hydrateText(readingRoot, partial, read, new AbortController().signal, direction);
      expect(document.rows(readingRoot)[0].item?.text).toBe('🌸终。');
    } finally { document.dispose(); }
  });

  it.each(['before', 'after'] as const)('publishes complete Markdown automatically across the chunk limit reading %s', async direction => {
    for (const bytes of [16383, 16384, 16385, 32768, 38212, 65536, 262144]) {
      const text = '# Header\n\n'.padEnd(bytes - 6, 'x') + '\n\nDone';
      const answer = row({ kind: 'assistant', final: true, canonical_ordinal: 1, body: { source_id: 'msg', field: 'content', bytes, preview_bytes: 0 } });
      let publications = 0;
      const document = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', parent, generation: 1, leaf_id: 'leaf', nodes: [answer] }), () => { publications++; });
      const current = () => document.rows(readingRoot)[0];
      const chunks = Math.ceil(bytes / 16384);
      let reads = 0;
      try {
        await document.read(readingRoot, 'before');
        const openingPublications = publications;
        for (let i = 0; i < chunks; i++) {
          expect(current().item?.text).toBeUndefined();
          expect(publications).toBe(openingPublications);
          const more = await document.hydrateText(readingRoot, answer, async (_id, request) => {
            reads++;
            const offset = request.offset_bytes;
            const start = request.before ? Math.max(0, offset - 16384) : offset;
            const end = request.before ? offset : offset + 16384;
            return { ...request, thread_id: 'thread', bytes, offset_bytes: start, text: text.slice(start, end) };
          }, new AbortController().signal, direction);
          expect(Boolean(more)).toBe(i < chunks - 1);
        }
        expect(publications).toBe(openingPublications + 1);
        expect(reads).toBe(chunks);
        expect(current().textRange).toBeUndefined();
        expect(current().item?.body).toBeUndefined();
        expect(readingMessage('thread', current())?.message.content).toBe(text);
      } finally { document.dispose(); }
    }
  });

  it('discards a late chunk after another generation opens the same item', async () => {
    const answer = row({ kind: 'assistant', canonical_ordinal: 1, body: { source_id: 'msg', field: 'content', bytes: 6, preview_bytes: 0 } });
    const document = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', parent, generation: 1, leaf_id: 'old', nodes: [answer] }), () => {});
    const signal = new AbortController().signal;
    try {
      await document.read(readingRoot, 'before');
      await document.hydrateText(readingRoot, answer, async (_id, request) => ({ ...request, thread_id: 'thread', bytes: 6, text: 'old' }), signal);
      const replacement = row({ kind: 'assistant', canonical_ordinal: 1, text: '**New**' });
      const pending = document.hydrateText(readingRoot, answer, async (_id, request) => {
        expect(request.offset_bytes).toBe(3);
        document.acceptOpening({ thread_id: 'thread', parent: readingRoot, generation: 2, leaf_id: 'new', nodes: [replacement] });
        return { ...request, thread_id: 'thread', bytes: 6, text: 'end' };
      }, signal);
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(document.rows(readingRoot)[0]).toBe(replacement);
    } finally { document.dispose(); }
  });

  it('keeps a published body pending until its complete canonical text range is loaded', async () => {
    const text = 'a中'.repeat(9000);
    const firstChunk = 'a中'.repeat(4096);
    const bytes = new TextEncoder().encode(text).byteLength;
    const body = { source_id: 'msg', field: 'content', bytes, preview_bytes: 0 };
    const answer = row({ kind: 'assistant', canonical_ordinal: 1, body });
    const document = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', parent, generation: 1, leaf_id: 'leaf', nodes: [answer] }), () => {});
    const execution = { turn_id: 'turn', run_id: 'run' };
    const read = async (_id: string, request: FlowerHistoryBodyRequest) => {
      const start = request.offset_bytes / 2;
      return { ...request, thread_id: 'thread', bytes, text: text.slice(start, start + firstChunk.length) };
    };
    try {
      await document.read(readingRoot, 'before');
      expect(document.answerState(execution, 'msg')).toBe('loading');
      await document.hydrateText(readingRoot, answer, read, new AbortController().signal);
      const partial = document.rows(readingRoot)[0];
      expect(partial.textRange?.end).toBe(16 * 1024);
      expect(document.answerState(execution, 'msg')).toBe('loading');
      await document.hydrateText(readingRoot, partial, read, new AbortController().signal);
      const middle = document.rows(readingRoot)[0];
      expect(middle.textRange?.end).toBe(32 * 1024);
      expect(document.answerState(execution, 'msg')).toBe('loading');
      await document.hydrateText(readingRoot, middle, read, new AbortController().signal);
      expect(document.rows(readingRoot)[0].item?.text).toBe(text);
      expect(document.rows(readingRoot)[0].item?.body).toBeUndefined();
      expect(document.answerState(execution, 'msg')).toBe('ready');
    } finally { document.dispose(); }
  });

  it('retains hydrated interaction details only while the page still publishes their digest', async () => {
    let hash = 'a'.repeat(64);
    const node = () => row({ kind: 'interaction', canonical_ordinal: 10, deferred: { sha256: hash, interaction: true } });
    const document = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', parent, generation: 1, leaf_id: hash, nodes: [node()] }), () => {});
    const current = () => document.rows(readingRoot)[0];
    try {
      await document.read(readingRoot, 'before');
      await document.hydrateDetails(readingRoot, current(), async () => ({ interaction: { id: 'question', turn_id: 'turn', run_id: 'run', kind: 'input', resolved: false } }), new AbortController().signal);
      const hydrated = current();
      expect(hydrated.item?.interaction?.resolved).toBe(false);
      await document.refresh();
      expect(current()).toBe(hydrated);
      hash = 'b'.repeat(64);
      await document.refresh();
      expect(current().item?.deferred?.sha256).toBe(hash);
      expect(current().item?.interaction).toBeUndefined();
    } finally { document.dispose(); }
  });

  it.each(['applied', 'cancelled'] as const)('replaces hydrated pending steering with %s on the same message', async status => {
    let settled = false;
    const node = () => row({ kind: 'steering', canonical_ordinal: 10, text: 'continue', deferred: { sha256: (settled ? 'b' : 'a').repeat(64), steering: true } });
    const document = createFlowerReadingDocument('thread', async ({ parent }) => ({ thread_id: 'thread', parent, generation: 1, leaf_id: settled ? 'retry' : 'old', nodes: [node()] }), () => {});
    const current = () => document.rows(readingRoot)[0];
    const hydrate = () => document.hydrateDetails(readingRoot, current(), async () => ({ steering: settled ? { status, reason: status === 'cancelled' ? 'stopped' : undefined } : { status: 'pending' } }), new AbortController().signal);
    try {
      await document.read(readingRoot, 'before');
      await hydrate();
      expect(readingMessage('thread', current())?.message.steering?.status).toBe('pending');
      settled = true;
      await document.refresh(true);
      await hydrate();
      expect(document.rows(readingRoot)).toHaveLength(1);
      expect(readingMessage('thread', current())?.message).toMatchObject({ id: 'msg', content: 'continue', steering: { status } });
    } finally { document.dispose(); }
  });

  it('renders the canonical prose, localized reference metadata and attachment as one user row', () => {
    const entry = readingMessage('child', row({ kind: 'user', canonical_ordinal: 50003, text: '看这个文件',
      references: [{ reference_id: 'source', kind: 'text', label: '摘录' }],
      attachments: [{ name: 'result.txt', mime_type: 'text/plain', size_bytes: 7 }] }));
    expect(entry?.message).toMatchObject({ thread_id: 'child', turn_id: 'turn', run_id: 'run', canonical_ordinal: 50003, references: [{ label: '摘录' }] });
    expect(entry?.blocks).toMatchObject([{ type: 'file', name: 'result.txt' }, { type: 'content', content: '看这个文件' }]);
  });

  it('retains message and Markdown block identities when a long answer is admitted', () => {
    const facts = { kind: 'assistant', canonical_ordinal: 50009, final: true } as const;
    const before = readingMessage('child', row({ ...facts, body: { field: 'content', bytes: 65000, preview_bytes: 0, source_id: 'msg' } }));
    const after = readingMessage('child', row({ ...facts, text: 'a'.repeat(65000) }));
    expect(before?.key).toBe(after?.key);
    expect(before?.blocks[0].key).toBe(after?.blocks[0].key);
    expect(after?.message.body_pending).toBeUndefined();
    expect(after?.message.content.length).toBe(65000);
  });

  it('omits reasoning items from historical transcript rows without hydrating their bodies', () => {
    const reasoning = row({ kind: 'thinking', canonical_ordinal: 50010, text: '', body: { field: 'content', bytes: 12000, preview_bytes: 0, source_id: 'reasoning' } });
    expect(readingMessage('child', reasoning)).toBeUndefined();
    expect(reasoning.item?.body?.source_id).toBe('reasoning');
  });
});
