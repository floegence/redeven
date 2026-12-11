import type { AppCategory } from '@floegence/redevplugin-contracts';
import type { EnvAppTranslationKey, I18nHelpers } from '../i18n';

const categoryKeys = {
  development: 'uiCopy.app.categoryDevelopment',
  infrastructure: 'uiCopy.app.categoryInfrastructure',
  utilities: 'uiCopy.app.categoryUtilities',
  data: 'uiCopy.app.categoryData',
  collaboration: 'uiCopy.app.categoryCollaboration',
  productivity: 'uiCopy.app.categoryProductivity',
  games: 'uiCopy.app.categoryGames',
  lifestyle: 'uiCopy.app.categoryLifestyle',
  health: 'uiCopy.app.categoryHealth',
  education: 'uiCopy.app.categoryEducation',
  finance: 'uiCopy.app.categoryFinance',
  media: 'uiCopy.app.categoryMedia',
  other: 'uiCopy.app.categoryOther',
} satisfies Record<AppCategory, EnvAppTranslationKey>;

export function appCategoryLabel(category: AppCategory, i18n: I18nHelpers): string {
  return i18n.t(categoryKeys[category]);
}
