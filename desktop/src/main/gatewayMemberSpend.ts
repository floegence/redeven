import { open } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

const databaseKind = 0x52475350;
const schemaVersion = 1;
const maxTicketLifetimeMs = 180_000;
const maxSpends = 4096;
const clockSchema = 'CREATE TABLE clock (id INTEGER PRIMARY KEY CHECK (id = 1), last_ms INTEGER NOT NULL) STRICT';
const spendsSchema = 'CREATE TABLE spends (lookup_key TEXT PRIMARY KEY, expires_ms INTEGER NOT NULL) STRICT, WITHOUT ROWID';

function verifySchema(db: DatabaseSync): void {
  const kind = db.prepare('PRAGMA application_id').get()!.application_id;
  const version = db.prepare('PRAGMA user_version').get()!.user_version;
  const inventory = () => db.prepare("SELECT sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY name").all();
  const existing = inventory();
  if (kind === 0 && version === 0 && existing.length === 0) {
    db.exec(`${clockSchema}; ${spendsSchema}; PRAGMA application_id=${databaseKind}; PRAGMA user_version=${schemaVersion}`);
  } else if (kind !== databaseKind || version !== schemaVersion) {
    throw new Error('Unsupported Gateway spend store');
  }
  const tables = existing.length ? existing : inventory();
  if (tables.length !== 2 || tables[0].sql !== clockSchema || tables[1].sql !== spendsSchema) {
    throw new Error('Invalid Gateway spend store');
  }
}

async function beginSpend(db: DatabaseSync, signal?: AbortSignal): Promise<void> {
  const until = performance.now() + 1000;
  for (;;) {
    signal?.throwIfAborted();
    try { db.exec('BEGIN IMMEDIATE'); return; }
    catch (error) {
      const sqlite = error as { errcode?: number };
      if (typeof sqlite.errcode !== 'number' || (sqlite.errcode & 255) !== 5 || performance.now() >= until) throw error;
      await delay(20, undefined, { signal });
    }
  }
}

export async function commitGatewayMemberSpend(userDataDir: string, lookupKey: string, expiresMs: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const file = path.join(userDataDir, 'gateway-access-spends.sqlite');
  await (await open(file, 'a', 0o600)).close();
  const db = new DatabaseSync(file, { timeout: 0 });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=EXTRA; PRAGMA fullfsync=ON');
    await beginSpend(db, signal);
    signal?.throwIfAborted();
    verifySchema(db);
    const now = Date.now();
    const last = db.prepare('SELECT last_ms FROM clock WHERE id=1').get()?.last_ms;
    if (!Number.isSafeInteger(expiresMs) || expiresMs <= now || expiresMs > now + maxTicketLifetimeMs || (last !== undefined && Number(last) > now)) {
      throw new Error('Gateway spend time is invalid');
    }
    db.prepare('DELETE FROM spends WHERE expires_ms <= ?').run(now);
    if (Number(db.prepare('SELECT COUNT(*) AS count FROM spends').get()!.count) >= maxSpends) throw new Error('Gateway spend store is full');
    db.prepare('INSERT INTO spends VALUES (?, ?)').run(lookupKey, now + maxTicketLifetimeMs);
    db.prepare('INSERT OR REPLACE INTO clock VALUES (1, ?)').run(now);
    db.exec('COMMIT');
  } finally { db.close(); }
}
