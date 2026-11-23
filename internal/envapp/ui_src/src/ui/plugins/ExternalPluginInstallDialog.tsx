import compareSemVer from 'semver/functions/compare.js';
import validSemVer from 'semver/functions/valid.js';
import { backgroundScheduleLabel } from './PluginBackgroundStatus';
import { StableText, Button, Input, Tabs } from '@floegence/floe-webapp-core/ui';
import { DownloadStatus, formatBytes } from './PluginInstallStatus';
import { For, Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import {
  AlertTriangle,
  Check,
  CheckCircle,
  ChevronDown,
  Link,
  Loader2,
  Package,
  Shield,
  Upload,
  X,
} from '@floegence/floe-webapp-core/icons';
import {
  PluginPlatformRequestError,
  PluginTransportError,
  pluginMutationOutcome,
} from '@floegence/redevplugin-ui';

import { useI18n } from '../i18n';
import { InstallPermissionChoices, createInstallPermissionChoices } from './InstallPermissionChoices';
import { capabilityPermissionCopy, humanizeTechnicalIdentifier } from './pluginCapabilityPermissionCopy';
import { resolveAuthorPresentation } from './officialPluginCatalog';
import { Dialog } from '../primitives/EnvAppModal';
import { ExternalPackageInspectionTerminalError } from './pluginApi';
import { pluginFailureCategory } from './pluginInstallFailure';
import { PLUGIN_MOBILE_TOUCH_TARGET_CLASS, PLUGIN_PACKAGE_DIALOG_HEIGHT } from './pluginPresentation';
import type {
  ExternalPluginCommitResult,
  ExternalPluginInspection,
  ExternalPluginInspectionRequest,
  ExternalPluginSourcePreset,
  ExternalPluginSourceKind,
  PluginExternalPackageSecuritySummary,
  PluginInventoryItem,
  PluginDownloadProgress,
} from './pluginTypes';
import {
  securityCategoryOrder,
  securityDeclarations,
  securitySummaryUsesSavedData,
  savedDataAccessChange,
  type OperationEffectGroup,
  type SecurityCategory,
  type SecurityDeclaration,
} from './externalPluginSecurityProjection';

type ExternalPluginInstallDialogProps = {
  open: boolean;
  updateItem?: PluginInventoryItem;
  sourcePreset?: ExternalPluginSourcePreset;
  onOpenChange: (open: boolean) => void;
  onInspect: (request: ExternalPluginInspectionRequest, signal: AbortSignal, onProgress?: (progress: PluginDownloadProgress) => void) => Promise<ExternalPluginInspection>;
  retainDownload?: boolean;
  onProgress?: (progress?: PluginDownloadProgress) => void;
  onDismiss?: () => void;
  onListRepository?: (url: string, signal: AbortSignal) => Promise<readonly { slug: string; plugin_id: string }[]>;
  onCommit: (inspection: ExternalPluginInspection, signal: AbortSignal, permissions: readonly string[]) => Promise<ExternalPluginCommitResult>;
  onCommitted: (result: ExternalPluginCommitResult) => Promise<unknown> | unknown;
};

type InstallStage = 'source' | 'review' | 'committing' | 'complete';
type ExternalReviewOperation = 'install' | 'update';

type PluginInstallError = {
  summary: string;
  recovery?: string;
  code?: string;
  technical?: string;
};

export function ExternalPluginInstallDialog(props: ExternalPluginInstallDialogProps): JSX.Element {
  const i18n = useI18n();
  const [stage, setStage] = createSignal<InstallStage>('source');
  const [sourceKind, setSourceKind] = createSignal<ExternalPluginSourceKind>('package_url');
  const [url, setURL] = createSignal('');
  const [tag, setTag] = createSignal('');
  const [file, setFile] = createSignal<File | null>(null);
  const [repositoryPlugins, setRepositoryPlugins] = createSignal<readonly { slug: string; plugin_id: string }[]>([]);
  const [selectedPluginID, setSelectedPluginID] = createSignal('');
  const [allowSourceChange, setAllowSourceChange] = createSignal(false);
  const [inspection, setInspection] = createSignal<ExternalPluginInspection | null>(null);
  const [committed, setCommitted] = createSignal<ExternalPluginCommitResult | null>(null);
  const [confirmed, setConfirmed] = createSignal(false);
  const access = createInstallPermissionChoices();
  const [pending, setPending] = createSignal(false);
  const [progress, setProgress] = createSignal<PluginDownloadProgress>();
  const report = (value?: PluginDownloadProgress) => {
    setProgress(value);
    props.onProgress?.(value);
  };
  const downloading = () => stage() === 'source' && pending() && Boolean(progress());
  let initialized = false;
  const [error, setError] = createSignal<PluginInstallError | null>(null);
  const [commitNeedsReconciliation, setCommitNeedsReconciliation] = createSignal(false);
  const [refreshPending, setRefreshPending] = createSignal(false);
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  let operation: AbortController | undefined;
  let dialogContent: HTMLDivElement | undefined;
  let reviewHeading: HTMLElement | undefined;

  const isUpdate = () => Boolean(props.updateItem?.pluginInstanceID);
  const marketPreview = () => props.sourcePreset?.sourceKind === 'github_repository' ? props.sourcePreset.expected : undefined;
  const marketInstall = () => !isUpdate() && marketPreview();
  const marketOptions = () => props.sourcePreset?.sourceKind === 'github_repository' ? props.sourcePreset.permissionOptions ?? [] : [];
  const [marketSelection, setMarketSelection] = createSignal<string[]>([]);
  const reviewOperation = createMemo<ExternalReviewOperation>(() => resolveReviewOperation(props.updateItem));
  const dialogTitle = () => {
    const plugin = props.updateItem?.displayName ?? '';
    switch (reviewOperation()) {
      case 'install': return i18n.t('uiCopy.plugin.external.installTitle');
      case 'update': return i18n.t('uiCopy.plugin.external.updateTitle', { plugin });
    }
  };

  createEffect(() => {
    if (!props.open || props.retainDownload && initialized) return;
    initialized = true;
    operation?.abort('External plugin dialog reset');
    const provenance = props.updateItem?.externalPackage?.sourceProvenance;
    const preset = props.sourcePreset;
    setStage('source');
    setSourceKind(preset?.sourceKind ?? (provenance?.kind === 'github_repository' ? 'github_repository' : provenance?.kind === 'package_upload' ? 'package_upload' : 'package_url'));
    // Package provenance intentionally omits query strings and credentials, so it
    // cannot safely reconstruct the source URL for a later update.
    setURL(preset?.url ?? (provenance?.kind === 'github_repository' ? provenance.repository_url : ''));
    setTag(preset?.sourceKind === 'github_repository' ? preset.tag ?? '' : '');
    setFile(null);
    setRepositoryPlugins([]);
    setSelectedPluginID(preset?.sourceKind === 'github_repository' ? preset.pluginID ?? '' : '');
    setAllowSourceChange(false);
    setInspection(null);
    setCommitted(null);
    setConfirmed(false);
    setMarketSelection([]);
    setPending(false);
    setError(null);
    setCommitNeedsReconciliation(false);
    setRefreshPending(false);
    setRefreshFailed(false);
  });

  onCleanup(() => operation?.abort('External plugin dialog disposed'));

  const canInspect = createMemo(() => {
    if (pending()) return false;
    return validateExternalSource(sourceKind(), url(), file()).valid;
  });

  const inspect = async () => {
    if (!canInspect()) return;
    const consent = marketInstall() ? { permissions: [...marketSelection()], options: marketOptions() } : undefined;
    const controller = new AbortController();
    operation?.abort('External package inspection superseded');
    operation = controller;
    setPending(true);
    setError(null);
    try {
      let pluginID = selectedPluginID();
      if (sourceKind() === 'github_repository' && !pluginID && props.onListRepository) {
        const plugins = await props.onListRepository(url().trim(), controller.signal);
        if (controller.signal.aborted) return;
        setRepositoryPlugins(plugins);
        if (plugins.length !== 1) {
          if (plugins.length === 0) setError({ summary: i18n.t('uiCopy.plugin.distribution.noRepositoryPlugins') });
          return;
        }
        pluginID = plugins[0]!.plugin_id;
        setSelectedPluginID(pluginID);
      }
      const intent = isUpdate()
        ? {
            action: 'update' as const,
            plugin_instance_id: props.updateItem!.pluginInstanceID!,
            expected_management_revision: props.updateItem!.managementRevision!,
            allow_source_change: allowSourceChange(),
          }
        : { action: 'install' as const };
      const request: ExternalPluginInspectionRequest = sourceKind() === 'package_upload'
        ? { sourceKind: 'package_upload', file: file()!, intent }
        : sourceKind() === 'github_repository'
          ? { ...(props.sourcePreset?.sourceKind === 'github_repository' && props.sourcePreset.url === url().trim() && (props.sourcePreset.tag ?? '') === tag().trim() && props.sourcePreset.pluginID === pluginID ? props.sourcePreset : {}), sourceKind: 'github_repository', url: url().trim(), tag: tag().trim() || undefined, pluginID: pluginID || undefined, intent }
          : { sourceKind: 'package_url', url: url().trim(), intent };
      const trackDownload = props.retainDownload && request.sourceKind !== 'package_upload';
      if (trackDownload) report({ stage: 'connecting', received: 0 });
      const next = trackDownload ? await props.onInspect(request, controller.signal, (value) => { if (!controller.signal.aborted) report(value); }) : await props.onInspect(request, controller.signal);
      if (controller.signal.aborted) return;
      setInspection(next);
      access.review(next.grantable_permissions ?? [], isUpdate(), props.updateItem);
      setConfirmed(false);
      setCommitNeedsReconciliation(false);
      if (consent && request.sourceKind === 'github_repository' && request.expected && !reviewBlocked()) {
        const offered = access.permissions();
        access.setSelected(consent.permissions.filter(id => offered.includes(id)));
        if (offered.every(id => consent.options.includes(id)) && consent.permissions.every(id => offered.includes(id))) {
          setConfirmed(true);
          await submit(next, controller);
          return;
        }
        setError({ summary: i18n.t('uiCopy.plugin.external.installAccessChanged') });
      }
      setStage('review');
      if (trackDownload) report({ stage: 'review', received: 0 });
      queueMicrotask(() => reviewHeading?.focus({ preventScroll: true }));
    } catch (error) {
      if (!controller.signal.aborted) {
        if (progress()) report({ stage: 'failed', received: progress()!.received });
        setError(inspectErrorFromUnknown(error, i18n));
      }
    } finally {
      if (operation === controller) {
        operation = undefined;
        setPending(false);
      }
    }
  };

  const commit = async () => {
    const current = inspection();
    if (!current || !confirmed() && !access.permissions().length || pending() || reviewBlocked()) return;
    const controller = new AbortController();
    operation?.abort('External package commit superseded');
    operation = controller;
    await submit(current, controller);
  };

  const submit = async (current: ExternalPluginInspection, controller: AbortController) => {
    setPending(true);
    setStage('committing');
    if (progress()) report({ stage: 'installing', received: progress()!.received });
    setError(null);
    setCommitNeedsReconciliation(false);
    try {
      const result = await props.onCommit(current, controller.signal, access.selected());
      if (controller.signal.aborted) return;
      setCommitted(result);
      setStage('complete');
      await refreshCommitted(result);
    } catch (error) {
      if (!controller.signal.aborted) {
        if (progress()) report({ stage: 'failed', received: progress()!.received });
        setError({ summary: i18n.t(isUpdate() ? 'uiCopy.plugin.external.updateFailed' : 'uiCopy.plugin.external.commitFailed') });
        if (error instanceof ExternalPackageInspectionTerminalError) {
          setInspection(null);
          setConfirmed(false);
          setCommitNeedsReconciliation(false);
          setStage('source');
        } else if (pluginMutationOutcome(error) === 'not_committed') {
          setCommitNeedsReconciliation(false);
          setStage('review');
        } else {
          setCommitNeedsReconciliation(true);
          setError({ summary: i18n.t(isUpdate() ? 'uiCopy.plugin.external.updateOutcomeUnknown' : 'uiCopy.plugin.external.commitOutcomeUnknown') });
          setStage('review');
        }
      }
    } finally {
      if (operation === controller) {
        operation = undefined;
        setPending(false);
      }
    }
  };

  const refreshCommitted = async (result: ExternalPluginCommitResult) => {
    if (refreshPending()) return;
    setRefreshPending(true);
    setError(null);
    try {
      await props.onCommitted(result);
      report(undefined);
      setRefreshFailed(false);
    } catch {
      setRefreshFailed(true);
      if (progress()) report({ stage: 'failed', received: progress()!.received });
      setError({ summary: i18n.t(isUpdate() ? 'uiCopy.plugin.external.updateRefreshFailed' : 'uiCopy.plugin.external.refreshFailed') });
    } finally {
      setRefreshPending(false);
    }
  };

  const close = () => {
    if (stage() === 'committing' || commitNeedsReconciliation()) return;
    if (downloading() && props.onDismiss) {
      props.onDismiss();
      return;
    }
    operation?.abort('External plugin dialog closed');
    props.onOpenChange(false);
  };

  const reviewBlocked = createMemo(() => {
    const current = inspection();
    if (!current) return false;
    if (inspectionBlocked(current)) return true;
    const installed = props.updateItem;
    if (!installed?.pluginInstanceID) return false;
    if (!installed.version || validSemVer(installed.version) !== installed.version || validSemVer(current.version) !== current.version) return true;
    const comparison = compareSemVer(current.version, installed.version);
    return comparison <= 0;
  });

  const returnToSource = () => {
    report(undefined);
    setStage('source');
    queueMicrotask(() => {
      dialogContent
        ?.querySelector<HTMLInputElement>('[data-external-plugin-source-input]')
        ?.focus({ preventScroll: true });
    });
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => { if (!open) close(); }}
      title={dialogTitle()}
      class={cn(
        PLUGIN_PACKAGE_DIALOG_HEIGHT, 'w-[min(40rem,calc(100%-1rem))] max-w-[40rem] bg-background text-foreground sm:w-[min(40rem,calc(100%-2rem))]',
        commitNeedsReconciliation() && '[&>div:first-child>button]:hidden',
      )}
      footer={(
        <div
          data-external-plugin-footer
          class={cn(
            'flex w-full flex-col gap-3',
            stage() === 'review' && !reviewBlocked() && (access.permissions().length ? 'sm:flex-row sm:items-center sm:justify-end' : 'sm:flex-row sm:items-center sm:justify-between'),
            stage() !== 'review' || reviewBlocked() ? 'items-end' : 'items-stretch',
          )}
        >
          <Show when={stage() === 'review' && inspection() && !reviewBlocked() && !access.permissions().length}>
            <InspectionConfirmation
              operation={reviewOperation()}
              checked={confirmed()}
              onChecked={setConfirmed}
            />
          </Show>
          <div class="flex shrink-0 flex-wrap justify-end gap-2">
            <Show when={stage() === 'review' && !commitNeedsReconciliation()}>
              <Button type="button" variant="secondary" class="min-h-[46px] sm:min-h-9" disabled={pending()} onClick={returnToSource}>
                {i18n.t('uiCopy.plugin.external.back')}
              </Button>
            </Show>
            <Show when={stage() !== 'committing' && !commitNeedsReconciliation()}>
              <Button type="button" variant="secondary" class="min-h-[46px] sm:min-h-9" onClick={() => {
                if (!downloading()) return close();
                operation?.abort('Package download canceled');
                props.onOpenChange(false);
              }}>
                {stage() === 'complete' ? i18n.t('common.actions.close') : i18n.t('common.actions.cancel')}
              </Button>
            </Show>
            <Show when={stage() === 'complete' && committed()}>
              {(result) => (
                <Show
                  when={refreshFailed()}
                  fallback={null}
                >
                  <Button
                    type="button"
                    data-external-plugin-refresh-inventory
                    variant="primary" class="min-h-[46px] sm:min-h-9"
                    disabled={refreshPending()}
                    onClick={() => void refreshCommitted(result())}
                  >
                    {i18n.t('uiCopy.plugin.refreshOfficial')}
                  </Button>
                </Show>
              )}
            </Show>
            <Show when={downloading() && props.onDismiss}>
              <Button type="button" data-plugin-download-hide variant="primary" class="min-h-[46px] sm:min-h-9" onClick={close}>{i18n.t('common.actions.close')}</Button>
            </Show>
            <Show when={stage() === 'source' && !downloading()}>
              <Button data-external-plugin-inspect type="button" variant="primary" class="min-h-[46px] sm:min-h-9" disabled={!canInspect()} onClick={() => void inspect()}>
                <Show when={sourceKind() !== 'package_upload'} fallback={<StableText reserve={[i18n.t('uiCopy.plugin.external.inspecting'), i18n.t('uiCopy.plugin.external.inspect')]}>{pending() ? i18n.t('uiCopy.plugin.external.inspecting') : i18n.t('uiCopy.plugin.external.inspect')}</StableText>}>
                  {i18n.t(pending() ? 'uiCopy.plugin.installOperation.stageStatus.download' : marketInstall()
                    ? marketSelection().length ? 'uiCopy.plugin.external.installAndAllow' : 'uiCopy.plugin.external.confirmInstall'
                    : 'uiCopy.plugin.installOperation.stage.download')}
                </Show>
              </Button>
            </Show>
            <Show when={stage() === 'review' && !reviewBlocked()}>
              <Button type="button" variant="primary" class="min-h-[46px] sm:min-h-9" disabled={!confirmed() && !access.permissions().length || pending()} onClick={() => void commit()}>
                {commitNeedsReconciliation()
                  ? i18n.t('common.actions.retry')
                  : access.selected().length ? i18n.t(isUpdate() ? 'uiCopy.plugin.external.updateAndAllow' : 'uiCopy.plugin.external.installAndAllow') : reviewOperationActionLabel(reviewOperation(), i18n)}
              </Button>
            </Show>
          </div>
        </div>
      )}
    >
      <div ref={dialogContent} data-external-plugin-dialog class="space-y-4 overflow-hidden">
        <InstallProgress stage={stage()} operation={reviewOperation()} />
        <Show when={downloading() && progress()}>{(value) => <DownloadStatus progress={value()} />}</Show>
        <Show when={error()}>
          {(currentError) => (
            <div role="alert" class="flex gap-2 rounded-md border border-destructive bg-background px-3 py-2.5 text-[length:var(--floe-type-body)] text-destructive animate-in fade-in slide-in-from-top-1 duration-200 motion-reduce:animate-none">
              <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
              <div class="min-w-0 flex-1">
                <div class="font-medium">{currentError().summary}</div>
                <Show when={currentError().recovery}>
                  {(recovery) => <div class="mt-1 text-xs leading-5 text-muted-foreground">{recovery()}</div>}
                </Show>
                <Show when={currentError().code || currentError().technical}>
                  <details class="mt-2 text-xs text-muted-foreground">
                    <summary class="cursor-pointer font-medium text-foreground">{i18n.t('uiCopy.plugin.technicalDetails')}</summary>
                    <Show when={currentError().code}>
                      {(code) => <code class="mt-2 block break-all">{code()}</code>}
                    </Show>
                    <Show when={currentError().technical}>
                      {(technical) => <code class="mt-1 block break-all">{technical()}</code>}
                    </Show>
                  </details>
                </Show>
              </div>
            </div>
          )}
        </Show>
        <Show when={stage() === 'source'}>
          <Show when={marketPreview()} fallback={
          <SourceForm
            sourceKind={sourceKind()}
            url={url()}
            tag={tag()}
            file={file()}
            pending={pending()}
            onSourceKind={(value) => { setSourceKind(value); setRepositoryPlugins([]); setSelectedPluginID(''); setAllowSourceChange(false); }}
            onURL={(value) => { setURL(value); setRepositoryPlugins([]); setSelectedPluginID(''); }}
            onTag={setTag}
            onFile={setFile}
          />
          }>{(preview) => (
            <section data-plugin-download-preview class="min-w-0 space-y-3 break-words">
              <div class="flex items-center gap-3"><Package class="h-5 w-5 shrink-0 text-muted-foreground" /><div class="min-w-0">
                <h2 class="font-semibold">{props.updateItem?.displayName ?? preview().release.plugin_id}</h2>
                <p class="text-sm text-muted-foreground">{props.updateItem?.publisher ?? preview().release.publisher_id} · v{preview().release.version} · {formatBytes(preview().release.asset.size, i18n.locale())}</p>
              </div></div>
              <Show when={marketInstall()}><InstallPermissionChoices permissions={marketOptions()} selected={marketSelection()} onChange={setMarketSelection} disabled={pending()} /></Show>
              <InspectionHighlights summary={preview().security_summary} declarations={securityDeclarations(preview().security_summary)} reviewedPermissions={marketInstall() ? marketOptions() : undefined} hasPreviousSummary={false} />
            </section>
          )}</Show>
          <Show when={repositoryPlugins().length > 1}>
            <label class="mt-4 block space-y-2 text-sm">
              <span>{i18n.t('uiCopy.plugin.distribution.choosePlugin')}</span>
              <select class="h-11 w-full rounded-md border bg-background px-3" value={selectedPluginID()} disabled={pending()} onChange={(event) => setSelectedPluginID(event.currentTarget.value)}>
                <option value="">{i18n.t('uiCopy.plugin.distribution.choosePlugin')}</option>
                <For each={repositoryPlugins()}>{(plugin) => <option value={plugin.plugin_id}>{plugin.slug}</option>}</For>
              </select>
            </label>
          </Show>
          <Show when={isUpdate()}><label class="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={allowSourceChange()} onChange={(event) => setAllowSourceChange(event.currentTarget.checked)} /><span>{i18n.t('uiCopy.plugin.distribution.allowSourceChange')}</span></label></Show>
        </Show>
        <Show when={stage() === 'review' && inspection()}>
          {(current) => (
            <InspectionReview
              inspection={current()}
              access={access} disabled={pending() || commitNeedsReconciliation()}
              displayName={props.updateItem?.displayName}
              previousVersion={props.updateItem?.version}
              previousHash={props.updateItem?.installedPackage?.packageHash ?? props.updateItem?.externalPackage?.sourceProvenance.package_sha256}
              previousSummary={props.updateItem?.externalPackage?.securitySummary}
              operation={reviewOperation()}
              focusTargetRef={(element) => { reviewHeading = element; }}
            />
          )}
        </Show>
        <Show when={stage() === 'committing'}>
          <CommitProgress operation={reviewOperation()} />
        </Show>
        <Show when={stage() === 'complete' && committed()}>
          {(result) => (
            <div role="status" class="space-y-4 rounded-card bg-[var(--floe-well)] p-5 animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none">
              <div class="flex items-start gap-3">
                <CheckCircle class="mt-0.5 h-5 w-5 shrink-0 text-[var(--redeven-status-success-foreground)]" />
                <div>
                  <div class="font-semibold">{i18n.t(
                    reviewOperationCompletionKey(reviewOperation()),
                    { plugin: result().plugin?.manifest.plugin.display_name ?? (inspection()!.presentation ? resolveAuthorPresentation(inspection()!.presentation!, i18n.locale()).plugin_name : props.updateItem?.displayName ?? inspection()!.plugin_id) },
                  )}</div>
                  <div class="mt-1 text-[length:var(--floe-type-body)] text-muted-foreground">{inspection()!.publisher_id} · v{result().operation.version}</div>
                </div>
              </div>
              <PostInstallFacts
                updateEligibility={result().plugin?.update_eligibility?.state ?? inspection()!.update_eligibility.state}
                committedEnableState={result().plugin?.enable_state}
              />
            </div>
          )}
        </Show>
      </div>
    </Dialog>
  );
}

