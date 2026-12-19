import { expectSingleLineButtonLabels } from '../../test/buttonLayoutAssertions';
import '../../index.css';
import { expectSingleInputFocus } from '../../styles/inputFocus.test-support';

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { watchSolidOwnership } from '../../test/solidOwnership';
import { TERMINAL_THEME_DEFINITIONS } from '@floegence/floeterm-terminal-web';

beforeEach(watchSolidOwnership);

import { TerminalSettingsDialog } from './TerminalSettingsDialog';

const layoutState = vi.hoisted(() => ({ mobile: false }));
vi.mock('../services/localApi', async original => ({ ...await original<object>(), fetchLocalApiJSON: async () => ({ supported: true, can_manage: true, defaults: { max_lines: 1000, max_bytes: 1048576 } }) }));

const mediaCommands = commands as unknown as Readonly<{
  emulateMediaPreferences: (preferences: Readonly<{
    forcedColors?: null | 'active' | 'none';
    reducedMotion?: null | 'reduce' | 'no-preference';
  }>) => Promise<void>;
}>;

vi.mock('@floegence/floe-webapp-core', async () => {
  const actual = await vi.importActual<typeof import('@floegence/floe-webapp-core')>('@floegence/floe-webapp-core');
  return {
    ...actual,
    useLayout: () => ({
      isMobile: () => layoutState.mobile,
    }),
  };
});

type MountedDialog = Readonly<{
  dispose: () => void;
  selectedTheme: () => string;
  selectedFont: () => string;
  changes: string[];
}>;

async function mountDialog(initialTheme = 'system', expandPreviews = true, embedded = false): Promise<MountedDialog> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const [selectedTheme, setSelectedTheme] = createSignal(initialTheme);
  const [selectedFont, setSelectedFont] = createSignal('iosevka');
  const changes: string[] = [];
  const dispose = render(() => (
    <TerminalSettingsDialog
      open
      embedded={embedded}
      userTheme={selectedTheme()}
      fontSize={12}
      fontFamilyId={selectedFont()}
      mobileInputMode="floe"
      systemAppearance="dark"
      workIndicatorEnabled
      minFontSize={10}
      maxFontSize={20}
      onOpenChange={() => undefined}
      onThemeChange={(value) => {
        changes.push(value);
        setSelectedTheme(value);
        return true;
      }}
      onFontSizeChange={() => undefined}
      onFontFamilyChange={setSelectedFont}
      onMobileInputModeChange={() => undefined}
      onWorkIndicatorEnabledChange={() => undefined}
    />
  ), host);
  await expect.poll(() => document.querySelectorAll('[data-terminal-preview]').length).toBe(2);
  if (expandPreviews) for (const details of document.querySelectorAll<HTMLDetailsElement>('[data-terminal-preview]')) details.open = true;
  return { dispose, selectedTheme, selectedFont, changes };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  // Geometry must be measured after Floe's entry scale and height motion settle.
  const dialog = document.querySelector<HTMLElement>('[data-floe-dialog-panel]')!;
  await expect.poll(() => dialog.dataset.floatingPresence).toBe('open');
  await expect.poll(() => dialog.getAnimations().every(animation => animation.playState !== 'running')).toBe(true);
}

function themeRadios(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
}

function themeCards(): HTMLElement[] {
  return themeRadios()
    .map((radio) => radio.nextElementSibling)
    .filter((card): card is HTMLElement => card instanceof HTMLElement);
}

function assertNoCardTextOverflow(cards: readonly HTMLElement[]): void {
  for (const card of cards) {
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  }
}

