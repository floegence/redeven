import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { BoardPanel } from './BoardPanel';
import { type JSX, createSignal, createMemo, For, Show, Index, createEffect, on } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import {
  ArrowUpRight,
  Plus,
  Undo2,
  Redo2,
  Trash2,
  Ellipsis,
  History,
  Archive,
  Pencil,
  SlidersHorizontal,
  ChartNoAxesCombined,
  Check,
  Database,
} from 'lucide-solid';
import { ResourceIcon } from './ResourceIcon';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import {
  type Board,
  kinds,
  labels,
  reductions,
  operations,
  place,
  type Tile,
  type Indicator,
  validMetrics,
} from './board';
import { type DocsWorkspace, type Label } from './workspace';
import { BoardCanvas, type Translate } from './BoardCanvas';
import BoardSetup from './BoardSetup';
import { boardSources } from './boardSources';
import BoardRedi from './BoardRedi';
import { liveSource } from './liveSource';
import type { SheetLink } from './sheetLinks';
import { referenceMarkdown } from './References';
import './sheetAnalysis.css';

type Editor = 'metrics' | 'slicers' | 'source' | number;
function Configure(props: { board: Board; mode: Editor; t: Translate; apply: (b: Board) => void; close: () => void }) {
  const { t, board: b, mode } = props,
    i18n = useI18n(),
    fields = labels(b.source);
  const index = typeof mode === 'number' ? mode : -1,
    card = b.cards[index];
  const [kind, type] = createSignal<Tile['kind']>(card?.kind ?? 'column'),
    [metric, choose] = createSignal(card?.metric ?? 1),
    [by, dimension] = createSignal(card?.by || 1);
  const [date, setDate] = createSignal(b.date ?? 0);
  const [cards, setCards] = createSignal(b.cards);
  const [metrics, change] = createSignal(b.metrics),
    [filters, select] = createSignal(b.slicers);
  const update = (i: number, patch: Partial<Indicator>) =>
    change(metrics().map((v, n) => (i === n ? { ...v, ...patch } : v)));
  const operand = (i: number, n: number, choose: (n: number) => void) => (
    <select aria-label={t('sheetBoardMetric')} value={n} onChange={(e) => choose(Number(e.currentTarget.value))}>
      <For each={metrics().slice(0, i)}>
        {(m, k) => (
          <option value={k() + 1} selected={k() + 1 === n}>
            {m.name}
          </option>
        )}
      </For>
    </select>
  );
  const tile = () => place(b.cards, kind(), metric(), kind() === 'kpi' ? 0 : by(), index);
  const column = (value: number, fn: (n: number) => void, name: Label) => (
    <label>
      {t(name)}
      <select aria-label={t(name)} value={value} onChange={(e) => fn(Number(e.currentTarget.value))}>
        <For each={fields}>
          {(f, i) => (
            <option value={i() + 1} selected={i() + 1 === value}>
              {i() + 1} · {f}
            </option>
          )}
        </For>
      </select>
    </label>
  );
  function save() {
    if (b !== props.board) return;
    if (mode === 'metrics') props.apply({ ...b, cards: cards(), metrics: metrics() });
    else if (mode === 'slicers') props.apply({ ...b, date: date() || undefined, slicers: filters() });
    else {
      const next = tile();
      if (!next) return;
      const cards = b.cards.slice();
      cards[index] = next;
      props.apply({ ...b, cards });
    }
    props.close();
  }
  const stale = () => b !== props.board;
  return (
    <Dialog
      open
      title={t(
        mode === 'metrics'
          ? 'sheetBoardMetrics'
          : mode === 'slicers'
            ? 'sheetSlicer'
            : card
              ? 'sheetCard'
              : 'sheetAddCard',
      )}
      class={mode === 'metrics' ? 'max-w-3xl' : 'max-w-lg'}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v) props.close();
      }}
    >
      <div class="docs-modal sheets-fields board-config">
        <Show when={mode === 'metrics'}>
          <div class="board-metrics">
            <Index each={metrics()}>
              {(m, i) => (
                <div class="board-metric" data-derived={m().aggregate === 'calculated'}>
                  <label>
                    {t('sheetName')}
                    <input
                      maxLength={80}
                      value={m().name}
                      onInput={(e) => update(i, { name: e.currentTarget.value })}
                    />
                  </label>
                  <Show
                    when={m().aggregate === 'calculated'}
                    fallback={column(m().field, (field) => update(i, { field }), 'sheetValue')}
                  >
                    <div class="board-expression">
                      <span>{t('sheetDerived')}</span>
                      <div>
                        {operand(i, m().field, (field) => update(i, { field }))}
                        <select
                          aria-label={t('sheetOperator')}
                          value={m().op}
                          onChange={(e) => update(i, { op: e.currentTarget.value as Indicator['op'] })}
                        >
                          <For each={operations}>
                            {(op) => (
                              <option value={op} selected={op === m().op}>
                                {op}
                              </option>
                            )}
                          </For>
                        </select>
                        {operand(i, m().operand!, (operand) => update(i, { operand }))}
                      </div>
                    </div>
                  </Show>
                  <label>
                    {t('sheetAggregate')}
                    <select
                      value={m().aggregate}
                      onChange={(e) => {
                        const aggregate = e.currentTarget.value as Indicator['aggregate'];
                        update(
                          i,
                          aggregate === 'calculated'
                            ? { aggregate, field: 1, op: '/', operand: Math.min(i, 2) }
                            : {
                                aggregate,
                                field: m().aggregate === 'calculated' ? 1 : m().field,
                                op: undefined,
                                operand: undefined,
                              },
                        );
                      }}
                    >
                      <For each={Object.keys(reductions) as Indicator['aggregate'][]}>
                        {(a) => (
                          <option disabled={a === 'calculated' && i === 0} value={a} selected={a === m().aggregate}>
                            {t(reductions[a])}
                          </option>
                        )}
                      </For>
                    </select>
                  </label>
                  <button
                    class="docs-icon"
                    type="button"
                    disabled={
                      metrics().length <= 1 ||
                      metrics().some(
                        (v) => v.aggregate === 'calculated' && (v.field === i + 1 || v.operand === i + 1),
                      ) ||
                      cards().some((c) => c.metric === i + 1)
                    }
                    aria-label={t('sheetRemoveRule')}
                    onClick={() => {
                      change(
                        metrics()
                          .filter((_, n) => n !== i)
                          .map((v) =>
                            v.aggregate === 'calculated'
                              ? {
                                  ...v,
                                  field: v.field > i + 1 ? v.field - 1 : v.field,
                                  operand: v.operand! > i + 1 ? v.operand! - 1 : v.operand,
                                }
                              : v,
                          ),
                      );
                      setCards(cards().map((c) => (c.metric > i + 1 ? { ...c, metric: c.metric - 1 } : c)));
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </Index>
          </div>
          <Show when={!validMetrics(metrics())}>
            <p role="alert">{t('sheetBoardFields')}</p>
          </Show>
          <Show when={metrics().some((v) => v.aggregate === 'calculated')}>
            <small>{t('sheetDerivedHint')}</small>
          </Show>
          <Button
            size="sm"
            variant="outline"
            disabled={metrics().length >= 12}
            onClick={() => change([...metrics(), { name: '', aggregate: 'sum', field: 1 }])}
          >
            <Plus size={15} />
            {t('sheetAddMetric')}
          </Button>
        </Show>
        <Show when={mode === 'slicers'}>
          <label>
            {t('sheetDateField')}
            <select aria-label={t('sheetDateField')} value={date()} onChange={(e) => setDate(+e.currentTarget.value)}>
              <option value={0}>{t('sheetNone')}</option>
              <For each={fields}>
                {(s, i) => (
                  <option selected={i() + 1 === date()} value={i() + 1}>
                    {i() + 1} · {s}
                  </option>
                )}
              </For>
            </select>
          </label>
          <div class="board-choices">
            <For each={fields}>
              {(f, i) => (
                <label data-active={filters().includes(i() + 1)}>
                  <input
                    type="checkbox"
                    checked={filters().includes(i() + 1)}
                    disabled={filters().length >= 4 && !filters().includes(i() + 1)}
                    onChange={(e) =>
                      select(e.currentTarget.checked ? [...filters(), i() + 1] : filters().filter((n) => n !== i() + 1))
                    }
                  />
                  {i() + 1} · {f}
                </label>
              )}
            </For>
          </div>
          <small>{filters().length} / 4</small>
        </Show>
        <Show when={typeof mode === 'number'}>
          <div class="board-types">
            <For each={Object.keys(kinds) as Tile['kind'][]}>
              {(v) => (
                <button type="button" aria-pressed={v === kind()} onClick={() => type(v)}>
                  {t(kinds[v])}
                </button>
              )}
            </For>
          </div>
          <label>
            {t('sheetBoardMetric')}
            <select
              aria-label={t('sheetBoardMetric')}
              value={metric()}
              onChange={(e) => choose(Number(e.currentTarget.value))}
            >
              <For each={metrics()}>
                {(m, i) => (
                  <option value={i() + 1} selected={metric() === i() + 1}>
                    {m.name} · {t(reductions[m.aggregate])}
                  </option>
                )}
              </For>
            </select>
          </label>
          <Show when={kind() !== 'kpi'}>{column(by(), dimension, 'sheetGroupRows')}</Show>
        </Show>
        <Show when={stale()}>
          <p role="alert">{t('jointStale')}</p>
        </Show>
        <div class="docs-controls">
          <Show when={card && b.cards.length > 1}>
            <Button
              size="sm"
              disabled={stale()}
              variant="ghost"
              onClick={() => {
                props.apply({ ...b, cards: b.cards.filter((_, i) => i !== index) });
                props.close();
              }}
            >
              <Trash2 size={14} />
              {t('sheetRemoveCard')}
            </Button>
          </Show>
          <span class="docs-space" />
          <Button size="sm" variant="ghost" onClick={props.close}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button
            size="sm"
            disabled={stale() || !validMetrics(metrics()) || (typeof mode === 'number' && !tile())}
            onClick={save}
          >
            {t('sheetApply')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
export function EmbeddedBoard(props: { w: DocsWorkspace; id: string; t: Translate }) {
  const { w, t } = props;
  const design = liveSource(w, () => props.id, true);
  return (
    <Show
      when={design.snapshot()?.board}
      keyed
      fallback={<small>{t(design.failed() ? 'sheetSourceMissing' : 'sheetBusy')}</small>}
    >
      {(board) => {
        const source = boardSources(w, () => board.source);
        return (
          <Show
            when={source.snapshot()}
            keyed
            fallback={<small>{t(source.failed() ? 'sheetSourceMissing' : 'sheetBusy')}</small>}
          >
            {(doc) => (
              <div class="board-embed">
                <div class="sheet-live-byline">
                  <ResourceIcon kind="dashboard" size={18} />
                  <span title={design.snapshot()?.title}>{design.snapshot()?.title || t('sheetBoard')}</span>
                  <small>
                    {doc.title} · #{doc.revision}
                  </small>
                </div>
                <BoardCanvas board={board} books={source.books()} t={t} />
              </div>
            )}
          </Show>
        );
      }}
    </Show>
  );
}
export default function Dashboard(props: {
  header: (tools: JSX.Element) => JSX.Element;
  history: () => void;
  archive?: () => void;
  w: DocsWorkspace;
  t: Translate;
  execute: boolean;
  follow: (id: string, target?: SheetLink) => void;
  created: () => void;
}) {
  const { w, t } = props;
  const board = () => w.draft().board!;
  const source = boardSources(w, () => board().source);
  const [generating, generate] = createSignal(false);
  const [editing, edit] = createSignal(false),
    [mode, open] = createSignal<Editor>(),
    [past, undo] = createSignal<Board[]>([]),
    [future, redo] = createSignal<Board[]>([]);
  const authorized = () => w.editable() && !w.remote();
  const enabled = () => authorized() && !!source.snapshot();
  createEffect(
    on(
      () => w.head()?.revision,
      () => {
        if (!w.dirty() && w.head()?.board !== w.draft().board) return;
        undo([]);
        redo([]);
      },
      { defer: true },
    ),
  );
  createEffect(() => {
    if (!authorized()) {
      edit(false);
      generate(false);
      open();
    }
  });
  function apply(next: Board) {
    if (!authorized() || (!enabled() && mode() !== 'source')) return;
    undo([...past().slice(-29), board()]);
    redo([]);
    w.update({ board: next });
  }
  function travel(back: boolean) {
    if (!enabled()) return;
    const list = back ? past() : future();
    if (!list.length) return;
    if (back) {
      undo(list.slice(0, -1));
      redo([...future(), board()]);
    } else {
      redo(list.slice(0, -1));
      undo([...past(), board()]);
    }
    w.update({ board: list.at(-1) });
  }
  async function report() {
    const current = w.head()!;
    if (!(await w.flush()) || w.head()?.id !== current.id || !enabled()) return;
    const title = w.draft().title || t('sheetBoard');
    if (
      await w.create(false, {
        title: Array.from(title + ' · ' + t('sheetReport'))
          .slice(0, 240)
          .join(''),
        markdown: referenceMarkdown(t('sheetBoard'), current.id + '/dashboard') + '\n',
      })
    )
      props.created();
  }
  const active = createMemo(() => editing() && enabled());
  return (
    <div class="board-workspace">
      {props.header(
        <div class="board-actions">
          <Show when={enabled()}>
            <Show
              when={active()}
              fallback={
                <>
                  <Show when={!w.rejectedBoard() && props.execute && source.ready()?.every((v) => v.editable)}>
                    <button
                      type="button"
                      class="board-redi"
                      title={t('sheetBoardGenerate')}
                      aria-label={t('sheetBoardGenerate')}
                      onClick={async () => {
                        if ((await w.flush()) && enabled()) generate(true);
                      }}
                    >
                      <RediIcon size={20} />
                      <span>{t('sheetBoardGenerate')}</span>
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="board-edit"
                    title={t('sheetBoardDesign')}
                    aria-label={t('sheetBoardDesign')}
                    onClick={() => edit(true)}
                  >
                    <Pencil />
                    <span>{t('sheetBoardDesign')}</span>
                  </button>
                </>
              }
            >
              <button
                type="button"
                class="board-edit"
                title={t('sheetAddCard')}
                aria-label={t('sheetAddCard')}
                disabled={board().cards.length >= 16}
                onClick={() => open(board().cards.length)}
              >
                <Plus />
                <span>{t('sheetAddCard')}</span>
              </button>
              <button
                type="button"
                class="board-done"
                title={t('sheetBoardDone')}
                aria-label={t('sheetBoardDone')}
                onClick={() => edit(false)}
              >
                <Check />
                <span>{t('sheetBoardDone')}</span>
              </button>
            </Show>
          </Show>
          <BoardPanel label={t('sheetNextTools')} end class="docs-icon board-more" trigger={<Ellipsis />}>
            {(close) => (
              <div class="board-menu">
                <Show when={source.snapshot()}>
                  {(v) => {
                    const tab = () => v().workbook?.sheets.find((s) => s.id === board().source.from.tab)?.name;
                    const name = () => [...new Set([v().title || t('sheetBlank'), tab()])].filter(Boolean).join(' · ');
                    return (
                      <button
                        type="button"
                        class="board-origin"
                        title={source
                          .ready()
                          ?.map((d) => d.title + ' #' + d.revision)
                          .join(' · ')}
                        onClick={() => {
                          close();
                          const s = board().source;
                          props.follow(s.book, { id: s.book, tab: s.from.tab, kind: 'range', key: s.from.range });
                        }}
                      >
                        <Database />
                        <span>
                          {t('sheetBoardSource')}
                          <small>
                            {name()} · #{v().revision}
                            {(source.ready()?.length ?? 0) > 1 ? ' +' + (source.ready()!.length - 1) : ''}
                          </small>
                        </span>
                        <ArrowUpRight />
                      </button>
                    );
                  }}
                </Show>
                <Show when={enabled() && !w.rejectedBoard()}>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      void report();
                    }}
                  >
                    <ResourceIcon kind="document" size={18} />
                    {t('sheetReport')}
                  </button>
                </Show>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    props.history();
                  }}
                >
                  <History />
                  {t('history')}
                </button>
                <Show when={props.archive}>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      props.archive?.();
                    }}
                  >
                    <Archive />
                    {t('archive')}
                  </button>
                </Show>
              </div>
            )}
          </BoardPanel>
        </div>,
      )}
      <div class="board-body">
        <Show when={active()}>
          <div class="board-design-tools">
            <button
              type="button"
              disabled={!past().length}
              title={t('sheetUndo')}
              aria-label={t('sheetUndo')}
              onClick={() => travel(true)}
            >
              <Undo2 />
            </button>
            <button
              type="button"
              disabled={!future().length}
              title={t('sheetRedo')}
              aria-label={t('sheetRedo')}
              onClick={() => travel(false)}
            >
              <Redo2 />
            </button>
            <button
              type="button"
              onClick={() => open('source')}
              title={t('sheetBoardSource')}
              aria-label={t('sheetBoardSource')}
            >
              <Database />
              <span>{t('sheetBoardSource')}</span>
            </button>
            <button
              type="button"
              onClick={() => open('metrics')}
              title={t('sheetBoardMetrics')}
              aria-label={t('sheetBoardMetrics')}
            >
              <ChartNoAxesCombined />
              <span>{t('sheetBoardMetrics')}</span>
            </button>
            <button
              type="button"
              onClick={() => open('slicers')}
              title={t('sheetSlicer')}
              aria-label={t('sheetSlicer')}
            >
              <SlidersHorizontal />
              <span>{t('sheetSlicer')}</span>
            </button>
            <small>{t('sheetCardHint')}</small>
          </div>
        </Show>
        <Show
          when={source.snapshot()}
          fallback={
            <div class="board-notice" role="status">
              <ResourceIcon kind="dashboard" size={32} />
              <Show when={!w.rejectedBoard()}>{t(source.failed() ? 'sheetSourceMissing' : 'sheetBusy')}</Show>
              <Show when={source.failed() && authorized()}>
                <Button size="sm" onClick={() => open('source')}>
                  <Database size={14} />
                  {t('sheetBoardSource')}
                </Button>
              </Show>
              <Show when={source.failed() && !w.rejectedBoard()}>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void w.refresh();
                    source.retry();
                  }}
                >
                  {t('retry')}
                </Button>
              </Show>
            </div>
          }
        >
          {(_snapshot) => (
            <BoardCanvas
              board={board()}
              books={source.books()}
              repairSource={authorized() ? () => open('source') : undefined}
              sourceWarning={!!w.rejectedBoard()}
              followRow={(y) => {
                const s = board().source;
                const key = s.from.range.replace(/[0-9]+/g, String(y));
                props.follow(s.book, { id: s.book, tab: s.from.tab, kind: 'range', key });
              }}
              t={t}
              edit={active() ? open : undefined}
              layout={(cards) => apply({ ...board(), cards })}
            />
          )}
        </Show>
      </div>
      <Show when={generating() && props.execute && enabled() && source.ready()?.every((v) => v.editable)}>
        <BoardRedi
          w={w}
          t={t}
          docs={source.ready()!}
          books={source.books()}
          close={() => generate(false)}
          apply={(next) => {
            apply(next);
            generate(false);
            edit(true);
          }}
        />
      </Show>
      <Show when={mode() !== undefined && (active() || (mode() === 'source' && authorized()))}>
        <Show
          when={mode() === 'source'}
          fallback={<Configure mode={mode()!} t={t} board={board()} apply={apply} close={() => open()} />}
        >
          <BoardSetup
            w={w}
            t={t}
            launch={{
              book: board().source.book,
              tab: board().source.from.tab,
              range: board().source.from.range,
              existing: board(),
            }}
            execute={props.execute}
            replace={(next) => {
              apply(next);
              edit(true);
            }}
            close={() => {
              open();
              generate(false);
            }}
            created={props.created}
          />
        </Show>
      </Show>
    </div>
  );
}