function InstallProgress(props: { stage: InstallStage; operation: ExternalReviewOperation }): JSX.Element {
  const i18n = useI18n();
  const activeIndex = () => ({ source: 0, review: 1, committing: 2, complete: 3 })[props.stage];
  return <div data-install-progress class="sr-only" role="status">
    {i18n.t('uiCopy.plugin.external.stepProgress', { current: activeIndex() + 1, total: 4 })}
  </div>;
}

type SourceValidation = { valid: boolean; error?: 'url' };

function validateExternalSource(
  sourceKind: ExternalPluginSourceKind,
  rawURL: string,
  file: File | null,
): SourceValidation {
  if (sourceKind === 'package_upload') return { valid: Boolean(file) };
  let parsed: URL;
  try {
    parsed = new URL(rawURL.trim());
  } catch {
    return { valid: false, error: 'url' };
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return { valid: false, error: 'url' };
  }
  if (sourceKind === 'github_repository') {
    const path = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (parsed.hostname.toLowerCase() !== 'github.com' || path.length !== 2 || parsed.search || parsed.hash) {
      return { valid: false, error: 'url' };
    }
  }
  return { valid: true };
}

function inspectErrorFromUnknown(error: unknown, i18n: ReturnType<typeof useI18n>): PluginInstallError {
  const authoritative = error instanceof PluginTransportError && error.cause instanceof PluginPlatformRequestError
    ? error.cause
    : error;
  const rawCode = authoritative instanceof PluginPlatformRequestError
    ? authoritative.errorCode
    : readSafeErrorField(authoritative, 'errorCode') ?? readSafeErrorField(authoritative, 'code');
  const code = rawCode && /^[A-Z][A-Z0-9_]{2,127}$/.test(rawCode) ? rawCode : undefined;
  const rawMessage = authoritative instanceof Error
    ? authoritative.message
    : readSafeErrorField(authoritative, 'message');
  const message = sanitizePluginErrorText(rawMessage ?? '');
  const transportFailure = error instanceof PluginTransportError || (!code && authoritative instanceof TypeError);
  return {
    summary: message || i18n.t('uiCopy.plugin.external.inspectFailed'),
    recovery: inspectionRecovery(code, transportFailure, i18n),
    code,
    technical: message && message !== i18n.t('uiCopy.plugin.external.inspectFailed') ? message : undefined,
  };
}

