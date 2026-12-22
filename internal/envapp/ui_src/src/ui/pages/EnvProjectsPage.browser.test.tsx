import '../../index.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { ActivityAppsMain } from '@floegence/floe-webapp-core/app';
import { createSignal, type JSX, type ParentProps } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { EnvContext, type EnvContextValue } from './EnvContext';
import EnvProjectsPage from './EnvProjectsPage';
import type { RoleExtensions } from './ProjectRoleExtensions';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { I18nProvider } from '../i18n';
import { avatarIDs, roleAvatar, RoleMark, specialistIcons, styledAvatar } from './ProjectIdentity';
import { createFlowerComposerDraftCoordinator, type FlowerComposerDraftCoordinator } from '../../../../../flower_ui/src';

vi.mock('../services/filesystemPicker', () => ({ useEnvFilesystemPicker: () => ({
  scopeKey: 'projects-test',
  loadPathContext: async () => ({ homePathAbs:'/workspace', defaultRootId:'home', roots:[{id:'home',label:'Home',pathAbs:'/workspace'}] }),
  loadDirectory: async (path:string) => {
    if (path === '/workspace') return [{id:'studio',name:'studio',path:'/workspace/studio',type:'folder'}];
    if (path === '/workspace/studio') return [];
    throw new Error('Outside the authorized filesystem root');
  },
}) }));
vi.mock('./EnvAIPage', () => ({
  EnvAIPage: (props: {
    projectID?: string;
    readOnly?: boolean;
    draftCoordinator: FlowerComposerDraftCoordinator;
    prepareInitialThread?: (requestID: string, modelID: string) => Promise<string>;
    embeddedConversation?: { terminal?:unknown; scope: string; threadID?: string; renderTurnAttachment?: (thread:string,turn:string,run:string) => JSX.Element; onAccepted?: (receipt: { client_request_id: string; thread_id: string }) => void };
  }) => <section data-project-terminal={!!props.embeddedConversation?.terminal} data-project-scope={props.embeddedConversation?.scope} data-project-thread={props.embeddedConversation?.threadID ?? ''} data-project-read-only={String(props.readOnly)}>
    <textarea aria-label="Project draft" value={props.draftCoordinator.read(props.embeddedConversation?.scope ?? '').value.text}
      onInput={event => props.draftCoordinator.open(props.embeddedConversation?.scope ?? '').mutate(value => ({ ...value, text: event.currentTarget.value }))} />
    <button type="button" disabled={props.readOnly} onClick={async () => {
      const threadID = await props.prepareInitialThread?.('request-1', 'model-1');
      if (threadID) document.querySelector('[data-project-route]')?.setAttribute('data-project-route', threadID);
    }}>Prepare project thread</button>
    <button type="button" onClick={() => props.embeddedConversation?.onAccepted?.({ client_request_id: 'request-1', thread_id: 'new-thread' })}>Accept project turn</button>
    <output data-project-route="" />
    {props.embeddedConversation?.renderTurnAttachment?.(props.embeddedConversation.threadID ?? '', 'dispatch', 'first')}
    {props.embeddedConversation?.renderTurnAttachment?.(props.embeddedConversation.threadID ?? '', 'dispatch', 'retry')}
  </section>,
}));
vi.mock('../services/terminalSessionCatalog', () => ({
  TerminalSessionCatalogProvider: (props: ParentProps) => props.children,
  useTerminalSessionCatalog: () => ({ groups: terminalGroups, hydrated: () => !terminalError(), permissionDenied: () => terminalError() === 'denied', error: terminalError, refresh: async () => {setTerminalError('');}, loading: () => false, createGroup: createTerminalGroup }),
}));
vi.mock('../widgets/TerminalPanel', () => ({ TerminalPanel: (props:{useProjectChat?: {open:(target:unknown)=>void}}) => <div data-terminal-panel-variant="panel">
    <button type="button" onClick={()=>props.useProjectChat?.open({id:'source',thread:'',title:'Shell',valid:()=>true,composer:{}})}>Attach shell</button>
  </div> }));
const [terminalGroups, setTerminalGroups] = createSignal<{id: string; pending?: boolean}[]>([]);
const [terminalError, setTerminalError] = createSignal('');
const createTerminalGroup = vi.fn(async (_request: { defaultWorkingDir: string }) => {});

const projectID = 'project-a';
const appTarget = { appID: 'example.app', appInstanceID: 'installed-app-1', surfaceID: 'main', expectedManagementRevision: 4 };
const roleArchitect = { id: 'role-architect', name: 'Architect', soul: 'Review system boundaries.', version: 2 };
const roleDeveloper = { id: 'role-developer', name: 'Developer', soul: 'Implement approved changes.', version: 1 };
const manager = { id: 'manager', name: 'Project Manager', soul: 'Coordinate the project.', version: 1, manager: true, worker_agents: ['codex','pi'] };
const project = { id: projectID, name: 'Atlas', description: 'Platform refresh', archived: false, revision: 4 };
const initialThreads = [
  { thread_id: 'thread-a', project_role_id: roleArchitect.id, project_role_name: roleArchitect.name, title: 'API review', run_status: 'running', run_updated_at_unix_ms: 30 },
  { thread_id: 'thread-b', project_role_id: roleArchitect.id, project_role_name: roleArchitect.name, title: 'Data model', run_status: 'waiting_user', run_updated_at_unix_ms: 20 },
  { thread_id: 'thread-c', project_role_id: roleDeveloper.id, project_role_name: roleDeveloper.name, title: 'Mobile shell', run_status: 'running', run_updated_at_unix_ms: 10 },
];

let release: (() => void) | undefined;
let dispose: (() => void) | undefined;
let drafts: FlowerComposerDraftCoordinator | undefined;
let host: HTMLDivElement;
let workspace: { project: typeof project; roles: typeof roleArchitect[]; repositories: { id: string; name: string; path: string }[]; materials: { id: string; kind: 'document' | 'link' | 'upload'; name: string; url?: string; size: number }[]; apps: { plugin_instance_id: string; added_at_ms: number }[]; resources?: { resource_owner: string; resource_id: string; added_at_ms: number }[] };
let roleHomes: Record<string,string> | undefined;
let threads: typeof initialThreads;
let createBody: Record<string, unknown> | undefined;
let materialBody: Record<string, unknown> | undefined;
let appBody: Record<string, unknown> | undefined;
let resourceBody: Record<string, unknown> | undefined;
let roleBody: Record<string, unknown> | undefined;
let roleCreateStatus = 200;
let workerCatalogGate: Promise<void> | undefined;
let stoppedWorker = '';
let mcpUnavailable = false;
let largeDirectory = false;
const directoryReads: string[] = [];
const mobileItem = {work_item_id: 'work-mobile', role_id: roleDeveloper.id, latest_thread_id: 'thread-c', repository_id: 'repo-main', goal: 'Mobile shell', acceptance_criteria: 'Pass navigation tests', status: 'running'};
const initialItems = [mobileItem, ...initialThreads.slice(0, 2).map(thread => ({ ...mobileItem, role_id: thread.project_role_id, work_item_id: `work-${thread.thread_id}`, latest_thread_id: thread.thread_id, goal: thread.title }))];
let workItems = initialItems;
let question: Record<string,unknown> | undefined;
const replies: unknown[] = [];
const runningWorker = { work_id: 'worker-1', work_item_id: mobileItem.work_item_id, role_id: roleDeveloper.id, thread_id: 'thread-c', worker_agent_id: 'claude_code', task: 'Review navigation', status: 'running' };
let workerRows: Array<typeof runningWorker & { started_at_ms?: number; progress?: {phase: string; since_ms: number} }> = [runningWorker];
let workLoads = 0;
let questionLoads = 0;
let workerStatus = 200;
let runRequests: string[] = [];
let handoffs: {turn_id:string; run_id:string; work_item_id:string; work_id:string; worker_agent_id:string; status:string}[] = [];
let observingRun: AbortSignal | undefined;
let detailStatus = 200;
let libraryStatus = 200;
let detailGate: Promise<void> | undefined;
let resourceCatalogGate: Promise<void> | undefined;
let libraryRows: typeof project[] | undefined;
let projectWrites: Record<string, unknown>[] = [];
let createStatus = 200;
let createGate: Promise<void> | undefined;
const openProjectApp = vi.fn(async () => {});
const [appInventoryFailed, setAppInventoryFailed] = createSignal(false);
const refreshProjectApps = vi.fn(async () => {setAppInventoryFailed(false); return true;});
const openFileBrowserAtPath = vi.fn(async (_path:string) => {});
let workflows: {id:string;role_id:string;title:string;published:boolean}[] = [];
const openedWorkflows: string[] = [];
function workflowDetails(row: typeof workflows[number]) {
  return {
    id: row.id, revision: 1, published_version: row.published ? 1 : 0, created_at:'2026-12-10', updated_at:'2026-12-10',
    definition: {format:2, title:row.title, goal:'Review release quality', model:'test/model', max_concurrent:1, timeout_seconds:600, allow_partial:false,
      nodes:[
        {id:'start',kind:'trigger',title:'Start',depends_on:[],trigger:{mode:'manual',overlap:'skip',capacity:1,queue_limit:1}},
        {id:'review',kind:'task',title:`Review ${row.id}`,depends_on:['start'],instruction:'Review the evidence.'},
        {id:'report',kind:'task',title:'Report',depends_on:['review'],instruction:'List blockers.'},
      ]},
  };
}
const resourceCatalog = [
  { resource_owner: 'managed_web_service', resource_id: 'managed-prod', kind: 'Web Service', name: 'Production API' },
  { resource_owner: 'container_service', resource_id: 'container-staging', kind: 'Container Service', name: 'Staging Worker' },
];

const json = (data: unknown) => new Response(JSON.stringify({ ok: true, data }), { headers: { 'Content-Type': 'application/json' } });

let extensions: RoleExtensions = {};
const extensionChanges: RoleExtensions[] = [];
const [settingsOpen, setSettingsOpen] = createSignal(false);
function bind() {
  release?.();
  release = bindSessionHTTP({
    fetch: async (input, init) => {
      const path = String(input);
      if (path.startsWith('/_redeven_proxy/api/automation/')) {
        const scope = new Headers(init?.headers).get('X-Redeven-Project-ID');
        if (path.endsWith('/role-workflows') && scope && scope !== projectID) return json([]);
        if (scope !== projectID || init?.method !== 'GET') throw new Error(`Unexpected Automation request: ${path}`);
        if (path.endsWith('/role-workflows')) return json(workflows);
        if (path.endsWith('/options')) return json({models:[{id:'test/model'}],default_directory:'/workspace'});
        if (path.endsWith('/extensions/tools')) return json([]);
        if (path.endsWith('/extensions/skills')) return json({catalog_version:1,skills:[]});
        if (path.endsWith('/extensions/mcp')) return json({servers:[]});
        if (path.endsWith('/extensions/agent-plugins')) return json({items:[],operations:[],sources:[],revision:1});
        if (path.endsWith('/workflows')) return json(workflows.map(workflowDetails));
        if (path.endsWith('/latest-edit')) return json(null);
        if (/\/runs(?:\?|$)/.test(path)) return json({items:[]});
        const target = workflows.find(row => path.endsWith(`/workflows/${row.id}`));
        if (target) { openedWorkflows.push(target.id); return json(workflowDetails(target)); }
      }
      if (path === '/_redeven_proxy/api/projects' && init?.method === 'POST') {
        projectWrites.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        await createGate;
        if (createStatus !== 200) return new Response(null, {status:createStatus});
        const created = {...project, id:'created-project', name:String(projectWrites.at(-1)?.name)};
        libraryRows = [created,...(libraryRows ?? [workspace.project])];
        return json({id:created.id});
      }
      if (path === '/_redeven_proxy/api/projects') return libraryStatus === 200 ? json(libraryRows ?? [workspace.project]) : new Response(null,{status:libraryStatus});
      if (path.endsWith('/restore') && init?.method === 'POST') {
        const id = path.split('/').at(-2);
        const row = (libraryRows ?? [workspace.project]).find(project => project.id === id)!;
        const body = JSON.parse(String(init.body));
        expect(body.revision).toBe(row.revision);
        expect(body.request_id).toBeTruthy();
        projectWrites.push(body);
        if (createStatus !== 200) return new Response(null,{status:createStatus});
        const restored = {...row, archived:false, revision:row.revision + 1};
        if (id === projectID) workspace = {...workspace,project:restored};
        libraryRows = libraryRows?.map(project => project === row ? restored : project);
        return json({id});
      }
      const alternate = libraryRows?.find(row => row.id !== projectID && path.split(/[/?]/)[4] === row.id);
      if (alternate) {
        if (path.endsWith(`/${alternate.id}`)) return json({project:alternate,roles:[],repositories:[],materials:[],resources:[],apps:[]});
        if (path.includes('/flower/threads?')) return json({role_homes:{}});
        if (path.endsWith('/workers') || path.endsWith('/work-items')) return json([]);
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}`) { await detailGate; return detailStatus === 200 ? json({...workspace,extensions}) : new Response(null,{status:detailStatus}); }
      if (path === `/_redeven_proxy/api/projects/${projectID}/extensions` && init?.method === 'PATCH') {
        expect(new Headers(init.headers).get('X-Redeven-Project-ID')).toBe(projectID);
        const {revision,request_id,...patch} = JSON.parse(String(init.body));
        expect(revision).toBe(workspace.project.revision);
        expect(request_id).toBeTruthy();
        extensionChanges.push(patch);
        extensions = {...extensions,...patch};
        workspace = {...workspace,project:{...workspace.project,revision:revision+1}};
        return json({id:projectID});
      }
      if (path.includes('/delivery-preview/')) return json({preview:null});
      if (path.includes('/worker-handoffs/')) {
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe(projectID);
        return json(path.endsWith('/thread-a') ? handoffs : []);
      }
      const runs = '/_redeven_proxy/api/projects/' + projectID + '/work-items/work-mobile/runs';
      if (path.endsWith('/work-items/another/runs')) return json([{...workerRows[1],project_id:projectID,started_at_ms:Date.now()-5000,progress:{pid:3190,phase:'worker'}}]);
      if (path.endsWith('/work-items/another/runs/worker-2/0')) return json({sealed:true,complete:true,last_seq:0,chunks:[]});
      if (path.startsWith(runs)) {
        expect(new Headers(init?.headers).get('X-Redeven-Project-ID')).toBe(projectID);
        const route = path.slice(runs.length);
        runRequests.push(route);
        const common = {...runningWorker, project_id:projectID, started_at_ms:Date.now()-3000, worker_agent_id:'pi'};
        if (!route && new Headers(init?.headers).get('X-Redeven-Run-Revision') === 'rev-1') {
          const signal = init?.signal;
          if (!signal) throw new Error('Missing cancellation');
          observingRun = signal;
          await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once:true}));
          return json([]);
        }
        if (!route) return json([
          {...common,work_id:'worker-1',progress:{pid:2178,phase:'worker',revision:'rev-1'}},
          {...common,work_id:'worker-0',status:'failed',ended_at_ms:Date.now(),acknowledged:true,notice:'Interrupted test'}
        ]);
        if (route === '/worker-0/0') return json({sealed:true,complete:false,last_seq:1,chunks:[{seq:1,text:'previous error'}]});
        if (route === '/worker-1/0') return json({has_more:true,last_seq:1,chunks:[{seq:1,text:'first part'}]});
        if (route === '/worker-1/1') return json({sealed:true,complete:true,last_seq:2,chunks:[{seq:2,text:' · second part'}]});
        throw new Error('Unexpected output cursor');
      }
      if (path.endsWith('/questions')) { questionLoads++; return json({questions:question?[question]:[],attention:[]}); }
      if (path.endsWith('/questions/pending') && init?.method==='POST') {
        expect(new Headers(init.headers).get('X-Redeven-Project-ID')).toBe(projectID);
        replies.push(JSON.parse(String(init.body)));
        question={...question,state:'delivered'};
        return json(question);
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/workers`) return workerStatus === 200 ? json(workerRows) : new Response(null,{status:workerStatus});
      if (path === `/_redeven_proxy/api/projects/${projectID}/work-items`) { workLoads++; return json(workItems); }
      if (path === `/_redeven_proxy/api/projects/${projectID}/workers/worker-1/stop` && init?.method === 'POST') { stoppedWorker = 'worker-1'; return json({ status: 'cancelling' }); }
      if (path.endsWith('/model-options')) return json({models:['fixture-a','fixture-b']});
      if (path === `/_redeven_proxy/api/projects/${projectID}/workers/catalog`) {
        await workerCatalogGate;
        return json({ items: [
          { id: 'redi', name: 'Redi Worker', available: true, task_mode: 'development' },
          { id: 'claude_code', name: 'Claude Code', available: true, task_mode: 'development' }, { id: 'codex', name: 'Codex', available: true, task_mode: 'development', version: 'codex-cli 0.172.0' },
          { id: 'opencode', name: 'OpenCode', available: true, task_mode: 'development' }, { id: 'pi', name: 'Pi', available: false, reason: 'unsupported_version' }, { id: 'antigravity', name: 'Antigravity CLI', available: false, reason: 'not_installed' },
        ] });
      }
      if (largeDirectory && /\/ai\/(skills|mcp|agent-plugins)$/.test(path)) {
        const group = path.split('/').at(-1)!;
        directoryReads.push(group);
        const rows = Array.from({length:300},(_,i)=>({id:'entry-'+i,revision:i+1,name:'Entry '+i,enabled:true}));
        if (group === 'mcp') return json({servers:rows.map((entry,i)=>({...entry,transport:'stdio',command:'private-command',tools:[{name:'list',description:'Browse orders'},{name:'query_'+i,description:'Inspect shipment '+i}]}))});
        if (group === 'agent-plugins') return json({items:rows.map((entry,i)=>({...entry,source:{type:'local'},package:{manifest:{name:entry.name,description:'Plan release '+i}}}))});
        return json({skills:rows.map((entry,i)=>({...entry,id:'user:/'+entry.id,effective:true,scope:'user',description:'Archive logs '+i}))});
      }
      if (path === '/_redeven_proxy/api/ai/skills') {
        const skills = [{ id: 'user:/review', name: 'Design review', enabled: true, effective: true }];
        if (workerCatalogGate) {
          await workerCatalogGate;
          for (const name of ['Release', 'Research', 'Documentation', 'Validation']) skills.push({ ...skills[0], name, id: 'user:/' + name });
        }
        return json({skills});
      }
      if (path === '/_redeven_proxy/api/ai/mcp') return mcpUnavailable ? new Response(null, { status: 503 }) : json({ servers: [{ id: 'docs', name: 'Documentation', revision: 3, enabled: true }] });
      if (path === '/_redeven_proxy/api/ai/agent-plugins') return json({ items: [{ id: 'mobile', package: { manifest: { name: 'Mobile tools' } }, revision: 4, enabled: true }] });
      if (path.startsWith(`/_redeven_proxy/api/projects/${projectID}/roles/`) && init?.method === 'PATCH') {
        roleBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        workspace = {...workspace, roles:workspace.roles.map(role => role.id === path.split('/').at(-1) ? {...role,...roleBody} : role)};
        return json({ id: projectID });
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/roles` && init?.method === 'POST') {
        roleBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        if (roleCreateStatus !== 200) return new Response(null, {status:roleCreateStatus});
        workspace = {...workspace, roles:[...workspace.roles, {...roleBody, id:'created-role', version:1, name:String(roleBody.name), soul:String(roleBody.soul)}]};
        return json({id:projectID});
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/repositories` && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {name:string;path:string};
        workspace = {...workspace,repositories:[...workspace.repositories,{id:'new-repo',name:body.name,path:body.path}]}; return json({id:'new-repo'});
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/resources/catalog`) {
        await resourceCatalogGate;
        return json(resourceCatalog);
      }
      if (path === '/_redeven_proxy/api/projects/resources/managed_web_service/managed-prod/projects') return json({ projects: [project, { id: 'project-b', name: 'Borealis', archived: false }] });
      if (path.startsWith(`/_redeven_proxy/api/projects/${projectID}/flower/threads?`)) return json({ threads, role_homes:roleHomes, next_cursor: '' });
      if (path === `/_redeven_proxy/api/projects/${projectID}/flower/threads` && init?.method === 'POST') {
        createBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        roleHomes = {...roleHomes,[String(createBody.role_id)]:'new-thread'};
        return json({ client_request_id: createBody.client_request_id, thread: { thread_id: 'new-thread' } });
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/materials` && init?.method === 'POST') {
        materialBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        const material = materialBody.material as { kind: 'document' | 'link' | 'upload'; url?: string; text?: string; bytes?: string };
        const id = 'material-1';
        workspace = { ...workspace, materials: [...workspace.materials, { id, kind: material.kind, name: String(materialBody.name), url: material.url, size: material.text?.length ?? (material.bytes ? atob(material.bytes).length : 0) }] };
        return json({ id });
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/apps` && init?.method === 'POST') {
        appBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        workspace = { ...workspace, project: { ...workspace.project, revision: workspace.project.revision + 1 }, apps: [...workspace.apps, { plugin_instance_id: String(appBody.plugin_instance_id), added_at_ms: 1 }] };
        return json({ id: projectID });
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/apps/installed-app-1` && init?.method === 'DELETE') {
        workspace = { ...workspace, project: { ...workspace.project, revision: workspace.project.revision + 1 }, apps: workspace.apps.filter(item => item.plugin_instance_id !== 'installed-app-1') };
        return json({ id: projectID });
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/resources` && init?.method === 'POST') {
        resourceBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        workspace = { ...workspace, project: { ...workspace.project, revision: workspace.project.revision + 1 }, resources: [...(workspace.resources ?? []), { resource_owner: String(resourceBody.resource_owner), resource_id: String(resourceBody.resource_id), added_at_ms: 1 }] };
        return json({ id: projectID });
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/resources` && init?.method === 'DELETE') {
        const removeBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        resourceBody = removeBody;
        workspace = { ...workspace, project: { ...workspace.project, revision: workspace.project.revision + 1 }, resources: (workspace.resources ?? []).filter(item => item.resource_id !== removeBody.resource_id) };
        return json({ id: projectID });
      }
      if (path === `/_redeven_proxy/api/projects/${projectID}/materials/material-1`) return new Response('Architecture notes', { headers: { 'Content-Type': 'application/octet-stream' } });
      if (path === `/_redeven_proxy/api/projects/${projectID}/archive` && init?.method === 'POST') {
        workspace = { ...workspace, project: { ...workspace.project, archived: true, revision: workspace.project.revision + 1 } };
        libraryRows = libraryRows?.map(row => row.id === projectID ? workspace.project : row);
        return json({ id: projectID });
      }
      throw new Error(`Unexpected request: ${path}`);
    },
    events: async function* () {},
  });
}

