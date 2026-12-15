import { defineConfig, mergeConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import axe from 'axe-core';
import { PNG } from 'pngjs';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CDPSession, Frame, Page } from 'playwright';
import viteConfig from './vite.config.ts';
import { inspectPreviewContinuity } from './scripts/previewContinuityAcceptance.mjs';
import { dragViewerHandle, qualifyComputerLauncherTouch, qualifyComputerViewer, qualifyComputerViewerSurface } from './scripts/computerViewerInteraction.mjs';

const configuredBrowserPort = Number.parseInt(process.env.REDEVEN_VITEST_BROWSER_PORT ?? '', 10);
const touchSessions = new WeakMap<Page, CDPSession>();

async function readinessFrame(page: Page): Promise<Frame> {
  for (const frame of page.frames()) {
    if (await frame.locator('.ai-readiness-boundary').count() > 0) return frame;
  }
  throw new Error('AI readiness test frame is unavailable');
}

async function terminalPanelFrame(page: Page): Promise<Frame> {
  for (const frame of page.frames()) {
    if (await frame.locator('[data-testid="terminal-content"]').count() > 0) return frame;
  }
  throw new Error('Terminal panel test frame is unavailable');
}

async function frameForSelector(page: Page, selector: string): Promise<Frame> {
  for (const frame of page.frames()) {
    if (await frame.locator(selector).count() > 0) return frame;
  }
  throw new Error(`Browser test frame is unavailable for selector: ${selector}`);
}

function hashPngRegion(
  image: ReturnType<typeof PNG.sync.read>,
  region: Readonly<{ x: number; y: number; width: number; height: number }>,
): string {
  const hash = createHash('sha256');
  const left = Math.max(0, Math.min(image.width, Math.floor(region.x)));
  const top = Math.max(0, Math.min(image.height, Math.floor(region.y)));
  const right = Math.max(left, Math.min(image.width, Math.ceil(region.x + region.width)));
  const bottom = Math.max(top, Math.min(image.height, Math.ceil(region.y + region.height)));
  for (let row = top; row < bottom; row += 1) {
    const start = (row * image.width + left) * 4;
    const end = (row * image.width + right) * 4;
    hash.update(image.data.subarray(start, end));
  }
  return hash.digest('hex');
}

