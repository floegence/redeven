// @vitest-environment jsdom

import { LayoutProvider } from '@floegence/floe-webapp-core';
import type {
  ContextMenuCallbacks,
  ContextMenuEvent,
  ContextMenuItem,
  FileBrowserRevealRequest,
  FileItem,
} from '@floegence/floe-webapp-core/file-browser';
import { RpcError } from '@floegence/floe-webapp-protocol';
import { Show, createEffect, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EnvContext, type EnvContextValue } from '../pages/EnvContext';
import type { EnvViewMode } from '../envViewMode';
import { RemoteFileBrowser } from './RemoteFileBrowser';
import type { GitAskFlowerRequest } from '../utils/gitBrowserShortcuts';

const treeLoaderStore = vi.hoisted(() => ({ current: undefined as undefined | ((section: string, path: string, offset?: number) => Promise<any>) }));

const mobileLayout = vi.hoisted(() => ({ value: false }));

const widgetStateStore = vi.hoisted(() => ({
  values: {} as Record<string, Record<string, unknown>>,
  updateCalls: [] as Array<{ widgetId: string; key: string; value: unknown }>,
}));

const persistStore = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  loadCalls: [] as Array<{ key: string; fallback: unknown }>,
  saveCalls: [] as Array<{ key: string; value: unknown }>,
}));

function splitScopedEnvKey(prefix: string, key: string): { scope: string; envId: string } | null {
  if (!key.startsWith(prefix)) return null;
  const tail = key.slice(prefix.length);
  const separatorIndex = tail.indexOf(':');
  if (separatorIndex < 0) return null;
  const scope = tail.slice(0, separatorIndex).trim();
  const envId = tail.slice(separatorIndex + 1).trim();
  return scope && envId ? { scope, envId } : null;
}

function splitEnvScopedKey(prefix: string, key: string): { envId: string; scope: string } | null {
  if (!key.startsWith(prefix)) return null;
  const tail = key.slice(prefix.length);
  const separatorIndex = tail.lastIndexOf(':');
  if (separatorIndex < 0) return null;
  const envId = tail.slice(0, separatorIndex).trim();
  const scope = tail.slice(separatorIndex + 1).trim();
  return scope && envId ? { envId, scope } : null;
}

function readWidgetScopedPersistedValue(key: string): unknown {
  const sidebarPrefix = 'redeven:remote-file-browser:page-sidebar-width:';
  if (key.startsWith(sidebarPrefix)) {
    const widgetId = key.slice(sidebarPrefix.length);
    return widgetStateStore.values[widgetId]?.browserSidebarWidth;
  }

  const lastPath = splitScopedEnvKey('files:lastPath:', key);
  if (lastPath) {
    return (widgetStateStore.values[lastPath.scope]?.lastPathByEnv as Record<string, unknown> | undefined)?.[lastPath.envId];
  }

  const showHidden = splitEnvScopedKey('redeven:remote-file-browser:show-hidden:', key);
  if (showHidden) {
    return (widgetStateStore.values[showHidden.scope]?.showHiddenByEnv as Record<string, unknown> | undefined)?.[showHidden.envId];
  }

  const pageMode = splitEnvScopedKey('redeven:remote-file-browser:page-mode:', key);
  if (pageMode) {
    return (widgetStateStore.values[pageMode.scope]?.pageModeByEnv as Record<string, unknown> | undefined)?.[pageMode.envId];
  }

  const gitSubview = splitEnvScopedKey('redeven:remote-file-browser:git-subview:', key);
  if (gitSubview) {
    return (widgetStateStore.values[gitSubview.scope]?.gitSubviewByEnv as Record<string, unknown> | undefined)?.[gitSubview.envId];
  }

  return undefined;
}

function writeWidgetScopedPersistedValue(key: string, value: unknown): void {
  const sidebarPrefix = 'redeven:remote-file-browser:page-sidebar-width:';
  if (key.startsWith(sidebarPrefix)) {
    const widgetId = key.slice(sidebarPrefix.length);
    widgetStateStore.updateCalls.push({ widgetId, key: 'browserSidebarWidth', value });
    widgetStateStore.values[widgetId] = {
      ...(widgetStateStore.values[widgetId] ?? {}),
      browserSidebarWidth: value,
    };
    return;
  }

  const writeByEnv = (
    parsed: { scope: string; envId: string } | null,
    stateKey: 'lastPathByEnv' | 'showHiddenByEnv' | 'pageModeByEnv' | 'gitSubviewByEnv',
  ) => {
    if (!parsed) return false;
    const previous = widgetStateStore.values[parsed.scope]?.[stateKey];
    const next = {
      ...((previous && typeof previous === 'object' && !Array.isArray(previous)) ? previous as Record<string, unknown> : {}),
      [parsed.envId]: value,
    };
    widgetStateStore.updateCalls.push({ widgetId: parsed.scope, key: stateKey, value: next });
    widgetStateStore.values[parsed.scope] = {
      ...(widgetStateStore.values[parsed.scope] ?? {}),
      [stateKey]: next,
    };
    return true;
  };

  if (writeByEnv(splitScopedEnvKey('files:lastPath:', key), 'lastPathByEnv')) return;

  const showHidden = splitEnvScopedKey('redeven:remote-file-browser:show-hidden:', key);
  if (writeByEnv(showHidden ? { scope: showHidden.scope, envId: showHidden.envId } : null, 'showHiddenByEnv')) return;

  const pageMode = splitEnvScopedKey('redeven:remote-file-browser:page-mode:', key);
  if (writeByEnv(pageMode ? { scope: pageMode.scope, envId: pageMode.envId } : null, 'pageModeByEnv')) return;

  const gitSubview = splitEnvScopedKey('redeven:remote-file-browser:git-subview:', key);
  writeByEnv(gitSubview ? { scope: gitSubview.scope, envId: gitSubview.envId } : null, 'gitSubviewByEnv');
}

const notificationStore = vi.hoisted(() => ({
  success: [] as Array<{ title: string; message?: string }>,
  error: [] as Array<{ title: string; message?: string }>,
  warning: [] as Array<{ title: string; message?: string }>,
  info: [] as Array<{ title: string; message?: string }>,
}));

const clipboardStore = vi.hoisted(() => ({
  writeText: vi.fn(),
}));

const legacyClipboardStore = vi.hoisted(() => ({
  execCommand: vi.fn(),
}));

const localApiFetchStore = vi.hoisted(() => ({
  fetchLocalApiJSON: vi.fn(),
}));

const gitWorkspaceRenderStore = vi.hoisted(() => ({
  snapshots: [] as Array<{
    subview: string;
    onSubviewChange?: (view: 'changes' | 'branches' | 'history') => void;
    selectedBranchSubview?: string;
    selectedBranchName?: string;
    branchDetailKind?: string;
    selectedWorkspaceSection?: string;
    repoInfoLoading: boolean;
    repoSummaryLoading: boolean;
    workspaceLoading: boolean;
    workspacePaths?: string[];
    branchesLoading: boolean;
    listLoading: boolean;
    listRefreshing: boolean;
    shellLoadingMessage?: string;
    fetchBusy: boolean;
    pullBusy: boolean;
    pushBusy: boolean;
    checkoutBusy: boolean;
    switchDetachedBusy: boolean;
    mergeBusy: boolean;
    deleteBusy: boolean;
    mergePreviewError?: string;
    mergeActionError?: string;
    deletePreviewError?: string;
    deleteActionError?: string;
  }>,
}));

const gitStashWindowRenderStore = vi.hoisted(() => ({
  snapshots: [] as Array<{
    open: boolean;
    tab?: string;
    stashCount: number;
    selectedStashId?: string;
    stashDetailId?: string;
    stashDetailLoading: boolean;
    reviewKind?: string;
    reviewError?: string;
  }>,
  onRefreshStashes: undefined as (() => void) | undefined,
  onRequestDrop: undefined as ((stashId: string) => void) | undefined,
  onRequestApply: undefined as ((stashId: string, removeAfterApply: boolean) => void) | undefined,
  onAskFlower: undefined as ((request: GitAskFlowerRequest) => void) | undefined,
  onConfirmReview: undefined as (() => void) | undefined,
}));

const openFileDiff = vi.hoisted(() => vi.fn());

const workspaceLifecycleStore = vi.hoisted(() => ({
  filesMounts: 0,
  filesUnmounts: 0,
  gitMounts: 0,
  gitUnmounts: 0,
}));

const workspacePathSubmitStore = vi.hoisted(() => ({
  nextPath: '/workspace/repo/src',
}));

const inputDialogStore = vi.hoisted(() => ({
  pendingConfirmValue: null as string | null,
}));

const archiveExtractionRenderStore = vi.hoisted(() => ({
  snapshots: [] as Array<{
    open: boolean;
    sourcePath?: string;
    format?: string;
    kind?: string;
  }>,
}));

const filePreviewStore = vi.hoisted(() => ({
  openPreview: vi.fn(),
  closePreview: vi.fn(),
}));

const downloadManagerStore = vi.hoisted(() => ({
  enqueue: vi.fn(),
}));

const fileBrowserSurfaceStore = vi.hoisted(() => ({
  openBrowser: vi.fn(async () => undefined),
  closeBrowser: vi.fn(),
}));

const envActionSpies = vi.hoisted(() => ({
  openTerminalInDirectory: vi.fn(),
  openFileBrowserAtPath: vi.fn(async () => undefined),
  openFlowerTurnLauncher: vi.fn(),
}));

const protocolClientStore = vi.hoisted(() => {
  const store = {
    client: { connected: true } as object,
    read: undefined as unknown as () => object,
  };
  store.read = () => store.client;
  return store;
});

const mockRpc = vi.hoisted(() => ({
  fs: {
    list: vi.fn(),
    writeFile: vi.fn(),
    mkdir: vi.fn(),
    rename: vi.fn(),
    copy: vi.fn(),
    delete: vi.fn(),
    extract: vi.fn(),
    getPathContext: vi.fn(),
  },
  git: {
    getCapabilities: vi.fn(),
    resolveRepo: vi.fn(),
    getRepoSummary: vi.fn(),
    listWorkspacePage: vi.fn(),
    listWorkspacePathStatuses: vi.fn(),
    listWorkspaceChanges: vi.fn(),
    listBranches: vi.fn(),
    getBranchCompare: vi.fn(),
    listCommits: vi.fn(),
    getCommitDetail: vi.fn(),
    listStashes: vi.fn(),
    getStashDetail: vi.fn(),
    getDiffContent: vi.fn(),
    saveStash: vi.fn(),
    previewApplyStash: vi.fn(),
    applyStash: vi.fn(),
    previewDropStash: vi.fn(),
    dropStash: vi.fn(),
    stageWorkspace: vi.fn(),
    unstageWorkspace: vi.fn(),
    discardWorkspace: vi.fn(),
    fetchRepo: vi.fn(),
    pullRepo: vi.fn(),
    pushRepo: vi.fn(),
    checkoutBranch: vi.fn(),
    switchDetached: vi.fn(),
    previewMergeBranch: vi.fn(),
    mergeBranch: vi.fn(),
    previewDeleteBranch: vi.fn(),
    deleteBranch: vi.fn(),
  },
}));

vi.mock('@floegence/floe-webapp-core', async () => {
  const actual = await vi.importActual<typeof import('@floegence/floe-webapp-core')>('@floegence/floe-webapp-core');
  return {
    ...actual,
    createUIFirstSelection: (options: any) => actual.createUIFirstSelection({
      ...options,
      scheduleAfterPaint: (callback: () => void) => queueMicrotask(callback),
    }),
    useResolvedFloeConfig: () => ({
      persist: {
        load: (key: string, fallback: unknown) => {
          persistStore.loadCalls.push({ key, fallback });
          const widgetValue = readWidgetScopedPersistedValue(key);
          if (widgetValue !== undefined) return widgetValue;
          return key in persistStore.values ? persistStore.values[key] : fallback;
        },
        debouncedSave: (key: string, value: unknown) => {
          persistStore.saveCalls.push({ key, value });
          persistStore.values[key] = value;
          writeWidgetScopedPersistedValue(key, value);
        },
      },
    }),
    useLayout: () => ({
      isMobile: () => mobileLayout.value,
    }),
    useNotification: () => ({
      error: (title: string, message?: string) => {
        notificationStore.error.push({ title, message });
      },
      success: (title: string, message?: string) => {
        notificationStore.success.push({ title, message });
      },
      warning: (title: string, message?: string) => {
        notificationStore.warning.push({ title, message });
      },
      info: (title: string, message?: string) => {
        notificationStore.info.push({ title, message });
      },
    }),
  };
});

vi.mock('@floegence/floe-webapp-protocol', async () => {
  const actual = await vi.importActual<typeof import('@floegence/floe-webapp-protocol')>('@floegence/floe-webapp-protocol');
  return {
    ...actual,
    useProtocol: () => ({
      session: () => protocolClientStore.read(),
      status: () => 'connected',
    }),
  };
});

vi.mock('../protocol/redeven_v1', async () => {
  const actual = await vi.importActual<typeof import('../protocol/redeven_v1')>('../protocol/redeven_v1');
  return {
    ...actual,
    useRedevenRpc: () => mockRpc,
  };
});

vi.mock('./FilePreviewContext', () => ({
  useFilePreviewContext: () => ({
    openPreview: filePreviewStore.openPreview,
    closePreview: filePreviewStore.closePreview,
    controller: {},
  }),
}));

vi.mock('../downloads/DownloadContext', () => ({
  useDownloadManager: () => ({
    enqueue: downloadManagerStore.enqueue,
    tasks: () => [],
    activeCount: () => 0,
    latestTask: () => null,
    getTask: () => undefined,
    cancel: vi.fn(),
    retry: vi.fn(),
    reveal: vi.fn(async () => undefined),
    open: vi.fn(async () => undefined),
    clearFinished: vi.fn(),
  }),
}));

vi.mock('../services/localApi', () => ({
  fetchLocalApiJSON: localApiFetchStore.fetchLocalApiJSON,
}));

vi.mock('./FileBrowserSurfaceContext', () => ({
  useFileBrowserSurfaceContext: () => ({
    controller: {},
    openBrowser: fileBrowserSurfaceStore.openBrowser,
    closeBrowser: fileBrowserSurfaceStore.closeBrowser,
  }),
}));

vi.mock('./InputDialog', () => ({
  InputDialog: (props: {
    open: boolean;
    title: string;
    label: string;
    value: string;
    placeholder?: string;
    confirmText?: string;
    loading?: boolean;
    onConfirm: (value: string) => void;
    onCancel: () => void;
  }) => {
    const [draft, setDraft] = createSignal(props.value);

    createEffect(() => {
      if (props.open) {
        setDraft(props.value);
      }
    });

    createEffect(() => {
      if (!props.open || inputDialogStore.pendingConfirmValue == null) return;
      const nextValue = inputDialogStore.pendingConfirmValue;
      inputDialogStore.pendingConfirmValue = null;
      queueMicrotask(() => props.onConfirm(nextValue));
    });

    return props.open ? (
      <div data-testid="mock-input-dialog">
        <div>{props.title}</div>
        <label>
          {props.label}
          <input
            aria-label={props.label}
            value={draft()}
            placeholder={props.placeholder}
            onInput={(event) => setDraft(event.currentTarget.value)}
          />
        </label>
        <button type="button" onClick={() => props.onConfirm(draft())} disabled={props.loading}>
          {props.confirmText ?? 'Confirm'}
        </button>
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    ) : null;
  },
}));

vi.mock('./ArchiveExtractionDialog', () => ({
  ArchiveExtractionDialog: (props: any) => {
    createEffect(() => {
      archiveExtractionRenderStore.snapshots.push({
        open: Boolean(props.open),
        sourcePath: props.request?.item?.path,
        format: props.request?.classification?.format,
        kind: props.request?.classification?.kind,
      });
    });
    return (
      <Show when={props.open && props.request}>
        <div data-testid="mock-archive-extraction-dialog">
          <div>{props.request?.item?.name}:{props.request?.classification?.format}</div>
          <button
            type="button"
            onClick={async () => {
              const controller = new AbortController();
              const response = await props.onExtract({
                sourcePath: props.request.item.path,
                destinationParentPath: '/workspace/repo/src',
                destinationName: props.request.classification.defaultOutputName,
              }, { signal: controller.signal });
              await props.onComplete(response);
              props.onClose();
            }}
          >
            mock-submit-archive-extraction
          </button>
          <button type="button" onClick={props.onClose}>mock-close-archive-extraction</button>
        </div>
      </Show>
    );
  },
}));

vi.mock('../primitives/EnvAppModal', () => ({
  ConfirmDialog: (props: {
    open: boolean;
    title: string;
    confirmText: string;
    loading?: boolean;
    children?: JSX.Element;
    onConfirm: () => void | Promise<void>;
    onOpenChange: (open: boolean) => void;
  }) => (
    <Show when={props.open}>
      <div data-testid="mock-confirm-dialog">
        <div>{props.title}</div>
        <div>{props.children}</div>
        <button
          type="button"
          data-testid="mock-confirm-delete"
          disabled={props.loading}
          onClick={() => void props.onConfirm()}
        >
          {props.confirmText}
        </button>
        <button type="button" onClick={() => props.onOpenChange(false)}>Cancel</button>
      </div>
    </Show>
  ),
}));

