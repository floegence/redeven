import '../../index.css';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { KeepAliveStack } from '@floegence/floe-webapp-core/layout';
import { batch, createSignal } from 'solid-js';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FileBrowserWorkspace } from './FileBrowserWorkspace';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { expectClearTreeSelection } from '../../styles/selectionContrast.test-support';

const cleanups: (() => void)[] = [];
const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); document.body.replaceChildren(); });

it.each([1000, 640, 390])('reveals and focuses the exact current directory without navigating at %ipx', async width => {
  await page.viewport(width === 390 ? 390 : 1280, 750);
  const host = document.createElement('div'); document.body.append(host);
  host.style.cssText = `width:${width}px;height:400px`;
  const [open, setOpen] = createSignal(width !== 390);
  const path = '/workspace/folder-39';
  const [current, setCurrent] = createSignal(path);
  const onNavigate = vi.fn();
  cleanups.push(render(() => <FloeConfigProvider><LayoutProvider><FileBrowserWorkspace mode="files" onModeChange={() => {}}
    files={[{ id: 'workspace', name: 'workspace', path: '/workspace', type: 'folder', children: Array.from({ length: 40 }, (_, index) => ({
      id: String(index), name: 'folder-' + index, path: '/workspace/folder-' + index, type: 'folder' as const,
    })) }]} currentPath={current()} initialPath={path} instanceId="locate-tree" resetKey={0} width={240} open={open()}
    roots={[{ id: 'computer', pathAbs: '/', label: 'Computer', kind: 'computer', permissions: { read: true, write: true } }]}
    onToggleSidebar={() => setOpen(value => !value)} onRootSelect={onNavigate} onNavigate={onNavigate} />
  </LayoutProvider></FloeConfigProvider>, host));
  await paint();
  const locate = host.querySelector<HTMLButtonElement>('[aria-label="Locate current directory"]')!;
  if (width === 1000) {
    host.querySelector<HTMLButtonElement>('[data-tree-row-path="/workspace"]')!.parentElement!.querySelector<HTMLButtonElement>('[aria-expanded]')!.click();
    expect(host.querySelector(`[data-tree-row-path="${path}"]`)).toBeNull();
  }
  onNavigate.mockClear();
  await userEvent.click(locate);
  await expect.poll(() => document.activeElement?.getAttribute('data-tree-row-path')).toBe(path);
  const viewport = host.querySelector<HTMLElement>('[data-testid="file-tree-scroll-region"]')!;
  expect(document.activeElement!.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom + 1);
  expect(onNavigate).not.toHaveBeenCalled();
  if (width === 1000) {
    setCurrent('/'); await paint();
    await userEvent.click(locate);
    await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('Computer');
  }
});

it('keeps the current folder legible without a leading stripe in every theme and forced colors', async () => {
  await page.viewport(1100, 750);
  const host = document.createElement('div'); document.body.append(host);
  host.style.cssText = 'width:900px;height:400px';
  const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: string; forcedColors: string }) => Promise<void> };
  cleanups.push(render(() => <FloeConfigProvider><LayoutProvider><FileBrowserWorkspace mode="files" onModeChange={() => {}}
    files={[{ id: 'docs', path: '/docs', name: 'docs', type: 'folder' }]} currentPath="/docs" initialPath="/docs" resetKey={0} instanceId="theme-tree" />
  </LayoutProvider></FloeConfigProvider>, host));
  const html = document.documentElement;
  try {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'none' });
    const row = host.querySelector<HTMLElement>('[data-tree-row-path="/docs"]')!;
    for (const preset of builtInShellThemePresets) {
      html.dataset.floeShellTheme = preset.name;
      html.classList.toggle('dark', preset.mode === 'dark');
      html.classList.toggle('light', preset.mode === 'light');
      expectClearTreeSelection(row, preset.name);
      expect(getComputedStyle(row.parentElement!).transitionDuration).toBe('0s');
    }
    await media.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    expectClearTreeSelection(row, 'forced colors');
  } finally {
    delete html.dataset.floeShellTheme; html.classList.remove('dark', 'light');
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' });
  }
});

