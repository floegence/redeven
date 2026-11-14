import '../index.css';
import '../ui/flower-feature.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { render } from 'solid-js/web';
import { page, userEvent } from 'vitest/browser';
import { afterEach, expect, it, vi } from 'vitest';
import { TessivenPage } from '../../../../tessiven_ui/src/TessivenPage';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import type { Canvas, TessivenTransport } from '../../../../tessiven_ui/src/types';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.(); document.body.replaceChildren(); vi.restoreAllMocks();
  document.documentElement.removeAttribute('style');
  document.documentElement.classList.remove('dark', 'light');
  delete document.documentElement.dataset.floeShellTheme;
});
async function mount({ locale = 'en-US', width = 1100, canWrite = true, detail = false, dark = false } = {}) {
  await page.viewport(width, 800);
  const host = document.createElement('div'); host.style.cssText = 'width:100%;height:760px'; document.body.append(host);
  let record: Canvas | undefined = { id: 'canvas', title: 'Commerce', description: '', latest_version: 2, archived: false, created_at: 1, updated_at: 2 };
  let failure = '';
  let notify = () => {};
  const request = vi.fn(async (method: string, path: string, body?: { archived?: boolean }) => {
    if (path.startsWith('/canvases?')) return { canvases: record && new URLSearchParams(path.split('?')[1]).get('archived') === String(record.archived) ? [{ ...record }] : [] };
    if (method === 'POST' && path.endsWith('/delete')) {
      if (failure) throw Object.assign(new Error('Backend error'), { code: failure });
      record = undefined; return { deleted: true };
    }
    if (!record) throw Object.assign(new Error('Missing canvas'), { code: 'TESSIVEN_NOT_FOUND' });
    if (method === 'POST' && path.endsWith('/archive')) { record.archived = !!body?.archived; return { archived: record.archived }; }
    if (path.endsWith('/flower-threads')) return { threads: [] };
    if (path === '/canvases/canvas') return { ...record };
    if (path.includes('/versions/')) return { canvas_id: record.id, number: record.latest_version, document_yaml: 'fixture', document: { apiVersion: 'redeven.io/tessiven/v1.1.0', kind: 'ServiceCanvas', metadata: { title: record.title } }, digest: 'fixture', created_at: 1, source: 'created', summary: 'Created' };
    throw new Error(`Unexpected ${method} ${path}`);
  });
  const t = tessivenText(locale);
  dispose = render(() => <FloeProvider config={{ storage: { enabled: false }, theme: { defaultTheme: dark ? 'dark' : 'light', shellPresets: builtInShellThemePresets, defaultShellPreset: { light: 'porcelain-light', dark: 'classic-dark' } } }}>
    <TessivenPage t={t} locale={locale} canWrite={canWrite} transport={{ request, subscribe: changed => { notify = changed; return () => {}; } } as TessivenTransport}
      renderFlower={() => <div />} onOpenService={() => {}} openRequest={detail ? { canvasID: 'canvas', nonce: 1 } : undefined} />
  </FloeProvider>, host);
  return { t, request, fail: (code: string) => { failure = code; }, removeExternally: () => { record = undefined; notify(); } };
}

