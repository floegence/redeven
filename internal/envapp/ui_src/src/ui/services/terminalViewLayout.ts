import { isSplitWorkspaceLayout, mapSplitWorkspace, removeSplitWorkspaceItem, splitWorkspaceItems, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';

/** Product occupancy metadata; Floe remains the owner of all split geometry. */
export type TerminalViewLayout =
  | Readonly<{ type: 'pane'; id: string; empty?: true; redi_for?: string }>
  | Readonly<{ type: 'split'; id: string; axis: 'x' | 'y'; ratio: number; first: TerminalViewLayout; second: TerminalViewLayout }>;

export const rediPaneId = (source: string) => 'redi:' + source;
export const rediSource = (id: string) => id.startsWith('redi:') ? id.slice(5) : '';

// Floe reconstructs leaves when docking or arranging. Reapply product metadata
// by stable pane ID before validation and persistence.
export function decorateView(layout: SplitWorkspaceLayout, previous: SplitWorkspaceLayout | null): TerminalViewLayout {
  const empty = emptyViewSlots(previous);
  const visit = (node: SplitWorkspaceLayout): TerminalViewLayout => {
    if (node.type === 'pane') {
      const source = rediSource(node.id);
      if (source) return { ...node, redi_for: source };
      return empty.has(node.id) ? { ...node, empty: true } : node;
    }
    const first = visit(node.first), second = visit(node.second);
    return first === node.first && second === node.second ? node : { ...node, first, second };
  };
  return visit(layout);
}

export function emptyViewSlots(layout: SplitWorkspaceLayout | null): Set<string> {
  const slots = new Set<string>();
  const visit = (node: TerminalViewLayout | null) => {
    if (!node) return;
    if (node.type === 'pane') { if (node.empty) slots.add(node.id); }
    else { visit(node.first); visit(node.second); }
  };
  visit(layout);
  return slots;
}
export const viewSessionIds = (layout: SplitWorkspaceLayout | null) => {
  const empty = emptyViewSlots(layout);
  return splitWorkspaceItems(layout).filter(id => !empty.has(id) && !rediSource(id));
};
export const terminalViewLimit = 64;
const terminalPaneLimit = 32;
const terminalDepthLimit = 16;
export function terminalSplitTargets(layout: SplitWorkspaceLayout | null): ReadonlySet<string> {
  const targets = new Set<string>();
  if (!layout || splitWorkspaceItems(layout).length >= terminalPaneLimit) return targets;
  const visit = (node: SplitWorkspaceLayout, depth: number) => {
    if (depth >= terminalDepthLimit) return;
    if (node.type === 'pane') targets.add(node.id);
    else { visit(node.first, depth + 1); visit(node.second, depth + 1); }
  };
  visit(layout, 0);
  return targets;
}
export function vacateViewSessions(layout: TerminalViewLayout, ids: ReadonlySet<string>): TerminalViewLayout {
  let next = layout;
  for (const id of viewSessionIds(layout)) if (ids.has(id)) {
    next = removeSplitWorkspaceItem(next, rediPaneId(id)) ?? next;
    next = mapSplitWorkspace(next, id, () => ({ type: 'pane', id: 'vacant-' + crypto.randomUUID(), empty: true } as TerminalViewLayout));
  }
  return next;
}
export function isTerminalViewLayout(value: unknown): value is TerminalViewLayout {
  if (!isSplitWorkspaceLayout(value)) return false;
  const sources = new Set(viewSessionIds(value));
  let panes = 0;
  const validate = (node: TerminalViewLayout, depth: number): boolean => {
    if (depth > terminalDepthLimit) return false;
    if (node.type === 'pane') {
      if (++panes > terminalPaneLimit) return false;
      if (node.redi_for !== undefined) return node.empty === undefined && sources.has(node.redi_for) && node.id === rediPaneId(node.redi_for);
      return !node.id.startsWith('redi:') && (node.empty === undefined || node.empty === true);
    }
    return !('redi_for' in node) && !('empty' in node) && validate(node.first, depth + 1) && validate(node.second, depth + 1);
  };
  return validate(value, 0);
}
