import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FloeConfigProvider, ThemeProvider } from '@floegence/floe-webapp-core';
import { createDefaultWorkbenchState, type WorkbenchWidgetDefinition } from '@floegence/floe-webapp-core/workbench';
import { I18nProvider } from '../i18n';
import { ActivityBarFolderIcon, ActivityBarTerminalIcon, ActivityBarPluginsIcon } from '../icons/ActivityBarDockIcons';
import { WorkbenchNavigation } from './WorkbenchNavigation';
import { RedevenWorkbenchSurface } from './surface/RedevenWorkbenchSurface';
import { loadNavigationPlacements, saveNavigationPlacements } from '../services/navigationPlacement';

it.each(['no-preference', 'reduce'])('creates hidden components from More and recovers canceled gestures with %s motion', async (reducedMotion) => {
  await page.viewport(1100, 760);
  await (commands as unknown as { emulateMediaPreferences: (value: { reducedMotion: string }) => Promise<void> }).emulateMediaPreferences({ reducedMotion });
  const host = document.createElement('div');
  host.style.height = '760px';
  document.body.append(host);
  const [state, setState] = createSignal(createDefaultWorkbenchState(definitions));
  const hidden = ['widget:redeven.files', 'widget:redeven.terminal', 'tool:sticky-note'];
  dispose = render(() => <FloeConfigProvider config={{ storage: { enabled: false } }}><ThemeProvider><I18nProvider>
    <WorkbenchNavigation enabled placement={{ hidden, order: [] }} onChange={() => {}}>
      {customization => <RedevenWorkbenchSurface state={state} setState={setState} widgetDefinitions={definitions}
        filterBarWidgetTypes={['redeven.files', 'redeven.terminal']} dockCustomization={customization} />}
    </WorkbenchNavigation>
  </I18nProvider></ThemeProvider></FloeConfigProvider>, host);
  const more = () => host.querySelector<HTMLButtonElement>('[data-workbench-dock-action=more]')!;
  const drag = (key: string, outcome: 'canvas' | 'cancel' | 'quick-cancel' | 'dock' | 'blur') =>
    (commands as unknown as { dragNavigationOverflow: (key: string, outcome: string) => Promise<void> }).dragNavigationOverflow(key, outcome);
  const initial = state().widgets.length;
  const initialNotes = state().stickyNotes?.length ?? 0;
  await userEvent.click(more());
  await expect.element(page.getByRole('dialog', { name: 'More', exact: true })).toBeVisible();
  await drag('widget:redeven.files', 'canvas');
  await expect.poll(() => state().widgets.length).toBe(initial + 1);
  await expect.poll(() => document.getElementById('redeven-workbench-more')).toBeNull();
  expect(state().widgets.at(-1)?.type).toBe('redeven.files');
  expect(host.querySelector('[data-floe-bar-key="widget:redeven.files"]')).toBeNull();
  for (const outcome of ['quick-cancel', 'cancel', 'dock'] as const) {
    if (more().getAttribute('aria-expanded') !== 'true') await userEvent.click(more());
    await drag('widget:redeven.terminal', outcome);
    expect(state().widgets.length).toBe(initial + 1);
    await expect.element(page.getByRole('dialog', { name: 'More', exact: true })).toBeVisible();
    await expect.poll(() => document.activeElement?.getAttribute('data-activity-more-open')).toBe('widget:redeven.terminal');
  }
  await drag('widget:redeven.terminal', 'canvas');
  await expect.poll(() => state().widgets.length).toBe(initial + 2);
  await userEvent.click(more());
  await drag('tool:sticky-note', 'canvas');
  await expect.poll(() => state().stickyNotes?.length).toBe(initialNotes + 1);
  expect(state().widgets.length).toBe(initial + 2);
  await userEvent.click(more());
  await drag('widget:redeven.files', 'blur');
  expect(state().widgets.length).toBe(initial + 2);
  expect(more().getAttribute('aria-expanded')).toBe('false');
});

