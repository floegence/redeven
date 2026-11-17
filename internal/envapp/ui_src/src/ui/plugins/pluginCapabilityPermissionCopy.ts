import type { I18nHelpers } from '../i18n';

/** Product copy for supported contracts, never permission classification. */
export function capabilityPermissionCopy(id: string, i18n: I18nHelpers) {
  switch (id) {
    case 'agent.conversation.read': return { label: i18n.t('uiCopy.plugin.permission.flowerRead.label'), description: i18n.t('uiCopy.plugin.permission.flowerRead.description') };
    case 'agent.conversation.manage': return { label: i18n.t('uiCopy.plugin.permission.flowerManage.label'), description: i18n.t('uiCopy.plugin.permission.flowerManage.description') };
    case 'agent.conversation.execute': return { label: i18n.t('uiCopy.plugin.permission.flowerExecute.label'), description: i18n.t('uiCopy.plugin.permission.flowerExecute.description') };
    default: return undefined;
  }
}
