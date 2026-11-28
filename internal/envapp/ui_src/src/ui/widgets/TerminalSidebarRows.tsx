import { createListTransition } from '@solid-primitives/transition-group';
import { mapArray, onCleanup, untrack, type JSX } from 'solid-js';

const settle = 'cubic-bezier(0.22, 0.8, 0.24, 1)';

export function TerminalSidebarRows(props: {
  ids: readonly string[];
  children: (id: string) => JSX.Element;
}) {
  const slots = mapArray(() => props.ids, id => (
    <div data-terminal-motion-slot={id}><div class="terminal-motion-content">{props.children(id)}</div></div>
  ) as HTMLDivElement);
  if (typeof window === 'undefined' || typeof Element.prototype.animate !== 'function') return <>{slots()}</>;
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const animations = new Set<Animation>();
  const departures = new Map<string, HTMLElement>();
  const finishMotion = () => { if (media?.matches) for (const animation of animations) animation.finish(); };
  media?.addEventListener?.('change', finishMotion);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    media?.removeEventListener?.('change', finishMotion);
    for (const animation of animations) animation.cancel();
  });

  const play = (slot: HTMLElement, id: string, frames: Keyframe[], duration: number, done?: () => void) => {
    const animation = slot.animate(frames, { id, duration, easing: settle });
    animations.add(animation);
    const release = () => { animations.delete(animation); if (!disposed) done?.(); };
    animation.finished.then(release, release);
  };

  let renderedCount = untrack(() => props.ids.length);
  const rows = createListTransition(slots, {
    exitMethod: 'keep-index',
    onChange({ list, added, removed, unchanged, finishRemoved }) {
      // finishRemoved also reports only unchanged rows, but it shrinks the rendered list.
      const reorder = !added.length && !removed.length && list.length === renderedCount;
      renderedCount = list.length;
      const resumed = new Map<HTMLElement, { height: number; opacity: string }>();
      for (const slot of added) {
        const departing = departures.get(slot.dataset.terminalMotionSlot!);
        if (!departing) continue;
        resumed.set(slot, { height: departing.offsetHeight, opacity: getComputedStyle(departing).opacity });
        departing.hidden = true;
        departing.getAnimations().forEach(animation => animation.finish());
      }
      for (const slot of removed) {
        slot.setAttribute('inert', '');
        slot.setAttribute('aria-hidden', 'true');
        for (const element of slot.querySelectorAll('[id]')) element.removeAttribute('id');
      }
      if (media?.matches) {
        if (removed.length) {
          removed.forEach(slot => { slot.hidden = true; });
          queueMicrotask(() => { if (!disposed) finishRemoved(removed); });
        }
        return;
      }
      for (const slot of removed) {
        const height = slot.offsetHeight;
        const opacity = getComputedStyle(slot).opacity;
        const id = slot.dataset.terminalMotionSlot!;
        departures.set(id, slot);
        slot.style.overflow = 'clip';
        slot.getAnimations().forEach(animation => animation.cancel());
        play(slot, 'terminal-row-exit', [{ height: `${height}px`, opacity }, { height: '0px', opacity: 0 }], 185, () => {
          if (departures.get(id) === slot) departures.delete(id);
          finishRemoved([slot]);
        });
      }
      const moved = reorder ? unchanged : [];
      const positions = moved.map(slot => slot.getBoundingClientRect().top);
      queueMicrotask(() => {
        if (disposed || media?.matches) return;
        for (const slot of added) {
          if (!slot.isConnected || slot.inert) continue;
          slot.style.overflow = 'clip';
          const start = resumed.get(slot);
          const fraction = start && slot.offsetHeight ? Math.min(1, start.height / slot.offsetHeight) : 0;
          play(slot, 'terminal-row-enter', [
            { gridTemplateRows: `${fraction}fr`, opacity: start?.opacity ?? 0 }, { gridTemplateRows: '1fr', opacity: 1 },
          ], 245, () => { if (!slot.inert) slot.style.overflow = ''; });
        }
        for (const slot of moved) slot.getAnimations().filter(animation => animation.id === 'terminal-row-move').forEach(animation => animation.cancel());
        const offsets = moved.map((slot, index) => {
          const rect = slot.getBoundingClientRect();
          return rect.width && slot.offsetWidth ? (positions[index] - rect.top) * slot.offsetWidth / rect.width : 0;
        });
        moved.forEach((slot, index) => {
          const offset = offsets[index];
          if (Math.abs(offset) < 0.5 || !slot.isConnected) return;
          play(slot, 'terminal-row-move', [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }], 285);
        });
      });
    },
  });
  return <>{rows()}</>;
}
