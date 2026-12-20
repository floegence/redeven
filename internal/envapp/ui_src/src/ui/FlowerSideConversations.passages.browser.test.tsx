import { expectFlowerColumn } from './flowerConversationLayout.test-support';
import '../index.css';
import './flower-feature.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createI18nHelpers } from './i18n/createI18n';
import { loadEnvAppDictionary, type EnvAppTranslationKey } from './i18n/locales';
import { checkFlowerComputationOwnership, TestFlowerSurface, adapter, deferred, liveBootstrap, openThreadStatus, renderSurfaceWithAdapterProps, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { GlobalFlowerContextMenu } from '../../../../flower_ui/src/GlobalFlowerContextMenu';
import { DEFAULT_FLOWER_SURFACE_COPY as labels } from '../../../../flower_ui/src/copy';
import { sideConversationAdapter, type SideConversationAdapter } from '../../../../flower_ui/src/sideConversation';
import { createFlowerSideConversations } from '../../../../flower_ui/src/FlowerSideConversations';
import { readingRoot, type ReadingNode, type ReadingPage } from '../../../../flower_ui/src/flowerReadingDocument';
import { fixtureChunk, liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import type { FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';

beforeEach(checkFlowerComputationOwnership);

const reader = () => ({page:vi.fn<ReturnType<SideConversationAdapter['reading']>['page']>(), locate:vi.fn(), details:vi.fn(), loadHistoryBody:vi.fn()});
const motion = commands as unknown as {emulateMediaPreferences: (value:{reducedMotion?:'reduce'|'no-preference'}) => Promise<void>};
afterEach(async () => { await motion.emulateMediaPreferences({reducedMotion:'no-preference'}); });
const messageNode = (id:string, text:string):ReadingNode => ({key:{kind:'item', id}, revision:1, created_at:new Date(1).toISOString(), turn_id:'turn-a', run_id:'run-a', item:{kind:'assistant',canonical_ordinal:2,final:true,text}});
function published(child:ReturnType<typeof thread>, nodes:readonly ReadingNode[], next?:ReadingPage['next']) {
  const page:ReadingPage = {thread_id:child.thread_id, parent:readingRoot, generation:1,leaf_id:'leaf-1',nodes,next};
  const base = liveBootstrap({...child,messages:[]},1);
  return {...base,current:{...base.current, window:{has_before:false,has_after:false,leaf_id:page.leaf_id,reading_generation:1,reading_page:page}}};
}

it('offers only destination-specific Ask actions inside the conversation', async () => {
  await page.viewport(1280, 900);
  const parent = thread({ messages: [], persistent_side_threads: 'create' });
  const markdown = 'Read the harbor marker.\n\n| Place | Chart | Service |\n| --- | --- | --- |\n| North pier | [Chart](https://example.org/chart) | [Local map](https://example.org/service) |';
  const publishedBody = publishedTranscript(parent, [messageNode('reply', markdown)], 0);
  const side = { reading: reader, list: async () => ({ threads: [] }), start: vi.fn(), open: vi.fn(), send: vi.fn(),
    stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn() };
  const other = thread({ thread_id: 'other-thread', title: 'Other harbor' });
  const messageLink = { matches: (href: string) => href === 'https://example.org/service', open: vi.fn(async () => {}), openLabel: 'Open service', copyLabel: 'Copy service link' };
  const host = { ...adapter(), ...publishedBody, messageLink, sideConversations: side, listThreads: async () => [parent, other] };
  const prepare = vi.fn(() => vi.fn()), ask = vi.fn();
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => <GlobalFlowerContextMenu label="Ask Redi" askSelection={ask} prepare={prepare}
    editingLabels={{ undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select all', openLink: 'Open link', copyLink: 'Copy link' }} onError={error => { throw error; }}>
    <TestFlowerSurface adapter={host} notify={vi.fn()} focusThreadRequest={{ request_id: 'menu', thread_id: parent.thread_id }} />
  </GlobalFlowerContextMenu>, root);
  onTestFinished(() => { dispose(); root.remove(); document.getSelection()?.removeAllRanges(); });
  const body = await page.getByText('Read the harbor marker.', { exact: true }).findElement();
  for (const [label, open, copy] of [['Chart', 'Open link', 'Copy link'], ['Local map', 'Open service', 'Copy service link']]) {
    const link = await page.getByRole('link', {name: label}).findElement() as HTMLElement;
    await userEvent.click(link, {button: 'right'});
    for (const name of [open, copy, labels.threadList.askInNew, labels.threadList.askInSide]) {
      expect(page.getByRole('menuitem', {name, exact: true}).query()).toBeTruthy();
    }
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(link);
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    await page.getByRole('menuitem', {name: labels.threadList.askInNew}).click();
    expect(ask.mock.lastCall?.[0].context).toMatchObject([{ kind: 'thread_reference', thread: { thread_id: parent.thread_id } }]);
  }
  const cell = await page.getByText('North pier', {exact: true}).findElement();
  await userEvent.click(cell, {button: 'right'});
  expect(page.getByRole('menuitem', {name: labels.threadList.askInSide}).query()).toBeTruthy();
  await userEvent.keyboard('{Escape}');
  await userEvent.click(body, { button: 'right' });
  await expect.element(page.getByRole('menu')).toBeVisible();
  expect(page.getByRole('menuitem', { name: labels.threadList.askInNew }).query()).toBeTruthy();
  expect(page.getByRole('menuitem', { name: labels.threadList.askInSide }).query()).toBeTruthy();
  expect(document.querySelector('[data-context-action-id="assistant.ask.flower"]')).toBeNull();
  await userEvent.keyboard('{Escape}');
  const composer = root.querySelector<HTMLTextAreaElement>('textarea')!;
  await userEvent.click(composer, { button: 'right' });
  expect(prepare).not.toHaveBeenCalled();
  const viewport = body.closest<HTMLElement>('[tabindex="0"]')!;
  const openBackground = () => viewport.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 75 }));
  openBackground();
  await expect.element(page.getByRole('menuitem', { name: labels.threadList.askInNew })).toBeVisible();
  expect(page.getByRole('menuitem', { name: labels.threadList.quoteHere }).query()).toBeNull();
  await page.getByRole('menuitem', { name: labels.threadList.askInNew }).click();
  expect(ask.mock.lastCall?.[0].context).toMatchObject([{ kind: 'thread_reference', thread: { thread_id: parent.thread_id } }]);
  openBackground();
  await page.getByRole('menuitem', { name: labels.threadList.askInSide }).click();
  await expect.element(page.elementLocator(root.querySelector('.flower-side-compose textarea')!)).toBeVisible();
  expect(root.querySelector('.flower-side-conversation .flower-composer[data-flower-bottom-mode="chat"] .flower-composer-footer .flower-composer-submit')).toBeTruthy();
  expect(root.querySelector('.flower-side-compose blockquote')).toBeNull();
  const privateTranscript = root.querySelector<HTMLElement>('.flower-side-transcript')!;
  await userEvent.click(privateTranscript, {button: 'right'});
  await page.getByRole('menuitem', {name: labels.threadList.askInNew}).click();
  expect(ask.mock.lastCall?.[0].context).toEqual([]);
  await userEvent.click(privateTranscript, {button: 'right'});
  await page.getByRole('menuitem', {name: labels.threadList.askInSide}).click();
  expect(document.activeElement).toBe(root.querySelector('.flower-side-compose textarea'));
  expect(side.start).not.toHaveBeenCalled();
  await userEvent.click(root.querySelector('.flower-side-close')!);
  await waitFor(() => Boolean(root.querySelector(`[data-thread-id="${other.thread_id}"] button`)));
  const otherRow = root.querySelector(`[data-thread-id="${other.thread_id}"]`)!;
  await userEvent.click(otherRow.querySelector('button')!, { button: 'right' });
  await page.getByRole('menuitem', { name: labels.threadList.askInNew }).click();
  expect(ask.mock.lastCall?.[0].context).toMatchObject([{ kind: 'thread_reference', thread: { thread_id: other.thread_id, title: other.title } }]);
  expect(root.querySelector('[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id')).toBe(parent.thread_id);
  const range = document.createRange(); range.selectNodeContents(body);
  const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  await userEvent.click(body, { button: 'right' });
  for (const name of [labels.threadList.quoteHere, labels.threadList.askInNew, labels.threadList.askInSide]) {
    await expect.element(page.getByRole('menuitem', { name, exact: true })).toBeVisible();
  }
  await page.getByRole('menuitem', { name: labels.threadList.askInNew }).click();
  expect(ask.mock.lastCall?.[0].context).toEqual([
    { kind: 'text_snapshot', content: 'Read the harbor marker.', title: labels.threadList.quotedText },
    { kind: 'thread_reference', thread: expect.objectContaining({ thread_id: parent.thread_id, title: parent.title }) },
  ]);
  expect(prepare).not.toHaveBeenCalled();
  expect(side.start).not.toHaveBeenCalled();
});

it('preserves the frozen first turn until a definitive rejection allows revision', async () => {
  const failure = (status: number, code: string, index?: number) => Object.assign(new Error('Start failed'), {status, code, data:{passage_index:index}});
  const start = vi.fn<SideConversationAdapter['start']>();
  const host = {...adapter(), sideConversations:{start, reading:reader, list:async()=>({threads:[]}), open:vi.fn(), send:vi.fn(), stop:vi.fn(), remove:vi.fn(), deleteFamily:vi.fn(), reviewDeletion:vi.fn()}};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent:()=>'parent', parentModel:()=>'model', canCreate:()=>true, adapter:()=>host, copy:()=>labels});
    panel.openDraft({itemID:'item', sourceSHA256:'a'.repeat(64), text:'Amber', label:'Passage'});
    return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  const field = root.querySelector('textarea')!;
  field.value='Keep this question'; field.dispatchEvent(new Event('input',{bubbles:true}));
  const submit = root.querySelector<HTMLButtonElement>('.flower-side-compose-actions button:last-child')!;
  async function rejectWith(error: Error) {
    start.mockRejectedValueOnce(error);
    const before = start.mock.calls.length;
    const retry = [...root.querySelectorAll<HTMLButtonElement>('.flower-side-failure .flower-failure-retry')]
      .find(button => button.textContent?.trim() === labels.chat.retrySend);
    await userEvent.click(retry ?? submit);
    await waitFor(()=>start.mock.calls.length === before+1 && !!root.querySelector('[role="alert"]'));
    return start.mock.calls[before]![1];
  }
  const first = await rejectWith(failure(409,'SIDE_PASSAGE_CHANGED',1));
  expect(field.readOnly).toBe(false);
  expect(field.value).toBe('');
  for (const error of [failure(409,'SIDE_PASSAGE_CHANGED'),failure(500,'SIDE_PASSAGE_CHANGED',0),failure(503,'SIDE_CREATION_DISABLED')]) {
    expect(await rejectWith(error)).toBe(first);
    expect(field.readOnly).toBe(false);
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
  const blocked = await rejectWith(failure(409,'SIDE_WORKING_FILES_NOT_PREPARED'));
  expect(field.value).toBe('Keep this question');
  expect(root.textContent).toContain(labels.threadList.sideFilesRejected);
  expect(field.readOnly).toBe(false);
  field.value = 'Revised after copy failure'; field.dispatchEvent(new Event('input',{bubbles:true}));
  const retried = await rejectWith(failure(500,'SIDE_WORKING_FILES_NOT_PREPARED'));
  expect(retried.client_request_id).not.toBe(blocked.client_request_id);
  expect(retried.question).toBe('Revised after copy failure');
  expect(field.value).toBe('');
  expect(field.readOnly).toBe(false);
});

it('restores a busy copy draft and sends only the explicitly selected workspace mode', async () => {
  await page.viewport(1280, 800);
  await motion.emulateMediaPreferences({reducedMotion:'reduce'});
  const locale = 'zh-CN';
  const helpers = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const copy = createLocalizedFlowerSurfaceCopy({locale, t: (key, params) => helpers.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => helpers.tn(key as EnvAppTranslationKey, count, params)});
  const parent = thread({thread_id:'parent', persistent_side_threads:'create', side_context_only:true, messages:[], status:'running', active_run_id:'run'});
  const busy = Object.assign(new Error('Parent workspace busy'), {status:409, code:'SIDE_PARENT_WORKSPACE_BUSY'});
  const start = vi.fn<SideConversationAdapter['start']>().mockRejectedValue(busy);
  const side = {start, reading:reader, list:async()=>({threads:[]}), open:vi.fn(), send:vi.fn(), stop:vi.fn(), remove:vi.fn(), deleteFamily:vi.fn(), reviewDeletion:vi.fn()};
  const host = {...adapter(),listThreads:async()=>[parent],loadThread:async()=>liveBootstrap(parent),sideConversations:side};
  const root = document.createElement('div'); document.body.append(root);
  root.style.height = '100vh';
  const dispose = render(() => <TestFlowerSurface adapter={host} copy={copy} notify={vi.fn()} focusThreadRequest={{request_id:'busy',thread_id:parent.thread_id}}/>, root);
  onTestFinished(() => {dispose();root.remove();});
  await openThreadStatus(root);
  await userEvent.click(root.querySelector('.flower-status-card button[aria-label="'+copy.threadList.newSideChat+'"]')!);
  const field = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  const submit = () => root.querySelector<HTMLButtonElement>('.flower-side-compose-actions .flower-composer-submit')!;
  const check = page.getByRole('checkbox', {name:copy.threadList.sideCopyFiles});
  await expect.element(check).not.toBeChecked();
  await userEvent.click(root.querySelector('.flower-side-copy-files label')!);
  await expect.element(check).toBeChecked();
  await userEvent.fill(field, '终端现在输出了什么？');
  await userEvent.click(submit());
  const notice = () => root.querySelector<HTMLElement>('.flower-side-workspace-busy');
  await waitFor(() => !!notice() && !submit().disabled);
  await expect.element(check).toBeChecked();
  expect(start.mock.calls[0]![1].context_only).toBeUndefined();
  expect(start.mock.calls[0]![1].client_request_id).toMatch(/^side1-/);
  expect(field.value).toBe('终端现在输出了什么？');
  expect(notice()?.textContent).toContain(copy.threadList.sideWorkspaceBusy);
  expect(root.textContent).not.toContain(copy.chat.sendUnknownDescription);
  expect(submit().getAttribute('aria-label')).toBe(copy.chat.send);
  expect(notice()!.scrollWidth).toBeLessThanOrEqual(notice()!.clientWidth + 1);
  await page.screenshot({path:'__screenshots__/side-workspace-busy-zh.png'});
  await page.getByRole('button',{name:copy.threadList.sideViewTasks}).click();
  await waitFor(() => root.querySelector('.flower-thread-status-toggle')?.getAttribute('aria-expanded') === 'true');
  await userEvent.fill(field,'请解释刚才的输出。');
  await userEvent.click(notice()!.querySelector('.flower-failure-retry')!);
  await waitFor(() => start.mock.calls.length === 2 && !!notice() && !submit().disabled);
  expect(start.mock.calls[1]![1].question).toBe('请解释刚才的输出。');
  expect(start.mock.calls[1]![1].client_request_id).not.toBe(start.mock.calls[0]![1].client_request_id);
  await page.viewport(740, 840);
  const toggle = root.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
  await waitFor(() => !toggle.getClientRects().length);
  await page.getByRole('button',{name:copy.threadList.sideViewTasks}).click();
  await waitFor(() => !!toggle.getClientRects().length && toggle.getAttribute('aria-expanded') === 'true');
  await userEvent.click(root.querySelector('.flower-status-card button[aria-label="'+copy.threadList.newSideChat+'"]')!);
  await expect.element(check).toBeChecked();
  expect(root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!.value).toBe('请解释刚才的输出。');
  await userEvent.click(root.querySelector('.flower-side-copy-files label')!);
  expect(notice()).toBeNull();
  expect(start).toHaveBeenCalledTimes(2);
  await userEvent.click(submit());
  await waitFor(() => start.mock.calls.length === 3);
  expect(start.mock.calls[2]![1].context_only).toBe(true);
  expect(start.mock.calls[2]![1].question).toBe('请解释刚才的输出。');
  // A busy response cannot release a context-only command, which never copies files.
  await waitFor(() => !!root.querySelector('.flower-side-failure'));
  expect(root.textContent).toContain(copy.chat.sendUnknownDescription);
});

it('retains a rejected copy with its passage and attachment while the next draft is being edited', async () => {
  const first = deferred<Awaited<ReturnType<SideConversationAdapter['start']>>>();
  const start = vi.fn<SideConversationAdapter['start']>().mockImplementationOnce(() => first.promise)
    .mockRejectedValue(new Error('Connection interrupted'));
  const cleanup = deferred<void>();
  const release = vi.fn(() => cleanup.promise);
  const upload = vi.fn<NonNullable<SideConversationAdapter['attachments']>['uploadAttachment']>(async ({file,source}) => ({
    attachment_id:'staged-note', name:file.name, mime_type:file.type, size_bytes:file.size, digest_sha256:'a'.repeat(64),
    locator:'staged', source, capability_revision:'notes',
  }));
  const side: SideConversationAdapter = {
    start, reading:reader, list:async()=>({threads:[]}), open:vi.fn(), send:vi.fn(), stop:vi.fn(), remove:vi.fn(),
    deleteFamily:vi.fn(), reviewDeletion:vi.fn(), attachments:{
      loadAttachmentCapability: async model_id => ({model_id, revision:'notes', enabled:true, supports_long_text:true,
        max_attachments:4, max_file_size_bytes:10000, max_total_size_bytes:40000, routes:{'text/plain':'tool_read'}}),
      uploadAttachment:upload, releaseAttachmentStagingScope:release,
      createAttachmentStagingScope:async (target_id = '') => ({target_id, staging_scope_id:crypto.randomUUID(), capability:'test', expires_at_unix_ms:Date.now()+60000}),
    },
  };
  const host = {...adapter(),sideConversations:side};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent:()=>'parent', parentModel:()=>'model', canCreate:()=>true,
      contextOnlyAvailable:()=>true, adapter:()=>host, copy:()=>labels});
    panel.openDraft({itemID:'original',sourceSHA256:'a'.repeat(64),text:'Quoted output',label:'Excerpt'});
    return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  const field = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  const submit = () => root.querySelector<HTMLButtonElement>('.flower-side-compose-actions .flower-composer-submit')!;
  const input = root.querySelector<HTMLInputElement>('.flower-side-compose input[type=file]')!;
  const transfer = new DataTransfer();
  transfer.items.add(new File(['Saved note'], 'note.txt', {type:'text/plain'}));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change',{bubbles:true}));
  await userEvent.click(root.querySelector('.flower-side-copy-files label')!);
  await userEvent.fill(field,'First message');
  await userEvent.click(submit());
  await waitFor(() => start.mock.calls.length === 1);
  await userEvent.fill(field,'Later draft');
  first.reject(Object.assign(new Error('Busy'),{status:409, code:'SIDE_PARENT_WORKSPACE_BUSY'}));
  const restore = () => root.querySelector<HTMLButtonElement>('.flower-queued-turn-action');
  await waitFor(() => !!restore() && !!root.querySelector('.flower-side-workspace-busy'));
  expect(field.value).toBe('Later draft');
  expect(restore()!.disabled).toBe(true);
  expect(release).toHaveBeenCalledExactlyOnceWith(start.mock.calls[0]![2]);
  cleanup.resolve();
  await userEvent.clear(field);
  await userEvent.click(restore()!);
  expect(field.value).toBe('First message');
  expect(root.querySelector('.flower-side-compose blockquote')?.textContent).toContain('Quoted output');
  expect(root.querySelector('.flower-side-files')?.textContent).toContain('note.txt');
  await userEvent.click(root.querySelector('.flower-side-copy-files label')!);
  await userEvent.click(submit());
  await waitFor(() => start.mock.calls.length === 2 && !!root.querySelector('.flower-side-failure'));
  const fresh = start.mock.calls[1]![1];
  expect(fresh).toMatchObject({context_only:true, question:'First message', passages:[{text:'Quoted output'}], attachment_ids:['staged-note']});
  expect(fresh.staging_scope_id).not.toBe(start.mock.calls[0]![1].staging_scope_id);
  expect(root.querySelector('.flower-side-copy-files')).toBeNull();
  await userEvent.click(root.querySelector('.flower-side-failure .flower-failure-retry')!);
  await waitFor(() => start.mock.calls.length === 3);
  expect(start.mock.calls[2]![1]).toBe(fresh);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledTimes(1);
});

