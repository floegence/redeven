import '../../index.css';
import docxURL from './__fixtures__/preview-pages.docx?url';
import pptxURL from './__fixtures__/preview-pages.pptx?url';
import pdfURL from './__fixtures__/pdf/long-text.pdf?url';
import xlsxURL from './__fixtures__/preview-workbook.xlsx?url';
import { builtInShellThemePresets, FloeConfigProvider, LayoutProvider, ThemeProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { createFlowerContextSources, FlowerContextSources } from '../flower/FlowerContextSource';
import { FilePreviewContext } from './FilePreviewContext';
import { FilePreviewHost } from './FilePreviewHost';
import { writeUIStorageJSON } from '../services/uiStorage';
import { floatingWindowStorageKey } from './PersistentFloatingWindow';
import { createFilePreviewWorkspace, type FilePreviewWorkspace } from './createFilePreviewWorkspace';
import { FlowerMarkdownBlock } from '../../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { openHtmlPreviewLink } from '../../../../../flower_ui/src/chat/markdown/flowerMarkdownMedia';
import { markdownMediaEnUS } from '../../../../../flower_ui/src/chat/markdown/mediaCopy';
import { createFlowerLinkedContextNavigation } from '../flower/linkedContextNavigation';
import automationSource from '../automation/AutomationWorkspace.tsx?raw';
const transport = vi.hoisted(() => ({ read: vi.fn(), enqueue: vi.fn(), copy: vi.fn() }));
vi.mock('../utils/fileStreamReader', () => ({ openReadFileStreamChannel: (...args: unknown[]) => transport.read(...args) }));
vi.mock('../utils/clipboard', () => ({ writeTextToClipboard: (...args: unknown[]) => transport.copy(...args) }));
vi.mock('../pages/EnvContext', () => ({ useEnvContext: () => ({ openFlowerTurnLauncher: vi.fn(), openFileBrowserAtPath: vi.fn() }) }));
vi.mock('../downloads/DownloadContext', () => ({ useDownloadManager: () => ({ enqueue: transport.enqueue }) }));
vi.mock('@floegence/floe-webapp-core', async original => ({ ...await original<typeof import('@floegence/floe-webapp-core')>(), useNotification: () => ({ error: vi.fn() }) }));
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); window.localStorage.clear(); vi.clearAllMocks(); });
const file = (name: string, directory = '/workspace') => ({ id: directory + '/' + name, path: directory + '/' + name, name, type: 'file' as const });
function byteReader(bytes: Uint8Array) {
  let offset = 0;
  return { readExactly: async (length: number) => {
    const chunk = bytes.subarray(offset, offset + length);
    offset += chunk.length;
    return chunk;
  }};
}
function mount(mode: 'light' | 'dark' = 'light') {
  let workspace!: FilePreviewWorkspace;
  transport.read.mockImplementation(async ({ path }: { path: string }) => {
    let text = '# ' + path + '\n\nOriginal content';
    if (path.endsWith('.csv')) text = 'Name,Status\nPreview,Ready\nReport,Reviewed';
    if (path.endsWith('.html')) text = '<h1>Persistent document</h1><input aria-label="Frame draft" />';
    if (path.endsWith('.svg')) text = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="2030"><text y="40">Diagram</text></svg>';
    const bytes = new TextEncoder().encode(text);
    return { meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } };
  });
  const host = document.createElement('div'); document.body.append(host);
  const sources = createFlowerContextSources();
  const renderDispose = render(() => {
    workspace = createFilePreviewWorkspace({ client: () => ({} as never), rpc: () => null, canWrite: () => true });
    return <FloeConfigProvider config={{ theme: { storageKey: 'preview-tabs-test', defaultTheme: mode, defaultSurfaceStyle: 'soft-neumorphic', shellPresets: builtInShellThemePresets, defaultShellPreset: { light: 'porcelain-light', dark: 'classic-dark' } } }}><ThemeProvider><LayoutProvider>
      <FlowerContextSources.Provider value={sources}><FilePreviewContext.Provider value={{ workspace, get controller() { return workspace.activeController(); }, openPreview: workspace.openPreview, closePreview: workspace.requestClose }}><FilePreviewHost /></FilePreviewContext.Provider></FlowerContextSources.Provider>
    </LayoutProvider></ThemeProvider></FloeConfigProvider>;
  }, host);
  dispose = () => { renderDispose(); sources.dispose(); };
  return Object.assign(workspace, { contextSources: sources });
}
it('greets on Ask Redi hover without shifting the Markdown preview toolbar', async () => {
  await page.viewport(1280, 800);
  const workspace = mount();
  await workspace.openPreview(file('project-notes.md'));
  const ask = page.getByRole('button', { name: 'Ask Redi', exact: true });
  await expect.element(ask).toBeEnabled();
  const icon = ask.element().querySelector<SVGSVGElement>('svg')!;
  // The floating window can still be entering. Measure in button coordinates.
  const placement = () => {
    const box = ask.element().getBoundingClientRect();
    const mark = icon.getBoundingClientRect();
    return [mark.left - box.left, mark.top - box.top, mark.width, mark.height];
  };
  const bounds = placement();
  expect(bounds[2]).toBeLessThan(ask.element().getBoundingClientRect().width);
  await userEvent.hover(ask);
  const motions = icon.getAnimations({ subtree: true });
  expect(motions.map(a => (a as CSSAnimation).animationName).sort()).toEqual(['redi-look', 'redi-notice', 'redi-perk', 'redi-perk']);
  for (const motion of motions) { motion.pause(); motion.currentTime = 160; }
  expect(placement()).toEqual(bounds);
  expect(getComputedStyle(icon.querySelector('.redi-cap')!).transform).not.toBe('none');
  await page.screenshot({ element: ask.element().parentElement! });
  await userEvent.unhover(ask);
  await expect.poll(() => icon.getAnimations({ subtree: true }).length).toBe(0);
});

