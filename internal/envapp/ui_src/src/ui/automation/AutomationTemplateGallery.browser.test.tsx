import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { page } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { AutomationTemplateGallery } from './AutomationTemplateGallery';

function mount(initial = 'Free draft') {
  const [text, setText] = createSignal(initial);
  const picker = vi.fn<(path: string, accept: (result: string) => void) => void>();
  const host = document.createElement('div'); document.body.append(host);
  const editor = document.createElement('textarea'); host.append(editor);
  editor.style.cssText = 'position:fixed;left:20px;top:300px;width:320px;height:150px';
  const dispose = render(() => <I18nProvider><AutomationTemplateGallery locale="en-US" storageKey="gallery" directory="/work" bindingKey="blank:test" composerHost={host}
    selectDirectory={picker} text={text()} enabled replace={(before, after) => { if (text() !== before) return false; setText(after); return true; }} reveal={() => {}}/></I18nProvider>, host);
  onTestFinished(() => { dispose(); host.remove(); localStorage.clear(); });
  return { text, picker, setText, editor };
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

it('preserves a notebook written by the retired studio and returns to the free draft', async () => {
  localStorage.setItem('gallery:en-US:automation-prompts',JSON.stringify({ selected:'single', drafts:{ single:{ text:'My edited historical prompt.' } } }));
  const { text, setText } = mount();
  await page.getByRole('button', { name:/^Morning research brief/ }).click();
  expect(text()).toContain('[Daily at 09:00');
  expect(text()).toContain('past 24 hours');
  setText('My custom research brief');
  await page.getByRole('button', { name:'Restore: Morning research brief' }).click(); expect(text()).toContain('source link');
  await page.getByRole('button', { name:'Undo: Morning research brief' }).click(); expect(text()).toBe('My custom research brief');
  await page.getByText('Previous template drafts').click();
  await page.getByRole('button', { name:'My edited historical prompt.' }).click();
  expect(text()).toBe('My edited historical prompt.');
  await page.getByRole('button', { name:'My draft', exact:true }).click(); expect(text()).toBe('Free draft');
});

it('edits operational parameters and rejects late picker results after a template switch', async () => {
  const {text,picker} = mount();
  await page.getByRole('button', {name:/^Invoice reconciliation/}).click();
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
});
