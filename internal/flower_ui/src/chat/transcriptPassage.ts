import type { FlowerChatMessage } from '../contracts/flowerSurfaceContracts';
import type { ReadingNode } from '../flowerReadingDocument';

const nonPassage = 'button, input, textarea, select, [role="button"], [contenteditable]:not([contenteditable="false"]), [aria-hidden="true"], [hidden], iframe, video, audio, canvas, img, [data-flower-context-menu-owner]';

export function isSettledPassage(message: FlowerChatMessage, published?: ReadingNode): boolean {
  if (published && (published.key.id !== message.id || published.turn_id !== message.turn_id || !['user','assistant'].includes(published.item?.kind ?? ''))) return false;
  return !!message.turn_id && !message.goal && !message.steering && !message.live && (!message.body_pending || !!published?.textRange) && message.status === 'complete'
    && (message.role === 'user' || message.role === 'assistant');
}

/** Accept one native range in one eligible rendered body, never the row's chrome. */
export function transcriptPassage(selection: Selection | null, target: Element, row: HTMLElement | null): string {
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1 || !row || target.closest(nonPassage)) return '';
  const range = selection.getRangeAt(0), ancestor = range.commonAncestorContainer;
  const body = (ancestor instanceof Element ? ancestor : ancestor.parentElement)?.closest('.flower-message-plain-text, .flower-chat-md-content, [data-flower-passage-text]');
  if (!body?.closest('[data-flower-selectable-passage]') || !row.contains(body) || !body.contains(target)
    || Array.from(body.querySelectorAll(nonPassage)).some(node => range.intersectsNode(node))) return '';
  const text = selection.toString();
  return text.trim() ? text : '';
}
