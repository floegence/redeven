import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export async function verifySwitchFixture(directory) {
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  assert.deepEqual([manifest.profile, manifest.scale, manifest.items, manifest.tools, manifest.turns], ['dense-tools-v1', 100, 109600, 104600, 900]);
  const store = createHash('sha256');
  const fence = path.join(directory, 'floret_threads.sqlite');
  const digest = async file => {
    assert.ok((await lstat(file)).isFile());
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest('hex');
  };
  store.update(`${await digest(fence)}\n`);
  async function visit(relative) {
    const files = await readdir(path.join(fence + '.d', relative), { withFileTypes: true });
    for (const entry of files.sort((left, right) => Buffer.compare(Buffer.from(left.name), Buffer.from(right.name)))) {
      assert.match(entry.name, /^[a-zA-Z0-9._-]+$/);
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) await visit(name);
      else store.update(`${JSON.stringify(name)} ${await digest(path.join(fence + '.d', name))}\n`);
    }
  }
  await visit('');
  assert.equal(store.digest('hex'), manifest.database_sha256);
}
