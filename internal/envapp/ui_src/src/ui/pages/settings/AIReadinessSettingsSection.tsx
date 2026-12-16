import { StableText, Button, Input } from '@floegence/floe-webapp-core/ui';
import { writeTextToClipboard } from '../../utils/clipboard';
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup } from 'solid-js';
import { AlertTriangle, Check, Copy, RefreshIcon, Stop, Trash } from '@floegence/floe-webapp-core/icons';

import { useI18n } from '../../i18n';
import type { AIReadinessController } from '../../flower/aiReadiness';
import { createAIReadinessPresentation } from '../../flower/aiReadinessPresentation';
import { fetchLocalApiJSON } from '../../services/localApi';
import { formatUnknownError } from '../../maintenance/shared';
import { SettingsList, SettingsPill, SettingsSection, SettingRow } from './SettingsPrimitives';
import { ConfirmDialog } from '../../primitives/EnvAppModal';
import { SettingsSelect } from './SettingsSelect';

type OrphanRootItem = Readonly<{ thread_id: string; phase: string; status: string; can_append_message: boolean; recoverable: boolean }>;
type OrphanRootReview = Readonly<{ issue_count: number; items: readonly OrphanRootItem[] }>;
type AdoptionDraft = Readonly<{ endpoint_id: string; namespace_public_id: string; model_id: string; permission_type: string; working_dir: string }>;
type AdoptionModelOption = Readonly<{ id: string; label: string }>;

type AIReadinessSettingsSectionProps = Readonly<{
  controller: AIReadinessController;
  canAdmin?: boolean;
  endpointID?: string;
  namespacePublicID?: string;
  modelID?: string;
  modelOptions?: readonly AdoptionModelOption[];
  permissionType?: string;
  workingDir?: string;
}>;

