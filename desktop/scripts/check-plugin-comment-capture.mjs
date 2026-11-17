import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { PNG } from '../../internal/envapp/ui_src/node_modules/pngjs/lib/png.js';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const output = process.argv[2];
assert.ok(output, 'Pass an evidence directory');
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 120000 });
await session.run(async () => {
  await mkdir(output, { recursive: true });
  const temporary = await session.directory(await mkdtemp(path.join(tmpdir(), 'redeven-comment-capture-')));
  const capture = path.join(root, 'desktop/src/main/manualScreenshot.ts');
  const ipc = path.join(root, 'desktop/src/shared/manualScreenshotIPC.ts');
  const preload = path.join(root, 'desktop/src/preload/desktopShell.ts');
  const browser = path.join(temporary, 'capture.js');
  await build({ entryPoints: [path.join(root, 'internal/flower_ui/src/manualScreenshot.ts')], outfile: browser, bundle: true, format: 'iife', globalName: 'manualCapture', platform: 'browser' });
  await build({ stdin: { contents: `import { bootstrapDesktopShellBridge } from ${JSON.stringify(preload)}; bootstrapDesktopShellBridge();`, resolveDir: root }, outfile: path.join(temporary, 'preload.cjs'), bundle: true, format: 'cjs', platform: 'node', external: ['electron'] });
  const scene = '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}canvas{width:100%;height:100%}</style><canvas></canvas><script>const c=document.querySelector("canvas"),g=c.getContext("webgl");let n=0;function draw(){c.width=innerWidth;c.height=innerHeight;g.clearColor(.1,.2,.3,1);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.SCISSOR_TEST);g.scissor(20+(n++%80),60,80,80);g.clearColor(1,.65,.1,1);g.clear(g.COLOR_BUFFER_BIT);g.disable(g.SCISSOR_TEST);window.framesDrawn=n;requestAnimationFrame(draw)}draw()</script>';
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', request.url === '/capture.js' ? 'text/javascript' : 'text/html');
    if (request.url === '/capture.js') { response.end(await readFile(browser)); return; }
    if (request.url === '/scene') { response.end(scene); return; }
    response.end(`<style>body{margin:0;background:#fff}iframe{position:absolute;left:100px;top:80px;width:640px;height:400px;border:0}.floe-prompt-card-positioner{position:absolute;left:200px;top:160px;background:red;width:200px;height:160px}[data-flower-capture-exclude]{position:absolute;left:440px;top:220px;background:magenta;width:200px;height:160px}.floe-floating-menu{transition:opacity 2s;position:absolute;left:500px;top:100px;background:red;width:160px;height:80px}</style><iframe sandbox="allow-scripts" src="/scene"></iframe><div class="floe-prompt-card-positioner">Comment</div><div data-flower-capture-exclude>Selection and frozen review overlay</div><div class="floe-floating-menu" aria-hidden="true">Exiting menu</div><div data-floe-dialog-overlay-root style="position:absolute;inset:0;background:red"><div data-flower-capture-exclude>Screenshot review</div></div><script src="/capture.js"></script>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await session.port(server.address().port);
  await session.defer('capture fixture server', async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const entry = `http://127.0.0.1:${server.address().port}/_redeven_proxy/env/`;
  const main = path.join(temporary, 'main.cjs');
  await build({ stdin: { contents: `
    import { app, BrowserWindow, ipcMain } from 'electron';
    import { captureManualPage, isSessionRootScreenshotURL } from ${JSON.stringify(capture)};
    import { MANUAL_SCREENSHOT_CHANNEL } from ${JSON.stringify(ipc)};
    app.setPath('userData', ${JSON.stringify(path.join(temporary, 'profile'))});
    app.commandLine.appendSwitch('use-mock-keychain'); app.commandLine.appendSwitch('password-store', 'basic');
    void (async () => { await app.whenReady();
    const entry = ${JSON.stringify(entry)};
    const win = new BrowserWindow({ width: 1000, height: 720, show: true, webPreferences: { preload: ${JSON.stringify(path.join(temporary, 'preload.cjs'))}, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    ipcMain.handle(MANUAL_SCREENSHOT_CHANNEL, (event, request) => captureManualPage(event, request, () => event.sender === win.webContents && isSessionRootScreenshotURL(event.sender.getURL(), entry)));
    await win.loadURL(entry); })();
  `, resolveDir: root }, outfile: main, bundle: true, format: 'cjs', platform: 'node', external: ['electron'] });
  const application = await session.launchElectron(_electron, { executablePath: electron, args: [main], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } });
  const page = await application.firstWindow();
  await page.waitForFunction(() => window.redevenDesktopShell?.captureScreenshot && window.manualCapture && document.querySelector('iframe')?.contentWindow);
  await page.frameLocator('iframe').locator('canvas').waitFor();
  const sceneElement = await page.locator('iframe').elementHandle();
  const sceneFrame = await sceneElement.contentFrame();
  assert.ok(sceneFrame, 'The owned preview frame is available');
  await sceneFrame.waitForFunction(() => window.framesDrawn > 2);
  const result = await page.evaluate(async () => {
    history.pushState(null, '', '?plugin_draft=visual-comment#preview');
    const element = document.querySelector('iframe');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const image = await window.manualCapture.captureManualScreenshot({ element, valid: () => true }, new AbortController().signal, window.redevenDesktopShell.captureScreenshot);
    const bytes = [...new Uint8Array(await image.arrayBuffer())];
    const rejected = await window.redevenDesktopShell.captureScreenshot({ url: location.origin + '/other', region: { x: 100, y: 80, width: 640, height: 400 } }).then(() => false, () => true);
    return { bytes, url: location.href, rejected, restored: [...document.querySelectorAll('.floe-prompt-card-positioner, [data-flower-capture-exclude]')].every(element => getComputedStyle(element).opacity === '1') };
  });
  assert.ok(result.url.includes('plugin_draft=visual-comment'));
  assert.equal(result.rejected, true); assert.equal(result.restored, true);
  const pixels = PNG.sync.read(Buffer.from(result.bytes));
  assert.equal(pixels.width / pixels.height, 640 / 400);
  let orange = 0, blue = 0, red = 0, magenta = 0;
  for (let i = 0; i < pixels.data.length; i += 4) {
    const [r, g, b] = pixels.data.subarray(i, i + 3);
    // Native PNGs retain the display color profile; identify the orange region
    // without assuming the browser screenshot's untagged sRGB channel values.
    if (r > 200 && g > 120 && g < 210 && b < 100 && r - b > 100) orange++;
    if (r < 60 && g > 30 && g < 90 && b > 60 && b < 120) blue++;
    if (r > 200 && g < 50 && b < 50) red++;
    if (r > 200 && g < 50 && b > 200) magenta++;
  }
  await writeFile(path.join(output, 'native-capture.png'), Buffer.from(result.bytes));
  console.log(JSON.stringify({ width: pixels.width, height: pixels.height, orange, blue, red, magenta }));
  assert.ok(orange > 1000 && blue > pixels.width * pixels.height * .8, 'Native compositor captures the sandboxed animated WebGL frame');
  assert.equal(red, 0, 'Comment chrome is excluded from the captured attachment');
  assert.equal(magenta, 0, 'Selection and frozen review overlays are excluded from the captured attachment');
  await writeFile(path.join(output, 'native-capture.json'), JSON.stringify({ route: 'plugin_draft', width: pixels.width, height: pixels.height, orange, blue, chromeExcluded: true, mismatchedURLRejected: result.rejected }, null, 2));
  await session.closeElectron(application);
});
