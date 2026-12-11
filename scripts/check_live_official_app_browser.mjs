import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';

const [origin, appID, output] = process.argv.slice(2);
const session = process.env.REDEVEN_LIVE_APP_BROWSER_SESSION;
const parent = new URL(origin);
assert.equal(parent.hostname, '127.0.0.1');
assert.ok(session);
delete process.env.REDEVEN_LIVE_APP_BROWSER_SESSION;
const browser = await chromium.launch({ executablePath: chromium.executablePath(), chromiumSandbox: true, headless: true });
try {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  if (process.platform === 'linux') {
    await page.goto('chrome://sandbox');
    const status = await page.locator('body').innerText();
    assert.match(status, /PID namespaces\s+Yes/i);
    assert.match(status, /Seccomp-BPF sandbox\s+Yes/i);
  }
  await context.addCookies([{ name: 'live-app-qualification', value: session, url: origin, httpOnly: true, sameSite: 'Strict' }]);
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  const frame = page.frameLocator('iframe');
  const weather = appID === 'github.repo.1289352675.weather';
  assert.ok(weather || appID === 'github.repo.1289352675.mind-map');
  const action = weather ? frame.getByRole('searchbox', { name: 'Search city or place', exact: true }) : frame.getByRole('button', { name: 'Maps', exact: true }).first();
  await action.waitFor({ timeout: 45000 });
  const first = new URL(await page.locator('iframe').getAttribute('src')).origin;
  assert.notEqual(new URL(first).hostname, parent.hostname);
  if (weather) {
    await action.fill('Paris');
    await frame.getByRole('button', { name: 'Clear search', exact: true }).click();
    assert.equal(await action.inputValue(), '');
    assert.ok(await action.evaluate(input => document.activeElement === input));
  } else {
    await action.click();
    await frame.getByRole('button', { name: 'New map', exact: true }).waitFor();
  }
  await page.screenshot({ path: `${output}.png` });
  await page.getByRole('button', { name: 'Close surface', exact: true }).click();
  await page.locator('iframe').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Reopen surface', exact: true }).click();
  await action.waitFor({ timeout: 45000 });
  const second = new URL(await page.locator('iframe').getAttribute('src')).origin;
  assert.notEqual(second, first);
  assert.notEqual(new URL(second).hostname, parent.hostname);
  await writeFile(`${output}.json`, JSON.stringify({ app_id: appID, browser: browser.version(), interaction: weather ? 'location picker' : 'map selector', reopened_with_fresh_origin: true }) + '\n');
} finally {
  await browser.close();
}
