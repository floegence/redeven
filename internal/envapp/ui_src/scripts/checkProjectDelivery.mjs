import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {webkit} from 'playwright';
import {expect} from 'playwright/test';
import {openEnvPage, startRuntime, stopRuntime} from './checkSemanticTerminalCarrier.mjs';

const binary = process.env.REDEVEN_PROJECT_TEST_BINARY;
const codex = process.env.REDEVEN_PROJECT_TEST_CODEX;
const reports = process.env.FLOEGENCE_TEST_REPORTS;
assert.ok(binary && path.isAbsolute(binary) && codex && path.isAbsolute(codex));
assert.equal(process.platform,'darwin');
const root = await mkdtemp(path.join(process.env.FLOEGENCE_TEST_RUN_DIR,'delivery-'));
const state = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT,`d${path.basename(root).split('-').at(-1)}`);
const home = path.join(root,'home');
const source = path.join(home,'books-api');
const other = path.join(home,'reader-ui');
const goal = 'Prevent duplicate reservations in the books API. Test the fix without committing.';
const criteria = 'Repeated requests for the same book create one reservation. Keep distinct books.';
const result = {passed:false,cleaned:false,model:'loopback',calls:[],workerRequests:0,checks:[]};
const verification = '/bin/sh test.sh';
const regression = 'set -eu\ntest "$(/bin/sh reserve.sh book1 book2 book1)" = "$(printf \'book1\\nbook2\')"\necho RESERVATION_CHECK_PASSED\n';
const change = `set -eu; if /bin/sh test.sh; then exit 17; fi
cat > reserve.sh <<'END'
printf '%s\\n' "$@" | awk '!seen[$0]++'
END
${verification}`;
const git = (directory,...args) => execFileSync('git',['-c','core.hooksPath=/dev/null','-C',directory,...args],{encoding:'utf8'}).trim();
const button = (parent,name) => parent.getByRole('button',{name,exact:true});
const quote = value => `'${value.replaceAll("'", "'\\''")}'`;
let runtime, browser, page, linked = false, release;
const waitForWorker = new Promise(resolve => { release=resolve; });
let repository, failure;

function sendReply(response, payload, text, call) {
  const id = randomUUID();
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  const send = value => response.write(`data: ${JSON.stringify(value)}\n\n`);
  if (payload.messages) {
    const chunk = {id,model:'studio',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000)};
    const delta = call ? {role:'assistant',tool_calls:[{index:0,id,type:'function',function:call}]} : {role:'assistant',content:text};
    send({...chunk,choices:[{index:0,delta}]});
    send({...chunk,choices:[{index:0,delta:{},finish_reason:call ? 'tool_calls' : 'stop'}]});
  } else {
    const item = call ? {...call,type:'function_call',id,call_id:id} : {type:'message',role:'assistant',id,content:[]};
    send({type:'response.created',response:{id}});
    send({type:'response.output_item.added',output_index:0,item});
    if (!call) {
      send({type:'response.output_text.delta',output_index:0,content_index:0,delta:text});
      item.content=[{type:'output_text',text}];
    }
    send({type:'response.output_item.done',output_index:0,item});
    send({type:'response.completed',response:{id,model:'studio',status:'completed',output:[item],usage:{input_tokens:1,output_tokens:1,total_tokens:2}}});
  }
  response.end('data: [DONE]\n\n');
}