function inspectionRecovery(
  code: string | undefined,
  transportFailure: boolean,
  i18n: ReturnType<typeof useI18n>,
): string {
  if (transportFailure) return i18n.t('uiCopy.plugin.external.inspectNetworkRecovery');
  if (!code) return i18n.t('uiCopy.plugin.external.inspectGeneralRecovery');
  switch (pluginFailureCategory(code)) {
    case 'network':
    case 'timeout': return i18n.t('uiCopy.plugin.external.inspectNetworkRecovery');
    case 'manifest_invalid':
    case 'package_invalid':
    case 'package_too_large':
    case 'package_path_forbidden': return i18n.t('uiCopy.plugin.external.inspectPackageRecovery');
    case 'denied': return i18n.t('uiCopy.plugin.external.inspectPolicyRecovery');
    case 'runtime_unavailable':
    case 'runtime_incompatible': return i18n.t('uiCopy.plugin.external.inspectRuntimeRecovery');
    default:
      if (code === 'PLUGIN_INVALID_REQUEST') return i18n.t('uiCopy.plugin.external.inspectPackageRecovery');
      if (code === 'PLUGIN_ORIGIN_DENIED' || code === 'PLUGIN_DISABLED_BY_POLICY') {
        return i18n.t('uiCopy.plugin.external.inspectPolicyRecovery');
      }
      return i18n.t('uiCopy.plugin.external.inspectGeneralRecovery');
  }
}

