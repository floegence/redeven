import { PluginWorkspaceNavigation } from './PluginWorkspaceNavigation';
import '../../index.css';

import { createSignal } from 'solid-js';
import { FloeConfigProvider, ThemeProvider, NotificationProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { WorkbenchSurface, createDefaultWorkbenchState, type WorkbenchWidgetDefinition } from '@floegence/floe-webapp-core/workbench';
import { Grid3x3 } from '@floegence/floe-webapp-core/icons';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { PluginCenterPageFixture } from './pluginCenterPage.testHarness';
import { PluginCenterView } from './PluginCenterView';
import { PluginPanel } from './PluginPanel';
import type { PluginInventoryItem } from './pluginTypes';

const item: PluginInventoryItem = {
  inventoryKey: 'instance:weather', pluginID: 'com.example.weather',
  pluginInstanceID: 'weather', displayName: 'Weather',
  description: 'Local forecasts for your workspace.', publisher: 'Example Publisher',
  iconFallback: 'generic', category: 'development', searchKeywords: [],
  version: '1.0.0', managementRevision: 1, lifecycleState: 'enabled',
  sourceKind: 'community', pinned: false,
  defaultLaunchTarget: {
    pluginID: 'com.example.weather', pluginInstanceID: 'weather',
    surfaceID: 'forecast', displayName: 'Weather', expectedManagementRevision: 1,
  },
};

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
});

const browserCommands = commands as unknown as {
  wheelScrollRegion: (request: { regionSelector: string; deltaY: number }) => Promise<{ before: number; after: number }>;
};

function mountWorkbench(items: PluginInventoryItem[] = [item]) {
  const host = document.createElement('div');
  document.body.append(host);
  const [open, setOpen] = createSignal(false);
  const [launcher, setLauncher] = createSignal(false);
  const [selected, setSelected] = createSignal<string>();
  const [focusRequest, setFocusRequest] = createSignal(0);
  const onRefresh = vi.fn();
  const onBackground = vi.fn();
  const onWheel = vi.fn();
  const onCommand = vi.fn();
  let trigger: HTMLButtonElement | undefined;
  const openCenter = (key?: string) => {
    trigger?.focus();
    setSelected(key);
    setFocusRequest((value) => value + 1);
    setLauncher(false);
    setOpen(true);
  };
  const close = () => { setOpen(false); queueMicrotask(() => trigger?.focus()); };
  const onShell = vi.fn();
  dispose = render(() => <NotificationProvider>
    <PluginCenterPageFixture open={open()} onShellAction={onShell} background={
      <div class="workbench-surface" data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true"
        onWheel={onWheel} style={{ position: 'relative', height: '100%' }}>
        <button type="button" data-test-background style={{ position: 'absolute', top: '4px', left: '4px' }} onClick={onBackground}>Canvas action</button>
        <button ref={trigger} type="button" data-test-launcher style={{ position: 'absolute', bottom: '24px', left: '48%' }} onClick={() => setLauncher(true)}>Plugins</button>
        <PluginPanel open={launcher()} placement="workbench" trigger={trigger} model={{ loading: false, tiles: [
          { kind: 'open_center', id: 'plugin-center', label: 'Plugin Center' },
          { kind: 'plugin', item, action: 'open_details' },
        ] }} onClose={() => setLauncher(false)} onOpenCenter={() => openCenter()}
          onOpenPluginDetails={openCenter} onOpenPluginSurface={() => undefined} onSetPluginPin={() => undefined} />
      </div>
    }>
      <PluginCenterView visible={open()} focusRequest={focusRequest()} selectedInventoryKey={selected()}
        projection={{ items }} loading={false} canManagePlugins canOpenPluginSurfaces
        onRefresh={onRefresh} onCommand={onCommand} onClose={close} returnLabel="Back to Workbench" />
    </PluginCenterPageFixture>
  </NotificationProvider>, host);
  const enter = async (details = false) => {
    await page.elementLocator(host.querySelector('[data-test-launcher]')!).click();
    const selector = details ? `[data-plugin-panel-tile="${item.inventoryKey}"]` : '[data-plugin-center-market-action]';
    await expect.poll(() => document.querySelector(selector)).not.toBeNull();
    if (details) {
      await page.elementLocator(document.querySelector(selector)!).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Plugin information', exact: true }).click();
    } else {
      await page.elementLocator(document.querySelector(selector)!).click();
    }
    await expect.element(page.elementLocator(host.querySelector('[data-redeven-plugin-center-page]')!)).toBeVisible();
  };
  return { host, enter, onRefresh, onBackground, onWheel, onCommand, onShell };
}