it.each([390, 1280])('pages a large log, searches one section and stays read-only at %i', async width => {
  const warnings = vi.spyOn(console, 'warn');
  onTestFinished(() => warnings.mockRestore());
  await page.viewport(width, 800);
  const workspace = mount();
  const total = (680 << 20) + 12;
  transport.read.mockImplementation(async ({offset, maxBytes}) => {
    const length = Math.min(total - offset, maxBytes);
    const data = offset === (680 << 20) ? new TextEncoder().encode('last warning') : new Uint8Array(length).fill(97);
    for (let i = 99; i < length; i+=100) data[i] = 10;
    let position = 0;
    return {meta:{file_size: total, content_len: length, truncated: offset + length < total}, channel:{
      reader: {readExactly: async (size: number) => data.subarray(position, position += size)}, close: vi.fn(), stream:{reset:vi.fn()},
    }};
  });
  await workspace.openPreview({...file('application.log'), size:total});
  const ctrl = workspace.activeController();
  expect(ctrl.canEdit()).toBe(false);
  await expect.element(page.getByText('Read only · Find in this section', {exact:false})).toBeVisible();
  expect(document.querySelectorAll('pre span').length).toBeLessThan(150);
  const end = page.getByRole('button',{name:'File end', exact:true});
  expect(end.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);
  await userEvent.click(end);
  await expect.element(page.getByText('last warning')).toBeVisible();
  expect(transport.read).toHaveBeenCalledTimes(2);
  expect(transport.read).toHaveBeenLastCalledWith(expect.objectContaining({offset:680 << 20, maxBytes:(2 << 20)+3}));
  expect(ctrl.canEdit()).toBe(false);
  expect(ctrl.truncated()).toBe(true);
  await userEvent.click(page.getByRole('button', {name:'Find',exact:true}));
  await userEvent.fill(page.getByRole('searchbox'), 'warning');
  await expect.element(page.getByText('1 / 1')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await userEvent.click(page.getByRole('button',{name:'Previous section'}));
  await expect.poll(() => ctrl.controls?.page?.offset).toBe(678 << 20);
  await userEvent.click(page.getByRole('button',{name:'File start'}));
  await expect.poll(() => ctrl.controls?.page?.offset).toBe(0);
  const input = page.getByRole('spinbutton', {name:'Section'});
  await userEvent.fill(input, '5'); await userEvent.keyboard('{Enter}');
  await expect.poll(() => ctrl.controls?.page?.offset).toBe(8 << 20);
  expect(warnings.mock.calls.filter(([message]) => String(message).includes('computations created outside'))).toEqual([]);
});

it('cancels a stalled transfer and discards its late HTML bytes', async () => {
  await page.viewport(1280, 800);
  const workspace = mount();
  let finish!: (bytes: Uint8Array) => void;
  const reset = vi.fn();
  const read = new Promise<Uint8Array>(resolve => { finish = resolve; });
  transport.read.mockResolvedValueOnce({meta:{file_size: 5, content_len: 5}, channel:{reader:{readExactly: () => read}, close:vi.fn(), stream:{reset}}});
  const loading = workspace.openPreview(file('report.html'));
  await expect.element(page.getByRole('progressbar')).toBeVisible();
  await userEvent.click(page.getByRole('button',{name:'Cancel',exact:true}));
  await expect.element(page.getByText('Preview canceled')).toBeVisible();
  expect(reset).toHaveBeenCalledOnce();
  finish(new TextEncoder().encode('stale')); await loading;
  expect(document.querySelector('iframe')).toBeNull();
  expect(workspace.activeController().canEdit()).toBe(false);
  await userEvent.click(page.getByRole('button',{name:'Retry',exact:true}));
  await expect.poll(() => document.querySelector('iframe.html-preview-frame')).toBeTruthy();
});

it('offers download and folder instead of retry for an oversized report', async () => {
  await page.viewport(390, 800);
  const workspace = mount();
  await workspace.openPreview({...file('large.html'),size:21 << 20});
  await expect.element(page.getByText('Preview limit: 20 MiB',{exact:false})).toBeVisible();
  expect(transport.read).not.toHaveBeenCalled();
  expect(document.querySelector('iframe')).toBeNull();
  await expect.element(page.getByRole('button',{name:'Open folder',exact:true})).toBeVisible();
  await userEvent.click(page.getByRole('button',{name:'Download',exact:true}));
  expect(transport.enqueue).toHaveBeenCalledOnce();
});

async function openFind() {
  await userEvent.click(page.getByRole('button', { name: 'More file actions', exact: true }));
  const item = page.getByRole('menuitem', { name: 'Find in file', exact: true });
  await expect.element(item).toBeEnabled();
  await userEvent.click(item);
}

it('hands focus from a Redi link to the preview and back on Escape and Close', async () => {
  await page.viewport(1440, 900);
  const workspace = mount();
  const adapter = createFlowerLinkedContextNavigation({
    openFilePreview: workspace.openPreview, checkFileReadable: async () => {},
    openFileBrowserAtPath: vi.fn(), notifyInvalidFilePath: vi.fn(), notifyInvalidDirectoryPath: vi.fn(),
  });
  const host = document.createElement('div');
  document.body.append(host);
  const release = render(() => <FlowerMarkdownBlock content="[Original](/workspace/diagram.svg)" mediaEnabled
    copyCodeLabel="Copy" codeCopiedLabel="Copied"
    onOpenMediaLink={(_source, href, signal) => openHtmlPreviewLink(href, '', signal, { adapter, copy: markdownMediaEnUS })} />, host);
  const link = page.getByRole('link', { name: 'Original' });
  const preview = page.getByRole('dialog', { name: 'diagram.svg' });
  try {
    await userEvent.click(link);
    await expect.element(preview).toHaveFocus();
    await expect.poll(() => document.querySelector<HTMLImageElement>('.image-preview-viewport img')?.naturalHeight).toBe(2030);
    await userEvent.keyboard('{Escape}');
    await expect.element(link).toHaveFocus();
    expect(workspace.open()).toBe(false);
    await userEvent.keyboard('{Enter}');
    await expect.element(preview).toHaveFocus();
    await userEvent.click(page.getByRole('button', { name: 'Close', exact: true }));
    await expect.element(preview).not.toBeInTheDocument();
    await expect.element(link).toHaveFocus();
  } finally { release(); }
});

it('reactivates a retained file from its latest opener without stealing outside focus', async () => {
  await page.viewport(1440, 900);
  const workspace = mount();
  const first = document.createElement('button');
  const second = document.createElement('button');
  document.body.append(first, second);
  first.focus();
  await workspace.openPreview(file('same.md'), { focus: false });
  const preview = page.getByRole('dialog', { name: 'same.md' });
  await expect.element(preview).toBeVisible();
  expect(document.activeElement).toBe(first);
  await userEvent.keyboard('{Escape}');
  expect(workspace.open()).toBe(true);
  await workspace.openPreview(file('same.md'));
  await expect.element(preview).toHaveFocus();
  second.focus();
  await workspace.openPreview(file('same.md'));
  await expect.element(preview).toHaveFocus();
  expect(transport.read).toHaveBeenCalledTimes(1);
  await userEvent.keyboard('{Escape}');
  await expect.element(second).toHaveFocus();
  await workspace.openPreview(file('another.md'));
  await expect.element(page.getByRole('dialog', { name: 'another.md' })).toHaveFocus();
  first.focus();
  workspace.requestClose();
  await expect.poll(() => workspace.entries().length).toBe(0);
  expect(document.activeElement).toBe(first);
});

it('keeps focus in the preview until a dirty window close is accepted', async () => {
  await page.viewport(1440, 900);
  const workspace = mount();
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  await workspace.openPreview(file('draft.md'));
  const preview = page.getByRole('dialog', { name: 'draft.md' });
  await expect.element(preview).toHaveFocus();
  const controller = workspace.activeController();
  controller.beginEditing();
  controller.updateDraft('Keep this edit');
  await userEvent.click(page.getByRole('button', { name: 'Close', exact: true }));
  await expect.element(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(workspace.pendingClose()).toBeNull();
  expect(controller.draftText()).toBe('Keep this edit');
  await expect.element(page.getByRole('button', { name: 'Close', exact: true })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await userEvent.click(page.getByRole('button', { name: 'Discard changes', exact: true }));
  await expect.element(opener).toHaveFocus();
  expect(workspace.open()).toBe(false);
});

it('opens the historical source citation at line 2232 and reuses the document for a second location', async () => {
  const workspace = mount();
  const path = '/workspace/AutomationWorkspace.tsx';
  const bytes = new TextEncoder().encode(automationSource);
  transport.read.mockImplementation(async ({ path: requested }) => {
    expect(requested).toBe(path);
    return { meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } };
  });
  const checked: string[] = [];
  const adapter = createFlowerLinkedContextNavigation({ openFilePreview: workspace.openPreview, checkFileReadable: async requested => {
    checked.push(requested);
    if (requested !== path) throw Object.assign(new Error('missing'), { code: 404 });
  }, openFileBrowserAtPath: vi.fn(), notifyInvalidFilePath: vi.fn(), notifyInvalidDirectoryPath: vi.fn() });
  const host = document.createElement('div'); document.body.append(host);
  const release = render(() => <FlowerMarkdownBlock content={`[Editor](${path}:2232) [Next](${path}#L150)`} mediaEnabled copyCodeLabel="Copy" codeCopiedLabel="Copied"
    onOpenMediaLink={(_source, href, signal) => openHtmlPreviewLink(href, '', signal, { adapter, copy: markdownMediaEnUS })} />, host);
  const visible = (line: number) => [...document.querySelectorAll('.monaco-editor .line-numbers, [data-testid="text-preview-fallback-line-number"]')].some(node => {
    if (node.textContent?.trim() !== String(line)) return false;
    const rect = node.getBoundingClientRect();
    const frame = node.closest('.monaco-editor, [data-testid="text-preview-fallback"]')!.getBoundingClientRect();
    return rect.height > 0 && rect.top >= frame.top && rect.bottom <= frame.bottom;
  });
  try {
    host.querySelector<HTMLAnchorElement>('a')!.click();
    await expect.poll(() => visible(2232), {timeout: 15000}).toBe(true);
    const controller = workspace.activeController();
    host.querySelectorAll<HTMLAnchorElement>('a')[1].click();
    await expect.poll(() => visible(150)).toBe(true);
    expect(workspace.activeController()).toBe(controller);
    expect(checked).toEqual([path + ':2232', path, path]);
    expect(workspace.entries()).toHaveLength(1);
  } finally { release(); }
});

it('keeps a fitted image still in the floating window and restores it after scrolling at actual size', async () => {
  await page.viewport(1400, 1000);
  writeUIStorageJSON(floatingWindowStorageKey('file-preview'), { x: 40, y: 60, width: 707, height: 440 });
  const workspace = mount('dark');
  const canvas = document.createElement('canvas');
  canvas.width = 1440; canvas.height = 758;
  const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), 'image/png'));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  transport.read.mockResolvedValueOnce({ meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } });
  await workspace.openPreview(file('capture.png'));
  await expect.poll(() => document.querySelector<HTMLImageElement>('.image-preview-viewport img')?.naturalWidth).toBe(1440);
  const image = document.querySelector<HTMLImageElement>('.image-preview-viewport img')!;
  const viewport = image.closest<HTMLElement>('.image-preview-viewport')!;
  const windowRoot = image.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
  const controls = windowRoot.querySelector('.image-preview-controls')!;
  const trigger = controls.querySelector<HTMLElement>('[data-floe-dropdown-trigger]')!;
  await expect.poll(() => controls.textContent).toContain('47%');
  await Promise.all(windowRoot.getAnimations({ subtree: true }).filter(animation => animation.effect?.getComputedTiming().endTime !== Infinity).map(animation => animation.finished.catch(() => {})));
  const rect = () => image.getBoundingClientRect().toJSON();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const initial = rect();
  for (let frame = 0; frame < 120; frame++) { await new Promise(requestAnimationFrame); expect(rect()).toEqual(initial); }
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', { name: 'Actual size', exact: true }));
  expect(image.getBoundingClientRect().width).toBe(image.naturalWidth);
  for (const horizontal of [0, viewport.scrollWidth]) {
    for (const vertical of [0, viewport.scrollHeight]) {
      viewport.scrollLeft = horizontal; viewport.scrollTop = vertical;
      const view = viewport.getBoundingClientRect(), content = image.getBoundingClientRect();
      if (horizontal) expect(content.right).toBeLessThanOrEqual(view.right);
      else expect(content.left).toBeGreaterThanOrEqual(view.left);
      if (vertical) expect(content.bottom).toBeLessThanOrEqual(view.bottom);
      else expect(content.top).toBeGreaterThanOrEqual(view.top);
    }
  }
  await userEvent.click(trigger);
  await userEvent.click(page.getByRole('menuitem', { name: 'Fit to window', exact: true }));
  await expect.poll(rect).toEqual(initial);
  expect(document.querySelector('.image-preview-viewport img')).toBe(image);
  expect(transport.read).toHaveBeenCalledTimes(1);
}, 15000);

