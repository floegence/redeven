import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { webkit } from 'playwright';
import { expect } from 'playwright/test';
import { openEnvPage, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.FLOEGENCE_TEST_RUN_DIR, 'docs-'));
const reports = process.env.FLOEGENCE_TEST_REPORTS;
const state = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, 'd' + path.basename(root).split('-').at(-1));
const result = {
  node: process.version,
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  checks: [],
  passed: false,
  cleaned: false,
};
const accessPassword = randomUUID();
let runtime,
  browser,
  linked = false,
  last;
const errors = [];
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = (page) => page.locator('.docs-body .ProseMirror');
const saved = (page) => expect(page.locator('.docs-status')).toHaveText('Saved', { timeout: 8000 });
const dialog = (page) => page.getByRole('dialog');
async function navigate(page) {
  await page.getByRole('tab', { name: 'Activity', exact: true }).click();
  await button(page.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Docs').click();
  await expect(page.locator('.docs-page')).toBeVisible({ timeout: 10000 });
}
async function signIn() {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 940 } });
  const { page, problems } = await openEnvPage(
    context,
    new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).toString(),
  );
  errors.push(problems.page);
  last = page;
  page.on('pageerror', (err) => console.log(err.message));
  page.on('response', (r) => {
    if (r.url().includes('/api/docs') && r.status() >= 400) console.log(r.request().method(), r.status());
  });
  page.setDefaultTimeout(10000);
  const password = page.locator('input[type=password]');
  await password.fill(accessPassword);
  await password.press('Enter');
  await expect(password).toHaveCount(0);
  await navigate(page);
  return page;
}
const requests = [];
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body);
  requests.push(payload);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const id = 'response-test';
  const reply = 'refined';
  const send = (value) => res.write('data: ' + JSON.stringify(value) + '\n\n');
  if (payload.messages) {
    const chunk = { id, model: 'studio', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000) };
    send({ ...chunk, choices: [{ index: 0, delta: { role: 'assistant', content: reply } }] });
    send({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  } else {
    send({ type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: reply });
    send({
      type: 'response.completed',
      response: {
        id,
        model: 'studio',
        status: 'completed',
        output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply }] }],
      },
    });
  }
  res.end('data: [DONE]\n\n');
});
try {
  await mkdir(path.join(root, 'state'));
  await symlink(path.join(root, 'state'), state);
  linked = true;
  runtime = await startRuntime(root, { accessPassword, stateRoot: state, protocol: 'http' });
  await new Promise((resolve, reject) => provider.once('error', reject).listen(0, '127.0.0.1', resolve));
  const profile = JSON.stringify({
    version: 1,
    current_model_id: 'local/studio',
    providers: [
      {
        id: 'local',
        type: 'openai_compatible',
        require_api_key: false,
        base_url: 'http://127.0.0.1:' + provider.address().port + '/v1',
        models: [{ model_name: 'studio', context_window: 65536, max_output_tokens: 4096, supports_tools: true }],
      },
    ],
  });
  const models = (...args) =>
    execFileSync(path.join(root, 'redeven'), ['models', ...args], {
      env: { ...process.env, HOME: path.join(root, 'home') },
      input: profile,
      encoding: 'utf8',
    });
  models('validate');
  const { revision } = JSON.parse(models('diff', '--state-root', state));
  models('apply', '--state-root', state, '--revision', revision);
  browser = await webkit.launch({ headless: true, downloadsPath: path.join(root, 'downloads') });
  result.browser = browser.version();
  const a = await signIn();
  const aside = a.locator('.docs-page aside');
  await button(aside, 'New document').click();
  await a.locator('.docs-title').fill('Quarterly planning');
  await editor(a).click();
  await a.keyboard.insertText('Private original passage');
  await saved(a);
  await button(a, 'Markdown').click();
  await expect(a.locator('.docs-source')).toHaveValue(/Private original passage/);
  await a.reload();
  await navigate(a);
  await expect(editor(a)).toContainText('Private original passage');
  result.checks.push('Create, automatic save, source, reopen');
  await editor(a)
    .locator('p')
    .evaluate((p) => {
      const text = p.firstChild;
      const s = globalThis.getSelection();
      s.setBaseAndExtent(text, 8, text, 16);
    });
  await expect.poll(() => a.evaluate(() => globalThis.getSelection().toString())).toBe('original');
  await button(a, 'Edit with Redi').click();
  await expect(dialog(a).locator('.docs-passage')).toHaveText('original');
  await dialog(a).locator('textarea').fill('Improve the adjective');
  await button(dialog(a), 'Generate suggestion').click();
  await expect(dialog(a).locator('ins')).toHaveText('refined');
  const turn = requests.find((req) => JSON.stringify(req).includes('Improve the adjective'));
  assert.ok(turn);
  assert.equal(turn.tools?.length ?? 0, 0);
  assert.ok(!JSON.stringify(turn).includes('Private'));
  await expect(editor(a)).toContainText('Private original passage');
  await button(dialog(a), 'Apply suggestion').click();
  await expect(editor(a)).toContainText('Private refined passage');
  await saved(a);
  result.checks.push('Redi sends only selection, no tools, review then replace');
  await button(a, 'Share').click();
  await button(dialog(a), 'Edit').click();
  await button(dialog(a), 'Create code').click();
  const invitation = dialog(a).getByRole('textbox');
  await invitation.waitFor();
  const code = await invitation.inputValue();
  await a.keyboard.press('Escape');
  await expect(dialog(a)).toHaveCount(0);
  const b = await signIn();
  await expect(b.locator('.docs-row')).toHaveCount(0);
  await button(b, 'Join with code').click();
  await dialog(b).getByRole('textbox').fill(code);
  await button(dialog(b), 'Join with code').click();
  await expect(editor(b)).toContainText('Private refined passage');
  await b.locator('.docs-title').fill('Updated from second device');
  await saved(b);
  await expect(a.locator('.docs-title')).toHaveValue('Updated from second device');
  result.checks.push('Isolated sessions and shared live changes');
  last = a;
  await button(a, 'Version history').click();
  await dialog(a).getByRole('button', { name: /#2\b/ }).click();
  await button(dialog(a), 'Restore #2').click();
  await expect(editor(b)).toContainText('Private original passage');
  result.checks.push('Restore published as a new revision');
  await button(a, 'Markdown').click();
  await a
    .locator('.docs-source')
    .fill(
      '## Agenda\n\n- [x] Confirm scope\n- [ ] Review the roadmap\n\n| Owner | Deliverable |\n| --- | --- |\n| Design | Prototype |\n| Engineering | Beta |\n\n> Next review on Friday.',
    );
  await button(a, 'Visual editor').click();
  await saved(a);
  await expect(editor(b).locator('h2')).toHaveText('Agenda');
  await expect(editor(a).locator('table')).toHaveCount(1);
  await a.screenshot({ path: path.join(reports, 'docs.png'), animations: 'disabled' });
  await Promise.all([a.locator('.docs-title').fill('First draft'), b.locator('.docs-title').fill('Second draft')]);
  await Promise.all([a.locator('.docs-title').press('Control+s'), b.locator('.docs-title').press('Control+s')]);
  await expect
    .poll(async () => (await a.locator('.docs-warning').count()) + (await b.locator('.docs-warning').count()))
    .toBe(1);
  const conflict = (await a.locator('.docs-warning').count()) ? a : b;
  const own = conflict === a ? 'First draft' : 'Second draft';
  await button(conflict.locator('.docs-warning'), 'Compare').click();
  await expect(dialog(conflict)).toContainText('First draft');
  await expect(dialog(conflict)).toContainText('Second draft');
  await button(dialog(conflict), 'Save as copy').click();
  await expect(dialog(conflict)).toHaveCount(0);
  await expect(conflict.locator('.docs-title')).toHaveValue(own);
  await expect(conflict.locator('.docs-row')).toHaveCount(2);
  await conflict
    .locator('.docs-row')
    .filter({ hasText: conflict === a ? 'Second draft' : 'First draft' })
    .click();
  await expect(conflict.locator('.docs-title')).not.toHaveValue(own);
  result.checks.push('GFM table and concurrent edits retained as a separate document');
  await button(a, 'Share').click();
  await button(dialog(a), 'Revoke all access').click();
  await expect(b.locator('.docs-retry')).toContainText('Access to this document ended.');
  await expect(editor(b)).toHaveCount(0);
  await a.keyboard.press('Escape');
  await a.setViewportSize({ width: 390, height: 780 });
  if (!(await editor(a).isVisible())) await a.locator('.docs-row').first().click();
  await expect(editor(a)).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'compact.png'), animations: 'disabled' });
  result.checks.push('Revocation and compact layout');
  assert.deepEqual(errors.flat(), []);
  result.passed = true;
} catch (e) {
  if (last && !last.isClosed() && !(await last.locator('input[type=password], [role=dialog] input').count()))
    await last.screenshot({ path: path.join(reports, 'failure.png') }).catch(() => {});
  throw e;
} finally {
  await browser?.close();
  await stopRuntime(runtime);
  if (provider.listening) {
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
  }
  if (!runtime || runtime.state.exited) {
    if (linked) await unlink(state);
    await rm(root, { recursive: true, force: true });
    result.cleaned = true;
  }
  await writeFile(path.join(reports, 'docs.json'), JSON.stringify(result, null, 2));
  console.log(result);
  assert.equal(result.cleaned, true);
}
