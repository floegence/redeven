import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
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
beforeEach(() => {
  const warnings = vi.spyOn(console, 'warn');
  return () => {
    const unowned = warnings.mock.calls.filter(([message]) => String(message).includes('computations created outside'));
    warnings.mockRestore();
    expect(unowned).toEqual([]);
  };
});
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
  if (path.endsWith('/extensions/tools')) return json([]);
  if (path.endsWith('/extensions/skills')) return json({ catalog_version: 1, skills: [] });
  if (path.endsWith('/extensions/skills/sources')) return json({ items: [] });
  if (path.endsWith('/extensions/mcp')) return json({ servers: [] });
  if (path.endsWith('/extensions/agent-plugins')) return json({ items: [], operations: [], sources: [], revision: 1 });
  if (path.endsWith('/runs')) return json({ items: [] });
  if (path.endsWith('/latest-edit')) return json(null);
  if (path.endsWith('/schedule')) return json(null);
  if (path.endsWith('/schedule-history')) return json([]);
  if (path.endsWith('/workflows/saved/extensions/tools')) return json([]);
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

it.each([['light', 'de-DE'], ['dark', 'zh-CN']] as const)('keeps the library switcher in one resource header in %s mode (%s)', async (theme, locale) => {
  writeStoredLanguagePreference(locale);
  document.documentElement.classList.toggle('dark', theme === 'dark');
  await page.viewport(1440, 900);
  const setPhase = mount(1440);
  bind(vi.fn(async input => String(input).endsWith('/workflows') ? json([]) : response(input)));
  setPhase('ready');
  await expect.poll(() => host.querySelector('.automation-empty h2')?.textContent).toBeTruthy();
  await document.fonts.ready;
  const workflows = page.getByRole('tab', { name: automationText(locale, 'history.workflows') });
  const runs = page.getByRole('tab', { name: automationText(locale, 'runs') });
  const main = host.querySelector<HTMLElement>('.automation-library')!;
  for (const width of [1440, 390, 320]) {
    await page.viewport(width, 900); host.style.width = `${width}px`;
    const header = host.querySelector<HTMLElement>('.redeven-resource-header')!;
    const title = header.querySelector('h1')!;
    const bounds = header.getBoundingClientRect();
    expect(bounds.top).toBe(host.getBoundingClientRect().top);
    expect(bounds.height).toBe(40);
    expect(main.getBoundingClientRect().top).toBe(bounds.bottom);
    expect(getComputedStyle(title).fontSize).toBe('14px');
    const tablist = header.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(tablist).not.toBeNull();
    const tabs = tablist.getBoundingClientRect();
    expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(tabs.left);
    expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    expect(tablist.scrollWidth).toBeLessThanOrEqual(tablist.clientWidth);
    expect(tabs.bottom).toBeLessThanOrEqual(bounds.bottom);
    if (width === 1440) expect(tabs.left + tabs.width / 2).toBeCloseTo(bounds.left + bounds.width / 2, 0);
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(host.scrollWidth).toBeLessThanOrEqual(width);
    main.scrollTop = 100;
    expect(header.getBoundingClientRect().top).toBe(host.getBoundingClientRect().top);
    main.scrollTop = 0;
    const evidence = import.meta.env.VITE_AUTOMATION_HEADER_EVIDENCE;
    if (evidence) await page.screenshot({ element: host, path: `${evidence}/automation-header-${theme}-${width}.png` });
  }
  await expect.element(workflows).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('searchbox', { name: automationText(locale, 'search') }).fill('retained filter');
  await runs.click();
  await expect.element(runs).toHaveAttribute('aria-selected', 'true');
  await expect.element(page.getByRole('tabpanel', { name: automationText(locale, 'runs') })).toBeVisible();
  expect(main.hidden).toBe(true);
  runs.element().focus();
  await userEvent.keyboard('{ArrowLeft}');
  await expect.element(workflows).toHaveFocus();
  await expect.element(workflows).toHaveAttribute('aria-selected', 'true');
  await expect.element(page.getByRole('searchbox', { name: automationText(locale, 'search') })).toHaveValue('retained filter');
});

