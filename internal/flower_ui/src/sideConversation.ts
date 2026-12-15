import { historyTransportRead } from './historyReadRecovery';
import { buildFlowerMessageEditHTTPBody } from './flowerTurnAdmission';
import type { FlowerMessageEditDraft, FlowerMessageEditInput, FlowerMessageEditHistory, FlowerAttachmentStagingScope, FlowerHistoryRequest, FlowerLiveStreamEnvelope, FlowerStopThreadInput, FlowerSurfaceAdapter, FlowerThreadSnapshot, FlowerThreadView } from './contracts/flowerSurfaceContracts';
import type { FlowerReadingTransport } from './flowerReadingDocument';

export type SidePassage = Readonly<{ item_id: string; source_sha256: string; reuse_snapshot?: boolean; label: string; text: string }>;
export type SideFirstInput = Readonly<{
  context_only?: true;
  nonce: string; question: string; storage_generation: string; staging_scope_id: string;
  passages: readonly SidePassage[]; attachment_ids: readonly string[];
}>;
export type FrozenSideTurn = SideFirstInput & Readonly<{ client_request_id: string }>;
export type SideTurnReceipt = Readonly<{ parent_id: string; child_id: string; first_turn_ack: {
  client_request_id: string; kind: 'start' | 'queued'; turn_id?: string; run_id?: string;
} }>;
export type SideFollowUp = Readonly<{ client_request_id: string; storage_generation: string; submission_mode?: 'steer' | 'queue'; staging_scope_id?: string; input: {text: string; context_action?: import('./contextActionWire').ContextActionEnvelope; attachments?: readonly {attachment_id: string}[]} }>;
export type SideAttachmentHost = Required<Pick<FlowerSurfaceAdapter, 'loadAttachmentCapability' | 'createAttachmentStagingScope' | 'uploadAttachment' | 'releaseAttachmentStagingScope'>>
  & Pick<FlowerSurfaceAdapter, 'loadMessageAttachment' | 'loadStagedAttachmentPreview'>;

// The public first-send receipt covers a fork and a send. Published user
// items carry only the latter's request key, including after a queued start.
export async function sideFirstMessageKey(publicID: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(publicID));
  return 'side-send-' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Copy synchronously, before the digest yields. Changes to the live draft or
