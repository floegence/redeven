import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { access, chmod, constants, lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = fileURLToPath(new URL('../desktop', import.meta.url));
const binary = 'Electron.app/Contents/MacOS/Electron';

async function hashFile(file) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}

// Include the helpers, resources, executable bits and framework links, not just the launcher.
async function fingerprint(root, seal) {
  const hash = createHash('sha256');
  async function visit(file) {
    const info = await lstat(file);
    if (info.uid !== process.getuid()) throw new Error('Unexpected Electron runtime owner');
    const name = path.relative(root, file);
    if (info.isSymbolicLink()) {
      const target = await readlink(file);
      if (path.isAbsolute(target) || !(await realpath(file)).startsWith(root + path.sep))
        throw new Error('Electron framework link outside runtime');
      hash.update(JSON.stringify([name, 'link', target]));
      return;
    }
    if (!info.isDirectory() && !(info.isFile() && info.nlink === 1)) throw new Error('Unexpected Electron runtime entry');
    const mode = info.isDirectory() || (info.mode & 0o111) ? 0o500 : 0o400;
    if (seal) await chmod(file, mode);
    else if ((info.mode & 0o7777) !== mode) throw new Error('Electron test runtime is not read-only');
    hash.update(JSON.stringify([name, mode, info.isDirectory() ? 'directory' : await hashFile(file)]));
    if (info.isDirectory()) for (const child of (await readdir(file)).sort()) await visit(path.join(file, child));
  }
  await visit(root);
  return hash.digest('hex');
}

async function discardStage(directory) {
  await chmod(directory, 0o700);
  for (const child of await readdir(directory, { withFileTypes: true }))
    if (child.isDirectory()) await discardStage(path.join(directory, child.name));
  await rm(directory, { recursive: true });
}

// Extract in this run. A concurrent reader sees either no runtime or the complete sealed tree.
export async function publishRuntime(destination, run, extract) {
  const app = path.join(destination, 'Electron.app');
  const receipt = 'bundle.sha256';
  if (!lstatSync(destination, { throwIfNoEntry: false })) {
    const stage = await mkdtemp(path.join(run, 'electron-'));
    try {
      const folder = path.join(stage, 'runtime');
      await extract(stage, folder);
      await access(path.join(folder, binary), constants.X_OK);
      const digest = await fingerprint(path.join(folder, 'Electron.app'), true);
      await writeFile(path.join(folder, receipt), digest, { flag: 'wx', mode: 0o400 });
      // macOS requires write access on a directory moved between parents. Only its envelope is writable.
      await chmod(folder, 0o700);
      try {
        await rename(folder, destination);
      } catch (error) {
        if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
      }
    } finally {
      await discardStage(stage);
    }
  }
  const info = await lstat(destination);
  const stamp = path.join(destination, receipt);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o777) !== 0o700)
    throw new Error('Invalid Electron runtime cache directory: ' + destination);
  const receiptInfo = await lstat(stamp);
  if (!receiptInfo.isFile() || receiptInfo.nlink !== 1 || (receiptInfo.mode & 0o777) !== 0o400 ||
      receiptInfo.uid !== process.getuid() || !(await lstat(app)).isDirectory() ||
      (await readFile(stamp, 'utf8')) !== await fingerprint(app, false))
    throw new Error('Invalid cached Electron test runtime: ' + destination);
  const executable = path.join(destination, binary);
  await access(executable, constants.X_OK);
  return executable;
}

function projectStorage() {
  const root = process.env.FLOEGENCE_TEST_PROJECT_ROOT;
  const run = process.env.FLOEGENCE_TEST_RUN_DIR;
  if (!root || !run || !root.endsWith('/projects/redeven') || !run.startsWith(root + '/runs/') ||
      !/^\d{4}-\d{2}-\d{2}\/\d{6}\.[^/]+$/.test(path.relative(path.join(root, 'runs'), run)))
    throw new Error('Expected the Redeven project cache and an isolated test run');
  const cache = path.join(root, 'cache');
  const downloads = path.join(cache, 'electron');
  const device = lstatSync(desktop).dev;
  if (device === lstatSync('/System/Volumes/Data').dev) throw new Error('Expected external Electron test storage');
  for (const directory of [root, run, cache, downloads]) {
    const stat = lstatSync(directory, { throwIfNoEntry: directory !== downloads });
    if (!stat) continue;
    if (realpathSync(directory) !== directory || !stat.isDirectory() || stat.dev !== device || stat.uid !== process.getuid())
      throw new Error('Invalid Electron test storage: ' + directory);
  }
  return { cache, run, downloads };
}

function managedMac() {
  return process.platform === 'darwin' && (process.env.FLOEGENCE_TEST_PROJECT_ROOT || process.env.FLOEGENCE_TEST_RUN_DIR);
}

export async function testElectron(directory = desktop) {
  const fromDesktop = createRequire(path.join(directory, 'package.json'));
  const pkg = fromDesktop.resolve('electron/package.json');
  const version = fromDesktop('./package.json').devDependencies.electron;
  if (!pkg.startsWith(realpathSync(path.join(directory, 'node_modules')) + path.sep) || fromDesktop(pkg).version !== version)
    throw new Error('Expected Desktop-local Electron package matching the exact pin ' + version);
  if (!managedMac() || directory !== desktop) {
    const executable = fromDesktop('electron');
    if (process.platform === 'darwin' && realpathSync(executable) !== path.join(path.dirname(pkg), 'dist', binary))
      throw new Error('Unexpected Electron binary: ' + executable);
    return executable;
  }
  if (process.env.ELECTRON_OVERRIDE_DIST_PATH) throw new Error('Unexpected Electron distribution override in managed tests');
  const { cache, run, downloads } = projectStorage();
  const fromElectron = createRequire(pkg);
  const checksums = fromElectron('./checksums.json');
  const arch = process.arch;
  const sha = checksums['electron-v' + version + '-darwin-' + arch + '.zip'];
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[a-f0-9]{64}$/.test(sha)) throw new Error('Missing pinned Electron test archive checksum');
  const destination = path.join(cache, 'electron-runtime-' + version + '-darwin-' + arch + '-' + sha);
  return publishRuntime(destination, run, async (stage, folder) => {
    // Use the installer dependencies of this exact Electron package, without running its lazy dist installer.
    const { downloadArtifact } = fromElectron('@electron/get');
    const { extract } = fromElectron('@electron-internal/extract-zip');
    const archive = await downloadArtifact({ version, artifactName: 'electron', platform: 'darwin', arch,
      checksums, cacheRoot: downloads, tempDirectory: stage });
    if (await hashFile(archive) !== sha) throw new Error('Electron archive checksum mismatch');
    await extract(archive, { dir: stage });
    if ((await readFile(path.join(stage, 'version'), 'utf8')).trim() !== version) throw new Error('Unexpected Electron runtime version');
    await mkdir(folder);
    await rename(path.join(stage, 'Electron.app'), path.join(folder, 'Electron.app'));
  });
}

// Only substitute the checkout's stock runtime. Custom binaries and packaged identity tests stay explicit.
export async function sessionExecutable(file) {
  if (!managedMac() || !file?.endsWith('/' + binary)) return file;
  const pkg = createRequire(path.join(desktop, 'package.json')).resolve('electron/package.json');
  return file === path.join(path.dirname(pkg), 'dist', binary) ? testElectron() : file;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(3, await testElectron(process.argv[2]));
