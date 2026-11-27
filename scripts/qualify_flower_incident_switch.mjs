import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { distribution } from './flower_long_thread_contract.mjs';
import { switchBudget } from './flower_thread_switch_contract.mjs';

const option = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const fixture = JSON.parse(await readFile(option('fixture'), 'utf8'));
assert.equal(fixture.boundary, 'product-http');
const ids = option('threads')?.split(',') ?? [];
assert.ok(ids.length === 2 && ids.every(Boolean) && ids[0] !== ids[1]);
const output = option('output');
assert.ok(output);
assert.equal(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(), '', 'Committed source required');
const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const require = createRequire(new URL('../internal/envapp/ui_src/package.json', import.meta.url));
const browser = await require('playwright').chromium.launch();
const report = { source, browser: browser.version(), samples: [], errors: [], passed: false };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', () => report.errors.push('renderer'));
  page.on('response', response => {
    if (!response.ok() && new URL(response.url()).pathname === '/fixture') report.errors.push(`HTTP ${response.status()}`);
  });
  await page.goto(`${fixture.url}/?cpu=1&thread=`);
  for (let index = 0; index < ids.length + switchBudget.warmSamples; index++) {
    const id = ids[index % ids.length];
    const button = page.locator(`[data-thread-id=${JSON.stringify(id)}] .flower-thread-card-select-button`);
    await button.scrollIntoViewIfNeeded();
    await page.evaluate(id => {
      window.incidentSwitchMs = undefined;
      const click = event => {
        if (!event.isTrusted || event.target.closest('[data-thread-id]')?.dataset.threadId !== id) return;
        document.removeEventListener('click', click, true);
        const start = performance.now();
        let stable = 0;
        const sample = () => {
          const main = document.querySelector('[data-flower-selected-thread-id]');
          const view = main?.querySelector('.flower-chat-transcript')?.getBoundingClientRect();
          const editor = main?.querySelector('.flower-composer textarea');
          const readable = view && [...main.querySelectorAll('.flower-chat-md-content,.flower-failure-label,.flower-message-block-stack-user')].some(node => {
            const rect = node.getBoundingClientRect();
            return rect.height > 0 && node.checkVisibility({ visibilityProperty: true })
              && Math.min(rect.bottom, view.bottom) - Math.max(rect.top, view.top) >= Math.min(rect.height, 20);
          });
          const ready = main?.dataset.flowerSelectedThreadId === id && !main.dataset.flowerPendingThreadId
            && main.dataset.flowerSelectedThreadLoading === 'false' && readable && editor && !editor.disabled && editor.getBoundingClientRect().height > 0
            && !main.querySelector('[data-flower-tail-preparing=true],.flower-thread-load-error,.flower-thread-sync-error');
          stable = ready ? stable + 1 : 0;
          if (stable === 3) window.incidentSwitchMs = performance.now() - start;
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      };
      document.addEventListener('click', click, true);
    }, id);
    await button.click();
    await page.waitForFunction(() => window.incidentSwitchMs !== undefined, undefined, { timeout: 45000 });
    report.samples.push({ id, cold: index < ids.length, ms: await page.evaluate(() => window.incidentSwitchMs) });
  }
  report.cold = distribution(report.samples.filter(sample => sample.cold).map(sample => sample.ms));
  report.warm = distribution(report.samples.filter(sample => !sample.cold).map(sample => sample.ms));
  report.passed = !report.errors.length && report.cold.max <= switchBudget.coldMs && report.warm.p95 < switchBudget.warmP95Ms;
  assert.ok(report.passed, 'Real thread opening or switching missed its budget');
} finally {
  try { await browser.close(); }
  finally { await writeFile(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 }); }
}
