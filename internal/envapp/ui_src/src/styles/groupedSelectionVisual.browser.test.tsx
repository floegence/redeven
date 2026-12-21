import '../index.css';
import '../ui/pages/env-containers.css';
import '../ui/pages/service-template-center.css';
import '../../../../flower_ui/src/styles/flower.css';
import { redevenShellPresets as builtInShellThemePresets } from '../../../../../desktop/src/shared/appearanceFields';
import { SegmentedControl, Tabs } from '@floegence/floe-webapp-core/ui';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { page, userEvent, commands } from 'vitest/browser';
import { GitHistoryModeSwitch } from '../ui/widgets/GitHistoryModeSwitch';
import { BrowserEditorInstallMethodSelector } from '../ui/pages/BrowserEditorInstallMethodSelector';
import { expectClearRadioSelection, expectClearSelection, selectionColors } from './selectionContrast.test-support';

const media = commands as unknown as {
  emulateMediaPreferences: (preferences: { forcedColors: 'active' | 'none'; reducedMotion: 'reduce' | 'no-preference' }) => Promise<void>;
};
let dispose: (() => void) | undefined;
function expectProductSelection(element: HTMLElement, context: string) {
  if (element.matches('.browser-editor-setup__method-option')) {
    expectClearRadioSelection(element, element.querySelector<HTMLElement>('.browser-editor-setup__method-radio')!, context);
  } else if (element.closest('.service-template-switcher')) {
    const { background, contrast, mix, rgba } = selectionColors();
    const face = background(element);
    expect.soft(contrast(mix(rgba(getComputedStyle(element).color), face), face), context + ' tab label').toBeGreaterThanOrEqual(4.5);
    expect(face, context + ' tab selection').not.toEqual(background(element.parentElement));
  } else {
    expectClearSelection(element, context);
  }
}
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
it.each(['standard', 'soft-neumorphic'])('keeps product compact selections distinct with %s', async (material) => {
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
    const [mode, setMode] = createSignal<'files' | 'git'>('files');
    const [installMethod, setInstallMethod] = createSignal<'desktop_transfer' | 'remote_download'>('desktop_transfer');
    dispose = render(() => <>
      <SegmentedControl value="list" onChange={() => {}} options={[{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }]} />
      <GitHistoryModeSwitch mode={mode()} onChange={setMode} />
      <BrowserEditorInstallMethodSelector installMethod={installMethod()} desktopTransferAvailable onChange={setInstallMethod} />
      <div class="redeven-surface-segmented"><button class="redeven-surface-segmented__item redeven-surface-segmented__item--active" aria-selected="true">Settings</button></div>
      <div class="redeven-surface-segmented"><button class="git-browser-segmented-tab redeven-surface-segmented__item redeven-surface-segmented__item--active" aria-selected="true">Workspace</button></div>
      <div><button class="git-browser-interactive redeven-surface-segmented__item redeven-surface-segmented__item--active" aria-pressed="true">Changes <span class="text-inherit">2</span></button></div>
      <div class="container-filter-switch"><button aria-pressed="true">Active containers</button></div>
      <Tabs class="service-template-switcher" activeId="host" features={{ scrollButtons: 'never' }}
        items={[{ id: 'host', label: 'Host 3' }, { id: 'local', label: 'Local 2' }]} />
      <div class="service-template-scheme-picker"><button class="service-template-scheme-picker__option" aria-checked="true">HTTPS</button></div>
      <div class="flower-reasoning-segmented"><button class="flower-reasoning-segment flower-reasoning-segment-active" aria-pressed="true">Medium</button></div>
      <div class="flower-input-request-text-targets"><button class="flower-input-request-text-target flower-input-request-text-target-active" aria-selected="true">Second question</button></div>
      <div><button class="flower-input-request-choice-custom" aria-checked="true">Custom answer</button></div>
    </>, host);
    const selected = [...host.querySelectorAll<HTMLElement>('button[aria-checked="true"], [aria-selected="true"], button[aria-pressed="true"]')];
    expect(selected).toHaveLength(12);
    for (const element of selected) expectProductSelection(element, `${preset.name}/${material}`);
    if (['classic-dark', 'classic-light', 'porcelain-light', 'porcelain-dark'].includes(preset.name)) {
      await media.emulateMediaPreferences({ forcedColors: 'active', reducedMotion: 'reduce' });
      await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)));
      for (const element of selected) expectProductSelection(element, `${preset.name}/${material}/system colors`);
      await media.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'reduce' });
      // Media emulation changes the global palette; inspect its settled colors.
      await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      for (const element of selected) expectProductSelection(element, `${preset.name}/${material}/reduced motion`);
      await media.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
      for (const element of selected) {
        await page.elementLocator(element).hover();
        expectProductSelection(element, `${preset.name}/${material}/hover`);
      }
      const files = host.querySelector<HTMLElement>('[data-browser-mode-switch] button[aria-checked="true"]')!;
      const git = host.querySelector<HTMLButtonElement>('[data-browser-mode-switch] button[aria-checked="false"]')!;
      git.focus();
      await userEvent.keyboard(' ');
      expect(git.getAttribute('aria-checked')).toBe('true');
      expectClearSelection(git, `${preset.name}/switch frame`);
      files.click();
      expectClearSelection(files, `${preset.name}/reverse frame`);
      expect(document.activeElement).toBe(git);
    }
    const desktop = host.querySelector<HTMLButtonElement>('.browser-editor-setup__method-option[aria-checked="true"]')!;
    const remote = host.querySelector<HTMLButtonElement>('.browser-editor-setup__method-option[aria-checked="false"]')!;
    const mark = (element: HTMLElement) => getComputedStyle(element.querySelector('.browser-editor-setup__method-radio')!, '::after').content;
    expect(mark(remote)).toBe('none');
    desktop.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(remote);
    expectProductSelection(remote, `${preset.name}/${material}/radio switch`);
    expect(desktop.getAttribute('aria-checked')).toBe('false');
    expect(mark(desktop)).toBe('none');
  }
});
