import { Button, Input, Tabs } from '@floegence/floe-webapp-core/ui';
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack, type JSX } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { AlertTriangle, CheckCircle, Loader2 } from '@floegence/floe-webapp-core/icons';
import { pluginMutationOutcome } from '@floegence/redevplugin-ui';

import { useI18n } from '../i18n';
import { DownloadStatus, formatBytes, packageCheckFailureLabel } from './AppInstallStatus';
import { createPackageRetry, packageRequestFailure } from './appInstallFailure';
import { createInstallPermissionChoices, InstallPermissionChoices } from './InstallPermissionChoices';
import { ExternalPackageInspectionTerminalError } from './appApi';
import { Dialog } from '../primitives/EnvAppModal';
import { PLUGIN_PACKAGE_DIALOG_CLASS, PLUGIN_MOBILE_TOUCH_TARGET_CLASS } from './appPresentation';
import { AppIdentityHeader } from './AppPresentationPrimitives';
import {
  candidateTargetIsCurrent,
  createExternalUpdateCandidate,
  samePackageIdentity,
} from './appUpdateProjection';
import { InspectionEvidence } from './ExternalAppInstallDialog';
import { displaySourceURL, validPackageSource } from './appPackageSource';
import { securityDeclarations } from './externalAppSecurityProjection';
import type {
  ExternalAppCommitResult,
  ExternalAppInspection,
  ExternalAppInspectionRequest,
  ExternalAppSourceKind,
  AppDownloadProgress,
  AppInventoryItem,
  AppUpdateCandidate,
} from './appTypes';
import './appReviewDialog.css';

type UpdateStage = 'source_required' | 'preview' | 'loading_review' | 'review' | 'committing' | 'reconciling' | 'complete';

export type AppUpdateReviewDialogProps = {
  open: boolean;
  item?: AppInventoryItem;
  canManage: boolean;
  onOpenChange: (open: boolean) => void;
  onPreview?: (instance: string, revision: number, signal: AbortSignal) => Promise<{ version?: string; size?: number }>;
  onInspect: (request: ExternalAppInspectionRequest, signal: AbortSignal, onProgress?: (progress: AppDownloadProgress) => void) => Promise<ExternalAppInspection>;
  onDismiss?: () => void;
  onProgress?: (progress?: AppDownloadProgress) => void;
  onCommitExternal: (inspection: ExternalAppInspection, signal: AbortSignal, permissions: readonly string[]) => Promise<ExternalAppCommitResult>;
  onRefresh: () => Promise<unknown> | unknown;
  onCommitted: () => void;
  onOpenSurface: () => void;
  onViewPermissions: () => void;
};

