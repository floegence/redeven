import { batch, createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Plus, TableProperties, ScanLine, Trash2, SquarePen, X, CopyPlus } from 'lucide-solid';
import { useI18n } from '../i18n';
import { createClientId } from '../utils/clientId';
import { ChartView } from './SheetCharts';
import { parseArea } from './gridRules';
import {
  analysisError,
  aggregates,
  fields,
  pivotData,
  samePivot,
  type Values,
  type Pivot,
  type PivotData,
} from './sheetAnalysis';
import type { Worksheet } from './workbook';
import type { Label } from './workspace';

type Labels = (k: Label) => string;
export function PivotView(props: { p: Pivot; t: Labels; data: PivotData; locate?: (key: string) => void }) {
  const { t } = props,
    i18n = useI18n();
  const d = () => props.data;
  const nf = createMemo(() => new Intl.NumberFormat(i18n.locale(), { maximumFractionDigits: 6 }));
  const amount = (n?: number) => (n === undefined ? '—' : nf().format(n));
  return (
    <div class="sheets-pivot-view">
      <div class="sheets-pivot-caption">
        <span>
          {t(aggregates[props.p.aggregate])} · {d().metric}
        </span>
        <b>{amount(d().totals.at(-1))}</b>
      </div>
      <div class="sheets-matrix" tabindex="0">
        <table aria-label={props.p.title}>
          <thead>
            <tr>
              <th scope="col">{d().dimension}</th>
              <For each={d().columns}>{(v) => <th scope="col">{v || '—'}</th>}</For>
              <th scope="col">{d().columns.length ? t('sheetTotal') : d().metric}</th>
            </tr>
          </thead>
          <tbody>
            <For each={d().rows}>
              {(row) => (
                <tr>
                  <th scope="row">
                    <Show when={props.locate} fallback={row.label || '—'}>
                      <button
                        type="button"
                        title={row.source}
                        onClick={() => props.locate?.(row.source + ':' + row.source)}
                      >
                        {row.label || '—'}
                      </button>
                    </Show>
                  </th>
                  <For each={row.cells}>{(v) => <td>{amount(v)}</td>}</For>
                </tr>
              )}
            </For>
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('sheetTotal')}</th>
              <For each={d().totals}>{(v) => <td>{amount(v)}</td>}</For>
            </tr>
          </tfoot>
        </table>
      </div>
      <Show when={d().skipped}>
        <small>
          {t('sheetSkipped')} · {d().skipped}
        </small>
      </Show>
      <Show when={d().plot}>{(plot) => <ChartView t={t} chart={plot().chart} values={plot().values} />}</Show>
    </div>
  );
}
export function SheetPivots(props: {
  tab: Worksheet;
  selection: string;
  values?: Values;
  t: Labels;
  editable: boolean;
  save: (next: Record<string, Pivot>) => boolean;
  locate: (range: string) => void;
  close: () => void;
  snapshot: (data: PivotData) => void;
}) {
  const { t } = props,
    i18n = useI18n(),
    items = () => props.tab.pivots ?? {},
    ids = () => Object.keys(items());
  const [id, choose] = createSignal(ids()[0] ?? ''),
    [draft, setDraft] = createSignal<Pivot>();
  let original: Pivot | undefined, atEdit: Worksheet;
  const active = id;
  const named = createMemo(() => Object.entries(props.tab.tables ?? {}));
  const matching = (range: string) => named().find(([, table]) => table.range === range)?.[0];
  // Close on remote removal rather than redirecting actions to another view.
  createEffect(() => {
    if (!draft() && id() && !items()[id()]) props.close();
  });
  const current = () => draft() ?? items()[active()];
  const columns = createMemo(() => {
    const r = parseArea(current()?.range ?? '');
    return r ? fields(r, props.values ?? {}) : [];
  });
  const update = (patch: Partial<Pivot>) => setDraft({ ...draft()!, ...patch });
  const stale = () =>
    !props.editable || atEdit !== props.tab || (id() ? !samePivot(original, items()[id()]) : ids().length >= 12);
  const problem = createMemo(() => {
    const p = current();
    if (!p) return 'sheetSourceHint';
    if (draft() && stale()) return 'jointStale';
    return analysisError({ ...props.tab, pivots: { ...items(), [id() || 'new']: p } });
  });
  const data = createMemo(() => (!problem() && props.values ? pivotData(current(), props.values) : undefined));
  function edit(key = '') {
    atEdit = props.tab;
    original = items()[key];
    choose(key);
    const r = parseArea(props.selection)!;
    const list = fields(r, props.values ?? {});
    const measure =
      list.slice(1).find((f) => {
        for (let y = r.top + 1; y <= Math.min(r.top + 10, r.bottom); y++) {
          const a = f.col + y,
            raw = props.tab.cells[a];
          if (props.values ? props.values[a]?.number !== undefined : raw?.trim() && Number.isFinite(Number(raw)))
            return true;
        }
        return false;
      })?.id ?? 2;
    setDraft(
      original ?? {
        range: props.selection,
        table_id: matching(props.selection),
        title: props.tab.name + ' · ' + t('sheetPivot'),
        row: 1,
        column: 0,
        value: measure,
        aggregate: 'sum',
        chart: 'column',
      },
    );
  }
  if (!ids().length && props.editable) edit();
  function save() {
    const p = draft();
    if (!p || stale() || !data()) return;
    const key = id() || createClientId();
    if (props.save({ ...items(), [key]: p })) {
      choose(key);
      setDraft();
    }
  }
  function remove() {
    if (!props.editable) return;
    const next = { ...items() };
    delete next[active()];
    batch(() => {
      if (props.save(next)) {
        const first = Object.keys(next)[0];
        if (first) choose(first);
        else props.close();
      }
    });
  }
  function cancel() {
    if (!id() && ids().length) choose(ids()[0]);
    setDraft();
    if (!ids().length) props.close();
  }
  const axis = (key: 'row' | 'column' | 'value', label: Label) => (
    <label>
      {t(label)}
      <select
        aria-label={t(label)}
        value={draft()![key]}
        onChange={(e) => update({ [key]: Number(e.currentTarget.value) })}
      >
        <Show when={key === 'column'}>
          <option value="0">{t('sheetNone')}</option>
        </Show>
        <For each={columns()}>
          {(f) => (
            <option value={f.id} selected={draft()?.[key] === f.id}>
              {f.col} · {f.name}
            </option>
          )}
        </For>
      </select>
    </label>
  );
  return (
    <aside
      class="sheets-charts sheets-pivots"
      aria-label={t('sheetPivot')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (draft()) cancel();
          else props.close();
        }
      }}
    >
      <header>
        <TableProperties size={17} />
        <strong>{t('sheetPivot')}</strong>
        <span class="docs-space" />
        <Show when={!draft() && props.editable}>
          <button
            class="docs-icon"
            type="button"
            title={t('sheetNewPivot')}
            aria-label={t('sheetNewPivot')}
            disabled={ids().length >= 12}
            onClick={() => edit()}
          >
            <Plus />
          </button>
        </Show>
        <button class="docs-icon" type="button" aria-label={i18n.t('common.actions.close')} onClick={props.close}>
          <X />
        </button>
      </header>
      <div class="sheets-pivot-body">
        <Show
          when={draft()}
          fallback={
            <Show when={current()}>
              <div class="sheets-pivot-top">
                <select aria-label={t('sheetPivot')} value={active()} onChange={(e) => choose(e.currentTarget.value)}>
                  <For each={ids()}>
                    {(k) => (
                      <option value={k} selected={k === active()}>
                        {items()[k].title}
                      </option>
                    )}
                  </For>
                </select>
                <Show when={props.editable}>
                  <button
                    class="docs-icon"
                    type="button"
                    aria-label={t('sheetEditPivot')}
                    title={t('sheetEditPivot')}
                    onClick={() => edit(active())}
                  >
                    <SquarePen />
                  </button>
                  <button
                    type="button"
                    class="docs-icon"
                    aria-label={t('sheetRemovePivot')}
                    title={t('sheetRemovePivot')}
                    onClick={remove}
                  >
                    <Trash2 />
                  </button>
                </Show>
              </div>
              <button type="button" class="sheets-source" onClick={() => props.locate(current().range)}>
                <ScanLine size={14} />
                <Show when={current().table_id}>{(key) => <>{props.tab.tables?.[key()]?.name} · </>}</Show>
                {current().range}
              </button>
            </Show>
          }
        >
          {(d) => (
            <div class="sheets-fields">
              <input
                class="sheets-pivot-title"
                aria-label={t('sheetName')}
                value={d().title}
                maxLength={80}
                onInput={(e) => update({ title: e.currentTarget.value })}
              />
              <Show when={named().length}>
                <select
                  aria-label={t('sheetTable')}
                  value={d().table_id ?? ''}
                  onChange={(e) => {
                    const key = e.currentTarget.value;
                    update({ table_id: key || undefined, range: props.tab.tables?.[key]?.range ?? d().range });
                  }}
                >
                  <option value="" selected={!d().table_id}>
                    {t('sheetChartRange')}
                  </option>
                  <For each={named()}>
                    {([key, table]) => (
                      <option value={key} selected={key === d().table_id}>
                        {t('sheetTable')} · {table.name} · {table.range}
                      </option>
                    )}
                  </For>
                </select>
              </Show>
              <Show when={!d().table_id}>
                <div class="sheets-pivot-top">
                  <input
                    aria-label={t('sheetChartRange')}
                    value={d().range}
                    onInput={(e) => update({ range: e.currentTarget.value.toUpperCase() })}
                  />
                  <button type="button" class="sheets-source" onClick={() => update({ range: props.selection })}>
                    <ScanLine size={14} />
                    {t('sheetUseSelection')}
                  </button>
                </div>
              </Show>
              <div class="sheets-field-pair">
                {axis('row', 'sheetGroupRows')}
                {axis('column', 'sheetGroupCols')}
                {axis('value', 'sheetValue')}
                <label>
                  {t('sheetAggregate')}
                  <select
                    value={d().aggregate}
                    onChange={(e) => update({ aggregate: e.currentTarget.value as Pivot['aggregate'] })}
                  >
                    <For each={Object.keys(aggregates) as Pivot['aggregate'][]}>
                      {(k) => <option value={k}>{t(aggregates[k])}</option>}
                    </For>
                  </select>
                </label>
              </div>
              <div class="sheets-segment" role="group" aria-label={t('sheetChart')}>
                <For each={['none', 'column', 'line'] as const}>
                  {(k) => (
                    <button type="button" aria-pressed={d().chart === k} onClick={() => update({ chart: k })}>
                      {t(k === 'none' ? 'sheetNone' : k === 'column' ? 'sheetColumn' : 'sheetLine')}
                    </button>
                  )}
                </For>
              </div>
            </div>
          )}
        </Show>
        <Show
          when={data()}
          fallback={<p role="status">{t(problem() ?? (props.values ? 'sheetPivotHint' : 'sheetBusy'))}</p>}
        >
          {(d) => <PivotView t={t} p={current()} data={d()} locate={props.locate} />}
        </Show>
      </div>
      <Show
        when={draft()}
        fallback={
          <Show when={props.editable && data()}>
            <footer>
              <Button size="sm" variant="ghost" onClick={() => props.snapshot(data()!)}>
                <CopyPlus size={14} />
                {t('sheetSnapshot')}
              </Button>
            </footer>
          </Show>
        }
      >
        <footer>
          <Button size="sm" variant="ghost" onClick={cancel}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button size="sm" disabled={!data() || stale()} onClick={save}>
            {t(id() ? 'sheetApply' : 'sheetInsertPivot')}
          </Button>
        </footer>
      </Show>
    </aside>
  );
}
