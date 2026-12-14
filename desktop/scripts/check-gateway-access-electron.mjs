import { buildDesktopMain } from './build-main.mjs';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';
import { build } from 'esbuild';
import { buildPluginWebQualification } from '../../scripts/build_plugin_web_qualification.mjs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';

const session = await createDesktopTestSession(import.meta.url, {
  timeoutMs: 180000,
});
await session.run(async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const browserNodePaths = [path.join(root, '../internal/envapp/ui_src/node_modules')];
  execFileSync(path.join(root, '../scripts/check_desktop_electron_test_runtime.sh'), [], { stdio: 'inherit' });
  const configPath = process.argv[2];
  const fixture = JSON.parse(await readFile(configPath, 'utf8'));
  const output = path.join(process.env.FLOEGENCE_TEST_REPORTS || path.join(root, 'dist'), 'gateway-access-acceptance');
  await mkdir(output, { recursive: true });
  await rm(path.join(output, 'report.json'), { force: true });
  const runner = path.join(output, 'runner.cjs');
  if (process.env.REDEVEN_PLUGIN_WEB_QUALIFICATION === '1') {
    await buildPluginWebQualification(output);
    await build({ entryPoints: [path.join(root, '../internal/envapp/ui_src/src/test/pluginWebBrowser.fixture.ts')], outfile: path.join(output, 'plugin-web.js'), bundle: true, platform: 'browser', format: 'iife', globalName: 'PluginWebAcceptance', nodePaths: browserNodePaths });
  }
  await build({
    entryPoints: [path.join(root, 'scripts/fixtures/gateway-runtime-browser.ts')],
    outfile: path.join(output, 'runtime-browser.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'GatewayAcceptance',
    nodePaths: browserNodePaths,
  });
  await buildDesktopMain({
    entryPoint: 'scripts/fixtures/gateway-access-electron.ts',
    outfile: runner,
    report: false,
    banner: {
      js: `var require = require('node:module').createRequire(${JSON.stringify(path.join(root, 'package.json'))});`,
    },
  });
  await session.evidence(path.join(output, 'report.json'));
  const child = await session.spawn(
    electron,
    [runner, `--user-data-dir=${fixture.state}/electron`, `--redeven-smoke-run=${randomUUID()}`],
    {
      stdio: 'inherit',
      cwd: fixture.state,
      detached: process.platform !== 'win32',
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: undefined,
        REDEVEN_GATEWAY_FIXTURE: configPath,
        REDEVEN_GATEWAY_OUTPUT: output,
      },
    },
  );
  await writeFile(
    path.join(output, 'runtime.json'),
    JSON.stringify(
      {
        commit: execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: root,
          encoding: 'utf8',
        }).trim(),
        sourceDirty: Boolean(
          execFileSync('git', ['status', '--porcelain'], {
            cwd: root,
            encoding: 'utf8',
          }).trim(),
        ),
        pid: child.pid,
        goPID: fixture.goPID,
        gatewayPort: Number(new URL(fixture.gateway).port),
        state: fixture.state,
      },
      null,
      2,
    ),
  );
  const result = await session.wait(child, 90_000);
  if (result.code !== 0 || result.signal) throw new Error(`Gateway Electron qualification failed: ${JSON.stringify(result)}`);
  const report = JSON.parse(await readFile(path.join(output, 'report.json'), 'utf8'));
  if (report.scenarioStatus !== 'passed' || report.cases.length < 8) throw new Error('Gateway qualification report is incomplete');
  await session.writeEvidence(path.join(output, 'report.json'), report);
  console.log(`Assertions complete: Gateway Electron qualification (${report.cases.length} cases)`);
});
