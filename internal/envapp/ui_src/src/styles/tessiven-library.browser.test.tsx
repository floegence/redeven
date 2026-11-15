import '../index.css';
import '../ui/flower-feature.css';
import { CanvasFlowerTestSurface, canvasFlowerAdapter } from './tessiven-flower.test-support';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { TessivenIcon } from '../../../../tessiven_ui/src/TessivenIcon';
import { TessivenPage } from '../../../../tessiven_ui/src/TessivenPage';
import { TessivenResourceDialog } from '../../../../tessiven_ui/src/TessivenResourceDialog';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createI18nHelpers } from '../ui/i18n/createI18n';
import { loadEnvAppDictionary, type EnvAppTranslationKey } from '../ui/i18n/locales';
import type {
  Canvas,
  Version,
  TessivenTransport,
} from '../../../../tessiven_ui/src/types';
beforeEach(async () => { await new Promise<void>((resolve, reject) => { const request = indexedDB.deleteDatabase('redeven-flower-transport'); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error); }); });
let dispose: (() => void) | undefined;
let host: HTMLDivElement;
afterEach(() => {
  dispose?.();
  host?.remove();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.classList.remove('dark', 'light');
});

const canvas: Canvas = {
  id: 'commerce',
  title: 'Commerce / Current',
  description: '',
  latest_version: 2,
  archived: false,
  created_at: 1,
  updated_at: 2,
};
const version = (number: number): Version => ({
  canvas_id: 'commerce',
  number,
  document_yaml:
    'apiVersion: redeven.io/tessiven/v1.0.0\nkind: ServiceCanvas\nmetadata: {title: Commerce}\n',
  document: {
    apiVersion: 'redeven.io/tessiven/v1.0.0',
    kind: 'ServiceCanvas',
    metadata: { title: 'Commerce' },
  },
  digest: 'fixture',
  created_at: 1,
  source: 'flower',
  summary: 'Observed commerce',
});
function createHost() {
  host = document.createElement('div');
  host.style.cssText = 'width:1100px;height:700px';
  document.body.append(host);
}

it('waits for the host transport before opening a deep link and retains the selected version on reconnect', async () => {
  createHost();
  const [ready, setReady] = createSignal(false);
  const request = vi.fn(async (_method: string, path: string) => {
    if (!ready()) throw new Error('Env session HTTP is unavailable');
    if (path.startsWith('/canvases?')) return { canvases: [canvas] };
    if (path.endsWith('/flower-threads')) return { threads: [] };
    if (path === '/canvases/commerce') return canvas;
    return version(Number(path.split('/').at(-1)) || 2);
  });
  const subscribe = vi.fn(() => () => {});
  dispose = render(() => <TessivenPage t={tessivenText('en-US')} canWrite ready={ready()}
    transport={{ request, subscribe } as unknown as TessivenTransport}
    openRequest={{ canvasID: 'commerce', version: 1, nonce: 1 }}
    renderFlower={() => <div />} onOpenService={() => {}} />, host);
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(request).not.toHaveBeenCalled();
  expect(subscribe).not.toHaveBeenCalled();
  setReady(true);
  await expect.element(page.getByRole('heading', { name: 'Commerce', exact: true })).toBeVisible();
  expect(host.textContent).not.toContain('Env session HTTP is unavailable');
  await page.getByRole('button', { name: 'Open latest version', exact: true }).click();
  await expect.poll(() => host.querySelector('.tessiven-version-link')?.textContent).toContain('2');
  setReady(false);
  await new Promise(resolve => setTimeout(resolve, 0));
  setReady(true);
  await expect.poll(() => subscribe.mock.calls.length).toBe(2);
  expect(host.querySelector('.tessiven-version-link')?.textContent).toContain('2');
  expect(request.mock.calls.filter(([, path]) => path === '/canvases/commerce/versions/1')).toHaveLength(1);
});

