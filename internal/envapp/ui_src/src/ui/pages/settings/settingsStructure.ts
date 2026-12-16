import type { JSX } from 'solid-js';
import {
  Activity, AppWindow, Bug, Cable, Code, Container, Database, FileCode,
  FileTerminal, Logs, MonitorCog, Network, PanelsTopLeft, Puzzle, Server, Shield, ShieldCheck, Sparkles,
  SquareActivity, Terminal, Workflow,
} from 'lucide-solid';
import type { EnvSettingsSection } from '../EnvContext';

export type SettingsGroupID =
  | 'overview'
  | 'runtime_configuration'
  | 'security'
  | 'ai_configuration'
  | 'apps'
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
  { id: 'appearance', navLabel: 'Appearance & Language', icon: MonitorCog, group: 'overview' },
  { id: 'terminal', navLabel: 'Terminal', icon: Terminal, group: 'overview' },
  { id: 'connection', navLabel: 'Connection', icon: Cable, group: 'runtime_configuration' },
  { id: 'agent', navLabel: 'Runtime Status', icon: Activity, group: 'runtime_configuration' },
  { id: 'runtime', navLabel: 'Shell & Workspace', icon: FileTerminal, group: 'runtime_configuration' },
  { id: 'codespaces', navLabel: 'Codespaces & Tooling', icon: Code, group: 'runtime_configuration' },
  { id: 'applications', navLabel: 'Host apps & desktop', icon: PanelsTopLeft, group: 'apps' },
  { id: 'containers', navLabel: 'Containers', icon: Container, group: 'apps' },
  { id: 'services', navLabel: 'Services', icon: Server, group: 'apps' },
  { id: 'apps', navLabel: 'App connections', icon: Workflow, group: 'apps' },
  { id: 'ai', navLabel: 'Models', icon: Sparkles, group: 'ai_configuration' },
  { id: 'flower_providers', navLabel: 'Providers', icon: Network, group: 'ai_configuration' },
  { id: 'flower_permissions', navLabel: 'Permissions', icon: ShieldCheck, group: 'ai_configuration' },
  { id: 'browser', navLabel: 'Browser and desktop', icon: AppWindow, group: 'ai_configuration' },
  { id: 'extensions', navLabel: 'Extensions', icon: Puzzle, group: 'ai_configuration' },
  { id: 'permission_policy', navLabel: 'Permission Policy', icon: Shield, group: 'security' },
  { id: 'storage', navLabel: 'Storage', icon: Database, group: 'diagnostics' },
  { id: 'flower_recovery', navLabel: 'Flower diagnostics', icon: SquareActivity, group: 'diagnostics' },
  { id: 'config', navLabel: 'Config File', icon: FileCode, group: 'diagnostics' },
  { id: 'logging', navLabel: 'Logging', icon: Logs, group: 'diagnostics' },
  { id: 'debug_console', navLabel: 'Debug Console', icon: Bug, group: 'diagnostics' },
]);

export const SETTINGS_SECTION_META: Readonly<Record<EnvSettingsSection, SettingsSectionMeta>> = Object.freeze(
  SETTINGS_SECTIONS.reduce<Record<EnvSettingsSection, SettingsSectionMeta>>((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<EnvSettingsSection, SettingsSectionMeta>),
);

const groupNames: ReadonlyArray<Pick<SettingsGroupMeta, 'id' | 'title'>> = [
  { id: 'overview', title: 'Preferences' },
  { id: 'runtime_configuration', title: 'Environment & tools' },
  { id: 'apps', title: 'Apps & services' },
  { id: 'ai_configuration', title: 'Flower' },
  { id: 'security', title: 'Access control' },
  { id: 'diagnostics', title: 'Storage & diagnostics' },
];

export const SETTINGS_GROUPS: readonly SettingsGroupMeta[] = Object.freeze(groupNames.map(group => ({
  ...group,
  sections: SETTINGS_SECTIONS.filter(item => item.group === group.id).map(item => item.id),
})));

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
