import path from 'node:path';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import tailwindcss from '@tailwindcss/vite';
import base from './vite.config';

export default defineConfig({
  plugins: [solid({ babel: { compact: true } }), tailwindcss()],
  resolve: base.resolve,
  base: './',
  build: {
    target: 'esnext',
    outDir: path.resolve(import.meta.dirname, '../../plugin_flower_ui/dist'),
    emptyOutDir: true,
    cssCodeSplit: false,
    // All styles are installed in the SDK's ShadowRoot before mount. Lazy
    // feature modules must never inject their CSS into the plugin document.
    lib: { entry: path.resolve(import.meta.dirname, '../../plugin_flower_ui/view.tsx'), formats: ['es'], fileName: () => 'view.js', cssFileName: 'view' },
    assetsInlineLimit: 0,
    rolldownOptions: { output: { assetFileNames: 'assets/[name]-[hash][extname]', chunkFileNames: 'assets/[name]-[hash].js' } },
  },
});
