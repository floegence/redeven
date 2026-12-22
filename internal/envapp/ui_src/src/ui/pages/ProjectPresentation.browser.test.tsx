import { expectFlowerColumn } from '../flowerConversationLayout.test-support';
import '../../index.css';
import '../flower-feature.css';
import { BUILT_IN_SHELL_THEME_DEFAULTS, FloeProvider } from '@floegence/floe-webapp-core';
import { redevenShellPresets } from '../../../../../../desktop/src/shared/appearanceFields';
import { ActivityAppsMain } from '@floegence/floe-webapp-core/app';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { EnvContext, type EnvContextValue } from './EnvContext';
import EnvProjectsPage from './EnvProjectsPage';
import type { DevelopmentGrant } from './ProjectDevelopmentPanel';
import type { ExecutionPolicy } from './ProjectExecution';
import { adapter, liveBootstrap, thread } from '../FlowerSurface.media.test-support';
import { liveStream, publishedTranscript } from '../FlowerSurface.publishedTranscript.testFixture';
import type { ReadingNode } from '../../../../../flower_ui/src/flowerReadingDocument';
import type { FlowerRuntimeInteraction } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { withModelDirectoryFixture } from '../../../../../flower_ui/testing/modelDirectoryFixture';
import type { FlowerSurfaceAdapter } from '../../../../../flower_ui/src';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { requireAskFlowerContextActionEnvelope } from '../contextActions/protocol';
import type { createEnvLocalFlowerSurfaceAdapter } from '../flower/envLocalFlowerSurfaceAdapter';

vi.mock('@floegence/floe-webapp-protocol', async original => ({ ...await original<object>(), useProtocol: () => ({}) }));
vi.mock('../protocol/redeven_v1', async original => ({ ...await original<object>(), useRedevenRpc: () => ({}) }));
vi.mock('../downloads/DownloadContext', async original => ({ ...await original<object>(), useDownloadManager: () => ({}) }));
vi.mock('../services/filesystemPicker', async original => ({ ...await original<object>(), useEnvFilesystemPicker: () => ({}) }));
vi.mock('../flower/envLocalFlowerSurfaceAdapter', () => ({ createEnvLocalFlowerSurfaceAdapter: flowerAdapter }));

function example(chinese: boolean) {
  const project = { id:'atlas', name:'Atlas Studio', description:chinese ? '移动端地图与离线导航' : 'Release engineering and the mobile client.', archived:false, revision:1, updated_at_ms:Date.UTC(2026,11,10,12) };
  const roles = (chinese ? ['系统架构师', '移动端工程师', '运维工程师'] : ['Architecture', 'Mobile engineering', 'Site reliability']).map((name,index) => ({id:`role-${index}`, name, version:1, soul:name, avatar:['architect','mobile','operations'][index]}));
  const task = chinese ? '修复返回手势丢失选中状态' : 'Check touch navigation';
  const goals = chinese ? ['划分地图模块的仓库边界','迁移离线地图数据','地图页导航与手势','优化构建缓存'] : ['Repository boundaries','Offline migration','Navigation shell','Build cache'];
  const works = [['role-0','review'], ['role-0','interrupted'], ['role-1','running'], ['role-2','open']].map(([role_id,status],index) => ({
    goal:goals[index],role_id,status,work_item_id:`work-${index}`,latest_thread_id:`thread-${index}`,repository_id:role_id === 'role-1' ? 'mobile' : 'core',
    acceptance_criteria:role_id === 'role-1' ? (chinese ? '返回时保留选中的标签。' : 'Preserve the active tab when navigating back.') : (chinese ? '核心库不依赖移动平台。' : 'Keep the shared library independent of platform-specific implementations.'),
  }));
  const question = chinese ? '地图的共享接口应该放在哪个仓库？' : 'Which part of the repository should own the shared interface?';
  const followup = chinese ? '帮我看下，为什么侧滑返回后总会回到第一个标签？' : 'Check whether the back gesture keeps the active tab.';
  const answer = chinese ? '建议把共享接口放在 `atlas-core`，平台适配留在 `atlas-mobile`。这样核心库不需要知道地图是怎样渲染的。\n\n**合并前需要确认**\n\n- iOS 和 Android 适配器都通过同一组契约测试。\n- 核心库可以独立构建，不引用移动端 SDK。' : 'Keep the interface in `core` and the platform adapters in `mobile`. This keeps the dependency in one direction.\n\n**Before merging**\n\n- Run the contract tests against both adapters.\n- Check that the core package has no platform imports.';
  const progress = chinese ? '我已让 Codex 检查 `atlas-mobile` 里返回手势的处理逻辑。收到结果后，我会核对标签切换和返回手势的回归测试。' : 'Codex is checking the gesture handler in `atlas-mobile`. I’ll review the navigation tests when the worker reports back.';
  const summaries = works.map(work => thread({ thread_id:work.latest_thread_id,title:work.goal,messages:[
    {id:'request',role:'user',turn_id:'review',status:'complete',created_at_ms:1,content:work.role_id === 'role-1' ? followup : question},
    {id:'reply',role:'assistant',turn_id:'review',status:'complete',created_at_ms:2,content:work.role_id === 'role-1' ? progress : answer},
  ] }));
  const conversation: Partial<FlowerSurfaceAdapter> = {};
  const branches: {thread_id:string; title:string; project_role_id:string; run_status:string}[] = [];
  const attempts: {work_id:string;work_item_id:string;worker_agent_id:string;task:string;role_id:string;thread_id:string;status:string;started_at_ms:number;progress:{pid:number;phase:string}}[] = [];
  const records = new Map<string, { runs: object[]; output: Record<string, string[]>; activity?: Record<string, object> }>();
  const launches: Parameters<FlowerSurfaceAdapter['launchTurn']>[0][] = [];
  const preparations: Record<string,unknown>[] = [];
  const deliveries: Record<string,unknown>[] = [];
  return {project,roles,works,task,summaries,branches,attempts,records,question,followup,conversation,launches,preparations,deliveries,attention:[] as object[],modelQueries:[] as string[],execution:undefined as ExecutionPolicy | undefined,unavailable:false,waitForWorkers:undefined as Promise<void> | undefined,sandboxBlocked:false,dropReceipt:false,platform:'',replies:0,proposal:false,staleEvidence:false,seen:0,applied:0,interrupted:false,editID:'',returned:'',
    editor: undefined as {chat: string; worker: string; skills: string[]; saved?:string} | undefined,
    channelDevelopment: undefined as DevelopmentGrant | undefined,
    homes: undefined as Record<string,string> | undefined,
  };
}

let fixture: ReturnType<typeof example>;

const managerThread = (index: number) => ({thread_id:`manager-thread-${index}`,title:index === 0 ? '预约取书' : '读者反馈'});

function flowerAdapter(options: Parameters<typeof createEnvLocalFlowerSurfaceAdapter>[0]): FlowerSurfaceAdapter {
  const base = adapter(true);
  const {summaries,launches} = fixture;
  return {...base, loadSettings: async () => withModelDirectoryFixture(await base.loadSettings()), loadModelDirectory: async () => withModelDirectoryFixture(await base.loadSettings()).model_directory!, listThreads:async () => summaries,
    launchTurn: async input => {
      launches.push(input);
      const summary=thread({...managerThread(launches.length - 1),messages:[{id:`user:${input.client_request_id}`,role:'user',turn_id:'first',status:'complete',content:input.prompt,created_at_ms:Date.now()}]});
      summaries.push(summary);
      const context = requireAskFlowerContextActionEnvelope(input.context_action);
      const threadID=await options.prepareInitialThread!(input.client_request_id,input.model_id ?? '',input.permission_type,context?.context.flatMap(item => item.kind === 'file_path' && item.is_directory ? [item.path] : []));
      return {client_request_id:input.client_request_id,thread_id:threadID,current:liveBootstrap(summary,1).current};
    },
    loadThread: async id => liveBootstrap(summaries.find(row => row.thread_id === id)!,1),
    connectLiveStream: async function* ({signal}) { yield {schema_version:3,kind:'ready',baseline_complete:true,summaries}; if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true})); },
    ...fixture.conversation,
  };
}

function mount(withManager = false, managerWorkers = ['codex'], dark = false) {
  const {project, roles, works, summaries, task} = fixture;
  const north = {...project,id:'north',name:'Northline',description:'Service catalog and deployment tools.',archived:false};
  const host = document.createElement('div'); host.style.cssText = 'height:100dvh;width:100%;'; document.body.append(host);
  const api = '/_redeven_proxy/api/projects';
  const manager = {id:'manager', name:'Manager Redi', version:1, soul:'Coordinate this project.', manager:true, worker_agents:managerWorkers, models:{worker_agent_id:managerWorkers.length===1 ? managerWorkers[0] : '',worker_model:'',chat_model_id:'',revision:1}};
  if (fixture.editor) {
    manager.models.chat_model_id = fixture.editor.chat;
    manager.models.worker_model = fixture.editor.worker;
    manager.soul = 'Coordinate the project and keep the team aligned. Break goals into small, verifiable tasks. Track ownership and dependencies, then review the evidence before closing each task.\n\nAsk for a decision when a trade-off affects the release.';
  }
  const state = {project,roles:withManager ? [manager,...roles] : roles,execution:fixture.execution,repositories:[{id:'core',name:'atlas-core',path:'/workspace/atlas-core'},{id:'mobile',name:'atlas-mobile',path:'/workspace/atlas-mobile'}],materials:[],apps:[],resources:[]};
  let created: typeof project | undefined;
  const directories: typeof state.repositories = [];
  const remotes: {id:string; name:string; url:string}[] = fixture.platform === 'setup' ? [
    {id:'remote-a',name:'Docs',url:'https://github.com/org/docs.git'},
    {id:'remote-b',name:'Books',url:'https://github.com/org/books/'},
    {id:'remote-c',name:'Other',url:'https://example.org/org/private.git'},
  ] : [];
  const delivered: unknown[] = [];
  let recipient = '';
  let development = fixture.channelDevelopment;
  let connectionState = development ? 'active' : 'draft';
  let received = false;
  let receiptUntil: number | undefined;
  let answerScope: Record<string, unknown> | undefined;
  let verifiedReply=false;
  const approved={repository_id:'mobile',baseline:'b'.repeat(40),worker:'codex',worker_version:'codex-cli 0.172.0',model:'studio/reader',profile:'fixture',role_version:1,policy_revision:0};
  const release = bindSessionHTTP({fetch: async (input,init) => {
    const url = String(input).split('?')[0]; let data: unknown;
    if (url.endsWith('/questions')) return Response.json({ok:true,data:{questions:[],attention:fixture.attention}});
    if (url.startsWith(api + '/atlas/delivery-preview/')) return Response.json({ok:true,data:{preview:null}});
    const route = url.match(/\/atlas\/work-items\/([^/]+)\/runs(?:\/([^/]+)\/(\d+))?$/);
    const record = route && fixture.records.get(route[1]);
    if (route && record) {
      if (!route[2]) return Response.json({ok:true,data:record.runs});
      const pages = record.output[route[2]];
      const cursor = Number(route[3]);
      const next = Math.min(cursor + 1, pages.length);
      return Response.json({ok:true,data:{activity:record.activity?.[route[2]],sealed:true,complete:true,last_seq:next,has_more:next < pages.length,
        chunks:cursor < next ? [{seq:next,text:pages[cursor]}] : []}});
    }
    const attempt = fixture.attempts.find(run => url.startsWith(api + '/atlas/work-items/' + run.work_item_id + '/runs'));
    if (attempt) return Response.json({ok:true,data:url.endsWith('/runs') ? [{...attempt,project_id:'atlas'}] : {last_seq:0,chunks:[],sealed:false,complete:false}});
    switch(url) {
      case '/_redeven_proxy/api/ai/skills': data = {skills:fixture.editor?.skills.map(name=>({id:name,name,enabled:true,effective:true,scope:name.startsWith('redeven-') ? 'system_bundle' : 'user'})) ?? []}; break;
      case '/_redeven_proxy/api/ai/mcp': data = {servers:[]}; break;
      case '/_redeven_proxy/api/ai/agent-plugins': data = {items:[]}; break;
      case '/_redeven_proxy/api/automation/role-workflows': data = created ? [] : [{id:'flow-review',role_id:'role-1',title:'Release review',published:false}]; break;
      case api: {
        if (init?.method === 'POST') {
          const {name,description} = JSON.parse(String(init.body));
          created = {...project,id:'fresh',name,description};
          data = {id:created.id};
        } else data = [...(created ? [created] : []),project,north,{...project,id:'field',name:'Field Notes',description:'Research documents and product experiments.'}];
        break;
      }
      case `${api}/fresh`: data = {...state,project:created,roles:[manager],repositories:fixture.platform ? state.repositories : directories,remotes,channels_enabled:!!fixture.platform,
        materials:fixture.platform==='setup'?[{id:'faq',kind:'document',name:'借阅说明',size:86,sha256:'a'.repeat(64)}]:[]}; break;
      case `${api}/fresh/clone`: {
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        const request = JSON.parse(String(init?.body));
        expect(request).toMatchObject({remote_url:'https://example.org/org/books.git',parent:'/workspace',revision:1});
        if (request.folder === 'books') return Response.json({ok:false,error:'checkout destination exists'},{status:409});
        data = {id:'checkout',name:request.name,path:`/workspace/${request.folder}`};
        directories.push(data as typeof directories[number]);
        break;
      }
      case `${api}/fresh/remotes`: {
        const request = JSON.parse(String(init?.body));
        if (request.name === 'retry') return new Response(null,{status:409});
        remotes.push({id:'remote',name:request.name,url:request.remote_url});
        data = {id:'fresh'};
        break;
      }
      case `${api}/fresh/channels`: {
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        if (fixture.platform==='setup') {
          const managed = {id:'plan',platform:'github',target:'floegence/redeven',role_id:'manager',senders:['member'],revision:1,mention:'reader'};
          if (init?.method==='POST') {
            const action=JSON.parse(String(init.body));
            if (action.action==='accounts') {data=[{id:'known',label:'@reader',platform:'github'}];break;}
            if (action.action==='preview_development') {
              if (action.development.repository_id==='core') return Response.json({ok:false,error_code:'repository'},{status:422});
              expect(action.development).toEqual({repository_id:'mobile'});data=approved;break;
            }
            if (action.action==='enable_development') {
              expect(action.native_permissions).toBe(true);
              expect(action.development).toEqual(approved);
              development={...approved,id:'development',used:2,expires:Date.now()+604800000,name:'atlas-mobile'};
            }
            if (action.action==='revoke_development') {
              expect(action.grant_id).toBe('development');development=undefined;
            }
            if (action.action==='preview_answers') {
              expect(action.scope).toEqual({document:'faq',digest:'a'.repeat(64)});
              data={scope:{...action.scope,model:'studio/reader',version:1,profile:'abc',automatic:false},excerpts:['预约取书不收取费用。','图书借期为 14 天。']};break;
            }
            if (action.action==='enable_answers') {
              expect(action.scope.profile).toBe('abc');
              expect(action.scope.automatic).toBe(true);
              answerScope={...action.scope,id:'permission',used:0,expires:Date.now()+604800000,name:'借阅说明'};
            }
            if (action.action==='revoke_answers') {
              expect(action.grant_id).toBe('permission');answerScope=undefined;
            }
            if (action.action==='draft_answer') {
              expect(action.request_id).toBe('second');expect(action.scope.automatic).toBe(false);
              data={draft:'图书借期为 14 天。'};break;
            }
            if (action.action==='confirm_github') {
              expect(action.request_id).toBe('uncertain');
              if (action.permalink!=='https://github.com/floegence/redeven/issues/23#issuecomment-139') return Response.json({ok:false},{status:409});
              verifiedReply=true;
            }
            if (action.action==='connect') {
              expect(action.channel_id).toBe('plan');
              if (action.setup.secret) return Response.json({ok:false,error_code:'account'},{status:422});
              expect(action.setup).toEqual({platform:'github',target:'floegence/redeven',role_id:'manager',senders:['member'],mention:'reader',account:'known'});
              connectionState='active';
            }
            if (action.action==='remove') connectionState='removed';
            if (action.action==='sync') received=true;
            if (action.action==='enable_receipts') receiptUntil=Date.now()+604800000;
            if (action.action==='revoke_receipts') {
              expect(action.receipt_until).toBe(receiptUntil);
              receiptUntil=undefined;
            }
            if (action.action==='answer') {
              expect(action.request_id).toBe('second');
              expect(action.answer).toBe('第二条答复');
              fixture.replies++;
            }
            data=true;
          } else data=connectionState==='removed'?[]:[{...managed,connection:managed.target,source:connectionState==='draft'?'':'17',receipt_until:receiptUntil,answers:answerScope,development,received_at:received ? Date.now():undefined,
            requests:received ? ['first','second','uncertain'].map((id,index)=>({id,sender:'member',message:String(index+1),address:'floegence/redeven/issues/23',created:Date.now(),body:id,can_verify:index===2 && !verifiedReply,reply:index===2?(verifiedReply?'sent:139':'unknown'):index && fixture.replies?'sent:87':''})):[],
            role_id:connectionState==='draft'?'':'manager',managed:connectionState==='draft'?managed:{...managed,label:'@reader',account:'known',checked:Date.now()}}];
          break;
        }
        if (init?.method === 'POST') {
          const action = JSON.parse(String(init.body));
          if (action.action === 'configure') recipient = action.role_id;
          if (action.action === 'reply' && action.request_id === 'external') fixture.replies++;
          data = true;
        } else data = [{id:'connection',connection:'Bookshop',source:'team',senders:['member'],platform:fixture.platform,role_id:recipient,revision:recipient ? 1 : 0,
          requests:recipient ? [{id:'external',sender:'member',message:'123',address:'team/reader/issues/4',created:Date.now(),body:'修复预约冲突',work_item_id:delivered.length ? 'delivery-item' : '',reply:fixture.replies ? 'sent:456' : ''}] : []}];
        break;
      }
      case `${api}/fresh/repositories`: {
        const {name,path} = JSON.parse(String(init?.body));
        directories.push({id:'books',name,path});
        data = {id:'fresh'};
        break;
      }
      case `${api}/fresh/workers/catalog`: data = {items:[{id:'codex',name:'Codex',available:!fixture.unavailable,task_mode:'development',reason:'not_installed'},{id:'pi',name:'Pi',available:true,task_mode:'repository'},{id:'opencode',name:'OpenCode',available:true,task_mode:'development'}]}; break;
      case `${api}/fresh/delivery-preview/manager-thread-0/proposal`: {
        expect(init?.method).toBe('DELETE');
        fixture.proposal=false;
        data={removed:true};
        break;
      }
      case `${api}/fresh/delivery-preview/manager-thread-0`:
      case `${api}/fresh/delivery-preview/manager-thread-1`:
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        data={blocked:fixture.sandboxBlocked ? 'sandbox' : fixture.unavailable ? 'worker' : '', preview:fixture.proposal ? {
          client_request_id:'proposal',model_id:'openai/gpt-5-mini',role_id:'manager',role_version:1,source_thread:'manager-thread-0',
          goal:'防止重复预约',acceptance_criteria:'双击只创建一笔预约，普通预约不受影响。',repository_id:'core',
          ...(fixture.unavailable ? {worker_agents:null,reason:''} : {worker_agents:['codex'],worker_model:'fixture-b',worker_version:'codex-cli 0.172.0',baseline:'cb2aaf14'.repeat(5),reason:'available'}),
        } : null};
        break;
      case `${api}/fresh/apply-patch/delivery-item`:
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({repository_id:'core',baseline:'cb2aaf14'.repeat(5),work_id:'latest-run',digest:'f'.repeat(64),path:'/workspace/atlas-core'});
        fixture.applied++;
        data={application:'applied'};
        break;
      case `${api}/fresh/handoff/delivery-item`: {
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        const input=JSON.parse(String(init?.body));
        expect(input).toMatchObject({work_id:'latest-run',digest:'f'.repeat(64)});
        if(input.action==='renew') {
          expect(input.previous_expires_at_ms).toBe(1);
          data={expires_at_ms:Date.now()+1800000};
        } else if(input.action==='edit') {
          fixture.editID=input.edit_id;
          data={edit_id:input.edit_id,files:{'test.sh':'echo partial','new.txt':'another file'}};
        } else {
          expect(input.edit_id).toBe(fixture.editID);
          expect(input.action).toBe('return');
          expect(fixture.returned).toBe('');
          fixture.returned=input.files['test.sh'];
          throw new Error('Return receipt lost');
        }
        break;
      }
      case `${api}/fresh/delivery-evidence/delivery-item`:
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        data={work_id:fixture.staleEvidence ? 'old-run' : 'latest-run',patch:'diff --git a/test b/test\n+check()\n',digest:'f'.repeat(64),command:'npm test',output:'12 passed',exit_code:fixture.interrupted ? -1 : 0,...(fixture.returned ? {edit_id:fixture.editID,returned_sha256:'e'.repeat(64),returned_patch:`+${fixture.returned}`} : {})};
        break;
      case `${api}/fresh/channel-preview`: {
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        const request = JSON.parse(String(init?.body));
        expect(request.worker_agents).toEqual(['codex']);
        data={...request,baseline:'db2aaf14'.repeat(5),worker_version:'codex-cli 0.172.0',reason:fixture.execution?.default.mode === 'fixed' ? 'fixed' : fixture.execution ? 'specified' : 'available'};
        break;
      }
      case `${api}/fresh/deliveries`: {
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('fresh');
        const request = JSON.parse(String(init?.body));
        fixture.deliveries.push(request);
        if (fixture.dropReceipt) { fixture.dropReceipt = false; throw new Error('Receipt lost'); }
        summaries.push(thread({thread_id:'delivery-thread',title:request.goal,messages:[{id:'result',role:'assistant',turn_id:'review',status:'complete',content:'已修复重复预约。',created_at_ms:Date.now()}]}));
        data = {...request,work_item_id:'delivery-item',latest_thread_id:'delivery-thread',execution_thread_id:'delivery-thread',source_thread_id:request.source_thread,delivery_status:'admitted',status:'verified',acceptance_evidence:'npm test · 12 passed'};
        if (request.source_thread) {
          fixture.proposal=false;
          data={...data as object,last_run_id:'latest-run',has_evidence:true,execution_scope:{source_thread:request.source_thread,baseline:request.baseline,worker:request.worker_agents[0],version:request.worker_version,reason:'available'}};
        }
        if(fixture.interrupted) {
          const current=data as {execution_scope:Record<string,unknown>};
          data={...current,status:'interrupted',acceptance_evidence:'',execution_scope:{...current.execution_scope,expires_at_ms:1}};
        }
        delivered.push(data);
        break;
      }
      case `${api}/fresh/work-items`: data = delivered; break;
      case `${api}/fresh/workers`: data = []; break;
      case `${api}/fresh/flower/threads`: {
        if (init?.method === 'POST') {
          fixture.preparations.push(JSON.parse(String(init.body)));
          data = {thread:managerThread(fixture.preparations.length - 1)};
        } else data = {threads:fixture.preparations.map((request,index) => ({...managerThread(index),project_role_id:manager.id,run_status:'idle',project_dir:directories.find(entry => entry.id === request.repository_id)?.path}))};
        break;
      }
      case `${api}/atlas`: data = state; break;
      case `${api}/atlas/workers/catalog`:
        await fixture.waitForWorkers;
        data = {items:['redi','codex','opencode','pi','claude_code','antigravity'].map(id => ({id,available:!fixture.unavailable || id !== 'opencode',reason:'not_installed',task_mode:'development',version:'1.0'}))}; break;
      case `${api}/atlas/roles/manager`: {
        expect(init?.method).toBe('PATCH');
        const body = JSON.parse(String(init?.body));
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('atlas');
        expect(body).toMatchObject({revision:project.revision,models:{revision:manager.models.revision}});
        if (body.worker_agents) {
          expect(body.worker_agents.length).toBeLessThanOrEqual(1);
          manager.worker_agents = body.worker_agents;
          manager.version++;
        } else expect(body.name).toBeUndefined();
        if (fixture.editor) fixture.editor.saved = body.models.chat_model_id;
        manager.models = {...body.models,revision:project.revision+1};
        state.roles = [{...manager},...roles];
        project.revision++;
        data = {id:manager.id};
        break;
      }
      case `${api}/atlas/workers/redi/model-options`:
      case `${api}/atlas/workers/codex/model-options`:
      case `${api}/atlas/workers/claude_code/model-options`:
      case `${api}/atlas/workers/antigravity/model-options`:
      case `${api}/atlas/workers/pi/model-options`: {
        expect(init?.method).toBe('POST');
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('atlas');
        fixture.modelQueries.push(String(input));
        if (fixture.editor) {
          data = {models:url.includes('/redi/') ? [fixture.editor.chat, 'studio/research'] : [fixture.editor.worker, 'studio/worker']};
          break;
        }
        if (url.includes('/antigravity/') && fixture.waitForWorkers) {
          data = {models:['gateway/group/model-v3:fast']};
          break;
        }
        if (fixture.unavailable && url.includes('/antigravity/') && fixture.modelQueries.length === 1) throw new Error('Catalog unavailable');
        if (url.includes('/pi/') && fixture.modelQueries.filter(entry => entry === url).length === 1) throw new Error('Catalog unavailable');
        data = {models:url.includes('/redi/') ? ['studio/research','studio/worker'] : url.includes('/pi/') ? [] : url.includes('/claude_code/') ? ['sonnet[1m]','custom'] : ['fixture-a','fixture-b']};
        break;
      }
      case `${api}/atlas/execution`: {
        expect(init?.method).toBe('PATCH');
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('atlas');
        state.execution = JSON.parse(String(init?.body)).execution;
        project.revision++;
        data = {id:project.id};
        break;
      }
      case `${api}/north`: data = {...state,project:north,roles:[],repositories:[]}; break;
      case `${api}/north/work-items`: case `${api}/north/workers`: data = []; break;
      case `${api}/north/flower/threads`: data = {threads:[]}; break;
      case `${api}/atlas/work-seen/work-0`:
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('atlas');
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({update:'a'.repeat(64)});
        fixture.seen++;
        Reflect.deleteProperty(works[0],'unread_update');
        data=true;
        break;
      case `${api}/atlas/workers/worker_wait/cancel-wait`:
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe('atlas');
        expect(init?.method).toBe('POST');
        Reflect.deleteProperty(works[3],'queued_worker');
        data=true;
        break;
      case `${api}/atlas/work-items`: data = works; break;
      case `${api}/atlas/workers`: data = fixture.records.size ? [] : fixture.attempts.length ? fixture.attempts : [{work_id:'worker',role_id:'role-1',thread_id:'thread-2',work_item_id:'work-2',repository_id:'mobile',worker_agent_id:'codex',task,status:'running'}]; break;
      case `${api}/atlas/flower/threads`: data = {role_homes:fixture.homes,threads:[...fixture.branches, ...summaries.map((row,index) => ({thread_id:row.thread_id,title:row.title,project_role_id:works[index].role_id,run_status:'idle'}))]}; break;
      default: throw new Error(`Unexpected project presentation request: ${url}`);
    } return Response.json({ok:true,data});
  },events: async function* () {}});
  const ready = () => ({state:'ready',reason_code:'',retryable:false,safe_to_retry:false});
  const env = {env_id:() => 'presentation',env:() => ({permissions:{can_read:true,can_write:true,can_execute:true}}),resourceCacheAccess:() => ({phase:'ready',generation:1,authenticatedScope:'owner/presentation'}),
    aiReadinessController:{snapshot:ready,loading:()=>false,retryPending:()=>false,busyStartedAt:()=>null,startupElapsedMs:()=>null,longStartupReadySequence:()=>0,refresh:async()=>ready()},
  } as unknown as EnvContextValue;
  const dispose = render(() => <FloeProvider config={{storage:{enabled:false},theme:{defaultTheme:dark ? 'dark' : 'light',shellPresets:redevenShellPresets,defaultShellPreset:BUILT_IN_SHELL_THEME_DEFAULTS}}}><I18nProvider><EnvContext.Provider value={env}>
    <ActivityAppsMain activeId={() => 'projects'} activationMode="after-paint" renderFallback={() => <div data-project-loading="" />} views={[{id:'projects', render: () => <EnvProjectsPage />}]} />
  </EnvContext.Provider></I18nProvider></FloeProvider>,host);
  onTestFinished(() => {dispose();release();host.remove();localStorage.clear();}); return host;
}

