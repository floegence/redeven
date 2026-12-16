import { createServer } from 'vite';
import solid from 'vite-plugin-solid';
import { pdfAssetsPlugin } from '@floegence/floe-webapp-core/pdf-assets';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import net from 'node:net';
import welcomeConfig from '../vite.welcome.config.mjs';

export async function createSSHSettingsPreviewServer(port, entries) {
  // Vite treats zero as its default port; choose an isolated port explicitly.
  if (port === 0) {
    const probe = net.createServer();
    await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
    port = probe.address().port;
    await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  }
  const cacheDir = await mkdtemp(join(tmpdir(), 'redeven-settings-preview-'));
  const server = await createServer({
    cacheDir,
    configFile: false,
    root: fileURLToPath(new URL('./fixtures/', import.meta.url)),
    plugins: [solid(), tailwindcss(), pdfAssetsPlugin()],
    resolve: welcomeConfig.resolve,
    // IMPORTANT: Use the published worker/assets contract even on a cold cache.
    // Dependency prebundling must not treat Monaco ?worker imports as files.
    optimizeDeps: {
      ...(entries ? { entries } : {}),
      exclude: ['@floegence/floe-webapp-core', '@floegence/floe-webapp-core/editor', 'monaco-editor'],
      rolldownOptions: { transform: { jsx: 'preserve' } },
    },
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      // The dependency store may live outside the checkout. Serve only the
      // published font files the Welcome stylesheet imports from there.
      fs: { allow: [
        fileURLToPath(new URL('../../', import.meta.url)),
        await realpath(fileURLToPath(new URL('../node_modules/@fontsource-variable/inter/files/', import.meta.url))),
      ] },
    },
  });
  const close = server.close.bind(server);
  server.close = async () => { try { await close(); } finally { await rm(cacheDir, { recursive: true, force: true }); } };
  try { await server.listen(); } catch (error) { await server.close(); throw error; }
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createSSHSettingsPreviewServer(Number(process.env.REDEVEN_SSH_PREVIEW_PORT || 43817));
  server.printUrls();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => {
      await server.close();
      process.exit(0);
    });
  }
}
