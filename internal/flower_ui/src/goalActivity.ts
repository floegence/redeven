import type { FlowerActivityItem } from './contracts/flowerSurfaceContracts';
import type { ReadingTool } from './flowerReadingDocument';
import { historicalToolName } from './historicalToolName';

// Identify the invocation independently of whether it changed the Goal. Only
// the confirmed result can establish that a mutation was applied.
export function goalActivityKind(item: FlowerActivityItem | ReadingTool) {
  const live = 'kind' in item;
  const name = live ? item.tool_name : item.name;
  if (historicalToolName(name ?? '') !== 'goal_manage') return;
  const values = live ? item.field_summary?.values : undefined;
  const goal = live ? values?.['/payload/goal'] ?? item.payload?.goal : item.goal;
  const operation = live ? values?.['/payload/operation'] ?? item.payload?.operation : item.operation;
  const facts = goal && typeof goal === 'object' && 'operation' in goal ? goal : undefined;
  if ((facts?.operation ?? operation) === 'set') return 'set';
  if (item.status === 'success' && facts?.operation === 'review' && 'applied' in facts && facts.applied === false
    && 'outcome' in facts && facts.outcome === 'completed') return 'completed_review';
  return 'other';
}

export function usesGoalHistoryStyle(item: FlowerActivityItem) {
  const kind = goalActivityKind(item);
  return kind !== undefined && kind !== 'set';
}
