import { Button, type FeedbackIndicatorEntry } from '@floegence/floe-webapp-core/ui';
import type { DesktopI18n } from '../shared/i18n';
import { DesktopTargetFeedback } from './DesktopTargetFeedback';

/** Keep review attached to the original operation even when another notice arrives. */
export function GatewayOperationFeedback(props: {
  i18n: DesktopI18n; accessChanged: boolean; error: string; operationID: string;
  reviewDisabled: boolean; onReview: () => void; restoreFocus: () => HTMLElement | undefined;
  entries?: readonly FeedbackIndicatorEntry[];
}) {
  const unknown = () => props.operationID ? props.i18n.t('gatewayMembers.operationUnknown', { id: props.operationID }) : '';
  return <DesktopTargetFeedback i18n={props.i18n} restoreFocus={props.restoreFocus}
    warning={props.accessChanged ? props.i18n.t('gatewayWorkspace.accessChanged') : undefined}
    error={props.error !== unknown() ? props.error : undefined}
    entries={[
      ...(unknown() ? [{ id: 'review', severity: 'warning' as const, summary: unknown(), actions:
        <Button size="sm" variant="outline" disabled={props.reviewDisabled} onClick={props.onReview}>{props.i18n.t('gatewayMembers.operationReviewed')}</Button> }] : []),
      ...(props.entries ?? []),
    ]} />;
}
