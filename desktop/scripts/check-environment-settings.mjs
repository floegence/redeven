import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createSSHSettingsPreviewServer } from './ssh-settings-preview.mjs';

const output = process.env.REDEVEN_SETTINGS_OUTPUT || fileURLToPath(new URL('../dist/environment-settings-acceptance/', import.meta.url));
await mkdir(output, { recursive: true });
const server = await createSSHSettingsPreviewServer(0);
const browser = await chromium.launch({ headless: true });
const report = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  pid: process.pid, url: server.resolvedUrls.local[0], output, cases: [], switches: [], errors: [], status: 'running' };
try {
  const { buildDesktopWelcomeSnapshot } = await server.ssrLoadModule(fileURLToPath(new URL('../src/main/desktopWelcomeState.ts', import.meta.url)));
  const { testDesktopPreferences } = await server.ssrLoadModule(fileURLToPath(new URL('../src/testSupport/desktopTestHelpers.ts', import.meta.url)));
  const { desktopRuntimeTargetID } = await server.ssrLoadModule(fileURLToPath(new URL('../src/shared/desktopRuntimePlacement.ts', import.meta.url)));
  const targets = ['orange', 'other'].map(label => {
    const host_access = { kind: 'ssh_host', ssh: { ssh_destination: label, ssh_port: 22, auth_mode: 'key_agent', connect_timeout_seconds: 10 } };
    const placement = { kind: 'host_process', runtime_root: '/srv/redeven', bootstrap_strategy: 'auto', release_base_url: '' };
    return { schema_version: 2, id: desktopRuntimeTargetID(host_access, placement), label, host_access, placement,
      pinned: false, auto_runtime_probe_enabled: true, ssh_password: '', ssh_password_configured: false, created_at_ms: 1, updated_at_ms: 1, last_used_at_ms: 1 };
  });
  const snapshot = buildDesktopWelcomeSnapshot({ preferences: testDesktopPreferences({ saved_runtime_targets: targets }) });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', error => report.errors.push(error.message));
  await page.addInitScript(value => { window.settingsFixtureSnapshot = value; }, snapshot);
  await page.goto(new URL('environment-settings.html', report.url).href);
  const dialog = page.getByRole('dialog');
  const tab = name => page.getByRole('tab', { name, exact: true });
  async function settleMotion() {
    await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const panel = document.querySelector('.redeven-unified-settings-dialog');
      await Promise.all(panel.getAnimations({ subtree: true }).filter(animation => animation.effect.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
    });
  }
  async function capture(name) {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-floe-dialog-panel]')).opacity === '1');
    await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' });
  }
  async function open(label) {
    await page.getByRole('button', { name: `Settings for ${label}`, exact: true }).click();
    await dialog.waitFor();
    assert.equal(await dialog.count(), 1);
    await page.locator('#ssh-settings-label').waitFor();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-floe-dialog-panel]')).opacity === '1');
    await settleMotion();
    assert.equal(await dialog.locator('[data-floe-dialog-header] p').count(), 0);
    assert.equal(await dialog.locator('.environment-settings-resource-title').innerText(), label, 'only the environment name belongs in the resource row');
    const positions = await page.locator('#ssh-settings-label, #ssh-settings-ssh_destination, #ssh-settings-ssh_port, #ssh-settings-auth_mode').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().left));
    assert.equal(positions.length, 4);
    assert.ok(positions.every(left => Math.abs(left - positions[0]) <= 1), 'all editable controls share a leading edge in the hosted dialog');
    const dimensions = await page.locator('#ssh-settings-label, #ssh-settings-ssh_destination, #ssh-settings-ssh_port, #ssh-settings-auth_mode').evaluateAll(nodes => nodes.map(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })));
    assert.ok(dimensions.every(size => Math.abs(size.width - dimensions[0].width) <= 1 && Math.abs(size.height - dimensions[0].height) <= 1), 'text, numeric and authentication controls share one field geometry');
  }
  async function checkEditPosition(field, text) {
    const discard = dialog.locator('.environment-settings-actions .environment-settings-discard:visible');
    await field.focus();
    await settleMotion();
    const before = await field.boundingBox();
    assert.equal(await discard.isDisabled(), true);
    await field.fill(text);
    await settleMotion();
    const after = await field.boundingBox();
    assert.ok(Math.abs(before.y - after.y) <= 0.5, `editing shifted the field from ${before.y} to ${after.y}`);
    assert.equal(await discard.isEnabled(), true);
    assert.equal(await discard.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
  }
  async function switchTab(name, { reducedMotion = false } = {}) {
    const frames = await page.evaluate(async name => {
      const dialog = document.querySelector('.redeven-unified-settings-dialog');
      const frames = [], start = performance.now();
      const sample = () => {
        const rect = dialog.getBoundingClientRect();
        const active = dialog.querySelector('.environment-settings-tab:not([aria-hidden="true"])');
        const body = active.querySelector('.environment-settings-scroll');
        const footer = active.querySelector('.environment-settings-actions').getBoundingClientRect();
        const indicator = dialog.querySelector('.environment-settings-indicator')?.getBoundingClientRect();
        frames.push({ elapsed: performance.now() - start, top: rect.top, height: rect.height,
          footerBottom: footer.bottom, bodyWidth: body.clientWidth, opacity: Number(getComputedStyle(body).opacity),
          indicatorX: indicator?.x, activePanels: dialog.querySelectorAll('[role="tabpanel"]:not([aria-hidden="true"])').length });
      };
      sample();
      [...dialog.querySelectorAll('[role="tab"]')].find(tab => tab.textContent.trim() === name).click();
      await new Promise(resolve => {
        const next = () => { sample(); if (performance.now() - start >= 320) resolve(); else requestAnimationFrame(next); };
        requestAnimationFrame(next);
      });
      return frames;
    }, name);
    report.switches.push({ name, reducedMotion, frames });
    const before = frames[0], after = frames.at(-1);
    for (const frame of frames) {
      assert.ok(Math.abs(frame.top - before.top) < 0.5 && Math.abs(frame.height - before.height) < 0.5,
        `${name}: window jumped from top=${before.top}, height=${before.height} to top=${frame.top}, height=${frame.height}`);
      assert.ok(Math.abs(frame.footerBottom - before.footerBottom) < 0.5, `${name}: actions moved vertically`);
      assert.equal(frame.bodyWidth, before.bodyWidth, `${name}: content width changed`);
      assert.equal(frame.activePanels, 1, `${name}: only one panel can be interactive`);
    }
    assert.equal(after.opacity, 1, `${name}: content must settle`);
    assert.ok(Number.isFinite(after.indicatorX), `${name}: visible active indicator`);
    if (reducedMotion) {
      assert.ok(frames.slice(1).every(frame => frame.opacity === 1 && frame.indicatorX === after.indicatorX), 'reduced motion switches immediately');
    } else {
      assert.ok(frames.some(frame => frame.opacity > 0 && frame.opacity < 1), `${name}: content enters gently`);
      assert.ok(frames.some(frame => frame.indicatorX > Math.min(before.indicatorX, after.indicatorX) + 0.5
        && frame.indicatorX < Math.max(before.indicatorX, after.indicatorX) - 0.5), `${name}: indicator travels between tabs`);
    }
  }
  async function close() {
    await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
    await dialog.waitFor({ state: 'detached' });
  }
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await dialog.getByRole('button', { name: 'Environment settings', exact: true }).click();
  const environmentList = dialog.locator('[data-environment-settings-list]');
  await environmentList.waitFor();
  assert.equal(await environmentList.count(), 1, 'all environments share one published settings list');
  assert.equal(await environmentList.locator('button').count(), snapshot.environments.length);
  await close();
  await open('orange');
  assert.equal(await page.evaluate(() => window.settingsFixture.loads), 0);
  await capture('card-first-connection');
  await checkEditPosition(page.locator('#ssh-settings-label'), 'Unsaved orange');
  await capture('card-first-connection-edited');
  await switchTab('Access & security');
  await dialog.getByText('Current connection', { exact: true }).waitFor();
  await capture('card-first-access-success');
  await switchTab('Connection');
  assert.equal(await page.locator('#ssh-settings-label').inputValue(), 'Unsaved orange');
  report.cases.push('first-open-success-retains-connection-draft');
  await close(); await open('orange'); await capture('card-second-connection');
  assert.equal(await page.locator('#ssh-settings-label').inputValue(), 'orange');
  await switchTab('Access & security');
  await dialog.getByText('SSH connection refused: orange:22', { exact: true }).waitFor();
  await capture('card-second-access-failure');
  assert.equal(await dialog.count(), 1);
  await switchTab('Connection'); await page.locator('#ssh-settings-label').waitFor();
  report.cases.push('second-open-failure-same-window-and-tabs');
  await close(); await open('orange'); await switchTab('Access & security');
  await dialog.getByText('Loading access settings…', { exact: true }).waitFor();
  await capture('card-third-access-loading');
  await close(); await open('other');
  await page.evaluate(() => window.settingsFixture.resolveOld());
  assert.equal(await page.locator('#ssh-settings-label').inputValue(), 'other');
  await switchTab('Access & security');
  await dialog.getByText('Current connection', { exact: true }).waitFor();
  await capture('card-other-after-late-response');
  report.cases.push('late-response-cannot-replace-other-environment');
  await page.setViewportSize({ width: 480, height: 640 });
  await settleMotion();
  await dialog.getByRole('button', { name: 'Change access', exact: true }).click();
  await dialog.locator('.environment-access-advanced summary').click();
  await page.locator('#local-ui-port').fill('25000');
  const accessScroll = await page.locator('.environment-settings-tab:not([aria-hidden="true"]) .environment-settings-scroll').evaluate(body => {
    body.scrollTop = 140; return body.scrollTop;
  });
  assert.ok(accessScroll > 0, 'access section really scrolls');
  await switchTab('Connection');
  await page.locator('#ssh-settings-label').fill('Retained connection');
  await page.locator('.ssh-settings-disclosure').click();
  const connectionScroll = await page.locator('.environment-settings-tab:not([aria-hidden="true"]) .environment-settings-scroll').evaluate(body => {
    body.scrollTop = 160; return body.scrollTop;
  });
  assert.ok(connectionScroll > 0, 'expanded connection section really scrolls');
  await switchTab('Access & security');
  assert.equal(await page.locator('#local-ui-port').inputValue(), '25000');
  assert.equal(await page.locator('.environment-settings-tab:not([aria-hidden="true"]) .environment-settings-scroll').evaluate(body => body.scrollTop), accessScroll);
  await switchTab('Connection');
  assert.equal(await page.locator('#ssh-settings-label').inputValue(), 'Retained connection');
  assert.equal(await page.locator('.ssh-settings-disclosure').getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('.environment-settings-tab:not([aria-hidden="true"]) .environment-settings-scroll').evaluate(body => body.scrollTop), connectionScroll);
  await capture('narrow-retained-connection');
  report.cases.push('narrow-switch-retains-drafts-expansion-and-independent-scroll');

  await tab('Connection').focus();
  for (const key of ['ArrowRight', 'ArrowLeft', 'End', 'Home', 'ArrowRight']) await page.keyboard.press(key);
  await settleMotion();
  assert.equal(await tab('Access & security').getAttribute('aria-selected'), 'true');
  assert.equal(await tab('Access & security').evaluate(element => element === document.activeElement), true);
  assert.equal(await dialog.getByRole('tabpanel').count(), 1);
  assert.equal(await page.locator('#local-ui-port').inputValue(), '25000');
  assert.equal(await page.evaluate(() => window.settingsFixture.loads), 4, 'switching never reloads the access draft');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.environment-settings-tab[aria-hidden="true"]').evaluate(element => element.contains(document.activeElement)), false, 'hidden section stays outside keyboard navigation');
  report.cases.push('rapid-keyboard-switches-settle-on-final-selection');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await switchTab('Connection', { reducedMotion: true });
  await switchTab('Access & security', { reducedMotion: true });
  await capture('narrow-access-reduced-motion');
  report.cases.push('reduced-motion-has-stable-instant-switches');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const locale = new URLSearchParams(location.search).get('locale') || 'en-US';
    const language = { preference: locale, resolved_locale: locale, source: 'preference', system_candidates: [] };
    window.redevenDesktopLanguage = { getSnapshot: () => language, setPreference: () => language, subscribe: () => () => {} };
  });
  for (const locale of ['en-US', 'zh-CN']) {
    await page.setViewportSize({ width: locale === 'zh-CN' ? 480 : 1280, height: locale === 'zh-CN' ? 640 : 900 });
    await page.goto(new URL(`environment-settings.html?deny-access=1&locale=${locale}`, report.url).href);
    await page.getByRole('button', { name: locale === 'zh-CN' ? 'orange 的设置' : 'Settings for orange', exact: true }).click();
    await page.locator('#ssh-settings-label').waitFor();
    await settleMotion();
    await switchTab(locale === 'zh-CN' ? '访问与安全' : 'Access & security');
    const alert = dialog.locator('.environment-settings-information[role="alert"]');
    assert.ok((await alert.textContent()).includes(locale === 'zh-CN' ? '此环境未授权 Desktop 管理这些设置' : 'The environment did not authorize Desktop'));
    assert.equal((await alert.textContent()).includes('open this Environment from Desktop'), false);
    assert.equal(await dialog.evaluate(panel => panel.scrollWidth > panel.clientWidth), false);
    await capture(`authorization-${locale}`);
    await dialog.getByRole('button', { name: locale === 'zh-CN' ? '重试' : 'Retry', exact: true }).click();
    await dialog.getByRole('button', { name: locale === 'zh-CN' ? '修改访问方式' : 'Change access', exact: true }).waitFor();
    assert.equal(await dialog.count(), 1);
    assert.equal(await page.evaluate(() => window.settingsFixture.loads), 2);
    report.cases.push(`authorization-guidance-and-retry-${locale}`);
  }
  // Drive the real health store and snapshot builder through pending and resolved probes.
  const { mixedEnvironmentFixture } = await server.ssrLoadModule(fileURLToPath(new URL('../src/testSupport/mixedEnvironmentFixture.ts', import.meta.url)));
  const { DesktopWelcomeRuntimeHealthStore, desktopWelcomeOnlineRuntimeHealth } = await server.ssrLoadModule(fileURLToPath(new URL('../src/main/desktopWelcomeRuntimeHealth.ts', import.meta.url)));
  const { inputs } = mixedEnvironmentFixture({ linkState: 'unbound' });
  const observed = Object.values(inputs.managedRuntimePresenceByTargetID).find(entry => entry.kind === 'ssh_environment');
  const presence = { ...observed, local_ui_urls: [observed.local_ui_url, 'http://127.0.0.1:23999/', 'http://[::1]:23999/',
    ...Array.from({ length: 8 }, (_, index) => `http://192.168.1.${index + 10}:23999/`)] };
  const healthStore = new DesktopWelcomeRuntimeHealthStore(() => {});
  const probeResult = { presence, health: desktopWelcomeOnlineRuntimeHealth('ssh_runtime_probe', presence) };
  const target = { key: presence.target_id, environment_id: presence.environment_id, slot: 'runtime_target', auto_refresh_enabled: true,
    checking_health: { status: 'offline', checked_at_unix_ms: 0, source: 'ssh_runtime_probe', offline_reason_code: 'unverified' },
    probe: async () => probeResult };
  const { buildSSHDesktopTarget } = await server.ssrLoadModule(fileURLToPath(new URL('../src/main/desktopTarget.ts', import.meta.url)));
  const currentEntry = buildDesktopWelcomeSnapshot(inputs).environments.find(entry => entry.id === presence.environment_id);
  const oldSession = buildSSHDesktopTarget(currentEntry.ssh_details, { environmentID: currentEntry.id, label: currentEntry.label });
  const healthSnapshot = () => buildDesktopWelcomeSnapshot({ ...inputs, ...healthStore.snapshot(), openSessions: [{
    session_key: oldSession.session_key, target: oldSession, lifecycle: 'open',
    startup: { local_ui_url: presence.local_ui_url, local_ui_urls: [presence.local_ui_url],
      started_at_unix_ms: presence.started_at_unix_ms - 60_000, runtime_service: presence.runtime_service },
  }] });
  const publishHealth = () => page.evaluate(value => window.settingsFixture.publish(value), healthSnapshot());
  await healthStore.refresh([target]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(new URL('environment-settings.html?health-refresh=1', report.url).href);
  await publishHealth();
  await page.evaluate(() => {
    window.securityStatusReads = 0;
    window.redevenDesktopSettings = { security: async () => {
      window.securityStatusReads += 1;
      return { https_ready: false, enabled: false, password_configured: false,
        recovery_pending: false, recovery_codes_remaining: 0, revision: 1 };
    } };
  });
  await open(presence.label);
  await page.locator('#ssh-settings-label').fill('Retained during health refresh');
  await switchTab('Access & security');
  await dialog.locator('.redeven-endpoint-listener summary').click();
  await dialog.locator('.redeven-address-group--summary > summary').first().click();
  await dialog.getByRole('button', { name: 'Share connection', exact: true }).first().click();
  const addressFilter = dialog.locator('.redeven-address-filter input[type="search"]');
  await addressFilter.fill('192.168');
  await addressFilter.evaluate(input => { input.focus(); input.setSelectionRange(2, 5); });
  await settleMotion();
  await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const body = dialog.querySelector('.environment-settings-tab:not([aria-hidden="true"]) .environment-settings-scroll');
    body.scrollTop = 100;
    const viewport = dialog.querySelector('.redeven-address-filter + .redeven-address-viewport');
    if (viewport) viewport.scrollTop = 28;
    const status = dialog.querySelector('.environment-access-status');
    const overview = dialog.querySelector('.environment-access-overview');
    window.healthRefreshEvidence = { dialog, body, overview, status, statusText: status.textContent, tone: status.dataset.statusTone,
      workflow: dialog.querySelector('.access-workflow'), filter: dialog.querySelector('.redeven-address-filter input[type="search"]'),
      listener: dialog.querySelector('.redeven-endpoint-listener'), qr: dialog.querySelector('.redeven-endpoint-qr-panel'),
      rows: [...dialog.querySelectorAll('[data-endpoint-id]')], scroll: body.scrollTop, viewport, addressScroll: viewport?.scrollTop,
      geometry: [dialog, overview].map(node => { const r = node.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }) };
  });
  async function verifyHealthContinuity() {
    const evidence = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const old = window.healthRefreshEvidence, dialog = document.querySelector('[role="dialog"]');
      const rows = [...dialog.querySelectorAll('[data-endpoint-id]')];
      return { sameNodes: old.dialog === dialog && old.overview === dialog.querySelector('.environment-access-overview')
        && old.workflow === dialog.querySelector('.access-workflow') && old.listener === dialog.querySelector('.redeven-endpoint-listener')
        && old.qr === dialog.querySelector('.redeven-endpoint-qr-panel') && old.filter === dialog.querySelector('.redeven-address-filter input[type="search"]')
        && rows.length === old.rows.length && rows.every((row, index) => row === old.rows[index]),
        expanded: old.listener.open, qrVisible: !!old.qr, focused: document.activeElement === old.filter,
        filter: old.filter.value, selection: [old.filter.selectionStart, old.filter.selectionEnd],
        statusStable: old.status.textContent === old.statusText && old.status.dataset.statusTone === old.tone,
        scrollStable: old.body.scrollTop === old.scroll && old.viewport?.scrollTop === old.addressScroll,
        geometryStable: [dialog, old.overview].every((node, index) => {
          const r = node.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].every((value, axis) => Math.abs(value - old.geometry[index][axis]) < 0.5);
        }), loads: window.settingsFixture.loads, securityReads: window.securityStatusReads };
    });
    assert.deepEqual(evidence, { sameNodes: true, expanded: true, qrVisible: true, focused: true, filter: '192.168',
      selection: [2, 5], statusStable: true, scrollStable: true, geometryStable: true, loads: 1, securityReads: 1 });
  }
  await capture('health-refresh-before');
  for (let cycle = 0; cycle < 3; cycle += 1) {
    let resolveProbe;
    const pending = healthStore.refresh([{ ...target, probe: () => new Promise(resolve => { resolveProbe = resolve; }) }], { force: true });
    await publishHealth(); await verifyHealthContinuity();
    if (cycle === 0) await capture('health-refresh-pending');
    resolveProbe(probeResult); await pending;
    await publishHealth(); await verifyHealthContinuity();
  }
  await capture('health-refresh-complete');
  await switchTab('Connection');
  assert.equal(await page.locator('#ssh-settings-label').inputValue(), 'Retained during health refresh');
  await switchTab('Access & security');
  await healthStore.refresh([{ ...target, probe: async () => { throw new Error('Host unreachable'); } }], { force: true });
  await publishHealth();
  await dialog.locator('[data-endpoint-kind="status"]').waitFor();
  assert.equal(await dialog.locator('[data-endpoint-kind="address"]').count(), 0);
  assert.equal(await dialog.locator('.redeven-endpoint-qr-panel').count(), 0);
  assert.equal(await page.evaluate(() => window.settingsFixture.loads), 1);
  await capture('health-refresh-failed');
  report.cases.push('background-probes-retain-addresses-nodes-filter-selection-scroll-qr-and-drafts');
  report.cases.push('completed-probe-failure-removes-stale-addresses-without-reloading-settings');
  // Exercise each connection adapter through the real Welcome settings entry.
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(new URL('environment-settings.html?locale=en-US', report.url).href);
    const original = snapshot.environments.find(entry => entry.id === targets[0].id);
    for (const kind of ['wsl', 'container', 'url', 'gateway']) {
      const entry = { ...original, id: `fixture-${kind}`, label: `Fixture ${kind}`,
        ...(kind === 'wsl' ? { kind: 'wsl_environment', managed_runtime_host_access: { kind: 'wsl_host', distribution_name: 'Ubuntu', linux_user: 'dev' } } : {}),
        ...(kind === 'container' ? { managed_runtime_host_access: { kind: 'local_host' }, managed_runtime_placement: {
          kind: 'container_process', container_engine: 'docker', container_id: 'fixture-container', container_ref: 'fixture-container', container_label: 'Container', runtime_root: '/root/.redeven', bridge_strategy: 'exec_stream',
        } } : {}),
        ...(kind === 'url' ? { kind: 'external_local_ui', registration_ref: { kind: 'saved_environment', id: 'fixture-url' }, local_ui_url: 'https://example.invalid/' } : {}),
        ...(kind === 'gateway' ? { kind: 'gateway_environment', access_group_id: undefined, registration_ref: { kind: 'gateway_environment', connection_id: 'fixture-gateway', gateway_env_id: 'fixture-profile' }, gateway_environment_profile_access_route: { kind: 'url', url: 'https://example.invalid/' } } : {}),
      };
      await page.evaluate(value => window.settingsFixture.publish(value), { ...snapshot, environments: [...snapshot.environments, entry] });
      await page.getByRole('button', { name: `Settings for Fixture ${kind}`, exact: true }).click();
      await dialog.waitFor(); await settleMotion();
      const geometry = await dialog.evaluate(panel => ({
        overflow: panel.scrollWidth > panel.clientWidth + 1,
        fields: [...panel.querySelectorAll('.environment-connection-field')].map(field => {
          const label = field.querySelector('label').getBoundingClientRect();
          const control = field.querySelector('input, [role="radiogroup"]')?.getBoundingClientRect();
          const bounds = field.getBoundingClientRect();
          return { left: bounds.left, right: bounds.right, labelRight: label.right, controlLeft: control?.left, controlRight: control?.right };
        }),
      }));
      assert.equal(geometry.overflow, false, `${kind} dialog fits ${width}px`);
      if (kind === 'wsl') {
        assert.equal(await dialog.locator('.environment-connection-facts > div').count(), 3, 'WSL facts use labeled rows');
      }
      if (kind === 'container' && width === 1280) {
        const label = await dialog.locator('label[for="environment-container-picker"]').boundingBox();
        const picker = await dialog.locator('#environment-container-picker').boundingBox();
        assert.ok(picker.x > label.x + label.width, 'container selection shares the right control column');
        assert.ok(Math.abs(picker.y - label.y) < 16, 'container label and picker share one row');
      }
      for (const field of geometry.fields) {
        if (field.controlLeft == null) continue;
        assert.ok(field.controlLeft >= field.left && field.controlRight <= field.right + 1, `${kind} control stays within its row`);
        if (width === 1280) assert.ok(field.controlLeft >= field.labelRight, `${kind} label precedes its control`);
      }
      if (kind !== 'gateway') {
        const field = dialog.locator('.environment-connection-field input:visible').first();
        await checkEditPosition(field, 'Edited name');
      }
      await capture(`connection-${kind}-${width}`);
      await close();
      report.cases.push(`${kind}-connection-layout-${width}`);
    }
  }
  // IMPORTANT: Exercise the actual Welcome inventory and hosted editor. A
  // hand-built SettingsList fixture would miss regressions in App composition.
  const { createDesktopI18n } = await server.ssrLoadModule(fileURLToPath(new URL('../src/shared/i18n/index.ts', import.meta.url)));
  await page.addInitScript(() => {
    const mode = new URLSearchParams(location.search).get('mode') || 'light';
    const theme = { source: mode, resolvedTheme: mode, shellThemes: { light: 'porcelain-light', dark: 'porcelain-dark' } };
    window.redevenDesktopTheme = { getSnapshot: () => theme, subscribe: () => () => {}, setSource: async () => theme, setShellTheme: async () => theme };
  });
  for (const locale of ['en-US', 'zh-CN', 'de-DE']) for (const mode of ['light', 'dark']) for (const width of [1280, 768, 320]) {
    const i18n = createDesktopI18n(locale);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(new URL(`environment-settings.html?locale=${locale}&mode=${mode}`, report.url).href);
    await page.evaluate(value => window.settingsFixture.publish(value), { ...snapshot, environments: snapshot.environments.map(environment => environment.label === 'other' ? { ...environment, label: 'Long environment identity / Entwicklungsumgebung für gemeinsame Projekte' } : environment) });
    await page.getByRole('button', { name: i18n.t('settings.unifiedTitle'), exact: true }).click();
    await page.setViewportSize({ width, height: 900 }); await settleMotion();
    const category = dialog.locator('.floe-settings-navigation__item').filter({ hasText: i18n.t('settings.settingsWindowTitle') });
    if (await category.isVisible()) await category.click();
    else {
      await dialog.locator('.redeven-settings-dialog-mobile [role=combobox]').click();
      await page.getByRole('option', { name: i18n.t('settings.settingsWindowTitle'), exact: true }).click();
    }
    const list = dialog.locator('[data-environment-settings-list]');
    await list.waitFor(); await settleMotion();
    await capture(`list-${locale}-${mode}-${width}`);
    const grouped = await list.evaluate(element => {
      const bounds = element.getBoundingClientRect(), style = getComputedStyle(element);
      const rows = [...element.children].map(row => { const rect = row.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, radius: getComputedStyle(row).borderRadius }; });
      return { radius: parseFloat(style.borderRadius), border: parseFloat(style.borderTopWidth), overflow: element.scrollWidth > element.clientWidth + 1, rows, left: bounds.left, right: bounds.right };
    });
    assert.ok(grouped.radius > 0 && grouped.border > 0, 'one rounded bordered settings group');
    assert.equal(grouped.overflow, false, `${locale}/${mode}/${width}: ${JSON.stringify(grouped)}`);
    assert.equal(grouped.rows.length, snapshot.environments.length);
    for (const [index, row] of grouped.rows.entries()) {
      assert.equal(parseFloat(row.radius), 0, 'rows do not become separate rounded buttons');
      assert.ok(Math.abs(row.left - grouped.left) <= 2 && Math.abs(row.right - grouped.right) <= 2);
      if (index) assert.ok(Math.abs(row.top - grouped.rows[index - 1].bottom) <= 1, 'rows share dividers without gaps');
    }
    const loads = await page.evaluate(() => window.settingsFixture.loads);
    const row = list.getByRole('button', { name: i18n.t('environmentCenter.settingsForLabel', { label: 'orange' }), exact: true });
    await row.focus(); await page.keyboard.press('Enter');
    await page.locator('#ssh-settings-label').waitFor(); await settleMotion();
    assert.equal(await page.locator('#ssh-settings-ssh_destination').inputValue(), 'orange');
    assert.equal(await page.evaluate(() => window.settingsFixture.loads), loads, 'opening a connection does not load access settings');
    const dimensions = await page.locator('#ssh-settings-label, #ssh-settings-ssh_destination, #ssh-settings-ssh_port, #ssh-settings-auth_mode').evaluateAll(nodes => nodes.map(node => { const rect = node.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width, height: rect.height, overflow: node.scrollWidth > node.clientWidth + 1 }; }));
    assert.equal(dimensions.length, 4);
    for (const size of dimensions) {
      assert.equal(size.overflow, false, `${locale}/${mode}/${width}: field contents fit`);
      for (const key of ['left', 'right', 'width', 'height']) assert.ok(Math.abs(size[key] - dimensions[0][key]) <= 1, `${locale}/${mode}/${width}: matching field ${key}`);
    }
    await page.locator('#ssh-settings-auth_mode').click();
    await page.getByRole('listbox').waitFor();
    await dialog.getByRole('tab', { name: i18n.t('settings.accessTab'), exact: true }).click();
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
    await dialog.getByRole('tab', { name: i18n.t('settings.connectionTab'), exact: true }).click();
    await page.locator('#ssh-settings-auth_mode').waitFor();
    assert.equal(await page.getByRole('listbox').count(), 0, 'returning never revives an authentication popup');
    assert.equal(await page.locator('#ssh-settings-ssh_destination').inputValue(), 'orange');
    await checkEditPosition(page.locator('#ssh-settings-label'), 'Retained draft');
    const input = await page.locator('#ssh-settings-label').elementHandle();
    await page.setViewportSize({ width: width === 1280 ? 320 : 1280, height: 900 });
    await settleMotion();
    assert.equal(await page.locator('#ssh-settings-label').evaluate((element, original) => element === original, input), true);
    assert.equal(await page.locator('#ssh-settings-label').inputValue(), 'Retained draft');
    await page.setViewportSize({ width, height: 900 }); await settleMotion();
    assert.equal(await dialog.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    assert.equal(await page.evaluate(() => window.settingsFixture.requests.length), 0, 'layout and navigation never save or start a runtime');
    if (width === 320) {
      const lines = await dialog.locator('.environment-settings-actions:visible > button').evaluateAll(buttons => new Set(buttons.map(button => Math.round(button.getBoundingClientRect().top + button.getBoundingClientRect().height / 2))).size);
      assert.ok(lines <= 2, `${locale}: connection actions require ${lines} rows`);
      const truncated = await dialog.locator('[role=tab] > span').evaluateAll(labels => labels.some(label => label.scrollWidth > label.clientWidth + 1));
      assert.equal(truncated, false, `${locale}: both tab labels should fit`);
    }
    await capture(`details-${locale}-${mode}-${width}`);
    const parent = dialog.locator('[data-settings-parent]');
    assert.equal(await parent.isVisible(), true, 'resource has a header parent action');
    const readsBeforeParent = await page.evaluate(() => window.settingsFixture.loads);
    await parent.click(); await list.waitFor();
    assert.equal(await dialog.locator('[data-settings-parent]').count(), 0, 'category root has no redundant Back');
    assert.equal(await page.evaluate(() => window.settingsFixture.loads), readsBeforeParent, 'parent navigation performs no access request');
    assert.equal(await row.getByText(i18n.t('settings.unsavedChanges'), { exact: true }).isVisible(), true);
    if (locale === 'zh-CN' && mode === 'light') {
      await list.getByRole('button').filter({ hasText: 'Long environment identity' }).click();
      await capture(`switch-draft-${width}`);
      await dialog.getByRole('button', { name: i18n.t('settings.continueEditing'), exact: true }).click();
    } else await row.click();
    await page.locator('#ssh-settings-label').waitFor();
    assert.equal(await page.locator('#ssh-settings-label').inputValue(), 'Retained draft', 'returning to the same resource retains its draft');
    report.cases.push(`grouped-list-aligned-fields-${locale}-${mode}-${width}`);
    await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(new URL('environment-settings.html?locale=zh-CN&mode=light', report.url).href);
  const zh = createDesktopI18n('zh-CN');
  await page.getByRole('button', { name: zh.t('settings.unifiedTitle'), exact: true }).click();
  const navigation = dialog.locator('.floe-settings-navigation__item');
  await navigation.nth(2).click();
  const runtime = dialog.locator('[data-settings-runtime-feedback]:visible');
  await runtime.getByRole('button').waitFor();
  await runtime.getByText(zh.t('environmentFacts.localEnvironment'), { exact: true }).waitFor();
  await capture('runtime-status-zh-CN');
  await navigation.filter({ hasText: zh.t('settings.settingsWindowTitle') }).click();
  await page.evaluate(value => window.settingsFixture.publish(value), { ...snapshot, environments: snapshot.environments.map(entry => entry.label === 'other'
    ? { ...entry, label: 'orange', gateway_label: '北区 Gateway', kind: 'gateway_environment', can_edit: false } : entry) });
  const readOnly = dialog.locator('.environment-settings-list button').filter({ hasText: '北区 Gateway' });
  await readOnly.waitFor();
  assert.equal(await readOnly.isDisabled(), true);
  await capture('duplicate-environments-zh-CN');
  assert.equal(await page.evaluate(() => window.settingsFixture.requests.length), 0);
  report.cases.push('runtime-feedback-and-duplicate-read-only-environment');
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
  console.log(`Environment card settings passed: ${report.cases.length} browser scenarios. Evidence: ${output}`);
} catch (error) { report.status = 'failed'; report.failure = String(error.stack || error); throw error; }
finally {
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2));
  await browser.close(); await server.close();
}