function readSafeErrorField(error: unknown, field: 'code' | 'errorCode' | 'message'): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = (error as Record<string, unknown>)[field];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function sanitizePluginErrorText(value: string): string {
  const withoutSensitiveURLs = value.replace(/https?:\/\/[^\s<>"']+/gi, (rawURL) => {
    const trailing = rawURL.match(/[),.;:!?]+$/)?.[0] ?? '';
    const candidate = trailing ? rawURL.slice(0, -trailing.length) : rawURL;
    try {
      const parsed = new URL(candidate);
      parsed.username = '';
      parsed.password = '';
      parsed.search = '';
      parsed.hash = '';
      return `${parsed.origin}${parsed.pathname}${trailing}`;
    } catch {
      return `[redacted URL]${trailing}`;
    }
  });
  return withoutSensitiveURLs
    .replace(/([?&](?:access_?token|api_?key|key|secret|password|authorization)=)[^&\s]+/gi, '$1[redacted]')
    .trim()
    .slice(0, 512);
}

function SourceForm(props: {
  sourceKind: ExternalPluginSourceKind;
  url: string;
  tag: string;
  file: File | null;
  pending: boolean;
  onSourceKind: (kind: ExternalPluginSourceKind) => void;
  onURL: (value: string) => void;
  onTag: (value: string) => void;
  onFile: (file: File | null) => void;
}): JSX.Element {
  const i18n = useI18n();
  const [validationVisible, setValidationVisible] = createSignal(false);
  let fileInput: HTMLInputElement | undefined;
  const validation = createMemo(() => validateExternalSource(props.sourceKind, props.url, props.file));
  const choices: readonly { kind: ExternalPluginSourceKind; label: string; icon: typeof Link }[] = [
    { kind: 'package_url', label: i18n.t('uiCopy.plugin.external.packageURL'), icon: Link },
    { kind: 'github_repository', label: i18n.t('uiCopy.plugin.external.githubRepository'), icon: Link },
    { kind: 'package_upload', label: i18n.t('uiCopy.plugin.external.packageFile'), icon: Upload },
  ];
  const sourceTabID = (kind: ExternalPluginSourceKind) => `external-plugin-source-tab-${kind}`;
  return (
    <>
      <Tabs
        ariaLabel={i18n.t('uiCopy.plugin.external.source')}
        items={choices.map(choice => ({
          id: choice.kind, label: choice.label, domId: sourceTabID(choice.kind),
          panelId: 'external-plugin-source-panel', disabled: props.pending,
          icon: <choice.icon class="h-3.5 w-3.5" />,
        }))}
        activeId={props.sourceKind}
        onChange={kind => { props.onSourceKind(kind as ExternalPluginSourceKind); setValidationVisible(false); }}
        features={{ containerBorder: false, scrollButtons: 'never' }}
        slotClassNames={{ scrollContainer: 'grid grid-cols-3 w-full', tab: 'min-h-[46px] min-w-0 justify-center px-1 [&>span]:min-w-0 [&>span]:truncate' }}
      />
      <div
        id="external-plugin-source-panel"
        role="tabpanel"
        aria-labelledby={sourceTabID(props.sourceKind)}
        class="space-y-4 pt-1"
      >
      <Show when={props.sourceKind !== 'package_upload'}>
        <label class="redeven-plugin-enter-up block space-y-1.5 text-[length:var(--floe-type-control)] font-medium animate-in fade-in duration-200 motion-reduce:animate-none">
          <span>{props.sourceKind === 'github_repository' ? i18n.t('uiCopy.plugin.external.repositoryURL') : i18n.t('uiCopy.plugin.external.packageURL')}</span>
          <Input
            data-external-plugin-source-input
            type="url"
            value={props.url}
            disabled={props.pending}
            placeholder={props.sourceKind === 'github_repository'
              ? i18n.t('uiCopy.plugin.external.repositoryURLPlaceholder')
              : i18n.t('uiCopy.plugin.external.packageURLPlaceholder')}
            aria-invalid={validationVisible() && !validation().valid ? 'true' : undefined}
            aria-describedby={validationVisible() && !validation().valid ? 'external-plugin-source-error' : undefined}
            class={cn(
              'h-[46px] min-w-0 sm:h-10',
              validationVisible() && !validation().valid && 'border-destructive',
            )}
            onInput={(event) => props.onURL(event.currentTarget.value)}
            onBlur={() => setValidationVisible(props.url.trim().length > 0)}
          />
          <Show when={validationVisible() && !validation().valid}>
            <span id="external-plugin-source-error" role="alert" class="block text-xs font-normal text-destructive">
              {i18n.t('uiCopy.plugin.external.sourceInvalid')}
            </span>
          </Show>
        </label>
      </Show>
      <Show when={props.sourceKind === 'github_repository'}>
        <label class="redeven-plugin-enter-up block space-y-1.5 text-[length:var(--floe-type-control)] font-medium animate-in fade-in duration-200 motion-reduce:animate-none">
          <span>{i18n.t('uiCopy.plugin.external.releaseTag')}</span>
          <Input
            type="text"
            value={props.tag}
            disabled={props.pending}
            placeholder={i18n.t('uiCopy.plugin.external.latestRelease')}
            class="h-[46px] sm:h-10"
            onInput={(event) => props.onTag(event.currentTarget.value)}
          />
        </label>
      </Show>
      <Show when={props.sourceKind === 'package_upload'}>
        <div class="redeven-plugin-enter-up space-y-2 animate-in fade-in duration-200 motion-reduce:animate-none">
          <input
            ref={fileInput}
            data-external-plugin-source-input
            id="external-plugin-package-file"
            type="file"
            accept=".redevplugin,application/vnd.redevplugin.package+zip,application/zip"
            disabled={props.pending}
            class="peer sr-only"
            onChange={(event) => props.onFile(event.currentTarget.files?.[0] ?? null)}
          />
          <label
            for="external-plugin-package-file"
            class="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed bg-background px-4 py-5 text-center transition-colors duration-150 hover:border-primary hover:bg-muted peer-focus-visible:border-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/20 motion-reduce:transition-none"
          >
            <Upload class="h-5 w-5 text-muted-foreground" />
            <span class="text-[length:var(--floe-type-control)] font-medium">{i18n.t('uiCopy.plugin.external.packageFile')}</span>
            <span class="text-xs text-muted-foreground">{i18n.t('common.actions.open')}</span>
          </label>
          <Show when={props.file}>
            {(selectedFile) => (
              <div data-external-plugin-selected-file class="redeven-plugin-enter-up flex items-center gap-3 rounded-md border bg-background px-3 py-2.5 animate-in fade-in duration-200 motion-reduce:animate-none">
                <Package class="h-4 w-4 shrink-0 text-muted-foreground" />
                <div class="min-w-0 flex-1">
                  <div class="truncate text-[length:var(--floe-type-body)] font-medium">{selectedFile().name}</div>
                  <div class="text-xs text-muted-foreground">{formatFileSize(selectedFile().size)}</div>
                </div>
                <Button variant="ghost" size="icon"
                  type="button"
                  class="h-11 w-11 shrink-0 sm:h-8 sm:w-8"
                  aria-label={i18n.t('common.actions.delete')}
                  title={i18n.t('common.actions.delete')}
                  onClick={() => {
                    if (fileInput) fileInput.value = '';
                    props.onFile(null);
                  }}
                >
                  <X class="h-4 w-4" />
                </Button>
              </div>
            )}
          </Show>
        </div>
      </Show>
      </div>
    </>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function InspectionReview(props: {
  inspection: ExternalPluginInspection;
  access?: ReturnType<typeof createInstallPermissionChoices>;
  disabled?: boolean;
  displayName?: string;
  previousVersion?: string;
  previousHash?: string;
  previousSummary?: PluginExternalPackageSecuritySummary;
  operation: ExternalReviewOperation;
  focusTargetRef?: (element: HTMLElement) => void;
}): JSX.Element {
  const i18n = useI18n();
  const presentation = createMemo(() => props.inspection.presentation
    ? resolveAuthorPresentation(props.inspection.presentation, i18n.locale())
    : undefined);
  const summary = () => props.inspection.security_summary;
  const blocked = () => inspectionBlocked(props.inspection);
  const declarations = createMemo(() => securityDeclarations(summary(), props.previousSummary));
  const changes = createMemo(() => declarations().filter((declaration) => Boolean(declaration.change)));
  const reportCategories = createMemo(() => securityCategoryOrder.filter((category) => (
    declarations().some((declaration) => declaration.category === category)
  )));
  const tone = (): 'blocked' | 'positive' => blocked() ? 'blocked' : 'positive';
  const decisionTitle = () => inspectionDecisionTitle(props.inspection, i18n);
  const decisionGuidance = () => inspectionDecisionGuidance(props.inspection, i18n);
  return (
    <div class="redeven-plugin-enter-up space-y-4 animate-in fade-in duration-200 motion-reduce:animate-none">
      <div data-external-plugin-identity class="flex items-start gap-3">
        <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border bg-muted/30"><Package class="h-5 w-5" /></div>
        <div class="min-w-0 flex-1">
          <div class="text-lg font-semibold leading-6">{presentation()?.plugin_name ?? props.displayName ?? props.inspection.plugin_id}</div>
          <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--floe-type-body)] text-muted-foreground">
            <span>{presentation()?.publisher_name ?? props.inspection.publisher_id}</span>
            <span aria-hidden="true">·</span>
            <VersionReview
              operation={props.operation}
              previousVersion={props.previousVersion}
              inspectedVersion={props.inspection.version}
              installedHash={props.previousHash}
              inspectedHash={props.inspection.inspected_hashes.package_sha256}
            />
          </div>
        </div>
      </div>
      <section
        data-external-plugin-review
        role={blocked() ? 'alert' : undefined}
        class={cn(
          'outline-none',
          tone() !== 'positive' && 'rounded-md border px-3 py-3',
          tone() === 'blocked' && 'border-destructive bg-destructive/5',
          tone() === 'positive' && 'text-muted-foreground',
        )}
      >
        <div class="flex items-start gap-3">
          <span class={cn(
            'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center',
            tone() === 'blocked' && 'border-destructive text-destructive',
            tone() === 'positive' && 'border-[var(--redeven-status-success-foreground)] text-[var(--redeven-status-success-foreground)]',
          )}>
            {blocked() ? <AlertTriangle class="h-4 w-4" /> : tone() === 'positive' ? <Check class="h-4 w-4" /> : <Shield class="h-4 w-4" />}
          </span>
          <div class="min-w-0 flex-1">
            <h2
              ref={props.focusTargetRef}
              tabIndex={-1}
              data-external-plugin-review-heading
              class="text-sm font-medium"
              style={{ outline: 'none', 'box-shadow': 'none' }}
            >
              {decisionTitle()}
            </h2>
            <Show when={tone() !== 'positive'}>
              <div class="mt-1 text-xs leading-5 text-muted-foreground">{decisionGuidance()}</div>
            </Show>
          </div>
        </div>
      </section>
      <Show when={!blocked() && props.access}>{access => <InstallPermissionChoices permissions={access().permissions()} selected={access().selected()} onChange={access().setSelected} disabled={props.disabled} />}</Show>
      <InspectionHighlights
        reviewedPermissions={props.access?.permissions()}
        summary={summary()}
        declarations={declarations()}
        hasPreviousSummary={Boolean(props.previousSummary)}
      />
      <InspectionReport
        inspection={props.inspection}
        operation={props.operation}
        declarations={declarations()}
        changes={changes()}
        categories={reportCategories()}
      />
    </div>
  );
}

