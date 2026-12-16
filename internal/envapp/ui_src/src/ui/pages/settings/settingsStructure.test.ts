// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';

import {
  SETTINGS_GROUPS,
  SETTINGS_NAV_ITEMS,
  SETTINGS_SECTION_META,
  SETTINGS_SECTIONS,
  settingsGroupForSection,
} from './settingsStructure';

describe('settingsStructure', () => {
  it('defines the expected top-level group order', () => {
    expect(SETTINGS_GROUPS.map((group) => group.title)).toEqual([
      'Preferences',
      'Environment & tools',
      'Apps & services',
      'Flower',
      'Access control',
      'Storage & diagnostics',
    ]);
  });

  it('assigns every settings section exactly once', () => {
    const groupSections = SETTINGS_GROUPS.flatMap((group) => group.sections);
    const uniqueSections = new Set(groupSections);

    expect(groupSections.length).toBe(SETTINGS_SECTIONS.length);
    expect(uniqueSections.size).toBe(SETTINGS_SECTIONS.length);
    expect(Array.from(uniqueSections).sort()).toEqual(Object.keys(SETTINGS_SECTION_META).sort());
  });

  it('keeps navigation labels unique and aligned with grouped sidebar order', () => {
    const labels = SETTINGS_NAV_ITEMS.map((item) => item.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(SETTINGS_NAV_ITEMS.map((item) => item.id)).toEqual(SETTINGS_GROUPS.flatMap((group) => group.sections));
    expect(SETTINGS_GROUPS.find((group) => group.id === 'overview')?.sections).toEqual(['appearance', 'terminal']);
    expect(SETTINGS_GROUPS.find((group) => group.id === 'runtime_configuration')?.sections).toEqual(['connection', 'agent', 'runtime', 'codespaces']);
    expect(SETTINGS_GROUPS.find((group) => group.id === 'ai_configuration')?.sections).toEqual(['ai', 'flower_providers', 'flower_permissions', 'browser', 'extensions']);
    expect(SETTINGS_GROUPS.find((group) => group.id === 'apps')?.sections).toEqual(['applications', 'containers', 'services', 'apps']);
    expect(SETTINGS_GROUPS.find((group) => group.id === 'diagnostics')?.sections).toEqual(['storage', 'flower_recovery', 'config', 'logging', 'debug_console']);
  });

  it('maps key sections into the expected groups', () => {
    expect(settingsGroupForSection('agent').id).toBe('runtime_configuration');
    expect(settingsGroupForSection('runtime').id).toBe('runtime_configuration');
    expect(settingsGroupForSection('codespaces').id).toBe('runtime_configuration');
    expect(settingsGroupForSection('logging').id).toBe('diagnostics');
    expect(settingsGroupForSection('permission_policy').id).toBe('security');
    expect(settingsGroupForSection('flower_permissions').id).toBe('ai_configuration');
    expect(settingsGroupForSection('ai').id).toBe('ai_configuration');
    expect(settingsGroupForSection('browser').id).toBe('ai_configuration');
    for (const item of SETTINGS_SECTIONS) expect(item.group).toBe(settingsGroupForSection(item.id).id);
    expect(settingsGroupForSection('applications').id).toBe('apps');
    expect(settingsGroupForSection('debug_console').id).toBe('diagnostics');
  });
});
