import '../index.css';
import '../ui/flower-feature.css';
import '../../../../tessiven_ui/src/tessiven.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TessivenFlowerPanel, type CanvasFlowerRequest } from '../../../../tessiven_ui/src/TessivenFlowerPanel';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import type { FlowerSurfaceAdapter } from '../../../../flower_ui/src';
import { CanvasFlowerTestSurface, canvasFlowerAdapter } from './tessiven-flower.test-support';

let dispose: (() => void) | undefined;
let host: HTMLDivElement;
const target = '/projects/shop app';
beforeEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('redeven-flower-transport');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  await page.viewport(1000, 800);
});
afterEach(() => { dispose?.(); host?.remove(); });

function mount(savedThread = '', overrides: Partial<FlowerSurfaceAdapter> = {}) {
  host = document.createElement('div');
  host.className = 'tessiven';
  host.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  document.body.append(host);
  const [request, setRequest] = createSignal<CanvasFlowerRequest>({
    selection: { canvas_id: 'commerce', version_id: 1, object_refs: [] },
    labels: {}, nonce: 0, flower_thread_id: savedThread || undefined,
  });
  const base = canvasFlowerAdapter();
  const launchTurn = vi.fn(base.launchTurn);
  const listWorkingDirectoryEntries = vi.fn(async () => []);
  const adapter: FlowerSurfaceAdapter = {
    ...base, launchTurn, listWorkingDirectoryEntries,
    getWorkingDirectoryPathContext: async () => ({
      agentHomePathAbs: '/isolated', homePathAbs: '/isolated', defaultRootId: 'home',
      roots: [{ id: 'home', label: 'Home', pathAbs: '/isolated', kind: 'home', permissions: { read: true, write: true } },
        { id: 'root', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: true } }],
    }),
    ...overrides,
  };
  dispose = render(() => <FloeProvider config={{ storage: { enabled: false } }}>
    <TessivenFlowerPanel request={request()} visible initialComposer={!savedThread} t={tessivenText('en-US')}
      onRemoveReference={() => {}}
      renderSurface={surface => <CanvasFlowerTestSurface {...surface} adapter={adapter} />} />
  </FloeProvider>, host);
  return { launchTurn, listWorkingDirectoryEntries, setRequest };
}

const editor = () => page.getByRole('textbox').first();
const openPicker = async () => {
  await page.getByRole('button', { name: 'Reference directory', exact: true }).click();
  await expect.element(page.getByRole('dialog', { name: 'Reference directory', exact: true })).toBeVisible();
};
const choosePath = async (path = target) => {
  await page.getByRole('textbox', { name: 'Directory path', exact: true }).fill(path);
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Add reference', exact: true })).toBeEnabled();
};

it.each(['', 'existing-canvas-thread'])('references a directory in %s without changing the draft or working directory', async savedThread => {
  const runtime = mount(savedThread);
  if (savedThread) {
    await expect.poll(() => host.querySelector('[data-flower-selected-thread-id]')?.getAttribute('data-flower-selected-thread-id')).toBe(savedThread);
    await expect.poll(() => host.querySelector('[data-flower-selected-thread-loading]')?.getAttribute('data-flower-selected-thread-loading')).toBe('false');
  }
  await editor().fill('Map the services in this directory.');
  await openPicker();
  await choosePath();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.element(editor()).toHaveValue('Map the services in this directory.');
  expect(document.querySelector('[data-reference-kind="directory"]')).toBeNull();
  await openPicker();
  await choosePath();
  await page.getByRole('button', { name: 'Add reference', exact: true }).click();
  await expect.element(editor()).toHaveFocus();
  await expect.element(editor()).toHaveValue('Map the services in this directory.');
  await expect.poll(() => document.querySelector('[data-reference-kind="directory"]')?.getAttribute('title')).toBe(target);
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  await openPicker();
  await choosePath();
  await page.getByRole('button', { name: 'Add reference', exact: true }).click();
  expect(document.querySelectorAll('[data-reference-kind="directory"]')).toHaveLength(1);
  document.querySelector<HTMLButtonElement>('[data-reference-kind="directory"] button')!.click();
  await expect.poll(() => document.querySelector('[data-reference-kind="directory"]')).toBeNull();
  await openPicker();
  await choosePath();
  await page.getByRole('button', { name: 'Add reference', exact: true }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => runtime.launchTurn.mock.calls.length).toBe(1);
  const submitted = runtime.launchTurn.mock.calls[0]![0];
  expect(submitted.prompt).toBe('Map the services in this directory.');
  expect(submitted.context_action).toMatchObject({ context: expect.arrayContaining([{ kind: 'file_path', path: target, is_directory: true }]) });
  expect(submitted.working_dir).not.toBe(target);
  if (!savedThread) {
    expect(submitted.working_dir).toBe('/isolated');
    expect(submitted.tessiven_canvas_id).toBe('commerce');
    expect(submitted.context_action).toMatchObject({ context: expect.arrayContaining([{ kind: 'tessiven_selection', canvas_id: 'commerce', version_id: 1, object_refs: [] }]) });
  }
});

it('closes an old directory picker on canvas switch and retains each draft', async () => {
  const runtime = mount();
  await editor().fill('Commerce draft');
  await openPicker();
  await choosePath();
  runtime.setRequest({ selection: { canvas_id: 'analytics', version_id: 1, object_refs: [] }, labels: {}, nonce: 0 });
  await expect.element(page.getByRole('dialog', { name: 'Reference directory', exact: true })).not.toBeInTheDocument();
  await expect.element(editor()).toHaveValue('');
  expect(document.querySelector('[data-reference-kind="directory"]')).toBeNull();
  runtime.setRequest({ selection: { canvas_id: 'commerce', version_id: 1, object_refs: [] }, labels: {}, nonce: 0 });
  await expect.element(editor()).toHaveValue('Commerce draft');
  expect(runtime.launchTurn).not.toHaveBeenCalled();
});

it('keeps the reference entry unavailable when the host cannot browse directories', async () => {
  mount('', { listWorkingDirectoryEntries: undefined });
  await expect.element(page.getByRole('button', { name: 'Reference directory', exact: true })).toBeDisabled();
});

it('leaves the draft unchanged when directory access fails', async () => {
  const runtime = mount('', { listWorkingDirectoryEntries: async ({ path }) => {
    if (path === target) throw { code: 403, message: 'permission denied' };
    return [];
  } });
  await editor().fill('Keep this draft');
  await openPicker();
  await page.getByRole('textbox', { name: 'Directory path', exact: true }).fill(target);
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Add reference', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.element(editor()).toHaveValue('Keep this draft');
  expect(document.querySelector('[data-reference-kind="directory"]')).toBeNull();
  expect(runtime.launchTurn).not.toHaveBeenCalled();
});
