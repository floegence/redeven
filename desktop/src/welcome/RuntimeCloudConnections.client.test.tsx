import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {render} from 'solid-js/web';
import {createSignal} from 'solid-js';
import {RuntimeCloudConnections} from './RuntimeCloudConnections';
import {createDesktopI18n} from '../shared/i18n';
import {controlText} from '../testSupport/controlText';
import {openTargetFeedback} from '../testSupport/openTargetFeedback';
const i18n=createDesktopI18n('en-US');
const settle=()=>new Promise(resolve=>setTimeout(resolve,30));
let dispose:(()=>void)|undefined;
const id='A'.repeat(43);
const cloud={association_revision:1,enabled:true,approval_state:'revoked' as const,reason_code:'AUTHORIZATION_REVOKED',connection_state:'authorization_required',route:{kind:'gateway' as const,attachment_id:'missing'},route_revision:3,next_attempt_at_unix_ms:Date.now()+30000};
const operation={operation_id:id,expected_route_revision:3,association_revision:1,selection:{kind:'direct' as const},state:'awaiting_confirmation' as const,expires_at_unix_ms:Date.now()+60000};
function button(key:Parameters<typeof i18n.t>[0]) {const found=[...document.querySelectorAll('button')].find(b=>controlText(b)===i18n.t(key));if(!found)throw new Error(key);return found;}
async function openDrawer() {
 document.querySelector<HTMLButtonElement>('[data-runtime-cloud-row]')!.click();
 await settle();
}
async function openRoute() {
 await openDrawer();
 if (!document.querySelector('[role="dialog"] select')) { button('cloudRoute.change').click(); await settle(); }
}
function mount(perform:ReturnType<typeof vi.fn>,enabled=true,envPublicID?:string) {
 vi.stubGlobal('redevenDesktopLauncher',{performAction:perform});
 const changed=vi.fn(),browser=vi.fn(),root=document.createElement('div');document.body.append(root);
 dispose=render(()=><RuntimeCloudConnections runtimeLabel="Studio" targetID="ssh:runtime" binding={{state:'linked',remote_enabled:enabled,cloud_origin:'https://cloud.example',env_public_id:envPublicID,access_point_origin:'https://region.example',local_environment_public_id:'local_studio',cloud:{...cloud,enabled}}} memberships={[]} i18n={i18n} onChanged={changed} openInBrowser={browser}/>,root);
 return {changed,browser};
}
beforeEach(()=>{const entries=new Map<string,string>();Object.defineProperty(window,"localStorage",{configurable:true,value:{getItem:(k:string)=>entries.get(k)??null,setItem:(k:string,v:string)=>entries.set(k,v),removeItem:(k:string)=>entries.delete(k)}});vi.stubGlobal('CSS',{escape:(v:string)=>v});HTMLElement.prototype.scrollIntoView=vi.fn();});
afterEach(()=>{dispose?.();document.body.replaceChildren();vi.unstubAllGlobals();vi.restoreAllMocks();});
it('opens an approved environment without additional workspace sharing controls',async()=>{
 const perform=vi.fn();vi.stubGlobal('redevenDesktopLauncher',{performAction:perform});
 dispose=render(()=><RuntimeCloudConnections runtimeLabel="Studio" targetID="local:runtime" binding={{state:'linked',remote_enabled:true,cloud_id:'cloud',cloud_origin:'https://cloud.example',env_public_id:'env',binding_generation:7,local_environment_public_id:'runtime',cloud:{...cloud,approval_state:'approved'}}} memberships={[]} i18n={i18n} onChanged={()=>{}} openInBrowser={()=>{}}/>,document.body);
 await settle();await openDrawer();
 expect(button('cloudRoute.change')).toBeTruthy();
 expect(document.querySelector('[role="dialog"]')?.textContent).not.toMatch(/Flower workspace access|Share installed plugins/i);
 expect(perform).not.toHaveBeenCalled();
});
it('keeps Cloud management off the card and opens the bound runtime in a side drawer',async()=>{
 const perform=vi.fn();mount(perform);await settle();
 const row=document.querySelector<HTMLButtonElement>('button[data-runtime-cloud-row]');
 expect(row).toBeTruthy();expect(document.body.textContent).not.toContain(i18n.t('cloudRoute.change'));
 row!.click();await settle();
 const dialog=document.querySelector('[role="dialog"]');
 expect(dialog?.closest('[data-floe-dialog-presentation]')?.getAttribute('data-floe-dialog-presentation')).toBe('side-drawer');
 expect(dialog?.getAttribute('data-floe-drawer-side')).toBe('right');
 expect(dialog?.textContent).toContain(i18n.t('cloudRoute.revoked'));
 expect(dialog?.textContent).not.toContain(i18n.t('cloudRoute.manageApproval'));
 expect(perform).not.toHaveBeenCalled();
});
it('explains the Cloud route on hover and keyboard focus without changing it', async () => {
 const perform = vi.fn();
 mount(perform);
 await openDrawer();
 const helpButton = () => document.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.t('cloudRoute.helpLabel')}"]`);
 const tooltip = () => document.querySelector('[role="tooltip"]:not([aria-hidden="true"])');
 const explanation = i18n.t('cloudRoute.explanation');
 expect(helpButton()).toBeTruthy();
 expect(tooltip()).toBeNull();
 helpButton()!.parentElement!.dispatchEvent(new MouseEvent('mouseenter'));
 await vi.waitFor(() => expect(tooltip()?.textContent).toBe(explanation));
 helpButton()!.parentElement!.dispatchEvent(new MouseEvent('mouseleave'));
 await vi.waitFor(() => expect(tooltip()).toBeNull());

 button('cloudRoute.change').click();
 const selection = document.querySelector('select')!;
 const originalRoute = selection.value;
 const help = helpButton()!;
 expect(document.getElementById(help.getAttribute('aria-describedby')!)?.textContent).toBe(explanation);
 help.focus();
 await vi.waitFor(() => expect(tooltip()?.textContent).toBe(explanation));
 help.click();
 expect(selection.value).toBe(originalRoute);
 expect(document.querySelector('[role="listbox"]')).toBeNull();
 expect(perform).not.toHaveBeenCalled();
});
it('keeps recoverable exits for revoked approval and a missing Gateway without inferring authorization',async()=>{
 const perform=vi.fn().mockResolvedValue({ok:true}),f=mount(perform,true,'env_studio');await settle();
 await openDrawer();
 expect(document.body.textContent).toContain(i18n.t('cloudRoute.revoked'));
 expect(document.body.textContent).toContain(i18n.t('cloudRoute.gatewayUnavailable'));
 button('cloudRoute.manageApproval').click();expect(f.browser).toHaveBeenCalledExactlyOnceWith('https://cloud.example/environments/env_studio/access');
 button('cloudRoute.cancelIntent').click();await settle();
 expect(perform).not.toHaveBeenCalled();button('common.cancel').click();
 button('cloudRoute.cancelIntent').click();button('cloudRoute.cancelIntent').click();await settle();
 expect(perform).toHaveBeenCalledWith({kind:'disconnect_cloud_runtime',runtime_target_id:'ssh:runtime'});
});
it('can resume explicit intent after disconnect',async()=>{
 const perform=vi.fn().mockResolvedValue({ok:true});mount(perform,false);await settle();
 await openDrawer();expect(button('environmentAction.connectCloud').disabled).toBe(false);button('environmentAction.connectCloud').click();await settle();
 expect(perform).toHaveBeenCalledWith({kind:'manage_runtime_cloud',runtime_target_id:'ssh:runtime',operation:'retry',expected_association_revision:1});
});
it('requires review before opening approval for a replacement environment', async () => {
 const browser = vi.fn();
 const [environmentID, setEnvironmentID] = createSignal('env_studio');
 dispose = render(() => <RuntimeCloudConnections runtimeLabel="Studio" targetID="ssh:runtime"
  binding={{state:'linked', remote_enabled:true, cloud_origin:'https://cloud.example', env_public_id:environmentID(), cloud}}
  memberships={[]} i18n={i18n} onChanged={() => {}} openInBrowser={browser}/>, document.body);
 await openDrawer();
 setEnvironmentID('env_build');
 expect(button('cloudRoute.manageApproval').disabled).toBe(true);
 button('cloudRoute.manageApproval').click();
 expect(browser).not.toHaveBeenCalled();
 openTargetFeedback(document, i18n.t('interactionContinuity.unavailable'));
 button('interactionContinuity.revalidate').click();
 button('cloudRoute.manageApproval').click();
 expect(browser).toHaveBeenCalledExactlyOnceWith('https://cloud.example/environments/env_build/access');
});
it('queries the original unknown result, confirms once, and never displays a committed cancellation as undone',async()=>{
 window.localStorage.setItem('redeven-cloud-route:' + JSON.stringify(['ssh:runtime','https://cloud.example',null,null,1]),id);
 const perform=vi.fn().mockImplementation(async request=>request.operation==='query'?{ok:true,cloud_route_operation:operation}:request.operation==='commit'?{ok:false,message:'lost response'}:{ok:true,cloud_route_operation:{...operation,state:'committed',committed_route_revision:4}});
 const f=mount(perform);await settle();await openDrawer();
 expect(document.querySelector('select')?.disabled).toBe(true);
 button('cloudRoute.query').click();await settle();button('cloudRoute.confirm').click();await settle();
 expect(document.body.textContent).toContain('lost response');
 button('common.cancel').click();await settle();
 expect(perform.mock.calls.map(([r])=>[r.operation,r.operation_id])).toEqual([['query',id],['commit',id],['cancel',id]]);
 expect(window.localStorage.getItem('redeven-cloud-route:' + JSON.stringify(['ssh:runtime','https://cloud.example',null,null,1]))).toBeNull();expect(f.changed).toHaveBeenCalledOnce();
});
it('does not start a new operation when local storage is corrupt',async()=>{
 window.localStorage.setItem('redeven-cloud-route:' + JSON.stringify(['ssh:runtime','https://cloud.example',null,null,1]),'corrupt');const perform=vi.fn();mount(perform);await settle();
 await openRoute();expect(button('cloudRoute.verify').disabled).toBe(true);expect(perform).not.toHaveBeenCalled();
 button('cloudRoute.reviewCurrent').click();await settle();expect(document.body.textContent).not.toContain(i18n.t('cloudRoute.ready'));
 const current=document.querySelector<HTMLSelectElement>('[role="dialog"] select')!;current.value='direct';current.dispatchEvent(new Event('change',{bubbles:true}));
 expect(button('cloudRoute.verify').disabled).toBe(false);
});
it('recovers an operation persisted by the previous storage contract before admitting another',async()=>{
 window.localStorage.setItem('redeven-cloud-route:ssh:runtime:1',id);
 const perform=vi.fn().mockResolvedValue({ok:true,cloud_route_operation:operation});mount(perform);await settle();
 await openRoute();
 expect(document.body.textContent).not.toContain(i18n.t('cloudRoute.verify'));
 button('cloudRoute.query').click();await settle();
 expect(perform).toHaveBeenCalledWith(expect.objectContaining({operation:'query',operation_id:id}));
});

