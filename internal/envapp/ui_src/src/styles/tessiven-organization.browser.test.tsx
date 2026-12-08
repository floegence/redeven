import '../index.css';
import '../ui/flower-feature.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { render } from 'solid-js/web';
import { Suspense, createSignal } from 'solid-js';
import { page, userEvent } from 'vitest/browser';
import { afterEach, expect, it, vi } from 'vitest';
import axe from 'axe-core';
import { TessivenPage } from '../../../../tessiven_ui/src/TessivenPage';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import { GlobalFlowerContextMenu } from '../../../../flower_ui/src/GlobalFlowerContextMenu';
import type { Canvas, TessivenTransport, Version } from '../../../../tessiven_ui/src/types';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.(); document.body.replaceChildren(); vi.restoreAllMocks(); localStorage.clear();
  document.documentElement.removeAttribute('style');
  document.documentElement.classList.remove('dark', 'light');
  delete document.documentElement.dataset.floeShellTheme;
});
async function mount({ width = 1200, locale = 'en-US', dark = false, canWrite = true, view = 'cards', empty = false } = {}) {
  await page.viewport(width, 850);
  const host = document.createElement('div'); host.style.cssText = 'width:100%;height:810px'; document.body.append(host);
  let records: Canvas[] = empty ? [] : [
    { id: 'commerce', title: 'Commerce / Production', description: 'Storefront and order processing.', latest_version: 3, archived: false, created_at: 1, updated_at: 1794834000000, organization: { revision: 1, pinned: false, tags: ['Production', 'Services'] } },
    { id: 'platform', title: 'Platform / Architecture', description: 'Shared platform services.', latest_version: 6, archived: false, created_at: 1, updated_at: 1794747000000, organization: { revision: 1, pinned: false, tags: ['Architecture'] } },
    { id: 'data', title: 'Data / Analytics', description: 'Data processing and storage.', latest_version: 2, archived: false, created_at: 1, updated_at: 1794650000000 },
  ];
  let notify = () => {};
  let fail = false;
  let wait: Promise<void> | undefined;
  let previewWait: Promise<void> | undefined;
  let pageFallbacks = 0;
  let genericAsk = 0;
  const [writable, setWritable] = createSignal(canWrite);
  const t = tessivenText(locale);
  const request = vi.fn(async (method: string, path: string, body?: { archived?: boolean; expected_revision?: number; pinned?: boolean; tags?: string[] }) => {
    if (path.startsWith('/canvases?')) {
      const query = new URLSearchParams(path.split('?')[1]);
      const candidates = records.filter(record => String(record.archived) === query.get('archived') && record.title.toLowerCase().includes((query.get('query') ?? '').toLowerCase()));
      const ordered = candidates.filter(record => !query.get('tag') || record.organization?.tags.includes(query.get('tag')!))
        .sort((a, b) => Number(!!b.organization?.pinned) - Number(!!a.organization?.pinned) || b.updated_at - a.updated_at);
      return { canvases: structuredClone(ordered), tags: [...new Set(candidates.flatMap(record => record.organization?.tags ?? []))].sort() };
    }
    const record = records.find(record => path.split('/')[2] === record.id);
    if (!record) throw new Error('Missing fixture canvas');
    if (path.endsWith('/organization')) {
      await wait;
      if (fail) throw Object.assign(new Error('Concurrent change'), { code: 'TESSIVEN_ORGANIZATION_CONFLICT' });
      if (body?.expected_revision !== (record.organization?.revision ?? 0)) throw new Error('Wrong revision');
      record.organization = { revision: body!.expected_revision! + 1, pinned: body?.pinned ?? record.organization?.pinned ?? false, tags: body?.tags ?? record.organization?.tags ?? [] };
      return structuredClone(record);
    }
    if (path.endsWith('/archive')) { record.archived = body!.archived!; return { archived: record.archived }; }
    if (path.endsWith('/delete')) { records = records.filter(item => item.id !== record.id); return { deleted: true }; }
    if (path.endsWith('/flower-threads')) return { threads: [] };
    if (!path.includes('/versions/')) return structuredClone(record);
    await previewWait;
    return { canvas_id: record.id, number: record.latest_version, digest: 'fixture', document_yaml: '', created_at: 1, source: 'flower', summary: '', document: {
      apiVersion: 'redeven.io/tessiven/v1.1.0', kind: 'ServiceCanvas', metadata: { title: record.title },
      nodes: [{ id: 'app', name: 'app-01', runtimeRef: 'local:app' }, { id: 'db', name: 'data-01', runtimeRef: 'local:data' }],
      services: [{ id: 'api', name: 'Application API', kind: 'api' }, { id: 'storage', name: 'Database', kind: 'database' }],
      instances: [{ id: 'api-app', serviceRef: 'api', nodeRef: 'app', role: 'standalone' }, { id: 'storage-db', serviceRef: 'storage', nodeRef: 'db', role: 'primary' }],
      relations: [{ id: 'write', from: 'api', to: 'storage', kind: 'writes', protocol: 'SQL', evidenceRefs: [] }],
    } } satisfies Version;
  });
  dispose = render(() => <FloeProvider config={{ storage: { namespace: 'tessiven-organization-test', enabled: true }, theme: { defaultTheme: dark ? 'dark' : 'light', shellPresets: builtInShellThemePresets, defaultShellPreset: { light: 'porcelain-light', dark: 'classic-dark' } } }}>
    <GlobalFlowerContextMenu label="Ask Flower" editingLabels={{ undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select all', openLink: 'Open link', copyLink: 'Copy link' }} prepare={() => () => { genericAsk++; }} onError={error => { throw error; }}>
      <Suspense fallback={<div ref={() => { pageFallbacks++; }} data-page-replaced />}>
      <TessivenPage t={t} locale={locale} canWrite={writable()} transport={{ request, subscribe: changed => { notify = changed; return () => {}; } } as TessivenTransport}
        renderFlower={() => <div />} onOpenService={() => {}} />
      </Suspense>
    </GlobalFlowerContextMenu>
  </FloeProvider>, host);
  const ready = empty ? page.getByRole('heading', { name: t('emptyLibraryTitle') }) : page.getByRole('button', { name: 'Commerce / Production', exact: true });
  await expect.element(ready).toBeVisible();
  if (view === 'table') await page.getByRole('radio', { name: t('tableView'), exact: true }).click();
  return { t, host, request, setWritable, refresh: () => notify(), genericAsk: () => genericAsk,
    fail: (value: boolean) => { fail = value; }, defer: (value: Promise<void> | undefined) => { wait = value; },
    records: () => records, pageFallbacks: () => pageFallbacks,
    deferPreviews: (value: Promise<void> | undefined) => { previewWait = value; },
  };
}
const entry = (title: string) => page.getByRole('button', { name: title, exact: true });
const context = async (title: string) => entry(title).click({ button: 'right' });

it('opens an empty library without starting a thumbnail layout worker', async () => {
  const workers = vi.spyOn(window, 'Worker');
  await mount({ empty: true });
  expect(workers.mock.calls.map(([url]) => String(url))).not.toEqual(expect.arrayContaining([expect.stringContaining('layout-worker')]));
});

it('keeps the page visible when cards need cold previews', async () => {
  const first = await mount({ view: 'table' });
  await expect.poll(() => Object.keys(localStorage).some(key => key.includes('tessiven.library.view') && localStorage.getItem(key)?.includes('table'))).toBe(true);
  dispose?.(); first.host.remove();
  const current = await mount();
  expect(current.request.mock.calls.some(([, path]) => path.includes('/versions/'))).toBe(false);
  const toolbar = current.host.querySelector('.tessiven-toolbar');
  let release!: () => void;
  current.deferPreviews(new Promise<void>(resolve => { release = resolve; }));
  try {
    await page.getByRole('radio', { name: current.t('cardView'), exact: true }).click();
    await expect.poll(() => current.request.mock.calls.filter(([, path]) => path.includes('/versions/')).length).toBe(3);
    expect(current.host.querySelector('[data-page-replaced]')).toBeNull();
    expect(current.host.querySelector('.tessiven-toolbar')).toBe(toolbar);
    await expect.element(entry('Commerce / Production')).toBeVisible();
    await page.getByRole('radio', { name: current.t('tableView'), exact: true }).click();
    await expect.element(page.getByRole('table')).toBeVisible();
  } finally { release(); }
  await page.getByRole('radio', { name: current.t('cardView'), exact: true }).click();
  await expect.poll(() => current.host.querySelectorAll('.tessiven-thumbnail').length).toBe(3);
  expect(current.pageFallbacks()).toBe(0);
});

it('reuses painted cards and table rows through repeated view switches', async () => {
  const current = await mount();
  await expect.poll(() => current.host.querySelectorAll('.tessiven-thumbnail').length).toBe(3);
  const card = entry('Commerce / Production').element();
  const thumbnails = [...current.host.querySelectorAll('.tessiven-thumbnail')];
  const requests = current.request.mock.calls.length;
  const fallbacks = current.pageFallbacks();
  await page.getByRole('radio', { name: current.t('tableView'), exact: true }).click();
  const row = entry('Commerce / Production').element();
  for (let i = 0; i < 3; i++) {
    await page.getByRole('radio', { name: current.t('cardView'), exact: true }).click();
    expect(entry('Commerce / Production').element()).toBe(card);
    expect([...current.host.querySelectorAll('.tessiven-thumbnail')]).toEqual(thumbnails);
    await page.getByRole('radio', { name: current.t('tableView'), exact: true }).click();
    expect(entry('Commerce / Production').element()).toBe(row);
  }
  expect(current.request.mock.calls).toHaveLength(requests);
  expect(current.pageFallbacks()).toBe(fallbacks);
});

it('refreshes a retained preview when its saved version changes', async () => {
  const current = await mount();
  await expect.poll(() => current.host.querySelectorAll('.tessiven-thumbnail').length).toBe(3);
  const card = entry('Commerce / Production').element();
  await page.getByRole('radio', { name: current.t('tableView'), exact: true }).click();
  current.records()[0].latest_version = 4;
  current.refresh();
  await expect.poll(() => current.request.mock.calls.some(([, path]) => path === '/canvases/commerce/versions/4')).toBe(true);
  await page.getByRole('radio', { name: current.t('cardView'), exact: true }).click();
  expect(entry('Commerce / Production').element()).toBe(card);
  await expect.element(page.getByText(current.t('version', { version: 4 }), { exact: true })).toBeVisible();
  expect(current.request.mock.calls.filter(([, path]) => path === '/canvases/commerce/versions/3')).toHaveLength(1);
  expect(current.request.mock.calls.filter(([, path]) => path === '/canvases/commerce/versions/4')).toHaveLength(1);
  expect(current.pageFallbacks()).toBe(0);
});

it.each(['cards', 'table'])('pins and unpins through the %s context menu without opening a canvas', async view => {
  const { t, host, request, refresh, genericAsk } = await mount({ view });
  await context('Platform / Architecture');
  await expect.element(page.getByRole('menuitem', { name: t('archive'), exact: true })).toBeVisible();
  await expect.element(page.getByRole('menuitem', { name: t('deleteCanvas'), exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: t('pin'), exact: true }).click();
  await expect.poll(() => host.querySelector('[data-tessiven-canvas]')?.getAttribute('data-tessiven-canvas')).toBe('platform');
  refresh();
  await expect.element(entry('Platform / Architecture')).toBeVisible();
  await context('Platform / Architecture');
  await page.getByRole('menuitem', { name: t('unpin'), exact: true }).click();
  await expect.poll(() => host.querySelector('[data-tessiven-canvas]')?.getAttribute('data-tessiven-canvas')).toBe('commerce');
  expect(request.mock.calls.filter(([method]) => method === 'POST').map(([, path, body]) => [path, body])).toEqual([
    ['/canvases/platform/organization', { expected_revision: 1, pinned: true }], ['/canvases/platform/organization', { expected_revision: 2, pinned: false }],
  ]);
  expect(request.mock.calls.some(([, path]) => path === '/canvases/platform')).toBe(false);
  expect(genericAsk()).toBe(0);
});

it.each(['cards', 'table'])('separates pinned canvases and directly unpins them in %s', async view => {
  const { t, host, request, pageFallbacks } = await mount({ view });
  const ordinary = entry('Commerce / Production').element();
  await context('Platform / Architecture');
  await page.getByRole('menuitem', { name: t('pin'), exact: true }).click();
  const surface = () => host.querySelector(`[data-floe-keep-alive-view="${view}"]`)!;
  const ids = (scope: string) => [...surface().querySelectorAll(`[data-tessiven-library-scope="${scope}"] [data-tessiven-canvas]`)].map(item => item.getAttribute('data-tessiven-canvas'));
  await expect.poll(() => ids('pinned')).toEqual(['platform']);
  expect(ids('regular')).toEqual(['commerce', 'data']);
  expect(entry('Commerce / Production').element()).toBe(ordinary);
  await expect.element(page.getByRole('heading', { name: t('pinned'), exact: true })).toBeVisible();
  const unpin = page.getByRole('button', { name: t('unpin'), exact: true });
  expect(unpin.element().parentElement?.closest('button')).toBeNull();
  (unpin.element() as HTMLButtonElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => ids('regular')).toEqual(['commerce', 'platform', 'data']);
  await expect.poll(() => document.activeElement).toBe(entry('Platform / Architecture').element());
  expect(surface().querySelector('[data-tessiven-library-scope="pinned"]')).toBeNull();
  expect(request.mock.calls.filter(([method]) => method === 'POST').map(([, path, body]) => [path, body])).toEqual([
    ['/canvases/platform/organization', { expected_revision: 1, pinned: true }], ['/canvases/platform/organization', { expected_revision: 2, pinned: false }],
  ]);
  expect(request.mock.calls.some(([, path]) => path === '/canvases/platform')).toBe(false);
  expect(pageFallbacks()).toBe(0);
});

it.each(['cards', 'table'])('guards direct unpin and keeps the pinned scope on a failed %s mutation', async view => {
  const { t, request, setWritable, defer, fail } = await mount({ view });
  await context('Platform / Architecture');
  await page.getByRole('menuitem', { name: t('pin'), exact: true }).click();
  const unpin = page.getByRole('button', { name: t('unpin'), exact: true });
  await expect.element(unpin).toBeVisible();
  setWritable(false);
  await expect.element(unpin).toBeDisabled();
  setWritable(true);
  let release!: () => void;
  defer(new Promise<void>(resolve => { release = resolve; }));
  fail(true);
  await unpin.click();
  await expect.element(unpin).toBeDisabled();
  release();
  await expect.element(page.getByText(t('organizationConflict'), { exact: true })).toBeVisible();
  await expect.element(unpin).toBeEnabled();
  await expect.element(page.getByRole('heading', { name: t('pinned'), exact: true })).toBeVisible();
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(2);
});

it.each(['cards', 'table'])('applies tag filters to both %s scopes and omits empty groups', async view => {
  const { t, host, records, refresh } = await mount({ view });
  for (const canvas of records()) canvas.organization = { revision: 1, pinned: true, tags: canvas.organization?.tags ?? [] };
  refresh();
  const surface = () => host.querySelector(`[data-floe-keep-alive-view="${view}"]`)!;
  await expect.poll(() => surface().querySelectorAll('[data-tessiven-library-scope="pinned"] [data-tessiven-canvas]').length).toBe(3);
  expect(surface().querySelector('[data-tessiven-library-scope="regular"]')).toBeNull();
  await page.getByRole('combobox', { name: t('filterTags'), exact: true }).click();
  await page.getByRole('option', { name: 'Architecture', exact: true }).click();
  await expect.element(entry('Commerce / Production')).not.toBeInTheDocument();
  await page.getByRole('button', { name: t('unpin'), exact: true }).click();
  await expect.poll(() => surface().querySelector('[data-tessiven-library-scope="regular"] [data-tessiven-canvas]')?.getAttribute('data-tessiven-canvas')).toBe('platform');
  expect(surface().querySelector('[data-tessiven-library-scope="pinned"]')).toBeNull();
  await page.getByRole('radio', { name: view === 'cards' ? t('tableView') : t('cardView'), exact: true }).click();
  await expect.element(entry('Platform / Architecture')).toBeVisible();
  await expect.element(entry('Commerce / Production')).not.toBeInTheDocument();
});

it.each(['cards', 'table'])('edits tags and filters the %s library without version writes', async view => {
  const { t, request, records } = await mount({ view });
  await context('Data / Analytics');
  await page.getByRole('menuitem', { name: t('editTags'), exact: true }).click();
  await page.getByRole('button', { name: 'Architecture', exact: true }).click();
  await page.getByRole('textbox', { name: t('addTag'), exact: true }).fill(' Analytics ');
  await page.getByRole('button', { name: t('saveTags'), exact: true }).click();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  expect(records().find(item => item.id === 'data')?.organization?.tags).toEqual(['Architecture', 'Analytics']);
  await page.getByRole('combobox', { name: t('filterTags'), exact: true }).click();
  await page.getByRole('option', { name: 'Analytics', exact: true }).click();
  await expect.element(entry('Data / Analytics')).toBeVisible();
  await expect.element(entry('Commerce / Production')).not.toBeInTheDocument();
  await page.getByRole('radio', { name: view === 'cards' ? t('tableView') : t('cardView'), exact: true }).click();
  await expect.element(entry('Commerce / Production')).not.toBeInTheDocument();
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(1);
  expect(records().find(item => item.id === 'data')?.latest_version).toBe(2);
});

it('retains tag edits on failure and blocks dismissal during save', async () => {
  const { t, request, fail, defer } = await mount();
  await context('Data / Analytics'); await page.getByRole('menuitem', { name: t('editTags'), exact: true }).click();
  await page.getByRole('textbox', { name: t('addTag'), exact: true }).fill('Draft');
  fail(true);
  await page.getByRole('button', { name: t('saveTags'), exact: true }).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent(t('organizationConflict'));
  await expect.element(page.getByRole('button', { name: t('removeTag', { tag: 'Draft' }) })).toBeVisible();
  await page.getByRole('button', { name: t('cancel'), exact: true }).click();
  fail(false);
  await context('Data / Analytics'); await page.getByRole('menuitem', { name: t('editTags'), exact: true }).click();
  await expect.element(page.getByRole('button', { name: t('removeTag', { tag: 'Draft' }) })).not.toBeInTheDocument();
  let release!: () => void; defer(new Promise<void>(resolve => { release = resolve; }));
  await page.getByRole('textbox', { name: t('addTag'), exact: true }).fill('Saved');
  await page.getByRole('button', { name: t('saveTags'), exact: true }).click();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('dialog')).toBeVisible();
  await expect.element(page.getByRole('button', { name: t('cancel'), exact: true })).toBeDisabled();
  release();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(2);
});

it('supports keyboard context menus and revokes mutation actions when permissions change', async () => {
  const { t, request, setWritable } = await mount({ view: 'table' });
  (entry('Data / Analytics').element() as HTMLElement).focus();
  await userEvent.keyboard('{Shift>}{F10}{/Shift}');
  await expect.element(page.getByRole('menuitem', { name: t('pin'), exact: true })).toBeVisible();
  setWritable(false);
  for (const name of [t('pin'), t('editTags'), t('archive'), t('deleteCanvas')]) await expect.element(page.getByRole('menuitem', { name, exact: true })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(entry('Data / Analytics').element());
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(0);
});

it('archives, restores and confirms deletion from a table row', async () => {
  const { t, request } = await mount({ view: 'table' });
  await context('Data / Analytics'); await page.getByRole('menuitem', { name: t('archive'), exact: true }).click();
  await expect.element(entry('Data / Analytics')).not.toBeInTheDocument();
  await page.getByRole('button', { name: t('libraryMenu') }).click(); await page.getByRole('menuitem', { name: t('showArchived') }).click();
  await context('Data / Analytics'); await page.getByRole('menuitem', { name: t('unarchive'), exact: true }).click();
  await page.getByRole('button', { name: t('libraryMenu') }).click(); await page.getByRole('menuitem', { name: t('library'), exact: true }).click();
  await context('Data / Analytics'); await page.getByRole('menuitem', { name: t('deleteCanvas'), exact: true }).click();
  await page.getByRole('button', { name: t('cancel'), exact: true }).click();
  expect(request.mock.calls.some(([, path]) => path.endsWith('/delete'))).toBe(false);
  await context('Data / Analytics'); await page.getByRole('menuitem', { name: t('deleteCanvas'), exact: true }).click();
  await page.getByRole('button', { name: t('deleteCanvas'), exact: true }).click();
  await expect.element(entry('Data / Analytics')).not.toBeInTheDocument();
});

it('retains row owners during invalidation and restores the chosen view after remount', async () => {
  const first = await mount({ view: 'table' });
  const original = entry('Platform / Architecture').element();
  await context('Platform / Architecture');
  first.refresh();
  await expect.poll(() => first.request.mock.calls.filter(([, path]) => path.startsWith('/canvases?')).length).toBeGreaterThan(1);
  expect(entry('Platform / Architecture').element()).toBe(original);
  await expect.element(page.getByRole('menuitem', { name: first.t('pin'), exact: true })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => Object.keys(localStorage).some(key => key.includes('tessiven.library.view') && localStorage.getItem(key)?.includes('table'))).toBe(true);
  dispose?.(); first.host.remove();
  const second = await mount();
  await expect.element(page.getByRole('table', { name: second.t('libraryTitle') })).toBeVisible();
  expect(second.request.mock.calls.some(([, path]) => path.includes('/versions/'))).toBe(false);
});

it('validates tag length and removes an existing tag before saving', async () => {
  const { t, records } = await mount();
  await context('Commerce / Production'); await page.getByRole('menuitem', { name: t('editTags'), exact: true }).click();
  await page.getByRole('textbox', { name: t('addTag'), exact: true }).fill('x'.repeat(49));
  await page.getByRole('button', { name: t('saveTags'), exact: true }).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent(t('tagLimits'));
  await page.getByRole('textbox', { name: t('addTag'), exact: true }).fill('');
  await page.getByRole('button', { name: t('removeTag', { tag: 'Production' }) }).click();
  await page.getByRole('button', { name: t('saveTags'), exact: true }).click();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  expect(records()[0].organization?.tags).toEqual(['Services']);
});

it('keeps a long tag removable in the narrow editor', async () => {
  const { t } = await mount({ width: 390 });
  await context('Data / Analytics');
  await page.getByRole('menuitem', { name: t('editTags'), exact: true }).click();
  const tag = 'W'.repeat(48);
  await page.getByRole('textbox', { name: t('addTag'), exact: true }).fill(tag);
  await page.getByRole('button', { name: t('addTag'), exact: true }).click();
  const remove = page.getByRole('button', { name: t('removeTag', { tag }), exact: true });
  await expect.element(remove).toBeVisible();
  const bounds = remove.element().getBoundingClientRect();
  const dialog = page.getByRole('dialog').element().getBoundingClientRect();
  expect(bounds.right).toBeLessThan(dialog.right);
  await remove.click();
  await expect.element(remove).not.toBeInTheDocument();
});

it.each([{ locale: 'en-US', dark: false, width: 1200 }, { locale: 'zh-CN', dark: true, width: 1200 }, { locale: 'zh-TW', dark: false, width: 390 }])('keeps both library views usable in $locale at $width', async options => {
  const { t, host } = await mount(options);
  await context('Platform / Architecture');
  await page.getByRole('menuitem', { name: t('pin'), exact: true }).click();
  for (const view of ['cardView', 'tableView']) {
    await page.getByRole('radio', { name: t(view), exact: true }).click();
    await expect.element(entry('Commerce / Production')).toBeVisible();
    await document.fonts.ready;
    await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
    expect(host.scrollWidth).toBeLessThanOrEqual(options.width);
    await page.screenshot({ element: host, path: `__screenshots__/tessiven-library-${view}-${options.locale}-${options.width}.png` });
    expect((await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => ({ target: node.target, summary: node.failureSummary })) }))).toEqual([]);
  }
  await context('Platform / Architecture');
  await expect.element(page.getByRole('menuitem', { name: t('editTags'), exact: true })).toBeVisible();
  await expect.poll(() => page.getByRole('menu').element().getAttribute('data-floating-presence')).toBe('open');
  await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
  await page.screenshot({ element: host, path: `__screenshots__/tessiven-library-menu-${options.locale}-${options.width}.png` });
  await page.getByRole('menuitem', { name: t('editTags'), exact: true }).click();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  await expect.poll(() => page.getByRole('dialog').element().getAttribute('data-floating-presence')).toBe('open');
  await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
  await page.screenshot({ element: host, path: `__screenshots__/tessiven-library-tags-${options.locale}-${options.width}.png` });
  expect((await axe.run(document.body, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } })).violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => ({ target: node.target, summary: node.failureSummary })) }))).toEqual([]);
});
