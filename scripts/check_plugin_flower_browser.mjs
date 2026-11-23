import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../internal/envapp/ui_src/node_modules/esbuild/lib/main.js';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../internal/envapp/ui_src/node_modules/playwright/test.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [mode, destination, reportFile] = process.argv.slice(2);
const consumers = { '--build-unified': 'unified-flower-client.mjs', '--build-business': 'flower-business-client.mjs', '--build-selected': 'flower-selected-client.mjs' };
if (Object.hasOwn(consumers, mode)) {
  const fixture = consumers[mode];
  await mkdir(destination, { recursive: true });
  await writeFile(path.join(destination, 'index.html'), '<!doctype html><html lang="en"><title>Custom Flower client</title><ol></ol><output></output><p role="alert"></p><script type="module" src="./client.js"></script></html>');
  await build({entryPoints: [path.join(root, 'internal/redevpluginintegration/testdata', fixture)], outfile: path.join(destination, 'client.js'), bundle: true, format: 'esm', platform: 'browser', nodePaths: [path.join(root, 'internal/envapp/ui_src/node_modules')]});
} else if (['--run-unified', '--run-business', '--run-selected'].includes(mode)) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    const failedRequests = [];
    page.on('response', response => {
      if (response.status() < 400) return;
      const request = response.request();
      const payload = request.postDataJSON();
      failedRequests.push({ path: new URL(request.url()).pathname, method: payload?.method, status: response.status() });
    });
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(destination);
    const frame = page.frameLocator('iframe');
    if (mode === '--run-selected') {
      const pick = frame.getByRole('button', {name: 'Choose conversation'});
      await pick.click();
      await page.getByRole('button', {name:'Cancel',exact:true}).click();
      await expect(frame.locator('output')).toHaveText('No selection');
      await pick.click();
      await page.getByRole('radio', {name:'Shared notebook',exact:true}).click();
      await page.getByRole('button', {name:'Confirm',exact:true}).click();
      await expect(frame.locator('output')).toHaveText('Selected text');
    }
    await expect(frame.locator('output').or(frame.locator('[role=alert]')).filter({hasText: /\S/})).toBeVisible({timeout: 60000});
    const alert = await frame.locator('[role=alert]').textContent();
    assert.equal(alert, '', JSON.stringify({ alert, failedRequests }));
    if (mode === '--run-unified') {
      await expect(frame.locator('li')).toHaveText('Shared reply');
      await expect(frame.locator('output')).toHaveText('Conversation closed');
      await writeFile(reportFile, JSON.stringify({sharedItem: await frame.locator('li').getAttribute('data-item'), nativeItem: await frame.locator('li').getAttribute('data-native')}));
    } else if (mode === '--run-business') {
      await expect(frame.locator('output')).toHaveText('Business result');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
} else if (mode === '--build-plugin') {
  await mkdir(destination, { recursive: true });
  await writeFile(path.join(destination, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
html,body{margin:0;height:100%;font:13px system-ui}body{display:flex;flex-direction:column;background:#f5f6f8;color:#222}header{display:flex;gap:16px;padding:12px}#flower{flex:1;min-height:0;min-width:0}output{font-weight:500}
</style></head><body><header><span>Document: <output id="value">browser-document-observed</output></span><output id="status">Opening</output></header><div id="flower"></div><script type="module" src="./app.js"></script></body></html>`);
  await build({ entryPoints: [path.join(root, 'internal/envapp/ui_src/src/test/pluginFlowerApplication.fixture.ts')], outfile: path.join(destination, 'app.js'), bundle: true, format: 'esm', platform: 'browser', nodePaths: [path.join(root, 'internal/envapp/ui_src/node_modules')] });
} else if (mode === '--run') {
  const browser = await chromium.launch({ headless: true, args: ['--use-mock-keychain', '--password-store=basic'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const errors = [];
  const sentRequests = [];
  const report = { passed: false, scope: 'Installed user plugin, public SDK, official Flower bundle and real product surface components', assertions: [] };
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { try {const rpc=request.postDataJSON();if(rpc?.params?.operation==='turn.send')sentRequests.push(JSON.parse(rpc.params.input_json).client_request_id);}catch{/* Non-RPC requests carry no send identity. */} });
  page.on('response', async response => {
    if (response.status()<400) return;
    const body=await response.text().catch(()=>''), request=(()=>{try{return response.request().postDataJSON();}catch{return {};}})();
    let code;try{code=JSON.parse(body).error?.code;}catch{/* Preserve malformed error responses below. */}
    if(response.status()===409&&code==='PLUGIN_CONFIRMATION_REQUIRED') {report.confirmationChallenges=(report.confirmationChallenges??0)+1;return;}
    (report.failedRequests ??= []).push({ path: new URL(response.url()).pathname, method:request?.method, operation:request?.params?.operation, status: response.status(), body:body.slice(0,2048) });
  });
  try {
    await page.goto(destination);
    const frame = page.frameLocator('iframe');
    await expect(frame.locator('#status')).toHaveText('Ready', { timeout: 60000 });
    await expect(frame.locator('[data-flower-selected-thread-loading]')).toHaveAttribute('data-flower-selected-thread-loading', 'false');
    const composer = frame.locator('.flower-composer textarea').first();
    await expect(composer).toBeEnabled({ timeout: 30000 });
    await composer.fill('Read the document value using document.read, then report its exact value.');
    await frame.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(frame.locator('.flower-chat-transcript')).toContainText('browser-document-observed', { timeout: 45000 });
    await expect(frame.locator('[data-flower-selected-thread-status]')).not.toHaveAttribute('data-flower-selected-thread-status', 'running', { timeout: 30000 });
    await expect(frame.locator('.flower-chat-transcript')).not.toContainText('Received, syncing', { timeout: 30000 });
    await expect(frame.locator('.flower-chat-transcript').getByText('Read the document value using document.read, then report its exact value.', { exact: true })).toHaveCount(1);
    const selected = await frame.locator('[data-flower-selected-thread-id]').getAttribute('data-flower-selected-thread-id');
    assert.ok(selected);
    report.threadID = selected;
    report.assertions.push('The published SDK mounts the official bundle and a visible composer drives a real plugin method');
    await composer.fill('Set the document value to exactly browser-approval-verified using document.confirmedApply. Use that exact method and wait for its approval. Read back the document to verify.');
    await frame.getByRole('button', { name: 'Send', exact: true }).click();
    await frame.locator('[data-flower-approval-action-id]').getByRole('button', {name:/^Approve/u}).first().click({timeout:45000});
    await expect(page.locator('[data-plugin-flower-approval]')).toContainText('document.confirmedApply');
    await expect(frame.locator('#value')).toHaveText('browser-document-observed');
    await page.locator('[data-plugin-flower-approve]').click();
    await expect(frame.locator('#value')).toHaveText('browser-approval-verified',{timeout:45000});
    await expect(frame.locator('[data-flower-selected-thread-status]')).not.toHaveAttribute('data-flower-selected-thread-status','running',{timeout:45000});
    report.assertions.push('A real model mandatory-confirmation method runs only after the official trusted parent approval');
    let droppedRequest = '', droppedResolve;
    const dropped = new Promise(resolve => {droppedResolve=resolve;});
    await page.route('**/_redevplugin/api/plugins/rpc', async route => {
      const rpc=route.request().postDataJSON();
      if (!droppedRequest && rpc?.params?.operation==='turn.send') {
        droppedRequest=JSON.parse(rpc.params.input_json).client_request_id;
        const committed=await route.fetch();assert.equal(committed.status(),200);
        await route.abort('failed');droppedResolve();return;
      }
      await route.continue();
    });
    const uncertainPrompt='Reply with exactly lost-receipt-recovered without calling any tool.';
    await composer.fill(uncertainPrompt);
    await frame.getByRole('button',{name:'Send',exact:true}).click();
    await dropped;
    await page.getByRole('button',{name:'Close surface',exact:true}).click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.getByRole('button',{name:'Reopen surface',exact:true}).click();
    await expect(frame.locator('#status')).toHaveText('Ready',{timeout:60000});
    await expect(frame.locator('[data-flower-selected-thread-id]')).toHaveAttribute('data-flower-selected-thread-id',selected);
    await expect(frame.locator('.flower-chat-transcript')).toContainText('lost-receipt-recovered',{timeout:45000});
    await expect(frame.locator('[data-flower-selected-thread-status]')).not.toHaveAttribute('data-flower-selected-thread-status','running',{timeout:45000});
    await expect(frame.locator('.flower-chat-transcript').getByText(uncertainPrompt,{exact:true})).toHaveCount(1);
    assert.equal(sentRequests.filter(id=>id===droppedRequest).length,1);
    await page.unroute('**/_redevplugin/api/plugins/rpc');
    report.assertions.push('Dropping an accepted send receipt and remounting restores its single canonical turn without replaying the send');
    await composer.fill('Draft retained across remount');
    await frame.locator('input[type="file"]').first().setInputFiles({name:'unsent-notes.txt',mimeType:'text/plain',buffer:Buffer.from('Unsent file retained across a fresh plugin origin.\n')});
    await expect(frame.locator('.flower-composer')).toContainText('unsent-notes.txt');
    await composer.focus();
    await expect(composer).toBeFocused();
    const typography = await composer.evaluate(element => ({ fontSize: getComputedStyle(element).fontSize, tokens: getComputedStyle(element).getPropertyValue('--floe-type-body').trim() }));
    assert.match(typography.tokens, /^0?\.8125rem$/);
    report.typography = typography;
    await page.screenshot({ path: reportFile.replace(/\.json$/, '-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(composer).toHaveValue('Draft retained across remount');
    assert.equal(await frame.locator('body').evaluate(body => body.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: reportFile.replace(/\.json$/, '-mobile.png') });
    report.assertions.push('The same conversation remains usable at 390px without document overflow or draft loss');
    await page.getByRole('button', { name: 'Close surface', exact: true }).click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.getByRole('button', { name: 'Reopen surface', exact: true }).click();
    await expect(frame.locator('#status')).toHaveText('Ready', { timeout: 60000 });
    await expect(frame.locator('[data-flower-selected-thread-id]')).toHaveAttribute('data-flower-selected-thread-id', selected);
    await expect(frame.locator('.flower-chat-transcript')).toContainText('browser-document-observed');
    await expect(composer).toHaveValue('Draft retained across remount');
    report.assertions.push('Closing and reopening the installed plugin restores its original canonical conversation and unsent draft in a fresh sandbox origin');
    await expect(frame.locator('.flower-composer')).toContainText('unsent-notes.txt');
    report.assertions.push('The unsent attachment remains associated with the original restored composer');
    assert.equal(await page.locator('#failure').textContent(), '');
    assert.deepEqual(errors, []);
    assert.deepEqual(report.failedRequests ?? [], []);
    report.passed = true;
  } catch (error) {
    report.error = String(error);
    report.errors = errors;
    report.body = await page.locator('body').innerText().catch(() => 'unavailable');
    report.flower = await page.frameLocator('iframe').locator('#redeven-flower-surface').evaluate(element => ({ text: element.innerText, html: element.outerHTML.slice(0, 20000) })).catch(() => null);
    report.pluginBody = await page.frameLocator('iframe').locator('body').innerText({ timeout: 2000 }).catch(() => 'unavailable');
    await page.screenshot({ path: reportFile.replace(/\.json$/, '-failure.png') });
    throw error;
  } finally {
    await writeFile(reportFile, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    await browser.close();
  }
} else { throw new Error('Use --build-plugin <directory> or --run <origin> <report.json>'); }
