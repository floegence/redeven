import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createDesktopTestSession } from './desktop_test_session.mjs';
import { assertHistoryTraversal, readingOrdinals } from './flower_history_qualification_contract.mjs';
import { observeHistoryProse } from './flower_history_prose_probe.mjs';
import { measureFlowerSelection } from './flower_thread_switch_collector.mjs';
import { switchBudget, validHistoryTiming, validSelectionTiming } from './flower_thread_switch_contract.mjs';

const root = process.cwd();
const argument = name => process.argv.find(value => value.startsWith('--' + name + '='))?.slice(name.length + 3);
const fixtureArgument = argument('fixture'), outputArgument = argument('output');
assert.ok(fixtureArgument && outputArgument, 'Provide --fixture and --output. The backend must use an isolated consistent copy.');
const fixture = path.resolve(fixtureArgument), output = path.resolve(outputArgument);
const maximumInteractiveMs = argument('max-interactive-ms');
const historyScrollSteps = Number(argument('history-scroll-steps') ?? 0);
const historyScrollPixels = Number(argument('history-scroll-pixels') ?? 900);
const stabilitySeconds = Number(argument('stability-seconds') ?? 0);
assert.ok(stabilitySeconds === 0 || Number.isInteger(stabilitySeconds) && stabilitySeconds >= 1800 && stabilitySeconds <= 3600,
  'Explicit stability qualification runs for 1800–3600 seconds.');
const visualFrames = process.argv.includes('--visual-frames');
assert.ok(!visualFrames || !process.argv.includes('--profile') && !process.argv.includes('--trace') && maximumInteractiveMs === undefined,
  'Visual frame capture runs separately from performance qualification.');
