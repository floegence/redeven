import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';
import { redevenShellPresets, shellPresetLabel } from '../shared/appearanceFields';
import { enUS } from '../shared/i18n/locales/en-US';

type PublishedPreset = Readonly<{
  name: string;
  displayName: string;
  mode: 'light' | 'dark';
  preview: Readonly<{
    background: string;
    surface: string;
    primary: string;
    colors: readonly string[];
  }>;
  hasMonacoTheme: boolean;
}>;

function publishedPresets(): readonly PublishedPreset[] {
  const script = `
    import { JSDOM } from 'jsdom';
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    Object.defineProperties(globalThis, {
      window: { configurable: true, value: dom.window },
      document: { configurable: true, value: dom.window.document },
      navigator: { configurable: true, value: dom.window.navigator },
      Node: { configurable: true, value: dom.window.Node },
      HTMLElement: { configurable: true, value: dom.window.HTMLElement },
      CustomEvent: { configurable: true, value: dom.window.CustomEvent },
    });
    const { builtInShellThemePresets } = await import('@floegence/floe-webapp-core');
    process.stdout.write(JSON.stringify(builtInShellThemePresets.map((preset) => ({
      name: preset.name,
      displayName: preset.displayName,
      mode: preset.mode,
      preview: preset.preview,
      hasMonacoTheme: Boolean(preset.monaco?.[preset.mode]),
    }))));
  `;
  return JSON.parse(execFileSync(
    process.execPath,
    ['--conditions=browser', '--input-type=module', '--eval', script],
    { cwd: process.cwd(), encoding: 'utf8' },
  )) as readonly PublishedPreset[];
}

const builtInShellThemePresets = publishedPresets();

const LIGHT_PRESET_NAMES = [
  'porcelain-light',
  'cloud-white',
  'classic-light',
  'paper',
  'mist',
  'meadow',
  'citrus',
  'lilac',
  'light-plus',
  'quiet-light',
  'solarized-light',
  'github-light',
  'hc-light',
] as const;

const DARK_PRESET_NAMES = [
  'porcelain-dark',
  'soft-black',
  'classic-dark',
  'ink',
  'slate',
  'forest',
  'ember',
  'ocean',
  'dark-plus',
  'monokai',
  'nord',
  'dracula',
  'abyss',
  'studio',
  'graphite',
  'hc-dark',
] as const;

function readPickerSource(): string {
  return fs.readFileSync(path.join(__dirname, 'DesktopThemePicker.tsx'), 'utf8');
}

function readWelcomeStyles(): string {
  return fs.readFileSync(path.join(__dirname, 'index.css'), 'utf8');
}

describe('DesktopThemePicker', () => {
  it('keeps the 13 light and 16 dark presets in their published order', () => {
    const lightPresets = builtInShellThemePresets.filter((preset) => preset.mode === 'light');
    const darkPresets = builtInShellThemePresets.filter((preset) => preset.mode === 'dark');

    expect(lightPresets.map((preset) => preset.name)).toEqual(LIGHT_PRESET_NAMES);
    expect(darkPresets.map((preset) => preset.name)).toEqual(DARK_PRESET_NAMES);
    expect(lightPresets[0]?.name).toBe('porcelain-light');
    expect(darkPresets[0]?.name).toBe('porcelain-dark');
    expect([...lightPresets, ...darkPresets]).toHaveLength(29);
  });

  it('provides localized labels with an upstream display-name fallback and complete Monaco-aware previews', () => {
    expect(Object.keys(enUS.shell.themePicker.presets).sort()).toEqual(redevenShellPresets.map(preset => preset.name).sort());
    expect(redevenShellPresets.map(preset => preset.name)).toEqual([
      ...builtInShellThemePresets.map(preset => preset.name), 'terracotta-light', 'terracotta-dark',
    ]);
    for (const preset of builtInShellThemePresets) {
      const installed = redevenShellPresets.find(item => item.name === preset.name)!;
      expect(shellPresetLabel(installed, key => key)).toBe(`shell.themePicker.presets.${preset.name}`);
      expect(preset.preview).toMatchObject({
        background: expect.any(String),
        surface: expect.any(String),
        primary: expect.any(String),
        colors: expect.any(Array),
      });
      expect(preset.preview?.colors).toHaveLength(5);
      expect(preset.hasMonacoTheme).toBe(true);
    }

    const custom = { ...redevenShellPresets[0], name: 'local-copy', displayName: 'My theme' };
    expect(shellPresetLabel(custom, key => key)).toBe('My theme');
    expect(readPickerSource()).toContain('<ThemePicker mode={props.snapshot.source}');
  });

  it('delegates appearance rendering and keyboard mechanics to the published control', () => {
    const pickerSource = readPickerSource();
    expect(pickerSource).toContain("import { ThemePicker } from '@floegence/floe-webapp-core/ui'");
    expect(pickerSource).not.toMatch(/TopBarIconButton|DesktopAnchoredOverlaySurface|rovingRadioIndexForKey|role="radio"/);
    expect(readWelcomeStyles()).not.toContain('.redeven-theme-picker');
  });

  it('keeps system mode selected while changing only the currently resolved preset', () => {
    const pickerSource = readPickerSource();

    expect(pickerSource).toContain("props.snapshot.source === 'system' ? props.snapshot.resolvedTheme : props.snapshot.source");
    expect(pickerSource).toContain('const mode = activeMode();');
    expect(pickerSource).toContain('props.onShellThemeChange(mode, preset.name)');
    expect(pickerSource).not.toContain('selectSource(mode)');
  });

  it('announces bridge failures without inventing a successful local selection', () => {
    const pickerSource = readPickerSource();

    expect(pickerSource).toContain("props.i18n.t(translationKey('shell.themePicker.changeFailed'))");
    expect(pickerSource).toContain('if (result.source !== source)');
    expect(pickerSource).toContain('if (result.shellThemes[mode] !== preset.name)');
    expect((pickerSource.match(/showUpdateFailure\(\);/gu) ?? []).length).toBe(2);
    expect((pickerSource.match(/showUpdateFailure\(error\);/gu) ?? []).length).toBe(2);
    expect(pickerSource).not.toContain('error={error()}');
    expect(pickerSource).not.toContain('setThemeSnapshot');
  });

  it('derives Welcome shell surfaces from Floe semantic tokens instead of fixed theme colors', () => {
    const styles = readWelcomeStyles();

    expect(styles).toContain('--redeven-welcome-window-bg: var(--background);');
    expect(styles).toContain('--redeven-welcome-page-bg: var(--background);');
    expect(styles).toContain('--redeven-welcome-panel-bg: var(--card);');
    expect(styles).toContain('--redeven-welcome-rail-bg: var(--sidebar);');
    expect(styles).toContain('--redeven-welcome-card-border: var(--border);');
    expect(styles).not.toMatch(/--redeven-welcome-(?:window-bg|page-bg|panel-bg|rail-bg|card):\s*#[0-9a-f]{3,8}/iu);
    expect(styles).not.toMatch(/\.dark\s*\{[^}]*--(?:border|input):\s*hsl\(/isu);
  });
});