it('archives from a card, restores from the archive and does not open the canvas', async () => {
  const { t, request } = await mount();
  await page.getByRole('button', { name: t('canvasActionsFor', { title: 'Commerce' }) }).click();
  await page.getByRole('menuitem', { name: t('archive'), exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Commerce', exact: true })).not.toBeInTheDocument();
  expect(request.mock.calls.some(([method, path]) => method === 'GET' && path === '/canvases/canvas')).toBe(false);
  await page.getByRole('button', { name: t('libraryMenu') }).click();
  await page.getByRole('menuitem', { name: t('showArchived') }).click();
  await page.getByRole('button', { name: t('canvasActionsFor', { title: 'Commerce' }) }).click();
  await page.getByRole('menuitem', { name: t('unarchive'), exact: true }).click();
  expect(request.mock.calls.filter(([method]) => method === 'POST').map(([, path, body]) => [path, body])).toEqual([
    ['/canvases/canvas/archive', { expected_version: 2, archived: true }], ['/canvases/canvas/archive', { expected_version: 2, archived: false }],
  ]);
});

it.each([{ locale: 'en-US', width: 1100, dark: false }, { locale: 'zh-CN', width: 390, dark: false }, { locale: 'zh-TW', width: 1100, dark: true }])('confirms deletion with visible scope at $locale/$width', async options => {
  const { t, request } = await mount(options);
  const actions = page.getByRole('button', { name: t('canvasActionsFor', { title: 'Commerce' }) });
  await actions.click();
  await page.getByRole('menuitem', { name: t('deleteCanvas'), exact: true }).click();
  const dialog = page.getByRole('dialog', { name: t('deleteTitle', { title: 'Commerce' }) });
  await expect.element(dialog).toBeVisible();
  await expect.element(page.getByText(t('deleteDescription'), { exact: true })).toBeVisible();
  await expect.element(page.getByText(t('deleteResourceNotice'), { exact: true })).toBeVisible();
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(0);
  await page.screenshot({ element: document.querySelector('.tessiven-delete-dialog')!, path: `__screenshots__/tessiven-delete-${options.locale}-${options.width}.png` });
  const bounds = document.querySelector('.tessiven-delete-dialog')!.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0); expect(bounds.right).toBeLessThanOrEqual(options.width);
  await page.getByRole('button', { name: t('cancel'), exact: true }).click();
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(0);
  await actions.click();
  await page.getByRole('menuitem', { name: t('deleteCanvas'), exact: true }).click();
  await page.getByRole('button', { name: t('deleteCanvas'), exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', { name: 'Commerce', exact: true })).not.toBeInTheDocument();
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toEqual([['POST', '/canvases/canvas/delete', { expected_version: 2 }]]);
});

it('keeps a failed deletion open and retries the same canvas before returning to the library', async () => {
  const { t, request, fail } = await mount({ detail: true });
  await page.getByRole('button', { name: t('canvasMenu'), exact: true }).first().click();
  await expect.element(page.getByRole('menuitem', { name: t('archive'), exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: t('deleteCanvas'), exact: true }).click();
  fail('TESSIVEN_CONVERSATION_BUSY');
  await page.getByRole('button', { name: t('deleteCanvas'), exact: true }).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent(t('deleteBusy'));
  await expect.element(page.getByRole('heading', { name: 'Commerce', exact: true })).toBeVisible();
  fail('TESSIVEN_VERSION_CONFLICT');
  await page.getByRole('button', { name: t('deleteCanvas'), exact: true }).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent(t('deleteConflict'));
  fail('');
  await page.getByRole('button', { name: t('deleteCanvas'), exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Tessiven', exact: true })).toBeVisible();
  expect(request.mock.calls.filter(([, path]) => path.endsWith('/delete'))).toHaveLength(3);
});

it('supports keyboard menus and disables mutations for read-only users', async () => {
  const { t, request } = await mount({ canWrite: false });
  const actions = page.getByRole('button', { name: t('canvasActionsFor', { title: 'Commerce' }) });
  await expect.element(actions).toBeVisible();
  (document.querySelector('.tessiven-card-actions [role=button]') as HTMLButtonElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('menuitem', { name: t('archive'), exact: true })).toBeDisabled();
  await expect.element(page.getByRole('menuitem', { name: t('deleteCanvas'), exact: true })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(0);
});

it('leaves an externally deleted canvas after its event invalidates the view', async () => {
  const { removeExternally } = await mount({ detail: true });
  await expect.element(page.getByRole('heading', { name: 'Commerce', exact: true })).toBeVisible();
  removeExternally();
  await expect.element(page.getByRole('heading', { name: 'Tessiven', exact: true })).toBeVisible();
  await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
});
