import '../../index.css';
import '../flower-feature.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, expect, it, vi } from 'vitest';
import { EnvSettingsPage } from './EnvSettingsPage';
import { SETTINGS_NAV_ITEMS } from './settings/settingsStructure';
import { createRuntimeSettingsFixture } from '../../../scripts/fixtures/runtime-settings/fixture';
import { expectSingleInputFocus } from '../../styles/inputFocus.test-support';
import { FLOWER_PROVIDER_TYPES } from '../../../../../flower_ui/src/settings/providerCatalog';
import { AIReadinessSettingsSection } from './settings/AIReadinessSettingsSection';

const api = vi.hoisted(() => ({ request: async (_url: string, _init: RequestInit): Promise<unknown> => ({}) }));
vi.mock('../services/localApi', async (original) => ({ ...await original<typeof import('../services/localApi')>(), fetchLocalApiJSON: (url: string, init: RequestInit) => api.request(url, init) }));
let host: HTMLDivElement;
let dispose: (() => void) | undefined;
let fixture: ReturnType<typeof createRuntimeSettingsFixture>;
async function mount(width = 1280, dark = false) {
  await page.viewport(width, 800);
  localStorage.removeItem('runtime-settings-test-theme');
  host = document.createElement('div'); host.style.height = '780px'; document.body.append(host);
  dispose = render(() => {
    fixture = createRuntimeSettingsFixture(); api.request = fixture.request;
    return <FloeProvider config={{ theme: { storageKey: 'runtime-settings-test-theme', defaultTheme: dark ? 'dark' : 'light' } }}><EnvSettingsPage context={fixture.context} panels={{ flower_recovery: () => <AIReadinessSettingsSection controller={fixture.context.env.aiReadinessController!} canAdmin={fixture.context.canAdmin()} /> }} /></FloeProvider>;
  }, host);
  await expect.poll(() => document.documentElement.classList.contains('dark')).toBe(dark);
}
async function openSection(id: typeof SETTINGS_NAV_ITEMS[number]['id']) {
  fixture.setActiveSection(id);
  await expect.element(page.getByTestId(`settings-section-${id}`)).toBeVisible();
  if (id === 'ai') await expect.poll(() => host.querySelector('[data-testid="settings-section-ai"] .flower-settings-current-model')).not.toBeNull();
  else if (id === 'flower_providers') await expect.poll(() => host.querySelector('[data-testid="settings-section-flower_providers"] .flower-settings-provider-card')).not.toBeNull();
  else if (id === 'flower_permissions') await expect.element(page.getByRole('radiogroup', { name: 'Default permission' })).toBeVisible();
  else if (id !== 'flower_recovery') await expect.element(page.getByTestId(`settings-section-${id}`).getByRole('heading', { level: 1 })).toBeVisible();
  return host.querySelector(`[data-testid="settings-section-${id}"]`)! as HTMLElement;
}
function expectNoOverflow(panel: HTMLElement) {
  expect(panel.scrollWidth, `${fixture.context.activeSection()} page width`).toBeLessThanOrEqual(panel.clientWidth + 1);
  for (const element of panel.querySelectorAll<HTMLElement>('input, [role="combobox"], .floe-setting-row__control')) {
    if (!element.getClientRects().length) continue;
    const box = element.getBoundingClientRect(); const bounds = panel.getBoundingClientRect();
    expect(box.right, `${fixture.context.activeSection()} field right edge`).toBeLessThanOrEqual(bounds.right + 1);
    expect(box.left, `${fixture.context.activeSection()} field left edge`).toBeGreaterThanOrEqual(bounds.left - 1);
  }
}
afterEach(() => { dispose?.(); host?.remove(); document.documentElement.classList.remove('dark'); vi.restoreAllMocks(); });

