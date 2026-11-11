import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { FloeConfigProvider, NotificationProvider } from '@floegence/floe-webapp-core';
import { I18nProvider } from '../i18n';
import { writeStoredLanguagePreference } from '../i18n/storage';
import { PluginPanel } from './PluginPanel';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  document.documentElement.classList.remove('dark');
  writeStoredLanguagePreference('en-US');
});

async function mount(placement: 'activity' | 'workbench' | 'mobile', triggerTop = 80) {
  const host = document.createElement('div');
  document.body.append(host);
  const [open, setOpen] = createSignal(false);
  const [canManage, setCanManage] = createSignal(true);
  const create = vi.fn(), market = vi.fn(), install = vi.fn(), history = vi.fn();
  let trigger!: HTMLButtonElement;
  dispose = render(() => <FloeConfigProvider><I18nProvider><NotificationProvider>
    <div class={placement === 'workbench' ? 'workbench-surface' : undefined} style={{ position: 'relative', height: '100vh' }}
      data-floe-dialog-surface-host={placement === 'workbench' ? 'true' : undefined}
      data-floe-surface-portal-layer={placement === 'workbench' ? 'true' : undefined}>
      <button ref={trigger} style={placement === 'workbench' ? { position: 'absolute', bottom: '24px', left: '48%' } : { position: 'absolute', left: '8px', top: `${triggerTop}px` }} onClick={() => setOpen(true)}>Plugins</button>
      <PluginPanel open={open()} mobile={placement === 'mobile'} contentOnly={placement === 'mobile'}
        placement={placement === 'workbench' ? 'workbench' : 'activity'} trigger={trigger}
        model={{ loading: false, tiles: [] }} canManagePlugins={canManage()}
        onCreatePlugin={create} onOpenMarketplace={market} onInstallPlugin={install} onOpenDrafts={history}
        onClose={() => setOpen(false)} onOpenCenter={vi.fn()} onOpenPluginDetails={vi.fn()} onOpenPluginSurface={vi.fn()} />
    </div>
  </NotificationProvider></I18nProvider></FloeConfigProvider>, host);
  await expect.element(page.getByRole('button', { name: 'Plugins', exact: true })).toBeVisible();
  setOpen(true);
  await expect.element(page.getByRole('searchbox')).toBeVisible();
  return { open, setOpen, setCanManage, create, market, install, history };
}

it.each(['activity', 'workbench', 'mobile'] as const)('offers three add paths and direct history in the %s panel', async placement => {
  await page.viewport(placement === 'mobile' ? 390 : 1280, 800);
  const fixture = await mount(placement);
  for (const [label, action] of [['Create a plugin', fixture.create], ['Install from marketplace', fixture.market], ['Install from source', fixture.install]] as const) {
    fixture.setOpen(true);
    await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
    await expect.element(page.getByRole('menu', { name: 'Add plugin', exact: true })).toBeVisible();
    expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    expect(action).toHaveBeenCalledOnce();
    expect(fixture.open()).toBe(false);
  }
  fixture.setOpen(true);
  await page.getByRole('button', { name: 'Creation history', exact: true }).click();
  expect(fixture.history).toHaveBeenCalledOnce();
  expect(fixture.open()).toBe(false);
});

it.each(['activity', 'workbench', 'mobile'] as const)('dismisses the add menu without closing the %s panel or clearing search', async placement => {
  await page.viewport(placement === 'mobile' ? 390 : 1280, 800);
  const fixture = await mount(placement);
  await page.getByRole('searchbox').fill('Keep my search');
  const add = page.getByRole('button', { name: 'Add plugin', exact: true });
  await add.click();
  await userEvent.keyboard('{Escape}');
  await expect.element(add).toHaveFocus();
  await expect.element(page.getByRole('searchbox')).toHaveValue('Keep my search');
  expect(fixture.open()).toBe(true);
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(page.getByRole('menuitem', { name: 'Create a plugin', exact: true })).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(fixture.market).toHaveBeenCalledOnce();
  expect(fixture.create).not.toHaveBeenCalled();
});

