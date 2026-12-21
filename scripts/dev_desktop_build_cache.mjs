import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, copyFileSync, chmodSync, closeSync, constants, fstatSync, openSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { captureSourceBuildIdentity, verifySourceBuildIdentity } from './source_build_identity.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const packages = ['desktop', 'internal/envapp/ui_src', 'internal/codeapp/ui_src'];
const volatileDependencyDirectories = new Set(['.cache', '.vite', '.vite-temp']);

// Hash bytes, names, types and executable bits. Do not trust timestamps, Git
// status, or an unchanged receipt when outputs/dependencies have been edited.
export function treeDigest(root, { dependencies = false } = {}) {
  const digest = createHash('sha256');
  // Managed checkout paths may have symlinked parents. Compare resolved link
  // targets against that physical parent, while still opening the root itself
  // with O_NOFOLLOW so an external dependency-root link cannot be admitted.
  const absolute = path.resolve(root);
  const boundary = path.join(realpathSync(path.dirname(absolute)), path.basename(absolute));
  function walk(file, name) {
    let fd;
    try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
    catch (error) {
      if (!dependencies || error.code !== 'ELOOP') throw error;
      const target = realpathSync(file);
      if (name === '.' || !target.startsWith(boundary + path.sep)) throw new Error('Dependency link leaves its package: ' + name);
      if (path.relative(boundary, target).split(path.sep).some(part => volatileDependencyDirectories.has(part))) {
        throw new Error('Dependency link targets an ignored cache: ' + name);
      }
      const stat = lstatSync(file);
      if (!stat.isSymbolicLink()) throw new Error('Build entry changed during verification: ' + name);
      digest.update(JSON.stringify([name, 'link', stat.mode & 0o111]) + '\0');
      digest.update(readlinkSync(file));
      digest.update('\0');
      return;
    }
    try {
      const stat = fstatSync(fd);
      digest.update(JSON.stringify([name, stat.isDirectory() ? 'directory' : 'file', stat.mode & 0o111, stat.isFile() ? stat.size : 0]) + '\0');
      if (stat.isDirectory()) {
        for (const child of readdirSync(file).sort()) {
          if (dependencies && volatileDependencyDirectories.has(child) && lstatSync(path.join(file, child)).isDirectory()) continue;
          walk(path.join(file, child), name + '/' + child);
        }
      } else if (stat.isFile()) digest.update(readFileSync(fd));
      else throw new Error('Unsupported build entry: ' + name);
      const after = fstatSync(fd);
      if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) {
        throw new Error('Build entry changed during verification: ' + name);
      }
      digest.update('\0');
    } finally { closeSync(fd); }
  }

  walk(boundary, '.');
  return digest.digest('hex');
}

