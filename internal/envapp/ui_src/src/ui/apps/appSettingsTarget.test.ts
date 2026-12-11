import { expect, it } from 'vitest';
import { parseAppSettingsResource, parseInstalledAppSettingsResource, appAuthorSettingsResource, appInstalledSettingsResource } from './appSettingsTarget';

it('round trips exact author workspace and preview instance without installed fallback', () => {
  const target = { draftID: 'draft-1', workspaceID: 'author-1', appInstanceID: 'preview-1' };
  expect(parseAppSettingsResource(appAuthorSettingsResource(target))).toEqual({ kind: 'author_preview', ...target });
  expect(parseAppSettingsResource('instance:preview-1')).toBeUndefined();
});
it('keeps installed connection identities disjoint from author preview identities', () => {
  const resource = appInstalledSettingsResource('metrics-instance');
  expect(parseInstalledAppSettingsResource(resource)).toBe('metrics-instance');
  expect(parseAppSettingsResource(resource)).toBeUndefined();
  expect(parseInstalledAppSettingsResource(appAuthorSettingsResource({ draftID: 'draft', workspaceID: 'author', appInstanceID: 'metrics-instance' }))).toBeUndefined();
  for (const value of ['instance:metrics-instance', '{}', JSON.stringify({ kind: 'installed_connections', appInstanceID: ' other' }), JSON.stringify({ kind: 'installed_connections', appInstanceID: 'one', extra: 'two' })]) expect(parseInstalledAppSettingsResource(value)).toBeUndefined();
});
it('supports selecting an existing author workspace before its current preview is read', () => {
  const target = { draftID: 'draft-1', workspaceID: 'author-1' };
  expect(parseAppSettingsResource(appAuthorSettingsResource(target))).toEqual({ kind: 'author_preview', ...target });
});
it.each(['{}', '[]', 'null', '{', JSON.stringify({ kind: 'installed', draftID: 'a', workspaceID: 'b' }), JSON.stringify({ kind: 'author_preview', draftID: '', workspaceID: 'b' }), JSON.stringify({ kind: 'author_preview', draftID: 'a', workspaceID: 'b', appInstanceID: 2 }), JSON.stringify({ kind: 'author_preview', draftID: 'a', workspaceID: ' b' }), JSON.stringify({ kind: 'author_preview', draftID: 'a', workspaceID: 'b', extra: 'surprise' })])('rejects malformed targets %s', resource => {
  expect(parseAppSettingsResource(resource)).toBeUndefined();
});
