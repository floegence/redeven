import { For, createSignal } from 'solid-js';

const dieFaces = [
  [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9],
];
const dieOrientations = [[0, 0], [0, 90], [0, 180], [0, 270], [90, 0], [270, 0]];
function rollDie() {
  const [x, y] = dieOrientations[Math.floor(Math.random() * dieOrientations.length)];
  return {
    '--die-x': `${x}deg`, '--die-y': `${y}deg`,
    '--die-turn-x': `${(Math.random() < .5 ? -1 : 1) * 720}deg`,
    '--die-turn-y': `${(Math.random() < .5 ? -1 : 1) * 540}deg`,
  };
}

/** One CSS timeline owns the carousel and its artwork; no polling or frame loop. */
export function PluginCreationAnimation() {
  const [roll, setRoll] = createSignal(rollDie());
  return (
    <div class="plugin-creation-composition" aria-hidden="true">
      <div class="plugin-creation-scene plugin-creation-scene-dots">
        <div class="plugin-creation-dots">
          <For each={[0, 1, 2]}>{index => <span class="plugin-creation-dot" style={{ '--dot-index': index }}><i /></span>}</For>
        </div>
      </div>
      <div class="plugin-creation-scene plugin-creation-scene-dice">
        <div class="plugin-creation-die-stage">
          <div class="plugin-creation-die" style={roll()} onAnimationIteration={event => {
            if (event.animationName === 'plugin-creation-die-roll') setRoll(rollDie());
          }}>
            <For each={dieFaces}>{(pips, face) => (
              <div class="plugin-creation-die-face" data-face={face() + 1}>
                <For each={pips}>{pip => <i style={{ 'grid-area': `${Math.floor((pip - 1) / 3) + 1} / ${(pip - 1) % 3 + 1}` }} />}</For>
              </div>
            )}</For>
          </div>
        </div>
      </div>
      <div class="plugin-creation-scene plugin-creation-scene-brush">
        <svg viewBox="0 0 240 160" fill="none">
          <path class="plugin-creation-paint-underlay" d="M66 99 C80 69 96 65 103 84 S126 111 141 89 S166 66 178 79" />
          <path class="plugin-creation-paint" pathLength="1" d="M66 99 C80 69 96 65 103 84 S126 111 141 89 S166 66 178 79" />
          <path class="plugin-creation-paint-accent" pathLength="1" d="M87 121 Q122 128 156 116" />
          <g class="plugin-creation-brush">
            <g transform="rotate(34)">
              <path class="plugin-creation-brush-handle" d="M-4-15 L-5-58 Q0-69 5-58 L4-15 Z" />
              <path class="plugin-creation-brush-ferrule" d="M-4-24 H4 L5-13 H-5 Z" />
              <path class="plugin-creation-brush-tip" d="M-5-13 Q-10-4 0 0 Q8-5 5-13 Z" />
              <path class="plugin-creation-brush-shine" d="M-1-56 V-30" />
            </g>
          </g>
        </svg>
      </div>
      <div class="plugin-creation-scene plugin-creation-scene-weather">
        <svg viewBox="0 0 240 160" fill="none">
          <g class="plugin-creation-sun">
            <g class="plugin-creation-sun-rays">
              <path d="M96 31 V24 M96 96 V103 M64 63 H57 M128 63 H135 M73 40 L68 35 M119 86 L124 91 M73 86 L68 91 M119 40 L124 35" />
            </g>
            <circle cx="96" cy="63" r="22" />
            <path class="plugin-creation-sun-shine" d="M84 58 Q86 51 93 50" />
          </g>
          <g class="plugin-creation-rain">
            <path d="M103 112 L99 121 M126 113 L122 122 M149 111 L145 120" />
            <path d="M114 127 L110 136 M137 128 L133 137" />
          </g>
          <path class="plugin-creation-cloud" d="M91 105 C70 105 67 79 86 74 C87 47 124 42 137 66 C160 58 179 77 169 95 C166 102 160 105 151 105 Z" />
          <path class="plugin-creation-cloud-shine" d="M96 71 C101 57 120 56 129 70" />
          <path class="plugin-creation-lightning" d="M128 91 L113 114 H126 L119 135 L143 106 H129 L139 91 Z" />
        </svg>
      </div>
    </div>
  );
}