async function openWorker(goal:string) {
  const back=host.querySelector<HTMLButtonElement>('.pr-worker-back');
  if (back) await page.elementLocator(back).click();
  else await page.getByRole('button',{name:'Worker status',exact:true}).click();
  await page.getByRole('tabpanel').getByText(goal,{exact:true}).click();
}

function mount(width = 1280, writable = () => true, activity = () => 'projects') {
  const [phase, setPhase] = createSignal<'pending' | 'ready'>('pending');
  host = document.createElement('div');
  host.style.cssText = `height:820px;width:${width}px`;
  document.body.append(host);
  const env = {
    env_id: () => 'projects-acceptance',
    settingsOpen, openSettings: (section:string) => {expect(section).toBe('extensions');setSettingsOpen(true);},
    env: () => ({ permissions: { can_read: true, can_write: writable(), can_execute: true } }),
    resourceCacheAccess: () => ({ phase: phase(), generation: 1, authenticatedScope: 'owner/environment' }),
    flowerDraftCoordinator: drafts,
    projectAppInventory: () => ({ state: appInventoryFailed() ? 'error' : 'ready', items: [{ appInstanceID: 'installed-app-1', displayName: 'Metrics', launchTarget: appTarget }] }),
    refreshProjectApps,
    openProjectApp,
    openFileBrowserAtPath,
  } as unknown as EnvContextValue;
  dispose = render(() => <FloeProvider><I18nProvider><EnvContext.Provider value={env}>
    <ActivityAppsMain activeId={activity} activationMode="after-paint" views={[
      {id:'projects', render: () => <EnvProjectsPage />},
      {id:'applications', render: () => <div>Applications</div>},
    ]} />
  </EnvContext.Provider></I18nProvider></FloeProvider>, host);
  bind();
  setPhase('ready');
}

function seedSelection() {
  localStorage.setItem(`redeven.projects.selection:projects-acceptance:${projectID}`, JSON.stringify({ roleID: roleArchitect.id, threadID: 'thread-a', features: false, feature: 'overview' }));
}

beforeEach(() => {
  roleHomes = {[roleArchitect.id]:'thread-a',[roleDeveloper.id]:'thread-c'};
  resourceCatalogGate = undefined;
  workspace = { project, roles: [roleArchitect, roleDeveloper], repositories: [{ id: 'repo-main', name: 'Main', path: '/workspace/main' }], materials: [], apps: [], resources: [] };
  threads = initialThreads;
});

afterEach(() => {
  dispose?.();
  release?.();
  drafts?.dispose();
  drafts = undefined;
  dispose = release = undefined;
  host?.remove();
  localStorage.clear();
  createBody = undefined;
  materialBody = undefined;
  appBody = undefined;
  resourceBody = undefined;
  extensions = {}; extensionChanges.length = 0; setSettingsOpen(false);
  roleBody = undefined;
  roleCreateStatus = 200;
  workerCatalogGate = undefined;
  stoppedWorker = '';
  mcpUnavailable = false;
  largeDirectory = false;
  directoryReads.length = 0;
  workerRows = [runningWorker];
  handoffs = [];
  question=undefined; replies.length=0; questionLoads=0;
  workLoads = 0; workerStatus = detailStatus = libraryStatus = 200; detailGate = undefined; libraryRows = undefined;
  workItems = initialItems;
  projectWrites = []; createGate = undefined; createStatus = 200;
  openProjectApp.mockClear();
  refreshProjectApps.mockClear(); setAppInventoryFailed(false);
  openFileBrowserAtPath.mockClear(); workflows = []; openedWorkflows.length = 0;
  setTerminalError('');
  setTerminalGroups([]);
});

it('clears obsolete local conversation state and only opens the current role home', async () => {
  roleHomes = {[roleArchitect.id]:'thread-b',[roleDeveloper.id]:'thread-c'};
  const key = 'redeven.projects.selection:projects-acceptance:' + projectID;
  localStorage.setItem(key,JSON.stringify({roleID:roleArchitect.id,threadID:'thread-a',positions:{[roleArchitect.id]:{threadID:'thread-a'}},independent:true,draft:true,itemID:'stale'}));
  localStorage.setItem(key + ':threads',JSON.stringify({'thread-a':'archived','thread-b':'pinned'}));
  localStorage.setItem(key + ':other','untouched');
  libraryRows = [project,{...project,id:'archived',archived:true}];
  const old = 'redeven.projects.selection:projects-acceptance:archived';
  localStorage.setItem(old, JSON.stringify({roleID:'manager',features:true,feature:'settings',threadID:'legacy'}));
  localStorage.setItem(old + ':threads','legacy');
  const foreign = 'redeven.projects.selection:other:archived:threads';
  localStorage.setItem(foreign,'preserve');
  await page.viewport(1200,820); mount(1200);
  const current = () => host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread');
  await expect.poll(current).toBe('thread-b');
  const rail = page.getByRole('complementary',{name:'Projects'});
  expect(host.querySelector('.pr-new-thread,.pr-thread,.pr-thread-options')).toBeNull();
  expect(rail.element().textContent).not.toContain('API review');
  expect(localStorage.getItem(key + ':threads')).toBeNull();
  expect(localStorage.getItem(key + ':other')).toBe('untouched');
  expect(localStorage.getItem(old + ':threads')).toBeNull();
  expect(JSON.parse(localStorage.getItem(old)!)).toEqual({roleID:'manager',features:true,feature:'settings'});
  expect(localStorage.getItem(foreign)).toBe('preserve');
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({roleID:roleArchitect.id,features:false,feature:'overview'});
  await rail.getByRole('button',{name:/Claude Code ·/}).click();
  await expect.element(page.getByRole('tabpanel')).toBeVisible();
  expect(current()).toBe('thread-b');
  await rail.getByRole('button',{name:'Developer',exact:true}).click();
  expect(current()).toBe('thread-c');
  await rail.getByRole('button',{name:'Architect',exact:true}).click();
  expect(current()).toBe('thread-b');
  expect(createBody).toBeUndefined();
});

it('detaches the previous role version even when its new home index is unavailable', async () => {
  await page.viewport(1200,820); seedSelection(); mount();
  const current = () => host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread');
  await expect.poll(current).toBe('thread-a');
  roleHomes = undefined;
  workspace = {...workspace,project:{...project, revision:project.revision+1},roles:[{...roleArchitect,version:roleArchitect.version+1},roleDeveloper]};
  await expect.poll(() => host.querySelector('.pr-tree [role=alert]'),{timeout:8000}).not.toBeNull();
  expect(current()).toBeUndefined();
  roleHomes = {[roleDeveloper.id]:'thread-c'};
  await page.getByRole('button',{name:'Retry',exact:true}).first().click();
  await expect.poll(current).toBe('');
  expect(createBody).toBeUndefined();
},12000);

it('never promotes an old conversation when the current role has no home', async () => {
  roleHomes = {};
  drafts = createFlowerComposerDraftCoordinator();
  await page.viewport(1200,820); seedSelection(); mount(1200);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Main discussion');
  await page.getByRole('button',{name:'Architect',exact:true}).click();
  await expect.element(draft).toHaveValue('Main discussion');
  expect(host.querySelector('.pr-new-thread,.pr-thread,.pr-thread-options')).toBeNull();
  await page.getByRole('button',{name:'Prepare project thread'}).click();
  expect(createBody).toMatchObject({primary:true, role_id:roleArchitect.id});
});

it('navigates by conversation identity and keeps internal execution out of the role list', async () => {
  const source = {...initialThreads[0],title:'Offline calculator'};
  const delivery = {...source,thread_id:'internal',work_item_id:'calculator'};
  const continuation = {...delivery,thread_id:'follow-up',title:'Check keyboard support'};
  threads = [continuation,delivery,source,{...source,thread_id:'unrelated'},initialThreads[2]];
  const work = {...mobileItem,role_id:source.project_role_id,work_item_id:'calculator',goal:'Build a calculator with a very long list of requirements',latest_thread_id:continuation.thread_id,status:'failed',last_run_id:'attempt',execution_thread_id:delivery.thread_id,execution_scope:{source_thread:source.thread_id,worker:'pi'}};
  workItems = [work,mobileItem];
  await page.viewport(1200,820); seedSelection(); mount(1200);
  const rail = page.getByRole('complementary',{name:'Projects'});
  await expect.element(rail.getByRole('button',{name:'Architect',exact:true})).toBeVisible();
  expect(rail.element().textContent).not.toContain('Offline calculator');
  expect(rail.element().textContent).not.toContain('Check keyboard support');
  const chat = () => host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread');
  expect(chat()).toBe(source.thread_id);
  await openWorker(work.goal);
  await expect.element(page.getByRole('tabpanel').getByText('Work item · Failed',{exact:true})).toBeVisible();
  expect(chat()).toBe(source.thread_id);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Keep only here');
  await rail.getByRole('button',{name:'Developer',exact:true}).click();
  expect(chat()).toBe('thread-c');
  await rail.getByRole('button',{name:'Architect',exact:true}).click();
  expect(chat()).toBe(source.thread_id);
  await expect.element(draft).toHaveValue('Keep only here');
  await page.getByRole('radio',{name:'Features'}).click();
  await rail.getByRole('button',{name:/^Work\b/}).click();
  await expect.element(page.getByRole('button',{name:/^Build a calculator/})).toBeVisible();
  await page.getByRole('radio',{name:'Roles'}).click();
  await expect.element(draft).toHaveValue('Keep only here');
});

it('preserves the last role conversation while inspecting restricted work', async () => {
  const source = initialThreads[1];
  const delivery = {...source,thread_id:'internal',work_item_id:'calculator',title:'Internal execution'};
  const work = {...mobileItem,role_id:source.project_role_id,work_item_id:'calculator',goal:'Build calculator',latest_thread_id:delivery.thread_id,status:'verified',execution_thread_id:delivery.thread_id,source_thread_id:source.thread_id};
  threads = [...initialThreads,delivery];
  workItems = [work];
  roleHomes = {...roleHomes,[roleArchitect.id]:source.thread_id};
  workerRows = [];
  await page.viewport(1200,820); mount(1200);
  const rail = page.getByRole('complementary',{name:'Projects'});
  const chat = () => host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread');
  await rail.getByRole('button',{name:'Architect',exact:true}).click();
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Check decimals');
  await page.getByRole('radio',{name:'Features'}).click();
  await rail.getByRole('button',{name:/^Work\b/}).click();
  await page.getByRole('button',{name:/^Build calculator/}).click();
  expect(chat()).toBe(source.thread_id);
  await rail.getByRole('button',{name:'Developer',exact:true}).click();
  await rail.getByRole('button',{name:'Architect',exact:true}).click();
  expect(chat()).toBe(source.thread_id);
  await expect.element(draft).toHaveValue('Check decimals');
});

it('filters work by state rather than the number of verified subtasks', async () => {
  const group = {...mobileItem,goal:'Review release',status:'open',child_count:3,verified_children:1};
  workItems = [group, {...initialItems[1],status:'verified'}];
  workerRows = [];
  await page.viewport(1200,820); mount(1200);
  await page.getByRole('radio',{name:'Features'}).click();
  await page.getByRole('complementary',{name:'Projects'}).getByRole('button',{name:/^Work\b/}).click();
  await page.getByRole('combobox',{name:'All statuses'}).click();
  await expect.element(page.getByRole('option',{name:/1\/3/})).not.toBeInTheDocument();
  await page.getByRole('option',{name:'Open',exact:true}).click();
  const records = page.getByRole('button',{name:/^Review release/});
  await expect.element(records).toHaveTextContent('1/3');
  group.verified_children = 2;
  await expect.element(records,{timeout:7200}).toHaveTextContent('2/3');
  expect(host.querySelectorAll('.pr-work-record')).toHaveLength(1);
});

it('keeps the role conversation independent of parallel work and later follow-up', async () => {
  const first = {...mobileItem, conversation_ids:['thread-c','follow'],latest_thread_id:'follow', last_run_id:'worker-1'};
  const second = {...mobileItem, conversation_ids:['thread-c'], work_item_id:'another',goal:'Compare desktop', status:'failed',last_run_id:'worker-2'};
  workItems = [first,second];
  threads = [...initialThreads,{...initialThreads[2],thread_id:'follow',title:'Follow up'}];
  await page.viewport(1200,820); mount(1200);
  const group = page.getByRole('complementary',{name:'Projects'});
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('New independent question');
  expect(host.querySelector('.pr-conversation__head')?.textContent).not.toMatch(/Main|Acceptance criteria|Failed/);
  expect(group.element().textContent).not.toContain('Failed');
  await openWorker(mobileItem.goal);
  const panel = page.getByRole('tabpanel');
  await panel.getByText('Run details').click();
  await expect.element(panel.getByText('PID 2178')).toBeVisible();
  await openWorker(second.goal);
  await panel.getByRole('button',{name:'Acceptance criteria'}).click();
  await expect.element(panel.getByText('Pass navigation tests')).toBeVisible();
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-c');
  await expect.element(draft).toHaveValue('New independent question');
  expect(createBody).toBeUndefined();
});

it('pauses the Worker and question snapshots while hidden and refreshes both on return', async () => {
  const [activity,select]=createSignal('projects');
  seedSelection(); mount(1280,undefined,activity);
  await expect.poll(()=>Math.min(workLoads,questionLoads)).toBeGreaterThan(0);
  const before=[workLoads,questionLoads];
  select('applications');
  await new Promise(resolve=>setTimeout(resolve,5300));
  expect([workLoads,questionLoads]).toEqual(before);
  select('projects');
  await expect.poll(()=>workLoads).toBeGreaterThan(before[0]);
  await expect.poll(()=>questionLoads).toBeGreaterThan(before[1]);
},15000);

it.each([1280,320])('shares a pending question with its Worker and keeps chat available at %ipx',async width=>{
  const first={...mobileItem,role_id:roleArchitect.id,latest_thread_id:'thread-a',last_run_id:'worker-1'};
  workItems=[first,initialItems[1]];
  question={question_id:'pending',thread_id:'thread-a',turn_id:'dispatch',run_id:'first',role_id:roleArchitect.id,
    work_item_id:first.work_item_id,related_work_id:first.last_run_id,title:'Choose destination',state:'pending',questions:[
      {id:'location',label:'Where?',kind:'select_or_write',options:[{id:'default',label:'Local folder'}]},
      {id:'contents',label:'Which files?',kind:'select',options:[{id:'new',label:'Start empty'}]},
    ]};
  const [writable,setWritable]=createSignal(true);
  await page.viewport(width,780);seedSelection();mount(width,writable);
  const chat=page.getByRole('textbox',{name:'Project draft'});
  await chat.fill('Keep this draft');
  const card=page.getByRole('region',{name:'Choose destination'});
  await card.getByText('Local folder').click();
  await card.getByText('Write an answer').click();
  await expect.element(card.getByRole('button',{name:'Next'})).toBeDisabled();
  await card.getByRole('textbox').fill('calculator-standalone');
  await card.getByRole('button',{name:'Next'}).click();
  await page.getByRole('button',{name:'Worker status',exact:true}).click();
  const panel=page.getByRole('tabpanel');
  await expect.element(panel.getByText('Reply needed')).toBeVisible();
  const pendingRow = panel.element().querySelector('.pr-worker-entry[data-waiting=true]')!;
  expect.soft(pendingRow.querySelector('small')).toBeNull();
  expect(pendingRow.querySelector('.pr-worker-phase svg')).not.toBeNull();
  await panel.getByText(first.goal,{exact:true}).click();
  await expect.element(panel.getByText('2 / 2')).toBeVisible();
  await panel.getByRole('button',{name:'Previous'}).click();
  await expect.element(panel.getByRole('textbox',{name:'Where?'})).toHaveValue('calculator-standalone');
  await panel.getByRole('button',{name:'Next'}).click();
  await panel.getByText('Start empty').click();
  await expect.element(chat).toHaveValue('Keep this draft');
  expect(replies).toHaveLength(0);
  await panel.getByRole('button',{name:'Submit answers'}).click();
  await expect.element(panel.getByText('Answered')).toBeVisible();
  expect(replies).toEqual([{answers:[{id:'location',text:'calculator-standalone'},{id:'contents',option_id:'new'}]}]);
  const status=page.getByRole('button',{name:'Worker status',exact:true});
  await status.click();
  await expect.element(panel.getByText(first.goal,{exact:true})).toBeVisible();
  await expect.element(status).toHaveAttribute('aria-expanded','true');
  await status.click();
  await expect.element(status).toHaveAttribute('aria-expanded','false');
  await expect.element(chat).toHaveValue('Keep this draft');
  setWritable(false);
  await expect.element(card).not.toBeInTheDocument();
});

it('opens the exact dispatched attempt from a handoff without moving the conversation', async () => {
  const first = {...mobileItem, role_id:roleArchitect.id, latest_thread_id:'thread-a', last_run_id:'worker-1'};
  workItems = [first];
  const prior = {turn_id:'dispatch',run_id:'first',work_item_id:first.work_item_id,work_id:'worker-0',worker_agent_id:'pi',status:'failed'};
  handoffs = [prior, {...prior,run_id:'retry',work_id:'worker-1',status:'running'}, {...prior,turn_id:'other',work_id:'hidden'}];
  runRequests = [];
  await page.viewport(1200,820); seedSelection(); mount(1200);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Keep this draft');
  const previous = page.getByRole('button',{name:/Pi.*Mobile shell.*Failed/});
  await expect.element(previous).toBeVisible();
  expect(host.querySelectorAll('.pr-handoff')).toHaveLength(2);
  expect(runRequests).toHaveLength(0);
  await previous.click();
  const panel = page.getByRole('tabpanel');
  await expect.element(panel.getByText('previous error')).toBeVisible();
  expect(runRequests).not.toContain('/worker-1/0');
  await expect.element(previous).toHaveAttribute('aria-pressed','true');
  const latest = host.querySelectorAll<HTMLButtonElement>('.pr-handoff')[1];
  latest.click();
  await expect.element(panel.getByText('first part · second part')).toBeVisible();
  await expect.element(previous).toHaveAttribute('aria-pressed','false');
  latest.click();
  expect(runRequests.filter(route => route === '/worker-1/0')).toHaveLength(1);
  await expect.element(draft).toHaveValue('Keep this draft');
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-a');
});

it('does not read the previous output when opening a queued handoff', async () => {
  const pending = {work_id:'pending',worker_agent_id:'pi'};
  const first = {...mobileItem, role_id:roleArchitect.id, latest_thread_id:'thread-a', last_run_id:'worker-0',status:'failed',queued_worker:pending};
  workItems = [first];
  workerRows = [];
  handoffs = [{turn_id:'dispatch',run_id:'retry',work_item_id:first.work_item_id,...pending,status:'queued'}];
  runRequests = [];
  await page.viewport(1200,820); seedSelection(); mount(1200);
  await page.getByRole('button',{name:/Pi.*Mobile shell.*Queued/}).click();
  const panel = page.getByRole('tabpanel');
  await expect.element(panel.getByRole('button',{name:'Cancel',exact:true})).toBeVisible();
  expect(runRequests).toEqual([]);
  await expect.element(panel.getByText('previous error')).not.toBeInTheDocument();
});

it('groups handoffs on narrow screens and never substitutes the latest run for a missing one', async () => {
  const first = {...mobileItem, role_id:roleArchitect.id, latest_thread_id:'thread-a', last_run_id:'worker-1',goal:'Check the destination of every navigation gesture across sections '.repeat(3)};
  workItems = [first];
  handoffs = Array.from({length:5}, (_,index) => ({turn_id:'dispatch',run_id:'first',work_item_id:first.work_item_id,
    work_id:'missing-'+index,worker_agent_id:'pi',status:'interrupted'}));
  runRequests = [];
  await page.viewport(360,820); seedSelection(); mount(360);
  const more = page.getByRole('button',{name:'Show 2 more'});
  await expect.element(more).toBeVisible();
  expect(host.querySelectorAll('.pr-handoff')).toHaveLength(3);
  await more.click();
  expect(host.querySelectorAll('.pr-handoff')).toHaveLength(5);
  const card = host.querySelector<HTMLButtonElement>('.pr-handoff')!;
  const title = card.querySelector<HTMLElement>('.pr-handoff-goal')!;
  expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
  expect(getComputedStyle(title).textOverflow).toBe('clip');
  expect(card.offsetHeight).toBeLessThanOrEqual(48);
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
  await page.getByRole('button',{name:'Show less'}).click();
  expect(host.querySelectorAll('.pr-handoff')).toHaveLength(3);
  card.focus();
  await userEvent.keyboard('{Enter}');
  const panel = page.getByRole('tabpanel');
  await expect.element(panel.getByRole('button',{name:'Retry'})).toBeVisible();
  await expect.element(panel.getByRole('button',{name:'Stop',exact:true})).not.toBeInTheDocument();
  expect(runRequests.filter(route => route)).toEqual([]);
});

