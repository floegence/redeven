/* global window */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { activateSession, sendTerminalCommand, runtimeTrace } from './checkSemanticTerminalCarrier.mjs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium, expect } from 'playwright/test';
import { exerciseClientExit } from './sharedTerminalModel.mjs';

const issuer = process.argv[2];
const report = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  checks: [],
  connections: 0,
};
const bootstrap = await build({
  stdin: {
    contents: `
import { parseArtifact, createArtifactLease } from '@floegence/flowersec-core';
import { connectProxyBrowser } from '@floegence/flowersec-core/proxy';

window.openSession=async fixture=>{
 const lease=createArtifactLease(parseArtifact(fixture.envapp_proxy),async()=>{});
 const channel=await connectProxyBrowser(lease,{runtime:{externalOrigin:fixture.appOrigin}});
 window.api=async ({route,method,body})=>{
  const response=await channel.runtime.fetch(route,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,body:await response.text()};
 };
};`,
    resolveDir: path.resolve(import.meta.dirname, '..'),
  },
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
});
const output = process.env.FLOEGENCE_TEST_REPORTS;
let browser, page, app, panel, surface;
function acquisition(f) {
  const origin = f.controllerOrigin;
  const digest = (value) => createHash('sha256').update(value).digest('base64url');
  const artifact = f.envapp_rpc;
  const projection = JSON.stringify({
    scope: 'proxy.runtime',
    scope_version: 2,
    critical: true,
    payload: JSON.parse(f.scope),
  });
  const floe_app = 'com.floegence.redeven.agent';
  return {
    v: 1,
    connect_artifact: artifact,
    critical_scope_projection_json: projection,
    spend_scope: {
      v: 1,
      receipt: 'r1.test.' + randomBytes(32).toString('base64url'),
      artifact_digest_b64u: digest(artifact),
      projection_digest_b64u: digest(projection),
      launcher_origin: origin,
      runtime_origin: origin,
      app_origin: origin,
      consumer: 'trusted',
      target_binding: { v: 1, kind: 'env', env_public_id: f.env, floe_app, launcher_kind: 'env', launcher_id: f.env },
      expires_at: new Date(Date.now() + 90000).toISOString(),
    },
  };
}
const client = {
  async watch() {
    return (await client.api('/_redeven_proxy/api/ai/terminal-sharing', 'POST', { action: 'watch' })).sessions;
  },
  async open() {
    const response = await fetch(issuer + '/connect');
    assert(response.ok);
    const fixture = await response.json();
    browser = await chromium.launch({
      headless: true,
      args: ['--ignore-certificate-errors-spki-list=' + fixture.spki, '--redeven-cloud-terminal-acceptance'],
    });
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 940 } });
    await context.grantPermissions(['local-network-access'], { origin: fixture.controllerOrigin });
    page = await context.newPage();
    await page.route(fixture.controllerOrigin + '/launcher', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<html></html>' }),
    );
    await page.goto(fixture.controllerOrigin + '/launcher');
    await page.addScriptTag({ content: bootstrap.outputFiles[0].text });
    await page.evaluate((fixture) => window.openSession(fixture), {
      appOrigin: fixture.appOrigin,
      envapp_proxy: fixture.envapp_proxy,
    });
    app = await context.newPage();
    await app.addInitScript((env) => window.sessionStorage.setItem('redeven_env_public_id', env), fixture.env);
    const envelope = acquisition(fixture);
    let spent = false;
    await app.route('**/api/srv/v1/floeproxy/**', async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith('/entry')) return route.fulfill({ json: { data: { entry_ticket: 'fixture' } } });
      if (pathname.endsWith('/spend')) {
        const valid =
          !spent &&
          request.headers().authorization === 'Bearer ' + envelope.spend_scope.receipt &&
          request.postDataJSON().artifact_digest_b64u === envelope.spend_scope.artifact_digest_b64u;
        spent = true;
        return route.fulfill({ status: valid ? 204 : 403 });
      }
      return route.fulfill({
        json: {
          data: {
            status: 'online',
            public_id: fixture.env,
            namespace_public_id: fixture.namespace,
            name: 'Runtime',
            lifecycle_status: 'active',
            permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true, is_owner: true },
          },
        },
      });
    });
    await app.route('**/v1/connect/artifact/entry', (route) => route.fulfill({ json: envelope }));
    app.on('pageerror', (error) => console.error(error.message.slice(0, 200)));
    await app.goto(fixture.controllerOrigin + '/_redeven_proxy/env/');
    await app.getByRole('tab', { name: 'Activity', exact: true }).click();
    panel = app.locator('[data-terminal-panel-variant="panel"]:visible').last();
    await panel.waitFor({ timeout: 15000 });
    await expect.poll(() => spent).toBe(true);
    report.connections++;
  },
  async api(route, method = 'GET', body) {
    const response = await page.evaluate((args) => window.api(args), { route, method, body });
    assert(response.status < 300, route + ' ' + response.status + ' ' + response.body.slice(0, 320));
    return JSON.parse(response.body).data;
  },
  async revoke() {
    assert((await fetch(issuer + '/revoke')).ok);
  },
  async checkOtherMember(url, action, body, cancel) {
    await client.quit();
    await client.open();
    const { current, thread } = await client.api(url);
    assert(!current.interactions?.length && !thread?.waiting_prompt);
    for (const [route, payload] of [
      [url + action, body],
      [url + '/cancel', cancel],
    ]) {
      const denied = await page.evaluate((args) => window.api(args), { route, method: 'POST', body: payload });
      assert([400, 403, 404].includes(denied.status), route + ' ' + denied.status);
      assert.match(denied.body, /permission denied|not found|no rows/);
    }
    await client.quit();
    await client.open();
    report.checks.push('other RWX member cannot see, answer or cancel original owner interaction ' + action);
  },
  async attach(id) {
    surface = await activateSession(panel, id);
    await expect(panel.locator(`[data-terminal-shared] [data-terminal-share="${id}"]:visible`).first()).toBeVisible();
  },
  async compare(f) {
    await expect
      .poll(async () => {
        const t = await runtimeTrace(surface);
        return [t.sequence, t.frame_cols, t.frame_rows];
      })
      .toEqual([f.sequence, f.cols, f.rows]);
    await app.screenshot({ path: path.join(output, 'cloud-window-' + report.connections + '.png') });
  },
  async checkSubmission(route, body, receipt) {
    const replay = await client.api(route, 'POST', body);
    assert.equal(replay.turn_id, receipt.turn_id);
    assert.equal(replay.run_id, receipt.run_id);
    for (const [command, status] of [
      [{ ...body, submission_mode: 'queue' }, 409],
      [{ ...body, client_request_id: 'other-steer' }, 403],
    ]) {
      const denied = await page.evaluate((args) => window.api(args), { route, method: 'POST', body: command });
      assert.equal(denied.status, status);
    }
    report.checks.push('idle steering retry is idempotent and active steering and intent changes are denied');
  },
  async offline(tools) {
    for (const name of [
      'shared_terminal_observe_screen',
      'shared_terminal_send_input',
      'shared_terminal_create',
      'command_run',
      'file_read',
    ])
      assert(tools.includes(name), name + ' absent offline');
    report.checks.push('original authorized tool surface retained after client exit');
  },
  view: () => ({ app, panel }),
  async useAfterTask(id, command) {
    surface = await activateSession(panel, id);
    assert.equal(await panel.locator('[data-terminal-shared]').count(), 0);
    await app.screenshot({ path: path.join(output, 'after-task.png') });
    await sendTerminalCommand(app, command, surface);
  },
  async quit() {
    await browser.close();
    browser = undefined;
    await expect.poll(async () => (await fetch(issuer + '/detached')).json(), { timeout: 10000 }).toBe(true);
  },
  async typeCommand(terminal_ref, thread_id, turn_id) {
    const active = (await client.watch())[terminal_ref];
    assert(active.input && active.thread_id === thread_id && active.turn_id === turn_id);
    await sendTerminalCommand(app, "printf 'USER-%s-%s\\n' $shared $$", surface);
  },
};
try {
  await exerciseClientExit(client, report);
  await client.quit();
  report.passed = true;
} catch (error) {
  if (app && !app.isClosed()) {
    console.log((await app.locator('body').innerText()).slice(0, 550));
    await app.screenshot({ path: path.join(output, 'cloud-failed.png') });
  }
  throw error;
} finally {
  await browser?.close();
  console.log(JSON.stringify(report));
  if (process.env.FLOEGENCE_TEST_REPORTS)
    await writeFile(path.join(process.env.FLOEGENCE_TEST_REPORTS, 'cloud-exit.json'), JSON.stringify(report, null, 2));
}
