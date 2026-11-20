import '../index.css';
import './flower-feature.css';
import { page, userEvent } from 'vitest/browser';
import { it, expect, vi } from 'vitest';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it('browses private thread files through the authorized conversation panel', async () => {
  await page.viewport(1280, 900);
  const owned = thread({ thread_id: 'private', title: 'Private conversation', working_dir: '/state/task-files/private/scratch', project_dir: '/project' });
  const browse = vi.fn(async () => undefined), terminal = vi.fn(async () => undefined);
  const load = vi.fn(async () => ({ files: [], working: [{ path: owned.working_dir + '/evidence.txt', name: 'scratch/evidence.txt', size: 5 }], working_path: '/state/task-files/private', working_files: 1, working_bytes: 5, working_truncated: false, can_clean: true, state_in_workspace: false }));
  const surface = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [owned], loadThread: async () => liveBootstrap(owned), loadTaskFiles: load, openWorkingDirectoryInFileBrowser: browse, openWorkingDirectoryInTerminal: terminal }, { layout: true });
  surface.style.cssText = 'width:1280px;height:850px;position:relative';
  await waitFor(() => !!surface.querySelector('[data-thread-id=private] button'));
  await userEvent.click(surface.querySelector<HTMLButtonElement>('[data-thread-id=private] .flower-thread-card-menu-button')!);
  await waitFor(() => !!document.querySelector('[role=menu]'));
  expect([...document.querySelectorAll('[role=menuitem]')].some(item => item.textContent?.includes('Open terminal'))).toBe(false);
  const open = [...document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find(item => item.textContent?.trim() === 'Open folder')!;
  await userEvent.click(open);
  await waitFor(() => load.mock.calls.length > 0 && !!document.querySelector('.flower-task-working .flower-task-file-row'));
  const identity = document.querySelector('.flower-task-working .flower-task-file-identity')!;
  expect(identity.querySelector('.flower-task-file-name')?.textContent).toBe('evidence.txt');
  expect(identity.querySelector('.flower-task-file-directory')?.textContent).toBe('scratch');
  expect(identity.getAttribute('title')).toBe('scratch/evidence.txt');
  expect(browse).not.toHaveBeenCalled(); expect(terminal).not.toHaveBeenCalled();
  expect(surface.querySelector('.flower-chat-header .flower-working-directory-browse')).toBeNull();
  await page.screenshot({ path: '__screenshots__/flower-thread-private-files.png' });
});
