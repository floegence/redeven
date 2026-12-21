import '../index.css';
import welcomeStyles from '../../../../../desktop/src/welcome/index.css?raw';
import { redevenShellPresets as builtInShellThemePresets } from '../../../../../desktop/src/shared/appearanceFields';
import { SegmentedControl } from '@floegence/floe-webapp-core/ui';
import { render } from 'solid-js/web';
import { afterAll, afterEach, expect, it } from 'vitest';
import { page, commands } from 'vitest/browser';
import { expectClearSelection, selectionColors } from './selectionContrast.test-support';

// Both renderers consume the same published Floe CSS. Add Welcome's real
// product rules without asking this browser fixture to load Desktop-only fonts.
const welcomeSheet = document.createElement('style');
welcomeSheet.textContent = welcomeStyles.replace(/^@(?:import|source)[^;]+;\s*/gm, '');
document.head.append(welcomeSheet);
afterAll(() => welcomeSheet.remove());

const media = commands as unknown as {
  emulateMediaPreferences: (preferences: { forcedColors: 'active' | 'none'; reducedMotion: 'reduce' | 'no-preference' }) => Promise<void>;
};
// Destinations signal selection through an underline. Filters use their
// existing border. In forced colors both use a solid Highlight face.
function expectWelcomeSelection(element: HTMLElement, context: string) {
  if (matchMedia('(forced-colors: active)').matches || element.closest('.floe-segmented-control, .floe-theme-picker__modes')) {
    return expectClearSelection(element, context);
  }
  const { background, contrast, rgba, mix } = selectionColors();
  const face = background(element);
  const style = getComputedStyle(element);
  const tab = element.matches('.redeven-console-tab');
  const mark = tab ? getComputedStyle(element, '::after') : style;
  if (tab) expect(mark.content).not.toBe('none');
  expect(parseFloat(tab ? mark.height : mark.borderTopWidth)).toBeGreaterThan(0);
  const ink = rgba(tab ? mark.backgroundColor : mark.borderTopColor);
  expect.soft(contrast(mix(ink, face), background(element.parentElement)), context + ' indicator').toBeGreaterThanOrEqual(3);
  expect.soft(contrast(mix(rgba(style.color), face), face), context + ' ' + element.textContent + ' text').toBeGreaterThanOrEqual(4.5);
}
let dispose: (() => void) | undefined;
afterEach(async () => {
  await media.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
  dispose?.();
  document.body.replaceChildren();
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.removeAttribute('style');
  delete document.documentElement.dataset.floeThemeFeatures;
  delete document.documentElement.dataset.floeShellTheme;
  delete document.documentElement.dataset.floeSurfaceStyle;
});
it.each(['standard', 'soft-neumorphic'])('keeps Welcome and settings selections distinct with %s', async (material) => {
  for (const preset of builtInShellThemePresets) {
    dispose?.();
    document.body.replaceChildren();
    document.documentElement.classList.toggle('dark', preset.mode === 'dark');
    document.documentElement.classList.toggle('light', preset.mode === 'light');
    document.documentElement.dataset.floeShellTheme = preset.name;
    document.documentElement.dataset.floeThemeFeatures = (preset.features ?? []).join(' ');
    document.documentElement.removeAttribute('style');
    for (const [token, color] of Object.entries(preset.semanticTokens ?? {})) {
      if (color) document.documentElement.style.setProperty(token, color);
    }
    document.documentElement.dataset.floeSurfaceStyle = material;
    const host = document.createElement('main');
    host.style.cssText = 'background:var(--card);padding:20px;display:grid;gap:12px';
    document.body.append(host);
    dispose = render(() => <>
      <div class="ssh-settings-form"><SegmentedControl value="local" onChange={() => {}} options={[{ value: 'local', label: 'Only this device' }, { value: 'network', label: 'Network devices' }]} /></div>
      <div><button class="redeven-console-tab" data-active="true">Environments</button></div>
      <div><button class="redeven-provider-pill" data-active="true">All</button></div>
      <div><button class="redeven-runtime-chip" data-active="true">Selected host</button></div>
      <div class="floe-theme-picker__modes"><button aria-checked="true">Light</button></div>
    </>, host);
    const selected = [...host.querySelectorAll<HTMLElement>('button[aria-checked="true"], button[data-active="true"]')];
    expect(selected).toHaveLength(5);
    for (const element of selected) expectWelcomeSelection(element, `${preset.name}/${material}`);
    if (['classic-light', 'classic-dark', 'porcelain-light', 'porcelain-dark'].includes(preset.name)) {
      await media.emulateMediaPreferences({ forcedColors: 'active', reducedMotion: 'reduce' });
      await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)));
      for (const element of selected) expectWelcomeSelection(element, `${preset.name}/${material}/system colors`);
      await media.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'reduce' });
      // Media emulation changes the global palette; inspect its settled colors.
      await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      for (const element of selected) expectWelcomeSelection(element, `${preset.name}/${material}/reduced motion`);
      await media.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
      for (const element of selected) {
        await page.elementLocator(element).hover();
        expectWelcomeSelection(element, `${preset.name}/${material}/hover`);
      }
    }
  }
});
