import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createDesktopTestSession, bounded } from '../../scripts/desktop_test_session.mjs';

const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 360000 });
await session.run(async () => {
  const bundle = process.env.REDEVEN_DESKTOP_BUNDLE_OUTPUT_DIR;
  assert(bundle && path.isAbsolute(bundle));
  const state = await session.directory(await mkdtemp(path.join(tmpdir(), 'viewer-')));
  await session.target(path.join(bundle, 'redeven'), state);
  const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
  // Keep the native host registration and staged extension inside this session.
  const home = path.join(state, 'home');
  await mkdir(home, { mode: 0o700 });
  const app = await session.launchElectron(_electron, {
    executablePath: electron,
    chromiumSandbox: true,
    args: [path.resolve('.'), '--user-data-dir=' + state + '/profile'],
    env: {
      ...process.env,
      HOME: home,
      ELECTRON_RUN_AS_NODE: undefined,
      REDEVEN_STATE_ROOT: state,
      REDEVEN_DESKTOP_USER_DATA_ROOT: state + '/profile',
      REDEVEN_DESKTOP_CACHE_ROOT: state + '/cache',
      REDEVEN_DESKTOP_TEMP_ROOT: state + '/temp',
      REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1',
      REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0',
      REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0',
      REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT: bundle,
      REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version,
      REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit,
    },
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() => Boolean(window.redevenDesktopLauncher && window.redevenDesktopSettings));
  await bounded(async () => {
    while (!(await page.evaluate(() => window.redevenDesktopSettings.requestRuntimeFlower({
      method: 'GET', path: '/_redeven_proxy/api/ai/threads',
    }))).ok) await new Promise(resolve => setTimeout(resolve, 100));
  }, 30000, 'Runtime ready');
  const { qualifyViewer } = await import('../../internal/envapp/ui_src/scripts/checkDesktopComputerViewer.mjs');
  await qualifyViewer(page, { home });
  await session.closeElectron(app);
});
