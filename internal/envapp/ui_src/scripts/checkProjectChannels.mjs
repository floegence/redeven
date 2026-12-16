import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, webkit } from 'playwright';
import { expect } from 'playwright/test';
import { openEnvPage, readTLSServerSPKIHash, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const bins = process.env.REDEVEN_TEST_PLATFORM_BIN;
const checkout = path.resolve(import.meta.dirname, '../../../..');
const reports = process.env.FLOEGENCE_TEST_REPORTS;
const engine = process.env.REDEVEN_PROJECT_TEST_BROWSER ?? 'webkit';
assert.ok(['webkit', 'chromium'].includes(engine));
assert.ok(path.isAbsolute(reports));
const root = await mkdtemp(path.join(process.env.FLOEGENCE_TEST_RUN_DIR, 'channels-'));
const state = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, 'q' + path.basename(root).split('-').at(-1));
const binary = path.join(root, 'platform.test');
const password = randomUUID();
const githubKey = randomUUID();
const app = engine === 'chromium' ? generateKeyPairSync('rsa', {modulusLength:2048}) : undefined;
const githubActor = app ? {id: 55, login:'redeven[bot]', type:'Bot'} : {id:42, login:'alex', type:'User'};
const feishuKey = randomUUID();
const protocol = engine === 'webkit' ? 'http' : 'https';
const passages = ['Reservations are held for three days.', 'Bring your reader card.'];
const editedAnswer = 'Your reservation stays active for three days.';
const repo = 'floegence/redeven';
const issue = 'https://api.github.com/repos/' + repo + '/issues/14';
const comments = [];
const posts = [];
const calls = [];
const firstTurn = Promise.withResolvers();
const result = { engine, github: app ? 'app' : 'token', platform: 'loopback', model: 'loopback', checks: [], calls, posts, frameReceipts: 0, polls: 0, passed: false, cleaned: false };
let stream, runtime, browser, page, failure, linked = false;
const button = (parent, name) => parent.getByRole('button', {name, exact: true});
const input = (parent, name) => parent.getByRole('textbox', {name, exact: true});
const dialog = () => page.getByRole('dialog');
const project = () => page.locator('.pr-page');
const section = name => dialog().locator('section').filter({has: page.locator('header strong').filter({hasText: name})});
const github = () => section(repo);
const feishu = () => section('Reading club');
const poll = async (probe, expected) => expect.poll(() => {
  if (failure) throw failure;
  return probe();
}, {timeout: 50000, intervals: [100, 250, 500]}).toEqual(expected);

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function readProject(query) {
  const database = new DatabaseSync(path.join(root, 'state', 'local-environment', 'apps', 'projects', 'projects.sqlite'), {readOnly: true, timeout: 2000});
  try {
    return database.prepare(query).all();
  } finally {
    database.close();
  }
}
function inbox() {
  return readProject(`SELECT q.message, q.reply, m.manager, a.choice, a.outbound,
      q.item_id IS NOT NULL AS assigned FROM project_channel_requests q
      JOIN project_channel_routes r ON r.id=q.route AND r.revision=q.revision
      JOIN project_team m ON m.project_id=r.project_id AND m.role_id=r.role_id
      LEFT JOIN project_answer_attempts a ON a.request=q.id ORDER BY q.rowid`);
}

