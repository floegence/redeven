import { ChevronsDownUp } from 'lucide-solid';
import type { GitWorkspaceDirectoryLoader } from './gitWorkspaceTreeModel';
import { useGitDirectoryFavorites } from './gitDirectoryFavorites';
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup } from 'solid-js';
import { AlertTriangle, ChevronDown, CheckCircle, Copy, Eye, FileText, Folder, Minus, MoreHorizontal, Package, Plus, Search, Terminal, Trash } from '@floegence/floe-webapp-core/icons';
import { GitWorkspaceTree, type GitTreeReveal } from './GitWorkspaceTree';
import { Button, Dropdown, PersistentHorizontalScrollbar, Select, Textarea, type DropdownItem } from '@floegence/floe-webapp-core/ui';
import { ConfirmDialog } from '../primitives/EnvAppModal';
import { FlowerIcon } from '../icons/FlowerIcon';
import type { GitRepoSummaryResponse } from '../protocol/redeven_v1';
import {
  createEmptyWorkspaceViewPageState,
  exactGitPath,
  isGitWorkspaceDirectoryEntry,
  pickDefaultWorkspaceViewSection,
  type GitSeededWorkspaceChange,
  type GitSeededWorkspaceChangesResponse,
  type GitWorkspaceViewPageState,
  workspaceDirectoryPath,
  workspaceEntryKey,
  workspaceViewSectionForItem,
  workspaceViewSectionCount,
  workspaceViewSectionActionKey,
  workspaceViewSectionItems,
  type GitStashWindowRequest,
  type GitWorkspaceViewSection,
} from '../utils/gitWorkbench';
import { GitCommitDialog } from './GitCommitDialog';
import { GitDiffPanel } from './GitDiffPanel';
import { REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS } from '../workbench/surface/workbenchActionSurface';
import { GIT_WORKBENCH_SCROLL_REGION_PROPS } from './gitWorkbenchScrollRegion';
import { GitDiffSplit, type GitDiffNavigation } from './GitDiffSplit';
import {
  GitContentSkeleton,
  GitPagedTableFooter,
  GitShortcutOrbButton,
  GitShortcutOrbDock,
  GitStatePane,
  GitTableFrame,
} from './GitWorkbenchPrimitives';
import {
  buildGitDirectoryShortcutRequest,
  buildGitFileShortcutTarget,
  type GitAskFlowerRequest,
  type GitDirectoryShortcutRequest,
  type GitFileShortcutTarget,
} from '../utils/gitBrowserShortcuts';
import { redevenDividerRoleClass, redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { GitChangesBreadcrumb } from './GitChangesBreadcrumb';
import {
  buildGitChangesHeaderPresentation,
  resolveGitChangesHeaderDensity,
  type GitChangesBreadcrumbSegment,
  type GitChangesHeaderActionId,
} from './gitChangesHeaderLayout';
import { useI18n, type I18nHelpers } from '../i18n';
import {
  GitEntityContextMenu,
  createGitEntityContextMenuController,
  type GitContextMenuActionItem,
} from './GitEntityContextMenu';

export interface GitChangesPanelProps {
  onOpenDiff?: () => void;
  workspaceGeneration?: number;
  showAllWorkspaceSections?: boolean;
  onShowAllWorkspaceSections?: () => void;
  onRetryWorkspaceSection?: (section: GitWorkspaceViewSection) => void;
  onLoadWorkspaceDirectory?: GitWorkspaceDirectoryLoader;
  repoSummary?: GitRepoSummaryResponse | null;
  workspace?: GitSeededWorkspaceChangesResponse | null;
  workspacePages?: Partial<Record<GitWorkspaceViewSection, GitWorkspaceViewPageState>>;
  selectedSection?: GitWorkspaceViewSection;
  onSelectSection?: (section: GitWorkspaceViewSection) => void;
  selectedItem?: GitSeededWorkspaceChange | null;
  onSelectItem?: (item: GitSeededWorkspaceChange) => void;
  busyWorkspaceKey?: string;
  busyWorkspaceAction?: 'stage' | 'unstage' | 'discard' | '';
  loading?: boolean;
  error?: string;
  commitMessage?: string;
  onCommitMessageChange?: (value: string) => void;
  onCommit?: (message: string) => void;
  commitBusy?: boolean;
  onStageSelected?: (item: GitSeededWorkspaceChange) => void | Promise<boolean>;
  onUnstageSelected?: (item: GitSeededWorkspaceChange) => void | Promise<boolean>;
  onDiscardSelected?: (item: GitSeededWorkspaceChange) => void;
  onNavigateDirectory?: (directoryPath: string) => void;
  onBulkAction?: (section: GitWorkspaceViewSection) => void;
  onDiscardAll?: (
    section: GitWorkspaceViewSection,
    scope?: { directoryPath?: string; count?: number },
  ) => void;
  onLoadMoreWorkspaceSection?: (section: GitWorkspaceViewSection) => void;
  onOpenCommitDialog?: () => void;
  onOpenStash?: (request: GitStashWindowRequest) => void;
  onAskFlower?: (request: Extract<GitAskFlowerRequest, { kind: 'workspace_section' | 'workspace_item' }>, anchor?: { x: number; y: number }) => void;
  onOpenInTerminal?: (request: GitDirectoryShortcutRequest) => void;
  onBrowseFiles?: (request: GitDirectoryShortcutRequest) => void | Promise<void>;
  onPreviewCurrentFile?: (target: GitFileShortcutTarget) => void;
  onCopyText?: (value: string) => void;
}

function itemPath(item: GitSeededWorkspaceChange): string {
  if (isGitWorkspaceDirectoryEntry(item)) return workspaceDirectoryPath(item);
  return exactGitPath(item.newPath || item.path || item.oldPath || item.displayPath);
}

function itemDirectorySummary(item: GitSeededWorkspaceChange, i18n: I18nHelpers): string {
  const count = Number(item.descendantFileCount ?? 0);
  return i18n.tn('git.common.fileCount', count);
}

function isDiscardableWorkspaceItem(item: GitSeededWorkspaceChange | null | undefined): boolean {
  if (item && isGitWorkspaceDirectoryEntry(item)) return item.section === 'changes' || item.section === 'unstaged' || item.section === 'untracked';
  return item?.section === 'unstaged' || item?.section === 'untracked';
}

function sectionItems(workspace: GitSeededWorkspaceChangesResponse | null | undefined, section: GitWorkspaceViewSection): GitSeededWorkspaceChange[] {
  return workspaceViewSectionItems(workspace, section) as GitSeededWorkspaceChange[];
}

function emptySectionMessage(section: GitWorkspaceViewSection, i18n: I18nHelpers): string {
  switch (section) {
    case 'staged':
      return i18n.t('git.changes.noStagedFiles');
    case 'changes':
      return i18n.t('git.changes.noPendingFiles');
    case 'conflicted':
      return i18n.t('git.changes.noConflictedFiles');
    default:
      return i18n.t('git.changes.noFilesInSection');
  }
}

function emptySectionIcon(section: GitWorkspaceViewSection) {
  switch (section) {
    case 'conflicted':
      return AlertTriangle;
    case 'staged':
      return CheckCircle;
    case 'changes':
    default:
      return FileText;
  }
}

function GitChangesEmptyState(props: { section: GitWorkspaceViewSection; message: string }) {
  const Icon = emptySectionIcon(props.section);
  return (
    <div class="git-changes-empty-state" data-git-changes-empty-section={props.section}>
      <div class="git-changes-empty-state__mark" aria-hidden="true">
        <Icon class="git-changes-empty-state__icon" />
      </div>
      <div class="git-changes-empty-state__title">{props.message}</div>
    </div>
  );
}

interface WorkspaceTableProps {
  directoryPath: string;
  generation?: number;
  refreshing?: boolean;
  onDirectoryItems?: (items: GitSeededWorkspaceChange[], directoryPath: string, hasMore: boolean, section: GitWorkspaceViewSection) => void;
  filter?: string;
  collapseToken?: number;
  onExpandedChange?: (expanded: boolean) => void;
  loadDirectory?: GitWorkspaceDirectoryLoader;
  section: GitWorkspaceViewSection;
  items: GitSeededWorkspaceChange[];
  totalCount: number;
  loadingState?: 'idle' | 'initial' | 'refreshing';
  expectedCount?: number;
  loadingLabel?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  selectedKey?: string;
  onSelectItem?: (item: GitSeededWorkspaceChange) => void;
  onOpenDirectory?: (directoryPath: string) => void;
  onAction?: (item: GitSeededWorkspaceChange) => void;
  onPreview?: (item: GitSeededWorkspaceChange) => void;
  reveal?: GitTreeReveal;
  onReveal?: (item: GitSeededWorkspaceChange) => void;
  onOpenContextMenu?: (event: MouseEvent, item: GitSeededWorkspaceChange) => void;
  onOpenContextMenuFromKeyboard?: (event: KeyboardEvent, item: GitSeededWorkspaceChange) => void;
  onLoadMore?: () => void;
  busyWorkspaceKey?: string;
  busyWorkspaceAction?: 'stage' | 'unstage' | 'discard' | '';
  sectionActionKey?: string;
}

function WorkspaceTable(props: WorkspaceTableProps) {
  const i18n = useI18n();
  const summaryUnit = () => props.section === 'changes' ? i18n.tn('git.common.itemCount', props.totalCount) : i18n.tn('git.common.fileCount', props.totalCount);
  const loadingState = () => props.loadingState ?? 'idle';
  const initialLoading = () => loadingState() === 'initial';
  const refreshing = () => loadingState() === 'refreshing';
  const loadingLabel = () => props.loadingLabel ?? i18n.t('git.changes.loadingWorkspaceChanges');
  const skeletonRows = () => Array.from({ length: Math.max(3, Math.min(8, Number(props.expectedCount ?? props.totalCount ?? 0) || 3)) });
  return (
    <GitTableFrame class="flex h-full min-h-0 flex-col rounded-none border-0">
      <Show
        when={!initialLoading()}
        fallback={(
          <div
            class="git-changes-table-pending"
            data-git-changes-table-state="initial-loading"
          >
            <GitContentSkeleton
              label={loadingLabel()}
              variant="changed-files"
              rows={skeletonRows().length}
              showHeader={false}
            />
          </div>
        )}
      >
      <Show
        when={props.items.length > 0}
        fallback={(
          <Show
            when={!refreshing()}
            fallback={(
              <div class="git-changes-table-pending" data-git-changes-table-state="refreshing-empty">
                <GitContentSkeleton label={loadingLabel()} variant="changed-files" rows={3} showHeader={false} />
              </div>
            )}
          >
            <div class="git-changes-table-empty">
              <GitChangesEmptyState
                section={props.section}
                message={emptySectionMessage(props.section, i18n)}
              />
            </div>
          </Show>
        )}
      >
        <GitWorkspaceTree items={props.items} section={props.section} directoryPath={props.directoryPath}
          generation={props.generation} refreshing={props.refreshing} filter={props.filter} collapseToken={props.collapseToken} onExpandedChange={props.onExpandedChange}
          loadDirectory={props.loadDirectory} onDirectoryItems={props.onDirectoryItems} selectedKey={props.selectedKey}
          busyWorkspaceKey={props.busyWorkspaceKey} busyWorkspaceAction={props.busyWorkspaceAction} sectionActionKey={props.sectionActionKey}
          onSelect={props.onSelectItem} onOpenDirectory={props.onOpenDirectory} onAction={props.onAction} onPreview={props.onPreview} reveal={props.reveal} onReveal={props.onReveal}
          onContextMenu={props.onOpenContextMenu} onContextMenuKey={props.onOpenContextMenuFromKeyboard} />
        <Show when={(props.hasMore || props.loadingMore) && props.items.length > 0}>
          <GitPagedTableFooter
            summary={(
              <>
                {i18n.t('git.changes.showingOf', { visible: props.items.length, total: props.totalCount, unit: summaryUnit() })}
              </>
            )}
            onLoadMore={props.onLoadMore}
            hasMore={props.hasMore}
            loading={props.loadingMore}
            loadingStatus={i18n.t('git.changes.loadingNextPage')}
          />
        </Show>

      </Show>
      </Show>
    </GitTableFrame>
  );
}

const EMPTY_WORKSPACE_PAGE_STATE = createEmptyWorkspaceViewPageState();
type WorkspaceDiscardTarget =
  | { kind: 'item'; item: GitSeededWorkspaceChange }
  | {
      kind: 'section';
      section: GitWorkspaceViewSection;
      directoryPath: string;
      count: number;
    }
  | null;

type GitChangesContextMenuTarget =
  | Readonly<{
      kind: 'section';
      repoRootPath: string;
      effectiveRootPath: string;
      headRef?: string;
      section: GitWorkspaceViewSection;
      directoryPath: string;
      count: number;
      items: GitSeededWorkspaceChange[];
    }>
  | Readonly<{
      kind: 'item';
      repoRootPath: string;
      effectiveRootPath: string;
      headRef?: string;
      section: GitWorkspaceViewSection;
      directoryPath: string;
      item: GitSeededWorkspaceChange;
    }>;

function parentGitPath(relativePath: string): string {
  const exactPath = exactGitPath(relativePath);
  const separatorIndex = exactPath.lastIndexOf('/');
  return separatorIndex < 0 ? '' : exactPath.slice(0, separatorIndex);
}

export function GitChangesPanel(props: GitChangesPanelProps) {
  const directoryFavorites = useGitDirectoryFavorites();
  const commitMessageId = createUniqueId();
  let diffNavigation: GitDiffNavigation | undefined;
  const i18n = useI18n();
  const [commitDialogOpen, setCommitDialogOpen] = createSignal(false);
  const [selectedDiffItem, setSelectedDiffItem] = createSignal<GitSeededWorkspaceChange | null>(null);
  const [reveal, setReveal] = createSignal<GitTreeReveal>();
  let inventory: HTMLDivElement | undefined;
  let selectionEpoch = 0;
  const cancelReveal = () => {
    selectionEpoch++;
    setReveal(undefined);
  };
  onCleanup(cancelReveal);
  const [collapseToken, setCollapseToken] = createSignal(0);
  const [expandedTrees, setExpandedTrees] = createSignal<ReadonlySet<string>>(new Set());
  const reportExpanded = (key: string, expanded: boolean) => setExpandedTrees(current => {
    if (current.has(key) === expanded) return current;
    const next = new Set(current);
    if (expanded) next.add(key); else next.delete(key);
    return next;
  });
  const canCollapse = () => props.showAllWorkspaceSections
    ? [...expandedTrees()].some(key => key !== 'selected' && !collapsedSections().has(key as GitWorkspaceViewSection))
    : expandedTrees().has('selected');
  const [discardTarget, setDiscardTarget] = createSignal<WorkspaceDiscardTarget>(null);
  const [headerElement, setHeaderElement] = createSignal<HTMLDivElement>();
  const [headerWidth, setHeaderWidth] = createSignal(0);
  const [collapsedSections, setCollapsedSections] = createSignal<ReadonlySet<GitWorkspaceViewSection>>(new Set());
  const [allViewport, setAllViewport] = createSignal<HTMLDivElement>();
  const [filterQuery, setFilterQuery] = createSignal('');
  const contextMenu = createGitEntityContextMenuController<GitChangesContextMenuTarget>();

  const selectedSection = () => props.selectedSection ?? pickDefaultWorkspaceViewSection(props.workspace);
  const summary = () => props.workspace?.summary ?? props.repoSummary?.workspaceSummary ?? null;
  const pageStateFor = (section: GitWorkspaceViewSection) => props.workspacePages?.[section] ?? EMPTY_WORKSPACE_PAGE_STATE;
  const selectedPageState = () => pageStateFor(selectedSection());
  const stagedPageState = () => pageStateFor('staged');
  const pageItems = (section: GitWorkspaceViewSection) => {
    const page = pageStateFor(section);
    // Older paged callers supply loaded files through the workspace summary.
    if (page.items.length || (page.initialized && (section === 'changes' || !page.totalCount))) {
      return page.items as GitSeededWorkspaceChange[];
    }
    return sectionItems(props.workspace, section);
  };
  const visibleItems = () => pageItems(selectedSection());
  const stagedItems = () => pageItems('staged');
  const filter = createMemo(() => filterQuery().trim().toLowerCase());
  const filterActive = () => Boolean(filter());
  const matchesFilter = (item: GitSeededWorkspaceChange) => !filter() || itemPath(item).toLowerCase().includes(filter());

  const visibleItemCount = () => (
    selectedPageState().initialized
      ? selectedPageState().totalCount
      : workspaceViewSectionCount(summary(), selectedSection())
  );
  const visibleCount = () => (
    selectedPageState().initialized
      ? Number(selectedPageState().scopeFileCount ?? selectedPageState().totalCount ?? 0)
      : visibleItemCount()
  );
  const stagedCount = () => (
    stagedPageState().initialized
      ? Number(stagedPageState().directoryPath
        ? summary()?.stagedCount ?? stagedPageState().scopeFileCount ?? stagedPageState().totalCount
        : stagedPageState().scopeFileCount ?? stagedPageState().totalCount)
      : workspaceViewSectionCount(summary(), 'staged')
  );
  const stagedMetrics = () => props.repoSummary?.stagedStats;
  const selectedLoadingMode = () => {
    const state = selectedPageState();
    if (!state.loading) return 'idle';
    if (state.loadingMode) return state.loadingMode;
    if (!state.initialized) return 'initial';
    return state.hasMore ? 'append' : 'refresh';
  };
  const tableLoadingState = () => {
    const state = selectedPageState();
    if (props.loading || (state.loading && !state.initialized)) return 'initial';
    if (state.loading && state.initialized && selectedLoadingMode() !== 'append') return 'refreshing';
    return 'idle';
  };
  const tableLoadingLabel = () => (
    tableLoadingState() === 'refreshing'
      ? i18n.t('files.refreshing')
      : i18n.t('git.changes.loadingWorkspaceChanges')
  );
  const filterDisabled = () => !props.showAllWorkspaceSections && tableLoadingState() === 'initial';
  const visibleError = () => String(props.error ?? '').trim() || (!props.showAllWorkspaceSections && !selectedPageState().initialized ? selectedPageState().error : '');
  const visibleLoadingMore = () => Boolean(selectedPageState().loading && selectedPageState().initialized && selectedLoadingMode() === 'append');
  const stagedLoadingItems = () => Boolean(stagedPageState().loading && !props.commitBusy);
  const activeDirectoryPath = () => exactGitPath(selectedPageState().directoryPath);
  const activeBreadcrumbs = () => selectedPageState().breadcrumbs ?? [];
  const repoRootPath = () => exactGitPath(props.workspace?.repoRootPath ?? props.repoSummary?.repoRootPath);
  const effectiveRootPath = () => exactGitPath(props.repoSummary?.worktreePath ?? repoRootPath());
  const repoShortcutRequest = (directoryPath = activeDirectoryPath()): GitDirectoryShortcutRequest | null => (
    buildGitDirectoryShortcutRequest({
      rootPath: effectiveRootPath(),
      directoryPath,
    })
  );
  const diffItem = createMemo(() => {
    const candidate = selectedDiffItem();
    if (candidate && matchesFilter(candidate)) {
      if (props.showAllWorkspaceSections) return candidate;
      const inScope = visibleItems().some(item => workspaceEntryKey(item) === workspaceEntryKey(candidate)
        || (isGitWorkspaceDirectoryEntry(item) && itemPath(candidate).startsWith(`${workspaceDirectoryPath(item)}/`)));
      if (inScope && workspaceViewSectionForItem(candidate) === selectedSection()) return candidate;
    }
    const files = visibleItems().filter(item => !isGitWorkspaceDirectoryEntry(item) && matchesFilter(item));
    return files.find(item => workspaceEntryKey(item) === workspaceEntryKey(props.selectedItem)) ?? files[0] ?? null;
  });
  const selectionScope = createMemo(() => JSON.stringify([
    repoRootPath(), props.showAllWorkspaceSections ? 'all' : selectedSection(), activeDirectoryPath(),
  ]));
  const selectionRepository = createMemo(() => JSON.stringify([repoRootPath(), effectiveRootPath()]));
  createEffect(on([selectionScope, selectionRepository, filterQuery, collapseToken], cancelReveal, { defer: true }));
  createEffect(on(selectionScope, () => { if (!props.showAllWorkspaceSections) setSelectedDiffItem(null); }, { defer: true }));
  createEffect(on(selectionRepository, () => {
    setSelectedDiffItem(null);
    setCollapsedSections(new Set<GitWorkspaceViewSection>());
    setCommitDialogOpen(false);
  }, { defer: true }));
  const selectionPage = () => pageStateFor(workspaceViewSectionForItem(diffItem()));
  const reconcileSelectedItems = (items: GitSeededWorkspaceChange[], directoryPath = '', hasMore = false, section?: GitWorkspaceViewSection) => {
    const candidate = selectedDiffItem();
    const candidateSection = workspaceViewSectionForItem(candidate);
    if (!candidate || (section && candidateSection !== section) || (directoryPath && !itemPath(candidate).startsWith(`${directoryPath}/`))) return;
    const match = items.find(item => workspaceEntryKey(item) === workspaceEntryKey(candidate));
    if (match) { if (match !== candidate) setSelectedDiffItem(match); return; }
    const nested = items.some(item => isGitWorkspaceDirectoryEntry(item) && itemPath(candidate).startsWith(`${workspaceDirectoryPath(item)}/`));
    if (!nested && !hasMore) setSelectedDiffItem(null);
  };
  createEffect(on(() => selectionPage(), state => {
    if (state.initialized && !state.loading && !state.stale && !state.error) {
      reconcileSelectedItems(state.items, state.directoryPath, state.hasMore, workspaceViewSectionForItem(diffItem()));
    }
  }));
  const selectedKey = () => workspaceEntryKey(diffItem());
  const actionPending = (section: GitWorkspaceViewSection) => {
    const page = pageStateFor(section);
    return Boolean(props.busyWorkspaceKey || props.commitBusy || page.stale || page.error || (page.loading && page.loadingMode !== 'append'));
  };
  const canCommit = () => !stagedPageState().directoryPath && !actionPending('staged') && stagedCount() > 0
    && String(props.commitMessage ?? '').trim().length > 0;
  const bulkActionLabel = () => (
    activeDirectoryPath()
      ? i18n.t(selectedSection() === 'staged' ? 'git.changes.unstageFolder' : 'git.changes.stageFolder')
      : selectedSection() === 'staged'
        ? i18n.t('git.changes.unstageAll')
        : selectedSection() === 'conflicted'
          ? i18n.t('git.changes.stageAll')
          : i18n.t('git.changes.stageAll')
  );
  const bulkAction = () => (selectedSection() === 'staged' ? 'unstage' : 'stage');
  const sectionActionKey = () => workspaceViewSectionActionKey(selectedSection(), activeDirectoryPath());
  const bulkActionBusy = () => props.busyWorkspaceKey === sectionActionKey() && props.busyWorkspaceAction === bulkAction();
  const discardActionBusy = () => props.busyWorkspaceKey === sectionActionKey() && props.busyWorkspaceAction === 'discard';
  const canDiscardAll = () => selectedSection() === 'changes' && Boolean(props.onDiscardAll);
  const canAskFlower = () => Boolean(props.onAskFlower && repoRootPath() && visibleItems().length > 0);
  const canOpenInTerminal = () => Boolean(props.onOpenInTerminal && repoShortcutRequest());
  const canBrowseFiles = () => Boolean(props.onBrowseFiles && repoShortcutRequest());
  const canOpenStash = () => Boolean(props.onOpenStash && repoRootPath());
  const countBadgeLabel = () => (
    headerPresentation().isCleanState
      ? i18n.t('git.changes.noPendingChanges')
      : i18n.tn('git.common.fileCount', visibleCount())
  );
  const headerDensity = createMemo(() => resolveGitChangesHeaderDensity(headerWidth()));
  const headerPresentation = createMemo(() => buildGitChangesHeaderPresentation({
    density: headerDensity(),
    selectedSection: selectedSection(),
    visibleCount: visibleCount(),
    stagedCount: stagedCount(),
    activeDirectoryPath: activeDirectoryPath(),
    canBulkAction: Boolean(props.onBulkAction) && visibleCount() > 0 && !filterActive(),
    canDiscardAll: canDiscardAll() && visibleCount() > 0 && !filterActive(),
    canOpenStash: canOpenStash(),
    canOpenInTerminal: canOpenInTerminal(),
    canBrowseFiles: canBrowseFiles(),
    canAskFlower: canAskFlower(),
  }));
  const breadcrumbSegments = createMemo<GitChangesBreadcrumbSegment[]>(() => activeBreadcrumbs().map((crumb) => ({
    label: String(crumb.label ?? '').trim() || i18n.t('git.common.folder'),
    path: exactGitPath(crumb.path),
  })));
  const headerPrimaryActions = () => headerPresentation().primaryActionIds.filter(id => id !== 'commit');
  const headerUtilityActions = () => headerPresentation().utilityActionIds;
  const overflowItems = createMemo<DropdownItem[]>(() => headerPresentation().overflowActionIds.map((actionId) => ({
    id: actionId,
    label: actionId === 'discard'
      ? (activeDirectoryPath() ? i18n.t('git.changes.discardFolderChanges') : i18n.t('git.changes.discardAllChanges'))
      : actionId === 'terminal'
        ? i18n.t('git.changes.openInTerminal')
        : actionId === 'files'
          ? i18n.t('git.changes.browseFiles')
          : i18n.t('git.changes.askFlower'),
  })));
  const showActionRow = () => headerPrimaryActions().length > 0 || headerUtilityActions().length > 0 || overflowItems().length > 0;
  const showBreadcrumbRail = () => (
    Boolean(activeDirectoryPath())
    && breadcrumbSegments().length > 0
  );
  createEffect(() => {
    const element = headerElement();
    if (!element) {
      setHeaderWidth(0);
      return;
    }

    const syncHeaderWidth = () => {
      setHeaderWidth(element.offsetWidth ?? 0);
    };

    syncHeaderWidth();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      syncHeaderWidth();
    });
    observer.observe(element);

    onCleanup(() => observer.disconnect());
  });

  createEffect(() => {
    if (!commitDialogOpen()) return;
    if (props.commitBusy) return;
    if (stagedCount() === 0 && String(props.commitMessage ?? '').trim().length === 0) {
      setCommitDialogOpen(false);
    }
  });

  const discardTitle = () => {
    const target = discardTarget();
    if (target?.kind === 'section') {
      return target.directoryPath ? i18n.t('git.changes.discardFolderChanges') : i18n.t('git.changes.discardPendingTitle');
    }
    if (target?.kind === 'item' && isGitWorkspaceDirectoryEntry(target.item)) {
      return i18n.t('git.changes.discardFolderChanges');
    }
    return i18n.t('git.changes.discardFileTitle');
  };
  const discardConfirmText = () => {
    const target = discardTarget();
    if (target?.kind === 'section') return target.directoryPath ? i18n.t('git.changes.discardFolderConfirm') : i18n.t('git.changes.discardAllConfirm');
    if (target?.kind === 'item' && isGitWorkspaceDirectoryEntry(target.item)) return i18n.t('git.changes.discardFolderConfirm');
    return i18n.t('git.changes.discardConfirm');
  };
  const discardDescription = () => {
    const target = discardTarget();
    if (!target) return '';
    if (target.kind === 'section') {
      if (target.directoryPath) {
        return i18n.t('git.changes.discardDirectoryDescription', {
          count: target.count,
          unit: i18n.tn('git.common.fileCount', target.count),
          path: target.directoryPath,
        });
      }
      return i18n.t('git.changes.discardAllDescription', {
        count: target.count,
        unit: i18n.tn('git.common.fileCount', target.count),
      });
    }
    if (isGitWorkspaceDirectoryEntry(target.item)) {
      const count = Number(target.item.descendantFileCount ?? 0) || 1;
      return i18n.t('git.changes.discardDirectoryDescription', {
        count,
        unit: itemDirectorySummary(target.item, i18n),
        path: workspaceDirectoryPath(target.item),
      });
    }
    if (target.item.section === 'untracked') {
      return i18n.t('git.changes.discardUntrackedFileDescription', { path: itemPath(target.item) });
    }
    return i18n.t('git.changes.discardFileDescription', { path: itemPath(target.item) });
  };

  const openWorkspaceDiff = (item: GitSeededWorkspaceChange) => {
    cancelReveal();
    diffNavigation?.openDetail();
    setSelectedDiffItem(item);
    props.onOpenDiff?.();
    props.onSelectItem?.(item);
  };

  const sectionContextTarget = (): Extract<GitChangesContextMenuTarget, { kind: 'section' }> => ({
    kind: 'section',
    repoRootPath: repoRootPath(),
    effectiveRootPath: effectiveRootPath(),
    headRef: props.repoSummary?.headRef,
    section: selectedSection(),
    directoryPath: activeDirectoryPath(),
    count: visibleCount(),
    items: visibleItems().map((item) => ({ ...item })),
  });

  const itemContextTarget = (item: GitSeededWorkspaceChange): GitChangesContextMenuTarget => ({
    kind: 'item',
    repoRootPath: repoRootPath(),
    effectiveRootPath: effectiveRootPath(),
    headRef: props.repoSummary?.headRef,
    section: item.section === 'staged' ? 'staged' : item.section === 'conflicted' ? 'conflicted' : 'changes',
    directoryPath: activeDirectoryPath(),
    item: { ...item },
  });

  const itemFileTarget = (target: GitChangesContextMenuTarget): GitFileShortcutTarget | null => (
    target.kind === 'item' && !isGitWorkspaceDirectoryEntry(target.item)
      ? buildGitFileShortcutTarget({ rootPath: target.effectiveRootPath, item: target.item })
      : null
  );

  const previewFile = (item: GitSeededWorkspaceChange) => {
    const target = itemFileTarget(itemContextTarget(item));
    if (target?.canPreviewCurrentFile) props.onPreviewCurrentFile?.(target);
  };

  const revealFile = (request: GitTreeReveal) => {
    const page = pageStateFor(request.section);
    if (page.error || page.stale || !request.path) return;
    setCollapsedSections(current => {
      if (!current.has(request.section)) return current;
      const next = new Set(current);
      next.delete(request.section);
      return next;
    });
    setReveal({ ...request, generation: page.generation ?? props.workspaceGeneration });
  };
  createEffect(() => {
    const request = reveal();
    if (!request) return;
    const page = pageStateFor(request.section);
    if (page.error || page.stale || (page.generation ?? props.workspaceGeneration) !== request.generation) cancelReveal();
  });
  const locateFile = () => {
    const item = diffItem();
    if (!item) return;
    cancelReveal();
    diffNavigation?.showFiles();
    revealFile({ section: workspaceViewSectionForItem(item), path: itemPath(item), key: workspaceEntryKey(item), focus: true });
  };
  const acceptReveal = (item: GitSeededWorkspaceChange) => {
    setReveal(undefined);
    setSelectedDiffItem(item);
    props.onSelectItem?.(item);
  };

  const changeStage = async (item: GitSeededWorkspaceChange) => {
    if (actionPending(workspaceViewSectionForItem(item))) return;
    const staged = item.section === 'staged';
    const action = staged ? props.onUnstageSelected : props.onStageSelected;
    if (!action) return;
    const key = workspaceEntryKey(item);
    const follow = key === selectedKey() && !isGitWorkspaceDirectoryEntry(item);
    cancelReveal();
    const epoch = selectionEpoch;
    const section = workspaceViewSectionForItem(item);
    const files = Array.from(inventory?.querySelectorAll<HTMLButtonElement>('[data-git-file-key]') ?? [])
      .filter(button => !button.closest('[hidden]'));
    const index = files.findIndex(file => file.dataset.gitFileKey === key);
    const neighbor = index < 0 ? undefined : files[index + 1] ?? files[index - 1];
    const move = props.showAllWorkspaceSections;
    const trigger = document.activeElement;
    const fromTree = Boolean(inventory?.contains(trigger));
    const neighbors = index < 0 ? [] : files.slice(index + 1, index + 10);
    const positions = neighbors.map(row => row.getBoundingClientRect().top);
    const confirmed = await action(item);
    if (!confirmed || epoch !== selectionEpoch) return;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      neighbors.forEach((row, i) => {
        if (!row.isConnected) return;
        const distance = positions[i] - row.getBoundingClientRect().top;
        if (!distance || Math.abs(distance) > 44) return;
        row.closest('.git-workspace-tree__row')?.animate?.([
          { transform: `translateY(${distance}px)` }, { transform: 'none' },
        ], { duration: 155, easing: 'ease-out' });
      });
    }
    if (!follow) return;
    const focus = fromTree && (document.activeElement === trigger || document.activeElement === document.body);
    if (move) {
      revealFile({ section: staged ? 'changes' : 'staged', path: itemPath(item), focus });
    } else if (neighbor?.dataset.gitTreeSelect) {
      revealFile({ section, path: neighbor.dataset.gitTreeSelect, key: neighbor.dataset.gitFileKey, focus });
    }
  };

  const targetDirectoryPath = (target: GitChangesContextMenuTarget): string => {
    if (target.kind === 'section') return target.directoryPath;
    if (isGitWorkspaceDirectoryEntry(target.item)) return workspaceDirectoryPath(target.item);
    const fileTarget = itemFileTarget(target);
    return fileTarget ? parentGitPath(fileTarget.relativePath) : '';
  };

  const targetDirectoryRequest = (target: GitChangesContextMenuTarget): GitDirectoryShortcutRequest | null => (
    buildGitDirectoryShortcutRequest({
      rootPath: target.effectiveRootPath,
      directoryPath: targetDirectoryPath(target),
    })
  );

  const contextMenuActions = (target: GitChangesContextMenuTarget, anchor: { x: number; y: number }): GitContextMenuActionItem[] => {
    const actions: GitContextMenuActionItem[] = [];
    const directoryRequest = targetDirectoryRequest(target);
    const fileTarget = itemFileTarget(target);
    const item = target.kind === 'item' ? target.item : null;
    const itemStaged = item?.section === 'staged';
    const actionBusy = actionPending(target.section);
    const addAction = (
      action: Omit<GitContextMenuActionItem, 'kind'>,
    ) => actions.push({ ...action, kind: 'action' });

    if (props.onAskFlower && target.repoRootPath) {
      addAction({
        id: 'ask-flower',
        group: 'assistant',
        rank: 10,
        label: i18n.t('git.contextMenu.askFlower'),
        icon: FlowerIcon,
        onSelect: () => {
          if (target.kind === 'section') {
            props.onAskFlower?.({
              kind: 'workspace_section',
              repoRootPath: target.repoRootPath,
              headRef: target.headRef,
              section: target.section,
              items: target.items,
            }, anchor);
            return;
          }
          props.onAskFlower?.({
            kind: 'workspace_item',
            repoRootPath: target.repoRootPath,
            headRef: target.headRef,
            section: target.section,
            item: target.item,
          }, anchor);
        },
      });
    }

    if (item && isGitWorkspaceDirectoryEntry(item) && props.onNavigateDirectory) {
      addAction({
        id: 'open-directory',
        group: 'inspect',
        rank: 10,
        label: i18n.t('git.contextMenu.openDirectory'),
        icon: Folder,
        onSelect: () => props.onNavigateDirectory?.(workspaceDirectoryPath(item)),
      });
    }
    if (item && !isGitWorkspaceDirectoryEntry(item)) {
      addAction({
        id: 'view-diff',
        group: 'inspect',
        rank: 10,
        label: i18n.t('git.contextMenu.viewDiff'),
        icon: FileText,
        onSelect: () => openWorkspaceDiff(item),
      });
    }
    if (
      item
      && !isGitWorkspaceDirectoryEntry(item)
      && String(item.changeType ?? '').toLowerCase() !== 'deleted'
      && fileTarget
      && props.onPreviewCurrentFile
    ) {
      addAction({
        id: 'preview-current-file',
        group: 'inspect',
        rank: 20,
        label: i18n.t('git.contextMenu.previewCurrentFile'),
        icon: Eye,
        disabledReason: fileTarget.canPreviewCurrentFile
          ? undefined
          : i18n.t('git.contextMenu.previewCurrentFileUnavailable'),
        onSelect: () => props.onPreviewCurrentFile?.(fileTarget),
      });
    }

    if (directoryRequest && (!item || isGitWorkspaceDirectoryEntry(item))) {
      const favorite = directoryFavorites.item(directoryRequest.path, target);
      if (favorite) addAction(favorite);
    }
    if (directoryRequest && props.onOpenInTerminal) {
      addAction({
        id: 'open-in-terminal',
        group: 'navigate',
        rank: 10,
        label: i18n.t('git.contextMenu.openTerminal'),
        icon: Terminal,
        onSelect: () => props.onOpenInTerminal?.(directoryRequest),
      });
    }
    if (directoryRequest && props.onBrowseFiles) {
      addAction({
        id: 'browse-files',
        group: 'navigate',
        rank: 20,
        label: i18n.t('git.contextMenu.browseFiles'),
        icon: Folder,
        onSelect: () => void props.onBrowseFiles?.(directoryRequest),
      });
    }

    if (target.kind === 'section' && props.onBulkAction && !filterActive()) {
      addAction({
        id: target.section === 'staged' ? 'unstage' : 'stage',
        group: 'modify',
        rank: 10,
        label: i18n.t(target.section === 'staged' ? 'git.contextMenu.unstage' : 'git.contextMenu.stage'),
        icon: target.section === 'staged' ? Minus : Plus,
        disabled: actionBusy,
        disabledReason: actionBusy ? i18n.t('common.status.loading') : undefined,
        onSelect: () => props.onBulkAction?.(target.section),
      });
    }
    if (item && ((itemStaged && props.onUnstageSelected) || (!itemStaged && props.onStageSelected))) {
      addAction({
        id: itemStaged ? 'unstage' : 'stage',
        group: 'modify',
        rank: 10,
        label: i18n.t(itemStaged ? 'git.contextMenu.unstage' : 'git.contextMenu.stage'),
        icon: itemStaged ? Minus : Plus,
        disabled: actionBusy,
        disabledReason: actionBusy ? i18n.t('common.status.loading') : undefined,
        onSelect: () => void changeStage(item),
      });
    }

    if (target.kind === 'section' && props.onOpenCommitDialog) {
      addAction({
        id: 'commit',
        group: 'modify',
        rank: 20,
        label: i18n.t('git.changes.commitAction'),
        icon: CheckCircle,
        disabled: stagedCount() === 0,
        disabledReason: stagedCount() === 0 ? i18n.t('git.branches.nothingStaged') : undefined,
        onSelect: () => {
          props.onOpenCommitDialog?.();
          setCommitDialogOpen(true);
        },
      });
    }
    if (target.kind === 'section' && props.onOpenStash) {
      addAction({
        id: 'stash',
        group: 'modify',
        rank: 30,
        label: i18n.t('git.changes.stashAction'),
        icon: Package,
        disabled: !target.repoRootPath,
        disabledReason: target.repoRootPath ? undefined : i18n.t('git.notifications.repositoryPathUnavailable'),
        onSelect: () => {
          if (!target.repoRootPath) return;
          props.onOpenStash?.({
            tab: 'save',
            repoRootPath: target.repoRootPath,
            source: 'changes',
          });
        },
      });
    }

    if (props.onCopyText) {
      const absolutePath = fileTarget?.absolutePath ?? directoryRequest?.path ?? '';
      const relativePath = fileTarget?.relativePath ?? targetDirectoryPath(target);
      if (absolutePath) {
        addAction({
          id: 'copy-absolute-path',
          group: 'clipboard',
          rank: 10,
          label: i18n.t('git.contextMenu.copyAbsolutePath'),
          icon: Copy,
          onSelect: () => props.onCopyText?.(absolutePath),
        });
      }
      if (relativePath) {
        addAction({
          id: 'copy-relative-path',
          group: 'clipboard',
          rank: 20,
          label: i18n.t('git.contextMenu.copyRelativePath'),
          icon: Copy,
          onSelect: () => props.onCopyText?.(relativePath),
        });
      }
    }

    if (target.kind === 'section' && target.section === 'changes' && props.onDiscardAll && !filterActive()) {
      addAction({
        id: 'discard',
        group: 'destructive',
        rank: 10,
        label: i18n.t('git.contextMenu.discard'),
        icon: Trash,
        destructive: true,
        disabled: actionBusy,
        disabledReason: actionBusy ? i18n.t('common.status.loading') : undefined,
        onSelect: () => setDiscardTarget({
          kind: 'section',
          section: target.section,
          directoryPath: target.directoryPath,
          count: target.count,
        }),
      });
    }
    if (item && isDiscardableWorkspaceItem(item) && props.onDiscardSelected) {
      addAction({
        id: 'discard',
        group: 'destructive',
        rank: 10,
        label: i18n.t('git.contextMenu.discard'),
        icon: Trash,
        destructive: true,
        disabled: actionBusy,
        disabledReason: actionBusy ? i18n.t('common.status.loading') : undefined,
        onSelect: () => setDiscardTarget({ kind: 'item', item }),
      });
    }

    return actions;
  };

  const runHeaderAction = (actionId: GitChangesHeaderActionId) => {
    switch (actionId) {
      case 'commit':
        props.onOpenCommitDialog?.();
        setCommitDialogOpen(true);
        return;
      case 'bulk':
        props.onBulkAction?.(selectedSection());
        return;
      case 'stash': {
        const repoRoot = repoRootPath();
        if (!repoRoot) return;
        props.onOpenStash?.({
          tab: 'save',
          repoRootPath: repoRoot,
          source: 'changes',
        });
        return;
      }
      case 'discard':
        setDiscardTarget({
          kind: 'section',
          section: selectedSection(),
          directoryPath: activeDirectoryPath(),
          count: visibleCount(),
        });
        return;
      case 'terminal': {
        const request = repoShortcutRequest();
        if (!request) return;
        props.onOpenInTerminal?.(request);
        return;
      }
      case 'files': {
        const request = repoShortcutRequest();
        if (!request) return;
        void props.onBrowseFiles?.(request);
        return;
      }
      case 'flower':
        props.onAskFlower?.({
          kind: 'workspace_section',
          repoRootPath: repoRootPath(),
          headRef: props.repoSummary?.headRef,
          section: selectedSection(),
          items: visibleItems(),
        });
        return;
    }
  };

  const renderUtilityAction = (actionId: GitChangesHeaderActionId) => (
    <Show when={actionId === 'flower' || actionId === 'terminal' || actionId === 'files'}>
      <GitShortcutOrbButton
        label={actionId === 'flower' ? i18n.t('git.changes.askFlower') : actionId === 'terminal' ? i18n.t('git.changes.terminal') : i18n.t('git.changes.files')}
        tone={actionId === 'flower' ? 'flower' : actionId === 'terminal' ? 'terminal' : 'files'}
        icon={actionId === 'flower' ? FlowerIcon : actionId === 'terminal' ? Terminal : Folder}
        onClick={() => runHeaderAction(actionId)}
      />
    </Show>
  );

  const primaryActionClass = (actionId: GitChangesHeaderActionId) => {
    if (actionId === 'discard') {
      return `rounded-md text-destructive hover:text-destructive ${redevenSurfaceRoleClass('control')}`;
    }
    return `rounded-md ${redevenSurfaceRoleClass('control')}`;
  };
  const primaryActionLabel = (actionId: GitChangesHeaderActionId) => {
    switch (actionId) {
      case 'commit':
        return i18n.t('git.changes.commitAction');
      case 'bulk':
        return bulkActionLabel();
      case 'stash':
        return i18n.t('git.changes.stashAction');
      case 'discard':
        return activeDirectoryPath() ? i18n.t('git.changes.discardFolderAction') : i18n.t('git.changes.discardAllAction');
      default:
        return '';
    }
  };
  const primaryActionDisabled = (actionId: GitChangesHeaderActionId) => {
    switch (actionId) {
      case 'bulk':
      case 'discard':
        return visibleCount() === 0 || actionPending(selectedSection());
      case 'commit':
        return stagedCount() === 0;
      default:
        return false;
    }
  };
  const primaryActionLoading = (actionId: GitChangesHeaderActionId) => {
    switch (actionId) {
      case 'bulk':
        return bulkActionBusy();
      case 'discard':
        return discardActionBusy();
      default:
        return false;
    }
  };
  const renderPrimaryAction = (actionId: GitChangesHeaderActionId) => (
    <Button
      size="sm"
      variant="outline"
      class={primaryActionClass(actionId)}
      onClick={() => runHeaderAction(actionId)}
      disabled={primaryActionDisabled(actionId)}
      loading={primaryActionLoading(actionId)}
    >
      {primaryActionLabel(actionId)}
    </Button>
  );
  const renderOverflowAction = () => (
    <Show when={overflowItems().length > 0}>
      <Dropdown
        trigger={(
          <Button
            size="sm"
            variant="outline"
            class={`rounded-md ${redevenSurfaceRoleClass('control')}`}
            aria-label={i18n.t('git.common.moreActions')}
            title={i18n.t('git.common.moreActions')}
          >
            <MoreHorizontal class="size-3.5" />
          </Button>
        )}
        items={overflowItems()}
        onSelect={(itemId) => runHeaderAction(itemId as GitChangesHeaderActionId)}
        align="end"
      />
    </Show>
  );
  const browseFilesForBreadcrumb = (segment: GitChangesBreadcrumbSegment) => {
    const request = repoShortcutRequest(segment.path);
    if (!request) return;
    void props.onBrowseFiles?.(request);
  };

  return (
    <div class="flex h-full min-h-0 flex-col">
      <directoryFavorites.Feedback />
      <div class="sr-only">
        <span class="git-tone-dot git-tone-dot--warning" aria-hidden="true" />
        <div class="tracking-[0.16em]">{i18n.t('git.changes.workspace')}</div>
      </div>
      <Show when={!visibleError()} fallback={<GitStatePane tone="error" message={visibleError()} />}>
        {(() => {
          return (
            <>

          <GitDiffSplit
            hideFilesHeader
            class="git-workspace-review"
            ref={(navigation) => { diffNavigation = navigation; }}
            resetKey={`${repoRootPath()}:${props.showAllWorkspaceSections ? 'all' : selectedSection()}:${activeDirectoryPath()}`}
            detail={(
              <GitDiffPanel
                open={Boolean(diffItem())}
                item={diffItem()}
                onLocateFile={locateFile}
                retainWhileRefreshing
                refreshKey={selectionPage().generation}
                source={diffItem() ? {
                  kind: 'workspace',
                  repoRootPath: exactGitPath(props.workspace?.repoRootPath ?? props.repoSummary?.repoRootPath),
                  workspaceSection: String(diffItem()?.section ?? '').trim(),
                } : null}
                emptyMessage={i18n.t('git.changes.workspaceDiffEmpty')}
                actions={<Show when={diffItem()}>{item => <>
                  <Show when={item().section !== 'conflicted' && (item().section === 'staged' ? props.onUnstageSelected : props.onStageSelected)}>
                    <Button size="sm" variant="outline" disabled={actionPending(workspaceViewSectionForItem(item()))} loading={props.busyWorkspaceKey === workspaceEntryKey(item())} onClick={() => void changeStage(item())}>
                      <Show when={item().section === 'staged'} fallback={<Plus class="size-4" />}><Minus class="size-4" /></Show>
                      {i18n.t(item().section === 'staged' ? 'git.changes.unstage' : 'git.changes.stage')}
                    </Button>
                  </Show>
                  <Button size="icon" variant="ghost" class="size-8" aria-label={i18n.t('git.common.moreActions')} onClick={event => contextMenu.openFromContextMenu(event, itemContextTarget(item()))}><MoreHorizontal class="size-4" /></Button>
                </>}</Show>}

              />
            )}
          >
              {/* Toolbar — exactly matches FileWorkspaceHeader pattern */}
          <div class={`shrink-0 border-b px-2.5 py-1.5 ${redevenDividerRoleClass()} ${redevenSurfaceRoleClass('inset')}`}>
            <div ref={setHeaderElement} data-git-changes-header-density={headerPresentation().density} data-all={Boolean(props.showAllWorkspaceSections)}>
              {/* Search and collapse stay fixed above the scoped inventory. */}
              <div class="git-changes-search">
                <label
                  aria-disabled={filterDisabled() || undefined}
                  class="git-changes-filter-slot flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
                  data-git-changes-filter-state={filterDisabled() ? 'pending' : 'ready'}
                >
                  <Search class="size-3.5 shrink-0" />
                  <input
                    type="search"
                    value={filterQuery()}
                    onInput={(event) => setFilterQuery(event.currentTarget.value)}
                    onKeyDown={event => {
                      if (event.key !== 'Escape' || event.isComposing || !filterQuery()) return;
                      event.preventDefault();
                      event.stopPropagation();
                      setFilterQuery('');
                    }}
                    placeholder={i18n.t('git.changes.filterPlaceholder')}
                    aria-label={i18n.t('git.changes.filterPlaceholder')}
                    disabled={filterDisabled()}
                    class="h-full min-w-0 flex-1 border-0 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground/70 disabled:cursor-wait"
                  />
                </label>
                <Select
                  class="git-changes-scope"
                  ariaLabel={i18n.t('git.review.scope')}
                  value={props.showAllWorkspaceSections ? 'all' : selectedSection()}
                  onChange={value => value === 'all' ? props.onShowAllWorkspaceSections?.() : props.onSelectSection?.(value as GitWorkspaceViewSection)}
                  options={[
                    ...(props.onShowAllWorkspaceSections ? [{ value: 'all', label: i18n.t('git.review.all') }] : []),
                    { value: 'changes', label: i18n.t('git.changes.workspace') },
                    { value: 'staged', label: i18n.t('git.common.staged') },
                    { value: 'conflicted', label: i18n.t('git.common.conflicted') },
                  ]}
                />
                <Button size="icon" variant="ghost" class="size-7" aria-label={i18n.t('git.tree.collapseAll')} title={i18n.t('git.tree.collapseAll')} disabled={!canCollapse()} onClick={() => { setFilterQuery(''); setCollapseToken(value => value + 1); }}><ChevronsDownUp class="size-3.5" /></Button>
              </div>
              {/* One quiet scope summary and its actions. */}
              <div class="git-changes-toolbar-status-row mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <span class="text-[10px] text-muted-foreground">{countBadgeLabel()}</span>
                <Show when={showActionRow()}>
                  <div
                    class="flex items-center gap-1.5"
                    data-git-changes-header-actions={headerPresentation().layoutMode === 'quiet_inline' ? 'inline' : 'separate'}
                  >
                    <For each={headerPrimaryActions()}>
                      {(actionId) => renderPrimaryAction(actionId)}
                    </For>
                    <Show when={headerUtilityActions().length > 0}>
                      <GitShortcutOrbDock>
                        <For each={headerUtilityActions()}>
                          {(actionId) => renderUtilityAction(actionId)}
                        </For>
                      </GitShortcutOrbDock>
                    </Show>
                    {renderOverflowAction()}
                  </div>
                </Show>
              </div>

              {/* Directory scope is shown only when scoped. */}
              <div class="git-changes-breadcrumb-slot mt-1" data-visible={showBreadcrumbRail() ? 'true' : 'false'}>
                <Show when={showBreadcrumbRail()}>
                  <GitChangesBreadcrumb
                    segments={breadcrumbSegments()}
                    onSelect={props.onNavigateDirectory ? (segment) => props.onNavigateDirectory?.(segment.path) : undefined}
                    onBrowseFiles={props.onBrowseFiles ? browseFilesForBreadcrumb : undefined}
                  />
                </Show>
              </div>
            </div>
          </div>

            {/* The inventory owns both axes; surrounding controls never scroll with paths. */}
            <div
              class="flex min-h-0 flex-1 flex-col overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
              tabIndex={0}
              ref={inventory}
              data-git-changes-context-target="section"
              on:contextmenu={(event) => { if (!props.showAllWorkspaceSections) contextMenu.openFromContextMenu(event, sectionContextTarget()); }}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || props.showAllWorkspaceSections) return;
                contextMenu.openFromKeyboard(event, sectionContextTarget());
              }}
            >
              <Show when={props.showAllWorkspaceSections} fallback={(
              <WorkspaceTable
                section={selectedSection()}
                items={visibleItems()}
                directoryPath={activeDirectoryPath()}
                generation={selectedPageState().generation ?? props.workspaceGeneration}
                refreshing={selectedPageState().stale || (selectedPageState().loading && selectedPageState().loadingMode !== 'append')}
                loadDirectory={props.onLoadWorkspaceDirectory}
                onDirectoryItems={reconcileSelectedItems}
                filter={filterQuery()}
                collapseToken={collapseToken()}
                onExpandedChange={expanded => reportExpanded('selected', expanded)}
                totalCount={visibleItemCount()}
                loadingState={tableLoadingState()}
                expectedCount={visibleCount()}
                loadingLabel={tableLoadingLabel()}
                hasMore={selectedPageState().hasMore}
                loadingMore={visibleLoadingMore()}
                selectedKey={selectedKey()}
                onSelectItem={openWorkspaceDiff}
                onOpenDirectory={(directoryPath) => props.onNavigateDirectory?.(directoryPath)}
                onAction={changeStage}
                onPreview={previewFile}
                reveal={reveal()}
                onReveal={acceptReveal}
                onOpenContextMenu={(event, item) => contextMenu.openFromContextMenu(event, itemContextTarget(item))}
                onOpenContextMenuFromKeyboard={(event, item) => contextMenu.openFromKeyboard(event, itemContextTarget(item))}
                onLoadMore={() => props.onLoadMoreWorkspaceSection?.(selectedSection())}
                busyWorkspaceKey={props.busyWorkspaceKey}
                busyWorkspaceAction={props.busyWorkspaceAction}
                sectionActionKey={sectionActionKey()}
              />
              )}>
                <Show when={!props.loading || Boolean(summary())} fallback={<GitContentSkeleton variant="file-rail" rows={8} label={i18n.t('git.changes.loadingWorkspaceChanges')} />}>
                <Show when={(['changes', 'staged', 'conflicted'] as const).some(section => workspaceViewSectionCount(summary(), section) > 0 || pageStateFor(section).loading || pageStateFor(section).error)} fallback={<GitChangesEmptyState section="changes" message={i18n.t('git.changes.noPendingChanges')} />}>
                <div class="git-workspace-all" ref={setAllViewport} {...GIT_WORKBENCH_SCROLL_REGION_PROPS} data-git-all-scroll>
                  <div class="git-workspace-all__sections">
                  <For each={['conflicted', 'changes', 'staged'] as const}>{section => {
                    const state = () => pageStateFor(section);
                    const items = () => pageItems(section);
                    const count = () => workspaceViewSectionCount(summary(), section);
                    return <Show when={count() > 0 || state().loading || state().error || items().length > 0}>
                      <section class="git-workspace-all__section" data-git-all-section={section}
                        on:contextmenu={event => { event.stopPropagation(); contextMenu.openFromContextMenu(event, { ...sectionContextTarget(), section, directoryPath: state().directoryPath ?? '', count: count(), items: [...items()] }); }}>
                        <div class="git-workspace-all__heading">
                          <button type="button" class="flex min-w-0 items-center gap-2 rounded-sm text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
                            aria-expanded={!collapsedSections().has(section)} onClick={() => {
                              cancelReveal();
                              setCollapsedSections(current => {
                                const next = new Set(current);
                                if (next.has(section)) next.delete(section);
                                else next.add(section);
                                return next;
                              });
                            }}>
                            <ChevronDown class={`size-3.5 shrink-0 ${collapsedSections().has(section) ? '-rotate-90' : ''}`} />
                            <span class="truncate">{i18n.t(section === 'changes' ? 'git.changes.workspace' : section === 'staged' ? 'git.common.staged' : 'git.common.conflicted')}</span>
                            <span class="text-muted-foreground tabular-nums">{count()}</span>
                          </button>
                          <Show when={props.onBulkAction && count() > 0 && !filterActive()}>
                            <Button size="xs" variant="ghost" disabled={actionPending(section)}
                              onClick={() => props.onBulkAction?.(section)}>
                              <span class="truncate">{i18n.t(section === 'staged' ? 'git.changes.unstageAll' : 'git.changes.stageAll')}</span>
                            </Button>
                          </Show>
                        </div>
                        <div hidden={collapsedSections().has(section)}><Show when={!state().error} fallback={<div role="alert" class="p-2 text-xs text-destructive">{state().error}<Button variant="ghost" size="xs" onClick={() => props.onRetryWorkspaceSection?.(section)}>{i18n.t('common.actions.retry')}</Button></div>}>
                          <Show when={state().initialized || items().length > 0 || !state().loading} fallback={<GitContentSkeleton variant="file-rail" rows={2} label={i18n.t('git.changes.loadingWorkspaceChanges')} />}>
                            <GitWorkspaceTree scrollMode="content" items={items()} section={section} directoryPath={state().directoryPath ?? ''} generation={state().generation ?? props.workspaceGeneration} refreshing={state().stale || (state().loading && state().loadingMode !== 'append')} filter={filterQuery()} collapseToken={collapseToken()} onExpandedChange={expanded => reportExpanded(section, expanded)} selectedKey={selectedKey()} loadDirectory={props.onLoadWorkspaceDirectory} onDirectoryItems={reconcileSelectedItems}
                              busyWorkspaceKey={props.busyWorkspaceKey} busyWorkspaceAction={props.busyWorkspaceAction} sectionActionKey={workspaceViewSectionActionKey(section, state().directoryPath ?? '')}
                              onSelect={openWorkspaceDiff} onAction={changeStage} onPreview={previewFile} reveal={reveal()} onReveal={acceptReveal}
                              onContextMenu={(event, item) => contextMenu.openFromContextMenu(event, itemContextTarget(item))} onContextMenuKey={(event, item) => contextMenu.openFromKeyboard(event, itemContextTarget(item))} />
                            <Show when={state().hasMore}><GitPagedTableFooter summary={null} hasMore loading={state().loading} onLoadMore={() => props.onLoadMoreWorkspaceSection?.(section)} /></Show>
                          </Show>
                        </Show>
                        </div>
                      </section>
                    </Show>;
                  }}</For>
                  </div>
                </div>
                <PersistentHorizontalScrollbar {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS} viewport={allViewport()} aria-label={i18n.t('git.tree.horizontalScroll')} />
                </Show>
                </Show>
              </Show>
            </div>
            <div class="git-changes-commit" data-git-commit-draft data-empty={stagedCount() === 0 && !props.commitMessage}>
              <div class="git-commit-summary" data-git-commit-summary aria-live="polite">
                <span>{i18n.tn('git.changes.commitFiles', stagedCount())}</span>
                <Show when={stagedMetrics()}>{stats => (
                  <span class="inline-flex gap-2 tabular-nums">
                    <span class="text-success">+{stats().additions}</span>
                    <span class="text-error">−{stats().deletions}</span>
                  </span>
                )}</Show>
              </div>
              <label class="sr-only" for={commitMessageId}>{i18n.t('git.commitDialog.messageLabel')}</label>
              <Textarea id={commitMessageId} value={props.commitMessage ?? ''} onInput={event => props.onCommitMessageChange?.(event.currentTarget.value)}
                onKeyDown={event => {
                  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing || event.repeat) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (stagedCount() && !props.commitBusy && !props.busyWorkspaceKey) runHeaderAction('commit');
                }}
                placeholder={i18n.t('git.commitDialog.messagePlaceholder')} disabled={props.commitBusy} rows={2} class="resize-y text-xs" />
              <Button size="sm" class="w-full" disabled={stagedCount() === 0 || props.commitBusy || Boolean(props.busyWorkspaceKey)} loading={props.commitBusy} onClick={() => runHeaderAction('commit')}>
                {i18n.t('git.review.reviewCommit')}
              </Button>
            </div>
          </GitDiffSplit>
          </>
        );
      })()}
        </Show>

      <GitEntityContextMenu
        controller={contextMenu}
        items={contextMenuActions}
      />

      <GitCommitDialog
        open={commitDialogOpen()}
        branch={props.repoSummary?.headRef || props.repoSummary?.headCommit?.slice(0, 10)}
        stagedItems={stagedPageState().directoryPath ? [] : stagedItems()}
        totalCount={stagedCount()}
        hasMore={stagedPageState().hasMore}
        loadingItems={stagedLoadingItems()}
        message={props.commitMessage ?? ''}
        loading={props.commitBusy}
        onMessageChange={(value) => props.onCommitMessageChange?.(value)}
        onConfirm={() => props.onCommit?.(String(props.commitMessage ?? ''))}
        onLoadMore={() => props.onLoadMoreWorkspaceSection?.('staged')}
        onClose={() => setCommitDialogOpen(false)}
        canCommit={canCommit()}
      />

      <ConfirmDialog
        open={Boolean(discardTarget())}
        onOpenChange={(open) => {
          if (!open) setDiscardTarget(null);
        }}
        title={discardTitle()}
        confirmText={discardConfirmText()}
        variant="destructive"
        onConfirm={() => {
          const target = discardTarget();
          if (!target) return;
          if (target.kind === 'section') {
            props.onDiscardAll?.(target.section, {
              directoryPath: target.directoryPath,
              count: target.count,
            });
          }
          else props.onDiscardSelected?.(target.item);
          setDiscardTarget(null);
        }}
      >
        <div class="text-[length:var(--floe-type-body)] leading-relaxed text-foreground">{discardDescription()}</div>
      </ConfirmDialog>
    </div>
  );
}
