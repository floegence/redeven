import { GlobalFlowerContextMenu } from "../../../../flower_ui/src/GlobalFlowerContextMenu";
import '../index.css';
import '../ui/flower-feature.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TessivenPage } from '../../../../tessiven_ui/src/TessivenPage';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import type { SaveResult, TessivenTransport } from '../../../../tessiven_ui/src/types';
import type { FlowerSurfaceAdapter } from '../../../../flower_ui/src';
import { flowerTurnAdmissionError } from '../../../../flower_ui/src/flowerTurnAdmission';
import { CanvasFlowerTestSurface, canvasFlowerAdapter } from './tessiven-flower.test-support';

const genericAsk = vi.fn();
let dispose: (() => void) | undefined;
let host: HTMLDivElement;
beforeEach(async () => {
  genericAsk.mockClear();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('redeven-flower-transport');
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
  });
  await page.viewport(1200, 850);
});
afterEach(() => { dispose?.(); host?.remove(); });

function mount(options: {
  create?: (attempt: number, result: SaveResult) => Promise<SaveResult>;
  launch?: FlowerSurfaceAdapter['launchTurn'];
  manageGoal?: FlowerSurfaceAdapter['manageGoal'];
} = {}) {
  host = document.createElement('div');
  host.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  document.body.append(host);
  const canvases = new Map<string, SaveResult>();
  const creationIDs = new Map<string, string>();
  let attempts = 0;
  let readPage = (): Readonly<Record<string, unknown>> => ({});
  const request = vi.fn(async (method: string, path: string, body?: unknown) => {
    if (path.startsWith('/canvases?')) return { canvases: [...canvases.values()].map(value => value.canvas) };
    if (path === '/canvases' && method === 'POST') {
      const intent = body as { request_id: string; title: string };
      const id = creationIDs.get(intent.request_id) ?? `canvas-${creationIDs.size + 1}`;
      creationIDs.set(intent.request_id, id);
      const result = canvases.get(id) ?? {
        canvas: { id, title: intent.title, description: '', archived: false, latest_version: 1, created_at: 1, updated_at: 1 },
        version: { canvas_id: id, number: 1, source: 'created', summary: '', document_yaml: '', digest: 'fixture', created_at: 1,
          document: { apiVersion: 'redeven.io/tessiven/v1.0.0', kind: 'ServiceCanvas', metadata: { title: intent.title } } },
      } satisfies SaveResult;
      canvases.set(id, result);
      attempts++;
      return options.create ? options.create(attempts, result) : result;
    }
    const match = /^\/canvases\/([^/]+)(?:\/(.*))?$/.exec(path);
    const saved = match && canvases.get(match[1]);
    if (saved) {
      if (!match[2]) return saved.canvas;
      if (match[2] === 'flower-threads') return { threads: saved.canvas.flower_thread_id ? [{ thread_id: saved.canvas.flower_thread_id, title: saved.canvas.title }] : [] };
      if (match[2].startsWith('versions/')) return saved.version;
    }
    throw new Error(`Unexpected Tessiven request: ${method} ${path}`);
  });
  const base = canvasFlowerAdapter();
  const launchTurn = vi.fn(async (input: Parameters<FlowerSurfaceAdapter['launchTurn']>[0]) => {
    const receipt = await (options.launch ?? base.launchTurn)(input);
    const saved = input.tessiven_canvas_id && canvases.get(input.tessiven_canvas_id);
    if (saved) saved.canvas = { ...saved.canvas, flower_thread_id: receipt.thread_id };
    return receipt;
  });
  const adapter: FlowerSurfaceAdapter = { ...base, launchTurn,
    ...(options.manageGoal ? { manageGoal: options.manageGoal } : {}),
    getWorkingDirectoryPathContext: async () => ({ agentHomePathAbs: '/isolated', homePathAbs: '/isolated', defaultRootId: 'home',
      roots: [{ id: 'home', label: 'Home', pathAbs: '/isolated', kind: 'home', permissions: { read: true, write: true } },
        { id: 'root', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: true } }] }),
    listWorkingDirectoryEntries: async () => [],
  };
  const [canWrite, setCanWrite] = createSignal(true);
  const [openRequest, setOpenRequest] = createSignal<{ canvasID: string; nonce: number }>();
  dispose = render(() => <FloeProvider config={{ storage: { enabled: false } }}>
    <GlobalFlowerContextMenu label="Ask Flower" editingLabels={{ undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", selectAll: "Select all", openLink: "Open link", copyLink: "Copy link" }} onError={error => { throw error; }} prepare={() => genericAsk}>
    <TessivenPage canWrite={canWrite()} t={tessivenText('en-US')} transport={{ request, subscribe: () => () => {} } as TessivenTransport}
      openRequest={openRequest()} registerPageContext={read => { readPage = read; }}
      renderFlower={surface => <CanvasFlowerTestSurface {...surface} adapter={adapter} />} onOpenService={() => {}} /></GlobalFlowerContextMenu>
  </FloeProvider>, host);
  return { request, launchTurn, canvases, creationIDs, setCanWrite, readPage: () => readPage(),
    open: (canvasID: string) => setOpenRequest({ canvasID, nonce: Date.now() }),
    creates: () => request.mock.calls.filter(([method, path]) => method === 'POST' && path === '/canvases'),
  };
}
const newCanvas = () => page.getByRole('button', { name: 'New canvas', exact: true }).click();
const back = () => page.getByRole('button', { name: 'Canvases', exact: true }).click();
const editor = () => page.getByRole('textbox');
const send = () => page.getByRole('button', { name: 'Send', exact: true }).click();
async function referenceDirectory() {
  await page.getByRole('button', { name: 'Reference directory', exact: true }).click();
  await page.getByRole('textbox', { name: 'Directory path', exact: true }).fill('/projects/shop app');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await page.getByRole('button', { name: 'Add reference', exact: true }).click();
}

it('opens the canvas-local draft from library Ask Flower and binds only its first send', async () => {
  const runtime = mount();
  await page.getByRole('heading', { name: 'Tessiven', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ask Flower' }).click();
  await expect.element(editor()).toHaveFocus();
  expect(runtime.creates()).toHaveLength(0);
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  await editor().fill('Map my service');
  await send();
  await expect.poll(() => runtime.launchTurn.mock.calls[0]?.[0].tessiven_canvas_id).toBe('canvas-1');
  expect(genericAsk).not.toHaveBeenCalled();
});

it('keeps repeated visits, empty sends, examples and directory selection local while retaining the draft', async () => {
  const runtime = mount();
  for (let visit = 0; visit < 3; visit++) {
    await newCanvas();
    await expect.element(editor()).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
    expect(runtime.readPage().canvas_id).toBeUndefined();
    await expect.element(page.getByRole('button', { name: 'Canvas actions', exact: true })).not.toBeInTheDocument();
    await back();
    expect(host.querySelectorAll('.tessiven-library-card')).toHaveLength(0);
  }
  await newCanvas();
  await page.getByRole('button', { name: tessivenText('en-US')('commerceSuggestion'), exact: true }).click();
  await expect.element(editor()).toHaveValue(tessivenText('en-US')('commercePrompt'));
  await editor().fill('Map this project in the current Tessiven canvas.');
  await referenceDirectory();
  await back();
  await newCanvas();
  await expect.element(editor()).toHaveValue('Map this project in the current Tessiven canvas.');
  expect(host.querySelector('[data-reference-kind="directory"]')?.getAttribute('title')).toBe('/projects/shop app');
  expect(runtime.creates()).toHaveLength(0);
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  await page.screenshot({ path: '__screenshots__/tessiven-local-draft.png' });
  await send();
  await expect.poll(() => runtime.launchTurn.mock.calls.length).toBe(1);
  expect(runtime.creates()).toHaveLength(1);
  expect(runtime.launchTurn.mock.calls[0][0]).toMatchObject({ tessiven_canvas_id: 'canvas-1', working_dir: '/isolated',
    context_action: { context: [{ kind: 'tessiven_selection', canvas_id: 'canvas-1', version_id: 1, object_refs: [] },
      { kind: 'file_path', path: '/projects/shop app', is_directory: true }] } });
  expect(host.querySelector('.tessiven-canvas-welcome')).toBeNull();
  expect(host.querySelector('.tessiven-canvas')).not.toBeNull();
  await back();
  await expect.poll(() => host.querySelectorAll('.tessiven-library-card').length).toBe(1);
  await newCanvas();
  await expect.element(editor()).toHaveValue('');
  expect(host.querySelector('[data-reference-kind="directory"]')).toBeNull();
  await back();
  expect(runtime.creates()).toHaveLength(1);
});

it('retries an uncertain create with the same identity and preserves the frozen submission', async () => {
  const runtime = mount({ create: async (attempt, result) => { if (attempt === 1) throw new Error('Creation response lost'); return result; } });
  await newCanvas();
  await editor().fill('Generate my Tessiven architecture');
  await referenceDirectory();
  await send();
  await expect.element(page.getByText('Creation response lost', { exact: true })).toBeVisible();
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  await editor().fill('Keep this next question');
  await page.getByRole('button', { name: 'Retry send', exact: true }).click();
  await expect.poll(() => runtime.launchTurn.mock.calls.length).toBe(1);
  expect(runtime.creates()).toHaveLength(2);
  expect(runtime.creates()[0][2]).toEqual(runtime.creates()[1][2]);
  expect(runtime.canvases.size).toBe(1);
  expect(runtime.launchTurn.mock.calls[0][0]).toMatchObject({ prompt: 'Generate my Tessiven architecture', tessiven_canvas_id: 'canvas-1',
    context_action: { context: expect.arrayContaining([{ kind: 'file_path', path: '/projects/shop app', is_directory: true }]) } });
  await expect.element(editor()).toHaveValue('Keep this next question');
});

it.each(['rejected', 'unknown'] as const)('retries %s admission without creating another canvas or request', async kind => {
  let attempts = 0;
  const base = canvasFlowerAdapter();
  const runtime = mount({ launch: async input => {
    if (++attempts === 1) throw flowerTurnAdmissionError(kind, new Error('Admission interrupted'));
    return base.launchTurn(input);
  } });
  await newCanvas();
  await editor().fill('Create the current Tessiven canvas');
  await send();
  await expect.element(page.getByRole('button', { name: 'Retry send', exact: true })).toBeVisible();
  await back();
  runtime.open('canvas-1');
  await expect.element(page.getByRole('button', { name: 'Retry send', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Retry send', exact: true }).click();
  await expect.poll(() => runtime.launchTurn.mock.calls.length).toBe(2);
  expect(runtime.creates()).toHaveLength(1);
  expect(runtime.launchTurn.mock.calls[0][0]).toEqual(runtime.launchTurn.mock.calls[1][0]);
});

it('keeps late creation on its original draft when the user returns and reopens', async () => {
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  const runtime = mount({ create: async (_attempt, result) => { await paused; return result; } });
  await newCanvas();
  await editor().fill('Generate the current Tessiven canvas');
  const sendButton = page.getByRole('button', { name: 'Send', exact: true }).element() as HTMLButtonElement;
  sendButton.click(); sendButton.click();
  await expect.poll(() => runtime.creates().length).toBe(1);
  await back();
  await newCanvas();
  release();
  await expect.poll(() => runtime.launchTurn.mock.calls.length).toBe(1);
  expect(runtime.readPage()).toMatchObject({ canvas_id: 'canvas-1', version: 1 });
  expect(runtime.creates()).toHaveLength(1);
});

it('rejects persistence when write access is revoked and safely retries after access returns', async () => {
  const runtime = mount();
  await newCanvas();
  await editor().fill('Generate the current Tessiven canvas');
  runtime.setCanWrite(false);
  await send();
  await expect.element(page.getByText(tessivenText('en-US')('createUnavailable'), { exact: true })).toBeVisible();
  expect(runtime.creates()).toHaveLength(0);
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  runtime.setCanWrite(true);
  await page.getByRole('button', { name: 'Retry send', exact: true }).click();
  await expect.poll(() => runtime.launchTurn.mock.calls.length).toBe(1);
  expect(runtime.creates()).toHaveLength(1);
});

it('binds an explicit first Goal submission to the created canvas', async () => {
  const manageGoal = vi.fn<NonNullable<FlowerSurfaceAdapter['manageGoal']>>(async () => { throw flowerTurnAdmissionError('rejected', new Error('Goal fixture rejected')); });
  const runtime = mount({ manageGoal });
  await newCanvas();
  await editor().fill('/goal Generate the current Tessiven canvas');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => manageGoal.mock.calls.length).toBe(1);
  expect(runtime.creates()).toHaveLength(1);
  expect(manageGoal.mock.calls[0][0]).toMatchObject({ operation: 'submit', new_thread: { tessiven_canvas_id: 'canvas-1' } });
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  expect(host.querySelector('.tessiven-canvas-welcome')).toBeNull();
});


it('keeps fallback Ask Flower in the embedded canvas draft and never launches the general assistant', async () => {
  const runtime = mount();
  await newCanvas();
  await editor().fill('Keep my unsent architecture question.');
  await page.getByRole('button', { name: 'Canvases', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ask Flower', exact: true }).click();
  await expect.poll(() => document.activeElement?.tagName).toBe('TEXTAREA');
  await expect.element(editor()).toHaveValue('Keep my unsent architecture question.');
  expect(runtime.creates()).toHaveLength(0);
  expect(runtime.launchTurn).not.toHaveBeenCalled();
  expect(genericAsk).not.toHaveBeenCalled();
  await send();
  await expect.poll(() => runtime.launchTurn.mock.calls.length).toBe(1);
  await editor().fill('Follow up within this canvas.');
  await page.getByRole('button', { name: 'Canvases', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Ask Flower', exact: true }).click();
  await expect.element(editor()).toHaveValue('Follow up within this canvas.');
  expect(runtime.launchTurn).toHaveBeenCalledTimes(1);
  expect(genericAsk).not.toHaveBeenCalled();
});
