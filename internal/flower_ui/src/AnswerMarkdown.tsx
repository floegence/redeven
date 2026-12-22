import { children, createContext, createRoot, createSignal, getOwner, mergeProps, onCleanup, useContext, type JSX } from 'solid-js';
import type { FlowerChatMessage } from './contracts/flowerSurfaceContracts';
import { FlowerMarkdownBlock, type FlowerMarkdownBlockProps } from './chat/markdown/FlowerMarkdownBlock';

// Moving a text subtree across two lists collapses the native selection.
// Save both endpoints (including direction) only for the current batch.
function selectionIn(element: JSX.Element) {
  if (!(element instanceof HTMLElement)) return;
  const selection = element.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed) return;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  if (!anchorNode || !focusNode || !element.contains(anchorNode) || !element.contains(focusNode)) return;
  const active = element.ownerDocument.activeElement;
  return () => {
    if (!selection.isCollapsed || !element.isConnected || active !== element.ownerDocument.activeElement) return;
    if (!element.contains(anchorNode) || !element.contains(focusNode)) return;
    const size = (node: Node) => node instanceof Text ? node.length : node.childNodes.length;
    if (anchorOffset <= size(anchorNode) && focusOffset <= size(focusNode)) {
      selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
    }
  };
}

// A paragraph loses its layout when its row changes parents. Keep the exact
// measured block size for offscreen prose only during that move. Visible and
// selected text is laid out by the browser immediately. Restore normal layout
// in bounded batches, even when no further messages arrive.
function createProseLayout() {
  const sizes = new Map<HTMLElement, number>();
  let observer: ResizeObserver | undefined;
  let frame = 0;
  let pending: HTMLElement[] = [];
  function restore(count: number) {
    for (const node of pending.splice(-count)) {
      node.style.removeProperty('content-visibility');
      node.style.removeProperty('contain-intrinsic-block-size');
    }
  }
  function release() {
    restore(96);
    frame = pending.length ? requestAnimationFrame(release) : 0;
  }
  onCleanup(() => {
    observer?.disconnect();
    cancelAnimationFrame(frame);
    restore(pending.length);
    sizes.clear();
  });
  return {
    track(node: HTMLElement) {
      if (typeof ResizeObserver === 'undefined' || typeof CSS === 'undefined' || !CSS.supports('content-visibility', 'auto')) return;
      observer ??= new ResizeObserver(entries => {
        for (const { target, contentRect } of entries) {
          if (contentRect.height > 0) sizes.set(target as HTMLElement, contentRect.height);
        }
      });
      observer.observe(node);
      onCleanup(() => { observer?.unobserve(node); sizes.delete(node); });
    },
    transfer() {
      if (sizes.size < 192) return;
      cancelAnimationFrame(frame);
      restore(pending.length);
      for (const [paragraph, height] of sizes) {
        paragraph.style.containIntrinsicBlockSize = 'auto ' + height + 'px';
        paragraph.style.contentVisibility = 'auto';
        pending.push(paragraph);
      }
      frame = requestAnimationFrame(release);
    },
  };
}

// A streamed answer can be owned by the tail, the open process and finally
// the root page. Only the row shell changes. Transfer the parser and mounted
// content within that publication, never between readers or authorizations.
export function createAnswerPublication(document: () => { generation(): number } | undefined, follow: (element: HTMLElement, message: FlowerChatMessage) => void) {
  const owner = getOwner();
  const mount = (props: FlowerMarkdownBlockProps) => createRoot(dispose => {
    const [current, update] = createSignal(props);
    const prose = createProseLayout();
    const element = children(() => <FlowerMarkdownBlock {...mergeProps(current)} trackParagraph={prose.track} />)();
    return { element, dispose, update, current, prose };
  }, owner);
  const blocks = new Map<string, ReturnType<typeof mount>>();
  let previous: ReturnType<typeof document>;
  onCleanup(() => {
    for (const block of blocks.values()) block.dispose();
    blocks.clear();
  });
  return (props: FlowerMarkdownBlockProps, message: FlowerChatMessage, index: number): JSX.Element => {
    const reader = document();
    if (!reader || !message.turn_id || !message.run_id || message.role !== 'assistant') return <FlowerMarkdownBlock {...props} />;
    if (previous !== reader) {
      previous = reader;
      for (const block of blocks.values()) block.dispose();
      blocks.clear();
    }
    const key = JSON.stringify([reader.generation(), message.thread_id, message.turn_id, message.run_id, message.id, index]);
    const prior = blocks.get(key);
    const block = prior ?? mount(props);
    if (block.element instanceof HTMLElement) follow(block.element, message);
    const restore = prior && selectionIn(block.element);
    if (restore) queueMicrotask(() => { if (blocks.get(key) === block) restore(); });
    prior?.prose.transfer();
    blocks.set(key, block);
    block.update(() => props);
    // Solid may dismantle one list before mounting the other in the same
    // batch. Dispose at the checkpoint unless that exact source was claimed.
    onCleanup(() => {
      const restore = selectionIn(block.element);
      queueMicrotask(() => {
        if (blocks.get(key) !== block) return;
        if (block.current() !== props) return restore?.();
        blocks.delete(key);
        block.dispose();
      });
    });
    return block.element;
  };
}

export const AnswerPublication = createContext<ReturnType<typeof createAnswerPublication>>();

export function AnswerMarkdown(props: FlowerMarkdownBlockProps & { message: FlowerChatMessage; index?: number }) {
  const publish = useContext(AnswerPublication);
  return publish ? publish(props, props.message, props.index ?? 0) : <FlowerMarkdownBlock {...props} />;
}