it.each([{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 1024, height: 768 }, { width: 720, height: 450 }])(
  'fills the content viewport below shell chrome and keeps details reachable at $width × $height', async ({ width, height }) => {
    await page.viewport(width, height);
    const fixture = mountWorkbench();
    await fixture.enter();
    const panel = document.querySelector<HTMLElement>('[data-redeven-plugin-center-page]')!;
    await expect.poll(() => panel.getBoundingClientRect().bottom).toBe(height);
    const rect = panel.getBoundingClientRect();
    expect(rect.top).toBe(48);
    expect(rect.left).toBe(48);
    expect(panel.closest('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-floe-dialog-panel]')).toBeNull();
    await page.elementLocator(fixture.host.querySelector('[data-test-shell-action]')!).click();
    expect(fixture.onShell).toHaveBeenCalledOnce();
    expect(rect.width).toBe(width - 48);
    expect(rect.bottom).toBe(height);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
    expect(panel.closest('[inert]')).toBeNull();
    await page.elementLocator(panel.querySelector('[data-plugin-center-search]')!).click();
    expect(document.activeElement).toBe(panel.querySelector('[data-plugin-center-search]'));
    await page.elementLocator(panel.querySelector('[data-plugin-center-item]')!).click();
    const details = panel.querySelector<HTMLElement>('[data-plugin-center-details]')!;
    const master = panel.querySelector<HTMLElement>('[data-plugin-center-master]')!;
    expect(document.activeElement).toBe(details.querySelector('[data-plugin-center-detail-heading]'));
    if (panel.clientWidth >= 1100) {
      expect(details.getBoundingClientRect().width).toBe(344);
      expect(master.getBoundingClientRect().right).toBe(details.getBoundingClientRect().left);
      const cardActions = master.querySelector<HTMLElement>('[data-plugin-center-card-actions]')!;
      const cardPrimary = master.querySelector<HTMLElement>('[data-plugin-center-card-primary]')!;
      expect(cardPrimary.getBoundingClientRect().width).toBeGreaterThan(cardActions.getBoundingClientRect().width * 0.7);
      await page.elementLocator(cardPrimary).click();
      expect(fixture.onCommand).toHaveBeenCalledOnce();
    } else {
      expect(getComputedStyle(master).display).toBe('none');
      await userEvent.keyboard('{Escape}');
      expect(panel.querySelector('[data-plugin-center-details]')).toBeNull();
      expect(panel.isConnected).toBe(true);
    }
  },
);

it('keeps nested confirmation focus and Escape independent from the page', async () => {
  await page.viewport(1024, 768);
  const fixture = mountWorkbench();
  await fixture.enter(true);
  const panel = document.querySelector<HTMLElement>('[data-redeven-plugin-center-page]')!;
  expect(panel.querySelector('[data-plugin-center-details]')?.getAttribute('data-plugin-center-details')).toBe(item.inventoryKey);
  await page.elementLocator(panel.querySelector('[data-plugin-center-install-external]')!).click();
  await page.getByRole('menuitem', { name: 'Install from source' }).click();
  await expect.poll(() => document.querySelectorAll('[data-floe-dialog-panel]').length).toBe(1);
  const child = [...document.querySelectorAll<HTMLElement>('[data-floe-dialog-panel]')].find((element) => element !== panel)!;
  expect(child.getAttribute('aria-modal')).toBe('true');
  for (let index = 0; index < 12; index++) {
    await userEvent.keyboard(index < 6 ? '{Tab}' : '{Shift>}{Tab}{/Shift}');
    expect(child.contains(document.activeElement)).toBe(true);
  }
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => child.isConnected).toBe(false);
  expect(panel.isConnected).toBe(true);
  await expect.poll(() => panel.contains(document.activeElement)).toBe(true);
  expect(panel.querySelector('[data-plugin-center-details]')).not.toBeNull();
  await userEvent.keyboard('{Escape}');
  expect(panel.querySelector('[data-plugin-center-details]')).toBeNull();
  await userEvent.keyboard('{Escape}');
  expect(panel.dataset.pageVisible).toBe('true');
});

