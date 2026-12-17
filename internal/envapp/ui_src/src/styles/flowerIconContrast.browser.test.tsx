import '../index.css';
import '../ui/flower-feature.css';

import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, expect, it } from 'vitest';
import { RediIcon } from '../../../../flower_ui/src/icons/RediIcon';
import { RediNavigationIcon, RediWorkbenchIcon } from '../../../../flower_ui/src/icons/RediSoftAuraIcon';
import { FlowerProgressIndicator } from '../../../../flower_ui/src/chat/FlowerProgressIndicator';

let dispose: (() => void) | undefined;
const media = commands as unknown as {
  emulateMediaPreferences: (preferences: { reducedMotion?: 'reduce' | 'no-preference'; colorScheme?: 'light' | 'dark' | null }) => Promise<void>;
};

afterEach(async () => {
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference', colorScheme: null });
  dispose?.();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.classList.remove('light', 'dark');
});

function mount() {
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <div class="bg-background p-6 text-foreground">
    {['var(--background)', '#ffffff', '#f6f4f1', '#f2f4f7'].map(background => <div
      data-icon-surface
      style={{ background, padding: '20px', display: 'flex', gap: '24px', 'align-items': 'center', color: 'var(--primary)' }}
    >
      <RediNavigationIcon />
      <RediIcon class="h-5 w-5" />
      <RediWorkbenchIcon class="h-[18px] w-[18px]" />
      <FlowerProgressIndicator progress={{ kind: 'waiting_response', runID: 'icon-contrast' }} label="Waiting for model response" />
    </div>)}
  </div>, host);
  return host;
}

function applyTheme(preset: typeof builtInShellThemePresets[number]) {
  const root = document.documentElement;
  root.removeAttribute('style');
  root.classList.toggle('dark', preset.mode === 'dark');
  root.classList.toggle('light', preset.mode === 'light');
  root.dataset.floeShellTheme = preset.name;
  for (const [name, value] of Object.entries(preset.semanticTokens ?? {})) {
    if (value) root.style.setProperty(name, value);
  }
}

it.each(builtInShellThemePresets)('keeps the compact silhouette readable in $name', async preset => {
  applyTheme(preset);
  const host = mount();
  for (const icon of host.querySelectorAll('.redeven-redi-icon')) {
    const eyes = icon.querySelector('.redi-glance')!;
    const ink = getComputedStyle(eyes).fill;
    expect(ink).toBe(preset.mode === 'dark' ? 'rgb(240, 238, 234)' : 'rgb(41, 44, 51)');
    expect(ink).not.toBe(getComputedStyle(icon.querySelectorAll('rect')[1]).fill);
    expect(icon.querySelectorAll('circle')).toHaveLength(2);
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.getBoundingClientRect().width).toBeGreaterThan(0);
  }
});

it('acknowledges pointer and keyboard entry once without interrupting status or disabled icons', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <>
    <button>Before</button>
    <button role="menuitem"><RediWorkbenchIcon class="size-4" />Ask Redi</button>
    <button disabled><RediIcon size={16} />Disabled</button>
    <button aria-disabled="true"><RediIcon size={20} />Unavailable</button>
    <button><RediIcon size={20} still />Still</button>
    <button><RediIcon size={16} scene="working" />Working</button>
  </>, host);
  const [before, ask, disabled, unavailable, still, working] = host.querySelectorAll('button');
  const motion = (target: HTMLElement) => target.querySelector('svg')!.getAnimations({ subtree: true });
  await userEvent.hover(before);
  before.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(ask);
  const first = motion(ask);
  expect(first).toHaveLength(4);
  expect(first.every(a => a.effect?.getTiming().iterations === 1)).toBe(true);
  await Promise.all(first.map(a => a.finished));
  expect(motion(ask)).toHaveLength(0);
  before.focus();
  for (const button of [disabled, unavailable, still]) {
    await userEvent.hover(button);
    expect(motion(button)).toHaveLength(0);
  }
  const running = motion(working)[0];
  await userEvent.hover(working);
  expect(motion(working)).toEqual([running]);
  await userEvent.hover(ask);
  expect(motion(ask)).toHaveLength(4);
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  await expect.poll(() => host.getAnimations({ subtree: true }).length).toBe(0);
});

it('renders every scene in the SVG namespace and leaves every pose visible without motion', async () => {
  await page.viewport(940, 560);
  const scenes = ["hello","peek","listen","send","sync","working","think","search","tool","write","wait","compact","retry","confirm","finish","ask","approval","done","failed","stop","idle"] as const;
  const host = document.createElement('div');
  document.body.append(host);
  host.style.cssText = 'display:grid;grid-template-columns:repeat(7, 90px);width:630px;background:var(--background)';
  dispose = render(() => <>{scenes.map(scene => <RediIcon size={90} scene={scene} />)}</>, host);
  await expect.poll(() => host.querySelectorAll('[data-part="head"]').length).toBe(scenes.length);
  for (const icon of host.querySelectorAll('.redeven-redi-icon')) {
    const head = icon.querySelector('[data-part="head"]')!;
    expect(head).toBeInstanceOf(SVGGElement);
    expect(head.getBoundingClientRect().width).toBeGreaterThan(45);
    const moving = icon.getAnimations({ subtree: true });
    expect(moving.length > 0).toBe(icon.getAttribute('data-redi-scene') !== 'idle');
  }
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  await expect.poll(() => host.getAnimations({ subtree: true }).length).toBe(0);
  for (const mode of ['light', 'dark']) {
    document.documentElement.classList.toggle('dark', mode === 'dark');
    await page.screenshot({ element: host });
  }
});

it.each(['light','dark'] as const)('matches system appearance in the standalone %s mark', async mode => {
  await media.emulateMediaPreferences({ colorScheme: mode });
  const frame = document.createElement('iframe');
  frame.src = import.meta.env.BASE_URL + 'redi.svg';
  document.body.append(frame);
  await expect.poll(() => frame.contentDocument?.querySelector('svg')).toBeTruthy();
  const svg = frame.contentDocument!.querySelector('svg')!;
  expect(frame.contentWindow!.getComputedStyle(svg).fill).toBe(mode === 'dark' ? 'rgb(240, 238, 234)' : 'rgb(41, 44, 51)');
});
