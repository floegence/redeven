import { toggleMark } from '@milkdown/kit/prose/commands';
import type { EditorView } from '@milkdown/kit/prose/view';
import { Bold, Italic, Strikethrough, Code } from 'lucide-solid';

export const marks = [
  ['strong', 'bold', Bold, 'B', '**'],
  ['emphasis', 'italic', Italic, 'I', '*'],
  ['strike_through', 'strikethrough', Strikethrough, '', '~~'],
  ['inlineCode', 'inlineCode', Code, '', '`'],
] as const;
export type InlineMark = (typeof marks)[number][0];

export function formats(view: EditorView) {
  const { state } = view;
  const { from, to, empty } = state.selection;
  if (empty || !view.editable || view.composing) return [];
  let pureText = state.selection.$from.sameParent(state.selection.$to);
  if (pureText)
    state.doc.nodesBetween(from, to, (node) => {
      if (node.isInline && (!node.isText || node.marks.some((m) => m.type.name !== 'inlineCode'))) pureText = false;
      return pureText;
    });
  return marks
    .filter(([name]) => {
      if (name === 'inlineCode' && !pureText) return false;
      const type = state.schema.marks[name];
      return type && toggleMark(type)(state);
    })
    .map(([name]) => ({ name, pressed: state.doc.rangeHasMark(from, to, state.schema.marks[name]) }));
}
export function applyMark(view: EditorView, name: InlineMark) {
  if (view.isDestroyed || !formats(view).some((mark) => mark.name === name)) return;
  const { state, dispatch } = view;
  view.focus();
  toggleMark(state.schema.marks[name])(state, dispatch);
}

// Treat source as literal Markdown. A single native edit preserves textarea
// undo. Backtick runs inside code require a longer, space-padded delimiter.
export function wrapSource(input: HTMLTextAreaElement, name: InlineMark) {
  const { selectionStart: start, selectionEnd: end, value } = input;
  const raw = value.slice(start, end),
    text = raw.trim();
  if (input.readOnly || !text || raw.includes('\n')) return;
  let token: string = marks.find((m) => m[0] === name)![4];
  if (name === 'inlineCode') {
    const runs = text.match(/`+/g) ?? [];
    token = '`'.repeat(runs.reduce((n, s) => Math.max(n, s.length + 1), 1));
    if (text.startsWith('`') || text.endsWith('`')) token += ' ';
  }
  const at = start + raw.indexOf(text);
  input.focus({ preventScroll: true });
  input.setSelectionRange(at, at + text.length);
  const next = token + text + Array.from(token).reverse().join('');
  if (!document.execCommand('insertText', false, next)) {
    input.setRangeText(next, at, at + text.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  input.setSelectionRange(at + token.length, at + token.length + text.length);
}
