import '../../index.css';
import { createSplitWorkspaceArrangements } from '@floegence/floe-webapp-core/layout';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { createTerminalViewCatalog } from '../services/terminalViewCatalog';
import { TerminalViewList } from './TerminalViewList';

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); });

it.each([220, 258])('keeps layout, name and menu independently usable in a %ipx sidebar', async width => {
  const choices = createSplitWorkspaceArrangements(['left', 'right'], () => 'split');
  const views = [
    { id: 'single', name: 'Shell', layout: { type: 'pane' as const, id: 'solo' } },
    { id: 'pair', name: 'Deployment and monitoring workspace for production services', layout: choices[0].layout },
  ].map(view => ({ ...view, revision: 1, createdAtMs: 1, updatedAtMs: 1 }));
  const snapshot = { views, revision: 1 };
  const [active, setActive] = createSignal('single');
  const host = document.createElement('div');
  host.style.width = `${width}px`;
  document.body.append(host);
  dispose = render(() => {
    const catalog = createTerminalViewCatalog({ scope: () => 'view-list', connected: () => true, rpc: {
      listViews: async () => snapshot, updateViews: vi.fn(), onViewsChanged: () => () => undefined,
    } });
    return <TerminalViewList catalog={catalog} activeId={active()} orderStorageKey="view-list-test" query="" disabled={false}
      arrangements={id => id === 'pair' ? choices : []} onSelect={setActive} onArrange={vi.fn()} onNew={vi.fn()}
      onRename={vi.fn()} onDelete={vi.fn()} contextMenuId="view-list-context" menuRef={vi.fn()} onEditingChange={vi.fn()} />;
  }, host);

  const items = host.querySelector<HTMLElement>('.terminal-view-list-items')!;
  await expect.poll(() => items.querySelectorAll('[data-terminal-view-row]').length).toBe(2);
  await Promise.all(items.getAnimations({ subtree: true }).map(animation => animation.finished));
  expect(items.scrollWidth).toBe(items.clientWidth);
  const controls = (row: Element) => [...row.querySelectorAll<HTMLElement>('button, [role="button"]')];
  const touch = matchMedia('(pointer: coarse)').matches;
  for (const row of items.querySelectorAll('[data-terminal-view-row]')) {
    const [layout, name, menu] = controls(row).map(button => button.getBoundingClientRect());
    expect(layout.width).toBe(touch ? 40 : 26);
    expect(layout.height).toBeGreaterThanOrEqual(touch ? 40 : 20);
    expect(layout.right).toBeLessThanOrEqual(name.left);
    expect(name.right).toBeLessThanOrEqual(menu.left);
    expect(menu.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
  }

  const row = items.querySelector('[data-terminal-view-row="pair"]')!;
  const [layout, name, menu] = controls(row);
  const label = name.querySelector('span')!;
  expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  await userEvent.click(layout);
  await expect.element(page.getByRole('dialog')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(layout).toHaveFocus();
  expect(active()).toBe('single');
  await userEvent.click(menu);
  await expect.element(page.getByRole('menuitem', { name: 'Rename view' })).toBeVisible();
  expect(active()).toBe('single');
  await userEvent.keyboard('{Escape}');
  await userEvent.click(name);
  expect(active()).toBe('pair');
});
