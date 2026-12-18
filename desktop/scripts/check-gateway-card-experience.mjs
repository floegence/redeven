import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createSSHSettingsPreviewServer } from './ssh-settings-preview.mjs';

const output = fileURLToPath(new URL('../dist/gateway-card-experience/', import.meta.url));
await mkdir(output, { recursive: true });
const server = await createSSHSettingsPreviewServer(0, ['environment-settings.html']);
await server.watcher.close();
const browser = await chromium.launch({ headless: true });
const report = { cases: [], errors: [] };
try {
  const { compactEnvironmentPreviewFixture } = await server.ssrLoadModule(fileURLToPath(new URL('../src/testSupport/compactEnvironmentPreviewFixture.ts', import.meta.url)));
  const { createDesktopI18n } = await server.ssrLoadModule(fileURLToPath(new URL('../src/shared/i18n/index.ts', import.meta.url)));
  const { gatewayServiceStepProgress } = await server.ssrLoadModule(fileURLToPath(new URL('../src/main/gatewayServiceProgress.ts', import.meta.url)));
  const source = compactEnvironmentPreviewFixture().coverage;
  const i18n = createDesktopI18n('zh-CN');
  const writable = { ...source.gateway_sources[0], sync_state: 'ready' };
  const local = { ...writable, connection_id: 'local-preview', display_name: 'Gateway-local', connection_kind: 'local_host',
    management_capability: 'managed_local_host', status: 'offline', trust_state: 'unpaired', capabilities: [], permissions: { access: false, manage_attachments: false, manage_network: false }, sync_state: 'idle',
    endpoint_label: 'This device', environments: [], service_state: { status: 'not_started', can_start: true, can_stop: false, can_restart: false, can_update: false, can_pair_after_start: true } };
  const readonly = { ...writable, connection_id: 'readonly-preview', display_name: 'Shared Gateway', capabilities: ['member_access'], permissions: { access: true, manage_attachments: false, manage_network: false }, environments: [] };
  const snapshot = { ...source, platform_capabilities: { ...source.platform_capabilities, native_host_runtime: true },
    open_windows: [], environments: source.environments.filter(entry => entry.kind === 'gateway_environment'), gateway_sources: [local, writable, readonly] };
  for (const [width, dark, largeText] of [[1824, true, false], [1280, false, false], [430, true, true]]) {
    const context = await browser.newContext({ viewport: { width, height: 1050 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'no-preference' });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(({ snapshot }) => {
      window.settingsFixtureSnapshot = snapshot;
      const language = { preference: 'zh-CN', resolved_locale: 'zh-CN', source: 'explicit', system_candidates: [] };
      window.redevenDesktopLanguage = { getSnapshot: () => language, setPreference: () => language, subscribe: () => () => {} };
    }, { snapshot });
    await page.goto(new URL('environment-settings.html', server.resolvedUrls.local[0]).href);
    await page.getByRole('button', { name: i18n.t('environmentCenter.gatewaysSection'), exact: true }).click();
    await page.evaluate(async ({ dark, largeText }) => {
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.classList.toggle('light', !dark);
      if (largeText) document.documentElement.style.fontSize = '20px';
      await document.fonts.ready;
    }, { dark, largeText });
    const card = page.locator('[data-gateway-id="local-preview"]');
    const library = page.locator('.redeven-gateway-library');
    await card.waitFor();
    const waitForCardMotion = () => library.evaluate(async el => {
      await Promise.allSettled(el.getAnimations({ subtree: true })
        .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished));
    });
    await waitForCardMotion();
    const rows = await library.locator('[data-gateway-id]').evaluateAll(cards => cards.map(card => {
      const rect = card.getBoundingClientRect();
      const parent = card.parentElement;
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width,
        parentWidth: parent.getBoundingClientRect().width, columns: getComputedStyle(parent).gridTemplateColumns.split(' ').length };
    }));
    assert.equal(rows.length, 3);
    for (const [index, row] of rows.entries()) {
      assert.ok(row.width <= row.parentWidth && Math.abs(row.width - rows[0].width) <= 1, 'Gateway columns have equal bounded widths');
      if (row.columns === 1) assert.ok(Math.abs(row.width - row.parentWidth) <= 2, 'Narrow layouts use one full-width column');
      if (index) {
        const previous = rows[index - 1];
        assert.ok(Math.abs(row.top - previous.top) <= 1 ? row.left >= previous.right : row.top >= previous.bottom, 'Card columns and rows never overlap');
      }
    }
    assert.equal(await card.locator('.redeven-gateway-card__empty').count(), 0, 'Pending catalog does not append a descriptive row');
    const pendingHeight = (await card.boundingBox()).height;
    await card.getByRole('button', { name: i18n.t('gatewayAccess.directoryHelpLabel'), exact: true }).click();
    const directoryHelp = page.getByRole('dialog', { name: i18n.t('gatewayAccess.directoryHelpLabel'), exact: true });
    await directoryHelp.getByText(i18n.t('gatewayAccess.directoryPending'), { exact: true }).waitFor();
    assert.ok(Math.abs((await card.boundingBox()).height - pendingHeight) < 0.1, 'Catalog details do not reflow the card');
    await page.keyboard.press('Escape');
    await directoryHelp.waitFor({ state: 'detached' });
    assert.equal(await card.locator('.redeven-gateway-enrollment-actions').count(), 1, 'Enrollment actions remain visible on managed Gateways');
    assert.equal(await library.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    for (const button of await library.locator('button[data-floe-control="button"]').all()) {
      const geometry = await button.evaluate(el => ({ overflow: el.scrollWidth - el.clientWidth, enrollment: !!el.closest('.redeven-gateway-enrollment-actions'), whiteSpace: getComputedStyle(el).whiteSpace }));
      assert.ok(geometry.overflow <= 1, 'Control labels fit without clipping');
      if (!geometry.enrollment) assert.equal(geometry.whiteSpace, 'nowrap');
    }
    await waitForCardMotion();
    assert.equal(await card.locator('[data-gateway-mark]').count(), 1);
    assert.equal(await card.locator('.redeven-gateway-card__endpoint').count(), 0, 'Local host is identified once');
    await page.screenshot({ path: `${output}/cards-${width}.png`, fullPage: true });

    // Reproduce an update already in flight when a launcher snapshot arrives:
    // there is no card-local foreground yet, so the default button owns loading.
    const needsUpdate = { ...local, status: 'needs_update', trust_state: 'paired',
      service_state: { ...local.service_state, status: 'service_needs_update', can_start: false, can_update: true } };
    const updateSnapshot = { ...snapshot, gateway_sources: [needsUpdate, writable, readonly] };
    const backgroundUpdate = { action: 'update_gateway', subject_kind: 'gateway', subject_id: 'local-preview', connection_id: 'local-preview',
      operation_key: 'local-preview:update_gateway', started_at_unix_ms: Date.now(), updated_at_unix_ms: Date.now(),
      status: 'running', phase: 'installing_gateway', title: 'Update Gateway', active_progress_surface: 'gateway',
      step_progress: gatewayServiceStepProgress(undefined, 'installing_gateway') };
    await page.evaluate(({ snapshot, progress }) => window.settingsFixture.publish({ ...snapshot, action_progress: [progress] }), { snapshot: updateSnapshot, progress: backgroundUpdate });
    const primary = card.locator('.redeven-gateway-card__primary-button');
    await page.waitForFunction(() => document.querySelector('.redeven-gateway-card__primary-button[aria-busy="true"]'));
    assert.equal(await primary.locator('svg').count(), 1, 'Background update must show one loading icon');
    assert.equal(await primary.getAttribute('data-floe-progress-shimmer'), 'surface');
    const reflection = await primary.evaluate(button => {
      const reference = document.createElement('button');
      reference.dataset.floeProgressShimmer = 'surface';
      document.body.append(reference);
      const expected = getComputedStyle(reference, '::before').backgroundImage;
      reference.remove();
      return { expected, actual: getComputedStyle(button, '::before').backgroundImage };
    });
    assert.notEqual(reflection.expected, 'none');
    assert.equal(reflection.actual, reflection.expected, 'Gateway updates must use the theme’s filled progress reflection');
    await primary.click();
    const recovered = page.locator('.redeven-gateway-action-popover-surface');
    await recovered.locator('[aria-current="step"]').getByText(i18n.t('progress.installingGatewayPackage'), { exact: true }).waitFor();
    assert.equal(await recovered.locator('.redeven-gateway-action-panel').count(), 0, 'Existing updates reopen progress instead of another confirmation');
    assert.equal(await page.evaluate(() => window.settingsFixture.requests.filter(r => r.kind === 'update_gateway').length), 0);
    await recovered.getByRole('button', { name: i18n.t('common.close'), exact: true }).click();
    await recovered.waitFor({ state: 'detached' });
    await page.screenshot({ path: `${output}/updating-${width}.png` });
    await page.evaluate(({ snapshot, progress }) => window.settingsFixture.publish({ ...snapshot, action_progress: [{ ...progress, status: 'succeeded' }] }), { snapshot, progress: backgroundUpdate });
    await page.waitForFunction(() => !document.querySelector('.redeven-gateway-card__primary-button[aria-busy="true"]'));
    // The completed foreground retires on its normal terminal retention timer.
    await page.waitForTimeout(4200);
    await page.evaluate(snapshot => window.settingsFixture.publish(snapshot), snapshot);

    // The desktop-width case exercises the actual update confirmation and progress.
    const isUpdate = width !== 1280;
    const action = isUpdate ? 'update_gateway' : 'start_gateway';
    const actionKey = isUpdate ? 'environmentCenter.gatewayActionUpdate' : 'environmentCenter.gatewayActionStart';
    const workflowSnapshot = isUpdate ? updateSnapshot : snapshot;
    await page.evaluate(snapshot => window.settingsFixture.publish(snapshot), workflowSnapshot);
    // A delayed service event must still open progress; dismissing it must not cancel or resubmit.
    await page.evaluate(() => { window.settingsFixture.beforeAction = () => new Promise(resolve => { window.finishGatewayRequest = resolve; }); });
    await card.getByRole('button', { name: i18n.t(actionKey), exact: true }).click();
    if (isUpdate) {
      const confirmation = page.locator('.redeven-gateway-action-popover-surface');
      await confirmation.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
      assert.equal(await confirmation.locator('.redeven-gateway-action-panel__diagnostics-toggle').count(), 0);
      const close = confirmation.getByRole('button', { name: i18n.t('common.close'), exact: true });
      const hero = await confirmation.locator('.redeven-gateway-action-panel__hero').boundingBox();
      const closeBounds = await close.boundingBox();
      assert.ok(closeBounds.x + closeBounds.width <= hero.x + hero.width + 1 && closeBounds.y >= hero.y - 1 && closeBounds.y < hero.y + 5, `Close stays at the top right of the title row: ${JSON.stringify({ hero, closeBounds })}`);
      await page.screenshot({ path: `${output}/confirmation-${width}.png` });
      await confirmation.getByRole('button', { name: i18n.t(actionKey), exact: true }).click();
      assert.equal(await confirmation.locator('.redeven-gateway-action-panel__footer').count(), 0, 'An admitted update cannot be submitted again');
    }
    await page.waitForFunction(() => typeof window.finishGatewayRequest === 'function');
    const trigger = card.locator('.redeven-gateway-card__primary-button');
    assert.equal(await trigger.locator('svg').count(), 1, 'Admission must have a single icon, including the loading spinner');
    const startedAt = Date.now();
    const progress = { action, subject_kind: 'gateway', subject_id: 'local-preview', connection_id: 'local-preview',
      operation_key: `local-preview:${action}`, started_at_unix_ms: startedAt, updated_at_unix_ms: startedAt,
      status: 'running', active_progress_surface: 'gateway', environment_label: 'Gateway-local', phase: 'preparing_gateway_package', title: isUpdate ? 'Update Gateway' : 'Start Gateway', title_key: actionKey, cancelable: true,
      detail: 'Technical fixture: ' + 'package=/fixture/cache/gateway; transport=ssh; '.repeat(80),
      step_progress: gatewayServiceStepProgress(gatewayServiceStepProgress(undefined, 'checking_gateway_service', 'running', startedAt), 'preparing_gateway_package', 'running', startedAt) };
    await page.evaluate(({ snapshot, progress }) => window.settingsFixture.publish({ ...snapshot, action_progress: [progress] }), { snapshot: workflowSnapshot, progress });
    const popover = page.locator('.redeven-gateway-action-popover-surface');
    await popover.waitFor();
    const technicalDetails = popover.locator('details');
    assert.equal(await technicalDetails.getAttribute('open'), null);
    assert.equal(await technicalDetails.locator('pre').isVisible(), false, 'Technical output is collapsed by default');
    await popover.locator('[aria-current="step"]').getByText(i18n.t('progress.preparingGatewayPackage'), { exact: true }).waitFor();
    assert.equal(await popover.locator('.redeven-environment-progress__step').count(), 2);
    const popoverBounds = await popover.boundingBox();
    assert.ok(popoverBounds.y >= 0 && popoverBounds.y + popoverBounds.height <= 1050, 'Progress fits the viewport from its status-footer anchor');
    assert.equal(await trigger.locator('svg').count(), 1, 'Progress must retain one icon');
    assert.equal(await trigger.getAttribute('data-floe-progress-shimmer'), 'surface');
    assert.equal(await popover.getAttribute('data-floating-presence'), 'open');
    assert.equal(await popover.evaluate(el => getComputedStyle(el).transitionProperty.includes('opacity')), true,
      'Progress uses the shared floating transition');
    const meter = popover.getByRole('progressbar');
    await meter.waitFor();
    assert.equal(await meter.getAttribute('aria-valuenow'), null, 'Observed service phases must not invent a percentage');
    assert.notEqual(await meter.locator('span').evaluate(el => getComputedStyle(el).animationName), 'none');
    const elapsed = popover.locator('.redeven-environment-progress__elapsed');
    await elapsed.waitFor();
    assert.ok((await trigger.innerText()).includes(i18n.t(isUpdate ? 'progress.updatingEllipsis' : 'progress.startingEllipsis')));
    await page.clock.setFixedTime(startedAt + 65_000);
    await page.waitForFunction(text => document.querySelector('.redeven-environment-progress__elapsed')?.textContent === text, i18n.t('progress.operationElapsed', { seconds: 65 }));
    assert.ok((await popover.innerText()).includes('Gateway-local'));
    assert.equal(await popover.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await popover.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
    await page.screenshot({ path: `${output}/progress-${width}.png`, animations: 'allow' });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.redeven-gateway-action-popover-surface[data-floating-presence="exiting"][inert][aria-hidden="true"]'));
    await popover.waitFor({ state: 'detached' });
    assert.equal(await trigger.getAttribute('data-floe-progress-shimmer'), 'surface');
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    await trigger.click(); await popover.waitFor();
    assert.equal(await page.evaluate(action => window.settingsFixture.requests.filter(r => r.kind === action).length, action), 1);
    assert.equal(await elapsed.innerText(), i18n.t('progress.operationElapsed', { seconds: 65 }), 'Reopening retains operation time');
    progress.phase = 'installing_gateway';
    progress.step_progress = gatewayServiceStepProgress(progress.step_progress, 'installing_gateway', 'running', startedAt + 65_000);
    await page.evaluate(({ snapshot, progress }) => window.settingsFixture.publish({ ...snapshot, action_progress: [progress] }), { snapshot: workflowSnapshot, progress });
    await popover.locator('[aria-current="step"]').getByText(i18n.t('progress.installingGatewayPackage'), { exact: true }).waitFor();
    await popover.getByRole('button', { name: i18n.t('common.close'), exact: true }).click();
    await popover.waitFor({ state: 'detached' });
    await trigger.click(); await popover.waitFor();
    assert.equal(await page.evaluate(action => window.settingsFixture.requests.filter(r => r.kind === action).length, action), 1);
    assert.equal(await elapsed.innerText(), i18n.t('progress.operationElapsed', { seconds: 65 }), 'Changing stage retains operation time');
    await page.evaluate(({ snapshot, progress }) => {
      window.settingsFixture.publish({ ...snapshot, action_progress: [{ ...progress, status: 'failed', updated_at_unix_ms: progress.started_at_unix_ms + 68_000,
        failure: { code: 'operation_failed', severity: 'error', title: 'Gateway', summary: 'Gateway is unavailable.', summary_key: 'gatewayAccess.unavailable' },
        step_progress: { ...progress.step_progress, steps: progress.step_progress.steps.map(s => s.status === 'running' ? { ...s, status: 'failed' } : s) } }] });
      window.settingsFixture.actionResult = () => ({ ok: false, scope: 'gateway', code: 'gateway_service_start_failed', message: 'Gateway is unavailable.' });
      window.finishGatewayRequest();
    }, { snapshot, progress });
    await page.waitForFunction(() => !document.querySelector('.redeven-gateway-card [data-floe-progress-shimmer="surface"]'));
    assert.equal(await meter.getAttribute('data-plan-state'), 'executing');
    assert.equal(await meter.locator('span').evaluate(el => getComputedStyle(el).animationName), 'none');
    assert.equal(await elapsed.innerText(), i18n.t('progress.operationElapsed', { seconds: 68 }));
    await page.clock.setFixedTime(startedAt + 100_000);
    await page.waitForTimeout(1100);
    assert.equal(await elapsed.innerText(), i18n.t('progress.operationElapsed', { seconds: 68 }), 'Terminal elapsed time is frozen');
    await page.screenshot({ path: `${output}/failure-${width}.png` });
    await page.keyboard.press('Escape'); await popover.waitFor({ state: 'detached' });

    await card.getByRole('button', { name: i18n.t('environmentCenter.moreActionsForLabel', { label: 'Gateway-local' }), exact: true }).click();
    const menu = page.getByRole('menu');
    await menu.waitFor();
    const menuItems = menu.locator('[role="menuitem"]:not([disabled])');
    await page.waitForFunction(() => document.querySelector('[role="menu"]')?.contains(document.activeElement));
    await page.keyboard.press('End');
    assert.equal(await menuItems.last().evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('ArrowDown');
    assert.equal(await menuItems.first().evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('ArrowUp');
    assert.equal(await menuItems.last().evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Home');
    assert.equal(await menuItems.first().evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await page.waitForFunction(element => document.activeElement === element, await card.getByRole('button', { name: i18n.t('environmentCenter.moreActionsForLabel', { label: 'Gateway-local' }), exact: true }).elementHandle());

    await card.getByRole('button', { name: i18n.t('environmentCenter.moreActionsForLabel', { label: 'Gateway-local' }), exact: true }).click();
    await page.getByRole('menuitem', { name: i18n.t('gatewayExperience.editConnection'), exact: true }).click();
    const setup = page.getByRole('dialog');
    await setup.locator('#gateway-name').waitFor();
    assert.equal(await setup.getByRole('tablist').count(), 0, 'Unverified host registration cannot expose member management');
    await setup.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)); });
    await page.screenshot({ path: `${output}/permission-${width}.png` });
    await page.keyboard.press('Escape'); await setup.waitFor({ state: 'detached' });
    report.cases.push({ width, dark, largeText, action, delayedProgress: true, indeterminateMeter: true, elapsedAcrossStagesAndReopen: true, terminalElapsedFrozen: true, dismissWithoutCancel: true, reopensWithoutResubmit: true, menuMotion: true, permission: true });
    await context.close();
  }
  assert.deepEqual(report.errors, []);
  await writeFile(`${output}/report.json`, JSON.stringify({ status: 'passed', ...report }, null, 2));
  console.log('PASS Gateway card interaction and motion qualification');
} finally { await browser.close(); await server.close(); }