function inspectPaintedPixels(image: ReturnType<typeof PNG.sync.read>): Readonly<{
  paintedPixels: number;
  distinctColorBuckets: number;
}> {
  const buckets = new Map<string, number>();
  for (let offset = 0; offset < image.data.length; offset += 4) {
    if (image.data[offset + 3] === 0) continue;
    const key = `${image.data[offset] >> 3}:${image.data[offset + 1] >> 3}:${image.data[offset + 2] >> 3}`;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  const [backgroundKey = '0:0:0'] = [...buckets.entries()]
    .sort((left, right) => right[1] - left[1])[0] ?? [];
  const [backgroundRed, backgroundGreen, backgroundBlue] = backgroundKey
    .split(':')
    .map((value) => Number(value) << 3);
  let paintedPixels = 0;
  for (let offset = 0; offset < image.data.length; offset += 4) {
    if (image.data[offset + 3] === 0) continue;
    const distance = Math.abs(image.data[offset] - backgroundRed)
      + Math.abs(image.data[offset + 1] - backgroundGreen)
      + Math.abs(image.data[offset + 2] - backgroundBlue);
    if (distance > 36) paintedPixels += 1;
  }
  return { paintedPixels, distinctColorBuckets: buckets.size };
}

export default mergeConfig(viteConfig, defineConfig({
  optimizeDeps: {
    // Prepare the shared browser graph before tests start. Discovering a new
    // dependency during a test reloads its page and duplicates Solid owners.
    noDiscovery: true,
    include: [
      '@chenglou/pretext',
      '@floegence/floe-webapp-boot',
      '@floegence/floe-webapp-boot/artifact-source',
      '@floegence/floe-webapp-protocol',
      '@floegence/floeterm-terminal-web/semantic',
      '@floegence/floeterm-terminal-web/sessions',
      '@floegence/flowersec-core/proxy',
      '@floegence/redevplugin-contracts',
      '@floegence/redevplugin-ui',
      '@floegence/redevplugin-ui/local-import',
      '@noble/hashes/sha2.js',
      '@noble/hashes/utils.js',
      'axe-core',
      'docx-preview',
      'dompurify',
      'katex',
      'marked',
      'marked-footnote',
      'pele/lazy',
      'semver/functions/compare.js',
      'semver/functions/valid.js',
      'shiki',
    ],
    exclude: ['@floegence/floe-webapp-core'],
  },
  test: {
    fileParallelism: false,
    include: ['src/**/*.browser.test.tsx'],
    browser: {
      enabled: true,
      headless: true,
      screenshotDirectory: process.env.FLOEGENCE_TEST_ARTIFACTS,
      provider: playwright({
        contextOptions: process.env.REDEVEN_PROGRESS_SHIMMER_VIDEO_DIR
          ? { recordVideo: { dir: process.env.REDEVEN_PROGRESS_SHIMMER_VIDEO_DIR, size: { width: 1200, height: 850 } } }
          : undefined,
        connectOptions: process.env.REDEVEN_VITEST_BROWSER_WS ? { wsEndpoint: process.env.REDEVEN_VITEST_BROWSER_WS, exposeNetwork: '<loopback>' } : undefined,
        launchOptions: {
          // Keep scrollbar layout observable in headless geometry checks.
          ignoreDefaultArgs: ['--hide-scrollbars'],
          args: ['--enable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
        },
      }),
      api: Number.isInteger(configuredBrowserPort) && configuredBrowserPort > 0
        ? { port: configuredBrowserPort }
        : undefined,
      commands: {
        openTerminalInstallGuide: async ({ page }) => {
          const destination = 'https://developers.openai.com/codex/cli/';
          const frame = await frameForSelector(page, `a[href="${destination}"]`);
          await page.context().route(destination, route => route.fulfill({ contentType: 'text/html', body: '<title>Installation</title>' }));
          try {
            const [popup] = await Promise.all([page.waitForEvent('popup'), frame.locator(`a[href="${destination}"]`).click()]);
            try {
              await popup.waitForURL(destination);
              return {url: popup.url(), isolated: await popup.evaluate(() => window.opener === null)};
            } finally { await popup.close(); }
          } finally { await page.context().unroute(destination); }
        },
        recordFoldedThreadMetrics: async ({ page }, sample: 'growth' | 'switch' | 'motion-narrow' | 'motion-wide', metrics: Record<string, unknown>) => {
          const directory = process.env.FLOEGENCE_TEST_REPORTS;
          if (directory && ['growth', 'switch', 'motion-narrow', 'motion-wide'].includes(sample)) await writeFile(path.join(directory, `flower-folded-${sample}.json`),
            JSON.stringify({ browser: page.context().browser()?.version(), ...metrics }, null, 2));
        },
        captureReleaseDrawer: async ({ page }, name: string) => {
          const directory = process.env.FLOEGENCE_TEST_ARTIFACTS;
          if (!directory || !/^[a-z0-9-]+$/iu.test(name)) throw new Error('An isolated artifact directory and a screenshot name are required');
          const frame = await frameForSelector(page, '.managed-service-version-drawer');
          await frame.locator('body').screenshot({ path: path.join(directory, `${name}.png`) });
        },
        verifyFlowerServicePopup: async ({ page }) => {
          const frame = await frameForSelector(page, '[data-flower-message-link]');
          const link = frame.getByRole('link', { name: 'Service preview' });
          const raw = await link.getAttribute('data-flower-message-link');
          if (!raw) throw new Error('Missing service URL');
          const direct = new URL(raw).origin + '/**';
          const forwarded = '**/pf/flower-link-test/**';
          const context = page.context();
          let directRequests = 0;
          await context.route(direct, route => { directRequests++; return route.fulfill({ contentType: 'text/plain', body: 'Reader workstation' }); });
          await context.route(forwarded, route => route.fulfill({ contentType: 'text/plain', body: 'Flower environment' }));
          try {
            const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
            try {
              await popup.waitForURL('**/pf/flower-link-test/docs?view=one#intro');
              return { content: await popup.locator('body').innerText(), directRequests };
            } finally { await popup.close(); }
          } finally { await context.unroute(direct); await context.unroute(forwarded); }
        },
        movePluginLauncherPointer: async ({ page }, points: readonly { x: number; y: number }[]) => {
          const frame = await frameForSelector(page, '[data-test-plugin-trigger]');
          const frameElement = await frame.frameElement();
          const bounds = await frameElement.boundingBox();
          const size = await frame.evaluate(() => ({ width: innerWidth, height: innerHeight }));
          if (!bounds) throw new Error('Plugin launcher fixture is unavailable');
          for (const point of points) await page.mouse.move(bounds.x + point.x * bounds.width / size.width, bounds.y + point.y * bounds.height / size.height);
        },
        selectPluginScreenshotPoint: async ({ page }, point: { x: number; y: number; end?: { x: number; y: number } }) => {
          const frame = await frameForSelector(page, '[data-floe-image-annotation] svg');
          const selector = await frame.locator('.plugin-comment-detail [data-floe-image-annotation] svg').count() ? '.plugin-comment-detail [data-floe-image-annotation] svg' : '[data-floe-image-annotation] svg';
          const box = await frame.locator(selector).boundingBox();
          if (!box) throw new Error('Screenshot is unavailable');
          if (point.end) {
            await page.mouse.move(box.x + box.width * point.x, box.y + box.height * point.y); await page.mouse.down();
            await page.mouse.move(box.x + box.width * point.end.x, box.y + box.height * point.end.y, { steps: 6 }); await page.mouse.up();
          } else await page.mouse.click(box.x + box.width * point.x, box.y + box.height * point.y);
        },
        capturePluginScreenshot: async ({ page }, region: { x: number; y: number; width: number; height: number }) => {
          const frame = await frameForSelector(page, '.plugin-creation-preview-content iframe');
          const target = frame.locator('.plugin-creation-preview-content iframe');
          const box = await target.boundingBox();
          const local = await target.evaluate(element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
          if (!box || !local.width || !local.height) throw new Error('Preview is unavailable');
          const sx = box.width / local.width, sy = box.height / local.height;
          const clip = { x: box.x + (region.x - local.x) * sx, y: box.y + (region.y - local.y) * sy, width: region.width * sx, height: region.height * sy };
          return [...await page.screenshot({ clip })];
        },
        automationGesture: async ({ page }, selector: string, dx: number, dy: number, cancel = false) => {
          const frame = await frameForSelector(page, selector);
          const element = frame.locator(selector).first();
          const rect = await element.boundingBox();
          if (!rect) throw new Error('Automation gesture target is unavailable');
          const x = rect.x + rect.width / 2, y = selector === '.automation-infinite' ? rect.y + rect.height - 150 : rect.y + rect.height / 2;
          await page.mouse.move(x, y); await page.mouse.down();
          await page.mouse.move(x + dx, y + dy, { steps: 12 });
          if (cancel) await page.keyboard.press('Escape');
          await page.mouse.up();
        },
        automationDragTrace: async ({ page }, selector: string, dx: number, dy: number) => {
          const frame = await frameForSelector(page, selector);
          const element = frame.locator(selector).first();
          const rect = await element.boundingBox();
          if (!rect) throw new Error('Missing drag target');
          const x = rect.x + rect.width / 2, y = rect.y + 20;
          await page.mouse.move(x, y); await page.mouse.down();
          const samples = [];
          for (let step = 1; step <= 20; step++) {
            const sx = dx * step / 20, sy = dy * step / 20;
            await page.mouse.move(x + sx, y + sy);
            const now = (await element.boundingBox())!;
            samples.push({ x: now.x - rect.x - sx, y: now.y - rect.y - sy });
          }
          await page.mouse.up();
          const end = (await element.boundingBox())!;
          samples.push({ x: end.x - rect.x - dx, y: end.y - rect.y - dy });
          return samples;
        },
        automationWheel: async ({ page }, selector: string, delta: number) => {
          const frame = await frameForSelector(page, selector);
          await frame.locator(selector).first().hover();
          await page.mouse.wheel(0, delta);
        },
        automationEdgeClick: async ({ page }, index = 0, button: 'left' | 'right' = 'left') => {
          const frame = await frameForSelector(page, '.automation-canvas');
          const canvas = frame.locator('.automation-canvas').first();
          const bounds = await canvas.boundingBox();
          const point = await canvas.evaluate((element, index) => {
            const path = element.querySelectorAll<SVGPathElement>('.automation-edge-hit')[index];
            const point = path.getPointAtLength(path.getTotalLength() * 0.3).matrixTransform(path.getScreenCTM()!);
            const rect = element.getBoundingClientRect();
            return { x: (point.x - rect.x) / rect.width, y: (point.y - rect.y) / rect.height };
          }, index);
          if (!bounds) throw new Error('Automation canvas unavailable');
          await page.mouse.click(bounds.x + point.x * bounds.width, bounds.y + point.y * bounds.height, { button });
        },
        automationConnect: async ({ page }, sourceID: string, targetID: string, cancel = false) => {
          const frame = await frameForSelector(page, '.automation-canvas');
          const source = await frame.locator(`[data-node-id="${sourceID}"] .automation-port-out`).boundingBox();
          const target = await frame.locator(`[data-node-id="${targetID}"] .automation-port-in`).boundingBox();
          if (!source || !target) throw new Error('Automation connection ports unavailable');
          await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
          await page.mouse.down();
          await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 16 });
          if (cancel) await page.keyboard.press('Escape');
          await page.mouse.up();
        },
        automationDrop: async ({ page }, label: string) => {
          const frame = await frameForSelector(page, '.automation-canvas');
          await frame.getByRole('navigation', { name: 'Add step', exact: true }).getByRole('button', { name: label, exact: true }).dragTo(frame.locator('.automation-infinite'), { targetPosition: { x: 140, y: 160 } });
        },

        inspectPreviewDocumentContinuity: async ({ page }, panelSelector: string, names: string[]) => {
          const host = await frameForSelector(page, panelSelector);
          return inspectPreviewContinuity(page, host, panelSelector, names);
        },
        inspectPreviewTabMotion: async ({ page }) => {
          const frame = await frameForSelector(page, '[data-preview-document]');
          const root = frame.locator('[data-floe-geometry-surface="floating-window"]');
          await frame.waitForFunction(() => document.querySelector('[data-floating-presence]')?.getAttribute('data-floating-presence') === 'open');
          const initial = await root.boundingBox();
          const tabs = root.getByRole('tab');
          const held = tabs.filter({ hasText: 'first.md' });
          const target = tabs.filter({ hasText: 'third.md' });
          const from = (await held.boundingBox())!; const to = (await target.boundingBox())!;
          const orderBefore = await tabs.evaluateAll(elements => elements.map(element => element.getAttribute('data-floe-tab-id')));
          const move = async () => {
            await page.mouse.move(from.x + 18, from.y + from.height / 2); await page.mouse.down();
            await page.mouse.move(to.x + to.width - 10, to.y + to.height / 2, { steps: 10 });
          };
          await move();
          const during = await held.evaluate(element => {
            const style = getComputedStyle(element);
            return { phase: element.getAttribute('data-floe-tab-motion'), opacity: style.opacity, outline: style.outlineStyle, border: style.borderTopColor, transform: style.transform };
          });
          const orderDuring = await tabs.evaluateAll(elements => elements.map(element => element.getAttribute('data-floe-tab-id')));
          const windowDuring = await root.boundingBox();
          await page.keyboard.press('Escape'); await page.mouse.up();
          await frame.waitForFunction(() => !document.querySelector('[data-floe-tab-motion]'));
          const orderCanceled = await tabs.evaluateAll(elements => elements.map(element => element.getAttribute('data-floe-tab-id')));
          await move(); await page.mouse.up();
          await frame.waitForFunction(() => !document.querySelector('[data-floe-tab-motion]'));
          const orderAfter = await tabs.evaluateAll(elements => elements.map(element => element.getAttribute('data-floe-tab-id')));
          const feedback = root.locator('[data-floe-floating-window-header-actions] [data-floe-status-indicator]:visible');
          const blank = (await feedback.boundingBox())!;
          await page.mouse.move(blank.x + blank.width / 2, blank.y + blank.height / 2); await page.mouse.down();
          await page.mouse.move(blank.x + blank.width / 2, blank.y + blank.height / 2 + 28, { steps: 6 }); await page.mouse.up();
          const windowAfterBlank = await root.boundingBox();
          const flower = root.getByRole('button', { name: 'Ask Flower', exact: true });
          const flowerRect = (await flower.boundingBox())!;
          await page.mouse.move(flowerRect.x + flowerRect.width / 2, flowerRect.y + flowerRect.height / 2); await page.mouse.down();
          await page.mouse.move(flowerRect.x + flowerRect.width / 2, flowerRect.y + flowerRect.height / 2 + 15, { steps: 3 }); await page.mouse.up();
          return { during, initial, windowDuring, windowAfterBlank, windowAfterControl: await root.boundingBox(), orderBefore, orderDuring, orderCanceled, orderAfter };
        },
        capturePermissionOpening: async ({ page }) => {
          const frame = await frameForSelector(page, '.flower-permission-trigger');
          const header = await frame.locator('.flower-chat-header').boundingBox();
          const transcript = await frame.locator('.flower-chat-transcript').boundingBox();
          if (!header || !transcript) throw new Error('Flower reading surface is unavailable');
          const regions = [header, { ...transcript, height: Math.min(200, transcript.height) }];
          const pixels = (png: ReturnType<typeof PNG.sync.read>) => {
            const rows: Buffer[] = [];
            for (const region of regions) {
              const left = Math.max(0, Math.floor(region.x));
              const right = Math.min(png.width, Math.ceil(region.x + region.width));
              for (let y = Math.max(0, Math.floor(region.y)); y < Math.min(png.height, Math.ceil(region.y + region.height)); y++) {
                rows.push(png.data.subarray((y * png.width + left) * 4, (y * png.width + right) * 4));
              }
            }
            return Buffer.concat(rows);
          };
          // Flush the mounted surface; screencast may initially return a cached
          // compositor frame from before the fixture's layout/theme settled.
          await page.screenshot({ scale: 'css' });
          const cdp = await page.context().newCDPSession(page);
          let baseline: Buffer | undefined;
          const frames: { maxChannelDelta: number; changedPixelRatio: number }[] = [];
          let firstFrame!: () => void;
          let initialTimeout: ReturnType<typeof setTimeout> | undefined;
          const initialFrame = new Promise<void>((resolve, reject) => {
            firstFrame = resolve;
            initialTimeout = setTimeout(() => reject(new Error('No initial screencast frame')), 5000);
          });
          cdp.on('Page.screencastFrame', event => {
            const png = PNG.sync.read(Buffer.from(event.data, 'base64'));
            // The marker is outside the sampled reading regions. Seeing it
            // confirms this is a fresh compositor frame, not the cached frame
            // returned when screencast starts.
            if (!baseline && (png.data[0] !== 17 || png.data[1] !== 241 || png.data[2] !== 83)) {
              void cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId });
              return;
            }
            const current = pixels(png);
            baseline ??= current;
            let maxChannelDelta = 0;
            let changedPixels = 0;
            for (let i = 0; i < current.length; i += 4) {
              let delta = 0;
              for (let channel = 0; channel < 4; channel++) delta = Math.max(delta, Math.abs(current[i + channel] - baseline[i + channel]));
              if (delta > 0) changedPixels++;
              maxChannelDelta = Math.max(maxChannelDelta, delta);
            }
            frames.push({ maxChannelDelta, changedPixelRatio: changedPixels / (current.length / 4) });
            firstFrame();
            void cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId });
          });
          let openingStart = 0;
          try {
            await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
            await page.evaluate(() => {
              const marker = document.createElement('div');
              marker.id = 'flower-permission-capture-marker';
              marker.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;background:rgb(17,241,83);z-index:2147483647;pointer-events:none';
              document.body.appendChild(marker);
            });
            // Establish the baseline before clicking, then inspect every frame.
            await initialFrame;
            clearTimeout(initialTimeout);
            openingStart = frames.length;
            await frame.locator('button.flower-permission-trigger').click();
            await frame.locator('.flower-permission-menu').evaluate(async menu => {
              for (let sample = 0; sample < 24; sample++) await new Promise(resolve => requestAnimationFrame(resolve));
              await Promise.all(menu.getAnimations().map(animation => animation.finished));
            });
          } finally {
            clearTimeout(initialTimeout);
            await cdp.send('Page.stopScreencast');
            await cdp.detach();
            await page.evaluate(() => document.getElementById('flower-permission-capture-marker')?.remove());
          }
          return { frames: frames.slice(openingStart) };
        },
        resizeTerminalSidebar: async ({ page }, delta: number) => {
          const frame = await terminalPanelFrame(page);
          const handle = frame.locator('[data-terminal-sidebar-resizer]');
          const bounds = await handle.boundingBox();
          if (!bounds) throw new Error('Terminal sidebar resize handle is unavailable');
          const x = bounds.x + bounds.width / 2;
          const y = bounds.y + bounds.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          const sidebar = frame.locator('.redeven-terminal-session-sidebar');
          const sidebarBounds = await sidebar.boundingBox();
          const localWidth = await sidebar.evaluate(node => (node as HTMLElement).offsetWidth);
          const screenScale = sidebarBounds && localWidth ? sidebarBounds.width / localWidth : 1;
          await page.mouse.move(x + delta * screenScale, y, { steps: 8 });
          await page.mouse.up();
        },
        dragTerminalSessionToPane: async ({ page }, sourceId: string, targetId: string, edge: 'left' | 'right' | 'top' | 'bottom' | 'center') => {
          const frame = await terminalPanelFrame(page);
          const source = frame.locator('[data-terminal-session-id="' + sourceId + '"]');
          const target = frame.locator('[data-floe-split-pane="' + targetId + '"]');
          const bounds = await target.boundingBox();
          if (!bounds) throw new Error('Terminal drop target is unavailable');
          await source.dragTo(target, {
            sourcePosition: { x: 100, y: 16 },
            targetPosition: {
              x: edge === 'left' ? 4 : edge === 'right' ? bounds.width - 4 : bounds.width / 2,
              y: edge === 'top' ? 4 : edge === 'bottom' ? bounds.height - 4 : bounds.height / 2,
            },
          });
        },
        readOfficeAcceptanceWorkbook: async () => {
          const file = process.env.REDEVEN_ACCEPTANCE_XLSX;
          if (!file) return null;
          const bytes = await readFile(file);
          return { bytes: [...bytes], name: path.basename(file) };
        },
        dragStreamingPreview: async ({ page }, ending: 'release' | 'cancel' | 'blur') => {
          const frame = await frameForSelector(page, '[data-test-streaming-preview]');
          const handle = frame.locator('[data-floe-floating-window-titlebar] h2');
          const rect = await handle.boundingBox();
          if (!rect) throw new Error('Streaming preview drag handle is unavailable');
          const x = rect.x + rect.width / 2;
          const y = rect.y + rect.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          const activeDuring = await frame.locator('html').getAttribute('data-floe-hot-interaction');
          const positions: number[] = [];
          for (let step = 1; step <= 24; step++) {
            await page.mouse.move(x + step * 4, y + step * 2);
            positions.push(await frame.locator('[data-floe-geometry-surface="floating-window"]').evaluate(async element => {
              await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
              return element.getBoundingClientRect().left;
            }));
          }
          if (ending === 'cancel') await frame.locator('[data-floe-geometry-surface="floating-window"]').evaluate(element => {
            element.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, pointerType: 'mouse' }));
          });
          if (ending === 'blur') await frame.evaluate(() => window.dispatchEvent(new Event('blur')));
          const activeBeforeRelease = await frame.locator('html').getAttribute('data-floe-hot-interaction');
          await page.mouse.up();
          await frame.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
          return { activeDuring, activeBeforeRelease, activeAfter: await frame.locator('html').getAttribute('data-floe-hot-interaction'), positions };
        },
        inspectFilePreviewDismissal: async ({ page }) => {
          const host = await frameForSelector(page, 'iframe.html-preview-frame');
          const previewElement = host.locator('iframe.html-preview-frame');
          const preview = await (await previewElement.elementHandle())?.contentFrame();
          if (!preview) throw new Error('HTML preview document is unavailable');
          await preview.getByRole('heading', { name: 'Bear cycling' }).waitFor();
          await preview.evaluate(() => { document.documentElement.style.background = '#fff9ea'; });
          await host.locator('.floe-floating-window-motion').evaluate(async element => {
            await Promise.all(element.getAnimations().map(animation => animation.finished));
          });
          const bounds = await previewElement.boundingBox();
          if (!bounds) throw new Error('HTML preview bounds are unavailable');
          const sample = { x: Math.floor(bounds.x + bounds.width / 2), y: Math.floor(bounds.y + bounds.height / 2) };
          const brightness: number[] = [];
          const capture = async () => {
            const png = PNG.sync.read(await page.screenshot({ type: 'png', scale: 'css' }));
            const offset = (sample.y * png.width + sample.x) * 4;
            brightness.push((png.data[offset]! + png.data[offset + 1]! + png.data[offset + 2]!) / 3);
          };
          await capture();
          await host.locator('[data-floe-floating-window-control="close"]').evaluate(element => (element as HTMLButtonElement).click());
          const started = Date.now();
          while (Date.now() - started < 400) {
            await capture();
            if (await host.locator('[data-floe-geometry-surface="floating-window"]').count() === 0) break;
          }
          await capture();
          return { brightness };
        },
        downloadFlowerAnswerEvidence: async ({ page }) => {
          const frame = await frameForSelector(page, '.flower-answer-actions');
          const downloaded = page.waitForEvent('download');
          await frame.getByRole('button', { name: 'Export HTML', exact: true }).click();
          const download = await downloaded;
          const stream = await download.createReadStream();
          if (!stream) throw new Error('Answer download is unavailable');
          const chunks: Buffer[] = [];
          for await (const chunk of stream) chunks.push(Buffer.from(chunk));
          return { name: download.suggestedFilename(), html: Buffer.concat(chunks).toString('utf8'), error: await download.failure() };
        },
        compareSemanticPresentation: async ({ page }, selector: string) => {
          const frame = await frameForSelector(page, selector);
          const surface = frame.locator(selector).first();
          const metadata = await surface.evaluate(element => {
            const nodes = [element, ...element.querySelectorAll('*')];
            const attributes = ['aria-label', 'aria-describedby', 'aria-controls', 'aria-busy'];
            return nodes.map(node => attributes.map(name => [name, node.getAttribute(name)] as const));
          });
          const geometry = () => surface.evaluate(element => [element, ...element.querySelectorAll('*')].map(node => {
            const bounds = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
              color: style.color, background: style.backgroundColor, padding: style.padding,
              margin: style.margin, border: style.border, font: style.font, transform: style.transform };
          }));
          const before = { geometry: await geometry(), pixels: createHash('sha256').update(await surface.screenshot({ animations: 'disabled', caret: 'hide' })).digest('hex') };
          try {
            await surface.evaluate((element, records) => {
              [element, ...element.querySelectorAll('*')].forEach((node, index) => records[index].forEach(([name]) => node.removeAttribute(name)));
            }, metadata);
            const after = { geometry: await geometry(), pixels: createHash('sha256').update(await surface.screenshot({ animations: 'disabled', caret: 'hide' })).digest('hex') };
            return { before, after };
          } finally {
            await surface.evaluate((element, records) => {
              [element, ...element.querySelectorAll('*')].forEach((node, index) => records[index].forEach(([name, value]) => { if (value !== null) node.setAttribute(name, value); }));
            }, metadata);
          }
        },
        recordCanvasScale: async (_context, metric: { count: number; grouped: boolean; [key: string]: unknown }) => {
          if (![100, 500, 1000].includes(metric.count)) throw new Error('Unknown canvas scale fixture');
          const output = path.resolve(import.meta.dirname, '.vitest-attachments');
          await mkdir(output, { recursive: true });
          await writeFile(path.join(output, `tessiven-scale-${metric.count}-${metric.grouped ? 'grouped' : 'flat'}.json`), JSON.stringify(metric, null, 2));
        },
        pasteFilePreviewSource: async ({ page }, source: string) => {
          const host = await frameForSelector(page, '.monaco-editor');
          await host.locator('.monaco-editor .view-lines').click();
          await page.keyboard.press('ControlOrMeta+A');
          await page.keyboard.insertText(source);
        },
        clickHtmlPreviewLink: async ({ page }, selector: string, name: string) => {
          const host = await frameForSelector(page, selector);
          const element = await host.locator(selector).elementHandle();
          const preview = await element?.contentFrame();
          if (!preview) throw new Error('HTML preview frame is unavailable');
          await preview.getByRole('link', { name, exact: true }).click();
          return preview.evaluate(() => ({ url: location.href, scrollY: window.scrollY }));
        },
        openHtmlPreviewWebLink: async ({ page }, selector: string) => {
          const host = await frameForSelector(page, selector);
          const preview = await (await host.locator(selector).elementHandle())?.contentFrame();
          if (!preview) throw new Error('HTML preview frame is unavailable');
          const destination = '**/__html_preview_destination__?html-link-acceptance=1';
          await page.context().route(destination, route => route.fulfill({ contentType: 'text/html', body: '<h1>Browser destination</h1>' }));
          const opened = page.waitForEvent('popup');
          await preview.getByRole('link', { name: 'Browser destination', exact: true }).click();
          const popup = await opened;
          try {
            await popup.waitForURL(/html-link-acceptance=1/);
            return { url: popup.url(), openerIsNull: await popup.evaluate(() => window.opener === null) };
          } finally { await popup.close(); await page.context().unroute(destination); }
        },
        inspectHtmlFilePreview: async ({ page }, action: 'inspect' | 'click' | 'wheel' = 'inspect') => {
          const host = await frameForSelector(page, '.html-preview-frame');
          const element = await host.locator('iframe.html-preview-frame').elementHandle();
          const preview = await element?.contentFrame();
          if (!preview) throw new Error('HTML file preview frame is unavailable');
          await preview.getByRole('heading', { level: 1 }).waitFor();
          if (action === 'click') await preview.getByRole('button', { name: 'Update report', exact: true }).click();
          if (action === 'wheel') {
            const bounds = await element!.boundingBox();
            if (!bounds) throw new Error('HTML file preview geometry is unavailable');
            await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
            await page.mouse.wheel(0, 300);
          }
          return preview.evaluate(async () => {
            let parentBlocked = false;
            let storageBlocked = false;
            try { void window.parent.document.body; } catch { parentBlocked = true; }
            try { void window.localStorage.length; } catch { storageBlocked = true; }
            const networkBlocked = await fetch('/html-preview-network-probe').then(() => false, () => true);
            return {
              heading: document.querySelector('h1')!.textContent,
              headingColor: getComputedStyle(document.querySelector('h1')!).color,
              button: document.querySelector('button')!.textContent,
              scriptRan: document.body.dataset.scriptRan === 'true',
              parentBlocked, storageBlocked, networkBlocked,
              scrollY: window.scrollY,
              viewportWidth: window.innerWidth,
            };
          });
        },
        hostApplicationDisplayFixture: async ({ page }, html: string | null) => {
          const route = '**/__host_display_fixture__/index.html';
          await page.unroute(route);
          if (html !== null) await page.route(route, request => request.fulfill({contentType:'text/html', body:html}));
        },
        typeHostApplicationDisplayContent: async ({page}, activation: 'pixels' | 'keyboard') => {
          const frame = await frameForSelector(page, 'canvas[data-host-display-fixture]');
          if (activation === 'keyboard') await frame.parentFrame()!.locator('.mac-app-keyboard').click();
          else await frame.locator('canvas[data-host-display-fixture]').click({position:{x:120,y:120}});
          await page.keyboard.type('abc');
        },
        clickHostApplicationPointer: async ({page}) => {
          const frame=await frameForSelector(page,'.mac-app-canvas');
          await frame.locator('.mac-app-canvas').click();
        },
        savePdfEvidence: async (_context, base64: string, script: 'latin' | 'cjk') => {
          const output = path.resolve(import.meta.dirname, '.cache/pdf-document-surface');
          await mkdir(output, { recursive: true });
          await writeFile(path.join(output, `saved-${script}.pdf`), Buffer.from(base64, 'base64'));
        },
        recordPdfEvidence: async ({ page }, metrics: { firstPaintMs: number; canvases: number }) => {
          const output = path.resolve(import.meta.dirname, '.cache/pdf-document-surface');
          await mkdir(output, { recursive: true });
          await writeFile(path.join(output, 'long-document.json'), JSON.stringify({
            ...metrics, pages: 300, browser: page.context().browser()?.version(),
            scope: 'Local fixture stream; includes document metadata and first text layer; not a network benchmark.',
          }, null, 2));
        },
        selectPreviewText: async ({ page }, text: string, selector = '.pdf-preview-pane .textLayer span') => {
          const frame = await frameForSelector(page, selector);
          const frameElement = await frame.frameElement();
          const styles = await frameElement.evaluate(element => ({ frame: element.getAttribute('style'), host: element.parentElement!.getAttribute('style') }));
          try {
            // Vitest scales its preview iframe to fit its runner. Keep the real
            // Workbench projection while removing that second, test-only scale.
            await frameElement.evaluate(element => {
              element.parentElement!.style.setProperty('transform', 'none', 'important');
              (element as HTMLElement).style.setProperty('transform', 'none', 'important');
            });
            await frame.evaluate(() => document.getSelection()?.removeAllRanges());
            const span = frame.locator(selector).filter({ hasText: text }).first();
            await span.scrollIntoViewIfNeeded();
            const rect = await span.boundingBox();
            if (!rect) throw new Error('Preview text is unavailable');
            await page.mouse.move(rect.x + 1, rect.y + rect.height / 2);
            await page.mouse.down();
            await page.mouse.move(rect.x + rect.width - 1, rect.y + rect.height / 2, { steps: 12 });
            await page.mouse.up();
            const selection = await frame.evaluate(() => document.getSelection()?.toString());
            await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
            await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
            const clipboard = await frame.evaluate(() => navigator.clipboard.readText());
            return { selection, clipboard };
          } finally {
            await frameElement.evaluate((element, previous) => {
              for (const [target, style] of [[element, previous.frame], [element.parentElement!, previous.host]] as const) {
                if (style === null) target.removeAttribute('style');
                else target.setAttribute('style', style);
              }
            }, styles);
          }
        },
        inspectComputerProgress: async ({ page }, theme: string) => {
          const frame = await frameForSelector(page, '.flower-computer-entry');
          const selectors = ['.flower-computer-entry', '.flower-computer-stage-ball'];
          const freeze = (time: number) => frame.evaluate(time => {
            for (const animation of document.getAnimations()) {
              animation.pause(); animation.currentTime = time;
            }
          }, time);
          const changed = [];
          for (const selector of selectors) {
            const control = frame.locator(selector);
            const before = await control.boundingBox();
            await freeze(0);
            const first = PNG.sync.read(await control.screenshot({ animations: 'allow' }));
            await freeze(1200);
            const second = PNG.sync.read(await control.screenshot({ animations: 'allow' }));
            if (JSON.stringify(before) !== JSON.stringify(await control.boundingBox())) throw new Error('Progress paint moved its control');
            let count = 0;
            for (let i = 0; i < first.data.length; i += 4) {
              const difference = [0, 1, 2].reduce((sum, channel) => sum + second.data[i + channel] - first.data[i + channel], 0);
              if (difference > 15) count++;
            }
            changed.push(count);
          }
          const output = process.env.REDEVEN_COMPUTER_PROGRESS_EVIDENCE;
          if (output && ['classic-light', 'classic-dark'].includes(theme)) {
            await mkdir(path.join(output, theme), { recursive: true });
            for (let index = 0; index < 12; index++) {
              await freeze(index * 200);
              await page.screenshot({ path: path.join(output, theme, `frame-${String(index).padStart(2, '0')}.png`), animations: 'allow' });
            }
          }
          try {
            for (const media of [{ reducedMotion: 'reduce' }, { forcedColors: 'active' }] as const) {
              await page.emulateMedia(media);
              for (const selector of [...selectors, '.flower-computer-entry-label']) {
                const animated = await frame.locator(selector).evaluate(element => {
                  const view = element.ownerDocument.defaultView!;
                  return [view.getComputedStyle(element).animationName, view.getComputedStyle(element, '::before').animationName].some(name => name !== 'none');
                });
                if (animated) throw new Error('Accessible display preferences must stop the shimmer');
              }
              await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
            }
            return { changed, reducedMotion: true, forcedColors: true };
          } finally {
            await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
            await frame.evaluate(() => document.getAnimations().forEach(animation => animation.play()));
          }
        },
        inspectProgressShimmerPaint: async ({ page }, name: string, measurements: unknown) => {
          if (!/^[a-z-]+$/u.test(name)) throw new Error('Invalid progress evidence name');
          const frame = await frameForSelector(page, '[data-flower-activity-item-id="tool-0"]');
          const freeze = async (time: number) => frame.evaluate((time) => {
            for (const animation of document.getAnimations()) {
              animation.pause();
              animation.currentTime = (animation as CSSAnimation).animationName === 'floe-progress-shimmer' ? time : 0;
            }
          }, time);
          const regions = [];
          for (const selector of [
            '[data-flower-activity-item-id="tool-0"] .flower-activity-inline-title',
            '[data-flower-activity-item-id="tool-1"] .flower-activity-inline-title',
            '.flower-model-status-text',
          ]) {
            const target = frame.locator(selector);
            await freeze(0);
            const bounds = await target.boundingBox();
            if (!bounds) throw new Error('Missing progress text bounds');
            const clip = { x: Math.floor(bounds.x), y: Math.floor(bounds.y), width: Math.ceil(bounds.x + bounds.width) - Math.floor(bounds.x), height: Math.ceil(bounds.y + bounds.height) - Math.floor(bounds.y) };
            const first = PNG.sync.read(await page.screenshot({ clip, animations: 'allow' }));
            await freeze(1200);
            const second = PNG.sync.read(await page.screenshot({ clip, animations: 'allow' }));
            if (JSON.stringify(await target.boundingBox()) !== JSON.stringify(bounds)) throw new Error('Progress motion changed text geometry');
            if (first.width !== second.width || first.height !== second.height) throw new Error('Progress motion changed text geometry');
            let changed = 0;
            let brightened = 0;
            let darkened = 0;
            let rasterNoisePixels = 0;
            const luminance = (data: Uint8Array, offset: number) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, channel) => {
              const value = data[offset + channel] / 255;
              return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
            }, 0);
            let backgroundChanged = 0;
            for (let i = 0; i < first.data.length; i += 4) {
              const difference = Math.abs(first.data[i] - second.data[i]) + Math.abs(first.data[i + 1] - second.data[i + 1]) + Math.abs(first.data[i + 2] - second.data[i + 2]);
              if (difference > 15) changed++;
              const gain = luminance(second.data, i) - luminance(first.data, i);
              // Use the same visible-change floor as motion detection. Fractional
              // background-clip edges can quantize by a few RGB levels between
              // frames; report that noise separately from a visible dark band.
              if (gain > 0.003 && difference > 15) brightened++;
              if (gain < -0.003) {
                if (difference > 15) darkened++;
                else rasterNoisePixels++;
              }
              if (difference > 6 && first.data[i] === first.data[0] && first.data[i + 1] === first.data[1] && first.data[i + 2] === first.data[2]) backgroundChanged++;
            }
            regions.push({ selector, changed, brightened, darkened, rasterNoisePixels, backgroundChanged, width: first.width, height: first.height });
          }
          const output = path.resolve(import.meta.dirname, '.cache/progress-shimmer');
          await mkdir(output, { recursive: true });
          if (/classic-light|classic-dark|nord|solarized-light/u.test(name)) {
            await frame.locator('body').screenshot({ path: path.join(output, `${name}.png`), animations: 'allow' });
          }
          const result = { brightened: Math.min(...regions.map(region => region.brightened)), darkened: regions.reduce((sum, region) => sum + region.darkened, 0), changed: Math.min(...regions.map(region => region.changed)), backgroundChanged: regions.reduce((sum, region) => sum + region.backgroundChanged, 0), regions, measurements };
          await writeFile(path.join(output, `${name}.json`), JSON.stringify(result, null, 2));
          await frame.evaluate(() => document.getAnimations().forEach(animation => animation.play()));
          return result;
        },
        exerciseGitScrollbar: async ({ page }) => {
          const frame = await frameForSelector(page, '[data-floe-horizontal-scrollbar]');
          const track = frame.locator('[data-floe-horizontal-scrollbar]');
          const thumb = track.locator('[data-floe-horizontal-scrollbar-thumb]');
          const trackBox = (await track.boundingBox())!;
          const thumbBox = (await thumb.boundingBox())!;
          const x = thumbBox.x + thumbBox.width / 2;
          const y = thumbBox.y + thumbBox.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + (trackBox.width - thumbBox.width) / 2, y, { steps: 8 });
          await page.mouse.up();
          const fraction = await track.evaluate((el) => Number(el.getAttribute('aria-valuenow')) / Number(el.getAttribute('aria-valuemax')));
          await page.mouse.click(trackBox.x + trackBox.width - 4, y);
          const afterTrackClick = await track.evaluate((el) => Number(el.getAttribute('aria-valuenow')) / Number(el.getAttribute('aria-valuemax')));
          return { fraction, afterTrackClick };
        },
        exerciseComputerLauncherTouch: async ({ page }) => {
          const frame = await frameForSelector(page, '.flower-computer-stage');
          return qualifyComputerLauncherTouch({ page, root: frame });
        },
        exerciseComputerViewer: async ({ page }) => {
          const frame = await frameForSelector(page, '.flower-computer-stage');
          return qualifyComputerViewer({ page, root: frame });
        },
        moveTessivenReplies: async ({ page }, resize: boolean) => {
          const frame = await frameForSelector(page, '.tessiven-flower-output');
          const handle = resize
            ? frame.locator('[data-floe-floating-window-resize-handle="se"]')
            : frame.locator('.tessiven-flower-output [data-floe-floating-window-titlebar] h2');
          await dragViewerHandle(page, handle, resize ? 80 : 120, resize ? -60 : 30);
        },
        resizeComputerViewer: async ({ page }) => {
          const frame = await frameForSelector(page, '.flower-computer-stage');
          const handle = frame.locator('[data-floe-floating-window-resize-handle="se"]');
          await dragViewerHandle(page, handle, -80, -40);
        },
        exerciseComputerViewerSurface: async ({ page }, scenario: string) => {
          const frame = await frameForSelector(page, '.flower-computer-stage');
          const evidenceRoot = process.env.REDEVEN_COMPUTER_VIEWER_EVIDENCE;
          const output = evidenceRoot ? path.join(evidenceRoot, scenario) : undefined;
          if (output) await mkdir(output, { recursive: true });
          return qualifyComputerViewerSurface({ page, root: frame, output });
        },
        composeComputerStageText: async ({ page }, text: string) => {
          const frame = await frameForSelector(page, '.flower-computer-stage-frame');
          await frame.locator('.flower-computer-stage-frame').focus();
          const session = await page.context().newCDPSession(page);
          try {
            await session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
            const beforeCommit = await frame.locator('.flower-computer-stage').getAttribute('data-input-count');
            await session.send('Input.insertText', { text });
            await page.keyboard.type('ab');
            await page.keyboard.press('Tab');
            await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
            await frame.evaluate(() => navigator.clipboard.writeText('paste'));
            await page.keyboard.press('ControlOrMeta+V');
            return { beforeCommit };
          } finally {
            await page.context().clearPermissions();
            await session.detach();
          }
        },
        clickBrowserDocument: async ({ page }, selector: string, position?: { x: number; y: number }) => {
          const frame = await frameForSelector(page, '.redeven-browser-document-surface');
          await frame.locator(selector).first().click({ position });
        },
        resizePluginConversation: async ({ page }, delta: number) => {
          const frame = await frameForSelector(page, '[data-app-conversation-resizer]');
          const handle = frame.locator('[data-app-conversation-resizer]');
          const rect = await handle.boundingBox();
          if (!rect) throw new Error('Conversation resize handle is unavailable');
          const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
          await page.mouse.move(x, y); await page.mouse.down();
          await page.mouse.move(x + delta, y, { steps: 12 }); await page.mouse.up();
        },
        dragNavigationBarEntry: async ({ page }, source: string, target: string, axis: 'x' | 'y') => {
          const frame = await frameForSelector(page, source);
          for (const selector of [source, target]) {
            await frame.locator(selector).evaluate(async element => {
              const bar = element.closest('.workbench-dock, [data-floe-shell-slot="activity-bar"]') ?? element;
              // A stationary source can still be crossed by another settling item.
              await new Promise(resolve => requestAnimationFrame(resolve));
              await Promise.all(bar.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => undefined)));
            });
          }
          const from = await frame.locator(source).boundingBox();
          const to = await frame.locator(target).boundingBox();
          if (!from || !to) throw new Error('Navigation drag entries are unavailable');
          await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
          await page.mouse.down();
          await page.mouse.move(to.x + (axis === 'x' ? to.width - 2 : to.width / 2),
            to.y + (axis === 'y' ? to.height - 2 : to.height / 2), { steps: 8 });
          await page.mouse.up();
        },
        dragNavigationOverflow: async ({ page }, key: string, outcome: 'canvas' | 'cancel' | 'quick-cancel' | 'dock' | 'blur') => {
          const selector = `[data-activity-more-open="${key}"]`;
          const frame = await frameForSelector(page, selector);
          const button = frame.locator(selector);
          await button.hover();
          const canvas = await frame.locator('[data-floe-workbench-canvas-frame]').first().boundingBox();
          const dock = await frame.locator('[data-workbench-dock-action=more]').boundingBox();
          const source = await button.boundingBox();
          if (!source || !canvas || !dock) throw new Error('Overflow drag geometry is unavailable');
          await page.mouse.down();
          if (outcome === 'quick-cancel') {
            await page.mouse.move(source.x + source.width / 2 + 8, source.y + source.height / 2);
            await page.keyboard.press('Escape');
            await page.mouse.up();
            return;
          }
          await page.mouse.move(canvas.x + canvas.width * .65, canvas.y + canvas.height * .3, { steps: 10 });
          // The gesture must outlive its exiting menu and keep capture on the stable Dock.
          await frame.waitForFunction(() => !document.getElementById('redeven-workbench-more'));
          if (process.env.REDEVEN_NAVIGATION_EVIDENCE_DIR && outcome === 'canvas') {
            await mkdir(process.env.REDEVEN_NAVIGATION_EVIDENCE_DIR, { recursive: true });
            await frame.locator('body').screenshot({ path: path.join(process.env.REDEVEN_NAVIGATION_EVIDENCE_DIR,
              `${key.replace(/[^a-z0-9-]/gi, '-')}-drag.png`) });
          }
          if (outcome === 'cancel') await page.keyboard.press('Escape');
          if (outcome === 'blur') await frame.evaluate(() => window.dispatchEvent(new Event('blur')));
          if (outcome === 'dock') await page.mouse.move(dock.x + dock.width / 2, dock.y + dock.height / 2, { steps: 6 });
          await page.mouse.up();
        },
        dragWorkbenchPlugin: async ({ page }, delta: Readonly<{ x: number; y: number }>) => {
          const frame = await frameForSelector(page, '[data-app-continuity-canvas]');
          const handle = frame.locator('[data-floe-workbench-widget-id="plugin-continuity"] .workbench-widget__drag');
          const rect = await handle.boundingBox();
          if (!rect) throw new Error('Plugin drag handle is unavailable');
          const x = rect.x + rect.width / 2;
          const y = rect.y + rect.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + delta.x, y + delta.y, { steps: 12 });
          await page.mouse.up();
        },
        wheelScrollRegion: async (
          { page },
          request: Readonly<{
            regionSelector: string;
            targetSelector?: string;
            deltaY: number | readonly number[];
            preserveScroll?: boolean;
          }>,
        ) => {
          const frame = await frameForSelector(page, request.regionSelector);
          const region = frame.locator(request.regionSelector).first();
          const target = request.targetSelector
            ? frame.locator(request.targetSelector).first()
            : region;
          const before = await region.evaluate((element) => element.scrollTop);
          if (request.preserveScroll) {
            // Scroll-chain tests establish their own nested offsets. Locator
            // hover would scroll the target into view and change those offsets.
            const bounds = await target.boundingBox();
            if (!bounds) throw new Error('Wheel target has no visible bounds');
            await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
          } else await target.hover();
          for (const delta of typeof request.deltaY === 'number' ? [request.deltaY] : request.deltaY) {
            await page.mouse.wheel(0, delta);
          }
          await page.waitForTimeout(50);
          const after = await region.evaluate((element) => element.scrollTop);
          return { before, after };
        },
        clickVisibleControl: async ({ page }, selector: string, input: 'mouse' | 'touch' | 'long-press') => {
          const frame = await frameForSelector(page, selector);
          const bounds = await frame.locator(selector).boundingBox();
          if (!bounds) throw new Error('Control has no visible bounds');
          const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
          // Direct native input must not silently scroll the target into view.
          if (input === 'mouse') await page.mouse.click(x, y);
          else {
            const session = touchSessions.get(page);
            if (!session) throw new Error('Enable touch emulation before mounting the fixture');
            await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            if (input === 'long-press') await page.waitForTimeout(600);
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          }
        },
        installContainerServiceIconRoutes: async ({ page }) => {
          await page.route('**/_redeven_proxy/env/container-service-icons/*.svg', async (route) => {
            const fileName = new URL(route.request().url()).pathname.split('/').at(-1);
            if (!fileName || !/^(docker|podman)-(default|mono)\.svg$/.test(fileName)) {
              await route.abort();
              return;
            }
            const body = await readFile(new URL(`./public/container-service-icons/${fileName}`, import.meta.url));
            await route.fulfill({ status: 200, contentType: 'image/svg+xml', body });
          });
        },
        installTerminalAgentIconRoutes: async ({ page }) => {
          await page.route('**/_redeven_proxy/env/agent-cli-icons/*.svg', async (route) => {
            const fileName = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
            if (!/^[a-z-]+\.svg$/.test(fileName)) {
              await route.abort();
              return;
            }
            try {
              const body = await readFile(new URL(`./public/agent-cli-icons/${fileName}`, import.meta.url));
              await route.fulfill({ status: 200, contentType: 'image/svg+xml', body });
            } catch {
              await route.fulfill({ status: 404, body: 'Not found' });
            }
          });
        },
        auditReadinessAccessibility: async ({ page }) => {
          const frame = await readinessFrame(page);
          await frame.addScriptTag({ content: axe.source });
          return frame.evaluate(async () => {
            const runtime = (globalThis as unknown as Readonly<{
              axe: Readonly<{
                run: (context: Element) => Promise<Readonly<{
                  violations: readonly Readonly<{
                    id: string;
                    impact: string | null;
                    description: string;
                    nodes: readonly Readonly<{ target: readonly unknown[] }>[];
                  }>[];
                }>>;
              }>;
            }>).axe;
            const root = document.querySelector('.ai-readiness-boundary');
            if (!root) throw new Error('AI readiness boundary is unavailable');
            const results = await runtime.run(root);
            return results.violations
              .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
              .map((violation) => ({
                id: violation.id,
                impact: violation.impact,
                description: violation.description,
                targets: violation.nodes.flatMap((node) => node.target.map(String)),
              }));
          });
        },
        inspectFlowerApprovalZoom: async ({ page }) => {
          const frame = await frameForSelector(page, '.flower-approval-surface');
          const session = await page.context().newCDPSession(page);
          const viewport = page.viewportSize();
          const frameElement = await frame.frameElement();
          const frameStyle = await frameElement.getAttribute('style');
          const hostStyle = await frameElement.evaluate(element => element.parentElement!.getAttribute('style'));
          try {
            // Match 200% browser zoom: halve the CSS viewport and double pixel density.
            await session.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 400, deviceScaleFactor: 2, mobile: false });
            await frameElement.evaluate(element => {
              element.parentElement!.style.setProperty('transform', 'none', 'important');
              Object.assign((element as HTMLElement).style, { position: 'fixed', inset: '0', width: '640px', height: '400px', transform: 'none' });
            });
            await frame.waitForFunction(() => window.devicePixelRatio === 2 && window.innerWidth === 640);
            await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            const geometry = await frame.evaluate(() => {
              const shell = document.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
              const surface = shell.querySelector<HTMLElement>('.flower-decision-surface')!;
              const bounds = shell.getBoundingClientRect();
              const clippedControls = [...shell.querySelectorAll('.flower-approval-queue-footer button')].filter(button => {
                const rect = button.getBoundingClientRect();
                return rect.top < bounds.top || rect.bottom > bounds.bottom || rect.left < bounds.left || rect.right > bounds.right;
              }).length;
              return { devicePixelRatio: window.devicePixelRatio, viewportWidth: window.innerWidth,
                overflow: surface.scrollWidth - surface.clientWidth, clippedControls };
            });
            const capture = await session.send('Page.captureScreenshot', { format: 'png' });
            const screenshot = Buffer.from(capture.data, 'base64');
            const output = path.resolve(import.meta.dirname, '.vitest-attachments');
            await mkdir(output, { recursive: true });
            await writeFile(path.join(output, 'approval-200-percent-zoom.png'), screenshot);
            return { ...geometry, screenshotWidth: PNG.sync.read(screenshot).width };
          } finally {
            await frameElement.evaluate((element, styles) => {
              for (const [target, style] of [[element, styles.frame], [element.parentElement!, styles.host]] as const) {
                if (style === null) target.removeAttribute('style');
                else target.setAttribute('style', style);
              }
            }, { frame: frameStyle, host: hostStyle });
            await session.send('Emulation.clearDeviceMetricsOverride');
            await session.detach();
            if (viewport) await page.setViewportSize(viewport);
          }
        },
        inspectWebServicesZoom: async ({ page }) => {
          const frame = await frameForSelector(page, '.web-services');
          const session = await page.context().newCDPSession(page);
          const viewport = page.viewportSize();
          const frameElement = await frame.frameElement();
          const frameStyle = await frameElement.getAttribute('style');
          const frameHostStyle = await frameElement.evaluate((element) => element.parentElement!.getAttribute('style'));
          try {
            // Model browser zoom with half the CSS viewport and twice the pixel density.
            // Keep zoom at the browser boundary instead of changing fixture typography.
            await session.send('Emulation.setDeviceMetricsOverride', {
              width: 720, height: 480, deviceScaleFactor: 2, mobile: false,
            });
            await frameElement.evaluate((element) => {
              element.parentElement!.style.setProperty('transform', 'none', 'important');
              Object.assign((element as HTMLElement).style, { position: 'fixed', inset: '0', width: '720px', height: '480px', transform: 'none', zIndex: '2147483647' });
            });
            await frame.waitForFunction(() => window.devicePixelRatio === 2 && window.innerWidth === 720);
            const geometry = await frame.evaluate(() => {
              const surface = document.querySelector<HTMLElement>('.web-services')!;
              const rows = Array.from(surface.querySelectorAll<HTMLElement>('[data-testid="managed-service-row"], [data-testid="port-forward-row"]'));
              const overflow = rows.flatMap((row) => {
                const bounds = row.getBoundingClientRect();
                return Array.from(row.querySelectorAll<HTMLElement>('button, [data-testid="managed-service-status"], [data-testid="managed-service-notice"]'))
                  .filter((child) => {
                    if (!child.getClientRects().length) return false;
                    const rect = child.getBoundingClientRect();
                    return rect.left < bounds.left - 1 || rect.right > bounds.right + 1
                      || rect.bottom > bounds.bottom + 1 || child.scrollWidth > child.clientWidth + 1;
                  }).map((child) => child.textContent);
              });
              return {
                devicePixelRatio: window.devicePixelRatio,
                viewportWidth: window.innerWidth,
                cssWidth: surface.getBoundingClientRect().width,
                surfaceOverflow: surface.scrollWidth - surface.clientWidth,
                mainOverflow: surface.querySelector('main')!.scrollWidth - surface.querySelector('main')!.clientWidth,
                overflow,
              };
            });
            const capture = await session.send('Page.captureScreenshot', { format: 'png' });
            const screenshot = PNG.sync.read(Buffer.from(capture.data, 'base64'));
            return { ...geometry, pixelWidth: screenshot.width };
          } finally {
            await frameElement.evaluate((element, styles) => {
              for (const [target, style] of [[element, styles.frame], [element.parentElement!, styles.host]] as const) {
                if (style === null) target.removeAttribute('style');
                else target.setAttribute('style', style);
              }
            }, { frame: frameStyle, host: frameHostStyle });
            await session.send('Emulation.clearDeviceMetricsOverride');
            await session.detach();
            if (viewport) await page.setViewportSize(viewport);
          }
        },
        inspectReadinessScreenshot: async ({ page }) => {
          const frame = await readinessFrame(page);
          const metrics = await frame.evaluate(() => ({
            cssWidth: window.innerWidth,
            cssHeight: window.innerHeight,
            devicePixelRatio: window.devicePixelRatio,
          }));
          const screenshot = await frame.locator('body').screenshot({ type: 'png' });
          const image = PNG.sync.read(screenshot);
          const colorBuckets = new Set<string>();
          let opaquePixels = 0;
          for (let offset = 0; offset < image.data.length; offset += 4) {
            if (image.data[offset + 3] === 0) continue;
            opaquePixels += 1;
            colorBuckets.add(`${image.data[offset] >> 4}:${image.data[offset + 1] >> 4}:${image.data[offset + 2] >> 4}`);
          }
          return {
            width: image.width,
            height: image.height,
            opaquePixels,
            distinctColorBuckets: colorBuckets.size,
            ...metrics,
          };
        },
        inspectTerminalSharedGeometryScreenshot: async ({ page }) => {
          const frame = await terminalPanelFrame(page);
          const body = frame.locator('body');
          const terminal = frame.locator('[data-testid="terminal-content"]').first();
          const [bodyBox, terminalBox, screenshot] = await Promise.all([
            body.boundingBox(),
            terminal.boundingBox(),
            body.screenshot({ type: 'png' }),
          ]);
          if (!bodyBox || !terminalBox) throw new Error('Terminal screenshot geometry is unavailable');
          const image = PNG.sync.read(screenshot);
          const scaleX = image.width / bodyBox.width;
          const scaleY = image.height / bodyBox.height;
          const safeCanvasRegion = {
            x: (terminalBox.x - bodyBox.x) * scaleX,
            y: (terminalBox.y - bodyBox.y) * scaleY,
            width: Math.max(1, Math.min(32, terminalBox.width * scaleX)),
            height: Math.max(1, Math.min(32, terminalBox.height * scaleY)),
          };
          return {
            fullHash: createHash('sha256').update(image.data).digest('hex'),
            safeCanvasHash: hashPngRegion(image, safeCanvasRegion),
            canvasWidth: terminalBox.width,
            canvasHeight: terminalBox.height,
          };
        },
        inspectTerminalAvatarScreenshot: async ({ page }, sessionId: string) => {
          const frame = await terminalPanelFrame(page);
          const avatar = frame.locator(`[data-terminal-session-avatar="${sessionId}"]`).first();
          const mark = avatar.locator('svg, img, .bg-current').filter({ visible: true }).first();
          const [avatarBox, markBox, screenshot] = await Promise.all([
            avatar.evaluate((element) => {
              const rect = element.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            }),
            mark.evaluate((element) => {
              const rect = element.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            }),
            avatar.screenshot({ type: 'png' }),
          ]);
          const image = PNG.sync.read(screenshot);
          return {
            screenshotHash: createHash('sha256').update(image.data).digest('hex'),
            avatarWidth: avatarBox.width,
            avatarHeight: avatarBox.height,
            markWidth: markBox.width,
            markHeight: markBox.height,
            totalPixels: image.width * image.height,
            ...inspectPaintedPixels(image),
          };
        },
        sizeReadinessFrame: async ({ page }, size: Readonly<{ width: number; height: number }>) => {
          const frame = await readinessFrame(page);
          const frameElement = await frame.frameElement();
          await frameElement.evaluate((element, nextSize) => {
            (element.parentElement as HTMLElement).style.transform = 'none';
            Object.assign((element as HTMLElement).style, {
              position: 'fixed',
              inset: '0',
              transform: 'none',
              width: `${nextSize.width}px`,
              height: `${nextSize.height}px`,
              zIndex: '2147483647',
            });
          }, size);
          await frame.waitForFunction(
            (nextSize) => window.innerWidth === nextSize.width && window.innerHeight === nextSize.height,
            size,
          );
        },
        emulateTouchInput: async ({ page }, enabled: boolean) => {
          if (enabled) {
            const session = touchSessions.get(page) ?? await page.context().newCDPSession(page);
            touchSessions.set(page, session);
            await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
          } else {
            const session = touchSessions.get(page);
            if (!session) return;
            await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
            touchSessions.delete(page);
            await session.detach();
          }
        },
        dragFlowerDirectoryWithMouse: async ({ page }) => {
          const frame = await frameForSelector(page, '[data-flower-directory-header="/two/project"]');
          const handle = frame.locator('[data-flower-directory-header="/two/project"] .flower-directory-toggle');
          await handle.hover();
          const start = await handle.boundingBox();
          const target = await frame.locator('[data-flower-directory-header="/one/project"]').boundingBox();
          if (!start || !target) throw new Error('Directory drag targets are unavailable');
          try {
            await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
            await page.mouse.down();
            await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 12 });
            await frame.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
            const preview = await frame.locator('[data-flower-directory-drag-preview]').count();
            const indicator = await frame.locator('[data-flower-directory-header="/one/project"]').getAttribute('data-drop-before');
            await page.mouse.up();
            return { preview, indicator, order: await frame.locator('[data-flower-directory-header]').evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.flowerDirectoryHeader)),
              expanded: await frame.locator('[data-flower-directory-header="/two/project"] .flower-directory-toggle').getAttribute('aria-expanded'),
              previewAfter: await frame.locator('[data-flower-directory-drag-preview]').count() };
          } finally { await page.mouse.up(); }
        },
        dragFlowerDirectoryWithTouch: async ({ page }) => {
          const frame = await frameForSelector(page, '[data-flower-directory-header="/two/project"]');
          const session = await page.context().newCDPSession(page);
          try {
            await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
            const start = await frame.locator('[data-flower-directory-header="/two/project"] .flower-directory-toggle').boundingBox();
            const target = await frame.locator('[data-flower-directory-header="/one/project"]').boundingBox();
            if (!start || !target) throw new Error('Directory drag targets are unavailable');
            const startPoint = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
            const targetPoint = { x: target.x + target.width / 2, y: target.y + 2 };
            await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [startPoint] });
            await new Promise(resolve => setTimeout(resolve, 450));
            await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [targetPoint] });
            const indicator = await frame.locator('[data-flower-directory-header="/one/project"]').getAttribute('data-drop-before');
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            return { indicator, order: await frame.locator('[data-flower-directory-header]').evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.flowerDirectoryHeader)) };
          } finally {
            await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
            await session.detach();
          }
        },
        scrollFlowerDirectoryWithTouch: async ({ page }) => {
          const frame = await frameForSelector(page, '[data-flower-directory-header="/one/project"]');
          const session = await page.context().newCDPSession(page);
          try {
            await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
            await frame.locator('[data-flower-directory-header="/one/project"] .flower-directory-toggle').scrollIntoViewIfNeeded();
            const header = await frame.locator('[data-flower-directory-header="/one/project"] .flower-directory-toggle').boundingBox();
            if (!header) throw new Error('Directory scroll target is unavailable');
            const x = header.x + header.width / 2, y = header.y + header.height / 2;
            await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 50 }] });
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await new Promise(resolve => setTimeout(resolve, 100));
            return await frame.locator('.flower-thread-list .flower-scroll').evaluate(element => element.scrollTop);
          } finally {
            await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
            await session.detach();
          }
        },
        emulateMediaPreferences: async (
          { page },
          preferences: {
            colorScheme?: null | 'light' | 'dark';
            contrast?: null | 'more' | 'no-preference';
            forcedColors?: null | 'active' | 'none';
            reducedMotion?: null | 'reduce' | 'no-preference';
          },
        ) => {
          await page.emulateMedia(preferences);
        },
      },
      instances: [
        {
          browser: 'chromium',
        },
      ],
    },
  },
}));
