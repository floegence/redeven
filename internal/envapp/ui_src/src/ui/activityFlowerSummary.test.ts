import { describe, expect, it } from 'vitest';

import type { FlowerCompanionPresenceProjection } from '../../../../flower_ui/src';
import {
  presentActivityFlowerCompletion,
  presentActivityFlowerSummary,
  type ActivityFlowerSummaryCopy,
} from './activityFlowerSummary';

const copy: ActivityFlowerSummaryCopy = {
  status: { running: 'Working', queued: 'Queued', failed: 'Failed' },
  untitled: 'Untitled chat',
  lead: {
    running: 'Working on',
    queued: 'Waiting to start',
  },
  withTitle: (lead, title) => `${lead} / ${title}`,
  withTitleAndMore: (lead, title, count) => `${lead} / ${title} / +${count}`,
  withoutTitle: (status, count) => `${status} without title ${count}`,
  failureWithTitle: (title) => `failed / ${title}`,
  failureWithReason: (reason) => `failed / ${reason}`,
  failureWithoutTitle: 'failed without title',
  secondaryWorking: (count) => `also working ${count}`,
  readyToAsk: 'Ready to ask Flower',
  unavailable: 'Flower unavailable',
};

function presence(overrides: Partial<FlowerCompanionPresenceProjection>): FlowerCompanionPresenceProjection {
  return {
    priority_status: 'idle',
    priority_count: 0,
    attention_count: 0,
    unread_failed_count: 0,
    running_count: 0,
    queued_count: 0,
    unread_canceled_count: 0,
    unread_completed_count: 0,
    ...overrides,
  };
}

