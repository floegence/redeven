import type { EditorView } from '@milkdown/kit/prose/view';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import { mapOffset, splices, type Splice } from './collaboration';
import type { Span } from './workspace';

// Native textareas expose offsets but no range geometry. Mirror only the
// prefix through the selected endpoint, with the editor's exact line wrapping.
export function sourceAnchor(input: HTMLTextAreaElement, offset?: number) {
  if (offset === undefined && input.selectionStart === input.selectionEnd) return;
  const mirror = document.createElement('div');
  const style = getComputedStyle(input);
  for (const key of [
    'font',
    'letterSpacing',
    'lineHeight',
    'padding',
    'wordSpacing',
    'tabSize',
    'direction',
    'textIndent',
  ] as const)
    mirror.style[key] = style[key];
  const box = input.getBoundingClientRect();
  Object.assign(mirror.style, {
    position: 'fixed',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    boxSizing: 'border-box',
    width: input.clientWidth + 'px',
    left: box.left + input.clientLeft - input.scrollLeft + 'px',
    top: box.top + input.clientTop - input.scrollTop + 'px',
  });
  const marker = document.createElement('span');
  const end = offset ?? (input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd);
  marker.textContent = input.value.slice(end, end + 1) || ' ';
  mirror.append(input.value.slice(0, end), marker);
  input.parentElement!.append(mirror);
  const rect = marker.getBoundingClientRect();
  mirror.remove();
  if (offset === undefined && (rect.top < box.top || rect.bottom > box.bottom)) return;
  return rect;
}

export type TextSurface = {
  node: HTMLElement;
  view?: EditorView;
  previewCell?: (position?: number) => void;
  table?: (action: import('./tableTools').TableAction) => boolean;
  selected: () => Span | undefined;
  rect: (at: number) => { left: number; top: number; bottom: number } | undefined;
  range: (span: Span) => Range | undefined;
  reveal: (span: Span) => void;
  patch: (before: string, after: string) => boolean;
};

type MarkdownNode = {
  type: string;
  children?: MarkdownNode[];
  value?: unknown;
  position?: { start: { offset?: number }; end: { offset?: number } };
};
type Parse = (source: string) => MarkdownNode;

// Derive markup gaps from the editor's own remark tree. Hidden link targets
// and inline images may contain the same words as a later visible passage.
function markup(plain: string, source: string, parse: Parse) {
  let at = 0,
    offset = 0;
  const edits: Splice[] = [];
  const bom = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  function visit(node: MarkdownNode): boolean {
    if (node.children) return node.children.every(visit);
    if (!['text', 'inlineCode', 'code', 'html'].includes(node.type) || !node.value) return true;
    if (typeof node.value !== 'string' || !plain.startsWith(node.value, at)) return false;
    const from = node.position?.start.offset,
      to = node.position?.end.offset;
    if (from === undefined || to === undefined) return false;
    const raw = source.slice(from + bom, to + bom);
    const index = raw.indexOf(node.value);
    if (index < 0 || raw.lastIndexOf(node.value) !== index) return false;
    const start = from + bom + index;
    if (start < offset) return false;
    if (start > offset) edits.push({ from: at, to: at, text: source.slice(offset, start) });
    at += node.value.length;
    offset = start + node.value.length;
    return true;
  }
  if (!visit(parse(source)) || at !== plain.length) return;
  if (offset < source.length) edits.push({ from: at, to: at, text: source.slice(offset) });
  return edits;
}

