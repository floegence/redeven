import { marked, type Token } from 'marked';

function inlineText(tokens: Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === 'html') return '';
      if (token.type === 'br') return ' ';
      if ('tokens' in token && token.tokens) return inlineText(token.tokens);
      if (!('text' in token)) return '';
      if (token.type !== 'text' || !token.text.includes('&')) return token.text;
      // Escape literal tags before decoding character references in text tokens.
      return new DOMParser().parseFromString('<body>' + token.text.replaceAll('<', '&lt;'), 'text/html').body
        .textContent;
    })
    .join('');
}

export function firstHeading(markdown: string) {
  for (const token of marked.lexer(markdown)) {
    if (token.type !== 'heading') continue;
    const text = inlineText(token.tokens ?? []).trim();
    if (text) return text;
  }
  return '';
}

export function headingTitle(heading: string) {
  const text = heading.replace(/[\s\0]+/g, ' ').trim();
  if (text.length <= 240) return text;
  let result = '',
    remaining = 240;
  for (const { segment } of new Intl.Segmenter().segment(text)) {
    remaining -= Array.from(segment).length;
    if (remaining < 0) break;
    result += segment;
  }
  return result.trimEnd();
}

export type Heading = { level: number; title: string; offset: number; node?: HTMLElement };

// Offsets are measured in the textarea's normalized UTF-16 value. Tokenizing
// the complete source excludes lookalike headings inside fenced code and HTML.
export function sourceHeadings(value: string): Heading[] {
  const text = value.replace(/\r\n?/g, '\n');
  const headings: Heading[] = [];
  let cursor = 0;
  for (const token of marked.lexer(text)) {
    const offset = text.indexOf(token.raw, cursor);
    if (offset < 0) continue;
    cursor = offset + token.raw.length;
    if (token.type === 'heading') headings.push({ level: token.depth, title: token.text, offset });
  }
  return headings;
}

// Never intercept a slash on a blank line inside literal code or HTML.
export function canInsertBlock(value: string, at: number) {
  if ((at > 0 && value[at - 1] !== '\n') || (at < value.length && value[at] !== '\n')) return false;
  const prefix = value.slice(0, at) + ' /';
  const token = marked.lexer(prefix).at(-1);
  return token?.type === 'paragraph';
}

export function canMention(value: string, at: number) {
  // Ask the Markdown lexer whether a link at the caret would be literal code.
  const marker = 'docs-mention-marker';
  const text = value.slice(0, at) + '[' + marker + '](#docs/)' + value.slice(at);
  let found = false;
  marked.walkTokens(marked.lexer(text), (token) => {
    if (token.type === 'link' && token.text === marker && token.href === '#docs/') found = true;
  });
  return found;
}

export const blocks = [
  ['heading1', '# '],
  ['heading2', '## '],
  ['heading3', '### '],
  ['list', '- '],
  ['numbers', '1. '],
  ['tasks', '- [ ] '],
  ['quote', '> '],
  ['codeBlock', '```\n\n```'],
  ['table', '|   |   |\n| --- | --- |\n|   |   |'],
  ['literalSlash', '/'],
] as const;
export type Block = (typeof blocks)[number][0];
export type RichCommand = () => ((key: Block) => void) | undefined;
