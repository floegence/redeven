import type { I18nHelpers } from '../i18n';

export function humanizeTechnicalIdentifier(value: string): string {
  const normalized = value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._:/@-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized ? normalized.charAt(0).toLocaleUpperCase() + normalized.slice(1) : value;
}

/** Product copy for supported contracts, never permission classification. */
export function capabilityPermissionCopy(id: string, i18n: I18nHelpers) {
  switch (id) {
    case 'agent.conversation.library.send': return { label: i18n.t('uiCopy.plugin.permission.flowerLibrarySend.label'), description: i18n.t('uiCopy.plugin.permission.flowerLibrarySend.description') };
    case 'agent.conversation.library.create': return { label: i18n.t('uiCopy.plugin.permission.flowerLibraryCreate.label'), description: i18n.t('uiCopy.plugin.permission.flowerLibraryCreate.description') };
    case 'agent.conversation.library.manage': return { label: i18n.t('uiCopy.plugin.permission.flowerLibraryManage.label'), description: i18n.t('uiCopy.plugin.permission.flowerLibraryManage.description') };
    case 'agent.conversation.attachment.read': return { label: i18n.t('uiCopy.plugin.permission.flowerAttachmentRead.label'), description: i18n.t('uiCopy.plugin.permission.flowerAttachmentRead.description') };
    case 'agent.conversation.library.read': return { label: i18n.t('uiCopy.plugin.permission.flowerLibraryRead.label'), description: i18n.t('uiCopy.plugin.permission.flowerLibraryRead.description') };
    case 'agent.conversation.read': return { label: i18n.t('uiCopy.plugin.permission.flowerRead.label'), description: i18n.t('uiCopy.plugin.permission.flowerRead.description') };
    case 'agent.conversation.manage': return { label: i18n.t('uiCopy.plugin.permission.flowerManage.label'), description: i18n.t('uiCopy.plugin.permission.flowerManage.description') };
    case 'agent.conversation.execute': return { label: i18n.t('uiCopy.plugin.permission.flowerExecute.label'), description: i18n.t('uiCopy.plugin.permission.flowerExecute.description') };
    default: return undefined;
  }
}
