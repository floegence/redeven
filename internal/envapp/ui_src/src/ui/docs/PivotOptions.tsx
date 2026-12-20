import { createMemo, createSignal, For, Index, Show } from 'solid-js';
import { ChevronDown, Plus, X, SlidersHorizontal } from 'lucide-solid';
import { useI18n } from '../i18n';
import type { Label } from './workspace';
import { aggregates, dateUnits, fields, measuresOf, type Measure, type Pivot, type Values } from './sheetAnalysis';
import { parseArea } from './gridRules';
import { letter } from './gridGeometry';

type Labels = (k: Label) => string;
export function PivotOptions(props: {
  p: Pivot;
  t: Labels;
  columns: ReturnType<typeof fields>;
  update: (patch: Partial<Pivot>) => void;
}) {
  const { t, update } = props,
    i18n = useI18n();
  const levels = () => props.p.levels ?? [],
    extras = () => props.p.measures ?? [];
  const spare = () =>
    props.columns.find((c) => ![props.p.row, props.p.column, props.p.value, ...levels()].includes(c.id));
  const picker = (name: string, value: number, set: (id: number) => void, optional = false) => (
    <select aria-label={name} value={value} onChange={(e) => set(Number(e.currentTarget.value))}>
      <Show when={optional}>
        <option value="0" selected={!value}>
          {t('sheetNone')}
        </option>
      </Show>
      <For each={props.columns}>
        {(c) => (
          <option value={c.id} selected={value === c.id}>
            {c.col} · {c.name}
          </option>
        )}
      </For>
    </select>
  );
  const remove = (fn: () => void) => (
    <button type="button" class="docs-icon" aria-label={i18n.t('common.actions.close')} onClick={fn}>
      <X size={14} />
    </button>
  );
  function add() {
    const existing = measuresOf(props.p);
    for (const a of Object.keys(aggregates) as Measure['aggregate'][]) {
      const field = props.columns.find(
        (c) =>
          c.id !== props.p.row &&
          c.id !== props.p.column &&
          !levels().includes(c.id) &&
          !existing.some((m) => !m.op && m.field === c.id && m.aggregate === a),
      );
      if (field) {
        update({ measures: [...extras(), { field: field.id, aggregate: a }] });
        return;
      }
    }
  }
  return (
    <details class="sheet-advanced" open={!!(props.p.date || props.p.slicer || levels().length || extras().length)}>
      <summary>
        <SlidersHorizontal size={14} />
        {t('sheetBreakdown')}
        <ChevronDown size={14} />
      </summary>
      <div class="sheets-fields">
        <div class="sheets-field-pair">
          <label>
            {t('sheetCalendar')}
            <select
              value={props.p.date ?? ''}
              onChange={(e) => update({ date: (e.currentTarget.value as Pivot['date']) || undefined })}
            >
              <option value="">{t('sheetNone')}</option>
              <For each={Object.keys(dateUnits) as (keyof typeof dateUnits)[]}>
                {(k) => (
                  <option value={k} selected={props.p.date === k}>
                    {t(dateUnits[k])}
                  </option>
                )}
              </For>
            </select>
          </label>
          <label>
            {t('sheetSlicer')}
            {picker(t('sheetSlicer'), props.p.slicer ?? 0, (id) => update({ slicer: id || undefined }), true)}
          </label>
        </div>
        <Index each={levels()}>
          {(v, i) => (
            <div class="sheet-advanced-row">
              {picker(t('sheetGroupRows') + ' ' + (i + 2), v(), (id) =>
                update({ levels: levels().map((n, j) => (i === j ? id : n)) }),
              )}
              {remove(() => update({ levels: levels().filter((_, j) => i !== j) }))}
            </div>
          )}
        </Index>
        <Index each={extras()}>
          {(m, i) => {
            const change = (patch: Partial<Measure>) =>
              update({ measures: extras().map((v, j) => (i === j ? { ...v, ...patch } : v)) });
            const suffix = ' ' + (i + 2);
            return (
              <div class="sheet-measure">
                <div class="sheet-advanced-row">
                  {picker(t('sheetValue') + suffix, m().field, (field) => change({ field }))}
                  <select
                    aria-label={t('sheetAggregate') + suffix}
                    value={m().aggregate}
                    onChange={(e) => change({ aggregate: e.currentTarget.value as Measure['aggregate'] })}
                  >
                    <For each={Object.keys(aggregates) as Measure['aggregate'][]}>
                      {(a) => (
                        <option selected={m().aggregate === a} value={a}>
                          {t(aggregates[a])}
                        </option>
                      )}
                    </For>
                  </select>
                  {remove(() => update({ measures: extras().filter((_, j) => i !== j) }))}
                </div>
                <div class="sheet-advanced-row">
                  <select
                    aria-label={t('sheetCalc') + suffix}
                    value={m().op ?? ''}
                    onChange={(e) => {
                      const op = (e.currentTarget.value as Measure['op']) || undefined;
                      change({ op, operand: op ? (m().operand ?? props.p.value) : undefined });
                    }}
                  >
                    <option value="">
                      {t('sheetCalc')} · {t('sheetNone')}
                    </option>
                    <For each={['+', '-', '*', '/']}>
                      {(op) => (
                        <option value={op} selected={op === m().op}>
                          {op === '*' ? '×' : op === '/' ? '÷' : op}
                        </option>
                      )}
                    </For>
                  </select>
                  <Show when={m().op}>
                    {picker(t('sheetOperand') + suffix, m().operand!, (operand) => change({ operand }))}
                  </Show>
                </div>
              </div>
            );
          }}
        </Index>
        <div class="sheet-advanced-row">
          <Show when={levels().length < 2 && spare()}>
            <button type="button" class="sheets-source" onClick={() => update({ levels: [...levels(), spare()!.id] })}>
              <Plus size={14} />
              {t('sheetAddLevel')}
            </button>
          </Show>
          <Show when={extras().length < 3 && props.columns.length >= 2}>
            <button type="button" class="sheets-source" onClick={add}>
              <Plus size={14} />
              {t('sheetAddMetric')}
            </button>
          </Show>
        </div>
      </div>
    </details>
  );
}