async function openProjectCreation() {
  if (window.innerWidth <= 720) await page.getByRole('button',{name:'角色与工作'}).click();
  await page.getByRole('button',{name:'新建项目',exact:true}).click();
}

async function settleMotion(host: HTMLElement) {
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  await Promise.all(host.getAnimations({subtree:true}).filter(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))).map(animation => animation.finished.catch(() => undefined)));
}

async function openWorkerSettings(host: HTMLElement) {
  await page.getByRole('button',{name:'设置',exact:true}).click();
  // The controls mount outside the viewport while the companion slides in.
  const settings = host.querySelector<HTMLElement>('.pr-settings')!;
  await settleMotion(settings.closest<HTMLElement>('.pr-panels') ?? settings);
}

async function capture(host: HTMLElement) {
  await settleMotion(host);
  await page.screenshot({element:host});
}

it.each([
  [1560, 1000, false],
  [820, 720, true],
  [360, 780, false],
] as const)('fits long role model identities and capability names at %ipx', async (width, height, dark) => {
  await page.viewport(width, height);
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  fixture = example(true);
  await (commands as unknown as { installTerminalAgentIconRoutes: () => Promise<void> }).installTerminalAgentIconRoutes();
  const chat = 'prov_22ba782d-b613-44ee-a911-89455ed19c02/deepseek-v3.2';
  const worker = 'local/llama-3.3-70b-instruct-extended-context-production';
  fixture.editor = {
    chat,
    worker,
    skills: [
      'redeven-app-authoring',
      'redeven-automation-authoring',
      'redeven-environment',
      width === 360 ? 'redeven-' + 'a'.repeat(75) : 'redeven-tessiven',
    ],
  };
  mount(true, ['pi'], dark);
  if (width <= 720) await page.getByRole('button', { name: '角色与工作' }).click();
  await page.getByRole('button', { name: '编辑角色', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: '编辑角色' });
  const chatPicker = dialog.getByRole('combobox', { name: '对话模型' });
  await expect.element(chatPicker).toBeVisible();
  const group = dialog.getByRole('button', { name: '技能', exact: true });
  await expect.element(group).toHaveTextContent('让角色按指定步骤完成任务');
  expect(dialog.element().querySelector('.pr-catalog-row')).toBeNull();
  const panel = dialog.element() as HTMLElement;
  await capture(panel);
  for (const field of panel.querySelectorAll<HTMLElement>(
    '.pr-capabilities, .pr-model-fields, .pr-worker-picker, .pr-choice, .pr-definition',
  )) {
    expect(field.scrollWidth, field.className).toBeLessThanOrEqual(field.clientWidth + 1);
    expect(field.getBoundingClientRect().right).toBeLessThanOrEqual(panel.getBoundingClientRect().right);
  }
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  await expect.element(chatPicker).toHaveTextContent('deepseek-v3.2');
  expect(fixture.modelQueries).toHaveLength(0);
  expect(chatPicker.element().textContent).not.toContain('prov_');
  const execution = dialog.getByRole('combobox', { name: 'Pi · 执行模型' });
  await expect.element(execution).toHaveTextContent(worker);
  await page.elementLocator(panel.querySelector<HTMLLabelElement>('.pr-model-row label')!).click();
  const option = page.getByRole('option', { name: /deepseek-v3.2/ });
  await expect.element(option).toHaveTextContent(chat);
  const popup = option.element().closest<HTMLElement>('.pr-model-options')!;
  await settleMotion(popup);
  expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(width);
  expect(popup.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
  expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth + 1);
  await userEvent.keyboard('{Escape}');
  await expect.element(chatPicker).toHaveFocus();
  await expect.element(dialog).toBeVisible();
  await group.click();
  const picker = page.getByRole('dialog', { name: '技能', exact: true });
  const search = picker.getByRole('textbox');
  await expect.element(search).toHaveFocus();
  await expect.element(picker.getByRole('checkbox', { name: '环境管理' })).toBeEnabled();
  await expect.element(picker).toHaveTextContent('查看运行状态、启停环境并排查系统问题');
  if (dark) {
    await picker.getByText('自动化工作流', { exact: true }).click();
    await expect.element(picker.getByRole('checkbox', { name: '自动化工作流' })).toBeChecked();
  }
  await capture(picker.element() as HTMLElement);
  for (const field of [picker.element(), ...picker.element().querySelectorAll('.pr-catalog-results, .pr-choice')]) {
    expect(field.scrollWidth, field.className).toBeLessThanOrEqual(field.clientWidth + 1);
  }
  await search.fill('redeven-environment');
  expect(picker.getByRole('checkbox').elements()).toHaveLength(1);
  await userEvent.keyboard('{Escape}');
  await expect.element(search).toHaveValue('');
  await userEvent.keyboard('{Escape}');
  await expect.element(group).toHaveFocus();
  await expect.element(group).not.toHaveTextContent('已选');
  if (width === 1560) {
    await chatPicker.click();
    await page.getByRole('option', { name: 'studio/research' }).click();
    await chatPicker.click();
    await option.click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect.poll(() => fixture.editor?.saved).toBe(chat);
  }
});

it('retains the role draft and focus across writing mode and capability selection', async () => {
  await page.viewport(1440, 940);
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  fixture = example(true);
  fixture.editor = { chat: 'studio/research', worker: 'fixture-b', skills: ['Review', 'Test'] };
  mount(true);
  await page.getByRole('button', { name: '编辑角色', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: '编辑角色' });
  const group = dialog.getByRole('button', { name: '技能', exact: true });
  const picker = page.getByRole('dialog', { name: '技能', exact: true });
  const check = picker.getByRole('checkbox', { name: 'Review' });
  await group.click();
  await picker.getByText('Review', { exact: true }).click();
  await expect.element(check).toBeChecked();
  await picker.getByRole('button', { name: '确认', exact: true }).click();
  await expect.element(group).toHaveFocus();
  await expect.element(group).toHaveTextContent('已选 1');
  const expand = dialog.getByRole('button', { name: '展开编辑' });
  const soul = dialog.getByRole('textbox', { name: 'SOUL.md' });
  const previous = soul.element().getBoundingClientRect().width;
  await expand.click();
  await expect.element(soul).toHaveFocus();
  await soul.fill('Organize the next release.');
  await settleMotion(dialog.element() as HTMLElement);
  expect(soul.element().getBoundingClientRect().width).toBeGreaterThan(previous * 1.5);
  await userEvent.keyboard('{Escape}');
  await expect.element(expand).toHaveFocus();
  await expect.element(soul).toHaveValue('Organize the next release.');
  await group.click();
  await expect.element(check).toBeChecked();
  await picker.getByText('Review', { exact: true }).click();
  await expect.element(check).not.toBeChecked();
  await picker.getByRole('button', { name: '取消', exact: true }).click();
  await expect.element(group).toHaveFocus();
  await expect.element(group).toHaveTextContent('已选 1');
  expect(fixture.project.revision).toBe(1);
});

it('saves independent models for roles sharing one Worker and only loads options on demand', async () => {
  await page.viewport(1560,1000);
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  Object.assign(fixture.roles[1], {worker_agents:['codex'], models:{worker_agent_id:'codex',worker_model:'fixture-a',chat_model_id:'studio/worker',revision:1}});
  const host = mount(true);
  await openWorkerSettings(host);
  const manager = page.getByRole('button',{name:'编辑角色 · 管理员Redi'});
  const specialist = page.getByRole('button',{name:'编辑角色 · 移动端工程师'});
  await expect.element(specialist).toHaveTextContent('fixture-a');
  await manager.click();
  const dialog = page.getByRole('dialog',{name:'编辑角色'});
  await expect.element(dialog.getByRole('combobox',{name:'Worker Agent'})).toHaveTextContent('Codex');
  expect(fixture.modelQueries).toHaveLength(0);
  await dialog.getByRole('combobox',{name:'对话模型'}).click();
  await page.getByRole('option',{name:'studio/research'}).click();
  await dialog.getByRole('combobox',{name:'Codex · 执行模型'}).click();
  await page.getByRole('option',{name:'fixture-b'}).click();
  await capture(dialog.element() as HTMLElement);
  await dialog.getByRole('button',{name:'保存',exact:true}).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(manager).toHaveTextContent('studio/research');
  await expect.element(manager).toHaveTextContent('fixture-b');
  await expect.element(specialist).toHaveTextContent('fixture-a');
  expect(fixture.modelQueries).toHaveLength(2);
  await capture(host.querySelector<HTMLElement>('.pr-settings')!);
  expect(fixture.launches).toHaveLength(0);
});

