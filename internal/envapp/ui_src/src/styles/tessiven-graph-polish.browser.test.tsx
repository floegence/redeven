import '../index.css';
import '../../../../tessiven_ui/src/tessiven.css';
import { render } from 'solid-js/web';
import { commands, page } from 'vitest/browser';
import { afterEach, expect, it } from 'vitest';
import axe from 'axe-core';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import {
  TessivenGraph,
  type TessivenViewportControl,
} from '../../../../tessiven_ui/src/TessivenGraph';
import { toRenderVersion } from '../../../../tessiven_ui/src/presentation';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import type {
  CanvasDocument,
  Version,
} from '../../../../tessiven_ui/src/types';

const media = commands as unknown as {
  emulateMediaPreferences: (value: {
    reducedMotion: 'reduce' | 'no-preference';
  }) => Promise<void>;
};
let host: HTMLDivElement, dispose: (() => void) | undefined;
afterEach(async () => {
  dispose?.();
  host?.remove();
  document.documentElement.removeAttribute('style');
  document.documentElement.classList.remove('dark');
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
});
function fixture(): CanvasDocument {
  return {
    apiVersion: 'redeven.io/tessiven/v1.1.0',
    kind: 'ServiceCanvas',
    metadata: { title: 'Commerce platform' },
    nodes: [
      { id: 'gateway', name: 'edge-01', runtimeRef: 'conceptual:edge' },
      { id: 'app', name: 'app-01', runtimeRef: 'conceptual:app' },
      { id: 'db', name: 'data-01', runtimeRef: 'conceptual:data' },
    ],
    groups: [
      { id: 'entry', name: 'Access layer', nodeRefs: ['gateway'] },
      { id: 'business', name: 'Application services', nodeRefs: ['app'] },
      { id: 'data', name: 'Data platform', nodeRefs: ['db'] },
    ],
    services: [
      { id: 'web', name: 'Web storefront', kind: 'web' },
      { id: 'api', name: 'API gateway', kind: 'gateway' },
      { id: 'orders', name: 'Orders API', kind: 'api' },
      { id: 'payments', name: 'Payments API', kind: 'api' },
      { id: 'database', name: 'Commerce database', kind: 'database' },
      { id: 'cache', name: 'Session cache', kind: 'cache' },
    ],
    instances: [
      ['web', 'gateway'],
      ['api', 'gateway'],
      ['orders', 'app'],
      ['payments', 'app'],
      ['database', 'db'],
      ['cache', 'db'],
    ].map(([serviceRef, nodeRef]) => ({
      id: `${serviceRef}-instance`,
      serviceRef,
      nodeRef,
      role: 'standalone' as const,
    })),
    resources: [
      {
        id: 'payment',
        name: 'Payment provider',
        kind: 'external',
        endpoint: 'https://pay.example.test',
      },
    ],
    relations: [
      ['web', 'api'],
      ['api', 'orders'],
      ['orders', 'database'],
      ['orders', 'cache'],
      ['payments', 'payment'],
    ].map(([from, to], i) => ({
      id: `relation-${i}`,
      from,
      to,
      kind: 'calls',
      protocol: 'HTTPS',
      evidenceRefs: [],
    })),
    presentation: {
      direction: 'RIGHT',
      layers: [['entry'], ['business'], ['data'], ['payment']],
    },
  };
}
async function mount(locale = 'en-US', width = 1440, height = 820) {
  await page.viewport(width, height);
  host = document.createElement('div');
  host.className = 'tessiven';
  host.style.cssText = `width:${width}px;height:${height}px;position:relative`;
  document.body.append(host);
  let state = '',
    control!: TessivenViewportControl;
  const source = fixture(),
    original = JSON.stringify(source),
    t = tessivenText(locale);
  dispose = render(
    () => (
      <TessivenGraph
        version={toRenderVersion({
          canvas_id: 'commerce',
          number: 1,
          document: source,
        } as Version)}
        historical={false}
        t={t}
        onAsk={() => {}}
        onInspect={() => {}}
        onRenderState={(value) => {
          state = value;
        }}
        onViewportControl={(value) => {
          control = value;
        }}
      />
    ),
    host,
  );
  await expect.poll(() => state).toBe('rendered');
  return {
    t,
    source,
    original,
    control,
    settled: async () => {
      await expect.poll(() => state).toBe('rendered');
      await expect
        .poll(() => host.querySelector('[data-layout-moving="true"]'))
        .toBeNull();
    },
  };
}
it('animates group geometry while retaining its header, selection and attached overview routes', async () => {
  const current = await mount();
  const group = host.querySelector<HTMLElement>(
    '[data-graph-object="business"]',
  )!;
  const button = group.querySelector<HTMLButtonElement>(
    '.tessiven-group-toggle',
  )!;
  await page
    .getByRole('button', { name: current.t('fit'), exact: true })
    .hover();
  const before = group.getBoundingClientRect();
  button.focus();
  button.click();
  await expect
    .poll(() => host.querySelector('[data-layout-moving="true"]'))
    .not.toBeNull();
  const heights: number[] = [],
    attachments: number[] = [];
  while (host.querySelector('[data-layout-moving="true"]')) {
    heights.push(group.getBoundingClientRect().height);
    const route = host.querySelector<SVGPathElement>(
      '[data-graph-object="@overview/business/data"] .floe-graph__edge',
    );
    if (route) {
      const point = route
        .getPointAtLength(0)
        .matrixTransform(route.getScreenCTM()!);
      const rect = group.getBoundingClientRect();
      attachments.push(
        Math.min(
          Math.abs(point.x - rect.left),
          Math.abs(point.x - rect.right),
          Math.abs(point.y - rect.top),
          Math.abs(point.y - rect.bottom),
        ),
      );
    }
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  }
  const after = group.getBoundingClientRect();
  expect(
    heights.some(
      (height) =>
        height > Math.min(before.height, after.height) + 1 &&
        height < Math.max(before.height, after.height) - 1,
    ),
  ).toBe(true);
  expect(attachments.length).toBeGreaterThan(0);
  expect(Math.max(...attachments)).toBeLessThan(1);
  expect(host.querySelector('[data-graph-object="business"]')).toBe(group);
  expect(group.querySelector('.tessiven-group-toggle')).toBe(button);
  expect(document.activeElement).toBe(button);
  expect(group.getAttribute('data-selected')).toBe('true');
  expect(button.getAttribute('aria-expanded')).toBe('true');
  button.click();
  await current.settled();
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(host.querySelector('[data-node-id="app"]')).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(JSON.stringify(current.source)).toBe(current.original);
});
it('settles group changes immediately with reduced motion and keeps the final card content current', async () => {
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  const current = await mount();
  current.control.expandAll();
  await current.settled();
  expect(host.querySelectorAll('.tessiven-node')).toHaveLength(3);
  expect(
    host.querySelectorAll('.tessiven-group[data-expanded="true"]'),
  ).toHaveLength(3);
  current.control.collapseAll();
  await current.settled();
  expect(host.querySelectorAll('.tessiven-node')).toHaveLength(0);
  expect(
    host.querySelectorAll('.tessiven-group[data-expanded="false"]'),
  ).toHaveLength(3);
  expect(JSON.stringify(current.source)).toBe(current.original);
});
it.each([
  { theme: 'classic-dark', locale: 'zh-CN', width: 1440 },
  { theme: 'porcelain-light', locale: 'en-US', width: 1440 },
  { theme: 'classic-dark', locale: 'zh-TW', width: 390 },
])(
  'presents coherent graph surfaces in $theme / $locale at $width',
  async ({ theme, locale, width }) => {
    const preset = builtInShellThemePresets.find(
      (item) => item.name === theme,
    )!;
    document.documentElement.classList.toggle('dark', preset.mode === 'dark');
    for (const [key, value] of Object.entries(preset.semanticTokens ?? {}))
      if (value) document.documentElement.style.setProperty(key, value);
    const current = await mount(locale, width, width === 390 ? 680 : 820);
    await document.fonts.ready;
    await Promise.allSettled(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
    const group = host.querySelector<HTMLElement>('.tessiven-group')!;
    expect(getComputedStyle(group).borderTopStyle).toBe('dashed');
    expect(getComputedStyle(group).boxShadow).toBe('none');
    expect([...host.querySelectorAll('.tessiven-group-mark')].map(mark => mark.textContent)).toEqual(['01', '02', '03']);
    expect(
      group.querySelector('header strong')!.scrollWidth,
    ).toBeLessThanOrEqual(group.querySelector('header strong')!.clientWidth);
    await page.screenshot({
      element: host,
      path: `../../.vitest-attachments/graph-polish-${theme}-${width}-collapsed.png`,
    });
    current.control.expandAll();
    await current.settled();
    current.control.fit();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    await Promise.allSettled(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
    expect(host.scrollWidth).toBeLessThanOrEqual(width);
    for (const node of host.querySelectorAll<HTMLElement>('.tessiven-node')) {
      expect(getComputedStyle(node).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      expect(getComputedStyle(node).borderTopStyle).toBe('solid');
      const header = getComputedStyle(node.querySelector('header')!);
      expect(header.boxShadow).toBe('none');
      expect(header.borderTopWidth).toBe('0px');
    }
    expect([...host.querySelectorAll('[data-node-id="app"] .tessiven-node-responsibilities [data-kind]')].map(el => el.getAttribute('data-kind'))).toEqual(['api']);
    expect(host.querySelector('[data-node-id="db"] .tessiven-node-responsibilities')!.textContent).toBe(current.t('kind.database') + current.t('kind.cache'));
    await page.screenshot({
      element: host,
      path: `../../.vitest-attachments/graph-polish-${theme}-${width}-expanded.png`,
    });
    expect(
      (
        await axe.run(host, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
        })
      ).violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    ).toEqual([]);
  },
);
