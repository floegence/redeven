import type { JSX } from 'solid-js';
import {
  Code,
  Database,
  FileCode,
  Globe,
  RefreshIcon,
  Shield,
  Terminal,
  Zap,
} from '@floegence/floe-webapp-core/icons';

import { FlowerIcon } from '../../icons/FlowerIcon';
import type { EnvSettingsSection } from '../EnvContext';

export type SettingsGroupID =
  | 'overview'
  | 'runtime_configuration'
  | 'security'
  | 'ai_configuration'
  | 'plugins'
  | 'diagnostics';

export type SettingsNavItem = Readonly<{
  id: EnvSettingsSection;
  label: string;
  icon: (props: { class?: string }) => JSX.Element;
}>;

export type SettingsSectionMeta = Readonly<{
  id: EnvSettingsSection;
  navLabel: string;
  icon: (props: { class?: string }) => JSX.Element;
  group: SettingsGroupID;
}>;

export type SettingsGroupMeta = Readonly<{
  id: SettingsGroupID;
  title: string;
  sections: readonly EnvSettingsSection[];
}>;

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = Object.freeze([
  { id: 'appearance', navLabel: 'Appearance & Language', icon: Globe, group: 'overview' },
  { id: 'terminal', navLabel: 'Terminal', icon: Terminal, group: 'runtime_configuration' },
  { id: 'browser', navLabel: 'Browser and desktop', icon: Globe, group: 'ai_configuration' },
  { id: 'applications', navLabel: 'Host Applications & Desktop', icon: Code, group: 'runtime_configuration' },
  { id: 'containers', navLabel: 'Containers', icon: Code, group: 'runtime_configuration' },
  { id: 'services', navLabel: 'Services', icon: Code, group: 'runtime_configuration' },
  { id: 'extensions', navLabel: 'Extensions', icon: Zap, group: 'ai_configuration' },
  { id: 'plugins', navLabel: 'Plugin configuration', icon: Code, group: 'plugins' },
  { id: 'flower_recovery', navLabel: 'Flower diagnostics', icon: Database, group: 'diagnostics' },
  { id: 'storage', navLabel: 'Storage', icon: Database, group: 'diagnostics' },
  { id: 'config', navLabel: 'Config File', icon: FileCode, group: 'diagnostics' },
  { id: 'connection', navLabel: 'Connection', icon: Globe, group: 'overview' },
  { id: 'agent', navLabel: 'Runtime Status', icon: Zap, group: 'overview' },
  { id: 'runtime', navLabel: 'Shell & Workspace', icon: Terminal, group: 'runtime_configuration' },
  { id: 'codespaces', navLabel: 'Codespaces & Tooling', icon: Code, group: 'runtime_configuration' },
  { id: 'logging', navLabel: 'Logging', icon: Database, group: 'diagnostics' },
  { id: 'permission_policy', navLabel: 'Permission Policy', icon: Shield, group: 'security' },
  { id: 'ai', navLabel: 'Flower basic settings', icon: FlowerIcon, group: 'ai_configuration' },
  { id: 'debug_console', navLabel: 'Debug Console', icon: RefreshIcon, group: 'diagnostics' },
]);

export const SETTINGS_SECTION_META: Readonly<Record<EnvSettingsSection, SettingsSectionMeta>> = Object.freeze(
  SETTINGS_SECTIONS.reduce<Record<EnvSettingsSection, SettingsSectionMeta>>((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<EnvSettingsSection, SettingsSectionMeta>),
);

export const SETTINGS_GROUPS: readonly SettingsGroupMeta[] = Object.freeze([
  { id: 'overview', title: 'Overview', sections: ['appearance', 'connection', 'agent'] },
  { id: 'runtime_configuration', title: 'Runtime Environment', sections: ['terminal', 'applications', 'containers', 'services', 'runtime', 'codespaces'] },
  { id: 'security', title: 'Security', sections: ['permission_policy'] },
  { id: 'ai_configuration', title: 'AI configuration', sections: ['ai', 'browser', 'extensions'] },
  { id: 'plugins', title: 'Plugins', sections: ['plugins'] },
  { id: 'diagnostics', title: 'Diagnostics', sections: ['storage', 'flower_recovery', 'config', 'logging', 'debug_console'] },
]);

export const SETTINGS_GROUP_META: Readonly<Record<SettingsGroupID, SettingsGroupMeta>> = Object.freeze(
  SETTINGS_GROUPS.reduce<Record<SettingsGroupID, SettingsGroupMeta>>((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<SettingsGroupID, SettingsGroupMeta>),
);

export const SETTINGS_NAV_ITEMS: readonly SettingsNavItem[] = Object.freeze(
  SETTINGS_GROUPS.flatMap((group) => group.sections.map((id) => ({
    id,
    label: SETTINGS_SECTION_META[id].navLabel,
    icon: SETTINGS_SECTION_META[id].icon,
  }))),
);

export function settingsSectionElementID(section: EnvSettingsSection): string {
  return `redeven-settings-${section}`;
}

export function settingsGroupForSection(section: EnvSettingsSection): SettingsGroupMeta {
  const meta = SETTINGS_GROUPS.find((group) => group.sections.includes(section));
  if (!meta) {
    throw new Error(`Unknown settings group for section: ${section}`);
  }
  return meta;
}
