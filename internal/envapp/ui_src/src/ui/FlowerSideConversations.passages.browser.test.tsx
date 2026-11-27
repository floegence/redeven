import '../index.css';
import './flower-feature.css';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { TestFlowerSurface, adapter, liveBootstrap, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { GlobalFlowerContextMenu } from '../../../../flower_ui/src/GlobalFlowerContextMenu';
import { DEFAULT_FLOWER_SURFACE_COPY as labels } from '../../../../flower_ui/src/copy';
import type { SideConversationAdapter } from '../../../../flower_ui/src/sideConversation';
import { createFlowerSideConversations } from '../../../../flower_ui/src/FlowerSideConversations';

it('preserves the frozen first turn until a rejection identifies its passage or forbids creation', async () => {
  const failure = (status: number, code: string, index?: number) => Object.assign(new Error('Start failed'), {status, code, data:{passage_index:index}});
  const start = vi.fn<SideConversationAdapter['start']>();
  const host = {...adapter(), sideConversations:{start, list:async()=>({threads:[]}), open:vi.fn(), send:vi.fn(), stop:vi.fn(), remove:vi.fn(), deleteFamily:vi.fn(), reviewDeletion:vi.fn()}};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent:()=>'parent', parentModel:()=>'model', canCreate:()=>true, adapter:()=>host, copy:()=>labels});
    panel.openDraft({itemID:'item', source:'Amber lighthouse.', text:'Amber', label:'Passage'});
    return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  const field = root.querySelector('textarea')!;
  field.value='Keep this question'; field.dispatchEvent(new Event('input',{bubbles:true}));
  const submit = root.querySelector<HTMLButtonElement>('.flower-side-compose-actions button:last-child')!;
  async function rejectWith(error: Error) {
    start.mockRejectedValueOnce(error);
    const before = start.mock.calls.length;
    await userEvent.click(submit);
    await waitFor(()=>start.mock.calls.length === before+1 && !!root.querySelector('[role="alert"]'));
    return start.mock.calls[before]![1];
  }
  const first = await rejectWith(failure(409,'SIDE_PASSAGE_CHANGED',1));
  expect(field.readOnly).toBe(true);
  for (const error of [failure(409,'SIDE_PASSAGE_CHANGED'),failure(500,'SIDE_PASSAGE_CHANGED',0),failure(503,'SIDE_CREATION_DISABLED')]) {
    expect(await rejectWith(error)).toBe(first);
    expect(field.readOnly).toBe(true);
  }
  expect(await rejectWith(failure(409,'SIDE_PASSAGE_CHANGED',0))).toBe(first);
  expect(field.readOnly).toBe(false);
  expect(submit.disabled).toBe(true);
  const keep = [...root.querySelectorAll('button')].find(b=>b.textContent?.trim()===labels.threadList.sideKeep)!;
  await userEvent.click(keep);
  const revised = await rejectWith(failure(403,'SIDE_CREATION_DISABLED'));
  expect(revised.client_request_id).not.toBe(first.client_request_id);
  expect(revised.passages[0]?.reuse_snapshot).toBe(true);
  expect(field.readOnly).toBe(false);
});

