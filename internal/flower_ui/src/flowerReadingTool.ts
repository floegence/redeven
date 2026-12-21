import type { FlowerActivityField, FlowerActivityItem, FlowerActivityTimelineBlock } from './contracts/flowerSurfaceContracts';
import { ActivityIdentityError, type createActivityFieldReader } from './activityFieldReader';
import { mapActivityChip, mapActivityTargetRefs, mapFlowerActivityItem } from './flowerLiveMapper';
import { historicalToolName } from './historicalToolName';
import type { ReadingNode, ReadingTool } from './flowerReadingDocument';

export function readingToolTitle(node: ReadingNode) {
  const tool = node.tool;
  if (!tool) throw new Error('Missing tool title.');
  return { ...readingToolHeading(node.key.id, tool), approval_state: node.approval_state };
}

export function readingToolHeading(id: string, tool: ReadingTool) {
  const payload = { ...(tool.operation && { operation: tool.operation }), ...(tool.action && { action: tool.action }), ...(tool.goal && { goal: tool.goal }) };
  const targets = tool.target_url ? [{ kind: 'url', uri: tool.target_url, label: tool.target_url }] : undefined;
  const item = mapFlowerActivityItem({ item_id: id, kind: 'tool', tool_name: tool.name, status: tool.status || 'unknown',
    requires_approval: Boolean((tool.facts ?? 0) & 64), presentation: { renderer: tool.renderer, label: tool.label, description: tool.description, target_refs: targets, payload: Object.keys(payload).length ? payload : undefined } });
  if (!item) throw new Error('Missing tool identity.');
  return { ...item, ...(tool.goal && { payload: { ...item.payload, goal: tool.goal } }), ...(tool.edit && { edit: tool.edit }), ...(tool.web_search && { web_search: tool.web_search }) };
}

export function readingToolBlock(threadID: string, node: ReadingNode, item: FlowerActivityItem): FlowerActivityTimelineBlock {
  return { type: 'activity-timeline', schema_version: 1, thread_id: threadID, turn_id: node.turn_id, run_id: node.run_id,
    summary: { status: item.status, severity: item.severity, needs_attention: item.needs_attention, total_items: 1, counts: { [item.status]: 1 } }, items: [item] };
}

export function readingToolTargetSelection(tool: ReadingTool) {
  const name = historicalToolName(tool.name);
  if (tool.renderer === 'patch') return tool.edit?.files === 1 ? { path: '/payload/mutations/0', field: 'target' } : undefined;
  if (tool.renderer === 'file' || ['image_read', 'file_present'].includes(name) || name.startsWith('mcp_')) {
    return { path: '', field: 'target_refs' };
  }
}

export async function readToolTargets(reader: ReturnType<typeof createActivityFieldReader>, thread: string, node: ReadingNode,
  selection: { path: string; field: string }, signal: AbortSignal) {
  const result = await reader.snapshot(thread, node.key.id, selection.path, signal, 32 << 10, 256, [selection.field], undefined, 'manual');
  if (result.turn_id !== node.turn_id || result.run_id !== node.run_id) throw new ActivityIdentityError('Tool execution changed.');
  const value = (result.value as Record<string, unknown>)[selection.field];
  return mapActivityTargetRefs(selection.field === 'target' ? [value] : value) ?? [];
}

export async function readToolFields(reader: ReturnType<typeof createActivityFieldReader>, threadID: string, node: ReadingNode, signal: AbortSignal): Promise<FlowerActivityItem> {
  const item = readingToolTitle(node);
  const fields: FlowerActivityField[] = [];
  let offset = 0, version: string | undefined, callID: string | undefined;
  for (;;) {
    const page = await reader.structure(threadID, node.key.id, '/payload', signal, offset, version, 64);
    signal.throwIfAborted();
    if (page.run_id !== node.run_id || page.turn_id !== node.turn_id || offset > 0 && page.tool_call_id !== callID) {
      throw new ActivityIdentityError('Tool execution changed.');
    }
    if (!offset) callID = page.tool_call_id;
    fields.push(...page.children);
    version = page.version;
    if (!page.has_more) break;
    offset = page.next;
  }
  // Fetch document actions only when the user expands a confirmed call.
  let chips = item.chips;
  if (item.status === 'success' && ['docs_read', 'docs_create', 'sheets_create', 'docs_propose'].includes(item.tool_name ?? '')) {
    const result = await reader.snapshot(threadID, node.key.id, '', signal, 16 << 10, 32, ['chips'], undefined, 'manual');
    if (result.run_id !== node.run_id || result.turn_id !== node.turn_id) throw new ActivityIdentityError('Tool execution changed.');
    const raw = (result.value as Record<string, unknown>).chips;
    if (Array.isArray(raw)) chips = raw.map(mapActivityChip).filter(chip => chip !== null);
  }
  return { ...item, chips, tool_id: callID, field_summary: { fields, version, renderer: item.renderer, action: node.tool?.action } };
}
