import { createEffect, onCleanup, onMount, type Accessor } from 'solid-js';

const ease = 'cubic-bezier(0.22, 0.61, 0.36, 1)';

type FoldSpace = {
  lines: Accessor<number>; enabled: Accessor<boolean>; expanded: Accessor<boolean>; active: Accessor<boolean>;
  appended: boolean; gap: () => readonly [HTMLElement, 'marginBlockStart' | 'marginBlockEnd'];
};

export function bindFlowerFoldSpace(node: HTMLElement, options: FoldSpace) {
  onMount(() => {
    let previous: number | undefined, height = 0, open = options.expanded(), motion: Animation | undefined, gap: Animation | undefined;
    const stop = () => { motion?.cancel(); gap?.cancel(); };
    createEffect(() => {
      const next = options.lines(), currentOpen = options.expanded(), live = options.enabled();
      if (!live || currentOpen !== open) stop();
      if (next !== previous) {
        const from = motion && (motion.playState === 'running' || motion.playState === 'paused') ? node.getBoundingClientRect().height : height;
        stop();
        height = options.active() || previous !== undefined && live ? node.offsetHeight : 0;
        if (live && !document.hidden && currentOpen === open && (previous !== undefined || options.appended && options.active()) && from !== height && node.checkVisibility()) {
          const timing = { duration: 220, easing: ease };
          motion = node.animate([{ height: `${from}px`, overflow: 'clip' }, { height: `${height}px`, overflow: 'clip' }], timing);
          if (!previous && height) {
            const [owner, property] = options.gap(), margin = getComputedStyle(owner)[property];
            if (parseFloat(margin)) gap = owner.animate([{ [property]: '0px' }, { [property]: margin }], timing);
          }
        }
      }
      previous = next; open = currentOpen;
    });
    onCleanup(stop);
  });
}