it('switches chat and Worker models from the composer without losing the draft or changing global preferences', async () => {
  await page.viewport(1560,940);
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  const settings = await adapter(true).loadSettings();
  const profile = settings.model_profile!;
  const two = withModelDirectoryFixture({...settings,model_profile:{...profile,providers:[{...profile.providers[0],models:[...profile.providers[0].models,{model_name:'gpt-5-mini',context_window:400000,input_modalities:['text']}]}]}});
  const global = vi.fn();
  fixture.conversation = {loadSettings:async()=>two,loadModelDirectory:async()=>two.model_directory!,setThreadModel:global};
  const host = mount(true);
  const worker = page.getByRole('combobox',{name:'Codex · 执行模型'});
  await expect.element(worker).toBeVisible();
  const input = page.elementLocator(host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!);
  await input.fill('保留输入中的需求');
  await worker.click();
  await page.getByRole('option',{name:'fixture-b'}).click();
  await expect.element(worker).toHaveTextContent('fixture-b');
  await expect.poll(()=>fixture.project.revision).toBe(2);
  const trigger = page.elementLocator(host.querySelector<HTMLButtonElement>('button.flower-model-reasoning-model-trigger')!);
  await trigger.click();
  const mini = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item')).find(item=>item.title.includes('gpt-5-mini'));
  await expect.poll(()=>!!mini()).toBe(true);
  await page.elementLocator(mini()!).click();
  await expect.poll(()=>fixture.project.revision).toBe(3);
  await expect.element(trigger).toHaveTextContent('gpt-5-mini');
  await expect.element(input).toHaveValue('保留输入中的需求');
  await expect.element(worker).toHaveTextContent('fixture-b');
  expect(global).not.toHaveBeenCalled();
  expect(fixture.launches).toHaveLength(0);
  await capture(host);
});

it('changes the execution model from composer overflow on a phone', async () => {
  await page.viewport(360,780);
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  const host = mount(true);
  await expect.poll(()=>!!host.querySelector('.flower-composer-more-button')).toBe(true);
  const more = page.getByRole('button',{name:'更多输入选项'});
  await more.click();
  const worker = page.getByRole('combobox',{name:'Codex · 执行模型'});
  await expect.element(worker).toBeVisible();
  await worker.click();
  await page.getByRole('option',{name:'fixture-b'}).click();
  await expect.poll(()=>fixture.project.revision).toBe(2);
  if (more.element().getAttribute('aria-expanded')!=='true') await more.click();
  await expect.element(worker).toHaveTextContent('fixture-b');
  expect(worker.element().getBoundingClientRect().right).toBeLessThanOrEqual(360);
  await capture(document.body);
  await worker.click();
  await page.getByRole('option',{name:'更换 Worker Agent'}).click();
  await expect.element(page.getByRole('dialog',{name:'编辑角色'})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(fixture.launches).toHaveLength(0);
});

it('keeps a legacy role unbound until a single Agent and its model are confirmed', async () => {
  await page.viewport(1400,950);
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  fixture.unavailable = true;
  const host = mount(true,['codex','pi']);
  await openWorkerSettings(host);
  const manager = page.getByRole('button',{name:'编辑角色 · 管理员Redi'});
  await expect.element(manager).toHaveTextContent('选择 Worker');
  await manager.click();
  const dialog = page.getByRole('dialog',{name:'编辑角色'});
  const agent = dialog.getByRole('combobox',{name:'Worker Agent'});
  const save = dialog.getByRole('button',{name:'保存',exact:true});
  await agent.click();
  await page.getByRole('option',{name:/Antigravity CLI/}).click();
  await expect.element(save).toBeDisabled();
  await dialog.getByRole('combobox',{name:/Antigravity CLI · 执行模型/}).click();
  await page.getByRole('button',{name:/重试/}).click();
  await page.getByRole('option',{name:'fixture-a'}).click();
  await agent.click();
  await page.getByRole('option',{name:/Claude Code/}).click();
  await expect.element(save).toBeDisabled();
  await dialog.getByRole('combobox',{name:/Claude Code · 执行模型/}).click();
  await page.getByRole('option',{name:'sonnet[1m]'}).click();
  await save.click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(manager).toHaveTextContent('Claude Code · sonnet[1m]');
  expect(fixture.launches).toHaveLength(0);
});

it('keeps single-role delegation clear in a compact dark panel with reduced motion', async () => {
  await page.viewport(352,820);
  const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  await media.emulateMediaPreferences({reducedMotion:'reduce'});
  onTestFinished(async () => {
    document.documentElement.classList.remove('dark');
    await media.emulateMediaPreferences({reducedMotion:'no-preference'});
  });
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  const host = mount(true);
  document.documentElement.classList.add('dark');
  await openProjectCreation();
  const creation = page.getByRole('dialog',{name:'新建项目'});
  await creation.getByRole('textbox').first().fill('Studio');
  await creation.getByRole('button',{name:'新建项目'}).click();
  await expect.element(page.getByRole('heading',{name:'Studio'})).toBeVisible();
  await page.getByRole('button',{name:'角色与工作'}).click();
  await page.getByRole('button',{name:'设置',exact:true}).click();
  const panel = page.getByRole('tabpanel');
  const manager = panel.getByRole('button',{name:'编辑角色 · 管理员Redi'});
  await expect.element(manager).toHaveTextContent('Codex');
  const limit = panel.getByRole('spinbutton').first();
  await limit.fill('2');
  await panel.getByRole('button',{name:'取消',exact:true}).click();
  await expect.element(limit).toHaveValue(8);
  await capture(host);
  expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth + 1);
  expect(host.querySelector('.pr-policy')!.getAnimations({subtree:true})).toHaveLength(0);
  expect(fixture.launches).toHaveLength(0);
});

it.each([[1440,'light'],[1120,'dark'],[360,'drawer']] as const)('expands parallel Workers under a conversation and inspects the chosen run at %ipx (%s)', async (width,appearance) => {
  await page.viewport(width,880);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  fixture.roles = [];
  const titles = ['最近 24 小时的 AI 新闻简报','管理 floegence 目录 · 分支','管理 floegence 目录'];
  const goals = ['用 Pi 检索并核实过去二十四小时发布的人工智能新闻与技术动态','核实来源与发布时间'];
  const request = '用 Pi 整理一份最近 24 小时的 AI 新闻简报，附上原始来源。';
  fixture.summaries = titles.map((title,index) => thread({...fixture.summaries[index],title,messages:[
    {id:'request',role:'user',turn_id:'review',status:'complete',created_at_ms:1,content:request},
    {id:'reply',role:'assistant',turn_id:'review',status:'complete',created_at_ms:2,content:'正在检索新闻并核对来源。简报会按主题整理，列出发布时间和原文链接。'},
  ]}));
  fixture.works = titles.map((_,index) => ({...fixture.works[index],goal:goals[index] ?? '仓库整理',repository_id:'',role_id:'manager',status:index < 2 ? 'running' : 'verified',latest_thread_id:index < 2 ? 'thread-0' : 'thread-2',acceptance_criteria:'仅收录可核实的首发内容。'}));
  fixture.attempts = goals.map((goal,index) => ({work_id:'run-' + index,work_item_id:'work-' + index,worker_agent_id:index ? 'codex' : 'pi',task:goal + '。按主题去重，保留每篇文章的原始链接，注明发布时区。',thread_id:'thread-0',role_id:'manager',started_at_ms:Date.now() - (index ? 65000 : 130000),status:'running',progress:{phase:'worker',pid:49333+index}}));
  const host = mount(true,undefined,appearance === 'dark');
  await expect.element(page.getByText(request)).toBeVisible();
  const transcript = host.querySelector('.flower-chat-transcript');
  if (width < 720) await page.getByRole('button',{name:'角色与工作'}).click();
  const group = page.getByRole('group',{name:titles[0],exact:true});
  await expect.element(group).toBeVisible();
  const shell = getComputedStyle(host.querySelector('.pr-page')!);
  const lightness = (color: string) => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.fillStyle = color;
    canvas.fillRect(0,0,1,1);
    const [red,green,blue] = canvas.getImageData(0,0,1,1).data;
    return .2126*red + .7152*green + .0722*blue;
  };
  const contrast = lightness(shell.color) - lightness(shell.backgroundColor);
  expect(appearance === 'dark' ? contrast : -contrast).toBeGreaterThan(100);
  const toggle = page.elementLocator(group.element().querySelector<HTMLElement>('.pr-worker-toggle')!);
  const inspect = group.getByRole('button',{name:/^Pi ·/});
  await toggle.click();
  await expect.element(toggle).toHaveAttribute('aria-expanded','false');
  await userEvent.keyboard('{Enter}');
  await expect.element(inspect).toBeVisible();
  const task = inspect.element().querySelector<HTMLElement>('.pr-worker-task')!;
  expect.soft(task.scrollWidth).toBeGreaterThan(task.clientWidth);
  expect.soft(task.scrollHeight).toBeLessThanOrEqual(task.clientHeight);
  expect.soft(getComputedStyle(task)).toMatchObject({whiteSpace:'nowrap',textOverflow:'clip',overflow:'hidden'});
  expect.soft(inspect.element().getAttribute('title')).toContain(goals[0]);
  const running = (root: Element) => root.querySelector('.pr-running')?.getAnimations({subtree:true}).some(motion => motion.playState === 'running' && motion.effect?.getTiming().iterations === Infinity);
  expect.soft(running(inspect.element())).toBe(true);
  await capture(document.body);
  await inspect.click();
  const panel = page.getByRole('tabpanel');
  await expect.element(panel.getByText('PID 49333')).not.toBeVisible();
  await expect.element(panel.getByText('等待首次输出')).toBeVisible();
  await expect.element(panel.getByText('PID 49334')).not.toBeInTheDocument();
  expect.soft(running(panel.element())).toBe(true);
  expect(host.querySelector('.flower-chat-transcript')).toBe(transcript);
  expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth + 1);
  await capture(document.body);
  if (width < 720) {
    for (const control of panel.element().querySelectorAll('.pr-runs .pr-stop,.pr-run-brief summary,.pr-output-heading button')) {
      expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(40);
      expect(control.getBoundingClientRect().width).toBeGreaterThanOrEqual(40);
    }
  }
  await panel.getByText('运行详情').click();
  await expect.element(panel.getByText('PID 49333')).toBeVisible();
  await expect.element(panel.getByText(fixture.attempts[0].task)).toBeVisible();
  await capture(document.body);
  expect(fixture.launches).toHaveLength(0);
});