it.each([
  ['docx', docxURL, 'Second page', '1 of 1'],
  ['pptx', pptxURL, 'Presentation page 30', '1 of 1'],
  ['pdf', pdfURL, 'REDEVEN-300', '1 of 29'],
  ['xlsx', xlsxURL, '00123', '1'],
] as const)('opens %s search through More and finds document content', async (extension, url, query, count) => {
  await page.viewport(1280, 900); const workspace = mount();
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  transport.read.mockImplementationOnce(async () => ({ meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } }));
  await workspace.openPreview(file('search.' + extension));
  expect(document.querySelector('[data-floe-floating-window-titlebar] [data-redeven-preview-find]')).toBeNull();
  await openFind();
  const input = page.getByRole('searchbox');
  await expect.element(input).toHaveFocus();
  await userEvent.fill(input, query);
  if (extension === 'xlsx') await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('status').filter({ hasText: count })).toBeVisible();
  if (extension === 'pptx') {
    await expect.poll(() => document.querySelector('.pptx-preview-pane [data-page-number="30"] [data-pptx-search-match]')).toBeTruthy();
    expect(document.querySelectorAll('.pptx-preview-pane__page').length).toBeLessThan(8);
    await userEvent.fill(input, 'Presentation page');
    await expect.element(page.getByRole('status').filter({ hasText: '1 of 30' })).toBeVisible();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('status').filter({ hasText: '2 of 30' })).toBeVisible();
    await expect.poll(() => document.querySelector('.pptx-preview-pane [data-page-number="2"] [data-pptx-search-match]')).toBeTruthy();
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await expect.element(page.getByRole('status').filter({ hasText: '1 of 30' })).toBeVisible();
  }
  await page.screenshot({ element: document.querySelector('[data-floe-floating-window-surface]')!, path: '__screenshots__/search-menu-' + extension + '.png' });
  if (extension === 'pdf') await userEvent.click(page.getByRole('button', { name: 'Next match', exact: true }));
  await userEvent.keyboard('{Escape}');
  expect(workspace.open()).toBe(true);
  await expect.element(page.getByRole('button', { name: 'More file actions', exact: true })).toHaveFocus();
}, 20000);

