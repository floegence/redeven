import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readlink, symlink, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';
import { build } from 'esbuild';
import { _electron, chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { PNG } from '../../internal/envapp/ui_src/node_modules/pngjs/lib/png.js';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';
import { installReDevPluginRuntimeFixture } from '../../internal/envapp/ui_src/scripts/redevpluginRuntimeFixture.mjs';

const args = process.argv.slice(2);
const argument = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const bundleArgument = argument('--desktop-bundle');
const binary = argument('--binary') ?? (bundleArgument ? path.join(bundleArgument, 'redeven') : undefined);
const output = argument('--output');
const qualifyDrafts = args.includes('--compose-drafts');
const qualifyCitations = args.includes('--source-citations');
const browserCitations = qualifyCitations && !bundleArgument;
if (!binary || !output) throw new Error('Required: --binary <built runtime> or --desktop-bundle <built Desktop bundle>, and --output <evidence directory>');
const root = path.resolve(import.meta.dirname, '../..');
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 240000 });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
await session.run(async () => {
  await mkdir(output, { recursive: true });
  const providerRequests = [];
  const expected = new Map();
  const expectedFiles = new Map();
  const fixtureBodies = new Map();
  let providerError;
  let proofPath;
  let expectedModelImage;
  let expectedDraft;
  let providerSequence = 0;
  const toolCalls = new Set();
  const strings = value => typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
  const provider = http.createServer(async (request, response) => {
    try {
      if (request.url === '/v1/models') { response.end(JSON.stringify({ data: [{ id: 'gpt-5-mini' }] })); return; }
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const input = JSON.parse(Buffer.concat(chunks)); const sequence = ++providerSequence;
      response.setHeader('Content-Type', 'text/event-stream');
      const event = value => response.write(`data: ${JSON.stringify(value)}\n\n`);
      event({ type: 'response.created', response: { id: `ask-${sequence}`, created_at: Math.floor(Date.now() / 1000), model: 'gpt-5-mini' } });
      const complete = items => { event({ type: 'response.completed', response: { id: `ask-${sequence}`, model: 'gpt-5-mini', status: 'completed', output: items, usage: { input_tokens: 200, output_tokens: 40 } } }); response.end('data: [DONE]\n\n'); };
      const reply = text => {
        const item = { type: 'message', id: `message-${sequence}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
        event({ type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress', content: [] } });
        event({ type: 'response.output_text.delta', output_index: 0, content_index: 0, item_id: item.id, delta: text });
        event({ type: 'response.output_item.done', output_index: 0, item }); complete([item]);
      };
      if (!input.tools?.length) { reply('Ask Flower acceptance'); return; }
      if (qualifyCitations) {
        assert.ok(strings(input.input).some(text => text.includes('QUALIFY_SOURCE_CITATION')));
        reply(`[Editor source](<${proofPath}:2232>) · [Earlier line](<${proofPath}#L42>)`);
        return;
      }
      const texts = strings(input.input);
      if (qualifyDrafts) {
        assert.ok(expectedDraft && texts.some(text => text.includes(expectedDraft.prompt)), 'Exact multiline draft reaches the provider');
        const images = texts.filter(text => text.startsWith('data:image/'));
        assert.deepEqual(images.map(text => hash(Buffer.from(text.split(',')[1], 'base64'))), expectedDraft.images);
        providerRequests.push({ prompt: expectedDraft.prompt, images: expectedDraft.images });
        reply(expectedDraft.answer); return;
      }
      const marker = [...expected.keys()].reverse().find(key => texts.some(text => text.includes(key)));
      assert.ok(marker, 'The actual user prompt reaches the provider');
      const facts = expected.get(marker);
      assert.ok(texts.some(text => text.includes(facts) || text.includes(JSON.stringify(facts).slice(1, -1))), 'Exact preview facts reach the provider');
      const sourceFile = expectedFiles.get(marker);
      if (sourceFile) assert.ok(texts.some(text => text.includes(sourceFile) || text.includes(JSON.stringify(sourceFile).slice(1, -1))), 'The selected file identity accompanies its text');
      assert.equal(input.model, 'gpt-5-mini');
      const images = value => value && typeof value === 'object' ? value.type === 'input_image' ? [value] : Object.values(value).flatMap(images) : [];
      const imageParts = images(input.input);
      if (marker === 'QUALIFY_ASK_IMAGE') {
        assert.ok(imageParts.some(part => typeof part.image_url === 'string' && part.image_url.startsWith(`data:${expectedModelImage.mimeType};base64,`)
          && hash(Buffer.from(part.image_url.split(',')[1], 'base64')) === expectedModelImage.sha256), 'The exact prepared representation of the captured screenshot reaches the provider');
      } else {
        assert.equal(imageParts.length, 0, 'A new navigation task does not inherit the previous screenshot');
      }
      const results = (input.input ?? []).filter(item => item.type === 'function_call_output' && toolCalls.has(item.call_id));
      providerRequests.push({ marker, model: input.model, referencesExact: true, imageParts: imageParts.length, toolResults: results.length, readPath: sourceFile ?? proofPath });
      if (!results.length) {
        assert.ok(input.tools.some(tool => tool.name === 'file_read'));
        const id = `read-${sequence}`; toolCalls.add(id);
        const item = { type: 'function_call', id, call_id: id, name: 'file_read', arguments: JSON.stringify({ path: sourceFile ?? proofPath }) };
        event({ type: 'response.output_item.added', output_index: 0, item }); event({ type: 'response.output_item.done', output_index: 0, item }); complete([item]); return;
      }
      assert.ok(results.some(item => strings(JSON.parse(item.output)).includes(fixtureBodies.get(sourceFile ?? proofPath))), 'A real file read returns the exact referenced fixture');
      reply(`ASK_FLOWER_COMPLETE_${marker}: context verified and fixture read successfully.`);
    } catch (error) { providerError = error.stack ?? String(error); if (!response.headersSent) response.writeHead(500); response.end(); }
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  await session.port(provider.address().port);
  await session.defer('Ask Flower qualification provider', async () => { provider.closeAllConnections(); await new Promise(resolve => provider.close(resolve)); });
  if (!browserCitations) execFileSync(path.join(root, 'scripts/check_desktop_electron_test_runtime.sh'), [path.join(root, 'desktop')], { stdio: 'inherit' });
  const state = await session.directory(await mkdtemp(path.join(process.env.FLOEGENCE_TEST_RUN_DIR || os.homedir(), '.redeven-ask-preview-')));
  await session.target(path.resolve(binary), state);
  if (!bundleArgument) {
    await installReDevPluginRuntimeFixture(state);
    await copyFile(binary, path.join(state, 'redeven'));
  }
  const directory = path.join(state, 'files');
  await mkdir(directory);
  proofPath = path.join(directory, 'preview-evidence.txt');
  await writeFile(proofPath, 'Ask Flower preview acceptance\nThe reference and screenshot must remain readable.\n');
  if (qualifyCitations) {
    const configDir = path.join(state, 'state', 'local-environment');
    await mkdir(configDir, { recursive: true });
    await writeFile(path.join(configDir, 'config.json'), JSON.stringify({
      runtime_config_version: 1, agent_home_dir: directory, shell: '/bin/sh',
      filesystem_scope: { schema_version: 1, default_root_id: 'fixture', roots: [{ id: 'fixture', label: 'Citation fixture', path: directory, kind: 'custom', permissions: { read: true, write: false } }] },
      permission_policy: { schema_version: 1, local_max: { read: true, write: true, execute: true } },
    }), { mode: 0o600 });
    proofPath = path.join(directory, 'AutomationWorkspace.tsx');
    await writeFile(proofPath, Array.from({ length: 2300 }, (_, index) => `export const citationLine${index + 1} = ${index + 1};`).join('\n'));
  }
  const selectedCode = '  const selected = "quoted context";\n\treturn selected;';
  const codePath = path.join(directory, 'selection.ts');
  const markdownPath = path.join(directory, 'reading.md');
  const modulePath = path.join(directory, 'go.mod');
  const moduleBody = 'module example.test/preview\n\ngo 1.26\n\nrequire (\n' + Array.from({ length: 70 }, (_, index) => `\texample.test/dependency-${String(index + 1).padStart(2, '0')} v1.2.${index}\n`).join('') + ')\n';
  await writeFile(modulePath, moduleBody);
  await writeFile(codePath, 'const unrelated = "outside selection";\n' + selectedCode + '\nconst tail = true;\n');
  await writeFile(markdownPath, '# Preview reading\n\nOnly this selected paragraph.\n\nDo not include the other paragraph.\n');
  for (const file of [proofPath, codePath, markdownPath, modulePath]) fixtureBodies.set(file, await readFile(file, 'utf8'));
  let logs = '', startup, app, page, api;
  const bundle = bundleArgument;
  if (bundle) {
    const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
    assert.equal(path.resolve(binary), path.resolve(bundle, 'redeven'), 'Full Desktop must use the qualified bundle runtime');
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    assert.ok(commit.startsWith(manifest.commit), 'Acceptance bundle must match the source commit');
    app = await session.launchElectron(_electron, {
      executablePath: electron, cwd: state,
      args: [path.join(root, 'desktop'), '--user-data-dir=' + path.join(state, 'profile')],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, REDEVEN_STATE_ROOT: path.join(state, 'state'),
        REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(state, 'profile'), REDEVEN_DESKTOP_CACHE_ROOT: path.join(state, 'cache'), REDEVEN_DESKTOP_TEMP_ROOT: path.join(state, 'temp'),
        REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1', REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0', REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0',
        REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT: bundle, REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version, REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit },
    });
    const welcome = await app.firstWindow();
    await welcome.waitForFunction(() => Boolean(window.redevenDesktopLanguage));
    await welcome.evaluate(() => window.redevenDesktopLanguage.setPreference('en-US'));
    await welcome.waitForFunction(async () => (await window.redevenDesktopSettings.requestRuntimeFlower({ method: 'GET', path: '/_redeven_proxy/api/ai/readiness' })).ok, undefined, { timeout: 60000 });
    api = async (route, method = 'GET', body) => {
      const result = await welcome.evaluate(request => window.redevenDesktopSettings.requestRuntimeFlower(request), { path: route, method, body });
      assert.equal(result.ok, true, JSON.stringify(result)); return result.data;
    };
    await welcome.getByRole('button', { name: /^(Open|Show) window$/ }).first().click({ timeout: 60000 });
    for (let attempt = 0; attempt < 600; attempt++) {
      page = app.context().pages().find(candidate => candidate.url().includes('/_redeven_proxy/env/'));
      if (page) break;
      await delay(50);
    }
    assert.ok(page, 'Desktop opens its Env App');
    await app.evaluate(({ BrowserWindow }, url) => {
      const win = BrowserWindow.getAllWindows().find(win => win.webContents.getURL() === url);
      win.setContentSize(1440, 960);
      const capturePage = win.webContents.capturePage.bind(win.webContents);
      global.captures = 0;
      // Observe real native capture bytes without replacing product authorization or IPC.
      win.webContents.capturePage = async (...args) => {
        const image = await capturePage(...args);
        global.captures++;
        global.captureBytes = Array.from(image.toPNG());
        return image;
      };
    }, page.url());
  } else {
    const startupFile = path.join(state, 'startup.json');
    const runtimeState = path.join(state, 'state');
    const alias = process.env.FLOEGENCE_TEST_PROJECT_ROOT && Buffer.byteLength(path.join(runtimeState, 'local-environment/runtime/control.sock')) > 100
      ? path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, `.${randomUUID().slice(0, 6)}`) : undefined;
    if (alias) {
      assert.ok(Buffer.byteLength(path.join(alias, 'local-environment/runtime/control.sock')) <= 100, 'Fixture state alias exceeds the Unix socket limit');
      await mkdir(runtimeState, { recursive: true });
      await symlink(runtimeState, alias);
      await session.defer('Short runtime state alias', async () => {
        assert.equal(await readlink(alias), runtimeState);
        await unlink(alias);
      });
    }
    const runtime = await session.spawn(path.join(state, 'redeven'), ['run', '--mode', 'desktop', '--state-root', alias || runtimeState,
      ...(browserCitations ? ['--password-stdin'] : []),
      '--local-ui-bind', '127.0.0.1:0', '--local-ui-protocol', 'http', '--presentation', 'machine', '--startup-report-file', startupFile],
    { cwd: state, env: { ...process.env, GOWORK: 'off' }, stdio: [browserCitations ? 'pipe' : 'ignore', 'pipe', 'pipe'] }, { kind: 'service' });
    const password = browserCitations ? randomUUID() : '';
    if (browserCitations) runtime.stdin.end(password + '\n');
    runtime.stdout.on('data', chunk => { logs += chunk; }); runtime.stderr.on('data', chunk => { logs += chunk; });
    for (let attempt = 0; attempt < 600; attempt++) {
      try { const value = JSON.parse(await readFile(startupFile, 'utf8')); if (value.status === 'ready') { startup = value; break; } }
      catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      if (runtime.exitCode !== null) throw new Error(logs);
      await delay(50);
    }
    assert.ok(startup, logs);
    api = async (route, method = 'GET', body) => {
      const response = await fetch(new URL(route, startup.local_ui_url), { method, headers: { 'Content-Type': 'application/json', Origin: new URL(startup.local_ui_url).origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const result = await response.json(); assert.ok(response.ok && result.ok !== false, JSON.stringify(result)); return result.data ?? result;
    };
    if (browserCitations) {
      const browser = await session.launchBrowser(chromium, { headless: true });
      page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'en-US' });
      api = async (route, method = 'GET', body) => {
        const response = await page.request.fetch(new URL(route, startup.local_ui_url).href, { method, headers: { Origin: new URL(startup.local_ui_url).origin }, data: body });
        const result = await response.json();
        assert.ok(response.ok() && result.ok !== false, `${method} ${route}: ${response.status()} ${result.error || ''}`);
        return result.data ?? result;
      };
      await api('/api/local/access/unlock', 'POST', { password });
    } else {
      await build({ stdin: { contents: "import { bootstrapDesktopShellBridge } from './desktop/src/preload/desktopShell'; bootstrapDesktopShellBridge();", resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: path.join(state, 'preload.cjs') });
      await build({ entryPoints: [path.join(root, 'desktop/src/main/manualScreenshot.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(state, 'capture.cjs') });
      await writeFile(path.join(state, 'main.cjs'), `const { app, BrowserWindow, ipcMain } = require('electron');
const { captureAuthorizedPage } = require('./capture.cjs');
app.commandLine.appendSwitch('lang', 'en-US');
app.whenReady().then(() => { const win = new BrowserWindow({ width: 1440, height: 960, useContentSize: true,
webPreferences: { preload: ${JSON.stringify(path.join(state, 'preload.cjs'))}, contextIsolation: true, sandbox: true } });
global.captures = 0; ipcMain.handle('redeven-desktop:manual-screenshot', async (event, input) => {
 if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Wrong capture source');
 global.captures++; const image = await captureAuthorizedPage(event.sender, { ...input, valid: () => event.sender === win.webContents });
 require('fs').writeFileSync(${JSON.stringify(path.join(output, 'captured.png'))}, image.png); return image; });
win.loadURL('about:blank'); }); app.on('window-all-closed', () => app.quit());`);
      app = await session.launchElectron(_electron, { executablePath: electron, args: [path.join(state, 'main.cjs'), `--user-data-dir=${state}/profile`], cwd: state, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } });
      page = await app.firstWindow();
    }
  }
  // Runtime HTTP readiness precedes the asynchronously prepared Flower host.
  // Observe readiness before configuring the isolated provider; never replay writes.
  let readiness;
  for (let attempt = 0; attempt < 600; attempt++) {
    readiness = await api('/_redeven_proxy/api/ai/readiness');
    if (readiness.state === 'ready') break;
    assert.ok(!['blocked', 'unavailable', 'stopped'].includes(readiness.state), JSON.stringify(readiness));
    await delay(50);
  }
  assert.equal(readiness.state, 'ready', JSON.stringify(readiness));
  await api('/_redeven_proxy/api/ai/provider_bundle', 'PUT', { model_profile: { current_model_id: 'fixture/gpt-5-mini', providers: [{ id: 'fixture', name: 'Ask Flower qualification', type: 'openai', base_url: `http://127.0.0.1:${provider.address().port}/v1`, models: [{ model_name: 'gpt-5-mini', input_modalities: ['text', 'image'], context_window: 128000, max_output_tokens: 8192 }] }] }, provider_api_key_patches: [{ provider_id: 'fixture', api_key: 'qualification-only' }], web_search_provider_key_patches: [] });
  await api('/_redeven_proxy/api/ai/default_permission', 'PUT', { permission_type: 'readonly' });
  page.setDefaultTimeout(15000);
  const report = { passed: false, carriers: bundle ? 'Full Desktop with published Floe and isolated bundled runtime' : `${browserCitations ? 'Chromium' : 'Electron'} with built Env App and real local runtime`,
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    tree: execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: root, encoding: 'utf8' }).trim(),
    workingTreeClean: execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim() === '',
    binarySHA256: hash(await readFile(binary)),
    floe: JSON.parse(await readFile(path.join(root, 'internal/envapp/ui_src/node_modules/@floegence/floe-webapp-core/package.json'), 'utf8')).version,
    previews: [], targets: [], sends: [], providerRequests };
  try {
    await page.addInitScript(() => localStorage.setItem('redeven_ui_language_preference', 'en-US'));
    if ((qualifyDrafts || qualifyCitations) && !bundle) await page.addInitScript(() => {
      localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      localStorage.setItem('redeven-envapp:env_local-activity-navigation', JSON.stringify({
        version: 1, target: { kind: 'builtin', page: 'ai' }, recentBuiltins: ['ai'],
      }));
    });
    let citationThread;
    if (qualifyCitations) {
      const threads = '/_redeven_proxy/api/ai/threads';
      const result = await api(threads, 'POST', { client_request_id: 'create-citation', title: 'Source citation', model_id: 'fixture/gpt-5-mini', permission_type: 'readonly', working_dir: directory });
      citationThread = result.thread.thread_id;
      const { storage_generation } = await api('/_redeven_proxy/api/ai/storage-generation');
      await api(`${threads}/${citationThread}/turns`, 'POST', { client_request_id: 'send-citation', storage_generation, input: { text: 'QUALIFY_SOURCE_CITATION' } });
    }
    if (!bundle) await page.goto(startup.local_ui_url);
    await page.getByRole('tab', { name: 'Activity', exact: true }).click();
    if (qualifyCitations) {
      const product = page.locator('[data-activity-flower-full-page-host] #redeven-activity-flower-product');
      if (bundle && !await product.isVisible()) await page.getByRole('button', { name: 'Flower', exact: true }).filter({ visible: true }).last().click();
      await product.locator(`[data-thread-id="${citationThread}"] button`).first().click();
      const viewer = page.locator('.file-preview-floating-window .monaco-editor');
      await product.getByRole('link', { name: 'Editor source', exact: true }).click();
      await viewer.locator('.view-line').filter({ hasText: 'citationLine2232 =' }).waitFor();
      await page.screenshot({ path: path.join(output, 'citation-2232.png') });
      await product.getByRole('link', { name: 'Earlier line', exact: true }).evaluate(link => link.click());
      await viewer.locator('.view-line').filter({ hasText: 'citationLine42 =' }).waitFor();
      assert.equal(await viewer.count(), 1);
      Object.assign(report, { passed: true, lines: [2232, 42], reused: true });
      return;
    }
    if (qualifyDrafts) {
      if (bundle) await page.getByRole('button', { name: 'Flower', exact: true }).click();
      const product = page.locator('[data-activity-flower-full-page-host] #redeven-activity-flower-product');
      const editor = product.locator('.flower-composer textarea');
      const fresh = () => product.locator('.flower-new-chat-button').click();
      const select = async id => {
        await product.locator(`[data-thread-id="${id}"] button`).first().click();
        await product.locator(`[data-flower-selected-thread-id="${id}"]`).waitFor();
      };
      const send = async (prompt, images) => {
        const answer = 'Verified draft ' + providerRequests.length;
        expectedDraft = { prompt, images, answer };
        assert.equal(await editor.inputValue(), prompt);
        await product.locator('.flower-composer-submit').click();
        await product.getByText(answer, { exact: true }).waitFor({ timeout: 30000 });
        return product.locator('[data-flower-selected-thread-id]').getAttribute('data-flower-selected-thread-id');
      };
      const threads = [];
      await fresh();
      assert.equal(await product.getByRole('button', { name: 'New chat', exact: true }).count(), 1);
      assert.equal(await product.locator('.flower-sidebar-actions [aria-haspopup="menu"]').count(), 0);
      await product.locator('.flower-working-directory-select').click();
      const picker = page.getByRole('dialog');
      const home = picker.getByRole('tab', { name: 'Home', exact: true });
      if (await home.count()) await home.click();
      await picker.getByRole('textbox', { name: 'Directory path' }).fill(directory);
      await picker.getByRole('button', { name: 'Select', exact: true }).click();
      for (let i = 0; i < 2; i++) {
        await fresh(); const seed = `Existing conversation ${i}`;
        await editor.fill(seed); threads.push(await send(seed, []));
      }
      const drafts = [];
      for (let i = 0; i < 4; i++) {
        if (i < 2) await select(threads[i]);
        else if (i === 2) {
          await fresh();
          await product.getByRole('button', { name: 'Clear working directory' }).click();
        } else {
          await product.getByRole('radio', { name: 'Directory', exact: true }).click();
          await product.locator(`[data-flower-directory-header="${directory}"] .flower-directory-new`).click();
        }
        const prompt = `Draft image ${i}\nSecond line ${i}`;
        const png = new PNG({ width: 24, height: 24 });
        for (let pixel = 0; pixel < png.data.length; pixel += 4) png.data.set([i * 70, 180, 40, 255], pixel);
        const buffer = PNG.sync.write(png);
        const file = path.join(directory, `original-${i}.png`); await writeFile(file, buffer);
        const model = JSON.parse(execFileSync('go', ['run', './scripts/fixtures/ask_flower_model_image', file], { cwd: root, env: { ...process.env, GOWORK: 'off' }, encoding: 'utf8' }));
        await editor.fill(prompt);
        const chooser = page.waitForEvent('filechooser');
        await product.locator('.flower-composer-attachment-button').click();
        await (await chooser).setFiles({ name: 'same.png', mimeType: 'image/png', buffer });
        await product.locator('[data-attachment-status="staged_ready"]').waitFor();
        assert.equal(await product.getByRole('button', { name: 'Unsent drafts', exact: true }).count(), 0);
        drafts.push({ prompt, model });
      }
      assert.equal(providerRequests.length, 2, 'All four images stage before sending any draft');
      for (const i of [0, 3, 1, 2]) {
        const { prompt, model } = drafts[i];
        if (i < 2) await select(threads[i]); else await fresh();
        await product.locator('[data-attachment-status="staged_ready"]').waitFor();
        const id = await send(prompt, [model.sha256]);
        if (i < 2) assert.equal(id, threads[i]);
        assert.ok(id);
        const detail = await api(`/_redeven_proxy/api/ai/threads/${id}`);
        assert.ok(strings(detail.current.items).includes(prompt));
        const body = product.locator('[data-flower-message-role="user"]').filter({ hasText: prompt.split('\n')[0] });
        assert.ok((await body.innerText()).includes(prompt));
        await body.locator('.flower-message-images img').waitFor();
        report.sends.push({ id, prompt, modelImage: model.sha256 });
      }
      assert.equal(new Set(report.sends.map(send => send.id)).size, 4);
      await page.screenshot({ path: path.join(output, 'admitted-draft.png') });
      report.passed = true; return;
    }
    assert.equal(await page.getByRole('button', { name: 'Ask Flower', exact: true }).count(), 0, 'No extra Ask Flower header icon');
    report.extraHeaderAction = false;
    await page.getByRole('button', { name: 'File Browser', exact: true }).filter({ visible: true }).last().click();
    await page.getByTitle('Go to path', { exact: true }).filter({ visible: true }).last().click();
    await page.getByRole('textbox', { name: 'Go to path', exact: true }).fill(directory);
    await page.getByRole('textbox', { name: 'Go to path', exact: true }).press('Enter');
    await page.getByText('preview-evidence.txt', { exact: true }).filter({ visible: true }).last().waitFor();

    let card = page.locator('[data-floe-prompt-card]');
    let preview = page.locator('.flower-context-preview-window');
    let text = preview.locator('[data-flower-context-preview-text]');
    const fileWindow = page.locator('.file-preview-floating-window').filter({ has: page.locator('.redeven-file-preview') });
    const openFile = async name => {
      await page.getByText(name, { exact: true }).filter({ visible: true }).last().dblclick();
      await fileWindow.waitFor();
    };
    const askAt = async (target, position) => {
      await target.click({ button: 'right', ...(position ? { position } : {}) });
      const action = page.getByRole('menuitem', { name: 'Ask Flower', exact: true });
      const actionBox = await action.boundingBox();
      await page.mouse.move(actionBox.x + actionBox.width / 2, actionBox.y + actionBox.height / 2, { steps: 16 });
      // Preserve a real press/release interval: instant automation clicks hide menu blur.
      await action.click({ delay: 80 });
      await card.waitFor();
      assert.equal(await card.count(), 1, 'One menu action owns one prompt');
      await card.locator('textarea').evaluate(async element => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const rect = element.getBoundingClientRect();
        if (element !== document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) throw new Error('Ask Flower is covered by its source window');
        if (document.activeElement !== element) throw new Error('Ask Flower does not own typing focus');
      });
    };
    const closeCard = async () => { await card.locator('.floe-prompt-card-close').click(); await card.waitFor({ state: 'hidden' }); };
    const inspectSelection = async (selection, file) => {
      const chips = card.locator('.flower-composer-context-source');
      assert.equal(await chips.count(), 2, 'Only the file and explicit selection are attached');
      await chips.nth(1).click(); await text.waitFor();
      assert.equal(await text.textContent(), selection, 'Preview preserves the exact selected text');
      await preview.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
      await page.waitForFunction(() => document.querySelector('.flower-context-preview-window')?.getAttribute('data-floating-presence') === 'open');
      await page.screenshot({ path: path.join(output, `selection-${path.basename(file)}.png`) });
      await preview.locator('[data-floe-floating-window-control="close"]').click(); await preview.waitFor({ state: 'hidden' });
      report.previews.push({ type: 'file-selection', file, selection, exact: true });
    };
    const sendAndVerify = async (marker, facts, sourceFile) => {
      if (sourceFile) expectedFiles.set(marker, sourceFile);
      expected.set(marker, facts);
      const previous = new Set((await api('/_redeven_proxy/api/ai/threads?limit=100')).threads.map(thread => thread.thread_id));
      await card.locator('textarea').fill(`${marker}: inspect the attached context and read ${sourceFile ?? proofPath}.`);
      await card.locator('.floe-prompt-card-submit').click();
      // The real renderer sends over the authenticated session, not page fetch.
      let threadID;
      for (let attempt = 0; attempt < 600; attempt++) {
        assert.ok(!providerError, providerError);
        const created = (await api('/_redeven_proxy/api/ai/threads?limit=100')).threads.filter(thread => !previous.has(thread.thread_id));
        assert.ok(created.length <= 1, 'One click creates exactly one task');
        if (created.length) { threadID = created[0].thread_id; break; }
        await delay(50);
      }
      assert.ok(threadID, await card.innerText());
      let detail;
      for (let attempt = 0; attempt < 600; attempt++) {
        assert.ok(!providerError, providerError);
        detail = await api(`/_redeven_proxy/api/ai/threads/${threadID}`);
        assert.notEqual(detail.current.last_outcome, 'failed', JSON.stringify(detail.current));
        if (detail.current.activity === 'idle' && detail.current.last_outcome === 'completed') break;
        await delay(50);
      }
      assert.equal(detail.current.last_outcome, 'completed');
      await card.waitFor({ state: 'hidden' });
      const answer = page.getByText(`ASK_FLOWER_COMPLETE_${marker}: context verified and fixture read successfully.`, { exact: true }).filter({ visible: true });
      await answer.waitFor();
      await page.waitForFunction(marker => {
        const element = [...document.querySelectorAll('[data-flower-message-role="assistant"]')].find(node => node.textContent?.includes(`ASK_FLOWER_COMPLETE_${marker}:`));
        if (!element) return false;
        const rect = element.getBoundingClientRect();
        const target = document.elementFromPoint(Math.min(innerWidth - 1, rect.x + rect.width / 2), Math.min(innerHeight - 1, rect.y + rect.height / 2));
        return target && element.contains(target);
      }, marker);
      const references = (detail.current.items ?? []).flatMap(item => item.references ?? []);
      if (sourceFile !== facts) assert.ok(references.some(reference => reference.text === facts), 'Canonical admitted reference exactly matches the preview');
      if (sourceFile) {
        assert.equal(references.length, sourceFile === facts ? 1 : 2, 'Only the selected file and explicit text enter canonical history');
        const source = detail.current.items.find(item => item.references?.some(reference => reference.kind === 'file'));
        const reference = source?.references.find(reference => reference.kind === 'file');
        assert.ok(reference, 'Canonical history contains the source file');
        assert.equal(reference.text, undefined, 'Public references keep resource locators behind authorized resolution');
        const target = await api(`/_redeven_proxy/api/ai/threads/${threadID}/reference-open-target`, 'POST', { turn_id: source.turn_id, reference_id: reference.reference_id });
        assert.equal(target.kind, 'file');
        assert.equal(target.path, sourceFile, 'Authorized canonical reference resolves the exact source file');
        if (sourceFile !== facts) assert.ok(references.some(reference => reference.kind === 'text' && reference.text === facts && !reference.truncated), 'Canonical selection preserves whitespace without truncation');
      }
      assert.ok(!report.sends.some(previous => previous.threadID === threadID), 'Every Ask creates a new task');
      report.sends.push({ marker, threadID, outcome: detail.current.last_outcome, previewEqualsSubmission: true, answerVisible: true, references: references.map(({ kind, label, text, truncated }) => ({ kind, label, text, truncated: !!truncated })) });
      await page.screenshot({ path: path.join(output, `completed-${marker}.png`) });
      console.log(`${marker}: exact references, real file read and visible completion passed`);
    };
    await openFile('go.mod');
    const longEditor = fileWindow.locator('.monaco-editor');
    await longEditor.locator('.view-line').filter({ hasText: 'dependency-01' }).click();
    await longEditor.locator('.view-line').filter({ hasText: 'dependency-01' }).hover({ position: { x: 10, y: 9 } });
    await page.mouse.wheel(0, 180);
    await page.waitForFunction(() => ![...document.querySelectorAll('.file-preview-floating-window .view-lines .view-line')].some(element => element.textContent.includes('module')));
    const startLine = longEditor.locator('.view-line').filter({ hasText: 'dependency-10' });
    const endLine = longEditor.locator('.view-line').filter({ hasText: 'dependency-24' });
    await startLine.waitFor(); await endLine.waitFor();
    await startLine.hover({ position: { x: 1, y: 9 } });
    const startBounds = await startLine.boundingBox();
    const endBounds = await endLine.boundingBox();
    await page.mouse.move(startBounds.x + 1, startBounds.y + 9);
    await page.mouse.down();
    await page.mouse.move(endBounds.x + 400, endBounds.y + 9, { steps: 36 });
    await page.mouse.up();
    assert.ok(await longEditor.locator('.selected-text').count(), 'Mouse drag selects multiple editor lines');
    await page.screenshot({ path: path.join(output, 'drag-selection-before-menu.png') });
    await askAt(startLine, { x: 100, y: 9 });
    await page.screenshot({ path: path.join(output, 'drag-selection-card.png') });
    const selectionChips = card.locator('.flower-composer-context-source');
    assert.equal(await selectionChips.count(), 2);
    await selectionChips.nth(1).click(); await text.waitFor();
    const draggedText = await text.textContent();
    const expectedSelection = Array.from({ length: 15 }, (_, index) => `\texample.test/dependency-${String(index + 10).padStart(2, '0')} v1.2.${index + 9}`).join('\n');
    assert.equal(draggedText, expectedSelection, 'Dragged reference preserves exact lines and whitespace');
    await preview.locator('[data-floe-floating-window-control="close"]').click();
    await preview.waitFor({ state: 'hidden' });
    report.previews.push({ type: 'dragged-file-selection', file: modulePath, selection: draggedText, exact: true });
    await sendAndVerify('QUALIFY_ASK_DRAG_SELECTION', draggedText, modulePath);
    await fileWindow.locator('[data-floe-floating-window-control="close"]').click();
    await fileWindow.waitFor({ state: 'hidden' });
    report.firstPreview = { normalPointerPressMs: 80, exactDraggedSelection: true, cardHitTested: true, typingFocus: true };
    await page.getByRole('textbox', { name: 'Filter files', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Ask Flower', exact: true }).click({ delay: 80 });
    await card.waitFor();
    await card.locator('textarea').fill('Inspect this file browser context');
    assert.equal(await app.evaluate(() => global.captures), 0);
    await card.locator('.flower-composer-context-source').first().click();
    await text.waitFor();
    const context = await text.textContent();
    assert.ok(context.includes('File Browser (files)'));
    assert.ok(context.includes(`directory: ${directory}`));
    assert.ok(!context.includes('selected_paths:'));
    await preview.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
    assert.ok((await text.boundingBox()).height > 240);
    assert.equal(await preview.locator('.redeven-file-preview-toolbar').count(), 0);
    assert.equal(await preview.locator('[data-flower-context-preview-close]').count(), 0);
    await preview.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
    await page.screenshot({ path: path.join(output, 'context.png') });
    report.previews.push({ type: 'frozen-context', context, visible: true });
    await preview.locator('[data-floe-floating-window-control="close"]').click();
    await preview.waitFor({ state: 'hidden' });
    const proof = await page.evaluate(() => {
      const source = [...document.querySelectorAll('[data-flower-context-page="files"]')].find(element => element.getClientRects().length);
      const bounds = source.getBoundingClientRect();
      const marker = document.createElement('div'); marker.id = 'preview-capture-marker';
      Object.assign(marker.style, { position: 'absolute', right: '30px', bottom: '80px', width: '40px', height: '40px', background: 'rgb(225, 86, 165)', zIndex: '1' });
      source.style.position = 'relative'; source.append(marker);
      const rect = marker.getBoundingClientRect();
      return { x: rect.x + 20 - Math.floor(bounds.x), y: rect.y + 20 - Math.floor(bounds.y), width: Math.ceil(bounds.right) - Math.floor(bounds.left), height: Math.ceil(bounds.bottom) - Math.floor(bounds.top) };
    });
    await card.getByRole('button', { name: 'Capture view', exact: true }).click();
    const screenshot = card.locator('.flower-composer-context-source').filter({ hasText: /Screenshot-.*\.png/ });
    await screenshot.waitFor(); await screenshot.click();
    const image = preview.locator('img'); await image.waitFor();
    await page.waitForFunction(() => document.querySelector('.flower-context-preview-window img')?.naturalWidth > 0);
    const bytes = Buffer.from(await image.evaluate(async element => [...new Uint8Array(await (await fetch(element.src)).arrayBuffer())]));
    if (bundle) await writeFile(path.join(output, 'captured.png'), Buffer.from(await app.evaluate(() => global.captureBytes)));
    const captured = await readFile(path.join(output, 'captured.png'));
    assert.equal(hash(bytes), hash(captured));
    expectedModelImage = JSON.parse(execFileSync('go', ['run', './scripts/fixtures/ask_flower_model_image', path.join(output, 'captured.png')], { cwd: root, env: { ...process.env, GOWORK: 'off' }, encoding: 'utf8' }));
    assert.equal(expectedModelImage.sourceSHA256, hash(captured));
    const png = PNG.sync.read(bytes);
    const offset = (Math.floor(proof.y * png.height / proof.height) * png.width + Math.floor(proof.x * png.width / proof.width)) * 4;
    const pixel = [...png.data.subarray(offset, offset + 3)];
    // Native macOS capture applies the display color profile; retain a tight channel tolerance.
    assert.ok(pixel.every((channel, index) => Math.abs(channel - [225, 86, 165][index]) < 20), `Capture proof pixel: ${pixel}`);
    assert.ok((await image.boundingBox()).height > 240);
    assert.equal(await preview.locator('.redeven-file-preview-toolbar').count(), 0);
    const title = await screenshot.innerText();
    assert.equal((await preview.innerText()).trim(), title.trim());
    await preview.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
    await page.screenshot({ path: path.join(output, 'image.png') });
    report.previews.push({ type: 'screenshot', sha256: hash(bytes), width: png.width, height: png.height, pixelProof: true, visible: true, modelImage: expectedModelImage });
    await preview.locator('[data-floe-floating-window-control="close"]').click();
    await preview.waitFor({ state: 'hidden' });
    assert.equal(await card.locator('textarea').inputValue(), 'Inspect this file browser context');
    await screenshot.click(); await image.waitFor();
    await page.waitForFunction(() => document.querySelector('.flower-context-preview-window img')?.naturalWidth > 0);
    assert.equal(await app.evaluate(() => global.captures), 1);
    await preview.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
    await page.screenshot({ path: path.join(output, 'image-reopened.png') });
    await preview.locator('[data-floe-floating-window-control="close"]').click();
    await preview.waitFor({ state: 'hidden' });
    await sendAndVerify('QUALIFY_ASK_IMAGE', context);
    const rail = page.locator('[data-floe-shell-slot="activity-bar"]');
    const navigation = identity => rail.locator(`[data-floe-rail-icon="${identity}"]`).locator('xpath=ancestor::button[1]');
    await navigation('containers').click();
    await page.locator('[data-flower-context-page="containers"]').filter({ visible: true }).waitFor();
    await page.locator('[data-floe-shell-slot="top-bar"] button').filter({ visible: true }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Ask Flower', exact: true }).click();
    await card.locator('.flower-composer-context-source').first().click(); await text.waitFor();
    const shellContext = await text.innerText();
    assert.ok(shellContext.includes('kind: shell'));
    assert.ok(!shellContext.includes('containers'));
    report.shell = { context: shellContext, targetExact: true, extraHeaderAction: false };
    await page.screenshot({ path: path.join(output, 'shell-context.png') });
    await preview.locator('[data-floe-floating-window-control="close"]').click(); await preview.waitFor({ state: 'hidden' });
    for (const identity of ['flower', 'files', 'terminal', 'monitor', 'code', 'globe', 'applications', 'containers', 'connections', 'launchpad', 'settings']) {
      const target = navigation(identity);
      const label = await target.getAttribute('aria-label');
      await target.click({ button: 'right' });
      const action = page.getByRole('menuitem', { name: 'Ask Flower', exact: true });
      const slot = action.locator('.floe-context-action-icon');
      assert.ok((await slot.boundingBox()).width <= 14);
      assert.ok((await slot.locator('svg').boundingBox()).height <= 14);
      if (identity === 'files') await page.screenshot({ path: path.join(output, 'compact-context-menu.png') });
      await action.click({ delay: 80 }); await card.waitFor();
      if (identity === 'flower') await card.locator('textarea').fill('Keep this question across targets');
      assert.equal(await card.locator('textarea').inputValue(), 'Keep this question across targets');
      const chip = card.locator('.flower-composer-context-source').first();
      assert.ok((await chip.innerText()).includes(label));
      await chip.click(); await text.waitFor();
      const context = await text.innerText();
      assert.ok(context.includes('kind: navigation'));
      assert.ok(context.includes(label));
      for (const unwanted of [...(identity === 'containers' ? [] : ['containers']), 'filter:', 'selected_paths', 'screen_text:', 'source_instance_id']) assert.ok(!context.includes(unwanted), `${identity}: ${unwanted}`);
      await preview.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
      await page.screenshot({ path: path.join(output, `navigation-${identity}.png`) });
      report.targets.push({ identity, label, context, iconBounded: true });
      await preview.locator('[data-floe-floating-window-control="close"]').click(); await preview.waitFor({ state: 'hidden' });
    }
    await sendAndVerify('QUALIFY_ASK_NAVIGATION', report.targets.at(-1).context);

    // Exercise the real conversation menu and renderer, not just the launcher.
    await navigation('flower').click();
    const product = page.locator('#redeven-activity-flower-product');
    const surface = product.locator('[data-flower-selected-thread-id]');
    const originalThreadID = report.sends.at(-1).threadID;
    await page.waitForFunction(id => document.querySelector('#redeven-activity-flower-product [data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id') === id, originalThreadID);
    const originalEditor = product.locator('.flower-composer textarea');
    const draft = 'Retain this unsent source conversation draft';
    await originalEditor.fill(draft);
    await page.waitForFunction(() => document.querySelector('#redeven-activity-flower-product')?.getAttribute('data-presentation') === 'full_page');
    await page.evaluate(async () => {
      await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {})));
    });
    await product.evaluate(element => {
      const surface = element.querySelector('[data-flower-selected-thread-id]');
      const editor = element.querySelector('.flower-composer textarea');
      window.askFlowerContinuity = { product: element, surface, editor, bounds: element.getBoundingClientRect().toJSON() };
    });
    const assertOriginalPage = async () => {
      assert.equal(await surface.getAttribute('data-flower-selected-thread-id'), originalThreadID);
      assert.equal(await originalEditor.inputValue(), draft);
      const retained = await product.evaluate(element => {
        const source = window.askFlowerContinuity;
        return { visible: !element.hidden && !element.inert && element.getAttribute('aria-hidden') !== 'true' && element.checkVisibility(),
          sameProduct: element === source.product, sameSurface: element.querySelector('[data-flower-selected-thread-id]') === source.surface,
          sameEditor: element.querySelector('.flower-composer textarea') === source.editor,
          sameBounds: ['x', 'y', 'width', 'height'].every(key => Math.abs(element.getBoundingClientRect()[key] - source.bounds[key]) < 1),
          transcriptVisible: source.surface.getAttribute('data-flower-transcript-visible') === 'true' };
      });
      for (const [name, passed] of Object.entries(retained)) assert.equal(passed, true, `Flower page continuity: ${name}`);
      await product.locator('[data-flower-message-role="assistant"]').filter({ hasText: 'ASK_FLOWER_COMPLETE_QUALIFY_ASK_NAVIGATION' }).waitFor();
    };
    const openFromMessage = async () => {
      await product.locator('[data-flower-message-role="user"]').last().click({ button: 'right' });
      const action = page.getByRole('menuitem', { name: 'Ask Flower', exact: true });
      const actionBox = await action.boundingBox();
      await page.mouse.move(actionBox.x + actionBox.width / 2, actionBox.y + actionBox.height / 2, { steps: 16 });
      // Preserve a real press/release interval: instant automation clicks hide menu blur.
      await action.click({ delay: 80 });
      await card.waitFor();
      await assertOriginalPage();
    };
    for (const dismissal of ['close', 'escape']) {
      await openFromMessage();
      if (dismissal === 'close') await card.locator('.floe-prompt-card-close').click();
      else await card.locator('textarea').press('Escape');
      await card.waitFor({ state: 'hidden' });
      await assertOriginalPage();
    }
    await openFromMessage();
    await card.locator('.flower-composer-context-source').first().click();
    await text.waitFor();
    const flowerContext = await text.innerText();
    assert.ok(flowerContext.includes('Flower (ai)'), 'The reference identifies the Flower surface');
    assert.ok(flowerContext.includes(`thread_id: ${originalThreadID}`), 'The reference identifies the original conversation');
    await assertOriginalPage();
    await page.screenshot({ path: path.join(output, 'flower-page-reference.png') });
    await preview.locator('[data-floe-floating-window-control="close"]').click();
    await preview.waitFor({ state: 'hidden' });
    await page.screenshot({ path: path.join(output, 'flower-page-card.png') });
    await sendAndVerify('QUALIFY_ASK_FLOWER_PAGE', flowerContext);
    assert.equal(await surface.getAttribute('data-flower-selected-thread-id'), report.sends.at(-1).threadID);
    assert.equal(await product.getAttribute('data-presentation'), 'full_page');
    assert.equal(await product.evaluate(element => element.hidden), false);
    await product.locator(`[data-thread-id="${originalThreadID}"] button`).first().click();
    await page.waitForFunction(id => document.querySelector('#redeven-activity-flower-product [data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id') === id, originalThreadID);
    await assertOriginalPage();
    report.flowerPage = { originalThreadID, newThreadID: report.sends.at(-1).threadID, pageRetained: true, draftRetained: true, contextPreviewed: true, dismissals: ['close', 'escape'], newTaskAnswerVisible: true };
    assert.equal(await app.evaluate(() => global.captures), 1);
    await navigation('files').click();
    await openFile('selection.ts');
    const editor = fileWindow.locator('.monaco-editor');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('ArrowLeft');
    for (const _ of 'const unrelated = "outside selection";\n') await page.keyboard.press('ArrowRight');
    await page.keyboard.down('Shift');
    for (const _ of selectedCode) await page.keyboard.press('ArrowRight');
    await page.keyboard.up('Shift');
    assert.ok(await editor.locator('.selected-text').count(), 'A real Monaco text selection exists before asking');
    const selectedLine = editor.locator('.view-line').filter({ hasText: 'const selected' });
    await askAt(selectedLine, { x: 100, y: 9 });
    await inspectSelection(selectedCode, codePath);
    await card.locator('textarea').fill('Keep this draft');
    await askAt(selectedLine, { x: 100, y: 9 });
    assert.equal(await card.locator('textarea').inputValue(), 'Keep this draft');
    await inspectSelection(selectedCode, codePath);
    await sendAndVerify('QUALIFY_ASK_FILE_SELECTION', selectedCode, codePath);
    await fileWindow.locator('[data-floe-floating-window-control="close"]').click();
    await openFile('reading.md');
    const paragraph = fileWindow.locator('.file-markdown-body p').first();
    await paragraph.click();
    await paragraph.evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); });
    await askAt(paragraph);
    await inspectSelection('Only this selected paragraph.', markdownPath);
    await sendAndVerify('QUALIFY_ASK_MARKDOWN_SELECTION', 'Only this selected paragraph.', markdownPath);
    await askAt(fileWindow.locator('[data-floe-floating-window-titlebar]'));
    assert.equal(await card.locator('.flower-composer-context-source').count(), 1);
    assert.ok((await card.innerText()).includes('reading.md'));
    await sendAndVerify('QUALIFY_ASK_FILE_TITLE', markdownPath, markdownPath);
    await fileWindow.locator('[data-floe-floating-window-control="close"]').click();
    if (bundle) {
      await fileWindow.waitFor({ state: 'hidden' });
      await openFile('selection.ts');
      await fileWindow.locator('.monaco-editor .view-line').filter({ hasText: 'const tail' }).waitFor();
      await fileWindow.locator('.monaco-editor .view-line').first().click();
      await fileWindow.getByRole('button', { name: 'More file actions', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Open in separate window', exact: true }).click();
      const parent = page;
      for (let attempt = 0; attempt < 600; attempt++) {
        const child = app.context().pages().find(candidate => candidate !== parent && new URL(candidate.url()).searchParams.get('window') === 'file-preview');
        if (child) { page = child; break; }
        await delay(50);
      }
      assert.notEqual(page, parent, 'Desktop opens a real independent native preview');
      page.setDefaultTimeout(15000);
      await page.bringToFront();
      card = page.locator('[data-floe-prompt-card]');
      preview = page.locator('.flower-context-preview-window');
      text = preview.locator('[data-flower-context-preview-text]');
      report.nativeStandalone = true;
    } else {
      const standalone = new URL(page.url());
      standalone.search = ''; standalone.hash = '';
      standalone.searchParams.set('window', 'file-preview'); standalone.searchParams.set('path', codePath);
      await page.goto(standalone.href);
    }
    const standaloneEditor = page.locator('[data-file-preview-standalone] .monaco-editor');
    await standaloneEditor.locator('.view-lines').click(); await page.keyboard.press('ControlOrMeta+a');
    const allCode = await readFile(codePath, 'utf8');
    await askAt(standaloneEditor.locator('.view-line').first(), { x: 100, y: 9 });
    if (bundle) {
      assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.webContents.getURL()), page.url(), 'The native preview retains typing focus');
      for (const other of app.context().pages().filter(candidate => candidate !== page)) {
        assert.equal(await other.locator('[data-floe-prompt-card]').count(), 0, 'The prompt opens only in its source window');
      }
    }
    await inspectSelection(allCode, codePath);
    await sendAndVerify('QUALIFY_ASK_STANDALONE', allCode, codePath);
    await askAt(page.locator('[data-file-preview-standalone] header'));
    await closeCard();
    report.filePreview = { repeatedContextMenu: true, draftRetained: true, titlebar: true, monaco: true, markdown: true, standalone: true };
    report.passed = true; report.captureCount = 1; report.draftRetained = true;
  } catch (error) {
    report.error = error.stack ?? String(error); report.providerError = providerError;
    await page.screenshot({ path: path.join(output, 'failure.png') });
    await writeFile(path.join(output, 'failure-dom.html'), await page.content());
    throw error;
  } finally {
    await session.writeEvidence(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    await writeFile(path.join(output, 'runtime.log'), logs);
  }
});
