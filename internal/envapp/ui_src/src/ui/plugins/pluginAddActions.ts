import { Download, Search, Wand } from '@floegence/floe-webapp-core/icons';
import type { I18nHelpers } from '../i18n';

export type PluginAddActions = {
  onCreate?: () => void;
  onMarket: () => void;
  onInstall: () => void;
};

export function pluginAddActions(i18n: I18nHelpers, actions: PluginAddActions) {
  return [
    ...(actions.onCreate ? [{ id: 'create', label: i18n.t('uiCopy.plugin.creationTitle'), icon: Wand, onSelect: actions.onCreate }] : []),
    { id: 'market', label: i18n.t('uiCopy.plugin.installFromMarket'), icon: Search, onSelect: actions.onMarket },
    { id: 'install', label: i18n.t('uiCopy.plugin.installFromSource'), icon: Download, onSelect: actions.onInstall },
  ];
}
