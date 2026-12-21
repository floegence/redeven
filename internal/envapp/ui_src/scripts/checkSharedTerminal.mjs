#!/usr/bin/env node
// Real Env App, live PTY and model-facing Responses API. No provider credentials.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, readlink, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { sharedModelServer, configureSharedModel } from './sharedTerminalModel.mjs';
import { createConnection } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { buildSync } from 'esbuild';
import { chromium, request } from 'playwright';
import { expect } from 'playwright/test';
import { installReDevPluginRuntimeFixture } from './redevpluginRuntimeFixture.mjs';
import {
  openEnvPage,
  activateSession,
  createSession,
  selectSurface,
  runtimeTrace,
  sendTerminalCommand,
} from './checkSemanticTerminalCarrier.mjs';

const root = path.resolve(import.meta.dirname, '../../../..');
const temp = path.join(process.env.FLOEGENCE_TEST_RUN_DIR, 'shared');
await mkdir(temp, { mode: 0o700 });
const output = process.env.FLOEGENCE_TEST_REPORTS;
const binary = path.join(temp, 'redeven'),
  state = path.join(temp, 'state'),
  workspace = path.join(temp, 'workspace'),
  startup = path.join(temp, 'startup.json');
const report = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  dirty: !!execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim(),
  state,
  ports: [],
  checks: [],
};
let runtime,
  browser,
  origin,
  page,
  terminal,
  log = '';
let client, stateAlias;
const password = crypto.randomUUID();
const modelState = {};
const provider = sharedModelServer(report, modelState);
async function until(read, label, timeout = 25000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    assert(
      !runtime || (runtime.exitCode === null && runtime.signalCode === null),
      'Runtime exited: ' + log.slice(-900),
    );
    assert(!report.provider_error, report.provider_error);
    const value = await read();
    if (value) return value;
    await delay(50);
  }
  throw new Error('Timed out: ' + label + ' at step ' + modelState.step);
}
async function api(route, method = 'GET', body) {
  const response = await client.fetch(route, { method, ...(body ? { data: body } : {}) });
  const result = await response.json();
  assert(response.ok() && result.ok !== false, route + ' ' + JSON.stringify(result).slice(0, 400));
  return result.data ?? result;
}
async function start() {
  await rm(startup, { force: true });
  runtime = spawn(
    binary,
    [
      'run',
      '--mode',
      'local',
      '--state-root',
      stateAlias ?? state,
      '--local-ui-bind',
      '127.0.0.1:0',
      '--presentation',
      'machine',
      '--startup-report-file',
      startup,
    ],
    {
      cwd: workspace,
      env: {
        ...process.env,
        HOME: workspace,
        REDEVEN_COMPUTER_HOST_HELPER_PATH: path.join(temp, 'redevenComputerHost.mjs'),
        REDEVEN_COMPUTER_NODE_PATH: process.execPath,
        GOWORK: 'off',
        SHELL: '/bin/bash',
        REDEVEN_LOCAL_UI_PASSWORD: password,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  runtime.stdout.on('data', (data) => {
    log += data;
  });
  runtime.stderr.on('data', (data) => {
    log += data;
  });
  const ready = await until(async () => {
    try {
      return JSON.parse(await readFile(startup, 'utf8'));
    } catch {
      return null;
    }
  }, 'startup');
  assert.equal(ready.status, 'ready');
  origin = ready.local_ui_url;
  report.ports.push(Number(new URL(origin).port));
  client = await request.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: new URL(origin).origin } });
  assert((await api('/api/local/access/unlock', 'POST', { password })).unlocked);
  await until(
    async () => ['ready', 'degraded'].includes((await api('/api/local/runtime')).runtime_service.ai_readiness.state),
    'AI readiness',
  );
}
async function stop() {
  await client?.dispose();
  if (!runtime || runtime.exitCode !== null || runtime.signalCode !== null) return;
  const exited = new Promise((resolve) => runtime.once('exit', resolve));
  runtime.kill('SIGTERM');
  const timer = setTimeout(() => runtime.kill('SIGKILL'), 5000);
  try {
    await exited;
  } finally {
    clearTimeout(timer);
  }
}
async function next(name, args, rejected = false) {
  const current = modelState.pending;
  modelState.pending = null;
  current.call(name, args);
  await until(() => modelState.pending, name);
  if (
    rejected &&
    name === 'floeterm_send_input' &&
    modelState.pending.output.includes(
      'resource extraction failed: shared terminal unavailable for this turn or permission',
    )
  )
    return;
  const payload = JSON.parse(modelState.pending.output.replace(/^ERROR: /, ''));
  if (rejected) {
    assert(payload.error || payload.status === 'error', 'Rejected input expected: ' + modelState.pending.output);
    return;
  }
  assert(payload.data && !payload.error, name + ' ' + modelState.pending.output.slice(0, 400));
  return payload.data;
}
async function setPaneWidth(panel, value) {
  await panel.locator('[data-terminal-work-area]').evaluate((el, width) => {
    el.style.width = width;
    el.style.flex = width ? 'none' : '';
  }, value);
}

