// @vitest-environment jsdom

import { LayoutProvider, NotificationProvider } from '@floegence/floe-webapp-core';
import { ProtocolProvider } from '@floegence/floe-webapp-protocol';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { redevenV1Contract } from '../protocol/redeven_v1';
import { GitChangesPanel, type GitChangesPanelProps } from './GitChangesPanel';

const resizeObserverState = {
  observers: [] as Array<{
    callback: ResizeObserverCallback;
    elements: Element[];
  }>,
};

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function defineElementWidth(element: Element, width: number) {
  Object.defineProperty(element, 'offsetWidth', {
    configurable: true,
    get: () => width,
  });
}

function triggerResizeObservers() {
  for (const observer of resizeObserverState.observers) {
    observer.callback(
      observer.elements.map((element) => ({
        target: element,
        contentRect: {
          width: (element as HTMLElement).offsetWidth ?? 0,
          height: 0,
          top: 0,
          left: 0,
          bottom: 0,
          right: (element as HTMLElement).offsetWidth ?? 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        },
      }) as ResizeObserverEntry),
      {} as ResizeObserver,
    );
  }
}

async function setHeaderWidth(host: HTMLElement, width: number) {
  const header = host.querySelector('[data-git-changes-header-density]') as HTMLElement | null;
  expect(header).toBeTruthy();
  defineElementWidth(header!, width);
  triggerResizeObservers();
  await flush();
  return header;
}

async function clickDropdownMenuItem(trigger: HTMLButtonElement | null | undefined, label: string) {
  expect(trigger).toBeTruthy();
  trigger!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await flush();

  const menuItem = Array.from(document.body.querySelectorAll('[role="menu"] button'))
    .find((node) => node.textContent?.trim() === label) as HTMLButtonElement | undefined;
  expect(menuItem).toBeTruthy();
  menuItem!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await flush();
}

function renderChangesPanel(host: HTMLElement, props: GitChangesPanelProps) {
  return render(() => (
    <LayoutProvider>
      <NotificationProvider>
        <ProtocolProvider contract={redevenV1Contract}>
          <div class="h-[620px]">
            <GitChangesPanel {...props} />
          </div>
        </ProtocolProvider>
      </NotificationProvider>
    </LayoutProvider>
  ), host);
}

function openContextMenu(target: Element, options: MouseEventInit = {}) {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 48,
    clientY: 72,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
}

function findContextMenuItem(...labels: string[]): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
    .find((node) => labels.some((label) => (node.textContent?.trim() ?? '').startsWith(label)));
}

async function selectContextMenuItem(...labels: string[]) {
  await flush();
  const menuItem = findContextMenuItem(...labels);
  expect(menuItem).toBeTruthy();
  menuItem!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await flush();
}

