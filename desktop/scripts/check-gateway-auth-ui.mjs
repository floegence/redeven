import { gatewayPickerTrigger, gatewayPickerLabels, chooseGatewayPicker } from './gateway-picker-test-helpers.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createSSHSettingsPreviewServer } from './ssh-settings-preview.mjs';

const output = fileURLToPath(new URL('../dist/gateway-auth-acceptance/', import.meta.url));
await mkdir(output, { recursive: true });
const server = await createSSHSettingsPreviewServer(0, ['gateway-auth.html']);
await server.watcher.close();
const browser = await chromium.launch({ headless: true });
const report = { cases: [], errors: [] };
function mockActions({ environment, connected, gateways }) {
  window.gatewayEnvironment = environment;
  window.savedGateways = gateways;
  window.gatewayRequests = [];
  window.gatewayConnected = connected;
  window.redevenDesktopLauncher = { performAction: async request => {
    window.gatewayRequests.push(request);
    if (request.kind === 'update_gateway_endpoints') return { ok: true, gateway_endpoints: request.endpoints };
    if (request.kind === 'invite_gateway_runtime') return { ok: true, gateway_invitation_code: { code: '123456789ABCDEFGHJKMNPQRSTV', share_addresses: ['https://office.example:7443'] } };
    if (request.kind === 'close_runtime_gateway') { window.gatewayConnected = false; return { ok: true }; }
    if (request.operation === 'status' && request.ssh_password === ' fixture password ') window.gatewayConnected = true;
    if (!window.gatewayConnected) return { ok: false, gateway_error_code: 'SSH_AUTHENTICATION_REQUIRED' };
    if (request.operation === 'preview') return { ok: true, gateway_preview: {
      invitation_id: 'invitation', preview_id: 'a'.repeat(43), purpose: 'join', gateway_id: 'office', gateway_name: 'Office Gateway',
      target_runtime_id: 'udesk26', expires_at_unix_ms: Date.now() + 600000,
    } };
    return { ok: true, gateway_membership: (request.operation==='join'?{attachments:[{gateway_id:'office',gateway_name:'Office Gateway',attachment_id:'attachment',invitation_id:'invitation',attachment_state:'joined',connection_state:'connected',phase:'joined',route_selected:false,endpoints:[]}],counts:{total:1,joined:1,connected:1,joining:0,removing:0},runtime_running:true,observed_at_unix_ms:Date.now()}:{attachments:[],counts:{total:0,joined:0,connected:0,joining:0,removing:0},runtime_running:true,observed_at_unix_ms:Date.now()}) };
  } };
}
try {
  const { createDesktopI18n, listDesktopI18nLocales } = await server.ssrLoadModule(fileURLToPath(new URL('../src/shared/i18n/desktopI18n.ts', import.meta.url)));
  const { runtimeGatewayAccessFixture } = await server.ssrLoadModule(fileURLToPath(new URL('../src/testSupport/runtimeGatewayAccessFixture.ts', import.meta.url)));
  const { buildDesktopWelcomeSnapshot } = await server.ssrLoadModule(fileURLToPath(new URL('../src/main/desktopWelcomeState.ts', import.meta.url)));
  const fixture = runtimeGatewayAccessFixture('ssh');
  const saved = fixture.inputs.preferences.saved_runtime_targets[0];
  const target = { ...saved, ssh_password: '', ssh_password_configured: false,
    host_access: { ...saved.host_access, ssh: { ...saved.host_access.ssh, auth_mode: 'password' } } };
  const environment = buildDesktopWelcomeSnapshot({ ...fixture.inputs, managedRuntimePresenceByTargetID: {},
    preferences: { ...fixture.inputs.preferences, saved_runtime_targets: [target] },
    savedRuntimeTargetHealth: { [target.id]: { status: 'offline', source: 'ssh_runtime_probe', checked_at_unix_ms: Date.now(),
      freshness: 'fresh', offline_reason_code: 'auth_required', offline_reason: 'Waiting for SSH authentication.' } },
  }).environments.find(entry => entry.id === target.id);
  environment.label = 'udesk26';
  environment.managed_runtime_host_access.ssh.auth_mode = 'password';
  for (const [locale, width, connected] of [...listDesktopI18nLocales().map(locale => [locale, 390]), ['zh-CN', 1280]]
    .flatMap(([locale, width]) => [false, true].map(connected => [locale, width, connected]))) {
    const i18n = createDesktopI18n(locale);
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(mockActions, { environment, connected });
    await page.goto(new URL('gateway-auth.html?locale=' + locale, server.resolvedUrls.local[0]).href);
    const dialog = page.getByRole('dialog');
    const button = key => dialog.getByRole('button', { name: i18n.t(key), exact: true });
    const password = dialog.getByLabel(i18n.t('gatewayJoin.sshPassword'), { exact: true });
    await button('gatewayJoin.connectAndContinue').waitFor();
    assert.equal(await password.count(), 0);
    assert.equal(await button('gatewayJoin.connectAndContinue').isDisabled(), false);
    assert.equal(await page.evaluate(() => window.gatewayRequests.length), 0);
    await button('gatewayJoin.connectAndContinue').click();
    if (!connected) {
      await password.waitFor();
      assert.equal(await button('common.retry').isDisabled(), true);
      assert.equal(await page.evaluate(() => window.gatewayRequests.length), 1);
      assert.equal(await password.evaluate(el => el === document.activeElement), true);
      if (['zh-CN', 'de-DE', 'en-US'].includes(locale)) await page.screenshot({ path: output + '/' + locale + '-' + width + '-password-entry.png' });
      await password.fill('wrong'); await password.press('Enter');
      await dialog.getByText(i18n.t('gatewayJoin.sshAuthenticationFailed'), { exact: true }).waitFor();
      assert.equal(await password.inputValue(), '');
      assert.equal(await password.evaluate(el => el === document.activeElement), true);
      const layout = await dialog.evaluate(el => ({ width: el.getBoundingClientRect().width, overflow: el.scrollWidth - el.clientWidth }));
      assert.ok(layout.width <= width, locale + ': dialog exceeds viewport');
      assert.ok(layout.overflow <= 1, locale + ': horizontal overflow');
      if (['zh-CN', 'de-DE', 'en-US'].includes(locale)) await page.screenshot({ path: output + '/' + locale + '-' + width + '-authentication.png' });
      await password.fill(' fixture password '); await password.press('Enter');
    }
    const address = dialog.getByLabel(i18n.t('gatewayJoin.address'), { exact: true });
    const invitation = dialog.getByLabel(i18n.t('gatewayJoin.code'), { exact: true });
    await address.waitFor(); await address.fill('https://office.example:7443'); await invitation.fill('retained-code');
    if (connected) {
      assert.equal(await password.count(), 0);
      assert.equal(await page.evaluate(() => window.gatewayRequests.length), 1);
      assert.equal(await page.evaluate(() => window.gatewayRequests[0].ssh_password), undefined);
      if (locale === 'zh-CN') await page.screenshot({ path: output + '/' + locale + '-' + width + '-reused-connection.png' });
    }
    if (!connected) {
      await page.evaluate(() => { window.gatewayConnected = false; });
      await button('gatewayJoin.verify').click(); await password.waitFor();
      assert.equal(await button('gatewayJoin.verify').isDisabled(), true);
      assert.equal(await address.inputValue(), 'https://office.example:7443'); assert.equal(await invitation.inputValue(), 'retained-code');
      await password.fill(' fixture password '); await password.press('Enter');
    }
    await button('gatewayJoin.verify').click(); await button('gatewayJoin.confirmEnable').waitFor();
    assert.equal(await page.evaluate(() => window.gatewayRequests.some(request => request.operation === 'join')), false);
    await button('gatewayJoin.confirmEnable').click();
    const enrollmentResult = dialog.locator('[data-gateway-enrollment-result]');
    await enrollmentResult.getByRole('status').filter({ hasText: i18n.t('gatewayExperience.joined') }).waitFor();
    assert.equal(await enrollmentResult.getByText(i18n.t('gatewayExperience.joinedHelp'), { exact: true }).isVisible(), true);
    assert.equal(await dialog.evaluate(element => element.scrollWidth > element.clientWidth + 1), false, locale + ': localized result fits');
    await button('gatewayExperience.done').click(); await dialog.waitFor({ state: 'hidden' });
    const requests = await page.evaluate(() => window.gatewayRequests);
    assert.equal(new Set(requests.map(request => request.connection_token)).size, 1);
    assert.equal(requests.at(-1).kind, 'close_runtime_gateway');
    assert.equal(requests.filter(request => request.operation === 'join').length, 1);
    assert.ok(requests.filter(request => request.ssh_password).every(request => request.operation === 'status'));
    if (connected) assert.equal(requests.some(request => request.ssh_password), false);
    await page.getByRole('button', { name: i18n.t('gatewayJoin.title'), exact: true }).click();
    await button('gatewayJoin.connectAndContinue').click();
    await password.waitFor();
    assert.equal(await password.inputValue(), '');
    await password.fill(' fixture password '); await password.press('Enter'); await address.waitFor();
    const reopened = await page.evaluate(() => window.gatewayRequests.at(-1));
    assert.ok(reopened.connection_token > requests[0].connection_token);
    await button('common.cancel').click(); await dialog.waitFor({ state: 'hidden' });
    report.cases.push({ locale, width, connected, status: 'passed' }); await page.close();
  }
  for (const [locale, width, theme, kind] of [
    ['zh-CN', 1280, 'dark', 'ssh_host'], ['zh-CN', 390, 'light', 'ssh_container'],
    ['zh-CN', 1280, 'light', 'url'], ['de-DE', 390, 'dark', 'url'],
  ]) {
    const i18n = createDesktopI18n(locale);
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
    page.on('pageerror', error => report.errors.push(error.message));
    const gateways = [{ connection_id: 'saved-office', display_name: 'Office Gateway', local_enabled: true,
      connection_kind: kind, management_capability: 'access_only', capabilities: [], status: 'offline',
      trust_state: 'paired', listener_running: false, created_at_ms: 1, updated_at_ms: 1, environments: [],
      ...(kind === 'url' ? { gateway_url: 'https://office.example:7443/' }
        : { endpoints: [{ endpoint_id: 'public', address: 'https://office.example:7443', priority: 0, scope: 'public' }] }),
    }];
    await page.addInitScript(mockActions, { environment, connected: true, gateways });
    await page.goto(new URL(`gateway-auth.html?locale=${locale}&theme=${theme}`, server.resolvedUrls.local[0]).href);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: i18n.t('gatewayJoin.connectAndContinue'), exact: true }).click();
    const picker = dialog.locator('[data-gateway-picker]');
    await picker.waitFor();
    assert.equal((await gatewayPickerLabels(picker)).length, 1);
    await chooseGatewayPicker(picker, 'Office Gateway');
    const invitation = dialog.getByLabel(i18n.t('gatewayJoin.code'), { exact: true });
    assert.equal(await invitation.evaluate(el => el === document.activeElement), true);
    await invitation.fill('saved-gateway-invitation');
    const layout = await dialog.evaluate(el => ({ width: el.getBoundingClientRect().width, overflow: el.scrollWidth - el.clientWidth }));
    assert.ok(layout.width <= width - 16 && layout.overflow <= 1);
    await dialog.screenshot({ path: `${output}/${locale}-${width}-${theme}-saved-${kind}.png` });
    await dialog.getByRole('button', { name: i18n.t('gatewayJoin.verify'), exact: true }).click();
    await dialog.getByRole('button', { name: i18n.t('gatewayJoin.confirmEnable'), exact: true }).waitFor();
    const requests = await page.evaluate(() => window.gatewayRequests);
    assert.equal(requests.find(request => request.operation === 'preview').address, 'https://office.example:7443');
    assert.equal(requests.some(request => request.operation === 'join' || request.ssh_password), false);
    report.cases.push({ locale, width, theme, kind, savedGateway: true, status: 'passed' });
    await page.close();
  }
  for (const [locale, width, theme] of [...listDesktopI18nLocales().map(locale => [locale, 390, 'light']), ['zh-CN', 1280, 'dark']]) {
    const i18n = createDesktopI18n(locale);
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
    page.on('pageerror', error => report.errors.push(error.message));
    const gateways = ['ssh_host', 'local_host'].map((connection_kind, index) => ({
      connection_id: 'empty-' + index, display_name: index ? 'Gateway-local' : 'Gateway-gzcom', local_enabled: true,
      connection_kind, management_capability: 'managed_local_host', capabilities: [], status: 'online', trust_state: 'paired',
      listener_running: true, listener_addresses: [':7443'], active_listener_addresses: ['[::]:7443'],
      allowed_hosts: [], endpoints: [], permissions: { access: true, manage_attachments: true, manage_network: true },
      created_at_ms: 1, updated_at_ms: 1, environments: [],
    }));
    await page.addInitScript(mockActions, { environment, connected: true, gateways });
    await page.goto(new URL('gateway-auth.html?locale=' + locale + '&theme=' + theme, server.resolvedUrls.local[0]).href);
    const dialog = page.getByRole('dialog');
    const button = key => dialog.getByRole('button', { name: i18n.t(key), exact: true });
    await button('gatewayJoin.connectAndContinue').click();
    const picker = dialog.locator('[data-gateway-picker]');
    assert.equal((await gatewayPickerLabels(picker)).length, 2);
    await chooseGatewayPicker(picker, 'Gateway-gzcom');
    const draft = dialog.locator('[data-gateway-endpoint-draft]');
    await draft.waitFor();
    assert.equal(await draft.evaluate(element => element === document.activeElement), true);
    assert.equal(await button('gatewayJoin.verify').isDisabled(), true);
    const layout = await dialog.evaluate(element => ({ width: element.getBoundingClientRect().width, overflow: element.scrollWidth - element.clientWidth }));
    assert.ok(layout.width <= width - 16 && layout.overflow <= 1, locale + ': address setup must fit the viewport');
    if (['zh-CN', 'de-DE', 'en-US'].includes(locale)) await dialog.screenshot({ path: output + '/' + locale + '-' + width + '-empty-address.png' });
    await draft.fill('https://office.example:7443');
    await button('gatewayDiscovery.saveAddress').click();
    await button('gatewayMembers.createInvitation').click();
    await button('gatewayJoin.verify').click();
    await button('gatewayJoin.confirmEnable').waitFor();
    assert.equal(await page.evaluate(() => window.gatewayRequests.some(request => request.operation === 'join')), false);
    report.cases.push({ locale, width, theme, emptyAddress: true, status: 'passed' });
    await page.close();
  }
  if (process.env.REDEVEN_GATEWAY_INVENTORY_FILE) {
    const gateways = JSON.parse(await readFile(process.env.REDEVEN_GATEWAY_INVENTORY_FILE, 'utf8'));
    assert.ok(gateways.length && gateways.every(gateway => !gateway.endpoints.length));
    const i18n = createDesktopI18n('zh-CN');
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce' });
    await page.addInitScript(mockActions, { environment, connected: true, gateways });
    await page.goto(new URL('gateway-auth.html?locale=zh-CN', server.resolvedUrls.local[0]).href);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: i18n.t('gatewayJoin.connectAndContinue'), exact: true }).click();
    const picker = dialog.locator('[data-gateway-picker]');
    assert.equal((await gatewayPickerLabels(picker)).length, gateways.length);
    for (const gateway of gateways) {
      await chooseGatewayPicker(picker, gateway.display_name);
      await dialog.locator('[data-gateway-endpoint-draft]').waitFor();
      assert.ok((await gatewayPickerTrigger(picker).innerText()).includes(gateway.display_name));
    }
    await dialog.screenshot({ path: output + '/actual-saved-inventory.png' });
    assert.equal(await page.evaluate(() => window.gatewayRequests.some(request => request.kind === 'update_gateway_endpoints' || request.kind === 'invite_gateway_runtime')), false);
    report.cases.push({ actualSavedInventory: gateways.map(gateway => gateway.display_name), status: 'passed' });
    await page.close();
  }
  assert.deepEqual(report.errors, []);
  await writeFile(output + '/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  await browser.close(); await server.close();
}
