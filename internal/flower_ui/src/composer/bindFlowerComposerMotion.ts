import { createEffect, createMemo, on, onCleanup, onMount, type Accessor } from 'solid-js';
import { createFlowerLayoutMotion } from '../flowerLayoutMotion';

export function bindFlowerComposerMotion(surface: HTMLElement, options: {
  owner: Accessor<string>;
  disabled: Accessor<boolean>;
  measureEditor: () => void;
}) {
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const owner = createMemo(options.owner);
    const disabled = createMemo(options.disabled);
    let target: DOMRect | undefined;
    let mode: string | undefined;
    let frame = 0;
    let zoom = 1;
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      delete surface.dataset.flowerComposerMotion;
      surface.style.removeProperty('--flower-composer-height');
      surface.style.removeProperty('--flower-composer-target');
      surface.style.removeProperty('--flower-composer-opacity');
    };
    const measure = () => {
      if (!target) return;
      const before = frame ? surface.getBoundingClientRect() : target;
      const changed = mode !== surface.dataset.flowerBottomMode;
      mode = surface.dataset.flowerBottomMode;
      const active = surface.dataset.flowerComposerMotion;
      // Measuring the smaller destination must not let the browser clamp the
      // transcript, then restore its old range when the animation starts.
      // Hold the outer dock while measuring the unrestrained composer.
      const dock = surface.parentElement?.closest<HTMLElement>('.flower-composer-anchor');
      const minimum = dock?.style.minBlockSize;
      if (dock) dock.style.minBlockSize = before.height / zoom + 'px';
      if (active) delete surface.dataset.flowerComposerMotion;
      const next = surface.getBoundingClientRect();
      if (dock) dock.style.minBlockSize = minimum ?? '';
      const same = !changed && next.height === target.height;
      target = next;
      if (disabled() || document.hidden || !before.height || !next.height || before.width !== next.width) return stop();
      if (same) {
        if (active) surface.dataset.flowerComposerMotion = active;
        return;
      }
      stop();
      if (!changed && Math.abs(before.height - next.height) < 2) return;
      const release = mode === 'chat' && (changed || active === 'release') && before.height > next.height;
      surface.dataset.flowerComposerMotion = release ? 'release' : 'resize';
      surface.style.setProperty('--flower-composer-target', next.height / zoom + 'px');
      const motion = createFlowerLayoutMotion(changed || release ? 220 : 160);
      const advance = (now: number) => {
        const progress = motion(now);
        if (progress === 1 || document.hidden) return stop();
        surface.style.setProperty('--flower-composer-height', (before.height + (next.height - before.height) * progress) / zoom + 'px');
        if (changed || release) surface.style.setProperty('--flower-composer-opacity', String(0.5 + 0.5 * progress));
        frame = requestAnimationFrame(advance);
      };
      advance(performance.now());
    };
    const size = new ResizeObserver(() => {
      if (frame) return;
      mode = surface.dataset.flowerBottomMode;
      target = surface.getBoundingClientRect();
      zoom = surface.currentCSSZoom || 1;
    });
    const content = new MutationObserver(records => {
      if (records.some(record => record.target !== surface || record.attributeName !== 'style')) measure();
    });
    content.observe(surface, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-flower-bottom-mode', 'style'] });
    createEffect(on([owner, disabled], () => {
      stop();
      target = undefined;
      size.disconnect();
      options.measureEditor();
      if (!disabled()) size.observe(surface);
    }));
    onCleanup(() => { size.disconnect(); content.disconnect(); stop(); });
  });
}
