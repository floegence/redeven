// @vitest-environment jsdom
import { render } from 'solid-js/web';
import type { JSX } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import PluginFlowerComputerManager from './PluginFlowerComputerManager';

const api = vi.hoisted(() => vi.fn());
vi.mock('../services/sessionHTTP', () => ({ fetchSessionJSON: api }));
vi.mock('../i18n', () => ({ useI18n: () => ({ locale: () => 'en-US', t: (key: string) => key, tn: (key: string) => key }) }));
vi.mock('../../../../../flower_ui/src/FlowerComputerConnections', () => ({ FlowerComputerConnections: () => <div /> }));
vi.mock('@floegence/floe-webapp-core/ui', () => ({
  Button: (props: {children: JSX.Element; disabled?: boolean; onClick: () => void}) => <button disabled={props.disabled} onClick={props.onClick}>{props.children}</button>,
  Select: (props: {value: string}) => <output>{props.value}</output>,
}));
let dispose: (() => void) | undefined;
afterEach(() => {dispose?.();document.body.replaceChildren();vi.clearAllMocks();});

it('keeps target proposals read-only until explicit confirmation in the authenticated parent', async () => {
  const continued=vi.fn(async()=>{});
  api.mockImplementation(async (_path:string, request:RequestInit)=>{
    const input=JSON.parse(request.body as string);
    if(input.operation==='candidates.list') return {candidates:[{candidate_ref:'requested',target_id:'target',display_name:'Device console'}]};
    if(input.operation==='candidate.select') return {id:'target'};
    throw new Error(input.operation);
  });
  dispose=render(()=><PluginFlowerComputerManager scope={{installation:'installed',binding_id:'binding',conversation_id:'conversation'}} threadID="canonical" fullAccess={false} title="Assistant" signal={new AbortController().signal} proposal={{candidate_ref:'requested'}} onContinue={continued}/>,document.body);
  await vi.waitFor(()=>expect(document.querySelector('button')?.disabled).toBe(false));
  expect(api).toHaveBeenCalledTimes(1);
  expect(continued).not.toHaveBeenCalled();
  document.querySelector('button')!.click();
  await vi.waitFor(()=>expect(continued).toHaveBeenCalledOnce());
  expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({installation:'installed',binding_id:'binding',conversation_id:'conversation',operation:'candidate.select',candidate_ref:'requested'});
});
