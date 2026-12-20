import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findUnapprovedWasmAssets } from './packagedWasmPolicy.mjs';

import {
  analyzeInitialBuildGraph,
  findForbiddenInitialAssetNames,
  initialBuildSizeFailures,
} from './initialBuildGraphPolicy.mjs';

const entry = (file, options = {}) => ({ file, isEntry: true, ...options });
const chunk = (modules) => ({ modules });

test('preserves the full critical CSS allowance independently of initial JavaScript', () => {
  const javascript = 616 * 1024;
  const css = 500 * 1024;
  assert.deepEqual(initialBuildSizeFailures(javascript, css), []);
  assert.deepEqual(initialBuildSizeFailures(javascript, css + 1), ['critical CSS 512001 > 512000']);
  assert.deepEqual(initialBuildSizeFailures(javascript + 1, css), ['initial JS 630785 > 630784']);
});

test('accepts only content-hashed graph, IronCalc and XLSX assets matching their published bytes', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'redeven-approved-wasm-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const published = async (entry, file) => readFile(path.join(path.dirname(fileURLToPath(import.meta.resolve(entry))), file));
  const graph = await published('@floegence/floe-webapp-core/graph', 'libavoid.wasm');
  const iron = await published('@ironcalc/wasm', 'wasm_bg.wasm');
  await writeFile(path.join(directory, 'wasm_bg-abcdefgh.wasm'), iron);
  const xlsx = await published('@silurus/ooxml/xlsx', 'xlsx_parser_bg.wasm');
  await writeFile(path.join(directory, 'libavoid-ABCDEFGH.wasm'), graph);
  await writeFile(path.join(directory, 'xlsx_parser_bg-12345678.wasm'), xlsx);
  assert.deepEqual(await findUnapprovedWasmAssets(directory), []);
  await writeFile(path.join(directory, 'xlsx_parser_bg-12345678.wasm'), graph);
  await writeFile(path.join(directory, 'wasm_bg-abcdefgh.wasm'), graph);
  await writeFile(path.join(directory, 'terminal-ABCDEFGH.wasm'), xlsx);
  await writeFile(path.join(directory, 'xlsx_parser_bg.wasm'), xlsx);
  assert.deepEqual(await findUnapprovedWasmAssets(directory), [
    'terminal-ABCDEFGH.wasm', 'wasm_bg-abcdefgh.wasm', 'xlsx_parser_bg-12345678.wasm', 'xlsx_parser_bg.wasm',
  ]);
});

test('measures each document with all its static shared imports and its own CSS', () => {
  const manifest = {
    'index.html': entry('assets/index.js', { imports: ['shared'], css: ['assets/shell.css'] }),
    'access.html': entry('assets/access.js', { imports: ['shared'], css: ['assets/access.css'] }),
    shared: { file: 'assets/shared.js', css: ['assets/shared.css'] },
  };
  const modules = { chunks: {
    'assets/index.js': chunk(['src/index.ts']),
    'assets/access.js': chunk(['src/access.ts']),
    'assets/shared.js': chunk(['ghostty-web/dist/index.js']),
  } };
  for (const document of ['index', 'access']) {
    const graph = analyzeInitialBuildGraph(manifest, modules, `${document}.html`);
    assert.deepEqual(graph.javascriptAssets, [`assets/${document}.js`, 'assets/shared.js']);
    assert.deepEqual(graph.cssAssets, [`assets/${document === 'index' ? 'shell' : 'access'}.css`, 'assets/shared.css']);
    assert.equal(graph.forbiddenModules.length, 1, 'Each document independently enforces forbidden shared modules');
  }
  assert.throws(() => analyzeInitialBuildGraph(manifest, modules, 'missing.html'), /does not contain an entry chunk/u);
});