it('keeps the selected draft when inspecting concurrent deliveries from another conversation', async () => {
  const source = {...initialThreads[2],thread_id:'proposal',title:'Reservation request'};
  const first = {...mobileItem,source_thread_id:source.thread_id,execution_thread_id:'thread-c',last_run_id:'worker-1'};
  const second = {...first,work_item_id:'another',latest_thread_id:'second',execution_thread_id:'second',goal:'Compare desktop',last_run_id:'worker-2'};
  workItems = [first,second];
  workerRows = [runningWorker,{...runningWorker,work_item_id:'another',work_id:'worker-2',thread_id:'second',worker_agent_id:'pi',task:'Check desktop'}];
  threads = [...initialThreads,source,{...initialThreads[2],thread_id:'second'}];
  await page.viewport(1200,820); seedSelection(); mount(1200);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Keep this draft');
  const group = page.getByRole('complementary',{name:'Projects'});
  const chat = group.getByRole('button',{name:'Developer',exact:true});
  const firstWorker = group.getByRole('button',{name:'Claude Code · Mobile shell'});
  const secondWorker = group.getByRole('button',{name:'Pi · Compare desktop'});
  await expect.element(firstWorker).toBeVisible();
  await expect.element(secondWorker).toBeVisible();
  expect(chat.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(firstWorker.element().getBoundingClientRect().top);
  expect(firstWorker.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(secondWorker.element().getBoundingClientRect().top);
  expect(chat.element().textContent).toBe('Developer');
  await firstWorker.click();
  const panel = page.getByRole('tabpanel');
  await panel.getByText('Run details').click();
  await expect.element(panel.getByText('PID 2178')).toBeVisible();
  await secondWorker.click();
  await expect.element(secondWorker).toHaveAttribute('aria-pressed','true');
  await expect.element(firstWorker).toHaveAttribute('aria-pressed','false');
  await expect.element(panel.getByText('PID 2178')).not.toBeInTheDocument();
  await panel.getByText('Run details').click();
  await expect.element(panel.getByText('PID 3190')).toBeVisible();
  await expect.element(draft).toHaveValue('Keep this draft');
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-a');
  expect(host.querySelectorAll('.pr-thread')).toHaveLength(0);
  expect(createBody).toBeUndefined();
  expect(stoppedWorker).toBe('');
});

it('never offers legacy titles in search or as additional pages', async () => {
  threads = Array.from({length:12},(_,index) => ({...initialThreads[0],thread_id:'chat-'+index,title:'Chat '+index,run_status:'idle'}));
  workItems = []; workerRows = [];
  await page.viewport(1280,900); mount();
  await page.getByRole('textbox',{name:'Find roles, work or workers'}).fill('Chat 9');
  await expect.element(page.getByText('No results')).toBeVisible();
  expect(host.querySelector('.pr-thread,.pr-more,.pr-thread-options')).toBeNull();
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-a');
  expect(projectWrites).toEqual([]);
});

it('opens the manager before specialists and resumes an explicit specialist selection after reopening', async () => {
  workspace.roles.push(manager);
  workItems = [...initialItems, {...mobileItem, role_id:manager.id, work_item_id:'planning',latest_thread_id:'planning-chat',goal:'Plan the launch'}];
  await page.viewport(1200,820); mount(1200);
  await expect.element(page.getByRole('heading',{name:'Manager Redi'})).toBeVisible();
  expect(host.querySelector('.pr-role')?.getAttribute('data-manager')).toBe('true');
  expect(host.querySelector('[data-project-scope]')?.getAttribute('data-project-scope')).toBe('project:project-a:role:manager:thread:draft');
  expect(host.querySelector('.pr-role .pr-tree-note')).toBeNull();
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  dispose?.(); host.remove(); mount(1200);
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible();
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-c');
});

async function openRolePicker(name: string) {
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  const picker = page.getByRole('dialog', { name, exact: true });
  await expect.element(picker).toBeVisible();
  return picker;
}

async function chooseRoleCapability(group: string, name: string) {
  const picker = await openRolePicker(group);
  await picker.getByText(name, { exact: true }).click();
  await picker.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect.poll(() => document.querySelector('.pr-catalog-dialog')).toBeNull();
}

it('browses a large catalog at minimum width without overflowing or hiding the actions', async () => {
  largeDirectory = true;
  await page.viewport(320, 640); seedSelection(); mount(320);
  await page.getByRole('button', { name: 'Roles and work' }).click();
  await page.getByRole('button', { name: 'Edit role', exact: true }).first().click();
  const picker = await openRolePicker('MCP connections');
  await expect.element(picker.getByRole('button', { name: 'Next page' })).toBeVisible();
  const area = picker.element();
  await expect.element(picker).toHaveAttribute('data-floating-presence', 'open');
  await Promise.allSettled(area.getAnimations().map(animation => animation.finished));
  expect(new DOMMatrix(getComputedStyle(area).transform).isIdentity).toBe(true);
  for (const element of [area, ...area.querySelectorAll('.pr-catalog, .pr-catalog-results, .pr-catalog-pages')]) {
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
  }
  const confirm = picker.getByRole('button', { name: 'Confirm' });
  const before = confirm.element().getBoundingClientRect();
  expect(before.bottom).toBeLessThanOrEqual(innerHeight);
  await page.screenshot({element: area});
  await picker.getByRole('textbox').fill('shipment 240');
  await expect.element(picker.getByText('Entry 240', {exact:true})).toBeVisible();
  expect(confirm.element().getBoundingClientRect().top).toBeCloseTo(before.top, 0);
  await picker.getByRole('textbox').fill('missing');
  await expect.element(picker.getByRole('status')).toBeVisible();
});

it('respects the direct selection limit across pages and allows replacement', async () => {
  largeDirectory = true;
  const skills = Array.from({ length: 32 }, (_, i) => 'user:/entry-' + i);
  const architect = { ...roleArchitect, skills };
  workspace = { ...workspace, roles: [architect, roleDeveloper] };
  await page.viewport(1280, 900); seedSelection(); mount();
  await page.getByRole('button', { name: 'Edit role', exact: true }).first().click();
  const picker = await openRolePicker('Skills');
  const search = picker.getByRole('textbox');
  await expect.element(picker).toHaveTextContent('Limit of 32');
  await search.fill('Entry 299');
  const last = picker.getByRole('checkbox', { name: 'Entry 299' });
  await expect.element(last).toBeDisabled();
  await search.fill('Entry 0');
  await picker.getByText('Entry 0', { exact: true }).click();
  await search.fill('Entry 299');
  await expect.element(last).toBeEnabled();
  await picker.getByText('Entry 299', { exact: true }).click();
  await expect.element(picker).toHaveTextContent('Limit of 32');
  await picker.getByRole('button', { name: 'Confirm' }).click();
  await expect.element(picker).not.toBeInTheDocument();
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => roleBody).toMatchObject({ skills: [...skills.slice(1), 'user:/entry-299'] });
});

it('opens only the requested role catalog and searches hundreds of descriptions without losing selections', async () => {
  largeDirectory = true;
  await page.viewport(1280,900); seedSelection(); mount();
  await page.getByRole('button',{name:'Edit role',exact:true}).first().click();
  const editor = page.getByRole('dialog',{name:'Edit role'});
  await expect.element(editor.getByRole('combobox',{name:'Worker agent'})).toBeEnabled();
  expect(directoryReads).toEqual([]);
  expect(editor.element().querySelectorAll('.pr-choice-name')).toHaveLength(0);
  const groups = [['Skills','Archive logs 299'],['MCP connections','Inspect shipment 299'],['Redi plugins','Plan release 299']];
  for(const [name,query] of groups){
    const trigger = editor.getByRole('button',{name,exact:true});
    await trigger.click();
    const picker = page.getByRole('dialog',{name,exact:true});
    const search = picker.getByRole('textbox');
    await expect.element(search).toHaveFocus();
    await expect.element(picker.getByText('Entry 0',{exact:true})).toBeVisible();
    expect(picker.getByRole('checkbox').elements()).toHaveLength(10);
    expect(picker.element().textContent).not.toContain('private-command');
    await picker.getByRole('button',{name:'Next page'}).click();
    await picker.getByText('Entry 10',{exact:true}).click();
    await search.fill(query);
    await expect.element(picker.getByText('Entry 299',{exact:true})).toBeVisible();
    expect(picker.getByRole('checkbox').elements()).toHaveLength(1);
    await expect.element(picker).toHaveTextContent(query);
    if (name === 'MCP connections') {
      await picker.getByText('Details', { exact: true }).click();
      await expect.element(picker).toHaveTextContent('Browse orders');
      await expect.element(picker.getByRole('checkbox')).not.toBeChecked();
    }
    await picker.getByText('Entry 299',{exact:true}).click();
    await search.fill('');
    await picker.getByRole('button',{name:/Selected/}).click();
    expect(picker.getByRole('checkbox').elements()).toHaveLength(2);
    await expect.element(picker.getByRole('checkbox',{name:/Entry 10/})).toBeChecked();
    await picker.getByRole('button',{name:'Confirm'}).click();
    await expect.element(trigger).toHaveFocus();
    await expect.element(trigger).toHaveTextContent('2');
  }
  expect(directoryReads).toEqual(['skills','mcp','agent-plugins']);
  await editor.getByRole('button',{name:'Save',exact:true}).click();
  const refs = [{id:'entry-10',revision:11},{id:'entry-299',revision:300}];
  await expect.poll(()=>roleBody).toMatchObject({skills:['user:/entry-10','user:/entry-299'],mcp_connections:refs,agent_plugins:refs});
});

it('keeps role submission stationary while the Worker catalog arrives', async () => {
  let finish!: () => void;
  workerCatalogGate = new Promise(resolve => { finish = resolve; });
  await page.viewport(1440, 940); mount();
  await page.getByRole('button', {name:'Add role', exact:true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name:'Name'}).fill('Planner');
  await dialog.getByRole('textbox', {name:'SOUL.md'}).fill('Plan the release.');
  const submit = dialog.getByRole('button', {name:'Add role', exact:true});
  await expect.element(submit).toBeEnabled();
  await expect.element(dialog).toHaveAttribute('data-floating-presence', 'open');
  await Promise.allSettled(dialog.element().getAnimations().map(animation => animation.finished));
  // Check that the actual entry transform has settled before measuring catalog layout.
  expect(new DOMMatrix(getComputedStyle(dialog.element()).transform).isIdentity).toBe(true);
  await expect.element(dialog.getByRole('checkbox', {name:/Codex/})).not.toBeInTheDocument();
  const before = submit.element().getBoundingClientRect();
  finish();
  await expect.element(dialog.getByRole('combobox', {name:'Worker agent'})).toBeEnabled();
  await expect.element(dialog.getByRole('button', {name:'Skills',exact:true})).toBeEnabled();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const after = submit.element().getBoundingClientRect();
  expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.left - before.left)).toBeLessThanOrEqual(1);
  const picker = await openRolePicker('Skills');
  await expect.element(picker.getByRole('checkbox', {name:'Validation'})).toBeEnabled();
  await picker.getByRole('button', {name:'Cancel'}).click();
  await expect.element(picker).not.toBeInTheDocument();
  await submit.click();
  await expect.element(dialog).not.toBeInTheDocument();
});

it('preserves separate role template drafts and retries only the chosen profile with explicit grants', async () => {
  await page.viewport(1280, 820); mount();
  await page.getByRole('button', {name:'Add role', exact:true}).click();
  const dialog = page.getByRole('dialog');
  const templates = dialog.getByRole('group', {name:'Role templates'});
  const submit = dialog.getByRole('button', {name:'Add role', exact:true});
  const name = dialog.getByRole('textbox', {name:'Name'});
  const soul = dialog.getByRole('textbox', {name:'SOUL.md'});
  const greeting = dialog.getByRole('textbox', {name:'Opening message'});
  await expect.element(submit).toBeDisabled();
  const agent = dialog.getByRole('combobox',{name:'Worker agent'});
  await expect.element(agent).toHaveTextContent('Redi Worker');
  await agent.click();
  await page.getByRole('option',{name:'No Worker'}).click();
  await expect.element(agent).toHaveTextContent('No Worker');
  await name.fill('My blank draft');
  await templates.getByRole('radio', {name:'Blank role'}).click();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(name).toHaveValue('System architect');
  expect(dialog.element().querySelector('.pr-avatar-trigger [data-icon]')?.getAttribute('data-icon')).toBe('architect');
  await name.fill('Release architect');
  await expect.element(greeting).toHaveValue('Which design decision should we explore? I’ll arrange a comparison of the options and risks.');
  await greeting.fill('Which release are we planning?');
  await soul.fill('Trace the change and verify rollback.');
  await dialog.getByRole('button', {name:'Choose avatar'}).click();
  const gallery = page.getByRole('dialog', {name:'Choose avatar'});
  await gallery.getByRole('radio', {name:'Front-end engineer', exact:true}).click();
  await gallery.getByRole('button', {name:'Confirm', exact:true}).click();
  await expect.element(gallery).not.toBeInTheDocument();
  await agent.click();
  await page.getByRole('option',{name:/Codex/}).click();
  await dialog.getByRole('combobox',{name:/Codex · Execution model/}).click();
  await page.getByRole('option',{name:'fixture-b'}).click();
  await chooseRoleCapability('MCP connections', 'Documentation');
  await templates.getByRole('radio', {name:'Mobile engineer'}).click();
  await expect.element(name).toHaveValue('Mobile engineer');
  expect((soul.element() as HTMLTextAreaElement).value).toContain('offline');
  await expect.element(dialog.getByRole('button', {name:'MCP connections'})).not.toHaveTextContent('Selected');
  await expect.element(agent).toHaveTextContent('Redi Worker');
  await expect.element(dialog.getByRole('combobox', {name:/Worker [aA]gent/})).toHaveTextContent('Redi Worker');
  await templates.getByRole('radio', {name:'Blank role'}).click();
  await expect.element(name).toHaveValue('My blank draft');
  await expect.element(greeting).toHaveValue('');
  await expect.element(agent).toHaveTextContent('No Worker');
  await expect.element(soul).toHaveValue('');
  await expect.element(submit).toBeDisabled();
  await templates.getByRole('radio', {name:'System architect'}).click();
  await expect.element(name).toHaveValue('Release architect');
  await expect.element(dialog.getByRole('button', {name:'MCP connections'})).toHaveTextContent('Selected 1');
  await expect.element(greeting).toHaveValue('Which release are we planning?');
  await expect.element(soul).toHaveValue('Trace the change and verify rollback.');
  await expect.element(dialog.getByText('Front-end engineer', {exact:true})).toBeVisible();
  await expect.element(agent).toHaveTextContent('Codex');
  await expect.element(dialog.getByRole('combobox',{name:/Execution model/})).toHaveTextContent('fixture-b');
  expect(roleBody).toBeUndefined();
  roleCreateStatus = 503;
  await submit.click();
  await expect.element(dialog.getByRole('alert')).toBeVisible();
  const failedRequest = roleBody;
  roleCreateStatus = 200;
  await submit.click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', {name:'Release architect', exact:true})).toBeVisible();
  expect(roleBody).toEqual(failedRequest);
  expect(roleBody).toEqual({name:'Release architect', greeting:'Which release are we planning?', soul:'Trace the change and verify rollback.', avatar:'portrait-011', revision:4, request_id:expect.any(String), worker_agents:['codex'], models:{worker_agent_id:'codex',worker_model:'fixture-b',chat_model_id:'',revision:0}, mcp_connections:[{id:'docs',revision:3}]});
  expect(page.getByRole('button', {name:'Release architect', exact:true}).element().querySelector('[data-portrait="portrait-011"]')).not.toBeNull();
  expect(createBody).toBeUndefined();
});

it('discards role template drafts on cancel and supports a fresh custom role in dark mode', async () => {
  await page.viewport(1190, 800);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  document.documentElement.classList.add('dark');
  onTestFinished(() => document.documentElement.classList.remove('dark'));
  mount(1190);
  const trigger = page.getByRole('button', {name:'Add role',exact:true});
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio',{name:'Product manager'}).click();
  await chooseRoleCapability('Skills', 'Design review');
  const column = dialog.element().querySelector('.pr-capabilities')!;
  expect(column.scrollWidth).toBeLessThanOrEqual(column.clientWidth + 1);
  expect(dialog.element().querySelector('.pr-avatar-trigger [data-icon="product"]')).not.toBeNull();
  await Promise.allSettled(dialog.element().getAnimations({subtree:true}).filter(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))).map(animation => animation.finished));
  await page.screenshot({element:dialog.element()});
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  expect(roleBody).toBeUndefined();
  await trigger.click();
  await expect.element(dialog.getByRole('radio',{name:'Blank role'})).toBeChecked();
  await expect.element(dialog.getByRole('textbox',{name:'SOUL.md'})).toHaveValue('');
  const picker = await openRolePicker('Skills');
  await expect.element(picker.getByRole('checkbox',{name:/Design review/})).not.toBeChecked();
  await picker.getByRole('button', {name:'Cancel'}).click();
  await expect.poll(() => document.querySelector('.pr-catalog-dialog')).toBeNull();
  const agent = dialog.getByRole('combobox',{name:'Worker agent'});
  await expect.element(agent).toHaveTextContent('Redi Worker');
  await agent.click();
  await page.getByRole('option',{name:'No Worker'}).click();
  await dialog.getByRole('textbox',{name:'Name'}).fill('Writer');
  await dialog.getByRole('textbox',{name:'SOUL.md'}).fill('Maintain release notes.');
  await dialog.getByRole('button',{name:'Add role',exact:true}).click();
  await expect.poll(() => roleBody).toEqual({name:'Writer',soul:'Maintain release notes.',revision:4,request_id:expect.any(String),worker_agents:[],models:{worker_agent_id:'',worker_model:'',chat_model_id:'',revision:0}});
});

it.each([1280, 820, 360, 320])('offers localized role templates without granting tools at %ipx', async width => {
  await page.viewport(width, 820);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  mount(width);
  if (width < 720) await page.getByRole('button', {name:'角色与工作'}).click();
  await page.getByRole('button', {name:'添加角色',exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'添加角色'});
  const role = '运维工程师';
  if (width === 1280) {
    const templates = dialog.getByRole('group', {name:'角色模板'});
    expect(templates.getByRole('radio').elements()).toHaveLength(8);
    const souls = new Set<string>();
    for (const option of templates.getByRole('radio').elements().slice(1)) {
      await page.elementLocator(option).click();
      const draft = (dialog.getByRole('textbox',{name:'SOUL.md'}).element() as HTMLTextAreaElement).value;
      expect(draft).toContain('已授权的任务 Worker Agent');
      souls.add(draft);
    }
    expect(souls.size).toBe(7);
    await templates.getByRole('radio', {name:role}).click();
  } else {
    const picker = dialog.getByRole('combobox', {name:'角色模板'});
    await picker.click();
    await expect.element(page.getByRole('option', {name:role})).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(picker).toHaveFocus();
    await picker.click();
    if (width === 820) await userEvent.keyboard('{Home}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    else await page.getByRole('option', {name:role}).click();
  }
  await expect.element(dialog.getByRole('textbox', {name:'名称'})).toHaveValue(role);
  if (width === 820) {
    const picker = dialog.element().querySelector<HTMLElement>('.pr-template-picker')!;
    // A compact selector must not scroll its label away on keyboard selection.
    const caption = picker.querySelector<HTMLElement>('.pr-template-compact > span')!.getBoundingClientRect();
    const control = picker.querySelector<HTMLElement>('[role=combobox]')!.getBoundingClientRect();
    expect(caption.top).toBeGreaterThanOrEqual(picker.getBoundingClientRect().top);
    expect(control.bottom).toBeLessThanOrEqual(picker.getBoundingClientRect().bottom + 1);
    expect(picker.scrollTop).toBe(0);
  }
  expect(dialog.element().querySelector('.pr-avatar-trigger [data-icon="operations"]')).not.toBeNull();
  const content = (dialog.getByRole('textbox', {name:'SOUL.md'}).element() as HTMLTextAreaElement).value;
  expect(content).toContain('回滚条件');
  await expect.element(dialog.getByRole('combobox', {name:/Worker [aA]gent/})).toHaveTextContent('Redi Worker');
  await Promise.allSettled(dialog.element().getAnimations({subtree:true}).filter(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))).map(animation => animation.finished));
  expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth);
  expect(dialog.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);
  expect(dialog.getByRole('button', {name:'选择头像'}).element().getBoundingClientRect().height).toBeGreaterThanOrEqual(40);
  await page.screenshot({element:dialog.element()});
  await dialog.getByRole('button', {name:'添加角色',exact:true}).click();
  await expect.poll(() => roleBody).toEqual({name:role, avatar:'operations', greeting:'哪个服务需要关注？我来协调排查，跟进验证结果。', soul:content, request_id:expect.any(String), revision:4});
  expect(createBody).toBeUndefined();
});

