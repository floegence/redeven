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
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [helper, ...args], {cwd:root, env:{...process.env,FLOWER_SCRATCH_DIR:root}, stdio:['ignore','pipe','pipe']}));
  const input = 'Theme one.floe-theme.json', output = 'Theme two.floe-theme.json';
  const schema = run('schema');
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.deepEqual(schema.required.toSorted(), ['colors','editor','features','mode','name','palette','shadow','syntax','version']);
  assert.ok(schema.properties.colors.required.includes('--foreground'));
  assert.ok(schema.properties.parts.propertyNames.enum.includes('flower-link'));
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
  const terminal = (...args) => run('terminal', ...args);
  for (const mode of ['light', 'dark']) {
    const preset = 'terracotta-' + mode;
    const file = preset + '.floe-theme.json';
    assert.ok(run('list').some(entry => entry.preset === preset && entry.mode === mode));
    run('export', '--preset', preset, file);
    assert.equal(run('validate', file).status, 'valid');
    const doc = JSON.parse(bytes(file));
    assert.equal(doc.name, mode === 'dark' ? 'Terracotta Dark' : 'Terracotta Light');
    assert.deepEqual(doc.features, ['neutral-' + mode + '-links']);
    assert.equal(doc.colors['--background'], mode === 'dark' ? '#262624' : '#FAF9F5');
    assert.equal(doc.syntax.find(rule => rule.token === 'comment').fontStyle, 'italic');
  }
  assert.ok(terminal('list').some(entry => entry.preset === 'terracottaDark' && entry.mode === 'dark'));
  const schemaKeys = terminal('schema').properties.colors.required;
  assert.equal(schemaKeys.length, 22);
  for (const {preset} of terminal('list')) {
    const filename = `${preset}.terminal-theme.json`;
    terminal('export', '--preset', preset, filename);
    assert.deepEqual(Object.keys(JSON.parse(bytes(filename)).colors).sort(), [...schemaKeys].sort());
    assert.equal(terminal('validate', filename).status, 'valid');
  }
  const terracotta = JSON.parse(bytes('terracottaDark.terminal-theme.json'));
  assert.equal(terracotta.name, 'Terracotta Dark');
  assert.equal(terracotta.colors.cursor, '#D97757');
  assert.equal(terracotta.colors.brightCyan, '#95D8D2');
  terminal('export', '--file', 'light.terminal-theme.json', 'copy.terminal-theme.json');
  assert.equal(terminal('import', 'copy.terminal-theme.json').status, 'ready_for_user_import');
  assert.equal(bytes('light.terminal-theme.json'), bytes('copy.terminal-theme.json'));
  assert.throws(() => terminal('validate', input));
  assert.throws(() => run('validate', 'copy.terminal-theme.json'));
  const request = '003462f5-4898-4f31-8e8d-deabc080f208';
  for (const [command, file, suffix] of [[run, input, 'floe'], [terminal, 'copy.terminal-theme.json', 'terminal']]) {
    assert.equal(command('import', file, '--request', request).status, 'queued_for_client_import');
    assert.deepEqual(JSON.parse(bytes(`redeven-import-${request}.${suffix}-theme.json`)), JSON.parse(bytes(file)));
    assert.throws(() => command('import', file, '--request', request), /EEXIST/);
    assert.throws(() => command('import', file, '--request', '../other'), /Invalid theme import request ID/);
  }
});