it('retains search, filters, selection and scroll while preserving the hidden canvas and reachable shell', async () => {
  await page.viewport(1440, 900);
  const items = Array.from({ length: 60 }, (_, index) => ({ ...item, inventoryKey: `instance:weather-${index}`, displayName: `Weather ${index}` }));
  const fixture = mountWorkbench(items);
  await fixture.enter();
  const search = document.querySelector<HTMLInputElement>('[data-plugin-center-search]')!;
  await page.elementLocator(search).fill('Weather');
  await page.elementLocator(document.querySelector('[data-plugin-center-filter="source"]')!).click();
  await page.getByRole('menuitem', { name: 'Community', exact: true }).click();
  const list = document.querySelector<HTMLElement>('[data-plugin-center-list]')!;
  const scroll = await browserCommands.wheelScrollRegion({ regionSelector: '[data-plugin-center-list]', deltaY: 550 });
  expect(scroll.after).toBeGreaterThan(scroll.before);
  expect(fixture.onWheel).not.toHaveBeenCalled();
  const savedScroll = list.scrollTop;
  expect(fixture.host.querySelector('[data-test-workbench-background]')?.hasAttribute('inert')).toBe(true);
  await page.elementLocator(document.querySelector('[data-plugin-center-close]')!).click();
  expect(fixture.onBackground).not.toHaveBeenCalled();
  await expect.poll(() => document.querySelector<HTMLElement>('[data-redeven-plugin-center-page]')?.dataset.pageVisible).toBe('false');
  await page.elementLocator(fixture.host.querySelector('[data-test-background]')!).click();
  expect(fixture.onBackground).toHaveBeenCalledOnce();
  await fixture.enter();
  expect(document.querySelector('[data-plugin-center-search]')).toBe(search);
  expect(search.value).toBe('Weather');
  expect(document.querySelector('[data-plugin-center-filter="source"]')?.textContent).toContain('Community');
  expect(list.scrollTop).toBe(savedScroll);
  await page.elementLocator(list.querySelectorAll('[data-plugin-center-item]')[6]).click();
  const selectedKey = document.querySelector('[data-plugin-center-details]')!.getAttribute('data-plugin-center-details');
  await page.elementLocator(document.querySelector('[data-plugin-center-close]')!).click();
  await expect.poll(() => document.querySelector<HTMLElement>('[data-redeven-plugin-center-page]')?.dataset.pageVisible).toBe('false');
  await fixture.enter();
  expect(document.querySelector('[data-plugin-center-details]')!.getAttribute('data-plugin-center-details')).toBe(selectedKey);
  await expect.poll(() => document.activeElement).toBe(search);
});

it.each(['escape', 'cancel'] as const)('returns from a narrow uninstall confirmation through %s and preserves failed Open feedback', async (dismissal) => {
  await page.viewport(1024, 768);
  const fixture = mountWorkbench();
  await fixture.enter();
  const panel = document.querySelector<HTMLElement>('[data-redeven-plugin-center-page]')!;
  fixture.onCommand.mockRejectedValueOnce(new Error('The plugin component could not be opened.'));
  await page.elementLocator(panel.querySelector('[data-plugin-center-card-primary]')!).click();
  const failure = panel.querySelector<HTMLButtonElement>('[data-floe-status-indicator] button')!;
  await expect.poll(() => failure.getAttribute('aria-label')).toContain('could not be opened');
  await userEvent.click(failure);
  await expect.poll(() => document.querySelector('[data-floe-status-details]')?.textContent).toContain('could not be opened');
  expect(panel.isConnected).toBe(true);
  await page.elementLocator(panel.querySelector('[data-plugin-center-card-menu]')!).click();
  await page.getByRole('menuitem', { name: 'Uninstall', exact: true }).click();
  await expect.poll(() => document.querySelectorAll('[data-floe-dialog-panel]').length).toBe(1);
  const confirmation = [...document.querySelectorAll<HTMLElement>('[data-floe-dialog-panel]')].find((element) => element !== panel)!;
  await expect.poll(() => confirmation.contains(document.activeElement)).toBe(true);
  if (dismissal === 'escape') await userEvent.keyboard('{Escape}');
  else await page.elementLocator(confirmation).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => confirmation.isConnected).toBe(false);
  await expect.poll(() => document.activeElement).toBe(panel.querySelector('[data-plugin-center-detail-heading]'));
  expect(panel.isConnected).toBe(true);
});

