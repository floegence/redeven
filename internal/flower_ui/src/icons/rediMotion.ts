import { createRenderEffect, createSignal, onCleanup, untrack, type Accessor } from 'solid-js';
import type { RediScene } from './rediScene';

const work = new Set<RediScene>(['sync','working','think','search','tool','write','wait','compact','finish']);

export function createRediBodyScene(
  scene: Accessor<RediScene>, mode: Accessor<'moving' | 'paused' | 'still'>,
  holdMs: (previous: RediScene) => number,
) {
  const [body, setBody] = createSignal(untrack(scene));
  createRenderEffect(() => {
    const next = scene();
    const previous = untrack(body);
    if (mode() === 'paused' || previous === next) return;
    // Only ongoing work can defer another loop. Decisions and outcomes take priority.
    const delay = mode() === 'moving' && work.has(previous) && work.has(next) ? holdMs(previous) : 0;
    if (delay) {
      const timer = window.setTimeout(() => setBody(next), delay);
      onCleanup(() => window.clearTimeout(timer));
    } else setBody(next);
  });
  return body;
}

// The local CSS offsets have their own clock. Capture them (including any
// unfinished blend) before updating the selector. Batch reads between writes.
export function createRediMotion(scene: Accessor<RediScene>, still: Accessor<boolean | undefined>) {
  return (root: SVGGElement) => {
    const clearBlend = (event: AnimationEvent) => {
      if (event.animationName === 'redi-blend' && event.target instanceof SVGElement) {
        const part = event.target;
        if (part.getAnimations().some(animation => animation instanceof CSSAnimation && animation.animationName === 'redi-blend')) return;
        part.removeAttribute('data-redi-blend');
        part.style.removeProperty('--redi-from');
        part.style.removeProperty('--redi-alpha');
      }
    };
    root.addEventListener('animationend', clearBlend);
    root.addEventListener('animationcancel', clearBlend);
    createRenderEffect(() => {
      const next = scene();
      if (still() || !root.isConnected || !root.dataset.rediMotion) {
        root.querySelectorAll('[data-redi-blend]').forEach(part => part.removeAttribute('data-redi-blend'));
        root.dataset.rediMotion = next;
        return;
      }
      if (root.dataset.rediMotion === next) return;
      const parts = [...root.querySelectorAll<SVGElement>('[data-part], .redi-glance')];
      const before = parts.map(part => {
        const { transform, opacity } = getComputedStyle(part);
        return { transform, opacity };
      });
      parts.forEach(part => part.removeAttribute('data-redi-blend'));
      root.dataset.rediMotion = next;
      // The full peek rises from below the ledge only on first mount.
      if (next === 'peek') root.setAttribute('data-redi-return', '');
      const changed = parts.map((part, i) => {
        const { transform, opacity } = getComputedStyle(part);
        return before[i].transform !== transform || before[i].opacity !== opacity;
      });
      parts.forEach((part, i) => {
        if (!changed[i]) return;
        part.style.setProperty('--redi-from', before[i].transform);
        part.style.setProperty('--redi-alpha', before[i].opacity);
        part.setAttribute('data-redi-blend', '');
      });
    });
  };
}
