import { commandsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import {
  addRowBeforeCommand,
  addRowAfterCommand,
  addColBeforeCommand,
  addColAfterCommand,
} from '@milkdown/kit/preset/gfm';
import { isInTable, selectedRect, deleteColumn, deleteRow, goToNextCell } from '@milkdown/kit/prose/tables';
import { TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { AlignLeft, AlignCenter, AlignRight } from 'lucide-solid';

// The highlighted strip and the + / − identify the axis and direction even
// at toolbar size. Keep the same optical bounds as the adjoining line icons.
function edge(column: boolean, before: boolean, remove = false) {
  return (props: { class?: string }) => (
    <svg
      class={props.class}
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <g transform={column ? 'translate(20 0) rotate(90)' : undefined}>
        <rect x="2.5" y={before ? 8 : 2} width="15" height="10" rx="1.8" />
        <path d={before ? 'M3 13h14' : 'M3 7h14'} />
        <path d={before ? 'M10 13v5' : 'M10 2v5'} />
        <rect x="3" y={before ? 8.5 : 7.5} width="14" height="4" fill="currentColor" opacity=".16" stroke="none" />
      </g>
      <path d={column ? (before ? 'M13.5 10h5' : 'M1.5 10h5') : before ? 'M7.5 4h5' : 'M7.5 16h5'} />
      {!remove && <path d={column ? (before ? 'M16 7.5v5' : 'M4 7.5v5') : before ? 'M10 1.5v5' : 'M10 13.5v5'} />}
    </svg>
  );
}
export const tableActions = [
  ['rowBefore', edge(false, true)],
  ['rowAfter', edge(false, false)],
  ['colBefore', edge(true, false)],
  ['colAfter', edge(true, true)],
  ['deleteRow', edge(false, false, true)],
  ['deleteColumn', edge(true, true, true)],
] as const;
export const alignActions = [
  ['sheetLeft', AlignLeft, 'left'],
  ['sheetCenter', AlignCenter, 'center'],
  ['sheetRight', AlignRight, 'right'],
] as const;
export type TableAction = (typeof tableActions)[number][0] | (typeof alignActions)[number][0];
export function tableState(state: EditorState) {
  if (!isInTable(state)) return;
  const { table, map, top, bottom, left, right } = selectedRect(state);
  // Defer structural edits while ProseMirror is normalizing a ragged paste.
  if (map.problems?.length || !table.firstChild?.maybeChild(left)) return;
  return {
    alignment: table.child(0).child(left).attrs.alignment,
    can: (key: TableAction) => {
      if (key === 'rowBefore') return top > 0;
      if (key === 'deleteRow') return top > 0 && map.height - (bottom - top) >= 2;
      if (key === 'deleteColumn') return right - left < map.width;
      return true;
    },
  };
}
export function runTable(ctx: Ctx, v: EditorView, key: TableAction) {
  if (!v.editable || v.composing || v.isDestroyed || !tableState(v.state)?.can(key)) return false;
  const { state, dispatch } = v;
  v.focus();
  const commands = ctx.get(commandsCtx);
  switch (key) {
    case 'rowBefore':
      return commands.call(addRowBeforeCommand.key);
    case 'rowAfter':
      return commands.call(addRowAfterCommand.key);
    case 'colBefore':
      return commands.call(addColBeforeCommand.key);
    case 'colAfter':
      return commands.call(addColAfterCommand.key);
    case 'deleteRow':
      return deleteRow(state, dispatch);
    case 'deleteColumn':
      return deleteColumn(state, dispatch);
  }
  // GFM stores alignment once per column in the delimiter row.
  const alignment = alignActions.find(([label]) => label === key)![2];
  const { map, tableStart, left, right } = selectedRect(state);
  const tr = state.tr;
  for (let row = 0; row < map.height; row++)
    for (let col = left; col < right; col++) {
      const pos = tableStart + map.map[row * map.width + col];
      tr.setNodeAttribute(pos, 'alignment', alignment);
    }
  dispatch(tr);
  return true;
}
export function appendOnTab(ctx: Ctx, v: EditorView, event: KeyboardEvent) {
  if (
    event.key !== 'Tab' ||
    event.altKey ||
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing ||
    v.composing ||
    !(v.state.selection instanceof TextSelection) ||
    !v.state.selection.$from.sameParent(v.state.selection.$to) ||
    !isInTable(v.state) ||
    goToNextCell(1)(v.state)
  )
    return false;
  if (!runTable(ctx, v, 'rowAfter')) return false;
  goToNextCell(1)(v.state, v.dispatch);
  return true;
}
