import { describe, expect, it } from 'vitest';
import { readingMessage } from './flowerReadingMessageProjection';
import { createFlowerReadingDocument, readingRoot, type ReadingNode } from './flowerReadingDocument';

const row = (item: NonNullable<ReadingNode['item']>): ReadingNode => ({ key: { kind: 'item', id: 'msg' }, created_at: '2026-01-01T00:00:00Z', revision: 7, turn_id: 'turn', run_id: 'run', item });

describe('committed reading messages', () => {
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
});
