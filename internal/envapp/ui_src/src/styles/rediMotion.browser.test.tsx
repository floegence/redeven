import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { FlowerProgressIndicator } from '../../../../flower_ui/src/chat/FlowerProgressIndicator';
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
  await wait(65);
  await new Promise(resolve => requestAnimationFrame(resolve));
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

it('moves the small waiting face and gathers both paws during summary generation independently', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const summary = { operation_id: 'op', started_at: '', updated_at: '' };
  const [phase, setPhase] = createSignal<'waiting' | 'generating' | 'retrying'>('waiting');
  dispose = render(() => <>
    <FlowerProgressIndicator progress={{ kind: 'waiting_response', runID: 'main' }} label="Waiting" />
    <FlowerProgressIndicator progress={{ kind: 'compacting', runID: 'side', compaction: { ...summary, phase: phase() } }} label="Summary" />
    <RediIcon scene="think" size={16} />
  </>, host);
  const [main, side, inline] = host.querySelectorAll('svg');
  const head = main.querySelector('.redi-cap')!;
  const waiting = head.getAnimations()[0];
  expect(waiting).toBeDefined();
  waiting.pause();
  waiting.currentTime = 600;
  expect(Math.abs(new DOMMatrix(getComputedStyle(head).transform).b)).toBeGreaterThan(.06);
  expect(side.querySelector('[data-redi-motion]')?.getAttribute('data-redi-motion')).toBe('wait');
  setPhase('generating');
  expect(side.dataset.rediScene).toBe('compact');
  expect(head.getAnimations()[0]).toBe(waiting);
  const paws = [...side.querySelectorAll('[data-part^="paw-"]')];
  expect(paws).toHaveLength(2);
  for (const animation of side.getAnimations({ subtree: true })) {
    animation.pause();
    animation.currentTime = 1050;
  }
  const offsets = paws.map(el => new DOMMatrix(getComputedStyle(el).transform).e);
  expect(offsets[0]).toBeGreaterThan(1);
  expect(offsets[1]).toBeLessThan(-1);
  setPhase('retrying');
  expect(side.querySelector('[data-redi-motion]')?.getAttribute('data-redi-motion')).toBe('retry');
  expect(inline.querySelector('.redi-cap')!.getAnimations()).toHaveLength(0);
});

it('preserves the small tool gesture through bursts and hands off from the visible frame', async () => {
  const [kind, setKind] = createSignal('tool_execution');
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <FlowerProgressIndicator progress={{ runID: 'one', kind: kind() }} label={kind()} />, host);
  const icon = host.querySelector('svg')!;
  const right = icon.querySelector('[data-part="paw-right"]')!;
  expect(right).toBeTruthy();
  const tap = right.getAnimations()[0];
  for (const next of ['waiting_response', 'streaming', 'preparing']) {
    setKind(next);
    expect(host.querySelector('[role=status]')!.textContent).toContain(next);
    await wait(next === 'streaming' ? 160 : 30);
    setKind('tool_execution');
    expect(right.getAnimations()[0]).toBe(tap);
  }
  tap.pause();
  tap.currentTime = 180;
  const raised = right.getBoundingClientRect().y;
  setKind('awaiting_confirmation');
  expect(icon.dataset.rediScene).toBe('confirm');
  expect(Math.abs(right.getBoundingClientRect().y - raised)).toBeLessThan(.1);
  await wait(320);
  expect(right.getBoundingClientRect().y - raised).toBeGreaterThan(.6);
  expect(icon.querySelector('[data-redi-blend]')).toBeNull();
  setKind('tool_execution');
  setKind('waiting_response');
  await expect.poll(() => icon.querySelector('[data-redi-motion]')?.getAttribute('data-redi-motion')).toBe('wait');
});

it('gives every working phase a distinct gesture within the 16 px viewport', () => {
  const scenes = ['working','wait','think','write','tool','search','compact','sync','send','retry','confirm','finish'] as const;
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <>{scenes.map(scene =>
    <FlowerProgressIndicator progress={{ runID: scene, kind: 'streaming' }} scene={scene} label={scene} />
  )}</>, host);
  const gestures = new Set<string>();
  for (const svg of host.querySelectorAll('svg')) {
    const bounds = svg.getBoundingClientRect();
    expect([bounds.width, bounds.height]).toEqual([16, 16]);
    const animations = svg.getAnimations({ subtree: true }) as CSSAnimation[];
    gestures.add(animations.map(a => a.animationName).join(','));
    expect(animations.length).toBeGreaterThan(1);
    for (const animation of animations) animation.pause();
    const edges = svg.querySelectorAll('circle, [data-part^="paw-"]');
    for (const time of [0, 180, 420, 695, 940, 1240, 1780, 2320, 3250]) {
      for (const animation of animations) animation.currentTime = time;
      for (const edge of edges) {
        const rect = edge.getBoundingClientRect();
        expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
        expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
        expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
        expect(rect.right).toBeLessThanOrEqual(bounds.right);
      }
    }
  }
  expect(gestures.size).toBe(scenes.length);
});
