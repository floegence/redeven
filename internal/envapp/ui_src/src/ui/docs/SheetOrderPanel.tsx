import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowDownAZ, ArrowUpAZ, Plus, X } from 'lucide-solid';
import { createMemo, createSignal, For, Index, Show } from 'solid-js';
import { useI18n } from '../i18n';
import { letter, maxCells, type Worksheet, type Rectangle } from './workbook';
import { areaName, areaSize, areas, overlap } from './gridRules';
import {
  comparators,
  matchRow,
  partialTable,
  validCriterion,
  type Criterion,
  type Filter,
  type SortKey,
} from './sheetOrder';
import type { Calculated } from './sheetEngine';
import type { GridOperation } from './sheetOperations';
import type { Label } from './workspace';
export function SheetOrderPanel(props: {
  t: (k: Label) => string;
  tab: Worksheet;
  index: number;
  area: Rectangle;
  column: number;
  filter?: Filter;
  locked: boolean;
  stale: boolean;
  run: (op: GridOperation) => void;
  display: (a: string) => string;
  point: (a: string) => Calculated | undefined;
  onFilter: (f: Filter) => void;
}) {
  const { tab, t, filter } = props,
    i18n = useI18n(),
    data = filter?.area ?? props.area;
  const columns = Array.from({ length: data.right - data.left + 1 }, (_, i) => data.left + i);
  const [header, setHeader] = createSignal(filter?.header ?? true),
    [any, setAny] = createSignal(filter?.any ?? false);
  const [primary, setPrimary] = createSignal(filter?.conditions[0].column ?? props.column);
  const [reverse, setReverse] = createSignal(false);
  const [levels, setLevels] = createSignal<SortKey[]>([]);
  const [rules, setRules] = createSignal<Criterion[]>(
    filter?.conditions ?? [{ column: primary(), op: 'contains', text: '' }],
  );
  const [error, setError] = createSignal<Label>();
  const area = () => ({ ...data, top: data.top + Number(header()) });
  const view = createMemo<Filter>(() => ({ area: data, header: header(), any: any(), conditions: rules() }));
  const valid = () => rules().every(validCriterion) && area().top <= data.bottom;
  const count = createMemo(() => {
    if (!valid()) return;
    let n = 0;
    for (let y = area().top; y <= data.bottom; y++)
      if (matchRow(view(), y, (x) => ({ shown: props.display(letter(x) + y), raw: props.point(letter(x) + y) }))) n++;
    return n;
  });
  const restricted = () => props.locked || !!filter || area().top >= data.bottom;
  function sort(descending: boolean) {
    const r = area();
    if (restricted()) return;
    if (areaSize(r) > maxCells) return setError('sheetLimit');
    if (areas(tab.merges).some((m) => overlap(m.rect, r))) return setError('sheetMergedBlocked');
    if (partialTable(tab, r)) return setError('sheetTableOrder');
    props.run({ kind: 'sort', sheet: props.index, column: primary(), descending, then: levels(), area: r });
  }
  function apply() {
    if (!valid() || props.stale) return;
    if (areas(tab.merges).some((m) => m.rect.top !== m.rect.bottom)) return setError('sheetMergedBlocked');
    props.onFilter(view());
  }
  const label = (x: number) => letter(x) + (header() ? ' · ' + props.display(letter(x) + data.top).slice(0, 40) : '');
  const field = (key: string, value: () => number, change: (x: number) => void, exclude?: (x: number) => boolean) => (
    <select aria-label={key} value={value()} onChange={(e) => change(Number(e.currentTarget.value))}>
      <For each={columns}>
        {(x) => (
          <option value={x} selected={x === value()} disabled={exclude?.(x)}>
            {label(x)}
          </option>
        )}
      </For>
    </select>
  );
  const used = (x: number) => primary() === x || levels().some((k) => k.column === x);
  const adjust = (i: number, patch: Partial<Criterion>) =>
    setRules((v) => v.map((c, j) => (i === j ? { ...c, ...patch } : c)));
  return (
    <div class="sheets-fields sheets-order">
      <div class="sheets-target">
        <span>{tab.name}</span>
        <b>{areaName(data)}</b>
      </div>
      <label class="sheets-toggle">
        <input type="checkbox" checked={header()} onChange={(e) => setHeader(e.currentTarget.checked)} />
        {t('sheetHeader')}
      </label>
      <Show when={!filter}>
        <div class="sheets-order-row">
          {field(
            t('sheetOrder'),
            primary,
            (x) => {
              setPrimary(x);
              adjust(0, { column: x });
            },
            (x) => levels().some((k) => k.column === x),
          )}
          <Show
            when={levels().length > 0}
            fallback={
              <>
                <button
                  type="button"
                  title={t('sheetAsc')}
                  aria-label={t('sheetAsc')}
                  disabled={restricted()}
                  onClick={() => sort(false)}
                >
                  <ArrowDownAZ size={16} />
                  {t('sheetAsc')}
                </button>
                <button
                  type="button"
                  title={t('sheetDesc')}
                  aria-label={t('sheetDesc')}
                  disabled={restricted()}
                  onClick={() => sort(true)}
                >
                  <ArrowUpAZ size={16} />
                  {t('sheetDesc')}
                </button>
              </>
            }
          >
            <button type="button" onClick={() => setReverse(!reverse())}>
              {reverse() ? <ArrowUpAZ size={16} /> : <ArrowDownAZ size={16} />}
              {t(reverse() ? 'sheetDesc' : 'sheetAsc')}
            </button>
          </Show>
        </div>
        <Index each={levels()}>
          {(level, i) => {
            const update = (patch: Partial<SortKey>) =>
              setLevels((v) => v.map((k, j) => (i === j ? { ...k, ...patch } : k)));
            return (
              <div class="sheets-order-row">
                {field(
                  t('sheetThen') + ' ' + (i + 2),
                  () => level().column,
                  (x) => update({ column: x }),
                  (x) => x !== level().column && used(x),
                )}
                <button type="button" onClick={() => update({ descending: !level().descending })}>
                  {level().descending ? <ArrowUpAZ size={16} /> : <ArrowDownAZ size={16} />}
                  {t(level().descending ? 'sheetDesc' : 'sheetAsc')}
                </button>
                <button
                  type="button"
                  aria-label={i18n.t('common.actions.close')}
                  onClick={() => setLevels((v) => v.filter((_, j) => j !== i))}
                >
                  <X size={14} />
                </button>
              </div>
            );
          }}
        </Index>
        <div class="docs-controls">
          <Show when={!restricted() && levels().length < 2 && columns.some((x) => !used(x))}>
            <button
              type="button"
              class="sheets-source"
              onClick={() => setLevels([...levels(), { column: columns.find((x) => !used(x))!, descending: false }])}
            >
              <Plus size={14} />
              {t('sheetThen')}
            </button>
          </Show>
          <Show when={levels().length}>
            <span class="docs-space" />
            <Button size="sm" disabled={restricted()} onClick={() => sort(reverse())}>
              {t('sheetRunSort')}
            </Button>
          </Show>
        </div>
        <hr />
      </Show>
      <Index each={rules()}>
        {(c, i) => (
          <div class="sheets-order-row">
            {field(
              t('sheetFilterRows') + ' ' + (i + 1),
              () => c().column,
              (x) => adjust(i, { column: x }),
            )}
            <select
              aria-label={t('sheetCriterion') + ' ' + (i + 1)}
              value={c().op}
              onChange={(e) => adjust(i, { op: e.currentTarget.value as Criterion['op'] })}
            >
              <For each={Object.keys(comparators) as Criterion['op'][]}>
                {(op) => <option value={op}>{t(comparators[op])}</option>}
              </For>
            </select>
            <Show when={c().op !== 'blank' && c().op !== 'filled'}>
              <input
                type="text"
                placeholder={t('sheetValue')}
                aria-label={i ? t('sheetValue') + ' ' + (i + 1) : t('sheetFilter')}
                value={c().text}
                onInput={(e) => adjust(i, { text: e.currentTarget.value })}
              />
            </Show>
            <Show when={i > 0}>
              <button
                type="button"
                aria-label={i18n.t('common.actions.close')}
                onClick={() => setRules((v) => v.filter((_, j) => j !== i))}
              >
                <X size={14} />
              </button>
            </Show>
          </div>
        )}
      </Index>
      <div class="sheets-order-row">
        <Show when={rules().length < 4}>
          <button
            class="sheets-source"
            type="button"
            onClick={() => setRules([...rules(), { op: 'contains', text: '', column: primary() }])}
          >
            <Plus size={14} />
            {t('sheetCriterion')}
          </button>
        </Show>
        <Show when={rules().length > 1}>
          <label class="sheets-toggle">
            <input type="checkbox" checked={any()} onChange={(e) => setAny(e.currentTarget.checked)} />
            {t('sheetAny')}
          </label>
        </Show>
      </div>
      <Show when={error()}>{(v) => <div role="alert">{t(v())}</div>}</Show>
      <div class="docs-controls">
        <Show when={valid()}>
          <small>
            {t('sheetRecords')} · {count()}
          </small>
        </Show>
        <span class="docs-space" />
        <Button size="sm" disabled={props.stale || !valid()} onClick={apply}>
          {t(rules().length === 1 && rules()[0].op === 'contains' ? 'sheetFilter' : 'sheetFilterRows')}
        </Button>
      </div>
    </div>
  );
}
