import { createMemo, createSignal, For, Index, Show, createEffect, on, onCleanup } from 'solid-js';
import {
  CalendarDays,
  ListFilter,
  ArrowUpLeft,
  ChevronLeft,
  ChevronRight,
  ArrowDownRight,
  GripHorizontal,
  Grip,
  Search,
  Settings2,
  SlidersHorizontal,
  X,
  ChevronDown,
  Check,
} from 'lucide-solid';
import { useI18n } from '../i18n';
import { Plot } from './SheetCharts';
import { labels, moved, reductions, type Board, type Tile } from './board';
import { boardTask } from './boardTask';
import { detailSize, previous, type Slice, type Filters, type Period } from './boardEngine';
import type { Label } from './workspace';
import type { Workbook } from './workbook';
import './sheetDetails.css';
import './dashboard.css';
export type Translate = (key: Label) => string;
function Slicer(props: { title: string; value?: string; choices: string[]; set: (v?: string) => void; t: Translate }) {
  const { t } = props;
  const [open, show] = createSignal(false),
    [term, query] = createSignal(''),
    [limit, more] = createSignal(60);
  const items = createMemo(() => props.choices.filter((v) => v.toLowerCase().includes(term().trim().toLowerCase())));
  let menu!: HTMLDivElement, button!: HTMLButtonElement, input!: HTMLInputElement;
  function close() {
    show(false);
    query('');
    more(60);
  }
  function choose(value?: string) {
    props.set(value);
    close();
    button.focus({ preventScroll: true });
  }
  createEffect(() => {
    if (!open()) return;
    input.focus({ preventScroll: true });
    const panel = input.parentElement!;
    const bound = menu.closest('.board-toolbar')!.getBoundingClientRect();
    if (panel.getBoundingClientRect().right > bound.right) panel.style.insetInline = 'auto 0';
    const outside = (e: PointerEvent) => {
      if (!menu.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    onCleanup(() => document.removeEventListener('pointerdown', outside, true));
  });
  return (
    <div
      class="board-select"
      ref={menu}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
          button.focus();
        }
      }}
      onFocusOut={(e) => {
        if (e.relatedTarget && !menu.contains(e.relatedTarget as Node)) close();
      }}
    >
      <button
        type="button"
        ref={button}
        aria-label={props.title}
        aria-expanded={open()}
        data-active={props.value !== undefined}
        onClick={() => (open() ? close() : show(true))}
      >
        <SlidersHorizontal size={14} />
        <span>{props.title}</span>
        <b>{props.value === undefined ? t('sheetShowAll') : props.value || '—'}</b>
        <ChevronDown size={13} />
      </button>
      <Show when={open()}>
        <div
          class="board-options"
          onMouseDown={(e) => {
            if ((e.target as Element).closest('button')) e.preventDefault();
          }}
        >
          <input
            ref={input}
            type="search"
            aria-label={t('sheetFilterValues')}
            placeholder={t('sheetFilterValues')}
            value={term()}
            onInput={(e) => {
              query(e.currentTarget.value);
              more(60);
            }}
          />
          <For each={[undefined, ...items().slice(0, limit())]}>
            {(v) => (
              <button type="button" aria-pressed={props.value === v} onClick={() => choose(v)}>
                <span>{v === undefined ? t('sheetShowAll') : v || '—'}</span>
                <Show when={props.value === v}>
                  <Check size={15} />
                </Show>
              </button>
            )}
          </For>
          <Show when={limit() < items().length}>
            <button type="button" onClick={() => more((n) => n + 60)}>
              {t('more')}
            </button>
          </Show>
        </div>
      </Show>
    </div>
  );
}
function Diagram(props: {
  data: Slice;
  tile: Tile;
  name: string;
  unit?: string;
  t: Translate;
  selected?: string;
  pick: (label: string) => void;
  number: (n: number) => string;
}) {
  const { t } = props;
  const locale = useI18n();
  const series = createMemo(() => {
    const values = props.data.points.map((p) => p.value),
      min = Math.min(0, ...values),
      max = Math.max(0, ...values),
      total = values.reduce((a, b) => a + b, 0);
    if (
      !values.length ||
      !Number.isFinite(max - min) ||
      (props.tile.kind === 'donut' && (min < 0 || total <= 0 || !Number.isFinite(total)))
    )
      return;
    return {
      series: [props.name],
      points: props.data.points.map((p) => ({ label: p.label || '—', numbers: [p.value] })),
      min,
      max: max === min ? 1 : max,
      total,
    };
  });
  const sorted = createMemo(() => [...props.data.points].sort((a, b) => b.value - a.value));
  return (
    <Show
      when={series()}
      keyed
      fallback={
        <div class="board-notice">
          {t(
            props.data.overflow
              ? 'sheetTooManyGroups'
              : props.tile.kind === 'donut' && props.data.points.length
                ? 'sheetDonutHint'
                : 'sheetNoRows',
          )}
        </div>
      }
    >
      {(d) => (
        <Show
          when={props.tile.kind === 'bar'}
          fallback={
            <Plot
              data={d}
              unit={props.unit}
              center={
                props.data.total === undefined
                  ? '—'
                  : new Intl.NumberFormat(locale.locale(), { notation: 'compact', maximumSignificantDigits: 3 }).format(
                      props.data.total,
                    ) + (props.unit ?? '')
              }
              kind={props.tile.kind === 'bar' || props.tile.kind === 'kpi' ? 'column' : props.tile.kind}
              pick={(i) => props.pick(props.data.points[i].label)}
              selected={
                props.selected === undefined
                  ? undefined
                  : props.data.points.findIndex((p) => p.label === props.selected)
              }
            />
          }
        >
          <div class="board-rank">
            <For each={sorted()}>
              {(p) => (
                <button
                  type="button"
                  title={p.label}
                  aria-pressed={props.selected === p.label}
                  onClick={() => props.pick(p.label)}
                >
                  <span>{p.label || '—'}</span>
                  <b>{props.number(p.value)}</b>
                  <i>
                    <span style={{ width: (Math.abs(p.value) / Math.max(d.max, -d.min)) * 100 + '%' }} />
                  </i>
                </button>
              )}
            </For>
          </div>
        </Show>
      )}
    </Show>
  );
}
export function BoardCanvas(props: {
  board: Board;
  books: Record<string, Workbook>;
  followRow?: (y: number) => void;
  t: Translate;
  edit?: (i: number) => void;
  layout?: (tiles: Tile[]) => void;
  ready?: (ok: boolean) => void;
}) {
  const { t } = props,
    i18n = useI18n();
  const nf = createMemo(() => new Intl.NumberFormat(i18n.locale(), { maximumFractionDigits: 3 }));
  const [origin, highlight] = createSignal<number>();
  const [filters, set] = createSignal<Filters>({}),
    [query, search] = createSignal('');
  const [period, setPeriod] = createSignal<Period | null>();
  const [page, paginate] = createSignal<number>();
  type Step = { index: number; from: number; by: number; value: string; filters: Filters };
  const [path, route] = createSignal<Step[]>([]);
  const drill = () => path().at(-1);
  const by = (i: number) => (drill()?.index === i ? drill()!.by : (props.board.cards[i]?.by ?? 0));
  function down(field: number) {
    const i = origin();
    if (i === undefined || !field || filters()[field] !== undefined) return;
    const from = by(i);
    route([...path(), { index: i, from, by: field, value: filters()[from], filters: filters() }]);
    highlight();
  }
  function up() {
    const last = drill();
    if (!last) return;
    route(path().slice(0, -1));
    highlight(last.index);
    set(last.filters);
  }
  const reset = () => {
    route([]);
    highlight();
    set({});
    search('');
  };
  createEffect(
    on(
      [() => props.board.source, () => props.board.date, () => props.board.cards.map((c) => c.by).join(',')],
      () => {
        reset();
        setPeriod(undefined);
      },
      {
        defer: true,
      },
    ),
  );
  createEffect(on([period, filters, query], () => paginate((n) => (n === undefined ? undefined : 0)), { defer: true }));
  const headings = createMemo(() => labels(props.board.source));
  const task = boardTask(
    () => props.books,
    () => props.board,
    () => ({ filters: filters(), query: query(), origin: origin(), period: period(), page: page(), drill: drill() }),
  );
  const activePeriod = () => (period() === null ? undefined : (period() ?? task.result()?.period));
  function changeDate(field: keyof Period, value: string) {
    const p = activePeriod();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !p) return;
    const next = { ...p, [field]: value };
    if (next.start > next.end) next[field === 'start' ? 'end' : 'start'] = value;
    setPeriod(next);
  }
  const percent = createMemo(
    () =>
      new Intl.NumberFormat(i18n.locale(), { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }),
  );
  const comparison = (now: number | undefined, then: number | undefined, months: number, name: Label, unit: string) => {
    const growth = now !== undefined && then !== undefined && then !== 0 ? (now - then) / Math.abs(then) : undefined;
    const p = task.result()?.comparison;
    const prior = p && previous(p, months);
    return (
      <span
        title={
          prior ? prior.start + ' – ' + prior.end + ' · ' + (then === undefined ? '—' : nf().format(then) + unit) : ''
        }
      >
        {t(name)}{' '}
        <b data-direction={Math.sign(growth ?? 0)}>{Number.isFinite(growth) ? percent().format(growth!) : '—'}</b>
      </span>
    );
  };
  createEffect(() => props.ready?.(!!task.result() && !task.failure() && !task.pending()));
  function pick(f: number, v?: string, index?: number) {
    if (path().some((s) => s.from === f)) route([]);
    const copy = { ...filters() };
    if (v === undefined || copy[f] === v) delete copy[f];
    else copy[f] = v;
    highlight(copy[f] === undefined ? undefined : index);
    set(copy);
  }
  const [positions, preview] = createSignal<Tile[]>();
  let grid!: HTMLDivElement;
  const box = (i: number) => positions()?.[i] ?? props.board.cards[i];
  let drag: { id: number; x: number; y: number; board: Board; index: number; resize: boolean } | undefined;
  function cancel() {
    drag = undefined;
    preview(undefined);
  }
  function handle(index: number, resize: boolean) {
    const title = t(resize ? 'sheetResizeCard' : 'sheetMoveCard');
    return (
      <button
        type="button"
        class={resize ? 'board-resize' : 'board-drag'}
        title={title}
        aria-label={title}
        onPointerDown={(e) => {
          if (e.button !== 0 || drag) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, board: props.board, index, resize };
        }}
        onPointerMove={(e) => {
          if (!drag || drag.id !== e.pointerId) return;
          const dx = Math.round(((e.clientX - drag.x) * 12) / (grid.clientWidth + 14)),
            dy = Math.round((e.clientY - drag.y) / 60);
          preview(moved(drag.board.cards, index, dx, dy, resize));
        }}
        onPointerUp={(e) => {
          if (drag?.id !== e.pointerId) return;
          const tiles = positions();
          if (tiles && drag.board === props.board) props.layout?.(tiles);
          cancel();
        }}
        onLostPointerCapture={cancel}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            cancel();
            return;
          }
          const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
            dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
          if (!dx && !dy) return;
          e.preventDefault();
          const next = moved(props.board.cards, index, dx, dy, resize);
          if (next) props.layout?.(next);
        }}
      >
        {resize ? <ArrowDownRight size={16} /> : <Grip size={16} />}
      </button>
    );
  }
  return (
    <div class="board-canvas" data-period={!!activePeriod()} aria-busy={task.pending()}>
      <Show
        when={!task.failure()}
        fallback={
          <div class="board-notice" role="status">
            {t(task.failure()!)}
            <button type="button" onClick={task.retry}>
              {t('retry')}
            </button>
          </div>
        }
      >
        <Show when={props.board.date}>
          <div class="bi-calendar">
            <CalendarDays size={15} />
            <strong>{headings()[props.board.date! - 1]}</strong>
            <button
              type="button"
              class="bi-mode"
              aria-pressed={period() === undefined}
              onClick={() => setPeriod(undefined)}
            >
              {t('sheetLatest')}
            </button>
            <button type="button" class="bi-mode" aria-pressed={period() === null} onClick={() => setPeriod(null)}>
              {t('sheetShowAll')}
            </button>
            <Show when={activePeriod()}>
              <div class="bi-range">
                <input
                  aria-label={t('sheetStartDate')}
                  type="date"
                  value={activePeriod()!.start}
                  onChange={(e) => changeDate('start', e.currentTarget.value)}
                />
                <span>–</span>
                <input
                  aria-label={t('sheetEndDate')}
                  type="date"
                  value={activePeriod()!.end}
                  onChange={(e) => changeDate('end', e.currentTarget.value)}
                />
              </div>
            </Show>
            <Show when={task.result()?.invalid}>
              <small>
                {t('sheetInvalidDates')} · {task.result()?.invalid}
              </small>
            </Show>
          </div>
        </Show>
        <div class="board-toolbar">
          <label class="board-search">
            <Search size={15} />
            <input
              aria-label={t('sheetGlobal')}
              type="search"
              value={query()}
              placeholder={t('sheetGlobal')}
              onInput={(e) => search(e.currentTarget.value)}
            />
          </label>
          <For each={props.board.slicers}>
            {(field) => (
              <Slicer
                t={t}
                title={headings()[field - 1]}
                choices={task.result()?.choices[field] ?? []}
                value={filters()[field]}
                set={(v) => pick(field, v)}
              />
            )}
          </For>
          <For
            each={Object.keys(filters())
              .map(Number)
              .filter((v) => !props.board.slicers.includes(v))}
          >
            {(f) => (
              <button type="button" class="board-chip" onClick={() => pick(f)}>
                {headings()[f - 1]} · {filters()[f] || '—'}
                <X size={14} />
              </button>
            )}
          </For>
          <Show when={query() || Object.keys(filters()).length}>
            <button type="button" class="board-clear" onClick={reset}>
              {t('sheetClearFilter')}
            </button>
          </Show>
          <small role="status">
            {task.pending() ? t('sheetBusy') : t('sheetRecords') + ' · ' + nf().format(task.result()?.count ?? 0)}
          </small>
          <button
            type="button"
            class="board-chip bi-inspect"
            aria-expanded={page() !== undefined}
            onClick={() => paginate(page() === undefined ? 0 : undefined)}
          >
            <ListFilter size={15} />
            {t('sheetDetails')}
          </button>
        </div>
        <Show when={origin() !== undefined || path().length}>
          <div class="bi-drill">
            <Show when={path().length}>
              <button type="button" class="board-chip" onClick={up}>
                <ArrowUpLeft size={14} />
                {t('sheetDrillUp')}
              </button>
            </Show>
            <For each={path()}>
              {(step) => (
                <span>
                  {headings()[step.from - 1]} · {step.value || '—'} <ChevronRight size={13} />
                </span>
              )}
            </For>
            <Show when={origin() !== undefined}>
              <strong>
                {headings()[by(origin()!) - 1]} · {filters()[by(origin()!)] || '—'}
              </strong>
              <select
                aria-label={t('sheetDrill')}
                value=""
                onChange={(e) => {
                  const target = +e.currentTarget.value;
                  e.currentTarget.value = '';
                  down(target);
                }}
              >
                <option value="">{t('sheetDrill')}</option>
                <For each={headings()}>
                  {(name, i) => (
                    <option value={i() + 1} disabled={filters()[i() + 1] !== undefined}>
                      {i() + 1} · {name}
                    </option>
                  )}
                </For>
              </select>
            </Show>
          </div>
        </Show>
        <Show when={page() !== undefined}>
          <div class="bi-detail">
            <div class="docs-controls">
              <strong>{t('sheetDetails')}</strong>
              <span class="docs-space" />
              <button
                type="button"
                class="docs-icon"
                aria-label={t('sheetPrev')}
                disabled={task.pending() || page() === 0}
                onClick={() => paginate(page()! - 1)}
              >
                <ChevronLeft size={15} />
              </button>
              <span>
                {page()! + 1} / {Math.max(1, Math.ceil((task.result()?.count ?? 0) / detailSize))}
              </span>
              <button
                type="button"
                class="docs-icon"
                aria-label={t('sheetNext')}
                disabled={task.pending() || (page()! + 1) * detailSize >= (task.result()?.count ?? 0)}
                onClick={() => paginate(page()! + 1)}
              >
                <ChevronRight size={15} />
              </button>
              <button
                type="button"
                class="docs-icon"
                aria-label={i18n.t('common.actions.close')}
                onClick={() => paginate()}
              >
                <X size={15} />
              </button>
            </div>
            <div class="bi-table">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <For each={headings()}>
                      {(name, i) => (
                        <th title={name}>
                          {i() + 1} · {name}
                        </th>
                      )}
                    </For>
                  </tr>
                </thead>
                <tbody>
                  <For each={task.pending() ? [] : task.result()?.detail}>
                    {(record) => (
                      <tr>
                        <th>
                          <Show when={props.followRow} fallback={record.row}>
                            <button
                              type="button"
                              title={t('sheetBoardSource')}
                              onClick={() => props.followRow?.(record.row)}
                            >
                              {record.row} ↗
                            </button>
                          </Show>
                        </th>
                        <For each={record.values}>{(v) => <td title={v}>{v || '—'}</td>}</For>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
              <Show when={!task.pending() && !task.result()?.count}>
                <p>{t('sheetNoRows')}</p>
              </Show>
            </div>
          </div>
        </Show>
        <Show when={task.result()?.unmatched}>
          <div class="board-warn">
            {t('sheetUnmatched')} · {task.result()?.unmatched}
          </div>
        </Show>
        <Show when={props.edit}>
          <small class="board-hint">
            <GripHorizontal size={15} />
            {t('sheetCardHint')}
          </small>
        </Show>
        <div class="board-grid" ref={grid} data-edit={!!props.edit} data-drag={!!positions()}>
          <Index each={props.board.cards}>
            {(card, i) => {
              const metric = () => props.board.metrics[card().metric - 1];
              const data = () => task.result()?.slices[i];
              return (
                <section
                  class="board-tile"
                  data-kind={card().kind}
                  style={{
                    'grid-column': box(i).x + 1 + ' / span ' + box(i).w,
                    'grid-row': box(i).y + 1 + ' / span ' + box(i).h,
                    order: box(i).y * 12 + box(i).x,
                  }}
                >
                  <div class="board-title">
                    <Show when={props.edit}>{handle(i, false)}</Show>
                    <strong title={metric()?.name}>{metric()?.name}</strong>
                    <Show when={card().by}>
                      <span title={headings()[by(i) - 1]}>{headings()[by(i) - 1]}</span>
                    </Show>
                    <Show when={props.edit}>
                      <button type="button" aria-label={t('sheetCard') + ' ' + (i + 1)} onClick={() => props.edit?.(i)}>
                        <Settings2 size={15} />
                      </button>
                    </Show>
                  </div>
                  <Show when={data()} fallback={<div class="board-placeholder" />}>
                    {(v) => (
                      <Show
                        when={card().kind === 'kpi'}
                        fallback={
                          <Diagram
                            data={v()}
                            tile={card()}
                            name={metric()?.name}
                            unit={metric()?.op === '%' ? '%' : undefined}
                            selected={filters()[by(i)]}
                            pick={(s) => pick(by(i), s, i)}
                            t={t}
                            number={(n) => nf().format(n) + (metric()?.op === '%' ? '%' : '')}
                          />
                        }
                      >
                        <div class="board-kpi">
                          <b title={v().total?.toString()}>
                            {v().total === undefined
                              ? '—'
                              : nf().format(v().total!) + (metric()?.op === '%' ? '%' : '')}
                          </b>
                          <span title={metric() && t(reductions[metric().aggregate])}>
                            {metric() && t(reductions[metric().aggregate])}
                          </span>
                        </div>
                        <Show when={activePeriod()}>
                          <div class="bi-comparisons">
                            {comparison(v().total, v().year, 12, 'sheetYoY', metric()?.op === '%' ? '%' : '')}
                            {comparison(v().total, v().month, 1, 'sheetMoM', metric()?.op === '%' ? '%' : '')}
                          </div>
                        </Show>
                      </Show>
                    )}
                  </Show>
                  <Show when={props.edit}>{handle(i, true)}</Show>
                </section>
              );
            }}
          </Index>
        </div>
      </Show>
    </div>
  );
}
