// @vitest-environment jsdom

import { createMemo, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  TerminalSessionNavigator,
  describeTerminalSessionNavigationItem,
  joinTerminalStatusAnnouncements,
  terminalStatusSentence,
  type TerminalSessionNavigationItem,
} from './TerminalSessionNavigator';

const disposers: Array<() => void> = [];

afterEach(() => {
  while (disposers.length > 0) disposers.pop()?.();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function renderNavigator(item: TerminalSessionNavigationItem, onSelectSession = vi.fn(), options?: {
  connected?: boolean;
  onCreateGroup?: () => void;
  groups?: Parameters<typeof TerminalSessionNavigator>[0]['groups'];
  additionalItems?: readonly TerminalSessionNavigationItem[];
  onRelocateSession?: (sessionId: string, groupId: string, beforeSessionId: string | null) => void;
  onReorderGroup?: (groupId: string, beforeGroupId: string | null) => void;
  onOpenGroupContextMenu?: (event: MouseEvent, groupId: string) => void;
  onOpenTreeContextMenu?: (event: MouseEvent) => void;
  onCreateSessionInGroup?: (groupId: string) => void;
  onToggleGroup?: (groupId: string) => void;
}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const items = [item, ...(options?.additionalItems ?? [])];
  const itemById = new Map(items.map((navigationItem) => [navigationItem.id, navigationItem]));
  disposers.push(render(() => (
    <TerminalSessionNavigator
      accessibilityIdPrefix="terminal-panel-test"
      mobile={false}
      drawerOpen={false}
      connected={options?.connected ?? true}
      refreshing={false}
      activeTitle={item.title}
      activeAvatar={item.avatar}
      filterQuery=""
      itemIds={items.map((navigationItem) => navigationItem.id)}
      itemById={itemById}
      groups={options?.groups}
      sidebarActiveSessionId={item.id}
      activeSessionId={item.id}
      copiedPathSessionId={null}
      emptyListLoading={false}
      onCloseDrawer={() => undefined}
      onRelocateSession={options?.onRelocateSession}
      onReorderGroup={options?.onReorderGroup}
      onOpenGroupContextMenu={options?.onOpenGroupContextMenu}
      onOpenTreeContextMenu={options?.onOpenTreeContextMenu}
      onCreateSessionInGroup={options?.onCreateSessionInGroup}
      onCreateGroup={options?.onCreateGroup}
      onToggleGroup={options?.onToggleGroup}
      onRefresh={() => undefined}
      onFilterQueryChange={() => undefined}
      onPreviewSession={() => undefined}
      onResetSessionPreview={() => undefined}
      onSelectSession={onSelectSession}
      onOpenKeyboardMenu={() => undefined}
      onOpenContextMenu={() => undefined}
      onCopyPath={() => undefined}
      onCloseSession={() => undefined}
      onOpenFiles={() => undefined}
    />
  ), host));
  return { host, onSelectSession };
}

function dispatchDragEvent(
  target: Element,
  type: 'dragstart' | 'dragover' | 'dragleave' | 'drop' | 'dragend',
  dataTransfer: DataTransfer,
  clientY = 0,
  clientX = 12,
) {
  const dispatchTarget = type === 'dragstart'
    ? target.querySelector('[data-terminal-session-drag-handle]') ?? target
    : target;
  if (type === 'dragstart') {
    dispatchMouseInteraction(dispatchTarget, 'mousedown', { clientX: 0, clientY: 0 });
    dispatchMouseInteraction(dispatchTarget, 'mousemove', { clientX, clientY });
  }
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  dispatchTarget.dispatchEvent(event);
  return event;
}

function dispatchMouseInteraction(
  target: Element,
  type: 'mousedown' | 'mousemove' | 'mouseup',
  coordinates: { clientX: number; clientY: number },
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    button: { value: 0 },
    clientX: { value: coordinates.clientX },
    clientY: { value: coordinates.clientY },
  });
  target.dispatchEvent(event);
  return event;
}

function createDataTransfer(): DataTransfer {
  const entries = new Map<string, string>();
  const transfer = {
    dropEffect: 'none',
    effectAllowed: 'none',
    types: [] as string[],
    getData(type: string) {
      return entries.get(type) ?? '';
    },
    setData(type: string, value: string) {
      entries.set(type, value);
      transfer.types = [...entries.keys()];
    },
    setDragImage: vi.fn(),
  };
  return transfer as unknown as DataTransfer;
}

function navigationItem(overrides: Partial<TerminalSessionNavigationItem> = {}): TerminalSessionNavigationItem {
  return {
    id: 'agent-session',
    label: 'Terminal 1',
    title: 'codex',
    avatarInitial: 'R',
    avatarTone: {
      background: 'rgb(10, 20, 30)',
      border: 'rgb(40, 50, 60)',
      foreground: 'rgb(240, 240, 240)',
    },
    avatar: { kind: 'agent', identity: 'codex' },
    subtitleIcon: 'none',
    subtitle: '/workspace/redeven',
    fullPath: '/workspace/redeven',
    localWorkingDir: '/workspace/redeven',
    transitionIndicator: 'none',
    processRunning: false,
    transitionState: 'none',
    failureKind: 'none',
    outputState: 'streaming',
    activitySource: 'output',
    attentionState: 'unread',
    remote: false,
    canBrowsePath: true,
    filesAvailability: 'available',
    canClear: true,
    canDuplicate: true,
    closable: true,
    ...overrides,
  };
}

