import '../../index.css';

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TerminalSidebarRows } from './TerminalSidebarRows';

import {
  TerminalSessionNavigator,
  type TerminalSessionNavigationGroup,
  type TerminalSessionNavigationItem,
} from './TerminalSessionNavigator';

let dispose: (() => void) | undefined;
const initialDark = document.documentElement.classList.contains('dark');

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.replaceChildren();
  document.documentElement.classList.toggle('dark', initialDark);
});

function mountNavigator(mobile: boolean, scale = 1, width = 258, actions?: {
  sharing?: (id: string) => string | undefined;
  onCreateGroup?: () => void;
  onCreateSessionInGroup?: (groupId: string) => void;
  reorder?: (reverse: () => void) => void;
  reconnect?: (setConnected: (connected: boolean) => void) => void;
}) {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'relative',
    display: 'flex',
    width: mobile ? '360px' : '640px',
    height: '800px',
    transform: `translate(13px, 7px) scale(${scale})`,
    transformOrigin: 'top left',
  });
  document.body.appendChild(host);
  const items: TerminalSessionNavigationItem[] = ['single', 'first', 'second', 'third'].map((id) => ({
    id,
    label: id,
    title: id === 'first' ? 'redeven-terminal-workspace' : id,
    avatarInitial: 'T',
    avatarTone: { background: '#ddd', border: '#999', foreground: '#333' },
    avatar: id === 'second' ? { kind: 'agent', identity: 'codex' } : { kind: 'initial' },
    subtitleIcon: 'none',
    subtitle: '/workspace/redeven',
    fullPath: '/workspace/redeven',
    localWorkingDir: '/workspace/redeven',
    transitionIndicator: 'none',
    processRunning: false,
    transitionState: 'none',
    failureKind: 'none',
    outputState: 'none',
    activitySource: 'none',
    attentionState: actions?.sharing ? id === 'third' ? 'waiting' : 'unread' : 'none',
    remote: false,
    canBrowsePath: true,
    filesAvailability: 'available',
    canClear: true,
    canDuplicate: true,
    closable: true,
  }));
  const [groups, setGroups] = createSignal<TerminalSessionNavigationGroup[]>([
    { id: 'default', name: 'Default', itemIds: ['single'], isDefault: true },
    { id: 'workspace', name: 'Workspace terminal development', itemIds: ['first', 'second', 'third'], isDefault: false },
    { id: 'empty', name: 'Empty', itemIds: [], isDefault: false },
  ].map((group) => ({
    ...group,
    defaultWorkingDir: '/workspace/redeven',
    expanded: true,
    totalSessionCount: group.itemIds.length,
  })));
  actions?.reorder?.(() => setGroups(([fixed, first, second]) => [fixed, second, first]));
  const [connected, setConnected] = createSignal(true);
  actions?.reconnect?.(setConnected);
  dispose = render(() => (
    <TerminalSessionNavigator
      accessibilityIdPrefix="terminal-tree-geometry"
      mobile={mobile}
      width={width}
      drawerOpen={mobile}
      connected={connected()}
      refreshing={false}
      sharingLabel={actions?.sharing}
      sharingActive={id => !!actions?.sharing?.(id)}
      activeTitle="first"
      activeAvatar={{ kind: 'initial' }}
      filterQuery=""
      itemIds={connected() ? groups().flatMap(group => group.itemIds) : []}
      itemById={new Map((connected() ? items : []).map((item) => [item.id, item]))}
      groups={connected() ? groups() : []}
      sidebarActiveSessionId="first"
      activeSessionId="first"
      copiedPathSessionId={null}
      emptyListLoading={false}
      onToggleGroup={(id) => setGroups((current) => current.map((group) => (
        group.id === id ? { ...group, expanded: !group.expanded } : group
      )))}
      onCloseDrawer={() => undefined}
      onCreateGroup={actions?.onCreateGroup}
      onCreateSessionInGroup={actions?.onCreateSessionInGroup}
      onRefresh={() => undefined}
      onFilterQueryChange={() => undefined}
      onPreviewSession={() => undefined}
      onResetSessionPreview={() => undefined}
      onSelectSession={() => undefined}
      onOpenKeyboardMenu={() => undefined}
      onOpenContextMenu={() => undefined}
      onCopyPath={() => undefined}
      onCloseSession={id => setGroups(current => current.map(group => {
        const itemIds = group.itemIds.filter(itemId => itemId !== id);
        return { ...group, itemIds, totalSessionCount: itemIds.length };
      }))}
      onOpenFiles={() => undefined}
    />
  ), host);
  return host;
}

