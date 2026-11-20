import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../internal/envapp/ui_src/node_modules/playwright/test.mjs';

const [mode, origin, reportFile] = process.argv.slice(2);
assert.equal(mode, '--run');
const headed = process.env.REDEVEN_AUTHOR_FLOWER_HEADED === '1';
const browser = await chromium.launch({ headless: !headed, chromiumSandbox: true, args: ['--use-mock-keychain', '--password-store=basic', ...(headed && process.env.WAYLAND_DISPLAY ? ['--ozone-platform=wayland'] : [])] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
const sdk = JSON.parse(await readFile(new URL('../internal/envapp/ui_src/node_modules/@floegence/redevplugin-ui/package.json', import.meta.url), 'utf8'));
const report = { passed: false, sdkVersion: sdk.version, scope: 'Author preview and installed instance, published SDK, official Flower view and deterministic provider', assertions: [] };
const errors = [];
async function qualifyTemporary(frame) {
  const check = frame.getByRole('button', { name: 'Check game session', exact: true });
  await check.click();
  await expect(check).toHaveAttribute('data-result', 'passed', { timeout: 30000 });
}
const surfaceOpens = [];
const settleMotion = locator => locator.evaluate(async element => {
  await Promise.all(element.getAnimations({ subtree: true }).filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished.catch(() => {})));
});
const waitForOpenSurface = async locator => {
  await expect(locator).toHaveAttribute('data-floating-presence', 'open');
  await settleMotion(locator);
};
const configurationAction = async (method, button) => {
  const [response] = await Promise.all([
    page.waitForResponse(response => response.url().includes('/api/plugins/flower/configuration') && response.request().method() === method),
    button.click(),
  ]);
  return response;
};
page.on('pageerror', error => errors.push(error.message));
page.on('request', request => { if (request.url().endsWith('/plugins/surfaces/open')) surfaceOpens.push(request.url()); });
try {
  await page.goto(`${origin}/?installedOpen`);
  const frame = page.frameLocator('iframe').first();
  const configuration = await (await page.request.get(`${origin}/qualification.json`)).json();
  const capabilityPath = `${origin}/_redevplugin/api/plugins/author/workspaces/${configuration.workspaceID}/capabilities`;
  const initial = await (await page.request.get(capabilityPath, { headers: { Origin: origin } })).json();
  const preview = initial.data ?? initial;
  assert.equal(preview.state, 'observed');
  for (const method of preview.preview.capabilities.bindings[0].methods) {
    if (method.declared) assert.ok(method.missing_permissions.length > 0);
    else {
      assert.deepEqual(method.blockers, ['method_not_declared']);
      assert.deepEqual(method.missing_permissions, []);
    }
  }
  await expect(page.getByRole('heading', { name: 'Preview needs permission', exact: true })).toBeVisible();
  await expect(page.locator('[data-plugin-surface-error]')).toHaveCount(0);
  assert.equal(surfaceOpens.length, 0);
  await settleMotion(page.locator('.plugin-preview-access-card'));
  await page.screenshot({ path: reportFile.replace('.json', '-access.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View permissions', exact: true })).toBeVisible();
  assert.equal(await page.locator('.plugin-preview-access-card').evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
  await settleMotion(page.locator('.plugin-preview-access-card'));
  await page.screenshot({ path: reportFile.replace('.json', '-access-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  // Cancellation returns to the same calm state, without opening a denied slot.
  await page.getByRole('button', { name: 'View permissions', exact: true }).click();
  await page.getByRole('dialog', { name: 'Preview permissions', exact: true }).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View permissions', exact: true })).toBeEnabled();
  assert.equal(surfaceOpens.length, 0);
  report.assertions.push('A zero-grant preview presents actionable permission review without a failed surface, and cancellation preserves the draft');
  await page.getByRole('button', { name: 'View permissions', exact: true }).click();
  await expect(page.locator('[data-preview-settings-instance]')).toHaveAttribute('data-preview-settings-instance', preview.settings_target.pluginInstanceID);
  const permissions = [...new Set(preview.preview.capabilities.bindings.flatMap(binding => binding.methods.flatMap(method => method.missing_permissions)))].sort();
  assert.deepEqual(permissions, ['agent.conversation.execute', 'agent.conversation.manage', 'agent.conversation.read']);
  const permissionLabels = { 'agent.conversation.execute': 'Run Flower', 'agent.conversation.manage': 'Manage Flower conversations', 'agent.conversation.read': 'Read Flower conversations' };
  for (const permission of permissions) {
    await expect(page.locator(`[data-plugin-permission="${permission}"] [data-plugin-permission-name]`)).toHaveText(permissionLabels[permission]);
  }
  await settleMotion(page.getByRole('dialog', { name: 'Preview permissions', exact: true }));
  await page.screenshot({ path: reportFile.replace('.json', '-permissions.png') });
  for (const permission of permissions) {
    const row = page.locator(`[data-plugin-permission="${permission}"]`);
    await row.getByRole('switch').click();
    await page.getByRole('button', { name: 'Grant', exact: true }).click();
    await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  }
  const authorized = await (await page.request.get(capabilityPath, { headers: { Origin: origin } })).json();
  for (const method of (authorized.data ?? authorized).preview.capabilities.bindings[0].methods) {
    assert.deepEqual(method.blockers, method.declared ? [] : ['method_not_declared']);
    assert.deepEqual(method.missing_permissions, []);
  }
  assert.deepEqual(errors, []);
  assert.equal(surfaceOpens.length, 0);
  await page.getByRole('dialog', { name: 'Preview permissions', exact: true }).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(frame.locator('#status')).toHaveText('Ready', { timeout: 60000 });
  assert.equal(surfaceOpens.length, 1);
  report.assertions.push('Explicit exact-preview grants and closing settings open one fresh surface automatically without a page reload');
  await frame.getByRole('button', { name: 'Temporary reply', exact: true }).click();
  await expect(frame.getByRole('button', { name: 'preview-reply-verified browser-document-observed', exact: true })).toBeVisible();
  report.assertions.push('The published SDK renders a temporary model reply in the exact preview');
  await qualifyTemporary(frame);
  report.assertions.push('Author preview opens and remounts a temporary game, invalidates stale handles after close, starts fresh and retains its saved conversation');
  const configurationPanel = page.locator('[data-plugin-flower-configuration]');
  const configurationDialog = page.getByRole('dialog').filter({ has: configurationPanel });
  const cancelPanel = configurationDialog.getByRole('button', { name: 'Cancel', exact: true });
  const configure = frame.getByRole('button', { name: 'Configure model', exact: true });
  const writes = [];
  page.on('request', request => { if (request.method() === 'PUT' && request.url().includes('/api/plugins/flower/configuration')) writes.push(request); });
  for (const wait of [false, true]) {
    await configurationAction('GET', configure);
    await expect(configurationPanel.getByRole('combobox')).toBeEnabled();
    await waitForOpenSurface(configurationDialog);
    if (wait) await new Promise(resolve => setTimeout(resolve, 31_000)); // Exercise the real default transport deadline.
    await expect(configurationPanel).toBeVisible();
    if (wait) await page.keyboard.press('Escape');
    else await cancelPanel.click();
    await expect(configurationPanel).toHaveCount(0);
    await expect(configure).toHaveAttribute('data-review', 'cancelled');
    assert.equal(writes.length, 0);
    assert.deepEqual(errors, []);
  }
  report.assertions.push('Cancel immediately and Escape after 31 seconds return to the plugin without an error or a configuration write');
  const configurationRead = await configurationAction('GET', configure);
  await expect(configurationPanel).toBeVisible();
  const configurationResponse = await configurationRead.json();
  const selectedModel = (configurationResponse.data ?? configurationResponse).models.directory.models.find(model => model.id === 'fixture/deepseek-v4-pro');
  assert.equal(selectedModel?.state, 'ready');
  const selectModel = async () => {
    const label = selectedModel.label || selectedModel.id;
    const selector = configurationPanel.getByRole('combobox');
    await waitForOpenSurface(configurationDialog);
    await selector.click();
    await expect(selector).toHaveAttribute('aria-expanded', 'true');
    const listbox = page.getByRole('listbox', { name: 'Model', exact: true });
    await expect(listbox).toHaveAttribute('id', await selector.getAttribute('aria-controls'));
    const floating = page.locator('[data-floe-surface="floating"]').filter({ has: listbox });
    await waitForOpenSurface(floating);
    await listbox.getByRole('option', { name: label, exact: true }).click();
    await expect(selector).toHaveText(label);
    // The portalled listbox stays mounted during its exit animation.
    await expect(page.locator('[role="listbox"]').filter({hasText: label})).toHaveCount(0);
  };
  await selectModel();
  const saved = await configurationAction('PUT', page.locator('[data-plugin-flower-save]'));
  assert.equal(saved.status(), 200);
  assert.equal(saved.request().postDataJSON().installation, preview.settings_target.pluginInstanceID);
  assert.equal(saved.request().postDataJSON().model_id, 'fixture/deepseek-v4-pro');
  await expect(configure).toHaveAttribute('data-review', 'saved');
  assert.equal(writes.length, 1);
  report.assertions.push('The documented configure call opens trusted model settings and saves the selected model on the same preview conversation');
  const firstOrigin = new URL(await page.locator('iframe').first().getAttribute('src')).origin;
  assert.notEqual(firstOrigin, origin);
  report.assertions.push('A capability-bound artifact renders inside the real PluginCreationWorkspace on a dedicated origin');
  const composer = frame.locator('.flower-composer textarea').first();
  await expect(composer).toBeEnabled({ timeout: 30000 });
  const prompt = 'Read the document value and report it.';
  await composer.fill(prompt);
  await frame.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(frame.locator('.flower-chat-transcript')).toContainText('preview-reply-verified', { timeout: 45000 });
  await expect(frame.locator('[data-flower-selected-thread-status]')).not.toHaveAttribute('data-flower-selected-thread-status', 'running', { timeout: 30000 });
  await expect(frame.locator('.flower-chat-transcript')).toContainText('browser-document-observed');
  const thread = await frame.locator('[data-flower-selected-thread-id]').getAttribute('data-flower-selected-thread-id');
  assert.ok(thread);
  report.assertions.push('The visible preview composer executes a model turn and invokes document.read through its own Host');
  await composer.fill('Perform the confirmed preview change.');
  await frame.getByRole('button', { name: 'Send', exact: true }).click();
  await frame.locator('[data-flower-approval-action-id]').getByRole('button', { name: /^Approve/u }).first().click({ timeout: 30000 });
  await expect(page.locator('[data-plugin-flower-approval]')).toContainText('document.confirmedApply');
  await expect(frame.locator('#value')).toHaveText('browser-document-observed');
  const approvalResponses = [];
  const observeApproval = response => {
    const request = response.request();
    const pathname = new URL(response.url()).pathname;
    if (!pathname.includes('/plugins/')) return;
    const method = pathname.endsWith('/rpc') ? request.postDataJSON()?.method : undefined;
    if (pathname.endsWith('/approval') || response.status() >= 400 || method === 'agent.conversation.approve') {
      approvalResponses.push({ pathname, verb: request.method(), method, status: response.status() });
    }
  };
  page.on('response', observeApproval);
  const approvalDialog = page.getByRole('dialog').filter({ has: page.locator('[data-plugin-flower-approval]') });
  const approve = approvalDialog.locator('[data-plugin-flower-approve]');
  await expect(approve).toBeEnabled();
  await waitForOpenSurface(approvalDialog);
  const approvalInput = await approve.evaluateHandle(button => {
    const received = [];
    for (const type of ['pointerdown', 'pointerup', 'click']) button.addEventListener(type, event => received.push({ type, trusted: event.isTrusted }), { capture: true, once: true });
    return received;
  });
  try {
    const [approval] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/plugins/flower/approval') && response.request().method() === 'PUT'),
      approve.click(),
    ]);
    assert.equal(approval.status(), 200);
    await expect(frame.locator('#value')).toHaveText('preview-approval-verified', { timeout: 30000 });
  } catch (error) {
    console.error(JSON.stringify({ approvalResponses, approvalInput: await approvalInput.jsonValue(), alerts: await approvalDialog.getByRole('alert').allTextContents(), dialogs: await page.getByRole('dialog').count(), threadStatus: await frame.locator('[data-flower-selected-thread-status]').getAttribute('data-flower-selected-thread-status') }));
    throw error;
  } finally {
    await approvalInput.dispose();
    page.off('response', observeApproval);
  }
  await expect(frame.locator('[data-flower-selected-thread-status]')).not.toHaveAttribute('data-flower-selected-thread-status', 'running', { timeout: 30000 });
  await expect(frame.locator('.flower-chat-transcript').getByText('preview-reply-verified browser-document-observed', { exact: true })).toHaveCount(2, { timeout: 30000 });
  await expect(frame.locator('.flower-chat-transcript')).not.toContainText('The model request could not be completed.');
  report.assertions.push('A mandatory native confirmation uses the preview Host and changes the document only after trusted parent approval');
  await page.screenshot({ path: reportFile.replace('.json', '-desktop.png') });
  await page.reload();
  await expect(frame.locator('#status')).toHaveText('Ready', { timeout: 60000 });
  await expect(frame.locator('[data-flower-selected-thread-id]')).toHaveAttribute('data-flower-selected-thread-id', thread);
  await expect(frame.locator('.flower-chat-transcript')).toContainText('preview-reply-verified', { timeout: 30000 });
  await expect(frame.locator('.flower-chat-transcript').getByText(prompt, { exact: true })).toHaveCount(1);
  const reopenedOrigin = new URL(await page.locator('iframe').first().getAttribute('src')).origin;
  assert.notEqual(reopenedOrigin, firstOrigin);
  report.assertions.push('Reload restores the same conversation and one canonical user turn in a fresh sandbox origin');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect(composer).toBeVisible();
  assert.equal(await frame.locator('body').evaluate(body => body.scrollWidth > innerWidth + 1), false);
  await page.screenshot({ path: reportFile.replace('.json', '-mobile.png') });
  report.assertions.push('The preview remains usable at 390px without horizontal overflow');
  await page.setViewportSize({ width: 1440, height: 900 });
  const installedRequests = [];
  page.on('request', request => { if (request.url().endsWith('/install')) installedRequests.push(request.postDataJSON()); });
  const installButton = page.getByRole('button', { name: 'Install in this environment', exact: true });
  await installButton.click();
  const review = page.getByRole('dialog', { name: 'Review installation', exact: true });
  for (const label of Object.values(permissionLabels)) await expect(review.getByRole('checkbox', { name: label, exact: true })).toBeChecked();
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(installedRequests.length, 0);
  await installButton.click();
  await settleMotion(review);
  await page.screenshot({ path: reportFile.replace('.json', '-install-review.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(review.getByRole('button', { name: 'Install and allow', exact: true })).toBeInViewport();
  const displayedSelection = await review.locator('[data-install-permission-choices] input:checked').evaluateAll(inputs => inputs.map(input => input.value).sort());
  await page.screenshot({ path: reportFile.replace('.json', '-install-review-mobile.png') });
  await review.getByRole('button', { name: 'Install and allow', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Open', exact: true }).click({ timeout: 30000 });
  assert.equal(installedRequests.length, 1);
  assert.deepEqual(installedRequests[0].approved_permissions.sort(), displayedSelection);
  assert.ok(permissions.every(id => displayedSelection.includes(id)));
  const installedHost = page.locator(`[data-plugin-surface-host][data-plugin-instance-id]:not([data-plugin-instance-id="${preview.settings_target.pluginInstanceID}"])`);
  const installedFrame = installedHost.frameLocator('iframe');
  await expect(installedFrame.locator('#status')).toHaveText('Ready', { timeout: 60000 });
  await expect(installedHost).toHaveAttribute('aria-busy', 'false');
  const installedSurface = installedFrame.locator('main[data-flower-selected-thread-id]');
  await expect(installedSurface).toHaveAttribute('data-flower-selected-thread-id', /\S/u);
  await expect(installedSurface).toHaveAttribute('data-flower-selected-thread-loading', 'false');
  await expect(installedSurface).toHaveAttribute('data-flower-warmup', 'false');
  const installedID = await installedHost.getAttribute('data-plugin-instance-id');
  assert.ok(installedID);
  const toolbarSettings = installedFrame.locator('.flower-chat-header-actions').getByRole('button', { name: 'Flower for this plugin', exact: true });
  const toolbarTools = installedFrame.getByRole('menuitem', { name: 'Tools', exact: true });
  const beforeDismiss = writes.length;
  await toolbarSettings.click();
  await expect(toolbarTools).toBeVisible();
  await expect(installedFrame.getByRole('menuitem', { name: 'Model', exact: true })).toHaveCount(0);
  await configurationAction('GET', toolbarTools);
  await waitForOpenSurface(configurationDialog);
  await cancelPanel.click();
  await expect(configurationPanel).toHaveCount(0);
  await toolbarSettings.click();
  await expect(toolbarTools).toBeEnabled();
  await expect(installedFrame.getByRole('alert')).toHaveCount(0);
  assert.equal(writes.length, beforeDismiss);
  report.assertions.push('The installed toolbar has no duplicate model picker; dismissing tool settings produces no error notification or write');

  const configPath = '**/api/plugins/flower/configuration?*';
  await page.route(configPath, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'fixture unavailable' }) }), { times: 1 });
  assert.equal((await configurationAction('GET', toolbarTools)).status(), 503);
  await expect(configurationPanel.getByRole('alert')).toBeVisible();
  await waitForOpenSurface(configurationDialog);
  await cancelPanel.click();
  await expect(installedFrame.getByRole('alert')).toContainText('Could not confirm the settings. Reopen the panel to check the current values.');
  assert.equal(writes.length, beforeDismiss);
  report.assertions.push('A failed settings read remains a real failure in the official Flower toolbar, with localized recovery guidance');
  const installedConfigRead = await configurationAction('GET', installedFrame.getByRole('button', { name: 'Configure model', exact: true }));
  assert.equal(new URL(installedConfigRead.url()).searchParams.get('installation'), installedID);
  await selectModel();
  const installedSaved = await configurationAction('PUT', page.locator('[data-plugin-flower-save]'));
  assert.equal(installedSaved.status(), 200);
  assert.equal(installedSaved.request().postDataJSON().installation, installedID);
  assert.equal(installedSaved.request().postDataJSON().model_id, selectedModel.id);
  await expect(installedFrame.getByRole('button', { name: 'Configure model', exact: true })).toHaveAttribute('data-review', 'saved');
  await installedFrame.locator('.flower-composer textarea').fill('Read the installed document.');
  await installedFrame.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(installedFrame.locator('.flower-chat-transcript')).toContainText('installed-reply-verified browser-document-observed', { timeout: 45000 });
  const installedThread = await installedFrame.locator('[data-flower-selected-thread-id]').getAttribute('data-flower-selected-thread-id');
  await qualifyTemporary(installedFrame);
  report.assertions.push('The installed package exercises the same temporary conversation and official view lifetime');
  assert.ok(installedThread && installedThread !== thread);
  await page.screenshot({ path: reportFile.replace('.json', '-installed-flower.png') });
  report.assertions.push('Cancel does not install; install and allow admits exactly the reviewed set; the distinct formal instance opens, saves its own model and completes a Flower turn');
  await page.getByRole('button', { name: 'Installed permissions', exact: true }).click();
  const granted = page.getByRole('dialog', { name: 'Installed permissions', exact: true }).locator('[data-plugin-permission="agent.conversation.manage"]');
  await granted.getByRole('switch').click();
  await page.getByRole('button', { name: 'Revoke', exact: true }).click();
  await expect(granted.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await page.getByRole('button', { name: 'Review required permissions', exact: true }).click();
  const existing = page.locator('[data-installed-plugin-review]');
  await expect(existing).toHaveAttribute('data-installed-plugin-review', 'permission');
  await expect(page.getByText('Plugin surface failed.', { exact: true })).toHaveCount(0);
  const missing = existing.locator('[data-plugin-permission="agent.conversation.manage"]');
  await expect(missing.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await page.screenshot({ path: reportFile.replace('.json', '-installed-access.png') });
  await missing.getByRole('switch').click();
  await page.getByRole('button', { name: 'Grant', exact: true }).click();
  await expect(existing).toHaveAttribute('data-installed-plugin-review', 'open');
  await page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).click();
  await expect(installedFrame.locator('[data-flower-selected-thread-id]')).toHaveAttribute('data-flower-selected-thread-id', installedThread, { timeout: 30000 });
  await expect(installedFrame.locator('.flower-chat-transcript')).toContainText('installed-reply-verified');
  assert.equal(installedRequests.length, 1);
  report.assertions.push('A previously installed instance missing a startup grant offers trusted review, then reopens its original installed conversation without reinstalling');
  assert.equal(await page.locator('#failure').textContent(), '');
  await expect(page.getByText('plugin feature is not configured: capability', { exact: true })).toHaveCount(0);
  assert.deepEqual(errors, []);
  report.passed = true;
} catch (error) {
  report.error = String(error);
  report.pageErrors = errors;
  await page.frameLocator('iframe').first().getByText('Technical details', { exact: true }).click({ timeout: 1000 }).catch(() => {});
  report.body = await page.locator('body').innerText().catch(() => 'unavailable');
  report.plugin = await page.frameLocator('iframe').first().locator('body').innerText({ timeout: 2000 }).catch(() => 'unavailable');
  await page.screenshot({ path: reportFile.replace('.json', '-failure.png') });
  throw error;
} finally {
  await writeFile(reportFile, JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