it('opens a text-only ordinary Ask and freezes repeated quotes for the exact child continuation', async () => {
  await page.viewport(1100, 820);
  const child = thread({ thread_id: 'private-child', messages: [{ id: 'answer', turn_id: 'turn-a', role: 'assistant',
    content: 'First paragraph.\n\nSecond paragraph.', status: 'complete', created_at_ms: 1,
    references: [{reference_id:'evidence', kind:'text', label:'Evidence', text:'Separate reference'}] }] });
  const ask = vi.fn(), generic = vi.fn(), start = vi.fn();
  const send = vi.fn<SideConversationAdapter['send']>().mockRejectedValueOnce(new Error('Missing receipt')).mockResolvedValue(undefined);
  const api: SideConversationAdapter = { list: async () => ({threads:[child]}), open: async () => liveBootstrap(child,1),
    async *connect(_parent, _child, signal) {
      yield {schema_version:3, kind:'ready', baseline_complete:true, observer_id:'child-observer'};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once:true}));
    }, send, start, stop:vi.fn(), remove:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn() };
  const parent = thread({thread_id:'ordinary-parent', persistent_side_threads:'create'});
  const base = adapter(), parentSend = vi.fn(base.launchTurn);
  const host = {...base, listThreads:async()=>[parent], loadThread:async()=>liveBootstrap(parent), launchTurn:parentSend, sideConversations:api};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => <GlobalFlowerContextMenu label="Ask Flower" askSelection={ask} prepare={()=>generic} onError={e=>{throw e;}}
    editingLabels={{undo:'Undo',redo:'Redo',cut:'Cut',copy:'Copy',paste:'Paste',selectAll:'Select all',openLink:'Open link',copyLink:'Copy link'}}>
    <TestFlowerSurface adapter={host} notify={vi.fn()} focusThreadRequest={{request_id:'select-parent',thread_id:parent.thread_id}}/>
  </GlobalFlowerContextMenu>, root);
  onTestFinished(()=>{dispose();root.remove();});
  const button = (selector:string, label:string) => [...document.querySelectorAll<HTMLButtonElement>(selector)].find(el=>el.textContent?.trim()===label);
  const openChild = async () => {
    await userEvent.click(root.querySelector('.flower-side-trigger')!);
    await waitFor(()=>!!root.querySelector('.flower-side-row'));
    await userEvent.click(root.querySelector('.flower-side-row')!);
    await waitFor(()=>root.querySelectorAll('.flower-side-message p').length===2);
  };
  await waitFor(()=>!!root.querySelector('.flower-side-trigger'));
  const parentComposer = () => root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  parentComposer().value='Keep this parent draft';parentComposer().dispatchEvent(new Event('input',{bubbles:true}));
  await openChild();
  function select(from:Element,to:Element) {
    const range=document.createRange();range.setStart(from,0);range.setEnd(to,to.childNodes.length);
    const selection=window.getSelection()!;selection.removeAllRanges();selection.addRange(range);
    from.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:60,clientY:90}));
  }
  const menuItem = (name:string) => button('[role="menuitem"]',name);
  const paragraphs = root.querySelectorAll('.flower-side-message p');
  select(paragraphs[0]!,root.querySelector('.flower-side-message blockquote')!);
  expect(menuItem(labels.threadList.quoteHere)).toBeUndefined();
  expect(menuItem('Ask Flower')).toBeUndefined();
  await userEvent.keyboard('{Escape}');
  select(paragraphs[0]!,paragraphs[1]!);
  expect(menuItem(labels.threadList.askInSide)).toBeUndefined();
  await userEvent.click(menuItem(labels.threadList.askInNew)!);
  expect(ask.mock.calls).toEqual([[{text:'First paragraph.\n\nSecond paragraph.', label:labels.threadList.quotedText,title:labels.threadList.askInNew,x:60,y:90}]]);
  for (const comment of ['Keep one.', '  Keep two.\n']) {
    select(paragraphs[0]!,paragraphs[0]!);
    await userEvent.click(menuItem(labels.threadList.quoteHere)!);
    const field = document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!;
    field.value=comment;field.dispatchEvent(new Event('input',{bubbles:true}));
    await userEvent.click(button('[role="dialog"] button',labels.threadList.addToDraft)!);
    await waitFor(()=>!document.querySelector('[role="dialog"]'));
  }
  expect(send).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled(); expect(generic).not.toHaveBeenCalled();
  const submit = () => root.querySelector<HTMLButtonElement>('.flower-side-compose-actions button:last-child')!;
  await userEvent.click(submit());
  await waitFor(()=>root.querySelector('.flower-side-notice[role="alert"]')?.textContent?.includes('Missing receipt')===true);
  await userEvent.click(root.querySelector('.flower-side-conversation header button')!);
  await openChild();
  await userEvent.click(submit());
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(send.mock.calls[0]!.slice(0,2)).toEqual(['ordinary-parent','private-child']);
  expect(send.mock.calls[0]![2].input).toMatchObject({text:'Quoted passage 1: Keep one.\n\nQuoted passage 2:   Keep two.\n',
    context_action:{context:[1,2].map(n=>({kind:'reference_snapshot',reference_snapshot:{kind:'text',label:`Quoted passage ${n}`,text:'First paragraph.'}}))}});
  expect(parentSend).not.toHaveBeenCalled();
  expect(parentComposer().value).toBe('Keep this parent draft');
  expect(root.querySelectorAll('.flower-composer .flower-composer-reference-chip')).toHaveLength(0);
});

