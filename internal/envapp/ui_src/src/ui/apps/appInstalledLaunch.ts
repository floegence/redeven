import type { I18nHelpers } from '../i18n';
import type { AppInventoryItem } from './appTypes';
import { presentApp } from './appPresentation';

/** Use the current Host projection; installation alone never proves startup access. */
export function installedAppLaunchAction(item?: AppInventoryItem) {
  if (!item) return 'unavailable';
  const presentation = presentApp(item);
  if (presentation.canOpenSurface) return 'open';
  switch (presentation.primaryAction) {
    case 'view_permissions': return 'permission';
    case 'view_policy': return 'policy';
    case 'enable': return 'disabled';
    case 'view_runtime': return 'runtime';
    default: return 'unavailable';
  }
}

export function installedAppLaunchLabel(item: AppInventoryItem | undefined, i18n: I18nHelpers) {
  switch (installedAppLaunchAction(item)) {
    case 'open': return i18n.t('common.actions.open');
    case 'permission': return i18n.t('uiCopy.app.reviewPermissions');
    case 'policy': return i18n.t('uiCopy.app.viewPolicyRestriction');
    case 'disabled': return i18n.t('uiCopy.app.enable');
    case 'runtime': return i18n.t('uiCopy.app.viewRuntimeRequirement');
    case 'unavailable': return i18n.t('uiCopy.app.continuity.retryAction');
  }
}
