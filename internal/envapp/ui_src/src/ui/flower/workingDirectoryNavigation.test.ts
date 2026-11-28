import { describe, expect, it, vi } from 'vitest';
import { createFlowerWorkingDirectoryNavigation } from './workingDirectoryNavigation';

describe('Flower working directory host navigation', () => {
  it('opens a draft directory without requiring a created conversation', async () => {
    const openFileBrowserAtPath = vi.fn(async () => undefined);
    const navigation = createFlowerWorkingDirectoryNavigation({
      availability: () => ({ browse: { enabled: true }, terminal: { enabled: true } }),
      invalidDirectoryMessage: () => 'Unavailable directory',
      openFileBrowserAtPath, openTerminalInDirectory: vi.fn(),
    });
    await navigation.openWorkingDirectoryInFileBrowser!({ path: '/workspace/draft' });
    expect(openFileBrowserAtPath).toHaveBeenCalledExactlyOnceWith('/workspace/draft', {
      title: 'draft', openStrategy: 'create_new',
    });
    await expect(navigation.openWorkingDirectoryInTerminal!({ thread_id: '', path: '/workspace/draft' })).rejects.toThrow('Unavailable directory');
  });
  it.each([{ thread_id: 'thread-b' }, { source: 'directory_group' as const }])('opens exact paths for %o without serializing a shell command', async target => {
    const openFileBrowserAtPath = vi.fn(async () => undefined);
    const openTerminalInDirectory = vi.fn();
    const navigation = createFlowerWorkingDirectoryNavigation({
      availability: () => ({ browse: { enabled: true }, terminal: { enabled: true } }),
      invalidDirectoryMessage: () => 'Unavailable directory',
      openFileBrowserAtPath,
      openTerminalInDirectory,
    });
    const request = { ...target, path: "/workspace/中文 folder's;$HOME" };
    await navigation.openWorkingDirectoryInFileBrowser!(request);
    await navigation.openWorkingDirectoryInTerminal!(request);
    expect(openFileBrowserAtPath).toHaveBeenCalledExactlyOnceWith(request.path, {
      title: "中文 folder's;$HOME", openStrategy: 'create_new',
    });
    expect(openTerminalInDirectory).toHaveBeenCalledExactlyOnceWith(request.path, {
      preferredName: "中文 folder's;$HOME", openStrategy: 'create_new', workbenchAnchor: null,
    });
  });

  it('rechecks permission at execution and rejects invalid paths before dispatch', async () => {
    let enabled = true;
    const openFileBrowserAtPath = vi.fn(async () => undefined);
    const openTerminalInDirectory = vi.fn();
    const navigation = createFlowerWorkingDirectoryNavigation({
      availability: () => ({ browse: { enabled }, terminal: { enabled, reason: 'Permission revoked' } }),
      invalidDirectoryMessage: () => 'Unavailable directory',
      openFileBrowserAtPath, openTerminalInDirectory,
    });
    await expect(navigation.openWorkingDirectoryInFileBrowser!({ thread_id: 'thread', path: 'relative' })).rejects.toThrow('Unavailable directory');
    enabled = false;
    await expect(navigation.openWorkingDirectoryInTerminal!({ thread_id: 'thread', path: '/workspace' })).rejects.toThrow('Permission revoked');
    expect(openFileBrowserAtPath).not.toHaveBeenCalled();
    expect(openTerminalInDirectory).not.toHaveBeenCalled();
  });
});