describe('TerminalSettingsDialog browser theme gallery', () => {
  let cleanup: (() => void) | undefined;

  afterEach(async () => {
    cleanup?.();
    cleanup = undefined;
    document.body.replaceChildren();
    document.body.style.zoom = '';
    layoutState.mobile = false;
    await mediaCommands.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
    await page.viewport(1280, 720);
  });

  it.each([1100, 390])('embeds terminal preferences without a second padded scroll surface at %ipx', async width => {
    await page.viewport(width, 900);
    const mounted = await mountDialog('system', false, true); cleanup = mounted.dispose;
    await expect.poll(() => document.querySelectorAll('[data-terminal-history-settings] input').length).toBe(2);
    const body = document.querySelector<HTMLElement>('.terminal-settings-body')!;
    expect(getComputedStyle(body).paddingLeft).toBe('0px');
    expect(getComputedStyle(body).paddingRight).toBe('0px');
    expect(getComputedStyle(body).overflowY).toBe('visible');
    const size = page.getByRole('spinbutton', { name: 'Font size', exact: true });
    await expect.element(size).toBeVisible();
    expect(body.querySelectorAll('.terminal-toggle-row')).toHaveLength(2);
    const history = body.querySelector('[data-terminal-history-settings]')!;
    expect(history.querySelectorAll('.floe-setting-row')).toHaveLength(3);
    const defaults = page.getByRole('button', { name: 'Save for new sessions', exact: true });
    await expect.element(defaults).toBeEnabled();
    expect(defaults.element().closest('.floe-setting-row')?.textContent).toContain('Current limits: 1000 rows · 1 MiB');
    expect(history.querySelector('.terminal-history-effective')).toBeNull();
    const adjacentSection = body.querySelector('.floe-settings-section + .floe-settings-section');
    expect(adjacentSection).not.toBeNull();
    expect(getComputedStyle(adjacentSection!).marginTop).toBe('0px');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
    await page.screenshot();
  });

  it('keeps mobile input labels single-line and guidance outside controls at 320px', async () => {
    await page.viewport(320, 800); layoutState.mobile = true;
    const mounted = await mountDialog('system', false); cleanup = mounted.dispose;
    await settle();
    const panel = document.querySelector<HTMLElement>('[data-floe-dialog-panel]')!;
    expectSingleLineButtonLabels(panel);
    const cards = [...panel.querySelectorAll('.terminal-input-choice')];
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(card.querySelector('button p')).toBeNull();
      expect(card.querySelector('p')?.textContent).not.toBe('');
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
    }
  });

  it('shows current choices before the optional theme and font galleries', async () => {
    await page.viewport(1280, 900);
    const mounted = await mountDialog('system', false); cleanup = mounted.dispose;
    await settle();
    const galleries = [...document.querySelectorAll<HTMLDetailsElement>('[data-terminal-preview]')];
    expect(galleries).toHaveLength(2);
    expect(galleries.every(details => !details.open)).toBe(true);
    expect(galleries.map(details => details.dataset.terminalPreview)).toEqual(['theme', 'font']);
    for (const details of galleries) {
      const row = details.nextElementSibling!;
      expect(row.classList.contains('floe-setting-row')).toBe(true);
      expect(getComputedStyle(row).borderTopWidth).toBe('1px');
      const label = details.querySelector<HTMLElement>('.terminal-settings-choice-label');
      const value = details.querySelector<HTMLElement>('.terminal-settings-choice-value');
      expect(label).not.toBeNull();
      expect(value).not.toBeNull();
      expect(value!.getBoundingClientRect().left).toBeGreaterThan(label!.getBoundingClientRect().right);
    }
    const theme = galleries[0].querySelector('summary')!;
    await userEvent.click(theme);
    expect(galleries[0].open).toBe(true);
    await page.screenshot();
    await userEvent.click(theme);
    expect(galleries[0].open).toBe(false);
    const font = galleries[1].querySelector('summary')!;
    font.focus();
    await userEvent.keyboard('{Enter}');
    expect(galleries[1].open).toBe(true);
    expect(galleries[0].open).toBe(false);
    await userEvent.keyboard('{Enter}');
    expect(galleries[1].open).toBe(false);
    await page.screenshot();
  });

  it('previews and selects all four packaged fonts with the actual loaded family on mobile', async () => {
    layoutState.mobile = true;
    await page.viewport(360, 780);
    const mounted = await mountDialog();
    cleanup = mounted.dispose;
    await expect.poll(() => document.querySelector('[data-terminal-font-group="bundled"]')?.getAttribute('aria-busy')).toBe('false');
    const choices = [
      ['JetBrains Mono', 'jetbrains'], ['Iosevka', 'iosevka'],
      ['Source Code Pro', 'source-code-pro'], ['IBM Plex Mono', 'ibm-plex-mono'],
    ];
    for (const [label, id] of choices) {
      const button = page.getByRole('button', { name: new RegExp(`^${label}`) });
      await button.click();
      expect(mounted.selectedFont()).toBe(id);
      const sample = button.element().querySelector<HTMLElement>('[aria-hidden="true"]')!;
      const preview = document.querySelector<HTMLElement>('pre[aria-label]')!;
      expect(getComputedStyle(sample).fontFamily).toBe(getComputedStyle(preview).fontFamily);
      expect(getComputedStyle(preview).fontFamily).toContain(`Redeven Terminal ${id}`);
      expect((await document.fonts.load(`14px "Redeven Terminal ${id}"`, 'M')).length).toBeGreaterThan(0);
      expect(button.element().scrollWidth).toBeLessThanOrEqual(button.element().clientWidth + 1);
    }
  });

  it('uses one focus border for terminal settings inputs', async () => {
    const mounted = await mountDialog(); cleanup = mounted.dispose;
    await settle();
    const inputs = document.querySelectorAll<HTMLInputElement>('input:not([type="radio"]):not([type="checkbox"])');
    expect(inputs.length).toBeGreaterThan(0);
    inputs.forEach(expectSingleInputFocus);
  });

  it('renders a keyboard-operable desktop theme gallery with one scroll region', async () => {
    await page.viewport(1280, 900);
    const mounted = await mountDialog();
    cleanup = mounted.dispose;
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const radios = themeRadios();
    expect(dialog).toBeTruthy();
    expect(radios).toHaveLength(TERMINAL_THEME_DEFINITIONS.length + 2);
    expect(new Set(radios.map((radio) => radio.value)).size).toBe(22);
    expect(radios[0]?.value).toBe('system');
    await expect.poll(() => document.activeElement).toBe(document.querySelector('[data-terminal-preview="theme"] > summary'));

    const firstDark = radios.find((radio) => radio.value === 'dark')!;
    const secondDark = radios.find((radio) => radio.value === 'solarizedDark')!;
    firstDark.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(secondDark);
    expect(secondDark.checked).toBe(true);
    expect(mounted.selectedTheme()).toBe('solarizedDark');
    expect(mounted.changes).toContain('solarizedDark');
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain('Solarized Dark');
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain('Theme applied');
    for (const [appearance, name] of [['dark', 'Dark'], ['light', 'Light']] as const) {
      const group = document.querySelector<HTMLElement>(`[role="group"][data-theme-appearance-group="${appearance}"]`)!;
      const labelID = group.getAttribute('aria-labelledby')!;
      expect(labelID).toBeTruthy();
      expect(document.querySelectorAll(`#${CSS.escape(labelID)}`)).toHaveLength(1);
      expect(document.getElementById(labelID)?.textContent).toBe(name);
      await expect.element(page.getByRole('group', { name, exact: true })).toBeVisible();
    }

    const terracotta = radios.find(radio => radio.value === 'terracottaDark')!;
    expect(terracotta.closest('[data-theme-appearance-group]')?.getAttribute('data-theme-appearance-group')).toBe('dark');
    await page.getByText('Terracotta Dark', { exact: true }).click();
    expect(mounted.selectedTheme()).toBe('terracottaDark');
    expect(terracotta.checked).toBe(true);
    const swatch = terracotta.closest('label')!.querySelector<HTMLElement>('[aria-hidden=true]:has([data-theme-preview-palette])')!;
    expect(getComputedStyle(swatch).backgroundColor).toBe('rgb(38, 38, 36)');
    expect(getComputedStyle(swatch).color).toBe('rgb(233, 229, 220)');

    const preview = secondDark.closest('label')?.querySelector('[aria-hidden="true"]');
    expect(preview?.querySelectorAll('[data-theme-preview-ansi="normal"] > span')).toHaveLength(8);
    expect(preview?.querySelectorAll('[data-theme-preview-ansi="bright"] > span')).toHaveLength(8);
    expect(preview?.querySelectorAll('[data-theme-preview-role]')).toHaveLength(4);

    const darkCard = firstDark.nextElementSibling as HTMLElement;
    const nextDarkCard = secondDark.nextElementSibling as HTMLElement;
    expect(Math.abs(darkCard.getBoundingClientRect().top - nextDarkCard.getBoundingClientRect().top)).toBeLessThan(2);

    const scrollRegions = Array.from(dialog!.querySelectorAll<HTMLElement>('*')).filter((element) => {
      const overflowY = getComputedStyle(element).overflowY;
      return (overflowY === 'auto' || overflowY === 'scroll') && element.scrollHeight > element.clientHeight;
    });
    expect(scrollRegions).toHaveLength(1);
    expect(dialog!.scrollWidth).toBeLessThanOrEqual(dialog!.clientWidth + 1);
    assertNoCardTextOverflow(themeCards());
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it('keeps the gallery usable at 320px and separately at 200 percent page zoom', async () => {
    layoutState.mobile = true;
    await page.viewport(320, 720);
    const mounted = await mountDialog('studioPaper');
    cleanup = mounted.dispose;
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const radios = themeRadios();
    expect(dialog).toBeTruthy();
    expect(document.activeElement).toBe(document.querySelector('[data-terminal-preview="theme"] > summary'));
    expect(dialog!.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
    expect(dialog!.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth + 1);
    expect(dialog!.scrollWidth).toBeLessThanOrEqual(dialog!.clientWidth + 1);

    const darkCard = radios.find((radio) => radio.value === 'dark')!.nextElementSibling as HTMLElement;
    const lightCard = radios.find((radio) => radio.value === 'light')!.nextElementSibling as HTMLElement;
    expect(darkCard.getBoundingClientRect().width).toBeGreaterThan(dialog!.clientWidth * 0.8);
    expect(lightCard.getBoundingClientRect().width).toBeGreaterThan(dialog!.clientWidth * 0.8);
    expect(lightCard.getBoundingClientRect().top).toBeGreaterThan(darkCard.getBoundingClientRect().bottom - 1);
    assertNoCardTextOverflow(themeCards());
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);

    mounted.dispose();
    cleanup = undefined;
    document.body.replaceChildren();
    layoutState.mobile = false;
    await page.viewport(1280, 900);
    document.body.style.zoom = '2';
    const zoomed = await mountDialog('studioPaper');
    cleanup = zoomed.dispose;
    await settle();

    const zoomedDialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(zoomedDialog.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
    expect(zoomedDialog.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth + 1);
    expect(zoomedDialog.scrollWidth).toBeLessThanOrEqual(zoomedDialog.clientWidth + 1);
    assertNoCardTextOverflow(themeCards());
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });

  it('preserves selection and focus visibility in forced-colors mode', async () => {
    await page.viewport(1280, 900);
    await mediaCommands.emulateMediaPreferences({ forcedColors: 'active', reducedMotion: 'reduce' });
    const mounted = await mountDialog('signalSafeDark');
    cleanup = mounted.dispose;
    await settle();

    expect(window.matchMedia('(forced-colors: active)').matches).toBe(true);
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    const selected = themeRadios().find((radio) => radio.value === 'signalSafeDark')!;
    const selectedCard = selected.nextElementSibling as HTMLElement;
    expect(document.activeElement).toBe(document.querySelector('[data-terminal-preview="theme"] > summary'));
    expect(selected.checked).toBe(true);
    expect(getComputedStyle(selectedCard).transitionDuration).toBe('0s');
    expect(getComputedStyle(selectedCard).outlineStyle).not.toBe('none');
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });
});
