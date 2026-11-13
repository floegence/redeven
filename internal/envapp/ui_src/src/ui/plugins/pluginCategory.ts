import type { PluginCategory } from '@floegence/redevplugin-contracts';
import type { EnvAppTranslationKey, I18nHelpers } from '../i18n';

const categoryKeys = {
  development: 'uiCopy.plugin.categoryDevelopment',
  infrastructure: 'uiCopy.plugin.categoryInfrastructure',
  utilities: 'uiCopy.plugin.categoryUtilities',
  data: 'uiCopy.plugin.categoryData',
  collaboration: 'uiCopy.plugin.categoryCollaboration',
  productivity: 'uiCopy.plugin.categoryProductivity',
  games: 'uiCopy.plugin.categoryGames',
  lifestyle: 'uiCopy.plugin.categoryLifestyle',
  health: 'uiCopy.plugin.categoryHealth',
  education: 'uiCopy.plugin.categoryEducation',
  finance: 'uiCopy.plugin.categoryFinance',
  media: 'uiCopy.plugin.categoryMedia',
  other: 'uiCopy.plugin.categoryOther',
} satisfies Record<PluginCategory, EnvAppTranslationKey>;

export function pluginCategoryLabel(category: PluginCategory, i18n: I18nHelpers): string {
  return i18n.t(categoryKeys[category]);
}
