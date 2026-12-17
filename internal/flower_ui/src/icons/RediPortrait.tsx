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

function Paw(props: { x: number; y: number; angle: number; side: 'left' | 'right'; w?: number; h?: number }) {
  const w = props.w ?? 71;
  const h = props.h ?? 61;
  return <g data-part={props.side}><g transform={`translate(${props.x} ${props.y}) rotate(${props.angle})`}>
    <rect x={-w/2} y={-h/2} width={w} height={h} rx={Math.min(w,h)/2} stroke={paper} stroke-width="12" />
  </g></g>;
}

function Terminal(props: { scene: RediScene }) {
  const compact = props.scene === 'compact';
  return <g data-part="panel">
    <rect x="124" y="289" width="264" height="126" rx="30" stroke={paper} stroke-width="13" />
    <g fill={paper}>
      {props.scene === 'approval' ? <>
        <path d="M235 350V339A21 21 0 0 1 277 339V350" fill="none" stroke={paper} stroke-width="11" />
        <rect x="220" y="342" width="72" height="46" rx="12" />
        <rect x="250" y="355" width="12" height="21" rx="6" fill={ink} />
      </> : props.scene === 'confirm' ? [218,256,294].map((x,i) => <circle data-part={`dot${i+1}`} cx={x} cy="352" r="11" />) : <>
        <rect data-part="row1" x="179" y={compact ? 313 : 321} width={compact ? 149 : props.scene === 'sync' ? 92 : 83} height={compact ? 13 : 17} rx="3" />
        <rect data-part="row2" x="179" y={compact ? 344 : 356} width={compact ? 112 : props.scene === 'sync' ? 128 : 145} height={compact ? 13 : 17} rx="3" />
        {compact && <rect data-part="row3" x="179" y="375" width="86" height="13" rx="3" />}
      </>}
    </g>
    <Paw x={131} y={344} w={66} h={74} side="left" angle={-9} />
    <Paw x={381} y={344} w={66} h={74} side="right" angle={9} />
  </g>;
}