assert.ok(Number.isInteger(historyScrollSteps) && historyScrollSteps >= 0 && historyScrollSteps <= 500, 'Use 0–500 --history-scroll-steps.');
assert.ok(Number.isInteger(historyScrollPixels) && historyScrollPixels > 0 && historyScrollPixels <= 900, 'Use 1–900 --history-scroll-pixels.');
if (maximumInteractiveMs !== undefined) assert.ok(Number.isFinite(Number(maximumInteractiveMs)) && Number(maximumInteractiveMs) > 0, 'Provide a positive --max-interactive-ms.');
const info = JSON.parse(await readFile(fixture, 'utf8'));
const require = createRequire(path.join(root, 'internal/envapp/ui_src/package.json'));
const desktop = createRequire(path.join(root, 'desktop/package.json'));
const { _electron: electron } = require('playwright');
const evidence = { fixture: info, measurementMode: visualFrames ? 'visual' : 'timing', historyScrollPixels, requests: [], errors: [], opening: undefined, stability: [] };
await mkdir(path.dirname(output), { recursive: true });
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 180000 + historyScrollSteps * 1600 + stabilitySeconds * 1000 });
try {
  await session.run(async () => {
    const application = await session.launchElectron(electron, {
      chromiumSandbox: true,
      executablePath: desktop('electron'),
      args: [path.join(root, 'internal/flower_ui/testing/performance/desktop.cjs'), '--redeven-smoke-run=thread-open'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, FLOWER_PERF_PROFILE: output + '.profile', FLOWER_PERF_URL: info.url + '/?cpu=1&thread=' },
    });
    const page = await application.firstWindow();
    if (stabilitySeconds > 0 || visualFrames) {
      const window = await application.browserWindow(page);
      await window.evaluate(native => native.setIgnoreMouseEvents(true));
    }
    const filmstrip = visualFrames ? await page.context().newCDPSession(page) : undefined;
    let filmstripStopped = false;
    const paints = [];
    const writes = new Set();
    if (filmstrip) {
      await mkdir(output + '.frames', { recursive: true });
      filmstrip.on('Page.screencastFrame', frame => {
        const index = paints.length;
        paints.push({ index, metadata: frame.metadata });
        const write = writeFile(path.join(output + '.frames', String(index).padStart(6, '0') + '.jpg'), Buffer.from(frame.data, 'base64'))
          .catch(error => { evidence.errors.push({ visualFrame: index, error: String(error) }); })
          .finally(async () => {
            await filmstrip.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
            writes.delete(write);
          });
        writes.add(write);
      });
      await filmstrip.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 });
    }
    const pending = [];
    const ordinals = readingOrdinals(info.thread);
    const activityFields = [];
    const activityValues = [];
    const activityOwners = new Map();
    const historyReads = new Set();
    let historyReadRevision = 0;
    try {
    page.on('pageerror', error => evidence.errors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') evidence.errors.push(message.text()); });
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/fixture' && ['history', 'history_page', 'reading_page', 'reading_details', 'history_item', 'history_body', 'parent_events'].includes(url.searchParams.get('op'))) {
        historyReads.add(request);
        historyReadRevision++;
      }
    });
    page.on('requestfinished', request => historyReads.delete(request));
    page.on('requestfailed', request => historyReads.delete(request));
    page.on('response', response => {
      const request = response.request(), url = new URL(response.url());
      if (url.pathname !== '/fixture') return;
      pending.push((async () => {
        const bytes = await response.body();
        const body = response.ok() && url.searchParams.get('op') === 'history' ? JSON.parse(bytes.toString()) : undefined;
        if (historyScrollSteps && response.ok()) {
          if (body?.window?.reading_page) ordinals.observe(body.window.reading_page);
          if (url.searchParams.get('op') === 'reading_page') ordinals.observe(JSON.parse(bytes.toString()));
        }
        if (response.ok() && url.searchParams.get('op') === 'activity_field') activityFields.push(JSON.parse(bytes.toString()));
        if (response.ok() && url.searchParams.get('op') === 'activity_value') activityValues.push(JSON.parse(bytes.toString()));
        for (const item of body?.current?.items ?? []) {
          if (item.activity) for (const id of [item.id, item.activity.tool_id, item.activity.item_id].filter(Boolean)) activityOwners.set(id, item.id);
        }
        evidence.requests.push({ op: url.searchParams.get('op'), status: response.status(), bytes: bytes.length,
          input: request.postData(), timing: request.timing(), window: body?.window ?? body?.current?.window });
        if (!response.ok()) evidence.errors.push({ op: url.searchParams.get('op'), status: response.status(), error: bytes.toString() });
      })().catch(error => {
        const op = url.searchParams.get('op'), failure = request.failure();
        // Navigation cancels superseded body/parent-event demands after headers.
        // CDP cannot retrieve those bodies; retain the exact canceled request.
        if (failure?.errorText === 'net::ERR_ABORTED' && ['history_body', 'parent_events'].includes(op)) {
          (evidence.cancelledReads ??= []).push({ op, input: request.postData(), timing: request.timing() });
        } else evidence.errors.push({ error: String(error), op, failure, timing: request.timing() });
      }));
    });
    const target = page.locator('[data-thread-id=' + JSON.stringify(info.thread) + '] .flower-thread-card-select-button');
    await target.scrollIntoViewIfNeeded();
    const profiler = process.argv.includes('--profile') ? await page.context().newCDPSession(page) : undefined;
    if (profiler) { await profiler.send('Profiler.enable'); await profiler.send('Profiler.start'); }
    const tracer = process.argv.includes('--trace') ? await page.context().newCDPSession(page) : undefined;
    if (tracer) await tracer.send('Tracing.start', { categories: 'devtools.timeline,blink,cc,toplevel,disabled-by-default-devtools.timeline', transferMode: 'ReturnAsStream' });
    await page.evaluate(id => {
      window.threadOpenEvidence = { frames: [], clickedAt: undefined, interactiveAt: undefined, longTasks: [] };
      new PerformanceObserver(list => window.threadOpenEvidence.longTasks.push(...list.getEntries().map(entry => ({ start: entry.startTime, duration: entry.duration }))))
        .observe({ type: 'longtask', buffered: false });
      const click = event => {
        if (event.target.closest('[data-thread-id]')?.getAttribute('data-thread-id') !== id) return;
        document.removeEventListener('click', click, true);
        const evidence = window.threadOpenEvidence;
        evidence.clickedAt = event.timeStamp; evidence.trusted = event.isTrusted;
        let candidate;
        let stableFrames = 0;
        const check = () => {
          const main = document.querySelector('main[data-flower-selected-thread-id]');
          const selected = main?.getAttribute('data-flower-selected-thread-id') === id;
          const editor = main?.querySelector('.flower-composer textarea');
          const loading = main?.getAttribute('data-flower-selected-thread-loading');
          const messages = selected ? main.querySelectorAll('[data-flower-message-id]').length : 0;
          const failed = Boolean(main?.querySelector('.flower-thread-load-error,.flower-thread-sync-error'));
          const viewport = main?.querySelector('.flower-chat-transcript');
          const bounds = viewport?.getBoundingClientRect();
          const visible = node => {
            const box = node.getBoundingClientRect();
            return bounds && box.width > 0 && box.height > 0 && box.bottom > bounds.top && box.top < bounds.bottom
              && node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
          };
          const pending = main ? [...main.querySelectorAll('.flower-history-body-control,[data-flower-history-body-pending],[data-flower-history-gap],[data-parent-event-gap]')].filter(visible).length : 0;
          const content = main ? [...main.querySelectorAll('[data-flower-message-id],[data-parent-event]')].filter(visible) : [];
          const last = content.at(-1);
          const y = last?.getBoundingClientRect().top;
          const preparing = viewport?.getAttribute('data-flower-tail-preparing') === 'true' || Boolean(viewport?.querySelector('.flower-transcript-stack[inert]'));
          const ready = Boolean(selected && loading === 'false' && content.length && editor && !editor.disabled && !editor.readOnly && !failed && !pending && !preparing);
          if (ready && candidate?.node === last && Math.abs(candidate.y - y) <= 1) stableFrames++;
          else { candidate = ready ? { node: last, y } : undefined; stableFrames = ready ? 1 : 0; }
          evidence.frames.push({ at: performance.now(), selected, loading, messages, visible: content.length, pending, failed, preparing, stableFrames,
            lastID: last?.getAttribute('data-flower-message-id') ?? last?.getAttribute('data-parent-event'), y, visibility: document.visibilityState,
            scrollTop: viewport?.scrollTop, scrollHeight: viewport?.scrollHeight });
          if (ready && stableFrames >= 3) {
            evidence.readyAt = performance.now();
            editor.focus(); evidence.focused = document.activeElement === editor; evidence.interactiveAt = performance.now();
            const retained = [...document.querySelectorAll('[data-flower-message-id]')].at(-1);
            if (!viewport || !retained) throw new Error('Missing transcript.');
            const message = retained.getAttribute('data-flower-message-id'), initial = retained.getBoundingClientRect().top;
            const frames = window.threadOpenStability = [];
            const observe = () => {
              frames.push({ sameNode: document.querySelector('[data-flower-message-id=' + JSON.stringify(message) + ']') === retained,
                displacement: Math.abs(retained.getBoundingClientRect().top - initial),
                failed: Boolean(document.querySelector('.flower-thread-load-error,.flower-thread-sync-error')),
                loading: document.querySelector('main[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-loading') !== 'false' });
              if (frames.length < 90) requestAnimationFrame(observe);
            };
            requestAnimationFrame(observe);
          } else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      };
      document.addEventListener('click', click, true);
    }, info.thread);
    if (info.synthetic && historyScrollSteps && !visualFrames) {
      evidence.selection = await measureFlowerSelection(page, info.thread, 'canonical-tail');
      assert.ok(validSelectionTiming(evidence.selection) && validHistoryTiming(evidence.selection), 'Missing cold history timing.');
      assert.ok(evidence.selection.ms <= switchBudget.coldMs, 'Cold history opening exceeded the switch budget.');
    } else await target.click();
    await page.waitForFunction(() => window.threadOpenEvidence.interactiveAt !== undefined, undefined, { timeout: 60000 });
    evidence.opening = await page.evaluate(() => {
      const value = window.threadOpenEvidence;
      return { ...value, interactiveMs: value.interactiveAt - value.clickedAt, readyMs: value.readyAt - value.clickedAt };
    });
    if (profiler) await writeFile(output + '.cpuprofile', JSON.stringify((await profiler.send('Profiler.stop')).profile));
    if (tracer) {
      const completed = new Promise(resolve => tracer.once('Tracing.tracingComplete', resolve));
      await tracer.send('Tracing.end');
      const { stream } = await completed;
      const chunks = [];
      for (;;) {
        const chunk = await tracer.send('IO.read', { handle: stream });
        chunks.push(chunk.base64Encoded ? Buffer.from(chunk.data, 'base64').toString() : chunk.data);
        if (chunk.eof) break;
      }
      await tracer.send('IO.close', { handle: stream });
      await writeFile(output + '.trace.json', chunks.join(''));
    }
    await page.waitForFunction(() => window.threadOpenStability?.length === 90);
    evidence.stability = await page.evaluate(() => window.threadOpenStability);
    const editor = page.locator('.flower-composer textarea');
    await editor.click();
    assert.equal(await editor.evaluate(node => node === document.activeElement), true);
    await editor.pressSequentially('Qualification draft');
    assert.equal(await editor.inputValue(), 'Qualification draft');
    await editor.fill('');
    if (process.argv.includes('--interactions')) {
      const viewport = page.locator('.flower-chat-transcript');
      const failures = '.flower-thread-load-error,.flower-thread-sync-error,.flower-history-navigation[role="alert"],.flower-history-body-control[aria-busy="false"]';
      const checkReady = async () => {
        await page.waitForFunction(() => {
          const viewport = document.querySelector('.flower-chat-transcript');
          const bounds = viewport?.getBoundingClientRect();
          return bounds && ![...viewport.querySelectorAll('.flower-history-body-control,[data-flower-history-body-pending],[data-flower-history-gap],[data-parent-event-gap]')].some(node => {
            const box = node.getBoundingClientRect();
            return box.height > 0 && box.bottom > bounds.top && box.top < bounds.bottom;
          });
        }, undefined, { timeout: 60000 });
        assert.equal(await page.locator(failures).count(), 0);
        assert.equal(await viewport.getByRole('button', { name: /^(Load (earlier|newer)|Earlier messages|Newer messages)$/i }).count(), 0);
      };
      const settleReading = async () => {
        const deadline = Date.now() + 60000;
        let stableFrames = 0, revision = historyReadRevision;
        while (stableFrames < 3) {
          const moving = await viewport.evaluate(node => new Promise(resolve => requestAnimationFrame(() => resolve(
            [...node.querySelectorAll('[data-state]')].some(element => ['opening', 'closing'].includes(element.getAttribute('data-state'))),
          ))));
          stableFrames = !historyReads.size && revision === historyReadRevision && !moving ? stableFrames + 1 : 0;
          revision = historyReadRevision;
          assert.ok(Date.now() < deadline, 'History reads and disclosure motion must settle before inspecting their current owners.');
        }
        await Promise.all(pending);
        await checkReady();
      };
      const revealSection = async control => {
        const section = control.locator('xpath=ancestor::*[@data-flower-history-section][1]');
        if (await section.count()) {
          await section.scrollIntoViewIfNeeded();
          await page.waitForFunction(key => [...document.querySelectorAll('[data-flower-history-section]')]
            .some(node => node.getAttribute('data-flower-history-section') === key && node.getAttribute('data-flower-history-mounted') === 'true'),
          await section.getAttribute('data-flower-history-section'), { timeout: 15000 });
        }
        await control.scrollIntoViewIfNeeded();
      };
      const revealToolParents = async row => {
        const opened = new Set();
        for (;;) {
          await settleReading();
          const owner = await row.evaluate(node => {
            const ancestors = [];
            for (let parent = node.parentElement; parent; parent = parent.parentElement) {
              if (parent.matches('.flower-turn-row-viewport,.flower-tool-sequence-body[id]')) ancestors.unshift(parent.id);
            }
            const controls = [...document.querySelectorAll('.flower-turn-summary-button,.flower-tool-sequence-toggle')];
            return ancestors.find(id => controls.some(control => control.getAttribute('aria-controls')?.split(/\s+/u).includes(id)
              && control.getAttribute('aria-expanded') === 'false'));
          });
          if (!owner) break;
          assert.ok(!opened.has(owner), 'An explicitly opened tool owner must not collapse again during inspection.');
          opened.add(owner);
          const control = page.locator('.flower-turn-summary-button[aria-controls~=' + JSON.stringify(owner)
            + '],.flower-tool-sequence-toggle[aria-controls~=' + JSON.stringify(owner) + ']').first();
          await revealSection(control);
          await control.click();
        }
        await revealSection(row);
      };
      evidence.interactions = [];
      await page.screenshot({ path: output + '.opened.png' });
      const visibleProcessControls = () => viewport.locator('.flower-turn-summary-button').evaluateAll(nodes => nodes.filter(node => {
        const bounds = node.closest('.flower-chat-transcript')?.getBoundingClientRect();
        const box = node.getBoundingClientRect();
        return bounds && box.height > 0 && box.bottom > bounds.top && box.top < bounds.bottom
          && node.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true });
      }).map(node => node.closest('[data-flower-turn-id]')?.getAttribute('data-flower-turn-id')).filter(Boolean));
      await settleReading();
      let visibleProcesses = await visibleProcessControls();
      for (let step = 0; step < 80 && visibleProcesses.length === 0; step++) {
        const box = await viewport.boundingBox();
        assert.ok(box, 'The transcript must remain mounted.');
        await page.mouse.move(box.x + 16, box.y + box.height / 2);
        await page.mouse.wheel(0, -Math.min(box.height / 2, 180));
        await page.waitForTimeout(350);
        await settleReading();
        evidence.interactions.push({ action: 'scroll-earlier', step });
        visibleProcesses = await visibleProcessControls();
      }
      // Completed work is intentionally collapsed. Exercise the actual nesting
      // before requiring a tool body, rather than silently skipping this check.
      let selectedTurn;
      assert.ok(visibleProcesses.length, 'Historical reading must expose a visible work-process control.');
      for (const turnID of visibleProcesses.reverse()) {
        const process = viewport.locator('[data-flower-turn-id=' + JSON.stringify(turnID) + '] .flower-turn-summary-button').first();
        if (await process.getAttribute('aria-expanded') === 'false') await process.click();
        await settleReading();
        const turn = page.locator('[data-flower-turn-id=' + JSON.stringify(turnID) + ']');
        const sequence = turn.locator('.flower-tool-sequence-toggle').last();
        if (await sequence.count()) {
          await revealSection(sequence);
          if (await sequence.getAttribute('aria-expanded') === 'false') await sequence.click();
          await settleReading();
        }
        if (await turn.locator('[data-flower-activity-item-id][data-flower-activity-status="success"] button[data-flower-disclosure-trigger]').count()) { selectedTurn = turn; break; }
      }
      assert.ok(selectedTurn, 'The opened process must contain inspectable tools.');
      const disclosures = await selectedTurn.locator('[data-flower-activity-item-id][data-flower-activity-status="success"]:has(button[data-flower-disclosure-trigger])').all();
      assert.ok(disclosures.length, 'Tool expansion is mandatory for interaction qualification.');
      let verifiedDetail = false;
      const toolIDs = await Promise.all(disclosures.slice(-12).reverse().map(row => row.getAttribute('data-flower-activity-item-id')));
      for (const disclosure of toolIDs) {
        const row = page.locator('[data-flower-activity-item-id=' + JSON.stringify(disclosure) + ']');
        // Completing a folded history gap can discover intervening prose and
        // split its provisional sequence. Reveal this row's current owners.
        await revealToolParents(row);
        const button = row.locator('button[data-flower-disclosure-trigger]').first();
        if (await button.getAttribute('aria-expanded') === 'false') await button.click();
        await row.locator('.flower-activity-inline-details').waitFor({ state: 'visible' });
        await checkReady();
        await page.waitForTimeout(350);
        await Promise.all(pending);
        const rendered = await row.locator('[data-field-path]').evaluateAll(nodes => nodes.flatMap(node => [...node.querySelectorAll('[data-field-offset]')].map(chunk => ({
          path: node.getAttribute('data-field-path'), offset: Number(chunk.getAttribute('data-field-offset')), text: chunk.textContent,
        }))));
        const matching = rendered.filter(chunk => chunk.text?.trim() && activityFields.some(field => field.path === chunk.path
          && field.offset_bytes === chunk.offset && field.text === chunk.text));
        const detailText = await row.locator('.flower-activity-inline-details').textContent();
        const messageID = activityOwners.get(disclosure);
        assert.ok(messageID, 'Moved tool rows must retain their canonical activity owner.');
        const normalize = text => text.replace(/\s+/gu, '');
        for (const value of activityValues.filter(value => value.item_id === messageID)) {
          for (const key of ['command', 'output']) {
            const text = value.value?.[key];
            if (typeof text === 'string' && text.trim().length > 0 && normalize(detailText).includes(normalize(text)))
              matching.push({ path: value.path + '/' + key, offset: 0, text });
          }
        }
        if (!matching.length) { await button.click(); continue; }
        verifiedDetail = true;
        const commandToggle = row.locator('.flower-activity-terminal-action-button[aria-expanded]');
        if (await commandToggle.count()) {
          if (await commandToggle.getAttribute('aria-expanded') === 'false') await commandToggle.click();
          assert.equal(await commandToggle.getAttribute('aria-expanded'), 'true');
          const command = row.locator('.flower-activity-terminal-command-expanded');
          await command.waitFor({ state: 'visible' });
          const fullCommand = await command.textContent();
          assert.ok(matching.some(field => field.path.endsWith('/command') && normalize(fullCommand) === normalize(field.text)), 'Expanded command must show exact authorized text.');
        }
        assert.equal(await row.locator('.flower-activity-empty-detail,.flower-history-body-control[aria-busy="false"]').count(), 0);
        const before = await row.locator('.flower-activity-inline-details').textContent();
        const memberCount = await page.locator('.flower-activity-inline-row').count();
        await button.evaluate(node => { window.qualifiedToolButton = node; });
        const box = await viewport.boundingBox();
        await page.mouse.move(box.x + 16, box.y + box.height / 2);
        for (const delta of [-500, 500, -500, 500]) { await page.mouse.wheel(0, delta); await page.waitForTimeout(250); }
        assert.equal(await button.evaluate(node => node === window.qualifiedToolButton), true);
        assert.equal(await button.getAttribute('aria-expanded'), 'true');
        if (await commandToggle.count()) assert.equal(await commandToggle.getAttribute('aria-expanded'), 'true');
        assert.equal(await page.locator('.flower-activity-inline-row').count(), memberCount);
        assert.equal(await row.locator('.flower-activity-inline-details').textContent(), before);
        await button.scrollIntoViewIfNeeded();
        await page.screenshot({ path: output + '.detail.png' });
        await button.click();
        assert.equal(await button.getAttribute('aria-expanded'), 'false');
        await button.click();
        await page.waitForTimeout(300);
        assert.equal(await row.locator('.flower-activity-inline-details').textContent(), before);
        evidence.interactions.push({ action: 'verify-tool-detail', item: disclosure, matchedFields: matching.map(({ path, offset, text }) => ({ path, offset, characters: text.length })), memberCount, retainedAcrossScroll: true });
        await button.click();
        break;
      }
      assert.ok(verifiedDetail, 'At least one expanded tool must render exact authorized field content.');
      // Restore collapsed work before testing whole-history navigation.
      const openSequences = page.locator('.flower-tool-sequence-toggle[aria-expanded="true"]');
      while (await openSequences.count()) { await revealSection(openSequences.last()); await openSequences.last().click(); await settleReading(); }
      const openProcesses = page.locator('.flower-turn-summary-button[aria-expanded="true"]');
      while (await openProcesses.count()) { await revealSection(openProcesses.last()); await openProcesses.last().click(); await settleReading(); }
      for (let step = 0; step < 4; step++) {
        await viewport.hover();
        await page.mouse.wheel(0, 550);
        await page.waitForTimeout(350);
        await checkReady();
      }
      await page.screenshot({ path: output + '.returned.png' });
    }
    if (historyScrollSteps > 0) {
      assert.equal(info.boundary, 'product-http', 'Deep scrolling must cross the production HTTP boundary.');
      const viewport = page.locator('.flower-chat-transcript');
      await viewport.evaluate(observeHistoryProse);
      if (visualFrames) await page.evaluate(() => {
        window.historyVisualGeometry = { active: true, frames: [] };
        const sample = () => {
          const state = window.historyVisualGeometry;
          if (!state.active) return;
          const viewport = document.querySelector('.flower-chat-transcript');
          const bounds = viewport.getBoundingClientRect();
          const sections = [...viewport.querySelectorAll('[data-flower-history-section]')].map(node => {
            const box = node.getBoundingClientRect();
            return { key: node.dataset.flowerHistorySection, mounted: node.dataset.flowerHistoryMounted,
              contentVisibility: getComputedStyle(node).contentVisibility,
              top: box.top, bottom: box.bottom, visible: node.checkVisibility({ contentVisibilityAuto: true }) };
          }).filter(box => box.bottom > bounds.top && box.top < bounds.bottom);
          state.frames.push({ at: performance.now(), scrollTop: viewport.scrollTop, sections });
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      evidence.historyScroll = [];
      const responses = evidence.requests.length;
      evidence.historyIdle = [];
      const historyCount = () => evidence.requests.filter(read => ['history', 'history_page', 'reading_page'].includes(read.op)).length;
      const verifyIdle = async direction => {
        // Wait for user-requested pagination, then prove that layout and
        // incomplete group counts cannot trigger additional history reads.
        await page.waitForFunction(() => !document.querySelector('.flower-history-loading-notice'), undefined, { timeout: 30000 });
        await Promise.all(pending);
        const before = historyCount(), revision = historyReadRevision;
        await page.evaluate(() => window.startFlowerHistoryIdle());
        await page.waitForTimeout(1500);
        const drift = await page.evaluate(() => window.finishFlowerHistoryIdle());
        await Promise.all(pending);
        const after = historyCount();
        evidence.historyIdle.push({ direction, before, after, ...drift });
        assert.equal(after, before, 'History requests must stop after scrolling settles.');
        assert.equal(historyReadRevision, revision, 'Idle reading must not issue new history requests.');
        assert.ok(drift.frames > 1 && drift.anchors > 0 && drift.maxSettledDrift <= 1, 'Settled reading anchors must stay within one CSS pixel.');
      };
      for (const direction of [-1, 1]) {
        const start = evidence.historyScroll.length;
        for (let step = 0; step < historyScrollSteps; step++) {
          const box = await viewport.boundingBox();
          assert.ok(box, 'The transcript must remain mounted.');
          // Use the transcript gutter so an informational tooltip cannot hold
          // Playwright's hit-test while the native wheel gesture is pending.
          await page.mouse.move(box.x + 16, box.y + box.height / 2);
          await page.mouse.wheel(0, direction * historyScrollPixels);
          await page.waitForTimeout(700);
          if (await viewport.locator('.flower-history-navigation[role="alert"],.flower-history-body-control[aria-busy="false"]').count()) {
            await Promise.all(pending);
            await page.screenshot({ path: output + '.failure.png' });
            evidence.errors.push({ historyAlert: await viewport.locator('.flower-history-navigation[role="alert"],.flower-history-body-control[aria-busy="false"]').allTextContents() });
          }
          assert.equal(await viewport.locator('.flower-history-navigation[role="alert"],.flower-history-body-control[aria-busy="false"]').count(), 0, 'Historical reading failed.');
          assert.equal(await page.locator('.flower-thread-load-error,.flower-thread-sync-error').count(), 0);
          const state = await viewport.evaluate(element => ({
            top: element.scrollTop, height: element.scrollHeight,
            first: element.querySelector('[data-flower-message-id]')?.getAttribute('data-flower-message-id'),
            visible: [...element.querySelectorAll('[data-flower-message-id]')].filter(node => {
              const box = node.getBoundingClientRect(), bounds = element.getBoundingClientRect();
              return box.height > 0 && box.bottom > bounds.top && box.top < bounds.bottom;
            }).map(node => node.getAttribute('data-flower-message-id')),
          }));
          await Promise.all(pending);
          const visibleOrdinals = ordinals.resolve(state.visible);
          evidence.historyScroll.push({ ...state, direction, ordinal: visibleOrdinals[0], visibleOrdinals });
          if (step % 10 === 9) await verifyIdle(direction);
        }
        await verifyIdle(direction);
        (evidence.historyTraversal ??= []).push({ direction,
          ...assertHistoryTraversal(evidence.historyScroll.slice(start), direction, historyScrollSteps) });
      }
      await Promise.all(pending);
      evidence.historyProse = await page.evaluate(() => window.finishFlowerHistoryProseProbe());
      assert.ok(evidence.historyProse.comparisons > 0, 'Native scrolling must compare visible history prose.');
      assert.deepEqual(evidence.historyProse.changes, [], 'Visible history prose and its neighbors must remain stable throughout native scrolling.');
      const reads = evidence.requests.slice(responses).filter(read => read.op === 'history');
      const selections = reads.filter(read => read.status === 200).map(read => ({
        bytes: Buffer.byteLength(read.input ?? ''), items: JSON.parse(read.input ?? '{}').item_ids?.length ?? 0,
      })).filter(read => read.items > 0);
      // Folded short conversations need not accumulate a full observer window.
      // Exercise the exact public selection separately, without changing the
      // mounted reader's observer interest or manufacturing UI navigation.
      const readHistory = async input => {
        const response = await page.request.post(info.url + '/fixture?op=history', { data: input });
        assert.equal(response.status(), 200, 'Complete history selection must cross the product HTTP decoder.');
        return response.json();
      };
      const fullWindow = await readHistory({ limit: 150 });
      const fullItems = fullWindow.current.items;
      assert.ok(fullItems.length > 0 && fullItems.length <= 150, 'The canonical window must respect its public item bound.');
      const selection = { item_ids: fullItems.map(item => item.id) };
      const selectedWindow = await readHistory(selection);
      assert.deepEqual(selectedWindow.current.items.map(item => item.id), selection.item_ids, 'Selection must preserve every canonical identity and its order.');
      // The byte budget may shorten previews differently for an explicit
      // selection. Repeating that same selection must preserve exact contents.
      const repeatedWindow = await readHistory(selection);
      assert.deepEqual(repeatedWindow.current.items, selectedWindow.current.items, 'Repeated selection must preserve exact canonical contents.');
      selections.push({ bytes: Buffer.byteLength(JSON.stringify(selection)), items: selection.item_ids.length, source: 'explicit-http', exact: true });
      evidence.historySelections = selections;
      // Real metadata can reach the 512 KiB byte bound before 150 items. The
      // mandatory TestServerFlowerHistoryAcceptsCompleteReadingSelection
      // independently qualifies all 150 identities above the 8 KiB request bound.
      assert.ok(new Set(evidence.historyScroll.map(step => step.ordinal)).size > 2, 'Historical windows must advance.');
      await page.screenshot({ path: output + '.history.png' });
      if (visualFrames) evidence.historyVisualGeometry = await page.evaluate(() => {
        window.historyVisualGeometry.active = false;
        return window.historyVisualGeometry.frames;
      });
      if (visualFrames) assert.ok(evidence.historyVisualGeometry.every(frame => frame.sections.every(section => section.contentVisibility !== 'hidden')),
        'A retained history section must never hide content while it intersects the reading viewport.');
    }
    if (filmstrip) {
      await filmstrip.send('Page.stopScreencast');
      await Promise.all(writes);
      await filmstrip.detach();
      filmstripStopped = true;
      evidence.visualFrames = paints;
      assert.ok(paints.length >= 30, 'Retain actual visual frames across history navigation.');
    }
    if (stabilitySeconds > 0) {
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('HeapProfiler.collectGarbage');
        const before = await cdp.send('Memory.getDOMCounters');
        const heapBefore = await cdp.send('Runtime.getHeapUsage');
        evidence.longStability = await page.evaluate(async seconds => {
          const viewport = document.querySelector('.flower-chat-transcript');
          if (!viewport) throw new Error('Missing stability viewport.');
          const bounds = viewport.getBoundingClientRect();
          const anchor = [...viewport.querySelectorAll('[data-flower-message-id] p,[data-flower-message-id] tbody tr,[data-flower-message-id] pre')]
            .find(node => { const box = node.getBoundingClientRect(); return box.height > 0 && box.top >= bounds.top && box.bottom <= bounds.bottom && node.checkVisibility(); });
          if (!anchor) throw new Error('Missing visible reading anchor.');
          const started = performance.now(), top = anchor.getBoundingClientRect().top;
          let frames = 0, maximumDrift = 0;
          await new Promise((resolve, reject) => {
            const sample = () => {
              frames++;
              maximumDrift = Math.max(maximumDrift, Math.abs(anchor.getBoundingClientRect().top - top));
              if (!anchor.isConnected || !anchor.checkVisibility() || maximumDrift > 1
                || viewport.querySelector('.flower-history-text-loading') || document.querySelector('.flower-thread-load-error,.flower-thread-sync-error')) {
                reject(new Error('Reading continuity failed during stability qualification.')); return;
              }
              if (performance.now() - started >= seconds * 1000) resolve();
              else requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
          });
          return { seconds: (performance.now() - started) / 1000, frames, maximumDrift };
        }, stabilitySeconds);
        await cdp.send('HeapProfiler.collectGarbage');
        const after = await cdp.send('Memory.getDOMCounters');
        const heapAfter = await cdp.send('Runtime.getHeapUsage');
        Object.assign(evidence.longStability, { before, after, heapBefore, heapAfter });
        assert.ok(after.documents <= before.documents && after.nodes <= before.nodes + 128 && after.jsEventListeners <= before.jsEventListeners + 16,
          'Settled reading must not accumulate documents, nodes or listeners.');
        assert.ok(heapAfter.usedSize <= heapBefore.usedSize * 1.1 + 16 * 1024 * 1024, 'Settled reading heap must remain bounded after collection.');
      } finally { await cdp.detach(); }
    }
    await Promise.all(pending);
    await writeFile(output, JSON.stringify(evidence, null, 2) + '\n');
    assert.equal(evidence.errors.length, 0, JSON.stringify(evidence.errors));
    assert.ok(evidence.opening.trusted && evidence.opening.focused);
    assert.ok(evidence.stability.every(frame => frame.sameNode && frame.displacement <= 1 && !frame.failed && !frame.loading));
    console.log(JSON.stringify({ interactiveMs: evidence.opening.interactiveMs, readyMs: evidence.opening.readyMs,
      requests: evidence.requests.map(({ op, bytes, status, timing }) => ({ op, bytes, status, timing })), errors: evidence.errors }));
    if (maximumInteractiveMs !== undefined) {
      assert.ok(evidence.opening.interactiveMs < Number(maximumInteractiveMs), 'Click-to-interactive exceeds the requested limit.');
    }
    } catch (error) {
      evidence.failure = String(error);
      throw error;
    } finally {
      if (filmstrip && !filmstripStopped) {
        await filmstrip.send('Page.stopScreencast').catch(() => {});
        await Promise.all(writes);
        evidence.visualFrames = paints;
        await filmstrip.detach().catch(() => {});
      }
      await Promise.all(pending);
      await writeFile(output, JSON.stringify(evidence, null, 2) + '\n');
    }
  });
} finally {
  await writeFile(output, JSON.stringify(evidence, null, 2) + '\n');
}
