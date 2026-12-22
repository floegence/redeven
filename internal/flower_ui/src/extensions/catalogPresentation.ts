import type { AgentPluginPackage } from './agentPluginTypes';
import type { ExtensionI18n } from './context';
import { builtinSkills } from './skillsMessages';
import type { SkillCatalogEntry } from './types';

export function skillScope(scope: string): string {
  const value = String(scope ?? '').trim().toLowerCase();
  return value === 'system' ? 'system_bundle' : value;
}

export function skillPresentation(item: SkillCatalogEntry, i18n: ExtensionI18n, cliAgentsID?: string) {
  const scope = skillScope(item.scope);
  const icon = scope === 'system_bundle' ? builtinSkills.get(item.name) : undefined;
  if (icon) return { icon, title: i18n.t('skillsSettings.' + icon), summary: i18n.t('skillsSettings.' + icon + 'Summary') };
  const title = item.plugin_id ? item.name.split('/').at(-1) || item.name : item.name;
  if (scope === 'agent_plugin' && cliAgentsID && item.plugin_id === cliAgentsID && title === 'cli-agents') {
    return { title, summary: i18n.t('plugins.cliAgentsSkill'), icon: 'cli' as const };
  }
  return { title, summary: item.description || i18n.t('skillsSettings.noDescription') };
}

export const cliAgentsVersion = '1.1.1';

export function pluginDescription(manifest: AgentPluginPackage['manifest'], official: boolean, t: (key: string) => string) {
  if (official && manifest.name === 'cli-agents') {
    if (manifest.version === '1.0.0') return t('plugins.cliAgentsLegacyDescription');
    if (manifest.version === cliAgentsVersion) return t('plugins.cliAgentsDescription');
  }
  return manifest.description;
}
