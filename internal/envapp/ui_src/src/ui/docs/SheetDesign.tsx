import { Button } from '@floegence/floe-webapp-core/ui';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { Table2, Hash } from 'lucide-solid';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { createClientId } from '../utils/clientId';
import type { Label } from './workspace';
import { areaName, areaSize, parseArea } from './gridRules';
import { address, type Cell, type Rectangle, type Worksheet, maxCells } from './workbook';
import {
  analysisError,
  numberPatch,
  numberRenderer,
  parsePattern,
  sourceAt,
  tablePatch,
  type DataTable,
} from './sheetAnalysis';
export type DesignPanel = 'sheetTable' | 'sheetNumberFormat';
export function SheetDesign(props: {
  panel: DesignPanel;
  tab: Worksheet;
  source: Rectangle;
  anchor: Cell;
  sample?: number;
  t: (k: Label) => string;
  editable: boolean;
  apply: (v: Partial<Worksheet>) => boolean;
  close: () => void;
}) {
  const { panel, t, tab, source } = props,
    i18n = useI18n();
  const table = panel === 'sheetTable',
    existing = table ? sourceAt(tab, props.anchor) : undefined;
  let n = 1;
  while (Object.values(tab.tables ?? {}).some((v) => v.name.toLowerCase() === t('sheetTable').toLowerCase() + ' ' + n))
    n++;
  const id = existing?.id ?? createClientId();
  const [draft, setDraft] = createSignal<DataTable>(
    existing?.spec ?? {
      name: t('sheetTable') + ' ' + n,
      range: areaName(source),
      banded: true,
      totals: true,
      expand: true,
    },
  );
  const [code, setCode] = createSignal(tab.numbers?.[address(props.anchor)] ?? '#,##0.00');
  const sample = numberRenderer(i18n.locale());
  const locked = () => tab !== props.tab || !props.editable;
  const change = () => tablePatch(tab, { ...tab.tables, [id]: draft() });
  const issue = createMemo<Label | undefined>(() =>
    locked()
      ? 'jointStale'
      : table
        ? analysisError({ ...tab, ...change() })
        : areaSize(source) > maxCells
          ? 'sheetLimit'
          : !parsePattern(code())
            ? 'sheetPatternHint'
            : undefined,
  );
  function commit(change?: Partial<Worksheet>) {
    if (change && !locked() && props.apply(change)) props.close();
  }
  function remove() {
    if (!table) return commit(numberPatch(tab, source, ''));
    const next = { ...tab.tables };
    delete next[id];
    commit(tablePatch(tab, next));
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
        class="docs-modal sheets-design sheets-fields"
        onSubmit={(e) => {
          e.preventDefault();
          if (!issue()) commit(table ? change() : numberPatch(tab, source, code()));
        }}
      >
        <div class="sheets-target">
          {table ? <Table2 size={16} /> : <Hash size={16} />}
          <span>{tab.name}</span>
          <b>{table ? draft().range : areaName(source)}</b>
        </div>
        <Show
          when={table}
          fallback={
            <>
              <label>
                {t('sheetPattern')}
                <input type="text" value={code()} maxLength={24} onInput={(e) => setCode(e.currentTarget.value)} />
              </label>
              <div class="sheets-presets">
                <For each={['#,##0', '0.00', '0.0#%', '$#,##0.00', '€#,##0.00', '¥#,##0.00']}>
                  {(v) => (
                    <button type="button" aria-pressed={code() === v} onClick={() => setCode(v)}>
                      {v}
                    </button>
                  )}
                </For>
              </div>
              <output>{sample(code(), props.sample ?? 1234.567)}</output>
            </>
          }
        >
          <div class="sheets-field-pair">
            <label>
              {t('sheetName')}
              <input
                value={draft().name}
                maxLength={64}
                onInput={(e) => setDraft({ ...draft(), name: e.currentTarget.value })}
              />
            </label>
            <label>
              {t('sheetChartRange')}
              <input
                value={draft().range}
                onInput={(e) => setDraft({ ...draft(), range: e.currentTarget.value.toUpperCase() })}
              />
            </label>
          </div>
          <Show when={parseArea(draft().range)}>
            {(r) => (
              <div class="sheets-table-demo" data-band={draft().banded}>
                <For each={Array.from({ length: Math.min(4, r().right - r().left + 1) }, (_, i) => i)}>
                  {(i) => (
                    <div>
                      <strong>{tab.cells[address({ x: r().left + i, y: r().top })] || '—'}</strong>
                      <i />
                      <i />
                      <i />
                    </div>
                  )}
                </For>
              </div>
            )}
          </Show>
          <For each={['banded', 'totals', 'expand'] as const}>
            {(k) => (
              <label class="sheets-toggle">
                <input
                  type="checkbox"
                  checked={draft()[k]}
                  onChange={(e) => setDraft({ ...draft(), [k]: e.currentTarget.checked })}
                />
                {t(k === 'banded' ? 'sheetBanded' : k === 'totals' ? 'sheetTotals' : 'sheetGrow')}
              </label>
            )}
          </For>
        </Show>
        <Show when={issue()}>{(v) => <div role="alert">{t(v())}</div>}</Show>
        <div class="docs-controls">
          <Show when={!table || existing}>
            <Button type="button" size="sm" variant="ghost" disabled={locked()} onClick={remove}>
              {t(table ? 'sheetUnmake' : 'sheetAuto')}
            </Button>
          </Show>
          <Button type="button" size="sm" variant="ghost" onClick={props.close}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={!!issue()}>
            {t('sheetApply')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
