import { createMemo, createRenderEffect, createSignal, onCleanup, untrack, type Accessor, type JSX } from 'solid-js';
import { createFlowerMotionState } from '../flowerMotionPreference';
import { createRediBodyScene, createRediMotion } from './rediMotion';
import type { RediScene } from './rediScene';

// Rounded joins are part of the silhouette. The pivots sit at the shell, so
// the antennae can follow the head without ever changing their length.
const antennae = [
  [
    'M177.51 192A5 5 0 0 0 182.48 186.45L182.317 185.055L182.139 183.672L181.946 182.301L181.737 180.944L181.513 179.598L181.274 178.265A5.5 5.5 0 0 0 177.323 173.965A29 29 0 1 1 208.511 162.977A5.5 5.5 0 0 0 207.612 167.439L208.32 170.676L208.949 173.951L209.502 177.262L209.978 180.611L210.378 183.995L210.701 187.415A5 5 0 0 0 215.684 192v14H177.51Z',
    'M295.778 192A5 5 0 0 0 300.766 187.346L301.075 183.298L301.435 179.284L301.848 175.306L302.314 171.364L302.832 167.457L303.404 163.585A5.5 5.5 0 0 0 301.959 158.957A29 29 0 1 1 334.081 165.799A5.5 5.5 0 0 0 330.74 170.09L330.364 172.781L330.016 175.496L329.695 178.236L329.402 181.001L329.136 183.791L328.898 186.605A5 5 0 0 0 333.883 192v14H295.778Z',
  ],
  [
    'M176.992 192A5 5 0 0 0 181.99 187.146L182.077 183.94L182.152 180.72L182.213 177.487L182.262 174.241L182.299 170.981L182.322 167.707A5.5 5.5 0 0 0 179.879 163.107A29 29 0 1 1 212.664 162.734A5.5 5.5 0 0 0 210.325 167.211L210.304 170.516L210.27 173.809L210.224 177.09L210.165 180.359L210.094 183.616L210.01 186.861A5 5 0 0 0 215.008 192v14H176.992Z',
    'M297.047 192A5 5 0 0 0 301.986 187.779L302.617 184.063L303.334 180.385L304.137 176.744L305.026 173.142L306.001 169.578L307.062 166.054A5.5 5.5 0 0 0 306.469 161.467A29 29 0 1 1 336.821 174.41A5.5 5.5 0 0 0 332.625 178.327L332.284 179.582L331.956 180.845L331.64 182.116L331.337 183.396L331.047 184.684L330.77 185.98A5 5 0 0 0 335.665 192v14H297.047Z',
  ],
  [
    'M175.759 192A5 5 0 0 0 180.736 187.47L181.113 183.881L181.562 180.318L182.083 176.78L182.677 173.268L183.343 169.783L184.082 166.324A5.5 5.5 0 0 0 183.066 161.749A29 29 0 1 1 214.459 171.739A5.5 5.5 0 0 0 210.667 175.933L210.339 177.651L210.031 179.38L209.744 181.12L209.478 182.87L209.233 184.631L209.009 186.403A5 5 0 0 0 213.974 192v14H175.759Z',
    'M296.767 192A5 5 0 0 0 301.724 187.651L302.32 183.457L303.001 179.291L303.767 175.154L304.619 171.047L305.557 166.969L306.58 162.922A5.5 5.5 0 0 0 305.685 158.245A29 29 0 1 1 336.79 168.934A5.5 5.5 0 0 0 332.926 172.921L332.406 175.104L331.914 177.299L331.451 179.507L331.016 181.726L330.61 183.958L330.232 186.202A5 5 0 0 0 335.168 192v14H296.767Z',
  ],
  [
    'M176.749 192A5 5 0 0 0 181.738 187.332L181.942 184.461L182.171 181.605L182.425 178.765L182.705 175.94L183.009 173.132L183.339 170.338A5.5 5.5 0 0 0 181.725 165.735A29 29 0 1 1 214.068 171.37A5.5 5.5 0 0 0 210.893 175.741L210.693 177.532L210.504 179.332L210.326 181.141L210.159 182.96L210.003 184.787L209.858 186.624A5 5 0 0 0 214.844 192v14H176.749Z',
    'M297.762 192A5 5 0 0 0 302.745 186.586L302.548 184.409L302.322 182.241L302.065 180.083L301.778 177.936L301.461 175.798L301.114 173.67A5.5 5.5 0 0 0 297.495 169.398A29 29 0 1 1 329.22 160.635A5.5 5.5 0 0 0 328.034 165.211L328.697 168.85L329.284 172.509L329.795 176.186L330.231 179.883L330.591 183.597L330.877 187.33A5 5 0 0 0 335.866 192v14H297.762Z',
  ],
  [
    'M177.267 192A5 5 0 0 0 182.169 186.015L181.892 184.67L181.603 183.324L181.301 181.978L180.986 180.631L180.659 179.283L180.319 177.935A5.5 5.5 0 0 0 176.428 173.994A29 29 0 1 1 207.443 163.071A5.5 5.5 0 0 0 206.587 167.771L207.471 171.098L208.292 174.429L209.048 177.763L209.74 181.1L210.367 184.44L210.929 187.782A5 5 0 0 0 215.867 192v14H177.267Z',
    'M293.96 192A5 5 0 0 0 298.931 187.543L299.534 182.695L300.281 177.876L301.172 173.087L302.206 168.328L303.383 163.602L304.703 158.91A5.5 5.5 0 0 0 303.986 154.258A29 29 0 1 1 334.664 166.224A5.5 5.5 0 0 0 330.618 170.141L329.928 172.803L329.292 175.477L328.712 178.163L328.187 180.862L327.718 183.573L327.303 186.298A5 5 0 0 0 332.253 192v14H293.96Z',
  ],
] as const;

