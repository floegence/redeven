import { Dynamic } from 'solid-js/web';
import { FeedbackIndicator, Button } from '@floegence/floe-webapp-core/ui';
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, onMount, type JSX } from 'solid-js';
import { AlertCircle, Check, Copy, Eye, Globe, Pencil, Shield, Terminal } from '@floegence/floe-webapp-core/icons';
import { FlowerAccessHint } from './FlowerAccessHint';
import type { FlowerApprovalAction } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import type { FlowerApprovalPresentation } from './flowerApprovalPresentation';
import { FlowerShellCommandHighlight } from './shellCommandHighlight';

export function FlowerApprovalDecisionActions(props: Readonly<{
  label: string;
  rejectLabel: string;
  approveLabel: string;
  rejectAriaLabel: string;
  approveAriaLabel: string;
  describedBy?: string;
  disabled: boolean;
  submitting?: boolean;
  onReject: () => void;
  onApprove: () => void;
}>) {
  return <div class="flower-approval-decision-group" role="group" aria-label={props.label} data-flower-approval-decision-group="true">
    <Button variant="outline" size="sm" class="flower-composer-approval-decision flower-approval-decision-reject rounded-full"
      disabled={props.disabled} aria-label={props.rejectAriaLabel} aria-describedby={props.describedBy || undefined} onClick={props.onReject}>
      <span class="min-w-0 truncate" title={props.rejectLabel}>{props.rejectLabel}</span>
    </Button>
    <Button variant="primary" size="sm" class="flower-composer-approval-decision flower-approval-decision-approve rounded-full"
      disabled={props.disabled} loading={props.submitting} aria-label={props.approveAriaLabel} aria-describedby={props.describedBy || undefined} onClick={props.onApprove}>
      <span class="min-w-0 truncate" title={props.approveLabel}>{props.approveLabel}</span>
    </Button>
  </div>;
}

type ApprovalContent = Readonly<{ id: string; presentation: FlowerApprovalPresentation }>;

export function FlowerApprovalLabel(props: ApprovalContent) {
  const title = () => <strong id={`${props.id}-title`} class="flower-approval-operation-label">{props.presentation.operationLabel}</strong>;
  return <Show when={props.presentation.access} fallback={title()}>{access =>
    <FlowerAccessHint descriptionID={`${props.id}-scope`} text={access().explanation}>{title()}</FlowerAccessHint>
  }</Show>;
}

export function FlowerApprovalScope(props: ApprovalContent) {
  return <>
  <Show when={props.presentation.review}>{message => <p class="flower-approval-risk"><AlertCircle class="h-3.5 w-3.5" aria-hidden="true" /><span>{message()}</span></p>}</Show>
  <Show when={props.presentation.access} fallback={
    <Show when={props.presentation.risk}>{risk => <p class="flower-approval-risk">
      <AlertCircle class="h-3.5 w-3.5" aria-hidden="true" /><span>{risk()}</span>
    </p>}</Show>
  }>{access => <Show when={access().grants.length}>
    <div id={`${props.id}-grants`} class="flower-approval-scope-details">
      <For each={access().grants}>{grant => <div class="flower-approval-grant">
        <span>
          <Dynamic component={grant.kind === 'workspace_connect' ? Globe : grant.kind === 'workspace_write' ? Pencil : Eye} aria-hidden="true" />
          {grant.label}
        </span>
        <code dir="ltr">{grant.value}</code>
      </div>}</For>
    </div>
  </Show>}</Show></>;
}

export function approvalScopeIDs(id: string, presentation: FlowerApprovalPresentation): string {
  if (!presentation.access) return '';
  return presentation.access.grants.length ? `${id}-scope ${id}-grants` : `${id}-scope`;
}

