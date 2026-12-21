import { Button } from '@floegence/floe-webapp-core/ui';
import {
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LineChart,
  Pin,
  Plus,
  Search,
  Star,
  Table2,
  ArrowUpRight,
} from 'lucide-solid';
import { For, Show, createMemo, createSignal } from 'solid-js';
import { useI18n } from '../i18n';
import type { DocsWorkspace } from './workspace';
import type { Translate } from './BoardCanvas';

// The catalog reads library metadata only. Evaluating a workbook requires opening it explicitly.
export default function BoardHome(props: {
  w: DocsWorkspace;
  t: Translate;
  write: boolean;
  open: (id: string) => void;
  create: (book?: string) => void;
  sheet: () => void;
  import: () => void;
  join: () => void;
  retry: () => void;
}) {
  const { w, t } = props,
    i18n = useI18n();
  const [term, search] = createSignal('');
  const items = createMemo(() =>
    w
      .library()
      .filter((v) => !v.archived && (v.dashboard || v.spreadsheet))
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated),
  );
  const visible = createMemo(() =>
    items().filter((row) => row.title.toLowerCase().includes(term().trim().toLowerCase())),
  );
  const workbooks = () => items().some((v) => v.spreadsheet);
  const boards = () => items().some((v) => v.dashboard);
  return (
    <div class="board-home">
      <div class="board-library">
        <div class="board-top">
          <h1>
            <LayoutDashboard size={25} />
            {t('sheetBoards')}
          </h1>
          <Button size="sm" variant="ghost" disabled={w.busy()} onClick={props.join}>
            <KeyRound size={15} />
            {t('join')}
          </Button>
          <Show when={props.write}>
            <Button size="sm" variant="outline" disabled={w.busy()} onClick={props.import}>
              <FileSpreadsheet size={15} />
              {t('sheetExcelImport')}
            </Button>
            <Button size="sm" disabled={w.busy()} onClick={() => (workbooks() ? props.create() : props.sheet())}>
              <Plus size={15} />
              {t(workbooks() ? 'sheetNewBoard' : 'sheetNew')}
            </Button>
          </Show>
        </div>
        <Show when={w.failure()}>
          <button type="button" class="docs-retry" onClick={props.retry}>
            {t(w.failure()!)} · {t('retry')}
          </button>
        </Show>
        <Show when={w.loaded()} fallback={<p role="status">{t('sheetBusy')}</p>}>
          <Show when={!boards() && props.write}>
            <div class="board-intro">
              <LineChart size={30} />
              <span>{t('sheetBoardStart')}</span>
            </div>
          </Show>
          <Show when={items().length || !props.write}>
            <label class="board-search">
              <Search size={16} />
              <input
                type="search"
                maxLength={160}
                aria-label={t('sheetBoardFind')}
                placeholder={t('sheetBoardFind')}
                value={term()}
                onInput={(e) => search(e.currentTarget.value)}
              />
            </label>
            <Show when={!visible().length}>
              <p role="status">{t('sheetNoRows')}</p>
            </Show>
            <For each={[true, false]}>
              {(dashboard) => {
                const rows = createMemo(() => visible().filter((v) => !!v.dashboard === dashboard));
                return (
                  <Show when={rows().length}>
                    <h2>
                      {t(dashboard ? 'sheetBoards' : 'sheetView')} <span>{rows().length}</span>
                    </h2>
                    <div class="board-collection" data-books={!dashboard}>
                      <For each={rows()}>
                        {(row) => {
                          const title = row.title || t(dashboard ? 'sheetBoard' : 'sheetBlank');
                          return (
                            <div class="board-resource">
                              <button
                                type="button"
                                disabled={w.busy()}
                                title={title}
                                onClick={() => props.open(row.id)}
                              >
                                <span class="board-symbol">
                                  {dashboard ? <LayoutDashboard size={19} /> : <Table2 size={18} />}
                                </span>
                                <span>
                                  <strong>{title}</strong>
                                  <small>
                                    {i18n.formatDateTime(row.updated, {
                                      month: 'short',
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}{' '}
                                    · #{row.revision}
                                  </small>
                                </span>
                                <Show when={row.pinned}>
                                  <Pin size={14} aria-label={t('pinned')} />
                                </Show>
                                <Show when={row.favorite}>
                                  <Star size={14} class="docs-star" fill="currentColor" aria-label={t('favorites')} />
                                </Show>
                                <Show when={dashboard}>
                                  <ArrowUpRight size={16} />
                                </Show>
                              </button>
                              <Show when={!dashboard && props.write}>
                                <button
                                  type="button"
                                  class="docs-icon"
                                  disabled={w.busy()}
                                  title={t('sheetNewBoard')}
                                  aria-label={t('sheetNewBoard') + ' · ' + title}
                                  onClick={() => props.create(row.id)}
                                >
                                  <Plus size={17} />
                                </button>
                              </Show>
                            </div>
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                );
              }}
            </For>
          </Show>
        </Show>
      </div>
    </div>
  );
}