it('marks the standalone canvas toolbar as the native titlebar drag surface', async () => {
  createHost();
  const transport = {
    request: vi.fn(async () => ({ canvases: [] })),
    subscribe: () => () => {},
  } as unknown as TessivenTransport;
  dispose = render(
    () => (
      <TessivenPage
        t={tessivenText('en-US')}
        canWrite
        standalone
        transport={transport}
        renderFlower={() => <div />}
        onOpenService={() => {}}
      />
    ),
    host,
  );
  const toolbar = host.querySelector('.tessiven-toolbar');
  expect(toolbar?.getAttribute('data-redeven-desktop-titlebar-drag-region')).toBe('true');
  expect(toolbar?.getAttribute('data-redeven-desktop-window-titlebar')).toBe('true');
  expect(toolbar?.getAttribute('data-redeven-desktop-window-titlebar-content')).toBe('true');
  expect(toolbar?.classList.contains('redeven-resource-header')).toBe(true);
  expect(toolbar?.classList.contains('tessiven-toolbar--standalone')).toBe(true);
});

it.each(['en-US', 'zh-CN', 'zh-TW'] as const)('keeps %s prompt examples readable above the editable composer', async (locale) => {
  await page.viewport(1200, 800);
  createHost();
  const t = tessivenText(locale);
  const helpers = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const copy = createLocalizedFlowerSurfaceCopy({ locale,
    t: (key, params) => helpers.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => helpers.tn(key as EnvAppTranslationKey, count, params),
  });
  const request = vi.fn(async (_method: string, path: string) => {
    if (path.startsWith('/canvases?')) return { canvases: [canvas] };
    if (path.endsWith('/flower-threads')) return { threads: [] };
    if (path === '/canvases/commerce') return canvas;
    return version(2);
  });
  const launchTurn = vi.fn(canvasFlowerAdapter().launchTurn);
  const adapter = { ...canvasFlowerAdapter(), launchTurn,
    getWorkingDirectoryPathContext: async () => ({ agentHomePathAbs: '/home/alice', homePathAbs: '/home/alice', defaultRootId: 'home', roots: [
      { id: 'home', label: 'Home', pathAbs: '/home/alice', kind: 'home', permissions: { read: true, write: true } },
      { id: 'root', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: true } },
    ] }),
    listWorkingDirectoryEntries: async () => [{ name: 'commerce', path: '/home/alice/commerce', isDirectory: true }, { name: 'analytics', path: '/home/alice/analytics', isDirectory: true }],
  };
  dispose = render(() => <FloeProvider config={{ storage: { enabled: false } }}>
    <TessivenPage t={t} canWrite locale={locale}
      transport={{ request, subscribe: () => () => {} } as unknown as TessivenTransport}
      openRequest={{ canvasID: canvas.id, nonce: 1 }}
      renderFlower={surface => <CanvasFlowerTestSurface {...surface} adapter={adapter} copy={copy} />}
      onOpenService={() => {}} />
  </FloeProvider>, host);
  await expect.element(page.getByRole('group', { name: t('promptExamples'), exact: true })).toBeVisible();
  await expect.element(page.getByRole('textbox')).toHaveAttribute('placeholder', t('emptyCanvasPlaceholder'));
  const welcome = host.querySelector<HTMLElement>('.tessiven-canvas-welcome')!;
  const composer = host.querySelector<HTMLElement>('.tessiven-flower-composer--initial')!;
  for (const [width, height] of [[1100, 700], [390, 760], [390, 420]]) {
    await page.viewport(width, height);
    host.style.cssText = `width:${width}px;height:${height}px`;
    await page.getByRole('textbox').fill('');
    welcome.scrollTop = 0;
    await expect.poll(() => welcome.getBoundingClientRect().bottom).toBeLessThan(composer.getBoundingClientRect().top);
    expect(welcome.scrollWidth).toBeLessThanOrEqual(welcome.clientWidth);
    await expect.element(page.getByRole('button', { name: t('referenceDirectory'), exact: true })).toBeEnabled();
    expect(composer.scrollWidth).toBeLessThanOrEqual(composer.clientWidth);
    for (const preset of builtInShellThemePresets.filter(preset => ['porcelain-light', 'porcelain-dark'].includes(preset.name))) {
      document.documentElement.removeAttribute('style');
      document.documentElement.setAttribute('data-floe-shell-theme', preset.name);
      document.documentElement.classList.toggle('dark', preset.mode === 'dark');
      for (const [name, value] of Object.entries(preset.semanticTokens ?? {}))
        if (value) document.documentElement.style.setProperty(name, value);
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
      if (height !== 420) await page.screenshot({ element: host, path: `__screenshots__/tessiven-prompt-examples-${locale}-${width}-${preset.mode}.png` });
    }
    if (locale === 'zh-CN' && height !== 420) {
      await page.getByRole('button', { name: t('referenceDirectory'), exact: true }).click();
      const picker = page.getByRole('dialog', { name: t('referenceDirectory'), exact: true });
      await expect.element(picker).toBeVisible();
      await expect.element(page.getByRole('button', { name: t('addDirectoryReference'), exact: true })).toBeEnabled();
      await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
      await page.screenshot({ path: `__screenshots__/tessiven-directory-picker-${width}.png` });
      await page.getByRole('button', { name: copy.filesystemPicker.cancel, exact: true }).click();
    }
    for (const key of ['commerce', 'saas', 'connectedServices']) {
      const prompt = page.getByRole('button', { name: t(`${key}Suggestion`), exact: true });
      await prompt.click();
      await expect.element(page.getByRole('textbox')).toHaveValue(t(`${key}Prompt`));
      expect(t(`${key}Prompt`)).toContain('Tessiven');
      expect(t(`${key}Prompt`)).not.toBe(t(`${key}Suggestion`));
      await expect.element(page.getByRole('textbox')).toHaveFocus();
      await expect.poll(() => welcome.getBoundingClientRect().bottom < composer.getBoundingClientRect().top).toBe(true);
      expect(welcome.scrollWidth).toBeLessThanOrEqual(welcome.clientWidth);
      const button = prompt.element() as HTMLButtonElement;
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
      if (locale === 'zh-CN' && key === 'commerce' && height !== 420) {
        await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
        await page.screenshot({ path: `__screenshots__/tessiven-expanded-prompt-${width}.png` });
      }
    }
    expect(launchTurn).not.toHaveBeenCalled();
    expect(request.mock.calls.every(([method]) => method === 'GET')).toBe(true);
  }
});

