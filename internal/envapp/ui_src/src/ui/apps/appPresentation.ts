import type { AppInstallExecutionProjection, AppInventoryItem, AppPendingCommandType } from './appTypes';
import type { I18nHelpers } from '../i18n';

export const PLUGIN_MOBILE_TOUCH_TARGET_CLASS = 'min-h-[46px] min-w-[46px] sm:min-h-0 sm:min-w-0';
// Floe supplies an inline 100% ceiling. Respect its containing panel as well
// as the viewport and keep long permission reviews compact on large screens.
export const PLUGIN_PACKAGE_DIALOG_HEIGHT = 'max-h-[min(100%,calc(100dvh-2rem),38rem)]!';
export const PLUGIN_PACKAGE_DIALOG_CLASS = `${PLUGIN_PACKAGE_DIALOG_HEIGHT} h-auto w-[calc(100vw-2rem)] max-w-[34rem] rounded-xl bg-background text-foreground`;
export const PLUGIN_ENTER_MOTION_CLASS = 'redeven-plugin-motion redeven-plugin-enter-up animate-in fade-in duration-200 ease-out motion-reduce:animate-none';
export const PLUGIN_PRESS_MOTION_CLASS = 'redeven-plugin-motion transition-[background-color,border-color,color,box-shadow,opacity] duration-120 ease-out motion-reduce:transition-none';
export const PLUGIN_UPDATE_ACTION_CLASS = 'bg-[var(--redeven-status-info-foreground)] text-[var(--background)] enabled:hover:bg-[color-mix(in_srgb,var(--redeven-status-info-foreground)_88%,var(--foreground))]';

export type AppPrimaryAction =
  | 'install'
  | 'enable'
  | 'open'
  | 'review_update'
  | 'view_permissions'
  | 'view_policy'
  | 'view_runtime'
  | 'view_attention'
  | 'view_diagnostics'
  | 'view_details';

export type AppPresentation = Readonly<{
  primaryAction: AppPrimaryAction;
  tone: 'neutral' | 'success' | 'warning' | 'error' | 'info';
  canOpenSurface: boolean;
  canDisable: boolean;
  updateEntry?: 'remote' | 'draft' | 'file';
  canUninstall: boolean;
}>;

export function presentApp(item: AppInventoryItem): AppPresentation {
  const installed = Boolean(item.appInstanceID);
  const executionBlocked = item.externalPackage?.executionApproval.state === 'policy_blocked'
    || item.externalPackage?.executionApproval.state === 'pending';
  const lifecycleAllowsOpening = item.lifecycleState === 'enabled' && (!item.runtimeRecovery || item.runtimeRecovery.state === 'ready');
  const updateEntry = !installed || executionBlocked ? undefined : item.canCheckForUpdate ? 'remote'
    : item.draftID ? 'draft' : item.externalPackage ? 'file' : undefined;
  const attentionBlocksOpening = item.attentionReason === 'catalog_revoked'
    || item.attentionReason === 'catalog_disabled'
    || item.attentionReason === 'policy_restricted'
    || item.attentionReason === 'permission_required'
    || item.attentionReason === 'runtime_missing'
    || item.attentionReason === 'diagnostic_error'
    || item.attentionReason === 'install_unavailable';
  const canOpen = installed
    && lifecycleAllowsOpening
    && Boolean(item.defaultLaunchTarget)
    && !executionBlocked
    && !attentionBlocksOpening;

  let primaryAction: AppPrimaryAction;
  let tone: AppPresentation['tone'];
  if (executionBlocked || item.attentionReason === 'catalog_revoked' || item.attentionReason === 'catalog_disabled') {
    primaryAction = 'view_attention';
    tone = 'error';
  } else if (!installed) {
    primaryAction = item.lifecycleState === 'not_installed' ? 'install' : 'view_details';
    tone = item.lifecycleState === 'not_installed' ? 'neutral' : 'warning';
  } else if (item.attentionReason === 'policy_restricted') {
    primaryAction = 'view_policy';
    tone = 'warning';
  } else if (item.runtimeRecovery?.state === 'recovering') {
    primaryAction = 'view_details';
    tone = 'neutral';
  } else if (item.runtimeRecovery?.action === 'review_permissions') {
    primaryAction = 'view_permissions';
    tone = 'warning';
  } else if (item.runtimeRecovery?.action === 'contact_admin') {
    primaryAction = 'view_attention';
    tone = 'warning';
  } else if (updateEntry && (item.hasUpdate || item.runtimeRecovery?.action === 'update')) {
    primaryAction = 'review_update';
    tone = 'info';
  } else if (item.runtimeRecovery?.state === 'failed') {
    primaryAction = 'view_runtime';
    tone = 'warning';
  } else if (item.attentionReason === 'permission_required') {
    primaryAction = 'view_permissions';
    tone = 'warning';
  } else if (item.attentionReason === 'runtime_missing') {
    primaryAction = 'view_runtime';
    tone = 'warning';
  } else if (item.attentionReason === 'diagnostic_error' || item.attentionReason === 'install_unavailable') {
    primaryAction = 'view_diagnostics';
    tone = 'warning';
  } else if (item.lifecycleState === 'disabled' || item.lifecycleState === 'installed') {
    primaryAction = item.canEnable ? 'enable' : 'view_details';
    tone = 'neutral';
  } else if (item.lifecycleState === 'enabled' && item.defaultLaunchTarget) {
    primaryAction = 'open';
    tone = 'success';
  } else {
    primaryAction = 'view_details';
    tone = item.lifecycleState === 'enabled' ? 'warning' : 'neutral';
  }

  return Object.freeze({
    primaryAction,
    tone,
    canOpenSurface: canOpen,
    canDisable: installed && Boolean(item.canDisable),
    updateEntry,
    canUninstall: installed,
  });
}

