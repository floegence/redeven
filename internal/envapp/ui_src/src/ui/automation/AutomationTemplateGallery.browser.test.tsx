import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { AutomationTemplateGallery } from './AutomationTemplateGallery';

function mount(initial = 'Free draft', bindingKey = 'blank:test') {
  const [text, setText] = createSignal(initial);
  const picker = vi.fn<(path: string, accept: (result: string) => void) => void>();
  const host = document.createElement('div'); document.body.append(host);
  const editor = document.createElement('textarea'); host.append(editor);
  editor.style.cssText = 'position:fixed;left:20px;top:300px;width:320px;height:150px';
  const dispose = render(() => <I18nProvider><AutomationTemplateGallery locale="en-US" storageKey="gallery" directory="/work" bindingKey={bindingKey} composerHost={host}
    selectDirectory={picker} text={text()} enabled replace={(before, after) => { if (text() !== before) return false; setText(after); return true; }}/></I18nProvider>, host);
  const close = () => { if (host.isConnected) { dispose(); host.remove(); } };
  onTestFinished(() => { close(); localStorage.clear(); });
  return { text, picker, setText, editor, close };
}

it.each([390,1200])('anchors the inline parameter at its clicked position at %i pixels',async width => {
  await page.viewport(width,800);
  const {text,editor} = mount(); await page.getByRole('button',{name:/^Invoice reconciliation/}).click();
  editor.value=text(); editor.focus(); editor.setSelectionRange(text().indexOf('Manual start')+2,text().indexOf('Manual start')+2);
  editor.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,clientX:55,clientY:330}));
  await expect.poll(()=>{const r=document.querySelector('.automation-slot-controls')?.getBoundingClientRect();return !!r && r.left <= 65 && r.right >= 55 && Math.min(Math.abs(r.top-330),Math.abs(r.bottom-330)) < 24;}).toBe(true);
  editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  expect(document.querySelector('.automation-slot-controls')).toBeNull();
});

it('repairs a restored implicit path without rewriting chosen paths or free prose', async () => {
  const value='Read [/work], keep [/work], mention /work.';
  localStorage.setItem('gallery:en-US:automation-prompts',JSON.stringify({drafts:{research:{text:value,slots:[{kind:'source',start:5,end:12},{kind:'directory',start:19,end:26,pathType:'directory'}]}}}));
  localStorage.setItem('blank:test:template-selection',JSON.stringify({active:'research',free:''}));
  const {text}=mount(value); await expect.poll(text).toBe('Read [Project directory], keep [/work], mention /work.');
  expect(JSON.parse(localStorage.getItem('gallery:en-US:automation-prompts')!).drafts.research.text).toBe(text());
});

it('keeps previous template drafts out of the library without deleting them', async () => {
  const notebookKey = 'gallery:en-US:automation-prompts';
  const notebook = JSON.stringify({ selected: 'single', drafts: { single: { text: 'My edited historical prompt.' }, batch: { text: '' } } });
  localStorage.setItem(notebookKey, notebook);
  const { text, setText } = mount();
  const library = page.getByRole('region', { name: 'Template library' });
  expect(library.getByText('Previous template drafts').query()).toBeNull();
  expect(library.getByText('My edited historical prompt.').query()).toBeNull();
  expect(library.getByText('My draft', { exact: true }).query()).toBeNull();
  await page.getByRole('button', { name:/^Morning research brief/ }).click();
  expect(text()).toContain('[Daily at 09:00');
  expect(text()).toContain('past 24 hours');
  setText('My custom research brief');
  await page.getByRole('button', { name:'Restore: Morning research brief' }).click(); expect(text()).toContain('source link');
  await page.getByRole('button', { name:'Undo: Morning research brief' }).click(); expect(text()).toBe('My custom research brief');
  await page.getByRole('button', { name:'My draft', exact:true }).click(); expect(text()).toBe('Free draft');
  expect(localStorage.getItem(notebookKey)).toBe(notebook);
});

it('edits operational parameters and rejects late picker results after a template switch', async () => {
  const {text,picker} = mount();
  await page.getByRole('button', {name:/^Invoice reconciliation/}).click();
  const original = text();
  await page.getByRole('button', {name:'Parallel, up to 4 at a time'}).click();
  await page.getByRole('spinbutton', {name:'Concurrency'}).fill('7');
  await page.getByRole('button', {name:'Confirm: Concurrency'}).click();
  expect(text()).toContain('[Parallel, up to 7 at a time]');
  await page.getByRole('button', {name:'Manual start',exact:true}).click();
  await page.getByLabelText('Time',{exact:true}).fill('16:45');
  await page.getByRole('button',{name:'Confirm: Daily'}).click(); expect(text()).toContain('[Daily at 16:45');
  expect(text()).not.toContain('/work');
  await page.getByRole('button', {name:'Project directory',exact:true}).click();
  await page.getByRole('button', {name:'Choose directory'}).click(); picker.mock.calls[0][1]('/work/[Q1] reports');
  expect(text()).toContain('[/work/[Q1] reports]');
  await page.getByRole('button',{name:'/work/[Q1] reports',exact:true}).click(); await page.getByRole('button',{name:'Choose directory'}).click();
  await page.getByRole('button',{name:/^Weekly project update/}).click(); picker.mock.calls[1][1]('/stale');
  expect(text()).not.toContain('/stale'); expect(text()).toContain('milestone changes');
  await page.getByRole('button', {name:/^Invoice reconciliation/}).click();
  expect(text()).toBe(original);
  await expect.element(page.getByRole('button', {name:'Project directory',exact:true})).toBeVisible();
});

it('starts from the defaults even when reselecting the edited active card', async () => {
  const {text,setText} = mount();
  const card = page.getByRole('button', {name:/^Morning research brief/});
  await card.click(); const original = text();
  setText('Only report acquisitions.');
  (card.element() as HTMLButtonElement).focus(); await userEvent.keyboard('{Enter}');
  expect(text()).toBe(original);
  await page.getByRole('button', {name:'Undo: Morning research brief'}).click();
  expect(text()).toBe('Only report acquisitions.');
});

it('resumes only the current workflow edit while every scenario card still inserts its defaults', async () => {
  const card = page.getByRole('button', {name:/^Morning research brief/});
  const first = mount('Free draft A');
  await card.click(); const defaults = first.text();
  first.setText(`${defaults}\nInclude policy changes.`); const unsent = first.text(); first.close();
  const second = mount('Free draft B', 'blank:other');
  await card.click(); expect(second.text()).toBe(defaults);
  second.setText('A different request.'); second.close();
  const resumed = mount(unsent);
  await expect.element(card).toHaveAttribute('aria-pressed', 'true');
  expect(resumed.text()).toBe(unsent);
  await expect.element(page.getByRole('button', {name:/^Daily at 09:00/})).toBeVisible();
  await card.click(); expect(resumed.text()).toBe(defaults);
  await page.getByRole('button', {name:'My draft', exact:true}).click(); expect(resumed.text()).toBe('Free draft A');
});
