import '../../../index.css';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import axe from 'axe-core';
import { I18nProvider } from '../../i18n';
import { writeStoredLanguagePreference } from '../../i18n/storage';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../../i18n/storageKey';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { StorageSettings } from './StorageSettings';
import type { StorageEntry, StorageSnapshot } from './storageOverview';
const request = vi.hoisted(() => vi.fn());
vi.mock('../../services/localApi', async original => ({ ...await original<object>(), fetchLocalApiJSON: request }));
let dispose: (() => void) | undefined;
let host: HTMLDivElement;
afterEach(() => { dispose?.(); host?.remove(); request.mockReset(); localStorage.removeItem('storage-design-theme'); localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY); document.documentElement.classList.remove('dark'); });
const entry = (id: string, bytes = 3456789, extra: Partial<StorageEntry> = {}): StorageEntry => ({ sampled_at: 1794801600000, files: 128, directories: 4, parts: [{ name: 'packages', kind: 'directory', bytes: Math.floor(bytes * .8), files: 100 }, { name: 'state', kind: 'directory', bytes: bytes - Math.floor(bytes * .8), files: 28 }], other_bytes: 0, other_count: 0, id, path: `/environment/${id}`, kind: 'persistent', backup: 'environment', bytes, complete: true, present: true, ...extra });
const snapshot = (entries: StorageEntry[], extra: Partial<StorageSnapshot> = {}): StorageSnapshot => ({ entries, scanning: false, completed: entries.length, sampled_at: 1794801600000, volume: { total: 1000000000000, free: 640000000000, used: 360000000000 }, ...extra });
function mount(canAdmin = true, active = true, locale: 'en-US' | 'zh-CN' | 'zh-TW' | 'de-DE' = 'en-US', dark = false) {
  writeStoredLanguagePreference(locale);
  host = document.createElement('div');
  Object.assign(host.style, { width: '320px', maxWidth: '100%', padding: '16px' });
  document.body.appendChild(host);
  const [allowed, setAllowed] = createSignal(canAdmin), [visible, setVisible] = createSignal(active), [scope, setScope] = createSignal('environment-a');
  const [unavailable, setUnavailable] = createSignal<'loading' | 'disconnected' | 'failed'>();
  const manage = vi.fn();
  dispose = render(() => <I18nProvider><FloeProvider config={{ theme: { storageKey: 'storage-design-theme', defaultTheme: dark ? 'dark' : 'light' } }}><StorageSettings unavailable={unavailable()} canClean={allowed()} canAdmin={allowed()} active={visible()} scope={scope()} onManage={manage} /></FloeProvider></I18nProvider>, host);
  return { setAllowed, setVisible, setScope, setUnavailable, manage };
}
it('accounts for conversation data, retained images and working files inside Flower', async () => {
  request.mockResolvedValue(snapshot([entry('flower', 100), entry('flower_media', 150, { path: '/environment/computer/keyframes' }), entry('task_files', 200), entry('computer', 40)]));
  mount();
  const flower = page.getByRole('button', { name: 'View Flower storage' });
  await expect.element(flower).toHaveTextContent('450 byte');
  await expect.element(page.getByRole('button', { name: 'View Computer and browser storage' })).toHaveTextContent('40 byte');
  expect(host.querySelectorAll('.storage-usage-main')).toHaveLength(2);
  await flower.click();
  expect(host.querySelectorAll('.storage-flower-locations > div')).toHaveLength(3);
  expect(host.querySelector('[data-storage-component="flower_media"]')?.textContent).toContain('150 byte');
  expect(host.querySelector('[data-storage-component="flower_media"] code')?.textContent).toBe('/environment/computer/keyframes');
});
it.each(['pending', 'unavailable'] as const)('does not present a partial Flower total when images are %s', async state => {
  request.mockResolvedValue(snapshot([entry('flower', 100), entry('flower_media', 0, { complete: false, sampled_at: state === 'pending' ? 0 : 42 }), entry('task_files', 200), entry('computer', 40)]));
  mount();
  const flower = page.getByRole('button', { name: 'View Flower storage' });
  await expect.element(flower).toHaveTextContent(state === 'pending' ? 'Waiting' : 'Unavailable');
  await expect.element(page.getByRole('button', { name: 'View Computer and browser storage' })).toHaveTextContent('40 byte');
  await flower.click();
  expect(host.querySelector('[data-storage-component="flower"]')?.textContent).toContain('100 byte');
  expect(host.querySelector('[data-storage-component="flower_media"]')?.textContent).toContain(state === 'pending' ? 'Waiting' : 'Unavailable');
  expect(host.querySelector('.storage-detail-metrics')).toBeNull();
});
it('opens statistics before offering explicit feature navigation', async () => {
  request.mockResolvedValue(snapshot([entry('apps'), entry('skills', 500)]));
  const { manage } = mount();
  const row = page.getByRole('button', { name: 'View Apps storage' });
  await expect.element(row).toBeVisible();
  expect(host.querySelector('.storage-usage-list li')?.textContent).toContain('Apps');
  expect(host.querySelector('.storage-detail')).toBeNull();
  await row.click();
  expect(manage).not.toHaveBeenCalled();
  await expect.element(page.getByRole('region', { name: 'Storage details for Apps' })).toBeVisible();
  await expect.element(page.getByText('Storage breakdown', { exact: true })).toBeVisible();
  expect(host.querySelector('.storage-detail')?.textContent).toContain('packages');
  expect(host.querySelector('.storage-detail')?.textContent).toContain('128');
  await page.getByRole('button', { name: 'Open App Center', exact: true }).click();
  expect(manage).toHaveBeenCalledWith({ kind: 'apps' });
  await row.click();
  expect(host.querySelector('.storage-detail')).toBeNull();
});
it('shows capacity and completed locations while polling, preserving expanded content and keyboard focus', async () => {
  const initial = snapshot([entry('apps', 0, { complete: false, present: false, sampled_at: 0 }), entry('skills', 500)], { scanning: true, completed: 1, sampled_at: 0 });
  request.mockResolvedValueOnce(initial).mockResolvedValue(snapshot([entry('apps'), entry('skills', 500)]));
  mount();
  await expect.element(page.getByText('640 GB', { exact: true })).toBeVisible();
  await expect.element(page.getByText('Updating · 1/2', { exact: true })).toBeVisible();
  const row = page.getByRole('button', { name: 'View Apps storage' });
  await row.click();
  await expect.element(page.getByText('This location is being measured. You can keep browsing.', { exact: true })).toBeVisible();
  const element = host.querySelector('[aria-expanded=true]');
  await expect.poll(() => request.mock.calls.length).toBe(2);
  expect(host.querySelector('[aria-expanded=true]')).toBe(element);
  expect(document.activeElement).toBe(element);
  expect(host.querySelector('.storage-detail')?.textContent).toContain('packages');
  await userEvent.keyboard('{Enter}');
  expect(host.querySelector('.storage-detail')).toBeNull();
  expect(host.querySelector('.storage-usage-list li')?.textContent).toContain('Apps');
});
it('does not read before presentation or without administrator access', async () => {
  request.mockResolvedValue(snapshot([]));
  const { setAllowed, setVisible } = mount(false, false);
  setVisible(true); expect(request).not.toHaveBeenCalled();
  setAllowed(true); await expect.poll(() => request.mock.calls.length).toBe(1);
});
it.each(['permission', 'scope', 'hidden', 'unmount'] as const)('fences late inventory on %s changes', async reason => {
  let finish!: (value: unknown) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(snapshot([]));
  const control = mount();
  await expect.poll(() => request.mock.calls.length).toBe(1);
  const signal = request.mock.calls[0][1].signal as AbortSignal;
  if (reason === 'permission') control.setAllowed(false);
  if (reason === 'scope') control.setScope('environment-b');
  if (reason === 'hidden') control.setVisible(false);
  if (reason === 'unmount') { dispose?.(); dispose = undefined; }
  finish(snapshot([entry('apps', 1, { path: '/secret-path' })]));
  await Promise.resolve(); await Promise.resolve();
  expect(signal.aborted).toBe(true);
  expect(host.textContent).not.toContain('/secret-path');
  expect(host.querySelector('.storage-usage-link')).toBeNull();
});
it('clears published details on permission and scope loss and stops polling when hidden', async () => {
  request.mockResolvedValue(snapshot([entry('apps', 1, { path: '/secret-path' })], { scanning: true }));
  const control = mount();
  await page.getByRole('button', { name: 'View Apps storage' }).click();
  expect(host.textContent).toContain('/secret-path');
  control.setVisible(false);
  await new Promise(resolve => setTimeout(resolve, 850));
  expect(request).toHaveBeenCalledOnce();
  control.setAllowed(false);
  expect(host.textContent).not.toContain('/secret-path');
  control.setVisible(true); control.setAllowed(true);
  await page.getByRole('button', { name: 'View Apps storage' }).click();
  control.setScope('environment-b');
  expect(host.querySelector('.storage-detail')).toBeNull();
});
it('distinguishes storage loading, disconnected, failed and restricted access before reading', async () => {
  request.mockResolvedValue(snapshot([entry('skills')]));
  const control = mount(false);
  const message = () => host.querySelector('.storage-overview [role=status]')?.textContent;
  expect(message()).toContain('Administrator access');
  control.setUnavailable('loading');
  control.setAllowed(true);
  expect(message()).toContain('Loading');
  control.setUnavailable('disconnected');
  expect(message()).toContain('Reconnect');
  control.setUnavailable('failed');
  expect(message()).toContain('Could not read settings');
  expect(request).not.toHaveBeenCalled();
  control.setUnavailable(undefined);
  await expect.element(page.getByRole('button', { name: 'View Managed skills storage' })).toBeVisible();
  expect(request).toHaveBeenCalledOnce();
});