function expectCompactGroup(host: HTMLElement, groupId: string, scale = 1) {
  const group = host.querySelector<HTMLElement>('[data-terminal-tree-group="' + groupId + '"]')!;
  const header = group.querySelector<HTMLElement>('[data-terminal-group-header]')!;
  const folder = header.querySelector('svg[data-file-icon-type="folder"]')!;
  expect(header.getBoundingClientRect().height / scale).toBeCloseTo(32, 1);
  expect(folder).not.toBeNull();
  expect(getComputedStyle(header.querySelector('[data-terminal-group-drag-handle] > span:last-child')!).fontWeight).toBe('400');
  expect(header.querySelector('[data-terminal-group-drag-handle]')?.getAttribute('title')).toContain('/workspace/redeven');
  expect(header.textContent).not.toContain('/workspace/redeven');
  expect(group.querySelector('[data-terminal-tree-trunk], [data-terminal-tree-rail], [data-terminal-tree-connector]')).toBeNull();
  expect(getComputedStyle(folder).getPropertyValue('--floe-icon-folder').trim()).not.toBe('');
}

async function settleLayout() {
  await document.fonts.ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

const surfaces = [
  { surface: 'desktop', mobile: false, scale: 1 },
  ...[0.75, 1.25, 2].map((scale) => ({ surface: `Workbench scale ${scale}`, mobile: false, scale })),
];

describe.each(['light', 'dark'])('TerminalSessionNavigator %s tree geometry', (theme) => {
  it.each(surfaces)('renders one-line session groups with canonical folder artwork on $surface', async ({ mobile, scale }) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const host = mountNavigator(mobile, scale);
    await settleLayout();

    const search = host.querySelector<HTMLInputElement>('[data-testid="terminal-session-filter"]')!.getBoundingClientRect();
    const refresh = host.querySelector<HTMLButtonElement>('[data-testid="terminal-sidebar-refresh"]')!.getBoundingClientRect();
    expect(host.querySelector('.terminal-navigation-heading h2, .terminal-navigation-count')).toBeNull();
    expect(Math.abs(search.top + search.height / 2 - refresh.top - refresh.height / 2) / scale).toBeLessThan(1);
    expect(refresh.left).toBeGreaterThan(search.right);
    expect(host.querySelector('.terminal-navigation-heading')!.getBoundingClientRect().height / scale).toBeCloseTo(48, 1);
    expectCompactGroup(host, 'default', scale);
    expectCompactGroup(host, 'workspace', scale);
    for (const row of host.querySelectorAll('[data-terminal-session-row]')) expect(row.getBoundingClientRect().height / scale).toBeCloseTo(32, 1);
  });
});

it.each([false, true])('keeps group and session creation distinct and keyboard accessible (mobile=%s)', async (mobile) => {
  const onCreateGroup = vi.fn();
  const onCreateSessionInGroup = vi.fn();
  const host = mountNavigator(mobile, 1, 220, { onCreateGroup, onCreateSessionInGroup });
  await settleLayout();
  if (mobile) await new Promise(resolve => setTimeout(resolve, 260));

  const addGroup = host.querySelector<HTMLButtonElement>('[data-testid="terminal-sidebar-add-group"]')!;
  expect(host.textContent).toContain('Groups');
  expect(host.textContent).not.toContain('Directories');
  expect(addGroup.textContent?.trim()).toBe('');
  expect(addGroup.getAttribute('aria-label')).toBe('New group');
  expect(addGroup.getAttribute('title')).toBe('New group');
  const bounds = addGroup.getBoundingClientRect();
  const sidebar = host.querySelector('.redeven-terminal-session-sidebar')!.getBoundingClientRect();
  expect(bounds.width).toBe(mobile ? 44 : 24);
  expect(bounds.height).toBe(mobile ? 44 : 24);
  expect(bounds.left).toBeGreaterThanOrEqual(sidebar.left);
  expect(bounds.right).toBeLessThanOrEqual(sidebar.right);
  addGroup.focus();
  expect(document.activeElement).toBe(addGroup);
  await userEvent.keyboard('{Enter}');
  expect(onCreateGroup).toHaveBeenCalledOnce();
  expect(onCreateSessionInGroup).not.toHaveBeenCalled();

  const addSession = host.querySelector<HTMLButtonElement>('[aria-label="New session in Default"]')!;
  expect(addSession.getAttribute('title')).toBe('New session in Default');
  await userEvent.click(addSession);
  expect(onCreateSessionInGroup).toHaveBeenCalledExactlyOnceWith('default');
  expect(onCreateGroup).toHaveBeenCalledOnce();
});

