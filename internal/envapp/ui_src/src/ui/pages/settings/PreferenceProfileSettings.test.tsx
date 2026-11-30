// @vitest-environment jsdom
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { PreferenceProfileSettings } from './PreferenceProfileSettings';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../services/sessionHTTP', () => ({ fetchSessionJSON:request }));
vi.mock('../../i18n', () => ({ useI18n:() => ({t:(key:string) => key,locale:() => 'en-US'}) }));
vi.mock('./SettingsPrimitives', () => ({ SettingsList:(props:any) => props.children, SettingsSection:(props:any) => props.children, SettingRow:(props:any) => <div>{props.title}{props.control}</div> }));
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); request.mockReset(); });

function button(label:string) {
  const found = [...document.querySelectorAll('button')].find(node => node.textContent?.trim() === label);
  expect(found).toBeDefined();
  return found!;
}

it('presents the verified identity before the host confirms a preference link', async () => {
  let linked = false;
  const calls:string[] = [];
  request.mockImplementation(async (_path, options) => {
    if (!options.body) return {host:true,links:linked ? [{id:'key',revision:'rev',label:'verified member'}] : []};
    const body = JSON.parse(options.body);
    calls.push(body.action);
    if (body.action === 'review') return {member:'verified member'};
    if (body.action === 'approve') {expect(body.code).toBe('code'); linked = true;}
    if (body.action === 'unlink') {expect(body).toEqual({action:'unlink',id:'key',revision:'rev'}); linked=false;}
    return {};
  });
  dispose = render(() => <PreferenceProfileSettings />, document.body);
  await vi.waitFor(() => expect(document.querySelector('input')).not.toBeNull());
  const input = document.querySelector('input')!;
  input.value='code'; input.dispatchEvent(new Event('input',{bubbles:true}));
  button('profileLink.review').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('verified member'));
  expect(calls).toEqual(['review']);
  button('profileLink.approve').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('profileLink.unlink'));
  button('profileLink.unlink').click();
  await vi.waitFor(() => expect(document.body.textContent).not.toContain('profileLink.unlink'));
  expect(calls).toEqual(['review','approve','unlink']);
});