it('creates on submission, delegates edits to Flower, and follows current versions without changing history', async () => {
  let readPage = (): Readonly<Record<string, unknown>> => ({});
  await page.viewport(1200, 800);
  createHost();
  let admitTurn = () => {};
  const admission = new Promise<void>(resolve => { admitTurn = resolve; });
  const base = canvasFlowerAdapter();
  const ask = vi.fn(async (...args: Parameters<typeof base.launchTurn>) => {
    await admission;
    return base.launchTurn(...args);
  });
  let current = { ...canvas };
  let changed: () => void = () => {};
  const request = vi.fn(async (method: string, path: string) => {
    if (path.endsWith('/flower-threads')) return { threads: [] };
      if (path.startsWith('/canvases?')) return { canvases: [current] };
    if (path === '/canvases' && method === 'POST')
      return {
        canvas: { ...canvas, title: 'Untitled canvas', latest_version: 1 },
        version: {
          ...version(1),
          source: 'created',
          document: {
            ...version(1).document,
            metadata: { title: 'Untitled canvas' },
          },
        },
      };
    if (path === '/canvases/commerce') return current;
    if (path === '/canvases/commerce/flower-thread' && method === 'POST') return current;
    if (path.startsWith('/canvases/commerce/versions/')) {
      const number = path.endsWith('/latest')
        ? current.latest_version
        : Number(path.split('/').at(-1));
      return {
        ...version(number),
        document: {
          ...version(number).document,
          metadata: { title: `Commerce v${number}` },
          ...(number >= 2
            ? {
                nodes: [
                  {
                    id: 'new-runtime',
                    name: 'Mapped Runtime',
                    runtimeRef: 'local:local',
                  },
                ],
                presentation: {
                  positions: [{ objectRef: 'new-runtime', x: 5000, y: 3000 }],
                },
              }
            : {}),
        },
      };
    }
    throw new Error(`Unexpected path ${path}`);
  });
  const transport = {
    request,
    subscribe: (notify: () => void) => {
      changed = notify;
      return () => {};
    },
  } as TessivenTransport;
  const flowerAdapter = { ...canvasFlowerAdapter(), launchTurn: ask };
  dispose = render(
    () => (
      <FloeProvider config={{ storage: { enabled: false } }}><TessivenPage
        t={tessivenText('en-US')}
        canWrite
        transport={transport}
        renderFlower={surface => <CanvasFlowerTestSurface {...surface} adapter={flowerAdapter} />}
        registerPageContext={read => { readPage = read; }}
        onOpenService={() => {}}
      /></FloeProvider>
    ),
    host,
  );
  await expect
    .element(page.getByRole('button', { name: 'New canvas', exact: true }))
    .toBeVisible();
  vi.stubGlobal('crypto', {
    getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto),
  });
  await page.getByRole('button', { name: 'New canvas', exact: true }).click();
  await expect
    .element(
      page.getByRole('heading', { name: 'Untitled canvas', exact: true }),
    )
    .toBeVisible();
  expect(document.querySelector('.tessiven-dialog')).toBeNull();
  expect(readPage().canvas_id).toBeUndefined();
  expect(readPage().version).toBeUndefined();
  expect(readPage()).not.toHaveProperty('document');
  expect(
    request.mock.calls.filter(([method]) => method === 'POST'),
  ).toHaveLength(0);
  const examples = page.getByRole('group', { name: 'Prompt examples', exact: true });
  await expect.element(examples).toBeVisible();
  const prompts = [...host.querySelectorAll<HTMLButtonElement>('.tessiven-prompt-examples button')];
  expect(prompts).toHaveLength(3);
  const t = tessivenText('en-US');
  for (const key of ['commerce', 'saas', 'connectedServices']) {
    const prompt = page.getByRole('button', { name: t(`${key}Suggestion`), exact: true }).element() as HTMLButtonElement;
    prompt.focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('textbox')).toHaveValue(t(`${key}Prompt`));
    await expect.element(page.getByRole('textbox')).toHaveFocus();
    expect(ask).not.toHaveBeenCalled();
    expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(0);
  }
  const editedPrompt = 'Draw a reference architecture with a web app and an API.';
  await page.getByRole('textbox').fill(editedPrompt);
  expect(ask).not.toHaveBeenCalled();
  await page
    .getByRole('button', { name: 'Send', exact: true })
    .click();
  await expect.poll(() => ask.mock.calls.length).toBe(1);
  expect(ask.mock.calls[0]![0].prompt).toBe(editedPrompt);
  expect(request.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(1);
  expect(readPage()).toMatchObject({ canvas_id: 'commerce', version: 1 });
  await expect.element(examples).not.toBeInTheDocument();
  expect(host.querySelector('.tessiven-canvas-welcome')).toBeNull();
  expect(host.querySelector('.tessiven-canvas')).not.toBeNull();
  admitTurn();
  expect(ask.mock.calls.at(-1)?.[0].context_action).toMatchObject({
    context: [
      {
        kind: 'tessiven_selection',
        canvas_id: 'commerce',
        version_id: 1,
        object_refs: [],
      },
    ],
  });
  await page.getByRole('button', { name: 'Hide replies', exact: true }).click();
  changed();
  await expect
    .element(page.getByRole('heading', { name: 'Commerce v2', exact: true }))
    .toBeVisible();
  await expect
    .poll(() => {
      const card = host
        .querySelector('.tessiven-node')
        ?.getBoundingClientRect();
      const viewport = host
        .querySelector('.tessiven-canvas')
        ?.getBoundingClientRect();
      return (
        !!card &&
        !!viewport &&
        card.left >= viewport.left &&
        card.right <= viewport.right &&
        card.top >= viewport.top &&
        card.bottom <= viewport.bottom
      );
    })
    .toBe(true);
  await page
    .getByRole('button', { name: 'Canvas actions', exact: true })
    .first()
    .click();
  await page
    .getByRole('menuitem', { name: 'View document', exact: true })
    .click();
  await expect.element(page.getByRole('dialog', { name: 'View document' })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Find in document' })).toBeEnabled();
  expect(document.querySelector('.tessiven-document-editor .view-lines')).toBeTruthy();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  dispose();
  dispose = render(
    () => (
      <FloeProvider config={{ storage: { enabled: false } }}><TessivenPage
        t={tessivenText('en-US')}
        canWrite
        transport={transport}
        renderFlower={surface => <CanvasFlowerTestSurface {...surface} adapter={flowerAdapter} />}
        onOpenService={() => {}}
        openRequest={{ canvasID: 'commerce', version: 1, nonce: 1 }}
      /></FloeProvider>
    ),
    host,
  );
  await expect
    .element(page.getByRole('heading', { name: 'Commerce v1', exact: true }))
    .toBeVisible();
  current = { ...current, latest_version: 3 };
  changed();
  await expect
    .poll(
      () =>
        request.mock.calls.filter(([, path]) => path === '/canvases/commerce')
          .length,
    )
    .toBeGreaterThan(1);
  await page.getByRole('textbox').fill('Explain this historical version');
  await page
    .getByRole('button', { name: 'Send', exact: true })
    .click();
  await expect.poll(() => ask.mock.calls.length).toBe(2);
  expect(ask.mock.calls.at(-1)?.[0].context_action).toMatchObject({
    context: [
      {
        kind: 'tessiven_selection',
        canvas_id: 'commerce',
        version_id: 1,
        object_refs: [],
      },
    ],
  });
  await expect
    .element(page.getByRole('heading', { name: 'Commerce v1', exact: true }))
    .toBeVisible();
});