beforeEach(() => {
  vi.stubGlobal('queueMicrotask', (callback: VoidFunction) => callback());
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })),
  });

  resizeObserverState.observers.length = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    return window.setTimeout(() => callback(performance.now()), 0);
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
    window.clearTimeout(handle);
  });
  vi.stubGlobal('ResizeObserver', class {
    private readonly record: {
      callback: ResizeObserverCallback;
      elements: Element[];
    };

    constructor(callback: ResizeObserverCallback) {
      this.record = {
        callback,
        elements: [],
      };
      resizeObserverState.observers.push(this.record);
    }

    observe(element: Element) {
      this.record.elements.push(element);
    }

    unobserve(element: Element) {
      this.record.elements = this.record.elements.filter((entry) => entry !== element);
    }

    disconnect() {
      this.record.elements = [];
    }
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function findGitTitleDot(container: ParentNode, label: string): HTMLSpanElement | null {
  const labelNode = Array.from(container.querySelectorAll('div')).find((node) => (
    node.textContent?.trim() === label
    && node.className.includes('tracking-[0.16em]')
  )) as HTMLDivElement | undefined;
  expect(labelNode).toBeTruthy();
  return labelNode?.parentElement?.querySelector('span[aria-hidden="true"]') as HTMLSpanElement | null;
}

function expandTree(host: HTMLElement) {
  for (let depth = 0; depth < 16; depth++) {
    const closed = Array.from(host.querySelectorAll<HTMLElement>('[role="treeitem"][aria-expanded="false"]'));
    if (!closed.length) break;
    closed.forEach(row => row.querySelector<HTMLButtonElement>('[data-git-tree-select]')?.click());
  }
}

describe('GitChangesPanel interactions', () => {
  it('opens file actions without bubbling and preserves the right-click target snapshot', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onAskFlower = vi.fn();
    const bubbledContextMenu = vi.fn();
    host.addEventListener('contextmenu', bubbledContextMenu);
    const item = {
      section: 'unstaged' as const,
      changeType: 'modified',
      path: 'src/original.ts',
      displayPath: 'src/original.ts',
      additions: 3,
      deletions: 1,
    };

    const dispose = renderChangesPanel(host, {
      repoSummary: {
        repoRootPath: '/workspace/repo',
        headRef: 'main',
        workspaceSummary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      },
      workspace: {
        repoRootPath: '/workspace/repo',
        summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
        staged: [],
        unstaged: [item],
        untracked: [],
        conflicted: [],
      },
      selectedSection: 'changes',
      onAskFlower,
    });

    try {
      expandTree(host);
      const row = host.querySelector('[data-git-tree-path="src/original.ts"] > [data-git-changes-context-target="item"]');
      expect(row).toBeTruthy();
      const event = openContextMenu(row!);
      expect(event.defaultPrevented).toBe(true);
      expect(bubbledContextMenu).not.toHaveBeenCalled();

      item.path = 'src/mutated.ts';
      item.displayPath = 'src/mutated.ts';
      await selectContextMenuItem('Ask Flower', 'git.contextMenu.askFlower');

      expect(onAskFlower).toHaveBeenCalledWith({
        kind: 'workspace_item',
        repoRootPath: '/workspace/repo',
        headRef: 'main',
        section: 'changes',
        item: {
          section: 'unstaged',
          changeType: 'modified',
          path: 'src/original.ts',
          displayPath: 'src/original.ts',
          additions: 3,
          deletions: 1,
        },
      }, { x: 48, y: 72 });

      row!.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'F10',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }));
      await flush();
      expect(findContextMenuItem('Ask Flower', 'git.contextMenu.askFlower')).toBeTruthy();
    } finally {
      dispose();
    }
  });

  it('uses renamed paths for preview and copy while hiding deleted-file preview', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onPreviewCurrentFile = vi.fn();
    const onCopyText = vi.fn();
    const onOpenInTerminal = vi.fn();
    const renamedItem = {
      section: 'unstaged' as const,
      changeType: 'renamed',
      path: 'src/old.ts',
      oldPath: 'src/old.ts',
      newPath: 'src/new.ts',
      displayPath: 'src/old.ts -> src/new.ts',
    };
    const deletedItem = {
      section: 'unstaged' as const,
      changeType: 'deleted',
      path: 'src/deleted.ts',
      displayPath: 'src/deleted.ts',
    };

    const dispose = renderChangesPanel(host, {
      repoSummary: {
        repoRootPath: '/workspace/repo',
        worktreePath: '/workspace/repo-worktree',
        workspaceSummary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
      },
      workspace: {
        repoRootPath: '/workspace/repo',
        summary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
        staged: [],
        unstaged: [renamedItem, deletedItem],
        untracked: [],
        conflicted: [],
      },
      selectedSection: 'changes',
      onPreviewCurrentFile,
      onCopyText,
      onOpenInTerminal,
    });

    try {
      expandTree(host);
      const rows = ['src/new.ts', 'src/deleted.ts'].map(path => host.querySelector(`[data-git-tree-path="${path}"] > [data-git-changes-context-target="item"]`));
      expect(rows).toHaveLength(2);

      openContextMenu(rows[0]!);
      await selectContextMenuItem('Preview Current File', 'git.contextMenu.previewCurrentFile');
      expect(onPreviewCurrentFile).toHaveBeenCalledWith({
        absolutePath: '/workspace/repo-worktree/src/new.ts',
        parentDirectoryPath: '/workspace/repo-worktree/src',
        relativePath: 'src/new.ts',
        canPreviewCurrentFile: true,
      });

      openContextMenu(rows[0]!);
      await selectContextMenuItem('Copy Relative Path', 'git.contextMenu.copyRelativePath');
      expect(onCopyText).toHaveBeenCalledWith('src/new.ts');

      openContextMenu(rows[0]!);
      await selectContextMenuItem('Open Terminal', 'git.contextMenu.openTerminal');
      expect(onOpenInTerminal).toHaveBeenCalledWith({
        path: '/workspace/repo-worktree/src',
        preferredName: 'src',
      });

      openContextMenu(rows[1]!);
      await flush();
      const deletedPreview = findContextMenuItem('Preview Current File', 'git.contextMenu.previewCurrentFile');
      expect(deletedPreview).toBeUndefined();
      expect(onPreviewCurrentFile).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
  });

  it('routes directory context actions through existing scoped callbacks', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onNavigateDirectory = vi.fn();
    const onStageSelected = vi.fn();
    const onDiscardSelected = vi.fn();
    const directoryItem = {
      section: 'unstaged' as const,
      entryKind: 'directory' as const,
      changeType: 'modified',
      path: 'src/ui',
      displayPath: 'src/ui',
      directoryPath: 'src/ui',
      descendantFileCount: 4,
      containsUnstaged: true,
    };

    const dispose = renderChangesPanel(host, {
      workspace: {
        repoRootPath: '/workspace/repo',
        summary: { stagedCount: 0, unstagedCount: 4, untrackedCount: 0, conflictedCount: 0 },
        staged: [],
        unstaged: [directoryItem],
        untracked: [],
        conflicted: [],
      },
      selectedSection: 'changes',
      onNavigateDirectory,
      onStageSelected,
      onDiscardSelected,
    });

    try {
      expandTree(host);
      const row = host.querySelector('[data-git-tree-path="src/ui"] > [data-git-changes-context-target="item"]');
      expect(row).toBeTruthy();

      openContextMenu(row!);
      await selectContextMenuItem('Open Directory', 'git.contextMenu.openDirectory');
      expect(onNavigateDirectory).toHaveBeenCalledWith('src/ui');

      openContextMenu(row!);
      await selectContextMenuItem('Stage', 'git.contextMenu.stage');
      expect(onStageSelected).toHaveBeenCalledWith(directoryItem);

      openContextMenu(row!);
      await selectContextMenuItem('Discard', 'git.contextMenu.discard');
      const confirmButton = Array.from(document.body.querySelectorAll('button'))
        .find((node) => node.textContent?.trim() === 'Discard Folder');
      expect(confirmButton).toBeTruthy();
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(onDiscardSelected).toHaveBeenCalledWith(directoryItem);
    } finally {
      dispose();
    }
  });

  it('opens current-scope actions from blank space and the keyboard with exact directory payloads', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onAskFlower = vi.fn();
    const onOpenInTerminal = vi.fn();
    const onBrowseFiles = vi.fn();
    const onBulkAction = vi.fn();
    const onOpenCommitDialog = vi.fn();
    const onOpenStash = vi.fn();
    const item = {
      section: 'unstaged' as const,
      changeType: 'modified',
      path: 'src/ui/panel.ts',
      displayPath: 'src/ui/panel.ts',
    };
    const stagedItem = {
      section: 'staged' as const,
      changeType: 'modified',
      path: 'src/staged.ts',
      displayPath: 'src/staged.ts',
    };

    const dispose = renderChangesPanel(host, {
      repoSummary: {
        repoRootPath: '/workspace/repo',
        worktreePath: '/workspace/repo-worktree',
        headRef: 'feature/menu',
        workspaceSummary: { stagedCount: 1, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      },
      workspace: {
        repoRootPath: '/workspace/repo',
        summary: { stagedCount: 1, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
        staged: [stagedItem],
        unstaged: [item],
        untracked: [],
        conflicted: [],
      },
      workspacePages: {
        changes: {
          items: [item],
          totalCount: 1,
          scopeFileCount: 1,
          nextOffset: 1,
          hasMore: false,
          loading: false,
          error: '',
          initialized: true,
          directoryPath: 'src/ui',
          breadcrumbs: [],
        },
      },
      selectedSection: 'changes',
      onAskFlower,
      onOpenInTerminal,
      onBrowseFiles,
      onBulkAction,
      onOpenCommitDialog,
      onOpenStash,
    });

    try {
      const sectionTarget = host.querySelector('[data-git-changes-context-target="section"]') as HTMLElement | null;
      expect(sectionTarget).toBeTruthy();

      openContextMenu(sectionTarget!);
      await selectContextMenuItem('Open Terminal', 'git.contextMenu.openTerminal');
      expect(onOpenInTerminal).toHaveBeenCalledWith({
        path: '/workspace/repo-worktree/src/ui',
        preferredName: 'ui',
      });

      sectionTarget!.focus();
      sectionTarget!.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ContextMenu',
        bubbles: true,
        cancelable: true,
      }));
      await selectContextMenuItem('Ask Flower', 'git.contextMenu.askFlower');
      expect(onAskFlower).toHaveBeenCalledWith({
        kind: 'workspace_section',
        repoRootPath: '/workspace/repo',
        headRef: 'feature/menu',
        section: 'changes',
        items: [item],
      }, { x: 0, y: 0 });

      sectionTarget!.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'F10',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }));
      await selectContextMenuItem('Browse Files', 'git.contextMenu.browseFiles');
      expect(onBrowseFiles).toHaveBeenCalledWith({
        path: '/workspace/repo-worktree/src/ui',
        preferredName: 'ui',
      });

      openContextMenu(sectionTarget!);
      await selectContextMenuItem('Stage', 'git.contextMenu.stage');
      expect(onBulkAction).toHaveBeenCalledWith('changes');

      openContextMenu(sectionTarget!);
      await selectContextMenuItem('Commit', 'git.changes.commitAction');
      expect(onOpenCommitDialog).toHaveBeenCalledTimes(1);

      openContextMenu(sectionTarget!);
      await selectContextMenuItem('Stash', 'git.changes.stashAction');
      expect(onOpenStash).toHaveBeenCalledWith({
        tab: 'save',
        repoRootPath: '/workspace/repo',
        source: 'changes',
      });
    } finally {
      dispose();
    }
  });

  it('renders the selected section as a collapsed tree with status and exact paths', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 1, unstagedCount: 2, untrackedCount: 1, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 1, unstagedCount: 2, untrackedCount: 1, conflictedCount: 0 },
                  staged: [{ section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts', additions: 3, deletions: 1 }],
                  unstaged: [{ section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts', additions: 4, deletions: 2 }],
                  untracked: [{ section: 'untracked', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt', additions: 10, deletions: 0 }],
                  conflicted: [],
                }}
                selectedSection="changes"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      expect(host.querySelector('.git-changes-scope')?.textContent).toContain('Workspace');
      expect(host.querySelector('[data-git-tree-path="src"]')?.getAttribute('aria-expanded')).toBe('false');
      expect(host.querySelector('[data-git-tree-select="src/next.ts"]')).toBeNull();
      expandTree(host);
      expect(host.querySelector('[data-git-tree-select="src/next.ts"]')?.getAttribute('title')).toBe('src/next.ts');
      expect(host.textContent).toContain('src/next.ts');
      expect(host.querySelector('[aria-label="+ Stage"]')).toBeTruthy();
      expect(host.querySelector('[data-git-diff-panel]')).toBeTruthy();
      expect(host.textContent).not.toContain('Ready to Commit');
      expect(host.querySelector('tbody tr td:nth-child(2) .rounded-full')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('switches the workspace header between collapsed, compact, and comfortable densities based on container width', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 19, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 19, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [{ section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts', additions: 4, deletions: 2 }],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="changes"
                onAskFlower={() => undefined}
                onOpenInTerminal={() => undefined}
                onBrowseFiles={() => undefined}
                onOpenStash={() => undefined}
                onBulkAction={() => undefined}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      const header = await setHeaderWidth(host, 560);
      expect(header?.getAttribute('data-git-changes-header-density')).toBe('collapsed');
      expect(host.querySelector('button[aria-label="Ask Flower"]')).toBeNull();
      expect(host.querySelector('button[aria-label="Terminal"]')).toBeNull();
      expect(host.querySelector('button[aria-label="Files"]')).toBeNull();
      expect(host.querySelector('button[aria-label="More actions"]')).toBeTruthy();

      await setHeaderWidth(host, 720);
      expect(header?.getAttribute('data-git-changes-header-density')).toBe('compact');
      expect(host.querySelector('button[aria-label="Ask Flower"]')).toBeNull();
      expect(host.querySelector('button[aria-label="Terminal"]')).toBeTruthy();
      expect(host.querySelector('button[aria-label="Files"]')).toBeTruthy();
      expect(host.querySelector('button[aria-label="More actions"]')).toBeTruthy();

      await setHeaderWidth(host, 960);
      expect(header?.getAttribute('data-git-changes-header-density')).toBe('comfortable');
      expect(host.querySelector('button[aria-label="Ask Flower"]')).toBeTruthy();
      expect(host.querySelector('button[aria-label="Terminal"]')).toBeTruthy();
      expect(host.querySelector('button[aria-label="Files"]')).toBeTruthy();
      expect(host.querySelector('[data-git-changes-header-density] button[aria-label="More actions"]')).toBeNull();
      expect(host.textContent).not.toContain('Stage what you want to keep, then commit.');
    } finally {
      dispose();
    }
  });

  it('keeps overflow actions wired to the same commands when the header collapses', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onOpenInTerminal = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 19, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 19, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [{ section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts', additions: 4, deletions: 2 }],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="changes"
                onAskFlower={() => undefined}
                onOpenInTerminal={onOpenInTerminal}
                onBrowseFiles={() => undefined}
                onOpenStash={() => undefined}
                onBulkAction={() => undefined}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await setHeaderWidth(host, 560);
      const moreActionsButton = host.querySelector('button[aria-label="More actions"]') as HTMLButtonElement | null;
      await clickDropdownMenuItem(moreActionsButton, 'Open in Terminal');

      expect(onOpenInTerminal).toHaveBeenCalledWith({
        path: '/workspace/repo',
        preferredName: 'repo',
      });
    } finally {
      dispose();
    }
  });

  it('renders a semantic warning dot for the workspace title block', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [{ section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts', additions: 4, deletions: 2 }],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="changes"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      const workspaceDot = findGitTitleDot(host, 'Workspace');
      expect(workspaceDot?.className).toContain('git-tone-dot');
      expect(workspaceDot?.className).toContain('git-tone-dot--warning');
      expect(workspaceDot?.className).not.toContain('bg-warning/75');
    } finally {
      dispose();
    }
  });

  it('keeps paged totals in footer copy without inventing unloaded scroll space', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 2, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 2, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [
                    { section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts', additions: 4, deletions: 2 },
                    { section: 'staged', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt', additions: 10, deletions: 0 },
                  ],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  staged: {
                    items: [],
                    totalCount: 40,
                    nextOffset: 2,
                    hasMore: true,
                    loading: false,
                    error: '',
                    initialized: true,
                  },
                }}
                selectedSection="staged"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(host.textContent).toContain('Showing 2 of 40 files.');
      expect(host.textContent).toContain('src/app.ts');
      expect(host.textContent).toContain('notes.txt');
      expect(host.querySelectorAll('tr[aria-hidden="true"] td')).toHaveLength(0);
    } finally {
      dispose();
    }
  });

  it('opens the commit dialog and lists staged files there', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 1, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 1, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [{ section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts', additions: 3, deletions: 1 }],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="staged"
                commitMessage="ship it"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      const commitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === 'Review and commit…');
      expect(commitButton).toBeTruthy();
      commitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(document.body.textContent).toContain('Commit staged changes');
      expect(document.body.textContent).toContain('src/app.ts');
      expect(document.body.textContent).toContain('Files Ready');
      expect(document.body.textContent).toContain('Status');
      expect(document.body.textContent).toContain('Modified');
      expect(document.body.textContent).toContain('1 file');
      expect(document.body.textContent).toContain('+3');
      expect(document.body.textContent).toContain('-1');
      expect(document.body.textContent).toContain('Message');
      expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    } finally {
      dispose();
    }
  });

  it('keeps commit totals whole-index when staged pages are scoped or incomplete', async () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const dispose = renderChangesPanel(host, {
      repoSummary: { repoRootPath: '/repo', workspaceSummary: { stagedCount: 12 }, stagedStats: { additions: 232, deletions: 60 } },
      workspace: { repoRootPath: '/repo', summary: { stagedCount: 12 }, staged: [], unstaged: [], untracked: [], conflicted: [] },
      workspacePages: { staged: { directoryPath: 'src', items: [{ section: 'staged', path: 'src/one.ts', additions: 3, deletions: 1 }], totalCount: 2, scopeFileCount: 2, nextOffset: 1, hasMore: true, loading: false, error: '', initialized: true } },
      selectedSection: 'staged',
    });
    try {
      const summary = host.querySelector('[data-git-commit-summary]')!;
      expect(summary.textContent).toContain('12 files to commit');
      expect(summary.textContent).toContain('+232');
      expect(summary.textContent).toContain('−60');
    } finally { dispose(); }
  });

  it('leaves unavailable line totals absent without guessing from directory rows', () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const dispose = renderChangesPanel(host, {
      workspace: { repoRootPath: '/repo', summary: { stagedCount: 12 }, staged: [{ section: 'staged', entryKind: 'directory', path: 'src', descendantFileCount: 12 }], unstaged: [], untracked: [], conflicted: [] },
    });
    try { expect(host.querySelector('[data-git-commit-summary]')!.textContent).toBe('12 files to commit'); }
    finally { dispose(); }
  });

  it('shows directory aggregates as folders in the commit review', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const directory = { section: 'staged', entryKind: 'directory', path: 'src', directoryPath: 'src', descendantFileCount: 12, stagedFileCount: 12 };
    const dispose = renderChangesPanel(host, {
      workspace: { repoRootPath: '/repo', summary: { stagedCount: 12 }, staged: [directory], unstaged: [], untracked: [], conflicted: [] },
      workspacePages: { staged: { items: [directory], totalCount: 1, scopeFileCount: 12, nextOffset: 1, hasMore: false, loading: false, error: '', initialized: true } },
      selectedSection: 'staged', commitMessage: 'fix: ship directory',
    });
    try {
      const button = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === 'Review and commit…')!;
      button.click();
      await flush();
      const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog.textContent).toContain('12 files');
      const row = dialog.querySelector('tbody tr')!;
      expect(row.textContent).toContain('12 files');
      expect(row.textContent).not.toContain('Unknown');
      expect(dialog.textContent).not.toContain('+0');
    } finally { dispose(); }
  });

  it('describes partially loaded staged snapshots in the commit dialog', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 2, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 2, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [
                    { section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts', additions: 3, deletions: 1 },
                    { section: 'staged', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt', additions: 10, deletions: 0 },
                  ],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  staged: {
                    items: [],
                    totalCount: 40,
                    nextOffset: 2,
                    hasMore: true,
                    loading: false,
                    error: '',
                    initialized: true,
                  },
                }}
                selectedSection="staged"
                commitMessage="ship it"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      const commitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === 'Review and commit…');
      expect(commitButton).toBeTruthy();
      commitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(document.body.textContent).toContain('More staged files are available.');
      expect(document.body.textContent).not.toContain('Loaded 2 of 40 staged files.');
    } finally {
      dispose();
    }
  });

  it('surfaces a clearer loading state for paged workspace footers', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 2, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [
                    { section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts', additions: 4, deletions: 2 },
                    { section: 'staged', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt', additions: 10, deletions: 0 },
                  ],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  staged: {
                    items: [],
                    totalCount: 40,
                    nextOffset: 2,
                    hasMore: true,
                    loading: true,
                    error: '',
                    initialized: true,
                  },
                }}
                selectedSection="staged"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(host.textContent).toContain('Loading next page');
      expect(host.textContent).toContain('Loading more...');
      expect(host.querySelector('.git-inline-loading-status')).toBeNull();
      expect(host.querySelector('.git-inline-loading-status__skeleton')).toBeNull();
      expect(host.querySelector('.git-loading-indicator--inline')).toBeNull();
      expect(host.querySelector('.floe-grid-cell')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('keeps the changes table shell stable while an uninitialized section loads', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 3, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  staged: {
                    items: [],
                    totalCount: 3,
                    nextOffset: 0,
                    hasMore: false,
                    loading: true,
                    loadingMode: 'initial',
                    error: '',
                    initialized: false,
                  },
                }}
                selectedSection="staged"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      expect(host.querySelector('.git-changes-filter-slot')).toBeTruthy();
      expect(host.querySelector('.git-changes-toolbar-loading-slot')).toBeNull();
      expect(host.querySelector('.git-changes-breadcrumb-slot')).toBeTruthy();
      expect(host.querySelector('.git-changes-table-pending')).toBeTruthy();
      expect(host.querySelectorAll('.git-content-skeleton__table-row')).toHaveLength(3);
      expect(host.textContent).toContain('Loading workspace changes...');
      expect(host.textContent).not.toContain('No staged files yet.');
    } finally {
      dispose();
    }
  });

  it('keeps existing rows mounted during an initialized workspace refresh', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 1, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [{ section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts', additions: 4, deletions: 2 }],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  staged: {
                    items: [{ section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts', additions: 4, deletions: 2 }],
                    totalCount: 1,
                    nextOffset: 1,
                    hasMore: false,
                    loading: true,
                    loadingMode: 'refresh',
                    error: '',
                    initialized: true,
                  },
                }}
                selectedSection="staged"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      expect(host.textContent).toContain('src/app.ts');
      expect(host.querySelector('.git-changes-table-refresh-row')).toBeNull();
      expect(host.querySelector('.git-changes-table-pending')).toBeNull();
      expect(host.querySelector('.git-diff-split__files [data-git-content-skeleton]')).toBeNull();
      expect(host.querySelector('.git-inline-loading-status')).toBeNull();
      expect(host.textContent).not.toContain('No staged files yet.');
    } finally {
      dispose();
    }
  });

  it('shows the section-specific bulk action button and emits the selected section', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onBulkAction = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 1, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [{ section: 'untracked', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt', additions: 10, deletions: 0 }],
                  conflicted: [],
                }}
                selectedSection="changes"
                onBulkAction={onBulkAction}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      const bulkButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Stage All'));
      expect(bulkButton).toBeTruthy();
      bulkButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(onBulkAction).toHaveBeenCalledWith('changes');
    } finally {
      dispose();
    }
  });

  it('opens a discard confirmation for a pending file and emits the selected item on confirm', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onDiscardSelected = vi.fn();

    const item = {
      section: 'unstaged' as const,
      changeType: 'modified',
      path: 'src/next.ts',
      displayPath: 'src/next.ts',
      additions: 4,
      deletions: 2,
    };

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [item],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="changes"
                onDiscardSelected={onDiscardSelected}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      expandTree(host);
      const row = host.querySelector('[data-git-tree-path="src/next.ts"]')!;
      expect(row.querySelector('[aria-label="Discard..."]')).toBeNull();
      row.querySelector<HTMLButtonElement>('[aria-label="More actions"]')!.click();
      await flush();
      await selectContextMenuItem('Discard', 'git.contextMenu.discard');

      expect(document.body.textContent).toContain('Discard file changes');
      expect(document.body.textContent).toContain('src/next.ts');

      const confirmButton = Array.from(document.body.querySelectorAll('button')).find((node) => node.textContent?.trim() === 'Discard');
      expect(confirmButton).toBeTruthy();
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onDiscardSelected).toHaveBeenCalledWith(item);
    } finally {
      dispose();
    }
  });

  it('shows a discard-all confirmation for Changes and emits the current section on confirm', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onDiscardAll = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 1, conflictedCount: 0 },
                  staged: [],
                  unstaged: [{ section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts' }],
                  untracked: [{ section: 'untracked', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt' }],
                  conflicted: [],
                }}
                selectedSection="changes"
                onDiscardAll={onDiscardAll}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await setHeaderWidth(host, 960);
      const discardAllButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === 'Discard All...');
      expect(discardAllButton).toBeTruthy();
      discardAllButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(document.body.textContent).toContain('Discard pending changes');
      expect(document.body.textContent).toContain('Discard all 2 files in Changes?');

      const confirmButton = Array.from(document.body.querySelectorAll('button')).find((node) => node.textContent?.trim() === 'Discard All');
      expect(confirmButton).toBeTruthy();
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onDiscardAll).toHaveBeenCalledWith('changes', { directoryPath: '', count: 2 });
    } finally {
      dispose();
    }
  });

  it.each(['staged', 'conflicted'] as const)('shows scoped file counts and breadcrumbs for %s folders', section => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onNavigateDirectory = vi.fn();
    const dispose = renderChangesPanel(host, {
      selectedSection: section,
      workspacePages: { [section]: { initialized: true, loading: false, error: '', hasMore: false, nextOffset: 1, totalCount: 1, scopeFileCount: 3, directoryPath: 'src', breadcrumbs: [{ label: 'repo', path: '' }, { label: 'src', path: 'src' }], items: [{ section, entryKind: 'directory', directoryPath: 'src/nested', path: 'src/nested', descendantFileCount: 3 }] } },
      onNavigateDirectory,
      onBulkAction: vi.fn(),
    });
    try {
      expect(host.textContent).toContain('3 files');
      const root = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === 'repo');
      expect(root).toBeTruthy();
      root!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(onNavigateDirectory).toHaveBeenCalledWith('');
    } finally { dispose(); }
  });

  it('renders breadcrumbs for nested folders and navigates when a directory row is opened', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onNavigateDirectory = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 3, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  changes: {
                    items: [
                      {
                        section: 'changes',
                        entryKind: 'directory',
                        path: 'desktop/diagnostics',
                        displayPath: 'desktop/diagnostics',
                        directoryPath: 'desktop/diagnostics',
                        descendantFileCount: 2,
                        containsUntracked: true,
                      },
                      {
                        section: 'untracked',
                        entryKind: 'file',
                        path: 'desktop/readme.md',
                        displayPath: 'desktop/readme.md',
                      },
                    ],
                    totalCount: 2,
                    scopeFileCount: 3,
                    nextOffset: 2,
                    hasMore: false,
                    loading: false,
                    error: '',
                    initialized: true,
                    directoryPath: 'desktop',
                    breadcrumbs: [
                      { label: 'repo', path: '' },
                      { label: 'desktop', path: 'desktop' },
                    ],
                  },
                }}
                selectedSection="changes"
                onBulkAction={() => undefined}
                onNavigateDirectory={onNavigateDirectory}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      expect(host.textContent).toContain('Stage Folder');
      expect(host.textContent).toContain('repo');
      expect(host.textContent).toContain('desktop');
      expect(host.textContent).toContain('Folder');
      expect(host.textContent).toContain('3 files');

      const rootCrumb = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === 'repo');
      expect(rootCrumb).toBeTruthy();
      rootCrumb!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      const directoryButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('diagnostics'));
      expect(directoryButton).toBeTruthy();
      directoryButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onNavigateDirectory).toHaveBeenNthCalledWith(1, '');
      expect(onNavigateDirectory).toHaveBeenNthCalledWith(2, 'desktop/diagnostics');
    } finally {
      dispose();
    }
  });

  it('shows the section-specific empty state copy', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="staged"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      const emptyState = host.querySelector('[data-git-changes-empty-section="staged"]');
      expect(host.textContent).toContain('No staged files yet. Stage files from the pending sections, then open the commit dialog.');
      expect(host.textContent).not.toContain('Choose a file from the staged or pending lists to inspect its patch.');
      expect(emptyState).toBeTruthy();
      expect(emptyState?.querySelector('.git-changes-empty-state__mark')).toBeTruthy();
      expect(host.querySelector('.git-changes-table-pending')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('opens the stash window from the workspace actions', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onOpenStash = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  stashCount: 1,
                  workspaceSummary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 1, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 1, conflictedCount: 0 },
                  staged: [],
                  unstaged: [{ section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts' }],
                  untracked: [{ section: 'untracked', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt' }],
                  conflicted: [],
                }}
                selectedSection="changes"
                onOpenStash={onOpenStash}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      const stashButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Stash...')) as HTMLButtonElement | undefined;
      expect(stashButton).toBeTruthy();
      stashButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onOpenStash).toHaveBeenCalledWith({
        tab: 'save',
        repoRootPath: '/workspace/repo',
        source: 'changes',
      });
    } finally {
      dispose();
    }
  });

  it('exposes Ask Flower, Terminal, and Files from the workspace card', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onAskFlower = vi.fn();
    const onOpenInTerminal = vi.fn();
    const onBrowseFiles = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 1, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 1, conflictedCount: 0 },
                  staged: [],
                  unstaged: [{ section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts', additions: 4, deletions: 2 }],
                  untracked: [{ section: 'untracked', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt' }],
                  conflicted: [],
                }}
                selectedSection="changes"
                onAskFlower={onAskFlower}
                onOpenInTerminal={onOpenInTerminal}
                onBrowseFiles={onBrowseFiles}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await setHeaderWidth(host, 960);
      const shortcutDock = host.querySelector('[data-git-shortcut-dock]');
      const askFlowerButton = host.querySelector('button[aria-label="Ask Flower"]') as HTMLButtonElement | null;
      const openInTerminalButton = host.querySelector('button[aria-label="Terminal"]') as HTMLButtonElement | null;
      const browseFilesButton = host.querySelector('button[aria-label="Files"]') as HTMLButtonElement | null;
      const askFlowerShell = askFlowerButton?.firstElementChild as HTMLSpanElement | null;
      const askFlowerIcon = askFlowerShell?.querySelector('svg') as SVGElement | null;

      expect(shortcutDock).toBeTruthy();
      expect(shortcutDock?.className).toContain('items-center');
      expect(askFlowerButton).toBeTruthy();
      expect(openInTerminalButton).toBeTruthy();
      expect(browseFilesButton).toBeTruthy();
      expect(askFlowerButton?.dataset.gitShortcutOrb).toBe('flower');
      expect(openInTerminalButton?.dataset.gitShortcutOrb).toBe('terminal');
      expect(browseFilesButton?.dataset.gitShortcutOrb).toBe('files');
      expect(askFlowerButton?.className).toContain('h-7');
      expect(openInTerminalButton?.className).toContain('h-7');
      expect(browseFilesButton?.className).toContain('h-7');
      expect(askFlowerButton?.className).not.toContain('hover:-translate-y-0.5');
      expect(askFlowerShell?.className).toContain('redeven-surface-control');
      expect(askFlowerShell?.className).toContain('text-foreground');
      expect(askFlowerShell?.className).not.toContain('backdrop-blur');
      expect(askFlowerShell?.className).not.toContain('bg-gradient');
      expect(askFlowerIcon?.className.baseVal ?? '').toContain('text-[var(--redeven-categorical-4)]');
      expect(askFlowerButton?.textContent).toBe('');
      expect(openInTerminalButton?.textContent).toBe('');
      expect(browseFilesButton?.textContent).toBe('');

      askFlowerButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      openInTerminalButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      browseFilesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onAskFlower).toHaveBeenCalledWith({
        kind: 'workspace_section',
        repoRootPath: '/workspace/repo',
        headRef: 'main',
        section: 'changes',
        items: [
          { section: 'unstaged', changeType: 'modified', path: 'src/next.ts', displayPath: 'src/next.ts', additions: 4, deletions: 2 },
          { section: 'untracked', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt' },
        ],
      });
      expect(onOpenInTerminal).toHaveBeenCalledWith({
        path: '/workspace/repo',
        preferredName: 'repo',
      });
      expect(onBrowseFiles).toHaveBeenCalledWith({
        path: '/workspace/repo',
        preferredName: 'repo',
      });
    } finally {
      dispose();
    }
  });

  it('routes the Files shortcut to the active Git directory scope', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onBrowseFiles = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [
                    { section: 'unstaged', changeType: 'modified', path: 'src/components/Button.tsx', displayPath: 'src/components/Button.tsx' },
                  ],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  changes: {
                    items: [
                      { section: 'unstaged', changeType: 'modified', path: 'src/components/Button.tsx', displayPath: 'src/components/Button.tsx' },
                    ],
                    totalCount: 1,
                    scopeFileCount: 1,
                    nextOffset: 1,
                    hasMore: false,
                    loading: false,
                    error: '',
                    initialized: true,
                    directoryPath: 'src/components',
                    breadcrumbs: [
                      { label: 'repo', path: '' },
                      { label: 'src', path: 'src' },
                      { label: 'components', path: 'src/components' },
                    ],
                  },
                }}
                selectedSection="changes"
                onBrowseFiles={onBrowseFiles}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await setHeaderWidth(host, 960);
      const browseFilesButton = host.querySelector('button[aria-label="Files"]') as HTMLButtonElement | null;
      expect(browseFilesButton).toBeTruthy();

      browseFilesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onBrowseFiles).toHaveBeenCalledWith({
        path: '/workspace/repo/src/components',
        preferredName: 'components',
      });
    } finally {
      dispose();
    }
  });

  it('keeps breadcrumb navigation primary and uses the launch arrow for real file-browser handoff', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onNavigateDirectory = vi.fn();
    const onBrowseFiles = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 5, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  changes: {
                    items: [],
                    totalCount: 5,
                    scopeFileCount: 5,
                    nextOffset: 5,
                    hasMore: false,
                    loading: false,
                    error: '',
                    initialized: true,
                    directoryPath: 'desktop/workbench/dialogs/routing',
                    breadcrumbs: [
                      { label: 'repo', path: '' },
                      { label: 'desktop', path: 'desktop' },
                      { label: 'workbench', path: 'desktop/workbench' },
                      { label: 'dialogs', path: 'desktop/workbench/dialogs' },
                      { label: 'routing', path: 'desktop/workbench/dialogs/routing' },
                    ],
                  },
                }}
                selectedSection="changes"
                onNavigateDirectory={onNavigateDirectory}
                onBrowseFiles={onBrowseFiles}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await setHeaderWidth(host, 720);

      const launchButton = host.querySelector('button[aria-label="Open dialogs in Files"]') as HTMLButtonElement | null;
      expect(launchButton).toBeTruthy();

      launchButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onBrowseFiles).toHaveBeenCalledWith({
        path: '/workspace/repo/desktop/workbench/dialogs',
        preferredName: 'dialogs',
      });
      expect(onNavigateDirectory).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('keeps clean-state headers quiet by hiding irrelevant disabled actions', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="changes"
                onAskFlower={() => {}}
                onOpenInTerminal={() => {}}
                onBrowseFiles={() => {}}
                onOpenStash={() => {}}
                onBulkAction={() => {}}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await setHeaderWidth(host, 960);

      expect(host.querySelector('[data-git-changes-empty-section="changes"]')).toBeTruthy();
      expect(host.textContent).toContain('No pending changes');
      expect(Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Stage All'))).toBeFalsy();
      expect(host.querySelector<HTMLButtonElement>('[data-git-commit-draft] button')?.disabled).toBe(true);
      expect(Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Discard All...'))).toBeFalsy();
      expect(host.querySelector('button[aria-label="Ask Flower"]')).toBeNull();
      expect(host.querySelector('button[aria-label="Terminal"]')).toBeTruthy();
      expect(host.querySelector('button[aria-label="Files"]')).toBeTruthy();
      expect(Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.includes('Stash...'))).toBeTruthy();
      expect(host.querySelector('[data-git-changes-header-actions="inline"]')).toBeTruthy();
      expect(host.querySelector('[data-git-changes-header-actions="separate"]')).toBeNull();
      expect(host.querySelector('nav[aria-label="Breadcrumb"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('collapses breadcrumb middle segments when the header rail is narrow and keeps hidden segments navigable', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onNavigateDirectory = vi.fn();

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 5, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [],
                  conflicted: [],
                }}
                workspacePages={{
                  changes: {
                    items: [],
                    totalCount: 5,
                    scopeFileCount: 5,
                    nextOffset: 5,
                    hasMore: false,
                    loading: false,
                    error: '',
                    initialized: true,
                    directoryPath: 'desktop/workbench/dialogs/routing',
                    breadcrumbs: [
                      { label: 'repo', path: '' },
                      { label: 'desktop', path: 'desktop' },
                      { label: 'workbench', path: 'desktop/workbench' },
                      { label: 'dialogs', path: 'desktop/workbench/dialogs' },
                      { label: 'routing', path: 'desktop/workbench/dialogs/routing' },
                    ],
                  },
                }}
                selectedSection="changes"
                onNavigateDirectory={onNavigateDirectory}
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      await setHeaderWidth(host, 720);

      const breadcrumb = host.querySelector('nav[aria-label="Breadcrumb"]') as HTMLElement | null;
      expect(breadcrumb).toBeTruthy();

      const hiddenMeasure = breadcrumb?.querySelector('div[aria-hidden="true"]') as HTMLDivElement | null;
      expect(hiddenMeasure).toBeTruthy();

      defineElementWidth(breadcrumb!, 276);
      const measureChildren = Array.from(hiddenMeasure!.children);
      const segmentWidths = [40, 68, 84, 72, 60];
      for (const [index, width] of segmentWidths.entries()) {
        defineElementWidth(measureChildren[index]!, width);
      }
      defineElementWidth(measureChildren[segmentWidths.length]!, 12);
      defineElementWidth(measureChildren[segmentWidths.length + 1]!, 28);

      triggerResizeObservers();
      await flush();

      const visibleButtons = Array.from(breadcrumb!.querySelectorAll('button'))
        .filter((node) => node.closest('[aria-hidden="true"]') === null)
        .map((node) => node.textContent?.trim())
        .filter(Boolean);

      expect(visibleButtons).toContain('repo');
      expect(visibleButtons).toContain('dialogs');
      expect(visibleButtons).toContain('routing');
      expect(visibleButtons).toContain('…');
      expect(visibleButtons).not.toContain('desktop');
      expect(visibleButtons).not.toContain('workbench');

      const ellipsisButton = Array.from(breadcrumb!.querySelectorAll('button'))
        .find((node) => node.closest('[aria-hidden="true"]') === null && node.textContent?.trim() === '…') as HTMLButtonElement | undefined;
      await clickDropdownMenuItem(ellipsisButton, 'workbench');
      expect(onNavigateDirectory).toHaveBeenCalledWith('desktop/workbench');
    } finally {
      dispose();
    }
  });

  it('shows the selected file diff beside the file list without a dialog', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                repoSummary={{
                  repoRootPath: '/workspace/repo',
                  headRef: 'main',
                  workspaceSummary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
                }}
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
                  staged: [],
                  unstaged: [{
                    section: 'unstaged',
                    changeType: 'modified',
                    path: 'src/next.ts',
                    displayPath: 'src/next.ts',
                    additions: 4,
                    deletions: 2,
                    patchText: ['@@ -1,2 +1,2 @@', '-oldLine();', '+newLine();'].join('\n'),
                  }],
                  untracked: [],
                  conflicted: [],
                }}
                selectedSection="changes"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      expandTree(host);
      const fileButton = host.querySelector<HTMLButtonElement>('[data-git-tree-select="src/next.ts"]');
      expect(fileButton).toBeTruthy();
      fileButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.textContent).toContain('src/next.ts');
      expect(host.textContent).toContain('newLine();');
      expect(host.querySelector('[data-git-diff-split]')).toBeTruthy();
      expect(host.querySelector('[data-git-diff-panel]')).toBeTruthy();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('renders untracked diff content when the file includes patch text', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <NotificationProvider>
          <ProtocolProvider contract={redevenV1Contract}>
            <div class="h-[620px]">
              <GitChangesPanel
                workspace={{
                  repoRootPath: '/workspace/repo',
                  summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 1, conflictedCount: 0 },
                  staged: [],
                  unstaged: [],
                  untracked: [{
                    section: 'untracked',
                    changeType: 'added',
                    path: 'spec/architecture/global-control-plane.md',
                    displayPath: 'spec/architecture/global-control-plane.md',
                    additions: 2,
                    deletions: 0,
                    patchText: [
                      'diff --git a/spec/architecture/global-control-plane.md b/spec/architecture/global-control-plane.md',
                      'new file mode 100644',
                      '--- /dev/null',
                      '+++ b/spec/architecture/global-control-plane.md',
                      '@@ -0,0 +1,2 @@',
                      '+# Control Plane',
                      '+More details',
                    ].join('\n'),
                  }],
                  conflicted: [],
                }}
                selectedSection="changes"
              />
            </div>
          </ProtocolProvider>
        </NotificationProvider>
      </LayoutProvider>
    ), host);

    try {
      expandTree(host);
      const fileButton = host.querySelector<HTMLButtonElement>('[data-git-tree-select="spec/architecture/global-control-plane.md"]');
      expect(fileButton).toBeTruthy();
      fileButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[data-git-diff-panel]')).toBeTruthy();
      expect(document.body.textContent).toContain('Control Plane');
      expect(document.body.textContent).toContain('More details');
    } finally {
      dispose();
    }
  });
});