export function appLifecycleLabel(item: AppInventoryItem, i18n: I18nHelpers): string {
  switch (item.lifecycleState) {
    case 'not_installed': return i18n.t('uiCopy.app.available');
    case 'installed': return i18n.t('uiCopy.app.installed');
    case 'enabled': return i18n.t('uiCopy.app.enabled');
    case 'disabled': return i18n.t('uiCopy.app.disabled');
    case 'needs_attention': return i18n.t('uiCopy.app.needsAttention');
    default: return i18n.t('uiCopy.app.unavailable');
  }
}

export function appPendingCommandLabel(
  command: AppPendingCommandType,
  i18n: I18nHelpers,
  installObservation?: AppInstallExecutionProjection['observation'],
): string {
  switch (command) {
    case 'install': return i18n.t(installObservation === 'finalizing'
      ? 'uiCopy.app.installOperation.finalizing'
      : 'uiCopy.app.installOperation.starting');
    case 'update': return i18n.t('uiCopy.app.lifecycleOperation.updating');
    case 'enable': return i18n.t('uiCopy.app.lifecycleOperation.enabling');
    case 'disable': return i18n.t('uiCopy.app.lifecycleOperation.disabling');
    case 'uninstall': return i18n.t('uiCopy.app.lifecycleOperation.uninstalling');
    case 'grant_permission': return i18n.t('uiCopy.app.lifecycleOperation.grantingPermission');
    case 'revoke_permission': return i18n.t('uiCopy.app.lifecycleOperation.revokingPermission');
    case 'open_surface': return i18n.t('uiCopy.app.lifecycleOperation.opening');
  }
}

/** Labels which may replace a primary action while the host completes a lifecycle command. */
export function appPendingActionLabels(i18n: I18nHelpers): string[] {
  return (['install', 'enable', 'disable', 'uninstall', 'grant_permission', 'revoke_permission', 'open_surface'] as const)
    .flatMap(command => command === 'install'
      ? [appPendingCommandLabel(command, i18n), appPendingCommandLabel(command, i18n, 'finalizing')]
      : [appPendingCommandLabel(command, i18n)]);
}

export function appSourceLabel(item: AppInventoryItem, i18n: I18nHelpers): string {
  if (item.sourceKind === 'file') return i18n.t('uiCopy.app.external.packageFile');
  if (item.sourceKind === 'draft') return i18n.t('uiCopy.app.localCreation');
  return i18n.t(item.sourceKind === 'official' ? 'uiCopy.app.official' : 'uiCopy.app.community');
}

export function updateEntryLabel(item: AppInventoryItem, i18n: I18nHelpers, review = false): string {
  const entry = presentApp(item).updateEntry;
  if (entry === 'file') return i18n.t('uiCopy.app.updateFromFile');
  if (entry === 'draft') return i18n.t('uiCopy.app.editDraft');
  return i18n.t(review ? 'uiCopy.app.reviewUpdate' : 'uiCopy.app.checkForUpdate');
}
