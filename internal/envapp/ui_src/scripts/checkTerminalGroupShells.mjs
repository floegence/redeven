import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, constants, mkdir, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { chromium, expect } from 'playwright/test';
import { activateSession, openEnvPage, readTLSServerSPKIHash, selectSurface, sendTerminalCommand, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.REDEVEN_TERMINAL_SMOKE_ROOT || os.tmpdir(), 'shells-'));
const stateRoot = process.env.REDEVEN_TERMINAL_TEST_STATE_ROOT || path.join(root, 'state');
assert(Buffer.byteLength(path.join(stateRoot, 'local-environment/runtime/control.sock')) <= 100, 'Supply a short task-owned state root');
const project = path.join(root, 'home', 'services');
await mkdir(project, {recursive: true});
const shell = execFileSync('which', ['zsh'], {encoding:'utf8'}).trim();
const pi = execFileSync('which', ['pi'], {encoding:'utf8'}).trim();
const read = file => readFile(file, 'utf8').catch(() => '');
process.env.SHELL = path.join(root, 'zsh');
process.env.REDEVEN_TEST_ZSH = shell;
process.env.REDEVEN_TEST_HANDOFF = path.join(root, 'handoff');
process.env.PI_CODING_AGENT_DIR = path.join(root, 'pi');
process.env.PI_OFFLINE = '1';
const extensions = path.join(process.env.PI_CODING_AGENT_DIR, 'extensions');
await mkdir(extensions, {recursive:true});
await writeFile(path.join(extensions, 'shell-proof.ts'), `import {writeFileSync} from 'node:fs';
export default function(api) {
  api.on('session_start', () => writeFileSync(${JSON.stringify(path.join(root,'pi-start'))}, String(process.pid)));
  api.registerCommand('shell-proof', {description:'Report this test session PID', handler: async () => writeFileSync(${JSON.stringify(path.join(root,'pi-reply'))}, String(process.pid))});
}`);
await writeFile(process.env.SHELL, '#!/bin/sh\nif [ "$1" = -c ]; then printf "%s\\n" "$$" >> "$REDEVEN_TEST_HANDOFF"; fi\nexec "$REDEVEN_TEST_ZSH" "$@"\n', {mode:0o700});
const report = {commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), root,stateRoot,pi,ports:[],releasedPorts:[],checks:[]};
let runtime, browser, page, panel;
const start = async certificate => {
  runtime = await startRuntime(root, {stateRoot, restartCertificate:certificate, binary:process.env.REDEVEN_TERMINAL_TEST_BINARY});
  report.stateDirectory = await realpath(stateRoot);
  const url = runtime.startup.local_ui_url;
  report.ports.push(Number(new URL(url).port));
  const hash = await readTLSServerSPKIHash(url, runtime.authorityCertificatePath);
  browser = await chromium.launch({args:[`--ignore-certificate-errors-spki-list=${hash}`]});
  ({page} = await openEnvPage(await browser.newContext({viewport:{width:1440,height:960}}), new URL('_redeven_proxy/env/',url).href));
  panel = await selectSurface(page,'panel');
};
const stop = async () => {
  await browser?.close(); browser = null;
  if (!runtime) return;
  await stopRuntime(runtime); assert(runtime.state.exited);
  const probe = createServer();
  const port = report.ports.at(-1);
  await new Promise((resolve,reject) => probe.once('error',reject).listen(port,'127.0.0.1',resolve));
  await new Promise(resolve => probe.close(resolve));
  report.releasedPorts.push(port); runtime = null;
};
const dialog = () => page.getByRole('dialog');
const header = id => panel.locator(`[data-terminal-group-header="${id}"]`);
const rows = id => panel.locator(`[data-terminal-group-sessions="${id}"] button[data-terminal-session-id^="session-"]`);
const select = async label => {
  await dialog().getByRole('combobox').click();
  await page.getByRole('option',{name:label,exact:true}).click();
};
const save = async () => {
  const validation = await dialog().evaluateHandle(element => {
    const messages = [];
    const observer = new globalThis.MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof globalThis.Element && node.matches('p[aria-live]')) messages.push(node.textContent);
      }
    });
    observer.observe(element, {childList:true, subtree:true});
    return () => { observer.disconnect(); return messages; };
  });
  await dialog().getByRole('button',{name:'Confirm'}).click();
  await expect(page.getByRole('dialog', {includeHidden:true})).toHaveCount(0);
  (report.saveHints ??= []).push(...await validation.evaluate(finish => finish()));
  await validation.dispose();
};

