import { createMemo, createSignal, For, Index, Show, createEffect, on, onCleanup } from 'solid-js';
import {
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
import type { Slice, Filters } from './boardEngine';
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
  t: Translate;
  selected?: string;
  pick: (label: string) => void;
  number: (n: number) => string;
}) {
  const { t } = props;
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
  book: Workbook;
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
  const reset = () => {
    highlight();
    set({});
    search('');
  };
  createEffect(on(() => props.board.source, reset, { defer: true }));
  const headings = createMemo(() => labels(props.board.source));
  const task = boardTask(
    () => props.book,
    () => props.board,
    () => ({ filters: filters(), query: query(), origin: origin() }),
  );
  createEffect(() => props.ready?.(!!task.result() && !task.failure() && !task.pending()));
  function pick(f: number, v?: string, index?: number) {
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
    <div class="board-canvas" aria-busy={task.pending()}>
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
        </div>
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
                      <span title={headings()[card().by - 1]}>{headings()[card().by - 1]}</span>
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
                            selected={filters()[card().by]}
                            pick={(s) => pick(card().by, s, i)}
                            t={t}
                            number={(n) => nf().format(n)}
                          />
                        }
                      >
                        <div class="board-kpi">
                          <b title={v().total?.toString()}>{v().total === undefined ? '—' : nf().format(v().total!)}</b>
                          <span title={metric() && t(reductions[metric().aggregate])}>
                            {metric() && t(reductions[metric().aggregate])}
                          </span>
                        </div>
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