it('keeps selection after identity replacement and ignores a closed opening completion',async()=>{
 let complete!:(result:unknown)=>void;
 const perform=vi.fn(()=>new Promise(resolve=>{complete=resolve;}));
 vi.stubGlobal('redevenDesktopLauncher',{performAction:perform});
 const [binding,setBinding]=createSignal({state:'linked' as const,remote_enabled:true,cloud_origin:'https://cloud.example',cloud_id:'original',cloud});
 dispose=render(()=><RuntimeCloudConnections runtimeLabel="Studio" targetID="ssh:runtime" binding={binding()} memberships={[]} i18n={i18n} onChanged={()=>{}} openInBrowser={()=>{}}/>,document.body);
 await settle();await openRoute();
 const dialog=document.querySelector('[role="dialog"]')!,select=dialog.querySelector('select')!;
 select.value='direct';select.dispatchEvent(new Event('change',{bubbles:true}));
 button('cloudRoute.verify').click();await settle();
 setBinding({...binding(),cloud_id:'replacement'});await settle();
 expect(document.querySelector('[role="dialog"]')).toBe(dialog);expect(select.value).toBe('direct');
 expect(dialog.textContent).not.toContain(i18n.t('interactionContinuity.revalidate'));
 const feedback = dialog.querySelector<HTMLButtonElement>('[data-floe-status-indicator] button')!;
 expect(feedback.getAttribute('aria-label')).toContain(i18n.t('interactionContinuity.unavailable'));
 document.querySelector<HTMLButtonElement>(`[role="dialog"] button[aria-label="${i18n.t('common.close')}"]`)!.click();await settle();await openRoute();
 complete({ok:true,cloud_route_operation:{...operation,state:'committed'}});await settle();
 expect(document.querySelector('[role="dialog"]')).toBeTruthy();
 expect(document.body.textContent).not.toContain(i18n.t('cloudRoute.ready'));
 const current=document.querySelector<HTMLSelectElement>('[role="dialog"] select')!;current.value='direct';current.dispatchEvent(new Event('change',{bubbles:true}));
 expect(button('cloudRoute.verify').disabled).toBe(false);
});

