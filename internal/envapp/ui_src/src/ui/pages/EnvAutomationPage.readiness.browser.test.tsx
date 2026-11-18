import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { EnvContext, type EnvContextValue } from './EnvContext';
import EnvAutomationPage from './EnvAutomationPage';
import { bindSessionHTTP } from '../services/sessionHTTP';
import type { EnvResourceCacheAccess } from '../services/envResourceCache';
import { starterDefinition } from '../automation/testing/legacyStarterFixture';
import { automationText } from '../automation/messages';
import { I18nProvider } from '../i18n';
import { writeStoredLanguagePreference } from '../i18n/storage';

vi.mock('./EnvAIPage', () => ({ EnvAIPage: () => <div /> }));
vi.mock('../services/filesystemPicker', () => ({ useEnvFilesystemPicker: () => ({
  loadPathContext: async () => ({ homePathAbs: '/work', defaultRootId: 'project', roots: [{ id: 'project', label: 'Project', pathAbs: '/work' }] }),
  loadDirectory: async (path: string) => path === '/work' ? [
    { id: 'brief', type: 'file', name: 'brief [Q1].md', path: '/work/brief [Q1].md' },
    { id: 'out', type: 'folder', name: 'results', path: '/work/results' },
  ] : [],
}) }));

let dispose: (() => void) | undefined;
let release: (() => void) | undefined;
let host: HTMLDivElement;
afterEach(() => {
  dispose?.(); release?.(); host?.remove();
  dispose = release = undefined;
  localStorage.clear(); document.documentElement.classList.remove('dark');
});

const workflow = (title = 'Saved workflow') => ({
  id: 'saved', revision: 1, published_version: 0,
  definition: { ...starterDefinition('news', key => automationText('en-US', key), 'test/model', '/work'), title },
  created_at: '2026-11-10', updated_at: '2026-11-10',
});
const json = (data: unknown) => new Response(JSON.stringify({ ok: true, data }), { headers: { 'Content-Type': 'application/json' } });
const response = (input: RequestInfo | URL) => {
  const path = String(input);
  if (path.endsWith('/options')) return json({ models: [{ id: 'test/model' }], default_directory: '/work' });
  if (path.endsWith('/workflows')) return json([workflow()]);
  if (path.endsWith('/runs')) return json({ items: [] });
  if (path.endsWith('/latest-edit')) return json(null);
  if (path.endsWith('/schedule')) return json(null);
  if (path.endsWith('/schedule-history')) return json([]);
  if (path.endsWith('/workflows/saved')) return json(workflow());
  throw new Error(`Unexpected request: ${path}`);
};
function mount(width = 1200) {
  const [phase, setPhase] = createSignal<EnvResourceCacheAccess['phase']>('pending');
  host = document.createElement('div');
  host.style.cssText = `height:800px;width:${width}px`;
  document.body.append(host);
  const env = {
    env_id: () => 'automation-readiness',
    env: () => ({ permissions: { can_read: true, can_write: true, can_execute: true } }),
    resourceCacheAccess: () => ({ phase: phase(), generation: 1 }),
  } as EnvContextValue;
  dispose = render(() => <I18nProvider><EnvContext.Provider value={env}><EnvAutomationPage /></EnvContext.Provider></I18nProvider>, host);
  return setPhase;
}
function bind(fetch: typeof globalThis.fetch) {
  release?.();
  release = bindSessionHTTP({ fetch, events: async function* () {} });
}

it('browses environment files and directories from a prompt without issuing a workflow mutation', async () => {
  await page.viewport(1200, 800);
  const phase = mount();
  const fetch = vi.fn<typeof globalThis.fetch>(async input => response(input));
  bind(fetch); phase('ready');
  await expect.element(page.getByRole('button', { name: /Use a template/ })).toBeEnabled();
  await page.getByRole('button', { name: /Use a template/ }).click();
  await expect.element(page.getByRole('textbox', { name: 'Workflow prompt' })).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'Workflow prompt' }).element() as HTMLTextAreaElement;
  const original = editor.value;
  async function browse(kind: string, label: string) {
    const start = Number(host.querySelector<HTMLElement>(`mark[data-kind="${kind}"]`)!.dataset.slot);
    editor.focus(); editor.setSelectionRange(start + 1, start + 1);
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await page.getByRole('button', { name: label, exact: true }).click();
    return page.getByRole('dialog', { name: label });
  }
  const file = await browse('source', 'Choose file');
  await file.getByText('brief [Q1].md', { exact: true }).click();
  await file.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(() => editor.value).toBe(original.replace('[/work]', '[/work/brief [Q1].md]'));
  const prior = editor.value, directory = await browse('output', 'Choose directory');
  await directory.getByRole('button', { name: 'Cancel' }).click();
  expect(editor.value).toBe(prior);
  await browse('output', 'Choose directory');
  await directory.getByText('results', { exact: true }).dblClick();
  await directory.getByRole('button', { name: 'Confirm' }).click();
  await expect.poll(() => editor.value).toContain('[/work/results]');
  expect(fetch.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
});

