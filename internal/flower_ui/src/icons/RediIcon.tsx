import { createMemo, lazy, Suspense, Show, splitProps, type JSX } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import type { RediScene } from './rediScene';
import { createRediMotion } from './rediMotion';
import './redi-icon.css';

interface RediIconProps extends Omit<JSX.SvgSVGAttributes<SVGSVGElement>, 'children'> {
  size?: number | string;
  variant?: 'navigation';
  active?: boolean;
  scene?: RediScene;
  progressMotion?: RediScene;
  portrait?: boolean;
  still?: boolean;
}

const Portrait = lazy(() => import('./RediPortrait'));
const ink = 'var(--redi-ink)';
const paper = 'var(--redi-screen)';

// Optical sizes use a horizontal baseline and integer-aligned eyes.
function Compact(props: { size: 16 | 20 | 24; scene?: RediScene; progressMotion?: RediScene; still?: boolean }) {
  const part = (name: string) => props.progressMotion ? name : undefined;
  const motion = createRediMotion(() => props.progressMotion ?? props.scene ?? 'idle', () => props.still);
  const s = props.size;
  const [x,y,w,h,r,tx,ty,eyeX,eyeY,eyeW,eyeH,ledge,pad,pw,ph] = {
    16: [1,5,14,8.5,3,5,3.25,5,7,2,3,13,2,4,3.7],
    20: [1.5,6,17,10.5,3.5,6.25,3.75,6,8.5,2,4,16,3,4.5,4.35],
    24: [2,7,20,13,4.25,7.7,4.4,7,10,3,5,19,3.5,5.2,5.1],
  }[s];
  const tip = s * .085;
  return <g ref={motion}>
    <g class="redi-cap" data-part={part('cap')}>
      {[tx,s-tx].map((cx,i) => <g class="redi-aerial" data-part={part(i ? 'tip-right' : 'tip-left')}>
        <path d={`M${cx} ${ty}l${i ? -.6 : .6} ${y-ty+1}`} stroke={ink} stroke-width={tip} />
        <circle cx={cx} cy={ty-i*.4} r={tip} />
      </g>)}
      <rect x={x} y={y} width={w} height={h} rx={r} />
      <rect x={eyeX-2} y={eyeY-1} width={s-2*eyeX+4} height={eyeH+2} rx={r*.52} fill={paper} />
      <g class="redi-glance">{[eyeX,s-eyeX-eyeW].map(cx => <rect x={cx} y={eyeY} width={eyeW} height={eyeH} rx={eyeW/2} />)}</g>
    </g>
    <path d={`M.65 ${ledge}H${s-.65}`} stroke={ink} stroke-width="1" />
    {[pad,s-pad-pw].map((cx,i) => <rect data-part={part(i ? 'paw-right' : 'paw-left')}
      x={cx} y={ledge-ph/2+.14} width={pw} height={ph} rx={ph/2} stroke={paper} stroke-width={s === 16 ? .9 : 1.1} />)}
  </g>;
}

export function RediIcon(props: RediIconProps) {
  const [local, svgProps] = splitProps(props, ['class','size','variant','active','scene','progressMotion','portrait','still']);
  const scene = () => local.scene ?? 'idle';
  const size = createMemo<16 | 20 | 24 | 480>(() => {
    const requested = Number(local.size) || (local.variant === 'navigation' ? 24 : 16);
    return local.portrait || requested >= 32 ? 480 : requested <= 16 ? 16 : requested <= 20 ? 20 : 24;
  });
  return <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
    viewBox={size() === 480 ? '16 16 480 480' : `0 0 ${size()} ${size()}`}
    width={local.size} height={local.size} {...svgProps}
    class={cn('redeven-redi-icon', local.class)} data-redi-variant={local.variant}
    data-redi-active={local.variant === 'navigation' ? Boolean(local.active) : undefined}
    data-redi-scene={scene()} data-redi-still={local.still ? '' : undefined}
    fill={ink} stroke="none" stroke-linecap="round">
    <Show keyed when={size()}>{s => s === 480
      ? <Suspense fallback={<g transform="translate(16 16) scale(20)"><Compact size={24} /></g>}>
          <Portrait scene={scene()} still={local.still} />
        </Suspense>
      : <Compact size={s} scene={scene()} progressMotion={local.progressMotion} still={local.still} />}</Show>
  </svg>;
}
