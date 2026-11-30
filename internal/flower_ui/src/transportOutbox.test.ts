import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTransportOutbox, restoreTransportOutbox } from './transportOutbox';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TransportOutbox', () => {
  it('settles only the matching paged input after restoring two same-text sends', async () => {
    const entries = ['first', 'second'].map(requestId => ({ requestId, threadId: 'thread', delivery: 'accepted' as const,
      input: { client_request_id: requestId, thread_id: 'thread', prompt: 'hi' }, attachmentLabels: [], createdAtMs: Date.now() }));
    const storage = { read: async () => entries, write: vi.fn(async () => {}) };
    const outbox = await restoreTransportOutbox({ storage });
    const node = { key: { kind: 'item' as const, id: 'user:scope:first' }, created_at: '2026-11-29T19:17:00Z', revision: 1,
      item: { kind: 'user' as const, canonical_ordinal: 1, text: 'hi' } };
    const options = { requestKey: (entry: { requestId: string }) => `scope:${entry.requestId}` };
    expect(outbox.matchCurrent({ thread_id: 'other', publishedRows: [node] }, options)).toHaveLength(0);
    expect(outbox.matchCurrent({ thread_id: 'thread', publishedRows: [{ ...node, item: { ...node.item, kind: 'assistant' } }] }, options)).toHaveLength(0);
    const recovered = outbox.reconcile({ thread_id: 'thread', publishedRows: [node] }, options).outbox;
    await recovered.flushPersistence();
    expect([...recovered.entries.keys()]).toEqual(['second']);
    expect(storage.write).toHaveBeenCalledWith([], ['first']);
    recovered.dispose();
  });
  it('reconciles namespaced user and queued receipts while retaining the original retry identity', () => {
    const entry = { requestId: 'original', threadId: 'thread', input: { client_request_id: 'original', thread_id: 'thread', prompt: 'Do this' }, attachmentLabels: [], createdAtMs: Date.now() };
    const outbox = createTransportOutbox().put(entry);
    const options = { requestKey: (_entry: { requestId: string }, thread: string) => `scoped:${thread}:original` };
    expect(outbox.entries.get('original')?.input.client_request_id).toBe('original');
    const current = { thread_id: 'thread', view_version: 1, activity: 'idle' as const, items: [{ id: 'user:scoped:thread:original', ordinal: 1, kind: 'user' as const, text: 'Do this' }] };
    expect(outbox.reconcile(current, options).outbox.entries.size).toBe(0);
    expect(outbox.reconcile({ ...current, thread_id: 'other' }, options).outbox.entries.size).toBe(1);
    expect(outbox.reconcile({ ...current, items: [], queue: [{ id: 'queue', request_key: 'scoped:thread:original', input: { text: 'Do this' } }] }, options).outbox.entries.size).toBe(0);
    outbox.dispose();
  });

  it('confirms canonical steering before the HTTP receipt without crossing threads', () => {
    let outbox = createTransportOutbox().put({ requestId: 'guide', threadId: 'thread',
      input: { client_request_id: 'guide', thread_id: 'thread', prompt: 'Guide now', submission_mode: 'steer' },
      attachmentLabels: [], createdAtMs: Date.now(), delivery: 'unknown' });
    const current = { thread_id: 'other', view_version: 1, activity: 'active' as const,
      items: [{ id: 'steer:guide', ordinal: 1, kind: 'steering' as const, text: 'Guide now' }] };
    outbox = outbox.reconcile(current).outbox;
    expect(outbox.entries.has('guide')).toBe(true);
    outbox = outbox.reconcile({ ...current, thread_id: 'thread' }).outbox;
    expect(outbox.entries.has('guide')).toBe(false);
    outbox.dispose();
  });

  it('does not bind repair and ordinary new conversations to each other', () => {
    let pending = createTransportOutbox();
    for (const [id, desktopRepair] of [['repair', true], ['ordinary', false]] as const) pending = pending.put({
      requestId: id, threadId: '__new_thread__', desktopRepair, input: { client_request_id: id, prompt: id },
      attachmentLabels: [], createdAtMs: Date.now(), delivery: 'unknown' });
    const repaired = pending.bindAcceptedThread('repair', 'repair-thread');
    expect(repaired.entries.get('ordinary')?.input.thread_id).toBeUndefined();
    expect(repaired.entries.get('repair')?.input.thread_id).toBe('repair-thread');
    const ordinary = pending.bindAcceptedThread('ordinary', 'ordinary-thread');
    expect(ordinary.entries.get('repair')?.input.thread_id).toBeUndefined();
    pending.dispose(); repaired.dispose(); ordinary.dispose();
  });

  it('persists compaction intent exactly and keeps older entries pure after restore', async () => {
    const records = new Map<string, unknown>();
    vi.stubGlobal('indexedDB', { open: () => {
      const request = { result: {
        objectStoreNames: { contains: () => true }, close: () => undefined,
        transaction: () => {
          const transaction = { oncomplete: null as null | (() => void), onerror: null, onabort: null,
            objectStore: () => ({ put: (entry: { requestId: string }) => records.set(entry.requestId, structuredClone(entry)),
              delete: (id: string) => records.delete(id), getAll: () => {
                const read = { result: [...records.values()], onsuccess: null as null | (() => void) };
                queueMicrotask(() => read.onsuccess?.()); return read;
              } }) };
          queueMicrotask(() => transaction.oncomplete?.()); return transaction;
        },
      }, onsuccess: null as null | (() => void) };
      queueMicrotask(() => request.onsuccess?.()); return request;
    } });
    let outbox = createTransportOutbox();
    for (const [id, intent] of [['continue', true], ['pure', false], ['legacy', undefined]] as const) {
      outbox = outbox.put({ requestId: id, threadId: 'thread', operation: 'context_compaction',
        ...(intent === undefined ? {} : { continueGoal: intent }),
        input: { client_request_id: id, thread_id: 'thread', storage_generation: 'original', prompt: '' },
        attachmentLabels: [], createdAtMs: Date.now(), delivery: 'unknown' });
    }
    outbox = outbox.put({ desktopRepair: true, requestId: 'repair', threadId: 'source',
      input: { client_request_id: 'repair', prompt: 'Install and verify', storage_generation: 'original' },
      attachmentLabels: [], createdAtMs: Date.now(), delivery: 'unknown' });
    await outbox.flushPersistence(); outbox.dispose();
    const restored = await restoreTransportOutbox();
    expect(restored.entries.get('continue')?.continueGoal).toBe(true);
    expect(restored.entries.get('pure')?.continueGoal).toBe(false);
    expect(restored.entries.get('legacy')?.continueGoal).toBeUndefined();
    expect(restored.forThread('thread').map(entry => entry.continueGoal === true)).toEqual([true, false, false]);
    expect(restored.entries.get('continue')?.input.storage_generation).toBe('original');
    expect(restored.entries.get('repair')).toMatchObject({ desktopRepair: true, threadId: 'source', delivery: 'unknown',
      input: { client_request_id: 'repair', storage_generation: 'original' } });
    expect(restored.entries.get('repair')?.input.thread_id).toBeUndefined();
    restored.dispose();
  });

  it('restores captured preparation as recovery without pretending it was dispatched', async () => {
    const entry = { requestId: 'captured', threadId: 'thread-a', presentation: 'queue', preparation: 'pending',
      input: { client_request_id: 'captured', thread_id: 'thread-a', prompt: 'Keep this input' },
      draftText: 'Keep this input', draftReferences: [], attachmentLabels: [], createdAtMs: Date.now(), delivery: 'pending' };
    vi.stubGlobal('indexedDB', { open: () => {
      const request = { result: {
        objectStoreNames: { contains: () => true }, close: () => undefined,
        transaction: () => ({ objectStore: () => ({ getAll: () => {
          const read = { result: [structuredClone(entry)], onsuccess: null as null | (() => void) };
          queueMicrotask(() => read.onsuccess?.()); return read;
        } }) }),
      }, onsuccess: null as null | (() => void) };
      queueMicrotask(() => request.onsuccess?.()); return request;
    } });
    const restored = await restoreTransportOutbox();
    expect(restored.entries.get('captured')).toMatchObject({
      presentation: 'queue', preparation: 'pending', delivery: 'failed',
      terminalError: 'preparation_unavailable_after_restart', draftText: 'Keep this input',
    });
    expect(restored.entries.get('captured')?.input).toEqual(entry.input);
    restored.dispose();
  });
  it('writes and deletes only the changed request instead of rewriting the store', async () => {
    const operations: string[] = [];
    vi.stubGlobal('indexedDB', { open: () => {
      const request = { result: {
        objectStoreNames: { contains: () => true }, close: () => undefined,
        transaction: () => {
          const transaction = { oncomplete: null as null | (() => void), onerror: null, onabort: null,
            objectStore: () => ({ put: (entry: { requestId: string }) => operations.push(`put:${entry.requestId}`),
              delete: (id: string) => operations.push(`delete:${id}`) }) };
          queueMicrotask(() => transaction.oncomplete?.());
          return transaction;
        },
      }, onsuccess: null as null | (() => void) };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    } });
    let outbox = createTransportOutbox();
    const entry = (id: string) => ({ requestId: id, threadId: 'thread', input: { client_request_id: id, thread_id: 'thread', prompt: id }, attachmentLabels: [], createdAtMs: Date.now() });
    outbox = outbox.put(entry('a')); await outbox.flushPersistence();
    outbox = outbox.put(entry('b')); await outbox.flushPersistence();
    outbox = outbox.drop('a'); await outbox.flushPersistence();
    expect(operations).toEqual(['put:a', 'put:b', 'delete:a']);
    outbox.dispose();
  });

  it('binds successive new-chat requests to the first accepted thread', () => {
    const outbox = createTransportOutbox()
      .put({ requestId: 'first', threadId: '__new_thread__', input: { client_request_id: 'first', prompt: 'A' }, attachmentLabels: [], createdAtMs: 1 })
      .put({ requestId: 'second', threadId: '__new_thread__', input: { client_request_id: 'second', prompt: 'B' }, attachmentLabels: [], createdAtMs: 2 })
      .bindAcceptedThread('first', 'accepted-thread');
    expect(outbox.forThread('accepted-thread').map(entry => [entry.requestId, entry.input.thread_id])).toEqual([
      ['first', 'accepted-thread'], ['second', 'accepted-thread'],
    ]);
    outbox.dispose();
  });

  it('reloads terminal restored-data input without changing its original generation', async () => {
    const entry = { requestId: 'old-input', threadId: 'thread-a', input: { client_request_id: 'old-input', prompt: 'Preserve this', storage_generation: 'a'.repeat(32) }, attachmentLabels: [], createdAtMs: Date.now(), terminalError: 'storage_restored' };
    vi.stubGlobal('indexedDB', { open: () => {
      const request = { result: {
        objectStoreNames: { contains: () => true }, close: () => undefined,
        transaction: () => ({ objectStore: () => ({ getAll: () => {
          const read = { result: [structuredClone(entry)], onsuccess: null as null | (() => void) };
          queueMicrotask(() => read.onsuccess?.());
          return read;
        } }) }),
      }, onsuccess: null as null | (() => void) };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    } });
    const restored = await restoreTransportOutbox();
    expect(restored.entries.get('old-input')).toEqual(entry);
    restored.dispose();
  });
  it('keeps only raw input until the typed current view confirms its request id', () => {
    let outbox = createTransportOutbox().put({
      requestId: 'request-1',
      threadId: 'thread-a',
      input: { client_request_id: 'request-1', thread_id: 'thread-a', prompt: 'hello' },
      attachmentLabels: ['notes.md'],
      createdAtMs: 10,
    });

    expect(outbox.entries.get('request-1')?.input.prompt).toBe('hello');
    const reconciliation = outbox.reconcile({
      thread_id: 'thread-a',
      view_version: 2,
      items: [{ id: 'user:request-1', turn_id: 'turn-fixture', run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'hello' }],
    });
    outbox = reconciliation.outbox;
    expect(reconciliation.admitted.map((entry) => entry.requestId)).toEqual(['request-1']);
    expect(outbox.entries.has('request-1')).toBe(false);
  });

  it('confirms a new-thread request directly from its canonical identity', () => {
    const pending = createTransportOutbox().put({
      requestId: 'req-new',
      threadId: '__new_thread__',
      input: { client_request_id: 'req-new', prompt: 'hello' },
      attachmentLabels: [],
      createdAtMs: 1,
    });
    const reconciliation = pending.reconcile({
      thread_id: 'thread-created',
      view_version: 1,
      items: [{ id: 'user:req-new', turn_id: 'turn-fixture', run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'hello' }],
    });

    expect(reconciliation.admitted).toEqual([pending.entries.get('req-new')]);
    expect(reconciliation.outbox.entries.has('req-new')).toBe(false);
  });

  it('binds an accepted new-thread request while waiting for canonical detail', () => {
    const pending = createTransportOutbox().put({
      requestId: 'req-new',
      threadId: '__new_thread__',
      input: { client_request_id: 'req-new', prompt: 'hello' },
      attachmentLabels: [],
      createdAtMs: 1,
      provisionalThreadSettings: {
        model_id: 'openai/gpt-5.2',
        working_dir: '/workspace',
        permission_type: 'approval_required',
      },
    }).bindAcceptedThread('req-new', 'thread-created');

    expect(pending.entries.get('req-new')).toMatchObject({
      threadId: 'thread-created',
      input: { thread_id: 'thread-created' },
      provisionalThreadSettings: { permission_type: 'approval_required' },
    });
    expect(pending.forThread('thread-created').map((entry) => entry.requestId)).toEqual(['req-new']);
  });

  it('finds an admitted request without consuming its provisional settings', () => {
    const pending = createTransportOutbox().put({
      requestId: 'req-provisional',
      threadId: '__new_thread__',
      input: { client_request_id: 'req-provisional', prompt: 'hello' },
      attachmentLabels: [],
      createdAtMs: 1,
      provisionalThreadSettings: {
        model_id: 'openai/gpt-5.2',
        working_dir: '/workspace',
        permission_type: 'approval_required',
      },
    });

    const matched = pending.matchCurrent({
      thread_id: 'thread-created',
      view_version: 1,
      items: [{
        id: 'user:req-provisional',
        turn_id: 'turn-fixture',
        run_id: 'run-fixture',
        ordinal: 1,
        kind: 'user',
        text: 'hello',
      }],
    });

    expect(matched).toEqual([pending.entries.get('req-provisional')]);
    expect(pending.entries.get('req-provisional')?.provisionalThreadSettings?.permission_type)
      .toBe('approval_required');
  });

  it('retains a new-thread request until its presentation handoff can commit', () => {
    const pending = createTransportOutbox().put({
      requestId: 'req-new',
      threadId: '__new_thread__',
      input: { client_request_id: 'req-new', prompt: 'hello' },
      attachmentLabels: [],
      createdAtMs: 1,
    });
    const reconciliation = pending.reconcile({
      thread_id: 'thread-created',
      view_version: 1,
      items: [{ id: 'user:req-new', turn_id: 'turn-fixture', run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'hello' }],
    }, {
      canConfirm: () => false,
    });

    expect(reconciliation.admitted).toEqual([]);
    expect(reconciliation.outbox).toBe(pending);
    expect(reconciliation.outbox.entries.has('req-new')).toBe(true);
  });

  it('does not confirm an existing-thread request from another thread', () => {
    const pending = createTransportOutbox().put({
      requestId: 'request-a',
      threadId: 'thread-a',
      input: { client_request_id: 'request-a', thread_id: 'thread-a', prompt: 'same text' },
      attachmentLabels: [],
      createdAtMs: 1,
    });
    const reconciliation = pending.reconcile({
      thread_id: 'thread-b',
      view_version: 2,
      items: [{ id: 'user:request-a', turn_id: 'turn-fixture', run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'same text' }],
    });

    expect(reconciliation.admitted).toEqual([]);
    expect(reconciliation.outbox.entries.has('request-a')).toBe(true);
  });

  it('confirms a busy send from the canonical queue without modeling queue state', () => {
    let outbox = createTransportOutbox().put({
      requestId: 'request-queued', threadId: 'thread-a', input: { client_request_id: 'request-queued', thread_id: 'thread-a', prompt: 'later' }, attachmentLabels: [], createdAtMs: 10,
    });
    outbox = outbox.reconcile({
      thread_id: 'thread-a', view_version: 3,
      queue: [{ id: 'queue:request-queued', request_key: 'request-queued', input: { text: 'later' } }],
    }).outbox;
    expect(outbox.entries.size).toBe(0);
  });

  it('keeps requests partitioned by thread and drops only explicit failures', () => {
    let outbox = createTransportOutbox()
      .put({ requestId: 'a', threadId: 'thread-a', input: { client_request_id: 'a', thread_id: 'thread-a', prompt: 'A' }, attachmentLabels: [], createdAtMs: 1 })
      .put({ requestId: 'b', threadId: 'thread-b', input: { client_request_id: 'b', thread_id: 'thread-b', prompt: 'B' }, attachmentLabels: [], createdAtMs: 2 });
    outbox = outbox.drop('a');
    expect([...outbox.entries.keys()]).toEqual(['b']);
    expect(outbox.forThread('thread-a')).toEqual([]);
    expect(outbox.forThread('thread-b').map((entry) => entry.requestId)).toEqual(['b']);
  });

  it('removes every pending request when its thread is deleted', () => {
    const outbox = createTransportOutbox()
      .put({ requestId: 'a', threadId: 'thread-a', input: { client_request_id: 'a', thread_id: 'thread-a', prompt: 'A' }, attachmentLabels: [], createdAtMs: 1 })
      .put({ requestId: 'b', threadId: 'thread-a', input: { client_request_id: 'b', thread_id: 'thread-a', prompt: 'B' }, attachmentLabels: [], createdAtMs: 2 })
      .put({ requestId: 'c', threadId: 'thread-b', input: { client_request_id: 'c', thread_id: 'thread-b', prompt: 'C' }, attachmentLabels: [], createdAtMs: 3 })
      .dropThread('thread-a');

    expect([...outbox.entries.keys()]).toEqual(['c']);
  });

  it('prunes entries beyond the bounded retry lifetime', () => {
    const now = 24 * 60 * 60 * 1000 + 100_000;
    const outbox = createTransportOutbox()
      .put({ requestId: 'fresh', threadId: 'thread-a', input: { client_request_id: 'fresh', thread_id: 'thread-a', prompt: 'fresh' }, attachmentLabels: [], createdAtMs: 100_000 })
      .put({ requestId: 'expired', threadId: 'thread-a', input: { client_request_id: 'expired', thread_id: 'thread-a', prompt: 'expired' }, attachmentLabels: [], createdAtMs: 1 })
      .pruneExpired(now);

    expect([...outbox.entries.keys()]).toEqual(['fresh']);
  });

  it('retains an explicit attachment recovery failure without treating it as pending work', () => {
    const outbox = createTransportOutbox().put({
      requestId: 'attachment-request',
      threadId: 'thread-a',
      input: {
        client_request_id: 'attachment-request',
        thread_id: 'thread-a',
        prompt: 'attached',
        attachment_ids: ['attachment-1'],
      },
      attachmentLabels: ['notes.md'],
      createdAtMs: 1,
      terminalError: 'attachments_unavailable_after_restart',
    });

    expect(outbox.entries.get('attachment-request')?.terminalError)
      .toBe('attachments_unavailable_after_restart');
  });

  it('keeps an unknown result recoverable and exposes IndexedDB persistence failure', async () => {
    const storageError = new Error('IndexedDB unavailable');
    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => {
        const request = {
          error: storageError,
          onerror: null as null | (() => void),
          onsuccess: null as null | (() => void),
          onupgradeneeded: null as null | (() => void),
        };
        queueMicrotask(() => request.onerror?.());
        return request;
      }),
    });
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const outbox = createTransportOutbox().put({
      requestId: 'transport-unknown',
      threadId: 'thread-a',
      input: { client_request_id: 'transport-unknown', thread_id: 'thread-a', prompt: 'keep me' },
      attachmentLabels: [],
      createdAtMs: Date.now(),
    });

    await expect(outbox.flushPersistence()).rejects.toThrow('IndexedDB unavailable');
    expect(outbox.persistenceError()?.message).toBe('IndexedDB unavailable');
    expect(outbox.entries.get('transport-unknown')?.input.prompt).toBe('keep me');
    expect(report).toHaveBeenCalledWith('Flower transport outbox persistence failed.', storageError);

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => {
        const request = {
          result: undefined as unknown,
          error: null,
          onerror: null as null | (() => void),
          onsuccess: null as null | (() => void),
          onupgradeneeded: null as null | (() => void),
        };
        queueMicrotask(() => {
          request.result = {
            objectStoreNames: { contains: () => true },
            transaction: () => {
              const transaction = {
                error: null,
                oncomplete: null as null | (() => void),
                onerror: null as null | (() => void),
                onabort: null as null | (() => void),
                objectStore: () => ({ delete: () => undefined, put: () => undefined }),
              };
              queueMicrotask(() => transaction.oncomplete?.());
              return transaction;
            },
            close: () => undefined,
          };
          request.onsuccess?.();
        });
        return request;
      }),
    });
    const recovered = outbox.reconcile({
      thread_id: 'thread-a',
      view_version: 2,
      items: [{ id: 'user:transport-unknown', turn_id: 'turn-fixture', run_id: 'run-fixture', ordinal: 1, kind: 'user', text: 'keep me' }],
    }).outbox;

    await expect(recovered.flushPersistence()).resolves.toBeUndefined();
    expect(recovered.persistenceError()).toBeNull();
    expect(recovered.entries.has('transport-unknown')).toBe(false);
    recovered.dispose();
  });

  it('expires terminal entries during a long-lived page session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const onExpired = vi.fn();
    const outbox = createTransportOutbox({ onExpired }).put({
      requestId: 'terminal-entry',
      threadId: 'thread-a',
      input: { client_request_id: 'terminal-entry', thread_id: 'thread-a', prompt: 'attached', attachment_ids: ['attachment-1'] },
      attachmentLabels: ['notes.md'],
      createdAtMs: Date.now(),
      terminalError: 'attachments_unavailable_after_restart',
    });
    await outbox.flushPersistence();

    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000 + 1);

    expect(outbox.entries.has('terminal-entry')).toBe(false);
    expect(onExpired).toHaveBeenCalledTimes(1);
    await outbox.flushPersistence();
    outbox.dispose();
  });
});