it('admits and opens a new private conversation after its first message is accepted', async () => {
  await page.viewport(1100, 820);
  await motion.emulateMediaPreferences({reducedMotion:'reduce'});
  const child = thread({thread_id:'created-private-child', title:'First question'});
  const start = vi.fn<SideConversationAdapter['start']>(async (_parent, turn) => ({parent_id:'parent', child_id:child.thread_id,
    first_turn_ack:{client_request_id:turn.client_request_id, kind:'start'}}));
  const side: SideConversationAdapter = {reading:reader, list:async () => ({threads:[]}), open:async () => published(child,[]),
    async *connect(_parent, _child, signal) {
      yield {schema_version:3, kind:'ready', observer_id:'first-send-test', baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
    }, start, send:vi.fn(), stop:vi.fn(), remove:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn()};
  const host = {...adapter(), sideConversations:side};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent:()=>'parent', parentModel:()=>'model', canCreate:()=>true, adapter:()=>host, copy:()=>labels});
    panel.openList(root); return panel.body();
  },root);
  onTestFinished(() => {dispose();root.remove();});
  await waitFor(() => root.querySelector('.flower-side-detail[data-first-entry] .flower-side-compose textarea') !== null);
  const field = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  expect(root.querySelector('.flower-side-new')).toBeNull();
  expect(document.activeElement).toBe(field);
  const pane = root.querySelector<HTMLElement>('.flower-side-conversation')!;
  const composer = root.querySelector<HTMLElement>('.flower-side-detail[data-first-entry] .flower-side-compose')!;
  const paneBox = pane.getBoundingClientRect(), composerBox = composer.getBoundingClientRect();
  expect(composerBox.top).toBeGreaterThan(paneBox.top + paneBox.height * .12);
  expect(composerBox.bottom).toBeLessThan(paneBox.top + paneBox.height * .82);
  expect(getComputedStyle(composer).animationName).toBe('none');
  await page.screenshot({path:'__screenshots__/side-first-entry.png'});
  expect(start).not.toHaveBeenCalled();
  await userEvent.fill(field,'Please check this');
  expect(start).not.toHaveBeenCalled();
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-compose-actions .flower-composer-submit')!);
  await waitFor(() => start.mock.calls.length === 1 && root.textContent?.includes(child.title) === true);
  expect(start.mock.calls[0]?.[0]).toBe('parent');
  expect(start.mock.calls[0]?.[1].question).toBe('Please check this');
  expect(root.querySelector('.flower-side-failure')).toBeNull();
});

it('keeps child rows stable across refresh and returns focus to the selected row', async () => {
  await page.viewport(1100, 820);
  await motion.emulateMediaPreferences({reducedMotion:'no-preference'});
  const children = [thread({thread_id:'side-row-a',title:'A focused follow-up',status:'running'}), thread({thread_id:'side-row-b',title:'Another investigation'})];
  const list = vi.fn(async () => ({threads:children}));
  const side: SideConversationAdapter = {reading:reader,list,open:async (_parent, child) => published(children.find(row => row.thread_id === child)!,[]),
    start:vi.fn(),send:vi.fn(),stop:vi.fn(),remove:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const host = {...adapter(),sideConversations:side};
  const root = document.createElement('div'); document.body.append(root);
  let panel!: ReturnType<typeof createFlowerSideConversations>;
  const dispose = render(() => {
    panel = createFlowerSideConversations({parent:()=>'parent',parentModel:()=>'model',canCreate:()=>true,adapter:()=>host,copy:()=>labels});
    panel.openList(root); return panel.body();
  },root);
  onTestFinished(() => {dispose();root.remove();});
  const rows = () => [...root.querySelectorAll<HTMLElement>('.flower-side-list li[data-side-id]')];
  await waitFor(() => rows().length === 2);
  const originalRows = rows();
  const icon = () => originalRows[0]!.querySelector<HTMLElement>('.flower-side-row-icon')!;
  const title = originalRows[0]!.querySelector<HTMLElement>('.flower-side-row-title')!;
  const titleStart = title.offsetLeft;
  const wave = icon().querySelector<HTMLElement>('.flower-thread-wave-bar')!;
  expect(wave).toBeTruthy();
  expect(wave.offsetHeight).toBeGreaterThan(0);
  const initialTransform = getComputedStyle(wave).transform;
  await waitFor(() => getComputedStyle(wave).transform !== initialTransform);
  expect(title.offsetLeft).toBe(titleStart);
  for (const row of originalRows) {
    expect(row.getAnimations()).toHaveLength(0);
    expect(getComputedStyle(row).opacity).toBe('1');
  }
  await page.screenshot({path:'__screenshots__/side-index.png'});
  await motion.emulateMediaPreferences({reducedMotion:'reduce'});
  expect(getComputedStyle(wave).animationName).toBe('none');
  expect(getComputedStyle(originalRows[0]!).animationName).toBe('none');
  children[0] = { ...children[0]!, status: 'success' };
  panel.openList(root);
  await waitFor(() => list.mock.calls.length > 1);
  await waitFor(() => icon().dataset.status === 'success');
  expect(wave.isConnected).toBe(false);
  expect(icon().querySelector('svg')).toBeTruthy();
  expect(title.offsetLeft).toBe(titleStart);
  expect(rows()[0]).toBe(originalRows[0]);
  expect(rows()[1]).toBe(originalRows[1]);
  await userEvent.click(rows()[0]!.querySelector('.flower-side-row')!);
  await waitFor(() => root.querySelector('.flower-side-back') !== null);
  await userEvent.click(root.querySelector('.flower-side-back')!);
  await waitFor(() => document.activeElement === root.querySelector('[data-side-id="side-row-a"] .flower-side-row'));
});

it('refreshes the canonical side list when returning from a newly created conversation', async () => {
  const child = thread({thread_id:'created-private-child', title:'Canonical first question', status:'running'});
  let synchronized = false;
  const list = vi.fn(async () => ({threads:synchronized ? [child] : []}));
  const start = vi.fn<SideConversationAdapter['start']>(async (_parent, turn) => ({parent_id:'parent', child_id:child.thread_id,
    first_turn_ack:{client_request_id:turn.client_request_id, kind:'start'}}));
  const side: SideConversationAdapter = {reading:reader, list, open:async () => published(child,[]), start,
    async *connect(_parent, _child, signal) {
      yield {schema_version:3, kind:'ready', observer_id:'first-send-list-sync-test', baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
    }, send:vi.fn(), stop:vi.fn(), remove:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn()};
  const host = {...adapter(), sideConversations:side};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent:()=>'parent', parentModel:()=>'model', canCreate:()=>true, adapter:()=>host, copy:()=>labels});
    panel.openList(root); return panel.body();
  },root);
  onTestFinished(() => {dispose();root.remove();});
  await waitFor(() => root.querySelector('.flower-side-detail[data-first-entry] .flower-side-compose textarea') !== null);
  const field = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  expect(root.querySelector('.flower-side-new')).toBeNull();
  await userEvent.fill(field,'Please check this');
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-compose-actions .flower-composer-submit')!);
  await waitFor(() => start.mock.calls.length === 1 && root.textContent?.includes(child.title) === true);
  await waitFor(() => list.mock.calls.length >= 2);
  expect(root.querySelector('.flower-side-list')).toBeNull();
  const readsBeforeReturn = list.mock.calls.length;
  await userEvent.click(root.querySelector<HTMLButtonElement>(`header button[aria-label="${labels.threadList.sideChats}"]`)!);
  await waitFor(() => list.mock.calls.length > readsBeforeReturn);
  await waitFor(() => root.querySelector('.flower-side-list [data-side-sync-pending] .flower-side-row-title')?.textContent === 'Please check this');
  expect(root.querySelector('.flower-side-sync-note')?.textContent).toContain(labels.threadList.sideCreatedSyncing);
  expect(start).toHaveBeenCalledTimes(1);
  synchronized = true;
  const readsBeforeSync = list.mock.calls.length;
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-sync-note button')!);
  await waitFor(() => list.mock.calls.length > readsBeforeSync);
  await waitFor(() => root.querySelector('.flower-side-row-title')?.textContent === child.title);
  expect(root.querySelector('.flower-side-list [data-side-sync-pending]')).toBeNull();
  expect(root.querySelector('.flower-side-status')?.textContent).toBe(labels.threadList.statuses.running);
  expect(start).toHaveBeenCalledTimes(1);
});

it('recovers an unknown first-send result with the shared failure card and the same frozen request', async () => {
  const child = thread({thread_id:'recovered-private-child', title:'Recovered question'});
  const start = vi.fn<SideConversationAdapter['start']>()
    .mockRejectedValueOnce(new Error('The connection closed before the receipt arrived.'))
    .mockImplementation(async (_parent, turn) => ({parent_id:'parent', child_id:child.thread_id,
      first_turn_ack:{client_request_id:turn.client_request_id, kind:'start'}}));
  const side: SideConversationAdapter = {reading:reader, list:async () => ({threads:[]}), open:async () => published(child,[]),
    async *connect(_parent, _child, signal) {
      yield {schema_version:3, kind:'ready', observer_id:'first-send-retry-test', baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
    }, start, send:vi.fn(), stop:vi.fn(), remove:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn()};
  const host = {...adapter(), sideConversations:side};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent:()=>'parent', parentModel:()=>'model', canCreate:()=>true, adapter:()=>host, copy:()=>labels});
    panel.openList(root); return panel.body();
  },root);
  onTestFinished(() => {dispose();root.remove();});
  await waitFor(() => root.querySelector('.flower-side-detail[data-first-entry] .flower-side-compose textarea') !== null);
  const field = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  await userEvent.fill(field,'Do not lose this first message');
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-compose-actions .flower-composer-submit')!);
  await waitFor(() => start.mock.calls.length === 1 && Boolean(root.querySelector('.flower-side-failure.flower-inline-failure')));
  expect(root.querySelector('.flower-side-failure')?.textContent).toContain(labels.chat.sendUnknownDescription);
  expect(root.querySelector('.flower-side-compose button[aria-label="' + labels.chat.pendingSending + '"]')).toBeNull();
  expect(root.querySelector('.flower-side-copy-files')).toBeNull();
  expect(start.mock.calls[0]![1].context_only).toBeUndefined();
  const retry = root.querySelector<HTMLButtonElement>('.flower-side-failure .flower-failure-retry');
  expect(retry?.textContent).toContain(labels.chat.retrySend);
  await userEvent.click(retry!);
  await waitFor(() => start.mock.calls.length === 2 && root.textContent?.includes(child.title) === true);
  expect(start.mock.calls[1]?.[0]).toBe(start.mock.calls[0]?.[0]);
  expect(start.mock.calls[1]?.[1]).toBe(start.mock.calls[0]?.[1]);
  expect(start.mock.calls[1]?.[1].client_request_id).toBe(start.mock.calls[0]?.[1].client_request_id);
  expect(root.querySelector('.flower-side-failure')).toBeNull();
});

it('opens a text-only ordinary Ask and freezes repeated quotes for the exact child continuation', async () => {
  await page.viewport(1100, 820);
  const child = thread({ thread_id: 'private-child', messages: [{ id: 'answer', turn_id: 'turn-a', role: 'assistant',
    content: 'First paragraph.\n\nSecond paragraph.', status: 'complete', created_at_ms: 1,
    references: [{reference_id:'evidence', kind:'text', label:'Evidence', text:'Separate reference'}] }] });
  const ask = vi.fn(), generic = vi.fn(), start = vi.fn();
  const send = vi.fn<SideConversationAdapter['send']>().mockRejectedValueOnce(new Error('Missing receipt')).mockResolvedValue(undefined);
  const answer = messageNode('answer',child.messages[0]!.content);
  const search: ReadingNode = { ...answer, key:{kind:'item',id:'search-a'}, item:undefined,
    tool:{name:'web_search', status:'success', renderer:'web_search', label:'Web search', operation:'search',
      web_search:{query:'harbor charts', query_count:2, source_count:6}} };
  const wire = reader();
  const refreshSummary = deferred<void>(), summaryApplied = deferred<void>();
  const reading = vi.fn(() => ({...wire}));
  const api: SideConversationAdapter = { list: async () => ({threads:[child]}), reading, open: async () => published(child,[search,{...answer,item:{...answer.item!,references:child.messages[0]!.references}}]),
    async *connect(_parent, _child, signal) {
      yield {schema_version:3, kind:'ready', baseline_complete:true, observer_id:'child-observer'};
      await refreshSummary.promise;
      yield {schema_version:3, kind:'summary.batch', summaries:[child]};
      summaryApplied.resolve();
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once:true}));
    }, send, start, stop:vi.fn(), remove:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn() };
  const parent = thread({thread_id:'ordinary-parent', persistent_side_threads:'create'});
  const base = adapter(), parentSend = vi.fn(base.launchTurn);
  const host = {...base, listThreads:async()=>[parent], loadThread:async()=>liveBootstrap(parent), launchTurn:parentSend, sideConversations:api};
  const root = document.createElement('div'); document.body.append(root);
  const dispose = render(() => <GlobalFlowerContextMenu label="Ask Redi" askSelection={ask} prepare={()=>generic} onError={e=>{throw e;}}
    editingLabels={{undo:'Undo',redo:'Redo',cut:'Cut',copy:'Copy',paste:'Paste',selectAll:'Select all',openLink:'Open link',copyLink:'Copy link'}}>
    <TestFlowerSurface adapter={host} notify={vi.fn()} focusThreadRequest={{request_id:'select-parent',thread_id:parent.thread_id}}/>
  </GlobalFlowerContextMenu>, root);
  onTestFinished(()=>{dispose();root.remove();});
  const button = (selector:string, label:string) => [...document.querySelectorAll<HTMLButtonElement>(selector)].find(el=>el.textContent?.trim()===label);
  const openChild = async () => {
    await openThreadStatus(root);
    await userEvent.click(root.querySelector('.flower-side-trigger')!);
    await waitFor(()=>!!root.querySelector('.flower-side-row'));
    await userEvent.click(root.querySelector('.flower-side-row')!);
    await waitFor(()=>root.querySelectorAll('.flower-side-message p').length===2);
  };
  await waitFor(()=>!!root.querySelector('.flower-thread-status-toggle'));
  const parentComposer = () => root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  parentComposer().value='Keep this parent draft';parentComposer().dispatchEvent(new Event('input',{bubbles:true}));
  await openChild();
  const originalRow = root.querySelector('.flower-side-message');
  refreshSummary.resolve(); await summaryApplied.promise;
  expect(reading).toHaveBeenCalledTimes(1);
  expect(root.querySelector('.flower-side-message')).toBe(originalRow);
  const heading = root.querySelector('.flower-side-transcript .flower-activity-inline-title')?.closest('[data-flower-reading-node]');
  expect(heading?.textContent).toContain('Search harbor charts +1');
  expect(heading?.textContent).toContain('6 sources');
  expect(heading?.querySelector('.flower-activity-inline-row .flower-activity-inline-icon svg')).toBeTruthy();
  expect(wire.details).not.toHaveBeenCalled();
  function select(from:Element,to:Element) {
    const range=document.createRange();range.setStart(from,0);range.setEnd(to,to.childNodes.length);
    const selection=window.getSelection()!;selection.removeAllRanges();selection.addRange(range);
    from.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:60,clientY:90}));
  }
  const menuItem = (name:string) => button('[role="menuitem"]',name);
  const paragraphs = root.querySelectorAll('.flower-side-message p');
  expect(paragraphs[0]!.closest('.flower-message-row-assistant .flower-message-bubble-assistant')).toBeTruthy();
  select(paragraphs[0]!,root.querySelector('.flower-side-message blockquote')!);
  expect(menuItem(labels.threadList.quoteHere)).toBeUndefined();
  expect(menuItem('Ask Redi')).toBeUndefined();
  await userEvent.keyboard('{Escape}');
  select(paragraphs[0]!,paragraphs[1]!);
  expect(menuItem(labels.threadList.askInSide)).toBeDefined();
  await userEvent.click(menuItem(labels.threadList.askInNew)!);
  expect(ask.mock.calls).toEqual([[{context:[{kind:'text_snapshot',content:'First paragraph.\n\nSecond paragraph.', title:labels.threadList.quotedText}],title:labels.threadList.askInNew,x:60,y:90}]]);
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
  await waitFor(()=>!!root.querySelector('.flower-side-failure .flower-failure-label'));
  await userEvent.click(root.querySelector('.flower-side-failure .flower-failure-label')!);
  await waitFor(()=>root.querySelector('.flower-side-failure .flower-error-details')?.textContent?.includes('Missing receipt')===true);
  await userEvent.click(root.querySelector('.flower-side-close')!);
  await openChild();
  await userEvent.click(root.querySelector('.flower-side-failure .flower-failure-retry')!);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(send.mock.calls[0]!.slice(0,2)).toEqual(['ordinary-parent','private-child']);
  expect(send.mock.calls[0]![2].input).toMatchObject({text:'Quoted passage 1: Keep one.\n\nQuoted passage 2:   Keep two.\n',
    context_action:{context:[1,2].map(n=>({kind:'reference_snapshot',reference_snapshot:{kind:'text',label:`Quoted passage ${n}`,text:'First paragraph.'}}))}});
  expect(parentSend).not.toHaveBeenCalled();
  expect(parentComposer().value).toBe('Keep this parent draft');
  expect(root.querySelectorAll('.flower-composer .flower-composer-reference-chip')).toHaveLength(0);
});

function mountPrivateReader(child: ReturnType<typeof thread>, nodes: readonly ReadingNode[], transport = reader(),
  overrides: Partial<Pick<SideConversationAdapter, 'open' | 'send' | 'connect' | 'stop'>> = {}, loadMessageAttachment = adapter().loadMessageAttachment) {
  const api: SideConversationAdapter = {
    reading: () => transport, list: async () => ({ threads: [child] }), open: async () => published(child, nodes),
    async *connect(_parent, _child, signal) {
      yield { schema_version: 3, kind: 'ready', observer_id: 'private-reader', baseline_complete: true };
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    }, start: vi.fn(), send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn(), ...overrides,
  };
  const host = { ...adapter(), sideConversations: api, loadMessageAttachment };
  const root = document.createElement('div'); Object.assign(root.style, {display: 'flex', height: '100vh'}); document.body.append(root);
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent: () => 'parent', parentModel: () => 'model', canCreate: () => true, adapter: () => host, copy: () => labels});
    panel.openList(root); return panel.body();
  }, root);
  onTestFinished(() => { dispose(); root.remove(); });
  return root;
}

async function mountStreamingSide(preview: string) {
  const child = thread({ thread_id: 'private-growth', messages: [] });
  const identity = { turn_id: 'turn', run_id: 'run' };
  const draft = { id: 'draft', ...identity, kind: 'assistant' as const, ordinal: 2, live: true, text: preview };
  const current = { ...identity, thread_id: child.thread_id, view_version: 1, activity: 'active' as const,
    run_progress: { phase: 'streaming' as const }, items: [draft] };
  const history = publishedTranscript(child, [], 0, { current });
  const transport = reader();
  transport.page.mockImplementation(history.reading.page);
  const stream = liveStream(current);
  const connect = vi.fn<NonNullable<SideConversationAdapter['connect']>>((_parent, _id, signal) => stream.connect({signal}));
  stream.envelope({schema_version: 3, kind: 'ready', observer_id: 'side-stream', baseline_complete: true});
  const root = mountPrivateReader(child, [], transport, {
    open: (_parent, id, request, signal) => history.loadHistory(id, request, signal), connect,
  });
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const viewport = root.querySelector<HTMLElement>('.flower-side-transcript')!;
  const row = () => viewport.querySelector<HTMLElement>('[data-flower-message-id="draft"]')!;
  await waitFor(() => !!row()?.textContent);
  const size = (text: string) => new TextEncoder().encode(text).length;
  const bodies = new Map<number, string>();
  let version = 1;
  const publish = (text: string) => {
    const body = { field: 'content', source_id: draft.id, run_id: identity.run_id, bytes: size(text), preview_bytes: size(preview) };
    bodies.set(body.bytes, text);
    stream.envelope({ schema_version: 3, kind: 'thread.batch', reading_revision: 1, thread_id: child.thread_id,
      update: { ...identity, thread_id: child.thread_id, base_version: version, view_version: version + 1,
        facts: { activity: 'active', queue_count: 0, run_progress: current.run_progress },
        items: [version === 1 ? { kind: 'replace', item_id: draft.id, item: { ...draft, body } } : { kind: 'body', item_id: draft.id, body }] } });
    version++;
  };
  const read: NonNullable<FlowerSurfaceAdapter['loadHistoryBody']> = async (id, request) =>
    fixtureChunk(id, request, bodies.get(request.through_bytes)!);
  transport.loadHistoryBody.mockImplementation(read);
  return { root, viewport, row, publish, size, read, load: transport.loadHistoryBody, connect, history: history.loadHistory };
}

