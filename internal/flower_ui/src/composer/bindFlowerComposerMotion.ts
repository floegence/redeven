import { createEffect, onCleanup, onMount, type Accessor } from 'solid-js';

export function bindFlowerComposerMotion(surface: HTMLElement, disabled: Accessor<boolean>) {
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let target = surface.getBoundingClientRect();
    let mode = surface.dataset.flowerBottomMode;
    let frame = 0;
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      delete surface.dataset.flowerComposerMotion;
      surface.style.removeProperty('--flower-composer-height');
      surface.style.removeProperty('--flower-composer-target');
      surface.style.removeProperty('--flower-composer-opacity');
    };
    const measure = () => {
      const before = frame ? surface.getBoundingClientRect() : target;
      const changed = mode !== surface.dataset.flowerBottomMode;
      mode = surface.dataset.flowerBottomMode;
      const active = surface.dataset.flowerComposerMotion;
      if (active) delete surface.dataset.flowerComposerMotion;
      const next = surface.getBoundingClientRect();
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
      surface.style.setProperty('--flower-composer-target', next.height + 'px');
      const duration = changed || release ? 220 : 160;
      let elapsed = 0;
      let last = performance.now();
      const advance = (now: number) => {
        elapsed += Math.min(24, Math.max(0, now - last));
        last = now;
        if (elapsed >= duration || document.hidden) return stop();
        const fraction = elapsed / duration;
        const progress = fraction * fraction * (3 - 2 * fraction);
        surface.style.setProperty('--flower-composer-height', (before.height + (next.height - before.height) * progress) + 'px');
        if (changed || release) surface.style.setProperty('--flower-composer-opacity', String(0.5 + 0.5 * progress));
        frame = requestAnimationFrame(advance);
      };
      advance(last);
    };
    const size = new ResizeObserver(() => {
      if (!frame) target = surface.getBoundingClientRect();
    });
    size.observe(surface);
    const content = new MutationObserver(records => {
      if (records.some(record => record.target !== surface || record.attributeName !== 'style')) measure();
    });
    content.observe(surface, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-flower-bottom-mode', 'style'] });
    createEffect(() => { if (disabled()) stop(); });
    onCleanup(() => { size.disconnect(); content.disconnect(); stop(); });
  });
}
