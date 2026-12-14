import { projectOverviewConnections } from '../../../../tessiven_ui/src/connections';
import '../index.css';
import '../../../../tessiven_ui/src/tessiven.css';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, expect, it, vi } from 'vitest';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { TessivenLibraryCard } from '../../../../tessiven_ui/src/TessivenLibraryCard';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import type { Canvas, TessivenTransport, Version } from '../../../../tessiven_ui/src/types';
import hadoopDocument from './fixtures/tessiven-hadoop.json';
import { projectCanvas } from '../../../../tessiven_ui/src/projection';
import { sharedHostsVersion } from './tessiven-shared-hosts.fixture';

let dispose: (() => void) | undefined;
let host: HTMLDivElement;
afterEach(() => {
  dispose?.();
  host?.remove();
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.removeAttribute('data-floe-theme-features');
  document.documentElement.removeAttribute('style');
});

function applyTheme(preset: (typeof builtInShellThemePresets)[number]): void {
  const root = document.documentElement;
  root.removeAttribute('style');
  root.classList.toggle('dark', preset.mode === 'dark');
  root.classList.toggle('light', preset.mode === 'light');
  root.dataset.floeShellTheme = preset.name;
  root.dataset.floeThemeFeatures = (preset.features ?? []).join(' ');
  for (const [name, value] of Object.entries(preset.semanticTokens ?? {}))
    if (value) root.style.setProperty(name, value);
}

function resolvedThemeColor(token: string): string {
  const probe = document.createElement('span');
  probe.style.cssText = `position:absolute;visibility:hidden;color:var(${token})`;
  host.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

const canvas: Canvas = {
  id: 'commerce', title: 'Commerce / Production',
  description: 'Storefront, order processing, and shared data services.',
  latest_version: 3, archived: false, created_at: 1, updated_at: 1791324000000,
};
const version: Version = {
  canvas_id: canvas.id, number: 3, document_yaml: '', digest: 'fixture',
  created_at: 1, source: 'flower', summary: '',
  document: {
    apiVersion: 'redeven.io/tessiven/v1.0.0', kind: 'ServiceCanvas',
    metadata: { title: canvas.title, description: canvas.description },
    nodes: [
      { id: 'app', name: 'app-01', runtimeRef: 'local:app' },
      { id: 'data', name: 'data-01', runtimeRef: 'local:data' },
    ],
    groups: [{ id: 'cluster', name: 'Data cluster', nodeRefs: ['data'] }],
    services: [
      { id: 'web', name: 'Storefront', kind: 'web' },
      { id: 'api', name: 'Orders API', kind: 'api' },
      { id: 'db', name: 'Orders database', kind: 'database' },
    ],
    instances: [
      { id: 'web-app', serviceRef: 'web', nodeRef: 'app', role: 'standalone' },
      { id: 'api-app', serviceRef: 'api', nodeRef: 'app', role: 'standalone' },
      { id: 'db-data', serviceRef: 'db', nodeRef: 'data', role: 'primary' },
    ],
    resources: [{ id: 'domain', name: 'shop.example.com', kind: 'domain' }],
    relations: [
      { id: 'entry', from: 'domain', to: 'web', kind: 'resolves', evidenceRefs: [] },
      { id: 'orders', from: 'api', to: 'db', kind: 'writes', protocol: 'SQL', evidenceRefs: [] },
    ],
  },
};
const media = commands as unknown as { emulateMediaPreferences: (preferences: { forcedColors?: 'active' | 'none'; reducedMotion?: 'reduce' | 'no-preference' }) => Promise<void> };
const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };

it('previews shared physical hosts inside each logical group with full inventories', async () => {
  await page.viewport(1200,800);
  host = document.createElement('div');
  host.className = 'tessiven';
  host.style.cssText = 'width:340px;height:280px;margin:32px';
  document.body.append(host);
  const saved = sharedHostsVersion();
  const record = { ...canvas, id:saved.canvas_id, title:saved.document.metadata.title };
  dispose = render(() => <TessivenLibraryCard canvas={record} transport={{request:vi.fn(async () => saved)} as unknown as TessivenTransport} t={tessivenText('en-US')} onOpen={vi.fn()} />,host);
  await expect.poll(() => host.querySelectorAll('[data-preview-object]').length).toBe(7);
  for (const id of ['hdfs::node-1','zk::node-1']) {
    expect([...host.querySelectorAll(`[data-preview-object="${id}"] .tessiven-thumbnail-service`)].map(row => row.textContent))
      .toEqual(['NameNode','ZooKeeper']);
  }
  expect(host.querySelector('.tessiven-preview-placeholder')).toBeNull();
  for (const group of host.querySelectorAll('.tessiven-thumbnail-group'))
    expect(getComputedStyle(group).borderTopStyle).toBe('dashed');
  for (const node of host.querySelectorAll('.tessiven-thumbnail-host:not(.tessiven-thumbnail-group)')) {
    const style = getComputedStyle(node);
    expect(style.borderTopStyle).toBe('solid');
    expect(style.borderTopColor).toBe(style.borderRightColor);
    expect(style.borderTopWidth).toBe(style.borderRightWidth);
    expect(getComputedStyle(node.querySelector('.tessiven-thumbnail-header')!).boxShadow).toBe('none');
  }
  expect(host.querySelectorAll('[data-preview-edge]')).toHaveLength(1);
});

