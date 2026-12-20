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
const chatPrompt = 'Prepare a document for the Atlas launch review.';
const followup = 'Suggest a second revision of Atlas launch.';
const calls = [];
let documentID;
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body);
  requests.push(payload);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const id = randomUUID();
  let reply = 'refined';
  const send = (value) => res.write('data: ' + JSON.stringify(value) + '\n\n');
  const messages = JSON.stringify(payload.messages ?? payload.input ?? []).replace(/\\+"/g, '"');
  if (!payload.tools?.length) {
    if (messages.includes('Rewrite both paragraphs')) reply = 'Revised first.\n\nMiddle stays.\n\nRevised last.';
    else if (messages.includes('Prefer refined')) reply = 'refined';
    else if (messages.includes('Improve the adjective')) reply = 'careful';
    else if (messages.includes('Which word is selected?')) reply = 'The selected word is original.';
    else if (messages.includes('Pause this response')) return;
  }
  if (payload.tools?.length && messages.includes(chatPrompt)) {
    const names = payload.tools.map((tool) => (tool.function ?? tool).name).filter((name) => name?.startsWith('docs_'));
    result.chatTools = names;
    const emitTool = (name, args) => {
      calls.push(name);
      const call = { name, arguments: JSON.stringify(args) };
      if (payload.messages) {
        const chunk = { id, model: 'studio', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000) };
        send({
          ...chunk,
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: call }] },
            },
          ],
        });
        send({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
      } else {
        const item = { ...call, type: 'function_call', id, call_id: id };
        for (const type of ['response.output_item.added', 'response.output_item.done'])
          send({ type, output_index: 0, item });
        send({ type: 'response.completed', response: { id, model: 'studio', status: 'completed', output: [item] } });
      }
      res.end('data: [DONE]\n\n');
    };
    result.calls = calls;
    if (names.includes('docs_create')) {
      if (!calls.length)
        return emitTool('docs_create', {
          request_id: 'atlas-launch',
          title: 'Atlas launch',
          markdown: '## Checklist\n\nReview the draft with the team.',
        });
      documentID ??= messages.match(/"document_id"\s*:\s*"([0-9a-f-]{36})"/)?.[1];
      if (calls.length === 1 && documentID) return emitTool('docs_find', { query: 'Atlas' });
      if (calls.length === 2 && messages.includes('"documents"'))
        return emitTool('docs_read', { document_id: documentID });
      if (calls.length === 3 && messages.includes('"markdown"') && messages.includes('"updated_unix_ms"'))
        return emitTool('docs_propose', {
          document_id: documentID,
          revision: 1,
          markdown: '## Schedule\n\nReview the release plan with the team.',
        });
      if (messages.includes(followup) && calls.length === 4) return emitTool('docs_read', { document_id: documentID });
      if (messages.includes(followup) && calls.length === 5 && /"revision"\s*:\s*2/.test(messages))
        return emitTool('docs_propose', {
          document_id: documentID,
          revision: 2,
          old_string: 'release plan',
          new_string: 'final proposal',
        });
      result.reviewRequired = /"review_required"\s*:\s*true/.test(messages) && /"applied"\s*:\s*false/.test(messages);
    }
  }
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
  await editor(a).focus();
  await editor(a)
    .locator('p')
    .evaluate((p) => {
      const text = p.firstChild;
      const s = globalThis.getSelection();
      s.setBaseAndExtent(text, 8, text, 16);
    });
  await expect.poll(() => a.evaluate(() => globalThis.getSelection().toString())).toBe('original');
  const toolbar = a.locator('.docs-selection');
  const side = a.locator('.docs-redi');
  const input = side.locator('textarea');
  await expect(toolbar).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'selection.png') });
  await button(toolbar, 'Polish').click();
  await expect(input).toHaveValue(/Polish/);
  await expect(side.locator('.docs-passage')).toHaveText('original');
  await expect(side.locator('.docs-passage')).toBeVisible();
  await button(side, 'Ask').click();
  await input.fill('Which word is selected?');
  await input.press('Enter');
  await expect(side.locator('.docs-answer')).toHaveText('The selected word is original.');
  await expect(button(side, 'Apply suggestion')).toHaveCount(0);
  await input.press('Escape');
  await expect(side).not.toBeVisible();
  await a.locator('.docs-ask').click();
  await expect(side.locator('.docs-answer')).toContainText('original');
  await button(side, 'Edit').click();
  await input.fill('Improve the adjective');
  await button(side, 'Generate suggestion').click();
  await expect(side.locator('ins')).toHaveText('careful');
  await input.fill('Prefer refined');
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  await expect(side.locator('.docs-user-turn')).toHaveCount(2);
  await input.dispatchEvent('compositionend');
  await input.fill('Prefer refined');
  await input.press('Enter');
  await expect(side.locator('ins')).toHaveText('refined');
  const refinement = requests.find((req) => JSON.stringify(req).includes('Prefer refined'));
  assert.ok(JSON.stringify(refinement).includes('careful'));
  assert.ok(!JSON.stringify(refinement).includes('Private'));
  const turn = requests.find((req) => JSON.stringify(req).includes('Improve the adjective'));
  assert.ok(turn);
  assert.equal(turn.tools?.length ?? 0, 0);
  assert.ok(!JSON.stringify(turn).includes('Private'));
  assert.ok(JSON.stringify(turn).includes('The selected word is original.'));
  await expect(editor(a)).toContainText('Private original passage');
  await a.screenshot({ path: path.join(reports, 'sidebar.png') });
  await button(side, 'Apply suggestion').click();
  await expect(editor(a)).toContainText('Private refined passage');
  await saved(a);
  await button(side, 'Close').click();
  result.checks.push('Selection toolbar, scoped question and follow-up, hide and reopen, explicit application');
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
  const source = a.locator('.docs-source');
  await source.fill('First draft.\n\nMiddle stays.\n\nLast draft.');
  await saved(a);
  await source.evaluate((node) => node.setSelectionRange(0, 5));
  await button(toolbar, 'Translate').click();
  await expect(input).toHaveValue(/Translate into/);
  await expect(side.locator('.docs-passage')).toHaveText('First');
  await expect(side.locator('article')).toHaveCount(0);
  await input.fill('Pause this response');
  await input.press('Enter');
  await expect.poll(() => requests.some((req) => JSON.stringify(req).includes('Pause this response'))).toBe(true);
  await button(side, 'Stop generating').click();
  await expect(input).toHaveValue('Pause this response');
  await button(side, 'New conversation').click();
  await expect(side.locator('summary')).toContainText('Entire document');
  await input.fill('Rewrite both paragraphs');
  await input.press('Enter');
  await expect(side.locator('.docs-change')).toHaveCount(2);
  await button(side, 'Clear all').click();
  await expect(button(side, 'Apply selected')).toBeDisabled();
  await side.getByRole('checkbox').first().check();
  await a.screenshot({ path: path.join(reports, 'partial.png') });
  await button(side, 'Apply selected').click();
  await expect(source).toHaveValue('Revised first.\n\nMiddle stays.\n\nLast draft.');
  await saved(a);
  await expect(editor(b)).toContainText('Revised first.');
  await expect(editor(b)).toContainText('Last draft.');
  await button(side, 'Close').click();
  result.checks.push('Source selection, cancellation, scope reset and selective paragraph acceptance across clients');
  await source.fill('First draft.\n\nMiddle stays.\n\nLast draft.');
  await saved(a);
  await button(a, 'Visual editor').click();
  await expect(editor(a).locator('p')).toHaveCount(3);
  await expect(a.locator('.docs-ask')).toBeEnabled();
  await a.locator('.docs-ask').click();
  await input.fill('Rewrite both paragraphs');
  await input.press('Enter');
  await side.getByRole('checkbox').first().uncheck();
  await button(side, 'Apply selected').click();
  await expect(editor(a).locator('p')).toHaveText(['First draft.', 'Middle stays.', 'Revised last.']);
  await saved(a);
  await button(side, 'Close').click();
  await button(a, 'Markdown').click();
  result.checks.push('Milkdown commits only the chosen paragraph');
  await source.fill('draft and draft');
  await source.evaluate((node) => node.setSelectionRange(0, 5));
  await a.locator('.docs-ask').click();
  await input.fill('first selection');
  await input.press('Escape');
  await source.focus();
  await source.evaluate((node) => node.setSelectionRange(10, 15));
  await a.locator('.docs-ask').click();
  await expect(input).toHaveValue('');
  await input.fill('Improve the adjective');
  await input.press('Enter');
  await button(side, 'Apply suggestion').click();
  await expect(source).toHaveValue('draft and careful');
  await saved(a);
  await button(side, 'New conversation').first().click();
  await input.fill('Improve the adjective');
  await input.press('Enter');
  await expect(button(side, 'Apply suggestion')).toBeEnabled();
  await input.fill('Unsent next request');
  await b.locator('.docs-title').fill('Edited during review');
  await saved(b);
  await expect(button(side, 'Apply suggestion')).toBeDisabled();
  await expect(side.locator('footer')).toContainText('Unsent next request');
  await expect(side.locator('footer')).toContainText('The document changed');
  await button(side, 'Close').click();
  result.checks.push('Exact duplicate occurrence, IME, iterative editing and concurrent sidebar invalidation');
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
  await expect(dialog(a)).toHaveCount(0);
  await a.locator('.docs-row[aria-current=page]').click();
  await expect(a.locator('.docs-page')).toHaveAttribute('data-detail', 'true');
  await a.setViewportSize({ width: 390, height: 780 });
  await expect(editor(a)).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'compact.png'), animations: 'disabled' });
  await a.locator('.docs-ask').click();
  await expect(side).toBeVisible();
  await expect(editor(a)).not.toBeVisible();
  await a.screenshot({ path: path.join(reports, 'compact-redi.png') });
  await input.press('Escape');
  await expect(editor(a)).toBeVisible();
  result.checks.push('Revocation and compact writing panel');
  await a.setViewportSize({ width: 1440, height: 940 });
  await button(a.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Redi').click();
  const composer = a.locator('.flower-composer textarea:visible');
  await composer.waitFor();
  const permission = a.locator('.flower-permission-selector:visible');
  if ((await permission.getAttribute('data-permission-type')) !== 'approval_required') {
    await permission.locator('button').click();
    await a.getByRole('option', { name: /Approval required/ }).click();
  }
  await composer.fill(chatPrompt);
  await composer.press('Enter');
  const allow = a
    .locator('button:visible')
    .filter({ hasText: /^Allow once/ })
    .first();
  await expect(a.locator('.flower-composer')).toContainText('Create document · Atlas launch');
  await allow.click();
  await expect.poll(() => calls.length).toBe(4);
  await expect(a.locator('.flower-composer')).toContainText('Suggest changes · Atlas launch #1');
  await allow.click();
  await expect.poll(() => result.reviewRequired).toBe(true);
  const review = a.locator('[data-flower-document-result]').filter({ hasText: 'Review changes' });
  await expect(review).toBeVisible();
  await a.mouse.move(20, 50);
  await a.screenshot({ path: path.join(reports, 'chat.png'), animations: 'disabled' });
  await review.click();
  await expect(dialog(a).locator('.docs-change')).toHaveCount(2);
  await expect(dialog(a).locator('.docs-change').last().locator('ins')).toHaveText(['release', 'plan']);
  await expect(editor(a)).toContainText('Review the draft');
  await dialog(a).getByRole('checkbox').first().uncheck();
  await expect(dialog(a)).toContainText('dismisses the remaining suggestions');
  await a.screenshot({ path: path.join(reports, 'review.png'), animations: 'disabled' });
  await a.keyboard.press('Escape');
  await a.reload();
  await navigate(a);
  await expect(a.locator('.docs-title')).toHaveValue('Atlas launch');
  await button(a.locator('.docs-suggestion'), 'Compare').click();
  await dialog(a).getByRole('checkbox').first().uncheck();
  await button(dialog(a), 'Apply selected').click();
  await expect(editor(a).locator('h2')).toHaveText('Checklist');
  await expect(editor(a)).toContainText('Review the release plan');
  await expect(a.locator('.docs-suggestion')).toHaveCount(0);
  await button(a, 'Version history').click();
  await expect(dialog(a).getByRole('button', { name: /#2\b/ })).toBeVisible();
  await a.keyboard.press('Escape');
  result.checks.push('Chat tools, approved creation, review deep link, reload, apply and version history');
  const redi = button(a.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Redi');
  await redi.click();
  await a.locator('[data-thread-id]').filter({ hasText: 'refined' }).first().locator('button').first().click();
  await expect(a.locator('[data-flower-document-result]')).toContainText('Open in Docs');
  await composer.fill(followup);
  await composer.press('Enter');
  await expect(a.locator('.flower-composer')).toContainText('Suggest changes · Atlas launch #2');
  await allow.click();
  await review.click();
  await expect(button(dialog(a), 'Apply suggestion')).toBeEnabled();
  const other = await a.context().newPage();
  await other.goto(a.url());
  await navigate(other);
  await other.locator('.docs-row').filter({ hasText: 'Atlas launch' }).click();
  await expect(editor(other)).toContainText('Review the release plan');
  await other.locator('.docs-title').fill('Revised on another device');
  await saved(other);
  await a.bringToFront();
  await expect(button(dialog(a), 'Apply suggestion')).toBeDisabled();
  await expect(dialog(a)).toContainText('The document changed');
  await button(dialog(a), 'Dismiss suggestion').click();
  await expect(dialog(a)).toHaveCount(0);
  await expect(a.locator('.docs-title')).toHaveValue('Revised on another device');
  await expect(editor(a)).toContainText('Review the release plan');
  await expect(other.locator('.docs-suggestion')).toHaveCount(0);
  await other.close();
  result.checks.push(
    'Conversation reopen, second suggestion, concurrent save invalidates review and dismissal synchronizes',
  );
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
