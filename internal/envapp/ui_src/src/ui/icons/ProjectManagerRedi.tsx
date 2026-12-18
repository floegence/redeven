import { createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { createFlowerMotionState } from '../../../../../flower_ui/src/flowerMotionPreference';
import RediPortrait from '../../../../../flower_ui/src/icons/RediPortrait';
import type { RediScene } from '../../../../../flower_ui/src/icons/rediScene';
import '../../../../../flower_ui/src/icons/redi-icon.css';
import './project-manager-redi.css';

const preview = [
  ['hello', 1550], ['listen', 1800], ['think', 2400], ['tool', 1950], ['ask', 1250], ['write', 2100], ['done', 1600], ['idle', 5800],
] as const;

export function ProjectManagerRedi(props: { scene?: RediScene; greeting?: boolean; preview?: boolean }) {
  const motion = createFlowerMotionState();
  const [step, setStep] = createSignal(0);
  const [greeting, setGreeting] = createSignal(!!props.greeting);
  const live = () => props.scene ?? 'idle';
  const scene = () => {
    if (props.preview) return motion() === 'still' ? 'idle' : preview[step()][0];
    if (live() !== 'idle') return live();
    return greeting() && motion() !== 'still' ? 'hello' : 'idle';
  };
  createEffect(() => {
    if (motion() === 'still' || live() !== 'idle') setGreeting(false);
    if (motion() !== 'moving' || (!props.preview && !greeting())) return;
    const timer = window.setTimeout(() => {
      if (props.preview) setStep(index => (index + 1) % preview.length);
      else setGreeting(false);
    }, props.preview ? preview[step()][1] : 1500);
    onCleanup(() => window.clearTimeout(timer));
  });
  let icon!: SVGSVGElement;
  onMount(() => {
    const control = icon.closest('button, label');
    if (!control || props.preview) return;
    const greet = () => {
      if (live() === 'idle' && motion() === 'moving') setGreeting(true);
    };
    control.addEventListener('pointerenter', greet);
    control.addEventListener('focusin', greet);
    onCleanup(() => {
      control.removeEventListener('pointerenter', greet);
      control.removeEventListener('focusin', greet);
    });
  });
  return <svg ref={icon} xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="16 16 480 480" width="100%" height="100%"
    class="redeven-redi-icon pr-manager-redi" data-redi-variant="manager" data-redi-scene={scene()} data-redi-still={motion() === 'still' ? '' : undefined}
    fill="var(--redi-ink)" stroke="none" stroke-linecap="round">
    <RediPortrait scene={scene()} motionState={motion} outfit={
      <g>
        <path d="M111 414Q113 337 178 315V282H334V315Q399 337 401 414Q402 443 372 443H140Q110 443 111 414Z" />
        <path fill="var(--redi-screen)" d="M179 319H333L270 443H242Z" />
        <path fill="var(--redi-screen)" opacity=".33" d="M179 319 159 370 189 374 177 398 242 443ZM333 319 353 370 323 374 335 398 270 443Z" />
        <g data-part="tie" fill="var(--redi-signal)">
          <path d="M220 332H292L269 379H243ZM242 385H270L283 421 256 444 229 421Z" />
        </g>
      </g>
    } />
  </svg>;
}