it('opens an interactive page outside the inert Workbench after a Dock interaction', async () => {
  await page.viewport(1440, 900);
  const fixture = mountWorkbench();
  await fixture.enter();
  const search = document.querySelector<HTMLInputElement>('[data-plugin-center-search]')!;
  expect(search.closest('[inert]')).toBeNull();
  await page.elementLocator(search).fill('Weather');
  await page.elementLocator(document.querySelector('[data-plugin-center-refresh]')!).click();
  expect(fixture.onRefresh).toHaveBeenCalledOnce();
  await page.elementLocator(document.querySelector('[data-plugin-center-close]')!).click();
  expect(document.querySelector('[data-floe-dialog-mode]')).toBeNull();
  expect(fixture.host.querySelector('[data-test-workbench-background]')?.hasAttribute('inert')).toBe(false);
  await expect.poll(() => document.activeElement).toBe(fixture.host.querySelector('[data-test-launcher]'));
});


it('restores the actual canvas viewport, window geometry and edited content without a layout jump', async () => {
  await page.viewport(1440, 900);
  const host = document.createElement('div');
  document.body.append(host);
  const definitions: WorkbenchWidgetDefinition[] = [{ type: 'notes', label: 'Notes', icon: Grid3x3,
    defaultTitle: 'Notes', defaultSize: { width: 380, height: 280 },
    body: props => <textarea aria-label={`Draft ${props.widgetId}`} /> }];
  const initial = createDefaultWorkbenchState(definitions);
  initial.viewport = { x: 72, y: 46, scale: 0.8 };
  initial.widgets = [0, 1].map(index => ({ id: `note-${index}`, type: 'notes', title: `Notes ${index + 1}`,
    x: 80 + index * 460, y: 80 + index * 120, width: 380, height: 280, z_index: index + 1, created_at_unix_ms: 1 }));
  initial.selectedWidgetId = 'note-0';
  const [state, setState] = createSignal(initial);
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLButtonElement | null = null;
  dispose = render(() => <FloeConfigProvider config={{ storage: { enabled: false } }}><ThemeProvider><NotificationProvider>
    <PluginCenterPageFixture open={open()} navigation={<PluginWorkspaceNavigation mode="workbench" page="center"
      onNavigate={async () => { setOpen(false); queueMicrotask(() => trigger?.focus({ preventScroll: true })); return true; }} />} background={
      <WorkbenchSurface state={state} setState={setState} widgetDefinitions={definitions} enableKeyboard={!open()}
        dockActions={[{ id: 'plugins', label: 'Plugins', icon: Grid3x3, active: open(), buttonRef: button => { trigger = button; }, onActivate: () => setOpen(true) }]} />
    }>
      <PluginCenterView visible={open()} projection={{ items: [item] }} loading={false} canManagePlugins canOpenPluginSurfaces
        showTitle={false} onRefresh={() => {}} onCommand={() => {}} />
    </PluginCenterPageFixture>
  </NotificationProvider></ThemeProvider></FloeConfigProvider>, host);
  const draft = page.getByRole('textbox', { name: 'Draft note-0', exact: true });
  await draft.fill('Keep this unfinished canvas draft');
  const input = host.querySelector<HTMLTextAreaElement>('[aria-label="Draft note-0"]')!;
  const widgets = [...host.querySelectorAll<HTMLElement>('.workbench-widget')];
  expect(widgets).toHaveLength(2);
  await Promise.all(host.getAnimations({ subtree: true }).map(animation => animation.finished));
  const snapshot = JSON.stringify(state());
  const geometry = () => widgets.map(widget => { const r = widget.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
  const before = geometry();
  for (let visit = 0; visit < 3; visit++) {
    await page.elementLocator(trigger!).click();
    await expect.element(page.getByRole('button', { name: 'Back to Workbench', exact: true })).toBeVisible();
    expect(input.closest('[inert]')).not.toBeNull();
    await page.getByRole('button', { name: 'Back to Workbench', exact: true }).click();
    await expect.element(page.elementLocator(trigger!)).toHaveFocus();
    for (let frame = 0; frame < 12; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      expect(geometry()).toEqual(before);
      expect(input.closest('[inert]')).toBeNull();
      expect(getComputedStyle(input).visibility).toBe('visible');
    }
    expect(JSON.stringify(state())).toBe(snapshot);
    expect([...host.querySelectorAll('.workbench-widget')]).toEqual(widgets);
    expect(host.querySelector('[aria-label="Draft note-0"]')).toBe(input);
    expect(input.value).toBe('Keep this unfinished canvas draft');
  }
});
