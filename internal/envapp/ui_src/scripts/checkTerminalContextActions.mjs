import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { activateSession, createSession, openEnvPage, readTLSServerSPKIHash, selectSurface, sendTerminalCommand, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.REDEVEN_TERMINAL_SMOKE_ROOT || os.tmpdir(), 'tcm-'));
const report = { root, commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), checks: [] };
let runtime, browser, page;
try {
  runtime = await startRuntime(root);
  report.port = Number(new URL(runtime.startup.local_ui_url).port);
  const hash = await readTLSServerSPKIHash(runtime.startup.local_ui_url, runtime.authorityCertificatePath);
  browser = await chromium.launch({ headless: true, args: ['--disable-breakpad', '--disable-crash-reporter', `--ignore-certificate-errors-spki-list=${hash}`] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const opened = await openEnvPage(context, new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).href);
  page = opened.page;
  const panel = await selectSurface(page, 'panel');
  await createSession(page, panel);
  const menuItem = name => page.getByRole('menuitem', { name, exact: true });
  const activeView = panel.locator('[data-terminal-view-id][aria-pressed=true]');
  const newView = panel.getByRole('button', { name: 'New view', exact: true });
  await newView.click();
  const firstId = await activeView.getAttribute('data-terminal-view-id');
  const firstView = panel.locator(`[data-terminal-view-id="${firstId}"]`);
  await newView.click();
  await expect(firstView).toHaveAttribute('aria-pressed', 'false');
  const sessions = panel.locator('[data-terminal-session-id]');
  const count = await sessions.count();
  const more = firstView.locator('..').locator('[data-floe-dropdown-trigger]');
  await more.click();
  const viewActions = await page.getByRole('menuitem').allTextContents();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(page.locator('[role="menu"][data-floe-dropdown]')).toHaveCount(0);
  await firstView.click({ button: 'right' });
  for (const label of viewActions) await expect(menuItem(label.trim())).toBeVisible();
  await expect(menuItem('Ask Flower')).toBeVisible();
  await menuItem('Rename view').click();
  const nameInput = page.getByRole('textbox', { name: 'View name', exact: true });
  await expect(nameInput).toBeFocused();
  assert(await nameInput.evaluate(input => input.selectionStart === 0 && input.selectionEnd === input.value.length));
  await page.keyboard.type('Context target');
  await expect(nameInput).toHaveValue('Context target');
  await page.keyboard.press('Enter');
  await expect(firstView).toHaveText('Context target');
  await expect(firstView).toHaveAttribute('aria-pressed', 'false');
  await firstView.click({ button: 'right' });
  await menuItem('Delete view').click();
  await expect(firstView).toHaveCount(0);
  await expect(sessions).toHaveCount(count);
  report.checks.push('More and context menus share view actions; inactive rename and delete preserve selection and PTYs');

  const panes = panel.locator('[data-floe-split-pane]:visible');
  const source = await panes.getAttribute('data-floe-split-pane');
  const row = panel.locator(`[data-terminal-session-id="${source}"]`);
  await row.click({ button: 'right' });
  await expect(menuItem('Move to group')).toHaveCount(0);
  await page.keyboard.press('Escape');
  for (const name of ['Project A', 'Project B']) {
    await panel.getByTestId('terminal-sidebar-add-group').click();
    const dialog = page.getByRole('dialog', { name: 'New group', exact: true });
    await dialog.getByRole('textbox').first().fill(name);
    await dialog.getByTestId('terminal-group-path-input').fill(root);
    await dialog.getByRole('button', { name: 'Confirm' }).click();
    await expect(dialog).toBeHidden();
  }
  await row.click({ button: 'right' });
  const move = menuItem('Move to group');
  await expect(menuItem('Project A')).toHaveCount(0);
  await move.focus();
  await page.keyboard.press('ArrowRight');
  await expect(menuItem('Project A')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(move).toBeFocused();
  await expect(menuItem('Project B')).toHaveCount(0);
  await move.hover();
  const groupMenu = page.getByRole('menu', { name: 'Move to group', exact: true });
  await expect(groupMenu.getByRole('menuitem')).toHaveText(['Project A', 'Project B']);
  await page.screenshot({ path: path.join(root, 'move.png') });
  await menuItem('Project A').click();
  const groupId = await panel.locator('[data-terminal-group-header]').filter({ hasText: 'Project A' }).getAttribute('data-terminal-group-header');
  await expect(panel.locator(`[data-terminal-group-sessions="${groupId}"] [data-terminal-session-id="${source}"]`)).toBeVisible();
  await expect(sessions).toHaveCount(count);
  report.checks.push('Move lists only other groups, supports hover and keyboard, moves the same session');

  const sourcePane = panel.locator(`[data-floe-split-pane="${source}"]`);
  for (const [index, direction] of ['right', 'above', 'left', 'below'].entries()) {
    const ids = await panes.evaluateAll(nodes => nodes.map(node => node.dataset.floeSplitPane));
    const surface = sourcePane.locator('.redeven-terminal-surface');
    const bounds = await surface.boundingBox();
    await surface.click({ button: 'right', position: { x: bounds.width - 14, y: bounds.height - 15 } });
    await expect(menuItem('Ask Flower')).toBeVisible();
    const split = menuItem('Split pane');
    await expect(menuItem('Split right')).toHaveCount(0);
    await split.hover();
    const sub = page.getByRole('menu', { name: 'Split pane', exact: true });
    await expect(sub.getByRole('menuitem')).toHaveText(['Split left', 'Split right', 'Split above', 'Split below']);
    const box = await sub.boundingBox();
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1440 && box.y + box.height <= 900);
    if (!index) await page.screenshot({ path: path.join(root, 'split.png') });
    await menuItem('Split ' + direction).click();
    await expect(panes).toHaveCount(ids.length + 1);
    const fresh = await panes.evaluateAll((nodes, previous) => nodes.map(node => node.dataset.floeSplitPane).find(id => !previous.includes(id)), ids);
    const freshBox = await panel.locator(`[data-floe-split-pane="${fresh}"]`).boundingBox();
    const originalBox = await sourcePane.boundingBox();
    if (direction === 'right' || direction === 'left') {
      assert.equal(freshBox.y, originalBox.y);
      assert.equal(freshBox.x > originalBox.x, direction === 'right');
    } else {
      assert.equal(freshBox.x, originalBox.x);
      assert.equal(freshBox.y > originalBox.y, direction === 'below');
    }
    await expect(panel.locator(`[data-terminal-group-sessions="${groupId}"] [data-terminal-session-id="${fresh}"]`)).toHaveCount(1);
  }
  report.checks.push('All four content-menu directions split the clicked pane into a fresh same-group PTY; edge menus remain visible');
  const targetView = await activeView.getAttribute('data-terminal-view-id');
  const marker = path.join(root, 'detached-shell');
  const shell = await activateSession(panel, source);
  await sendTerminalCommand(page, 'detach_proof=$$', shell);
  await sourcePane.locator('.redeven-terminal-surface').click({ button: 'right' });
  const detach = menuItem('Remove from view');
  await detach.click();
  await expect(panes).toHaveCount(5);
  await expect(panel.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(1);
  await expect(panel.locator(`[data-terminal-group-sessions="${groupId}"] [data-terminal-session-id="${source}"]`)).toBeVisible();
  const detached = await activateSession(panel, source);
  await expect(activeView).toHaveCount(0);
  await sendTerminalCommand(page, `test "$detach_proof" = "$$" && printf alive > '${marker.replaceAll("'", "'\\''")}'`, detached);
  await expect.poll(() => readFile(marker, 'utf8').catch(() => '')).toBe('alive');
  await row.click({ button: 'right' });
  await expect(detach).toHaveCount(0);
  await page.keyboard.press('Escape');
  await panel.locator(`[data-terminal-view-id="${targetView}"]`).click();
  const otherId = await panes.filter({ has: page.locator('.redeven-terminal-surface') }).first().getAttribute('data-floe-split-pane');
  await panel.locator(`[data-terminal-session-id="${otherId}"]`).click({ button: 'right' });
  await detach.focus();
  await page.keyboard.press('Enter');
  await expect(panel.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(2);
  await expect(panel.getByRole('status', {name: 'Saving views'})).toHaveCount(0);
  await page.reload();
  const restored = await selectSurface(page, 'panel');
  await restored.locator(`[data-terminal-view-id="${targetView}"]`).click();
  await expect(restored.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(2);
  await expect(restored.locator(`[data-terminal-session-id="${source}"]`)).toBeVisible();
  report.checks.push('Pane and keyboard row detach preserve the original shell process, group, split geometry and persisted vacancies');
  assert.deepEqual(opened.problems.page, []);
  report.status = 'passed';
} catch (error) {
  report.error = String(error.stack ?? error);
  await page?.screenshot({ path: path.join(root, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  if (runtime) {
    await stopRuntime(runtime);
    assert(runtime.state.exited);
    const probe = createServer();
    await new Promise((resolve, reject) => probe.once('error', reject).listen(report.port, '127.0.0.1', resolve));
    await new Promise(resolve => probe.close(resolve));
    report.portReleased = true;
  }
  await writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2));
  console.log(path.join(root, 'report.json'));
}