export function AppUpdateReviewDialog(props: AppUpdateReviewDialogProps): JSX.Element {
  const i18n = useI18n();
  const [stage, setStage] = createSignal<UpdateStage>('loading_review');
  const [candidate, setCandidate] = createSignal<AppUpdateCandidate>();
  const [preview, setPreview] = createSignal<{ version?: string; size?: number }>();
  const [progress, setProgress] = createSignal<AppDownloadProgress>();
  const report = (value?: AppDownloadProgress) => {
    setProgress(value);
    props.onProgress?.(value);
  };
  const [error, setError] = createSignal<string>();
  const retry = createPackageRetry();
  const showCheckError = (failure: ReturnType<typeof packageRequestFailure>) => {
    const retryAt = retry.schedule(failure);
    const code = failure?.errorCode;
    setError(code === 'PLUGIN_MANAGEMENT_REVISION_MISMATCH'
      ? i18n.t('uiCopy.app.updateReview.stale') : packageCheckFailureLabel(code, i18n, retryAt));
  };
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [refreshPending, setRefreshPending] = createSignal(false);
  const [confirmedRisk, setConfirmedRisk] = createSignal(false);
  const access = createInstallPermissionChoices();
  const [sourceKind, setSourceKind] = createSignal<ExternalAppSourceKind>('package_upload');
  const [url, setURL] = createSignal('');
  const [tag, setTag] = createSignal('');
  const [file, setFile] = createSignal<File>();
  const [allowSourceChange, setAllowSourceChange] = createSignal(false);
  const [sourceChangeRequired, setSourceChangeRequired] = createSignal(false);
  const resetSourceReview = () => {
    retry.clear();
    setSourceChangeRequired(false);
    setAllowSourceChange(false);
    setCandidate(undefined);
    setConfirmedRisk(false);
    setError(undefined);
    report(undefined);
  };
  const canInspect = () => props.canManage && !retry.blocked() && (!sourceChangeRequired() || allowSourceChange())
    && validPackageSource(sourceKind(), url(), file());
  let operation: AbortController | undefined;
  let initializedInventoryKey: string | undefined;
  let initializedRevision: number | undefined;
  let completionReported = false;

  const closeBlocked = () => stage() === 'committing' || stage() === 'reconciling';
  const hasInstalledSource = () => props.item?.canCheckForUpdate === true;
  const reviewable = createMemo(() => {
    const current = candidate();
    return current?.kind === 'version_update' && current.reviewEvidence.inspection.execution_approval.state !== 'policy_blocked';
  });
  const needsRiskConfirmation = createMemo(() => {
    const current = candidate();
    if (!current || !reviewable()) return false;
    const inspection = current.reviewEvidence.inspection;
    if (!props.item?.externalPackage?.securitySummary) return true;
    const changes = securityDeclarations(inspection.security_summary, props.item?.externalPackage?.securitySummary);
    return changes.some((change) => change.change === 'added' || change.change === 'changed');
  });
  const canSubmit = createMemo(() => reviewable() && props.canManage && stage() === 'review'
    && (!needsRiskConfirmation() || confirmedRisk()));
  const completedInventoryItem = createMemo(() => {
    const current = candidate();
    const item = props.item;
    if (stage() !== 'complete' || !current || !item?.installedPackage) return undefined;
    return samePackageIdentity(item.installedPackage, current.target) ? item : undefined;
  });
  const completedLaunchTarget = createMemo(() => completedInventoryItem()?.defaultLaunchTarget);
  const previewSource = () => {
    const source = props.item?.externalPackage?.sourceProvenance;
    if (source?.kind === 'package_url') return source.source_origin + source.source_path;
    return source?.kind === 'github_repository' ? source.repository_url : i18n.t('uiCopy.app.external.packageFile');
  };

  const downloadInstalledSource = () => {
    const item = props.item;
    if (!props.canManage || retry.blocked() || (stage() !== 'review' && stage() !== 'preview')) return;
    if (hasInstalledSource() && item?.appInstanceID && item.managementRevision !== undefined) {
      void inspectRequest(item, { sourceKind: 'installed_source', appInstanceID: item.appInstanceID, expectedManagementRevision: item.managementRevision });
    }
  };

  async function previewInstalledSource(item: AppInventoryItem) {
    const { appInstanceID, managementRevision } = item;
    if (!appInstanceID || managementRevision === undefined) return;
    setPreview(undefined);
    setError(undefined);
    if (!props.onPreview) {
      setStage('preview');
      return;
    }
    operation?.abort('Update preview superseded');
    const controller = new AbortController();
    operation = controller;
    setStage('loading_review');
    try {
      const value = await props.onPreview(appInstanceID, managementRevision, controller.signal);
      if (!controller.signal.aborted) setPreview(value);
    } catch (caught) {
      if (!controller.signal.aborted) showCheckError(packageRequestFailure(caught));
    } finally {
      if (operation === controller) {
        operation = undefined;
        if (!controller.signal.aborted) setStage('preview');
      }
    }
  }

  function retryCheck() {
    if (!props.canManage || retry.blocked() || !props.item || !hasInstalledSource()) return;
    if (stage() === 'preview' && error()) void previewInstalledSource(props.item);
    else if (stage() === 'review' && !candidate()) downloadInstalledSource();
  }

  createEffect(() => {
    const item = props.item;
    if (!props.open || !item) {
      if (item && props.onDismiss) return;
      initializedInventoryKey = undefined;
      operation?.abort('Update review closed');
      retry.clear();
      return;
    }
    if (item.inventoryKey === initializedInventoryKey) {
      if (initializedRevision === item.managementRevision || untrack(() => closeBlocked() || stage() === 'complete' || (stage() === 'review' && candidate()))) return;
    }
    if (initializedInventoryKey) report(undefined);
    initializedInventoryKey = item.inventoryKey;
    initializedRevision = item.managementRevision;
    completionReported = false;
    operation?.abort('Update review target changed');
    retry.clear();
    setCandidate(undefined);
    setPreview(undefined);
    setError(undefined);
    setRefreshFailed(false);
    setConfirmedRisk(false);
    const provenance = item.externalPackage?.sourceProvenance;
    setSourceKind(hasInstalledSource() && provenance ? provenance.kind : 'package_upload');
    setURL(hasInstalledSource() && provenance?.kind === 'github_repository' ? provenance.repository_url : '');
    setTag('');
    setFile(undefined);
    setAllowSourceChange(false);
    setSourceChangeRequired(false);
    if (hasInstalledSource() && item.appInstanceID && item.managementRevision !== undefined) {
      void previewInstalledSource(item);
    } else setStage('source_required');
  });

  onCleanup(() => operation?.abort('Update review disposed'));

  async function inspectSource() {
    const item = props.item;
    if (!item || !canInspect()) return;
    const intent = { ...updateIntent(item), allow_source_change: allowSourceChange() };
    const request: ExternalAppInspectionRequest = sourceKind() === 'package_upload'
      ? { sourceKind: 'package_upload', file: file()!, intent }
      : sourceKind() === 'github_repository'
        ? { sourceKind: 'github_repository', url: url().trim(), tag: tag().trim() || undefined, appID: item.appID, intent }
        : { sourceKind: 'package_url', url: url().trim(), intent };
    await inspectRequest(item, request);
  }

  async function inspectRequest(
    item: AppInventoryItem,
    request: ExternalAppInspectionRequest,
  ) {
    const controller = new AbortController();
    operation?.abort('Update inspection superseded');
    operation = controller;
    setStage('loading_review');
    setError(undefined);
    const remote = request.sourceKind !== 'package_upload';
    if (remote) report({ stage: 'connecting', received: 0 });
    try {
      const inspection = remote
        ? await props.onInspect(request, controller.signal, value => { if (!controller.signal.aborted) report(value); })
        : await props.onInspect(request, controller.signal);
      if (controller.signal.aborted) return;
      const current = props.item;
      if (current?.inventoryKey !== item.inventoryKey || current.managementRevision !== item.managementRevision
        || inspection.intent.action !== 'update' || inspection.app_id !== current.appID
        || inspection.intent.plugin_instance_id !== current.appInstanceID
        || inspection.intent.expected_management_revision !== current.managementRevision) {
        if (remote) report({ stage: 'failed', received: progress()?.received ?? 0 });
        setError(i18n.t('uiCopy.app.updateReview.stale'));
        setStage(request.sourceKind === 'installed_source' ? 'review' : 'source_required');
        return;
      }
      setCandidate(createExternalUpdateCandidate(item, inspection));
      access.review(inspection.grantable_permissions ?? [], true, item);
      setConfirmedRisk(false);
      setStage('review');
      if (remote) report({ stage: 'review', received: progress()?.received ?? 0 });
    } catch (caught) {
      if (!controller.signal.aborted) {
        if (remote) report({ stage: 'failed', received: progress()?.received ?? 0 });
        const failure = packageRequestFailure(caught);
        const consent = request.sourceKind !== 'installed_source' && !allowSourceChange()
          && failure?.errorCode === 'PLUGIN_CONFIRMATION_REQUIRED';
        setSourceChangeRequired(consent);
        setAllowSourceChange(false);
        if (!consent) showCheckError(failure);
        setStage(request.sourceKind === 'installed_source' ? 'review' : 'source_required');
      }
    } finally {
      if (operation === controller) operation = undefined;
    }
  }

  async function submit() {
    const current = candidate();
    if (!current || !canSubmit()) return;
    if (!candidateTargetIsCurrent(current, props.item)) {
      setError(i18n.t('uiCopy.app.updateReview.stale'));
      setCandidate(undefined);
      setConfirmedRisk(false);
      return;
    }
    const controller = new AbortController();
    operation = controller;
    setStage('committing');
    report(undefined);
    setError(undefined);
    try {
      await props.onCommitExternal(current.reviewEvidence.inspection, controller.signal, access.selected());
      if (controller.signal.aborted) return;
      setStage('reconciling');
      await refreshAfterCommit();
      if (!controller.signal.aborted) completeUpdate();
    } catch (caught) {
      if (controller.signal.aborted) return;
      const outcome = pluginMutationOutcome(caught);
      if (outcome === 'committed') {
        await refreshAfterCommit();
        if (!controller.signal.aborted) completeUpdate();
      } else if (caught instanceof ExternalPackageInspectionTerminalError) {
        setCandidate(undefined);
        setConfirmedRisk(false);
        setError(i18n.t('uiCopy.app.updateReview.stale'));
        setStage('review');
      } else if (outcome === 'not_committed') {
        setError(i18n.t('uiCopy.app.updateReview.failed'));
        setStage('review');
      } else {
        setError(i18n.t('uiCopy.app.updateReview.outcomeUnknown'));
        setStage('reconciling');
      }
    } finally {
      if (operation === controller) operation = undefined;
    }
  }

  async function refreshAfterCommit() {
    if (refreshPending()) return;
    setRefreshPending(true);
    try {
      await props.onRefresh();
      setRefreshFailed(false);
      setError(undefined);
    } catch {
      setRefreshFailed(true);
      setError(i18n.t('uiCopy.app.updateReview.refreshFailed'));
    } finally {
      setRefreshPending(false);
    }
    // A successful mutation response is authoritative. Refresh failure is shown
    // separately and must not turn a completed update into a failed update.
  }

  async function reconcile() {
    const current = candidate();
    if (!current || stage() !== 'reconciling' || operation) return;
    const controller = new AbortController();
    operation = controller;
    setError(undefined);
    try {
      setStage('committing');
      // The lifecycle API queries the same durable request before any submission.
      await props.onCommitExternal(current.reviewEvidence.inspection, controller.signal, access.selected());
      if (controller.signal.aborted) return;
      await refreshAfterCommit();
      if (!controller.signal.aborted) completeUpdate();
    } catch (caught) {
      if (controller.signal.aborted) return;
      if (caught instanceof ExternalPackageInspectionTerminalError) {
        setCandidate(undefined);
        setConfirmedRisk(false);
        setError(i18n.t('uiCopy.app.updateReview.stale'));
        setStage('review');
      } else {
        setError(i18n.t('uiCopy.app.updateReview.outcomeUnknown'));
        setStage('reconciling');
      }
    } finally {
      if (operation === controller) operation = undefined;
    }
  }

  function completeUpdate() {
    setStage('complete');
    if (completionReported) return;
    completionReported = true;
    props.onCommitted();
  }

  const cancel = () => {
    if (closeBlocked()) return;
    operation?.abort('Update review closed');
    retry.clear();
    report(undefined);
    props.onOpenChange(false);
  };
  const close = () => stage() === 'loading_review' && progress() && props.onDismiss ? props.onDismiss() : cancel();

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => { if (!open) close(); }}
      title={i18n.t('uiCopy.app.updateReview.title', { plugin: props.item?.displayName ?? '' })}
      class={cn(
        'redeven-plugin-update-dialog', PLUGIN_PACKAGE_DIALOG_CLASS,
        closeBlocked() && '[&>div:first-child>button]:hidden',
      )}
      footer={(
        <div data-app-update-footer class="flex w-full flex-col gap-3">
          <Show when={!props.canManage && stage() === 'review'}>
            <p class="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">{i18n.t('uiCopy.app.updateReview.readOnly')}</p>
          </Show>
          <Show when={needsRiskConfirmation() && stage() === 'review'}>
            <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-xs leading-5">
              <input type="checkbox" class="mt-1 h-4 w-4 shrink-0 accent-primary" checked={confirmedRisk()} onChange={(event) => setConfirmedRisk(event.currentTarget.checked)} />
              <span>{i18n.t('uiCopy.app.updateReview.riskConfirm')}</span>
            </label>
          </Show>
          <div class="flex flex-wrap justify-end gap-2">
            <Show when={!closeBlocked()}>
              <Button data-app-update-cancel type="button" variant="secondary" class={actionButtonClass} onClick={cancel}>
                {stage() === 'complete' ? i18n.t('uiCopy.app.updateReview.done') : i18n.t('common.actions.cancel')}
              </Button>
            </Show>
            <Show when={stage() === 'loading_review' && progress() && props.onDismiss}>
              <Button data-app-update-hide type="button" variant="primary" class={actionButtonClass} onClick={close}>{i18n.t('common.actions.close')}</Button>
            </Show>
            <Show when={stage() === 'source_required'}>
              <Button data-app-update-inspect type="button" variant="primary" class={actionButtonClass} disabled={!canInspect()} onClick={() => void inspectSource()}>
                {i18n.t(sourceKind() === 'package_upload' ? 'uiCopy.app.updateReview.reviewPackage' : 'uiCopy.app.installOperation.stage.download')}
              </Button>
            </Show>
            <Show when={stage() === 'preview' && !error() && props.canManage}>
              <Button type="button" data-app-update-download variant="primary" class={actionButtonClass} onClick={downloadInstalledSource}>{i18n.t('uiCopy.app.installOperation.stage.download')}</Button>
            </Show>
            <Show when={(stage() === 'review' || (stage() === 'preview' && error())) && props.canManage}>
              <Button type="button" variant="secondary" class={actionButtonClass} onClick={() => { resetSourceReview(); setFile(undefined); setStage('source_required'); }}>{i18n.t('uiCopy.app.external.source')}</Button>
            </Show>
            <Show when={props.canManage && hasInstalledSource() && ((stage() === 'preview' && error()) || (stage() === 'review' && !candidate()))}>
              <Button data-app-update-retry type="button" variant="primary" class={actionButtonClass} disabled={retry.blocked()} onClick={retryCheck}>
                {i18n.t('common.actions.retry')}
              </Button>
            </Show>
            <Show keyed when={stage() === 'review' && reviewable() ? candidate() : undefined}>
              {(current) => (
                <Button data-app-update-submit type="button" variant="primary" class={actionButtonClass} disabled={!canSubmit()} onClick={() => void submit()}>
                  {access.selected().length ? i18n.t('uiCopy.app.external.updateAndAllow') : submitLabel(current, i18n.t)}
                </Button>
              )}
            </Show>
            <Show when={stage() === 'reconciling' && error()}>
              <Button data-app-update-reconcile type="button" variant="primary" class={actionButtonClass} onClick={() => void reconcile()}>
                {i18n.t('uiCopy.app.updateReview.continueReconciliation')}
              </Button>
            </Show>
            <Show when={stage() === 'complete' && completedLaunchTarget()}>
              <Button data-app-update-open type="button" variant="primary" class={actionButtonClass} onClick={props.onOpenSurface}>
                {i18n.t('common.actions.open')}
              </Button>
            </Show>
            <Show when={stage() === 'complete' && refreshFailed()}>
              <Button data-app-update-refresh type="button" variant="primary" class={actionButtonClass} disabled={refreshPending()} onClick={() => void refreshAfterCommit()}>
                {i18n.t('uiCopy.app.refreshOfficial')}
              </Button>
            </Show>
            <Show when={stage() === 'complete' && completedInventoryItem() && !completedLaunchTarget()}>
              <Button data-app-update-view-permissions type="button" variant="primary" class={actionButtonClass} onClick={props.onViewPermissions}>
                {i18n.t('uiCopy.app.updateReview.viewPermissions')}
              </Button>
            </Show>
          </div>
        </div>
      )}
    >
      <div data-app-update-dialog data-app-update-stage={stage()} class="min-h-0 space-y-4 overflow-x-hidden">
        <Show when={props.item}>{(item) => <AppIdentityHeader item={item()} review version={
          <span class="flex flex-wrap items-center gap-2" aria-label={i18n.t('uiCopy.app.updateReview.versionChange')}>
            <span>v{candidate()?.installedVersion ?? item().version}</span>
            <Show when={candidate()?.targetVersion ?? item().officialCatalog?.latestVersion}>{(version) => <>
              <span aria-hidden="true">→</span><span class="font-medium text-foreground">v{version()}</span>
            </>}</Show>
          </span>
        } />}</Show>
        <Show when={error()}>
          {(message) => <div role="alert" class="flex gap-2 rounded-md border border-destructive px-3 py-2.5 text-[length:var(--floe-type-body)] text-destructive"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" /><span class="min-w-0 break-words">{message()}</span></div>}
        </Show>
        <Show when={stage() === 'loading_review' && progress()}>{(value) => <DownloadStatus progress={value()} />}</Show>
        <Show when={(stage() === 'loading_review' && !progress()) || stage() === 'committing' || stage() === 'reconciling'}>
          <div role="status" class="flex items-center gap-3 border-t pt-4 text-[length:var(--floe-type-body)] text-muted-foreground">
            <Loader2 class="h-5 w-5 animate-spin motion-reduce:animate-none" />
            <span>{stage() === 'loading_review' ? i18n.t('uiCopy.app.updateReview.loading') : stage() === 'committing' ? i18n.t('uiCopy.app.updateReview.committing') : i18n.t('uiCopy.app.updateReview.reconciling')}</span>
          </div>
        </Show>
        <Show when={stage() === 'source_required'}>
          <UpdateSourceForm kind={sourceKind()} url={url()} tag={tag()} onKind={kind => {
            if (kind === sourceKind()) return;
            resetSourceReview(); setSourceKind(kind); setFile(undefined); setURL(''); setTag('');
          }} onURL={value => { resetSourceReview(); setURL(value); }} onTag={value => { resetSourceReview(); setTag(value); }}
            onFile={value => { resetSourceReview(); setFile(value); }} />
          <Show when={sourceChangeRequired()}>
            <div class="space-y-2 rounded-md border p-3 text-sm">
              <div class="break-all text-muted-foreground">{previewSource()} → {sourceKind() === 'package_upload' ? file()?.name : displaySourceURL(url())}</div>
              <label class="flex items-start gap-2"><input type="checkbox" checked={allowSourceChange()} onChange={(event) => setAllowSourceChange(event.currentTarget.checked)} /><span>{i18n.t('uiCopy.app.distribution.allowSourceChange')}</span></label>
            </div>
          </Show>
        </Show>
        <Show when={stage() === 'preview' && !error()}>
          <div data-app-update-preview class="break-words text-sm text-muted-foreground">
            <Show when={preview()?.version} fallback={previewSource()}>{(version) => `v${version()}`}</Show>
            <Show when={preview()?.size}>{(size) => <> · {formatBytes(size(), i18n.locale())}</>}</Show>
          </div>
        </Show>
        <Show when={stage() === 'review' && candidate()}>{(current) => <UpdateReview candidate={current()} item={props.item!} reviewedPermissions={reviewable() ? access.permissions() : undefined} />}</Show>
        <Show when={stage() === 'review' && reviewable()}><InstallPermissionChoices permissions={access.permissions()} selected={access.selected()} onChange={access.setSelected} disabled={!props.canManage} /></Show>
        <Show when={stage() === 'complete' && candidate()}>
          {(current) => <div role="status" data-app-update-complete class="space-y-3 border-t pt-4"><div class="flex items-start gap-3"><CheckCircle class="mt-0.5 h-4 w-4 shrink-0 text-[var(--redeven-status-success-foreground)]" /><div><h3 class="text-sm font-medium">{i18n.t('uiCopy.app.updateReview.completeTitle', { plugin: current().displayName })}</h3></div></div><Show when={refreshFailed()}><p class="text-xs text-[var(--redeven-status-warning-foreground)]">{i18n.t('uiCopy.app.updateReview.refreshFailed')}</p></Show></div>}
        </Show>
      </div>
    </Dialog>
  );
}

