import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect } from 'playwright/test';
import { openEnvPage, readTLSServerSPKIHash, selectSurface, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.REDEVEN_TERMINAL_SMOKE_ROOT || os.tmpdir(), 'names-'));
const stateRoot = process.env.REDEVEN_TERMINAL_TEST_STATE_ROOT || path.join(root, 'state');
assert(Buffer.byteLength(path.join(stateRoot, 'local-environment/runtime/control.sock')) <= 100, 'Supply a short isolated state root');
const project = path.join(root, 'home', 'services');
await mkdir(project, {recursive: true});
const report = {commit: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(), root, stateRoot, ports: [], releasedPorts: [], checks: []};
let runtime, browser, page, panel;
const start = async certificate => {
  runtime = await startRuntime(root, {stateRoot, restartCertificate: certificate, binary: process.env.REDEVEN_TERMINAL_TEST_BINARY});
  const url = runtime.startup.local_ui_url;
  report.ports.push(Number(new URL(url).port));
  const hash = await readTLSServerSPKIHash(url, runtime.authorityCertificatePath);
  browser = await chromium.launch({args: [`--ignore-certificate-errors-spki-list=${hash}`]});
  ({page} = await openEnvPage(await browser.newContext({viewport: {width: 1440, height: 960}}), new URL('_redeven_proxy/env/', url).href));
  panel = await selectSurface(page, 'panel');
};
const stop = async () => {
  await browser?.close(); browser = null;
  if (!runtime) return;
  await stopRuntime(runtime);
  assert(runtime.state.exited);
  const port = report.ports.at(-1);
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once('error', reject).listen(port, '127.0.0.1', resolve));
  await new Promise(resolve => probe.close(resolve));
  report.releasedPorts.push(port); runtime = null;
};
const dialog = () => page.getByRole('dialog');
const choose = async program => {
  await dialog().getByRole('combobox').click();
  await page.getByRole('option', {name: program, exact: true}).click();
};
const add = async program => {
  await panel.getByTestId('terminal-sidebar-add-group').click();
  await dialog().getByTestId('terminal-group-path-input').fill(project);
  await choose(program);
};
const header = id => panel.locator(`[data-terminal-group-header="${id}"]`);
const action = async (id, name) => {
  await header(id).getByTestId(`terminal-group-actions-${id}`).click();
  await page.getByRole('menuitem', {name, exact: true}).click();
};
try {
  await start();
  const ids = {};
  for (const [name, glyph] of [['Pi', 'pi'], ['OpenCode', 'opencode']]) {
    await add(name);
    await expect(dialog().getByRole('textbox').first()).toHaveValue('services');
    await dialog().getByRole('button', {name: 'Confirm'}).click();
    const row = panel.locator('[data-terminal-group-header][data-terminal-group-draggable="true"]').filter({has: page.locator(`[data-terminal-agent-glyph="${glyph}"]`)});
    await expect(row.getByText('services', {exact: true})).toBeVisible();
    ids[name] = await row.getAttribute('data-terminal-group-header');
  }
  assert.notEqual(ids.Pi, ids.OpenCode);
  report.groupIds = ids;
  for (const [name, id] of Object.entries(ids)) await expect(header(id).getByText(name, {exact: true})).toBeVisible();
  await add('OpenCode');
  await expect(dialog().getByRole('textbox').first()).toHaveValue('services 2');
  await dialog().getByRole('button', {name: 'Cancel'}).click();
  await action(ids.OpenCode, 'Edit group');
  await choose('Pi');
  await expect(dialog().getByRole('button', {name: 'Confirm'})).toBeDisabled();
  await expect(dialog().getByRole('textbox').first()).toHaveAttribute('aria-invalid', 'true');
  await dialog().getByRole('button', {name: 'Cancel'}).click();
  report.checks.push('Directory-based names, scoped numbering, launcher-edit conflict, distinct IDs and sidebar program labels');
  await panel.getByRole('button', {name: 'New view', exact: true}).click();
  await page.getByRole('button', {name: 'Single pane', exact: true}).click();
  await panel.getByRole('button', {name: 'Choose a group for the new session'}).click();
  for (const program of Object.keys(ids)) await expect(page.getByRole('menuitem', {name: `services · ${program}`, exact: true})).toBeVisible();
  await page.getByRole('menuitem', {name: 'Default', exact: true}).click();
  const source = panel.locator('[data-terminal-group-sessions="default"] button[data-terminal-session-id^="session-"]').last();
  await expect(source).toBeVisible();
  const session = await source.getAttribute('data-terminal-session-id');
  await source.click({button: 'right'});
  await page.getByRole('menuitem', {name: 'Move to group', exact: true}).hover();
  for (const program of Object.keys(ids)) await expect(page.getByRole('menuitem', {name: `services · ${program}`, exact: true})).toBeVisible();
  await page.getByRole('menuitem', {name: 'services · OpenCode', exact: true}).click();
  await expect(panel.locator(`[data-terminal-group-sessions="${ids.OpenCode}"] [data-terminal-session-id="${session}"]`)).toBeVisible();
  await action(ids.OpenCode, 'Delete group');
  await expect(dialog()).toContainText('services · OpenCode');
  await dialog().getByRole('button', {name: 'Cancel'}).click();
  report.checks.push('Vacancy and move menus distinguish both programs; the same live shell moves by ID; delete confirmation identifies its target');
  await page.screenshot({path: path.join(root, 'groups.png')});
  const certificate = runtime.authorityCertificatePath;
  await stop(); await start(certificate);
  for (const [name, id] of Object.entries(ids)) {
    await expect(header(id).getByText(name, {exact: true})).toBeVisible();
    await action(id, 'Edit group');
    await expect(dialog().getByRole('textbox').first()).toHaveValue('services');
    await expect(dialog().getByRole('combobox')).toHaveText(name);
    await expect(dialog().getByTestId('terminal-group-path-input')).toHaveValue(project);
    await dialog().getByRole('button', {name: 'Cancel'}).click();
  }
  await action(ids.Pi, 'Delete group');
  await dialog().getByRole('button', {name: 'Delete group and close sessions'}).click();
  await expect(header(ids.Pi)).toHaveCount(0);
  await expect(header(ids.OpenCode).getByText('services', {exact: true})).toBeVisible();
  await expect(header(ids.OpenCode).getByText('OpenCode', {exact: true})).toHaveCount(0);
  report.checks.push('Cold restart preserves group IDs, canonical names, programs and directories; deleting one leaves the other with an unqualified name');
  report.status = 'passed';
} catch (error) {
  report.error = String(error.stack ?? error);
  await page?.screenshot({path: path.join(root, 'failure.png')}).catch(() => {});
  throw error;
} finally {
  try { await stop(); } finally { await writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2)); }
}