it('gives only the default manager a moving Redi portrait and respects motion preferences', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (value: {reducedMotion: 'reduce' | 'no-preference'; forcedColors: 'active' | 'none'}) => Promise<void> };
  const normal = {reducedMotion:'no-preference', forcedColors:'none'} as const;
  await media.emulateMediaPreferences(normal);
  const container = document.createElement('div');
  document.body.append(container);
  const [avatar, setAvatar] = createSignal('');
  const [scene, setScene] = createSignal<'idle'|'hello'|'think'|'write'|'done'>('idle');
  const dispose = render(() => <><button type="button"><RoleMark manager avatar={avatar()} scene={scene()} /></button><RoleMark /></>, container);
  onTestFinished(async () => {
    dispose();
    container.remove();
    document.documentElement.removeAttribute('data-floe-hot-interaction');
    await media.emulateMediaPreferences(normal);
  });
  const selector = 'svg[data-redi-variant="manager"]';
  expect(container.querySelectorAll(selector)).toHaveLength(1);
  const portrait = container.querySelector<SVGSVGElement>(selector)!;
  expect(portrait.getAttribute('aria-hidden')).toBe('true');
  const part = (name:string) => portrait.querySelector<SVGGraphicsElement>(`[data-part="${name}"]`)!;
  const head = part('head');
  const left = part('left');
  const right = part('right');
  expect(left).not.toBeNull();
  expect(right).not.toBeNull();
  expect(part('dots').querySelectorAll('rect')).toHaveLength(2);
  const width = portrait.getBoundingClientRect().width;
  expect(width).toBeGreaterThan(0);
  const animations = () => portrait.getAnimations({subtree:true});
  expect(animations().some(animation => animation.effect?.getTiming().iterations === Infinity)).toBe(true);
  expect(part('tie').getAnimations()).toHaveLength(1);
  setScene('hello');
  await expect.poll(() => part('wave').hasAttribute('data-redi-blend')).toBe(false);
  const greeting = part('wave').getAnimations().find(animation => animation instanceof CSSAnimation && animation.animationName === 'redi-hello-wave')!;
  expect(greeting.effect?.getTiming().iterations).toBe(1);
  greeting.pause();
  const timing = greeting.effect!.getTiming();
  greeting.currentTime = Number(timing.delay) + Number(timing.duration) * .2;
  expect(Math.abs(new DOMMatrix(getComputedStyle(part('wave')).transform).b)).toBeGreaterThan(.05);
  const handPosition = () => right.querySelector('path[transform]')!.getAttribute('transform');
  const started = handPosition();
  setScene('think');
  expect(handPosition()).toBe(started);
  await expect.poll(handPosition).not.toBe(started);
  const halfway = handPosition();
  setScene('write');
  expect(handPosition()).toBe(halfway);
  await expect.poll(() => right.getAnimations().some(animation => animation instanceof CSSAnimation && animation.animationName === 'pr-redi-note')).toBe(true);
  expect(right.querySelector('[data-part="wave"]')).toBe(part('wave'));
  setScene('done');
  await expect.poll(() => part('smile').getAttribute('opacity')).toBe('1');
  expect(part('head')).toBe(head);
  expect(part('left')).toBe(left);
  expect(part('right')).toBe(right);
  expect(portrait.getBoundingClientRect().width).toBe(width);
  setScene('idle');
  await page.elementLocator(container.querySelector('button')!).hover();
  await expect.poll(() => portrait.dataset.rediScene).toBe('hello');
  document.documentElement.setAttribute('data-floe-hot-interaction','resize');
  await expect.poll(() => animations().some(animation => animation.playState === 'paused')).toBe(true);
  const frozen = handPosition();
  setScene('think');
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(handPosition()).toBe(frozen);
  document.documentElement.removeAttribute('data-floe-hot-interaction');
  await expect.poll(() => portrait.querySelector<SVGGElement>('[data-redi-motion]')?.dataset.rediMotion).toBe('think');
  for (const preference of [{...normal,reducedMotion:'reduce'}, {...normal,forcedColors:'active'}] as const) {
    await media.emulateMediaPreferences(preference);
    await expect.poll(() => portrait.hasAttribute('data-redi-still')).toBe(true);
    expect(animations()).toHaveLength(0);
    expect(portrait.getBoundingClientRect().width).toBe(width);
    expect(getComputedStyle(portrait).fill).not.toBe(getComputedStyle(head.querySelector('rect[fill]')!).fill);
    setScene('done');
    expect(part('smile').getAttribute('opacity')).toBe('1');
    setScene('idle');
    expect(part('smile').getAttribute('opacity')).toBe('0');
    expect(animations()).toHaveLength(0);
  }
  for (const selected of ['clay-default','pixel-default','architect','pixel-animal-03']) {
    setAvatar(selected);
    expect(container.querySelector(selector)).toBeNull();
    expect(getComputedStyle(container.querySelector('.pr-role-mark')!).backgroundImage).not.toBe('none');
  }
  setAvatar('');
  expect(container.querySelectorAll(selector)).toHaveLength(1);
  expect(getComputedStyle(container.querySelector('.pr-role-mark')!).backgroundImage).toBe('none');
});

it('ships distinct, transparent high-resolution cartoon and pixel portraits with stable identities', async () => {
  const ids = ['', ...specialistIcons, ...Object.values(avatarIDs).flat()];
  const container = document.createElement('div');
  document.body.append(container);
  const unmount = render(() => <>{(['clay','pixel'] as const).map(style => <>
    <RoleMark manager avatar={style === 'pixel' ? 'pixel-default' : 'clay-default'} />
    {ids.map(id => <RoleMark avatar={styledAvatar(id,style)} />)}
  </>)}</>, container);
  onTestFinished(() => {unmount(); container.remove();});
  const marks = Array.from(container.querySelectorAll<HTMLElement>('.pr-role-mark'));
  const sheets = new Map<string, HTMLImageElement>();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const context = canvas.getContext('2d',{willReadFrequently:true})!;
  const samples = new Set<string>();
  for (const mark of marks) {
    const style = getComputedStyle(mark);
    const source = style.backgroundImage.slice(5,-2);
    if (!sheets.has(source)) {
      const image = new Image();
      image.src = source;
      await image.decode();
      sheets.set(source,image);
    }
    const image = sheets.get(source)!;
    const side = image.naturalWidth * 100 / parseFloat(style.backgroundSize);
    expect(side).toBeGreaterThanOrEqual(256);
    const left = Math.round(parseFloat(style.backgroundPositionX) * (image.naturalWidth - side) / 100);
    const top = Math.round(parseFloat(style.backgroundPositionY) * (image.naturalHeight - side) / 100);
    context.clearRect(0,0,48,48);
    context.drawImage(image,left,top,side,side,0,0,48,48);
    const pixels = context.getImageData(0,0,48,48).data;
    const alpha = pixels.filter((_,index) => index % 4 === 3);
    expect(alpha.filter(value => value > 200).length, mark.dataset.icon).toBeGreaterThan(600);
    expect([alpha[0],alpha[47],alpha.at(-48),alpha.at(-1)]).toEqual([0,0,0,0]);
    samples.add(pixels.filter((_,index) => index % 37 === 0).join(','));
  }
  expect(samples.size).toBe(298);
  expect(['iris','bloom','aster','poppy','daisy','cosmos','lotus'].map(value => roleAvatar(value).id)).toEqual(specialistIcons);
  for (const invalid of ['portrait-101','pixel-animal-00','object-21','pixel-pixel-default','pixel-iris']) {
    expect(roleAvatar(invalid)).toEqual({id:'',style:'clay'});
  }
});

it.each([1280, 360, 320])('previews all 100 portraits, shuffles and restores the role icon at %ipx', async width => {
  await page.viewport(width, width === 320 ? 568 : 820);
  if (width === 360) {
    document.documentElement.classList.add('dark');
    onTestFinished(() => document.documentElement.classList.remove('dark'));
  }
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  workspace.roles.push(manager);
  mount(width);
  if (width < 720) await page.getByRole('button',{name:'角色与工作'}).click();
  await page.getByRole('button',{name:'编辑角色'}).first().click();
  const editor = page.getByRole('dialog',{name:'编辑角色'});
  const trigger = editor.getByRole('button',{name:'选择头像'});
  await trigger.click();
  const gallery = page.getByRole('dialog',{name:'选择头像'});
  await expect.element(gallery.getByRole('radio',{name:'默认'})).toBeChecked();
  await expect.element(gallery.getByRole('radio',{name:'像素'})).toHaveAttribute('aria-checked','true');
  const preview = gallery.element().querySelector<SVGSVGElement>('.pr-gallery-preview [data-redi-variant="manager"]')!;
  expect(preview.dataset.rediScene).toBe('hello');
  const marks = Array.from(gallery.element().querySelectorAll<HTMLElement>('.pr-gallery-grid [data-portrait]'));
  expect(new Set(marks.map(mark => mark.dataset.portrait)).size).toBe(100);
  expect(new Set(marks.map(mark => mark.parentElement?.title)).size).toBe(100);
  const icons = Array.from(gallery.element().querySelectorAll<HTMLElement>('.pr-gallery-grid [data-icon]'));
  expect(new Set(icons.map(icon => icon.dataset.icon)).size).toBe(109);
  expect(icons.every(icon => icon.clientWidth >= 50 && icon.clientHeight === icon.clientWidth)).toBe(true);
  expect(icons.every(icon => getComputedStyle(icon).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(icon).borderWidth === '0px')).toBe(true);
  await Promise.allSettled(gallery.element().getAnimations({subtree:true}).filter(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))).map(animation => animation.finished));
  expect(gallery.element().scrollWidth).toBeLessThanOrEqual(gallery.element().clientWidth);
  expect(marks.every(mark => mark.parentElement!.getBoundingClientRect().width >= 38)).toBe(true);
  await page.screenshot({element:gallery.element()});
  const search = gallery.getByRole('textbox',{name:'搜索岗位或方向'});
  await search.fill('数字排版师');
  await expect.element(gallery.getByText('没有匹配的岗位')).toBeVisible();
  await search.fill('运维');
  await expect.element(gallery.getByRole('radio',{name:'发布工程师'})).toBeVisible();
  await expect.element(gallery.getByRole('radio',{name:'前端开发'})).not.toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  await expect.element(search).toHaveValue('');
  await gallery.getByRole('radio',{name:'产品规划师'}).click();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(gallery.getByRole('radio',{name:width === 1280 ? '敏捷教练' : '项目协调员'})).toBeChecked();
  if (width === 1280) {
    await gallery.getByRole('radio',{name:'数据分析师'}).click();
    await page.screenshot({element:gallery.element()});
  }
  await userEvent.keyboard('{End}');
  await expect.element(gallery.getByRole('radio',{name:'行政管理'})).toBeChecked();
  if (width === 1280) await page.screenshot({element:gallery.element()});
  await gallery.getByRole('button',{name:'随机换一个'}).click();
  await expect.element(gallery.getByRole('radio',{name:'行政管理'})).not.toBeChecked();
  await userEvent.keyboard('{Escape}');
  await expect.element(gallery).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  expect(trigger.element().querySelector('[data-redi-variant="manager"]')).not.toBeNull();
  const shuffle = editor.getByRole('button',{name:'随机换一个'});
  await shuffle.click();
  const first = trigger.element().querySelector<HTMLElement>('[data-portrait]')!.dataset.portrait;
  await shuffle.click();
  expect(trigger.element().querySelector<HTMLElement>('[data-portrait]')!.dataset.portrait).not.toBe(first);
  await trigger.click();
  await gallery.getByRole('radio',{name:'默认'}).click();
  await gallery.getByRole('button',{name:'确认',exact:true}).click();
  await expect.element(gallery).not.toBeInTheDocument();
  expect(trigger.element().querySelector('[data-redi-variant="manager"]')).not.toBeNull();
  expect(roleBody).toBeUndefined();
});

it.each([1280,320])('switches cartoon collections and saves a pixel companion at %ipx', async width => {
  await page.viewport(width, width === 320 ? 568 : 900);
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  workspace.roles.push(manager);
  mount(width);
  if (width < 720) await page.getByRole('button',{name:'角色与工作'}).click();
  await page.getByRole('button',{name:'编辑角色'}).first().click();
  const dialog = page.getByRole('dialog',{name:'编辑角色'});
  const trigger = dialog.getByRole('button',{name:'选择头像'});
  await trigger.click();
  const gallery = page.getByRole('dialog',{name:'选择头像'});
  const option = (name:string) => gallery.getByRole('radio',{name,exact:true});
  async function capture() {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const animations = gallery.element().getAnimations({subtree:true});
    await Promise.allSettled(animations.filter(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))).map(animation => animation.finished));
    const grid = gallery.element().querySelector<HTMLElement>('.pr-gallery-scroll')!;
    if (width === 1280) expect(grid.scrollHeight).toBeLessThanOrEqual(grid.clientHeight + 1);
    await page.screenshot({element:gallery.element()});
  }
  await option('高清 3D').click();
  await option('小动物').click();
  expect(gallery.element().querySelectorAll('.pr-gallery-grid label')).toHaveLength(20);
  await option('耳机小熊猫').click();
  const preview = () => gallery.element().querySelector<HTMLElement>('.pr-gallery-preview .pr-role-mark')!.dataset;
  expect(preview().portrait).toBe('animal-03');
  await capture();
  await option('像素').click();
  await expect.element(option('耳机小熊猫')).toBeChecked();
  expect(preview().portrait).toBe('pixel-animal-03');
  await gallery.getByRole('button',{name:'随机换一个'}).click();
  expect(preview().portrait).toMatch(/^pixel-animal-/);
  expect(preview().portrait).not.toBe('pixel-animal-03');
  (option('小动物').element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(option('拟人小物')).toHaveAttribute('aria-checked','true');
  expect(gallery.element().querySelectorAll('.pr-gallery-grid label')).toHaveLength(20);
  await option('黄油吐司').click();
  expect(preview().portrait).toBe('pixel-object-01');
  expect(gallery.element().scrollWidth).toBeLessThanOrEqual(gallery.element().clientWidth);
  await capture();
  await option('高清 3D').click();
  expect(preview().portrait).toBe('object-01');
  await capture();
  await gallery.getByRole('textbox',{name:'搜索伙伴'}).fill('蘑菇');
  await option('害羞蘑菇').click();
  await option('像素').click();
  await gallery.getByRole('button',{name:'确认',exact:true}).click();
  await expect.element(gallery).not.toBeInTheDocument();
  expect(roleBody).toBeUndefined();
  await trigger.click();
  await expect.element(option('害羞蘑菇')).toBeChecked();
  await expect.element(option('像素')).toHaveAttribute('aria-checked','true');
  await option('高清 3D').click();
  await userEvent.keyboard('{Escape}');
  await expect.element(gallery).not.toBeInTheDocument();
  expect(trigger.element().querySelector('[data-portrait="pixel-object-20"]')).not.toBeNull();
  await dialog.getByRole('button',{name:'保存',exact:true}).click();
  await expect.poll(() => roleBody).toMatchObject({avatar:'pixel-object-20'});
  const identity = width < 720 ? '.pr-title-line' : '.pr-role-button[aria-current]';
  await expect.poll(() => host.querySelector(identity + ' [data-portrait="pixel-object-20"]')).not.toBeNull();
});

it('reads legacy template identities and reflects a saved portrait in the navigator and conversation', async () => {
  await page.viewport(1280,820);
  const legacy = {...roleArchitect, avatar:'iris'};
  workspace.roles = [legacy];
  mount();
  await expect.element(page.getByRole('button',{name:'Architect',exact:true})).toBeVisible();
  expect(host.querySelector('.pr-role-button [data-icon="architect"]')).not.toBeNull();
  const edit = page.getByRole('button',{name:'Edit role'}).first();
  await edit.click();
  const dialog = page.getByRole('dialog',{name:'Edit role'});
  await dialog.getByRole('button',{name:'Shuffle'}).click();
  const selected = dialog.element().querySelector<HTMLElement>('.pr-avatar-trigger [data-portrait]')!.dataset.portrait;
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(roleBody).toEqual({name:legacy.name,soul:legacy.soul,avatar:selected,revision:4,request_id:expect.any(String)});
  await expect.poll(() => host.querySelector(`.pr-role-button [data-portrait="${selected}"]`)).not.toBeNull();
  host.style.width = '720px';
  await expect.poll(() => host.querySelector(`.pr-title-line [data-portrait="${selected}"]`)).not.toBeNull();
  host.style.width = '1280px';
  await page.getByRole('radio',{name:'Features'}).click();
  const portrait = host.querySelector<HTMLElement>(`.pr-overview-work [data-portrait="${selected}"]`)!;
  expect(getComputedStyle(portrait).width).toBe('30px');
  expect(getComputedStyle(portrait).height).toBe('30px');
  await page.getByRole('radio',{name:'Roles'}).click();
  await edit.click();
  expect(dialog.element().querySelector(`[data-portrait="${selected}"]`)).not.toBeNull();
});

it('restores the Redeven pixel manager after saving a human portrait without relying on the role name', async () => {
  const renamed = {...manager, name:'Coordinator', avatar:'pixel-default'};
  workspace.roles = [renamed];
  await page.viewport(1200,820);
  mount(1200);
  const edit = page.getByRole('button',{name:'Edit role'}).first();
  const editor = page.getByRole('dialog',{name:'Edit role'});
  const gallery = page.getByRole('dialog',{name:'Choose avatar'});
  await expect.element(page.getByRole('button',{name:'Coordinator Project manager',exact:true})).toBeVisible();
  const open = async () => {
    await edit.click();
    await editor.getByRole('button',{name:'Choose avatar'}).click();
    await expect.element(gallery.getByRole('radio',{name:'Manager Redi',exact:true})).toBeChecked();
  };
  const save = async (value: string) => {
    await gallery.getByRole('button',{name:'Confirm',exact:true}).click();
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await expect.element(editor).not.toBeInTheDocument();
    expect(roleBody).toMatchObject({name:'Coordinator', avatar:value});
  };
  await open();
  await expect.element(gallery.getByRole('radio',{name:'Pixel',exact:true})).toHaveAttribute('aria-checked','true');
  await gallery.getByRole('radio',{name:'3D',exact:true}).click();
  await save('clay-default');
  await open();
  await expect.element(gallery.getByRole('radio',{name:'3D',exact:true})).toHaveAttribute('aria-checked','true');
  await gallery.getByRole('radio',{name:'Default',exact:true}).click();
  await save('');
  await expect.poll(() => host.querySelector('.pr-role-button [data-redi-variant="manager"]')).not.toBeNull();
  host.style.width = '720px';
  await expect.poll(() => host.querySelector('.pr-title-line [data-redi-variant="manager"]')).not.toBeNull();
});

it('edits the protected manager identity without granting or clearing worker capabilities', async () => {
  workspace.roles.push(manager);
  await page.viewport(1200,820); mount(1200);
  await page.getByRole('button',{name:'Edit role'}).first().click();
  const dialog=page.getByRole('dialog');
  await expect.element(dialog.getByRole('group',{name:'Role templates'})).not.toBeInTheDocument();
  await expect.element(dialog.getByRole('checkbox',{name:'Disable role'})).not.toBeInTheDocument();
  expect(dialog.element().querySelector('.pr-avatar-trigger [data-redi-variant="manager"]')).not.toBeNull();
  await dialog.getByRole('button',{name:'Choose avatar'}).click();
  const gallery=page.getByRole('dialog',{name:'Choose avatar'});
  await gallery.getByRole('radio',{name:'Manager Redi'}).click();
  expect(gallery.element().querySelector('.pr-gallery-preview [data-icon="manager"][data-style="pixel"]')).not.toBeNull();
  await gallery.getByRole('radio',{name:'3D',exact:true}).click();
  expect(gallery.element().querySelector('.pr-gallery-preview [data-icon="manager"][data-style="clay"]')).not.toBeNull();
  const avatar=gallery.getByRole('radio',{name:'Front-end engineer'});
  await avatar.click(); await expect.element(avatar).toBeChecked();
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(gallery.getByRole('radio',{name:'Back-end engineer',exact:true})).toBeChecked();
  await gallery.getByRole('button',{name:'Confirm',exact:true}).click();
  await expect.element(gallery).not.toBeInTheDocument();
  await dialog.getByRole('textbox').first().fill('Release lead');
  await dialog.getByRole('textbox').last().fill('Review release evidence.');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(() => roleBody).toMatchObject({avatar:'portrait-012',name:'Release lead',soul:'Review release evidence.',revision:4});
  expect(roleBody).not.toHaveProperty('disabled'); expect(roleBody).not.toHaveProperty('worker_agents');
});

it('keeps disabled specialists readable and allows reactivation without enabling a new chat', async () => {
  const paused={...roleArchitect,disabled:true}; workspace.roles=[paused,manager];
  await page.viewport(1200,820); seedSelection(); mount(1200);
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await expect.element(page.getByRole('button',{name:'Prepare project thread'})).toBeDisabled();
  await expect.element(page.getByRole('button',{name:'New conversation: Architect',exact:true})).not.toBeInTheDocument();
  await page.getByRole('button',{name:'Edit role'}).last().click();
  const control=page.getByRole('checkbox',{name:'Disable role'});
  await expect.element(control).toBeChecked(); await page.getByText('Disable role',{exact:true}).click();
  await expect.element(control).not.toBeChecked();
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(() => roleBody).toMatchObject({disabled:false});
});

