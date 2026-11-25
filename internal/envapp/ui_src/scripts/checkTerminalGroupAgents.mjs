import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createServer as createHTTPServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { PNG } from 'pngjs';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { startRuntime, stopRuntime, readTLSServerSPKIHash, openEnvPage, selectSurface, activateSession, sendTerminalCommand } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.REDEVEN_TERMINAL_SMOKE_ROOT || os.tmpdir(), 'tga-'));
const stateRoot = process.env.REDEVEN_TERMINAL_TEST_STATE_ROOT || path.join(root, 'state');
assert(Buffer.byteLength(path.join(stateRoot, 'local-environment/runtime/control.sock')) <= 100, 'Set REDEVEN_TERMINAL_TEST_STATE_ROOT to a short task-owned state path');
const home = path.join(root, 'home');
const project = path.join(home, 'Agent project');
await mkdir(project, { recursive: true });
for (const [key, value] of Object.entries(process.env)) {
  if (value && /^(?:ANTHROPIC|OPENAI|CLAUDE|CODEX|PI_|AWS_|GOOGLE_|GEMINI_|AZURE_|OTEL_)/u.test(key)) delete process.env[key];
}
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.data'), XDG_STATE_HOME: path.join(home, '.state'), XDG_CACHE_HOME: path.join(home, '.cache'), PI_CODING_AGENT_DIR: path.join(home, '.pi'), CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
const report = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), root, stateRoot, project, ports: [], releasedPorts: [], checks: [] };
report.versions = Object.fromEntries(['codex', 'claude', 'pi'].map(agent => [agent, execFileSync(agent, ['--version'], {cwd: project, encoding: 'utf8', timeout: 15_000}).trim()]));
const endpoint = createHTTPServer(async (request, response) => {
  if (request.method !== 'POST') { response.writeHead(404).end(); return; }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const route = request.url?.split('?')[0];
  const reply = 'Local acceptance complete';
  const sendEvents = frames => {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const [index, [type, fields]] of frames.entries()) response.write(`event: ${type}\ndata: ${JSON.stringify({type, ...(type.startsWith('response.') ? {sequence_number: index} : {}), ...fields})}\n\n`);
    response.end();
  };
  setTimeout(() => {
    if (route?.endsWith('/responses')) {
      const payload = JSON.parse(Buffer.concat(chunks));
      const isTitle = payload.text?.format?.type === 'json_schema' && Boolean(payload.text.format.schema?.properties?.title);
      const text = isTitle ? JSON.stringify({title: 'Local service health'}) : reply;
      const message = { type: 'message', id: 'msg_local', role: 'assistant', content: [{type: 'output_text', text, annotations: []}], status: 'completed' };
      const data = {id: 'resp_local', object: 'response', model: payload.model, status: 'in_progress', output: []};
      sendEvents([
        ['response.created', {response: data}], ['response.output_item.added', {output_index: 0, item: {...message, status: 'in_progress', content: []}}],
        ['response.output_text.delta', {output_index: 0, content_index: 0, item_id: message.id, delta: text}], ['response.output_item.done', {output_index: 0, item: message}],
        ['response.completed', {response: {...data, status: 'completed', output: [message], usage: {input_tokens: 10, output_tokens: 5, total_tokens: 15}}}],
      ]);
      if (isTitle) report.codexAutomaticTitle = true;
      else report.codexCompletion = true;
      return;
    }
    if (route?.endsWith('/messages')) {
      const payload = JSON.parse(Buffer.concat(chunks));
      const data = {id: 'msg_local', type: 'message', role: 'assistant', model: payload.model, content: [], stop_reason: null, stop_sequence: null, usage: {input_tokens: 12, output_tokens: 0}};
      if (!payload.stream) {
        response.writeHead(200, {'content-type': 'application/json'});
        response.end(JSON.stringify({...data, content: [{type: 'text', text: reply}], stop_reason: 'end_turn'}));
        return;
      }
      sendEvents([['message_start', {message: data}], ['content_block_start', {index: 0, content_block: {type: 'text', text: ''}}],
        ['content_block_delta', {index: 0, delta: {type: 'text_delta', text: reply}}], ['content_block_stop', {index: 0}],
        ['message_delta', {delta: {stop_reason: 'end_turn', stop_sequence: null}, usage: {output_tokens: 5}}], ['message_stop', {}]]);
      report.claudeCompletion = true;
      return;
    }
    if (request.url?.endsWith('/chat/completions')) {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const choice of [{delta:{role:'assistant', content:'Local acceptance complete'},finish_reason:null}, {delta:{},finish_reason:'stop'}]) {
        response.write(`data: ${JSON.stringify({id:'chatcmpl-test', object:'chat.completion.chunk', created:1, model:'test-model', choices:[{index:0,...choice}]})}\n\n`);
      }
      response.end('data: [DONE]\n\n');
      report.localCompletion = true;
      report.piReplies = (report.piReplies ?? 0) + 1;
      return;
    }
    response.writeHead(400, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'End of local acceptance turn' } }));
  }, 3500);
});
endpoint.on('upgrade', (_request, socket) => socket.end('HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'));
await new Promise(resolve => endpoint.listen(0, '127.0.0.1', resolve));
const baseURL = `http://127.0.0.1:${endpoint.address().port}`;
report.providerPort = endpoint.address().port;
await Promise.all([process.env.PI_CODING_AGENT_DIR, process.env.CODEX_HOME, process.env.CLAUDE_CONFIG_DIR].map(dir => mkdir(dir, { recursive: true })));
await writeFile(path.join(process.env.PI_CODING_AGENT_DIR, 'models.json'), JSON.stringify({providers: {smoke: {baseUrl: baseURL + '/v1', api: 'openai-completions', apiKey: 'test', models: [{id:'test-model'}]}}}));
await writeFile(path.join(process.env.PI_CODING_AGENT_DIR, 'settings.json'), JSON.stringify({defaultProvider:'smoke', defaultModel:'test-model'}));
await writeFile(path.join(process.env.CODEX_HOME, 'auth.json'), JSON.stringify({OPENAI_API_KEY:'sk-local-acceptance'}));
await writeFile(path.join(process.env.CODEX_HOME, 'config.toml'), `model = "gpt-6-sol"\nmodel_provider = "fixture"\n[model_providers.fixture]\nname = "Local test provider"\nbase_url = "${baseURL}/v1"\nwire_api = "responses"\n[features]\ndaemon_auto_start = false\n[projects.${JSON.stringify(project)}]\ntrust_level = "trusted"\n`);
Object.assign(process.env, { ANTHROPIC_BASE_URL: baseURL, ANTHROPIC_API_KEY: 'sk-ant-local-acceptance', CLAUDE_CODE_MAX_RETRIES: '0' });
await writeFile(path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({hasCompletedOnboarding:true, theme:'dark', customApiKeyResponses:{approved:['sk-ant-local-acceptance'.slice(-20)]}, projects:{[project]:{hasTrustDialogAccepted:true}}}));
const mark = message => { report.checks.push(message); console.log(message); };
const contrastFailures = [];
const checkInk = async (glyph, sample) => {
  const { data, width, height } = PNG.sync.read(await glyph.screenshot({ animations: 'disabled' }));
  const luminance = offset => [0.2126, 0.7152, 0.0722].reduce((sum, weight, channel) => {
    const value = data[offset + channel] / 255;
    return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  }, 0);
  const background = luminance(0);
  const ratios = Array.from({ length: width * height }, (_, index) => {
    const ink = luminance(index * 4);
    return (Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05);
  }).sort((first, second) => second - first);
  const contrast = ratios[Math.ceil(ratios.length * 0.05) - 1];
  (report.iconContrast ??= {})[sample] = Number(contrast.toFixed(2));
  if (contrast < 3) contrastFailures.push(`${sample}: less than 5% of the icon clears 3:1 against its actual background (${contrast.toFixed(3)}:1)`);
};
let runtime, browser, page;
const verifyPortReleased = async port => {
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once('error', reject).listen(port, '127.0.0.1', resolve));
  await new Promise(resolve => probe.close(resolve));
  report.releasedPorts.push(port);
};
const start = async restartCertificate => {
  runtime = await startRuntime(root, { restartCertificate, stateRoot });
  report.ports.push(Number(new URL(runtime.startup.local_ui_url).port));
  const hash = await readTLSServerSPKIHash(runtime.startup.local_ui_url, runtime.authorityCertificatePath);
  browser = await chromium.launch({ headless: true, args: ['--disable-breakpad', '--disable-crash-reporter', `--ignore-certificate-errors-spki-list=${hash}`] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  ({ page } = await openEnvPage(context, new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).href));
};
const stop = async () => {
  if (browser) await browser.close();
  browser = null;
  if (!runtime) return;
  await stopRuntime(runtime);
  assert(runtime.state.exited);
  await verifyPortReleased(report.ports.at(-1));
  runtime = null;
};
try {
  await start();
  let panel = await selectSurface(page, 'panel');
  const programNames = { pi: 'Pi', codex: 'Codex', claude: 'Claude Code' };
  const agentHeader = agent => panel.locator('[data-terminal-group-header][data-terminal-group-draggable="true"]').filter({ has: page.locator(`[data-terminal-group-drag-handle] [data-terminal-agent-glyph="${agent}"]`) });
  const checkGroupIcon = async (header, agent) => {
    const toggle = header.locator('[data-terminal-group-drag-handle]');
    await expect(toggle.locator(`[data-terminal-agent-glyph="${agent}"] + span`)).toBeVisible();
    await expect(toggle.locator('[data-file-icon-type="folder"]')).toHaveCount(0);
  };
  const createGroup = async agent => {
    await panel.getByTestId('terminal-sidebar-add-group').click();
    const dialog = page.getByRole('dialog', { name: 'New group', exact: true });
    await dialog.getByTestId('terminal-group-path-input').fill(project);
    const program = dialog.getByRole('combobox', { name: 'Default program' });
    await expect(program).toHaveText(/^Default shell \(.+\)$/u);
    await program.click();
    const list = page.getByRole('listbox', { name: 'Default program' });
    await expect(list.getByRole('option', { selected: true })).toHaveText(/^Default shell \(.+\)$/u);
    if (agent === 'pi') {
      for (const [mode, colorScheme, forcedColors] of [['light', 'light', 'none'], ['dark', 'dark', 'none'], ['high-contrast', 'light', 'active']]) {
        await page.emulateMedia({ colorScheme, forcedColors });
        await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(colorScheme === 'dark');
        await checkInk(list.getByRole('option', { name: /^Default shell/u }).locator('svg').last(), `${mode}/selected/shell`);
        for (const [value, label] of Object.entries(programNames)) {
          const glyph = list.getByRole('option', { name: label, exact: true }).locator(`[data-terminal-agent-glyph="${value}"]`);
          await expect(glyph).toBeVisible();
          await checkInk(glyph, `${mode}/option/${value}`);
        }
        await page.screenshot({ path: path.join(root, `launcher-${mode}.png`), animations: 'disabled' });
      }
      await page.emulateMedia({ colorScheme: 'light', forcedColors: 'none' });
      await page.keyboard.press('Escape');
      await expect(program).toBeFocused();
      await program.press('ArrowDown');
      await program.press('Home');
      const options = await list.getByRole('option').allTextContents();
      for (let index = 0; index < options.indexOf('Pi'); index++) await program.press('ArrowDown');
      await program.press('Enter');
      mark('Light and dark program pickers show the tested icons. Escape retains the editor and arrow keys select Pi');
    } else {
      await list.getByRole('option', { name: programNames[agent], exact: true }).click();
    }
    await expect(program).toHaveText(programNames[agent]);
    const labels = dialog.getByRole('checkbox', {name: /Show conversation titles/iu});
    await expect(labels).toBeChecked();
    if (agent === 'pi') {
      const preview = dialog.getByRole('checkbox', {name: /first user message/iu});
      await expect(preview).not.toBeChecked();
      await dialog.locator('label[data-floe-checkbox-target]').filter({hasText: /first user message/iu}).click();
      await expect(preview).toBeChecked();
    }
    const chosen = dialog.locator(`[data-terminal-agent-glyph="${agent}"]:visible`);
    await expect(chosen).toHaveCount(1);
    await checkInk(chosen, `field/${agent}`);
    await expect(dialog.getByRole('textbox').first()).toHaveValue(path.basename(project));
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    const header = agentHeader(agent);
    await expect(header.getByRole('button', { name: /New .* conversation/iu })).toBeEnabled();
    await checkGroupIcon(header, agent);
    return header;
  };
  const piGroup = await createGroup('pi');
  const id = await piGroup.getAttribute('data-terminal-group-header');
  await piGroup.getByRole('button', { name: /New .* conversation/iu }).click();
  const row = panel.locator(`[data-terminal-group-sessions="${id}"] button[data-terminal-session-id^="session-"]`);
  await expect(row).toHaveCount(1);
  const mounted = panel.locator('[data-terminal-runtime-session]:visible').last();
  await expect(mounted).toBeVisible();
  const sessionID = await mounted.getAttribute('data-terminal-runtime-session');
  await expect(row).toHaveAttribute('data-terminal-session-id', sessionID);
  const terminal = await activateSession(panel, sessionID);
  await expect(panel.locator(`[data-terminal-session-title="${sessionID}"]`)).toHaveAttribute('data-terminal-conversation-phase','idle', {timeout:20_000});
  await sendTerminalCommand(page, 'Test local turn', terminal);
  const busy = panel.locator(`[data-terminal-output-trigger="${sessionID}"][data-terminal-activity-source="semantic"]`);
  await expect(busy).toBeVisible({ timeout: 10_000 });
  await expect(busy).toHaveCount(0, { timeout: 30_000 });
  assert(report.localCompletion);
  await expect(panel.locator(`[data-terminal-session-title="${sessionID}"]`)).toHaveText('Test local turn');
  await sendTerminalCommand(page, '/name Product smoke', terminal);
  await expect(panel.locator(`[data-terminal-session-title="${sessionID}"]`)).toHaveText('Product smoke', {timeout:20_000});
  await piGroup.getByRole('button', {name:/New .* conversation/iu}).click();
  const secondRow = panel.locator(`[data-terminal-group-sessions="${id}"] button[data-terminal-session-id^="session-"]:not([data-terminal-session-id="${sessionID}"])`);
  await expect(secondRow).toHaveCount(1);
  const secondId = await secondRow.getAttribute('data-terminal-session-id');
  const secondTerminal = await activateSession(panel, secondId);
  const secondTitle = panel.locator(`[data-terminal-session-title="${secondId}"]`);
  await expect(secondTitle).toHaveAttribute('data-terminal-conversation-phase','idle',{timeout:20_000});
  await sendTerminalCommand(page, 'Independent conversation', secondTerminal);
  await expect(secondTitle).toHaveText('Independent conversation',{timeout:20_000});
  await sendTerminalCommand(page, '/new', secondTerminal);
  await expect(secondTitle).toHaveText(`π - ${path.basename(project)}`,{timeout:20_000});
  await expect(panel.locator(`[data-terminal-session-title="${sessionID}"]`)).toHaveText('Product smoke');
  mark('Pi previews unnamed first turns, follows rename and /new without mixing concurrent same-directory sessions');
  mark('Pi publishes a semantic working indicator and settles after a successful local model reply');
  await page.reload();
  panel = await selectSurface(page, 'panel');
  await expect(panel.locator(`[data-terminal-session-title="${sessionID}"]`)).toHaveText('Product smoke');
  await page.screenshot({ path: path.join(root, 'activity.png') });
  panel = await selectSurface(page, 'workbench');
  for (const [agent, name, rename] of [['codex','Codex test','/rename'], ['claude','Claude test','/rename']]) {
    const header = await createGroup(agent);
    await header.getByRole('button', {name:/New .* conversation/iu}).click();
    const groupID = await header.getAttribute('data-terminal-group-header');
    const liveRow = panel.locator(`[data-terminal-group-sessions="${groupID}"] button[data-terminal-session-id^="session-"]`);
    await expect(liveRow).toHaveCount(1);
    const chatID = await liveRow.getAttribute('data-terminal-session-id');
    const chat = await activateSession(panel, chatID);
    console.log(`Checking ${agent} in ${root} (temporary directory: ${os.tmpdir()})`);
    const title = panel.locator(`[data-terminal-session-title="${chatID}"]`);
    if (agent !== 'codex') await expect(title).toHaveAttribute('data-terminal-conversation-phase', 'idle', {timeout:30_000});
    const send = async text => {
      if (agent !== 'codex') return sendTerminalCommand(page, text, chat);
      const input = chat.locator('textarea[data-terminal-input-bridge="semantic"]');
      await input.focus();
      await page.keyboard.type(text, {delay:60});
      await page.keyboard.press('Enter');
    };
    await send('Test local turn');
    if (agent === 'codex') {
      await expect.poll(() => report.codexCompletion, {timeout:30_000}).toBe(true);
      await expect.poll(() => report.codexAutomaticTitle, {timeout:30_000}).toBe(true);
      await expect(title).toContainText('Local service health', {timeout:20_000});
      await expect(panel.locator(`[data-floe-split-header="${chatID}"]`)).toContainText('Local service health');
      mark('Codex shows the generated title in the session row and pane header');
      continue;
    }
    const running = panel.locator(`[data-terminal-output-trigger="${chatID}"][data-terminal-activity-source="semantic"]`);
    await expect(running).toBeVisible({timeout:12_000});
    await expect(running).toHaveCount(0, {timeout:30_000});
    assert(report[`${agent}Completion`]);
    await send(`${rename} ${name}`);
    await expect(title).toHaveText(name, {timeout:20_000});
    panel = await selectSurface(page, 'panel');
    await expect(panel.locator(`[data-terminal-session-title="${chatID}"]`)).toHaveText(name);
    panel = await selectSurface(page, 'workbench');
    mark(`${name}: real Workbench launch, native rename, working/settled, same chat visible in Activity`);
  }
  const cert = runtime.authorityCertificatePath;
  await stop();
  await start(cert);
  panel = await selectSurface(page, 'panel');
  for (const agent of Object.keys(programNames)) {
    await expect(agentHeader(agent).getByText(path.basename(project), {exact: true})).toBeVisible();
    await expect(agentHeader(agent).getByRole('button', { name: /New .* conversation/iu })).toBeEnabled();
  }
  mark('A cold restart restores all three bindings');
  const restoredPi = agentHeader('pi');
  await restoredPi.getByRole('button', { name: /Group actions|Actions for/iu }).click();
  await page.getByRole('menuitem', { name: 'Edit group' }).click();
  const piEditor = page.getByRole('dialog', { name: 'Edit group' });
  await expect(piEditor.getByRole('checkbox', {name: /first user message/iu})).toBeChecked();
  await piEditor.locator('label[data-floe-checkbox-target]').filter({has: page.getByRole('checkbox', {name: /Show conversation titles/iu})}).click();
  await piEditor.getByRole('button', { name: 'Confirm' }).click();
  await restoredPi.getByRole('button', {name:/New .* conversation/iu}).click();
  const privateRow = panel.locator(`[data-terminal-group-sessions="${id}"] button[data-terminal-session-id^="session-"]`);
  await expect(privateRow).toHaveCount(1);
  const privateId = await privateRow.getAttribute('data-terminal-session-id');
  const privateChat = await activateSession(panel, privateId);
  const privateTitle = panel.locator(`[data-terminal-session-title="${privateId}"]`);
  await expect(privateTitle).toHaveAttribute('data-terminal-conversation-phase', 'idle', {timeout:20_000});
  await sendTerminalCommand(page, 'Private first message', privateChat);
  await expect(privateTitle).toHaveAttribute('data-terminal-conversation-phase', 'working');
  await expect(privateTitle).toHaveAttribute('data-terminal-conversation-phase', 'idle', {timeout:20_000});
  await expect(privateTitle).toHaveText(/^Pi.*·/u);
  const observers = path.join(runtime.stateRoot, 'local-environment/cache/terminal/group-agents');
  const entries = await readdir(observers);
  assert.equal(entries.length, 1);
  const observer = path.join(observers, entries[0]);
  const state = JSON.parse(await readFile(path.join(observer, 'state.json'), 'utf8'));
  assert.deepEqual(Object.keys(state).sort(), ['identity', 'phase']);
  await rename(observer, path.join(root, 'disconnected-observer'));
  await expect(privateTitle).toHaveAttribute('data-terminal-conversation-phase', 'unknown');
  const replies = report.piReplies;
  await sendTerminalCommand(page, 'Continue without observer', privateChat);
  await expect.poll(() => report.piReplies, {timeout:20_000}).toBe(replies + 1);
  const sessions = path.join(process.env.PI_CODING_AGENT_DIR, 'sessions');
  await expect.poll(async () => {
    const file = (await readdir(sessions, {recursive:true})).find(file => file.endsWith(`${state.identity}.jsonl`));
    if (!file) return false;
    const messages = (await readFile(path.join(sessions, file), 'utf8')).trimEnd().split('\n').map(line => JSON.parse(line)).filter(entry => entry.type === 'message');
    return messages.at(-1)?.message.role === 'assistant' && JSON.stringify(messages.at(-1)).includes('Local acceptance complete') && JSON.stringify(messages.at(-2)).includes('Continue without observer');
  }, {timeout:15_000}).toBe(true);
  mark('Labels off retains only identity and phase; the same real Pi session completes another turn after loss of the observer directory');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/\bdark\b/u);
  await page.screenshot({ path: path.join(root, 'group-icons.png'), animations: 'disabled' });
  const checkSidebarInk = async mode => {
    for (const agent of Object.keys(programNames)) {
      const glyph = panel.locator(`[data-terminal-group-drag-handle] [data-terminal-agent-glyph="${agent}"]`);
      await page.mouse.move(0, 0);
      await checkInk(glyph, `${mode}/group/${agent}`);
      await glyph.hover();
      await checkInk(glyph, `${mode}/hover/${agent}`);
    }
  };
  await checkSidebarInk('dark');
  const paper = builtInShellThemePresets.find(preset => preset.name === 'paper');
  await page.emulateMedia({ colorScheme: paper.mode });
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/u);
  const sidebar = panel.locator('.redeven-terminal-session-sidebar');
  const paperSurface = await page.addStyleTag({ content: `.redeven-terminal-session-sidebar { ${Object.entries(paper.semanticTokens).map(([key, value]) => `${key}: ${value};`).join('\n')} }` });
  const paperRGB = Buffer.from(paper.preview.sidebar.slice(1), 'hex');
  await expect(sidebar).toHaveCSS('background-color', `rgb(${[...paperRGB].join(', ')})`);
  await checkSidebarInk('paper');
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(root, 'group-icons-paper.png'), animations: 'disabled' });
  await paperSurface.evaluate(style => style.remove());
  const header = agentHeader('codex');
  await checkGroupIcon(header, 'codex');
  await header.getByRole('button', { name: /Group actions|Actions for/iu }).click();
  await page.getByRole('menuitem', { name: 'Edit group' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit group' });
  const program = editor.getByRole('combobox', { name: 'Default program' });
  await expect(program).toHaveText('Codex');
  await program.click();
  await page.getByRole('option', { name: /^Default shell/u }).click();
  await editor.getByRole('button', { name: 'Confirm' }).click();
  const toggle = header.locator('[data-terminal-group-drag-handle]');
  const folder = toggle.locator('[data-file-icon-type="folder"]');
  await expect(folder).toBeVisible();
  await expect(toggle.locator('[data-terminal-agent-glyph]')).toHaveCount(0);
  if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
  await expect(folder).not.toHaveAttribute('data-file-icon-open');
  await toggle.click();
  await expect(folder).toHaveAttribute('data-file-icon-open', 'true');
  mark('Editing a persisted agent group back to Shell restores its closed and open folder icons');
  assert.deepEqual(contrastFailures, [], 'Rendered agent icon contrast');
  mark('Program marks retain at least 3:1 rendered contrast in light, dark, forced colors and warm Paper sidebar states');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = String(error.stack || error);
  if (runtime) await writeFile(path.join(root, 'runtime.log'), runtime.state.stderr);
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(root, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  try { await stop(); } finally {
    endpoint.closeAllConnections();
    await new Promise(resolve => endpoint.close(resolve));
    await verifyPortReleased(report.providerPort);
    await writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2));
    console.log(`Report: ${root}/report.json`);
  }
}
