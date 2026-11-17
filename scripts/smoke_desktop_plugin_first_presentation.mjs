import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// Acceptance observes the real isolated plugin from the browser driver. Product
// code never reads its DOM or substitutes its resources. Restoration cases hold
// one original bridge request in the test driver, then deliver it unchanged to
// the real Host/Worker; session HTTP travels over the encrypted carrier.
export async function verifyPluginFirstPresentation(page, reportRoot) {
  const cases = [];
  const definitions = [
    { name: 'Weather', method: 'weather.state.load', root: '.weather-app', ready: '#weather-query' },
    { name: 'Mind Map', method: 'mindmap.workspace.load', root: '.mind-map-app', ready: '.mind-map-app:not(.is-starting) canvas' },
  ];
  const switchMode = async name => {
    await page.getByRole('tab', { name, exact: true }).filter({ visible: true }).evaluate(node => node.click());
    await page.getByRole('tab', { name, exact: true, selected: true }).filter({ visible: true }).waitFor();
  };
  const selector = '[data-redeven-plugin-activity-window="true"]';
  const theme = await page.evaluate(() => window.redevenDesktopTheme.getSnapshot().source);
  const network = await page.context().newCDPSession(page);
  await network.send('Network.enable');
  await network.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.context().addInitScript(() => {
    window.__pluginPresentationFrames = [];
    const sample = () => {
      const app = document.querySelector('.weather-app, .mind-map-app');
      if (app && window.__pluginPresentationFrames.length < 600) {
        const rect = app.getBoundingClientRect();
        window.__pluginPresentationFrames.push({
          time: Date.now(), dark: document.documentElement.classList.contains('dark'),
          starting: app.classList.contains('weather-starting') || app.classList.contains('is-starting'),
          x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          content: Array.from(app.querySelectorAll('.onboarding, .forecast-dashboard, .document-sidebar, canvas')).map(node => {
            const bounds = node.getBoundingClientRect();
            return { tag: node.tagName, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
          }),
        });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  try {
    for (const plugin of definitions) for (const colorScheme of ['dark', 'light']) {
      for (const delayKind of ['none', 'module', 'restoration']) {
        console.log(`[plugin-first-presentation] ${plugin.name}: ${colorScheme}, ${delayKind}`);
        await page.evaluate(value => window.redevenDesktopTheme.setSource(value), colorScheme);
        await page.reload();
        await switchMode('Activity');
        await page.locator('[aria-controls="redeven-plugin-switcher"]').filter({ visible: true }).first().press('ArrowDown');
        const tile = page.locator('[data-plugin-panel-tile]').filter({ hasText: plugin.name });
        await tile.waitFor();
        let release;
        const released = new Promise(resolve => { release = resolve; });
        let requested;
        const held = new Promise(resolve => { requested = resolve; });
        let finished;
        const handled = new Promise(resolve => { finished = resolve; });
        let intercepted = false;
        const pattern = '**/assets/index-*.js';
        let restoringFrame;
        const releaseRestoration = async () => {
          // Retire the driver-owned request before forwarding it. A successfully
          // restored document may already be destroyed when case cleanup runs.
          const frame = restoringFrame;
          restoringFrame = undefined;
          if (!frame || frame.isDetached()) return;
          let timer;
          try {
            await Promise.race([
              frame.evaluate(() => {
                const request = window.__heldInitialRequest;
                delete window.__heldInitialRequest;
                request?.();
              }),
              new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(`Restoration release timed out for ${plugin.name}`)), 10000);
              }),
            ]);
          } finally { clearTimeout(timer); }
        };
        const handler = async route => {
          const request = route.request();
          if (!new URL(request.url()).hostname.endsWith('.localhost') || intercepted) return route.continue();
          intercepted = true;
          if (delayKind === 'restoration') {
            restoringFrame = request.frame();
            await restoringFrame.evaluate(method => {
              const original = MessagePort.prototype.postMessage;
              MessagePort.prototype.postMessage = function(message, ...args) {
                if (message?.type === 'redevplugin.bridge.call' && message.request?.method === method
                    && !window.__heldInitialRequest) {
                  MessagePort.prototype.postMessage = original;
                  window.__heldInitialRequest = () => Reflect.apply(original, this, [message, ...args]);
                  return;
                }
                return Reflect.apply(original, this, [message, ...args]);
              };
            }, plugin.method);
            await route.continue();
            finished();
            try {
              await restoringFrame.waitForFunction(() => Boolean(window.__heldInitialRequest), null, { timeout: 10000 });
              requested();
            } catch { /* The case owns the bounded missing-request diagnostic. */ }
          } else {
            requested();
            try { await released; await route.continue(); }
            finally { finished(); }
          }
        };
        if (delayKind !== 'none') await page.route(pattern, handler);
        try {
          await tile.click();
          const surfaceWindow = page.locator(selector).filter({ visible: true });
          await surfaceWindow.waitFor();
          await surfaceWindow.evaluate(element => {
            window.__pluginHostFrames = [];
            const sample = () => {
              if (!element.isConnected) return;
              const iframe = element.querySelector('iframe');
              window.__pluginHostFrames.push({ time: Date.now(), opening: Boolean(element.querySelector('[data-plugin-surface-opening]')),
                revealed: Boolean(iframe && getComputedStyle(iframe).opacity === '1' && !iframe.inert) });
              if (window.__pluginHostFrames.length < 1200) requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
          });
          assert.equal(await surfaceWindow.locator('[data-plugin-quick-pin]').count(), 0);
          let expectedTheme = colorScheme;
          if (delayKind !== 'none') {
            let timer;
            try { await Promise.race([held, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`No held ${delayKind} request for ${plugin.name}`)), 10000); })]); }
            finally { clearTimeout(timer); }
            const waiting = await surfaceWindow.evaluate(async element => {
              const samples = [];
              for (let index = 0; index < 8; index++) {
                await new Promise(resolve => requestAnimationFrame(resolve));
                const iframe = element.querySelector('iframe');
                samples.push({ opening: element.querySelectorAll('[data-plugin-surface-opening]').length,
                  opacity: iframe.style.opacity, inert: iframe.inert });
              }
              return samples;
            });
            assert.ok(waiting.every(sample => sample.opening === 1 && sample.opacity === '0' && sample.inert));
            expectedTheme = colorScheme === 'dark' ? 'light' : 'dark';
            await page.evaluate(value => window.redevenDesktopTheme.setSource(value), expectedTheme);
            await page.screenshot({ path: path.join(reportRoot, `${plugin.name}-${colorScheme}-${delayKind}-waiting.png`) });
          }
          release();
          await releaseRestoration();
          await surfaceWindow.locator('[data-plugin-surface-host][data-surface-instance-id]').waitFor();
          const iframe = await surfaceWindow.locator('iframe').elementHandle();
          const frame = await iframe.contentFrame();
          await frame.locator(plugin.ready).waitFor();
          const presentation = await frame.evaluate(async ({ root, expectedTheme }) => {
            const element = document.querySelector(root);
            window.__retainedPluginRoot = element;
            const samples = [];
            for (let index = 0; index < 8; index++) {
              await new Promise(resolve => requestAnimationFrame(resolve));
              const rect = element.getBoundingClientRect();
              samples.push({ mounted: element.isConnected, theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
                starting: element.classList.contains('weather-starting') || element.classList.contains('is-starting'),
                x: rect.x, y: rect.y, width: rect.width, height: rect.height,
                content: Array.from(element.querySelectorAll('.onboarding, .forecast-dashboard, .document-sidebar, canvas')).map(node => {
                  const bounds = node.getBoundingClientRect();
                  return { tag: node.tagName, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
                }) });
            }
            return { expectedTheme, samples, startupFrames: window.__pluginPresentationFrames };
          }, { root: plugin.root, expectedTheme });
          assert.ok(presentation.samples.every(sample => sample.mounted && !sample.starting && sample.theme === expectedTheme));
          assert.ok(presentation.samples.every(sample => ['x', 'y', 'width', 'height'].every(key => sample[key] === presentation.samples[0][key])), 'revealed application geometry stays stable');
          assert.ok(presentation.samples.every(sample => JSON.stringify(sample.content) === JSON.stringify(presentation.samples[0].content)), 'revealed content geometry stays stable');
          const hostFrames = await page.evaluate(() => window.__pluginHostFrames);
          const firstReveal = hostFrames.find(sample => sample.revealed && !sample.opening);
          assert.ok(firstReveal, 'observe an actual revealed host frame');
          const visibleFrames = presentation.startupFrames.filter(sample => sample.time >= firstReveal.time);
          assert.ok(visibleFrames.length >= 3);
          assert.ok(visibleFrames.every(sample => !sample.starting && sample.dark === (expectedTheme === 'dark')), 'no loading or wrong-theme application frame after host reveal');
          assert.ok(visibleFrames.every(sample => JSON.stringify(sample.content) === JSON.stringify(presentation.samples[0].content)), 'content geometry is stable from the first revealed frame');
          presentation.hostFrames = hostFrames;
          const surface = await surfaceWindow.locator('[data-plugin-surface-host]').getAttribute('data-surface-instance-id');
          if (plugin.name === 'Weather') await frame.locator('#weather-query').fill('Retained query');
          else {
            await frame.locator('canvas').focus();
            await frame.locator('canvas').press('F2');
            await frame.getByRole('textbox', { name: 'Topic', exact: true }).fill('Retained idea');
            await frame.getByRole('textbox', { name: 'Topic', exact: true }).press('Enter');
          }
          await switchMode('Workbench');
          await switchMode('Activity');
          assert.equal(await surfaceWindow.locator('[data-plugin-surface-host]').getAttribute('data-surface-instance-id'), surface);
          assert.equal(await iframe.evaluate(element => element.isConnected), true);
          assert.equal(await frame.evaluate(root => document.querySelector(root) === window.__retainedPluginRoot, plugin.root), true);
          assert.equal(await surfaceWindow.locator('[data-plugin-surface-opening]').count(), 0);
          if (plugin.name === 'Weather') assert.equal(await frame.locator('#weather-query').inputValue(), 'Retained query');
          else {
            await frame.locator('canvas').focus();
            await frame.locator('canvas').press('F2');
            assert.equal(await frame.getByRole('textbox', { name: 'Topic', exact: true }).inputValue(), 'Retained idea');
            await frame.getByRole('textbox', { name: 'Topic', exact: true }).press('Escape');
          }
          await page.screenshot({ path: path.join(reportRoot, `${plugin.name}-${colorScheme}-${delayKind}-ready.png`) });
          await surfaceWindow.getByRole('button', { name: 'Close', exact: true }).click();
          await page.locator(selector).waitFor({ state: 'detached' });
          await page.locator('[aria-controls="redeven-plugin-switcher"]').filter({ visible: true }).first().press('ArrowDown');
          await page.locator('[data-plugin-panel-tile]').filter({ hasText: plugin.name }).click();
          const reopened = page.locator(selector).filter({ visible: true });
          await reopened.locator('[data-plugin-surface-host][data-surface-instance-id]').waitFor();
          assert.notEqual(await reopened.locator('[data-plugin-surface-host]').getAttribute('data-surface-instance-id'), surface);
          const freshFrame = await (await reopened.locator('iframe').elementHandle()).contentFrame();
          await freshFrame.locator(plugin.ready).waitFor();
          if (plugin.name === 'Weather') assert.equal(await freshFrame.locator('#weather-query').inputValue(), '');
          await reopened.getByRole('button', { name: 'Close', exact: true }).click();
          await page.locator(selector).waitFor({ state: 'detached' });
          cases.push({ plugin: plugin.name, colorScheme, delayKind, presentation, retainedAcrossModes: true, freshReopen: true });
        } catch (error) {
          throw new Error(`${plugin.name}, ${colorScheme}, ${delayKind}: ${error.message}`, { cause: error });
        } finally {
          release();
          await releaseRestoration();
          if (intercepted) await handled;
          if (delayKind !== 'none') await page.unroute(pattern, handler);
        }
      }
    }
    return { passed: true, cases };
  } finally {
    await network.send('Network.setCacheDisabled', { cacheDisabled: false });
    await network.detach();
    await page.evaluate(value => window.redevenDesktopTheme.setSource(value), theme);
  }
}

async function main() {
  const [rawPort, reportRoot] = process.argv.slice(2);
  const port = Number(rawPort);
  assert(Number.isInteger(port) && port > 1024 && reportRoot, 'Usage: node scripts/smoke_desktop_plugin_first_presentation.mjs <task-owned CDP port> <report directory>');
  const require = createRequire(import.meta.url);
  const { chromium } = require('../internal/envapp/ui_src/node_modules/playwright');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  try {
    const page = browser.contexts().flatMap(context => context.pages()).find(page => page.url().startsWith('http') && page.url().includes('/_redeven_proxy/env/'));
    assert(page, 'Open the task-owned Desktop environment with released Weather and Mind Map installed');
    await fs.mkdir(reportRoot, { recursive: true });
    const report = await verifyPluginFirstPresentation(page, reportRoot);
    await fs.writeFile(path.join(reportRoot, 'first-presentation.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally { await browser.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