it.each(['completed', 'cancelled'])('reconciles a %s specialist turn with its report without disturbing the active composer', async outcome => {
  workspace.roles=[manager]; workItems=[]; threads=[];
  await page.viewport(1200,820); mount(1200);
  const draft=page.getByRole('textbox',{name:'Project draft'}); await draft.fill('Keep planning'); const node=draft.element();
  workspace={...workspace,project:{...project,revision:5},roles:[manager,roleDeveloper]}; threads=[initialThreads[2]];
  const report = outcome === 'completed' ? { assignment_summary:'Original report' } : { role_report:'Follow-up after interruption' };
  const assigned={...mobileItem,status:'open',assignment_status:outcome,...report};
  workItems=[assigned];
  await expect.poll(() => host.querySelectorAll('.pr-role-button').length,{timeout:8000}).toBe(2);
  expect(draft.element()).toBe(node); await expect.element(draft).toHaveValue('Keep planning');
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-c');
  await openWorker(mobileItem.goal);
  await expect.element(page.getByRole('tabpanel').getByText('Awaiting review',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Acceptance criteria'}).click();
  await expect.element(page.getByText(outcome === 'completed' ? 'Original report' : 'Follow-up after interruption')).toBeVisible();
},10000);

it('opens only the authoring role’s automation, returning to its conversation and draft', async () => {
  await page.viewport(1280,900);
  workflows = [
    {id:'design',role_id:roleArchitect.id,title:'Release gate',published:true},
    {id:'ci',role_id:roleDeveloper.id,title:'Release gate',published:false},
    {id:'daily',role_id:roleDeveloper.id,title:'Daily briefing',published:false},
  ];
  seedSelection(); mount();
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Keep this unsent');
  for (const row of [workflows[1],workflows[2],workflows[0]]) {
    await page.getByRole('textbox',{name:'Find roles, work or workers'}).fill(row.title);
    const entry = page.getByRole('button',{name:new RegExp(`${row.title}.*${row.published ? 'Published' : 'Draft'}`, 'i')});
    await expect.element(entry).toBeVisible();
    expect(entry.element().closest('.pr-role')?.textContent).toContain(row.role_id === roleDeveloper.id ? 'Developer' : 'Architect');
    await entry.click();
    await expect.element(page.getByRole('button',{name:`Review ${row.id}`,exact:true})).toBeVisible();
    expect(host.querySelectorAll('.automation-node')).toHaveLength(3);
    await expect.poll(() => openedWorkflows.at(-1)).toBe(row.id);
    await page.getByRole('radio',{name:'Roles'}).click();
    await expect.element(draft).toHaveValue('Keep this unsent');
  }
  expect(openedWorkflows).toEqual(['ci','daily','design']);
});

it('reports a vanished role automation without substituting a different workflow', async () => {
  workflows = [{id:'removed', role_id:roleDeveloper.id,title:'Old review',published:false}];
  seedSelection(); mount();
  await openShortcut('Automations');
  await expect.element(page.getByRole('button',{name:/Blank workflow/})).toBeEnabled();
  const rail = page.getByRole('complementary',{name:'Projects'});
  const entry = rail.getByRole('button',{name:/Old review/});
  await expect.element(entry).toBeVisible();
  workflows = [{id:'other',role_id:roleArchitect.id,title:'Other review',published:false}];
  await entry.click();
  await expect.element(page.getByRole('alert')).toBeVisible();
  expect(host.querySelector('.automation-node')).toBeNull();
  expect(openedWorkflows).toEqual([]);
  await page.getByRole('radio',{name:'Roles'}).click();
  await expect.element(rail.getByRole('button',{name:/Other review/})).toBeVisible();
  await expect.element(entry).not.toBeInTheDocument();
});

async function openShortcut(name: string) {
  const shortcut = page.getByRole('complementary',{name:'Projects'}).getByRole('button',{name,exact:true});
  await shortcut.click();
  expect(document.querySelector('[role=menu]:not([aria-hidden=true])')).toBeNull();
  await expect.element(shortcut).toHaveAttribute('aria-pressed','true');
  const title = name === 'Repositories and directories' ? 'Repository' : name;
  await expect.element(page.getByRole('tabpanel',{name:new RegExp('^' + title)})).toBeVisible();
}

it('opens the registered repository in Files and does not leave dead directory rows', async () => {
  openFileBrowserAtPath.mockRejectedValueOnce(new Error('offline'));
  seedSelection(); mount();
  await openShortcut('Repositories and directories');
  await page.getByRole('button',{name:'Open',exact:true}).click();
  expect(openFileBrowserAtPath.mock.calls[0]?.[0]).toBe('/workspace/main');
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await expect.element(page.getByRole('button',{name:'Open',exact:true})).toBeEnabled();
  expect(openFileBrowserAtPath).toHaveBeenCalledTimes(2);
});

it('starts in the authorized filesystem root and returns the selected directory to the project dialog', async () => {
  await page.viewport(1100, 800);
  mount(1100);
  await openShortcut('Repositories and directories');
  await page.getByRole('button', {name:'Add directory'}).click();
  const editor = page.getByRole('dialog', {name:'Add directory'});
  await editor.getByRole('button', {name:'Choose directory'}).click();
  const picker = page.getByRole('dialog', {name:'Choose directory'});
  await expect.element(picker.getByRole('textbox')).toHaveValue('/workspace');
  await picker.getByRole('textbox').fill('/workspace/studio');
  await picker.getByRole('button', {name:'Go',exact:true}).click();
  await picker.getByRole('button', {name:'Confirm'}).click();
  await expect.element(editor.getByRole('textbox', {name:'Name',exact:true})).toHaveValue('studio');
  await expect.element(editor.getByRole('textbox', {name:'Directory path'})).toHaveValue('/workspace/studio');
  await editor.getByRole('button', {name:'Add directory'}).click();
  await expect.element(page.getByText('/workspace/studio')).toBeVisible();
});

it('restores the selected role and work, then creates a project-bound conversation from that role', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect, roleDeveloper], repositories: [{ id: 'repo-main', name: 'Main', path: '/workspace/main' }], materials: [], apps: [] };
  threads = initialThreads;
  roleHomes = {[roleDeveloper.id]:'thread-c'};
  seedSelection();
  mount();

  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  expect(host.querySelector('[data-project-scope]')?.getAttribute('data-project-scope')).toBe(`project:${projectID}:role:${roleArchitect.id}:thread:draft`);
  expect(host.textContent).not.toContain('Data model');
  expect(host.textContent).toContain('Mobile shell');
  await expect.element(page.getByRole('button', { name: 'Claude Code · Mobile shell' })).toBeVisible();

  await expect.element(page.getByRole('combobox', { name: 'Repository', exact: true })).not.toBeInTheDocument();
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  await page.getByRole('button', { name: 'Architect', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'New conversation: Architect', exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', { name: 'Arrange development work' })).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Prepare project thread' }).click();
  expect(createBody).toMatchObject({ role_id: roleArchitect.id, role_version: roleArchitect.version });
  expect(createBody).not.toHaveProperty('repository_id');
  expect(host.querySelector('[data-project-route]')?.getAttribute('data-project-route')).toBe('new-thread');

  threads = [...initialThreads, { thread_id: 'new-thread', project_role_id: roleArchitect.id, project_role_name: roleArchitect.name, title: 'New work', run_status: 'running', run_updated_at_unix_ms: 40 }];
  await page.getByRole('button', { name: 'Accept project turn' }).click();
  await expect.element(page.getByRole('heading', { name: 'Architect' })).toBeVisible();
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('new-thread');
});

it('opens the latest work conversation and saves exact role selections without a launch control', async () => {
  workerRows = [{ ...runningWorker, thread_id: 'earlier-worker-thread' }];
  await page.viewport(1280, 900); seedSelection(); mount();
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible();
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-c');
  await page.getByRole('button', { name: 'Stop: Mobile shell' }).click();
  expect(stoppedWorker).toBe('worker-1');
  await expect.element(page.getByRole('button', { name: 'Stop: Mobile shell' })).toBeDisabled();
  await page.getByRole('button', { name: 'Edit role' }).first().click();
  await chooseRoleCapability('Skills', 'Design review');
  await chooseRoleCapability('MCP connections', 'Documentation');
  await chooseRoleCapability('Redi plugins', 'Mobile tools');
  await page.getByRole('combobox',{name:'Worker agent'}).click();
  await expect.element(page.getByRole('option', {name:/^Pi/})).toHaveAttribute('aria-disabled','true');
  await expect.element(page.getByRole('option', {name:/Antigravity/})).toHaveAttribute('aria-disabled','true');
  await page.getByRole('option',{name:/OpenCode/}).click();
  await expect.element(page.getByRole('dialog')).toHaveTextContent('outside the working directory');
  await page.getByRole('dialog').getByRole('combobox',{name:/Execution model/}).click();
  await page.getByRole('option',{name:'fixture-b'}).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => roleBody).toMatchObject({ skills: ['user:/review'], mcp_connections: [{ id: 'docs', revision: 3 }], agent_plugins: [{ id: 'mobile', revision: 4 }], worker_agents: ['opencode'], models:{worker_agent_id:'opencode',worker_model:'fixture-b'} });
});

it.each([1200, 360])('keeps the role definition and permission choices usable at %ipx', async width => {
  await page.viewport(width, 800);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  seedSelection(); mount(width);
  if (width < 720) await page.getByRole('button', { name: 'Roles and work' }).click();
  const trigger = page.getByRole('button', { name: 'Edit role' }).first();
  await trigger.click();
  const dialog = page.getByRole('dialog', {name:'Edit role'});
  const soul = dialog.getByRole('textbox', { name: 'SOUL.md' });
  await expect.element(soul).toHaveValue(roleArchitect.soul);
  const workers = dialog.getByRole('combobox', {name:'Worker agent'});
  await expect.element(workers).toBeVisible();
  (workers.element() as HTMLButtonElement).focus();
  await userEvent.keyboard('{Enter}{Home}{ArrowDown}{Enter}');
  await expect.element(workers).toHaveTextContent('Codex');
  await Promise.allSettled(dialog.element().getAnimations({subtree:true}).filter(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))).map(animation => animation.finished));
  const fields = soul.element().getBoundingClientRect();
  const choices = workers.element().getBoundingClientRect();
  if (width > 720) {
    expect(choices.left).toBeGreaterThan(fields.right);
    expect(fields.height).toBeGreaterThan(300);
  }
  else expect(choices.top).toBeGreaterThan(fields.bottom);
  expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth);
  expect(dialog.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);
  expect(dialog.getByRole('button', {name:'Save'}).element().getBoundingClientRect().bottom).toBeLessThanOrEqual(800);
  await page.screenshot({element:document.body});
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  expect(roleBody).toBeUndefined();
});

