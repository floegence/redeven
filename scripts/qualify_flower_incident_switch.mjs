import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { distribution } from './flower_long_thread_contract.mjs';
import { switchBudget } from './flower_thread_switch_contract.mjs';
import { measureFlowerSelection } from './flower_thread_switch_collector.mjs';
import { assertStableTraversal, measureClosedHistory } from './flower_closed_history_qualification.mjs';
import { inspectFlowerDisclosures } from './flower_reading_disclosure_qualification.mjs';

const option = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const fixture = JSON.parse(await readFile(option('fixture'), 'utf8'));
assert.equal(fixture.boundary, 'product-http');
const ids = option('threads')?.split(',') ?? [];
assert.ok(ids.length >= 2 && ids.every(Boolean) && new Set(ids).size === ids.length);
const output = option('output');
assert.ok(output);
assert.equal(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(), '', 'Committed source required');
const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const require = createRequire(new URL('../internal/envapp/ui_src/package.json', import.meta.url));
const browser = await require('playwright').chromium.launch({ chromiumSandbox: true });
const report = { source, browser: browser.version(), samples: [], traversal: [], editRequests: 0, errors: [], passed: false };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/fixture' && url.searchParams.get('op') === 'message_edit') report.editRequests++;
  });
  page.on('pageerror', () => report.errors.push('renderer'));
  page.on('response', response => {
    if (!response.ok() && new URL(response.url()).pathname === '/fixture') report.errors.push(`HTTP ${response.status()}`);
  });
  await page.goto(`${fixture.url}/?cpu=1&thread=`);
  for (let index = 0; index < ids.length + switchBudget.warmSamples; index++) {
    const id = ids[index % ids.length];
    report.samples.push({ id, cold: index < ids.length, ...await measureFlowerSelection(page, id, 'canonical-tail') });
  }
  report.cold = distribution(report.samples.filter(sample => sample.cold).map(sample => sample.ms));
  report.warm = distribution(report.samples.filter(sample => !sample.cold).map(sample => sample.firstInteractiveMs));
  let selected = report.samples.at(-1).id;
  for (const id of ids) {
    if (id !== selected) await measureFlowerSelection(page, id, 'canonical-tail');
    selected = id;
    const opening = report.samples.find(sample => sample.id === id);
    if (opening.interruptedTurn) {
      const latest = page.locator(`[data-flower-turn-header=${JSON.stringify(opening.interruptedTurn)}] .flower-turn-summary-button`);
      assert.equal(await latest.getAttribute('aria-expanded'), 'true');
      await latest.click();
      assert.equal(await latest.getAttribute('aria-expanded'), 'false');
    }
    const audit = await measureClosedHistory(page, opening.openingComplete);
    report.traversal.push({ id, ...audit });
  }
  report.disclosures = { steps: [] };
  assert.equal(report.editRequests, 0, 'Reading and switching must never prepare an editing draft');
  await inspectFlowerDisclosures(browser, fixture.url, ids[0], report.disclosures);
  for (const audit of report.traversal) {
    assert.ok(audit.turns >= 20 || audit.reachedStart, 'Shorter real histories must reach the start');
    assertStableTraversal(audit);
  }
  report.passed = !report.errors.length && report.samples.some(sample => sample.presentation === 'assistant' && Number.isFinite(sample.firstReplyMs))
    && report.cold.max <= switchBudget.coldMs && report.warm.max <= switchBudget.warmMaxMs;
  assert.ok(report.passed, 'Real thread opening or switching missed its budget');
} catch (error) {
  report.failure = error.message;
  throw error;
} finally {
  try { await browser.close(); }
  finally { await writeFile(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 }); }
}
