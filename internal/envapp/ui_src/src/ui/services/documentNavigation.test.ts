import { expect, it } from 'vitest';
import { documentIntent } from './documentNavigation';

const id = 'ff6b4d6d-220b-44c5-8824-76deabc15b28';
const resolve = (suffix: string) => documentIntent(new URL(suffix, 'https://example.test/_redeven_proxy/env/'));

it('routes only explicit Environment document links to a scoped Docs request', () => {
  for (const prefix of ['#docs/', '#dashboard/', '?surface=dashboard&id=', '?surface=dashboard&document_id=']) {
    expect(resolve(prefix + id)).toEqual({ id });
    expect(resolve(prefix + '../other')).toBeUndefined();
  }
  expect(resolve('#docs/' + id + '/dashboard')).toEqual({ id });
  expect(resolve('?surface=dashboard')).toEqual({ library: 'dashboard' });
  expect(resolve('#dashboard')).toEqual({ library: 'dashboard' });
  for (const other of ['/dashboard', '?surface=dashboard&id=', '#dashboard/' + id + '/edit', '#docs/' + id + '/dashboard/other', '#docs/' + id + '/sheet', '#other', '?surface=terminal']) {
    expect(resolve(other)).toBeUndefined();
  }
});
