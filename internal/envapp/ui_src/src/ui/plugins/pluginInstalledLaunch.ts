import type { I18nHelpers } from '../i18n';
import type { PluginInventoryItem } from './pluginTypes';
import { presentPlugin } from './pluginPresentation';

/** Use the current Host projection; installation alone never proves startup access. */
export function installedPluginLaunchAction(item?: PluginInventoryItem) {
  if (!item) return 'unavailable';
  const presentation = presentPlugin(item);
  if (presentation.canOpenSurface) return 'open';
  switch (presentation.primaryAction) {
    case 'view_permissions': return 'permission';
    case 'view_policy': return 'policy';
    case 'enable': return 'disabled';
    case 'view_runtime': return 'runtime';
    default: return 'unavailable';
  }
}

export function installedPluginLaunchLabel(item: PluginInventoryItem | undefined, i18n: I18nHelpers) {
  switch (installedPluginLaunchAction(item)) {
    case 'open': return i18n.t('common.actions.open');
    case 'permission': return i18n.t('uiCopy.plugin.reviewPermissions');
    case 'policy': return i18n.t('uiCopy.plugin.viewPolicyRestriction');
    case 'disabled': return i18n.t('uiCopy.plugin.enable');
    case 'runtime': return i18n.t('uiCopy.plugin.viewRuntimeRequirement');
    case 'unavailable': return i18n.t('uiCopy.plugin.continuity.retryAction');
  }
}
