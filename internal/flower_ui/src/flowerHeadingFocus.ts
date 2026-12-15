import { createEffect, createMemo, onCleanup, onMount, type Accessor } from 'solid-js';

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const motionID = 'flower-heading-focus';

// The rendered text is the only copy. Measure the first changed grapheme in
// its real font, including nested file verbs, field gaps and tabular counts.
function headingText(node: HTMLElement) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const parts: Text[] = [];
  for (let part = walker.nextNode(); part; part = walker.nextNode()) {
    if (!part.nodeValue || part.parentElement?.closest('svg, .flower-visually-hidden, .flower-activity-inline-icon, .flower-activity-inline-duration')) continue;
    parts.push(part as Text);
  }
  return { parts, value: parts.map(part => part.data).join('') };
}

function changeOffset(before: string, after: string) {
  let index = 0;
  while (index < before.length && before[index] === after[index]) index++;
  // Removing part of a combining sequence can also change the last base glyph.
  return Math.min(graphemes.segment(before).containing(index)?.index ?? index,
    graphemes.segment(after).containing(index)?.index ?? index);
}

function boundary(parts: Text[], offset: number) {
  for (const part of parts) {
    if (offset < part.length) {
      const range = document.createRange();
      range.setStart(part, offset);
      range.collapse(true);
      return range.getBoundingClientRect().left;
    }
    offset -= part.length;
  }
}

export function transferFlowerFocus(animation: Animation, target: HTMLElement) {
  const effect = animation.effect as KeyframeEffect;
  effect.target?.removeAttribute('data-flower-focus');
  target.setAttribute('data-flower-focus', '');
  effect.target = target;
}

function focusFrames(start: number, end: number, edge = start - 24) {
  const frame = (position: number) => ({ '--flower-focus-start': start + 'px', '--flower-focus-edge': position + 'px' });
  return [frame(edge), frame(end + 24)];
}

export function animateFlowerFocus(node: HTMLElement, end: number, start = 0, maxDuration = 512) {
  const active = node.getAnimations().find(animation => animation.id === motionID);
  // If the tail grows again before it resolves, continue from the painted
  // edge. A replacement to its left may move the edge back to that edit.
  let clear = start;
  let edge: number | undefined;
  if (active) {
    const style = getComputedStyle(node);
    const painted = parseFloat(style.getPropertyValue('--flower-focus-edge'));
    const sharp = Math.max(parseFloat(style.getPropertyValue('--flower-focus-start')), painted - 24);
    if (start > sharp) {
      clear = sharp;
      edge = Math.min(start, painted);
    }
  }
  const frames = focusFrames(clear, end, edge);
  const duration = Math.min(maxDuration, 273 + (end - (edge ?? start)) * 1.24);
  if (active) {
    const effect = active.effect as KeyframeEffect;
    effect.setKeyframes(frames);
    effect.updateTiming({ duration, delay: 0 });
    active.currentTime = 0;
    return active;
  }
  node.setAttribute('data-flower-focus', '');
  const motion = node.animate(frames, { id: motionID, duration, easing: 'cubic-bezier(0.32, 0.12, 0.68, 0.88)', fill: 'backwards' });
  const onHide = () => { if (document.hidden) motion.cancel(); };
  document.addEventListener('visibilitychange', onHide);
  const release = () => {
    document.removeEventListener('visibilitychange', onHide);
    const target = (motion.effect as KeyframeEffect).target;
    if (!target?.getAnimations().some(other => other !== motion && other.id === motionID)) target?.removeAttribute('data-flower-focus');
    if (motion.playState === 'finished') motion.cancel();
  };
  void motion.finished.then(release, release);
  return motion;
}

type HeadingOptions = {
  change: Accessor<unknown>;
  enabled: Accessor<boolean>;
  expanded?: Accessor<boolean>;
  arriving?: boolean;
  viewport?: Accessor<HTMLElement | undefined>;
};

export function bindFlowerHeading(target: Accessor<HTMLElement | undefined>, options: HeadingOptions) {
  const change = createMemo(options.change);
  let motion: Animation | undefined;
  let revision = 0;
  const stop = () => {
    revision++;
    motion?.cancel();
    motion = undefined;
  };
  onMount(() => {
    let previous: string | undefined = options.arriving ? '' : undefined;
    let expanded = options.expanded?.();
    let priorChange: unknown;
    createEffect(() => {
      const key = change(), open = options.expanded?.(), enabled = options.enabled();
      const changed = key !== priorChange;
      const manual = open !== expanded;
      expanded = open;
      priorChange = key;
      if (!enabled || manual) {
        stop();
        const node = target();
        if (node && changed) previous = headingText(node).value;
        return;
      }
      if (!changed && previous !== undefined) return;
      const request = ++revision;
      // Solid may move a preview or replace its nested label in this update.
      queueMicrotask(() => {
        if (request !== revision) return;
        const node = target();
        if (!node) return;
        const { parts, value } = headingText(node);
        const before = previous;
        previous = value;
        if (before === undefined || !node.isConnected || document.hidden || !node.animate
          || window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches
          || node.closest('[hidden], [inert]') || node.closest('button')?.matches(':focus-visible')) return;
        // A new call can replace a single preview in the same summary. Its
        // arrival already owns placement and folding, so adjust that animation
        // before its first frame. Parallel calls keep independent entrances.
        const child = node.querySelector<HTMLElement>('[data-flower-focus]');
        if (child) {
          stop();
          if (!child.closest('.flower-tool-sequence-preview:only-child')) return;
          const arrival = child.getAnimations().find(item => item.id === motionID);
          if (!arrival || Number(arrival.currentTime) > 0) return;
          const left = boundary(parts, changeOffset(before, value));
          const rect = child.getBoundingClientRect();
          // Distinct calls with identical labels still own their new timing
          // and result handoff. Keep the entire shared title sharp.
          const start = Math.max(0, Math.min(left ?? rect.right, rect.right) - rect.left);
          (arrival.effect as KeyframeEffect).setKeyframes(focusFrames(start, rect.width));
          return;
        }
        if (value === before) return;
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const viewport = options.viewport?.()?.getBoundingClientRect();
        if (options.viewport && (rect.bottom <= Math.max(0, viewport?.top ?? 0)
          || rect.top >= Math.min(window.innerHeight, viewport?.bottom ?? window.innerHeight))) return;
        const left = boundary(parts, changeOffset(before, value));
        if (left === undefined) { stop(); return; }
        const end = (node.querySelector('.flower-tool-sequence-chevron')?.getBoundingClientRect().left ?? rect.right) - rect.left;
        const start = Math.max(0, left - rect.left);
        if (start < end) motion = animateFlowerFocus(node, end, start);
      });
    });
  });
  onCleanup(stop);
  return stop;
}
