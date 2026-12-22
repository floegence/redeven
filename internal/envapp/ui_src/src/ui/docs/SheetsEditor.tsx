import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  onCleanup,
  onMount,
  untrack,
  type JSX,
} from 'solid-js';
import {
  ChevronDown,
  PaintRoller,
  TableCellsMerge,
  TableCellsSplit,
  ListFilter,
  PanelsTopLeft,
  Table2,
  Hash,
  ChartColumn,
  MessageSquarePlus,
  Palette,
  ArrowDownUp,
  ArrowDownToLine,
  ArrowDownWideNarrow,
  FileSpreadsheet,
  FileDown,
  Grid2X2Plus,
  Search,
  Bold,
  Download,
  FileUp,
  Highlighter,
  Italic,
  PanelTop,
  Percent,
  Plus,
  Redo2,
  Undo2,
  Check,
  X,
  SquarePen,
} from 'lucide-solid';
import { ActionStrip, type ToolAction } from './ActionStrip';
import { createClientId } from '../utils/clientId';
import { useI18n } from '../i18n';
import type { DocsWorkspace, Label } from './workspace';
import {
  address,
  letter,
  position,
  columns,
  rows,
  maxCells,
  maxBytes,
  maxSheets,
  extent,
  bounds,
  validSize,
  validSheet,
  delimited,
  matrix,
  encodeRows,
  safeText,
  type Cell,
  type Workbook,
  type Worksheet,
} from './workbook';
import type { Calculation, SheetOperation } from './sheetEngine';
import { SheetTools, type Filter, type Panel } from './SheetTools';
import { calculationWorker } from './sheetPreview';
import { SheetRedi } from './SheetRedi';
import type { SheetSession } from './writing';
import type { SheetLink } from './sheetLinks';
import { SheetCharts } from './SheetCharts';
import { SheetFormats, cellStyle, colors } from './SheetFormats';
import { sheetPresence } from './sheetPresence';
import { hue, personName } from './People';
import type { State as DiscussionState } from './Discussions';
import './sheets.css';
import './sheetDetails.css';
import {
  areas,
  areaName,
  areaSize,
  overlap,
  includesCell,
  expandedRange,
  mergePatch,
  freezeRows,
  layoutError,
  matchesRule,
  accepts,
  sameRule,
  ruleLabels,
  type GridRule,
} from './gridRules';
import { paintRange } from './gridActions';
import { RangeTools, type RangePanel } from './RangeTools';
import { SheetCommands, type Command } from './SheetCommands';
import './gridTools.css';
import { SheetDesign, type DesignPanel } from './SheetDesign';
import { SheetReport, type ReportDraft } from './SheetReport';
import { SheetPivots } from './SheetPivots';
import {
  profile,
  analysisError,
  numberRenderer,
  extendTables,
  sources,
  numberPatch,
  type PivotData,
} from './sheetAnalysis';
import { matchRow } from './sheetOrder';
import './sheetAnalysis.css';
import { formulaAssist } from './FormulaAssist';

import { gridViewport, top, rowHeight } from './gridViewport';
import { SheetControl } from './SheetControl';
const origin = { x: 1, y: 1 };
const cellBytes = (s: string) => new TextEncoder().encode(s).length;
const emptyBook: Workbook = { version: 1, sheets: [{ id: '', name: '', cells: {} }] };

