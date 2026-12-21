import { onMount, onCleanup, createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { ChartColumn, ChartLine, ChartPie, Check, Plus, SquarePen, Trash2, X, ScanLine } from 'lucide-solid';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { createClientId } from '../utils/clientId';
import { sameChart, extent, maxCharts, address, type Chart, type Worksheet } from './workbook';
import type { Label } from './workspace';
import type { Calculated } from './sheetEngine';
import { chartAxis, chartData, type ChartData } from './chartData';

type Labels = (key: Label) => string;
const palette = ['#5464df', '#10a68e', '#ed9945', '#a26cdb', '#e16a87', '#3f9acd'];
const color = (i: number) => palette[i % palette.length];
export function Plot(props: {
  data: ChartData;
  kind: Chart['kind'];
  selected?: number;
  unit?: string;
  center?: string;
  pick?: (i: number) => void;
}) {
  const d = props.data;
  const i18n = useI18n();
  const compact = new Intl.NumberFormat(i18n.locale(), { notation: 'compact', maximumSignificantDigits: 3 });
  const full = new Intl.NumberFormat(i18n.locale(), { maximumSignificantDigits: 10 });
  const [active, setActive] = createSignal<number>();
  const count = d.points.length;
  const [span, setSpan] = createSignal(270);
  let graph!: SVGSVGElement;
  onMount(() => {
    if (!props.pick || pie) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (height && width) setSpan(Math.max(270, Math.min(1000, Math.round((204 * width) / height) - 60)));
    });
    observer.observe(graph);
    onCleanup(() => observer.disconnect());
  });
  const step = () => span() / count;
  const x = (i: number) => 48 + (i + 0.5) * step();
  const { low, high, ticks } = chartAxis(d.min, d.max);
  const y = (n: number) => 14 + ((high - n) / (high - low)) * 160;
  const width = () => Math.min(64, step() * 0.76) / d.series.length;
  const pie = props.kind === 'donut';
  const label = (i: number) =>
    [
      d.points[i].label,
      ...d.series.map((name, j) => {
        const n = d.points[i].numbers[j];
        return name + ' ' + (n === undefined ? '–' : full.format(n) + (props.unit ?? ''));
      }),
    ].join(' · ');
  const slices = d.points.map((p) => ((p.numbers[0] ?? 0) / d.total) * 100);
  // Keep the day visible for ISO date axes while the tooltip retains the full date.
  const dates = d.points.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.label));
  const sameYear = dates && d.points.every((p) => p.label.slice(0, 4) === d.points[0]?.label.slice(0, 4));
  const axisLabel = (s: string) => (dates ? s.slice(sameYear ? 5 : 2) : s.length > 8 ? s.slice(0, 7) + '…' : s);
  const tick = Math.ceil(count / (d.points.every((p) => p.label.length <= 4) ? 7 : 4));
  return (
    <div
      class="sheets-plot"
      tabIndex={0}
      role="group"
      aria-label={d.series.join(', ')}
      onKeyDown={(e) => {
        if (props.pick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          props.pick(active() ?? 0);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          setActive((i) => (i === undefined ? 0 : (i + count + (e.key === 'ArrowRight' ? 1 : -1)) % count));
        }
      }}
      onBlur={() => setActive()}
      onPointerLeave={() => setActive()}
    >
      <svg ref={graph} viewBox={'0 0 ' + (span() + 60) + ' 204'} aria-hidden="true">
        <Show
          when={pie}
          fallback={
            <>
              <For each={ticks}>
                {(v) => {
                  return (
                    <>
                      <line
                        x1="48"
                        x2={48 + span()}
                        y1={y(v)}
                        y2={y(v)}
                        stroke="currentColor"
                        opacity={v === 0 ? 0.28 : 0.12}
                        stroke-dasharray={v === 0 ? undefined : '3 4'}
                      />
                      <text x="41" y={y(v) + 4} text-anchor="end">
                        {compact.format(v)}
                        {props.unit}
                      </text>
                    </>
                  );
                }}
              </For>
              <For each={d.series}>
                {(_, j) => {
                  const path = () => {
                    let down = false;
                    return d.points
                      .map((p, i) => {
                        const v = p.numbers[j()];
                        const cmd = down ? 'L' : 'M';
                        down = v !== undefined;
                        return v === undefined ? '' : cmd + x(i) + ',' + y(v);
                      })
                      .join(' ');
                  };
                  return (
                    <>
                      <Show when={props.kind === 'line'}>
                        <path d={path()} stroke={color(j())} stroke-linejoin="round" stroke-width="2.6" fill="none" />
                      </Show>
                      <For each={d.points}>
                        {(p, i) => {
                          const v = p.numbers[j()];
                          if (v === undefined) return null;
                          return props.kind === 'line' ? (
                            <circle
                              cx={x(i())}
                              cy={y(v)}
                              r={(active() ?? props.selected) === i() ? 4 : count > 45 ? 1.3 : 3}
                              fill={color(j())}
                            />
                          ) : (
                            <rect
                              x={x(i()) - (width() * d.series.length) / 2 + j() * width() + width() * 0.04}
                              y={Math.min(y(v), y(0))}
                              width={width() * 0.92}
                              height={Math.abs(y(0) - y(v))}
                              rx={Math.min(4, width() * 0.16)}
                              fill={color(j())}
                              opacity={
                                (active() ?? props.selected ?? -1) < 0 || (active() ?? props.selected) === i() ? 1 : 0.4
                              }
                            />
                          );
                        }}
                      </For>
                    </>
                  );
                }}
              </For>
              <For each={d.points}>
                {(p, i) => (
                  <>
                    <Show when={i() % tick === 0}>
                      <text text-anchor="middle" x={Math.max(61, Math.min(span() + 30, x(i())))} y="194">
                        {axisLabel(p.label)}
                      </text>
                    </Show>
                    <rect
                      x={48 + step() * i()}
                      y="8"
                      width={step()}
                      height="176"
                      fill="transparent"
                      onPointerEnter={() => setActive(i())}
                      onClick={() => props.pick?.(i())}
                    />
                  </>
                )}
              </For>
            </>
          }
        >
          <For each={slices}>
            {(n, i) => (
              <circle
                transform="rotate(-90 165 102)"
                cx="165"
                cy="102"
                r="74"
                pathLength="100"
                stroke={color(i())}
                stroke-width={(active() ?? props.selected) === i() ? 34 : 28}
                fill="none"
                stroke-dasharray={n + ' ' + (100 - n)}
                stroke-dashoffset={-slices.slice(0, i()).reduce((s, v) => s + v, 0)}
                onPointerEnter={() => setActive(i())}
                onClick={() => props.pick?.(i())}
              />
            )}
          </For>
          <text class="sheets-total" x="165" y="109" text-anchor="middle">
            {props.center ?? compact.format(d.total)}
          </text>
        </Show>
      </svg>
      <div class="sheets-legend">
        <For each={pie ? d.points.map((p) => p.label) : d.series}>
          {(name, i) => (
            <span
              title={name}
              onPointerEnter={() => {
                if (pie) setActive(i());
              }}
            >
              <i style={{ background: color(i()) }} />
              {name}
            </span>
          )}
        </For>
      </div>
      <Show when={active() !== undefined}>
        <output aria-live="polite">{label(active()!)}</output>
      </Show>
      <div class="sr-only">
        <For each={d.points}>{(_, i) => <p>{label(i())}</p>}</For>
      </div>
    </div>
  );
}
export function ChartView(props: { chart: Chart; t: Labels; values?: Record<string, Calculated> }) {
  const data = createMemo(() => props.values && chartData(props.chart, props.values));
  return (
    <figure class="sheets-figure">
      <figcaption>{props.chart.title}</figcaption>
      <Show
        when={data()}
        keyed
        fallback={
          <div class="sheets-chart-empty">
            <ChartColumn size={30} />
            {props.t(!props.values ? 'sheetBusy' : props.chart.kind === 'donut' ? 'sheetDonutHint' : 'sheetChartHint')}
          </div>
        }
      >
        {(d) => <Plot data={d} kind={props.chart.kind} />}
      </Show>
    </figure>
  );
}
export function SheetCharts(props: {
  preferred?: string;
  t: Labels;
  tab: Worksheet;
  selection: string;
  values?: Record<string, Calculated>;
  editable: boolean;
  close: () => void;
  save: (charts: Record<string, Chart>) => boolean;
  locate: (range: string) => void;
}) {
  const { t } = props,
    i18n = useI18n();
  const charts = () => props.tab.charts ?? {};
  const ids = () => {
    const list = Object.keys(charts());
    const key = props.preferred;
    return key && charts()[key] ? [key, ...list.filter((id) => id !== key)] : list;
  };
  const [draft, setDraft] = createSignal<Chart>();
  const [id, setId] = createSignal('');
  let original: Chart | undefined;
  const stale = () => (id() ? !sameChart(original, charts()[id()]) : ids().length >= maxCharts);
  function edit(key = '') {
    setId(key);
    original = charts()[key];
    const [a, b] = props.selection.split(':');
    const range = a === b ? 'A1:' + address(extent(props.tab)) : props.selection;
    setDraft(original ?? { kind: 'column', header: true, title: props.tab.name, range });
  }
  if (!ids().length && props.editable) edit();
  createEffect(() => {
    if (!ids().length && !draft() && !props.editable) props.close();
  });
  function save() {
    const chart = draft();
    if (!chart || !props.editable || stale() || !chartData(chart, props.values ?? {})) return;
    if (props.save({ ...charts(), [id() || createClientId()]: chart })) setDraft();
  }
  return (
    <aside
      class="sheets-charts"
      aria-label={t('sheetCharts')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') props.close();
      }}
    >
      <header>
        <ChartColumn size={17} />
        <strong>{t('sheetCharts')}</strong>
        <span class="docs-space" />
        <Show when={props.editable && !draft()}>
          <button
            type="button"
            class="docs-icon"
            disabled={ids().length >= maxCharts}
            title={t(ids().length >= maxCharts ? 'sheetChartLimit' : 'sheetInsertChart')}
            aria-label={t('sheetInsertChart')}
            onClick={() => edit()}
          >
            <Plus />
          </button>
        </Show>
        <button class="docs-icon" type="button" aria-label={i18n.t('common.actions.close')} onClick={props.close}>
          <X />
        </button>
      </header>
      <div class="sheets-chart-body">
        <Show
          when={draft()}
          fallback={
            <For each={ids()}>
              {(key) => (
                <section>
                  <ChartView t={t} chart={charts()[key]} values={props.values} />
                  <footer>
                    <button type="button" onClick={() => props.locate(charts()[key].range)}>
                      <ScanLine size={14} />
                      {charts()[key].range}
                    </button>
                    <span class="docs-space" />
                    <Show when={props.editable}>
                      <button
                        type="button"
                        class="docs-icon"
                        aria-label={t('sheetEditChart')}
                        title={t('sheetEditChart')}
                        onClick={() => edit(key)}
                      >
                        <SquarePen />
                      </button>
                      <button
                        type="button"
                        class="docs-icon"
                        aria-label={t('sheetRemoveChart')}
                        title={t('sheetRemoveChart')}
                        onClick={() => {
                          const next = { ...charts() };
                          delete next[key];
                          props.save(next);
                        }}
                      >
                        <Trash2 />
                      </button>
                    </Show>
                  </footer>
                </section>
              )}
            </For>
          }
        >
          {(c) => (
            <>
              <ChartView t={t} chart={c()} values={props.values} />
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                <div class="sheets-kinds">
                  <For each={['column', 'line', 'donut'] as const}>
                    {(k, i) => (
                      <button type="button" aria-pressed={c().kind === k} onClick={() => setDraft({ ...c(), kind: k })}>
                        {[<ChartColumn />, <ChartLine />, <ChartPie />][i()]}
                        {t((['sheetColumn', 'sheetLine', 'sheetDonut'] as const)[i()])}
                      </button>
                    )}
                  </For>
                </div>
                <label>
                  {t('sheetChartTitle')}
                  <input
                    maxLength={80}
                    value={c().title}
                    onInput={(e) => setDraft({ ...c(), title: e.currentTarget.value })}
                  />
                </label>
                <label>
                  {t('sheetChartRange')}
                  <span>
                    <input
                      value={c().range}
                      onInput={(e) => setDraft({ ...c(), range: e.currentTarget.value.toUpperCase().trim() })}
                    />
                    <button
                      title={t('sheetUseSelection')}
                      aria-label={t('sheetUseSelection')}
                      type="button"
                      onClick={() => setDraft({ ...c(), range: props.selection })}
                    >
                      <ScanLine size={16} />
                    </button>
                  </span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={c().header}
                    onChange={(e) => setDraft({ ...c(), header: e.currentTarget.checked })}
                  />
                  {t('sheetHeader')}
                </label>
                <Show when={stale()}>
                  <p role="status">{t('stale')}</p>
                </Show>
                <footer>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => (ids().length ? setDraft() : props.close())}
                  >
                    {i18n.t('common.actions.cancel')}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!props.editable || stale() || !chartData(c(), props.values ?? {})}
                  >
                    <Check size={14} />
                    {t(id() ? 'sheetEditChart' : 'sheetInsertChart')}
                  </Button>
                </footer>
              </form>
            </>
          )}
        </Show>
      </div>
    </aside>
  );
}