async function shellInkOffset(option) {
  await option.scrollIntoViewIfNeeded();
  const columns = await option.evaluate(row => {
    const left = row.getBoundingClientRect().left;
    return ['[data-terminal-shell-glyph]', 'span[title]'].map(selector => {
      const rect = row.querySelector(selector).getBoundingClientRect();
      return [Math.ceil(rect.left - left), Math.floor(rect.right - left)];
    });
  });
  const {data, width, height} = PNG.sync.read(await option.screenshot({scale:'css', animations:'disabled'}));
  const [icon, label] = columns.map(([left, right]) => {
    const rows = [];
    for (let row = 0; row < height; row++) for (let column = left; column < right; column++) {
      const offset = (row * width + column) * 4;
      if (Math.max(...data.subarray(offset, offset + 3)) < 144) { rows.push(row); break; }
    }
    assert(rows.length > 0, 'Expected visible ink in the light-theme option');
    return (rows[0] + rows.at(-1)) / 2;
  });
  return icon - label;
}
const create = async (program, name) => {
  await panel.getByTestId('terminal-sidebar-add-group').click();
  await dialog().getByTestId('terminal-group-path-input').fill(project);
  await expect(dialog().getByRole('combobox')).toHaveText('Default shell (Zsh)');
  await dialog().getByRole('combobox').click();
  const options = page.getByRole('listbox').getByRole('option');
  assert.deepEqual((await options.locator('[data-program-label]').allTextContents()).slice(0,5), ['Default shell (Zsh)','Pi','Codex','Claude Code','OpenCode']);
  if (!report.shells) {
    report.shells = [];
    for (const option of (await options.all()).slice(5)) {
      const executable = await option.locator('span[title]').getAttribute('title');
      assert(path.isAbsolute(executable) && (await stat(executable)).isFile());
      await access(executable, constants.X_OK);
      await expect(option.locator('[data-terminal-shell-glyph]')).toHaveAttribute('data-terminal-shell-glyph', path.basename(executable));
      report.shells.push(executable);
    }
    const mark = label => page.getByRole('option',{name:label,exact:true}).locator('[data-terminal-shell-glyph]').evaluate(el => el.innerHTML);
    assert.equal(await mark('Default shell (Zsh)'), await mark('Zsh'));
    assert.notEqual(await mark('Zsh'), await mark('Bash'));
    for (const [mode, colorScheme, forcedColors] of [['dark','dark','none'], ['high-contrast','light','active'], ['light','light','none']]) {
      await page.emulateMedia({colorScheme, forcedColors});
      await expect.poll(() => page.locator('html').evaluate(el => el.classList.contains('dark'))).toBe(colorScheme === 'dark');
      await page.screenshot({path:path.join(root, `new-group-${mode}.png`), animations:'disabled'});
    }
    report.initialOffsets = {};
    for (const row of await options.filter({has:page.locator('.terminal-shell-initials')}).all()) {
      report.initialOffsets[await row.innerText()] = await shellInkOffset(row);
    }
    if (Object.keys(report.initialOffsets).length) await page.screenshot({path:path.join(root, 'shell-initials.png'), animations:'disabled'});
    report.checks.push('The flat picker lists default and all four agents first; each explicit mark points to an installed executable');
  }
  if (program === 'Pi') {
    const trigger = dialog().getByRole('combobox');
    await trigger.press('Home'); await trigger.press('ArrowDown'); await trigger.press('Enter');
    await expect(trigger).toHaveText('Pi');
  } else await page.getByRole('option',{name:program,exact:true}).click();
  if (name) await dialog().getByRole('textbox').first().fill(name);
  else await expect(dialog().getByRole('textbox').first()).toHaveValue('services');
  const before = await panel.locator('[data-terminal-group-header][data-terminal-group-draggable="true"]').count();
  await save();
  const committed = panel.locator('[data-terminal-group-header][data-terminal-group-draggable="true"]');
  await expect(committed).toHaveCount(before+1);
  return committed.last().getAttribute('data-terminal-group-header');
};
const edit = async id => {
  await header(id).getByTestId(`terminal-group-actions-${id}`).click();
  await page.getByRole('menuitem',{name:'Edit group',exact:true}).click();
};
const launch = async id => {
  const current = await rows(id).count();
  await header(id).getByRole('button',{name:/^New /u}).click();
  await expect(rows(id)).toHaveCount(current+1);
  const session = await rows(id).last().getAttribute('data-terminal-session-id');
  return {session, surface:await activateSession(panel,session)};
};
const assertShell = async (surface, key, name) => {
  await sendTerminalCommand(page, `printf '%s|%s|%s' "$PWD" "\${ZSH_VERSION:-}" "\${BASH_VERSION:-}" > '${key}'`, surface);
  await expect.poll(async () => {
    const [cwd,zsh,bash] = (await read(path.join(project,key))).split('|');
    return cwd === project && Boolean(name === 'zsh' ? zsh && !bash : bash && !zsh);
  }).toBe(true);
};
try {
  await start();
  const defaults = await create('Default shell (Zsh)');
  const explicit = await create('Zsh');
  const agent = await create('Pi','Agent');
  await create('OpenCode');
  await panel.getByTestId('terminal-sidebar-add-group').click();
  await select('OpenCode');
  await dialog().getByRole('textbox').first().fill('services');
  await expect(dialog().getByText(/already used by OpenCode/)).toBeVisible();
  await expect(dialog().getByRole('button',{name:'Confirm'})).toBeDisabled();
  await dialog().getByRole('button',{name:'Cancel'}).click();
  await expect(page.getByRole('dialog',{includeHidden:true})).toHaveCount(0);
  assert.notEqual(defaults,explicit);
  for (const id of [defaults,explicit,agent]) await expect(rows(id)).toHaveCount(0);
  await assertShell((await launch(defaults)).surface,'default-proof','zsh');
  await assertShell((await launch(explicit)).surface,'explicit-proof','zsh');
  const existing = await launch(agent);
  await expect.poll(async () => (await read(process.env.REDEVEN_TEST_HANDOFF)).trim()).toMatch(/^\d+$/u);
  const pid = Number((await read(process.env.REDEVEN_TEST_HANDOFF)).trim());
  await expect.poll(() => read(path.join(root,'pi-start')), {timeout:20000}).toBe(String(pid));
  await edit(agent); await select('Bash'); await save();
  await expect(rows(agent)).toHaveCount(1);
  assert.equal(await rows(agent).first().getAttribute('data-terminal-session-id'),existing.session);
  await assertShell((await launch(agent)).surface,'bash-proof','bash');
  await sendTerminalCommand(page,'/shell-proof',await activateSession(panel,existing.session));
  await expect.poll(() => read(path.join(root,'pi-reply')), {timeout:15000}).toBe(String(pid));
  assert.equal((await read(process.env.REDEVEN_TEST_HANDOFF)).trim(),String(pid));
  report.checks.push('Same-name default and explicit Zsh terminals report ZSH_VERSION and the selected directory', 'Changing Pi to Bash preserves the live Pi session ID and process PID; the next session reports BASH_VERSION');
  report.agent = {group:agent,session:existing.session,pid};
  await edit(agent); await dialog().getByRole('combobox').click();
  await expect(dialog().locator('[data-terminal-shell-glyph="bash"]')).toBeVisible();
  await expect(page.getByRole('option',{name:'Bash',exact:true})).toBeVisible();
  await page.screenshot({path:path.join(root,'launcher.png'), animations:'disabled'});
  await page.keyboard.press('Escape'); await dialog().getByRole('button',{name:'Cancel'}).click();
  const certificate = runtime.authorityCertificatePath;
  await stop(); await start(certificate);
  for (const [id,program] of [[defaults,'Default shell (Zsh)'],[explicit,'Zsh'],[agent,'Bash']]) {
    await edit(id); await expect(dialog().getByRole('combobox')).toHaveText(program);
    await dialog().getByRole('button',{name:'Cancel'}).click();
  }
  await assertShell((await launch(agent)).surface,'restart-proof','bash');
  report.checks.push('Cold restart preserves all three group IDs and selections; a new Bash PTY works after restart');
  assert.deepEqual(report.saveHints, [], 'Saving must not announce a conflict with the saved group');
  for (const [label, offset] of Object.entries(report.initialOffsets)) assert(Math.abs(offset) <= 1.5, `${label} initials sit ${offset}px away from the label center`);
  report.status = 'passed';
} catch (error) {
  report.error = String(error.stack ?? error);
  await page?.screenshot({path:path.join(root,'failure.png')}).catch(() => {});
  throw error;
} finally {
  try { await stop(); } finally { await writeFile(path.join(root,'report.json'),JSON.stringify(report,null,2)); }
}
