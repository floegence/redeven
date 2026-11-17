import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PluginPlatformClient } from '../internal/envapp/ui_src/node_modules/@floegence/redevplugin-ui/dist/platform.js';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../internal/envapp/ui_src/node_modules/playwright/test.mjs';
import {
  stopRuntime,
  openEnvPage,
} from '../internal/envapp/ui_src/scripts/checkSemanticTerminalCarrier.mjs';

// Explicit opt-in qualification. Credentials are read from the selected profile
// and written only into a new private state directory; source bytes never change.
const [binaryRoot, reportRoot, sourceProfile, packageFile] = process.argv.slice(2);
if (![binaryRoot, reportRoot, sourceProfile, packageFile].every((value) => value && path.isAbsolute(value))) {
  throw new Error(
    'Use <absolute product binary directory> <fresh absolute report directory> <absolute source profile> <absolute reviewed package>',
  );
}
const report = {
  scope: 'Actual Redeven binary, HTTP loopback Local UI, installed user plugin, official Flower and DeepSeek V4.1 Flash (1017)',
  passed: false,
  assertions: [],
};
const phase = async (value) => {
  report.phase = value;
  console.log(`[plugin-flower-product] ${value}`);
  await writeFile(path.join(reportRoot, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
};
const digest = (value) => createHash('sha256').update(value).digest('hex');
const executable = path.join(binaryRoot, 'redeven');
report.binarySHA256 = digest(await readFile(executable));
report.runtimeSHA256 = digest(await readFile(path.join(binaryRoot, 'redevplugin-runtime')));
const originals = new Map();
for (const file of ['config.json', 'secrets.json']) originals.set(file, await readFile(path.join(sourceProfile, file)));
const source = JSON.parse(originals.get('config.json'));
const providers = source.ai.providers.filter((provider) => provider.type === 'deepseek');
assert.equal(providers.length, 1, 'exact configured provider required');
const provider = {
  ...providers[0],
  model_selection: { selected_models: ['deepseek-flash'] },
};
delete provider.models;
const credential = JSON.parse(originals.get('secrets.json')).ai.provider_api_keys[provider.id];
assert.ok(credential, 'configured credential required');
await mkdir(reportRoot, { mode: 0o700 });
const home = path.join(reportRoot, 'home');
const stateRoot = path.join(reportRoot, 'state');
const environment = path.join(stateRoot, 'local-environment');
await mkdir(home, { mode: 0o700 });
await mkdir(environment, { recursive: true, mode: 0o700 });
await writeFile(
  path.join(environment, 'config.json'),
  JSON.stringify(
    {
      runtime_config_version: 1,
      agent_home_dir: home,
      shell: '/bin/sh',
      permission_policy: {
        schema_version: 1,
        local_max: { read: true, write: true, execute: true },
      },
      filesystem_scope: {
        schema_version: 1,
        default_root_id: 'home',
        roots: [
          {
            id: 'home',
            label: 'Home',
            kind: 'home',
            path: home,
            permissions: { read: true, write: true },
          },
        ],
      },
      ai: {
        providers: [provider],
        current_model_id: provider.id + '/deepseek-flash',
        permission_type: 'full_access',
        computer_use_enabled: false,
        auto_update_model_catalog: false,
      },
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
await writeFile(
  path.join(environment, 'secrets.json'),
  JSON.stringify({
    schema_version: 1,
    ai: { provider_api_keys: { [provider.id]: credential } },
  }),
  { mode: 0o600 },
);
const processEnvironment = { ...process.env, HOME: home, GOWORK: 'off' };
let runtime, browser, page;
let pluginCredential = '';
let pluginSessionReady = false;
const errors = [];
const startProduct = async () => {
  const startup = path.join(reportRoot, 'startup.json');
  await rm(startup, { force: true });
  const child = spawn(executable, [
    'run', '--mode', 'local', '--state-root', stateRoot, '--local-ui-bind', '127.0.0.1:0',
    '--local-ui-protocol', 'http', '--presentation', 'machine', '--startup-report-file', startup,
  ], { env: processEnvironment, stdio: ['ignore', 'pipe', 'pipe'] });
  const state = { exited: false, stdout: '', stderr: '' };
  runtime = { child, state };
  child.stdout.on('data', chunk => { state.stdout = (state.stdout + chunk).slice(-65536); });
  child.stderr.on('data', chunk => { state.stderr = (state.stderr + chunk).slice(-65536); });
  child.once('exit', () => { state.exited = true; });
  let ready;
  await expect.poll(async () => {
    assert.equal(state.exited, false, 'runtime exited before readiness');
    ready = await readFile(startup, 'utf8').then(JSON.parse).catch(() => null);
    return ready?.status;
  }, { timeout: 60000 }).toBe('ready');
  return ready;
};
const openProduct = async (ready, draftID) => {
  browser = await chromium.launch({ headless: true, args: ['--use-mock-keychain', '--password-store=basic'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'light' });
  pluginCredential='';pluginSessionReady=false;
  // Reuse only the opaque credential issued to this disposable browser's own
  // authenticated Local UI generation. Never fabricate a session or log it.
  context.on('request', request=>{ const value=request.headers()['x-redeven-plugin-session'];if(value)pluginCredential=value; });
  context.on('response', response=>{ if(new URL(response.url()).pathname==='/api/local/plugin/session/ready' && response.status()===204) pluginSessionReady=true; });
  const url = new URL('_redeven_proxy/env/', ready.local_ui_url);
  if (draftID) url.searchParams.set('plugin_draft', draftID);
  ({ page } = await openEnvPage(context, url.href));
  page.on('console', message => {if(message.type()==='error') (report.consoleErrors??=[]).push(message.text());});
  page.on('pageerror', error => errors.push({ phase: report.phase, message: error.message, stack: error.stack }));
  page.on('framenavigated', frame => {
    const url = new URL(frame.url() || 'about:blank');
    (report.frameNavigations ??= []).push({ phase: report.phase, at: new Date().toISOString(), main: frame === page.mainFrame(), origin: url.origin, pathname: url.pathname });
  });
  page.on('response', async response => {
    const pathname = new URL(response.url()).pathname;
    if(response.status()>=400) (report.httpErrors??=[]).push({phase:report.phase,pathname,status:response.status()});
    if (response.status() >= 400 && (pathname.includes('/_redevplugin/') || pathname.includes('/api/plugins/flower/'))) {
      const body = await response.text().catch(() => 'Response body unavailable');
      let code;try{code=JSON.parse(body).error?.code;}catch{}
      if(response.status()===409 && code==='PLUGIN_CONFIRMATION_REQUIRED'){report.confirmationChallenges=(report.confirmationChallenges??0)+1;return;}
      let rpc;try{rpc=response.request().postDataJSON();}catch{}
      (report.failedRequests ??= []).push({ pathname, status: response.status(), method:rpc?.method, operation:rpc?.params?.operation, body });
    }
  });
};

const client = new PluginPlatformClient({ fetch: async (input, init = {}) => {
  await expect.poll(()=>pluginSessionReady && !!pluginCredential,{timeout:30000}).toBe(true);
  const headers = {...Object.fromEntries(new Headers(init.headers)), 'X-Redeven-Plugin-Session':pluginCredential, 'X-ReDevPlugin-CSRF':'redeven-env-v1', Origin:new URL(page.url()).origin};
  const body = init.body instanceof Blob ? Buffer.from(await init.body.arrayBuffer()) : init.body;
  const response = await page.request.fetch(new URL(String(input), page.url()).href, { method: init.method, headers, data: body });
  return new Response(await response.body(), { status: response.status(), headers: response.headers() });
} });
const openInstalled = async () => {
  await page.getByRole('tab', {name:'Activity',exact:true}).click();
  await page.locator('nav[data-floe-shell-slot="activity-bar"]').getByRole('button',{name:'Plugins',exact:true}).click();
  const installedTab=page.getByRole('tab',{name:/^Installed/});
  if(!await installedTab.isVisible()) {
    try {await page.locator('[data-plugin-center-market-action]').click({timeout:5000});}
    catch(error) {if(!await installedTab.isVisible())throw error;}
  }
  await installedTab.click();
  const card=page.locator('[data-plugin-directory-card]').filter({hasText:'Flower integration acceptance'});
  await card.getByRole('button',{name:'Open',exact:true}).click();
  const host=page.locator('[data-redeven-plugin-activity-window]').filter({visible:true});
  const frame=host.frameLocator('iframe');
  await expect(frame.locator('#status')).toHaveText('Ready',{timeout:60000});
  return {host,frame,composer:frame.locator('.flower-composer textarea').first()};
};
const verifyVisibleFinalReply = async (surface) => {
  const answer = surface.frame.locator('[data-flower-message-role="assistant"]').last();
  await answer.scrollIntoViewIfNeeded();
  await expect(answer).toBeVisible();
  await expect.poll(() => answer.evaluate(node => [...node.querySelectorAll('.flower-chat-md-block')].some(block =>
    block.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }) &&
    block.innerText.includes('product-approval-verified'))), { timeout: 30000 }).toBe(true);
};
try {
  await phase('Starting the isolated product');
  let ready=await startProduct();
  await openProduct(ready);
  await phase('Inspecting and installing the exact public SDK package');
  const bytes=await readFile(packageFile);
  report.packageSHA256=digest(bytes);
  const inspection=await client.inspectUploadedExternalPackage({action:'install'},new Blob([bytes]));
  const requestID='flower-product-install';
  await client.startInspectedInstall({request_id:requestID,inspection_id:inspection.inspection_id,expected_package_sha256:inspection.inspected_hashes.package_sha256});
  let operation;
  await expect.poll(async()=>{operation=await client.getInspectedInstall(requestID);return operation.execution.status;},{timeout:60000}).toBe('completed');
  report.pluginInstanceID=operation.execution.plugin_instance_id;
  const current=async()=>{
    const catalog=await client.catalog();
    const records=catalog.plugins ?? catalog;
    assert.ok(Array.isArray(records),'published catalog must contain plugin records');
    const record=records.find(item=>item.plugin_instance_id===report.pluginInstanceID);
    assert.ok(record,'installed package is in the authoritative inventory');
    return record;
  };
  for(const permission of ['read','write','execute','delete','manage']) {
    const record=await current();
    await client.grantPermission({plugin_instance_id:record.plugin_instance_id,permission_id:'agent.conversation.'+permission,expected_policy_revision:record.policy_revision,expected_management_revision:record.management_revision,expected_revoke_epoch:record.revoke_epoch});
  }
  report.assertions.push('Published package inspection, durable install receipt and explicit capability grants through the actual product');
  await page.reload();
  let surface=await openInstalled();
  await phase('Driving the installed plugin through its official Flower composer');
  await surface.composer.fill('Read the document value with document.read and report its exact value.');
  await surface.frame.getByRole('button',{name:'Send',exact:true}).click();
  await expect(surface.frame.locator('.flower-chat-transcript')).toContainText('browser-document-observed',{timeout:90000});
  await expect(surface.frame.locator('[data-flower-selected-thread-status]')).toHaveAttribute('data-flower-selected-thread-status','success',{timeout:90000});
  report.threadID=await surface.frame.locator('[data-flower-selected-thread-id]').getAttribute('data-flower-selected-thread-id');
  assert.ok(report.threadID);
  await surface.composer.fill('Set the document value to exactly product-approval-verified with document.confirmedApply. Use that exact method, wait for approval and read it back. After reading it back, reply with the exact final value.');
  await surface.frame.getByRole('button',{name:'Send',exact:true}).click();
  await surface.frame.locator('[data-flower-approval-action-id]').getByRole('button',{name:/^Approve/}).first().click({timeout:90000});
  await expect(page.locator('[data-plugin-flower-approval]')).toContainText('document.confirmedApply');
  await expect(surface.frame.locator('#value')).toHaveText('browser-document-observed');
  await page.locator('[data-plugin-flower-approve]').click();
  await expect(surface.frame.locator('#value')).toHaveText('product-approval-verified',{timeout:90000});
  await expect(surface.frame.locator('[data-flower-selected-thread-status]')).toHaveAttribute('data-flower-selected-thread-status','success',{timeout:90000});
  await expect(surface.frame.locator('[data-flower-message-role="assistant"]').last()).toContainText('product-approval-verified',{timeout:30000});
  const activityLabels=await surface.frame.locator('[data-flower-activity-item-id] .flower-activity-inline-title').allTextContents();
  assert.ok(activityLabels.some(label=>label.includes('document.confirmedApply')),'native method uses its declared user-facing label');
  assert.ok(activityLabels.every(label=>! /\bplugin_[0-9a-f]{48}\b/u.test(label)),'internal native method hashes stay out of activity titles');
  report.activityLabels=activityLabels;
  report.assertions.push('Actual DeepSeek drives native plugin methods; mandatory confirmation uses the production trusted dialog before any effect');
  const ordinary=await page.request.get(new URL('/_redeven_proxy/api/ai/threads/'+encodeURIComponent(report.threadID),page.url()).href);
  report.ordinaryRead={status:ordinary.status(),body:await ordinary.json()};
  assert.equal(ordinary.status(),404,'ordinary Flower cannot retrieve plugin history');
  assert.equal(report.ordinaryRead.body.ok,false);
  assert.equal(report.ordinaryRead.body.error,'plugin conversation is unavailable');
  report.assertions.push('Ordinary Flower direct history refuses the plugin conversation');
  await surface.composer.fill('Product restart draft');
  await surface.frame.locator('input[type=file]').first().setInputFiles({name:'product-unsent.txt',mimeType:'text/plain',buffer:Buffer.from('Product attachment restored after restart.\n')});
  await expect(surface.frame.locator('.flower-composer')).toContainText('product-unsent.txt');
  await verifyVisibleFinalReply(surface);
  await page.screenshot({path:path.join(reportRoot,'official-plugin-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await surface.frame.locator('body').evaluate(body=>body.scrollWidth>innerWidth+1),false);
  await verifyVisibleFinalReply(surface);
  await page.screenshot({path:path.join(reportRoot,'official-plugin-mobile.png')});
  await surface.host.getByRole('button',{name:'Close',exact:true}).click();
  await expect(surface.host).toHaveCount(0);
  await browser.close();browser=undefined;
  await stopRuntime(runtime);
  await phase('Restoring the original conversation and draft after a complete product restart');
  ready=await startProduct();await openProduct(ready);
  surface=await openInstalled();
  await expect(surface.frame.locator('[data-flower-selected-thread-id]')).toHaveAttribute('data-flower-selected-thread-id',report.threadID);
  await expect(surface.frame.locator('.flower-chat-transcript')).toContainText('product-approval-verified');
  await expect(surface.composer).toHaveValue('Product restart draft');
  await expect(surface.frame.locator('.flower-composer')).toContainText('product-unsent.txt');
  await verifyVisibleFinalReply(surface);
  report.assertions.push('390px layout and a complete product restart preserve isolated canonical history, draft and unsent attachment');
  report.assertions.push('The final assistant reply is actually visible on desktop, at 390px and after a full restart');
  assert.deepEqual(errors,[]);
  assert.deepEqual(report.failedRequests??[],[]);
  report.passed=true;
} catch(error) {
  report.error=String(error);
  if(report.pluginInstanceID) report.diagnostics=await client.listDiagnosticEvents({plugin_instance_id:report.pluginInstanceID,limit:50}).catch(error=>({error:String(error)}));
  if(report.pluginInstanceID) report.executions=await client.listExecutions({plugin_instance_id:report.pluginInstanceID,limit:50}).catch(error=>({error:String(error)}));
  if(page){report.visibleText=await page.locator('body').innerText().catch(()=>'');await page.screenshot({path:path.join(reportRoot,'failure.png')}).catch(()=>{});}
  throw error;
} finally {
  report.pageErrors=errors;
  const cleanupErrors=[];
  if(browser) await browser.close().catch(error=>cleanupErrors.push(error));
  await stopRuntime(runtime).catch(error=>cleanupErrors.push(error));
  await rm(path.join(environment,'secrets.json'),{force:true}).then(()=>{report.temporaryCredentialsRemoved=true;},error=>cleanupErrors.push(error));
  report.runtimeStopped=!runtime || runtime.state.exited;
  for(const [file,before] of originals){try{assert.equal(digest(await readFile(path.join(sourceProfile,file))),digest(before),'Source profile changed');}catch(error){cleanupErrors.push(error);}}
  if(cleanupErrors.length){report.passed=false;report.cleanupErrors=cleanupErrors.map(String);}
  await writeFile(path.join(reportRoot,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  if(runtime) await writeFile(path.join(reportRoot,'runtime.log'),runtime.state.stdout+runtime.state.stderr,{mode:0o600});
  if(cleanupErrors.length)throw new AggregateError(cleanupErrors,'Product qualification cleanup failed');
}