test('allows the lightweight sessions facade while ignoring dynamic terminal imports', () => {
  const result = analyzeInitialBuildGraph({
    'index.html': entry('assets/index.js', {
      imports: ['sessions.ts'],
      dynamicImports: ['terminal.ts'],
      css: ['assets/index.css'],
    }),
    'sessions.ts': { file: 'assets/sessions.js' },
    'terminal.ts': { file: 'assets/terminal.js' },
  }, {
    chunks: {
      'assets/index.js': chunk(['src/index.ts']),
      'assets/sessions.js': chunk([
        '@floegence/floeterm-terminal-web/dist/entries/sessions.js',
        '@floegence/floeterm-terminal-web/dist/sessions/TerminalSessionsCoordinator.js',
        '@floegence/floeterm-terminal-web/dist/sessions/TerminalExecutionContextMetadata.js',
        '@floegence/floeterm-terminal-web/dist/sessions/TerminalForegroundCommandMetadata.js',
        '@floegence/floeterm-terminal-web/dist/utils/logger.js',
      ]),
      'assets/terminal.js': chunk([
        '@floegence/floeterm-terminal-web/dist/core/TerminalCore.js',
        'ghostty-web/dist/index.js',
      ]),
    },
  });

  assert.deepEqual(result.javascriptAssets.sort(), ['assets/index.js', 'assets/sessions.js']);
  assert.deepEqual(result.cssAssets, ['assets/index.css']);
  assert.deepEqual(result.forbiddenModules, []);
});

test('rejects terminal runtime modules hidden in a static shared chunk', () => {
  const result = analyzeInitialBuildGraph({
    'index.html': entry('assets/index.js', { imports: ['shared.ts'] }),
    'shared.ts': { file: 'assets/dist-a1.js', imports: ['index.html'] },
  }, {
    chunks: {
      'assets/index.js': chunk(['src/index.ts']),
      'assets/dist-a1.js': chunk([
        '@floegence/floeterm-terminal-web/dist/index.js',
        '@floegence/beamterm-renderer',
        '@floegence/beamterm-renderer/dist/index.js',
        '@beamterm/renderer/dist/index.js',
        'ghostty-web/dist/index.js',
      ]),
    },
  });

  assert.equal(result.javascriptAssets.length, 2);
  assert.deepEqual(result.forbiddenModules.map((item) => item.moduleId), [
    '@floegence/floeterm-terminal-web/dist/index.js',
    '@floegence/beamterm-renderer',
    '@floegence/beamterm-renderer/dist/index.js',
    '@beamterm/renderer/dist/index.js',
    'ghostty-web/dist/index.js',
  ]);
  assert.deepEqual(result.forbiddenModules[0]?.path, ['assets/index.js', 'assets/dist-a1.js']);
});

test('rejects Floe acquisition and Flowersec connection runtime modules on the initial graph', () => {
  const result = analyzeInitialBuildGraph({
    'index.html': entry('assets/index.js', { imports: ['connection.ts'] }),
    'connection.ts': { file: 'assets/connection.js' },
  }, {
    chunks: {
      'assets/index.js': chunk(['src/index.ts']),
      'assets/connection.js': chunk([
        '@floegence/floe-webapp-boot/dist/acquisition.js',
        '@floegence/floe-webapp-boot/dist/artifact-source.js',
        '@floegence/flowersec-core/dist/browser/connectSession.js',
      ]),
    },
  });

  assert.deepEqual(result.forbiddenModules.map((item) => item.moduleId), [
    '@floegence/floe-webapp-boot/dist/acquisition.js',
    '@floegence/floe-webapp-boot/dist/artifact-source.js',
    '@floegence/flowersec-core/dist/browser/connectSession.js',
  ]);
});

test('fails closed when a static manifest edge is missing', () => {
  assert.throws(() => analyzeInitialBuildGraph({
    'index.html': entry('assets/index.js', { imports: ['missing.ts'] }),
  }, {
    chunks: { 'assets/index.js': chunk(['src/index.ts']) },
  }), /manifest import is missing/u);
});

test('rejects the retired browser viewer from every initial document', () => {
  const moduleID = '@floegence/floebrowser/dist/viewer/browser.js';
  const chunks = { chunks: { 'assets/index.js': chunk(['src/index.ts', moduleID]) } };
  const manifest = {
    'index.html': entry('assets/index.js'),
  };
  assert.deepEqual(analyzeInitialBuildGraph(manifest, chunks).forbiddenModules.map(item => item.moduleId), [moduleID]);
});