it('keeps an existing conversation on an empty canvas without starter content', async () => {
  await page.viewport(1200, 800);
  createHost();
  const current = { ...canvas, flower_thread_id: 'canvas-thread' };
  const transport = {
    request: async (_method: string, path: string) => {
      if (path.endsWith('/flower-threads')) return { threads: [{ thread_id: 'canvas-thread', title: 'Canvas draft' }] };
      if (path.startsWith('/canvases?')) return { canvases: [current] };
      if (path === '/canvases/commerce') return current;
      return version(2);
    },
    subscribe: () => () => {},
  } as TessivenTransport;
  const adapter = canvasFlowerAdapter();
  dispose = render(() => <FloeProvider config={{ storage: { enabled: false } }}>
    <TessivenPage t={tessivenText('en-US')} canWrite transport={transport}
      openRequest={{ canvasID: canvas.id, nonce: 1 }}
      renderFlower={surface => <CanvasFlowerTestSurface {...surface} adapter={adapter} />}
      onOpenService={() => {}} />
  </FloeProvider>, host);
  await expect.element(page.getByRole('button', { name: 'Reply actions', exact: true })).toBeVisible();
  expect(host.querySelector('.tessiven-canvas-welcome')).toBeNull();
  expect(host.querySelector('.tessiven-flower-composer--initial')).toBeNull();
  expect(host.querySelector('.tessiven-canvas')).not.toBeNull();
});
it('requires a user gesture to open a prepared service and never mutates history', async () => {
  createHost();
  const open = vi.fn();
  const instance = {
    id: 'orders',
    nodeRef: 'host',
    serviceRef: 'api',
    role: 'standalone',
  };
  const doc = version(1);
  doc.document.nodes = [
    { id: 'host', name: 'Runtime', runtimeRef: 'local:local' },
  ];
  const request = vi.fn(
    async (_method: string, _path: string, body: unknown) => {
      const { action } = body as { action: string };
      if (action === 'inspect')
        return {
          runtime_ref: 'local:local',
          inspection: {
            name: 'Orders',
            state: 'ready',
            observed_at: '2026-10-05T00:00:00Z',
            identity: 'service:1',
            actions: ['inspect', 'open', 'stop'],
          },
        };
      if (action === 'open')
        return {
          runtime_ref: 'local:local',
          opening: {
            state: 'ready',
            app_path: '/',
            forward: { forward_id: 'fixture' },
          },
        };
      throw new Error('Unexpected mutation');
    },
  );
  dispose = render(
    () => (
      <TessivenResourceDialog
        instance={instance}
        version={doc}
        historical={false}
        transport={{ request, subscribe: () => () => {} } as TessivenTransport}
        t={tessivenText('en-US')}
        onClose={() => {}}
        onOpen={open}
      />
    ),
    host,
  );
  await page.getByRole('button', { name: 'Open service', exact: true }).click();
  await expect.poll(() => request.mock.calls.length).toBe(2);
  expect(open).not.toHaveBeenCalled();
  await page.getByRole('button', { name: 'Open service', exact: true }).click();
  expect(open).toHaveBeenCalledOnce();
  dispose();
  dispose = render(
    () => (
      <TessivenResourceDialog
        instance={instance}
        version={doc}
        historical
        transport={{ request, subscribe: () => () => {} } as TessivenTransport}
        t={tessivenText('en-US')}
        onClose={() => {}}
        onOpen={open}
      />
    ),
    host,
  );
  await expect
    .element(page.getByRole('button', { name: 'Stop', exact: true }))
    .toBeDisabled();
  await expect
    .element(page.getByRole('button', { name: 'Open service', exact: true }))
    .toBeDisabled();
});

