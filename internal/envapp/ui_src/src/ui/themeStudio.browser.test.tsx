import '../index.css';
import { BUILT_IN_SHELL_THEME_DEFAULTS, builtInShellThemePresets, FloeProvider, useTheme } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { themeStudioPresets, setThemeStudioEntries } from '../../../../settings_ui/src/themeStudio';
import { EnvAppThemePicker } from './EnvAppThemePicker';
import { observeBrowserThemeLibrary } from './services/browserThemeLibrary';
import { I18nProvider } from './i18n';
import { writeStoredLanguagePreference } from './i18n/storage';

let dispose: (() => void) | undefined;
const namespace = 'portable-theme-acceptance';
afterEach(() => {
  dispose?.(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); setThemeStudioEntries();
  for (const key of Object.keys(localStorage)) if (key.startsWith(namespace)) localStorage.removeItem(key);
  writeStoredLanguagePreference('system');
});

it.each([360, 1080])('previews, cancels, installs, exports and restores an imported theme at %i px', async width => {
  await page.viewport(width, 820);
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  writeStoredLanguagePreference('zh-CN');
  const host = document.createElement('div'); document.body.appendChild(host);
  const themeFile = { version: 1, name: 'Sea Glass', base: 'mist', colors: { '--primary': '#215844' } };
  const generate = vi.fn();
  function Picker() {
    const theme = useTheme();
    return <EnvAppThemePicker generate={generate} onSourceChange={source => { theme.setTheme(source); return true; }} onShellThemeChange={(_mode, name) => { theme.setShellPreset(name); return true; }} />;
  }
  const mount = () => {
    const stop = observeBrowserThemeLibrary(namespace);
    const unmount = render(() => <I18nProvider><FloeProvider config={{ storage: { namespace }, theme: { defaultTheme: 'light', shellPresets: builtInShellThemePresets, additionalShellPresets: themeStudioPresets, defaultShellPreset: BUILT_IN_SHELL_THEME_DEFAULTS } }}><Picker /></FloeProvider></I18nProvider>, host);
    dispose = () => { unmount(); stop(); };
  };
  mount();
  const button = (label: string) => page.getByRole('button', { name: label, exact: true });
  const upload = (data: unknown) => {
    const file = host.querySelector<HTMLInputElement>('input[type=file]')!;
    const transfer = new DataTransfer(); transfer.items.add(new File([JSON.stringify(data)], 'palette.floe-theme.json', { type: 'application/json' }));
    file.files = transfer.files; file.dispatchEvent(new Event('change', { bubbles: true }));
  };
  await button('新建主题').click();
  const name = page.getByRole('textbox', { name: '主题名称' });
  await name.fill(''); await name.fill('Draft'); await expect.element(button('保存主题')).toBeEnabled();
  await page.getByText('取消', { exact: true }).click();
  upload({ ...themeFile, colors: { '--primary': 'invalid' } });
  await expect.poll(() => host.querySelector('[role=alert]')?.textContent).toContain('主题格式无效');
  upload(themeFile);
  await expect.element(name).toHaveValue('Sea Glass');
  await expect.poll(() => document.querySelector('[role=dialog]')?.getBoundingClientRect().width).toBeLessThanOrEqual(width);
  await page.screenshot({ path: `../../.vitest-attachments/theme-studio-${width}.png` });
  expect(localStorage.getItem(`${namespace}-theme-library`)).toBeNull();
  await button('保存主题').click();
  const selection = page.getByRole('radio', { name: 'Sea Glass' });
  await expect.element(selection).toHaveAttribute('aria-checked', 'true');
  expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#215844');
  await button('用 Flower 设计').click(); expect(generate).toHaveBeenCalledWith(themeFile);
  let exported: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { exported = blob as Blob; return 'blob:theme-test'; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await button('导出主题').click(); expect(JSON.parse(await exported!.text())).toEqual(themeFile);
  window.dispatchEvent(new Event('pagehide')); dispose?.(); setThemeStudioEntries(); mount();
  await expect.element(selection).toHaveAttribute('aria-checked', 'true');
});
