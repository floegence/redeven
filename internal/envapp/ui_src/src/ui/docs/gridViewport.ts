import { createMemo, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { columns, rows, letter, type Cell, type Worksheet } from './workbook';
import { freezeRows, type areas } from './gridRules';
export const rowHeight = 30,
  top = 28;
const gutter = 48,
  columnIds = Array.from({ length: columns }, (_, i) => i + 1);
// Freeze by physical coordinate, including while filtering. Virtualization
// also retains the anchors of merges intersecting the visible window.
export function gridViewport(
  element: () => HTMLDivElement,
  sheet: () => Worksheet,
  merges: () => ReturnType<typeof areas<boolean>>,
  filtered: () => number[] | undefined,
  selection: () => Cell,
) {
  const [height, setHeight] = createSignal(460),
    [width, setWidth] = createSignal(900),
    [scroll, setScroll] = createSignal({ x: 0, y: 0 });
  const offsets = createMemo(() => {
    const pos = [gutter];
    for (const x of columnIds) pos.push(pos.at(-1)! + (sheet().widths?.[letter(x)] ?? 114));
    return pos;
  });
  // Keep a scrolling lane even on a phone. Never split a merged cell when
  // the viewport can only pin part of the saved configuration.
  const panes = createMemo(() => {
    let x = sheet().freeze_cols ?? 0,
      y = Math.min(freezeRows(sheet()), Math.max(0, Math.floor((height() - top - 60) / rowHeight)));
    while (x && offsets()[x] > width() - 96) x--;
    for (let i = 0; i < merges().length; i++) {
      const before = x + y;
      for (const { rect: r } of merges()) {
        if (r.left <= x && x < r.right) x = r.left - 1;
        if (r.top <= y && y < r.bottom) y = r.top - 1;
      }
      if (before === x + y) break;
    }
    return { x, y };
  });
  const template = createMemo(() =>
    [gutter, ...columnIds.slice(0, panes().x).map((x) => offsets()[x] - offsets()[x - 1])]
      .map((n) => n + 'px')
      .join(' '),
  );
  const visibleX = createMemo(() => {
    const left = scroll().x - 150,
      right = scroll().x + width() + 150;
    const keep = new Set(
      merges()
        .filter(({ rect: r }) => offsets()[r.right] >= left && offsets()[r.left - 1] <= right)
        .map((m) => m.rect.left),
    );
    return columnIds.filter(
      (x) => x <= panes().x || keep.has(x) || (offsets()[x] >= left && offsets()[x - 1] <= right),
    );
  });
  const rowIndex = (n: number) => (filtered() ? filtered()!.indexOf(n) : n - 1);
  const visibleY = createMemo(() => {
    const list = filtered(),
      first = Math.max(0, Math.floor(scroll().y / rowHeight) - 4),
      last = Math.min(list?.length ?? rows, first + Math.ceil(height() / rowHeight) + 10);
    const shown = new Set<number>();
    for (let i = 1; i <= panes().y; i++) if (!list || list.includes(i)) shown.add(i);
    for (const { rect: r } of merges()) if (r.top <= first && r.bottom > first && !list) shown.add(r.top);
    for (let i = first; i < last; i++) shown.add(list?.[i] ?? i + 1);
    return [...shown].sort((a, b) => a - b);
  });
  const scrollEvent = () => setScroll({ x: element().scrollLeft, y: element().scrollTop });
  onMount(() => {
    const resize = new ResizeObserver(() => {
      const grid = element();
      if (!grid.clientWidth || !grid.clientHeight) return;
      // A pane or a smaller window can cover the current cell. Respect a user
      // who has deliberately scrolled away from the selection.
      const cell = selection(),
        row = rowIndex(cell.y);
      const visible =
        row >= 0 &&
        (cell.x <= panes().x ||
          (offsets()[cell.x - 1] >= grid.scrollLeft + offsets()[panes().x] &&
            offsets()[cell.x] <= grid.scrollLeft + width())) &&
        (cell.y <= panes().y ||
          (row * rowHeight >= grid.scrollTop && top + (row + 1) * rowHeight <= grid.scrollTop + height()));
      setHeight(grid.clientHeight);
      setWidth(grid.clientWidth);
      if (visible) reveal(cell);
    });
    resize.observe(element());
    onCleanup(() => resize.disconnect());
  });
  function reveal(c: Cell) {
    const grid = element();
    const left = offsets()[c.x - 1],
      right = offsets()[c.x],
      y = top + rowIndex(c.y) * rowHeight;
    const fixed = offsets()[panes().x];
    if (c.x > panes().x) {
      if (left < grid.scrollLeft + fixed) grid.scrollLeft = left - fixed;
      else if (right > grid.scrollLeft + grid.clientWidth)
        grid.scrollLeft = Math.min(left - fixed, right - grid.clientWidth);
    }
    if (c.y <= panes().y) return;
    const margin = top + rowHeight * (filtered()?.filter((y) => y <= panes().y).length ?? panes().y);
    if (y < grid.scrollTop + margin) grid.scrollTop = y - margin;
    else if (y + rowHeight > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + rowHeight - grid.clientHeight;
  }
  const colStyle = (x: number, right = x): JSX.CSSProperties => ({
    left: offsets()[x - 1] + 'px',
    width: offsets()[right] - offsets()[x - 1] + 'px',
    ...(x <= panes().x ? { position: 'sticky', 'grid-area': '1 / ' + (x + 1), 'z-index': 3 } : {}),
  });

  return { scroll, scrollEvent, offsets, panes, template, visibleX, visibleY, rowIndex, reveal, colStyle };
}
