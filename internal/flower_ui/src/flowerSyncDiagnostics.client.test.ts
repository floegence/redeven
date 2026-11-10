import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());
import { createRoot } from 'solid-js';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentView, FlowerRuntimeTurn, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView, FlowerTurnPresentationError, validateFlowerRuntimeTurns } from './runtimeCurrentView';
import { captureFlowerLiveFailure, flowerSyncFailureDiagnostic } from './flowerSyncDiagnostics';
import { createThreadCache } from './threadCache';
import { createFlowerLiveFrameQueue } from './flowerLiveFrameQueue';

const turn: FlowerRuntimeTurn = { turn_id: 'turn', run_id: 'run', started_at: '2026-11-09T00:00:00Z', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
  intermediate_item_ids: ['intro'], final_item_ids: [], final_boundary_complete: false };
const current = (ids: string[], version = 7): FlowerRuntimeCurrentView => ({ thread_id: 'thread', turn_id: 'turn', run_id: 'run', view_version: version,
  activity: 'active', run_progress: { phase: 'streaming' }, items: ids.map(id => ({ id, kind: 'assistant', turn_id: 'turn', run_id: 'run',
    ordinal: id === 'intro' ? 1 : 2, canonical_ordinal: id === 'intro' ? 1 : 2, text: id })),
  window: { leaf_id: 'leaf', first_item_id: ids[0], last_item_id: ids.at(-1), has_before: !ids.includes('intro'), has_after: false },
  turns: [{ ...turn, intermediate_item_ids: ids.includes('intro') ? ['intro'] : [] }],
});
const summary: FlowerThreadSnapshot = { thread_id: 'thread', title: 'Test', title_status: 'ready', title_generation: 1, model_id: 'test', working_dir: '/',
  settings_revision: 1, created_at_ms: 1, updated_at_ms: 1, status: 'idle', messages: [], source_label: 'Desktop', target_labels: ['local'],
  read_status: { is_unread: false, snapshot: { activity_revision: 0 }, read_state: { last_seen_activity_revision: 0 } } };

function missingReference(): FlowerTurnPresentationError {
  try { validateFlowerRuntimeTurns({ ...current(['tail']), turns: [turn] }); } catch (error) {
    expect(error).toBeInstanceOf(FlowerTurnPresentationError);
    return error as FlowerTurnPresentationError;
  }
  throw new Error('missing reference accepted');
}

