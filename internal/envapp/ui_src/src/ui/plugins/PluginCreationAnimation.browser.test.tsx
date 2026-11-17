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
it('moves unframed artwork in from the right and out to the left, including the wrap, without shifting the caption', async () => {
  await page.viewport(1000, 700);
  const { host, composition, scenes, seek } = mount();
  const bounds = composition.getBoundingClientRect().toJSON();
  const caption = host.querySelector('.plugin-creation-placeholder-caption')!;
  const captionBounds = caption.getBoundingClientRect().toJSON();
  for (let index = 0; index < scenes.length; index++) {
    seek(index * 6000 + 2200);
    expect(scenes.map(opacity)).toEqual(scenes.map((_, other) => Number(index === other)));
    const rest = scenes[index].getBoundingClientRect();
    seek(index * 6000 + 5520);
    for (const scene of [scenes[index], scenes[(index + 1) % scenes.length]]) {
      expect(opacity(scene)).toBeGreaterThan(.1);
      expect(opacity(scene)).toBeLessThanOrEqual(1);
      const matrix = new DOMMatrix(getComputedStyle(scene).transform);
      expect(Math.abs(matrix.b)).toBeGreaterThan(.001);
      expect(getComputedStyle(scene).backgroundImage).toBe('none');
      expect(getComputedStyle(scene).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(getComputedStyle(scene).boxShadow).toBe('none');
      expect(getComputedStyle(scene).borderTopWidth).toBe('0px');
    }
    expect(scenes[index].getBoundingClientRect().left).toBeLessThan(rest.left - 8);
    expect(scenes[(index + 1) % scenes.length].getBoundingClientRect().left).toBeGreaterThan(rest.left + 4);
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
  seek(1500);
  expect(getComputedStyle(dots[0].firstElementChild!).clipPath).toBe('inset(0px)');
  expect(getComputedStyle(dots[2].firstElementChild!).clipPath).not.toBe('inset(0px)');
  seek(2600);
  for (const dot of dots) expect(getComputedStyle(dot.firstElementChild!).clipPath).toBe('inset(0px)');
  const paint = composition.querySelector('.plugin-creation-paint')!;
  const underline = composition.querySelector('.plugin-creation-paint-accent')!;
  const brush = composition.querySelector<SVGGElement>('.plugin-creation-brush')!;
  for (const time of [12500, 13500, 14500, 15000]) {
    seek(time);
    const path = paint as SVGPathElement;
    const progress = 1 - parseFloat(getComputedStyle(path).strokeDashoffset);
    const endpoint = path.getPointAtLength(path.getTotalLength() * progress).matrixTransform(path.getScreenCTM()!);
    const tip = new DOMPoint(0, 0).matrixTransform(brush.getScreenCTM()!);
    expect(Math.hypot(endpoint.x - tip.x, endpoint.y - tip.y)).toBeLessThan(1);
  }
  seek(12700);
  expect(parseFloat(getComputedStyle(paint).strokeDashoffset)).toBeGreaterThan(.5);
  const initialBrush = brush.getBoundingClientRect().x;
  seek(15300);
  expect(parseFloat(getComputedStyle(paint).strokeDashoffset)).toBe(0);
  expect(parseFloat(getComputedStyle(underline).strokeDashoffset)).toBe(1);
  expect(brush.getBoundingClientRect().x).toBeGreaterThan(initialBrush + 35);
  seek(17200);
  expect(parseFloat(getComputedStyle(underline).strokeDashoffset)).toBe(0);
});
it('unfolds a rounded die into connected solid-color planes, holds its resting pose and randomizes the next roll', () => {
  const random = vi.spyOn(Math, 'random').mockReturnValue(.1);
  const { composition, seek } = mount();
  const die = composition.querySelector<SVGElement>('.plugin-creation-die')!;
  const faces = () => [...die.querySelectorAll<SVGGElement>('.plugin-creation-die-face')];
  expect(faces().map(face => Number(face.dataset.face))).toEqual([3, 1, 2]);
  for (const face of faces()) expect(face.querySelectorAll('circle')).toHaveLength(Number(face.dataset.face));
  expect(die.querySelector('linearGradient, radialGradient')).toBeNull();
  const top = die.querySelector<SVGGElement>('.plugin-creation-die-top')!;
  const front = die.querySelector<SVGGElement>('.plugin-creation-die-front')!;
  const side = die.querySelector<SVGGElement>('.plugin-creation-die-side')!;
  const outline = die.querySelector<SVGPathElement>('.plugin-creation-die-outline')!;
  const project = (plane: Element, x: number, y: number) => new DOMPoint(x, y).matrixTransform(new DOMMatrix(getComputedStyle(plane).transform));
  const distance = (a: DOMPoint, b: DOMPoint) => Math.hypot(a.x - b.x, a.y - b.y);
  seek(6100);
  expect(parseFloat(getComputedStyle(die).getPropertyValue('--plugin-die-depth'))).toBe(0);
  expect(distance(project(top, 0, 0), project(top, 64, 0))).toBe(0);
  expect(distance(project(side, 0, 0), project(side, 64, 0))).toBe(0);
  expect(outline.isPointInFill(new DOMPoint(89, 59))).toBe(false);
  expect(outline.isPointInFill(new DOMPoint(96, 66))).toBe(true);
  for (const time of [6450, 6800, 7200, 7800, 8500]) {
    seek(time);
    expect(distance(project(top, 0, 0), project(front, 0, 0))).toBeLessThan(.001);
    expect(distance(project(top, 0, 64), project(front, 64, 0))).toBeLessThan(.001);
    expect(distance(project(front, 64, 0), project(side, 0, 0))).toBeLessThan(.001);
    expect(distance(project(front, 64, 64), project(side, 0, 64))).toBeLessThan(.001);
    expect(distance(project(top, 64, 64), project(side, 64, 0))).toBeLessThan(.001);
    // The silhouette must preserve the full pip footprint during the morph,
    // including positions used by other randomized faces on later cycles.
    for (const face of faces()) {
      for (const x of [17, 32, 47]) for (const y of [17, 32, 47]) {
        for (const [dx, dy] of [[-3.4, 0], [3.4, 0], [0, -3.4], [0, 3.4]]) {
          expect(outline.isPointInFill(project(face, x + dx, y + dy))).toBe(true);
        }
      }
    }
  }
  expect(parseFloat(getComputedStyle(die).getPropertyValue('--plugin-die-depth'))).toBe(1);
  for (const [x, y] of [[120, 43], [77, 66], [163, 66], [163, 118], [120, 141], [77, 118]]) {
    expect(outline.isPointInFill(new DOMPoint(x, y))).toBe(false);
    expect(outline.isPointInFill(new DOMPoint(x + (120 - x) * .2, y + (90 - y) * .2))).toBe(true);
  }
  const originalRoll = die.style.cssText;
  seek(6300);
  const moving = getComputedStyle(die).transform;
  seek(9000);
  const resting = getComputedStyle(die).transform;
  expect(moving).not.toBe(resting);
  seek(11000);
  expect(getComputedStyle(die).transform).toBe(resting);
  expect(die.style.cssText).toBe(originalRoll);
  random.mockReturnValue(.9);
  die.dispatchEvent(new AnimationEvent('animationiteration', { animationName: 'plugin-creation-die-roll' }));
  expect(die.style.cssText).not.toBe(originalRoll);
  expect(faces().map(face => Number(face.dataset.face))).toEqual([1, 4, 2]);
});
it('orders sun, clouds, rain and a gentle lightning accent before the sky clears', () => {
  const { composition, seek } = mount();
  const sun = composition.querySelector('.plugin-creation-sun')!;
  const cloud = composition.querySelector('.plugin-creation-cloud')!;
  const rain = composition.querySelector('.plugin-creation-rain')!;
  const lightning = composition.querySelector('.plugin-creation-lightning')!;
  seek(18000);
  expect([sun, cloud, rain, lightning].map(opacity)).toEqual([1, 0, 0, 0]);
  seek(19700);
  expect(opacity(cloud)).toBe(1);
  expect(opacity(rain)).toBe(0);
  seek(21000);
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