it('keeps tree typography stable and reveals a destination once across cache revalidation', async () => {
  await page.viewport(1280, 850);
  const host = document.createElement('div'); document.body.append(host);
  const tree: FileItem[] = [{ id: '/workspace', name: 'workspace', path: '/workspace', type: 'folder',
    children: Array.from({ length: 40 }, (_, index) => ({ id: '/workspace/folder-' + index, name: 'folder-' + index, path: '/workspace/folder-' + index, type: 'folder' })) }];
  const [files, setFiles] = createSignal(tree);
  const [path, setPath] = createSignal('/workspace');
  const [pending, setPending] = createSignal('');
  cleanups.push(render(() => <FloeConfigProvider><LayoutProvider><div style={{ width: '1000px', height: '560px' }}>
    <FileBrowserWorkspace mode="files" onModeChange={() => {}} files={files()} currentPath={path()}
      initialPath="/workspace" pendingNavigationPath={pending()} instanceId="stable-tree-navigation" resetKey={0} width={240} open />
  </div></LayoutProvider></FloeConfigProvider>, host));
  await paint();
  host.querySelector<HTMLButtonElement>('[data-tree-row-path="/workspace"]')!.parentElement!.querySelector<HTMLButtonElement>('[aria-expanded="false"]')?.click();
  await paint();
  const row = host.querySelector<HTMLElement>('[data-tree-row-path="/workspace/folder-30"]')!;
  const weight = getComputedStyle(row).fontWeight;
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
  try {
    batch(() => { setPath('/workspace/folder-30'); setPending('/workspace/folder-30'); });
    await paint();
    expect(getComputedStyle(row).fontWeight).toBe(weight);
    expect(getComputedStyle(row.parentElement!).transitionDuration).toBe('0s');
    expect(scroll).toHaveBeenCalledTimes(1);
    const viewport = host.querySelector<HTMLElement>('[data-testid="file-tree-scroll-region"]')!;
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom);
    viewport.scrollTop = 0;
    setFiles(structuredClone(tree));
    await paint();
    setPending('');
    await paint();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(viewport.scrollTop).toBe(0);
  } finally { scroll.mockRestore(); }
});