it('previews every object and relationship in the saved Hadoop canvas with crowded hints', async () => {
  await page.viewport(1200, 800);
  host = document.createElement('div');
  host.className = 'tessiven';
  host.style.cssText = 'width:340px;height:280px;margin:32px';
  document.body.append(host);
  const saved: Version = { ...version, number: 2, document: hadoopDocument as Version['document'] };
  const record: Canvas = { ...canvas, title: saved.document.metadata.title, latest_version: 2 };
  dispose = render(() => <TessivenLibraryCard canvas={record} transport={{ request: vi.fn(async () => saved) } as unknown as TessivenTransport} t={tessivenText('zh-CN')} onOpen={vi.fn()} />, host);
  await expect.poll(() => host.querySelectorAll('[data-preview-object]').length).toBe(20);
  expect(host.querySelector('.tessiven-preview-placeholder')).toBeNull();
  const projected = projectCanvas(saved.document, new Set(saved.document.presentation?.initiallyExpanded), {});
  expect([...host.querySelectorAll('[data-preview-edge]')].map(edge => edge.getAttribute('data-preview-edge')).sort())
    .toEqual(projectOverviewConnections(projected).edges.map(edge => edge.id).sort());
  await page.screenshot({ element: host, path: '../../.vitest-attachments/redeven-hadoop-thumbnail.png' });
});

it('fits every compact group summary and resource within its preview card', async () => {
  await page.viewport(1200, 800);
  host = document.createElement('div'); host.className = 'tessiven';
  host.style.cssText = 'width:340px;height:280px;margin:32px'; document.body.append(host);
  const saved: Version = { ...version, document: structuredClone(hadoopDocument) as Version['document'] };
  saved.document.presentation!.initiallyExpanded = [];
  const record = { ...canvas, title: saved.document.metadata.title };
  dispose = render(() => <TessivenLibraryCard canvas={record} transport={{ request: vi.fn(async () => saved) } as unknown as TessivenTransport} t={tessivenText('zh-CN')} onOpen={vi.fn()} />, host);
  await expect.poll(() => host.querySelectorAll('[data-preview-object]').length, { timeout: 10000 }).toBe(10);
  for (const card of host.querySelectorAll<HTMLElement>('.tessiven-thumbnail-group, .tessiven-thumbnail-resource')) {
    expect(card.scrollHeight, card.textContent ?? '').toBeLessThanOrEqual(card.clientHeight);
    const bounds = card.getBoundingClientRect();
    for (const text of card.querySelectorAll('strong, small, .tessiven-thumbnail-service')) {
      const rect = text.getBoundingClientRect();
      expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
      expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
    }
  }
  await page.screenshot({ element: host, path: '../../.vitest-attachments/hadoop-overview-thumbnail.png' });
});

