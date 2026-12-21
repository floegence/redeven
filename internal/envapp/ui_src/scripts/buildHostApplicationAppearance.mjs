import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { standaloneAppearance } from '../../../../scripts/standalone_appearance.mjs';

const root = path.resolve(import.meta.dirname, '..');
const output = path.resolve(root, '../../codeapp/appserver/host_application_viewer');
const repositoryRoot = path.resolve(root, '../../..');
function emitArtifact(target, content) {
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== content) {
      throw new Error(`${path.relative(repositoryRoot, target)} is stale; from the repository root, run node internal/envapp/ui_src/scripts/buildHostApplicationAppearance.mjs and stage the generated files`);
    }
  } else writeFileSync(target, content);
}
const require = createRequire(import.meta.url);
const source = await build({
  stdin: { contents: `export { enUS } from './src/ui/i18n/locales/en-US'; export { hostApplicationCopyKeys, hostApplicationLaunchFailures } from './src/ui/services/hostApplicationPresentation'; export { SUPPORTED_LOCALES } from './src/ui/i18n/localeMeta';`, resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { enUS, hostApplicationCopyKeys, hostApplicationLaunchFailures, SUPPORTED_LOCALES } = await import(`data:text/javascript;base64,${Buffer.from(source.outputFiles[0].text).toString('base64')}`);
const keys = { ...hostApplicationCopyKeys, sessionQuit: 'hostApplications.closeAllWindows', sessionQuitTitle: 'hostApplications.closeAllWindowsTitle', sessionWaitingHint: 'hostApplications.sessionWaitingHint', sessionQuitDescription: 'hostApplications.sessionQuitDescription', sessionPictureHint: 'hostApplications.sessionPictureHint' };
const consoleControl = Object.fromEntries(SUPPORTED_LOCALES.map(locale => {
  const dictionary = locale === 'en-US' ? enUS : JSON.parse(readFileSync(path.join(root, `src/ui/i18n/locales/catalogs/${locale}.json`), 'utf8'));
  return [locale, { desktopTakeover: dictionary.remoteDesktop.takeover, desktopTakeoverHint: dictionary.remoteDesktop.takeoverHint }];
}));
const locales = Object.fromEntries(SUPPORTED_LOCALES.map(locale => {
  const dictionary = locale === 'en-US' ? enUS : JSON.parse(readFileSync(path.join(root, `src/ui/i18n/locales/catalogs/${locale}.json`), 'utf8'));
  return [locale, Object.fromEntries(Object.entries(keys).map(([key, source]) => {
    const value = source.split('.').reduce((value, key) => value?.[key], dictionary);
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing explicit viewer copy: ${locale}:${source}`);
    return [key, value];
  }))];
}));
const { css, desktopSource, presets, defaults } = await standaloneAppearance(build, require.resolve);
const viewport = await build({ entryPoints: [fileURLToPath(import.meta.resolve('@floegence/floe-webapp-core/viewport'))], bundle: true, write: false, minify: true, format: 'iife', globalName: 'hostApplicationViewport', platform: 'browser' });
const inputStyle = readFileSync(require.resolve('@floegence/floe-webapp-core/remote-input.css'), 'utf8');
const input = await build({ stdin: {contents: `export {createRemoteInput} from '@floegence/floe-webapp-core/remote-input'; export const style = ${JSON.stringify(inputStyle)};`, resolveDir: root}, bundle: true, write: false, minify: true, format: 'iife', globalName: 'hostApplicationInput', platform: 'browser' });
const pointerStyle = readFileSync(require.resolve('@floegence/floe-webapp-core/remote-pointer.css'), 'utf8');
const pointer = await build({ stdin: {contents: `export {createRemotePointer} from '@floegence/floe-webapp-core/remote-pointer'; export const style = ${JSON.stringify(pointerStyle)};`, resolveDir: root}, bundle: true, write: false, minify: true, format: 'iife', globalName: 'hostApplicationPointer', platform: 'browser' });
const catalog = {
  defaults,
  themes: Object.fromEntries(presets.map(preset => [preset.name, preset.mode])),
  features: Object.fromEntries(presets.map(preset => [preset.name, preset.features ?? []])),
  locales, consoleControl, launchFailures: hostApplicationLaunchFailures,
};
// The two isolated viewers need only roles referenced by their own styles or
// Floe's recipes. Include indirect references and keep non-palette CSS intact.
const palette = readFileSync(path.join(root, 'src/styles/interaction-palette.css'), 'utf8');
const viewerStyles = [css, palette, inputStyle, pointerStyle,
  readFileSync(path.join(output, 'viewer.css'), 'utf8'),
  readFileSync(path.join(output, '../remote_desktop_viewer/viewer.css'), 'utf8'),
].join('\n');
const used = new Set(Array.from(viewerStyles.matchAll(/var\(\s*(--[\w-]+)/g), match => match[1]));
const roles = new Set(presets.flatMap(preset => Object.keys(preset.semanticTokens)));
const viewerCSS = css.replace(/(?<=[{;])(--[\w-]+):[^;{}]+;?/g, (declaration, role) =>
  roles.has(role) && !used.has(role) ? '' : declaration);
const artifacts = {
  'shell-presets.generated.json': JSON.stringify({ defaults: catalog.defaults, themes: catalog.themes, features: catalog.features }, null, 2) + '\n',
  'remote-input.generated.js': `// Generated from published Floe remote-input; run buildHostApplicationAppearance.mjs.\n${input.outputFiles[0].text}`,
  'remote-input.generated.css': `/* Generated from published Floe remote-input.css; run buildHostApplicationAppearance.mjs. */\n${inputStyle}`,
  'remote-pointer.generated.js': `// Generated from published Floe remote-pointer; run buildHostApplicationAppearance.mjs.\n${pointer.outputFiles[0].text}`,
  'remote-pointer.generated.css': `/* Generated from published Floe remote-pointer.css; run buildHostApplicationAppearance.mjs. */\n${pointerStyle}`,
  'viewport.generated.js': `// Generated from published Floe viewport; run buildHostApplicationAppearance.mjs.\n${viewport.outputFiles[0].text}`,
  'appearance.generated.css': `/* Generated from published Floe standalone.css and Redeven themes; run buildHostApplicationAppearance.mjs. */\n${viewerCSS}\n${palette}`,
  'catalog.generated.js': `// Generated from explicit Env App catalogs and built-in shell presets.\nconst hostApplicationCatalog = ${JSON.stringify(catalog).replaceAll('<', '\\u003c')};\n`,
};
for (const [file, content] of Object.entries(artifacts)) {
  emitArtifact(path.join(output, file), content);
}

// Both Node and browser launchers create trusted, scriptless documents. Keep
// their scale and focus rules sourced from the same published standalone asset.
const standaloneTarget = path.resolve(root, '../../..', 'desktop/src/shared/floeStandaloneStyles.generated.ts');
emitArtifact(standaloneTarget, desktopSource);

// Desktop and application viewers share the published input assets; each keeps
// its own explicit product catalog.
const desktopLocales = Object.fromEntries(SUPPORTED_LOCALES.map(locale => {
  const dictionary = locale === 'en-US' ? enUS : JSON.parse(readFileSync(path.join(root, `src/ui/i18n/locales/catalogs/${locale}.json`), 'utf8'));
  if (!dictionary.remoteDesktop) throw new Error(`Missing desktop catalog: ${locale}`);
  return [locale, dictionary.remoteDesktop];
}));
const desktopCatalogTarget = path.resolve(output, '../remote_desktop_viewer/catalog.generated.js');
const desktopCatalogSource = `// Generated from explicit Env App catalogs; run buildHostApplicationAppearance.mjs.\nwindow.remoteDesktopCatalog = ${JSON.stringify(desktopLocales).replaceAll('<', '\\u003c')};\n`;
emitArtifact(desktopCatalogTarget, desktopCatalogSource);

const desktopIcons = await build({
  stdin: { contents: `import {render} from 'solid-js/web'; import {createComponent} from 'solid-js';
    import {Monitor,Scan,ActualSize,Fullscreen,ExitFullscreen,SlidersHorizontal,Clipboard,Keyboard,Unplug,Pin,X} from '@floegence/floe-webapp-core/icons';
    const icons={display:Monitor,fit:Scan,pixels:ActualSize,fullscreen:Fullscreen,exitFullscreen:ExitFullscreen,settings:SlidersHorizontal,clipboard:Clipboard,shortcuts:Keyboard,disconnect:Unplug,pin:Pin,close:X};
    const disposers=new WeakMap();
    export function mount(element,key){disposers.get(element)?.();element.replaceChildren();disposers.set(element,render(()=>createComponent(icons[key],{size:16}),element));element.querySelector('svg').setAttribute('aria-hidden','true');}
  `, resolveDir: root },
  // Resolve published browser exports without the source typecheck path mappings.
  bundle: true, write: false, minify: true, format: 'iife', globalName: 'remoteDesktopIcons', platform: 'browser', tsconfigRaw: {},
});
const desktopIconsTarget = path.resolve(output, '../remote_desktop_viewer/icons.generated.js');
const desktopIconsSource = `// Generated from published Floe icons; run buildHostApplicationAppearance.mjs.\n${desktopIcons.outputFiles[0].text}`;
emitArtifact(desktopIconsTarget, desktopIconsSource);