function InspectionHighlights(props: {
  reviewedPermissions?: readonly string[];
  summary: PluginExternalPackageSecuritySummary;
  declarations: readonly SecurityDeclaration[];
  hasPreviousSummary: boolean;
}): JSX.Element {
  const i18n = useI18n();
  const changes = () => props.declarations.filter((row) => row.change);
  const changeFor = (category: SecurityCategory, identity: string) => props.declarations
    .find((row) => row.category === category && row.identity === identity)?.change;
  // Broker access is shown by resource below. Ordinary worker methods remain
  // in the full report; host methods and dangerous or unknown effects stay visible.
  const methods = () => props.summary.methods.filter((method) => method.dangerous || !['read', 'write', 'execute', 'delete', 'admin'].includes(method.effect)
    || method.route.kind === 'capability' && (!method.required_permissions?.length || !method.required_permissions.every(id => props.reviewedPermissions?.includes(id))));
  const permissions = () => props.summary.permissions.filter((permission) =>
    !props.reviewedPermissions?.includes(permission.permission_id) && (permission.permission_id !== 'network.client' || props.summary.network.length === 0));
  const extraChanges = () => changes().filter((row) =>
    row.change !== 'removed' && ['workers', 'capability_contracts', 'intents', 'surfaces'].includes(row.category));
  const storageChange = () => savedDataAccessChange(props.declarations);
  const showHighlights = () => props.hasPreviousSummary || props.declarations.length === 0
    || props.summary.network.length > 0 || securitySummaryUsesSavedData(props.summary)
    || permissions().length > 0 || Boolean(props.summary.process) || Boolean(props.summary.background) || Boolean(props.summary.data_upgrade)
    || props.summary.secret_refs.length > 0 || methods().length > 0 || props.summary.core_actions.length > 0;
  return (
    <Show when={showHighlights()}>
      <section data-external-plugin-review-highlights data-external-plugin-access-review class="space-y-2 border-t pt-4">
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-sm font-semibold">{i18n.t('uiCopy.plugin.external.requestedAccessTitle')}</h3>
          <Show when={changes().length > 0}>
            <span class="text-xs text-[var(--redeven-status-warning-foreground)]">{i18n.tn('uiCopy.plugin.external.reportChanges', changes().length)}</span>
          </Show>
        </div>
        <Show when={props.hasPreviousSummary}>
          <p class="text-xs leading-5 text-muted-foreground">{i18n.t(changes().length > 0
            ? 'uiCopy.plugin.external.accessChanged' : 'uiCopy.plugin.external.accessUnchanged')}</p>
        </Show>
        <div data-external-plugin-access-summary>
          <Show when={props.summary.network.length > 0}>
            <AccessRow icon={<Link class="h-4 w-4" />} title={i18n.t('uiCopy.plugin.external.accessNetwork')}>
              <div class="space-y-1.5 text-xs leading-5 text-muted-foreground">
                <For each={props.summary.network}>{(network) => (
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="break-all">{network.destinations.join(', ') || humanizeTechnicalIdentifier(network.connector_id)}</span>
                    <Show when={changeFor('network', network.connector_id)}>{(change) => <ChangeBadge change={change()} />}</Show>
                  </div>
                )}</For>
              </div>
            </AccessRow>
          </Show>
          <Show when={securitySummaryUsesSavedData(props.summary)}>
            <AccessRow icon={<Package class="h-4 w-4" />} title={i18n.t('uiCopy.plugin.external.accessStorage')} change={storageChange()} />
          </Show>
          <div data-external-plugin-requested-permissions class="contents">
            <For each={permissions()}>{(permission) => (
              <AccessRow icon={<Shield class="h-4 w-4" />} title={capabilityPermissionCopy(permission.permission_id, i18n)?.label ?? humanizeTechnicalIdentifier(permission.permission_id)}
                change={changeFor('permissions', permission.permission_id)} />
            )}</For>
          </div>
          <Show when={props.summary.process}>
            <div data-external-plugin-process-access>
              <AccessRow icon={<AlertTriangle class="h-4 w-4" />} title={i18n.t('uiCopy.plugin.external.localProcessAccess')} change={changeFor('process', 'local')} caution />
            </div>
          </Show>
          <Show when={props.summary.data_upgrade}>
            <div data-external-plugin-data-upgrade>
              <AccessRow icon={<Package class="h-4 w-4" />} title={i18n.t('uiCopy.plugin.external.dataUpgrade')} change={changeFor('data_upgrade', 'saved-data')} />
            </div>
          </Show>
          <Show when={props.summary.background}>
            <div data-external-plugin-background-access>
              <AccessRow icon={<Loader2 class="h-4 w-4" />} title={backgroundScheduleLabel(props.summary.background!, i18n)} change={changeFor('background', props.summary.background!.worker_id)} />
            </div>
          </Show>
          <For each={props.summary.secret_refs}>{(secret) => (
            <AccessRow icon={<Shield class="h-4 w-4" />} title={i18n.t('uiCopy.plugin.external.accessCredential')}
              detail={secret.secret_ref} change={changeFor('secret_refs', secret.setting_key)} caution />
          )}</For>
          <div data-external-plugin-declared-operations class="contents">
            <For each={methods()}>{(method) => (
              <AccessRow icon={<Shield class="h-4 w-4" />} title={humanizeTechnicalIdentifier(method.method)}
                detail={operationEffectLabel(['read', 'write', 'execute', 'delete', 'admin'].includes(method.effect)
                  ? method.effect as OperationEffectGroup : 'other', i18n)}
                caution={method.dangerous || !['read', 'write'].includes(method.effect)}
                change={changeFor('methods', method.method)}>
                <Show when={method.dangerous}><span class="text-xs text-[var(--redeven-status-warning-foreground)]">{i18n.tn('uiCopy.plugin.external.dangerousOperations', 1)}</span></Show>
                <Show when={method.preflight_only}><span class="text-xs text-muted-foreground">{i18n.tn('uiCopy.plugin.external.preflightOnlyOperations', 1)}</span></Show>
              </AccessRow>
            )}</For>
            <For each={props.summary.core_actions}>{(action) => (
              <AccessRow icon={<Shield class="h-4 w-4" />} title={humanizeTechnicalIdentifier(action.action_id)}
                detail={action.method} change={changeFor('core_actions', action.action_id)} caution />
            )}</For>
          </div>
        </div>
        <Show when={props.declarations.length === 0}>
          <p class="text-xs text-muted-foreground">{i18n.t('uiCopy.plugin.external.noDeclaredAccess')}</p>
        </Show>
        <Show when={extraChanges().length > 0}>
          <div data-external-plugin-standard-changes class="space-y-2 text-xs">
            <For each={extraChanges()}>{(row) => <div class="flex items-center gap-2">
              <span>{securityCategoryLabel(row.category, i18n)} · {humanizeTechnicalIdentifier(row.identity)}</span>
              <ChangeBadge change={row.change!} />
            </div>}</For>
          </div>
        </Show>
      </section>
    </Show>
  );
}