export function AIReadinessSettingsSection(props: AIReadinessSettingsSectionProps) {
  const i18n = useI18n();
  const presentation = createMemo(() => createAIReadinessPresentation(props.controller.snapshot(), i18n, { canRetryGeneration: props.canAdmin }));
  const [diagnosticsOpen, setDiagnosticsOpen] = createSignal(false);
  const [copyPending, setCopyPending] = createSignal(false);
  const [copied, setCopied] = createSignal(false);
  const [copyFailed, setCopyFailed] = createSignal(false);
  const [review, setReview] = createSignal<OrphanRootReview | null>(null);
  const [reviewLoading, setReviewLoading] = createSignal(false);
  const [reviewError, setReviewError] = createSignal<string | null>(null);
  const [drafts, setDrafts] = createSignal<Record<string, AdoptionDraft>>({});
  const [actionPending, setActionPending] = createSignal<string | null>(null);
  const [deleteConfirmID, setDeleteConfirmID] = createSignal<string | null>(null);
  let adminEpoch = 0;

  const canReview = createMemo(() => !!props.canAdmin && props.controller.snapshot().state === 'degraded');
  const hasCurrentAdminAccess = (epoch: number): boolean => canReview() && epoch === adminEpoch;
  const busy = () => !!actionPending() || reviewLoading() || props.controller.loading();
  onCleanup(() => { adminEpoch += 1; });

  // A retained or refreshed review never carries authority to a different owner.
  createEffect(() => {
    void canReview();
    void props.endpointID;
    void props.namespacePublicID;
    adminEpoch += 1;
    setReview(null);
    setReviewLoading(false);
    setReviewError(null);
    setDrafts({});
    setActionPending(null);
    setDeleteConfirmID(null);
  });

  createEffect(() => {
    void props.controller.snapshot();
    void props.modelID;
    void props.permissionType;
    void props.workingDir;
    void props.controller.loading();
    setDeleteConfirmID(null);
  });

  const defaultDraft = (): AdoptionDraft => ({
    endpoint_id: String(props.endpointID ?? '').trim(),
    namespace_public_id: String(props.namespacePublicID ?? '').trim(),
    model_id: String(props.modelID ?? '').trim(),
    permission_type: String(props.permissionType ?? 'approval_required').trim(),
    working_dir: String(props.workingDir ?? '').trim(),
  });
  const modelOptions = createMemo(() => {
    const configured = (props.modelOptions ?? []).filter((option) => option.id.trim());
    const current = String(props.modelID ?? '').trim();
    if (!current || configured.some((option) => option.id === current)) return configured;
    return [{ id: current, label: current }, ...configured];
  });

  const loadReview = async (): Promise<void> => {
    if (!canReview() || reviewLoading()) return;
    setDeleteConfirmID(null);
    const requestEpoch = adminEpoch;
    setReviewLoading(true);
    setReviewError(null);
    try {
      const next = await fetchLocalApiJSON<OrphanRootReview>('/_redeven_proxy/api/ai/maintenance/orphan_roots', { method: 'GET' });
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      setReview(next);
      setDrafts((current) => Object.fromEntries(next.items.map((item) => [item.thread_id, current[item.thread_id] ?? defaultDraft()])));
    } catch (error) {
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      setReviewError(formatUnknownError(error) || i18n.t('aiReadiness.settings.reviewFailed'));
    } finally {
      if (hasCurrentAdminAccess(requestEpoch)) setReviewLoading(false);
    }
  };

  const updateDraft = (threadID: string, field: keyof AdoptionDraft, value: string): void => {
    if (!canReview() || busy()) return;
    setDeleteConfirmID(null);
    setDrafts((current) => ({ ...current, [threadID]: { ...(current[threadID] ?? defaultDraft()), [field]: value } }));
  };

  const adopt = async (threadID: string): Promise<void> => {
    const draft = drafts()[threadID] ?? defaultDraft();
    if (!canReview() || busy() || Object.values(draft).some((value) => !String(value).trim())) return;
    setDeleteConfirmID(null);
    const requestEpoch = adminEpoch;
    setActionPending(threadID);
    setReviewError(null);
    try {
      await fetchLocalApiJSON('/_redeven_proxy/api/ai/maintenance/orphan_roots/adopt', {
        method: 'POST', body: JSON.stringify({ thread_id: threadID, ...draft }),
      });
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      await props.controller.refresh();
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      await loadReview();
    } catch (error) {
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      setReviewError(formatUnknownError(error) || i18n.t('aiReadiness.settings.adoptFailed'));
    } finally {
      if (hasCurrentAdminAccess(requestEpoch)) setActionPending(null);
    }
  };

  const deleteRoot = async (): Promise<void> => {
    const threadID = deleteConfirmID();
    if (!threadID || !canReview() || busy() || !review()?.items.some(item => item.thread_id === threadID)) return;
    const requestEpoch = adminEpoch;
    setActionPending(threadID);
    setReviewError(null);
    try {
      await fetchLocalApiJSON('/_redeven_proxy/api/ai/maintenance/orphan_roots/delete', {
        method: 'POST', body: JSON.stringify({ thread_id: threadID }),
      });
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      setDeleteConfirmID(null);
      await props.controller.refresh();
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      await loadReview();
    } catch (error) {
      if (!hasCurrentAdminAccess(requestEpoch)) return;
      setDeleteConfirmID(null);
      setReviewError(formatUnknownError(error) || i18n.t('aiReadiness.settings.deleteFailed'));
    } finally {
      if (hasCurrentAdminAccess(requestEpoch)) setActionPending(null);
    }
  };

  const threadState = (value: string) => {
    switch (value) {
      case 'idle': return i18n.t('flowerSurface.threadList.statusIdle');
      case 'running': return i18n.t('flowerSurface.threadList.statusRunning');
      case 'waiting_user': return i18n.t('flowerSurface.threadList.statusWaitingUser');
      case 'waiting_approval': return i18n.t('flowerSurface.threadList.statusWaitingApproval');
      case 'success': return i18n.t('flowerSurface.threadList.statusSuccess');
      case 'failed': return i18n.t('flowerSurface.threadList.statusFailed');
      case 'canceled': return i18n.t('flowerSurface.threadList.statusCanceled');
      case 'read_only': return i18n.t('flowerSurface.threadList.statusReadOnly');
      default: return value;
    }
  };

  const statusLabel = createMemo(() => {
    if (props.controller.loading()) return i18n.t('aiReadiness.settings.refreshing');
    if (presentation().mode === 'ready') return i18n.t('aiReadiness.settings.noIssue');
    return presentation().title;
  });

  const statusTone = createMemo<'success' | 'warning' | 'danger'>(() => (
    presentation().mode === 'ready'
      ? 'success'
      : presentation().tone === 'danger'
        ? 'danger'
        : 'warning'
  ));

  const copyDiagnostics = async (): Promise<void> => {
    if (copyPending()) return;
    setCopyPending(true);
    setCopied(false);
    setCopyFailed(false);
    try {
      await writeTextToClipboard(presentation().diagnosticText);
      setCopied(true);
    } catch {
      setCopyFailed(true);
    } finally {
      setCopyPending(false);
    }
  };

  return (
    <SettingsSection
      variant="page"
      title={i18n.t('aiReadiness.settings.title')}
    >
      <SettingsList class="ai-readiness-settings">
        <SettingRow
          title={i18n.t('aiReadiness.settings.floretStoreTitle')}
          tone={statusTone()}
          control={<div class="flex flex-wrap items-center justify-end gap-2">
            <SettingsPill tone={statusTone()}>{statusLabel()}</SettingsPill>
            <Show when={presentation().primaryAction === 'stop'}>
              <Button size="sm" variant="outline" icon={Stop} onClick={() => void props.controller.stop()}>
                {i18n.t('aiReadiness.startup.stop')}
              </Button>
            </Show>
            <Show when={presentation().primaryAction === 'retry' || presentation().secondaryAction === 'retry'}>
              <Button size="sm" variant="outline" icon={RefreshIcon} disabled={props.controller.retryPending()}
                aria-busy={props.controller.retryPending() || undefined} onClick={() => void props.controller.retry()}>
                <StableText reserve={[i18n.t('aiReadiness.startup.prepareAgain'), i18n.t('aiReadiness.actions.retry')]}>{props.controller.snapshot().state === 'stopped' ? i18n.t('aiReadiness.startup.prepareAgain') : i18n.t('aiReadiness.actions.retry')}</StableText>
              </Button>
            </Show>
            <Button size="icon" variant="ghost" icon={RefreshIcon}
              aria-label={props.controller.loading() ? i18n.t('aiReadiness.settings.refreshing') : i18n.t('common.actions.refresh')}
              disabled={busy() || props.controller.retryPending()}
              data-pending={props.controller.loading() || undefined}
              aria-busy={props.controller.loading() || undefined} onClick={() => void props.controller.refresh()} />
          </div>}
        >
          <Show when={presentation().mode !== 'ready' && presentation().mode !== 'busy'}>
            <p class="mt-3 text-xs leading-relaxed text-muted-foreground">{presentation().description}</p>
          </Show>
        </SettingRow>
        <SettingRow title={i18n.t('aiReadiness.diagnostics.title')}
          control={<div class="flex flex-wrap items-center justify-end gap-2">
            <Show when={canReview()}>
              <Button size="sm" variant="outline" icon={AlertTriangle} disabled={busy()}
                aria-busy={reviewLoading() || undefined} onClick={() => void loadReview()}>
                <StableText reserve={[i18n.t('aiReadiness.settings.reviewing'), i18n.t('aiReadiness.actions.reviewIssues')]}>{reviewLoading() ? i18n.t('aiReadiness.settings.reviewing') : i18n.t('aiReadiness.actions.reviewIssues')}</StableText>
              </Button>
            </Show>
            <Button size="sm" variant="outline" aria-expanded={diagnosticsOpen()}
              onClick={() => { setDiagnosticsOpen(open => !open); setCopied(false); }}>
              {diagnosticsOpen() ? i18n.t('aiReadiness.actions.hideDiagnostics') : i18n.t('aiReadiness.actions.showDiagnostics')}
            </Button>
          </div>}
        >
          <Show when={diagnosticsOpen()}>
            <div class="mt-3 border-t border-border pt-3" data-testid="ai-readiness-settings-diagnostics">
              <p class="text-xs leading-relaxed text-muted-foreground">{i18n.t('aiReadiness.diagnostics.description')}</p>
              <dl class="mt-3 divide-y divide-border border-y border-border">
                <For each={presentation().diagnosticRows}>{(row) => (
                  <div class="grid min-w-0 grid-cols-[minmax(7.5rem,0.8fr)_minmax(0,1fr)] gap-4 py-2 text-xs max-[420px]:grid-cols-1 max-[420px]:gap-1">
                    <dt class="text-muted-foreground">{row.label}</dt>
                    <dd class="min-w-0 break-words font-semibold text-foreground">{row.value}</dd>
                  </div>
                )}</For>
              </dl>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="redeven-copy-action mt-3"
                data-copied={copied() || undefined}
                disabled={copyPending()}
                aria-busy={copyPending() ? 'true' : undefined}
                data-pending={copyPending() ? 'true' : undefined}
                onClick={() => void copyDiagnostics()}
              >
                <Show when={copied()} fallback={<Copy class="h-4 w-4" aria-hidden="true" />}>
                  <Check class="h-4 w-4" aria-hidden="true" />
                </Show>
                <span><StableText reserve={[i18n.t('aiReadiness.actions.copyingDiagnostics'), i18n.t('aiReadiness.actions.copyDiagnosticsFailed'), i18n.t('aiReadiness.actions.diagnosticsCopied'), i18n.t('aiReadiness.actions.copyDiagnostics')]}>{copyPending()
                  ? i18n.t('aiReadiness.actions.copyingDiagnostics')
                  : copyFailed()
                    ? i18n.t('aiReadiness.actions.copyDiagnosticsFailed')
                  : copied()
                    ? i18n.t('aiReadiness.actions.diagnosticsCopied')
                    : i18n.t('aiReadiness.actions.copyDiagnostics')}</StableText></span>
              </Button>
              <Show when={copied() || copyFailed()}>
                <span class="sr-only" role="status">
                  {copyFailed()
                    ? i18n.t('aiReadiness.actions.copyDiagnosticsFailed')
                    : i18n.t('aiReadiness.actions.diagnosticsCopied')}
                </span>
              </Show>
            </div>
          </Show>
          <Show when={props.canAdmin && reviewError()}>{(message) => <p role="alert" class="mt-3 text-xs text-destructive">{message()}</p>}</Show>
          <Show when={props.canAdmin && review()}>{(loaded) => (
            <div class="mt-3 border-t border-border pt-3" data-testid="ai-orphan-root-review">
              <div class="flex items-center justify-between gap-3">
                <p class="text-xs font-semibold text-foreground">{i18n.t('aiReadiness.settings.reviewTitle')}</p>
                <SettingsPill tone={loaded().issue_count > 0 ? 'warning' : 'success'}>{String(loaded().issue_count)}</SettingsPill>
              </div>
              <Show when={loaded().items.length > 0} fallback={<p class="mt-2 text-xs text-muted-foreground">{i18n.t('aiReadiness.settings.reviewClear')}</p>}>
                <div class="mt-3 divide-y divide-border border-y border-border">
                  <For each={loaded().items}>{(item) => {
                    const draft = () => drafts()[item.thread_id] ?? defaultDraft();
                    const directoryID = createUniqueId();
                    return (
                      <section class="py-3" data-orphan-thread-id={item.thread_id}>
                        <div class="flex min-w-0 items-center justify-between gap-3">
                          <code class="min-w-0 break-all text-xs font-semibold text-foreground">{item.thread_id}</code>
                          <span class="shrink-0 text-xs text-muted-foreground">{[...new Set([item.phase, item.status])].map(threadState).join(' / ')}</span>
                        </div>
                        <dl class="mt-3 grid grid-cols-2 gap-3 text-xs max-[600px]:grid-cols-1">
                          <div class="min-w-0"><dt class="text-muted-foreground">{i18n.t('aiReadiness.settings.endpoint')}</dt>
                            <dd class="mt-1 select-text break-all font-mono">{draft().endpoint_id || i18n.t('settings.connection.notProvided')}</dd></div>
                          <div class="min-w-0"><dt class="text-muted-foreground">{i18n.t('aiReadiness.settings.namespace')}</dt>
                            <dd class="mt-1 select-text break-all font-mono">{draft().namespace_public_id || i18n.t('settings.connection.notProvided')}</dd></div>
                        </dl>
                        <div class="mt-4 grid grid-cols-2 gap-3 text-xs max-[600px]:grid-cols-1">
                          <div class="grid min-w-0 gap-1.5">
                            <span class="font-medium">{i18n.t('aiReadiness.settings.model')}</span>
                            <SettingsSelect section="flower_recovery" class="w-full min-w-0" ariaLabel={i18n.t('aiReadiness.settings.model')}
                              disabled={busy()} value={draft().model_id} options={modelOptions().map(option => ({ value: option.id, label: option.label }))}
                              onChange={value => updateDraft(item.thread_id, 'model_id', value)} />
                          </div>
                          <div class="grid min-w-0 gap-1.5">
                            <span class="font-medium">{i18n.t('aiReadiness.settings.permission')}</span>
                            <SettingsSelect section="flower_recovery" class="w-full min-w-0" ariaLabel={i18n.t('aiReadiness.settings.permission')}
                              disabled={busy()} value={draft().permission_type} onChange={value => updateDraft(item.thread_id, 'permission_type', value)}
                              options={[
                                { value: 'readonly', label: i18n.t('flowerSettings.permissionReadonlyTitle') },
                                { value: 'approval_required', label: i18n.t('flowerSettings.permissionApprovalRequiredTitle') },
                                { value: 'workspace', label: i18n.t('flowerSurface.settings.permissionWorkspaceLabel') },
                                { value: 'auto_approval', label: i18n.t('flowerSurface.settings.permissionAutoApprovalLabel') },
                                { value: 'full_access', label: i18n.t('flowerSettings.permissionFullAccessTitle') },
                              ]} />
                          </div>
                          <div class="col-span-full grid min-w-0 gap-1.5">
                            <label class="font-medium" for={directoryID}>{i18n.t('aiReadiness.settings.workingDirectory')}</label>
                            <Input class="w-full min-w-0 font-mono" id={directoryID} disabled={busy()} value={draft().working_dir}
                              onInput={event => updateDraft(item.thread_id, 'working_dir', event.currentTarget.value)} />
                          </div>
                        </div>
                        <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
                          <Button size="sm" variant="primary" disabled={busy() || Object.values(draft()).some(value => !value.trim())}
                            onClick={() => void adopt(item.thread_id)}>{i18n.t('aiReadiness.settings.adopt')}</Button>
                          <Button size="sm" variant="ghost-destructive" icon={Trash} disabled={busy()}
                            onClick={() => setDeleteConfirmID(item.thread_id)}>{i18n.t('common.actions.delete')}</Button>
                        </div>
                      </section>
                    );
                  }}</For>
                </div>
              </Show>
            </div>
          )}</Show>
        </SettingRow>
      </SettingsList>
      <ConfirmDialog open={canReview() && !!deleteConfirmID()} title={i18n.t('aiReadiness.settings.confirmDelete')}
        onOpenChange={open => { if (!open && !actionPending()) setDeleteConfirmID(null); }}
        variant="destructive" loading={!!actionPending()} confirmText={i18n.t('common.actions.delete')}
        cancelText={i18n.t('common.actions.cancel')} onConfirm={() => void deleteRoot()}>
        <code class="mb-3 block select-text break-all text-xs font-semibold">{deleteConfirmID()}</code>
        <p>{i18n.t('settingsDesign.deleteOrphanWarning')}</p>
      </ConfirmDialog>
    </SettingsSection>
  );
}
