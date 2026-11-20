export function textareaCaretPoint(editor: HTMLTextAreaElement) {
  const rect = editor.getBoundingClientRect();
  const mirror = document.createElement('div'), marker = document.createElement('span');
  const css = getComputedStyle(editor);
  Object.assign(mirror.style, { position: 'fixed', visibility: 'hidden', left: `${rect.left + editor.clientLeft}px`,
    top: `${rect.top + editor.clientTop}px`, width: `${editor.clientWidth}px`, boxSizing: 'border-box',
    padding: css.padding, font: css.font, lineHeight: css.lineHeight, letterSpacing: css.letterSpacing,
    direction: css.direction, tabSize: css.tabSize, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
  marker.textContent = '\u200b';
  mirror.append(editor.value.slice(0, editor.selectionStart), marker, editor.value.slice(editor.selectionStart));
  document.body.append(mirror);
  const caret = marker.getBoundingClientRect();
  mirror.remove();
  return { x: Math.max(rect.left, Math.min(rect.right, caret.left - editor.scrollLeft)),
    y: Math.max(rect.top, Math.min(rect.bottom, caret.bottom - editor.scrollTop)) };
}
