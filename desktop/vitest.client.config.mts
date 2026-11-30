import { defineConfig } from 'vitest/config';
import solid from 'vite-plugin-solid';
import { fileURLToPath } from 'node:url';
const coreDist = fileURLToPath(new URL('./node_modules/@floegence/floe-webapp-core/dist/', import.meta.url));

export default defineConfig({
  server: { fs: { allow: ['..'] } },
  resolve: {
    conditions: ['browser'], dedupe: ['solid-js'],
    alias: [
      { find: /^@noble\/hashes\/(.+)$/, replacement: fileURLToPath(new URL('./node_modules/@noble/hashes/', import.meta.url)) + '$1' },
      { find: /^@floegence\/redevplugin-ui\/(plugin|agent-conversation)$/, replacement: fileURLToPath(new URL('./node_modules/@floegence/redevplugin-ui/dist/', import.meta.url)) + '$1.js' },
      { find: /^@floegence\/redevplugin-ui$/, replacement: fileURLToPath(new URL('./node_modules/@floegence/redevplugin-ui/dist/index.js', import.meta.url)) },
      { find: /^docx-preview$/, replacement: fileURLToPath(new URL('./node_modules/docx-preview/dist/docx-preview.mjs', import.meta.url)) },
      { find: /^@silurus\/ooxml\/xlsx$/, replacement: fileURLToPath(new URL('./node_modules/@silurus/ooxml/dist/xlsx.mjs', import.meta.url)) },
      { find: /^lucide-solid$/, replacement: fileURLToPath(new URL('./node_modules/lucide-solid/dist/source/lucide-solid.jsx', import.meta.url)) },
      { find: /^@floegence\/floe-webapp-core\/(graph|diagrams)\.css$/, replacement: `${coreDist}$1.css` },
      { find: /^@floegence\/floe-webapp-core\/(chat|chat-media|code-highlight|diagrams|editor|file-browser|graph|html-preview|icons|layout|loading|markdown|pptx|themes|ui|viewport)$/, replacement: `${coreDist}$1.js` },
      { find: /^@floegence\/floe-webapp-core$/, replacement: `${coreDist}index.js` },
      { find: /^marked$/, replacement: fileURLToPath(new URL('./node_modules/marked/lib/marked.esm.js', import.meta.url)) },
      { find: /^thinking-orbs\/engine$/, replacement: fileURLToPath(new URL('./node_modules/thinking-orbs/dist/engine.es.js', import.meta.url)) },
    ],
  },
  plugins: [solid({
      // Tests consume generated JavaScript; compact output avoids large pretty-printed intermediates.
      babel: { compact: true }, dev: false, hot: false })],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testSupport/browserLayout.ts'],
    server: { deps: { inline: [/\.css$/] } },
    include: ['src/welcome/**/*.client.test.tsx', '../internal/flower_ui/src/**/*.client.test.ts', '../internal/flower_ui/src/FlowerTurnLauncherPanel.test.tsx'],
    maxWorkers: 1,
  },
});
