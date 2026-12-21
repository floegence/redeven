import { createRenderEffect, For, Show, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { cn } from '@floegence/floe-webapp-core';
import { AlertTriangle, CheckCircle, RefreshIcon } from '@floegence/floe-webapp-core/icons';
import type { PluginInstallProgressEvent } from '@floegence/redevplugin-ui';

import { useI18n, type I18nHelpers } from '../i18n';
import { appFailureCategory } from './appInstallFailure';
import type { AppDownloadProgress, AppInstallExecutionProjection } from './appTypes';
import { PLUGIN_ENTER_MOTION_CLASS, PLUGIN_PRESS_MOTION_CLASS } from './appPresentation';

type InstallStage = PluginInstallProgressEvent['stage'];
type InstallProgress = Pick<PluginInstallProgressEvent, 'stage' | 'status'>
  & Partial<Pick<PluginInstallProgressEvent, 'completed' | 'total'>>;
const INSTALL_STAGES: readonly InstallStage[] = ['download', 'verify', 'install', 'enable'];

export function AppInstallStatus(props: {
  projection: AppInstallExecutionProjection;
  onRetry?: () => void;
  onReviewAgain?: () => void;
  compact?: boolean;
}): JSX.Element {
  const i18n = useI18n();
  const execution = () => props.projection.execution;
  const failed = () => Boolean(props.projection.failure)
    || (props.projection.receipt?.mutation_outcome !== 'committed'
      && ['failed', 'canceled', 'orphaned'].includes(execution()?.status ?? ''));
  const active = () => !failed()
    && props.projection.observation !== 'refresh_failed'
    && (
      props.projection.observation === 'finalizing'
      || props.projection.observation === 'reconnecting'
      || execution()?.status !== 'completed'
    );
  const recovery = () => props.projection.failure?.recovery ?? 'none';
  const progress = () => latestProgress(props.projection);
  const label = () => installStatusLabel(props.projection, i18n, progress());
  const statusIcon = () => (
    failed() || props.projection.observation === 'refresh_failed'
      ? AlertTriangle
      : props.projection.observation === 'finalizing'
        || props.projection.observation === 'reconnecting'
        ? RefreshIcon
      : execution()?.status === 'completed'
        ? CheckCircle
        : RefreshIcon
  );

  return (
    <section
      data-app-install-execution={props.projection.appInstanceID}
      role={failed() || props.projection.observation === 'refresh_failed' ? 'alert' : 'status'}
      aria-live={failed() || props.projection.observation === 'refresh_failed' ? 'assertive' : 'polite'}
      aria-busy={active()}
      class={cn(
        'min-w-0',
        failed() || props.projection.observation === 'refresh_failed'
          ? 'text-destructive'
          : 'text-foreground',
        PLUGIN_ENTER_MOTION_CLASS,
      )}
    >
      <div class="flex min-w-0 items-start gap-2">
        <Dynamic component={statusIcon()} class={cn(
          'mt-0.5 h-4 w-4 shrink-0',
          active()
            && props.projection.observation !== 'refresh_failed'
            && 'animate-spin motion-reduce:animate-none',
        )} />
        <div class="min-w-0 flex-1">
          <p class={cn('text-xs font-semibold leading-5', props.compact && 'line-clamp-2')}>{label()}</p>
        </div>
      </div>
      <AppInstallSteps
        projection={props.projection}
        action={recovery()}
        actionLabel={props.projection.observation === 'refresh_failed'
          ? i18n.t('uiCopy.app.installOperation.retryRefresh')
            : recovery() === 'review_again'
              ? i18n.t('uiCopy.app.installOperation.reviewAgain')
              : i18n.t('common.actions.retry')}
        onRetry={props.onRetry}
        onReviewAgain={props.onReviewAgain}
      />
    </section>
  );
}

export function AppInstallSummary(props: {
  projection: AppInstallExecutionProjection;
  announce?: boolean;
  onOpenDetails: (target: HTMLButtonElement) => void;
  onRetry?: () => void;
  onReviewAgain?: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const execution = () => props.projection.execution;
  const failed = () => Boolean(props.projection.failure)
    || (props.projection.receipt?.mutation_outcome !== 'committed'
      && ['failed', 'canceled', 'orphaned'].includes(execution()?.status ?? ''))
    || props.projection.observation === 'refresh_failed'
   ;
  const active = () => !failed()
    && (props.projection.observation === 'finalizing'
      || props.projection.observation === 'reconnecting'
      || execution()?.status !== 'completed');
  const progress = () => latestProgress(props.projection);
  const label = () => installStatusLabel(props.projection, i18n, progress());
  const states = () => stageStates(props.projection);
  const position = () => {
    const current = states().findIndex((stage) => stage.status === 'running' || stage.status === 'failed');
    if (current >= 0) return current + 1;
    return states().filter((stage) => stage.status === 'completed').length;
  };
  const completedStages = () => states().filter((stage) => stage.status === 'completed').length;
  const bytes = () => {
    const value = progress();
    if (!active() || props.projection.observation !== 'watching' || value?.stage !== 'download'
      || value.status !== 'running' || value.completed === undefined || value.total === undefined
      || !Number.isFinite(value.completed) || !Number.isFinite(value.total) || value.total <= 0) return undefined;
    return { completed: Math.min(value.total, Math.max(0, value.completed)), total: value.total };
  };
  const progressLabel = () => bytes()
    ? new Intl.NumberFormat(i18n.locale(), { style: 'percent', maximumFractionDigits: 0 }).format(bytes()!.completed / bytes()!.total)
    : position() > 0 ? `${position()} / ${INSTALL_STAGES.length}` : '';
  const recovery = () => props.projection.failure?.recovery ?? 'none';
  const actionVisible = () => (recovery() === 'refresh_inventory' && props.onRetry) || (recovery() === 'review_again' && props.onReviewAgain);
  const actionLabel = () => props.projection.observation === 'refresh_failed'
    ? i18n.t('uiCopy.app.installOperation.retryRefresh')
      : recovery() === 'review_again'
        ? i18n.t('uiCopy.app.installOperation.reviewAgain')
          : i18n.t('common.actions.retry');
  const runAction = () => {
    if (recovery() === 'review_again') props.onReviewAgain?.();
    else props.onRetry?.();
  };
  const statusIcon = () => failed() ? AlertTriangle : active() ? RefreshIcon : CheckCircle;
  return (
    <section
      data-app-install-execution={props.announce === false ? undefined : props.projection.appInstanceID}
      data-app-install-summary
      role={props.announce === false ? undefined : failed() ? 'alert' : 'status'}
      aria-live={props.announce === false ? 'off' : failed() ? 'assertive' : 'polite'}
      aria-busy={active()}
      class={cn(
        'flex h-9 min-w-0 flex-1 items-center gap-1',
        failed() ? 'text-destructive' : 'text-foreground',
      )}
    >
      <button
        type="button"
        data-app-center-install-summary
        class="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`${label()}: ${i18n.t('uiCopy.app.viewDetails')}`}
        title={label()}
        onClick={(event) => props.onOpenDetails(event.currentTarget)}
      >
        <Dynamic component={statusIcon()} class={cn('h-3.5 w-3.5 shrink-0', active() && 'animate-spin motion-reduce:animate-none')} />
        <span class="min-w-0 flex-1">
          <span class="flex min-w-0 items-center justify-between gap-2">
            <span class="min-w-0 truncate text-xs font-medium leading-5">{label()}</span>
            <Show when={!failed()}><span class="shrink-0 text-[11px] tabular-nums text-muted-foreground">{progressLabel()}</span></Show>
          </span>
          <span
            role="progressbar"
            data-app-install-progress
            class="mt-1 flex h-1 gap-1 overflow-hidden rounded-full"
            aria-label={bytes() ? i18n.t('uiCopy.app.installOperation.stage.download') : i18n.t('uiCopy.app.installOperation.progressLabel')}
            aria-valuemin="0"
            aria-valuemax={bytes()?.total ?? INSTALL_STAGES.length}
            aria-valuenow={bytes()?.completed ?? (position() > 0 ? completedStages() : undefined)}
            aria-valuetext={`${label()} ${progressLabel()}`}
            title={bytes() ? `${formatBytes(bytes()!.completed, i18n.locale())} / ${formatBytes(bytes()!.total, i18n.locale())}` : label()}
          >
            <Show when={bytes()} fallback={(
              <For each={states()}>{(stage) => <span class={cn(
                'h-full min-w-0 flex-1 rounded-full bg-muted',
                stage.status === 'completed' && 'bg-[var(--redeven-status-success-foreground)]',
                stage.status === 'running' && !failed() && 'animate-pulse bg-[var(--redeven-status-info-foreground)] motion-reduce:animate-none',
                stage.status === 'failed' && 'bg-destructive',
              )} />}</For>
            )}>
              {(value) => <span class="h-full w-full bg-muted"><span class="block h-full bg-[var(--redeven-status-info-foreground)]" style={{ width: `${value().completed / value().total * 100}%` }} /></span>}
            </Show>
          </span>
        </span>
      </button>
        <Show when={props.announce !== false && actionVisible()}>
          <button
            type="button"
            data-app-install-retry={recovery() !== 'review_again' ? '' : undefined}
            data-app-install-review-again={recovery() === 'review_again' ? '' : undefined}
            aria-label={actionLabel()}
            title={actionLabel()}
            class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={runAction}
          >
            <RefreshIcon class="h-4 w-4" />
          </button>
        </Show>
    </section>
  );
}

function latestProgress(projection: AppInstallExecutionProjection): InstallProgress | undefined {
  return projection.progress.at(-1);
}

function installStatusLabel(
  projection: AppInstallExecutionProjection,
  i18n: I18nHelpers,
  progress?: InstallProgress,
): string {
  if (projection.observation === 'starting') return i18n.t('uiCopy.app.installOperation.starting');
  if (projection.observation === 'reconnecting') return i18n.t('uiCopy.app.installOperation.reconnecting');
  if (projection.observation === 'finalizing') return i18n.t('uiCopy.app.installOperation.finalizing');
  if (projection.observation === 'refresh_failed') return i18n.t('uiCopy.app.installOperation.refreshFailed');
  const execution = projection.execution;
  if (!execution) {
    return projection.failure
      ? installFailureLabel(projection.failure.code, i18n)
      : i18n.t('uiCopy.app.installOperation.starting');
  }
  if (projection.receipt?.mutation_outcome === 'committed') return i18n.t('uiCopy.app.installOperation.complete');
  if (execution.status === 'failed' || execution.status === 'canceled' || execution.status === 'orphaned') {
    return installFailureLabel(execution.failure_code ?? 'PLUGIN_INTERNAL_FAILURE', i18n);
  }
  if (execution.status === 'completed') return i18n.t('uiCopy.app.installOperation.complete');
  if (!progress) return i18n.t('uiCopy.app.installOperation.starting');
  return i18n.t(`uiCopy.app.installOperation.stage.${progress.stage}`);
}

export function AppInstallSteps(props: {
  projection?: AppInstallExecutionProjection;
  action?: NonNullable<AppInstallExecutionProjection['failure']>['recovery'];
  actionLabel?: string;
  onRetry?: () => void;
  onReviewAgain?: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const states = () => stageStates(props.projection);
  const current = () => states().findIndex((stage) => stage.status === 'running' || stage.status === 'failed');
  const position = () => {
    const activeIndex = current();
    if (activeIndex >= 0) return activeIndex + 1;
    return states().filter((stage) => stage.status === 'completed').length;
  };
  const byteProgress = () => {
    const stage = states().find((candidate) => candidate.status === 'running' && candidate.stage === 'download');
    if (!stage || stage.completed === undefined || stage.total === undefined || stage.total <= 0) return undefined;
    return { completed: stage.completed, total: stage.total };
  };
  return (
    <section class="mt-3 space-y-3" data-app-install-steps aria-label={i18n.t('uiCopy.app.installOperation.progressLabel')}>
      <div class="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
        <span>{i18n.t('uiCopy.app.installOperation.progressLabel')}</span>
        <span>{position()} / {INSTALL_STAGES.length}</span>
      </div>
      <div role="progressbar" data-app-install-progress class="relative h-1.5 overflow-hidden rounded-full bg-[var(--redeven-running)]/15" aria-valuemin="0" aria-valuemax={INSTALL_STAGES.length} aria-valuenow={position()}>
        <span class="absolute inset-y-0 left-0 rounded-full bg-[var(--redeven-running)] transition-[width] duration-200" style={{ width: `${position() / INSTALL_STAGES.length * 100}%` }} />
      </div>
      <ol class="space-y-2">
        <For each={states()}>{(stage) => (
          <li class="grid min-h-6 min-w-0 grid-cols-[16px_minmax(0,1fr)] items-center gap-x-2 text-xs" data-app-install-stage={stage.stage} data-app-install-stage-status={stage.status}>
            <Show when={stage.status === 'completed'} fallback={(
              <Show when={stage.status === 'failed'} fallback={(
                <Show when={stage.status === 'running'} fallback={<span class="w-4 text-center text-muted-foreground" aria-hidden="true">○</span>}>
                  <RefreshIcon class="h-4 w-4 animate-spin text-[var(--redeven-running)] motion-reduce:animate-none" />
                </Show>
              )}>
                <AlertTriangle class="h-4 w-4 text-destructive" />
              </Show>
            )}><CheckCircle class="h-4 w-4 text-success" /></Show>
            <span class={cn('min-w-0 break-words', stage.status === 'pending' && 'text-muted-foreground', stage.status === 'completed' && 'text-foreground', stage.status === 'running' && 'font-semibold text-foreground', stage.status === 'failed' && 'font-semibold text-destructive')}>
              {i18n.t(`uiCopy.app.installOperation.stage.${stage.stage}`)}
            </span>
            <Show when={stage.stage === 'download' && stage.status === 'running' && byteProgress()}>
              {(value) => <span class="col-start-2 min-w-0 break-words text-[11px] text-muted-foreground">{formatBytes(value().completed, i18n.locale())} / {formatBytes(value().total, i18n.locale())}</span>}
            </Show>
          </li>
        )}</For>
      </ol>
      <Show when={props.action === 'refresh_inventory' && props.onRetry}>
        <button
          type="button"
          data-app-install-retry
          class={cn(
            'min-h-9 cursor-pointer rounded-md border border-current px-3 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            PLUGIN_PRESS_MOTION_CLASS,
          )}
          onClick={() => props.onRetry?.()}
        >
          {props.actionLabel ?? i18n.t('common.actions.retry')}
        </button>
      </Show>
      <Show when={props.action === 'review_again' && props.onReviewAgain}>
        <button
          type="button"
          data-app-install-review-again
          class={cn(
            'min-h-9 cursor-pointer rounded-md border border-current px-3 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            PLUGIN_PRESS_MOTION_CLASS,
          )}
          onClick={() => props.onReviewAgain?.()}
        >
          {props.actionLabel ?? i18n.t('uiCopy.app.installOperation.reviewAgain')}
        </button>
      </Show>

    </section>
  );
}

function stageStates(projection?: AppInstallExecutionProjection): Array<InstallProgress> {
  const states = new Map<InstallStage, InstallProgress>(INSTALL_STAGES.map((stage) => [stage, { stage, status: 'pending' }]));
  if (!projection) {
    states.set('download', { stage: 'download', status: 'running' });
    return INSTALL_STAGES.map((stage) => states.get(stage)!);
  }
  for (const progress of projection.progress) states.set(progress.stage, progress);
  // The platform emits the current stage as a stable event stream. A stage
  // transition implicitly completes every earlier stage, even when the
  // persistence update that records that transition is the only event that
  // survives a reconnect.
  const currentIndex = [...states.values()].reduce((index, stage, candidateIndex) => (
    stage.status === 'running' || stage.status === 'failed' ? candidateIndex : index
  ), -1);
  if (currentIndex > 0) {
    for (let index = 0; index < currentIndex; index += 1) {
      const stage = INSTALL_STAGES[index]!;
      if (states.get(stage)?.status !== 'failed') states.set(stage, { stage, status: 'completed' });
    }
  }
  if (projection.receipt?.mutation_outcome === 'committed' || projection.execution?.status === 'completed') {
    for (const stage of INSTALL_STAGES) states.set(stage, { stage, status: 'completed' });
  }
  if (projection.receipt?.mutation_outcome !== 'committed' && projection.execution?.status === 'failed' && ![...states.values()].some((stage) => stage.status === 'failed')) {
    const failureStage = projection.failure?.stage;
    if (failureStage) {
      states.set(failureStage, { stage: failureStage, status: 'failed' });
    } else {
      for (const stage of INSTALL_STAGES) {
        if (states.get(stage)?.status === 'running') states.set(stage, { stage, status: 'pending' });
      }
    }
  }
  return INSTALL_STAGES.map((stage) => states.get(stage)!);
}

export function packageCheckFailureLabel(code: string | undefined, i18n: I18nHelpers, retryAt?: Date): string {
  if (code === 'PLUGIN_NETWORK_TARGET_DENIED' || code === 'PLUGIN_ORIGIN_DENIED' || code === 'PLUGIN_DISABLED_BY_POLICY') {
    return i18n.t('uiCopy.app.external.inspectPolicyRecovery');
  }
  if (!code || appFailureCategory(code) === 'internal') return i18n.t('uiCopy.app.installOperation.failure.checkFailed');
  return installFailureLabel(code, i18n, retryAt);
}

function installFailureLabel(code: string, i18n: I18nHelpers, retryAt?: Date): string {
  switch (appFailureCategory(code)) {
    case 'github_rate_limited': {
      if (!retryAt) return i18n.t('uiCopy.app.installOperation.failure.githubRateLimited');
      const time = i18n.formatDateTime(retryAt, {
        ...(retryAt.toDateString() === new Date().toDateString() ? {} : { month: 'short', day: 'numeric' }),
        hour: 'numeric', minute: '2-digit', second: '2-digit',
      });
      return i18n.t('uiCopy.app.installOperation.failure.githubRetryAt', { time });
    }
    case 'source_invalid': return i18n.t('uiCopy.app.installOperation.failure.sourceInvalid');
    case 'network': return i18n.t('uiCopy.app.installOperation.failure.network');
    case 'timeout': return i18n.t('uiCopy.app.installOperation.failure.timeout');
    case 'asset_missing': return i18n.t('uiCopy.app.installOperation.failure.assetMissing');
    case 'asset_integrity': return i18n.t('uiCopy.app.installOperation.failure.assetIntegrity');
    case 'interrupted': return i18n.t('uiCopy.app.installOperation.failure.interrupted');
    case 'state_conflict': return i18n.t('uiCopy.app.installOperation.failure.stateConflict');
    case 'retained_data_incompatible': return i18n.t('uiCopy.app.installOperation.failure.retainedDataIncompatible');
    case 'denied': return i18n.t('uiCopy.app.installOperation.failure.denied');
    case 'manifest_invalid': return i18n.t('uiCopy.app.installOperation.failure.manifestInvalid');
    case 'package_invalid': return i18n.t('uiCopy.app.installOperation.failure.packageInvalid');
    case 'package_too_large': return i18n.t('uiCopy.app.installOperation.failure.packageTooLarge');
    case 'package_path_forbidden': return i18n.t('uiCopy.app.installOperation.failure.packagePathForbidden');
    case 'runtime_unavailable': return i18n.t('uiCopy.app.installOperation.failure.runtimeUnavailable');
    case 'runtime_incompatible': return i18n.t('uiCopy.app.installOperation.failure.runtimeVersionMismatch');
    case 'platform_unavailable': return i18n.t('uiCopy.app.installOperation.failure.platformUnavailable');
    case 'contract_mismatch': return i18n.t('uiCopy.app.installOperation.failure.contractMismatch');
    case 'internal':
    default: return i18n.t('uiCopy.app.installOperation.failure.internal');
  }
}

export function DownloadStatus(props: { progress: AppDownloadProgress }): JSX.Element {
  const i18n = useI18n();
  const label = () => {
    switch (props.progress.stage) {
      case 'connecting': return i18n.t(props.progress.received > 0 ? 'shell.status.reconnecting' : 'shell.status.connectingEllipsis');
      case 'failed': return i18n.t('common.actions.retry');
      case 'review': return i18n.t('uiCopy.app.external.inspect');
      case 'installing': return i18n.t('uiCopy.app.external.committing');
      case 'verifying': return i18n.t('uiCopy.app.installOperation.stageStatus.verify');
      default: return i18n.t('uiCopy.app.installOperation.stageStatus.download');
    }
  };
  const transferring = () => props.progress.stage === 'downloading' || props.progress.stage === 'connecting';
  const fraction = () => props.progress.total ? Math.min(1, Math.max(0, props.progress.received / props.progress.total)) : undefined;
  return <div data-app-transfer-status class="min-w-0 space-y-1.5 text-xs tabular-nums">
    <div class="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
      <span aria-live="polite">{label()}</span>
      <Show when={transferring() && (props.progress.received > 0 || props.progress.total)}>
        <span class="text-muted-foreground">{formatBytes(props.progress.received, i18n.locale())}<Show when={props.progress.total}>{(total) => <> / {formatBytes(total(), i18n.locale())} · {new Intl.NumberFormat(i18n.locale(), { style: 'percent' }).format(fraction() ?? 0)}</>}</Show></span>
      </Show>
    </div>
    <Show when={transferring()}>
      <progress aria-label={label()} max={1} ref={meter => createRenderEffect(() => {
        const value = fraction();
        if (value === undefined) meter.removeAttribute('value');
        else meter.value = value;
      })}
        class="block h-1 w-full overflow-hidden rounded-full accent-[var(--redeven-running)] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[var(--redeven-running)] motion-safe:[&::-webkit-progress-value]:transition-[width] motion-safe:[&::-webkit-progress-value]:duration-300 motion-safe:[&::-webkit-progress-value]:ease-out" />
    </Show>
  </div>;
}

export function formatBytes(value: number, locale: string): string {
  const bounded = Number.isFinite(value) ? Math.max(0, value) : 0;
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let amount = bounded;
  let unit: typeof units[number] = 'byte';
  for (const candidate of units) {
    unit = candidate;
    if (amount < 1024 || candidate === 'gigabyte') break;
    amount /= 1024;
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: amount >= 10 || unit === 'byte' ? 0 : 1,
  }).format(amount);
}
