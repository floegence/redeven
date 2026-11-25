import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect } from 'playwright/test';
import { PNG } from 'pngjs';
import { activateSession, canvasEvidence, openEnvPage, readTLSServerSPKIHash, selectSurface, sendTerminalCommand, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.REDEVEN_TERMINAL_SMOKE_ROOT || os.tmpdir(), 'placement-'));
const home = path.join(root, 'home');
const project = path.join(home, 'project');
await mkdir(project, { recursive: true });
Object.assign(process.env, { HOME: home, PI_CODING_AGENT_DIR: path.join(home, '.pi'), CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'), PI_OFFLINE: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
Object.assign(process.env, {
  XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.data'),
  XDG_STATE_HOME: path.join(home, '.state'), XDG_CACHE_HOME: path.join(home, '.cache'),
  OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1',
  PI_CODING_AGENT_SESSION_DIR: path.join(root, 'saved-sessions'),
});
await mkdir(process.env.CODEX_HOME, {recursive: true});
const openCodeConfig = path.join(project, '.opencode/plugins/route-acceptance');
await mkdir(openCodeConfig, {recursive: true});
const routeDriver = path.join(openCodeConfig, 'route-driver.mjs');
await writeFile(path.join(openCodeConfig, 'package.json'), JSON.stringify({name: 'route-acceptance', type: 'module', version: '1.0.0', exports: {'./tui': './route-driver.mjs'}}));
await writeFile(routeDriver, `import {readFile} from 'node:fs/promises';
export default { id: 'acceptance.route', setup(api) {
  let previous;
  const timer = setInterval(async () => {
    try {
      const command = await readFile(${JSON.stringify(path.join(root, 'route'))}, 'utf8');
      if (command === previous) return;
      previous = command;
      if (command === 'home') return api.ui.router.navigate({type: 'home'});
      const result = await api.client.session.create({title: command});
      api.ui.router.navigate({type: 'session', sessionID: result.id});
    } catch {}
  }, 100);
  return () => clearInterval(timer);
}}`);
await writeFile(path.join(process.env.CODEX_HOME, 'auth.json'), JSON.stringify({OPENAI_API_KEY: 'sk-local-acceptance'}));
await writeFile(path.join(process.env.CODEX_HOME, 'config.toml'), `openai_base_url="http://127.0.0.1:1/v1"\n[features]\ndaemon_auto_start=false\n[projects.${JSON.stringify(project)}]\ntrust_level="trusted"\n`);
const report = { root, commit: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(), checks: [], releasedPorts: [] };
let runtime, browser, page, panel;
const start = async certificate => {
  runtime = await startRuntime(root, {restartCertificate: certificate, stateRoot: process.env.REDEVEN_TERMINAL_TEST_STATE_ROOT});
  const url = runtime.startup.local_ui_url;
  const hash = await readTLSServerSPKIHash(url, runtime.authorityCertificatePath);
  browser = await chromium.launch({args: [`--ignore-certificate-errors-spki-list=${hash}`]});
  ({page} = await openEnvPage(await browser.newContext({viewport: {width: 1440, height: 960}}), new URL('_redeven_proxy/env/', url).href));
  panel = await selectSurface(page, 'panel');
};
const stop = async () => {
  await browser?.close(); browser = null;
  if (!runtime) return;
  const port = Number(new URL(runtime.startup.local_ui_url).port);
  await stopRuntime(runtime);
  assert(runtime.state.exited);
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once('error', reject).listen(port, '127.0.0.1', resolve));
  await new Promise(resolve => probe.close(resolve));
  report.releasedPorts.push(port); runtime = null;
};
const names = new Map();
const measureIcon = async (glyph, label) => {
  const { data, width, height } = PNG.sync.read(await glyph.screenshot({animations: 'disabled', scale: 'css'}));
  let left = width, right = -1, top = height, bottom = -1;
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const offset = 4 * (row * width + col);
    if ([0, 1, 2].every(channel => Math.abs(data[offset + channel] - data[channel]) < 40)) continue;
    left = Math.min(left, col); right = Math.max(right, col);
    top = Math.min(top, row); bottom = Math.max(bottom, row);
  }
  const ink = [right - left + 1, bottom - top + 1];
  const box = await glyph.boundingBox();
  const slot = [box.width, box.height];
  (report.icons ??= {})[label] = {slot, ink};
  assert.deepEqual(slot, [16, 16], label);
  assert(Math.max(...ink) >= 12 && Math.max(...ink) <= 14 && Math.min(...ink) >= 8, `${label}: visible mark ${ink.join('x')}`);
  return ink;
};
try {
  await start();
  for (const [program, identity] of [['Shell', ''], ['Pi', 'pi'], ['Codex', 'codex'], ['Claude Code', 'claude'], ['OpenCode', 'opencode']]) {
    await panel.getByTestId('terminal-sidebar-add-group').click();
    const editor = page.getByRole('dialog', {name: 'New group'});
    await editor.getByTestId('terminal-group-path-input').fill(project);
    if (identity) {
      await editor.getByRole('combobox').click();
      if (identity === 'opencode') await page.screenshot({path: path.join(root, 'new-group-programs.png')});
      await page.getByRole('option', {name: program, exact: true}).click();
      if (identity === 'opencode') await expect(editor.getByRole('checkbox')).toBeChecked();
    }
    const name = path.basename(project);
    await expect(editor.getByRole('textbox').first()).toHaveValue(name);
    await editor.getByRole('button', {name: 'Confirm'}).click();
    const matches = panel.locator('[data-terminal-group-header][data-terminal-group-draggable="true"]').filter({has: page.getByText(name, {exact: true})});
    const header = identity ? matches.filter({has: page.locator(`[data-terminal-agent-glyph="${identity}"]`)}) : matches;
    await expect(header.getByRole('button', {name: /^New /u})).toBeEnabled();
    const group = await header.getAttribute('data-terminal-group-header');
    names.set(group, name);
    const row = panel.locator(`[data-terminal-group-sessions="${group}"] button[data-terminal-session-id^="session-"]`);
    await expect(row).toHaveCount(0);
    await header.getByRole('button', {name: /^New /u}).click();
    await expect(row).toHaveCount(1);
    const session = await row.getAttribute('data-terminal-session-id');
    const terminal = await activateSession(panel, session);
    if (identity) {
      const avatar = panel.locator(`[data-terminal-session-row="${session}"] [data-terminal-agent-identity]`);
      await expect(avatar).toHaveAttribute('data-terminal-agent-identity', identity);
      await expect(avatar).toHaveCSS('border-top-width', '0px');
      await expect(avatar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const groupInk = await measureIcon(header.locator('[data-terminal-agent-glyph]'), `${identity}/group`);
      const rowInk = await measureIcon(avatar.locator('[data-terminal-agent-glyph]'), `${identity}/session`);
      assert(rowInk.every((size, index) => Math.abs(size - groupInk[index]) <= 1));
      await expect(panel.locator(`[data-floe-split-pane="${session}"] [data-floe-split-header] [data-terminal-agent-glyph="${identity}"]`)).toBeVisible();
      if (identity === 'opencode') {
        const canvas = terminal.locator('canvas');
        await expect.poll(async () => (await canvasEvidence(canvas)).color_count, {timeout: 20_000}).toBeGreaterThan(12);
        const title = panel.locator(`[data-terminal-session-title="${session}"]`);
        const stable = await title.innerText();
        await writeFile(path.join(root, 'route'), 'OpenCode route acceptance');
        await expect(title).toContainText('OpenCode route acceptance', {timeout: 20_000});
        await expect(panel.locator(`[data-floe-split-header="${session}"]`)).toContainText('OpenCode route acceptance');
        await writeFile(path.join(root, 'route'), 'home');
        await expect(title).toHaveText(stable);
        report.checks.push('OpenCode native session route updates the row and pane header, returning home restores the terminal name');
        await page.screenshot({path: path.join(root, 'opencode-session.png')});
      }
    } else {
      await sendTerminalCommand(page, `pwd > '${root}/cwd'`, terminal);
      await expect.poll(() => readFile(path.join(root, 'cwd'), 'utf8').catch(() => '')).toBe(project + '\n');
      const resumedID = '01a1f37f-76d5-77d7-83bb-3d954ec0d2ba';
      const fixture = process.env.PI_CODING_AGENT_SESSION_DIR;
      await mkdir(fixture, {recursive: true});
      const timestamp = new Date().toISOString();
      const entries = [
        {type: 'session', version: 3, id: resumedID, cwd: project, timestamp},
        {type: 'message', id: '00000001', parentId: null, timestamp, message: {role: 'user', content: 'Saved conversation', timestamp: Date.now()}},
        {type: 'session_info', id: '00000002', parentId: '00000001', timestamp, name: 'Shell Pi acceptance'},
      ];
      await writeFile(path.join(fixture, `saved_${resumedID}.jsonl`), entries.map(entry => JSON.stringify(entry)).join('\n') + '\n');
      const title = panel.locator(`[data-terminal-session-row="${session}"] [data-terminal-session-title]`);
      const paneHeader = panel.locator(`[data-floe-split-header="${session}"]`);
      const resume = `pi --session ${resumedID}`;
      await sendTerminalCommand(page, resume, terminal);
      await expect(title).toHaveText(`π - Shell Pi acceptance - ${path.basename(project)}`, {timeout: 25_000});
      await expect(paneHeader).toContainText('Shell Pi acceptance');
      await sendTerminalCommand(page, '/name Saved Pi title', terminal);
      await expect(title).toHaveText(`π - Saved Pi title - ${path.basename(project)}`);
      await expect(paneHeader).toContainText('Saved Pi title');
      await sendTerminalCommand(page, '/quit', terminal);
      await expect(title).not.toContainText('Saved Pi title');
      await expect(paneHeader).not.toContainText('Saved Pi title');
      await sendTerminalCommand(page, resume, terminal);
      await expect(title).toHaveText(`π - Saved Pi title - ${path.basename(project)}`, {timeout: 25_000});
      await expect(paneHeader).toContainText('Saved Pi title');
      await sendTerminalCommand(page, '/quit', terminal);
      await expect(title).not.toContainText('Saved Pi title');
      report.checks.push('Shell Pi follows native rename, exit, and exact-ID resume in the same PTY');
    }
    report.checks.push(`${program}: accepted automatic name, distinct group and session, rendered live terminal`);
  }
  for (const mode of ['light', 'dark']) {
    await page.emulateMedia({colorScheme: mode});
    await expect.poll(() => page.locator('html').evaluate(element => element.classList.contains('dark'))).toBe(mode === 'dark');
    for (const identity of ['pi', 'codex', 'claude', 'opencode']) {
      await measureIcon(panel.locator(`[data-terminal-group-drag-handle] [data-terminal-agent-glyph="${identity}"]`), `${mode}/${identity}/group`);
      await measureIcon(panel.locator(`[data-terminal-agent-identity="${identity}"] [data-terminal-agent-glyph]`), `${mode}/${identity}/session`);
    }
    await panel.locator('.redeven-terminal-session-sidebar').screenshot({path: path.join(root, `sidebar-${mode}.png`)});
    await page.screenshot({path: path.join(root, `${mode}.png`)});
  }
  await panel.getByRole('button', {name: 'New view', exact: true}).click();
  await page.getByRole('button', {name: 'Single pane', exact: true}).click();
  const view = panel.locator('[data-terminal-view-id][aria-pressed=true]');
  const id = await view.getAttribute('data-terminal-view-id');
  await panel.locator('[data-terminal-vacant-slot]:visible').getByRole('button', {name: 'New session', exact: true}).click();
  await expect(panel.locator('[data-terminal-runtime-session]:visible')).toHaveCount(1);
  const pane = panel.locator('[data-floe-split-pane]:visible');
  const session = await pane.getAttribute('data-floe-split-pane');
  const shell = await activateSession(panel, session);
  await sendTerminalCommand(page, `detach_pid=$$; printf ready > '${root}/ready'`, shell);
  await expect.poll(() => readFile(path.join(root, 'ready'), 'utf8').catch(() => '')).toBe('ready');
  await pane.locator('.redeven-terminal-surface').click({button: 'right'});
  await page.getByRole('menuitem', {name: 'Remove from view'}).click();
  await expect(panel.locator('[data-terminal-vacant-slot]:visible')).toHaveCount(1);
  const row = panel.locator(`[data-terminal-session-id="${session}"]`);
  await row.click();
  await expect(view).toHaveCount(0);
  const detached = await activateSession(panel, session);
  await sendTerminalCommand(page, `test "$detach_pid" = "$$" && printf alive > '${root}/alive'`, detached);
  await expect.poll(() => readFile(path.join(root, 'alive'), 'utf8').catch(() => '')).toBe('alive');
  await row.click({button: 'right'});
  await expect(page.getByRole('menuitem', {name: 'Remove from view'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await panel.locator(`[data-terminal-view-id="${id}"]`).click();
  const vacancy = await panel.locator('[data-terminal-vacant-slot]:visible').getAttribute('data-terminal-vacant-slot');
  report.checks.push('Detach the last member, reopen the same live shell and retain its PID and variables');
  const cert = runtime.authorityCertificatePath;
  await stop(); await start(cert);
  for (const [group, name] of names) await expect(panel.locator(`[data-terminal-group-header="${group}"]`)).toContainText(name);
  const openCode = panel.locator('[data-terminal-group-header]').filter({has: page.getByText('OpenCode', {exact: true})});
  await openCode.getByRole('button', {name: /Group actions|Actions for/iu}).click();
  await page.getByRole('menuitem', {name: 'Edit group'}).click();
  const editor = page.getByRole('dialog', {name: 'Edit group'});
  await expect(editor.getByRole('combobox')).toHaveText('OpenCode');
  await expect(editor.getByTestId('terminal-group-path-input')).toHaveValue(project);
  await expect(editor.getByRole('checkbox')).toBeChecked();
  await editor.getByRole('button', {name: 'Cancel'}).click();
  await panel.locator(`[data-terminal-view-id="${id}"]`).click();
  await expect(panel.locator('[data-terminal-vacant-slot]:visible')).toHaveAttribute('data-terminal-vacant-slot', vacancy);
  report.checks.push('Cold restart preserved all five group IDs, the OpenCode program and directory, and the exact vacant slot');
  report.status = 'passed';
} catch (error) {
  report.error = String(error.stack ?? error);
  await page?.screenshot({path: path.join(root, 'failure.png')}).catch(() => {});
  throw error;
} finally {
  try { await stop(); } finally { await writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2)); }
}