function probe(root, executable, args) {
  return execFileSync(executable, args, { cwd: root, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function buildGoEnvironment({ GOGCCFLAGS, GOTMPDIR, ...environment }) {
  return environment;
}

// A generation witness may only reuse a digest originally computed from
// bytes between two identical witnesses. Never execute a cached probe.
function generations(probePath, root) {
  if (!probePath) return null;
  const result = spawnSync(probePath, [root], { encoding: 'utf8', timeout: 60_000 });
  return result.status === 0 && /^[a-f0-9]{64}$/u.test(result.stdout) ? result.stdout : null;
}

function inspectTree({ root, probePath, previous }) {
  const generation = generations(probePath, root);
  if (generation && generation === previous?.generation && /^[a-f0-9]{64}$/u.test(previous.digest)) {
    return { digest: previous.digest, generation, reused: true };
  }
  const digest = treeDigest(root, { dependencies: true });
  if (generation && generation !== generations(probePath, root)) {
    throw new Error('Dependency tree changed during verification: ' + root);
  }
  return { digest, generation, reused: false };
}

export async function inspectDependencies(root, previous, { accelerate = process.platform === 'darwin' } = {}) {
  let scratch, probePath;
  try {
    // A change to the witness format or the byte walker must force a fresh
    // scan, including after switching between two revisions of this script.
    let verifier = null;
    if (accelerate) {
      try {
        const source = readFileSync(path.join(import.meta.dirname, 'dev_desktop_generations.c'));
        verifier = hash(Buffer.concat([readFileSync(import.meta.filename), source]));
        scratch = mkdtempSync(path.join(tmpdir(), 'redeven-deps-'));
        const binary = path.join(scratch, 'generations');
        const result = spawnSync('/usr/bin/clang', ['-O2', '-x', 'c', '-o', binary, '-'],
          { input: source, timeout: 30_000 });
        if (result.status === 0) probePath = binary;
      } catch { /* The optional probe cannot make a byte scan unavailable. */ }
      if (!probePath) console.error('[dev-build] File generations unavailable. Checking dependency bytes.');
    }
    const workers = packages.map(directory => new Promise((resolve, reject) => {
      const prior = previous?.witnesses?.[directory];
      const workerData = { root: path.join(root, directory, 'node_modules'), probePath, previous: prior?.verifier === verifier ? prior : null };
      const worker = new Worker(new URL(import.meta.url), { workerData });
      worker.once('message', result => resolve([directory, result]));
      worker.once('error', reject);
      worker.once('exit', code => reject(new Error('Dependency verification worker exited: ' + code)));
    }));
    const completed = await Promise.allSettled(workers);
    for (const item of completed) if (item.status === 'rejected') throw item.reason;
    const trees = completed.map(item => item.value);
    return {
      dependencies: trees.map(([directory, { digest }]) => [directory, digest]),
      witnesses: Object.fromEntries(trees.map(([directory, { digest, generation }]) => [directory, { digest, generation, verifier }])),
      reused: trees.filter(([, result]) => result.reused).length,
    };
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

export async function dependencyDigests(root) {
  return (await inspectDependencies(root, null, { accelerate: false })).dependencies;
}

export function captureRustToolchain(root) {
  // The unified build configuration owns the pin. Query without installing;
  // staging prepares absent tools only when a rebuild is required.
  const { rust: version } = JSON.parse(readFileSync(path.join(root, 'scripts/redevplugin_build_toolchain.json'), 'utf8'));
  if (typeof version !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/u.test(version)) {
    throw new Error('Invalid pinned plugin Rust toolchain in scripts/redevplugin_build_toolchain.json');
  }
  const tools = { version };
  for (const name of ['cargo', 'rustc']) {
    const found = spawnSync('rustup', ['which', '--toolchain', version, name], { cwd: root, encoding: 'utf8', env: { ...process.env, RUSTUP_AUTO_INSTALL: '0' } });
    if (found.status !== 0) tools[name] = null;
    else {
      const file = found.stdout.trim();
      tools[name] = [file, hash(readFileSync(file)), probe(root, file, ['--version'])];
    }
  }
  return tools;
}

export function buildEnvironment({ GOTMPDIR, ...variables }) {
  return Object.fromEntries(Object.entries(variables).filter(([key]) =>
    /^(GO|CGO_|RUST|CARGO|VITE_|npm_config_|PNPM|REDEVEN_ASSET_BUILD_PROFILE$|REDEVEN_DESKTOP_BUNDLE_|REDEVEN_DESKTOP_(RUNTIME|AGENT)_TARBALL$|REDEVEN_NODE_ARCHIVE$|REDEVEN_DESKTOP_VERSION$|REDEVEN_DESKTOP_ACCESS_SIGNING_IDENTITY$|REDEVEN_DESKTOP_MAC_IDENTITY$)/u.test(key)
    || /^(PATH|NODE_OPTIONS|NODE_ENV|CC|CXX|CFLAGS|CPPFLAGS|LDFLAGS|AR|SDKROOT|DEVELOPER_DIR|MACOSX_DEPLOYMENT_TARGET|SOURCE_DATE_EPOCH|CI)$/u.test(key)
  ).sort(([a], [b]) => a.localeCompare(b)));
}

export async function captureBuildContext(root, previous) {
  const pendingDependencies = inspectDependencies(root, previous);
  pendingDependencies.catch(() => {});
  // Only opaque settings digests cross the shell boundary (argv is public).
  const environment = Object.fromEntries(Object.entries(buildEnvironment(process.env)).map(([key, value]) => [key, hash(value)]));
  const tools = {
    node: [process.execPath, process.version, process.platform, process.arch],
    go: hash(JSON.stringify(buildGoEnvironment(JSON.parse(probe(root, 'go', ['env', '-json']))))),
    npm: probe(root, 'npm', ['--version']),
    rustup: probe(root, 'rustup', ['--version']),
    rust: captureRustToolchain(root),
  };
  tools.branch = probe(root, 'git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (process.platform === 'darwin') {
    tools.swift = probe(root, '/usr/bin/swift', ['--version']);
    tools.sdk = probe(root, '/usr/bin/xcrun', ['--show-sdk-path']);
    tools.sdkSettings = hash(readFileSync(path.join(tools.sdk, 'SDKSettings.json')));
    tools.cc = probe(root, '/usr/bin/clang', ['--version']);
  } else {
    tools.cc = probe(root, process.env.CC || 'gcc', ['--version']);
    tools.cxx = probe(root, process.env.CXX || 'g++', ['--version']);
  }
  const source = captureSourceBuildIdentity(root, process.env.REDEVEN_DESKTOP_BUNDLE_COMMIT, { renderer: true });
  const { dependencies, witnesses, reused } = await pendingDependencies;
  console.error('[dev-build] Verified dependency snapshots: ' + reused + '/' + packages.length + ' reused, ' + (packages.length - reused) + ' read in full.');
  const external = [];
  // Vite also reads ignored local environment files. Track their presence and
  // content even when Git intentionally omits them.
  for (const directory of ['desktop/src/welcome', 'internal/envapp/ui_src']) {
    for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
      const file = path.join(root, directory, name);
      let value;
      try { value = hash(readFileSync(file)); } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        value = null;
      }
      external.push([directory + '/' + name, value]);
    }
  }
  for (const key of ['REDEVEN_DESKTOP_RUNTIME_TARBALL', 'REDEVEN_DESKTOP_AGENT_TARBALL', 'REDEVEN_NODE_ARCHIVE']) {
    if (process.env[key]) external.push([key, hash(readFileSync(process.env[key]))]);
  }
  return { schema: 3, root: realpathSync(root), source, environment, tools, dependencies, witnesses, external };
}

// Witnesses accelerate the next scan. Only the resulting byte digests are
// build inputs, so moving between APFS and a full scan cannot change a key.
function inputs({ witnesses, ...context }) { return context; }

export function verifyBuildContexts(before, after) {
  const comparable = structuredClone(inputs(after));
  for (const name of ['cargo', 'rustc']) {
    if (before.tools.rust[name] === null) comparable.tools.rust[name] = null;
  }
  if (JSON.stringify(inputs(before)) !== JSON.stringify(comparable)) throw new Error('Build inputs changed during preparation; rerun from a stable checkout.');
}

function buildInputs(context) {
  const result = inputs(context);
  const source = context.source;
  if (source.components) result.source = { head: source.head, digest: source.components.build };
  return result;
}

export function buildInputKey(context) { return hash(JSON.stringify(buildInputs(context))); }

function inputGroups(context) {
  return Object.fromEntries(Object.entries(buildInputs(context)).map(([name, value]) => [name, hash(JSON.stringify(value))]));
}

export function componentKeys(context) {
  const { components, head } = context.source;
  if (!components) return {};
  const { REDEVEN_DESKTOP_BUNDLE_COMMIT, ...environment } = context.environment;
  const keys = {};
  for (const name of ['desktop', 'env', 'code', 'okf', 'computer', 'plugin']) {
    // The plugin's signed evidence includes product ref and commit. Computer
    // uses -buildvcs=false, and the renderers consume no product commit.
    const source = name === 'plugin' ? [head, components[name]] : components[name];
    const dependencies = context.dependencies.filter(([dir]) => {
      if (name === 'plugin' || name === 'okf') return false;
      return name === 'code' ? dir === packages[2] : dir !== packages[2];
    });
    keys[name] = hash(JSON.stringify({ ...inputs(context), source, environment, dependencies }));
  }
  return keys;
}

const embedDirectories = {
  env: ['internal/envapp/ui/dist/env', 'internal/plugin_flower_ui/dist', 'internal/ai/worker_models'],
  code: ['internal/codeapp/ui/dist'],
  okf: ['okf/dist'],
};
function embedDigest(root, component) {
  return hash(JSON.stringify(embedDirectories[component].map(dir => treeDigest(path.join(root, dir)))));
}
export function embeddedDigests(root, expected = {}) {
  const actual = Object.fromEntries(Object.keys(embedDirectories).map(name => [name, embedDigest(root, name)]));
  for (const name of Object.keys(actual)) {
    if (expected[name] && expected[name] !== actual[name]) throw new Error('Reused renderer changed: ' + name);
  }
  return actual;
}

function receiptPath(stateRoot) { return path.join(stateRoot, 'desktop/dev-build-v1.json'); }
function readReceipt(stateRoot) {
  if (!stateRoot) return null;
  try {
    const file = receiptPath(stateRoot);
    if (!lstatSync(file).isFile()) return null;
    const { seal, ...receipt } = JSON.parse(readFileSync(file, 'utf8'));
    if (receipt.schema !== 3 || seal !== hash(JSON.stringify(receipt))) return null;
    if (receipt.witnesses) {
      const dependencies = packages.map(dir => [dir, receipt.witnesses[dir].digest]);
      if (hash(JSON.stringify(dependencies)) !== receipt.groups.dependencies) return null;
    }
    return receipt;
  } catch { return null; }
}
function bundleRoot(stateRoot, name) {
  if (!/^[a-f0-9]{64}$/u.test(name || '')) throw new Error('Invalid cached bundle identity');
  return path.join(stateRoot, 'desktop/bundles', name);
}
function verifiedBundle(stateRoot, receipt) {
  const bundle = bundleRoot(stateRoot, receipt.bundle);
  const manifest = path.join(bundle, 'desktop-bundle-manifest.json');
  if (!lstatSync(path.dirname(bundle)).isDirectory() || !lstatSync(bundle).isDirectory() || !lstatSync(manifest).isFile() || hash(readFileSync(manifest)) !== receipt.bundle) {
    throw new Error('Development bundle manifest changed');
  }
  return bundle;
}
function outputs(root, bundle) {
  return { desktop: treeDigest(path.join(root, 'desktop/dist')), bundle: treeDigest(bundle) };
}

function reusableDigest(root, stateRoot, keys, component) {
  if (component !== 'desktop' && !Object.hasOwn(embedDirectories, component)) throw new Error('Unknown renderer component');
  const receipt = readReceipt(stateRoot);
  if (!keys[component] || receipt?.keys?.[component] !== keys[component]) return false;
  try {
    const actual = component === 'desktop' ? treeDigest(path.join(root, 'desktop/dist')) : embedDigest(root, component);
    return (component === 'desktop' ? receipt.outputs.desktop : receipt.embeds?.[component]) === actual && actual;
  } catch { return false; }
}

export function reusableComponent(...args) {
  return Boolean(reusableDigest(...args));
}

// Only copy a fixed inventory into fresh staging. Check both sides of the
// copy, including modes. The normal consumption gate still verifies evidence.
const nativeFiles = {
  computer: ['computer'],
  plugin: ['redevplugin-runtime', '.redevplugin-release-artifacts-verified.json', 'REDEVPLUGIN_RUNTIME.spdx.json',
    'REDEVPLUGIN_THIRD_PARTY_NOTICES.md', 'redevplugin-runtime.pem', 'redevplugin-runtime.provenance.json', 'redevplugin-runtime.sig'],
};
function nativeDigest(bundle, component) {
  return hash(JSON.stringify(nativeFiles[component].map(name => treeDigest(path.join(bundle, name)))));
}
export function restoreNative(stateRoot, keys, component, destination) {
  if (!Object.hasOwn(nativeFiles, component)) throw new Error('Unknown native component');
  const receipt = readReceipt(stateRoot);
  if (!keys[component] || receipt?.keys?.[component] !== keys[component] || !receipt.native?.[component]) return false;
  let source;
  try {
    source = verifiedBundle(stateRoot, receipt);
    if (nativeDigest(source, component) !== receipt.native[component]) return false;
  } catch { return false; }
  // A sealed bundle has read-only directories. Restore the executable bits
  // explicitly even under a restrictive umask and keep staging removable.
  function copy(from, to) {
    const stat = lstatSync(from);
    if (stat.isDirectory()) {
      mkdirSync(to, { mode: 0o700 });
      for (const name of readdirSync(from)) copy(path.join(from, name), path.join(to, name));
      chmodSync(to, (stat.mode & 0o555) | 0o700);
    } else if (stat.isFile()) {
      copyFileSync(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
      chmodSync(to, (stat.mode & 0o555) | 0o600);
    } else throw new Error('Unsupported native component entry');
  }
  for (const name of nativeFiles[component]) copy(path.join(source, name), path.join(destination, name));
  if (nativeDigest(destination, component) !== receipt.native[component]) throw new Error('Native component changed while staging: ' + component);
  return true;
}

export function lookupBuild(root, stateRoot, context) {
  const receipt = readReceipt(stateRoot);
  if (!receipt) return { reason: 'no complete verified build is available' };
  if (receipt.input !== buildInputKey(context)) {
    const changed = Object.entries(inputGroups(context)).filter(([name, digest]) => receipt.groups?.[name] !== digest);
    return { reason: 'changed inputs: ' + changed.map(([name]) => name).join(', ') };
  }
  let bundle;
  try {
    bundle = verifiedBundle(stateRoot, receipt);
    if (JSON.stringify(outputs(root, bundle)) !== JSON.stringify(receipt.outputs)) return { reason: 'built files changed' };
  } catch { return { reason: 'missing or damaged build outputs' }; }
  verifySourceBuildIdentity(root, context.source);
  if (JSON.stringify(receipt.witnesses) !== JSON.stringify(context.witnesses)) {
    writeReceipt(stateRoot, { ...receipt, witnesses: context.witnesses });
  }
  return { bundle };
}

export function recordBuild(root, stateRoot, context, bundle, embeds = null, expectedDesktop = '') {
  if (path.resolve(bundle) !== verifiedBundle(stateRoot, { bundle: path.basename(bundle) })) throw new Error('Build must belong to this development profile');
  const keys = componentKeys(context);
  const native = {};
  if (embeds) {
    if (JSON.stringify(embeddedDigests(root)) !== JSON.stringify(embeds)) throw new Error('Embedded assets changed after compilation');
    for (const name of Object.keys(nativeFiles)) native[name] = nativeDigest(bundle, name);
  }
  const receipt = { schema: 3, input: buildInputKey(context), groups: inputGroups(context), keys, embeds, native,
    witnesses: context.witnesses, bundle: path.basename(bundle), outputs: outputs(root, bundle) };
  if (expectedDesktop && receipt.outputs.desktop !== expectedDesktop) throw new Error('Reused Desktop build changed');
  verifySourceBuildIdentity(root, context.source);
  writeReceipt(stateRoot, receipt);
}

function writeReceipt(stateRoot, receipt) {
  const file = receiptPath(stateRoot);
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.tmp.' + process.pid;
  writeFileSync(temporary, JSON.stringify({ ...receipt, seal: hash(JSON.stringify(receipt)) }) + '\n', { mode: 0o600, flag: 'wx' });
  renameSync(temporary, file);
}

if (!isMainThread) parentPort.postMessage(inspectTree(workerData));

if (isMainThread && import.meta.main) {
  try {
    const [operation, root, stateRoot, input, bundle, embeds, expectedDesktop] = process.argv.slice(2);
    if (operation === 'capture') {
      const previous = input === 'force' ? null : input ? JSON.parse(input) : readReceipt(stateRoot);
      console.log(JSON.stringify(await captureBuildContext(root, previous)));
    } else if (operation === 'same-snapshot') {
      if (treeDigest(root) !== treeDigest(stateRoot)) throw new Error('Conflicting development snapshots');
    } else if (operation === 'source') console.log(JSON.stringify(JSON.parse(input).source));
    else if (operation === 'key') console.log(buildInputKey(JSON.parse(input)));
    else if (operation === 'component-keys') console.log(JSON.stringify(componentKeys(JSON.parse(input))));
    else if (operation === 'embeds') console.log(JSON.stringify(embeddedDigests(root, { env: stateRoot, code: input, okf: bundle })));
    else if (operation === 'reuse') console.log(reusableDigest(root, stateRoot, JSON.parse(input), bundle) || '');
    else if (operation === 'restore') console.log(restoreNative(stateRoot, JSON.parse(input), bundle, embeds) ? 'yes' : 'no');
    else if (operation === 'lookup') {
      const result = lookupBuild(root, stateRoot, JSON.parse(input));
      if (result.bundle) console.log(result.bundle);
      else console.error('[dev-build] Rebuild required: ' + result.reason + '.');
    } else if (operation === 'compare') verifyBuildContexts(JSON.parse(input), JSON.parse(bundle));
    else if (operation === 'record') recordBuild(root, stateRoot, JSON.parse(input), bundle, embeds ? JSON.parse(embeds) : null, expectedDesktop);
    else throw new Error('Unknown development build cache operation');
  } catch (error) {
    console.error('[dev-build] ' + error.message);
    process.exitCode = 1;
  }
}
