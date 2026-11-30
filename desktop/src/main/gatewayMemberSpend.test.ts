import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { commitGatewayMemberSpend } from './gatewayMemberSpend';

let directory: string;
beforeEach(async () => { directory = await mkdtemp(path.join(tmpdir(), 'gateway-spends-')); });
afterEach(async () => { vi.restoreAllMocks(); await rm(directory, { recursive: true, force: true }); });

it('commits a single spend across independent connections and rejects reuse after reopening', async () => {
  const expires = Date.now() + 120_000;
  const attempts = await Promise.allSettled(Array.from({ length: 3 }, () => commitGatewayMemberSpend(directory, 'same-credential', expires)));
  expect(attempts.filter(attempt => attempt.status === 'fulfilled')).toHaveLength(1);
  await expect(commitGatewayMemberSpend(directory, 'same-credential', expires)).rejects.toThrow();
  await commitGatewayMemberSpend(directory, 'next-credential', expires);
});

it('retains a short-lived offer for the full issuance window and fences clock rollback', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  await commitGatewayMemberSpend(directory, 'first', now + 1000);
  clock.mockReturnValue(now + 1001);
  await expect(commitGatewayMemberSpend(directory, 'first', now + 60_000)).rejects.toThrow();
  clock.mockReturnValue(now + 180_001);
  await commitGatewayMemberSpend(directory, 'second', now + 190_000);
  const db = new DatabaseSync(path.join(directory, 'gateway-access-spends.sqlite'), { readOnly: true });
  try { expect(db.prepare('SELECT lookup_key FROM spends').all()).toEqual([{ lookup_key: 'second' }]); }
  finally { db.close(); }
  clock.mockReturnValue(now);
  await expect(commitGatewayMemberSpend(directory, 'first', now + 1000)).rejects.toThrow();
});

it('preserves the data of an unsupported store', async () => {
  const file = path.join(directory, 'gateway-access-spends.sqlite');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE existing(value TEXT); INSERT INTO existing VALUES (\'original\'); PRAGMA user_version=91');
  db.close();
  await expect(commitGatewayMemberSpend(directory, 'first', Date.now() + 10_000)).rejects.toThrow('Unsupported');
  const reopened = new DatabaseSync(file, { readOnly: true });
  try {
    expect(reopened.prepare('SELECT value FROM existing').get()?.value).toBe('original');
    expect(reopened.prepare('PRAGMA user_version').get()?.user_version).toBe(91);
  } finally { reopened.close(); }
});