it('previews the saved topology with groups and routed relationships under an information overlay', async () => {
  await page.viewport(1200, 800);
  host = document.createElement('div');
  host.className = 'tessiven';
  host.style.cssText = 'width:340px;height:280px;margin:32px';
  document.body.append(host);
  const open = vi.fn();
  const request = vi.fn(async () => version);
  dispose = render(() => <TessivenLibraryCard canvas={canvas} transport={{ request } as unknown as TessivenTransport} t={tessivenText('en-US')} onOpen={open} />, host);
  await expect.poll(() => host.querySelectorAll('[data-preview-object]').length).toBe(3);
  expect(host.querySelector('[data-preview-object="cluster"]')?.textContent).toContain('Orders database');
  expect(host.querySelectorAll('[data-preview-edge]')).toHaveLength(2);
  const button = host.querySelector('button')!;
  const overlay = host.querySelector('.tessiven-card-information')!;
  expect(getComputedStyle(overlay).position).toBe('absolute');
  expect(getComputedStyle(overlay).backdropFilter).toContain('blur(8px)');
  expect(host.querySelectorAll('button, [tabindex]')).toHaveLength(1);
  expect(request).toHaveBeenCalledWith('GET', '/canvases/commerce/versions/3');
  await page.screenshot({ element: host, path: '__screenshots__/tessiven-card-initial.png' });
  expect(builtInShellThemePresets).toHaveLength(29);
  for (const preset of builtInShellThemePresets) {
    applyTheme(preset);
    expect(getComputedStyle(overlay).color, preset.name).toBe(resolvedThemeColor('--foreground'));
    expect(getComputedStyle(host.querySelector('.tessiven-card-meta')!).color, preset.name)
      .toBe(resolvedThemeColor('--muted-foreground'));
    expect(getComputedStyle(overlay).borderRadius, preset.name).toBe('0px');
    await page.screenshot({
      element: host,
      path: `../../.vitest-attachments/tessiven-card-themes/${preset.name}-idle.png`,
    });
  }
  await userEvent.hover(page.elementLocator(button));
  await expect
    .poll(() => getComputedStyle(host.querySelector('.tessiven-card-reveal')!).gridTemplateRows)
    .not.toBe('0px');
  for (const preset of builtInShellThemePresets) {
    applyTheme(preset);
    await page.screenshot({
      element: host,
      path: `../../.vitest-attachments/tessiven-card-themes/${preset.name}-hover.png`,
    });
  }
  await page.screenshot({ element: host, path: '__screenshots__/tessiven-card-hover.png' });
  const initialBounds = button.getBoundingClientRect().toJSON();
  const overlayBounds = overlay.getBoundingClientRect();
  expect(Math.abs(overlayBounds.left - button.getBoundingClientRect().left)).toBeLessThan(1);
  expect(Math.abs(overlayBounds.right - button.getBoundingClientRect().right)).toBeLessThan(1);
  expect(initialBounds.height).toBeGreaterThan(250);
  expect(overlay.getBoundingClientRect().bottom <= overlay.closest('.tessiven-library-card')!.getBoundingClientRect().bottom).toBe(true);
  button.blur();
  await userEvent.keyboard('{Tab}');
  expect(button.matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(host.querySelector('.tessiven-card-reveal')!).gridTemplateRows).not.toBe('0px');
  const focusedBounds = button.getBoundingClientRect();
  expect(focusedBounds.width).toBe(initialBounds.width);
  expect(focusedBounds.height).toBe(initialBounds.height);
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  expect(getComputedStyle(host.querySelector('.tessiven-thumbnail')!).transitionDuration).toBe('0s');
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  await media.emulateMediaPreferences({ forcedColors: 'active' });
  expect(getComputedStyle(overlay).backdropFilter).toBe('none');
  await media.emulateMediaPreferences({ forcedColors: 'none' });
  host.style.margin = '0';
  await page.viewport(360, 780);
  await page.screenshot({ element: host, path: '__screenshots__/tessiven-card-narrow.png' });
  await touch.emulateTouchInput(true);
  try {
    expect(matchMedia('(hover: none)').matches).toBe(true);
    expect(getComputedStyle(host.querySelector('.tessiven-card-reveal')!).gridTemplateRows).not.toBe('0px');
    await page.screenshot({ element: host, path: '__screenshots__/tessiven-card-touch.png' });
  } finally {
    await touch.emulateTouchInput(false);
  }
  await page.elementLocator(button).click();
  expect(open).toHaveBeenCalledOnce();
});

it('distinguishes an empty canvas from an unavailable saved preview', async () => {
  await page.viewport(900, 600);
  host = document.createElement('div');
  host.className = 'tessiven';
  host.style.cssText = 'width:700px;height:300px';
  document.body.append(host);
  const emptyVersion = { ...version, document: { ...version.document, nodes: [], groups: [], services: [], instances: [], resources: [], relations: [] } };
  const emptyCanvas = { ...canvas, id: 'empty', title: 'Empty canvas' };
  const unavailableCanvas = { ...canvas, id: 'unavailable', title: 'Unavailable canvas' };
  const request = vi.fn(async (_method: string, path: string) => {
    if (path.startsWith('/canvases/empty/')) return { ...emptyVersion, canvas_id: 'empty' };
    throw new Error('Preview request failed');
  });
  dispose = render(() => <>
    <TessivenLibraryCard canvas={emptyCanvas} transport={{ request } as unknown as TessivenTransport} t={tessivenText('en-US')} onOpen={() => {}} />
    <TessivenLibraryCard canvas={unavailableCanvas} transport={{ request } as unknown as TessivenTransport} t={tessivenText('en-US')} onOpen={() => {}} />
  </>, host);
  await expect.poll(() => host.querySelectorAll('.tessiven-preview-placeholder').length).toBe(2);
  expect(host.querySelectorAll('.tessiven-preview-placeholder')[0]?.textContent).toBe('Empty canvas');
  expect(host.querySelectorAll('.tessiven-preview-placeholder')[1]?.textContent).toBe('Preview unavailable');
});
