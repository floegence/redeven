import { Button, FeedbackIndicator, type FeedbackIndicatorEntry } from '@floegence/floe-webapp-core/ui';
import { createMemo, type JSX } from 'solid-js';
import type { DesktopI18n } from '../shared/i18n';

/** Project current Desktop session facts into Floe's reserved action-row slot. */
export function DesktopTargetFeedback(props: {
  i18n: DesktopI18n;
  unavailable?: boolean;
  warning?: string;
  error?: string | null;
  info?: string;
  onRevalidate?: () => void;
  disabled?: boolean;
  errorActions?: JSX.Element;
  entries?: readonly FeedbackIndicatorEntry[];
  restoreFocus: () => HTMLElement | undefined;
}) {
  const entries = createMemo(() => {
    const result: FeedbackIndicatorEntry[] = [];
    const warning = props.warning || (props.unavailable ? props.i18n.t('interactionContinuity.unavailable') : '');
    if (warning) result.push({ id: 'target', severity: 'warning', summary: warning,
      actions: props.onRevalidate && <Button size="sm" variant="outline" disabled={props.disabled}
        onClick={() => { if (!props.disabled) props.onRevalidate?.(); }}>{props.i18n.t('interactionContinuity.revalidate')}</Button> });
    if (props.error && props.error !== warning) result.push({ id: 'operation', severity: 'error', summary: props.error, actions: props.errorActions });
    if (props.info) result.push({ id: 'status', severity: 'info', summary: props.info });
    return [...result, ...(props.entries ?? [])];
  });
  return <FeedbackIndicator entries={entries()} label={props.i18n.t('toast.notice')}
    closeLabel={props.i18n.t('common.close')} restoreFocus={props.restoreFocus} />;
}
