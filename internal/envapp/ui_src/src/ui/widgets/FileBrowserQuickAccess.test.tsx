// @vitest-environment jsdom
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { describe, expect, it, vi } from 'vitest';
import { filesystemPickerEnUS } from '../../../../../flower_ui/src/i18n/filesystemPickerMessages';
import { FileBrowserQuickAccess } from './FileBrowserQuickAccess';

describe('directory favorites sidebar', () => {
  it('marks only the exact current shortcut, never an enclosing root', () => {
    const [current, setCurrent] = createSignal('/Volumes/ExampleDrive');
    const host = document.createElement('div');
    const dispose = render(() => <FileBrowserQuickAccess currentPath={current()}
      roots={[{ id: 'computer', kind: 'computer', label: 'Computer', pathAbs: '/', permissions: { read: true, write: false }, system: true }]}
      favorites={{ paths: ['/', '/Volumes/ExampleDrive', '/Volumes/ExampleDrive/code'] }}
      copy={{ ...filesystemPickerEnUS, selectedCount: String }} onNavigate={vi.fn()} onContextMenu={vi.fn()} />, host);
    const selected = () => [...host.querySelectorAll('[aria-current="page"]')]
      .map(button => button.closest('[data-file-shortcut-path]')?.getAttribute('data-file-shortcut-path'));
    try {
      expect(selected()).toEqual(['/Volumes/ExampleDrive']);
      for (const path of ['/', '/Volumes/ExampleDrive/code']) {
        setCurrent(path); expect(selected()).toEqual([path]);
      }
      for (const path of ['/Volumes/ExampleDrive/child', '']) {
        setCurrent(path); expect(selected()).toEqual([]);
      }
    } finally { dispose(); }
  });

  it('keeps roots directly available while filtering and collapsing ordered favorites', () => {
    const navigate = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <FileBrowserQuickAccess
      roots={[
        { id: 'home', kind: 'home', label: 'Home', pathAbs: '/Users/test', permissions: { read: true, write: true }, system: true },
        { id: 'computer', kind: 'computer', label: 'Computer', pathAbs: '/', permissions: { read: true, write: false }, system: true },
      ]}
      favorites={{ paths: ['/', '/Users/test', '/alpha', '/beta', '/gamma', '/delta'] }}
      copy={{ ...filesystemPickerEnUS, selectedCount: count => String(count) }}
      onNavigate={navigate} onContextMenu={vi.fn()} />, host);
    try {
      const list = () => [...host.querySelectorAll('[data-file-shortcut-path]')].map(row => row.getAttribute('data-file-shortcut-path'));
      expect(list()).toEqual(['/Users/test', '/', '/alpha', '/beta', '/gamma', '/delta']);
      host.querySelector<HTMLButtonElement>('[data-filter-favorites]')!.click();
      const filter = host.querySelector<HTMLInputElement>('input')!;
      const input = (value: string) => { filter.value = value; filter.dispatchEvent(new Event('input', { bubbles: true })); };
      input('BETA');
      expect(list()).toEqual(['/Users/test', '/', '/beta']);
      expect(host.querySelector('[data-filesystem-root-write-badge="computer"]')?.textContent).toBe('RO');
      filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
      expect(navigate).not.toHaveBeenCalled();
      filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(navigate).toHaveBeenCalledWith('/beta');
      input('missing'); expect(list()).toEqual(['/Users/test', '/']);
      expect(host.querySelector('[role="status"]')?.textContent).toBe('No matching favorites');
      filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(list()).toHaveLength(6);
      const home = host.querySelector<HTMLButtonElement>('[aria-label="Home"]')!;
      home.focus(); home.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Computer');
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(document.activeElement?.getAttribute('aria-label')).toBe('/alpha');
      host.querySelector<HTMLButtonElement>('[data-filter-favorites]')!.click();
      host.querySelector<HTMLButtonElement>('[data-toggle-favorites]')!.click();
      expect(list()).toEqual(['/Users/test', '/']);
    } finally { dispose(); host.remove(); }
  });

  it('retains root navigation and loaded favorites when a refresh fails and offers retry', () => {
    const refresh = vi.fn(); const navigate = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <FileBrowserQuickAccess
      roots={[{ id: 'computer', kind: 'computer', label: 'Computer', pathAbs: '/', permissions: { read: true, write: false }, system: true }]}
      favorites={{ paths: ['/saved'], error: 'Could not load favorites', onRefresh: refresh }}
      copy={{ ...filesystemPickerEnUS, selectedCount: count => String(count) }} onNavigate={navigate} onContextMenu={vi.fn()} />, host);
    try {
      expect(host.querySelectorAll('[data-file-shortcut-path]')).toHaveLength(2);
      host.querySelector<HTMLButtonElement>('[aria-label="Computer"]')!.click();
      expect(navigate).toHaveBeenCalledWith('/');
      [...host.querySelectorAll('button')].find(button => button.textContent === filesystemPickerEnUS.retry)!.click();
      expect(refresh).toHaveBeenCalledOnce();
    } finally { dispose(); host.remove(); }
  });

  it.each(['/', '/ExampleDrive', '/Volumes/团队磁盘/项目 文件'])('keeps the complete path identity for %s', path => {
    const host = document.createElement('div');
    const dispose = render(() => <FileBrowserQuickAccess favorites={{ paths: [path] }}
      copy={{ ...filesystemPickerEnUS, selectedCount: (count) => `Selected: ${count}` }}
      onNavigate={vi.fn()} onContextMenu={vi.fn()} />, host);
    try {
      const row = host.querySelector('[data-file-shortcut-path] button')!;
      expect(row.getAttribute('title')).toBe(path);
      expect(row.getAttribute('aria-label')).toBe(path);
      expect(row.querySelector('[data-directory-favorite-name]')?.textContent).toBe(path.slice(path.lastIndexOf('/') + 1) || '/');
    } finally { dispose(); }
  });

  it('uses a compact path row with a full-path tooltip and a separate menu action', () => {
    const path = '/Volumes/ExampleDrive';
    const navigate = vi.fn();
    const contextMenu = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <FileBrowserQuickAccess
      favorites={{ paths: [path] }} copy={{ ...filesystemPickerEnUS, selectedCount: (count) => `Selected: ${count}` }}
      onNavigate={navigate} onContextMenu={contextMenu} />, host);
    try {
      const row = host.querySelector<HTMLButtonElement>('[aria-label="/Volumes/ExampleDrive"]')!;
      expect(row.title).toBe(path);
      expect(row.querySelector('[data-directory-favorite-parent]')?.textContent).toBe('/Volumes/');
      expect(row.querySelector('[data-directory-favorite-name]')?.textContent).toBe('ExampleDrive');
      expect(host.querySelector('[data-redeven-tooltip-anchor]')).not.toBeNull();
      expect(host.querySelector('[data-toggle-favorites]')?.getAttribute('aria-expanded')).toBe('true');
      const menu = host.querySelector<HTMLButtonElement>('[data-directory-favorite-menu]')!;
      expect(menu).not.toBeNull();
      menu.click();
      expect(contextMenu).toHaveBeenCalledWith(expect.any(MouseEvent), path);
      expect(navigate).not.toHaveBeenCalled();
      row.click();
      expect(navigate).toHaveBeenCalledWith(path);
    } finally { dispose(); host.remove(); }
  });

  it('tracks keyboard targets when filtering retained rows and inserting a new favorite', () => {
    const [paths, setPaths] = createSignal<readonly string[]>(['/a', '/beta', '/beta-two', '/c', '/d', '/e']);
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <FileBrowserQuickAccess
      favorites={{ get paths() { return paths(); } }} copy={{ ...filesystemPickerEnUS, selectedCount: (count) => `Selected: ${count}` }}
      onNavigate={vi.fn()} onContextMenu={vi.fn()} />, host);
    try {
      host.querySelector<HTMLButtonElement>('[data-filter-favorites]')!.click();
      const filter = host.querySelector<HTMLInputElement>('input')!;
      filter.value = 'beta'; filter.dispatchEvent(new Event('input', { bubbles: true }));
      const beta = host.querySelector<HTMLButtonElement>('[aria-label="/beta"]')!;
      beta.focus(); beta.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(host.querySelector('[aria-label="/beta-two"]'));
      filter.value = ''; filter.dispatchEvent(new Event('input', { bubbles: true }));
      setPaths(['/first', ...paths()]);
      const first = host.querySelector<HTMLButtonElement>('[aria-label="/first"]')!;
      first.focus(); first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(host.querySelector('[aria-label="/a"]'));
    } finally { dispose(); host.remove(); }
  });
});
