import { describe, expect, it } from 'vitest';
import { normalizePluginComment, type PluginCommentSnapshot } from './pluginCommentSnapshot';
const capture = () => ({ original: new File(['png'], 'original.png', { type: 'image/png' }), width: 640, height: 360, sha256: 'a'.repeat(64),
  artifactID: 'artifact-1', generation: 1, version: '1.0.0', capturedAt: '2026-11-16T00:00:00.000Z', source: 'capture' as const });
const annotation = { kind: 'rectangle' as const, x: 40, y: 50, width: 100, height: 60 };
describe('immutable image comment drafts', () => {
  it('migrates released single-comment coordinates and preserves the same original file', () => {
    const original = capture();
    const migrated = normalizePluginComment({ schema: 1, text: 'Keep this target', capture: { ...original, annotation } })!;
    expect(migrated.schema).toBe(2); expect(migrated.comments).toEqual([{ id: 'retained-1', text: 'Keep this target', annotation }]);
    expect(migrated.capture!.original).toBe(original.original); expect(migrated.capture).not.toHaveProperty('annotation');
    expect(normalizePluginComment(migrated)).toEqual(migrated);
    expect(normalizePluginComment('Keep this unsent text')!.comments[0].text).toBe('Keep this unsent text');
  });
  it('validates every comment against the same immutable image', () => {
    const value: PluginCommentSnapshot = { schema: 2, capture: capture(), comments: [{ id: 'a', text: 'One', annotation }, { id: 'b', text: 'Two', annotation: { kind: 'point', x: 500, y: 100 } }] };
    expect(normalizePluginComment(value)).toEqual(value);
    for (const comments of [ [...value.comments, value.comments[0]], [{ ...value.comments[0], annotation: { ...annotation, width: 800 } }],
      [{ ...value.comments[0], text: 'x'.repeat(4001) }], [value.comments[0], { id: 'b', text: 'Unplaced' }],
      Array.from({ length: 21 }, (_, index) => ({ ...value.comments[0], id: String(index) })) ]) {
      expect(() => normalizePluginComment({ ...value, comments })).toThrow();
    }
    expect(() => normalizePluginComment({ ...value, capture: undefined })).toThrow();
  });
});