it('keeps long running Codex work and its stop action visible on a narrow rail', async () => {
  await page.viewport(360, 800);
  await (commands as unknown as {installTerminalAgentIconRoutes: () => Promise<void>}).installTerminalAgentIconRoutes();
  const task = 'Verify the navigation controls and compare the results on both platforms';
  workerRows = [{ ...runningWorker, worker_agent_id: 'codex', task, started_at_ms: Date.now() - 17 * 60_000, progress: {phase:'worker', since_ms:Date.now() - 60_000} }];
  workItems = [{...mobileItem,goal:task}];
  seedSelection(); mount(360);
  await page.getByRole('button', { name: 'Roles and work' }).click();
  await page.getByRole('button', { name: 'Only show work with running workers' }).click();
  const worker = page.getByRole('button', { name: 'Codex · ' + task });
  await expect.element(worker).toHaveAccessibleDescription('Worker running · Elapsed: 17m');
  const glyph = worker.element().querySelector('.terminal-agent-mask')!;
  expect(getComputedStyle(glyph).maskRepeat).toBe('no-repeat');
  expect(getComputedStyle(glyph).backgroundImage).not.toBe('none');
  expect(worker.element().textContent).not.toContain('Codex');
  const title = page.getByRole('button',{name:'Developer',exact:true});
  await expect.element(title).toBeVisible();
  expect(title.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(worker.element().getBoundingClientRect().top);
  expect(worker.element().getAttribute('title')).toContain('Worker running');
  const stop = page.getByRole('button', { name: 'Stop: ' + task });
  await expect.element(stop).toBeVisible();
  expect(worker.element().scrollWidth).toBeLessThanOrEqual(worker.element().clientWidth);
  expect(stop.element().getBoundingClientRect().right).toBeLessThanOrEqual(360);
  expect(worker.element().querySelector('time')?.textContent).toBe('17m');
  for (const target of [worker.element(), stop.element()]) {
    await expect.poll(() => {
      const rect = target.getBoundingClientRect();
      return target.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }).toBe(true);
  }
  await page.screenshot({element: document.body});
});

it.each([1200, 360])('inspects child work and its parent beside the same conversation at %ipx', async width => {
  workspace.roles.push(manager);
  workerRows = [];
  const root = { ...mobileItem, role_id:manager.id, work_item_id:'release', latest_thread_id:'manager-thread', repository_id:'', goal:'Release review', status:'open', child_count:2, verified_children:1 };
  const child = { ...mobileItem, parent_work_item_id:root.work_item_id, status:'review', last_run_id:'run-mobile', assignment_summary:'Ready for the test pass' };
  const reviewed = { ...initialItems[1], parent_work_item_id:root.work_item_id, status:'verified' };
  workItems=[root, child, reviewed, initialItems[2]];
  threads = [...initialThreads, { thread_id:root.latest_thread_id, project_role_id:manager.id, project_role_name:manager.name, title:root.goal, run_status:'idle', run_updated_at_unix_ms:50 }];
  roleHomes = {...roleHomes,[manager.id]:root.latest_thread_id};
  await page.viewport(width,820); mount(width);
  if (width === 360) await page.getByRole('button',{name:'Roles and work'}).click();
  await page.getByRole('button',{name:'Manager Redi',exact:true}).click();
  if (width === 360) await expect.element(page.getByRole('main')).toHaveFocus();
  await openWorker(root.goal);
  await expect.element(page.getByRole('tabpanel').getByText('Verified 1/2')).toBeVisible();
  const group = page.getByRole('button',{name:'Subtasks · 2'});
  (group.element() as HTMLButtonElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(group).toHaveAttribute('aria-expanded','true');
  const row = page.getByRole('button',{name:/Developer · Mobile shell.*Awaiting receipt/});
  await expect.element(row).toBeVisible();
  expect(host.querySelectorAll('.pr-children button')).toHaveLength(2);
  expect(row.element().scrollWidth).toBeLessThanOrEqual(row.element().clientWidth);
  await page.screenshot({element:document.body});
  await row.click();
  await expect.element(page.getByRole('heading',{name:child.goal})).toBeVisible();
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('manager-thread');
  await page.getByRole('button',{name:'Acceptance criteria'}).click();
  await expect.element(page.getByText('Ready for the test pass')).toBeVisible();
  await page.getByRole('button',{name:'Parent task · Release review'}).click();
  await expect.element(group).toHaveAttribute('aria-expanded','false');
  expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('manager-thread');
});

it('shows only the Worker under its role while filtering, folding and reopening', async () => {
  await page.viewport(1280,900); seedSelection(); mount();
  const filter = page.getByRole('textbox',{name:'Find roles, work or workers'});
  await filter.fill('Developer');
  const fold = page.getByRole('button',{name:'Developer · Work'});
  const worker = page.getByRole('button',{name:'Claude Code · Mobile shell'});
  await expect.element(worker).toBeVisible();
  await fold.click();
  await expect.element(worker).not.toBeInTheDocument();
  await filter.fill('');
  await expect.element(worker).toBeVisible();
  expect(host.querySelectorAll('.pr-worker-tree .pr-inspect')).toHaveLength(1);
  expect(host.querySelector('.pr-new-thread,.pr-thread')).toBeNull();
  expect(createBody).toBeUndefined();
});

it.each([1280,360])('inspects paged live and interrupted attempts without sending or losing a draft at %ipx', async width => {
  runRequests = [];
  observingRun = undefined;
  workerRows = [{...runningWorker,worker_agent_id:'pi'}];
  workItems = [{...mobileItem}];
  Object.assign(workItems[0],{last_run_id:'worker-1'});
  await page.viewport(width,860); seedSelection(); mount(width);
  if (width < 500) await page.getByRole('button',{name:'Roles and work'}).click();
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await expect.poll(() => host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-c');
  await expect.poll(() => draft.element().closest('[inert]')).toBeNull();
  await draft.fill('Still typing');
  await expect.element(draft).toHaveValue('Still typing');
  await expect.element(page.getByRole('tabpanel')).not.toBeInTheDocument();
  await openWorker(mobileItem.goal);
  const panel = page.getByRole('tabpanel');
  await panel.getByText('Run details').click();
  await expect.element(panel.getByText('PID 2178')).toBeVisible();
  await expect.element(panel.getByText('Worker running')).toBeVisible();
  await expect.element(panel.getByText('first part · second part')).toBeVisible();
  expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth+1);
  await expect.poll(() => observingRun?.aborted).toBe(false);
  expect(runRequests.filter(request => request)).toEqual(['/worker-1/0','/worker-1/1']);
  await page.screenshot({element:host});
  await expect.element(panel.getByRole('button',{name:'Stop',exact:true})).toBeVisible();
  const history = panel.getByRole('combobox',{name:'Run history'});
  await history.click();
  await page.getByRole('option',{name:/Run 1.*Failed/}).click();
  await expect.element(history).toHaveTextContent('Run 1');
  await expect.element(history).toHaveFocus();
  await expect.element(panel.getByRole('button',{name:'Stop',exact:true})).not.toBeInTheDocument();
  await expect.element(panel.getByText('previous error')).toBeVisible();
  await expect.element(panel.getByText('Partial output')).toBeVisible();
  await expect.element(panel.getByText('Acknowledged')).toBeVisible();
  expect(panel.element().textContent).not.toContain('PID 2178');
  expect(panel.element().textContent).not.toContain('first part');
  expect(runRequests).toContain('/worker-1/1');
  await page.getByRole('button',{name:'Close Execution'}).click();
  await expect.poll(() => observingRun?.aborted).toBe(true);
  await expect.element(draft).toHaveValue('Still typing');
  expect(createBody).toBeUndefined();
  expect(stoppedWorker).toBe('');
});

it('groups running workers under their source work after the Redi turn ends', async () => {
  threads = initialThreads.map(thread => ({ ...thread, run_status: 'idle' }));
  workerRows = [runningWorker, { ...runningWorker, work_id: 'accepted-1', task: 'Not launched yet', status: 'accepted' }];
  await page.viewport(1280, 900); seedSelection(); mount();
  const group = page.getByRole('complementary',{name:'Projects'});
  await expect.element(group.getByRole('button', { name: 'Claude Code · Mobile shell' })).toBeVisible();
  await expect.element(page.getByLabelText('Task Worker Agents: 1', { exact: true })).toBeVisible();
  expect(host.querySelector('aside')?.textContent).not.toContain('Not launched yet');
  const worker = group.getByRole('button', { name: 'Claude Code · Mobile shell' });
  const chat = group.getByRole('button',{name:'Developer',exact:true});
  expect(chat.element().textContent).toBe('Developer');
  expect(worker.element().querySelector('[title="Claude Code"] [data-terminal-agent-glyph="claude"]')).not.toBeNull();
  await chat.click();
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible();
  const header = host.querySelector<HTMLElement>('.pr-conversation__head')!;
  const identity = () => header.querySelector('.pr-role-mark,.pr-worker-icon,.pr-worker-parent,.pr-status');
  await expect.poll(identity).toBeNull();
  expect(header.getBoundingClientRect().height).toBeLessThanOrEqual(41);
  await openWorker(mobileItem.goal);
  await page.getByRole('button',{name:'Acceptance criteria'}).click();
  await expect.element(page.getByText('Pass navigation tests')).toBeVisible();
  host.style.width = '720px';
  await page.getByRole('tabpanel').getByText('Run details').click();
  await expect.element(page.getByRole('tabpanel').getByText('PID 2178',{exact:true})).toBeVisible();
  expect(header.textContent).not.toContain('Claude Code');
  host.style.width = '1280px';
  await expect.poll(identity).toBeNull();
  await expect.element(page.getByText('Pass navigation tests')).toBeVisible();
  await expect.element(page.getByRole('button',{name:'Continue in a new conversation'})).not.toBeInTheDocument();
});

it('restores the conversation context when filtering, folding or scrolling the current row away', async () => {
  workspace.roles.push(...Array.from({length:8},(_,index) => ({...roleDeveloper,id:'extra-'+index,name:'Reviewer '+index})));
  await page.viewport(1200,820); seedSelection(); mount(1200);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Keep this draft');
  const editor = draft.element();
  const title = () => host.querySelector('.pr-conversation__head h1')!.getBoundingClientRect().width;
  const visible = () => expect.poll(title).toBeGreaterThan(10);
  const compact = () => expect.poll(title).toBeLessThanOrEqual(1);
  await compact();
  const filter = page.getByRole('textbox',{name:'Find roles, work or workers'});
  await filter.fill('Mobile shell');
  await visible();
  await filter.fill('');
  await compact();
  const fold = page.getByRole('button',{name:'Developer · Work'});
  await fold.click();
  await compact();
  await fold.click();
  host.style.height = '248px';
  const scroll = host.querySelector<HTMLElement>('.pr-nav-scroll')!;
  scroll.scrollTop = scroll.scrollHeight;
  await visible();
  scroll.scrollTop = 0;
  await compact();
  expect(draft.element()).toBe(editor);
  await expect.element(draft).toHaveValue('Keep this draft');
});

it('keeps follow-up in the same role without creating a continuation thread', async () => {
  const interrupted = {...mobileItem, work_item_id:'work-desktop',goal:'Desktop shell',latest_thread_id:'older',status:'interrupted',last_run_id:'desktop',last_worker_agent_id:'pi'};
  workItems = [mobileItem, interrupted];
  await page.viewport(1280,900); seedSelection(); mount();
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Follow up');
  for (const name of ['Pi · Desktop shell','Claude Code · Mobile shell']) {
    await page.getByRole('button',{name}).click();
    await expect.element(page.getByRole('tabpanel')).toBeVisible();
    await expect.element(page.getByRole('button',{name:'Continue in a new conversation'})).not.toBeInTheDocument();
    expect(host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('thread-c');
    await expect.element(draft).toHaveValue('Follow up');
  }
  expect(createBody).toBeUndefined();
});

it('finds roles, work and workers without moving the conversation, and restores disclosure state', async () => {
  workItems = initialItems.map(item => ({...item,last_worker_agent_id:'pi',last_run_id:item === mobileItem ? runningWorker.work_id : 'run-'+item.work_item_id}));
  await page.viewport(1200,800); seedSelection(); mount(1200);
  const draft = page.getByRole('textbox', {name:'Project draft'});
  await draft.fill('Keep this text');
  const editor = draft.element();
  const filter = page.getByRole('textbox', {name:'Find roles, work or workers'});
  const architect = page.getByRole('button', {name:'Architect · Work'});
  await architect.click();
  await filter.fill('model');
  await expect.element(page.getByRole('button',{name:/Data model/})).toBeVisible();
  await expect.element(page.getByRole('button',{name:/Mobile shell/})).not.toBeInTheDocument();
  await filter.fill('claude');
  await expect.element(page.getByRole('button',{name:'Claude Code · Mobile shell'})).toBeVisible();
  await filter.fill('unmatched');
  await expect.element(page.getByText('No results')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(filter).toHaveValue('');
  await expect.element(architect).toHaveAttribute('aria-expanded','false');
  await filter.fill('architect');
  await expect.element(page.getByRole('button',{name:/API review/})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  const live = page.getByRole('button',{name:'Only show work with running workers'});
  await live.click();
  await expect.element(live).toHaveAttribute('aria-pressed','true');
  await expect.element(architect).not.toBeInTheDocument();
  await expect.element(page.getByRole('button',{name:'Claude Code · Mobile shell'})).toBeVisible();
  await live.click();
  await expect.element(architect).toHaveAttribute('aria-expanded','false');
  expect(draft.element()).toBe(editor);
  await expect.element(draft).toHaveValue('Keep this text');
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
});

it.each([1440, 960])('restores open project tabs without sliding the panel or resizing chat at %ipx', async width => {
  const [activity, select] = createSignal('projects');
  await page.viewport(width, 840);
  seedSelection();
  mount(width, undefined, activity);
  const settings = page.getByRole('complementary', {name:'Projects'}).getByRole('button', {name:'Settings', exact:true});
  await expect.element(settings).toBeVisible();
  (settings.element() as HTMLButtonElement).click();
  const pane = host.querySelector<HTMLElement>('.pr-panels')!;
  const chat = host.querySelector<HTMLElement>('.pr-split > .pr-main')!;
  const layout = () => ({panelLeft: pane.getBoundingClientRect().left, chatWidth: chat.getBoundingClientRect().width});
  const opening = layout();
  await Promise.all(pane.getAnimations().map(animation => animation.finished));
  const initial = layout();
  expect(opening.panelLeft).toBeGreaterThan(initial.panelLeft);
  const tab = page.getByRole('tab', {name:/^Settings/}).element();
  const content = host.querySelectorAll('.pr-tree, .pr-panel-body:not([hidden]), .pr-settings');
  expect(content).toHaveLength(3);
  for (let visit = 0; visit < 2; visit++) {
    select('applications');
    expect(pane.getClientRects()).toHaveLength(0);
    await new Promise(requestAnimationFrame);
    select('projects');
    expect(layout()).toEqual(initial);
    expect(pane.getAnimations()).toHaveLength(0);
    for (const section of content) expect(getComputedStyle(section).opacity).toBe('1');
    await new Promise(requestAnimationFrame);
    expect(layout()).toEqual(initial);
    expect(tab.isConnected).toBe(true);
    expect(tab.getAttribute('aria-selected')).toBe('true');
  }
});

it('slides project tabs with the conversation, including a mid-close reversal', async () => {
  await page.viewport(1440, 840); seedSelection(); mount(1440);
  const hide = page.getByRole('button', {name:'Hide project tabs'});
  const show = page.getByRole('button', {name:'Show project tabs'});
  await openShortcut('Settings');
  await expect.element(hide).toBeVisible();
  const button = hide.element() as HTMLButtonElement;
  const pane = button.closest<HTMLElement>('.pr-panels')!;
  const chat = host.querySelector<HTMLElement>('.pr-split > .pr-main')!;
  await Promise.all(pane.getAnimations().map(animation => animation.finished));
  const initial = pane.getBoundingClientRect();
  const {width:chatWidth, left:chatLeft} = chat.getBoundingClientRect();
  function sample(progress: number) {
    const motion = pane.getAnimations();
    expect(motion.length).toBeGreaterThan(0);
    for (const animation of motion) {
      animation.pause();
      animation.currentTime = Number(animation.effect!.getTiming().duration) * progress;
    }
    const bounds = pane.getBoundingClientRect();
    const conversation = chat.getBoundingClientRect();
    expect(bounds.width).toBe(initial.width);
    expect(pane.querySelector('.pr-panel-head')!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(pane.querySelector('.pr-panel-body:not([hidden])')!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(bounds.left).toBeCloseTo(conversation.right, 0);
    expect(conversation.left).toBe(chatLeft);
    expect(conversation.width).toBeGreaterThan(chatWidth);
    expect(conversation.width).toBeLessThan(chatWidth + initial.width);
    return conversation.width;
  }
  button.click();
  const partial = sample(.4);
  expect(pane.inert).toBe(true);
  (show.element() as HTMLButtonElement).click();
  expect(pane.inert).toBe(false);
  expect(chat.getBoundingClientRect().width).toBeCloseTo(partial, 0);
  await expect.poll(() => chat.getBoundingClientRect().width).toBe(chatWidth);
  button.click();
  await expect.poll(() => pane.offsetWidth).toBe(0);
  expect(chat.getBoundingClientRect().width).toBeCloseTo(chatWidth + initial.width, 0);
  await page.getByRole('radio',{name:'Features'}).click();
  await expect.element(page.getByRole('navigation')).toBeVisible();
  (page.getByRole('radio',{name:'Roles'}).element() as HTMLElement).click();
  expect(pane.offsetWidth).toBe(0);
  (show.element() as HTMLButtonElement).click();
  sample(.15);
  // Focusing a reappearing tab can scroll an overflow-hidden ancestor.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(chat.getBoundingClientRect().left).toBe(chatLeft);
  pane.getAnimations().forEach(animation => animation.finish());
  expect(chat.getBoundingClientRect().width).toBe(chatWidth);
  await expect.element(hide).toBeVisible();
  page.getByRole('tab',{name:/^Settings/}).element().dispatchEvent(new KeyboardEvent('keydown',{key:'Delete', bubbles:true}));
  sample(.4);
  pane.getAnimations().forEach(animation => animation.finish());
  await expect.poll(() => pane.isConnected).toBe(false);
});

it('keeps project navigation docked in Roles and Features without a sidebar toggle', async () => {
  await page.viewport(1440,840); seedSelection(); mount(1440);
  const rail = page.getByRole('complementary',{name:'Projects'});
  await expect.element(rail.getByRole('radio',{name:'Roles'})).toBeVisible();
  const initial = rail.element();
  const width = initial.getBoundingClientRect().width;
  for (const name of ['Roles', 'Features', 'Roles']) {
    await rail.getByRole('radio',{name}).click();
    expect(rail.element()).toBe(initial);
    expect(initial.getBoundingClientRect().width).toBe(width);
    expect(page.getByRole('button',{name:/^(Hide sidebar|Show sidebar|Roles and work)$/}).elements()).toHaveLength(0);
    const tools = initial.querySelector('.pr-tools');
    if (name === 'Features') expect(tools).toBeNull();
    else expect(Array.from(tools!.querySelectorAll('button'), button => button.getAttribute('aria-label')))
      .toEqual(['Repositories and directories','Materials','Automations','Apps','Terminal','Settings']);
  }
});

it('opens Automations and Apps from Roles without empty actions or duplicate tabs', async () => {
  await page.viewport(1280,900);
  workflows = [{id:'release',role_id:roleArchitect.id,title:'Release gate',published:true}];
  workspace.apps = [{plugin_instance_id:'installed-app-1',added_at_ms:1}];
  seedSelection(); mount();
  const rail = page.getByRole('complementary',{name:'Projects'});
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Still editing');
  await openShortcut('Materials');
  await openShortcut('Automations');
  await expect.element(page.getByRole('button',{name:/Blank workflow/})).toBeEnabled();
  await expect.element(rail.getByRole('button',{name:'Automations',exact:true})).not.toHaveAttribute('aria-expanded');
  const resize = host.querySelector<HTMLElement>('.pr-panel-resize')!;
  resize.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));
  const library = host.querySelector<HTMLElement>('.automation-library')!;
  await Promise.all(host.querySelector('.pr-panels')!.getAnimations().map(animation => animation.finished));
  expect(library.scrollWidth).toBeLessThanOrEqual(library.clientWidth);
  await page.screenshot({element:host});
  expect(host.querySelector('.pr-shortcut-actions')).toBeNull();
  const search = host.querySelector<HTMLInputElement>('.automation-library .automation-search input')!;
  await userEvent.fill(search,'Release');
  await openShortcut('Apps');
  await expect.element(rail.getByRole('button',{name:'Apps',exact:true})).not.toHaveAttribute('aria-expanded');
  await expect.element(page.getByText('Metrics',{exact:true})).toBeVisible();
  expect(openProjectApp).not.toHaveBeenCalled();
  await page.getByRole('button',{name:'Open app'}).click();
  expect(openProjectApp).toHaveBeenCalledExactlyOnceWith(appTarget);
  await openShortcut('Automations');
  expect(host.querySelector('.automation-library .automation-search input')).toBe(search);
  expect(search.value).toBe('Release');
  expect(host.querySelectorAll('.pr-panel-head [role=tab]')).toHaveLength(3);
  await expect.element(rail.getByRole('radio',{name:'Roles'})).toHaveAttribute('aria-checked','true');
  await expect.element(draft).toHaveValue('Still editing');
  await rail.getByRole('button',{name:/Release gate/}).click();
  await expect.element(page.getByRole('button',{name:'Review release',exact:true})).toBeVisible();
  expect(openedWorkflows).toEqual(['release']);
  await rail.getByRole('radio',{name:'Roles'}).click();
  await expect.element(draft).toHaveValue('Still editing');
  const toolbar = host.querySelector<HTMLElement>('.automation-toolbar')!;
  expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
  await page.screenshot({element:host});
});

it('fits six shortcuts with a repository count at minimum width and opens read-only panels from the drawer', async () => {
  await page.viewport(1280,900);
  workspace.repositories = Array.from({length:116},(_,i) => ({id:'repo-'+i,name:'Main',path:'/workspace/'+i}));
  seedSelection(); mount(1280,()=>false);
  const divider = page.getByRole('separator',{name:/sidebar/i});
  await expect.element(divider).toBeVisible();
  (divider.element() as HTMLElement).focus();
  await userEvent.keyboard('{Home}');
  await expect.element(divider).toHaveAttribute('aria-valuenow','240');
  function checkTools() {
    const tools = host.querySelector<HTMLElement>('.pr-tools')!;
    const buttons = Array.from(tools.querySelectorAll('button'));
    expect(buttons).toHaveLength(6);
    const count = buttons[0].querySelector('span')!;
    expect(count.textContent).toBe('116');
    expect(count.clientWidth).toBeGreaterThan(0);
    expect(count.scrollWidth).toBeLessThanOrEqual(count.clientWidth);
    expect(tools.scrollWidth).toBeLessThanOrEqual(tools.clientWidth);
    for (const button of buttons) {
      expect(button.offsetWidth).toBeGreaterThanOrEqual(30);
      expect(button.getBoundingClientRect().top).toBe(buttons[0].getBoundingClientRect().top);
    }
  }
  checkTools();
  host.style.width = '320px';
  for (const name of ['Apps','Automations']) {
    await page.getByRole('button',{name:'Roles and work'}).click();
    const drawer = page.getByRole('dialog',{name:'Projects'});
    await expect.element(drawer).toBeVisible();
    checkTools();
    await drawer.getByRole('button',{name,exact:true}).click();
    await expect.element(drawer).not.toBeInTheDocument();
    await expect.element(page.getByRole('tab',{name:new RegExp('^'+name)})).toHaveFocus();
    if (name === 'Apps') await expect.element(page.getByRole('button',{name:'Add app'})).not.toBeInTheDocument();
    else await expect.element(page.getByRole('button',{name:/Blank workflow/})).toBeDisabled();
    await page.getByRole('button',{name:'Back to chat'}).click();
  }
});

it('sizes the companion panel in the same frame as a sidebar resize', async () => {
  await page.viewport(1440,840); seedSelection(); mount(1440);
  await openShortcut('Materials');
  const rail = host.querySelector<HTMLElement>('.pr-rail')!;
  const pane = host.querySelector<HTMLElement>('.pr-panels')!;
  const split = host.querySelector<HTMLElement>('.pr-split')!;
  await Promise.all(pane.getAnimations().map(animation => animation.finished));
  const divider = rail.querySelector<HTMLElement>('[role=separator]')!;
  for (const [key, width] of [['Home',240],['End',480]] as const) {
    divider.dispatchEvent(new KeyboardEvent('keydown',{key, bubbles:true}));
    expect(rail.offsetWidth).toBe(width);
    expect(pane.offsetWidth).toBe(Math.round(split.clientWidth * .44));
  }
});

it('slides a compact panel over the chat and releases focus on Escape', async () => {
  await page.viewport(960,840); seedSelection(); mount(960);
  await openShortcut('Materials');
  const chat = host.querySelector<HTMLElement>('.pr-split > .pr-main')!;
  const pane = host.querySelector<HTMLElement>('.pr-panels')!;
  await Promise.all(pane.getAnimations().map(animation => animation.finished));
  const start = chat.getBoundingClientRect();
  expect(chat.inert).toBe(true);
  const tab = page.getByRole('tab',{name:/^Materials/}).element() as HTMLElement;
  tab.focus();
  tab.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape', bubbles:true}));
  const slide = pane.getAnimations().find(animation => animation instanceof CSSTransition && animation.transitionProperty === 'translate')!;
  slide.pause();
  slide.currentTime = Number(slide.effect!.getTiming().duration) / 2;
  expect(pane.getBoundingClientRect().left).toBeCloseTo(start.left + start.width / 2, 0);
  expect(chat.getBoundingClientRect().width).toBe(start.width);
  expect(chat.inert).toBe(false);
  expect(pane.inert).toBe(true);
  slide.finish();
  await expect.element(page.getByRole('main')).toHaveFocus();
});

it('shows and hides project tabs immediately with reduced motion', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (value: {reducedMotion: 'reduce' | 'no-preference'}) => Promise<void> };
  await media.emulateMediaPreferences({reducedMotion:'reduce'});
  onTestFinished(() => media.emulateMediaPreferences({reducedMotion:'no-preference'}));
  await page.viewport(1440,840); seedSelection(); mount(1440);
  await openShortcut('Materials');
  const pane = host.querySelector<HTMLElement>('.pr-panels')!;
  const initial = pane.offsetWidth;
  (page.getByRole('button', {name:'Hide project tabs'}).element() as HTMLButtonElement).click();
  expect(pane.offsetWidth).toBe(0);
  expect(pane.getAnimations()).toHaveLength(0);
  (page.getByRole('button', {name:'Show project tabs'}).element() as HTMLButtonElement).click();
  expect(pane.offsetWidth).toBe(initial);
  expect(pane.getAnimations()).toHaveLength(0);
});

it('docks project navigation beside a compact chat and remembers the resized width without replacing the editor', async () => {
  workspace.roles.push(...Array.from({length:8},(_,index) => ({...roleDeveloper,id:'extra-'+index,name:'Reviewer '+index})));
  await page.viewport(1200, 800); seedSelection(); mount(1200);
  const draft = page.getByRole('textbox', {name:'Project draft'});
  await draft.fill('Preserve the draft');
  const editor = draft.element();
  const sidebar = () => host.querySelector('aside')!.getBoundingClientRect();
  const header = host.querySelector('.pr-conversation__head')!.getBoundingClientRect();
  expect(sidebar().top).toBeCloseTo(host.getBoundingClientRect().top, 0);
  expect(header.top).toBeCloseTo(sidebar().top, 0);
  expect(host.querySelector('.pr-title-line')!.getBoundingClientRect().bottom - header.top).toBeLessThanOrEqual(40);
  const rail = page.getByRole('complementary');
  const views = rail.getByRole('radiogroup').element().getBoundingClientRect();
  expect(views.top).toBeGreaterThanOrEqual(rail.getByRole('combobox').element().getBoundingClientRect().bottom);
  expect(views.bottom).toBeLessThanOrEqual(rail.getByRole('textbox').element().getBoundingClientRect().top);
  const settings = rail.getByRole('button', {name:'Settings',exact:true});
  expect(sidebar().bottom - settings.element().getBoundingClientRect().bottom).toBeLessThan(16);
  const handle = page.getByRole('separator', {name:/sidebar/i});
  const initial = sidebar().width;
  await userEvent.dragAndDrop(handle, page.getByRole('main'), {targetPosition:{x:60,y:200}});
  await expect.poll(() => sidebar().width).toBeGreaterThan(initial + 40);
  await handle.dblClick();
  await expect.poll(() => sidebar().width).toBe(initial);
  (handle.element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowRight}{ArrowRight}');
  expect(sidebar().width).toBe(initial + 20);
  await userEvent.keyboard('{Home}');
  expect(sidebar().width).toBe(240);
  host.style.height = '320px';
  const scroll = host.querySelector<HTMLElement>('.pr-nav-scroll')!;
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
  const before = settings.element().getBoundingClientRect().bottom;
  scroll.scrollTop = scroll.scrollHeight;
  expect(scroll.scrollTop).toBeGreaterThan(0);
  expect(settings.element().getBoundingClientRect().bottom).toBe(before);
  expect(rail.getByRole('radiogroup').element().getBoundingClientRect().top).toBe(views.top);
  host.style.height = '800px';
  await userEvent.keyboard('{End}');
  expect(sidebar().width).toBe(480);
  host.style.width = '780px';
  await expect.poll(() => sidebar().width).toBe(300);
  host.style.width = '721px';
  await expect.poll(() => sidebar().width).toBe(241);
  expect(host.querySelector('.pr-reveal')).toBeNull();
  host.style.width = '720px';
  await page.getByRole('button',{name:'Roles and work'}).click();
  await expect.element(page.getByRole('dialog',{name:'Projects'})).toBeVisible();
  host.style.width = '1200px';
  await expect.element(page.getByRole('dialog',{name:'Projects'})).not.toBeInTheDocument();
  expect(editor.closest('[inert]')).toBeNull();
  await expect.poll(() => sidebar().width).toBe(480);
  expect(draft.element()).toBe(editor);
  await expect.element(draft).toHaveValue('Preserve the draft');
  dispose?.(); host.remove(); mount(1200);
  await expect.element(handle).toHaveAttribute('aria-valuenow','480');
  await handle.dblClick();
  await expect.poll(() => sidebar().width).toBe(initial);
});

it('expands material shortcuts above a fixed toolbar and keeps the tab open on dismissal', async () => {
  await page.viewport(1200,840);
  const [writable,setWritable] = createSignal(true);
  seedSelection(); mount(1200,writable);
  const rail = page.getByRole('complementary',{name:'Projects'});
  const materials = rail.getByRole('button',{name:'Materials',exact:true});
  await expect.element(materials).toBeVisible();
  const bounds = (selector:string) => host.querySelector(selector)!.getBoundingClientRect();
  const baseline = bounds('.pr-tools').top;
  const initial = bounds('.pr-nav-scroll').height;
  await openShortcut('Materials');
  const tab = page.getByRole('tab',{name:/^Materials/});
  await expect.element(tab).toHaveAttribute('aria-selected','true');
  await expect.element(page.getByRole('tabpanel').getByText('No materials yet.')).toBeVisible();
  const actions = rail.getByRole('group',{name:'Materials',exact:true});
  await expect.element(actions).toBeVisible();
  expect(actions.element().id).toBe(materials.element().getAttribute('aria-controls'));
  expect(actions.getByRole('button').elements().map(item => item.textContent)).toEqual(['Local file','Local folder','Upload','Documentation page','Document']);
  await expect.poll(() => bounds('.pr-shortcut-shelf').height).toBeCloseTo(actions.element().getBoundingClientRect().height,0);
  expect(bounds('.pr-tools').top).toBe(baseline);
  expect(bounds('.pr-nav-scroll').bottom).toBeCloseTo(bounds('.pr-shortcut-shelf').top,0);
  expect(bounds('.pr-shortcut-shelf').bottom).toBeCloseTo(baseline,0);
  await expect.element(page.getByRole('button',{name:'Add material'})).not.toBeInTheDocument();
  const upload = actions.getByRole('button',{name:'Upload'});
  await upload.click();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog.getByRole('button',{name:/Choose a file/})).toBeVisible();
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await expect.element(upload).toHaveFocus();
  await materials.click();
  await expect.element(materials).toHaveAttribute('aria-expanded','false');
  await expect.poll(() => bounds('.pr-nav-scroll').height).toBe(initial);
  await expect.element(tab).toHaveAttribute('aria-selected','true');
  await expect.element(page.getByRole('button',{name:'Add material'})).toBeVisible();
  await materials.click();
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(actions.getByRole('button',{name:'Document',exact:true})).toHaveFocus();
  await userEvent.keyboard('{ArrowUp}{ArrowDown}{Escape}');
  await expect.element(materials).toHaveFocus();
  await expect.element(materials).toHaveAttribute('aria-expanded','false');
  await openShortcut('Settings');
  await expect.element(rail.getByRole('button',{name:'Edit project'})).toBeVisible();
  await tab.click();
  await expect.element(rail.getByRole('button',{name:'Edit project'})).not.toBeInTheDocument();
  await expect.element(page.getByRole('button',{name:'Add material'})).toBeVisible();
  await materials.click();
  setWritable(false);
  await expect.element(actions).not.toBeInTheDocument();
  await expect.element(materials).not.toHaveAttribute('aria-expanded');
  await openShortcut('Repositories and directories');
  await expect.element(page.getByRole('button',{name:'Add directory'})).not.toBeInTheDocument();
});

it('scrolls terminal shortcuts independently and only starts the selected checkout', async () => {
  await page.viewport(1100,500);
  workspace.repositories = Array.from({length:20},(_,index) => ({id:'repo-'+index,name:'Main',path:'/workspace/main-'+index}));
  createTerminalGroup.mockClear();
  mount(1100);
  host.style.height = '460px';
  await openShortcut('Terminal');
  expect(createTerminalGroup).not.toHaveBeenCalled();
  const actions = page.getByRole('complementary').getByRole('group',{name:'Terminal'});
  const last = actions.getByRole('button',{name:'Open in Terminal · /workspace/main-19',exact:true});
  await expect.element(last).toBeInTheDocument();
  const shelf = host.querySelector('.pr-shortcut-shelf')!;
  await expect.poll(() => shelf.clientHeight).toBeGreaterThan(80);
  expect(shelf.clientHeight).toBeLessThan(shelf.scrollHeight);
  expect(host.querySelector('.pr-nav-scroll')!.clientHeight).toBeGreaterThan(120);
  await last.click();
  expect(createTerminalGroup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({defaultWorkingDir:'/workspace/main-19'}));
  host.style.height = '340px';
  shelf.scrollTop = shelf.scrollHeight;
  expect(shelf.scrollTop).toBeGreaterThan(0);
  await openShortcut('Materials');
  const first = page.getByRole('complementary').getByRole('button',{name:'Local file',exact:true});
  await expect.element(first).toBeVisible();
  expect(shelf.scrollTop).toBe(0);
  expect(first.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(shelf.getBoundingClientRect().top);
});

it('keeps the selected terminal through project role admission and detaches on manual navigation', async () => {
  setTerminalGroups([{id:'terminal-group'}]);
  roleHomes = {};
  await page.viewport(1480,850); seedSelection(); mount(1480);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Existing project draft');
  await openShortcut('Terminal');
  await page.getByRole('button',{name:'Attach shell'}).click();
  const attached = () => host.querySelector('[data-project-scope]')?.getAttribute('data-project-terminal');
  await expect.poll(attached).toBe('true');
  await expect.element(draft).toHaveValue('Existing project draft');
  await page.getByRole('button', {name:'Prepare project thread'}).click();
  await expect.poll(()=>host.querySelector('[data-project-thread]')?.getAttribute('data-project-thread')).toBe('new-thread');
  expect(attached()).toBe('true');
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  await expect.poll(attached).toBe('false');
});

it('reorders project tabs by dragging and keyboard without remounting the panels', async () => {
  setTerminalGroups([{id:'terminal-group'}]);
  await page.viewport(1480, 850); seedSelection(); mount(1480);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Keep this draft');
  await openShortcut('Repositories and directories');
  await openShortcut('Terminal');
  const terminal = host.querySelector('[data-terminal-panel-variant="panel"]');
  expect(terminal).not.toBeNull();
  await openShortcut('Settings');
  const limit = page.getByRole('spinbutton').first();
  await limit.fill('3');
  const input = limit.element();
  const repo = page.getByRole('tab',{name:/^Repository/});
  const settings = page.getByRole('tab',{name:/^Settings/});
  const order = () => Array.from(host.querySelectorAll('.pr-panel-head [role=tab]'), node => node.textContent?.trim());
  await userEvent.dragAndDrop(settings, repo, {sourcePosition:{x:30,y:12}, targetPosition:{x:5,y:12}});
  await expect.poll(order).toEqual(['Settings','Repository','Terminal']);
  await expect.element(settings).toHaveAttribute('aria-selected','true');
  (settings.element() as HTMLElement).focus();
  await userEvent.keyboard('{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}');
  await expect.poll(order).toEqual(['Repository','Settings','Terminal']);
  await expect.element(settings).toHaveFocus();
  expect(limit.element()).toBe(input);
  await expect.element(limit).toHaveValue(3);
  await expect.element(draft).toHaveValue('Keep this draft');
  await userEvent.keyboard('{Delete}');
  await expect.element(page.getByRole('tab',{name:/^Terminal/})).toHaveFocus();
  expect(host.querySelector('[data-terminal-panel-variant="panel"]')).toBe(terminal);
});

it('keeps the worker and unsent drafts in place across inline shortcuts and side tabs', async () => {
  await page.viewport(1200,800); seedSelection(); mount(1200);
  const worker = page.getByRole('button',{name:'Developer',exact:true});
  await worker.click();
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Read back the results');
  const editor = draft.element();
  const rail = page.getByRole('complementary',{name:'Projects'}).element();
  await page.getByRole('button',{name:'Repositories and directories', exact:true}).click();
  await expect.element(page.getByRole('radio',{name:'Roles'})).toHaveAttribute('aria-checked','true');
  await expect.element(page.getByRole('complementary').getByRole('button',{name:'Add directory'})).toBeVisible();
  const repos = page.getByRole('tab',{name:/^Repository\b/});
  await expect.element(repos).toHaveAttribute('aria-selected','true');
  await expect.element(draft).toBeVisible();
  const bounds = page.getByRole('tabpanel').element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(editor.getBoundingClientRect().right);
  expect(bounds.width).toBeGreaterThan(300);
  const handle = page.elementLocator(host.querySelector<HTMLElement>('.pr-panel-resize')!);
  const width = () => page.getByRole('tabpanel').element().getBoundingClientRect().width;
  await userEvent.dragAndDrop(handle, page.getByRole('tabpanel'), {targetPosition:{x:25,y:70}});
  await expect.poll(width).toBeLessThan(bounds.width - 15);
  await handle.dblClick();
  await expect.poll(width).toBe(bounds.width);
  (handle.element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
  expect(width()).toBe(bounds.width + 20);
  await page.getByRole('button',{name:'Hide project tabs'}).click();
  await expect.element(repos).not.toBeInTheDocument();
  await page.getByRole('button',{name:'Show project tabs'}).click();
  await expect.element(repos).toBeVisible();
  expect(width()).toBe(bounds.width + 20);
  expect(page.getByRole('complementary',{name:'Projects'}).element()).toBe(rail);
  await page.getByRole('button',{name:'Open a tab'}).click();
  await page.getByRole('menu').getByText('Settings',{exact:true}).click();
  const limit = page.getByRole('spinbutton').first();
  await limit.fill('3');
  await repos.click();
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(limit).toHaveValue(3);
  await openShortcut('Settings');
  expect(host.querySelectorAll('.pr-panel-head [role=tab]')).toHaveLength(2);
  await page.getByRole('button',{name:'Close Settings'}).click();
  await expect.element(repos).toHaveFocus();
  await userEvent.keyboard('{Delete}');
  await expect.element(repos).not.toBeInTheDocument();
  await expect.element(worker).toHaveAttribute('aria-current','true');
  expect(host.querySelectorAll('aside [aria-current]')).toHaveLength(1);
  expect(draft.element()).toBe(editor);
  await expect.element(draft).toHaveValue('Read back the results');
});

it('distinguishes an unavailable version from the current connection until it is explicitly replaced', async () => {
  const architect = { ...roleArchitect, mcp_connections: [{ id: 'docs', revision: 2 }] };
  workspace = { ...workspace, roles: [architect, roleDeveloper] };
  await page.viewport(1280, 900); seedSelection(); mount();
  await page.getByRole('button', { name: 'Edit role' }).first().click();
  const picker = await openRolePicker('MCP connections');
  const old = picker.getByRole('checkbox', { name: /docs.*v2/ });
  const current = picker.getByRole('checkbox', { name: /Documentation.*v3/ });
  await expect.element(old).toBeChecked();
  await expect.element(old).toBeEnabled();
  await expect.element(picker).toHaveTextContent('Unavailable');
  await expect.element(current).not.toBeChecked();
  await expect.element(picker).toHaveTextContent('No tool list available.');
  await picker.getByText('Documentation', {exact:true}).click();
  await expect.element(current).toBeChecked();
  await expect.element(old).not.toBeInTheDocument();
  await picker.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(() => document.querySelector('.pr-catalog-dialog')).toBeNull();
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => roleBody).toMatchObject({ mcp_connections: [{ id: 'docs', revision: 3 }] });
});

it('saves edited skills without clearing an unavailable MCP selection', async () => {
  const architect = { ...roleArchitect, mcp_connections: [{ id: 'existing', revision: 2 }] };
  workspace = { ...workspace, roles: [architect, roleDeveloper] };
  mcpUnavailable = true;
  await page.viewport(1280, 900); seedSelection(); mount();
  await page.getByRole('button', { name: 'Edit role' }).first().click();
  const picker = await openRolePicker('MCP connections');
  await expect.element(picker.getByRole('button',{name:'Retry'})).toBeVisible();
  const retained = picker.getByRole('checkbox', { name: /existing/ });
  await expect.element(retained).toBeChecked();
  await expect.element(retained).toBeDisabled();
  await picker.getByRole('button', {name:'Cancel'}).click();
  await expect.element(picker).not.toBeInTheDocument();
  await chooseRoleCapability('Skills', 'Design review');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => roleBody).toMatchObject({ skills: ['user:/review'] });
  expect(roleBody).not.toHaveProperty('mcp_connections');
});

it('shares only explicitly selected groups, restores the selection after settings, and keeps inherited capabilities out of role drafts', async () => {
  await page.viewport(1280,900); seedSelection(); mount();
  const features = page.getByRole('radio',{name:'Features',exact:true});
  await features.click();
  const open = page.getByRole('navigation').getByRole('button',{name:'Project extensions'});
  await open.click();
  const choose = page.getByRole('button',{name:'Choose',exact:true});
  const dialog = page.getByRole('dialog');
  mcpUnavailable = true;
  await choose.nth(1).click();
  await expect.element(dialog.getByRole('button',{name:'Retry'})).toBeVisible();
  mcpUnavailable = false;
  await dialog.getByRole('button',{name:'Retry'}).click();
  await dialog.getByText('Documentation',{exact:true}).click();
  await dialog.getByRole('button',{name:'Manage environment extensions'}).click();
  await expect.element(dialog).not.toBeInTheDocument();
  setSettingsOpen(false);
  await expect.element(dialog.getByRole('checkbox',{name:/Documentation/})).toBeChecked();
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(() => extensionChanges).toEqual([{mcp_connections:[{id:'docs',revision:3}]}]);
  await expect.element(open).toHaveTextContent('1');
  await page.getByRole('radio',{name:'Roles',exact:true}).click();
  await page.getByRole('button',{name:'Edit role'}).first().click();
  const picker = await openRolePicker('MCP connections');
  const inherited = picker.getByRole('checkbox',{name:/Documentation.*From project/});
  await expect.element(inherited).toBeChecked();
  await expect.element(inherited).toBeDisabled();
  await picker.getByRole('button', {name:'Cancel'}).click();
  await expect.element(picker).not.toBeInTheDocument();
  await chooseRoleCapability('Skills', 'Design review');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(() => roleBody).toMatchObject({skills:['user:/review']});
  expect(roleBody).not.toHaveProperty('mcp_connections');
  await features.click(); await open.click();
  await choose.nth(1).click();
  await dialog.getByText('Documentation',{exact:true}).click();
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(() => extensionChanges.at(-1)).toEqual({mcp_connections:[]});
  await expect.element(open).toHaveTextContent('0');
});

it('switches between role work and feature views without losing the selected conversation', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect, roleDeveloper], repositories: [], materials: [], apps: [] };
  threads = initialThreads;
  seedSelection();
  mount();

  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Repositories and directories' }).click();
  await expect.element(page.getByRole('heading', { name: 'Repositories and directories' })).toBeVisible();
  await page.getByRole('radio', { name: 'Roles', exact: true }).click();
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  expect(JSON.parse(localStorage.getItem(`redeven.projects.selection:projects-acceptance:${projectID}`) ?? '{}')).toMatchObject({ roleID: roleArchitect.id, features: false, feature: 'repositories' });
});

