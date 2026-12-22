import { expect, it } from 'vitest';
import { libraryTree } from './libraryTree';
import type { Summary } from './workspace';

it('places each file once, retains scoped ordering and never drops direct shares with hidden parents', () => {
  const tree = libraryTree(
    [
      { id: 'a', folder: 'private', space: 'team', team_folder: 'shared' },
      { id: 'b', space: 'team', team_folder: 'shared' },
      { id: 'c', space: 'team', team_folder: 'hidden' },
      { id: 'd', space: 'hidden', team_folder: 'shared' },
      { id: 'e', folder: 'private' },
      { id: 'f', folder: 'missing' },
    ] as Summary[],
    [{ id: 'private', name: 'Mine' }],
    [
      {
        id: 'team',
        name: 'Group',
        role: 'owner',
        version: 1,
        folders: [{ id: 'shared', name: 'Briefs', role: 'viewer' }],
      },
    ],
  );
  expect(Object.fromEntries(tree.files)).toEqual({
    private: ['a', 'e'],
    's:team': ['c'],
    'f:shared': ['b'],
    '': ['d', 'f'],
  });
  expect(tree.counts.get('s:team')).toBe(2);
  expect(tree.branches.get('s:team')?.children).toEqual(['f:shared']);
});
