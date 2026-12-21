import { ResourceIcon } from './ResourceIcon';
import { onMount, type JSX } from 'solid-js';
import {
  Table2,
  Hash,
  PanelsTopLeft,
  ArrowDownWideNarrow,
  BrushCleaning,
  ChartColumn,
  Grid2X2Plus,
  Grid2X2Check,
  PaintRoller,
  SquareSplitVertical,
  TableCellsMerge,
  TableCellsSplit,
  TableProperties,
  Trash2,
  MessageSquarePlus,
} from 'lucide-solid';
import type { Label } from './workspace';
import type { RangePanel } from './RangeTools';
import type { Panel } from './SheetTools';
export type Command =
  | 'sheetNewBoard'
  | 'sheetReport'
  | 'sheetPivot'
  | 'sheetTable'
  | 'sheetNumberFormat'
  | RangePanel
  | Panel
  | 'sheetPainter'
  | 'sheetMerge'
  | 'sheetUnmerge'
  | 'sheetClearValues'
  | 'sheetCharts'
  | 'sheetComment';
export function SheetCommands(props: {
  t: (k: Label) => string;
  position: { x: number; y: number; keyboard: boolean };
  area: string;
  unmerge: boolean;
  single: boolean;
  editable: boolean;
  comment: boolean;
  pending: boolean;
  canPivot: boolean;
  run: (cmd: Command) => void;
  close: () => void;
}) {
  let menu!: HTMLDivElement;
  const items = () => Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
  onMount(() => {
    const parent = menu.offsetParent!;
    const { x, y } = props.position;
    menu.style.left = Math.max(6, Math.min(parent.clientWidth - menu.offsetWidth - 6, x)) + 'px';
    menu.style.top = Math.max(6, Math.min(parent.clientHeight - menu.offsetHeight - 6, y)) + 'px';
    if (props.position.keyboard) items()[0]?.focus({ preventScroll: true });
  });
  function move(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      props.close();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const buttons = items(),
      n = buttons.indexOf(e.target as HTMLButtonElement);
    buttons[
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : (n + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    ]?.focus();
  }
  const item = (key: Command, icon: JSX.Element, disabled = !props.editable) => (
    <button type="button" role="menuitem" disabled={disabled} tabIndex={-1} onClick={() => props.run(key)}>
      {icon}
      {props.t(key)}
    </button>
  );
  return (
    <div
      class="sheets-menu sheets-data-menu"
      ref={menu}
      role="menu"
      aria-label={props.t('sheetData')}
      onKeyDown={move}
      onFocusOut={(e) => {
        if (e.relatedTarget && !menu.contains(e.relatedTarget as Node)) props.close();
      }}
    >
      <header>
        {props.t('sheetData')}
        <b>{props.area}</b>
      </header>
      {item('sheetConditions', <TableProperties />)}
      {item('sheetValidation', <Grid2X2Check />)}
      {item('sheetNumberFormat', <Hash />)}
      <hr />
      {item('sheetTable', <Table2 />)}
      {item('sheetPivot', <PanelsTopLeft />, !props.canPivot)}
      {item('sheetNewBoard', <ResourceIcon kind="dashboard" size={18} />)}
      {item('sheetReport', <ResourceIcon kind="document" size={18} />)}
      {item('sheetClean', <BrushCleaning />)}
      {item('sheetOrder', <ArrowDownWideNarrow />, props.pending)}
      <hr />
      {item('sheetPanes', <SquareSplitVertical />)}
      {props.unmerge
        ? item('sheetUnmerge', <TableCellsSplit />)
        : item('sheetMerge', <TableCellsMerge />, !props.editable || props.single)}
      {item('sheetPainter', <PaintRoller />)}
      {item('sheetStructure', <Grid2X2Plus />)}
      <hr />
      {item('sheetCharts', <ChartColumn />)}
      {props.comment && item('sheetComment', <MessageSquarePlus />, false)}
      {item('sheetClearValues', <Trash2 />)}
    </div>
  );
}
