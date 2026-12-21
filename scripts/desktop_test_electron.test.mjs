import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { publishRuntime, sessionExecutable, testElectron } from './desktop_test_electron.mjs';

const executable = 'Electron.app/Contents/MacOS/Electron';
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'electron cache '));
  const run = path.join(root, 'run');
  const destination = path.join(root, 'runtime');
  await mkdir(run);
  t.after(async () => {
    for (const dir of ['runtime/Electron.app', 'runtime/Electron.app/Contents', 'runtime/Electron.app/Contents/MacOS'])
      await chmod(path.join(root, dir), 0o700).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    await rm(root, { recursive: true });
  });
  return { root, run, destination };
}
async function extract(_stage, folder) {
  const file = path.join(folder, executable);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, 'runtime', { mode: 0o700 });
  await symlink('MacOS/Electron', path.join(folder, 'Electron.app/Contents/Current'));
}

test('competing preparations publish one read-only runtime and leave no staging directories', { skip: process.platform === 'win32' }, async t => {
  const { root, run, destination } = await fixture(t);
  const other = path.join(root, 'second run');
  await mkdir(other);
  const ready = Promise.withResolvers();
  let arrivals = 0;
  async function concurrent(...args) {
    await extract(...args);
    if (++arrivals === 2) ready.resolve();
    await ready.promise;
  }
  const [a, b] = await Promise.all([run, other].map(dir => publishRuntime(destination, dir, concurrent)));
  assert.equal(a, b);
  assert.equal(await publishRuntime(destination, other, assert.fail), a);
  assert.equal((await lstat(a)).mode & 0o777, 0o500);
  assert.equal((await lstat(path.join(destination, 'Electron.app'))).mode & 0o777, 0o500);
  assert.equal(await readFile(path.join(destination, 'Electron.app/Contents/Current'), 'utf8'), 'runtime');
  for (const dir of [run, other]) assert.deepEqual(await readdir(dir), []);
});

test('changed runtime fails closed without replacing a possibly active bundle', { skip: process.platform === 'win32' }, async t => {
  const { run, destination } = await fixture(t);
  const file = await publishRuntime(destination, run, extract);
  await chmod(file, 0o700);
  await assert.rejects(publishRuntime(destination, run, assert.fail), /not read-only/);
  await writeFile(file, 'changed');
  await chmod(file, 0o500);
  await assert.rejects(publishRuntime(destination, run, assert.fail), /Invalid cached/);
  assert.equal(await readFile(file, 'utf8'), 'changed');
});

test('failed extraction or escaping links never publish a partial runtime', { skip: process.platform === 'win32' }, async t => {
  const { run, destination } = await fixture(t);
  await assert.rejects(publishRuntime(destination, run, async () => { throw new Error('incomplete'); }), /incomplete/);
  await assert.rejects(publishRuntime(destination, run, async (stage, folder) => {
    await extract(stage, folder);
    await symlink('../../../', path.join(folder, 'Electron.app/Contents/outside'));
  }), /outside runtime/);
  await assert.rejects(lstat(destination), { code: 'ENOENT' });
  assert.deepEqual(await readdir(run), []);
});

test('non-Electron commands, custom executables and package version checks remain distinct', async t => {
  const { root } = await fixture(t);
  assert.equal(await sessionExecutable(process.execPath), process.execPath);
  const custom = path.join(root, 'Custom.app/Contents/MacOS/Custom');
  assert.equal(await sessionExecutable(custom), custom);
  await mkdir(path.join(root, 'node_modules/electron'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ devDependencies: { electron: '1.2.3' } }));
  await writeFile(path.join(root, 'node_modules/electron/package.json'), JSON.stringify({ version: '1.2.4' }));
  await assert.rejects(testElectron(root), /exact pin/);
});

test('managed macOS sessions resolve the exact npm executable into the Redeven cache', {
  skip: process.platform !== 'darwin' || !process.env.FLOEGENCE_TEST_PROJECT_ROOT,
}, async t => {
  const desktop = path.resolve(import.meta.dirname, '../desktop');
  const stock = await realpath(path.join(desktop, 'node_modules/electron'));
  const cached = await testElectron();
  assert.ok(cached.startsWith(path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, 'cache') + path.sep));
  assert.equal(await sessionExecutable(path.join(stock, 'dist', executable)), cached);
  assert.equal(await sessionExecutable(path.join(desktop, 'other', executable)), path.join(desktop, 'other', executable));
  assert.equal((await lstat(cached)).mode & 0o222, 0);
  const run = process.env.FLOEGENCE_TEST_RUN_DIR;
  t.after(() => { process.env.FLOEGENCE_TEST_RUN_DIR = run; });
  process.env.FLOEGENCE_TEST_RUN_DIR = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, 'cache');
  await assert.rejects(testElectron(), /isolated test run/);
});
