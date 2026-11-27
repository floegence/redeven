import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const option = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const info = JSON.parse(await readFile(option('fixture'), 'utf8'));
assert.equal(info.boundary, 'product-http');
const ordinal = Number(option('request-ordinal'));
assert.ok(Number.isSafeInteger(ordinal) && ordinal > 0 && option('output'));
assert.equal(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(), '');
const require = createRequire(new URL('../internal/envapp/ui_src/package.json', import.meta.url));
const browser = await require('playwright').chromium.launch();
const report = { source: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), browser: browser.version(), errors: [], passed: false };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const request = async (op, input) => {
    const response = await page.request.post(`${info.url}/fixture?op=${op}&id=${encodeURIComponent(info.thread)}`, { data: input });
    assert.ok(response.ok(), `${op}: ${response.status()}`);
    return response.json();
  };
  const latest = await request('history_page', { limit: 1 });
  assert.equal(latest.items.length, 1);
  const tail = latest.items[0];
  const exact = await request('history', { anchor_id: tail.id, anchor_offset: ordinal - tail.ordinal, direction: 'around', limit: 1 });
  const target = exact.current.items[0];
  assert.equal(target.ordinal, ordinal);
  assert.equal(target.kind, 'user');
  report.tail = tail.ordinal;
  report.target = ordinal;
  page.on('pageerror', () => report.errors.push('renderer'));
  page.on('response', response => { if (!response.ok() && new URL(response.url()).pathname === '/fixture') report.errors.push(`HTTP ${response.status()}`); });
  await page.goto(`${info.url}/?window=1&thread=${encodeURIComponent(info.thread)}`);
  await page.waitForFunction(id => document.querySelector('main')?.dataset.flowerSelectedThreadId === id && !document.querySelector('[data-flower-tail-preparing=true]') && document.querySelector('.flower-chat-transcript [data-flower-message-id]'), info.thread);
  const viewport = page.locator('.flower-chat-transcript');
  const bounds = await viewport.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await viewport.evaluate((view, id) => {
    const audit = window.traversal = { wheels: 0, visible: false, notices: 0, blankMs: 0, started: performance.now() };
    view.addEventListener('wheel', event => { if (event.isTrusted && event.deltaY < 0) audit.wheels++; }, { passive: true });
    let blankSince, loading = false;
    const sample = () => {
      const boundary = view.getBoundingClientRect();
      const exposed = node => {
        const rect = node.getBoundingClientRect();
        return rect.height > 0 && node.checkVisibility({ visibilityProperty: true }) && Math.min(rect.bottom, boundary.bottom) - Math.max(rect.top, boundary.top) >= Math.min(rect.height, 24);
      };
      const body = view.querySelector(`[data-flower-message-id=${CSS.escape(id)}] .flower-message-block-stack-user`);
      if (body && body.textContent.trim() && exposed(body)) { audit.visible = true; audit.elapsedMs = performance.now() - audit.started; return; }
      const now = performance.now();
      if ([...view.querySelectorAll('[data-flower-message-id], .flower-turn-summary-button, .flower-tool-sequence-toggle')].some(exposed)) blankSince = undefined;
      else { blankSince ??= now; audit.blankMs = Math.max(audit.blankMs, now - blankSince); }
      const next = Boolean(document.querySelector('.flower-history-loading-notice')?.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      if (next && !loading) audit.notices++;
      loading = next;
      requestAnimationFrame(sample);
    };
    sample();
  }, target.id);
  for (let step = 0; step < 160 && !await page.evaluate(() => window.traversal.visible); step++) {
    await page.mouse.wheel(0, -Math.max(100, Math.floor(bounds.height / 2)));
    await page.waitForTimeout(100);
  }
  report.reading = await page.evaluate(() => window.traversal);
  assert.ok(report.reading.visible && report.reading.wheels > 0, 'Historical request never entered the viewport');
  assert.ok(report.reading.blankMs < 150, 'A blank viewport interrupted reading');
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  try { await browser.close(); }
  finally { await writeFile(option('output'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 }); }
}
