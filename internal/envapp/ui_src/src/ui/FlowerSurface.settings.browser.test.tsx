import '../index.css';
import './flower-feature.css';

import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { sideConversationAdapter } from '../../../../flower_ui/src/sideConversation';
import { SettingsDialog } from '../../../../settings_ui/src/SettingsDialog';
import { SettingsPanelContext } from '../../../../settings_ui/src/SettingsPanelHost';
import { createSettingsSession } from '../../../../settings_ui/src/settingsSession';
import { TestFlowerSurface, adapter, liveBootstrap, openThreadStatus, renderSurfaceWithAdapter, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it.each(['unified', 'standalone'])('retains the docked status card and reading position behind %s settings', async mode => {
  await page.viewport(1800, 900);
  const seed = thread({ persistent_side_threads: 'create', messages: [{
    id: 'reply', turn_id: 'turn', role: 'assistant', status: 'complete', created_at_ms: 1,
    content: 'A paragraph in the conversation history.\n\n'.repeat(60),
  }] });
  const listRunningCommands = vi.fn(async (_id: string, _signal: AbortSignal) => []);
  const surface = { ...adapter(), listRunningCommands, listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed),
    sideConversations: { ...sideConversationAdapter(vi.fn(), vi.fn(), vi.fn()), list: async () => ({ threads: [] }) } };
  const session = createSettingsSession();
  const host = mode === 'unified' ? { ...session, register: () => vi.fn() } : undefined;
  const root = document.createElement('div');
  document.body.append(root);
  const dispose = render(() => <SettingsPanelContext.Provider value={host}>
    <div style={{ height: '820px' }} inert={session.present()}>
      <TestFlowerSurface adapter={surface} notify={vi.fn()} engaged transcriptVisible={!session.present()}
        focusThreadRequest={{ request_id: 'open', thread_id: seed.thread_id }} />
    </div>
    {host && <SettingsDialog open={!!session.target()} present={session.present()} onPresenceChange={session.setPresent}
      onClose={session.close} title="Settings" closeLabel="Close">
      <button onClick={() => session.open({ section: 'appearance' })}>Appearance</button>
    </SettingsDialog>}
  </SettingsPanelContext.Provider>, root);
  onTestFinished(() => { dispose(); root.remove(); });

  const node = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  await waitFor(() => !!node('.flower-status-panel .flower-side-trigger') && !!node('[data-flower-message-id="reply"]'));
  const card = node('.flower-status-panel');
  const viewport = node('.flower-chat-transcript');
  await waitFor(() => getComputedStyle(card).opacity === '1' && viewport.scrollTop > 200);
  viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, bubbles: true }));
  viewport.scrollTop -= 200;
  await waitFor(() => !!node('[data-flower-scroll-to-latest]'));
  const geometry = () => [node('.flower-transcript-stack').getBoundingClientRect().left,
    node('.flower-composer').getBoundingClientRect().left, viewport.scrollTop];
  const before = geometry();
  const inventory = listRunningCommands.mock.lastCall![1];
  expect(inventory.aborted).toBe(false);
  let frame = 0, maxShift = 0;
  const sample = () => {
    maxShift = Math.max(maxShift, ...geometry().map((value, index) => Math.abs(value - before[index])));
    frame = requestAnimationFrame(sample);
  };
  sample();
  onTestFinished(() => cancelAnimationFrame(frame));
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Flower settings', exact: true }).click();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  if (host) {
    expect(session.target()).toEqual({ section: 'ai' });
    await page.getByRole('button', { name: 'Appearance' }).click();
    expect(session.target()?.section).toBe('appearance');
  }
  expect(node('.flower-status-panel')).toBe(card);
  expect(card.closest('[inert]')).not.toBeNull();
  expect(inventory.aborted).toBe(true);
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  await waitFor(() => !card.closest('[inert]'));
  expect(node('.flower-status-panel')).toBe(card);
  expect(listRunningCommands.mock.lastCall![1].aborted).toBe(false);
  console.info('Settings geometry', { mode, maxShift });
  expect(maxShift).toBeLessThanOrEqual(1);
});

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
  await waitFor(() => !!document.querySelector('.flower-settings-current-model'));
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
  await page.getByRole('radio', { name: 'Providers', exact: true }).click();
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
