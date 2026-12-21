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
      let text = '';
      const append = (delta) => {
        text += delta;
        event({ type: 'response.output_text.delta', delta });
      };
      const answer = () => {
        if (!text) append('SHARED DONE');
        complete({
          type: 'message',
          id: 'msg-' + step,
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text, annotations: [] }],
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
      const pending = {
        call,
        append,
        answer,
        output,
        context: JSON.stringify(input.input),
        tools: input.tools.map((t) => t.name || t.type),
        step,
      };
      // Only a newly arrived Responses request can advance this sequence.
      // No release of the interrupted HTTP response, chat send or UI poll.
      if (state.auto) {
        const a = state.auto;
        if (step !== a.before + 1 + a.steps.length) throw new Error('duplicate wake');
        a.steps.push(step);
        if (a.steps.length === 1) {
          assert(
            pending.context.includes('control=returned') && pending.context.includes('handoff_sequence=' + a.sequence),
          );
          if (a.slow) {
            // Simulate a slow new response. The test never releases a pending stream.
            await new Promise((resolve) => setTimeout(resolve, 4500));
            assert(a.disconnected, 'client should have exited before resumed tool dispatch');
          }
          call('floeterm_observe_screen', { terminal_ref: a.id });
          return;
        }
        if (a.steps.length === 2) {
          const f = JSON.parse(output).data;
          assert(f.input && f.observation_ref && f.terminal_ref === a.id);
          assert(!f.screen.join('').includes('WRONGLY-ACCEPTED'));
          a.frame = f;
          if (a.command) {
            call('floeterm_send_input', {
              terminal_ref: a.id,
              observation_ref: f.observation_ref,
              text: a.command,
              submit: true,
            });
            return;
          }
        } else {
          assert.equal(JSON.parse(output).data.delivered_to_pty, true);
        }
        state.auto = null;
      }
      state.pending = pending;
      res.once('close', () => {
        if (state.pending === pending) state.pending = null;
      });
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
    if (
      denied &&
      name === 'floeterm_send_input' &&
      next.output.includes('resource extraction failed: shared terminal unavailable for this turn or permission')
    )
      return;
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
      command: 'read -r value && printf \'COMMAND-%s\\n\' "$value" && read -r more',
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
    let { app, panel } = client.view();
    const paused = async (count) => {
      await until('settled runtime pause', async () => {
        const { current } = await client.api(route);
        return (
          current.turn_id === turn.turn_id &&
          current.run_id === turn.run_id &&
          current.activity === 'active' &&
          current.pause_count === 1 &&
          !current.pausing
        );
      });
      await until('retired provider stream', () => !state.pending);
      assert.equal(state.step, count);
    };
    await panel.getByRole('button', { name: 'Redi in control', exact: true }).first().click();
    await app.getByRole('menuitem', { name: 'Open chat', exact: true }).click();
    const toggleStatus = async () => {
      const toggle = app.locator('.flower-thread-status-toggle:visible').first();
      await toggle.waitFor({ timeout: 9000 });
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      const group = app.locator('[data-status-terminals="' + thread.thread_id + '"]:visible');
      await group.waitFor({ timeout: 6000 });
      await until('status sheet visible', () =>
        group.evaluate((el) => globalThis.getComputedStyle(el.closest('.flower-status-panel')).opacity === '1'),
      );
      return toggle;
    };
    const statusRow = (id) => app.locator('[data-status-terminal="' + id + '"]:visible');
    const onlyInStatus = async () => {
      assert.equal(await app.locator('.rt-strip,[data-thread-terminal],[data-thread-terminals]').count(), 0);
      assert.equal(
        await app.locator('[data-turn-hold] :is([data-terminal-wait],[data-status-terminal],bdi)').count(),
        0,
      );
    };
    {
      await toggleStatus();
      await onlyInStatus();
      await statusRow(terminal_ref).click({ timeout: 9000 });
      const preview = app.locator('[data-terminal-preview="' + terminal_ref + '"]');
      await preview.locator('canvas').waitFor({ timeout: 6000 });
      const matches = async (frame) =>
        Number(await preview.getAttribute('data-sequence')) === frame.sequence &&
        Number(await preview.getAttribute('data-cols')) === frame.cols &&
        Number(await preview.getAttribute('data-rows')) === frame.rows;
      const inWindow = await observe();
      await until('exact frame in floating window', () => matches(inWindow));
      const floating = app.locator('.rt-window:visible');
      const measure = () =>
        floating.evaluate((el) => {
          const title = el.querySelector('[data-floe-floating-window-titlebar]');
          const canvas = el.querySelector('canvas');
          const grid = canvas.closest('.rt-grid').getBoundingClientRect();
          const box = canvas.getBoundingClientRect();
          return {
            backing: [canvas.width, canvas.height],
            available: [grid.width, grid.height],
            visible: [box.width, box.height],
            dpr: Math.max(1, globalThis.devicePixelRatio),
            text: globalThis.getComputedStyle(title).color,
            foreground: globalThis.getComputedStyle(el.querySelector('.rt-body')).color,
            fits:
              box.left >= grid.left - 1 &&
              box.right <= grid.right + 1 &&
              box.top >= grid.top - 1 &&
              box.bottom <= grid.bottom + 1,
          };
        });
      const style = await measure();
      assert.equal(style.text, style.foreground);
      assert(style.fits);
      report.preview = style;
      await app.screenshot({
        path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'floating.png'),
        animations: 'disabled',
      });
      await floating.locator('[data-floe-floating-window-control="maximize"]').click({ timeout: 4000 });
      await app.screenshot({
        path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'thread-window.png'),
        animations: 'disabled',
      });
      const enlarged = await until('maximized terminal geometry', async () => {
        const next = await measure();
        return next.available.some((extent, axis) => extent > style.available[axis] + 1) && next;
      });
      report.maximized = enlarged;
      assert.deepEqual(enlarged.backing, style.backing, 'maximizing must not change the physical canvas grid');
      for (const measured of [style, enlarged]) {
        assert(measured.fits);
        const factor = Math.min(
          1,
          ...measured.available.map((extent, axis) => (extent * measured.dpr) / measured.backing[axis]),
        );
        measured.visible.forEach((extent, axis) =>
          assert(
            Math.abs(extent - (measured.backing[axis] * factor) / measured.dpr) < 2,
            'show the whole grid at the largest fitting scale',
          ),
        );
      }
      // Opening and resizing the preview must leave this input reference intact.
      await send(inWindow, "printf 'MONITOR-%s\\n' $shared");
      const changed = await until('fresh output', async () => {
        const f = await observe();
        return f.screen.includes('MONITOR-8372') && f;
      });
      assert.deepEqual(
        [changed.cols, changed.rows, changed.geometry_generation],
        [inWindow.cols, inWindow.rows, inWindow.geometry_generation],
      );
      await until('live window received output', () => matches(changed));
      const prior = state.step;
      await floating.getByRole('button', { name: 'Take over', exact: true }).click({ timeout: 4000 });
      const runtime = preview.locator('[data-terminal-runtime-session="' + terminal_ref + '"]');
      const keys = runtime.locator('textarea[data-terminal-input-bridge]');
      await keys.waitFor({ state: 'attached', timeout: 5000 });
      const owns = () =>
        runtime.evaluate(
          (el) =>
            el.dataset.terminalIsController === 'true' &&
            el.querySelector('textarea') === globalThis.document.activeElement,
        );
      await until('direct keyboard focus in the terminal window', owns);
      await paused(prior);
      await app
        .locator('[data-turn-hold]')
        .first()
        .getByText('Redi is waiting for you', { exact: true })
        .waitFor({ state: 'visible', timeout: 6000 });
      const grid = () =>
        preview.evaluate((el) => ({
          cols: Number(el.dataset.cols),
          rows: Number(el.dataset.rows),
          sequence: Number(el.dataset.sequence),
        }));
      const own = await until('live view sized', async () => {
        const f = await grid();
        return f.cols > 0 && f.rows > 0 && f;
      });
      await app.keyboard.press('Escape');
      await app.keyboard.press('Control+u');
      await floating.locator('[data-floe-floating-window-control="maximize"]').click({ timeout: 4000 });
      const grip = floating.locator('..').locator('[data-floe-floating-window-resize-handle="se"]');
      await grip.waitFor({ timeout: 4000 });
      const origin = await grip.boundingBox();
      assert(origin);
      const x = origin.x + origin.width / 2,
        y = origin.y + origin.height / 2;
      await app.mouse.move(x, y);
      await app.mouse.down();
      await app.mouse.move(x - 132, y - 104, { steps: 10 });
      await app.mouse.up();
      await until('resize keeps keyboard focus', owns);
      const resized = await until('resized live frame after dragging', async () => {
        const f = await grid();
        return f.cols < own.cols && f.rows < own.rows && f;
      });
      await app.keyboard.insertText("printf 'WINDOW-%s-%s\\n' $shared $$; stty size");
      await app.keyboard.press('Enter');
      await until('user output while paused', async () => {
        const f = await grid();
        return f.sequence > resized.sequence;
      });
      await paused(prior);
      // Wait for the last resize acknowledgement, not an intermediate drag frame.
      const userFrame = await until('settled user geometry', async () => {
        const first = await grid();
        await pause(300);
        const last = await grid();
        return first.cols === last.cols && first.rows === last.rows && last;
      });
      await app.screenshot({
        path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'window-control.png'),
        animations: 'disabled',
      });
      const auto = (state.auto = {
        id: terminal_ref,
        before: prior,
        steps: [],
        sequence: 1,
        command: "printf 'RETURN-%s-%s\\n' $fromwindow $$",
      });
      await app.keyboard.insertText('export fromwindow=7319');
      await app.keyboard.press('Enter');
      await floating.getByRole('button', { name: 'Give back and resume', exact: true }).click({ timeout: 4000 });
      await keys.waitFor({ state: 'detached', timeout: 5000 });
      await until('automatic observe and input after handback', () => !state.auto && state.pending);
      assert.deepEqual(auto.steps, [prior + 1, prior + 2, prior + 3]);
      assert.deepEqual([auto.frame.cols, auto.frame.rows], [userFrame.cols, userFrame.rows]);
      assert(
        auto.frame.screen.includes('WINDOW-' + marker) &&
          auto.frame.screen.includes(userFrame.rows + ' ' + userFrame.cols),
      );
      report.autonomous = { turn: turn.turn_id, run: turn.run_id, before: prior, paused: prior, after: auto.steps };
      report.checks.push(
        'same active turn, no requests while typing and resizing, one fresh request initiates observe and write automatically',
      );
      await call(
        'floeterm_send_input',
        { terminal_ref, observation_ref: changed.observation_ref, text: 'echo WRONGLY-ACCEPTED', submit: true },
        true,
      );
      const returned = await until('Redi resumes with window state', async () => {
        const f = await observe();
        return f.screen.includes('RETURN-7319-' + report.shellPID) && (await matches(f)) && f;
      });
      report.handoff = {
        original: [changed.cols, changed.rows],
        maximized: [own.cols, own.rows],
        resized: [userFrame.cols, userFrame.rows],
        returned: [returned.cols, returned.rows],
      };
      report.checks.push(
        'take over in place, focused keyboard, Escape, drag both axes, stty size, stale input denied, hand back with the last input flushed and same shell',
      );
      await floating.locator('[data-floe-floating-window-control="close"]').click({ timeout: 4000 });
      await preview.waitFor({ state: 'hidden', timeout: 4000 });
      report.checks.push(
        'thread preview follows live frames and retains PTY geometry, input reference and grant across maximize and close',
      );
      await app
        .getByText(/\d+ tool calls/)
        .first()
        .click({ timeout: 5000 });
    }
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
    const beforeQuit = state.step;
    await client.take(terminal_ref, thread.thread_id, turn.turn_id);
    await paused(beforeQuit);
    await client.quit();
    await pause(500);
    assert.equal(state.step, beforeQuit);
    await client.open();
    await client.attach(terminal_ref, 'human');
    ({ app, panel } = client.view());
    await paused(beforeQuit);
    const humanControl = panel.locator('[data-terminal-control="human"] button').first();
    await humanControl.click({ timeout: 6000 });
    const continuation = (state.auto = { id: terminal_ref, before: beforeQuit, sequence: 2, steps: [], slow: true });
    await app.getByRole('menuitem', { name: 'Give back and resume', exact: true }).first().click({ timeout: 6000 });
    await until('fresh autonomous request', () => continuation.steps.length === 1);
    await client.quit();
    continuation.disconnected = true;
    await until('wake after reopen', () => !state.auto && state.pending);
    assert(continuation.frame.screen.includes('USER-' + marker));
    assert.deepEqual(continuation.steps, [beforeQuit + 1, beforeQuit + 2]);
    report.checks.push('paused through full client exit; same turn automatically observes human changes on return');
    report.checks.push('client exits immediately after give; resumed observation dispatched without a viewer');
    await client.open();
    await client.attach(terminal_ref);
    ({ app, panel } = client.view());
    const continued = (await client.api(route)).current;
    assert(continued.turn_id === turn.turn_id && continued.run_id === turn.run_id && !continued.pause_count);
    await panel.locator('[data-terminal-control="redi"] [data-terminal-share]').first().click();
    await app.getByRole('menuitem', { name: 'Open chat', exact: true }).click();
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
    assert.deepEqual(await client.api(route + '/commands'), []);
    const catalog = async (page, ids) => {
      const toggle = page.locator('.flower-thread-status-toggle:visible').first();
      await toggle.waitFor({ timeout: 6000 });
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      const group = page.locator('[data-status-terminals="' + thread.thread_id + '"]:visible');
      await until(
        'all live links in the conversation status',
        async () => (await group.locator('[data-status-terminal]').count()) === ids.length,
      );
      for (const id of ids) {
        const row = group.locator('[data-status-terminal="' + id + '"]');
        await until('idle session after release', async () =>
          (await row.textContent({ timeout: 2000 })).includes('Not shared'),
        );
        assert(await row.isEnabled());
      }
      assert.equal(await page.locator('[data-thread-terminals]:visible').count(), 0);
      return group;
    };
    const completed = await catalog(app, [terminal_ref]);
    await completed.locator('[data-status-terminal]').click();
    const idle = app.locator('[data-terminal-preview="' + terminal_ref + '"]');
    await idle.locator('canvas').waitFor({ timeout: 6000 });
    assert.equal(await idle.getByRole('button', { name: 'Stop sharing' }).count(), 0);
    await idle.getByRole('button', { name: 'Use here' }).click();
    await until('idle terminal keyboard', () =>
      idle.locator('[data-terminal-input-bridge]').evaluate((el) => el === globalThis.document.activeElement),
    );
    await app.keyboard.insertText('export idle_check=1');
    await app.keyboard.press('Enter');
    await app.locator('.rt-window [data-floe-floating-window-control="close"]').click();
    report.checks.push('completed turn retains a usable shell in conversation status without a model grant');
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
    const more = [];
    for (let i = 0; i < 2; i++)
      more.push((await call('floeterm_create_session', { title: 'Unviewed shell' })).terminal_ref);
    await toggleStatus();
    await onlyInStatus();
    const pick = async (id) => {
      await toggleStatus();
      await statusRow(id).click({ timeout: 4000 });
      const win = app.locator('[data-terminal-preview="' + id + '"]');
      await win.locator('canvas').waitFor({ timeout: 5000 });
      return win;
    };
    const closeMirror = () =>
      app.locator('.rt-window [data-floe-floating-window-control="close"]').click({ timeout: 5000 });
    const pauseCount = async (n) =>
      until('pause count ' + n, async () => {
        const active = (await client.api(route)).current;
        return (
          active.activity === 'active' &&
          active.turn_id === current.turn_id &&
          active.run_id === current.run_id &&
          (active.pause_count || 0) === n &&
          !active.pausing
        );
      });
    for (const id of [second, ...more]) {
      const row = statusRow(id);
      await until('disambiguated shared terminal', async () => (await row.innerText()).includes(id.slice(-6)));
      assert(
        await row
          .locator('bdi')
          .first()
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
        'clipped name',
      );
    }
    await app.screenshot({ path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'three-terminals.png') });
    const notice = () => app.locator('[data-turn-hold="' + thread.thread_id + '"]:visible');
    const decision = (id) => app.locator('.flower-status-panel [data-terminal-wait="' + id + '"]:visible');
    const beforeHolds = state.step;
    for (const [i, id] of more.entries()) {
      const win = await pick(id);
      await win.getByRole('button', { name: 'Take over', exact: true }).click();
      await pauseCount(i + 1);
      await win.locator('[data-terminal-input-bridge]').waitFor({ state: 'attached', timeout: 5000 });
      await closeMirror();
    }
    await until('both holds suspend provider', () => !state.pending);
    await notice().locator('[data-handoff-all]').waitFor({ timeout: 5000 });
    await onlyInStatus();
    assert(!(await notice().innerText()).includes('Unviewed shell'));
    await toggleStatus();
    await until('paused sibling identified', async () =>
      (await statusRow(second).getAttribute('aria-label')).includes('Paused'),
    );
    assert.equal(await app.locator('.flower-status-panel [data-terminal-wait]:visible').count(), 2);
    await app.screenshot({ path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'two-holds.png') });
    for (const [i, id] of more.entries()) {
      if (!i) {
        await decision(id).click({ timeout: 6000 });
      } else {
        const win = await pick(id);
        await win.getByRole('button', { name: 'Use here', exact: true }).click();
        await win.getByRole('button', { name: 'Give back and resume', exact: true }).click({ timeout: 6000 });
        await closeMirror();
      }
      await pauseCount(1 - i);
      if (!i) assert.equal(state.step, beforeHolds);
    }
    await until('one continuation after last return', () => state.pending);
    assert.equal(state.step, beforeHolds + 1);
    report.multiple = { before: beforeHolds, after: state.step, terminals: [terminal_ref, second, ...more] };
    report.checks.push(
      'terminal list only in floating status, three disambiguated names, two takeovers, only final give resumes',
    );
    const stopped = more[0];
    const stoppedAt = state.step;
    const previewToStop = await pick(stopped);
    await previewToStop.getByRole('button', { name: 'Take over', exact: true }).click();
    await pauseCount(1);
    await until('pause before revocation', () => !state.pending);
    await previewToStop.locator('[data-terminal-input-bridge]').waitFor({ state: 'attached', timeout: 5000 });
    await previewToStop.getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await previewToStop.waitFor({ state: 'detached', timeout: 5000 });
    await pauseCount(0);
    await notice().waitFor({ state: 'hidden', timeout: 5000 });
    await until('automatic continuation after stop', () => state.pending);
    assert.equal(state.step, stoppedAt + 1);
    assert(state.pending.context.includes('terminal_ref=' + stopped + ' status=sharing_stopped'));
    await call('floeterm_observe_screen', { terminal_ref: stopped }, true);
    const toggle = await toggleStatus();
    const restore = app.locator('[data-share-again="' + stopped + '"]:visible');
    await restore.waitFor({ timeout: 6000 });
    await until('stopped sharing action visible', () =>
      restore.evaluate((node) => globalThis.getComputedStyle(node.closest('.flower-status-panel')).opacity === '1'),
    );
    await app.screenshot({ path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'stopped.png') });
    const reconnectAt = state.step;
    await restore.click({ timeout: 5000 });
    await restore.waitFor({ state: 'hidden', timeout: 6000 });
    if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
    await until('model informed of explicit fresh grant', () => state.pending?.step === reconnectAt + 1);
    assert(state.pending.context.includes('terminal_ref=' + stopped + ' input=true history=false'));
    assert(state.pending.context.includes('terminal_ref=' + stopped + ' status=shared_again'));
    assert((await call('floeterm_observe_screen', { terminal_ref: stopped })).observation_ref);
    report.multiple.revocation = { id: stopped, before: stoppedAt, resumed: stoppedAt + 1 };
    report.checks.push(
      'stop automatically informs Redi, rejects stale reads and allows a fresh user grant without history',
    );
    const bulkAt = state.step;
    for (const [i, id] of more.entries()) {
      const win = await pick(id);
      await win.getByRole('button', { name: 'Take over', exact: true }).click();
      await pauseCount(i + 1);
      await win.locator('[data-terminal-input-bridge]').waitFor({ state: 'attached', timeout: 5000 });
      await closeMirror();
    }
    await until('both paused for group return', () => !state.pending);
    await notice().locator('[data-handoff-all]').click({ timeout: 5000 });
    await pauseCount(0);
    await until('one request after returning all', () => state.pending);
    assert.equal(state.step, bulkAt + 1);
    for (const id of more) assert(state.pending.context.includes('terminal_ref=' + id + ' input=true'));
    report.multiple.bulk = { before: bulkAt, after: state.step };
    report.checks.push('return all releases both original holds with a single provider wake');
    // A real shell can also end without a viewer or human takeover. The
    // pending provider request must be replaced by one carrying that fact.
    const exiting = (await call('floeterm_create_session', { title: 'Unviewed shell' })).terminal_ref;
    const last = await call('floeterm_observe_screen', { terminal_ref: exiting });
    await call('floeterm_send_input', {
      terminal_ref: exiting,
      observation_ref: last.observation_ref,
      text: 'sleep 1; exit',
      submit: true,
    });
    const awaiting = state.step;
    await until('autonomous PTY exit reported to pending model', () =>
      state.pending?.context.includes('terminal_ref=' + exiting + ' status=closed'),
    );
    assert.equal(state.step, awaiting + 1);
    await pauseCount(0);
    report.checks.push('unattended PTY exit interrupts a pending response and delivers the closure on the same turn');
    // Three concurrent holds: revoke, exit privately, return one, quit, then
    // exit the last held shell. No extra user input can advance the turn.
    const closing = [];
    for (let i = 0; i < 2; i++)
      closing.push((await call('floeterm_create_session', { title: 'Unviewed shell' })).terminal_ref);
    const sibling = await call('floeterm_observe_screen', { terminal_ref: second });
    assert(sibling.observation_ref);
    const baseline = state.step;
    const checkpoints = [];
    const held = async (count, event) => {
      await pauseCount(count);
      await until('closed interrupted model stream', () => !state.pending);
      assert.equal(state.step, baseline, event + ' unexpectedly woke the model');
      checkpoints.push({ event, count, requests: state.step });
    };
    const take = async (id, count) => {
      const win = await pick(id);
      await win.getByRole('button', { name: 'Take over', exact: true }).click({ timeout: 5000 });
      await until('keyboard in ' + id, () =>
        win.locator('[data-terminal-input-bridge]').evaluate((el) => el === globalThis.document.activeElement),
      );
      await held(count, 'take ' + id);
      return win;
    };
    await take(more[0], 1);
    await closeMirror();
    await take(closing[1], 2);
    await closeMirror();
    const privateWindow = await take(closing[0], 3);
    await privateWindow.getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await privateWindow.waitFor({ state: 'detached', timeout: 5000 });
    await held(2, 'stop first');
    await decision(closing[0]).waitFor({ state: 'detached', timeout: 5000 });
    const exitShell = async (id) => {
      const win = app.locator('[data-terminal-preview="' + id + '"]');
      await win.getByRole('button', { name: 'Use here', exact: true }).click({ timeout: 5000 });
      await until('foreground keyboard', () =>
        win.locator('[data-terminal-input-bridge]').evaluate((el) => el === globalThis.document.activeElement),
      );
      await app.keyboard.insertText('exit');
      await app.keyboard.press('Enter');
      await win.waitFor({ state: 'detached', timeout: 8000 });
    };
    await toggleStatus();
    await app.locator('[data-status-terminal="' + closing[0] + '"]:visible').click({ timeout: 5000 });
    await exitShell(closing[0]);
    await held(2, 'private shell exit');
    await toggleStatus();
    await decision(more[0]).click({ timeout: 6000 });
    await held(1, 'other keyboard returned');
    await decision(more[0]).waitFor({ state: 'detached', timeout: 5000 });
    await app.screenshot({ path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'last-hold.png') });
    await client.quit();
    await client.open();
    await client.attach(more[1]);
    ({ app, panel } = client.view());
    await held(1, 'reopened, one live keyboard remains');
    await panel
      .locator('[data-terminal-share="' + more[1] + '"]:visible')
      .first()
      .click({ timeout: 5000 });
    await app.getByRole('menuitem', { name: 'Open chat', exact: true }).click({ timeout: 5000 });
    await toggleStatus();
    await decision(closing[1]).waitFor({ timeout: 6000 });
    assert.equal(await app.locator('.flower-status-panel [data-terminal-wait]:visible').count(), 1);
    await onlyInStatus();
    await app.locator('[data-status-terminal="' + closing[1] + '"]:visible').click({ timeout: 5000 });
    await exitShell(closing[1]);
    await pauseCount(0);
    await notice().waitFor({ state: 'hidden', timeout: 5000 });
    await until('one fresh request after exit', () => state.pending);
    assert.equal(state.step, baseline + 1);
    const facts = [
      'terminal_ref=' + closing[0] + ' status=sharing_stopped',
      'terminal_ref=' + closing[1] + ' status=closed',
    ];
    for (const fact of facts) assert(state.pending.context.includes(fact), 'missing ' + fact);
    assert(!state.pending.context.includes('terminal_ref=' + closing[0] + ' status=closed'), 'private exit leaked');
    report.multiple.exits = { closing, checkpoints, facts, after: state.step };
    report.checks.push(
      'stop during three holds, private exit, partial handback, quit, reopen and final PTY exit wake once with exact facts',
    );
    await call(
      'floeterm_send_input',
      {
        terminal_ref: second,
        observation_ref: sibling.observation_ref,
        text: 'WRONGLY-ACCEPTED',
      },
      true,
    );
    for (const id of closing) await call('floeterm_observe_screen', { terminal_ref: id }, true);
    report.checks.push('pre-pause sibling input and observation of both withdrawn terminals rejected');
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
    await exerciseSplit(client, report, state, second, call, until, catalog);
    if (process.env.REDEVEN_TERMINAL_STREAM_STRESS === '1') {
      const { exerciseTerminalStream } = await import('./terminalStreamStability.mjs');
      state.finished = false;
      state.pending = null;
      await exerciseTerminalStream(client.view(), report, state, second, until);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
async function exerciseSplit(client, report, state, id, call, until, catalog) {
  const { app, panel } = client.view();
  const output = process.env.FLOEGENCE_TEST_REPORTS;
  const trigger = panel.locator('[data-terminal-share="' + id + '"]:visible').first();
  const chat = panel.locator('[data-terminal-redi="' + id + '"]:visible');
  const screen = panel.locator('[data-terminal-runtime-session="' + id + '"]:visible');
  const size = () => screen.evaluate((el) => [el.clientWidth, el.clientHeight]);
  const starting = await size();
  await screen.locator('canvas[data-terminal-semantic-canvas]').click({ button: 'right', timeout: 5000 });
  const ask = app.getByRole('menuitem', { name: 'Ask Redi', exact: true });
  await ask.waitFor({ timeout: 5000 });
  assert.equal(await app.getByRole('menuitem', { name: 'Share terminal with Redi' }).count(), 0);
  await ask.click();
  const direction = (page, name) => page.getByRole('menuitem', { name: 'Ask ' + name, exact: true });
  await direction(app, 'right').waitFor({ timeout: 4000 });
  const menuColors = await direction(app, 'right').evaluate((el) => {
    const child = el.closest('[role="menu"]');
    const root = child.parentElement.closest('[role="menu"]');
    const work = root.closest('[data-terminal-work-area]');
    const probe = globalThis.document.createElement('div');
    probe.style.backgroundColor = 'var(--popover)';
    probe.style.color = 'var(--foreground)';
    work.append(probe);
    const colors = (node) => {
      const style = globalThis.getComputedStyle(node);
      return [style.color, style.backgroundColor];
    };
    const result = [colors(probe), colors(root), colors(child)];
    probe.remove();
    return result;
  });
  assert.deepEqual(menuColors[0], menuColors[1]);
  assert.deepEqual(menuColors[1], menuColors[2]);
  report.contextMenu = menuColors;
  await app.screenshot({ path: path.join(output, 'context-menu.png'), animations: 'disabled' });
  assert.equal(await panel.locator('.tr-place,.tr-preview').count(), 0);
  assert.deepEqual(await size(), starting);
  await direction(app, 'right').press('Escape');
  await app.keyboard.press('Escape');
  assert.equal(await chat.count(), 0);
  const canvasNode = await screen.locator('canvas[data-terminal-semantic-canvas]').elementHandle();
  await canvasNode.evaluate((el) => {
    const sample = { frames: 0, blank: 0, removed: 0, away: 0, alternate: 0, loading: 0 };
    const workspace = el.closest('[data-terminal-panel-variant]');
    const observer = new globalThis.MutationObserver((records) => {
      for (const record of records)
        for (const node of record.removedNodes) if (node === el || node.contains(el)) sample.removed++;
    });
    observer.observe(globalThis.document.body, { childList: true, subtree: true });
    let raf;
    const check = () => {
      // A cold target has a loading curtain until its first real paint.
      // Require continuous coverage by the original or the requested pane.
      const visible = (node) =>
        node?.isConnected &&
        node.clientWidth &&
        node.clientHeight &&
        node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const painted = (node) => visible(node) && node.width && node.height;
      if (el.visitingStatus && !workspace.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        sample.away++;
      else {
        sample.frames++;
        if (!painted(el)) {
          const other =
            el.alternate && workspace.querySelector('[data-terminal-runtime-session="' + el.alternate + '"]');
          if (other && painted(other.querySelector('canvas[data-terminal-semantic-canvas]'))) sample.alternate++;
          else if (other && visible(other.querySelector('.redeven-terminal-loading-curtain'))) sample.loading++;
          else sample.blank++;
        }
      }
      raf = globalThis.requestAnimationFrame(check);
    };
    check();
    el.stopSampling = () => {
      observer.disconnect();
      globalThis.cancelAnimationFrame(raf);
      return sample;
    };
  });
  await trigger.click();
  for (const side of ['below', 'right', 'left', 'above']) await direction(app, side).waitFor({ timeout: 4000 });
  await direction(app, 'right').hover();
  const menuBox = await direction(app, 'right').boundingBox(),
    buttonBox = await trigger.boundingBox();
  assert(menuBox && buttonBox && Math.abs(menuBox.x + menuBox.width - buttonBox.x - buttonBox.width) < 12);
  await app.screenshot({ path: path.join(output, 'placement.png'), animations: 'disabled' });
  const edge = 'right';
  await direction(app, edge).click({ timeout: 4000 });
  const header = (host) => host.locator('[data-redi-header="' + id + '"]:visible');
  const closeChat = (host) => header(host).locator('button').last().click({ timeout: 5000 });
  const editor = chat.locator('.flower-composer textarea:visible');
  await editor.waitFor({ timeout: 10000 });
  const divider = panel.locator('[data-floe-split-divider]:visible');
  assert.equal(await divider.count(), 1);
  const noChips = async () => {
    assert.equal(await chat.locator('.tr-chip, .rt-strip, .flower-composer-anchor [data-terminal-context]').count(), 0);
    assert.equal(await app.locator('[data-terminal-preview]').count(), 0);
  };
  const toggle = header(panel).locator('.flower-thread-status-toggle');
  const highlight = panel.locator('[data-terminal-highlight]:visible');
  const locate = async (target, threadID, expected) => {
    await noChips();
    const before = await size();
    const controller = await screen.getAttribute('data-terminal-is-controller');
    await toggle.click({ timeout: 6000 });
    const group = chat.locator('[data-status-terminals="' + threadID + '"]:visible');
    const row = group.locator('[data-status-terminal="' + target + '"]');
    await row.waitFor({ timeout: 6000 });
    assert.equal(await group.locator('[data-status-terminal]').count(), expected);
    assert.equal(await row.getAttribute('aria-haspopup'), null);
    await until('status animation settled', () =>
      row.evaluate((el) => globalThis.getComputedStyle(el.closest('.flower-status-panel')).opacity === '1'),
    );
    await app.screenshot({ path: path.join(output, 'pane-status-' + expected + '.png'), animations: 'disabled' });
    if (target !== id)
      await canvasNode.evaluate((el, alternate) => {
        el.alternate = alternate;
      }, target);
    await row.click({ timeout: 5000 });
    await highlight.waitFor({ timeout: 5000 });
    await highlight.locator('canvas[data-terminal-semantic-canvas]').waitFor({ timeout: 5000 });
    assert.equal(await highlight.getAttribute('data-floe-split-pane'), target);
    assert.equal(await app.locator('[data-terminal-preview]').count(), 0);
    if (target === id) {
      await until('highlight visible', () =>
        highlight.evaluate((el) => Number(globalThis.getComputedStyle(el, '::after').opacity) > 0.9),
      );
      await app.screenshot({ path: path.join(output, 'pane-highlight.png') });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert(await toggle.evaluate((el) => globalThis.document.activeElement === el));
      assert.deepEqual(await size(), before);
      assert.equal(await screen.getAttribute('data-terminal-is-controller'), controller);
      assert(await canvasNode.evaluate((el) => el.isConnected));
      await noChips();
    }
    await highlight.waitFor({ state: 'hidden', timeout: 4000 });
  };
  await noChips();
  assert.equal(await chat.evaluate((el) => el.closest('[data-floe-split-pane]').dataset.floeSplitPane), 'redi:' + id);
  const bounds = await divider.boundingBox();
  assert(bounds);
  const old = await size();
  report.divider = { bounds, old };
  assert(
    await divider.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return globalThis.document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el;
    }),
  );
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  await app.mouse.move(x, y);
  await app.mouse.down();
  await app.mouse.move(x - (edge === 'right' ? 48 : 0), y - (edge === 'bottom' ? 48 : 0), { steps: 5 });
  await app.mouse.up();
  report.divider.ratio = await divider.getAttribute('aria-valuenow');
  await until('resize split by dragging', async () => {
    const next = await size();
    return next[0] < old[0] || next[1] < old[1];
  });
  await divider.press(edge === 'right' ? 'ArrowRight' : 'ArrowDown');
  await canvasNode.evaluate((el) => {
    el.visitingStatus = true;
  });
  const idleThread = await chat
    .locator('[data-flower-selected-thread-id]:visible')
    .first()
    .getAttribute('data-flower-selected-thread-id', { timeout: 6000 });
  await locate(id, idleThread, 4);
  await locate(report.multiple.terminals[2], idleThread, 4);
  await panel
    .locator('button[data-terminal-session-id="' + id + '"]')
    .first()
    .click({ timeout: 5000 });
  await editor.waitFor({ timeout: 6000 });
  await canvasNode.evaluate((el) => {
    el.alternate = undefined;
  });
  report.checks.push(
    'embedded status resolves four idle shells by ID, highlights the visible pane and reveals a hidden namesake without a preview',
  );
  await header(panel).getByRole('button', { name: 'Open chat' }).click({ timeout: 6000 });
  const returned = await catalog(app, report.multiple.terminals);
  await app.screenshot({ path: path.join(output, 'status-terminals.png'), animations: 'disabled' });
  await returned.locator('[data-status-terminal="' + id + '"]').click();
  await app.locator('[data-terminal-preview="' + id + '"] canvas').waitFor({ timeout: 6000 });
  await app.locator('.rt-window').getByRole('button', { name: 'Open in Terminal' }).click({ timeout: 5000 });
  await screen.waitFor({ timeout: 6000 });
  await canvasNode.evaluate((el) => {
    el.visitingStatus = false;
  });
  report.checks.push(
    'all four shell links across two completed turns survive full client exit, status opens exact shell',
  );
  await header(panel).locator('.tr-history button').click();
  await app.getByRole('menuitem', { name: 'New chat', exact: true }).click({ timeout: 3000 });
  await header(panel).getByRole('button', { name: 'Open chat' }).waitFor({ state: 'hidden', timeout: 5000 });
  await chat.getByRole('button', { name: 'What is this terminal waiting for?' }).waitFor({ timeout: 5000 });
  await editor.fill('Read the existing terminal from this split.');
  // Use the terminal's actual renderer selection and the same embedded draft.
  const canvas = screen.locator('canvas[data-terminal-semantic-canvas]');
  const cell = await canvas.evaluate((el) => ({
    x: el.getBoundingClientRect().x,
    y: el.getBoundingClientRect().y,
    w: Number(el.dataset.terminalCellWidth),
    h: Number(el.dataset.terminalCellHeight),
  }));
  const line = cell.y + cell.h * 5.5;
  await app.mouse.move(cell.x + 1, line);
  await app.mouse.down();
  await app.mouse.move(cell.x + cell.w * 20, line, { steps: 6 });
  await app.mouse.up();
  await app.mouse.click(cell.x + cell.w * 5, line, { button: 'right' });
  await ask.click({ timeout: 5000 });
  await chat
    .locator('.flower-composer-reference-chip[data-reference-kind="snapshot"]')
    .first()
    .waitFor({ timeout: 3000 });
  assert(
    (
      await chat.locator('.flower-composer-reference-chip[data-reference-kind="snapshot"]').first().textContent()
    ).includes('Selection'),
  );
  await until('draft reference settles above the editor', () =>
    editor.evaluate(
      (el) =>
        el.getBoundingClientRect().bottom <=
        el.closest('.flower-composer').querySelector('.flower-composer-footer').getBoundingClientRect().top + 1,
    ),
  );
  const palette = await editor.evaluate((el) => {
    const field = globalThis.getComputedStyle(el),
      box = globalThis.getComputedStyle(el.closest('.flower-composer'));
    const surface = globalThis.getComputedStyle(el.closest('.tr-chat'));
    const probe = globalThis.document.createElement('span');
    el.parentElement.append(probe);
    probe.style.backgroundColor = 'color-mix(in srgb, var(--background) 92%, var(--foreground))';
    const expected = globalThis.getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      mode: surface.colorScheme,
      foreground: surface.color,
      background: surface.backgroundColor,
      text: field.color,
      fill: box.backgroundColor,
      expected,
    };
  });
  report.palette = palette;
  assert.equal(palette.text, palette.foreground);
  assert.equal(palette.fill, palette.expected);
  assert.equal(await editor.inputValue(), 'Read the existing terminal from this split.');
  await app.screenshot({ path: path.join(output, 'draft.png'), animations: 'disabled' });
  const chatHandle = await editor.elementHandle();
  const shellPane = panel.locator('[data-floe-split-pane="' + id + '"]');
  await header(panel).dragTo(shellPane, { timeout: 5000 });
  await until(
    'swap by dragging the chat header',
    async () => (await chat.boundingBox()).x < (await screen.boundingBox()).x,
  );
  assert(await chatHandle.evaluate((el) => el.isConnected));
  assert.equal(await editor.inputValue(), 'Read the existing terminal from this split.');
  await closeChat(panel);
  await until(
    'close restores terminal geometry',
    async () => JSON.stringify(await size()) === JSON.stringify(starting),
  );
  await trigger.click();
  await direction(app, 'below').click();
  await until(
    'draft retained after close',
    async () => (await editor.inputValue()) === 'Read the existing terminal from this split.',
  );
  assert((await size())[1] < starting[1]);
  await trigger.click();
  await direction(app, edge).click();
  assert.equal(await chat.count(), 1);
  await until('move restores horizontal split', async () => (await size())[0] < starting[0]);
  report.continuity = await canvasNode.evaluate((el) => el.stopSampling());
  assert(
    report.continuity.frames > 3 && !report.continuity.removed && !report.continuity.blank,
    JSON.stringify(report.continuity),
  );
  state.finished = false;
  state.pending = null;
  await chat.locator('[data-flower-primary-action="send"]').click({ timeout: 5000 });
  const first = await until('first split request', () => state.pending);
  assert(first.context.includes('terminal_ref=' + id + ' input=true history=false'));
  assert(first.context.includes('Read the existing terminal from this split.'));
  assert(first.context.includes('FINISHED-5491-'));
  report.checks.push(
    'one Ask Redi route preserves typed text and submits selected terminal text to the same conversation',
  );
  const status = async () => {
    if (client.watch) return (await client.watch())[id];
    const control = client
      .view()
      .panel.locator('[data-terminal-share="' + id + '"]:visible')
      .first();
    return control.evaluate((el) => {
      const owner = el.closest('.tr-controls').dataset;
      return owner.terminalControl
        ? { input: owner.terminalControl === 'redi', turn_id: owner.turnId, thread_id: owner.threadId }
        : null;
    });
  };
  const initial = await status();
  assert(initial && initial.input && initial.turn_id);
  await locate(id, initial.thread_id, 1);
  assert.deepEqual(await status(), initial);
  report.checks.push(
    'live embedded status dismisses on selection, retains keyboard focus in Redi, canvas, controller, grant and geometry',
  );
  const read = () => call('floeterm_observe_screen', { terminal_ref: id });
  const frame = await read();
  assert.equal(frame.input, true);
  assert(frame.observation_ref);
  report.checks.push(
    'four-direction menu, cancel, drag and keyboard resize, retained draft, header swap, move, uninterrupted canvas, immediate input on exact shell',
  );
  await app.screenshot({ path: path.join(output, 'split.png') });
  await client.quit();
  const offline = await read();
  assert.deepEqual([offline.cols, offline.rows], [frame.cols, frame.rows]);
  await client.open();

  const { panel: back, app: again } = client.view();
  await back
    .locator('button[data-terminal-session-id="' + id + '"]')
    .first()
    .click({ timeout: 8000 });
  const icon = back.locator('[data-terminal-share="' + id + '"]:visible').first();
  await icon.waitFor({ timeout: 6000 });
  await back
    .locator('[data-terminal-sharing-state="' + id + '"]')
    .first()
    .waitFor({ timeout: 6000 });
  const renewed = await until('resumed split grant', status);
  assert.equal(renewed.thread_id, initial.thread_id);
  assert.equal(renewed.turn_id, initial.turn_id);
  await header(back).waitFor({ timeout: 6000 });
  const reopened = back.locator('[data-terminal-redi="' + id + '"]:visible');
  await reopened
    .getByText('Read the existing terminal from this split.', { exact: true })
    .first()
    .waitFor({ timeout: 9000 });
  await screenAsk(back, again, id);
  assert(renewed.input);
  await until('input granted', async () => (await status())?.input);
  const controlled = await read();
  assert(controlled.observation_ref);
  for (const mark of [
    back.locator('[data-terminal-sharing-state="' + id + '"]').first(),
    icon.locator('xpath=ancestor::div[contains(@class,"tr-controls")]').locator('.tr-state'),
  ]) {
    await mark.locator('svg[data-redi-scene="working"]:not([data-redi-still])').waitFor({ timeout: 5000 });
    assert.equal((await mark.textContent()).trim(), '');
  }
  await back.locator('.tr-take:visible').first().click();
  await until('pause from split', () => !state.pending);
  const card = reopened.locator('[data-turn-hold]');
  const give = card.locator('[data-handoff-return="' + id + '"]');
  await give.waitFor({ timeout: 5000 });
  await icon.click();
  const menuItems = again.locator('[role="menu"]:visible [role="menuitem"]');
  const returnItem = again.getByRole('menuitem', { name: 'Give back and resume', exact: true }).first();
  await returnItem.waitFor({ timeout: 5000 });
  assert((await menuItems.count()) >= 4);
  assert(await menuItems.evaluateAll((items) => items.every((el) => !!el.querySelector('svg'))));
  const bg = () => returnItem.evaluate((el) => globalThis.getComputedStyle(el).backgroundColor);
  const normal = await bg();
  await returnItem.hover();
  await until('distinct menu hover', async () => (await bg()) !== normal);
  await again.screenshot({ path: path.join(output, 'handoff-menu.png'), animations: 'disabled' });
  report.handoffMenu = { normal, hover: await bg(), icons: await menuItems.count() };
  await again.keyboard.press('Escape');
  await returnItem.waitFor({ state: 'hidden', timeout: 5000 });
  const direct = (state.auto = { id, before: state.step, sequence: 1, steps: [] });
  await give.click({ timeout: 5000 });
  await until('direct return from split', () => !state.auto && state.pending);
  assert.deepEqual(direct.steps, [direct.before + 1, direct.before + 2]);
  await card.waitFor({ state: 'hidden', timeout: 4000 });
  report.checks.push(
    'animated Redi marks without text, menu icon and hover, return from split chat with current keyboard',
  );
  await again.screenshot({ path: path.join(output, 'in-control.png'), animations: 'disabled' });
  await closeChat(back);
  const takeover = back.locator('.tr-take:visible').first();
  await again.mouse.move(20, 100);
  const visibleLayer = (name) =>
    takeover.locator(name).evaluate((el) => globalThis.getComputedStyle(el).opacity === '1');
  await until('normal Redi label', () => visibleLayer('.tr-state'));
  const atRest = await takeover.boundingBox();
  await takeover.hover();
  await until('takeover label on hover', () => visibleLayer('.tr-action'));
  assert.deepEqual(await takeover.boundingBox(), atRest);
  await again.screenshot({ path: path.join(output, 'takeover.png'), animations: 'disabled' });
  await takeover.click();
  await until('take over hidden chat', async () => !(await status()).input);
  await until('split request retired', () => !state.pending);
  const prior = state.step;
  const menu = back.locator('[data-terminal-control="human"] button').first();
  await menu.click();
  state.auto = { id, before: prior, sequence: 2, steps: [] };
  await again.getByRole('menuitem', { name: 'Give back and resume', exact: true }).first().click({ timeout: 5000 });
  await until('silent handback', () => !state.auto && state.pending);
  assert.equal(state.step, prior + 2);
  report.checks.push('no keystroke or chat message needed for automatic continuation');
  await back.getByRole('button', { name: 'Take over' }).first().click();
  await until('retired again', () => !state.pending);
  await menu.click();
  await again.getByRole('menuitem', { name: 'Stop sharing' }).first().click();
  await until('revoke hidden chat', async () => !(await status()));
  if (!client.watch) {
    await until('automatically resume without terminal', () => state.pending);
    assert(state.pending.context.includes('terminal_ref=' + id + ' status=sharing_stopped'));
    await call('floeterm_observe_screen', { terminal_ref: id }, true);
    state.finished = true;
    state.pending.answer();
  }
  const ended = await until('settled split', async () => {
    const { current } = await client.api('/_redeven_proxy/api/ai/threads/' + initial.thread_id);
    return current.turn_id === initial.turn_id && current.activity === 'idle' && current;
  });
  report.splitOutcome = ended.last_outcome;
  assert.equal(ended.last_outcome, client.watch ? 'cancelled' : 'completed');
  await icon.click();
  await direction(again, edge).click();
  await header(back).locator('.flower-thread-status-toggle').click({ timeout: 6000 });
  const option = reopened.locator('.flower-status-panel input[role="switch"]');
  await option.waitFor({ timeout: 6000 });
  assert.equal(await option.isChecked(), false);
  assert.equal(await reopened.locator('.tr-chip, .rt-strip').count(), 0);
  await again.screenshot({ path: path.join(output, 'split-ended.png'), animations: 'disabled' });
  await again.keyboard.press('Escape');
  await option.waitFor({ state: 'hidden', timeout: 5000 });
  await back.locator('[data-terminal-view-list] [role=status]').first().waitFor({ state: 'detached', timeout: 5000 });
  const activeRow = back.locator('[data-terminal-view-row]:has([data-terminal-view-id][aria-pressed=true])');
  const originalSurface = await back.locator('[data-terminal-runtime-session="' + id + '"]:visible').elementHandle();
  await activeRow.locator('.terminal-view-actions').first().click({ timeout: 5000 });
  await again.getByRole('menuitem', { name: 'Delete view' }).click({ timeout: 5000 });
  await header(back).waitFor({ state: 'hidden', timeout: 5000 });
  await activeRow.waitFor({ state: 'detached', timeout: 5000 });
  await back.locator('[data-terminal-view-list] [role=status]').first().waitFor({ state: 'detached', timeout: 5000 });
  await icon.waitFor({ timeout: 4000 });
  assert(await originalSurface.evaluate((el) => el.isConnected && el.clientWidth > 0));
  await again.screenshot({ path: path.join(output, 'after-delete.png') });
  await icon.click();
  await direction(again, edge).click();
  await reopened
    .getByText('Read the existing terminal from this split.', { exact: true })
    .first()
    .waitFor({ timeout: 8000 });
  report.checks.push('delete populated view, retain live shell and reopen the same conversation');
  report.checks.push(
    'split survives client exit with same thread, turn and geometry; give, collapse, take, stale input and revoke verified',
  );
}

async function screenAsk(panel, app, id) {
  const editor = panel.locator('[data-terminal-redi="' + id + '"] .flower-composer textarea:visible');
  await editor.fill('Keep this question');
  const menu = panel.locator('button[data-terminal-session-id="' + id + '"]').first();
  await menu.click({ button: 'right', timeout: 5000 });
  await app.getByRole('menuitem', { name: 'Ask Redi', exact: true }).click({ timeout: 4000 });
  assert.equal(await panel.locator('.tr-place:visible').count(), 0);
  assert.equal(await editor.inputValue(), 'Keep this question');
  await editor.fill('');
}