function UpdateReview(props: { candidate: AppUpdateCandidate; item: AppInventoryItem; reviewedPermissions?: readonly string[] }): JSX.Element {
  const i18n = useI18n();
  const inspection = () => props.candidate.reviewEvidence.inspection;
  const blockedReason = () => {
    if (inspection().execution_approval.state === 'policy_blocked') return i18n.t('uiCopy.app.external.reviewPolicyBlocked');
    if (props.candidate.kind !== 'blocked') return undefined;
    if (props.candidate.installedVersion !== props.candidate.targetVersion) return i18n.t('uiCopy.app.updateReview.downgradeBlocked');
    return i18n.t(props.item.installedPackage ? 'uiCopy.app.external.sameVersionDifferentPackage' : 'uiCopy.app.external.sameVersionUnknownPackage',
      { version: props.candidate.targetVersion });
  };
  return <div class="space-y-4">
    <Show when={props.candidate.kind === 'noop'}><p class="rounded-md border px-3 py-2 text-sm">{i18n.t('uiCopy.app.updateReview.noUpdate')}</p></Show>
    <Show when={blockedReason()}>{reason => <p role="alert" class="rounded-md border border-destructive px-3 py-2 text-sm text-destructive">{reason()}</p>}</Show>
    <InspectionEvidence inspection={inspection()} previousSummary={props.item.externalPackage?.securitySummary} reviewedPermissions={props.reviewedPermissions} />
  </div>;
}

