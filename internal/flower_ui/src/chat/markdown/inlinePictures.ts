import type { FlowerLiveStreamEnvelope } from '../../contracts/flowerSurfaceContracts';
import { computerPicture } from './flowerMarkdownMedia';

type PictureSize = Readonly<{ width: number; height: number }>;

export function createFlowerPictureLayouts() {
  const sizes = new Map<string, PictureSize>();
  const messages = new Map<string, PictureLayout>();
  const remember = (thread: string, source: string, width: number, height: number) => {
    if (!thread || !computerPicture.test(source) || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
      || width <= 0 || height <= 0 || width > 16384 || height > 16384 || width * height > 32 * 1024 * 1024) return;
    const key = JSON.stringify([thread, source]);
    sizes.set(key, { width, height });
    if (sizes.size > 256) sizes.delete(sizes.keys().next().value!);
  };
  return {
    observeFrame(thread: string, frame: NonNullable<FlowerLiveStreamEnvelope['computer_frame']>) {
      if (!frame.frame_id && !frame.interaction_id && frame.mime_type === 'image/png' && frame.sha256
        && frame.resource_ref === `computer://${frame.target_id}/${frame.sha256}` && frame.width && frame.height) {
        remember(thread, frame.resource_ref, frame.width, frame.height);
      }
    },
    admit(thread: string, message: string, live: boolean) {
      const key = JSON.stringify([thread, message]);
      const previous = messages.get(key);
      if (previous) {
        messages.delete(key);
        messages.set(key, previous);
        return previous;
      }
      const pinned = new Map<string, PictureSize | undefined>();
      const layout: PictureLayout = {
        live,
        size(source: string) {
          if (!computerPicture.test(source)) return;
          if (!pinned.has(source) && pinned.size < 64) pinned.set(source, sizes.get(JSON.stringify([thread, source])));
          return pinned.get(source);
        },
        decoded: (source, image) => remember(thread, source, image.naturalWidth, image.naturalHeight),
      };
      messages.set(key, layout);
      if (messages.size > 2048) messages.delete(messages.keys().next().value!);
      return layout;
    },
  };
}

export type PictureLayout = Readonly<{
  live: boolean;
  size(source: string): PictureSize | undefined;
  decoded(source: string, image: HTMLImageElement): void;
}>;

export function groupPictureParagraphs(root: HTMLElement) {
  if (root.classList.contains('flower-picture-columns')) {
    root.classList.remove('flower-picture-columns');
    for (const node of root.querySelectorAll('.flower-picture-segment, [data-picture-column]')) {
      node.classList.remove('flower-picture-segment');
      node.removeAttribute('data-picture-column');
    }
  }
  function column(inline: Element, side: 'left' | 'right') {
    const segment = inline.parentElement!.parentElement!;
    const end = segment.lastChild;
    if (end instanceof Text && !end.data.trim()) end.remove();
    if (!segment.classList.contains('flower-picture-segment')) {
      segment.classList.add('flower-picture-segment');
      for (const child of inline.parentElement!.children) {
        if (!child.firstElementChild?.hasAttribute('data-flower-picture')) child.setAttribute('data-picture-column', 'separator');
      }
    }
    inline.setAttribute('data-picture-column', side);
  }
  const delimiter = /^[·•|｜]$/u;
  let pending: Element | undefined;
  let bridge: Element | undefined;
  for (const segment of root.children) {
    if (!segment.hasChildNodes()) continue;
    const paragraph = segment.firstElementChild;
    if (paragraph?.tagName !== 'P' || segment.childElementCount !== 1) { pending = bridge = undefined; continue; }
    if (pending && !bridge && paragraph.childElementCount === 1 && !paragraph.firstElementChild!.childElementCount
      && delimiter.test(paragraph.textContent.trim())) {
      bridge = segment;
      continue;
    }
    const pictures: Element[] = [];
    let separated = false;
    for (const inline of paragraph.children) {
      if (inline.childNodes.length === 1 && inline.firstElementChild?.hasAttribute('data-flower-picture')) {
        pictures.push(inline);
        separated = false;
      } else if (inline.firstElementChild?.tagName !== 'BR') {
        const text = inline.textContent.trim();
        if (inline.childElementCount || (text && (!pictures.length || separated || !delimiter.test(text)))) {
          pictures.length = 0; break;
        }
        if (text) separated = true;
      }
    }
    if (!pictures.length || separated) { pending = bridge = undefined; continue; }
    bridge?.setAttribute('data-picture-column', 'separator');
    bridge = undefined;
    for (const picture of pictures) {
      if (pending) {
        root.classList.add('flower-picture-columns');
        column(pending, 'left');
        column(picture, 'right');
        pending = undefined;
      } else pending = picture;
    }
  }
}
