import { describe, it, expect } from 'vitest';
import { commentBody, moveTags, mapOffset, mergeBody, mergeRevision, moveQuote, splices } from './collaboration';
import type { Snapshot } from './workspace';

const base: Snapshot = {
  id: 'a',
  grant: 'membership',
  role: 'editor',
  title: 'Title',
  markdown: 'A B C',
  revision: 4,
  floor: 3,
  editable: true,
  owner: false,
  updated: 1,
  archived: false,
};
describe('Comment mentions', () => {
  it('keeps a picked occurrence separate from repeated literal names', () => {
    const tags = [{ start: 5, label: '@Ann', id: 'p' }];
    const next = '🙂 @Ann @Ann ';
    expect(commentBody(next, moveTags('@Ann @Ann ', next, tags))).toBe('🙂 @Ann [@Ann](#member/p)');
  });
  it('drops a mention when the name changes or extends', () => {
    for (const next of ['@Anna ', '@Ana ', '@An ', 'Ann ', '@Ann_1']) {
      expect(moveTags('@Ann ', next, [{ start: 0, label: '@Ann', id: 'p' }])).toEqual([]);
    }
  });
});
describe('Shared document revisions', () => {
  it('merges independent edits, including identical text in different paragraphs', () => {
    expect(mergeBody('same and same', 'one and same', 'same and two')).toBe('one and two');
    expect(mergeBody('A B C', 'A b C', 'A B c')).toBe('A b c');
    expect(mergeBody('abc', 'abc!', '!abc')).toBe('!abc!');
    expect(mergeBody('', 'second', 'first')).toBe('firstsecond');
    expect(mergeBody('ab', 'aLb', 'aRb')).toBe('aRLb');
    expect(mergeBody('abc', 'abc!', 'abc!')).toBe('abc!');
    expect(mergeBody('A B C', 'First A B C!', 'First A B C')).toBe('First A B C!');
  });
  it('keeps competing replacements and title conflicts for manual resolution', () => {
    expect(mergeBody('abc', 'axc', 'ayc')).toBeUndefined();
    expect(mergeBody('abc', 'ac', 'aXbc')).toBeUndefined();
    expect(mergeBody('aaa', 'b'.repeat(5000), 'aa')).toBeUndefined();
    expect(mergeRevision(base, { ...base, title: 'Local' }, { ...base, title: 'Remote', revision: 5 })).toBeUndefined();
    expect(mergeRevision(base, { ...base, title: 'Local' }, { ...base, markdown: 'Remote', revision: 5 })).toEqual({
      title: 'Local',
      markdown: 'Remote',
    });
  });
  it('retains the selected occurrence while a comment is being drafted', () => {
    expect(moveQuote('word / word', 'New word / word!', 7, 'word')).toBe(11);
    expect(moveQuote('word / word', 'word / change', 7, 'word')).toBeUndefined();
    expect(moveQuote('word / word', 'word / w+ord', 7, 'word')).toBeUndefined();
  });
  it('stops at a restore, revoke, replacement membership or document switch', () => {
    for (const boundary of [{ floor: 5 }, { grant: 'new' }, { editable: false }, { id: 'other' }]) {
      expect(
        mergeRevision(base, { ...base, markdown: 'first ' + base.markdown }, { ...base, revision: 5, ...boundary }),
      ).toBeUndefined();
    }
  });
  it('maps text positions in UTF-16 and preserves non-BMP characters', () => {
    const globe = String.fromCodePoint(0x1f310);
    const changes = splices('AB', globe + 'AB')!;
    expect(mapOffset(changes, 0)).toBe(2);
    expect(mapOffset(changes, 0, false)).toBe(0);
    expect(mapOffset(changes, 1)).toBe(3);
    expect(mergeBody(globe + ' B', '!' + globe + ' B', globe + ' C')).toBe('!' + globe + ' C');
  });
});