it('replaces a failed first inspection with a single retry state', async () => {
  request.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(snapshot([entry('skills')]));
  mount();
  await expect.element(page.getByRole('alert')).toBeVisible();
  expect(host.querySelector('.storage-skeleton, .storage-capacity')).toBeNull();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'View Managed skills storage' })).toBeVisible();
});

it('names the configuration location when an owner has no dedicated editor', async () => {
  request.mockResolvedValue(snapshot([entry('access')]));
  const { manage } = mount();
  await page.getByRole('button', { name: 'View Access credentials storage' }).click();
  const action = host.querySelector<HTMLButtonElement>('.storage-detail-footer > button')!;
  expect(action.textContent).toContain('View configuration file location');
  await userEvent.click(action);
  expect(manage).toHaveBeenCalledWith({ kind: 'settings', section: 'config' });
});

it('retains measurements and expansion after a failed refresh and offers retry', async () => {
  request.mockResolvedValueOnce(snapshot([entry('skills', 1)])).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(snapshot([entry('skills', 500)]));
  mount();
  await page.getByRole('button', { name: 'View Managed skills storage' }).click();
  await page.getByRole('button', { name: 'Inspect storage', exact: true }).click();
  expect(request.mock.calls[1][0]).toBe('/_redeven_proxy/api/storage?refresh=1');
  await expect.element(page.getByRole('alert')).toBeVisible();
  await expect.element(page.getByText('Storage breakdown', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.poll(() => host.querySelector('.storage-usage-size')?.textContent).toBe('500 byte');
});
it('keeps missing locations collapsed and exposes only owner-bound cache actions', async () => {
  request.mockImplementation(async (url: string) => url.endsWith('/caches') ? { entries: [] } : snapshot([entry('skills', 0, { present: false }), entry('cache', 50)]));
  const { manage } = mount();
  await page.getByRole('button', { name: 'View Cache storage' }).click();
  expect(host.querySelector('details')?.open).toBe(false);
  expect(host.querySelector('.storage-detail-footer > button')).toBeNull();
  expect(manage).not.toHaveBeenCalled();
  await userEvent.click(host.querySelector('details > summary')!);
  await page.getByRole('button', { name: 'View Managed skills storage' }).click();
  expect(host.querySelector('details .storage-detail')).not.toBeNull();
});
it('does not present failed or unmeasured bytes as statistics', async () => {
  request.mockResolvedValue(snapshot([entry('apps', 123456789, { complete: false }), entry('runtime', 0, { complete: false, present: false, sampled_at: 0 })]));
  mount();
  await page.getByRole('button', { name: 'View Apps storage' }).click();
  expect(host.querySelector('.storage-usage-size')?.textContent).toBe('Unavailable');
  expect(host.querySelector('.storage-detail-metrics')).toBeNull();
  expect(host.querySelector('.storage-parts')).toBeNull();
  expect(host.querySelector('.storage-usage-track')).toBeNull();
});
it('reads the current server snapshot on return while retaining the last observation', async () => {
  request.mockResolvedValueOnce(snapshot([entry('skills', 100)])).mockResolvedValueOnce(snapshot([entry('skills', 500)]));
  const { setVisible } = mount();
  await expect.element(page.getByRole('button', { name: 'View Managed skills storage' })).toBeVisible();
  setVisible(false); expect(request).toHaveBeenCalledOnce();
  setVisible(true);
  await expect.poll(() => request.mock.calls.length).toBe(2);
  expect(request.mock.calls[1][0]).toBe('/_redeven_proxy/api/storage');
  await expect.poll(() => host.querySelector('.storage-usage-size')?.textContent).toBe('500 byte');
});
it.each(([320, 768, 1280] as const).flatMap(width => (['en-US', 'zh-CN', 'zh-TW', 'de-DE'] as const).flatMap(locale => [false, true].map(dark => ({ width, locale, dark })))))('presents usable overview and details at $width / $locale / dark=$dark', async ({ width, locale, dark }) => {
  await page.viewport(width, 1000);
  request.mockResolvedValue(snapshot([entry('flower', 7700000000), entry('apps', 322400000, { path: '/very-long-environment-root/'.repeat(6) }), entry('task_files', 12000000), entry('configuration', 5700), entry('terminal', 300), entry('audit', 0, { present: false, complete: false })]));
  mount(true, true, locale, dark); host.style.width = '100%'; host.style.maxWidth = '800px';
  await expect.poll(() => host.querySelectorAll('.storage-usage-main').length).toBe(5);
  const group = host.querySelector<HTMLElement>('.storage-usage-group')!;
  expect(parseFloat(getComputedStyle(group).borderRadius)).toBeGreaterThan(0);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  await page.screenshot();
  await userEvent.click(group.querySelectorAll('button.storage-usage-main')[1]);
  const detail = host.querySelector<HTMLElement>('.storage-detail')!;
  expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  await page.screenshot();
  if (locale === 'en-US' && width === 768) {
    const result = await axe.run(host, { rules: { region: { enabled: false } } });
    expect(result.violations.filter(item => ['critical', 'serious'].includes(item.impact ?? ''))).toEqual([]);
  }
});

it('loads scoped conversation titles on demand and opens the exact thread', async () => {
  request.mockImplementation(async (url: string) => url.includes('/storage/tasks') ? { entries: [{ ...entry('thread-exact', 300), title: 'Release preparation', available: true, can_clean: true }], next_cursor: '' } : snapshot([entry('flower', 100), entry('task_files', 300)]));
  const { manage } = mount();
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  expect(request).toHaveBeenCalledTimes(1);
  await page.getByRole('button', { name: 'Working files by conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Open conversation: Release preparation' }).click();
  expect(manage).toHaveBeenCalledWith({ kind: 'thread', threadID: 'thread-exact' });
  expect(host.querySelector('.storage-task-meta')?.textContent).toContain('thread-exact');
});
it('preserves the owning canvas when opening a working-file conversation', async () => {
  request.mockImplementation(async (url: string) => url.includes('/storage/tasks') ? { entries: [{ ...entry('canvas-child', 300), title: 'Canvas research', available: true, can_clean: true, tessiven_canvas_id: 'commerce' }], next_cursor: '' } : snapshot([entry('flower'), entry('task_files')]));
  const { manage } = mount();
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'Working files by conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Open conversation: Canvas research' }).click();
  expect(manage).toHaveBeenCalledWith({ kind: 'thread', threadID: 'canvas-child', tessivenCanvasID: 'commerce' });
});
it('confirms cache scope and refreshes capacity after owner cleanup', async () => {
  let cleared = false;
  request.mockImplementation(async (url: string, init: RequestInit) => {
    if (url.endsWith('/caches') && init.method === 'POST') { cleared = true; return { bytes: 500, files: 2 }; }
    if (url.endsWith('/caches')) return { entries: [{ id: 'browser:browser-main', owner: 'computer', name: 'Research', state: 'ready', bytes: cleared ? 0 : 500, files: cleared ? 0 : 2 }] };
    return snapshot([entry('computer', cleared ? 1000 : 1500)]);
  });
  mount();
  await page.getByRole('button', { name: 'View Computer and browser storage' }).click();
  await page.getByRole('button', { name: 'Clear cache', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear cache' });
  await expect.element(dialog).toBeVisible();
  expect(request.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(0);
  await expect.element(dialog.getByText('Sign-ins, cookies, history, site data and downloads are kept.', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Clear cache', exact: true }).click();
  await expect.element(page.getByText('Removed 500 byte. Storage is updating.', { exact: true })).toBeVisible();
  expect(request.mock.calls.find(([, init]) => init.method === 'POST')?.[1].body).toBe(JSON.stringify({ id: 'browser:browser-main' }));
  expect(request.mock.calls.some(([url]) => url === '/_redeven_proxy/api/storage?refresh=1')).toBe(true);
  await expect.poll(() => host.querySelector('.storage-usage-size')?.textContent).toBe('1 kB');
});
it('routes busy browsers to their owner and never offers deletion of live caches', async () => {
  request.mockImplementation(async (url: string) => url.endsWith('/caches') ? { entries: [{ id: 'browser:browser-main', owner: 'computer', name: 'Research', state: 'in_use', bytes: 500, files: 2 }] } : snapshot([entry('computer')]));
  const { manage } = mount();
  await page.getByRole('button', { name: 'View Computer and browser storage' }).click();
  await page.getByRole('button', { name: 'Manage browsers', exact: true }).click();
  expect(manage).toHaveBeenCalledWith({ kind: 'settings', section: 'browser' });
  expect(host.textContent).not.toContain('Clear cache');
});
it('does not replay uncertain cleanup and requires current inspection before another action', async () => {
  request.mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method === 'POST') throw new Error('lost response');
    return url.endsWith('/caches') ? { entries: [{ id: 'source-icons', owner: 'cache', name: '', state: 'ready', bytes: 500, files: 2 }] } : snapshot([entry('cache')]);
  });
  mount();
  await page.getByRole('button', { name: 'View Cache storage' }).click();
  await page.getByRole('button', { name: 'Clear cache', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear cache', exact: true }).click();
  await expect.element(page.getByRole('alert')).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Clear cache', exact: true })).toBeDisabled();
  expect(request.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1);
  await page.getByRole('button', { name: 'Refresh caches', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Clear cache', exact: true })).toBeEnabled();
  expect(request.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1);
});
it('cleans working files through the existing exact-thread owner after confirmation', async () => {
  let cleared = false;
  request.mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method === 'DELETE') { cleared = true; return {}; }
    return url.includes('/storage/tasks') ? { entries: [{ ...entry('thread-exact', cleared ? 0 : 300, { files: cleared ? 0 : 3 }), title: 'Release preparation', available: true, can_clean: true }], next_cursor: '' } : snapshot([entry('flower', 100), entry('task_files', cleared ? 0 : 300)]);
  });
  mount();
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'Working files by conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Clear working files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().textContent).toContain('Release preparation');
  expect(dialog.element().textContent).toContain('thread-exact');
  expect(dialog.element().textContent).toContain('300 byte');
  expect(dialog.element().textContent).toMatch(/Files\s*3/);
  await expect.poll(() => dialog.element().getAttribute('data-floating-presence')).toBe('open');
  await Promise.all(dialog.element().getAnimations().map(animation => animation.finished));
  await page.screenshot();
  await dialog.getByRole('button', { name: 'Clear working files', exact: true }).click();
  await expect.element(page.getByText('Working files cleared. Storage is updating.', { exact: true })).toBeVisible();
  expect(request.mock.calls.find(([, init]) => init.method === 'DELETE')?.[0]).toBe('/_redeven_proxy/api/ai/threads/thread-exact/task-files');
});
it('preserves prior pages and retries a failed next page without duplicating thread rows', async () => {
  let nextReads = 0;
  request.mockImplementation(async (url: string) => {
    if (url.includes('/storage/tasks?')) { if (++nextReads === 1) throw new Error('offline'); return { entries: [{ ...entry('thread-b'), title: 'Second', available: true, can_clean: false }], next_cursor: '' }; }
    if (url.includes('/storage/tasks')) return { entries: [{ ...entry('thread-a'), title: 'First', available: true, can_clean: true }], next_cursor: 'thread-a' };
    return snapshot([entry('flower'), entry('task_files')]);
  });
  mount();
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'Working files by conversation', exact: true }).click();
  await page.getByRole('button', { name: 'Load more', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Open conversation: First' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Open conversation: Second' })).toBeVisible();
  expect(host.querySelectorAll('.storage-task-list > li')).toHaveLength(2);
  await expect.element(page.getByRole('button', { name: 'Clear working files', exact: true }).last()).toBeDisabled();
});
it.each(['scope', 'permission', 'hidden'] as const)('fences late conversation detail reads after %s changes', async reason => {
  let finish!: (value: unknown) => void;
  request.mockImplementation(async (url: string) => url.includes('/storage/tasks') ? new Promise(resolve => { finish = resolve; }) : snapshot([entry('flower'), entry('task_files')]));
  const control = mount();
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'Working files by conversation', exact: true }).click();
  await expect.poll(() => !!finish).toBe(true);
  const signal = request.mock.calls.find(([url]) => url.includes('/storage/tasks'))?.[1].signal as AbortSignal;
  if (reason === 'scope') control.setScope('other');
  if (reason === 'permission') control.setAllowed(false);
  if (reason === 'hidden') control.setVisible(false);
  finish({ entries: [{ ...entry('private-id'), title: 'Private conversation', available: true, can_clean: true }], next_cursor: '' });
  await Promise.resolve(); await Promise.resolve();
  expect(signal.aborted).toBe(true);
  expect(host.textContent).not.toContain('Private conversation');
});
it.each(([320, 768] as const).flatMap(width => (['en-US', 'zh-CN', 'zh-TW', 'de-DE'] as const).map(locale => ({ width, locale, dark: width === 768 }))))('keeps management usable at $width / $locale', async ({ width, locale, dark }) => {
  await page.viewport(width, 1100);
  request.mockImplementation(async (url: string) => {
    if (url.endsWith('/storage/tasks')) return { entries: [{ ...entry('thread-a-f65a573a-0a54-4e8a-876c-951ac5658522', 280000000), title: locale.startsWith('zh') ? '产品发布准备与网站交互设计' : 'Release preparation and product interaction design', available: true, can_clean: true }, { ...entry('thread-b', 1200000), title: 'Research', available: true, can_clean: false }], next_cursor: '' };
    if (url.endsWith('/caches')) return { entries: [{ id: 'browser:browser-main', owner: 'computer', name: 'Research', state: 'ready', bytes: 840000000, files: 100 }, { id: 'browser:profile-other', owner: 'computer', name: 'Work', state: 'in_use', bytes: 78000000, files: 30 }] };
    return snapshot([entry('flower', 4000000000), entry('task_files', 281200000), entry('computer', 1900000000)]);
  });
  mount(true, true, locale, dark); host.style.width = '100%'; host.style.maxWidth = '800px';
  await expect.poll(() => host.querySelectorAll('.storage-usage-main').length).toBe(2);
  await userEvent.click(host.querySelectorAll('.storage-usage-main')[0]);
  await userEvent.click(host.querySelector('.storage-threads-disclosure')!);
  await expect.poll(() => host.querySelectorAll('.storage-task-list > li').length).toBe(2);
  const detail = host.querySelector<HTMLElement>('.storage-detail')!;
  for (const element of detail.querySelectorAll<HTMLElement>('.storage-task-heading > span, .storage-task-meta button')) {
    expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(detail.getBoundingClientRect().right);
  }
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  await page.screenshot();
  await userEvent.click(host.querySelectorAll('.storage-usage-main')[1]);
  await expect.poll(() => host.querySelectorAll('.storage-cache-list > li').length).toBe(2);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  await page.screenshot();
  const result = await axe.run(host, { rules: { region: { enabled: false } } });
  expect(result.violations.filter(item => ['critical', 'serious'].includes(item.impact ?? ''))).toEqual([]);
});

