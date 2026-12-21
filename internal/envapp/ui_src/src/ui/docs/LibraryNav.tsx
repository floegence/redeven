import { Button, Input } from '@floegence/floe-webapp-core/ui';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Ellipsis,
  Search,
  Files,
  FolderClosed,
  FolderPlus,
  Pin,
  PinOff,
  Sparkles,
  Star,
  Users,
} from 'lucide-solid';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { WorkspacePanel } from './WorkspacePanel';
import { ResourceIcon, resourceKind, type ResourceKind } from './ResourceIcon';
import { TeamNavigation } from './TeamSpaces';
import { createSearch, Match } from './search';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { createClientId } from '../utils/clientId';
import type { DocsWorkspace, Folder, Label, Summary } from './workspace';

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
          return (
            row.folder === filter ||
            (row.space && 's:' + row.space === filter) ||
            (row.team_folder && 'f:' + row.team_folder === filter)
          );
      }
    })
    .sort((a, b) =>
      filter === 'recent'
        ? (b.visited ?? 0) - (a.visited ?? 0)
        : Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated,
    );
}

type Task = { kind: 'folder' | 'remove'; folder: Folder } | { kind: 'organize'; id: string };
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
}) {
  const { w, t } = props;
  const i18n = useI18n();
  const [open, setOpen] = createSignal(true);
  const [task, setTask] = createSignal<Task>();
  const [name, setName] = createSignal('');
  const [pending, setPending] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const currentFolder = () => w.folders().find((f) => f.id === props.filter);
  const term = () => props.query.trim();
  const search = createSearch(
    w,
    term,
    () => props.filter,
    () => props.kind,
  );
  const rows = createMemo(() => {
    const visible = libraryRows(w.library(), props.filter, props.kind);
    if (!term()) return visible;
    const allowed = new Map(visible.map((r) => [r.id, r.revision]));
    return [...search.hits().values()].filter((r) => allowed.get(r.id) === r.revision);
  });
  const index = createMemo(() => new Map(w.library().map((row) => [row.id, row])));
  const select = (key: string) => {
    props.setQuery('');
    props.select(key);
  };
  function edit(folder: Folder = { id: createClientId(), name: '' }) {
    setName(folder.name);
    setTask({ kind: 'folder', folder });
  }
  function close() {
    if (!pending()) {
      setTask();
      setFailed(false);
    }
  }
  async function run(action: Promise<boolean>, done?: () => void) {
    setPending(true);
    setFailed(false);
    const ok = await action;
    setPending(false);
    if (ok) {
      close();
      done?.();
    } else setFailed(true);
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
          onInput={(e) => props.setQuery(e.currentTarget.value)}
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
              aria-pressed={props.filter === key}
              onClick={() => select(key)}
            >
              <Icon />
            </button>
          )}
        </For>
      </div>
      <TeamNavigation w={w} t={t} write={props.write} filter={props.filter} select={select} />
      <div class="docs-folders-head">
        <button type="button" aria-expanded={open()} onClick={() => setOpen(!open())}>
          {open() ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {t('folders')}
        </button>
        <Show when={props.write}>
          <button
            type="button"
            class="docs-icon"
            aria-label={t('newFolder')}
            title={t('newFolder')}
            onClick={() => edit()}
          >
            <FolderPlus />
          </button>
        </Show>
      </div>
      <Show when={open() && w.folders().length}>
        <div class="docs-folder-list">
          <For each={w.folders()}>
            {(folder) => (
              <div class="docs-folder-row" data-selected={folder.id === props.filter}>
                <button type="button" aria-pressed={folder.id === props.filter} onClick={() => select(folder.id)}>
                  <FolderClosed size={15} />
                  <span title={folder.name}>{folder.name}</span>
                </button>
                <Show when={props.write}>
                  <button
                    type="button"
                    class="docs-icon"
                    aria-label={t('editFolder') + ' · ' + folder.name}
                    title={t('editFolder')}
                    onClick={() => edit(folder)}
                  >
                    <Ellipsis />
                  </button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
      <div class="docs-group-label">
        <span>
          {w.destination(props.filter)?.folder?.name ??
            w.destination(props.filter)?.space.name ??
            currentFolder()?.name ??
            t(filters.find(([key]) => key === props.filter)?.[0] ?? 'all')}
        </span>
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
                <Show when={props.kind || undefined}>{(kind) => <ResourceIcon kind={kind()} size={17} />}</Show>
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
      </div>
      <div class="docs-rows" aria-busy={!w.loaded() || search.busy()}>
        <For
          each={rows().map((v) => v.id)}
          fallback={
            <Show when={w.loaded() && !search.busy() && !search.failed()}>
              <p>{t('empty')}</p>
            </Show>
          }
        >
          {(id) => {
            const row = () => index().get(id)!;
            const selected = () => id === w.head()?.id;
            const title = () =>
              (selected() ? w.draft().title : row().title) ||
              t(row().dashboard ? 'sheetBoard' : row().spreadsheet ? 'sheetBlank' : 'blank');
            return (
              <div class="docs-entry" data-selected={selected()}>
                <button
                  type="button"
                  class="docs-row"
                  title={title()}
                  aria-description={t(row().dashboard ? 'sheetBoard' : row().spreadsheet ? 'sheetBook' : 'title')}
                  aria-current={selected() ? 'page' : undefined}
                  disabled={w.busy()}
                  onClick={() => props.choose(id)}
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
                        <Sparkles size={12} class="docs-spark" aria-label={t('review')} />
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
                  <button
                    type="button"
                    class="docs-icon"
                    aria-label={t('organize') + ' · ' + title()}
                    title={t('organize')}
                    onClick={() => setTask({ kind: 'organize', id })}
                  >
                    <Ellipsis />
                  </button>
                </Show>
              </div>
            );
          }}
        </For>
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
      <Show when={task()} keyed>
        {(action) => {
          const kind = action.kind;
          const title = () =>
            kind === 'organize'
              ? t('organize')
              : kind === 'remove'
                ? t('removeFolder')
                : t(action.folder.name ? 'editFolder' : 'newFolder');
          return (
            <Dialog
              open
              onOpenChange={(v) => {
                if (!v) close();
              }}
              closeLabel={i18n.t('common.actions.close')}
              title={title()}
              class="max-w-sm"
            >
              <div class="docs-modal">
                {action.kind === 'organize' ? (
                  <Show when={index().get(action.id)} fallback={t('missing')}>
                    {(row) => (
                      <>
                        <strong>{row().title || t('blank')}</strong>
                        <div class="docs-place-buttons">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending()}
                            onClick={() => void run(w.organize(action.id, { favorite: !row().favorite }))}
                          >
                            <Star size={14} />
                            {t(row().favorite ? 'unfavorite' : 'favorite')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending()}
                            onClick={() => void run(w.organize(action.id, { pinned: !row().pinned }))}
                          >
                            {row().pinned ? <PinOff size={14} /> : <Pin size={14} />}
                            {t(row().pinned ? 'unpin' : 'pin')}
                          </Button>
                        </div>
                        <span>{t('move')}</span>
                        <div class="docs-places">
                          <For each={[{ id: '', name: t('unfiled') }, ...w.folders()]}>
                            {(f) => {
                              const active = () => (row().folder ?? '') === f.id;
                              return (
                                <button
                                  type="button"
                                  aria-pressed={active()}
                                  disabled={pending()}
                                  onClick={() =>
                                    active() ? close() : void run(w.organize(action.id, { folder: f.id }))
                                  }
                                >
                                  <FolderClosed size={15} />
                                  <span>{f.name}</span>
                                  <Show when={active()}>
                                    <Check size={15} />
                                  </Show>
                                </button>
                              );
                            }}
                          </For>
                        </div>
                      </>
                    )}
                  </Show>
                ) : action.kind === 'remove' ? (
                  <>
                    <strong>{action.folder.name}</strong>
                    <p>{t('removeHint')}</p>
                    <div class="docs-controls">
                      <Button variant="ghost" onClick={close}>
                        {i18n.t('common.actions.cancel')}
                      </Button>
                      <Button
                        variant="destructive"
                        loading={pending()}
                        onClick={() => void run(w.changeFolder(action.folder.id, action.folder.name))}
                      >
                        {t('removeFolder')}
                      </Button>
                    </div>
                  </>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!pending() && name().trim())
                        void run(w.changeFolder(action.folder.id, action.folder.name, name().trim()), () => {
                          setOpen(true);
                          select(action.folder.id);
                        });
                    }}
                  >
                    <Input
                      autofocus
                      aria-label={t('folderName')}
                      placeholder={t('folderName')}
                      maxLength={100}
                      value={name()}
                      onInput={(e) => setName(e.currentTarget.value)}
                    />
                    <div class="docs-controls">
                      <Show when={action.folder.name}>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pending()}
                          onClick={() => setTask({ ...action, kind: 'remove' })}
                        >
                          {t('removeFolder')}
                        </Button>
                      </Show>
                      <Button type="submit" loading={pending()} disabled={!name().trim()}>
                        {t('saveFolder')}
                      </Button>
                    </div>
                  </form>
                )}
                <Show when={failed()}>
                  <p role="alert">{t(kind === 'organize' ? 'failed' : 'folderFailed')}</p>
                </Show>
              </div>
            </Dialog>
          );
        }}
      </Show>
    </>
  );
}