function AccessRow(props: {
  icon: JSX.Element;
  title: string;
  detail?: string;
  caution?: boolean;
  change?: SecurityDeclaration['change'];
  children?: JSX.Element;
}): JSX.Element {
  return <div class="flex min-w-0 items-start gap-3 py-3">
    <span class={cn('mt-0.5 shrink-0 text-muted-foreground', props.caution && 'text-[var(--redeven-status-warning-foreground)]')}>{props.icon}</span>
    <div class="min-w-0 flex-1 space-y-1">
      <div class="flex flex-wrap items-center gap-2 text-[length:var(--floe-type-body)] font-medium">
        <span class="break-words">{props.title}</span>
        <Show when={props.change}>{(change) => <ChangeBadge change={change()} />}</Show>
      </div>
      <Show when={props.detail}>{(detail) => <div class="break-all text-xs leading-5 text-muted-foreground">{detail()}</div>}</Show>
      {props.children}
    </div>
  </div>;
}

function InspectionReport(props: {
  inspection: ExternalPluginInspection;
  operation: ExternalReviewOperation;
  declarations: readonly SecurityDeclaration[];
  changes: readonly SecurityDeclaration[];
  categories: readonly SecurityCategory[];
}): JSX.Element {
  const i18n = useI18n();
  return (
    <details data-external-plugin-report class="group border-t pt-1">
      <summary class="flex min-h-[44px] cursor-pointer list-none items-center gap-3 rounded-md px-1 text-[length:var(--floe-type-control)] font-semibold transition-colors duration-150 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
        <span class="min-w-0 flex-1">{i18n.t('uiCopy.plugin.external.fullInspectionReport')}</span>
        <Show when={props.changes.length > 0}>
          <span class="shrink-0 text-xs font-medium text-[var(--redeven-status-warning-foreground)]">
            {i18n.tn('uiCopy.plugin.external.reportChanges', props.changes.length)}
          </span>
        </Show>
        <ChevronDown class="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div class="redeven-plugin-disclosure-content space-y-5 pb-1 pt-3">
        <section class="space-y-3" data-external-plugin-report-authorization>
          <h3 class="text-xs font-semibold uppercase text-muted-foreground">{i18n.t('uiCopy.plugin.external.declaredAccess')}</h3>
          <ReportFact
            primary={executionApprovalReviewLabel(props.inspection.execution_approval.state, i18n)}
            technical={[
              `execution_approval=${props.inspection.execution_approval.state}`,
              `assessed_at=${props.inspection.execution_approval.assessed_at}`,
              ...(props.inspection.execution_approval.approved_at !== undefined
                ? [`approved_at=${props.inspection.execution_approval.approved_at}`]
                : []),
              ...props.inspection.execution_approval.reason_codes,
            ]}
          />
          <ReportFact
            primary={props.inspection.update_eligibility.state === 'automatic_eligible'
              ? i18n.t('uiCopy.plugin.external.automaticUpdates')
              : i18n.t('uiCopy.plugin.external.manualUpdates')}
            technical={[
              `update_eligibility=${props.inspection.update_eligibility.state}`,
              `assessed_at=${props.inspection.update_eligibility.assessed_at}`,
              ...props.inspection.update_eligibility.reason_codes,
            ]}
          />
        </section>

        <section class="space-y-3 border-t pt-4" data-external-plugin-report-source>
          <h3 class="text-xs font-semibold uppercase text-muted-foreground">{i18n.t('uiCopy.plugin.external.sourceAndIdentity')}</h3>
          <div class="grid gap-3 sm:grid-cols-2">
            <AuditFact label={i18n.t('uiCopy.plugin.external.inspectionID')} value={props.inspection.inspection_id} />
            <AuditFact label={i18n.t('uiCopy.plugin.external.expiresAt')} value={props.inspection.expires_at} />
            <AuditFact label={i18n.t('uiCopy.plugin.external.intent')} value={fields(props.inspection.intent)} />
            <AuditFact label={i18n.t('uiCopy.plugin.publisher')} value={props.inspection.publisher_id} />
            <AuditFact label={i18n.t('uiCopy.plugin.external.sourceAndIdentity')} value={props.inspection.plugin_id} />
          </div>
          <SourceProvenanceReview provenance={props.inspection.source_provenance} />
        </section>

        <section class="space-y-3 border-t pt-4" data-external-plugin-security-declarations>
          <div>
            <h3 class="text-xs font-semibold uppercase text-muted-foreground">{i18n.t('uiCopy.plugin.external.declaredAccess')}</h3>
            <p class="mt-1 text-[length:var(--floe-type-body)] leading-6 text-muted-foreground">
              {i18n.t(props.operation === 'install'
                ? 'uiCopy.plugin.external.declaredAccessGuidance'
                : 'uiCopy.plugin.external.declaredAccessUpdateGuidance')}
            </p>
          </div>
          <Show when={props.categories.length > 0} fallback={<p class="text-[length:var(--floe-type-body)] text-muted-foreground">{i18n.t('uiCopy.plugin.external.noDeclaredAccess')}</p>}>
            <For each={props.categories}>
              {(category) => {
                const rows = () => props.declarations.filter((declaration) => declaration.category === category);
                const changed = () => rows().some((declaration) => declaration.change === 'added' || declaration.change === 'changed');
                return (
                  <details open={changed()} class="group/category border-b last:border-b-0">
                    <summary class="flex min-h-[44px] cursor-pointer list-none items-center gap-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span class="min-w-0 flex-1">
                        <span class="block text-[length:var(--floe-type-control)] font-medium">{securityCategoryLabel(category, i18n)} · {rows().length}</span>
                        <span class="mt-0.5 block text-xs leading-5 text-muted-foreground">{securityCategoryPurpose(category, i18n)}</span>
                      </span>
                      <ChevronDown class="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open/category:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <div class="divide-y border-t">
                      <For each={rows()}>
                        {(declaration) => (
                          <div class="py-3">
                            <div class="flex flex-wrap items-center gap-2">
                              <span class="min-w-0 flex-1 text-xs font-semibold">{humanizeTechnicalIdentifier(declaration.identity)}</span>
                              <Show when={declaration.change}>
                                {(change) => <ChangeBadge change={change()} />}
                              </Show>
                            </div>
                            <code class="mt-1 block break-all text-[11px] text-foreground">{declaration.identity}</code>
                            <For each={declaration.facts}>
                              {(fact) => <code class="mt-1 block break-all text-[11px] text-muted-foreground">{fact}</code>}
                            </For>
                            <Show when={declaration.previousFacts}>
                              {(previousFacts) => (
                                <div class="mt-2 border-t pt-2 opacity-75">
                                  <span class="text-[10px] font-semibold uppercase text-muted-foreground">{i18n.t('uiCopy.plugin.external.previous')}</span>
                                  <For each={previousFacts()}>
                                    {(fact) => <code class="mt-1 block break-all text-[11px] text-muted-foreground line-through">{fact}</code>}
                                  </For>
                                </div>
                              )}
                            </Show>
                          </div>
                        )}
                      </For>
                    </div>
                  </details>
                );
              }}
            </For>
          </Show>
        </section>

        <section data-external-plugin-hashes class="space-y-3 border-t pt-4">
          <h3 class="text-xs font-semibold uppercase text-muted-foreground">{i18n.t('uiCopy.plugin.external.integrity')}</h3>
          <AuditFact label={i18n.t('uiCopy.plugin.external.packageHash')} value={props.inspection.inspected_hashes.package_sha256} />
          <AuditFact label={i18n.t('uiCopy.plugin.external.manifestHash')} value={props.inspection.inspected_hashes.manifest_sha256} />
          <AuditFact label={i18n.t('uiCopy.plugin.external.entriesHash')} value={props.inspection.inspected_hashes.entries_sha256} />
          <AuditFact label={i18n.t('uiCopy.plugin.external.securitySummaryHash')} value={props.inspection.security_summary.summary_sha256} />
        </section>
      </div>
    </details>
  );
}