it('keeps each Worker in place when parallel runs finish, fail or are interrupted', async () => {
  await page.viewport(1240,820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  const media = commands as unknown as {emulateMediaPreferences: (value: {reducedMotion: 'reduce' | 'no-preference'}) => Promise<void>};
  await media.emulateMediaPreferences({reducedMotion:'reduce'});
  onTestFinished(async () => { await media.emulateMediaPreferences({reducedMotion:'no-preference'}); });
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  const agents = ['pi','codex','opencode','claude_code'];
  const outcomes = ['review','failed','interrupted','cancelled'];
  fixture.works.forEach((work,index) => Object.assign(work,{role_id:'role-0',latest_thread_id:'thread-0',status:'running',last_run_id:'run-' + index,last_worker_agent_id:agents[index]}));
  fixture.attempts = fixture.works.map((work,index) => ({work_id:'run-' + index,work_item_id:work.work_item_id,worker_agent_id:agents[index],task:work.goal,thread_id:'thread-0',role_id:'role-0',started_at_ms:Date.now(),status:'running',progress:{phase:'worker',pid:49000 + index}}));
  const host = mount();
  await expect.poll(() => host.querySelectorAll('.pr-worker-tree .pr-running').length).toBe(4);
  const marks = Array.from(host.querySelectorAll('.pr-running'));
  expect(marks.every(mark => !mark.getAnimations({subtree:true}).length)).toBe(true);
  const rows = Array.from(host.querySelectorAll<HTMLElement>('.pr-worker-row'));
  const list = rows[0].closest('.pr-thread')!;
  const geometry = () => rows.map(row => [row.offsetTop,row.offsetHeight,row.querySelector('.pr-worker-task')!.getBoundingClientRect().left]);
  const before = geometry();
  fixture.works.forEach((work,index) => { work.status = outcomes[index]; });
  fixture.attempts.forEach((run,index) => { run.status = index ? outcomes[index] : 'completed'; });
  await expect.poll(() => rows.map(row => row.dataset.state),{timeout:8000}).toEqual(outcomes);
  expect(rows.every(row => row.isConnected && row.querySelector('.pr-outcome'))).toBe(true);
  expect(geometry()).toEqual(before);
  expect(list.querySelector('.pr-running,.pr-stop,.pr-unread')).toBeNull();
  expect(list.querySelectorAll('.pr-inspect')).toHaveLength(4);
  await capture(host);
});

it.each([[1440, 'light'], [1120, 'dark'], [360, 'drawer']] as const)('follows live Worker steps independently of report pages at %ipx (%s)', async (width, appearance) => {
  await page.viewport(width, 900);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  fixture = example(true);
  const work = fixture.works[2];
  Object.assign(work, {last_run_id:'live',last_worker_agent_id:'codex'});
  const run = {project_id:'atlas', work_item_id:work.work_item_id, worker_agent_id:'codex', worker_tools:['legacy_tool'],
    task:'验证 **导航历史**', started_at_ms:Date.now()-61000, status:'running', progress:{phase:'worker',revision:'a'}};
  const active = {seq:5, kind:'command', tool:'command_execution', detail:'pnpm test -- navigation', state:'running', output:'Running 12 tests…'};
  const steps = [
    {seq:1, kind:'search', tool:'grep', state:'completed'},
    {seq:2, kind:'read', tool:'file_read', detail:'NavigationHistory.ts', state:'completed'},
    {seq:3, kind:'edit', tool:'file_change', detail:'NavigationHistory.ts', state:'completed'},
    {seq:4, kind:'command', tool:'command_execution', detail:'pnpm run typecheck', output:'No errors', state:'completed', exit_code:0}, active,
  ];
  const output: string[] = [];
  const record = {runs:[{...run,work_id:'live'}, {...run,work_id:'previous',ended_at_ms:Date.now(),status:'failed'}],
    output:{live:output,previous:['上次任务已中断']}, activity:{live:{steps}}};
  fixture.records.set(work.work_item_id, record);
  if (appearance === 'dark') {
    const media = commands as unknown as {emulateMediaPreferences: (value: {reducedMotion: 'reduce' | 'no-preference'}) => Promise<void>};
    await media.emulateMediaPreferences({reducedMotion:'reduce'});
    onTestFinished(async () => { await media.emulateMediaPreferences({reducedMotion:'no-preference'}); });
  }
  const host = mount(false, undefined, appearance === 'dark');
  if (width < 720) await page.getByRole('button',{name:'角色与工作'}).click();
  await page.getByRole('button',{name:'Codex · ' + work.goal}).click();
  const panel = page.getByRole('tabpanel');
  const runs = panel.getByRole('region',{name:'执行记录'});
  const progress = runs.getByRole('region',{name:'执行过程'});
  await expect.element(progress.getByText(active.output)).toBeVisible();
  const liveSteps = progress.element();
  const liveCommand = liveSteps.querySelectorAll('li')[4];
  expect(progress.element().querySelectorAll('li')).toHaveLength(5);
  expect(runs.element().textContent).not.toContain('legacy_tool');
  expect(runs.element().textContent).not.toContain('等待首次输出');
  expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth + 1);
  await capture(host);
  const first = progress.getByRole('button',{name:/pnpm run typecheck/});
  await first.click();
  active.output = '11 passed\n<img src=x> **literal**';
  run.progress.revision = 'b';
  await expect.poll(() => progress.element().querySelectorAll('pre')[1]?.textContent).toBe(active.output);
  await expect.element(first).toHaveFocus();
  expect(progress.element().querySelector('img')).toBeNull();
  expect(progress.element().querySelectorAll('li')).toHaveLength(5);
  if (width === 1440) {
    await first.click();
    (document.activeElement as HTMLElement)?.blur();
    active.output = 'long\n'.repeat(90) + 'latest';
    run.progress.revision = 'c';
    const scroller = panel.element();
    const offsets = new Set<number>();
    const sample = () => offsets.add(scroller.scrollTop);
    scroller.addEventListener('scroll',sample);
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(200);
    await expect.poll(() => offsets.size).toBeGreaterThan(1);
    scroller.removeEventListener('scroll',sample);
    scroller.scrollTop = 0;
    const jump = progress.getByRole('button',{name:'回到最新进度'});
    await expect.element(jump).toBeVisible();
    active.output += '\nnew step';
    run.progress.revision = 'd';
    await expect.poll(() => progress.element().querySelector('pre')?.textContent).toBe(active.output);
    expect(scroller.scrollTop).toBe(0);
    await jump.click();
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(200);
  }
  active.output = '12 passed';
  active.state = 'completed';
  output.push('## 导航测试\n\n已通过 **12 项检查**。');
  Object.assign(record.runs[0], {ended_at_ms:Date.now(),status:'completed',progress:undefined});
  await expect.element(runs.getByRole('heading',{name:'导航测试'})).toBeVisible();
  expect(progress.element()).toBe(liveSteps);
  expect(progress.element().querySelectorAll('li')[4]).toBe(liveCommand);
  expect(liveSteps.compareDocumentPosition(runs.element().querySelector('.pr-output')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await expect.element(progress.getByRole('button',{name:/执行过程/})).toHaveAttribute('aria-expanded','false');
  if (appearance === 'dark') expect(liveSteps.querySelector('.pr-activity-fold')!.getAnimations()).toHaveLength(0);
  await capture(host);
  await progress.getByRole('button',{name:/执行过程/}).click();
  await progress.getByRole('button',{name:/pnpm test -- navigation/}).click();
  await expect.element(progress.getByText('12 passed')).toBeVisible();
  await runs.getByRole('combobox',{name:'执行历史'}).click();
  await page.getByRole('option',{name:/第 1 次执行/}).click();
  await expect.element(runs.getByText('上次任务已中断')).toBeVisible();
  await expect.element(progress).not.toBeInTheDocument();
});

it.each([[1440, 'light'], [1120, 'dark'], [360, 'drawer']] as const)('reads a historical Worker report separately from its commands at %ipx (%s)', async (width, appearance) => {
  await page.viewport(width, 900);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  fixture = example(true);
  const work = fixture.works[2];
  Object.assign(work, {status:'failed',last_run_id:'latest',last_worker_agent_id:'pi'});
  const start = new Date(2026,11,18,2,18,57).getTime();
  const run = {project_id:'atlas', work_item_id:work.work_item_id, worker_agent_id:'pi', worker_model:'studio/reader',
    task:'检查 **导航历史**，保留 `activeTab` 的选择。\n![示例](https://example.invalid/track.png) [本地](/internal) <img src=x>', started_at_ms:start, ended_at_ms:start + 411000, acknowledged:true};
  const command = 'cat README.md && npm run check';
  const output = '# Atlas\n\nRun **navigation** tests before publishing.\n\n12 checks passed.';
  const step = (command: string, exit_code: number, output: string) => 'Running in selected repository: ' + command + '\n'
    + JSON.stringify({command,exit_code,output}).replaceAll('&', '\\u0026') + '\n';
  const log = step(command,0,output) + step('npm test -- navigation',1,'failure\n'.repeat(100))
    + step('npm test -- navigation',0,'12 passed');
  const report = ['## 导航检查', '', '已保留 **当前标签**。返回时会恢复先前选择。', '', '- 修复 `activeTab` 被重置的问题', '- 补充 [测试说明](https://example.org/docs)', '',
    '| 手势 | 结果 |', '| --- | --- |', '| 侧滑返回 | 通过 |', '', '```js', 'const tab = navigation.history.currentEntry.getState().activeTab ?? defaultTab;', '```'].join('\n');
  fixture.records.set(work.work_item_id, {runs:[
    {...run,work_id:'latest',status:'failed',started_at_ms:start+600000,ended_at_ms:start+612000,acknowledged:false,notice:'测试未通过。'},
    {...run,work_id:'previous',status:'completed'},
  ],output:{latest:['未通过 **离线检查**。'],previous:[log.slice(0,100),log.slice(100) + report.slice(0,17),report.slice(17)]}});
  if (appearance === 'dark') {
    const media = commands as unknown as {emulateMediaPreferences: (value: {reducedMotion: 'reduce' | 'no-preference'}) => Promise<void>};
    await media.emulateMediaPreferences({reducedMotion:'reduce'});
    onTestFinished(async () => { await media.emulateMediaPreferences({reducedMotion:'no-preference'}); });
  }
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  onTestFinished(() => { write.mockRestore(); });
  const host = mount(false, undefined, appearance === 'dark');
  if (width < 720) await page.getByRole('button',{name:'角色与工作'}).click();
  await page.getByRole('button',{name:'Pi · ' + work.goal}).click();
  const panel = page.getByRole('tabpanel');
  const runs = panel.getByRole('region',{name:'执行记录'});
  await expect.element(runs.getByText('测试未通过。')).toBeVisible();
  await expect.poll(() => runs.element().querySelector('.pr-output strong')?.textContent).toBe('离线检查');
  const picker = runs.getByRole('combobox',{name:'执行历史'});
  await expect.element(picker).toHaveTextContent('第 2 次执行 · 最新');
  await picker.click();
  await capture(document.body);
  const first = page.getByRole('option',{name:/第 1 次执行.*已完成/});
  await expect.element(first).toHaveTextContent('02:18:57');
  await first.click();
  await expect.element(runs.getByRole('heading',{name:'导航检查'})).toBeVisible();
  await expect.element(runs.getByText('当前标签',{exact:true})).toBeVisible();
  expect(runs.element().querySelectorAll('li')).toHaveLength(2);
  expect(runs.element().querySelector('table td')?.textContent).toBe('侧滑返回');
  expect(runs.element().querySelector('pre code')?.textContent).toContain('const tab');
  expect(runs.element().querySelector('img[src*=track], img[src=x], a[href="/internal"]')).toBeNull();
  expect(runs.element().querySelector('a[href="https://example.org/docs"]')?.getAttribute('rel')).toContain('noopener');
  await expect.element(runs.getByText('测试未通过。')).not.toBeInTheDocument();
  expect(runs.element().textContent).not.toContain('exit_code');
  expect(runs.element().querySelectorAll('.pr-command')).toHaveLength(3);
  expect(runs.element().querySelector('.pr-commands')!.compareDocumentPosition(runs.getByRole('heading',{name:'导航检查'}).element()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(runs.element().querySelector('.pr-command [data-error=true]')?.textContent).toContain('1');
  expect(runs.element().querySelector('.pr-command[open]')).toBeNull();
  const code = runs.element().querySelector('pre:has(code)')!;
  expect(code.scrollWidth).toBeLessThanOrEqual(code.clientWidth + 1);
  if (appearance === 'dark') expect(runs.element().getAnimations({subtree:true})).toHaveLength(0);
  expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth + 1);
  await capture(host);
  await runs.getByRole('button',{name:'复制 输出'}).click();
  expect(write).toHaveBeenLastCalledWith(report);
  await runs.getByText('运行详情').click();
  expect(runs.element().querySelector('.pr-run-brief strong')?.textContent).toBe('导航历史');
  await runs.getByText('运行详情').click();
  await runs.getByRole('code').filter({hasText:command}).click();
  expect(runs.element().querySelector('.pr-command[open] > .pr-command-body > pre')?.textContent).toBe(output);
  expect(runs.element().querySelector('script')).toBeNull();
  await capture(host);
  await runs.getByRole('button',{name:'原文'}).click();
  expect(runs.element().querySelector('.pr-output-raw')?.textContent).toBe(log + report);
  await runs.getByRole('button',{name:'复制 原文'}).click();
  expect(write).toHaveBeenLastCalledWith(log + report);
  panel.element().scrollTop = panel.element().scrollHeight;
  expect(panel.element().scrollTop).toBeGreaterThan(0);
  await expect.poll(() => picker.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(panel.element().getBoundingClientRect().top - 1);
  await picker.click();
  await userEvent.keyboard('{Home}{Enter}');
  await expect.element(picker).toHaveTextContent('第 2 次执行');
  expect(panel.element().scrollTop).toBe(0);
  await expect.element(runs.getByText('离线检查',{exact:true})).toBeVisible();
  expect(runs.element().textContent).not.toContain('导航检查');
  expect(fixture.launches).toHaveLength(0);
});

it('keeps a long delegation in run details when its goal matches the chat title', async () => {
  await page.viewport(1240,800);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  const brief = '检查返回手势。';
  const task = brief + '针对系统侧滑与屏幕按钮逐项验证导航历史，分别记录复现条件、页面状态和预期行为。'.repeat(10);
  fixture.attempts = [{work_id:'run-nav',work_item_id:'work-2',worker_agent_id:'codex',task,thread_id:'thread-2',role_id:'role-1',started_at_ms:Date.now(),status:'running',progress:{phase:'worker',pid:49111}}];
  const host = mount();
  const chat = page.getByRole('group',{name:fixture.works[2].goal, exact:true});
  await chat.getByRole('button',{name:fixture.works[2].goal, exact:true}).click();
  const worker = chat.element().querySelector<HTMLButtonElement>('.pr-inspect')!;
  expect(worker.offsetHeight).toBeLessThanOrEqual(48);
  expect(worker.textContent).toBe(brief);
  worker.click();
  const panel = page.getByRole('tabpanel');
  await expect.element(panel.getByText('运行详情')).toBeVisible();
  await capture(host);
  await panel.getByText('运行详情').click();
  await expect.element(panel.getByText(task)).toBeVisible();
  expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth + 1);
});

it('opens another conversation’s live decision without switching the current draft or revealing its history', async () => {
  await page.viewport(1280,800);
  fixture = example(false);
  const source = fixture.summaries[1];
  const execution = {turn_id:'review',run_id:'remote-run'};
  const interaction: FlowerRuntimeInteraction = {...execution,kind:'input',id:'location',resolved:false,
    input:{summary:'',questions:[{id:'city',kind:'write',prompt:'Which city?'}]}};
  const pages = new Map(fixture.summaries.map(seed => [seed.thread_id,publishedTranscript(seed, [
    {...execution,created_at:'2026-12-01T12:00:00Z',revision:1,key:{kind:'item',id:'first'},item:{kind:'user',canonical_ordinal:1,text:'History for ' + seed.thread_id}},
  ],0,{current:seed===source ? {...execution,activity:'active',attention:{input_count:1},interactions:[interaction]} : {activity:'idle'}})]));
  fixture.conversation = {
    reading:{...pages.get(source.thread_id)!.reading,page:(id,...args)=>pages.get(id)!.reading.page(id,...args)},
    loadHistory:(id,...args)=>pages.get(id)!.loadHistory(id,...args),
  };
  fixture.attention=[{thread_id:source.thread_id,project_role_id:'role-0',title:'Destination',run_status:'waiting_user',active_run_id:execution.run_id}];
  const host = mount();
  await expect.element(page.getByText('History for thread-0')).toBeVisible();
  const editor = host.querySelector<HTMLTextAreaElement>('.pr-composer textarea')!;
  await page.elementLocator(editor).fill('Keep this draft');
  await page.getByRole('button',{name:'Worker status',exact:true}).click();
  const panel = page.getByRole('tabpanel');
  await panel.getByText('Destination',{exact:true}).click();
  await expect.element(panel.getByText('Which city?')).toBeVisible();
  await expect.element(panel.getByRole('textbox')).toBeEnabled();
  expect(panel.element().textContent).not.toContain('History for thread-1');
  expect(host.querySelectorAll('.pr-composer')).toHaveLength(1);
  await panel.getByRole('button',{name:'Workers',exact:true}).click();
  expect(host.querySelector('.pr-composer textarea')).toBe(editor);
  expect(editor.value).toBe('Keep this draft');
  await expect.element(page.getByText('History for thread-0')).toBeVisible();
});

it('returns to the first conversation without hiding warm content or rebuilding the layout', async () => {
  await page.viewport(1280,800);
  fixture = example(false);
  const at = '2026-12-01T12:00:00Z';
  const report = '| Topic | Time | Details |\n| --- | --- | --- |\n' + Array.from({length:32},(_,index) => '| Section ' + index + ' | 12:00 | Confirmed with the source |').join('\n');
  const pages = new Map(fixture.summaries.map((seed,index) => [seed.thread_id, publishedTranscript(seed, [
    {turn_id:'review',run_id:'media-run',created_at:at,revision:1,key:{kind:'item',id:'question-' + seed.thread_id},item:{kind:'user',canonical_ordinal:1,text:seed.title}},
    {turn_id:'review',run_id:'media-run',created_at:at,revision:1,key:{kind:'item',id:seed.thread_id},item:{kind:'assistant',canonical_ordinal:2,final:true,text:(index ? '' : report + '\n\n') + 'Message: ' + seed.title}},
  ],0,{turns:{review:{run_id:'media-run',started_at:at,ended_at:at,outcome:'completed',elapsed_ms:0,waiting_ms:0,work_duration_ms:0,final_boundary_complete:true}}})]));
  fixture.conversation = {
    connectLiveStream:async function* ({signal}) {
      yield {schema_version:3,kind:'ready',observer_id:'project-observer',baseline_complete:true,summaries:fixture.summaries};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
    },
    reading:{...pages.get('thread-0')!.reading,page:(id,...args) => pages.get(id)!.reading.page(id,...args)},
    loadHistory:(id,...args) => pages.get(id)!.loadHistory(id,...args),
  };
  const host = mount();
  const message = (index: number) => 'Message: ' + fixture.summaries[index].title;
  await expect.element(page.getByText(message(0))).toBeVisible();
  const first = host.querySelector<HTMLButtonElement>('.pr-thread > .pr-work')!;
  const second = host.querySelectorAll<HTMLButtonElement>('.pr-thread > .pr-work')[1];
  const transcript = host.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const composer = host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  host.querySelector<HTMLButtonElement>('.pr-new-thread')!.click();
  await expect.element(page.getByText(message(0))).not.toBeInTheDocument();
  second.click();
  await expect.element(page.getByText(message(1))).toBeVisible();
  expect.soft(pages.get('thread-1')!.loadHistory).toHaveBeenCalledTimes(1);
  await settleMotion(host);
  const height = () => host.querySelector('.pr-conversation__head')!.getBoundingClientRect().height;
  await page.getByRole('button',{name:'Worker status',exact:true}).click();
  await expect.element(page.getByRole('tabpanel')).toBeVisible();
  await settleMotion(host);
  const baseline = height();
  const tree = host.querySelector<HTMLElement>('.pr-tree')!;
  const group = first.closest('.pr-branches')!;
  const positions = () => [tree,first,second,composer,transcript].flatMap(element => {
    const rect = element.getBoundingClientRect();
    return [rect.left,rect.top,rect.width,rect.height];
  });
  const layout = positions();
  const detached: Node[] = [];
  const guard = new MutationObserver(records => {
    for (const record of records) for (const removed of record.removedNodes) if (removed.contains(tree)) detached.push(removed);
  });
  guard.observe(host,{subtree:true,childList:true});
  onTestFinished(() => guard.disconnect());
  for (const target of [first,second,first]) {
    target.click();
    for (let frame = 0; frame < 8; frame++) {
      await new Promise(requestAnimationFrame);
      expect(detached, 'workspace removed during conversation switch').toHaveLength(0);
      expect(tree.isConnected && target.isConnected).toBe(true);
      expect([getComputedStyle(tree).opacity,getComputedStyle(group).opacity]).toEqual(['1','1']);
      expect(positions()).toEqual(layout);
      expect(host.querySelector('.flower-chat-transcript')).toBe(transcript);
      expect(host.querySelector('.flower-composer textarea')).toBe(composer);
      expect.soft(height(), 'header frame ' + frame).toBe(baseline);
      expect.soft(transcript.getAttribute('aria-busy'), 'loading frame ' + frame).toBeNull();
      const answer = page.getByText(message(target === first ? 0 : 1)).element();
      const rect = answer.getBoundingClientRect();
      expect(rect.height).toBeGreaterThan(0);
      expect(rect.top).toBeGreaterThanOrEqual(transcript.getBoundingClientRect().top);
      expect(rect.bottom).toBeLessThanOrEqual(composer.getBoundingClientRect().top);
      expect(answer.contains(document.elementFromPoint(rect.left + 4,rect.top + rect.height / 2))).toBe(true);
    }
  }
});

it('keeps the whole conversation title stable on selection and hover', async () => {
  await page.viewport(1200,800);
  fixture = example(true);
  const title = '管理 floegence 目录 · 分支 / ' + 'LongPathSegment'.repeat(3);
  fixture.summaries[0] = thread({...fixture.summaries[0],title});
  const host = mount();
  await expect.element(page.getByText(fixture.question)).toBeVisible();
  const label = host.querySelector<HTMLElement>('.pr-thread .pr-work-title')!;
  const style = () => [getComputedStyle(label).font, getComputedStyle(label).fontWeight, label.offsetWidth, label.offsetHeight];
  const selected = style();
  await userEvent.hover(label);
  expect.soft(style()).toEqual(selected);
  host.querySelectorAll<HTMLButtonElement>('.pr-thread > .pr-work')[1].click();
  expect.soft(style()).toEqual(selected);
  expect.soft(label.textContent).toBe(title);
  expect.soft(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  expect.soft(getComputedStyle(label)).toMatchObject({whiteSpace:'nowrap',textOverflow:'clip',overflow:'hidden'});
  expect.soft(label.scrollHeight).toBeLessThanOrEqual(label.clientHeight);
  expect(getComputedStyle(label).textOverflow).not.toBe('ellipsis');
});

it('opens a fork from an answer in the same Project role and work item', async () => {
  await page.viewport(1280,800);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  fixture = example(false);
  const source = fixture.summaries[0];
  const branch = thread({...source, thread_id:'branch',title:'Plan branch'});
  const at = '2026-12-01T12:00:00Z';
  const base = {turn_id:'review',run_id:'media-run',created_at:at,revision:1};
  const history = (seed: typeof source) => publishedTranscript(seed, [
    {...base,key:{kind:'item',id:'request'},item:{kind:'user',canonical_ordinal:1,text:fixture.question}},
    {...base,key:{kind:'item',id:'reply'},item:{kind:'assistant',final:true,canonical_ordinal:2,text:seed.messages[1].content}},
  ],0,{turns:{review:{run_id:base.run_id,started_at:at,ended_at:at,outcome:'completed',elapsed_ms:0,waiting_ms:0,work_duration_ms:0,final_boundary_complete:true}}});
  const original = history(source);
  const forked = history(branch);
  const forkThread = vi.fn<NonNullable<FlowerSurfaceAdapter['forkThread']>>(async () => {
    Object.assign(fixture.works[0],{conversation_ids:[source.thread_id,branch.thread_id]});
    fixture.branches.push({thread_id:branch.thread_id,title:branch.title,project_role_id:'role-0',run_status:'idle'});
    return branch;
  });
  fixture.conversation = {forkThread,reading:original.reading,
    loadHistory:(id,...args) => (id === branch.thread_id ? forked : original).loadHistory(id,...args)};
  const host = mount();
  await page.getByRole('button',{name:'Fork from this answer'}).click();
  await expect.element(page.getByRole('button',{name:'Plan branch'})).toHaveAttribute('aria-current','true');
  await expect.poll(() => forked.loadHistory.mock.calls.length).toBeGreaterThan(0);
  await expect.element(page.getByText(fixture.question)).toBeVisible();
  expect(forkThread).toHaveBeenCalledExactlyOnceWith(source.thread_id,expect.objectContaining({source_item_id:'reply'}));
  expect(host.querySelector('.flower-error-card')).toBeNull();
  expect(fixture.launches).toHaveLength(0);
});

it.each([1280,390])('opens archived Project history without a composer at %ipx', async width => {
  await page.viewport(width,800);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  fixture.project.archived = true;
  const host = mount();
  await expect.element(page.getByRole('heading',{name:'Northline'})).toBeVisible();
  if (width < 720) await page.getByRole('button',{name:'角色与工作'}).click();
  await page.getByRole('button',{name:'已归档项目'}).click();
  const archive = page.getByRole('dialog',{name:'已归档项目'});
  await expect.element(archive.getByRole('textbox')).toHaveFocus();
  await capture(document.body);
  expect(archive.element().scrollWidth).toBeLessThanOrEqual(archive.element().clientWidth);
  await archive.getByRole('button',{name:/^Atlas Studio/}).click();
  await expect.element(page.getByText(fixture.question)).toBeVisible();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(page.getByText('已归档 · 只读',{exact:false})).toBeVisible();
  expect(host.querySelector('.pr-composer')).toBeNull();
  if (width > 720) await expect.element(page.getByRole('combobox',{name:'项目',exact:true})).toHaveTextContent('Atlas Studio');
  expect(fixture.launches).toHaveLength(0);
  await capture(host);
});

it.each([1680, 390])('keeps role progress aligned and the answer before the final reply at %ipx', async width => {
  await page.viewport(width, 820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  fixture = example(true);
  Object.assign(fixture.roles[0], {manager:true, avatar:'', name:'Project Manager'});
  const seed = fixture.summaries[0];
  const answer = '只使用核心库';
  const at = '2026-12-01T12:00:00Z';
  const execution = { turn_id: 'review', run_id: 'review-run' };
  const base = { ...execution, created_at: at, revision: 1 };
  const asked: FlowerRuntimeInteraction = { ...execution, kind: 'input', id: 'choose', resolved: false,
    input: { summary: '', questions: [{ id: 'scope', kind: 'select_or_write', prompt: '哪些仓库可以定义共享接口？',
      choices: [{ choice_id: 'core', label: answer, value: answer }] }] } };
  const result = '共享接口将放在核心库中，移动端只需引用它。';
  const process: ReadingNode = { ...base, key: { kind: 'process', id: execution.turn_id }, tool_count: 4 };
  const tool: ReadingNode = { ...base, key: { kind: 'item', id: 'survey' }, tool: { name: 'terminal_exec', status: 'success' } };
  let version = 1;
  const history = () => {
    const waiting = version === 2;
    const done = version === 4;
    const roots: ReadingNode[] = [{ ...base, key: { kind: 'item', id: 'request' }, item: { kind: 'user', canonical_ordinal: 1, text: fixture.question } }, process];
    const children = [tool];
    if (version >= 2) children.push({ ...base, key: { kind: 'item', id: 'interaction:choose' }, item: { kind: 'interaction', canonical_ordinal: 3,
      interaction: waiting ? asked : { ...asked, resolved: true, resolution: { accepted: true, input: { scope: answer } } } } });
    if (done) roots.push({ ...base, key: { kind: 'item', id: 'final' }, item: { kind: 'assistant', final: true, canonical_ordinal: 4, text: result } });
    return publishedTranscript(seed, roots, 0, { leaf: 'leaf-' + version,
      current: { ...execution, view_version: version, activity: done ? 'idle' : 'active', attention: { input_count: Number(waiting) },
        interactions: waiting ? [asked] : [], ...(done ? { last_outcome: 'completed' } : { run_progress: { phase: 'tool_execution' } }) },
      turns: { review: { run_id: execution.run_id, started_at: at, elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000,
        ...(done ? { ended_at: '2026-12-01T12:00:01Z', outcome: 'completed' } : {}) } }, children: new Map([['review', children]]) });
  };
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(3000))).current;
  const stream = liveStream(await snapshot());
  const releaseHistory = vi.fn<NonNullable<FlowerSurfaceAdapter['releaseHistory']>>(async () => {});
  let connections = 0;
  let readingRevision: number | undefined;
  const publish = async (next: number) => {
    version = next;
    const current = await snapshot();
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: readingRevision });
  };
  const submitInput = vi.fn(async () => {
    version = 3;
    return { thread_id: seed.thread_id, consumed_prompt_id: asked.id, current: await snapshot() };
  });
  fixture.conversation = {
    submitInput,
    releaseHistory,
    loadHistory: (id, request, signal) => {
      if (request.observer_id) readingRevision = request.reading_revision;
      return history().loadHistory(id, request, signal);
    },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) },
    async *connectLiveStream(input) {
      connections++;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'project-observer', summaries: [seed] };
      yield* stream.connect(input);
    },
  };
  const host = mount();
  if (width === 390) await page.getByRole('button', {name:'角色与工作'}).click();
  await page.getByRole('button', {name:fixture.works[0].goal}).click();
  const working = '.flower-model-status-indicator';
  const manager = () => host.querySelector<SVGSVGElement>((width === 390 ? '.pr-title-line' : '.pr-role-button') + ' [data-redi-variant="manager"]')?.dataset.rediScene;
  await expect.poll(() => host.querySelector(working)).not.toBeNull();
  await expect.poll(manager).toBe('tool');
  await capture(host);
  await expectFlowerColumn(host);
  await publish(2);
  const choice = page.getByText(answer, { exact: true });
  await expect.element(choice).toBeVisible();
  await expect.poll(manager).toBe('ask');
  expect(host.querySelector('.pr-composer .flower-decision-surface')).toBeNull();
  const retainedEditor = host.querySelector<HTMLTextAreaElement>('.pr-composer textarea')!;
  await page.elementLocator(retainedEditor).fill('Independent draft');
  expect(host.querySelector('.pr-transcript .flower-decision-surface')).toBeTruthy();
  await expect.poll(() => host.querySelector(working)).toBeNull();
  const toggle = () => host.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  await expect.poll(() => toggle().ariaExpanded).toBe('true');
  await page.elementLocator(toggle()).click();
  await expect.poll(() => toggle().ariaExpanded).toBe('false');
  await capture(host);
  const target = width === 390 ? fixture.works[0] : undefined;
  fixture.attention=[{thread_id:seed.thread_id,project_role_id:'role-0',title:'仓库选择',run_status:'waiting_user',active_run_id:execution.run_id,
    work_item_id:target?.work_item_id}];
  await page.getByRole('button',{name:'Worker 状态',exact:true}).click();
  const panel=page.getByRole('tabpanel');
  if (target) {
    await panel.getByText('待回复',{exact:true}).click();
    await expect.element(panel.getByRole('heading',{name:target.goal})).toBeVisible();
  } else {
    await panel.getByText('仓库选择',{exact:true}).click();
    await expect.element(panel.getByRole('heading',{name:'仓库选择'})).toBeVisible();
  }
  expect(host.querySelectorAll('.flower-input-request-surface')).toHaveLength(1);
  expect.soft(panel.element().querySelector('.pr-worker-back')).not.toBeNull();
  expect(panel.element().querySelector('.flower-input-request-surface')).not.toBeNull();
  await panel.getByText(answer,{exact:true}).click();
  expect(retainedEditor.value).toBe('Independent draft');
  fixture.attention=[];
  const resume = panel.element().querySelector<HTMLButtonElement>('.flower-composer-continue')!;
  await expect.element(page.elementLocator(resume)).toBeEnabled();
  await expect.poll(() => host.querySelector('[data-flower-composer-motion]')).toBeNull();
  resume.click();
  const gaps: number[] = [];
  for (let frame = 0; frame < 60; frame++) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const indicator = host.querySelector(working)?.getBoundingClientRect();
    const editor = host.querySelector('.pr-composer .flower-composer')!;
    if (indicator?.height) gaps.push(editor.getBoundingClientRect().top - indicator.bottom);
    if (gaps.length > 1 && !editor.hasAttribute('data-flower-composer-motion')) break;
  }
  expect(gaps.length).toBeGreaterThan(1);
  expect(Math.min(...gaps), gaps.join(',')).toBeGreaterThanOrEqual(0);
  await expectFlowerColumn(host);
  await expect.poll(() => submitInput.mock.calls.length).toBe(1);
  await expect.poll(() => host.querySelector('[data-flower-input-response] dd')?.textContent).toBe(answer);
  await expect.poll(() => host.querySelector(working)).not.toBeNull();
  expect(host.querySelector('.flower-input-request-choice')).toBeNull();
  await expect.poll(manager).toBe('tool');
  expect(host.querySelector('.pr-composer textarea')).toBe(retainedEditor);
  expect(retainedEditor.value).toBe('Independent draft');
  await page.elementLocator(retainedEditor).fill('');
  await publish(4);
  await expect.element(page.getByText(result)).toBeVisible();
  await expect.poll(manager).toBe('done');
  if (target) {
    await expect.element(panel.getByRole('heading',{name:target.goal})).toBeVisible();
    await panel.getByRole('button',{name:'全部 Worker'}).click();
  }
  await expect.element(panel.getByRole('heading',{name:/全部 Worker/})).toBeVisible();
  await page.getByRole('button',{name:'Worker 状态',exact:true}).click();
  await capture(host);
  await expect.poll(manager, {timeout:3000}).toBe('idle');
  const draft = page.elementLocator(host.querySelector<HTMLTextAreaElement>('.pr-composer textarea')!);
  await draft.fill('下一步呢？');
  await expect.poll(manager).toBe('listen');
  await draft.fill('');
  await expect.poll(manager).toBe('idle');
  expect(host.querySelector(working)).toBeNull();
  expect(host.querySelector('.flower-input-request-choice')).toBeNull();
  const final = host.querySelector('[data-flower-message-id="final"]')!;
  const answers = host.querySelectorAll<HTMLElement>('[data-flower-input-response]');
  expect(answers).toHaveLength(1);
  await expect.element(page.elementLocator(answers[0])).toBeVisible();
  expect(answers[0].compareDocumentPosition(final) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(answers[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(final.getBoundingClientRect().top);
  await page.elementLocator(toggle()).click();
  await expect.poll(() => toggle().ariaExpanded).toBe('true');
  await expect.poll(() => host.querySelector('[data-flower-input-response]')?.closest('[data-flower-message-status]')?.getAttribute('data-flower-message-status')).toBe('complete');
  expect(host.querySelectorAll('[data-flower-input-response]')).toHaveLength(1);
  expect(submitInput).toHaveBeenCalledTimes(1);
  releaseHistory.mockClear();
  if (width === 390) await page.getByRole('button', {name:'角色与工作'}).click();
  const create = page.elementLocator(host.querySelector<HTMLButtonElement>('.pr-role[data-active=true] .pr-new-thread')!);
  await expect.element(create).toBeVisible();
  await create.click();
  await expect.poll(() => host.querySelector('[data-flower-input-response]')).toBeNull();
  expect(connections).toBe(1);
  expect(releaseHistory).toHaveBeenCalledExactlyOnceWith(seed.thread_id, { observer_id: 'project-observer', reading_revision: readingRevision! + 1, subagent: false });
  await publish(4);
  await expect.element(page.getByText(result)).not.toBeInTheDocument();
});

it('keeps the role opening local and scopes work links across drafts, inspection and continuation', async () => {
  await page.viewport(1280,820);
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  fixture.homes = {};
  const greeting = '想讨论哪一处架构取舍？';
  Object.assign(fixture.roles[0], {greeting, soul:'PRIVATE_ROLE_RULES'});
  const host = mount(true);
  const generic = '.flower-empty-state, .flower-new-working-directory, .flower-thread-empty';
  const flashes: Element[] = [];
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof Element && (node.matches(generic) || node.querySelector(generic))) flashes.push(node);
    }
  });
  observer.observe(host, {subtree:true, childList:true});
  onTestFinished(() => observer.disconnect());
  const choose = (index:number) => page.getByRole('button',{name:fixture.roles[index].name,exact:true}).click();
  await choose(0);
  const composer = () => host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await expect.poll(() => composer()?.placeholder).toContain(fixture.roles[0].name);
  expect(host.querySelector(generic)).toBeNull();
  const start = () => host.querySelector<HTMLElement>('.pr-transcript .pr-role-start')!;
  await expect.poll(() => start()?.textContent).toContain(greeting);
  expect(start().textContent).not.toContain('PRIVATE_ROLE_RULES');
  expect(start().querySelector('[data-icon="architect"]')).not.toBeNull();
  const rows = () => Array.from(start().querySelectorAll('button'));
  await expect.poll(() => rows().length).toBe(2);
  expect(rows().map(button => button.title)).toEqual(fixture.works.slice(0,2).map(work => work.goal));
  await page.elementLocator(composer()).fill('保留此草稿');
  await page.elementLocator(rows()[1]).click();
  await expect.poll(() => host.querySelector('.pr-run-title')?.textContent).toBe(fixture.works[1].goal);
  expect(composer().value).toBe('保留此草稿');
  await capture(host);
  await choose(2);
  await expect.poll(() => start()?.textContent).toContain(fixture.roles[2].name);
  expect(start().textContent).not.toContain(fixture.works[1].goal);
  expect(host.querySelector('.pr-run-title')?.textContent).toBe(fixture.works[1].goal);
  await page.getByRole('button',{name:'在新对话中继续'}).click();
  await expect.poll(() => rows().map(button => button.title)).toEqual([fixture.works[1].goal]);
  await page.elementLocator(host.querySelector<HTMLButtonElement>('.pr-role[data-active=true] .pr-new-thread')!).click();
  await expect.poll(() => rows().length).toBe(0);
  await choose(0);
  await expect.poll(() => composer().value).toBe('保留此草稿');
  for (const index of [1,2,0,2,0]) {
    host.querySelectorAll<HTMLButtonElement>('.pr-role-button')[index+1].click();
    await new Promise(requestAnimationFrame);
    expect(start().textContent).toContain(fixture.roles[index].name);
  }
  await expect.poll(() => composer().value).toBe('保留此草稿');
  expect(flashes).toHaveLength(0);
  expect(fixture.launches).toHaveLength(0);
  expect(fixture.preparations).toHaveLength(0);
});

