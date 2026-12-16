import '../index.css';
import { BUILT_IN_SHELL_THEME_DEFAULTS, builtInShellThemePresets, FloeProvider, useTheme } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { watchSolidOwnership } from '../test/solidOwnership';
import { themeStudioPresets, setThemeStudioEntries } from '../../../../settings_ui/src/themeStudio';
import { EnvAppThemePicker } from './EnvAppThemePicker';
import { changePersonalUI, personalValue, selectClientPreset, selectClientSource } from './services/personalUI';
import { installClientTheme, removeClientTheme } from './services/personalThemes';
import { DesktopThemeSync } from './App';
import type { DesktopThemeSnapshot } from './services/desktopTheme';
import { personalUIFixture } from '../test/personalUIFixture';
import { createEffect, on } from 'solid-js';
import { I18nProvider } from './i18n';
import { writeStoredLanguagePreference } from './i18n/storage';
import { exportShellTheme, readPortableShellTheme, resolvePortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { ThemePreview } from '../../../../settings_ui/src/ThemePreview';
import ThemeReadingSample from './file-markdown/ThemeReadingSample';
import { InterfaceTypographyProvider } from '../../../../settings_ui/src/interfaceTypography';
import { InterfaceTypographySettings } from '../../../../settings_ui/src/InterfaceTypographySettings';
import { FilePreviewContent } from './widgets/FilePreviewContent';
import { terminalPresetDocument } from './services/terminalThemeDocument';
import { TERMINAL_THEME_DEFINITIONS } from '@floegence/floeterm-terminal-web/semantic';
import { useTerminalPreferences } from './services/terminalPreferences';
import { TerminalSettingsDialog } from './widgets/TerminalSettingsDialog';

beforeEach(watchSolidOwnership);

let dispose: (() => void) | undefined;
const namespace = 'portable-theme-acceptance';
let releaseProfile:()=>void;
beforeEach(async () => { releaseProfile=(await personalUIFixture(namespace)).dispose; });
function ProjectTheme() {
  const theme=useTheme();
  createEffect(on(() => personalValue('shell'), current => { setThemeStudioEntries(current.library); theme.setShellPreset(current.light); theme.setShellPreset(current.dark); }));
  return null;
}
afterEach(() => {
  releaseProfile(); localStorage.removeItem(`redeven.personal-ui:${namespace}:${localStorage.getItem('redeven.appearance-client')}`);
  dispose?.(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); setThemeStudioEntries();
  for (const key of Object.keys(localStorage)) if (key.startsWith(namespace)) localStorage.removeItem(key);
  writeStoredLanguagePreference('system');
});

it('projects Desktop into an Env App and routes edits only through the Desktop owner',async () => {
  const remote = personalValue('shell');
  const snapshot:DesktopThemeSnapshot = {source:'dark',resolvedTheme:'dark',activeShellTheme:'forest',shellThemes:{version:1,light:'mist',dark:'forest'},window:{backgroundColor:'#0b1a17',symbolColor:'#edf6f1'}};
  const bridge = {getSnapshot:() => snapshot, subscribe:vi.fn(() => () => {}), setSource:vi.fn().mockResolvedValue({...snapshot,source:'system'}),setShellTheme:vi.fn().mockResolvedValue(snapshot),saveCustomTheme:vi.fn(),removeCustomTheme:vi.fn()};
  vi.stubGlobal('redevenDesktopTheme',bridge);
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider config={{storage:{namespace},theme:{shellPresets:builtInShellThemePresets,additionalShellPresets:themeStudioPresets}}}><DesktopThemeSync/></FloeProvider>,host);
  await vi.waitFor(() => expect(document.documentElement.dataset.floeShellTheme).toBe('forest'));
  await selectClientSource('system'); await selectClientPreset('light','mist');
  const documentToImport = exportShellTheme(builtInShellThemePresets[0]);
  await installClientTheme(documentToImport); await removeClientTheme('chosen');
  expect(bridge.setSource).toHaveBeenCalledWith('system'); expect(bridge.setShellTheme).toHaveBeenCalledWith('light','mist');
  expect(bridge.saveCustomTheme).toHaveBeenCalledWith(documentToImport,undefined); expect(bridge.removeCustomTheme).toHaveBeenCalledWith('chosen');
  expect(personalValue('shell')).toBe(remote);
});