function comment(id, body, user = {id: 42, login: 'alex', type: 'User'}) {
  const now = new Date().toISOString();
  return {id, user, body, issue_url: issue, created_at: now, updated_at: now};
}
function event(id, question, sender = 'ou_reader') {
  const now = String(Date.now());
  return {
    schema: '2.0',
    header: {app_id:'cli_club', event_id: randomUUID(), event_type:'im.message.receive_v1', create_time: now, tenant_key:'club'},
    event: {
      sender: {sender_type:'user', tenant_key:'club', sender_id:{open_id:sender}},
      message: {chat_id:'oc_book', chat_type:'group', message_type:'text', message_id:id, create_time:now,
        content:JSON.stringify({text:'@_user_1 ' + question}), mentions:[{key:'@_user_1',id:{open_id:'ou_bot'},name:'Redeven'}]},
    },
  };
}
async function emit(payload) {
  await poll(() => Boolean(stream), true);
  await expect.poll(async () => {
    const response = await fetch(stream.url + '/emit', {method:'POST', headers:{'X-Fixture-Control':stream.control}, body:JSON.stringify(payload), signal: AbortSignal.timeout(7000)});
    if (response.status !== 503) assert.equal(response.status, 204);
    return response.status;
  }, {timeout: 10000}).toBe(204);
  result.frameReceipts++;
}
const platform = createServer(async (request, response) => {
  const json = data => response.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify(data));
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    const route = request.method + ' ' + url.pathname;
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const body = raw && JSON.parse(raw);
    if (route === 'POST /v1/chat/completions') {
      assert.equal(body.tools?.length ?? 0, 0);
      assert.equal(body.messages.length, 2);
      for (const privateText of [githubKey, feishuKey, 'PRIVATE_MATERIAL', 'PRIVATE_LIBRARIAN_ROLE', repo, 'ou_reader']) assert.ok(!raw.includes(privateText));
      const content = body.messages[1].content;
      const prompt = JSON.parse(typeof content === 'string' ? content : content[0].text);
      assert.deepEqual(prompt.excerpts, passages);
      assert.ok(prompt.role);
      calls.push({question:prompt.question, previous:prompt.previous_reply_index ?? 0, role:prompt.role});
      if (calls.length === 1) await firstTurn.promise;
      const choice = prompt.question.includes('bring') ? '2' : '1';
      response.writeHead(200, {'Content-Type':'text/event-stream'});
      for (const [delta, finish_reason] of [[{role:'assistant',content:choice}, null], [{}, 'stop']]) {
        response.write('data: ' + JSON.stringify({id:'chatcmpl-fixture',model:'reader',object:'chat.completion.chunk',choices:[{index:0, delta, finish_reason}]}) + '\n\n');
      }
      return response.end('data: [DONE]\n\n');
    }
    if (url.pathname.startsWith('/api.github.com/')) {
      if (app && (route === 'GET /api.github.com/repos/floegence/redeven/installation' || route === 'POST /api.github.com/app/installations/377/access_tokens')) {
        const [header, payload, signature] = request.headers.authorization.slice(7).split('.');
        assert.ok(verify('RSA-SHA256', Buffer.from(header + '.' + payload), app.publicKey, Buffer.from(signature,'base64url')));
        const claims = JSON.parse(Buffer.from(payload, 'base64url'));
        assert.equal(claims.iss,'129');
        assert.ok(claims.iat <= Date.now()/1000 && claims.exp > Date.now()/1000 && claims.exp - claims.iat <= 600);
        if (request.method === 'GET') return json({id:377,app_slug:'redeven'});
        assert.deepEqual(body, {permissions:{issues:'write'}, ...(body.repositories ? {repositories:['redeven']} : {repository_ids:[37]})});
        return json({token:githubKey});
      }
      assert.ok(request.headers.authorization === 'Bearer ' + githubKey);
      switch (route) {
        case 'GET /api.github.com/users/alex':
        case 'GET /api.github.com/user': return json({login:'alex', id:42, type:'User'});
        case 'GET /api.github.com/repos/floegence/redeven': return json({id:37,full_name:repo});
        case 'GET /api.github.com/repos/floegence/redeven/issues/comments':
          assert.ok(url.searchParams.has('since'));
          if (url.searchParams.get('per_page') === '1') return json([]);
          result.polls++;
          return json(comments);
        case 'POST /api.github.com/repos/floegence/redeven/issues/14/comments': {
          const id = [901, 902, 904][posts.filter(post => post.channel === 'github').length];
          assert.ok(id);
          assert.equal(body.body, id === 904 ? editedAnswer : passages[id - 901]);
          posts.push({channel:'github', id, issue:14, text:body.body});
          comments.push(comment(id, body.body, githubActor));
          if (id === 902) return response.destroy();
          return json({id});
        }
        case 'GET /api.github.com/repos/floegence/redeven/issues/comments/902':
          return json(comments.find(row => row.id === 902));
        case 'GET /api.github.com/repos/floegence/redeven/issues/comments/903':
          return json(comment(903, 'Different reply', githubActor));
      }
    }
    if (route === 'POST /open.feishu.cn/callback/ws/endpoint') {
      assert.ok(body.AppID === 'cli_club' && body.AppSecret === feishuKey);
      stream = {url:request.headers['x-fixture-stream'],control:request.headers['x-fixture-control']};
      assert.match(stream.url, /^http:\/\/127\.0\.0\.1:\d+$/);
      return json({code:0, data:{URL:stream.url.replace('http:', 'ws:') + '/stream?device_id=fixture&service_id=1'}});
    }
    if (route === 'POST /open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal') {
      assert.ok(body.app_id === 'cli_club' && body.app_secret === feishuKey);
      return json({code:0,tenant_access_token:'fixture-tenant'});
    }
    assert.ok(request.headers.authorization === 'Bearer fixture-tenant');
    switch (route) {
      case 'GET /open.feishu.cn/open-apis/bot/v3/info': return json({code:0,bot:{open_id:'ou_bot'}});
      case 'GET /open.feishu.cn/open-apis/im/v1/chats': return json({code:0,data:{items:[{name:'Reading club',chat_id:'oc_book'}]}});
      case 'GET /open.feishu.cn/open-apis/im/v1/chats/oc_book/members':
        assert.equal(url.searchParams.get('member_id_type'), 'open_id');
        return json({code:0,data:{items:[{name:'Alex',member_id:'ou_reader'}]}});
      case 'POST /open.feishu.cn/open-apis/im/v1/messages/om_lost/reply':
      case 'POST /open.feishu.cn/open-apis/im/v1/messages/om_question/reply':
      case 'POST /open.feishu.cn/open-apis/im/v1/messages/om_restarted/reply': {
        const original = url.pathname.split('/').at(-2);
        const id = original + '_answer';
        assert.equal(body.reply_in_thread, true);
        assert.match(body.uuid, /^[a-f0-9-]{36}$/);
        assert.equal(body.msg_type, 'text');
        const text = JSON.parse(body.content).text;
        assert.ok(passages.includes(text));
        posts.push({channel:'feishu', id, original, text, receipt:body.uuid});
        if (original === 'om_lost') return response.destroy();
        return json({code:0,data:{message_id:id}});
      }
      default: throw new Error('Unexpected mock endpoint: ' + route);
    }
  } catch (error) {
    failure ??= error;
    response.writeHead(500).end();
  }
});