it('uses the role opening even after an empty conversation is persisted', async () => {
  await page.viewport(390,760);
  fixture = example(false);
  fixture.summaries[0] = thread({...fixture.summaries[0], messages:[]});
  fixture.homes = {'role-0':'thread-0'};
  const host = mount(false, [], true);
  await expect.poll(() => host.querySelector('.pr-role-start')?.textContent).toContain('Architecture');
  expect(host.querySelector('.flower-thread-empty, .flower-empty-state')).toBeNull();
  const opening = host.querySelector<HTMLElement>('.pr-role-start')!;
  expect(opening.scrollWidth).toBeLessThanOrEqual(opening.clientWidth);
  await capture(host);
});

it('keeps model setup in the specialist opening and never solicits a disabled role', async () => {
  await page.viewport(1200,780);
  fixture = example(false);
  fixture.homes = {};
  Object.assign(fixture.roles[1], {disabled:true,greeting:'Not available for questions'});
  const settings = await adapter(true).loadSettings();
  const empty = withModelDirectoryFixture({...settings,model_profile:{...settings.model_profile!,providers:[]}});
  fixture.conversation = {loadSettings: async () => empty, loadModelDirectory: async () => empty.model_directory!};
  const host = mount();
  await expect.poll(() => host.querySelectorAll('.pr-role-start .flower-setup-action').length).toBeGreaterThan(0);
  expect(host.querySelector('.flower-setup-brand, .flower-empty-state, .pr-kickoff')).toBeNull();
  await capture(host);
  await page.getByRole('button',{name:/Mobile engineering.*Disabled/}).click();
  await expect.poll(() => host.querySelector('.pr-role-start')?.textContent).toContain('This conversation is read-only.');
  expect(host.querySelector('.pr-role-start')?.textContent).not.toContain('Not available');
  expect(host.querySelector('.pr-role-start button, .flower-empty-state')).toBeNull();
  expect(fixture.launches).toHaveLength(0);
});

it('keeps setup actions reachable with an empty model catalog and reduced motion', async () => {
  await page.viewport(360, 640);
  const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  await media.emulateMediaPreferences({reducedMotion:'reduce'});
  onTestFinished(async () => {
    document.documentElement.classList.remove('dark');
    await media.emulateMediaPreferences({reducedMotion:'no-preference'});
  });
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  const settings = await adapter(true).loadSettings();
  const profile = settings.model_profile!;
  const empty = withModelDirectoryFixture({...settings,model_profile:{...profile,providers:[{...profile.providers[0],models:[]}]}});
  fixture.conversation = { loadSettings: async () => empty, loadModelDirectory: async () => empty.model_directory! };
  const host = mount(true);
  document.documentElement.classList.add('dark');
  await openProjectCreation();
  const creation = page.getByRole('dialog',{name:'新建项目'});
  const name = 'NorthlineCommunityBookstoreReservationSystem';
  await creation.getByRole('textbox',{name:'名称',exact:true}).fill(name);
  await creation.getByRole('button',{name:'新建项目'}).click();
  const welcome = page.getByRole('region',{name:'你好，欢迎来到「' + name + '」'});
  await expect.element(welcome).toBeVisible();
  expect(welcome.element().querySelector('.pr-starter')).toBeNull();
  expect(getComputedStyle(welcome.element().querySelector('.pr-kickoff-heading')!).animationName).toBe('none');
  await welcome.getByRole('button',{name:'关联仓库'}).click();
  await welcome.getByRole('button',{name:'添加资料'}).click();
  await expect.element(welcome.getByRole('button',{name:'关联代码目录'})).not.toBeInTheDocument();
  await expect.element(welcome.getByRole('button',{name:'上传文件'})).toBeVisible();
  expect(welcome.element().scrollWidth).toBeLessThanOrEqual(welcome.element().clientWidth);
  expect(host.scrollWidth).toBe(host.clientWidth);
  expect(fixture.launches).toHaveLength(0);
  await capture(host);
});