async function verifyPaneBounds({ panel, sourcePane, shell, chat, editor, header, text }) {
  const originalId = await shell.getAttribute('data-floe-split-pane');
  const original = panel.locator('[data-floe-split-pane="' + originalId + '"]');
  const count = await panel.locator('[data-terminal-runtime-session]').count();
  await header.getByRole('button', { name: 'Split pane', exact: true }).click();
  for (const direction of ['left', 'right']) {
    const item = page.getByRole('menuitem', { name: 'Split ' + direction, exact: true });
    await expect(item).toBeDisabled();
    await expect(item).toHaveAttribute('aria-description', /Not enough space/);
  }
  await page.getByRole('menuitem', { name: 'Split below', exact: true }).click();
  await expect(shell).toHaveCount(2);
  const extra = shell.and(panel.locator('[data-floe-split-pane]:not([data-floe-split-pane="' + originalId + '"])'));
  await expect(extra.locator('textarea[data-terminal-input-bridge]')).toBeFocused({ timeout: 10000 });
  await expect(panel.locator('[data-terminal-runtime-session]')).toHaveCount(count + 1);
  await page.keyboard.insertText('printf ok > nested-ready');
  await page.keyboard.press('Enter');
  await until(async () => (await readFile(path.join(workspace, 'nested-ready'), 'utf8').catch(() => '')) === 'ok', 'nested shell');

  const vertical = panel.locator('[data-floe-split-divider][aria-orientation="vertical"]');
  const divider = vertical.nth(await vertical.evaluateAll(nodes => {
    const lefts = nodes.map(node => node.getBoundingClientRect().left);
    return lefts.indexOf(Math.min(...lefts));
  }));
  const drag = async (offset) => {
    const box = await divider.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 4;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + offset, y, { steps: 12 });
    await page.mouse.up();
  };
  const width = async locator => (await locator.boundingBox()).width;
  const initial = await width(sourcePane);
  for (const offset of [-480, 570, -220, 500]) {
    const before = await width(sourcePane);
    await drag(offset);
    await expect.poll(async () => Math.abs(await width(sourcePane) - before)).toBeGreaterThan(10);
    assert(await width(sourcePane) >= 239.5);
    assert(await width(original) >= 239.5);
    assert(await width(chat) >= 279.5);
    await expect(panel.locator('[data-terminal-semantic-error]')).toHaveCount(0);
  }
  await divider.dblclick({ position: { x: 2, y: 60 } });
  await expect.poll(async () => Math.abs(await width(sourcePane) - initial)).toBeLessThan(1);
  await page.screenshot({ path: path.join(output, 'redi-nested.png'), animations: 'disabled' });
  await extra.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(shell).toHaveCount(1);
  const area = panel.locator('[data-terminal-work-area]');
  const tabs = area.getByRole('navigation', { name: 'Terminal panes' });
  await setPaneWidth(panel, '140px');
  await expect(tabs).toBeVisible();
  await tabs.getByRole('button').last().click();
  const tiny = original.locator('[data-terminal-runtime-session]');
  await expect(tiny).toBeVisible();
  await tiny.click();
  await expect.poll(async () => (await runtimeTrace(tiny)).geometry_cols).toBe(20);
  await sendTerminalCommand(page, 'printf ok > tiny-ready', tiny);
  await until(async () => (await readFile(path.join(workspace, 'tiny-ready'), 'utf8').catch(() => '')) === 'ok', 'tiny shell input');
  await expect(panel.locator('[data-terminal-semantic-error]')).toHaveCount(0);
  await tabs.getByRole('button', { name: /Redi/ }).click();
  await expect(editor).toHaveValue(text);
  const lane = chat.locator('.flower-composer-reference-lane');
  await expect(lane).toBeVisible();
  assert(await lane.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await chat.locator('.flower-composer-reference-chip-remove').click({ trial: true });
  await editor.fill(text + ' @screen');
  const screenOption = page.getByRole('option', { name: /Terminal screen/ });
  await expect(screenOption).toBeVisible();
  await expect.poll(async () => {
    const optionBox = await screenOption.boundingBox(), chatBox = await chat.boundingBox();
    return !!optionBox && !!chatBox && optionBox.x >= chatBox.x && optionBox.x + optionBox.width <= chatBox.x + chatBox.width + 1;
  }).toBe(true);
  await screenOption.click({ trial: true });
  await area.screenshot({ path: path.join(output, 'terminal-reference-140.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await editor.fill(text + ' draft');
  const more = chat.locator('.flower-composer-more-button');
  const send = chat.locator('[data-flower-primary-action="send"]');
  const sendBox = await send.boundingBox();
  for (const action of [more, send, chat.locator('.flower-composer-attachment-button')]) {
    await expect(action).toBeVisible();
    const rect = await action.boundingBox(), pane = await chat.boundingBox();
    assert(rect.x >= pane.x && rect.x + rect.width <= pane.x + pane.width + 0.5);
    assert(Math.abs(rect.y - sendBox.y) < 1);
    await action.click({ trial: true });
  }
  await more.click();
  const menu = chat.locator('[data-flower-composer-more-panel][data-floating-presence="open"]');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.flower-permission-trigger')).toBeFocused();
  await area.screenshot({ path: path.join(output, 'redi-more-140.png'), animations: 'disabled' });
  await menu.locator('.flower-permission-trigger').click({ timeout: 5000 });
  await expect(chat.locator('.flower-permission-menu [role="option"]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  const modelTrigger = menu.locator('.flower-model-reasoning-model-trigger');
  await expect(modelTrigger).toBeVisible();
  await modelTrigger.click({ timeout: 5000 });
  await expect(chat.locator('.flower-model-menu-search')).toBeFocused();
  await chat.locator('.flower-model-menu-close').click({ timeout: 5000 });
  await expect(modelTrigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-flower-composer-more-item="model_reasoning"]:visible')).toHaveCount(0);
  await expect(more).toBeFocused();
  await editor.fill(text);
  await area.screenshot({ path: path.join(output, 'redi-140.png'), animations: 'disabled' });
  await setPaneWidth(panel, '');
  await expect(tabs).toHaveCount(0);
  await expect.poll(async () => (await runtimeTrace(tiny)).geometry_cols).toBeGreaterThan(20);
  await expect(editor).toHaveValue(text);
  await expect.poll(async () => Math.abs(await width(sourcePane) - initial)).toBeLessThan(1);
  await expect(panel.locator('[data-terminal-semantic-error]')).toHaveCount(0);
  report.checks.push('nested splits, blocked directions, divider limits and reset, 140px Redi controls, draft and layout restoration');
}

function compareTerminalReferences(expected) {
  const providerInput = JSON.parse(modelState.pending.context).filter(item => item.role === 'user');
  const payloads = providerInput.flatMap(item => typeof item.content === 'string' ? [item.content] :
    Array.isArray(item.content) ? item.content.map(part => part.text).filter(Boolean) : []);
  // Floret JSON-encodes each submitted reference on its own line. Compare decoded
  // strings exactly, including whitespace, escapes and newlines, without logging PTY data.
  const snapshots = payloads.flatMap(value => value.split('\n')).filter(line => line.startsWith('{"kind":"terminal",')).map(line => JSON.parse(line));
  assert.equal(snapshots.length, expected.length, 'provider receives each terminal reference exactly once');
  return snapshots.map((snapshot, index) => {
    assert.equal(snapshot.truncated, false);
    assert(snapshot.text === expected[index], 'provider text differs from the preview');
    return { characters: Array.from(snapshot.text).length, exactMatch: true };
  });
}

// Use a previously unshared shell, a real preference write, and the real
// composer. Changing the terminal palette must not change the shell or draft.
async function verifyNewConversation(panel) {
  const created = await createSession(page, panel);
  const id = created.sessionID;
  assert.notEqual(id, terminal);
  const original = await created.runtime.elementHandle();
  const originalCanvas = await created.runtime.locator('canvas[data-terminal-semantic-canvas]').elementHandle();
  const beforeOutput = (await runtimeTrace(created.runtime)).sequence;
  await sendTerminalCommand(page, 'echo BEFORE-REFERENCE; printf ok > reference-ready', created.runtime);
  await until(async () => (await readFile(path.join(workspace, 'reference-ready'), 'utf8').catch(() => '')) === 'ok', 'initial frame');
  await expect.poll(async () => (await runtimeTrace(created.runtime)).sequence).toBeGreaterThan(beforeOutput);
  const printSamples = () => sendTerminalCommand(page, 'for i in {1..36}; do echo "sample $i"; sleep 0.05; done; printf ok > samples-ready', created.runtime);
  const trigger = panel.locator('[data-terminal-share="' + id + '"]:visible').first();
  const pick = (edge) => page.getByRole('menuitem', { name: 'Ask ' + edge, exact: true }).click({ timeout: 5000 });
  const chat = panel.locator('[data-terminal-redi="' + id + '"]:visible');
  const editor = chat.locator('.flower-composer textarea:visible');
  await trigger.click({ timeout: 5000 });
  await pick('left');
  const chip = chat.locator('.flower-composer-reference-chip-preview');
  const preview = page.locator('[data-flower-context-preview-text]:visible');
  const dismiss = async () => {
    await page.locator('.flower-context-preview-window:visible [data-floe-floating-window-control="close"]').first().click({ timeout: 5000 });
    await expect(preview).toHaveCount(0);
  };
  await chat.getByRole('button', { name: 'Screen or selection', exact: true }).click({ timeout: 8000 });
  await expect(chip).toHaveCount(1);
  await expect(chat.locator('[data-flower-primary-action="send"]')).toBeDisabled();
  await printSamples();
  await chip.click();
  await expect(preview).toContainText('BEFORE-REFERENCE');
  const originalText = await preview.textContent();
  assert(!originalText.includes('sample'));
  await dismiss();
  report.checks.push('first-use choice, pre-split snapshot, no empty automatic send');
  const text = 'What is this terminal waiting for?';
  await chat.getByRole('button', { name: text, exact: true }).click({ timeout: 8000 });
  await expect(editor).toHaveValue(text);
  await expect.poll(async () => (await runtimeTrace(created.runtime)).sequence).toBeGreaterThan(beforeOutput);
  assert(await originalCanvas.evaluate((el) => el.isConnected && el.clientWidth > 0));
  const clientID = await page.evaluate(() => localStorage.getItem('redeven.appearance-client'));
  assert(clientID);
  const route = '/_redeven_proxy/api/personal-ui/client/' + encodeURIComponent(clientID);
  const palettes = [];
  for (const [theme, mode] of [
    ['terracottaDark', 'dark'],
    ['light', 'light'],
    ['solarizedDark', 'dark'],
  ]) {
    await page.emulateMedia({ colorScheme: mode === 'dark' ? 'light' : 'dark', reducedMotion: 'reduce' });
    const current = await api(route);
    const saved = await api(route, 'PUT', {
      section: 'terminal',
      revision: current.terminal?.revision ?? 0,
      value: { selected: theme, library: [] },
    });
    assert.equal(saved.terminal.value.selected, theme);
    await page.evaluate(() => globalThis.window.dispatchEvent(new Event('focus')));
    await expect
      .poll(() => chat.evaluate((el) => globalThis.getComputedStyle(el).colorScheme), { timeout: 6000 })
      .toBe(mode);
    if (theme === 'terracottaDark')
      await expect
        .poll(() =>
          chat.evaluate((el) => globalThis.getComputedStyle(el).getPropertyValue('--background').trim().toLowerCase()),
        )
        .toBe('#262624');
    await expect
      .poll(() => page.evaluate(() => globalThis.document.documentElement.classList.contains('dark')))
      .toBe(mode === 'light');
    const colors = await chat.evaluate((el) => {
      const area = globalThis.getComputedStyle(el.closest('[data-terminal-work-area]'));
      const palette = globalThis.getComputedStyle(el);
      const composer = globalThis.getComputedStyle(el.querySelector('.flower-composer'));
      const field = globalThis.getComputedStyle(el.querySelector('.flower-composer textarea'));
      const probe = globalThis.document.createElement('span');
      el.append(probe);
      const resolve = (name) => {
        probe.style.color = area.getPropertyValue(name);
        return globalThis.getComputedStyle(probe).color;
      };
      const expected = [resolve('--background'), resolve('--foreground')];
      probe.remove();
      return {
        expected,
        actual: [palette.backgroundColor, palette.color],
        field: field.color,
        composer: composer.backgroundColor,
        app: globalThis.document.documentElement.className,
      };
    });
    assert.deepEqual(colors.actual, colors.expected);
    assert.equal(colors.field, colors.expected[1]);
    assert.equal(await original.evaluate((el) => el.isConnected), true);
    await expect(editor).toHaveValue(text);
    palettes.push({ theme, ...colors });
    await page.screenshot({ path: path.join(output, 'terminal-' + theme + '.png'), animations: 'disabled' });
    await trigger.click();
    await pick(theme === 'light' ? 'below' : theme === 'terracottaDark' ? 'above' : 'right');
    await expect(chat).toHaveCount(1);
    await expect(editor).toHaveValue(text);
  }
  report.palettes = palettes;
  assert.equal(new Set(palettes.map((p) => p.composer)).size, 3);
  const sourcePane = panel.locator('[data-floe-split-pane="' + id + '"]');
  // Moving the same chat keeps it visible while the final Ask right action commits.
  await expect.poll(async () => (await chat.boundingBox()).x - (await sourcePane.boundingBox()).x).toBeGreaterThan(0);
  const sourceBounds = await sourcePane.boundingBox();
  const editorNode = await editor.elementHandle();
  const header = panel.locator('[data-redi-header="' + id + '"]');
  const shell = panel.locator('[data-floe-split-pane]:visible').filter({
    has: page.locator('[data-terminal-runtime-session]:not([data-terminal-runtime-session="' + id + '"])'),
  });
  const splitChat = async (direction) => {
    await header.getByRole('button', { name: 'Split pane', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Split ' + direction, exact: true }).click();
    await expect(shell.locator('textarea[data-terminal-input-bridge="semantic"]')).toBeFocused({ timeout: 10000 });
  };
  const closeSplit = async () => {
    await shell.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(shell).toHaveCount(0);
    await expect(header.getByRole('button', { name: 'Split pane', exact: true })).toBeEnabled();
  };
  await splitChat('right');
  assert.deepEqual(await sourcePane.boundingBox(), sourceBounds);
  assert((await shell.boundingBox()).x > (await chat.boundingBox()).x);
  assert(await editorNode.evaluate((el) => el.isConnected));
  await expect(editor).toHaveValue(text);
  await page.keyboard.insertText('printf ready > split-ready');
  await page.keyboard.press('Enter');
  await until(async () => (await readFile(path.join(workspace, 'split-ready'), 'utf8').catch(() => '')) === 'ready', 'split input');
  await page.screenshot({ path: path.join(output, 'redi-split-right.png'), animations: 'disabled' });
  await chip.click();
  await until(async () => (await readFile(path.join(workspace, 'samples-ready'), 'utf8').catch(() => '')) === 'ok', 'last sample');
  assert.equal(await preview.textContent(), originalText);
  await page.getByRole('button', { name: 'Refresh snapshot', exact: true }).click();
  await expect(preview).toContainText('sample 36');
  assert(!(await preview.textContent()).includes('split-ready'));
  await dismiss();
  await chat.locator('.flower-composer-reference-chip-remove').click();
  await expect(chip).toHaveCount(0);
  await editor.fill(text + ' @terminal');
  await page.getByRole('option', { name: /Terminal screen/ }).click({ timeout: 5000 });
  await expect(editor).toHaveValue(text);
  await chip.click();
  await expect(preview).toContainText('sample 36');
  const sentText = await preview.textContent();
  assert(!sentText.includes('split-ready'));
  await dismiss();
  report.checks.push('refresh, remove and @ resolve the original terminal after focus and split changes');
  await verifyPaneBounds({ panel, sourcePane, shell, chat, editor, header, text });
  assert(await editorNode.evaluate((el) => el.isConnected));
  await closeSplit();
  await expect(editor).toHaveValue(text);
  assert(await originalCanvas.evaluate((el) => el.isConnected));
  report.checks.push('splitting Redi focuses an independent shell and closing it retains the source canvas and draft');
  const grants = async () => (await api('/_redeven_proxy/api/ai/terminal-sharing', 'POST', { action: 'watch' })).sessions;
  const check = async () => (await grants())[id];
  assert(!(await check()));
  const access = header.locator('.flower-thread-status-toggle');
  await access.click();
  const modes = chat.locator('.tr-share-modes');
  const sharedInput = modes.getByRole('button', { name: 'Shared input' });
  await expect(sharedInput).toHaveAttribute('aria-pressed', 'true');
  await modes.getByRole('button', { name: 'View only' }).click();
  await expect(sharedInput).toHaveAttribute('aria-pressed', 'false');
  await sharedInput.click();
  await access.click();
  await expect(editor).toHaveValue(text);
  report.checks.push('composer offers view only and shared input before sending, without changing draft or granting access');
  assert(!(await check()));
  modelState.finished = false;
  modelState.pending = null;
  await editor.click();
  await setPaneWidth(panel, '140px');
  await expect(panel.getByRole('navigation', { name: 'Terminal panes' })).toBeVisible();
  await chat.locator('[data-flower-primary-action="send"]').click({ timeout: 6000 });
  await until(() => modelState.pending, 'fresh terminal admission');
  report.mentions = compareTerminalReferences([sentText]);
  assert(!modelState.pending.context.includes('split-ready'));
  report.checks.push('final Responses request contains the complete preview verbatim exactly once');
  await expect(chip).toHaveCount(0);
  await setPaneWidth(panel, '');
  await expect(sourcePane).toBeVisible();
  report.checks.push('real send at 140px starts exactly one turn on the requested source');
  const first = await check();
  assert(first?.turn_id && first.input);
  assert(modelState.pending.context.includes('terminal_ref=' + id + ' input=true history=false'));
  await splitChat('below');
  const duringTurn = await grants();
  assert.equal(duringTurn[id].turn_id, first.turn_id);
  assert(duringTurn[id].input);
  assert(!duringTurn[await shell.getAttribute('data-floe-split-pane')]);
  await closeSplit();
  report.checks.push('splitting a running Redi conversation preserves its input grant on the original shell only');
  await panel.getByRole('button', { name: 'Pause Redi', exact: true }).click();
  await until(() => !modelState.pending, 'user pauses first turn');
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Keep keyboard · read only', exact: true }).click();
  await until(
    () => modelState.pending?.context.includes('control=read_only_continuation'),
    'keep keyboard for two views',
  );
  const status = panel.locator('[data-redi-header="' + id + '"] .flower-thread-status-toggle');
  await expect(chat.locator('.tr-chip,.rt-strip')).toHaveCount(0);
  await status.click();
  await chat.locator('[data-status-terminal="' + id + '"]').click({ timeout: 5000 });
  await expect(panel.locator('[data-terminal-highlight]')).toHaveAttribute('data-floe-split-pane', id);
  await expect(page.locator('[data-terminal-preview]')).toHaveCount(0);
  await expect(status).toBeFocused();
  // The full conversation can still open a mirror in another client. Compare
  // one settled frame across the provider, original canvas and floating view.
  const { page: peer } = await openEnvPage(page.context(), new URL('/_redeven_proxy/env/', origin).href);
  const peerPanel = await selectSurface(peer, 'panel');
  await activateSession(peerPanel, id);
  await peerPanel
    .locator('[data-terminal-share="' + id + '"]:visible')
    .first()
    .click({ timeout: 6000 });
  await peer.getByRole('menuitem', { name: 'Open chat', exact: true }).click();
  await showTerminals(peer);
  await peer.locator('[data-status-terminal="' + id + '"]:visible').click({ timeout: 6000 });
  const monitor = peer.locator('[data-terminal-preview="' + id + '"]');
  await expect(monitor.locator('canvas')).toBeVisible();
  await originalCanvas.click({ position: { x: 2, y: 2 } });
  await expect(created.runtime).toHaveAttribute('data-terminal-is-controller', 'true');
  const frame = await until(async () => {
    const screen = await next('floeterm_observe_screen', { terminal_ref: id });
    if (!screen.screen.includes('sample 36')) return false;
    const seq = String(screen.sequence);
    return (
      (await monitor.getAttribute('data-sequence')) === seq &&
      (await created.runtime.getAttribute('data-terminal-presentation-sequence')) === seq &&
      screen
    );
  }, 'same final output frame in both views');
  await expect(monitor).toHaveAttribute('data-cols', String(frame.cols));
  await expect(monitor).toHaveAttribute('data-rows', String(frame.rows));
  report.stream = { sequence: frame.sequence, cols: frame.cols, rows: frame.rows };
  const here = monitor.getByRole('button', { name: 'Use here', exact: true });
  const activeWindow = monitor.locator('[data-terminal-runtime-session="' + id + '"]');
  const keyboard = activeWindow.locator('[data-terminal-input-bridge]');
  await here.click({ timeout: 5000 });
  await expect(keyboard).toBeFocused();
  await expect(activeWindow).toHaveAttribute('data-terminal-is-controller', 'true');
  await expect(created.runtime).toHaveAttribute('data-terminal-is-controller', 'false');
  await peer.keyboard.insertText("shared_window=419; printf 'FLOAT-%s\\n' $shared_window");
  await peer.keyboard.press('Enter');
  const fromWindow = await until(async () => {
    const f = await next('floeterm_observe_screen', { terminal_ref: id });
    return f.screen.includes('FLOAT-419') && f;
  }, 'floating input');
  await expect(created.runtime).toHaveAttribute('data-terminal-presentation-sequence', String(fromWindow.sequence));
  await expect(created.runtime).toHaveAttribute('data-terminal-frame-cols', String(fromWindow.cols));
  await expect(created.runtime).toHaveAttribute('data-terminal-frame-rows', String(fromWindow.rows));
  assert.notDeepEqual([fromWindow.cols, fromWindow.rows], [frame.cols, frame.rows]);
  // Use the original terminal while the floating editor is open. It wins
  // the next user interaction and the former editor becomes a mirror.
  await sendTerminalCommand(page, "printf 'ORIGINAL-%s\\n' $shared_window", created.runtime);
  await expect(keyboard).toHaveCount(0);
  await expect(here).toBeVisible();
  await expect(created.runtime).toHaveAttribute('data-terminal-is-controller', 'true');
  const restored = await until(async () => {
    const f = await next('floeterm_observe_screen', { terminal_ref: id });
    return f.screen.includes('ORIGINAL-419') && f;
  }, 'original view reactivated');
  assert.deepEqual([restored.cols, restored.rows], [frame.cols, frame.rows]);
  await expect(monitor).toHaveAttribute('data-sequence', String(restored.sequence));
  await peer.screenshot({ path: path.join(output, 'two-views.png'), animations: 'disabled' });
  await here.click({ timeout: 5000 });
  await expect(keyboard).toBeFocused();
  await peer.locator('.rt-window [data-floe-floating-window-control="close"]').click();
  assert.equal((await check()).input, false, 'closing must not hand the keyboard back automatically');
  assert(await original.evaluate((el) => el.isConnected));
  report.checks.push(
    'two live views: user transfers geometry with keyboard focus, old editor follows, original shell stays mounted, closing never grants Redi input',
  );
  await expect(monitor).toBeHidden();
  await peer.close();
  const close = panel.locator('[data-terminal-session-close="' + id + '"]').first();
  await close.click({ timeout: 5000 });
  const confirm = page.getByRole('dialog', { name: 'End terminal?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await check()).turn_id, first.turn_id);
  assert.equal(frame.input, false);
  modelState.finished = true;
  modelState.pending.answer();
  await until(async () => !(await check()), 'release first turn');
  await expect(chat.getByText('SHARED DONE', { exact: true }).first()).toBeVisible();
  await chat.locator('[data-flower-chat-context-chip="true"]').first().click({ timeout: 5000 });
  await expect(preview).toBeVisible();
  assert.equal(await preview.textContent(), sentText);
  await expect(page.getByRole('button', { name: 'Refresh snapshot' })).toHaveCount(0);
  await dismiss();
  report.checks.push('read-only message history matches the composer preview after the terminal changes');
  // Leaving a draft and returning to it must preserve the text without creating a turn.
  const history = panel.locator('[data-redi-header="' + id + '"] .tr-history button');
  const newChat = async () => {
    await history.click();
    await page.getByRole('menuitem', { name: 'New chat', exact: true }).first().click();
    await expect(chat.getByRole('button', { name: text, exact: true })).toBeVisible();
  };
  await newChat();
  await expect(chip).toHaveCount(1);
  await chat.locator('.flower-composer-reference-chip-remove').click();
  // Scroll the original marker into history and leave a full viewport of known selectable rows.
  await sendTerminalCommand(page, 'for i in {37..94}; do echo "sample $i"; done; echo END-OF-SCREEN; printf ok > drag-ready', created.runtime);
  await until(async () => (await readFile(path.join(workspace, 'drag-ready'), 'utf8').catch(() => '')) === 'ok', 'drag rows');
  await expect(created.runtime).toHaveAttribute('data-terminal-is-controller', 'true');
  // Drag actual rendered text, then resolve a selection without invoking the context menu.
  const grid = await originalCanvas.evaluate(el => ({ x: el.getBoundingClientRect().left, y: el.getBoundingClientRect().top,
    w: Number(el.dataset.terminalCellWidth), h: Number(el.dataset.terminalCellHeight) }));
  const line = grid.y + grid.h * 5.5;
  await page.mouse.move(grid.x + 1, line);
  await page.mouse.down();
  await page.mouse.move(grid.x + grid.w * 15, line, { steps: 6 });
  await page.mouse.up();
  await page.screenshot({ path: path.join(output, 'terminal-drag.png'), animations: 'disabled' });
  await editor.click();
  await page.keyboard.type('@selection');
  await page.getByRole('option', { name: /Selection/ }).click({ timeout: 4000 });
  await chip.click();
  await expect(preview).toHaveText(/^sample [0-9]+$/);
  const selectionText = await preview.textContent();
  await dismiss();
  await page.mouse.click(grid.x + 1, line);
  await page.mouse.wheel(0, -3200);
  await expect(created.runtime).toHaveAttribute('data-terminal-history-projected', 'true');
  await editor.click();
  await page.keyboard.type('@history');
  await page.getByRole('option', { name: /Visible history/ }).click({ timeout: 4000 });
  await expect(chip).toHaveCount(2);
  await chip.last().click();
  await expect(preview).toContainText('BEFORE-REFERENCE');
  const historyText = await preview.textContent();
  assert(!historyText.includes('END-OF-SCREEN'));
  await dismiss();
  await page.mouse.move(grid.x + 2, line);
  await page.mouse.wheel(0, 3200);
  await expect(created.runtime).toHaveAttribute('data-terminal-history-projected', 'false');
  report.checks.push('new chat captures again, @selection reads dragged text, @history reads only the visible history');
  await editor.fill('Keep this unsent draft.');
  await history.click();
  await page.getByRole('menuitem').nth(1).click();
  await expect(chat.getByText('SHARED DONE', { exact: true }).first()).toBeVisible();
  await newChat();
  await expect(editor).toHaveValue('Keep this unsent draft.');
  await expect(chip).toHaveCount(2);
  await history.click();
  await page.getByRole('menuitem').nth(1).click();
  await expect(chat.getByText('SHARED DONE', { exact: true }).first()).toBeVisible();
  await status.click();
  const option = chat.locator('.flower-status-panel input[role="switch"]');
  await expect(option).toBeChecked();
  await chat.locator('.flower-status-panel .tr-share-option').click();
  await expect(option).not.toBeChecked();
  await status.click();
  await editor.fill('Continue without the screen.');
  modelState.finished = false;
  modelState.pending = null;
  await chat.locator('[data-flower-primary-action="send"]').click({ timeout: 6000 });
  await until(() => modelState.pending, 'plain message');
  const { current } = await api('/_redeven_proxy/api/ai/threads/' + first.thread_id);
  assert(current.turn_id && current.turn_id !== first.turn_id && current.activity !== 'idle');
  assert(!(await check()));
  modelState.finished = true;
  modelState.pending.answer();
  await until(
    async () => (await api('/_redeven_proxy/api/ai/threads/' + first.thread_id)).current.activity === 'idle',
    'plain turn completion',
  );
  report.checks.push(
    'unshared terminal, four edges, live palette changes, retained draft, first frame, cancelled close, draft switching, chat-only continuation in the same thread',
  );
  const sendSnapshotOnly = async (expected) => {
    modelState.finished = false;
    modelState.pending = null;
    await chat.locator('[data-flower-primary-action="send"]').click({ timeout: 6000 });
    await until(() => modelState.pending, 'snapshot without live access');
    assert(!(await check()));
    assert(!modelState.pending.context.includes('terminal_ref=' + id));
    assert(!modelState.pending.context.includes('LATER-OUTPUT'));
    const compared = compareTerminalReferences(expected);
    modelState.finished = true;
    modelState.pending.answer();
    await expect(chat.getByText('SHARED DONE', { exact: true }).first()).toBeVisible();
    return compared;
  };
  await newChat();
  await expect(chip).toHaveCount(2);
  report.excerpts = await sendSnapshotOnly([selectionText, historyText]);
  await newChat();
  await expect(chip).toHaveCount(1);
  await chip.click();
  await expect(preview).toContainText('END-OF-SCREEN');
  const automaticText = await preview.textContent();
  await dismiss();
  await sendTerminalCommand(page, 'echo LATER-OUTPUT; printf ok > later-ready', created.runtime);
  await until(async () => (await readFile(path.join(workspace, 'later-ready'), 'utf8').catch(() => '')) === 'ok', 'later output');
  await editor.fill('Explain the original output.');
  report.automatic = await sendSnapshotOnly([automaticText]);
  report.checks.push('exact model input for restored selection, visible history and unmodified automatic snapshot with live sharing off');
}
async function showTerminals(page) {
  const toggle = page.locator('.flower-thread-status-toggle:visible').first();
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.locator('[data-status-terminals]:visible')).toBeVisible();
  await expect(page.locator('[data-thread-terminal], .rt-strip')).toHaveCount(0);
}
async function attach() {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    storageState: await client.storageState(),
    viewport: { width: 1440, height: 940 },
    locale: 'en-US',
  });
  ({ page } = await openEnvPage(context, new URL('/_redeven_proxy/env/', origin).href));
  const panel = await selectSurface(page, 'panel');
  const surface = await activateSession(panel, terminal);
  await expect(panel.locator('[data-terminal-control="redi"]').first()).toBeVisible();
  return { panel, surface };
}
try {
  // Keep the control socket under this run even when the absolute state path is too long.
  const projectRoot = process.env.FLOEGENCE_TEST_PROJECT_ROOT;
  if (projectRoot && Buffer.byteLength(path.join(state, 'local-environment/runtime/control.sock')) > 100) {
    await mkdir(state, { mode: 0o700 });
    const alias = path.join(projectRoot, '.' + crypto.randomUUID().slice(0, 7));
    await symlink(state, alias);
    stateAlias = alias;
  }
  await mkdir(workspace);
  execFileSync('go', ['build', '-tags', 'floeterm_native', '-o', binary, './cmd/redeven'], {
    cwd: root,
    env: { ...process.env, GOWORK: 'off' },
  });
  await installReDevPluginRuntimeFixture(temp);
  // This standalone Runtime needs the same validation command as the bundle
  // for real preference updates. Keep all generated resources in the run.
  buildSync({
    entryPoints: [path.join(import.meta.dirname, 'themeCommand.ts')],
    outfile: path.join(temp, 'themeCommand.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    tsconfigRaw: {},
    nodePaths: [path.resolve(import.meta.dirname, '../node_modules')],
  });
  await copyFile(path.join(import.meta.dirname, 'redevenComputerHost.mjs'), path.join(temp, 'redevenComputerHost.mjs'));
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  report.ports.push(provider.address().port);
  await start();
  await stop();
  const cfg = path.join(state, 'local-environment/config.json');
  const config = JSON.parse(await readFile(cfg, 'utf8'));
  config.agent_home_dir = workspace;
  await writeFile(cfg, JSON.stringify(config));
  await start();
  const model = await configureSharedModel(api, provider.address().port);
  const threads = '/_redeven_proxy/api/ai/threads';
  const { thread } = await api(threads, 'POST', {
    client_request_id: 'shared-create',
    title: 'Shared shell',
    model_id: model,
    permission_type: 'full_access',
    working_dir: workspace,
  });
  const route = threads + '/' + thread.thread_id;
  const generation = (await api('/_redeven_proxy/api/ai/storage-generation')).storage_generation;
  const current = await api(route + '/turns', 'POST', {
    client_request_id: 'shared-test',
    storage_generation: generation,
    input: { text: 'Use a shared terminal.' },
  });
  await until(() => modelState.pending, 'first request');
  terminal = (await next('floeterm_create_session', { title: 'Shared fixture' })).terminal_ref;
  const ref = { terminal_ref: terminal };
  const observe = () => next('floeterm_observe_screen', ref);
  const input = (frame, text, reject) =>
    next('floeterm_send_input', { ...ref, observation_ref: frame.observation_ref, text, submit: true }, reject);
  await delay(250);
  const first = await observe();
  assert.deepEqual([first.cols, first.rows], [80, 24]);
  await input(first, "shared=8372; printf 'OFFLINE-%s\\n' $shared");
  await delay(200);
  const saved = await observe();
  assert(saved.screen.join('\n').includes('OFFLINE-8372'));
  report.checks.push('no client, real shell and model-visible output');
  let { panel, surface } = await attach();
  await page.setViewportSize({ width: 1060, height: 736 });
  await delay(450);
  await input(saved, 'echo STALE > stale', true);
  const resized = await observe();
  const trace = await runtimeTrace(surface);
  assert.deepEqual(
    [resized.cols, resized.rows, resized.sequence],
    [trace.frame_cols, trace.frame_rows, trace.sequence],
  );
  assert.notEqual(resized.geometry_generation, saved.geometry_generation);
  assert(resized.screen.join('\n').includes('OFFLINE-8372'));
  report.checks.push('same presentation, human resize, stale write rejected');
  const traceAfter = await runtimeTrace(surface);
  assert.deepEqual(
    [resized.geometry_generation, resized.buffer, resized.content_epoch],
    [traceAfter.geometry_generation, traceAfter.buffer_kind, traceAfter.content_epoch],
  );
  const control = panel.locator('[data-terminal-control]').filter({ has: page.locator('[data-terminal-share="' + terminal + '"]') });
  const keyboard = surface.locator('[data-terminal-input-bridge]');
  await keyboard.focus();
  const ime = await page.context().newCDPSession(page);
  await ime.send('Input.imeSetComposition', { text: 'preedit', selectionStart: 7, selectionEnd: 7 });
  await expect(control).toHaveAttribute('data-user-input', 'true');
  const composing = await observe();
  assert(!composing.input && !composing.observation_ref && !composing.screen.join('\n').includes('preedit'));
  await ime.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await ime.detach();
  await control.locator('[data-terminal-share]').click();
  await page.getByRole('menuitem', { name: 'Allow Redi to type', exact: true }).click();
  await expect(control).not.toHaveAttribute('data-user-input', 'true');
  const prior = await observe();
  assert(prior.observation_ref && prior.observation_ref !== resized.observation_ref);
  report.checks.push('IME preedit blocks input without sharing its text, explicit release requires a fresh observation');
  await keyboard.focus();
  await page.keyboard.insertText('shared=241; printf ');
  await expect(control).toHaveAttribute('data-user-input', 'true');
  await input(prior, 'echo BLOCKED > blocked', true);
  const edit = await observe();
  assert.equal(edit.input, false);
  assert.equal(edit.control, 'user_input');
  assert(!edit.observation_ref && edit.screen.join('\n').includes('shared=241; printf'));
  const extra = (await next('floeterm_create_session', { title: 'Shared fixture' })).terminal_ref;
  const sibling = { terminal_ref: extra };
  const second = await until(async () => {
    const frame = await next('floeterm_observe_screen', sibling);
    return frame.observation_ref && frame.screen.some((line) => line.trim()) && frame;
  }, 'sibling prompt');
  await next('floeterm_send_input', {
    ...sibling, observation_ref: second.observation_ref, text: 'printf sibling > parallel', submit: true,
  });
  const result = (file) => readFile(path.join(workspace, file), 'utf8').catch(() => '');
  await until(async () => (await result('parallel')) === 'sibling', 'independent sibling write');
  assert.equal((await observe()).input, false);
  await expect(keyboard).toBeFocused();
  await page.keyboard.insertText("'USER-%s\\n' $shared");
  await page.keyboard.press('Enter');
  const humanFrame = await until(async () => {
    const frame = await observe();
    return frame.observation_ref && frame.screen.join('\n').includes('USER-241') && frame;
  }, 'authorized shell prompt after user submission');
  await input(humanFrame, "printf 'REDI-%s\\n' $shared; shared=8372");
  const reply = await until(async () => {
    const frame = await observe();
    return frame.screen.join('\n').includes('REDI-241') && frame;
  }, 'Redi sees and uses human changes');
  await expect(surface).toHaveAttribute('data-terminal-presentation-sequence', String(reply.sequence));
  await expect(keyboard).toBeFocused();
  const cooperating = (await api(route)).current;
  assert.equal(cooperating.turn_id, current.turn_id);
  assert.equal(cooperating.pause_count ?? 0, 0);
  report.checks.push('same turn alternates keyboard and Redi, half-line blocks stale writes while a sibling remains writable');
  const permissions = control.locator('[data-terminal-share]');
  await permissions.click();
  await page.getByRole('menuitem', { name: 'View only', exact: true }).click();
  await expect(control).toHaveAttribute('data-terminal-control', 'human');
  await input(reply, 'echo BLOCKED > blocked', true);
  await sendTerminalCommand(page, 'printf user > view-only', surface);
  await until(async () => (await result('view-only')) === 'user', 'keyboard remains available while read only');
  const restricted = await observe();
  assert(!restricted.observation_ref && !restricted.input);
  await permissions.click();
  await page.getByRole('menuitem', { name: 'Allow input', exact: true }).click();
  await expect(control).toHaveAttribute('data-terminal-control', 'redi');
  assert((await observe()).observation_ref);
  report.checks.push('view-only revokes pending write, keeps user input and requires explicit permission to restore');
  await page.screenshot({ path: path.join(output, 'sharing.png') });
  const before = await observe();
  await panel.getByRole('button', { name: 'Pause Redi' }).first().click();
  await expect(panel.locator('[data-terminal-control="human"]').first()).toBeVisible();
  const pausedAt = modelState.step;
  await until(async () => {
    const snapshot = (await api(route)).current;
    return (
      snapshot.turn_id === current.turn_id && snapshot.pause_count === 1 && !snapshot.pausing && !modelState.pending
    );
  }, 'paused turn');
  await sendTerminalCommand(page, "printf 'HUMAN-%s\\n' $shared", surface);
  await delay(250);
  assert.equal(modelState.step, pausedAt);
  await panel.locator('[data-terminal-control="human"] button').first().click();
  await page.getByRole('menuitem', { name: 'Give back and resume', exact: true }).first().click();
  await until(() => modelState.pending?.context.includes('control=returned'), 'new model request');
  assert.equal(modelState.step, pausedAt + 1);
  const human = await observe();
  assert(human.observation_ref && human.screen.join('\n').includes('HUMAN-8372'));
  await input(before, 'echo LATE > late', true);
  await expect(panel.locator('[data-terminal-control="redi"]').first()).toBeVisible();
  await input(before, 'echo REPLAY > replay', true);
  report.checks.push('takeover, human keyboard, return, one-use input');
  await browser.close();
  browser = undefined;
  await delay(400);
  const detached = await observe();
  assert.deepEqual([detached.cols, detached.rows], [resized.cols, resized.rows]);
  await input(detached, "printf 'DETACHED-%s\\n' $shared");
  await delay(200);
  assert((await observe()).screen.join('\n').includes('DETACHED-8372'));
  ({ panel, surface } = await attach());
  await delay(250);
  const rejoined = await observe();
  assert.equal(rejoined.sequence, (await runtimeTrace(surface)).sequence);
  assert(rejoined.screen.join('\n').includes('DETACHED-8372'));
  report.checks.push('closed browser, retained geometry, same shell on reconnect');
  const historical = await api(route + '/tool-preview', 'POST', {
    turn_id: current.turn_id,
    run_id: current.run_id,
    tool_call_id: 'tool-4',
  });
  assert.deepEqual(JSON.parse(historical.rows[0].content).data, saved);
  await panel.getByRole('button', { name: 'Collaborating', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Open chat', exact: true }).click();
  {
    await showTerminals(page);
    const list = page.locator('[data-status-terminals="' + thread.thread_id + '"]:visible');
    await expect(list.locator('[data-status-terminal]')).toHaveCount(2);
    const item = (id) => list.locator('[data-status-terminal="' + id + '"]');
    const live = (id) => page.locator('[data-terminal-preview="' + id + '"]');
    for (const id of [terminal, extra]) await expect(item(id)).toContainText(id.slice(-6));
    await page.screenshot({ path: path.join(output, 'terminal-list.png'), animations: 'disabled' });
    await item(terminal).click();
    await expect(live(terminal).locator('canvas')).toBeVisible();
    await page.screenshot({ path: path.join(output, 'thread-terminals.png'), animations: 'disabled' });
    await page.locator('.rt-window [data-floe-floating-window-control="close"]').click();
    await showTerminals(page);
    await item(extra).click();
    await expect(live(extra).locator('canvas')).toBeVisible();
    await live(extra).getByRole('button', { name: 'Use here', exact: true }).click();
    const floatingKeyboard = live(extra).locator('[data-terminal-input-bridge]');
    await expect(floatingKeyboard).toBeFocused();
    await page.keyboard.insertText('printf shared > floating');
    await expect(live(extra).getByRole('button', { name: 'Allow Redi to type' })).toBeVisible();
    assert.equal((await next('floeterm_observe_screen', sibling)).input, false);
    assert((await observe()).observation_ref);
    await page.keyboard.press('Enter');
    await until(async () => (await result('floating')) === 'shared', 'floating keyboard command');
    await until(async () => (await next('floeterm_observe_screen', sibling)).observation_ref, 'floating shell ready');
    assert.equal((await api(route)).current.pause_count ?? 0, 0);
    await expect(floatingKeyboard).toBeFocused();
    report.checks.push('floating collaboration protects the active edit and preserves the other terminal and keyboard focus');
    await live(extra).getByRole('button', { name: 'Stop sharing' }).click();
    await until(
      () => modelState.pending?.context.includes('terminal_ref=' + extra + ' status=sharing_stopped'),
      'sibling stopped',
    );
    await expect(live(extra)).toHaveCount(0);
    await showTerminals(page);
    await expect(item(extra)).toContainText('Sharing stopped');
    await expect(list.locator('[data-share-again="' + extra + '"]')).toBeVisible();
    await expect(item(terminal)).toBeVisible();
    await page.locator('.flower-thread-status-toggle:visible').first().click();
    report.checks.push('two exact terminal targets in one thread, original survives revocation of its sibling');
  }
  await page
    .getByText(/\d+ tool calls/)
    .first()
    .click({ timeout: 5000 });
  const row = page.locator('[data-flower-activity-item-id]').filter({ hasText: 'Shared operation 4' }).first();
  await row.locator('[data-flower-disclosure-trigger]').first().click({ timeout: 5000 });
  const preview = row.locator('[data-terminal-observation]');
  await expect(preview).toBeVisible();
  assert.equal(await preview.textContent(), saved.screen.join('\n'));
  await preview.scrollIntoViewIfNeeded();
  await expect.poll(async () => preview.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(50);
  await page.screenshot({ path: path.join(output, 'chat.png'), animations: 'disabled' });
  await row.locator('[data-shared-terminal]').click({ timeout: 5000 });
  panel = page.locator('[data-terminal-panel-variant="panel"]:visible').last();
  surface = panel.locator('[data-terminal-runtime-session="' + terminal + '"]');
  await expect(surface).toBeVisible();
  report.checks.push('chat screen matches model and links to exact shell');
  await panel.locator('[data-terminal-control] [data-terminal-share]').first().click();
  await page.getByRole('menuitem', { name: 'Stop sharing' }).first().click();
  await expect(panel.locator('[data-terminal-control]')).toHaveCount(0);
  await until(
    () => modelState.pending?.context.includes('terminal_ref=' + terminal + ' status=sharing_stopped'),
    'stop reported',
  );
  await next('floeterm_observe_screen', ref, true);
  await input(rejoined, 'echo REVOKED > revoked', true);
  const share = panel.locator('[data-terminal-share="' + terminal + '"]');
  await share.click();
  await page.getByRole('menuitem', { name: 'Ask below', exact: true }).click();
  await panel.locator('[data-redi-header="' + terminal + '"] .tr-history button').click();
  await page.getByRole('menuitem', { name: 'Connect to a running task' }).hover({ timeout: 5000 });
  await page.locator('.floe-floating-submenu:visible').getByRole('menuitem').first().click({ timeout: 5000 });
  await expect(panel.locator('[data-terminal-control="redi"]')).toBeVisible();
  await until(
    () => modelState.pending?.context.includes('terminal_ref=' + terminal + ' status=shared_again'),
    'explicit regrant reported',
  );
  const sharedByUser = await observe();
  assert.equal(sharedByUser.input, true);
  assert(sharedByUser.observation_ref && !('history_rows' in sharedByUser));
  await next('floeterm_observe_screen', { ...ref, history_offset: 0 }, true);
  const resumed = await observe();
  await input(resumed, "printf 'RESHARED-%s\\n' $shared");
  await delay(200);
  assert((await observe()).screen.join('\n').includes('RESHARED-8372'));
  report.checks.push('join running task with immediate input and no pre-share history');
  await panel.getByRole('button', { name: 'Pause Redi' }).first().click();
  await until(() => !modelState.pending, 'new pause before read-only release');
  await panel.locator('[data-terminal-control="human"] button').first().click();
  await page.getByRole('menuitem', { name: 'Keep keyboard · read only', exact: true }).first().click();
  await until(() => modelState.pending?.context.includes('control=read_only_continuation'), 'read-only release');
  const readOnly = await observe();
  assert.equal(readOnly.input, false);
  assert(!readOnly.observation_ref);
  await input(resumed, 'echo REPLAY > replay', true);
  report.checks.push('resume with human keyboard retained and no model input reference');
  for (const name of ['stale', 'late', 'replay', 'revoked', 'blocked'])
    await assert.rejects(readFile(path.join(workspace, name)), { code: 'ENOENT' });
  modelState.finished = true;
  modelState.pending.answer();
  await until(async () => (await api(route)).current.activity === 'idle', 'task completed');
  await expect(panel.locator('[data-terminal-control]')).toHaveCount(0);
  await sendTerminalCommand(page, 'echo alive > after-turn', surface);
  await until(
    async () => (await readFile(path.join(workspace, 'after-turn'), 'utf8').catch(() => '')) === 'alive\n',
    'user still owns shell',
  );
  report.checks.push('exact history, revocation, terminal survives turn');
  await panel
    .locator('[data-redi-header="' + terminal + '"] button')
    .last()
    .click();
  await expect(panel.locator('[data-terminal-redi="' + terminal + '"]')).toBeHidden();
  // Start the next turn through the actual Env App transport and close all
  // views before dispatching its first command. Previous grants must be gone.
  await page.getByRole('button', { name: 'Redi', exact: true }).first().click();
  await expect(page.getByText('SHARED DONE', { exact: true }).first()).toBeVisible();
  modelState.finished = false;
  modelState.pending = null;
  await page.locator('.flower-composer textarea:visible').fill('Use another shared terminal.');
  await page.locator('[data-flower-primary-action="send"]:visible').click();
  await until(() => modelState.pending, 'browser-initiated turn');
  await browser.close();
  browser = undefined;
  await next('floeterm_observe_screen', ref, true);
  terminal = (await next('floeterm_create_session', { title: 'Second shared fixture' })).terminal_ref;
  assert.notEqual(terminal, ref.terminal_ref);
  ref.terminal_ref = terminal;
  await delay(250);
  await input(await observe(), "printf 'HISTORY-%s\\n' {1..45}");
  await delay(200);
  const live = await observe();
  assert(live.screen.join('\n').includes('HISTORY-45') && live.history_rows > 0);
  const scrollback = await next('floeterm_observe_screen', { ...ref, history_offset: 0 });
  assert(!scrollback.observation_ref && scrollback.screen.includes('HISTORY-1'));
  ({ panel, surface } = await attach());
  const active = (await api(route)).current;
  await api(route + '/cancel', 'POST', {
    expected_turn_id: active.turn_id,
    expected_run_id: active.run_id,
    client_request_id: 'shared-stop',
  });
  await expect(panel.locator('[data-terminal-control]')).toHaveCount(0);
  await sendTerminalCommand(page, 'echo alive > after-cancel', surface);
  await until(
    async () => (await readFile(path.join(workspace, 'after-cancel'), 'utf8').catch(() => '')) === 'alive\n',
    'keyboard after cancellation',
  );
  report.checks.push('browser-initiated task, offline input, grant isolation, history, cancellation');
  await verifyNewConversation(panel);

  await browser.close();
  browser = undefined;
  await stop();
  await start();
  const stored = await api(route + '/tool-preview', 'POST', {
    turn_id: current.turn_id,
    run_id: current.run_id,
    tool_call_id: 'tool-4',
  });
  assert.deepEqual(JSON.parse(stored.rows[0].content).data, saved);
  assert.deepEqual((await api('/_redeven_proxy/api/ai/terminal-sharing', 'POST', { action: 'watch' })).sessions, {});
  report.checks.push('cold restart keeps confirmed observation and restores no control');
  report.passed = true;
} catch (error) {
  report.failure = error.stack;
  report.step = modelState.step;
  report.runtime_tail = log.slice(-1000);
  await page?.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await stop();
  provider.closeAllConnections();
  if (provider.listening) await new Promise((resolve) => provider.close(resolve));
  report.released = await Promise.all(
    report.ports.map(
      (port) =>
        new Promise((resolve) => {
          const client = createConnection(port, '127.0.0.1');
          client.once('error', (error) => resolve(error.code === 'ECONNREFUSED'));
          client.once('connect', () => {
            client.destroy();
            resolve(false);
          });
        }),
    ),
  );
  if (report.released.every(Boolean)) {
    if (stateAlias) {
      assert.equal(await readlink(stateAlias), state);
      await unlink(stateAlias);
    }
    await rm(temp, { recursive: true, force: true });
    report.cleaned = true;
  }
  await writeFile(path.join(output, 'shared-terminal.json'), JSON.stringify(report, null, 2));
  assert(report.cleaned);
  console.log(JSON.stringify(report.checks));
}
