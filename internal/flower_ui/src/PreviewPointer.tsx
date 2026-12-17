import { createEffect, onCleanup } from 'solid-js';
import type { FlowerComputerPointer } from './contracts/flowerSurfaceContracts';

// This plane shares the image's scroll container. Normalized coordinates
// address the painted pixels, including when object-fit adds letterboxing.
export function PreviewPointer(props: { image: HTMLImageElement | HTMLCanvasElement; native?: boolean; event: FlowerComputerPointer }) {
  let plane!: HTMLDivElement, cursor!: HTMLDivElement, ring!: HTMLSpanElement, glyph!: SVGSVGElement;
  let previous: FlowerComputerPointer | undefined;
  let arrival = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  createEffect(() => {
    const image = props.image;
    const place = () => {
      const w = image instanceof HTMLCanvasElement ? image.width : image.naturalWidth;
      const h = image instanceof HTMLCanvasElement ? image.height : image.naturalHeight;
      if (!w || !h) return;
      const scale = Math.min(image.clientWidth / w, image.clientHeight / h);
      const width = w * scale, height = h * scale;
      Object.assign(plane.style, {
        left: (image.offsetLeft + (image.clientWidth - width) / 2) + 'px',
        top: (image.offsetTop + (image.clientHeight - height) / 2) + 'px', width: width + 'px', height: height + 'px',
      });
    };
    const resize = new ResizeObserver(place);
    resize.observe(image); resize.observe(image.parentElement!);
    place();
    onCleanup(() => resize.disconnect());
  });
  createEffect(() => {
    const event = props.event;
    if (!event) return;
    const now = performance.now();
    const changed = previous && (previous.x !== event.x || previous.y !== event.y);
    const moving = changed && !reduced.matches && event.kind !== 'drag' && previous?.kind !== 'drag';
    if (changed) arrival = now + (moving ? 155 : 0);
    const delay = reduced.matches ? 0 : Math.max(0, arrival - now);
    if (!previous || changed) {
      cursor.style.transitionDuration = moving ? '155ms' : '0ms';
      cursor.style.left = (event.x * 100) + '%';
      cursor.style.top = (event.y * 100) + '%';
    }
    previous = event;
    cursor.dataset.kind = event.kind;
    cursor.dataset.button = event.button ?? '';
    cursor.dataset.count = String(event.count ?? 0);
    for (const animation of plane.getAnimations()) animation.cancel();
    if (props.native) plane.animate(reduced.matches ? [{ opacity: 1 }, { opacity: 0 }] : [
      { opacity: 1, offset: 0 }, { opacity: 1, offset: 2 / 15 }, { opacity: 0.55, offset: 8 / 15 }, { opacity: 0, offset: 1 },
    ], { delay: reduced.matches ? 8000 : 0, duration: reduced.matches ? 0 : 15000, fill: 'forwards' });
    else plane.animate([{ opacity: 1 }, { opacity: 0 }], { delay: 1600, duration: reduced.matches ? 0 : 200, fill: 'forwards' });
    if (event.kind === 'scroll') cursor.style.setProperty('--wheel-angle', Math.atan2(event.dy ?? 0, event.dx ?? 0) + 'rad');
    if (event.kind === 'release' || event.kind === 'scroll') {
      for (const animation of ring.getAnimations()) animation.cancel();
      ring.animate(reduced.matches ? [{ opacity: 1 }, { opacity: 1 }] : [
        { transform: 'scale(.45)', opacity: 1 }, { transform: 'scale(1.6)', opacity: 0 },
      ], { duration: 350, delay, iterations: event.count === 2 ? 2 : 1 });
      if (!reduced.matches && event.kind === 'release') {
        glyph.animate([{ transform: 'scale(.84)' }, { transform: 'scale(1)' }], { duration: 125, delay });
      }
    }
  });
  onCleanup(() => { for (const animation of plane.getAnimations({ subtree: true })) animation.cancel(); });
  return <div ref={plane} class="flower-pointer-plane" aria-hidden="true">
    <div ref={cursor} class="flower-agent-pointer">
      <span ref={ring} />
      <svg ref={glyph} width="22" height="24" viewBox="0 0 22 24" fill="currentColor" stroke="var(--viewer-canvas)" stroke-width="1.6" stroke-linejoin="round">
        <path d="M2 2 19 13 11.7 14.2 8 21Z" />
      </svg>
    </div>
  </div>;
}