describe('Files Activity navigation continuity', () => {
  it.each([1000, 640])('keeps root navigation free of permission controls at %s px', async (width) => {
    await page.viewport(1280, 850);
    const host = document.createElement('div');
    host.style.cssText = `width:${width}px;height:600px`;
    document.body.append(host);
    const onRootSelect = vi.fn();
    cleanups.push(render(() => <FloeConfigProvider config={{ layout: { mobileQuery: 'not all' } }}><LayoutProvider>
      <FileBrowserWorkspace mode="files" onModeChange={() => {}} files={[]}
        roots={[
          { id: 'home', pathAbs: '/workspace', label: 'Home', kind: 'home', permissions: { read: true, write: true }, system: true },
          { id: 'computer', pathAbs: '/', label: 'Computer', kind: 'computer', permissions: { read: true, write: true }, system: true },
          { id: 'shared', pathAbs: '/shared', label: 'Shared', kind: 'custom', permissions: { read: true, write: false } },
        ]}
        currentPath="/workspace" initialPath="/workspace" instanceId="root-navigation" resetKey={0} width={240} open onRootSelect={onRootSelect} />
    </LayoutProvider></FloeConfigProvider>, host));
    await paint();
    await expect.poll(() => host.querySelector('[data-browser-sidebar-presentation]')?.getAttribute('data-browser-sidebar-presentation'))
      .toBe(width === 1000 ? 'inline' : 'overlay');
    if (width === 640) {
      await userEvent.click(host.querySelector<HTMLButtonElement>('button[aria-label="Toggle browser sidebar"]')!);
      await expect.poll(() => host.querySelector('[data-floe-drawer-side="left"]')).toBeTruthy();
    }
    const sidebar = host.querySelector<HTMLElement>('aside')!;
    const modeSwitch = host.querySelector<HTMLElement>('[data-browser-mode-switch]')!;
    expect(modeSwitch.getBoundingClientRect().top - host.getBoundingClientRect().top).toBeLessThanOrEqual(10);
    expect(Array.from(sidebar.querySelectorAll('span')).filter(element =>
      element.textContent === 'Files' && element.checkVisibility({ visibilityProperty: true }),
    )).toHaveLength(width === 1000 ? 1 : 0);
    expect(host.querySelector('[data-filesystem-root-write-toggle]')).toBeNull();
    for (const [id, mode, path] of [['home', 'RW', '/workspace'], ['computer', 'RW', '/'], ['shared', 'RO', '/shared']]) {
      const row = host.querySelector<HTMLElement>(`[data-filesystem-root-id="${id}"]`)!;
      expect(row.checkVisibility({ visibilityProperty: true })).toBe(true);
      expect(row.querySelectorAll('button')).toHaveLength(1);
      expect(row.querySelector('[data-filesystem-root-write-badge]')?.textContent).toBe(mode);
      const button = row.querySelector('button')!;
      expect(getComputedStyle(button).cursor).toBe('pointer');
      await userEvent.click(button);
      expect(onRootSelect).toHaveBeenLastCalledWith(path);
    }
  });

  it.each(['Grid', 'List'])('leaves %s content blank until the first directory arrives without shifting workspace chrome', async mode => {
    const host = document.createElement('div');
    document.body.append(host);
    const [initializing, setInitializing] = createSignal(true);
    const [files, setFiles] = createSignal<FileItem[]>([]);
    cleanups.push(render(() => <FloeConfigProvider><LayoutProvider>
      <div style={{ width: '1100px', height: '560px' }}>
        <FileBrowserWorkspace mode="files" onModeChange={() => {}} files={files()} currentPath="/workspace" initialPath="/workspace"
          roots={[{ id: 'home', pathAbs: '/', label: 'Home', kind: 'home', permissions: { read: true, write: true }, system: true }]}
          instanceId="file-geometry" resetKey={0} width={240} open initializing={initializing()} />
      </div>
    </LayoutProvider></FloeConfigProvider>, host));
    await paint();
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === mode)!.click();
    await paint();
    expect(host.textContent).not.toContain('Loading files...');
    expect(host.querySelector('[data-file-browser-placeholder], [data-file-tree-skeleton], [data-file-path-skeleton], .floe-skeleton')).toBeNull();
    const content = host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!;
    const tree = host.querySelector<HTMLElement>('[data-testid="file-tree-scroll-region"]')!;
    expect(content.textContent).toBe('');
    expect(content.children).toHaveLength(0);
    expect(tree.children).toHaveLength(0);
    expect(host.querySelector('nav[aria-label="Breadcrumb"]')).toBeNull();
    expect(host.querySelector('[data-file-browser-status-bar]')!.checkVisibility({ visibilityProperty: true })).toBe(false);
    const geometry = () => [content, tree, host.querySelector('[data-toolbar-layout]')!, host.querySelector('[data-file-browser-status-bar]')!]
      .map(element => element.getBoundingClientRect().toJSON());
    const before = geometry();
    batch(() => {
      setFiles([{ id: '/workspace', name: 'workspace', path: '/workspace', type: 'folder', children: [{ id: 'alpha', name: 'alpha.txt', path: '/workspace/alpha.txt', type: 'file', size: 2048, modifiedAt: new Date(0) }] }]);
      setInitializing(false);
    });
    await paint();
    expect(host.querySelector('[data-file-browser-item-id="alpha"]')).not.toBeNull();
    expect(host.querySelector('[data-tree-row-path="/workspace"]')).not.toBeNull();
    expect(host.querySelector('[data-file-browser-status-bar]')!.checkVisibility({ visibilityProperty: true })).toBe(true);
    expect(geometry()).toEqual(before);

  });

  it('keeps the real workspace chrome while waiting for the first directory and only then shows an empty result', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const [initializing, setInitializing] = createSignal(true);
    const pending = { get initializing() { return initializing(); } };
    cleanups.push(render(() => <FloeConfigProvider><LayoutProvider>
      <div style={{ width: '1000px', height: '560px' }}>
        <FileBrowserWorkspace mode="files" onModeChange={() => {}} files={[]} currentPath="" initialPath=""
          instanceId="pending-files" resetKey={0} width={240} open {...pending} />
      </div>
    </LayoutProvider></FloeConfigProvider>, host));
    await paint();
    expect(host.textContent).not.toContain('This folder is empty');
    expect(host.textContent).not.toContain('No folders in this location');
    expect(host.querySelector('nav[aria-label="Breadcrumb"]')).toBeNull();
    const toolbar = host.querySelector('[data-toolbar-layout]');
    const input = host.querySelector('input');
    const workspace = host.querySelector('[data-browser-workspace]');
    const bounds = workspace!.getBoundingClientRect().toJSON();
    expect(host.querySelector('[data-file-browser-initial-loading]')).toBeTruthy();
    setInitializing(false);
    await paint();
    expect(host.textContent).toContain('This folder is empty');
    expect(host.querySelector('[data-file-browser-initial-loading]')).toBeNull();
    expect(host.querySelector('[data-toolbar-layout]')).toBe(toolbar);
    expect(host.querySelector('input')).toBe(input);
    expect(workspace!.getBoundingClientRect().toJSON()).toEqual(bounds);
  });

  it.each(['Grid', 'List'])('retains the narrow toolbar, scroll and virtual rows in %s', async (mode) => {
    const host = document.createElement('div');
    document.body.append(host);
    const [selected, setSelected] = createSignal('files');
    const files = Array.from({ length: 480 }, (_, index) => ({
      id: `file-${index}`, name: `file-${String(index).padStart(3, '0')}.txt`,
      path: `/file-${index}.txt`, type: 'file' as const,
    }));
    cleanups.push(render(() => <FloeConfigProvider><LayoutProvider>
      <div style={{ width: '600px', height: '560px' }}>
        <KeepAliveStack activeId={selected()} activationMode="after-paint" class="h-full" views={[
          { id: 'files', render: () => <FileBrowserWorkspace mode="files" onModeChange={() => {}}
            files={files} currentPath="/" initialPath="/" instanceId="navigation-files"
            resetKey={0} open={false} /> },
          { id: 'other', render: () => <input aria-label="Other page draft" /> },
        ]} />
      </div>
    </LayoutProvider></FloeConfigProvider>, host));
    await paint();
    Array.from(host.querySelectorAll('button')).find((button) => button.textContent === mode)!.click();
    await paint();
    const toolbar = host.querySelector<HTMLElement>('[data-toolbar-layout]')!;
    expect(toolbar.dataset.toolbarLayout).toBe('stacked');
    const content = host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!;
    const viewport = [...content.querySelectorAll<HTMLElement>('*')].find((element) => element.scrollHeight > element.clientHeight && getComputedStyle(element).overflowY === 'auto')!;
    expect(viewport).toBeTruthy();
    viewport.scrollTop = 1600;
    viewport.dispatchEvent(new Event('scroll'));
    await paint();
    const itemIds = () => [...content.querySelectorAll<HTMLElement>('[data-file-browser-item-id]')].map((element) => element.dataset.fileBrowserItemId);
    const before = { scroll: viewport.scrollTop, items: itemIds() };
    expect(before.scroll).toBe(1600);
    expect(before.items[0]).not.toBe('file-0');

    setSelected('other');
    await paint();
    expect(toolbar.dataset.toolbarLayout).toBe('stacked');
    expect(itemIds()).toEqual(before.items);
    setSelected('files');
    await paint();
    expect(host.querySelector('[data-toolbar-layout]')).toBe(toolbar);
    expect({ scroll: viewport.scrollTop, items: itemIds() }).toEqual(before);

    setSelected('other');
    host.firstElementChild!.setAttribute('style', 'width: 1000px; height: 560px');
    await paint();
    setSelected('files');
    await vi.waitFor(() => expect(toolbar.dataset.toolbarLayout).toBe('inline'));
  });
});


