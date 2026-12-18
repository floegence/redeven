#!/usr/bin/env node
// Real Env App, live PTY and model-facing Responses API. No provider credentials.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, request } from 'playwright';
import { expect } from 'playwright/test';
import { installReDevPluginRuntimeFixture } from './redevpluginRuntimeFixture.mjs';
import {
  openEnvPage,
  activateSession,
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
  step = 0,
  pending,
  log = '';
let finished = false,
  client;
const password = crypto.randomUUID();
const provider = createServer(async (req, res) => {
  try {
    if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'gpt-5-mini' }] }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks));
    res.setHeader('Content-Type', 'text/event-stream');
    const event = (data) => res.write('data: ' + JSON.stringify(data) + '\n\n');
    const complete = (item) => {
      event({
        type: 'response.completed',
        response: {
          id: 'shared-' + step,
          status: 'completed',
          output: [item],
          usage: { input_tokens: 200, output_tokens: 30, total_tokens: 230 },
        },
      });
      res.end();
    };
    const answer = () => {
      event({ type: 'response.output_text.delta', delta: 'SHARED DONE' });
      complete({
        type: 'message',
        id: 'msg-' + step,
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: 'SHARED DONE', annotations: [] }],
      });
    };
    if (!input.tools?.length || finished) {
      answer();
      return;
    }
    assert(
      input.tools.some((tool) => tool.name === 'terminal_create_session'),
      'Missing shared tools ' + input.tools.map((t) => t.name).join(' '),
    );
    step++;
    const output = [...input.input].reverse().find((item) => item.type === 'function_call_output')?.output;
    const call = (name, args) => {
      const id = 'tool-' + step;
      const item = {
        type: 'function_call',
        name,
        id,
        call_id: id,
        arguments: JSON.stringify({ description: 'Shared operation ' + step, ...args }),
      };
      event({ type: 'response.output_item.added', output_index: 0, item });
      event({ type: 'response.output_item.done', output_index: 0, item });
      complete(item);
    };
    pending = { call, answer, output };
  } catch (error) {
    report.provider_error = error.stack;
    res.destroy();
  }
});
async function until(read, label, timeout = 25000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    assert(!runtime || (runtime.exitCode === null && runtime.signalCode === null), 'Runtime exited: ' + log.slice(-900));
    assert(!report.provider_error, report.provider_error);
    const value = await read();
    if (value) return value;
    await delay(50);
  }
  throw new Error('Timed out: ' + label + ' at step ' + step);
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
      state,
      '--local-ui-bind',
      '127.0.0.1:0',
      '--presentation',
      'machine',
      '--startup-report-file',
      startup,
    ],
    {
      cwd: workspace,
      env: { ...process.env, HOME: workspace, GOWORK: 'off', SHELL: '/bin/bash', REDEVEN_LOCAL_UI_PASSWORD: password },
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
  const current = pending;
  pending = null;
  current.call(name, args);
  await until(() => pending, name);
  const payload = JSON.parse(pending.output.replace(/^ERROR: /, ''));
  if (rejected) {
    assert(payload.error || payload.status === 'error', 'Rejected input expected: ' + pending.output);
    return;
  }
  assert(payload.data && !payload.error, name + ' ' + pending.output.slice(0, 400));
  return payload.data;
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
  await mkdir(workspace);
  execFileSync('go', ['build', '-tags', 'floeterm_native', '-o', binary, './cmd/redeven'], {
    cwd: root,
    env: { ...process.env, GOWORK: 'off' },
  });
  await installReDevPluginRuntimeFixture(temp);
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  report.ports.push(provider.address().port);
  await start();
  await stop();
  const cfg = path.join(state, 'local-environment/config.json');
  const config = JSON.parse(await readFile(cfg, 'utf8'));
  config.agent_home_dir = workspace;
  await writeFile(cfg, JSON.stringify(config));
  await start();
  const model = 'fixture/gpt-5-mini';
  await api('/_redeven_proxy/api/ai/provider_bundle', 'PUT', {
    model_profile: {
      current_model_id: model,
      providers: [
        {
          id: 'fixture',
          name: 'Shared shell',
          type: 'openai',
          base_url: 'http://127.0.0.1:' + provider.address().port + '/v1',
          models: [
            { model_name: 'gpt-5-mini', input_modalities: ['text'], context_window: 128000, max_output_tokens: 8192 },
          ],
        },
      ],
    },
    provider_api_key_patches: [{ provider_id: 'fixture', api_key: 'qualification-only' }],
    web_search_provider_key_patches: [],
  });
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
  await until(() => pending, 'first request');
  terminal = (await next('terminal_create_session', { title: 'Shared fixture' })).terminal_ref;
  const ref = { terminal_ref: terminal };
  const observe = () => next('terminal_observe', ref);
  const input = (frame, text, reject) =>
    next('terminal_input', { ...ref, observation_ref: frame.observation_ref, text, submit: true }, reject);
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
  assert.deepEqual([resized.cols, resized.rows, resized.sequence], [trace.frame_cols, trace.frame_rows, trace.sequence]);
  assert.notEqual(resized.geometry_generation, saved.geometry_generation);
  assert(resized.screen.join('\n').includes('OFFLINE-8372'));
  report.checks.push('same presentation, human resize, stale write rejected');
  const traceAfter = await runtimeTrace(surface);
  assert.deepEqual(
    [resized.geometry_generation, resized.buffer, resized.content_epoch],
    [traceAfter.geometry_generation, traceAfter.buffer_kind, traceAfter.content_epoch],
  );
  await sendTerminalCommand(page, 'echo BLOCKED > blocked', surface);
  await page.screenshot({ path: path.join(output, 'sharing.png') });
  const before = await observe();
  await panel.getByRole('button', { name: 'Take over' }).first().click();
  await expect(panel.locator('[data-terminal-control="human"]').first()).toBeVisible();
  await input(before, 'echo LATE > late', true);
  await sendTerminalCommand(page, "printf 'HUMAN-%s\\n' $shared", surface);
  await delay(250);
  const human = await observe();
  assert(!human.observation_ref && human.screen.join('\n').includes('HUMAN-8372'));
  await panel.getByRole('button', { name: 'Redi viewing' }).first().click();
  await page.getByRole('button', { name: 'Allow input' }).click();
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
  await panel.getByRole('button', { name: 'Redi typing' }).first().click();
  await page.getByRole('button', { name: 'Open chat', exact: true }).click();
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
  await panel.getByRole('button', { name: 'Redi typing' }).first().click();
  await page.getByRole('button', { name: 'Stop sharing' }).click();
  await expect(panel.locator('[data-terminal-control]')).toHaveCount(0);
  await next('terminal_observe', ref, true);
  await input(rejoined, 'echo REVOKED > revoked', true);
  const share = panel.locator('[data-terminal-share="' + terminal + '"]');
  await share.click();
  await page.getByRole('button', { name: 'View only', exact: true }).click({ timeout: 5000 });
  await expect(panel.locator('[data-terminal-control="human"]')).toBeVisible();
  const sharedByUser = await observe();
  assert.equal(sharedByUser.input, false);
  assert(!sharedByUser.observation_ref && !('history_rows' in sharedByUser));
  await next('terminal_observe', { ...ref, history_offset: 0 }, true);
  await panel.getByRole('button', { name: 'Redi viewing' }).first().click();
  await page.getByRole('button', { name: 'Allow input' }).click();
  await expect(panel.locator('[data-terminal-control="redi"]')).toBeVisible();
  const resumed = await observe();
  await input(resumed, "printf 'RESHARED-%s\\n' $shared");
  await delay(200);
  assert((await observe()).screen.join('\n').includes('RESHARED-8372'));
  report.checks.push('existing session shared view-only, no history, explicit keyboard grant');
  for (const name of ['stale', 'late', 'replay', 'revoked', 'blocked'])
    await assert.rejects(readFile(path.join(workspace, name)), { code: 'ENOENT' });
  finished = true;
  pending.answer();
  await until(async () => (await api(route)).current.activity === 'idle', 'task completed');
  await expect(panel.locator('[data-terminal-control]')).toHaveCount(0);
  await sendTerminalCommand(page, 'echo alive > after-turn', surface);
  await until(
    async () => (await readFile(path.join(workspace, 'after-turn'), 'utf8').catch(() => '')) === 'alive\n',
    'user still owns shell',
  );
  report.checks.push('exact history, revocation, terminal survives turn');
  // Start the next turn through the actual Env App transport and close all
  // views before dispatching its first command. Previous grants must be gone.
  await page.getByRole('button', { name: 'Redi', exact: true }).first().click();
  await expect(page.getByText('SHARED DONE', { exact: true }).first()).toBeVisible();
  finished = false;
  pending = null;
  await page.locator('.flower-composer textarea:visible').fill('Use another shared terminal.');
  await page.locator('[data-flower-primary-action="send"]:visible').click();
  await until(() => pending, 'browser-initiated turn');
  await browser.close();
  browser = undefined;
  await next('terminal_observe', ref, true);
  terminal = (await next('terminal_create_session', { title: 'Second shared fixture' })).terminal_ref;
  assert.notEqual(terminal, ref.terminal_ref);
  ref.terminal_ref = terminal;
  await delay(250);
  await input(await observe(), "printf 'HISTORY-%s\\n' {1..45}");
  await delay(200);
  const live = await observe();
  assert(live.screen.join('\n').includes('HISTORY-45') && live.history_rows > 0);
  const scrollback = await next('terminal_observe', { ...ref, history_offset: 0 });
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
  report.step = step;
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
    await rm(temp, { recursive: true, force: true });
    report.cleaned = true;
  }
  await writeFile(path.join(output, 'shared-terminal.json'), JSON.stringify(report, null, 2));
  assert(report.cleaned);
  console.log(JSON.stringify(report.checks));
}