it.each([
  { width: 1440, motion: 'no-preference', forcedColors: 'none' },
  { width: 320, motion: 'reduce', forcedColors: 'active' },
] as const)('settles the library tab motion at $width pixels with $motion', async ({ width, motion, forcedColors }) => {
  const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: typeof motion; forcedColors: typeof forcedColors }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: motion, forcedColors });
  try {
    writeStoredLanguagePreference('de-DE');
    await page.viewport(width, 900);
    const setPhase = mount(width);
    bind(vi.fn(async input => response(input)));
    setPhase('ready');
    await expect.element(page.getByRole('button', { name: /^Saved workflow/ })).toBeVisible();
    await document.fonts.ready;
    const workflows = page.getByRole('tab', { name: automationText('de-DE', 'history.workflows') }).element() as HTMLElement;
    const runs = page.getByRole('tab', { name: automationText('de-DE', 'runs') }).element() as HTMLElement;
    const indicator = () => host.querySelector<HTMLElement>('.automation-home-indicator');
    await expect.poll(() => indicator()?.getBoundingClientRect().left).toBeCloseTo(workflows.getBoundingClientRect().left, 0);
    const pill = indicator()!;
    const from = workflows.getBoundingClientRect();
    const to = runs.getBoundingClientRect();
    expect(pill.getBoundingClientRect().height).toBe(from.height);
    expect(pill.dataset.floeTabIndicator).toBe('pill');
    if (forcedColors === 'active') {
      expect(getComputedStyle(workflows).forcedColorAdjust).toBe('none');
      expect(getComputedStyle(workflows).backgroundColor).toBe(getComputedStyle(pill).borderTopColor);
    } else {
      expect(getComputedStyle(workflows).backgroundColor).toMatch(/^rgba\(.+, 0\)$/);
    }
    const runsPanel = document.getElementById(runs.getAttribute('aria-controls')!)!;
    runs.click();
    expect(runs.getAttribute('aria-selected')).toBe('true');
    expect(runsPanel.hidden).toBe(false);
    if (motion === 'reduce') {
      expect(pill.getAnimations()).toHaveLength(0);
      expect(runsPanel.getAnimations()).toHaveLength(0);
      expect(pill.getBoundingClientRect().left).toBeCloseTo(to.left, 0);
      expect(getComputedStyle(runsPanel).opacity).toBe('1');
      expect(getComputedStyle(pill).forcedColorAdjust).toBe('none');
      expect(getComputedStyle(pill).borderTopStyle).toBe('solid');
    } else {
      const slide = pill.getAnimations().find(animation => (animation as CSSTransition).transitionProperty === 'transform');
      const reveal = runsPanel.getAnimations().find(animation => (animation as CSSTransition).transitionProperty === 'opacity');
      expect(slide).toBeDefined();
      expect(reveal).toBeDefined();
      slide!.pause();
      slide!.currentTime = Number(slide!.effect!.getTiming().duration) / 4;
      const between = pill.getBoundingClientRect().left;
      expect(between).toBeGreaterThan(from.left + 1);
      expect(between).toBeLessThan(to.left - 1);
      const evidence = import.meta.env.VITE_AUTOMATION_HEADER_EVIDENCE;
      if (evidence) await page.screenshot({ element: pill.parentElement!, path: `${evidence}/automation-tab-slide.png` });
      runs.focus();
      await userEvent.keyboard('{ArrowLeft}');
      await expect.element(page.getByRole('tab', { name: automationText('de-DE', 'history.workflows') })).toHaveFocus();
      expect(runsPanel.inert).toBe(true);
      await expect.poll(() => pill.getBoundingClientRect().left).toBeCloseTo(from.left, 0);
      expect(pill.getBoundingClientRect().width).toBeCloseTo(from.width, 0);
      runs.click();
      await expect.poll(() => pill.getBoundingClientRect().left).toBeCloseTo(to.left, 0);
    }
    expect(pill.getBoundingClientRect().width).toBeCloseTo(to.width, 0);
  } finally {
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' });
  }
});
