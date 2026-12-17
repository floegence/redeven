import '../../index.css';
import '../flower-feature.css';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { FlowerThinkingDisclosure } from '../../../../../flower_ui/src/FlowerThinkingDisclosure';

let dispose: (() => void) | undefined;
const media = commands as unknown as {
  emulateMediaPreferences: (preferences: { reducedMotion?: 'reduce' | 'no-preference'; forcedColors?: 'active' | 'none' }) => Promise<void>;
};

afterEach(async () => {
  dispose?.();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.classList.remove('dark', 'light');
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' });
});

function mount() {
  const root = document.createElement('div');
  document.body.append(root);
  const [live, setLive] = createSignal(true);
  const [confirmed, setConfirmed] = createSignal(true);
  dispose = render(() => <FlowerThinkingDisclosure contentID="redi-test" content={() => 'Inspecting the request.'}
      live={live} liveConfirmed={confirmed}
    label={() => live() && confirmed() ? 'Thinking...' : 'Thought process'}
    expandLabel={() => 'Expand thinking'} collapseLabel={() => 'Collapse thinking'}
    contentBody={() => <p>Inspecting the request.</p>} />, root);
  const flower = root.querySelector<HTMLElement>('.redi-thinking-symbol')!;
  return { flower, animations: () => flower.getAnimations({ subtree: true }), setLive, setConfirmed };
}

it.each(builtInShellThemePresets)('stops motion immediately on settlement or loss of confirmation in $name', async preset => {
  document.documentElement.classList.toggle('dark', preset.mode === 'dark');
  document.documentElement.dataset.floeShellTheme = preset.name;
  const { flower, animations, setLive, setConfirmed } = mount();
  expect(flower.getAttribute('data-redi-scene')).toBe('think');
  expect(animations()).toHaveLength(1);
  const eyes = flower.querySelector('.redi-glance')!;
  expect(eyes.querySelectorAll('rect')).toHaveLength(2);
  expect(getComputedStyle(eyes).animationDuration).toBe('3.8s');
  setConfirmed(false);
  expect(animations()).toHaveLength(0);
  setConfirmed(true);
  expect(animations()).toHaveLength(1);
  setLive(false);
  expect(animations()).toHaveLength(0);
});

it('remains legible with motion disabled and system colors', async () => {
  await media.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
  const { flower, animations } = mount();
  expect(animations()).toHaveLength(0);
  expect(getComputedStyle(flower.querySelector('.redi-glance')!).fill)
    .not.toBe(getComputedStyle(flower.querySelectorAll('rect')[1]).fill);
});
