import { expect } from 'vitest';

/** Measure the rendered line, including the gap inside its surrounding lane. */
export async function expectFlowerColumn(root: ParentNode, side = false) {
  await expect.poll(() => {
    const progress = root.querySelector('.flower-model-status-indicator')?.getBoundingClientRect();
    const composer = root.querySelector(side ? '.flower-side-compose' : '.flower-chat-bottom-dock .flower-composer')?.getBoundingClientRect();
    const column = root.querySelector(side ? '.flower-side-transcript > div' : '.flower-transcript-stack')?.getBoundingClientRect();
    if (!progress?.height || !composer?.height || !column?.width) return null;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {
      gap: Math.abs(composer.top - progress.bottom - 0.35 * rem),
      icon: Math.abs(composer.left - progress.left),
      start: Math.abs(column.left - composer.left),
      end: Math.abs(column.right - composer.right),
    };
  }).toEqual({ gap: expect.closeTo(0, 0), icon: expect.closeTo(0, 0), start: expect.closeTo(0, 0), end: expect.closeTo(0, 0) });
}