// Translate text runs into Markdown positions. A projection belongs to one
// immutable ProseMirror document and its exact Markdown, never a quote search.
export function projection(doc: ProseNode, markdown: string, parse: Parse) {
  let plain = '';
  const runs: { pos: number; start: number; end: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (!node.content.size) runs.push({ pos: pos + 1, start: plain.length, end: plain.length });
    }
    if (node.isText && node.text) {
      const start = plain.length;
      plain += node.text;
      runs.push({ pos, start, end: plain.length });
    }
  });
  const edits = plain === markdown ? [] : (markup(plain, markdown, parse) ?? splices(plain, markdown));
  if (!edits) return;
  let delta = 0;
  const reverse: Splice[] = edits.map((e) => {
    const from = e.from + delta;
    delta += e.text.length - (e.to - e.from);
    return { from, to: from + e.text.length, text: plain.slice(e.from, e.to) };
  });
  function toSource(pos: number, right: boolean) {
    const run = runs.find((r) => pos >= r.pos && pos <= r.pos + r.end - r.start);
    if (!run) return;
    const offset = run.start + pos - run.pos;
    return mapOffset(edits!, offset, right && offset < run.end);
  }
  function toEditor(at: number, right = true) {
    const index = mapOffset(reverse, at, right);
    // The end of one paragraph and the start of the next are distinct
    // positions even though they have the same visible text offset.
    if (right && at === mapOffset(edits!, index, false)) right = false;
    const run =
      runs.find((r) => (right ? index >= r.start && index < r.end : index > r.start && index <= r.end)) ??
      runs.find((r) => index >= r.start && index <= r.end);
    if (!run) return;
    return run.pos + index - run.start;
  }
  return { toEditor, toSource };
}
export function richSurface(
  view: EditorView,
  markdown: () => string,
  patch: TextSurface['patch'],
  parse: Parse,
): TextSurface {
  let last: ProseNode | undefined,
    value = '',
    cached: ReturnType<typeof projection>;
  const positions = () => {
    const doc = view.state.doc,
      source = markdown();
    if (last !== doc || value !== source) {
      last = doc;
      value = source;
      cached = projection(doc, source, parse);
    }
    return cached;
  };
  function rangeFor(span: Span) {
    const map = positions();
    const start = map?.toEditor(span.start),
      end = map?.toEditor(span.end, false);
    if (start === undefined || end === undefined || end <= start) return;
    return { start, end };
  }
  return {
    node: view.dom,
    view,
    patch,
    selected() {
      // Read-only ProseMirror does not track the native selection in its state.
      const selection = view.dom.ownerDocument.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (!view.dom.contains(range.commonAncestorContainer)) return;
      const from = view.posAtDOM(range.startContainer, range.startOffset, 1);
      const to = range.collapsed ? from : view.posAtDOM(range.endContainer, range.endOffset, -1);
      const map = positions();
      const start = map?.toSource(from, true),
        end = from === to ? start : map?.toSource(to, false);
      if (start !== undefined && end !== undefined && end >= start) return { start, end };
    },
    rect(at) {
      const pos = positions()?.toEditor(at);
      if (pos !== undefined) return view.coordsAtPos(pos);
    },
    range(span) {
      const mapped = rangeFor(span);
      if (!mapped) return;
      const start = view.domAtPos(mapped.start, 1),
        end = view.domAtPos(mapped.end, -1);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      return range;
    },
    reveal(span) {
      const mapped = rangeFor(span);
      if (!mapped) return;
      if (!view.editable) {
        const range = this.range(span);
        if (!range) return;
        view.dom.focus({ preventScroll: true });
        const selection = view.dom.ownerDocument.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        range.startContainer.parentElement?.scrollIntoView({ block: 'nearest' });
        return;
      }
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, mapped.start, mapped.end)).scrollIntoView(),
      );
      view.focus();
    },
  };
}
export function sourceSurface(node: HTMLTextAreaElement): TextSurface {
  return {
    node,
    selected: () => ({ start: node.selectionStart, end: node.selectionEnd }),
    range: () => undefined,
    rect: (at) => sourceAnchor(node, at),
    reveal(span) {
      node.focus();
      node.setSelectionRange(span.start, span.end);
      const rect = sourceAnchor(node, span.start);
      if (rect) node.scrollTop += rect.top - node.getBoundingClientRect().top - node.clientHeight / 3;
    },
    patch(before, after) {
      if (node.value !== before) return false;
      const changes = splices(before, after);
      const { selectionStart, selectionEnd, selectionDirection, scrollTop } = node;
      node.value = after;
      if (changes)
        node.setSelectionRange(
          mapOffset(changes, selectionStart),
          mapOffset(changes, selectionEnd),
          selectionDirection,
        );
      node.scrollTop = scrollTop;
      return true;
    },
  };
}
