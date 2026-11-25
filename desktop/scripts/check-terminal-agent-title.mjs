import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { activateSession, selectSurface, sendTerminalCommand } from '../../internal/envapp/ui_src/scripts/checkSemanticTerminalCarrier.mjs';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';
import { waitFor } from '../../scripts/smoke_desktop_plugins.mjs';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(new URL('../../internal/envapp/ui_src/package.json', import.meta.url));
const { _electron } = require('playwright');
const { expect } = require('playwright/test');
const bundle = process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT;
const evidence = process.env.FLOEGENCE_TEST_REPORTS || process.env.REDEVEN_TERMINAL_SMOKE_ROOT;
assert(path.isAbsolute(bundle ?? '') && path.isAbsolute(evidence ?? ''), 'Supply an isolated real Desktop bundle and report directory');
const agent = process.env.REDEVEN_TEST_TITLE_AGENT ?? 'pi';
assert(['pi', 'codex', 'claude', 'opencode'].includes(agent));
const launcher = process.env.REDEVEN_TEST_TITLE_LAUNCHER ?? 'shell';
assert(['pi', 'shell'].includes(launcher));
assert(launcher === 'shell' || agent === 'pi');
const prefix = path.join(evidence, `${launcher}-${agent}-title`);
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 180000, reportFile: `${prefix}-lifecycle.json` });
await session.run(async () => {
  const directory = await session.directory(await mkdtemp(path.join(tmpdir(), 'rd-title-')));
  const stateRoot = path.join(directory, 'rd');
  const home = agent === 'pi' ? path.join(directory, 'home') : process.env.HOME;
  const project = agent === 'pi' ? path.join(home, 'project') : process.env.REDEVEN_TEST_TITLE_PROJECT;
  assert(project && (agent === 'pi' || path.isAbsolute(project)), 'Use the isolated check_terminal_window_titles.py fixture');
  const pi = path.join(home, '.pi');
  const saved = path.join(home, 'saved');
  for (const dir of [project, pi, saved, path.join(stateRoot, 'local-environment'), evidence]) await mkdir(dir, { recursive: true });
  const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
  const report = { commit: manifest.commit, stateRoot, launcher, agent, checks: [] };
  await session.target(path.join(bundle, 'redeven'), stateRoot);
  await writeFile(path.join(stateRoot, 'local-environment/config.json'), JSON.stringify({runtime_config_version: 1, agent_home_dir: home, shell: '/bin/bash', permission_policy: {schema_version: 1, local_max: {read: true, write: true, execute: true}}}), { mode: 0o600 });
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  await session.port(port);
  let replied = false;
  const model = createServer((request, response) => {
    if (request.url !== '/v1/chat/completions' || request.method !== 'POST') return response.writeHead(404).end();
    request.resume();
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const choice of [{delta: {role: 'assistant', content: 'Done'}, finish_reason: null}, {delta: {}, finish_reason: 'stop'}]) {
      response.write(`data: ${JSON.stringify({id: 'fixture', model: 'fixture', object: 'chat.completion.chunk', choices: [{index: 0, ...choice}]})}\n\n`);
    }
    response.end('data: [DONE]\n\n');
    replied = true;
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  let page, app;
  try {
    report.ports = [port, model.address().port];
    await session.port(model.address().port);
    await writeFile(path.join(pi, 'models.json'), JSON.stringify({providers: {fixture: {baseUrl: `http://127.0.0.1:${model.address().port}/v1`, api: 'openai-completions', apiKey: 'local', models: [{id: 'fixture'}]}}}));
    await writeFile(path.join(pi, 'settings.json'), JSON.stringify({defaultProvider: 'fixture', defaultModel: 'fixture'}));
    const env = { ...process.env, HOME: home, PI_CODING_AGENT_DIR: pi, PI_CODING_AGENT_SESSION_DIR: saved, PI_OFFLINE: '1', PI_TELEMETRY: '0', ELECTRON_RUN_AS_NODE: undefined,
      REDEVEN_STATE_ROOT: stateRoot, REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(directory, 'profile'), REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'), REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'),
      REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1', REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0', REDEVEN_DESKTOP_LOCAL_UI_BIND: `127.0.0.1:${port}`, REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version, REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit };
    report.version = execFileSync(agent, ['--version'], {cwd: project, env, encoding: 'utf8'}).trim();
    const electron = createRequire(import.meta.url)('electron');
    app = await session.launchElectron(_electron, {executablePath: electron, args: [desktop, `--user-data-dir=${env.REDEVEN_DESKTOP_USER_DATA_ROOT}`], cwd: directory, env});
    const context = app.context();
    await context.addInitScript(() => localStorage.setItem('redeven_ui_language_preference', 'en-US'));
    const welcome = await waitFor(() => context.pages().find(entry => entry.url().includes('/welcome/')), 60000, 'Desktop welcome');
    await welcome.getByRole('button', {name: /^((Open|Show) window|(打开|显示)窗口)$/}).first().click();
    page = await waitFor(() => context.pages().find(entry => entry.url().includes('/_redeven_proxy/env/')), 30000, 'Desktop environment');
    const panel = await selectSurface(page, 'panel');
    await panel.getByTestId('terminal-sidebar-add-group').click();
    const dialog = page.getByRole('dialog', {name: 'New group', exact: true});
    await dialog.getByTestId('terminal-group-path-input').fill(project);
    if (launcher === 'pi') {
      await dialog.getByRole('combobox', {name: 'Default program'}).click();
      await page.getByRole('option', {name: 'Pi', exact: true}).click();
      await expect(dialog.getByRole('checkbox', {name: /first user message/iu})).toBeChecked();
    }
    const groupName = `Fresh ${launcher}`;
    await dialog.getByRole('textbox').first().fill(groupName);
    await expect(dialog.getByRole('checkbox', {name: /Show conversation titles/iu})).toBeChecked();
    await dialog.getByRole('button', {name: 'Confirm', exact: true}).click();
    const group = panel.locator('[data-terminal-group-header][data-terminal-group-draggable="true"]').filter({has: page.getByText(groupName, {exact: true})});
    await group.getByRole('button', {name: launcher === 'pi' ? /New .* conversation/iu : /New session in/iu}).click();
    const groupID = await group.getAttribute('data-terminal-group-header');
    const row = panel.locator(`[data-terminal-group-sessions="${groupID}"] button[data-terminal-session-id^="session-"]`);
    await expect(row).toHaveCount(1);
    const id = await row.getAttribute('data-terminal-session-id');
    const terminal = await activateSession(panel, id);
    const send = async text => {
      await terminal.locator('textarea[data-terminal-input-bridge="semantic"]').focus();
      await page.keyboard.type(text, {delay: 45});
      await new Promise(resolve => setTimeout(resolve, 250));
      await page.keyboard.press('Enter');
    };
    const label = panel.locator(`[data-terminal-session-title="${id}"]`);
    if (launcher === 'pi') {
      await expect(label).toHaveAttribute('data-terminal-conversation-phase', 'idle', {timeout: 20000});
    } else {
      await sendTerminalCommand(page, agent === 'opencode' ? 'opencode --standalone' : agent, terminal);
      await expect(panel.locator(`[data-terminal-session-row="${id}"] [data-terminal-agent-identity="${agent}"]`)).toBeVisible({timeout: 20000});
    }
    const verifyTitle = async (expected, exact = true) => {
      if (exact) await expect(label).toHaveText(expected, {timeout: 20000});
      else await expect(label).toContainText(expected, {timeout: 20000});
      const actual = await label.innerText();
      await expect(panel.locator(`[data-floe-split-header="${id}"]`)).toContainText(actual);
      report.checks.push({row: actual, pane: actual});
      await page.screenshot({path: `${prefix}-${report.checks.length}.png`});
    };
    const editTitle = async title => {
      await row.click({button: 'right'});
      await page.getByRole('menuitem', {name: 'Edit session title', exact: true}).click();
      const editor = page.getByRole('dialog', {name: 'Edit session title', exact: true});
      await editor.getByRole('textbox', {name: 'Session title'}).fill(title);
      await editor.getByRole('button', {name: 'Confirm', exact: true}).click();
      await expect(editor).toHaveCount(0);
    };
    if (agent === 'opencode') {
      for (const title of ['Copper route A', 'Amber route B', 'home']) {
        await writeFile(path.join(project, 'route-request'), title);
        await verifyTitle(title === 'home' ? 'OpenCode' : title, title === 'home');
      }
      return;
    }
    if (agent !== 'pi') {
      await new Promise(resolve => setTimeout(resolve, 2000));
      await send('Review the copper counter');
      if (agent === 'codex') await verifyTitle('Copper fixture title', false);
      else {
        await expect.poll(() => readFile(path.join(project, 'claude-response')).then(() => true, () => false), {timeout: 20000}).toBe(true);
        await send('/rename Amber verified title');
        await verifyTitle(/^(?:✳ )?Amber verified title$/u);
        let verifySaved;
        if (process.env.REDEVEN_CLAUDE_SDK_PYTHON) {
          const python = process.env.REDEVEN_CLAUDE_SDK_PYTHON;
          const listTitles = () => JSON.parse(execFileSync(python, ['-IB', '-c', 'import json,sys; from claude_agent_sdk import list_sessions; print(json.dumps({s.session_id:s.custom_title for s in list_sessions(directory=sys.argv[1])}))', project], {env, encoding: 'utf8', timeout: 5000}));
          const ids = Object.keys(listTitles());
          assert.equal(ids.length, 1);
          verifySaved = () => assert.equal(listTitles()[ids[0]], 'Budget from Redeven');
          await editTitle('Budget from Redeven');
          await verifyTitle('Budget from Redeven');
          await expect.poll(() => listTitles()[ids[0]]).toBe('Budget from Redeven');
          await editTitle('');
          assert.equal(listTitles()[ids[0]], 'Budget from Redeven');
          report.checks.push('Claude SDK independently read the same saved conversation after the sidebar rename');
        }
        await send('/exit');
        await expect(panel.locator(`[data-terminal-session-row="${id}"] [data-terminal-agent-identity="claude"]`)).toHaveCount(0, {timeout: 15000});
        if (verifySaved) {
          verifySaved();
          report.checks.push('Saved name survived Claude exit and return to the shell');
        }
      }
      return;
    }
    await send('Review the copper counter');
    await expect.poll(() => replied, {timeout: 20000}).toBe(true);
    const records = async () => {
      const names = (await readdir(saved)).filter(name => name.endsWith('.jsonl'));
      if (names.length !== 1) return [];
      const body = await readFile(path.join(saved, names[0]), 'utf8');
      return body.split('\n').slice(0, -1).map(line => JSON.parse(line));
    };
    await expect.poll(async () => (await records()).some(entry => entry.type === 'message' && entry.message?.role === 'assistant' && entry.message.stopReason === 'stop')).toBe(true);
    if (launcher === 'pi') {
      await verifyTitle('Review the copper counter');
      await editTitle('Budget follow-up');
      await verifyTitle('Budget follow-up');
    }
    await send('/name Balance review');
    await expect.poll(async () => (await records()).some(entry => entry.type === 'session_info' && entry.name === 'Balance review')).toBe(true);
    report.checks.push('Pi persisted its native title after a completed turn');
    const expected = launcher === 'shell' ? `π - Balance review - ${path.basename(project)}` : 'Balance review';
    if (launcher === 'pi') {
      await verifyTitle('Budget follow-up');
      await page.reload();
      await selectSurface(page, 'panel');
      await activateSession(panel, id);
      await verifyTitle('Budget follow-up');
      await editTitle('');
    }
    await verifyTitle(expected);
    await send('/quit');
    if (launcher === 'shell') {
      const identity = panel.locator(`[data-terminal-session-row="${id}"] [data-terminal-agent-identity="pi"]`);
      await expect(identity).toHaveCount(0, {timeout: 15000});
      const savedID = '01a1f37f-76d5-77d7-83bb-3d954ec0d2ba';
      const timestamp = new Date().toISOString();
      await writeFile(path.join(saved, `saved_${savedID}.jsonl`), [
        {type: 'session', version: 3, id: savedID, cwd: project, timestamp},
        {type: 'message', id: '00000001', parentId: null, timestamp, message: {role: 'user', content: 'A different prompt', timestamp: Date.now()}},
        {type: 'session_info', id: '00000002', parentId: '00000001', timestamp, name: 'Receipts review'},
      ].map(entry => JSON.stringify(entry)).join('\n') + '\n');
      await sendTerminalCommand(page, `pi --session ${savedID}`, terminal);
      await verifyTitle(`π - Receipts review - ${path.basename(project)}`);
      await send('/quit');
      await expect(identity).toHaveCount(0, {timeout: 15000});
      await expect(label).not.toContainText('Receipts review');
    }
  } catch (error) {
    report.error = String(error);
    if (page) await page.screenshot({path: `${prefix}-failure.png`}).catch(() => {});
    throw error;
  } finally {
    await new Promise(resolve => model.close(resolve));
    await session.writeEvidence(`${prefix}.json`, report);
    if (app) await session.closeElectron(app);
  }
});
