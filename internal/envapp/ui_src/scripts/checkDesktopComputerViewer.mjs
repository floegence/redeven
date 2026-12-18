/* global document, window, MutationObserver */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, symlink } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { observeDesktopComputerFrames, decodedLiveFramesForTarget } from './desktopComputerLiveEvidence.mjs';
import { dragViewerHandle } from './computerViewerInteraction.mjs';
import { createComputerTask, openComputerStage } from './computerTaskQualification.mjs';

// Connect only to a freshly built, task-owned dev Desktop. No mock IPC, media,
// runtime or browser. All model responses and the target website are local.
const cdp = process.env.REDEVEN_DESKTOP_CDP;
const output = process.env.REDEVEN_COMPUTER_EVIDENCE_DIR;
const archive = process.env.REDEVEN_COMPUTER_BROWSER_ARCHIVE;
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  assert(cdp && /^http:\/\/127\.0\.0\.1:\d+$/u.test(cdp) && output && path.isAbsolute(output) && archive && path.isAbsolute(archive));
  assert.equal(process.env.REDEVEN_COMPUTER_ISOLATED_DESKTOP, '1');
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const browser = await chromium.connectOverCDP(cdp);
  const page = browser.contexts()[0].pages().find(p => p.url() === pathToFileURL(path.join(root, 'desktop/dist/welcome/index.html')).href);
  assert(page, 'Expected this checkout Desktop');
  try { await qualifyViewer(page); } finally { await browser.close(); }
}