it.each(['light', 'dark'])('uses rounded session tiles and a clean selected row in %s', async (theme) => {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const host = mountNavigator(false);
  await settleLayout();
  const row = host.querySelector<HTMLElement>('[data-terminal-session-row="first"]')!;
  const avatar = row.querySelector<HTMLElement>('[data-terminal-session-avatar]')!;
  const style = getComputedStyle(avatar);
  expect(parseFloat(style.borderRadius)).toBe(4);
  expect(avatar.getBoundingClientRect().width).toBe(14);
  expect(style.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(row.querySelector('.absolute.left-0')).toBeNull();
  const agent = host.querySelector<HTMLElement>('[data-terminal-session-avatar="second"]')!;
  expect(agent.getBoundingClientRect().width).toBe(16);
  expect(agent.querySelector('.terminal-agent-mask')!.getBoundingClientRect().width).toBe(14);
  expect(getComputedStyle(agent).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  await page.screenshot({ element: host, path: '../../../node_modules/.cache/terminal-workspace/sidebar-' + theme + '.png' });
});

it.each([false, true])('keeps the Redi badge alone beside unread output without hiding input requests (mobile %s)', async mobile => {
  const [shared, setShared] = createSignal(true);
  const host = mountNavigator(mobile, 1, 258, {
    sharing: id => shared() && (id === 'second' || id === 'third') ? 'Shared with Redi' : undefined,
  });
  await settleLayout();
  const row = host.querySelector<HTMLElement>('[data-terminal-session-row="second"]')!;
  const title = row.querySelector<HTMLElement>('[data-terminal-session-title]')!;
  const width = title.getBoundingClientRect().width;
  expect(row.querySelector('[data-terminal-sharing-state] svg')).not.toBeNull();
  expect(row.querySelector('[data-terminal-output-slot]')).toBeNull();
  expect(host.querySelector('[data-terminal-session-row="first"] [data-terminal-attention-state="unread"]')).not.toBeNull();
  expect(host.querySelector('[data-terminal-attention-trigger="third"]')).not.toBeNull();
  setShared(false);
  expect(row.querySelector('[data-terminal-attention-state="unread"]')).not.toBeNull();
  setShared(true);
  expect(row.querySelector('[data-terminal-attention-state="unread"]')).toBeNull();
  expect(title.getBoundingClientRect().width).toBe(width);
});

it('moves the same group and session nodes through the space between their slots', async () => {
  let reorder!: () => void;
  const host = mountNavigator(false, 0.75, 258, { reorder: action => { reorder = action; } });
  await settleLayout();
  const group = host.querySelector<HTMLElement>('[data-terminal-tree-group="workspace"]')!;
  const session = group.querySelector('[data-terminal-session-id="first"]');
  const start = group.getBoundingClientRect().top;
  reorder();
  await Promise.resolve();
  expect(host.querySelector('[data-terminal-tree-group="workspace"]') === group).toBe(true);
  expect(group.querySelector('[data-terminal-session-id="first"]')).toBe(session);
  const motion = group.closest('[data-terminal-motion-slot]')?.getAnimations()[0];
  expect(motion).toBeDefined();
  motion!.pause();
  motion!.currentTime = 0;
  expect(group.getBoundingClientRect().top).toBeCloseTo(start, 0);
  motion!.currentTime = Number(motion!.effect!.getTiming().duration) / 2;
  const middle = group.getBoundingClientRect().top;
  motion!.finish();
  expect(middle).toBeGreaterThan(start);
  expect(middle).toBeLessThan(group.getBoundingClientRect().top);
});

it('opens space for a row, then closes from its painted height when interrupted', async () => {
  const [ids, setIds] = createSignal(['anchor']);
  dispose = render(() => <TerminalSidebarRows ids={ids()}>{id => <button style={{ height: '40px' }}>{id}</button>}</TerminalSidebarRows>, document.body);
  const anchor = document.querySelector<HTMLElement>('[data-terminal-motion-slot="anchor"]')!;
  const start = anchor.offsetTop;
  setIds(['new', 'anchor']);
  await Promise.resolve();
  const row = document.querySelector<HTMLElement>('[data-terminal-motion-slot="new"]')!;
  const enter = row.getAnimations()[0];
  enter.pause();
  enter.currentTime = 60;
  const partial = row.offsetHeight;
  expect(partial).toBeGreaterThan(0);
  expect(partial).toBeLessThan(40);
  expect(anchor.offsetTop).toBe(start + partial);
  setIds(['anchor']);
  expect(row.inert).toBe(true);
  expect(row.getAttribute('aria-hidden')).toBe('true');
  const exit = row.getAnimations().find(animation => animation.id === 'terminal-row-exit')!;
  exit.pause();
  exit.currentTime = 0;
  expect(row.offsetHeight).toBe(partial);
  exit.currentTime = 90;
  expect(row.offsetHeight).toBeLessThan(partial);
  exit.finish();
  await expect.poll(() => row.isConnected).toBe(false);
  expect(anchor.offsetTop).toBe(start);
});

it.each(['first', 'second'])('settles following rows only once when closing the %s session', async id => {
  const host = mountNavigator(false);
  await settleLayout();
  const closing = host.querySelector<HTMLElement>(`[data-terminal-motion-slot="${id}"]`)!;
  const close = closing.querySelector<HTMLButtonElement>('[data-terminal-session-close]')!;
  const next = closing.nextElementSibling!.querySelector<HTMLElement>('[data-terminal-session-row]')!;
  const followingGroup = host.querySelector<HTMLElement>('[data-terminal-group-header="empty"]')!;
  const positions = () => [next, followingGroup].map(element => element.getBoundingClientRect().top);
  const initial = positions();
  const stride = initial[0] - closing.querySelector('[data-terminal-session-row]')!.getBoundingClientRect().top;
  close.focus();
  close.click();
  expect(closing.inert).toBe(true);
  const exit = closing.getAnimations().find(animation => animation.id === 'terminal-row-exit')!;
  const duration = Number(exit.effect!.getTiming().duration);
  exit.pause();
  exit.currentTime = 0;
  expect(positions()).toEqual(initial);
  exit.currentTime = duration / 2;
  const middle = positions();
  exit.currentTime = duration - 0.01;
  const penultimate = positions();
  exit.finish();
  await exit.finished;
  await Promise.resolve();
  expect(closing.isConnected).toBe(false);
  const final = positions();
  for (const [index, top] of initial.entries()) {
    expect(middle[index]).toBeLessThan(top);
    expect(middle[index]).toBeGreaterThan(penultimate[index]);
    expect(final[index]).toBeCloseTo(penultimate[index], 1);
    expect(final[index]).toBeCloseTo(top - stride, 1);
  }
  expect(next.querySelector('[data-terminal-session-id]')).toBe(document.activeElement);
  expect(host.getAnimations({ subtree: true }).filter(animation => animation.id === 'terminal-row-move')).toHaveLength(0);
});

it.each([false, true])('reverses a folding group without replacing the session rows (mobile=%s)', async (mobile) => {
  const host = mountNavigator(mobile);
  await settleLayout();
  const empty = host.querySelector('[data-terminal-tree-group="empty"]')!;
  expect(empty.querySelector('[data-terminal-tree-trunk], [data-terminal-tree-rail]')).toBeNull();

  const toggle = host.querySelector<HTMLButtonElement>('[data-testid="terminal-group-toggle-workspace"]')!;
  const group = toggle.closest('[data-terminal-tree-group]')!;
  const row = group.querySelector<HTMLButtonElement>('[data-terminal-session-id="first"]')!;
  const initialHeight = group.getBoundingClientRect().height;
  toggle.focus();
  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(row.closest('[inert]')).not.toBeNull();
  row.focus();
  expect(document.activeElement).toBe(toggle);
  const transition = group.getAnimations({ subtree: true }).find(animation =>
    animation instanceof CSSTransition && animation.transitionProperty === 'grid-template-rows');
  expect(transition).toBeDefined();
  transition!.pause();
  transition!.currentTime = Number(transition!.effect!.getTiming().duration) / 2;
  const intermediate = group.getBoundingClientRect().height;
  expect(intermediate).toBeLessThan(initialHeight);
  expect(intermediate).toBeGreaterThan(toggle.getBoundingClientRect().height);
  toggle.click();
  expect(group.querySelector('[data-terminal-session-id="first"]')).toBe(row);
  expect(row.closest('[inert]')).toBeNull();
  await expect.poll(() => group.getBoundingClientRect().height).toBe(initialHeight);
  toggle.click();
  await expect.poll(() => group.querySelector('[data-terminal-tree-child]')).toBeNull();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => group.getBoundingClientRect().height).toBe(initialHeight);
});

it('retires terminal groups when the catalog disconnects and restores usable rows on reconnect', async () => {
  let setConnected!: (connected: boolean) => void;
  const host = mountNavigator(false, 1, 258, { reconnect: setter => { setConnected = setter; } });
  await settleLayout();
  const row = host.querySelector<HTMLElement>('[data-terminal-tree-group="workspace"]')!;
  expect(row.isConnected).toBe(true);
  setConnected(false);
  expect(row.closest('[inert]')).not.toBeNull();
  await expect.poll(() => row.isConnected).toBe(false);
  setConnected(true);
  const toggle = host.querySelector<HTMLButtonElement>('[data-testid="terminal-group-toggle-workspace"]')!;
  expect(toggle.closest('[inert]')).toBeNull();
  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

it('folds immediately when reduced motion is requested', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | null }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  try {
    const host = mountNavigator(false);
    const group = host.querySelector<HTMLElement>('[data-terminal-tree-group="workspace"]')!;
    const toggle = group.querySelector<HTMLButtonElement>('[aria-expanded]')!;
    const fullHeight = group.offsetHeight;
    toggle.click();
    expect(group.offsetHeight).toBeLessThan(fullHeight);
    expect(group.getAnimations({ subtree: true })).toHaveLength(0);
    toggle.click();
    expect(group.offsetHeight).toBe(fullHeight);
    const [ids, setIds] = createSignal(['first', 'second']);
    const release = render(() => <TerminalSidebarRows ids={ids()}>{id => <span>{id}</span>}</TerminalSidebarRows>, host);
    try {
      setIds(['second', 'first', 'new']);
      setIds(['new', 'second']);
      await Promise.resolve();
      expect(host.getAnimations({ subtree: true }).filter(animation => animation.id.startsWith('terminal-row-'))).toHaveLength(0);
      expect(host.querySelector('[data-terminal-motion-slot="new"]')?.textContent).toBe('new');
    } finally { release(); }
  } finally {
    await media.emulateMediaPreferences({ reducedMotion: null });
  }
});

it('closes consecutive sessions immediately with reduced motion, including the last row', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | null }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  try {
    const host = mountNavigator(false);
    const header = host.querySelector<HTMLElement>('[data-terminal-group-header="empty"]')!;
    for (const id of ['second', 'first', 'third']) {
      const slot = host.querySelector<HTMLElement>(`[data-terminal-motion-slot="${id}"]`)!;
      const expected = header.getBoundingClientRect().top - slot.offsetHeight;
      slot.querySelector<HTMLButtonElement>('[data-terminal-session-close]')!.click();
      expect(header.getBoundingClientRect().top).toBe(expected);
      await Promise.resolve();
      expect(slot.isConnected).toBe(false);
      expect(header.getBoundingClientRect().top).toBe(expected);
    }
    expect(host.getAnimations({ subtree: true }).filter(animation => animation.id.startsWith('terminal-row-'))).toHaveLength(0);
  } finally { await media.emulateMediaPreferences({ reducedMotion: null }); }
});


