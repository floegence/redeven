import '../../index.css';
import './plugin-creation-workspace.css';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { I18nProvider } from '../i18n';
import { PluginCreationPlaceholder } from './PluginCreationPlaceholder';

let dispose: (() => void) | undefined;
const media = commands as unknown as {
  emulateMediaPreferences: (preferences: { reducedMotion?: 'reduce' | 'no-preference'; forcedColors?: 'active' | 'none' }) => Promise<void>;
};
afterEach(async () => {
  dispose?.();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' });
});
function mount() {
  const [active, setActive] = createSignal(true);
  const host = document.createElement('div');
  host.style.cssText = 'height:440px;width:100%';
  document.body.append(host);
  dispose = render(() => <FloeConfigProvider><I18nProvider>
    <PluginCreationPlaceholder active={active()} state="running" onChecks={() => {}} />
  </I18nProvider></FloeConfigProvider>, host);
  const composition = host.querySelector<HTMLElement>('.plugin-creation-composition')!;
  const scenes = [...composition.querySelectorAll<HTMLElement>('.plugin-creation-scene')];
  const animations = composition.getAnimations({ subtree: true });
  const seek = (time: number) => { for (const animation of animations) { animation.pause(); animation.currentTime = time; } };
  return { host, composition, scenes, animations, seek, setActive };
}
const opacity = (element: Element) => Number(getComputedStyle(element).opacity);
it('cycles all four scenes with overlapping rotation, including the wrap, without shifting the caption', async () => {
  await page.viewport(1000, 700);
  const { host, composition, scenes, seek } = mount();
  const bounds = composition.getBoundingClientRect().toJSON();
  const caption = host.querySelector('.plugin-creation-placeholder-caption')!;
  const captionBounds = caption.getBoundingClientRect().toJSON();
  for (let index = 0; index < scenes.length; index++) {
    seek(index * 6000 + 2200);
    expect(scenes.map(opacity)).toEqual(scenes.map((_, other) => Number(index === other)));
    seek(index * 6000 + 5700);
    for (const scene of [scenes[index], scenes[(index + 1) % scenes.length]]) {
      expect(opacity(scene)).toBeGreaterThan(.1);
      expect(opacity(scene)).toBeLessThan(.9);
      const matrix = new DOMMatrix(getComputedStyle(scene).transform);
      expect(Math.abs(matrix.b)).toBeGreaterThan(.001);
    }
    expect(composition.getBoundingClientRect().toJSON()).toEqual(bounds);
    expect(caption.getBoundingClientRect().toJSON()).toEqual(captionBounds);
  }
  seek(24200);
  expect(opacity(scenes[0])).toBe(1);
  expect(composition.getAttribute('aria-hidden')).toBe('true');
  expect(getComputedStyle(composition).pointerEvents).toBe('none');
});
it('adds and fills dots in sequence, then lets the brush draw before lifting and underlining', () => {
  const { composition, seek } = mount();
  const dots = [...composition.querySelectorAll('.plugin-creation-dot')];
  for (const time of [0, 24000, 48000]) {
    seek(time);
    expect(opacity(dots[0])).toBeGreaterThan(opacity(dots[1]));
    expect(opacity(dots[1])).toBeGreaterThanOrEqual(opacity(dots[2]));
    expect(opacity(dots[2])).toBe(0);
  }
  seek(1100);
  expect(getComputedStyle(dots[0].firstElementChild!).clipPath).toBe('inset(0px)');
  expect(getComputedStyle(dots[2].firstElementChild!).clipPath).not.toBe('inset(0px)');
  seek(2300);
  for (const dot of dots) expect(getComputedStyle(dot.firstElementChild!).clipPath).toBe('inset(0px)');
  const paint = composition.querySelector('.plugin-creation-paint')!;
  const underline = composition.querySelector('.plugin-creation-paint-accent')!;
  const brush = composition.querySelector('.plugin-creation-brush')!;
  seek(12700);
  expect(parseFloat(getComputedStyle(paint).strokeDashoffset)).toBeGreaterThan(.5);
  const initialBrush = brush.getBoundingClientRect().x;
  seek(15500);
  expect(parseFloat(getComputedStyle(paint).strokeDashoffset)).toBe(0);
  expect(parseFloat(getComputedStyle(underline).strokeDashoffset)).toBe(1);
  expect(brush.getBoundingClientRect().x).toBeGreaterThan(initialBrush + 50);
  seek(17200);
  expect(parseFloat(getComputedStyle(underline).strokeDashoffset)).toBe(0);
});
it('tumbles a complete die, holds its resting pose and chooses a fresh random roll only at the next cycle', () => {
  const random = vi.spyOn(Math, 'random').mockReturnValue(.1);
  const { composition, seek } = mount();
  const die = composition.querySelector<HTMLElement>('.plugin-creation-die')!;
  expect([...die.children].map(face => face.children.length)).toEqual([1, 2, 3, 4, 5, 6]);
  const originalRoll = die.style.cssText;
  seek(6300);
  const moving = getComputedStyle(die).transform;
  seek(8500);
  const resting = getComputedStyle(die).transform;
  expect(moving).not.toBe(resting);
  seek(11000);
  expect(getComputedStyle(die).transform).toBe(resting);
  expect(die.style.cssText).toBe(originalRoll);
  random.mockReturnValue(.9);
  die.dispatchEvent(new AnimationEvent('animationiteration', { animationName: 'plugin-creation-die-roll' }));
  expect(die.style.cssText).not.toBe(originalRoll);
});
it('orders sun, clouds, rain and a gentle lightning accent before the sky clears', () => {
  const { composition, seek } = mount();
  const sun = composition.querySelector('.plugin-creation-sun')!;
  const cloud = composition.querySelector('.plugin-creation-cloud')!;
  const rain = composition.querySelector('.plugin-creation-rain')!;
  const lightning = composition.querySelector('.plugin-creation-lightning')!;
  seek(18100);
  expect([sun, cloud, rain, lightning].map(opacity)).toEqual([1, 0, 0, 0]);
  seek(19800);
  expect(opacity(cloud)).toBe(1);
  expect(opacity(rain)).toBe(0);
  seek(21240);
  expect(opacity(cloud)).toBe(1);
  expect(opacity(rain)).toBeGreaterThan(.5);
  expect(opacity(lightning)).toBe(1);
  seek(23200);
  expect([sun, rain, lightning].map(opacity)).toEqual([1, 0, 0]);
});
it('pauses every scene offscreen and preserves the mounted artwork when it returns', async () => {
  const { host, composition } = mount();
  const background = host.querySelector<HTMLElement>('.plugin-creation-atmosphere')!;
  host.style.transform = 'translateY(10000px)';
  await expect.poll(() => background.dataset.active).toBe('false');
  for (const animation of composition.getAnimations({ subtree: true })) expect(animation.playState).toBe('paused');
  host.style.transform = '';
  await expect.poll(() => background.dataset.active).toBe('true');
  expect(host.querySelector('.plugin-creation-composition')).toBe(composition);
  for (const animation of composition.getAnimations({ subtree: true })) expect(animation.playState).toBe('running');
});
it('fits narrow previews and shows only static filled dots for live reduced-motion and forced-color preferences', async () => {
  await page.viewport(320, 640);
  const { composition, scenes } = mount();
  const bounds = composition.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(320);
  for (const preference of [{ reducedMotion: 'reduce' as const }, { reducedMotion: 'no-preference' as const, forcedColors: 'active' as const }]) {
    await media.emulateMediaPreferences(preference);
    expect(composition.getAnimations({ subtree: true })).toHaveLength(0);
    expect(opacity(scenes[0])).toBe(1);
    for (const scene of scenes.slice(1)) expect(getComputedStyle(scene).display).toBe('none');
    for (const fill of composition.querySelectorAll('.plugin-creation-dot i')) expect(getComputedStyle(fill).clipPath).toBe('none');
  }
});