function InspectionConfirmation(props: {
  operation: ExternalReviewOperation;
  checked: boolean;
  onChecked: (checked: boolean) => void;
}): JSX.Element {
  const i18n = useI18n();
  return (
    <div data-external-plugin-confirmation-region class="min-w-0 flex-1">
      <label
        data-external-plugin-confirmation
        class={cn(
          PLUGIN_MOBILE_TOUCH_TARGET_CLASS,
          'group flex cursor-pointer items-start gap-2.5 rounded-md px-1 py-1 transition-[background-color] duration-120 hover:bg-muted/30 focus-within:ring-2 focus-within:ring-primary/20 motion-reduce:transition-none sm:max-w-[30rem]',
          props.checked && 'bg-primary/5',
        )}
      >
        <input
          type="checkbox"
          checked={props.checked}
          class="mt-0.5 h-4 w-4 shrink-0 rounded border"
          onChange={(event) => props.onChecked(event.currentTarget.checked)}
        />
        <span class="min-w-0 flex-1 text-[length:var(--floe-type-control)]">{reviewOperationConfirmationTitle(props.operation, i18n)}</span>
      </label>
    </div>
  );
}

function VersionReview(props: {
  operation: ExternalReviewOperation;
  previousVersion?: string;
  inspectedVersion: string;
  installedHash?: string;
  inspectedHash: string;
}): JSX.Element {
  const i18n = useI18n();
  if (!props.previousVersion) return <>v{props.inspectedVersion}</>;
  if (props.previousVersion !== props.inspectedVersion) return <>{i18n.t('uiCopy.plugin.external.versionChange', {
    previous: props.previousVersion, next: props.inspectedVersion,
  })}</>;
  const same = () => props.installedHash === props.inspectedHash;
  return <span class="text-xs font-medium">{i18n.t(same()
    ? 'uiCopy.plugin.external.samePackageInstalled'
    : props.installedHash ? 'uiCopy.plugin.external.sameVersionDifferentPackage'
      : 'uiCopy.plugin.external.sameVersionUnknownPackage', { version: props.inspectedVersion })}</span>;
}

function ChangeBadge(props: { change: NonNullable<SecurityDeclaration['change']> }): JSX.Element {
  const i18n = useI18n();
  return (
    <span class="rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase">
      {i18n.t(`uiCopy.plugin.external.${props.change}`)}
    </span>
  );
}

function ReportFact(props: { primary: string; technical: readonly string[] }): JSX.Element {
  return (
    <div class="border-l-2 border-border pl-3">
      <div class="text-[length:var(--floe-type-body)] font-medium">{props.primary}</div>
      <For each={props.technical}>
        {(fact) => <code class="mt-1 block break-all text-[11px] text-muted-foreground">{fact}</code>}
      </For>
    </div>
  );
}

function AuditFact(props: { label: string; value: string }): JSX.Element {
  return (
    <div class="min-w-0">
      <div class="text-xs font-medium text-muted-foreground">{props.label}</div>
      <code class="mt-1 block break-all text-[11px] text-foreground">{props.value}</code>
    </div>
  );
}

function inspectionBlocked(inspection: ExternalPluginInspection): boolean {
  return inspection.execution_approval.state === 'policy_blocked';
}

function executionApprovalReviewLabel(
  state: ExternalPluginInspection['execution_approval']['state'],
  i18n: ReturnType<typeof useI18n>,
): string {
  switch (state) {
    case 'pending': return i18n.t('uiCopy.plugin.external.executionApprovalPending');
    case 'user_approved': return i18n.t('uiCopy.plugin.external.executionApprovalUserApproved');
    case 'policy_approved': return i18n.t('uiCopy.plugin.external.executionApprovalPolicyApproved');
    case 'policy_blocked': return i18n.t('uiCopy.plugin.external.executionApprovalPolicyBlocked');
  }
}