it('explains retained keyframes with keyboard and click help without offering cache deletion', async () => {
  request.mockResolvedValue(snapshot([entry('flower_media', 1600000000, { path: '/environment/computer/keyframes' })]));
  mount();
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  const help = page.getByRole('button', { name: 'About Screenshots and images', exact: true });
  await help.click();
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('Screenshots');
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('no conversation references');
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('Counted under Flower');
  expect(host.querySelector('.storage-cache-management')).toBeNull();
  expect(request.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true);
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  expect(host.querySelector('.storage-detail')).not.toBeNull();
  const trigger = host.querySelector<HTMLButtonElement>('[aria-label="About Screenshots and images"]')!;
  expect(document.getElementById(trigger.getAttribute('aria-describedby')!)?.textContent).toContain('Screenshots');
  trigger.blur(); trigger.focus();
  await expect.element(page.getByRole('tooltip')).toBeVisible();
});

it.each(['hidden', 'access', 'scope'] as const)('dismisses storage explanations on %s changes', async reason => {
  request.mockResolvedValue(snapshot([entry('flower_media', 100, { path: '/environment/computer/keyframes' })]));
  const controls = mount();
  await page.getByRole('button', { name: 'View Flower storage' }).click();
  await page.getByRole('button', { name: 'About Screenshots and images', exact: true }).click();
  await expect.element(page.getByRole('tooltip')).toBeVisible();
  if (reason === 'hidden') controls.setVisible(false);
  if (reason === 'access') controls.setAllowed(false);
  if (reason === 'scope') controls.setScope('other');
  await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  expect(controls.manage).not.toHaveBeenCalled();
});
it('does not infer removability from an unrecognized directory name', async () => {
  request.mockResolvedValue(snapshot([entry('apps', 100, { parts: [{ name: 'keyframes', kind: 'directory', bytes: 100, files: 1 }] })]));
  mount();
  await page.getByRole('button', { name: 'View Apps storage' }).click();
  await page.getByRole('button', { name: 'About keyframes', exact: true }).click();
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('A file or folder name alone does not show whether deletion is safe');
  await expect.element(page.getByRole('tooltip')).not.toHaveTextContent('Screenshots');
});
it.each(([320, 768] as const).flatMap(width => (['en-US', 'zh-CN', 'zh-TW', 'de-DE'] as const).map(locale => ({ width, locale }))))('keeps storage explanations readable at $width in $locale', async ({ width, locale }) => {
  await page.viewport(width, 900);
  request.mockImplementation(async (url: string) => url.endsWith('/caches') ? { entries: [] } : snapshot([
    entry('flower', 240000000, { path: '/environment/ai' }),
    entry('flower_media', 1600000000, { path: '/environment/computer/keyframes' }),
    entry('task_files', 12000000, { path: '/environment/task-files' }),
    entry('computer', 800000000, { kind: 'mixed', parts: [{ name: 'browser', kind: 'directory', bytes: 800000000, files: 30 }] }),
  ]));
  mount(true, true, locale, width === 768); host.style.width = '100%'; host.style.maxWidth = '800px';
  await expect.poll(() => host.querySelectorAll('.storage-usage-main').length).toBe(2);
  await userEvent.click(host.querySelector<HTMLButtonElement>('.storage-usage-main')!);
  await userEvent.click(host.querySelector<HTMLButtonElement>('[data-storage-component="flower_media"] .storage-help')!);
  await expect.element(page.getByRole('tooltip')).toBeVisible();
  const tooltip = document.querySelector<HTMLElement>('[role="tooltip"]')!;
  await expect.poll(() => tooltip.getAttribute('data-floating-presence')).toBe('open');
  await expect.poll(() => tooltip.getBoundingClientRect().width).toBeGreaterThan(100);
  const bounds = tooltip.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0); expect(bounds.right).toBeLessThanOrEqual(width);
  expect(bounds.top).toBeGreaterThanOrEqual(0); expect(bounds.bottom).toBeLessThanOrEqual(900);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  await page.screenshot();
  if (locale === 'en-US') {
    const result = await axe.run(host, { rules: { region: { enabled: false } } });
    expect(result.violations.filter(item => ['critical', 'serious'].includes(item.impact ?? ''))).toEqual([]);
  }
});

