import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { downloadModule, missingModules } from './dev_desktop_go_modules.mjs';

function fixture(t) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'dev-prefetch-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const manifest = { Require: [{ Path: 'example.org/Module', Version: 'v1.0.0' }] };
  const sums = 'example.org/Module v1.0.0 h1:sum\nexample.org/Module v1.0.0/go.mod h1:mod\n';
  const [item] = missingModules(cwd, manifest, sums);
  return { cwd, manifest, sums, item };
}

test('prefetch only requests missing locked versions in the selected Go cache', t => {
  const { cwd, manifest, sums, item } = fixture(t);
  assert.equal(item.id, 'example.org/Module@v1.0.0');
  assert.deepEqual(missingModules(cwd, manifest, ''), []);
  assert.deepEqual(missingModules(cwd, { ...manifest, Replace: [{ Old: manifest.Require[0] }] }, sums), []);
  mkdirSync(path.join(cwd, 'example.org/!module@v1.0.0'), { recursive: true });
  mkdirSync(path.dirname(item.prefix), { recursive: true });
  for (const suffix of ['.ziphash', '.mod']) writeFileSync(item.prefix + suffix, 'cached');
  assert.deepEqual(missingModules(cwd, manifest, sums), []);
  writeFileSync(item.prefix + '.partial', '');
  assert.deepEqual(missingModules(cwd, manifest, sums), [item]);
});

test('download verifies Go output, never relays credentials, and cancels a stalled download', async t => {
  const { cwd, item } = fixture(t);
  const options = { cwd, env: { PATH: cwd } };
  const go = code => writeFileSync(path.join(cwd, 'go'), '#!/bin/sh\n' + code, { mode: 0o700 });
  const messages = [];
  t.mock.method(console, 'error', value => messages.push(value));
  go('echo \'{"Path":"example.org/Module","Version":"v1.0.0","Sum":"h1:sum"}\'');
  await downloadModule(item, options);
  await assert.rejects(downloadModule({ ...item, sum: 'h1:wrong' }, options), /checksum/);
  go('echo sensitive-proxy >&2; exit 1');
  await assert.rejects(downloadModule(item, options), /could not verify/);
  go('exec /bin/sleep 10');
  await assert.rejects(downloadModule(item, options, { tick: 10, timeout: 40 }), /stalled.*retry/);
  assert.ok(messages.some(message => message.includes('no increase')));
  assert.ok(messages.every(message => !message.includes('sensitive-proxy')));
});