function PostInstallFacts(props: {
  updateEligibility: ExternalPluginInspection['update_eligibility']['state'];
  committedEnableState?: NonNullable<ExternalPluginCommitResult['plugin']>['enable_state'];
}): JSX.Element {
  const i18n = useI18n();
  return <div class="space-y-1 text-xs text-muted-foreground" data-external-plugin-install-outcome>
    <Show when={props.committedEnableState === 'disabled_by_user'}><p>{i18n.t('uiCopy.plugin.disabled')}</p></Show>
    <p>{i18n.t(props.updateEligibility === 'automatic_eligible'
      ? 'uiCopy.plugin.external.automaticUpdates' : 'uiCopy.plugin.external.manualUpdates')}</p>
  </div>;
}

function CommitProgress(props: { operation: ExternalReviewOperation }): JSX.Element {
  const i18n = useI18n();
  return (
    <div role="status" class="space-y-4 rounded-card bg-[var(--floe-well)] p-5 animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none">
      <div class="flex items-center gap-3">
        <Loader2 class="h-5 w-5 shrink-0 animate-spin text-primary motion-reduce:animate-none" />
        <div>
          <div class="font-semibold">{reviewOperationProgressLabel(props.operation, i18n)}</div>
        </div>
      </div>
    </div>
  );
}

function SourceProvenanceReview(props: { provenance: ExternalPluginInspection['source_provenance'] }): JSX.Element {
  const i18n = useI18n();
  const facts = () => {
    const provenance = props.provenance;
    if (provenance.kind === 'package_url') {
      return [
        `${provenance.source_origin}${provenance.source_path}`,
        ...provenance.redirect_chain.map((hop) => `${hop.origin}${hop.path}`),
        `package_sha256=${provenance.package_sha256}`,
        `resolved_at=${provenance.resolved_at}`,
      ];
    }
    if (provenance.kind === 'github_repository') {
      return [
        provenance.repository_url,
        `repository_id=${provenance.repository_id}`,
        `release_id=${provenance.release_id}`,
        `asset_id=${provenance.asset_id}`,
        `owner=${provenance.owner}; repository=${provenance.repository}`,
        `release_tag=${provenance.release_tag ?? '-'}`,
        `asset_name=${provenance.asset_name ?? '-'}`,
        `resolved_commit_sha=${provenance.resolved_commit_sha}`,
        `package_sha256=${provenance.package_sha256}`,
        `resolved_at=${provenance.resolved_at}`,
      ];
    }
    return [
      `upload_id=${provenance.upload_id}`,
      `package_sha256=${provenance.package_sha256}`,
      `resolved_at=${provenance.resolved_at}`,
    ];
  };
  return (
    <div data-external-plugin-source-provenance>
      <div class="text-xs font-semibold uppercase text-muted-foreground">
        {i18n.t('uiCopy.plugin.external.source')}
      </div>
      <div class="mt-1 space-y-1">
        <For each={facts()}>
          {(fact, index) => (
            <code class="block break-all text-[11px] text-foreground">
              {index() === 0 ? fact : `-> ${fact}`}
            </code>
          )}
        </For>
      </div>
    </div>
  );
}

function securityCategoryLabel(category: SecurityCategory, i18n: ReturnType<typeof useI18n>): string {
  const keys: Record<SecurityCategory, Parameters<typeof i18n.t>[0]> = {
    permissions: 'uiCopy.plugin.external.permissions',
    methods: 'uiCopy.plugin.external.methods',
    capability_contracts: 'uiCopy.plugin.external.capabilityContracts',
    process: 'uiCopy.plugin.external.process',
    background: 'uiCopy.plugin.external.background',
    data_upgrade: 'uiCopy.plugin.external.dataUpgrade',
    workers: 'uiCopy.plugin.external.workers',
    network: 'uiCopy.plugin.external.network',
    storage: 'uiCopy.plugin.external.storage',
    secret_refs: 'uiCopy.plugin.external.secretRefs',
    core_actions: 'uiCopy.plugin.external.coreActions',
    intents: 'uiCopy.plugin.external.intents',
    surfaces: 'uiCopy.plugin.external.surfaces',
  };
  return i18n.t(keys[category]);
}

function securityCategoryPurpose(category: SecurityCategory, i18n: ReturnType<typeof useI18n>): string {
  const keys: Record<SecurityCategory, Parameters<typeof i18n.t>[0]> = {
    permissions: 'uiCopy.plugin.external.purpose.permissions',
    methods: 'uiCopy.plugin.external.purpose.methods',
    capability_contracts: 'uiCopy.plugin.external.purpose.capabilityContracts',
    process: 'uiCopy.plugin.external.purpose.process',
    background: 'uiCopy.plugin.external.purpose.background',
    data_upgrade: 'uiCopy.plugin.external.purpose.dataUpgrade',
    workers: 'uiCopy.plugin.external.purpose.workers',
    network: 'uiCopy.plugin.external.purpose.network',
    storage: 'uiCopy.plugin.external.purpose.storage',
    secret_refs: 'uiCopy.plugin.external.purpose.secretRefs',
    core_actions: 'uiCopy.plugin.external.purpose.coreActions',
    intents: 'uiCopy.plugin.external.purpose.intents',
    surfaces: 'uiCopy.plugin.external.purpose.surfaces',
  };
  return i18n.t(keys[category]);
}

function operationEffectLabel(effect: OperationEffectGroup, i18n: ReturnType<typeof useI18n>): string {
  const keys: Record<OperationEffectGroup, Parameters<typeof i18n.t>[0]> = {
    read: 'uiCopy.plugin.external.operationRead',
    write: 'uiCopy.plugin.external.operationWrite',
    execute: 'uiCopy.plugin.external.operationExecute',
    delete: 'uiCopy.plugin.external.operationDelete',
    admin: 'uiCopy.plugin.external.operationAdmin',
    other: 'uiCopy.plugin.external.operationOther',
  };
  return i18n.t(keys[effect]);
}

function list(values: readonly string[]): string {
  return values.length > 0 ? values.join(', ') : '-';
}

function fields(value: object): string {
  return Object.entries(value).map(([key, field]) => (
    `${key}=${Array.isArray(field) ? list(field.map(String)) : String(field)}`
  )).join('; ');
}

function resolveReviewOperation(
  updateItem?: PluginInventoryItem,
): ExternalReviewOperation {
  return updateItem?.pluginInstanceID ? 'update' : 'install';
}

function reviewOperationActionLabel(
  operation: ExternalReviewOperation,
  i18n: ReturnType<typeof useI18n>,
): string {
  switch (operation) {
    case 'install': return i18n.t('uiCopy.plugin.external.confirmInstall');
    case 'update': return i18n.t('uiCopy.plugin.external.confirmUpdate');
  }
}

function reviewOperationConfirmationTitle(
  operation: ExternalReviewOperation,
  i18n: ReturnType<typeof useI18n>,
): string {
  switch (operation) {
    case 'install': return i18n.t('uiCopy.plugin.external.confirmInstallTitle');
    case 'update': return i18n.t('uiCopy.plugin.external.confirmUpdateTitle');
  }
}

function reviewOperationProgressLabel(
  operation: ExternalReviewOperation,
  i18n: ReturnType<typeof useI18n>,
): string {
  switch (operation) {
    case 'install': return i18n.t('uiCopy.plugin.external.committing');
    case 'update': return i18n.t('uiCopy.plugin.external.updating');
  }
}

function reviewOperationCompletionKey(
  operation: ExternalReviewOperation,
): Parameters<ReturnType<typeof useI18n>['t']>[0] {
  switch (operation) {
    case 'install': return 'uiCopy.plugin.external.complete';
    case 'update': return 'uiCopy.plugin.external.updateComplete';
  }
}

function inspectionDecisionTitle(inspection: ExternalPluginInspection, i18n: ReturnType<typeof useI18n>): string {
  return i18n.t(inspectionBlocked(inspection) ? 'uiCopy.plugin.external.reviewPolicyBlocked' : 'uiCopy.plugin.external.declaredAccess');
}

function inspectionDecisionGuidance(inspection: ExternalPluginInspection, i18n: ReturnType<typeof useI18n>): string {
  return i18n.t(inspectionBlocked(inspection) ? 'uiCopy.plugin.external.policyBlockedGuidance' : 'uiCopy.plugin.external.declaredAccessGuidance');
}
