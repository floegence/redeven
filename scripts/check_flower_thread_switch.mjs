import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDesktopTestSession } from './desktop_test_session.mjs';
import { collectThreadSwitch } from './flower_thread_switch_collector.mjs';
import { evaluateThreadSwitch, switchBudget } from './flower_thread_switch_contract.mjs';
const root = path.resolve(import.meta.dirname, '..');
const argument = name => process.argv.find(value => value.startsWith('--' + name + '='))?.slice(name.length + 3);
const external = argument('fixture');
assert.ok(process.argv.slice(2).every(value => /^(--fixture|--output|--threads)=/u.test(value)), 'No workload or budget overrides');
const output = argument('output') ?? path.join(await mkdtemp(path.join(tmpdir(), 'flower-switch-evidence-')), 'report.json');
await mkdir(path.dirname(output), { recursive: true });
const source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const sourceDirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim() !== '';
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 3600000 });
await session.run(async () => {
 const temporary = await session.directory(await mkdtemp(path.join(tmpdir(), 'flower-switch-runtime-')));
 const dist = path.join(temporary, 'dist'), state = path.join(temporary, 'state'), ai = path.join(state, 'ai');
 let info, manifest, backend;
 if (external) info = JSON.parse(await readFile(external, 'utf8'));
 else {
  assert.equal(sourceDirty, false, 'Formal qualification requires clean committed source');
  await mkdir(ai, { recursive: true });
  await writeFile(path.join(state, 'qualification-owner.json'), JSON.stringify({ purpose: 'thread-open-qualification' }));
  const module = JSON.parse(execFileSync('go', ['list', '-m', '-json', 'github.com/floegence/floret/v7'], { cwd: root, env: { ...process.env, GOWORK: 'off' }, encoding: 'utf8' }));
  assert.ok(!module.Replace && module.Version && module.Dir, 'Only the published upstream writer owns canonical fixture records');
  const seed = await session.spawn('go', ['test', './runtime', '-run', '^TestWriteLongThreadQualificationFixture$', '-count=1', '-v', '-timeout=45m'], {
   cwd: module.Dir, env: { ...process.env, GOWORK: 'off', FLORET_LONG_THREAD_FIXTURE_DIR: ai, FLORET_LONG_THREAD_FIXTURE_SCALE: '100', FLORET_LONG_THREAD_FIXTURE_SINGLE_TURN: '0' }, stdio: 'inherit',
  }, { kind: 'published-history-writer', allowCleanExit: true });
  await session.wait(seed, 2700000); assert.equal(seed.exitCode, 0);
  manifest = JSON.parse(await readFile(path.join(ai, 'manifest.json'), 'utf8'));
  assert.ok(manifest.items >= switchBudget.minimumItems);
  const build = await session.spawn(process.execPath, ['scripts/qualify_flower_cpu.mjs', '--build', '--dist=' + dist], { cwd: root, stdio: 'inherit' }, { kind: 'qualification-build', allowCleanExit: true });
  await session.wait(build, 180000); assert.equal(build.exitCode, 0);
  const log = createWriteStream(output + '.runtime.log');
  await session.defer('runtime log', () => new Promise(resolve => log.end(resolve)));
  backend = await session.spawn('go', ['test', './internal/codeapp/appserver', '-run', '^TestServerFlowerHistoryScrollQualification$', '-count=1', '-v', '-timeout=15m'], {
   cwd: root, env: { ...process.env, GOWORK: 'off', REDEVEN_HISTORY_HTTP_STATE: state, REDEVEN_THREAD_OPEN_ID: manifest.thread_id, REDEVEN_THREAD_OPEN_DIST: dist, REDEVEN_THREAD_OPEN_SYNTHETIC: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  }, { kind: 'product-http-fixture', allowCleanExit: true });
  backend.stdout.pipe(log, { end: false }); backend.stderr.pipe(log, { end: false });
  const deadline = Date.now() + 180000;
  while (!info) {
   try { info = JSON.parse(await readFile(path.join(state, 'fixture.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
   assert.equal(backend.exitCode, null, 'Fixture must remain alive'); assert.ok(Date.now() < deadline, 'Fixture startup deadline');
   if (!info) await new Promise(resolve => setTimeout(resolve, 200));
  }
  await session.defer('read-only fixture', async () => { await fetch(info.url + '/fixture?op=quit'); await session.wait(backend, 15000); });
 }
 const require = createRequire(path.join(root, 'internal/envapp/ui_src/package.json'));
 const desktop = createRequire(path.join(root, 'desktop/package.json'));
 const { _electron: electron } = require('playwright');
 const application = await session.launchElectron(electron, { executablePath: desktop('electron'), args: [path.join(root, 'internal/flower_ui/testing/performance/desktop.cjs'), '--redeven-smoke-run=long-thread-gate'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, FLOWER_PERF_PROFILE: path.join(temporary, 'profile'), FLOWER_PERF_URL: info.url + '/?cpu=1&edit-reads=1&thread=' } });
 const page = await application.firstWindow();
 const ids = argument('threads')?.split(',') ?? [info.thread, info.control];
 assert.ok(ids.length >= 2 && ids.every(Boolean));
 const report = { source, sourceDirty, upstream: execFileSync('go', ['list', '-m', '-f', '{{.Version}}', 'github.com/floegence/floret/v7'], { cwd: root, env: { ...process.env, GOWORK: 'off' }, encoding: 'utf8' }).trim(), manifest, ...await collectThreadSwitch(page, ids) };
 report.acceptance = evaluateThreadSwitch(report);
 await writeFile(output, JSON.stringify(report, null, 2));
 console.log(JSON.stringify({ evidence: output, ...report.acceptance }));
 assert.equal(report.acceptance.passed, true, report.acceptance.failures.join(', '));
});
