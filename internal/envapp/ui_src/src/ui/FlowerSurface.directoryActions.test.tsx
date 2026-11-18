// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adapter, deferred, flush, liveBootstrap, renderSurfaceWithAdapter, thread, waitFor,
} from './FlowerSurface.navigation.testHarness';
import type { FlowerSurfaceAdapter } from '../../../../flower_ui/src';

afterEach(() => vi.unstubAllGlobals());

function openMenu(target: HTMLElement): void {
  target.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, clientX: 120, clientY: 100,
  }));
}

function menuAction(label: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
    .find((item) => item.querySelector('span')?.textContent?.trim() === label);
  expect(button, label).toBeTruthy();
  return button!;
}

async function fixture(overrides: Partial<FlowerSurfaceAdapter> = {}) {
  const a = thread({ thread_id: 'directory-a', title: 'Task A', working_dir: '/workspace/a' });
  const b = thread({ thread_id: 'directory-b', title: 'Task B', working_dir: '/workspace/中文 folder\'s;$HOME' });
  const openFiles = vi.fn(async () => undefined);
  const openTerminal = vi.fn(async () => undefined);
  const loadThread = vi.fn(async (id: string) => liveBootstrap(id === a.thread_id ? a : b));
  const surface = renderSurfaceWithAdapter({
    ...adapter(), listThreads: async () => [a, b], loadThread,
    openWorkingDirectoryInFileBrowser: openFiles,
    openWorkingDirectoryInTerminal: openTerminal,
    ...overrides,
  });
  await waitFor(() => Boolean(surface.querySelector('[data-thread-id="directory-a"] button')));
  (surface.querySelector('[data-thread-id="directory-a"] button') as HTMLButtonElement).click();
  await waitFor(() => surface.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === a.thread_id
    && !surface.querySelector('main')?.hasAttribute('data-flower-pending-thread-id')
    && surface.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false');
  return { surface, a, b, openFiles, openTerminal, loadThread };
}

describe('Flower working directory actions', () => {
  it('opens a managed thread through its task file owner and omits unavailable terminal routing', async () => {
    const owned = thread({ thread_id: 'directory-b', title: 'Private files', working_dir: '/state/task-files/b/scratch', project_dir: '/project' });
    const loadTaskFiles = vi.fn(async () => ({ files: [], working: [], working_path: '/state/task-files/b', working_files: 0, working_bytes: 0, working_truncated: false, can_clean: true, state_in_workspace: false }));
    const { surface, openFiles, openTerminal } = await fixture({ listThreads: async () => [thread({ thread_id: 'directory-a' }), owned], loadThread: async id => liveBootstrap(id === owned.thread_id ? owned : thread({ thread_id: id })), loadTaskFiles });
    openMenu(surface.querySelector('[data-thread-id="directory-b"]')!);
    expect([...document.querySelectorAll('[role=menuitem]')].some(item => item.textContent?.includes('Open terminal'))).toBe(false);
    menuAction('Open folder').click();
    await waitFor(() => loadTaskFiles.mock.calls.length > 0);
    expect(loadTaskFiles).toHaveBeenCalledWith(owned.thread_id, undefined, expect.any(AbortSignal));
    expect(openFiles).not.toHaveBeenCalled();
    expect(openTerminal).not.toHaveBeenCalled();
    expect(surface.querySelector('.flower-chat-header .flower-working-directory-browse')).toBeNull();
  });

  it('copies a message through its existing copy boundary without selecting text first', async () => {
    const selected = thread({ thread_id: 'directory-a', title: 'Message menu', working_dir: '/workspace/a', messages: [{
      id: 'answer', role: 'assistant', content: 'A **formatted** answer', created_at_ms: 1, status: 'complete',
    }] });
    const { surface } = await fixture({ listThreads: async () => [selected], loadThread: async () => liveBootstrap(selected) });
    const row = surface.querySelector<HTMLElement>('[data-flower-message-id="answer"]')!;
    expect(row).not.toBeNull();
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    window.getSelection()?.removeAllRanges();
    openMenu(row.querySelector<HTMLElement>('.flower-message-bubble') ?? row);
    menuAction('Copy message').click();
    await flush();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('A **formatted** answer');
  });
  it('keeps thread files unavailable without an owner instead of opening a generic path', async () => {
    const { surface, openFiles, openTerminal } = await fixture();
    expect(surface.querySelector('.flower-chat-header .flower-working-directory-browse')).toBeNull();
    openMenu(surface.querySelector('[data-thread-id="directory-b"]')!);
    const browse = menuAction('Open folder');
    expect(browse.getAttribute('aria-disabled')).toBe('true');
    browse.click();
    expect(openFiles).not.toHaveBeenCalled();
    expect(openTerminal).not.toHaveBeenCalled();
  });

  it('copies the selected thread working path without confusing its project', async () => {
    const { surface, a } = await fixture();
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    openMenu(surface.querySelector('.flower-chat-transcript')!);
    menuAction('Copy path').click();
    await flush();
    expect(writeText).toHaveBeenCalledWith(a.working_dir);
  });

  it('keeps links and editable controls under their own context-menu ownership', async () => {
    const { surface } = await fixture();
    const transcript = surface.querySelector('.flower-chat-transcript')!;
    for (const tag of ['a', 'input', 'textarea']) {
      const control = document.createElement(tag);
      if (control instanceof HTMLAnchorElement) control.href = 'https://example.com';
      transcript.appendChild(control);
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      control.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(document.querySelector('[role="menu"]')).toBeNull();
    }
  });

  it('copies the exact local selection captured before the menu receives focus', async () => {
    const { surface } = await fixture();
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const transcript = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const text = document.createElement('p');
    text.textContent = '  selected text\nwith whitespace  ';
    transcript.appendChild(text);
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const expected = selection.toString();
    openMenu(text);
    selection.removeAllRanges();
    menuAction('Copy').click();
    await flush();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it('does not copy a selection from another surface or close on an automatic transcript scroll', async () => {
    const { surface } = await fixture();
    const outside = document.createElement('p');
    outside.textContent = 'Another widget';
    document.body.appendChild(outside);
    const range = document.createRange();
    range.selectNodeContents(outside);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const transcript = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
    openMenu(transcript);
    const menu = document.querySelector('[role="menu"]');
    expect(Array.from(menu!.querySelectorAll('[role=menuitem]'))
      .map(item => item.querySelector('span')?.textContent?.trim())).not.toContain('Copy');
    transcript.dispatchEvent(new Event('scroll'));
    await flush();
    expect(document.querySelector('[role="menu"]')).toBe(menu);
    selection.removeAllRanges();
  });

  it('disables a pending transcript directory instead of using the previous thread path', async () => {
    const pending = deferred<ReturnType<typeof liveBootstrap>>();
    const { surface, openFiles } = await fixture({
      loadThread: async (id) => id === 'directory-b' ? pending.promise : liveBootstrap(thread({ thread_id: id, title: 'Task A', working_dir: '/workspace/a' })),
    });
    (surface.querySelector('[data-thread-id="directory-b"] button') as HTMLButtonElement).click();
    await waitFor(() => surface.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === 'directory-b');
    expect(surface.querySelector('.flower-working-directory-browse')).toBeNull();
    openMenu(surface.querySelector('.flower-chat-transcript')!);
    const browse = menuAction('Open folder');
    expect(browse.getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('.flower-directory-menu-path')?.textContent).not.toContain('/workspace/a');
    browse.click();
    expect(openFiles).not.toHaveBeenCalled();
    pending.resolve(liveBootstrap(thread({ thread_id: 'directory-b', title: 'Task B', working_dir: '/workspace/b' })));
    await flush();
  });

  it('allows authorized thread-file inspection with read-only conversation access', async () => {
    const loadTaskFiles = vi.fn(async () => ({ files: [], working: [], working_path: '/state/task-files/a', working_files: 0, working_bytes: 0, working_truncated: false, can_clean: false, state_in_workspace: false }));
    const { surface, openFiles, openTerminal } = await fixture({ canMutate: false, loadTaskFiles });
    openMenu(surface.querySelector('.flower-chat-transcript')!);
    menuAction('Open folder').click();
    await waitFor(() => loadTaskFiles.mock.calls.length > 0);
    expect(openFiles).not.toHaveBeenCalled();
    expect(openTerminal).not.toHaveBeenCalled();
  });

  it('dismisses the transcript menu when clicking elsewhere inside the transcript', async () => {
    const { surface } = await fixture();
    const transcript = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
    openMenu(transcript);
    expect(document.querySelector('[role="menu"]')).toBeTruthy();
    transcript.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await flush();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });
});
