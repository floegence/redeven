import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, webkit } from 'playwright';
import { openEnvPage, readTLSServerSPKIHash, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';
import { recordWorkbenchSample } from './workbenchFrameBudget.mjs';
import { qualifyFlowerPan } from './fixtures/workbenchFlowerPan.mjs';

const args = process.argv.slice(2);
const markdownPan = ['--chromium-flower-markdown', '--webkit-flower-markdown'].includes(args[0]);
const flowerPan = markdownPan || ['--chromium-flower', '--webkit-flower'].includes(args[0]);
const pressureEngine = { '--webkit-pressure': 'webkit', '--chromium-pressure': 'chromium', '--webkit-flower': 'webkit', '--chromium-flower': 'chromium', '--chromium-flower-markdown': 'chromium', '--webkit-flower-markdown': 'webkit' }[args[0]];
const pressure = Boolean(pressureEngine);
const displayPacedDrag = process.platform === 'darwin' && args[0] === '--webkit-pressure';
if (pressure) args.shift();
const dir = await mkdtemp(path.join(os.tmpdir(), 'workbench-frames-'));
const reportName = pressure ? `workbench-${pressureEngine}-${markdownPan ? 'flower-markdown' : flowerPan ? 'flower' : 'pressure'}.json` : 'workbench-frames.json';
const output = args[0] ?? path.join(process.env.FLOEGENCE_TEST_REPORTS ?? process.cwd(), reportName);
const report = { engine: pressureEngine ?? 'chromium', viewport: { width: 1920, height: 992 }, dpr: 2, samples: [] };
let runtime;
let browser;
let stateAlias;

async function streamPointer(duration, moveAtTime) {
  const start = performance.now();
  const pending = [];
  while (performance.now() - start < duration) {
    pending.push(moveAtTime(performance.now() - start));
    if (pending.length >= (pressureEngine === 'webkit' ? 1 : 4)) await pending.shift();
    const elapsed = performance.now() - start;
    await delay(10 - elapsed % 10);
  }
  await Promise.all(pending);
}

async function panUnderPressure(page, point, move) {
  const duration = 12_000;
  const moveAtTime = elapsed => {
    const phase = (elapsed % 2000) / 1000;
    const fraction = Math.min(phase, 2 - phase);
    return move(point.x + 24 + Math.round(516 * fraction), point.y + Math.round(100 * fraction));
  };
  if (displayPacedDrag) {
    // A free-running 10 ms timer competes with native macOS WebKit drag delivery
    // even on an empty page. Queue the next display tick before sending each
    // pair of trusted moves. Wall time still determines distance and duration.
    const start = performance.now();
    const sendPair = async () => {
      await moveAtTime(performance.now() - start);
      await delay(4);
      await moveAtTime(performance.now() - start);
    };
    while (performance.now() - start < duration) {
      await Promise.all([
        page.evaluate(() => new Promise(resolve => globalThis.requestAnimationFrame(resolve))),
        sendPair(),
      ]);
    }
  } else {
    await streamPointer(duration, moveAtTime);
  }
  await move(point.x, point.y);
}

async function panBetween(from, to, move) {
  const duration = 1200;
  await streamPointer(duration, elapsed => {
    const fraction = Math.min(1, elapsed / duration);
    return move(from.x + (to.x - from.x) * fraction, from.y + (to.y - from.y) * fraction);
  });
  await move(to.x, to.y);
}

async function sample(page, name, action, landmark, visit) {
  await page.evaluate(({pan, pressure, landmark}) => new Promise(resolve => globalThis.requestAnimationFrame(stamp => {
    const trace = globalThis.qualificationTrace = { times: [stamp], motion: [], moves: [] };
    const camera = pan && globalThis.document.querySelector('[data-floe-workbench-canvas-frame] .workbench-widget');
    let transform = camera?.style?.transform;
    const originX = pressure && camera ? new globalThis.DOMMatrixReadOnly(transform).m41 : 0;
    globalThis.addEventListener('pointerdown', event => {
      if (event.isTrusted) trace.pointerDown = event.timeStamp;
    }, {once:true, capture:true});
    if (pan) {
      trace.interruptions = [];
      const lifecycle = new globalThis.AbortController();
      const observerOptions = { capture: true, signal: lifecycle.signal };
      const record = (kind, event) => trace.interruptions.push({
        kind, time: event.timeStamp, visibility: globalThis.document.visibilityState, connected: camera?.isConnected,
        pointerId: event.pointerId, buttons: event.buttons, x: event.clientX, y: event.clientY,
      });
      for (const kind of ['gotpointercapture', 'lostpointercapture', 'pointercancel', 'visibilitychange', 'blur']) {
        globalThis.addEventListener(kind, event => {
          if (trace.pointerDown === undefined || (kind === 'blur' && event.target !== globalThis)) return;
          record(kind, event);
        }, observerOptions);
      }
      globalThis.addEventListener('pointermove', event => {
        if (!event.isTrusted || trace.pointerDown === undefined) return;
        if (event.buttons === 1) trace.moves.push(event.timeStamp);
        else record('unexpected-buttons', event);
      }, observerOptions);
      globalThis.addEventListener('pointerup', event => {
        if (event.isTrusted) trace.pointerUp = event.timeStamp;
        lifecycle.abort();
      }, {once:true, capture:true});
    }
    const frame = now => {
      if (globalThis.qualificationTrace !== trace) return;
      trace.times.push(now);
      if (landmark && trace.pointerDown !== undefined && trace.ready === undefined) {
        for (const target of globalThis.document.querySelectorAll(landmark)) {
          if (target.matches(':disabled') || target.closest('[inert], [aria-hidden="true"]') || !target.checkVisibility({visibilityProperty: true, opacityProperty: true})) continue;
          trace.ready = performance.now();
          break;
        }
      }
      if (camera && camera.style.transform !== transform) {
        trace.motion.push(now);
        transform = camera.style.transform;
        if (pressure && !trace.traveled) trace.traveled = new globalThis.DOMMatrixReadOnly(transform).m41 - originX > 500;
      }
      globalThis.requestAnimationFrame(frame);
    };
    globalThis.requestAnimationFrame(frame);
    resolve();
  })), {pan: name === 'pan', pressure, landmark});
  await action();
  if (landmark) await page.waitForFunction(() => globalThis.qualificationTrace.ready !== undefined, undefined, {timeout: 15000});
  const actionMs = await page.evaluate(() => Math.round((globalThis.qualificationTrace.ready ?? performance.now()) - globalThis.qualificationTrace.pointerDown));
  assert(Number.isFinite(actionMs), 'missing trusted pointer input');
  await page.waitForTimeout(1250);
  const trace = await page.evaluate(() => new Promise(resolve => globalThis.requestAnimationFrame(() => {
    const trace = globalThis.qualificationTrace;
    delete globalThis.qualificationTrace;
    resolve(trace);
  })));
  const result = recordWorkbenchSample(report, {name, visit, actionMs, pressure}, trace);
  if (displayPacedDrag && name === 'pan') {
    // A slow display must never reduce the original 100 Hz input workload.
    assert(result.trustedMoves >= 1200, 'expected at least 1,200 trusted moves during the 12 s drag');
  }
  console.log(name, result.minimumFps, result.p95Ms.toFixed(1), result.maxMs.toFixed(1), actionMs);
}

async function measureZoom(page, input, visit, source) {
  const frame = page.locator('[data-floe-workbench-canvas-frame]');
  for (const direction of ['in', 'out']) {
    const point = await frame.evaluate((element, { source, direction }) => {
      const viewport = element.querySelector('.floe-infinite-canvas__viewport');
      const hud = globalThis.document.querySelector('.workbench-hud__scale');
      const bounds = element.getBoundingClientRect();
      const x = Math.round(bounds.left + bounds.width / 2);
      const y = Math.round(bounds.top + 26);
      const widget = globalThis.document.elementFromPoint(x, y)?.closest('.workbench-widget');
      if (!element.contains(widget)) throw Error('zoom target is not a visible widget');
      const scale = () => new globalThis.DOMMatrixReadOnly(viewport.style.transform).a;
      const trace = { source, direction, times: [], inputs: [], changes: [], initialScale: scale(),
        initialWidth: widget.getBoundingClientRect().width, label: hud.textContent };
      const target = source === 'wheel' ? element : hud.closest('.workbench-hud').querySelector('[aria-label="Zoom ' + direction + '"]');
      const eventType = source === 'wheel' ? 'wheel' : 'click';
      const record = event => {
        if (event.isTrusted) trace.inputs.push({ time: event.timeStamp, delta: event.deltaY });
      };
      target.addEventListener(eventType, record, { capture: true, passive: true });
      let raf;
      const sample = stamp => {
        trace.times.push(stamp);
        // A style write is still before layout and paint. Use the following
        // frame as a proxy for presentation without forcing layout per tick.
        const last = trace.changes.at(-1);
        if (last && last.afterFrame === undefined) last.afterFrame = performance.now();
        const current = scale();
        if (current !== (last?.scale ?? trace.initialScale)) trace.changes.push({ scale: current });
        if (trace.label !== hud.textContent) {
          trace.label = hud.textContent;
          trace.labelAt = performance.now();
        }
        raf = globalThis.requestAnimationFrame(sample);
      };
      globalThis.finishZoom = () => {
        globalThis.cancelAnimationFrame(raf);
        target.removeEventListener(eventType, record, true);
        delete globalThis.finishZoom;
        return { ...trace, finalWidth: widget.getBoundingClientRect().width };
      };
      return new Promise(resolve => globalThis.requestAnimationFrame(stamp => {
        sample(stamp);
        if (source === 'wheel') return resolve({ x, y });
        const box = target.getBoundingClientRect();
        resolve({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
      }));
    }, { source, direction });
    if (source === 'wheel') {
      // Dispatch independently of renderer acknowledgements to expose input backlog.
      const pending = [];
      for (let tick = 0; tick < 12; tick++) {
        if (tick) await delay(32);
        pending.push(input.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel', ...point, deltaX: 0, deltaY: direction === 'in' ? -22 : 22,
        }));
      }
      await Promise.all(pending);
    } else {
      await page.mouse.click(point.x, point.y);
    }
    await page.waitForTimeout(1250);
    const trace = await page.evaluate(() => globalThis.finishZoom());
    const result = recordWorkbenchSample(report, { name: 'zoom', visit }, trace);
    console.log('zoom', visit, source, direction, { passed: result.passed, minimumFps: result.minimumFps,
      p95Ms: result.p95Ms, maxMs: result.maxMs, inputs: trace.inputs.length, changes: trace.changes.length, zoom: result.zoom });
  }
}

async function qualify() {
  const state = path.join(dir, 'state');
  if (process.env.FLOEGENCE_TEST_PROJECT_ROOT) {
    const alias = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, `.${randomBytes(3).toString('hex')}`);
    assert(Buffer.byteLength(path.join(alias, 'local-environment/runtime/control.sock')) <= 100, 'state alias exceeds Unix socket limit');
    await mkdir(state);
    await symlink(state, alias);
    stateAlias = alias;
  }
  const accessPassword = randomBytes(24).toString('hex');
  runtime = await startRuntime(dir, { binary: args[1], stateRoot: stateAlias ?? state, protocol: pressure ? 'http' : 'https', accessPassword });
  const fixtureHome = path.join(dir, 'home');
  const origin = runtime.startup.local_ui_url;
  const browserEnv = { ...process.env };
  if (stateAlias && process.platform === 'darwin') {
    browserEnv.MAC_CHROMIUM_TMPDIR = path.join(stateAlias, 'browser-temp');
    await mkdir(browserEnv.MAC_CHROMIUM_TMPDIR);
    browserEnv.CFFIXED_USER_HOME = path.join(dir, 'browser-home');
  }
  if (pressureEngine === 'webkit') {
    browser = await webkit.launch({ headless: flowerPan, env: browserEnv });
  } else if (pressure) {
    browser = await chromium.launch({ headless: flowerPan, env: browserEnv, channel: process.env.REDEVEN_FRAME_BROWSER_CHANNEL || (flowerPan ? 'chromium' : undefined) });
  } else {
    const pin = await readTLSServerSPKIHash(origin, runtime.authorityCertificatePath);
    browser = await chromium.launch({ env: browserEnv, channel: process.env.REDEVEN_FRAME_BROWSER_CHANNEL || undefined, args: [`--ignore-certificate-errors-spki-list=${pin}`] });
  }
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: report.viewport, deviceScaleFactor: report.dpr, locale: 'en-US', colorScheme: 'dark' });
  await context.addInitScript(() => localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity'));
  const { page, problems } = await openEnvPage(context, new URL('_redeven_proxy/env/', origin).href);
  if (pressureEngine === 'webkit' && !flowerPan && process.platform === 'darwin') {
    // Under load, macOS ImageIO can block WebContent on its first analytics
    // lookup. Initialize it before building the fixture, without loading any app icons.
    const width = await page.evaluate(async () => {
      const pixel = new globalThis.Image();
      pixel.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      await pixel.decode();
      return pixel.naturalWidth;
    });
    assert.equal(width, 1, 'WebKit image decoder is unavailable');
  }
  const input = pressureEngine === 'webkit' ? null : await context.newCDPSession(page);
  // Keep the entire held gesture on one input session. Playwright's mouse
  // state must not diverge from direct CDP moves during a drag.
  const mouse = input ? {
    down: ({x, y}) => input.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1, force: 0.5 }),
    move: (x, y) => input.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1, force: 0.5 }),
    up: ({x, y}) => input.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 }),
  } : {
    down: () => page.mouse.down(),
    move: (x, y) => page.mouse.move(x, y),
    up: () => page.mouse.up(),
  };
  const pan = point => panUnderPressure(page, point, mouse.move);
  const passwordInput = page.locator('input[type="password"]');
  await passwordInput.fill(accessPassword);
  await passwordInput.press('Enter');
  await passwordInput.waitFor({ state: 'detached' });
  if (flowerPan) {
    await qualifyFlowerPan({ page, problems, origin, fixtureHome, report, markdownPan, mouse, measure: (page, phase, action) => sample(page, 'pan', action, undefined, phase), pan });
    assert(report.samples.every(result => result.passed), 'Redi pan frame budget exceeded');
    return;
  }
  await Promise.all(Array.from({length: 120}, (_, index) => writeFile(path.join(fixtureHome, `bench-${String(index).padStart(3, '0')}.txt`), 'fixture')));
  await Promise.all(Array.from({length: 180}, (_, index) => mkdir(path.join(fixtureHome, `project-${String(index).padStart(3, '0')}`))));
  const previewName = 'qualification.md';
  const previewPath = path.join(fixtureHome, previewName);
  const previewRows = pressure ? 1300 : 720;
  const rows = Array.from({length: previewRows}, (_, index) => `| ${index} | **Application** | \`ready\` |`);
  await writeFile(previewPath, ['| ID | Component | Status |', '| --- | --- | --- |', ...rows].join('\n'));
  const threadId = await page.evaluate(async ({ previewPath, previewName, pressure }) => {
    const url = '/_redeven_proxy/api/workbench/layout';
    const snapshot = await (await fetch(`${url}/snapshot`)).json();
    const types = [...Array(9).fill('files'), ...Array(4).fill('terminal'), ...(pressure ? ['terminal', 'terminal', 'git-diff', 'codespaces'] : []), 'ports', 'preview', 'preview', 'preview', 'preview', 'monitor'];
    const widgets = types.map((type, index) => ({
      widget_id: `widget-frame-${index}`, widget_type: `redeven.${type}`,
      x: pressure ? 120 + index % 6 * 1080 : 200 + index % 5 * 950,
      y: pressure ? 120 + Math.floor(index / 6) * 920 : 180 + Math.floor(index / 5) * 3480,
      width: 890, height: type === 'files' ? 3420 : 710, z_index: index + 1,
    }));
    const sticky_notes = pressure ? ['tab', 'ruled'].map((material, index) => ({ id: `note-${index}`, material, x: 180 + 500 * index, y: 300, width: 350, height: 460, body: 'Qualification' })) : [];
    const annotations = pressure ? Array.from({length: 9}, (_, index) => ({ id: `text-${index}`, x: 300 * index, y: 80, width: 680, height: 60, text: 'Workbench qualification' })) : [];
    const background_layers = pressure ? ['frame', 'solid', 'hatched'].map((material, index) => ({ id: `layer-${index}`, material, x: 100 + 1000 * index, y: 150, width: 1080, height: 1140, opacity: 0.7 })) : [];
    const response = await fetch(url, {method: 'PUT', headers: {'Content-Type':'application/json'}, body: JSON.stringify({base_revision:snapshot.data.revision, widgets, sticky_notes, annotations, background_layers})});
    if (!response.ok) throw Error(await response.text());
    for (const widget of widgets.filter(item => item.widget_type === 'redeven.preview')) {
      const state = await fetch(`/_redeven_proxy/api/workbench/widgets/${widget.widget_id}/state`, {
        method: 'PUT', headers: {'Content-Type':'application/json'}, body: JSON.stringify({base_revision:0, widget_type:widget.widget_type, state: {kind:'preview', item:{id:previewPath, type:'file', path:previewPath, name:previewName}}}),
      });
      if (!state.ok) throw Error(await state.text());
    }
    const request = async (route, method, body) => {
      const result = await fetch(`/_redeven_proxy/api/ai/${route}`, { method, headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) });
      const json = await result.json();
      if (!result.ok || !json.ok) throw Error(JSON.stringify(json));
      return json.data;
    };
    const model = { model_name: 'local', input_modalities: ['text'], context_window: 128000, max_output_tokens: 8192 };
    const provider = { id: 'fixture', name: 'Local fixture', type: 'openai', base_url: `${globalThis.location.origin}/unused-fixture`, models: [model] };
    await request('provider_bundle', 'PUT', {
      model_profile: { current_model_id: 'fixture/local', providers: [provider] },
      provider_api_key_patches: [{ provider_id: 'fixture', api_key: 'fixture' }], web_search_provider_key_patches: [],
    });
    const created = await request('threads', 'POST', {client_request_id:'frame-qualification', title:'Frame qualification'});
    return created.thread.thread_id;
  }, {previewPath, previewName, pressure});
  await page.reload();
  const tab = name => page.getByRole('tab', { name, exact: true }).first();
  const rail = name => page.locator(`nav button[data-floe-bar-key="${name}"]:visible`).first();
  const widget = page.locator('.workbench-widget');
  const file = page.locator('[data-floe-keep-alive-view="workbench"] [data-file-browser-item-id]:visible').filter({hasText: 'project-000'}).first();
  const flower = page.locator(`[data-flower-selected-thread-id="${threadId}"][data-flower-selected-thread-status="idle"] .flower-composer textarea:visible`).first();
  const terminal = page.locator('[data-terminal-panel-variant="panel"]:visible').getByRole('button', {name:'Create session', exact:true}).first();
  const activeView = id => `[data-floe-keep-alive-view="${id}"]:not([inert])`;
  const activityContent = (id, selector) => `${activeView('activity')} ${activeView(id)} ${selector}`;
  const terminalContent = activityContent('terminal', '[data-testid="terminal-empty-create"]:not(:disabled)');
  const landmarks = {
    Workbench: `${activeView('workbench')} [data-file-browser-item-id]`, Activity: terminalContent, Terminal: terminalContent,
    FlowerList: `${activeView('activity')} [data-thread-id="${threadId}"] button`,
    Redi: `[data-flower-selected-thread-id="${threadId}"][data-flower-selected-thread-status="idle"] .flower-composer textarea`,
    files: activityContent('files', '[data-file-browser-item-id]'), monitor: activityContent('monitor', '.chart-container'),
    ports: activityContent('ports', '[data-testid="web-service-address-input"]'), applications: activityContent('applications', '[data-testid="host-applications"] button'),
    automation: activityContent('automation', '[data-automation-workspace] button'), codespaces: activityContent('codespaces', '[data-testid="codespaces-list-region"]'),
    containers: activityContent('containers', '[data-container-page] button'), tessiven: activityContent('tessiven', '.tessiven button'),
    apps: '[data-app-center-toolbar] input',
  };
  async function show(control, content) {
    await control.click();
    try { await content.waitFor({timeout: 15000}); }
    catch (error) {
      report.surface = await page.locator('body').innerText();
      report.documents = await page.locator('[data-flower-selected-thread-id]').evaluateAll(elements => elements.map(element => [element.dataset.flowerSelectedThreadId, element.dataset.flowerSelectedThreadStatus]));
      throw error;
    }
  }
  async function measureSwitch(name, control, content, visit) {
    assert(landmarks[name], `missing first accessible paint landmark for ${name}`);
    const point = await control.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      if (!button.contains(globalThis.document.elementFromPoint(x, y))) throw Error('navigation control is covered');
      return { x, y };
    });
    await page.mouse.move(point.x, point.y);
    await sample(page, name, () => page.mouse.click(point.x, point.y), landmarks[name], visit);
    await content.waitFor({timeout: 15000});
  }
  const thread = page.locator(`[data-thread-id="${threadId}"]:visible button`).first();
  if (pressure) await measureSwitch('FlowerList', rail('ai'), thread, 'first');
  else await rail('ai').click();
  await show(thread, flower);
  await flower.fill('Retained qualification draft');
  await show(rail('terminal'), terminal);
  await show(tab('Workbench'), file);
  if (!pressure) await measureZoom(page, input, 'first', 'wheel');
  const zoom = page.locator('.workbench-hud__scale');
  for (let index = 0; index < 16 && (await zoom.innerText()) !== '40%'; index++) await page.getByRole('button', { name:'Zoom out', exact:true }).first().click();
  report.scale = await zoom.innerText();
  assert.equal(report.scale, '40%');
  assert.equal(await widget.count(), pressure ? 23 : 19);
  await page.waitForFunction(rows => globalThis.document.querySelectorAll('.workbench-widget table td strong').length >= 4 * rows, previewRows);
  await page.waitForFunction(() => globalThis.document.querySelectorAll('[data-file-browser-item-id]').length >= 9 * 75);
  report.fileRows = await page.locator('[data-file-browser-item-id]').count();
  assert(report.fileRows >= 9 * 75, `insufficient file rows: ${report.fileRows}`);
  report.nodes = await page.locator('*').count();
  if (pressure) assert(report.nodes >= 45_000, `insufficient pressure fixture: ${report.nodes} elements`);
  await page.waitForTimeout(1500);
  const frame = page.locator('[data-floe-workbench-canvas-frame]');
  const activityPage = (id, selector) => page.locator(`[data-floe-keep-alive-view="activity"] [data-floe-keep-alive-view="${id}"] ${selector}:visible`).first();
  const destinations = [
    ['files', activityPage('files', '[data-file-browser-item-id]')],
    ['monitor', activityPage('monitor', '.chart-container')],
    ['ports', activityPage('ports', '[data-testid="web-service-address-input"]')],
    ['applications', activityPage('applications', '[data-testid="host-applications"] button')],
    ['automation', activityPage('automation', '[data-automation-workspace] button')],
    ['codespaces', activityPage('codespaces', '[data-testid="codespaces-list-region"]')],
    ['containers', activityPage('containers', '[data-container-page] button')],
    ['tessiven', activityPage('tessiven', '.tessiven button')],
    ['apps', page.locator('[data-app-center-toolbar] input:visible').first()],
  ];
  async function visitActivities(visit) {
    for (const [id, content] of destinations) {
      let control = rail(id);
      if (!await control.count()) {
        await rail('activity-more').click();
        control = page.locator(`[data-activity-more-open="${id}"]:visible`);
      }
      await measureSwitch(id, control, content, visit);
      if (id === 'ports' || id === 'apps') {
        assert(await content.evaluate(input => input === input.ownerDocument.activeElement), `${id} did not focus its input on ${visit} visit`);
      }
      if (id === 'apps') await show(rail('terminal'), terminal);
    }
  }
  const point = await frame.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    for (let top = bounds.top + 20; top < bounds.bottom - 60; top += 10) {
      for (let left = Math.max(bounds.left + 50, 200); left < bounds.right - 180; left += 20) {
        const hit = globalThis.document.elementFromPoint(left, top);
        if (element.contains(hit) && !hit.closest('.workbench-widget,button,[data-floe-canvas-interactive]')) return { x: left, y: top };
      }
    }
    throw Error('canvas has no draggable space');
  });
  for (let repeat = 0; repeat < 3; repeat++) {
    const box = await widget.first().boundingBox();
    await page.mouse.move(point.x, point.y);
    await sample(page, 'pan', async () => {
      await mouse.down(point);
      try {
        if (pressure) {
          await pan(point);
        } else {
          const destination = { x: point.x + 540, y: point.y + 100 };
          await panBetween(point, destination, mouse.move);
          assert((await widget.first().boundingBox()).x > box.x + 500, 'camera did not pan');
          await panBetween(destination, point, mouse.move);
        }
      } finally { await mouse.up(point); }
    });
    assert(Math.abs((await widget.first().boundingBox()).x - box.x) <= 1, 'camera did not return');
    for (const [name, control, content] of [['Activity', tab('Activity'), terminal], ['Redi', rail('ai'), flower], ['Terminal', rail('terminal'), terminal], ['Workbench', tab('Workbench'), file]]) {
      if (pressure && name === 'Redi') {
        await visitActivities(repeat === 0 ? 'first' : 'repeat');
      }
      await measureSwitch(name, control, content);
      if (name === 'Redi') assert.equal(await flower.inputValue(), 'Retained qualification draft');
    }
  }
  if (!pressure) {
    for (const source of ['wheel', 'button']) {
      await show(tab('Activity'), terminal);
      await show(tab('Workbench'), file);
      await measureZoom(page, input, 'repeat', source);
    }
  }
  const preview = widget.filter({has: page.locator('table td strong')}).last();
  await preview.getByRole('button', {name:'Zoom widget to fit viewport', exact:true}).first().evaluate(button => button.click());
  const previewCell = preview.locator('table td strong').first();
  await page.waitForFunction(element => {
    const box = element.getBoundingClientRect();
    return box.top > 0 && box.bottom < globalThis.innerHeight && element.contains(globalThis.document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }, await previewCell.elementHandle());
  assert.equal(await previewCell.innerText(), 'Application');
  assert.deepEqual(problems.page, []);
  assert(report.samples.every(result => result.passed), 'interaction frame budget exceeded');
}

try {
  await qualify();
} catch (error) {
  report.error = String(error);
  throw error;
} finally {
  try { await browser?.close(); }
  finally {
    await stopRuntime(runtime);
    if (stateAlias) await unlink(stateAlias);
    await rm(dir, {recursive:true, force:true});
    await writeFile(output, JSON.stringify(report, null, 2));
  }
}