it('recovers a retained starter from the library without replaying its launch', async () => {
  const definition = workflow('Earlier project').definition;
  localStorage.setItem('automation-readiness:automation-starter:news', JSON.stringify({ definition, session: { kind: 'news', request_id: 'original-request' } }));
  const phase = mount(); const fetch = vi.fn<typeof globalThis.fetch>(async input => response(input));
  bind(fetch); phase('ready');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByText('Earlier project', { exact: true }).click();
  await expect.element(page.getByRole('textbox', { name: 'Workflow', exact: true })).toHaveValue('Earlier project');
  expect(fetch.mock.calls.filter(([path, init]) => init?.method !== 'GET' || String(path).includes('designer-turns'))).toEqual([]);
});

it('waits for authenticated access before loading through the real session binding', async () => {
  const setPhase = mount();
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(host.textContent).not.toContain('Env session HTTP is unavailable');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).not.toContain('Create your first workflow');
  const fetch = vi.fn(async (input: RequestInfo | URL) => response(input));
  bind(fetch); setPhase('ready');
  await expect.element(page.getByRole('button', { name: /^Saved workflow/ })).toBeVisible();
  expect(fetch.mock.calls.map(([input]) => String(input))).toEqual([
    '/_redeven_proxy/api/automation/options', '/_redeven_proxy/api/automation/workflows',
  ]);
  for (const call of vi.mocked(fetch as typeof globalThis.fetch).mock.calls)
    expect(call[1]).toMatchObject({ method: 'GET', sessionBound: true, signal: expect.any(AbortSignal) });
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it('discards late responses from a retired connection and reloads when access recovers', async () => {
  const setPhase = mount();
  let finish!: (value: Response) => void;
  let oldSignal: AbortSignal | undefined;
  bind(vi.fn(async (input, init) => {
    if (String(input).endsWith('/workflows')) {
      oldSignal = init?.signal ?? undefined;
      return new Promise<Response>(resolve => { finish = resolve; });
    }
    return response(input);
  }));
  setPhase('ready');
  await expect.poll(() => !!finish).toBe(true);
  setPhase('revalidating'); release?.(); release = undefined;
  await expect.poll(() => oldSignal?.aborted).toBe(true);
  bind(vi.fn(async input => response(input))); setPhase('ready');
  await expect.element(page.getByRole('button', { name: /^Saved workflow/ })).toBeVisible();
  finish(json([workflow('Retired workflow')]));
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(host.textContent).not.toContain('Retired workflow');
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it('pauses polling across a disconnect and retains the open editor and unsaved edits', async () => {
  const setPhase = mount();
  const fetch = vi.fn(async (input: RequestInfo | URL) => response(input));
  bind(fetch); setPhase('ready');
  await page.getByRole('button', { name: /^Saved workflow/ }).click();
  const title = page.getByRole('textbox', { name: 'Workflow', exact: true });
  await title.fill('My unsaved title');
  const editor = host.querySelector('.automation-canvas');
  setPhase('revalidating'); release?.(); release = undefined;
  fetch.mockClear();
  await new Promise(resolve => setTimeout(resolve, 2700));
  expect(fetch).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('.automation-canvas')).toBe(editor);
  await expect.element(title).toHaveValue('My unsaved title');
  bind(fetch); setPhase('ready');
  await expect.poll(() => fetch.mock.calls.some(([input]) => String(input).endsWith('/runs')), { timeout: 4000 }).toBe(true);
  await expect.element(title).toHaveValue('My unsaved title');
});

it('keeps genuine API failures visible and retries only the library reads', async () => {
  const setPhase = mount();
  const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: false, error: { code: 'UNAVAILABLE', message: 'Workflow storage is unavailable' } }), { status: 503 }));
  bind(fetch); setPhase('ready');
  await expect.element(page.getByRole('alert')).toHaveTextContent('Workflow storage is unavailable');
  const recovered = vi.fn(async (input: RequestInfo | URL) => response(input));
  bind(recovered);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(page.getByRole('button', { name: /^Saved workflow/ })).toBeVisible();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(recovered).toHaveBeenCalledTimes(2);
});

it.each(['light', 'dark'] as const)('uses the shared resource header at desktop and narrow widths in %s mode', async theme => {
  writeStoredLanguagePreference('zh-CN');
  document.documentElement.classList.toggle('dark', theme === 'dark');
  await page.viewport(1440, 900);
  const setPhase = mount(1440);
  bind(vi.fn(async input => String(input).endsWith('/workflows') ? json([]) : response(input)));
  setPhase('ready');
  await expect.poll(() => host.querySelector('.automation-empty h2')?.textContent).toBeTruthy();
  for (const width of [1440, 390]) {
    await page.viewport(width, 900); host.style.width = `${width}px`;
    const header = host.querySelector<HTMLElement>('.redeven-resource-header')!;
    expect(header).not.toBeNull();
    expect(header.getBoundingClientRect().top).toBe(host.getBoundingClientRect().top);
    expect(header.getBoundingClientRect().height).toBe(40);
    expect(getComputedStyle(header.querySelector('h1')!).fontSize).toBe('14px');
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(host.scrollWidth).toBeLessThanOrEqual(width);
    const main = host.querySelector<HTMLElement>('.automation-library')!;
    main.scrollTop = 100;
    expect(header.getBoundingClientRect().top).toBe(host.getBoundingClientRect().top);
    main.scrollTop = 0;
    await page.screenshot({ path: `__screenshots__/automation-header-${theme}-${width}.png` });
  }
});