it('opens mobile navigation without focusing an input and gives session actions a touch target', async () => {
  const host = mountNavigator(true);
  await settleLayout();
  await new Promise(resolve => setTimeout(resolve, 260));
  expect(document.activeElement).toBe(host.querySelector('[data-testid="terminal-session-drawer-close"]'));
  const action = host.querySelector<HTMLButtonElement>('[data-testid="terminal-session-actions-single"]');
  expect(action).not.toBeNull();
  expect(action!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  expect(action!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(getComputedStyle(action!).opacity).toBe('1');
  expect(host.querySelector('[data-terminal-tree-rail]')?.getBoundingClientRect().width ?? 0).toBe(0);
  await page.screenshot({ element: host, path: '../../../node_modules/.cache/mobile-navigation/terminal-populated.png' });
});

it('uses normal pointer cursors before a session drag starts', async () => {
  const host = mountNavigator(false);
  await settleLayout();
  for (const selector of ['[data-terminal-session-id="first"]', '[data-terminal-session-drag-handle="first"]', '[data-terminal-group-drag-handle]']) {
    expect(getComputedStyle(host.querySelector(selector)!).cursor).not.toBe('grab');
  }
});

it('keeps icon tile edges and surfaces distinguishable across all published shell palettes', async () => {
  const host = mountNavigator(false);
  const avatar = host.querySelector<HTMLElement>('[data-terminal-session-avatar]')!;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d')!;
  const luminance = (color: string) => {
    context.fillStyle = color; context.fillRect(0, 0, 1, 1);
    const values = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(channel => {
      const value = channel / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  };
  const contrast = (a: string, b: string) => {
    const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };
  for (const theme of builtInShellThemePresets) {
    for (const [token, value] of Object.entries(theme.semanticTokens ?? {})) if (value) host.style.setProperty(token, value);
    host.style.backgroundColor = 'var(--sidebar)';
    const tile = getComputedStyle(avatar); const background = getComputedStyle(host).backgroundColor;
    expect(contrast(tile.borderTopColor, background), theme.name + ' edge').toBeGreaterThan(1.4);
    expect(contrast(tile.backgroundColor, background), theme.name + ' surface').toBeGreaterThan(1.1);
    for (const token of Object.keys(theme.semanticTokens ?? {})) host.style.removeProperty(token);
  }
});


it('preserves useful title width in the narrow sidebar without moving hover actions', async () => {
  const host = mountNavigator(false, 1, 220);
  await settleLayout();
  const row = host.querySelector<HTMLElement>('[data-terminal-session-row="first"]')!;
  const title = row.querySelector<HTMLElement>('[data-terminal-session-title]')!;
  const close = row.querySelector<HTMLElement>('[data-terminal-session-close]')!;
  const more = row.querySelector<HTMLElement>('.terminal-session-more')!;
  expect(title.getBoundingClientRect().width).toBeGreaterThanOrEqual(96);
  expect(row.querySelector('[data-terminal-output-slot]')).toBeNull();
  const before = title.getBoundingClientRect().width;
  await page.getByTestId('terminal-session-filter').hover();
  await expect.poll(() => getComputedStyle(more).opacity).toBe('0');
  await page.getByTestId('terminal-session-actions-first').hover();
  await expect.poll(() => getComputedStyle(more).opacity).toBe('1');
  close.focus();
  await page.getByTestId('terminal-session-filter').hover();
  expect(getComputedStyle(close).opacity).toBe('1');
  expect(title.getBoundingClientRect().width).toBe(before);
  expect(close.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
  expect(more.getBoundingClientRect().left).toBeGreaterThanOrEqual(close.getBoundingClientRect().right);
  const groupTitle = host.querySelector('[data-terminal-group-drag-handle="workspace"] > span')!;
  expect(groupTitle.getBoundingClientRect().width).toBeGreaterThanOrEqual(96);
});