it('keeps unsent drafts isolated and restores each draft when switching project work', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect, roleDeveloper], repositories: [], materials: [], apps: [] };
  threads = initialThreads;
  seedSelection();
  drafts = createFlowerComposerDraftCoordinator();
  mount();

  const editor = page.getByRole('textbox', { name: 'Project draft' });
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await editor.fill('Draft for API review');
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible();
  await expect.element(editor).toHaveValue('');
  await editor.fill('Draft for data model');
  await page.getByRole('button',{name:'Architect',exact:true}).click();
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await expect.element(editor).toHaveValue('Draft for API review');
  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Repositories and directories' }).click();
  await page.getByRole('radio', { name: 'Roles', exact: true }).click();
  await expect.element(editor).toHaveValue('Draft for API review');
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  await expect.element(editor).toHaveValue('Draft for data model');
});

it('keeps archived projects readable while disabling role interaction', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect], repositories: [], materials: [], apps: [] };
  threads = initialThreads;
  seedSelection();
  mount();

  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect.element(page.getByRole('heading',{name:'No active projects'})).toBeVisible();
  await page.getByRole('button',{name:'Archived projects'}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^Atlas/}).click();
  await page.getByRole('radio', { name: 'Roles', exact: true }).click();
  await expect.poll(() => host.querySelector('[data-project-read-only]')?.getAttribute('data-project-read-only')).toBe('true');
  expect(page.getByRole('button', { name: 'Prepare project thread' })).toBeDisabled();
  expect(host.textContent).toContain('Architect');
  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Automations', exact: true }).click();
  await expect.element(page.getByRole('button',{name:/Blank workflow/})).toBeDisabled();
});

it('keeps mobile role selection and conversation content usable at narrow widths', async () => {
  await page.viewport(390, 844);
  workspace = { project, roles: [roleArchitect, roleDeveloper], repositories: [], materials: [], apps: [] };
  threads = initialThreads;
  seedSelection();
  mount(390);

  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await page.getByRole('button', { name: 'Roles and work', exact: true }).click();
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible();
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);

  await page.viewport(320, 844);
  host.style.width = '320px';
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
});

it('creates and opens a document from the Project Materials view', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect], repositories: [], materials: [], apps: [] };
  threads = initialThreads;
  seedSelection();
  mount();

  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Materials' }).click();
  await page.getByRole('button', { name: 'Add material' }).click();
  const kind = page.getByRole('combobox', { name: 'Materials' });
  await kind.click();
  await page.getByRole('option', {name:'Link', exact:true}).click();
  await expect.element(page.getByRole('textbox', {name:'Link'})).toBeVisible();
  await kind.click();
  await userEvent.keyboard('{Escape}');
  await expect.element(kind).toHaveFocus();
  await kind.click();
  await page.getByRole('option', {name:'Document', exact:true}).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Design brief');
  await page.getByRole('textbox', { name: 'Document', exact: true }).fill('Architecture notes');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await expect.element(page.getByText('Design brief', { exact: true })).toBeVisible();
  expect(materialBody).toMatchObject({ name: 'Design brief', material: { kind: 'document', text: 'Architecture notes' } });
  const open = page.getByRole('button', { name: 'Open', exact: true });
  await open.click();
  await expect.element(page.getByRole('dialog',{name:'Design brief'}).getByText('Architecture notes', { exact: true })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(open).toHaveFocus();
});

it('retries the installed app inventory in place and restores the app picker', async () => {
  setAppInventoryFailed(true);
  mount();
  await page.getByRole('radio', { name:'Features' }).click();
  await page.getByRole('navigation').getByRole('button', { name:'Apps' }).click();
  await page.getByRole('alert').getByRole('button', {name:'Retry'}).click();
  expect(refreshProjectApps).toHaveBeenCalledTimes(1);
  await expect.element(page.getByRole('combobox', {name:'Choose installed app'})).toBeVisible();
});

it('adds a global installed app as a project entry and launches it without project data', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect], repositories: [], materials: [], apps: [] };
  threads = initialThreads;
  seedSelection();
  mount();

  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Apps' }).click();
  const picker = page.getByRole('combobox', { name: 'Choose installed app' });
  await picker.click();
  await page.getByRole('option', { name: 'Metrics', exact: true }).click();
  await page.getByRole('button', { name: 'Add app' }).click();
  await expect.element(page.getByText('Metrics', { exact: true })).toBeVisible();
  expect(appBody).toMatchObject({ plugin_instance_id: 'installed-app-1', revision: 4 });

  await page.getByRole('button', { name: 'Open app' }).click();
  expect(openProjectApp).toHaveBeenCalledExactlyOnceWith(appTarget);

  await page.getByRole('button', { name: 'Remove app' }).click();
  await expect.element(page.getByText('No apps are linked to this Project yet.')).toBeVisible();
});

it('opens Automation in the selected project scope', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect], repositories: [], materials: [], apps: [] };
  threads = initialThreads;
  seedSelection();
  mount();

  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Automations', exact: true }).click();
  await expect.element(page.getByRole('button',{name:/Blank workflow/})).toBeEnabled();
});

it('explains unavailable process permission rather than spinning or retrying', async () => {
  await page.viewport(1100,800);
  setTerminalError('denied');
  mount(1100);
  await openShortcut('Terminal');
  await expect.element(page.getByText('Read/write/execute permission required.')).toBeVisible();
  await expect.element(page.getByRole('button',{name:'Retry'})).not.toBeInTheDocument();
});