describe('TerminalSessionNavigator agent status presentation', () => {
  it('restores desktop focus when a session control or its row disappears', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const [items, setItems] = createSignal([
      navigationItem({ id: 'session-1', title: 'alpha' }),
      navigationItem({ id: 'session-2', title: 'beta' }),
    ]);
    const itemIds = createMemo(() => items().map((item) => item.id));
    const itemById = createMemo(() => new Map(items().map((item) => [item.id, item])));
    disposers.push(render(() => (
      <TerminalSessionNavigator
        accessibilityIdPrefix="terminal-panel-test"
        mobile={false}
        drawerOpen={false}
        connected
        refreshing={false}
        activeTitle="alpha"
        activeAvatar={{ kind: 'initial' }}
        filterQuery=""
        itemIds={itemIds()}
        itemById={itemById()}
        sidebarActiveSessionId="session-1"
        activeSessionId="session-1"
        copiedPathSessionId={null}
        emptyListLoading={false}
        onCloseDrawer={() => undefined}
        onRefresh={() => undefined}
        onFilterQueryChange={() => undefined}
        onPreviewSession={() => undefined}
        onResetSessionPreview={() => undefined}
        onSelectSession={() => undefined}
        onOpenKeyboardMenu={() => undefined}
        onOpenContextMenu={() => undefined}
        onCopyPath={() => undefined}
        onCloseSession={() => undefined}
        onOpenFiles={() => undefined}
      />
    ), host));

    const actions = host.querySelector<HTMLButtonElement>('[data-testid="terminal-session-actions-session-1"]')!;
    actions.focus();
    setItems((current) => current.map((item) => (
      item.id === 'session-1' ? { ...item, canBrowsePath: false, filesAvailability: 'invalid' } : item
    )));
    await Promise.resolve();
    expect(document.activeElement).toBe(actions);

    actions.focus();
    setItems((current) => current.filter((item) => item.id !== 'session-1'));
    await Promise.resolve();
    expect(document.activeElement)
      .toBe(host.querySelector('button[data-terminal-session-id="session-2"]'));
  });

  it('keeps the streaming wave primary while unread output accumulates', () => {
    const { host } = renderNavigator(navigationItem());

    expect(host.querySelector('[data-terminal-agent-identity="codex"]')).not.toBeNull();
    expect(host.querySelector('[data-terminal-transition-indicator="spinner"]')).toBeNull();
    expect(host.querySelector('[data-terminal-output-state="streaming"]')).not.toBeNull();
    expect(host.querySelector('[data-terminal-output-attention="unread"]')).toBeNull();
    expect(host.querySelector('[data-terminal-attention-state="unread"]')).toBeNull();
    expect(host.querySelector('[data-terminal-session-avatar="agent-session"]')?.className).not.toMatch(/rounded|border|shadow|bg-/u);
    expect(host.querySelector('[data-terminal-session-avatar="agent-session"]')?.className).not.toContain('rgba(');
    expect(host.querySelector('[data-terminal-output-trigger="agent-session"]')?.className).toContain('h-6 w-6');
    const rowButton = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')!;
    expect(rowButton.closest('[data-terminal-session-row]')?.className).toContain('bg-[var(--floe-state-selected)]');
    const descriptionId = rowButton.getAttribute('aria-describedby');
    expect(descriptionId).toBe('terminal-panel-test-session-status-agent-session');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).toContain('Unread terminal output');
    expect(rowButton.hasAttribute('aria-live')).toBe(false);
    expect(rowButton.hasAttribute('aria-busy')).toBe(false);
  });

  it('uses a stable amber attention dot when an Agent needs user input', () => {
    const { host } = renderNavigator(navigationItem({ outputState: 'none', attentionState: 'waiting' }));
    const waitingDot = host.querySelector<HTMLElement>('[data-terminal-attention-state="waiting"]');

    expect(waitingDot).not.toBeNull();
    expect(waitingDot?.className).toContain('bg-current');
    expect(host.querySelector('[data-terminal-attention-trigger="agent-session"]')?.className).toContain('text-warning');
    expect(host.querySelector('[data-terminal-output-state]')).toBeNull();
    expect(host.querySelector('[data-terminal-tab-status="waiting"]')).not.toBeNull();
  });

  it('opens waiting help from touch-style clicks and closes it on Escape', async () => {
    const onSelectSession = vi.fn();
    const { host } = renderNavigator(
      navigationItem({ outputState: 'none', activitySource: 'none', attentionState: 'waiting' }),
      onSelectSession,
    );
    const trigger = host.querySelector<HTMLButtonElement>('[data-terminal-attention-trigger="agent-session"]')!;

    trigger.focus();
    trigger.click();
    await Promise.resolve();
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain('User input');
    expect(onSelectSession).not.toHaveBeenCalled();

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await Promise.resolve();
    expect(document.body.querySelector('[role="tooltip"]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps an idle Agent quiet after output settles', () => {
    const { host } = renderNavigator(navigationItem({ outputState: 'none', attentionState: 'none' }));

    expect(host.querySelector('[data-terminal-output-state]')).toBeNull();
    expect(host.querySelector('[data-terminal-attention-state]')).toBeNull();
    expect(host.querySelector('[data-terminal-transition-indicator="spinner"]')).toBeNull();
  });

  it.each([
    ['creating', 'initial', 'Creating terminal'],
    ['reconnecting', 'initial', 'Reconnecting'],
    ['opening', 'link', 'Connecting to SSH'],
    ['creating', 'agent', 'Agent CLI: Codex'],
  ] as const)('shows an explicit spinner for %s %s initialization', (transitionState, avatarKind, description) => {
    const avatar = avatarKind === 'agent'
      ? { kind: 'agent' as const, identity: 'codex' as const }
      : avatarKind === 'link'
        ? { kind: 'link' as const }
        : { kind: 'initial' as const };
    const { host } = renderNavigator(navigationItem({
      avatar,
      transitionIndicator: 'spinner',
      transitionState,
      processRunning: false,
      outputState: 'none',
      activitySource: 'none',
      attentionState: 'none',
    }));
    const rowButton = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')!;
    const descriptionId = rowButton.getAttribute('aria-describedby') ?? '';

    expect(host.querySelector('[data-terminal-transition-indicator="spinner"]')).not.toBeNull();
    expect(host.querySelector('[data-terminal-tab-status="spinner"]')).not.toBeNull();
    expect(host.querySelector(`#${descriptionId}`)?.textContent).toContain(description);
  });

  it('describes semantic Agent work without claiming terminal output', () => {
    const { host } = renderNavigator(navigationItem({ activitySource: 'semantic', attentionState: 'none' }));
    const trigger = host.querySelector<HTMLButtonElement>('[data-terminal-output-trigger="agent-session"]')!;
    const rowButton = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')!;
    const descriptionId = rowButton.getAttribute('aria-describedby') ?? '';

    expect(trigger.getAttribute('aria-label')).toBe('Working');
    expect(trigger.dataset.terminalActivitySource).toBe('semantic');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).toContain('Working');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).not.toContain('output');
  });

  it('opens output help from touch-style clicks without selecting the session and closes on Escape', async () => {
    const onSelectSession = vi.fn();
    const { host } = renderNavigator(navigationItem(), onSelectSession);
    const trigger = host.querySelector<HTMLButtonElement>('[data-terminal-output-trigger="agent-session"]')!;

    trigger.focus();
    trigger.click();
    await Promise.resolve();
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain('Terminal output is active');
    expect(onSelectSession).not.toHaveBeenCalled();

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await Promise.resolve();
    expect(document.body.querySelector('[role="tooltip"]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('does not open output help when ordinary session selection focuses the row', async () => {
    const { host } = renderNavigator(navigationItem());
    host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')?.focus();
    await Promise.resolve();

    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('uses a compact terminal glyph and no agent output indicator for ordinary commands', () => {
    const { host } = renderNavigator(navigationItem({
      title: 'top',
      avatar: { kind: 'initial' },
      outputState: 'none',
      attentionState: 'none',
    }));

    expect(host.querySelector('[data-terminal-agent-identity]')).toBeNull();
    expect(host.querySelector('[data-terminal-session-avatar="agent-session"] svg')).not.toBeNull();
    expect(host.querySelector('[data-terminal-session-avatar="agent-session"]')?.className).not.toContain('rounded-full');
    expect(host.querySelector('[data-terminal-output-state]')).toBeNull();
  });

  it('shows confirmed ordinary foreground work independently from unread attention', () => {
    const { host } = renderNavigator(navigationItem({
      title: 'top',
      avatar: { kind: 'initial' },
      transitionIndicator: 'none',
      processRunning: true,
      outputState: 'none',
      attentionState: 'unread',
    }));
    const rowButton = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')!;
    const descriptionId = rowButton.getAttribute('aria-describedby') ?? '';

    expect(host.querySelector('[data-terminal-transition-indicator="spinner"]')).toBeNull();
    expect(host.querySelector('[data-terminal-attention-state="unread"]')).not.toBeNull();
    expect(host.querySelector(`#${descriptionId}`)?.textContent).toContain('The foreground process is running.');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).toContain('Unread terminal output.');
  });

  it('discloses the full title and subtitle from row focus and closes on Escape', async () => {
    vi.useFakeTimers();
    const { host } = renderNavigator(navigationItem({
      title: 'root@build-runner-with-a-very-long-hostname.example.internal',
      subtitle: '/srv/repositories/redeven/feature/terminal-context',
      fullPath: '/srv/repositories/redeven/feature/terminal-context',
    }));
    const rowButton = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')!;
    expect(rowButton.getAttribute('aria-label')).toContain('/srv/repositories/redeven/feature/terminal-context');
    rowButton.focus();
    await vi.advanceTimersByTimeAsync(300);
    expect(document.body.querySelector('[role="tooltip"]')?.textContent)
      .toContain('root@build-runner-with-a-very-long-hostname.example.internal');
    expect(document.body.querySelector('[role="tooltip"]')?.textContent)
      .toContain('/srv/repositories/redeven/feature/terminal-context');

    rowButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await Promise.resolve();
    expect(document.body.querySelector('[role="tooltip"]')?.getAttribute('aria-hidden') ?? 'true').toBe('true');
  });

  it('aligns ordinary session unread attention with the output slot', () => {
    const { host } = renderNavigator(navigationItem({
      title: 'top',
      avatar: { kind: 'initial' },
      outputState: 'none',
    }));

    const outputSlot = host.querySelector('[data-terminal-output-slot="agent-session"]');
    const unreadDot = host.querySelector('[data-terminal-attention-state="unread"]');
    expect(outputSlot).not.toBeNull();
    expect(unreadDot?.parentElement).toBe(outputSlot);
    expect(host.querySelector('[data-terminal-attention-slot="agent-session"]')).toBe(outputSlot);
    expect(host.querySelector('[data-terminal-output-attention="unread"]')).toBeNull();
  });

  it('uses the Link avatar for an idle remote shell without a spinner', () => {
    const { host } = renderNavigator(navigationItem({
      title: 'root@host',
      avatar: { kind: 'link' },
      remote: true,
      subtitle: '/root/project',
      fullPath: '/root/project',
      localWorkingDir: '',
      transitionIndicator: 'none',
      outputState: 'none',
      attentionState: 'none',
      canBrowsePath: false,
      canDuplicate: false,
    }));

    expect(host.querySelector('[data-terminal-session-title="agent-session"]')?.textContent).toBe('root@host');
    expect(host.querySelector('[data-terminal-transition-indicator="spinner"]')).toBeNull();
    expect(host.querySelector('[data-terminal-session-avatar="agent-session"] svg')).not.toBeNull();
  });

  it('keeps remote location in the accessible name without a second desktop row', () => {
    const { host } = renderNavigator(navigationItem({
      subtitleIcon: 'link',
      subtitle: 'root@host · /root/project',
      remote: true,
    }));

    expect(host.querySelector('[data-terminal-session-path]')).toBeNull();
    expect(host.querySelector('[data-terminal-session-id="agent-session"]')?.getAttribute('aria-label')).toContain('root@host · /root/project');
  });

  it('describes a pending session creation failure precisely', () => {
    const { host } = renderNavigator(navigationItem({
      transitionIndicator: 'failed',
      transitionState: 'failed',
      failureKind: 'creation',
      outputState: 'none',
      activitySource: 'none',
      attentionState: 'none',
    }));
    const rowButton = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')!;
    const descriptionId = rowButton.getAttribute('aria-describedby') ?? '';

    expect(descriptionId).toBe('terminal-panel-test-session-status-agent-session');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).toContain('Creation failed');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).not.toContain('Needs attention');
  });

  it('describes a blocking terminal runtime failure precisely', () => {
    const { host } = renderNavigator(navigationItem({
      transitionIndicator: 'failed',
      transitionState: 'failed',
      failureKind: 'runtime',
      outputState: 'none',
      activitySource: 'none',
      attentionState: 'none',
    }));
    const rowButton = host.querySelector<HTMLButtonElement>('button[data-terminal-session-id="agent-session"]')!;
    const descriptionId = rowButton.getAttribute('aria-describedby') ?? '';

    expect(descriptionId).toBe('terminal-panel-test-session-status-agent-session');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).toContain('This terminal could not be restored.');
    expect(host.querySelector(`#${descriptionId}`)?.textContent).not.toContain('Needs attention');
  });

  it('preserves localized sentence punctuation while completing unpunctuated statuses', () => {
    const messages: Record<string, string> = {
      'terminal.reconnecting': 'Terminal wird erneut verbunden...',
      'terminal.terminalUnavailable': 'Dieses Terminal konnte nicht wiederhergestellt werden.',
      'terminal.creatingStatus': 'Creating terminal',
    };
    const t = ((key: string, params?: Record<string, unknown>) => (
      key === 'terminal.statusSentence'
        ? `${String(params?.status ?? '')}.`
        : key === 'terminal.statusAnnouncementPair'
          ? `${String(params?.first ?? '')} ${String(params?.second ?? '')}`
        : messages[key] ?? ''
    )) as Parameters<typeof describeTerminalSessionNavigationItem>[1];
    const base = navigationItem({
      avatar: { kind: 'initial' },
      outputState: 'none',
      activitySource: 'none',
      attentionState: 'none',
    });

    expect(describeTerminalSessionNavigationItem({
      ...base,
      transitionState: 'reconnecting',
    }, t)).toBe('Terminal wird erneut verbunden...');
    expect(describeTerminalSessionNavigationItem({
      ...base,
      transitionState: 'failed',
      failureKind: 'runtime',
    }, t)).toBe('Dieses Terminal konnte nicht wiederhergestellt werden.');
    expect(describeTerminalSessionNavigationItem({
      ...base,
      transitionState: 'creating',
    }, t)).toBe('Creating terminal.');
  });

  it('uses CJK sentence punctuation and joins complete announcements without ASCII separators', () => {
    const t = ((key: string, params?: Record<string, unknown>) => {
      if (key === 'terminal.statusSentence') return `${String(params?.status ?? '')}。`;
      if (key === 'terminal.statusAnnouncementPair') {
        return `${String(params?.first ?? '')}${String(params?.second ?? '')}`;
      }
      return '';
    }) as Parameters<typeof terminalStatusSentence>[1];

    expect(terminalStatusSentence('入力が必要です', t)).toBe('入力が必要です。');
    expect(terminalStatusSentence('復元に失敗しました。', t)).toBe('復元に失敗しました。');
    expect(joinTerminalStatusAnnouncements([
      'ビルド。入力が必要です。',
      'レビュー。未読の出力があります。',
    ], t)).toBe('ビルド。入力が必要です。レビュー。未読の出力があります。');
  });

  it('exposes one overflow action without a desktop action grid', () => {
    const { host } = renderNavigator(navigationItem({
      fullPath: '',
      canBrowsePath: false,
      closable: false,
    }));
    const actions = host.querySelector('[data-testid="terminal-session-actions-agent-session"]');
    expect(actions?.getAttribute('aria-haspopup')).toBe('menu');
    expect(host.querySelector('[data-terminal-session-action-cell]')).toBeNull();
    expect(host.querySelector('[data-terminal-session-row]')?.className).toContain('h-8');
    expect(host.querySelector('[data-terminal-session-path]')).toBeNull();
  });

  it.each(['pi', 'codex', 'claude', 'opencode'] as const)('replaces the folder with a single leading %s mark', (launcher) => {
    const item = navigationItem();
    const { host } = renderNavigator(item, vi.fn(), { groups: [{
      id: 'project', name: 'Project', defaultWorkingDir: '/work', isDefault: false,
      launcher, expanded: false, itemIds: [item.id], totalSessionCount: 1,
    }] });
    const toggle = host.querySelector('[data-testid="terminal-group-toggle-project"]')!;
    expect(toggle.children).toHaveLength(3);
    expect(toggle.children[1]?.getAttribute('data-terminal-agent-glyph')).toBe(launcher);
    expect(toggle.lastElementChild?.textContent).toBe('Project');
  });

  it('renders compact sessions beneath an independently collapsible group header', () => {
    const onToggleGroup = vi.fn();
    const item = navigationItem({ id: 'session-1' });
    const { host } = renderNavigator(item, vi.fn(), {
      groups: [{
        id: 'group-services',
        name: 'Services',
        defaultWorkingDir: '/workspace/services',
        isDefault: false,
        expanded: true,
        itemIds: ['session-1'],
        totalSessionCount: 3,
      }],
      onToggleGroup,
    });

    expect(host.querySelector('[data-terminal-group-id="group-services"]')?.textContent).toContain('Services');
    expect(host.querySelector('[data-terminal-group-drag-handle="group-services"]')?.getAttribute('title')).toContain('/workspace/services');
    expect(host.querySelector('[data-terminal-group-header="group-services"]')?.textContent).not.toContain('/workspace/services');
    expect(host.querySelector('[data-terminal-group-header="group-services"]')?.className).toContain('h-8');
    expect(host.querySelector('[data-terminal-tree-children="group-services"]')?.className).not.toContain('ml-3');
    expect(host.querySelector('[data-terminal-tree-trunk], [data-terminal-tree-rail], [data-terminal-tree-connector], [data-terminal-tree-junction]')).toBeNull();
    expect(host.querySelector('[data-testid="terminal-group-toggle-group-services"] svg')).not.toBeNull();
    expect(host.querySelector('[data-terminal-session-row="session-1"]')?.className).toContain('h-8');
    host.querySelector<HTMLButtonElement>('[data-testid="terminal-group-toggle-group-services"]')?.click();
    expect(onToggleGroup).toHaveBeenCalledWith('group-services');
  });

  it('keeps session indentation without decorative rails in a group', () => {
    const firstItem = navigationItem({ id: 'session-1', title: 'alpha' });
    const secondItem = navigationItem({ id: 'session-2', title: 'beta' });
    const { host } = renderNavigator(firstItem, vi.fn(), {
      additionalItems: [secondItem],
      groups: [{
        id: 'group-services',
        name: 'Services',
        defaultWorkingDir: '/workspace/services',
        isDefault: false,
        expanded: true,
        itemIds: ['session-1', 'session-2'],
        totalSessionCount: 2,
      }],
    });

    expect(host.querySelectorAll('[data-terminal-tree-rail="group-services"]')).toHaveLength(0);
    expect(host.querySelectorAll('[data-terminal-tree-connector]')).toHaveLength(0);
    expect(host.querySelectorAll('[data-terminal-tree-junction]')).toHaveLength(0);
    expect(host.querySelector('[data-terminal-tree-child="session-1"]')).not.toBeNull();
    expect(host.querySelector('[data-terminal-tree-child="session-2"]')).not.toBeNull();
  });

  it('labels groups consistently and keeps icon-only creation accessible', () => {
    const onCreateGroup = vi.fn();
    const onCreateSessionInGroup = vi.fn();
    const { host } = renderNavigator(navigationItem(), vi.fn(), { onCreateGroup, onCreateSessionInGroup });
    const newSession = host.querySelector<HTMLButtonElement>('[data-testid="terminal-sidebar-add-session"]');
    const newGroup = host.querySelector<HTMLButtonElement>('[data-testid="terminal-sidebar-add-group"]');
    const boundary = host.querySelector<HTMLElement>('[data-terminal-drag-boundary]');
    const filter = host.querySelector<HTMLInputElement>('[data-testid="terminal-session-filter"]');

    expect(newSession).toBeNull();
    expect(host.textContent).toContain('Groups');
    expect(host.textContent).not.toContain('Directories');
    expect(newGroup?.textContent?.trim()).toBe('');
    expect(newGroup?.getAttribute('aria-label')).toBe('New group');
    expect(newGroup?.getAttribute('title')).toBe('New group');
    expect(newGroup?.querySelector('svg')).not.toBeNull();
    newGroup?.click();
    expect(onCreateGroup).toHaveBeenCalledOnce();
    expect(onCreateSessionInGroup).not.toHaveBeenCalled();
    expect(boundary?.className).toContain('select-none');
    expect(filter?.className).toContain('select-text');
  });

  it('disables group creation while disconnected', () => {
    const onCreateGroup = vi.fn();
    const { host } = renderNavigator(navigationItem(), vi.fn(), { connected: false, onCreateGroup });
    const newGroup = host.querySelector<HTMLButtonElement>('[data-testid="terminal-sidebar-add-group"]');

    expect(newGroup?.disabled).toBe(true);
    newGroup?.click();
    expect(onCreateGroup).not.toHaveBeenCalled();
  });

  it('keeps click selection while allowing drag from the full row and avatar', () => {
    const onSelectSession = vi.fn();
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }), onSelectSession);
    const sessionRow = host.querySelector<HTMLElement>('[data-terminal-session-row="session-1"]')!;
    const sessionButton = host.querySelector<HTMLButtonElement>('[data-terminal-session-id="session-1"]')!;
    const dragHandle = host.querySelector<HTMLButtonElement>('[data-terminal-session-drag-handle="session-1"]')!;

    dispatchMouseInteraction(sessionButton, 'mousedown', { clientX: 10, clientY: 10 });
    dispatchMouseInteraction(sessionButton, 'mousemove', { clientX: 13, clientY: 12 });
    dispatchMouseInteraction(sessionButton, 'mouseup', { clientX: 13, clientY: 12 });
    sessionButton.click();

    expect(sessionRow.className).toContain('cursor-pointer');
    expect(sessionRow.className).not.toContain('cursor-grab');
    expect(sessionButton.className).toContain('cursor-pointer');
    expect(sessionButton.className).not.toContain('cursor-grab');
    expect(sessionRow.getAttribute('draggable')).toBe('true');
    expect(sessionButton.getAttribute('draggable')).not.toBe('true');
    expect(dragHandle.getAttribute('draggable')).toBe('true');
    expect(dragHandle.className).toContain('cursor-pointer');
    expect(dragHandle.className).not.toContain('cursor-grab');
    expect(dragHandle.className).toContain('h-6 w-6');
    expect(sessionRow.getAttribute('aria-grabbed')).toBe('false');
    expect(onSelectSession).toHaveBeenCalledOnce();

    dragHandle.click();
    expect(onSelectSession).toHaveBeenCalledTimes(2);
  });

  it('moves a dragged session to a highlighted group target', () => {
    const onRelocateSession = vi.fn();
    const item = navigationItem({ id: 'session-1' });
    const { host } = renderNavigator(item, vi.fn(), {
      groups: [{
        id: 'default',
        name: 'Default',
        defaultWorkingDir: '/workspace',
        isDefault: true,
        expanded: true,
        itemIds: [],
        totalSessionCount: 0,
      }, {
        id: 'group-services',
        name: 'Services',
        defaultWorkingDir: '/workspace/services',
        isDefault: false,
        expanded: true,
        itemIds: ['session-1'],
        totalSessionCount: 1,
      }],
      onRelocateSession,
    });
    const sessionRow = host.querySelector<HTMLElement>('[data-terminal-session-row="session-1"]')!;
    const defaultGroup = host.querySelector<HTMLElement>('[data-terminal-group-header="default"]')!;
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(sessionRow, 'dragstart', dataTransfer);
    const dragOver = dispatchDragEvent(defaultGroup, 'dragover', dataTransfer);
    expect(defaultGroup.getAttribute('data-terminal-group-drop-target')).toBe('group');
    expect(defaultGroup.className).toContain('var(--primary)_15%');
    expect(defaultGroup.className).not.toContain('ring-2');
    expect(defaultGroup.className).not.toContain('scale-[1.01]');
    expect(defaultGroup.className).not.toContain('border-primary/70');
    expect(defaultGroup.className).not.toContain('shadow-[0_5px_16px');
    expect(host.querySelector('[data-terminal-group-drop-hint="default"]')).toBeNull();
    expect(host.querySelector('[data-redeven-tooltip-disabled="true"]')).not.toBeNull();
    const drop = dispatchDragEvent(defaultGroup, 'drop', dataTransfer);

    expect(dataTransfer.effectAllowed).toBe('move');
    expect(dataTransfer.dropEffect).toBe('move');
    expect(dragOver.defaultPrevented).toBe(true);
    expect(drop.defaultPrevented).toBe(true);
    expect(onRelocateSession).toHaveBeenCalledWith('session-1', 'default', null);
    expect(host.querySelector('[data-terminal-drag-preview]')).toBeNull();
  });

  it('returns an invalid session drag preview to its source inside the sidebar', async () => {
    vi.useFakeTimers();
    const item = navigationItem({ id: 'session-1', title: 'build shell' });
    const { host } = renderNavigator(item, vi.fn(), {
      groups: [{
        id: 'default', name: 'Default', defaultWorkingDir: '/workspace', isDefault: true,
        expanded: true, itemIds: ['session-1'], totalSessionCount: 1,
      }],
    });
    const boundary = host.querySelector<HTMLElement>('[data-terminal-drag-boundary]')!;
    const sessionRow = host.querySelector<HTMLElement>('[data-terminal-session-row="session-1"]')!;
    Object.defineProperty(boundary, 'getBoundingClientRect', {
      value: () => ({ top: 50, left: 100, width: 286, height: 400, right: 386, bottom: 450, x: 100, y: 50, toJSON: () => ({}) }),
    });
    Object.defineProperty(sessionRow, 'getBoundingClientRect', {
      value: () => ({ top: 120, left: 120, width: 230, height: 52, right: 350, bottom: 172, x: 120, y: 120, toJSON: () => ({}) }),
    });
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(sessionRow, 'dragstart', dataTransfer, 130, 140);
    const preview = boundary.querySelector<HTMLElement>('[data-terminal-drag-preview="session"]')!;
    expect(boundary.className).toContain('overflow-hidden');
    expect(preview.parentElement).toBe(boundary);
    expect(preview.textContent).toContain('build shell');
    expect(preview.style.width).toBe('230px');
    expect(preview.style.height).toBe('52px');
    expect(preview.style.transform).toBe('translate3d(20px, 70px, 0)');
    expect(preview.querySelector('[data-terminal-session-row]')).toBeNull();

    const invalidDragOver = dispatchDragEvent(boundary, 'dragover', dataTransfer, 900, 900);
    expect(invalidDragOver.defaultPrevented).toBe(true);
    expect(preview.style.transform).toBe('translate3d(56px, 348px, 0)');

    const invalidDrop = dispatchDragEvent(boundary, 'drop', dataTransfer, 900, 900);
    expect(invalidDrop.defaultPrevented).toBe(true);
    expect(preview.dataset.terminalDragPreviewReturning).toBe('true');
    expect(sessionRow.getAttribute('aria-grabbed')).toBe('false');
    expect(boundary.querySelector('[data-terminal-drag-preview]')).toBe(preview);
    expect(preview.style.transform).toBe('translate3d(20px, 70px, 0)');
    expect(preview.style.opacity).toBe('0');

    await vi.advanceTimersByTimeAsync(220);
    expect(boundary.querySelector('[data-terminal-drag-preview]')).toBeNull();
  });

  it('uses sidebar-local drag geometry inside a scaled workbench widget', async () => {
    vi.useFakeTimers();
    const { host } = renderNavigator(navigationItem({ id: 'session-1', title: 'scaled shell' }), vi.fn(), {
      groups: [{
        id: 'default', name: 'Default', defaultWorkingDir: '/workspace', isDefault: true,
        expanded: true, itemIds: ['session-1'], totalSessionCount: 1,
      }],
    });
    const boundary = host.querySelector<HTMLElement>('[data-terminal-drag-boundary]')!;
    const sessionRow = host.querySelector<HTMLElement>('[data-terminal-session-row="session-1"]')!;
    Object.defineProperties(boundary, {
      offsetWidth: { value: 286 },
      offsetHeight: { value: 400 },
      getBoundingClientRect: {
        value: () => ({ top: 50, left: 100, width: 143, height: 200, right: 243, bottom: 250, x: 100, y: 50, toJSON: () => ({}) }),
      },
    });
    Object.defineProperties(sessionRow, {
      offsetWidth: { value: 230 },
      offsetHeight: { value: 52 },
      getBoundingClientRect: {
        value: () => ({ top: 120, left: 120, width: 115, height: 26, right: 235, bottom: 146, x: 120, y: 120, toJSON: () => ({}) }),
      },
    });
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(sessionRow, 'dragstart', dataTransfer, 130, 140);
    const preview = boundary.querySelector<HTMLElement>('[data-terminal-drag-preview="session"]')!;
    expect(preview.style.width).toBe('230px');
    expect(preview.style.height).toBe('52px');
    expect(preview.style.transform).toBe('translate3d(40px, 140px, 0)');

    dispatchDragEvent(boundary, 'dragover', dataTransfer, 200, 230);
    expect(preview.style.transform).toBe('translate3d(56px, 280px, 0)');
    dispatchDragEvent(boundary, 'drop', dataTransfer, 200, 230);
    expect(preview.style.transform).toBe('translate3d(40px, 140px, 0)');

    await vi.advanceTimersByTimeAsync(220);
    expect(boundary.querySelector('[data-terminal-drag-preview]')).toBeNull();
  });

  it('shows before and after placement lines while reordering sessions', () => {
    const onRelocateSession = vi.fn();
    const firstItem = navigationItem({ id: 'session-1', title: 'alpha' });
    const secondItem = navigationItem({ id: 'session-2', title: 'beta' });
    const { host } = renderNavigator(firstItem, vi.fn(), {
      additionalItems: [secondItem],
      groups: [{
        id: 'default',
        name: 'Default',
        defaultWorkingDir: '/workspace',
        isDefault: true,
        expanded: true,
        itemIds: ['session-1', 'session-2'],
        totalSessionCount: 2,
      }],
      onRelocateSession,
    });
    const dragBoundary = host.querySelector<HTMLElement>('[data-terminal-drag-boundary]')!;
    const secondRow = host.querySelector<HTMLElement>('[data-terminal-session-row="session-2"]')!;
    const firstTreeRow = host.querySelector<HTMLElement>('[data-terminal-tree-child="session-1"]')!;
    Object.defineProperty(firstTreeRow, 'getBoundingClientRect', {
      value: () => ({ top: 100, height: 52, bottom: 152, left: 0, right: 200, width: 200, x: 0, y: 100, toJSON: () => ({}) }),
    });
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(secondRow, 'dragstart', dataTransfer);
    dispatchDragEvent(firstTreeRow, 'dragover', dataTransfer, 110);
    expect(firstTreeRow.getAttribute('data-terminal-session-drop-position')).toBe('before');
    expect(firstTreeRow.classList.contains('translate-y-[3px]')).toBe(true);
    expect(firstTreeRow.classList.contains('-translate-y-[3px]')).toBe(false);
    expect(host.querySelector('[data-terminal-session-drop-hint="session-1"]')?.textContent?.trim()).toBe('');
    dispatchDragEvent(dragBoundary, 'dragover', dataTransfer, 300);
    expect(firstTreeRow.getAttribute('data-terminal-session-drop-position')).toBeNull();
    dispatchDragEvent(firstTreeRow, 'dragover', dataTransfer, 110);
    dispatchDragEvent(firstTreeRow, 'dragleave', dataTransfer, 110);
    expect(firstTreeRow.getAttribute('data-terminal-session-drop-position')).toBe('before');
    dispatchDragEvent(firstTreeRow, 'drop', dataTransfer, 110);
    expect(onRelocateSession).toHaveBeenCalledWith('session-2', 'default', 'session-1');
  });

  it('canonicalizes adjacent session halves to one shared placement slot', () => {
    const onRelocateSession = vi.fn();
    const items = [
      navigationItem({ id: 'session-1', title: 'one' }),
      navigationItem({ id: 'session-2', title: 'two' }),
      navigationItem({ id: 'session-3', title: 'three' }),
      navigationItem({ id: 'session-4', title: 'four' }),
    ];
    const { host } = renderNavigator(items[0]!, vi.fn(), {
      additionalItems: items.slice(1),
      groups: [{
        id: 'default',
        name: 'Default',
        defaultWorkingDir: '/workspace',
        isDefault: true,
        expanded: true,
        itemIds: items.map((item) => item.id),
        totalSessionCount: items.length,
      }],
      onRelocateSession,
    });
    const source = host.querySelector<HTMLElement>('[data-terminal-session-row="session-4"]')!;
    const second = host.querySelector<HTMLElement>('[data-terminal-tree-child="session-2"]')!;
    const third = host.querySelector<HTMLElement>('[data-terminal-tree-child="session-3"]')!;
    for (const [row, top] of [[second, 100], [third, 152]] as const) {
      Object.defineProperty(row, 'getBoundingClientRect', {
        value: () => ({ top, height: 52, bottom: top + 52, left: 0, right: 200, width: 200, x: 0, y: top, toJSON: () => ({}) }),
      });
    }
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(source, 'dragstart', dataTransfer);
    dispatchDragEvent(second, 'dragover', dataTransfer, 145);
    expect(host.querySelectorAll('[data-terminal-session-drop-hint]')).toHaveLength(1);
    expect(third.getAttribute('data-terminal-session-drop-position')).toBe('before');
    expect(second.getAttribute('data-terminal-session-drop-position')).toBeNull();

    dispatchDragEvent(third, 'dragover', dataTransfer, 160);
    expect(host.querySelectorAll('[data-terminal-session-drop-hint]')).toHaveLength(1);
    expect(third.getAttribute('data-terminal-session-drop-position')).toBe('before');
    dispatchDragEvent(third, 'drop', dataTransfer, 160);
    expect(onRelocateSession).toHaveBeenCalledWith('session-4', 'default', 'session-3');
  });

  it('reorders movable groups with one canonical boundary and a group-shaped preview', () => {
    const onReorderGroup = vi.fn();
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }), vi.fn(), {
      groups: [{
        id: 'default', name: 'Default', defaultWorkingDir: '/workspace', isDefault: true,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }, {
        id: 'alpha', name: 'Alpha', defaultWorkingDir: '/alpha', isDefault: false,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }, {
        id: 'beta', name: 'Beta', defaultWorkingDir: '/beta', isDefault: false,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }, {
        id: 'gamma', name: 'Gamma', defaultWorkingDir: '/gamma', isDefault: false,
        expanded: false, itemIds: ['session-1'], totalSessionCount: 1,
      }],
      onReorderGroup,
    });
    const defaultHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="default"]')!;
    const dragBoundary = host.querySelector<HTMLElement>('[data-terminal-drag-boundary]')!;
    const alphaHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="alpha"]')!;
    const betaHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="beta"]')!;
    const gammaHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="gamma"]')!;
    expect(defaultHeader.getAttribute('draggable')).toBe('false');
    expect(gammaHeader.getAttribute('draggable')).toBe('true');
    Object.defineProperty(dragBoundary, 'getBoundingClientRect', {
      value: () => ({ top: 0, left: 0, width: 286, height: 600, right: 286, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }),
    });
    for (const [row, top] of [[alphaHeader, 100], [betaHeader, 144], [gammaHeader, 188]] as const) {
      Object.defineProperty(row, 'getBoundingClientRect', {
        value: () => ({ top, height: 44, bottom: top + 44, left: 5, right: 281, width: 276, x: 5, y: top, toJSON: () => ({}) }),
      });
    }
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(gammaHeader, 'dragstart', dataTransfer, 200, 24);
    expect(dataTransfer.setDragImage).toHaveBeenCalledTimes(1);
    const preview = dragBoundary.querySelector<HTMLElement>('[data-terminal-drag-preview="group"]')!;
    expect(preview.textContent).toContain('Gamma');
    expect(preview.style.width).toBe('276px');
    expect(preview.style.height).toBe('44px');
    expect(preview.parentElement).toBe(dragBoundary);
    expect((dataTransfer.setDragImage as ReturnType<typeof vi.fn>).mock.calls[0]?.[0])
      .toHaveProperty('dataset.terminalNativeDragImage', 'true');
    dispatchDragEvent(alphaHeader, 'dragover', dataTransfer, 140);
    expect(host.querySelectorAll('[data-terminal-group-order-drop-hint]')).toHaveLength(1);
    expect(host.querySelector('[data-terminal-group-order-drop-hint="beta"]')?.getAttribute('data-terminal-group-order-drop-position')).toBe('before');

    dispatchDragEvent(betaHeader, 'dragover', dataTransfer, 150);
    expect(host.querySelectorAll('[data-terminal-group-order-drop-hint]')).toHaveLength(1);
    expect(host.querySelector('[data-terminal-group-order-drop-hint="beta"]')?.getAttribute('data-terminal-group-order-drop-position')).toBe('before');
    dispatchDragEvent(dragBoundary, 'dragover', dataTransfer, 400);
    expect(host.querySelectorAll('[data-terminal-group-order-drop-hint]')).toHaveLength(0);
    dispatchDragEvent(betaHeader, 'dragover', dataTransfer, 150);
    dispatchDragEvent(betaHeader, 'dragleave', dataTransfer, 150);
    expect(host.querySelector('[data-terminal-group-order-drop-hint="beta"]')?.getAttribute('data-terminal-group-order-drop-position')).toBe('before');
    dispatchDragEvent(betaHeader, 'drop', dataTransfer, 150);
    expect(onReorderGroup).toHaveBeenCalledWith('gamma', 'beta');
    expect(host.querySelector('[data-terminal-drag-preview]')).toBeNull();
  });

  it('keeps the full expanded group body available as an after-group drop target', () => {
    const onReorderGroup = vi.fn();
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }), vi.fn(), {
      groups: [{
        id: 'default', name: 'Default', defaultWorkingDir: '/workspace', isDefault: true,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }, {
        id: 'alpha', name: 'Alpha', defaultWorkingDir: '/alpha', isDefault: false,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }, {
        id: 'beta', name: 'Beta', defaultWorkingDir: '/beta', isDefault: false,
        expanded: true, itemIds: ['session-1'], totalSessionCount: 1,
      }, {
        id: 'gamma', name: 'Gamma', defaultWorkingDir: '/gamma', isDefault: false,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }],
      onReorderGroup,
    });
    const alphaHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="alpha"]')!;
    const betaBody = host.querySelector<HTMLElement>('[data-terminal-tree-child="session-1"]')!;
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(alphaHeader, 'dragstart', dataTransfer);
    dispatchDragEvent(betaBody, 'dragover', dataTransfer);

    expect(host.querySelector('[data-terminal-group-order-drop-hint="gamma"]')?.getAttribute('data-terminal-group-order-drop-position')).toBe('before');
    dispatchDragEvent(betaBody, 'drop', dataTransfer);
    expect(onReorderGroup).toHaveBeenCalledWith('alpha', 'gamma');
  });

  it('moves a group into the explicit list-end placement zone', () => {
    const onReorderGroup = vi.fn();
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }), vi.fn(), {
      groups: [{
        id: 'default', name: 'Default', defaultWorkingDir: '/workspace', isDefault: true,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }, {
        id: 'alpha', name: 'Alpha', defaultWorkingDir: '/alpha', isDefault: false,
        expanded: false, itemIds: ['session-1'], totalSessionCount: 1,
      }, {
        id: 'beta', name: 'Beta', defaultWorkingDir: '/beta', isDefault: false,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }],
      onReorderGroup,
    });
    const alphaHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="alpha"]')!;
    const listEnd = host.querySelector<HTMLElement>('[data-terminal-group-list-end]')!;
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(alphaHeader, 'dragstart', dataTransfer);
    const dragOver = dispatchDragEvent(listEnd, 'dragover', dataTransfer);
    expect(dragOver.defaultPrevented).toBe(true);
    expect(host.querySelector('[data-terminal-group-list-end-drop-hint]')).not.toBeNull();
    dispatchDragEvent(listEnd, 'drop', dataTransfer);

    expect(onReorderGroup).toHaveBeenCalledWith('alpha', null);
  });

  it('returns an invalid group drag preview to its source', async () => {
    vi.useFakeTimers();
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }), vi.fn(), {
      groups: [{
        id: 'default', name: 'Default', defaultWorkingDir: '/workspace', isDefault: true,
        expanded: false, itemIds: [], totalSessionCount: 0,
      }, {
        id: 'alpha', name: 'Alpha', defaultWorkingDir: '/alpha', isDefault: false,
        expanded: false, itemIds: ['session-1'], totalSessionCount: 1,
      }],
    });
    const boundary = host.querySelector<HTMLElement>('[data-terminal-drag-boundary]')!;
    const alphaHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="alpha"]')!;
    Object.defineProperty(boundary, 'getBoundingClientRect', {
      value: () => ({ top: 0, left: 0, width: 286, height: 600, right: 286, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }),
    });
    Object.defineProperty(alphaHeader, 'getBoundingClientRect', {
      value: () => ({ top: 100, left: 5, width: 276, height: 44, right: 281, bottom: 144, x: 5, y: 100, toJSON: () => ({}) }),
    });
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(alphaHeader, 'dragstart', dataTransfer, 112, 20);
    const preview = boundary.querySelector<HTMLElement>('[data-terminal-drag-preview="group"]')!;
    const invalidDragOver = dispatchDragEvent(boundary, 'dragover', dataTransfer, 590, 400);
    expect(invalidDragOver.defaultPrevented).toBe(true);
    expect(preview.style.transform).toBe('translate3d(10px, 556px, 0)');

    const invalidDrop = dispatchDragEvent(boundary, 'drop', dataTransfer, 590, 400);
    expect(invalidDrop.defaultPrevented).toBe(true);
    expect(preview.dataset.terminalDragPreviewReturning).toBe('true');
    expect(alphaHeader.getAttribute('aria-grabbed')).toBe('false');
    expect(preview.style.transform).toBe('translate3d(5px, 100px, 0)');
    await vi.advanceTimersByTimeAsync(220);
    expect(boundary.querySelector('[data-terminal-drag-preview]')).toBeNull();
  });

  it('clears drop affordances immediately when a native drag ends outside the navigator', () => {
    const item = navigationItem({ id: 'session-1' });
    const { host } = renderNavigator(item, vi.fn(), {
      groups: [{
        id: 'default',
        name: 'Default',
        defaultWorkingDir: '/workspace',
        isDefault: true,
        expanded: true,
        itemIds: ['session-1'],
        totalSessionCount: 1,
      }, {
        id: 'services',
        name: 'Services',
        defaultWorkingDir: '/services',
        isDefault: false,
        expanded: true,
        itemIds: [],
        totalSessionCount: 0,
      }],
    });
    const sessionRow = host.querySelector<HTMLElement>('[data-terminal-session-row="session-1"]')!;
    const servicesGroup = host.querySelector<HTMLElement>('[data-terminal-group-header="services"]')!;
    const dataTransfer = createDataTransfer();

    dispatchDragEvent(sessionRow, 'dragstart', dataTransfer);
    dispatchDragEvent(servicesGroup, 'dragover', dataTransfer);
    expect(servicesGroup.getAttribute('data-terminal-group-drop-target')).toBe('group');

    document.dispatchEvent(new Event('dragend', { bubbles: true }));

    expect(servicesGroup.getAttribute('data-terminal-group-drop-target')).toBeNull();
    expect(sessionRow.getAttribute('aria-grabbed')).toBe('false');
  });

  it('does not intercept unrelated external drags', () => {
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }));
    const boundary = host.querySelector<HTMLElement>('[data-terminal-drag-boundary]')!;
    const dataTransfer = createDataTransfer();
    dataTransfer.setData('text/plain', 'external content');

    const dragOver = dispatchDragEvent(boundary, 'dragover', dataTransfer);

    expect(dragOver.defaultPrevented).toBe(false);
    expect(dataTransfer.dropEffect).toBe('none');
  });

  it('opens the same group menu from right click and the overflow action', () => {
    const onOpenGroupContextMenu = vi.fn();
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }), vi.fn(), {
      groups: [{
        id: 'group-services',
        name: 'Services',
        defaultWorkingDir: '/workspace/services',
        isDefault: false,
        expanded: true,
        itemIds: ['session-1'],
        totalSessionCount: 1,
      }],
      onOpenGroupContextMenu,
    });
    const groupHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="group-services"]')!;
    groupHeader.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    host.querySelector<HTMLButtonElement>('[data-testid="terminal-group-actions-group-services"]')?.click();

    expect(onOpenGroupContextMenu).toHaveBeenCalledTimes(2);
    expect(onOpenGroupContextMenu.mock.calls.map((call) => call[1])).toEqual(['group-services', 'group-services']);
    expect(groupHeader.querySelectorAll('.cursor-pointer').length).toBeGreaterThanOrEqual(3);
    expect(host.querySelector('[data-terminal-session-row="session-1"]')?.className).toContain('cursor-pointer');
    expect(host.querySelector('[data-terminal-session-row="session-1"]')?.getAttribute('draggable')).toBe('true');
    expect(host.querySelector('[data-terminal-session-id="session-1"]')?.hasAttribute('draggable')).toBe(false);
    expect(host.querySelector('[data-terminal-session-drag-handle="session-1"]')?.getAttribute('draggable')).toBe('true');
  });

  it('opens group creation only from the session tree blank area', () => {
    const onOpenTreeContextMenu = vi.fn();
    const onOpenGroupContextMenu = vi.fn();
    const { host } = renderNavigator(navigationItem({ id: 'session-1' }), vi.fn(), {
      groups: [{
        id: 'group-services', name: 'Services', defaultWorkingDir: '/workspace/services', isDefault: false,
        expanded: true, itemIds: ['session-1'], totalSessionCount: 1,
      }],
      onOpenTreeContextMenu,
      onOpenGroupContextMenu,
    });
    const listEnd = host.querySelector<HTMLElement>('[data-terminal-group-list-end]')!;
    const groupHeader = host.querySelector<HTMLElement>('[data-terminal-group-header="group-services"]')!;

    listEnd.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    groupHeader.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    expect(onOpenTreeContextMenu).toHaveBeenCalledOnce();
    expect(onOpenGroupContextMenu).toHaveBeenCalledOnce();
  });
});
