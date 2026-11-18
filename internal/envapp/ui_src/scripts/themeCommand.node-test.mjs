import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildSync } from 'esbuild';

test('theme exchange uses independent files and requires client confirmation', t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'theme exchange ')));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const helper = path.join(root, 'themeCommand.mjs');
  buildSync({entryPoints:[path.join(import.meta.dirname, 'themeCommand.ts')], outfile:helper, bundle:true, platform:'node', format:'esm', tsconfigRaw:{}, nodePaths:[path.resolve(import.meta.dirname, '../node_modules')]});
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [helper, ...args], {cwd:root, stdio:['ignore','pipe','pipe']}));
  const input = 'Theme one.floe-theme.json', output = 'Theme two.floe-theme.json';
  assert.ok(run('list').some(entry => entry.preset === 'mist'));
  assert.equal(run('export', '--preset', 'mist', input).status, 'exported');
  assert.equal(run('validate', input).status, 'valid');
  run('export', '--file', input, output);
  assert.deepEqual(run('import', output), {status:'ready_for_user_import', path:path.resolve(root, output), name:'Mist', mode:'light'});
  const bytes = name => readFileSync(path.join(root, name), 'utf8');
  assert.equal(bytes(output), bytes(input));
  assert.throws(() => run('export', '--preset', 'ocean', output), /EEXIST/);
  assert.equal(bytes(output), bytes(input));
  const invalid = JSON.stringify({...JSON.parse(bytes(input)), fontSize:17});
  writeFileSync(path.join(root, output), invalid);
  assert.throws(() => run('import', output), /theme.fontSize/);
  assert.equal(bytes(output), invalid);
});
