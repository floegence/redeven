import { createEffect, createMemo, onCleanup, onMount, type Accessor } from 'solid-js';

const ease = 'cubic-bezier(0.22, 0.61, 0.36, 1)';

export function bindFlowerHeadingLayout(node: HTMLElement, identity: Accessor<string>, enabled: Accessor<boolean>) {
  const key = createMemo(() => enabled() ? identity() : '');
  const previous = new Map<string, { left: number; motion?: Animation }>();
  let revision = 0;
  const stop = () => {
    for (const edge of previous.values()) edge.motion?.cancel();
    previous.clear();
  };
  onMount(() => createEffect(() => {
    const request = ++revision;
    if (!key() || document.hidden) { stop(); return; }
    queueMicrotask(() => {
      if (request !== revision) return;
      if (!node.isConnected || !node.checkVisibility() || document.hidden) { stop(); return; }
      const origin = node.getBoundingClientRect().left;
      const trailing = node.querySelectorAll('.flower-activity-inline-duration, .flower-tool-sequence-chevron, .flower-turn-summary-chevron');
      const positions = Array.from(trailing, (element, index) => {
        const slot = element.matches('.flower-activity-inline-duration') ? `elapsed:${index}` : 'disclosure';
        const prior = previous.get(slot);
        const translation = prior?.motion && (prior.motion.effect as KeyframeEffect).target;
        const offset = translation ? parseFloat(getComputedStyle(translation).translate) || 0 : 0;
        const left = element.getBoundingClientRect().left - origin - (translation === element ? offset : 0);
        return { slot, element, left, delta: prior ? prior.left + offset - left : 0 };
      });
      stop();
      for (const { slot, element, left, delta } of positions) {
        const motion = Math.abs(delta) > 1 ? element.animate([
          { translate: `${Math.max(-4, Math.min(12, delta))}px`, opacity: 0.76 }, { translate: '0px', opacity: 1 },
        ], { id: 'flower-heading-edge', duration: 180, easing: ease }) : undefined;
        previous.set(slot, { left, motion });
      }
    });
  }));
  onCleanup(() => { revision++; stop(); });
}

export function animateFlowerFoldLabel(node: HTMLElement, duration = 180) {
  return node.animate([{ opacity: 0.82 }, { opacity: 1 }], { id: 'flower-fold-label', duration, easing: ease });
}

export function bindFlowerFoldLabel(node: HTMLElement, identity: Accessor<string>, enabled: Accessor<boolean>, expanded: Accessor<boolean>, arriving = false, duration = 180) {
  const key = createMemo(identity);
  onMount(() => {
    let previous = arriving ? undefined : key(), open = expanded(), animation: Animation | undefined;
    createEffect(() => {
      const next = key(), currentOpen = expanded(), live = enabled();
      if (!live || currentOpen !== open) animation?.cancel();
      else if (previous !== next && !document.hidden && node.checkVisibility() && !['running', 'paused'].includes(animation?.playState ?? '')) {
        animation = animateFlowerFoldLabel(node, duration);
      }
      previous = next; open = currentOpen;
    });
    onCleanup(() => animation?.cancel());
  });
}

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