it.each(['csv', 'tsv', 'html'])('opens %s search through the same menu', async extension => {
  await page.viewport(1280, 900); const workspace = mount();
  const text = extension === 'html' ? '<h1>Hello <b>world</b></h1><p>Hello world</p>' : 'name,id\nNeedle,0007';
  const bytes = new TextEncoder().encode(extension === 'tsv' ? text.replaceAll(',', '\t') : text);
  transport.read.mockImplementationOnce(async () => ({ meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } }));
  await workspace.openPreview(file('search.' + extension));
  await openFind(); await expect.element(page.getByRole('searchbox')).toHaveFocus();
  await userEvent.fill(page.getByRole('searchbox'), extension === 'html' ? 'hello world' : 'Needle');
  if (extension !== 'html') await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('status').filter({ hasText: extension === 'html' ? '1 of 2' : '1' })).toBeVisible();
  if (extension === 'html') {
    await userEvent.keyboard('{Enter}'); await expect.element(page.getByRole('status').filter({ hasText: '2 of 2' })).toBeVisible();
    await userEvent.keyboard('{Escape}'); expect(workspace.open()).toBe(true);
  }
});

it.each(['csv', 'xlsx'] as const)('keeps %s menu and keyboard search scoped without changing a narrow viewport', async extension => {
  await page.viewport(390, 844); const workspace = mount();
  const bytes = extension === 'xlsx' ? new Uint8Array(await (await fetch(xlsxURL)).arrayBuffer()) : new TextEncoder().encode('name,id\nNeedle,0007');
  transport.read.mockImplementationOnce(async () => ({ meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } }));
  await workspace.openPreview(file('narrow.' + extension));
  await expect.element(page.getByRole('button', { name: 'Zoom in', exact: true })).toBeEnabled();
  const body = document.querySelector<HTMLElement>('.flower-delimited-body')!;
  await expect.poll(() => body.getBoundingClientRect().width).toBe(body.offsetWidth);
  const bounds = body.getBoundingClientRect().toJSON();
  expect(document.querySelector('.flower-delimited-toolbar input[type=search]')).toBeNull();
  const gridControl = page.getByRole('button', { name: 'Zoom in', exact: true });
  await userEvent.click(gridControl); await userEvent.keyboard('{Control>}{f}{/Control}');
  await expect.element(page.getByRole('searchbox')).toHaveFocus();
  expect(body.getBoundingClientRect().toJSON()).toEqual(bounds);
  const panel = document.querySelector<HTMLElement>('[data-spreadsheet-panel]')!;
  const panelBounds = panel.getBoundingClientRect();
  expect(panelBounds.left).toBeGreaterThanOrEqual(0); expect(panelBounds.right).toBeLessThanOrEqual(390);
  await userEvent.fill(page.getByRole('searchbox'), extension === 'xlsx' ? '00123' : 'Needle');
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('status').filter({ hasText: '1' })).toBeVisible();
  await page.screenshot({ element: document.querySelector('[role=dialog]')!, path: '__screenshots__/search-menu-narrow-' + extension + '.png' });
  await workspace.openPreview(file('other.md'));
  await expect.poll(() => [...document.querySelectorAll<HTMLElement>('[data-spreadsheet-panel]')].some(element => element.checkVisibility())).toBe(false);
  await openFind(); await userEvent.fill(page.getByRole('searchbox'), 'Original');
  await expect.element(page.getByRole('status').filter({ hasText: '1 of 1' })).toBeVisible();
  workspace.select('/workspace/narrow.' + extension);
  await openFind(); await expect.element(page.getByRole('searchbox')).toHaveValue(extension === 'xlsx' ? '00123' : 'Needle');
  expect(body.getBoundingClientRect().toJSON()).toEqual(bounds);
});

it('rebinds CSV search between its table and source without leaking controls', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('report.csv')); await openFind();
  await expect.element(page.getByRole('searchbox')).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await userEvent.click(page.getByRole('button', { name: 'Source', exact: true }));
  await expect.poll(() => document.querySelector('.monaco-editor')).toBeTruthy();
  await openFind();
  await expect.poll(() => document.querySelector('.find-widget.visible')).toBeTruthy();
  const sourceInput = document.querySelector<HTMLTextAreaElement>('.find-widget textarea[aria-label="Find"]')!;
  await userEvent.fill(sourceInput, 'Preview');
  await userEvent.click(page.getByRole('button', { name: 'Table', exact: true }));
  await openFind(); await expect.element(page.getByRole('searchbox')).toHaveFocus();
  await userEvent.fill(page.getByRole('searchbox'), 'Preview'); await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('status').filter({ hasText: '1' })).toBeVisible();
  expect(document.querySelector('.find-widget.visible')).toBeNull();
});