it('switches storage scope and pages owner bindings without double counting or leaking paths', async () => {
  request.mockImplementation(async (url: string) => url.includes('/locations') ? { entries: [{id:'run1',owner:'automation',path:'/external/run1',role:'run_files',backup:'external'}], next_cursor: '' } : snapshot([entry(url.includes('scope=device') ? 'catalog' : 'access', 40)]));
  const control = mount();
  await page.getByRole('button', {name:'View Access credentials storage'}).click();
  await expect.element(page.getByText('Backup scope: Environment backup', {exact:true})).toBeVisible();
  await page.getByRole('button', {name:'Device data',exact:true}).click();
  await expect.element(page.getByRole('button', {name:'View Environment catalog storage'})).toBeVisible();
  expect(host.textContent).not.toContain('/environment/access');
  await page.getByRole('button', {name:'Bound locations',exact:true}).click();
  await expect.element(page.getByText('/external/run1',{exact:true})).toBeVisible();
  expect(host.querySelector('.storage-capacity')).toBeNull();
  await page.getByRole('button', {name:'Open Automations',exact:true}).click();
  expect(control.manage).toHaveBeenCalledWith({kind:'automation'});
  control.setAllowed(false);
  expect(host.textContent).not.toContain('/external/run1');
  expect(host.textContent).toContain('Administrator access is required to inspect storage.');
});
