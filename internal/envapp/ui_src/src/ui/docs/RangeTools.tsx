import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowRight, ChevronDown, Check, TableCellsSplit, Trash2 } from 'lucide-solid';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { position, type Rectangle, type Worksheet } from './workbook';
import {
  areas,
  areaName,
  areaSize,
  freezeRows,
  includesCell,
  layoutError,
  matchesRule,
  validRule,
  type GridRule,
  ruleLabels,
} from './gridRules';
import { cleanRange, type CleanupKind } from './gridActions';
import { colors, colorNames } from './SheetFormats';
import type { Calculated } from './sheetEngine';
import type { Label } from './workspace';
export type RangePanel = 'sheetConditions' | 'sheetValidation' | 'sheetClean' | 'sheetPanes';
export function RangeTools(props: {
  panel: RangePanel;
  t: (key: Label) => string;
  sheet: Worksheet;
  area: Rectangle;
  editable: boolean;
  point: (key: string) => Calculated | undefined;
  close: () => void;
  apply: (patch: Partial<Worksheet>, structural: boolean) => boolean;
}) {
  const { panel, t, sheet: tab, area: selection } = props,
    i18n = useI18n();
  const condition = panel === 'sheetConditions',
    clean = panel === 'sheetClean',
    panes = panel === 'sheetPanes';
  const field = condition ? 'conditions' : 'validation';
  const stored =
    clean || panes
      ? undefined
      : areas(tab[field]).find(
          ({ key, rect }) =>
            key === areaName(selection) ||
            (areaSize(selection) === 1 && includesCell(rect, { x: selection.left, y: selection.top })),
        );
  const key = stored?.key ?? areaName(selection),
    old = stored?.value;
  const [kind, setKind] = createSignal<GridRule['kind']>(old?.kind ?? (condition ? 'above' : 'list'));
  const [first, setFirst] = createSignal(old?.kind === 'list' ? '' : (old?.args?.[0] ?? '')),
    [last, setLast] = createSignal(old?.args?.[1] ?? '');
  const selected = createMemo(() => Object.keys(tab.cells).filter((a) => includesCell(selection, position(a)!)));
  const [choices, setChoices] = createSignal(
    old?.kind === 'list'
      ? old.args!.join('\n')
      : panel === 'sheetValidation'
        ? [...new Set(selected().map((a) => tab.cells[a]))].slice(0, 50).join('\n')
        : '',
  );
  const [color, setColor] = createSignal(old?.color ?? 3);
  const [operation, setOperation] = createSignal<CleanupKind>('sheetTrim'),
    [header, setHeader] = createSignal(false),
    [separator, setSeparator] = createSignal(',');
  const [rows, setRows] = createSignal(String(freezeRows(tab))),
    [cols, setCols] = createSignal(String(tab.freeze_cols ?? 0));
  const stale = () => tab !== props.sheet || !props.editable;
  const preview = createMemo(() =>
    clean ? cleanRange(tab, selection, operation(), header(), separator()) : undefined,
  );
  const rule = createMemo<GridRule>(() => ({
    kind: kind(),
    color: condition ? color() : undefined,
    args:
      kind() === 'list'
        ? choices()
            .split('\n')
            .map((v) => v.trim())
            .filter(Boolean)
        : kind() === 'check'
          ? undefined
          : kind() === 'between'
            ? [first(), last()]
            : [first()],
  }));
  const patch = createMemo<Partial<Worksheet>>(() =>
    panes
      ? { frozen: false, freeze_rows: Number(rows()), freeze_cols: Number(cols()) }
      : clean
        ? (preview()?.patch ?? {})
        : { [field]: { ...tab[field], [key]: rule() } },
  );
  const problem = createMemo<Label | undefined>(() => {
    if (stale()) return 'jointStale';
    if (clean) return preview()?.error;
    if (panes && (!rows() || !cols())) return 'sheetFreezeLimits';
    if (!panes && !validRule(rule(), condition)) return 'sheetBadRule';
    return layoutError({ ...tab, ...patch() });
  });
  const matches = createMemo(() =>
    condition && !problem()
      ? Object.keys(tab.cells).filter(
          (a) => includesCell(stored?.rect ?? selection, position(a)!) && matchesRule(rule(), props.point(a)),
        ).length
      : 0,
  );
  function submit(value: Partial<Worksheet>) {
    if (!stale() && props.apply(value, clean && operation() !== 'sheetTrim')) props.close();
  }
  function remove() {
    const next = { ...tab[field] };
    delete next[key];
    submit({ [field]: next });
  }
  return (
    <Dialog
      open
      title={t(panel)}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v) props.close();
      }}
      class="max-w-md"
    >
      <form
        class="docs-modal sheets-options sheets-range"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem() && (!clean || preview()?.count)) submit(patch());
        }}
      >
        <div class="sheets-target">
          <TableCellsSplit size={16} />
          <span>{tab.name}</span>
          <Show when={!panes}>
            <b>{key}</b>
          </Show>
        </div>
        <Show when={panes}>
          <div class="sheets-pair">
            <label>
              {t('sheetRows')}
              <input type="number" min="0" max="20" value={rows()} onInput={(e) => setRows(e.currentTarget.value)} />
            </label>
            <label>
              {t('sheetCols')}
              <input type="number" min="0" max="12" value={cols()} onInput={(e) => setCols(e.currentTarget.value)} />
            </label>
          </div>
          <button
            type="button"
            class="sheets-use"
            onClick={() => {
              setRows(String(selection.bottom));
              setCols(String(selection.right));
            }}
          >
            {t('sheetUseSelection')} · {selection.bottom} × {selection.right}
          </button>
        </Show>
        <Show when={!panes && !clean}>
          <div class="sheets-picker">
            <select
              aria-label={t(panel)}
              value={kind()}
              onChange={(e) => setKind(e.currentTarget.value as GridRule['kind'])}
            >
              <For
                each={
                  condition
                    ? (['above', 'below', 'between', 'contains'] as const)
                    : (['list', 'check', 'between'] as const)
                }
              >
                {(k) => <option value={k}>{t(ruleLabels[k])}</option>}
              </For>
            </select>
            <ChevronDown size={15} />
          </div>
          <Show when={kind() === 'list'}>
            <label class="sheets-choices">
              {t('sheetChoices')}
              <textarea rows={5} value={choices()} onInput={(e) => setChoices(e.currentTarget.value)} />
            </label>
          </Show>
          <Show when={kind() !== 'list' && kind() !== 'check'}>
            <div class="sheets-pair">
              <label>
                {t(kind() === 'between' ? 'sheetMin' : 'sheetValue')}
                <input
                  type="text"
                  inputmode={kind() === 'contains' ? 'text' : 'decimal'}
                  value={first()}
                  onInput={(e) => setFirst(e.currentTarget.value)}
                />
              </label>
              <Show when={kind() === 'between'}>
                <label>
                  {t('sheetMax')}
                  <input
                    type="text"
                    inputmode="decimal"
                    value={last()}
                    onInput={(e) => setLast(e.currentTarget.value)}
                  />
                </label>
              </Show>
            </div>
          </Show>
          <Show when={condition}>
            <div class="sheets-colors" role="group" aria-label={t('sheetBackground')}>
              <For each={colors.slice(1)}>
                {(swatch, i) => (
                  <button
                    type="button"
                    aria-pressed={color() === i() + 1}
                    aria-label={t(colorNames[i() + 1])}
                    title={t(colorNames[i() + 1])}
                    style={{ '--swatch': swatch }}
                    onClick={() => setColor(i() + 1)}
                  >
                    <Show when={color() === i() + 1}>
                      <Check size={16} />
                    </Show>
                  </button>
                )}
              </For>
            </div>
            <output style={{ '--swatch': colors[color()] }}>
              {t('sheetMatches')}
              <strong>{matches()}</strong>
            </output>
          </Show>
        </Show>
        <Show when={clean}>
          <div class="sheets-picker">
            <select
              aria-label={t('sheetClean')}
              value={operation()}
              onChange={(e) => setOperation(e.currentTarget.value as CleanupKind)}
            >
              <For each={['sheetTrim', 'sheetUnique', 'sheetSplit'] as const}>
                {(k) => <option value={k}>{t(k)}</option>}
              </For>
            </select>
            <ChevronDown size={15} />
          </div>
          <Show when={operation() === 'sheetSplit'}>
            <label class="sheets-choices">
              {t('sheetSeparator')}
              <input
                type="text"
                value={separator()}
                maxLength={16}
                onInput={(e) => setSeparator(e.currentTarget.value)}
              />
            </label>
          </Show>
          <Show when={selection.top !== selection.bottom}>
            <label>
              <input type="checkbox" checked={header()} onChange={(e) => setHeader(e.currentTarget.checked)} />
              {t('sheetHeader')}
            </label>
          </Show>
          <Show when={!problem()}>
            <div class="sheets-changes">
              <output>
                {t('sheetChanges')}
                <strong>{preview()?.count}</strong>
              </output>
              <For each={preview()?.changes}>
                {(c) => (
                  <div>
                    <b>{c.key}</b>
                    <del title={c.before}>{c.before || '—'}</del>
                    <ArrowRight size={13} />
                    <span title={c.after}>{c.after || '—'}</span>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </Show>
        <Show
          when={
            problem() &&
            (problem() !== 'sheetBadRule' ||
              (kind() === 'list' ? !!choices() : !!first() && (kind() !== 'between' || !!last())))
          }
        >
          <div role="alert" class="docs-warning">
            {t(problem()!)}
          </div>
        </Show>
        <div class="docs-controls">
          <Show when={stored}>
            <Button type="button" variant="ghost" size="sm" disabled={stale()} onClick={remove}>
              <Trash2 size={14} />
              {t('sheetRemoveRule')}
            </Button>
          </Show>
          <Show when={panes}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={stale()}
              onClick={() => submit({ frozen: false, freeze_cols: 0, freeze_rows: 0 })}
            >
              {t('sheetUnfreeze')}
            </Button>
          </Show>
          <Button type="button" variant="ghost" size="sm" onClick={props.close}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={!!problem() || (clean && !preview()?.count)}>
            {t('sheetApply')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
