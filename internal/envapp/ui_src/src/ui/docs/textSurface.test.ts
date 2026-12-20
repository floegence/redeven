import { Schema } from '@milkdown/kit/prose/model';
import { describe, it, expect } from 'vitest';
import { projection } from './textSurface';

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*', group: 'block' },
    text: {},
  },
});
function documentOf(...lines: string[]) {
  return schema.node(
    'doc',
    null,
    lines.map((line) => schema.node('paragraph', null, line ? schema.text(line) : [])),
  );
}
function text(value: string, offset: number) {
  return { type: 'text', value, position: { start: { offset }, end: { offset: offset + value.length } } };
}

describe('Milkdown selection and cursor projection', () => {
  it('distinguishes hidden destinations, repeated labels and paragraph boundaries', () => {
    const markdown = '[Link](https://example.test/Again)\n\n**Again**';
    const at = markdown.lastIndexOf('Again');
    const map = projection(documentOf('Link', 'Again'), markdown, () => ({
      type: 'root',
      children: [text('Link', 1), text('Again', at)],
    }))!;
    expect(map.toSource(1, true)).toBe(1);
    expect(map.toSource(5, true)).toBe(5);
    expect(map.toEditor(5)).toBe(5);
    expect(map.toEditor(at)).toBe(7);
    expect(map.toSource(7, true)).toBe(at);
    expect(map.toSource(12, false)).toBe(at + 5);
    expect(map.toEditor(at + 5, false)).toBe(12);
  });
  it('keeps large image bytes out of the text diff and maps supplementary characters', () => {
    const word = 'a' + String.fromCodePoint(0x1f30e);
    const image = '![image](data:image/png;base64,' + 'a'.repeat(10000) + ')';
    const map = projection(documentOf(word), image + word, () => ({
      type: 'root',
      children: [{ type: 'image' }, text(word, image.length)],
    }))!;
    expect(map.toSource(1, true)).toBe(image.length);
    expect(map.toEditor(image.length + 3)).toBe(4);
  });
  it('projects an empty paragraph and escaped text', () => {
    const parse = () => ({ type: 'root' });
    expect(projection(documentOf(''), '', parse)?.toSource(1, true)).toBe(0);
    expect(projection(documentOf('A*B'), 'A\\*B', parse)?.toEditor(3)).toBe(3);
  });
});