let dispose: (() => void) | undefined;
afterEach(async () => {
  dispose?.();
  document.body.replaceChildren();
  window.localStorage.clear();
  document.documentElement.classList.remove('light', 'dark');
  await (
    commands as unknown as {
      emulateMediaPreferences: (value: { reducedMotion: string }) => Promise<void>;
    }
  ).emulateMediaPreferences({ reducedMotion: 'no-preference' });
});
const definitions: WorkbenchWidgetDefinition[] = [
  {
    type: 'redeven.files',
    label: 'Files',
    icon: ActivityBarFolderIcon,
    body: () => <div>Files content</div>,
    defaultTitle: 'Files',
    defaultSize: { width: 320, height: 220 },
  },
  {
    type: 'redeven.terminal',
    label: 'Terminal',
    icon: ActivityBarTerminalIcon,
    body: () => <div>Terminal content</div>,
    defaultTitle: 'Terminal',
    defaultSize: { width: 320, height: 220 },
  },
];

it.each(['light', 'dark'] as const)('customizes Dock placement without closing windows in %s', async (mode) => {
  await page.viewport(1100, 760);
  document.documentElement.classList.add(mode);
  const host = document.createElement('div');
  host.style.height = '760px';
  document.body.append(host);
  const [state, setState] = createSignal(createDefaultWorkbenchState(definitions));
  const [placements, setPlacements] = createSignal(loadNavigationPlacements('dock-test'));
  const plugins = vi.fn();
  dispose = render(
    () => (
      <FloeConfigProvider config={{ storage: { enabled: false }, theme: { defaultTheme: mode } }}>
        <ThemeProvider>
          <I18nProvider>
            <WorkbenchNavigation
              enabled
              placement={placements().workbench}
              onChange={(value) => {
                const next = { ...placements(), workbench: value };
                setPlacements(next);
                saveNavigationPlacements('dock-test', next);
              }}
            >
              {(customization) => (
                <RedevenWorkbenchSurface
                  state={state}
                  setState={setState}
                  widgetDefinitions={definitions}
                  filterBarWidgetTypes={['redeven.files', 'redeven.terminal']}
                  dockCustomization={customization}
                  dockActions={[
                    {
                      id: 'apps',
                      label: 'Apps',
                      icon: ActivityBarPluginsIcon,
                      dockPlacement: 'after-components',
                      onActivate: plugins,
                    },
                  ]}
                  dockItems={[
                    {
                      id: 'plugin:weather',
                      label: 'Weather',
                      icon: ActivityBarPluginsIcon,
                      dockPlacement: 'after-components',
                      onActivate: plugins,
                    },
                  ]}
                />
              )}
            </WorkbenchNavigation>
          </I18nProvider>
        </ThemeProvider>
      </FloeConfigProvider>
    ),
    host,
  );
  expect(document.documentElement.classList.contains(mode)).toBe(true);
  const dock = () => host.querySelector('.workbench-dock')!;
  const item = (key: string) => dock().querySelector<HTMLButtonElement>(`[data-floe-bar-key="${key}"]`)!;
  expect(dock().querySelector('[data-workbench-dock-action=more]')).toBeNull();
  await userEvent.click(item('widget:redeven.files'));
  await expect.poll(() => state().widgets.length).toBeGreaterThan(0);
  const widgets = state().widgets.map((widget) => widget.id);
  item('widget:redeven.files').focus();
  await userEvent.keyboard('{Shift>}{F10}{/Shift}');
  await page.getByRole('menuitem', { name: 'Unpin from Workbench Dock', exact: true }).click();
  expect(item('widget:redeven.files')).toBeNull();
  expect(state().widgets.map((widget) => widget.id)).toEqual(widgets);
  const more = () => dock().querySelector<HTMLButtonElement>('[data-workbench-dock-action=more]')!;
  expect(document.activeElement).toBe(more());
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(page.getByRole('dialog', { name: 'More', exact: true })).toBeVisible();
  const panel = document.getElementById('redeven-workbench-more')!;
  const bounds = panel.getBoundingClientRect();
  expect(bounds.bottom).toBeLessThanOrEqual(more().getBoundingClientRect().top);
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(1100);
  await page.screenshot({
    path: `__screenshots__/workbench-more-${mode}.png`,
  });
  await page
    .getByRole('button', {
      name: 'Files: Pin to Workbench Dock',
      exact: true,
    })
    .click();
  await expect.poll(() => more()).toBeNull();
  expect(document.activeElement).toBe(item('widget:redeven.files'));
  expect(state().widgets.map((widget) => widget.id)).toEqual(widgets);
  item('host:plugin:weather').focus();
  await userEvent.keyboard('{Alt>}{Shift>}{ArrowLeft}{/Shift}{/Alt}');
  const order = [...dock().querySelectorAll<HTMLElement>('[data-floe-bar-key]')].map(
    (node) => node.dataset.floeBarKey!,
  );
  expect(order).toContain('host:plugin:weather');
  expect(order.indexOf('host:plugin:weather')).toBeLessThan(order.indexOf('action:apps'));
  expect(loadNavigationPlacements('dock-test').workbench.order).toEqual(order);
  await (commands as unknown as { dragNavigationBarEntry: (source: string, target: string, axis: string) => Promise<void> })
    .dragNavigationBarEntry('.workbench-dock [data-floe-bar-key="host:plugin:weather"]',
      '.workbench-dock [data-floe-bar-key="widget:redeven.files"]', 'x');
  const draggedOrder = [...dock().querySelectorAll<HTMLElement>('[data-floe-bar-key]')].map(node => node.dataset.floeBarKey!);
  expect(draggedOrder.indexOf('host:plugin:weather')).toBe(draggedOrder.indexOf('widget:redeven.files') + 1);
  expect(loadNavigationPlacements('dock-test').workbench.order).toEqual(draggedOrder);
  expect(state().widgets.map(widget => widget.id)).toEqual(widgets);
  expect(plugins).not.toHaveBeenCalled();
  expect(loadNavigationPlacements('dock-test').activity.hidden).toEqual(['codespaces', 'tessiven', 'containers']);
  // Reduced motion uses the same preference and focus paths without travel.
  await (
    commands as unknown as {
      emulateMediaPreferences: (value: { reducedMotion: string }) => Promise<void>;
    }
  ).emulateMediaPreferences({ reducedMotion: 'reduce' });
  await userEvent.keyboard('{Alt>}{Shift>}{ArrowLeft}{/Shift}{/Alt}');
  expect(item('host:plugin:weather').getAnimations()).toHaveLength(0);
  await (
    commands as unknown as {
      emulateMediaPreferences: (value: { reducedMotion: string }) => Promise<void>;
    }
  ).emulateMediaPreferences({ reducedMotion: 'no-preference' });
  for (const key of ['widget:redeven.files', 'widget:redeven.terminal', 'tool:sticky-note']) {
    item(key).focus();
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    await page
      .getByRole('menuitem', {
        name: 'Unpin from Workbench Dock',
        exact: true,
      })
      .click();
  }
  await page.viewport(800, 420);
  host.style.height = '420px';
  await userEvent.click(more());
  await expect.element(page.getByRole('dialog', { name: 'More', exact: true })).toBeVisible();
  const compact = document.getElementById('redeven-workbench-more')!.getBoundingClientRect();
  expect(compact.top).toBeGreaterThanOrEqual(0);
  expect(compact.bottom).toBeLessThanOrEqual(more().getBoundingClientRect().top);
  expect(document.querySelectorAll('#redeven-workbench-more [data-activity-more-open]')).toHaveLength(3);
  await page.screenshot({
    path: `__screenshots__/workbench-more-compact-${mode}.png`,
  });
  setState((current) => ({ ...current, mode: 'background' }));
  await expect.poll(() => document.getElementById('redeven-workbench-more')).toBeNull();
  expect(more()).toBeNull();
  setState((current) => ({ ...current, mode: 'work' }));
  expect(more().getAttribute('aria-expanded')).toBe('false');
  await userEvent.click(more());
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-activity-more-open="widget:redeven.files"]')!);
  expect(state().widgets.map((widget) => widget.id)).toEqual(widgets);
  expect(placements().workbench.hidden).toHaveLength(3);
});
