import '../index.css';
import './flower-feature.css';

import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { adapter, openThreadStatus, renderSurfaceWithAdapter, waitFor } from './FlowerSurface.navigation.testHarness';

it('shows conversation files in status and returns keyboard focus from settings to More', async () => {
  await page.viewport(1280, 900);
  const runtime = renderSurfaceWithAdapter({ ...adapter(true), loadTaskFiles: vi.fn() });
  await page.getByRole('button', { name: 'Deploy plan', exact: false }).first().click();
  const bar = runtime.querySelector<HTMLElement>('.flower-chat-header')!;
  const more = page.elementLocator(bar).getByRole('button', { name: 'More actions', exact: true });
  await expect.element(more).toBeVisible();
  expect(bar.getBoundingClientRect().height).toBe(32);
  await openThreadStatus(runtime);
  const card = runtime.querySelector<HTMLElement>('.flower-transcript-region .flower-status-card')!;
  expect(card.querySelector<HTMLElement>('[aria-label="Conversation files"]')!.offsetHeight).toBeGreaterThanOrEqual(28);
  expect(bar.querySelector('[aria-label="Conversation files"]')).toBeNull();
  expect(card.querySelector('.flower-status-subagents')).toBeNull();
  expect(bar.contains(more.element())).toBe(true);
  more.element().focus();
  await userEvent.keyboard('{ArrowDown}');
  const settings = page.getByRole('menuitem', { name: 'Flower settings', exact: true });
  await expect.element(settings).toHaveFocus();
  expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('dialog', { name: 'Flower Settings', exact: true })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(more).toHaveFocus();
});

it('keeps the environment switch and duplicate browser entry out of basic settings', async () => {
  const runtime = renderSurfaceWithAdapter({ ...adapter(true),
    openComputerSettings: vi.fn(),
    computerManagement: { listCandidates: vi.fn(), selectCandidate: vi.fn(), loadAccess: vi.fn(), saveAccess: vi.fn() },
    saveComputerUseEnabled: vi.fn(),
  });
  await waitFor(() => !!runtime.querySelector('button[aria-label="Flower settings"]'));
  runtime.querySelector<HTMLButtonElement>('button[aria-label="Flower settings"]')!.click();
  await waitFor(() => !!document.querySelector('.flower-settings-providers-section'));
  const dialog = document.querySelector('.flower-settings-dialog')!;
  expect(dialog.textContent).not.toContain('Enable computer use');
  expect(dialog.textContent).not.toContain('Browser and desktop');
});

it('opens header settings in a dialog over the retained conversation and restores focus on Escape', async () => {
  await page.viewport(1280, 900);
  const surfaceAdapter = adapter(true);
  const runtime = renderSurfaceWithAdapter(surfaceAdapter);
  runtime.style.height = '760px';
  await waitFor(() => !!runtime.querySelector('.flower-composer textarea:not(:disabled)'));
  const editor = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(editor, 'Keep this conversation draft');
  editor.setSelectionRange(5, 9);
  const trigger = runtime.querySelector<HTMLButtonElement>('button[aria-label="Flower settings"]')!;
  await userEvent.click(trigger);
  await expect.element(page.getByRole('dialog', { name: 'Flower Settings', exact: true })).toBeVisible();
  expect(editor.isConnected).toBe(true);
  expect(editor.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(runtime.querySelector<HTMLElement>('[data-flower-panel="chat"]')!.hidden).toBe(false);
  expect(editor.closest('[inert]')).not.toBeNull();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !document.querySelector('.flower-settings-dialog'));
  expect(document.activeElement).toBe(trigger);
  expect(runtime.querySelector('.flower-composer textarea')).toBe(editor);
  expect(editor.value).toBe('Keep this conversation draft');
  expect([editor.selectionStart, editor.selectionEnd]).toEqual([5, 9]);
  expect(surfaceAdapter.loadThread).not.toHaveBeenCalled();
});

it('loads settings on first use and retains the form after closing the dialog', async () => {
  const runtime = renderSurfaceWithAdapter(adapter(true));
  await waitFor(() => Boolean(runtime.querySelector('button[aria-label="Flower settings"]')));
  expect(document.querySelector('.flower-settings-providers-section')).toBeNull();

  (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
  await waitFor(() => Boolean(document.querySelector('.flower-settings-providers-section')));
  const providers = document.querySelector('.flower-settings-providers-section')!;
  expect(providers.textContent).toContain('OpenAI');

  await userEvent.click(page.getByRole('button', { name: 'Close', exact: true }));
  await waitFor(() => !document.querySelector('.flower-settings-dialog'));
  await waitFor(() => Boolean(runtime.querySelector('.flower-chat-shell')));
  expect(providers.isConnected).toBe(true);
  (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
  expect(document.querySelector('.flower-settings-providers-section')).toBe(providers);
});
