import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { Button, Input } from '@floegence/floe-webapp-core/ui';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Search,
  Files,
  ListFilter,
  Building2,
  Pin,
  Star,
  Users,
} from 'lucide-solid';
import { type JSX, createEffect, on, createMemo, createSignal, For, Show } from 'solid-js';
import { WorkspacePanel } from './WorkspacePanel';
import { ResourceIcon, resourceKind, type ResourceKind } from './ResourceIcon';
import { AddSpace, ManageSpace } from './TeamSpaces';
import { createSearch, Match } from './search';
import { useI18n } from '../i18n';
import { FolderPanel, OrganizePanel } from './LibraryPanels';
import { libraryTree } from './libraryTree';
import type { DocsWorkspace, Label, Summary } from './workspace';

const filters = [
  ['all', Files],
  ['recent', Clock3],
  ['favorites', Star],
  ['shared', Users],
  ['archived', Archive],
] as const;
const types = {
  '': 'sheetAllTypes',
  document: 'sheetTextDocs',
  workbook: 'sheetView',
  dashboard: 'sheetBoards',
} as const;
const kinds = Object.keys(types) as (ResourceKind | '')[];
function libraryRows(rows: Summary[], filter: string, kind: ResourceKind | '') {
  return rows
    .filter((row) => {
      if (kind && resourceKind(row) !== kind) return false;
      if (row.archived !== (filter === 'archived')) return false;
      switch (filter) {
        case 'all':
        case 'archived':
          return true;
        case 'shared':
          return !row.owner;
        case 'recent':
          return !!row.visited;
        case 'favorites':
          return row.favorite;
        default:
          return false;
      }
    })
    .sort((a, b) =>
      filter === 'recent'
        ? (b.visited ?? 0) - (a.visited ?? 0)
        : Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated,
    );
}

