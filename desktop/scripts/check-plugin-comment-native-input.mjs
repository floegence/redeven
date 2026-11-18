import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import electron from 'electron';
import { build } from 'esbuild';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../../internal/envapp/ui_src/node_modules/playwright/test.mjs';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';

// node desktop/scripts/check-plugin-comment-native-input.mjs <runtime-bundle> <evidence-directory>
// Requires a macOS desktop with native input permission. No model or user profile is used.
const [bundle, evidence] = process.argv.slice(2);
assert.ok(process.platform === 'darwin' && [bundle, evidence].every(p => p && path.isAbsolute(p)));
const root = path.resolve(import.meta.dirname, '../..');
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 150000 });
await session.run(async () => {
  const work = await session.directory(await mkdtemp(path.join(tmpdir(), 'redeven-native-comment-')));
  const fixture = path.join(work, 'fixture'), home = path.join(work, 'home'), startup = path.join(work, 'startup.json');
  await mkdir(home); await mkdir(evidence, { recursive: true });
  execFileSync('go', ['test', './internal/redevpluginintegration', '-run', '^TestSeedVisualCommentWorkspace$', '-count=1'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, GOWORK: 'off', REDEVEN_VISUAL_COMMENT_FIXTURE: fixture, REDEVEN_TEST_PLUGIN_RUNTIME: path.join(bundle, 'redevplugin-runtime') },
  });
  const runtime = path.join(bundle, 'redeven'), state = path.join(fixture, 'state');
  await session.target(runtime, state);
  const child = await session.spawn(runtime, ['run', '--mode', 'local', '--state-root', state, '--local-ui-bind', '127.0.0.1:0', '--local-ui-protocol', 'http',
    '--permission-policy', 'execute_read_write', '--presentation', 'machine', '--startup-report-file', startup], { env: { ...process.env, HOME: home }, stdio: 'ignore' }, { kind: 'service' });
  await expect.poll(async () => readFile(startup, 'utf8').then(JSON.parse).then(r => r.status).catch(() => undefined), { timeout: 30000 }).toBe('ready');
  const entry = new URL('_redeven_proxy/env/', JSON.parse(await readFile(startup, 'utf8')).local_ui_url);
  await session.port(Number(entry.port));
  entry.searchParams.set('plugin_draft', await readFile(path.join(fixture, 'draft-id'), 'utf8'));
  const native = path.join(work, 'mouse'), preload = path.join(work, 'preload.cjs'), main = path.join(work, 'main.cjs');
  execFileSync('swiftc', [path.join(import.meta.dirname, 'fixtures/comment-native-drag.swift'), '-o', native]);
  const compile = (contents, outfile) => build({ stdin: { contents, resolveDir: root }, outfile, bundle: true, format: 'cjs', platform: 'node', external: ['electron'] });
  await compile(`import {contextBridge,ipcRenderer} from 'electron';contextBridge.exposeInMainWorld('redevenDesktopShell',{captureScreenshot:request=>ipcRenderer.invoke('capture',request)});`, preload);
  await compile(`import {app,BrowserWindow,ipcMain} from 'electron';import {captureManualPage} from './desktop/src/main/manualScreenshot.ts';
    app.setPath('userData',${JSON.stringify(path.join(work,'profile'))});app.commandLine.appendSwitch('use-mock-keychain');app.commandLine.appendSwitch('password-store','basic');
    app.whenReady().then(()=>{const w=new BrowserWindow({width:1507,height:966,useContentSize:true,webPreferences:{preload:${JSON.stringify(preload)},sandbox:true}});
    ipcMain.handle('capture',(e,r)=>captureManualPage(e,r,()=>e.sender===w.webContents&&e.sender.getURL()===${JSON.stringify(entry.href)}));w.loadURL('about:blank')});`, main);
  const app = await session.launchElectron(_electron, { executablePath: electron, args: [main], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } });
  const page = await app.firstWindow();
  page.on('dialog', dialog => void dialog.accept().catch(() => {})); // Electron may already have dismissed beforeunload.
  await page.context().addInitScript(() => { if (self === top && location.protocol === 'http:') localStorage.setItem('redeven_ui_language_preference', 'en-US'); });
  await page.goto(entry.href); await page.frameLocator('.plugin-creation-preview-content iframe').locator('main').waitFor();
  const splitter = page.locator('[data-plugin-conversation-resizer]');
  const splitterBox = await splitter.boundingBox(); await page.mouse.move(splitterBox.x + 2, splitterBox.y + 45); await page.mouse.down(); await page.mouse.move(570, splitterBox.y + 45); await page.mouse.up();
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  const content = await app.evaluate(({BrowserWindow}) => { const w = BrowserWindow.getAllWindows()[0]; w.focus(); return w.getContentBounds(); });
  const box = await page.locator('.plugin-creation-preview-content iframe').boundingBox(), canvas = page.locator('.plugin-comment-frozen-canvas svg');
  const rectangles = [[.15,.20,.49,.40],[.11,.45,.34,.61],[.13,.52,.47,.69],[.23,.51,.53,.66],[.32,.49,.59,.66],[.24,.65,.38,.80]];
  const geometry = () => canvas.evaluate(svg => Array.from(svg.querySelectorAll('[data-annotation-index]'), group => {
    const rect = group.querySelector('rect:not([data-annotation-marker])'), view = svg.viewBox.baseVal;
    return ['x','y','width','height'].map((key,i) => Number(rect.getAttribute(key)) / (i % 2 ? view.height : view.width));
  }));
  const markers = canvas.locator('[data-annotation-index]');
  for (const [i, stroke] of rectangles.entries()) {
    const coords = stroke.map((n,axis) => Math.round(axis % 2 ? content.y + box.y + n * box.height : content.x + box.x + n * box.width));
    execFileSync(native, [String(app.process().pid), ...coords.map(String)]);
    await expect(markers).toHaveCount(i + 1);
    if (!i) {
      const card = page.locator('.plugin-snapshot-comment'); await expect(card.locator('.plugin-comment-attachment img')).toBeVisible();
      await expect.poll(async () => { const c = await card.boundingBox(); return c.x >= box.x && c.x + c.width <= box.x + box.width; }).toBe(true);
      await page.screenshot({ path: path.join(evidence, 'anchored-card.png') });
    }
  }
  const saved = await geometry();
  rectangles.forEach(([x,y,ex,ey],i) => [x,y,ex-x,ey-y].forEach((n,axis) => assert.ok(Math.abs(saved[i][axis]-n) * (axis % 2 ? box.height : box.width) < 2)));
  await page.keyboard.press('Meta+z'); await expect(markers).toHaveCount(5);
  await page.keyboard.press('Meta+Shift+z'); await expect(markers).toHaveCount(6);
  await expect(page.locator('[data-plugin-creation-workspace]')).toHaveAttribute('data-comment-saved','true');
  await page.screenshot({ path: path.join(evidence, 'six-regions.png') }); await page.reload();
  await page.getByRole('button', { name: /Resume comments/ }).click(); await expect(markers).toHaveCount(6); assert.deepEqual(await geometry(), saved);
  await writeFile(path.join(evidence,'report.json'), JSON.stringify({ passed:true, input:'macOS CoreGraphics mouse, Electron native capture, full Env App, synthetic board', preview:box, normalizedRectangles:saved, undoRedo:true, retainedAfterReload:true },null,2));
  await page.keyboard.press('Escape'); await expect(markers).toHaveCount(0);
  // Keep the inspector alive for the supervisor's graceful quit while retiring
  // the product window, which owns a beforeunload guard for editable drafts.
  await app.evaluate(({ BrowserWindow }) => {
    const product = BrowserWindow.getAllWindows()[0];
    new BrowserWindow({ show: false }); product.destroy();
  });
  await session.closeElectron(app); await session.stopProcess(child);
});
