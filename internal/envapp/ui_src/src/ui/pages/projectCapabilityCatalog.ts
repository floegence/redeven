import { extensionI18n } from '../../../../../flower_ui/src/extensions/context';
import { skillPresentation } from '../../../../../flower_ui/src/extensions/SkillsCatalogList';
import { pluginDescription } from '../../../../../flower_ui/src/extensions/AgentPluginDetails';
import type { SkillsCatalogResponse, MCPCatalog } from '../../../../../flower_ui/src/extensions/types';
import type { AgentPluginListing } from '../../../../../flower_ui/src/extensions/agentPluginTypes';
import type { RedevenLocale } from '../i18n/localeMeta';
import { capabilityText } from '../i18n/locales/projectCapabilities';
import { fetchSessionJSON } from '../services/sessionHTTP';
import type { ExtensionGroup } from './ProjectRoleExtensions';

export type Capability = {
  id: string;
  name: string;
  revision?: number;
  description: string;
  alias?: string;
  details?: string[];
};

// Project the public catalog text only. Never display server configuration, paths or credentials.
export async function readCapabilities(
  group: ExtensionGroup,
  locale: RedevenLocale,
  signal: AbortSignal,
): Promise<Capability[]> {
  const options = { signal };
  const api = '/_redeven_proxy/api/ai';
  const copy = extensionI18n(locale);
  switch (group) {
    case 'skills': {
      const { skills } = await fetchSessionJSON<SkillsCatalogResponse>(`${api}/skills`, options);
      return skills
        .filter((item) => !item.plugin_id && item.enabled && item.effective)
        .map((item) => {
          const display = skillPresentation(item, copy);
          return {
            id: item.id,
            name: display.title,
            description: display.summary,
            alias: display.title !== item.name ? item.name : undefined,
          };
        });
    }
    case 'mcp_connections': {
      const { servers } = await fetchSessionJSON<MCPCatalog>(`${api}/mcp`, options);
      return servers
        .filter((item) => !item.plugin_id && item.enabled)
        .map(({ id, name, revision, tools }) => {
          const summaries = (tools ?? []).map((tool) => [tool.description?.trim(), tool.name].filter(Boolean).join(' · '));
          return {
            id,
            name,
            revision,
            description: summaries[0] || capabilityText[locale].noTools,
            details: summaries.length > 1 ? summaries.slice(1) : undefined,
          };
        });
    }
    case 'agent_plugins': {
      const { items } = await fetchSessionJSON<AgentPluginListing>(`${api}/agent-plugins`, options);
      return items
        .filter((item) => item.enabled)
        .map((item) => {
          const { manifest, skills, mcp } = item.package;
          const summary = pluginDescription(manifest, item.source?.type === 'builtin', copy.t);
          const contents = [
            ...(skills ?? []).map((skill) => [skill.name, skill.description?.trim()].filter(Boolean).join(' · ')),
            ...Object.keys(mcp ?? {}),
          ];
          return {
            id: item.id,
            name: manifest.name,
            revision: item.revision,
            description: summary?.trim() || contents[0] || copy.t('skillsSettings.noDescription'),
            details: summary?.trim() ? contents : contents.slice(1),
          };
        });
    }
  }
}