const paper = 'var(--redi-screen)';
const ink = 'var(--redi-ink)';
const accent = 'var(--redi-signal)';

const coordinates = /[\d.]+/g;
const tips = antennae.map(pair => pair.map(path => path.match(coordinates)!.map(Number)));

// Each paw follows the same four cubic curves, even when cupping the chin.
const chinPaw = [-46,-28, -45,-57,-10,-58,-1,-34, 3.667,-21.333,13,-13,27,-9,
  67,3,53,59,10,53, -28.667,47.667,-47.333,20.667,-46,-28];
function paw(w: number, h: number) {
  const points: number[] = [];
  const xy = (angle: number, k: number) => [w/2*(Math.cos(angle)-k*Math.sin(angle)), h/2*(Math.sin(angle)+k*Math.cos(angle))];
  let angle = -Math.PI * .8;
  points.push(...xy(angle, 0));
  for (let i = 0; i < 4; i++) {
    points.push(...xy(angle, .552285));
    angle += Math.PI/2;
    points.push(...xy(angle, -.552285), ...xy(angle, 0));
  }
  return points;
}
const paws = [paw(71,61), chinPaw, paw(70,59), paw(66,74), paw(73,64)];
const mitten = [-39,-8, -42,-49,16,-53,19,-17, 36,-30,53,-8,36,12,
  19,38,-10,46,-30,22, -37,13,-39,3,-39,-8];

// Head center, inclination, gaze and eye height in the 512 unit master.
const centers = {
  idle: [256,313,-7,7,-5,53], peek: [256,313,-7,7,-5,53], send: [256,313,-7,7,-5,53],
  working: [256,307,-7,7,-6,53], write: [256,294,-2,3,-3,47], ask: [242,302,-11,7,-4,56],
  done: [256,297,-5,7,-5,53], stop: [256,324,-2,0,-4,13], hello: [220,290,-10,15,-5,61],
  listen: [252,265,15,1,6,54], wait: [252,265,6,6,3,52], think: [252,265,12,-10,-6,61],
  failed: [252,265,-5,6,-1,49], search: [268,272,20,14,-2,61], retry: [232,272,10,18,-5,61],
  tool: [256,222,-5,0,10,54], compact: [256,222,4,0,6,54], sync: [256,222,2,0,1,54],
  approval: [256,217,0,3,-2,54], confirm: [256,217,4,3,-2,54], finish: [256,222,0,0,3,49],
} satisfies Record<RediScene, number[]>;

function poseIndex(scene: RediScene) {
  if (scene === 'listen' || scene === 'wait' || scene === 'think' || scene === 'failed') return 1;
  if (scene === 'search' || scene === 'retry') return 2;
  if (['sync','tool','compact','approval','confirm','finish'].includes(scene)) return 3;
  return scene === 'hello' ? 4 : 0;
}

