import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';
import { installInspectedPackage, waitFor } from '../../scripts/smoke_desktop_plugins.mjs';
import { verifyPluginFirstPresentation } from '../../scripts/smoke_desktop_plugin_first_presentation.mjs';
import { verifyPluginInitialMotion } from '../../scripts/smoke_desktop_plugin_initial_motion.mjs';

const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 600000 });
await session.run(async () => {
  const desktop = fileURLToPath(new URL('../', import.meta.url));
  const root = path.resolve(desktop, '..');
  const require = createRequire(path.join(desktop, 'package.json'));
  const { _electron } = createRequire(path.join(root, 'internal/envapp/ui_src/package.json'))('playwright');
  const bundle = process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT;
  assert.ok(bundle && path.isAbsolute(bundle), 'Select a verified published-source Desktop bundle');
  const packages = JSON.parse(process.env.REDEVEN_PLUGIN_PRESENTATION_PACKAGES ?? '[]');
  assert.ok(packages.length >= 2, 'Supply verified public Weather and Mind Map packages and optional reviewed motion fixtures');
  const motionCases = JSON.parse(process.env.REDEVEN_PLUGIN_PRESENTATION_MOTION_CASES ?? '[]');
  assert.ok(Array.isArray(motionCases));
  assert.ok(motionCases.every(value => ['name', 'input', 'content', 'controls', 'modulePattern'].every(key => typeof value[key] === 'string' && value[key])));
  assert.ok(packages.every(value => typeof value === 'string' && path.isAbsolute(value)));
  const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
  const directory = await session.directory(await mkdtemp(path.join(tmpdir(), 'redeven-plugin-presentation-')));
  const stateRoot = path.join(directory, 'state');
  const home = path.join(directory, 'home');
  await mkdir(path.join(stateRoot, 'local-environment'), { recursive: true });
  await mkdir(home);
  await session.target(path.join(bundle, 'redeven'), stateRoot);
  await writeFile(path.join(stateRoot, 'local-environment/config.json'), JSON.stringify({
    runtime_config_version: 1, agent_home_dir: home, shell: '/bin/sh',
    permission_policy: { schema_version: 1, local_max: { read: true, write: true, execute: true } },
  }), { mode: 0o600 });
  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  await session.port(port);
  execFileSync(path.join(root, 'scripts/check_desktop_electron_test_runtime.sh'), [desktop], { stdio: 'inherit' });
  const application = await session.launchElectron(_electron, {
    executablePath: require('electron'), args: [desktop, `--user-data-dir=${directory}/profile`], cwd: directory,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined,
      REDEVEN_STATE_ROOT: stateRoot, REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(directory, 'profile'),
      REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'), REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'),
      REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1', REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0',
      REDEVEN_DESKTOP_LOCAL_UI_BIND: `127.0.0.1:${port}`, REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT: bundle,
      REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version, REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit,
    },
  });
  const evidence = path.resolve(process.env.REDEVEN_PLUGIN_PRESENTATION_REPORT_DIR ?? path.join(desktop, 'dist/plugin-first-presentation'));
  await mkdir(evidence, { recursive: true });
  const report = { passed: false, bundle: manifest, packages: [], scope: 'Isolated native Desktop; public official packages and optional reviewed fixtures; real Host, sandbox and Worker' };
  let page, credential;
  try {
    const context = application.context();
    await context.addInitScript(() => localStorage.setItem('redeven_ui_language_preference', 'en-US'));
    context.on('request', async request => {
      if (new URL(request.url()).pathname === '/api/local/plugin/session/ready') {
        credential = (await request.allHeaders())['x-redeven-plugin-session'];
      }
    });
    const welcome = await waitFor(() => context.pages().find(entry => entry.url().includes('/welcome/')), 60000, 'Desktop welcome');
    await welcome.getByRole('button', { name: /^((Open|Show) window|(打开|显示)窗口)$/ }).first().click({ timeout: 60000 });
    page = await waitFor(() => context.pages().find(entry => entry.url().includes('/_redeven_proxy/env/')), 30000, 'Desktop environment');
    page.setDefaultTimeout(30000);
    await waitFor(() => credential, 30000, 'authenticated plugin session');
    const request = async (pathname, body) => {
      const result = await page.evaluate(async ({ pathname, body, credential }) => {
        const response = await fetch(pathname, { method: 'POST', credentials: 'include',
          headers: { 'content-type': 'application/json', 'x-redevplugin-csrf': 'redeven-env-v1', 'x-redeven-plugin-session': credential },
          body: JSON.stringify(body) });
        return { status: response.status, body: await response.json() };
      }, { pathname, body, credential });
      assert.ok([200, 202].includes(result.status), `Plugin request failed: ${result.status} ${result.body.error_code ?? ''}`);
      assert.equal(result.body.ok, true);
      return result.body.data;
    };
    for (const packagePath of packages) {
      const bytes = (await readFile(packagePath)).toString('base64');
      const result = await page.evaluate(async ({ bytes, credential }) => {
        const response = await fetch('/_redevplugin/api/plugins/external-packages/upload/inspect', {
          method: 'POST', credentials: 'include',
          headers: { 'content-type': 'application/vnd.redevplugin.package+zip', 'x-redevplugin-csrf': 'redeven-env-v1', 'x-redeven-plugin-session': credential },
          body: Uint8Array.from(atob(bytes), value => value.charCodeAt(0)),
        });
        return { status: response.status, body: await response.json() };
      }, { bytes, credential });
      assert.equal(result.status, 200, 'Public official package inspection');
      assert.equal(result.body.ok, true);
      const inspection = result.body.data;
      const receipt = await installInspectedPackage(request, inspection);
      report.packages.push({ file: path.basename(packagePath), pluginID: inspection.plugin_id, version: inspection.version,
        archiveSHA256: createHash('sha256').update(Buffer.from(bytes, 'base64')).digest('hex'),
        sha256: inspection.inspected_hashes.package_sha256,
        pluginInstanceID: receipt.execution.plugin_instance_id, outcome: receipt.mutation_outcome });
    }
    for (const installed of report.packages) {
      let plugin = (await request('/_redevplugin/api/plugins/catalog/query', {})).plugins
        .find(value => value.plugin_instance_id === installed.pluginInstanceID);
      assert.ok(plugin, 'Installed public package appears in the authoritative catalog');
      for (const permission of plugin.security_summary?.permissions ?? []) {
        const granted = await request('/_redevplugin/api/plugins/permissions/grant', {
          plugin_instance_id: plugin.plugin_instance_id, permission_id: permission.permission_id,
          expected_policy_revision: plugin.policy_revision, expected_management_revision: plugin.management_revision,
          expected_revoke_epoch: plugin.revoke_epoch,
        });
        assert.ok(granted.revisions, 'Permission grant supplies authoritative revisions');
        plugin = { ...plugin, ...granted.revisions };
      }
      await waitFor(async () => (await request('/_redevplugin/api/plugins/catalog/query', {})).plugins
        .some(value => value.plugin_instance_id === installed.pluginInstanceID && value.action_state?.can_open),
      30000, 'Installed plugin can open after declared permission review');
    }
    await page.reload();
    Object.assign(report, await verifyPluginFirstPresentation(page, evidence));
    report.passed = false;
    report.motionCases = await verifyPluginInitialMotion(page, evidence, motionCases);
    report.passed = true;
  } catch (error) {
    report.failure = error.message;
    await page?.screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    await session.writeEvidence(path.join(evidence, 'native-first-presentation.json'), report);
    await session.closeElectron(application);
  }
});