it('recovers a failed terminal catalog and selects the first directory added in place', async () => {
  await page.viewport(1100,800);
  setTerminalError('Terminal catalog offline');
  workspace.repositories = [];
  mount(1100);
  await openShortcut('Terminal');
  await expect.element(page.getByText('Terminal unavailable')).toBeVisible();
  await page.getByRole('button',{name:'Retry'}).click();
  await page.getByRole('button',{name:'Add directory'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox',{name:'Name',exact:true}).fill('Studio');
  await dialog.getByRole('textbox',{name:'Directory path'}).fill('/workspace/studio');
  await dialog.getByRole('button',{name:'Add directory'}).click();
  await page.getByRole('button',{name:'New group',exact:true}).click();
  expect(createTerminalGroup).toHaveBeenLastCalledWith(expect.objectContaining({defaultWorkingDir:'/workspace/studio'}));
});

it('waits for a saved group before exposing session creation through the terminal shortcut', async () => {
  createTerminalGroup.mockClear();
  await page.viewport(1100, 800);
  mount(1100);
  await openShortcut('Terminal');
  const create = page.getByRole('button',{name:'New group',exact:true});
  let finish!: () => void;
  createTerminalGroup.mockImplementationOnce(() => new Promise<void>(resolve => {
    setTerminalGroups([{id:'pending_group_1',pending:true}]);
    finish = resolve;
  }));
  await create.click();
  const panel = () => host.querySelector('[data-terminal-panel-variant="panel"]');
  expect(panel()).toBeNull();
  await expect.element(create).toBeDisabled();
  setTerminalGroups([{id:'studio'}]);
  finish();
  expect(panel()).not.toBeNull();
  const original = panel();
  await openShortcut('Settings');
  await page.getByRole('tab',{name:/^Terminal\b/}).click();
  expect(panel()).toBe(original);
  expect(createTerminalGroup).toHaveBeenCalledTimes(1);
});

it('opens the project terminal directory picker and uses the chosen repository', async () => {
  await page.viewport(1100, 800);
  workspace.repositories.push({ id:'mobile', name:'Mobile', path:'/workspace/mobile' });
  mount(1100);
  await page.getByRole('radio', { name:'Features' }).click();
  await page.getByRole('navigation').getByRole('button', { name:'Terminal', exact:true }).click();
  const picker = page.getByRole('combobox', { name:'Repositories and directories' });
  await picker.click();
  await page.getByRole('option', { name:'Mobile', exact:true }).click();
  await page.getByRole('button', { name:'New group', exact:true }).click();
  expect(createTerminalGroup).toHaveBeenLastCalledWith(expect.objectContaining({defaultWorkingDir:'/workspace/mobile'}));
});

it('keeps usage instructions under the pointer when the service catalog arrives', async () => {
  await page.viewport(1120, 800);
  let complete!: () => void;
  resourceCatalogGate = new Promise<void>(resolve=>{complete=resolve;});
  workspace.resources = [{resource_owner:'cloud', resource_id:'notes', added_at_ms:1}];
  Object.assign(workspace, {cloud_resources:[{id:'notes',kind:'other',name:'Release queue',instructions:'Read the queue.'}]});
  seedSelection();
  mount(1120);
  await page.getByRole('radio', { name:'Features',exact:true }).click();
  await page.getByRole('navigation').getByRole('button', { name:'Infrastructure',exact:true }).click();
  const guide = page.getByRole('button',{name:'Usage instructions'});
  await expect.element(guide).toBeVisible();
  await Promise.all(document.querySelector('.pr-inventory')!.getAnimations().map(animation => animation.finished));
  const before = guide.element().getBoundingClientRect();
  complete();
  await expect.element(page.getByRole('button',{name:'Link existing'})).toBeVisible();
  expect(guide.element().getBoundingClientRect().top).toBeCloseTo(before.top, 0);
  await guide.click();
  await expect.element(page.getByText('Read the queue.')).toBeVisible();
  await userEvent.keyboard('{Enter}');
  await expect.element(guide).toHaveAttribute('aria-expanded','false');
});

it('waits for the service catalog before opening a centered link picker with local resources', async () => {
  await page.viewport(1120, 800);
  let complete!: () => void;
  resourceCatalogGate = new Promise<void>(resolve => { complete = resolve; });
  Object.assign(workspace, { cloud_resources: [{ id: 'remote', kind: 'server', name: 'Studio shell' }] });
  seedSelection();
  mount(1120);
  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Infrastructure', exact: true }).click();
  const link = page.getByRole('button', { name: 'Link existing' });
  await expect.element(link).toBeVisible();
  expect(link.element()).toBeDisabled();
  complete();
  await expect.element(link).toBeEnabled();
  await link.click();
  const picker = page.getByRole('dialog', { name: 'Link existing' });
  await expect.element(picker.getByRole('button', { name: /Studio shell/ })).toBeVisible();
  await expect.element(picker.getByRole('button', { name: /Staging Worker/ })).toBeVisible();
});

it('links shared infrastructure resources and queries their other Projects', async () => {
  await page.viewport(1280, 900);
  workspace = { project, roles: [roleArchitect], repositories: [], materials: [], apps: [], resources: [{ resource_owner: 'managed_web_service', resource_id: 'managed-prod', added_at_ms: 1 }] };
  threads = initialThreads;
  seedSelection();
  mount();

  await page.getByRole('radio', { name: 'Features', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Infrastructure', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Infrastructure' })).toBeVisible();
  await expect.element(page.getByText('Production API', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Show linked projects' }).click();
  await expect.element(page.getByText('Borealis', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Show linked projects' }).click();
  await expect.element(page.getByText('Borealis', { exact: true })).not.toBeInTheDocument();

  await page.getByRole('button', { name:'Link existing' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Staging Worker/ }).click();
  await expect.element(page.getByText('Staging Worker', { exact: true })).toBeVisible();
  const addedResource = resourceBody;
  if (!addedResource) throw new Error('Project resource was not linked');
  expect(addedResource).toMatchObject({ resource_owner: 'container_service', resource_id: 'container-staging', revision: 4 });

  await page.getByRole('button', { name: 'Remove Project link' }).last().click();
  await expect.element(page.getByText('Staging Worker', { exact: true })).not.toBeInTheDocument();
  const removedResource = resourceBody;
  if (!removedResource) throw new Error('Project resource unlink was not submitted');
  expect(removedResource).toMatchObject({ resource_owner: 'container_service', resource_id: 'container-staging', revision: 5 });
});

it('keeps focus, open criteria and the composer mounted through a real polling interval', async () => {
  await page.viewport(1120, 800); seedSelection(); mount(1120);
  await openWorker('Data model');
  const criteria = page.getByRole('button', { name: 'Acceptance criteria' });
  await criteria.click();
  const draft = page.getByRole('textbox', { name: 'Project draft' });
  await draft.fill('Keep this draft');
  const stop = page.getByRole('button', { name: 'Stop: Mobile shell' }).element() as HTMLButtonElement;
  const editor = draft.element(); stop.focus();
  workItems = initialItems.map(item => item.goal === 'Data model' ? {...item, status:'interrupted'} : item);
  await expect.poll(() => workLoads, { timeout: 7200 }).toBeGreaterThan(1);
  expect(host.querySelector('.pr-thread')).toBeNull();
  expect(document.activeElement).toBe(stop); expect(stop.isConnected).toBe(true);
  expect(draft.element()).toBe(editor); await expect.element(draft).toHaveValue('Keep this draft');
  await expect.element(criteria).toHaveAttribute('aria-expanded', 'true');
}, 12000);

it('uses the pane width and returns keyboard focus when a compact navigator closes', async () => {
  await page.viewport(1280, 850); seedSelection(); mount(390);
  const roles = page.getByRole('button', { name: 'Roles and work' });
  await roles.click();
  const drawer = page.getByRole('dialog', { name: 'Projects' });
  await expect.element(drawer).toBeVisible();
  await drawer.getByRole('radio', {name:'Features'}).click();
  await drawer.getByRole('radio', {name:'Roles'}).click();
  const work = drawer.getByRole('button',{name:'Developer',exact:true});
  (work.element() as HTMLElement).focus(); await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(roles).toHaveFocus();
  await expect.element(roles).toHaveAttribute('aria-expanded','false');
  await userEvent.keyboard('{Enter}'); await work.click();
  await expect.element(page.getByRole('main')).toHaveFocus();
  await expect.element(roles).toHaveAttribute('aria-expanded','false');
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible();
});

it('returns from a compact feature shortcut to the same draft', async () => {
  await page.viewport(390, 820); seedSelection(); mount(390);
  const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Resume planning');
  const editor = draft.element();
  const drawer = page.getByRole('dialog',{name:'Projects'});
  const settings = drawer.getByRole('button',{name:'Settings', exact:true});
  await page.getByRole('button',{name:'Roles and work'}).click();
  await settings.click();
  expect(document.querySelector('[role=menu]')).toBeNull();
  await expect.element(page.getByRole('tab',{name:/^Settings\b/})).toHaveAttribute('aria-selected','true');
  await expect.element(page.getByRole('tabpanel').getByRole('heading',{name:project.name,exact:true})).toBeVisible();
  await expect.element(drawer).not.toBeInTheDocument();
  expect(editor.closest('[inert]')).not.toBeNull();
  const pane = page.getByRole('tabpanel').element();
  expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth + 1);
  await page.getByRole('button',{name:'Back to chat'}).click();
  await expect.element(page.getByRole('button',{name:'Roles and work'})).toBeVisible();
  expect(draft.element()).toBe(editor);
  await expect.element(draft).toHaveValue('Resume planning');
});

it('enters the first project directly even if a different project was previously selected', async () => {
  await page.viewport(1100,800);
  localStorage.setItem('redeven.projects.current:projects-acceptance','another-project');
  libraryRows = [project,{...project,id:'another-project',name:'Borealis'}]; mount(1100);
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  expect(host.textContent).not.toContain('Project library'); expect(projectWrites).toHaveLength(0);
});

it('switches from the sidebar without leaking a late response or filter and restores the previous work', async () => {
  await page.viewport(1000,800); drafts = createFlowerComposerDraftCoordinator();
  libraryRows = [project,{...project,id:'north',name:'Northline',description:'Operations'}];
  let finish!: () => void; detailGate = new Promise(resolve => {finish = resolve;}); mount(1000);
  const picker = page.getByRole('combobox',{name:'Projects',exact:true}); await picker.click();
  const search = page.getByRole('searchbox'); await search.fill('Operations');
  await page.getByRole('option',{name:/Northline/}).click(); await expect.element(page.getByRole('heading',{name:'Northline'})).toBeVisible();
  finish(); expect(host.querySelector('[data-project-scope]')).toBeNull();
  await picker.click(); await page.getByRole('option',{name:/Atlas/}).click();
  await page.getByRole('button',{name:'Developer',exact:true}).click(); const draft = page.getByRole('textbox',{name:'Project draft'}); await draft.fill('Atlas only');
  const filter = page.getByRole('textbox',{name:'Find roles, work or workers'});
  await filter.fill('Mobile');
  await expect.element(filter).toHaveValue('Mobile');
  await picker.click(); await page.getByRole('option',{name:/Northline/}).click();
  await expect.element(page.getByRole('heading',{name:'Northline'})).toBeVisible(); await expect.element(draft).not.toBeInTheDocument();
  await picker.click(); await page.getByRole('option',{name:/Atlas/}).click();
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible(); await expect.element(draft).toHaveValue('Atlas only');
  await expect.element(filter).toBeVisible(); await expect.element(filter).toHaveValue('');
  libraryRows = [...libraryRows].reverse();
  await page.getByRole('button',{name:'Edit role',exact:true}).first().click(); await page.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument(); await expect.element(picker).toHaveTextContent('Atlas'); await expect.element(draft).toHaveValue('Atlas only');
});

it('distinguishes the selected project from keyboard focus and cancels without switching', async () => {
  libraryRows = [project, {...project, id:'north', name:'Northline'}];
  await page.viewport(1100,800); mount(1100);
  const picker = page.getByRole('combobox', {name:'Projects', exact:true});
  await expect.element(picker).toHaveTextContent('Atlas');
  (picker.element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowDown}');
  const search = page.getByRole('searchbox');
  const current = page.getByRole('option',{name:/Atlas/});
  const other = page.getByRole('option',{name:/Northline/});
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(search).toHaveAttribute('aria-activedescendant', other.element().id);
  await expect.element(current).toHaveAttribute('aria-selected','true');
  expect(current.element().querySelector('.floe-select-option-check svg')).not.toBeNull();
  await expect.element(other).toHaveAttribute('aria-selected','false');
  await userEvent.keyboard('{Escape}');
  await expect.element(picker).toHaveFocus(); await expect.element(picker).toHaveTextContent('Atlas');
  await picker.click(); await search.fill('North'); await userEvent.keyboard('{Enter}');
  await expect.element(picker).toHaveTextContent('Northline');
});

it('distinguishes a failed catalog from an empty environment and retries directly into the project', async () => {
  await page.viewport(1000,800); libraryStatus = 503; mount(1000);
  await expect.element(page.getByRole('alert')).toBeVisible(); await expect.element(page.getByRole('button',{name:'New project'})).not.toBeInTheDocument();
  libraryStatus = 200; await page.getByRole('button',{name:'Retry'}).click();
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
});

it('links a directory from a role-less project and opens the bound repository from the same pane', async () => {
  await page.viewport(1000,800); workspace = {...workspace,roles:[],repositories:[]}; mount(1000);
  await page.getByRole('button',{name:'Add directory'}).click(); const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox',{name:'Name',exact:true}).fill('Studio sources'); await dialog.getByRole('textbox',{name:'Directory path'}).fill('/workspace/studio');
  await dialog.getByRole('button',{name:'Add directory'}).click(); await expect.element(page.getByRole('heading',{name:'Atlas'})).toBeVisible();
  await page.getByRole('button',{name:'Studio sources'}).click(); await expect.element(page.getByRole('heading',{name:'Repositories and directories'})).toBeVisible(); await expect.element(page.getByText('/workspace/studio')).toBeVisible();
});

it('collapses a role without switching work or clearing its composer', async () => {
  workItems = initialItems.map(item => ({...item,last_worker_agent_id:'pi',last_run_id:'run-'+item.work_item_id}));
  await page.viewport(1100,800); mount(1100);
  const control = page.getByRole('button',{name:'Architect · Work'}); const draft = page.getByRole('textbox',{name:'Project draft'});
  await draft.fill('Keep this conversation'); const node = draft.element(); await control.click();
  await expect.element(control).toHaveAttribute('aria-expanded','false'); await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await expect.element(page.getByRole('button',{name:/Data model/})).not.toBeInTheDocument();
  await userEvent.keyboard('{Enter}'); await expect.element(page.getByRole('button',{name:/Data model/})).toBeVisible();
  expect(draft.element()).toBe(node); await expect.element(draft).toHaveValue('Keep this conversation');
});

it('switches to the next active project after archiving and keeps preview available without write access', async () => {
  await page.viewport(1200,850);
  libraryRows = [project,{...project,id:'north',name:'Northline'}];
  const [writable,setWritable] = createSignal(true);
  mount(1200,writable);
  await openShortcut('Settings');
  await page.getByRole('button',{name:'Archive',exact:true}).click();
  await expect.element(page.getByRole('heading',{name:'Northline'})).toBeVisible();
  setWritable(false);
  await page.getByRole('button',{name:'Archived projects'}).click();
  const dialog = page.getByRole('dialog',{name:'Archived projects'});
  await expect.element(dialog.getByRole('button',{name:/Restore/})).not.toBeInTheDocument();
  await dialog.getByRole('button',{name:/^Atlas/}).click();
  await expect.element(page.getByRole('combobox',{name:'Projects'})).toHaveTextContent('Atlas');
  await expect.element(page.getByRole('button',{name:/Restore/})).not.toBeInTheDocument();
  await page.getByRole('combobox',{name:'Projects'}).click();
  await expect.element(page.getByRole('option',{name:/Atlas/})).not.toBeInTheDocument();
  await page.getByRole('option',{name:/Northline/}).click();
  await expect.element(page.getByRole('heading',{name:'Northline'})).toBeVisible();
});

it('keeps archives out of the switcher and restores the exact project from search', async () => {
  await page.viewport(1200, 850);
  libraryRows = [{...project, id:'past', name:'Aurora', archived:true, revision:11},project,
    {...project, id:'past2', name:'Cedar', description:'Autumn', archived:true}];
  mount(1200);
  const picker = page.getByRole('combobox',{name:'Projects'});
  await expect.element(picker).toHaveTextContent('Atlas');
  await picker.click();
  await expect.element(page.getByRole('option',{name:/Atlas/})).toBeVisible();
  expect(page.getByRole('option').all()).toHaveLength(1);
  await userEvent.keyboard('{Escape}');
  const trigger = page.getByRole('button',{name:'Archived projects'});
  await trigger.click();
  const dialog = page.getByRole('dialog',{name:'Archived projects'});
  const search = dialog.getByRole('textbox');
  await expect.element(search).toHaveFocus();
  await search.fill('no such project');
  await expect.element(dialog.getByText('No results')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await expect.element(search).toHaveValue('');
  await search.fill('aur');
  await expect.element(dialog.getByText('Cedar')).not.toBeInTheDocument();
  createStatus = 503;
  await dialog.getByRole('button',{name:/Restore/}).click();
  await expect.element(dialog.getByRole('alert')).toBeVisible();
  await expect.element(search).toHaveValue('aur');
  createStatus = 200;
  await dialog.getByRole('button',{name:/Restore/}).click();
  await expect.element(picker).toHaveTextContent('Aurora');
  expect(projectWrites).toHaveLength(2);
  expect(projectWrites[0]).toEqual(projectWrites[1]);
  await picker.click();
  await expect.element(page.getByRole('option',{name:/Aurora/})).toBeVisible();
  expect(page.getByRole('option').all()).toHaveLength(2);
});

it('offers creation without an index page and only opens an archived project explicitly', async () => {
  await page.viewport(1000, 800); libraryRows = []; mount(1000);
  await expect.element(page.getByRole('heading',{name:'No projects yet'})).toBeVisible();
  await page.getByRole('button',{name:'New project'}).click();
  await expect.element(page.getByRole('textbox',{name:'Name',exact:true})).toHaveFocus();
  await page.getByRole('button',{name:'Cancel'}).click();
  await expect.element(page.getByRole('button',{name:'New project'})).toHaveFocus();
  dispose?.(); host.remove(); libraryRows = [{ ...project, id:'past', archived: true }]; mount(1000);
  await expect.element(page.getByRole('heading',{name:'No active projects'})).toBeVisible();
  await page.getByRole('button',{name:'Archived projects'}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^Atlas/}).click();
  await expect.element(page.getByRole('heading',{name:'Atlas'})).toBeVisible();
  await expect.element(page.getByRole('img',{name:'Archived'})).toBeVisible();
  await expect.element(page.getByRole('button',{name:'Add role'})).not.toBeInTheDocument();
  await page.getByRole('button',{name:'New project'}).click();
  const dialog = page.getByRole('dialog',{name:'New project'}); await dialog.getByRole('textbox',{name:'Name',exact:true}).fill('Next workspace');
  await dialog.getByRole('button',{name:'New project'}).click();
  await expect.element(page.getByRole('heading',{name:'Next workspace'})).toBeVisible();
  expect(projectWrites).toHaveLength(1); expect(projectWrites[0]).toMatchObject({revision:0});
});

it('opens creation over the selected work and returns to the same draft and trigger on Escape', async () => {
  await page.viewport(1000,800); mount(1000);
  const draft = page.getByRole('textbox',{name:'Project draft'}); await draft.fill('Work in progress'); const node = draft.element();
  const trigger = page.getByRole('button',{name:'New project'});
  await trigger.click();
  const dialog = page.getByRole('dialog',{name:'New project'});
  await expect.element(dialog).toBeVisible(); expect(node.isConnected).toBe(true);
  await expect.element(dialog.getByRole('textbox',{name:'Name',exact:true})).toHaveFocus();
  await dialog.getByRole('textbox',{name:'Name',exact:true}).fill('Unsaved');
  for (let step = 0; step < 7; step++) {
    await userEvent.keyboard('{Tab}'); expect(dialog.element().contains(document.activeElement)).toBe(true);
  }
  await userEvent.keyboard('{Escape}'); await expect.element(trigger).toHaveFocus();
  expect(draft.element()).toBe(node); await expect.element(draft).toHaveValue('Work in progress'); expect(projectWrites).toHaveLength(0);
  await trigger.click(); await expect.element(dialog.getByRole('textbox',{name:'Name',exact:true})).toHaveValue('');
});

it('keeps failed edits in the dialog and enters the new project only after a single successful retry', async () => {
  await page.viewport(1000,800); libraryRows = []; mount(1000);
  await page.getByRole('button',{name:'New project'}).click();
  const dialog = page.getByRole('dialog',{name:'New project'});
  const name = dialog.getByRole('textbox',{name:'Name',exact:true});
  const submit = dialog.getByRole('button',{name:'New project'});
  await expect.element(submit).toBeDisabled(); await name.fill('Cedar');
  createStatus = 503; await userEvent.keyboard('{Enter}');
  await expect.element(dialog.getByRole('alert')).toBeVisible(); await expect.element(name).toHaveValue('Cedar');
  let finish!: () => void;
  createGate = new Promise(resolve => {finish = resolve;}); createStatus = 200;
  await submit.click(); await expect.element(submit).toBeDisabled();
  await userEvent.keyboard('{Escape}'); await expect.element(dialog).toBeVisible();
  (dialog.element().querySelector('form') as HTMLFormElement).requestSubmit();
  expect(projectWrites).toHaveLength(2); expect(projectWrites[1]).toEqual(projectWrites[0]);
  expect(host.querySelector('main')?.textContent).toContain('No projects yet'); finish();
  await expect.element(page.getByRole('heading',{name:'Cedar',exact:true})).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument(); expect(projectWrites).toHaveLength(2);
  expect(document.activeElement).toBe(host.querySelector('main'));
});

it('edits roles, project metadata and directories in place over the same work or inventory', async () => {
  await page.viewport(1100,800); seedSelection(); mount(1100);
  const draft = page.getByRole('textbox',{name:'Project draft'}); await draft.fill('Review after editing'); const node = draft.element();
  const editRole = page.getByRole('button',{name:'Edit role',exact:true}).first(); await editRole.click();
  const dialog = page.getByRole('dialog'); await expect.element(dialog.getByRole('textbox',{name:'Name', exact:true})).toHaveValue('Architect');
  expect(node.isConnected && node.checkVisibility()).toBe(true);
  await dialog.getByRole('button',{name:'Cancel'}).click(); await expect.element(editRole).toHaveFocus();
  expect(draft.element()).toBe(node); await expect.element(draft).toHaveValue('Review after editing');
  (page.getByRole('radio',{name:'Roles'}).element() as HTMLElement).focus(); await userEvent.keyboard('{ArrowRight}');
  await expect.element(page.getByRole('radio',{name:'Features'})).toHaveFocus();
  for (const [section, action] of [['Settings','Edit project'],['Repositories and directories','Add directory']]) {
    await page.getByRole('navigation').getByRole('button',{name:section,exact:true}).click();
    const title = page.getByRole('heading',{name:section,exact:true}).element(); const trigger = page.getByRole('button',{name:action});
    await trigger.click(); await expect.element(page.getByRole('dialog',{name:action})).toBeVisible(); expect(title.isConnected && title.checkVisibility()).toBe(true);
    await userEvent.keyboard('{Escape}'); await expect.element(trigger).toHaveFocus(); expect(page.getByRole('heading',{name:section,exact:true}).element()).toBe(title);
  }
});

it('discards the open editor if write permission is revoked', async () => {
  await page.viewport(1000,800); const [writable,setWritable] = createSignal(true); mount(1000,writable);
  await page.getByRole('button',{name:'New project'}).click(); const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox',{name:'Name',exact:true}).fill('Do not retain'); setWritable(false);
  await expect.element(dialog).not.toBeInTheDocument(); await expect.element(page.getByRole('button',{name:'New project'})).not.toBeInTheDocument();
  setWritable(true); await page.getByRole('button',{name:'New project'}).click();
  await expect.element(dialog.getByRole('textbox',{name:'Name',exact:true})).toHaveValue(''); expect(projectWrites).toHaveLength(0);
});

it('retains the chosen worker on transient failures without accepting a stale stop', async () => {
  workerRows = [{ ...runningWorker, started_at_ms: Date.now() - 12 * 60_000, progress:{phase:'worker',since_ms:Date.now()} }];
  await page.viewport(1100,800); seedSelection(); mount(1100);
  const worker = page.getByRole('button',{name:'Claude Code · Mobile shell'});
  await page.getByRole('button',{name:'Developer',exact:true}).click();
  await expect.element(worker).toHaveAccessibleDescription('Worker running · Elapsed: 12m');
  expect(worker.element().querySelector('time')?.textContent).toBe('12m');
  const stop = page.getByRole('button',{name:'Stop: Mobile shell'}).element() as HTMLButtonElement;
  stop.focus(); workerStatus = 503;
  await expect.poll(() => stop.getAttribute('aria-disabled'),{timeout:6800}).toBe('true');
  expect(worker.element().querySelector('time, .pr-running')).toBeNull();
  expect(worker.element().textContent).not.toContain('Worker running');
  expect(worker.element().getAttribute('aria-description')).toBeTruthy();
  expect(host.querySelector('.pr-meta .pr-worker-icon')).toBeNull();
  expect(document.activeElement).toBe(stop); stop.click(); expect(stoppedWorker).toBe('');
  await expect.element(page.getByRole('heading',{name:'Developer'})).toBeVisible();
  workerRows = [{ ...runningWorker, started_at_ms: Date.now() - 20_000, progress:{phase:'verification',since_ms:Date.now()} }];
  workerStatus = 200;
  await expect.poll(() => stop.getAttribute('aria-disabled'),{timeout:6800}).toBe('false');
  expect(worker.element().querySelector('time')).toBeNull();
  expect(worker.element().querySelector('.pr-running')).not.toBeNull();
  await expect.element(worker).toHaveAccessibleDescription('Independent check');
  expect(host.querySelector('.pr-meta .pr-status')).toBeNull();
  expect(document.activeElement).toBe(stop);
},15000);

it('retains the reader through failed refresh but clears it when access is revoked', async () => {
  await page.viewport(1100,800); seedSelection(); mount(1100);
  const draft = page.getByRole('textbox',{name:'Project draft'}); await draft.fill('Unsent during refresh');
  const node = draft.element();
  await page.getByRole('button',{name:'Edit role'}).first().click(); detailStatus = 503;
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect.poll(() => host.querySelector('[data-project-read-only]')?.getAttribute('data-project-read-only')).toBe('true');
  expect(draft.element()).toBe(node); await expect.element(draft).toHaveValue('Unsent during refresh');
  const feedback = host.querySelector<HTMLButtonElement>('.pr-feedback button')!; feedback.click();
  let releaseDetail!: () => void;
  detailGate = new Promise(resolve => { releaseDetail = resolve; });
  libraryStatus = 503; detailStatus = 403; await page.getByRole('button',{name:'Refresh',exact:true}).click();
  expect(node.isConnected).toBe(true); releaseDetail();
  await expect.element(page.getByRole('button',{name:'Retry'})).toBeVisible(); expect(node.isConnected).toBe(false);
});

it('restores an explicit role draft instead of selecting the first work after reopening', async () => {
  roleHomes = {};
  await page.viewport(1100,800); seedSelection(); drafts = createFlowerComposerDraftCoordinator(); mount(1100);
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await page.getByRole('textbox',{name:'Project draft'}).fill('Role-wide note');
  dispose?.(); host.remove(); mount(1100);
  await expect.element(page.getByRole('heading',{name:'Architect'})).toBeVisible();
  await expect.element(page.getByRole('textbox',{name:'Project draft'})).toHaveValue('Role-wide note');
});

it('uses motion only for deliberate navigation and removes it under reduced motion', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (value: {reducedMotion: 'reduce' | 'no-preference'}) => Promise<void> };
  await page.viewport(1000,800); seedSelection(); mount(1000);
  try {
    await media.emulateMediaPreferences({reducedMotion:'no-preference'});
    await page.getByRole('radio',{name:'Features',exact:true}).click();
    expect(getComputedStyle(host.querySelector('.pr-overview')!).animationName).toBe('pr-reveal');
    await media.emulateMediaPreferences({reducedMotion:'reduce'});
    await page.getByRole('radio',{name:'Roles',exact:true}).click();
    await page.getByRole('radio',{name:'Features',exact:true}).click();
    expect(host.getAnimations({subtree:true}).some(animation => animation.id === 'floe-segmented-selection')).toBe(false);
    expect(getComputedStyle(host.querySelector('.pr-overview')!).animationName).toBe('none');
    await expect.element(page.getByRole('radio',{name:'Features',exact:true})).toBeChecked();
  } finally { await media.emulateMediaPreferences({reducedMotion:'no-preference'}); }
});