function FolderArt(props: { open: boolean }) {
  return (
    <svg class="docs-folder-art" viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
      <path
        opacity=".8"
        d="M1.5 6A2.5 2.5 0 0 1 4 3.5h5L12 6h8A2 2 0 0 1 22 8v10a2 2 0 0 1-2 2H4a2.5 2.5 0 0 1-2.5-2.5z"
      />
      <path fill="var(--sidebar, var(--background))" d="M4 7.5h16v6H4z" />
      <path
        d={
          props.open
            ? 'M4 10.5A2 2 0 0 1 6 9h15.5a1.5 1.5 0 0 1 1.46 1.86l-1.8 7.5A2.2 2.2 0 0 1 19 20H4a2 2 0 0 1-2-2.4z'
            : 'M1.5 9h20.5v8.5A2.5 2.5 0 0 1 19.5 20H4a2.5 2.5 0 0 1-2.5-2.5z'
        }
      />
    </svg>
  );
}
export function LibraryNav(props: {
  w: DocsWorkspace;
  t: (l: Label) => string;
  write: boolean;
  filter: string;
  kind: ResourceKind | '';
  setKind: (value: ResourceKind | '') => void;
  query: string;
  setQuery: (s: string) => void;
  select: (s: string) => void;
  choose: (id: string) => void;
  creationMenu: (id: string) => JSX.Element;
}) {
  const { w, t } = props;
  const i18n = useI18n();
  const view = () => filters.find(([key]) => key === props.filter)?.[0] ?? 'all';
  const term = () => props.query.trim();
  const browsing = () => !term() && !props.kind && view() === 'all';
  const search = createSearch(w, term, view, () => props.kind);
  const rows = createMemo(() => {
    const visible = libraryRows(w.library(), view(), props.kind);
    if (!term()) return visible;
    const allowed = new Map(visible.map((r) => [r.id, r.revision]));
    return [...search.hits().values()].filter((r) => allowed.get(r.id) === r.revision);
  });
  const index = createMemo(() => new Map(w.library().map((row) => [row.id, row])));
  const tree = createMemo(() => libraryTree(rows(), w.folders(), w.spaces()));
  const roots = createMemo(() => [...tree().branches.keys()].filter((id) => !tree().branches.get(id)!.parent));
  const [expanded, setExpanded] = createSignal(new Set<string>());
  let list!: HTMLDivElement;
  const select = (key: string) => {
    props.setQuery('');
    props.select(key);
    list.scrollTop = 0;
  };
  function expand(key: string) {
    const opened = new Set(expanded());
    for (let id = key; id; id = tree().branches.get(id)?.parent ?? '') opened.add(id);
    if (opened.size !== expanded().size) setExpanded(opened);
  }
  function reveal(key: string) {
    select(key);
    if (props.kind) props.setKind('');
    expand(key);
    queueMicrotask(() => list.querySelector<HTMLButtonElement>('[data-place="' + CSS.escape(key) + '"]')?.focus());
  }
  function toggle(key: string) {
    const branch = tree().branches.get(key)!;
    if (!expanded().has(key)) {
      expand(key);
      props.select(!branch.role || branch.role === 'owner' || branch.role === 'editor' ? key : 'all');
    } else {
      const opened = new Set(expanded());
      opened.delete(key);
      setExpanded(opened);
      if (props.filter === key || tree().branches.get(props.filter)?.parent === key) props.select('all');
    }
  }
  // Only reveal a newly opened or moved file. Autosave and visits must not
  // reopen a group that the reader just collapsed or jump the scroll position.
  const activeFile = createMemo(() => (browsing() ? w.head()?.id : undefined));
  const activePlace = createMemo(() => tree().home.get(activeFile() ?? ''));
  createEffect(
    on([activeFile, activePlace], ([id, place]) => {
      if (!id || place === undefined) return;
      expand(place);
      queueMicrotask(() => list.querySelector('.docs-row[aria-current]')?.scrollIntoView({ block: 'nearest' }));
    }),
  );
  function keys(e: KeyboardEvent) {
    if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !(e.target instanceof HTMLButtonElement))
      return;
    const item = e.target;
    if (!item.matches('[data-place],.docs-row') || (!e.key.startsWith('Arrow') && e.key !== 'Home' && e.key !== 'End'))
      return;
    const nodes = Array.from(list.querySelectorAll<HTMLButtonElement>('[data-place],.docs-row'));
    const i = nodes.indexOf(item);
    if (i < 0) return;
    let next: HTMLButtonElement | null | undefined;
    switch (e.key) {
      case 'Home':
        next = nodes[0];
        break;
      case 'End':
        next = nodes.at(-1);
        break;
      case 'ArrowDown':
        next = nodes[i + 1];
        break;
      case 'ArrowUp':
        next = nodes[i - 1];
        break;
      case 'ArrowRight':
        if (item.getAttribute('aria-expanded') === 'false') item.click();
        else if (item.hasAttribute('data-place'))
          next = item
            .closest('.docs-branch')
            ?.querySelector<HTMLButtonElement>(':scope > .docs-children :is([data-place],.docs-row)');
        break;
      case 'ArrowLeft':
        if (item.getAttribute('aria-expanded') === 'true') item.click();
        else next = item.closest('.docs-children')?.parentElement?.querySelector<HTMLButtonElement>('[data-place]');
        break;
      default:
        return;
    }
    e.preventDefault();
    next?.focus();
  }
  function file(id: string) {
    const path = () => {
      if (browsing()) return '';
      const branch = tree().branches.get(tree().home.get(id) ?? '');
      return branch ? [tree().branches.get(branch.parent)?.name, branch.name].filter(Boolean).join(' / ') : '';
    };
    const row = () => index().get(id)!;
    const selected = () => id === w.head()?.id;
    const title = () =>
      (selected() ? w.draft().title : row().title) ||
      t(row().dashboard ? 'sheetBoard' : row().spreadsheet ? 'sheetBlank' : 'blank');
    return (
      <div class="docs-entry" data-file={id} data-selected={selected()}>
        <button
          type="button"
          class="docs-row"
          title={title()}
          aria-description={t(row().dashboard ? 'sheetBoard' : row().spreadsheet ? 'sheetBook' : 'title')}
          aria-current={selected() ? 'page' : undefined}
          disabled={w.busy()}
          onClick={() => {
            if (view() === 'all' && props.filter !== 'all' && tree().home.get(id) !== props.filter) props.select('all');
            props.choose(id);
          }}
        >
          <ResourceIcon kind={resourceKind(row())} />
          <span>
            <span title={title()}>
              <Match value={title()} query={term()} />
            </span>
            <Show when={term() && search.hits().get(id)?.snippet}>
              {(snippet) => (
                <small class="docs-snippet">
                  <Match value={snippet()} query={term()} />
                </small>
              )}
            </Show>
            <small class="docs-file-meta">
              <Show when={row().pinned}>
                <Pin size={12} aria-label={t('pinned')} />
              </Show>
              <Show when={row().favorite}>
                <Star size={12} class="docs-star" fill="currentColor" aria-label={t('favorites')} />
              </Show>
              <Show when={!row().owner || row().shared}>
                <Users size={12} aria-label={t(row().owner ? 'members' : 'shared')} />
              </Show>
              <Show when={row().proposal_id}>
                <span role="img" aria-label={t('review')}>
                  <RediIcon size={16} still />
                </span>
              </Show>
              <Show when={path()}>
                {(name) => (
                  <span class="docs-file-place" title={name()}>
                    {name()}
                  </span>
                )}
              </Show>
              <time>
                {i18n.formatDateTime(props.filter === 'recent' ? row().visited! : row().updated, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
            </small>
          </span>
        </button>
        <Show when={props.write && !row().archived}>
          <OrganizePanel
            w={w}
            t={t}
            row={row()}
            title={title()}
            moved={(folder) => {
              if (!browsing()) return;
              expand(folder);
              if (props.filter !== 'all') props.select(folder || 'all');
              queueMicrotask(() =>
                list.querySelector<HTMLButtonElement>('[data-file="' + CSS.escape(id) + '"] .docs-row')?.focus(),
              );
            }}
          />
        </Show>
      </div>
    );
  }
  function Branch(propsForBranch: { id: string }) {
    const id = propsForBranch.id;
    const branch = () => tree().branches.get(id)!;
    const open = () => expanded().has(id);
    const count = () => tree().counts.get(id) ?? 0;
    const writable = () => props.write && (!branch().role || branch().role === 'owner' || branch().role === 'editor');
    const label = () => branch().name;
    return (
      <div class="docs-branch">
        <div class="docs-folder-row" data-selected={props.filter === id}>
          <button
            type="button"
            data-place={id}
            aria-label={label()}
            aria-description={t('all') + ' · ' + count()}
            aria-expanded={open()}
            onClick={() => toggle(id)}
            title={branch().role ? label() + ' · ' + t(branch().role!) : label()}
          >
            <ChevronRight class="docs-chevron" size={14} />
            <Show when={branch().space} fallback={<FolderArt open={open()} />}>
              <Building2 size={17} />
            </Show>
            <span>{label()}</span>
          </button>
          <div class="docs-folder-count">
            <small aria-hidden="true">{count()}</small>
            <Show when={writable()}>{props.creationMenu(id)}</Show>
          </div>
          <Show when={props.write && !branch().role}>
            <FolderPanel
              w={w}
              t={t}
              folder={branch()}
              reveal={reveal}
              removed={() => {
                // The old trigger no longer exists after deletion.
                const fallback =
                  list.querySelector<HTMLButtonElement>('.docs-row[aria-current], [data-place], .docs-row') ??
                  list.parentElement?.querySelector<HTMLButtonElement>('.docs-views [aria-pressed="true"]');
                fallback?.focus();
              }}
            />
          </Show>
          <Show when={props.write && branch().role === 'owner' && branch().space}>
            {(space) => <ManageSpace w={w} t={t} space={space()} />}
          </Show>
        </div>
        <Show when={open()}>
          <div class="docs-children" role="group" aria-label={label()}>
            <For each={branch().children}>{(child) => <Branch id={child} />}</For>
            <For each={tree().files.get(id)}>{file}</For>
            <Show when={!count() && !branch().children.length}>
              <small class="docs-tree-empty">{t('empty')}</small>
            </Show>
          </div>
        </Show>
      </div>
    );
  }
  return (
    <>
      <div class="docs-search">
        <Search size={15} aria-hidden="true" />
        <Input
          type="search"
          maxLength={160}
          onKeyDown={(e) => {
            if (e.isComposing) return;
            if (e.key === 'Escape') props.setQuery('');
            if (e.key === 'Enter' && rows().length && !search.busy()) props.choose(rows()[0].id);
          }}
          aria-label={t('search')}
          placeholder={t('search')}
          value={props.query}
          onInput={(e) => {
            if (view() === 'all' && props.filter !== 'all') props.select('all');
            props.setQuery(e.currentTarget.value);
          }}
        />
      </div>
      <div class="docs-views" role="group" aria-label={t('access')}>
        <For each={filters}>
          {([key, Icon]) => (
            <button
              class="docs-icon"
              type="button"
              title={t(key)}
              aria-label={t(key)}
              aria-pressed={view() === key}
              onClick={() => select(key)}
            >
              <Icon />
            </button>
          )}
        </For>
      </div>
      <div class="docs-group-label">
        <span>{t(view())}</span>
        <small aria-live="polite">
          {rows().length}
          {term() && search.more() ? '+' : ''}
        </small>
        <div class="docs-type-slot">
          <WorkspacePanel
            end
            class="docs-type"
            label={t('sheetFileType') + ' · ' + t(types[props.kind])}
            trigger={
              <>
                <Show when={props.kind || undefined} fallback={<ListFilter size={15} class="docs-filter-symbol" />}>
                  {(kind) => <ResourceIcon kind={kind()} size={17} />}
                </Show>
                <span>{t(types[props.kind])}</span>
                <ChevronDown size={12} />
              </>
            }
          >
            {(close) => (
              <For each={kinds}>
                {(kind) => (
                  <button
                    type="button"
                    aria-pressed={kind === props.kind}
                    onClick={() => {
                      props.setKind(kind);
                      close();
                    }}
                  >
                    <Show when={kind || undefined} fallback={<Files />}>
                      {(k) => <ResourceIcon kind={k()} size={21} />}
                    </Show>
                    {t(types[kind])}
                    <span class="docs-space" />
                    <Show when={props.kind === kind}>
                      <Check />
                    </Show>
                  </button>
                )}
              </For>
            )}
          </WorkspacePanel>
        </div>
        <Show when={props.write}>
          <AddSpace w={w} t={t} reveal={reveal} />
          <FolderPanel w={w} t={t} reveal={reveal} />
        </Show>
      </div>
      <div class="docs-rows" ref={list} onKeyDown={keys} aria-busy={!w.loaded() || search.busy()}>
        <Show when={browsing()} fallback={<For each={rows().map((r) => r.id)}>{file}</For>}>
          <For each={roots()}>{(id) => <Branch id={id} />}</For>
          <For each={tree().files.get('')}>{file}</For>
        </Show>
        <Show
          when={!rows().length && (!browsing() || !roots().length) && w.loaded() && !search.busy() && !search.failed()}
        >
          <p>{t('empty')}</p>
        </Show>
        <Show when={term()}>
          <Show when={search.busy()}>
            <p role="status">{i18n.t('common.status.loading')}</p>
          </Show>
          <Show when={search.failed()}>
            <Button size="sm" variant="ghost" onClick={search.retry}>
              {t('failed')} · {t('retry')}
            </Button>
          </Show>
          <Show when={search.more() && !search.failed() && !search.busy()}>
            <Button size="sm" variant="ghost" onClick={search.next}>
              {t('moreHits')}
            </Button>
          </Show>
        </Show>
      </div>
    </>
  );
}
