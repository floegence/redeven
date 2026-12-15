import { describe, expect, it } from 'vitest';

import { buildPermissionPolicyValue, permissionRuleErrors } from './permissionPolicy';

describe('buildPermissionPolicyValue', () => {
  it('throws when a user rule key is still empty', () => {
    expect(() =>
      buildPermissionPolicyValue(
        { read: true, write: true, execute: true },
        [{ key: '', read: true, write: false, execute: false }],
        [],
      ),
    ).toThrow('User rule 1 is incomplete.');
  });

  it('throws when an app rule key is still empty', () => {
    expect(() =>
      buildPermissionPolicyValue(
        { read: true, write: true, execute: true },
        [],
        [{ key: '   ', read: true, write: false, execute: false }],
      ),
    ).toThrow('App rule 1 is incomplete.');
  });

  it('clamps row permissions to local_max while preserving valid keys', () => {
    expect(
      buildPermissionPolicyValue(
        { read: true, write: false, execute: true },
        [{ key: 'user_123', read: true, write: true, execute: true }],
        [{ key: 'app.demo', read: false, write: true, execute: true }],
      ),
    ).toEqual({
      schema_version: 1,
      local_max: { read: true, write: false, execute: true },
      by_user: {
        user_123: { read: true, write: false, execute: true },
      },
      by_app: {
        'app.demo': { read: false, write: false, execute: true },
      },
    });
  });
});

it('flags every duplicate subject so editing an earlier rule also gets local feedback', () => {
  const permissions = { read: true, write: false, execute: true };
  const rows = ['same', 'other', ' same ', '', 'same'].map(key => ({ key, ...permissions }));
  expect(permissionRuleErrors(rows)).toEqual(new Map([[0, 'duplicate'], [2, 'duplicate'], [3, 'empty'], [4, 'duplicate']]));
});