it('keeps global navigation and library text visible in every published theme', async () => {
  await page.viewport(1200, 800);
  createHost();
  const transport = {
    request: async (_method: string, path: string) =>
      path.startsWith('/canvases?') ? { canvases: [canvas] } : version(2),
    subscribe: () => () => {},
  } as TessivenTransport;
  dispose = render(
    () => (
      <>
        <button
          class="global-tessiven-navigation"
          style={{
            color: 'var(--foreground)',
            background: 'var(--background)',
          }}
          aria-label="Open Tessiven"
        >
          <TessivenIcon kind="tessiven" />
        </button>
        <TessivenPage
          t={tessivenText('en-US')}
          canWrite
          transport={transport}
          renderFlower={surface => <CanvasFlowerTestSurface {...surface} adapter={canvasFlowerAdapter()} />}
          onOpenService={() => {}}
        />
      </>
    ),
    host,
  );
  await expect
    .element(page.getByRole('heading', { name: canvas.title }))
    .toBeVisible();
  function luminance(color: string) {
    const context = document.createElement('canvas').getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const values = [...context.getImageData(0, 0, 1, 1).data]
      .slice(0, 3)
      .map((channel) => {
        const value = channel / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      });
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  }
  for (const preset of builtInShellThemePresets) {
    document.documentElement.classList.toggle('dark', preset.mode === 'dark');
    for (const [name, value] of Object.entries(preset.semanticTokens ?? {}))
      if (value) document.documentElement.style.setProperty(name, value);
    for (const [selector, background, property, minimum] of [
      [
        '.global-tessiven-navigation .glyph-main',
        '.global-tessiven-navigation',
        'fill',
        3,
      ],
      ['.tessiven-heading h1', '.tessiven', 'color', 4.5],
      ['.tessiven-card-information h3', '.tessiven-library-card', 'color', 4.5],
      ['.tessiven-card-meta', '.tessiven-library-card', 'color', 4.5],
    ] as const) {
      const foreground = getComputedStyle(
        host.querySelector(selector)!,
      ).getPropertyValue(property);
      const surface = getComputedStyle(
        host.querySelector(background)!,
      ).backgroundColor;
      const [light, dark] = [luminance(foreground), luminance(surface)].sort(
        (a, b) => b - a,
      );
      expect(
        (light + 0.05) / (dark + 0.05),
        `${preset.name}: ${selector}`,
      ).toBeGreaterThanOrEqual(minimum);
    }
  }
});