it('pages only the selected child and acknowledges its presented terminal tail', async () => {
  const read = vi.fn(async (_parent:string,_child:string,revision:number) => revision);
  const child = thread({thread_id:'side-child'});
  const open = vi.fn<SideConversationAdapter['open']>(async (_p,_c,input) => {
    const early = input.direction === 'before', id = early ? 'earlier' : 'latest';
    const window = {first_item_id:id,last_item_id:id,has_before:!early,has_after:early};
    const next = thread({...child, messages:[{id,turn_id:'turn',role:'assistant',content:id,status:'complete',created_at_ms:1}],
      history_window:window, read_status:{is_unread:true,snapshot:{activity_revision:7},read_state:{last_seen_activity_revision:0}}});
    const view=liveBootstrap(next,1);return {...view,current:{...view.current,window}};
  });
  const api = {open,markRead:read,list:async()=>({threads:[child]}),async *connect(_p:string,_c:string,signal:AbortSignal){
    yield {schema_version:3 as const,kind:'ready' as const,baseline_complete:true,observer_id:'obs'};
    if(!signal.aborted) await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
  },start:vi.fn(),send:vi.fn(),stop:vi.fn(),remove:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const host={...adapter(),sideConversations:api};const root=document.createElement('div');document.body.append(root);
  const cover = document.createElement('div');
  Object.assign(cover.style,{position:'fixed',inset:'0',zIndex:'9999'});
  document.body.append(cover);
  const dispose=render(()=>{const panel=createFlowerSideConversations({parent:()=>'p',parentModel:()=>'m',canCreate:()=>true,adapter:()=>host,copy:()=>labels});panel.openList(root);return panel.body();},root);
  onTestFinished(()=>{dispose();root.remove();cover.remove();});
  await waitFor(()=>!!root.querySelector('.flower-side-row'));root.querySelector<HTMLButtonElement>('.flower-side-row')!.click();
  await waitFor(()=>root.querySelector('.flower-side-message p')?.textContent==='latest');
  const button=(name:string)=>[...root.querySelectorAll('button')].find(b=>b.ariaLabel===name||b.textContent===name);
  const draft=root.querySelector('textarea')!;draft.value='Unsent';draft.dispatchEvent(new Event('input',{bubbles:true}));
  expect(button(labels.chat.history.older)).toBeDefined();
  await new Promise(resolve=>setTimeout(resolve,150));expect(read).not.toHaveBeenCalled();
  button(labels.chat.history.older)!.click();
  await waitFor(()=>root.querySelector('.flower-side-message p')?.textContent==='earlier');
  cover.remove();
  expect(open.mock.calls.at(-1)?.slice(0,2)).toEqual(['p','side-child']);
  expect(open.mock.calls.at(-1)?.[2]).toMatchObject({direction:'before',anchor_id:'latest'});
  await new Promise(resolve=>setTimeout(resolve,150));expect(read).not.toHaveBeenCalled();
  await userEvent.click(button(labels.chat.history.newer)!);
  await waitFor(()=>root.querySelector('.flower-side-message p')?.textContent==='latest');
  expect(open.mock.calls.at(-1)?.[2]).toMatchObject({direction:'after',anchor_id:'earlier'});
  await waitFor(()=>read.mock.calls.length>0);
  expect(read.mock.calls).toEqual([['p','side-child',7]]);
  expect(draft.value).toBe('Unsent');expect(api.send).not.toHaveBeenCalled();
});
