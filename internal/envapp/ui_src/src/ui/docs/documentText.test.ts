import { describe, expect, it } from 'vitest';
import { recentTurns, reviewedContent, reviewedMarkdown } from './documentText';

describe('Redi writing scope', () => {
  it('limits model context to the most recent complete pairs by count and UTF-8 bytes', () => {
    const turns = Array.from({ length: 9 }, (_, i) => ({ request: String(i), reply: 'reply', ask: true }));
    expect(recentTurns(turns)).toEqual(turns.slice(-6));
    const large = { request: 'draft', reply: '界'.repeat(17000), ask: false };
    expect(recentTurns([...turns, large, large])).toEqual([large]);
  });
  it('saves only included changes in a copy and keeps the body for title-only suggestions', () => {
    const base = { title: 'Old', markdown: 'Draft' };
    const title = { before: 'Old', after: 'New', title: true };
    expect(reviewedContent(base, [title], [0])).toEqual({ ...base, title: 'New' });
    expect(reviewedContent(base, [title, { before: 'Draft', after: 'Final' }], [1])).toEqual({
      ...base,
      markdown: 'Final',
    });
  });
  it('preserves separators, unchanged context, deletions and repeated text by position', () => {
    const parts = [
      { before: 'old\r\n\r\n', after: 'new\r\n\r\n' },
      { before: 'body\n\n' },
      { before: 'old\r\n\r\n', after: '' },
      { before: '', after: 'more' },
    ];
    expect(reviewedMarkdown(parts, [2, 3])).toBe('old\r\n\r\nbody\n\nmore');
    expect(reviewedMarkdown(parts, [0])).toBe('new\r\n\r\nbody\n\nold\r\n\r\n');
  });
});
