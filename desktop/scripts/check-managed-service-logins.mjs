import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';
import { waitFor } from '../../scripts/smoke_desktop_plugins.mjs';

const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 240000 });
await session.run(async () => {
  assert.equal(process.env.REDEVEN_DISPOSABLE_LOGIN_TEST, '1', 'Run only with a disposable OS account and keyring');
  const desktop = path.resolve(import.meta.dirname, '..');
  const { _electron } = createRequire(path.join(desktop, '../internal/envapp/ui_src/package.json'))('playwright');
  const magpie = process.env.REDEVEN_QA_MAGPIE_BINARY;
  const bundle = process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT;
  assert.ok(magpie && path.isAbsolute(magpie) && !magpie.includes("'"));
  assert.ok(bundle && path.isAbsolute(bundle));
  const directory = await session.directory(await mkdtemp(path.join(tmpdir(), 'redeven-service-login-')));
  const home = path.join(directory, 'home'), state = path.join(directory, 'state');
  await mkdir(home);
  await mkdir(path.join(state, 'local-environment'), { recursive: true });
  await writeFile(path.join(state, 'local-environment/config.json'), JSON.stringify({runtime_config_version: 1, agent_home_dir: home, shell: '/bin/sh', permission_policy: {schema_version: 1, local_max: {read: true, write: true, execute: true}}}), { mode: 0o600 });
  await session.target(path.join(bundle, 'redeven'), state);
  let app, envPage, serviceID;
  const instanceKey = randomUUID();
  const launch = async () => {
    app = await session.launchElectron(_electron, { executablePath: process.env.REDEVEN_QA_ELECTRON || createRequire(import.meta.url)('electron'), args: [desktop, '--lang=en-US', ...(process.platform === 'linux' ? ['--password-store=gnome-libsecret'] : [])], cwd: directory,
      chromiumSandbox: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, REDEVEN_STATE_ROOT: state, REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(directory, 'profile'), REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'), REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'), REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1', REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0', REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0' } });
    const welcome = await waitFor(() => app.context().pages().find(page => page.url().includes('/welcome/')), 45000, 'Welcome');
    await welcome.getByRole('button', { name: /^(Open|Show) window$/ }).first().click();
    const confirm = welcome.getByRole('button', { name: 'Start and open', exact: true }).last();
    if (await confirm.isVisible()) await confirm.click();
    try { envPage = await waitFor(async () => {
      for (const page of app.context().pages()) if (page.url().includes('/_redeven_proxy/env/') && await page.getByRole('tab', { name: 'Activity', exact: true }).isVisible().catch(() => false)) return page;
    }, 30000, 'interactive Environment'); }
    catch (error) { console.error('Isolated launcher:', (await welcome.locator('body').innerText()).slice(-1600)); throw error; }
    await envPage.getByRole('tab', { name: 'Activity', exact: true }).click();
    await envPage.getByRole('button', { name: 'Web Services', exact: true }).click();
  };
  const api = (resource, body) => envPage.evaluate(async ({ resource, body }) => {
    const response = await fetch('/_redeven_proxy/api/managed-web-' + resource, { method: body ? 'POST' : 'GET', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body) });
    const json = await response.json();
    if (!response.ok) throw new Error(`${response.status}: ${json.error_code || json.error?.code || 'request failed'}`);
    return json.data;
  }, {resource, body});
  const row = () => envPage.locator(`[data-managed-service-id="${serviceID}"]`);
  const opened = () => waitFor(() => app.context().pages().find(page => /^http:\/\/pf-.*\.localhost:/u.test(page.url())), 20000, 'protected service view');
  const authenticated = view => waitFor(() => view.evaluate(async () => (await fetch('/', {cache: 'no-store'})).status === 200 && !!document.body?.innerText.trim() && !document.querySelector('input[type=password]')), 12000, 'authenticated application document');
  const open = async () => { await row().getByRole('button', { name: 'Open', exact: true }).click(); return opened(); };
  const close = () => app.evaluate(({BrowserWindow}) => {
    const host = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('data:text/html') && window.contentView.children.length);
    if (!host) throw new Error('Missing trusted toolbar window');
    host.close();
  });
  const trustedToolbar = () => waitFor(async () => { for (const page of app.context().pages()) if (page.url().startsWith('data:text/html') && await page.locator('#browser-login').isVisible()) return page; }, 12000, 'login toolbar');
  const choose = async label => {
    const toolbar = await trustedToolbar();
    await toolbar.locator('#browser-login svg').waitFor();
    await app.evaluate(({Menu}) => {
      const original = Menu.prototype.popup;
      Menu.prototype.popup = function(...args) { Menu.prototype.popup = original; globalThis.serviceLoginTestMenu = this; return original.apply(this, args); };
    });
    await toolbar.locator('#browser-login').click();
    await app.evaluate(({BrowserWindow}, label) => {
      const menu = globalThis.serviceLoginTestMenu;
      delete globalThis.serviceLoginTestMenu;
      const item = menu?.items.find(item => item.label === label && item.enabled);
      if (!item) throw new Error('Expected enabled menu action: ' + label);
      menu.closePopup(); item.click(item, BrowserWindow.getFocusedWindow(), {});
    }, label);
  };
  try {
    await launch();
    const template = await api('service-templates', {request_id: randomUUID(), name: 'Magpie login acceptance', spec: {schema_version: 7, kind: 'host', endpoint: {scheme: 'http', path: '/', health_path: '/', startup_timeout_sec: 60}, host: {start_script: `export MAGPIE_WEB_KEY='${instanceKey}' HOME="$REDEVEN_SERVICE_DATA_DIR"; exec '${magpie}' web --addr "127.0.0.1:$REDEVEN_SERVICE_PORT" --no-open`}}});
    const install = { request_id: randomUUID(), template_id: template.template_id, deployment: 'host', workspace_path: path.join(home, 'magpie') };
    const plan = await api('services/install-plans', install);
    serviceID = (await api('services', {...install, plan_digest: plan.plan_digest})).service.service_id;
    await waitFor(async () => (await api('services')).services.find(entry => entry.service_id === serviceID)?.status === 'running', 60000, 'Magpie readiness');
    await envPage.reload();
    await envPage.getByRole('tab', { name: 'Activity', exact: true }).click();
    await envPage.getByRole('button', { name: 'Web Services', exact: true }).click();
    let view = await open(); await view.locator('input[type=password]').waitFor();
    const signIn = async () => {
      await view.locator('input[type=password]').fill(instanceKey);
      await view.getByRole('button', { name: 'Sign in' }).click();
      await authenticated(view);
    };
    const prompt = async () => (await trustedToolbar()).getByRole('region', { name: 'Remember this sign-in?' });
    await view.locator('input[type=password]').fill(randomUUID());
    const [rejected] = await Promise.all([view.waitForResponse(response => response.request().isNavigationRequest() && response.request().method() === 'POST'), view.getByRole('button', { name: 'Sign in' }).click()]);
    assert.ok(rejected.status() >= 400, 'Magpie must reject the incorrect key');
    assert.equal(await (await prompt()).isVisible(), false);
    console.log('PASS: rejected key does not offer to remember a session');
    await close(); await waitFor(() => view.isClosed(), 10000, 'rejected sign-in closed'); view = await open();
    await signIn();
    const evidence = process.env.FLOEGENCE_TEST_REPORTS;
    if (evidence) await (await prompt()).screenshot({path: path.join(evidence, 'service-sign-in-consent.png'), animations: 'disabled', timeout: 6000});
    await (await prompt()).getByRole('button', {name: 'Not now'}).click({timeout: 6000});
    await close(); await waitFor(() => view.isClosed(), 10000, 'declined session closed');
    view = await open(); await signIn();
    const consent = await prompt();
    assert.equal(await consent.getByRole('checkbox').isChecked(), false);
    await consent.getByRole('button', {name: 'Remember', exact: true}).click();
    await waitFor(() => view.isClosed(), 12000, 'partition switch');
    view = await opened(); await authenticated(view);
    const vault = path.join(directory, 'profile/service-logins');
    const records = async () => Promise.all((await readdir(vault)).map(async file => { const data = await readFile(path.join(vault, file), 'utf8'); assert.ok(!data.includes(instanceKey)); return JSON.parse(data); }));
    assert.ok((await records()).every(record => !record.accounts.length));
    console.log('PASS: direct sign-in offers a real choice, declining does not persist, remembering does not save the key');
    await close(); await waitFor(() => view.isClosed(), 10000, 'closed window');
    view = await open(); await view.waitForLoadState('domcontentloaded');
    await authenticated(view);
    console.log('PASS: protected Magpie sign-in survives closing the product window');
    await session.closeElectron(app); app = undefined;
    await launch();
    view = await open(); await view.waitForLoadState('domcontentloaded');
    await authenticated(view);
    console.log('PASS: the same service is still signed in after Desktop relaunch');
    await choose('Reopen in a temporary window');
    await waitFor(() => view.isClosed(), 12000, 'temporary switch'); view = await opened();
    await signIn(); assert.equal(await (await prompt()).isVisible(), false);
    await close(); await waitFor(() => view.isClosed(), 10000, 'closed temporary window');
    view = await open(); await view.waitForLoadState('domcontentloaded');
    await authenticated(view);
    await choose('Remember sign-in on this device');
    await waitFor(() => view.isClosed(), 12000, 'forgotten session'); view = await opened();
    await signIn();
    const secondConsent = await prompt();
    await secondConsent.getByRole('checkbox').check();
    await secondConsent.getByRole('button', {name: 'Remember', exact: true}).click();
    await waitFor(() => view.isClosed(), 12000, 'explicit credential opt-in'); view = await opened(); await authenticated(view);
    await waitFor(async () => (await records()).some(record => record.accounts.length === 1), 5000, 'encrypted credential saved');
    await choose('Remember sign-in on this device');
    await waitFor(() => view.isClosed(), 12000, 'second session cleared'); view = await opened();
    const field = view.locator('input[type=password]'); await field.waitFor();
    await choose('Fill saved login');
    await waitFor(async () => await field.inputValue() === instanceKey, 10000, 'explicit fill without submission');
    console.log('PASS: temporary isolation, clear session independently, OS-vault fill without submit');
  } catch (error) {
    console.error('Service login scenario failed:', error.message);
    throw error;
  } finally {
    try {
      if (serviceID && envPage && !envPage.isClosed()) {
        const request = {action: 'uninstall', delete_data: false, delete_workspace: false};
        const plan = await api(`services/${serviceID}/management-plans`, request);
        await api(`services/${serviceID}/operations`, {...request, request_id: randomUUID(), plan_digest: plan.plan_digest});
        await waitFor(async () => (await api('services')).services.find(entry => entry.service_id === serviceID)?.management_state !== 'active', 60000, 'uninstall');
      }
    } finally { await session.closeElectron(app); }
  }
});