const provider = createServer(async (request,response) => {
  if (request.method!=='POST') return response.writeHead(404).end();
  try {
    let raw = '';
    for await (const chunk of request) raw+=chunk;
    const payload = JSON.parse(raw);
    const text = JSON.stringify(payload.input ?? payload.messages).replace(/\\+"/g,'"').replaceAll('\\n',' ');
    const tools = (payload.tools ?? []).map(tool => (tool.function ?? tool).name);
    const done = message => sendReply(response,payload,message);
    const call = (name,args) => {
      assert.ok(tools.includes(name),`Missing ${name}`);
      if (name!=='exec_command') result.calls.push(name);
      sendReply(response,payload,'',{name,arguments:JSON.stringify(args)});
    };
    if (text.includes('Delegated task:') && text.includes('Deduplicate bookings')) {
      assert.ok(!text.includes('What should we review next?') && !text.includes('OTHER_REPOSITORY'));
      result.workerRequests++;
      if (result.workerRequests===1) return call('exec_command',{cmd:change,login:false});
      assert.ok(text.includes('RESERVATION_CHECK_PASSED'));
      assert.equal(result.workerRequests,2);
      await waitForWorker;
      return done('One entry per book. RESERVATION_CHECK_PASSED');
    }
    if (!tools.length || raw.includes('You generate concise thread titles')) return done('Book reservations');
    if (tools.includes('project_prepare_delivery')) {
      if (text.includes('awaiting_user_review')) return done('Review the proposed change to the books API.');
      assert.ok(text.includes(goal) && text.includes(other));
      repository = text.match(/"name"\s*:\s*"books-api"\s*,\s*"path"\s*:\s*"[^"]*"\s*,\s*"repository_id"\s*:\s*"([0-9a-f-]+)"/)?.[1];
      assert.ok(repository);
      return call('project_prepare_delivery',{repository_id:repository,goal,acceptance_criteria:criteria});
    }
    assert.ok(tools.every(tool => ['worker_agent_manage','worker_agent_delegate','worker_agent_report'].includes(tool)));
    if (!result.item) {
      result.item=text.match(/work_item_id[^0-9a-z-]+([0-9a-f-]{36})/)?.[1];
      assert.ok(result.item && text.includes(repository));
      return call('worker_agent_delegate',{work_item_id:result.item,repository_id:repository,verification_command:verification,task:`Deduplicate bookings. ${goal} ${criteria}`});
    }
    if (!text.includes('status=completed')) return done('Waiting for the local check.');
    const work = text.match(/worker_[0-9a-f-]{36}/)?.[0];
    assert.ok(work);
    if (!result.run) {
      result.run=work;
      return call('worker_agent_report',{action:'read_output',work_id:work});
    }
    assert.equal(work,result.run);
    if (result.calls.length===3) {
      assert.ok(text.includes('independent_check') && text.includes('patch_sha256') && text.includes('RESERVATION_CHECK_PASSED') && text.includes('seen[$0]'));
      return call('worker_agent_report',{action:'acknowledge',work_id:work});
    }
    if (result.calls.length===4) {
      assert.ok(text.includes('acknowledged'));
      return call('worker_agent_manage',{action:'accept',work_id:work,evidence:`RESERVATION_CHECK_PASSED for ${work}`});
    }
    return done('The independent reservation check passed. The patch is ready for review.');
  } catch (error) {
    failure=error;
    response.writeHead(400).end();
  }
});

try {
  process.env.GIT_ALLOW_PROTOCOL='file';
  process.env.GIT_CONFIG_NOSYSTEM='1';
  process.env.GIT_CONFIG_GLOBAL='/dev/null';
  await new Promise((resolve,reject) => provider.once('error',reject).listen(0,'127.0.0.1',resolve));
  const baseURL=`http://127.0.0.1:${provider.address().port}/v1`;
  const bin=path.join(root,'bin');
  const cli=await realpath(codex);
  await mkdir(bin);
  await mkdir(path.join(root,'state'));
  await symlink(path.join(root,'state'),state);
  linked=true;
  process.env.CODEX_HOME=path.join(root,'cli');
  await mkdir(process.env.CODEX_HOME,{mode:0o700});
  await writeFile(path.join(process.env.CODEX_HOME,'config.toml'),[
    'model = "gpt-5.5"', 'sandbox_mode = "workspace-write"', 'cli_auth_credentials_store = "file"',
    'openai_base_url = ' + JSON.stringify(baseURL), '',
  ].join('\n'));
  await writeFile(path.join(bin,'codex'), '#!/bin/sh\nCODEX_API_KEY=test-only exec ' + quote(cli) + ' "$@"\n',{mode:0o700});
  process.env.PATH=`${bin}:${process.env.PATH}`;
  result.cli=execFileSync('codex',['--version'],{encoding:'utf8',env:{HOME:root,PATH:process.env.PATH}}).trim();
  for (const directory of [source,other]) {
    await mkdir(directory,{recursive:true});
    git(directory,'init','--quiet','--template=');
    await writeFile(path.join(directory,'reserve.sh'),directory===source ? `printf '%s\\n' "$@"\n` : 'OTHER_REPOSITORY\n');
    await writeFile(path.join(directory,'test.sh'),regression);
    git(directory,'add','--all');
    git(directory,'-c','user.name=Studio','-c','user.email=studio@example.invalid','commit','--quiet','-m','Initial reservation test');
  }
  assert.equal(spawnSync('/bin/sh',['test.sh'],{cwd:source}).status,1);
  result.baseline=git(source,'rev-parse','HEAD');
  const secondBase=git(other,'rev-parse','HEAD');
  const password=randomUUID();
  runtime=await startRuntime(root,{accessPassword:password,stateRoot:state,protocol:'http',binary});
  const profile=JSON.stringify({version:1,current_model_id:'local/studio',providers:[{id:'local',type:'openai_compatible',require_api_key:false,base_url:baseURL,models:[{model_name:'studio',context_window:65536,max_output_tokens:4096,supports_tools:true}]}]});
  const models=(...args)=>execFileSync(binary,['models',...args],{env:{...process.env,HOME:home},input:profile,encoding:'utf8'});
  models('validate');
  const {revision}=JSON.parse(models('diff','--state-root',state));
  models('apply','--state-root',state,'--revision',revision);
  browser=await webkit.launch({headless:true,downloadsPath:path.join(root,'downloads')});
  const context=await browser.newContext({locale:'en-US',acceptDownloads:true,viewport:{width:1360,height:910}});
  const opened=await openEnvPage(context,new URL('_redeven_proxy/env/',runtime.startup.local_ui_url).toString());
  page=opened.page;
  page.setDefaultTimeout(15000);
  const login=page.locator('input[type="password"]');
  await login.fill(password);
  await login.press('Enter');
  await expect(login).toHaveCount(0);
  await page.getByRole('tab',{name:'Activity',exact:true}).click();
  await button(page.locator('nav[data-floe-shell-slot="activity-bar"]'),'Projects').click();
  const project=page.locator('.pr-page');
  const dialog=page.getByRole('dialog');
  const field=name=>dialog.getByRole('textbox',{name,exact:true});
  await button(project,'New project').click();
  await field('Name').fill('Island Books');
  await button(dialog,'New project').click();
  await project.getByRole('button',{name:/^Edit role/}).first().click();
  await dialog.getByRole('combobox',{name:'Worker agent'}).click();
  await page.getByRole('option',{name:/Codex/}).click();
  await dialog.getByRole('combobox',{name:'Codex · Execution model'}).click();
  await page.getByRole('option',{name:'gpt-5.5',exact:true}).click();
  await button(dialog,'Save').click();
  await expect(dialog).toHaveCount(0);
  await button(project,'Link repository').click();
  for (const directory of [other,source]) {
    await button(project,'Link a code directory').click();
    await field('Name').fill(path.basename(directory));
    await field('Directory path').fill(directory);
    await button(dialog,'Add directory').click();
    await expect(dialog).toHaveCount(0);
  }
  result.checks.push('Two independent checkouts, original regression failed');
  const composer=project.locator('.flower-composer textarea');
  await composer.fill(goal);
  await composer.press('Enter');
  const review=project.getByRole('region',{name:'Review this change'});
  const unavailable=review.getByRole('alert');
  await expect(review).toBeVisible({timeout:30000});
  if (await unavailable.isVisible()) {
    result.blocked=await unavailable.innerText();
    await expect(button(review,'Allow once')).toHaveCount(0);
    await button(review,'Retry').click();
    await expect(review).toBeVisible({timeout:30000});
    if (await unavailable.isVisible()) {
      await expect(button(review,'Allow once')).toHaveCount(0);
      await expect(project.locator('.pr-thread .pr-status, .pr-inspect')).toHaveCount(0);
      assert.equal(result.workerRequests,0);
      for (const directory of [source,other]) assert.equal(git(directory,'status','--porcelain'),'');
      result.checks.push('Blocked review and retry did not dispatch work or change either checkout');
      throw new Error('Delivery preflight blocked: ' + await unavailable.innerText());
    }
  }
  await expect(review).toContainText(result.baseline.slice(0,8),{timeout:30000});
  await expect(review).toContainText('books-api');
  await expect(review).toContainText(result.cli);
  await expect(review).toContainText('outside the working directory');
  await expect(project.locator('.pr-thread .pr-status, .pr-inspect')).toHaveCount(0);
  assert.equal(result.workerRequests,0);
  await composer.fill('What should we review next?');
  await page.screenshot({path:path.join(reports,'approval.png')});
  await button(review,'Allow once').click();
  const worker=project.locator('.pr-worker-row');
  await expect(worker).toHaveCount(1,{timeout:20000});
  await expect(composer).toHaveValue('What should we review next?');
  await expect(project.locator('.flower-permission-selector:visible')).toContainText('Approval required');
  result.checks.push('Scoped approval with exact baseline and CLI, original chat retained');
  await expect(project.locator('.pr-inspect')).toHaveAccessibleName(/Codex/,{timeout:30000});
  await expect(project.locator('.pr-role-button[aria-current]')).toHaveCount(1);
  await expect(project.locator('.pr-new-thread, .pr-thread')).toHaveCount(0);
  await project.locator('.pr-inspect').click();
  await expect(project.locator('.pr-runs').getByRole('img',{name:'Codex',exact:true})).toBeVisible();
  await expect(composer).toHaveValue('What should we review next?');
  await button(project,'Close Execution').click();
  await expect.poll(()=>result.workerRequests,{timeout:20000}).toBe(2);
  await page.screenshot({path:path.join(reports,'worker.png')});
  release();
  await expect(worker).toHaveAttribute('data-state','verified',{timeout:35000});
  await worker.locator('.pr-inspect').click();
  const runs=project.locator('.pr-runs');
  await expect(runs.getByRole('img',{name:'Codex',exact:true})).toBeVisible();
  await expect(runs).toContainText('Completed');
  await expect(button(project,'This work item only')).toHaveAttribute('aria-expanded','false');
  await expect(project.locator('.flower-permission-selector:visible')).toContainText('Approval required');
  await expect(composer).toHaveValue('What should we review next?');
  await button(project,'Changes and tests').click();
  await expect(dialog).toContainText('RESERVATION_CHECK_PASSED');
  await expect(dialog).toContainText('Exit code 0');
  await expect(dialog.locator('[data-kind=add]')).toContainText(['+++ b/reserve.sh','seen[$0]']);
  const download=page.waitForEvent('download');
  await button(dialog,'Download patch').click();
  const patch=path.join(root,'delivery.patch');
  await (await download).saveAs(patch);
  result.digest=createHash('sha256').update(await readFile(patch)).digest('hex');
  await expect(dialog).toContainText(result.digest);
  await page.screenshot({path:path.join(reports,'evidence.png')});
  const fresh=path.join(root,'independent');
  git(root,'clone','--quiet','--no-hardlinks','--template=',source,fresh);
  git(fresh,'apply','--index',patch);
  assert.equal(execFileSync('/bin/sh',['test.sh'],{cwd:fresh,encoding:'utf8'}).trim(),'RESERVATION_CHECK_PASSED');
  assert.equal(git(fresh,'diff','--cached','--name-only'),'reserve.sh');
  for (const [directory,base] of [[source,result.baseline],[other,secondBase]]) {
    assert.equal(git(directory,'status','--porcelain'),'');
    assert.equal(git(directory,'rev-parse','HEAD'),base);
  }
  assert.deepEqual(result.calls,['project_prepare_delivery','worker_agent_delegate','worker_agent_report','worker_agent_report','worker_agent_manage']);
  assert.deepEqual(opened.problems.page,[]);
  if (failure) throw failure;
  result.checks.push('Single dispatch, real Codex worker visible, output reviewed, acknowledged and accepted','Downloaded patch digest matched, replay passed in fresh clone, both sources unchanged');
  await button(dialog,'Apply to original repository').click();
  await expect(dialog).toContainText(source);
  assert.equal(git(source,'status','--porcelain'),'');
  await button(dialog,'Confirm').click();
  await expect(dialog).toContainText('Applied without staging or committing.');
  assert.equal(git(source,'diff','--name-only'),'reserve.sh');
  assert.equal(git(source,'diff','--cached','--name-only'),'');
  assert.equal(git(source,'rev-parse','HEAD'),result.baseline);
  assert.equal(git(other,'status','--porcelain'),'');
  assert.equal(execFileSync('/bin/sh',['test.sh'],{cwd:source,encoding:'utf8'}).trim(),'RESERVATION_CHECK_PASSED');
  await button(dialog,'Close').last().click();
  await button(project,'Changes and tests').click();
  await expect(dialog).toContainText('Applied without staging or committing.');
  await expect(button(dialog,'Apply to original repository')).toHaveCount(0);
  result.checks.push('Explicit apply changed only the reviewed source without staging or commit, test passed and receipt survived reopening');
  result.passed=true;
} catch (error) {
  if (page && !await page.locator('input[type="password"]').count()) await page.screenshot({path:path.join(reports,'failure.png')});
  throw failure ?? error;
} finally {
  release();
  await browser?.close();
  await stopRuntime(runtime);
  provider.closeAllConnections();
  provider.close();
  if (!runtime || runtime.state.exited) {
    if (linked) await unlink(state);
    await rm(root,{recursive:true,force:true});
    result.cleaned=true;
  }
  await writeFile(path.join(reports,'delivery.json'),JSON.stringify(result,null,2));
  assert.ok(result.cleaned);
}
