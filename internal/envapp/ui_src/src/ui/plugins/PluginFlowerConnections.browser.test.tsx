import '../../index.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { createPluginConfirmationQueue } from './PluginConfirmationQueue';
import { PluginFlowerConfigurationDialog } from './PluginFlowerConfiguration';

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../services/sessionHTTP', () => ({ fetchSessionJSON: api }));
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY); vi.resetAllMocks(); });

it('creates an OAuth connection in the trusted host and returns to the original scoped review without granting access', async () => {
  await page.viewport(390, 850);
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US');
  let completed = false;
  let configurationReads = 0;
  const connection = { id: 'oauth-board', revision: 1, name: 'Board tools', transport: 'http', url: 'https://board.example.test/mcp', enabled: true, checked_at: 1, tools: [], env_keys: [], header_keys: [], auth_method: 'oauth' };
  api.mockImplementation(async (path: string, request: RequestInit = {}) => {
    const body = request.body ? JSON.parse(String(request.body)) : {};
    if (path.includes('/plugins/flower/configuration') && request.method === 'GET') {
      configurationReads++;
      return { revision: configurationReads === 1 ? 7 : 9, can_manage_connections: true,
        profile: { mcp_slots: [{ id: 'board', description: 'Board', required: true }] }, grants: { mcp: [] },
        models: { current_model: '', directory: { models: [] } }, skills: [], mcp: completed ? [connection] : [], mcp_tools: [] };
    }
    if (path.endsWith('/plugins/flower/configuration') && request.method === 'POST') return { tools: [{ name: 'mcp_status', namespace: connection.id, description: 'Read status', schema_digest: 'reviewed-schema' }], resources: [], templates: [], prompts: [] };
    if (path.endsWith('/oauth/start')) return { id: body.attempt_id, state: 'waiting' };
    if (path.endsWith('/oauth/status')) { completed = true; return { id: body.attempt_id, state: 'completed', connection_id: connection.id }; }
    if (path.endsWith('/ai/mcp')) return { servers: completed ? [connection] : [], oauth_available: true };
    if (path.endsWith('/skills/sources')) return { items: [] };
    if (path.endsWith('/skills')) return { skills: [], catalog_version: 1 };
    if (request.method === 'PUT') return { revision: 8 };
    throw new Error(`Unexpected request: ${request.method} ${path}`);
  });
  const queue = createPluginConfirmationQueue();
  const pending = Promise.resolve(queue.createHandler({ pluginID: 'device', pluginInstanceID: 'installation', surfaceID: 'panel', canConfirm: () => true })({
    requestId: 'configure-board', method: 'agent.conversation.configure', requestHash: 'request', planHash: 'plan', confirmationTokenId: 'token', signal: new AbortController().signal,
    params: { binding_id: 'binding', area: 'mcp' },
  }));
  const entry = queue.active()!;
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <I18nProvider><FloeProvider><PluginFlowerConfigurationDialog entry={entry} queue={queue} onPresented={() => {}} approvalArmed={() => true} /></FloeProvider></I18nProvider>, host);
  await page.getByRole('button', { name: 'Manage connections', exact: true }).click();
  await expect.element(page.getByRole('tab', { name: 'MCP', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  await page.getByRole('textbox', { name: 'Endpoint URL', exact: true }).fill(connection.url);
  await page.getByRole('combobox', { name: 'Authentication', exact: true }).click();
  await page.getByRole('option', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: connection.name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to selection', exact: true }).click();
  await expect.element(page.getByText('Read status', { exact: true })).toBeVisible();
  expect(api.mock.calls.filter(([, request]) => request?.method === 'PUT')).toHaveLength(0);
  const check = page.getByRole('checkbox', { name: 'Read status', exact: true });
  await expect.element(check).not.toBeChecked();
  const modal = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(modal.scrollWidth).toBeLessThanOrEqual(modal.clientWidth + 1);
  await check.click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(pending).resolves.toEqual({ confirmed: true });
  const saved = JSON.parse(api.mock.calls.find(([, request]) => request?.method === 'PUT')![1].body);
  expect(saved.revision).toBe(7);
  expect(saved.mcp).toEqual([{ slot: 'board', id: connection.id, revision: 1, tools: true, resources: false, prompts: false, access: { tool_digests: { mcp_status: 'reviewed-schema' } } }]);
});

it('uses the official computer settings in the trusted parent and scopes access to its conversation', async () => {
  await page.viewport(390,850);
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY,'en-US');
  api.mockImplementation(async (path:string,request:RequestInit={}) => {
    const body=request.body?JSON.parse(String(request.body)):{};
    if(path.includes('/plugins/flower/configuration')&&request.method==='GET') return {revision:3,can_manage_connections:true,profile:{title:'Board assistant',host_tools:['browser_navigate']},grants:{host_tools:['browser_navigate']},conversation:{thread_id:'owned-thread',settings_revision:4,permission_type:'approval_required'},models:{current_model:'',directory:{models:[]}},skills:[],mcp:[],mcp_tools:[]};
    if(path.endsWith('/computer/environment')) return {hostname:'Work Mac',platform:'darwin',managed:{state:'on_demand'},desktop:{state:'on_demand'},chrome:{installations:[],profiles:[]}};
    if(path.endsWith('/plugins/flower/computer')) {
      expect(body.installation).toBe('installation');expect(body.binding_id).toBe('binding');expect(body.conversation_id).toBe('conversation');expect(body.thread_id).toBeUndefined();
      if(body.operation==='access.get') return {origins:[],apps:[],allow_foreground:false};
      if(body.operation==='candidates.list') return {current_target_id:'',candidates:[]};
      if(body.operation==='access.set') return {};
    }
    if(path.endsWith('/plugins/flower/configuration')&&request.method==='PUT') return {revision:4};
    throw new Error(`Unexpected ${request.method} ${path}`);
  });
  const queue=createPluginConfirmationQueue();
  const pending=Promise.resolve(queue.createHandler({pluginID:'device',pluginInstanceID:'installation',surfaceID:'panel',canConfirm:()=>true})({requestId:'configure-computer',method:'agent.conversation.configure',requestHash:'request',planHash:'plan',confirmationTokenId:'token',signal:new AbortController().signal,params:{binding_id:'binding',conversation_id:'conversation',area:'computer',proposal_json:JSON.stringify({access:{origins:['https://board.example.test']}})}}));
  const entry=queue.active()!;
  const host=document.createElement('div');document.body.append(host);
  dispose=render(()=><I18nProvider><FloeProvider><PluginFlowerConfigurationDialog entry={entry} queue={queue} onPresented={()=>{}} approvalArmed={()=>true}/></FloeProvider></I18nProvider>,host);
  await page.getByRole('button',{name:'Conversation permissions',exact:true}).click();
  await page.getByRole('button',{name:'Add requested access',exact:true}).click();
  expect(api.mock.calls.filter(([,request])=>request?.body&&JSON.parse(String(request.body)).operation==='access.set')).toHaveLength(0);
  await page.getByRole('button',{name:'Save access',exact:true}).click();
  await expect.poll(()=>api.mock.calls.some(([,request])=>request?.body&&JSON.parse(String(request.body)).operation==='access.set')).toBe(true);
  const access=api.mock.calls.map(([,request])=>request?.body?JSON.parse(String(request.body)):{}).find(body=>body.operation==='access.set');
  expect(access.access).toEqual({origins:['https://board.example.test'],apps:[],allow_foreground:false});
  const dialog=document.querySelector<HTMLElement>('[role="dialog"]')!;expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth+1);
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(pending).resolves.toEqual({confirmed:true});
});
