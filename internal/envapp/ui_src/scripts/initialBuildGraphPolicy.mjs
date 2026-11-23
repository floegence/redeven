const allowedFloetermInitialModules = new Set([
  '@floegence/floeterm-terminal-web/dist/entries/sessions.js',
  '@floegence/floeterm-terminal-web/dist/sessions/TerminalExecutionContextMetadata.js',
  '@floegence/floeterm-terminal-web/dist/sessions/TerminalForegroundCommandMetadata.js',
  '@floegence/floeterm-terminal-web/dist/sessions/TerminalSessionsCoordinator.js',
  '@floegence/floeterm-terminal-web/dist/utils/logger.js',
]);

const viteContentHashPattern = /-[A-Za-z0-9_-]{8}(?=\.[A-Za-z0-9]+$)/u;

export function findForbiddenInitialAssetNames(assets, forbiddenNames) {
  const semanticAssetNames = assets.map((asset) => (
    asset.replace(viteContentHashPattern, '').toLowerCase()
  ));
  return forbiddenNames.filter((name) => (
    semanticAssetNames.some((asset) => asset.includes(name.toLowerCase()))
  ));
}

const maxInitialJavascriptBytes = 602 * 1024;
const maxCriticalCssBytes = 500 * 1024;

export function initialBuildSizeFailures(javascriptBytes, cssBytes) {
  const failures = [];
  if (javascriptBytes > maxInitialJavascriptBytes) failures.push(`initial JS ${javascriptBytes} > ${maxInitialJavascriptBytes}`);
  if (cssBytes > maxCriticalCssBytes) failures.push(`critical CSS ${cssBytes} > ${maxCriticalCssBytes}`);
  return failures;
}

function isForbiddenInitialModule(moduleId) {
  if (['PluginCenterView.tsx', 'PluginCreationWorkspace.tsx', 'PluginPageViewport.tsx', 'PluginCreationCanvasBackground.tsx', 'PluginDraftLibrary.tsx'].some(page =>
    moduleId.endsWith(`/src/ui/plugins/${page}`))) return true;
  if (moduleId.startsWith('@floegence/floebrowser/dist/viewer/')) return true;
  if (moduleId === '@floegence/floe-webapp-core/dist/pptx.js'
      || moduleId.startsWith('@aiden0z/pptx-renderer/')
      || moduleId.includes('/@aiden0z/pptx-renderer/')) return true;
  if (['FlowerSurface.tsx', 'FlowerInputChoices.tsx', 'SubagentDetailWindow.tsx', 'FlowerComputerStage.tsx', 'settings/FlowerSettingsSurface.tsx']
    .some((panel) => moduleId.endsWith(`/internal/flower_ui/src/${panel}`))) return true;
  if (moduleId === '@floegence/floe-webapp-boot'
      || moduleId.startsWith('@floegence/floe-webapp-boot/')) {
    return true;
  }
  if (moduleId === '@floegence/flowersec-core/dist/browser/connectSession.js') {
    return true;
  }
  if (moduleId.startsWith('@floegence/floeterm-terminal-web/')) {
    return !allowedFloetermInitialModules.has(moduleId);
  }
  return moduleId === 'ghostty-web'
    || moduleId.startsWith('ghostty-web/')
    || moduleId === '@floegence/beamterm-renderer'
    || moduleId.startsWith('@floegence/beamterm-renderer/')
    || moduleId === '@beamterm/renderer'
    || moduleId.startsWith('@beamterm/renderer/');
}

export function analyzeInitialBuildGraph(manifest, chunkModules, entryKey = 'index.html') {
  if (manifest[entryKey]?.isEntry !== true) throw new Error(`Vite manifest does not contain an entry chunk: ${entryKey}`);

  const visited = new Set();
  const paths = new Map();
  paths.set(entryKey, [entryKey]);
  const queue = [entryKey];
  while (queue.length > 0) {
    const key = queue.shift();
    if (visited.has(key)) continue;
    const item = manifest[key];
    if (!item || typeof item.file !== 'string') {
      throw new Error(`Vite manifest entry is missing or invalid: ${key}`);
    }
    visited.add(key);
    for (const importedKey of item.imports ?? []) {
      if (!manifest[importedKey]) {
        throw new Error(`Vite manifest import is missing: ${key} -> ${importedKey}`);
      }
      if (!paths.has(importedKey)) {
        paths.set(importedKey, [...(paths.get(key) ?? [key]), importedKey]);
      }
      queue.push(importedKey);
    }
  }

  const javascriptAssets = new Set();
  const cssAssets = new Set();
  const forbiddenModules = [];
  // Provider defaults belong to the Runtime, including for lazy settings panels.
  for (const [asset, chunk] of Object.entries(chunkModules.chunks ?? {})) {
    for (const moduleId of chunk.modules ?? []) {
      if (/(?:^|\/)internal\/config\/model_catalog\.(generated|legacy)\.json$/u.test(moduleId)) {
        forbiddenModules.push({ asset, moduleId, path: [asset] });
      }
    }
  }
  for (const key of visited) {
    const item = manifest[key];
    javascriptAssets.add(item.file);
    for (const css of item.css ?? []) cssAssets.add(css);

    const chunk = chunkModules.chunks?.[item.file];
    if (!chunk || !Array.isArray(chunk.modules)) {
      throw new Error(`Chunk module manifest is missing the initial asset: ${item.file}`);
    }
    for (const moduleId of chunk.modules) {
      if (!isForbiddenInitialModule(moduleId)) continue;
      forbiddenModules.push({
        asset: item.file,
        moduleId,
        path: (paths.get(key) ?? [key]).map((pathKey) => manifest[pathKey]?.file ?? pathKey),
      });
    }
  }

  return {
    javascriptAssets: [...javascriptAssets],
    cssAssets: [...cssAssets],
    forbiddenModules,
  };
}