function standingPose(scene: RediScene) {
  switch (scene) {
    case 'hello': return {head:[220,254,-11,.98], left:[131,386,-10], right:[421,278,12]};
    case 'listen': return {head:[257,252,9,1.04], left:[144,319,-8], right:[361,356,10], palm:chinPaw};
    case 'think': return {head:[248,246,11,1.03], left:[131,395,-12], right:[321,341,29]};
    case 'wait': return {head:[259,257,5,1.04], left:[163,368,-16], right:[348,378,16]};
    case 'search': return {head:[253,244,11,1], left:[129,383,-16], right:[410,309,19]};
    case 'ask': return {head:[233,254,-12,1], left:[142,384,-10], right:[398,304,24]};
    case 'send': return {head:[228,251,-9,1], left:[143,391,-8], right:[383,276,34]};
    case 'done': return {head:[255,242,-4,1.02], left:[100,315,-37], right:[412,310,34]};
    case 'failed': case 'stop': return {head:[247,272,-6,1], left:[149,396,-18], right:[361,400,21]};
    case 'write': return {head:[248,235,-6,.98], left:[122,379,-5], right:[311,350,12], board:true};
    case 'approval': case 'confirm': case 'tool': case 'compact': case 'finish': case 'sync':
      return {head:[256,centers[scene][1]+12,centers[scene][2],.98], left:[122,379,-10], right:[390,379,10], board:true};
    default: return {head:[256,257,-4,1.06], left:[129,387,-14], right:[381,385,15]};
  }
}

function poseFor(scene: RediScene, standing: boolean) {
  const pose = poseIndex(scene);
  const chin = pose === 1, edge = pose === 2, panel = pose === 3, wave = pose === 4;
  const [x,y,angle] = centers[scene];
  const hand = (side: number) => {
    if (chin) {
      const r = angle * Math.PI/180;
      return [x + side*108*Math.cos(r) - 70*Math.sin(r), y + side*108*Math.sin(r) + 70*Math.cos(r), angle];
    }
    if (edge) return [105, side < 0 ? 254 : 370, -8];
    if (panel) return [256+side*125,344,side*9];
    if (wave) return side < 0 ? [135,365,0] : [351,365,-8];
    if (scene === 'ask' && side > 0) return [388,326,-30];
    return [side < 0 ? 148 : 352,360,side < 0 ? -5 : 6];
  };
  const compact = scene === 'compact';
  const stance = standing ? standingPose(scene) : undefined;
  return {
    head: [...(stance?.head ?? [x - (edge ? 24 : 0), y, angle, panel ? .875 : wave ? .95 : 1]), [64,73,64,60,65][pose], [34,37,32,31,35][pose]],
    a: tips[pose][0], b: tips[pose][1],
    left: stance?.left ?? hand(-1), right: stance?.right ?? hand(1), paw: stance ? stance.palm ?? mitten : paws[pose],
    props: [+(!standing && (pose === 0 || wave)), +(!standing && edge), +(stance?.board ?? panel), +wave, +chin],
    gesture: [+(scene === 'write'), +(scene === 'done'), +(wave || scene === 'ask' || scene === 'send' || scene === 'search' || scene === 'done')],
    rows: [compact ? 149 : scene === 'sync' ? 92 : 83, compact ? 112 : scene === 'sync' ? 128 : 145, +compact],
    marks: [+(scene === 'approval'), +(scene === 'confirm'), +(scene === 'ask'), +(scene === 'failed'), +(scene === 'send'), +(scene === 'done')],
  };
}

function ramp(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t*t*(3 - 2*t);
}

// Always start at the last painted coordinates. Each channel has at most one
// destination and stops requesting frames as soon as it settles.
function tween<T>(target: Accessor<T>, mode: Accessor<'still' | 'paused' | 'moving'>, duration: number, blend: (from: T, to: T, ms: number) => T) {
  const [current, setCurrent] = createSignal<T>(untrack(target));
  createRenderEffect(() => {
    const to = target();
    const from = untrack(current);
    if (mode() === 'paused') return;
    if (mode() === 'still' || from === to || typeof requestAnimationFrame === 'undefined') {
      setCurrent(() => to);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const ms = now - start;
      if (ms >= duration) setCurrent(() => to);
      else {
        setCurrent(() => blend(from, to, ms));
        id = requestAnimationFrame(tick);
      }
    };
    let id = requestAnimationFrame(tick);
    onCleanup(() => cancelAnimationFrame(id));
  });
  return current;
}

function mix(from: number[], to: number[], t: number) {
  if (from === to || t === 1) return to;
  return from.map((v,i) => v + (to[i]-v)*t);
}

function tipPath(side: number, points: number[]) {
  let i = 0;
  return antennae[0][side].replace(coordinates, () => String(Math.round(points[i++]*1000)/1000));
}

