import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, renameSync, symlinkSync, chmodSync, openSync, fstatSync, futimesSync, writeSync, closeSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { treeDigest, lookupBuild, recordBuild, buildInputKey, dependencyDigests, captureRustToolchain, componentKeys, embeddedDigests, reusableComponent, restoreNative } from './dev_desktop_build_cache.mjs';
import { captureSourceBuildIdentity } from './source_build_identity.mjs';

function fixture(t) {
  const base = mkdtempSync(path.join(tmpdir(), 'redeven-build-cache-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'source'), state = path.join(base, 'state');
  mkdirSync(path.join(root, 'desktop/dist'), { recursive: true });
  writeFileSync(path.join(root, '.gitignore'), 'desktop/dist/\n');
  writeFileSync(path.join(root, 'input.ts'), 'original');
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid'); git('add', '.'); git('commit', '-qm', 'fixture');
  const manifest = '{"schema_version":5}';
  const bundle = path.join(state, 'desktop/bundles', createHash('sha256').update(manifest).digest('hex'));
  mkdirSync(bundle, { recursive: true });
  writeFileSync(path.join(bundle, 'desktop-bundle-manifest.json'), manifest);
  writeFileSync(path.join(bundle, 'redeven'), 'runtime', { mode: 0o755 });
  writeFileSync(path.join(root, 'desktop/dist/main.js'), 'desktop');
  const context = () => ({ schema: 1, source: captureSourceBuildIdentity(root), tools: { version: 1 }, dependencies: ['dependency-hash'] });
  return { root, state, bundle, context, git };
}

test('unchanged dirty sources reuse a verified snapshot; added, deleted and committed sources invalidate it', t => {
  const f = fixture(t);
  writeFileSync(path.join(f.root, 'input.ts'), 'dirty source');
  const context = f.context();
  recordBuild(f.root, f.state, context, f.bundle);
  assert.equal(lookupBuild(f.root, f.state, f.context()).bundle, f.bundle);
  writeFileSync(path.join(f.root, 'new.ts'), 'new file');
  assert.ok(lookupBuild(f.root, f.state, f.context()).reason);
  rmSync(path.join(f.root, 'new.ts'));
  rmSync(path.join(f.root, 'input.ts'));
  assert.ok(lookupBuild(f.root, f.state, f.context()).reason);
  writeFileSync(path.join(f.root, 'input.ts'), 'dirty source');
  f.git('add', '.'); f.git('commit', '-qm', 'new commit');
  assert.ok(lookupBuild(f.root, f.state, f.context()).reason);
});

for (const target of ['desktop', 'runtime', 'mode', 'extra', 'missing', 'symlink', 'manifest', 'receipt']) test('rejects damaged cached ' + target, t => {
  const f = fixture(t), context = f.context();
  recordBuild(f.root, f.state, context, f.bundle);
  const desktop = path.join(f.root, 'desktop/dist/main.js');
  const runtime = path.join(f.bundle, 'redeven');
  if (target === 'desktop') writeFileSync(desktop, 'corrupt');
  if (target === 'runtime') writeFileSync(runtime, 'corrupt');
  if (target === 'mode') chmodSync(runtime, 0o644);
  if (target === 'extra') writeFileSync(path.join(f.bundle, 'extra'), 'extra');
  if (target === 'missing') rmSync(runtime);
  if (target === 'symlink') { renameSync(runtime, runtime + '.original'); symlinkSync(runtime + '.original', runtime); }
  if (target === 'manifest') writeFileSync(path.join(f.bundle, 'desktop-bundle-manifest.json'), '{}');
  if (target === 'receipt') writeFileSync(path.join(f.state, 'desktop/dev-build-v1.json'), '{broken');
  assert.ok(lookupBuild(f.root, f.state, context).reason);
});

test('toolchain and dependency changes miss; drift during lookup or publication fails closed', t => {
  const f = fixture(t), context = f.context();
  recordBuild(f.root, f.state, context, f.bundle);
  assert.equal(lookupBuild(f.root, f.state, { ...context, tools: { version: 2 } }).reason, 'changed inputs: tools');
  assert.equal(lookupBuild(f.root, f.state, { ...context, dependencies: ['new hash'] }).reason, 'changed inputs: dependencies');
  writeFileSync(path.join(f.root, 'input.ts'), 'concurrent edit');
  assert.throws(() => lookupBuild(f.root, f.state, context), /Source changed/);
  assert.throws(() => recordBuild(f.root, f.state, context, f.bundle), /Source changed/);
});

test('Go scratch directories are not build inputs; compiler flags remain inputs', async () => {
  const { buildEnvironment, buildGoEnvironment } = await import('./dev_desktop_build_cache.mjs');
  assert.deepEqual(buildEnvironment({ GOTMPDIR: '/scratch/one', GOFLAGS: '-trimpath', TMPDIR: '/scratch/two' }), { GOFLAGS: '-trimpath' });
  assert.deepEqual(buildGoEnvironment({ GOTMPDIR: '/scratch/one', GOGCCFLAGS: 'temporary', CGO_ENABLED: '1' }), { CGO_ENABLED: '1' });
});

function addNativeComponents(f) {
  mkdirSync(path.join(f.bundle, 'computer'));
  for (const file of ['redevplugin-runtime', '.redevplugin-release-artifacts-verified.json', 'REDEVPLUGIN_RUNTIME.spdx.json',
    'REDEVPLUGIN_THIRD_PARTY_NOTICES.md', 'redevplugin-runtime.pem', 'redevplugin-runtime.provenance.json', 'redevplugin-runtime.sig', 'computer/node']) {
    writeFileSync(path.join(f.bundle, file), 'original');
  }
}

test('only verified renderer bytes survive a backend-only edit or commit', t => {
  const f = fixture(t);
  const directories = ['internal/envapp/ui/dist/env', 'internal/plugin_flower_ui/dist', 'internal/codeapp/ui/dist', 'internal/ai/worker_models', 'okf/dist'];
  writeFileSync(path.join(f.root, '.gitignore'), 'desktop/dist/\ninternal/**/dist/\n');
  for (const directory of directories) {
    mkdirSync(path.join(f.root, directory), { recursive: true });
    writeFileSync(path.join(f.root, directory, 'index.js'), 'good');
  }
  const context = () => ({ ...f.context(), source: captureSourceBuildIdentity(f.root, undefined, { renderer: true }), environment: { REDEVEN_DESKTOP_BUNDLE_COMMIT: f.git('rev-parse', 'HEAD').toString().trim() } });
  addNativeComponents(f);
  const before = context(), key = componentKeys(before);
  recordBuild(f.root, f.state, before, f.bundle, embeddedDigests(f.root));
  writeFileSync(path.join(f.root, 'internal/backend.go'), 'package backend');
  f.git('add', '.'); f.git('commit', '-qm', 'backend only');
  assert.equal(componentKeys(context()).desktop, key.desktop);
  assert.notEqual(componentKeys(context()).plugin, key.plugin);
  assert.ok(lookupBuild(f.root, f.state, context()).reason);
  for (const stage of ['desktop', 'env', 'code']) assert.equal(reusableComponent(f.root, f.state, key, stage), true);
  replaceBytesPreservingTimes(path.join(f.root, directories[1], 'index.js'), 'oops');
  assert.equal(reusableComponent(f.root, f.state, key, 'env'), false);
  assert.equal(reusableComponent(f.root, f.state, key, 'desktop'), true);
  writeFileSync(path.join(f.root, 'input.ts'), 'UI changed');
  assert.notEqual(componentKeys(context()).desktop, key.desktop);
  assert.equal(reusableComponent(f.root, f.state, componentKeys(context()), 'desktop'), false);
  assert.notEqual(componentKeys({ ...before, dependencies: [['desktop', 'changed']] }).desktop, key.desktop);
  assert.notEqual(componentKeys({ ...before, environment: { VITE_SETTING: 'value' } }).env, key.env);
});

test('dependency digest checks bytes even when mtimes are restored and rejects external symlinks', t => {
  const f = fixture(t), root = path.join(f.root, 'desktop/dist');
  const file = path.join(root, 'main.js');
  const before = treeDigest(root, { dependencies: true });
  replaceBytesPreservingTimes(file, 'changed');
  assert.notEqual(treeDigest(root, { dependencies: true }), before);
  symlinkSync(path.join(f.root, 'input.ts'), path.join(root, 'external'));
  assert.throws(() => treeDigest(root, { dependencies: true }), /leaves its package/);
});

test('dependency boundaries accept aliased checkout parents and still reject external links', t => {
  const f = fixture(t), root = path.join(f.root, 'desktop/dist');
  symlinkSync('main.js', path.join(root, 'internal-link'));
  const alias = path.join(path.dirname(f.root), 'checkout-alias');
  symlinkSync(f.root, alias);
  const aliasedRoot = path.join(alias, 'desktop/dist');
  assert.equal(treeDigest(aliasedRoot, { dependencies: true }), treeDigest(root, { dependencies: true }));
  symlinkSync(path.join(f.root, 'input.ts'), path.join(root, 'external-link'));
  assert.throws(() => treeDigest(aliasedRoot, { dependencies: true }), /leaves its package/);
  const dependencyRootLink = path.join(f.root, 'linked-dependencies');
  symlinkSync(root, dependencyRootLink);
  assert.throws(() => treeDigest(dependencyRootLink, { dependencies: true }), /leaves its package/);
});

test('first toolchain preparation is allowed but installed compiler changes are rejected', async () => {
  const { verifyBuildContexts } = await import('./dev_desktop_build_cache.mjs');
  const before = { source: 'original', tools: { rust: { version: '1.98.0', cargo: null, rustc: null } } };
  const after = { source: 'original', tools: { rust: { version: '1.98.0', cargo: ['cargo', 'hash'], rustc: ['rustc', 'hash'] } } };
  assert.doesNotThrow(() => verifyBuildContexts(before, after));
  assert.throws(() => verifyBuildContexts(before, { ...after, source: 'changed' }), /Build inputs changed/);
  assert.throws(() => verifyBuildContexts(after, { ...after, tools: { rust: { cargo: ['changed'], rustc: ['rustc', 'hash'] } } }), /Build inputs changed/);
  assert.throws(() => verifyBuildContexts(before, { ...after, tools: { rust: { ...after.tools.rust, version: '1.99.0' } } }), /Build inputs changed/);
});

for (const installed of [false, true]) test(`development capture reads the canonical Rust pin with tools ${installed ? 'installed' : 'absent'}`, t => {
  const f = fixture(t);
  const config = JSON.parse(readFileSync(new URL('./redevplugin_build_toolchain.json', import.meta.url), 'utf8'));
  mkdirSync(path.join(f.root, 'scripts'));
  const configPath = path.join(f.root, 'scripts/redevplugin_build_toolchain.json');
  writeFileSync(configPath, JSON.stringify(config));
  const calls = [];
  t.mock.method(childProcess, 'spawnSync', (command, args, options) => {
    calls.push([command, args]);
    assert.equal(options.env.RUSTUP_AUTO_INSTALL, '0');
    if (!installed) return { status: 1, stdout: '' };
    const file = path.join(f.root, args.at(-1));
    writeFileSync(file, args.at(-1));
    return { status: 0, stdout: file + '\n' };
  });
  t.mock.method(childProcess, 'execFileSync', (file, args) => {
    assert.deepEqual(args, ['--version']);
    return `${path.basename(file)} ${config.rust}\n`;
  });
  syncBuiltinESMExports();
  try {
    const tools = captureRustToolchain(f.root);
    assert.equal(tools.version, config.rust);
    assert.deepEqual(calls, ['cargo', 'rustc'].map(name => ['rustup', ['which', '--toolchain', config.rust, name]]));
    for (const name of ['cargo', 'rustc']) {
      assert.deepEqual(tools[name], installed ? [path.join(f.root, name), createHash('sha256').update(name).digest('hex'), `${name} ${config.rust}`] : null);
    }
    writeFileSync(configPath, JSON.stringify({ ...config, rust: 'stable' }));
    assert.throws(() => captureRustToolchain(f.root), /Invalid pinned plugin Rust toolchain.*redevplugin_build_toolchain\.json/u);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('Gateway cache key binds dirty source, dependencies and compression profile', t => {
  const f = fixture(t), context = f.context();
  const key = buildInputKey(context);
  assert.equal(buildInputKey(f.context()), key);
  writeFileSync(path.join(f.root, 'input.ts'), 'latest uncommitted code');
  assert.notEqual(buildInputKey(f.context()), key);
  assert.notEqual(buildInputKey({ ...context, dependencies: ['changed'] }), key);
  assert.notEqual(buildInputKey({ ...context, environment: { REDEVEN_ASSET_BUILD_PROFILE: 'development' } }), key);
});

test('parallel dependency verification matches serial bytes and rejects a broken package', async t => {
  const f = fixture(t);
  const packages = ['desktop', 'internal/envapp/ui_src', 'internal/codeapp/ui_src'];
  for (const directory of packages) {
    const modules = path.join(f.root, directory, 'node_modules');
    mkdirSync(modules, { recursive: true });
    writeFileSync(path.join(modules, 'input'), directory);
  }
  const expected = packages.map(directory => [directory, treeDigest(path.join(f.root, directory, 'node_modules'), { dependencies: true })]);
  assert.deepEqual(await dependencyDigests(f.root), expected);
  const file = path.join(f.root, packages[1], 'node_modules/input');
  replaceBytesPreservingTimes(file, 'changed bytes');
  assert.notDeepEqual(await dependencyDigests(f.root), expected);
  symlinkSync(path.join(f.root, 'input.ts'), path.join(f.root, packages[2], 'node_modules/external'));
  await assert.rejects(dependencyDigests(f.root), /leaves its package/);
});


test('build digest rejects a file swapped to a symlink before opening', t => {
  const f = fixture(t), file = fs.realpathSync(path.join(f.root, 'desktop/dist/main.js'));
  const original = fs.openSync;
  t.mock.method(fs, 'openSync', (name, ...args) => {
    if (name === file) {
      fs.unlinkSync(file);
      fs.symlinkSync(path.join(f.root, 'input.ts'), file);
    }
    return original(name, ...args);
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => treeDigest(path.dirname(file)), /ELOOP|changed|symbolic link/iu);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

function replaceBytesPreservingTimes(file, value) {
  const fd = openSync(file, 'r+');
  try {
    const stat = fstatSync(fd);
    writeSync(fd, value, 0, 'utf8');
    futimesSync(fd, stat.atime, stat.mtime);
  } finally { closeSync(fd); }
}


test('development profiles never follow a branch or treat persisted state as a build cache', () => {
  const source = readFileSync(new URL('./dev_desktop.sh', import.meta.url), 'utf8');
  assert.match(source, /IMPORTANT: Profile identity follows the checkout, not its current branch/);
  assert.match(source, /DEVELOPMENT_OWNER="\$\{checkout_name\}-\$\{checkout_checksum\}"/);
  assert.match(source, /Clearing\nbuild caches does not migrate or repair persisted data/);
});

function independentInputs(t) {
  const f = fixture(t);
  function edit(name, text = 'edited') {
    const filename = path.join(f.root, name);
    mkdirSync(path.dirname(filename), { recursive: true });
    writeFileSync(filename, text);
  }
  const context = () => ({ ...f.context(), environment: {}, source: captureSourceBuildIdentity(f.root, undefined, { renderer: true }) });
  return { ...f, edit, context };
}

test('README edits keep a verified runtime at the same commit but remain in the source freeze', t => {
  const f = independentInputs(t), before = f.context();
  recordBuild(f.root, f.state, before, f.bundle);
  f.edit('README.md');
  assert.notEqual(f.context().source.digest, before.source.digest);
  assert.throws(() => lookupBuild(f.root, f.state, before), /Source changed/);
  assert.equal(lookupBuild(f.root, f.state, f.context()).bundle, f.bundle);
  f.git('add', 'README.md'); f.git('commit', '-qm', 'documentation');
  assert.ok(lookupBuild(f.root, f.state, f.context()).reason);
});

test('component keys separate OKF, backend, native, renderers and shared inputs', async t => {
  const f = independentInputs(t);
  for (const [name, affected] of [
    ['README.zh-CN.md', []], ['okf/index.md', ['okf']], ['internal/okf/builder.go', ['okf']], ['cmd/redeven/main.go', []],
    ['desktop/native/computer-host/Package.swift', ['computer']],
    ['desktop/src/main/main.ts', ['desktop']], ['internal/envapp/ui_src/src/main.tsx', ['env']],
    ['internal/codeapp/ui_src/src/inject.ts', ['code']],
    ['desktop/src/shared/theme.ts', ['desktop', 'env', 'computer']],
    ['internal/flower_ui/src/view.tsx', ['desktop', 'env']],
    ['scripts/build_assets.sh', ['desktop', 'env', 'code', 'okf', 'computer', 'plugin']],
  ]) {
    const before = f.context(), keys = componentKeys(before);
    f.edit(name);
    const after = f.context(), changed = componentKeys(after);
    assert.notEqual(after.source.digest, before.source.digest);
    assert.deepEqual(Object.keys(keys).filter(k => keys[k] !== changed[k]).sort(), affected.sort(), name);
    if (name.startsWith('okf/')) assert.notEqual(buildInputKey(before), buildInputKey(after));
  }
});

test('development dependency reuse requires an intact snapshot and catches restored times', async t => {
  const { inspectDependencies } = await import('./dev_desktop_build_cache.mjs');
  const f = fixture(t);
  for (const dir of ['desktop', 'internal/envapp/ui_src', 'internal/codeapp/ui_src']) {
    mkdirSync(path.join(f.root, dir, 'node_modules'), { recursive: true });
    writeFileSync(path.join(f.root, dir, 'node_modules/module'), 'original');
  }
  const first = await inspectDependencies(f.root);
  const hit = await inspectDependencies(f.root, first);
  assert.deepEqual(hit.dependencies, first.dependencies);
  if (process.platform === 'darwin' && fs.statfsSync(f.root).type === 0x1a) assert.equal(hit.reused, 3);
  const file = path.join(f.root, 'desktop/node_modules/module');
  replaceBytesPreservingTimes(file, 'replaced');
  const next = await inspectDependencies(f.root, first);
  assert.notEqual(first.dependencies[0][1], next.dependencies[0][1]);
  assert.deepEqual(next.dependencies, await dependencyDigests(f.root));
  chmodSync(file, 0o755);
  const mode = await inspectDependencies(f.root, next);
  assert.notEqual(mode.dependencies[0][1], next.dependencies[0][1]);
  symlinkSync(path.join(f.root, 'input.ts'), file + '.link');
  await assert.rejects(inspectDependencies(f.root, mode), /leaves its package/);
});


test('sealed native resources preserve executable modes and refuse stale, damaged or redirected inputs', t => {
  const f = independentInputs(t);
  addNativeComponents(f);
  for (const name of ['internal/envapp/ui/dist/env', 'internal/plugin_flower_ui/dist', 'internal/codeapp/ui/dist', 'internal/ai/worker_models', 'okf/dist']) f.edit(name + '/asset');
  const dir = path.join(f.bundle, 'computer'), binary = path.join(dir, 'node');
  const dest = path.join(f.state, 'stage');
  mkdirSync(dest);
  chmodSync(binary, 0o555);
  chmodSync(dir, 0o555);
  const ctx = f.context(), keys = componentKeys(ctx), embeds = embeddedDigests(f.root);
  recordBuild(f.root, f.state, ctx, f.bundle, embeds);
  assert.equal(restoreNative(f.state, {}, 'computer', dest), false);
  assert.ok(restoreNative(f.state, keys, 'computer', dest));
  assert.ok(restoreNative(f.state, keys, 'plugin', dest));
  assert.equal(treeDigest(dir), treeDigest(path.join(dest, 'computer')));
  assert.throws(() => restoreNative(f.state, keys, 'computer', dest), /EEXIST/);
  chmodSync(dir, 0o755);
  chmodSync(binary, 0o644);
  assert.equal(restoreNative(f.state, keys, 'computer', dest), false);
  replaceBytesPreservingTimes(path.join(f.bundle, 'redevplugin-runtime'), 'modified');
  assert.equal(restoreNative(f.state, keys, 'plugin', dest), false);
  const receipt = path.join(f.state, 'desktop/dev-build-v1.json');
  const before = readFileSync(receipt, 'utf8');
  const expected = treeDigest(path.join(f.root, 'desktop/dist'));
  f.edit('desktop/dist/main.js', 'modified');
  assert.throws(() => recordBuild(f.root, f.state, ctx, f.bundle, embeds, expected), /Reused Desktop/);
  f.edit('okf/dist/asset', 'modified');
  assert.throws(() => embeddedDigests(f.root, embeds), /Reused renderer/);
  assert.throws(() => recordBuild(f.root, f.state, ctx, f.bundle, embeds), /Embedded assets changed/);
  assert.equal(readFileSync(receipt, 'utf8'), before);
});

test('digest ignores only volatile caches and never admits links into them', t => {
  const f = independentInputs(t), dir = path.join(f.root, 'desktop/dist');
  f.edit('desktop/dist/.vite/value');
  symlinkSync('.vite/value', path.join(dir, 'indirect'));
  assert.throws(() => treeDigest(dir, { dependencies: true }), /ignored cache/);
});

test('witness-only changes refresh a valid receipt, and unsealed edits invalidate reuse', t => {
  const f = independentInputs(t), ctx = f.context();
  ctx.dependencies = ['desktop', 'internal/envapp/ui_src', 'internal/codeapp/ui_src'].map(dir => [dir, 'a'.repeat(64)]);
  recordBuild(f.root, f.state, ctx, f.bundle);
  const next = { ...ctx, witnesses: Object.fromEntries(ctx.dependencies.map(([dir, digest]) => [dir, { digest, generation: 'b'.repeat(64) }])) };
  assert.equal(lookupBuild(f.root, f.state, next).bundle, f.bundle);
  const file = path.join(f.state, 'desktop/dev-build-v1.json');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(saved.witnesses, next.witnesses);
  assert.equal(lookupBuild(f.root, f.state, next).bundle, f.bundle);
  writeFileSync(file, JSON.stringify({ ...saved, witnesses: {} }));
  assert.ok(lookupBuild(f.root, f.state, next).reason);
  assert.equal(reusableComponent(f.root, f.state, componentKeys(ctx), 'desktop'), false);
});
