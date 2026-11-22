import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { buildDesktopMain } from './build-main.mjs';

const output = fileURLToPath(new URL('../dist/web-service-reply-acceptance/', import.meta.url));
await mkdir(output, { recursive: true });
const runner = path.join(output, 'document.cjs');
await buildDesktopMain({ entryPoint: 'scripts/fixtures/web-service-reply.ts', outfile: runner, report: false });
const fixture = createRequire(import.meta.url)(runner);
const browser = await chromium.launch();
const server = createServer();
const cases = [];
try {
  let recovered = false;
  const requests = [];
  server.on('request', (request, response) => {
    requests.push(request.url);
    response.writeHead(recovered ? 200 : 503, { 'content-type': 'text/html' });
    response.end(recovered ? '<h1>Service ready</h1>' : 'Unavailable');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const target = `http://127.0.0.1:${server.address().port}`;
  const page = await browser.newPage();
  const rect = locator => locator.boundingBox();
  for (const locale of fixture.REDEVEN_SUPPORTED_LOCALES) {
    const i18n = fixture.createDesktopI18n(locale);
    for (const name of ['classic-light', 'classic-dark']) {
      const {mode, window} = fixture.desktopShellThemeCatalog[name];
      const theme = { source: mode, resolvedTheme: mode, shellThemes: { version: 1, light: 'classic-light', dark: 'classic-dark' }, activeShellTheme: name, window, semantic: fixture.desktopShellThemeSemanticCatalog[name] };
      const documentURL = (retry = false) => fixture.localizedWebServiceUnavailableDocumentURL(locale, target, theme, 'browser', 'upstream', retry);
      for (const width of [320, 1024]) {
        await page.setViewportSize({ width, height: 600 });
        await page.goto(documentURL());
        const retry = page.locator('#retry');
        const disclosure = page.locator('summary');
        assert.equal(await retry.innerText(), i18n.t('hostApplications.retry'));
        assert.equal(await page.locator('.reply-port').innerText(), `:${server.address().port}`);
        assert.equal(await page.locator('details code').isVisible(), false);
        const brand = await rect(page.locator('.reply-mark'));
        assert.ok(brand.width > brand.height && brand.width < 60);
        if (locale === 'zh-CN') await page.screenshot({ path: path.join(output, `${name}-${width}.png`) });
        await disclosure.focus();
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('details code').innerText(), target);
        assert.ok(await page.locator('main').evaluate(element => element.scrollWidth <= element.clientWidth));
        const before = await rect(retry);
        const neighbor = await rect(disclosure);
        assert.ok((before.x + before.width <= neighbor.x || before.y + before.height <= neighbor.y) && neighbor.x + neighbor.width <= width, `${locale}/${width}: action overlap`);
        const activeURL = page.url();
        const feedback = fixture.showWebServiceRetryFeedback({
          getURL: () => page.url(), isDestroyed: () => page.isClosed(),
          insertCSS: async style => { await page.addStyleTag({ content: style }); return 'feedback'; },
        }, activeURL, () => true);
        const working = page.locator('.reply-retry .reply-working');
        await working.waitFor();
        assert.deepEqual(await rect(working), before);
        assert.deepEqual(await rect(disclosure), neighbor);
        assert.ok(await page.locator('details code').isVisible());
        assert.ok(await feedback);
        cases.push({ locale, name, width });
      }
      if (name !== 'classic-dark' || locale !== 'en-US') continue;
      const serviceURL = `${target}/original?view=report`;
      async function retryTarget(failedDocument) {
        await page.goto(failedDocument);
        const intent = page.waitForRequest('https://redeven.invalid/window-status/retry');
        await page.route('https://redeven.invalid/**', route => route.abort('aborted'), { times: 1 });
        const currentURL = page.url();
        await page.locator('#retry').click({ noWaitAfter: true });
        assert.ok(fixture.isWebServiceUnavailableRetryIntent((await intent).url(), currentURL, failedDocument));
        return page.goto(serviceURL);
      }
      assert.equal((await retryTarget(documentURL())).status(), 503);
      await page.goto(documentURL(true));
      assert.equal(await page.getByRole('status').innerText(), i18n.t('webServiceBrowser.retryUnanswered'));
      recovered = true;
      assert.equal((await retryTarget(documentURL(true))).status(), 200);
      assert.equal(await page.getByRole('heading').innerText(), 'Service ready');
      assert.deepEqual(requests.filter(request => request.startsWith('/original')), ['/original?view=report','/original?view=report']);
    }
  }
  await writeFile(path.join(output, 'report.json'), JSON.stringify({ version: browser.version(), cases, recovery: 'passed' }, null, 2));
  console.log(`Service reply: ${cases.length} layout/feedback cases and same-target recovery passed`);
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