export default function RediPortrait(props: { scene: RediScene; still?: boolean; outfit?: JSX.Element; motionState?: ReturnType<typeof createFlowerMotionState> }) {
  const preference = props.motionState ?? createFlowerMotionState();
  const standing = !!props.outfit;
  const mode = () => props.still ? 'still' : preference();
  const body = createRediBodyScene(() => props.scene, mode, () => 100);
  const gaze = createMemo(() => {
    const scene = props.scene;
    const [,,,dx,dy,h] = centers[scene];
    const pose = poseIndex(scene);
    const gap = [99,100,98,102,92][pose];
    const w = scene === 'stop' ? 42 : [37,36,37,36,35][pose];
    return [dx,dy,h,w,gap];
  });
  const motion = createRediMotion(body, () => mode() === 'still');
  const eyes = tween(gaze, mode, 110, (a,b,ms) => mix(a,b,ramp(ms/110)));
  const pose = tween(createMemo(() => poseFor(body(), standing)), mode, 250, (from,to,ms) => {
    const hands = ramp(ms/220);
    const tips = ramp(ms/250);
    return {
      head: mix(from.head,to.head,ramp(ms/200)),
      a: mix(from.a,to.a,tips), b: mix(from.b,to.b,tips),
      left: mix(from.left,to.left,hands), right: mix(from.right,to.right,hands), paw: mix(from.paw,to.paw,hands),
      props: mix(from.props,to.props,hands), gesture: mix(from.gesture,to.gesture,hands),
      rows: mix(from.rows,to.rows,hands), marks: mix(from.marks,to.marks,ramp(ms/210)),
    };
  });
  const leftTip = createMemo(() => pose().a);
  const rightTip = createMemo(() => pose().b);
  const head = () => pose().head;
  const ledge = () => pose().props[0];
  const edge = () => pose().props[1];
  const board = () => pose().props[2];
  const wave = () => pose().props[3];
  const chin = () => pose().props[4];
  const pen = () => pose().gesture[0];
  const lock = () => pose().marks[0];
  const confirm = () => pose().marks[1];
  const ask = () => pose().marks[2];
  const failed = () => pose().marks[3];
  const send = () => pose().marks[4];
  const done = () => pose().marks[5];
  const base = () => 364 + 60*(1-ledge()) + 7*wave();
  const side = () => 35 + 70*edge();
  const rows = () => pose().rows;
  const close = () => ramp(2*done());
  const arc = () => ramp(2*done()-1);
  const width = () => eyes()[3]*(1-close()) + 44*close();
  const height = () => eyes()[2]*(1-close()) + 16*close();
  const smile = () => [-1,1].map(sign => {
    const half = 14 + 8*arc();
    return `M${256+sign*eyes()[4]/2-half} ${288+9*arc()}q${half} ${-37*arc()} ${2*half} 0`;
  }).join('');
  const outline = createMemo(() => `M${pose().paw.slice(0,2).join(' ')}C${pose().paw.slice(2).join(' ')}Z`);
  const star = 'M-5-33Q0-48 5-33C9-14 14-9 33-5Q48 0 33 5C14 9 9 14 5 33Q0 48-5 33C-9 14-14 9-33 5Q-48 0-33-5C-14-9-9-14-5-33Z';
  return <g ref={motion}>
    {standing && <g transform={`translate(256 320) scale(${1-.25*board()}) translate(-256 -320)`}>{props.outfit}</g>}
    <svg x={side()} y="0" width={512-side()} height={base()} overflow="hidden">
      <g transform={`translate(${-side()} 0)`}>
        <g data-part="head">
          <g transform={`translate(${head()[0]} ${head()[1]}) rotate(${head()[2]}) scale(${head()[3]}) translate(-256 -288)`}>
            <path data-part="a" d={tipPath(0, leftTip())} /><path data-part="b" d={tipPath(1, rightTip())} />
            <rect x="96" y="192" width="320" height="192" rx={head()[4]} />
            <rect x="140" y="235" width="232" height="106" rx={head()[5]} fill={paper} />
            <g data-part="gaze"><g data-part="blink">
              <g transform={`translate(${eyes()[0]} ${eyes()[1]})`}>
                <g data-part="dots" opacity={done() < .5 ? 1 : 0}>
                  {[-1,1].map(sign => <rect x={256+(sign*eyes()[4]-width())/2} y={288-height()/2} width={width()} height={height()} rx={width()/2} />)}
                </g>
                <path data-part="smile" opacity={done() < .5 ? 0 : 1} d={smile()} fill="none" stroke={ink} stroke-width={16+4*arc()} />
              </g>
            </g></g>
          </g>
        </g>
      </g>
    </svg>
    <path opacity={ledge()} d={`M${170-106*ledge()-17*wave()} ${base()}H${342+106*ledge()+14*wave()}`} stroke={ink} stroke-width="16" />
    <path opacity={edge()} d={`M${side()} ${230-edge()*134}V${320+edge()*107}`} stroke={ink} stroke-width="16" />
    <g data-part="panel">
      <g opacity={ramp(board())*(1-ramp(ledge()*1.7))} transform={`translate(256 ${(standing ? 376 : 352)+56*(1-board())}) scale(${.78+.22*board()} ${.36+.64*board()}) translate(-256 -352)`}>
        <rect x="124" y="289" width="264" height="126" rx="30" stroke={paper} stroke-width="13" />
        <g fill={paper}>
          <g opacity={lock()}>
            <path d="M235 350V339A21 21 0 0 1 277 339V350" fill="none" stroke={paper} stroke-width="11" />
            <rect x="220" y="342" width="72" height="46" rx="12" />
            <rect x="250" y="355" width="12" height="21" rx="6" fill={ink} />
          </g>
          <g opacity={confirm()}>{[218,256,294].map((x,i) => <circle data-part={`dot${i+1}`} cx={x} cy="352" r="11" />)}</g>
          <g opacity={1-lock()-confirm()}>
            <rect data-part="row1" x="179" y={321-8*rows()[2]} width={rows()[0]} height={17-4*rows()[2]} rx="3" />
            <rect data-part="row2" x="179" y={356-12*rows()[2]} width={rows()[1]} height={17-4*rows()[2]} rx="3" />
            <g opacity={rows()[2]}><rect data-part="row3" x="179" y="375" width="86" height="13" rx="3" /></g>
          </g>
        </g>
      </g>
      <g data-part="chin" stroke={paper} stroke-width={12+chin()}>
        {(['left','right'] as const).map(hand => {
          const p = () => pose()[hand];
          const right = hand === 'right';
          const palm = <path transform={`translate(${p()[0]} ${p()[1]}) rotate(${p()[2]}) scale(${right ? -1 : 1} 1)`} d={outline()} />;
          const sleeve = () => `M${right ? 351 : 161} 385Q${p()[0]} 388 ${p()[0]} ${p()[1]}`;
          return <g data-part={hand} opacity={!standing && right ? 1-wave() : 1}>
            {standing ? <g data-part={right ? 'wave' : undefined}>
              <g opacity={pose().gesture[right ? 2 : 1]} fill="none">
                <path d={sleeve()} stroke-width="66" />
                <path d={sleeve()} stroke={ink} stroke-width="42" />
              </g>
              {palm}
              {right && <g opacity={pen()} transform={`translate(${p()[0]} ${p()[1]}) scale(${pen()})`}>
                <path d="M-48 15 42-65Q54-75 66-62Q77-50 64-38L-27 40-57 45Z" fill={accent} stroke-width="10" stroke-linejoin="round" />
                <path d="M-22-22Q-6-35 10-19Q22-5 8 5L-10 16" stroke-width="9" />
              </g>}
            </g> : palm}
          </g>;
        })}
      </g>
    </g>
    <g data-accent="hello" opacity={wave()} transform={`translate(0 ${(1-wave())*54})`}>
      {!standing && <path data-part="wave" stroke={paper} stroke-width="12" stroke-linejoin="round" d="M323 388C292 388 292 342 323 342Q383 342 388 308Q389 300 385 282C380 260 402 250 412 270L415 275L419 248C422 225 449 222 461 235C483 261 451 388 323 388Z" />}
      <path data-part="flair" d="M394 223l-14-21M425 205l1-23" stroke-width="12" stroke={accent} />
    </g>
    <g data-accent="failed" opacity={failed()}><g data-part="flair"><path d="M415 76V111" stroke={accent} stroke-width="18" /><circle cx="415" cy="141" r="9" fill={accent} /></g></g>
    <g data-accent="ask" opacity={ask()}><g data-part="flair"><path d="M392 112C392 85 439 82 439 108C439 125 414 124 414 140" stroke={accent} stroke-width="15" fill="none" /><circle cx="414" cy="164" r="8.5" fill={accent} /></g></g>
    <g data-accent="done" opacity={done()} fill={accent} transform={standing ? 'translate(0 -32)' : undefined}>
      <g data-part="flair"><path transform="translate(409 132)" d={star} /></g>
      <g data-part="shine"><path transform="translate(111 189) scale(.57)" d={star} /></g>
    </g>
    <g data-accent="send" opacity={send()}><path data-part="flair" fill={accent} d="M367 109L460 67Q468 64 466 73L449 165Q447 174 440 168L409 140L445 92L397 131L367 120Q358 115 367 109Z" /></g>
  </g>;
}
