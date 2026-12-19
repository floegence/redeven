import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createSSHSettingsPreviewServer } from './ssh-settings-preview.mjs';

export async function openWelcomeCardPreview(name) {
  const output = process.env.FLOEGENCE_TEST_REPORTS ?? fileURLToPath(new URL('../dist/' + name + '/', import.meta.url));
  await mkdir(output, { recursive: true });
  const server = await createSSHSettingsPreviewServer(0);
  try {
    await server.watcher.close();
    const browser = process.argv.includes('--webkit') ? await webkit.launch() : await chromium.launch({ chromiumSandbox: true });
    return { output, server, browser };
  } catch (error) {
    await server.close();
    throw error;
  }
}