function UpdateSourceForm(props: { kind: ExternalAppSourceKind; url: string; tag: string; onKind: (kind: ExternalAppSourceKind) => void; onURL: (value: string) => void; onTag: (value: string) => void; onFile: (file: File | undefined) => void }): JSX.Element {
  const i18n = useI18n();
  const choices = () => [
    { id: 'package_url', label: i18n.t('uiCopy.app.external.packageURL') },
    { id: 'github_repository', label: i18n.t('uiCopy.app.external.githubRepository') },
    { id: 'package_upload', label: i18n.t('uiCopy.app.external.packageFile') },
  ];
  return (
    <section class="space-y-4">
      <div>
        <h3 class="text-sm font-semibold">{i18n.t('uiCopy.app.updateReview.sourceTitle')}</h3>
        <p class="mt-1 text-xs leading-5 text-muted-foreground">{i18n.t('uiCopy.app.updateReview.sourceDescription')}</p>
      </div>
      <Tabs ariaLabel={i18n.t('uiCopy.app.external.source')}
        items={choices().map(choice => ({ ...choice, domId: 'plugin-update-source-' + choice.id, panelId: 'plugin-update-source-panel' }))}
        activeId={props.kind} onChange={kind => props.onKind(kind as ExternalAppSourceKind)}
        features={{ scrollButtons: 'never' }}
        slotClassNames={{ scrollContainer: 'grid grid-cols-3 w-full', tab: 'min-h-[46px] min-w-0 justify-center px-1 [&>span]:min-w-0 [&>span]:truncate' }} />
      <div id="plugin-update-source-panel" role="tabpanel" aria-labelledby={'plugin-update-source-' + props.kind}>
        <Show when={props.kind === 'package_upload'} fallback={(
          <div class="space-y-3">
            <Input data-app-update-source-url type="url" class="h-11" value={props.url}
              aria-label={props.kind === 'github_repository' ? i18n.t('uiCopy.app.external.repositoryURL') : i18n.t('uiCopy.app.external.packageURL')}
              placeholder={props.kind === 'github_repository' ? i18n.t('uiCopy.app.external.repositoryURLPlaceholder') : i18n.t('uiCopy.app.external.packageURLPlaceholder')}
              onInput={event => props.onURL(event.currentTarget.value)} />
            <Show when={props.kind === 'github_repository'}>
              <Input type="text" class="h-11" value={props.tag} aria-label={i18n.t('uiCopy.app.external.releaseTag')}
                placeholder={i18n.t('uiCopy.app.external.releaseTag')} onInput={event => props.onTag(event.currentTarget.value)} />
            </Show>
          </div>
        )}>
          <input data-app-update-source-file type="file" class="block min-h-11 w-full text-[length:var(--floe-type-control)]"
            aria-label={i18n.t('uiCopy.app.external.packageFile')} accept=".redevplugin,application/octet-stream"
            onChange={event => props.onFile(event.currentTarget.files?.[0])} />
        </Show>
      </div>
    </section>
  );
}

const actionButtonClass = cn('min-h-11 flex-none', PLUGIN_MOBILE_TOUCH_TARGET_CLASS, 'sm:min-h-9');

function submitLabel(candidate: AppUpdateCandidate, t: ReturnType<typeof useI18n>['t']): string {
  return t('uiCopy.app.updateReview.updateToVersion', { version: candidate.targetVersion });
}
function updateIntent(item: AppInventoryItem) { return { action: 'update' as const, plugin_instance_id: item.appInstanceID!, expected_management_revision: item.managementRevision! }; }