it('isolates optional draft colors and keeps keyboard focus while toggling the original', async () => {
  const base = exportShellTheme(builtInShellThemePresets.find(item => item.name === 'hc-light')!);
  const original = resolvePortableShellTheme('original', base);
  const modified = resolvePortableShellTheme('draft', {...base, name: 'W'.repeat(80), parts: {'flower-link':'#962348', 'file-preview-background':'#faead8', 'file-preview-foreground':'#432709'}});
  const [preset, setPreset] = createSignal(original);
  const inspect = vi.fn();
  const host = document.createElement('div');
  host.style.width = '278px'; host.style.setProperty('--theme-part-flower-link', '#abcdef');
  document.body.appendChild(host);
  dispose = render(() => <ThemePreview preset={preset()} locale="de-DE" inspect={inspect} readingSample={<ThemeReadingSample locale="de-DE" />} />, host);
  await page.getByRole('button', {name: 'Dateivorschau'}).click();
  const sample = host.querySelector('.file-markdown-body')!;
  expect(sample.querySelector('blockquote')).toBeTruthy();
  const originalBackground = getComputedStyle(sample).backgroundColor;
  setPreset(modified);
  expect(getComputedStyle(sample).backgroundColor).toBe('rgb(250, 234, 216)');
  expect(getComputedStyle(sample).color).toBe('rgb(67, 39, 9)');
  await page.getByRole('button', {name: 'Lesehintergrund'}).click();
  expect(inspect).toHaveBeenCalledWith('parts', 'file-preview-background');
  await page.getByRole('button', {name: 'Textfarbe'}).click();
  expect(inspect).toHaveBeenCalledWith('parts', 'file-preview-foreground');
  setPreset(original);
  expect(getComputedStyle(sample).backgroundColor).toBe(originalBackground);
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
    const unmount = render(() => <InterfaceTypographyProvider storage={localStorage} storageKey={textKey}><I18nProvider><FloeProvider config={{storage: {namespace}, theme: {defaultTheme:'light', shellPresets:builtInShellThemePresets, additionalShellPresets:themeStudioPresets}}}>
      <InterfaceTypographySettings locale="en-US" active />
      <FilePreviewContent item={file} descriptor={{mode:'text', textPresentation:'plain', wrapText:true}} text={text()} showHeader={false} />
    </FloeProvider></I18nProvider></InterfaceTypographyProvider>, host);
    dispose = unmount;
  };
  writeStoredLanguagePreference('en-US'); mount();
  const font = page.getByRole('combobox', {name:'Font family'}), size = page.getByRole('spinbutton', {name:'Text size'});
  await font.click();
  await expect.element(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('listbox').screenshot({path:'../../.vitest-attachments/interface-font-menu.png'});
  expect(host.querySelector('datalist')).toBeNull();
  await font.fill('Avenir Next'); await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(getComputedStyle(document.body).fontFamily).toContain('Avenir Next');
  await font.click(); await font.fill('Not applied'); await userEvent.keyboard('{Escape}');
  expect(getComputedStyle(document.body).fontFamily).toContain('Avenir Next');
  await font.fill('Georgia'); await page.getByRole('option', {name:'Georgia', exact:true}).click();
  await size.fill('125'); size.element().blur();
  const expectTypography = () => { expect(getComputedStyle(document.body).fontFamily).toContain('Georgia'); expect(getComputedStyle(document.documentElement).fontSize).toBe('20px'); };
  expectTypography();
  const install = page.getByRole('button', {name:'Import theme', exact:true});
  await install.click(); await expect.element(page.getByRole('alert').filter({hasText:'Invalid theme'})).toBeVisible();
  expect(localStorage.getItem(`${namespace}-theme-library`)).toBeNull();
  setText(JSON.stringify(draft)); await install.click(); await expect.element(page.getByRole('button', {name:'Theme imported'})).toBeDisabled();
  const library = personalValue('shell').library;
  expect(library).toHaveLength(1); expect(library[0].document).toEqual(draft); expectTypography();
  dispose!(); mount(); expectTypography(); await expect.element(size).toHaveValue(125);
});