async function launch(restartCertificate) {
  const processSession = {
    spawn(_path, _args, options) {
      assert.equal(_args[0], 'run');
      const env = {...options.env, REDEVEN_TEST_PLATFORM_PORT:String(platform.address().port),
        REDEVEN_TEST_PLATFORM_STATE:state, REDEVEN_TEST_PLATFORM_PROTOCOL:protocol};
      delete env.REDEVEN_PROJECT_CHANNELS_FILE;
      return spawn(binary, ['-test.run=^TestProjectPlatformRuntime$', '-test.timeout=5m'], {...options,env});
    },
    async stopProcess(child) {
      child.kill('SIGTERM');
      await expect.poll(() => child.exitCode !== null || child.signalCode !== null, {timeout:15000}).toBe(true);
    },
  };
  return startRuntime(root, {protocol, processSession, restartCertificate, stateRoot:state, accessPassword:password, binary:bins && path.join(bins, 'redeven')});
}
async function chooseDocument() {
  await dialog().getByRole('combobox', {name:'Document'}).click();
  await page.getByRole('option', {name:'Reader policy'}).click();
  await expect(dialog().locator('.pr-answer-passages li')).toHaveText(passages);
}
async function grant(channel) {
  await button(channel(), 'Document answers').click();
  await chooseDocument();
  await dialog().getByText('Send the selected passage directly to the original thread').click();
  await button(dialog(), 'Allow automatic replies for 7 days').click();
  await expect(button(channel(), 'Stop document answers')).toBeVisible();
}