/** One mounted row owns command expansion; runtime current views own decisions. */
export function FlowerApprovalRow(props: Readonly<{
  action: FlowerApprovalAction;
  presentation: FlowerApprovalPresentation;
  copy: FlowerSurfaceCopy['chat'];
  disabled: boolean;
  submitting: boolean;
  status: string;
  error: string;
  copied: boolean;
  subtaskLabel: string;
  controls?: () => JSX.Element;
  readingProps?: JSX.HTMLAttributes<HTMLDivElement>;
  onCopy: () => void;
  onDecide: (approved: boolean) => void;
}>) {
  const id = createUniqueId();
  const feedbackEntries = createMemo(() => props.error
    ? [{ id: 'approval', severity: 'error' as const, summary: props.error }]
    : []);
  const [expanded, setExpanded] = createSignal(false);
  const [truncated, setTruncated] = createSignal(false);
  let row: HTMLElement | undefined;
  let commandRef: HTMLPreElement | undefined;
  let measureFrame = 0;
  const measure = () => {
    if (!commandRef?.clientWidth) return;
    const style = getComputedStyle(commandRef);
    const fullHeight = commandRef.scrollHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    setTruncated(fullHeight > parseFloat(style.lineHeight) * 2 + 1);
  };
  const scheduleMeasure = () => {
    cancelAnimationFrame(measureFrame);
    measureFrame = requestAnimationFrame(measure);
  };
  onMount(() => {
    const observer = new ResizeObserver(scheduleMeasure);
    if (commandRef) observer.observe(commandRef);
    const fonts = document.fonts;
    fonts?.addEventListener('loadingdone', scheduleMeasure);
    fonts?.addEventListener('loadingerror', scheduleMeasure);
    onCleanup(() => {
      fonts?.removeEventListener('loadingdone', scheduleMeasure);
      fonts?.removeEventListener('loadingerror', scheduleMeasure);
      observer.disconnect();
      cancelAnimationFrame(measureFrame);
    });
  });
  createEffect(on([() => props.presentation.command, expanded], scheduleMeasure));
  const icon = () => {
    switch (props.presentation.operationKind) {
      case 'terminal': return <Terminal class="h-4 w-4" />;
      case 'file': return <Pencil class="h-4 w-4" />;
      case 'network': return <Globe class="h-4 w-4" />;
      default: return <Shield class="h-4 w-4" />;
    }
  };
  return <section ref={row} class="flower-approval-queue-row" tabIndex={-1} aria-labelledby={`${id}-title`}
    data-access={props.presentation.access ? (props.presentation.access.host ? 'host' : 'workspace') : undefined}
    data-flower-composer-approval="true" data-flower-approval-action-id={props.action.action_id}
    data-flower-approval-origin={props.action.origin} data-flower-approval-surface-role={props.action.surface_role || 'primary_action'}
    data-flower-approval-submitting={props.submitting ? 'true' : undefined} aria-busy={props.submitting}>
    <div class="flower-approval-operation" data-flower-approval-operation-kind={props.presentation.operationKind} {...props.readingProps}>
      <Show when={!props.presentation.access}><span class="flower-approval-operation-icon" aria-hidden="true">{icon()}</span></Show>
      <FlowerApprovalLabel id={id} presentation={props.presentation} />
    </div>
    <div class="flower-approval-actions" classList={{ 'flower-approval-queue-footer': Boolean(props.controls) }} data-flower-approval-actions-row="true">
      <Show when={props.controls} keyed>{render => render()}</Show>
      <FeedbackIndicator label={props.presentation.operationLabel} closeLabel={props.copy.feedbackClose} restoreFocus={() => row} entries={feedbackEntries()} />
      <FlowerApprovalDecisionActions label={props.presentation.operationLabel} rejectLabel={props.copy.toolApprovalReject}
        approveLabel={props.presentation.access?.approve ?? props.copy.toolApprovalApprove} rejectAriaLabel={props.copy.toolApprovalRejectAction(props.presentation.operationLabel, props.subtaskLabel)}
        approveAriaLabel={props.presentation.access?.approve ? `${props.presentation.access.approve} · ${props.presentation.operationLabel}${props.subtaskLabel}` : props.copy.toolApprovalApproveAction(props.presentation.operationLabel, props.subtaskLabel)}
        disabled={props.disabled} submitting={props.submitting} describedBy={[approvalScopeIDs(id, props.presentation), props.status ? `${id}-status` : '', props.error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}
        onReject={() => props.onDecide(false)} onApprove={() => props.onDecide(true)} />
    </div>
    <div class="flower-approval-body" {...props.readingProps}>
      <Show when={props.presentation.targets.length}>
        <div class="flower-approval-targets"><For each={props.presentation.targets}>{target => <span class="flower-approval-target">{target}</span>}</For></div>
      </Show>
      <Show when={props.presentation.command}>{command => <div class="flower-approval-command" data-expanded={expanded()}>
        <pre tabIndex={-1} id={`${id}-command`} ref={commandRef} class="flower-approval-command-text"><FlowerShellCommandHighlight command={command()} /></pre>
        <div class="flower-approval-command-tools">
          <Show when={expanded() || truncated()}>
            <button type="button" class="flower-approval-command-toggle" aria-expanded={expanded()} aria-controls={`${id}-command`}
              onClick={() => setExpanded(value => !value)}>{expanded() ? props.copy.toolApprovalHideCommand : props.copy.toolApprovalExpandCommand}</button>
          </Show>
          <button type="button" class="flower-approval-copy-btn" data-copied={props.copied}
            aria-label={`${props.copy.toolApprovalCopyCommand}: ${props.presentation.operationLabel}`}
            title={props.copied ? props.copy.toolApprovalCopied : props.copy.toolApprovalCopyCommand} onClick={props.onCopy}>
            <Dynamic component={props.copied ? Check : Copy} class="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>}</Show>
      <span class="flower-visually-hidden" role="status">{props.copied ? props.copy.toolApprovalCopied : ''}</span>
      <FlowerApprovalScope id={id} presentation={props.presentation} />
      <Show when={props.presentation.description || props.presentation.details.length}>
        <div class="flower-approval-context">
          <Show when={props.presentation.description}>{description => <p class="flower-approval-operation-description">{description()}</p>}</Show>
          <For each={props.presentation.details}>{detail => <div class="flower-approval-target">{detail}</div>}</For>
        </div>
      </Show>
      <Show when={props.status}><p id={`${id}-status`} class="flower-approval-status" role="status">{props.status}</p></Show>
      <Show when={props.error}><p id={`${id}-error`} class="flower-visually-hidden">{props.error}</p></Show>
      <span class="flower-visually-hidden" role="status">{props.submitting ? props.copy.toolApprovalSubmitting : ''}</span>
    </div>
  </section>;
}