it('keeps graph panning from creating a browser text selection', async () => {
  await page.viewport(1200, 800);
  createHost();
  const current = version(2);
  current.document.nodes = [{ id: 'host', name: 'Runtime', runtimeRef: 'local:local' }];
  current.document.services = [{ id: 'api', name: 'Orders API', kind: 'api' }];
  current.document.instances = [{ id: 'orders', nodeRef: 'host', serviceRef: 'api', role: 'standalone' }];
  const transport = {
    request: vi.fn(async (_method: string, path: string) => {
      if (path.endsWith('/flower-threads')) return { threads: [] };
      if (path.startsWith('/canvases?')) return { canvases: [canvas] };
      if (path === '/canvases/commerce') return canvas;
      return current;
    }),
    subscribe: () => () => {},
  } as unknown as TessivenTransport;
  dispose = render(
    () => (
      <TessivenPage
        t={tessivenText('en-US')}
        canWrite
        transport={transport}
        openRequest={{ canvasID: 'commerce', nonce: 1 }}
        renderFlower={() => <div />}
        onOpenService={() => {}}
      />
    ),
    host,
  );
  await expect.element(page.getByRole('heading', { name: 'Commerce', exact: true })).toBeVisible();
  const graph = page.getByRole('region', { name: 'Tessiven service canvas', exact: true });
  await expect.element(graph).toBeVisible();
  const graphElement = graph.element();
  expect(getComputedStyle(graphElement).userSelect).toBe('none');
  const selectStart = new Event('selectstart', { bubbles: true, cancelable: true });
  expect(graphElement.dispatchEvent(selectStart)).toBe(false);
  expect(window.getSelection()?.toString() ?? '').toBe('');
});