it('removes management actions and any open menu when management access is lost', async () => {
  await page.viewport(1280, 800);
  const fixture = await mount('activity');
  await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
  fixture.setCanManage(false);
  await expect.element(page.getByRole('button', { name: 'Add plugin', exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', { name: 'Creation history', exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', { name: 'Plugin Center', exact: true })).toBeVisible();
});

it.each([
  { placement: 'activity', width: 1280, locale: 'zh-CN', dark: false },
  { placement: 'workbench', width: 1280, locale: 'de-DE', dark: true },
  { placement: 'mobile', width: 320, locale: 'zh-CN', dark: false },
] as const)('keeps the $placement header and add menu usable at $width in $locale', async ({ placement, width, locale, dark }) => {
  await page.viewport(width, 800);
  writeStoredLanguagePreference(locale);
  document.documentElement.classList.toggle('dark', dark);
  await mount(placement);
  const header = document.querySelector('header')!;
  if (placement !== 'mobile') await expect.poll(() => getComputedStyle(header.closest('.plugin-panel-surface')!).transform).toBe('matrix(1, 0, 0, 1, 0, 0)');
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  const search = page.getByRole('searchbox');
  await expect.element(search).toBeVisible();
  expect(document.querySelector('[data-plugin-launcher-search]')!.getBoundingClientRect().width).toBeGreaterThan(100);
  for (const button of header.querySelectorAll('button')) {
    expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(placement === 'mobile' ? 44 : 32);
  }
  await page.elementLocator(header.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!).click();
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  await expect.poll(() => getComputedStyle(menu).opacity).toBe('1');
  const rect = menu.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(width);
  for (const item of menu.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
    const box = item.getBoundingClientRect();
    if (placement === 'mobile') expect(box.height).toBeGreaterThanOrEqual(44);
    expect(item.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))).toBe(true);
  }
  await page.screenshot({ path: `__screenshots__/plugin-panel-actions-${placement}-${locale}.png` });
});

it.each([
  { placement: 'activity', locale: 'en-US' },
  { placement: 'activity', locale: 'zh-CN' },
  { placement: 'workbench', locale: 'en-US' },
] as const)('quickly labels the $placement toolbar above each icon in $locale', async ({ placement, locale }) => {
  await page.viewport(1280, 800);
  writeStoredLanguagePreference(locale);
  const fixture = await mount(placement, 360);
  const panel = document.querySelector<HTMLElement>('.plugin-panel-surface')!;
  await expect.poll(() => getComputedStyle(panel).transform).toBe('matrix(1, 0, 0, 1, 0, 0)');
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>('header button')];
  expect(buttons).toHaveLength(4);
  const bounds = buttons.map(button => button.getBoundingClientRect().toJSON());
  for (const [index, button] of buttons.entries()) {
    expect(button.hasAttribute('title')).toBe(false);
    await page.elementLocator(button).hover();
    // A native title or the default 300 ms delay cannot satisfy this interaction.
    await expect.poll(() => {
      const tooltip = document.querySelector<HTMLElement>('[role="tooltip"]:not([aria-hidden="true"])');
      return tooltip && getComputedStyle(tooltip).visibility === 'visible' ? tooltip.textContent : null;
    }, { timeout: 250, interval: 10 }).toBe(button.getAttribute('aria-label'));
    const tooltip = document.querySelector<HTMLElement>('[role="tooltip"]:not([aria-hidden="true"])')!;
    await expect.poll(() => getComputedStyle(tooltip).opacity).toBe('1');
    expect(tooltip.dataset.placement).toBe('top');
    expect(tooltip.offsetWidth - tooltip.clientWidth).toBeLessThanOrEqual(2);
    expect(tooltip.offsetHeight - tooltip.clientHeight).toBeLessThanOrEqual(2);
    expect(tooltip.getBoundingClientRect().bottom).toBeLessThanOrEqual(button.getBoundingClientRect().top);
    if (placement === 'activity') expect(Number(getComputedStyle(tooltip).zIndex)).toBeGreaterThan(3000);
    expect(button.getBoundingClientRect().toJSON()).toEqual(bounds[index]);
    if (index === 1) await page.screenshot({ path: `__screenshots__/plugin-panel-tooltip-${placement}-${locale}.png` });
    await page.getByRole('searchbox').hover();
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  }
  expect(fixture.open()).toBe(true);
});

it('labels keyboard focus and clears tooltips before opening the add menu or closing the panel', async () => {
  await page.viewport(1280, 800);
  const fixture = await mount('activity', 360);
  const add = document.querySelector<HTMLButtonElement>('header [aria-haspopup="menu"]')!;
  add.focus();
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('Add plugin');
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(page.getByRole('menuitem', { name: 'Create a plugin', exact: true })).toBeVisible();
  await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.elementLocator(add)).toHaveFocus();
  await userEvent.keyboard('{Tab}');
  await expect.element(page.getByRole('button', { name: 'Creation history', exact: true })).toHaveFocus();
  await expect.element(page.getByRole('tooltip')).toHaveTextContent('Creation history');
  fixture.setOpen(false);
  await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
});
