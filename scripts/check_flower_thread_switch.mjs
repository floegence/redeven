import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDesktopTestSession } from './desktop_test_session.mjs';
import { collectThreadSwitch } from './flower_thread_switch_collector.mjs';
import { assertClosedHistory, measureClosedHistory } from './flower_closed_history_qualification.mjs';
import { evaluateThreadSwitch, switchBudget } from './flower_thread_switch_contract.mjs';
import { historyGapCoverage } from './flower_history_qualification_contract.mjs';
const root = path.resolve(import.meta.dirname, '..');
const argument = name => process.argv.find(value => value.startsWith('--' + name + '='))?.slice(name.length + 3);
const external = argument('fixture');
assert.ok(process.argv.slice(2).every(value => /^(--fixture|--output|--threads)=/u.test(value)), 'No workload or budget overrides');
const output = argument('output') ?? path.join(await mkdtemp(path.join(tmpdir(), 'flower-switch-evidence-')), 'report.json');
await mkdir(path.dirname(output), { recursive: true });
const source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const sourceDirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim() !== '';
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 3600000 });
await session.run(async () => {
 const temporary = await session.directory(await mkdtemp(path.join(tmpdir(), 'flower-switch-runtime-')));
 const dist = path.join(temporary, 'dist'), state = path.join(temporary, 'state'), ai = path.join(state, 'ai');
 let info, manifest, backend;
 if (external) info = JSON.parse(await readFile(external, 'utf8'));
 else {
  assert.equal(sourceDirty, false, 'Formal qualification requires clean committed source');
  await mkdir(state);
  await writeFile(path.join(state, 'qualification-owner.json'), JSON.stringify({ purpose: 'thread-open-qualification' }));
  const module = JSON.parse(execFileSync('go', ['list', '-m', '-json', 'github.com/floegence/floret/v7'], { cwd: root, env: { ...process.env, GOWORK: 'off' }, encoding: 'utf8' }));
  assert.ok(!module.Replace && module.Version && module.Dir, 'Only the published upstream writer owns canonical fixture records');
  const mounted = process.env.REDEVEN_SWITCH_PUBLISHED_FIXTURE;
  if (mounted) {
   const provenance = JSON.parse(await readFile(path.join(mounted, 'writer.json'), 'utf8'));
   assert.equal(provenance.module, module.Path); assert.equal(provenance.version, module.Version); assert.equal(provenance.sum, module.Sum);
   await cp(path.join(mounted, 'ai'), ai, { recursive: true, errorOnExist: true, force: false });
   const { verifySwitchFixture } = await import('./flower_switch_fixture.mjs');
   await verifySwitchFixture(ai);
  } else {
   await mkdir(ai);
   const seed = await session.spawn('go', ['test', './runtime', '-run', '^TestWriteLongThreadQualificationFixture$', '-count=1', '-v', '-timeout=45m'], {
   cwd: module.Dir, env: { ...process.env, GOWORK: 'off', FLORET_LONG_THREAD_FIXTURE_DIR: ai, FLORET_LONG_THREAD_FIXTURE_SCALE: '100', FLORET_LONG_THREAD_FIXTURE_SINGLE_TURN: '0' }, stdio: 'inherit',
  }, { kind: 'published-history-writer', allowCleanExit: true });
   await session.wait(seed, 2700000); assert.equal(seed.exitCode, 0);
  }
  manifest = JSON.parse(await readFile(path.join(ai, 'manifest.json'), 'utf8'));
  assert.ok(manifest.items >= switchBudget.minimumItems);
  const build = await session.spawn(process.execPath, ['scripts/qualify_flower_cpu.mjs', '--build', '--dist=' + dist], { cwd: root, stdio: 'inherit' }, { kind: 'qualification-build', allowCleanExit: true });
  await session.wait(build, 180000); assert.equal(build.exitCode, 0);
  const log = createWriteStream(output + '.runtime.log');
  await session.defer('runtime log', () => new Promise(resolve => log.end(resolve)));
  backend = await session.spawn('go', ['test', './internal/codeapp/appserver', '-run', '^TestServerFlowerHistoryScrollQualification$', '-count=1', '-v', '-timeout=15m'], {
   cwd: root, env: { ...process.env, GOWORK: 'off', REDEVEN_HISTORY_HTTP_STATE: state, REDEVEN_THREAD_OPEN_ID: manifest.thread_id, REDEVEN_THREAD_OPEN_DIST: dist, REDEVEN_THREAD_OPEN_SYNTHETIC: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  }, { kind: 'product-http-fixture', allowCleanExit: true });
  backend.stdout.pipe(log, { end: false }); backend.stderr.pipe(log, { end: false });
  const deadline = Date.now() + 180000;
  while (!info) {
   try { info = JSON.parse(await readFile(path.join(state, 'fixture.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
   assert.equal(backend.exitCode, null, 'Fixture must remain alive'); assert.ok(Date.now() < deadline, 'Fixture startup deadline');
   if (!info) await new Promise(resolve => setTimeout(resolve, 200));
  }
 }
 const port = Number(new URL(info.url).port);
 assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
 const origin = `http://127.0.0.1:${port}`;
 assert.equal(info.url, origin);
 if (backend) await session.defer('read-only fixture', async () => { await fetch(origin + '/fixture?op=quit', { redirect: 'error' }); await session.wait(backend, 15000); });
 const require = createRequire(path.join(root, 'internal/envapp/ui_src/package.json'));
 const desktop = createRequire(path.join(root, 'desktop/package.json'));
 const { _electron: electron, chromium } = require('playwright');
 const electronLaunch = performance.now();
 const application = await session.launchElectron(electron, { chromiumSandbox: true, executablePath: desktop('electron'), args: [path.join(root, 'internal/flower_ui/testing/performance/desktop.cjs'), '--redeven-smoke-run=long-thread-gate'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, FLOWER_PERF_PROFILE: path.join(temporary, 'profile'), FLOWER_PERF_URL: origin + '/?cpu=1&edit-reads=1&thread=' } });
 const page = await application.firstWindow();
 const ids = argument('threads')?.split(',') ?? [info.thread, info.control];
 assert.ok(ids.length >= 2 && ids.every(Boolean));
 await page.locator('[data-thread-id=' + JSON.stringify(ids[0]) + '] .flower-thread-card-select-button').waitFor({ state: 'visible' });
 const electronToSidebarMs = performance.now() - electronLaunch;
 const report = { source, sourceDirty, upstream: execFileSync('go', ['list', '-m', '-f', '{{.Version}}', 'github.com/floegence/floret/v7'], { cwd: root, env: { ...process.env, GOWORK: 'off' }, encoding: 'utf8' }).trim(), manifest, ...await collectThreadSwitch(page, ids, info.synthetic ? info.control : undefined) };
 report.acceptance = evaluateThreadSwitch(report);
 report.electronToSidebarMs = electronToSidebarMs;
 await writeFile(output, JSON.stringify(report, null, 2));
 const openSyntheticReply = async client => {
   const turn = client.locator('.flower-reading-timeline > [data-flower-turn-id]').last();
   const disclosure = turn.locator('.flower-turn-summary-button').first();
   await disclosure.waitFor({ state: 'visible' });
   assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
   const final = turn.locator('xpath=following-sibling::*[1]').locator('[data-flower-message-role="assistant"] .flower-chat-md-content');
   assert.match(await final.innerText(), /Synthetic evidence/u);
   await disclosure.click();
   const sequence = turn.locator('.flower-tool-sequence-toggle').first();
   assert.equal(await sequence.getAttribute('aria-expanded'), 'false');
   await sequence.click();
   const tool = turn.locator('.flower-activity-inline-button').first();
   await tool.waitFor({ state: 'visible' });
   return { disclosure, tool: tool.locator('xpath=ancestor::*[@data-flower-reading-node][1]') };
 };
 if (!external || info.synthetic === true) {
   assert.equal(report.samples[0].presentation, 'assistant');
   assert.ok(Number.isFinite(report.samples[0].firstContentMs));
   await page.locator('[data-thread-id=' + JSON.stringify(ids[0]) + '] .flower-thread-card-select-button').click();
   const viewport = page.locator('.flower-chat-transcript');
   await page.waitForFunction(id => document.querySelector('main')?.dataset.flowerSelectedThreadId === id && !document.querySelector('[data-flower-tail-preparing="true"]') && document.querySelector('[data-flower-turn-header]'), ids[0]);
   const { disclosure, tool } = await openSyntheticReply(page);
   report.expandedTool = await tool.getAttribute('data-flower-reading-node');
   assert.ok(report.expandedTool);
   await disclosure.click();
   assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
   const requests = new Map(), transfers = [];
   await page.route(url => url.pathname === '/fixture' && url.searchParams.get('op') === 'reading_page', async route => {
     requests.set(route.request(), { at: Date.now(), input: route.request().postDataJSON() });
     await new Promise(resolve => setTimeout(resolve, 150));
     await route.continue();
   });
   page.on('requestfinished', request => { if (requests.has(request)) transfers.push(request.sizes()); });
   await viewport.evaluate(element => {
     const audit = window.readingAudit = { active: true, frames: 0, blank: 0, loading: 0, ids: new Set(), geometry: [] };
     document.addEventListener('click', event => {
       if (event.isTrusted && event.target.closest('[data-flower-scroll-to-latest]')) {
         audit.returnAt = performance.timeOrigin + event.timeStamp;
         audit.missingTail = !!element.querySelector('[data-flower-reading-boundary="after"]');
       }
     }, { capture: true, once: true });
     const sample = () => {
       if (!audit.active) return;
       const bounds = element.getBoundingClientRect();
       audit.geometry.push({ at: performance.now(), height: bounds.height, gaps: Array.from(element.querySelectorAll('[data-flower-reading-boundary]'), node => {
         const rect = node.getBoundingClientRect();
         return [rect.top - bounds.top, rect.bottom - bounds.top];
       }) });
       const rows = [...element.querySelectorAll('[data-flower-message-id], [data-flower-turn-header]')].filter(row => {
         const box = row.getBoundingClientRect();
         return box.height > 0 && box.top < bounds.bottom && box.bottom > bounds.top && row.checkVisibility({ visibilityProperty: true });
       });
       audit.frames++; if (!rows.length) audit.blank++;
       for (const row of rows) audit.ids.add(row.dataset.flowerMessageId ?? row.dataset.flowerTurnHeader);
       if (element.closest('main')?.querySelector('.flower-history-loading-notice')?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) audit.loading++;
       requestAnimationFrame(sample);
     };
     sample();
   });
   const box = await viewport.boundingBox();
   await page.mouse.move(box.x + 16, box.y + box.height / 2);
   for (let step = 0; step < 30; step++) await page.mouse.wheel(0, -180);
   await page.waitForFunction(() => window.readingAudit.ids.size >= 8);
   await page.locator('[data-flower-scroll-to-latest]').click();
   await page.waitForFunction(() => { const viewport = document.querySelector('.flower-chat-transcript'); return viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 2; });
   await page.waitForTimeout(300);
   report.fling = await page.evaluate(() => { const audit = window.readingAudit; audit.active = false; return { frames: audit.frames, blankFrames: audit.blank, loadingFrames: audit.loading, distinct: audit.ids.size, returnAt: audit.returnAt, missingTail: audit.missingTail }; });
   const tail = viewport.locator('.flower-reading-timeline > [data-flower-reading-node]').last().locator('[data-flower-message-role="assistant"] .flower-chat-md-content');
   assert.ok(await tail.evaluate(label => {
     const bounds = label.closest('.flower-chat-transcript').getBoundingClientRect(), box = label.getBoundingClientRect();
     return label.textContent.includes('Synthetic evidence') && box.height > 0 && box.bottom > bounds.top && box.bottom <= bounds.bottom + 1;
   }), 'Return to latest must show the end of the final reply');
   report.fling.gapCoverage = historyGapCoverage(await page.evaluate(() => window.readingAudit.geometry));
   const sizes = await Promise.all(transfers);
   const returnRequests = [...requests.values()].filter(request => request.at >= report.fling.returnAt).map(request => request.input);
   Object.assign(report.fling, { reads: requests.size, returnReads: returnRequests.length, returnRequests,
     completedReads: sizes.length, requestBodyBytes: sizes.reduce((sum, value) => sum + value.requestBodySize, 0), responseBodyBytes: sizes.reduce((sum, value) => sum + value.responseBodySize, 0) });
 }
 await writeFile(output, JSON.stringify(report, null, 2));
 if (!external || info.synthetic === true) {
   report.closedHistory = await measureClosedHistory(page);
   await writeFile(output, JSON.stringify(report, null, 2));
   assertClosedHistory(report.closedHistory);
 }
 if (report.fling) {
   const fling = report.fling;
   assert.ok(Number.isFinite(fling.returnAt) && fling.completedReads > 0 && fling.reads > 0 && !fling.blankFrames && !fling.loadingFrames && fling.gapCoverage.longestMs < 150, JSON.stringify(fling));
   assert.ok(fling.returnReads <= Number(fling.missingTail) && fling.returnRequests.every(input => input.parent?.kind === '' && input.parent.id === '' && input.direction === 'before' && !input.cursor && !input.start_at && input.limit === 40), JSON.stringify(fling));
 }
 if (info.synthetic) {
   const verifyOutage = async client => {
     let failures = 0;
     const stream = url => url.pathname === '/live';
     await client.route(stream, route => { failures++; return route.fulfill({ status: 503, body: 'Unavailable' }); });
     const history = (id, observed) => client.waitForResponse(response => {
       const url = new URL(response.url());
       return url.pathname === '/fixture' && url.searchParams.get('op') === 'history' && url.searchParams.get('id') === id
         && response.ok() && Boolean(response.request().postDataJSON()?.observer_id) === observed;
     });
     await client.goto(origin + '/?window=1&thread=');
     for (const id of [info.control, info.thread]) {
       await Promise.all([history(id, false), client.locator('[data-thread-id=' + JSON.stringify(id) + '] .flower-thread-card-select-button').click()]);
     }
     const { tool } = await openSyntheticReply(client);
     const last = await tool.getAttribute('data-flower-reading-node');
     assert.ok(last);
     if (failures < 2) await client.waitForResponse(response => stream(new URL(response.url())) && response.status() === 503);
     assert.ok(failures >= 2);
     await Promise.all([history(info.thread, true), client.unroute(stream)]);
     await client.locator('[data-flower-reading-node=' + JSON.stringify(last) + '] .flower-activity-inline-button').waitFor({ state: 'visible' });
     return { failedHandshakes: failures, observedHandoff: true, sameTool: true };
   };
   report.outage = { electron: await verifyOutage(page) };
   const browser = await session.launchBrowser(chromium, { chromiumSandbox: true });
   try { report.outage.chromium = await verifyOutage(await browser.newPage()); }
   finally { await session.closeBrowser(browser); }
   await writeFile(output, JSON.stringify(report, null, 2));
 }
 console.log(JSON.stringify({ evidence: output, ...report.acceptance }));
 assert.equal(report.acceptance.passed, true, report.acceptance.failures.join(', '));
});