export function PivotSlicer(props: { p: Pivot; values: Values; t: Labels; value?: string; set: (v?: string) => void }) {
  const { t } = props;
  const choices = createMemo(() => {
    const r = parseArea(props.p.range)!;
    const col = letter(r.left + props.p.slicer! - 1);
    const set = new Set<string>();
    for (let y = r.top + 1; y <= r.bottom; y++) set.add(props.values[col + y]?.value ?? '');
    // Keep an active selection visible even if a peer removed its last record.
    if (props.value !== undefined) set.add(props.value);
    return { name: props.values[col + r.top]?.value || col, items: [...set] };
  });
  const size = 80;
  const [query, filter] = createSignal(''),
    [page, move] = createSignal(0);
  const matching = createMemo(() => {
    const term = query().trim().toLowerCase();
    return term ? choices().items.filter((v) => v.toLowerCase().includes(term)) : choices().items;
  });
  const start = () => Math.min(page(), Math.max(0, Math.ceil(matching().length / size) - 1)) * size;
  const items = createMemo(() => {
    const rows = matching().slice(start(), start() + size);
    if (props.value !== undefined && !rows.includes(props.value)) rows.unshift(props.value);
    return rows;
  });
  return (
    <div class="sheet-slicer">
      <strong>{choices().name}</strong>
      <Show
        when={choices().items.length <= 12}
        fallback={
          <div class="sheets-fields sheet-slice-list">
            <Show when={choices().items.length > size}>
              <input
                type="search"
                aria-label={t('sheetFilterValues')}
                placeholder={t('sheetFilterValues')}
                value={query()}
                onInput={(e) => {
                  filter(e.currentTarget.value);
                  move(0);
                }}
              />
            </Show>
            <select
              aria-label={t('sheetSlicer')}
              value={props.value === undefined ? -1 : items().indexOf(props.value)}
              onChange={(e) => props.set(items()[Number(e.currentTarget.value)])}
            >
              <option value="-1" selected={props.value === undefined}>
                {t('sheetShowAll')}
              </option>
              <For each={items()}>
                {(v, i) => (
                  <option value={i()} selected={props.value === v}>
                    {v || '—'}
                  </option>
                )}
              </For>
            </select>
            <Show when={choices().items.length > size}>
              <div class="sheet-page">
                <button
                  type="button"
                  aria-label={t('sheetPrev')}
                  disabled={!start()}
                  onClick={() => move(start() / size - 1)}
                >
                  ‹
                </button>
                <span role="status">
                  {matching().length ? start() + 1 : 0}–{Math.min(start() + size, matching().length)} /{' '}
                  {matching().length}
                </span>
                <button
                  type="button"
                  aria-label={t('sheetNext')}
                  disabled={start() + size >= matching().length}
                  onClick={() => move(start() / size + 1)}
                >
                  ›
                </button>
              </div>
            </Show>
          </div>
        }
      >
        <For each={[undefined, ...choices().items]}>
          {(v) => (
            <button type="button" aria-pressed={props.value === v} onClick={() => props.set(v)}>
              {v === undefined ? t('sheetShowAll') : v || '—'}
            </button>
          )}
        </For>
      </Show>
    </div>
  );
}
