type Slot = { x: number; y: number; height: number };

/** The two sections share positions by registration, but each owns its equal-height rows. */
export function observeEnvironmentGridMotion(library: HTMLElement, columns: number) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const timing = { duration: 280, easing: 'cubic-bezier(.2, .8, .2, 1)' };
  const running: Animation[] = [];
  const read = () => {
    const origin = library.getBoundingClientRect();
    const slots = new Map<string, Slot>();
    const cards = new Map<Element, string>();
    for (const card of Array.from(library.querySelectorAll<HTMLElement>('.redeven-environment-grid > .redeven-environment-card'))) {
      const key = card.dataset.environmentGroup ?? 'new-environment';
      const box = card.getBoundingClientRect();
      // The independent destination entrance translates each card on the Y axis.
      const transform = getComputedStyle(card).transform;
      const entrance = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
      slots.set(key, { x: box.left - origin.left, y: box.top - origin.top - entrance, height: box.height });
      cards.set(card, key);
    }
    return { slots, cards };
  };
  let target = document.hidden || reduce.matches ? new Map<string, Slot>() : read().slots;
  let start = target;
  const cancel = () => {
    for (const animation of running) animation.cancel();
    running.length = 0;
  };
  const reset = () => {
    cancel();
    target = document.hidden || reduce.matches ? new Map() : read().slots;
  };

  const update = () => {
    if (reduce.matches || document.hidden) return;
    // Sample the previous transaction before reading the new natural layout.
    // DOM nodes may already have moved between Pinned and Environments.
    const progress = running[0]?.effect?.getComputedTiming().progress ?? 1;
    cancel();
    const previous = target;
    if (progress < 1) {
      for (const [id, end] of previous) {
        const from = start.get(id);
        if (from) previous.set(id, {
          x: from.x + (end.x - from.x) * progress,
          y: from.y + (end.y - from.y) * progress,
          height: from.height + (end.height - from.height) * progress,
        });
      }
    }
    start = previous;
    const next = read();
    target = next.slots;
    if (!previous.size || !library.offsetWidth) return;

    // One track animation per section keeps footers and subsequent rows in flow.
    // No height is left on the grid after a resize, interruption or completion.
    for (const grid of Array.from(library.querySelectorAll<HTMLElement>('.redeven-environment-grid'))) {
      const key = Array.from(grid.children, card => next.cards.get(card)).find(id => id && previous.has(id));
      if (!key) continue;
      const before = previous.get(key)!.height;
      const after = target.get(key)!.height;
      if (Math.abs(before - after) < .5) continue;
      const rows = Math.ceil(grid.childElementCount / columns);
      const tracks = (height: number) => ({ gridTemplateRows: `repeat(${rows}, ${height}px)` });
      running.push(grid.animate([tracks(before), tracks(after)], timing));
    }

    // Track motion already accounts for vertical growth. Translate only the
    // remaining displacement, in library coordinates independent of scrolling.
    const initial = running.length ? read().slots : target;
    for (const [card, id] of next.cards) {
      const from = previous.get(id);
      const to = initial.get(id)!;
      if (!from) {
        running.push(card.animate([{ opacity: 0 }, { opacity: 1 }], timing));
        continue;
      }
      const x = from.x - to.x, y = from.y - to.y;
      if (Math.abs(x) < .5 && Math.abs(y) < .5) continue;
      running.push(card.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], timing));
    }
    const first = running[0];
    if (first) first.onfinish = () => { if (first === running[0]) running.length = 0; };
  };

  // Changes to text, connection activity and tab selection are strictly local.
  const observer = new MutationObserver(records => {
    if (records.some(({ target: node }) => node instanceof HTMLElement && node.matches(
      '.redeven-environment-library, .redeven-environment-library > section, .redeven-environment-grid, '
      + '.redeven-environment-owner-stack, .redeven-environment-owner-details, .redeven-environment-owner-facts, .redeven-card-facts-block',
    ))) update();
  });
  observer.observe(library, { childList: true, subtree: true });
  reduce.addEventListener('change', reset);
  document.addEventListener('visibilitychange', reset);
  return () => {
    observer.disconnect();
    reduce.removeEventListener('change', reset);
    document.removeEventListener('visibilitychange', reset);
    cancel();
  };
}
