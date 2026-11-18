import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { page } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { AutomationTemplateGallery } from './AutomationTemplateGallery';

function mount() {
  const [text, setText] = createSignal('Free draft');
  const picker = vi.fn<(path: string, accept: (result: string) => void) => void>();
  const host = document.createElement('div'); document.body.append(host);
  const dispose = render(() => <I18nProvider><AutomationTemplateGallery locale="en-US" storageKey="gallery" directory="/work" bindingKey="blank:test"
    selectDirectory={picker} text={text()} enabled replace={(before, after) => { if (text() !== before) return false; setText(after); return true; }} reveal={() => {}}/></I18nProvider>, host);
  onTestFinished(() => { dispose(); host.remove(); localStorage.clear(); });
  return { text, picker, setText };
}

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
  await page.getByRole('button', {name:'/work',exact:true}).click();
  await page.getByRole('button', {name:'Choose directory'}).click(); picker.mock.calls[0][1]('/work/[Q1] reports');
  expect(text()).toContain('[/work/[Q1] reports]');
  await page.getByRole('button',{name:'/work/[Q1] reports',exact:true}).click(); await page.getByRole('button',{name:'Choose directory'}).click();
  await page.getByRole('button',{name:/^Weekly project update/}).click(); picker.mock.calls[1][1]('/stale');
  expect(text()).not.toContain('/stale'); expect(text()).toContain('milestone changes');
});
