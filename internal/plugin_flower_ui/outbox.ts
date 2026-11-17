import { restoreTransportOutbox, type TransportOutboxEntry, type TransportOutboxStorage } from '../flower_ui/src/transportOutbox';
import type { PluginFlowerConversationIdentity, PluginFlowerTransport } from '../flower_ui/host/pluginFlowerSurfaceAdapter';

type Record = { request_id: string; revision: number; value: TransportOutboxEntry | { requestId?: never } };

export async function createPluginFlowerOutbox(transport: PluginFlowerTransport, signal: AbortSignal) {
  const revisions = new Map<string, number>();
  const storage: TransportOutboxStorage = {
    retainUncertain: true,
    read: async () => {
      const records = await transport.request<Record[]>('read', 'outbox.list', {}, signal);
      const entries: TransportOutboxEntry[] = [];
      for (const record of records) {
        revisions.set(record.request_id, record.revision);
        if (!record.value.requestId) continue;
        if (record.request_id !== record.value.requestId || record.value.input.client_request_id !== record.request_id) throw new Error('Saved Flower send identity changed.');
        const entry = record.value;
        if (!entry.input.thread_id && !entry.desktopRepair && !entry.parentThreadId) {
          // Read-only lookup restores the target after a lost creation receipt.
          // It never creates a conversation or resubmits an uncertain turn.
          const conversation = await transport.request<PluginFlowerConversationIdentity | null>('read', 'conversation.lookup', { key: entry.requestId }, signal);
          if (conversation?.thread_id) {
            entries.push({ ...entry, threadId: conversation.thread_id, input: { ...entry.input, thread_id: conversation.thread_id } });
            continue;
          }
        }
        entries.push(entry);
      }
      return entries;
    },
    write: async (puts, deletes) => {
      const records: Record[] = [...puts.map(value => ({ request_id: value.requestId, revision: revisions.get(value.requestId) ?? 0, value })),
        ...deletes.map(request_id => ({ request_id, revision: revisions.get(request_id) ?? 0, value: {} }))];
      if (!records.length) return;
      const result = await transport.request<Record[]>('write', 'outbox.update', { records }, signal);
      if (result.length !== records.length || result.some((record, i) => record.request_id !== records[i]!.request_id || record.revision !== records[i]!.revision + 1)) throw new Error('Flower send persistence acknowledgement changed.');
      for (const record of result) revisions.set(record.request_id, record.revision);
    },
  };
  return restoreTransportOutbox({ storage });
}
