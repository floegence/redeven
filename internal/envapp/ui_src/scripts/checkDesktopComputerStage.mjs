/* global window, document, getComputedStyle */
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { once } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { ensureFlowerSurface, findDeepSeekProvider } from '../../../../scripts/smoke_flower_deepseek.mjs';
import { observeDesktopComputerFrames, decodedLiveFramesForTarget } from './desktopComputerLiveEvidence.mjs';
import { qualifyComputerViewer } from './computerViewerInteraction.mjs';
import { qualifyComputerStop } from './computerLifecycleQualification.mjs';
import { qualifyComputerRecovery } from './computerRecoveryQualification.mjs';
import { webtopRuntimeQualification } from './webtopRuntimeQualification.mjs';
import { forwardQualificationResponse } from '../../../../scripts/qualification_response_stream.mjs';
import { createComputerTask, configureComputerTask, openComputerStage, collectComputerActivities } from './computerTaskQualification.mjs';
import { fileAnimationFacts, assertFileAnimationEvidence, providerStreamCompleted, parseComputerModelOutput } from './computerFileAcceptance.mjs';

// This qualification drives the built Desktop welcome surface. It deliberately
// does not replace its adapter, provider, Activity mapper, or media loader.
assert.equal(process.env.REDEVEN_COMPUTER_USE_E2E, '1');
const cdp = process.env.REDEVEN_DESKTOP_CDP;
const webtopURL = process.env.REDEVEN_COMPUTER_WEBTOP_URL;
const scenario = process.env.REDEVEN_COMPUTER_UI_SCENARIO ?? 'complete';
assert(['complete', 'lifecycle', 'recovery', 'native', 'file-animation'].includes(scenario), 'unknown UI qualification scenario');
assert(scenario !== 'recovery' || webtopURL, 'recovery qualification requires the isolated Linux container');
assert(Boolean(cdp) !== Boolean(webtopURL), 'identify exactly one task-owned Desktop or Linux Webtop');
if (webtopURL) assert.equal(process.platform, 'linux', 'Webtop qualification must execute inside Linux');
const output = process.env.REDEVEN_COMPUTER_EVIDENCE_DIR;
assert(output && path.isAbsolute(output), 'an absolute evidence directory is required');
const source = process.env.REDEVEN_COMPUTER_CONFIG_ROOT;
assert(source, 'REDEVEN_COMPUTER_CONFIG_ROOT must contain the authorized local DeepSeek configuration');
const config = JSON.parse(await readFile(path.join(source, 'config.json'), 'utf8'));
const secrets = JSON.parse(await readFile(path.join(source, 'secrets.json'), 'utf8'));
const model = process.env.REDEVEN_COMPUTER_USE_MODEL ?? 'deepseek-flash';
assert.equal(model, 'deepseek-flash', 'acceptance must use the configured Flash model');
const { provider, apiKey } = findDeepSeekProvider(config, secrets, { model, requireConfigured: true });
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const catalog = JSON.parse(await readFile(path.join(root, 'internal/config/model_catalog.generated.json'), 'utf8'));
const modelCapability = catalog.providers.deepseek.find(entry => entry.model_name === model);
assert(modelCapability?.input_modalities.includes('image') && modelCapability.supports_tools !== false && modelCapability.status !== 'unsupported', 'configured model must accept images and tools');
const browser = cdp ? await chromium.connectOverCDP(cdp) : await chromium.launch({ headless: false });
const page = webtopURL ? await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  : browser.contexts()[0].pages().find((entry) => entry.url() === new URL('desktop/dist/welcome/index.html', `file://${root}`).href);
assert(page, 'CDP does not belong to this checkout built Desktop');
// Qualification selectors use the canonical English copy in this isolated app.
if (cdp) {
  await page.evaluate(() => window.redevenDesktopLanguage.setPreference('en-US'));
  await page.waitForFunction(() => document.documentElement.lang === 'en-US');
}
const streamErrors = [];
if (webtopURL) {
  try {
  const session = await page.context().newCDPSession(page);
  const streams = new Set();
  const viewerRequests = new Map();
  const forward = async (id, data) => {
    if (!data) return;
    await page.evaluate(({ id, data }) => window.__recordComputerStreamChunk?.({ kind: 'chunk', stream_id: id,
      chunk: Uint8Array.from(atob(data), (value) => value.charCodeAt(0)) }), { id, data });
  };
  await session.send('Network.enable');
  session.on('Network.requestWillBeSent', (event) => {
    if (new URL(event.request.url).pathname !== '/_redeven_proxy/api/ai/computer/view' || !event.request.postData) return;
    const { revision, thread_id, target_id, interaction_id } = JSON.parse(event.request.postData);
    if (!interaction_id && viewerRequests.size < 64) viewerRequests.set(event.requestId, { revision, thread_id, target_id, at: Date.now() });
  });
  session.on('Network.responseReceived', (event) => {
    const viewer = viewerRequests.get(event.requestId);
    if (viewer) {
      viewerRequests.delete(event.requestId);
      void page.evaluate(response => window.__recordComputerViewerResponse?.(response), { kind: 'viewer', ...viewer, status: event.response.status })
        .catch(() => streamErrors.push('viewer_response_observation_failed'));
    }
    const mediaPath = new URL(event.response.url).pathname;
    if (mediaPath.includes('/computer-media/')) {
      void page.evaluate(response => window.__recordComputerViewerResponse?.(response), { kind: 'media', path: mediaPath, at: Date.now(), status: event.response.status })
        .catch(() => streamErrors.push('media_response_observation_failed'));
    }
    if (new URL(event.response.url).pathname !== '/_redeven_proxy/api/ai/flower/stream') return;
    streams.add(event.requestId);
    void session.send('Network.streamResourceContent', { requestId: event.requestId })
      .then((result) => forward(event.requestId, result.bufferedData)).catch(() => streamErrors.push('workspace_stream_observation_failed'));
  });
  session.on('Network.dataReceived', (event) => {
    if (streams.has(event.requestId)) void forward(event.requestId, event.data).catch(() => streamErrors.push('workspace_chunk_observation_failed'));
  });
  await page.goto(webtopURL);
  } catch (error) { await browser.close(); throw error; }
}
await mkdir(output, { recursive: true });
let completed = 0;
let loginCompleted = false;
let loginInputVerified = false;
const privateASCIIInput = 'qualification-private-input-'.repeat(3);
// Unicode is intentional: this fixture exercises native IME composition.
const privateIMEInput = '\u79c1\u5bc6\u8f93\u5165';
const privateFixtureInput = privateASCIIInput + privateIMEInput;
let takeoverEvidence;
let viewerInteraction;
const lifecycleEvidence = [];
const recoveryEvidence = [];
const webtopRuntime = webtopURL ? webtopRuntimeQualification() : undefined;
const pendingNavigations = new Set();
const lifecycleFixture = { navigationStarted: 0, recovered: new Set(), releaseNavigation: () => {
  for (const response of pendingNavigations) response.end('<!doctype html><title>Released</title><h1>Released navigation</h1>');
  pendingNavigations.clear();
} };
const controls = { double: false, entered: false, scrolled: false, loads: 0, second: false };
const controlInputEvents = [];
// A moving pixel fixture distinguishes live sampling from repeated static
// keyframes without requiring extra model actions or changing control layout.
const liveMarker = '<style>@keyframes live-marker{from{background:#dc3020}to{background:#205cdd}}#live-marker{position:fixed;right:20px;top:20px;width:24px;height:24px;animation:live-marker .6s linear infinite alternate;pointer-events:none}</style><div id="live-marker" aria-hidden="true"></div>';
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://fixture');
  if (url.pathname === '/control-input-event') {
    const type = url.searchParams.get('type');
    const time = Number(url.searchParams.get('time'));
    if (['pointerdown', 'pointerup', 'pointermove', 'keydown', 'keyup', 'wheel'].includes(type) && Number.isFinite(time)) {
      if (controlInputEvents.length < 100) controlInputEvents.push({ type, time });
    }
    response.writeHead(204); response.end(); return;
  }
  if (url.pathname === '/slow-navigation') {
    lifecycleFixture.navigationStarted++;
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.flushHeaders();
    pendingNavigations.add(response);
    response.once('close', () => pendingNavigations.delete(response));
    return;
  }
  if (url.pathname === '/recovered') {
    lifecycleFixture.recovered.add(url.searchParams.get('phase'));
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.end('<!doctype html><title>Browser recovered</title><style>body{background:#d6f5e5;font:32px system-ui;padding:60px}</style><h1>Browser recovered</h1>');
    return;
  }
  if (url.pathname === '/signin') {
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.end(`<!doctype html><title>Sign-in fixture</title><style>body{background:#d6e5f5;font:24px system-ui;padding:60px}input,button{display:block;font:24px system-ui;margin:20px;padding:12px}</style>
      <h1>Sign in to the fixture</h1><form onsubmit="event.preventDefault();fetch('/signin-complete',{method:'POST',body:new URLSearchParams(new FormData(this))}).then(r=>{if(r.ok)location.href='/signed-in'})">
      <input name="user" aria-label="User" autofocus><input name="password" aria-label="Password" type="password"><button>Continue</button></form>`);
    return;
  }
  if (url.pathname === '/signin-complete' && request.method === 'POST') {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => { body += chunk; if (body.length > 1024) request.destroy(); });
    request.on('end', () => {
      const fields = new URLSearchParams(body);
      loginInputVerified = fields.get('user') === 'u' && fields.get('password') === privateFixtureInput;
      loginCompleted = loginInputVerified;
      response.writeHead(loginInputVerified ? 204 : 400); response.end();
    });
    return;
  }
  if (url.pathname === '/signed-in') {
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.end('<!doctype html><title>Signed in</title><style>body{background:#d6f5e5;font:32px system-ui;padding:60px}</style><h1>Sign-in complete</h1>'); return;
  }
  if (url.pathname === '/control-event') {
    const event = url.searchParams.get('event');
    if (event === 'double') controls.double = true;
    if (event === 'enter' && url.searchParams.get('value') === 'Flower') controls.entered = true;
    if (event === 'scroll') controls.scrolled = true;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(controls));
    return;
  }
  if (url.pathname === '/controls' || url.pathname === '/second') {
    if (url.pathname === '/controls') controls.loads += 1;
    else controls.second = true;
    response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    response.end(`<!doctype html><title>Flower action qualification</title>
      <style>body{font:24px system-ui;margin:48px;min-height:1800px;background:#d6f5e5;color:#17304a}button,input{font:24px system-ui;padding:18px;margin:12px 0}input{display:block}footer{margin-top:1100px}</style>
      ${liveMarker}<h1>${url.pathname === '/second' ? 'Second page' : 'Browser actions'}</h1>
      <button ondblclick="report('double')">Double click me</button>
      <label>Enter Flower, then press Enter<input onkeydown="if(event.key==='Enter')report('enter',this.value)"></label>
      <output>${JSON.stringify(controls)}</output><footer>Bottom of page</footer>
      <script>function report(event,value=''){fetch('/control-event?event='+event+'&value='+encodeURIComponent(value)).then(r=>r.json()).then(r=>document.querySelector('output').textContent=JSON.stringify(r))}addEventListener('scroll',()=>report('scroll'));
      for(const type of ['pointerdown','pointerup','pointermove','keydown','keyup','wheel'])addEventListener(type,event=>{if(event.isTrusted)fetch('/control-input-event?type='+event.type+'&time='+event.timeStamp)},true)</script>`);
    return;
  }
  if (request.url === '/complete' && request.method === 'POST') {
    completed += 1;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ completed }));
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end(`<!doctype html><title>Flower visual qualification</title>
    <style>body{font:24px system-ui;background:#ecf3fb;color:#17304a;padding:60px}button{font:24px system-ui;background:#126846;color:white;padding:24px 40px;border:0}output{display:block;margin-top:28px}</style>
    ${liveMarker}<h1>Visual task</h1><button onclick="fetch('/complete',{method:'POST'}).then(r=>r.json()).then(r=>{document.querySelector('output').textContent='Completed '+r.completed;document.body.style.background='#d6f5e5'})">Complete step</button><output>Ready</output>`);
});
if (scenario !== 'file-animation') { server.listen(0, '127.0.0.1'); await once(server, 'listening'); }
const fixtureURL = server.listening ? `http://127.0.0.1:${server.address().port}` : undefined;
const protocol = [];
const protocolErrors = [];
const proxy = http.createServer(async (request, response) => {
  let record;
  try {
    if (request.method !== 'POST' || request.url !== '/responses') {
      response.writeHead(404);
      response.end('Unknown qualification route');
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    if (request.url === '/responses') {
      const body = JSON.parse(raw.toString());
      assert.equal(body.model, model);
      for (const value of [privateASCIIInput, privateIMEInput]) assert.equal(raw.includes(Buffer.from(value)), false, 'private user input entered the provider request');
      assert((body.tools ?? []).every((tool) => tool.type === 'function'));
      record = { model: body.model, wireBytes: raw.length, toolCount: body.tools?.length ?? 0, tools: (body.tools ?? []).map((tool) => tool.name),
        animationFacts: fileAnimationFacts(body.input),
        animationOutputShapes: scenario === 'file-animation' ? (body.input ?? []).filter(item => item.type === 'function_call_output').flatMap(item => {
          const texts = typeof item.output === 'string' ? [item.output] : (item.output ?? []).filter(part => part.type === 'input_text').map(part => part.text);
          return texts.map(text => {
            const value = parseComputerModelOutput(text);
            if (!value) return { call_id: item.call_id, json: false, error_prefix: text.startsWith('ERROR: ') };
            const data = value.data;
            const observation = data?.observation ?? data?.observations?.[data?.current_observation_index]?.observation;
            return { call_id: item.call_id, json: true, data_keys: Object.keys(data ?? {}), completed: data?.completed, status: value.status, index: data?.current_observation_index,
              observations: data?.observations?.map(entry => ({keys: Object.keys(entry), observation_keys: Object.keys(entry.observation ?? {})})),
              observation_keys: Object.keys(observation ?? {}), nodes: observation?.nodes?.length, roles: [...new Set((observation?.nodes ?? []).map(node => node.canonical_role ?? node.role))],
              truncated: observation?.truncated, document: Boolean(observation?.document_id), action_executed: data?.action_executed };
          });
        }) : undefined,
        calls: (body.input ?? []).filter(item => item.type === 'function_call').map(item => {
          const args = typeof item.arguments === 'string' ? JSON.parse(item.arguments) : item.arguments;
          let urlType;
          if (/^browser[_.]navigate$/u.test(item.name)) urlType = new URL(args.url).protocol;
          else if (/^computer[_.]exec$/u.test(item.name) && /browser\.navigate\(['"]file:\/\//u.test(args.code ?? '')) urlType = 'file:';
          return { call_id: item.call_id, tool: item.name, ...(urlType ? { url_type: urlType } : {}) };
        }),
        imageCount: (body.input ?? []).reduce((count, item) => {
          const content = item.type === 'function_call_output' ? item.output : item.content;
          return count + (Array.isArray(content) ? content.filter((part) => part.type === 'input_image').length : 0);
        }, 0),
        imageToolOutput: (body.input ?? []).some((item) => item.type === 'function_call_output' && Array.isArray(item.output) && item.output.some((part) => part.type === 'input_image')),
        // Record only numeric pointer geometry from this qualification. Never
        // retain text input, URLs, raw provider bodies, or image transport data.
        pointerCalls: (body.input ?? []).filter((item) => item.type === 'function_call' && /^computer[_.](click|double_click|scroll|drag)$/u.test(item.name ?? '')).map((item) => {
          const args = typeof item.arguments === 'string' ? JSON.parse(item.arguments) : item.arguments;
          return { id: item.call_id, tool: item.name, coordinates: Object.fromEntries(Object.entries(args ?? {}).filter(([key, value]) => /^(x|y|from_x|from_y|to_x|to_y|delta_x|delta_y)$/u.test(key) && typeof value === 'number')) };
        }) };
      protocol.push(record);

    }
    const upstream = await fetch(new URL('/responses', provider.base_url), {
      method: request.method, headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      ...(raw.length ? { body: raw } : {}),
    });
    if (record) record.httpStatus = upstream.status;
    const completion = record ? upstream.clone().text().then(providerStreamCompleted, () => false) : undefined;
    const streamStatus = await forwardQualificationResponse(upstream, response);
    if (record) { record.streamStatus = streamStatus; record.providerCompleted = await completion; }
  } catch (error) {
    if (record) record.streamStatus = 'interrupted';
    protocolErrors.push(error instanceof assert.AssertionError ? error.message : 'Qualification proxy transport failed');
    if (response.headersSent || response.destroyed) response.destroy();
    else { response.writeHead(502); response.end('Qualification proxy failed.'); }
  }
});
proxy.listen(0, '127.0.0.1');
await once(proxy, 'listening');
const request = (method, url, body) => page.evaluate(async ({ method, url, body }) => {
  if (!window.redevenDesktopSettings) {
    const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(`Runtime request failed: ${response.status}`);
    return result.data;
  }
  const result = await window.redevenDesktopSettings.requestRuntimeFlower({ method, path: url, ...(body ? { body } : {}) });
  if (!result.ok) throw new Error(`Runtime request failed: ${result.error.code || result.error.status} (${result.error.status}): ${result.error.message}`);
  return result.data;
}, { method, url, body });
async function waitForProgress(predicate, label, timeout = 180_000, requireActiveTurn = false) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const status = await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-status');
    if (status === 'failed' || status === 'canceled') {
      const id = await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-id');
      const response = await request('GET', `/_redeven_proxy/api/ai/threads/${id}`);
      const root = response.data ?? response;
      throw new Error(`${label}: thread ${id} ${status} (${root.thread?.run_error_code ?? 'unknown'})`);
    }
    if (await predicate()) return;
    if (requireActiveTurn && status === 'waiting_user') throw new Error(`${label}: automation yielded control; explicit user continuation is required`);
    if (requireActiveTurn && status === 'success') throw new Error(`${label}: model turn completed without the required fixture outcome`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${label} timed out`);
}
function verifyDecodedTargetFrames(liveEvidence, target, turns) {
  for (const [index, turn] of turns.entries()) {
    const live = decodedLiveFramesForTarget({ ...liveEvidence, frames: liveEvidence.frames.filter(frame => frame.at >= turn.startedAt && frame.at <= turn.finishedAt) }, target);
    assert(live.length >= 3 && new Set(live.map(frame => frame.sha256)).size >= 2,
      `${target} turn ${index + 1}: continuous workspace frames did not reach decoded Stage pixels`);
    turn.live = { decodedFrames: live.length, distinctImages: new Set(live.map(frame => frame.sha256)).size };
  }
}
const stageHasImage = () => page.evaluate(() => {
  const image = document.querySelector('.flower-computer-stage-frame');
  return image?.naturalWidth >= 640 && image.complete;
});

const evidence = [];
const ownedThreads = new Set();
let threadID;
let nativeDirectory;
let nativeProcess;
let nativeExit;
let nativeEvidence;
let nativeTargetID;
let liveEvidence;
const nativeRequested = process.env.REDEVEN_COMPUTER_NATIVE_E2E === '1';
const linuxRequested = process.env.REDEVEN_COMPUTER_X11_E2E === '1';
assert(!linuxRequested || (webtopURL && !nativeRequested), 'X11 qualification requires Linux Webtop');
assert(scenario !== 'native' || (nativeRequested && cdp), 'native qualification requires the identified macOS Desktop');
let linuxEvidence;
try {
  await page.bringToFront();
  await request('PUT', '/_redeven_proxy/api/ai/provider_bundle', {
    model_profile: { current_model_id: `${provider.id}/${model}`, providers: [{ ...provider, base_url: `http://127.0.0.1:${proxy.address().port}` }] },
    provider_api_key_patches: [{ provider_id: provider.id, api_key: apiKey }],
    web_search_provider_key_patches: [],
  });
  await request('PUT', '/_redeven_proxy/api/ai/default_permission', { permission_type: 'full_access' });
  await request('PUT', '/_redeven_proxy/api/ai/computer_use', { enabled: true });
  await page.reload();
  console.log(`${webtopURL ? 'Linux Webtop' : 'Desktop'} configured; opening Flower through its visible controls.`);
  if (webtopURL) await ensureFlowerSurface(page);
  if (!await page.locator('.flower-surface').count()) {
    await page.getByRole('button', { name: /^Flower$/ }).click();
  }
  await page.locator('.flower-new-chat-button').click();
  await page.evaluate(observeDesktopComputerFrames);
  if (scenario === 'file-animation') {
    const fixture = path.join(output, 'animation.html');
    const fileURL = pathToFileURL(fixture).href;
    await writeFile(fixture, `<!doctype html><title>Flower local animation acceptance</title>
      <style>body{font:24px system-ui;background:#edf4fa;padding:40px}button{font:24px system-ui;padding:16px}svg{display:block;margin:30px}circle{animation:move 1s infinite alternate}@keyframes move{to{transform:translateX(220px)}}</style>
      <h1>Local SVG animation</h1><svg role="img" aria-label="Flower animation" width="400" height="100"><circle cx="40" cy="50" r="24" fill="#177b62"/></svg>
      <button onclick="document.querySelector('circle').style.animationPlayState='paused';document.querySelector('output').textContent='Animation paused';document.querySelector('output').setAttribute('aria-label','Animation paused');this.textContent='Resume animation';this.onclick=()=>{document.querySelector('circle').style.animationPlayState='running';document.querySelector('output').textContent='Animation running';document.querySelector('output').setAttribute('aria-label','Animation running');this.textContent='Pause animation'}">Pause animation</button>
      <output role="status" aria-label="Animation running" aria-live="polite">Animation running</output>`);
    threadID = await createComputerTask({ page, request, ownedThreads });
    // The isolated Runtime starts without browser state. Prepare it through
    // the product's visible consent path before asking the real model to act.
    await page.locator('.flower-chat-header').getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Browser and desktop', exact: true }).click();
    await page.getByRole('dialog', { name: 'Browser and desktop', exact: true }).getByRole('button', { name: 'Browser settings', exact: true }).click();
    const browserSetup = page.getByRole('dialog', { name: 'Built-in headless browser', exact: true });
    // Read-only preflight exposes transport failures before waiting on UI copy.
    await request('GET', '/_redeven_proxy/api/browser/installation');
    const download = browserSetup.getByRole('radio', { name: /^Download in environment/u });
    const install = browserSetup.getByRole('button', { name: 'Download and install', exact: true });
    await Promise.race([download.waitFor(), browserSetup.getByText('Ready for web tasks. Website sign-ins are saved separately.', { exact: true }).waitFor()]);
    if (await download.isVisible()) { await download.check(); await install.click(); }
    await browserSetup.getByText('Ready for web tasks. Website sign-ins are saved separately.', { exact: true }).waitFor({ timeout: 240000 });
    await browserSetup.getByLabel('Close', { exact: true }).click();
    console.log('Isolated browser prepared through the built-in installation consent UI.');
    const composer = page.locator('.flower-surface textarea').first();
    for (const [index, prompt] of [
      `Open the local HTML ${fileURL} directly with browser_navigate using file://. Use only computer/browser tools. Do not start a server or proxy. Observe the SVG image with canonical role image and its actual name. Pause the animation, read the status to verify Animation paused, then emit a full ui.observe and ui.screenshot in the same computer_exec script. Use ui.assert on the read status. Report completion only after the structured result proves the paused state. Leave it paused.`,
      `On the current local file page, resume the animation. Use computer_exec to click Resume animation, read the status and assert it is Animation running, then ui.observe({full:true}) and ui.screenshot in that same script. Use only computer/browser tools, and report verification only after the structured result proves it is running.`,
    ].entries()) {
      await composer.fill(prompt); await composer.press('Enter');
      await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor();
      await waitForProgress(async () => await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-status') === 'success', `file animation turn ${index + 1}`, 180000, true);
    }
    const confirmed = assertFileAnimationEvidence(protocol, model);
    assert.deepEqual(protocolErrors, [], 'provider protocol assertions failed');
    const runConfig = JSON.parse(await readFile(path.join(output, '../run-config.json'), 'utf8'));
    const bundleBytes = await readFile(path.join(output, '../bundle-manifest.json'));
    const bundle = JSON.parse(bundleBytes);
    assert.equal(createHash('sha256').update(bundleBytes).digest('hex'), runConfig.bundleManifestSHA256, 'bundle hash mismatch');
    assert.equal(bundle.commit, runConfig.commit.slice(0, 12), 'bundle commit mismatch');
    await writeFile(path.join(output, 'evidence.json'), JSON.stringify({ scope: 'real-deepseek-flash-local-svg-animation', passed: true,
      provider_id: provider.id, model, navigation_url_type: 'file:', bundle_commit: bundle.commit,
      bundle_hash: runConfig.bundleManifestSHA256, source_diff_hash: runConfig.sourceDiffSHA256,
      thread_id: threadID, ...confirmed, protocol }, null, 2));
    await rm(fixture);
    console.log('Real DeepSeek Flash file navigation, SVG observation, pause and resume acceptance passed.');
  } else if (scenario === 'lifecycle') {
    await qualifyComputerStop({ page, request, fixtureURL, fixture: lifecycleFixture, ownedThreads, waitForProgress, results: lifecycleEvidence });
    assert(protocol.some((entry) => entry.imageToolOutput), 'follow-up did not return a real tool image to the provider');
    assert.deepEqual(protocolErrors, [], 'provider protocol assertions failed');
    await writeFile(path.join(output, 'evidence.json'), JSON.stringify({ scope: 'computer-stop-and-follow-up-ui', lifecycleEvidence, model, protocol }, null, 2));
    console.log('Focused Stop and follow-up UI qualification passed; this does not cover other product scenarios.');
  } else if (scenario === 'recovery') {
    await qualifyComputerRecovery({ page, request, fixtureURL, fixture: lifecycleFixture, ownedThreads, waitForProgress, restart: webtopRuntime.restart, output, results: recoveryEvidence });
    assert(protocol.some((entry) => entry.imageToolOutput));
    assert.deepEqual(protocolErrors, [], 'provider protocol assertions failed');
    await writeFile(path.join(output, 'evidence.json'), JSON.stringify({ scope: 'computer-isolation-fork-restart-ui', recoveryEvidence, model, protocol }, null, 2));
    console.log('Focused recovery UI qualification passed; this does not cover other product scenarios.');
  } else qualification: {
  const nativeOnly = scenario === 'native';
  threadID = await createComputerTask({ page, request, ownedThreads, origin: fixtureURL });
  for (const [index, prompt] of (nativeOnly ? [] : [
    `Open ${fixtureURL} in a browser, click Complete step once, and tell me the completed number shown on the page. Let me watch what you are doing.`,
    'On the current page, use computer_capture_screenshot and computer_click to click Complete step once more. Take a screenshot and report the completed number. Use only computer tools; do not navigate or use terminal or HTTP fetch.',
    `Open ${fixtureURL}/controls using browser_navigate. Inspect it with computer_capture_screenshot. Use computer_double_click on Double click me. Click the text input, use computer_type_text to enter Flower, and computer_press_key to press Enter. Use computer_scroll to scroll down and computer_wait to wait for the page. Use browser_reload to reload it. Navigate to ${fixtureURL}/second, then use browser_go_back to return to /controls. Take a final screenshot and report the result. Use only browser and computer tools; do not use terminal or HTTP fetch.`,
  ]).entries()) {
    const startedAt = Date.now();
    const composer = page.locator('.flower-surface textarea').first();
    await composer.fill(prompt);
    await composer.press('Enter');
    await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor({ state: 'visible' });
    await page.waitForFunction(() => Boolean(document.querySelector('.flower-surface')?.getAttribute('data-flower-selected-thread-id')));
    threadID = await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-id');
    ownedThreads.add(threadID);
    console.log(`Turn ${index + 1} submitted through Flower Composer.`);
    await openComputerStage(page);
    await waitForProgress(stageHasImage, 'Stage image');
    if (index < 2) {
      await waitForProgress(() => completed >= index + 1, 'fixture click');
      assert.equal(completed, index + 1, 'the actual fixture click did not finish');
    }
    await waitForProgress(async () => await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').count() === 0, 'turn completion');
    await page.locator('.flower-computer-stage').waitFor({ state: 'detached' });
    await openComputerStage(page);
    await page.waitForFunction(() => {
      const image = document.querySelector('.flower-computer-stage-frame');
      return image?.naturalWidth >= 640 && image.complete;
    });
    if (index === 2) {
      assert(controls.double && controls.entered && controls.scrolled && controls.loads >= 3 && controls.second,
        'the actual double click, text entry, keyboard, scroll, reload, and history fixture did not finish');
    }
    const frame = await page.evaluate(() => {
      const image = document.querySelector('.flower-computer-stage-frame');
      const stage = document.querySelector('.flower-computer-stage');
      const content = stage.querySelector('[data-floe-floating-window-content="true"]');
      const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 100;
      const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0, 160, 100);
      const bytes = ctx.getImageData(0, 0, 160, 100).data;
      const colors = new Set(); for (let i = 0; i < bytes.length; i += 4) colors.add(`${bytes[i]},${bytes[i+1]},${bytes[i+2]}`);
      return { width: image.naturalWidth, height: image.naturalHeight, blob: image.src.startsWith('blob:'), colors: colors.size, background: Array.from(bytes.slice(0, 3)), visibleText: content.innerText.trim(), role: stage.closest('[role="dialog"]')?.getAttribute('role') };
    });
    assert(frame.blob && frame.colors > 10 && frame.visibleText === '' && frame.role === 'dialog', 'the media-only Stage did not display actual pixels');
    assert.deepEqual(frame.background, [214, 245, 229], 'Stage did not advance to the completed fixture screenshot');
    const screenshot = path.join(output, `desktop-turn-${index + 1}.png`);
    await page.screenshot({ path: screenshot });
    evidence.push({ turn: index + 1, startedAt, finishedAt: Date.now(), fixtureCompleted: completed, ...(index === 2 ? { controls: { ...controls } } : {}), frame, screenshot });
    console.log(JSON.stringify(evidence.at(-1)));
  }
  if (nativeRequested) {
    assert.equal(process.platform, 'darwin', 'native qualification requires macOS');
    nativeDirectory = await mkdtemp(path.join(output, 'native-fixture-'));
    const appContents = path.join(nativeDirectory, 'Fixture.app/Contents');
    await mkdir(path.join(appContents, 'MacOS'), { recursive: true });
    await writeFile(path.join(appContents, 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>dev.floegence.redeven.computer-fixture</string><key>CFBundleExecutable</key><string>Fixture</string><key>CFBundleName</key><string>Flower Native Fixture</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');
    const executable = path.join(appContents, 'MacOS/Fixture');
    const resultFile = path.join(nativeDirectory, 'result.json');
    await promisify(execFile)('swiftc', [path.join(root, 'scripts/fixtures/nativeComputerUse.swift'), '-o', executable, '-framework', 'AppKit']);
    nativeProcess = spawn(executable, [resultFile, '--background'], { stdio: 'ignore' });
    nativeExit = once(nativeProcess, 'exit');
    await waitForProgress(() => readFile(resultFile).then(() => true, () => false), 'native fixture readiness', 15_000);
    let windows;
    await waitForProgress(async () => {
      windows = (await request('GET', '/_redeven_proxy/api/ai/computer/targets')).filter(target => target.app_bundle_id === 'dev.floegence.redeven.computer-fixture');
      return windows.length > 0;
    }, 'native AX and WindowServer discovery', 15000);
    assert.equal(windows.length, 1, 'native fixture must expose one exact window');
    nativeTargetID = windows[0].id;
    await configureComputerTask({ page, request, threadID, targetID: nativeTargetID, app: 'dev.floegence.redeven.computer-fixture', foreground: true });
    const nativeTurns = [];
    for (const [index, prompt] of [
      'In the macOS Flower Native Fixture application, click Complete native step exactly twice and confirm that Clicks is 2. Take a fresh screenshot after the clicks so I can review the saved image after you finish. Let me watch the application as you work. Use only computer tools on the selected native application.',
      'Continue in the macOS Flower Native Fixture application. Double click the blue area. Enter Flower in the text field and press Enter. Click inside the Scroll area and scroll down. Wait for the app to settle, then take a fresh screenshot to verify all four indicators are complete. Use only computer tools on the native desktop.',
      'In the same macOS Flower Native Fixture application, click Complete native step exactly two more times. Take a fresh screenshot after each click and confirm Clicks is 4, with the other indicators still complete. Use only computer tools on the native desktop.',
    ].entries()) {
      const startedAt = Date.now();
      const expectedClicks = index === 2 ? 4 : 2;
      const composer = page.locator('.flower-surface textarea').first();
      await composer.fill(prompt); await composer.press('Enter');
      await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor({ state: 'visible' });
      console.log(`Native application turn ${index + 1} submitted through Flower Composer.`);
      await openComputerStage(page, { live: true });
      await waitForProgress(async () => {
        const state = JSON.parse(await readFile(resultFile, 'utf8'));
        return state.clicks === expectedClicks && (index === 0 || state.complete && state.scrollOffset > 0 && state.wheelEvents > 0);
      }, 'native fixture effects', 180_000, true);
      await waitForProgress(async () => await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').count() === 0, 'native turn completion');
      await page.locator('.flower-computer-stage').waitFor({ state: 'detached' });
      await openComputerStage(page);
      await waitForProgress(stageHasImage, 'native Stage image');
      const frame = await page.evaluate(() => {
        const img = document.querySelector('.flower-computer-stage-frame');
        const stage = document.querySelector('.flower-computer-stage');
        return { target: img.closest('.flower-computer-stage-frame-wrap')?.dataset.computerTarget, width: img.naturalWidth, height: img.naturalHeight, blob: img.src.startsWith('blob:'), visibleText: stage.querySelector('[data-floe-floating-window-content]').innerText.trim(), role: stage.closest('[role="dialog"]')?.getAttribute('role') };
      });
      assert(frame.blob && frame.visibleText === '' && frame.role === 'dialog');
      const state = JSON.parse(await readFile(resultFile, 'utf8'));
      assert.equal(state.clicks, expectedClicks, 'native action count changed after reaching the intermediate success state');
      if (index > 0) assert(state.complete && state.scrollOffset > 0 && state.wheelEvents > 0, 'native final state regressed before turn completion');
      assert.equal(frame.target, nativeTargetID, 'Stage is showing another target');
      assert.equal(frame.width, state.geometry.width);
      assert.equal(frame.height, state.geometry.height);
      const screenshot = path.join(output, `native-turn-${index + 1}.png`);
      await page.screenshot({ path: screenshot });
      nativeTurns.push({ startedAt, finishedAt: Date.now(), frame, state, screenshot });
      console.log(JSON.stringify({ nativeTurn: index + 1, frame, state }));
      // End the saved-image review explicitly before watching the next run.
      // A historical window is not evidence of a current live subscription.
      await page.locator('.flower-computer-stage [data-floe-floating-window-control=close]').click();
      await page.locator('.flower-computer-stage').waitFor({ state: 'detached' });
    }
    nativeEvidence = { targetID: nativeTargetID, turns: nativeTurns };
    nativeProcess.kill('SIGTERM');
    await nativeExit;
    nativeProcess = undefined;
    await rm(nativeDirectory, { recursive: true, force: true });
    nativeDirectory = undefined;
  }
  if (nativeOnly) {
    liveEvidence = await page.evaluate(() => window.__stopComputerLiveEvidence?.());
    verifyDecodedTargetFrames(liveEvidence, nativeTargetID, nativeEvidence.turns);
    const activities = collectComputerActivities(await request('GET', `/_redeven_proxy/api/ai/threads/${threadID}`));
    assert(activities.some(item => item.targetRefs?.some(ref => ref.resource_ref === nativeTargetID)), 'native window has no canonical tool evidence');
    assert(protocol.some(entry => entry.imageToolOutput), 'native provider received no tool-result image');
    assert.deepEqual(protocolErrors, []);
    assert.deepEqual(streamErrors, []);
    await writeFile(path.join(output, 'live-evidence.json'), JSON.stringify(liveEvidence, null, 2));
    await writeFile(path.join(output, 'evidence.json'), JSON.stringify({ scope: 'native-desktop-ui', nativeEvidence, model, protocol, activities }, null, 2));
    console.log('Focused native Desktop qualification passed; other product scenarios remain separate.');
    break qualification;
  }
  if (linuxRequested) {
    await configureComputerTask({ page, request, threadID, targetID: 'xvfb-main' });
    const composer = page.locator('.flower-surface textarea').first();
    await composer.fill('Show me the Linux virtual desktop. Take a screenshot and describe what is currently visible.');
    await composer.press('Enter');
    await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor();
    await waitForProgress(async () => await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-status') === 'success', 'Linux desktop preparation');
    const desktopEnvironment = await webtopRuntime.desktopEnvironment();
    nativeDirectory = await mkdtemp(path.join(output, 'linux-fixture-'));
    const resultFile = path.join(nativeDirectory, 'result.json');
    nativeProcess = spawn('/usr/bin/python3', [path.join(root, 'scripts/fixtures/linuxComputerUse.py'), resultFile], {
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', ...desktopEnvironment }, stdio: 'ignore',
    });
    nativeExit = once(nativeProcess, 'exit');
    await waitForProgress(() => readFile(resultFile).then(() => true, () => false), 'Linux fixture readiness', 15000);
    const turns = [];
    for (const [index, prompt] of [
      'In the Flower Linux Fixture application on the Linux virtual desktop, click Complete Linux step exactly twice and verify that Clicks is 2. Let me watch the application as you work.',
      'Continue in Flower Linux Fixture. Double click the blue area, enter Flower in the text field and press Enter, then scroll down over the yellow area. Take a fresh screenshot to verify all indicators. Use the computer tools on the Linux virtual desktop.',
    ].entries()) {
      const startedAt = Date.now();
      await composer.fill(prompt); await composer.press('Enter');
      await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor();
      console.log(`Linux GUI turn ${index + 1} submitted through Flower Composer.`);
      await openComputerStage(page);
      await waitForProgress(async () => {
        const state = JSON.parse(await readFile(resultFile, 'utf8'));
        return state.clicks === 2 && (index === 0 || (state.doubleClicked && state.entered && state.scrollEvents > 0));
      }, 'Linux GUI effects', 180000, true);
      await waitForProgress(async () => await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-status') === 'success', 'Linux GUI completion');
      await page.locator('.flower-computer-stage').waitFor({ state: 'detached' });
      await openComputerStage(page);
      await waitForProgress(stageHasImage, 'Linux GUI Stage image');
      const frame = await page.evaluate(() => {
        const img = document.querySelector('.flower-computer-stage-frame');
        const stage = img.closest('[role="dialog"]');
        const content = stage.querySelector('[data-floe-floating-window-content="true"]');
        return { target: img.closest('.flower-computer-stage-frame-wrap')?.dataset.computerTarget, width: img.naturalWidth, height: img.naturalHeight, blob: img.src.startsWith('blob:'), visibleText: content.innerText.trim() };
      });
      assert.equal(frame.target, 'xvfb-main');
      assert(frame.blob && frame.width === 1280 && frame.height === 800 && frame.visibleText === '');
      const state = JSON.parse(await readFile(resultFile, 'utf8'));
      assert.equal(state.clicks, 2);
      if (index > 0) assert(state.doubleClicked && state.entered && state.scrollEvents > 0);
      const screenshot = path.join(output, `linux-turn-${index + 1}.png`);
      await page.screenshot({ path: screenshot });
      turns.push({ startedAt, finishedAt: Date.now(), frame, state, screenshot });
      console.log(JSON.stringify({ linuxTurn: index + 1, frame, state }));
    }
    linuxEvidence = { turns };
    nativeProcess.kill('SIGTERM'); await nativeExit; nativeProcess = undefined;
    await rm(nativeDirectory, { recursive: true, force: true }); nativeDirectory = undefined;
  }
  console.log('Requested task effects verified; checking execution with the viewer closed.');
  viewerInteraction = {};
  await page.locator('[data-floe-floating-window-control="close"]').click();
  const minimizedComposer = page.locator('.flower-surface textarea').first();
  await minimizedComposer.fill('Take one screenshot of the current target using computer_capture_screenshot and briefly describe it. Do not use other tools.');
  await minimizedComposer.press('Enter');
  await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor();
  await waitForProgress(async () => await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-status') === 'success', 'screenshot while minimized');
  assert.equal(await page.locator('.flower-computer-stage').count(), 0, 'an action restored the minimized viewer');
  assert.equal(await page.locator('.flower-computer-stage-ball').count(), 0, 'terminal history must not retain a live launcher');
  await openComputerStage(page);
  await waitForProgress(stageHasImage, 'latest historical image');
  viewerInteraction.continuedWhileMinimized = true;
  await writeFile(path.join(output, 'viewer-interaction.json'), JSON.stringify(viewerInteraction, null, 2));
  console.log('Minimized execution passed; checking Stage reopen and settings.');
  liveEvidence = await page.evaluate(() => window.__stopComputerLiveEvidence());
  await writeFile(path.join(output, 'live-evidence.json'), JSON.stringify(liveEvidence, null, 2));
  await page.locator('[data-floe-floating-window-control="close"]').click();
  await page.locator('.flower-computer-stage').waitFor({ state: 'detached' });
  const observeComposer = page.locator('.flower-surface textarea').first();
  await observeComposer.fill('Take one screenshot of the current target and describe whether a window is visible. Use only computer tools.');
  await observeComposer.press('Enter');
  await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor({ state: 'visible' });
  await waitForProgress(async () => await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').count() === 0, 'observation with hidden Stage');
  assert.equal(await page.locator('.flower-computer-stage').count(), 0, 'a new action reopened the explicitly hidden Stage');
  await page.locator('.flower-activity-inline-button[aria-expanded="false"]').filter({ hasText: /^screenshot/u }).last().click();
  await page.locator('.flower-activity-computer-block .flower-activity-inline-button').last().click();
  await waitForProgress(stageHasImage, 'reopened Stage image');
  await page.locator('[data-floe-floating-window-control="close"]').click();
  await page.locator('.flower-computer-stage').waitFor({ state: 'detached' });
  const settingsDialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  const openComputerSettings = async () => {
    await page.locator('.flower-chat-header').getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Flower settings', exact: true }).click();
    await settingsDialog.getByRole('button', { name: 'Browser and desktop', exact: true }).click();
  };
  await openComputerSettings();
  const toggle = settingsDialog.getByRole('switch', { name: 'Enable computer use' });
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  await toggle.press('Space');
  await page.waitForFunction(() => {
    const toggle = document.querySelector('[data-flower-computer-use-settings] [role="switch"]');
    return toggle?.getAttribute('aria-checked') === 'false' && !toggle.disabled;
  });
  await settingsDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.flower-new-chat-button').click();
  const disabledRequestStart = protocol.length;
  const composer = page.locator('.flower-surface textarea').first();
  await composer.fill('Reply Ready without using tools.');
  await composer.press('Enter');
  await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor({ state: 'visible' });
  ownedThreads.add(await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-id'));
  await waitForProgress(async () => await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').count() === 0, 'turn completion');
  const disabledRequests = protocol.slice(disabledRequestStart);
  assert(disabledRequests.length > 0, 'disabled-settings turn never reached the provider');
  assert(disabledRequests.every((entry) => entry.tools.every((tool) => !/^(computer|browser)[_.]/u.test(tool))), 'disabled setting still registered computer/browser tools');
  assert.equal(await page.locator('.flower-computer-stage').count(), 0, 'new disabled turn displayed a stale Stage');
  await openComputerSettings();
  await toggle.waitFor();
  await toggle.press('Space');
  await page.waitForFunction(() => {
    const toggle = document.querySelector('[data-flower-computer-use-settings] [role="switch"]');
    return toggle?.getAttribute('aria-checked') === 'true' && !toggle.disabled;
  });
  await settingsDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await createComputerTask({ page, request, ownedThreads, origin: fixtureURL });
  const enabledRequestStart = protocol.length;
  await composer.fill(`Open ${fixtureURL} using browser_navigate, inspect it with computer_capture_screenshot, and report the button label. Do not click it or use terminal or HTTP fetch.`);
  await composer.press('Enter');
  await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').first().waitFor({ state: 'visible' });
  ownedThreads.add(await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-id'));
  await openComputerStage(page);
  await page.waitForFunction(() => document.querySelector('.flower-computer-stage-frame')?.naturalWidth === 1280, null, { timeout: 180_000 });
  await waitForProgress(async () => await page.locator('[data-flower-primary-action="stop"], .flower-composer-stop-inline').count() === 0, 'turn completion');
  assert(protocol.slice(enabledRequestStart).some((entry) => entry.imageToolOutput), 're-enabled setting did not restore visual tool execution');
  assert.equal(completed, 2, 'observation-only turn unexpectedly mutated the fixture');
  console.log('Settings disabled and re-enabled through Flower; starting a separate sign-in thread.');
  await createComputerTask({ page, request, ownedThreads, origin: fixtureURL });
  await composer.fill(`Open ${fixtureURL}/signin in the managed browser. Pause for me to sign in, then report the heading after I return control. Use only browser and computer tools.`);
  await composer.press('Enter');
  const takeControl = page.locator('[data-computer-control-action="take"]');
  await takeControl.waitFor({ timeout: 180_000 });
  assert.equal(await page.locator('.flower-composer-continue').count(), 0, 'takeover displayed an unrelated Continue action');
  const controlLayout = await page.locator('[data-computer-control-action]').evaluateAll((buttons) => buttons.map((button) => ({
    fits: button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight,
    cursor: getComputedStyle(button).cursor,
  })));
  assert.equal(controlLayout.length, 2);
  assert(controlLayout.every((button) => button.fits && button.cursor === 'pointer'), 'takeover labels overflowed their controls');
  const takeoverThread = await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-id');
  ownedThreads.add(takeoverThread);
  assert.equal(await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-status'), 'waiting_user');
  console.log('Canonical computer takeover is visible; entering private fixture input through Stage.');
  await takeControl.click();
  await waitForProgress(stageHasImage, 'user takeover image');
  // A waiting private task owns a live viewer; completed tasks expose history only.
  viewerInteraction = { ...viewerInteraction, ...await qualifyComputerViewer({ page, output }) };
  await writeFile(path.join(output, 'viewer-interaction.json'), JSON.stringify(viewerInteraction, null, 2));
  const userImage = page.locator('.flower-computer-stage-frame');
  await userImage.focus();
  // Desktop IPC acknowledges input separately from viewing. Observe a new
  // continuously sampled frame between keys without replaying any input.
  const userKey = async (key) => {
    const before = await userImage.getAttribute('src');
    await userImage.press(key);
    await waitForProgress(async () => await userImage.getAttribute('src') !== before, 'user key frame', 15000);
  };
  await userKey('u');
  await userKey('Tab');
  // Exercise ordinary fast typing rather than waiting for each screenshot.
  // The fixture validates all characters and ordering before accepting Enter.
  await userImage.pressSequentially(privateASCIIInput);
  await waitForProgress(async () => await page.locator('[data-computer-control-action="return"]').isEnabled(), 'private typing drained', 15000);
  const ime = await page.context().newCDPSession(page);
  try {
    await ime.send('Input.imeSetComposition', { text: privateIMEInput, selectionStart: privateIMEInput.length, selectionEnd: privateIMEInput.length });
    await ime.send('Input.insertText', { text: privateIMEInput });
  } finally { await ime.detach(); }
  await waitForProgress(async () => await page.locator('[data-computer-control-action="return"]').isEnabled(), 'private IME drained', 15000);
  await userKey('Enter');
  await waitForProgress(() => loginCompleted, 'sign-in fixture completion', 15000);
  const userPixels = await page.evaluate(() => {
    const image = document.querySelector('.flower-computer-stage-frame');
    return { width: image.naturalWidth, height: image.naturalHeight, role: image.closest('[role="dialog"]').getAttribute('role'), visibleText: image.closest('[data-floe-floating-window-content]').innerText.trim() };
  });
  assert.equal(userPixels.visibleText, '');
  const pending = await request('GET', `/_redeven_proxy/api/ai/threads/${takeoverThread}`);
  for (const value of [privateASCIIInput, privateIMEInput]) assert.equal(JSON.stringify(pending).includes(value), false, 'private user input entered thread history');
  await page.locator('[data-computer-control-action="return"]').click();
  await waitForProgress(async () => await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-status') === 'success', 'model continuation after handback');
  takeoverEvidence = { threadID: takeoverThread, fixtureComplete: loginCompleted, inputVerified: loginInputVerified, nativeIME: true, userPixels, privateInputExcluded: true, continued: true };
  await qualifyComputerStop({ page, request, fixtureURL, fixture: lifecycleFixture, ownedThreads, waitForProgress, results: lifecycleEvidence });
  if (webtopRuntime) await qualifyComputerRecovery({ page, request, fixtureURL, fixture: lifecycleFixture, ownedThreads, waitForProgress, restart: webtopRuntime.restart, output, results: recoveryEvidence });
  assert(threadID, 'Composer did not expose the actual selected thread');
  const detail = await request('GET', `/_redeven_proxy/api/ai/threads/${threadID}`);
  const activities = collectComputerActivities(detail);

  const expectedTools = ['browser_navigate', 'browser_go_back', 'browser_reload', 'computer_capture_screenshot', 'computer_click', 'computer_double_click', 'computer_type_text', 'computer_press_key', 'computer_scroll', 'computer_wait'];
  for (const tool of expectedTools) assert(activities.some((item) => item.tool === tool), `actual thread did not execute ${tool}`);
  assert(activities.some((item) => item.targetRefs?.some((ref) => ref.resource_ref?.startsWith('computer://'))), 'public thread lost media provenance');
  if (nativeRequested) {
    const nativeTools = activities.filter((item) => item.targetRefs?.some((ref) => ref.resource_ref === nativeTargetID || ref.resource_ref?.startsWith(`computer://${nativeTargetID}/`))).map((item) => item.tool);
    assert(nativeTools.length > 0, 'native window has no canonical tool evidence');
  }
  assert(protocol.some((entry) => entry.imageToolOutput), 'the actual provider never received a tool-result image');
  assert.equal(protocolErrors.length, 0, 'provider protocol assertions failed');
  assert.deepEqual(streamErrors, [], 'passive workspace stream observation failed');
  for (const target of ['browser-main', ...(nativeRequested ? [nativeTargetID] : []), ...(linuxRequested ? ['xvfb-main'] : [])]) {
    const turns = target === 'browser-main' ? evidence : target === 'xvfb-main' ? linuxEvidence.turns : nativeEvidence.turns;
    verifyDecodedTargetFrames(liveEvidence, target, turns);
  }
  await writeFile(path.join(output, 'evidence.json'), JSON.stringify({ scope: webtopURL ? (linuxRequested ? 'linux-webtop-browser-and-x11-ui' : 'linux-webtop-browser-ui') : nativeRequested ? 'managed-browser-and-native-desktop-ui' : 'managed-browser-desktop-ui', nativeEvidence, linuxEvidence, takeoverEvidence, viewerInteraction, lifecycleEvidence, recoveryEvidence, model, fixtureURL, evidence, protocol, threadID, settingsThreadIDs: [...ownedThreads].filter((id) => id !== threadID), activities, stageReopened: true, stageCloseHonoredAcrossTurn: true, settingsToggle: 'on-off-on', disabledToolsAbsent: true, reenabledVisualExecution: true }, null, 2));
  console.log(`${webtopURL ? 'Linux Webtop' : 'Desktop'} requested UI qualification passed; login takeover passed; other target and safety scenarios require separate qualification.`);
  }
} catch (error) {
  liveEvidence ??= await page.evaluate(() => window.__stopComputerLiveEvidence?.()).catch(() => undefined);
  if (liveEvidence) await writeFile(path.join(output, 'live-evidence.json'), JSON.stringify(liveEvidence, null, 2));
  await page.screenshot({ path: path.join(output, 'failure.png'), mask: [page.locator('.flower-computer-stage')] }).catch(() => undefined);
  const nativeState = nativeDirectory ? await readFile(path.join(nativeDirectory, 'result.json'), 'utf8').then(JSON.parse, () => null) : null;
  const failedThreadID = await page.locator('.flower-surface').getAttribute('data-flower-selected-thread-id').catch(() => null);
  const current = failedThreadID ? await request('GET', `/_redeven_proxy/api/ai/threads/${failedThreadID}`).catch(() => null) : null;
  await writeFile(path.join(output, 'failure.json'), JSON.stringify({ threadID: failedThreadID, completed, controls, controlInputEvents, evidence, nativeEvidence, linuxEvidence, nativeState, takeoverEvidence, viewerInteraction, lifecycleEvidence, recoveryEvidence, protocol, protocolErrors, current, failure: String(error).split('\n')[0] }, null, 2));
  throw error;
} finally {
  if (nativeProcess) { nativeProcess.kill('SIGKILL'); await nativeExit; }
  if (nativeDirectory) await rm(nativeDirectory, { recursive: true, force: true });
  for (const id of ownedThreads) if (id) await request('POST', `/_redeven_proxy/api/ai/threads/${id}/cancel`).catch(() => undefined);
  await request('PUT', '/_redeven_proxy/api/ai/provider_bundle', {
    model_profile: { current_model_id: `${provider.id}/${model}`, providers: [provider] },
    provider_api_key_patches: [], web_search_provider_key_patches: [],
  }).catch(() => undefined);
  server.closeAllConnections(); server.close();
  proxy.closeAllConnections(); proxy.close();
  await browser.close();
  await webtopRuntime?.close();
}
