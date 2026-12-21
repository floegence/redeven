import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { Button, Input, type DirectoryFavorites, type PickerCopy } from '@floegence/floe-webapp-core/ui';
import { Check, ChevronRight, Folder, Loader2, Monitor, MoreHorizontal, Search, X } from '@floegence/floe-webapp-core/icons';
import { Bookmark, House } from 'lucide-solid';
import './file-browser-navigation.css';
import { Tooltip } from '../primitives/Tooltip';
import { useI18n } from '../i18n';
import type { NormalizedFilesystemRoot } from '../utils/filesystemRoots';
import { REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS } from '../workbench/surface/workbenchActionSurface';
import { REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchWheelInteractive';

interface FileBrowserQuickAccessProps {
  roots?: readonly NormalizedFilesystemRoot[];
  favorites?: DirectoryFavorites;
  copy: PickerCopy;
  currentPath?: string;
  pendingNavigationPath?: string;
  initializing?: boolean;
  onNavigate: (path: string) => void;
  onContextMenu: (event: MouseEvent | KeyboardEvent, path: string) => void;
}

/** Files composes authoritative roots and personal favorites over published Floe controls. */
export function FileBrowserQuickAccess(props: FileBrowserQuickAccessProps) {
  const i18n = useI18n();
  const [filter, setFilter] = createSignal('');
  const [expanded, setExpanded] = createSignal(true);
  const [searching, setSearching] = createSignal(false);
  const favoritesId = createUniqueId();
  let searchButton: HTMLButtonElement | undefined;
  const [filterHeight, setFilterHeight] = createSignal<number>();
  const [progressPath, setProgressPath] = createSignal('');
  let viewport: HTMLDivElement | undefined;
  let input: HTMLInputElement | undefined;
  let unfilteredScrollTop = 0;
  const rows = new Map<string, HTMLButtonElement>();
  const rootsByPath = createMemo(() => new Map((props.roots ?? []).map(root => [root.pathAbs, root])));
  const favoritePaths = createMemo(() => new Set(props.favorites?.paths ?? []));
  const rootPaths = createMemo(() => [...rootsByPath().keys()]);
  const paths = createMemo(() => [...favoritePaths()].filter(path => !rootsByPath().has(path)));
  const duplicateNames = createMemo(() => {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const path of paths()) {
      const name = path.slice(path.lastIndexOf('/') + 1);
      if (seen.has(name)) duplicates.add(name);
      seen.add(name);
    }
    return duplicates;
  });
  const filteredPaths = createMemo(() => {
    const query = filter().trim().toLocaleLowerCase();
    return paths().filter(path => path.toLocaleLowerCase().includes(query));
  });
  const activePath = () => props.pendingNavigationPath || props.currentPath;

  // Selection and accessibility update immediately; fast revalidation should
  // not replace the folder icon for a single frame. Retire superseded timers.
  createEffect(() => {
    const path = props.pendingNavigationPath;
    setProgressPath('');
    if (!path) return;
    const timer = window.setTimeout(() => setProgressPath(path), 150);
    onCleanup(() => window.clearTimeout(timer));
  });

  const focusPath = (path: string | undefined) => {
    if (!path) return;
    const row = rows.get(path);
    if (!row) return;
    row.focus({ preventScroll: true });
    // Offset coordinates remain in CSS pixels in scaled Workbench windows.
    const item = row.closest<HTMLElement>('[data-file-shortcut-path]');
    if (!item) return;
    if (!viewport || !viewport.contains(item)) { item.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); return; }
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < viewport.scrollTop) viewport.scrollTop = top;
    else if (bottom > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = bottom - viewport.clientHeight;
  };
  const updateFilter = (value: string) => {
    if (!filter() && value && viewport) {
      setFilterHeight(viewport.clientHeight);
      unfilteredScrollTop = viewport.scrollTop;
    }
    setFilter(value);
    if (!value) setFilterHeight(undefined);
    if (viewport) viewport.scrollTop = value ? 0 : unfilteredScrollTop;
  };
  const onRowKeyDown = (event: KeyboardEvent, path: string) => {
    if (event.isComposing) return;
    if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') { props.onContextMenu(event, path); return; }
    const list = [...rootPaths(), ...(expanded() ? filteredPaths() : [])];
    const index = list.indexOf(path);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
      : event.key === 'ArrowDown' ? Math.min(index + 1, list.length - 1) : event.key === 'ArrowUp' ? Math.max(index - 1, 0) : undefined;
    if (next !== undefined) { event.preventDefault(); focusPath(list[next]); }
    if (event.key === 'Escape' && searching()) { event.preventDefault(); event.stopPropagation(); input?.focus({ preventScroll: true }); }
  };

  const shortcut = (path: string) => {
    const root = () => rootsByPath().get(path);
    const active = () => activePath() === path;
    const pending = () => props.pendingNavigationPath === path;
    const split = path.lastIndexOf('/') + 1;
    const name = path.slice(split) || '/';
    const icon = () => root()?.kind === 'home' ? <House size={14} class="file-shortcut-glyph" /> : root()?.kind === 'computer' ? <Monitor size={14} class="file-shortcut-glyph" />
      : root() ? <Folder size={14} class="file-shortcut-glyph" /> : <Bookmark size={14} class="file-shortcut-glyph" />;
    return <div {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS} data-file-shortcut-path={path} data-file-shortcut-active={active()}
      data-filesystem-root-id={root()?.id} data-filesystem-root-path={root() ? path : undefined}
      data-directory-favorite-path={favoritePaths().has(path) ? path : undefined}
      onContextMenu={event => props.onContextMenu(event, path)}
      class="group relative flex min-h-8 min-w-0 items-stretch rounded-md text-xs font-normal text-foreground hover:bg-[var(--floe-state-hover)]">
      <Tooltip content={path} placement="right" anchorClass="flex min-w-0 flex-1 items-stretch">
        <button ref={element => { rows.set(path, element); onCleanup(() => { rows.delete(path); }); }} type="button" title={path} aria-label={root()?.label ?? path}
          aria-current={active() && props.currentPath === path ? 'page' : undefined} aria-busy={pending() || undefined}
          class="file-shortcut-button flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
          onClick={() => props.onNavigate(path)} onKeyDown={event => onRowKeyDown(event, path)}>
          <span class="flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground">
            <Show when={pending() && progressPath() === path} fallback={icon()}><Loader2 aria-hidden="true" class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" /></Show>
          </span>
          <Show when={root()} fallback={<span data-file-shortcut-label class="file-favorite-label" data-duplicate={duplicateNames().has(name) || undefined}>
            <span data-directory-favorite-name class="min-w-0 truncate">{name}</span>
            <span data-directory-favorite-parent class="min-w-0 truncate text-muted-foreground" dir="rtl"><bdi dir="ltr">{path.slice(0, split)}</bdi></span>
          </span>}>{entry => <span data-file-shortcut-label class="min-w-0 flex-1 truncate">{entry().label}</span>}</Show>
          <Show when={root()}>{entry => <span data-filesystem-root-write-badge={entry().id} class="shrink-0 font-mono text-[10px] text-muted-foreground"
            title={i18n.t('files.rootAccessTitle', { label: entry().label, mode: entry().permissions.write ? i18n.t('files.readWriteAccess') : i18n.t('files.readOnlyAccess') })}>
            {entry().permissions.write ? i18n.t('files.readWriteBadge') : i18n.t('files.readOnlyBadge')}
          </span>}</Show>
          <span class="flex w-3 shrink-0 justify-center text-[var(--redeven-selection-ink)]" aria-hidden="true"><Show when={active()}><Check data-shortcut-check class="size-3" /></Show></span>
        </button>
      </Tooltip>
      <Show when={props.favorites}><button type="button" data-directory-favorite-menu aria-label={i18n.t('common.actions.more') + ': ' + path}
        class="flex min-h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent focus-visible:ring-1 focus-visible:ring-sidebar-ring"
        onClick={event => props.onContextMenu(event, path)}><MoreHorizontal class="h-3.5 w-3.5" /></button></Show>
    </div>;
  };
  const closeSearch = () => { updateFilter(''); setSearching(false); searchButton?.focus({ preventScroll: true }); };
  return <section data-filesystem-locations data-floe-reload-omit
    aria-label={i18n.t('files.quickAccess')} aria-hidden={props.initializing || undefined} inert={props.initializing}
    class={cn('file-navigation-shortcuts flex min-h-0 shrink-0 flex-col border-b border-sidebar-border pb-1', props.initializing && 'invisible')}>
    <Show when={rootPaths().length}><div class="file-navigation-roots" {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}><For each={rootPaths()}>{shortcut}</For></div></Show>
    <Show when={props.favorites}>
      <div class="flex h-8 shrink-0 items-center gap-1">
        <Show when={!searching()} fallback={<Input ref={element => { input = element; queueMicrotask(() => { if (element.isConnected) element.focus({ preventScroll: true }); }); }} size="sm" class="min-w-0 flex-1"
          aria-label={i18n.t('files.filterFavorites')} placeholder={i18n.t('files.filterFavorites')} value={filter()}
          onInput={event => updateFilter(event.currentTarget.value)} onKeyDown={event => {
            if (event.isComposing) return;
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (filter()) updateFilter(''); else closeSearch(); }
            if (event.key === 'ArrowDown' || event.key === 'Enter') {
              const first = filteredPaths()[0];
              if (first) { event.preventDefault(); focusPath(first); if (event.key === 'Enter') props.onNavigate(first); }
            }
          }} />}>
          <button type="button" {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS} data-toggle-favorites aria-expanded={expanded()} aria-controls={favoritesId}
            class="flex min-w-0 flex-1 items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => setExpanded(value => !value)}>{props.copy.favorites}<ChevronRight class={cn('size-3 motion-safe:transition-transform', expanded() && 'rotate-90')} /></button>
        </Show>
        <button ref={searchButton} type="button" {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS} data-filter-favorites aria-pressed={searching()}
          aria-label={i18n.t('files.filterFavorites')} title={i18n.t('files.filterFavorites')} class="grid size-8 shrink-0 place-items-center rounded text-muted-foreground hover:bg-sidebar-accent"
          onClick={() => { if (searching()) closeSearch(); else { setExpanded(true); setSearching(true); } }}>
          <Show when={searching()} fallback={<Search class="size-3.5" />}><X class="size-3.5" /></Show>
        </button>
      </div>
    </Show>
    <Show when={expanded() && props.favorites}><div id={favoritesId} ref={element => { viewport = element; }} {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
      data-testid="file-shortcuts-scroll-region" aria-busy={Boolean(props.favorites?.loading)}
      class="relative min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-gutter:stable] [-webkit-overflow-scrolling:touch] [touch-action:pan-y_pinch-zoom]"
      style={{ height: filterHeight() === undefined ? undefined : filterHeight() + 'px' }}>
      <For each={filteredPaths()}>{shortcut}</For>
      <Show when={!filteredPaths().length && !props.favorites?.error && (filter() || !props.favorites?.loading || rootPaths().length)}>
        <p class="px-1 py-2 text-[11px] text-muted-foreground" role="status">{filter() ? i18n.t('files.noMatchingFavorites') : props.copy.favoritesEmpty}</p>
      </Show>
      <Show when={props.favorites?.loading && !paths().length && !rootPaths().length}>
        <p class="px-1 py-2 text-[11px] text-muted-foreground" role="status">{props.copy.loading}</p>
      </Show>
      <Show when={props.favorites?.error}><div class="px-1 py-1 text-[11px] text-muted-foreground">
        <p role="status">{props.favorites?.error}</p>
        <Button size="sm" variant="ghost" onClick={() => { void props.favorites?.onRefresh?.(); }}>{props.copy.retry}</Button>
      </div></Show>
    </div></Show>
  </section>;
}
