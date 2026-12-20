import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import {
  activateSession,
  selectSurface,
  sendTerminalCommand,
  runtimeTrace,
} from '../../internal/envapp/ui_src/scripts/checkSemanticTerminalCarrier.mjs';
import { exerciseClientExit } from '../../internal/envapp/ui_src/scripts/sharedTerminalModel.mjs';
import {
  createDesktopTestSession,
  bounded,
  processIdentity,
  sameProcess,
} from '../../scripts/desktop_test_session.mjs';

const output = process.env.FLOEGENCE_TEST_REPORTS;
const session = await createDesktopTestSession(import.meta.url, { reportFile: path.join(output, 'lifecycle.json') });
await session.run(async () => {
  const desktop = path.resolve(import.meta.dirname, '..');
  const bundle = process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT;
  const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
  const binary = path.join(bundle, 'redeven');
  const directory = await session.directory(await mkdtemp(path.join(tmpdir(), 'rd-quit-')));
  const root = path.join(directory, 'state');
  const home = path.join(directory, 'home');
  await session.target(binary, root);
  await mkdir(home);
  await mkdir(path.join(root, 'local-environment'), { recursive: true });
  await writeFile(
    path.join(root, 'local-environment/config.json'),
    JSON.stringify({
      runtime_config_version: 1,
      agent_home_dir: home,
      shell: '/bin/bash',
      permission_policy: { schema_version: 1, local_max: { read: true, write: true, execute: true } },
    }),
  );
  const env = {
    ...process.env,
    HOME: home,
    ELECTRON_RUN_AS_NODE: undefined,
    REDEVEN_STATE_ROOT: root,
    REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(directory, 'profile'),
    REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'),
    REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'),
    REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1',
    REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0',
    REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0',
    REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version,
    REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit,
  };
  const report = {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: desktop, encoding: 'utf8' }).trim(),
    checks: [],
    clients: [],
  };
  assert(report.commit.startsWith(manifest.commit));
  const runtime = () => {
    const inventory = JSON.parse(
      execFileSync(binary, ['desktop-target-process-inventory', '--target-root', root], { encoding: 'utf8' }),
    );
    const instances = inventory.instances.filter((x) => x.role === 'runtime');
    assert.equal(instances.length, 1);
    return processIdentity(instances[0].pid);
  };
  let app, welcome, page, panel, surface, original;
  const client = {
    trackModelPort: (port) => session.port(port),
    async open() {
      app = await session.launchElectron(_electron, {
        executablePath: electron,
        cwd: directory,
        args: [desktop, '--user-data-dir=' + env.REDEVEN_DESKTOP_USER_DATA_ROOT],
        env,
      });
      report.clients.push(app.process().pid);
      welcome = await app.firstWindow();
      await welcome.waitForFunction(() => Boolean(window.redevenDesktopLanguage));
      await welcome.evaluate(() => window.redevenDesktopLanguage.setPreference('en-US'));
      await welcome.waitForFunction(
        async () =>
          (
            await window.redevenDesktopSettings.requestRuntimeFlower({
              method: 'GET',
              path: '/_redeven_proxy/api/ai/readiness',
            })
          ).ok,
        undefined,
        { timeout: 60000 },
      );
      if (!original) original = runtime();
      assert(sameProcess(original, runtime()), 'Runtime replaced on reopen');
      report.runtimePID = original.pid;
      await welcome
        .getByRole('button', { name: /^(Open|Show) window$/ })
        .first()
        .click({ timeout: 30000 });
      page = await bounded(
        async () => {
          while (true) {
            const win = app
              .context()
              .pages()
              .find((p) => p.url().includes('/_redeven_proxy/env/'));
            if (win) return win;
            await delay(50);
          }
        },
        30000,
        'Environment window',
      );
      panel = await selectSurface(page, 'panel');
    },
    async api(route, method = 'GET', body) {
      const result = await welcome.evaluate((request) => window.redevenDesktopSettings.requestRuntimeFlower(request), {
        path: route,
        method,
        body,
      });
      assert(result.ok, route + ' ' + JSON.stringify(result).slice(0, 300));
      return result.data;
    },
    async attach(id, owner = 'redi') {
      surface = await activateSession(panel, id);
      await panel.locator(`[data-terminal-control="${owner}"] [data-terminal-share="${id}"]:visible`).first().waitFor({ timeout: 10000 });
    },
    async compare(frame) {
      const trace = await runtimeTrace(surface);
      assert.deepEqual([trace.sequence, trace.frame_cols, trace.frame_rows], [frame.sequence, frame.cols, frame.rows]);
      await page.screenshot({ path: path.join(output, 'window-' + report.clients.length + '.png') });
    },
    view: () => ({ app: page, panel }),
    async useAfterTask(id, command) {
      surface = await activateSession(panel, id);
      assert.equal(await panel.locator('[data-terminal-control]').count(), 0);
      await page.screenshot({ path: path.join(output, 'after-task.png') });
      await sendTerminalCommand(page, command, surface);
    },
    async quit() {
      const child = app.process();
      await session.closeElectron(app);
      assert.equal(child.exitCode, 0);
      assert.equal(child.signalCode, null);
      assert(!processIdentity(child.pid));
      assert(sameProcess(original, runtime()));
      app = undefined;
    },
    async take() {
      await panel.getByRole('button', { name: 'Take over' }).first().click();
      await panel.locator('[data-terminal-control="human"]').first().waitFor();
      await sendTerminalCommand(page, "printf 'USER-%s-%s\\n' $shared $$", surface);
    },
  };
  try {
    await exerciseClientExit(client, report);
    await client.quit();
    await session.writeEvidence(path.join(output, 'desktop-exit.json'), report);
  } catch (error) {
    console.log(report);
    await page?.screenshot({ path: path.join(output, 'failed.png') }).catch(() => {});
    throw error;
  }
});