it('installs a delivered terminal palette only after explicit confirmation of a complete file', async () => {
  const doc = terminalPresetDocument(TERMINAL_THEME_DEFINITIONS[0]);
  const item = {id:'palette', path:'/scratch/Tide.terminal-theme.json',name:'Tide.terminal-theme.json',type:'file' as const};
  const [truncated,setTruncated] = createSignal(true);
  const host = document.createElement('div'); document.body.append(host); writeStoredLanguagePreference('en-US');
  const preferences = useTerminalPreferences();
  dispose = render(() => <I18nProvider><FloeProvider config={{storage:{namespace}}}><section aria-label="File preview"><FilePreviewContent item={item} descriptor={{mode:'text',textPresentation:'plain',wrapText:true}} showHeader={false} text={JSON.stringify(doc)} truncated={truncated()} /></section>
    <TerminalSettingsDialog open embedded studioActive customThemes={preferences.customThemes()} userTheme={preferences.userTheme()} fontSize={12} fontFamilyId="iosevka" mobileInputMode="system" minFontSize={10} maxFontSize={20} workIndicatorEnabled={false}
      onOpenChange={() => {}} onThemeChange={preferences.setUserTheme} onFontSizeChange={() => {}} onFontFamilyChange={() => {}} onMobileInputModeChange={() => {}} onWorkIndicatorEnabledChange={() => {}} /></FloeProvider></I18nProvider>, host);
  expect(host.textContent).not.toContain('Import theme');
  setTruncated(false); const action = page.getByRole('region', {name:'File preview'}).getByRole('button',{name:'Import theme',exact:true}); await expect.element(action).toBeVisible();
  expect(localStorage.getItem(`${namespace}-terminal:theme`)).toBeNull();
  await action.click(); await expect.element(page.getByRole('button',{name:'Theme imported'})).toBeDisabled();
  expect(preferences.customTheme(preferences.userTheme())).toEqual(doc);
  expect(localStorage.getItem(`${namespace}-theme-library`)).toBeNull();
  host.querySelector<HTMLDetailsElement>('[data-terminal-preview="theme"]')!.open = true;
  const trash = page.getByRole('button', { name: `Remove theme: ${doc.name}`, exact: true });
  await expect.element(trash).toBeVisible();
  assertThumbnailAction(trash.element(), host.querySelector<HTMLInputElement>(`input[value="${preferences.userTheme()}"]`)!.closest('label')!);
  await trash.click();
  const dialog = page.getByRole('dialog', { name: 'Remove theme' });
  await expect.element(dialog.getByText(doc.name, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  expect(preferences.userTheme()).toBe('dark');
  expect(preferences.customThemes()).toEqual([]);
});

function assertThumbnailAction(action: Element, card: Element) {
  const button = action.getBoundingClientRect(), tile = card.getBoundingClientRect();
  expect(button.width).toBeGreaterThanOrEqual(24);
  expect(tile.right - button.right).toBeGreaterThanOrEqual(0);
  expect(tile.right - button.right).toBeLessThan(20);
  expect(button.top).toBeGreaterThanOrEqual(tile.top);
  expect(button.bottom).toBeLessThan(tile.bottom);
  expect(action.closest('label, [role=radio]')).toBeNull();
}

it.each([360, 1080])('removes only the theme under its thumbnail action at %i px', async width => {
  await page.viewport(width, 800);
  writeStoredLanguagePreference('en-US');
  const doc = exportShellTheme(builtInShellThemePresets.find(preset => preset.name === 'mist')!);
  await installClientTheme({...doc,name:'Coast'});
  const first = personalValue('shell').library[0];
  await installClientTheme({...doc,name:'Glacier'});
  const host = document.createElement('div'); document.body.appendChild(host);
  const mount = () => {
    const Picker = () => {
      return <><ProjectTheme/><EnvAppThemePicker onSourceChange={() => false} onShellThemeChange={async (mode, id) => { await changePersonalUI('shell',current=>({...current,[mode]:id})); return true; }} /></>;
    };
    const unmount = render(() => <I18nProvider><FloeProvider config={{ storage: { namespace }, theme: { defaultTheme: 'light', shellPresets: builtInShellThemePresets, additionalShellPresets: themeStudioPresets, defaultShellPreset: BUILT_IN_SHELL_THEME_DEFAULTS } }}><Picker /></FloeProvider></I18nProvider>, host);
    dispose = unmount;
  };
  mount();
  const coast = page.getByRole('radio', { name: 'Coast' });
  await coast.click(); await expect.element(coast).toHaveAttribute('aria-checked', 'true');
  const action = page.getByRole('button', { name: 'Remove theme: Coast', exact: true });
  const glacierAction = page.getByRole('button', { name: 'Remove theme: Glacier', exact: true });
  await expect.element(glacierAction).toBeVisible();
  expect(page.getByRole('button', { name: /^Remove theme/ }).elements()).toHaveLength(2);
  assertThumbnailAction(action.element(), coast.element());
  assertThumbnailAction(glacierAction.element(), page.getByRole('radio', {name: 'Glacier'}).element());
  const dialog = page.getByRole('dialog', { name: 'Remove theme' });
  const confirm = dialog.getByRole('button', { name: 'Remove', exact: true });
  await action.click(); await dialog.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  expect(personalValue('shell').library).toHaveLength(2);
  await glacierAction.click(); await expect.element(dialog.getByText('Glacier', {exact: true})).toBeVisible();
  expect(dialog.getByRole('combobox').elements()).toHaveLength(0);
  expect(document.documentElement.dataset.floeShellTheme).toBe(first.id);
  await confirm.click(); await expect.element(coast).toHaveAttribute('aria-checked', 'true');
  await action.click(); await expect.element(dialog.getByText('Coast', { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/After removal: Classic Light/)).toBeVisible();
  await confirm.click(); await expect.element(action).not.toBeInTheDocument();
  window.dispatchEvent(new Event('pagehide')); dispose!(); mount();
  expect(document.documentElement.dataset.floeShellTheme).toBe(BUILT_IN_SHELL_THEME_DEFAULTS.light);
  expect(personalValue('shell').library).toEqual([]);
});
it.each([360, 1080])('previews, cancels, installs, exports and restores an imported theme at %i px', async width => {
  await page.viewport(width, 820);
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  writeStoredLanguagePreference('zh-CN');
  const host = document.createElement('div'); document.body.appendChild(host);
  const themeFile = {...exportShellTheme(builtInShellThemePresets.find(preset => preset.name === 'mist')!), name: 'Sea Glass', parts: {'file-preview-background':'#f2f6f3', 'file-preview-foreground':'#283f35'}};
  themeFile.colors['--primary'] = '#215844';
  const generate = vi.fn();
  function Picker() {
    const theme = useTheme();
    return <><ProjectTheme/><EnvAppThemePicker generate={generate} onSourceChange={source => { theme.setTheme(source); return true; }} onShellThemeChange={(_mode, name) => { theme.setShellPreset(name); return true; }} /></>;
  }
  const mount = () => {
    const unmount = render(() => <I18nProvider><FloeProvider config={{ storage: { namespace }, theme: { defaultTheme: 'light', shellPresets: builtInShellThemePresets, additionalShellPresets: themeStudioPresets, defaultShellPreset: BUILT_IN_SHELL_THEME_DEFAULTS } }}><Picker /></FloeProvider></I18nProvider>, host);
    dispose = unmount;
  };
  mount();
  const button = (label: string) => page.getByRole('button', { name: label, exact: true });
  const upload = (data: unknown) => {
    const file = host.querySelector<HTMLInputElement>('input[type=file]')!;
    const transfer = new DataTransfer(); transfer.items.add(new File([JSON.stringify(data)], 'palette.floe-theme.json', { type: 'application/json' }));
    file.files = transfer.files; file.dispatchEvent(new Event('change', { bubbles: true }));
  };
  await expect.element(button('用 Flower 设计')).toBeVisible();
  const libraryAction = button('用 Flower 设计').element();
  const libraryTitle = libraryAction.closest('header')!.querySelector('h2')!;
  expect(libraryTitle.textContent).toBe('主题');
  const centerY = (element: Element) => element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2;
  expect(Math.abs(centerY(libraryTitle) - centerY(libraryAction))).toBeLessThan(1);
  await button('新建主题').click();
  const name = page.getByRole('textbox', { name: '主题名称' });
  await name.fill(''); await name.fill('Draft'); await expect.element(button('保存主题')).toBeEnabled();
  const dialog = page.getByRole('dialog');
  const previewAction = dialog.getByRole('button', {name:'用 Flower 设计'}).element();
  const caption = dialog.element().querySelector('.redeven-theme-preview__caption')!;
  expect(caption.contains(previewAction)).toBe(true);
  expect(Math.abs(centerY(caption.querySelector('strong')!) - centerY(previewAction))).toBeLessThan(1);
  expect(Math.abs(previewAction.getBoundingClientRect().right - caption.getBoundingClientRect().right)).toBeLessThan(1);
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
  await dialog.getByRole('button', {name: '文件预览', exact: true}).click();
  await expect.element(dialog.getByText('徒步笔记', {exact: true})).toBeVisible();
  expect(getComputedStyle(dialog.element().querySelector('.file-markdown-body')!).backgroundColor).toBe('rgb(242, 246, 243)');
  await dialog.getByRole('button', {name: '阅读背景', exact: true}).click();
  await expect.element(dialog.getByRole('searchbox')).toHaveValue('file-preview-background');
  await dialog.getByRole('button', {name: '正文文字', exact: true}).click();
  await expect.element(dialog.getByRole('searchbox')).toHaveValue('file-preview-foreground');
  await dialog.screenshot({ path: `../../.vitest-attachments/theme-studio-reading-${width}.png` });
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