vi.mock('./FileBrowserWorkspace', () => ({
  FileBrowserWorkspace: (props: {
    modeSwitcherMount?: (element: HTMLDivElement) => void;
    mode: string;
    files: FileItem[];
    currentPath: string;
    width?: number;
    resetKey?: number;
    captureTypingFromPage?: boolean;
    toolbarEndActions?: JSX.Element;
    contentNotice?: JSX.Element;
    contentUnavailable?: boolean;
    initializing?: boolean;
    onModeChange?: (mode: string) => void;
    onPreviewGitMode?: () => void;
    onResize?: (delta: number) => void;
    onNavigate?: (path: string) => void;
    onPathChange?: (path: string, source: 'user') => void;
    onOpen?: (item: FileItem) => void;
    onDragMove?: (items: FileItem[], targetPath: string) => void;
    onPathSubmit?: (path: string) => Promise<{ status: string; committedPath?: string; message?: string }>;
    pathEditRequestKey?: number;
    contextMenuCallbacks?: ContextMenuCallbacks;
    overrideContextMenuItems?: ContextMenuItem[];
    resolveOverrideContextMenuItems?: (event: ContextMenuEvent | null) => ContextMenuItem[] | undefined;
    revealRequest?: FileBrowserRevealRequest | null;
    onRevealRequestConsumed?: (requestId: string) => void;
  }) => {
    const [localCount, setLocalCount] = createSignal(0);
    const copyNameTarget: FileItem = {
      id: '/workspace/repo/src/.env',
      name: '.env',
      type: 'file',
      path: '/workspace/repo/src/.env',
    };
    const folderTarget: FileItem = {
      id: '/workspace/repo/src',
      name: 'src',
      type: 'folder',
      path: '/workspace/repo/src',
    };
    const secondFileTarget: FileItem = {
      id: '/workspace/repo/src/app.log',
      name: 'app.log',
      type: 'file',
      path: '/workspace/repo/src/app.log',
      size: 512,
    };
    const deleteTarget: FileItem = {
      id: '/workspace/repo/src/x64?format=deb',
      name: 'x64?format=deb',
      type: 'file',
      path: '/workspace/repo/src/x64?format=deb',
      size: 4_424_448,
    };
    const archiveTarget: FileItem = {
      id: '/workspace/repo/src/bundle.zip',
      name: 'bundle.zip',
      type: 'file',
      path: '/workspace/repo/src/bundle.zip',
      size: 1024,
    };
    const fileEvent: ContextMenuEvent = {
      x: 40,
      y: 44,
      items: [copyNameTarget],
      targetKind: 'item',
      source: 'list',
      directory: null,
    };
    const folderEvent: ContextMenuEvent = {
      x: 24,
      y: 32,
      items: [folderTarget],
      targetKind: 'item',
      source: 'list',
      directory: {
        path: folderTarget.path,
        item: folderTarget,
      },
    };
    const archiveEvent: ContextMenuEvent = {
      ...fileEvent,
      items: [archiveTarget],
    };
    const multiSelectEvent: ContextMenuEvent = {
      x: 48,
      y: 56,
      items: [folderTarget, copyNameTarget],
      targetKind: 'item',
      source: 'list',
      directory: null,
    };
    const multiFileSelectEvent: ContextMenuEvent = {
      x: 52,
      y: 60,
      items: [copyNameTarget, secondFileTarget],
      targetKind: 'item',
      source: 'list',
      directory: null,
    };
    const backgroundEvent: ContextMenuEvent = {
      x: 16,
      y: 24,
      items: [],
      targetKind: 'directory-background',
      source: 'background',
      directory: {
        path: props.currentPath,
      },
    };
    const resolver = props.resolveOverrideContextMenuItems;
    const resolveItems = (event: ContextMenuEvent) => resolver?.(event) ?? props.overrideContextMenuItems ?? [];
    const copyNameItems = () => resolveItems(fileEvent);
    const folderItems = () => resolveItems(folderEvent);
    const fileItems = () => resolveItems(fileEvent);
    const archiveItems = () => resolveItems(archiveEvent);
    const multiSelectItems = () => resolveItems(multiSelectEvent);
    const multiFileSelectItems = () => resolveItems(multiFileSelectEvent);
    const backgroundItems = () => resolveItems({
      ...backgroundEvent,
      directory: {
        path: props.currentPath,
      },
    });
    const describeMenuItems = (items: ContextMenuItem[]) => items.flatMap((item) => {
      const label = item.children?.length
        ? `${item.id}[${item.children.map((child) => child.id).join('|')}]`
        : item.id;
      return item.separator ? [label, `separator:${item.id}`] : [label];
    }).join(',');
    const describeRevealRequest = (request: FileBrowserRevealRequest | null | undefined) => (
      request ? `${request.requestId}|${request.parentPath}|${request.targetPath}` : ''
    );
    const flattenTreePaths = (items: FileItem[]): string[] => items.flatMap((item) => [
      item.path,
      ...(item.children ? flattenTreePaths(item.children) : []),
    ]);
    const flattenTreeDecorations = (items: FileItem[]): string[] => items.flatMap((item) => {
      const badge = item.decoration?.badge;
      const current = badge?.label
        ? [`${item.path}:${badge.label}:${badge.tone ?? ''}:${item.decoration?.nameTone ?? ''}`]
        : [];
      return [
        ...current,
        ...(item.children ? flattenTreeDecorations(item.children) : []),
      ];
    });
    const findMenuItem = (items: ContextMenuItem[], id: string): ContextMenuItem | undefined => {
      for (const item of items) {
        if (item.id === id) return item;
        const child = item.children ? findMenuItem(item.children, id) : undefined;
        if (child) return child;
      }
      return undefined;
    };

    onMount(() => {
      workspaceLifecycleStore.filesMounts += 1;
    });

    onCleanup(() => {
      workspaceLifecycleStore.filesUnmounts += 1;
    });

    return (
      <div data-testid="files-workspace" data-initializing={String(props.initializing)}>
        <div ref={props.modeSwitcherMount} />
        <div>files:{props.mode}:{props.currentPath}:{props.width ?? 0}:{localCount()}:{props.captureTypingFromPage ? 'page' : 'scoped'}</div>
        <div data-testid="mock-path-edit-request-key">{props.pathEditRequestKey ?? 0}</div>
        <div>{props.toolbarEndActions}</div>
        {props.contentNotice}
        <div data-testid="mock-content-unavailable">{String(props.contentUnavailable)}</div>
        <div data-testid="mock-folder-menu-order">{describeMenuItems(folderItems())}</div>
        <div data-testid="mock-background-menu-order">{describeMenuItems(backgroundItems())}</div>
        <div data-testid="mock-file-menu-order">{describeMenuItems(fileItems())}</div>
        <div data-testid="mock-archive-menu-order">{describeMenuItems(archiveItems())}</div>
        <div data-testid="mock-multi-menu-order">{describeMenuItems(multiSelectItems())}</div>
        <div data-testid="mock-multi-file-menu-order">{describeMenuItems(multiFileSelectItems())}</div>
        <div data-testid="mock-folder-new-has-icon">{findMenuItem(folderItems(), 'new')?.icon ? 'yes' : 'no'}</div>
        <div data-testid="mock-background-new-has-icon">{findMenuItem(backgroundItems(), 'new')?.icon ? 'yes' : 'no'}</div>
        <div data-testid="mock-files-tree">{flattenTreePaths(props.files).join(',')}</div>
        <div data-testid="mock-files-decorations">{flattenTreeDecorations(props.files).join(',')}</div>
        <div data-testid="mock-current-path">{props.currentPath}</div>
        <div data-testid="mock-reveal-request">{describeRevealRequest(props.revealRequest)}</div>
        <div data-testid="mock-reveal-request-id">{props.revealRequest?.requestId ?? ''}</div>
        <div data-testid="mock-reveal-parent-path">{props.revealRequest?.parentPath ?? ''}</div>
        <div data-testid="mock-reveal-target-path">{props.revealRequest?.targetPath ?? ''}</div>
        <button type="button" onClick={() => setLocalCount((count) => count + 1)}>mock-files-bump</button>
        <button type="button" onFocus={() => props.onPreviewGitMode?.()}>mock-preview-git</button>
        <button
          type="button"
          data-testid="mock-stash-ask-flower"
          onClick={() => props.onDragMove?.([copyNameTarget], props.currentPath)}
        >
          mock-drag-move-file
        </button>
        <button type="button" onClick={() => props.onModeChange?.('git')}>mock-to-git</button>
        <button type="button" onClick={() => props.onResize?.(24)}>mock-resize-sidebar</button>
        <button type="button" onClick={() => props.onNavigate?.('/workspace/repo')}>mock-nav-repo</button>
        <button type="button" onClick={() => { props.onNavigate?.('/workspace/repo/src'); props.onPathChange?.('/workspace/repo/src', 'user'); }}>mock-nav-src</button>
        <button type="button" onClick={() => { props.onNavigate?.('/workspace/repo/src/components'); props.onPathChange?.('/workspace/repo/src/components', 'user'); }}>mock-nav-components</button>
        <button type="button" onClick={() => props.onNavigate?.('/workspace/repo/first')}>mock-nav-first</button>
        <button type="button" onClick={() => props.onNavigate?.('/workspace/repo/second')}>mock-nav-second</button>
        <button type="button" onClick={() => props.onNavigate?.('/workspace/repo/missing')}>mock-nav-missing</button>
        <button type="button" onClick={() => props.onOpen?.(copyNameTarget)}>mock-open-regular-file</button>
        <button type="button" onClick={() => props.onOpen?.(archiveTarget)}>mock-open-archive-file</button>
        <button
          type="button"
          onClick={async () => {
            const result = await props.onPathSubmit?.(workspacePathSubmitStore.nextPath);
            if (result) {
              notificationStore.info.push({
                title: 'mock-path-submit',
                message: `${result.status}:${result.committedPath ?? result.message ?? ''}`,
              });
            }
          }}
        >
          mock-submit-path
        </button>
        {props.revealRequest ? (
          <button
            type="button"
            onClick={() => props.onRevealRequestConsumed?.(props.revealRequest!.requestId)}
          >
            mock-consume-reveal
          </button>
        ) : null}
        {copyNameItems().some((item) => item.type === 'copy-name') ? (
          <button
            type="button"
            onClick={() => props.contextMenuCallbacks?.onCopyName?.([copyNameTarget])}
          >
            mock-copy-name
          </button>
        ) : null}
        {fileItems().some((item) => item.id === 'delete') ? (
          <button
            type="button"
            onClick={() => props.contextMenuCallbacks?.onDelete?.([deleteTarget])}
          >
            mock-delete-file
          </button>
        ) : null}
        {fileItems().some((item) => item.id === 'copy-path') ? (
          <button
            type="button"
            onClick={() => fileItems().find((item) => item.id === 'copy-path')?.onAction?.(fileEvent.items, fileEvent)}
          >
            mock-copy-path
          </button>
        ) : null}
        {multiSelectItems().some((item) => item.id === 'copy-path') ? (
          <button
            type="button"
            onClick={() => multiSelectItems().find((item) => item.id === 'copy-path')?.onAction?.(multiSelectEvent.items, multiSelectEvent)}
          >
            mock-copy-path-multi
          </button>
        ) : null}
        {multiSelectItems().some((item) => item.id === 'ask-flower') ? (
          <button
            type="button"
            onClick={() => multiSelectItems().find((item) => item.id === 'ask-flower')?.onAction?.(multiSelectEvent.items, multiSelectEvent)}
          >
            mock-ask-flower-multi
          </button>
        ) : null}
        {fileItems().some((item) => item.id === 'download') ? (
          <button
            type="button"
            onClick={() => fileItems().find((item) => item.id === 'download')?.onAction?.(fileEvent.items, fileEvent)}
          >
            mock-download-file
          </button>
        ) : null}
        {archiveItems().some((item) => item.id === 'extract-archive') ? (
          <button
            type="button"
            onClick={() => archiveItems().find((item) => item.id === 'extract-archive')?.onAction?.(archiveEvent.items, archiveEvent)}
          >
            mock-extract-archive-menu
          </button>
        ) : null}
        {multiFileSelectItems().some((item) => item.id === 'download') ? (
          <button
            type="button"
            onClick={() => multiFileSelectItems().find((item) => item.id === 'download')?.onAction?.(multiFileSelectEvent.items, multiFileSelectEvent)}
          >
            mock-download-multi-file
          </button>
        ) : null}
        {findMenuItem(fileItems(), 'view-diff') && !findMenuItem(fileItems(), 'view-diff')?.children?.length ? (
          <button
            type="button"
            onClick={() => findMenuItem(fileItems(), 'view-diff')?.onAction?.(fileEvent.items, fileEvent)}
          >
            mock-view-diff-file
          </button>
        ) : null}
        {findMenuItem(fileItems(), 'view-diff-staged-1') ? (
          <button
            type="button"
            onClick={() => findMenuItem(fileItems(), 'view-diff-staged-1')?.onAction?.(fileEvent.items, fileEvent)}
          >
            mock-view-staged-diff-file
          </button>
        ) : null}
        {findMenuItem(fileItems(), 'view-diff-unstaged-0') ? (
          <button
            type="button"
            onClick={() => findMenuItem(fileItems(), 'view-diff-unstaged-0')?.onAction?.(fileEvent.items, fileEvent)}
          >
            mock-view-unstaged-diff-file
          </button>
        ) : null}
        {findMenuItem(folderItems(), 'view-folder-changes') ? (
          <button
            type="button"
            onClick={() => findMenuItem(folderItems(), 'view-folder-changes')?.onAction?.(folderEvent.items, folderEvent)}
          >
            mock-view-folder-changes
          </button>
        ) : null}
        {folderItems().some((item) => item.id === 'open-in-terminal') ? (
          <button
            type="button"
            onClick={() => folderItems().find((item) => item.id === 'open-in-terminal')?.onAction?.(folderEvent.items, folderEvent)}
          >
            mock-open-terminal-folder
          </button>
        ) : null}
        {backgroundItems().some((item) => item.id === 'open-in-terminal') ? (
          <button
            type="button"
            onClick={() => backgroundItems().find((item) => item.id === 'open-in-terminal')?.onAction?.([], {
              ...backgroundEvent,
              directory: {
                path: props.currentPath,
              },
            })}
          >
            mock-open-terminal-background
          </button>
        ) : null}
        {backgroundItems().some((item) => item.id === 'ask-flower') ? (
          <button
            type="button"
            onClick={() => backgroundItems().find((item) => item.id === 'ask-flower')?.onAction?.([], {
              ...backgroundEvent,
              directory: {
                path: props.currentPath,
              },
            })}
          >
            mock-ask-flower-background
          </button>
        ) : null}
        {findMenuItem(folderItems(), 'new-file') ? (
          <button
            type="button"
            onClick={() => findMenuItem(folderItems(), 'new-file')?.onAction?.(folderEvent.items, folderEvent)}
          >
            mock-create-file-from-folder
          </button>
        ) : null}
        {findMenuItem(folderItems(), 'new-folder') ? (
          <button
            type="button"
            onClick={() => findMenuItem(folderItems(), 'new-folder')?.onAction?.(folderEvent.items, folderEvent)}
          >
            mock-create-folder-from-folder
          </button>
        ) : null}
        {findMenuItem(backgroundItems(), 'new-file') ? (
          <button
            type="button"
            onClick={() => findMenuItem(backgroundItems(), 'new-file')?.onAction?.([], {
              ...backgroundEvent,
              directory: {
                path: props.currentPath,
              },
            })}
          >
            mock-create-file-from-background
          </button>
        ) : null}
        {findMenuItem(backgroundItems(), 'new-folder') ? (
          <button
            type="button"
            onClick={() => findMenuItem(backgroundItems(), 'new-folder')?.onAction?.([], {
              ...backgroundEvent,
              directory: {
                path: props.currentPath,
              },
            })}
          >
            mock-create-folder-from-background
          </button>
        ) : null}
        {fileItems().some((item) => item.id === 'open-in-terminal') ? (
          <button type="button">mock-open-terminal-file</button>
        ) : null}
        {multiSelectItems().some((item) => item.id === 'open-in-terminal') ? (
          <button type="button">mock-open-terminal-multi</button>
        ) : null}
      </div>
    );
  },
}));

vi.mock('./GitWorkspace', () => ({
  GitWorkspace: (props: {
    stashContent?: JSX.Element;
    stashActive?: boolean;
    onShowStashes?: () => void;
    modeSwitcherMount?: (element: HTMLDivElement) => void;
    mode: string;
    currentPath: string;
    subview: string;
    selectedBranchSubview?: string;
    selectedBranch?: { name?: string; fullName?: string; kind?: string } | null;
    branchDetailState?: { kind?: string; branch?: { name?: string; fullName?: string } | null } | null;
    width?: number;
    selectedWorkspaceSection?: string;
    listRefreshing?: boolean;
    shellLoadingMessage?: string;
    onModeChange?: (mode: string) => void;
    onSubviewChange?: (view: 'changes' | 'branches' | 'history' | 'overview') => void;
    onShowAllWorkspaceSections?: () => void;
    onRetryWorkspaceSection?: (section: 'changes' | 'staged' | 'conflicted') => void;
    onSelectWorkspaceSection?: (section: 'changes' | 'staged' | 'conflicted') => void;
    onResize?: (delta: number) => void;
    repoInfoLoading?: boolean;
    repoSummaryLoading?: boolean;
    workspaceLoading?: boolean;
    workspacePages?: Record<string, { items: Array<{ path?: string }> }>;
    branchesLoading?: boolean;
    listLoading?: boolean;
    fetchBusy?: boolean;
    pullBusy?: boolean;
    pushBusy?: boolean;
    checkoutBusy?: boolean;
    switchDetachedBusy?: boolean;
    mergeBusy?: boolean;
    deleteBusy?: boolean;
    mergeReviewOpen?: boolean;
    mergePreview?: { planFingerprint?: string } | null;
    mergePreviewError?: string;
    mergeActionError?: string;
    mergeDialogState?: string;
    deleteReviewOpen?: boolean;
    deletePreview?: { planFingerprint?: string } | null;
    deletePreviewError?: string;
    deleteActionError?: string;
    deleteDialogState?: string;
    onSelectBranchSubview?: (view: 'status' | 'history') => void;
    onFetch?: () => void;
    onPull?: () => void;
    onPush?: () => void;
    onSelectBranch?: (branch: { name?: string; fullName?: string; kind?: string }) => void;
    onCheckoutBranch?: (branch: { name?: string; fullName?: string; kind?: string }) => void;
    onSwitchDetached?: (target: { commitHash: string; shortHash?: string; source: 'graph' | 'branch_history'; branchName?: string }) => void;
    onMergeBranch?: (branch: { name?: string; fullName?: string; kind?: string }) => void;
    onDeleteBranch?: (branch: { name?: string; fullName?: string; kind?: string }) => void;
    onRefresh?: () => void;
    onRefreshSelectedBranch?: () => void;
    onSelectCurrentBranch?: () => void;
    onAskFlower?: (request: GitAskFlowerRequest, anchor?: { x: number; y: number }) => void;
    onOpenStash?: (request?: { tab?: 'save' | 'stashes'; repoRootPath?: string; source?: 'header' | 'changes' | 'branch_status' | 'merge_blocker' }) => void;
    onStageWorkspaceItem?: (item: any) => void;
    onUnstageWorkspaceItem?: (item: any) => void;
    onLoadWorkspaceDirectory?: (section: string, path: string, offset?: number) => Promise<any>;
    onNavigateWorkspaceDirectory?: (path: string) => void;
    onDiscardWorkspaceSection?: (section: 'changes' | 'staged' | 'conflicted') => void;
    onOpenInTerminal?: (request: { path: string; preferredName?: string }) => void;
    onBrowseFiles?: (request: { path: string; preferredName?: string; title?: string }) => void | Promise<void>;
    onPreviewCurrentFile?: (target: { absolutePath: string; parentDirectoryPath: string; relativePath: string; canPreviewCurrentFile: boolean }) => void;
    onCopyText?: (value: string) => void | Promise<void>;
    onConfirmMergeBranch?: (
      branch: { name?: string; fullName?: string; kind?: string },
      options: { planFingerprint?: string },
    ) => void;
    onConfirmDeleteBranch?: (
      branch: { name?: string; fullName?: string; kind?: string },
      options: { deleteMode: 'safe' | 'force'; confirmBranchName?: string; removeLinkedWorktree: boolean; discardLinkedWorktreeChanges: boolean; planFingerprint?: string },
    ) => void;
  }) => {
    onMount(() => {
      workspaceLifecycleStore.gitMounts += 1;
    });

    onCleanup(() => {
      workspaceLifecycleStore.gitUnmounts += 1;
    });

    createEffect(() => {
      treeLoaderStore.current = props.onLoadWorkspaceDirectory;
      gitWorkspaceRenderStore.snapshots.push({
        subview: props.subview,
        selectedBranchSubview: props.selectedBranchSubview,
        selectedBranchName: props.selectedBranch?.fullName ?? props.selectedBranch?.name,
        branchDetailKind: props.branchDetailState?.kind,
        selectedWorkspaceSection: props.selectedWorkspaceSection,
        repoInfoLoading: Boolean(props.repoInfoLoading),
        repoSummaryLoading: Boolean(props.repoSummaryLoading),
        workspaceLoading: Boolean(props.workspaceLoading),
        workspacePaths: props.workspacePages?.changes.items.map(item => item.path ?? ''),
        branchesLoading: Boolean(props.branchesLoading),
        listLoading: Boolean(props.listLoading),
        listRefreshing: Boolean(props.listRefreshing),
        shellLoadingMessage: props.shellLoadingMessage ?? '',
        fetchBusy: Boolean(props.fetchBusy),
        pullBusy: Boolean(props.pullBusy),
        pushBusy: Boolean(props.pushBusy),
        checkoutBusy: Boolean(props.checkoutBusy),
        switchDetachedBusy: Boolean(props.switchDetachedBusy),
        mergeBusy: Boolean(props.mergeBusy),
        deleteBusy: Boolean(props.deleteBusy),
        mergePreviewError: props.mergePreviewError,
        mergeActionError: props.mergeActionError,
        deletePreviewError: props.deletePreviewError,
        deleteActionError: props.deleteActionError,
      });
    });

    return (
      <div data-testid="git-workspace">
        <div data-testid="embedded-stash-host" hidden={!props.stashActive}>{props.stashContent}</div>
        <button type="button" onClick={props.onShowStashes}>mock-show-stashes</button>
        <div ref={props.modeSwitcherMount} />
        <div>git:{props.mode}:{props.subview}:{props.currentPath}:{props.width ?? 0}</div>
        <div>branch-subview:{props.selectedBranchSubview ?? 'status'}</div>
        <div>selected-branch:{props.selectedBranch?.fullName ?? props.selectedBranch?.name ?? ''}</div>
        <div>branch-detail:{props.branchDetailState?.kind ?? ''}</div>
        <div>shell-loading:{props.shellLoadingMessage ?? ''}</div>
        <button type="button" onClick={() => props.onModeChange?.('files')}>mock-to-files</button>
        <button type="button" onClick={() => props.onSubviewChange?.('changes')}>mock-to-changes</button>
        <button type="button" onClick={() => props.onSubviewChange?.('branches')}>mock-to-branches</button>
        <button type="button" onClick={() => props.onSubviewChange?.('history')}>mock-to-history</button>
        <button type="button" onClick={props.onShowAllWorkspaceSections}>mock-show-all</button>
        <button type="button" onClick={() => props.onRetryWorkspaceSection?.('changes')}>mock-retry-changes</button>
        <button type="button" onClick={() => props.onSelectWorkspaceSection?.('staged')}>mock-select-staged</button>
        <button type="button" onClick={() => props.onSelectWorkspaceSection?.('conflicted')}>mock-select-conflicted</button>
        <button type="button" onClick={() => props.onNavigateWorkspaceDirectory?.('src')}>mock-open-git-directory</button>
        <button type="button" onClick={() => props.onUnstageWorkspaceItem?.({ section: 'staged', entryKind: 'directory', directoryPath: 'src', path: 'src', descendantFileCount: 2 })}>mock-unstage-directory</button>
        <button type="button" onClick={() => props.onStageWorkspaceItem?.({ section: 'conflicted', entryKind: 'directory', directoryPath: 'src', path: 'src', descendantFileCount: 2 })}>mock-stage-conflicted-directory</button>
        <button type="button" onClick={() => props.onStageWorkspaceItem?.({ section: 'conflicted', path: 'src/conflict.txt' })}>mock-stage-conflicted-file</button>
        <button type="button" onClick={() => props.onResize?.(24)}>mock-resize-sidebar</button>
        <button type="button" onClick={() => props.onRefresh?.()}>mock-refresh</button>
        <button type="button" onClick={() => props.onDiscardWorkspaceSection?.('changes')}>mock-discard-changes</button>
        <button type="button" onClick={() => props.onSelectBranchSubview?.('status')}>mock-branch-status</button>
        <button type="button" onClick={() => props.onSelectBranchSubview?.('history')}>mock-branch-history</button>
        <button type="button" onClick={() => props.onSelectBranch?.({ name: 'feature/demo', fullName: 'refs/heads/feature/demo', kind: 'local' })}>mock-select-feature-branch</button>
        <button type="button" onClick={() => props.onRefreshSelectedBranch?.()}>mock-refresh-selected-branch</button>
        <button type="button" onClick={() => props.onSelectCurrentBranch?.()}>mock-select-current-branch</button>
        <button type="button" onClick={() => props.onFetch?.()}>mock-fetch</button>
        <button type="button" onClick={() => props.onPull?.()}>mock-pull</button>
        <button type="button" onClick={() => props.onPush?.()}>mock-push</button>
        {props.onOpenStash ? (
          <button
            type="button"
            onClick={() => props.onOpenStash?.({
              repoRootPath: '/workspace/repo',
              tab: 'stashes',
              source: 'changes',
            })}
          >
            mock-open-stash
          </button>
        ) : null}
        {props.onAskFlower ? (
          <>
            <button
              type="button"
              onClick={() => props.onAskFlower?.({
                kind: 'workspace_section',
                repoRootPath: '/workspace/repo',
                headRef: 'main',
                section: 'changes',
                items: [
                  {
                    section: 'unstaged',
                    changeType: 'modified',
                    path: 'src/app.ts',
                    displayPath: 'src/app.ts',
                  },
                ],
              })}
            >
              mock-git-ask-flower
            </button>
            <button
              type="button"
              onClick={() => props.onAskFlower?.({
                kind: 'commit',
                repoRootPath: '/workspace/repo',
                location: 'graph',
                commit: {
                  hash: 'abc1234',
                  shortHash: 'abc1234',
                  parents: [],
                  subject: 'Initial commit',
                },
                files: [],
              }, { x: 910, y: 670 })}
            >
              mock-git-ask-commit
            </button>
          </>
        ) : null}
        {props.onOpenInTerminal ? (
          <button
            type="button"
            onClick={() => props.onOpenInTerminal?.({
              path: '/workspace/repo',
              preferredName: 'repo',
            })}
          >
            mock-git-open-terminal
          </button>
        ) : null}
        {props.onBrowseFiles ? (
          <button
            type="button"
            onClick={() => props.onBrowseFiles?.({
              path: '/workspace/repo',
              preferredName: 'repo',
              title: 'Repo',
            })}
          >
            mock-git-browse-files
          </button>
        ) : null}
        {props.onPreviewCurrentFile ? (
          <button
            type="button"
            onClick={() => props.onPreviewCurrentFile?.({
              absolutePath: '/workspace/repo/src/app.ts',
              parentDirectoryPath: '/workspace/repo/src',
              relativePath: 'src/app.ts',
              canPreviewCurrentFile: true,
            })}
          >mock-git-preview-current-file</button>
        ) : null}
        {props.onCopyText ? (
          <button type="button" onClick={() => props.onCopyText?.('/workspace/repo/src/app.ts')}>mock-git-copy-path</button>
        ) : null}
        <button
          type="button"
          onClick={() => props.onCheckoutBranch?.({
            name: 'feature/demo',
            fullName: 'refs/heads/feature/demo',
            kind: 'local',
          })}
        >
          mock-checkout
        </button>
        <button
          type="button"
          onClick={() => props.onSwitchDetached?.({
            commitHash: 'fedcba9876543210',
            shortHash: 'fedcba98',
            source: 'branch_history',
            branchName: 'feature/demo',
          })}
        >
          mock-switch-detached
        </button>
        <button
          type="button"
          onClick={() => props.onMergeBranch?.({
            name: 'feature/demo',
            fullName: 'refs/heads/feature/demo',
            kind: 'local',
          })}
        >
          mock-merge-branch
        </button>
        <button
          type="button"
          onClick={() => props.onDeleteBranch?.({
            name: 'feature/demo',
            fullName: 'refs/heads/feature/demo',
            kind: 'local',
          })}
        >
          mock-delete-branch
        </button>
        {props.mergeReviewOpen && props.mergePreview ? (
          <button
            type="button"
            onClick={() => props.onConfirmMergeBranch?.({
              name: 'feature/demo',
              fullName: 'refs/heads/feature/demo',
              kind: 'local',
            }, {
              planFingerprint: props.mergePreview?.planFingerprint,
            })}
          >
            mock-confirm-merge-branch
          </button>
        ) : null}
        {props.deleteReviewOpen && props.deletePreview ? (
          <button
            type="button"
            onClick={() => props.onConfirmDeleteBranch?.({
              name: 'feature/demo',
              fullName: 'refs/heads/feature/demo',
              kind: 'local',
            }, {
              deleteMode: 'safe',
              removeLinkedWorktree: false,
              discardLinkedWorktreeChanges: false,
              planFingerprint: props.deletePreview?.planFingerprint,
            })}
          >
            mock-confirm-delete-branch
          </button>
        ) : null}
      </div>
    );
  },
}));


