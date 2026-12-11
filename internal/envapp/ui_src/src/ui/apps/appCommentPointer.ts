import { onCleanup } from 'solid-js';

// Floe 0.101.50 cancels an image gesture on capture loss. macOS can deliver
// implicit mouse release in the opposite order to CDP: lost capture, then up.
// Leave the real up to the same SVG. Never turn a cancellation into a commit.
// Remove when the published ImageAnnotationSurface owns a document pointer session.
export function retainCommentRelease(host: HTMLElement) {
  // Once a stroke starts, the floating editor must remain transparent to that
  // pointer even between native capture loss and the matching release.
  let held: number | undefined;
  const press = (event: PointerEvent) => {
    if (held !== undefined || !event.isPrimary || event.button !== 0 || !(event.target instanceof SVGElement)) return;
    held = event.pointerId; host.dataset.commentStroke = '';
  };
  const clear = () => { held = undefined; delete host.dataset.commentStroke; };
  const release = (event: PointerEvent) => { if (event.pointerId === held) clear(); };
  const lost = (event: PointerEvent) => {
    const svg = event.target;
    if (event.pointerType === 'mouse' && !event.buttons && svg instanceof SVGSVGElement
      && svg.contains(svg.ownerDocument.elementFromPoint(event.clientX, event.clientY))) event.stopPropagation();
  };
  host.addEventListener('lostpointercapture', lost, true);
  host.addEventListener('pointerdown', press, true);
  window.addEventListener('pointerup', release, true); window.addEventListener('pointercancel', release, true); window.addEventListener('blur', clear);
  onCleanup(() => {
    clear(); host.removeEventListener('lostpointercapture', lost, true); host.removeEventListener('pointerdown', press, true);
    window.removeEventListener('pointerup', release, true); window.removeEventListener('pointercancel', release, true); window.removeEventListener('blur', clear);
  });
}
