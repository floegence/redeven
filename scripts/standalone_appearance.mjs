import { fileURLToPath } from 'node:url';

// Each builder uses its own locked dependencies, including in the staged snapshot.
export async function standaloneAppearance(build, resolve) {
  const metadata = await build({
    entryPoints: [fileURLToPath(new URL('../desktop/src/shared/floeThemeMetadata.ts', import.meta.url))],
    alias: { '@floegence/floe-webapp-core/themes': resolve('@floegence/floe-webapp-core/themes') },
    bundle: true, write: false, platform: 'node', format: 'esm',
  });
  const { builtInShellThemePresets, bundledShellPresets, BUILT_IN_SHELL_THEME_DEFAULTS } = await import(
    'data:text/javascript;base64,' + Buffer.from(metadata.outputFiles[0].contents).toString('base64')
  );
  // Standalone documents have no ThemeProvider to project portable tokens.
  const style = await build({
    entryPoints: [resolve('@floegence/floe-webapp-core/standalone.css')],
    bundle: true, write: false, minify: true,
  });
  const extra = bundledShellPresets.map(preset => {
    const declarations = Object.entries(preset.semanticTokens).map(([name, value]) => name + ':' + value).join(';');
    return ':root[data-floe-shell-theme=' + JSON.stringify(preset.name) + ']{' + declarations + '}';
  });
  const css = [style.outputFiles[0].text, ...extra].join('\n');
  const desktopSource = '// Generated from published Floe standalone.css and Redeven themes; run internal/envapp/ui_src/scripts/buildHostApplicationAppearance.mjs.\n'
    + 'export const floeStandaloneStyleText = ' + JSON.stringify(css) + ';\n';
  return { css, desktopSource, presets: builtInShellThemePresets, defaults: BUILT_IN_SHELL_THEME_DEFAULTS };
}
