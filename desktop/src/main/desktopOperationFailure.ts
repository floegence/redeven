import type {
  DesktopFailureCode,
  DesktopFailureDiagnostic,
  DesktopFailureSeverity,
  DesktopOperationFailurePresentation,
} from '../shared/desktopOperationFailure';
import type { DesktopTranslationKey } from '../shared/i18n';
import type { DesktopRuntimeLifecycleStepID } from '../shared/desktopRuntimeLifecycleProgress';
import { DesktopSSHTransportAuthenticationError } from './sshTransportManager';
import type { RuntimeProbeResult } from './runtimeState';
import type { StartupReport } from './startup';

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

export class DesktopOperationFailureError extends Error {
  readonly presentation: DesktopOperationFailurePresentation;
  readonly runtime_lifecycle_step_id?: DesktopRuntimeLifecycleStepID;

  constructor(presentation: DesktopOperationFailurePresentation, options: Readonly<{
    cause?: unknown;
    runtimeLifecycleStepID?: DesktopRuntimeLifecycleStepID;
  }> = {}) {
    super(presentation.summary);
    this.name = 'DesktopOperationFailureError';
    this.presentation = presentation;
    this.cause = options.cause;
    this.runtime_lifecycle_step_id = options.runtimeLifecycleStepID;
  }
}

export function isDesktopOperationFailureError(error: unknown): error is DesktopOperationFailureError {
  return error instanceof DesktopOperationFailureError;
}

export function desktopOperationFailurePresentation(
  input: Readonly<{
    code?: DesktopFailureCode;
    severity?: DesktopFailureSeverity;
    title: string;
    titleKey?: DesktopTranslationKey;
    summary: string;
    summaryKey?: DesktopTranslationKey;
    detail?: string;
    detailKey?: DesktopTranslationKey;
    recoveryHint?: string;
    recoveryHintKey?: DesktopTranslationKey;
    targetLabel?: string;
    diagnostics?: readonly DesktopFailureDiagnostic[];
  }>,
): DesktopOperationFailurePresentation {
  const title = compact(input.title) || 'Operation failed';
  const summary = compact(input.summary) || 'Desktop could not complete this operation.';
  const diagnostics = (input.diagnostics ?? []).filter((item) => compact(item.text) !== '');
  return {
    code: input.code ?? 'operation_failed',
    severity: input.severity ?? 'error',
    title,
    ...(input.titleKey ? { title_key: input.titleKey } : {}),
    summary,
    ...(input.summaryKey ? { summary_key: input.summaryKey } : {}),
    ...(compact(input.detail) ? { detail: compact(input.detail) } : {}),
    ...(input.detailKey ? { detail_key: input.detailKey } : {}),
    ...(compact(input.recoveryHint) ? { recovery_hint: compact(input.recoveryHint) } : {}),
    ...(input.recoveryHintKey ? { recovery_hint_key: input.recoveryHintKey } : {}),
    ...(compact(input.targetLabel) ? { target_label: compact(input.targetLabel) } : {}),
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
  };
}

export function runtimeStateIncompatibleFailure(
  input: Readonly<{
    message: string;
    targetLabel?: string;
    diagnostics?: readonly DesktopFailureDiagnostic[];
  }>,
): DesktopOperationFailurePresentation {
  return desktopOperationFailurePresentation({
    code: 'reinstall_required',
    title: 'Reinstall requires attention',
    titleKey: 'confirm.reinstallFailedTitle',
    summary: 'This environment has incompatible state. Reinstall is the only safe recovery.',
    summaryKey: 'confirm.reinstallRequiredDescription',
    detail: input.message,
    targetLabel: input.targetLabel,
    diagnostics: input.diagnostics,
  });
}

export function runtimeAccessVerificationFailure(
  targetLabel: string,
  result: RuntimeProbeResult<StartupReport>,
): DesktopOperationFailurePresentation {
  const service = result.ok ? result.value.runtime_service : undefined;
  return desktopOperationFailurePresentation({
    code: 'runtime_access_verification_failed',
    title: 'Runtime access verification failed',
    titleKey: 'progress.runtimeAccessVerificationFailedTitle',
    summary: `Desktop could not verify the bridge and Local UI on "${targetLabel}".`,
    summaryKey: 'progress.runtimeAccessVerificationFailedSummary',
    targetLabel,
    diagnostics: [{
      channel: 'runtime_access_probe',
      label: 'Runtime access probe',
      text: JSON.stringify(result.ok ? {
        stage: 'runtime_readiness',
        runtime_version: service?.runtime_version,
        runtime_commit: service?.runtime_commit,
        compatibility: service?.compatibility,
        open_readiness: service?.open_readiness ?? null,
      } : result.failure, null, 2),
    }],
  });
}

export function diagnosticsFromRecentLogs(
  logs: Record<string, unknown>,
  labels: Record<string, string> = {},
): readonly DesktopFailureDiagnostic[] {
  return Object.entries(logs)
    .map(([channel, value]) => ({
      channel,
      label: compact(labels[channel]) || channel,
      text: compact(value),
    }))
    .filter((item) => item.text !== '');
}

export function operationFailureFromUnknown(
  error: unknown,
  fallback: DesktopOperationFailurePresentation,
): DesktopOperationFailurePresentation {
  if (isDesktopOperationFailureError(error)) {
    return error.presentation;
  }
  if (error instanceof DesktopSSHTransportAuthenticationError) {
    return desktopOperationFailurePresentation({
      code: 'ssh_authentication_failed',
      title: 'SSH Authentication Failed',
      titleKey: 'progress.sshAuthenticationFailedTitle',
      summary: `SSH login credentials were rejected by "${fallback.target_label ?? 'Runtime'}".`,
      summaryKey: 'progress.sshAuthenticationFailedSummary',
      recoveryHint: 'Edit this environment to check the SSH username and password or key, then retry.',
      recoveryHintKey: 'progress.sshAuthenticationFailedRecoveryHint',
      targetLabel: fallback.target_label,
      diagnostics: fallback.diagnostics ?? [{ channel: 'ssh_stderr', label: 'SSH stderr', text: error.stderr }],
    });
  }
  const message = error instanceof Error ? compact(error.message) : compact(error);
  if (message === '') {
    return fallback;
  }
  return {
    ...fallback,
    summary: message,
  };
}

// IMPORTANT: Recent runtime logs are diagnostics. Do not concatenate them into
// Error.message for launcher/UI paths; pass them through diagnostics.
