// @vitest-environment jsdom
import { render } from 'solid-js/web';
import type { JSX } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { PluginFlowerConfigurationDialog } from './PluginFlowerConfiguration';
import { createPluginConfirmationQueue } from './PluginConfirmationQueue';

const api = vi.hoisted(() => vi.fn());
vi.mock('../services/sessionHTTP', () => ({ fetchSessionJSON: api }));
vi.mock('../i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock('../primitives/EnvAppModal', () => ({ Dialog: (props: { children: JSX.Element; footer: JSX.Element }) => <div>{props.children}{props.footer}</div> }));
vi.mock('@floegence/floe-webapp-core/ui', () => ({ Select: () => <div /> }));
vi.mock('./PluginFlowerConnectionManager', () => ({ default: (props: { onAdded: (id: string) => void; onClose: () => void }) => <button data-test-return-connections onClick={() => { props.onAdded('new-connection'); props.onClose(); }}>Return</button> }));
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); dispose = undefined; document.body.replaceChildren(); vi.clearAllMocks(); });

async function mount(loadError = '') {
  api.mockImplementation(async (_path: string, input: RequestInit) => input.method === 'GET' ? {
    revision: 7, profile: { host_tools: ['terminal_exec', 'file_apply_patch'] }, grants: { host_tools: ['terminal_exec'] },
    models: { current_model: 'provider/model', directory: { models: [] } }, skills: [], mcp: [], mcp_tools: [],
  } : { revision: 8, available: true, unavailable_reasons: [] });
  if (loadError) api.mockRejectedValueOnce(new Error(loadError));
  const queue = createPluginConfirmationQueue();
  const owner = { pluginID: 'device', pluginInstanceID: 'installation', surfaceID: 'panel', canConfirm: () => true };
  const pending = Promise.resolve(queue.createHandler(owner)({ requestId: 'configure', method: 'agent.conversation.configure', requestHash: 'request', planHash: 'plan', confirmationTokenId: 'token', signal: new AbortController().signal,
    params: { binding_id: 'binding', area: 'tools', proposal_json: '{"host_tools":["file_apply_patch"]}' } }));
  const container = document.createElement('div'); document.body.append(container);
  let armed = false;
  const entry = queue.active()!;
  dispose = render(() => <PluginFlowerConfigurationDialog entry={entry} queue={queue} onPresented={() => { armed = true; }} approvalArmed={() => armed} />, container);
  if (loadError) await vi.waitFor(() => expect(container.querySelector('[role=alert]')?.textContent).toContain(loadError));
  else await vi.waitFor(() => expect(container.querySelectorAll('input')).toHaveLength(2));
  return { container, pending, queue };
}

it('keeps an initial configuration failure visible and cancellable', async () => {
  const { container, pending } = await mount('AI service is unavailable');
  expect(container.querySelector<HTMLButtonElement>('[data-plugin-flower-save]')!.disabled).toBe(true);
  [...container.querySelectorAll('button')].find(button => button.textContent === 'common.actions.cancel')!.click();
  await expect(pending).resolves.toEqual({ confirmed: false });
  expect(api.mock.calls.filter(([, input]) => input.method === 'PUT')).toHaveLength(0);
});

it('keeps a plugin proposal untrusted and saves only the reviewed selection', async () => {
  const { container, pending } = await mount();
  const choices = container.querySelectorAll<HTMLInputElement>('input');
  expect(choices[0].checked).toBe(true);
  expect(choices[1].checked).toBe(false);
  expect(api.mock.calls.filter(([, input]) => input.method === 'PUT')).toHaveLength(0);
  choices[1].click();
  container.querySelector<HTMLButtonElement>('[data-plugin-flower-save]')!.click();
  await expect(pending).resolves.toEqual({ confirmed: true });
  const saved = api.mock.calls.find(([, input]) => input.method === 'PUT');
  expect(JSON.parse(saved![1].body)).toEqual({ installation: 'installation', binding_id: 'binding', conversation_id: '', revision: 7, area: 'tools', host_tools: ['terminal_exec', 'file_apply_patch'] });
});

it('reports a user dismissal without writing configuration', async () => {
  const { container, pending } = await mount();
  [...container.querySelectorAll('button')].find(button => button.textContent === 'common.actions.cancel')!.click();
  await expect(pending).resolves.toEqual({ confirmed: false, dismissed: true });
  expect(api.mock.calls.some(([, input]) => input.method === 'PUT')).toBe(false);
});

it('cancels without changing grants and keeps a failed save available for review', async () => {
  const { container, pending } = await mount();
  api.mockRejectedValueOnce(new Error('revision conflicts'));
  container.querySelector<HTMLButtonElement>('[data-plugin-flower-save]')!.click();
  await vi.waitFor(() => expect(container.querySelector('[role=alert]')?.textContent).toContain('revision conflicts'));
  const cancel = [...container.querySelectorAll('button')].find(button => button.textContent === 'common.actions.cancel')!;
  cancel.click();
  await expect(pending).resolves.toEqual({ confirmed: false });
  expect(api.mock.calls.filter(([, input]) => input.method === 'PUT')).toHaveLength(1);
});