test('rejects bundled backend model defaults even behind a dynamic settings boundary', () => {
  const catalog = '/workspace/redeven/internal/config/model_catalog.generated.json';
  const chunks = { chunks: { 'assets/index.js': chunk(['src/index.ts']), 'assets/models.js': chunk([catalog]) } };
  const manifest = {
    'index.html': entry('assets/index.js', { dynamicImports: ['models.ts'] }),
    'models.ts': { file: 'assets/models.js' },
  };
  assert.deepEqual(analyzeInitialBuildGraph(manifest, chunks).forbiddenModules.map(item => item.moduleId), [catalog]);
  manifest['index.html'].imports = ['models.ts'];
  const result = analyzeInitialBuildGraph(manifest, chunks);
  assert.deepEqual(result.forbiddenModules.map((item) => item.moduleId), [catalog]);
});

test('ignores forbidden words that occur only inside Vite content hashes', () => {
  assert.deepEqual(findForbiddenInitialAssetNames(
    ['assets/index-Biuxjpdf.js', 'assets/index-DDO0JaUN.css'],
    ['pdf'],
  ), []);
});

test('rejects forbidden semantic asset names before Vite content hashes', () => {
  assert.deepEqual(findForbiddenInitialAssetNames([
    'assets/pdf.worker.min-CLrFZWeq.mjs',
    'assets/markdown-BYOwaDjH.js',
    'assets/flower-feature-BYroGOxD.css',
  ], ['pdf', 'markdown', 'flower-feature']), [
    'pdf',
    'markdown',
    'flower-feature',
  ]);
});

test('keeps the Redi surface and optional panels out of the initial load', () => {
  for (const panel of ['FlowerSurface.tsx', 'FlowerInputChoices.tsx', 'SubagentDetailWindow.tsx', 'FlowerComputerStage.tsx', 'settings/FlowerSettingsSurface.tsx']) {
    const moduleID = `/workspace/redeven/internal/flower_ui/src/${panel}`;
    const chunks = { chunks: { 'assets/index.js': chunk(['src/index.ts']), 'assets/panel.js': chunk([moduleID]) } };
    const manifest = { 'index.html': entry('assets/index.js', { dynamicImports: ['panel.ts'] }), 'panel.ts': { file: 'assets/panel.js' } };
    assert.deepEqual(analyzeInitialBuildGraph(manifest, chunks).forbiddenModules, []);
    manifest['index.html'].imports = ['panel.ts'];
    assert.equal(analyzeInitialBuildGraph(manifest, chunks).forbiddenModules.length, 1);
  }
});


test('keeps the presentation engine out of every initial chunk', () => {
  const result = analyzeInitialBuildGraph({
    'index.html': entry('assets/index.js', { imports: ['shared'] }),
    shared: { file: 'assets/shared.js' },
  }, { chunks: {
    'assets/index.js': chunk(['src/index.ts']),
    'assets/shared.js': chunk(['@floegence/floe-webapp-core/dist/pptx.js', '@aiden0z/pptx-renderer/dist/aiden0z-pptx-renderer.browser.es.js']),
  } });
  assert.equal(result.forbiddenModules.length, 2);
});


test('loads app management surfaces only through dynamic navigation', () => {
  for (const page of ['apps/AppCenterView.tsx', 'apps/AppCreationWorkspace.tsx', 'apps/AppPageViewport.tsx', 'apps/AppCreationCanvasBackground.tsx', 'apps/AppDraftLibrary.tsx']) {
    const module = '/workspace/redeven/internal/envapp/ui_src/src/ui/' + page;
    const manifest = {
      'index.html': entry('assets/index.js', { dynamicImports: ['creation'] }),
      creation: { file: 'assets/creation.js' },
    };
    const modules = { chunks: { 'assets/index.js': chunk(['src/index.ts']), 'assets/creation.js': chunk([module]) } };
    assert.deepEqual(analyzeInitialBuildGraph(manifest, modules).forbiddenModules, []);
    manifest['index.html'].imports = ['creation'];
    assert.deepEqual(analyzeInitialBuildGraph(manifest, modules).forbiddenModules.map(value => value.moduleId), [module]);
  }
});
