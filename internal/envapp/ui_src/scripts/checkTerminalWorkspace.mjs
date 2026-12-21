/* global window */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { startRuntime, stopRuntime, readTLSServerSPKIHash, openEnvPage, selectSurface, createSession, sendTerminalCommand, waitForTrace, runtimeTrace } from './checkSemanticTerminalCarrier.mjs';
const tempDir = await mkdtemp(path.join(tmpdir(), 'tw-'));
const evidence = path.resolve(process.env.FLOEGENCE_TEST_REPORTS ?? 'node_modules/.cache', 'terminal-workspace');
await mkdir(evidence, { recursive: true });
let runtime, browser, page, releasePermissions;
const report = { status: 'running', checks: [] };

async function expectTerminalTopInset(pane) {
  const runtime = pane.locator('[data-terminal-runtime-session]');
  const canvas = runtime.locator('[data-terminal-semantic-canvas]');
  await expect(canvas).toBeVisible();
  const runtimeBox = await runtime.boundingBox();
  const canvasBox = await canvas.boundingBox();
  assert.equal(canvasBox.y - runtimeBox.y, 4);
  await expect(runtime.locator('[data-floeterm-scrollbar]')).toHaveCSS('top', '4px');
}

try {
  const accessPassword = 'terminal-workspace-fixture-password';
  const unlock = async (targetPage, problems) => {
    const passwordInput = targetPage.locator('input[type="password"]');
    await expect(passwordInput).toBeVisible();
    // The locked Runtime discovery request intentionally returns 423 before
    // login. Only that pre-unlock challenge is expected; later errors fail.
    problems.responses = problems.responses.filter(response => response.path !== '/api/local/runtime' || response.status !== 423);
    problems.console = problems.console.filter(message =>
      message.location?.url !== new URL('/api/local/runtime', targetPage.url()).toString()
      || message.text !== 'Failed to load resource: the server responded with a status of 423 (Locked)');
    await passwordInput.fill(accessPassword);
    await passwordInput.press('Enter');
    await expect(passwordInput).toHaveCount(0);
  };
  runtime = await startRuntime(tempDir, { accessPassword, stateRoot: process.env.REDEVEN_TERMINAL_TEST_STATE_ROOT });
  const spki = await readTLSServerSPKIHash(runtime.startup.local_ui_url, runtime.authorityCertificatePath);
  browser = await chromium.launch({ headless: true, args: ['--ignore-certificate-errors-spki-list=' + spki] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 940 } });
  const entryURL = new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).toString();
  let permissionRequests = 0;
  const permissionRefresh = new Promise(resolve => { releasePermissions = resolve; });
  await context.route('**/api/local/environment', async route => {
    permissionRequests++;
    if (permissionRequests >= 2) await permissionRefresh;
    await route.continue();
  });
  const opened = await openEnvPage(context, entryURL);
  page = opened.page;
  const { problems } = opened;
  await unlock(page, problems);
  await expect.poll(() => permissionRequests).toBeGreaterThanOrEqual(2);
  releasePermissions();
  await context.unrouteAll({ behavior: 'wait' });
  const panel = await selectSurface(page, 'panel');
  await expect(panel).not.toContainText('access password required');
  report.checks.push('password-protected startup hydrates terminal catalogs without manual refresh');
  const created = await createSession(page, panel);
  const firstId = created.sessionID;
  await expect(panel.getByRole('button', { name: 'New view', exact: true })).toBeEnabled();
  report.checks.push('view catalog is ready after delayed permission hydration');
  await expect(panel.locator('.terminal-workspace-toolbar')).toHaveCount(0);
  await expect(panel.locator('[data-terminal-session-row] .absolute.left-0')).toHaveCount(0);
  assert.equal(await panel.locator('[data-terminal-session-avatar]').first().evaluate(node => window.getComputedStyle(node).borderRadius), '4px');
  assert.equal(await panel.locator('[data-terminal-session-avatar]').first().evaluate(node => node.getBoundingClientRect().width), 14);
  assert.equal(await panel.locator('[data-floe-split-header]').first().evaluate(node => node.getBoundingClientRect().height), 28);
  await expect(panel.getByTestId('terminal-workspace-layout')).toBeDisabled();
  report.checks.push('compact 14px sidebar tiles and 28px headers; standalone sessions cannot apply view layouts');
  const createGroup = async (name, directory = tempDir) => {
    await panel.getByTestId('terminal-sidebar-add-group').click();
    const dialog = page.getByRole('dialog', { name: 'New group', exact: true });
    await dialog.getByRole('textbox').first().fill(name);
    await dialog.getByTestId('terminal-group-path-input').fill(directory);
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    const row = panel.locator('[data-terminal-group-header][data-terminal-group-draggable="true"]').filter({ hasText: name });
    await row.waitFor();
    await expect(row.getByRole('button', { name: 'New session in ' + name, exact: true })).toBeEnabled();
    return row;
  };
  const groupA = await createGroup('Workspace A');
  const groupBDirectory = path.join(tempDir, 'workspace-b');
  await mkdir(groupBDirectory);
  const groupB = await createGroup('Workspace B', groupBDirectory);
  const groupAId = await groupA.getAttribute('data-terminal-group-header');
  const groupBId = await groupB.getAttribute('data-terminal-group-header');
  await panel.locator('[data-terminal-session-drag-handle="' + firstId + '"]').dragTo(groupA);
  await panel.locator('[data-terminal-group-sessions="' + groupAId + '"] [data-terminal-session-id="' + firstId + '"]').waitFor();
  await groupB.dragTo(groupA, { targetPosition: { x: 80, y: 2 } });
  await expect.poll(() => panel.locator('[data-terminal-group-header]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-terminal-group-header')))).toEqual(['default', groupBId, groupAId]);
  await groupA.getByRole('button', { name: 'New session in Workspace A', exact: true }).click();
  const groupSessions = panel.locator('[data-terminal-group-sessions="' + groupAId + '"] [data-terminal-session-id]');
  await expect(groupSessions).toHaveCount(2);
  await expect(panel.locator('[data-terminal-group-sessions="' + groupAId + '"] [data-terminal-session-drag-handle][draggable="true"]')).toHaveCount(2);
  const secondId = await groupSessions.last().getAttribute('data-terminal-session-id');
  await panel.locator('[data-terminal-session-drag-handle="' + secondId + '"]').dragTo(groupSessions.first(), { targetPosition: { x: 90, y: 2 } });
  await expect(groupSessions.first()).toHaveAttribute('data-terminal-session-id', secondId);
  report.checks.push('catalog group creation, scoped sessions, cross-group moves and protected Default order');
  const initialPane = panel.locator('[data-floe-split-pane="' + secondId + '"]');
  const initialBounds = await initialPane.boundingBox();
  await panel.locator('[data-terminal-session-id="' + firstId + '"]').dragTo(initialPane, {
    sourcePosition: { x: 100, y: 16 }, targetPosition: { x: initialBounds.width - 4, y: initialBounds.height / 2 },
  });
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(2);
  await expect(panel.locator('[data-terminal-view-id]')).toHaveCount(1);
  await expect(panel.getByRole('status', { name: 'Saving views', exact: true })).toHaveCount(0);
  report.checks.push('native sidebar dragging creates the first split and persists its view after permission hydration');

  await expect(panel.getByText('Quick switch', { exact: true })).toHaveCount(0);
  const sidebar = panel.locator('.redeven-terminal-session-sidebar');
  const sidebarHandle = panel.locator('[data-terminal-sidebar-resizer]');
  const sidebarBounds = await sidebarHandle.boundingBox();
  await page.mouse.move(sidebarBounds.x + sidebarBounds.width / 2, sidebarBounds.y + 200);
  await page.mouse.down();
  await page.mouse.move(sidebarBounds.x + sidebarBounds.width / 2 + 70, sidebarBounds.y + 200, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => sidebar.evaluate(node => node.offsetWidth)).toBe(328);
  report.checks.push('sidebar width follows native resizing and Quick switch is absent');
  for (let count = 3; count <= 4; count++) {
    await panel.locator('[data-floe-split-pane]:visible').first().getByRole('button', { name: 'Split pane', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Split right', exact: true }).click();
    await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(count);
  }
  const membersBeforeGrid = await panel.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')).sort());
  await panel.evaluate(root => { window.workspaceRuntimeNodes = [...root.querySelectorAll('[data-terminal-runtime-session]')]; });
  await panel.getByTestId('terminal-workspace-layout').click();
  await expect(page.locator('[data-terminal-layout-option]').first()).toBeVisible();
  await page.locator('[data-terminal-layout-option="rows-2"]').click();
  assert.deepEqual(await panel.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')).sort()), membersBeforeGrid);
  assert.equal(await panel.evaluate(root => window.workspaceRuntimeNodes.every(node => [...root.querySelectorAll('[data-terminal-runtime-session]')].includes(node))), true);
  report.checks.push('Grid only rearranges existing view members and retains their runtime nodes');
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(4);
  const ids = await panel.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')));
  for (const pane of await panel.locator('[data-floe-split-pane]:visible').all()) {
    await expectTerminalTopInset(pane);
    const canvas = await pane.locator('[data-terminal-semantic-canvas]').boundingBox();
    const runtimeBox = await pane.locator('[data-terminal-runtime-session]').boundingBox();
    assert.ok(canvas && runtimeBox);
    assert.equal(canvas.x - runtimeBox.x, 6);
    assert.equal(canvas.width, runtimeBox.width - 6);
  }
  report.checks.push('split canvases use the full width after a 6px left inset and share a 4px top inset with their history tracks');
  const traces = [];
  for (const [index, id] of ids.entries()) {
    const pane = panel.locator('[data-floe-split-pane="' + id + '"]');
    const session = pane.locator('[data-terminal-runtime-session]');
    await waitForTrace(session, trace => trace.sequence > 0 && !trace.semantic_error);
    await pane.locator('[data-floe-split-header]').click({ position: { x: 30, y: 15 } });
    const marker = path.join(tempDir, 'pane-' + index);
    await sendTerminalCommand(page, 'printf workspace-' + index + '; printf ok > ' + marker, session);
    await assert.doesNotReject(async () => {
      for (let retry = 0; retry < 100; retry++) {
        try { if ((await readFile(marker, 'utf8')) === 'ok') return; } catch { /* Wait for the PTY command. */ }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('Pane input did not reach its own PTY');
    });
    traces.push(await runtimeTrace(session));
  }
  assert.equal(traces.length, 4);
  report.checks.push('four real PTYs independently accept input and paint output');
  await panel.evaluate(root => { window.workspaceRuntimeNodes = [...root.querySelectorAll('[data-terminal-runtime-session]')]; });
  const divider = panel.getByRole('separator', { name: 'Resize panes' }).first();
  await divider.focus(); await page.keyboard.press(await divider.getAttribute("aria-orientation") === "vertical" ? "ArrowRight" : "ArrowDown");
  assert.equal(await divider.getAttribute('aria-valuenow'), '55');
  await page.keyboard.press('Enter');
  assert.equal(await divider.getAttribute('aria-valuenow'), '50');
  const first = panel.locator('[data-floe-split-pane="' + firstId + '"]');
  await expect(panel.getByRole('button', { name: 'Maximize pane', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Restore panes', exact: true })).toHaveCount(0);
  assert.equal(await panel.evaluate(root => window.workspaceRuntimeNodes.every(node => [...root.querySelectorAll('[data-terminal-runtime-session]')].includes(node))), true);
  report.checks.push('resizing preserves genuine runtime nodes and pane maximize is absent');
  const sourcePane = panel.locator('[data-floe-split-header="' + ids[0] + '"]');
  const targetPane = panel.locator('[data-floe-split-pane="' + ids[1] + '"]');
  const targetBounds = await targetPane.boundingBox();
  await sourcePane.dragTo(targetPane, { targetPosition: { x: targetBounds.width / 2, y: targetBounds.height - 5 } });
  assert.equal(await panel.evaluate(root => window.workspaceRuntimeNodes.every(node => [...root.querySelectorAll('[data-terminal-runtime-session]')].includes(node))), true);
  assert.equal(await panel.locator('[data-floe-split-pane]:visible').count(), 4);
  report.checks.push('pane edge docking retains runtime instances');

  await page.screenshot({ path: path.join(evidence, 'desktop-real.png') });
  const savedViewId = await panel.locator('[data-terminal-view-id][aria-pressed="true"]').getAttribute('data-terminal-view-id');
  await first.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel.locator('[data-terminal-session-id="' + firstId + '"]')).toHaveCount(0);
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(3);
  await expect(panel.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(0);
  await expect(panel.locator('[data-terminal-view-id="' + savedViewId + '"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('[data-testid="terminal-shared-geometry-status-notice"]')).toHaveCount(0);
  await page.screenshot({ path: path.join(evidence, 'collapsed-split.png') });
  await panel.locator('[data-floe-split-pane]:visible').first().getByRole('button', { name: 'Split pane', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Split right', exact: true }).click();
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(4);
  const replacementId = await panel.locator('[data-floe-split-pane]:visible').evaluateAll((nodes, previous) => nodes.map(node => node.getAttribute('data-floe-split-pane')).find(id => !previous.includes(id)), ids);
  assert.ok(replacementId);
  ids[ids.indexOf(firstId)] = replacementId;
  assert.equal(await panel.evaluate((root, closedId) => window.workspaceRuntimeNodes.filter(node => node.getAttribute('data-terminal-runtime-session') !== closedId).every(node => [...root.querySelectorAll('[data-terminal-runtime-session]')].includes(node)), firstId), true);
  await panel.locator('[data-terminal-session-id="' + ids[0] + '"]').click();
  await expect(panel.locator('[data-terminal-view-id="' + savedViewId + '"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(4);
  report.checks.push('closing a pane collapses only its split and keeps the other PTYs mounted');
  const touchEmulation = await context.newCDPSession(page);
  await touchEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(1);
  await page.getByRole('navigation', { name: 'Terminal panes' }).getByRole('button').first().click();
  await expectTerminalTopInset(panel.locator('[data-floe-split-pane]:visible'));
  await page.screenshot({ path: path.join(evidence, 'mobile-real.png') });
  await panel.getByTestId('terminal-workspace-layout').click();
  const mobileGallery = page.locator('[data-terminal-layout-gallery]');
  await expect(mobileGallery).toBeVisible();
  await expect.poll(async () => {
    const bounds = await mobileGallery.boundingBox();
    return Boolean(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y >= 0 && bounds.y + bounds.height <= 844);
  }).toBe(true);
  await expect(mobileGallery.locator('[data-terminal-layout-option]').first().locator('rect')).toHaveCount(4);
  await page.screenshot({ path: path.join(evidence, 'mobile-layout-gallery.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(panel.getByTestId('terminal-workspace-layout')).toBeFocused();

  await touchEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await page.setViewportSize({ width: 1440, height: 940 });
  await expect(panel.locator('[data-floe-split-pane]:visible')).toHaveCount(4);
  report.checks.push('mobile focus tabs preserve desktop layout');
  report.storageBeforeReload = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes('terminal_workspace'))));
  await page.reload();
  const restored = await selectSurface(page, 'panel');
  await restored.locator('[data-floe-split-pane]:visible').first().waitFor();
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(4);
  await expect.poll(() => restored.locator('.redeven-terminal-session-sidebar').evaluate(node => node.offsetWidth)).toBe(328);
  report.checks.push('layout and sidebar width survive page reload');
  const sessionsBeforeSplit = await restored.locator('[data-terminal-session-id]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-terminal-session-id')));
  const widestId = await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.sort((left, right) => right.clientWidth - left.clientWidth)[0].getAttribute('data-floe-split-pane'));
  await restored.locator('[data-floe-split-pane="' + widestId + '"]').getByRole('button', { name: 'Split pane', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Split right', exact: true }).click();
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(5);
  const splitIds = await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')));
  const freshId = splitIds.find(id => !sessionsBeforeSplit.includes(id));
  assert.ok(freshId, 'Explicit split must create a fresh session, even when an existing session is not placed');
  await restored.locator('[data-terminal-group-sessions="' + groupAId + '"] [data-terminal-session-id="' + freshId + '"]').waitFor();
  const freshRuntime = restored.locator('[data-terminal-runtime-session="' + freshId + '"]');
  await waitForTrace(freshRuntime, trace => trace.sequence > 0 && !trace.semantic_error);
  const splitMarker = path.join(tempDir, 'fresh-split');
  await sendTerminalCommand(page, 'printf ok > ' + splitMarker, freshRuntime);
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(5);
  for (let retry = 0; retry < 100; retry++) {
    try { if ((await readFile(splitMarker, 'utf8')) === 'ok') break; } catch { /* Wait for the PTY command. */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(await readFile(splitMarker, 'utf8'), 'ok');
  report.checks.push('explicit split creates a fresh same-group PTY without reusing hidden sessions');
  const sessionsBeforeView = await restored.locator('[data-terminal-session-id]').count();
  await restored.getByRole('button', { name: 'New view', exact: true }).click();
  await page.getByRole('button', { name: 'Single pane', exact: true }).click();
  await expect(restored.locator('[data-terminal-view-id]')).toHaveCount(2);
  await expect(restored.locator('[data-terminal-session-id]')).toHaveCount(sessionsBeforeView);
  await expect(restored.locator('[data-terminal-runtime-session]:visible')).toHaveCount(0);
  const secondViewId = await restored.locator('[data-terminal-view-id][aria-pressed="true"]').getAttribute('data-terminal-view-id');
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(1);
  await expect(restored.getByTestId('terminal-workspace-layout')).toBeDisabled();
  await restored.locator('[data-terminal-vacant-slot]:visible').getByRole('button', { name: 'New session', exact: true }).click();
  await expect(restored.locator('[data-terminal-session-id]')).toHaveCount(sessionsBeforeView + 1);
  await restored.locator('[data-floe-split-pane]:visible').first().getByRole('button', { name: 'Split pane', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Split right', exact: true }).click();
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(2);
  const membersBeforeRows = await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')).sort());
  const sessionCountBeforeRows = await restored.locator('[data-terminal-session-id]').count();
  await restored.getByTestId('terminal-workspace-layout').click();
  await expect(page.locator('[data-terminal-layout-option]')).toHaveCount(6);
  assert.equal(await page.locator('[data-terminal-layout-option]').evaluateAll(nodes => nodes.every(node => node.textContent === '')), true);
  await page.locator('[data-terminal-layout-option="rows-2"]').click();
  await expect(restored.getByRole('status', { name: 'Saving views', exact: true })).toHaveCount(0);
  assert.deepEqual(await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')).sort()), membersBeforeRows);
  await expect(restored.locator('[data-terminal-session-id]')).toHaveCount(sessionCountBeforeRows);
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(2);
  const secondViewSessions = await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')));
  assert.ok(secondViewSessions.every(id => !splitIds.includes(id)), 'Explicit vacancy and split actions must create independent sessions');
  await restored.getByRole('button', { name: 'Actions for View 2', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Rename view', exact: true }).click();
  const renameInput = page.getByRole('textbox', { name: 'View name', exact: true });
  await expect(renameInput).toBeFocused();
  assert.deepEqual(await renameInput.evaluate(node => [node.selectionStart, node.selectionEnd]), [0, 'View 2'.length]);
  await page.keyboard.type('Logs');
  await expect(renameInput).toHaveValue('Logs');
  await expect.poll(() => page.getByRole('dialog', { name: 'Rename view', exact: true }).evaluate(node => window.getComputedStyle(node).opacity)).toBe('1');
  await expect(page.getByRole('menuitem', { name: 'Rename view', exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(evidence, 'rename-focused.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Rename view', exact: true })).toBeHidden();
  await expect(restored.locator('[data-terminal-view-id="' + secondViewId + '"]')).toHaveText(/Logs/);
  const activeGeometryBeforeOtherLayout = await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => [node.style.left, node.style.top, node.style.width, node.style.height]));
  const inactiveLayoutTrigger = restored.locator('[data-terminal-view-layout="' + savedViewId + '"]');
  await inactiveLayoutTrigger.focus();
  await inactiveLayoutTrigger.click();
  assert.ok(await page.locator('[data-terminal-layout-option]').count() >= 6);
  await page.screenshot({ path: path.join(evidence, 'view-layout-gallery.png'), animations: 'disabled' });
  await page.locator('[data-terminal-layout-option="main-right"]').click();
  await expect(restored.locator('[data-terminal-view-id="' + secondViewId + '"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(2);
  assert.deepEqual(await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => [node.style.left, node.style.top, node.style.width, node.style.height])), activeGeometryBeforeOtherLayout);
  report.checks.push('view-row graphical picker adjusts only its target without activating it or changing the visible PTYs');
  await restored.locator('[data-terminal-view-id="' + savedViewId + '"]').click();
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(5);
  assert.deepEqual(await restored.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')).sort()), [...splitIds].sort());
  report.checks.push('layout choices preserve both view memberships and rename opens ready for keyboard replacement');
  await expect(restored.getByRole('status', { name: 'Saving views', exact: true })).toHaveCount(0);
  await expect(restored.locator('[data-terminal-view-count], .terminal-view-pane-count')).toHaveCount(0);
  await page.screenshot({ path: path.join(evidence, 'desktop-views.png') });
  // A separate browser context has no local storage; the view catalog must come from the backend.
  const otherContext = await browser.newContext({ viewport: { width: 1440, height: 940 } });
  const other = await openEnvPage(otherContext, entryURL);
  await unlock(other.page, other.problems);
  const otherPanel = await selectSurface(other.page, 'panel');
  await expect(otherPanel.locator('[data-terminal-view-id]')).toHaveCount(2);
  await otherPanel.locator('[data-terminal-view-id="' + secondViewId + '"]').click();
  await expect(otherPanel.locator('[data-floe-split-pane]:visible')).toHaveCount(2);
  // Transfer by native avatar drag, then click the moved session in another browser.
  const movingId = splitIds[0];
  await otherPanel.locator('[data-terminal-session-drag-handle="' + movingId + '"]').dragTo(otherPanel.locator('[data-floe-split-pane]:visible').first(), { targetPosition: { x: 5, y: 70 } });
  await expect(otherPanel.locator('[data-floe-split-pane]:visible')).toHaveCount(3);
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(5);
  await expect(restored.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(1);
  const sessionCountBeforeRemoval = await restored.locator('[data-terminal-session-id]').count();
  const removePane = restored.getByRole('button', { name: 'Remove from view', exact: true });
  await removePane.focus();
  await page.keyboard.press('Enter');
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(4);
  await expect(restored.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(0);
  await expect(restored.locator('[data-terminal-session-id]')).toHaveCount(sessionCountBeforeRemoval);
  report.checks.push('removing an empty pane by keyboard collapses its split without closing a session');
  await restored.locator('[data-terminal-session-id="' + movingId + '"]').click();
  await expect(restored.locator('[data-terminal-view-id="' + secondViewId + '"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(restored.locator('[data-floe-split-pane]:visible')).toHaveCount(3);
  const closingIds = await otherPanel.locator('[data-floe-split-pane]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-floe-split-pane')));
  for (const id of closingIds) {
    await otherPanel.locator('[data-terminal-session-row="' + id + '"]').hover();
    const closeRow = otherPanel.locator('[data-terminal-session-close="' + id + '"]');
    await expect(closeRow).toHaveCSS('opacity', '1');
    await closeRow.click();
    await expect(otherPanel.locator('[data-terminal-session-id="' + id + '"]')).toHaveCount(0);
  }
  await expect(otherPanel.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(1);
  await expect(restored.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(1);
  await expect(otherPanel.locator('[data-terminal-view-id="' + secondViewId + '"]')).toHaveAttribute('aria-pressed', 'true');
  await other.page.reload();
  const emptyRestored = await selectSurface(other.page, 'panel');
  await expect(emptyRestored.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(1);
  await emptyRestored.locator('[data-terminal-vacant-slot]:visible').first().getByRole('button', { name: 'New session', exact: true }).click();
  await expect(emptyRestored.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(0);
  await expect(restored.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(0);
  report.checks.push('sidebar close collapses the view across browsers and reload; its final empty state can start a session');
  const closingPane = emptyRestored.locator('[data-floe-split-pane]:visible');
  const closingSessionId = await closingPane.getAttribute('data-floe-split-pane');
  await closingPane.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(emptyRestored.locator(`[data-terminal-session-id="${closingSessionId}"]`)).toHaveCount(0);
  const vacancy = emptyRestored.locator('[data-terminal-vacant-slot]:visible');
  const picker = vacancy.getByRole('button', { name: 'Choose a group for the new session', exact: true });
  await expect(picker).toBeVisible();
  await expect(picker).toBeEnabled();
  const beforeGroupChoice = await emptyRestored.locator('[data-terminal-session-id]').count();
  await picker.press('ArrowDown');
  const groupChoice = other.page.getByRole('menuitem', { name: 'Workspace B', exact: true });
  await expect(groupChoice).toBeVisible();
  await other.page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  await expect(emptyRestored.locator('[data-terminal-session-id]')).toHaveCount(beforeGroupChoice);
  await picker.click();
  await expect(groupChoice).toBeVisible();
  await other.page.screenshot({ path: path.join(evidence, 'vacant-pane-groups.png'), animations: 'disabled' });
  await groupChoice.click();
  await expect(vacancy).toHaveCount(0);
  await expect(emptyRestored.locator('[data-terminal-session-id]')).toHaveCount(beforeGroupChoice + 1);
  const chosenPane = emptyRestored.locator('[data-floe-split-pane]:visible');
  const chosenId = await chosenPane.getAttribute('data-floe-split-pane');
  await expect(emptyRestored.locator('[data-terminal-group-sessions="' + groupBId + '"] [data-terminal-session-id="' + chosenId + '"]')).toHaveCount(1);
  await expect(restored.locator('[data-floe-split-pane="' + chosenId + '"]:visible')).toHaveCount(1);
  const chosenRuntime = chosenPane.locator('[data-terminal-runtime-session]');
  await waitForTrace(chosenRuntime, trace => trace.sequence > 0 && !trace.semantic_error);
  const groupMarker = path.join(tempDir, 'selected-group-cwd');
  await sendTerminalCommand(other.page, 'pwd > ' + groupMarker, chosenRuntime);
  await expect.poll(() => readFile(groupMarker, 'utf8').catch(() => '')).toBe(groupBDirectory + '\n');
  report.checks.push('vacant pane group selection starts exactly one PTY in the chosen group directory and both browsers retain the view');
  const sessionCountBeforeDelete = await emptyRestored.locator('[data-terminal-session-id]').count();
  await emptyRestored.getByRole('button', { name: 'Actions for Logs', exact: true }).click();
  await other.page.getByRole('menuitem', { name: 'Delete view', exact: true }).click();
  await expect(emptyRestored.locator('[data-terminal-view-id]')).toHaveCount(1);
  await expect(restored.locator('[data-terminal-view-id]')).toHaveCount(1);
  await expect(emptyRestored.locator('[data-terminal-session-id]')).toHaveCount(sessionCountBeforeDelete);
  for (const key of ['page', 'console', 'requests', 'responses']) assert.deepEqual(other.problems[key], [], 'second browser ' + key);
  await otherContext.close();
  report.checks.push('independent views persist, cross-view dragging moves unique membership, clicks follow ownership and deletion preserves sessions');
  for (const key of ['page', 'console', 'requests', 'responses']) assert.deepEqual(problems[key], [], key);
  report.status = 'passed';
  console.log(JSON.stringify(report));
} catch (error) {
  report.storageAfterReload = await page?.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.includes('terminal_workspace'))));
  report.status = 'failed';
  report.error = String(error.stack ?? error);
  await page?.screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => {});
  throw error;
}
finally {
  releasePermissions?.();
  await writeFile(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  await browser?.close(); if (runtime) await stopRuntime(runtime);
  await rm(tempDir, { recursive: true, force: true });
}