it.each([false, true])('coordinates settings fields and selects with the surrounding surface (dark=%s)', async dark => {
  await mount(1280, dark);
  const runtime = await openSection('runtime');
  const input = runtime.querySelector<HTMLInputElement>('input[data-floe-control="input"]')!;
  const style = getComputedStyle(input);
  expect(style.borderRadius).toBe('8px');
  expect(input.getBoundingClientRect().height).toBe(32);
  // Upstream ring-0 serializes as a transparent zero-area shadow in Chromium.
  expect(['none', 'rgba(0, 0, 0, 0) 0px 0px 0px 0px']).toContain(style.boxShadow);
  expectSingleInputFocus(input);
  const search = host.querySelector<HTMLInputElement>('.redeven-settings-search')!;
  expect(parseFloat(getComputedStyle(search).paddingLeft)).toBeGreaterThanOrEqual(32);
  input.blur();
  await page.screenshot();
  const media = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  try {
    await media.emulateTouchInput(true);
    expect(input.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(getComputedStyle(input).fontSize).toBe('16px');
  } finally { await media.emulateTouchInput(false); }
  const models = await openSection('flower_providers');
  // The Flower section owns its fields inside the model and provider dialogs;
  // the page itself is a provider gallery, so the field contract is checked
  // through the surface that actually renders an editor.
  expect(models.querySelector('.flower-settings-provider-card')).not.toBeNull();
  await page.getByRole('button', { name: 'Edit provider', exact: true }).click();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  const dialogInput = document.querySelector<HTMLInputElement>('[role="dialog"] input[data-floe-control="input"]')!;
  expect(dialogInput, 'provider dialog renders a field').not.toBeNull();
  expect(getComputedStyle(dialogInput).borderRadius).toBe(style.borderRadius);
  const dialogField = getComputedStyle(dialogInput);
  expect(['none', 'rgba(0, 0, 0, 0) 0px 0px 0px 0px']).toContain(dialogField.boxShadow);
  expectSingleInputFocus(dialogInput);
  await page.screenshot();
});

it.each([false, true])('identifies filesystem roots and every model provider with a visible matching icon (dark=%s)', async dark => {
  await mount(1280, dark);
  const runtime = await openSection('runtime');
  const roots = [...runtime.querySelectorAll('.runtime-filesystem-root')];
  expect(roots).toHaveLength(3);
  for (const root of roots) {
    const icon = root.querySelector<HTMLElement>('.floe-setting-row__icon')!;
    expect(icon, 'directory identity has an icon').not.toBeNull();
    expect(icon.getBoundingClientRect().width).toBe(32);
    expect(getComputedStyle(icon).padding).toBe('7px');
  }
  const settings = fixture.settings();
  fixture.context.mutateSettings({ ...settings, ai: { ...settings.ai!, providers: FLOWER_PROVIDER_TYPES.map(({ value }) => ({ ...settings.ai!.providers![0], id: value, type: value, name: value })) } });
  const models = await openSection('flower_providers');
  for (const { value } of FLOWER_PROVIDER_TYPES) {
    const brand = models.querySelector<HTMLElement>(`.flower-settings-provider-card [data-flower-provider-brand="${value}"]`)!;
    expect(brand, `${value} uses its catalog brand`).not.toBeNull();
    // The gallery reserves a 2rem column; the mark fills 1.5rem of it and takes
    // no padding, so the glyph is the row's only vertical rhythm.
    expect(brand.getBoundingClientRect().width).toBe(24);
    expect(getComputedStyle(brand).padding).toBe('0px');
    expect(brand.closest<HTMLElement>('.flower-settings-provider-brand')!.getBoundingClientRect().width).toBe(32);
    if (['openrouter', 'xai', 'ollama'].includes(value)) {
      expect(getComputedStyle(brand).color).toBe(getComputedStyle(models.querySelector('.flower-settings-provider-title > span')!).color);
    }
  }
  await page.screenshot();
});

it.each([1280, 390])('keeps settings disclosure targets padded and usable at %ipx', async width => {
  await mount(width);
  const media = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  for (const id of ['connection', 'agent', 'codespaces'] as const) {
    const panel = await openSection(id);
    const summaries = [...panel.querySelectorAll<HTMLElement>('.settings-technical-details > summary')].filter(element => element.getClientRects().length);
    expect(summaries.length, `${id} has a visible disclosure`).toBeGreaterThan(0);
    for (const summary of summaries) {
      const style = getComputedStyle(summary);
      expect(parseFloat(style.paddingLeft)).toBeGreaterThanOrEqual(8);
      expect(parseFloat(style.paddingRight)).toBeGreaterThanOrEqual(8);
      expect(summary.getBoundingClientRect().height).toBeGreaterThanOrEqual(32);
      expect(style.cursor).toBe('pointer');
      const details = summary.parentElement as HTMLDetailsElement;
      const wasOpen = details.open;
      summary.focus();
      await userEvent.keyboard('{Enter}');
      expect(details.open).toBe(!wasOpen);
      expect(getComputedStyle(summary).outlineStyle).toBe('solid');
      await userEvent.keyboard('{Enter}');
      expect(details.open).toBe(wasOpen);
    }
    try {
      await media.emulateTouchInput(true);
      for (const summary of summaries) expect(summary.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    } finally { await media.emulateTouchInput(false); }
    expectNoOverflow(panel);
  }
  // The Flower section discloses per provider rather than through the technical
  // details block, so its own control carries the same target contract.
  const models = await openSection('flower_providers');
  const disclosures = [...models.querySelectorAll<HTMLButtonElement>('.flower-settings-provider-disclosure')];
  expect(disclosures.length, 'ai has a visible disclosure').toBeGreaterThan(0);
  for (const disclosure of disclosures) {
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(getComputedStyle(disclosure).cursor).toBe('pointer');
    expect(disclosure.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
    disclosure.focus();
    await userEvent.keyboard('{Enter}');
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(getComputedStyle(disclosure).outlineStyle).toBe('solid');
    await userEvent.keyboard('{Enter}');
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
  }
  try {
    await media.emulateTouchInput(true);
    for (const disclosure of disclosures) expect(disclosure.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  } finally { await media.emulateTouchInput(false); }
  expectNoOverflow(models);
});

it.each([false, true])('keeps value copying quiet, discoverable and stationary (dark=%s)', async dark => {
  await mount(1280, dark);
  const panel = await openSection('connection');
  const button = panel.querySelector<HTMLButtonElement>('.settings-copy-value button')!;
  const value = panel.querySelector('.settings-copy-value code')!;
  const idle = button.getBoundingClientRect().toJSON();
  const valueBounds = value.getBoundingClientRect().toJSON();
  expect(idle.height).toBeGreaterThanOrEqual(28);
  expect(idle.width).toBeGreaterThanOrEqual(28);
  expect(button.textContent?.trim()).toBe('');
  expect(button.getAttribute('aria-label')).toMatch(/^Copy .+/);
  expect(getComputedStyle(button).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(getComputedStyle(button).color).not.toBe(getComputedStyle(value).color);
  expect(getComputedStyle(button).opacity).toBe('1');
  expect(getComputedStyle(button).cursor).toBe('pointer');
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  try {
    await userEvent.click(button);
    expect(write).toHaveBeenCalledWith(value.textContent);
    await expect.poll(() => button.getAttribute('title')).toBe('Copied');
    expect(button.getBoundingClientRect().toJSON()).toEqual(idle);
    expect(value.getBoundingClientRect().toJSON()).toEqual(valueBounds);
  } finally { write.mockRestore(); }
});

it('keeps copy actions reachable by keyboard and touch without enlarging the glyph', async () => {
  await mount(390);
  const panel = await openSection('config');
  const button = panel.querySelector<HTMLButtonElement>('.settings-copy-value button')!;
  await userEvent.tab();
  button.focus();
  expect(button.matches(':focus-visible')).toBe(true);
  await expect.poll(() => getComputedStyle(button).boxShadow).not.toBe('none');
  const media = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  try {
    await media.emulateTouchInput(true);
    expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(button.querySelector('svg')!.getBoundingClientRect().width).toBe(12);
    expectNoOverflow(panel);
  } finally { await media.emulateTouchInput(false); }
});

it('keeps the local debug console switch usable while disconnected', async () => {
  await mount();
  Object.assign(fixture.context, { canInteract: () => false, protocol: { status: () => 'disconnected' } });
  const panel = await openSection('debug_console');
  const toggle = panel.querySelector<HTMLInputElement>('[role=switch]')!;
  expect(toggle.disabled).toBe(false);
  await userEvent.click(toggle.labels![0]);
  expect(fixture.context.env.debugConsoleEnabled()).toBe(true);
});

it.each(['loading', 'missing', 'failed'] as const)('shows a distinct config path state while %s', async state => {
  await mount();
  Object.assign(fixture.context.settings, { loading: state === 'loading', error: state === 'failed' ? new Error('Read interrupted') : null });
  fixture.context.mutateSettings({ ...fixture.settings(), config_path: '' });
  const panel = await openSection('config');
  expect(panel.textContent).toContain({ loading: 'Loading', missing: 'Not provided', failed: 'Could not read settings' }[state]);
  expect(panel.querySelector('.redeven-copy-action')).toBeNull();
});

it('keeps long configuration paths with their copy action in the value column', async () => {
  await mount();
  const panel = await openSection('config');
  const code = panel.querySelector('code')!;
  const control = code.closest('.floe-setting-row__control');
  expect(control).not.toBeNull();
  expect(control?.querySelector('button')).not.toBeNull();
  expect(code.textContent).toBe(fixture.settings().config_path);
  expect(panel.querySelector('.floe-setting-row__children')).toBeNull();
});

it('places root identity and permission controls in separate aligned columns', async () => {
  await mount();
  const panel = await openSection('runtime');
  const roots = [...panel.querySelectorAll<HTMLElement>('.runtime-filesystem-root')];
  expect(roots).toHaveLength(3);
  for (const root of roots) {
    const label = root.querySelector('.floe-setting-row__label')!;
    const controls = root.querySelector('.floe-setting-row__control')!;
    expect(label).not.toBeNull();
    expect(controls).not.toBeNull();
    expect(label.textContent).not.toContain('Write');
    expect(controls.getBoundingClientRect().left).toBeGreaterThan(label.getBoundingClientRect().right);
  }
});

it('keeps version actions compact and installation paths inside one closed disclosure', async () => {
  await mount();
  const panel = await openSection('codespaces');
  const rows = [...panel.querySelectorAll<HTMLElement>('.redeven-settings-version-row')];
  expect(rows).toHaveLength(2);
  for (const row of rows) {
    expect(row.textContent).not.toContain('/Users/');
    expect(row.querySelector('.floe-setting-row__control')).not.toBeNull();
    expect(row.getBoundingClientRect().height).toBeLessThan(100);
  }
  expect(rows[0].querySelectorAll('button')).toHaveLength(0);
  const details = panel.querySelector<HTMLDetailsElement>('details.code-runtime-details')!;
  expect(details.open).toBe(false);
  expect(details.textContent).toContain('/versions/4.108.2/bin/code-server');
  await userEvent.click(details.querySelector('summary')!);
  expect(details.open).toBe(true);
  expectNoOverflow(panel);
});

it('pairs custom port fields in the value column without duplicating the range', async () => {
  await mount();
  const panel = await openSection('codespaces');
  const min = panel.querySelector<HTMLInputElement>('#settings-port-min')!;
  const max = panel.querySelector<HTMLInputElement>('#settings-port-max')!;
  expect(min.closest('.floe-setting-row__control')).toBe(max.closest('.floe-setting-row__control'));
  expect(min.closest('.floe-setting-row__control')).not.toBeNull();
  expect(Math.abs(min.getBoundingClientRect().top - max.getBoundingClientRect().top)).toBeLessThan(1);
  expect(min.closest('.floe-setting-row')?.querySelector('code')).toBeNull();
});

it.each([1280, 1024, 768, 390, 320])('keeps legacy runtime sections readable without overflow at %ipx', async (width) => {
  await mount(width);
  // Injected domain panels are covered by the actual EnvSettingsDialog suite.
  for (const item of SETTINGS_NAV_ITEMS.filter(item => ['connection', 'agent', 'runtime', 'codespaces', 'permission_policy', 'ai', 'flower_providers', 'flower_permissions', 'config', 'logging', 'debug_console'].includes(item.id))) {
    const panel = await openSection(item.id); expectNoOverflow(panel);
    const flower = item.id === 'ai' || item.id === 'flower_providers' || item.id === 'flower_permissions';
    expect(panel.querySelectorAll('h1')).toHaveLength(flower ? 0 : 1);
    // Page identity takes the floe heading step, not a product-local display size.
    if (!flower) {
      expect(getComputedStyle(panel.querySelector('h1')!).fontSize).toBe('16px');
      expect(getComputedStyle(panel.querySelector('h1')!).fontWeight).toBe('500');
    } else expect(!!panel.querySelector('.flower-settings-policy-section')).toBe(item.id === 'flower_permissions');
    for (const description of panel.querySelectorAll('.floe-setting-row__label p')) {
      expect(getComputedStyle(description).fontSize).toBe('12px');
    }
    for (const description of panel.querySelectorAll('.floe-settings-section__heading > p')) {
      expect(getComputedStyle(description).fontSize).toBe('12px');
    }
    if (item.id === 'config') {
      expect(getComputedStyle(panel.querySelector('code')!).fontSize).toBe('12px');
    }
    if (width === 1280) {
      const content = panel.querySelector<HTMLElement>('.redeven-settings-page')!;
      expect(getComputedStyle(content).maxWidth).toBe('980px');
      expect(getComputedStyle(content).padding).toBe('24px 24px 48px');
      for (const list of content.querySelectorAll<HTMLElement>('.floe-settings-list')) {
        expect(getComputedStyle(list).borderRadius).toBe('10px');
      }
      await page.screenshot();
    }
  }
});

it('prioritizes current connection and workload while disclosing identifiers and maintenance metadata', async () => {
  await mount(1280);
  const connection = await openSection('connection');
  const details = connection.querySelector<HTMLDetailsElement>('.connection-details')!;
  expect(details.open).toBe(false);
  expect(details.textContent).toContain('env_design_workspace');
  expect(details.textContent).toContain('runtime_macos_arm64');
  expect(connection.textContent).not.toContain('Connection information incomplete');
  fixture.context.mutateSettings({ ...fixture.settings(), connection: { direct: { artifact_provisioned: false } } } as typeof fixture.settings extends () => infer T ? T : never);
  await expect.element(page.getByText('Connected', { exact: true })).toBeVisible();
  const runtime = await openSection('agent');
  expect(runtime.querySelectorAll('.runtime-status-summary > .redeven-setting-row')).toHaveLength(4);
  const runtimeDetails = runtime.querySelector<HTMLDetailsElement>('.runtime-status-details')!;
  expect(runtimeDetails.open).toBe(false);
  expect(runtimeDetails.textContent).toContain('release-2026-09');
  expect(runtimeDetails.textContent).toContain('Runtime protocol');
});

it('edits directory identity separately and confirms write permission before saving', async () => {
  await mount();
  await openSection('runtime');
  const before = fixture.settings().runtime.filesystem_scope!.roots;
  await page.getByRole('button', { name: 'Edit directory', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Path', exact: true }).fill('/workspace/edited');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(fixture.settings().runtime.filesystem_scope!.roots).toEqual(before);
  await page.getByRole('button', { name: 'Edit directory', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Path', exact: true }).fill('/workspace/edited');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => fixture.settings().runtime.filesystem_scope!.roots[2].path).toBe('/workspace/edited');
  await page.getByText('Allow writes', { exact: true }).click();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  expect(fixture.settings().runtime.filesystem_scope!.roots[2].permissions.write).toBe(false);
  await page.getByRole('dialog').getByRole('button', { name: 'Allow writes', exact: true }).click();
  await expect.poll(() => fixture.settings().runtime.filesystem_scope!.roots[2].permissions.write).toBe(true);
  fixture.setCanAdmin(false);
  await expect.element(page.getByRole('switch', { name: 'Allow writes', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('button', { name: 'Edit directory', exact: true })).toBeDisabled();
});

it('keeps provider diagnostics closed without hiding their actions', async () => {
  await mount();
  const models = await openSection('flower_providers');
  const provider = models.querySelector<HTMLElement>('.flower-settings-provider-details')!;
  // The card keeps its model table mounted but inert until the reader opens it,
  // so the actions beside it never move and the table stays out of the tab order.
  expect(provider.getAttribute('data-state')).toBe('closed');
  expect(provider.getAttribute('aria-hidden')).toBe('true');
  expect(provider.hasAttribute('inert')).toBe(true);
  expect(provider.getBoundingClientRect().height).toBeLessThanOrEqual(1);
  await expect.element(page.getByRole('button', { name: 'Edit provider', exact: true })).toBeVisible();

});

it('cancels a new directory without saving an empty filesystem root', async () => {
  await mount();
  await openSection('runtime');
  await page.getByRole('button', { name: 'Add Root', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Path', exact: true }).fill('/workspace/draft');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(fixture.requests.filter(request => request.url.endsWith('/api/settings'))).toHaveLength(0);
  expect(fixture.settings().runtime.filesystem_scope!.roots).toHaveLength(3);
});

it('saves permission table changes, narrows grants to the ceiling, and prevents reader edits', async () => {
  await mount();
  await openSection('permission_policy');
  const write = page.getByRole('checkbox', { name: 'user_design_reviewer: Write', exact: true });
  await userEvent.click(host.querySelector<HTMLInputElement>('input[aria-label="user_design_reviewer: Write"]')!.closest('label')!);
  await expect.poll(() => fixture.settings().permission_policy?.by_user?.user_design_reviewer.write).toBe(true);
  await userEvent.click([...host.querySelectorAll('.settings-permission-ceiling label')].find(label => label.textContent === 'Write')!);
  await expect.element(write).toBeChecked();
  await page.getByRole('button', { name: 'Apply limit', exact: true }).click();
  await expect.element(write).toBeDisabled();
  await expect.element(write).not.toBeChecked();
  await expect.poll(() => fixture.settings().permission_policy?.by_user?.user_design_reviewer.write).toBe(false);
  expect(fixture.settings().permission_policy?.local_max?.write).toBe(false);
  fixture.setCanAdmin(false);
  await expect.element(page.getByRole('textbox', { name: 'User', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('checkbox', { name: 'Read', exact: true })).toBeDisabled();
});

it('selects default Flower permissions with the keyboard and saves the chosen policy', async () => {
  await mount();
  await openSection('flower_permissions');
  const selected = page.getByRole('radio', { name: /Approval required/ });
  await expect.element(selected).toBeVisible();
  await selected.click();
  await userEvent.keyboard('{ArrowDown}');
  await expect.poll(() => fixture.settings().ai?.permission_type).toBe('workspace');
  await userEvent.keyboard('{ArrowDown}');
  await page.getByRole('button', { name: 'Switch to auto approval' }).click();
  await expect.poll(() => fixture.settings().ai?.permission_type).toBe('auto_approval');
  await userEvent.keyboard('{ArrowDown}');
  await expect.poll(() => fixture.settings().ai?.permission_type).toBe('full_access');
  expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
  fixture.setCanAdmin(false);
  await expect.element(selected).toBeDisabled();
});

it('retains drafts and scroll position when navigating, and saves real settings values', async () => {
  await mount();
  host.style.height = '480px';
  const panel = await openSection('runtime');
  const home = page.getByPlaceholder('/home/user');
  await home.fill('/workspace/new-home');
  panel.scrollTop = 120;
  const scrollTop = panel.scrollTop;
  expect(scrollTop).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Logging', exact: true }).click();
  await expect.element(page.getByTestId('settings-section-logging').getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Shell & Workspace', exact: true }).click();
  await expect.element(home).toBeVisible();
  await expect.element(home).toHaveValue('/workspace/new-home');
  expect(panel.scrollTop).toBe(scrollTop);
  await expect.poll(() => fixture.settings().runtime.agent_home_dir).toBe('/workspace/new-home');
});

it('opens every provider type at a mobile width with a reachable footer', async () => {
  await mount(390);
  await openSection('flower_providers');
  await page.getByRole('button', { name: 'Add provider', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  const choices = [...document.querySelectorAll<HTMLButtonElement>('.flower-provider-choice')];
  expect(choices.length, 'every provider type is offered').toBeGreaterThan(1);
  for (const choice of choices) {
    await userEvent.click(choice);
    expect(choice.getAttribute('aria-current'), `${choice.getAttribute('aria-label')} is the active type`).toBe('true');
    const element = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
    // Below the picker breakpoint the workspace stacks, so the type picker sits
    // above the form instead of eating a fixed 12rem column out of a phone width.
    const picker = element.querySelector<HTMLElement>('.flower-provider-picker')!;
    const detail = element.querySelector<HTMLElement>('.flower-provider-detail')!;
    expect(detail.getBoundingClientRect().top).toBeGreaterThanOrEqual(picker.getBoundingClientRect().bottom - 1);
    const save = [...element.querySelectorAll('button')].find((item) => item.textContent?.includes('Save provider'))!;
    expect(save.getBoundingClientRect().bottom).toBeLessThanOrEqual(800);
  }
  await page.screenshot();
});

it('keeps Flower defaults and runtime diagnostics reachable and respects read-only state', async () => {
  await mount(1280, true);
  await openSection('flower_permissions');
  await expect.element(page.getByText('Approval required', { exact: true })).toBeVisible();
  const health = await openSection('flower_recovery');
  await expect.element(page.getByText('Status', { exact: true })).toBeVisible();
  expect(health.textContent).not.toContain('View backups');
  await page.screenshot();
  fixture.setCanAdmin(false);
  await openSection('runtime');
  await expect.element(page.getByPlaceholder('/home/user')).toBeDisabled();
});

it('navigates through the mobile section picker to models and runtime diagnostics', async () => {
  await mount(390);
  await page.getByRole('combobox', { name: 'Settings', exact: true }).click();
  await page.getByRole('option', { name: 'Models', exact: true }).click();
  await expect.element(page.getByTestId('settings-section-ai')).toBeVisible();
  await page.getByRole('combobox', { name: 'Settings', exact: true }).click();
  await page.getByRole('option', { name: 'Providers', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Add provider', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Settings', exact: true }).click();
  await page.getByRole('option', { name: 'Permissions', exact: true }).click();
  await expect.element(page.getByRole('radio', { name: 'Approval required' })).toBeVisible();
  fixture.setReadinessSnapshot({ state: 'blocked', reason_code: 'store_integrity_error', retryable: false, safe_to_retry: false });
  await page.getByRole('combobox', { name: 'Settings', exact: true }).click();
  await page.getByRole('option', { name: 'Flower diagnostics', exact: true }).click();
  await expect.element(page.getByText('Status', { exact: true })).toBeVisible();
});

it('submits logging and port values using the flat settings API contract', async () => {
  await mount();
  await openSection('logging');
  await page.getByRole('combobox', { name: 'Format', exact: true }).click();
  await page.getByRole('option', { name: 'text', exact: true }).click();
  await expect.poll(() => fixture.settings().logging.log_format).toBe('text');
  await openSection('codespaces');
  await page.getByRole('spinbutton', { name: 'Starting port', exact: true }).fill('22000');
  await page.getByRole('spinbutton', { name: 'Ending port', exact: true }).fill('23000');
  await expect.poll(() => fixture.settings().codespaces.code_server_port_min).toBe(22000);
  await expect.poll(() => fixture.settings().codespaces.code_server_port_max).toBe(23000);
  await userEvent.click(page.getByRole('checkbox', { name: 'Use default port range', exact: true }).element().closest('label')!);
  await expect.poll(() => fixture.settings().codespaces.code_server_port_min).toBe(0);
});

it.each([1280, 390, 320])('keeps a failed autosave draft and field geometry until explicit retry at %ipx', async width => {
  const warnings = vi.spyOn(console, 'warn');
  await mount(width);
  await openSection('runtime');
  const field = host.querySelector<HTMLInputElement>('input[placeholder="/home/user"]')!;
  const geometry = field.getBoundingClientRect().toJSON();
  fixture.setSaveError('Workspace is unavailable');
  await page.getByPlaceholder('/home/user').fill('/workspace/unavailable');
  await expect.poll(() => fixture.requests.filter(request => request.url.endsWith('/api/settings')).length).toBe(1);
  await expect.poll(() => host.textContent).toContain('Workspace is unavailable');
  expect(field.getBoundingClientRect().toJSON()).toEqual(geometry);
  await page.getByRole('button', { name: /Shell & Workspace: Workspace is unavailable/ }).click();
  await expect.element(page.getByRole('dialog')).toHaveTextContent('Workspace is unavailable');
  await new Promise((resolve) => setTimeout(resolve, 1600));
  expect(fixture.requests.filter((request) => request.url.endsWith('/api/settings'))).toHaveLength(1);
  await expect.element(page.getByPlaceholder('/home/user')).toHaveValue('/workspace/unavailable');
  fixture.setSaveError(null);
  await page.getByRole('dialog').getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.poll(() => fixture.settings().runtime.agent_home_dir).toBe('/workspace/unavailable');
  expect(host.querySelector('input[placeholder="/home/user"]')).toBe(field);
  expect(field.getBoundingClientRect().toJSON()).toEqual(geometry);
  expect(warnings.mock.calls.filter(([message]) => String(message).includes('computations created outside'))).toHaveLength(0);
});


it('keeps an incomplete or reversed port range local until both ports are valid', async () => {
  await mount(390);
  const panel = await openSection('codespaces');
  const start = page.getByRole('spinbutton', { name: 'Starting port', exact: true });
  for (const value of ['', '1023', '21000', '22000', '20000.5']) {
    await start.fill(value);
    expect(panel.querySelector('#settings-port-min')?.getAttribute('aria-invalid')).toBe('true');
  }
  await new Promise(resolve => setTimeout(resolve, 800));
  expect(fixture.requests.filter(request => request.init.method === 'PUT')).toHaveLength(0);
  await start.fill('20007');
  await expect.poll(() => fixture.settings().codespaces.code_server_port_min).toBe(20007);
});

it('requires confirmation of a changed writable path and preserves the original on cancel', async () => {
  await mount(390);
  const settings = fixture.settings();
  const { runtime } = settings;
  const scope = runtime.filesystem_scope!;
  const original = { ...scope.roots[2], permissions: { read: true, write: true } };
  const roots = scope.roots.map(root => root.id === original.id ? original : root);
  fixture.context.mutateSettings({ ...settings, runtime: { ...runtime, filesystem_scope: { ...scope, roots } } });
  await openSection('runtime');
  for (const choice of ['Cancel', 'Allow writes']) {
    await page.getByRole('button', { name: 'Edit directory', exact: true }).click();
    await page.getByRole('dialog').getByRole('textbox', { name: 'Path', exact: true }).fill('/workspace/writable');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.element(page.getByRole('dialog')).toHaveTextContent('/workspace/writable');
    await page.getByRole('dialog').getByRole('button', { name: choice, exact: true }).click();
    if (choice === 'Cancel') {
      expect(fixture.settings().runtime.filesystem_scope!.roots[2]).toEqual(original);
      expect(fixture.requests.filter(request => request.init.method === 'PUT')).toHaveLength(0);
    }
  }
  await expect.poll(() => fixture.settings().runtime.filesystem_scope!.roots[2]).toMatchObject({ ...original, path: '/workspace/writable' });
});

it('samples active work when opening a maintenance confirmation and distinguishes a missing sample from zero', async () => {
  await mount();
  const refresh = vi.fn(async () => null);
  Object.assign(fixture.context.runtimeUpdate.version, { refetchCurrentVersion: refresh });
  fixture.context.runtimeService = () => undefined;
  const agent = await openSection('agent');
  expect(agent.textContent).not.toContain('No active work');
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await expect.element(page.getByRole('dialog')).toHaveTextContent('Unknown');
  expect(refresh).toHaveBeenCalled();
});

it.each(['runtime', 'codespaces', 'logging'] as const)('serializes %s drafts edited while a save is pending', async section => {
  await mount();
  const save = fixture.context.saveSettings;
  let release!: () => void;
  const first = new Promise<void>(resolve => { release = resolve; });
  fixture.context.saveSettings = vi.fn(async patch => {
    await first;
    return save(patch);
  });
  await openSection(section);
  const change = async (second: boolean) => {
    if (section === 'runtime') await page.getByPlaceholder('/bin/bash').fill(second ? '/bin/sh' : '/bin/bash');
    if (section === 'codespaces') await page.getByRole('spinbutton', { name: 'Starting port', exact: true }).fill(second ? '20002' : '20001');
    if (section === 'logging') {
      await page.getByRole('combobox', { name: second ? 'Level' : 'Format', exact: true }).click();
      await page.getByRole('option', { name: second ? 'debug' : 'text', exact: true }).click();
    }
  };
  await change(false);
  await expect.poll(() => vi.mocked(fixture.context.saveSettings).mock.calls.length).toBe(1);
  await change(true);
  release();
  await expect.poll(() => fixture.requests.filter(request => request.init.method === 'PUT').length).toBe(2);
  const { runtime, codespaces, logging } = fixture.settings();
  if (section === 'runtime') expect(runtime.shell).toBe('/bin/sh');
  if (section === 'codespaces') expect(codespaces.code_server_port_min).toBe(20002);
  if (section === 'logging') expect(logging).toEqual({ log_level: 'debug', log_format: 'text' });
});

it('keeps port editing available while a failed editor status read can be retried', async () => {
  await mount();
  const retry = vi.fn(async () => undefined);
  fixture.context.refreshCodeRuntimeStatus = retry;
  Object.assign(fixture.context.codeRuntimeStatus, { error: new Error('Editor offline') });
  const panel = await openSection('codespaces');
  expect(panel.querySelector('[role=alert]')?.textContent).toContain('Editor offline');
  expect(panel.querySelector<HTMLInputElement>('#settings-port-min')?.disabled).toBe(false);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  expect(retry).toHaveBeenCalledOnce();
});
