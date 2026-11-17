import { createComponent, createEffect, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { MCPContentDialog } from '../../plugin_flower_ui/MCPContentDialog';
import type { PluginFlowerTransport } from '../host/pluginFlowerSurfaceAdapter';

vi.mock('@floegence/floe-webapp-core/ui', () => ({
 Dialog: (props: { children: JSX.Element; footer: JSX.Element }) => [props.children, props.footer],
 Select: (props: { value: string; ariaLabel: string; options: { value: string; label: string; disabled?: boolean }[]; onOptionSelect: (value: { value: string }) => void }) => {
  const select = document.createElement('select'); select.setAttribute('aria-label', props.ariaLabel);
  createEffect(() => { select.replaceChildren(...props.options.map(item => { const option = document.createElement('option'); option.value=item.value; option.textContent=item.label; option.disabled=!!item.disabled; return option; })); select.value=props.value; });
  select.onchange=()=>props.onOptionSelect({value:select.value}); return select;
 },
}));
let dispose: (() => void) | undefined;
afterEach(() => {dispose?.(); document.body.replaceChildren(); vi.restoreAllMocks();});
const button = (name: string) => [...document.querySelectorAll('button')].find(item=>item.textContent===name)!;
const select = (label: string, value: string) => { const element=document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; element.value=value; element.dispatchEvent(new Event('change',{bubbles:true})); };

it('requires template parameters and adds selected MCP content without sending or granting', async () => {
 const inserted=vi.fn();
 const request=vi.fn(async (_effect:string, operation:string, input: {request?: {operation:string;arguments?:unknown}}) => {
  if(operation==='mcp.connections')return [{slot:'board',name:'Board',resources:true,prompts:true,available:true}];
  switch(input.request?.operation){
   case 'resources/list':return {resources:[]};
   case 'resources/templates/list':return {resourceTemplates:[{name:'Register',uriTemplate:'device://board/{register}',parameters:['register']}]};
   case 'resources/read':expect(input.request.arguments).toEqual({register:'status'});return {contents:[{uri:'device://board/status',text:'21 C'}]};
   default:throw new Error(operation);
  }
 });
 dispose=render(()=>createComponent(MCPContentDialog,{transport:{request} as unknown as PluginFlowerTransport,t:key=>key,onClose:vi.fn(),onInsert:inserted}),document.body);
 await vi.waitFor(()=>expect(document.querySelectorAll('option')).toHaveLength(4));
 select('uiCopy.pluginFlower.resources','device://board/{register}');
 await vi.waitFor(()=>expect(document.querySelector('input')).not.toBeNull());
 expect(button('uiCopy.pluginFlower.preview').disabled).toBe(true);
 const input=document.querySelector('input')!;input.value='status';input.dispatchEvent(new Event('input',{bubbles:true}));
 button('uiCopy.pluginFlower.preview').click();
 await vi.waitFor(()=>expect(document.querySelector('pre')?.textContent).toContain('21 C'));
 expect(inserted).not.toHaveBeenCalled();button('uiCopy.pluginFlower.insertContext').click();
 expect(inserted.mock.calls[0]?.[0].content).toContain('21 C');
 expect(request.mock.calls.every(call=>call[1]==='mcp.connections' ? call[0]==='read' : call[1]==='mcp.content' && call[0]==='execute')).toBe(true);
});
