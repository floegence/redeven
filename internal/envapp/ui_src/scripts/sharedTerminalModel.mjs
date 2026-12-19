import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';

// Inspect the final Responses request, including strict provider schemas.
function assertTerminalTools(tools, report) {
  const terminal = tools.filter((tool) => /^(terminal|floeterm)_/.test(tool.name));
  const descriptions = {
    terminal_exec: /ordinary commands.*process_id/,
    terminal_read: /output stream.*terminal_exec.*process_id/,
    terminal_write: /terminal_exec.*process_id/,
    terminal_terminate: /terminal_exec.*process_id/,
    floeterm_create_session: /user-visible shared Redeven terminal.*terminal_exec.*floeterm_observe_screen/,
    floeterm_observe_screen: /screen.*shared Redeven terminal.*terminal_ref.*observation_ref/,
    floeterm_send_input: /shared Redeven terminal.*terminal_ref.*observation_ref.*floeterm_observe_screen/,
  };
  report.terminalTools = terminal.map((tool) => tool.name).sort();
  assert.deepEqual(report.terminalTools, Object.keys(descriptions).sort());
  for (const { name, description, parameters } of terminal) {
    assert.match(description, descriptions[name]);
    const props = parameters.properties;
    assert.equal('process_id' in props, name.startsWith('terminal_') && name !== 'terminal_exec');
    assert.equal('terminal_ref' in props, name.startsWith('floeterm_') && name !== 'floeterm_create_session');
    assert.equal('observation_ref' in props, name === 'floeterm_send_input');
  }
  report.checks.push('distinct command and shared terminal names, descriptions and reference types at the provider');
}

export function sharedModelServer(report, state) {
  let step = 0;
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
      if (!input.tools?.length || state.finished) {
        answer();
        return;
      }
      assert(
        input.tools.some((tool) => tool.name === 'floeterm_observe_screen'),
        'Missing shared tools ' + input.tools.map((t) => t.name).join(' '),
      );
      if (step === 0) assertTerminalTools(input.tools, report);
      state.step = ++step;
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
      state.pending = { call, answer, output, tools: input.tools.map((t) => t.name || t.type) };
    } catch (error) {
      report.provider_error = error.stack;
      res.destroy();
    }
  });
  return provider;
}

export async function configureSharedModel(api, port) {
  const model = 'fixture/gpt-5-mini';
  await api('/_redeven_proxy/api/ai/provider_bundle', 'PUT', {
    model_profile: {
      current_model_id: model,
      providers: [
        {
          id: 'fixture',
          name: 'Shared shell',
          type: 'openai',
          base_url: 'http://127.0.0.1:' + port + '/v1',
          models: [
            { model_name: 'gpt-5-mini', input_modalities: ['text'], context_window: 128000, max_output_tokens: 8192 },
          ],
        },
      ],
    },
    provider_api_key_patches: [{ provider_id: 'fixture', api_key: 'qualification-only' }],
    web_search_provider_key_patches: [],
  });
  return model;
}