it.each(['table', 'code', 'plain'])('reads live private %s past the preview without a terminal frame', async kind => {
  const header = kind === 'table' ? '\n\n|项目|说明|\n|---|---|\n|索引|' : kind === 'code' ? '\n\n```text\n' : '\n\n';
  const prefix = '文'.repeat(Math.floor((512 - new TextEncoder().encode(header).length) / 3)) + header;
  const side = await mountStreamingSide(prefix);
  const field = side.root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  await userEvent.fill(field, 'keep this draft');
  let text = prefix;
  for (const extent of [512, 4096, 16384, 65536]) {
    const marker = 'visible-' + extent;
    const line = kind === 'table' ? '|索引|增量🌸|\n' : '中文与图标🌸 '.repeat(12) + '\n';
    text += '🌸' + (kind === 'table' ? '|\n' : '\n') + line.repeat(Math.ceil((extent - side.size(text)) / side.size(line)))
      + (kind === 'table' ? '|项目|' + marker : marker);
    side.publish(text);
    await expect.poll(() => side.row().textContent?.includes(marker), {timeout: 3000}).toBe(true);
    expect(side.row().textContent?.split(marker)).toHaveLength(2);
    expect(field.value).toBe('keep this draft');
  }
  let offset = side.size(prefix);
  for (const [id, request] of side.load.mock.calls) {
    expect(id).toBe('private-growth');
    expect(request).toMatchObject({item_id: 'draft', run_id: 'run', source_id: 'draft', offset_bytes: offset});
    const chunk = await side.read(id, request, new AbortController().signal);
    offset += side.size(chunk.text);
  }
  expect(offset).toBe(side.size(text));
  expect(side.connect).toHaveBeenCalledTimes(1);
  expect(side.history).toHaveBeenCalledTimes(1);
});

it('keeps one private body read during growth and retries only the interrupted range', async () => {
  const prefix = 'x'.repeat(512);
  const side = await mountStreamingSide(prefix);
  const pending = deferred<void>();
  side.load.mockRejectedValueOnce(Object.assign(new Error('Unavailable'), {status: 503}));
  side.load.mockImplementationOnce(async (id, input, signal) => {
    await pending.promise;
    return side.read(id, input, signal);
  });
  side.publish(prefix + '早期');
  await waitFor(() => side.load.mock.calls.length === 2);
  for (let index = 1; index <= 40; index++) side.publish(prefix + '早期' + '🌸'.repeat(index));
  await new Promise(resolve => setTimeout(resolve, 120));
  expect(side.load).toHaveBeenCalledTimes(2);
  expect(side.load.mock.calls[0]![1]).toEqual(side.load.mock.calls[1]![1]);
  expect(side.load.mock.calls[1]![2].aborted).toBe(false);
  pending.resolve();
  await expect.poll(() => side.row().textContent).toContain('早期' + '🌸'.repeat(40));
  expect(side.load.mock.calls[2]![1].offset_bytes).toBe(518);
  expect(side.connect).toHaveBeenCalledTimes(1);
  expect(side.history).toHaveBeenCalledTimes(1);
});

it('cancels a private live body on close and ignores the late result', async () => {
  const prefix = 'x'.repeat(512);
  const side = await mountStreamingSide(prefix);
  const pending = deferred<void>();
  side.load.mockImplementationOnce(async (id, input, signal) => {
    await pending.promise;
    return side.read(id, input, signal);
  });
  side.publish(prefix + 'late-result');
  await waitFor(() => side.load.mock.calls.length === 1);
  const signal = side.load.mock.calls[0]![2];
  const row = side.row();
  await userEvent.click(side.root.querySelector('.flower-side-close')!);
  await waitFor(() => signal.aborted);
  pending.resolve();
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(row.textContent).not.toContain('late-result');
  expect(side.load).toHaveBeenCalledTimes(1);
});

it.each(['wrong source', 'wrong offset', 'denied'])('does not append or silently retry a private live body with %s', async fault => {
  const prefix = 'x'.repeat(512);
  const side = await mountStreamingSide(prefix);
  side.load.mockImplementationOnce(async (id, input, signal) => {
    if (fault === 'denied') throw Object.assign(new Error('Denied'), {status: 403});
    const chunk = await side.read(id, input, signal);
    return fault === 'wrong source' ? {...chunk, source_id: 'foreign'} : {...chunk, offset_bytes: 511};
  });
  side.publish(prefix + 'unverified');
  await waitFor(() => !!side.root.querySelector('.flower-side-detail .flower-chat-notices .flower-history-navigation button'));
  side.publish(prefix + 'unverified more');
  await new Promise(resolve => setTimeout(resolve, 300));
  expect(side.load).toHaveBeenCalledTimes(1);
  expect(side.row().textContent).not.toContain('unverified');
  expect(side.connect).toHaveBeenCalledTimes(1);
});

it('paces a private send through the receipt without moving the bubble relative to history', async () => {
  await page.viewport(1200, 850);
  const child = thread({thread_id: 'private-send-motion'});
  const answer = messageNode('answer', Array.from({length: 60}, (_, i) => `History paragraph ${i}`).join('\n\n'));
  const receipt = deferred<void>();
  const send = vi.fn<SideConversationAdapter['send']>(() => receipt.promise);
  const root = mountPrivateReader(child, [answer], reader(), {send});
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  await expect.poll(() => root.textContent).toContain('History paragraph 59');
  const viewport = root.querySelector<HTMLElement>('.flower-side-transcript')!;
  const history = viewport.querySelector<HTMLElement>('[data-flower-reading-item="answer"]')!;
  const field = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  await userEvent.fill(field, 'Summarize those paragraphs');
  const distance = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
  await waitFor(() => viewport.scrollTop > 100 && distance() <= 1);
  const positions = [viewport.scrollTop];
  const gaps: number[] = [];
  let frame = 0;
  const sample = () => {
    positions.push(viewport.scrollTop);
    const bubble = viewport.querySelector('.flower-message-bubble-user');
    if (bubble) gaps.push(bubble.getBoundingClientRect().top - history.getBoundingClientRect().bottom);
    frame = requestAnimationFrame(sample);
  };
  try {
    sample();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => send.mock.calls.length === 1);
    const pending = viewport.querySelector('.flower-message-bubble-user')!;
    expect(getComputedStyle(pending).animationName).toBe('flower-message-arrival');
    await new Promise(resolve => requestAnimationFrame(resolve));
    receipt.resolve();
    await waitFor(() => !pending.isConnected && distance() <= 1 && viewport.scrollTop > positions[0]);
    expect(viewport.querySelectorAll('.flower-message-row-user')).toHaveLength(1);
    expect(gaps.length).toBeGreaterThan(2);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
    for (let i = 1; i < positions.length; i++) {
      expect(positions[i] - positions[i - 1]).toBeGreaterThanOrEqual(-1);
      expect(positions[i] - positions[i - 1]).toBeLessThanOrEqual(32);
    }
  } finally { cancelAnimationFrame(frame); }
});

it('retains the private reader through reconnect and restores its position after returning from the list', async () => {
  await page.viewport(1200, 850);
  const child = thread({thread_id: 'private-reconnect'});
  const answer = messageNode('answer', Array.from({length: 60}, (_, i) => `History paragraph ${i}`).join('\n\n'));
  const interrupted = deferred<void>();
  let connections = 0;
  const root = mountPrivateReader(child, [answer], reader(), {
    async *connect(_parent, _child, signal) {
      const attempt = ++connections;
      yield {schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: `observer-${attempt}`};
      if (attempt === 1) await interrupted.promise;
      else if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once: true}));
    },
  });
  const body = () => root.querySelector('[data-flower-reading-item="answer"]');
  const viewport = () => root.querySelector<HTMLElement>('.flower-side-transcript')!;
  const open = async () => {
    await waitFor(() => !!root.querySelector('.flower-side-row'));
    await userEvent.click(root.querySelector('.flower-side-row')!);
    await expect.poll(() => body()?.textContent).toContain('History paragraph 59');
  };
  await open();
  const original = body();
  viewport().dispatchEvent(new WheelEvent('wheel', {deltaY: -350, bubbles: true}));
  viewport().scrollTop = 100;
  viewport().dispatchEvent(new Event('scroll'));
  const latest = () => root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]');
  await waitFor(() => !!latest());
  interrupted.resolve();
  await waitFor(() => viewport().getAttribute('aria-busy') === 'true');
  expect(body()).toBe(original);
  await waitFor(() => connections === 2 && viewport().getAttribute('aria-busy') === 'false');
  expect(body()).toBe(original);
  expect(viewport().scrollTop).toBe(100);
  await userEvent.click(root.querySelector('.flower-side-back')!);
  await open();
  await expect.poll(() => viewport().scrollTop).toBe(100);
  await userEvent.click(latest()!);
  await expect.poll(() => viewport().scrollHeight - viewport().scrollTop - viewport().clientHeight).toBeLessThanOrEqual(1);
  expect(latest()).toBeNull();
});

it.each(['closed', 'draft', 'list', 'detail'])('keeps a new conversation’s first send in the main pane (previous pane: %s)', async previousPane => {
  await page.viewport(previousPane === 'closed' ? 1920 : 1440, 840);
  const previous = thread({thread_id: 'previous', persistent_side_threads: 'create'});
  const created = thread({thread_id: 'new-parent', persistent_side_threads: 'create'});
  const previousHistory = publishedTranscript(previous, [], 0);
  const newHistory = publishedTranscript(created, [messageNode('answer', 'Hello from the new conversation')], 0);
  const child = thread({thread_id: 'private-chart', title: 'Tide chart'});
  const side: SideConversationAdapter = {
    ...sideConversationAdapter(vi.fn(), vi.fn(), vi.fn(), async function* (_path, signal) {
      yield {schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once:true}));
    }),
    list: async parent => ({threads: parent === previous.thread_id && previousPane !== 'draft' ? [child] : []}),
    open: async () => published(child, [messageNode('measurement', 'Private measurements')]),
  };
  const receipt = deferred<Awaited<ReturnType<FlowerSurfaceAdapter['launchTurn']>>>();
  const send = vi.fn<FlowerSurfaceAdapter['launchTurn']>(() => receipt.promise);
  const loadHistory: NonNullable<FlowerSurfaceAdapter['loadHistory']> = (id, ...args) =>
    (id === previous.thread_id ? previousHistory : newHistory).loadHistory(id, ...args);
  const host = {...adapter(), ...previousHistory, sideConversations: side, launchTurn: send, loadHistory,
    listThreads: async () => send.mock.calls.length ? [previous, created] : [previous]};
  const root = document.createElement('div'); root.style.height = '100vh'; document.body.append(root);
  const dispose = render(() => <TestFlowerSurface adapter={host} notify={vi.fn()}
    focusThreadRequest={{request_id: 'previous', thread_id: previous.thread_id}} />, root);
  onTestFinished(() => { dispose(); root.remove(); });
  const trigger = () => root.querySelector<HTMLButtonElement>('.flower-side-trigger');
  const pane = () => root.querySelector('.flower-side-conversation');
  await openThreadStatus(root);
  await waitFor(() => !!trigger());
  if (previousPane !== 'closed') {
    await userEvent.click(trigger()!);
    if (previousPane !== 'draft') await waitFor(() => !!pane()?.querySelector('.flower-side-row'));
    if (previousPane === 'detail') {
      await userEvent.click(pane()!.querySelector('.flower-side-row')!);
      await waitFor(() => pane()?.textContent?.includes('Private measurements') === true);
    }
    if (previousPane !== 'list') await userEvent.fill(pane()!.querySelector('textarea')!, 'Private draft');
  }
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-new-chat-button')!);
  await waitFor(() => !trigger());
  expect(pane()).toBeNull();
  const input = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await expect.poll(() => document.activeElement === input).toBe(true);
  await userEvent.fill(input, 'Hello');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => send.mock.calls.length).toBe(1);
  const [launch] = send.mock.calls[0];
  expect(launch.thread_id).toBeFalsy();
  expect(launch.prompt).toBe('Hello');
  expect(pane()).toBeNull();
  if (previousPane === 'closed') {
    expect(trigger()?.disabled).toBe(true);
    expect(root.querySelector('.flower-status-side-row')).toBeNull();
    trigger()!.click();
    expect(pane()).toBeNull();
  }
  receipt.resolve({client_request_id: launch.client_request_id, thread_id: created.thread_id,
    current: {thread_id: created.thread_id, view_version: 1, activity: 'idle'}});
  await openThreadStatus(root);
  await waitFor(() => trigger()?.disabled === false && root.textContent!.includes('Hello from the new conversation'));
  expect(trigger()!.getAttribute('aria-expanded')).toBe('false');
  expect(pane()).toBeNull();
  expect(root.querySelector('.flower-component-main[data-side-open]')).toBeNull();
  await userEvent.click(trigger()!);
  expect(pane()).toBeTruthy();
  await userEvent.click(root.querySelector<HTMLButtonElement>(`[data-thread-id="${previous.thread_id}"] button`)!);
  await waitFor(() => root.querySelector('[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id') === previous.thread_id);
  await openThreadStatus(root);
  expect(Boolean(pane())).toBe(previousPane !== 'closed');
  if (previousPane === 'detail' || previousPane === 'draft') expect(pane()?.querySelector('textarea')?.value).toBe('Private draft');
  if (previousPane === 'detail') await waitFor(() => pane()?.textContent?.includes('Private measurements') === true);
});