it('keeps the persistent mode switch and mobile dismissal without shifting file content', async () => {
  await page.viewport(390, 850);
  const host = document.createElement('div');
  host.style.cssText = 'width:390px;height:600px';
  document.body.append(host);
  const [open, setOpen] = createSignal(true);
  cleanups.push(render(() => <FloeConfigProvider config={{ layout: { mobileQuery: 'all' } }}><LayoutProvider>
    <FileBrowserWorkspace mode="files" onModeChange={() => {}} files={[]}
      currentPath="/" initialPath="/" instanceId="mobile-sidebar-header" resetKey={0}
      open={open()} onClose={() => setOpen(false)} />
  </LayoutProvider></FloeConfigProvider>, host));
  await paint();
  const sidebar = host.querySelector<HTMLElement>('aside')!;
  const modeSwitch = host.querySelector<HTMLElement>('[data-browser-mode-switch]')!;
  const close = sidebar.querySelector<HTMLButtonElement>('button[aria-label="Close sidebar"]')!;
  expect(close).toBeTruthy();
  const switchBounds = modeSwitch.getBoundingClientRect();
  expect(switchBounds.top - host.getBoundingClientRect().top).toBeLessThanOrEqual(10);
  expect(modeSwitch.closest('[data-browser-persistent-mode]')).not.toBeNull();
  const content = host.querySelector<HTMLElement>('[data-testid="file-browser-content-scroll-region"]')!;
  const before = content.getBoundingClientRect().toJSON();
  await userEvent.click(close);
  await expect.poll(() => open()).toBe(false);
  await expect.poll(() => sidebar.checkVisibility({ visibilityProperty: true })).toBe(false);
  expect(content.getBoundingClientRect().toJSON()).toEqual(before);
});

