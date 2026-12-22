import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, webkit } from 'playwright';
import { expect } from 'playwright/test';
import { createSession, openEnvPage, readTLSServerSPKIHash, sendTerminalCommand, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.FLOEGENCE_TEST_RUN_DIR, 'project-'));
const reports = process.env.FLOEGENCE_TEST_REPORTS;
const state = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, `p${path.basename(root).split('-').at(-1)}`);
const checkout = path.join(root, 'home', 'studio');
const live = process.env.REDEVEN_PROJECT_TEST_GITHUB === '1';
const github = 'https://github.com/octocat/Hello-World.git';
const link = live ? github : 'https://example.org/studio/app.git';
const clones = path.join(root,'home','clones');
const engine = process.env.REDEVEN_PROJECT_TEST_BROWSER ?? 'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const result = { engine, checks: [], passed: false, cleaned: false };
const accessPassword = randomUUID();
let runtime, browser, page, linked = false;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const input = (scope, name) => scope.getByRole('textbox', { name, exact: true });
const project = () => page.locator('.pr-page');
const activePanel = () => project().locator('.pr-panel-body:visible');
async function shortcut(label) {
  await button(project().locator('.pr-tools'), label).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(project().getByRole('radio', {name:'Roles', exact:true})).toHaveAttribute('aria-checked','true');
  const tab = project().getByRole('tab',{name:label === 'Repositories and directories' ? /^Repository\b/ : new RegExp('^'+label+'\\b')});
  await expect(tab).toHaveAttribute('aria-selected','true');
  await expect(activePanel()).toHaveAttribute('aria-labelledby',await tab.getAttribute('id'));
}
async function expandSources(group) {
  const control = project().locator(`.pr-sources:visible [data-source="${group}"]`);
  await expect(control).toBeVisible({timeout:15000});
  if (await control.getAttribute('aria-expanded') !== 'true') await control.click();
  await expect(control).toHaveAttribute('aria-expanded','true');
}
const dialog = () => page.getByRole('dialog');
async function checkManagerReference() {
  const prompt = 'Check the selected checkout';
  const answer = 'Received the selected checkout.';
  const question = 'What should we discuss first?';
  const development = 'Fix the duplicate reservation and test it.';
  let prepared = 0;
  let reviewed = false;
  const clarification = 'What outcome do you want for the first release?';
  const followupPrompt = 'Choose the release channel for the studio.';
  const channelQuestion = 'Which release channel should I use?';
  const channelAnswer = 'Studio beta 17';
  const audience = 'Internal testers';
  const folder = '/studio/new-release';
  const confirmation = 'The release channel is confirmed.';
  const finishTurn = Promise.withResolvers();
  let channelRequests = 0;
  const locationPrompt='Where should the calculator go?';
  const weatherPrompt='What is the weather in Changsha?';
  let asks=0, delivered=0;
  let receivedChannel = false;
  const docs = path.join(root,'home','docs');
  const seen = [];
  const coordination = { calls:[], reports:[], tools:[], items:{}, workers:[], roles:{}, requests:0 };
  const releaseWorkers = Promise.withResolvers();
  const dispatchPrompt = 'Run both navigation checks independently';
  const dispatches = [
    {goal:'Review keyboard navigation',task:'KEYBOARD_CHECK',report:'Tab order is consistent.'},
    {goal:'Review mobile gestures',task:'GESTURE_CHECK',report:'Swipe retains the selection.'},
  ];
  const finishDispatch = Promise.withResolvers();
  const receipts = new Set();
  let dispatchCount = 0;
  const release = 'Review the booking release';
  const approve = 'Verify both booking reports';
  const team = [
    {name:'Planner',goal:'Check the API contract',report:'One reservation per request',profile:'BOOKING_PLANNER'},
    {name:'Editor',goal:'Check release notes',report:'Notes describe deduplication',profile:'BOOKING_EDITOR'},
  ];
  const workerTask = person => 'WORKER_TASK_' + person.name + '\n\n' + 'Check each reservation for duplicate entries. '.repeat(5) + '\n\n**Confirm the result**';
  const provider = createServer(async (request, response) => {
    if (request.method !== 'POST') return response.writeHead(404).end();
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body);
    const input = payload.messages ?? payload.input ?? [];
    const messages = JSON.stringify(input);
    if (messages.includes('How shall we coordinate ')) coordination.mixed = true;
    const isTitle = body.includes('You generate concise thread titles');
    const plain = messages.includes(question);
    const title = messages.includes(approve) ? 'Verify reports' : messages.includes(release) ? 'Release review' : plain ? 'First release' : 'Studio conversation';
    let reply = isTitle ? title : plain ? clarification : answer;
    if (!isTitle) {
      const user = JSON.stringify(input.filter(message => message.role === 'user'));
      const [submission, snapshot = ''] = user.split('Runtime context snapshots (effective');
      seen.push({
        prompt:submission.includes(prompt), question:submission.includes(question),
        reference:submission.includes('Submitted references') && submission.includes(checkout),
        selected:snapshot.includes(`Working directory: ${checkout}`),
        inventory:snapshot.includes('Project worker repositories') && snapshot.includes('Studio checkout') && snapshot.includes('Docs') && !snapshot.includes(docs),
      });
    }
    response.writeHead(200,{'Content-Type':'text/event-stream'});
    const send = value => response.write(`data: ${JSON.stringify(value)}\n\n`);
    const id = randomUUID();
    const emitTool = (name,args) => {
      assert.ok(payload.tools.some(tool => (tool.function ?? tool).name === name));
      const call = {name,arguments:JSON.stringify(args)};
      if (payload.messages) {
        const chunk = {id,model:'studio',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000)};
        send({...chunk,choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id,type:'function',function:call}]}}]});
        send({...chunk,choices:[{index:0,delta:{},finish_reason:'tool_calls'}]});
      } else {
        const item = {...call,type:'function_call',id,call_id:id};
        for (const type of ['response.output_item.added','response.output_item.done']) send({type,output_index:0,item});
        send({type:'response.completed',response:{id,model:'studio',status:'completed',output:[item]}});
      }
      response.end('data: [DONE]\n\n');
    };
    if (!isTitle && messages.includes(locationPrompt)) {
      if (!asks++) return emitTool('project_ask',{request_id:'location',title:'New calculator directory',questions:[
        {id:'path',kind:'select_or_write',label:'Choose a location',options:[{id:'scratch',label:'Separate working directory'}]},
        {id:'start',kind:'select',label:'Starting files',options:[{id:'empty',label:'Empty directory'},{id:'copy',label:'Copy sources'}]},
      ]});
      reply='Waiting for the location.';
      if (messages.includes(weatherPrompt)) reply='Changsha is sunny.';
      if (messages.includes('calculator-standalone')) {
        delivered++;
        assert.ok(messages.includes('question_id') && messages.includes('empty'));
        reply='Location received.';
      }
    } else if (!isTitle && messages.includes(followupPrompt)) {
      channelRequests++;
      if (channelRequests === 1) return emitTool('user_ask', {
        reason_code:'missing_external_input',required_from_user:['Choose a release channel.'],evidence_refs:['message:latest'],
        questions:[
          {id:'folder',header:'New directory',question:'Where should I put the new release?',response_mode:'select_or_write',
            choices:[{choice_id:'default',label:'/studio/releases',description:'Use a separate directory'}],
            write_label:'Enter a path',write_placeholder:'Type a directory path'},
          {id:'audience',header:'Audience',question:'Who should get the release?',response_mode:'select_or_write',
            choices:[{choice_id:'internal',label:audience},{choice_id:'external',label:'External testers'}]},
          {id:'channel',header:'Release channel',question:channelQuestion,response_mode:'write',is_secret:false,
            write_label:'Channel',write_placeholder:'Type the channel'},
        ],
      });
      receivedChannel = input.some(item => (item.role === 'tool' || item.type === 'function_call_output')
        && [folder, audience, channelAnswer].every(value => JSON.stringify(item).includes(value)));
      await finishTurn.promise;
      reply = confirmation;
    }
    const assignment = team.find(member => messages.includes('WORKER_TASK_'+member.name));
    const roleRequest = messages.includes(release) || messages.includes(approve) || team.some(person => messages.includes(person.profile));
    const dispatched = dispatches.find(check => messages.includes(check.task));
    if (!isTitle && messages.includes(dispatchPrompt)) {
      if (dispatchCount < dispatches.length) {
        const {goal,task} = dispatches[dispatchCount++];
        return emitTool('worker_start',{goal,task,acceptance_criteria:'Report the navigation behavior',worker_agent_id:'redi'});
      }
      if (payload.tools?.some(tool => (tool.function ?? tool).name === 'worker_result')) {
        const work = messages.match(/worker_[0-9a-f-]{36}/g)?.find(id => !receipts.has(id));
        if (work) {
          receipts.add(work);
          return emitTool('worker_result',{work_id:work});
        }
      }
      reply = receipts.size ? dispatches.filter(check => messages.includes(check.report)).map(check => check.report).join(' ') || 'Result received.' : 'Both navigation checks were delegated.';
    } else if (!isTitle && dispatched) {
      await finishDispatch.promise;
      reply = dispatched.report;
    } else if (!isTitle && assignment && !roleRequest) {
      if (payload.tools?.some(tool=>(tool.function ?? tool).name!=='worker_needs_input') || messages.includes('PRIVATE_MANAGER_INPUT') || team.some(other => other!==assignment && messages.includes(other.goal))) coordination.mixed = true;
      coordination.workers.push(assignment.name);
      await releaseWorkers.promise;
      reply = assignment.report;
    }
    if (!isTitle && (messages.includes(release) || messages.includes(approve) || team.some(person => messages.includes(person.profile)))) {
      const surface = (payload.tools ?? []).map(tool=>tool.function ?? tool);
      const tools = surface.map(tool=>tool.name);
      assert.ok(tools.every(tool=>['user_ask','worker_control','worker_start','worker_continue','worker_result','work_lookup','capability_lookup','role_delegate','project_manage','project_inspect','project_prepare_delivery','project_ask','project_automation_create'].includes(tool)));
      const decoded = messages.replace(/\\+"/g,'"').replaceAll('\n',' ');
      const person = team.find(member => messages.includes(member.profile));
      coordination.requests++;
      const call = (name, args) => {
        coordination.calls.push(args.request_id ?? args.action ?? args.view);
        return emitTool(name,args);
      };
      if (person) {
        if (messages.includes(release) || team.some(other => other!==person && messages.includes(other.profile)) || tools.includes('role_delegate')) coordination.mixed = true;
        const state = coordination.roles[person.name] ??= {};
        if (!state.item) {
          state.item = decoded.match(/"work_item_id"\s*:\s*"([0-9a-f-]{36})"/)?.[1];
          if (state.item) return emitTool('worker_continue',{work_item_id:state.item,task:workerTask(person)});
        }
        if (tools.includes('worker_result')) {
          state.run ??= decoded.match(/worker_[0-9a-f-]{36}/)?.[0];
          if (!state.read) {
            state.read = true;
            return emitTool('worker_result',{work_id:state.run});
          }
          if (!state.received && messages.includes(person.report)) {
            state.received = true;
            coordination.reports.push(person.name);
            assert.ok(decoded.includes('"acknowledged":true'));
          }
        }
        reply = state.received ? person.report : 'Dispatched.';
      } else if (tools.includes('role_delegate')) {
        const itemIDs = [...decoded.matchAll(/"work_item_id"\s*:\s*"([0-9a-f-]{36})"/g)];
        coordination.parent ??= itemIDs[0]?.[1];
        const parent = coordination.parent;
        if (messages.includes(approve)) {
          if (messages.includes('PRIVATE_MANAGER_INPUT')) coordination.mixed = true;
          if (!coordination.calls.includes('work') && parent) return call('project_inspect',{view:'work',parent_work_item_id:parent});
          for (const member of team) {
            const marker = decoded.indexOf('"assignment_summary":"'+member.report+'"');
            if (marker<0) continue;
            const work = decoded.slice(marker).match(/"work_item_id":"([0-9a-f-]{36})"/)?.[1];
            const request = 'verify-'+member.name;
            if (work && !coordination.calls.includes(request)) {
              coordination.items[member.name] = work;
              return call('project_manage',{action:'accept_work',request_id:request,work_item_id:work,work_id:coordination.roles[member.name].run,evidence:member.report});
            }
          }
          if (Object.keys(coordination.items).length===2 && !coordination.calls.includes('verify-release')) {
            return call('project_manage',{action:'accept_work',request_id:'verify-release',work_item_id:parent,evidence:'API and notes agree on deduplication'});
          }
          reply = 'Review finished.';
        } else {
          if (!coordination.calls.length) return call('worker_control',{action:'open',goal:release,acceptance_criteria:'API and release notes agree'});
          for (const member of team) {
            const role = [...decoded.matchAll(/"id":"([0-9a-f-]{36})","manager":false,"name":"([^"]+)"/g)].find(match=>match[2]===member.name)?.[1];
            if (role && parent && !coordination.calls.includes(member.name)) return call('role_delegate',{role_id:role,role_version:1,request_id:member.name,goal:member.goal,acceptance_criteria:'Document reservation behavior',parent_work_item_id:parent});
          }
          reply = 'Waiting for review.';
        }
      } else coordination.tools = tools;
    }
    if (!isTitle && messages.includes(development)) {
      reviewed ||= messages.includes('awaiting_user_review');
      const surface = (payload.tools ?? []).map(tool=>tool.function ?? tool);
      const tools = surface.map(tool=>tool.name);
      assert.ok(tools.every(tool=>['user_ask','worker_control','worker_start','worker_continue','worker_result','work_lookup','capability_lookup','role_delegate','project_manage','project_inspect','project_prepare_delivery','project_ask','project_automation_create'].includes(tool)));
      const decoded = messages.replace(/\\+"/g,'"').replaceAll('\\n',' ');
      const repo = decoded.match(/"name"\s*:\s*"Docs"\s*,\s*"repository_id"\s*:\s*"([0-9a-f-]+)"/);
      result.proposal = {tools:tools,inventory:messages.includes('Project worker repositories'),matched:!!repo,prepared,reviewed};
      if (!prepared && tools.includes('project_prepare_delivery')) {
        if (repo) {
          prepared++;
          return emitTool('project_prepare_delivery',{repository_id:repo[1],goal:development,acceptance_criteria:'One reservation per request.'});
        }
      }
    }
    if (payload.messages) {
      const chunk = {id,model:'studio',object:'chat.completion.chunk',created:Math.floor(Date.now()/1000)};
      send({...chunk,choices:[{index:0,delta:{role:'assistant',content:reply}}]});
      send({...chunk,choices:[{index:0,delta:{},finish_reason:'stop'}]});
    } else {
      send({type:'response.output_text.delta',output_index:0,content_index:0,delta:reply});
      send({type:'response.completed',response:{id,model:'studio',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:reply}]}]}});
    }
    response.end('data: [DONE]\n\n');
  });
  await new Promise((resolve,reject) => provider.once('error',reject).listen(0,'127.0.0.1',resolve));
  try {
    const profile = JSON.stringify({version:1,current_model_id:'local/studio',providers:[{
      id:'local',type:'openai_compatible',require_api_key:false,base_url:`http://127.0.0.1:${provider.address().port}/v1`,
      models:[{model_name:'studio',context_window:65536,max_output_tokens:4096,supports_tools:true}],
    }]});
    const models = (...args) => execFileSync(path.join(root,'redeven'),['models',...args],{
      env:{...process.env,HOME:path.join(root,'home')},input:profile,encoding:'utf8',
    });
    models('validate');
    const {revision} = JSON.parse(models('diff','--state-root',state));
    models('apply','--state-root',state,'--revision',revision);
    await page.reload();
    await page.getByRole('tab',{name:'Activity',exact:true}).click();
    await button(page.locator('nav[data-floe-shell-slot="activity-bar"]'),'Projects').click();
    await createProject('References');
    const welcome = project().locator('.pr-transcript .pr-kickoff');
    await expect(welcome.getByRole('heading', {name:'Hi, welcome to References'})).toBeVisible();
    const starter = button(welcome,'Help me shape my idea');
    await expect(starter).toBeVisible();
    await page.screenshot({path:path.join(reports,'welcome.png'), animations:'disabled'});
    const composer = project().locator('.flower-composer textarea');
    await starter.click();
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue(/^Ask me two questions/);
    assert.equal(seen.length,0);
    await expandSources('repositories');
    await expect(composer).toHaveValue(/^Ask me two questions/);
    await expect(starter).toHaveCount(0);
    result.checks.push('Manager welcome creates an editable draft without a model request and keeps it through repository setup');
    for (const [name,folder] of [['Studio checkout',checkout],['Docs',docs]]) {
      await mkdir(folder,{recursive:true});
      await button(project(),'Link a code directory').click();
      await input(dialog(),'Name').fill(name);
      await input(dialog(),'Directory path').fill(folder);
      await button(dialog(),'Add directory').click();
      await expect(dialog()).toHaveCount(0);
      await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);
    }
    await expect(composer).toHaveValue(/^Ask me two questions/);
    await composer.fill(`${prompt} @studio`);
    const option = page.getByRole('option',{name:/Studio checkout/});
    await expect(option).toBeVisible();
    await page.screenshot({path:path.join(reports,'repository-mention.png')});
    await option.click();
    await expect(project().locator('.flower-composer-reference-chip[data-repository]')).toHaveAttribute('title',checkout);
    await composer.press('Enter');
    await expect(project().locator('.pr-conversation__head .pr-repository')).toHaveCount(0);
    await expect(project().getByText(answer,{exact:true})).toBeVisible({timeout:15000});
    const referenced = {prompt:true,question:false,reference:true,selected:true,inventory:true};
    assert.deepEqual(seen,[referenced]);
    await page.screenshot({path:path.join(reports,'manager-receipt.png')});
    result.checks.push('Two linked directories, @ mention, scoped thread and exact checkout delivered to a loopback provider in one role turn');
    await project().locator('.pr-role[data-active=true] .pr-new-thread').click();
    await expect(project().locator('.pr-role-start')).toBeVisible();
    await expect(project().locator('.pr-kickoff, .pr-role-start button, .flower-empty-state')).toHaveCount(0);
    await expect(project().locator('.pr-repository')).toHaveCount(0);
    await expect(project().getByText(answer,{exact:true})).toHaveCount(0);
    await expect(composer).toHaveValue('');
    await composer.fill(question);
    await expect(project().locator('[data-flower-primary-action="send"]')).toBeEnabled();
    await composer.press('Enter');
    await expect(project().getByText(clarification,{exact:true})).toBeVisible({timeout:15000});
    await expect(project().locator('.pr-repository')).toHaveCount(0);
    await expect(project().getByText(answer,{exact:true})).toHaveCount(0);
    assert.deepEqual(seen,[referenced,{prompt:false,question:true,reference:false,selected:false,inventory:true}]);
    result.checks.push('Plain first message with two checkouts follows the ordinary role path without carrying a previous selection');
    const mainRole = project().locator('.pr-role-button').filter({hasText:'Manager Redi'});
    const conversations = mainRole.or(project().locator('.pr-thread > .pr-work'));
    await expect(conversations).toHaveCount(2);
    const activeChat = project().locator('.pr-thread:has([aria-current])');
    await activeChat.hover();
    await button(activeChat,'Conversation options').click();
    await page.getByText('Archive on this device',{exact:true}).click({timeout:5000});
    await expect(conversations).toHaveCount(1);
    await expect(project().getByText(clarification,{exact:true})).toBeVisible();
    await button(project(),'Archived on this device · 1').click();
    await activeChat.hover();
    await button(activeChat,'Conversation options').click();
    await page.getByText('Restore',{exact:true}).click();
    await expect(conversations).toHaveCount(2);
    await expect(activeChat).toHaveAttribute('data-archived','false');
    assert.equal(seen.length,2);
    result.checks.push('Archived and restored a just-completed chat locally without losing the transcript or sending another turn');
    await activeChat.hover();
    await button(activeChat,'Conversation options').click();
    await page.getByText('Rename',{exact:true}).click();
    await input(dialog(),'Name').fill('Booking rules');
    await button(dialog(),'Save').click();
    await expect(dialog()).toHaveCount(0);
    await expect(activeChat).toContainText('Booking rules');
    await activeChat.hover();
    await button(activeChat,'Conversation options').click();
    await page.getByText('Pin',{exact:true}).click();
    await expect(project().locator('.pr-thread > .pr-work').first()).toContainText('Booking rules');
    await expect(activeChat).toHaveAttribute('data-pinned','true');
    result.checks.push('Renamed the canonical project thread and pinned it under its role without a model turn');
    const inactiveConversation = mainRole;
    const activeChatRow = project().locator('.pr-thread > .pr-work').filter({hasText:'Booking rules'});
    await inactiveConversation.click();
    await expect(project().getByText(answer,{exact:true})).toBeVisible();
    await expect(project().getByText(clarification,{exact:true})).toHaveCount(0);
    await expect(project().locator('.pr-conversation__head .pr-repository')).toHaveCount(0);
    const checkSwitch = async (targetRow, message, split) => {
      const frames = await targetRow.evaluate(async (target, {expected, split}) => {
        const document = target.ownerDocument;
        const transcript = document.querySelector('.pr-conversation .flower-chat-transcript');
        const composer = document.querySelector('.pr-conversation textarea');
        const tree = target.closest('.pr-tree');
        const branch = target.closest('.pr-role');
        const stationary = [tree,branch];
        if (split) {
          const panel = document.querySelector('.pr-panel-body:not([hidden])');
          stationary.push(panel, panel.querySelector('.pr-inventory'));
        }
        const geometry = () => [...stationary,target,composer,transcript].flatMap(element => {
          const rect = element.getBoundingClientRect();
          return [rect.left,rect.top,rect.width,rect.height];
        });
        const workspace = target.closest('.pr-page');
        let detached = false;
        const observer = new document.defaultView.MutationObserver(records => {
          if (records.some(record => Array.from(record.removedNodes).some(node => node.contains(workspace)))) detached = true;
        });
        observer.observe(document.documentElement,{subtree:true,childList:true});
        const before = geometry();
        const frames = [];
        target.click();
        const opacity = () => stationary.map(element => document.defaultView.getComputedStyle(element).opacity);
        for (let frame = 0; frame < 16; frame++) {
          await new Promise(resolve => document.defaultView.requestAnimationFrame(resolve));
          const solid = stationary.every(element => element.isConnected) && opacity().every(value => value === '1');
          const stable = geometry().every((value,index) => Math.abs(value - before[index]) <= 1);
          frames.push({solid,stable,...(!solid || !stable ? {opacity:opacity(),delta:geometry().map((value,index) => value-before[index])} : {}),selected:target.hasAttribute('aria-current'),retained:transcript.isConnected && composer.isConnected,
            busy:transcript.hasAttribute('aria-busy'),visible:transcript.innerText.includes(expected),height:document.querySelector('.pr-conversation__head').offsetHeight});
        }
        observer.disconnect();
        if (detached) throw new Error('Conversation switch detached the entire Project workspace');
        return frames;
      },{expected:message,split});
      assert.ok(frames.every(frame => frame.solid && frame.stable && frame.selected && frame.retained && !frame.busy && frame.visible && frame.height === frames[0].height),JSON.stringify(frames));
    };
    await checkSwitch(activeChatRow,clarification,false);
    result.checks.push('Returned to the pinned conversation across 16 frames with a solid, stationary sidebar and answer visible without remounting');
    await expect(project().getByText(clarification,{exact:true})).toBeVisible();
    await expect(project().getByText(answer,{exact:true})).toHaveCount(0);
    await expect(project().locator('.pr-repository')).toHaveCount(0);
    await page.screenshot({path:path.join(reports,'manager-history.png')});
    await shortcut('Materials');
    await project().evaluate(async root => Promise.all(root.getAnimations({subtree:true}).filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished.catch(() => {}))));
    await checkSwitch(mainRole,answer,true);
    await checkSwitch(activeChatRow,clarification,true);
    await button(project(),'Hide project tabs').click();
    assert.equal(seen.length,2);
    result.checks.push('Repeated 16-frame switches in both directions with the Materials panel retained and fully visible');
    result.checks.push('Switching between both conversations restores their messages without treating a mention as a conversation repository');
    await composer.fill(followupPrompt);
    await expect(project().locator('[data-flower-primary-action="send"]')).toBeEnabled();
    await composer.press('Enter');
    const decision = project().locator('.pr-transcript .flower-decision-surface');
    await expect(project().locator('.pr-composer .flower-decision-surface')).toHaveCount(0);
    const working = project().locator('.flower-model-status-indicator');
    const summary = project().locator('.flower-turn-summary-button').last();
    const position = decision.locator('.flower-input-request-navigation-count');
    await expect(position).toHaveText('1 / 3',{timeout:15000});
    await expect(working).toHaveCount(0);
    await expect(summary).toBeVisible();
    await expect(summary).toHaveAttribute('aria-expanded','true');
    await summary.click();
    await expect(summary).toHaveAttribute('aria-expanded','false');
    await decision.getByText('Use a separate directory').click();
    await expect(position).toHaveText('2 / 3');
    await button(decision,'Previous question').click();
    await expect(decision.getByRole('radio')).toBeChecked();
    const manual = button(decision,'Enter a path');
    await expect(project().locator('[data-flower-composer-motion]')).toHaveCount(0);
    const initialComposer = await composer.boundingBox();
    await composer.fill('Keep drafting during a native decision');
    await manual.click();
    const editor = decision.getByRole('textbox');
    await expect(editor).toBeFocused();
    await editor.fill(folder);
    await expect(decision.getByRole('radio')).not.toBeChecked();
    await expect(decision.locator('.flower-input-request-choice-selected')).toHaveCount(0);
    await expect(composer).toHaveValue('Keep drafting during a native decision');
    await composer.press('Enter');
    const queued=project().locator('[data-flower-queued-turn-dock-id]');
    await expect(queued).toContainText('Keep drafting during a native decision');
    await expect(editor).toHaveValue(folder);
    await expect(decision.locator('.flower-input-request-submit')).toBeDisabled();
    await expect(queued.locator('.flower-queued-turn-send')).toHaveCount(0);
    await queued.locator('[data-flower-queued-turn-delete]').click();
    await expect(queued).toHaveCount(0);
    assert.equal(channelRequests,1);
    result.checks.push('Ordinary chat queued and withdrawn without consuming or replacing the partially answered native request');
    assert.equal((await composer.boundingBox()).width, initialComposer.width);
    await page.screenshot({path:path.join(reports,'manager-inline-answer.png'), animations:'disabled'});
    await editor.press('Enter');
    await expect(position).toHaveText('2 / 3');
    await decision.getByText(audience,{exact:true}).click();
    await expect(position).toHaveText('3 / 3');
    await expect(decision).toContainText(channelQuestion);
    assert.equal(channelRequests,1);
    await editor.fill(channelAnswer);
    await page.screenshot({path:path.join(reports,'manager-question.png')});
    await button(project(),'Worker status').click();
    const waitingRow=activePanel().locator('.pr-request-link');
    await expect(waitingRow).toContainText('New directory');
    await waitingRow.click();
    const pending=activePanel().locator('.flower-input-request-surface');
    await expect(pending).toContainText(channelQuestion);
    await expect(pending.getByRole('textbox')).toHaveValue(channelAnswer);
    await expect(project().locator('.flower-input-request-surface')).toHaveCount(1);
    await page.screenshot({path:path.join(reports,'worker-reply.png'),animations:'disabled'});
    await button(activePanel(),'Workers').click();
    await expect(editor).toHaveValue(channelAnswer);
    await waitingRow.click();
    await activePanel().locator('.flower-input-request-submit').click();
    result.checks.push('Pending row opens and answers the original native request in detail with the draft retained across return');
    const alignment = await working.evaluate(async indicator => {
      const panel = indicator.closest('.pr-composer');
      const samples = [];
      do {
        const composer = panel.querySelector('.flower-composer');
        const status = indicator.getBoundingClientRect();
        const input = composer.getBoundingClientRect();
        const motion = composer.dataset.flowerComposerMotion;
        samples.push({ offset: input.left - status.left, gap: input.top - status.bottom, motion });
        if (!motion && samples.length >= 2) break;
        await new Promise(resolve => globalThis.requestAnimationFrame(resolve));
      } while (samples.length < 60);
      return samples;
    });
    await expect.poll(() => receivedChannel,{timeout:15000}).toBe(true);
    await expect(decision).toHaveCount(0);
    await expect(working).toBeVisible();
    assert.ok(alignment.every(({offset, gap}) => Math.abs(offset) <= 1 && gap >= 0), JSON.stringify(alignment));
    assert.ok(!alignment.at(-1).motion);
    await page.screenshot({path:path.join(reports,'manager-progress.png')});
    finishTurn.resolve();
    const response = project().locator('[data-flower-input-response]');
    const final = project().getByText(confirmation,{exact:true});
    await expect(final).toBeVisible({timeout:15000});
    await expect(working).toHaveCount(0);
    await expect(summary).toHaveAttribute('aria-expanded','false');
    await expect(response).toHaveCount(1);
    await expect(activePanel().locator('.pr-worker-list')).toBeVisible();
    await button(project(),'Worker status').click();
    await expect(response.locator('dd')).toHaveText([folder,audience,channelAnswer]);
    result.checks.push('Manager answers three questions with automatic advance, backtracking and inline editing, then confirms one complete tool response');
    const answerBounds = await response.boundingBox();
    assert.ok(answerBounds.y + answerBounds.height <= (await final.boundingBox()).y);
    await page.screenshot({path:path.join(reports,'manager-confirmed.png')});
    await summary.click();
    await expect(project().locator('[data-flower-message-status="complete"] [data-flower-input-response]')).toHaveCount(1);
    await expect(response).toHaveCount(1);
    assert.equal(channelRequests,2);
    result.checks.push('Role question replaces progress, the submitted answer resumes one aligned turn and stays before the final reply with the process folded or expanded');
    await project().locator('.pr-role[data-active=true] .pr-new-thread').click();
    await expect(project().locator('.pr-role-start')).toBeVisible();
    await composer.fill(locationPrompt);
    await composer.press('Enter');
    const card=project().locator('.pr-transcript .pr-question');
    await expect(card).toBeVisible({timeout:15000});
    await card.getByText('Write an answer').click();
    await card.getByRole('textbox').fill('calculator-standalone');
    await button(card,'Next').click();
    await composer.fill(weatherPrompt);
    await composer.press('Enter');
    await expect(project().getByText('Changsha is sunny.',{exact:true})).toBeVisible({timeout:15000});
    assert.equal(delivered,0);
    await composer.fill('Keep this chat draft');
    await button(project(),'Worker status').click();
    const mirror=activePanel().locator('.pr-question');
    await expect(mirror).toContainText('2 / 2');
    await button(mirror,'Previous').click();
    await expect(mirror.getByRole('textbox')).toHaveValue('calculator-standalone');
    await button(mirror,'Next').click();
    await mirror.getByText('Empty directory').click();
    await page.screenshot({path:path.join(reports,'project-question.png')});
    await button(mirror,'Submit answers').click();
    await expect(card).toContainText('Answered',{timeout:15000});
    await expect(project().getByText('Location received.',{exact:true})).toBeVisible({timeout:15000});
    await expect(composer).toHaveValue('Keep this chat draft');
    assert.equal(delivered,1);
    await button(project(),'Worker status').click();
    result.checks.push('Asynchronous project question, independent weather turn, mirrored draft, one original-thread receipt');
    await project().locator('.pr-role[data-active=true] .pr-new-thread').click();
    await expect(project().locator('.pr-role-start')).toBeVisible();
    await composer.fill(development);
    const submit = project().locator('[data-flower-primary-action="send"]');
    await project().evaluate(root => Promise.all(root.getAnimations({subtree:true}).filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation=>animation.finished.catch(()=>{}))));
    const initialSend = await submit.boundingBox();
    await submit.click();
    await expect(project().getByText(development,{exact:true}).first()).toBeVisible({timeout:15000});
    await expect.poll(() => prepared,{timeout:15000}).toBe(1);
    await expect.poll(() => reviewed,{timeout:15000}).toBe(true);
    const review = project().getByRole('region',{name:'Review this change'});
    await expect(review).toContainText('Docs');
    await expect(review.getByRole('alert')).toContainText('Git checkout');
    await expect(button(review,'Allow once')).toHaveCount(0);
    await composer.fill('Draft to keep');
    await expect(submit).toBeVisible();
    const reviewSend = await submit.boundingBox();
    assert.ok(Math.abs(initialSend.x - reviewSend.x) <= 1, 'Send moved horizontally between welcome and review');
    await expect(project().locator('.pr-role-start, .pr-kickoff')).toHaveCount(0);
    await expect(page.locator('.flower-context-heading')).not.toBeVisible();
    await page.screenshot({path:path.join(reports,'delivery-blocked.png')});
    await button(review,'Decline').click();
    await expect(review).toHaveCount(0);
    await expect(composer).toHaveValue('Draft to keep');
    await expect(conversations).toHaveCount(4);
    await expect(project().locator('.pr-thread .pr-status, .pr-branches summary')).toHaveCount(0);
    result.checks.push('Real role proposal, uncommitted directory blocked, declined without dispatch or draft loss');
    result.coordination = coordination;
    await createProject('Coordination');
    const beforeOpening = seen.length;
    for (const member of team) {
      await button(project(),'Add role').click();
      await input(dialog(),'Name').fill(member.name);
      await input(dialog(),'SOUL.md').fill(member.profile);
      const greeting = 'How shall we coordinate ' + member.name + ' work?';
      await input(dialog(),'Opening message').fill(greeting);
      await expect(dialog().getByRole('combobox',{name:'Worker agent'})).toContainText('Redi Worker');
      await button(dialog(),'Add role').click();
      await expect(dialog()).toHaveCount(0);
      const role = project().locator('.pr-role-button').filter({hasText:member.name});
      await role.click();
      const start = project().locator('.pr-role-start');
      await expect(start).toContainText(greeting);
      await expect(start).not.toContainText(member.profile);
      await expect(project().locator('.flower-empty-state, .flower-thread-empty, .flower-new-working-directory')).toHaveCount(0);
      await expect(composer).toHaveValue('');
      await expect(project().locator('.pr-thread > .pr-work')).toHaveCount(0);
    }
    assert.equal(seen.length, beforeOpening);
    await page.screenshot({path:path.join(reports,'specialist-opening.png'), animations:'disabled'});
    result.checks.push('Switching specialists shows only their saved opening, without a model turn, history entry or checkout prompt');
    await project().locator('.pr-role-button').filter({hasText:'Manager Redi'}).click();
    const enable = async () => {
      const trigger = project().locator('button.flower-permission-trigger:visible');
      await expect(trigger).toBeEnabled();
      if (await trigger.getAttribute('data-permission-type') !== 'full_access') {
        await trigger.click();
        await page.locator('.flower-permission-menu-item[data-permission-type="full_access"]').click();
      }
      await expect(trigger).toHaveAttribute('data-permission-type','full_access');
    };
    await enable();
    await composer.fill(release+' PRIVATE_MANAGER_INPUT');
    await composer.press('Enter');
    const header = project().locator('.pr-conversation__head');
    const inspectRelease=async()=>{
      const back=button(activePanel(),'Workers');
      if (await back.isVisible()) await back.click();
      else await button(header,'Worker status').click();
      await activePanel().getByText(release,{exact:true}).click({timeout:35000});
    };
    await expect(header.locator('.pr-criteria-toggle')).toHaveCount(0);
    await expect(header.locator('.pr-repository, .pr-criteria, .pr-status')).toHaveCount(0);
    await inspectRelease();
    const panel = project().getByRole('tabpanel');
    await expect(button(panel,'Subtasks · 2')).toBeVisible({timeout:35000});
    await expect(conversations).toHaveCount(1);
    await expect(mainRole).toHaveAttribute('aria-current','true');
    await expect(project().locator('.pr-branches summary')).toHaveCount(0);
    await button(panel,'Subtasks · 2').click();
    const children = panel.locator('.pr-children button');
    await expect.poll(() => coordination.workers.length,{timeout:30000}).toBe(2);
    await expect(children.locator('[data-state=running]')).toHaveCount(2,{timeout:30000});
    await children.filter({hasText:team[0].goal}).click();
    await expect(mainRole).toHaveAttribute('aria-current','true');
    await expect(panel.getByRole('img',{name:'Redi Worker',exact:true})).toBeVisible();
    const branches = project().locator('.pr-worker-tree .pr-inspect');
    await expect(branches).toHaveCount(2);
    const runningMarks = project().locator('.pr-worker-tree .pr-running, .pr-runs .pr-running');
    await expect(runningMarks).toHaveCount(3);
    const movement = await runningMarks.evaluateAll(async marks => {
      const sample = () => marks.map(mark => Array.from(mark.children,child => child.ownerDocument.defaultView.getComputedStyle(child).transform).join(' '));
      const start = sample();
      await new Promise(resolve => setTimeout(resolve,160));
      return sample().map((value,index) => value !== start[index]);
    });
    assert.deepEqual(movement,[true,true,true]);
    await button(panel,'Workers').click();
    await expect(panel.locator('.pr-worker-entry')).toHaveCount(3);
    await expect(panel.locator('.pr-worker-entry .pr-running')).toHaveCount(2);
    for (const member of team) {
      const row=panel.locator('.pr-worker-entry').filter({hasText:member.goal});
      await expect(row).toHaveAccessibleDescription(new RegExp(member.name));
      await expect(row.locator('small')).toHaveCount(0);
      await expect(row.locator('.pr-worker-phase[data-state="running"]')).toBeVisible();
    }
    await page.screenshot({path:path.join(reports,'worker-status.png'),animations:'disabled'});
    await expect(conversations).not.toContainText(team[0].goal);
    const originalChat = await conversations.innerText();
    for (const person of [team[1],team[0]]) {
      const inspect = branches.filter({hasText:person.goal});
      await inspect.click();
      await expect(inspect).toHaveAttribute('aria-pressed','true');
      await expect(panel.getByRole('heading',{name:person.goal,exact:true})).toBeVisible();
      await expect(panel.getByText('Waiting for the first output')).toBeVisible();
      await expect(panel.getByRole('button',{name:'Stop',exact:true})).toBeVisible();
      await expect(conversations).toHaveText(originalChat);
      await expect(mainRole).toHaveAttribute('aria-current','true');
    }
    await panel.getByText('Run details',{exact:true}).click();
    await expect(panel.locator('.pr-run-model')).toHaveText('local/studio');
    await expect(panel.locator('.pr-run-input strong')).toHaveText('Confirm the result');
    await panel.getByText('Run details',{exact:true}).click();
    result.checks.push('Inspected two parallel Redi Workers from their own child rows without changing the selected conversation');
    const transcript = project().locator('.pr-conversation .pr-transcript');
    await expect(transcript).toContainText('PRIVATE_MANAGER_INPUT');
    await expect(transcript).not.toContainText('Manager Redi → '+team[0].goal);
    await expect(transcript).not.toContainText(coordination.roles.Planner.item);
    await expect(transcript).not.toContainText('repository_id');
    await expect(panel.getByText(/PID \d+/)).toHaveCount(0);
    const idleRequests = coordination.requests;
    await page.waitForTimeout(1400);
    assert.equal(coordination.requests,idleRequests);
    await page.screenshot({path:path.join(reports,'native-workers.png'),animations:'disabled'});
    releaseWorkers.resolve();
    await expect(panel.locator('.pr-output')).toContainText(team[0].report,{timeout:30000});
    await expect.poll(() => coordination.reports.length,{timeout:30000}).toBe(2);
    await expect(runningMarks).toHaveCount(0,{timeout:15000});
    await expect(branches).toHaveCount(2);
    await expect(project().locator('.pr-worker-tree .pr-stop,.pr-thread .pr-work-title [role=img]')).toHaveCount(0);
    await expect(project().locator('.pr-worker-row[data-state=review]')).toHaveCount(2);
    await page.screenshot({path:path.join(reports,'worker-results.png')});
    result.checks.push('Two live Worker rows and details animate, then settle in place with distinct review and acceptance states');
    await button(panel,'Parent task · '+release).click();
    await button(panel,'Subtasks · 2').click();
    await expect(children.locator('[data-state=review]')).toHaveCount(2,{timeout:30000});
    await page.screenshot({path:path.join(reports,'group.png'),animations:'disabled'});
    await children.filter({hasText:team[0].goal}).click();
    await button(panel,'Acceptance criteria').click();
    await expect(panel).toContainText(team[0].report);
    await expect(panel).not.toContainText(team[1].report);
    await button(panel,'Parent task · '+release).click();
    await button(panel,'Continue in a new conversation').click();
    await enable();
    await composer.fill(approve);
    await composer.press('Enter');
    await expect(conversations).toHaveCount(2,{timeout:35000});
    await expect(project().locator('.pr-thread [aria-current] .pr-status')).toHaveCount(0);
    await inspectRelease();
    await expect(panel.locator('.pr-meta .pr-status')).toHaveAttribute('data-state','verified',{timeout:35000});
    await expect(header.locator('.pr-meta .pr-status')).toHaveCount(0);
    await button(panel,'Subtasks · 2').click();
    await expect(children.locator('[data-state=verified]')).toHaveCount(2);
    await expect(children.first()).toBeVisible();
    await button(panel,'Acceptance evidence').click();
    await expect(panel.getByText('API and notes agree on deduplication',{exact:true})).toBeVisible();
    await page.screenshot({path:path.join(reports,'group-verified.png'),animations:'disabled'});
    await project().getByRole('radio',{name:'Features'}).click();
    await project().locator('.pr-feature-nav button').filter({hasText:/^Work/}).click();
    await expect(project().locator('.pr-work-record .pr-status[data-state=verified]')).toHaveCount(3);
    await page.screenshot({path:path.join(reports,'work-register.png'),animations:'disabled'});
    const roleFilter = project().getByRole('combobox',{name:'All roles'});
    await roleFilter.click();
    await page.getByRole('option',{name:'Planner',exact:true}).click();
    await expect(project().locator('.pr-work-record')).toHaveCount(1);
    await expect(project().locator('.pr-work-record')).toContainText(team[0].goal);
    await project().getByRole('combobox',{name:'All statuses'}).click();
    await page.getByRole('option',{name:'Verified',exact:true}).click();
    await expect(project().locator('.pr-work-record')).toHaveCount(1);
    await project().getByRole('radio',{name:'Roles'}).click();
    await expect(conversations).toHaveCount(2);
    await inspectRelease();
    const evidence = button(panel,'Acceptance evidence');
    if (await evidence.getAttribute('aria-expanded') !== 'true') await evidence.click();
    await expect(panel.getByText('API and notes agree on deduplication',{exact:true})).toBeVisible();
    result.checks.push('Only the two user conversations appear under their role; all three accepted assignments stay accessible in Work');
    assert.deepEqual([...coordination.workers].sort(),['Editor','Planner']);
    assert.notEqual(coordination.roles.Editor.run,coordination.roles.Planner.run);
    result.checks.push('Two new roles delegate concurrently to Redi by default, no CLI PID, no coordinator polling while inspecting, independent retained outputs and acknowledgments');
    assert.deepEqual([...coordination.reports].sort(),['Editor','Planner']);
    assert.equal(new Set([coordination.parent,...Object.values(coordination.items)]).size,3);
    assert.equal(coordination.mixed,undefined);
    assert.deepEqual(coordination.calls,['open','Planner','Editor','work','verify-Planner','verify-Editor','verify-release']);
    result.checks.push('Two distinct specialist roles, independent reports, exact parent and child navigation, review in a new manager conversation and explicit combined acceptance');
    await expect(transcript.locator('.pr-handoff')).toHaveCount(0);
    await createProject('Navigation');
    await enable();
    await composer.fill(dispatchPrompt);
    await composer.press('Enter');
    const cards = transcript.locator('.pr-handoff');
    await expect(transcript).toContainText('Both navigation checks were delegated.',{timeout:35000});
    await expect(cards).toHaveCount(2,{timeout:15000});
    await expect(transcript.locator('.pr-handoffs')).toHaveCount(1);
    await expect(cards.locator('.pr-running')).toHaveCount(2);
    await expect(panel).toHaveCount(0);
    await composer.fill('Draft beside the execution');
    for (const [index, check] of dispatches.entries()) {
      await expect(cards.nth(index)).toContainText(check.goal);
      await cards.nth(index).click();
      await expect(panel.getByRole('heading',{name:check.goal,exact:true})).toBeVisible();
      await expect(cards.nth(index)).toHaveAttribute('aria-pressed','true');
      await expect(composer).toHaveValue('Draft beside the execution');
    }
    await page.screenshot({path:path.join(reports,'handoffs-live.png'),animations:'disabled'});
    finishDispatch.resolve();
    await expect(panel).toContainText(dispatches[1].report,{timeout:20000});
    await expect(transcript.locator('.pr-handoff[data-state=completed]')).toHaveCount(2,{timeout:20000});
    await cards.first().click();
    await expect(panel).toContainText(dispatches[0].report);
    await expect(panel).not.toContainText(dispatches[1].report);
    await expect(project().locator('.pr-worker-tree .pr-running')).toHaveCount(0,{timeout:15000});
    await expect.poll(() => receipts.size,{timeout:15000}).toBe(2);
    await expect(transcript).toContainText(dispatches[0].report);
    await expect(composer).toHaveValue('Draft beside the execution');
    await expect(cards).toHaveCount(2);
    await page.screenshot({path:path.join(reports,'handoffs-completed.png'),animations:'disabled'});
    await button(panel,'Continue in a new conversation').click();
    await expect(cards).toHaveCount(0);
    const continuation = transcript.locator('.pr-role-start .pr-work-link');
    await expect(continuation).toHaveCount(1);
    await expect(continuation).toContainText(dispatches[0].goal);
    await expect(continuation).not.toContainText(dispatches[1].goal);
    await mainRole.click();
    await expect(cards).toHaveCount(2);
    await expect(composer).toHaveValue('Draft beside the execution');
    await cards.last().click();
    await expect(panel).toContainText(dispatches[1].report);
    result.checks.push('Two direct Worker starts in one turn: in-place completion, exact outputs, stable draft and no cards for unrelated specialist turns');
  } finally {
    finishDispatch.resolve();
    finishTurn.resolve();
    releaseWorkers.resolve();
    await new Promise(resolve => provider.close(resolve));
  }
}
async function waitForDialog() {
  await dialog().evaluate(async element => Promise.all(element.getAnimations({subtree:true}).filter(animation=>Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation=>animation.finished.catch(()=>{}))));
}
async function captureDialog(name) {
  await waitForDialog();
  await page.screenshot({path:path.join(reports,`${name}.png`)});
}
async function visitExtensionSettings(tab) {
  await button(dialog(),'Manage environment extensions').click();
  const settings = page.getByTestId('flower-extensions');
  await expect(settings.getByRole('tabpanel')).toHaveAttribute('id',new RegExp(`-${tab}-panel$`));
  await page.locator('.redeven-env-settings-dialog-close').click();
  await expect(page.getByRole('dialog',{name:'Project extensions'})).toBeVisible();
}
async function checkSQLite() {
  const file = path.join(checkout,'studio #1.sqlite');
  const database = new DatabaseSync(file);
  try { database.exec('CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT); INSERT INTO books VALUES (1, \'Demo\')'); }
  finally { database.close(); }
  const bytes = await readFile(file);
  await button(project(),'Database').click();
  await dialog().locator('input[type=password]').fill('temporary-example');
  await dialog().getByRole('combobox').click();
  await page.getByRole('option',{name:'SQLite',exact:true}).click();
  await expect(dialog().locator('input[type=password]')).toHaveCount(0);
  const selected = input(dialog(),'SQLite file');
  await selected.fill(path.join(checkout,'brief.md'));
  await button(dialog(),'Verify and connect').click();
  await expect(dialog().getByRole('alert')).toContainText('SQLite');
  await button(dialog(),'Choose a host file').click();
  const picker = page.getByRole('dialog',{name:'Choose a host file'});
  await picker.getByText('studio',{exact:true}).dblclick();
  await picker.getByText(path.basename(file),{exact:true}).click();
  await button(picker,'Confirm').click();
  await expect(selected).toHaveValue(file);
  await expect(dialog().getByRole('alert')).toHaveCount(0);
  await expect(picker).toHaveCount(0);
  await captureDialog('sqlite');
  await button(dialog(),'Verify and connect').click();
  await expect(project().getByText(path.basename(file),{exact:true})).toBeVisible();
  const manage = button(project(),'Manage connection');
  await manage.click();
  await button(dialog(),'Verify again').click();
  await expect(dialog().getByRole('status')).toContainText('Connection verified');
  await button(dialog(),'Delete connection').click();
  await expect(dialog()).toContainText('original file');
  await button(dialog(),'Delete connection').click();
  await expect(manage).toHaveCount(0);
  assert.deepEqual(await readFile(file),bytes);
  assert.deepEqual((await readdir(checkout)).filter(name=>name.startsWith(path.basename(file))),[path.basename(file)]);
  result.checks.push('SQLite rejected a text file, linked from the device picker, reverified and removed with original bytes intact and no sidecars');
}
async function checkConnections() {
  const ports = process.env.REDEVEN_TEST_DATABASE_PORTS.split(',');
  const secret = (await readFile(path.join(process.env.FLOEGENCE_TEST_RUN_DIR,'connection-fixtures','password'),'utf8')).trim();
  const [sshPort,fingerprint] = (await readFile(path.join(process.env.FLOEGENCE_TEST_RUN_DIR,'connection-fixtures','ssh-address'),'utf8')).trim().split(' ');
  const manage = button(project(),'Manage connection');
  await page.screenshot({path:path.join(reports,'infrastructure.png')});
  await button(project(),'Cloud account').click();
  await captureDialog('cloud');
  await dialog().locator('input[type=password]').first().fill('placeholder');
  for (const provider of ['Alibaba Cloud','Tencent Cloud','Microsoft Azure','Google Cloud','Cloudflare','AWS']) {
    await button(dialog(),provider).click();
    await expect(button(dialog(),provider)).toHaveAttribute('aria-pressed','true');
    await expect(button(dialog(),'Verify and connect')).toBeDisabled();
    if (provider==='Google Cloud') await expect(dialog().locator('input[type=file]')).toHaveCount(1);
    else await expect(dialog().locator('input[type=password]').first()).toHaveValue('');
  }
  result.checks.push('Six provider forms and clearing sensitive input on provider switch');
  await page.keyboard.press('Escape');
  await button(project(),'SSH server').click();
  await dialog().locator('input[type=file]').setInputFiles({name:'config',mimeType:'text/plain',buffer:Buffer.from('Host studio\n  HostName app.example.org\n  User deploy\n  Port 2222\nHost development\n  HostName dev.example.org\n  User demo')});
  await expect(input(dialog(),'Host or IP')).toHaveValue('app.example.org');
  await expect(input(dialog(),'Username')).toHaveValue('deploy');
  await captureDialog('ssh');
  await dialog().getByRole('combobox',{name:'Import SSH config'}).click();
  await page.getByRole('option',{name:/dev.example.org/}).click();
  await expect(input(dialog(),'Username')).toHaveValue('demo');
  await expect(input(dialog(),'Port')).toHaveValue('22');
  await page.keyboard.press('Escape');
  result.checks.push('SSH config file import, explicit alias selection and default port');
  for (const [index,driver] of ['postgres','mysql','redis'].entries()) {
    await button(project(),'Database').click();
    await button(dialog(),'Paste connection URI').click();
    const user = driver === 'redis' ? 'default' : 'fixture';
    const database = driver === 'postgres' ? 'postgres' : driver === 'redis' ? '1' : '';
    await dialog().getByLabel('Paste connection URI',{exact:true}).fill(`${driver}://${user}:placeholder@127.0.0.1:${ports[index]}/${database}`);
    await button(dialog(),'Fill in details').click();
    await expect(input(dialog(),'Port')).toHaveValue(ports[index]);
    await dialog().getByRole('checkbox').check();
    await input(dialog(),'Name').fill(`Studio ${driver}`);
    const connect = button(dialog(),'Verify and connect');
    if (driver==='redis') {
      await connect.click();
      await expect(dialog().getByRole('alert')).toBeVisible();
      await expect(manage).toHaveCount(0);
      await expect(input(dialog(),'Name')).toHaveValue('Studio redis');
    }
    await dialog().locator('input[type=password]').fill(secret);
    if (driver==='postgres') await captureDialog('postgres');
    await connect.click();
    await expect(manage).toBeVisible({timeout:16000});
    await expect(project()).not.toContainText('placeholder');
    assert.equal((await project().innerText()).includes(secret),false);
    await manage.click();
    await button(dialog(),'Verify again').click();
    await expect(dialog().getByRole('status')).toContainText('Connection verified');
    await button(dialog(),'Delete connection').click();
    await button(dialog(),'Delete connection').click();
    await expect(manage).toHaveCount(0);
    result.checks.push(`${driver}: verified, reopened with encrypted credentials, reverified and deleted`);
  }
  await button(project(),'SSH server').click();
  await button(dialog(),'Paste SSH config').click();
  await dialog().getByRole('textbox',{name:'Paste SSH config'}).fill(`Host studio-shell\n HostName 127.0.0.1\n User fixture\n Port ${sshPort}`);
  await button(dialog(),'Fill in details').click();
  await dialog().locator('input[type=password]').fill(secret);
  await button(dialog(),'Verify and connect').click();
  await expect(dialog().locator('code')).toHaveText(fingerprint);
  await expect(manage).toHaveCount(0);
  await captureDialog('fingerprint');
  await button(dialog(),'Trust and connect').click();
  await expect(manage).toBeVisible();
  await expect(activePanel().locator('.pr-asset strong')).toHaveCount(2);
  await expect(project().getByText('studio-shell',{exact:true})).toBeVisible();
  await page.screenshot({path:path.join(reports,'linked.png')});
  result.checks.push('SSH paste, real handshake, exact host fingerprint, consent and login');
}
async function createProject(name) {
  await button(project(), 'New project').click();
  await input(dialog(), 'Name').fill(name);
  await button(dialog(), 'New project').click();
  await expect(project().getByRole('combobox', { name: 'Projects', exact: true })).toContainText(name);
  await expect(project().locator('.pr-role').first()).toBeVisible();
}
async function save() {
  await button(dialog(), 'Save').click();
  await expect(dialog()).toHaveCount(0);
}
async function terminal() {
  await shortcut('Terminal');
  await expect(button(activePanel(), 'Add directory')).toBeVisible({timeout:15000});
  await expect(project()).not.toContainText('RPC transport');
}
async function checkTerminalCatalog(panel, groups, sessions, views) {
  const drawer = panel.getByTestId('terminal-session-drawer-open');
  const overlay = await drawer.isVisible();
  if (overlay) {
    await expect.poll(() => drawer.evaluate(button => {
      const toolbar = button.closest('.terminal-workspace-toolbar');
      const inset = button.getBoundingClientRect().left - toolbar.getBoundingClientRect().left;
      return inset - parseFloat(toolbar.ownerDocument.defaultView.getComputedStyle(toolbar).paddingLeft);
    })).toBe(0);
    await drawer.click();
  }
  const catalog = overlay ? page.getByRole('dialog').filter({has:page.locator('[data-terminal-group-header]')}) : panel;
  await expect(catalog.locator('[data-terminal-group-header]')).toHaveCount(groups);
  await expect(catalog.locator('[data-terminal-session-id]:visible')).toHaveCount(sessions);
  if (views !== undefined) {
    const rows = catalog.locator('[data-terminal-view-id]');
    await expect(rows).toHaveCount(views);
    if (views) await expect(rows).toHaveAttribute('aria-pressed', 'true');
  }
  if (overlay) {
    await page.keyboard.press('Escape');
    await expect(catalog).toBeHidden();
  }
}
async function checkProjectSplits(panel, originalId, expectedDirectory) {
  const divider = project().locator('.pr-panel-resize');
  await divider.press('End');
  const panes = panel.locator('[data-floe-split-pane]:visible:has([data-terminal-runtime-session])');
  const original = panel.locator('[data-floe-split-pane="' + originalId + '"]');
  const menu = name => page.getByRole('menuitem', { name, exact: true });
  const identities = new Set([originalId]);
  for (const direction of ['left', 'above', 'below', 'right']) {
    await original.locator('.redeven-terminal-surface').click({ button: 'right' });
    await menu('Split pane').hover();
    await menu('Split ' + direction).click();
    await expect(panes).toHaveCount(2);
    const fresh = panel.locator('[data-floe-split-pane]:visible:has([data-terminal-runtime-session]):not([data-floe-split-pane="' + originalId + '"])');
    const id = await fresh.getAttribute('data-floe-split-pane');
    assert.ok(id && !identities.has(id));
    identities.add(id);
    const a = await original.boundingBox(), b = await fresh.boundingBox();
    if (direction === 'left' || direction === 'right') {
      assert.equal(a.y, b.y);
      assert.equal(b.x > a.x, direction === 'right');
    } else {
      assert.equal(a.x, b.x);
      assert.equal(b.y > a.y, direction === 'below');
    }
    const shell = fresh.locator('[data-terminal-runtime-session]');
    await expect(shell).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
    await expect(shell.locator('textarea[data-terminal-input-bridge]')).toBeFocused();
    await page.keyboard.insertText('pwd -P > split-' + direction);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await readFile(path.join(checkout, 'split-' + direction), 'utf8').catch(() => '')).trim()).toBe(expectedDirectory);
    await checkTerminalCatalog(panel, 1, 2, 1);
    if (direction === 'right') break;
    await button(fresh, 'Close').click();
    await expect(panes).toHaveCount(1);
    await expect(original).toBeVisible();
    await checkTerminalCatalog(panel, 1, 1, 1);
  }
  await page.screenshot({ path: path.join(reports, 'project-terminal-split.png'), animations: 'disabled' });
  await divider.press('Home');
  const tabs = panel.getByRole('navigation', { name: 'Terminal panes' }).getByRole('button');
  await expect(tabs).toHaveCount(2);
  await tabs.first().click();
  await expect(original).toBeVisible();
  await divider.press('End');
  await expect(panes).toHaveCount(2);
  await expect(tabs).toHaveCount(0);
  result.checks.push('Four project split directions, focus, independent PTYs at the linked directory, close, compact tabs and layout restoration');
}
async function checkClone(panel, folder, count) {
  const dir = path.join(clones,folder);
  const git = (...args) => execFileSync('git',['-C',dir,...args],{encoding:'utf8', env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}}).trim();
  assert.equal(git('remote','get-url','origin'),github);
  const head = git('rev-parse','HEAD');
  assert.equal(head,'7fd1a60b01f91b314f59955a4e4d4e80d8edf11d');
  assert.equal((await readFile(path.join(dir,'README'),'utf8')).trim(),'Hello World!');
  assert.equal(git('status','--porcelain'),'');
  await checkTerminalCatalog(panel,count,count);
  const runtime = panel.locator('[data-terminal-runtime-session]:visible').last();
  await sendTerminalCommand(page, 'pwd -P > terminal-proof; git rev-parse HEAD >> terminal-proof', runtime);
  await expect.poll(async () => (await readFile(path.join(dir,'terminal-proof'),'utf8').catch(() => '')).trim(), {timeout:15000}).toBe(`${await realpath(dir)}\n${head}`);
  assert.equal(git('status','--porcelain'),'?? terminal-proof');
  assert.equal((await readdir(clones)).some(name=>name.startsWith('.redeven-clone-')),false);
  result.checks.push(`${folder}: ${github} ${head}, clean checkout, project PTY verified physical directory and HEAD`);
  await page.screenshot({path:path.join(reports,`${folder}-terminal.png`)});
}
try {
  await mkdir(checkout, { recursive:true });
  if (live) await mkdir(path.join(clones,'existing'),{recursive:true});
  await mkdir(path.join(root, 'state'));
  const skill = path.join(root,'state','local-environment','apps','skills','packages','studio-review');
  await mkdir(skill,{recursive:true});
  await writeFile(path.join(skill,'SKILL.md'),'---\nname: studio-review\ndescription: Review the studio release checklist.\n---\nReview the release notes.\n');
  await symlink(path.join(root, 'state'), state);
  linked = true;
  await writeFile(path.join(checkout, 'brief.md'), 'Project brief');
  const originalPath = process.env.PATH;
  const bin = path.join(root, 'worker-bin');
  await mkdir(bin);
  await writeFile(path.join(bin, 'agy'), `#!/bin/sh
case "$*" in
  --version) echo fixture;;
  models) echo 'native-model Native';;
  *) exit 1;;
esac
`, {mode:0o700});
  // Shell definitions take precedence over a standalone executable on PATH.
  await writeFile(path.join(root,'home','.bashrc'), `echo 'shell startup message'
agy() {
  case "$*" in
    --version) echo fixture;;
    models) echo 'gateway/group/model-v3:fast Gateway model';;
    *) return 1;;
  esac
}
`);
  const previousShellEnv = process.env.SHELL;
  try {
    process.env.SHELL = '/bin/bash';
    process.env.PATH = bin + path.delimiter + originalPath;
    runtime = await startRuntime(root, { accessPassword, stateRoot:state, protocol:engine === 'webkit' ? 'http' : 'https', binary:process.env.REDEVEN_PROJECT_TEST_BINARY });
  } finally {
    process.env.PATH = originalPath;
    if (previousShellEnv === undefined) delete process.env.SHELL;
    else process.env.SHELL = previousShellEnv;
  }
  const downloadsPath = path.join(root,'downloads');
  await mkdir(downloadsPath);
  browser = engine === 'webkit' ? await webkit.launch({headless:true, downloadsPath}) : await chromium.launch({headless:true, downloadsPath,
    args:['--ignore-certificate-errors-spki-list=' + await readTLSServerSPKIHash(runtime.startup.local_ui_url, runtime.authorityCertificatePath)]});
  const context = await browser.newContext({locale:'en-US', acceptDownloads:true, viewport:{width:1440,height:940}});
  const opened = await openEnvPage(context, new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).toString());
  page = opened.page;
  page.setDefaultTimeout(15000);
  const password = page.locator('input[type="password"]');
  await password.fill(accessPassword);
  await password.press('Enter');
  await expect(password).toHaveCount(0);
  await page.getByRole('tab', {name:'Activity',exact:true}).click();
  const activity = page.locator('nav[data-floe-shell-slot="activity-bar"]');
  await button(activity, 'Projects').click();
  await createProject('Studio');
  result.checks.push('Password login and new project');
  await expect(button(project(), 'Link repository')).toBeVisible({timeout:15000});
  const setup = project().locator('.pr-transcript .pr-kickoff');
  await expect(setup.getByRole('heading', {name:'Hi, welcome to Studio'})).toBeVisible();
  await expect(setup.locator('.flower-setup-action').first()).toBeVisible();
  const setupLines = await setup.locator('.flower-setup-action-label').first().evaluate(label => {
    const style = label.ownerDocument.defaultView.getComputedStyle(label);
    return Math.round(label.getBoundingClientRect().height / parseFloat(style.lineHeight));
  });
  assert.equal(setupLines,1);
  await expect(setup.locator('.pr-starter')).toHaveCount(0);
  await expect(project().locator('.pr-sources:visible')).toHaveCount(1);
  await expect(project().locator('.pr-composer .pr-sources')).toHaveCount(0);
  result.checks.push('No model: manager greeting, one set of sources and the real Redi setup action');
  const currentRole = project().locator('.pr-role-button[aria-current]');
  await expect(currentRole).toBeVisible();
  assert.equal(await currentRole.evaluate(element => element.ownerDocument.defaultView.getComputedStyle(element, '::before').content), 'none');
  await expect(project().locator('.pr-conversation .flower-setup-inline')).toHaveCount(0);
  await expect(button(project(),'Arrange development work')).toHaveCount(0);
  await expect(project().getByRole('combobox',{name:'Repository',exact:true})).toHaveCount(0);
  result.checks.push('Selected manager row and first request without a manual handoff, repository picker or duplicate model prompt');
  await page.screenshot({path:path.join(reports,'start.png'), animations:'disabled'});
  const rail = project().getByRole('complementary', {name:'Projects'});
  const divider = rail.getByRole('separator',{name:/sidebar/i});
  const heading = project().locator('.pr-conversation__head');
  const initialBounds = await rail.boundingBox();
  const titleBounds = await heading.boundingBox();
  assert.ok(Math.abs(titleBounds.y - initialBounds.y) < 1 && titleBounds.height <= 41);
  const bounds = await divider.boundingBox();
  const center = bounds.x + bounds.width / 2;
  await page.mouse.move(center, bounds.y + 200);
  await page.mouse.down();
  await page.mouse.move(center - 65, bounds.y + 200, {steps:5});
  await page.mouse.up();
  await expect.poll(async () => (await rail.boundingBox()).width).toBeLessThan(initialBounds.width - 50);
  await divider.dblclick();
  await expect.poll(async () => (await rail.boundingBox()).width).toBe(initialBounds.width);
  await expect(button(rail,'Hide sidebar')).toHaveCount(0);
  await expect(button(heading,'Show sidebar')).toHaveCount(0);
  await expect(rail.locator('.pr-tools button')).toHaveCount(6);
  await expect(rail).toBeVisible();
  result.checks.push('Persistent sidebar with six shortcuts, drag, reset and no desktop toggle');
  await shortcut('Automations');
  const library = activePanel().getByRole('searchbox');
  await expect(activePanel().getByRole('button',{name:/Blank workflow/})).toBeEnabled();
  await library.fill('Studio');
  await shortcut('Apps');
  await expect(activePanel().getByText('No apps are linked to this Project yet.')).toBeVisible();
  await shortcut('Automations');
  await expect(library).toHaveValue('Studio');
  await expect(project().locator('.pr-panel-head [role=tab]')).toHaveCount(2);
  await page.screenshot({path:path.join(reports,'project-shortcuts.png'),animations:'disabled'});
  await button(project(),'Close Automations').click();
  await button(project(),'Close Apps').click();
  await expect(project().locator('.pr-panels')).toHaveCount(0);
  result.checks.push('Automations and Apps shortcuts reuse Project tabs, retaining the workflow filter and Roles view');
  await page.setViewportSize({width:390,height:840});
  const showRoles = button(project(),'Roles and work');
  await showRoles.click();
  const drawer = page.getByRole('dialog',{name:'Projects'});
  await expect(drawer).toBeVisible();
  await expect(button(drawer,'Hide sidebar')).toHaveCount(0);
  await page.screenshot({path:path.join(reports,'sidebar.png'), animations:'disabled'});
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(showRoles).toBeFocused();
  await page.setViewportSize({width:1440,height:940});
  await expect(rail).toBeVisible();
  assert.deepEqual(opened.problems.page, []);
  result.checks.push('Narrow sidebar drawer, Escape focus return and desktop restore');
  await button(project(),'Message channels').click();
  await dialog().getByRole('button',{name:/GitHub.*Issue/}).click();
  await input(dialog(),'Repository').fill('floegence/redeven');
  await expect(button(dialog(),'Verify and connect')).toBeDisabled();
  await expect(dialog().getByRole('combobox',{name:'Roles'})).toContainText('Manager Redi');
  await dialog().evaluate(async element => {
    await Promise.allSettled(element.getAnimations({subtree:true}).filter(animation=>Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation=>animation.finished));
  });
  await expect(button(dialog(),'Verify and connect')).toBeInViewport();
  await page.screenshot({path:path.join(reports,'channel-setup.png'),animations:'disabled'});
  await button(dialog(),'Back').click();
  await dialog().getByRole('button',{name:/Feishu.*Group/}).click();
  await expect(input(dialog(),'Group name')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog()).toHaveCount(0);
  result.checks.push('GitHub and Feishu setup accessible without startup files, with the manager preselected and no external requests');
  await expandSources('repositories');
  await button(project(), 'Link remote repository').click();
  await dialog().getByRole('radio',{name:'Save link only'}).click();
  await input(dialog(), 'Link').fill(link);
  await save();
  await expect(project().locator('.pr-source-title span')).toHaveText(['1']);
  await expandSources('materials');
  await button(project(), 'Local file').click();
  await button(dialog(), 'Choose a host file').click();
  const filePicker = page.getByRole('dialog',{name:'Choose a host file'});
  await filePicker.getByText('studio', {exact:true}).dblclick();
  await filePicker.getByText('brief.md', {exact:true}).click();
  await button(filePicker,'Confirm').click();
  await expect(dialog().getByRole('textbox').first()).toHaveValue(path.join(checkout,'brief.md'));
  await save();
  await button(project(), 'Local folder').click();
  await page.setViewportSize({width:390,height:840});
  await button(dialog(),'Choose a host folder').click();
  const directoryPicker = page.getByRole('dialog',{name:'Choose a host folder'});
  const pathMenu = button(directoryPicker,'Show hidden path segments');
  await expect(pathMenu).toBeVisible();
  await expect(directoryPicker.locator('[data-floe-dialog-footer] span[title]')).toBeHidden();
  await expect(directoryPicker.locator('nav')).toHaveCount(1);
  assert.ok((await directoryPicker.locator('nav').boundingBox()).height < 40);
  await pathMenu.click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCSS('opacity','1');
  await page.screenshot({path:path.join(reports,'path-menu.png'), animations:'disabled'});
  await page.keyboard.press('Escape');
  await directoryPicker.getByText('studio',{exact:true}).click();
  await expect(directoryPicker.getByRole('textbox')).toHaveValue(checkout);
  await button(directoryPicker,'Confirm').click();
  await expect(dialog().getByRole('textbox').first()).toHaveValue(checkout);
  await save();
  result.checks.push('Single-line directory menu and confirmed folder on a narrow screen');
  await button(project(), 'Documentation page').click();
  await input(dialog(), 'Link').fill('https://example.org/docs');
  await save();
  await button(project(), 'Upload').click();
  await captureDialog('upload-empty');
  const original = Buffer.alloc(65*1024*1024+37);
  for (let offset=0;offset<original.length;offset+=4093) original[offset]=offset%251;
  const source = path.join(root,'release-notes-and-product-walkthrough.bin');
  await writeFile(source,original);
  await dialog().locator('input[type=file]').setInputFiles(source);
  await expect(input(dialog(),'Name')).toHaveValue(path.basename(source));
  await input(dialog(), 'Name').fill('Uploaded brief.bin');
  await captureDialog('upload-file');
  await button(dialog(),'Upload').click();
  await expect.poll(async () => dialog().count().then(async count => count ? Number(await dialog().getByRole('progressbar').getAttribute('value',{timeout:1000}).catch(()=>0)) : 100),{timeout:15000}).toBeGreaterThan(0);
  await expect(dialog()).toHaveCount(0,{timeout:90000});
  await page.setViewportSize({width:1440,height:940});
  await expect(project().locator('.pr-source-title span')).toHaveText(['4']);
  await expandSources('resources');
  await button(project(), 'Skills').click();
  await expect(dialog().getByText('Review the studio release checklist.',{exact:true})).toBeVisible();
  await dialog().getByText('studio-review',{exact:true}).click();
  await visitExtensionSettings('skills');
  await expect(dialog().getByRole('checkbox',{name:'studio-review'})).toBeChecked();
  await save();
  await expect(project().locator('.pr-source-title span')).toHaveText(['1']);
  await button(project(),'Skills').click();
  await expect(dialog().getByRole('checkbox',{name:'studio-review'})).toBeChecked();
  await captureDialog('extensions');
  await button(dialog(),'Cancel').click();
  for (const [label,tab] of [['MCP connections','mcp'],['Redi plugins','plugins']]) {
    await button(project(),label).click();
    await visitExtensionSettings(tab);
    await button(dialog(),'Cancel').click();
  }
  result.checks.push('All three settings tabs opened from Projects, retained a pending skill selection, saved it and reopened it');
  await button(project(), 'Custom resource').click();
  const guide = 'Release queue\nCheck the release queue with the monitoring MCP.';
  await input(dialog(),'Usage instructions').fill(guide);
  await expect(input(dialog(),'Name')).toHaveAttribute('placeholder','Release queue');
  await captureDialog('instructions');
  await save();
  await expect(project().locator('.pr-source-title span')).toHaveText(['1','1']);
  await expandSources('materials');
  await project().locator('.pr-source-title').click();
  await expect(project().getByRole('radio',{name:'Roles',exact:true})).toHaveAttribute('aria-checked','true');
  await expect(project().locator('.flower-composer textarea')).toBeVisible();
  await page.screenshot({path:path.join(reports,'materials-split.png'),animations:'disabled'});
  result.checks.push('Open materials from the welcome conversation while keeping the manager composer visible');
  await expect(activePanel().locator('.pr-asset strong')).toHaveText(['Uploaded brief.bin','example.org','brief.md','studio']);
  await expect(activePanel().getByRole('link', {name:'Open'})).toHaveAttribute('href','https://example.org/docs');
  const upload = activePanel().locator('.pr-asset').filter({hasText:'Uploaded brief'});
  const [download] = await Promise.all([page.waitForEvent('download',{timeout:90000}),button(upload,'Download').click()]);
  assert.equal(download.suggestedFilename(),'Uploaded brief.bin');
  const checksum = createHash('sha256').update(original).digest('hex');
  assert.equal(await page.evaluate(async url => {
    const data=await (await fetch(url)).arrayBuffer();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),value=>value.toString(16).padStart(2,'0')).join('');
  }, download.url()),checksum);
  result.checks.push(`Uploaded ${original.length} bytes, matched SHA-256 ${checksum} after download and checked the edited name`);
  const failure = await download.failure();
  if (failure === 'canceled' && engine === 'chromium' && process.platform === 'darwin') {
    result.downloadLimitation = 'Chromium canceled the native save; verify disk output in WebKit';
  } else {
    assert.equal(failure,null);
    assert.ok(original.equals(await readFile(await download.path())));
    result.checks.push('Browser download saved to disk and contents verified');
  }
  await shortcut('Materials');
  await button(project().locator('.pr-rail'),'Document').click();
  await input(dialog(),'Name').fill('Reader policy');
  await input(dialog(),'Document').fill('Edition one');
  await save();
  const note=activePanel().locator('.pr-asset').filter({hasText:'Reader policy'});
  await button(note,'Open').click();
  await expect(dialog()).toContainText('Edition one');
  await button(dialog(),'Edit document').click();
  await dialog().locator('textarea').fill('Edition two');
  await save();
  await button(note,'Open').click();
  await expect(dialog()).toContainText('Edition two');
  await page.keyboard.press('Escape');
  await note.locator('button[aria-label]').last().click();
  await expect(dialog()).toContainText('Roles will lose access');
  await button(dialog(),'Confirm').click();
  await expect(note).toHaveCount(0);
  result.checks.push('Stored document opened, revised, reopened and removed with confirmation');
  await shortcut('Settings');
  const policy=project().locator('.pr-policy');
  const firstRole = policy.locator('.pr-role-model').first();
  await expect(firstRole).toContainText('Redi Worker');
  await firstRole.click();
  await expect(dialog().getByRole('combobox',{name:'Worker agent'})).toContainText('Redi Worker');
  await expect(dialog().getByRole('combobox',{name:'Chat model'})).toBeVisible();
  await expect(dialog().getByRole('combobox',{name:'Redi Worker · Execution model'})).toBeVisible();
  await button(dialog(),'Skills').click();
  const skills = page.getByRole('dialog',{name:'Skills',exact:true});
  await skills.getByRole('textbox').fill('studio release checklist');
  const inherited = skills.getByRole('checkbox',{name:/studio-review.*From project/});
  await expect(inherited).toBeChecked();
  await expect(inherited).toBeDisabled();
  await button(skills,'Cancel').click();
  await expect(skills).toHaveCount(0);
  await button(dialog(),'Cancel').click();
  await expect(dialog()).toHaveCount(0);
  await page.screenshot({path:path.join(reports,'role-models.png'),animations:'disabled'});
  result.checks.push('Role settings show independent chat and execution models and a searchable read-only project skill');
  await policy.getByRole('spinbutton').first().fill('2');
  await policy.getByRole('spinbutton').last().fill('9');
  await button(policy,'Save').click();
  await expect(button(policy,'Save')).toHaveCount(0);
  await button(project(),'Close Settings').click();
  await shortcut('Settings');
  await expect(firstRole).toContainText('Redi Worker');
  await expect(policy.getByRole('spinbutton').first()).toHaveValue('2');
  await expect(policy.getByRole('spinbutton').last()).toHaveValue('9');
  await page.screenshot({path:path.join(reports,'routing.png'),animations:'disabled'});
  result.checks.push('Worker routing, concurrent runs and rolling start budget saved and reopened');
  await shortcut('Repositories and directories');
  await expect(activePanel().getByRole('link',{name:'Open'})).toHaveAttribute('href',link);
  await project().getByRole('radio',{name:'Features',exact:true}).click();
  await button(project().getByRole('navigation'), 'Infrastructure').click();
  await expect(activePanel().locator('.pr-asset strong')).toHaveText('Release queue');
  await button(project(),'Edit resource').click();
  await expect(input(dialog(),'Usage instructions')).toHaveValue(guide);
  await input(dialog(),'Usage instructions').fill('Check the release queue with the monitoring MCP.');
  await dialog().getByText('Category, provider and console').click();
  await dialog().getByRole('combobox').click();
  await page.getByRole('option', {name:'Database',exact:true}).click();
  await input(dialog(), 'Cloud provider').fill('Example');
  await input(dialog(), 'Console URL').fill('https://example.org/console');
  await input(dialog(), 'Name').fill('Main database');
  await save();
  await expect(activePanel().locator('.pr-asset strong')).toHaveText('Main database');
  await expect(activePanel().getByRole('link',{name:'Console URL'})).toHaveAttribute('href','https://example.org/console');
  result.checks.push('Instructions alone create a resource with a suggested name and optional metadata can be added later');
  await button(project(),'Usage instructions').click();
  await expect(project().getByText('Check the release queue with the monitoring MCP.')).toBeVisible();
  await page.screenshot({path:path.join(reports,'custom-resource.png')});
  await checkSQLite();
  result.checks.push('Remote link, local file and folder, documentation, upload and shared cloud inventory');
  if (process.env.REDEVEN_TEST_DATABASE_PORTS) await checkConnections();
  await project().getByRole('radio', {name:'Roles',exact:true}).click();
  await terminal();
  result.checks.push('Empty terminal catalog with no local checkout');
  await button(activePanel(), 'Add directory').click();
  await input(dialog(),'Name').fill('Studio checkout');
  await input(dialog(),'Directory path').fill(checkout);
  await button(dialog(),'Add directory').click();
  await button(project(), 'New group').click();
  const panel = project().locator('[data-terminal-panel-variant="panel"]:visible');
  await expect(panel.getByTestId('terminal-empty-create')).toBeVisible();
  const created = await createSession(page, panel);
  const originalShell = panel.locator(`[data-terminal-runtime-session="${created.sessionID}"]`);
  const marker = path.join(checkout, 'terminal-proof');
  await sendTerminalCommand(page, 'pwd -P | tee terminal-proof', created.runtime);
  const expected = await realpath(checkout);
  await expect.poll(async () => (await readFile(marker, 'utf8').catch(() => '')).trim(), {timeout:10000}).toBe(expected);
  await shortcut('Settings');
  await expect(panel).toHaveCount(0);
  await project().getByRole('tab',{name:/^Terminal/}).click();
  await expect(originalShell).toBeVisible();
  await button(project(),'Hide project tabs').click();
  await expect(panel).toHaveCount(0);
  await button(heading,'Show project tabs').click();
  await expect(originalShell).toBeVisible();
  await checkTerminalCatalog(panel,1,1);
  await expect(project().locator('.flower-composer textarea')).toBeVisible();
  await page.screenshot({path:path.join(reports,'terminal.png'),animations:'disabled'});
  result.checks.push('Switch tabs and hide and reopen the pane without losing the original live terminal session');
  result.checks.push('Real shell created and pwd matches the linked directory');
  await checkProjectSplits(panel, created.sessionID, expected);
  await createProject('Separate');
  await terminal();
  await expect(panel).toHaveCount(0);
  if (live) {
    await project().getByRole('radio',{name:'Roles',exact:true}).click();
    await expandSources('repositories');
    await button(project(),'Link remote repository').click();
    await input(dialog(),'Link').fill(github);
    await input(dialog(),'Clone into').fill(clones);
    await button(dialog(),'Clone and link').click();
    const success = page.getByRole('dialog',{name:'Repository linked'});
    await expect(success).toContainText(path.join(clones,'Hello-World'),{timeout:60000});
    await button(success,'Open in Terminal').click();
    await checkClone(panel,'Hello-World',1);
    await expect(originalShell).toHaveCount(0);
    result.checks.push('First project terminal opens directly without a pre-existing group');
  } else {
    const otherDirectory = path.join(root, 'home', 'separate');
    await mkdir(otherDirectory);
    await button(activePanel(), 'Add directory').click();
    await input(dialog(),'Name').fill('Separate checkout');
    await input(dialog(),'Directory path').fill(otherDirectory);
    await button(dialog(),'Add directory').click();
    await button(project(), 'New group').click();
    await expect(panel.getByTestId('terminal-empty-create')).toBeVisible();
    const other = await createSession(page, panel);
    await checkTerminalCatalog(panel, 1, 1, 0);
    await project().locator('.pr-panel-resize').press('End');
    await panel.locator('[data-floe-split-pane="' + other.sessionID + '"] .redeven-terminal-surface').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Split pane', exact: true }).hover();
    await page.getByRole('menuitem', { name: 'Split below', exact: true }).click();
    await expect(panel.locator('[data-floe-split-pane]:visible:has([data-terminal-runtime-session])')).toHaveCount(2);
    await checkTerminalCatalog(panel, 1, 2, 1);
    await expect(originalShell).toHaveCount(0);
    result.checks.push('A second project starts with no views and creates an independent split while the first project remains open');
  }
  await project().getByRole('radio',{name:'Features',exact:true}).click();
  await button(project().getByRole('navigation'), 'Infrastructure').click();
  if (process.env.REDEVEN_TEST_DATABASE_PORTS) {
    await button(project(),'Link existing').click();
    await waitForDialog();
    await dialog().getByRole('button',{name:/studio-shell/}).click();
    await expect(dialog()).toHaveCount(0);
    await button(project(),'Manage connection').click();
    await button(dialog(),'Verify again').click();
    await expect(dialog().getByRole('status')).toContainText('Connection verified');
    await button(dialog(),'Delete connection').click();
    await button(dialog(),'Delete connection').click();
    await expect(dialog().getByRole('alert')).toContainText('Unlink');
    await button(dialog(),'Cancel').click();
    await page.keyboard.press('Escape');
    await button(project(),'Remove Project link').click();
    await expect(button(project(),'Manage connection')).toHaveCount(0);
    result.checks.push('SSH reused from a second project, verified, shared deletion refused, link removed');
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await button(project(),'Remove Project link').click();
      await expect(button(project(),'Usage instructions')).toHaveCount(0);
    }
    await button(project(),'Link existing').click();
    await waitForDialog();
    await dialog().getByRole('button',{name:/Main database/}).click();
    await expect(dialog()).toHaveCount(0);
    await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);
    await expect(activePanel().locator('.pr-asset strong')).toHaveText('Main database');
    const instructions = button(project(),'Usage instructions');
    await expect(instructions).toHaveAttribute('aria-expanded','false');
    await instructions.click();
    await expect(instructions).toHaveAttribute('aria-expanded','true');
    await expect(project().getByText('Check the release queue with the monitoring MCP.')).toBeVisible();
    await instructions.press('Enter');
    await expect(instructions).toHaveAttribute('aria-expanded','false');
  }
  result.checks.push('Three consecutive cross-project links: opened usage instructions by pointer and closed by keyboard on every first attempt');
  await button(project(),'Show linked projects').click();
  await button(project(),'Studio').click();
  await expect(project().getByRole('combobox',{name:'Projects',exact:true})).toContainText('Studio');
  await expect(project().getByRole('tab')).toHaveCount(0);
  await shortcut('Terminal');
  await expect(originalShell).toBeVisible({timeout:15000});
  await project().locator('.pr-panel-resize').press('End');
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(2);
  await checkTerminalCatalog(panel, 1, 2, 1);
  await button(panel.locator('[data-floe-split-pane]:visible:not([data-floe-split-pane="' + created.sessionID + '"])'), 'Close').click();
  await checkTerminalCatalog(panel, 1, 1, 1);
  await expect(originalShell).toBeVisible();
  result.checks.push('Switching projects restores the saved split and closing its sibling retains the original shell');
  const composer = project().locator('.flower-composer textarea');
  await expect(composer).toHaveAttribute('placeholder', /@/);
  await expect(project().getByRole('combobox',{name:'Repository',exact:true})).toHaveCount(0);
  await expect(button(project(),'Arrange development work')).toHaveCount(0);
  result.checks.push('Linking a directory exposes the @ hint and keeps the role composer free of manual routing controls');
  if (live) {
    await expandSources('repositories');
    await button(project(),'Link remote repository').click();
    await input(dialog(),'Link').fill(github);
    const folder = input(dialog(),'New folder name');
    await expect(folder).toHaveValue('Hello-World');
    await button(dialog(),'Choose a host folder').click();
    const picker = page.getByRole('dialog',{name:'Choose a host folder'});
    await picker.getByText('clones',{exact:true}).click();
    await expect(picker.getByText('existing',{exact:true})).toBeVisible();
    await button(picker,'Confirm').click();
    await expect(input(dialog(),'Clone into')).toHaveValue(clones);
    await folder.fill('existing');
    await button(dialog(),'Clone and link').click();
    await expect(dialog().getByRole('alert')).toContainText('already exists');
    assert.deepEqual(await readdir(path.join(clones,'existing')),[]);
    await folder.fill('First checkout');
    await page.screenshot({path:path.join(reports,'clone.png')});
    await button(dialog(),'Clone and link').click();
    await expect(page.getByRole('dialog',{name:'Repository linked'})).toContainText(path.join(clones,'First checkout'),{timeout:60000});
    await button(dialog(),'Open in Terminal').click();
    await checkClone(panel,'First checkout',2);
    await project().getByRole('radio',{name:'Roles',exact:true}).click();
    await expect(composer).toHaveAttribute('placeholder', /@/);
    await expect(project().getByRole('combobox',{name:'Repository',exact:true})).toHaveCount(0);
    result.checks.push('Real folder picker, no overwrite and return to the manager composer after cloning');
    await expandSources('repositories');
    await project().locator('.pr-source-title').first().click();
    await button(project(),'Clone').click();
    await expect(input(dialog(),'Link')).toHaveValue(github);
    await input(dialog(),'Clone into').fill(clones);
    await folder.fill('Second');
    await button(dialog(),'Clone and link').click();
    await expect(page.getByRole('dialog',{name:'Repository linked'})).toContainText(path.join(clones,'Second'),{timeout:60000});
    await page.keyboard.press('Escape');
    await expect(dialog()).toHaveCount(0);
    await expect(activePanel().getByRole('link',{name:'Open'})).toHaveCount(0);
    const second = activePanel().locator('.pr-asset').filter({hasText:path.join(clones,'Second')});
    await button(second,'Open in Terminal').click();
    await checkClone(panel,'Second',3);
    await shortcut('Repositories and directories');
    await button(second,'Open in Terminal').click();
    await checkTerminalCatalog(panel,3,4);
    result.checks.push('Saved link converted once; repeated shell launch reuses the correct project group');
  }
  await button(activity,'Terminal').click();
  const globalPanel = page.locator('[data-terminal-panel-variant="panel"]:visible');
  await expect(globalPanel.locator('[data-terminal-group-header="default"]')).toBeVisible();
  await expect(globalPanel.locator(`[data-terminal-session-id="${created.sessionID}"]`)).toHaveCount(0);
  await expect(globalPanel).not.toContainText('Studio checkout');
  await expect(globalPanel.locator('[data-terminal-view-id]')).toHaveCount(0);
  assert.deepEqual(opened.problems.page, []);
  result.checks.push('Shared resource lookup and return, project and Environment terminal isolation');
  await checkManagerReference();
  await shortcut('Settings');
  await firstRole.click();
  await dialog().getByRole('combobox',{name:'Chat model'}).click();
  await page.getByRole('option',{name:'local/studio'}).click();
  await save();
  const selectedChat = firstRole.locator('.pr-role-model-detail').first().locator('span[title]');
  await expect(selectedChat).toHaveAttribute('title','local/studio');
  await expect(selectedChat).toHaveText(/^127\.0\.0\.1:\d+ \/ studio$/);
  result.checks.push('The role displays the model directory label and retains its exact model ID');
  await firstRole.click();
  await dialog().getByRole('combobox',{name:'Worker agent'}).click();
  await page.getByRole('option',{name:/Antigravity CLI/}).click();
  const agy = dialog().getByRole('combobox',{name:'Antigravity CLI · Execution model'});
  await agy.click();
  await page.getByRole('option',{name:'gateway/group/model-v3:fast',exact:true}).click();
  await save();
  await expect(firstRole).toContainText('gateway/group/model-v3:fast');
  await firstRole.click();
  await expect(agy).toContainText('gateway/group/model-v3:fast');
  await agy.click();
  await expect(page.getByRole('option',{name:'gateway/group/model-v3:fast',exact:true})).toBeEnabled();
  await expect(page.getByRole('option',{name:'native-model',exact:true})).toHaveCount(0);
  await page.screenshot({path:path.join(reports,'antigravity-models.png'),animations:'disabled'});
  result.checks.push('Shell function overrides standalone Antigravity for model discovery and restores the exact qualified model after reopening');
  assert.deepEqual(opened.problems.page, []);
  result.passed = true;
} catch (error) {
  result.failure = error instanceof Error ? error.name : 'UnknownError';
  if (page && !await page.locator('input[type="password"]').count()) await page.screenshot({path:path.join(reports,'failure.png')});
  throw error;
} finally {
  await browser?.close();
  await stopRuntime(runtime);
  if (!runtime || runtime.state.exited) {
    if (linked) await unlink(state);
    await rm(root,{recursive:true,force:true});
    result.cleaned = true;
  }
  await writeFile(path.join(reports,'project-workspace.json'), JSON.stringify(result,null,2));
  console.log(result);
  assert.equal(result.cleaned,true);
}
