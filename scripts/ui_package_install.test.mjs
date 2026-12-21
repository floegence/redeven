import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const common = path.join(import.meta.dirname, 'ui_package_common.sh');
const pnpm = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url))).packageManager;
const corepack = readFileSync(new URL('../.corepack-version', import.meta.url), 'utf8').trim();

function fixture(t, manager) {
  const root = mkdtempSync(path.join(tmpdir(), 'redeven-install-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'package');
  mkdirSync(dir); mkdirSync(path.join(root, 'bin'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'fixture', ...(manager === 'pnpm' ? { packageManager: pnpm } : {}) }));
  writeFileSync(path.join(dir, 'package-lock.json'), '{}');
  writeFileSync(path.join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9');
  for (const executable of ['npm', 'corepack', 'pnpm']) {
    writeFileSync(path.join(root, 'bin', executable), `#!/bin/sh
set -eu
echo "\${CI:-}|\${COREPACK_ENABLE_DOWNLOAD_PROMPT:-}|$*" >> "$TEST_ROOT/commands"
if [ "$1" = install ] && [ "${executable}" = npm ] && [ "$2" = --prefix ]; then
  if [ -f "$TEST_ROOT/fail" ]; then exit 23; fi
  mkdir -p "$3/node_modules/.bin"
  cp "$TEST_BIN/corepack" "$3/node_modules/.bin/corepack"
  exit 0
fi
if [ "$1" = --version ] && [ "$0" = "$COREPACK_HOME/redeven-${corepack}/node_modules/.bin/corepack" ]; then echo ${corepack}; exit 0; fi
if [ "$1" = --version ] && [ "${executable}" = corepack ]; then echo "\${TEST_COREPACK:-${corepack}}"; exit 0; fi
case "$*" in *--version*) echo "${pnpm.slice(5)}"; exit 0;; *build*) exit 0;; esac
if [ -f "$TEST_ROOT/fail" ]; then exit 23; fi
echo install >> "$TEST_ROOT/calls"
mkdir -p node_modules
printf "{}" > node_modules/.package-lock.json
printf "installed" > node_modules/.modules.yaml
`, { mode: 0o755 });
  }
  function run(script, expectedStatus = 0) {
    const result = spawnSync('/bin/bash', ['-c', 'set -euo pipefail; export PATH="$TEST_BIN:$PATH"; source "$TEST_COMMON"; cd "$TEST_PACKAGE"; ' + script], {
      env: { ...process.env, COREPACK_HOME: path.join(root, 'tools with spaces'), TEST_BIN: path.join(root, 'bin'), TEST_ROOT: root, TEST_COMMON: common, TEST_PACKAGE: dir, ROOT_DIR: path.resolve(import.meta.dirname, '..'), REDEVEN_AGENT_FORCE_INSTALL: '' }, encoding: 'utf8',
    });
    assert.equal(result.status, expectedStatus, result.stderr);
    return result.stdout;
  }
  return { root, dir, run, calls: () => readFileSync(path.join(root, 'calls'), 'utf8').trim().split('\n').length };
}

test('locked pnpm preparation skips prompts without setting CI or changing build arguments', t => {
  const f = fixture(t, 'pnpm');
  f.run(`
    export CI=false COREPACK_ENABLE_DOWNLOAD_PROMPT=1
    ui_pkg_ensure_dependencies "$PWD"
    ui_pkg_run_pnpm build
    test "$COREPACK_ENABLE_DOWNLOAD_PROMPT" = 1
  `);
  const commands = readFileSync(path.join(f.root, 'commands'), 'utf8').trim().split('\n');
  assert.ok(commands.includes(`false|0|${pnpm} --version`));
  assert.ok(commands.includes(`false|0|${pnpm} install --frozen-lockfile --config.confirm-modules-purge=false --config.update-notifier=false`));
  assert.equal(commands.at(-1), `false|0|${pnpm} build`);
});

test('an outdated Corepack uses the exact cached tool in offline mode', t => {
  const f = fixture(t, 'pnpm');
  f.run('export TEST_COREPACK=0.1.0 COREPACK_ENABLE_NETWORK=0; ui_pkg_run_pnpm build; ui_pkg_run_pnpm build');
  const commands = readFileSync(path.join(f.root, 'commands'), 'utf8').trim().split('\n');
  const installs = commands.filter(line => line.includes('install --prefix'));
  assert.equal(installs.length, 1);
  assert.ok(installs[0].includes('--offline --ignore-scripts'));
  assert.ok(installs[0].endsWith('corepack@' + corepack));
  assert.ok(commands.at(-1).endsWith(pnpm + ' build'));
});

test('failed Corepack bootstrap never runs the ambient pnpm', t => {
  const f = fixture(t, 'pnpm');
  writeFileSync(path.join(f.root, 'fail'), '');
  f.run('export TEST_COREPACK=0.1.0; ui_pkg_run_pnpm build', 23);
  assert.doesNotMatch(readFileSync(path.join(f.root, 'commands'), 'utf8'), / build$/m);
});

test('pnpm requires a pin in the working package before invoking any manager', t => {
  const f = fixture(t, 'npm');
  f.run('ui_pkg_run_pnpm build', 1);
  assert.throws(() => readFileSync(path.join(f.root, 'commands')), /ENOENT/);
});

test('pnpm workspace configuration invalidates only the owning installation', t => {
  for (const manager of ['npm', 'pnpm']) {
    const f = fixture(t, manager);
    f.run('ui_pkg_ensure_dependencies "$PWD"');
    writeFileSync(path.join(f.dir, 'pnpm-workspace.yaml'), 'autoInstallPeers: true');
    f.run('ui_pkg_ensure_dependencies "$PWD"; ui_pkg_ensure_dependencies "$PWD"');
    assert.equal(f.calls(), manager === 'pnpm' ? 2 : 1);
  }
});

test('locked npm preparation suppresses the package manager update notice', t => {
  const f = fixture(t, 'npm');
  f.run('ui_pkg_ensure_dependencies "$PWD"');
  assert.match(readFileSync(path.join(f.root, 'commands'), 'utf8'), /\|ci --no-audit --no-fund --no-update-notifier$/m);
});

test('automatic dependency repair leaves a linked node_modules and its receipt untouched', t => {
  const f = fixture(t, 'pnpm');
  const other = path.join(f.root, 'other');
  mkdirSync(other);
  const receipt = path.join(other, '.redeven-install-v1');
  writeFileSync(receipt, 'unrelated');
  symlinkSync(other, path.join(f.dir, 'node_modules'), 'dir');
  f.run('ui_pkg_ensure_dependencies "$PWD"', 1);
  f.run('ui_pkg_run_pnpm install --frozen-lockfile', 1);
  assert.equal(readFileSync(receipt, 'utf8'), 'unrelated');
});

for (const manager of ['npm', 'pnpm']) test(manager + ': unchanged dependencies install once even with both lockfiles', t => {
  const f = fixture(t, manager);
  f.run('ui_pkg_ensure_dependencies "$PWD"; ui_pkg_ensure_dependencies "$PWD"');
  assert.equal(f.calls(), 1);
  writeFileSync(path.join(f.dir, manager === 'npm' ? 'package-lock.json' : 'pnpm-lock.yaml'), 'changed lock');
  f.run('ui_pkg_ensure_dependencies "$PWD"');
  assert.equal(f.calls(), 2);
  const manifest = path.join(f.dir, 'package.json');
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest)), name: 'fixture-changed' }));
  f.run('ui_pkg_ensure_dependencies "$PWD"');
  assert.equal(f.calls(), 3);
  symlinkSync('missing', path.join(f.dir, 'node_modules', 'broken'));
  assert.match(f.run('if ui_pkg_need_install "$PWD"; then echo stale; fi'), /stale/);
});

for (const manager of ['npm', 'pnpm']) test(manager + ': a failed install preserves its status without a reusable receipt', t => {
  const f = fixture(t, manager);
  writeFileSync(path.join(f.root, 'fail'), '');
  f.run('ui_pkg_ensure_dependencies "$PWD"', 23);
  assert.throws(() => readFileSync(path.join(f.dir, "node_modules/.redeven-install-v1")), /ENOENT/);
});

test('force installation is explicit and missing install metadata cannot reuse the receipt', t => {
  const f = fixture(t, 'npm');
  f.run('ui_pkg_ensure_dependencies "$PWD"; REDEVEN_AGENT_FORCE_INSTALL=1 ui_pkg_ensure_dependencies "$PWD"');
  assert.equal(f.calls(), 2);
  rmSync(path.join(f.dir, 'node_modules/.package-lock.json'));
  f.run('ui_pkg_ensure_dependencies "$PWD"');
  assert.equal(f.calls(), 3);
});
