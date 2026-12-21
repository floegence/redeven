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
      const motion = createFlowerLayoutMotion(changed || release ? 220 : 160);
      const advance = (now: number) => {
        const progress = motion(now);
        if (progress === 1 || document.hidden) return stop();
        surface.style.setProperty('--flower-composer-height', (before.height + (next.height - before.height) * progress) + 'px');
        if (changed || release) surface.style.setProperty('--flower-composer-opacity', String(0.5 + 0.5 * progress));
        frame = requestAnimationFrame(advance);
      };
      advance(performance.now());
    };
    const size = new ResizeObserver(() => {
      if (frame) return;
      mode = surface.dataset.flowerBottomMode;
      target = surface.getBoundingClientRect();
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