it('retains independent HTML search through file switches', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('one.html')); await openFind();
  await userEvent.fill(page.getByRole('searchbox'), 'Persistent');
  await expect.element(page.getByRole('status').filter({ hasText: '1 of 1' })).toBeVisible();
  const frame = document.querySelector('iframe');
  await workspace.openPreview(file('two.html')); await openFind();
  await userEvent.fill(page.getByRole('searchbox'), 'document');
  await expect.element(page.getByRole('status').filter({ hasText: '1 of 1' })).toBeVisible();
  workspace.select('/workspace/one.html');
  await expect.element(page.getByRole('searchbox')).toHaveValue('Persistent');
  await expect.element(page.getByRole('status').filter({ hasText: '1 of 1' })).toBeVisible();
  expect(document.querySelector('iframe')).toBe(frame);
  await userEvent.click(page.getByRole('searchbox')); await userEvent.keyboard('{Escape}');
  expect(workspace.open()).toBe(true);
});

it('opens document search from More without a titlebar search button', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('notes.md'));
  expect(document.querySelector('[data-floe-floating-window-titlebar] [data-redeven-preview-find]')).toBeNull();
  await userEvent.click(page.getByRole('button', { name: 'More file actions', exact: true }));
  await page.screenshot({ element: document.querySelector('[data-floe-floating-window-surface]')!, path: '__screenshots__/preview-search-more-menu.png' });
  await userEvent.click(page.getByRole('menuitem', { name: 'Find in file', exact: true }));
  await expect.element(page.getByRole('searchbox')).toHaveFocus();
  await userEvent.fill(page.getByRole('searchbox'), 'Original');
  await expect.element(page.getByRole('status').filter({ hasText: '1 of 1' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('button', { name: 'More file actions', exact: true })).toHaveFocus();
});

it.each(['light', 'dark'] as const)('searches rendered markdown and isolates Monaco controls in %s', async mode => {
  await page.viewport(1280, 900); const workspace = mount(mode);
  await workspace.openPreview(file('LICENSE'));
  await openFind();
  await expect.poll(() => document.querySelector('.find-widget.visible')).toBeTruthy();
  const editor = document.querySelector('.monaco-editor');
  const editorPanel = document.querySelector<HTMLElement>('[data-preview-document="/workspace/LICENSE"]')!;
  const editorInput = editorPanel.querySelector<HTMLTextAreaElement>('.find-widget textarea[aria-label="Find"]')!;
  await userEvent.fill(editorInput, 'Original');
  await workspace.openPreview(file('notes.md'));
  await expect.poll(() => getComputedStyle(editorPanel).opacity).toBe('0');
  const markdown = document.querySelector('.file-markdown-body')!;
  const paragraph = markdown.querySelector('p');
  const contentBounds = markdown.getBoundingClientRect().toJSON();
  expect(document.querySelector('.file-markdown-body [data-redeven-preview-find]')).toBeNull();
  expect(document.querySelector('[data-floe-floating-window-titlebar] [data-redeven-preview-find]')).toBeNull();
  await openFind();
  await userEvent.fill(page.getByRole('searchbox', { name: 'Find in file' }), 'Original content');
  await expect.element(page.getByRole('status').filter({ hasText: '1 of 1' })).toBeVisible();
  expect(markdown.querySelector('p')).toBe(paragraph);
  expect(markdown.getBoundingClientRect().toJSON()).toEqual(contentBounds);
  const overlay = document.querySelector<HTMLElement>('.redeven-preview-search-overlay')!;
  expect(getComputedStyle(overlay).position).toBe('absolute');
  expect(overlay.getBoundingClientRect().width).toBeLessThan(450);
  await page.screenshot({ element: document.querySelector('[data-floe-floating-window-surface]')!, path: '__screenshots__/preview-search-' + mode + '.png' });
  await userEvent.click(page.getByRole('tab').filter({ hasText: 'LICENSE' }));
  expect(document.querySelector('.monaco-editor')).toBe(editor);
  expect(editorInput.value).toBe('Original');
  await userEvent.click(page.getByRole('tab').filter({ hasText: 'notes.md' }));
  await expect.element(page.getByRole('searchbox')).toHaveValue('Original content');
  await userEvent.click(page.getByRole('searchbox'));
  await userEvent.keyboard('{Escape}');
  expect(workspace.open()).toBe(true);
  expect(document.querySelector('[role="search"]')).toBeNull();
  await userEvent.click(page.getByRole('tab').filter({ hasText: 'notes.md' }));
  await userEvent.keyboard('{Control>}{f}{/Control}');
  await expect.element(page.getByRole('searchbox')).toBeVisible();
  await expect.element(page.getByRole('searchbox')).toHaveFocus();
});

