import { expect, it } from 'vitest';
import { formatStorageBytes, groupStorageEntries, orderStorageEntries, storageDestination, type StorageEntry } from './storageOverview';
const entry = (id: string, bytes = 0): StorageEntry => ({ sampled_at: 1794801600000, files: 12, directories: 2, parts: [{ name: 'data', kind: 'directory', bytes: 250, files: 10 }], other_bytes: 0, other_count: 0, id, path: '/environment/task-files', bytes, present: true, complete: true, kind: 'persistent', backup: 'environment' });
it('routes only declared owners and preserves plugin independence and opaque stores', () => {
  expect(storageDestination(entry('documents'))).toEqual({ kind: 'docs' });
  expect(storageDestination(entry('automation'))).toEqual({ kind: 'automation' });
  expect(storageDestination(entry('apps'))).toEqual({ kind: 'apps' });
  expect(storageDestination(entry('snapshots'))).toBeUndefined();
  expect(storageDestination(entry('credentials'))).toEqual({ kind: 'settings', section: 'flower_providers' });
  expect(storageDestination(entry('task_files'))).toEqual({ kind: 'surface', surface: 'ai' });
  expect(storageDestination(entry('flower_media'))).toEqual({ kind: 'surface', surface: 'ai' });
  for (const id of ['cache', 'runtime', 'audit', 'diagnostics', 'unknown']) expect(storageDestination(entry(id))).toBeUndefined();
});
it('orders without mutating the server response and uses appropriate size units', () => {
  const source = [entry('skills', 600), entry('flower', 2_500_000_000)];
  expect(orderStorageEntries(source).map(item => item.id)).toEqual(['flower', 'skills']);
  expect(source[0].id).toBe('skills');
  expect(formatStorageBytes(600, 'en-US')).toBe('600 byte');
  expect(formatStorageBytes(2_500_000_000, 'en-US')).toBe('2.5 GB');
});

it('groups physical Redi locations without duplicate totals or partial numbers', () => {
  const source = [entry('flower', 20), entry('task_files', 30), entry('flower_media', 40), entry('apps', 5), entry('computer', 10)];
  const grouped = groupStorageEntries(source);
  expect(grouped).toHaveLength(3);
  expect(grouped.find(item => item.id === 'flower')?.bytes).toBe(90);
  expect(grouped.find(item => item.id === 'computer')?.bytes).toBe(10);
  expect(grouped.reduce((sum, item) => sum + item.bytes, 0)).toBe(105);
  expect(source[0].bytes).toBe(20);
  const partial = groupStorageEntries([source[0], { ...source[1], complete: false }]).find(item => item.id === 'flower')!;
  expect(partial.complete).toBe(false); expect(partial.bytes).toBe(0);
  const pendingMedia = groupStorageEntries([source[0], source[1], { ...source[2], complete: false, sampled_at: 0 }]).find(item => item.id === 'flower')!;
  expect(pendingMedia.complete).toBe(false); expect(pendingMedia.bytes).toBe(0); expect(pendingMedia.sampled_at).toBe(0);
});
