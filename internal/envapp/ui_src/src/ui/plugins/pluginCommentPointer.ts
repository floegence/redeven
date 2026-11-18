import { onCleanup } from 'solid-js';

// Floe 0.101.50 cancels an image gesture on capture loss. macOS can deliver
// implicit mouse release in the opposite order to CDP: lost capture, then up.
// Leave the real up to the same SVG. Never turn a cancellation into a commit.
// Remove when the published ImageAnnotationSurface owns a document pointer session.
export function retainCommentRelease(host: HTMLElement) {
  const lost = (event: PointerEvent) => {
    const svg = event.target;
    if (event.pointerType === 'mouse' && !event.buttons && svg instanceof SVGSVGElement
      && svg.contains(svg.ownerDocument.elementFromPoint(event.clientX, event.clientY))) event.stopPropagation();
  };
  host.addEventListener('lostpointercapture', lost, true);
  onCleanup(() => host.removeEventListener('lostpointercapture', lost, true));
}
