import { closeHistory } from '@milkdown/kit/prose/history';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { NodeSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';

// The guide and the transaction use the same document boundary. Standalone
// figures stay in their own paragraph. Inline images stay inline.
type Source = { doc: ProseNode; start: number; node: ProseNode; block: boolean };
export function imageDrop(
  upload: (file: File, at: number) => void,
  invalid: () => void,
  fits: (doc: ProseNode) => boolean,
) {
  const copying = (event: DragEvent) => (/Mac|iPhone|iPad/.test(navigator.platform) ? event.altKey : event.ctrlKey);
  let source: Source | undefined;
  let guide: HTMLElement | undefined;
  let host: HTMLElement | undefined;
  function hide() {
    guide?.remove();
    guide = undefined;
  }
  function clear() {
    hide();
    source = undefined;
    host?.removeAttribute('data-moving-image');
    host = undefined;
    window.removeEventListener('blur', clear);
    window.removeEventListener('dragend', clear);
    window.removeEventListener('drop', clear);
  }
  function watch(view: EditorView) {
    host = view.dom;
    window.addEventListener('blur', clear);
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
  }
  function start(view: EditorView, e: DragEvent) {
    clear();
    const img = e.target;
    if (!view.editable || view.composing || !(img instanceof HTMLImageElement) || !img.parentElement || !e.dataTransfer)
      return false;
    const pos = view.posAtDOM(img.parentElement, Array.from(img.parentElement.childNodes).indexOf(img));
    const doc = view.state.doc,
      node = doc.nodeAt(pos);
    if (node?.type.name !== 'image') return false;
    // Preserve native multi-node drags when an image is part of selected text.
    const { from, to } = view.state.selection;
    if (from <= pos && to > pos && to - from > 1) return false;
    const $pos = doc.resolve(pos);
    const block = $pos.depth === 1 && $pos.parent.type.name === 'paragraph' && $pos.parent.childCount === 1;
    source = { doc, node: block ? $pos.parent : node, start: block ? $pos.before() : pos, block };
    watch(view);
    view.dom.dataset.movingImage = '';
    if (img.naturalWidth) {
      const preview = document.createElement('canvas');
      const scale = Math.min(1, 132 / img.naturalWidth, 84 / img.naturalHeight);
      preview.width = Math.max(1, Math.round(img.naturalWidth * scale));
      preview.height = Math.max(1, Math.round(img.naturalHeight * scale));
      preview.getContext('2d')?.drawImage(img, 0, 0, preview.width, preview.height);
      e.dataTransfer.setDragImage(preview, -14, -14);
    }
    return false;
  }
  function target(view: EditorView, e: DragEvent) {
    if (!view.editable || view.composing || (source && view.state.doc !== source.doc)) return;
    const hit = view.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!hit) return;
    const doc = view.state.doc;
    const $pos = doc.resolve(hit.pos);
    if (source && !source.block) {
      if (
        !$pos.parent.inlineContent ||
        !$pos.parent.canReplaceWith($pos.index(), $pos.index(), source.node.type, source.node.marks)
      )
        return;
      const box = view.coordsAtPos(hit.pos);
      return { at: hit.pos, x: box.left, y: box.top, width: 2, height: Math.max(12, box.bottom - box.top) };
    }
    const index = Math.min($pos.index(0), doc.childCount - 1);
    if (index < 0) return;
    const start = $pos.depth
      ? $pos.before(1)
      : hit.pos === doc.content.size
        ? hit.pos - doc.child(index).nodeSize
        : hit.pos;
    const element = view.nodeDOM(start);
    if (!(element instanceof HTMLElement)) return;
    const bounds = element.getBoundingClientRect();
    const after = e.clientY >= bounds.top + bounds.height / 2;
    const at = after ? start + doc.child(index).nodeSize : start;
    const adjacent = after ? element.nextElementSibling : element.previousElementSibling;
    const edge = after ? bounds.bottom : bounds.top;
    const other = adjacent?.getBoundingClientRect();
    const y = other ? (edge + (after ? other.top : other.bottom)) / 2 : edge + (after ? 5 : -5);
    const box = view.dom.getBoundingClientRect();
    return { at, x: box.left, y, width: box.width, height: 3 };
  }
  function over(view: EditorView, e: DragEvent) {
    if (!source && !e.dataTransfer?.types.includes('Files')) return false;
    e.preventDefault();
    const spot = target(view, e);
    if (!spot || (source && !copying(e) && spot.at >= source.start && spot.at <= source.start + source.node.nodeSize)) {
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
      hide();
      return true;
    }
    if (!guide) {
      watch(view);
      guide = document.createElement('div');
      guide.className = 'docs-image-guide';
      guide.setAttribute('aria-hidden', 'true');
      view.dom.closest('.docs-body')!.append(guide);
    }
    guide.toggleAttribute('data-inline', !!source && !source.block);
    const base = guide.parentElement!.getBoundingClientRect();
    Object.assign(guide.style, {
      width: spot.width + 'px',
      height: spot.height + 'px',
      transform: 'translate(' + (spot.x - base.left) + 'px,' + (spot.y - base.top) + 'px)',
    });
    if (e.dataTransfer) e.dataTransfer.dropEffect = source && !copying(e) ? 'move' : 'copy';
    return true;
  }
  function drop(view: EditorView, e: DragEvent) {
    const files = e.dataTransfer?.files;
    if (!source && !files?.length) return false;
    e.preventDefault();
    const spot = target(view, e),
      move = source;
    clear();
    view.dragging = null;
    if (!spot) return true;
    if (!move) {
      if (files?.length === 1) upload(files[0], spot.at);
      else invalid();
      return true;
    }
    const { start, node, block } = move;
    const copy = copying(e);
    if (!copy && spot.at >= start && spot.at <= start + node.nodeSize) return true;
    const tr = closeHistory(view.state.tr);
    if (!copy) tr.delete(start, start + node.nodeSize);
    const pos = tr.mapping.map(spot.at);
    tr.insert(pos, node);
    if (copy && !fits(tr.doc)) return true;
    view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos + (block ? 1 : 0))).setMeta('uiEvent', 'drop'));
    view.focus();
    return true;
  }
  return {
    clear,
    events: {
      dragstart: start,
      dragover: over,
      drop,
      dragleave(view: EditorView, e: DragEvent) {
        if (!view.dom.contains(e.relatedTarget as Node | null)) hide();
        return false;
      },
    },
  };
}