export async function qualifyViewer(page, { home } = {}) {
  assert(output && path.isAbsolute(output) && archive && path.isAbsolute(archive));
await mkdir(output, { recursive: true });
const request = (method, route, body) => page.evaluate(async ({method, route, body}) => {
  const result = await window.redevenDesktopSettings.requestRuntimeFlower({ method, path: '/_redeven_proxy/api/ai/' + route, ...(body && { body }) });
  if (!result.ok) throw new Error(route + ' failed: ' + result.error?.code);
  return result.data;
}, { method, route, body });
const report = { calls: 0, verifiedReads: 0, effects: 0, errors: [], pageLoads: 0 };
const task = Promise.withResolvers(), finish = Promise.withResolvers();
const reconnect = process.env.REDEVEN_COMPUTER_RECOVERY === 'restart';
const recovery = reconnect || process.env.REDEVEN_COMPUTER_RECOVERY === '1';
const native = process.env.REDEVEN_COMPUTER_NATIVE_VIEWER === '1';
if (native) assert.match(process.env.REDEVEN_PREVIEW_FIXTURE_ID ?? '', /^dev[.]floegence[.]preview[.]p[0-9]+$/u);
const nativeSteps = ['await ui.snapshot({emit:false});', 'await ui.hover(140,105);', 'await ui.click(165,135);', 'await ui.doubleClick(260,145);', "await ui.click(290,155,{button:'right'});", 'await ui.drag(80,125,325,198,410);', 'await ui.scrollAt(315,185,90);'];
const nativeGates = nativeSteps.map(() => Promise.withResolvers());
const extended = process.env.REDEVEN_COMPUTER_VIEWER_INTERACTIONS === '1';
const closing = Promise.withResolvers(), reopening = Promise.withResolvers();
// Pause only the scripted provider between gestures. Browser input, transport
// and rendering continue at their real cadence throughout each measurement.
const gestures = extended ? [
  ['hover', 'ui.hover(360,280)', 'mousemove', 'move'],
  ['coordinate', 'ui.click(380,280)', 'click', 'release'],
  ['double', 'ui.doubleClick(420,280)', 'dblclick', 'release'],
  ['right', "ui.click(440,280,{button:'right'})", 'contextmenu', 'release'],
  ['drag', 'ui.drag(360,300,500,320,450)', 'mouseup', 'release'],
  ['wheel', 'ui.scrollAt(420,350,120)', 'wheel', 'scroll'],
  ['keyboard', "ui.key('Tab')", 'keydown'],
] : [];
const gates = Array.from({ length: gestures.length + 1 }, () => Promise.withResolvers());
const inputs = [];
const probe = extended ? `<script>
  for (const type of ['mousemove','mouseup','click','dblclick','contextmenu','wheel','keydown']) {
    addEventListener(type, event => {
      if (type === 'contextmenu') event.preventDefault();
      if (!event.isTrusted) return;
      fetch('/gesture?type='+type+'&x='+event.clientX+'&y='+event.clientY);
    });
  }
</script>` : '';
let step = 'setup';
let saveRef;
const listen = async server => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
};
const site = http.createServer((req, res) => {
  if (req.url.startsWith('/gesture?')) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    inputs.push({ type:q.get('type'), x:Number(q.get('x')), y:Number(q.get('y')) });
  }
  if (req.url.startsWith('/applied?')) {
    report.effects++;
    report.savedValue = new URL(req.url, 'http://localhost').searchParams.get('value');
    const query = new URL(req.url, 'http://localhost').searchParams;
    report.hit = ['x','y','w','h'].map(key => Number(query.get(key)));
  }
  if (req.url !== '/') { res.writeHead(204); res.end(); return; }
  report.pageLoads++;
  res.setHeader('Content-Type', 'text/html');
  res.end('<!doctype html><title>Project board</title><style>body{background:#eff7f4;color:#174b49;padding:7%;font:28px system-ui}button{font:inherit}</style><h1>Project board</h1><input aria-label="Project code" style="display:block;margin-bottom:12px"/><button onclick="this.disabled=true;fetch(\'/applied?x=\'+event.clientX+\'&y=\'+event.clientY+\'&w=\'+innerWidth+\'&h=\'+innerHeight+\'&value=\'+document.querySelector(\'input\').value);setTimeout(()=>document.querySelector(\'h1\').textContent=\'Saved\',1300)">Save</button>' + (reconnect ? '<h2>Tab ' + report.pageLoads + '</h2>' : '') + probe);
});
const url = await listen(site);
function findCandidate(value) {
  if (typeof value === 'string') { try { return findCandidate(JSON.parse(value)); } catch { return; } }
  if (!value || typeof value !== 'object') return;
  if (native && value.kind === 'desktop.window' && value.app_bundle_id === process.env.REDEVEN_PREVIEW_FIXTURE_ID && value.display_name?.includes('Preview Lab')) return value.candidate_ref;
  if (!native && value.kind === 'browser.managed' && value.new_tab && value.state === 'ready') return value.candidate_ref;
  for (const entry of Object.values(value)) { const ref = findCandidate(entry); if (ref) return ref; }
}
const provider = http.createServer(async (req, res) => {
  try {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const send = event => res.write('data: ' + JSON.stringify(event) + '\n\n');
    res.setHeader('Content-Type', 'text/event-stream');
    const n = body.tools?.length ? ++report.calls : 0;
    if (n) {
      const last = body.input.findLast(item => item.type === 'function_call_output');
      if (last) {
        const text = typeof last.output === 'string' ? last.output : JSON.stringify(last.output);
        if (!native && !recovery && n === 8) {
          const plain = text.replaceAll('\\', '');
          saveRef = plain.match(/\["(e[0-9]+)"\] "button" "Save"/u)?.[1];
          assert(saveRef, 'Save handle must reach the provider');
          report.handleRead = true;
        }
        if (!native && !recovery && n === 9) {
          assert.match(text, /tree_text/u);
          assert.match(text, /Project code/u);
          assert.match(text, /Q41/u);
          assert.match(text, /completed_actions/u);
          assert.match(text, /Saved/u);
          report.combinedObservation = true;
        }
        if (native && n === 2) console.log('Isolated fixture discovery', text.includes(process.env.REDEVEN_PREVIEW_FIXTURE_ID), text.includes('Preview Lab'), text.match(/(?:TARGET_[A-Z_]+|desktop[.]window|candidate_ref|desktop[.]application)/gu));
        if (recovery && n === 2) {
          assert.match(text, /TARGET_CONNECTION_REQUIRED/u);
          assert.match(text, /system browser/u);
          report.systemDiscoveryFailed = true;
        } else if (text.includes('viewer-check-')) report.verifiedReads++;
        if (!recovery && (text.includes('"status":"error"') || text.includes('ERROR:'))) throw new Error(native ? 'Native step ' + n + ' failed ' + text.match(/[A-Z_]{5,}/gu)?.join(' ') : text.slice(0, 420));
      }
      if (n <= 4 || n % 10 === 0) console.log('Provider step', n, last?.call_id);
    }
    if (recovery && n === 3) {
      const answers = body.input.filter(item => item.type === 'function_call_output' && item.call_id === 'view-2');
      assert.equal(answers.length, 1);
      const result = JSON.parse(answers[0].output);
      assert.deepEqual(result, { type: 'interaction_response', answers: { browser: 'Use the original Chrome tab' } });
      report.modelAnswer = result.answers;
      report.replyVerified = true;
    }
    if (n && n <= (native ? nativeSteps.length + 2 : recovery ? 3 : 71)) {
      if (native && n >= 3) await nativeGates[n - 3].promise;
      if (!native && n === 4) await task.promise;
      if (extended && gates[n - 11]) await gates[n - 11].promise;
      if (extended && n === 43) await closing.promise;
      if (extended && n === 56) await reopening.promise;
      const name = recovery && n === 2 ? 'user_ask' : n === 1 ? 'computer_list_targets' : n === 2 ? 'computer_select_target' : 'computer_exec';
      assert(body.tools.some(tool => tool.name === name), 'Missing ' + name + ': ' + body.tools.map(t => t.name).filter(s => /computer|browser/iu.test(s)));
      const args = native && n === 1 ? { application: process.env.REDEVEN_PREVIEW_FIXTURE_ID, description: 'Locate Preview Lab' }
        : native && n > 2 ? { description: 'Verify directed preview feedback', code: nativeSteps[n - 3] }
        : recovery && n === 2 ? { evidence_refs: [], questions: [{ id: 'browser', header: 'Review browser', question: 'Which browser should I use?', response_mode: 'select_or_write', is_secret: false, write_placeholder: 'Your reply', choices_exhaustive: false, choices: [
          { choice_id: 'managed', label: 'Use the built-in browser', kind: 'select' },
          { choice_id: 'original', label: 'Use the original Chrome tab', kind: 'select' },
        ] }] }
        : n === 1 ? { browser_source: recovery ? 'system' : 'managed', description: 'List browser profiles' }
        : n === 2 ? { candidate_ref: findCandidate(body.input), description: 'Open the test workspace' }
        : recovery ? { description: 'Check the original page without navigating', code: "const state=await ui.snapshot({limit:20,emit:false,on_invalidated:'return'});if(!state.nodes?.some(node=>node.name==='Tab 1')) throw new Error('wrong page');log('viewer-check-original');" }
        : { description: 'Inspect the project board ' + (n - 2), code:
          (n === 3 ? 'await browser.navigate(' + JSON.stringify(url) + ');' : '') +
          (n === 8 ? "await ui.getByRole('textbox',{name:'Project code',exact:true}).fill('Q41',{verify:true});const delivery=await ui.ref(" + JSON.stringify(saveRef) + ").click({snapshot:true});ui.assert(delivery.receipt.action_executed && delivery.snapshot.nodes.some(n=>n.value==='Q41'));await ui.getByRole('heading',{name:'Saved',exact:true}).requireState({timeout_ms:5000});" : '') +
          (gestures[n - 11] ? 'await ' + gestures[n - 11][1] + ';' : '') +
          "const state=await ui.snapshot({limit:20,lean:" + (n === 7) + ",emit:" + (n === 7 || n === 8) + ",on_invalidated:'return'});if(!state.nodes?.some(node=>node.name===" + JSON.stringify(n >= 8 ? 'Saved' : 'Project board') + ")) throw new Error('unexpected board');log('viewer-check-" + n + "');" };
      if (!recovery && n === 2) assert(args.candidate_ref, native ? 'Missing isolated native fixture' : 'Missing installed managed candidate');
      const item = { type: 'function_call', id: 'fc_view_' + n, call_id: 'view-' + n, name, arguments: JSON.stringify(args) };
      send({ type: 'response.output_item.added', output_index: 0, item });
      send({ type: 'response.output_item.done', output_index: 0, item });
      send({ type: 'response.completed', response: { id: 'resp_view_' + n, status: 'completed', output: [item] } });
    } else {
      if (recovery && n) {
        assert.equal(n, 4);
        assert.equal(report.verifiedReads, 1);
        report.originalPageRead = true;
      } else if (n) await finish.promise;
      send({ type: 'response.output_text.delta', delta: recovery ? 'Connection verified.' : 'Project board saved.' });
      send({ type: 'response.completed', response: { id: 'resp_view_done', status: 'completed', usage: { input_tokens: 300, output_tokens: 15 } } });
    }
    res.end('data: [DONE]\n\n');
  } catch (error) { report.errors.push(String(error)); console.error(error); res.end(); }
});
const endpoint = await listen(provider);
const wait = async (test, label, ms = 45000) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    assert.deepEqual(report.errors, []);
    if (await test()) return;
    await delay(100);
  }
  throw new Error('Timed out at ' + label);
};
let id, external;
try {
  await page.evaluate(() => window.redevenDesktopLanguage.setPreference('en-US'));
  await page.waitForFunction(() => document.documentElement.lang === 'en-US');
  await page.setViewportSize({ width: 1350, height: 920 });
  await request('PUT', 'provider_bundle', {
    model_profile: { current_model_id: 'fixture/gpt-5-mini', providers: [{ id: 'fixture', name: 'Local fixture', type: 'openai', base_url: endpoint + '/v1', models: [{ model_name: 'gpt-5-mini', input_modalities: ['text', 'image'], context_window: 400000, max_output_tokens: 8192 }] }] },
    provider_api_key_patches: [{ provider_id: 'fixture', api_key: 'fixture-only' }], web_search_provider_key_patches: [],
  });
  await request('PUT', 'default_permission', { permission_type: 'full_access' });
  await request('PUT', 'computer_use', { enabled: true });
  step = 'managed browser';
  const route = 'computer/managed/browser';
  let status = await request('PUT', route, { enabled: true });
  if (status.state !== 'installed') {
    const bytes = await readFile(archive);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), status.package.sha256);
    status = await request('POST', route, { action: 'start', source: 'upload', package_id: status.package.id });
    const operation_id = status.operation_id;
    for (let offset = 0; offset < bytes.length; offset += 262144) {
      await request('POST', route, { action: 'chunk', operation_id, offset, data: bytes.subarray(offset, offset + 262144).toString('base64') });
    }
    await request('POST', route, { action: 'complete', operation_id });
    await wait(async () => {
      status = await request('GET', route);
      assert.notEqual(status.state, 'failed', status.error);
      return status.state === 'installed';
    }, 'install', 90000);
  }
  report.package = status.package.id;
  console.log('Managed browser ready', status.state);
  const profiles = await request('GET', 'computer/managed/profiles');
  if (!profiles.length && !profiles.profiles?.length) await request('POST', 'computer/managed/profiles', { name: 'Viewer fixture' });
  step = 'submit';
  await page.evaluate(() => window.redevenDesktopStateStorage.setItem('flower.computer-viewer.fps', '3'));
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  if (!await page.locator('.flower-surface').count()) await page.getByRole('button', { name: /^Redi(?: \+)?$/u }).click();
  await page.evaluate(observeDesktopComputerFrames);
  id = await createComputerTask({ page, request: (method, route, body) => request(method, route.split('/api/ai/')[1], body), origin: url });
  report.thread = id;
  const composer = page.locator('.flower-surface textarea').first();
  if (native) {
    step = 'native selection';
    await composer.fill('Inspect only Preview Lab. Verify its pointer and animation with the test pad.');
    await composer.press('Enter');
    await wait(() => report.calls >= 3, 'native target');
    nativeGates[0].resolve();
    await wait(() => report.calls >= 4, 'native observation');
    await openComputerStage(page);
    const stage = page.locator('.flower-computer-stage');
    const canvas = stage.locator('canvas[data-native-preview=webgl2]');
    step = 'native Metal to WebGL';
    await delay(2000);
    report.transport = await stage.evaluate(async element => {
      const img = element.querySelector('img.flower-computer-stage-frame');
      const blob = img && await (await fetch(img.src)).blob();
      const gl = document.createElement('canvas').getContext('webgl2', {failIfMajorPerformanceCaveat:true});
      return { webgl: Boolean(gl), format: blob?.type, width: img?.naturalWidth, dpr: window.devicePixelRatio, pixels: element.querySelector('canvas')?.width };
    });
    console.log('Active presentation', report.transport);
    await canvas.waitFor({ timeout: 10000 });
    report.renderer = await canvas.evaluate(el => {
      const gl = el.getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return { device: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), size: [el.width, el.height], dpr: window.devicePixelRatio };
    });
    assert(!/swiftshader|llvmpipe/iu.test(report.renderer.device));
    const pointer = stage.locator('.flower-agent-pointer');
    assert.equal(await pointer.count(), 0);
    report.gestures = [];
    for (const [index, kind] of ['move', 'release', 'release', 'release', 'release', 'scroll'].entries()) {
      step = nativeSteps[index+1];
      nativeGates[index+1].resolve();
      await wait(() => report.calls >= 5 + index, 'native receipt');
      await wait(async () => await pointer.count() && await pointer.getAttribute('data-kind') === kind, 'native pointer', 6000);
      await delay(240);
      report.gestures.push(await pointer.evaluate(el => ({ ...el.dataset, left: el.style.left, top: el.style.top })));
      if (index === 2) await page.screenshot({path: path.join(output, 'native-pointer.png')});
    }
    for (const [index, [x, y]] of [[140,105],[165,135],[260,145],[290,155],[325,198],[315,185]].entries()) {
      const { left, top } = report.gestures[index];
      assert(Math.abs(parseFloat(left)*6.4 - x) < 0.1 && Math.abs(parseFloat(top)*3.92 - y) < 0.1);
    }
    assert.equal(report.gestures[2].count, '2');
    assert.equal(report.gestures[3].button, 'right');
    const toggle = stage.getByRole('button', {name:'Show agent pointer and window outline'});
    await toggle.click(); await wait(async () => !(await pointer.count()), 'feedback off');
    await delay(550);
    await toggle.click(); assert.equal(await pointer.count(), 0);
    const control = process.env.REDEVEN_PREVIEW_FIXTURE_CONTROL;
    assert.equal(control, path.join(process.env.FLOEGENCE_TEST_RUN_DIR, 't/lab-command'));
    const fixture = async command => {
      step = 'native ' + command;
      await writeFile(control, command, {flag: 'wx'});
      await delay(910);
      assert.equal(await stage.count(), 1);
    };
    const shape = () => canvas.evaluate(el => [el.width, el.height]);
    const rootRatio = 640/392;
    const ratio = async expected => {
      await canvas.waitFor({timeout:4000});
      const [width, height] = await shape();
      assert(Math.abs(width / height - expected) < .02, step + ' ' + [width,height]);
    };
    await ratio(rootRatio);
    await fixture('sheet');
    await ratio(372/184);
    await page.screenshot({path: path.join(output, 'native-sheet.png')});
    report.sheet = await shape();
    await fixture('dismiss'); await ratio(rootRatio);
    await fixture('menu'); await ratio(rootRatio);
    await fixture('move'); await ratio(rootRatio);
    await fixture('resize'); await ratio(720/412);
    report.resized = await shape();
    for (let cycle = 0; cycle < 3; cycle++) {
      await fixture('minimize');
      await wait(async () => !(await canvas.count()), 'minimize clears preview', 3500);
      await fixture('restore'); await canvas.waitFor({timeout:5000}); await ratio(720/412);
    }
    report.minimizedAndRestored = true;
    assert.equal(await pointer.count(), 0);
    step = 'close and reopen native viewer';
    await stage.locator('[data-floe-floating-window-control="close"]').click();
    await stage.waitFor({state:'detached',timeout:5000});
    const closedAt = Date.now();
    await delay(1500);
    assert.equal(await stage.count(), 0);
    report.hidden = [closedAt, Date.now()];
    await openComputerStage(page);
    await canvas.waitFor({timeout:6000});
    assert.equal(await pointer.count(), 0);
    await ratio(720/412);
    const pad = await readFile(path.join(process.env.FLOEGENCE_TEST_REPORTS, 'pad.log'), 'utf8');
    assert.match(pad, /^outline true 1 .* false$/mu);
    assert.match(pad, /^outline false 0 /mu);
    for (const [type,x,y] of [[1,165,135],[2,165,135],[1,260,145],[3,290,155],[4,290,155],[1,80,125],[2,325,198],[22,315,185]]) {
      assert(pad.includes('event ' + type + ' ' + x + '.0 ' + y + '.0'));
    }
    report.confirmedByWindow = true;
    finish.resolve();
    await wait(async () => !(await stage.count()), 'native completion');
    report.passed = true; return;
  }
  if (recovery) {
    step = 'browser recovery';
    await composer.fill('Inspect available system browser pages. Ask me which browser to use if none are available.');
    await composer.press('Enter');
    await wait(() => report.systemDiscoveryFailed, 'system discovery failure');
    const card = page.locator('[data-browser-recovery=system]');
    await card.waitFor({ timeout: 12000 });
    await card.getByText('Extension not connected').waitFor();
    const surface = page.locator('.flower-composer[data-browser-recovery-prompt]');
    const manual = surface.locator('[data-flower-input-answer-kind=custom]');
    const originalChoice = surface.locator('.flower-input-request-choice').filter({ hasText: 'Use the original Chrome tab' });
    const submit = surface.locator('.flower-input-request-submit');
    const draft = page.getByPlaceholder('Your reply');
    const continuation = card.getByRole('button', { name: 'Continue check' });
    const checkFolded = async name => {
      await wait(async () => await surface.evaluate(el => !el.hasAttribute('data-flower-composer-motion')), 'composer settled');
      assert.equal(await manual.getAttribute('aria-checked'), 'false');
      assert.equal(await draft.count(), 0);
      assert(await submit.isDisabled());
      assert.equal(await continuation.count(), 0);
      const insets = await surface.evaluate(el => {
        const outer = el.getBoundingClientRect();
        const header = el.querySelector('.flower-input-request-question-header').getBoundingClientRect();
        const panel = el.querySelector('[data-browser-recovery]').getBoundingClientRect();
        return [header.top - outer.top, header.left - outer.left, outer.right - panel.right];
      });
      (report.insets ??= {})[name] = insets;
      await page.screenshot({ path: path.join(output, name + '.png') });
      assert(insets.every(value => value >= 12 && Math.abs(value - insets[0]) <= 2), 'consistent recovery padding: ' + insets);
    };
    await checkFolded('browser-recovery');
    await manual.click();
    await wait(() => draft.evaluate(el => el === document.activeElement), 'manual reply focused');
    await draft.fill('Keep this unsent draft');
    assert(await submit.isEnabled());
    await originalChoice.click();
    assert.equal(await draft.count(), 0);
    await manual.click();
    assert.equal(await draft.inputValue(), 'Keep this unsent draft');
    await wait(async () => await surface.evaluate(el => !el.hasAttribute('data-flower-composer-motion')), 'manual editor settled');
    await page.screenshot({ path: path.join(output, 'manual-reply.png') });
    assert.equal(await continuation.count(), 0, 'a typed draft must take priority');
    await card.locator('[data-browser-settings]').click();
    await page.locator('.flower-computer-dialog, .flower-chrome-connection, [data-flower-computer-panel]').first().waitFor({timeout: 6000});
    await page.screenshot({ path: path.join(output, 'browser-settings.png') });
    await page.keyboard.press('Escape');
    await card.locator('[data-browser-settings]').click({trial:true,timeout:5000});
    assert.equal(await draft.inputValue(), 'Keep this unsent draft');
    report.draftPreserved = true;
    await draft.fill('');
    report.manualReplyVerified = true;
    step = 'reopen conversation';
    const reopenStart = performance.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (!await page.locator('.flower-surface').count()) await page.getByRole('button', { name: /^Redi(?: \+)?$/u }).click();
    await page.locator(`[data-flower-thread-id="${id}"] .flower-thread-card-select-button`).click({ timeout: 12000 });
    await card.getByText('Extension not connected').waitFor({ timeout: 12000 });
    await card.locator('[data-browser-settings]').click({trial:true,timeout:5000});
    report.reopened = true;
    report.reopenMs = Math.round(performance.now() - reopenStart);
    assert.equal(report.calls, 2, 'settings must never submit the model question');
    if (reconnect) {
      step = 'native connection';
      assert(home && path.isAbsolute(home) && process.platform === 'darwin');
      const status = () => request('GET', 'computer/extension/status');
      const inventory = () => request('GET', 'computer/candidates?thread_id=' + id);
      const installation = (await status()).installations.find(item => item.kind === 'google_chrome');
      assert.equal(installation.id, 'browser-' + createHash('sha256').update('google_chrome\0' + home).digest('hex').slice(0, 24), 'isolated registration required');
      const setup = await request('POST', 'computer/extension/setup', { installation_id: installation.id });
      assert(setup.extension_path.startsWith(home + path.sep));
      const profile = path.join(home, 'browser');
      await mkdir(profile);
      const hosts = path.join(home, 'Library/Application Support/Google/Chrome/NativeMessagingHosts');
      // Use the live directory, since Runtime replaces the manifest at restart.
      const registration = path.join(profile, 'NativeMessagingHosts');
      const deployment = process.env.REDEVEN_COMPUTER_NATIVE_DEPLOYMENT;
      if (deployment) await mkdir(registration);
      else await symlink(hosts, registration);
      // Some hosts deny native execution from removable media. The test
      // launcher can deploy the identical signed relay inside a private local directory.
      const register = async () => {
        if (!deployment) return;
        const filename = setup.native_host + '.json';
        const manifest = JSON.parse(await readFile(path.join(hosts, filename), 'utf8'));
        const wrapper = await readFile(manifest.path, 'utf8');
        assert.match(wrapper, /\/redeven-browser-bridge' browser-bridge /u);
        const binary = path.join(deployment, 'redeven-browser-bridge');
        assert(/^[/a-zA-Z0-9._-]+$/u.test(binary));
        const command = wrapper.replace(/^exec '[^']+' browser-bridge /mu, "exec '" + binary + "' browser-bridge ");
        assert.notEqual(wrapper, command);
        manifest.path = path.join(deployment, 'native-host');
        await writeFile(manifest.path, command, { mode: 0o700 });
        await writeFile(path.join(registration, filename), JSON.stringify(manifest));
      };
      await register();
      external = await chromium.launchPersistentContext(profile, {
        executablePath: chromium.executablePath(), headless: false, chromiumSandbox: true,
        env: { ...process.env, HOME: home }, ignoreDefaultArgs: ['--disable-extensions'],
        args: ['--disable-extensions-except=' + setup.extension_path, '--load-extension=' + setup.extension_path],
      });
      const first = external.pages()[0];
      await first.goto(url);
      const popup = await external.newPage();
      await popup.goto('chrome-extension://' + setup.extension_id + '/popup.html#' + setup.native_host);
      const connectStart = performance.now();
      await popup.locator('#connect-button').click({ timeout: 5000 });
      await wait(async () => {
        const state = await popup.evaluate(() => globalThis.chrome.runtime.sendMessage({ command: 'status' }));
        if (state.error) throw new Error('Native Messaging: ' + state.error);
        return (await status()).profiles.length === 1;
      }, 'Native Messaging handshake', 10000);
      report.initialConnectMs = Math.round(performance.now() - connectStart);
      if (process.env.REDEVEN_COMPUTER_CONNECTION_LOAD_SECONDS) {
        const { qualifyConnectionLoad } = await import('./computerBrowserConnectionLoad.mjs');
        report.load = await qualifyConnectionLoad({ popup, status, url,
          inventory: () => request('GET', 'computer/candidates?thread_id=' + id + '&browser_source=system'), file: path.join(output, 'load.jsonl'),
          seconds: Number(process.env.REDEVEN_COMPUTER_CONNECTION_LOAD_SECONDS) });
      }
      const original = (await inventory()).candidates.find(item => item.url === url + '/');
      assert(original && original.kind === 'browser.connected');
      const selected = await request('POST', 'computer/select', { thread_id: id, candidate_ref: original.candidate_ref });
      assert(selected.id && selected.ready);
      const other = await external.newPage();
      await other.goto(url);
      report.nativeMessaging = true;
      step = 'restart runtime';
      const start = Date.now();
      const restarted = await page.evaluate(() => window.redevenDesktopLauncher.performAction({ kind: 'restart_environment_runtime', environment_id: 'local' }));
      assert(restarted.ok, restarted.error?.code);
      await register();
      await wait(async () => (await status().catch(() => null))?.profiles.length === 1, 'automatic reconnect', 22000);
      report.restartAndReconnectMs = Date.now() - start;
      step = 'reselect original';
      const after = await inventory();
      const pages = after.candidates.filter(item => item.url === url + '/');
      assert.equal(pages.length, 2);
      assert.equal(after.current_target_id, selected.id);
      assert.equal(pages.filter(item => item.requires_reselection).length, 1);
      assert.equal(pages.find(item => item.requires_reselection).target_id, selected.id);
      await page.reload({ waitUntil: 'domcontentloaded' });
      if (!await page.locator('.flower-surface').count()) await page.getByRole('button', { name: /^Redi(?: \+)?$/u }).click();
      await page.locator('[data-flower-thread-id="' + id + '"] .flower-thread-card-select-button').click({ timeout: 12000 });
      const use = card.getByRole('button', { name: 'Use selection' });
      await use.waitFor({ timeout: 12000 });
      assert.equal(await continuation.count(), 0);
      await checkFolded('reselect');
      await use.click();
      await wait(async () => await card.getAttribute('data-ready') === 'true', 'page reselected', 8000);
      const rebound = await inventory();
      assert.equal(rebound.current_target_id, selected.id);
      assert(rebound.candidates.some(item => item.target_id === selected.id && !item.requires_reselection && item.state === 'ready'));
      assert.equal(report.calls, 2);
      report.rebound = true;
      step = 'explicit reply';
      await checkFolded('connected');
      await originalChoice.click();
      assert(await surface.getByRole('radio', { name: 'Use the original Chrome tab' }).isChecked());
      assert.equal(await draft.count(), 0);
      assert.equal(report.calls, 2);
      await submit.click();
      await wait(() => report.originalPageRead, 'reading the original page', 18000);
      assert.equal(report.replyVerified, true);
      assert.equal(report.calls, 4);
      assert.equal(report.pageLoads, 2);
    }
    assert.equal(report.effects, 0);
    report.passed = true;
    return;
  }
  await composer.fill('Open ' + url + ' in a new managed browser tab. Save once and verify the updated project board.');
  await composer.press('Enter');
  step = 'first frame';
  await wait(() => report.calls >= 4, 'target selection and navigation');
  const start = Date.now();
  await openComputerStage(page);
  const viewer = page.locator('.flower-computer-stage');
  await page.waitForFunction(() => document.querySelector('.flower-computer-stage img')?.naturalWidth > 0);
  report.firstFrameMs = Date.now() - start;
  await page.waitForFunction(() => document.querySelector('.flower-computer-stage')?.textContent.includes('Project board'));
  const initial = await viewer.boundingBox();
  await dragViewerHandle(page, viewer.locator('[data-floe-floating-window-titlebar="true"]'), 72, 40);
  const moved = await viewer.boundingBox();
  assert(Math.abs(moved.x - initial.x) > 30);
  await viewer.evaluate(node => {
    const img = node.querySelector('img');
    const changes = { removals: 0, empty: 0, newImages: 0 };
    const observer = new MutationObserver(records => {
      for (const change of records) for (const removed of change.removedNodes) if (removed === node || removed.contains(node)) changes.removals++;
      if (!node.isConnected || !node.querySelector('img[src]')) changes.empty++;
      if (node.querySelector('img') !== img) changes.newImages++;
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.stopViewerProbe = () => { observer.disconnect(); return changes; };
  });
  step = 'live actions';
  await page.waitForFunction(() => document.querySelector('.flower-computer-frame-rate')?.textContent.includes('3 FPS'));
  task.resolve();
  const cursor = viewer.locator('.flower-agent-pointer[data-kind="release"]');
  await cursor.waitFor({ state: 'attached', timeout: 45000 });
  await wait(() => report.hit, 'Save click');
  await delay(180);
  report.pointer = await cursor.evaluate(node => {
    const plane = node.parentElement.getBoundingClientRect(), point = node.getBoundingClientRect();
    return [(point.left-plane.left)/plane.width, (point.top-plane.top)/plane.height, window.getComputedStyle(node.parentElement).opacity];
  });
  await page.screenshot({ path: path.join(output, 'agent-click.png') });
  const [x,y,w,h] = report.hit;
  assert(Number(report.pointer[2]) > 0 && Math.abs(report.pointer[0]*w-x)<2 && Math.abs(report.pointer[1]*h-y)<2);
  if (extended) {
    report.gestures = [];
    const pointer = viewer.locator('.flower-agent-pointer');
    await pointer.evaluate(node => {
      window.pointerChanges = [];
      const observer = new MutationObserver(() => window.pointerChanges.push(node.dataset.kind));
      observer.observe(node, { attributes:true, attributeFilter:['data-kind'] });
      window.stopPointerProbe = () => observer.disconnect();
    });
    for (const [index, [name, , type, kind]] of gestures.entries()) {
      step = name;
      await wait(() => report.calls === index + 11, name + ' ready');
      if (name === 'coordinate') await viewer.locator('.flower-computer-zoom').last().click();
      if (name === 'double') await viewer.locator('.flower-computer-zoom').first().click();
      if (name === 'right') await page.emulateMedia({ reducedMotion: 'reduce' });
      const before = await page.evaluate(() => window.pointerChanges.length);
      inputs.length = 0;
      gates[index].resolve();
      await wait(() => report.calls === index + 12 && inputs.some(e => e.type === type), name + ' delivered');
      if (kind) await page.waitForFunction(({ before, kind }) => window.pointerChanges.slice(before).includes(kind), {before, kind}, {timeout:3000});
      const changes = await page.evaluate(from => window.pointerChanges.slice(from), before);
      if (!kind) {
        assert.deepEqual(changes, []);
        report.gestures.push({ name, changes });
        continue;
      }
      const hit = inputs.findLast(e => e.type === type);
      await delay(200);
      const tip = await pointer.evaluate((node, [w,h]) => {
        const plane = node.parentElement.getBoundingClientRect(), p = node.getBoundingClientRect();
        return { ...node.dataset, x:(p.left-plane.left)*w/plane.width, y:(p.top-plane.top)*h/plane.height,
          transition:window.getComputedStyle(node).transitionDuration, wheel:node.style.getPropertyValue('--wheel-angle') };
      }, [w,h]);
      report.gestures.push({ name, hit, tip, changes });
      assert.equal(tip.kind, kind);
      assert(Math.abs(tip.x-hit.x)<2 && Math.abs(tip.y-hit.y)<2, name + ' alignment');
      if (name === 'double') assert.equal(tip.count, '2');
      if (name === 'right') {
        assert.equal(tip.button, 'right');
        assert.equal(tip.transition, '0s');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
      }
      if (name === 'drag') assert(changes.filter(change => change === 'drag').length >= 2);
      if (name === 'wheel') assert.equal(tip.wheel, Math.PI / 2 + 'rad');
    }
    await page.evaluate(() => window.stopPointerProbe());
    gates.at(-1).resolve();
    step = 'rate change';
    await wait(() => report.calls >= 43, 'before FPS change', 140000);
    await viewer.locator('.flower-computer-frame-rate [role="combobox"]').click();
    await page.getByRole('option', { name: '10 FPS', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.flower-computer-frame-rate select')?.value === '10');
    await delay(750);
  } else await wait(() => report.calls >= 72, '69 executions', 240000);
  report.changes = await page.evaluate(() => window.stopViewerProbe());
  assert.deepEqual(report.changes, { removals: 0, empty: 0, newImages: 0 });
  const final = await viewer.boundingBox();
  assert(Math.abs(final.x - moved.x) <= 1 && Math.abs(final.y - moved.y) <= 1);
  if (extended) {
    await viewer.locator('[data-floe-floating-window-control="close"]').click();
    await viewer.waitFor({ state: 'detached' });
    closing.resolve();
    await wait(() => report.calls >= 56, 'actions after explicit close', 60000);
    assert.equal(await viewer.count(), 0);
    await openComputerStage(page);
    await page.waitForFunction(() => document.querySelector('.flower-computer-stage img')?.naturalWidth > 0);
    assert.equal(await viewer.locator('.flower-agent-pointer').count(), 0);
    reopening.resolve();
    await wait(() => report.calls >= 72, 'actions after restore', 60000);
    report.changedFPS = 10;
    report.hiddenThroughCalls = 13;
  }
  assert.equal(report.effects, 1);
  assert.equal(report.savedValue, 'Q41');
  assert(report.handleRead && report.combinedObservation);
  assert.equal(report.pageLoads, 1);
  assert.equal(report.verifiedReads, 69);
  await page.screenshot({ path: path.join(output, 'stable-viewer.png') });
  const evidence = await page.evaluate(() => window.__stopComputerLiveEvidence());
  await writeFile(path.join(output, 'live.json'), JSON.stringify(evidence));
  const target = await viewer.locator('[data-computer-target]').getAttribute('data-computer-target');
  report.decoded = decodedLiveFramesForTarget(evidence, target).length;
  report.revisions = [...new Set(evidence.frames.map(f => f.revision))];
  assert(report.decoded > 1 && report.revisions.length === (extended ? 3 : 1) && !evidence.frames.some(f => f.error));
  finish.resolve();
  await viewer.waitFor({ state: 'detached' });
  report.passed = true;
} catch (error) {
  report.failure = { step, reason: String(error) };
  await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  if (native) {
    const evidence = await page.evaluate(() => window.__stopComputerLiveEvidence());
    await writeFile(path.join(output, 'live.json'), JSON.stringify(evidence));
    if (report.hidden) {
      report.hiddenFrames = evidence.frames.filter(f => f.at > report.hidden[0]+300 && f.at < report.hidden[1]).length;
      if (report.hiddenFrames || evidence.frames.some(f => f.error)) {
        report.passed = false;
        report.errors.push('Unexpected frame while hidden or interrupted native observation');
      }
    }
  }
  await external?.close();
  for (const gate of [...gates, ...nativeGates]) gate.resolve();
  task.resolve(); closing.resolve(); reopening.resolve(); finish.resolve();
  if (id) await request('DELETE', 'threads/' + id + '?force=true').catch(() => { report.cleanupPending = true; });

  for (const server of [site, provider]) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report);
  if (native && !report.failure) assert(report.passed);
}
}