export default function SheetsEditor(props: {
  header: (tools: JSX.Element) => JSX.Element;
  linked?: SheetLink;
  createBoard: (args: import('./BoardSetup').Launch) => void;
  w: DocsWorkspace;
  t: (k: Label) => string;
  execute: boolean;
  visible: boolean;
  discussion: DiscussionState;
  importExcel: () => void;
}) {
  const { w, t } = props,
    i18n = useI18n();
  const book = createMemo(() => w.draft().workbook ?? emptyBook);
  const [index, setIndex] = createSignal(0),
    [anchor, setAnchor] = createSignal(origin),
    [end, setEnd] = createSignal(origin);
  const sheet = createMemo(() => book().sheets[index()] ?? book().sheets[0]);
  const merges = createMemo(() => areas(sheet().merges));
  const validation = createMemo(() => areas(sheet().validation));
  const conditions = createMemo(() => areas(sheet().conditions));
  const merged = (p: Cell) => merges().find((m) => includesCell(m.rect, p))?.rect;
  const ruleAt = (p: Cell) => validation().find((m) => includesCell(m.rect, p))?.value;
  const range = createMemo(() => expandedRange(bounds(anchor(), end()), merges()));
  const unmerge = createMemo(() => merges().some((m) => overlap(m.rect, range())));
  const [rangePanel, setRangePanel] = createSignal<RangePanel>();
  const [painter, setPainter] = createSignal<number>();
  let paintCode = '';
  const [design, setDesign] = createSignal<DesignPanel>();
  const [pivots, setPivots] = createSignal(false);
  const tables = createMemo(() => sources(sheet().tables));
  const tableAt = (p: Cell) => tables().find((v) => includesCell(v.rect, p));
  const activeTable = createMemo(() => tableAt(anchor()));
  const source = () => (areaSize(range()) > 1 ? range() : (activeTable()?.rect ?? bounds(origin, extent(sheet()))));
  const renderCustom = createMemo(() => numberRenderer(i18n.locale()));
  const [menuPoint, setMenuPoint] = createSignal({ x: 0, y: 0, keyboard: false, toolbar: false });
  let editor!: HTMLDivElement;
  const ref = () => address(anchor());
  // Disclose existing constraints at the point of entry, including read-only grids.
  const selectedRules = createMemo(() => {
    if (painter() !== undefined || areaSize(range()) > 1) return [];
    return [...validation(), ...conditions()]
      .filter((m) => includesCell(m.rect, anchor()))
      .map(({ value, key }) => {
        const label =
          t(ruleLabels[value.kind]) + (value.kind === 'list' || !value.args ? '' : ' · ' + value.args.join(' – '));
        const panel = value.color ? ('sheetConditions' as const) : ('sheetValidation' as const);
        return {
          panel,
          label,
          hint: t(panel) + ' · ' + key + ' · ' + label,
          swatch: value.color ? colors[value.color] : undefined,
        };
      });
  });
  const [error, fail] = createSignal<Label>(),
    [failed, setFailed] = createSignal(false),
    [pending, setPending] = createSignal(true);
  const [calc, setCalc] = createSignal<Calculation>(),
    [rename, setRename] = createSignal(false),
    [editing, setEditing] = createSignal(false);
  const [undoDepth, setUndo] = createSignal(0),
    [redoDepth, setRedo] = createSignal(0);
  const [panel, setPanel] = createSignal<Panel>(),
    [filter, setFilter] = createSignal<Filter>();
  const [chat, setChat] = createSignal<SheetSession>(),
    [chatOpen, openChat] = createSignal(false);
  const scope = () => {
    const r = range();
    return sheet().id + '!' + letter(r.left) + r.top + ':' + letter(r.right) + r.bottom;
  };
  const discussion = props.discussion;
  const [charts, setCharts] = createSignal(false);
  const [menu, setMenu] = createSignal<'format' | 'files' | 'data'>();
  const peers = sheetPresence(w, () => props.visible, scope);
  const tabPeers = createMemo(() => peers().filter((p) => p.tab === sheet().id));
  const notes = createMemo(() => {
    const items = new Map<string, ReturnType<typeof discussion.active>[number]>();
    for (const item of discussion.active()) {
      if (!item.cell || item.offset < 0) continue;
      const [id, a] = item.cell.split('!');
      if (id === sheet().id && !items.has(a)) items.set(a, item);
    }
    return items;
  });
  const comment = () => void discussion.startCell(sheet().id, ref());
  createEffect(() => {
    if (discussion.open()) {
      setPivots(false);
      setCharts(false);
      openChat(false);
      setMenu();
    }
  });
  createEffect(() => {
    if (chatOpen()) {
      setPivots(false);
      discussion.close();
      setCharts(false);
      setMenu();
    }
  });
  function dismissMenu() {
    const trigger = editor.querySelector<HTMLButtonElement>('.sheets-menu-toggle[aria-expanded="true"]');
    const focusTarget =
      menu() === 'data' && !menuPoint().toolbar
        ? grid
        : (trigger ?? editor.querySelector<HTMLButtonElement>('.docs-overflow') ?? grid);
    setMenu();
    focusTarget.focus({ preventScroll: true });
  }
  function panelKeys(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      dismissMenu();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(e.key)) return;
    const items = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:enabled'));
    const current = items.indexOf(e.target as HTMLButtonElement);
    if (e.key === 'Tab') {
      if (current === (e.shiftKey ? 0 : items.length - 1)) {
        e.preventDefault();
        dismissMenu();
      }
      return;
    }
    e.preventDefault();
    items[
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    ]?.focus();
  }
  createEffect(() => {
    const opened = menu();
    if (!opened || opened === 'data') return;
    queueMicrotask(() => {
      if (editor.isConnected && menu() === opened)
        editor.querySelector<HTMLButtonElement>('.sheets-menu button:enabled')?.focus({ preventScroll: true });
    });
  });
  onMount(() => {
    discussion.bindCell(locate);
    const outside = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.sheets-menu,.sheets-menu-toggle')) setMenu();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (menu() || painter() !== undefined)) {
        if (menu()) dismissMenu();
        else {
          setPainter();
          grid.focus();
        }
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    onCleanup(() => {
      discussion.bindCell();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    });
  });
  const canPivot = () => !filter() && (editable() || Object.keys(sheet().pivots ?? {}).length > 0);
  function showPivots() {
    discussion.close();
    openChat(false);
    setCharts(false);
    setMenu();
    setPivots(!pivots());
  }
  function snapshot(d: PivotData) {
    if (!editable() || book().sheets.length >= maxSheets) {
      fail('sheetLimit');
      return;
    }
    const cells: Worksheet['cells'] = {};
    const write = (i: number, label: string, nums: (string | number | undefined)[]) => {
      cells['A' + i] = safeText(label || '—');
      nums.forEach((v, j) => {
        if (v !== undefined) cells[letter(j + 2) + i] = typeof v === 'string' ? safeText(v || '—') : String(v);
      });
    };
    write(1, d.dimension, d.headers ?? [...d.columns, d.columns.length ? t('sheetTotal') : d.metric]);
    d.rows.forEach((row, i) => write(i + 2, row.path?.join(' / ') ?? row.label, row.cells));
    write(d.rows.length + 2, t('sheetTotal'), d.totals);
    nextTab(cells);
    setPivots(false);
  }
  function showCharts() {
    setPivots(false);
    discussion.close();
    openChat(false);
    setMenu();
    setCharts(!charts());
  }
  function mark(area: string) {
    const [a, b] = area.split(':').map(position);
    if (!a || !b) return;
    setFilter();
    select(a);
    setEnd(b);
    if (grid.closest('.sheets-workspace')!.clientWidth < 760) {
      setCharts(false);
      setPivots(false);
    }
  }
  const [report, setReport] = createSignal<ReportDraft>();
  async function beginReport(dashboard = false) {
    const target = scope(),
      range = areaName(source());
    if (!editable() || !(await w.flush()) || closed || !editable() || target !== scope() || w.dirty()) return;
    if (dashboard) props.createBoard({ book: w.head()!.id, tab: sheet().id, range });
    else setReport({ tab: sheet(), source: w.head()!, range, notes: '' });
  }
  async function startChat() {
    if (!props.execute || !editable()) return;
    const r = range(),
      selection = scope();
    if ((r.right - r.left + 1) * (r.bottom - r.top + 1) > 1000) {
      fail('sheetRangeLimit');
      return;
    }
    if (!(await w.flush()) || !editable() || closed || selection !== scope()) return;
    setChat({ base: w.head()!, selection, editor: 'cells', resume: false });
    openChat(true);
  }
  function toggleChat() {
    if (chatOpen()) openChat(false);
    else if (chat() && chat()!.base === w.head()) openChat(true);
    else void startChat();
  }
  function accept(next: Workbook) {
    undo.push(book());
    if (undo.length > 40) undo.shift();
    setUndo(undo.length);
    redo = [];
    setRedo(0);
    session = undefined;
    own = next;
  }
  function locate(id: string, key: string) {
    const i = book().sheets.findIndex((s) => s.id === id),
      c = position(key);
    if (c && i >= 0) {
      switchTab(i);
      select(c);
      if (grid.closest('.sheets-workspace')!.clientWidth < 760) openChat(false);
    }
  }
  // Resolve only after opening the source under the reader's current grant.
  // An absent object must not silently open the first pivot or chart.
  createEffect(() => {
    const link = props.linked;
    if (!link) return;
    untrack(() => {
      const at = book().sheets.findIndex((s) => s.id === link.tab);
      const tab = book().sheets[at];
      if (!tab || link.id !== w.head()?.id) {
        fail('sheetSourceMissing');
        return;
      }
      switchTab(at);
      const range =
        link.kind === 'table'
          ? tab.tables?.[link.key]?.range
          : link.kind === 'pivot'
            ? tab.pivots?.[link.key]?.range
            : link.kind === 'chart'
              ? tab.charts?.[link.key]?.range
              : link.key;
      if (!range) {
        fail('sheetSourceMissing');
        return;
      }
      mark(range);
      if (link.kind === 'pivot') setPivots(true);
      if (link.kind === 'chart') setCharts(true);
    });
  });
  function duplicate() {
    setPanel();
    if (!editable() || book().sheets.length >= maxSheets) return;
    const original = sheet();
    let n = 2,
      name = '';
    do {
      const suffix = ' (' + n++ + ')';
      name =
        Array.from(original.name)
          .slice(0, 31 - suffix.length)
          .join('') + suffix;
    } while (!validSheet(name, book().sheets));
    const tab = { ...structuredClone(original), id: createClientId(), name };
    publish({ version: 1, sheets: [...book().sheets, tab] });
    if (book().sheets.at(-1) === tab) switchTab(book().sheets.length - 1);
  }
  async function excel() {
    try {
      const blob = await w.exportExcel();
      if (!blob || closed) {
        if (!closed) fail('failed');
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (w.draft().title || t('sheetBlank')) + '.xlsx';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch {
      if (!closed) fail('sheetExcelBlocked');
    }
  }
  let grid!: HTMLDivElement, file!: HTMLInputElement;
  let worker: Worker | undefined,
    seq = 0,
    timer: number,
    watch: number,
    closed = false;
  let undo: Workbook[] = [],
    redo: Workbook[] = [];
  let own = book(),
    session: Workbook | undefined;
  const change = w.setGridTask;
  const editable = () => w.editable() && !w.gridTask() && !w.remote() && !filter();
  const renderNumbers = createMemo(() => new Intl.NumberFormat(i18n.locale(), { maximumFractionDigits: 2 }));
  const percentage = createMemo(
    () => new Intl.NumberFormat(i18n.locale(), { style: 'percent', maximumFractionDigits: 2 }),
  );
  const decimal = createMemo(
    () => new Intl.NumberFormat(i18n.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  );
  function clearUndo() {
    undo = [];
    redo = [];
    session = undefined;
    setUndo(0);
    setRedo(0);
    // An unrelated peer transaction must not tear down the focused input.
    const old = own.sheets[index()],
      current = sheet();
    if (
      !editable() ||
      old?.id !== current.id ||
      old.cells[ref()] !== current.cells[ref()] ||
      (draft && !sameRule(draft.rule, ruleAt(anchor())))
    ) {
      if (draft) {
        draft.node.value = current.cells[ref()] ?? '';
        draft = undefined;
        fail('jointStale');
      }
      setEditing(false);
    }
  }
  function install(next: Workbook, structural = false) {
    own = next;
    w.update({ workbook: next }, structural);
  }
  function publish(next: Workbook, typing = false, structural = false) {
    if (!editable()) return false;
    if (!validSize(next)) {
      fail(next.sheets.map((s) => layoutError(s) ?? analysisError(s)).find(Boolean) ?? 'sheetLimit');
      return false;
    }
    if (!typing || !session) {
      const old = book();
      undo.push(old);
      if (undo.length > 40) undo.shift();
      setUndo(undo.length);
      redo = [];
      setRedo(0);
      session = typing ? old : undefined;
    }
    fail();
    install(next, structural);
    return true;
  }
  function travel(back = true) {
    if (!editable()) return;
    setFilter();
    const next = (back ? undo : redo).pop();
    if (!next) return;
    (back ? redo : undo).push(book());
    session = undefined;
    setUndo(undo.length);
    setRedo(redo.length);
    setIndex(Math.min(index(), next.sheets.length - 1));
    install(next, true);
    grid.focus({ preventScroll: true });
  }
  function updateTab(patch: Partial<Worksheet>, typing = false, structural = false) {
    return publish(
      { ...book(), sheets: book().sheets.map((s, i) => (index() === i ? { ...s, ...patch } : s)) },
      typing,
      structural,
    );
  }
  function stopWorker() {
    clearTimeout(watch);
    worker?.terminate();
    worker = undefined;
  }
  let calculated: Workbook | undefined;
  let previousResult: Calculation | undefined;
  function request(op?: SheetOperation) {
    const input = book();
    if (closed || input === emptyBook) return;
    const ticket = ++seq;
    clearTimeout(timer);
    clearTimeout(watch);
    setPending(true);
    setFailed(false);
    if (op) change(true);
    function reject() {
      if (ticket !== seq || closed) return;
      stopWorker();
      change(false);
      setPending(false);
      setFailed(true);
      setCalc(undefined);
    }
    try {
      if (!worker) worker = calculationWorker();
      worker.onerror = reject;
      worker.onmessage = ({ data }: { data: { sequence: number; result?: Calculation; blocked?: boolean } }) => {
        if (closed || data.sequence !== seq) return;
        if (data.blocked) {
          clearTimeout(watch);
          change(false);
          setPending(false);
          fail('sheetReferenced');
          return;
        }
        if (!data.result) {
          reject();
          return;
        }
        clearTimeout(watch);
        change(false);
        if (input !== book()) return;
        if (data.result.updated) {
          setPending(false);
          if (editable()) {
            batch(() => {
              publish(data.result!.updated!, false, !!op && ('kind' in op || 'rename' in op));
              setRename(false);
              if (op && 'kind' in op && op.kind === 'deleteTab') switchTab(Math.min(index(), book().sheets.length - 1));
            });
          }
          return;
        }
        calculated = input;
        previousResult = data.result;
        setCalc(data.result);
        setPending(false);
      };
      watch = window.setTimeout(reject, 8000);
      worker.postMessage({ sequence: ticket, book: input, op });
    } catch {
      reject();
    }
  }
  createEffect(() => {
    const input = book();
    untrack(() => {
      if (input !== own) {
        clearUndo();
        setMenu();
        setPainter();
        setFilter();
        own = input;
        change(false);
        setRename(false);
        if (index() >= input.sheets.length) setIndex(0);
      }
      if (
        calc() &&
        calculated?.sheets.length === input.sheets.length &&
        input.sheets.every(
          (s, i) => s.name === calculated!.sheets[i].name && s.cells === calculated!.sheets[i].cells,
        ) &&
        !w.gridTask()
      )
        return;
      seq++;
      clearTimeout(watch);
      clearTimeout(timer);
      setPending(true);
      setCalc(undefined);
      timer = window.setTimeout(() => request(), 85);
    });
  });
  onCleanup(() => {
    closed = true;
    change(false);
    clearTimeout(timer);
    stopWorker();
  });
  function point(a: string) {
    return calc()?.values[index()]?.[a];
  }
  // Only unchanged literals can retain their presentation while the worker
  // recalculates. Never let a cached value reach analysis or formula results.
  function visiblePoint(a: string) {
    const current = point(a);
    if (current || !pending()) return current;
    const last = calculated?.sheets[index()],
      tab = sheet(),
      raw = tab.cells[a];
    if (raw && !raw.startsWith('=') && tab.id === last?.id && raw === last.cells[a])
      return previousResult?.values[index()]?.[a];
  }
  function display(a: string) {
    const p = visiblePoint(a),
      format = sheet().formats?.[a] ?? 0;
    if (p?.number !== undefined) {
      const pattern = sheet().numbers?.[a];
      if (pattern) return renderCustom()(pattern, p.number);
      if (format & 8) return percentage().format(p.number);
      if (format & 16) return decimal().format(p.number);
    }
    const raw = sheet().cells[a] ?? '';
    return p?.value ?? (raw.startsWith('=') && pending() ? '…' : raw);
  }
  function setValue(a: string, value: string, typing = false) {
    if (!editable() || (sheet().cells[a] ?? '') === value) return;
    const cells = { ...sheet().cells };
    if (value) cells[a] = value;
    else delete cells[a];
    const p = position(a)!;
    updateTab(extendTables(sheet(), cells, bounds(p, p)), typing);
  }
  // Validated inputs may pass through incomplete values during typing or IME.
  let draft: { node: HTMLInputElement; key: string; id: string; rule: GridRule; before: string } | undefined;
  function cellInput(value: string, node: HTMLInputElement) {
    const key = ref(),
      existing = sheet().cells[key] ?? '';
    if (!editable()) return;
    const rule = ruleAt(anchor());
    if (rule) {
      draft ??= { node, key, id: sheet().id, rule, before: existing };
      node.value = value;
      return;
    }
    if (value === existing) return;
    if (cellBytes(value) > 8192 || value.includes('\0')) {
      node.value = existing;
      fail('sheetLimit');
      return;
    }
    setValue(key, value, true);
    if ((sheet().cells[key] ?? '') !== value) node.value = existing;
  }
  const assistance = formulaAssist(
    () => editor,
    () => sheet().name,
    cellInput,
    t,
  );
  function finish(cancel = false) {
    assistance.close();
    if (draft) {
      const { node, key, id, rule, before } = draft;
      draft = undefined;
      if (!cancel && editable() && sheet().id === id && ref() === key) {
        if ((sheet().cells[key] ?? '') !== before || !sameRule(ruleAt(anchor()), rule)) fail('jointStale');
        else if (!accepts(rule, node.value)) fail('sheetRejected');
        else setValue(key, node.value);
      }
      node.value = sheet().cells[ref()] ?? '';
    }
    if (cancel && session && undo.at(-1) === session && editable()) {
      undo.pop();
      setUndo(undo.length);
      install(session);
    }
    session = undefined;
    setEditing(false);
    if (w.composing()) w.compose(false);
  }
  // Filtering is a view over physical coordinates. Never renumber cells or
  // silently apply a rectangular command across hidden rows.
  const filtered = createMemo<number[] | undefined>((previous) => {
    const f = filter();
    if (!f) return;
    if (!calc()) return previous;
    const out: number[] = [];
    const last = Math.max(extent(sheet()).y, f.area.bottom);
    for (let y = 1; y <= last; y++)
      if (
        matchRow(f, y, (x) => {
          const a = letter(x) + y;
          return { shown: display(a), raw: point(a) };
        })
      )
        out.push(y);
    return out;
  });
  const { scroll, scrollEvent, offsets, panes, template, visibleX, visibleY, rowIndex, reveal, colStyle } =
    gridViewport(() => grid, sheet, merges, filtered, end);
  const totals = createMemo(() => {
    const table = activeTable();
    if (!table) return { count: 0, metrics: [] };
    const r = table.rect,
      values = calc()?.values[index()];
    const lines = filtered();
    const included = lines ? new Set(lines) : undefined;
    return {
      count: lines ? lines.filter((y) => y > r.top && y <= r.bottom).length : r.bottom - r.top,
      metrics:
        table.spec.totals && values
          ? profile(r, values, (y) => !included || included.has(y), true).filter(
              (m) => m.numeric && Number.isFinite(m.sum),
            )
          : [],
    };
  });
  function advance(p: Cell, x: number, y: number) {
    const r = merged(p);
    return { x: (r && x > 0 ? r.right : p.x) + x, y: (r && y > 0 ? r.bottom : p.y) + y };
  }
  // A peer can merge over the active coordinate. Keep subsequent edits on
  // the visible anchor without taking focus away from another surface.
  createEffect(() => {
    const r = merged(anchor());
    if (!r || (r.left === anchor().x && r.top === anchor().y)) return;
    untrack(() => {
      finish(true);
      const p = { x: r.left, y: r.top };
      setAnchor(p);
      setEnd(p);
    });
  });
  function select(c: Cell, extend = false, move = true) {
    if (filter() && extend) return;
    if (filtered() && !filtered()!.includes(c.y)) return;
    const next = { x: Math.min(columns, Math.max(1, c.x)), y: Math.min(rows, Math.max(1, c.y)) };
    const rect = merged(next);
    if (rect) {
      next.x = rect.left;
      next.y = rect.top;
    }
    finish();
    batch(() => {
      if (!extend) setAnchor(next);
      setEnd(next);
    });
    if (move) reveal(next);
    grid.focus({ preventScroll: true });
  }
  function switchTab(i: number) {
    finish();
    setFilter();
    setPainter();
    setMenu();
    fail();
    setRename(false);
    setIndex(i);
    grid.scrollTo(0, 0);
    select(origin);
  }
  function start(initial?: string) {
    if (!editable()) return;
    select(anchor());
    setEditing(true);
    queueMicrotask(() => {
      const input = grid.querySelector<HTMLInputElement>('.sheets-entry');
      if (!input) return;
      input.focus({ preventScroll: true });
      if (initial !== undefined) cellInput(initial, input);
      input.setSelectionRange(input.value.length, input.value.length);
      assistance.inspect(input);
    });
  }
  function inputs(node: HTMLInputElement) {
    const inspect = () => {
      if (!w.composing()) assistance.inspect(node);
    };
    node.oninput = () => {
      cellInput(node.value, node);
      inspect();
    };
    node.onfocus = inspect;
    node.onclick = inspect;
    node.onkeyup = (e) => {
      if (e.key !== 'Escape') inspect();
    };
    node.onselect = inspect;
    node.onblur = () => finish();
    node.addEventListener('compositionstart', () => {
      assistance.close();
      w.compose(true);
    });
    node.addEventListener('compositionend', () => {
      w.compose(false);
      inspect();
    });
    node.onkeydown = (e) => {
      if (e.isComposing || assistance.handle(e)) return;
      if (['Enter', 'Tab', 'Escape'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.shiftKey ? -1 : 1;
        finish(e.key === 'Escape');
        select(advance(anchor(), e.key === 'Tab' ? delta : 0, e.key === 'Enter' ? delta : 0));
      }
    };
  }
  function stats() {
    let n = 0,
      total = 0,
      num = 0;
    const r = range();
    if (r.top === r.bottom && r.left === r.right) return '';
    for (const key of Object.keys(sheet().cells)) {
      const { x, y } = position(key)!;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      n++;
      const v = point(key)?.number;
      if (v !== undefined) {
        total += v;
        num++;
      }
    }
    const fmt = renderNumbers();
    return [
      t('sheetCount') + ' ' + n,
      ...(num ? [t('sheetSum') + ' ' + fmt.format(total), t('sheetAverage') + ' ' + fmt.format(total / num)] : []),
    ].join('  ·  ');
  }
  function transform(bit: number, mask = bit === 8 || bit === 16 ? 24 : bit === 4 ? 57348 : bit) {
    if (!editable()) return;
    const r = range();
    if ((r.right - r.left + 1) * (r.bottom - r.top + 1) > maxCells) {
      fail('sheetLimit');
      return;
    }
    const key = mask ? 'formats' : 'cells';
    const values = { ...sheet().cells },
      formats = { ...sheet().formats };
    const on = ((formats[ref()] ?? 0) & mask) !== bit;
    for (let x = r.left; x <= r.right; x++)
      for (let y = r.top; y <= r.bottom; y++) {
        const a = address({ x, y });
        if (!mask) {
          delete values[a];
          continue;
        }
        let flag = formats[a] ?? 0;
        flag = (flag & ~mask) | (on ? bit : 0);
        if (flag) formats[a] = flag;
        else delete formats[a];
      }
    updateTab(
      key === 'formats'
        ? { formats, ...(mask & 24 && sheet().numbers ? { numbers: numberPatch(sheet(), r, '')!.numbers } : {}) }
        : { cells: values },
    );
  }
  function nextTab(cells: Worksheet['cells'] = {}) {
    if (!editable() || book().sheets.length >= maxSheets) return;
    const names = book().sheets.map((s) => s.name.toLowerCase());
    let i = 1;
    while (names.includes((t('sheetTab') + i).toLowerCase())) i++;
    const tab = { id: createClientId(), name: t('sheetTab') + i, cells };
    publish({ version: 1, sheets: [...book().sheets, tab] });
    if (book().sheets.at(-1) === tab) switchTab(book().sheets.length - 1);
  }
  function renameTab(name: string) {
    name = name.trim();
    if (name === sheet().name) {
      setRename(false);
      return;
    }
    if (
      !validSheet(
        name,
        book().sheets.filter((s) => s !== sheet()),
      )
    ) {
      fail('sheetInvalid');
      return;
    }
    request({ sheet: index(), rename: name });
  }
  function populate(data: string[][], importing = false) {
    if (!editable()) return;
    const start = importing ? origin : anchor(),
      cells: Worksheet['cells'] = importing ? {} : { ...sheet().cells };
    let last = start.x;
    if (start.y + data.length - 1 > rows) {
      fail('sheetLimit');
      return;
    }
    for (const [i, row] of data.entries())
      for (const [j, v] of row.entries()) {
        const x = start.x + j;
        last = Math.max(last, x);
        const value = importing ? safeText(v) : v;
        if (x > columns || cellBytes(value) > 8192 || value.includes('\0')) {
          fail('sheetLimit');
          return;
        }
        const k = address({ x, y: start.y + i });
        if (value) cells[k] = value;
        else delete cells[k];
      }
    if (importing) nextTab(cells);
    else {
      if (!updateTab(extendTables(sheet(), cells, bounds(start, { x: last, y: start.y + data.length - 1 })))) return;
      setEnd({ x: last, y: start.y + data.length - 1 });
    }
  }
  async function loadCSV(source: File) {
    if (source.size > maxBytes) {
      fail('sheetLimit');
      return;
    }
    const target = book();
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await source.arrayBuffer());
      if (closed || book() !== target) return;
      const data = delimited(text, source.name.toLowerCase().endsWith('.tsv') ? '\t' : ',');
      if (!data) {
        fail('sheetBadCSV');
        return;
      }
      populate(data, true);
    } catch {
      fail('sheetBadCSV');
    }
  }
  function exportCSV() {
    const data = matrix(origin, extent(sheet()), (a) => safeText(display(a)));
    if (!data) {
      fail('sheetLimit');
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF', encodeRows(data, ',')], { type: 'text/csv;charset=utf-8' }));
    a.download = (w.draft().title || t('sheetBlank')) + ' - ' + sheet().name + '.csv';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function copy(e: ClipboardEvent) {
    if (e.target !== grid) return;
    e.preventDefault();
    const r = range();
    const data = matrix({ x: r.left, y: r.top }, { x: r.right, y: r.bottom }, display);
    if (!data) {
      fail('sheetLimit');
      return;
    }
    e.clipboardData?.setData('text/plain', encodeRows(data, '\t'));
  }
  function paste(e: ClipboardEvent) {
    if (e.target !== grid || !editable() || filter()) return;
    e.preventDefault();
    const data = delimited(e.clipboardData?.getData('text/plain') ?? '', '\t');
    if (data) populate(data);
    else fail('sheetLimit');
  }
  function fill() {
    const r = range();
    if (!editable() || filter() || r.top === r.bottom) return;
    if ((r.bottom - r.top + 1) * (r.right - r.left + 1) > maxCells) {
      fail('sheetLimit');
      return;
    }
    request({ sheet: index(), ...r });
  }
  function key(e: KeyboardEvent) {
    if (e.target !== grid || e.isComposing) return;
    if (menu() === 'data') {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        editor.querySelector<HTMLButtonElement>('.sheets-data-menu button:enabled')?.focus();
      }
      return;
    }
    const mod = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (mod && e.altKey && k === 'm' && discussion.canPost()) {
      e.preventDefault();
      comment();
      return;
    }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const box = grid.querySelector('.is-active')?.getBoundingClientRect() ?? grid.getBoundingClientRect();
      openCommands(box.left + 12, box.bottom, true);
      return;
    }
    if (e.key === ' ' && ruleAt(anchor())?.kind === 'check') {
      e.preventDefault();
      setValue(ref(), sheet().cells[ref()] === 'TRUE' ? 'FALSE' : 'TRUE');
      return;
    }
    if (e.key === 'Enter' && painter() !== undefined) {
      e.preventDefault();
      paint();
      return;
    }
    const from = e.shiftKey ? end() : anchor();
    let dest: Cell | undefined;
    if (mod && k === 'f') {
      e.preventDefault();
      if (!filter()) setPanel('sheetFind');
      return;
    }
    if (filter() && mod && k === 'a') {
      e.preventDefault();
      return;
    }
    if (mod && k === 'z') {
      e.preventDefault();
      travel(!e.shiftKey);
      return;
    }
    if (mod && k === 'd') {
      e.preventDefault();
      fill();
      return;
    }
    if (mod && k === 'a') {
      e.preventDefault();
      setAnchor(origin);
      setEnd(extent(sheet()));
      return;
    }
    if (mod && (k === 'b' || k === 'i')) {
      e.preventDefault();
      transform(k === 'b' ? 1 : 2);
      return;
    }
    if (e.key === 'Home') dest = { x: 1, y: mod ? 1 : from.y };
    else if (e.key === 'End') dest = { x: extent(sheet()).x, y: mod ? extent(sheet()).y : from.y };
    else if (e.key.startsWith('Arrow'))
      dest = advance(
        from,
        k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0,
        k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0,
      );
    else if (e.key === 'Tab') dest = advance(anchor(), e.shiftKey ? -1 : 1, 0);
    else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      start();
      return;
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      transform(0);
      return;
    } else if (e.key.length === 1 && !mod && !e.altKey) {
      e.preventDefault();
      start(e.key);
      return;
    }
    if (dest) {
      e.preventDefault();
      if (filtered() && dest.y !== from.y)
        dest.y = filtered()![rowIndex(from.y) + Math.sign(dest.y - from.y)] ?? from.y;
      select(dest, e.shiftKey && e.key !== 'Tab');
    }
  }
  let drag = false;
  let filling: { x: number; y: number; sheet: string; source: Workbook } | undefined;
  let resizing: { x: number; start: number; old: number } | undefined;
  const [size, setSize] = createSignal<{ x: number; value: number }>();
  function pointer(e: PointerEvent) {
    if (resizing)
      setSize({
        x: resizing.x,
        value: Math.max(56, Math.min(480, Math.round(resizing.old + e.clientX - resizing.start))),
      });
  }
  function release(e: PointerEvent) {
    if (filling) {
      const from = filling;
      filling = undefined;
      if (e.type === 'pointerup' && from.sheet === sheet().id && from.source === book() && end().y > from.y) fill();
    }
    if (drag && e.type === 'pointerup' && painter() !== undefined) paint();
    drag = false;
    resizing = undefined;
    const s = size();
    if (s && editable()) updateTab({ widths: { ...sheet().widths, [letter(s.x)]: s.value } });
    setSize(undefined);
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointermove', pointer);
  window.addEventListener('pointercancel', release);
  onCleanup(() => {
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointermove', pointer);
    window.removeEventListener('pointercancel', release);
  });
  function paint() {
    const source = painter();
    setPainter();
    if (source === undefined || !editable()) return;
    const formats = paintRange(sheet(), range(), source);
    if (!formats) fail('sheetLimit');
    else updateTab({ formats, numbers: numberPatch(sheet(), range(), paintCode)!.numbers });
  }
  function openCommands(x: number, y: number, keyboard = false, toolbar = false) {
    const box = editor.getBoundingClientRect();
    setMenuPoint({ x: x - box.left, y: y - box.top, keyboard, toolbar });
    setMenu('data');
  }
  function command(cmd: Command) {
    setMenu();
    grid.focus({ preventScroll: true });
    switch (cmd) {
      case 'sheetComment':
        comment();
        return;
      case 'sheetCharts':
        showCharts();
        return;
      case 'sheetOrder':
      case 'sheetStructure':
      case 'sheetFind':
        setPanel(cmd);
        return;
      case 'sheetNewBoard':
        void beginReport(true);
        return;
      case 'sheetReport':
        void beginReport();
        break;
      case 'sheetPivot':
        showPivots();
        return;
      case 'sheetTable':
      case 'sheetNumberFormat':
        setDesign(cmd);
        return;
      case 'sheetPainter':
        paintCode = sheet().numbers?.[ref()] ?? '';
        setPainter(painter() === undefined ? (sheet().formats?.[ref()] ?? 0) : undefined);
        return;
      case 'sheetMerge':
      case 'sheetUnmerge': {
        const r = range();
        if (updateTab(mergePatch(sheet(), r)) && cmd === 'sheetMerge') select({ x: r.left, y: r.top });
        return;
      }
      case 'sheetClearValues':
        transform(0);
        return;
      default:
        setRangePanel(cmd);
    }
  }
  const actions = (key: Label, icon: JSX.Element, act: () => void, disabled = false, pressed?: boolean) => (
    <button
      class="docs-icon"
      type="button"
      title={t(key)}
      aria-label={t(key)}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={act}
    >
      {icon}
    </button>
  );
  const format = (bit: number, label: Label, icon: ToolAction['icon'], group = false): ToolAction => ({
    label,
    icon,
    group,
    run: () => transform(bit),
    disabled: () => !editable(),
    pressed: () => !!((sheet().formats?.[ref()] ?? 0) & bit),
  });
  const readOnly = () => !editable();
  const tools: ToolAction[] = [
    { label: 'sheetUndo', icon: () => <Undo2 />, run: () => travel(), disabled: () => !editable() || !undoDepth() },
    {
      label: 'sheetRedo',
      icon: () => <Redo2 />,
      run: () => travel(false),
      disabled: () => !editable() || !redoDepth(),
    },
    format(1, 'sheetBold', () => <Bold />, true),
    format(2, 'sheetItalic', () => <Italic />),
    {
      label: 'sheetFormat',
      icon: () => <Palette />,
      run: () => setMenu(menu() === 'format' ? undefined : 'format'),
      disabled: readOnly,
      expanded: () => menu() === 'format',
    },
    format(4, 'sheetFill', () => <Highlighter />),
    {
      label: 'sheetPainter',
      icon: () => <PaintRoller />,
      run: () => command('sheetPainter'),
      disabled: readOnly,
      pressed: () => painter() !== undefined,
    },
    {
      label: 'sheetNumberFormat',
      icon: () => <Hash />,
      group: true,
      run: () => command('sheetNumberFormat'),
      disabled: readOnly,
      pressed: () => !!sheet().numbers?.[ref()],
    },
    format(8, 'sheetPercent', () => <Percent />),
    format(16, 'sheetDecimal', () => <span>{decimal().format(0)}</span>),
    {
      label: () => (unmerge() ? 'sheetUnmerge' : 'sheetMerge'),
      icon: () => (unmerge() ? <TableCellsSplit /> : <TableCellsMerge />),
      group: true,
      run: () => command(unmerge() ? 'sheetUnmerge' : 'sheetMerge'),
      disabled: () => !editable() || areaSize(range()) < 2,
    },
    {
      label: () => (freezeRows(sheet()) > 1 || sheet().freeze_cols ? 'sheetPanes' : 'sheetFreeze'),
      icon: () => <PanelTop />,
      run: () =>
        freezeRows(sheet()) > 1 || sheet().freeze_cols
          ? command('sheetPanes')
          : updateTab({ frozen: false, freeze_rows: freezeRows(sheet()) ? 0 : 1 }),
      disabled: readOnly,
      pressed: () => !!freezeRows(sheet()) || !!sheet().freeze_cols,
    },
    {
      label: 'sheetDown',
      icon: () => <ArrowDownToLine />,
      run: fill,
      disabled: () => !editable() || range().top === range().bottom,
    },
    {
      label: 'sheetTable',
      icon: () => <Table2 />,
      group: true,
      run: () => command('sheetTable'),
      disabled: readOnly,
      pressed: () => !!activeTable(),
    },
    {
      label: 'sheetStructure',
      icon: () => <Grid2X2Plus />,
      run: () => setPanel('sheetStructure'),
      disabled: () => !editable() || !!filter(),
    },
    {
      label: 'sheetOrder',
      icon: () => <ArrowDownWideNarrow />,
      run: () => setPanel('sheetOrder'),
      disabled: () => !!pending(),
      pressed: () => !!filter(),
    },
    { label: 'sheetFind', icon: () => <Search />, run: () => setPanel('sheetFind'), disabled: () => !!filter() },
  ];
  function cellLayout(p: Cell, a: string): JSX.CSSProperties {
    const m = merged(p);
    if (m && (m.left !== p.x || m.top !== p.y)) return { display: 'none' };
    const cond = conditions().find((c) => includesCell(c.rect, p))?.value;
    let flag = sheet().formats?.[a] ?? 0;
    if (cond && matchesRule(cond, point(a))) flag = (flag & ~57348) | (cond.color! << 13);
    return {
      ...colStyle(p.x, m?.right),
      ...assistance.highlight(p),
      ...cellStyle(flag),
      height: m ? (m.bottom - m.top + 1) * rowHeight + 'px' : undefined,
    };
  }
  function style(x: number, y: number) {
    const table = tableAt({ x, y });
    const r = range(),
      a = address({ x, y }),
      flag = sheet().formats?.[a] ?? 0;
    return {
      'is-table-header': table?.rect.top === y,
      'is-table-band': !!table?.spec.banded && y > table.rect.top && (y - table.rect.top) % 2 === 0,
      'is-ref': !!assistance.highlight({ x, y }),
      'is-active': ref() === a,
      'is-selected': x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
      'is-bold': !!(flag & 1),
      'is-italic': !!(flag & 2),
      'is-tinted': !!(flag & 4),
      'is-number': visiblePoint(a)?.number !== undefined,
      'is-error': point(a)?.error === true && !(a === ref() && assistance.completing()),
    };
  }
  return (
    <>
      {props.header(
        <Show when={props.execute && w.head()?.editable}>
          <button
            type="button"
            class="docs-ask sheets-ask"
            aria-expanded={chatOpen()}
            aria-label={t('redi')}
            title={t('redi')}
            disabled={!editable() || !!filter()}
            onClick={toggleChat}
          >
            <RediIcon size={20} />
            <span>{t('redi')}</span>
          </button>
        </Show>,
      )}
      <div class="sheets-workspace" data-redi={chatOpen()}>
        <div class="sheets-editor" ref={editor}>
          {assistance.ui()}
          <Show when={report()} keyed>
            {(draft) => <SheetReport draft={draft} w={w} t={t} close={() => setReport()} />}
          </Show>
          <Show when={menu() === 'data'}>
            <SheetCommands
              t={t}
              area={areaName(range())}
              position={menuPoint()}
              editable={editable()}
              comment={discussion.canPost() && !discussion.busy() && !w.gridTask()}
              single={areaSize(range()) === 1}
              unmerge={unmerge()}
              pending={pending()}
              canPivot={canPivot()}
              run={command}
              close={() => setMenu()}
            />
          </Show>
          <Show when={design()} keyed>
            {(mode) => (
              <SheetDesign
                panel={mode}
                tab={sheet()}
                anchor={anchor()}
                source={mode === 'sheetTable' ? source() : range()}
                sample={point(ref())?.number}
                editable={editable()}
                t={t}
                close={() => {
                  setDesign();
                  queueMicrotask(() => grid.focus({ preventScroll: true }));
                }}
                apply={(patch) => updateTab(patch)}
              />
            )}
          </Show>
          <Show when={rangePanel()} keyed>
            {(mode) => (
              <RangeTools
                t={t}
                panel={mode}
                sheet={sheet()}
                area={range()}
                editable={editable()}
                point={point}
                close={() => {
                  setRangePanel();
                  queueMicrotask(() => grid.focus({ preventScroll: true }));
                }}
                apply={(patch, structural) => updateTab(patch, false, structural)}
              />
            )}
          </Show>
          <div class="sheets-tools" role="toolbar" aria-label={t('sheetBook')}>
            <ActionStrip tools={tools} t={t} />
            <div class="sheets-quick">
              <button
                type="button"
                class="sheets-menu-toggle sheets-data"
                aria-label={t('sheetData')}
                title={t('sheetData')}
                aria-expanded={menu() === 'data'}
                aria-haspopup="menu"
                onClick={(e) => {
                  const b = e.currentTarget.getBoundingClientRect();
                  if (menu() === 'data') setMenu();
                  else openCommands(b.left, b.bottom + 6, e.detail === 0, true);
                }}
              >
                <ListFilter size={16} />
                <span>{t('sheetData')}</span>
                <ChevronDown size={12} />
              </button>
              {actions('sheetPivot', <PanelsTopLeft />, showPivots, !canPivot(), pivots())}
              <Show when={discussion.canPost()}>
                {actions('sheetComment', <MessageSquarePlus />, comment, discussion.busy() || w.gridTask())}
              </Show>
              <button
                type="button"
                class="docs-icon sheets-chart-action"
                title={t('sheetCharts')}
                aria-label={t('sheetCharts')}
                aria-pressed={charts()}
                disabled={!editable() && !Object.keys(sheet().charts ?? {}).length}
                onClick={showCharts}
              >
                <ChartColumn />
                <Show when={Object.keys(sheet().charts ?? {}).length}>{(n) => <small>{n()}</small>}</Show>
              </button>
              <button
                type="button"
                class="docs-icon sheets-menu-toggle"
                aria-label={t('sheetFiles')}
                title={t('sheetFiles')}
                aria-expanded={menu() === 'files'}
                onClick={() => setMenu(menu() === 'files' ? undefined : 'files')}
              >
                <ArrowDownUp />
              </button>
              <input
                type="file"
                accept=".csv,.tsv"
                ref={file}
                hidden
                onChange={() => {
                  if (file.files?.[0]) void loadCSV(file.files[0]);
                  file.value = '';
                }}
              />
              <Show when={menu() === 'format' && editable()}>
                <div class="sheets-menu" onKeyDown={panelKeys}>
                  <SheetFormats t={t} flag={sheet().formats?.[ref()] ?? 0} apply={transform} />
                </div>
              </Show>
              <Show when={menu() === 'files'}>
                <div class="sheets-menu sheets-files" onKeyDown={panelKeys}>
                  <button
                    type="button"
                    disabled={!editable()}
                    onClick={() => {
                      setMenu();
                      props.importExcel();
                    }}
                  >
                    <FileSpreadsheet />
                    {t('sheetExcelImport')}
                  </button>
                  <button
                    type="button"
                    disabled={!!w.remote() || w.busy()}
                    onClick={() => {
                      setMenu();
                      void excel();
                    }}
                  >
                    <FileDown />
                    {t('sheetExcelExport')}
                  </button>
                  <button
                    type="button"
                    disabled={!editable() || book().sheets.length >= maxSheets}
                    onClick={() => {
                      setMenu();
                      file.click();
                    }}
                  >
                    <FileUp />
                    {t('sheetImport')}
                  </button>
                  <button
                    type="button"
                    disabled={pending() || failed()}
                    onClick={() => {
                      setMenu();
                      exportCSV();
                    }}
                  >
                    <Download />
                    {t('sheetCSV')}
                  </button>
                </div>
              </Show>
            </div>
          </div>
          <Show when={filter()}>
            {(f) => (
              <div class="sheets-filter">
                <b>
                  {t('sheetFilterRows')} ·{' '}
                  {f()
                    .conditions.map((c) => letter(c.column))
                    .join(', ')}{' '}
                  · {t('viewer')}
                </b>
                <button
                  type="button"
                  onClick={() => {
                    setFilter();
                    select(origin);
                  }}
                >
                  {t('sheetClearFilter')} <X size={14} />
                </button>
              </div>
            )}
          </Show>
          <div class="sheets-fx">
            <input
              class="sheets-address"
              aria-label={t('sheetCell')}
              value={areaSize(range()) === 1 ? ref() : areaName(range())}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => (e.currentTarget.value = areaSize(range()) === 1 ? ref() : areaName(range()))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const parts = e.currentTarget.value.replaceAll(' ', '').split(':');
                  const [a, b] = parts.map(position);
                  if (a && (parts.length === 1 || (parts.length === 2 && b && !filter()))) {
                    select(a);
                    if (b) select(b, true);
                  } else e.currentTarget.select();
                } else if (e.key === 'Escape') grid.focus();
              }}
            />
            <span aria-hidden="true">ƒx</span>
            <input
              class="sheets-formula"
              ref={inputs}
              aria-label={t('sheetFormula')}
              readOnly={!editable()}
              value={sheet().cells[ref()] ?? ''}
            />
            {assistance.hints()}
            <For each={selectedRules()}>
              {(r) => (
                <button
                  type="button"
                  class="sheets-rule-hint"
                  disabled={!editable()}
                  aria-label={r.hint}
                  title={r.hint}
                  onClick={() => command(r.panel)}
                >
                  <Show when={r.swatch} fallback={<Check size={13} />}>
                    <i style={{ background: r.swatch }} />
                  </Show>
                  <b>{r.label}</b>
                </button>
              )}
            </For>
            <Show when={painter() !== undefined}>
              <button
                type="button"
                class="sheets-paint-hint"
                title={t('sheetPaintHint')}
                aria-label={i18n.t('common.actions.cancel')}
                onClick={() => setPainter()}
              >
                <PaintRoller size={13} />
                <span>{t('sheetPaintHint')}</span>
                <X size={13} />
              </button>
            </Show>
            <Show when={pending()}>
              <small role="status">{t('sheetBusy')}</small>
            </Show>
          </div>
          <Show when={error() || failed()}>
            <div class="docs-warning" role="alert">
              {t(error() ?? 'sheetError')}
              <button
                type="button"
                onClick={() => {
                  if (failed()) request();
                  fail();
                }}
              >
                {failed() ? t('retry') : i18n.t('common.actions.close')}
              </button>
            </div>
          </Show>
          <div
            class="sheets-grid"
            role="grid"
            aria-label={sheet().name}
            aria-rowcount={rows}
            aria-colcount={columns}
            aria-readonly={!editable()}
            tabIndex={0}
            data-paint={painter() !== undefined}
            ref={grid}
            onScroll={scrollEvent}
            onKeyDown={key}
            onCopy={copy}
            onPaste={paste}
          >
            <div
              class="sheets-canvas"
              style={{
                '--pinned': template(),
                width: offsets().at(-1) + 'px',
                height: top + (filtered()?.length ?? rows) * rowHeight + 'px',
              }}
            >
              <div role="row" class="sheets-head">
                <div class="sheets-corner" />
                <For each={visibleX()}>
                  {(x) => (
                    <div
                      role="columnheader"
                      class="sheets-col"
                      style={colStyle(x)}
                      data-divider={x === panes().x}
                      data-chosen={x >= range().left && x <= range().right}
                    >
                      {letter(x)}
                      <Show when={editable()}>
                        <span
                          class="sheets-grip"
                          title={t('sheetWidth')}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            resizing = { x, start: e.clientX, old: offsets()[x] - offsets()[x - 1] };
                          }}
                        />
                      </Show>
                    </div>
                  )}
                </For>
              </div>
              <For each={visibleY()}>
                {(y) => (
                  <div
                    role="row"
                    class="sheets-row"
                    aria-rowindex={y}
                    data-frozen={y <= panes().y}
                    data-divider={y === panes().y}
                    style={{
                      top: top + rowIndex(y) * rowHeight + 'px',
                      'z-index': y <= panes().y ? 6 + panes().y - y : undefined,
                    }}
                  >
                    <div class="sheets-row-num" role="rowheader" data-chosen={y >= range().top && y <= range().bottom}>
                      {y}
                    </div>
                    <For each={visibleX()}>
                      {(x) => {
                        const p = { x, y },
                          a = address(p),
                          merge = createMemo(() => merged(p)),
                          rule = createMemo(() => ruleAt(p));
                        return (
                          <div
                            class="sheets-cell"
                            role="gridcell"
                            aria-colindex={x}
                            data-cell={a}
                            aria-colspan={merge() ? merge()!.right - merge()!.left + 1 : undefined}
                            aria-rowspan={merge() ? merge()!.bottom - merge()!.top + 1 : undefined}
                            data-divider={(merge()?.right ?? x) === panes().x}
                            data-rule={rule()?.kind}
                            onContextMenu={(e) => {
                              if ((e.target as Element).closest('.sheets-entry')) return;
                              e.preventDefault();
                              if (!includesCell(range(), p)) select(p, false, false);
                              openCommands(e.clientX, e.clientY);
                            }}
                            aria-selected={
                              x >= range().left && x <= range().right && y >= range().top && y <= range().bottom
                            }
                            classList={style(x, y)}
                            style={cellLayout(p, a)}
                            onPointerDown={(e) => {
                              if (e.target !== e.currentTarget || e.button !== 0) return;
                              if (e.pointerType === 'mouse') e.preventDefault();
                              select({ x, y }, e.shiftKey, false);
                              drag = !filter() && (e.pointerType === 'mouse' || painter() !== undefined);
                            }}
                            onPointerEnter={(e) => {
                              if (filling && e.buttons === 1) setEnd({ x: filling.x, y: Math.max(filling.y, y) });
                              else if (drag && e.buttons === 1) setEnd({ x, y });
                            }}
                            onDblClick={(e) => {
                              if (e.target === e.currentTarget) start();
                            }}
                          >
                            <Show when={tableAt(p)?.rect.top === y && !editing()}>
                              <button
                                class="sheets-header-filter"
                                aria-label={t('sheetOrder') + ' · ' + letter(x)}
                                type="button"
                                title={t('sheetOrder')}
                                onClick={() => {
                                  select(p, false, false);
                                  setPanel('sheetOrder');
                                }}
                              >
                                <ChevronDown size={13} />
                              </button>
                            </Show>
                            <Show when={notes().get(a)}>
                              {(item) => (
                                <button
                                  type="button"
                                  class="sheets-note"
                                  title={item().first.message}
                                  aria-label={t('comments') + ' · ' + a}
                                  onClick={() => discussion.select(item())}
                                />
                              )}
                            </Show>
                            <Show
                              when={
                                editable() &&
                                !editing() &&
                                ref() === a &&
                                end().x === x &&
                                end().y === y &&
                                !merge() &&
                                !rule() &&
                                y < rows &&
                                !!sheet().cells[a]
                              }
                            >
                              <span
                                class="sheets-handle"
                                title={t('sheetDown')}
                                onPointerDown={(e) => {
                                  if (e.button !== 0 || e.pointerType !== 'mouse') return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  filling = { x, y, sheet: sheet().id, source: book() };
                                }}
                              />
                            </Show>
                            <Show
                              when={editing() && ref() === a}
                              fallback={
                                <Show
                                  when={rule()?.kind === 'check' || rule()?.kind === 'list'}
                                  fallback={a === ref() && assistance.completing() ? sheet().cells[a] : display(a)}
                                >
                                  <SheetControl
                                    rule={rule()!}
                                    t={t}
                                    address={a}
                                    active={ref() === a}
                                    value={sheet().cells[a] ?? ''}
                                    editable={editable()}
                                    activate={() => {
                                      if (ref() !== a) {
                                        finish();
                                        setAnchor(p);
                                        setEnd(p);
                                      }
                                    }}
                                    commit={(value) => {
                                      select(p, false, false);
                                      setValue(a, value);
                                    }}
                                  />
                                </Show>
                              }
                            >
                              <input aria-label={a} ref={inputs} class="sheets-entry" value={sheet().cells[a] ?? ''} />
                            </Show>
                          </div>
                        );
                      }}
                    </For>
                  </div>
                )}
              </For>
              <Show when={!filter() && !w.remote()}>
                <For each={tabPeers()}>
                  {(p) => (
                    <div
                      class="sheets-peer"
                      data-pinned={p.a.y <= panes().y}
                      data-edge={p.a.y === 1 || top + (p.a.y - 1) * rowHeight - scroll().y < top + 20}
                      data-range={p.area}
                      style={{
                        '--peer': hue(p.peer.id),
                        left: offsets()[p.a.x - 1] + (p.a.x <= panes().x ? scroll().x : 0) + 'px',
                        top: top + (p.a.y - 1) * rowHeight + (p.a.y <= panes().y ? scroll().y : 0) + 'px',
                        width: offsets()[p.b.x] - offsets()[p.a.x - 1] + 'px',
                        height: (p.b.y - p.a.y + 1) * rowHeight + 'px',
                      }}
                    >
                      <span>{personName(p.peer, t)}</span>
                    </div>
                  )}
                </For>
              </Show>
              <Show when={size()}>
                {(s) => <div class="sheets-guide" style={{ left: offsets()[s().x - 1] + s().value + 'px' }} />}
              </Show>
            </div>
          </div>
          <Show when={activeTable()}>
            {(table) => (
              <div class="sheets-summary-strip">
                <button type="button" disabled={!editable()} onClick={() => setDesign('sheetTable')}>
                  <Table2 size={14} />
                  {table().spec.name}
                </button>
                <span>
                  {t('sheetRecords')} <b>{totals().count}</b>
                </span>
                <For each={totals().metrics}>
                  {(m) => (
                    <span>
                      {m.name}
                      <b>{renderNumbers().format(m.sum)}</b>
                    </span>
                  )}
                </For>
              </div>
            )}
          </Show>
          <footer class="sheets-tabs">
            {actions('sheetAdd', <Plus />, () => nextTab(), !editable() || book().sheets.length >= maxSheets)}
            <div class="sheets-tab-list" role="tablist" aria-label={t('sheetTab')}>
              <For each={book().sheets.map((s) => s.id)}>
                {(id, i) => (
                  <button
                    type="button"
                    role="tab"
                    aria-label={book().sheets[i()].name}
                    aria-selected={sheet().id === id}
                    onClick={() => switchTab(i())}
                    onDblClick={() => {
                      if (editable()) setRename(true);
                    }}
                  >
                    {book().sheets[i()].name}
                    <For
                      each={peers()
                        .filter((p) => p.tab === id)
                        .slice(0, 3)}
                    >
                      {(p) => (
                        <i
                          aria-hidden="true"
                          class="sheets-peer-dot"
                          title={personName(p.peer, t) + ' · ' + p.area}
                          style={{ '--peer': hue(p.peer.id) }}
                        />
                      )}
                    </For>
                  </button>
                )}
              </For>
            </div>
            {actions('sheetRename', <SquarePen />, () => setRename(true), !editable())}
            <span class="docs-space" />
            <For each={peers().slice(0, 3)}>
              {(p) => (
                <button
                  class="sheets-follow"
                  type="button"
                  title={personName(p.peer, t) + ' · ' + p.area}
                  onClick={() => {
                    locate(p.tab, address(p.a));
                    setEnd(p.b);
                  }}
                >
                  <i class="sheets-peer-dot" style={{ '--peer': hue(p.peer.id) }} />
                  {personName(p.peer, t)} · {address(p.a)}
                </button>
              )}
            </For>
            <small>{stats()}</small>
          </footer>
          <Show when={panel()} keyed>
            {(mode) => (
              <SheetTools
                panel={mode}
                t={t}
                sheet={sheet()}
                index={index()}
                count={book().sheets.length}
                area={range()}
                anchor={anchor()}
                point={point}
                editable={editable()}
                filter={filter()}
                close={() => setPanel()}
                run={(op) => {
                  setPanel();
                  if (editable()) request(op);
                }}
                duplicate={duplicate}
                replace={(cells) => {
                  setPanel();
                  updateTab({ cells });
                }}
                display={display}
                find={(p) => {
                  setPanel();
                  select(p);
                }}
                onFilter={(f) => {
                  setPanel();
                  setFilter(f);
                  grid.scrollTo(0, 0);
                  select({ x: f?.area.left ?? 1, y: f?.header ? f.area.top : (filtered()?.[0] ?? 1) });
                }}
              />
            )}
          </Show>
          <Show when={rename()}>
            <form
              class="sheets-rename"
              onSubmit={(e) => {
                e.preventDefault();
                renameTab(String(new FormData(e.currentTarget).get('name')));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setRename(false);
              }}
            >
              <input
                ref={(el) =>
                  queueMicrotask(() => {
                    el.focus();
                    el.select();
                  })
                }
                aria-label={t('sheetRename')}
                maxLength={31}
                name="name"
                value={sheet().name}
              />
              <button class="docs-icon" type="submit" aria-label={t('sheetRename')} disabled={!editable()}>
                <Check />
              </button>
              <button
                class="docs-icon"
                type="button"
                onClick={() => setRename(false)}
                aria-label={i18n.t('common.actions.cancel')}
              >
                <X />
              </button>
            </form>
          </Show>
        </div>
        <Show when={pivots() && sheet().id} keyed>
          {(_id) => (
            <SheetPivots
              preferred={props.linked?.tab === _id && props.linked.kind === 'pivot' ? props.linked.key : undefined}
              t={t}
              tab={sheet()}
              selection={areaName(source())}
              values={calc()?.values[index()]}
              editable={editable() && !filter()}
              close={() => setPivots(false)}
              save={(next) => updateTab({ pivots: next })}
              locate={mark}
              snapshot={snapshot}
            />
          )}
        </Show>
        <Show when={charts() && sheet().id} keyed>
          {(_id) => (
            <SheetCharts
              preferred={props.linked?.tab === _id && props.linked.kind === 'chart' ? props.linked.key : undefined}
              t={t}
              tab={sheet()}
              selection={scope().split('!')[1]}
              values={calc()?.values[index()]}
              editable={editable()}
              close={() => setCharts(false)}
              save={(next) => updateTab({ charts: next })}
              locate={mark}
            />
          )}
        </Show>
        <Show when={props.execute && w.head()?.editable && chat()} keyed>
          {(session) => (
            <SheetRedi
              w={w}
              t={t}
              session={session}
              open={chatOpen()}
              range={scope()}
              calc={calc()}
              close={() => openChat(false)}
              restart={() => void startChat()}
              commit={accept}
              report={setReport}
              locate={locate}
            />
          )}
        </Show>
      </div>
    </>
  );
}
