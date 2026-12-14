import { Show, createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from 'solid-js';
import { Button, KeyedFor, PersistentHorizontalScrollbar } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Minus, MoreHorizontal, Plus } from '@floegence/floe-webapp-core/icons';
import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import type { GitListWorkspacePageResponse, GitWorkspaceChange } from '../protocol/redeven_v1';
import { changeSecondaryPath, workspaceEntryKey, type GitWorkspaceViewSection } from '../utils/gitWorkbench';
import { useI18n } from '../i18n';
import { gitChangePathClass } from './GitChrome';
import { GitChangeStatusPill, GitPagedTableFooter, gitChangedFilesRowClass } from './GitWorkbenchPrimitives';
import { GIT_WORKBENCH_SCROLL_REGION_PROPS } from './gitWorkbenchScrollRegion';
import { REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS } from '../workbench/surface/workbenchActionSurface';
import { buildGitWorkspaceTree, type GitWorkspaceDirectoryLoader, type GitWorkspaceTreeNode } from './gitWorkspaceTreeModel';

interface DirectoryState {
  items: GitWorkspaceChange[];
  loading: boolean;
  failed: boolean;
  initialized: boolean;
  stale: boolean;
  nextOffset: number;
  hasMore: boolean;
}
export interface GitTreeReveal {
  generation?: number;
  section: GitWorkspaceViewSection;
  path: string;
  key?: string;
  focus: boolean;
}

export interface GitWorkspaceTreeProps {
  scrollMode?: 'viewport' | 'content';
  items: GitWorkspaceChange[];
  section: GitWorkspaceViewSection;
  directoryPath: string;
  generation: unknown;
  refreshing?: boolean;
  filter?: string;
  collapseToken?: number;
  onExpandedChange?: (expanded: boolean) => void;
  selectedKey?: string;
  itemKey?: (item: GitWorkspaceChange) => string;
  busyWorkspaceKey?: string;
  busyWorkspaceAction?: string;
  sectionActionKey?: string;
  loadDirectory?: GitWorkspaceDirectoryLoader;
  onDirectoryItems?: (items: GitWorkspaceChange[], directoryPath: string, hasMore: boolean, section: GitWorkspaceViewSection) => void;
  onSelect?: (item: GitWorkspaceChange) => void;
  onOpenDirectory?: (path: string) => void;
  onAction?: (item: GitWorkspaceChange) => void;
  onPreview?: (item: GitWorkspaceChange) => void;
  reveal?: GitTreeReveal;
  onReveal?: (item: GitWorkspaceChange) => void;
  onContextMenu?: (event: MouseEvent, item: GitWorkspaceChange) => void;
  onContextMenuKey?: (event: KeyboardEvent, item: GitWorkspaceChange) => void;
}

