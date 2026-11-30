export type EditTextCursor = Readonly<{ depth: number; quoted: boolean; escaped: string; indent: boolean }>;

export const editTextStart: EditTextCursor = { depth: 0, quoted: false, escaped: '', indent: false };

export function retainedEditText(source: string, previous: EditTextCursor) {
  let { depth, quoted, escaped, indent } = previous;
  const parts: string[] = [];
  const line = () => { parts.push('\n'); indent = true; };
  const append = (value: string) => {
    if (indent) parts.push('  '.repeat(Math.min(depth, 16)));
    indent = false;
    parts.push(value);
  };
  for (const character of source) {
    if (quoted) {
      if (escaped) {
        escaped += character;
        if (escaped.startsWith('\\u') && escaped.length < 6) continue;
        const decoded: string = JSON.parse(`"${escaped}"`);
        if (decoded === '\n') line(); else append(decoded);
        escaped = '';
      } else if (character === '\\') escaped = character;
      else if (character === '"') quoted = false;
      else append(character);
      continue;
    }
    switch (character) {
      case '"': quoted = true; break;
      case '{': case '[': depth++; if (!indent && parts.length) line(); break;
      case '}': case ']': depth = Math.max(0, depth - 1); break;
      case ',': line(); break;
      case ':': append(': '); break;
      default: if (!/\s/u.test(character)) append(character);
    }
  }
  return { text: parts.join(''), cursor: { depth, quoted, escaped, indent } };
}