vi.mock('./GitStashWindow', () => ({
  GitStashWindow: (props: {
    open?: boolean;
    tab?: 'save' | 'stashes';
    stashes: Array<{ id: string }>;
    selectedStashId?: string;
    stashDetail?: { id?: string } | null;
    stashDetailLoading?: boolean;
    review?: { kind?: 'apply' | 'drop'; preview?: { stash?: { id?: string } | null } | null } | null;
    reviewError?: string;
    reviewLoading?: boolean;
    onRefreshStashes?: () => void;
    onAskFlower?: (request: GitAskFlowerRequest, anchor?: { x: number; y: number }) => void;
    onSelectStash?: (id: string) => void;
    onOpenChange?: (open: boolean) => void;
    onRequestDrop?: (stashId: string) => void;
    onRequestApply?: (stashId: string, removeAfterApply: boolean) => void;
    onConfirmReview?: () => void;
  }) => {
    createEffect(() => {
      gitStashWindowRenderStore.snapshots.push({
        open: Boolean(props.open),
        tab: props.tab,
        stashCount: props.stashes.length,
        selectedStashId: props.selectedStashId,
        stashDetailId: props.stashDetail?.id,
        stashDetailLoading: Boolean(props.stashDetailLoading),
        reviewKind: props.review?.kind,
        reviewError: props.reviewError,
      });
      gitStashWindowRenderStore.onRefreshStashes = props.onRefreshStashes;
      gitStashWindowRenderStore.onRequestDrop = props.onRequestDrop;
      gitStashWindowRenderStore.onRequestApply = props.onRequestApply;
      gitStashWindowRenderStore.onAskFlower = props.onAskFlower;
      gitStashWindowRenderStore.onConfirmReview = props.onConfirmReview;
    });

    return (
      <Show when={props.open}>
      <div data-testid="git-stash-window">
        <div>stash-tab:{props.tab ?? 'save'}</div>
        <div>stash-count:{props.stashes.length}</div>
        <div>stash-selected:{props.selectedStashId ?? ''}</div>
        <div>stash-detail:{props.stashDetail?.id ?? ''}</div>
        <div>stash-detail-loading:{props.stashDetailLoading ? 'yes' : 'no'}</div>
        <div>stash-review-kind:{props.review?.kind ?? ''}</div>
        <div>stash-review-stash:{props.review?.preview?.stash?.id ?? ''}</div>
        <div>stash-review-loading:{props.reviewLoading ? 'yes' : 'no'}</div>
        <div>stash-review-error:{props.reviewError ?? ''}</div>
        <button type="button" onClick={() => props.onRefreshStashes?.()}>mock-stash-refresh</button>
        <button
          type="button"
          onClick={() => {
            const stash = props.stashes[0];
            if (!stash) return;
            props.onAskFlower?.({ kind: 'stash', repoRootPath: '/workspace/repo', stash });
          }}
        >mock-stash-ask-flower</button>
        <button type="button" onClick={() => props.onSelectStash?.(props.stashes[0]?.id ?? '')}>mock-stash-select-first</button>
        <button type="button" onClick={() => props.onRequestApply?.(props.stashes[0]?.id ?? '', false)}>mock-stash-apply</button>
        <button type="button" onClick={() => props.onRequestApply?.(props.stashes[0]?.id ?? '', true)}>mock-stash-apply-remove</button>
        <button type="button" onClick={() => props.onRequestDrop?.(props.stashes[0]?.id ?? '')}>mock-stash-delete</button>
        <button type="button" onClick={() => props.onConfirmReview?.()}>mock-stash-confirm-review</button>
        <button type="button" data-testid="mock-stash-close" onClick={() => props.onOpenChange?.(false)}>mock-stash-close</button>
      </div>
      </Show>
    );
  },
}));

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createEnvContext(options?: { canWrite?: boolean; canExecute?: boolean; viewMode?: EnvViewMode; settingsSeq?: () => number; bumpSettingsSeq?: () => void }): EnvContextValue {
  return createEnvContextWithIdAccessor(() => 'env-1', options);
}

function createEnvContextWithIdAccessor(envId: () => string, options?: { canWrite?: boolean; canExecute?: boolean; viewMode?: EnvViewMode; settingsSeq?: () => number; bumpSettingsSeq?: () => void }): EnvContextValue {
  const canWrite = options?.canWrite ?? true;
  const canExecute = options?.canExecute ?? true;
  const viewMode = options?.viewMode ?? 'activity';
  const envResource = Object.assign(
    () => ({ permissions: { can_write: canWrite, can_execute: canExecute } } as any),
    { state: 'ready' as const },
  ) as unknown as EnvContextValue['env'];
  return {
    env_id: envId,
    env: envResource,
    localRuntime: () => null,
    connect: async () => {},
    connecting: () => false,
    viewMode: () => viewMode,
    setViewMode: () => {},
    activeSurface: () => 'files',
    lastActivitySurface: () => 'files',
    openSurface: () => {},
    goActivity: () => {},
    workbenchOverviewEntrySeq: () => 0,
    workbenchOverviewEntry: () => null,
    workbenchSurfaceActivationSeq: () => 0,
    workbenchSurfaceActivation: () => null,
    consumeWorkbenchOverviewEntry: () => {},
    consumeWorkbenchSurfaceActivation: () => {},
    openFileDiff,
    workbenchGitDiffActivation: () => null,
    consumeWorkbenchGitDiffActivation: () => {},
    workbenchFilePreviewActivationSeq: () => 0,
    workbenchFilePreviewActivation: () => null,
    consumeWorkbenchFilePreviewActivation: () => {},
    filesSidebarOpen: () => false,
    setFilesSidebarOpen: () => {},
    toggleFilesSidebar: () => {},
    settingsSeq: options?.settingsSeq ?? (() => 0),
    bumpSettingsSeq: options?.bumpSettingsSeq ?? (() => {}),
    openSettings: () => {},
    settingsOrigin: () => null,
    returnFromSettingsOrigin: () => {},
    debugConsoleEnabled: () => false,
    setDebugConsoleEnabled: () => {},
    openDebugConsole: () => {},
    settingsFocusSeq: () => 0,
    settingsFocusSection: () => null,
    sendFlowerTurn: async () => 'fixture-thread',
    openFlowerConversation: () => {},
    openFlowerTurnLauncher: envActionSpies.openFlowerTurnLauncher,
    openTerminalInDirectoryRequestSeq: () => 0,
    openTerminalInDirectoryRequest: () => null,
    openTerminalInDirectory: envActionSpies.openTerminalInDirectory,
    openFileBrowserAtPath: envActionSpies.openFileBrowserAtPath,
    openFilePreview: async () => {},
    openFlowerLinkedFilePreview: async () => {},
    openFlowerLinkedDirectoryBrowser: async () => {},
    consumeOpenTerminalInDirectoryRequest: () => {},
    aiThreadFocusRequest: () => null,
    consumeAIThreadFocusRequest: () => undefined,
    focusAIThread: () => {},
  };
}

beforeEach(() => {
  mobileLayout.value = false;
  protocolClientStore.client = { connected: true };
  protocolClientStore.read = () => protocolClientStore.client;
  delete window.redevenDesktopSessionContext;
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

  widgetStateStore.values = {
    'widget-1': {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'history' },
    },
  };
  widgetStateStore.updateCalls = [];
  persistStore.values = {
    'redeven:remote-file-browser:page-sidebar-width': 268,
  };
  persistStore.loadCalls = [];
  persistStore.saveCalls = [];
  notificationStore.success = [];
  notificationStore.error = [];
  notificationStore.warning = [];
  notificationStore.info = [];
  clipboardStore.writeText.mockReset();
  legacyClipboardStore.execCommand.mockReset();
  legacyClipboardStore.execCommand.mockReturnValue(true);
  gitWorkspaceRenderStore.snapshots = [];
  gitStashWindowRenderStore.snapshots = [];
  gitStashWindowRenderStore.onRefreshStashes = undefined;
  gitStashWindowRenderStore.onRequestDrop = undefined;
  gitStashWindowRenderStore.onRequestApply = undefined;
  gitStashWindowRenderStore.onAskFlower = undefined;
  gitStashWindowRenderStore.onConfirmReview = undefined;
  openFileDiff.mockReset();
  workspaceLifecycleStore.filesMounts = 0;
  workspaceLifecycleStore.filesUnmounts = 0;
  workspaceLifecycleStore.gitMounts = 0;
  workspaceLifecycleStore.gitUnmounts = 0;
  workspacePathSubmitStore.nextPath = '/workspace/repo/src';
  inputDialogStore.pendingConfirmValue = null;
  archiveExtractionRenderStore.snapshots = [];
  filePreviewStore.openPreview.mockReset();
  filePreviewStore.closePreview.mockReset();
  fileBrowserSurfaceStore.openBrowser.mockReset();
  fileBrowserSurfaceStore.openBrowser.mockResolvedValue(undefined);
  fileBrowserSurfaceStore.closeBrowser.mockReset();
  downloadManagerStore.enqueue.mockReset();
  envActionSpies.openFlowerTurnLauncher.mockReset();

  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: clipboardStore.writeText,
    },
  });
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: legacyClipboardStore.execCommand,
  });

  mockRpc.fs.list.mockResolvedValue({ entries: [] });
  mockRpc.fs.writeFile.mockResolvedValue({ success: true });
  mockRpc.fs.mkdir.mockResolvedValue({ success: true });
  mockRpc.fs.rename.mockResolvedValue({ success: true, newPath: '/workspace/repo/renamed' });
  mockRpc.fs.copy.mockResolvedValue({ success: true, newPath: '/workspace/repo/copied' });
  mockRpc.fs.delete.mockResolvedValue({ success: true });
  mockRpc.fs.extract.mockResolvedValue({
    destinationPath: '/workspace/repo/src/bundle',
    resultKind: 'directory',
    archiveFormat: 'zip',
  });
  mockRpc.fs.getPathContext.mockResolvedValue({ agentHomePathAbs: '/workspace' });
  localApiFetchStore.fetchLocalApiJSON.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url !== '/_redeven_proxy/api/settings') return null;
    if (init?.method === 'GET') {
      return {
        config_path: '/tmp/redeven/config.json',
        connection: { access_point_origin: '', environment_id: 'env-1', agent_instance_id: 'agent-1', direct: { ws_url: '', channel_id: '', channel_init_expire_at_unix_s: 0, default_suite: 1, e2ee_psk_set: false } },
        runtime: {
          agent_home_dir: '/workspace',
          shell: '/bin/sh',
          filesystem_scope: {
            schema_version: 1,
            default_root_id: 'home',
            roots: [
              { id: 'home', label: 'Home', path: '/workspace', kind: 'home', permissions: { read: true, write: true }, system: true },
              { id: 'computer', label: 'Computer', path: '/', kind: 'computer', permissions: { read: true, write: false }, system: true },
            ],
          },
        },
        logging: { log_format: '', log_level: '' },
        codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
        permission_policy: null,
        ai: null,
      };
    }
    if (init?.method === 'PUT') {
      const body = JSON.parse(String(init.body ?? '{}'));
      return {
        settings: {
          config_path: '/tmp/redeven/config.json',
          connection: { access_point_origin: '', environment_id: 'env-1', agent_instance_id: 'agent-1', direct: { ws_url: '', channel_id: '', channel_init_expire_at_unix_s: 0, default_suite: 1, e2ee_psk_set: false } },
          runtime: {
            agent_home_dir: String(body.agent_home_dir ?? '/workspace'),
            shell: String(body.shell ?? '/bin/sh'),
            filesystem_scope: body.filesystem_scope,
          },
          logging: { log_format: '', log_level: '' },
          codespaces: { code_server_port_min: 0, code_server_port_max: 0 },
          permission_policy: null,
          ai: null,
        },
      };
    }
    return null;
  });
  mockRpc.git.resolveRepo.mockResolvedValue({
    available: true,
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
  });
  mockRpc.git.stageWorkspace.mockReset().mockResolvedValue({ repoRootPath: '/workspace/repo', result: { affectedCount: 1, remainingCount: 0 } });
  mockRpc.git.unstageWorkspace.mockReset().mockResolvedValue({ repoRootPath: '/workspace/repo', result: { affectedCount: 1, remainingCount: 0 } });
  mockRpc.git.getCapabilities.mockReset();
  mockRpc.git.getCapabilities.mockRejectedValue(Object.assign(new Error('not found'), { code: 404 }));
  mockRpc.git.listWorkspacePathStatuses.mockReset();
  mockRpc.git.listWorkspacePathStatuses.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    workspaceRevision: 'revision-files',
    items: [],
  });
  mockRpc.git.getRepoSummary.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
    workspaceRevision: 'revision-workspace',
    workspaceSummary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
  });
  mockRpc.git.listWorkspacePage.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    section: 'changes',
    summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
    totalCount: 0,
    offset: 0,
    nextOffset: 0,
    hasMore: false,
    workspaceRevision: 'revision-workspace',
    items: [],
  });
  mockRpc.git.listWorkspaceChanges.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
    staged: [],
    unstaged: [],
    untracked: [],
    conflicted: [],
  });
  mockRpc.git.listBranches.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    currentRef: 'main',
    local: [{ name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true }],
    remote: [],
  });
  mockRpc.git.getBranchCompare.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    baseRef: 'main',
    targetRef: 'main',
    commits: [],
    files: [],
  });
  mockRpc.git.listCommits.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    commits: [{ hash: 'abc1234', shortHash: 'abc1234', parents: [], subject: 'Initial commit' }],
    hasMore: false,
    nextOffset: 0,
  });
  mockRpc.git.getCommitDetail.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    commit: {
      hash: 'abc1234',
      shortHash: 'abc1234',
      parents: [],
      subject: 'Initial commit',
      body: 'Initial commit body',
    },
    files: [{
      changeType: 'modified',
      path: 'src/app.ts',
      displayPath: 'src/app.ts',
    }],
  });
  mockRpc.git.listStashes.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    stashes: [{
      id: 'stash-1',
      ref: 'stash@{0}',
      message: 'WIP demo stash',
      branchName: 'main',
      createdAtUnixMs: 1,
    }],
  });
  mockRpc.git.getStashDetail.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    stash: {
      id: 'stash-1',
      ref: 'stash@{0}',
      message: 'WIP demo stash',
      branchName: 'main',
      createdAtUnixMs: 1,
      files: [{
        changeType: 'modified',
        path: 'src/app.ts',
        displayPath: 'src/app.ts',
      }],
    },
  });
  mockRpc.git.getDiffContent.mockReset();
  mockRpc.git.getDiffContent.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    mode: 'preview',
    file: { path: 'src/.env', changeType: 'modified', patchText: 'diff --git a/src/.env b/src/.env' },
  });
  mockRpc.git.saveStash.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
    created: {
      id: 'stash-1',
      ref: 'stash@{0}',
      message: 'WIP demo stash',
    },
  });
  mockRpc.git.previewApplyStash.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    planFingerprint: 'stash-plan-1',
    stash: {
      id: 'stash-1',
      ref: 'stash@{0}',
      message: 'WIP demo stash',
    },
  });
  mockRpc.git.applyStash.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
  });
  mockRpc.git.previewDropStash.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    planFingerprint: 'stash-drop-plan-1',
    stash: {
      id: 'stash-1',
      ref: 'stash@{0}',
      message: 'WIP demo stash',
    },
  });
  mockRpc.git.dropStash.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
  });
  mockRpc.git.fetchRepo.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
  });
  mockRpc.git.pullRepo.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'def5678',
  });
  mockRpc.git.pushRepo.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
  });
  mockRpc.git.checkoutBranch.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'feature/demo',
    headCommit: 'fedcba9',
  });
  mockRpc.git.switchDetached.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'HEAD',
    headCommit: 'fedcba9876543210',
    detached: true,
  });
  mockRpc.git.previewMergeBranch.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    currentRef: 'main',
    currentCommit: 'abc1234',
    sourceName: 'feature/demo',
    sourceFullName: 'refs/heads/feature/demo',
    sourceKind: 'local',
    sourceCommit: 'fedcba9',
    mergeBase: 'abc1234',
    sourceAheadCount: 1,
    sourceBehindCount: 0,
    outcome: 'fast_forward',
    planFingerprint: 'merge-plan-1',
    files: [],
  });
  mockRpc.git.mergeBranch.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'fedcba9',
    result: 'fast_forward',
    conflictSummary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
  });
  mockRpc.git.previewDeleteBranch.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    name: 'feature/demo',
    fullName: 'refs/heads/feature/demo',
    kind: 'local',
    requiresWorktreeRemoval: false,
    requiresDiscardConfirmation: false,
    safeDeleteAllowed: true,
    safeDeleteBaseRef: 'main',
    forceDeleteAllowed: true,
    forceDeleteRequiresConfirm: true,
    planFingerprint: 'plan-1',
  });
  mockRpc.git.deleteBranch.mockResolvedValue({
    repoRootPath: '/workspace/repo',
    headRef: 'main',
    headCommit: 'abc1234',
    linkedWorktreeRemoved: false,
  });
});