// Keep a provider response pending across client process exit. No second viewer
// or API request may stand in for the absent client while the shell advances.
export async function exerciseClientExit(client, report) {
  const state = {};
  const server = sharedModelServer(report, state);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  report.modelPort = server.address().port;
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (label, read) => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (report.provider_error) throw new Error(report.provider_error);
      const value = await read();
      if (value) return value;
      await pause(50);
    }
    throw new Error(label + ' timed out at model step ' + state.step);
  };
  const call = async (name, args, denied = false) => {
    const current = await until('provider request', () => state.pending);
    state.pending = null;
    current.call(name, args);
    const next = await until(name, () => state.pending);
    const data = JSON.parse(next.output.replace(/^ERROR: /, ''));
    if (denied) {
      assert(data.error || data.status === 'error', name + ' unexpectedly permitted');
      return;
    }
    assert(data.data && !data.error, name + ' ' + next.output.slice(0, 300));
    return data.data;
  };
  try {
    await client.trackModelPort?.(report.modelPort);
    await client.open();
    const model = await configureSharedModel(client.api, server.address().port);
    const { thread } = await client.api('/_redeven_proxy/api/ai/threads', 'POST', {
      client_request_id: 'shared-exit',
      title: 'Exit and return',
      model_id: model,
      permission_type: 'full_access',
    });
    const route = '/_redeven_proxy/api/ai/threads/' + thread.thread_id;
    const { storage_generation } = await client.api('/_redeven_proxy/api/ai/storage-generation');
    const body = {
      client_request_id: 'exit-1',
      submission_mode: 'steer',
      storage_generation,
      input: { text: 'Use a shared terminal.' },
    };
    const turn = await client.api(route + '/turns', 'POST', body);
    await client.checkSubmission?.(route + '/turns', body, turn);
    const { process_id } = await call('terminal_exec', {
      command: "read -r value && printf 'COMMAND-%s\\n' \"$value\" && read -r more",
      yield_ms: 100,
    });
    assert(process_id);
    await call('floeterm_observe_screen', { terminal_ref: process_id }, true);
    await call('terminal_write', { process_id, input: '7291\n' });
    let after_seq = 0;
    let commandOutput = '';
    await until('command output', async () => {
      const page = await call('terminal_read', { process_id, after_seq });
      after_seq = page.last_seq;
      commandOutput += page.output;
      return commandOutput.includes('COMMAND-7291');
    });
    const { terminal_ref } = await call('floeterm_create_session', { title: 'Shared exit fixture' });
    await call('terminal_write', { process_id: terminal_ref, input: 'wrong-target' }, true);
    assert.equal((await call('terminal_terminate', { process_id })).terminated, true);
    report.checks.push('command PTY works alongside a shared shell and neither accepts the other reference');
    report.terminal = terminal_ref;
    const observe = () => call('floeterm_observe_screen', { terminal_ref });
    const send = async (frame, text) => {
      const result = await call('floeterm_send_input', {
        terminal_ref,
        observation_ref: frame.observation_ref,
        text,
        submit: true,
      });
      assert.equal(result.delivered_to_pty, true);
    };
    await client.attach(terminal_ref);
    const online = await observe();
    await send(online, "shared=8372; printf 'BEFORE-%s-%s\\n' $shared $$");
    const before = await until('online shell', async () => {
      const frame = await observe();
      return frame.screen.join('\n').includes('BEFORE-8372-') && frame;
    });
    report.shellPID = before.screen.join('\n').match(/BEFORE-8372-(\d+)/)[1];
    report.geometry = [before.cols, before.rows];
    await client.compare(before);
    await client.quit();
    report.checks.push('complete client exit with a pending model response');
    const offline = await observe();
    assert.deepEqual([offline.cols, offline.rows], report.geometry);
    await client.offline?.(state.pending.tools);
    await send(offline, "printf 'ABSENT-%s-%s\\n' $shared $$");
    const marker = '8372-' + report.shellPID;
    const after = await until('detached output', async () => {
      const frame = await observe();
      return frame.screen.includes('ABSENT-' + marker) && frame;
    });
    const tool_call_id = 'tool-' + (state.step - 1);
    assert(after.sequence > before.sequence);
    report.checks.push('unchanged dimensions and same shell PID, variable and new output while absent');
    await client.open();
    await client.attach(terminal_ref);
    const back = await observe();
    assert(back.screen.includes('ABSENT-' + marker));
    await client.compare(back);
    report.sequences = { before: before.sequence, offline: after.sequence, reopened: back.sequence };
    const history = await client.api(route + '/tool-preview', 'POST', {
      turn_id: turn.turn_id,
      run_id: turn.run_id,
      tool_call_id,
    });
    assert.deepEqual(JSON.parse(history.rows[0].content).data, after);
    report.checks.push('same terminal, live presentation and exact offline observation on reopen');
    const { app, panel } = client.view();
    await panel.getByRole('button', { name: 'Redi typing' }).first().click();
    await app.getByRole('button', { name: 'Open chat', exact: true }).click();
    await app
      .getByText(/\d+ tool calls/)
      .first()
      .click({ timeout: 5000 });
    const row = app
      .locator('[data-flower-activity-item-id]')
      .filter({ hasText: 'Shared operation ' + tool_call_id.split('-')[1] })
      .first();
    await row.locator('[data-flower-disclosure-trigger]').first().click({ timeout: 5000 });
    const screen = row.locator('[data-terminal-observation]');
    await screen.waitFor({ state: 'visible', timeout: 8000 });
    assert.equal(await screen.textContent(), after.screen.join('\n'));
    await app.screenshot({ path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'offline-chat.png') });
    await row.locator('[data-shared-terminal]').click({ timeout: 5000 });
    await client.attach(terminal_ref);
    report.checks.push('Activity renders the model screen and links back to the exact terminal');
    await client.take(terminal_ref, thread.thread_id, turn.turn_id);
    const human = await until('user keyboard', async () => {
      const f = await observe();
      return f.screen.includes('USER-' + marker) && f;
    });
    assert(!human.observation_ref);
    report.checks.push('user input reaches original shell after takeover');
    await panel.locator('[data-terminal-control="human"] button').first().click();
    await app.getByRole('button', { name: 'Open chat', exact: true }).click();
    await app.locator('.flower-composer textarea:visible').waitFor({ timeout: 8000 });
    state.finished = true;
    state.pending.answer();
    const complete = async (turnID) => {
      const done = await until('turn completion', async () => {
        const { current } = await client.api(route);
        return current.activity === 'idle' && current.turn_id === turnID && current;
      });
      assert.equal(done.last_outcome, 'completed');
      if (client.watch) await until('turn release', async () => !Object.keys(await client.watch()).length);
    };
    await complete(turn.turn_id);
    report.checks.push('turn completed and control released');
    // Submit through the real composer, then let Redi finish the entire task
    // without attaching a terminal viewer. Reopen after the final response.
    state.pending = null;
    state.finished = false;
    await app.getByText('SHARED DONE', { exact: true }).first().waitFor({ timeout: 8000 });
    await app.locator('.flower-composer textarea:visible').fill('Use another shared terminal.');
    await app.locator('[data-flower-primary-action="send"]:visible').click();
    await call('floeterm_observe_screen', { terminal_ref }, true);
    const second = (await call('floeterm_create_session', { title: 'Unviewed shell' })).terminal_ref;
    assert.notEqual(second, terminal_ref);
    const current = (await client.api(route)).current;
    assert.notEqual(current.turn_id, turn.turn_id);
    if (client.watch) {
      const sessions = await client.watch();
      assert(sessions[second]?.input && !sessions[terminal_ref]);
    }
    const secondObserve = () => call('floeterm_observe_screen', { terminal_ref: second });
    const initial = await secondObserve();
    await client.quit();
    const detached = await secondObserve();
    assert.deepEqual([detached.cols, detached.rows], [initial.cols, initial.rows]);
    await call('floeterm_send_input', {
      terminal_ref: second,
      observation_ref: detached.observation_ref,
      text: "shared=5491; printf 'FINISHED-%s-%s\\n' $shared $$",
      submit: true,
    });
    const observed = await until('offline finish', async () => {
      const frame = await secondObserve();
      return frame.screen.some((row) => row.startsWith('FINISHED-5491-')) && frame;
    });
    const pid = observed.screen.join('\n').match(/FINISHED-5491-(\d+)/)[1];
    const saved = 'tool-' + (state.step - 1);
    report.finishedShell = { terminal: second, pid, geometry: [observed.cols, observed.rows] };
    state.finished = true;
    state.pending.answer();
    await client.open();
    await complete(current.turn_id);
    const preview = await client.api(route + '/tool-preview', 'POST', {
      turn_id: current.turn_id,
      run_id: current.run_id,
      tool_call_id: saved,
    });
    assert.deepEqual(JSON.parse(preview.rows[0].content).data, observed);
    const markerFile = path.join(process.env.FLOEGENCE_TEST_REPORTS, 'after-task.txt');
    assert(!markerFile.includes("'"));
    await client.useAfterTask(second, "printf '%s-%s' $shared $$ > '" + markerFile + "'");
    await until(
      'user after completion',
      async () => (await readFile(markerFile, 'utf8').catch(() => '')) === '5491-' + pid,
    );
    report.checks.push(
      'composer starts fresh turn, no inherited grants, offline final answer, saved observation and original keyboard after completion',
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
