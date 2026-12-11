import { Download, Search, Wand } from '@floegence/floe-webapp-core/icons';
import type { I18nHelpers } from '../i18n';

export type AppAddActions = {
  onCreate?: () => void;
  onMarket: () => void;
  onInstall: () => void;
};

export function appAddActions(i18n: I18nHelpers, actions: AppAddActions) {
  return [
    ...(actions.onCreate ? [{ id: 'create', label: i18n.t('uiCopy.app.creationTitle'), icon: Wand, onSelect: actions.onCreate }] : []),
    { id: 'market', label: i18n.t('uiCopy.app.installFromMarket'), icon: Search, onSelect: actions.onMarket },
    { id: 'install', label: i18n.t('uiCopy.app.installFromSource'), icon: Download, onSelect: actions.onInstall },
  ];
}
