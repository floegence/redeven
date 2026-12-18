import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { RediIcon } from '../../../../flower_ui/src/icons/RediIcon';
import type { RediScene } from '../../../../flower_ui/src/icons/rediScene';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let dispose: () => void;

afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-floe-hot-interaction');
});

async function mount(initial: RediScene) {
  const [scene, setScene] = createSignal(initial);
  const [still, setStill] = createSignal(false);
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <>
    <RediIcon size={32} scene={scene()} still={still()} />
    <RediIcon size={16} scene={scene()} still={still()} />
  </>, host);
  const icon = host.querySelector('svg')!;
  const part = (name: string) => icon.querySelector<SVGGraphicsElement>('[data-part="' + name + '"]')!;
  await expect.poll(() => Boolean(part('head'))).toBe(true);
  const head = part('head');
  const body = () => icon.querySelector<SVGGElement>('[data-redi-motion]')!.dataset.rediMotion;
  const position = () => new DOMPoint(256,288).matrixTransform((head.firstElementChild as SVGGElement).getScreenCTM()!);
  return { icon, host, head, part, body, position, setScene, setStill };
}

it('keeps the tool loop through short interruptions, with an immediate gaze and live status', async () => {
  const { icon, head, part, body, setScene } = await mount('tool');
  const animation = head.getAnimations()[0];
  const gaze = part('dots').parentElement!;
  const eyes = gaze.getAttribute('transform');
  for (const scene of ['wait','think','finish','write','working'] as const) {
    setScene(scene);
    expect(icon.dataset.rediScene).toBe(scene);
    expect(body()).toBe('tool');
    await wait(45);
    if (scene === 'wait') expect(gaze.getAttribute('transform')).not.toBe(eyes);
    setScene('tool');
    expect(head.getAnimations()[0]).toBe(animation);
  }
  await wait(125);
  expect(body()).toBe('tool');
  expect(head.getAnimations()[0]).toBe(animation);
  setScene('search');
  await expect.poll(body).toBe('search');
  expect(part('head')).toBe(head);
});

it('retargets from the visible head and paws even halfway through a side peek', async () => {
  const { head, part, position, body, setScene } = await mount('retry');
  const left = part('left');
  const movement = head.getAnimations()[0];
  movement.pause();
  movement.currentTime = 400;
  const start = position();
  setScene('tool');
  expect(Math.abs(position().x - start.x)).toBeLessThan(.1);
  await wait(85);
  const mid = position();
  expect(mid.x).toBeGreaterThan(start.x + .25);
  expect(mid.x).toBeLessThan(16);
  const paw = left.getBoundingClientRect().x;
  setScene('wait');
  setScene('approval');
  expect(body()).toBe('approval');
  expect(Math.abs(position().x - mid.x)).toBeLessThan(.1);
  expect(Math.abs(left.getBoundingClientRect().x - paw)).toBeLessThan(.1);
  await wait(340);
  expect(body()).toBe('approval');
  expect(part('head')).toBe(head);
  expect(part('left')).toBe(left);
  expect(Math.abs(position().x - 16)).toBeLessThan(1);
});

it('keeps one set of joints across every scene and settles without queued work', async () => {
  const { icon, host, part, body, setScene, setStill } = await mount('idle');
  const parts = ['head','gaze','a','b','left','right','panel'];
  const nodes = parts.map(part);
  for (const scene of ['hello','peek','listen','send','working','ask','think','confirm','write','retry',
    'wait','approval','search','failed','compact','stop','sync','done','finish','tool','idle'] as const) {
    setScene(scene);
    expect(icon.dataset.rediScene).toBe(scene);
    if (scene === 'tool') await wait(140);
    expect(body()).toBe(scene);
    parts.forEach((name,i) => expect(part(name)).toBe(nodes[i]));
    expect(icon.getBoundingClientRect().width).toBe(32);
    await wait(20);
  }
  await wait(320);
  expect(host.getAnimations({ subtree: true })).toHaveLength(0);
  setScene('tool');
  setScene('search');
  setStill(true);
  expect(body()).toBe('search');
  expect(host.getAnimations({ subtree: true })).toHaveLength(0);
  setScene('done');
  expect(part('smile').getAttribute('opacity')).toBe('1');
  setScene('idle');
  expect(part('smile').getAttribute('opacity')).toBe('0');
});

it('freezes an in-flight gesture during resize and resumes toward only the latest scene', async () => {
  const { head, body, setScene } = await mount('listen');
  setScene('tool');
  await wait(65);
  document.documentElement.setAttribute('data-floe-hot-interaction', 'resize');
  await wait(25);
  const transform = () => head.firstElementChild!.getAttribute('transform');
  const paused = transform();
  setScene('write');
  setScene('done');
  await wait(135);
  expect(transform()).toBe(paused);
  document.documentElement.removeAttribute('data-floe-hot-interaction');
  await expect.poll(body).toBe('done');
  await expect.poll(transform).not.toBe(paused);
});
