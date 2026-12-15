import type { JsonValue } from '@floegence/flowersec-core';
import { RpcError } from '@floegence/floe-webapp-protocol';
import type { FrozenSideTurn, SideTurnReceipt } from '../../../../../../../flower_ui/src/sideConversation';
import { redevenV1TypeIds } from '../typeIds';
import type { FlowerHistoryRequest } from '../../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';

export const sideWireRecord = (v: JsonValue | undefined): v is Record<string, JsonValue> => v != null && typeof v === 'object' && !Array.isArray(v);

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
  if (!sideWireRecord(raw) || raw.client_request_id !== id || (raw.kind !== 'start' && raw.kind !== 'queued')
    || raw.turn_id !== undefined && typeof raw.turn_id !== 'string' || raw.run_id !== undefined && typeof raw.run_id !== 'string') throw new Error('Unexpected side turn acknowledgment.');
  return {client_request_id:id, kind:raw.kind, turn_id:raw.turn_id, run_id:raw.run_id};
}

export function decodeSideAdmission(raw: JsonValue, parent: string, id: string): SideTurnReceipt {
  if (!sideWireRecord(raw) || raw.parent_id !== parent || typeof raw.child_id !== 'string' || !raw.child_id || raw.child_id === parent) throw new Error('Unexpected side conversation receipt.');
  return {parent_id:parent, child_id:raw.child_id, first_turn_ack:decodeSideAck(raw.first_turn_ack,id)};
}

export function decodeSideFollowUp(raw: JsonValue, child: string, id: string) {
  if (!sideWireRecord(raw) || raw.thread_id !== child) throw new Error('Unexpected side conversation receipt.');
  return {thread_id:child, ...decodeSideAck(raw,id)};
}

export function throwSideStartFailure(error: unknown, passages: number): never {
  if (error instanceof RpcError && error.typeId === redevenV1TypeIds.ai.startSideTurn) {
    if (error.code === 601601 && /^(0|[1-9]\d*)$/u.test(error.message)) {
      const index = Number(error.message);
      if (Number.isSafeInteger(index) && index < passages) throw Object.assign(new Error('The selected message changed.'), {status:409, code:'SIDE_PASSAGE_CHANGED', data:{passage_index:index}});
    }
    if (error.code === 601602) throw Object.assign(new Error('New side conversations are disabled.'), {status:403, code:'SIDE_CREATION_DISABLED'});
    if (error.code === 601604) throw Object.assign(new Error(error.message), {status:409, code:'SIDE_PARENT_WORKSPACE_BUSY'});
    if (error.code === 601603) throw Object.assign(new Error(error.message), {status:409, code:'SIDE_WORKING_FILES_NOT_PREPARED'});
  }
  throw error;
}

export function sideOpenPayload(req: {parentId: string; childId: string; history?: FlowerHistoryRequest}) {
  const {item_ids, retain_item_ids, ...window} = req.history ?? {};
  return {...sideTarget(req), history: {...window, ...(item_ids ? {item_ids: [...item_ids]} : {}), ...(retain_item_ids ? {retain_item_ids: [...retain_item_ids]} : {})}};
}
