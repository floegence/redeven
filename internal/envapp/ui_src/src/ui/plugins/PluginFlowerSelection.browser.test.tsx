import '../../index.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { createPluginConfirmationQueue, PluginConfirmationDialog } from './PluginConfirmationQueue';

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../services/sessionHTTP', () => ({ fetchSessionJSON: api }));
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY); vi.resetAllMocks(); });

it('shows scope and confirms only the chosen conversation on a narrow screen; dismissal does not prepare a grant', async () => {
  await page.viewport(375, 620);
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US');
  const writes: unknown[] = [];
  let offline = true;
  let confirmOffline = true;
  const cursors: string[] = [];
  api.mockImplementation(async (url: string, req: RequestInit) => {
    if (req.method === 'PUT') { writes.push(JSON.parse(String(req.body))); if (confirmOffline) { confirmOffline = false; throw new Error('rpc_137 timed out'); } return {reviewed: true}; }
    if (offline) { offline = false; throw new TypeError('Failed to fetch'); }
    const params = new URL(url, location.href).searchParams;
    const cursor = params.get('cursor') ?? '';
    cursors.push(cursor);
    if (cursor) throw Object.assign(new Error('stale cursor'), {status:409});
    return params.get('query') ? {items:[{id:'weekly',title:'Weekly notes'}]} : {items:Array.from({length:30},(_,i)=>({id:`t${i}`, title:`Conversation ${i}`})), next_cursor:'old-page'};
  });
  const queue = createPluginConfirmationQueue();
  const ask = queue.createHandler({pluginID:'example',displayName:'Notes',pluginInstanceID:'install',surfaceID:'surface',canConfirm:()=>true});
  const pick = () => Promise.resolve(ask({requestId:'review',method:'agent.conversation.pick',requestHash:'hash',planHash:'plan',confirmationTokenId:'token',signal:new AbortController().signal,params:{binding_id:'bound',request_id:'pick',access:'read'}}));
  const cancel = pick();
  const root = document.createElement('div');document.body.append(root);
  dispose=render(()=><I18nProvider><FloeProvider><PluginConfirmationDialog queue={queue}/></FloeProvider></I18nProvider>,root);
  const confirm = page.getByRole('button',{name:'Confirm',exact:true});
  await expect.element(confirm).toBeDisabled();
  await expect.element(page.getByRole('alert')).toHaveTextContent('Conversations could not be loaded.');
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await page.getByRole('button',{name:'Load more',exact:true}).click();
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  expect(cursors).toEqual(['', 'old-page', '']);
  expect(writes).toEqual([]);
  await page.getByRole('radio',{name:'Conversation 29',exact:true}).click();
  const rect = confirm.element().getBoundingClientRect();expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();expect(await cancel).toEqual({confirmed:false,dismissed:true});expect(writes).toEqual([]);
  const allow = pick();await page.getByRole('searchbox').fill('weekly');await page.getByRole('radio',{name:'Weekly notes'}).click();await confirm.click();
  await expect.element(page.getByRole('alert')).toHaveTextContent('Could not confirm your selection. No new access was granted.');
  await expect.element(page.getByRole('radio',{name:'Weekly notes'})).toBeChecked();
  expect(writes).toHaveLength(1);
  await confirm.click();
  const selection = {installation:'install',binding_id:'bound',request_hash:'hash',request_id:'pick',access:'read',thread_id:'weekly'};
  expect(await allow).toEqual({confirmed:true});expect(writes).toEqual([selection,selection]);
});