describe('presentActivityFlowerSummary', () => {
  it('separates the collapsed task identity, status and additional count without parsing localized sentences', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'running', priority_count: 3, running_count: 3,
      priority_thread_id: 'current-directory', priority_thread_title: '当前目录内容说明',
      priority_thread_progress: 'Changing live output',
    }), copy, { showLiveProgress: false })).toMatchObject({
      task: { title: '当前目录内容说明', statusLabel: 'Working', additionalCount: 2 },
      targetThreadID: 'current-directory',
    });
  });

  it('keeps an untitled queued task inspectable and includes other failures in accessible copy', () => {
    expect(presentActivityFlowerSummary(presence({ priority_status: 'queued', priority_count: 2 }), copy,
      { showLiveProgress: false }).task).toEqual({ title: 'Untitled chat', statusLabel: 'Queued', additionalCount: 1 });
    expect(presentActivityFlowerSummary(presence({ priority_status: 'failed', priority_count: 3,
      priority_thread_title: 'Run checks', priority_thread_progress: 'Connection interrupted' }), copy)).toMatchObject({
      task: { title: 'Run checks', detail: 'Connection interrupted', statusLabel: 'Failed', additionalCount: 2 },
      accessibleText: 'Failed / Run checks / +2. Connection interrupted',
    });
  });

  it('presents a completion transition as an explicit ephemeral state', () => {
    expect(presentActivityFlowerCompletion('Completed', 'Refine the companion', copy)).toEqual({
      visualText: 'Completed / Refine the companion',
      accessibleText: 'Completed / Refine the companion',
      task: { title: 'Refine the companion', statusLabel: 'Completed', additionalCount: 0 },
      presentationStatus: 'completed',
      ephemeralKind: 'completion',
    });
    expect(presentActivityFlowerCompletion('Completed', undefined, copy).visualText).toBe('Completed');
  });

  it('counts only additional items in a titled priority group', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'running',
      priority_count: 3,
      priority_thread_title: 'Run checks',
      running_count: 3,
    }), copy)).toMatchObject({
      visualText: 'Working on / Run checks / +2',
      presentationStatus: 'running',
    });
  });

  it('uses the live model phase as the running lead', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'running',
      priority_count: 1,
      priority_thread_title: 'Refine the companion',
      priority_thread_progress: 'Streaming response...',
      priority_thread_progress_kind: 'status',
      running_count: 1,
    }), copy)).toEqual({
      visualText: 'Streaming response...',
      accessibleText: 'Streaming response...',
      presentationStatus: 'running',
      progressKind: 'status',
    });
  });

  it('shows live progress while the running thread title is still pending', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'running',
      priority_count: 1,
      priority_thread_progress: 'Preparing model request...',
      running_count: 1,
    }), copy)).toEqual({
      visualText: 'Preparing model request...',
      accessibleText: 'Preparing model request...',
      presentationStatus: 'running',
      progressKind: 'status',
    });
  });

  it('marks latest output and tool summaries for the left-clipped live tail treatment', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'running',
      priority_count: 1,
      priority_thread_progress: 'The newest response fragment',
      priority_thread_progress_kind: 'output',
      priority_thread_progress_identity: 'thread\u001frun\u001fmessage\u001fblock:1',
      running_count: 1,
    }), copy)).toMatchObject({
      visualText: 'The newest response fragment',
      presentationStatus: 'running',
      progressKind: 'output',
      progressIdentity: 'thread\u001frun\u001fmessage\u001fblock:1',
    });
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'running',
      priority_count: 3,
      priority_thread_progress: 'pnpm test --filter flower',
      priority_thread_progress_kind: 'tool',
      running_count: 3,
    }), copy)).toMatchObject({
      visualText: 'pnpm test --filter flower',
      presentationStatus: 'running',
      progressKind: 'tool',
      accessibleText: 'pnpm test --filter flower. also working 2',
    });
  });

  it('uses stable running status copy when live progress is disabled for the collapsed companion', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'running',
      priority_count: 1,
      priority_thread_id: 'thread-running',
      priority_thread_title: 'Refine the companion',
      priority_thread_progress: 'The newest response fragment keeps changing',
      priority_thread_progress_kind: 'output',
      priority_thread_progress_identity: 'thread\u001frun\u001fmessage\u001fblock:1',
      running_count: 1,
    }), copy, { showLiveProgress: false })).toEqual({
      visualText: 'Working on / Refine the companion',
      accessibleText: 'Working on / Refine the companion',
      task: { title: 'Refine the companion', statusLabel: 'Working', additionalCount: 0 },
      presentationStatus: 'running',
      targetThreadID: 'thread-running',
    });
  });

  it('uses a complete sentence when the canonical group has no ready title', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'queued',
      priority_count: 2,
    }), copy)).toMatchObject({
      visualText: 'queued without title 2',
      presentationStatus: 'queued',
    });
  });

  it('keeps an unread failure visible and targets its exact conversation', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'failed',
      priority_count: 1,
      priority_thread_id: 'thread-failed',
      priority_thread_title: 'Run integration checks',
      priority_thread_progress: 'The model connection was interrupted.',
      priority_thread_progress_kind: 'error',
      unread_failed_count: 1,
    }), copy)).toEqual({
      visualText: 'failed / The model connection was interrupted.',
      accessibleText: 'failed / Run integration checks. The model connection was interrupted.',
      task: { title: 'Run integration checks', detail: 'The model connection was interrupted.', statusLabel: 'Failed', additionalCount: 0 },
      presentationStatus: 'failed',
      progressKind: 'error',
      targetThreadID: 'thread-failed',
    });
  });

  it('falls back to localized failure copy when reload leaves no safe error detail', () => {
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'failed',
      priority_count: 1,
      priority_thread_id: 'thread-reloaded-failure',
      priority_thread_title: 'Run integration checks',
      unread_failed_count: 1,
    }), copy)).toEqual({
      visualText: 'failed / Run integration checks',
      accessibleText: 'failed / Run integration checks',
      task: { title: 'Run integration checks', statusLabel: 'Failed', additionalCount: 0 },
      presentationStatus: 'failed',
      progressKind: 'error',
      targetThreadID: 'thread-reloaded-failure',
    });
  });

  it.each(['attention', 'canceled', 'completed'] as const)(
    'keeps historical or attention-only %s state out of the collapsed companion',
    (priorityStatus) => {
      expect(presentActivityFlowerSummary(presence({
        priority_status: priorityStatus,
        priority_count: 1,
        priority_thread_title: 'Historical work',
      }), copy)).toEqual({
        visualText: '',
        accessibleText: 'Ready to ask Flower',
        presentationStatus: 'idle',
      });
    },
  );

  it('keeps quiet and unavailable states out of the visual work summary', () => {
    expect(presentActivityFlowerSummary(presence({}), copy)).toEqual({
      visualText: '',
      accessibleText: 'Ready to ask Flower',
      presentationStatus: 'idle',
    });
    expect(presentActivityFlowerSummary(presence({
      priority_status: 'unavailable',
      priority_count: 1,
    }), copy)).toEqual({
      visualText: '',
      accessibleText: 'Flower unavailable',
      presentationStatus: 'unavailable',
    });
  });
});