export default function RediPortrait(props: { scene: RediScene }) {
  const scene = props.scene;
  const chin = scene === 'listen' || scene === 'wait' || scene === 'think' || scene === 'failed';
  const edge = scene === 'search' || scene === 'retry';
  const wave = scene === 'hello';
  const panel = ['sync','tool','compact','approval','confirm','finish'].includes(scene);
  const pose = chin ? 1 : edge ? 2 : panel ? 3 : wave ? 4 : 0;
  const [left, right] = antennae[pose];
  // Head center, inclination, gaze and eye height in the 512 unit master.
  const [x,y,angle,dx,dy,h] = {
    idle: [256,313,-7,7,-5,53], peek: [256,313,-7,7,-5,53], send: [256,313,-7,7,-5,53],
    working: [256,307,-7,7,-6,53], write: [256,294,-2,3,-3,47], ask: [242,302,-11,7,-4,56],
    done: [256,297,-5,7,-5,53], stop: [256,324,-2,0,-4,13], hello: [220,290,-10,15,-5,61],
    listen: [252,265,15,1,6,54], wait: [252,265,6,6,3,52], think: [252,265,12,-10,-6,61],
    failed: [252,265,-5,6,-1,49], search: [268,272,20,14,-2,61], retry: [232,272,10,18,-5,61],
    tool: [256,222,-5,0,10,54], compact: [256,222,4,0,6,54], sync: [256,222,2,0,1,54],
    approval: [256,217,0,3,-2,54], confirm: [256,217,4,3,-2,54], finish: [256,222,0,0,3,49],
  }[scene];
  const gap = [99,100,98,102,92][pose];
  const w = scene === 'stop' ? 42 : [37,36,37,36,35][pose];
  const head = <g data-part="head">
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${panel ? .875 : wave ? .95 : 1}) translate(-256 -288)`}>
      <path data-part="a" d={left} /><path data-part="b" d={right} />
      <rect x="96" y="192" width="320" height="192" rx={[64,73,64,60,65][pose]} />
      <rect x="140" y="235" width="232" height="106" rx={[34,37,32,31,35][pose]} fill={paper} />
      <g data-part="gaze"><g data-part="blink">
        <g data-part="dots" opacity={scene === 'done' ? 0 : 1}>
          {[-1,1].map(side => <rect x={256+dx+(side*gap-w)/2} y={288+dy-h/2} width={w} height={h} rx={w/2} />)}
        </g>
        {scene === 'done' && <path data-part="smile" d="M191 292q22 -37 44 0M290 292q22 -37 44 0" fill="none" stroke={ink} stroke-width="20" />}
      </g></g>
    </g>
  </g>;
  if (panel) return <>{head}<Terminal scene={scene} /></>;
  if (chin) return <>{head}<g data-part="chin"><g transform={`rotate(${angle} 252 265)`} stroke={paper} stroke-width="13">
    <path d="M98 307C99 278 134 277 143 301Q150 320 171 326C211 338 197 394 154 388Q96 380 98 307Z" />
    <path d="M406 307C405 278 370 277 361 301Q354 320 333 326C293 338 307 394 350 388Q408 380 406 307Z" />
  </g></g>{scene === 'failed' && <g data-part="flair"><path d="M415 76V111" stroke={accent} stroke-width="18" /><circle cx="415" cy="141" r="9" fill={accent} /></g>}</>;
  if (edge) return <g transform="translate(-24 0)">
    <svg x="129" y="0" width="383" height="512" viewBox="129 0 383 512" overflow="hidden">{head}</svg>
    <path d="M129 96V427" stroke={ink} stroke-width="16" />
    <Paw x={129} y={254} side="left" w={70} h={59} angle={-8} /><Paw x={129} y={370} side="right" w={70} h={59} angle={-8} />
  </g>;
  const star = 'M-5-33Q0-48 5-33C9-14 14-9 33-5Q48 0 33 5C14 9 9 14 5 33Q0 48-5 33C-9 14-14 9-33 5Q-48 0-33-5C-14-9-9-14-5-33Z';
  const ledge = wave ? 371 : 364;
  return <>
    <svg x="0" y="0" width="512" height={ledge} viewBox={`0 0 512 ${ledge}`} overflow="hidden">{head}</svg>
    <path d={wave ? 'M47 371H462' : 'M64 364H448'} stroke={ink} stroke-width="16" />
    {wave ? <>
      <Paw x={135} y={365} w={73} h={64} angle={0} side="left" />
      <path data-part="wave" stroke={paper} stroke-width="12" stroke-linejoin="round" d="M323 388C292 388 292 342 323 342Q383 342 388 308Q389 300 385 282C380 260 402 250 412 270L415 275L419 248C422 225 449 222 461 235C483 261 451 388 323 388Z" />
      <path data-part="flair" d="M394 223l-14-21M425 205l1-23" stroke-width="12" stroke={accent} />
    </> : <>
      <Paw x={148} y={360} side="left" angle={-5} />
      <Paw x={scene === 'ask' ? 388 : 352} y={scene === 'ask' ? 326 : 360} side="right" angle={scene === 'ask' ? -30 : 6} />
    </>}
    {scene === 'ask' && <g data-part="flair"><path d="M392 112C392 85 439 82 439 108C439 125 414 124 414 140" stroke={accent} stroke-width="15" fill="none" /><circle cx="414" cy="164" r="8.5" fill={accent} /></g>}
    {scene === 'done' && <g fill={accent}>
      <g data-part="flair"><path transform="translate(409 132)" d={star} /></g>
      <g data-part="shine"><path transform="translate(111 189) scale(.57)" d={star} /></g>
    </g>}
    {scene === 'send' && <path data-part="flair" fill={accent} d="M367 109L460 67Q468 64 466 73L449 165Q447 174 440 168L409 140L445 92L397 131L367 120Q358 115 367 109Z" />}
  </>;
}
