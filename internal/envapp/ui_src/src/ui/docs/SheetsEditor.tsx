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
  ChevronRight,
  ChevronLeft,
  ChartColumn,
  MessageSquarePlus,
  Palette,
  ArrowLeftRight,
  ArrowDownToLine,
  ArrowDownWideNarrow,
  FileSpreadsheet,
  FileDown,
  Grid2X2Plus,
  Search,
  Sparkles,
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
import { SheetCharts } from './SheetCharts';
import { SheetFormats, cellStyle } from './SheetFormats';
import { sheetPresence } from './sheetPresence';
import { hue, personName } from './People';
import type { State as DiscussionState } from './Discussions';
import './sheets.css';
import './sheetDetails.css';

const origin = { x: 1, y: 1 },
  rowHeight = 30,
  top = 28,
  gutter = 48;
const cellBytes = (s: string) => new TextEncoder().encode(s).length;
const columnIds = Array.from({ length: columns }, (_, i) => i + 1);
const emptyBook: Workbook = { version: 1, sheets: [{ id: '', name: '', cells: {} }] };

export default function SheetsEditor(props: {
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
  const range = createMemo(() => bounds(anchor(), end()));
  const ref = () => address(anchor());
  const [error, fail] = createSignal<Label>(),
    [failed, setFailed] = createSignal(false),
    [pending, setPending] = createSignal(true);
  const [calc, setCalc] = createSignal<Calculation>(),
    [rename, setRename] = createSignal(false),
    [editing, setEditing] = createSignal(false);
  const [height, setHeight] = createSignal(460),
    [width, setWidth] = createSignal(900),
    [scroll, setScroll] = createSignal({ x: 0, y: 0 });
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
  const [menu, setMenu] = createSignal<'format' | 'files'>();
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
      setCharts(false);
      openChat(false);
      setMenu();
    }
  });
  createEffect(() => {
    if (chatOpen()) {
      discussion.close();
      setCharts(false);
      setMenu();
    }
  });
  onMount(() => {
    discussion.bindCell(locate);
    const outside = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.sheets-menu,.sheets-menu-toggle')) setMenu();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menu()) {
        setMenu();
        grid.focus();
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
  let primary!: HTMLDivElement;
  const [overflow, setOverflow] = createSignal({ left: false, right: false });
  const measure = () =>
    setOverflow({
      left: primary.scrollLeft > 1,
      right: primary.scrollWidth - primary.clientWidth - primary.scrollLeft > 1,
    });
  onMount(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(primary);
    onCleanup(() => observer.disconnect());
  });
  const slide = (dir: number) =>
    primary.scrollBy({
      left: dir * primary.clientWidth * 0.8,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  function showCharts() {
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
    if (grid.closest('.sheets-workspace')!.clientWidth < 760) setCharts(false);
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
    if (!editable() || old?.id !== current.id || old.cells[ref()] !== current.cells[ref()]) setEditing(false);
  }
  function install(next: Workbook, structural = false) {
    own = next;
    w.update({ workbook: next }, structural);
  }
  function publish(next: Workbook, typing = false, structural = false) {
    if (!editable()) return false;
    if (!validSize(next)) {
      fail('sheetLimit');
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
  function updateTab(patch: Partial<Worksheet>, typing = false) {
    return publish(
      { ...book(), sheets: book().sheets.map((s, i) => (index() === i ? { ...s, ...patch } : s)) },
      typing,
    );
  }
  function stopWorker() {
    clearTimeout(watch);
    worker?.terminate();
    worker = undefined;
  }
  let calculated: Workbook | undefined;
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
  function display(a: string) {
    const p = point(a),
      format = sheet().formats?.[a] ?? 0;
    if (p?.number !== undefined) {
      if (format & 8) return percentage().format(p.number);
      if (format & 16) return decimal().format(p.number);
    }
    const raw = sheet().cells[a] ?? '';
    return p?.value ?? (raw.startsWith('=') && pending() ? '…' : raw);
  }
  function cellInput(value: string, node: HTMLInputElement) {
    const key = ref(),
      existing = sheet().cells[key] ?? '';
    if (!editable() || value === existing) return;
    if (cellBytes(value) > 8192 || value.includes('\0')) {
      node.value = existing;
      fail('sheetLimit');
      return;
    }
    const cells = { ...sheet().cells };
    if (value) cells[key] = value;
    else delete cells[key];
    updateTab({ cells }, true);
    if ((sheet().cells[key] ?? '') !== value) node.value = existing;
  }
  function finish(cancel = false) {
    if (cancel && session && undo.at(-1) === session && editable()) {
      undo.pop();
      setUndo(undo.length);
      install(session);
    }
    session = undefined;
    setEditing(false);
    if (w.composing()) w.compose(false);
  }
  const offsets = createMemo(() => {
    const pos = [gutter];
    for (const x of columnIds) pos.push(pos.at(-1)! + (sheet().widths?.[letter(x)] ?? 114));
    return pos;
  });
  const visibleX = createMemo(() =>
    columnIds.filter((x) => offsets()[x] >= scroll().x - 150 && offsets()[x - 1] <= scroll().x + width() + 150),
  );
  // Filtering is a view over physical coordinates. Never renumber cells or
  // silently apply a rectangular command across hidden rows.
  const filtered = createMemo<number[] | undefined>((previous) => {
    const f = filter();
    if (!f) return;
    if (!calc()) return previous;
    const out: number[] = [];
    const needle = f.text.toLowerCase();
    const last = Math.max(extent(sheet()).y, f.last);
    for (let y = 1; y <= last; y++)
      if (
        y < f.start ||
        y > f.last ||
        display(letter(f.column) + y)
          .toLowerCase()
          .includes(needle)
      )
        out.push(y);
    return out;
  });
  const rowIndex = (n: number) => (filtered() ? filtered()!.indexOf(n) : n - 1);
  const visibleY = createMemo(() => {
    const list = filtered();
    if (list) {
      const first = Math.max(0, Math.floor(scroll().y / rowHeight) - 3);
      const shown = list.slice(first, first + Math.ceil(height() / rowHeight) + 8);
      if (first && list[0] === 1 && sheet().frozen) shown.unshift(1);
      return shown;
    }
    const first = Math.max(sheet().frozen ? 2 : 1, Math.floor(scroll().y / rowHeight) - 4),
      count = Math.min(rows - first + 1, Math.ceil(height() / rowHeight) + 10);
    const lines = Array.from({ length: Math.max(0, count) }, (_, i) => first + i);
    return sheet().frozen ? [1, ...lines] : lines;
  });
  const scrollEvent = () => setScroll({ x: grid.scrollLeft, y: grid.scrollTop });
  onMount(() => {
    const resize = new ResizeObserver(() => {
      setHeight(grid.clientHeight);
      setWidth(grid.clientWidth);
    });
    resize.observe(grid);
    onCleanup(() => resize.disconnect());
  });
  function reveal(c: Cell) {
    const left = offsets()[c.x - 1],
      right = offsets()[c.x],
      y = top + rowIndex(c.y) * rowHeight;
    if (left < grid.scrollLeft + gutter) grid.scrollLeft = left - gutter;
    else if (right > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = right - grid.clientWidth;
    const margin = top + (sheet().frozen && c.y > 1 ? rowHeight : 0);
    if (y < grid.scrollTop + margin) grid.scrollTop = y - margin;
    else if (y + rowHeight > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + rowHeight - grid.clientHeight;
  }
  function select(c: Cell, extend = false, move = true) {
    if (filter() && extend) return;
    if (filtered() && !filtered()!.includes(c.y)) return;
    const next = { x: Math.min(columns, Math.max(1, c.x)), y: Math.min(rows, Math.max(1, c.y)) };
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
    });
  }
  function inputs(node: HTMLInputElement) {
    node.oninput = () => cellInput(node.value, node);
    node.onblur = () => finish();
    node.addEventListener('compositionstart', () => w.compose(true));
    node.addEventListener('compositionend', () => w.compose(false));
    node.onkeydown = (e) => {
      if (e.isComposing) return;
      if (['Enter', 'Tab', 'Escape'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.shiftKey ? -1 : 1;
        finish(e.key === 'Escape');
        select({ x: anchor().x + (e.key === 'Tab' ? delta : 0), y: anchor().y + (e.key === 'Enter' ? delta : 0) });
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
    updateTab(key === 'formats' ? { formats } : { cells: values });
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
      updateTab({ cells });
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
    const data = matrix(anchor(), end(), display);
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
    const mod = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (mod && e.altKey && k === 'm' && discussion.canPost()) {
      e.preventDefault();
      comment();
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
      dest = {
        x: from.x + (k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0),
        y: from.y + (k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0),
      };
    else if (e.key === 'Tab') dest = { x: anchor().x + (e.shiftKey ? -1 : 1), y: anchor().y };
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
  const format = (bit: number, label: Label, icon: JSX.Element) =>
    actions(label, icon, () => transform(bit), !editable(), !!((sheet().formats?.[ref()] ?? 0) & bit));
  const colStyle = (x: number) => ({ left: offsets()[x - 1] + 'px', width: offsets()[x] - offsets()[x - 1] + 'px' });
  function style(x: number, y: number) {
    const r = range(),
      a = address({ x, y }),
      flag = sheet().formats?.[a] ?? 0;
    return {
      'is-active': ref() === a,
      'is-selected': x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
      'is-bold': !!(flag & 1),
      'is-italic': !!(flag & 2),
      'is-tinted': !!(flag & 4),
      'is-number': point(a)?.number !== undefined,
      'is-error': point(a)?.error === true,
    };
  }
  return (
    <div class="sheets-workspace" data-redi={chatOpen()}>
      <div class="sheets-editor">
        <div class="sheets-tools" role="toolbar" aria-label={t('sheetBook')}>
          <Show when={overflow().left}>
            <button type="button" class="sheets-slide" aria-label={t('sheetPrevTools')} onClick={() => slide(-1)}>
              <ChevronLeft size={14} />
            </button>
          </Show>
          <div class="sheets-primary" data-overflow={overflow().right} ref={primary} onScroll={measure}>
            {actions('sheetUndo', <Undo2 />, () => travel(), !editable() || !undoDepth())}
            {actions('sheetRedo', <Redo2 />, () => travel(false), !editable() || !redoDepth())}
            <i />
            {format(1, 'sheetBold', <Bold />)}
            {format(2, 'sheetItalic', <Italic />)}
            {format(4, 'sheetFill', <Highlighter />)}
            <button
              type="button"
              class="docs-icon sheets-menu-toggle"
              aria-label={t('sheetFormat')}
              title={t('sheetFormat')}
              disabled={!editable()}
              aria-expanded={menu() === 'format'}
              onClick={() => setMenu(menu() === 'format' ? undefined : 'format')}
            >
              <Palette />
            </button>
            <i />
            {format(8, 'sheetPercent', <Percent />)}
            {format(16, 'sheetDecimal', <span>{decimal().format(0)}</span>)}
            <i />
            {actions(
              'sheetFreeze',
              <PanelTop />,
              () => updateTab({ frozen: !sheet().frozen }),
              !editable(),
              !!sheet().frozen,
            )}
            {actions('sheetDown', <ArrowDownToLine />, fill, !editable() || range().top === range().bottom)}
            <i />
            {actions('sheetStructure', <Grid2X2Plus />, () => setPanel('sheetStructure'), !editable() || !!filter())}
            {actions('sheetOrder', <ArrowDownWideNarrow />, () => setPanel('sheetOrder'), !!pending(), !!filter())}
            {actions('sheetFind', <Search />, () => setPanel('sheetFind'), !!filter())}
          </div>
          <Show when={overflow().right}>
            <button type="button" class="sheets-slide" aria-label={t('sheetNextTools')} onClick={() => slide(1)}>
              <ChevronRight size={14} />
            </button>
          </Show>
          <div class="sheets-quick">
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
              <ArrowLeftRight />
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
              <div class="sheets-menu">
                <SheetFormats t={t} flag={sheet().formats?.[ref()] ?? 0} apply={transform} />
              </div>
            </Show>
            <Show when={menu() === 'files'}>
              <div class="sheets-menu sheets-files">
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
                <Sparkles size={15} />
                <span>{t('redi')}</span>
              </button>
            </Show>
          </div>
        </div>
        <Show when={filter()}>
          {(f) => (
            <div class="sheets-filter">
              <b>
                {letter(f().column)} · {f().text} · {t('viewer')}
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
            value={ref() + (ref() !== address(end()) ? ' : ' + address(end()) : '')}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => (e.currentTarget.value = ref())}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const a = position(e.currentTarget.value.trim());
                if (a) select(a);
                else e.currentTarget.select();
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
          ref={grid}
          onScroll={scrollEvent}
          onKeyDown={key}
          onCopy={copy}
          onPaste={paste}
        >
          <div
            class="sheets-canvas"
            style={{ width: offsets().at(-1) + 'px', height: top + (filtered()?.length ?? rows) * rowHeight + 'px' }}
          >
            <div role="row" class="sheets-head">
              <div class="sheets-corner" />
              <For each={visibleX()}>
                {(x) => (
                  <div
                    role="columnheader"
                    class="sheets-col"
                    style={colStyle(x)}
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
                  data-frozen={y === 1 && sheet().frozen}
                  style={{ top: (y === 1 && sheet().frozen ? top : top + rowIndex(y) * rowHeight) + 'px' }}
                >
                  <div class="sheets-row-num" role="rowheader" data-chosen={y >= range().top && y <= range().bottom}>
                    {y}
                  </div>
                  <For each={visibleX()}>
                    {(x) => {
                      const a = address({ x, y });
                      return (
                        <div
                          class="sheets-cell"
                          role="gridcell"
                          aria-colindex={x}
                          data-cell={a}
                          aria-selected={
                            x >= range().left && x <= range().right && y >= range().top && y <= range().bottom
                          }
                          classList={style(x, y)}
                          style={{ ...colStyle(x), ...cellStyle(sheet().formats?.[a] ?? 0) }}
                          onPointerDown={(e) => {
                            if (e.target !== e.currentTarget || e.button !== 0) return;
                            if (e.pointerType === 'mouse') e.preventDefault();
                            select({ x, y }, e.shiftKey, false);
                            drag = !filter() && e.pointerType === 'mouse';
                          }}
                          onPointerEnter={(e) => {
                            if (filling && e.buttons === 1) setEnd({ x: filling.x, y: Math.max(filling.y, y) });
                            else if (drag && e.buttons === 1) setEnd({ x, y });
                          }}
                          onDblClick={(e) => {
                            if (e.target === e.currentTarget) start();
                          }}
                        >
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
                          <Show when={editing() && ref() === a} fallback={display(a)}>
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
                    data-edge={p.a.y === 1 || top + (p.a.y - 1) * rowHeight - scroll().y < top + 20}
                    data-range={p.area}
                    style={{
                      '--peer': hue(p.peer.id),
                      left: offsets()[p.a.x - 1] + 'px',
                      top: top + (p.a.y - 1) * rowHeight + (p.a.y === 1 && sheet().frozen ? scroll().y : 0) + 'px',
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
                select({ x: f?.column ?? 1, y: filtered()?.[0] ?? 1 });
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
      <Show when={charts() && sheet().id} keyed>
        {(_id) => (
          <SheetCharts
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
            locate={locate}
          />
        )}
      </Show>
    </div>
  );
}
