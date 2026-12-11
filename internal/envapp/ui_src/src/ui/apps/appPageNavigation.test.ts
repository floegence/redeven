// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { createAppPageNavigation } from './appPageNavigation';

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

it.each(['library', 'new', 'draft-existing'])('remembers %s after leaving and recreating the shell owner', draftID => {
  const first = createAppPageNavigation('environment-a');
  first.visit({ kind: 'creation', draftID });
  expect(createAppPageNavigation('environment-a').read()).toEqual({ version: 1, active: true, destination: { kind: 'creation', draftID } });
  first.leave();
  expect(createAppPageNavigation('environment-a').read()).toEqual({ version: 1, active: false, destination: { kind: 'creation', draftID } });
  first.visit({ kind: 'center' });
  expect(createAppPageNavigation('environment-a').read().destination).toEqual({ kind: 'center' });
});

it('isolates environments and source scopes and rejects malformed records', () => {
  createAppPageNavigation('environment-a').visit({ kind: 'creation', draftID: 'private-draft' });
  expect(createAppPageNavigation('environment-b').read()).toEqual({ version: 1, active: false, destination: { kind: 'center' } });
  for (const value of ['{', JSON.stringify({ version: 2, active: true, destination: { kind: 'center' } }),
    JSON.stringify({ version: 1, active: true, destination: { kind: 'creation', draftID: '' } })]) {
    localStorage.setItem('environment-a-plugins', value);
    expect(createAppPageNavigation('environment-a').read().active).toBe(false);
  }
});

it('keeps current-session navigation usable when local persistence is unavailable', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
  const navigation = createAppPageNavigation('environment');
  navigation.visit({ kind: 'creation', draftID: 'draft' });
  navigation.leave();
  expect(navigation.read()).toEqual({ version: 1, active: false, destination: { kind: 'creation', draftID: 'draft' } });
});
