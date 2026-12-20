import { describe, it, expect } from 'vitest';
import { canInsertBlock, sourceHeadings } from './structure';

describe('Document structure', () => {
  it('retains exact duplicate offsets and ignores fenced headings', () => {
    const text = '## Same\n\n```js\n## Same\n```\n\nSubhead\n-------\n\n## Same';
    expect(sourceHeadings(text)).toEqual([
      { level: 2, title: 'Same', offset: 0 },
      { level: 2, title: 'Subhead', offset: text.indexOf('Subhead') },
      { level: 2, title: 'Same', offset: text.lastIndexOf('## Same') },
    ]);
  });
  it('allows the menu only on an empty nonliteral line', () => {
    expect(canInsertBlock('', 0)).toBe(true);
    expect(canInsertBlock('one\n\n', 5)).toBe(true);
    expect(canInsertBlock('url', 2)).toBe(false);
    expect(canInsertBlock('~~~\n\n~~~', 4)).toBe(false);
    expect(canInsertBlock('<pre>\n\n</pre>', 6)).toBe(false);
  });
});
