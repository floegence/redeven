import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, openSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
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
    try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW); }
    catch (error) {
      if (!dependencies || error.code !== 'ELOOP') throw error;
      const target = realpathSync(file);
      if (target !== boundary && !target.startsWith(boundary + path.sep)) throw new Error('Dependency link leaves its package: ' + name);
      const stat = lstatSync(file);
      if (!stat.isSymbolicLink()) throw new Error('Build entry changed during verification: ' + name);
      digest.update(JSON.stringify([name, 'link', stat.mode & 0o111]) + '\0');
      digest.update(readlinkSync(file));
      digest.update('\0');
      return;
    }
    try {
      const stat = fstatSync(fd);
      digest.update(JSON.stringify([name, stat.isDirectory() ? 'directory' : 'file', stat.mode & 0o111]) + '\0');
      if (stat.isDirectory()) {
        for (const child of readdirSync(file).sort()) {
          if (dependencies && volatileDependencyDirectories.has(child)) continue;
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

export function dependencyDigests(root) {
  return Promise.all(packages.map(directory => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { root: path.join(root, directory, 'node_modules') } });
    worker.once('message', digest => resolve([directory, digest]));
    worker.once('error', reject);
    worker.once('exit', code => { if (code !== 0) reject(new Error('Dependency verification worker exited: ' + code)); });
  })));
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

export async function captureBuildContext(root) {
  const pendingDependencies = dependencyDigests(root);
  pendingDependencies.catch(() => {});
  const environment = buildEnvironment(process.env);
  const tools = {
    node: [process.execPath, process.version, process.platform, process.arch],
    go: buildGoEnvironment(JSON.parse(probe(root, 'go', ['env', '-json']))),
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
  const dependencies = await pendingDependencies;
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
  return { schema: 2, root: realpathSync(root), source: captureSourceBuildIdentity(root, undefined, { renderer: true }), environment, tools, dependencies, external };
}

export function verifyBuildContexts(before, after) {
  // Installing a previously absent pinned Rust toolchain is the sole allowed
  // preparation change. Never admit changed sources, dependencies or settings.
  const comparable = structuredClone(after);
  for (const name of ['cargo', 'rustc']) {
    if (before.tools.rust[name] === null) comparable.tools.rust[name] = null;
  }
  if (JSON.stringify(before) !== JSON.stringify(comparable)) throw new Error('Build inputs changed during preparation; rerun from a stable checkout.');
}

export function buildInputKey(context) { return hash(JSON.stringify(context)); }

function inputGroups(context) {
  return Object.fromEntries(Object.entries(context).map(([name, value]) => [name, hash(JSON.stringify(value))]));
}

export function rendererKey(context) {
  if (!context.source.renderer) return null;
  const { REDEVEN_DESKTOP_BUNDLE_COMMIT, ...environment } = context.environment;
  return buildInputKey({ ...context, source: context.source.renderer, environment });
}

export function embeddedDigest(root) {
  return hash(JSON.stringify(['internal/envapp/ui/dist/env', 'internal/plugin_flower_ui/dist', 'internal/codeapp/ui/dist', 'internal/ai/worker_models']
    .map(directory => treeDigest(path.join(root, directory)))));
}

export function reusableComponent(root, stateRoot, key, component) {
  if (!['desktop', 'embeds'].includes(component)) throw new Error('Unknown renderer component');
  if (!/^[a-f0-9]{64}$/u.test(key ?? '')) return false;
  try {
    const receipt = JSON.parse(readFileSync(receiptPath(stateRoot), 'utf8'));
    return receipt.schema === 2 && receipt.renderer === key && (component === 'desktop'
      ? receipt.outputs.desktop === treeDigest(path.join(root, 'desktop/dist'))
      : receipt.embeds === embeddedDigest(root));
  } catch { return false; }
}

function receiptPath(stateRoot) { return path.join(stateRoot, 'desktop/dev-build-v1.json'); }
function bundleRoot(stateRoot, name) {
  if (!/^[a-f0-9]{64}$/u.test(name || '')) throw new Error('Invalid cached bundle identity');
  return path.join(stateRoot, 'desktop/bundles', name);
}
function outputs(root, bundle) {
  // Desktop executes from dist; Runtime runs the self-contained immutable
  // snapshot. Embedded asset directories are not consulted on this fast path.
  return { desktop: treeDigest(path.join(root, 'desktop/dist')), bundle: treeDigest(bundle) };
}

export function lookupBuild(root, stateRoot, context) {
  try {
    const receipt = JSON.parse(readFileSync(receiptPath(stateRoot), 'utf8'));
    if (receipt.schema !== 2) return { reason: 'previous build uses an older receipt' };
    if (receipt.input !== buildInputKey(context)) {
      const changed = Object.entries(inputGroups(context)).filter(([name, digest]) => receipt.groups?.[name] !== digest);
      return { reason: 'changed inputs: ' + changed.map(([name]) => name).join(', ') };
    }
    const bundle = bundleRoot(stateRoot, receipt.bundle);
    if (hash(readFileSync(path.join(bundle, 'desktop-bundle-manifest.json'))) !== receipt.bundle) return { reason: 'bundle manifest changed' };
    if (JSON.stringify(outputs(root, bundle)) !== JSON.stringify(receipt.outputs)) return { reason: 'built files changed' };
    verifySourceBuildIdentity(root, context.source);
    return { bundle };
  } catch (error) {
    if (/Source changed/u.test(error.message)) throw error;
    return { reason: 'no complete verified build is available' };
  }
}

export function recordBuild(root, stateRoot, context, bundle, embeds = null) {
  if (path.resolve(bundle) !== bundleRoot(stateRoot, path.basename(bundle))) throw new Error('Build must belong to this development profile');
  verifySourceBuildIdentity(root, context.source);
  const receipt = { schema: 2, input: buildInputKey(context), groups: inputGroups(context), renderer: rendererKey(context), embeds, bundle: path.basename(bundle), outputs: outputs(root, bundle) };
  const file = receiptPath(stateRoot);
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.tmp.' + process.pid;
  writeFileSync(temporary, JSON.stringify(receipt) + '\n', { mode: 0o600 });
  renameSync(temporary, file);
}

if (!isMainThread) parentPort.postMessage(treeDigest(workerData.root, { dependencies: true }));

if (isMainThread && import.meta.main) {
  try {
    const [operation, root, stateRoot, input, bundle, embeds] = process.argv.slice(2);
    if (operation === 'capture') console.log(JSON.stringify(await captureBuildContext(root)));
    else if (operation === 'key') console.log(buildInputKey(JSON.parse(input)));
    else if (operation === 'renderer-key') console.log(rendererKey(JSON.parse(input)) ?? '');
    else if (operation === 'embeds') console.log(embeddedDigest(root));
    else if (operation === 'reuse') console.log(reusableComponent(root, stateRoot, input, bundle) ? 'yes' : 'no');
    else if (operation === 'lookup') {
      const result = lookupBuild(root, stateRoot, JSON.parse(input));
      if (result.bundle) console.log(result.bundle);
      else console.error('[dev-build] Rebuild required: ' + result.reason + '.');
    } else if (operation === 'compare') verifyBuildContexts(JSON.parse(input), JSON.parse(bundle));
    else if (operation === 'record') recordBuild(root, stateRoot, JSON.parse(input), bundle, embeds);
    else throw new Error('Unknown development build cache operation');
  } catch (error) {
    console.error('[dev-build] ' + error.message);
    process.exitCode = 1;
  }
}
