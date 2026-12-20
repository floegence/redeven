import { describe, it, expect } from 'vitest';
import { canMention, canInsertBlock, sourceHeadings } from './structure';

describe('Document structure', () => {
  it('retains exact duplicate offsets and ignores fenced headings', () => {
    const text = '## Same\n\n```js\n## Same\n```\n\nSubhead\n-------\n\n## Same';
    expect(sourceHeadings(text)).toEqual([
      { level: 2, title: 'Same', offset: 0 },
      { level: 2, title: 'Subhead', offset: text.indexOf('Subhead') },
      { level: 2, title: 'Same', offset: text.lastIndexOf('## Same') },
    ]);
  });
  it('offers references in prose and keeps code literal', () => {
    expect(canMention('See ', 4)).toBe(true);
    expect(canMention('~~~\ncode ', 9)).toBe(false);
    expect(canMention('a `some `', 8)).toBe(false);
    expect(canMention('    ', 4)).toBe(false);
  });
  it('allows the menu only on an empty nonliteral line', () => {
    expect(canInsertBlock('', 0)).toBe(true);
    expect(canInsertBlock('one\n\n', 5)).toBe(true);
    expect(canInsertBlock('url', 2)).toBe(false);
    expect(canInsertBlock('~~~\n\n~~~', 4)).toBe(false);
    expect(canInsertBlock('<pre>\n\n</pre>', 6)).toBe(false);
  });
});