it('remembers the side pane independently when switching to a conversation with no children', async () => {
  await page.viewport(1440, 840);
  const first = thread({thread_id: 'port', title: 'Port', persistent_side_threads: 'create'});
  const empty = thread({thread_id: 'inlet', title: 'Inlet', persistent_side_threads: 'create'});
  const child = thread({thread_id: 'chart', title: 'Tide chart'});
  const side: SideConversationAdapter = {reading: reader, list: async parent => ({threads: parent === first.thread_id ? [child] : []}),
    open: vi.fn(), start: vi.fn(), send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn()};
  const host = {...adapter(), sideConversations: side, listThreads: async () => [first, empty],
    loadThread: async (id: string) => liveBootstrap(id === first.thread_id ? first : empty)};
  const root = document.createElement('div'); root.style.height = '100vh'; document.body.append(root);
  const dispose = render(() => <TestFlowerSurface adapter={host} notify={vi.fn()}
    focusThreadRequest={{request_id: 'open-port', thread_id: first.thread_id}} />, root);
  onTestFinished(() => { dispose(); root.remove(); });
  const trigger = () => root.querySelector<HTMLButtonElement>('.flower-side-trigger');
  const pane = () => root.querySelector('.flower-side-conversation');
  const select = async (id: string) => {
    const previous = pane();
    root.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] button`)!.click();
    if (previous && root.querySelector('[data-flower-pending-thread-id]')) {
      expect(previous.isConnected).toBe(true);
      expect(previous.hasAttribute('inert')).toBe(true);
    }
    await waitFor(() => root.querySelector('[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id') === id);
    await openThreadStatus(root);
  };
  await openThreadStatus(root);
  await waitFor(() => !!trigger());
  await userEvent.click(trigger()!);
  await waitFor(() => pane()?.textContent?.includes('Tide chart') === true);
  await select(empty.thread_id);
  expect(trigger()!.getAttribute('aria-expanded')).toBe('false');
  expect(root.querySelector('.flower-status-side-row')).toBeNull();
  expect(pane()).toBeNull();
  expect(root.querySelector('.flower-component-main[data-side-open]')).toBeNull();
  await userEvent.click(trigger()!);
  expect(pane()).toBeTruthy();
  await select(first.thread_id);
  await waitFor(() => pane()?.textContent?.includes('Tide chart') === true);
  expect(pane()!.getAnimations()).toHaveLength(0);
  expect(getComputedStyle(pane()!.querySelector('[data-side-id]')!).animationName).toBe('none');
  const outgoing = pane()!;
  outgoing.querySelector<HTMLButtonElement>('.flower-side-close')!.click();
  const exit = outgoing.getAnimations()[0]!;
  exit.pause();
  await select(empty.thread_id);
  expect(outgoing.isConnected).toBe(false);
  expect(trigger()!.getAttribute('aria-expanded')).toBe('true');
  expect(pane()!.querySelector('.flower-side-detail[data-first-entry] .flower-side-compose textarea')).toBeTruthy();
  expect(pane()!.getAnimations()).toHaveLength(0);
  expect(getComputedStyle(pane()!.querySelector('.flower-side-compose')!).animationName).toBe('none');
  expect(side.start).not.toHaveBeenCalled();
  await select(first.thread_id);
  expect(pane()).toBeNull();
});

it.each([false, true])('places the private answer toolbar only at a confirmed final boundary (completed: %s)', async completed => {
  await page.viewport(1400, 850);
  const parent = thread({thread_id:'parent', persistent_side_threads:'create'});
  const child = thread({thread_id:'private', title:'Private reply'});
  const end = '2026-12-09T02:11:00.000Z';
  const first = messageNode('answer-a', '');
  const full = '## Private first segment';
  const last = messageNode('answer-b', 'Private second segment');
  const earlier = messageNode('progress','Not part of the final answer');
  const childHistory = publishedTranscript(child,[{...earlier,item:{...earlier.item!,final:false}},
    {...first,item:{...first.item!,text:undefined,body:{field:'content',source_id:first.key.id,bytes:full.length,preview_bytes:0}}},last],0,
    {turns:{'turn-a':{run_id:'run-a', started_at:first.created_at, ended_at:end, elapsed_ms:1000, work_duration_ms:1000, waiting_ms:0, outcome:'completed', final_boundary_complete:completed}}});
  const scoped = reader(); scoped.loadHistoryBody.mockImplementation(async (id,request) => fixtureChunk(id,request,full));
  const side: SideConversationAdapter = {reading:() => scoped, list:async () => ({threads:[child]}),
    open:(_parent,id,input,signal) => childHistory.loadHistory(id,input,signal),
    async *connect(_parent, _child, signal) {
      yield {schema_version:3,kind:'ready',observer_id:'private-final',baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
    },
    start:vi.fn(), send:vi.fn(), stop:vi.fn(), remove:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn()};
  let html = '';
  const exportFile = vi.fn(async (blob:Blob) => { html = await blob.text(); });
  const rootBody = vi.fn(), forkThread = vi.fn();
  const host = {...adapter(), ...publishedTranscript(parent,[],0), listThreads:async () => [parent],
    loadHistoryBody:rootBody, forkThread, sideConversations:side, exportFile};
  const clipboard = vi.spyOn(navigator.clipboard,'writeText').mockResolvedValue();
  const root = document.createElement('div'); root.style.height = '100vh'; document.body.append(root);
  const dispose = render(() => <TestFlowerSurface adapter={host} copy={labels} notify={vi.fn()}
    focusThreadRequest={{request_id:'private-answer',thread_id:parent.thread_id}}/>,root);
  onTestFinished(() => {dispose(); root.remove(); clipboard.mockRestore();});
  await openThreadStatus(root);
  await userEvent.click(root.querySelector('.flower-side-trigger')!);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  await waitFor(() => !!root.querySelector('[data-flower-message-id="answer-b"]'));
  const footer = root.querySelector('[data-flower-message-id="answer-b"] .flower-answer-actions');
  if (!completed) {
    expect(footer).toBeNull();
    expect(root.querySelector('.flower-side-transcript .flower-answer-actions')).toBeNull();
    return;
  }
  expect(footer).not.toBeNull();
  const controls = [...footer!.querySelectorAll('button, time')].map(el => el.getBoundingClientRect());
  expect(controls).toHaveLength(4);
  expect(Math.max(...controls.map(r => r.top))).toBeLessThan(Math.min(...controls.map(r => r.bottom)));
  for (let index = 1; index < controls.length; index++) {
    expect(controls[index - 1].right).toBeLessThanOrEqual(controls[index].left);
  }
  expect(root.querySelectorAll('.flower-side-transcript .flower-answer-actions')).toHaveLength(1);
  expect(footer!.querySelector('time')?.dateTime).toBe(end);
  await userEvent.hover(root.querySelector('.flower-side-back')!);
  await expect.poll(() => getComputedStyle(footer!).opacity).toBe('0');
  await userEvent.hover(root.querySelector('[data-flower-message-id="answer-b"] p')!);
  await expect.poll(() => getComputedStyle(footer!).opacity).toBe('1');
  await userEvent.click(footer!.querySelector('.flower-message-copy-button')!);
  await vi.waitFor(() => expect(clipboard).toHaveBeenCalledExactlyOnceWith(full+'\n\nPrivate second segment'));
  await userEvent.click(footer!.querySelector(`[aria-label="${labels.chat.viewOriginal}"]`)!);
  await expect.poll(() => document.querySelector('pre.flower-answer-original')?.textContent).toBe(full+'\n\nPrivate second segment');
  await userEvent.keyboard('{Escape}');
  await userEvent.click(footer!.querySelector(`[aria-label="${labels.chat.exportAnswerHTML}"]`)!);
  await waitFor(() => html.includes('Private second segment'));
  expect(new DOMParser().parseFromString(html,'text/html').querySelector('h2')?.textContent).toBe('Private first segment');
  expect(html).not.toContain('Not part of the final answer');
  expect(scoped.loadHistoryBody).toHaveBeenCalled();
  expect(scoped.loadHistoryBody.mock.calls.every(([id]) => id === child.thread_id)).toBe(true);
  expect(rootBody).not.toHaveBeenCalled();
  expect(footer!.querySelector(`[aria-label="${labels.chat.forkFromAnswer}"]`)).toBeNull();
  expect(forkThread).not.toHaveBeenCalled();
});

it('shows the private user message time and actions together and previews its own original', async () => {
  await page.viewport(1400, 850);
  const parent = thread({thread_id: 'parent', persistent_side_threads: 'create'});
  const child = thread({thread_id: 'private-question', title: 'Private question'});
  const original = '**Private**  question';
  const node = {...messageNode('user:private', original), created_at: new Date(2020, 0, 5, 19, 3).toISOString(),
    item: {kind: 'user' as const, canonical_ordinal: 1, text: original}};
  const canonical = {item_id: node.key.id, input_fingerprint: 'private-input', storage_generation: 'private-generation',
    turn_id: 'turn-a', prompt: original, reference_ids: [], references: [], attachments: [], revision_request_key: 'previous'};
  const prepare = vi.fn(async () => canonical), edit = vi.fn(async () => {});
  const history = vi.fn(async () => ({draft: {...canonical, prompt: 'Earlier private question'}, items: []}));
  const messageEditor = vi.fn(() => ({prepareMessageEdit: prepare, editLastMessage: edit, loadMessageEditHistory: history}));
  const fileScope = {staging_scope_id:'private-scope', target_id:child.thread_id, capability:'test', expires_at_unix_ms:Date.now()+60000};
  const preview = vi.fn(async () => new Blob(['private'], {type:'text/plain'}));
  const createScope = vi.fn(async () => fileScope), release = vi.fn(async () => {});
  const upload = vi.fn<NonNullable<SideConversationAdapter['attachments']>['uploadAttachment']>(async ({file,source}) => ({
    attachment_id:'private-file', name:file.name, mime_type:file.type, size_bytes:file.size, digest_sha256:'a'.repeat(64),
    locator:'staged', source, capability_revision:'private',
  })).mockRejectedValueOnce(new Error('Interrupted upload'));
  const side: SideConversationAdapter = {reading: reader, messageEditor, attachments: {
    loadAttachmentCapability: async model_id => ({model_id, revision:'private', enabled:true, supports_long_text:true,
      max_attachments:4, max_file_size_bytes:10000, max_total_size_bytes:40000, routes:{'text/plain':'tool_read'}}),
    uploadAttachment:upload, createAttachmentStagingScope:createScope, releaseAttachmentStagingScope:release, loadStagedAttachmentPreview:preview,
  }, list: async () => ({threads: [child]}), open: async () => published(child,[node]),
    async *connect(_parent, _child, signal) {
      yield {schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'private'};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once: true}));
    },
    start: vi.fn(), send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn()};
  const rootEdit = vi.fn();
  const host = {...adapter(), ...publishedTranscript(parent,[],0), listThreads: async () => [parent], sideConversations: side, editLastMessage: rootEdit};
  const root = document.createElement('div'); root.style.height = '100vh'; document.body.append(root);
  const dispose = render(() => <TestFlowerSurface adapter={host} copy={labels} notify={vi.fn()}
    focusThreadRequest={{request_id: 'actions', thread_id: parent.thread_id}} />,root);
  onTestFinished(() => {dispose();root.remove();});
  await openThreadStatus(root);
  await userEvent.click(root.querySelector('.flower-side-trigger')!);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  await waitFor(() => !!root.querySelector('.flower-side-message[data-role="user"]'));
  const row = root.querySelector<HTMLElement>('.flower-side-message[data-role="user"]')!;
  const footer = row.querySelector('.flower-message-action-row-user');
  expect(footer).not.toBeNull();
  expect(footer!.querySelector('time')?.dateTime).toBe(node.created_at);
  expect(footer!.querySelector('time')?.innerText).toBe('20-01-05 19:03');
  const copy = footer!.querySelector<HTMLButtonElement>('.flower-message-copy-button-user')!;
  const toggle = footer!.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
  const pencil = footer!.querySelector<HTMLButtonElement>('[data-flower-message-edit]')!;
  await userEvent.hover(root.querySelector('.flower-side-back')!);
  await expect.poll(() => getComputedStyle(copy).opacity).toBe('0');
  await userEvent.hover(row.querySelector('.flower-message-bubble-user')!);
  await expect.poll(() => getComputedStyle(copy).opacity).toBe('1');
  expect(pencil).not.toBeNull(); expect(prepare).not.toHaveBeenCalled();
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(() => clipboard.mockRestore());
  expect(copy.getAttribute('aria-label')).toBe(labels.chat.copyOriginal);
  const rects = [copy, toggle, pencil, footer!.querySelector('time')!].map(el => el.getBoundingClientRect());
  expect(Math.max(...rects.map(r => r.top))).toBeLessThan(Math.min(...rects.map(r => r.bottom)));
  toggle.click(); await waitFor(() => row.querySelector('strong')?.textContent === 'Private');
  copy.click(); await vi.waitFor(() => expect(clipboard).toHaveBeenCalledExactlyOnceWith(original));
  toggle.click(); await waitFor(() => row.querySelector('.flower-message-plain-text')?.textContent === original);
  pencil.click(); await waitFor(() => row.querySelector<HTMLTextAreaElement>('textarea')?.value === original);
  expect(messageEditor).toHaveBeenCalledWith(parent.thread_id,child.thread_id);
  expect(prepare).toHaveBeenCalledExactlyOnceWith(child.thread_id, expect.any(AbortSignal));
  row.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.click();
  const controls = [...row.querySelectorAll('.flower-message-action-row-user button, .flower-message-action-row-user time')];
  expect(controls).toHaveLength(5);
  const bounds = controls.map(control => control.getBoundingClientRect());
  const rowBounds = row.getBoundingClientRect();
  expect(Math.max(...bounds.map(r => r.top))).toBeLessThan(Math.min(...bounds.map(r => r.bottom)));
  expect(Math.min(...bounds.map(r => r.left))).toBeGreaterThanOrEqual(rowBounds.left);
  expect(Math.max(...bounds.map(r => r.right))).toBeLessThanOrEqual(rowBounds.right);
  row.querySelector<HTMLButtonElement>(`[aria-label="${labels.chat.messageEditPrevious}"]`)!.click();
  await waitFor(() => !!document.querySelector('.flower-message-version-dialog'));
  expect(history).toHaveBeenCalledExactlyOnceWith(child.thread_id,'previous',expect.any(AbortSignal));
  const restore = [...document.querySelectorAll<HTMLButtonElement>('.flower-message-version-dialog button')].find(button => button.textContent === labels.chat.messageEditUseVersion)!;
  restore.click(); await waitFor(() => row.querySelector<HTMLTextAreaElement>('textarea')?.value === 'Earlier private question');
  expect(edit).not.toHaveBeenCalled();
  const picker = row.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(picker,'files',{value:[new File(['private'],'child.txt',{type:'text/plain'})]});
  picker.dispatchEvent(new Event('change', {bubbles:true}));
  await waitFor(() => !!row.querySelector('[data-attachment-status="upload_error"]'));
  row.querySelector<HTMLButtonElement>('[aria-label="Retry upload"]')!.click();
  await waitFor(() => !!row.querySelector('[data-attachment-status="staged_ready"]'));
  expect(createScope).toHaveBeenCalledExactlyOnceWith(child.thread_id, {kind:'thread'});
  expect(upload).toHaveBeenCalledTimes(2);
  expect(upload.mock.calls.map(([input]) => input.staging_scope)).toEqual([fileScope,fileScope]);
  row.querySelector<HTMLButtonElement>('.flower-attachment-preview-trigger')!.click();
  await vi.waitFor(() => expect(preview).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({attachment_id:'private-file'}), fileScope, expect.any(AbortSignal)));
  document.querySelector<HTMLButtonElement>('.flower-attachment-preview-window [aria-label="Close"]')!.click();
  row.querySelector<HTMLButtonElement>('[data-flower-primary-action="send"]')!.click();
  await vi.waitFor(() => expect(edit).toHaveBeenCalledExactlyOnceWith(child.thread_id,expect.objectContaining({item_id: node.key.id, prompt: 'Earlier private question', restore_revision_key:'previous', staging_scope:fileScope, attachment_ids:['private-file']})));
  await vi.waitFor(() => expect(release).toHaveBeenCalledExactlyOnceWith(fileScope));
  expect(rootEdit).not.toHaveBeenCalled();
});

it('resumes only the displayed private execution from its empty composer', async () => {
  await page.viewport(1400, 850);
  const parent = thread({thread_id: 'parent', persistent_side_threads: 'create', status: 'canceled', settings_revision: 31});
  const child = thread({thread_id: 'private-stopped', status: 'canceled', settings_revision: 17});
  const current = {activity: 'idle', can_resume: true, last_outcome: 'cancelled', turn_id: 'turn', run_id: 'run'} as const;
  const history = publishedTranscript(child, [], 0, {current});
  const release = deferred<void>();
  const resume = vi.fn(() => release.promise), send = vi.fn(), resumeParent = vi.fn();
  const side: SideConversationAdapter = {resume, send, reading: reader, list: async () => ({threads: [child]}),
    open: (_parent, id, request, signal) => history.loadHistory(id, request, signal),
    async *connect(_parent, _child, signal) {
      yield {schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'private'};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once: true}));
    }, start: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn()};
  const host = {...adapter(), ...publishedTranscript(parent, [], 0, {current}),
    listThreads: async () => [parent], resumeThread: resumeParent, sideConversations: side};
  const root = document.createElement('div'); root.style.height = '100vh'; document.body.append(root);
  const dispose = render(() => <TestFlowerSurface adapter={host} copy={labels} notify={vi.fn()}
    focusThreadRequest={{request_id: 'open', thread_id: parent.thread_id}} />, root);
  onTestFinished(() => { dispose(); root.remove(); });
  await openThreadStatus(root);
  await userEvent.click(root.querySelector('.flower-side-trigger')!);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const primary = () => root.querySelector<HTMLButtonElement>('.flower-side-compose [data-flower-primary-action]');
  await expect.poll(() => primary()?.dataset.flowerPrimaryAction).toBe('resume');
  const input = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  expect(primary()!.getAttribute('aria-label')).toBe(labels.chat.resumeTask);
  const parentButton = root.querySelector<HTMLButtonElement>('.flower-chat-bottom-dock [data-flower-primary-action="resume"]')!;
  expect(primary()!.className).toBe(parentButton.className);
  expect(primary()!.querySelector('svg')?.innerHTML).toBe(parentButton.querySelector('svg')?.innerHTML);
  input.focus(); await userEvent.keyboard('{Enter}');
  expect(resume).not.toHaveBeenCalled();
  primary()!.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
  for (const text of [' ', 'New instruction']) {
    input.value = text; input.dispatchEvent(new Event('input', {bubbles: true}));
    expect(primary()?.dataset.flowerPrimaryAction).toBe('send');
    expect(primary()?.disabled).toBe(!text.trim());
  }
  primary()!.click();
  expect(send).not.toHaveBeenCalled(); expect(resume).not.toHaveBeenCalled();
  input.value = ''; input.dispatchEvent(new Event('input', {bubbles: true}));
  primary()!.focus(); await userEvent.keyboard('{Enter}'); primary()!.click();
  expect(primary()!.disabled).toBe(true);
  expect(resume).toHaveBeenCalledExactlyOnceWith('parent', child.thread_id,
    {turn_id: 'turn', run_id: 'run', expected_settings_revision: 17});
  expect(resumeParent).not.toHaveBeenCalled();
  expect(parentButton.disabled).toBe(false);
  release.resolve();
});

it.each([true, false])('keeps live tools in the private turn without exposing reasoning (published: %s)', async hasPublishedTurn => {
  const child = thread({thread_id: 'private-process', messages: []});
  const process: ReadingNode = {key: {kind: 'process', id: 'turn'}, turn_id: 'turn', run_id: 'run', revision: 1, created_at: new Date(1).toISOString()};
  const history = publishedTranscript(child, hasPublishedTurn ? [process] : [], 0, {
    children: new Map([['turn', []]]),
    turns: {turn: {run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0}},
    current: {activity: 'active', run_progress: {phase: 'streaming'}, turn_id: 'turn', run_id: 'run',
      turns: [{turn_id: 'turn', run_id: 'run', started_at: process.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, final_item_ids: [], final_boundary_complete: false}], items: [
      {id: 'call', kind: 'tool', turn_id: 'turn', run_id: 'run', ordinal: 1, activity: {item_id: 'call', tool_id: 'call', tool_name: 'terminal_exec', kind: 'tool', status: 'running', presentation: {renderer: 'terminal', description: 'Check the harbor'}}},
      {id: 'thought', kind: 'thinking', live: true, turn_id: 'turn', run_id: 'run', ordinal: 2, text: 'Inspect the tide chart'},
    ]},
  });
  const transport = reader();
  transport.page.mockImplementation(history.reading.page);
  const settle = deferred<void>(), releaseStop = deferred<void>();
  const stop = vi.fn(() => releaseStop.promise);
  let window: Awaited<ReturnType<SideConversationAdapter['open']>>['current']['window'];
  const root = mountPrivateReader(child, [process], transport, {
    open: async (_parent, id, request, signal) => {
      const view = await history.loadHistory(id, request, signal);
      window = view.current.window;
      return view;
    }, stop,
    async *connect(_parent, id, signal) {
      yield {schema_version: 3, kind: 'ready', observer_id: 'private-observer', baseline_complete: true};
      await settle.promise;
      yield {schema_version: 3, kind: 'thread.batch', reading_revision: 1, thread_id: id, window,
        current: {thread_id: id, view_version: 2, activity: 'idle', items: []}};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once: true}));
    },
  });
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const rows = () => [...root.querySelectorAll<HTMLElement>('[data-flower-turn-id="turn"]')];
  if (hasPublishedTurn) {
    const control = () => root.querySelector<HTMLButtonElement>('.flower-turn-summary-button');
    await expect.poll(() => control()?.textContent).toContain(labels.chat.turnProcess.toolCalls(1));
    if (control()!.getAttribute('aria-expanded') === 'false') await userEvent.click(control()!);
  }
  await expect.poll(() => rows().map(row => row.innerText).join(' ')).toContain('Check the harbor');
  expect(root.textContent).not.toContain('Inspect the tide chart');
  expect(root.querySelector('button[aria-label="' + labels.chat.expandThinking + '"]')).toBeNull();
  const progress = root.querySelector('.flower-side-conversation .flower-model-status-lane');
  expect(progress?.querySelector('[role="status"]')?.textContent).toBe(labels.chat.thinkingActiveLabel);
  expect(progress?.querySelector('[data-redi-scene="think"]')).not.toBeNull();
  expect(progress?.querySelectorAll('[data-redi-scene]')).toHaveLength(1);
  const reservedHeight = progress!.getBoundingClientRect().height;
  expect(progress?.closest('.flower-side-transcript')).toBeNull();
  expect(root.querySelector('.flower-side-message')).toBeNull();
  expect(root.querySelector('[data-flower-primary-action="stop"]')).toBeTruthy();
  const input = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  input.value = 'Keep my draft'; input.dispatchEvent(new Event('input', {bubbles: true}));
  const stopButton = root.querySelector<HTMLButtonElement>('.flower-side-compose .flower-composer-stop-inline')!;
  expect(root.querySelector('.flower-side-compose button[aria-label="' + labels.chat.send + '"]')).toBeTruthy();
  await userEvent.click(stopButton);
  expect(stop).toHaveBeenCalledExactlyOnceWith('parent', child.thread_id, {expected_turn_id: 'turn', expected_run_id: 'run', client_request_id: expect.any(String)});
  settle.resolve();
  await expect.poll(() => root.querySelector('.flower-side-conversation .flower-model-status-indicator')).toBeNull();
  expect(progress!.textContent).toBe('');
  expect(progress!.getBoundingClientRect().height).toBe(reservedHeight);
  expect(root.querySelector('.flower-side-compose button[aria-label="' + labels.chat.stop + '"]')).toBeNull();
  expect(input.value).toBe('Keep my draft');
  releaseStop.resolve();
});

it('keeps transcript spacing and fetch headings consistent across parent and private panes', async () => {
  await page.viewport(1400, 850);
  const locale = 'zh-CN';
  const helpers = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const copy = createLocalizedFlowerSurfaceCopy({locale, t: (key, params) => helpers.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => helpers.tn(key as EnvAppTranslationKey, count, params)});
  const urls = ['native-chat', 'session-history', 'reading/'.repeat(24) + 'source'].map(path => 'https://example.test/docs/' + path);
  function conversation(id: string) {
    const seed = thread({thread_id: id, persistent_side_threads: 'create', messages: []});
    const common = {turn_id: 'turn-' + id, run_id: 'run-' + id, revision: 1, created_at: new Date(1).toISOString()};
    const group: ReadingNode = {...common, key: {kind: 'sequence', id: 'fetches'}, tool_count: 3};
    const members: ReadingNode[] = urls.map((url, i) => ({...common, key: {kind: 'item', id: 'fetch-' + i},
      tool: {name: 'web_fetch', status: 'success', renderer: 'web_fetch', target_url: url}}));
    members.splice(1, 0, {...common, key: {kind: 'item', id: 'private-thought'}, item: {kind: 'thinking', canonical_ordinal: 3,
      text: 'Do not render these bytes', thinking_detail_bytes: new TextEncoder().encode('核对文档来源。').length,
      output_started_at: '2026-12-01T10:00:00Z', output_ended_at: '2026-12-01T10:00:01.200Z'}});
    const history = publishedTranscript(seed, [messageNode('intro', '开始读取文档。'), group, messageNode('answer', '文档已读取。')], 0,
      {children: new Map([['fetches', members]])});
    return {seed, history};
  }
  const parent = conversation('parent'), child = conversation('private');
  const structure = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityStructure']>>(async (threadID, request) => ({
    thread_id: threadID, item_id: request.item_id, turn_id: 'turn-' + threadID, run_id: 'run-' + threadID, version: 'v1',
    field: {path: '/payload', kind: 'object', count: 1}, children: [{path: '/payload/content_preview', kind: 'string', bytes: ('Result for ' + threadID).length}], next: 1, has_more: false,
  }));
  const value = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (threadID, request) => ({
    thread_id: threadID, item_id: request.item_id, turn_id: 'turn-' + threadID, run_id: 'run-' + threadID,
    path: request.path, value: {content_preview: 'Result for ' + threadID},
  }));
  const loadBody = () => vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (thread_id, request) => ({...request,
    thread_id, bytes: request.through_bytes, text: thread_id === 'private' ? '核对文档来源。' : '检查文档内容。'}));
  const mainBody = loadBody(), sideBody = loadBody();
  const read = {...reader(), ...child.history.reading, loadHistoryBody: sideBody, loadActivityStructure: structure, loadActivityValue: value};
  const side: SideConversationAdapter = {reading: () => read, open: (_parent, id, req, signal) => child.history.loadHistory(id, req, signal),
    list: async () => ({threads: [child.seed]}), async *connect(_parent, _child, signal) {
      yield {schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'private'};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once: true}));
    }, start: vi.fn(), send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn()};
  const host = {...adapter(), ...parent.history, loadHistoryBody: mainBody, loadActivityStructure: structure, loadActivityValue: value,
    listThreads: async () => [parent.seed], sideConversations: side};
  const root = document.createElement('div'); root.style.height = '100vh'; document.body.append(root);
  const dispose = render(() => <TestFlowerSurface adapter={host} copy={copy} notify={vi.fn()} focusThreadRequest={{request_id: 'open', thread_id: 'parent'}}/>, root);
  onTestFinished(() => { dispose(); root.remove(); });
  await openThreadStatus(root);
  await userEvent.click(root.querySelector('.flower-side-trigger')!);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const contentGaps: number[][] = [];
  for (const selector of ['.flower-chat-transcript', '.flower-side-transcript']) {
    const pane = root.querySelector<HTMLElement>(selector)!;
    const toggle = () => pane.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle');
    await expect.poll(() => toggle()?.innerText).toContain(copy.chat.turnProcess.toolCalls(3));
    expect(pane.querySelector('.flower-thinking-record')).toBeNull();
    const intro = pane.querySelector<HTMLElement>('[data-flower-reading-item="intro"] .flower-message-row')!.getBoundingClientRect();
    const summary = toggle()!.getBoundingClientRect();
    const answer = pane.querySelector<HTMLElement>('[data-flower-reading-item="answer"] .flower-message-row')!.getBoundingClientRect();
    contentGaps.push([summary.top - intro.bottom, answer.top - summary.bottom]);
    toggle()!.focus(); await userEvent.keyboard('{Enter}');
    const targets = () => [...pane.querySelectorAll<HTMLElement>('.flower-activity-inline-row .flower-activity-web-fetch-title-url')];
    await expect.poll(() => targets().map(el => el.title)).toEqual(urls);
    const note = pane.querySelector<HTMLElement>('.flower-thinking-record')!;
    expect(note.innerText).toContain('思考');
    expect(note.innerText).toContain('1.2 秒');
    expect(pane.innerHTML).not.toContain('Do not render these bytes');
    expect(Math.abs(note.getBoundingClientRect().left - pane.querySelector('.flower-activity-inline-icon')!.getBoundingClientRect().left)).toBeLessThanOrEqual(1);
    expect(note.compareDocumentPosition(targets()[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pane.querySelectorAll('.flower-activity-inline-icon svg')).toHaveLength(3);
    const rail = pane.querySelector<HTMLElement>('.flower-tool-sequence-rail')!.getBoundingClientRect();
    const icon = pane.querySelector<HTMLElement>('.flower-activity-inline-icon')!.getBoundingClientRect();
    expect(rail.width).toBeGreaterThan(0);
    expect(icon.left).toBeGreaterThan(rail.right);
    expect(targets().every(el => el.getBoundingClientRect().right <= pane.getBoundingClientRect().right + 1)).toBe(true);
    expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth + 1);
    const id = selector === '.flower-side-transcript' ? 'private' : 'parent';
    const body = id === 'private' ? sideBody : mainBody;
    expect(body).not.toHaveBeenCalled();
    await userEvent.click(note.querySelector('button')!);
    await expect.poll(() => note.querySelector('.flower-thinking-content')?.textContent).toBe(id === 'private' ? '核对文档来源。' : '检查文档内容。');
    expect(body.mock.calls[0]?.slice(0, 2)).toMatchObject([id, {item_id: 'private-thought', field: 'reasoning',
      reading: {parent: {kind: 'sequence', id: 'fetches'}, generation: 1, revision: 1}}]);
    expect(pane.innerHTML).not.toContain('Do not render these bytes');
    expect(structure.mock.calls.filter(([owner]) => owner === id)).toEqual([]);
    const details = pane.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="fetch-1"] button[aria-expanded]')!;
    await userEvent.click(details);
    await expect.poll(() => pane.querySelector('.flower-activity-web-fetch-preview')?.textContent).toContain('Result for ' + id);
    expect(structure.mock.calls.at(-1)?.slice(0, 2)).toMatchObject([id, {item_id: 'fetch-1', reading: {generation: 1, revision: 1}}]);
    expect(value.mock.calls.at(-1)?.[0]).toBe(id);
    if (id === 'private') await page.screenshot({path: '__screenshots__/private-fetch-details-zh.png'});
    toggle()!.focus();
    await userEvent.keyboard('{Enter}');
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());
  }
  expect(contentGaps).toEqual([[12, 12], [12, 12]]);
});

it.each(['pending', 'answered', 'deferred'] as const)('spaces only visible interaction rows between distinct tool groups in both panes (%s)', async state => {
  await page.viewport(1400, 850);
  await motion.emulateMediaPreferences({reducedMotion: 'reduce'});
  const common = {turn_id: 'turn', run_id: 'run', revision: 1, created_at: new Date(1).toISOString()};
  const process: ReadingNode = {...common, key: {kind: 'process', id: 'turn'}, tool_count: 5};
  const groups: ReadingNode[] = [2, 3].map(count => ({...common, key: {kind: 'sequence', id: `group-${count}`}, tool_count: count}));
  const pending = {turn_id: common.turn_id, run_id: common.run_id, id: 'reply', kind: 'input' as const, resolved: false,
    input: {summary: '', questions: [{id: 'choice', kind: 'write', prompt: 'Which chart?'}]}};
  const interaction: ReadingNode = {...common, key: {kind: 'item', id: 'reply'}, item: {kind: 'interaction', canonical_ordinal: 3,
    ...(state === 'deferred' ? {deferred: {interaction: true, sha256: 'a'.repeat(64)}} : {interaction: state === 'pending' ? pending :
      {...pending, resolved: true, resolution: {accepted: true, input: {choice: 'Harbor chart'}}}})}};
  const children = new Map<string, ReadingNode[]>([['turn', [groups[0], interaction, groups[1]]]]);
  for (const group of groups) children.set(group.key.id, Array.from({length: group.tool_count!}, (_, index) => ({...common,
    key: {kind: 'item', id: `${group.key.id}-${index}`}, tool: {name: 'read_file', status: 'success'}})));
  const parent = thread({thread_id: 'parent', persistent_side_threads: 'create', messages: []}), child = thread({thread_id: 'private', messages: []});
  const parentHistory = publishedTranscript(parent, [process], 0, {children});
  const childHistory = publishedTranscript(child, [process], 0, {children});
  const loadDetails = async () => ({interaction: pending});
  const side: SideConversationAdapter = {reading: () => ({...reader(), ...childHistory.reading, details: loadDetails}), list: async () => ({threads: [child]}),
    open: (_parent, id, request, signal) => childHistory.loadHistory(id, request, signal),
    async *connect(_parent, _child, signal) {
      yield {schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'private'};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once: true}));
    }, start: vi.fn(), send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn()};
  const root = renderSurfaceWithAdapterProps({...adapter(), ...parentHistory, reading: {...parentHistory.reading, details: loadDetails}, listThreads: async () => [parent], sideConversations: side},
    {focusThreadRequest: {request_id: 'open', thread_id: parent.thread_id}});
  await openThreadStatus(root);
  await userEvent.click(root.querySelector('.flower-side-trigger')!);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const measurements: number[][] = [];
  for (const selector of ['.flower-chat-transcript', '.flower-side-transcript']) {
    const pane = root.querySelector<HTMLElement>(selector)!;
    await waitFor(() => !!pane.querySelector('.flower-turn-summary-button'));
    const header = pane.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    if (header.getAttribute('aria-expanded') === 'false') await userEvent.click(header);
    const buttons = () => [...pane.querySelectorAll<HTMLButtonElement>('.flower-tool-sequence-toggle')];
    await expect.poll(() => buttons().map(button => button.textContent?.trim())).toEqual([2, 3].map(labels.chat.turnProcess.toolCalls));
    const [before, after] = buttons();
    const receipt = pane.querySelector<HTMLElement>('[data-flower-message-id="reply"]');
    const details = pane.querySelector<HTMLElement>('[data-flower-reading-item="reply"] .flower-history-gap-button');
    if (state === 'answered') expect(receipt?.textContent).toContain('Harbor chart'); else expect(receipt).toBeNull();
    if (state === 'deferred') expect(details?.textContent).toBe(labels.chat.history.expand); else expect(details).toBeNull();
    const rows = [header, before, ...(receipt ? [receipt] : details ? [details] : []), after].map(row => row.getBoundingClientRect());
    measurements.push(rows.slice(1).map((row, index) => row.top - rows[index].bottom));
    if (details) {
      await userEvent.click(details);
      await expect.poll(() => details.isConnected).toBe(false);
      expect(after.getBoundingClientRect().top - before.getBoundingClientRect().bottom).toBe(12);
    }
    await userEvent.click(before);
    expect(before.getAttribute('aria-expanded')).toBe('true');
    expect(after.getAttribute('aria-expanded')).toBe('false');
  }
  const expected = state === 'pending' ? [12, 12] : [12, 12, 12];
  expect(measurements).toEqual([expected, expected]);
});

it('retries a failed private body from the floating notice using the authorized child endpoint', async () => {
  const child = thread({thread_id: 'private-body-retry', messages: []});
  const text = 'Ready after retry.';
  const answer: ReadingNode = {...messageNode('answer', ''), item: {kind: 'assistant', canonical_ordinal: 2, final: true,
    body: {field: 'content', source_id: 'answer', bytes: text.length, preview_bytes: 0}}};
  const transport = reader();
  transport.loadHistoryBody.mockRejectedValueOnce(Object.assign(new Error('Invalid response'), {status: 422}))
    .mockImplementation(async (id, request) => fixtureChunk(id, request, text));
  const root = mountPrivateReader(child, [answer], transport);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const retry = () => root.querySelector<HTMLButtonElement>('.flower-side-detail .flower-chat-notices .flower-history-navigation button');
  await waitFor(() => !!retry());
  const viewport = root.querySelector('.flower-side-transcript');
  await userEvent.click(retry()!);
  await expect.poll(() => viewport?.textContent).toContain(text);
  expect(retry()).toBeNull();
  expect(transport.loadHistoryBody.mock.calls.map(([id]) => id)).toEqual([child.thread_id, child.thread_id]);
});

it('retires the private reader when a reconnect loses authorization', async () => {
  const child = thread({thread_id: 'private-authorization'});
  const answer = messageNode('answer', 'Authorized reply');
  const interrupt = deferred<void>();
  const open = vi.fn<SideConversationAdapter['open']>().mockResolvedValueOnce(published(child, [answer]))
    .mockRejectedValue(Object.assign(new Error('Access revoked'), {status: 403}));
  const root = mountPrivateReader(child, [answer], reader(), {open,
    async *connect(_parent, _child, signal) {
      yield {schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'scoped-reader'};
      if (open.mock.calls.length === 1) await interrupt.promise;
      else if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once: true}));
    },
  });
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  await expect.poll(() => root.textContent).toContain('Authorized reply');
  interrupt.resolve();
  const retry = () => root.querySelector<HTMLButtonElement>('.flower-chat-notices .flower-side-failure .flower-failure-retry');
  await waitFor(() => !!retry());
  expect(root.textContent).not.toContain('Authorized reply');
  expect(root.querySelector('.flower-side-transcript [role=alert]')).toBeNull();
  expect(open).toHaveBeenCalledTimes(2);
  open.mockResolvedValueOnce(published(child, [answer]));
  await userEvent.click(retry()!);
  await expect.poll(() => root.textContent).toContain('Authorized reply');
  expect(retry()).toBeNull();
  expect(open).toHaveBeenCalledTimes(3);
});

it('reads public prose from the selected private child without fetching saved reasoning', async () => {
  const child = thread({thread_id: 'saved-thinking', messages: []});
  const text = 'Use the last tide reading';
  const thought: ReadingNode = {...messageNode('thought', ''), item: {kind: 'thinking', canonical_ordinal: 2,
    body: {field: 'text', run_id: 'run-a', bytes: text.length, preview_bytes: 0}}};
  const transport = reader();
  const publicText = 'The harbor is clear.';
  const answer: ReadingNode = {...messageNode('answer', ''), item: {kind: 'assistant', canonical_ordinal: 3, final: true,
    body: {field: 'content', source_id: 'answer', bytes: publicText.length, preview_bytes: 0}}};
  transport.loadHistoryBody.mockImplementation(async (id, request) => fixtureChunk(id, request, request.item_id === 'answer' ? publicText : text));
  const root = mountPrivateReader(child, [thought, answer], transport);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  await expect.poll(() => root.querySelector('[data-flower-reading-item="answer"]')?.textContent).toContain(publicText);
  expect(root.querySelector('[data-flower-reading-item="thought"]')).toBeNull();
  expect(root.textContent).not.toContain(text);
  expect(transport.loadHistoryBody.mock.calls.map(([id, request]) => [id, request.item_id])).toEqual([[child.thread_id, 'answer']]);
});

it('uses the conversation keyboard for composition, steering and explicit queueing', async () => {
  const child = thread({thread_id: 'keyboard-child'});
  const send = vi.fn<SideConversationAdapter['send']>(async () => {});
  const root = mountPrivateReader(child, [messageNode('answer', 'Ready')], reader(), { send });
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  await waitFor(() => !!root.querySelector('[data-flower-reading-item="answer"]'));
  const field = root.querySelector('textarea')!;
  const fill = (text: string) => { field.value = text; field.dispatchEvent(new Event('input', {bubbles: true})); };
  const enter = (modifiers: KeyboardEventInit = {}) => field.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true, cancelable: true, ...modifiers,
  }));
  fill('Harbor');
  field.dispatchEvent(new CompositionEvent('compositionstart', {bubbles: true}));
  enter();
  field.dispatchEvent(new CompositionEvent('compositionend', {bubbles: true}));
  enter({keyCode: 229}); enter({isComposing: true}); enter({shiftKey: true});
  expect(field.value).toBe('Harbor');
  expect(send).not.toHaveBeenCalled();
  enter(); await waitFor(() => send.mock.calls.length === 1);
  fill('Next'); enter({ctrlKey: true}); await waitFor(() => send.mock.calls.length === 2);
  fill('Click'); await userEvent.click(root.querySelector('.flower-composer-submit')!);
  expect(send.mock.calls.map(([parent, id, command]) => [parent, id, command.input.text, command])).toMatchObject([
    ['parent', child.thread_id, 'Harbor', {submission_mode: 'steer'}],
    ['parent', child.thread_id, 'Next', {submission_mode: 'queue'}],
    ['parent', child.thread_id, 'Click', {submission_mode: 'steer'}],
  ]);
});

it('lets a published private follow-up confirm delivery before a late transport error', async () => {
  const child = thread({thread_id: 'published-follow-up'});
  const answer = messageNode('answer', 'Ready');
  const ack = deferred<void>();
  const send = vi.fn<SideConversationAdapter['send']>(() => ack.promise);
  const root = mountPrivateReader(child, [answer], reader(), {send, open: async () => {
    const input = send.mock.lastCall?.[2];
    if (!input) return published(child, [answer]);
    const user = messageNode(`user:${input.client_request_id}`, input.input.text);
    return published(child, [answer, {...user, item: {...user.item!, kind: 'user', canonical_ordinal: 3}}]);
  }});
  const open = async () => {
    await waitFor(() => !!root.querySelector('.flower-side-row'));
    await userEvent.click(root.querySelector('.flower-side-row')!);
    await waitFor(() => !!root.querySelector('[data-flower-reading-item="answer"]'));
  };
  const type = (text: string) => {
    const field = root.querySelector<HTMLTextAreaElement>('textarea')!;
    field.value = text; field.dispatchEvent(new Event('input', {bubbles: true}));
  };
  const submit = () => root.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
  await open(); type('Sent once'); await userEvent.click(submit());
  await waitFor(() => send.mock.calls.length === 1); type('My next question');
  await userEvent.click(root.querySelector(`header button[aria-label="${labels.threadList.sideChats}"]`)!);
  await open();
  expect(root.querySelector('textarea')!.value).toBe('My next question');
  expect(submit().disabled).toBe(false);
  ack.reject(new Error('Response lost after publication'));
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(root.querySelectorAll('.flower-message-row-user')).toHaveLength(1);
  expect(root.querySelector(`button[aria-label="${labels.chat.retrySend}"]`)).toBeNull();
  expect(root.textContent).not.toContain('Response lost after publication');
  expect(send).toHaveBeenCalledTimes(1);
});

it('decodes a historical image through the selected private conversation', async () => {
  const child = thread({ thread_id: 'private-images' });
  const source = '/_redeven_proxy/api/ai/uploads/upl_diagram?thread_id=private-images&turn_id=turn-a';
  const node = messageNode('user:sent', '');
  const image = { name: 'diagram.svg', mime_type: 'image/svg+xml', url: source, size_bytes: 100 };
  const load = vi.fn(async () => new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="12"/>'], { type: image.mime_type }));
  const root = mountPrivateReader(child, [{ ...node, item: { ...node.item!, kind: 'user', attachments: [image] } }], reader(), {}, load);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  await waitFor(() => root.querySelector<HTMLImageElement>('.flower-side-message img')?.naturalWidth === 10);
  expect(load).toHaveBeenCalledWith({ url: `${source}&preview=1&side_parent_id=parent`, signal: expect.any(AbortSignal) });
});

it('opens the selected private conversation with its admitted queue', async () => {
  const child = thread({ thread_id: 'private-queue', queued_turns: [
    {queue_id: 'queue-7', request_key: 'request-7', prompt: 'Review the inlet', created_at_ms: 1},
  ] });
  const root = mountPrivateReader(child, [messageNode('answer', 'Ready')]);
  for (let visit = 0; visit < 2; visit++) {
    await waitFor(() => !!root.querySelector('.flower-side-row'));
    await userEvent.click(root.querySelector('.flower-side-row')!);
    await waitFor(() => !!root.querySelector('[data-flower-reading-item="answer"]'));
    const queued = root.querySelector('[data-flower-queued-turn-id="queue-7"]');
    expect(queued?.textContent).toContain('Review the inlet');
    expect(queued?.textContent).toContain(labels.chat.pendingQueued);
    await userEvent.click(root.querySelector(`header button[aria-label="${labels.threadList.sideChats}"]`)!);
  }
});

it('switches private assistant HTML and SVG fences between preview and exact source without enabling file previews', async () => {
  const html = '<p>Private harbor map</p>';
  const svg = '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5"/></svg>';
  const content = ['```html', html, '```', '', '```svg', svg, '```', '', '[Local report](./report.html)'].join('\n');
  const question = messageNode('question', content);
  const root = mountPrivateReader(thread({ thread_id: 'private-previews' }), [
    { ...question, item: { ...question.item!, kind: 'user', canonical_ordinal: 1 } }, messageNode('answer', content),
  ]);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const row = (id: string) => root.querySelector(`[data-flower-reading-item="${id}"]`);
  await expect.poll(() => row('answer')?.querySelector('.flower-chat-md-link')?.getAttribute('href')).toBe('./report.html');
  expect(row('question')?.querySelector('.flower-message-plain-text')?.textContent).toBe(content);
  expect(row('question')?.querySelector('iframe, [data-flower-svg-preview]')).toBeNull();
  const answer = row('answer')!;
  await expect.poll(() => answer.querySelector('[data-flower-svg-preview] svg circle') !== null).toBe(true);
  const diagram = answer.querySelector<HTMLElement>('[data-flower-svg-preview]')!;
  const svgToggle = diagram.querySelector<HTMLButtonElement>('button.flower-chat-svg-toggle')!;
  expect(answer.querySelectorAll('[data-floe-markdown-media]')).toHaveLength(1);
  expect(answer.querySelector('.flower-chat-md-link')?.getAttribute('href')).toBe('./report.html');
  await userEvent.click(svgToggle);
  expect(diagram.dataset.view).toBe('source');
  expect(diagram.querySelector('pre > code')?.textContent).toBe(svg);
  await userEvent.click(svgToggle);
  expect(diagram.dataset.view).toBe('preview');

  const canvas = answer.querySelector<HTMLElement>('.chat-html-canvas')!;
  canvas.scrollIntoView();
  await expect.poll(() => canvas.querySelector('iframe')?.getAttribute('sandbox')).toBe('allow-scripts allow-pointer-lock');
  const htmlToggle = canvas.querySelector<HTMLButtonElement>('[data-chat-media-action="source"]')!;
  await userEvent.click(htmlToggle);
  expect(canvas.dataset.view).toBe('source');
  expect(canvas.querySelector('.chat-html-source')?.textContent).toBe(html);
  await userEvent.click(htmlToggle);
  expect(canvas.dataset.view).toBe('preview');
  expect(answer.querySelectorAll('[data-media-kind="html"]')).toHaveLength(1);
});

it('automatically formats a complete bounded assistant reply in the selected private reader', async () => {
  const child = thread({ thread_id: 'private-markdown' });
  const body = 'Opening paragraph.'.padEnd(16 * 1024, ' ') + '\n\n**Harbor marker**';
  const node = messageNode('answer', '');
  const answer = { ...node, item: { ...node.item!, text: undefined, body: { field: 'content' as const,
    source_id: node.key.id, bytes: body.length, preview_bytes: 0 } } };
  const transport = reader();
  transport.loadHistoryBody.mockImplementation(async (id, input) => fixtureChunk(id, input, body));
  const root = mountPrivateReader(child, [answer], transport);
  await waitFor(() => !!root.querySelector('.flower-side-row'));
  await userEvent.click(root.querySelector('.flower-side-row')!);
  const item = () => root.querySelector('[data-flower-reading-item="answer"]');
  await waitFor(() => transport.loadHistoryBody.mock.calls.length > 0);
  await waitFor(() => item()?.querySelector('strong')?.textContent === 'Harbor marker');
  expect(item()?.querySelector('.flower-message-plain-text, .flower-history-body-control')).toBeNull();
  expect(transport.loadHistoryBody.mock.calls.map(([id, request]) => [id, request.offset_bytes])).toEqual([
    [child.thread_id, body.length], [child.thread_id, body.length - 16 * 1024],
  ]);
});

it('pages only the selected child and acknowledges its presented terminal tail', async () => {
  const read = vi.fn(async (_parent:string,_child:string,revision:number) => revision);
  const child = thread({thread_id:'side-child', read_status:{is_unread:true,snapshot:{activity_revision:7},read_state:{last_seen_activity_revision:0}}});
  const latest = messageNode('latest','latest'), cursor = {thread_id:child.thread_id,generation:1,parent:readingRoot,anchor:latest.key,scope:'scope'};
  const open = vi.fn<SideConversationAdapter['open']>(async () => published(child,[latest],cursor));
  const wire=reader();
  wire.page.mockResolvedValue({thread_id:child.thread_id,generation:1,parent:readingRoot,leaf_id:'leaf-1',nodes:[messageNode('earlier',['earlier',...Array(55).fill('Another paragraph.')].join('\n\n'))]});
  const reading=vi.fn((_p:string,_c:string)=>wire);
  const api = {open,reading,markRead:read,list:async()=>({threads:[child]}),async *connect(_p:string,_c:string,signal:AbortSignal){
    yield {schema_version:3 as const,kind:'ready' as const,baseline_complete:true,observer_id:'obs'};
    if(!signal.aborted) await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
  },start:vi.fn(),send:vi.fn(),stop:vi.fn(),remove:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const host={...adapter(),sideConversations:api};const root=document.createElement('div');document.body.append(root);
  const cover = document.createElement('div');
  Object.assign(cover.style,{position:'fixed',inset:'0',zIndex:'9999'});
  Object.assign(root.style,{display:'flex',height:'420px',width:'520px'});
  document.body.append(cover);
  const dispose=render(()=>{const panel=createFlowerSideConversations({parent:()=>'p',parentModel:()=>'m',canCreate:()=>true,adapter:()=>host,copy:()=>labels});panel.openList(root);return panel.body();},root);
  onTestFinished(()=>{dispose();root.remove();cover.remove();});
  await waitFor(()=>!!root.querySelector('.flower-side-row'));root.querySelector<HTMLButtonElement>('.flower-side-row')!.click();
  await waitFor(()=>root.querySelector('[data-flower-reading-item="latest"] .flower-side-message p')?.textContent==='latest');
  const button=(name:string)=>[...root.querySelectorAll('button')].find(b=>b.ariaLabel===name||b.textContent===name);
  const draft=root.querySelector('textarea')!;draft.value='Unsent';draft.dispatchEvent(new Event('input',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,150));expect(read).not.toHaveBeenCalled();
  button(labels.chat.history.older)?.click();
  await waitFor(()=>root.querySelector('.flower-side-message p')?.textContent==='earlier');
  expect(open).toHaveBeenCalledTimes(1);
  expect(open.mock.calls[0]?.slice(0,3)).toEqual(['p','side-child',{reading_tail:true,observer_id:'obs',reading_revision:1}]);
  expect(reading.mock.calls).toEqual([['p','side-child']]);
  expect(wire.page.mock.calls[0]?.slice(0,2)).toEqual(['side-child',expect.objectContaining({direction:'before',cursor})]);
  const viewport=root.querySelector<HTMLElement>('.flower-side-transcript')!;
  viewport.scrollTop=0; cover.remove();
  await new Promise(resolve=>setTimeout(resolve,150));expect(read).not.toHaveBeenCalled();
  document.body.append(cover); viewport.scrollTop=viewport.scrollHeight;
  await new Promise(resolve=>setTimeout(resolve,150));expect(read).not.toHaveBeenCalled();
  cover.remove();
  const marker=root.querySelector<HTMLElement>('.flower-side-message [aria-hidden="true"][style]');
  expect(marker).not.toBeNull();
  const box=marker!.getBoundingClientRect();
  expect(document.hasFocus(),document.activeElement?.outerHTML.slice(0,200)).toBe(true);
  expect(box.top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
  expect(box.bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom);
  expect(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2), JSON.stringify({box:box.toJSON(), viewport:viewport.getBoundingClientRect().toJSON(), top:viewport.scrollTop, focus:document.hasFocus()})).toBe(marker);
  await waitFor(()=>read.mock.calls.length>0);
  expect(read.mock.calls).toEqual([['p','side-child',7]]);
  expect(draft.value).toBe('Unsent');expect(api.send).not.toHaveBeenCalled();
});

it.each(['assistant', 'user'] as const)('freezes the full published source for a keyboard selection in a long %s message without sending on open', async role => {
  await page.viewport(1100,820);
  const parent=thread({messages:[],persistent_side_threads:'create'});
  const prefix = 'First line.\n' + 'Long line.\n'.repeat(6500) + 'The harbor ';
  // In the user case the final 16 KiB part starts inside the selected phrase.
  const text = prefix + (role === 'user' ? 'marker.'.padEnd(16384, 'x') : 'marker.');
  const bytes=new TextEncoder().encode(text), answer=messageNode('long','');
  const views=publishedTranscript(parent,[{...answer,item:{...answer.item!,kind:role,text:undefined,body:{field:'content',source_id:'long',bytes:bytes.length,preview_bytes:0}}}],0);
  const loadBody=vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistoryBody']>>(async (id,input) => fixtureChunk(id,input,text));
  const start=vi.fn<SideConversationAdapter['start']>().mockRejectedValue(Object.assign(new Error('Creation disabled'),{status:403,code:'SIDE_CREATION_DISABLED'}));
  const side:SideConversationAdapter={reading:reader,start,list:async()=>({threads:[]}),open:vi.fn(),send:vi.fn(),stop:vi.fn(),remove:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const base=adapter(), launch=vi.fn(base.launchTurn);
  const host={...base,...views,loadHistoryBody:loadBody,sideConversations:side,launchTurn:launch,listThreads:async()=>[parent]};
  const root=document.createElement('div');document.body.append(root);
  const notify=vi.fn();
  const dispose=render(()=><TestFlowerSurface adapter={host} notify={notify} focusThreadRequest={{request_id:'long',thread_id:parent.thread_id}}/>,root);
  onTestFinished(()=>{dispose();root.remove();});
  const passage = () => root.querySelector<HTMLElement>(`[data-flower-reading-item="long"] ${role === 'user' ? '[data-flower-passage-text]' : '.flower-chat-md-content'}`);
  await waitFor(() => !!passage()?.textContent?.includes('marker.'));
  if (role === 'user') {
    root.querySelector('[data-flower-reading-item="long"] [data-flower-prose-boundary="before"]')?.scrollIntoView({block:'center'});
    await waitFor(() => !!passage()?.textContent?.includes('The harbor '));
  }
  const range = document.createRange(), viewport = passage()!.closest<HTMLElement>('[tabindex="0"]')!;
  const walker = document.createTreeWalker(passage()!, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.textContent ?? '';
    if (value.includes('harbor')) range.setStart(node, value.indexOf('harbor'));
    if (value.includes('marker.')) range.setEnd(node, value.indexOf('marker.') + 'marker.'.length);
  }
  expect(range.toString()).toBe('harbor marker.');
  viewport.focus();const selection=document.getSelection()!;selection.removeAllRanges();selection.addRange(range);
  viewport.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}));
  const menu=(text:string)=>[...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(el=>el.textContent?.trim()===text);
  await waitFor(()=>!!menu(labels.threadList.askInSide));expect(menu(labels.threadList.quoteHere)).toBeDefined();
  expect(start).not.toHaveBeenCalled();expect(launch).not.toHaveBeenCalled();
  await userEvent.click(menu(labels.threadList.askInSide)!);
  await waitFor(()=>!!root.querySelector('.flower-side-compose blockquote') || notify.mock.calls.length>0);
  expect(notify).not.toHaveBeenCalled();
  expect(root.querySelector('.flower-side-compose blockquote')!.textContent?.trim()).toBe('harbor marker.');
  const field=root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;field.value='Check the marker.';field.dispatchEvent(new Event('input',{bubbles:true}));
  expect(start).not.toHaveBeenCalled();
  await userEvent.click(root.querySelector('.flower-side-compose-actions button:last-child')!);
  await waitFor(()=>start.mock.calls.length===1);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  expect(start.mock.calls[0]![0]).toBe(parent.thread_id);
  expect(start.mock.calls[0]![1].passages).toEqual([{item_id:'long',source_sha256:digest,reuse_snapshot:false,label:labels.threadList.quotedText,text:'harbor marker.'}]);
  expect(launch).not.toHaveBeenCalled();expect(side.send).not.toHaveBeenCalled();
});

it('keeps the admitted first question in the child until its published user row renders', async () => {
  await page.viewport(1500, 880);
  const locale = 'zh-CN';
  const helpers = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const copy = createLocalizedFlowerSurfaceCopy({locale, t: (key, params) => helpers.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => helpers.tn(key as EnvAppTranslationKey, count, params)});
  const child = thread({thread_id:'delayed-child'});
  const question = '现在工作到哪一步了？';
  const opening = deferred<Awaited<ReturnType<SideConversationAdapter['open']>>>();
  const receipt = deferred<Awaited<ReturnType<SideConversationAdapter['start']>>>();
  const start = vi.fn<SideConversationAdapter['start']>(() => receipt.promise);
  const api: SideConversationAdapter = {reading:reader,start,list:async()=>({threads:[]}),open:vi.fn(() => opening.promise),
    async *connect(_parent, _child, signal) {
      yield {schema_version:3,kind:'ready',observer_id:'child-observer',baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(done => signal.addEventListener('abort',() => done(),{once:true}));
    },markRead:vi.fn(),send:vi.fn(),stop:vi.fn(),remove:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const parent = thread({thread_id:'ordinary-parent',persistent_side_threads:'create',side_context_only:true,messages:[],status:'running',active_run_id:'parent-run',
    run_progress:{phase:'waiting_response',run_id:'parent-run',turn_id:'parent-turn'}});
  const base = adapter(), parentSend = vi.fn(base.launchTurn);
  const host = {
    ...base, listThreads: async () => [parent], loadThread: async () => liveBootstrap(parent), launchTurn: parentSend,
    sideConversations: api, loadTaskFiles: vi.fn(),
    listRunningCommands: async () => ['pnpm build', 'pnpm test'].map((command, index) => ({
      command, process_id: String(index), run_id: 'parent-run', started_at_ms: Date.now() - 4000, latest_seq: 0,
    })),
  };
  const root = document.createElement('div'); document.body.append(root);
  root.lang = locale;
  root.style.height = '100vh';
  const dispose = render(() => <TestFlowerSurface adapter={host} copy={copy} notify={vi.fn()} focusThreadRequest={{request_id:'parent',thread_id:parent.thread_id}}/>,root);
  onTestFinished(() => {dispose();root.remove();});
  await openThreadStatus(root);
  const newSide = () => root.querySelector<HTMLButtonElement>(`.flower-status-card button[aria-label="${copy.threadList.newSideChat}"]`)!;
  await userEvent.click(newSide());
  const field = root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  expect(document.activeElement).toBe(field);
  expect(start).not.toHaveBeenCalled();
  field.value = question; field.dispatchEvent(new Event('input',{bubbles:true}));
  await userEvent.click(root.querySelector('.flower-side-compose-actions button:last-child')!);
  await waitFor(() => start.mock.calls.length === 1);
  expect(start.mock.calls[0]![1].context_only).toBe(true);
  expect(start.mock.calls[0]![1].client_request_id).toMatch(/^side2-/);
  const status = () => root.querySelector('.flower-side-conversation .flower-model-status-indicator');
  expect(getComputedStyle(root.querySelector('.flower-side-transcript .flower-message-bubble-user')!).animationName).toBe('flower-message-arrival');
  expect(status()?.textContent).toContain(copy.chat.pendingSending);
  expect(status()?.hasAttribute('data-flower-progress-run-id')).toBe(false);
  const indicator = status()!.getBoundingClientRect();
  expect(indicator.height).toBeGreaterThan(0);
  expect(indicator.bottom).toBeLessThanOrEqual(field.getBoundingClientRect().top);
  await expectFlowerColumn(root.querySelector('.flower-chat-main')!);
  await expectFlowerColumn(root.querySelector('.flower-side-conversation')!, true);
  expect(status()!.contains(document.elementFromPoint(indicator.x + indicator.width / 2, indicator.y + indicator.height / 2))).toBe(true);
  await page.screenshot({path:'__screenshots__/private-first-send-progress-zh.png'});
  await openThreadStatus(root);
  const panel = root.querySelector<HTMLElement>('.flower-status-panel')!;
  await waitFor(() => getComputedStyle(panel).opacity === '1' && panel.querySelectorAll('.flower-status-row').length === 2);
  expect(panel.getBoundingClientRect().top).toBeCloseTo(root.querySelector('.flower-chat-header')!.getBoundingClientRect().bottom + 8, 0);
  await page.screenshot({ path: '__screenshots__/status-split-zh.png' });
  await userEvent.click(newSide());
  expect(start).toHaveBeenCalledTimes(1);
  receipt.resolve({parent_id:parent.thread_id, child_id:child.thread_id, first_turn_ack:{client_request_id:start.mock.calls[0]![1].client_request_id,kind:'start',turn_id:'turn-a',run_id:'run-a'}});
  await waitFor(() => vi.mocked(api.open).mock.calls.length > 0);
  expect(status()?.textContent).toContain(copy.chat.sendAcceptedSyncing);
  const transcript = root.querySelector('.flower-side-transcript')!;
  expect(transcript.textContent).toContain(question);
  expect(transcript.querySelector('[data-flower-selectable-passage]')).toBeNull();
  expect(api.markRead).not.toHaveBeenCalled();
  expect(parentSend).not.toHaveBeenCalled();
  expect([...root.querySelectorAll('.flower-chat-transcript .flower-message-row')].some(row => row.textContent?.includes(question))).toBe(false);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(start.mock.calls[0]![1].client_request_id)));
  const node = messageNode('user:side-send-'+Array.from(digest,b=>b.toString(16).padStart(2,'0')).join(''),question);
  opening.resolve(published(child,[{...node,item:{...node.item!,kind:'user'}}]));
  await waitFor(() => transcript.querySelector('[data-flower-reading-item] [data-flower-selectable-passage]')?.textContent?.includes(question) === true);
  expect(transcript.textContent?.split(question)).toHaveLength(2);
  expect(status()).toBeNull();
  expect(start).toHaveBeenCalledTimes(1);
});

it('preserves the new workspace draft when the previous workspace confirms deletion', async () => {
  const deletion = deferred<void>();
  const child = thread({thread_id:'child'});
  function workspace(label: string) {
    const api = {
      list: vi.fn(async () => ({threads:[child]})),
      open: vi.fn(async () => published(child, [messageNode('answer', label)])),
      async *connect(_parent: string, _child: string, signal: AbortSignal) {
        yield {schema_version:3 as const, kind:'ready' as const, observer_id:label, baseline_complete:true};
        if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once:true}));
      },
      remove: vi.fn(() => deletion.promise), reading:reader,
      start:vi.fn(), send:vi.fn(), stop:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn(),
    } satisfies SideConversationAdapter;
    return {...adapter(), sideConversations:api};
  }
  const first = workspace('First workspace'), second = workspace('Second workspace');
  const [host, setHost] = createSignal(first);
  const root = document.createElement('div'); document.body.append(root);
  let panel!: ReturnType<typeof createFlowerSideConversations>;
  const dispose = render(() => {
    panel = createFlowerSideConversations({parent:()=>'parent', parentModel:()=>'model', canCreate:()=>true, adapter:host, copy:()=>labels});
    return panel.body();
  }, root);
  onTestFinished(() => {dispose(); root.remove();});
  const openChild = async (label: string) => {
    panel.openList(root);
    await waitFor(() => !!root.querySelector('.flower-side-row'));
    await userEvent.click(root.querySelector('.flower-side-row')!);
    await waitFor(() => root.querySelector('.flower-side-message p')?.textContent === label);
  };
  await openChild('First workspace');
  await userEvent.click(root.querySelector(`[aria-label="${labels.threadList.deleteMenuAction}"]`)!);
  const confirm = () => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === labels.threadList.deleteConfirm);
  await waitFor(() => !!confirm());
  await userEvent.click(confirm()!);
  expect(first.sideConversations.remove).toHaveBeenCalledExactlyOnceWith('parent','child');
  setHost(second);
  await openChild('Second workspace');
  const field = root.querySelector('textarea')!;
  field.value = 'Keep my workspace draft'; field.dispatchEvent(new Event('input', {bubbles:true}));
  await Promise.resolve();
  const opens = second.sideConversations.open.mock.calls.length;
  deletion.resolve(); await deletion.promise; await new Promise(resolve => requestAnimationFrame(resolve));
  expect(field.value).toBe('Keep my workspace draft');
  expect(second.sideConversations.open).toHaveBeenCalledTimes(opens);
  expect(second.sideConversations.remove).not.toHaveBeenCalled();
  expect(second.sideConversations.send).not.toHaveBeenCalled();
});

it('confirms the visible tail independently of an in-flight receipt in another workspace', async () => {
  const child = thread({thread_id:'child', read_status:{is_unread:true,snapshot:{activity_revision:7},read_state:{last_seen_activity_revision:0}}});
  const workspace = (label:string) => {
    const receipt = deferred<number>();
    const markRead = vi.fn<NonNullable<SideConversationAdapter['markRead']>>(() => receipt.promise);
    const api:SideConversationAdapter = {list:async () => ({threads:[child]}), reading:reader,
      open:async () => published(child,[messageNode('answer',label)]),
      async *connect(_parent,_child,signal) {
        yield {schema_version:3,kind:'ready',baseline_complete:true,observer_id:label};
        if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
      }, markRead,start:vi.fn(),send:vi.fn(),stop:vi.fn(),remove:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
    return {host:{...adapter(),sideConversations:api},markRead,receipt};
  };
  const first = workspace('First tail'), second = workspace('Second tail');
  const [host,setHost] = createSignal(first.host);
  const root = document.createElement('div'); document.body.append(root);
  Object.assign(root.style,{display:'flex',height:'420px',width:'520px'});
  let panel!: ReturnType<typeof createFlowerSideConversations>;
  const dispose = render(() => {
    panel = createFlowerSideConversations({parent:()=>'parent',parentModel:()=>'model',canCreate:()=>true,adapter:host,copy:()=>labels});
    return panel.body();
  },root);
  onTestFinished(() => {dispose();root.remove();first.receipt.resolve(7);second.receipt.resolve(7);});
  const open = async (label:string) => {
    panel.openList(root);
    await waitFor(() => !!root.querySelector('.flower-side-row'));
    await userEvent.click(root.querySelector('.flower-side-row')!);
    await waitFor(() => root.querySelector('.flower-side-message p')?.textContent === label);
  };
  await open('First tail');
  await waitFor(() => first.markRead.mock.calls.length === 1);
  setHost(second.host);
  await open('Second tail');
  await waitFor(() => second.markRead.mock.calls.length === 1);
  first.receipt.resolve(7); await first.receipt.promise;
  await new Promise(resolve => requestAnimationFrame(resolve));
  window.dispatchEvent(new Event('focus'));
  expect(first.markRead.mock.calls).toEqual([['parent','child',7]]);
  expect(second.markRead.mock.calls).toEqual([['parent','child',7]]);
});

it.each(['light', 'dark'] as const)('reads long Chinese branch titles at 300px in %s mode', async mode => {
  await page.viewport(300, 320);
  const root = document.createElement('div');
  root.className = `flower-component-main ${mode}`;
  root.dataset.sideOpen = '';
  root.lang = 'zh-CN';
  root.style.height = '100vh';
  const preset = builtInShellThemePresets.find(theme => theme.mode === mode)!;
  for (const [token, value] of Object.entries(preset.semanticTokens ?? {})) if (value) root.style.setProperty(token, value);
  root.style.background = 'var(--background)'; root.style.color = 'var(--foreground)';
  document.body.append(root);
  const locale = 'zh-CN';
  const helpers = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const copy = createLocalizedFlowerSurfaceCopy({locale, t: (key, params) => helpers.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => helpers.tn(key as EnvAppTranslationKey, count, params)});
  const children = [
    thread({thread_id: 'branch-0', title: '当前 thread 的工作是否经过了实际环境中的端到端验收？', status: 'running', created_at_ms: Date.now() - 120_000}),
    thread({thread_id: 'branch-1', title: '确认其他智能体是否已添加 observe 工具', status: 'success', created_at_ms: Date.now() - 3_600_000}),
    thread({thread_id: 'branch-2', title: '检查浏览器连接', status: 'failed', created_at_ms: Date.now() - 86_400_000}),
    thread({thread_id: 'branch-3', title: '选择验收环境', status: 'waiting_user', created_at_ms: Date.now() - 86_400_000}),
    thread({thread_id: 'branch-4', title: '确认工作目录权限', status: 'waiting_approval', created_at_ms: Date.now() - 86_400_000}),
  ];
  const api: SideConversationAdapter = {list: async () => ({threads:children}), reading:reader, start:vi.fn(), open:vi.fn(), send:vi.fn(),
    stop:vi.fn(), remove:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn()};
  const host = {...adapter(), sideConversations:api};
  const dispose = render(() => {
    const panel = createFlowerSideConversations({parent:() => 'parent', parentModel:() => 'model', canCreate:() => true, adapter:() => host, copy:() => copy});
    panel.openList(root); return panel.body();
  }, root);
  onTestFinished(() => { dispose(); root.remove(); });
  await waitFor(() => root.querySelectorAll('.flower-side-row').length === children.length);
  root.querySelector('.flower-side-conversation')!.getAnimations().forEach(animation => animation.finish());
  const title = root.querySelector<HTMLElement>('.flower-side-row [title]')!;
  const action = root.querySelector<HTMLElement>('.flower-side-delete')!;
  expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth + 1);
  expect(title.getBoundingClientRect().height).toBeGreaterThan(parseFloat(getComputedStyle(title).fontSize) * 2);
  expect(action.getBoundingClientRect().top).toBeGreaterThanOrEqual(title.getBoundingClientRect().bottom);
  expect(action.getBoundingClientRect().right).toBeGreaterThanOrEqual(title.getBoundingClientRect().right);
  expect(root.scrollWidth).toBe(root.clientWidth);
  await page.screenshot({path:`__screenshots__/side-index-zh-${mode}.png`});
  await page.viewport(416, 404);
  await page.screenshot({path:`__screenshots__/side-list-${mode}.png`});
  action.focus();
  await waitFor(() => getComputedStyle(action).opacity === '1');
  expect(root.scrollWidth).toBe(root.clientWidth);
});

it('restores a child and its draft only for its parent and deletes a listed child by identity', async () => {
  const a = thread({thread_id: 'harbor-a', title: 'Harbor survey', status: 'failed'});
  const b = thread({thread_id: 'harbor-b', title: 'Tide chart'});
  const [parent, select] = createSignal('port');
  let children = [a, b];
  const remove = vi.fn(async (_parent: string, child: string) => { children = children.filter(row => row.thread_id !== child); });
  const api: SideConversationAdapter = {reading: reader, list: async id => ({threads: id === 'port' ? children : []}),
    open: vi.fn(async () => published(a, [messageNode('answer', 'Harbor measurements')])), remove,
    async *connect(_parent, _child, signal) {
      yield {schema_version:3, kind:'ready', observer_id:'reader', baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), {once:true}));
    }, start: vi.fn(), send: vi.fn(), stop: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn()};
  const host = {...adapter(), sideConversations: api};
  const root = document.createElement('div'); document.body.append(root);
  let panel!: ReturnType<typeof createFlowerSideConversations>;
  const dispose = render(() => {
    panel = createFlowerSideConversations({parent, adapter: () => host, copy: () => labels, canCreate: () => true, parentModel: () => 'model'});
    panel.openList(root); return <>{panel.active() && panel.body()}</>;
  }, root);
  onTestFinished(() => {dispose(); root.remove();});
  const rows = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-side-row')];
  await expect.poll(() => rows().length).toBe(2);
  const deleteB = () => rows()[1].parentElement!.querySelector<HTMLButtonElement>(`button[aria-label="${labels.threadList.deleteMenuAction}"]`);
  expect(deleteB()).toBeTruthy();
  await userEvent.click(deleteB()!);
  const dialog = page.getByRole('dialog');
  await expect.element(dialog).toHaveTextContent('Tide chart');
  await userEvent.keyboard('{Escape}');
  expect(remove).not.toHaveBeenCalled();
  await userEvent.click(deleteB()!);
  await dialog.getByRole('button', {name: labels.threadList.deleteConfirm}).click();
  await expect.poll(() => rows().length).toBe(1);
  expect(remove).toHaveBeenCalledExactlyOnceWith('port', 'harbor-b');
  expect(api.open).not.toHaveBeenCalled();
  await userEvent.click(rows()[0]);
  await waitFor(() => root.textContent!.includes('Harbor measurements'));
  const field = root.querySelector('textarea')!; field.value = 'Retained chart'; field.dispatchEvent(new Event('input', {bubbles:true}));
  select('');
  expect(panel.active()).toBe(false);
  expect(root.querySelector('.flower-side-conversation')).toBeNull();
  select('inlet');
  expect(root.querySelector('.flower-side-conversation')).toBeNull();
  select('port');
  await waitFor(() => root.textContent!.includes('Harbor measurements'));
  expect(root.querySelector('textarea')?.value).toBe('Retained chart');
  await userEvent.click(root.querySelector('header button')!);
  expect(panel.active()).toBe(true); expect(rows()).toHaveLength(1);
  const close = root.querySelector('header button:last-child')!;
  expect(close.getAttribute('aria-label')).toBe(labels.computer.close);
  await userEvent.click(close); select('inlet'); expect(panel.active()).toBe(false);
});

it('keeps remaining conversations visible while refreshing after deleting from a child', async () => {
  const a = thread({thread_id:'delete-detail-a', title:'Harbor survey'});
  const b = thread({thread_id:'delete-detail-b', title:'Tide chart'});
  const refreshed = deferred<{threads: typeof a[]}>();
  let children = [a, b];
  let lists = 0;
  const api: SideConversationAdapter = {reading:reader, list:vi.fn(async () => {
    lists += 1;
    return lists === 1 ? {threads:children} : refreshed.promise;
  }), open:vi.fn(async () => published(a,[messageNode('answer','Harbor measurements')])),
    remove:vi.fn(async (_parent, child) => {children=children.filter(row => row.thread_id !== child);}),
    async *connect(_parent,_child,signal) {
      yield {schema_version:3,kind:'ready',observer_id:'delete-detail',baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
    }, start:vi.fn(), send:vi.fn(), stop:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn()};
  const root=document.createElement('div');document.body.append(root);
  let panel!:ReturnType<typeof createFlowerSideConversations>;
  const host={...adapter(),sideConversations:api};
  const dispose=render(()=>{
    panel=createFlowerSideConversations({parent:()=>'port',adapter:()=>host,copy:()=>labels,canCreate:()=>true,parentModel:()=>'model'});
    panel.openList(root);return <>{panel.active() && panel.body()}</>;
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  const rows=()=>[...root.querySelectorAll<HTMLElement>('.flower-side-row')];
  await expect.poll(()=>rows().length).toBe(2);
  await userEvent.click(rows()[0]!);
  await waitFor(()=>root.querySelector('.flower-side-message p')?.textContent==='Harbor measurements');
  await userEvent.click(root.querySelector<HTMLButtonElement>(`header button[aria-label="${labels.threadList.deleteMenuAction}"]`)!);
  await page.getByRole('dialog').getByRole('button',{name:labels.threadList.deleteConfirm}).click();
  await expect.poll(()=>api.remove).toHaveBeenCalledExactlyOnceWith('port',a.thread_id);
  await expect.poll(()=>rows().map(row=>row.querySelector('.flower-side-row-title')?.textContent)).toEqual([b.title]);
  expect(lists).toBe(2);
  refreshed.resolve({threads:[b]});
  await expect.poll(()=>rows().map(row=>row.querySelector('.flower-side-row-title')?.textContent)).toEqual([b.title]);
});

it('shows active deletion progress without blocking sibling conversations', async () => {
  const deletion = deferred<void>();
  const active = thread({thread_id:'active-child', title:'Running review', status:'running'});
  const sibling = thread({thread_id:'sibling-child', title:'Other review'});
  let children = [active, sibling];
  const open=vi.fn<SideConversationAdapter['open']>(async (_parent, child) => published(child === active.thread_id ? active : sibling,[]));
  const api: SideConversationAdapter = {reading:reader, list:async () => ({threads:children}), open,
    async *connect(_parent,_child,signal) {
      yield {schema_version:3,kind:'ready',observer_id:'side-delete-progress',baseline_complete:true};
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort',() => resolve(),{once:true}));
    }, remove:vi.fn(() => deletion.promise), start:vi.fn(), send:vi.fn(), stop:vi.fn(), reviewDeletion:vi.fn(), deleteFamily:vi.fn()};
  const root=document.createElement('div');document.body.append(root);
  const host={...adapter(),sideConversations:api};
  const dispose=render(()=>{
    const panel=createFlowerSideConversations({parent:()=>'port',parentModel:()=>'model',canCreate:()=>true,adapter:()=>host,copy:()=>labels});
    panel.openList(root);return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  const rows=()=>[...root.querySelectorAll<HTMLButtonElement>('.flower-side-row')];
  await expect.poll(()=>rows().length).toBe(2);
  const activeRow=rows()[0]!.closest('li')!;
  await userEvent.click(activeRow.querySelector<HTMLButtonElement>('.flower-side-delete')!);
  await page.getByRole('dialog').getByRole('button',{name:labels.threadList.deleteConfirm}).click();
  await expect.poll(()=>api.remove).toHaveBeenCalledExactlyOnceWith('port',active.thread_id);
  expect(activeRow.getAttribute('aria-busy')).toBe('true');
  expect(activeRow.textContent).toContain(labels.threadList.sideDeletingActive);
  expect(activeRow.querySelector<HTMLButtonElement>('.flower-side-row')?.disabled).toBe(true);
  expect(activeRow.querySelector<HTMLButtonElement>('.flower-side-delete')?.disabled).toBe(true);
  await userEvent.click(rows()[1]!);
  await waitFor(()=>root.textContent?.includes('Other review')===true);
  children=[sibling]; deletion.resolve(); await deletion.promise;
  await expect.poll(()=>root.textContent?.includes('Other review')).toBe(true);
  expect(open.mock.calls.some(call => call[0] === 'port' && call[1] === sibling.thread_id)).toBe(true);
});

it('verifies an uncertain deletion by reading once and never replays it', async () => {
  const child=thread({thread_id:'uncertain-child',title:'Needs review'});
  const list=vi.fn(async()=>({threads:[child]}));
  const api:SideConversationAdapter={reading:reader,list,
    remove:vi.fn().mockRejectedValueOnce(new TypeError('connection closed')),open:vi.fn(),start:vi.fn(),send:vi.fn(),stop:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const root=document.createElement('div');document.body.append(root);
  const host={...adapter(),sideConversations:api};
  const dispose=render(()=>{
    const panel=createFlowerSideConversations({parent:()=>'port',parentModel:()=>'model',canCreate:()=>true,adapter:()=>host,copy:()=>labels});
    panel.openList(root);return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  await expect.poll(()=>root.querySelector('.flower-side-row')!==null).toBe(true);
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-delete')!);
  await page.getByRole('dialog').getByRole('button',{name:labels.threadList.deleteConfirm}).click();
  await expect.poll(()=>root.querySelector('.flower-side-row')?.closest('li')?.textContent?.includes(labels.threadList.sideDeleteUnconfirmed)).toBe(true);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('port',child.thread_id);
  expect(root.querySelector<HTMLButtonElement>('.flower-side-delete')?.disabled).toBe(true);
  const refresh = root.querySelector<HTMLButtonElement>('.flower-side-failure .flower-failure-retry')!;
  const readsBeforeRefresh=list.mock.calls.length;
  await userEvent.click(refresh);
  await expect.poll(()=>root.querySelector('.flower-side-failure')).toBeNull();
  await expect.poll(()=>root.querySelector('.flower-side-row')?.closest('li')?.textContent?.includes(labels.threadList.sideDeleteNotCompleted)).toBe(true);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('port',child.thread_id);
  expect(list.mock.calls.length).toBe(readsBeforeRefresh+1);
});

it('keeps a rejected deletion visible and allows only an explicit retry', async () => {
  const child=thread({thread_id:'rejected-child',title:'Protected review'});
  const failure=Object.assign(new Error('Deletion rejected by the server.'),{status:409});
  const api:SideConversationAdapter={reading:reader,list:async()=>({threads:[child]}),
    remove:vi.fn().mockRejectedValueOnce(failure),open:vi.fn(),start:vi.fn(),send:vi.fn(),stop:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const root=document.createElement('div');document.body.append(root);
  const host={...adapter(),sideConversations:api};
  const dispose=render(()=>{
    const panel=createFlowerSideConversations({parent:()=>'port',parentModel:()=>'model',canCreate:()=>true,adapter:()=>host,copy:()=>labels});
    panel.openList(root);return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  await expect.poll(()=>root.querySelector('.flower-side-row')!==null).toBe(true);
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-delete')!);
  await page.getByRole('dialog').getByRole('button',{name:labels.threadList.deleteConfirm}).click();
  await expect.poll(()=>root.querySelector('.flower-side-row')?.closest('li')?.textContent?.includes(labels.threadList.sideDeleteNotCompleted)).toBe(true);
  expect(root.querySelector('.flower-side-failure')?.textContent).toContain(failure.message);
  expect(root.querySelector<HTMLButtonElement>('.flower-side-delete')?.disabled).toBe(false);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('port',child.thread_id);
});

it('keeps an uncertain deletion unresolved until pagination can find the child', async () => {
  const child=thread({thread_id:'paged-child',title:'Older review'});
  const sibling=thread({thread_id:'first-page-child',title:'Current review'});
  let afterDelete=false;
  const list=vi.fn<SideConversationAdapter['list']>(async (_parent,cursor) => cursor
    ? {threads:[child]}
    : afterDelete ? {threads:[sibling],next_cursor:'page2'} : {threads:[child,sibling],next_cursor:'page2'});
  const api:SideConversationAdapter={reading:reader,list,open:vi.fn(async()=>published(child,[])),
    remove:vi.fn(async()=>{afterDelete=true;throw new TypeError('connection closed');}),start:vi.fn(),send:vi.fn(),stop:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const root=document.createElement('div');document.body.append(root);
  const host={...adapter(),sideConversations:api};
  const dispose=render(()=>{
    const panel=createFlowerSideConversations({parent:()=>'port',parentModel:()=>'model',canCreate:()=>true,adapter:()=>host,copy:()=>labels});
    panel.openList(root);return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  await expect.poll(()=>root.querySelectorAll('.flower-side-row').length).toBe(2);
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-row')!);
  await waitFor(()=>root.querySelector('.flower-side-transcript')!==null);
  await userEvent.click(root.querySelector<HTMLButtonElement>(`header button[aria-label="${labels.threadList.deleteMenuAction}"]`)!);
  await page.getByRole('dialog').getByRole('button',{name:labels.threadList.deleteConfirm}).click();
  await expect.poll(()=>root.querySelector('.flower-side-delete-progress')?.textContent).toContain(labels.threadList.sideDeleteUnconfirmed);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('port',child.thread_id);
  await userEvent.click(root.querySelector<HTMLButtonElement>(`header button[aria-label="${labels.threadList.sideChats}"]`)!);
  await expect.poll(()=>root.querySelectorAll('.flower-side-row').length).toBe(1);
  expect(root.textContent).toContain(sibling.title);
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-list > button')!);
  await expect.poll(()=>root.querySelectorAll('.flower-side-row').length).toBe(2);
  const childRow=[...root.querySelectorAll('li')].find(row=>row.textContent?.includes(child.title))!;
  expect(childRow.textContent).toContain(labels.threadList.sideDeleteNotCompleted);
  expect(childRow.querySelector<HTMLButtonElement>('.flower-side-delete')?.disabled).toBe(false);
  expect(list.mock.calls.some(call=>call[1]==='page2')).toBe(true);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('port',child.thread_id);
});

it('does not resurrect a confirmed deletion from a stale list response', async () => {
  const child=thread({thread_id:'stale-delete-child',title:'Removed child'});
  const sibling=thread({thread_id:'surviving-child',title:'Surviving child'});
  const stale=deferred<{threads:typeof child[]}>();
  let children=[child,sibling], delayed=false;
  const list=vi.fn(async()=>delayed?stale.promise:{threads:children});
  const remove=vi.fn(async()=>{children=[sibling];delayed=true;});
  const api:SideConversationAdapter={reading:reader,list,open:vi.fn(async()=>published(child,[])),remove,start:vi.fn(),send:vi.fn(),stop:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const root=document.createElement('div');document.body.append(root);
  const host={...adapter(),sideConversations:api};
  const dispose=render(()=>{
    const panel=createFlowerSideConversations({parent:()=>'port',parentModel:()=>'model',canCreate:()=>true,adapter:()=>host,copy:()=>labels});
    panel.openList(root);return panel.body();
  },root);
  onTestFinished(()=>{dispose();root.remove();});
  const rows=()=>[...root.querySelectorAll<HTMLElement>('.flower-side-row')];
  await expect.poll(()=>rows().length).toBe(2);
  await userEvent.click(rows()[0]!);
  await waitFor(()=>root.querySelector('.flower-side-transcript')!==null);
  const listReads=list.mock.calls.length;
  await userEvent.click(root.querySelector<HTMLButtonElement>(`header button[aria-label="${labels.threadList.deleteMenuAction}"]`)!);
  await page.getByRole('dialog').getByRole('button',{name:labels.threadList.deleteConfirm}).click();
  await expect.poll(()=>list.mock.calls.length).toBeGreaterThan(listReads);
  await expect.poll(()=>rows().map(row=>row.querySelector('.flower-side-row-title')?.textContent)).toEqual([sibling.title]);
  stale.resolve({threads:[child,sibling]});
  await expect.poll(()=>root.textContent?.includes(labels.threadList.sideDeleteConflict)).toBe(true);
  expect(rows().map(row=>row.querySelector('.flower-side-row-title')?.textContent)).toEqual([sibling.title]);
  delayed=false;
  await userEvent.click(root.querySelector<HTMLButtonElement>('.flower-side-failure .flower-failure-retry')!);
  await expect.poll(()=>root.querySelector('.flower-side-failure')).toBeNull();
  expect(rows().map(row=>row.querySelector('.flower-side-row-title')?.textContent)).toEqual([sibling.title]);
  expect(remove).toHaveBeenCalledExactlyOnceWith('port',child.thread_id);
});

it('discards a late first-page response after switching parent conversations', async () => {
  const first=thread({thread_id:'first-parent-child',title:'First parent child'});
  const second=thread({thread_id:'second-parent-child',title:'Second parent child'});
  const firstRead=deferred<{threads:typeof first[]}>();
  const [parent,setParent]=createSignal('first-parent');
  const list=vi.fn<SideConversationAdapter['list']>(async parentID => parentID==='first-parent'?firstRead.promise:{threads:[second]});
  const api:SideConversationAdapter={reading:reader,list,open:vi.fn(),start:vi.fn(),send:vi.fn(),stop:vi.fn(),remove:vi.fn(),reviewDeletion:vi.fn(),deleteFamily:vi.fn()};
  const root=document.createElement('div');document.body.append(root);
  const host={...adapter(),sideConversations:api};
  let panel!:ReturnType<typeof createFlowerSideConversations>;
  const dispose=render(()=>{
    panel=createFlowerSideConversations({parent,parentModel:()=>'model',canCreate:()=>true,adapter:()=>host,copy:()=>labels});
    panel.openList(root);return <>{panel.active() && panel.body()}</>;
  },root);
  onTestFinished(()=>{dispose();root.remove();firstRead.resolve({threads:[first]});});
  await expect.poll(()=>list.mock.calls.some(call=>call[0]==='first-parent')).toBe(true);
  setParent('second-parent');
  expect(root.querySelector('.flower-side-conversation')).toBeNull();
  panel.openList(root);
  await expect.poll(()=>root.querySelector('.flower-side-row-title')?.textContent).toBe(second.title);
  firstRead.resolve({threads:[first]}); await firstRead.promise;
  await new Promise(resolve=>requestAnimationFrame(resolve));
  expect(root.querySelector('.flower-side-row-title')?.textContent).toBe(second.title);
});

it('settles the reading column once when the private pane crosses the status dock threshold', async () => {
  await page.viewport(1490, 900);
  const parent = thread({ persistent_side_threads: 'create', status: 'running' });
  const history = publishedTranscript(parent, [messageNode('reply', 'Investigate this report. '.repeat(180))], 0);
  const side: SideConversationAdapter = { reading: reader, list: async () => ({ threads: [] }), start: vi.fn(), open: vi.fn(),
    send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn() };
  const root = renderSurfaceWithAdapterProps({ ...adapter(), ...history, sideConversations: side, loadTaskFiles: vi.fn(), listThreads: async () => [parent] },
    { focusThreadRequest: { request_id: 'geometry', thread_id: parent.thread_id } });
  root.style.height = '100vh';
  const node = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  await waitFor(() => !!node('.flower-side-trigger') && !!node('[data-flower-message-id="reply"]'));
  await document.fonts.ready;
  const stack = node('.flower-transcript-stack');
  const composer = node('.flower-composer');
  const main = node('.flower-chat-main');
  await waitFor(() => main.dataset.statusLayout === 'docked' && Math.abs(stack.getBoundingClientRect().left - composer.getBoundingClientRect().left) < 1);
  const geometry = () => ({
    left: stack.getBoundingClientRect().left, composer: composer.getBoundingClientRect().left,
    width: stack.offsetWidth, main: main.offsetWidth,
  });
  const original = geometry();
  const dockTop = node('.flower-status-float').getBoundingClientRect().top;
  for (const opening of [true, false]) {
    node(opening ? '.flower-side-trigger' : '.flower-side-close').click();
    const pane = node('.flower-side-conversation');
    const transitions = pane.getAnimations() as CSSTransition[];
    expect(transitions.map(animation => animation.transitionProperty)).toEqual(['transform']);
    const slide = transitions[0]!;
    slide.pause();
    const duration = Number(slide.effect!.getTiming().duration);
    const width = pane.offsetWidth;
    const positions: number[] = [];
    const samples = [];
    // Seek the real transition so even slow frames exercise the dock threshold.
    for (let step = 0; step < 8; step++) {
      slide.currentTime = duration * step / 8;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      expect(pane.offsetWidth).toBe(width);
      positions.push(pane.getBoundingClientRect().left);
      samples.push(geometry());
    }
    slide.finish();
    await waitFor(() => opening ? !!node('.flower-side-compose textarea') : !node('.flower-side-conversation'));
    expect(main.dataset.statusLayout).toBe(opening ? undefined : 'docked');
    expect(positions).toEqual([...positions].sort((a, b) => opening ? b - a : a - b));
    expect(positions[0]).not.toBe(positions.at(-1));
    const settled = geometry();
    expect(samples).toEqual(samples.map(() => settled));
    expect(settled.left).toBeCloseTo(settled.composer);
    if (opening) {
      await userEvent.click(node('.flower-thread-status-toggle'));
      await waitFor(() => node('.flower-status-panel')?.dataset.presence === 'open');
      const floating = node('.flower-status-float');
      expect(floating.dataset.placement).toBe('sheet');
      expect(floating.getBoundingClientRect().right).toBeLessThan(pane.getBoundingClientRect().left);
      expect(geometry()).toEqual(settled);
    } else expect(settled).toEqual(original);
    expect(node('.flower-status-float').getBoundingClientRect().top).toBeCloseTo(dockTop, 0);
  }
});

it('opens a side conversation directly from a clipped status row and keeps the parent selected', async () => {
  await page.viewport(2240, 900);
  const parent = thread({ persistent_side_threads: 'create' });
  const survey = thread({ thread_id: 'survey', title: 'Harbor survey' });
  const tide = thread({ thread_id: 'tide', title: 'Tide chart for the harbor entrance and the entire northern coastline' });
  const list = vi.fn(async () => ({ threads: [survey, tide] }));
  const open = vi.fn<SideConversationAdapter['open']>(async (_parent, id) => {
    const child = id === tide.thread_id ? tide : survey;
    return published(child, [messageNode('answer', 'Reading ' + child.title)]);
  });
  const side: SideConversationAdapter = {
    list, open, reading: reader, start: vi.fn(), send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn(),
    async *connect(_parent, id, signal) {
      yield { schema_version: 3, kind: 'ready', observer_id: id, baseline_complete: true };
      if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    },
  };
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [parent], loadThread: async () => liveBootstrap(parent),
    sideConversations: side, loadTaskFiles: vi.fn() }, { focusThreadRequest: { request_id: 'status', thread_id: parent.thread_id } });
  root.style.height = '100vh';
  await openThreadStatus(root);
  const rows = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-status-side-row')];
  await waitFor(() => root.querySelector('.flower-side-trigger small')?.textContent === '2');
  expect(rows().map(row => row.textContent)).toEqual([survey.title, tide.title]);
  const [first, second] = rows();
  const slot = second!.querySelector<HTMLElement>('.flower-thread-card-title')!;
  expect(second!.querySelector('svg')!.getBoundingClientRect().right).toBeLessThan(slot.getBoundingClientRect().left);
  expect(slot.scrollWidth).toBeGreaterThan(slot.clientWidth);
  expect(getComputedStyle(slot).textOverflow).toBe('clip');
  expect(getComputedStyle(slot).whiteSpace).toBe('nowrap');
  expect(getComputedStyle(slot).overflow).toBe('hidden');
  expect(getComputedStyle(slot.firstElementChild!).maskImage).toContain('linear-gradient');
  expect(second!.offsetHeight).toBe(first!.offsetHeight);
  expect(open).not.toHaveBeenCalled();
  await page.screenshot({ element: root.querySelector('.flower-status-float')!, path: '__screenshots__/side-status-rows.png' });
  await userEvent.click(second!);
  const answer = () => root.querySelector('.flower-side-message p')?.textContent;
  await waitFor(() => answer() === 'Reading ' + tide.title);
  expect(root.querySelector('.flower-side-list')).toBeNull();
  expect(root.querySelector('[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id')).toBe(parent.thread_id);
  expect(second!.getAttribute('aria-current')).toBe('true');
  expect(document.activeElement).toBe(root.querySelector('.flower-side-back'));
  const composer = () => root.querySelector<HTMLTextAreaElement>('.flower-side-compose textarea')!;
  composer().value = 'Check low tide';
  composer().dispatchEvent(new Event('input', { bubbles: true }));
  await userEvent.click(second!);
  expect(open).toHaveBeenCalledTimes(1);
  first!.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => answer() === 'Reading ' + survey.title);
  expect(composer().value).toBe('');
  expect(open.mock.calls.map(([owner, child]) => [owner, child])).toEqual([[parent.thread_id, 'tide'], [parent.thread_id, 'survey']]);
  expect(list).toHaveBeenCalledTimes(1);
  await userEvent.click(root.querySelector('.flower-side-close')!);
  await waitFor(() => !root.querySelector('.flower-side-conversation'));
  expect(document.activeElement).toBe(first);

  await page.viewport(720, 800);
  await motion.emulateMediaPreferences({ reducedMotion: 'reduce' });
  await waitFor(() => root.querySelector('.flower-status-float')?.getAttribute('data-placement') === 'sheet');
  await openThreadStatus(root);
  await userEvent.click(rows()[1]!);
  await waitFor(() => answer() === 'Reading ' + tide.title);
  expect(composer().value).toBe('Check low tide');
  expect(root.querySelector('.flower-side-conversation')!.getAnimations()).toHaveLength(0);
  expect(root.querySelector('.flower-thread-status-toggle')?.getAttribute('aria-expanded')).toBe('false');
  await userEvent.click(root.querySelector('.flower-side-close')!);
  expect(document.activeElement).toBe(root.querySelector('.flower-thread-status-toggle'));
});

async function chineseStatusCopy() {
  const locale = 'zh-CN';
  const helpers = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  return createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => helpers.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => helpers.tn(key as EnvAppTranslationKey, count, params) });
}

it('separates conversation files from the scrolling status groups and aligns their headings', async () => {
  await page.viewport(1680, 960);
  const copy = await chineseStatusCopy();
  const subagents = ['OKF Budget Review', 'Knowledge Budget Review and Validation', 'Codex Side Chat'].map((name, index) =>
    subagentSummary({ parent_thread_id: 'project', thread_id: 'agent-' + index, task_name: name,
      status: index === 0 ? 'failed' : index === 1 ? 'completed' : 'canceled', updated_at_ms: 10 - index }));
  const parent = thread({ thread_id: 'project', persistent_side_threads: 'create', subagents });
  const children = [thread({ thread_id: 'checks', title: '当前对话的工作是否经过了实际环境中的验收？' }),
    thread({ thread_id: 'progress', title: '当前对话的工作完成了吗？' })];
  const side: SideConversationAdapter = { list: async () => ({ threads: children }), reading: reader, open: vi.fn(), start: vi.fn(),
    send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn() };
  const loadTaskFiles = vi.fn<NonNullable<FlowerSurfaceAdapter['loadTaskFiles']>>(async () => ({
    files: [], working: [], working_path: '', working_files: 0, working_bytes: 0, working_truncated: false, can_clean: false, state_in_workspace: false,
  }));
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [parent], loadThread: async () => liveBootstrap(parent),
    sideConversations: side, loadTaskFiles }, { copy, focusThreadRequest: { request_id: 'groups', thread_id: parent.thread_id } });
  root.style.height = '100vh';
  await openThreadStatus(root);
  const card = root.querySelector<HTMLElement>('.flower-status-card')!;
  await waitFor(() => card.querySelectorAll('.flower-status-side-row').length === 2 && card.querySelectorAll('[data-flower-subagent-row]').length === 3);
  const files = card.querySelector<HTMLButtonElement>(`button[aria-label="${copy.taskFiles.title}"]`)!;
  const tasks = card.querySelector<HTMLElement>('.flower-status-subagents')!;
  expect(files.getBoundingClientRect().top).toBeGreaterThan(tasks.getBoundingClientRect().bottom);
  expect(getComputedStyle(files.closest('footer')!).borderTopWidth).toBe('1px');
  const longName = tasks.querySelectorAll<HTMLElement>('.flower-subagent-dropdown-name')[1]!;
  expect(longName.scrollWidth).toBeGreaterThan(longName.clientWidth);
  expect(getComputedStyle(longName).textOverflow).toBe('clip');
  expect(getComputedStyle(longName.firstElementChild!).maskImage).toContain('linear-gradient');
  const headings = [...card.querySelectorAll('h3')];
  expect(headings.map(heading => heading.querySelector('small')?.textContent)).toEqual(['2', '3']);
  for (const heading of headings) {
    const text = heading.querySelector('span')!, count = heading.querySelector('small')!;
    expect(count.getBoundingClientRect().left - text.getBoundingClientRect().right).toBeCloseTo(6, 1);
    expect(text.getBoundingClientRect().left).toBeCloseTo(files.querySelector('svg')!.getBoundingClientRect().left, 1);
    expect(getComputedStyle(text).fontWeight).toBe(getComputedStyle(headings[1]!).fontWeight);
  }
  await waitFor(() => !card.getAnimations({ subtree: true }).length);
  await page.screenshot({ element: root.querySelector('.flower-status-float')!, path: '__screenshots__/status-groups-zh.png' });
  const groups = card.querySelector<HTMLElement>('.flower-status-groups')!;
  root.style.height = '430px';
  await waitFor(() => groups.scrollHeight > groups.clientHeight);
  const top = files.getBoundingClientRect().top;
  groups.scrollTop = groups.scrollHeight;
  expect(groups.scrollTop).toBeGreaterThan(0);
  expect(files.getBoundingClientRect().top).toBe(top);
  expect(loadTaskFiles).not.toHaveBeenCalled();
  await userEvent.click(files);
  await waitFor(() => !!document.querySelector('.flower-task-files-viewport'));
  expect(loadTaskFiles.mock.calls[0]?.[0]).toBe(parent.thread_id);
  expect(side.open).not.toHaveBeenCalled();
});

it('pages side conversations inside the status card and animates only arriving rows', async () => {
  await page.viewport(1600, 900);
  const copy = await chineseStatusCopy();
  const parent = thread({ persistent_side_threads: 'existing_only' });
  const first = thread({ thread_id: 'first', title: '检查工作目录权限' });
  const second = thread({ thread_id: 'second', title: '确认视频理解功能在各个平台上的验收结果与安装步骤' });
  const next = deferred<{ threads: typeof first[] }>();
  const list = vi.fn<SideConversationAdapter['list']>()
    .mockResolvedValueOnce({ threads: [first], next_cursor: 'next' })
    .mockRejectedValueOnce(new Error('Page unavailable'))
    .mockReturnValueOnce(next.promise);
  const side: SideConversationAdapter = { list, reading: reader, open: vi.fn(), start: vi.fn(), send: vi.fn(), stop: vi.fn(),
    remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn() };
  const root = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [parent], loadThread: async () => liveBootstrap(parent),
    sideConversations: side, loadTaskFiles: vi.fn() }, { copy, focusThreadRequest: { request_id: 'page', thread_id: parent.thread_id } });
  root.style.height = '100vh';
  await openThreadStatus(root);
  const rows = () => [...root.querySelectorAll<HTMLButtonElement>('.flower-status-side-row')];
  const more = () => root.querySelector<HTMLButtonElement>('.flower-status-side-more');
  await waitFor(() => !!more() && rows()[0]?.offsetHeight >= 28);
  const original = rows()[0]!;
  const files = root.querySelector('.flower-status-footer .flower-status-shortcut')!;
  const left = (element: Element, selector: string) => element.querySelector(selector)!.getBoundingClientRect().left;
  const expectAligned = (row: Element) => {
    expect(left(row, 'svg')).toBeCloseTo(left(files, 'svg'), 1);
    expect(left(row, 'span')).toBeCloseTo(left(files, 'span'), 1);
  };
  expectAligned(original);
  expectAligned(more()!);
  expect(root.querySelector('.flower-status-side-actions .flower-header-icon-button')).toBeNull();
  await userEvent.click(more()!);
  expect(list.mock.lastCall?.slice(0, 2)).toEqual([parent.thread_id, 'next']);
  await waitFor(() => more()?.textContent === copy.taskFiles.retry);
  more()!.focus();
  await userEvent.keyboard('{Enter}');
  expect(list.mock.lastCall?.slice(0, 2)).toEqual([parent.thread_id, 'next']);
  // Deliver the page on a frame boundary and sample the next layout frame
  // before the short entrance animation can finish between timer polls.
  await new Promise(requestAnimationFrame);
  next.resolve({ threads: [second] });
  await next.promise;
  await new Promise(requestAnimationFrame);
  expect(rows()).toHaveLength(2);
  const arrival = rows()[1]!.closest('.flower-status-disclosure')!;
  const animation = arrival.getAnimations()[0]!;
  expect(animation).toBeDefined();
  animation.pause();
  animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
  expect(arrival.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(arrival.getBoundingClientRect().height).toBeLessThan(original.offsetHeight);
  expect(rows()[0]).toBe(original);
  animation.finish();
  await waitFor(() => arrival.getBoundingClientRect().height === original.offsetHeight);
  await waitFor(() => !more());
  expect(document.activeElement).toBe(rows()[1]);
  expectAligned(rows()[1]!);
  expect(side.open).not.toHaveBeenCalled();
  expect(root.querySelector('.flower-side-conversation')).toBeNull();
  await page.screenshot({ element: root.querySelector('.flower-status-float')!, path: '__screenshots__/side-status-zh.png' });
});

it('keeps the status card in the message viewport and opens private conversations from it', async () => {
  await page.viewport(1440, 840);
  const parent = thread({ persistent_side_threads: 'create', project_dir: '/workspace/redeven' });
  const other = thread({...parent, thread_id:'inlet', title:'Inlet'});
  const survey = thread({thread_id:'survey', title:'Harbor survey', status:'failed'});
  const tide = thread({thread_id:'tide', title:'Tide chart'});
  const side: SideConversationAdapter = { reading: reader, list: async id => ({threads: id === parent.thread_id ? [survey, tide] : []}), start: vi.fn(), open: vi.fn(),
    send: vi.fn(), stop: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn() };
  const first = publishedTranscript(parent, [messageNode('reply', 'Harbor measurements')], 0);
  const second = publishedTranscript(other, [messageNode('second', 'Inlet measurements')], 0);
  const loadHistory: NonNullable<FlowerSurfaceAdapter['loadHistory']> = (id, ...args) =>
    (id === other.thread_id ? second : first).loadHistory(id, ...args);
  const host = { ...adapter(), ...first, loadHistory, sideConversations: side, loadTaskFiles: vi.fn(), listThreads: async () => [parent, other],
    listRunningCommands: async () => [{ command: 'pnpm dev', process_id: 'preview', run_id: 'run', started_at_ms: Date.now() - 62000, latest_seq: 0 }] };
  const [focus, setFocus] = createSignal({request_id:'geometry', thread_id:parent.thread_id});
  const root = document.createElement('div');
  root.style.height = '100vh';
  document.body.append(root);
  const dispose = render(() => <TestFlowerSurface adapter={host} notify={vi.fn()}
    focusThreadRequest={focus()} />, root);
  onTestFinished(() => { dispose(); root.remove(); });
  await openThreadStatus(root);
  const trigger = () => root.querySelector<HTMLButtonElement>('.flower-side-trigger')!;
  const header = root.querySelector<HTMLElement>('.flower-chat-header')!;
  const region = root.querySelector<HTMLElement>('.flower-transcript-region')!;
  const card = region.querySelector<HTMLElement>('.flower-status-float')!;
  const toggle = header.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
  expect(card.contains(trigger())).toBe(true);
  expect(card.querySelector('.flower-status-subagents')).toBeNull();
  expect(card.querySelector('[aria-label="Conversation files"]')).not.toBeNull();
  expect(header.querySelector('.flower-side-trigger, .flower-status-subagents, [aria-label="Conversation files"]')).toBeNull();
  expect(getComputedStyle(card).position).toBe('absolute');
  const bounds = region.getBoundingClientRect(), floating = card.getBoundingClientRect();
  expect(floating.top).toBeGreaterThanOrEqual(header.getBoundingClientRect().bottom);
  expect(floating.top - bounds.top).toBeCloseTo(8, 0);
  expect(floating.bottom).toBeLessThanOrEqual(bounds.bottom);
  expect(bounds.right - floating.right).toBeGreaterThanOrEqual(0);
  expect(bounds.right - floating.right).toBeLessThan(20);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(toggle.getBoundingClientRect().width).toBe(toggle.getBoundingClientRect().height);
  await waitFor(() => getComputedStyle(card.querySelector('.flower-status-panel')!).opacity === '1' && card.textContent!.includes('pnpm dev'));
  await page.screenshot({ element: card, path: '__screenshots__/conversation-status-card.png' });
  trigger().click();
  const pane = root.querySelector<HTMLElement>('.flower-side-conversation')!;
  const sideHeader = pane.querySelector('header')!;
  expect(sideHeader.getBoundingClientRect().bottom).toBe(header.getBoundingClientRect().bottom);
  const animation = pane.getAnimations()[0];
  expect(animation).toBeDefined();
  animation.pause();
  const duration = Number(animation.effect!.getTiming().duration);
  const position = (progress: number) => {
    animation.currentTime = duration * progress;
    return pane.getBoundingClientRect().left;
  };
  const start = position(0), middle = position(0.5), end = position(1);
  expect(start).toBeGreaterThan(middle);
  expect(middle).toBeGreaterThan(end);
  animation.finish();
  await page.screenshot({ path: '__screenshots__/side-toolbar-alignment.png' });
  const handle = pane.querySelector<HTMLElement>('[role="separator"]')!;
  const width = () => Math.round(root.querySelector('.flower-side-conversation')!.getBoundingClientRect().width);
  const original = width();
  const layoutKey = 'redeven.flower.sideConversationWidth';
  const leftWidth = localStorage.getItem('redeven.flower.threadRailWidth');
  onTestFinished(() => localStorage.removeItem(layoutKey));
  const gesture = commands as unknown as {automationGesture: (selector:string, dx:number, dy:number) => Promise<void>};
  await gesture.automationGesture('.flower-side-resize', -64, 0);
  const dragged = width();
  expect(dragged).toBeGreaterThan(original + 45);
  handle.focus(); await userEvent.keyboard('{ArrowRight}');
  const remembered = dragged - 16;
  expect(width()).toBe(remembered);
  expect(localStorage.getItem(layoutKey)).toBe(String(remembered));
  expect(localStorage.getItem('redeven.flower.threadRailWidth')).toBe(leftWidth);
  setFocus({request_id:'inlet', thread_id:other.thread_id});
  await waitFor(() => root.textContent!.includes('Inlet measurements'));
  expect(root.querySelector('.flower-side-conversation')).toBeNull();
  setFocus({request_id:'port', thread_id:parent.thread_id});
  await waitFor(() => root.querySelectorAll('.flower-side-row').length === 2);
  expect(width()).toBe(remembered);
  const restored = root.querySelector<HTMLElement>('.flower-side-conversation')!;
  expect(restored.getAnimations()).toHaveLength(0);
  expect(restored.getBoundingClientRect().right).toBeCloseTo(restored.parentElement!.getBoundingClientRect().right);
  const close = () => root.querySelector<HTMLButtonElement>('.flower-side-close')!.click();
  close();
  expect(restored.inert).toBe(true);
  expect(document.activeElement).toBe(header.querySelector('.flower-thread-status-toggle'));
  const exit = restored.getAnimations()[0]!;
  exit.pause();
  const initialLeft = restored.getBoundingClientRect().left;
  exit.currentTime = Number(exit.effect!.getTiming().duration) / 2;
  expect(restored.getBoundingClientRect().left).toBeGreaterThan(initialLeft);
  await openThreadStatus(root);
  trigger().click();
  await waitFor(() => !restored.inert && !restored.getAnimations().length);
  expect(restored.isConnected).toBe(true);
  expect(restored.getBoundingClientRect().left).toBeCloseTo(initialLeft);
  close();
  await waitFor(() => !restored.isConnected);
  await page.viewport(740, 840);
  await openThreadStatus(root);
  trigger().click();
  const narrow = root.querySelector<HTMLElement>('.flower-side-conversation')!;
  expect(narrow.getAnimations().length).toBeGreaterThan(0);
  narrow.getAnimations().forEach(animation => animation.finish());
  expect(narrow.clientWidth).toBe(narrow.parentElement!.clientWidth);
  expect(getComputedStyle(narrow.querySelector('.flower-side-resize')!).display).toBe('none');
  setFocus({request_id:'narrow-inlet', thread_id:other.thread_id});
  await waitFor(() => !narrow.isConnected);
  setFocus({request_id:'narrow-port', thread_id:parent.thread_id});
  await waitFor(() => root.querySelectorAll('.flower-side-row').length === 2);
  const narrowRestored = root.querySelector<HTMLElement>('.flower-side-conversation')!;
  expect(narrowRestored.getAnimations()).toHaveLength(0);
  expect(getComputedStyle(narrowRestored).opacity).toBe('1');
  close();
  expect(narrowRestored.getAnimations().length).toBeGreaterThan(0);
  expect(document.activeElement).toBe(root.querySelector('.flower-thread-status-toggle'));
  await waitFor(() => !narrowRestored.isConnected);
  await page.viewport(1440, 840);
  const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  try {
    await openThreadStatus(root);
    trigger().click();
    expect(root.querySelector('.flower-side-conversation')!.getAnimations()).toHaveLength(0);
    expect(width()).toBe(remembered);
    close();
    expect(root.querySelector('.flower-side-conversation')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  } finally {
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  }
});