describe('Files desktop adaptive navigation', () => {
  it('temporarily moves the existing directory tree into a left drawer without replacing file content', async () => {
    await page.viewport(1280, 850);
    const host = document.createElement('div');
    host.style.cssText = 'width:1000px;height:600px';
    document.body.append(host);
    cleanups.push(render(() => <FloeConfigProvider config={{ layout: { mobileQuery: 'not all' } }}><LayoutProvider>
      <FileBrowserWorkspace mode="files" onModeChange={() => {}} files={[{ id: '/workspace', name: 'workspace', path: '/workspace', type: 'folder',
        children: Array.from({ length: 80 }, (_, index) => ({ id: `folder-${index}`, name: `folder-${index}`, path: `/workspace/folder-${index}`, type: 'folder' as const, children: [] })) }]}
        roots={[{ id: 'home', pathAbs: '/workspace', label: 'Workspace', kind: 'home', permissions: { read: true, write: true }, system: true }]}
        currentPath="/workspace" initialPath="/workspace" instanceId="adaptive-files" resetKey={0} width={240} open />
    </LayoutProvider></FloeConfigProvider>, host));
    await paint();
    const tree = host.querySelector<HTMLElement>('[data-testid="file-tree-scroll-region"]')!;
    const expand = tree.querySelector<HTMLButtonElement>('[data-tree-row-path="/workspace"]')!.parentElement!.querySelector<HTMLButtonElement>('[aria-expanded="false"]');
    if (expand) await userEvent.click(expand);
    await expect.poll(() => tree.querySelectorAll('[data-tree-row-path]').length).toBe(81);
    tree.scrollTop = 280;
    expect(tree.scrollTop).toBe(280);
    const content = host.querySelector('[data-testid="file-browser-content-scroll-region"]');
    const filter = host.querySelector<HTMLInputElement>('input[aria-label="Filter files..."]') ?? host.querySelector<HTMLInputElement>('input')!;
    await userEvent.fill(filter, 'retained filter');
    host.style.width = '640px';
    await expect.poll(() => host.querySelector('[data-browser-sidebar-presentation]')?.getAttribute('data-browser-sidebar-presentation')).toBe('overlay');
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Toggle browser sidebar"]')!;
    expect(trigger).toBeTruthy();
    await userEvent.click(trigger);
    await expect.poll(() => host.querySelector('[data-floe-drawer-side="left"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="file-tree-scroll-region"]')).toBe(tree);
    expect(document.activeElement).not.toBe(filter);
    expect(tree.scrollTop).toBe(280);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.activeElement).toBe(trigger);
    await userEvent.click(trigger);
    await expect.poll(() => host.querySelector('[data-floe-drawer-side="left"]')).toBeTruthy();
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-dialog-backdrop]')!);
    await expect.poll(() => host.querySelector('[data-floe-drawer-side="left"]')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(trigger);
    host.style.width = '1000px';
    await expect.poll(() => host.querySelector('[data-browser-sidebar-presentation]')?.getAttribute('data-browser-sidebar-presentation')).toBe('inline');
    expect(host.querySelector('[data-testid="file-tree-scroll-region"]')).toBe(tree);
    expect(host.querySelector('[data-testid="file-browser-content-scroll-region"]')).toBe(content);
    expect(filter.value).toBe('retained filter');
    expect(tree.scrollTop).toBe(280);
  });
});

it('scrolls deep folder names horizontally without moving the Files/Git tabs', async () => {
  await page.viewport(1280, 850);
  const host = document.createElement('div'); document.body.append(host);
  const longName = 'very-long-directory-name-'.repeat(18);
  const path = `/workspace/${longName}`;
  const files: FileItem[] = [{ id: '/workspace', name: 'workspace', path: '/workspace', type: 'folder', children: [{ id: path, name: longName, path, type: 'folder' }] }];
  cleanups.push(render(() => <FloeConfigProvider><LayoutProvider><div style={{ width: '1000px', height: '560px' }}>
    <FileBrowserWorkspace mode="files" onModeChange={() => {}} files={files} currentPath={path} initialPath={path} instanceId="horizontal-tree" resetKey={0} width={280} open />
  </div></LayoutProvider></FloeConfigProvider>, host));
  await paint();
  const viewport = host.querySelector<HTMLElement>('[data-testid="file-tree-scroll-region"]')!;
  const tabs = host.querySelector<HTMLElement>('[data-browser-mode-switch]')!;
  const before = tabs.getBoundingClientRect();
  expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth);
  viewport.scrollLeft = 200; await paint();
  expect(viewport.scrollLeft).toBe(200);
  expect(tabs.getBoundingClientRect().x).toBe(before.x);
  expect(tabs.getBoundingClientRect().width).toBe(before.width);
  expect(host.scrollWidth).toBe(host.clientWidth);
  expect(host.querySelector('[aria-label="Scroll file tree horizontally"]')).not.toBeNull();
});
