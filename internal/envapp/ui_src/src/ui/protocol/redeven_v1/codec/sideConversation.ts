import type { JsonValue } from '@floegence/flowersec-core';
import { RpcError } from '@floegence/floe-webapp-protocol';
import type { FrozenSideTurn, SideTurnReceipt } from '../../../../../../../flower_ui/src/sideConversation';
import { redevenV1TypeIds } from '../typeIds';
import type { FlowerHistoryRequest } from '../../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { mapFlowerThread, type FlowerLiveThreadMapperOptions } from '../../../../../../../flower_ui/src/flowerLiveMapper';
import { mapRuntimeThreadView } from '../../../../../../../flower_ui/src/runtimeFlowerSurfaceAdapter';

const record = (v: JsonValue | undefined): v is Record<string, JsonValue> => v != null && typeof v === 'object' && !Array.isArray(v);

export const sideListPayload = (req: {parentId: string; cursor?: string; limit?: number}) => ({
  parent_id: req.parentId, ...(req.cursor === undefined ? {} : {cursor: req.cursor}), ...(req.limit === undefined ? {} : {limit: req.limit}),
});

export const sideTarget = (req: {parentId: string; childId: string}) => ({parent_id: req.parentId, child_id: req.childId});

export function sideStartPayload(req: {parentId: string; turn: FrozenSideTurn}) {
  const {turn} = req;
  if (turn.attachment_ids.length || turn.staging_scope_id) throw new Error('Staged attachments require the authenticated HTTP route.');
  return {parent_id: req.parentId, turn: {...turn, passages: turn.passages.map(p => ({...p})), attachment_ids: []}};
}

export function decodeSideAck(raw: JsonValue | undefined, id: string): SideTurnReceipt['first_turn_ack'] {
  if (!record(raw) || raw.client_request_id !== id || (raw.kind !== 'start' && raw.kind !== 'queued')
    || raw.turn_id !== undefined && typeof raw.turn_id !== 'string' || raw.run_id !== undefined && typeof raw.run_id !== 'string') throw new Error('Unexpected side turn acknowledgment.');
  return {client_request_id:id, kind:raw.kind, turn_id:raw.turn_id, run_id:raw.run_id};
}

export function decodeSideAdmission(raw: JsonValue, parent: string, id: string): SideTurnReceipt {
  if (!record(raw) || raw.parent_id !== parent || typeof raw.child_id !== 'string' || !raw.child_id || raw.child_id === parent) throw new Error('Unexpected side conversation receipt.');
  return {parent_id:parent, child_id:raw.child_id, first_turn_ack:decodeSideAck(raw.first_turn_ack,id)};
}

export function decodeSideFollowUp(raw: JsonValue, child: string, id: string) {
  if (!record(raw) || raw.thread_id !== child) throw new Error('Unexpected side conversation receipt.');
  return {thread_id:child, ...decodeSideAck(raw,id)};
}

export function throwSideStartFailure(error: unknown, passages: number): never {
  if (error instanceof RpcError && error.typeId === redevenV1TypeIds.ai.startSideTurn) {
    if (error.code === 601601 && /^(0|[1-9]\d*)$/u.test(error.message)) {
      const index = Number(error.message);
      if (Number.isSafeInteger(index) && index < passages) throw Object.assign(new Error('The selected message changed.'), {code:'SIDE_PASSAGE_CHANGED', data:{passage_index:index}});
    }
    if (error.code === 601602) throw Object.assign(new Error('New side conversations are disabled.'), {code:'SIDE_CREATION_DISABLED'});
  }
  throw error;
}

export function sideOpenPayload(req: {parentId: string; childId: string; history?: FlowerHistoryRequest}) {
  const {item_ids, retain_item_ids, ...window} = req.history ?? {};
  return {...sideTarget(req), history: {...window, ...(item_ids ? {item_ids: [...item_ids]} : {}), ...(retain_item_ids ? {retain_item_ids: [...retain_item_ids]} : {})}};
}

export function decodeSideList(raw: JsonValue, parent: string, options: FlowerLiveThreadMapperOptions) {
  if (!record(raw) || !Array.isArray(raw.threads) || raw.threads.length > 100 || (raw.next_cursor !== undefined && typeof raw.next_cursor !== 'string')) throw new Error('Invalid side conversation page.');
  const seen = new Set<string>([parent]);
  const threads = raw.threads.map(row => {
    if (!record(row) || typeof row.thread_id !== 'string' || !row.thread_id || seen.has(row.thread_id)) throw new Error('Invalid side conversation identity.');
    seen.add(row.thread_id);
    return mapFlowerThread(row, [], options, row.read_status);
  });
  if (raw.next_cursor && raw.next_cursor !== threads.at(-1)?.thread_id) throw new Error('Invalid side conversation cursor.');
  return {threads, nextCursor: raw.next_cursor};
}

export function decodeSideDetail(raw: JsonValue, child: string, options: FlowerLiveThreadMapperOptions) {
  if (!record(raw) || !record(raw.thread) || raw.thread.thread_id !== child || !record(raw.current) || raw.current.thread_id !== child || !record(raw.window)) throw new Error('Unexpected side conversation baseline.');
  return mapRuntimeThreadView(raw, {mapperOptions: options});
}