describe('Flower publication consistency at the consumer boundary', () => {
  it('accepts a bounded baseline and keeps the exact committed set for following deltas', () => createRoot(dispose => {
    try {
      const full = current(['intro', 'tail']);
      let cache = createThreadCache().receiveView({ thread: applyFlowerRuntimeCurrentView(summary, full), version: 7 }, { current: full }).cache;
      const bounded = current(['tail'], 8);
      cache = cache.receiveView({ thread: applyFlowerRuntimeCurrentView(summary, bounded), version: 8 }, { current: bounded }).cache;
      expect(cache.runtimeItemIDs('thread')).toEqual(['tail']);
      const received = cache.receiveUpdate({ thread_id: 'thread', turn_id: 'turn', run_id: 'run', base_version: 8, view_version: 9,
        facts: { activity: 'active', queue_count: 0, run_progress: { phase: 'streaming' } }, items: [{ kind: 'replace', item_id: 'tail', item: { ...bounded.items![0], text: 'updated' } }] }, { installedInterest: true });
      expect(received.accepted).toBe(true);
      expect(cache.runtimeItem('thread', 'tail')?.text).toBe('updated');
    } finally { dispose(); }
  }));

  it('rejects an archived reference atomically and retains both candidate and accepted versions', () => createRoot(dispose => {
    try {
      const full = current(['intro', 'tail']);
      let cache = createThreadCache().receiveView({ thread: applyFlowerRuntimeCurrentView(summary, full), version: 7 }, { current: full }).cache;
      const bounded = current(['tail'], 8);
      cache = cache.receiveView({ thread: applyFlowerRuntimeCurrentView(summary, bounded), version: 8 }, { current: bounded }).cache;
      let failure: unknown;
      const update = { thread_id: 'thread', turn_id: 'turn', run_id: 'run', base_version: 8, view_version: 9,
        facts: { activity: 'active' as const, queue_count: 0 }, turns: { value: [turn] },
        items: [{ kind: 'replace' as const, item_id: 'tail', item: { ...bounded.items![0], text: 'must not leak' } }] };
      try { cache.receiveUpdate(update, { installedInterest: true }); } catch (error) {
        failure = captureFlowerLiveFailure(error, { schema_version: 3, kind: 'thread.batch', reading_revision: 42, update }, 6);
      }
      expect(failure).toBeInstanceOf(FlowerTurnPresentationError);
      expect(flowerSyncFailureDiagnostic(failure)).toMatchObject({ contract_field: 'intermediate_item_ids', contract_reason: 'missing_item',
        reference_item_id: 'intro', thread_id: 'thread', reference_turn_id: 'turn', reference_run_id: 'run', reading_revision: 42,
        base_version: 8, view_version: 9, candidate_items: 1, runtime_observedVersion: 8, runtime_archivedPresent: true,
        failed_connection_epoch: 6, publication_kind: 'delta', changes_replace: 1 });
      expect(cache.views.get('thread')!.version).toBe(8);
      expect(cache.runtimeItem('thread', 'tail')?.text).toBe('tail');
      expect(cache.runtimeItemIDs('thread')).toEqual(['tail']);
    } finally { dispose(); }
  }));

  it('retains the failed frame boundary after queue cleanup without retaining envelope content', () => {
    const error = missingReference();
    const envelope: FlowerLiveStreamEnvelope = { schema_version: 3, kind: 'thread.batch', reading_revision: 12, current: { ...current(['tail']), turns: [turn] } };
    let failure: unknown;
    let frame: FrameRequestCallback | undefined;
    const queue = createFlowerLiveFrameQueue({ apply: value => { throw captureFlowerLiveFailure(error, value, 2); },
      onError: value => { failure = value; }, requestFrame: callback => { frame = callback; return 1; }, cancelFrame: () => {} });
    queue.push(envelope, 2);
    frame?.(0);
    vi.advanceTimersByTime(0);
    expect(failure).toBe(error);
    queue.boundary(); queue.dispose();
    expect(flowerSyncFailureDiagnostic(failure)).toMatchObject({ failed_connection_epoch: 2, reading_revision: 12, publication_kind: 'baseline',
      baseline_items: 1, reference_item_id: 'intro', candidate_version: 7 });
    expect(JSON.stringify(flowerSyncFailureDiagnostic(failure))).not.toContain('Inspect the files');
  });

  it('bounds diagnostics and excludes bodies, arbitrary fields, messages and unsafe identifiers', () => {
    const error = new FlowerTurnPresentationError('intermediate_item_ids', 'missing_item', { threadID: 'secret\nbody', turnID: 'x'.repeat(161), runID: 'run', itemID: 'unsafe/path', viewVersion: 9, observedCount: 1 });
    Object.assign(error, { flowerRuntimeDiagnostic: { operation: 'secret', observedCount: 1, archivedCount: Infinity, message: 'credential', text: 'user content' } });
    captureFlowerLiveFailure(error, { schema_version: 3, kind: 'thread.batch', current: { ...current(['tail']), thread_id: 'not a valid ID', error: 'credential', items: [{ ...current(['tail']).items![0], text: 'secret body' }] } }, 1);
    const diagnostic = flowerSyncFailureDiagnostic(error);
    const encoded = JSON.stringify(diagnostic);
    for (const secret of ['secret', 'credential', 'unsafe/path', 'user content', 'not a valid ID']) expect(encoded).not.toContain(secret);
    expect(encoded.length).toBeLessThan(2048);
    expect(diagnostic.runtime_observedCount).toBe(1);
    expect(diagnostic.runtime_archivedCount).toBeUndefined();
  });
});
