import '../index.css';
import './flower-feature.css';
import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, settingsSnapshot, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { DEFAULT_FLOWER_SURFACE_COPY as defaults } from '../../../../flower_ui/src/copy';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import { SUPPORTED_LOCALES } from './i18n/localeMeta';

function menuAction(label: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]'))
    .find(item => {
      const visible = item.cloneNode(true) as HTMLElement;
      visible.querySelectorAll('[aria-hidden=true], .sr-only').forEach(node => node.remove());
      return visible.textContent?.trim() === label;
    });
  expect(button, label).toBeTruthy();
  return button!;
}

describe('Flower conversation directory menus', () => {
  it('routes all header shortcuts by project path and never borrows a thread workspace', async () => {
    await page.viewport(1280, 900);
    const path = "/two/same folder's";
    const current = thread({ thread_id: 'current', project_dir: "/one/same folder's" });
    const other = thread({ thread_id: 'other', project_dir: path, working_dir: '/private/other' });
    const unbound = thread({ thread_id: 'unbound', project_dir: '', working_dir: '/private/unbound' });
    const loadThread = vi.fn(async (id: string) => liveBootstrap([current, other, unbound].find(item => item.thread_id === id)!));
    const browse = vi.fn(async () => {}), terminal = vi.fn(async () => {});
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    onTestFinished(() => writeText.mockRestore());
    const surface = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [current, other, unbound], loadThread,
      loadSettings: async () => ({ ...settingsSnapshot(), conversation_preferences: { revision: 1, reasoning_by_model: {}, working_dir: '/remembered' } }),
      openWorkingDirectoryInFileBrowser: browse, openWorkingDirectoryInTerminal: terminal,
    }, { layout: true });
    await userEvent.click(page.getByRole('radio', { name: defaults.threadList.viewByDirectory }));
    await userEvent.click(surface.querySelector<HTMLButtonElement>('[data-thread-id="current"] .flower-thread-card-select-button')!);
    await waitFor(() => surface.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    const open = async (directory: string) => {
      const toggle = page.getByRole('button', { name: directory || defaults.threadList.noDirectory, exact: true });
      await userEvent.click(toggle, { button: 'right' });
      expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe(directory || defaults.threadList.noDirectory);
    };
    const target = { source: 'directory_group', path };
    await open(path); await userEvent.click(menuAction(defaults.threadList.browseWorkingDirectory));
    expect(browse).toHaveBeenCalledExactlyOnceWith(target);
    await open(path); await userEvent.click(menuAction(defaults.threadList.openTerminalInWorkingDirectory));
    expect(terminal).toHaveBeenCalledExactlyOnceWith(target);
    await open(path); await userEvent.click(menuAction(defaults.threadList.copyWorkingDirectory));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(path);
    expect(surface.querySelector('main')?.dataset.flowerSelectedThreadId).toBe(current.thread_id);
    expect(loadThread.mock.calls.flat()).not.toContain(other.thread_id);
    await open(path); await userEvent.click(menuAction(defaults.chat.newChat));
    const draftFolder = () => surface.querySelector('.flower-working-directory-browse');
    await expect.poll(() => draftFolder()?.getAttribute('title')).toContain(path);
    await open('');
    for (const label of [defaults.threadList.browseWorkingDirectory, defaults.threadList.openTerminalInWorkingDirectory, defaults.threadList.copyWorkingDirectory]) {
      expect(menuAction(label).getAttribute('aria-disabled')).toBe('true');
    }
    await userEvent.click(menuAction(defaults.chat.newChat));
    expect(draftFolder()).toBeNull();
  });

  it.each(SUPPORTED_LOCALES.flatMap(locale => [false, true].map(saved => ({ locale, saved }))))(
    'renders concise $locale conversation actions without favorites (already saved: $saved)', async ({ locale, saved }) => {
    await page.viewport(1280, 900);
    const wasDark = document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', saved);
    onTestFinished(() => { document.documentElement.classList.toggle('dark', wasDark); });
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const selected = thread({ thread_id: 'directory-a', title: 'Current conversation', working_dir: '/workspace/a', project_dir: '/workspace/a' });
    const other = thread({ thread_id: 'directory-b', title: 'Other conversation', working_dir: '/workspace/b', project_dir: '/workspace/b' });
    const onSetFavorite = vi.fn(async () => undefined);
    const openFiles = vi.fn(async () => undefined);
    const openTerminal = vi.fn(async () => undefined);
    const loadThread = vi.fn(async (id: string) => liveBootstrap(id === selected.thread_id ? selected : other));
    const setThreadPinned = vi.fn(async (threadID: string, pinned: boolean) => pinned
      ? [{ thread_id: threadID, pinned_at_ms: 1, pin_rank: 0, settings_revision: 1 }] : []);
    const surface = renderSurfaceWithAdapterProps({ ...adapter(),
      listThreads: async () => [selected, other], loadThread, setThreadPinned,
      directoryFavorites: () => ({ paths: saved ? [selected.working_dir, other.working_dir] : [], editable: true, onSetFavorite }),
      openWorkingDirectoryInFileBrowser: openFiles, openWorkingDirectoryInTerminal: openTerminal,
      manageGoal: vi.fn(async () => { throw new Error('Unexpected goal mutation'); }),
    }, { layout: true, copy });
    surface.style.cssText = 'width:1280px;height:850px;position:relative;';
    await waitFor(() => !!surface.querySelector('[data-thread-id=directory-a] button'));
    await userEvent.click(surface.querySelector<HTMLButtonElement>('[data-thread-id=directory-a] .flower-thread-card-select-button')!);
    await waitFor(() => surface.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === selected.thread_id
      && surface.querySelector('main')?.getAttribute('data-flower-selected-thread-loading') === 'false');

    for (const entry of ['transcript', 'thread', 'more'] as const) {
      const row = surface.querySelector<HTMLElement>('[data-thread-id=directory-b]')!;
      if (entry === 'more') await userEvent.click(row.querySelector<HTMLButtonElement>('.flower-thread-card-menu-button')!);
      else {
        const target = entry === 'transcript' ? surface.querySelector<HTMLElement>('.flower-chat-transcript')! : row;
        target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 180 }));
      }
      await waitFor(() => !!document.querySelector('[role=menu]'));
      const labels = Array.from(document.querySelectorAll('[role=menuitem]')).map(item => item.textContent?.trim());
      expect(labels).not.toContain(copy.filesystemPicker.favoriteDirectory);
      expect(labels).not.toContain(copy.filesystemPicker.unfavoriteDirectory);
      const directoryButtons = [copy.threadList.browseWorkingDirectory, copy.threadList.openTerminalInWorkingDirectory, copy.threadList.copyWorkingDirectory].map(menuAction);
      const labelStarts: number[] = [];
      for (const button of directoryButtons) {
        const icon = button.querySelector('svg');
        expect(icon, button.textContent ?? '').not.toBeNull();
        const label = button.querySelector('span')!;
        expect(label.getBoundingClientRect().height).toBeLessThanOrEqual(Number.parseFloat(getComputedStyle(label).lineHeight) + 1);
        labelStarts.push(label.getBoundingClientRect().left);
        expect(icon!.getBoundingClientRect().width).toBeGreaterThan(0);
        expect(Math.abs(icon!.getBoundingClientRect().top + icon!.getBoundingClientRect().height / 2
          - label.getBoundingClientRect().top - label.getBoundingClientRect().height / 2)).toBeLessThan(1);
        expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
      }
      expect(Math.max(...labelStarts) - Math.min(...labelStarts)).toBeLessThan(1);
      await page.screenshot({ element: document.querySelector<HTMLElement>('[role=menu]')!,
        path: `__screenshots__/flower-directory-menu-${locale}-${entry}-${saved ? 'dark' : 'light'}.png` });
      if (locale === 'zh-CN' && saved && entry !== 'more') {
        await page.screenshot({ path: `__screenshots__/flower-directory-menu-context-${entry}-zh-CN-dark.png` });
      }
      for (const button of directoryButtons) {
        expect(button.getAttribute('aria-disabled')).not.toBe('true');
      }
      if (entry === 'transcript') {
        expect(menuAction('/goal')).toBeTruthy();
        await userEvent.click(menuAction(copy.threadList.browseWorkingDirectory));
        expect(openFiles).toHaveBeenCalledExactlyOnceWith({ thread_id: selected.thread_id, path: selected.working_dir });
      } else if (entry === 'thread') {
        expect(menuAction(copy.threadList.pin).getAttribute('aria-disabled')).not.toBe('true');
        await userEvent.click(menuAction(copy.threadList.openTerminalInWorkingDirectory));
        expect(openTerminal).toHaveBeenCalledExactlyOnceWith({ thread_id: other.thread_id, path: other.working_dir });
      } else {
        await userEvent.click(menuAction(copy.threadList.pin));
        await expect.poll(() => setThreadPinned.mock.calls).toEqual([[other.thread_id, true]]);
      }
      await waitFor(() => !document.querySelector('[role=menu]'));
    }
    expect(onSetFavorite).not.toHaveBeenCalled();
    expect(loadThread.mock.calls.map(([id]) => id)).not.toContain(other.thread_id);
    expect(surface.querySelector('main')?.getAttribute('data-flower-selected-thread-id')).toBe(selected.thread_id);
  });
});
