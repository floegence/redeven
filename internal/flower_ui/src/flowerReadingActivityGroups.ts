import type { ReadingNode } from './flowerReadingDocument';

export type ReadingDisplayNode = ReadingNode & { parts?: readonly ReadingNode[] };

const appliedGoal = (node: ReadingNode) => node.tool?.goal?.operation === 'set' && node.tool.goal.applied && node.tool.status === 'success' && ((node.tool.facts ?? 0) & ~8) === 0;
const sequenceable = (node: ReadingNode) => node.key.kind === 'sequence' || node.item?.kind === 'thinking' || appliedGoal(node)
  || node.tool && (node.tool.status === 'success' || node.tool.status === 'running' || node.tool.status === 'error') && ((node.tool.facts ?? 0) & ~2) === 0;

export function readingActivityGroups(rows: readonly ReadingNode[]): readonly ReadingDisplayNode[] {
  if (!rows.some(row => appliedGoal(row) || row.item?.source_tool_item_id)) return rows;
  const result: ReadingDisplayNode[] = [];
  let parts: ReadingNode[] = [], turn: string | undefined, run: string | undefined, connected = false;
  function flush() {
    if (connected && parts.length > 1) {
      const first = parts[0];
      const sequence = parts.find(part => part.key.kind === 'sequence');
      const running = parts.flatMap(part => part.tool?.status === 'running' ? [{ ...part.tool, item_id: part.key.id }] : part.sequence_previews?.filter(tool => tool.status === 'running') ?? []);
      result.push({ ...first, item: undefined, tool: undefined, parts, key: sequence?.key ?? { kind: 'sequence', id: first.key.id },
        tool_count: parts.reduce((sum, part) => sum + (part.tool_count ?? Number(Boolean(part.tool))), 0),
        failure_count: parts.reduce((sum, part) => sum + (part.failure_count ?? Number(part.tool?.status === 'error')), 0), sequence_previews: running.length ? running : parts.at(-1)?.sequence_previews });
    } else result.push(...parts);
    parts = []; connected = false;
  }
  for (const row of rows) {
    if (row.turn_id !== turn || row.run_id !== run) flush();
    turn = row.turn_id; run = row.run_id;
    if (row.item?.source_tool_item_id) { connected = true; continue; }
    if (turn && run && sequenceable(row)) { parts.push(row); connected ||= Boolean(appliedGoal(row)); }
    else { flush(); result.push(row); }
  }
  flush();
  return result;
}
