import path from 'node:path';
import { realpathSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import solid from 'vite-plugin-solid';
import { createReloadPlaceholderScript } from '@floegence/floe-webapp-core/reload-placeholder';
import { pdfAssetsPlugin } from '@floegence/floe-webapp-core/pdf-assets';

import { REDEVEN_ENV_APP_BASE_PATH } from './src/build/envAppBasePath.ts';

function normalizeBuildModuleId(moduleId: string): string {
  const normalized = moduleId.split('?')[0]!.replaceAll('\\', '/').replace(/^\0/u, 'virtual:');
  const nodeModulesMarker = '/node_modules/';
  const nodeModulesIndex = normalized.lastIndexOf(nodeModulesMarker);
  if (nodeModulesIndex >= 0) return normalized.slice(nodeModulesIndex + nodeModulesMarker.length);
  const relative = path.relative(import.meta.dirname, normalized).replaceAll('\\', '/');
  return relative.startsWith('../') ? normalized : relative;
}

function chunkModuleManifest(): Plugin {
  return {
    name: 'redeven-chunk-module-manifest',
    generateBundle(_options, bundle) {
      const chunks = Object.fromEntries(Object.values(bundle)
        .filter((item) => item.type === 'chunk')
        .map((item) => [item.fileName, {
          imports: item.imports,
          dynamicImports: item.dynamicImports,
          modules: Object.keys(item.modules).map(normalizeBuildModuleId).sort(),
        }]));
      this.emitFile({
        type: 'asset',
        fileName: '.vite/chunk-modules.json',
        source: `${JSON.stringify({ schema_version: 1, chunks }, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  plugins: [{
    name: 'monaco-local-hover-focus',
    enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('/monaco-editor/esm/vs/platform/hover/browser/hover.css')) return;
      const lockedPointer = '.workbench-hover-container:not(:focus-within).locked .workbench-hover-pointer:after';
      const focusedPointer = '.workbench-hover-container:focus-within .workbench-hover-pointer:after';
      if (!source.includes(lockedPointer)) return;
      if (!source.includes(focusedPointer)) throw new Error('Review the Monaco locked hover pointer styles');
      return source.replace(lockedPointer, '.workbench-hover-container.locked .workbench-hover-pointer:after')
        .replace(focusedPointer, `${focusedPointer}, .workbench-hover-container.locked:focus-within .workbench-hover-pointer:after`);
    },
  }, {
    name: 'redeven-document-reload-presentation',
    transformIndexHtml: {
      order: 'pre',
      handler(_html, context) {
        if (path.basename(context.filename) !== 'index.html') return;
        return [{ tag: 'script', injectTo: 'head-prepend', children: createReloadPlaceholderScript({
          storageKey: 'redeven-envapp:reload-layout-v2', scopeStorageKey: 'redeven_env_public_id',
        }) }];
      },
    },
  }, solid({ babel: { compact: true } }), tailwindcss(), chunkModuleManifest(), pdfAssetsPlugin()],
  css: {
    postcss: {
      plugins: [{
        // Tailwind inlines Floe's chat styles. A :focus-within inside :is() before
        // a descendant combinator makes WebKit invalidate the retained canvas.
        postcssPlugin: 'floe-local-chat-focus',
        Rule(rule) {
          if (!/^\.chat-message-item:is\(:hover,\s*:focus-within\) \.chat-message-footer$/.test(rule.selector)) return;
          rule.selector = '.chat-message-item:hover .chat-message-footer, .chat-message-item:focus-within .chat-message-footer';
        },
      }],
    },
  },
  resolve: {
    alias: [
      { find: /^@floegence\/redevplugin-ui\/(plugin|agent-conversation)$/, replacement: path.resolve(import.meta.dirname, 'node_modules/@floegence/redevplugin-ui/dist/$1.js') },
      { find: /^@floegence\/redevplugin-ui$/, replacement: path.resolve(import.meta.dirname, 'node_modules/@floegence/redevplugin-ui/dist/index.js') },
      { find: /^@noble\/hashes\/(.+)$/, replacement: path.resolve(import.meta.dirname, 'node_modules/@noble/hashes/$1') },
      { find: /^docx-preview$/, replacement: path.resolve(import.meta.dirname, 'node_modules/docx-preview/dist/docx-preview.mjs') },
      { find: /^@silurus\/ooxml\/xlsx$/, replacement: path.resolve(import.meta.dirname, 'node_modules/@silurus/ooxml/dist/xlsx.mjs') },
      { find: /^@floegence\/floe-webapp-core\/(graph|diagrams)\.css$/, replacement: path.resolve(import.meta.dirname, 'node_modules/@floegence/floe-webapp-core/dist/$1.css') },
      { find: /^@floegence\/floe-webapp-core\/(chat|chat-media|code-highlight|diagrams|editor|file-browser|graph|html-preview|icons|layout|loading|markdown|pptx|themes|ui|viewport)$/, replacement: path.resolve(import.meta.dirname, 'node_modules/@floegence/floe-webapp-core/dist/$1.js') },
      { find: /^@floegence\/floe-webapp-core$/, replacement: path.resolve(import.meta.dirname, 'node_modules/@floegence/floe-webapp-core/dist/index.js') },
      { find: /^lucide-solid$/, replacement: path.resolve(import.meta.dirname, 'node_modules/lucide-solid/dist/esm/lucide-solid.mjs') },
      { find: /^marked$/, replacement: path.resolve(import.meta.dirname, 'node_modules/marked/lib/marked.esm.js') },
      { find: /^thinking-orbs\/engine$/, replacement: path.resolve(import.meta.dirname, 'node_modules/thinking-orbs/dist/engine.es.js') },
    ],
    dedupe: ['solid-js'],
  },
  optimizeDeps: {
    exclude: [
      '@floegence/floe-webapp-core',
      '@floegence/floe-webapp-core/editor',
      'monaco-editor',
    ],
  },
  // The Env App is served under /_redeven_proxy/env/ by the runtime.
  base: REDEVEN_ENV_APP_BASE_PATH,
  build: {
    target: 'esnext',
    outDir: path.resolve(import.meta.dirname, '../ui/dist/env'),
    emptyOutDir: true,
    manifest: true,
    rolldownOptions: {
      input: { index: path.resolve(import.meta.dirname, 'index.html'), access: path.resolve(import.meta.dirname, 'access.html') },
      output: {
        codeSplitting: { groups: [{ name: 'shell', tags: ['$initial'], entriesAware: true, entriesAwareMergeThreshold: 16 * 1024 }] },
      },
    },
  },
  server: {
    ...(process.env.VITEST ? { fs: { allow: [import.meta.dirname, path.resolve(import.meta.dirname, '../../flower_ui/src/assets'), realpathSync(path.join(import.meta.dirname, 'node_modules')), ...(process.env.FLOEGENCE_TEST_ARTIFACTS ? [path.resolve(process.env.FLOEGENCE_TEST_ARTIFACTS)] : [])] } } : {}),
    host: true,
    port: 8096,
    strictPort: true,
  },
  preview: {
    host: true,
    port: 8096,
    strictPort: true,
  },
  test: {
    // Keep published Solid components in the same DOM runtime and mock graph.
    server: { deps: { inline: [/@floegence\/floe-webapp-core/, /@solid-primitives\/transition-group/] } },
    execArgv: ['--no-experimental-webstorage'],
    environmentOptions: {
      jsdom: { url: 'https://localhost/_redeven_proxy/env/' },
    },
    setupFiles: [path.resolve(import.meta.dirname, 'src/test/vitestDomPlatform.ts')],
  },
  worker: {
    format: 'es',
  },
});