try {
  await new Promise((resolve,reject) => platform.once('error',reject).listen(0,'127.0.0.1',resolve));
  await mkdir(path.join(root, 'state'));
  await symlink(path.join(root, 'state'), state);
  linked = true;
  if (bins) await copyFile(path.join(bins, 'platform.test'), binary);
  else execFileSync('go', ['test','-c','-tags','floeterm_native','-o',binary,'./cmd/redeven'], {
    cwd:checkout, env:{...process.env,GOWORK:'off',CGO_ENABLED:'1'},stdio:'inherit',
  });
  runtime = await launch();
  result.build = {
    revision: execFileSync('git', ['rev-parse', 'HEAD'], {cwd:checkout, encoding:'utf8'}).trim(),
    node: process.version,
    go: execFileSync('go', ['version'], {encoding:'utf8'}).trim(),
    harness: await sha256(import.meta.filename),
    platformRuntime: await sha256(binary),
    cli: await sha256(path.join(root, 'redeven')),
  };
  const profile = JSON.stringify({version:1,current_model_id:'local/reader',providers:[{
    id:'local',type:'openai_compatible',require_api_key:false,base_url:'http://127.0.0.1:' + platform.address().port + '/v1',
    models:[{model_name:'reader',context_window:65536,max_output_tokens:4096,supports_tools:true}],
  }]});
  const models = (...args) => execFileSync(path.join(root,'redeven'),['models',...args],{
    env:{...process.env,HOME:path.join(root,'home')},input:profile,encoding:'utf8',
  });
  models('validate');
  const {revision} = JSON.parse(models('diff','--state-root',state));
  models('apply','--state-root',state,'--revision',revision);
  browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({
    args:['--ignore-certificate-errors-spki-list=' + await readTLSServerSPKIHash(runtime.startup.local_ui_url, runtime.authorityCertificatePath)]});
  result.browser = browser.version();
  const context = await browser.newContext({locale:'en-US',viewport:{width:1440,height:940}});
  const entry = new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).toString();
  page = (await openEnvPage(context, entry)).page;
  page.setDefaultTimeout(15000);
  const login = page.locator('input[type=password]');
  await login.fill(password);
  await login.press('Enter');
  await expect(login).toHaveCount(0);
  await page.getByRole('tab',{name:'Activity',exact:true}).click();
  await button(page.locator('nav[data-floe-shell-slot="activity-bar"]'),'Projects').click();
  await button(project(), 'New project').click();
  await input(dialog(), 'Name').fill('Platform lab');
  await button(dialog(), 'New project').click();
  await project().getByRole('radio',{name:'Features',exact:true}).click();
  await button(project().getByRole('navigation'),'Materials').click();
  for (const [name,text] of [['Reader policy',passages.join('\n\n')],['Private notes','PRIVATE_MATERIAL']]) {
    await button(project(),'Add material').click();
    await input(dialog(),'Name').fill(name);
    await input(dialog(),'Document').fill(text);
    await button(dialog(),'Save').click();
    await expect(dialog()).toHaveCount(0);
    await expect(project().locator('.pr-asset').filter({hasText:name})).toBeVisible();
  }
  await project().getByRole('radio',{name:'Roles',exact:true}).click();
  await button(project(),'Add role').click();
  await input(dialog(),'Name').fill('Librarian');
  await input(dialog(),'SOUL.md').fill('PRIVATE_LIBRARIAN_ROLE');
  await button(dialog(),'Add role').click();
  await expect(dialog()).toHaveCount(0);
  await project().locator('.pr-role-button').filter({hasText:'Project manager'}).click();
  await button(project(),'Message channels').click();
  await dialog().getByRole('button',{name:/GitHub.*Issue/}).click();
  await input(dialog(),'Repository').fill(repo);
  if (app) {
    await dialog().getByRole('combobox',{name:'Connection',exact:true}).click();
    await page.getByRole('option',{name:'GitHub App'}).click();
    await input(dialog(),'App ID').fill('129');
    await input(dialog(),'Allowed senders').fill('alex');
    await dialog().locator('input[type=file]').setInputFiles({name:'fixture.pem',mimeType:'application/x-pem-file',buffer:Buffer.from(app.privateKey.export({format:'pem',type:'pkcs8'}))});
  } else {
    await dialog().locator('input[type=password]').fill(githubKey);
  }
  await button(dialog(),'Verify and connect').click();
  await expect(button(github(),'Check now')).toBeVisible();
  await dialog().getByRole('button',{name:/Feishu.*Group/}).click();
  await input(dialog(),'Group name').fill('Reading club');
  await input(dialog(),'App ID').fill('cli_club');
  await dialog().locator('input[type=password]').fill(feishuKey);
  await input(dialog(),'Allowed senders').fill('Alex');
  await dialog().getByRole('combobox',{name:'Roles',exact:true}).click();
  await page.getByRole('option',{name:'Librarian'}).click();
  await button(dialog(),'Verify and connect').click();
  await expect(feishu()).toContainText('Last connected',{timeout:15000});
  result.checks.push('Connected both platforms in Projects; GitHub polling and Feishu SDK WebSocket ready');
  const late = comment(100,'@redeven Pre-grant question');
  comments.push(late, {...late,id:101,user:{id:99,login:'other',type:'User'}},
    {...late,id:102,user:{id:42,login:'alex',type:'Bot'}}, {...late,id:103,body:'> @redeven quote'},
    {...late,id:104,updated_at:new Date(Date.now()+1000).toISOString()}, {...late,id:105,issue_url:issue.replace('redeven','other')});
  await button(github(),'Check now').click();
  await expect(github().locator('article')).toHaveCount(1);
  await emit(event('om_other','Not allowed','ou_other'));
  const wrongRoom = event('om_room','Not allowed');
  wrongRoom.event.message.chat_id = 'oc_other';
  await emit(wrongRoom);
  const notMentioned = event('om_missing','Not allowed');
  notMentioned.event.message.mentions = [];
  await emit(notMentioned);
  await emit(event('om_early','Pre-grant message'));
  await expect(feishu().locator('article')).toHaveCount(1,{timeout:12000});
  assert.deepEqual([calls.length, posts.length], [0,0]);
  result.checks.push('Only eligible human mentions received; no model calls or replies without a grant');
  await grant(github);
  await grant(feishu);
  assert.deepEqual([calls.length, posts.length], [0,0]);
  const first = comment(200,'@redeven How long is my reservation held?');
  comments.push(first, first);
  await button(github(),'Check now').click();
  await poll(()=>calls.length,1);
  const question = event('om_question','What should I bring to the library?');
  await emit(question);
  await emit(question);
  assert.deepEqual(inbox().filter(row => ['200', 'om_question'].includes(row.message)).map(row => [row.message, row.choice]), [['200', -1], ['om_question', null]]);
  assert.deepEqual([calls.length, posts.length], [1, 0]);
  firstTurn.resolve();
  await poll(()=>posts.length,2);
  await expect(github().locator('a[href$="#issuecomment-901"]')).toBeVisible({timeout:15000});
  result.checks.push('Feishu messages received and deduplicated while GitHub inference was held; only one concurrent reservation');
  await expect(feishu()).toContainText('om_question_answer',{timeout:15000});
  assert.deepEqual(posts.map(post=>post.text),passages);
  assert.deepEqual(calls.map(call=>call.previous),[0,0]);
  result.checks.push('Duplicated mentions: one approved answer in Issue 14 and one threaded Feishu reply with stable receipt');
  await feishu().locator('article').filter({hasText:'om_question'}).evaluate(article => article.scrollIntoView({block:'center', behavior:'instant'}));
  await page.screenshot({path:path.join(reports,'channel-replies.png'),animations:'disabled'});
  comments.push(comment(201, (app ? '@redeven[bot]' : '@redeven') + ' What should I bring there?'));
  await button(github(),'Check now').click();
  await poll(()=>posts.length,3);
  assert.equal(calls[2].previous,1);
  assert.equal(posts[2].text,passages[1]);
  const proof = input(github(),'Paste the GitHub link to the posted reply');
  const permalink = 'https://github.com/' + repo + '/issues/14#issuecomment-';
  await proof.fill(permalink + '903');
  await button(github(),'Verify reply').click();
  await expect(github().getByRole('alert')).toContainText('Could not verify');
  await proof.evaluate(field => field.scrollIntoView({block:'center', behavior:'instant'}));
  await page.screenshot({path:path.join(reports,'github-proof.png'),animations:'disabled'});
  await proof.fill((app ? permalink.replace('/issues/', '/pull/') : permalink) + '902');
  await button(github(),'Verify reply').click();
  await expect(github().locator('a[href$="#issuecomment-902"]')).toBeVisible();
  await page.screenshot({path:path.join(reports,'github-verified.png'),animations:'disabled'});
  await button(github(),'Check now').click();
  assert.equal(posts.length,3);
  result.checks.push('Same-thread follow-up, lost reply receipt, rejected wrong link, confirmed posted comment without resending');
  await button(github(),'Stop document answers').click();
  await expect(button(github(),'Document answers')).toBeVisible();
  comments.push(comment(202,'@redeven After revocation: how long is a reservation held?'),comment(203,'@redeven /develop Review code'));
  await button(github(),'Check now').click();
  await expect(github()).toContainText('After revocation');
  await expect(github()).toContainText('/develop Review code');
  await emit(event('om_develop','/develop Review code'));
  await expect(feishu()).toContainText('/develop Review code',{timeout:12000});
  assert.equal(readProject('SELECT count(*) AS total FROM project_development_jobs')[0].total, 0);
  assert.deepEqual([calls.length, posts.length],[3,3]);
  result.checks.push('Revocation and /develop without a development grant stayed inbox-only');
  const manual = github().locator('article').filter({hasText:'After revocation'});
  await button(manual, 'Ask role to draft').click();
  await chooseDocument();
  await button(dialog(), 'Ask role to draft').click();
  const draft = input(manual, 'Reply directly');
  await expect(draft).toHaveValue(passages[0]);
  assert.deepEqual([calls.length, posts.length], [4, 3]);
  await draft.fill(editedAnswer);
  await draft.evaluate(field => field.scrollIntoView({block:'center', behavior:'instant'}));
  await page.screenshot({path:path.join(reports,'review-draft.png'),animations:'disabled'});
  await button(manual, 'Send to original thread').click();
  await expect(manual.locator('a[href$="#issuecomment-904"]')).toBeVisible();
  assert.equal(posts[3].text, editedAnswer);
  await expect(button(github(), 'Document answers')).toBeVisible();
  result.checks.push('After revocation an explicitly requested draft stayed local until edited and sent by the owner');
  const lost = event('om_lost','What should I bring for pickup?');
  await emit(lost);
  await poll(()=>posts.length,5);
  const uncertain = feishu().locator('article').filter({hasText:'om_lost'});
  await expect(uncertain).toContainText('Status unavailable',{timeout:15000});
  await expect(uncertain.getByRole('button')).toHaveCount(0);
  assert.equal(posts[4].original, 'om_lost');
  result.checks.push('Feishu lost receipt remains unknown without resend actions');
  await browser.close();
  stream = undefined;
  await stopRuntime(runtime);
  runtime = await launch(runtime.authorityCertificatePath);
  await poll(()=>Boolean(stream), true);
  await emit(event('om_restarted','How long can I keep it?'));
  await emit(question);
  await emit(lost);
  await poll(()=>posts.length,6);
  assert.equal(posts[5].original,'om_restarted');
  assert.equal(posts[5].text,passages[0]);
  assert.equal(new Set(posts.filter(post=>post.channel==='feishu').map(post=>post.receipt)).size,3);
  assert.deepEqual(calls.map(call=>call.previous),[0,0,1,0,0,0]);
  assert.deepEqual(calls.map(call=>call.role),['Project Manager','Librarian','Project Manager','Project Manager','Librarian','Librarian']);
  assert.deepEqual(calls.map(call=>call.question),['How long is my reservation held?', 'What should I bring to the library?', 'What should I bring there?', 'After revocation: how long is a reservation held?', 'What should I bring for pickup?', 'How long can I keep it?']);
  result.checks.push('GitHub routed only to Project Manager, Feishu only to Librarian, no private role profile or private material in model input');
  result.checks.push('Restarted on the same state with no browser; old event ignored and a new Feishu message answered');
  await poll(() => inbox().find(row => row.message === 'om_restarted')?.reply, 'sent:om_restarted_answer');
  await emit(event('om_limit', 'Over daily budget'));
  comments.push(comment(204, '@redeven New question after restart'));
  await poll(() => inbox().some(row => row.message === '204'), true);
  await stopRuntime(runtime);
  result.checks.push('GitHub polled a new comment without the browser after restart, preserving revocation');
  result.work = readProject(`SELECT (SELECT count(*) FROM project_work_items) AS items,
    (SELECT count(*) FROM project_worker_runs) AS workers, (SELECT count(*) FROM project_development_jobs) AS jobs`)[0];
  assert.deepEqual({...result.work}, {items:0, workers:0, jobs:0});
  result.delivery = inbox();
  const replies = Object.fromEntries(result.delivery.map(row => [row.message, row.reply]));
  assert.equal(result.delivery.length, 12);
  assert.deepEqual(replies, {
    100:'', 200:'sent:901', 201:'sent:902', 202:'sent:904', 203:'', 204:'',
    om_early:'', om_question:'sent:om_question_answer', om_develop:'', om_lost:'unknown',
    om_restarted:'sent:om_restarted_answer', om_limit:'',
  });
  assert.ok(result.delivery.every(row => !row.assigned && row.manager === Number(!row.message.startsWith('om_'))));
  assert.deepEqual(result.delivery.filter(row => row.outbound).map(row => row.choice), [1,2,2,2,1]);
  assert.equal(result.delivery.filter(row => row.choice !== null).length, 5);
  assert.deepEqual([calls.length, posts.length], [6, 6]);
  result.checks.push('Durable inbox: five automatic reservations across two roles, one manual send, unknown preserved, over-budget question received only');
  if (failure) throw failure;
  result.passed = true;
} catch (error) {
  if (page && !page.isClosed() && !await page.locator('input[type=password]').count()) await page.screenshot({path:path.join(reports,'failure.png')});
  if (linked) {
    try {
      result.delivery = inbox();
    } catch (diagnostic) {
      result.diagnostic = diagnostic.code;
    }
  }
  throw failure ?? error;
} finally {
  firstTurn.resolve();
  await browser?.close();
  await stopRuntime(runtime);
  platform.closeAllConnections();
  platform.close();
  if (!runtime || runtime.state.exited) {
    if (linked) await unlink(state);
    await rm(root,{recursive:true,force:true});
    result.cleaned = true;
  }
  await writeFile(path.join(reports,'platforms.json'),JSON.stringify(result,null,2));
  assert.ok(result.cleaned);
}
