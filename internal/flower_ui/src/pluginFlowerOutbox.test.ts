import { expect, it, vi } from 'vitest';
import { createPluginFlowerOutbox } from '../../plugin_flower_ui/outbox';
import type { PluginFlowerTransport } from '../host/pluginFlowerSurfaceAdapter';

it('restores unknown delivery from a fresh origin and reconciles the original request without sending', async () => {
  const records = new Map<string, { request_id: string; revision: number; value: unknown }>();
  const request = vi.fn(async (_effect: string, operation: string, input: { records?: { request_id: string; revision: number; value: unknown }[]; key?: string }) => {
    if (operation === 'outbox.list') return [...records.values()];
    if (operation === 'conversation.lookup') { expect(input.key).toBe('stable-request'); return { thread_id: 'created-thread' }; }
    if (operation === 'outbox.update') return input.records!.map(record => {
      expect(record.revision).toBe(records.get(record.request_id)?.revision ?? 0);
      const next = { ...record, revision: record.revision + 1, value: structuredClone(record.value) };
      records.set(record.request_id, next); return next;
    });
    throw new Error(`Unexpected effect: ${operation}`);
  });
  const transport = { request } as unknown as PluginFlowerTransport;
  let first = await createPluginFlowerOutbox(transport, new AbortController().signal);
  first = first.put({ requestId: 'stable-request', threadId: '__new_thread__', input: { client_request_id: 'stable-request', prompt: 'Mutate once' }, attachmentLabels: [], delivery: 'pending', createdAtMs: Date.now() - 48 * 3600_000 });
  await first.flushPersistence(); first.dispose();
  let restored = await createPluginFlowerOutbox(transport, new AbortController().signal);
  expect(restored.entries.get('stable-request')).toMatchObject({ threadId: 'created-thread', delivery: 'unknown', input: { client_request_id: 'stable-request', thread_id: 'created-thread' } });
  restored = restored.reconcile({ thread_id: 'created-thread', view_version: 1, items: [{ id: 'user:scoped:stable-request', ordinal: 1, kind: 'user' }] }, { requestKey: (_entry, _thread) => 'scoped:stable-request' }).outbox;
  await restored.flushPersistence();
  expect(restored.entries.size).toBe(0);
  expect(records.get('stable-request')?.value).toEqual({});
  expect(request.mock.calls.every(call => ['outbox.list', 'conversation.lookup', 'outbox.update'].includes(call[1]))).toBe(true);
  restored.dispose();
});

it('keeps persistence failed after a CAS conflict and never dispatches subsequent writes', async () => {
  const request = vi.fn(async (_effect: string, operation: string) => {
    if (operation === 'outbox.list') return [];
    throw new Error('Outbox revision conflict');
  });
  let outbox = await createPluginFlowerOutbox({ request } as unknown as PluginFlowerTransport, new AbortController().signal);
  const entry = { requestId: 'stable', threadId: 'thread', input: { client_request_id: 'stable', thread_id: 'thread', prompt: 'Once' }, attachmentLabels: [], createdAtMs: Date.now() };
  outbox = outbox.put(entry);
  await expect(outbox.flushPersistence()).rejects.toThrow('revision conflict');
  outbox = outbox.put({ ...entry, delivery: 'pending' });
  await expect(outbox.flushPersistence()).rejects.toThrow('revision conflict');
  expect(request.mock.calls.filter(call => call[1] === 'outbox.update')).toHaveLength(1);
  expect(outbox.entries.has('stable')).toBe(true);
  outbox.dispose();
});