it('removes an object reference through the canvas session owner and sends the implicit whole-canvas scope', async () => {
  await page.viewport(1200, 800);
  createHost();
  const current = version(2);
  current.document.nodes = [{ id: 'host', name: 'Runtime', runtimeRef: 'local:local' }];
  current.document.services = [{ id: 'api', name: 'Orders API', kind: 'api' }];
  current.document.instances = [{ id: 'orders', nodeRef: 'host', serviceRef: 'api', role: 'standalone' }];
  const transport = {
    request: async (_method: string, path: string) => {
      if (path.endsWith('/flower-threads')) return { threads: [] };
      if (path.startsWith('/canvases?')) return { canvases: [canvas] };
      if (path === '/canvases/commerce') return canvas;
      return current;
    },
    subscribe: () => () => {},
  } as TessivenTransport;
  const ask = vi.fn(canvasFlowerAdapter().launchTurn);
  const flowerAdapter = { ...canvasFlowerAdapter(), launchTurn: ask };
  dispose = render(() => <TessivenPage t={tessivenText('en-US')} canWrite transport={transport}
    openRequest={{ canvasID: 'commerce', nonce: 1 }}
    renderFlower={surface => <CanvasFlowerTestSurface {...surface} adapter={flowerAdapter} />} onOpenService={() => {}} />, host);
  await expect.element(page.getByRole('textbox')).toBeVisible();
  expect(host.querySelector('.flower-composer-context-references')).toBeNull();
  await page.getByRole('textbox').fill('Keep this question');
  await page.getByRole('button', { name: 'Orders API API ×1', exact: true }).click();
  await page.getByRole('button', { name: 'Ask Flower', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Remove reference Orders API', exact: true })).toBeVisible();
  await expect.element(page.getByRole('textbox')).toHaveValue('Keep this question');
  await page.getByRole('button', { name: 'Remove reference Orders API', exact: true }).click();
  expect(host.querySelector('.flower-composer-context-references')).toBeNull();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => ask.mock.calls.length).toBe(1);
  expect(ask.mock.calls[0][0].context_action).toMatchObject({ context: [
    { kind: 'tessiven_selection', canvas_id: 'commerce', version_id: 2, object_refs: [] },
  ] });
});