// its attachment order must never change a retry of an uncertain submission.
export async function freezeSideTurn(parent: string, input: SideFirstInput): Promise<FrozenSideTurn> {
  const frozen = { ...input, passages: Object.freeze(input.passages.map(p => Object.freeze({ ...p }))), attachment_ids: Object.freeze([...input.attachment_ids]) };
  const domain = frozen.context_only ? ['flower.side-turn.v2', 'context_only'] : ['flower.side-turn.v1'];
  const fields = [...domain, frozen.nonce, parent, frozen.storage_generation, frozen.question, frozen.staging_scope_id,
    String(frozen.passages.length), ...frozen.passages.flatMap(p => [p.item_id, p.source_sha256, String(p.reuse_snapshot === true), p.label, p.text]), String(frozen.attachment_ids.length), ...frozen.attachment_ids];
  const encoder = new TextEncoder();
  const encoded = fields.map(field => encoder.encode(field));
  const bytes = new Uint8Array(encoded.reduce((sum, field) => sum + 8 + field.byteLength, 0));
  const lengths = new DataView(bytes.buffer);
  let offset = 0;
  for (const field of encoded) {
    lengths.setBigUint64(offset, BigInt(field.byteLength), false);
    bytes.set(field, offset + 8);
    offset += 8 + field.byteLength;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Object.freeze({ ...frozen, client_request_id: (frozen.context_only ? 'side2-' : 'side1-') + Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') });
}

export type SideConversationAdapter = Readonly<{
  reading(parent: string, child: string): FlowerReadingTransport & Required<Pick<FlowerSurfaceAdapter, 'loadHistoryBody'>>
    & Pick<FlowerSurfaceAdapter, 'loadActivityStructure' | 'loadActivityValue' | 'loadActivityField'>;
  messageEditor?(parent: string, child: string): Required<Pick<FlowerSurfaceAdapter, 'prepareMessageEdit' | 'loadMessageEditHistory' | 'editLastMessage'>>;
  attachments?: SideAttachmentHost;
  connect?(parent: string, child: string, signal: AbortSignal): AsyncIterable<FlowerLiveStreamEnvelope>;
  reviewDeletion(parent: string): Promise<{ count: number; scope: string }>;
  deleteFamily(parent: string, scope: string): Promise<void>;
  list(parent: string, cursor: string, signal: AbortSignal): Promise<{ threads: readonly FlowerThreadSnapshot[]; next_cursor?: string }>;
  open(parent: string, child: string, input: FlowerHistoryRequest, signal: AbortSignal): Promise<FlowerThreadView>;
  markRead?(parent: string, child: string, revision: number): Promise<number>;
  start(parent: string, turn: FrozenSideTurn, staging?: FlowerAttachmentStagingScope): Promise<SideTurnReceipt>;
  send(parent: string, child: string, input: SideFollowUp, staging?: FlowerAttachmentStagingScope): Promise<void>;
  stop(parent: string, child: string, input: FlowerStopThreadInput): Promise<void>;
  resume?(parent: string, child: string, input: Parameters<NonNullable<FlowerSurfaceAdapter['resumeThread']>>[1]): Promise<void>;
  retryReply?(parent: string, child: string, turn: string, run: string): Promise<void>;
  turnError?(parent: string, child: string, turn: string, run: string, signal: AbortSignal): Promise<FlowerThreadSnapshot['error'] | null>;
  remove(parent: string, child: string): Promise<void>;
}>;

export type SideRequest = <T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, staging?: FlowerAttachmentStagingScope, signal?: AbortSignal) => Promise<T>;

function segment(id: string): string {
  if (!/^[A-Za-z0-9_-]+$/u.test(id)) throw new Error('Invalid conversation identity.');
  return id;
}

export function sideConversationAdapter(
  request: SideRequest, mapSummary: (raw: { thread_id?: string; read_status: FlowerThreadSnapshot['read_status'] } & Record<string, unknown>) => FlowerThreadSnapshot,
  mapDetail: (raw: unknown) => FlowerThreadView,
  stream?: (path: string, signal: AbortSignal) => AsyncIterable<FlowerLiveStreamEnvelope>,
  attachments?: SideAttachmentHost,
): SideConversationAdapter {
  const base = (parent: string) => '/_redeven_proxy/api/ai/threads/' + segment(parent) + '/side';
  const childPath = (parent: string, child: string) => base(parent) + '/' + segment(child);
  return {
    attachments,
    messageEditor(parent, child) {
      const path = (id: string) => {
        if (id !== child) throw new Error('Unexpected private message edit destination.');
        return childPath(parent, child) + '/message-edit';
      };
      return {
        prepareMessageEdit: (id, signal) => request<FlowerMessageEditDraft>('GET', path(id), undefined, undefined, signal),
        loadMessageEditHistory: (id, key, signal) => request<FlowerMessageEditHistory>('GET', path(id) + '?revision_request_key=' + encodeURIComponent(key), undefined, undefined, signal),
        editLastMessage: async (id, input: FlowerMessageEditInput) => { await request('POST', path(id), buildFlowerMessageEditHTTPBody(input), input.staging_scope); },
      };
    },
    reading(parent, child) {
      const path = childPath(parent, child);
      const post = <T>(id: string, action: string, input: unknown, signal: AbortSignal): Promise<T> => {
        signal.throwIfAborted();
        if (id !== child) throw new Error('Unexpected side reading destination.');
        return historyTransportRead(() => request<T>('POST', `${path}/${action}`, input, undefined, signal), signal);
      };
      return {
        page: (id, input, signal) => post(id, 'reading-page', input, signal),
        locate: (id, key, signal) => post(id, 'reading-locate', key, signal),
        details: (id, input, signal) => post(id, 'reading-details', input, signal),
        controls: (id, cursor, signal) => post(id, 'reading-controls', cursor, signal),
        loadHistoryBody: (id, input, signal) => post(id, 'history-body', input, signal),
        loadActivityStructure: (id, input, signal) => post(id, 'activity-structure', input, signal),
        loadActivityValue: (id, input, signal) => post(id, 'activity-value', input, signal),
        loadActivityField: (id, input, signal) => post(id, 'activity-field', input, signal),
      };
    },
    ...(stream ? {connect: (parent: string, child: string, signal: AbortSignal) => stream(childPath(parent, child) + '/stream', signal)} : {}),
    async reviewDeletion(parent) {
      const review = await request<{count:number; scope:string}>('GET', base(parent) + '/deletion');
      if (!Number.isSafeInteger(review.count) || review.count < 0 || !/^[0-9a-f]{64}$/u.test(review.scope)) throw new Error('Unexpected deletion review.');
      return review;
    },
    async deleteFamily(parent, scope) { await request('POST', base(parent) + '/deletion', {scope}); },
    async list(parent, cursor, signal) {
      const page = await request<{ threads: Parameters<typeof mapSummary>[0][]; next_cursor?: string }>('GET', base(parent) + '?limit=20' + (cursor ? '&cursor=' + segment(cursor) : ''), undefined, undefined, signal);
      signal.throwIfAborted();
      return { threads: page.threads.map(mapSummary), next_cursor: page.next_cursor };
    },
    async open(parent, child, input, signal) {
      const view = mapDetail(await request('POST', childPath(parent, child) + '/history', input, undefined, signal));
      signal.throwIfAborted();
      if (view.thread.thread_id !== child || view.current.thread_id !== child) throw new Error('Unexpected side conversation detail.');
      return view;
    },
    async markRead(parent, child, revision) {
      const result = await request<{ read_status?: { read_state?: { last_seen_activity_revision?: number } } }>('POST', childPath(parent, child) + '/read', {snapshot:{activity_revision:revision}});
      const seen = result.read_status?.read_state?.last_seen_activity_revision;
      if (typeof seen !== 'number' || !Number.isSafeInteger(seen) || seen < revision) throw new Error('Unexpected side read confirmation.');
      return seen;
    },
    async start(parent, turn, staging) {
      const ack = await request<SideTurnReceipt>('POST', base(parent) + '/start', turn, staging);
      if (ack.parent_id !== parent || !ack.child_id || ack.child_id === parent || ack.first_turn_ack?.client_request_id !== turn.client_request_id
        || !['start', 'queued'].includes(ack.first_turn_ack.kind)) throw new Error('Unexpected side conversation receipt.');
      return ack;
    },
    async send(parent, child, input, staging) {
      const ack = await request<{ client_request_id: string; thread_id: string }>('POST', childPath(parent, child) + '/turns', input, staging);
      if (ack.client_request_id !== input.client_request_id || ack.thread_id !== child) throw new Error('Unexpected side turn receipt.');
    },
    async stop(parent, child, input) { await request('POST', childPath(parent, child) + '/cancel', input); },
    async resume(parent, child, input) { await request('POST', childPath(parent, child) + '/resume', input); },
    async retryReply(parent, child, turn, run) {
      await request('POST', childPath(parent, child) + '/retry', {turn_id:turn, run_id:run});
    },
    turnError: (parent, child, turn, run, signal) => request('POST', childPath(parent, child) + '/turn-error', {turn_id:turn, run_id:run}, undefined, signal),
    async remove(parent, child) { await request('DELETE', childPath(parent, child) + '?force=true'); },
  };
}
