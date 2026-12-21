import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import solid from 'vite-plugin-solid';

const desktopDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.resolve(desktopDir, 'src', 'welcome'),
  base: './',
  define: { 'import.meta.env.REDEVEN_DEV_STARTUP': JSON.stringify(process.env.REDEVEN_ASSET_BUILD_PROFILE === 'development') },
  plugins: [solid({ babel: { compact: true } }), tailwindcss()],
  publicDir: false,
  resolve: {
    alias: [
      { find: /^docx-preview$/, replacement: path.resolve(desktopDir, 'node_modules/docx-preview/dist/docx-preview.mjs') },
      { find: /^@silurus\/ooxml\/xlsx$/, replacement: path.resolve(desktopDir, 'node_modules/@silurus/ooxml/dist/xlsx.mjs') },
      { find: /^@floegence\/floe-webapp-core\/(graph|diagrams)\.css$/, replacement: path.resolve(desktopDir, 'node_modules/@floegence/floe-webapp-core/dist/$1.css') },
      { find: /^@floegence\/floe-webapp-core\/(chat|chat-media|code-highlight|diagrams|editor|file-browser|graph|html-preview|icons|layout|loading|markdown|pptx|themes|ui|viewport)$/, replacement: path.resolve(desktopDir, 'node_modules', '@floegence', 'floe-webapp-core', 'dist', '$1.js') },
      { find: /^@floegence\/floe-webapp-core$/, replacement: path.resolve(desktopDir, 'node_modules', '@floegence', 'floe-webapp-core', 'dist', 'index.js') },
      { find: /^lucide-solid$/, replacement: path.resolve(desktopDir, 'node_modules/lucide-solid/dist/esm/lucide-solid.mjs') },
      { find: /^marked$/, replacement: path.resolve(desktopDir, 'node_modules', 'marked', 'lib', 'marked.esm.js') },
      { find: /^thinking-orbs\/engine$/, replacement: path.resolve(desktopDir, 'node_modules', 'thinking-orbs', 'dist', 'engine.es.js') },
    ],
    dedupe: ['solid-js'],
  },
  worker: { format: 'es' },
  build: {
    outDir: path.resolve(desktopDir, 'dist', 'welcome'),
    emptyOutDir: true,
  },
});