it('never revives route consent when authority disappears and returns', async () => {
 const perform=vi.fn().mockImplementation(async request=>({ok:true,cloud_route_operation:{...operation,operation_id:request.operation_id}}));
 vi.stubGlobal('redevenDesktopLauncher',{performAction:perform});
 const [available,setAvailable]=createSignal(true);
 dispose=render(()=><RuntimeCloudConnections runtimeLabel="Studio" available={available()} targetID="ssh:runtime" binding={{state:'linked',remote_enabled:true,cloud_origin:'https://cloud.example',cloud}} memberships={[]} i18n={i18n} onChanged={()=>{}} openInBrowser={()=>{}}/>,document.body);
 await settle();await openRoute();
 const select=document.querySelector<HTMLSelectElement>('[role="dialog"] select')!;select.value='direct';select.dispatchEvent(new Event('change',{bubbles:true}));
 button('cloudRoute.verify').click();await settle();expect(button('cloudRoute.confirm').disabled).toBe(false);
 setAvailable(false);await settle();setAvailable(true);await settle();
 expect(button('cloudRoute.confirm').disabled).toBe(true);button('cloudRoute.confirm').click();expect(perform).toHaveBeenCalledTimes(1);
 expect(select.value).toBe('direct');openTargetFeedback(document, i18n.t('interactionContinuity.unavailable'));
 button('interactionContinuity.revalidate').click();await settle();
 expect(document.body.textContent).not.toContain(i18n.t('cloudRoute.ready'));expect(button('cloudRoute.query').disabled).toBe(false);
});

