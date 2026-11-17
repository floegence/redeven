import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import { parseAskFlowerContextActionEnvelope } from '../contextActionWire';
import { parseChatContextAction, parseChatMessageReferences, visualCommentOriginalName } from './flowerChatContextModel';

type WireFixture = Readonly<{
  name: string;
  expect_kind: string;
  expect_label: string;
  action: unknown;
}>;

const fixtures = JSON.parse(fs.readFileSync(
  new URL('../../../ai/testdata/context_action_wire_v2.json', import.meta.url),
  'utf8',
)) as WireFixture[];

const baseAction = {
  schema_version: 2,
  action_id: 'assistant.ask.flower',
  provider: 'flower',
  target: { target_id: 'current', locality: 'auto' },
  source: { surface: 'file_preview' },
  context: [{ kind: 'file_path', path: '/workspace/index.ts', is_directory: false }],
  presentation: { label: 'Ask Flower', priority: 100 },
};

describe('Flower chat linked context parser', () => {
  it('shows the same frozen coordinates before and after admission without changing the snapshot', () => {
    const text = JSON.stringify({ visual_comment: { schema: 1, version: '0.1.2', annotation: { kind: 'point', x: 137, y: 241 },
      original_name: 'comment-original.png', annotated_name: 'comment.png', original_sha256: 'a'.repeat(64), annotated_sha256: 'b'.repeat(64) } });
    const reference = { reference_id: 'comment-1', kind: 'text' as const, label: 'Comment', text };
    const admitted = parseChatMessageReferences([reference])!.chips[0];
    const queued = parseChatContextAction({ ...baseAction, context: [{ kind: 'text_snapshot', title: 'Comment', content: text }] })!.chips[0];
    expect(admitted.detail).toBe('0.1.2 · ① 137, 241');
    expect(queued.detail).toBe(admitted.detail);
    expect(admitted.action).toMatchObject({ type: 'open_text_preview', body: text });
    expect(visualCommentOriginalName([reference])).toBe('comment-original.png');
    expect(visualCommentOriginalName([{ ...reference, text: text.replace('comment-original.png', 'unrelated.png') }])).toBeUndefined();
    expect(visualCommentOriginalName([{ ...reference, text: 'ordinary text' }])).toBeUndefined();
    expect(visualCommentOriginalName([{ ...reference, text: '{invalid json' }])).toBeUndefined();
  });
  it('presents multiple image markers without exposing raw metadata or losing original-image disclosure', () => {
    const text = JSON.stringify({ visual_comment: { schema: 2, version: '1.0.0', comments: [
      { marker: 1, text: 'Refine button', annotation: { kind: 'point', x: 100, y: 200 } },
      { marker: 2, text: 'Spacing', annotation: { kind: 'rectangle', x: 300, y: 400, width: 50, height: 30 } },
    ], original_name: 'comment-original.png', annotated_name: 'comment.png', original_sha256: 'a'.repeat(64), annotated_sha256: 'b'.repeat(64) } });
    const reference = { reference_id: 'comments', kind: 'text' as const, label: 'Comments', text };
    const admitted = parseChatMessageReferences([reference])!.chips[0];
    const queued = parseChatContextAction({ ...baseAction, context: [{ kind: 'text_snapshot', title: 'Comments', content: text }] })!.chips[0];
    expect(admitted.detail).toBe('1.0.0 · 1 · 100, 200 / 2 · 300, 400');
    expect(queued.detail).toBe(admitted.detail);
    expect(admitted.action).toMatchObject({ body: text });
    expect(visualCommentOriginalName([reference])).toBe('comment-original.png');
  });
  it('keeps grouped region references compact through admission and discloses the original screenshot', () => {
    const text = JSON.stringify({ visual_comment: { schema: 3, version: '1.0.1', comments: [{ text: 'Refine both roofs', regions: [
      { marker: 1, annotation: { kind: 'point', x: 100, y: 200 } },
      { marker: 2, annotation: { kind: 'rectangle', x: 300, y: 400, width: 50, height: 30 } },
    ] }], original_name: 'comment-original.png', annotated_name: 'comment.png', original_sha256: 'a'.repeat(64), annotated_sha256: 'b'.repeat(64) } });
    const reference = { reference_id: 'grouped', kind: 'text' as const, label: 'Comment', text };
    const admitted = parseChatMessageReferences([reference])!.chips[0];
    const queued = parseChatContextAction({ ...baseAction, context: [{ kind: 'text_snapshot', title: 'Comment', content: text }] })!.chips[0];
    expect(admitted.detail).toBe('1.0.1 · 1 · 100, 200 / 2 · 300, 400');
    expect(queued.detail).toBe(admitted.detail);
    expect(admitted.action).toMatchObject({ body: text });
    expect(visualCommentOriginalName([reference])).toBe('comment-original.png');
  });
  it('preserves restored reference kinds and truncation before canonical send confirmation', () => {
    const display = parseChatContextAction({ ...baseAction, source: { surface: 'flower_composer' }, context: [
      { kind: 'reference_snapshot', reference_snapshot: { kind: 'terminal', label: 'Build output', text: 'captured output', truncated: true } },
    ] });
    expect(display?.chips[0]).toMatchObject({ kind: 'terminal', tone: 'terminal', label: 'Build output', truncated: true,
      action: { type: 'open_text_preview', body: 'captured output', truncated: true } });
  });
  it('previews a frozen thread snapshot only when the canonical target agrees', () => {
    const snapshot = { runtime_id: 'env:local-environment', thread_id: 'thread-source', title: 'Frozen title', status: 'idle', working_dir: '/workspace', created_at_ms: 1, updated_at_ms: 2, captured_at_ms: 3 };
    const reference = { reference_id: 'thread-ref', kind: 'thread' as const, referenced_thread_id: snapshot.thread_id, label: snapshot.title, text: JSON.stringify(snapshot) };
    expect(parseChatMessageReferences([reference])?.chips[0]?.action).toMatchObject({ type: 'open_thread_preview', thread: snapshot });
    expect(parseChatMessageReferences([{ ...reference, referenced_thread_id: 'other-thread' }])?.chips[0]?.action).toBeNull();
    expect(parseChatMessageReferences([{ ...reference, text: '{invalid}' }])?.chips[0]?.action).toBeNull();
  });
  it('projects ordered canonical references without accepting host ResourceRef fields', () => {
    const longUnicode = '引用内容'.repeat(80);
    const display = parseChatMessageReferences([
      { reference_id: 'ref-text', kind: 'text', label: 'Quoted selection', text: longUnicode, truncated: true },
      { reference_id: 'ref-file', kind: 'file', label: 'src/index.ts' },
      { reference_id: 'ref-dir', kind: 'directory', label: 'src' },
      { reference_id: 'ref-terminal', kind: 'terminal', label: 'Terminal output', text: 'pnpm test\nPASS' },
      { reference_id: 'ref-process', kind: 'process', label: 'vite (4242)' },
    ]);

    expect(display?.authority).toBe('canonical_references');
    expect(display?.chips.map((chip) => chip.kind)).toEqual(['text', 'file', 'directory', 'terminal', 'process']);
    expect(display?.chips.map((chip) => chip.id)).toEqual([
      'ref-text',
      'ref-file',
      'ref-dir',
      'ref-terminal',
      'ref-process',
    ]);
    expect(Array.from(display?.chips[0]?.detail ?? '')).toHaveLength(99);
    expect(display?.chips[0]?.action).toMatchObject({
      type: 'open_text_preview',
      body: longUnicode,
      context_index: 0,
    });
    expect(display?.chips[0]).toMatchObject({ truncated: true });
    expect(display?.chips[0]?.action).toMatchObject({ truncated: true });
		expect(display?.chips[1]?.action).toEqual({
			type: 'open_canonical_reference',
			reference_id: 'ref-file',
		});
		expect(display?.chips[2]?.action).toEqual({
			type: 'open_canonical_reference',
			reference_id: 'ref-dir',
		});
    expect(display?.chips[4]).toMatchObject({ detail: '', action: null });
    expect(JSON.stringify(display)).not.toContain('resource_ref');
  });

  it('recognizes frozen Activity page facts without changing preview content or authority', () => {
    const text = JSON.stringify({ environment: { id: 'env', name: 'Development' }, page: { id: 'files', name: 'Files' }, captured_at: '2026-10-16T00:00:00Z', state: { directory: '/workspace' } });
    const display = parseChatMessageReferences([{ reference_id: 'page', kind: 'text', label: 'Files', text }]);
    expect(display?.chips[0]).toMatchObject({ tone: 'page_context', action: { type: 'open_text_preview', body: text } });
    expect(parseChatContextAction({ ...baseAction, source: { surface: 'flower_composer' }, context: [{ kind: 'text_snapshot', title: 'Files', content: text }] })?.chips[0])
      .toMatchObject({ tone: 'page_context', action: { type: 'open_text_preview', body: text } });
    for (const ordinary of ['selected code', '{"page":{"id":"files"}}', text.slice(0, -2)]) {
      expect(parseChatMessageReferences([{ reference_id: 'text', kind: 'text', label: 'Files', text: ordinary }])?.chips[0].tone).toBe('selection');
    }
  });

  it('returns no canonical reference display for an empty list', () => {
    expect(parseChatMessageReferences([])).toBeNull();
  });

  it.each(fixtures)('parses shared wire fixture $name', (fixture) => {
    const parsed = parseAskFlowerContextActionEnvelope(fixture.action);
    const display = parseChatContextAction(fixture.action);
    const canonical = fixture.name.startsWith('canonical_');
    expect(parsed !== null).toBe(canonical);
    expect(display !== null).toBe(canonical);
    if (canonical) {
      expect(display?.chips).toHaveLength(1);
      expect(display?.authority).toBe('queued_context_action');
      expect(display?.chips[0]).toMatchObject({
        kind: fixture.expect_kind,
        label: fixture.expect_label,
      });
    }
  });

  it('builds indexed host actions for mixed file and directory context', () => {
    const display = parseChatContextAction({
      ...baseAction,
      source: { surface: 'file_browser' },
      context: [
        { kind: 'file_path', path: '/workspace/index.ts', is_directory: false },
        { kind: 'file_path', path: '/workspace/src', is_directory: true },
      ],
    });

    expect(display?.chips[0]?.action).toEqual({
      type: 'open_linked_file_preview',
      path: '/workspace/index.ts',
      context_index: 0,
    });
    expect(display?.chips[1]?.action).toEqual({
      type: 'open_linked_directory_browser',
      path: '/workspace/src',
      context_index: 1,
    });
  });

  it('rejects queued text context without canonical content', () => {
    const action = {
      ...baseAction,
      source: { surface: 'git_browser' },
      context: [{ kind: 'text_snapshot', title: 'Git changes' }],
    };

    expect(parseAskFlowerContextActionEnvelope(action)).toBeNull();
    expect(parseChatContextAction(action)).toBeNull();
  });

  it('rejects the complete queued context action when any item is damaged', () => {
    const action = {
      ...baseAction,
      context: [
        baseAction.context[0],
        { kind: 'file_path', path: 42, secret: 'do not display' },
      ],
    };

    expect(parseChatContextAction(action)).toBeNull();
  });

  it('rejects wrong envelope identity and known surface-kind mismatches', () => {
    expect(parseChatContextAction({ ...baseAction, provider: 'other' })).toBeNull();
    expect(parseChatContextAction({
      ...baseAction,
      context: [{
        kind: 'process_snapshot',
        pid: 42,
        name: 'worker',
        username: 'demo',
        cpu_percent: 0,
        memory_bytes: 0,
        platform: 'darwin',
        captured_at_ms: 1000,
      }],
    })).toBeNull();
  });
});
