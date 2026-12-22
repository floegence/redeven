import { historicalToolName } from './historicalToolName';
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount, type Accessor, type Component } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { flowerToolGlyphs } from './flowerToolGlyphs';
import { flowerToolMotion, type FlowerToolMotionRecipe } from './flowerToolMotion';

function observeRunningIcon(element: () => HTMLElement, running: Accessor<boolean>, reduced: Accessor<boolean | undefined>) {
  const [paused, setPaused] = createSignal(false);
  onMount(() => createEffect(() => {
    if (!running()) return;
    const host = element();
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = true;
    const update = () => {
      const inactive = !visible || document.hidden || preference.matches || Boolean(reduced());
      host.toggleAttribute('data-flower-motion-paused', inactive);
      setPaused(inactive);
    };
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      visible = Boolean(entries.at(-1)?.isIntersecting);
      update();
    }) : undefined;
    observer?.observe(host);
    preference.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    update();
    onCleanup(() => {
      observer?.disconnect();
      preference.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
      host.removeAttribute('data-flower-motion-paused');
    });
  }));
  return paused;
}

const AnimatedGlyph: Component<{ recipe: FlowerToolMotionRecipe; running: boolean; reducedMotion?: boolean }> = (props) => {
  let host!: HTMLSpanElement;
  const [mounted, setMounted] = createSignal(false);
  const paused = observeRunningIcon(() => host, () => props.running, () => props.reducedMotion);
  const groups: { node: SVGGElement; track: FlowerToolMotionRecipe['tracks'][number] }[] = [];
  let animations: Animation[] = [];
  const stop = () => {
    animations.forEach(animation => animation.cancel());
    animations = [];
    groups.forEach(({ node, track }) => {
      for (const property of Object.keys(track.base ?? {})) node.style.removeProperty(property.replace(/[A-Z]/g, match => `-${match.toLowerCase()}`));
    });
  };
  onMount(() => {
    const svg = host.querySelector('svg');
    if (!svg) return;
    const parts = Array.from(svg.children);
    for (const track of props.recipe.tracks) {
      const indices = track.parts === 'all' ? parts.map((_, index) => index) : track.parts;
      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.style.transformBox = track.box || 'view-box';
      group.style.transformOrigin = track.origin || '12px 12px';
      svg.insertBefore(group, parts[Math.min(...indices)]);
      for (const index of indices) {
        if (track.normalize) parts[index].setAttribute('pathLength', '1');
        group.append(parts[index]);
      }
      groups.push({ node: group, track });
    }
    setMounted(true);
  });
  createEffect(() => {
    stop();
    if (!mounted() || !props.running || paused() || props.reducedMotion) return;
    for (const { node, track } of groups) {
      Object.assign(node.style, track.base ?? {});
      const animation = node.animate(track.keyframes, {
        duration: track.duration ?? props.recipe.cycle,
        delay: track.delay ?? 0,
        iterations: Infinity,
        easing: track.easing ?? 'linear',
        fill: 'both',
      });
      void animation.finished.catch(() => undefined);
      animations.push(animation);
    }
  });
  onCleanup(stop);
  return <span ref={host} class="flower-tool-icon" aria-hidden="true">
    <Dynamic component={flowerToolGlyphs[props.recipe.icon]} size={16} strokeWidth={1.7} />
  </span>;
};

const webOperationMotion: Readonly<Record<string, FlowerToolMotionRecipe>> = {
  open_page: {icon:'book-open-text', cycle:2400, tracks:[{parts:'all', keyframes:[{opacity:0.5}, {opacity:1}, {opacity:0.5}]}]},
  find_in_page: {icon:'text-search', cycle:2400, tracks:[{parts:'all', keyframes:[{opacity:0.5}, {opacity:1}, {opacity:0.5}]}]},
};

export const FlowerToolIcon: Component<{ toolName?: string; source?: string; webOperation?: string; running: boolean; reducedMotion?: boolean }> = (props) => {
  const toolName = () => historicalToolName(props.toolName ?? '');
  const runningCommand = () => props.running && (toolName() === 'command_run' || toolName() === 'command_read_output');
  const recipe = createMemo(() => (props.webOperation ? webOperationMotion[props.webOperation] ?? flowerToolMotion.web_search : undefined) ?? flowerToolMotion[toolName()]
    ?? flowerToolMotion[props.source === 'mcp' || props.toolName?.startsWith('mcp_') ? 'mcp' : 'unknown']);
  return <Show when={runningCommand()} fallback={
    <Show when={recipe()} keyed>{value => <AnimatedGlyph recipe={value} running={props.running} reducedMotion={props.reducedMotion} />}</Show>
  }>
    <span class="flower-activity-inline-loader" aria-hidden="true" ref={host => observeRunningIcon(() => host, () => true, () => props.reducedMotion)}>
      <span class="flower-activity-inline-loader-square" />
      <span class="flower-activity-inline-loader-square" />
      <span class="flower-activity-inline-loader-square" />
      <span class="flower-activity-inline-loader-square" />
    </span>
  </Show>;
};