it('selects and commits a Gateway route before Cloud enrollment', async () => {
 const perform=vi.fn(async request=>({ok:true,cloud_route_operation:{operation_id:request.operation_id,expected_route_revision:0,association_revision:0,selection:{kind:'gateway',attachment_id:'local'},state:request.operation==='commit'?'committed':'awaiting_confirmation',expires_at_unix_ms:Date.now()+60000}}));
 vi.stubGlobal('redevenDesktopLauncher',{performAction:perform});
 const changed=vi.fn();
 dispose=render(()=><RuntimeCloudConnections runtimeLabel="Studio" targetID="ssh:runtime" binding={{state:'unbound',remote_enabled:false,route_revision:0}} memberships={[{gateway_id:'gateway',gateway_name:'Office',identity_fingerprint:'key',attachment_id:'local',runtime_public_id:'runtime',phase:'joined',endpoints:[]}]} i18n={i18n} onChanged={changed} openInBrowser={()=>{}}/>,document.body);
 await settle();await openRoute();
 const select=document.querySelector<HTMLSelectElement>('[role="dialog"] select')!;select.value='local';select.dispatchEvent(new Event('change',{bubbles:true}));
 button('cloudRoute.verify').click();await settle();
 expect(perform).toHaveBeenCalledWith(expect.objectContaining({operation:'preflight',expected_route_revision:0,selection:{kind:'gateway',attachment_id:'local'}}));
 button('cloudRoute.confirm').click();await settle();
 expect(perform.mock.calls.map(([request])=>request.operation)).toEqual(['preflight','commit']);expect(changed).toHaveBeenCalledOnce();
});
