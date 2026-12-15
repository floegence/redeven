// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';

import { SETTINGS_GROUPS, SETTINGS_NAV_ITEMS } from './settingsStructure';

describe('settings plugin center placement', () => {
  it('keeps installed app settings in Settings and leaves App Center independent', () => {
    expect(SETTINGS_NAV_ITEMS.some((item) => String(item.id) === 'apps')).toBe(true);
    expect(SETTINGS_NAV_ITEMS.some((item) => item.label === 'App Center')).toBe(false);
    expect(SETTINGS_NAV_ITEMS.find((item) => item.id === 'apps')?.label).toBe('App connections');
    expect(SETTINGS_GROUPS.some((group) => (group.sections as readonly string[]).includes('apps'))).toBe(true);
  });
});
