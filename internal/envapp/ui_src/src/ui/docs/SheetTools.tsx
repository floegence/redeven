import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowDownAZ, ArrowUpAZ, Columns3, CopyPlus, Rows3, Trash2 } from 'lucide-solid';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { address, letter, maxCells, maxSheets, extent, type Worksheet, type Cell } from './workbook';
import { areas, overlap } from './gridRules';
import { shiftedLayout, canShift, matches, replaceInputs, type GridOperation, type Rectangle } from './sheetOperations';
import type { Label } from './workspace';
export type Panel = 'sheetStructure' | 'sheetOrder' | 'sheetFind';
export type Filter = { column: number; start: number; last: number; text: string };
export function SheetTools(props: {
  panel: Panel;
  t: (k: Label) => string;
  sheet: Worksheet;
  count: number;
  index: number;
  area: Rectangle;
  editable: boolean;
  filter?: Filter;
  close: () => void;
  run: (op: GridOperation) => void;
  duplicate: () => void;
  replace: (cells: Worksheet['cells']) => void;
  display: (a: string) => string;
  find: (p: Cell) => void;
  onFilter: (filter?: Filter) => void;
}) {
  const { t, panel } = props,
    i18n = useI18n();
  // Keep commands attached to the snapshot shown when the dialog opened.
  const tab = props.sheet,
    idx = props.index,
    sel = props.area;
  const single = sel.left === sel.right && sel.top === sel.bottom;
  const last = extent(tab);
  const data = single ? { top: 1, left: 1, bottom: Math.max(sel.top, last.y), right: Math.max(sel.left, last.x) } : sel;
  const [column, setColumn] = createSignal(props.filter?.column ?? sel.left),
    [header, setHeader] = createSignal(true);
  const area = () => ({ ...data, top: data.top + Number(header()) });
  const [query, setQuery] = createSignal(panel === 'sheetOrder' ? (props.filter?.text ?? '') : ''),
    [replacement, setReplacement] = createSignal('');
  const [remove, confirm] = createSignal(false),
    [error, setError] = createSignal<Label>();
  const all = createMemo(() => (panel === 'sheetFind' ? matches(tab, query(), props.display) : []));
  const targets = () => all().filter((p) => tab.cells[address(p)].includes(query()));
  const stale = () => tab !== props.sheet || idx !== props.index;
  const locked = () => stale() || !props.editable;
  function shift(axis: 'x' | 'y', remove: boolean) {
    const at = axis === 'x' ? sel.left : sel.top,
      count = (axis === 'x' ? sel.right : sel.bottom) - at + 1;
    const op = { kind: 'axis' as const, sheet: idx, axis, at, count, remove };
    if (!canShift(tab, op)) {
      setError(
        !shiftedLayout(tab, op)
          ? 'sheetMergedBlocked'
          : canShift({ ...tab, charts: undefined }, op)
            ? 'sheetChartBlocked'
            : 'sheetLimit',
      );
      return;
    }
    props.run(op);
  }
  function sort(descending: boolean) {
    const r = area();
    if ((r.right - r.left + 1) * (r.bottom - r.top + 1) > maxCells) {
      setError('sheetLimit');
      return;
    }
    if (areas(tab.merges).some((m) => overlap(m.rect, r))) {
      setError('sheetMergedBlocked');
      return;
    }
    props.run({ kind: 'sort', sheet: idx, area: r, column: column(), descending });
  }
  function range(r: Rectangle) {
    return letter(r.left) + r.top + ':' + letter(r.right) + r.bottom;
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
      <div class="docs-modal sheets-options">
        <strong>
          {tab.name} · {range(panel === 'sheetOrder' ? data : sel)}
        </strong>
        <Show when={panel === 'sheetStructure'}>
          <div class="sheets-commands">
            <button type="button" disabled={locked()} onClick={() => shift('y', false)}>
              <Rows3 />
              {t('sheetInsertRow')}
            </button>
            <button type="button" disabled={locked()} onClick={() => shift('x', false)}>
              <Columns3 />
              {t('sheetInsertCol')}
            </button>
            <button type="button" disabled={locked()} onClick={() => shift('y', true)}>
              <Trash2 />
              {t('sheetRemoveRow')}
            </button>
            <button type="button" disabled={locked()} onClick={() => shift('x', true)}>
              <Trash2 />
              {t('sheetRemoveCol')}
            </button>
            <button type="button" disabled={locked() || props.count >= maxSheets} onClick={props.duplicate}>
              <CopyPlus />
              {t('sheetDuplicate')}
            </button>
            <button type="button" disabled={locked() || props.count <= 1} onClick={() => confirm(true)}>
              <Trash2 />
              {t('sheetRemove')}
            </button>
          </div>
          <Show when={remove()}>
            <div class="docs-controls">
              <Button variant="ghost" size="sm" onClick={() => confirm(false)}>
                {i18n.t('common.actions.cancel')}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={locked()}
                onClick={() => props.run({ kind: 'deleteTab', sheet: idx })}
              >
                {t('sheetRemove')} · {tab.name}
              </Button>
            </div>
          </Show>
        </Show>
        <Show when={panel === 'sheetOrder'}>
          <label>
            <input type="checkbox" checked={header()} onChange={(e) => setHeader(e.currentTarget.checked)} />
            {t('sheetHeader')}
          </label>
          <select
            aria-label={t('sheetOrder')}
            value={column()}
            onChange={(e) => setColumn(Number(e.currentTarget.value))}
          >
            <For each={Array.from({ length: data.right - data.left + 1 }, (_, i) => data.left + i)}>
              {(x) => (
                <option value={x} selected={column() === x}>
                  {letter(x)} {header() ? props.display(letter(x) + data.top).slice(0, 40) : ''}
                </option>
              )}
            </For>
          </select>
          <div class="sheets-commands">
            <button
              type="button"
              disabled={locked() || area().top >= data.bottom || !!props.filter}
              onClick={() => sort(false)}
            >
              <ArrowDownAZ />
              {t('sheetAsc')}
            </button>
            <button
              type="button"
              disabled={locked() || area().top >= data.bottom || !!props.filter}
              onClick={() => sort(true)}
            >
              <ArrowUpAZ />
              {t('sheetDesc')}
            </button>
          </div>
          <input
            type="text"
            placeholder={t('sheetFilter')}
            aria-label={t('sheetFilter')}
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <div class="docs-controls">
            <Button
              size="sm"
              disabled={stale() || !query() || area().top > data.bottom}
              onClick={() =>
                areas(tab.merges).some((m) => m.rect.top !== m.rect.bottom)
                  ? setError('sheetMergedBlocked')
                  : props.onFilter({ column: column(), start: area().top, last: data.bottom, text: query() })
              }
            >
              {t('sheetFilter')}
            </Button>
          </div>
        </Show>
        <Show when={panel === 'sheetFind'}>
          <input
            ref={(el) => queueMicrotask(() => el.focus())}
            type="text"
            value={query()}
            placeholder={t('sheetSearch')}
            aria-label={t('sheetSearch')}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <Show when={props.editable}>
            <input
              type="text"
              maxLength={8192}
              value={replacement()}
              placeholder={t('sheetReplace')}
              aria-label={t('sheetReplace')}
              onInput={(e) => setReplacement(e.currentTarget.value)}
            />
          </Show>
          <div class="sheets-matches">
            <For each={all().slice(0, 100)}>
              {(p) => (
                <button type="button" disabled={stale()} onClick={() => props.find(p)}>
                  <b>{address(p)}</b>
                  <span>{tab.cells[address(p)]}</span>
                </button>
              )}
            </For>
          </div>
          <div class="docs-controls">
            <small>
              {t('sheetCount')} · {all().length}
            </small>
            <span class="docs-space" />
            <Show when={props.editable}>
              <Button
                size="sm"
                disabled={locked() || !targets().length || query() === replacement()}
                onClick={() => {
                  const next = replaceInputs(tab, targets(), query(), replacement());
                  if (next) props.replace(next);
                  else setError('sheetLimit');
                }}
              >
                {t('sheetReplaceAll')} ({targets().length})
              </Button>
            </Show>
          </div>
        </Show>
        <Show when={stale() || error()}>
          <p role="alert">{t(stale() ? 'stale' : error()!)}</p>
        </Show>
      </div>
    </Dialog>
  );
}
