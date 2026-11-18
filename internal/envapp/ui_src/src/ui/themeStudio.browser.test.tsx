import '../index.css';
import { BUILT_IN_SHELL_THEME_DEFAULTS, builtInShellThemePresets, FloeProvider, useTheme } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { themeStudioPresets, setThemeStudioEntries } from '../../../../settings_ui/src/themeStudio';
import { EnvAppThemePicker } from './EnvAppThemePicker';
import { observeBrowserThemeLibrary } from './services/browserThemeLibrary';
import { I18nProvider } from './i18n';
import { writeStoredLanguagePreference } from './i18n/storage';
import { exportShellTheme, readPortableShellTheme, resolvePortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { ThemePreview } from '../../../../settings_ui/src/ThemePreview';
import { InterfaceTypographyProvider } from '../../../../settings_ui/src/interfaceTypography';
import { InterfaceTypographySettings } from '../../../../settings_ui/src/InterfaceTypographySettings';
import { FilePreviewContent } from './widgets/FilePreviewContent';

let dispose: (() => void) | undefined;
const namespace = 'portable-theme-acceptance';
afterEach(() => {
  dispose?.(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); setThemeStudioEntries();
  for (const key of Object.keys(localStorage)) if (key.startsWith(namespace)) localStorage.removeItem(key);
  writeStoredLanguagePreference('system');
});

it('isolates optional draft colors and keeps keyboard focus while toggling the original', async () => {
  const base = exportShellTheme(builtInShellThemePresets.find(item => item.name === 'hc-light')!);
  const original = resolvePortableShellTheme('original', base);
  const modified = resolvePortableShellTheme('draft', {...base, name: 'W'.repeat(80), parts: {'flower-link':'#962348'}});
  const [preset, setPreset] = createSignal(original);
  const inspect = vi.fn();
  const host = document.createElement('div');
  host.style.width = '278px'; host.style.setProperty('--theme-part-flower-link', '#abcdef');
  document.body.appendChild(host);
  dispose = render(() => <ThemePreview preset={preset()} locale="de-DE" inspect={inspect} />, host);
  const flower = page.getByRole('button', {name: 'Flower', exact: true});
  await flower.click();
  const link = page.getByRole('button', {name: 'README.md', exact: true});
  const baseline = getComputedStyle(link.element()).color;
  expect(baseline).not.toBe('rgb(171, 205, 239)');
  link.element().focus();
  setPreset(modified);
  expect(getComputedStyle(link.element()).color).toBe('rgb(150, 35, 72)');
  expect(document.activeElement).toBe(link.element());
  setPreset(original);
  expect(getComputedStyle(link.element()).color).toBe(baseline);
  await link.click(); expect(inspect).toHaveBeenCalledWith('parts', 'flower-link');
  await page.getByRole('button', {name: 'Workbench', exact: true}).click(); setPreset(modified);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
});

it('imports only on confirmation and keeps interface text preferences across installation and restart', async () => {
  const draft = exportShellTheme(builtInShellThemePresets.find(item => item.name === 'mist')!);
  const host = document.createElement('div'); document.body.appendChild(host);
  const textKey = `${namespace}-interface-typography`;
  const file = {id:'draft', path:'/scratch/Sea.floe-theme.json', name:'Sea.floe-theme.json', type:'file' as const};
  const [text, setText] = createSignal(JSON.stringify({...draft, fontSize: 20}));
  const mount = () => {
    const stop = observeBrowserThemeLibrary(namespace);
    const unmount = render(() => <InterfaceTypographyProvider storage={localStorage} storageKey={textKey}><I18nProvider><FloeProvider config={{storage: {namespace}, theme: {defaultTheme:'light', shellPresets:builtInShellThemePresets, additionalShellPresets:themeStudioPresets}}}>
      <InterfaceTypographySettings locale="en-US" active />
      <FilePreviewContent item={file} descriptor={{mode:'text', textPresentation:'plain', wrapText:true}} text={text()} showHeader={false} />
    </FloeProvider></I18nProvider></InterfaceTypographyProvider>, host);
    dispose = () => { unmount(); stop(); };
  };
  writeStoredLanguagePreference('en-US'); mount();
  const font = page.getByRole('combobox', {name:'Font family'}), size = page.getByRole('spinbutton', {name:'Text size'});
  await font.fill('Georgia'); await size.fill('125'); size.element().blur();
  const expectTypography = () => { expect(getComputedStyle(document.body).fontFamily).toContain('Georgia'); expect(getComputedStyle(document.documentElement).fontSize).toBe('20px'); };
  expectTypography();
  const install = page.getByRole('button', {name:'Import theme', exact:true});
  await install.click(); await expect.element(page.getByRole('alert')).toHaveTextContent('Invalid theme');
  expect(localStorage.getItem(`${namespace}-theme-library`)).toBeNull();
  setText(JSON.stringify(draft)); await install.click(); await expect.element(page.getByRole('button', {name:'Theme imported'})).toBeDisabled();
  const library = JSON.parse(localStorage.getItem(`${namespace}-theme-library`)!);
  expect(library).toHaveLength(1); expect(library[0].document).toEqual(draft); expectTypography();
  dispose!(); mount(); expectTypography(); await expect.element(size).toHaveValue(125);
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
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Flower', exact: true}).click();
  const painted = (selector: string) => getComputedStyle(dialog.element().querySelector(selector)!).color;
  const linkPaint = painted('.redeven-theme-preview__attachment');
  const textColor = dialog.element().querySelector<HTMLInputElement>('.floe-theme-studio__swatches label:nth-child(4) input')!;
  textColor.value = '#564078';
  textColor.dispatchEvent(new Event('input', {bubbles:true}));
  for (const selector of ['__chrome b', '__chrome svg', '__rail button:not([aria-pressed="true"]) svg', '__flower h3', '__flower p', '__sender svg', '__status svg']) {
    expect(painted(`.redeven-theme-preview${selector}`), selector).toBe('rgb(86, 64, 120)');
  }
  expect(painted('.redeven-theme-preview__attachment')).toBe(linkPaint);
  await dialog.getByRole('button', {name:'撤销'}).click();
  await dialog.getByRole('button',{name:'从空白开始'}).click();
  await dialog.getByRole('button',{name:'用 Flower 设计'}).click();
  expect(generate.mock.lastCall?.[0]).toMatchObject({version:2,name:'Draft',colors:{'--primary':'$primary'}});
  await dialog.getByRole('button',{name:'撤销'}).click();
  await dialog.getByRole('button',{name:'用 Flower 设计'}).click();
  expect(generate.mock.lastCall?.[0].colors['--primary']).not.toBe('$primary');
  expect(localStorage.getItem(`${namespace}-theme-library`)).toBeNull();
  await page.getByText('取消', { exact: true }).click();
  upload({ ...themeFile, colors: { '--primary': 'invalid' } });
  await expect.poll(() => host.querySelector('[role=alert]')?.textContent).toContain('主题格式无效');
  upload(themeFile);
  await expect.element(name).toHaveValue('Sea Glass');
  await dialog.getByRole('button', { name: '终端', exact: true }).click();
  const panel = name.element().closest('[role=dialog]')!;
  const stage = () => panel.querySelector<HTMLElement>('.redeven-theme-preview__stage')!;
  await expect.poll(() => stage().style.getPropertyValue('--primary').trim()).toBe('#215844');
  const primary = panel.querySelector<HTMLInputElement>('.floe-theme-studio__swatches label:nth-child(5) input')!;
  primary.value = '#284661';
  primary.dispatchEvent(new Event('input', { bubbles: true }));
  await expect.poll(() => stage().style.getPropertyValue('--primary').trim()).toBe('#284661');
  await expect.element(dialog.getByRole('button', { name: '终端', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const compare = dialog.getByRole('button', { name: '对比原稿', exact: true });
  await compare.click();
  await expect.poll(() => stage().style.getPropertyValue('--primary').trim()).toBe('#215844');
  await compare.click();
  await expect.poll(() => stage().style.getPropertyValue('--primary').trim()).toBe('#284661');
  await expect.element(dialog.getByRole('button', { name: '终端', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: '撤销' }).click();
  await dialog.getByRole('button', { name: 'Workbench', exact: true }).click();
  await expect.poll(() => document.querySelector('[role=dialog]')?.getBoundingClientRect().width).toBeLessThanOrEqual(width);
  const frame = (selector: string) => panel.querySelector(selector)!.getBoundingClientRect();
  const preview = frame('.redeven-theme-preview'), controls = frame('.floe-theme-studio__controls');
  expect(width < 640 ? preview.bottom <= controls.top : preview.right <= controls.left).toBe(true);
  await dialog.screenshot({ path: `../../.vitest-attachments/theme-studio-${width}.png` });
  await dialog.getByRole('button', {name: '--chart-3', exact: true}).click();
  await expect.element(dialog.getByRole('searchbox')).toHaveValue('--chart-3');
  const search = dialog.getByRole('searchbox');
  await dialog.getByRole('button', {name: 'Flower', exact: true}).click();
  await dialog.getByRole('button', {name: 'README.md', exact: true}).click();
  await expect.element(search).toHaveValue('flower-link');
  expect(frame('[data-floe-dialog-footer]').bottom).toBeLessThanOrEqual(820);
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
  await dialog.getByRole('button', {name: '编辑器', exact: true}).click();
  await expect.element(dialog.getByText('theme.ts', {exact: true})).toBeVisible();
  expect(localStorage.getItem(`${namespace}-theme-library`)).toBeNull();
  await button('保存主题').click();
  const selection = page.getByRole('radio', { name: 'Sea Glass' });
  await expect.element(selection).toHaveAttribute('aria-checked', 'true');
  expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#215844');
  await button('用 Flower 设计').click(); expect(generate).toHaveBeenCalledWith(readPortableShellTheme(themeFile));
  let exported: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { exported = blob as Blob; return 'blob:theme-test'; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await button('导出主题').click(); expect(JSON.parse(await exported!.text())).toEqual(readPortableShellTheme(themeFile));
  window.dispatchEvent(new Event('pagehide')); dispose?.(); setThemeStudioEntries(); mount();
  await expect.element(selection).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', {name: '深色', exact: true}).click();
  await expect.element(page.getByRole('radio', {name: '深色', exact: true})).toHaveAttribute('aria-checked', 'true');
  await button('新建主题').click();
  await name.fill('Graphite');
  await dialog.getByRole('button', {name: '编辑器', exact: true}).click();
  await dialog.screenshot({ path: `../../.vitest-attachments/theme-studio-dark-${width}.png` });
});