it.each([1280,390,320])('takes a newly created project straight to an editable first request at %ipx', async width => {
  await page.viewport(width,width === 320 ? 568 : 820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture=example(true);
  const host=mount(true);
  await openProjectCreation();
  const creation=page.getByRole('dialog',{name:'新建项目'});
  expect(creation.element().querySelector('.pr-create-intro [data-redi-variant="manager"]')).not.toBeNull();
  expect(creation.element().querySelector('.pr-create-intro')?.textContent).toContain('管理员Redi');
  await creation.getByRole('textbox',{name:'名称',exact:true}).fill('小岛书店');
  const goal=width === 390 ? '' : '让读者可以预约到店取书。';
  if (goal) await creation.getByRole('textbox',{name:'简介',exact:true}).fill(goal);
  await creation.getByRole('button',{name:'新建项目'}).click();
  const greeting = page.getByRole('heading', {name:'你好，欢迎来到「小岛书店」'});
  await expect.element(greeting).toBeVisible();
  const start=page.getByRole('button',{name:goal ? '从简介起草计划' : '帮我理清需求'});
  await expect.element(start).toBeVisible();
  await expect.element(page.getByRole('button',{name:'安排开发工作'})).not.toBeInTheDocument();
  if (width === 1280) {
    const heading = host.querySelector('.pr-conversation__head')!.getBoundingClientRect();
    expect(heading.height).toBeLessThanOrEqual(41);
    if (heading.height) expect(heading.bottom).toBeCloseTo(host.querySelector('.pr-project-identity')!.getBoundingClientRect().bottom, 0);
    expect(host.querySelector('.pr-title-line .pr-role-mark')).toBeNull();
    const current = host.querySelector('.pr-role-button[aria-current]')!;
    expect(getComputedStyle(current,'::before').content).toBe('none');
    expect(getComputedStyle(current.parentElement!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(host.querySelector('.pr-team-start')).toBeNull();
  }
  await expect.element(page.getByRole('button',{name:'汇总当前进度，找出阻塞项'})).not.toBeInTheDocument();
  const composer=host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await expect.poll(() => composer.disabled).toBe(false);
  expect(composer.value).toBe('');
  await capture(host);
  const welcome = host.querySelector<HTMLElement>('.pr-transcript .pr-kickoff')!;
  const mascot = welcome.querySelector<SVGSVGElement>('svg[data-redi-variant="manager"]')!;
  expect(mascot).not.toBeNull();
  const identity = width === 1280 ? '.pr-role-button' : '.pr-title-line';
  expect(host.querySelector(identity)?.textContent).toBe('管理员Redi');
  expect(welcome.textContent).toContain('我是管理员Redi。');
  expect(composer.placeholder).toContain('管理员Redi');
  const mark = host.querySelector<SVGSVGElement>(identity + ' svg[data-redi-variant="manager"]')!;
  expect(mark.getAttribute('viewBox')).toBe(mascot.getAttribute('viewBox'));
  expect(mark.getBoundingClientRect().width).toBe(mark.parentElement!.clientWidth);
  expect(mascot.getBoundingClientRect().width).toBeGreaterThan(mark.getBoundingClientRect().width);
  const dock = host.querySelector<HTMLElement>('.pr-composer .flower-composer')!;
  const dockTop = dock.getBoundingClientRect().top;
  expect(welcome.contains(start.element())).toBe(true);
  expect(welcome.querySelectorAll('[data-source]')).toHaveLength(3);
  expect(host.querySelector('.pr-composer .pr-sources')).toBeNull();
  expect(welcome.getBoundingClientRect().bottom).toBeLessThan(dockTop);
  expect(host.getBoundingClientRect().bottom - dock.getBoundingClientRect().bottom).toBeLessThan(36);
  expect(fixture.launches).toHaveLength(0);
  expect(fixture.preparations).toHaveLength(0);
  const assets = page.elementLocator(welcome).getByRole('button', {name:'添加资料'});
  await assets.click();
  await expect.element(assets).toHaveAttribute('aria-expanded','true');
  expect(dock.getBoundingClientRect().top).toBeCloseTo(dockTop, 0);
  await capture(host);
  await userEvent.keyboard('{Escape}');
  await expect.element(assets).toHaveAttribute('aria-expanded','false');
  await expect.element(assets).toHaveFocus();
  for (const target of [start.element(),composer]) {
    const bounds=target.getBoundingClientRect();
    expect(target.contains(document.elementFromPoint(bounds.left+bounds.width/2,bounds.top+bounds.height/2))).toBe(true);
  }
  await start.click();
  await expect.poll(() => composer.value).toContain(goal || '先问我');
  await expect.poll(() => mascot.dataset.rediScene).toBe('listen');
  await expect.poll(() => mark.dataset.rediScene).toBe('listen');
  await expect.element(page.elementLocator(composer)).toHaveFocus();
  const text = composer.value;
  const sources = host.querySelector<HTMLElement>('.pr-sources')!;
  expect(sources.querySelectorAll('.pr-source-row')).toHaveLength(0);
  expect(sources.querySelectorAll('.pr-source-choices [data-source]')).toHaveLength(3);
  expect(sources.scrollWidth).toBeLessThanOrEqual(sources.clientWidth);
  const inputBox = host.querySelector('.flower-composer')!.getBoundingClientRect();
  expect(Math.abs(inputBox.left - sources.getBoundingClientRect().left)).toBeLessThan(2);
  await page.elementLocator(sources).getByRole('button',{name:'添加资料'}).click();
  for (const name of ['本地文件','本地文件夹','上传文件','文档网页','文档','云账号','SSH 服务器','数据库','自定义设施','技能','MCP 连接','Redi 插件']) {
    if (name==='云账号') await page.elementLocator(sources).getByRole('button',{name:'接入服务'}).click();
    const action = page.elementLocator(sources).getByRole('button',{name,exact:true});
    await action.click();
    const editor = page.getByRole('dialog');
    await expect.element(editor).toBeVisible();
    expect(editor.element().querySelector('select:not([aria-hidden=true][tabindex="-1"])')).toBeNull();
    if (name==='云账号') {
      await expect.element(editor.getByRole('button',{name:'AWS',exact:true})).toHaveAttribute('aria-pressed','true');
      await editor.getByRole('button',{name:'阿里云'}).click();
      await expect.element(editor.getByRole('button',{name:'阿里云'})).toHaveAttribute('aria-pressed','true');
    } else if (name === '上传文件') {
      await expect.element(editor.getByRole('button',{name:/选择文件/})).toBeVisible();
      await expect.element(editor.getByRole('button',{name:'上传',exact:true})).toBeDisabled();
      await expect.element(editor.getByRole('combobox')).not.toBeInTheDocument();
    } else if (name === '自定义设施') {
      await expect.element(editor.getByRole('textbox',{name:'使用说明'})).toBeVisible();
      expect(editor.element().querySelector('details')?.open).toBe(false);
      await editor.getByRole('textbox',{name:'使用说明'}).fill('预发布队列\n通过监控 MCP 查看状态。');
      await expect.element(editor.getByRole('textbox',{name:'名称',exact:true})).toHaveAttribute('placeholder','预发布队列');
      await expect.element(editor.getByRole('button',{name:'保存',exact:true})).toBeEnabled();
    } else if (['技能','MCP 连接','Redi 插件'].includes(name)) {
      await expect.element(editor.getByText('暂无可选项')).toBeVisible();
      await expect.element(editor.getByRole('button',{name:'管理环境扩展'})).toBeVisible();
    } else await expect.element(editor.getByRole('combobox').first()).toBeVisible();
    expect(editor.element().scrollWidth).toBeLessThanOrEqual(editor.element().clientWidth + 1);
    if (['云账号','SSH 服务器','数据库'].includes(name)) {
      await expect.element(editor.getByRole('button',{name:'验证并接入'})).toBeDisabled();
      expect(editor.element().querySelector('input[type=password]')).toBeTruthy();
      if (name === '数据库') {
        await editor.getByRole('combobox').click();
        await page.getByRole('option',{name:'SQLite'}).click();
        expect(editor.element().querySelector('input[type=password]')).toBeNull();
        await editor.getByRole('textbox',{name:'SQLite 文件'}).fill('/workspace/shop.sqlite');
        await expect.element(editor.getByRole('button',{name:'验证并接入'})).toBeEnabled();
      }
    }
    await userEvent.keyboard('{Escape}');
    await expect.element(editor).not.toBeInTheDocument();
    await expect.element(action).toHaveFocus();
  }
  await page.elementLocator(sources).getByRole('button',{name:'关联仓库'}).click();
  await page.getByRole('button',{name:'关联远端仓库'}).click();
  const remote = page.getByRole('dialog');
  const url = remote.getByRole('textbox').first();
  const clone = remote.getByRole('button',{name:'克隆并关联'});
  await expect.element(clone).toBeDisabled();
  await url.fill('https://example.org/org/books.git');
  const folder = remote.getByRole('textbox',{name:'新文件夹名称'});
  await expect.element(folder).toHaveValue('books');
  await remote.getByRole('textbox',{name:'存放位置'}).fill('/workspace');
  await folder.fill('../escape');
  await expect.element(clone).toBeDisabled();
  await folder.fill('books');
  await clone.click();
  await expect.element(remote.getByRole('alert')).toHaveTextContent('目标路径已存在');
  await expect.element(folder).toHaveValue('books');
  expect(remote.element().scrollWidth).toBeLessThanOrEqual(remote.element().clientWidth + 1);
  await remote.getByRole('radio',{name:'克隆到本地'}).click();
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(remote.getByRole('radio',{name:'仅保存链接'})).toHaveFocus();
  const save = remote.getByRole('button',{name:'保存'});
  await url.fill('https://example.org/books?secret=redacted');
  await expect.element(save).toBeDisabled();
  await url.fill('https://example.org/org/books.git');
  await remote.getByRole('textbox',{name:'名称'}).fill('retry');
  await save.click();
  await expect.element(remote.getByRole('alert')).toBeVisible();
  await expect.element(url).toHaveValue('https://example.org/org/books.git');
  await remote.getByRole('textbox',{name:'名称'}).fill('');
  await save.click();
  await expect.element(remote).not.toBeInTheDocument();
  await expect.poll(() => sources.querySelector('.pr-source-title span')?.textContent).toBe('1');
  await expect.element(page.getByRole('combobox',{name:'仓库',exact:true})).not.toBeInTheDocument();
  expect(composer.value).toBe(text);
  await page.getByRole('button',{name:'关联远端仓库'}).click();
  await url.fill('https://example.org/org/books.git');
  await remote.getByRole('textbox',{name:'存放位置'}).fill('/workspace');
  await folder.fill('reader');
  await clone.click();
  await expect.element(remote.getByText('/workspace/reader')).toBeVisible();
  await expect.element(remote.getByRole('button',{name:'在终端中打开'})).toBeEnabled();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('combobox',{name:'仓库',exact:true})).not.toBeInTheDocument();
  expect(composer.value).toBe(text);
  const link = page.getByRole('button',{name:'关联代码目录',exact:true});
  await link.click();
  await expect.element(page.getByRole('dialog',{name:'添加目录'})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(link).toHaveFocus();
  const navigation = page.getByRole('button',{name:'角色与工作'});
  if (width < 500) await navigation.click();
  await page.getByRole('button',{name:'添加角色',exact:true}).click();
  await expect.element(page.getByRole('dialog',{name:'添加角色'})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('dialog',{name:'添加角色'})).not.toBeInTheDocument();
  if (width < 500) {
    await userEvent.keyboard('{Escape}');
    await expect.element(navigation).toHaveFocus();
  }
  expect(composer.value).toBe(text);
  await page.elementLocator(composer).fill('保留我自己写的内容');
  await expect.element(start).not.toBeInTheDocument();
  await expect.element(page.getByRole('button',{name:'继续编辑消息'})).not.toBeInTheDocument();
  expect(composer.value).toBe('保留我自己写的内容');
  await capture(host);
  await page.elementLocator(composer).fill('');
  await expect.element(start).toBeVisible();
  await page.elementLocator(composer).fill('保留我自己写的内容');
  await expect.element(start).not.toBeInTheDocument();
  if (width === 1280) {
    await link.click();
    const directory = page.getByRole('dialog',{name:'添加目录'});
    await directory.getByRole('textbox',{name:'名称',exact:true}).fill('bookstore');
    await directory.getByRole('textbox',{name:'目录路径'}).fill('/workspace/books');
    await directory.getByRole('button',{name:'添加目录'}).click();
    await page.elementLocator(composer).fill('请梳理预约流程@book');
    await expect.element(page.getByRole('option',{name:/bookstore.*\/workspace\/books/})).toBeVisible();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => composer.value.trim()).toBe('请梳理预约流程');
    await expect.element(page.elementLocator(host.querySelector<HTMLElement>('.flower-composer')!).getByText('bookstore',{exact:true})).toBeVisible();
    const inventory = page.elementLocator(sources.querySelector<HTMLButtonElement>('.pr-source-title')!);
    await expect.element(inventory).toHaveTextContent('bookstore');
    await inventory.click();
    const repositoryChoice = page.elementLocator(sources).getByRole('button',{name:'关联仓库'});
    await expect.element(repositoryChoice).toHaveAttribute('aria-expanded','false');
    await expect.element(page.getByRole('tabpanel').getByText('/workspace/books')).toBeVisible();
    const savedClone = page.getByRole('tabpanel').getByRole('button',{name:'克隆到本地'});
    await expect.element(savedClone).toBeVisible();
    expect(savedClone.element().scrollWidth).toBeLessThanOrEqual(savedClone.element().clientWidth + 1);
    await savedClone.click();
    await expect.element(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('https://example.org/org/books.git');
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    await page.getByRole('tab',{name:/仓库/}).click();
    await expect.element(page.getByRole('radio',{name:'角色',exact:true})).toHaveAttribute('aria-checked','true');
    expect(host.querySelector('.flower-composer textarea')).toBe(composer);
    await capture(host);
    await userEvent.keyboard('{Delete}');
    await expect.element(repositoryChoice).toHaveFocus();
    expect(host.querySelector('.flower-composer-reference-chip[data-repository]')?.getAttribute('title')).toBe('/workspace/books');
    await capture(host);
  }
  expect(fixture.launches).toHaveLength(0);
  expect(fixture.preparations).toHaveLength(0);
  const prompt = composer.value;
  await page.elementLocator(composer).click();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => fixture.launches.length).toBe(1);
  expect(fixture.launches[0].prompt).toBe(prompt);
  expect(fixture.launches[0].permission_type).not.toBe('full_access');
  await expect.element(page.getByRole('heading',{name:'预约取书'})).toBeVisible();
  expect(fixture.preparations).toHaveLength(1);
  expect(fixture.preparations[0]).toMatchObject({role_id:'manager',role_version:1,client_request_id:fixture.launches[0].client_request_id});
  expect(fixture.preparations[0].repository_id).toBe(width === 1280 ? 'books' : undefined);
  await expect.poll(() => page.getByText(prompt,{exact:true}).elements().length).toBe(1);
  expect(host.querySelector('.pr-kickoff')).toBeNull();
  const nextInput = host.querySelector('.flower-composer')!.getBoundingClientRect();
  expect(nextInput.left).toBeCloseTo(inputBox.left,0);
  expect(nextInput.right).toBeCloseTo(inputBox.right,0);
  if (width === 1280) {
    expect(fixture.launches[0].context_action).toMatchObject({context:[{kind:'file_path',is_directory:true,path:'/workspace/books'}]});
    await expect.element(page.getByRole('button',{name:'安排开发工作'})).not.toBeInTheDocument();
    await capture(host);
    await page.elementLocator(host.querySelector<HTMLButtonElement>('.pr-role[data-active=true] .pr-new-thread')!).click();
    await expect.poll(() => !!host.querySelector('.pr-role-start')).toBe(true);
    expect(host.querySelector('.pr-kickoff, .pr-role-start button')).toBeNull();
    await expect.element(page.getByText(prompt,{exact:true})).not.toBeInTheDocument();
    expect(host.querySelector('.pr-repository')).toBeNull();
    await page.elementLocator(composer).fill('如何收集读者反馈？');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => fixture.launches.length).toBe(2);
    expect(fixture.launches[1].thread_id).toBeFalsy();
    expect(fixture.launches[1].context_action).toBeFalsy();
    expect(fixture.preparations[1].repository_id).toBeUndefined();
    await expect.element(page.getByRole('heading',{name:'读者反馈'})).toBeVisible();
    await expect.element(page.getByText(prompt,{exact:true})).not.toBeInTheDocument();
  }
});

it('keeps a new result unread until its exact prerequisite is opened', async () => {
  await page.viewport(1280,820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture=example(true);
  Object.assign(fixture.works[0],{status:'verified',last_run_id:'run-approved',last_worker_agent_id:'pi',unread_update:'a'.repeat(64)});
  Object.assign(fixture.works[2],{depends_on:[{work_item_id:'work-0',last_run_id:'run-approved'},{work_item_id:'work-1',last_run_id:'wrong'}]});
  Object.assign(fixture.works[3],{queued_worker:{work_id:'worker_wait',worker_agent_id:'codex'}});
  const host=mount();
  await expect.element(page.getByRole('img',{name:'有新结果'})).toBeVisible();
  expect(host.querySelector('.pr-work-title [role=img]')).toBeNull();
  const completed = host.querySelector<HTMLElement>('.pr-worker-row[data-state=verified]')!;
  expect(completed.querySelector('.pr-running,.pr-stop')).toBeNull();
  expect(completed.querySelector('[aria-label="Pi"]')).not.toBeNull();
  expect(completed.querySelector('[aria-label="有新结果"]')).not.toBeNull();
  await expect.element(page.getByRole('button',{name:'取消: 优化构建缓存'})).toBeVisible();
  expect(host.querySelector('.pr-waiting')?.textContent).not.toContain('Codex');
  await expect.element(page.elementLocator(host.querySelector<HTMLElement>('.pr-waiting')!).getByRole('img',{name:'Codex'})).toBeVisible();
  expectAligned(host, '.pr-waiting > .pr-icon, .pr-stop, .pr-role-disclosure', 'center');
  await expect.poll(()=>host.querySelectorAll('.pr-running').length).toBe(1);
  await page.getByRole('button',{name:'取消: 优化构建缓存'}).click();
  await expect.poll(()=>host.querySelector('.pr-waiting')).toBeNull();
  await page.getByRole('button',{name:/地图页导航与手势/}).first().click();
  await page.getByRole('button',{name:'Worker 状态',exact:true}).click();
  await page.getByRole('tabpanel').getByText('地图页导航与手势',{exact:true}).click();
  await page.getByRole('button',{name:'验收标准'}).click();
  await expect.element(page.getByText('已验收的前置工作')).toBeVisible();
  const links=host.querySelectorAll<HTMLButtonElement>('.pr-criteria .pr-related button');
  expect(links).toHaveLength(1);
  expect(links[0].textContent).toContain(fixture.works[0].goal);
  expect(fixture.seen).toBe(0);
  fixture.records.set('work-0',{runs:[{project_id:'atlas',work_item_id:'work-0',work_id:'run-approved',worker_agent_id:'pi',status:'completed',started_at_ms:10,ended_at_ms:50}],output:{'run-approved':['Verified']}});
  await page.elementLocator(links[0]).click();
  await expect.poll(()=>fixture.seen).toBe(1);
  await expect.element(page.getByRole('img',{name:'有新结果'})).not.toBeInTheDocument();
  expect(completed.isConnected).toBe(true);
  expect(completed.querySelector('.pr-inspect')?.getAttribute('aria-pressed')).toBe('true');
  await expect.element(page.getByRole('heading',{name:fixture.works[0].goal})).toBeVisible();
  expect(fixture.launches).toHaveLength(0);
});

it.each([1280, 360, 320, 390])('keeps the original chat during isolated delivery review at %ipx', async width => {
  await page.viewport(width,width === 320 ? 568 : 820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture=example(true);
  fixture.platform='github'; fixture.proposal=true; fixture.unavailable=width===320;
  fixture.interrupted=width===390;
  const host=mount(true);
  await openProjectCreation();
  const creation=page.getByRole('dialog',{name:'新建项目'});
  await creation.getByRole('textbox',{name:'名称',exact:true}).fill('小岛书店');
  await creation.getByRole('button',{name:'新建项目'}).click();
  await expect.element(page.getByRole('button',{name:'帮我理清需求'})).toBeVisible();
  const composer = page.elementLocator(host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!);
  await composer.click();
  await expect.element(composer).toHaveFocus();
  await composer.fill('修复重复预约，补上回归测试');
  await userEvent.keyboard('{Enter}');
  const card = page.getByRole('region',{name:'确认本次修改'});
  await expect.element(card).toBeVisible();
  await expect.element(card).toHaveTextContent('atlas-core');
  expect(fixture.launches[0].permission_type).not.toBe('full_access');
  expect(fixture.deliveries).toHaveLength(0);
  expect(card.element().scrollWidth).toBeLessThanOrEqual(card.element().clientWidth + 1);
  const allow = card.getByRole('button',{name:'仅允许本次'});
  if (width===320) {
    await expect.element(allow).not.toBeInTheDocument();
    expect(card.element().querySelector('code')).toBeNull();
    fixture.sandboxBlocked=true;
    await card.getByRole('button',{name:'重试'}).click();
    await expect.element(card.getByRole('alert')).toHaveTextContent('独立验收沙箱不可用');
    await expect.element(allow).not.toBeInTheDocument();
    expect(fixture.deliveries).toHaveLength(0);
    fixture.sandboxBlocked=false;
    fixture.unavailable=false;
    await card.getByRole('button',{name:'重试'}).click();
    await expect.element(allow).toBeEnabled();
    await card.getByRole('button',{name:'暂不授权'}).click();
    await expect.element(card).not.toBeInTheDocument();
    expect(fixture.proposal).toBe(false);
    expect(fixture.deliveries).toHaveLength(0);
    return;
  }
  await expect.element(card).toHaveTextContent('codex-cli 0.172.0 · fixture-b');
  await expect.element(card).toHaveTextContent('运行任务最少优先');
  await composer.fill('保留我的下一条问题');
  await capture(host);
  fixture.dropReceipt=true;
  await allow.click();
  await card.getByRole('button',{name:'重试'}).click();
  await expect.element(card).not.toBeInTheDocument();
  expect(fixture.deliveries).toHaveLength(2);
  expect(fixture.deliveries[0]).toEqual(fixture.deliveries[1]);
  expect(fixture.deliveries[0]).toMatchObject({native_permissions:true,source_thread:'manager-thread-0',client_request_id:'proposal',worker_agents:['codex'],worker_model:'fixture-b',repository_id:'core',baseline:'cb2aaf14'.repeat(5),worker_version:'codex-cli 0.172.0'});
  expect(fixture.deliveries[0]).not.toHaveProperty('reason');
  await expect.element(composer).toHaveValue('保留我的下一条问题');
  await expect.element(page.getByRole('heading',{name:'预约取书'})).toBeVisible();
  await page.getByRole('button',{name:'Worker 状态',exact:true}).click();
  await page.getByRole('tabpanel').getByText((fixture.deliveries[0] as {goal:string}).goal,{exact:true}).click();
  fixture.staleEvidence=true;
  await page.getByRole('button',{name:'查看变更与测试'}).click();
  const evidence=page.getByRole('dialog',{name:'查看变更与测试'});
  await expect.element(evidence.getByRole('alert')).toBeVisible();
  expect(evidence.element().textContent).not.toContain('12 passed');
  fixture.staleEvidence=false;
  await evidence.getByRole('button',{name:'重试'}).click();
  await expect.element(evidence).toHaveTextContent('12 passed');
  await expect.element(evidence).toHaveTextContent('+check()');
  await expect.element(evidence.getByRole('button',{name:'下载补丁'})).toBeEnabled();
  if(fixture.interrupted) {
    await expect.element(evidence.getByRole('button',{name:'应用到原仓库'})).not.toBeInTheDocument();
    await evidence.getByRole('button',{name:'续期 30 分钟'}).click();
    await expect.element(evidence).toHaveTextContent('/workspace/atlas-core');
    await evidence.getByRole('button',{name:'确认',exact:true}).click();
    await expect.element(evidence).toHaveTextContent('授权有效至');
    await evidence.getByRole('button',{name:'接管工作副本'}).click();
    const editor=evidence.getByRole('textbox',{name:'test.sh'});
    await expect.element(editor).toHaveValue('echo partial');
    const save=evidence.getByRole('button',{name:'保存并交还角色'});
    await expect.element(save).toBeDisabled();
    await editor.fill('echo reviewed');
    await evidence.getByRole('combobox').click();
    await page.getByRole('option',{name:'new.txt'}).click();
    await expect.element(evidence.getByRole('textbox',{name:'new.txt'})).toHaveValue('another file');
    await evidence.getByRole('combobox').click();
    await page.getByRole('option',{name:'test.sh'}).click();
    await expect.element(editor).toHaveValue('echo reviewed');
    await userEvent.keyboard('{Escape}');
    await expect.element(evidence.getByRole('alert')).toHaveTextContent('放弃本次修改');
    await evidence.getByRole('button',{name:'取消',exact:true}).click();
    await expect.element(editor).toHaveValue('echo reviewed');
    await capture(document.body);
    await save.click();
    await expect.element(evidence).toHaveTextContent('已交还角色');
    await expect.element(evidence).toHaveTextContent('+echo reviewed');
    expect(evidence.element().textContent).not.toContain('12 passed');
    expect(fixture.launches).toHaveLength(1);
    expect(fixture.applied).toBe(0);
    return;
  }
  await capture(document.body);
  await evidence.getByRole('button',{name:'应用到原仓库'}).click();
  await expect.element(evidence.getByRole('status')).toHaveTextContent('/workspace/atlas-core');
  expect(fixture.applied).toBe(0);
  await evidence.getByRole('button',{name:'确认',exact:true}).click();
  await expect.element(evidence.getByRole('status')).toHaveTextContent('已应用，未暂存或提交。');
  expect(fixture.applied).toBe(1);
  await userEvent.keyboard('{Escape}');
  await expect.element(evidence).not.toBeInTheDocument();
  await page.getByRole('button',{name:'来源对话'}).click();
  await expect.element(page.getByRole('heading',{name:'预约取书'})).toBeVisible();
  await expect.element(composer).toHaveValue('保留我的下一条问题');
  expect(fixture.launches).toHaveLength(1);
  expect(fixture.deliveries).toHaveLength(2);
});

it.each([1280, 360, 768])('reviews an incoming delivery without granting the planning conversation full access at %ipx', async width => {
  await page.viewport(width, width === 360 ? 680 : 820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  fixture.platform = 'github';
  if (width === 768) fixture.execution = {default:{mode:'fixed',worker:'codex'},roles:{},concurrent:8,per_day:0};
  const host = mount(true);
  await openProjectCreation();
  const creation = page.getByRole('dialog',{name:'新建项目'});
  await creation.getByRole('textbox',{name:'名称',exact:true}).fill('小岛书店');
  await creation.getByRole('button',{name:'新建项目'}).click();
  await expect.element(page.getByRole('button',{name:'帮我理清需求'})).toBeVisible();
  const composer = page.elementLocator(host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!);
  await composer.click();
  await expect.element(composer).toHaveFocus();
  await composer.fill('修复重复预约，补上回归测试');
  const channels = page.getByRole('button',{name:/消息渠道/});
  await channels.click();
  const inbox = page.getByRole('dialog',{name:'消息渠道'});
  await inbox.getByRole('combobox',{name:'角色'}).click();
  await page.getByRole('option',{name:'管理员Redi'}).click();
  await inbox.getByRole('button',{name:'保存'}).click();
  const review = inbox.getByRole('button',{name:'安排开发工作'});
  await expect.element(review).toBeVisible();
  await review.click();
  const dialog = page.getByRole('dialog',{name:'安排开发工作'});
  await expect.element(dialog.getByRole('textbox',{name:'工作目标'})).toHaveValue('修复预约冲突');
  await expect.element(dialog.getByRole('button',{name:'查看授权范围'})).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  await expect.element(composer).toHaveValue('修复重复预约，补上回归测试');
  expect(fixture.launches).toHaveLength(0);
  fixture.unavailable = true;
  await channels.click();
  await review.click();
  await expect.element(dialog.getByText(/在 PATH 中未找到此程序/)).toBeVisible();
  fixture.unavailable = false;
  await dialog.getByRole('button',{name:'重试'}).click();
  const worker = dialog.getByRole('combobox',{name:'任务 Worker Agent'});
  await expect.element(worker).not.toBeInTheDocument();
  await expect.element(dialog.getByText(/Codex ·/)).toBeVisible();
  await dialog.getByRole('textbox',{name:'工作目标'}).fill('修复重复预约，补上回归测试');
  const confirm = dialog.getByRole('button',{name:'查看授权范围'});
  await expect.element(confirm).toBeDisabled();
  await dialog.getByRole('combobox',{name:'仓库'}).click();
  await page.getByRole('option',{name:/atlas-mobile/}).click();
  await dialog.getByRole('textbox',{name:'验收标准'}).fill('重复点击只会生成一条预约记录');
  await expect.element(confirm).toBeEnabled();
  await expect.element(dialog.getByText('/workspace/atlas-mobile')).toBeVisible();
  await capture(document.body);
  fixture.dropReceipt = width === 1280;
  await confirm.click();
  await expect.element(dialog.getByText(/codex-cli 0.172.0/)).toBeVisible();
  await expect.element(worker).not.toBeInTheDocument();
  await expect.element(dialog.getByText(/db2aaf14db2a/)).toBeVisible();
  expect(fixture.deliveries).toHaveLength(0);
  await dialog.getByRole('button',{name:'确认并交给角色'}).click();
  if (width === 1280) {
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('尚未确认送达');
    await dialog.getByRole('button',{name:'重试'}).click();
    expect(fixture.deliveries[1]).toEqual(fixture.deliveries[0]);
  }
  const execution = page.getByRole('tabpanel');
  await execution.getByRole('button',{name:'仅限此工作项'}).click();
  await expect.element(execution.getByText('已修复重复预约。')).toBeVisible();
  expect(fixture.deliveries[0]).toMatchObject({native_permissions:true,source_request_id:'external',role_id:'manager',role_version:1,repository_id:'mobile',worker_agents:['codex'],goal:'修复重复预约，补上回归测试',acceptance_criteria:'重复点击只会生成一条预约记录'});
  expect(fixture.launches).toHaveLength(0);
  await page.getByRole('button',{name:'验收记录'}).click();
  await expect.element(page.getByText('重复点击只会生成一条预约记录')).toBeVisible();
  await expect.element(page.getByText('npm test · 12 passed')).toBeVisible();
  await capture(host);
});

it('offers channel setup in the manager composer without sending or replacing a draft',async()=>{
  await page.viewport(1280,820);
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture=example(true);fixture.platform='setup';const host=mount(true);
  await openProjectCreation();
  const creation=page.getByRole('dialog',{name:'新建项目'});
  await creation.getByRole('textbox',{name:'名称',exact:true}).fill('小岛书店');
  await creation.getByRole('button',{name:'新建项目'}).click();
  const inbox=page.getByRole('button',{name:'消息渠道'});
  await inbox.click();
  const assist=page.getByRole('button',{name:'让 Redi 帮我配置'});
  await assist.click();
  const composer=host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await expect.poll(()=>composer.value).toContain('消息渠道');
  const draft=composer.value;
  await inbox.click();
  await expect.element(assist).not.toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  expect(composer.value).toBe(draft);
  expect(fixture.launches).toHaveLength(0);
});

it('shows the Redi Worker name and model in an active channel grant', async () => {
  await page.viewport(390, 844);
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  fixture = example(true);
  fixture.platform = 'setup';
  fixture.channelDevelopment = {
    id: 'development', name: 'atlas-mobile', repository_id: 'mobile', baseline: 'b'.repeat(40),
    worker: 'redi', worker_version: 'internal-redi-version', worker_model: 'studio/writer',
    model: 'studio/reader', profile: 'fixture', role_version: 1, policy_revision: 0, used: 2, expires: Date.now() + 604800000,
  };
  mount(true, ['redi']);
  await openProjectCreation();
  const creation = page.getByRole('dialog', { name: '新建项目' });
  await creation.getByRole('textbox', { name: '名称', exact: true }).fill('小岛书店');
  await creation.getByRole('button', { name: '新建项目' }).click();
  await page.getByRole('button', { name: '消息渠道' }).click();
  const inbox = page.getByRole('dialog', { name: '消息渠道' });
  await expect.element(inbox.getByText(/^Redi Worker · studio\/writer ·/)).toBeVisible();
  expect(inbox.element().textContent).not.toContain('internal-redi-version');
});

it('reviews a Redi channel draft, preserves rejected fields and reuses an account without sending the previous secret',async()=>{
  await page.viewport(390,844);
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  fixture=example(true);fixture.platform='setup';mount(true);
  await openProjectCreation();
  const creation=page.getByRole('dialog',{name:'新建项目'});
  await creation.getByRole('textbox',{name:'名称',exact:true}).fill('小岛书店');
  await creation.getByRole('button',{name:'新建项目'}).click();
  await page.getByRole('button',{name:'消息渠道'}).click();
  const inbox=page.getByRole('dialog',{name:'消息渠道'});
  await inbox.getByRole('button',{name:'核对并连接'}).click();
  await expect.element(inbox.getByRole('textbox',{name:'仓库'})).toHaveValue('floegence/redeven');
  const submit=inbox.getByRole('button',{name:'验证并接入'});
  await expect.element(submit).toBeDisabled();
  expect(inbox.element().scrollWidth).toBeLessThanOrEqual(inbox.element().clientWidth+1);
  await capture(document.body);
  await inbox.getByLabelText('精细权限访问令牌',{exact:true}).fill('fixture-not-a-token');
  await submit.click();
  await expect.element(inbox.getByRole('alert')).toBeVisible();
  await expect.element(inbox.getByRole('textbox',{name:'仓库'})).toHaveValue('floegence/redeven');
  await inbox.getByRole('combobox',{name:'连接方式'}).click();
  await page.getByRole('option',{name:/@reader/}).click();
  await submit.click();
  await expect.element(inbox.getByRole('button',{name:'立即收取'})).toBeVisible();
  const confirmed=()=>inbox.element().querySelectorAll('.pr-channel-checks [data-confirmed=true]').length;
  expect(confirmed()).toBe(2);
  const unattended=inbox.getByRole('button',{name:'无人值守开发',exact:true});
  await unattended.click();
  const authorize=inbox.getByRole('button',{name:'授权开发 7 天'});
  await expect.element(authorize).not.toBeInTheDocument();
  const repository=inbox.getByRole('combobox',{name:'仓库'});
  await repository.click();
  await page.getByRole('option',{name:'atlas-core'}).click();
  await expect.element(inbox.getByRole('alert')).toBeVisible();
  await expect.element(authorize).not.toBeInTheDocument();
  await repository.click();
  await page.getByRole('option',{name:'atlas-mobile'}).click();
  await expect.element(authorize).toBeVisible();
  await expect.element(inbox.getByRole('status')).toHaveTextContent('studio/reader');
  await expect.element(inbox.getByText(/@reader .*develop/)).toBeVisible();
  expect(inbox.element().scrollWidth).toBeLessThanOrEqual(inbox.element().clientWidth+1);
  await capture(document.body);
  await authorize.click();
  const stop=inbox.getByRole('button',{name:'停止无人值守开发'});
  await expect.element(stop).toBeVisible();
  await expect.element(inbox.getByText(/无人值守开发 · atlas-mobile/)).toBeVisible();
  await expect.element(inbox.getByText(/^codex-cli 0\.172\.0 ·/)).toBeVisible();
  await stop.click();
  await expect.element(unattended).toBeVisible();
  const grant=inbox.getByRole('button',{name:'允许自动回执 7 天'});
  await grant.click();
  await grant.click();
  await inbox.getByRole('button',{name:'撤销授权'}).click();
  await expect.element(grant).toBeVisible();
  const configure=inbox.getByRole('button',{name:'文档问答',exact:true});
  await configure.click();
  const automatic=inbox.getByRole('checkbox',{name:'允许直接把选中的原文发回原讨论'});
  await expect.element(automatic).not.toBeChecked();
  await expect.element(inbox.getByRole('button',{name:'仅起草，授权 7 天'})).toBeVisible();
  await expect.element(inbox.getByText('图书借期为 14 天。')).toBeVisible();
  await inbox.getByText('允许直接把选中的原文发回原讨论',{exact:true}).click();
  await expect.element(automatic).toBeChecked();
  expect(inbox.element().scrollWidth).toBeLessThanOrEqual(inbox.element().clientWidth+1);
  await capture(document.body);
  await inbox.getByRole('button',{name:'允许自动回复 7 天'}).click();
  await inbox.getByRole('button',{name:'停止文档问答'}).click();
  await expect.element(configure).toBeVisible();
  await inbox.getByRole('button',{name:'立即收取'}).click();
  await expect.poll(confirmed).toBe(3);
  await inbox.getByRole('button',{name:'直接答复'}).first().click();
  const answer=inbox.getByRole('textbox',{name:'直接答复'});
  await answer.fill('第一条答复');
  await inbox.getByRole('button',{name:'让角色起草'}).click();
  await inbox.getByRole('button',{name:'让角色起草'}).click();
  await expect.element(answer.last()).toHaveValue('图书借期为 14 天。');
  expect(fixture.replies).toBe(0);
  await answer.last().fill('第二条答复');
  await inbox.getByRole('button',{name:'发送到原讨论'}).last().click();
  await expect.poll(confirmed).toBe(4);
  await expect.element(answer).toHaveValue('第一条答复');
  expect(fixture.deliveries).toHaveLength(0);
  expect(fixture.replies).toBe(1);
  expect(inbox.element().querySelector('a[href$="#issuecomment-87"]')).not.toBeNull();
  const permalink=inbox.getByRole('textbox',{name:'粘贴已发回复的 GitHub 评论链接'});
  await permalink.fill('https://github.com/floegence/redeven/issues/24#issuecomment-139');
  await inbox.getByRole('button',{name:'核对回帖'}).click();
  await expect.element(inbox.getByRole('alert')).toHaveTextContent('不会自动重发');
  await permalink.fill('https://github.com/floegence/redeven/issues/23#issuecomment-139');
  await inbox.getByRole('button',{name:'核对回帖'}).click();
  await expect.poll(()=>!!inbox.element().querySelector('a[href$="#issuecomment-139"]')).toBe(true);
  await expect.element(answer).toHaveValue('第一条答复');
  expect(fixture.replies).toBe(1);
  await inbox.getByRole('button',{name:'删除',exact:true}).click();
  await inbox.getByRole('button',{name:'删除',exact:true}).last().click();
  await expect.element(inbox.getByRole('button',{name:'立即收取'})).not.toBeInTheDocument();
  await inbox.getByRole('button',{name:/GitHub/}).click();
  await expect.element(inbox.getByRole('textbox',{name:'仓库'})).toHaveValue('');
  await expect.element(inbox.getByRole('button',{name:'org/private'})).not.toBeInTheDocument();
  await inbox.getByRole('button',{name:'org/docs'}).click();
  await expect.element(inbox.getByRole('textbox',{name:'仓库'})).toHaveValue('org/docs');
  await inbox.getByRole('button',{name:'org/books'}).click();
  await expect.element(inbox.getByRole('textbox',{name:'仓库'})).toHaveValue('org/books');
  await inbox.getByRole('button',{name:'返回',exact:true}).click();
  await inbox.getByRole('button',{name:/飞书/}).click();
  await expect.element(inbox.getByRole('textbox',{name:'群名称'})).toBeVisible();
  expect(fixture.launches).toHaveLength(0);
});

it.each(['feishu','github'])('binds a %s source, reviews a mention and replies only after verification', async platform => {
  await page.viewport(1200,820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture = example(true);
  fixture.platform = platform;
  mount(true);
  await openProjectCreation();
  const creation = page.getByRole('dialog',{name:'新建项目'});
  await creation.getByRole('textbox',{name:'名称',exact:true}).fill('小岛书店');
  await creation.getByRole('button',{name:'新建项目'}).click();
  const channels = page.getByRole('button',{name:/消息渠道/});
  await channels.click();
  const inbox = page.getByRole('dialog',{name:'消息渠道'});
  await inbox.getByRole('combobox',{name:'角色'}).click();
  await page.getByRole('option',{name:'管理员Redi'}).click();
  await inbox.getByRole('button',{name:'保存'}).click();
  await expect.element(inbox.getByText('修复预约冲突')).toBeVisible();
  await expect.element(inbox.getByRole('button',{name:'回传验收状态'})).not.toBeInTheDocument();
  expect(fixture.deliveries).toHaveLength(0);
  await inbox.getByRole('button',{name:'安排开发工作'}).click();
  const dialog = page.getByRole('dialog',{name:'安排开发工作'});
  await expect.element(dialog.getByRole('textbox',{name:'工作目标'})).toHaveValue('修复预约冲突');
  await expect.element(dialog.getByRole('combobox',{name:'角色'})).toBeDisabled();
  await expect.element(dialog.getByRole('button',{name:'查看授权范围'})).toBeDisabled();
  await dialog.getByRole('combobox',{name:'仓库'}).click();
  await page.getByRole('option',{name:/atlas-core/}).click();
  await dialog.getByRole('button',{name:'查看授权范围'}).click();
  await dialog.getByRole('button',{name:'确认并交给角色'}).click();
  const execution = page.getByRole('tabpanel');
  await execution.getByRole('button',{name:'仅限此工作项'}).click();
  await expect.element(execution.getByText('已修复重复预约。')).toBeVisible();
  expect(fixture.deliveries).toMatchObject([{source_request_id:'external',role_id:'manager',repository_id:'core'}]);
  expect(fixture.replies).toBe(0);
  await channels.click();
  await inbox.getByRole('button',{name:'回传验收状态'}).click();
  await expect.element(inbox.getByText('已回传 · 456')).toBeVisible();
  await expect.element(inbox.getByRole('button',{name:'回传验收状态'})).not.toBeInTheDocument();
  expect(fixture.replies).toBe(1);
  await capture(document.body);
});

it('opens the localized manager composer and restores its draft after visiting an assigned worker', async () => {
  await page.viewport(1280,820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  fixture=example(true);
  const host=mount(true);
  await expect.element(page.getByRole('heading',{name:'管理员Redi'})).toBeVisible();
  await expect.poll(() => host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.disabled).toBe(false);
  const composer=host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await capture(host);
  const opening = host.querySelector('.pr-role-start')!;
  expect(opening.querySelectorAll('button')).toHaveLength(2);
  expect(opening.textContent).toContain('今天想推进什么？');
  expect(opening.querySelector('[data-redi-variant="manager"]')).not.toBeNull();
  expect(composer.value).toBe('');
  await page.elementLocator(composer).click();
  await expect.element(page.elementLocator(composer)).toHaveFocus();
  await page.elementLocator(composer).fill('请整理本次发布的阻塞项。');
  await userEvent.keyboard('@');
  await expect.element(page.getByRole('option',{name:/atlas-mobile/})).toBeVisible();
  await capture(document.body);
  await page.getByRole('option',{name:/atlas-mobile/}).click();
  const chip = '.flower-composer-reference-chip[title="/workspace/atlas-mobile"]';
  await expect.poll(() => host.querySelector(chip)?.textContent).toContain('atlas-mobile');
  await capture(host);
  await page.getByRole('button',{name:fixture.works[2].goal}).click();
  await expect.element(page.getByText(fixture.followup)).toBeVisible();
  expect(host.querySelector(chip)).toBeNull();
  const workComposer = page.elementLocator(host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!);
  await workComposer.fill('@atlas');
  await expect.element(page.getByRole('option',{name:/atlas-mobile/})).toBeVisible();
  await expect.element(page.getByRole('option',{name:/atlas-core/})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await workComposer.fill('');
  await page.getByRole('button',{name:'管理员Redi',exact:true}).click();
  await expect.poll(() => host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.value.trim()).toBe('请整理本次发布的阻塞项。');
  await expect.poll(() => host.querySelector(chip)).not.toBeNull();
  await page.elementLocator(host.querySelector<HTMLButtonElement>(`${chip} button`)!).click();
  await expect.poll(() => host.querySelector(chip)).toBeNull();
  expect(fixture.preparations).toHaveLength(0);
});

function expectAligned(root: Element, selector: string, edge: 'center' | 'right' | 'left' | 'text') {
  const positions = [...root.querySelectorAll(selector)].map(element => {
    if (edge === 'text') {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let label = walker.nextNode();
      while (label && !label.textContent?.trim()) label = walker.nextNode();
      if (!label) throw new Error('Missing label: ' + selector);
      const range = document.createRange();
      range.selectNodeContents(label);
      return range.getBoundingClientRect().left;
    }
    const box = element.getBoundingClientRect();
    return edge === 'center' ? box.left + box.width / 2 : box[edge];
  });
  expect(positions.length, selector).toBeGreaterThan(1);
  expect.soft(Math.max(...positions) - Math.min(...positions), edge + ' ' + selector + ' ' + positions.join(', ')).toBeLessThanOrEqual(1);
}

function expectRailAlignment(host: HTMLElement) {
  const rail = host.querySelector('.pr-rail')!;
  const endAction = rail.closest('[role=dialog]') ? '.pr-project-identity > .pr-icon' : '.pr-create';
  expectAligned(rail, '.pr-picker-mark, .pr-role-head .pr-role-mark', 'center');
  expectAligned(rail, '.pr-project-picker [role=combobox], .pr-role-button .truncate, .pr-thread .pr-work-title', 'text');
  const branch = rail.querySelector('.pr-worker-row')!;
  expect(branch.getBoundingClientRect().left).toBeGreaterThan(branch.closest('.pr-thread')!.getBoundingClientRect().left);
  expect(getComputedStyle(branch,'::before').borderBottomLeftRadius).not.toBe('0px');
  expectAligned(rail, '.pr-automation > svg, .pr-thread .pr-work-title', 'left');
  expectAligned(rail, '.pr-tree-head > .pr-icon, .pr-role-disclosure, .pr-stop, ' + endAction, 'center');
  expectAligned(rail, '.pr-live-filter, .pr-worker-count', 'center');
  expect(rail.querySelector('.pr-thread .pr-work .pr-status:not([data-state=queued])')).toBeNull();
}

it('preserves role, history and action columns at both sidebar resize limits', async () => {
  await page.viewport(1280, 900);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  fixture = example(false);
  fixture.works[1].status = 'verified';
  const host = mount();
  await expect.element(page.getByText('Release review')).toBeVisible();
  await expect.element(page.getByRole('button',{name:'Codex · ' + fixture.task})).toBeVisible();
  const handle = host.querySelector<HTMLElement>('.pr-rail .pr-resize')!;
  handle.focus();
  for (const [key, width] of [['Home',240],['End',480]] as const) {
    await userEvent.keyboard('{' + key + '}');
    await expect.poll(() => host.querySelector('.pr-rail')!.clientWidth).toBe(width);
    await capture(host);
    expectRailAlignment(host);
    expect(host.querySelector('.pr-branches summary')).toBeNull();
    expect(host.querySelector('.pr-title-line .pr-role-mark,.pr-meta .pr-status')).toBeNull();
    expect(host.querySelector('.pr-conversation__head')!.getBoundingClientRect().height).toBeLessThanOrEqual(41);
    const scroll = host.querySelector('.pr-nav-scroll')!;
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
  }
});

it.each([[1280,'light'],[1100,'dark'],[390,'compact'],[320,'small'],[1200,'zh-CN']] as const)('keeps the production Redi transcript and composer inside the Project pane at %ipx (%s)', async (width,appearance) => {
  await page.viewport(width,800);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  const chinese = appearance === 'zh-CN';
  fixture = example(chinese);
  if (chinese) localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  const host=mount(false,undefined,appearance === 'dark');
  await expect.element(page.getByText(fixture.question)).toBeVisible();
  const readingNode = host.querySelector('.flower-chat-transcript')!;
  const navigation = page.getByRole('button',{name:'Roles and work'});
  const heading = host.querySelector('.pr-conversation__head')!.getBoundingClientRect();
  expect(heading.top).toBeCloseTo(host.getBoundingClientRect().top, 0);
  await capture(host);
  if (width < 500) await navigation.click();
  const picker = page.getByRole('combobox',{name:chinese ? '项目' : 'Projects',exact:true});
  await expect.element(picker).toHaveTextContent('Atlas Studio');
  const create = page.getByRole('button',{name:chinese ? '新建项目' : 'New project',exact:true});
  const rail = page.getByRole('complementary');
  const modes = rail.getByRole('radiogroup').element().getBoundingClientRect();
  const projectBounds = picker.element().getBoundingClientRect();
  const addBounds = create.element().getBoundingClientRect();
  expect(Math.abs(addBounds.top + addBounds.height / 2 - projectBounds.top - projectBounds.height / 2)).toBeLessThanOrEqual(1);
  expect(modes.top).toBeGreaterThanOrEqual(addBounds.bottom);
  expect(modes.width).toBeGreaterThan(rail.element().clientWidth - 30);
  expect(rail.element().scrollWidth).toBeLessThanOrEqual(rail.element().clientWidth + 5);
  if (width > 720) {
    expect(heading.left).toBeCloseTo(rail.element().getBoundingClientRect().right, 0);
    const indicator = host.querySelector('.pr-modes .floe-segmented-control__pill')!;
    expect(getComputedStyle(indicator).backgroundColor).not.toBe(getComputedStyle(indicator.firstElementChild!).color);
    expect(host.querySelector('[data-terminal-agent-glyph=codex]')).not.toBeNull();
  }
  await create.click(); const dialog = page.getByRole('dialog',{name:chinese ? '新建项目' : 'New project'});
  await expect.element(dialog.getByRole('textbox').first()).toHaveFocus();
  await capture(document.body);
  expect(dialog.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);
  expect(dialog.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
  expect(readingNode.isConnected).toBe(true);
  await dialog.getByRole('button',{name:chinese ? '取消' : 'Cancel',exact:true}).click(); await expect.element(create).toHaveFocus();
  expect(host.querySelector('.flower-chat-transcript')).toBe(readingNode);
  if (width < 500) {
    await userEvent.keyboard('{Escape}');
    await expect.element(navigation).toHaveFocus();
  }
  const composer = host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  expect(composer).toBeTruthy(); await document.fonts.ready;
  await page.elementLocator(composer).click();
  await expect.element(page.elementLocator(composer)).toHaveFocus();
  expect(composer.getBoundingClientRect().bottom).toBeLessThanOrEqual(host.clientHeight);
  expect(host.scrollWidth).toBe(host.clientWidth);
  await capture(host);
  if(width < 500) {
    const reading = host.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const height = reading.clientHeight;
    const offset = reading.scrollTop;
    await navigation.click();
    await expect.element(page.getByRole('button',{name:/Repository boundaries/})).toBeVisible();
    await expect.poll(() => composer.getBoundingClientRect().bottom).toBeLessThanOrEqual(host.clientHeight);
    await capture(host);
    expectRailAlignment(host);
    expect(reading.closest('[inert]')).not.toBeNull();
    expect(reading.clientHeight).toBe(height);
    expect(reading.getBoundingClientRect().bottom).toBeLessThanOrEqual(host.querySelector('.pr-composer')!.getBoundingClientRect().top + 1);
    await userEvent.keyboard('{Escape}');
    await expect.element(navigation).toHaveFocus();
    expect(host.querySelector('.flower-chat-transcript')).toBe(reading);
    expect(reading.scrollTop).toBe(offset);
    await navigation.click();
    await page.getByRole('button',{name:/Offline migration/}).click();
    await expect.element(page.getByRole('heading',{name:'Offline migration'})).toBeVisible();
    await expect.element(page.elementLocator(host.querySelector<HTMLElement>('.pr-split')!)).toHaveFocus();
    await navigation.click();
  } else {
    await page.getByRole('button',{name:fixture.works[2].goal}).click();
    await expect.element(page.getByRole('heading',{name:fixture.works[2].goal})).toBeVisible();
    await expect.element(page.getByText(fixture.followup)).toBeVisible(); await capture(host);
    const repositories = chinese ? '仓库与目录' : 'Repositories and directories';
    const open = rail.getByRole('button',{name:repositories,exact:true});
    await open.click();
    expect(document.querySelector('[role=menu]')).toBeNull();
    await expect.element(open).toHaveAttribute('aria-expanded','true');
    const panel = page.getByRole('tabpanel');
    await expect.element(panel.getByText('atlas-core',{exact:true})).toBeVisible();
    await capture(host);
    expectRailAlignment(host);
    const header = host.querySelector('.pr-conversation__head')!;
    expectAligned(host, '.pr-shortcut-actions button svg, .pr-picker-mark', 'center');
    expect(header.querySelector('.pr-role-mark,.pr-worker-parent,.pr-worker-icon,.pr-status')).toBeNull();
    expect(header.querySelector('h1')!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(header.querySelector('.pr-repository')).toBeNull();
    expect(header.querySelector('.pr-worker-status')!.getBoundingClientRect().width).toBeGreaterThan(24);
    expectAligned(host, '.pr-panel-hide, .pr-files .pr-asset button:last-child', 'center');
    expectAligned(host, '.pr-panel-head .pr-icon:not(.pr-panel-hide), .pr-files .pr-asset button:first-of-type', 'center');
    expectAligned(host, '.pr-panel-tab svg:first-child:not(.pr-panel-close *), .pr-file-actions button:first-child svg, .pr-files .pr-asset > svg', 'center');
    expectAligned(host, '.pr-panel-tab, .pr-file-actions button:first-child, .pr-files .pr-asset strong', 'text');
    expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth + 1);
    const actionIcons = panel.element().querySelectorAll('.pr-asset button svg');
    expect(actionIcons).toHaveLength(4);
    for (const icon of actionIcons) expect(icon.getBoundingClientRect().width).toBeGreaterThanOrEqual(14);
    expect(header.querySelector('.pr-meta,.pr-criteria-toggle')).toBeNull();
    const selectedWorker = host.querySelector<HTMLElement>('.pr-thread > .pr-work[aria-current]')!;
    expect(selectedWorker.parentElement!.querySelector('[title="Codex"] [data-terminal-agent-glyph="codex"]')).not.toBeNull();
    expect(selectedWorker.textContent).toBe(fixture.works[2].goal);
    expect(selectedWorker.getBoundingClientRect().height).toBeLessThanOrEqual(34);
    const size = (selector: string) => parseFloat(getComputedStyle(host.querySelector(selector)!).fontSize);
    expect(size('.pr-work-title')).toBeLessThanOrEqual(12);
    for (const title of host.querySelectorAll<HTMLElement>('.pr-work-title')) {
      expect(title.clientWidth).toBeGreaterThan(64);
      expect(getComputedStyle(title).whiteSpace).toBe('nowrap');
      expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight);
    }
    expect(size('.pr-title-line h1')).toBeLessThanOrEqual(13);
    expect(size('.pr-files .pr-asset strong')).toBeLessThanOrEqual(13);
    expect(header.querySelector('.pr-worker-status')!.getBoundingClientRect().height).toBeLessThanOrEqual(32);
    expect(host.querySelector('.pr-panel-head')!.getBoundingClientRect().bottom).toBeCloseTo(header.getBoundingClientRect().bottom,0);
    expect(host.querySelector('.flower-composer')!.getBoundingClientRect().right).toBeLessThanOrEqual(panel.element().getBoundingClientRect().left);
    for (const icon of host.querySelectorAll<HTMLImageElement>('[data-terminal-agent-glyph] img')) expect(icon.naturalWidth).toBeGreaterThan(0);
    await rail.getByRole('button',{name:chinese ? '资料' : 'Materials',exact:true}).click();
    await expect.element(rail.getByRole('button',{name:chinese ? '上传文件' : 'Upload',exact:true})).toBeVisible();
    await capture(host);
    expectAligned(host, '.pr-shortcut-actions button svg, .pr-picker-mark', 'center');
    await page.getByRole('radio',{name:chinese ? '功能视图' : 'Features',exact:true}).click(); await expect.element(page.getByRole('heading',{name:'Atlas Studio'})).toBeVisible();
    const entries = page.getByRole('list',{name:chinese ? '功能视图' : 'Features'}).getByRole('button').elements(); expect(entries).toHaveLength(8);
    for (const entry of entries) expect(entry.scrollWidth).toBeLessThanOrEqual(entry.clientWidth + 1);
    await capture(host);
  }
  await picker.click(); await expect.element(page.getByRole('option',{name:/Field Notes/})).toBeVisible();
  await expect.poll(() => Math.abs(document.querySelector('.pr-picker-menu')!.getBoundingClientRect().width - picker.element().getBoundingClientRect().width)).toBeLessThanOrEqual(1);
  await capture(document.body); await page.getByRole('option',{name:/Northline/}).click();
  await expect.element(page.getByRole('heading',{name:'Northline'})).toBeVisible();
  expect(host.querySelector('.pr-panels')).toBeNull();
  if (width > 720) await expect.element(rail).toBeVisible();
  else await expect.element(navigation).toHaveAttribute('aria-expanded','false');
  await expect.element(page.getByRole('button',{name:chinese ? '添加角色' : 'Add role',exact:true})).toBeVisible();
  expect(host.scrollWidth).toBe(host.clientWidth); await capture(host);
});
