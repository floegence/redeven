import type {
  FlowerCompanionPresenceProjection,
  FlowerCompanionProgressKind,
  FlowerCompanionPriorityStatus,
  FlowerSurfaceProps,
} from '../../../../flower_ui/src';

type ActiveStatus = Extract<FlowerCompanionPriorityStatus, 'running' | 'queued'>;

export type ActivityFlowerSummaryCopy = Readonly<{
  lead: Readonly<Record<ActiveStatus, string>>;
  status: Readonly<Record<ActiveStatus | 'failed', string>>;
  untitled: string;
  withTitle: (lead: string, title: string) => string;
  withTitleAndMore: (lead: string, title: string, count: number) => string;
  withoutTitle: (status: ActiveStatus, count: number) => string;
  failureWithTitle: (title: string) => string;
  failureWithReason: (reason: string) => string;
  failureWithoutTitle: string;
  secondaryWorking: (count: number) => string;
  readyToAsk: string;
  unavailable: string;
}>;

export type ActivityFlowerSummary = Readonly<{
  visualText: string;
  accessibleText: string;
  task?: NonNullable<FlowerSurfaceProps['companionSummary']>['task'];
  presentationStatus: FlowerCompanionPriorityStatus;
  progressKind?: FlowerCompanionProgressKind;
  progressIdentity?: string;
  ephemeralKind?: 'completion';
  targetThreadID?: string;
}>;

export type ActivityFlowerSummaryOptions = Readonly<{
  /** Keep the collapsed companion stable instead of exposing streaming output. */
  showLiveProgress?: boolean;
}>;

export function presentActivityFlowerSummary(
  presence: FlowerCompanionPresenceProjection,
  copy: ActivityFlowerSummaryCopy,
  options: ActivityFlowerSummaryOptions = {},
): ActivityFlowerSummary {
  if (presence.priority_status === 'idle') {
    return { visualText: '', accessibleText: copy.readyToAsk, presentationStatus: 'idle' };
  }
  if (presence.priority_status === 'unavailable') {
    return { visualText: '', accessibleText: copy.unavailable, presentationStatus: 'unavailable' };
  }
  if (presence.priority_status === 'failed') {
    const title = String(presence.priority_thread_title ?? '').trim();
    const reason = String(presence.priority_thread_progress ?? '').trim();
    const additionalCount = Math.max(0, Math.floor(presence.priority_count) - 1);
    const visualText = reason
      ? copy.failureWithReason(reason)
      : title
        ? copy.failureWithTitle(title)
        : copy.failureWithoutTitle;
    const accessibleText = additionalCount > 0
      ? `${copy.withTitleAndMore(copy.status.failed, title || copy.untitled, additionalCount)}${reason ? `. ${reason}` : ''}`
      : reason && title
      ? `${copy.failureWithTitle(title)}. ${reason}`
      : visualText;
    return {
      visualText,
      accessibleText,
      task: { title: title || copy.untitled, ...(reason ? { detail: reason } : {}), statusLabel: copy.status.failed, additionalCount },
      presentationStatus: 'failed',
      progressKind: presence.priority_thread_progress_kind ?? 'error',
      ...(presence.priority_thread_id ? { targetThreadID: presence.priority_thread_id } : {}),
    };
  }
  if (presence.priority_status !== 'running' && presence.priority_status !== 'queued') {
    return { visualText: '', accessibleText: copy.readyToAsk, presentationStatus: 'idle' };
  }

  const status = presence.priority_status;
  const count = Math.max(1, Math.floor(presence.priority_count));
  const title = String(presence.priority_thread_title ?? '').trim();
  const progress = options.showLiveProgress !== false && status === 'running'
    ? String(presence.priority_thread_progress ?? '').trim()
    : '';
  const lead = progress || copy.lead[status];
  const visualText = status === 'running' && progress
    ? progress
    : title
    ? count > 1
      ? copy.withTitleAndMore(lead, title, count - 1)
      : copy.withTitle(lead, title)
    : progress && count === 1
      ? progress
      : copy.withoutTitle(status, count);
  const backgroundRunningCount = status === 'running'
    ? Math.max(0, count - 1)
    : Math.max(0, Math.floor(presence.running_count));

  return {
    visualText,
    ...(options.showLiveProgress === false ? {
      task: { title: title || copy.untitled, statusLabel: copy.status[status], additionalCount: count - 1 },
    } : {}),
    presentationStatus: status,
    ...(presence.priority_thread_id ? { targetThreadID: presence.priority_thread_id } : {}),
    ...(status === 'running' && progress
      ? {
          progressKind: presence.priority_thread_progress_kind ?? 'status',
          ...(presence.priority_thread_progress_identity
            ? { progressIdentity: presence.priority_thread_progress_identity }
            : {}),
        }
      : {}),
    accessibleText: backgroundRunningCount > 0
      ? `${visualText}. ${copy.secondaryWorking(backgroundRunningCount)}`
      : visualText,
  };
}

export function presentActivityFlowerCompletion(
  completed: string,
  title: string | undefined,
  copy: Pick<ActivityFlowerSummaryCopy, 'withTitle' | 'untitled'>,
  targetThreadID?: string,
): ActivityFlowerSummary {
  const canonicalCompleted = completed.trim();
  const canonicalTitle = String(title ?? '').trim();
  const visualText = canonicalTitle
    ? copy.withTitle(canonicalCompleted, canonicalTitle)
    : canonicalCompleted;
  return {
    visualText,
    accessibleText: visualText,
    task: { title: canonicalTitle || copy.untitled, statusLabel: canonicalCompleted, additionalCount: 0 },
    presentationStatus: 'completed',
    ephemeralKind: 'completion',
    ...(targetThreadID ? { targetThreadID } : {}),
  };
}
