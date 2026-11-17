import { For, createSignal, createUniqueId } from 'solid-js';

const diePips = [
  [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9],
];
// Each triple is a physically adjacent top / left / right face of the same die.
const diePoses = [[3, 1, 2], [3, 2, 6], [3, 6, 5], [3, 5, 1], [6, 3, 2], [1, 4, 2]];
const diePlanes = ['top', 'front', 'side'];
function rollDie() {
  return {
    faces: diePoses[Math.floor(Math.random() * diePoses.length)],
    spin: `${Math.random() < .5 ? -360 : 360}deg`,
    tilt: `${Math.random() * 6 - 3}deg`,
  };
}

function CreationDie() {
  const id = createUniqueId();
  const [roll, setRoll] = createSignal(rollDie());
  return (
    <svg viewBox="0 0 240 180" fill="none">
      <g class="plugin-creation-die" style={{ '--die-spin': roll().spin, '--die-tilt': roll().tilt }} onAnimationIteration={event => {
        if (event.animationName === 'plugin-creation-die-roll') setRoll(rollDie());
      }}>
        <defs>
          <clipPath id={`${id}-outline`}>
            <path class="plugin-creation-die-outline" />
          </clipPath>
        </defs>
        {/* Round the shared silhouette, not each face: the unfolding planes
            remain connected without gaps at their inner edges. */}
        <g clip-path={`url(#${id}-outline)`}>
          <For each={diePlanes}>{(plane, face) => (
            <g class={`plugin-creation-die-face plugin-creation-die-${plane}`} data-face={roll().faces[face()]}>
              <path d="M0 0 H64 V64 H0 Z" />
              <For each={diePips[roll().faces[face()] - 1]}>{pip => (
                <circle cx={17 + ((pip - 1) % 3) * 15} cy={17 + Math.floor((pip - 1) / 3) * 15} r="3.4" />
              )}</For>
            </g>
          )}</For>
        </g>
      </g>
    </svg>
  );
}

const brushStroke = 'M59 114 C76 110 109 73 119 65 C136 51 148 58 140 73 C130 92 87 111 86 96 C85 82 128 88 161 103';
function CreationBrush() {
  const id = createUniqueId();
  return (
    <svg viewBox="0 0 240 180" fill="none">
      <defs>
        <linearGradient id={`${id}-ink`} x1="60" y1="110" x2="161" y2="70" gradientUnits="userSpaceOnUse">
          <stop class="plugin-brush-ink-start" /><stop offset="1" class="plugin-brush-ink-end" />
        </linearGradient>
        <linearGradient id={`${id}-handle`} x1="-4" y1="0" x2="4" y2="0" gradientUnits="userSpaceOnUse">
          <stop class="plugin-brush-handle-shade" /><stop offset=".45" class="plugin-brush-handle-light" /><stop offset="1" class="plugin-brush-handle-shade" />
        </linearGradient>
        <linearGradient id={`${id}-metal`} x1="-5" y1="0" x2="5" y2="0" gradientUnits="userSpaceOnUse">
          <stop class="plugin-brush-metal-shade" /><stop offset=".35" class="plugin-brush-metal-light" /><stop offset=".65" class="plugin-brush-metal-light" /><stop offset="1" class="plugin-brush-metal-shade" />
        </linearGradient>
        <linearGradient id={`${id}-bristles`} x1="0" y1="-17" x2="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop class="plugin-brush-bristle-root" /><stop offset=".7" class="plugin-brush-ink-start" /><stop offset="1" class="plugin-brush-ink-end" />
        </linearGradient>
      </defs>
      <path class="plugin-creation-paint" pathLength="1" d={brushStroke} stroke={`url(#${id}-ink)`} />
      <path class="plugin-creation-paint-accent" pathLength="1" d="M85 130 Q122 122 161 127" stroke={`url(#${id}-ink)`} />
      <g class="plugin-creation-brush" style={{ 'offset-path': `path('${brushStroke}')` }}>
        <g class="plugin-creation-brush-wrist">
          <path d="M-3.2-28 L-2.3-71 Q0-78 2.3-71 L3.2-28 Z" fill={`url(#${id}-handle)`} />
          <path class="plugin-creation-brush-hairline" d="M-.7-69 L-1-34" />
          <path d="M-3.2-30 H3.2 L4.1-16 Q0-14-4.1-16 Z" fill={`url(#${id}-metal)`} />
          <path class="plugin-creation-brush-band" d="M-3.4-27 H3.4 M-3.8-19 H3.8" />
          <path d="M-4.1-16 Q-6-8-2-4 Q0-2 0 0 Q7-6 4.1-16 Z" fill={`url(#${id}-bristles)`} />
          <path class="plugin-creation-brush-fibers" d="M-2.5-14 Q-3-8 0-4 M0-14 Q2-9 1-5 M2.5-14 Q4-10 2-7" />
        </g>
      </g>
    </svg>
  );
}

function CreationWeather() {
  const id = createUniqueId();
  return (
    <svg viewBox="0 0 240 180" fill="none">
      <defs>
        <linearGradient id={`${id}-sun`} x1="81" y1="48" x2="111" y2="79" gradientUnits="userSpaceOnUse">
          <stop class="plugin-weather-sun-light" /><stop offset="1" class="plugin-weather-sun-shade" />
        </linearGradient>
        <linearGradient id={`${id}-cloud`} x1="108" y1="63" x2="137" y2="112" gradientUnits="userSpaceOnUse">
          <stop class="plugin-weather-cloud-light" /><stop offset="1" class="plugin-weather-cloud-shade" />
        </linearGradient>
      </defs>
      <g class="plugin-creation-sun">
        <g class="plugin-creation-sun-rays">
          <path d="M96 33 V27 M96 93 V99 M66 63 H60 M126 63 H132 M75 42 L71 38 M117 84 L121 88 M75 84 L71 88 M117 42 L121 38" />
        </g>
        <circle cx="96" cy="63" r="21" fill={`url(#${id}-sun)`} />
        <path class="plugin-creation-sun-shine" d="M84 60 Q86 52 94 51" />
      </g>
      <g class="plugin-creation-rain">
        <path d="M104 116 L100 124 M126 116 L122 124 M148 116 L144 124" />
        <path d="M115 132 L111 140 M137 132 L133 140" />
      </g>
      <g class="plugin-creation-cloud">
        <path d="M91 110 C71 110 68 84 87 79 C88 52 123 48 137 71 C160 63 178 81 169 100 C166 107 160 110 151 110 Z" fill={`url(#${id}-cloud)`} />
        <path class="plugin-creation-cloud-shine" d="M96 76 C102 62 121 62 129 75" />
      </g>
      <path class="plugin-creation-lightning" d="M128 100 L117 118 H127 L122 134 L139 113 H129 L136 100 Z" />
    </svg>
  );
}

/** A shared CSS clock keeps the carousel and illustrations in phase. */
export function PluginCreationAnimation() {
  return (
    <div class="plugin-creation-composition" aria-hidden="true">
      <div class="plugin-creation-scene plugin-creation-scene-dots">
        <div class="plugin-creation-dots">
          <For each={[0, 1, 2]}>{index => <span class="plugin-creation-dot" style={{ '--dot-index': index }}><i /></span>}</For>
        </div>
      </div>
      <div class="plugin-creation-scene plugin-creation-scene-dice"><CreationDie /></div>
      <div class="plugin-creation-scene plugin-creation-scene-brush"><CreationBrush /></div>
      <div class="plugin-creation-scene plugin-creation-scene-weather"><CreationWeather /></div>
    </div>
  );
}