it('discovers native MCP tools and content on one scoped connection before saving an exact selection', async () => {
  const selection = { slot: 'board', id: 'native_board', revision: 1, tools: false, resources: false, prompts: false, access: {} };
  api.mockImplementation(async (_path: string, input: RequestInit) => {
    if (input.method === 'GET') return {
      revision: 4, profile: { mcp_slots: [{ id: 'board', description: 'Board tools', required: true }] }, grants: { mcp: [selection] },
      models: { current_model: '', directory: { models: [] } }, skills: [],
      mcp: [{ id: 'native_board', name: 'Board', native_slot: 'board', revision: 1, enabled: true, checked_at: 1 }], mcp_tools: [],
    };
    if (input.method === 'POST') return { tools: [{ name: 'mcp_status', namespace: 'native_board', description: 'Read device status', schema_digest: 'exact-schema' }], resources: [{ uri: 'board://status', name: 'Status' }], templates: [], prompts: [] };
    return { revision: 5 };
  });
  const queue = createPluginConfirmationQueue();
  const owner = { pluginID: 'device', pluginInstanceID: 'installation', surfaceID: 'panel', canConfirm: () => true };
  const pending = Promise.resolve(queue.createHandler(owner)({ requestId: 'configure-mcp', method: 'agent.conversation.configure', requestHash: 'request', planHash: 'plan', confirmationTokenId: 'token', signal: new AbortController().signal, params: { binding_id: 'binding', area: 'mcp' } }));
  const container = document.createElement('div'); document.body.append(container);
  const entry = queue.active()!;
  dispose = render(() => <PluginFlowerConfigurationDialog entry={entry} queue={queue} onPresented={() => {}} approvalArmed={() => true} />, container);
  await vi.waitFor(() => expect(container.querySelectorAll('input')).toHaveLength(2));
  const reads = api.mock.calls.filter(([, input]) => input.method === 'POST');
  expect(reads).toHaveLength(1);
  expect(JSON.parse(reads[0]![1].body)).toMatchObject({ installation: 'installation', binding_id: 'binding', connection_id: 'native_board', revision: 1, input: { operation: 'catalog/read' } });
  container.querySelector<HTMLInputElement>('input')!.click();
  container.querySelector<HTMLButtonElement>('[data-plugin-flower-save]')!.click();
  await expect(pending).resolves.toEqual({ confirmed: true });
  const write = api.mock.calls.find(([, input]) => input.method === 'PUT');
  expect(JSON.parse(write![1].body).mcp).toEqual([{ ...selection, tools: true, access: { tool_digests: { mcp_status: 'exact-schema' } } }]);
});


it('returns from trusted connection management to the same review without granting new capabilities', async () => {
  let reads = 0;
  api.mockImplementation(async (_path: string, request: RequestInit) => {
    if (request.method === 'GET') { reads++; return {
      can_manage_connections: true, revision: reads === 1 ? 7 : 9,
      profile: { mcp_slots: [{ id: 'board', description: 'Board', required: true }] }, grants: { mcp: [] },
      models: {current_model:'', directory:{models:[]}}, skills:[], mcp_tools:[],
      mcp: reads === 1 ? [] : [{id:'new-connection', name:'New connection', revision:1, enabled:true, checked_at:1}],
    }; }
    if (request.method === 'POST') return {tools:[{name:'tool', namespace:'new-connection', description:'Selected tool', schema_digest:'exact'}],resources:[],templates:[],prompts:[]};
    return {revision:8};
  });
  const queue=createPluginConfirmationQueue();
  const owner={pluginID:'device',pluginInstanceID:'installation',surfaceID:'panel',canConfirm:()=>true};
  const pending=Promise.resolve(queue.createHandler(owner)({ requestId:'configure',method:'agent.conversation.configure', requestHash:'request',planHash:'plan',confirmationTokenId:'token',signal:new AbortController().signal,params:{binding_id:'binding',area:'mcp'} }));
  const entry=queue.active()!;
  dispose=render(()=><PluginFlowerConfigurationDialog entry={entry} queue={queue} onPresented={()=>{}} approvalArmed={()=>true}/>,document.body);
  await vi.waitFor(()=>expect([...document.querySelectorAll('button')].some(button=>button.textContent==='uiCopy.pluginFlower.manageConnections')).toBe(true));
  [...document.querySelectorAll('button')].find(button=>button.textContent==='uiCopy.pluginFlower.manageConnections')!.click();
  await vi.waitFor(()=>expect(document.querySelector('[data-test-return-connections]')).not.toBeNull());
  (document.querySelector('[data-test-return-connections]') as HTMLButtonElement).click();
  await vi.waitFor(()=>expect(document.querySelector('input[type=checkbox]')).not.toBeNull());
  expect((document.querySelector('input[type=checkbox]') as HTMLInputElement).checked).toBe(false);
  expect(api.mock.calls.filter(([,request])=>request.method==='PUT')).toHaveLength(0);
  (document.querySelector('input[type=checkbox]') as HTMLInputElement).click();
  (document.querySelector('[data-plugin-flower-save]') as HTMLButtonElement).click();
  await expect(pending).resolves.toEqual({confirmed:true});
  const saved=JSON.parse(api.mock.calls.find(([,request])=>request.method==='PUT')![1].body);
  expect(saved.revision).toBe(7);
  expect(saved.mcp).toEqual([{slot:'board',id:'new-connection',revision:1,tools:true,resources:false,prompts:false,access:{tool_digests:{tool:'exact'}}}]);
});
