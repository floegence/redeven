import { describe, expect, it } from 'vitest';
import { DEFAULT_FLOWER_SURFACE_COPY } from './copy';
import { flowerLiveProgressLabel } from './flowerLiveProgressLabel';
import { mapFlowerCompactionProgress } from './providerRequestProgress';

import type {
  FlowerRunProgressPhase,
  FlowerThreadSnapshot,
} from './contracts/flowerSurfaceContracts';
import { flowerRunProgress, flowerRetrySeconds } from './flowerLiveProgress';

function thread(overrides: Partial<FlowerThreadSnapshot> = {}): FlowerThreadSnapshot {
  return {
    thread_id: 'thread-live', title: 'Live task', title_status: 'ready', title_generation: 1, model_id: 'model', working_dir: '/',
    settings_revision: 1, created_at_ms: 1, updated_at_ms: 2, status: 'running', active_run_id: 'run-live',
    run_progress: { phase: 'waiting_response', run_id: 'run-live', turn_id: 'turn-live' },
    source_label: 'local', target_labels: [], messages: [],
    read_status: {
      is_unread: false,
      snapshot: { activity_revision: 1 },
      read_state: { last_seen_activity_revision: 1 },
    },
    ...overrides,
  };
}

describe('flowerRunProgress', () => {
  it.each([
    'preparing',
    'waiting_response',
    'streaming',
    'retrying',
    'finalizing',
    'awaiting_confirmation',
    'tool_execution',
  ] as const)('passes through the upstream %s phase', (phase: FlowerRunProgressPhase) => {
    expect(flowerRunProgress(thread({
      run_progress: { phase, run_id: 'run-live', turn_id: 'turn-live' },
    }))).toEqual({
      kind: phase,
      runID: 'run-live',
      turnID: 'turn-live',
      identity: 'thread-live\x1frun-live',
    });
  });

  it('only marks the current live assistant tail as thinking during streaming', () => {
    const tail = { id: 'm', role: 'assistant', content: '', created_at_ms: 1, live: true, status: 'streaming',
      run_id: 'run-live', turn_id: 'turn-live', blocks: [{ type: 'thinking' }] } as const;
    const progress = (messages: FlowerThreadSnapshot['messages'], phase: FlowerRunProgressPhase = 'streaming') =>
      flowerRunProgress(thread({ messages, run_progress: { phase, run_id: 'run-live', turn_id: 'turn-live' } }))!;
    expect(progress([tail]).kind).toBe('thinking');
    expect(progress([tail]).identity).toBe(progress([]).identity);
    expect(progress([{ ...tail, blocks: [{ type: 'markdown', content: '**A' }, ...tail.blocks] }]).kind).toBe('thinking');
    for (const other of [{ live: false }, { run_id: 'other' }, { turn_id: 'other' }, { role: 'user' } as const]) {
      expect(progress([{ ...tail, ...other }]).kind).toBe('streaming');
    }
    expect(progress([tail, { ...tail, id: 'next', content: 'Thinking...', blocks: [] }]).kind).toBe('streaming');
    for (const phase of ['tool_execution', 'awaiting_confirmation', 'retrying', 'waiting_response', 'finalizing'] as const) {
      expect(progress([tail], phase).kind).toBe(phase);
    }
  });

  it('does not infer progress from messages or thread activity', () => {
    expect(flowerRunProgress(thread({ run_progress: null }))).toBeNull();
    expect(flowerRunProgress(thread({ status: 'waiting_approval', run_progress: null }))).toBeNull();
    expect(flowerRunProgress(thread({ status: 'success', active_run_id: undefined, run_progress: null }))).toBeNull();
  });

  it('rejects progress from a different run', () => {
    expect(() => flowerRunProgress(thread({
      active_run_id: 'run-new',
      run_progress: { phase: 'streaming', run_id: 'run-old', turn_id: 'turn-live' },
    }))).toThrow(/active run identity/);
  });
});

it('derives retry countdown from the absolute server deadline across reopen', () => {
  const deadline = '2026-10-15T16:00:03Z';
  expect(flowerRetrySeconds(deadline, Date.parse('2026-10-15T16:00:00.100Z'))).toBe(3);
  expect(flowerRetrySeconds(deadline, Date.parse('2026-10-15T16:00:02.900Z'))).toBe(1);
  expect(flowerRetrySeconds(deadline, Date.parse('2026-10-15T16:00:04Z'))).toBe(0);
});

it('uses canonical active compaction progress and preserves retry and completion phases', () => {
  const operation = { operation_id: 'compact', turn_id: 'turn-live', run_id: 'run-live', canonical_ordinal: 2,
    phase: 'start' as const, status: 'compacting' as const, updated_at_ms: 1 };
  expect(flowerRunProgress(thread({ context_compactions: [operation] }))?.kind).toBe('compacting');
  expect(flowerRunProgress(thread({ context_compactions: [{ ...operation, run_id: 'run-old' }] }))?.kind).toBe('waiting_response');
  expect(flowerRunProgress(thread({ context_compactions: [{ ...operation, status: 'compacted', phase: 'complete' }] }))?.kind).toBe('waiting_response');
  expect(flowerRunProgress(thread({ context_compactions: [operation], run_progress: { phase: 'retrying', turn_id: 'turn-live', run_id: 'run-live' } }))?.kind).toBe('retrying');
});

const operation = { operation_id: 'compress', batch: 2, attempt: 3, generation: 1,
  started_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:07Z' };

it.each(['preparing', 'requesting', 'waiting', 'generating', 'retrying', 'validating', 'installing'] as const)(
  'presents %s without a timeline, including after reconnect', phase => {
    const compaction = mapFlowerCompactionProgress({ ...operation, phase }, Date.parse(operation.updated_at));
    const current = thread({ run_progress: { phase: 'preparing', run_id: 'run-live', turn_id: 'turn-live', compaction } });
    const progress = flowerRunProgress(current)!;
    expect(progress.kind).toBe('compacting');
    const label = flowerLiveProgressLabel(DEFAULT_FLOWER_SURFACE_COPY, 0, progress.kind, undefined, progress.compaction);
    const labels = DEFAULT_FLOWER_SURFACE_COPY.chat.compactionDivider;
    const initial = phase === 'preparing' ? labels.compactingDetail : labels[phase];
    expect(label).toBe(['preparing', 'requesting', 'waiting', 'generating'].includes(phase) ? 'Merging summary' : initial);
    expect(flowerLiveProgressLabel(DEFAULT_FLOWER_SURFACE_COPY, 0, 'compacting', undefined, { ...compaction, batch: 1 })).toBe(initial);
    expect(label).not.toContain('Batch');
    const reopened = mapFlowerCompactionProgress(compaction, Date.parse(operation.started_at), compaction);
    expect(reopened.anchor_monotonic_ms).toBe(compaction.anchor_monotonic_ms);
    expect(flowerRunProgress({ ...current, status: 'success' })).toBeNull();
  });

it('rejects invalid compaction progress identities, timestamps, attempts and phases', () => {
  for (const invalid of [{ operation_id: '' }, { updated_at: 'bad' }, { attempt: 0 }, { batch: -1 }, { retries: -1 }, { first_text_ms: -1 }, { retry_reason: 3 }, { phase: 'unknown' }]) {
    expect(() => mapFlowerCompactionProgress({ ...operation, phase: 'waiting', ...invalid }, Date.parse(operation.updated_at))).toThrow(/compaction/);
  }
});