/** Bounded lazy reads retain exact paths and never replace the root inventory. */
export function GitWorkspaceTree(props: GitWorkspaceTreeProps) {
  const i18n = useI18n();
  const [viewport, setViewport] = createSignal<HTMLDivElement>();
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set<string>());
  const [pages, setPages] = createSignal<Record<string, DirectoryState>>({});
  const [focusKey, setFocusKey] = createSignal('');
  let epoch = 0;
  onCleanup(() => { epoch++; });
  const scope = createMemo(() => JSON.stringify([props.section, props.directoryPath]));
  const generation = createMemo(() => props.generation);
  const refreshing = createMemo(() => Boolean(props.refreshing));
  createEffect(on(scope, () => {
    epoch++; setPages({}); setExpanded(new Set<string>()); setFocusKey('');
  }));
  const retirePages = () => {
    epoch++;
    // Retire read authority without discarding the last painted directory page.
    setPages(all => Object.fromEntries(Object.entries(all).map(([path, page]) => [path, { ...page, stale: true, loading: false, failed: false }])));
  };
  createEffect(on(generation, retirePages, { defer: true }));
  createEffect(on(refreshing, refreshing => { if (refreshing) retirePages(); }, { defer: true }));
  createEffect(on(() => props.collapseToken, () => { setExpanded(new Set<string>()); setFocusKey(''); }, { defer: true }));
  const itemKey = (item: GitWorkspaceChange) => props.itemKey?.(item) ?? workspaceEntryKey(item);
  const tree = createMemo(() => buildGitWorkspaceTree(props.items, props.directoryPath));
  const query = () => props.filter?.trim().toLowerCase() ?? '';
  // Unread directories remain navigable during filtering; a filter never scans the repository.
  const matches = (node: GitWorkspaceTreeNode): boolean => !query() || node.path.toLowerCase().includes(query()) || Boolean(node.directory && node.item) || node.children.some(matches);
  const open = (node: GitWorkspaceTreeNode) => expanded().has(node.path) || Boolean(query() && (
    node.item ? pages()[node.path]?.items.some(item => (item.newPath || item.path || item.oldPath || '').toLowerCase().includes(query()))
      : node.children.some(matches)
  ));
  createEffect(() => props.onExpandedChange?.(tree().some(node => node.directory && matches(node) && open(node))));
  onCleanup(() => props.onExpandedChange?.(false));
  const load = async (path: string, append = false) => {
    const previous = pages()[path];
    if (props.refreshing || (append && previous?.stale) || !props.loadDirectory || previous?.loading || (!append && previous?.initialized && !previous.stale && !previous.failed)) return;
    const generation = epoch;
    setPages(all => ({ ...all, [path]: { items: previous?.items ?? [], loading: true, failed: false, initialized: previous?.initialized ?? false, stale: previous?.stale ?? false, nextOffset: previous?.nextOffset ?? 0, hasMore: previous?.hasMore ?? false } }));
    try {
      const result: GitListWorkspacePageResponse | undefined = await props.loadDirectory(props.section, path, append ? previous?.nextOffset ?? 0 : 0);
      if (generation !== epoch) return;
      setPages(all => ({ ...all, [path]: result ? { items: append ? [...(previous?.items ?? []), ...result.items] : result.items, loading: false, failed: false, initialized: true, stale: false, nextOffset: result.nextOffset ?? 0, hasMore: Boolean(result.hasMore) } : { ...all[path], loading: false, failed: true } }));
      if (result) props.onDirectoryItems?.(pages()[path].items, path, Boolean(result.hasMore), props.section);
    } catch {
      if (generation === epoch) setPages(all => ({ ...all, [path]: { ...all[path], loading: false, failed: true } }));
    }
  };
  const toggle = (node: GitWorkspaceTreeNode) => {
    setExpanded(current => { const next = new Set(current); if (next.has(node.path)) next.delete(node.path); else next.add(node.path); return next; });
    if (open(node) && node.item && !props.loadDirectory) props.onOpenDirectory?.(node.path);
  };
  // The button may span the longest path in the tree. Scroll to its name,
  // otherwise a narrow filename can disappear behind the pinned controls.
  const scrollToName = (button: HTMLButtonElement) => {
    const name = button.lastElementChild;
    if (!name) return;
    const region = viewport()?.closest('[data-git-all-scroll]') ?? viewport();
    const bounds = region?.getBoundingClientRect();
    const label = name.getBoundingClientRect();
    const actions = button.nextElementSibling?.getBoundingClientRect();
    const clipped = bounds && (label.left < bounds.left || label.left >= (actions?.left ?? bounds.right));
    if (clipped && region) {
      const left = region.scrollLeft + label.left - bounds.left;
      region.scrollLeft = left < region.clientWidth / 2 ? 0 : left - 32;
    }
    button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const focus = (button?: HTMLButtonElement) => {
    if (!button) return;
    setFocusKey(button.dataset.gitTreeKey ?? '');
    button.focus({ preventScroll: true });
    scrollToName(button);
  };
  const navigate = (event: KeyboardEvent, node: GitWorkspaceTreeNode) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const region = viewport()?.closest('[data-git-all-scroll]') ?? viewport();
    const buttons = Array.from(region?.querySelectorAll<HTMLButtonElement>('[data-git-tree-select]') ?? [])
      .filter(button => !button.closest('[hidden]'));
    const index = buttons.indexOf(event.currentTarget as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    switch (event.key) {
      case 'ArrowDown': next = buttons[Math.min(buttons.length - 1, index + 1)]; break;
      case 'ArrowUp': next = buttons[Math.max(0, index - 1)]; break;
      case 'Home': next = buttons[0]; break;
      case 'End': next = buttons.at(-1); break;
      case 'ArrowRight':
        if (!node.directory) return;
        if (!open(node)) toggle(node); else next = buttons[index + 1];
        break;
      case 'ArrowLeft':
        if (node.directory && open(node)) toggle(node);
        else next = (event.currentTarget as HTMLElement).closest('[role=treeitem]')?.parentElement
          ?.closest('[role=treeitem]')?.querySelector<HTMLButtonElement>('[data-git-tree-select]') ?? undefined;
        break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    focus(next);
    const split = next?.closest('[data-git-diff-split]');
    if (split && split.clientWidth >= 768 && next?.hasAttribute('data-git-file-key')) next.click();
  };
  createEffect(on(query, () => setFocusKey(''), { defer: true }));
  // Expand only ancestors of an explicitly requested file. Lazy boundaries
  // still use the same local, generation-fenced directory loader.
  createEffect(on(() => props.reveal, request => {
    if (!request || request.section !== props.section) return;
    const ancestors = new Set(expanded());
    for (let end = request.path.indexOf('/'); end > 0; end = request.path.indexOf('/', end + 1)) {
      ancestors.add(request.path.slice(0, end));
    }
    setExpanded(ancestors);
  }));

  const renderNode = (node: Accessor<GitWorkspaceTreeNode>, depth: number, parentRefreshing: Accessor<boolean> = () => false) => {
    const page = () => pages()[node().path];
    const children = createMemo(() => node().item ? buildGitWorkspaceTree(page()?.items ?? [], node().path) : node().children);
    const refreshing = () => Boolean(props.refreshing || parentRefreshing() || page()?.stale);
    const active = () => Boolean(node().item && props.selectedKey === itemKey(node().item!));
    const busy = () => Boolean(props.busyWorkspaceAction && (props.busyWorkspaceKey === (node().item && workspaceEntryKey(node().item)) || props.busyWorkspaceKey === props.sectionActionKey));
    let identity: HTMLButtonElement | undefined;
    createEffect(() => {
      const request = props.reveal;
      if (!request || request.section !== props.section || request.path !== node().path || request.generation !== props.generation || refreshing()) return;
      const item = node().item;
      if (!item || node().directory || !identity?.isConnected || !matches(node()) || (request.key && request.key !== itemKey(item))) return;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        identity.closest('.git-workspace-tree__row')?.animate?.([
          { opacity: 0.6, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' },
        ], { duration: 155, easing: 'ease-out' });
      }
      if (request.focus) focus(identity);
      else scrollToName(identity);
      props.onReveal?.(item);
    });
    createEffect(() => { if (!props.refreshing && node().directory && node().item && open(node()) && (!page()?.initialized || page()?.stale) && !page()?.loading && !page()?.failed) void load(node().path); });
    return (
      <Show when={matches(node())}>
        <div role="treeitem" aria-level={depth + 1} aria-expanded={node().directory ? open(node()) : undefined} aria-selected={active()} aria-busy={node().directory && page()?.loading || undefined} data-git-tree-path={node().path}>
          <div class={`${gitChangedFilesRowClass(active())} git-workspace-tree__row`} style={{ '--git-tree-depth': depth }} data-git-changes-context-target="item"
            on:contextmenu={event => { if (node().item) { event.stopPropagation(); props.onContextMenu?.(event, node().item!); } }}
            onKeyDown={event => { if (node().item && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) { event.stopPropagation(); props.onContextMenuKey?.(event, node().item!); } }}>
            <button ref={identity} type="button" class="git-workspace-tree__identity" aria-expanded={node().directory ? open(node()) : undefined} data-git-file-key={!node().directory && node().item ? itemKey(node().item!) : undefined} data-git-tree-select={node().path} data-git-tree-key={node().key} title={node().item ? changeSecondaryPath(node().item) || node().path : node().path}
              tabIndex={focusKey() ? focusKey() === node().key ? 0 : -1 : tree().find(matches)?.key === node().key ? 0 : -1}
              onFocus={() => setFocusKey(node().key)}
              onClick={() => node().directory ? toggle(node()) : node().item && props.onSelect?.(node().item!)}
              onDblClick={() => {
                const item = node().item;
                if (item && !node().directory && item.changeType !== 'deleted') props.onPreview?.(item);
              }}
              onKeyDown={event => navigate(event, node())}>
              <span class="git-workspace-tree__chevron"><Show when={node().directory}><ChevronRight class={`size-3 ${open(node()) ? 'rotate-90' : ''}`} /></Show></span>
              <FileItemIcon size={14} open={node().directory && open(node())} item={{ name: node().label, type: node().directory ? 'folder' : 'file' }} class="size-3.5 shrink-0" />
              <span class={node().directory ? '' : gitChangePathClass(node().item?.changeType)}>{node().label}</span>
            </button>

            <Show when={node().item}>
              <span class="git-workspace-tree__actions">
                <Show when={!node().directory}><GitChangeStatusPill compact change={node().item?.changeType} /></Show>
                <Show when={props.onAction}><Button size="icon" variant="ghost" disabled={Boolean(props.busyWorkspaceKey) || refreshing()} loading={busy() && props.busyWorkspaceAction !== 'discard'} title={i18n.t(props.section === 'staged' ? 'git.changes.unstage' : 'git.changes.stage')} icon={props.section === 'staged' ? Minus : Plus} aria-label={i18n.t(props.section === 'staged' ? 'git.changes.unstage' : 'git.changes.stageWithPlus')} onClick={() => props.onAction?.(node().item!)} /></Show>
                <Show when={props.onContextMenu}><Button size="icon" variant="ghost" icon={MoreHorizontal} aria-label={i18n.t('git.common.moreActions')} onClick={event => props.onContextMenu?.(event, node().item!)} /></Show>
              </span>
            </Show>
          </div>
          <Show when={node().directory && open(node())}>
            <div role="group" class="git-workspace-tree__group">
              <KeyedFor each={children()} by={child => child.key}>{child => renderNode(child, depth + 1, refreshing)}</KeyedFor>
              <Show when={page()?.loading}><span role="status" class="sr-only">{i18n.t('git.changes.loadingWorkspaceChanges')}</span></Show>
              <Show when={page()?.failed}><div class="git-workspace-tree__recovery" role="alert"><span>{i18n.t('git.tree.loadFailed')}</span><Button size="xs" variant="ghost" onClick={() => void load(node().path, Boolean(page()?.initialized && !page()?.stale))}>{i18n.t('common.actions.retry')}</Button></div></Show>
              <Show when={page()?.hasMore && !page()?.stale}><GitPagedTableFooter summary={null} hasMore loading={page()?.loading} onLoadMore={() => void load(node().path, true)} loadingStatus={i18n.t('git.changes.loadingNextPage')} /></Show>
            </div>
          </Show>
        </div>
      </Show>
    );
  };
  return (
    <div class="git-workspace-tree" data-scroll-mode={props.scrollMode ?? 'viewport'}>
      <div ref={setViewport} {...GIT_WORKBENCH_SCROLL_REGION_PROPS} class="git-workspace-tree__viewport" data-git-tree-scroll>
        <Show when={query() && !tree().some(matches)}>
          <div class="p-3 text-xs text-muted-foreground" role="status">{i18n.t('git.review.noMatches')}</div>
        </Show>
        <div role="tree" aria-label={i18n.t('uiCopy.git.changedFiles')} class="git-workspace-tree__content"><KeyedFor each={tree()} by={node => node.key}>{node => renderNode(node, 0)}</KeyedFor></div>
      </div>
      <Show when={props.scrollMode !== 'content'}><PersistentHorizontalScrollbar viewport={viewport()} {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS} aria-label={i18n.t('git.tree.horizontalScroll')} /></Show>
    </div>
  );
}