afterEach(() => {
  protocolClientStore.client = { connected: true };
  delete window.redevenDesktopSessionContext;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('RemoteFileBrowser persistence', () => {
  it('retains the mobile directory drawer across successive user path selections', async () => {
    mobileLayout.value = true;
    const [open, setOpen] = createSignal(true);
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={{ ...createEnvContext(), filesSidebarOpen: open, setFilesSidebarOpen: setOpen }}>
      <RemoteFileBrowser />
    </EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush(); await flush();
      expect(open()).toBe(true);
      const button = [...host.querySelectorAll('button')].find(node => node.textContent === 'mock-nav-src')!;
      button.click(); await flush();
      expect(open()).toBe(true);
      const nestedButton = [...host.querySelectorAll('button')].find(node => node.textContent === 'mock-nav-components')!;
      nestedButton.click(); await flush();
      expect(open()).toBe(true);
    } finally { dispose(); }
  });

  it.each([
    ['/Volumes/Removed/project', 404, 'not found'],
    ['/workspace', 404, 'not found'],
    ['/Volumes/Removed/project', 400, 'path is not a directory'],
    ['/Volumes/Removed/project', 403, 'host filesystem permission denied'],
    ['/Volumes/Removed/project', 503, 'connection lost'],
  ])('settles a failed restored directory %s (%s) without retrying or emitting notifications', async (missingPath, code, message) => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': missingPath },
      pageModeByEnv: { 'env-1': 'files' },
    };
    mockRpc.fs.getPathContext.mockResolvedValue({
      homePathAbs: '/workspace', defaultRootId: 'home', roots: [
        { id: 'home', label: 'Home', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: true } },
        { id: 'computer', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: false } },
      ],
    });
    let missingRequests = 0;
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      if (path !== missingPath) return { entries: [] };
      missingRequests += 1;
      // Bound the old retry loop so the regression fails without starving the runner.
      if (missingRequests > 1) return new Promise(() => {});
      throw new RpcError({ typeId: 1001, code, message });
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider><EnvContext.Provider value={createEnvContext()}>
        <RemoteFileBrowser widgetId="widget-1" />
      </EnvContext.Provider></LayoutProvider>
    ), host);
    try {
      await flush();
      await flush();
      expect(missingRequests).toBe(1);
      const panel = host.querySelector('[data-testid="file-browser-navigation-failure"]');
      expect(panel?.textContent).toContain(missingPath);
      expect(panel?.textContent).toContain('Retry');
      expect(notificationStore.error).toEqual([]);
      expect(widgetStateStore.updateCalls).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('uses filesystem scope default roots instead of cached Home when mounting at Computer root', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.getPathContext.mockResolvedValue({
      homePathAbs: '/workspace',
      defaultRootId: 'computer',
      roots: [
        { id: 'home', label: 'Home', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: true }, system: true },
        { id: 'computer', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: false }, system: true },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(mockRpc.fs.list).toHaveBeenCalledWith({ path: '/', showHidden: false }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/');
      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).toContain('/');
    } finally {
      dispose();
    }
  });

  it('passes git status decorations to Files mode without trimming the repository root', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      if (path === '/workspace') {
        return {
          entries: [
            { name: 'repo', path: '/workspace/repo', isDirectory: true, modifiedAt: 1 },
          ],
        };
      }
      if (path === '/workspace/repo') {
        return {
          entries: [
            { name: 'app', path: '/workspace/repo /app', isDirectory: true, modifiedAt: 1 },
            { name: 'terminal-web', path: '/workspace/repo /terminal-web', isDirectory: true, modifiedAt: 1 },
            { name: 'Makefile', path: '/workspace/repo /Makefile', isDirectory: false, modifiedAt: 1 },
          ],
        };
      }
      return { entries: [] };
    });
    mockRpc.git.resolveRepo.mockResolvedValue({
      available: true,
      repoRootPath: '/workspace/repo ',
      headRef: 'main',
      headCommit: 'abc1234',
    });
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.listWorkspacePathStatuses.mockResolvedValue({
      repoRootPath: '/workspace/repo ',
      workspaceRevision: 'revision-files',
      items: [
        { section: 'unstaged', changeType: 'modified', path: 'Makefile' },
        { entryKind: 'directory', directoryPath: 'app', containsUnstaged: true, unstagedFileCount: 1, descendantFileCount: 1 },
        { entryKind: 'directory', directoryPath: 'terminal-web', containsUntracked: true, untrackedFileCount: 1, descendantFileCount: 1 },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();
      await flush();
      const decorations = host.querySelector('[data-testid="mock-files-decorations"]')?.textContent ?? '';
      expect(mockRpc.git.listWorkspacePathStatuses).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo ',
        paths: expect.arrayContaining(['Makefile', 'app', 'terminal-web']),
      });
      expect(mockRpc.git.listWorkspaceChanges).not.toHaveBeenCalled();
      expect(decorations).toContain('/workspace/repo /Makefile:M:info:info');
      expect(decorations).toContain('/workspace/repo /app:M:info:info');
      expect(decorations).toContain('/workspace/repo /terminal-web:A:success:success');
    } finally {
      dispose();
    }
  });

  it.each(['activity', 'workbench'] as const)('routes Files context menu diffs through the shell in %s without preloading content', async (viewMode) => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockResolvedValue({
      entries: [
        { name: '.env', path: '/workspace/repo/src/.env', isDirectory: false, modifiedAt: 1 },
      ],
    });
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.listWorkspacePathStatuses.mockResolvedValue({
      repoRootPath: '/workspace/repo',
      workspaceRevision: 'revision-files',
      items: [
        { section: 'unstaged', changeType: 'modified', path: 'src/.env' },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext({ viewMode })}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();

      expect(host.querySelector('[data-testid="mock-file-menu-order"]')?.textContent).toContain('view-diff');
      expect(mockRpc.git.getDiffContent).not.toHaveBeenCalled();

      const viewDiffButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-view-diff-file') as HTMLButtonElement | undefined;
      expect(viewDiffButton).toBeTruthy();
      viewDiffButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[role="dialog"]')).toBeNull();
      expect(openFileDiff).toHaveBeenCalledWith(expect.objectContaining({
        path: 'src/.env', repoRootPath: '/workspace/repo', workspaceSection: 'unstaged',
      }));
      expect(mockRpc.git.getDiffContent).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('does not show the Files diff context menu action for clean files or multi-select', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockResolvedValue({
      entries: [
        { name: '.env', path: '/workspace/repo/src/.env', isDirectory: false, modifiedAt: 1 },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();

      expect(host.querySelector('[data-testid="mock-file-menu-order"]')?.textContent).not.toContain('view-diff');
      expect(host.querySelector('[data-testid="mock-multi-file-menu-order"]')?.textContent).not.toContain('view-diff');
      expect(Array.from(host.querySelectorAll('button')).some((node) => node.textContent === 'mock-view-diff-file')).toBe(false);
      expect(mockRpc.git.getCapabilities).toHaveBeenCalled();
      expect(mockRpc.git.listWorkspacePathStatuses).not.toHaveBeenCalled();
      expect(mockRpc.git.listWorkspaceChanges).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('offers explicit staged and unstaged diff choices when a Files item has both states', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockResolvedValue({
      entries: [
        { name: '.env', path: '/workspace/repo/src/.env', isDirectory: false, modifiedAt: 1 },
      ],
    });
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.listWorkspacePathStatuses.mockResolvedValue({
      repoRootPath: '/workspace/repo',
      workspaceRevision: 'revision-files',
      items: [
        { section: 'staged', changeType: 'modified', path: 'src/.env' },
        { section: 'unstaged', changeType: 'modified', path: 'src/.env' },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();

      expect(host.querySelector('[data-testid="mock-file-menu-order"]')?.textContent).toContain('view-diff[view-diff-unstaged-0|view-diff-staged-1]');

      const stagedButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-view-staged-diff-file') as HTMLButtonElement | undefined;
      expect(stagedButton).toBeTruthy();
      stagedButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(openFileDiff).toHaveBeenCalledWith(expect.objectContaining({ path: 'src/.env', workspaceSection: 'staged' }));
    } finally {
      dispose();
    }
  });

  it('opens scoped Git Changes from a modified folder in the Files context menu', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockResolvedValue({
      entries: [
        { name: 'src', path: '/workspace/repo/src', isDirectory: true, modifiedAt: 1 },
      ],
    });
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.listWorkspacePathStatuses.mockResolvedValue({
      repoRootPath: '/workspace/repo',
      workspaceRevision: 'revision-files',
      items: [
        { entryKind: 'directory', directoryPath: 'src', containsUnstaged: true, unstagedFileCount: 1, descendantFileCount: 1 },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();
      await flush();

      expect(host.querySelector('[data-testid="mock-folder-menu-order"]')?.textContent).toContain('view-folder-changes');
      mockRpc.git.listWorkspacePage.mockClear();

      const viewFolderChangesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-view-folder-changes') as HTMLButtonElement | undefined;
      expect(viewFolderChangesButton).toBeTruthy();
      viewFolderChangesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[data-browser-mode-stack]')?.getAttribute('data-active-mode')).toBe('git');
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        section: 'changes',
        directoryPath: 'src',
        offset: 0,
        limit: 200,
        expectedWorkspaceRevision: 'revision-workspace',
      });
    } finally {
      dispose();
    }
  });

  it('falls back to the staged Git section for staged-only folders from the Files context menu', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockResolvedValue({
      entries: [
        { name: 'src', path: '/workspace/repo/src', isDirectory: true, modifiedAt: 1 },
      ],
    });
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.listWorkspacePathStatuses.mockResolvedValue({
      repoRootPath: '/workspace/repo',
      workspaceRevision: 'revision-files',
      items: [
        { entryKind: 'directory', directoryPath: 'src', containsStaged: true, stagedFileCount: 1, descendantFileCount: 1 },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();
      await flush();
      mockRpc.git.listWorkspacePage.mockClear();

      const viewFolderChangesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-view-folder-changes') as HTMLButtonElement | undefined;
      expect(viewFolderChangesButton).toBeTruthy();
      viewFolderChangesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[data-browser-mode-stack]')?.getAttribute('data-active-mode')).toBe('git');
      expect(gitWorkspaceRenderStore.snapshots.at(-1)?.selectedWorkspaceSection).toBe('staged');
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        section: 'staged',
        directoryPath: 'src',
        offset: 0,
        limit: 200,
        expectedWorkspaceRevision: 'revision-workspace',
      });
    } finally {
      dispose();
    }
  });

  it('keeps Files mode usable when the git decoration snapshot fails', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      if (path === '/workspace') {
        return {
          entries: [
            { name: 'repo', path: '/workspace/repo', isDirectory: true, modifiedAt: 1 },
          ],
        };
      }
      if (path === '/workspace/repo') {
        return {
          entries: [
            { name: 'Makefile', path: '/workspace/repo/Makefile', isDirectory: false, modifiedAt: 1 },
          ],
        };
      }
      return { entries: [] };
    });
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.listWorkspacePathStatuses.mockRejectedValueOnce(new Error('git status failed'));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();
      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).toContain('/workspace/repo/Makefile');
      expect(host.querySelector('[data-testid="mock-files-decorations"]')?.textContent).toBe('');
      expect(notificationStore.error).toEqual([]);
      expect(notificationStore.warning).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('deletes a special-character filename only after confirmation succeeds', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockResolvedValue({
      entries: [
        { name: 'x64?format=deb', path: '/workspace/repo/src/x64?format=deb', isDirectory: false, size: 4_424_448, modifiedAt: 1 },
      ],
    });
    const pendingDelete = deferred<{ success: boolean }>();
    mockRpc.fs.delete.mockImplementationOnce(() => pendingDelete.promise);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).toContain('/workspace/repo/src/x64?format=deb');

      const deleteButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-delete-file') as HTMLButtonElement | undefined;
      deleteButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(host.querySelector('[data-testid="mock-confirm-dialog"]')?.textContent).toContain('x64?format=deb');

      const confirmButton = host.querySelector('[data-testid="mock-confirm-delete"]') as HTMLButtonElement | null;
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      expect(mockRpc.fs.delete).toHaveBeenCalledWith({
        path: '/workspace/repo/src/x64?format=deb',
        recursive: false,
      });
      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).toContain('/workspace/repo/src/x64?format=deb');

      pendingDelete.resolve({ success: true });
      await flush();
      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).not.toContain('/workspace/repo/src/x64?format=deb');
      expect(notificationStore.success).toContainEqual({ title: 'Deleted', message: '"x64?format=deb" deleted.' });
    } finally {
      dispose();
    }
  });

  it('keeps a special-character filename visible when deletion fails', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockResolvedValue({
      entries: [
        { name: 'x64?format=deb', path: '/workspace/repo/src/x64?format=deb', isDirectory: false, size: 4_424_448, modifiedAt: 1 },
      ],
    });
    mockRpc.fs.delete.mockRejectedValueOnce(new Error('delete failed'));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const deleteButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-delete-file') as HTMLButtonElement | undefined;
      deleteButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      const confirmButton = host.querySelector('[data-testid="mock-confirm-delete"]') as HTMLButtonElement | null;
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).toContain('/workspace/repo/src/x64?format=deb');
      expect(notificationStore.error).toContainEqual({ title: 'Delete failed', message: 'delete failed' });
    } finally {
      dispose();
    }
  });

  it('disables mutating context menu actions on read-only roots while leaving read-only actions available', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/readonly/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.getPathContext.mockResolvedValue({
      homePathAbs: '/workspace',
      defaultRootId: 'readonly',
      roots: [
        { id: 'readonly', label: 'Read Only', pathAbs: '/readonly', kind: 'custom', permissions: { read: true, write: false }, system: false },
        { id: 'workspace', label: 'Workspace', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: true }, system: true },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(host.querySelector('[data-testid="mock-folder-menu-order"]')?.textContent).toBe(
        'ask-flower,open-in-terminal,new[new-file|new-folder],separator:new,duplicate,copy-name,copy-path,rename,delete',
      );

      const createFileButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-create-file-from-background') as HTMLButtonElement | undefined;
      expect(createFileButton).toBeTruthy();
      createFileButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.fs.writeFile).not.toHaveBeenCalled();
      expect(notificationStore.error).toContainEqual({
        title: 'Create unavailable',
        message: 'This filesystem root is read-only.',
      });

      const dragMoveButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-drag-move-file') as HTMLButtonElement | undefined;
      expect(dragMoveButton).toBeTruthy();
      dragMoveButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.fs.rename).not.toHaveBeenCalled();
      expect(notificationStore.error).toContainEqual({
        title: 'Move unavailable',
        message: 'This filesystem root is read-only.',
      });
    } finally {
      dispose();
    }
  });

  it('reloads filesystem context when settings change and refreshes mutation affordances', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/readonly/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    let readonlyRootWritable = false;
    mockRpc.fs.getPathContext.mockImplementation(async () => ({
      homePathAbs: '/workspace',
      defaultRootId: 'readonly',
      roots: [
        { id: 'readonly', label: 'Read Only', pathAbs: '/readonly', kind: 'custom', permissions: { read: true, write: readonlyRootWritable }, system: false },
        { id: 'workspace', label: 'Workspace', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: true }, system: true },
      ],
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => {
      const [settingsSeq, setSettingsSeq] = createSignal(0);
      return (
        <LayoutProvider>
          <EnvContext.Provider value={createEnvContext({ settingsSeq, bumpSettingsSeq: () => setSettingsSeq((value) => value + 1) })}>
            <RemoteFileBrowser widgetId="widget-1" />
            <button type="button" onClick={() => setSettingsSeq((value) => value + 1)}>mock-settings-changed</button>
          </EnvContext.Provider>
        </LayoutProvider>
      );
    }, host);

    try {
      await flush();
      expect(mockRpc.fs.writeFile).not.toHaveBeenCalled();
      const createFileButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-create-file-from-background') as HTMLButtonElement | undefined;
      expect(createFileButton).toBeTruthy();
      createFileButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(notificationStore.error).toContainEqual({
        title: 'Create unavailable',
        message: 'This filesystem root is read-only.',
      });

      const settingsButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-settings-changed') as HTMLButtonElement | undefined;
      readonlyRootWritable = true;
      settingsButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      const refreshedCreateFileButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-create-file-from-background') as HTMLButtonElement | undefined;
      inputDialogStore.pendingConfirmValue = 'New File.txt';
      refreshedCreateFileButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(mockRpc.fs.writeFile).toHaveBeenCalledWith({
        path: '/readonly/repo/src/New File.txt',
        content: '',
        createDirs: false,
      });
    } finally {
      dispose();
    }
  });

  it('reports committed path changes only after successful directory navigation', async () => {
    let readPage = (): Readonly<Record<string, unknown>> | undefined => undefined;
    const host = document.createElement('div');
    document.body.appendChild(host);
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    let setOpenPathRequest!: (request: {
      requestId: string;
      path: string;
      homePath?: string;
      title?: string;
    } | null) => void;
    const onCommittedPathChange = vi.fn();
    const onOpenPathRequestHandled = vi.fn();

    const dispose = render(() => {
      const [openPathRequest, nextOpenPathRequest] = createSignal<{
        requestId: string;
        path: string;
        homePath?: string;
        title?: string;
      } | null>(null);
      setOpenPathRequest = nextOpenPathRequest;

      return (
        <LayoutProvider>
          <EnvContext.Provider value={createEnvContext()}>
            <RemoteFileBrowser
              widgetId="widget-1"
              openPathRequest={openPathRequest()}
              registerPageContext={read => { readPage = read; }}
              onOpenPathRequestHandled={onOpenPathRequestHandled}
              onCommittedPathChange={onCommittedPathChange}
            />
          </EnvContext.Provider>
        </LayoutProvider>
      );
    }, host);

    try {
      await flush();
      onCommittedPathChange.mockClear();
      onOpenPathRequestHandled.mockClear();

      setOpenPathRequest({
        requestId: 'open-docs',
        path: '/workspace/repo/docs',
        homePath: '/workspace',
      });
      await flush();

      expect(onOpenPathRequestHandled).toHaveBeenCalledWith('open-docs');
      expect(onCommittedPathChange).toHaveBeenCalledTimes(1);
      expect(onCommittedPathChange).toHaveBeenCalledWith('/workspace/repo/docs', 'home');
      expect(readPage()).toMatchObject({ mode: 'files', directory: '/workspace/repo/docs', show_hidden: false });

      setOpenPathRequest({
        requestId: 'reload-docs',
        path: '/workspace/repo/docs',
        homePath: '/workspace',
      });
      await flush();

      expect(onOpenPathRequestHandled).toHaveBeenCalledWith('reload-docs');
      expect(onCommittedPathChange).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
  });

  it('uses authoritative Computer roots for directed navigation outside the Home display hint', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.getPathContext.mockResolvedValue({
      agentHomePathAbs: '/workspace',
      homePathAbs: '/workspace',
      defaultRootId: 'home',
      roots: [
        { id: 'home', label: 'Home', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: true }, system: true },
        { id: 'computer', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: false }, system: true },
      ],
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    let setOpenPathRequest!: (request: { requestId: string; path: string; homePath?: string } | null) => void;
    const dispose = render(() => {
      const [openPathRequest, nextOpenPathRequest] = createSignal<{ requestId: string; path: string; homePath?: string } | null>(null);
      setOpenPathRequest = nextOpenPathRequest;
      return (
        <LayoutProvider>
          <EnvContext.Provider value={createEnvContext()}>
            <RemoteFileBrowser widgetId="widget-1" openPathRequest={openPathRequest()} />
          </EnvContext.Provider>
        </LayoutProvider>
      );
    }, host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();
      mockRpc.fs.getPathContext.mockClear();
      widgetStateStore.updateCalls = [];

      setOpenPathRequest({
        requestId: 'open-volume-repo',
        path: '/Volumes/ExampleDrive/code/find-disk-killer',
        homePath: '/workspace',
      });
      await flush();
      await flush();

      expect(mockRpc.fs.getPathContext).toHaveBeenCalledTimes(1);
      expect(mockRpc.fs.list.mock.calls.map(([request]) => request.path)).toEqual([
        '/',
        '/Volumes',
        '/Volumes/ExampleDrive',
        '/Volumes/ExampleDrive/code',
        '/Volumes/ExampleDrive/code/find-disk-killer',
      ]);
      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/Volumes/ExampleDrive/code/find-disk-killer');
      expect(host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
      expect(widgetStateStore.updateCalls).toContainEqual({
        widgetId: 'widget-1',
        key: 'lastPathByEnv',
        value: { 'env-1': '/Volumes/ExampleDrive/code/find-disk-killer' },
      });
    } finally {
      dispose();
    }
  });

  it('keeps the committed directory and shows recovery actions when directed navigation is denied', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    let setOpenPathRequest!: (request: { requestId: string; path: string; homePath?: string } | null) => void;
    const dispose = render(() => {
      const [openPathRequest, nextOpenPathRequest] = createSignal<{ requestId: string; path: string; homePath?: string } | null>(null);
      setOpenPathRequest = nextOpenPathRequest;
      return (
        <LayoutProvider>
          <EnvContext.Provider value={createEnvContext()}>
            <RemoteFileBrowser widgetId="widget-1" openPathRequest={openPathRequest()} />
          </EnvContext.Provider>
        </LayoutProvider>
      );
    }, host);

    try {
      await flush();
      widgetStateStore.updateCalls = [];
      setOpenPathRequest({ requestId: 'denied-volume', path: '/Volumes/Private', homePath: '/workspace' });
      await flush();
      await flush();

      const panel = host.querySelector('[data-testid="file-browser-navigation-failure"]');
      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/workspace/repo/src');
      expect(panel?.textContent).toContain('/Volumes/Private');
      expect(panel?.textContent).toContain('outside the filesystem roots authorized for this environment');
      expect(panel?.textContent).toContain('Retry');
      expect(panel?.textContent).toContain('Open Home');
      expect(panel?.querySelector('button[aria-label="Copy path"]')).not.toBeNull();
      expect(panel?.textContent).toContain('Ask an environment administrator');
      expect(widgetStateStore.updateCalls).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('does not fall back or persist when a directed request fails transiently', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    let setOpenPathRequest!: (request: { requestId: string; path: string; homePath?: string } | null) => void;
    const dispose = render(() => {
      const [openPathRequest, nextOpenPathRequest] = createSignal<{ requestId: string; path: string; homePath?: string } | null>(null);
      setOpenPathRequest = nextOpenPathRequest;
      return (
        <LayoutProvider>
          <EnvContext.Provider value={createEnvContext()}>
            <RemoteFileBrowser widgetId="widget-1" openPathRequest={openPathRequest()} />
          </EnvContext.Provider>
        </LayoutProvider>
      );
    }, host);

    try {
      await flush();
      mockRpc.fs.getPathContext.mockRejectedValueOnce(new Error('connection lost'));
      mockRpc.fs.list.mockClear();
      widgetStateStore.updateCalls = [];
      setOpenPathRequest({ requestId: 'offline-target', path: '/workspace/other', homePath: '/workspace' });
      await flush();
      const panel = host.querySelector('[data-testid="file-browser-navigation-failure"]');
      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/workspace/repo/src');
      expect(panel?.textContent).toContain('temporarily unavailable');
      expect(mockRpc.fs.list.mock.calls.some(([request]) => request?.path === '/workspace' && request?.showHidden === false)).toBe(false);
      expect(widgetStateStore.updateCalls).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('validates a floating browser initial path against refreshed authoritative roots', async () => {
    mockRpc.fs.getPathContext.mockResolvedValue({
      agentHomePathAbs: '/workspace',
      homePathAbs: '/workspace',
      defaultRootId: 'home',
      roots: [
        { id: 'home', label: 'Home', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: true }, system: true },
        { id: 'computer', label: 'Computer', pathAbs: '/', kind: 'computer', permissions: { read: true, write: false }, system: true },
      ],
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser
            stateScope="floating-volume"
            initialPathOverride="/Volumes/ExampleDrive/code/find-disk-killer"
            homePathOverride="/workspace"
          />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();
      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/Volumes/ExampleDrive/code/find-disk-killer');
      expect(mockRpc.fs.getPathContext).toHaveBeenCalled();
      expect(host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('suppresses late results from a directed request superseded by a newer request', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    let setOpenPathRequest!: (request: { requestId: string; path: string; homePath?: string } | null) => void;
    const dispose = render(() => {
      const [openPathRequest, nextOpenPathRequest] = createSignal<{ requestId: string; path: string; homePath?: string } | null>(null);
      setOpenPathRequest = nextOpenPathRequest;
      return (
        <LayoutProvider>
          <EnvContext.Provider value={createEnvContext()}>
            <RemoteFileBrowser widgetId="widget-1" openPathRequest={openPathRequest()} />
          </EnvContext.Provider>
        </LayoutProvider>
      );
    }, host);

    try {
      await flush();
      const staleContext = deferred<{ agentHomePathAbs: string }>();
      mockRpc.fs.getPathContext
        .mockImplementationOnce(() => staleContext.promise)
        .mockResolvedValue({ agentHomePathAbs: '/workspace' });
      widgetStateStore.updateCalls = [];

      setOpenPathRequest({ requestId: 'stale-request', path: '/workspace/stale', homePath: '/workspace' });
      await Promise.resolve();
      setOpenPathRequest({ requestId: 'latest-request', path: '/workspace/latest', homePath: '/workspace' });
      await flush();
      await flush();

      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/workspace/latest');
      staleContext.resolve({ agentHomePathAbs: '/workspace' });
      await flush();
      await flush();

      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/workspace/latest');
      expect(host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
      expect(widgetStateStore.updateCalls).toEqual([{
        widgetId: 'widget-1',
        key: 'lastPathByEnv',
        value: { 'env-1': '/workspace/latest' },
      }]);
    } finally {
      dispose();
    }
  });

  it('restores the persisted git mode, subview, and directory on mount', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const gitWorkspace = host.querySelector('[data-testid="git-workspace"]') as HTMLDivElement | null;
      const filesWorkspace = host.querySelector('[data-testid="files-workspace"]') as HTMLDivElement | null;
      const gitPanel = gitWorkspace?.closest('[data-browser-mode-panel="git"]') as HTMLDivElement | null;
      const filesPanel = filesWorkspace?.closest('[data-browser-mode-panel="files"]') as HTMLDivElement | null;

      expect(gitWorkspace?.textContent).toContain('git:git:history:/workspace/repo/src:312');
      expect(gitPanel?.getAttribute('data-state')).toBe('active');
      expect(gitPanel?.style.display).toBe('');
      expect(filesWorkspace).toBeTruthy();
      expect(filesPanel?.getAttribute('data-state')).toBe('inactive');
      expect(filesPanel?.getAttribute('aria-hidden')).toBe('true');
      expect(filesPanel?.style.display).toBe('');
      expect(mockRpc.fs.list).not.toHaveBeenCalled();
      expect(mockRpc.git.resolveRepo).toHaveBeenCalledWith({ path: '/workspace/repo/src' }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    } finally {
      dispose();
    }
  });

  it('does not mount the hidden Git shell while repository context is still resolving', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    const repoContext = deferred<{
      available: boolean;
      repoRootPath: string;
      headRef: string;
      headCommit: string;
    }>();
    mockRpc.git.resolveRepo.mockReturnValue(repoContext.promise);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const stack = host.querySelector('[data-browser-mode-stack]') as HTMLDivElement | null;
      const filesWorkspace = host.querySelector('[data-testid="files-workspace"]') as HTMLDivElement | null;
      const gitWorkspace = host.querySelector('[data-testid="git-workspace"]') as HTMLDivElement | null;

      expect(stack?.getAttribute('data-active-mode')).toBe('files');
      expect(filesWorkspace).toBeTruthy();
      expect(gitWorkspace).toBeNull();
      expect(workspaceLifecycleStore.gitMounts).toBe(0);
      expect(workspaceLifecycleStore.gitUnmounts).toBe(0);
      expect(mockRpc.git.getRepoSummary).not.toHaveBeenCalled();
      expect(mockRpc.git.listWorkspacePage).not.toHaveBeenCalled();
      expect(mockRpc.git.listBranches).not.toHaveBeenCalled();
      expect(mockRpc.git.listCommits).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('uses the Desktop session storage scope id instead of the runtime env id for persisted paths', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    window.redevenDesktopSessionContext = {
      getSnapshot: () => ({
        local_environment_id: 'local:dev-b',
        renderer_storage_scope_id: 'local:dev-b',
        target_route: 'local_host',
      }),
    };
    widgetStateStore.values = {
      'widget-1': {
        browserSidebarWidth: 312,
        lastPathByEnv: {
          env_local: '/workspace/repo/shared-collision',
          'local:dev-b': '/workspace/repo/dev-b',
        },
        showHiddenByEnv: {
          env_local: false,
          'local:dev-b': false,
        },
        pageModeByEnv: {
          env_local: 'files',
          'local:dev-b': 'git',
        },
        gitSubviewByEnv: {
          env_local: 'changes',
          'local:dev-b': 'history',
        },
      },
    };

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContextWithIdAccessor(() => 'env_local')}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const gitWorkspace = host.querySelector('[data-testid="git-workspace"]') as HTMLDivElement | null;

      expect(gitWorkspace?.textContent).toContain('git:git:history:/workspace/repo/dev-b:312');
      expect(mockRpc.git.resolveRepo).toHaveBeenCalledWith({ path: '/workspace/repo/dev-b' }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(mockRpc.git.resolveRepo.mock.calls.some(([request]) => request?.path === '/workspace/repo/shared-collision')).toBe(false);
    } finally {
      dispose();
    }
  });

  it('hydrates the file tree lazily when returning from restored git mode to files', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();

      const toFilesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-files') as HTMLButtonElement | undefined;
      expect(toFilesButton).toBeTruthy();
      toFilesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.fs.list).toHaveBeenCalledWith({ path: '/workspace/repo/src', showHidden: false }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    } finally {
      dispose();
    }
  });

  it('restores the persisted hidden-file preference on mount', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': true },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(mockRpc.fs.list).toHaveBeenCalledWith({ path: '/workspace/repo/src', showHidden: true }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    } finally {
      dispose();
    }
  });

  it('does not rewrite widget persistence while restoring state on mount', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(widgetStateStore.updateCalls).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('ignores an old environment path response after switching environments', async () => {
    widgetStateStore.values['widget-1'] = { pageModeByEnv: { 'env-1': 'files', 'env-2': 'files' } };
    const [environment, setEnvironment] = createSignal('env-1');
    const stale = deferred<{ agentHomePathAbs: string }>();
    mockRpc.fs.getPathContext.mockReturnValueOnce(stale.promise).mockResolvedValue({ agentHomePathAbs: '/new-home' });
    mockRpc.fs.list.mockResolvedValue({ entries: [] });
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={{ ...createEnvContext(), env_id: environment }}>
      <RemoteFileBrowser widgetId="widget-1" />
    </EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      setEnvironment('env-2');
      await flush();
      expect(host.querySelector('[data-testid="mock-current-path"]')!.textContent).toBe('/new-home');
      stale.resolve({ agentHomePathAbs: '/old-home' });
      await flush();
      expect(host.querySelector('[data-testid="mock-current-path"]')!.textContent).toBe('/new-home');
      expect(host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
      expect(mockRpc.fs.list.mock.calls.every(call => call[0].path === '/new-home')).toBe(true);
    } finally { dispose(); }
  });

  it('retries failed initial path discovery at the confirmed home instead of a synthetic root', async () => {
    widgetStateStore.values['widget-1'] = { pageModeByEnv: { 'env-1': 'files' } };
    mockRpc.fs.getPathContext.mockRejectedValue(new Error('offline'));
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}>
      <RemoteFileBrowser widgetId="widget-1" />
    </EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      expect(host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeTruthy();
      mockRpc.fs.getPathContext.mockResolvedValue({ agentHomePathAbs: '/workspace' });
      Array.from(host.querySelectorAll('button')).find(button => button.textContent?.trim() === 'Retry')!.click();
      await flush();
      expect(host.querySelector('[data-testid="mock-current-path"]')!.textContent).toBe('/workspace');
      expect(host.querySelector('[data-testid="file-browser-navigation-failure"]')).toBeNull();
      expect(mockRpc.fs.list.mock.calls.every(call => call[0].path === '/workspace')).toBe(true);
    } finally { dispose(); }
  });

  it('stays pending through path discovery and the first listing without a blocking curtain', async () => {
    widgetStateStore.values['widget-1'] = { pageModeByEnv: { 'env-1': 'files' } };
    const context = deferred<{ agentHomePathAbs: string }>();
    const listing = deferred<{ entries: never[] }>();
    mockRpc.fs.getPathContext.mockReturnValue(context.promise);
    mockRpc.fs.list.mockReturnValue(listing.promise);
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}>
      <RemoteFileBrowser widgetId="widget-1" />
    </EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      const workspace = host.querySelector('[data-testid="files-workspace"]')!;
      expect(workspace.getAttribute('data-initializing')).toBe('true');
      context.resolve({ agentHomePathAbs: '/workspace' });
      await flush();
      expect(workspace.getAttribute('data-initializing')).toBe('true');
      expect(host.querySelector('.redeven-loading-curtain')).toBeNull();
      listing.resolve({ entries: [] });
      await flush();
      expect(workspace.getAttribute('data-initializing')).toBe('false');
      expect(host.querySelector('[data-testid="files-workspace"]')).toBe(workspace);
    } finally { dispose(); }
  });

  it('retains a successful directory while a replacement connection revalidates it', async () => {
    widgetStateStore.values['widget-1'] = { pageModeByEnv: { 'env-1': 'files' } };
    const [client, setClient] = createSignal<object>({ id: 'first' });
    protocolClientStore.read = client;
    const host = document.createElement('div');
    document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}>
      <RemoteFileBrowser widgetId="widget-1" />
    </EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      const workspace = host.querySelector('[data-testid="files-workspace"]')!;
      const tree = host.querySelector('[data-testid="mock-files-tree"]')!.textContent;
      const listing = deferred<{ entries: never[] }>();
      mockRpc.fs.list.mockReturnValue(listing.promise);
      setClient({ id: 'replacement' });
      await flush();
      expect(workspace.getAttribute('data-initializing')).toBe('false');
      expect(host.querySelector('.redeven-loading-curtain')).toBeNull();
      expect(host.querySelector('[data-testid="files-workspace"]')).toBe(workspace);
      expect(host.querySelector('[data-testid="mock-files-tree"]')!.textContent).toBe(tree);
      listing.resolve({ entries: [] });
      await flush();
    } finally { dispose(); }
  });

  it('revalidates a cached directory when navigating back into it', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    let srcLoadCount = 0;
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/src':
          srcLoadCount += 1;
          return {
            entries: [
              {
                name: srcLoadCount === 1 ? 'old.txt' : 'new.txt',
                path: `/workspace/repo/src/${srcLoadCount === 1 ? 'old.txt' : 'new.txt'}`,
                isDirectory: false,
                size: 1,
                modifiedAt: 1,
                createdAt: 1,
                permissions: '-rw-r--r--',
              },
            ],
          };
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();

      const navSrcButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-src') as HTMLButtonElement | undefined;
      const navRepoButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-repo') as HTMLButtonElement | undefined;
      expect(navSrcButton).toBeTruthy();
      expect(navRepoButton).toBeTruthy();

      navSrcButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      navRepoButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      navSrcButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      const srcCalls = mockRpc.fs.list.mock.calls.filter((call) => call[0]?.path === '/workspace/repo/src');
      expect(srcCalls).toHaveLength(2);
    } finally {
      dispose();
    }
  });

  it('keeps the current directory rendered until the requested target directory is ready', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const srcLoad = deferred<{ entries: Array<Record<string, unknown>> }>();
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/src':
          return srcLoad.promise;
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();

      const navSrcButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-src') as HTMLButtonElement | undefined;
      expect(navSrcButton).toBeTruthy();

      navSrcButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();

      expect(host.textContent).toContain('files:files:/workspace/repo:312:0');
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).toContain('animate-spin');
      expect(workspaceLifecycleStore.filesUnmounts).toBe(0);

      srcLoad.resolve({
        entries: [
          { name: 'fresh.txt', path: '/workspace/repo/src/fresh.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
        ],
      });
      await flush();
      await flush();

      expect(host.textContent).toContain('files:files:/workspace/repo/src:312:0');
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).not.toContain('animate-spin');
      expect(workspaceLifecycleStore.filesUnmounts).toBe(0);
    } finally {
      dispose();
    }
  });

  it('cancels an in-flight child navigation when returning to the committed directory', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const srcLoad = deferred<{ entries: Array<Record<string, unknown>> }>();
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      if (path === '/workspace') {
        return { entries: [{ name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' }] };
      }
      if (path === '/workspace/repo') {
        return { entries: [{ name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' }] };
      }
      if (path === '/workspace/repo/src') return srcLoad.promise;
      return { entries: [] };
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();
      const navSrc = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-src') as HTMLButtonElement;
      const navRepo = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-repo') as HTMLButtonElement;
      navSrc.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).toContain('animate-spin');

      navRepo.click();
      await flush();
      expect(host.textContent).toContain('files:files:/workspace/repo:');
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).not.toContain('animate-spin');
      expect(mockRpc.fs.list.mock.calls.filter(([request]) => request?.path === '/workspace/repo')).toHaveLength(0);

      srcLoad.resolve({ entries: [{ name: 'late.txt', path: '/workspace/repo/src/late.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' }] });
      await flush();
      expect(host.textContent).toContain('files:files:/workspace/repo:');
      expect(host.textContent).not.toContain('late.txt');
    } finally {
      dispose();
    }
  });

  it('lets the latest queued directory intent win after an older response arrives', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const loads = new Map<string, ReturnType<typeof deferred<{ entries: Array<Record<string, unknown>> }>>>();
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      if (path === '/workspace') {
        return { entries: [{ name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' }] };
      }
      if (path === '/workspace/repo') {
        return {
          entries: [
            { name: 'first', path: '/workspace/repo/first', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            { name: 'second', path: '/workspace/repo/second', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
          ],
        };
      }
      const load = loads.get(path) ?? deferred<{ entries: Array<Record<string, unknown>> }>();
      loads.set(path, load);
      return load.promise;
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const navFirst = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-first') as HTMLButtonElement;
      const navSecond = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-second') as HTMLButtonElement;
      navFirst.click();
      await Promise.resolve();
      await Promise.resolve();
      navSecond.click();
      await Promise.resolve();
      await Promise.resolve();

      loads.get('/workspace/repo/first')?.resolve({ entries: [{ name: 'old.txt', path: '/workspace/repo/first/old.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' }] });
      await flush();
      loads.get('/workspace/repo/second')?.resolve({ entries: [{ name: 'latest.txt', path: '/workspace/repo/second/latest.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' }] });
      await flush();
      expect(host.textContent).toContain('files:files:/workspace/repo/second:');
      expect(host.textContent).not.toContain('old.txt');
    } finally {
      dispose();
    }
  });

  it('keeps a disappeared cached directory uncommitted until explicit parent recovery', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    let missingLoadCount = 0;
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              {
                name: missingLoadCount >= 2 ? 'renamed' : 'missing',
                path: missingLoadCount >= 2 ? '/workspace/repo/renamed' : '/workspace/repo/missing',
                isDirectory: true,
                size: 0,
                modifiedAt: 1,
                createdAt: 1,
                permissions: 'drwxr-xr-x',
              },
            ],
          };
        case '/workspace/repo/missing':
          missingLoadCount += 1;
          if (missingLoadCount === 1) {
            return {
              entries: [
                { name: 'nested.txt', path: '/workspace/repo/missing/nested.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
              ],
            };
          }
          throw new RpcError({ typeId: 1001, code: 404, message: 'not found' });
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const navMissingButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-missing') as HTMLButtonElement | undefined;
      const navRepoButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-nav-repo') as HTMLButtonElement | undefined;
      expect(navMissingButton).toBeTruthy();
      expect(navRepoButton).toBeTruthy();

      navMissingButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      navRepoButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      mockRpc.fs.list.mockClear();
      navMissingButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.fs.list.mock.calls.map((call) => call[0]?.path)).toEqual(['/workspace/repo/missing']);
      expect(host.querySelector('[data-testid="mock-content-unavailable"]')?.textContent).toBe('true');
      expect(notificationStore.error).toEqual([]);
      expect(widgetStateStore.values['widget-1'].lastPathByEnv).toEqual({ 'env-1': '/workspace/repo' });
      const openParent = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'Open parent folder')!;
      openParent.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(mockRpc.fs.list.mock.calls.map((call) => call[0]?.path)).toEqual([
        '/workspace/repo/missing',
        '/workspace/repo',
      ]);
      expect(host.textContent).toContain('files:files:/workspace/repo:');
      expect(widgetStateStore.updateCalls).toContainEqual({
        widgetId: 'widget-1',
        key: 'lastPathByEnv',
        value: { 'env-1': '/workspace/repo' },
      });
    } finally {
      dispose();
    }
  });

  it('keeps the deleted current directory stable until explicit parent recovery is ready', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/missing' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    let missingDeleted = false;
    let repoFallbackLoad = deferred<{ entries: Array<Record<string, unknown>> }>();
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          if (missingDeleted) {
            return repoFallbackLoad.promise;
          }
          return {
            entries: [
              { name: 'missing', path: '/workspace/repo/missing', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/missing':
          if (!missingDeleted) {
            return {
              entries: [
                { name: 'nested.txt', path: '/workspace/repo/missing/nested.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
              ],
            };
          }
          throw new RpcError({ typeId: 1001, code: 404, message: 'directory missing' });
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();

      const refreshButton = host.querySelector('button[aria-label="Refresh current directory"]') as HTMLButtonElement | null;
      expect(refreshButton).toBeTruthy();

      missingDeleted = true;
      refreshButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();

      expect(host.textContent).toContain('files:files:/workspace/repo/missing:312:0');
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).toContain('animate-spin');
      expect(workspaceLifecycleStore.filesUnmounts).toBe(0);

      await flush();
      expect(mockRpc.fs.list.mock.calls.map(([request]) => request.path)).toEqual(['/workspace/repo/missing']);
      expect(host.querySelector('[data-testid="mock-content-unavailable"]')?.textContent).toBe('true');
      const openParent = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'Open parent folder')!;
      openParent.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(host.textContent).toContain('files:files:/workspace/repo/missing:312:0');
      expect(workspaceLifecycleStore.filesUnmounts).toBe(0);
      repoFallbackLoad.resolve({
        entries: [
          { name: 'renamed', path: '/workspace/repo/renamed', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
        ],
      });
      await flush();
      await flush();

      expect(host.textContent).toContain('files:files:/workspace/repo:312:0');
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).not.toContain('animate-spin');
      expect(widgetStateStore.updateCalls).toContainEqual({
        widgetId: 'widget-1',
        key: 'lastPathByEnv',
        value: { 'env-1': '/workspace/repo' },
      });
    } finally {
      dispose();
    }
  });

  it('refreshes the current directory explicitly even when the path stays the same', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/src':
          return {
            entries: [
              { name: 'current.txt', path: '/workspace/repo/src/current.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
            ],
          };
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();

      const refreshButton = host.querySelector('button[aria-label="Refresh current directory"]') as HTMLButtonElement | null;
      expect(refreshButton).toBeTruthy();
      refreshButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.fs.list.mock.calls.map((call) => call[0]?.path)).toEqual(['/workspace/repo/src']);
    } finally {
      dispose();
    }
  });

  it('commits manual go-to-path navigation only after the requested directory is ready', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    workspacePathSubmitStore.nextPath = '/workspace/repo/src';

    const srcLoad = deferred<{ entries: Array<Record<string, unknown>> }>();
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/src':
          return srcLoad.promise;
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();

      const submitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-submit-path') as HTMLButtonElement | undefined;
      expect(submitButton).toBeTruthy();

      submitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();

      expect(host.textContent).toContain('files:files:/workspace/repo:312:0');
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).toContain('animate-spin');

      srcLoad.resolve({
        entries: [
          { name: 'fresh.txt', path: '/workspace/repo/src/fresh.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
        ],
      });
      await flush();
      await flush();

      expect(host.textContent).toContain('files:files:/workspace/repo/src:312:0');
      expect(host.querySelector('[aria-label="Refresh current directory"]')?.className).not.toContain('animate-spin');
    } finally {
      dispose();
    }
  });

  it('keeps the current directory stable when manual go-to-path targets an invalid directory', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    workspacePathSubmitStore.nextPath = '/workspace/repo/missing';

    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/missing':
          throw new RpcError({ typeId: 1001, code: 404, message: 'not found' });
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      widgetStateStore.updateCalls = [];

      const submitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-submit-path') as HTMLButtonElement | undefined;
      expect(submitButton).toBeTruthy();

      submitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.textContent).toContain('files:files:/workspace/repo:312:0');
      expect(notificationStore.info).toContainEqual({
        title: 'mock-path-submit',
        message: 'error:This folder no longer exists or its volume is not mounted.',
      });
      expect(widgetStateStore.updateCalls).not.toContainEqual({
        widgetId: 'widget-1',
        key: 'lastPathByEnv',
        value: { 'env-1': '/workspace/repo/missing' },
      });
    } finally {
      dispose();
    }
  });

  it('revalidates the current directory when manual go-to-path submits the current path again', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    workspacePathSubmitStore.nextPath = '/workspace/repo/src';

    mockRpc.fs.list.mockImplementation(async ({ path, showHidden: showHiddenArg }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/src':
          return {
            entries: [
              { name: showHiddenArg ? '.env' : 'current.txt', path: showHiddenArg ? '/workspace/repo/src/.env' : '/workspace/repo/src/current.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
            ],
          };
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();

      const submitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-submit-path') as HTMLButtonElement | undefined;
      expect(submitButton).toBeTruthy();

      submitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.fs.list.mock.calls.map((call) => call[0]?.path)).toEqual(['/workspace/repo/src']);
      expect(notificationStore.info).toContainEqual({
        title: 'mock-path-submit',
        message: 'refreshed:/workspace/repo/src',
      });
    } finally {
      dispose();
    }
  });

  it('enables hidden-file visibility after manual go-to-path opens a hidden directory successfully', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    workspacePathSubmitStore.nextPath = '/workspace/.config';

    mockRpc.fs.list.mockImplementation(async ({ path, showHidden: showHiddenArg }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: showHiddenArg
              ? [
                  { name: '.config', path: '/workspace/.config', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
                  { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
                ]
              : [
                  { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
                ],
          };
        case '/workspace/repo':
          return { entries: [] };
        case '/workspace/.config':
          return {
            entries: [
              { name: 'redeven', path: '/workspace/.config/redeven', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      widgetStateStore.updateCalls = [];
      mockRpc.fs.list.mockClear();

      const submitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-submit-path') as HTMLButtonElement | undefined;
      expect(submitButton).toBeTruthy();

      submitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(mockRpc.fs.list.mock.calls[0]?.[0]).toEqual({ path: '/workspace', showHidden: true });
      expect(host.textContent).toContain('files:files:/workspace/.config:312:0');
      expect(widgetStateStore.updateCalls).toContainEqual({
        widgetId: 'widget-1',
        key: 'showHiddenByEnv',
        value: { 'env-1': true },
      });
    } finally {
      dispose();
    }
  });

  it('restores page and widget sidebar widths from their own surfaces without cross-writing on mount', async () => {
    const pageHost = document.createElement('div');
    const widgetHost = document.createElement('div');
    document.body.append(pageHost, widgetHost);

    const disposePage = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser />
        </EnvContext.Provider>
      </LayoutProvider>
    ), pageHost);
    const disposeWidget = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), widgetHost);

    try {
      await flush();

      expect(pageHost.textContent).toContain('files:files:/workspace:268:0:page');
      expect(widgetHost.textContent).toContain('git:git:history:/workspace/repo/src:312');
      expect(widgetStateStore.updateCalls).toEqual([]);
      expect(persistStore.saveCalls).toEqual([]);
    } finally {
      disposeWidget();
      disposePage();
    }
  });

  it('persists widget sidebar width to widget-scoped persistence when the integrated browser is resized', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      widgetStateStore.updateCalls = [];
      persistStore.saveCalls = [];

      const resizeButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-resize-sidebar') as HTMLButtonElement | undefined;
      expect(resizeButton).toBeTruthy();

      resizeButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.textContent).toContain('git:git:history:/workspace/repo/src:336');
      expect(widgetStateStore.updateCalls).toContainEqual({
        widgetId: 'widget-1',
        key: 'browserSidebarWidth',
        value: 336,
      });
      expect(persistStore.saveCalls).toEqual([{
        key: 'redeven:remote-file-browser:page-sidebar-width:widget-1',
        value: 336,
      }]);
    } finally {
      dispose();
    }
  });

  it('persists page sidebar width only to the dedicated page storage key when resized', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      widgetStateStore.updateCalls = [];
      persistStore.saveCalls = [];

      const resizeButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-resize-sidebar') as HTMLButtonElement | undefined;
      expect(resizeButton).toBeTruthy();

      resizeButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.textContent).toContain('files:files:/workspace:292:0:page');
      expect(persistStore.saveCalls).toContainEqual({
        key: 'redeven:remote-file-browser:page-sidebar-width',
        value: 292,
      });
      expect(widgetStateStore.updateCalls).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('keeps the files workspace mounted after switching away so local state survives the round trip', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const filesWorkspace = host.querySelector('[data-testid="files-workspace"]') as HTMLDivElement | null;
      const stack = host.querySelector('[data-browser-mode-stack]') as HTMLDivElement | null;
      const filesPanel = filesWorkspace?.closest('[data-browser-mode-panel="files"]') as HTMLDivElement | null;
      expect(filesWorkspace).toBeTruthy();
      expect(stack?.getAttribute('data-active-mode')).toBe('files');
      expect(filesPanel?.getAttribute('data-state')).toBe('active');
      expect(filesPanel?.style.display).toBe('');
      expect(workspaceLifecycleStore.filesMounts).toBe(1);
      expect(workspaceLifecycleStore.filesUnmounts).toBe(0);

      const bumpButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-files-bump') as HTMLButtonElement | undefined;
      const toGitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-git') as HTMLButtonElement | undefined;
      expect(bumpButton).toBeTruthy();
      expect(toGitButton).toBeTruthy();

      bumpButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      toGitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      const gitWorkspace = host.querySelector('[data-testid="git-workspace"]') as HTMLDivElement | null;
      const gitPanel = gitWorkspace?.closest('[data-browser-mode-panel="git"]') as HTMLDivElement | null;
      expect(gitWorkspace).toBeTruthy();
      expect(workspaceLifecycleStore.filesUnmounts).toBe(0);
      expect(workspaceLifecycleStore.gitMounts).toBe(1);
      expect(stack?.getAttribute('data-active-mode')).toBe('git');
      expect(filesPanel?.getAttribute('data-state')).toBe('inactive');
      expect(filesPanel?.getAttribute('aria-hidden')).toBe('true');
      expect(filesPanel?.style.display).toBe('');
      expect(gitPanel?.getAttribute('data-state')).toBe('active');
      expect(gitPanel?.style.display).toBe('');
      expect(gitWorkspace?.textContent).toContain('git:git:changes:/workspace/repo/src:312');

      const toFilesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-files') as HTMLButtonElement | undefined;
      expect(toFilesButton).toBeTruthy();
      toFilesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(workspaceLifecycleStore.filesMounts).toBe(1);
      expect(workspaceLifecycleStore.filesUnmounts).toBe(0);
      expect(stack?.getAttribute('data-active-mode')).toBe('files');
      expect(filesPanel?.getAttribute('data-state')).toBe('active');
      expect(filesPanel?.style.display).toBe('');
      expect(filesWorkspace?.textContent).toContain('files:files:/workspace/repo/src:312:1');
    } finally {
      dispose();
    }
  });

  it('lazily mounts the Git shell on preview and keeps it mounted across mode switches', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.git.getRepoSummary.mockClear();
      mockRpc.git.listWorkspacePage.mockClear();
      notificationStore.warning = [];

      const previewButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-preview-git') as HTMLButtonElement | undefined;
      expect(previewButton).toBeTruthy();
      const prewarmedGitWorkspace = host.querySelector('[data-testid="git-workspace"]') as HTMLDivElement | null;
      expect(prewarmedGitWorkspace).toBeNull();
      expect(workspaceLifecycleStore.gitMounts).toBe(0);
      expect(workspaceLifecycleStore.gitUnmounts).toBe(0);
      expect(mockRpc.git.getRepoSummary).not.toHaveBeenCalled();
      expect(mockRpc.git.listWorkspacePage).not.toHaveBeenCalled();

      previewButton!.dispatchEvent(new FocusEvent('focus'));
      await flush();

      expect(host.querySelector('[data-browser-mode-stack]')?.getAttribute('data-active-mode')).toBe('files');
      const gitWorkspace = host.querySelector('[data-testid="git-workspace"]') as HTMLDivElement | null;
      const gitPanel = gitWorkspace?.closest('[data-browser-mode-panel="git"]') as HTMLDivElement | null;
      expect(gitWorkspace?.textContent).toContain('git:files:changes:/workspace/repo/src:312');
      expect(gitPanel?.getAttribute('data-state')).toBe('inactive');
      expect(gitPanel?.getAttribute('aria-hidden')).toBe('true');
      expect(gitPanel?.style.display).toBe('');
      expect(workspaceLifecycleStore.gitMounts).toBe(1);
      expect(workspaceLifecycleStore.gitUnmounts).toBe(0);
      expect(mockRpc.git.getRepoSummary).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.getRepoSummary).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo' });
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        section: 'changes',
        directoryPath: undefined,
        offset: 0,
        limit: 200,
      });
      expect(notificationStore.warning).toEqual([]);

      const toGitButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-git') as HTMLButtonElement | undefined;
      expect(toGitButton).toBeTruthy();
      toGitButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[data-browser-mode-stack]')?.getAttribute('data-active-mode')).toBe('git');
      expect(gitPanel?.getAttribute('data-state')).toBe('active');
      expect(gitPanel?.getAttribute('aria-hidden')).toBeNull();
      expect(workspaceLifecycleStore.gitMounts).toBe(1);
      expect(workspaceLifecycleStore.gitUnmounts).toBe(0);
      expect(gitWorkspace?.textContent).toContain('git:git:changes:/workspace/repo/src:312');
    } finally {
      dispose();
    }
  });

  it('does not prewarm Git data or warn when Git mode is unavailable', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.git.resolveRepo.mockResolvedValueOnce({
      available: false,
      gitAvailable: true,
      unavailableReason: 'Current path is not inside a Git repository.',
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.git.getRepoSummary.mockClear();
      mockRpc.git.listWorkspacePage.mockClear();
      notificationStore.warning = [];

      const previewButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-preview-git') as HTMLButtonElement | undefined;
      expect(previewButton).toBeTruthy();
      previewButton!.dispatchEvent(new FocusEvent('focus'));
      await flush();

      expect(host.querySelector('[data-browser-mode-stack]')?.getAttribute('data-active-mode')).toBe('files');
      const gitWorkspace = host.querySelector('[data-testid="git-workspace"]') as HTMLDivElement | null;
      expect(gitWorkspace).toBeNull();
      expect(workspaceLifecycleStore.gitMounts).toBe(0);
      expect(workspaceLifecycleStore.gitUnmounts).toBe(0);
      expect(mockRpc.git.getRepoSummary).not.toHaveBeenCalled();
      expect(mockRpc.git.listWorkspacePage).not.toHaveBeenCalled();
      expect(notificationStore.warning).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('owns the initial branches request when Git branches activates', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'branches' },
    };

    let resolveBranches: ((value: Awaited<ReturnType<typeof mockRpc.git.listBranches>>) => void) | undefined;
    mockRpc.git.listBranches.mockImplementationOnce(() => new Promise((resolve) => {
      resolveBranches = resolve;
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(mockRpc.git.listBranches).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.listBranches).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo' });

      resolveBranches?.({
        repoRootPath: '/workspace/repo',
        currentRef: 'main',
        local: [{ name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true }],
        remote: [],
      });
      await flush();
      expect(mockRpc.git.listBranches).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
  });

  it('refetches the same branch history when returning from status to history', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'branches' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.git.listCommits.mockClear();

      const toHistoryButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-branch-history') as HTMLButtonElement | undefined;
      const toStatusButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-branch-status') as HTMLButtonElement | undefined;
      expect(toHistoryButton).toBeTruthy();
      expect(toStatusButton).toBeTruthy();

      toHistoryButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.listCommits).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.listCommits).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        ref: 'main',
        offset: 0,
        limit: 50,
      });

      toStatusButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      toHistoryButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.listCommits).toHaveBeenCalledTimes(2);
    } finally {
      dispose();
    }
  });

  it('refetches graph commits when returning from changes to the same graph view', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'history' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.git.listCommits.mockClear();

      const toChangesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-changes') as HTMLButtonElement | undefined;
      const toHistoryButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-history') as HTMLButtonElement | undefined;
      expect(toChangesButton).toBeTruthy();
      expect(toHistoryButton).toBeTruthy();

      toChangesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      toHistoryButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.listCommits).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.listCommits).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        ref: undefined,
        offset: 0,
        limit: 50,
      });
    } finally {
      dispose();
    }
  });

  it('keeps branch history loading local to the panel instead of sending a shell blocking message', async () => {
    widgetStateStore.values['widget-1'] = {
      browserSidebarWidth: 312,
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'branches' },
    };

    let resolveCommits: ((value: Awaited<ReturnType<typeof mockRpc.git.listCommits>>) => void) | undefined;
    mockRpc.git.listCommits.mockImplementationOnce(() => new Promise((resolve) => {
      resolveCommits = resolve;
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const toHistoryButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-branch-history') as HTMLButtonElement | undefined;
      expect(toHistoryButton).toBeTruthy();

      toHistoryButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.textContent).toContain('branch-subview:history');
      expect(host.textContent).toContain('shell-loading:');
      expect(host.textContent).not.toContain('Loading commit history...');
      expect(gitWorkspaceRenderStore.snapshots.some((item) => (
        item.subview === 'branches'
        && item.selectedBranchSubview === 'history'
        && item.listLoading
        && item.shellLoadingMessage === ''
      ))).toBe(true);
    } finally {
      resolveCommits?.({
        repoRootPath: '/workspace/repo',
        commits: [{ hash: 'abc1234', shortHash: 'abc1234', parents: [], subject: 'Initial commit' }],
        hasMore: false,
        nextOffset: 0,
      });
      dispose();
    }
  });

  it('reloads stash detail exactly once after refreshing the same selected stash', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.git.listStashes.mockClear();
      mockRpc.git.getStashDetail.mockClear();
      gitStashWindowRenderStore.snapshots = [];

      const openStashButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-stash') as HTMLButtonElement | undefined;
      expect(openStashButton).toBeTruthy();

      openStashButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.tab === 'stashes')).toBe(true);
      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.selectedStashId === 'stash-1')).toBe(true);
      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.stashDetailId === 'stash-1')).toBe(true);
      expect(mockRpc.git.listStashes).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.getStashDetail).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.getStashDetail).toHaveBeenNthCalledWith(1, {
        repoRootPath: '/workspace/repo',
        id: 'stash-1',
      });

      expect(gitStashWindowRenderStore.onRefreshStashes).toBeTruthy();
      gitStashWindowRenderStore.onRefreshStashes?.();
      await flush();
      await flush();

      expect(mockRpc.git.listStashes).toHaveBeenCalledTimes(2);
      expect(mockRpc.git.getStashDetail).toHaveBeenCalledTimes(2);
      expect(mockRpc.git.getStashDetail).toHaveBeenNthCalledWith(2, {
        repoRootPath: '/workspace/repo',
        id: 'stash-1',
      });
      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.tab === 'stashes' && item.stashDetailLoading)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('rebuilds the delete confirmation after a stale stash drop plan', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.git.previewDropStash.mockReset();
    mockRpc.git.previewDropStash
      .mockResolvedValueOnce({
        repoRootPath: '/workspace/repo',
        headRef: 'main',
        headCommit: 'abc1234',
        planFingerprint: 'stash-drop-plan-1',
        stash: {
          id: 'stash-1',
          ref: 'stash@{0}',
          message: 'WIP demo stash',
        },
      })
      .mockResolvedValueOnce({
        repoRootPath: '/workspace/repo',
        headRef: 'main',
        headCommit: 'def5678',
        planFingerprint: 'stash-drop-plan-2',
        stash: {
          id: 'stash-1',
          ref: 'stash@{0}',
          message: 'WIP demo stash',
        },
      });
    mockRpc.git.dropStash.mockRejectedValueOnce(new RpcError({
      typeId: 1127,
      code: 409,
      message: 'stash drop plan is stale; review the stash again',
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const openStashButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-stash') as HTMLButtonElement | undefined;
      expect(openStashButton).toBeTruthy();
      openStashButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();
      await flush();

      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.tab === 'stashes')).toBe(true);
      expect(gitStashWindowRenderStore.onRequestDrop).toBeTruthy();
      gitStashWindowRenderStore.onRequestDrop?.('stash-1');
      await flush();
      await flush();

      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.reviewKind === 'drop')).toBe(true);
      mockRpc.git.getRepoSummary.mockResolvedValue({
        repoRootPath: '/workspace/repo',
        headRef: 'main',
        headCommit: 'def5678',
        workspaceSummary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
      });

      expect(gitStashWindowRenderStore.onConfirmReview).toBeTruthy();
      gitStashWindowRenderStore.onConfirmReview?.();
      await flush();
      await flush();
      await flush();

      expect(mockRpc.git.dropStash).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.previewDropStash).toHaveBeenCalledTimes(2);
      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.reviewKind === 'drop')).toBe(true);
      await vi.waitFor(() => {
        expect(notificationStore.info).toContainEqual({
          title: 'Delete confirmation refreshed',
          message: 'Repository state changed. Confirm deletion again.',
        });
      });
      expect(notificationStore.error.some((item) => item.title === 'Delete stash failed')).toBe(false);
    } finally {
      dispose();
    }
  });

  it('refreshes the stash list and clears the delete confirmation when the stash is already gone', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.git.previewDropStash.mockResolvedValueOnce({
      repoRootPath: '/workspace/repo',
      headRef: 'main',
      headCommit: 'abc1234',
      planFingerprint: 'stash-drop-plan-1',
      stash: {
        id: 'stash-1',
        ref: 'stash@{0}',
        message: 'WIP demo stash',
      },
    });
    mockRpc.git.dropStash.mockRejectedValueOnce(new RpcError({
      typeId: 1127,
      code: 404,
      message: 'stash not found',
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const openStashButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-stash') as HTMLButtonElement | undefined;
      expect(openStashButton).toBeTruthy();
      openStashButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();
      await flush();

      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.tab === 'stashes')).toBe(true);
      expect(gitStashWindowRenderStore.onRequestDrop).toBeTruthy();
      gitStashWindowRenderStore.onRequestDrop?.('stash-1');
      await flush();
      await flush();
      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.reviewKind === 'drop')).toBe(true);
      mockRpc.git.listStashes.mockResolvedValueOnce({
        repoRootPath: '/workspace/repo',
        stashes: [],
      });

      expect(gitStashWindowRenderStore.onConfirmReview).toBeTruthy();
      gitStashWindowRenderStore.onConfirmReview?.();
      await flush();
      await flush();

      expect(notificationStore.info).toContainEqual({
        title: 'Stash no longer available',
        message: 'The selected stash no longer exists. The stash list was refreshed.',
      });
      expect(notificationStore.error.some((item) => item.title === 'Delete stash failed')).toBe(false);
      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open && item.stashCount === 0 && item.selectedStashId === '')).toBe(true);
    } finally {
      dispose();
    }
  });

  it('routes Git helper actions through the host integrations', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const askFlowerButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-git-ask-flower') as HTMLButtonElement | undefined;
      const openTerminalButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-git-open-terminal') as HTMLButtonElement | undefined;
      const browseFilesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-git-browse-files') as HTMLButtonElement | undefined;

      expect(askFlowerButton).toBeTruthy();
      expect(openTerminalButton).toBeTruthy();
      expect(browseFilesButton).toBeTruthy();

      askFlowerButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      openTerminalButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      browseFilesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(envActionSpies.openFlowerTurnLauncher).toHaveBeenCalledTimes(1);
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[0]).toMatchObject({
        source_surface: 'git_browser',
        suggested_working_dir: '/workspace/repo',
        context_items: [
          {
            kind: 'text_snapshot',
            title: 'Workspace changes',
            detail: 'main · Changes',
          },
        ],
      });
      const intent = envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[0];
      expect(intent?.context_items?.[0]?.content ?? '').toContain('Context: Git workspace changes');
      expect(envActionSpies.openTerminalInDirectory).toHaveBeenCalledWith('/workspace/repo', { preferredName: 'repo' });
      expect(envActionSpies.openFileBrowserAtPath).toHaveBeenCalledWith('/workspace/repo', {
        homePath: '/workspace',
        title: 'Repo',
      });
    } finally {
      dispose();
    }
  });

  it('retains the invocation anchor while enriching commit Ask Flower requests', async () => {
    const detail = {
      repoRootPath: '/workspace/repo',
      commit: {
        hash: 'abc1234',
        shortHash: 'abc1234',
        parents: [],
        subject: 'Detailed commit',
        body: 'Detailed body',
      },
      files: [{ changeType: 'modified', path: 'src/detail.ts' }],
    };
    const pending = deferred<typeof detail>();
    mockRpc.git.getCommitDetail.mockReturnValueOnce(pending.promise);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      envActionSpies.openFlowerTurnLauncher.mockClear();
      const button = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-git-ask-commit') as HTMLButtonElement | undefined;
      expect(button).toBeTruthy();
      button!.click();
      await flush();
      expect(envActionSpies.openFlowerTurnLauncher).not.toHaveBeenCalled();
      const unrelated = document.createElement('button');
      host.append(unrelated);
      unrelated.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 30, clientY: 45 }));
      unrelated.focus();
      pending.resolve(detail);
      await flush();
      expect(mockRpc.git.getCommitDetail).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo', commit: 'abc1234' });
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[1]).toEqual({ x: 910, y: 670 });
      expect(envActionSpies.openFlowerTurnLauncher).toHaveBeenCalledTimes(1);
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[0]?.context_items?.[0]?.content).toContain('src/detail.ts');
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[0]?.context_items?.[0]?.content).toContain('Detailed body');
    } finally {
      dispose();
    }
  });

  it('cancels stale commit Ask Flower detail requests when Git mode changes', async () => {
    const pending = deferred<{ repoRootPath: string; commit: { hash: string; shortHash: string; parents: string[]; subject: string }; files: Array<{ changeType: string; path: string }> }>();
    mockRpc.git.getCommitDetail.mockReturnValueOnce(pending.promise);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      envActionSpies.openFlowerTurnLauncher.mockClear();
      const ask = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-git-ask-commit') as HTMLButtonElement | undefined;
      const files = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-files') as HTMLButtonElement | undefined;
      expect(ask).toBeTruthy();
      expect(files).toBeTruthy();
      ask!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      files!.click();
      await flush();
      pending.resolve({
        repoRootPath: '/workspace/repo',
        commit: { hash: 'abc1234', shortHash: 'abc1234', parents: [], subject: 'Late detail' },
        files: [{ changeType: 'modified', path: 'src/late.ts' }],
      });
      await flush();
      expect(envActionSpies.openFlowerTurnLauncher).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('reports commit Ask Flower detail failures without launching Flower', async () => {
    mockRpc.git.getCommitDetail.mockRejectedValueOnce(new Error('commit detail unavailable'));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      envActionSpies.openFlowerTurnLauncher.mockClear();
      notificationStore.error = [];
      const ask = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-git-ask-commit') as HTMLButtonElement | undefined;
      ask!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(envActionSpies.openFlowerTurnLauncher).not.toHaveBeenCalled();
      expect(notificationStore.error.some((item) => item.message === 'Failed to build Git context.')).toBe(true);
      expect(notificationStore.error.some((item) => item.message === 'commit detail unavailable')).toBe(false);
    } finally {
      dispose();
    }
  });

  it('enriches stash Ask Flower requests and cancels them when the stash window closes', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const open = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-stash') as HTMLButtonElement | undefined;
      open!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();
      expect(gitStashWindowRenderStore.snapshots.some((item) => item.open)).toBe(true);
      envActionSpies.openFlowerTurnLauncher.mockClear();
      mockRpc.git.getStashDetail.mockResolvedValueOnce({
        repoRootPath: '/workspace/repo',
        stash: {
          id: 'stash-1',
          ref: 'stash@{0}',
          message: 'Enriched stash',
          files: [{ changeType: 'renamed', oldPath: 'src/old.ts', newPath: 'src/new.ts' }],
        },
      });
      expect(gitStashWindowRenderStore.onAskFlower).toBeTruthy();
      gitStashWindowRenderStore.onAskFlower?.({
        kind: 'stash',
        repoRootPath: '/workspace/repo',
        stash: { id: 'stash-1', ref: 'stash@{0}' },
      });
      await flush();
      expect(envActionSpies.openFlowerTurnLauncher).toHaveBeenCalledTimes(1);
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[0]?.context_items?.[0]?.content).toContain('src/new.ts');

      const pending = deferred<{ repoRootPath: string; stash: { id: string; ref: string; files: Array<{ changeType: string; path: string }> } }>();
      mockRpc.git.getStashDetail.mockReturnValueOnce(pending.promise);
      envActionSpies.openFlowerTurnLauncher.mockClear();
      gitStashWindowRenderStore.onAskFlower?.({
        kind: 'stash',
        repoRootPath: '/workspace/repo',
        stash: { id: 'stash-1', ref: 'stash@{0}' },
      });
      await flush();
      const close = document.querySelector<HTMLButtonElement>('[data-testid="mock-stash-close"]') ?? undefined;
      expect(close).toBeTruthy();
      close!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      pending.resolve({
        repoRootPath: '/workspace/repo',
        stash: { id: 'stash-1', ref: 'stash@{0}', files: [{ changeType: 'modified', path: 'src/late.ts' }] },
      });
      await flush();
      expect(envActionSpies.openFlowerTurnLauncher).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('keeps stash apply and drop review callbacks bound to the stable stash id', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const open = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-stash') as HTMLButtonElement | undefined;
      expect(open).toBeTruthy();
      open!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(gitStashWindowRenderStore.onRequestApply).toBeTruthy();
      gitStashWindowRenderStore.onRequestApply?.('stash-1', false);
      await flush();
      expect(mockRpc.git.previewApplyStash).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo', id: 'stash-1', removeAfterApply: false });
      gitStashWindowRenderStore.onRequestDrop?.('stash-1');
      await flush();
      expect(mockRpc.git.previewDropStash).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo', id: 'stash-1' });
    } finally {
      dispose();
    }
  });

  it('uses create_new when Git browse-files handoff runs inside workbench mode', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext({ viewMode: 'workbench' })}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const browseFilesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-git-browse-files') as HTMLButtonElement | undefined;
      expect(browseFilesButton).toBeTruthy();

      browseFilesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(envActionSpies.openFileBrowserAtPath).toHaveBeenCalledWith('/workspace/repo', {
        homePath: '/workspace',
        title: 'Repo',
        openStrategy: 'create_new',
      });
    } finally {
      dispose();
    }
  });

  it('falls back to the nearest visible ancestor when hidden files are disabled from a hidden path', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/src/.cache/config' },
      showHiddenByEnv: { 'env-1': true },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.fs.list.mockClear();
      widgetStateStore.updateCalls = [];

      const moreButton = document.body.querySelector('button[aria-label="More file browser options"]') as HTMLButtonElement | null;
      expect(moreButton).toBeTruthy();
      moreButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      const showHiddenItem = Array.from(document.body.querySelectorAll('button')).find((node) => node.textContent?.includes('Show hidden files')) as HTMLButtonElement | undefined;
      expect(showHiddenItem).toBeTruthy();
      showHiddenItem!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(mockRpc.fs.list).toHaveBeenLastCalledWith({ path: '/workspace/src', showHidden: false }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(host.textContent).toContain('files:files:/workspace/src:240:0');
      expect(widgetStateStore.updateCalls).toContainEqual({
        widgetId: 'widget-1',
        key: 'showHiddenByEnv',
        value: { 'env-1': false },
      });
      expect(widgetStateStore.updateCalls).toContainEqual({
        widgetId: 'widget-1',
        key: 'lastPathByEnv',
        value: { 'env-1': '/workspace/src' },
      });
    } finally {
      dispose();
    }
  });

  it('routes the More menu go-to-path action into the workspace path editor request key', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      showHiddenByEnv: { 'env-1': false },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      const requestKeyBefore = host.querySelector('[data-testid="mock-path-edit-request-key"]') as HTMLElement | null;
      expect(requestKeyBefore?.textContent).toBe('0');

      const moreButton = document.body.querySelector('button[aria-label="More file browser options"]') as HTMLButtonElement | null;
      expect(moreButton).toBeTruthy();
      moreButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      const goToPathItem = Array.from(document.body.querySelectorAll('button')).find((node) => node.textContent?.includes('Go to path')) as HTMLButtonElement | undefined;
      expect(goToPathItem).toBeTruthy();
      goToPathItem!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      const requestKeyAfter = host.querySelector('[data-testid="mock-path-edit-request-key"]') as HTMLElement | null;
      expect(requestKeyAfter?.textContent).toBe('1');
    } finally {
      dispose();
    }
  });

  it('copies the selected file name from the file browser context menu', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    clipboardStore.writeText.mockResolvedValue(undefined);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const copyNameButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-copy-name') as HTMLButtonElement | undefined;
      expect(copyNameButton).toBeTruthy();

      copyNameButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(clipboardStore.writeText).toHaveBeenCalledWith('.env');
      expect(notificationStore.success).toContainEqual({ title: 'Copied', message: '".env" copied to clipboard.' });
    } finally {
      dispose();
    }
  });

  it('copies the selected absolute path from the file browser context menu', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    clipboardStore.writeText.mockResolvedValue(undefined);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const copyPathButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-copy-path') as HTMLButtonElement | undefined;
      expect(copyPathButton).toBeTruthy();

      copyPathButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(clipboardStore.writeText).toHaveBeenCalledWith('/workspace/repo/src/.env');
      expect(notificationStore.success).toContainEqual({ title: 'Copied', message: '"/workspace/repo/src/.env" copied to clipboard.' });
    } finally {
      dispose();
    }
  });

  it('copies every selected absolute path from the multi-select context menu', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    clipboardStore.writeText.mockResolvedValue(undefined);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const copyPathButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-copy-path-multi') as HTMLButtonElement | undefined;
      expect(copyPathButton).toBeTruthy();

      copyPathButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(clipboardStore.writeText).toHaveBeenCalledWith('/workspace/repo/src\n/workspace/repo/src/.env');
      expect(notificationStore.success).toContainEqual({ title: 'Copied', message: '2 paths copied to clipboard.' });
    } finally {
      dispose();
    }
  });

  it('enqueues file downloads from single-file and multi-file context menus', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const singleDownloadButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-download-file') as HTMLButtonElement | undefined;
      const multiDownloadButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-download-multi-file') as HTMLButtonElement | undefined;
      expect(singleDownloadButton).toBeTruthy();
      expect(multiDownloadButton).toBeTruthy();

      singleDownloadButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      multiDownloadButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(downloadManagerStore.enqueue).toHaveBeenCalledTimes(3);
      expect(downloadManagerStore.enqueue).toHaveBeenNthCalledWith(1, expect.objectContaining({
        origin: 'file_browser_context_menu',
        source: expect.objectContaining({
          kind: 'runtime_file',
          path: '/workspace/repo/src/.env',
          name: '.env',
        }),
      }));
      expect(downloadManagerStore.enqueue).toHaveBeenNthCalledWith(3, expect.objectContaining({
        source: expect.objectContaining({
          path: '/workspace/repo/src/app.log',
          size: 512,
        }),
      }));
    } finally {
      dispose();
    }
  });

  it('routes multi-select Ask Flower through the entire current selection', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const askFlowerButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-ask-flower-multi') as HTMLButtonElement | undefined;
      expect(askFlowerButton).toBeTruthy();

      askFlowerButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(envActionSpies.openFlowerTurnLauncher).toHaveBeenCalledTimes(1);
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[1]).toEqual({ x: 48, y: 56 });
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[0]).toMatchObject({
        source_surface: 'file_browser',
        suggested_working_dir: '/workspace/repo/src',
        context_items: [
          {
            kind: 'file_path',
            path: '/workspace/repo/src',
            is_directory: true,
          },
          {
            kind: 'file_path',
            path: '/workspace/repo/src/.env',
            is_directory: false,
          },
        ],
      });
    } finally {
      dispose();
    }
  });

  it('shows directory helper menus with New submenus and dispatches terminal requests for both folder and background contexts', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      expect(host.querySelector('[data-testid="mock-folder-menu-order"]')?.textContent).toBe(
        'ask-flower,open-in-terminal,new[new-file|new-folder],separator:new,duplicate,copy-name,copy-path,rename,delete',
      );
      expect(host.querySelector('[data-testid="mock-background-menu-order"]')?.textContent).toBe(
        'ask-flower,open-in-terminal,new[new-file|new-folder]',
      );
      expect(host.querySelector('[data-testid="mock-folder-new-has-icon"]')?.textContent).toBe('yes');
      expect(host.querySelector('[data-testid="mock-background-new-has-icon"]')?.textContent).toBe('yes');
      expect(host.querySelector('[data-testid="mock-file-menu-order"]')?.textContent).toBe(
        'ask-flower,download,separator:download,duplicate,copy-name,copy-path,rename,delete',
      );
      expect(host.querySelector('[data-testid="mock-multi-menu-order"]')?.textContent).toBe(
        'ask-flower,separator:ask-flower,duplicate,copy-name,copy-path,delete',
      );
      expect(host.querySelector('[data-testid="mock-multi-file-menu-order"]')?.textContent).toBe(
        'ask-flower,download,separator:download,duplicate,copy-name,copy-path,delete',
      );

      const folderButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-terminal-folder') as HTMLButtonElement | undefined;
      const backgroundButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-terminal-background') as HTMLButtonElement | undefined;
      const fileButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-terminal-file') as HTMLButtonElement | undefined;
      const multiButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-terminal-multi') as HTMLButtonElement | undefined;

      expect(folderButton).toBeTruthy();
      expect(backgroundButton).toBeTruthy();
      expect(fileButton).toBeUndefined();
      expect(multiButton).toBeUndefined();

      folderButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      backgroundButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(envActionSpies.openTerminalInDirectory).toHaveBeenNthCalledWith(1, '/workspace/repo/src', {
        preferredName: 'src',
        workbenchAnchor: { clientX: 24, clientY: 32 },
      });
      expect(envActionSpies.openTerminalInDirectory).toHaveBeenNthCalledWith(2, '/workspace/repo/src', {
        preferredName: 'src',
        workbenchAnchor: { clientX: 16, clientY: 24 },
      });
    } finally {
      dispose();
    }
  });

  it('opens archives in extraction, keeps regular preview behavior, and refreshes the extracted result', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      const folder = (name: string, entryPath: string) => ({
        name,
        path: entryPath,
        isDirectory: true,
        entryType: 'folder',
        resolvedType: 'folder',
        size: 0,
        modifiedAt: 0,
        createdAt: 0,
      });
      if (path === '/workspace') return { entries: [folder('repo', '/workspace/repo')] };
      if (path === '/workspace/repo') return { entries: [folder('src', '/workspace/repo/src')] };
      if (path === '/workspace/repo/src') {
        return {
          entries: [{
            name: 'bundle.zip',
            path: '/workspace/repo/src/bundle.zip',
            isDirectory: false,
            entryType: 'file',
            resolvedType: 'file',
            size: 1024,
            modifiedAt: 0,
            createdAt: 0,
          }],
        };
      }
      return { entries: [] };
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(host.querySelector('[data-testid="mock-archive-menu-order"]')?.textContent).toBe(
        'ask-flower,extract-archive,download,separator:download,duplicate,copy-name,copy-path,rename,delete',
      );
      expect(host.querySelector('[data-testid="mock-multi-file-menu-order"]')?.textContent).not.toContain('extract-archive');

      Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'mock-open-regular-file')!.click();
      expect(filePreviewStore.openPreview).toHaveBeenCalledWith(expect.objectContaining({ name: '.env' }));

      Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'mock-open-archive-file')!.click();
      await flush();
      expect(filePreviewStore.openPreview).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="mock-archive-extraction-dialog"]')?.textContent).toContain('bundle.zip:zip');
      expect(archiveExtractionRenderStore.snapshots.at(-1)).toMatchObject({
        open: true,
        sourcePath: '/workspace/repo/src/bundle.zip',
        format: 'zip',
        kind: 'archive',
      });

      Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'mock-close-archive-extraction')!.click();
      Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'mock-extract-archive-menu')!.click();
      await flush();
      const listCallsBeforeExtraction = mockRpc.fs.list.mock.calls.length;
      Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'mock-submit-archive-extraction')!.click();
      await flush();
      await flush();

      expect(mockRpc.fs.extract).toHaveBeenCalledWith({
        sourcePath: '/workspace/repo/src/bundle.zip',
        destinationParentPath: '/workspace/repo/src',
        destinationName: 'bundle',
      }, { signal: expect.any(AbortSignal) });
      expect(mockRpc.fs.list.mock.calls.length).toBeGreaterThan(listCallsBeforeExtraction);
      expect(host.querySelector('[data-testid="mock-reveal-target-path"]')?.textContent).toBe('/workspace/repo/src/bundle');
      expect(host.querySelector('[data-testid="mock-reveal-request-id"]')?.textContent).toMatch(/^entry-reveal-\d+$/);
      expect(notificationStore.success.at(-1)).toEqual({
        title: 'Archive Extracted',
        message: 'Extracted to "bundle".',
      });
    } finally {
      dispose();
    }
  });

  it('keeps the workbench file browser context menu to a single terminal action', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext({ viewMode: 'workbench' })}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      expect(host.querySelector('[data-testid="mock-folder-menu-order"]')?.textContent).toBe(
        'ask-flower,open-in-terminal,new[new-file|new-folder],separator:new,duplicate,copy-name,copy-path,rename,delete',
      );
      expect(host.querySelector('[data-testid="mock-background-menu-order"]')?.textContent).toBe(
        'ask-flower,open-in-terminal,new[new-file|new-folder]',
      );
    } finally {
      dispose();
    }
  });

  it('routes background Ask Flower through the current directory context', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const askFlowerButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-ask-flower-background') as HTMLButtonElement | undefined;
      expect(askFlowerButton).toBeTruthy();

      askFlowerButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(envActionSpies.openFlowerTurnLauncher).toHaveBeenCalledTimes(1);
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[1]).toEqual({ x: 16, y: 24 });
      expect(envActionSpies.openFlowerTurnLauncher.mock.calls[0]?.[0]).toMatchObject({
        source_surface: 'file_browser',
        suggested_working_dir: '/workspace/repo/src',
        context_items: [
          {
            kind: 'file_path',
            path: '/workspace/repo/src',
            is_directory: true,
          },
        ],
      });
    } finally {
      dispose();
    }
  });

  it('creates a file from the background New submenu, issues a reveal request, and clears it after consume', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/src':
          return {
            entries: [
              { name: 'current.txt', path: '/workspace/repo/src/current.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
            ],
          };
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const createButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-create-file-from-background') as HTMLButtonElement | undefined;
      expect(createButton).toBeTruthy();
      inputDialogStore.pendingConfirmValue = 'fresh.txt';

      createButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(mockRpc.fs.writeFile).toHaveBeenCalledWith({
        path: '/workspace/repo/src/fresh.txt',
        content: '',
        createDirs: false,
      });
      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).toContain('/workspace/repo/src/fresh.txt');
      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/workspace/repo/src');
      expect(host.querySelector('[data-testid="mock-reveal-parent-path"]')?.textContent).toBe('/workspace/repo/src');
      expect(host.querySelector('[data-testid="mock-reveal-target-path"]')?.textContent).toBe('/workspace/repo/src/fresh.txt');
      expect(host.querySelector('[data-testid="mock-reveal-request-id"]')?.textContent).toMatch(/^entry-reveal-\d+$/);
      expect(notificationStore.success).toContainEqual({ title: 'Created', message: '"fresh.txt" created.' });

      const consumeRevealButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-consume-reveal') as HTMLButtonElement | undefined;
      expect(consumeRevealButton).toBeTruthy();
      consumeRevealButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[data-testid="mock-reveal-request"]')?.textContent).toBe('');
    } finally {
      dispose();
    }
  });

  it('creates a folder from the directory New submenu, navigates into the target parent, and keeps the reveal request until consumed', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    mockRpc.fs.list.mockImplementation(async ({ path }) => {
      switch (path) {
        case '/workspace':
          return {
            entries: [
              { name: 'repo', path: '/workspace/repo', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo':
          return {
            entries: [
              { name: 'src', path: '/workspace/repo/src', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' },
            ],
          };
        case '/workspace/repo/src':
          return {
            entries: [
              { name: 'current.txt', path: '/workspace/repo/src/current.txt', isDirectory: false, size: 1, modifiedAt: 1, createdAt: 1, permissions: '-rw-r--r--' },
              ...(mockRpc.fs.mkdir.mock.calls.some(([request]) => request?.path === '/workspace/repo/src/components')
                ? [{ name: 'components', path: '/workspace/repo/src/components', isDirectory: true, size: 0, modifiedAt: 1, createdAt: 1, permissions: 'drwxr-xr-x' }]
                : []),
            ],
          };
        default:
          return { entries: [] };
      }
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const createButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-create-folder-from-folder') as HTMLButtonElement | undefined;
      expect(createButton).toBeTruthy();
      inputDialogStore.pendingConfirmValue = 'components';

      createButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();
      await flush();

      expect(mockRpc.fs.mkdir).toHaveBeenCalledWith({
        path: '/workspace/repo/src/components',
        createParents: false,
      });
      expect(mockRpc.fs.list).toHaveBeenCalledWith({ path: '/workspace/repo/src', showHidden: false }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(host.querySelector('[data-testid="mock-files-tree"]')?.textContent).toContain('/workspace/repo/src/components');
      expect(host.querySelector('[data-testid="mock-current-path"]')?.textContent).toBe('/workspace/repo/src');
      expect(host.querySelector('[data-testid="mock-reveal-parent-path"]')?.textContent).toBe('/workspace/repo/src');
      expect(host.querySelector('[data-testid="mock-reveal-target-path"]')?.textContent).toBe('/workspace/repo/src/components');
      expect(host.querySelector('[data-testid="mock-reveal-request-id"]')?.textContent).toMatch(/^entry-reveal-\d+$/);
      expect(notificationStore.success).toContainEqual({ title: 'Created', message: '"components" created.' });

      const consumeRevealButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-consume-reveal') as HTMLButtonElement | undefined;
      expect(consumeRevealButton).toBeTruthy();
      consumeRevealButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(host.querySelector('[data-testid="mock-reveal-request"]')?.textContent).toBe('');
    } finally {
      dispose();
    }
  });

  it('hides Open in Terminal when write permission is unavailable', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext({ canWrite: false, canExecute: true })}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      expect(host.querySelector('[data-testid="mock-folder-menu-order"]')?.textContent).toBe(
        'ask-flower,new[new-file|new-folder],separator:new,duplicate,copy-name,copy-path,rename,delete',
      );
      expect(host.querySelector('[data-testid="mock-background-menu-order"]')?.textContent).toBe(
        'ask-flower,new[new-file|new-folder]',
      );
      expect(host.querySelector('[data-testid="mock-archive-menu-order"]')?.textContent).not.toContain('extract-archive');
      const folderButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-terminal-folder') as HTMLButtonElement | undefined;
      const backgroundButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-open-terminal-background') as HTMLButtonElement | undefined;
      expect(folderButton).toBeUndefined();
      expect(backgroundButton).toBeUndefined();
    } finally {
      dispose();
    }
  });

  it('enables page-level type-to-filter routing only for the dedicated browser page', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(host.textContent).toContain(':page');
    } finally {
      dispose();
    }
  });

  it('does not close the preview while the initial env id is still hydrating', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const [envId, setEnvId] = createSignal('');

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContextWithIdAccessor(envId)}>
          <RemoteFileBrowser />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      filePreviewStore.openPreview.mockClear();
      filePreviewStore.closePreview.mockClear();
      envActionSpies.openTerminalInDirectory.mockReset();

      filePreviewStore.openPreview({
        id: '/workspace/repo/src/index.ts',
        name: 'index.ts',
        type: 'file',
        path: '/workspace/repo/src/index.ts',
      });
      expect(filePreviewStore.openPreview).toHaveBeenCalledTimes(1);

      setEnvId('env-1');
      await flush();

      expect(filePreviewStore.closePreview).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it('closes the preview when switching between concrete environments', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const [envId, setEnvId] = createSignal('env-1');

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContextWithIdAccessor(envId)}>
          <RemoteFileBrowser />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      filePreviewStore.closePreview.mockClear();

      setEnvId('env-2');
      await flush();

      expect(filePreviewStore.closePreview).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
  });

  it('copies the selected file name with the legacy clipboard fallback when the async clipboard API is unavailable', async () => {
    widgetStateStore.values['widget-1'] = {
      lastPathByEnv: { 'env-1': '/workspace/repo/src' },
      pageModeByEnv: { 'env-1': 'files' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const copyNameButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-copy-name') as HTMLButtonElement | undefined;
      expect(copyNameButton).toBeTruthy();

      copyNameButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(legacyClipboardStore.execCommand).toHaveBeenCalledWith('copy');
      expect(notificationStore.success).toContainEqual({ title: 'Copied', message: '".env" copied to clipboard.' });
    } finally {
      dispose();
    }
  });

  it('opens stashes inside the workspace and restores review navigation', async () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      const click = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === label)!.click();
      click('mock-show-stashes'); await flush();
      const embedded = host.querySelector<HTMLElement>('[data-testid="embedded-stash-host"]')!;
      expect(embedded.hidden).toBe(false);
      expect(embedded.querySelector('[data-testid="git-stash-window"]')).not.toBeNull();
      expect(gitStashWindowRenderStore.snapshots.at(-1)?.tab).toBe('stashes');
      click('mock-to-changes'); await flush();
      expect(embedded.hidden).toBe(true);
      expect(gitStashWindowRenderStore.snapshots.at(-1)?.open).toBe(false);
    } finally { dispose(); }
  });

  it('keeps repository sync actions local while the invalidated workspace refreshes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      gitWorkspaceRenderStore.snapshots = [];

      const fetchButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-fetch') as HTMLButtonElement | undefined;
      expect(fetchButton).toBeTruthy();
      fetchButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.fetchRepo).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo' });
      expect(notificationStore.success).toContainEqual({ title: 'Fetched', message: 'Remote refs were updated.' });
      expect(gitWorkspaceRenderStore.snapshots.length).toBeGreaterThan(0);
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.fetchBusy)).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.every((item) => !item.repoInfoLoading)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('preserves the exact repository root through Git pages and mutations', async () => {
    const repoRootPath = '/workspace/repo | ';
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.git.resolveRepo.mockResolvedValue({
      available: true,
      repoRootPath,
      headRef: 'main',
      headCommit: 'abc1234',
    });
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.getRepoSummary.mockResolvedValue({
      repoRootPath,
      headRef: 'main',
      headCommit: 'abc1234',
      workspaceRevision: 'revision-exact-root',
      workspaceSummary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
    });
    mockRpc.git.listWorkspacePage.mockImplementation(async (request) => ({
      repoRootPath,
      section: request.section,
      workspaceRevision: 'revision-exact-root',
      summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 1,
      offset: 0,
      nextOffset: 1,
      hasMore: false,
      items: [{ section: 'unstaged', changeType: 'modified', path: 'src/app.ts' }],
    }));
    mockRpc.git.fetchRepo.mockResolvedValue({
      repoRootPath,
      headRef: 'main',
      headCommit: 'abc1234',
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();
      await flush();

      expect(mockRpc.git.getRepoSummary).toHaveBeenCalledWith({ repoRootPath });
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledWith(expect.objectContaining({
        repoRootPath,
        section: 'changes',
        expectedWorkspaceRevision: 'revision-exact-root',
      }));

      const fetchButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-fetch') as HTMLButtonElement | undefined;
      expect(fetchButton).toBeTruthy();
      fetchButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.fetchRepo).toHaveBeenCalledWith({ repoRootPath });
    } finally {
      dispose();
    }
  });

  it.each(['files', 'git'])('retains one native Files/Git control from cold %s mode', async initialMode => {
    widgetStateStore.values['widget-1'] = { ...widgetStateStore.values['widget-1'], pageModeByEnv: { 'env-1': initialMode } };
    const host = document.createElement('div'); document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush(); await flush();
      const group = host.querySelector('[data-browser-mode-switch]')!;
      const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('button'));
      for (const mode of ['files', 'git', 'files', 'git']) {
        const target = buttons[mode === 'git' ? 1 : 0];
        target.focus(); target.click(); await flush(); await flush();
        expect(document.activeElement).toBe(target);
        expect(host.querySelectorAll('[data-browser-mode-switch]')).toHaveLength(1);
        expect(host.querySelector('[data-browser-mode-switch]')).toBe(group);
        expect(Array.from(group.querySelectorAll('button'))).toEqual(buttons);
        expect(group.closest('[data-browser-mode-panel]')?.getAttribute('data-browser-mode-panel')).toBe(mode);
      }
    } finally { dispose(); }
  });

  it.each(['stageWorkspace', 'unstageWorkspace'] as const)('retains visible inventory throughout %s invalidation and delayed refresh', async operation => {
    widgetStateStore.values['widget-1'] = { ...widgetStateStore.values['widget-1'], pageModeByEnv: { 'env-1': 'git' }, gitSubviewByEnv: { 'env-1': 'changes' } };
    mockRpc.git.getCapabilities.mockResolvedValue({ workspaceRevisionV1: true, workspaceDirectoryScopeV1: true, workspacePathStatusV1: true, stashSectionDiffV1: true });
    let revision = 'before';
    const summary = { unstagedCount: 2, stagedCount: 1 };
    mockRpc.git.getRepoSummary.mockImplementation(async () => ({ repoRootPath: '/workspace/repo', workspaceRevision: revision, workspaceSummary: summary }));
    const pending = deferred<any>();
    mockRpc.git.listWorkspacePage.mockImplementation(async request => {
      if (revision === 'after' && request.section === 'changes') return pending.promise;
      return { repoRootPath: '/workspace/repo', section: request.section, workspaceRevision: revision, summary, items: [{ path: 'src', directoryPath: 'src', entryKind: 'directory', section: request.section }], totalCount: 1 };
    });
    const host = document.createElement('div'); document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush(); await flush(); await flush();
      expect(gitWorkspaceRenderStore.snapshots.at(-1)?.workspacePaths).toEqual(['src']);
      gitWorkspaceRenderStore.snapshots.length = 0;
      mockRpc.git[operation].mockImplementationOnce(async () => { revision = 'after'; return { result: { affectedCount: 1 } }; });
      const action = operation === 'stageWorkspace' ? 'mock-stage-conflicted-file' : 'mock-unstage-directory';
      Array.from(host.querySelectorAll('button')).find(button => button.textContent === action)!.click();
      await flush(); await flush();
      expect(gitWorkspaceRenderStore.snapshots.every(state => state.workspacePaths?.includes('src'))).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.every(state => !state.workspaceLoading)).toBe(true);
      pending.resolve({ repoRootPath: '/workspace/repo', section: 'changes', workspaceRevision: revision, summary, items: [{ path: 'src', directoryPath: 'src', entryKind: 'directory', section: 'changes' }] });
      await flush(); await flush();
      expect(gitWorkspaceRenderStore.snapshots.at(-1)?.workspacePaths).toEqual(['src']);
    } finally { dispose(); }
  });

  it('fences lazy folder reads without replacing the root page', async () => {
    widgetStateStore.values['widget-1'] = { ...widgetStateStore.values['widget-1'], pageModeByEnv: { 'env-1': 'git' }, gitSubviewByEnv: { 'env-1': 'changes' } };
    mockRpc.git.getCapabilities.mockResolvedValue({ workspaceRevisionV1: true, workspaceDirectoryScopeV1: true, workspacePathStatusV1: true, stashSectionDiffV1: true });
    mockRpc.git.getRepoSummary.mockResolvedValue({ repoRootPath: '/workspace/repo', workspaceRevision: 'tree-revision', workspaceSummary: { unstagedCount: 2 } });
    const root = { repoRootPath: '/workspace/repo', section: 'changes', directoryPath: '', workspaceRevision: 'tree-revision', summary: { unstagedCount: 2 }, items: [{ path: 'src', directoryPath: 'src', entryKind: 'directory', section: 'changes' }] };
    mockRpc.git.listWorkspacePage.mockResolvedValue(root);
    const host = document.createElement('div'); document.body.append(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush(); await flush(); await flush();
      const load = treeLoaderStore.current!;
      const child = { ...root, directoryPath: 'src', items: [{ path: 'src/file.ts', section: 'unstaged' }] };
      mockRpc.git.listWorkspacePage.mockResolvedValueOnce(child);
      expect(await load('changes', 'src', 20)).toEqual(child);
      expect(mockRpc.git.listWorkspacePage).toHaveBeenLastCalledWith(expect.objectContaining({ section: 'changes', directoryPath: 'src', offset: 20, expectedWorkspaceRevision: 'tree-revision' }));
      mockRpc.git.listWorkspacePage.mockResolvedValueOnce({ ...child, directoryPath: 'other' });
      await expect(load('changes', 'src')).rejects.toThrow('scope or revision');
      const pending = deferred<any>();
      mockRpc.git.listWorkspacePage.mockReturnValueOnce(pending.promise);
      const staleRead = load('changes', 'src');
      Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'mock-refresh')!.click();
      await flush(); await flush();
      pending.resolve(child);
      expect(await staleRead).toBeUndefined();
    } finally { dispose(); }
  });

  it('resets the main workspace generation when the protocol client identity changes', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    const clientA = { id: 'a' };
    const clientB = { id: 'b' };
    const [client, setClient] = createSignal<object>(clientA);
    protocolClientStore.read = client;
    mockRpc.git.getCapabilities.mockResolvedValue({
      workspaceRevisionV1: true,
      workspacePathStatusV1: true,
      workspaceDirectoryScopeV1: true,
      stashSectionDiffV1: true,
    });
    mockRpc.git.getRepoSummary.mockImplementation(async () => ({
      repoRootPath: '/workspace/repo',
      headRef: 'main',
      headCommit: client() === clientA ? 'commit-a' : 'commit-b',
      workspaceRevision: client() === clientA ? 'revision-a' : 'revision-b',
      workspaceSummary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
    }));
    mockRpc.git.listWorkspacePage.mockImplementation(async (request) => ({
      repoRootPath: '/workspace/repo',
      section: request.section,
      workspaceRevision: client() === clientA ? 'revision-a' : 'revision-b',
      summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 1,
      offset: 0,
      nextOffset: 1,
      hasMore: false,
      items: [{ section: 'unstaged', changeType: 'modified', path: client() === clientA ? 'src/a.ts' : 'src/b.ts' }],
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      await flush();
      const summaryCallsBefore = mockRpc.git.getRepoSummary.mock.calls.length;
      const pageCallsBefore = mockRpc.git.listWorkspacePage.mock.calls.length;

      setClient(clientB);
      await flush();
      await flush();

      expect(mockRpc.git.getRepoSummary.mock.calls.length).toBeGreaterThan(summaryCallsBefore);
      expect(mockRpc.git.listWorkspacePage.mock.calls.length).toBeGreaterThan(pageCallsBefore);
      expect(mockRpc.git.listWorkspacePage.mock.calls.some(([request]) => (
        request.expectedWorkspaceRevision === 'revision-b'
      ))).toBe(true);
    } finally {
      dispose();
      protocolClientStore.read = () => protocolClientStore.client;
    }
  });

  it.each([
    ['mock-unstage-directory', 'unstageWorkspace', { section: 'staged', directoryPath: 'src', paths: undefined }],
    ['mock-stage-conflicted-directory', 'stageWorkspace', { section: 'conflicted', directoryPath: 'src', paths: undefined }],
    ['mock-stage-conflicted-file', 'stageWorkspace', { section: 'conflicted', directoryPath: undefined, paths: ['src/conflict.txt'] }],
  ] as const)('preserves the scope for %s', async (label, operation, expected) => {
    widgetStateStore.values['widget-1'] = { ...widgetStateStore.values['widget-1'], gitSubviewByEnv: { 'env-1': 'changes' } };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      const button = Array.from(host.querySelectorAll('button')).find(node => node.textContent === label)!;
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(mockRpc.git[operation]).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo', ...expected });
    } finally { dispose(); }
  });

  it.each(['staged', 'conflicted'] as const)('keeps directory navigation in the %s section', async section => {
    widgetStateStore.values['widget-1'] = { ...widgetStateStore.values['widget-1'], gitSubviewByEnv: { 'env-1': 'changes' } };
    mockRpc.git.getRepoSummary.mockResolvedValue({ repoRootPath: '/workspace/repo', workspaceRevision: 'revision-workspace', workspaceSummary: { stagedCount: 2, conflictedCount: 2 } });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      Array.from(host.querySelectorAll('button')).find(node => node.textContent === `mock-select-${section}`)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      mockRpc.git.listWorkspacePage.mockClear();
      Array.from(host.querySelectorAll('button')).find(node => node.textContent === 'mock-open-git-directory')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledWith(expect.objectContaining({ section, directoryPath: 'src' }));
    } finally { dispose(); }
  });

  it('settles an initial workspace failure until the user retries the same section', async () => {
    widgetStateStore.values['widget-1'] = { ...widgetStateStore.values['widget-1'], gitSubviewByEnv: { 'env-1': 'changes' } };
    mockRpc.git.getRepoSummary.mockResolvedValue({ repoRootPath: '/workspace/repo', workspaceSummary: { unstagedCount: 1 } });
    mockRpc.git.listWorkspacePage.mockRejectedValue(new Error('offline'));
    const host = document.createElement('div'); document.body.appendChild(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush(); await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(1);
      mockRpc.git.listWorkspacePage.mockResolvedValue({ repoRootPath: '/workspace/repo', section: 'changes', summary: { unstagedCount: 1 }, items: [{ section: 'unstaged', path: 'file.ts' }], totalCount: 1, nextOffset: 1, hasMore: false });
      Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'mock-retry-changes')!.click();
      await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(2);
      expect(mockRpc.git.listWorkspacePage).toHaveBeenLastCalledWith(expect.objectContaining({ section: 'changes' }));
    } finally { dispose(); }
  });

  it('returns All to root scope once without reloading on repository decoration updates', async () => {
    widgetStateStore.values['widget-1'] = { ...widgetStateStore.values['widget-1'], gitSubviewByEnv: { 'env-1': 'changes' } };
    const summary = { unstagedCount: 2, stagedCount: 1, conflictedCount: 0 };
    mockRpc.git.getRepoSummary.mockResolvedValue({ repoRootPath: '/workspace/repo', workspaceSummary: summary });
    mockRpc.git.listWorkspacePage.mockImplementation(async request => ({
      repoRootPath: request.repoRootPath, section: request.section, directoryPath: request.directoryPath ?? '',
      summary, items: [{ section: request.section === 'staged' ? 'staged' : 'unstaged', path: 'src/file.ts', changeType: 'modified' }],
      totalCount: 1, nextOffset: 1, hasMore: false,
    }));
    const host = document.createElement('div'); document.body.appendChild(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    const click = (label: string) => Array.from(host.querySelectorAll('button')).find(button => button.textContent === label)!.click();
    try {
      await flush();
      click('mock-select-staged'); await flush();
      click('mock-open-git-directory'); await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenLastCalledWith(expect.objectContaining({ section: 'staged', directoryPath: 'src' }));
      mockRpc.git.listWorkspacePage.mockClear();
      click('mock-show-all'); await flush(); await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.listWorkspacePage).toHaveBeenLastCalledWith(expect.objectContaining({ section: 'staged', directoryPath: undefined }));
    } finally { dispose(); }
  });

  it('explains denied Git operations without exposing raw server details', async () => {
    mockRpc.git.fetchRepo.mockRejectedValueOnce(new RpcError({ typeId: 1113, code: 403, message: 'private server detail' }));
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => <LayoutProvider><EnvContext.Provider value={createEnvContext()}><RemoteFileBrowser widgetId="widget-1" /></EnvContext.Provider></LayoutProvider>, host);
    try {
      await flush();
      Array.from(host.querySelectorAll('button')).find(node => node.textContent === 'mock-fetch')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(notificationStore.error).toContainEqual({ title: 'Fetch failed', message: 'You do not have permission to perform this Git operation.' });
      expect(mockRpc.git.fetchRepo).toHaveBeenCalledTimes(1);
    } finally { dispose(); }
  });

  it('invalidates and reloads the committed workspace after a failed mutation', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };
    mockRpc.git.fetchRepo.mockRejectedValueOnce(new RpcError({
      typeId: 1113,
      code: 503,
      message: 'raw transport failure',
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.git.getRepoSummary.mockClear();
      mockRpc.git.listWorkspacePage.mockClear();
      gitWorkspaceRenderStore.snapshots = [];

      const fetchButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-fetch') as HTMLButtonElement | undefined;
      expect(fetchButton).toBeTruthy();
      fetchButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(mockRpc.git.getRepoSummary).toHaveBeenCalled();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalled();
      expect(gitWorkspaceRenderStore.snapshots.every((snapshot) => snapshot.shellLoadingMessage === '')).toBe(true);
      expect(notificationStore.error.some((item) => item.message === 'raw transport failure')).toBe(false);
    } finally {
      dispose();
    }
  });

  it('refreshes the visible changes section in place without duplicating the selected workspace reload', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const initialWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'changes',
      summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 1,
      offset: 0,
      nextOffset: 1,
      hasMore: false,
      items: [{ section: 'unstaged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts' }],
    };
    const refreshedWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'changes',
      summary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 2,
      offset: 0,
      nextOffset: 2,
      hasMore: false,
      items: [
        { section: 'unstaged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts' },
        { section: 'unstaged', changeType: 'modified', path: 'src/config.ts', displayPath: 'src/config.ts' },
      ],
    };

    let resolveRefreshWorkspacePage!: (value: typeof refreshedWorkspacePage) => void;
    const refreshWorkspacePagePromise = new Promise<typeof refreshedWorkspacePage>((resolve) => {
      resolveRefreshWorkspacePage = resolve;
    });

    mockRpc.git.listWorkspacePage.mockReset();
    mockRpc.git.listWorkspacePage
      .mockResolvedValueOnce(initialWorkspacePage)
      .mockImplementationOnce(() => refreshWorkspacePagePromise);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(1);

      gitWorkspaceRenderStore.snapshots = [];

      const refreshButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-refresh') as HTMLButtonElement | undefined;
      expect(refreshButton).toBeTruthy();
      refreshButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(2);
      expect(mockRpc.git.listWorkspacePage).toHaveBeenNthCalledWith(2, {
        repoRootPath: '/workspace/repo',
        section: 'changes',
        offset: 0,
        limit: 200,
      });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.workspaceLoading)).toBe(false);

      resolveRefreshWorkspacePage(refreshedWorkspacePage);
      await flush();

      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(2);
      expect(gitWorkspaceRenderStore.snapshots.every((item) => !item.workspaceLoading)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('revalidates the loaded changes view when returning from branches without blocking the shell', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const initialWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'changes',
      summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 1,
      offset: 0,
      nextOffset: 1,
      hasMore: false,
      items: [{ section: 'unstaged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts' }],
    };
    const refreshedWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'changes',
      summary: { stagedCount: 0, unstagedCount: 2, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 2,
      offset: 0,
      nextOffset: 2,
      hasMore: false,
      items: [
        { section: 'unstaged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts' },
        { section: 'unstaged', changeType: 'modified', path: 'src/config.ts', displayPath: 'src/config.ts' },
      ],
    };

    let resolveRefreshWorkspacePage!: (value: typeof refreshedWorkspacePage) => void;
    const refreshWorkspacePagePromise = new Promise<typeof refreshedWorkspacePage>((resolve) => {
      resolveRefreshWorkspacePage = resolve;
    });

    mockRpc.git.listWorkspacePage.mockReset();
    mockRpc.git.listWorkspacePage
      .mockResolvedValueOnce(initialWorkspacePage)
      .mockImplementationOnce(() => refreshWorkspacePagePromise);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(1);
      gitWorkspaceRenderStore.snapshots = [];

      const toBranchesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-branches') as HTMLButtonElement | undefined;
      const toChangesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-changes') as HTMLButtonElement | undefined;
      expect(toBranchesButton).toBeTruthy();
      expect(toChangesButton).toBeTruthy();

      toBranchesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      toChangesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(2);
      expect(mockRpc.git.listWorkspacePage).toHaveBeenLastCalledWith({
        repoRootPath: '/workspace/repo',
        section: 'changes',
        offset: 0,
        limit: 200,
      });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.subview === 'changes' && item.workspaceLoading)).toBe(false);

      resolveRefreshWorkspacePage(refreshedWorkspacePage);
      await flush();
    } finally {
      dispose();
    }
  });

  it('initializes a summary-empty workspace section without requesting a page', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const initialWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'changes',
      summary: { stagedCount: 0, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 1,
      offset: 0,
      nextOffset: 1,
      hasMore: false,
      items: [{ section: 'unstaged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts' }],
    };

    mockRpc.git.getRepoSummary.mockResolvedValue({
      repoRootPath: '/workspace/repo',
      headRef: 'main',
      headCommit: 'abc1234',
      workspaceSummary: initialWorkspacePage.summary,
    });
    mockRpc.git.listWorkspacePage.mockReset();
    mockRpc.git.listWorkspacePage.mockResolvedValueOnce(initialWorkspacePage);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(1);
      gitWorkspaceRenderStore.snapshots = [];

      const selectStagedButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-select-staged') as HTMLButtonElement | undefined;
      expect(selectStagedButton).toBeTruthy();
      selectStagedButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(1);
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.selectedWorkspaceSection === 'staged')).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.every((item) => !item.workspaceLoading)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('requests a non-empty uninitialized section without turning it into a blocking shell load', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    const initialWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'changes',
      summary: { stagedCount: 2, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 1,
      offset: 0,
      nextOffset: 1,
      hasMore: false,
      items: [{ section: 'unstaged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts' }],
    };
    const stagedWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'staged',
      summary: { stagedCount: 2, unstagedCount: 1, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 2,
      offset: 0,
      nextOffset: 2,
      hasMore: false,
      items: [
        { section: 'staged', changeType: 'modified', path: 'src/app.ts', displayPath: 'src/app.ts' },
        { section: 'staged', changeType: 'added', path: 'notes.txt', displayPath: 'notes.txt' },
      ],
    };

    let resolveStagedWorkspacePage!: (value: typeof stagedWorkspacePage) => void;
    const stagedWorkspacePagePromise = new Promise<typeof stagedWorkspacePage>((resolve) => {
      resolveStagedWorkspacePage = resolve;
    });

    mockRpc.git.getRepoSummary.mockResolvedValue({
      repoRootPath: '/workspace/repo',
      headRef: 'main',
      headCommit: 'abc1234',
      workspaceSummary: initialWorkspacePage.summary,
    });
    mockRpc.git.listWorkspacePage.mockReset();
    mockRpc.git.listWorkspacePage
      .mockResolvedValueOnce(initialWorkspacePage)
      .mockImplementationOnce(() => stagedWorkspacePagePromise);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      gitWorkspaceRenderStore.snapshots = [];

      const selectStagedButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-select-staged') as HTMLButtonElement | undefined;
      expect(selectStagedButton).toBeTruthy();
      selectStagedButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.listWorkspacePage).toHaveBeenCalledTimes(2);
      expect(mockRpc.git.listWorkspacePage).toHaveBeenLastCalledWith({
        repoRootPath: '/workspace/repo',
        section: 'staged',
        offset: 0,
        limit: 200,
      });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.selectedWorkspaceSection === 'staged')).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.workspaceLoading)).toBe(false);

      resolveStagedWorkspacePage(stagedWorkspacePage);
      await flush();
    } finally {
      dispose();
    }
  });

  it('passes the active folder scope to discard and shows a no-op warning when nothing changed', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'changes' },
    };

    mockRpc.git.listWorkspacePage.mockReset();
    mockRpc.git.listWorkspacePage.mockResolvedValue({
      repoRootPath: '/workspace/repo',
      section: 'changes',
      directoryPath: 'desktop/diagnostics',
      breadcrumbs: [
        { label: 'repo', path: '' },
        { label: 'desktop', path: 'desktop' },
        { label: 'diagnostics', path: 'desktop/diagnostics' },
      ],
      summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 3, conflictedCount: 0 },
      scopeFileCount: 3,
      totalCount: 2,
      offset: 0,
      nextOffset: 2,
      hasMore: false,
      items: [
        {
          section: 'changes',
          entryKind: 'directory',
          path: 'desktop/diagnostics/logs',
          displayPath: 'desktop/diagnostics/logs',
          directoryPath: 'desktop/diagnostics/logs',
          descendantFileCount: 2,
          containsUntracked: true,
        },
        {
          section: 'untracked',
          entryKind: 'file',
          path: 'desktop/diagnostics/readme.md',
          displayPath: 'desktop/diagnostics/readme.md',
        },
      ],
    });
    mockRpc.git.discardWorkspace.mockResolvedValueOnce({
      repoRootPath: '/workspace/repo',
      result: {
        requestedCount: 0,
        matchedCount: 0,
        affectedCount: 0,
        remainingCount: 0,
        warnings: ['No current files matched the selected folder.'],
      },
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const discardButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-discard-changes') as HTMLButtonElement | undefined;
      expect(discardButton).toBeTruthy();
      discardButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(mockRpc.git.discardWorkspace).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        section: 'changes',
        directoryPath: 'desktop/diagnostics',
        paths: undefined,
      });
      expect(mockRpc.git.listWorkspaceChanges).not.toHaveBeenCalled();
      expect(mockRpc.git.listWorkspacePage.mock.calls.length).toBeGreaterThan(1);
      expect(notificationStore.warning).toContainEqual({
        title: 'Nothing discarded',
        message: 'No current files matched the selected folder.',
      });
    } finally {
      dispose();
    }
  });

  it('keeps checkout on local busy state while the invalidated workspace refreshes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      gitWorkspaceRenderStore.snapshots = [];

      const checkoutButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-checkout') as HTMLButtonElement | undefined;
      expect(checkoutButton).toBeTruthy();
      checkoutButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.checkoutBranch).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        name: 'feature/demo',
        fullName: 'refs/heads/feature/demo',
        kind: 'local',
      });
      expect(notificationStore.success).toContainEqual({ title: 'Checked out', message: 'feature/demo is now active.' });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.checkoutBusy)).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.every((item) => !item.repoInfoLoading)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('keeps detached switch local, redirects history, and refreshes the invalidated workspace', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      gitWorkspaceRenderStore.snapshots = [];
      widgetStateStore.updateCalls = [];

      const detachButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-switch-detached') as HTMLButtonElement | undefined;
      expect(detachButton).toBeTruthy();
      detachButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.switchDetached).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        targetRef: 'fedcba9876543210',
      });
      expect(notificationStore.success).toContainEqual({ title: 'Detached HEAD', message: 'Detached HEAD at fedcba98.' });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.switchDetachedBusy)).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.every((item) => !item.repoInfoLoading)).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.subview === 'history')).toBe(true);
    } finally {
      dispose();
    }
  });

  it('keeps merge on local busy state while the invalidated workspace refreshes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      gitWorkspaceRenderStore.snapshots = [];

      const mergeButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-merge-branch') as HTMLButtonElement | undefined;
      expect(mergeButton).toBeTruthy();
      mergeButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.previewMergeBranch).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        name: 'feature/demo',
        fullName: 'refs/heads/feature/demo',
        kind: 'local',
      });

      const confirmButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-confirm-merge-branch') as HTMLButtonElement | undefined;
      expect(confirmButton).toBeTruthy();
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.mergeBranch).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        name: 'feature/demo',
        fullName: 'refs/heads/feature/demo',
        kind: 'local',
        planFingerprint: 'merge-plan-1',
      });
      expect(notificationStore.success).toContainEqual({ title: 'Fast-forwarded', message: 'main now includes feature/demo.' });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.mergeBusy)).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.every((item) => !item.repoInfoLoading)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('classifies merge and delete stale plans by structured RPC code without exposing server text', async () => {
    mockRpc.git.mergeBranch.mockRejectedValueOnce(new RpcError({
      typeId: 1118,
      code: 409,
      message: 'sensitive merge server detail',
    }));
    mockRpc.git.deleteBranch.mockRejectedValueOnce(new RpcError({
      typeId: 1116,
      code: 409,
      message: 'sensitive delete server detail',
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const mergeButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-merge-branch') as HTMLButtonElement | undefined;
      mergeButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      const confirmMerge = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-confirm-merge-branch') as HTMLButtonElement | undefined;
      expect(confirmMerge).toBeTruthy();
      confirmMerge!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(gitWorkspaceRenderStore.snapshots.some((snapshot) => (
        snapshot.mergePreviewError === 'The repository state changed. Refresh and review the selection again.'
        && !snapshot.mergeActionError
      ))).toBe(true);
      expect(Array.from(host.querySelectorAll('button')).some((node) => node.textContent === 'mock-confirm-merge-branch')).toBe(false);

      const deleteButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-delete-branch') as HTMLButtonElement | undefined;
      deleteButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      const confirmDelete = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-confirm-delete-branch') as HTMLButtonElement | undefined;
      expect(confirmDelete).toBeTruthy();
      confirmDelete!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(gitWorkspaceRenderStore.snapshots.some((snapshot) => (
        snapshot.deletePreviewError === 'The repository state changed. Refresh and review the selection again.'
        && !snapshot.deleteActionError
      ))).toBe(true);
      expect(Array.from(host.querySelectorAll('button')).some((node) => node.textContent === 'mock-confirm-delete-branch')).toBe(false);
      const renderedNotifications = JSON.stringify(notificationStore);
      expect(renderedNotifications).not.toContain('sensitive merge server detail');
      expect(renderedNotifications).not.toContain('sensitive delete server detail');
    } finally {
      dispose();
    }
  });

  it('focuses conflicted changes after a merge conflict', async () => {
    const cleanWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'changes',
      summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 0 },
      totalCount: 0,
      offset: 0,
      nextOffset: 0,
      hasMore: false,
      items: [],
    };
    const conflictedWorkspacePage = {
      repoRootPath: '/workspace/repo',
      section: 'conflicted',
      summary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 1 },
      totalCount: 1,
      offset: 0,
      nextOffset: 1,
      hasMore: false,
      items: [{ section: 'conflicted', changeType: 'conflicted', path: 'src/conflict.txt', displayPath: 'src/conflict.txt' }],
    };

    mockRpc.git.listWorkspacePage.mockReset();
    mockRpc.git.listWorkspacePage
      .mockResolvedValueOnce(cleanWorkspacePage)
      .mockResolvedValue(conflictedWorkspacePage);
    mockRpc.git.mergeBranch.mockResolvedValueOnce({
      repoRootPath: '/workspace/repo',
      headRef: 'main',
      headCommit: 'abc1234',
      result: 'conflicted',
      conflictSummary: { stagedCount: 0, unstagedCount: 0, untrackedCount: 0, conflictedCount: 1 },
    });

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      gitWorkspaceRenderStore.snapshots = [];

      const mergeButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-merge-branch') as HTMLButtonElement | undefined;
      expect(mergeButton).toBeTruthy();
      mergeButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      const confirmButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-confirm-merge-branch') as HTMLButtonElement | undefined;
      expect(confirmButton).toBeTruthy();
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(notificationStore.warning).toContainEqual({ title: 'Merge has conflicts', message: 'Resolve the conflicted files in main.' });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.mergeBusy)).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.subview === 'changes' && item.selectedWorkspaceSection === 'conflicted')).toBe(true);
    } finally {
      dispose();
    }
  });

  it('keeps branch delete local while the invalidated workspace refreshes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      gitWorkspaceRenderStore.snapshots = [];

      const deleteButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-delete-branch') as HTMLButtonElement | undefined;
      expect(deleteButton).toBeTruthy();
      deleteButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.previewDeleteBranch).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        name: 'feature/demo',
        fullName: 'refs/heads/feature/demo',
        kind: 'local',
      });

      const confirmButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-confirm-delete-branch') as HTMLButtonElement | undefined;
      expect(confirmButton).toBeTruthy();
      confirmButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(mockRpc.git.deleteBranch).toHaveBeenCalledWith({
        repoRootPath: '/workspace/repo',
        name: 'feature/demo',
        fullName: 'refs/heads/feature/demo',
        kind: 'local',
        deleteMode: 'safe',
        confirmBranchName: undefined,
        removeLinkedWorktree: false,
        discardLinkedWorktreeChanges: false,
        planFingerprint: 'plan-1',
      });
      expect(notificationStore.success).toContainEqual({ title: 'Deleted', message: 'feature/demo was removed.' });
      expect(gitWorkspaceRenderStore.snapshots.some((item) => item.deleteBusy)).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.every((item) => !item.repoInfoLoading)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('keeps the selected stale branch visible and surfaces a missing detail state after revalidation', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'branches' },
    };

    const initialBranches = {
      repoRootPath: '/workspace/repo',
      currentRef: 'main',
      local: [
        { name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true },
        { name: 'feature/demo', fullName: 'refs/heads/feature/demo', kind: 'local' },
      ],
      remote: [],
    };
    const branchesAfterDeletion = {
      repoRootPath: '/workspace/repo',
      currentRef: 'main',
      local: [
        { name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true },
      ],
      remote: [],
    };

    mockRpc.git.listBranches.mockReset();
    mockRpc.git.listBranches.mockResolvedValue(initialBranches);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();
      mockRpc.git.listBranches.mockReset();
      mockRpc.git.listBranches.mockResolvedValueOnce(branchesAfterDeletion);
      gitWorkspaceRenderStore.snapshots = [];

      const selectBranchButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-select-feature-branch') as HTMLButtonElement | undefined;
      expect(selectBranchButton).toBeTruthy();

      selectBranchButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      expect(mockRpc.git.listBranches).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.listBranches).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo' });
      expect(host.textContent).toContain('selected-branch:refs/heads/feature/demo');
      expect(host.textContent).toContain('branch-detail:missing');
      expect(gitWorkspaceRenderStore.snapshots.every((item) => (
        item.branchDetailKind !== 'verifying'
        || item.shellLoadingMessage === ''
      ))).toBe(true);
      expect(gitWorkspaceRenderStore.snapshots.some((item) => (
        item.subview === 'branches'
        && item.selectedBranchName === 'refs/heads/feature/demo'
        && item.branchDetailKind === 'missing'
      ))).toBe(true);
    } finally {
      dispose();
    }
  });

  it('revalidates the selected branch when returning to branches and surfaces a missing detail state', async () => {
    widgetStateStore.values['widget-1'] = {
      ...(widgetStateStore.values['widget-1'] ?? {}),
      pageModeByEnv: { 'env-1': 'git' },
      gitSubviewByEnv: { 'env-1': 'branches' },
    };

    const initialBranches = {
      repoRootPath: '/workspace/repo',
      currentRef: 'main',
      local: [
        { name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true },
        { name: 'feature/demo', fullName: 'refs/heads/feature/demo', kind: 'local' },
      ],
      remote: [],
    };
    const branchesAfterDeletion = {
      repoRootPath: '/workspace/repo',
      currentRef: 'main',
      local: [
        { name: 'main', fullName: 'refs/heads/main', kind: 'local', current: true },
      ],
      remote: [],
    };

    mockRpc.git.listBranches.mockReset();
    mockRpc.git.listBranches.mockResolvedValue(initialBranches);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <LayoutProvider>
        <EnvContext.Provider value={createEnvContext()}>
          <RemoteFileBrowser widgetId="widget-1" />
        </EnvContext.Provider>
      </LayoutProvider>
    ), host);

    try {
      await flush();

      const selectBranchButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-select-feature-branch') as HTMLButtonElement | undefined;
      const toChangesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-changes') as HTMLButtonElement | undefined;
      const toBranchesButton = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'mock-to-branches') as HTMLButtonElement | undefined;
      expect(selectBranchButton).toBeTruthy();
      expect(toChangesButton).toBeTruthy();
      expect(toBranchesButton).toBeTruthy();

      selectBranchButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      await flush();

      mockRpc.git.listBranches.mockReset();
      let resolveBranchesAfterDeletion:
        | ((value: typeof branchesAfterDeletion) => void)
        | undefined;
      mockRpc.git.listBranches.mockReturnValueOnce(
        new Promise<typeof branchesAfterDeletion>((resolve) => {
          resolveBranchesAfterDeletion = resolve;
        }),
      );
      gitWorkspaceRenderStore.snapshots = [];

      toChangesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      toBranchesButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();

      expect(gitWorkspaceRenderStore.snapshots.every((item) => (
        item.branchDetailKind !== 'verifying'
        || item.shellLoadingMessage === ''
      ))).toBe(true);

      expect(resolveBranchesAfterDeletion).toBeTruthy();
      resolveBranchesAfterDeletion!(branchesAfterDeletion);
      await flush();
      await flush();

      expect(mockRpc.git.listBranches).toHaveBeenCalledTimes(1);
      expect(mockRpc.git.listBranches).toHaveBeenCalledWith({ repoRootPath: '/workspace/repo' });
      expect(host.textContent).toContain('selected-branch:refs/heads/feature/demo');
      expect(host.textContent).toContain('branch-detail:missing');
      expect(gitWorkspaceRenderStore.snapshots.some((item) => (
        item.subview === 'branches'
        && item.selectedBranchName === 'refs/heads/feature/demo'
        && item.branchDetailKind === 'missing'
      ))).toBe(true);
    } finally {
      dispose();
    }
  });
});