it('keeps source editing, undo and search independent across file tabs', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('edit.md'));
  workspace.activeController().beginEditing();
  await expect.poll(() => document.querySelector('.monaco-editor')).toBeTruthy();
  const editorCommands = commands as unknown as { pasteFilePreviewSource: (text: string) => Promise<void> };
  await editorCommands.pasteFilePreviewSource('Draft content retains undo and search');
  await expect.poll(() => workspace.activeController().draftText()).toBe('Draft content retains undo and search');
  await openFind();
  const input = document.querySelector<HTMLTextAreaElement>('.find-widget textarea[aria-label="Find"]')!;
  await userEvent.fill(input, 'Draft');
  const controller = workspace.activeController();
  const editor = document.querySelector('.monaco-editor');
  await workspace.openPreview(file('other.md'));
  await userEvent.click(page.getByRole('tab').filter({ hasText: 'edit.md' }));
  expect(document.querySelector('.monaco-editor')).toBe(editor);
  expect(input.value).toBe('Draft');
  expect(controller.draftText()).toBe('Draft content retains undo and search');
  await userEvent.click(input); await userEvent.keyboard('{Escape}');
  expect(workspace.open()).toBe(true);
  const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${modifier}>}{z}{/${modifier}}`);
  await expect.poll(() => controller.draftText()).not.toBe('Draft content retains undo and search');
  await userEvent.keyboard(`{${modifier}>}{Shift>}{z}{/Shift}{/${modifier}}`);
  await expect.poll(() => controller.draftText()).toBe('Draft content retains undo and search');
});

it('rebinds the same header action when markdown switches between reading and editing', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('notes.md'));
  await openFind();
  await userEvent.fill(page.getByRole('searchbox'), 'Original');
  await userEvent.keyboard('{Escape}');
  workspace.activeController().beginEditing();
  await openFind();
  await expect.poll(() => document.querySelector('.find-widget.visible')).toBeTruthy();
  expect(document.querySelector('[role="search"]')).toBeNull();
  workspace.activeController().revertCurrent();
  await expect.poll(() => document.querySelector('.monaco-editor')).toBeNull();
  await openFind();
  await expect.element(page.getByRole('searchbox')).toBeVisible();
  await userEvent.fill(page.getByRole('searchbox'), 'Original');
  await expect.element(page.getByRole('status').filter({ hasText: '1 of 1' })).toBeVisible();
});

it('keeps markdown search usable on mobile and resets a closed document', async () => {
  await page.viewport(390, 844); const workspace = mount();
  await workspace.openPreview(file('notes.md'));
  await expect.poll(() => document.querySelector('[role="dialog"]')?.getAnimations({ subtree: true }).some(animation => animation.playState === 'running')).toBe(false);
  const contentBounds = document.querySelector('.file-markdown-body')!.getBoundingClientRect().toJSON();
  await openFind();
  await userEvent.fill(page.getByRole('searchbox'), 'missing');
  await expect.element(page.getByRole('status').filter({ hasText: 'No matches' })).toBeVisible();
  const search = document.querySelector<HTMLElement>('[role="search"]')!;
  const bounds = search.getBoundingClientRect();
  expect(document.querySelector('.file-markdown-body')!.getBoundingClientRect().toJSON()).toEqual(contentBounds);
  expect(bounds.left).toBeGreaterThanOrEqual(0); expect(bounds.right).toBeLessThanOrEqual(390);
  expect(search.scrollWidth).toBeLessThanOrEqual(search.clientWidth);
  await page.screenshot({ element: document.querySelector('[role="dialog"]')!, path: '__screenshots__/preview-search-mobile.png' });
  await userEvent.keyboard('{Escape}');
  expect(workspace.open()).toBe(true);
  workspace.requestClose();
  await workspace.openPreview(file('fresh.md'));
  expect(document.querySelector('[role="search"]')).toBeNull();
});
it.each(['light', 'dark'] as const)('keeps actual preview nodes, independent drafts and actions in %s', async mode => {
  await page.viewport(1280, 900); const workspace = mount(mode);
  await workspace.openPreview(file('report.md'));
  await expect.poll(() => document.querySelector('.file-markdown-body')).toBeTruthy();
  expect(document.querySelector('[role="tablist"]')).toBeNull();
  const firstPanel = document.querySelector('[data-preview-document]')!;
  const markdown = firstPanel.querySelector('.file-markdown-body');
  await workspace.openPreview(file('report.md', '/other'));
  await expect.poll(() => document.querySelectorAll('[role="tab"]').length).toBe(2);
  const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs.map(tab => tab.title)).toEqual(['/workspace/report.md', '/other/report.md']);
  await userEvent.click(tabs[0]);
  await expect.poll(() => workspace.activeId()).toBe('/workspace/report.md');
  expect(firstPanel.querySelector('.file-markdown-body')).toBe(markdown);
  const first = workspace.activeController(); first.beginEditing(); first.updateDraft('Retained unsaved A');
  await userEvent.click(tabs[1]); await expect.poll(() => workspace.activeId()).toBe('/other/report.md'); workspace.activeController().beginEditing(); workspace.activeController().updateDraft('Retained unsaved B');
  expect(first.draftText()).toBe('Retained unsaved A');
  expect(first.closeConfirmOpen()).toBe(false);
  await workspace.openPreview(file('report.md'));
  expect(transport.read).toHaveBeenCalledTimes(2);
  const titlebar = document.querySelector('[data-floe-floating-window-titlebar]')!;
  expect(titlebar.querySelectorAll('[role="tab"]')).toHaveLength(2);
  expect(document.querySelectorAll('[data-floe-geometry-surface="floating-window"]')).toHaveLength(1);
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-floe-floating-window-control="close"]')!);
  await expect.element(page.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeVisible();
  expect(workspace.pendingDirty()).toHaveLength(2);
  await userEvent.click(page.getByRole('button', { name: 'Cancel', exact: true }));
  expect(workspace.open()).toBe(true);
  workspace.requestClose('/workspace/report.md'); workspace.confirmClose();
  await expect.poll(() => document.querySelector('[role="tablist"]')).toBeNull();
  expect(workspace.activeController().draftText()).toBe('Retained unsaved B');
  workspace.requestClose(); workspace.confirmClose(); await expect.poll(() => document.querySelector('[data-floe-geometry-surface="floating-window"]')).toBeNull();
});
it('retains HTML iframe state through switching, close cancellation and rapid reopen', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('page.html')); await expect.poll(() => document.querySelector('iframe.html-preview-frame')).toBeTruthy();
  const frame = document.querySelector<HTMLIFrameElement>('iframe.html-preview-frame')!;
  await new Promise(resolve => setTimeout(resolve, 200));
  const loaded = vi.fn(); frame.addEventListener('load', loaded);
  await workspace.openPreview(file('notes.md'));
  workspace.reorder(['/workspace/notes.md', '/workspace/page.html']); workspace.select('/workspace/page.html');
  expect(document.querySelector('iframe.html-preview-frame')).toBe(frame); expect(transport.read).toHaveBeenCalledTimes(2);
  await new Promise(resolve => setTimeout(resolve, 150)); expect(loaded).not.toHaveBeenCalled();
  await page.screenshot({ element: document.querySelector('[data-floe-floating-window-surface]')!, path: '__screenshots__/file-preview-tabs-porcelain.png' });
  workspace.requestClose(); await workspace.openPreview(file('fresh.md'));
  await expect.poll(() => workspace.entries().length).toBe(1); expect(workspace.activeId()).toBe('/workspace/fresh.md'); expect(workspace.open()).toBe(true);
});
it('keeps mobile tabs in the dialog header and returns to the single-file layout', async () => {
  await page.viewport(390, 844); const workspace = mount();
  await workspace.openPreview(file('one.md')); await workspace.openPreview(file('two.md'));
  await expect.poll(() => document.querySelectorAll('[role="tab"]').length).toBe(2);
  const tab = document.querySelector<HTMLElement>('[role="tab"]')!; await userEvent.click(tab);
  await expect.poll(() => workspace.activeId()).toBe('/workspace/one.md');
  await page.screenshot({ element: document.querySelector('[role="dialog"]')!, path: '__screenshots__/file-preview-tabs-mobile.png' });
  await userEvent.click(page.getByRole('button', { name: 'Close one.md', exact: true })); await expect.poll(() => document.querySelector('[role="tablist"]')).toBeNull();
  expect(workspace.activeId()).toBe('/workspace/two.md');
});

it('keeps active actions tied to their document and recovers one failed tab without reloading another', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('one.md'));
  const first = workspace.activeController();
  transport.read.mockRejectedValueOnce(new Error('Read unavailable'));
  await workspace.openPreview(file('two.md'));
  await expect.element(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await userEvent.click(page.getByRole('button', { name: 'Retry', exact: true }));
  await expect.poll(() => workspace.activeController().error()).toBeNull();
  const two = document.querySelector('[data-preview-document="/workspace/two.md"]');
  expect(two?.querySelector('.file-markdown-body')).toBeTruthy();
  await userEvent.click(page.getByRole('button', { name: 'More file actions', exact: true }));
  await userEvent.click(page.getByRole('menuitem', { name: 'Copy path', exact: true }));
  expect(transport.copy).toHaveBeenLastCalledWith('/workspace/two.md');
  await userEvent.click(page.getByRole('tab', { name: 'one.md' }));
  await expect.poll(() => workspace.activeController()).toBe(first);
  await userEvent.click(page.getByRole('button', { name: 'More file actions', exact: true }));
  await userEvent.click(page.getByRole('menuitem', { name: 'Copy path', exact: true }));
  expect(transport.copy).toHaveBeenLastCalledWith('/workspace/one.md');
  expect(transport.read).toHaveBeenCalledTimes(3);
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    const panel = document.getElementById(tab.getAttribute('aria-controls')!);
    expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
    expect(panel?.hasAttribute('inert')).toBe(tab.getAttribute('aria-selected') !== 'true');
  }
});

it.each([390, 640, 1280])('keeps long-name tabs and controls usable at %ipx', async width => {
  await page.viewport(width, 900); const workspace = mount();
  for (let index = 0; index < 9; index++) await workspace.openPreview(file('quarterly-report-with-a-long-document-name-' + index + '.md'));
  const rail = document.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabs = [...rail.querySelectorAll<HTMLElement>('[role="tab"]')];
  await expect.poll(() => rail.scrollWidth > rail.clientWidth).toBe(true);
  tabs[0].focus(); await userEvent.keyboard('{End}');
  await expect.poll(() => workspace.activeId()).toBe('/workspace/quarterly-report-with-a-long-document-name-8.md');
  expect(document.activeElement).toBe(tabs[8]);
  await expect.poll(() => tabs[8].getBoundingClientRect().right <= rail.getBoundingClientRect().right + 1).toBe(true);
  const close = document.querySelector<HTMLElement>('[data-floe-floating-window-control="close"]') ?? [...document.querySelectorAll<HTMLElement>('button')].find(button => button.getAttribute('aria-label') === 'Close')!;
  const closeBounds = close.getBoundingClientRect();
  expect(closeBounds.right).toBeLessThanOrEqual(width + 1); expect(closeBounds.width).toBeGreaterThan(20);
  expect(rail.getBoundingClientRect().right).toBeLessThan(closeBounds.left);
  const screenshotElement = document.querySelector<HTMLElement>('[data-floe-floating-window-surface]') ?? document.querySelector<HTMLElement>('[role="dialog"]')!;
  await page.screenshot({ element: screenshotElement, path: '__screenshots__/file-preview-tabs-overflow-' + width + '.png' });
  await userEvent.keyboard('{Delete}');
  await expect.poll(() => workspace.entries().length).toBe(8);
  expect(workspace.activeId()).toBe('/workspace/quarterly-report-with-a-long-document-name-7.md');
});
it('preserves the CSV source mode when switching to another file and back', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('report.csv'));
  await expect.element(page.getByRole('button', { name: 'Source', exact: true })).toBeVisible();
  expect(document.querySelector('[data-floe-floating-window-titlebar] [data-redeven-preview-find]')).toBeNull();
  await userEvent.click(page.getByRole('button', { name: 'Source', exact: true }));
  const preview = document.querySelector('[data-spreadsheet-format="csv"]');
  await workspace.openPreview(file('notes.md')); workspace.select('/workspace/report.csv');
  expect(document.querySelector('[data-spreadsheet-format="csv"]')).toBe(preview);
  await expect.element(page.getByRole('button', { name: 'Source', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(transport.read).toHaveBeenCalledTimes(2);
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-spreadsheet-format="csv"] [role="group"] button')!);
  expect(document.querySelector('[data-floe-floating-window-titlebar] [data-redeven-preview-find]')).toBeNull();
});

it('reorders tabs without losing drafts and keeps compact actions beside window controls', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  for (const name of ['first.md', 'second.md', 'third.md']) await workspace.openPreview(file(name));
  workspace.select('/workspace/first.md');
  const first = workspace.active()!; first.controller.beginEditing(); first.controller.updateDraft('Retained while sorting');
  const panel = document.querySelector('[data-preview-document="/workspace/first.md"]');
  const tab = document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')!;
  expect(getComputedStyle(tab).userSelect).toBe('none');
  tab.focus(); await userEvent.keyboard('{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}');
  expect(workspace.entries().map(entry => entry.id)).toEqual(['/workspace/second.md', '/workspace/first.md', '/workspace/third.md']);
  expect(workspace.active()).toBe(first);
  expect(document.querySelector('[data-preview-document="/workspace/first.md"]')).toBe(panel);
  expect(first.controller.draftText()).toBe('Retained while sorting');
  const header = document.querySelector('[data-floe-floating-window-titlebar]')!;
  expect(header.querySelector('[aria-label="Copy path"]')).toBeNull();
  expect(header.querySelector('[aria-label="Download file"]')).toBeNull();
  await expect.element(page.getByRole('button', { name: 'Ask Redi', exact: true })).toBeVisible();
  await userEvent.click(page.getByRole('button', { name: 'More file actions', exact: true }));
  await expect.element(page.getByRole('menuitem', { name: 'Save file', exact: true })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(workspace.open()).toBe(true);
  await page.screenshot({ element: document.querySelector<HTMLElement>('[data-floe-floating-window-surface]')!, path: '__screenshots__/preview-header-polish.png' });
});

it.each(['light', 'dark'] as const)('keeps refined pointer sorting and blank header dragging coherent in %s', async mode => {
  await page.viewport(1280, 1000); const workspace = mount(mode);
  for (const name of ['first.md', 'second.md', 'third.md']) await workspace.openPreview(file(name));
  workspace.select('/workspace/first.md');
  const controller = workspace.activeController(); controller.beginEditing(); controller.updateDraft('Draft survives native pointer sorting');
  const panel = document.querySelector('[data-preview-document="/workspace/first.md"]');
  type Rect = { y: number; x: number; width: number; height: number };
  const result = await (commands as unknown as { inspectPreviewTabMotion(): Promise<{
    during: { phase: string; opacity: string; outline: string; border: string; transform: string };
    initial: Rect; windowDuring: Rect; windowAfterBlank: Rect; windowAfterControl: Rect;
    orderBefore: string[]; orderDuring: string[]; orderCanceled: string[]; orderAfter: string[];
  }> }).inspectPreviewTabMotion();
  expect(result.during).toMatchObject({ phase: 'dragging', opacity: '1', outline: 'none', border: 'rgba(0, 0, 0, 0)' });
  expect(result.during.transform).not.toBe('none');
  expect(result.orderDuring).toEqual(result.orderBefore); expect(result.orderCanceled).toEqual(result.orderBefore);
  expect(result.orderAfter).toEqual(['/workspace/second.md', '/workspace/third.md', '/workspace/first.md']);
  expect(result.windowDuring).toEqual(result.initial);
  expect(result.windowAfterBlank.y - result.initial.y).toBeGreaterThan(20);
  expect(result.windowAfterControl).toEqual(result.windowAfterBlank);
  expect(workspace.open()).toBe(true); expect(workspace.activeController()).toBe(controller);
  expect(controller.draftText()).toBe('Draft survives native pointer sorting');
  expect(document.querySelector('[data-preview-document="/workspace/first.md"]')).toBe(panel);
  expect(String(window.getSelection())).toBe('');
  await page.screenshot({ element: document.querySelector<HTMLElement>('[data-floe-floating-window-surface]')!, path: '__screenshots__/preview-header-motion-' + mode + '.png' });
});

it.each([{ width: 390, mode: 'light' as const }, { width: 1280, mode: 'light' as const }, { width: 390, mode: 'dark' as const }, { width: 1280, mode: 'dark' as const }])('keeps dark HTML paint, reading position and independent state at $width in $mode', async ({ width, mode }) => {
  await page.viewport(width, 900); const workspace = mount(mode);
  transport.read.mockImplementation(async ({ path }: { path: string }) => {
    const bytes = new TextEncoder().encode('<style>html,body{margin:0;background:#0a1018;color:#eee}main{height:2400px;padding:24px}</style><main><h1>' + path + '</h1><input aria-label="Frame draft"></main><script>window.previewBoots=(window.previewBoots||0)+1</script>');
    return { meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } };
  });
  await workspace.openPreview(file('one.html')); await workspace.openPreview(file('two.html'));
  await expect.poll(() => document.querySelectorAll('[data-floe-html-state="ready"]').length).toBe(2);
  const report = await (commands as unknown as { inspectPreviewDocumentContinuity(selector: string, names: string[]): Promise<{ switches: number; whiteSamples: number }> }).inspectPreviewDocumentContinuity('[data-preview-document]', ['one.html', 'two.html']);
  expect(report).toMatchObject({ switches: 16, whiteSamples: 0 });
  expect(transport.read).toHaveBeenCalledTimes(2);
  workspace.reorder(['/workspace/two.html', '/workspace/one.html']);
  workspace.requestClose('/workspace/two.html');
  expect(workspace.activeId()).toBe('/workspace/one.html');
  expect(document.querySelectorAll('iframe')).toHaveLength(1);
});

it('keeps late HTML reads local and makes rapid selection authoritative', async () => {
  await page.viewport(1280, 900); const workspace = mount();
  await workspace.openPreview(file('ready.html'));
  await expect.poll(() => document.querySelector('[data-floe-html-state="ready"]')).toBeTruthy();
  const readyFrame = document.querySelector('iframe');
  let complete!: (value: unknown) => void;
  transport.read.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const pending = workspace.openPreview(file('slow.html'));
  await expect.poll(() => workspace.activeId()).toBe('/workspace/slow.html');
  expect(document.querySelector('[data-preview-document="/workspace/slow.html"] .redeven-html-preview-pending')).toBeTruthy();
  expect(document.querySelector('.redeven-loading-curtain')).toBeNull();
  workspace.select('/workspace/ready.html');
  const bytes = new TextEncoder().encode('<h1>Late document</h1>');
  complete({ meta: { content_len: bytes.length }, channel: { reader: byteReader(bytes), close: vi.fn(), stream: { reset: vi.fn() } } });
  await pending;
  await expect.poll(() => document.querySelectorAll('[data-floe-html-state="ready"]').length).toBe(2);
  expect(workspace.activeId()).toBe('/workspace/ready.html');
  expect(document.querySelector('[data-preview-document="/workspace/ready.html"] iframe')).toBe(readyFrame);
  expect(document.querySelector<HTMLElement>('[data-preview-document="/workspace/slow.html"]')!.inert).toBe(true);
  workspace.select('/workspace/slow.html'); workspace.select('/workspace/ready.html'); workspace.select('/workspace/slow.html');
  expect(workspace.activeId()).toBe('/workspace/slow.html');
  expect(document.querySelectorAll('[data-floe-retained-panel]:not([aria-hidden])')).toHaveLength(1);
  expect(document.querySelector('[data-preview-document="/workspace/slow.html"]')?.getAttribute('aria-hidden')).toBeNull();
  workspace.requestClose('/workspace/slow.html');
  expect(workspace.activeId()).toBe('/workspace/ready.html');
  expect(document.querySelector('iframe')).toBe(readyFrame);
});

it.each([390, 1280])('freezes active-file facts across titlebar, body and tab switches at %i', async width => {
  await page.viewport(width, 900);
  const workspace = mount();
  await workspace.openPreview(file('first.md'));
  await expect.poll(() => document.querySelector('.file-markdown-body p')).toBeTruthy();
  const boundary = document.querySelector<HTMLElement>('[data-floe-geometry-surface="floating-window"], [role="dialog"]')!;
  const title = width === 390 ? boundary.querySelector('button')! : boundary.querySelector('[data-floe-floating-window-titlebar]')!;
  const frozen = workspace.contextSources.captureTarget(title);
  expect(frozen?.value.file?.path).toBe('/workspace/first.md');
  await workspace.openPreview(file('second.md'));
  expect(workspace.contextSources.captureTarget(title)?.value.file?.path).toBe('/workspace/second.md');
  expect(frozen?.value.file?.path).toBe('/workspace/first.md');
  const inactive = document.querySelector('[data-preview-document="/workspace/first.md"] p')!;
  expect(inactive.closest('[inert]')).not.toBeNull();
});
