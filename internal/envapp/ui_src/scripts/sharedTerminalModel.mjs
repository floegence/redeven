import assert from 'node:assert/strict';
import { waitForTrace, sendTerminalCommand } from './checkSemanticTerminalCarrier.mjs';
import { PNG } from 'pngjs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';

// Check compositor frames as well as DOM visibility. A flat pane can still
// have a connected editor. Exclude the pane header, borders and dividers.
async function recordSplitPaint(chat) {
  const page = chat.page();
  const box = await chat.boundingBox();
  const viewport = await page.evaluate(() => ({ width: globalThis.innerWidth, height: globalThis.innerHeight }));
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let overflow = false;
  const receive = ({ data, sessionId }) => {
    if (frames.length < 120) frames.push(data);
    else overflow = true;
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  };
  cdp.on('Page.screencastFrame', receive);
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 960, maxHeight: 720, everyNthFrame: 1 });
  return async () => {
    await cdp.send('Page.stopScreencast');
    cdp.off('Page.screencastFrame', receive);
    await cdp.detach();
    assert(!overflow, 'First send exceeded the frame capture budget');
    const paint = { frames: frames.length, emptyTranscript: 0, emptyComposer: 0 };
    for (const [index, data] of frames.entries()) {
      const bytes = Buffer.from(data, 'base64');
      const image = PNG.sync.read(bytes);
      const x = (dx) => Math.round((box.x + dx) * image.width / viewport.width);
      const y = (dy) => Math.round((box.y + dy) * image.height / viewport.height);
      const hasInk = (top, bottom) => {
        let low = 255, high = 0;
        for (let row = y(top); row < y(bottom); row++) {
          for (let col = x(6); col < x(box.width - 6); col++) {
            const offset = (row * image.width + col) * 4;
            const value = (image.data[offset] + image.data[offset + 1] + image.data[offset + 2]) / 3;
            low = Math.min(low, value);
            high = Math.max(high, value);
            if (high - low > 45) return true;
          }
        }
        return false;
      };
      const transcript = hasInk(6, box.height / 2);
      const composer = hasInk(box.height - 94, box.height - 6);
      if (!transcript) paint.emptyTranscript++;
      if (!composer) paint.emptyComposer++;
      if (index === frames.length - 1 || !composer || !transcript) {
        const file = !composer || !transcript ? 'blank-' + index : 'visible';
        await writeFile(path.join(process.env.FLOEGENCE_TEST_REPORTS, 'first-send-' + file + '.png'), bytes);
      }
    }
    return paint;
  };
}

// Capture every rendering opportunity during draft admission, including the
// interval before the provider sees a request and the first history read.
export async function sampleSplitSend(chat, text, capturePaint = false) {
  const stopPaint = capturePaint && await recordSplitPaint(chat);
  const sample = await chat.evaluateHandle((pane, prompt) => {
    const win = pane.ownerDocument.defaultView;
    const editor = pane.querySelector('.flower-composer textarea');
    const layout = pane.querySelector('.flower-embedded-layout');
    const result = { frames: 0, missing: 0, replaced: 0, gap: 0, duplicates: 0, messages: 0 };
    const visible = (node) => node?.isConnected && node.clientHeight > 0 && node.clientWidth > 0 &&
      node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
    let raf;
    const tick = () => {
      result.frames++;
      const field = pane.querySelector('.flower-composer textarea');
      if (!visible(field) || field.closest('[inert]')) result.missing++;
      if (field !== editor || !layout?.isConnected) result.replaced++;
      const messages = [...pane.querySelectorAll('[data-flower-message-role="user"]')]
        .filter((row) => row.textContent.includes(prompt) && visible(row));
      if (messages.length > 1) result.duplicates++;
      if (messages.length) result.messages++;
      else if (field?.value !== prompt || result.messages) result.gap++;
      raf = win.requestAnimationFrame(tick);
    };
    raf = win.requestAnimationFrame(tick);
    return () => {
      win.cancelAnimationFrame(raf);
      return result;
    };
  }, text);
  return async () => {
    const data = await sample.evaluate(async (stop) => {
      for (let i = 0; i < 12; i++) await new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
      return stop();
    });
    await sample.dispose();
    if (stopPaint) {
      data.paint = await stopPaint();
      assert(data.paint.frames >= 2 && !data.paint.emptyTranscript && !data.paint.emptyComposer,
        'Blank split during send: ' + JSON.stringify(data));
    }
    assert(data.frames >= 12 && data.messages && !data.missing && !data.replaced && !data.gap && !data.duplicates,
      'Split send lost composer or message continuity: ' + JSON.stringify(data));
    return data;
  };
}

export function userInputLines(context) {
  const providerInput = JSON.parse(context).filter(item => item.role === 'user');
  const payloads = providerInput.flatMap(item => typeof item.content === 'string' ? [item.content] :
    Array.isArray(item.content) ? item.content.map(part => part.text).filter(Boolean) : []);
  return payloads.flatMap(value => value.split('\n'));
}

// Inspect the final Responses request, including strict provider schemas.
function assertTerminalTools(tools, report) {
  const terminal = tools.filter((tool) => /^(command|shared_terminal|terminal|floeterm)_/.test(tool.name));
  const descriptions = {
    command_run: /ordinary commands.*process_id/,
    command_read_output: /output stream.*command_run.*process_id/,
    command_write_stdin: /command_run.*process_id/,
    command_terminate: /command_run.*process_id/,
    shared_terminal_create: /user-visible shared Redeven terminal.*command_run.*shared_terminal_observe_screen/,
    shared_terminal_observe_screen: /screen.*shared Redeven terminal.*terminal_ref.*observation_ref/,
    shared_terminal_send_input: /shared Redeven terminal.*terminal_ref.*observation_ref.*shared_terminal_observe_screen/,
  };
  report.terminalTools = terminal.map((tool) => tool.name).sort();
  assert.deepEqual(report.terminalTools, Object.keys(descriptions).sort());
  for (const { name, description, parameters } of terminal) {
    assert.match(description, descriptions[name]);
    const props = parameters.properties;
    assert.equal('process_id' in props, name.startsWith('command_') && name !== 'command_run');
    assert.equal('terminal_ref' in props, name.startsWith('shared_terminal_') && name !== 'shared_terminal_create');
    assert.equal('observation_ref' in props, name === 'shared_terminal_send_input');
    for (const key of ['screen_ref', 'row_start', 'row_count']) assert.equal(key in props, name === 'shared_terminal_observe_screen');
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
        input.tools.some((tool) => tool.name === 'shared_terminal_observe_screen'),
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
          arguments: JSON.stringify(name === 'user_ask' ? args : { description: 'Shared operation ' + step, ...args }),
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
      name === 'shared_terminal_send_input' &&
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
    // Each admission precedes a real client exit. Only provider traffic can
    // advance the turn until the next distinct client has authenticated.
    const offlineTurn = async (label, permission_type = 'full_access') => {
      state.finished = false;
      state.pending = null;
      const { thread } = await client.api('/_redeven_proxy/api/ai/threads', 'POST', {
        client_request_id: label,
        title: label,
        model_id: model,
        permission_type,
      });
      const url = '/_redeven_proxy/api/ai/threads/' + thread.thread_id;
      const receipt = await client.api(url + '/turns', 'POST', { ...body, client_request_id: label + '-start' });
      await client.quit();
      const request = await until('unattended ' + label, () => state.pending);
      const finish = async (reopen) => {
        state.finished = true;
        state.pending.answer();
        if (reopen) await client.open();
        const done = await until('completed ' + label, async () => {
          const { current } = await client.api(url);
          return current.activity === 'idle' && current;
        });
        assert.equal(done.turn_id, receipt.turn_id);
        assert.equal(done.last_outcome, 'completed');
      };
      return { request, url, finish, receipt };
    };
    const unattended = await offlineTurn('unattended');
    const detachedCommand = async (token) => {
      const result = await call('command_run', { command: "printf 'confirmed-%s' " + token, yield_ms: 1000 });
      assert(JSON.stringify(result).includes('confirmed-' + token), JSON.stringify(result).slice(0, 300));
    };
    await detachedCommand('before');
    const offlineID = (await call('shared_terminal_create', { title: 'Offline' })).terminal_ref;
    const frame = await call('shared_terminal_observe_screen', { terminal_ref: offlineID });
    await call('shared_terminal_send_input', {
      terminal_ref: offlineID,
      observation_ref: frame.observation_ref,
      text: 'sleep 1; exit',
      submit: true,
    });
    const beforeClose = state.step;
    await until('last unattended shell exit', () =>
      state.pending?.context.includes('terminal_ref=' + offlineID + ' status=closed'),
    );
    assert.equal(state.step, beforeClose + 1);
    await call('shared_terminal_observe_screen', { terminal_ref: offlineID }, true);
    await detachedCommand('after');
    await unattended.finish(true);
    report.checks.push(
      'offline command before first PTY, offline creation, last shell exit, provider wake, stale ref denied and ordinary command completed on original turn',
    );
    for (const kind of ['input', 'approval']) {
      const { request, url, finish, receipt } = await offlineTurn(
        'waiting-' + kind,
        kind === 'input' ? 'full_access' : 'approval_required',
      );
      state.pending = null;
      if (kind === 'input') {
        request.call('user_ask', {
          reason_code: 'missing_external_input',
          required_from_user: ['Choose a target.'],
          evidence_refs: ['message:latest'],
          questions: [
            {
              id: 'target',
              header: 'Target',
              question: 'Which target?',
              response_mode: 'write',
              is_secret: false,
              write_label: 'Target',
              write_placeholder: 'Type a target',
            },
          ],
        });
      } else {
        request.call('command_run', { command: "printf 'approved-%s' resume", yield_ms: 1000 });
      }
      await pause(450);
      assert.equal(state.step, request.step, state.pending?.output?.slice(0, 350));
      await client.open();
      const interaction = await until('reconnect to ' + kind, async () => {
        const { current } = await client.api(url);
        assert.equal(current.turn_id, receipt.turn_id);
        return current.interactions?.find((i) => i[kind] && !i.resolved);
      });
      assert.equal(interaction.turn_id, receipt.turn_id);
      const action = kind === 'input' ? '/input_response' : '/approvals';
      const reply =
        kind === 'input'
          ? { response: { prompt_id: interaction.id, answers: { target: { text: 'selected-canary' } } } }
          : { interaction_id: interaction.id, approved: true };
      await client.checkOtherMember?.(url, action, reply, {
        expected_turn_id: receipt.turn_id,
        expected_run_id: interaction.run_id,
        client_request_id: 'stop-other',
      });
      await client.api(url + action, 'POST', reply);
      const next = await until('resume after ' + kind, () => state.pending);
      assert(
        next.context.includes(kind === 'input' ? 'selected-canary' : 'approved-resume'),
        next.output?.slice(0, 300),
      );
      await finish(false);
      report.checks.push(
        'offline ' +
          kind +
          ' remained pending until an authenticated reconnect, provider received result and completed same turn',
      );
    }
    state.pending = null;
    state.finished = false;
    if (client.revoke) {
      for (const reason of ['revoked', 'cancel']) {
        const { url, receipt } = await offlineTurn('stop-' + reason);
        if (reason === 'revoked') {
          await client.revoke();
          await until('control plane revocation interrupted provider', () => !state.pending);
        }
        await client.open();
        if (reason === 'cancel') {
          await client.api(url + '/cancel', 'POST', {
            expected_turn_id: receipt.turn_id,
            expected_run_id: receipt.run_id,
            client_request_id: 'stop-own',
          });
        }
        const ended = await until('original turn stopped', async () => {
          const { current } = await client.api(url);
          return current.activity === 'idle' && current;
        });
        assert.equal(ended.turn_id, receipt.turn_id);
        assert.match(ended.last_outcome, /^cancel{1,2}ed$/);
        report.checks.push('exact turn ended after ' + reason + ' without a terminal');
      }
    }
    const turn = await client.api(route + '/turns', 'POST', body);
    await client.checkSubmission?.(route + '/turns', body, turn);
    const { process_id } = await call('command_run', {
      command: 'read -r value && printf \'COMMAND-%s\\n\' "$value" && read -r more',
      yield_ms: 100,
    });
    assert(process_id);
    await call('shared_terminal_observe_screen', { terminal_ref: process_id }, true);
    await call('command_write_stdin', { process_id, input: '7291\n' });
    let after_seq = 0;
    let commandOutput = '';
    await until('command output', async () => {
      const page = await call('command_read_output', { process_id, after_seq });
      after_seq = page.last_seq;
      commandOutput += page.output;
      return commandOutput.includes('COMMAND-7291');
    });
    const { terminal_ref } = await call('shared_terminal_create', { title: 'Shared exit fixture' });
    await call('command_write_stdin', { process_id: terminal_ref, input: 'wrong-target' }, true);
    assert.equal((await call('command_terminate', { process_id })).terminated, true);
    report.checks.push('command PTY works alongside a shared shell and neither accepts the other reference');
    report.terminal = terminal_ref;
    const observe = () => call('shared_terminal_observe_screen', { terminal_ref });
    const send = async (frame, text) => {
      const result = await call('shared_terminal_send_input', {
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
    // Exercise a static truecolor alternate screen through the model while
    // every viewer is closed. No resize or client-side capture is involved.
    const tui = String.raw`import os, termios, tty
cols, rows = os.get_terminal_size()
saved = termios.tcgetattr(0)
def draw(s): os.write(1, s.encode())
try:
    tty.setraw(0)
    draw('\033[?1049h\033[2J\033[HREVIEW-READY')
    assert os.read(0, 1) == b'\x1b'
    art = ''
    for i in range(450):
        if i % 30 == 0: art += f'\033[{rows//2-7+i//30};3H'
        art += f'\033[38;2;{i%136};40;128m⣿'
    draw(f'\033[2J\033[HSTATUS-HEADER{art}\033[0m\033[{rows};1HSTATUS-FOOTER\033[{rows-3};1H\033[7m>\033[0m ')
    assert b''.join(os.read(0, 1) for i in range(8)) == b'/status\r'
finally:
    draw('\033[?1049l')
    termios.tcsetattr(0, termios.TCSADRAIN, saved)
print('STATUS-RECEIVED')`;
    await send(offline, 'python3 -c "import base64;exec(base64.b64decode(\'' + Buffer.from(tui).toString('base64') + '\'))"');
    const readMarker = (label) => until(label, async () => {
      const frame = await observe();
      return frame.screen.includes(label) && frame;
    });
    const review = await readMarker('REVIEW-READY');
    await call('shared_terminal_send_input', { terminal_ref, observation_ref: review.observation_ref, key: 'Escape' });
    const color = await readMarker('STATUS-FOOTER');
    const colorStep = state.step - 1;
    assert.equal(color.terminal_ref, terminal_ref);
    assert.deepEqual([color.cols, color.rows], report.geometry);
    assert.equal(color.screen_complete, true);
    assert.equal(color.screen.length, color.rows);
    assert.equal(color.screen[0], 'STATUS-HEADER');
    assert.equal(color.screen.at(-1), 'STATUS-FOOTER');
    assert.equal(color.screen.at(-4), '>');
    assert.equal(color.cursor.y, color.rows - 4);
    assert.equal(color.screen.filter((line) => line === '  ' + '⣿'.repeat(30)).length, 15);
    assert(color.observation_ref && !color.truncated && color.style_fidelity === 'compact');
    const colors = new Set(color.styles.map((style) => style.foreground).filter((fg) => fg.startsWith('rgb:')));
    assert.equal(colors.size, 136);
    assert(color.styles.some((style) => style.inverse));
    report.colorFrame = { rows: color.rows, cols: color.cols, returned: color.screen.length, cursor: color.cursor, colors: colors.size, sequence: color.sequence };
    await send(color, '/status');
    const returned = await readMarker('STATUS-RECEIVED');
    report.checks.push('offline Escape, 136 colors, all alternate-screen rows, inverse prompt and /status delivered to a real PTY');
    await send(returned, "printf 'ABSENT-%s-%s\\n' $shared $$");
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
    await panel.getByRole('button', { name: 'Shared', exact: true }).first().click();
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
      await floating.getByRole('button', { name: 'Focus terminal', exact: true }).click({ timeout: 4000 });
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
      await until('user output while sharing', async () => {
        const f = await grid();
        return f.sequence > resized.sequence;
      });
      assert.equal(state.step, prior);
      assert.equal((await client.api(route)).current.pause_count ?? 0, 0);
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
      await app.keyboard.insertText('export fromwindow=7319; printf ');
      const partial = await until('model sees partial input', async () => {
        const f = await observe();
        return f.screen.join('').includes('fromwindow=7319') && f;
      });
      assert.deepEqual([partial.cols, partial.rows], [userFrame.cols, userFrame.rows]);
      assert(partial.screen.includes('WINDOW-' + marker) && partial.screen.includes(userFrame.rows + ' ' + userFrame.cols));
      await send(partial, "'RETURN-%s-%s\\n' $fromwindow $$");
      assert(await owns());
      await call(
        'shared_terminal_send_input',
        { terminal_ref, observation_ref: changed.observation_ref, text: 'echo WRONGLY-ACCEPTED', submit: true },
        true,
      );
      const returned = await until('Redi completes user input', async () => {
        const f = await observe();
        return f.screen.includes('RETURN-7319-' + report.shellPID) && (await matches(f)) && f;
      });
      report.sharedWindow = {
        original: [changed.cols, changed.rows],
        maximized: [own.cols, own.rows],
        resized: [userFrame.cols, userFrame.rows],
        returned: [returned.cols, returned.rows],
      };
      report.checks.push(
        'focus the live grid, Escape, drag both axes, stty size, superseded reference denied, shared line in same shell',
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
    const captured = app.locator('[data-flower-activity-item-id]').filter({ hasText: 'Shared operation ' + colorStep }).first();
    const disclosure = captured.locator('[data-flower-disclosure-trigger]').first();
    await disclosure.click({ timeout: 5000 });
    const savedScreen = captured.locator('[data-terminal-observation]');
    await savedScreen.waitFor({ state: 'visible', timeout: 8000 });
    assert.equal(await savedScreen.textContent(), color.screen.join('\n'));
    assert.equal(await captured.locator('[data-screen-note]').count(), 0);
    // Reading the DOM alone can pass while a disclosure clips the bottom.
    await savedScreen.scrollIntoViewIfNeeded();
    await until('visible prompt and footer in the recorded frame', () => savedScreen.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      const text = node.firstChild;
      if (!text || text.nodeType !== text.TEXT_NODE) return false;
      return ['>', 'STATUS-FOOTER'].every((value) => {
        const offset = text.textContent.lastIndexOf(value);
        if (offset < 0) return false;
        const range = node.ownerDocument.createRange();
        range.setStart(text, offset);
        range.setEnd(text, offset + value.length);
        const box = range.getBoundingClientRect();
        return box.width > 0 && node.contains(node.ownerDocument.elementFromPoint(box.x + 1, box.y + box.height / 2));
      });
    }));
    await app.screenshot({ path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'color-frame.png') });
    report.checks.push('reopened Activity matches every original offline color-screen row after the live shell has moved on');
    await disclosure.click({ timeout: 5000 });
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
    await client.typeCommand(terminal_ref, thread.thread_id, turn.turn_id);
    await client.quit();
    await until('user edit survives disconnect', async () => (await observe()).screen.includes('USER-' + marker));
    report.checks.push('same turn observes user edits through full client exit');
    await client.open();
    await client.attach(terminal_ref);
    ({ app, panel } = client.view());
    const continued = (await client.api(route)).current;
    assert(continued.turn_id === turn.turn_id && continued.run_id === turn.run_id && !continued.pause_count);
    await panel.locator('[data-terminal-shared] [data-terminal-share]').first().click();
    await app.getByRole('menuitem', { name: 'Open chat', exact: true }).click();
    await app.locator('.flower-composer textarea:visible').waitFor({ timeout: 8000 });
    const stress = process.env.REDEVEN_TERMINAL_STREAM_STRESS === '1';
    if (stress) {
      const command = process.platform === 'darwin' ? 'top -s 1 -pid $$ -stats pid,command,cpu,time' : 'top -d 0.2 -p $$';
      await send(await observe(), command + "; printf 'TOP-EXIT-%s\\n' $$");
      await until('first turn running top', async () => (await observe()).screen.some((line) => /Processes:|Tasks:/.test(line)));
    }
    const stale = await observe();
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
          (await row.textContent({ timeout: 2000 })).includes('Shared with Redi'),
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
    assert.equal(await idle.getByRole('button', { name: 'Stop sharing' }).count(), 1);
    assert.equal(await idle.locator('.rt-footer [role=status]').innerText(), 'Shared with Redi');
    await app.screenshot({ path: path.join(process.env.FLOEGENCE_TEST_REPORTS, 'between-turns.png'), animations: 'disabled' });
    await idle.getByRole('button', { name: 'Focus terminal' }).click();
    await until('idle terminal keyboard', () =>
      idle.locator('[data-terminal-input-bridge]').evaluate((el) => el === globalThis.document.activeElement),
    );
    if (!stress) {
      await app.keyboard.insertText('export idle_check=1');
      await app.keyboard.press('Enter');
    }
    await app.locator('.rt-window [data-floe-floating-window-control="close"]').click();
    report.checks.push('completed turn retains a usable shell in conversation status without a model grant');
    // Submit through the real composer, then let Redi finish the entire task
    // without attaching a terminal viewer. Reopen after the final response.
    state.pending = null;
    state.finished = false;
    await app.getByText('SHARED DONE', { exact: true }).first().waitFor({ timeout: 8000 });
    await app.locator('.flower-composer textarea:visible').fill(stress ? 'Close top and inspect traffic in the same shell.' : 'Use this shell again.');
    await app.locator('[data-flower-primary-action="send"]:visible').click();
    await until('next turn first provider call', () => state.pending);
    assert(state.pending.context.includes('terminal_ref=' + terminal_ref + ' input=true history=false'));
    await call('shared_terminal_send_input', { terminal_ref, observation_ref: stale.observation_ref, text: 'wrong-turn' }, true);
    const renewed = await observe();
    assert(renewed.observation_ref && renewed.observation_ref !== stale.observation_ref);
    if (stress) {
      assert(renewed.screen.some((line) => /Processes:|Tasks:/.test(line)));
      await call('shared_terminal_send_input', { terminal_ref, observation_ref: renewed.observation_ref, text: 'q' });
      await until('top exited on q', async () => (await observe()).screen.includes('TOP-EXIT-' + report.shellPID));
    }
    await send(await observe(), "printf 'SAME-%s-%s\\n' $shared $$");
    await until('normal chat same PTY after turn boundary', async () => (await observe()).screen.includes('SAME-' + marker));
    report.checks.push('ordinary chat reacquires the same session and shell PID, fresh observations only, no inherited history');
    if (stress) report.checks.push('top started in the first turn, observed and quit with q from the next ordinary chat turn');
    const second = (await call('shared_terminal_create', { title: 'Unviewed shell' })).terminal_ref;
    assert.notEqual(second, terminal_ref);
    const current = (await client.api(route)).current;
    assert.notEqual(current.turn_id, turn.turn_id);
    if (client.watch) {
      const sessions = await client.watch();
      assert(sessions[second]?.input && sessions[terminal_ref]?.input && sessions[terminal_ref].turn_id === current.turn_id);
    }
    const more = [];
    for (let i = 0; i < 2; i++)
      more.push((await call('shared_terminal_create', { title: 'Unviewed shell' })).terminal_ref);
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
    for (const [i, id] of more.entries()) {
      const win = await pick(id);
      await win.getByRole('button', { name: 'Focus terminal', exact: true }).click();
      await until('keyboard in ' + id, () =>
        win.locator('[data-terminal-input-bridge]').evaluate((el) => el === globalThis.document.activeElement),
      );
      await app.keyboard.insertText('printf ');
      const partial = await until('partial edit', async () => {
        const f = await call('shared_terminal_observe_screen', { terminal_ref: id });
        return f.screen.join('').includes('printf') && f;
      });
      await call('shared_terminal_send_input', {
        terminal_ref: id, observation_ref: partial.observation_ref, text: "'PTY-%s\\n' " + i, submit: true,
      });
      await until('independent input', async () =>
        (await call('shared_terminal_observe_screen', { terminal_ref: id })).screen.includes('PTY-' + i),
      );
      await pauseCount(0);
      await closeMirror();
    }
    report.multiple = { terminals: [terminal_ref, second, ...more] };
    report.checks.push('three distinct terminals, two live editors share lines on the same uninterrupted turn');
    const stopped = more[0];
    const stoppedAt = state.step;
    const previewToStop = await pick(stopped);
    await previewToStop.getByRole('button', { name: 'Focus terminal', exact: true }).click();
    await previewToStop.locator('[data-terminal-input-bridge]').waitFor({ state: 'attached', timeout: 5000 });
    await previewToStop.getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await previewToStop.waitFor({ state: 'detached', timeout: 5000 });
    await pauseCount(0);
    await until('automatic continuation after stop', () => state.pending && state.step > stoppedAt);
    assert.equal(state.step, stoppedAt + 1);
    assert(state.pending.context.includes('terminal_ref=' + stopped + ' status=sharing_stopped'));
    await call('shared_terminal_observe_screen', { terminal_ref: stopped }, true);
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
    assert((await call('shared_terminal_observe_screen', { terminal_ref: stopped })).observation_ref);
    report.multiple.revocation = { id: stopped, before: stoppedAt, resumed: stoppedAt + 1 };
    report.checks.push(
      'stop automatically informs Redi, rejects stale reads and allows a fresh user grant without history',
    );
    const exiting = (await call('shared_terminal_create', { title: 'Unviewed shell' })).terminal_ref;
    const last = await call('shared_terminal_observe_screen', { terminal_ref: exiting });
    await call('shared_terminal_send_input', {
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
    const closing = [];
    for (let i = 0; i < 2; i++)
      closing.push((await call('shared_terminal_create', { title: 'Unviewed shell' })).terminal_ref);
    const sibling = await call('shared_terminal_observe_screen', { terminal_ref: second });
    assert(sibling.observation_ref);
    const baseline = state.step;
    const privateWindow = await pick(closing[0]);
    await privateWindow.getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await privateWindow.waitFor({ state: 'detached', timeout: 5000 });
    await until('private shell revoked', () => state.pending?.context.includes('terminal_ref=' + closing[0] + ' status=sharing_stopped'));
    const exitShell = async (id) => {
      const win = app.locator('[data-terminal-preview="' + id + '"]');
      await win.getByRole('button', { name: 'Focus terminal', exact: true }).click({ timeout: 5000 });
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
    await client.quit();
    await client.open();
    await client.attach(more[1]);
    ({ app, panel } = client.view());
    await panel
      .locator('[data-terminal-share="' + more[1] + '"]:visible')
      .first()
      .click({ timeout: 5000 });
    await app.getByRole('menuitem', { name: 'Open chat', exact: true }).click({ timeout: 5000 });
    await toggleStatus();
    await onlyInStatus();
    await app.locator('[data-status-terminal="' + closing[1] + '"]:visible').click({ timeout: 5000 });
    await exitShell(closing[1]);
    await pauseCount(0);
    await until('exit visible after reopen', () => state.pending?.context.includes('terminal_ref=' + closing[1] + ' status=closed'));
    assert.equal(state.step, baseline + 2);
    const facts = [
      'terminal_ref=' + closing[0] + ' status=sharing_stopped',
      'terminal_ref=' + closing[1] + ' status=closed',
    ];
    for (const fact of facts) assert(state.pending.context.includes(fact), 'missing ' + fact);
    assert(!state.pending.context.includes('terminal_ref=' + closing[0] + ' status=closed'), 'private exit leaked');
    report.multiple.exits = { closing, facts, after: state.step };
    await call('shared_terminal_send_input', {
      terminal_ref: second, observation_ref: sibling.observation_ref, text: 'true', submit: true,
    });
    for (const id of closing) await call('shared_terminal_observe_screen', { terminal_ref: id }, true);
    report.checks.push('stop, private exit, quit, reopen and visible exit preserve the independent sibling grant');
    const secondObserve = () => call('shared_terminal_observe_screen', { terminal_ref: second });
    const initial = await secondObserve();
    await client.quit();
    const detached = await secondObserve();
    assert.deepEqual([detached.cols, detached.rows], [initial.cols, initial.rows]);
    await call('shared_terminal_send_input', {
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
      'composer starts fresh turn, renewed thread shares, offline final answer, saved observation and original keyboard after completion',
    );
    const rowIndex = observed.screen.findIndex((line) => line.startsWith('FINISHED-5491-'));
    await exerciseSplit(client, report, state, second, call, until, catalog, rowIndex);
    if (process.env.REDEVEN_TERMINAL_STREAM_STRESS === '1') {
      const { exerciseTerminalStream } = await import('./terminalStreamStability.mjs');
      state.finished = false;
      state.pending = null;
      await exerciseTerminalStream(client.view(), report, state, second, until);
    }
    await exerciseStaticGeometry(client.view(), report, until);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
async function exerciseSplit(client, report, state, id, call, until, catalog, rowIndex) {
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
  // Retire this idle share before binding the shell to a different chat.
  await trigger.click();
  await app.getByRole('menuitem', { name: 'Stop sharing', exact: true }).first().click({ timeout: 5000 });
  await until('idle stop', async () => (await trigger.getAttribute('aria-label')) === 'Ask Redi');
  await toggle.click();
  const reattach = panel.locator('[data-share-again="' + id + '"]:visible').first();
  await reattach.click({ timeout: 5000 });
  await until('idle re-share', async () => (await trigger.getAttribute('aria-label')) === 'Shared with Redi');
  await toggle.click();
  await header(panel).locator('.tr-history button').click();
  await app.getByRole('menuitem', { name: 'Stop sharing', exact: true }).click({ timeout: 5000 });
  await until('second idle stop', async () => (await trigger.getAttribute('aria-label')) === 'Ask Redi');
  report.checks.push('stop between turns, explicit re-share, stop again from the conversation menu before starting a separate chat');
  await header(panel).locator('.tr-history button').click();
  await app.getByRole('menuitem', { name: 'New chat', exact: true }).click({ timeout: 3000 });
  await header(panel).getByRole('button', { name: 'Open chat' }).waitFor({ state: 'hidden', timeout: 5000 });
  await chat.getByRole('button', { name: 'What is this terminal waiting for?' }).waitFor({ timeout: 5000 });
  await toggle.click();
  const permission = chat.locator('.flower-status-panel input[role="switch"]');
  await permission.waitFor({ state: 'attached', timeout: 5000 });
  assert.equal(await permission.isChecked(), false, 'new draft must respect explicit stop');
  await chat.locator('.flower-status-panel .tr-share-option').click({ timeout: 4000 });
  await until('explicit sharing in new chat', () => permission.isChecked());
  await toggle.click();
  const splitPrompt = 'hi';
  await editor.fill(splitPrompt);
  // Use the terminal's actual renderer selection and the same embedded draft.
  const canvas = screen.locator('canvas[data-terminal-semantic-canvas]');
  const cell = await canvas.evaluate((el) => ({
    x: el.getBoundingClientRect().x,
    y: el.getBoundingClientRect().y,
    w: Number(el.dataset.terminalCellWidth),
    h: Number(el.dataset.terminalCellHeight),
  }));
  const line = cell.y + cell.h * (rowIndex + 0.5);
  await app.mouse.move(cell.x + 1, line);
  await app.mouse.down();
  await app.mouse.move(cell.x + cell.w * 20, line, { steps: 6 });
  await app.mouse.up();
  await app.mouse.click(cell.x + cell.w * 5, line, { button: 'right' });
  await ask.click({ timeout: 5000 });
  const quotes = chat.locator('.flower-composer-reference-chip[data-reference-kind="snapshot"] .flower-composer-reference-chip-label');
  await quotes.nth(1).waitFor({ timeout: 3000 });
  assert.equal(await quotes.count(), 2);
  assert.equal(await quotes.nth(1).textContent(), 'Selected Text');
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
  assert.equal(await editor.inputValue(), splitPrompt);
  await app.screenshot({ path: path.join(output, 'draft.png'), animations: 'disabled' });
  const chatHandle = await editor.elementHandle();
  const shellPane = panel.locator('[data-floe-split-pane="' + id + '"]');
  await header(panel).dragTo(shellPane, { timeout: 5000 });
  await until(
    'swap by dragging the chat header',
    async () => (await chat.boundingBox()).x < (await screen.boundingBox()).x,
  );
  assert(await chatHandle.evaluate((el) => el.isConnected));
  assert.equal(await editor.inputValue(), splitPrompt);
  await closeChat(panel);
  await until(
    'close restores terminal geometry',
    async () => JSON.stringify(await size()) === JSON.stringify(starting),
  );
  await trigger.click();
  await direction(app, 'below').click();
  await until(
    'draft retained after close',
    async () => (await editor.inputValue()) === splitPrompt,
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
  await editor.focus();
  const finishSend = await sampleSplitSend(chat, splitPrompt, true);
  await editor.press('Enter');
  const first = await until('first split request', () => state.pending);
  report.firstSend = await finishSend();
  report.checks.push('first split send keeps one visible message and the original editor on every frame');
  assert(first.context.includes('terminal_ref=' + id + ' input=true history=false'));
  assert.equal(userInputLines(first.context).filter(line => line.trim() === splitPrompt).length, 1, 'provider receives the exact short message once');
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
      return owner.terminalShared !== undefined
        ? { turn_id: owner.turnId, thread_id: owner.threadId }
        : null;
    });
  };
  const initial = await status();
  assert(initial?.turn_id);
  await locate(id, initial.thread_id, 1);
  assert.deepEqual(await status(), initial);
  report.checks.push(
    'live embedded status dismisses on selection, retains keyboard focus in Redi, canvas, controller, grant and geometry',
  );
  const read = () => call('shared_terminal_observe_screen', { terminal_ref: id });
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
    .getByText(splitPrompt, { exact: true })
    .first()
    .waitFor({ timeout: 9000 });
  await screenAsk(back, again, id);
  assert((await read()).observation_ref);
  await back.locator('[data-terminal-sharing-state="' + id + '"] svg[data-redi-scene="working"]').first().waitFor({ timeout: 5000 });
  await icon.click();
  const menuItems = again.locator('[role="menu"]:visible [role="menuitem"]');
  const stopItem = again.getByRole('menuitem', { name: 'Stop sharing', exact: true }).first();
  await stopItem.waitFor({ timeout: 5000 });
  assert((await menuItems.count()) >= 4);
  assert(await menuItems.evaluateAll((items) => items.every((el) => !!el.querySelector('svg'))));
  const bg = () => stopItem.evaluate((el) => globalThis.getComputedStyle(el).backgroundColor);
  // The desktop cursor can already be over the item when the menu opens.
  await again.mouse.move(20, 100);
  await until('unhovered stop item', () => stopItem.evaluate((el) => !el.matches(':hover, :focus-visible')));
  const normal = await bg();
  await stopItem.hover();
  await until('distinct menu hover', async () => (await bg()) !== normal);
  await again.screenshot({ path: path.join(output, 'sharing-menu.png'), animations: 'disabled' });
  report.sharingMenu = { normal, hover: await bg(), icons: await menuItems.count() };
  await again.keyboard.press('Escape');
  await stopItem.waitFor({ state: 'hidden', timeout: 5000 });
  await closeChat(back);
  assert((await read()).observation_ref);
  await icon.click();
  await again.getByRole('menuitem', { name: 'Stop sharing', exact: true }).first().click({ timeout: 5000 });
  await until('revoke hidden chat', async () => !(await status()));
  await until('automatically resume without terminal', () =>
    state.pending?.context.includes('terminal_ref=' + id + ' status=sharing_stopped'),
  );
  await call('shared_terminal_observe_screen', { terminal_ref: id }, true);
  state.finished = true;
  state.pending.answer();
  const ended = await until('settled split', async () => {
    const { current } = await client.api('/_redeven_proxy/api/ai/threads/' + initial.thread_id);
    return current.turn_id === initial.turn_id && current.activity === 'idle' && current;
  });
  report.splitOutcome = ended.last_outcome;
  assert.equal(ended.last_outcome, 'completed');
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
    .getByText(splitPrompt, { exact: true })
    .first()
    .waitFor({ timeout: 8000 });
  report.checks.push('delete populated view, retain live shell and reopen the same conversation');
  report.checks.push(
    'split survives client exit with same thread, turn and geometry; collapsing the pane preserves sharing until explicit revocation',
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

// Probe a silent shell before any new key, click, focus or window resize can
// accidentally correct a stale grid. A fixed four-cell swatch catches CSS
// stretching even when the PTY and the outer pane agree on their size.
async function exerciseStaticGeometry({ app, panel }, report, until) {
  const evidence = process.env.FLOEGENCE_TEST_REPORTS;
  const click = (locator) => locator.click({ timeout: 6000 });
  const item = (name) => click(app.getByRole('menuitem', { name, exact: true }));
  const button = (parent, name) => parent.getByRole('button', { name, exact: true });
  const empty = panel.locator('[data-terminal-vacant-slot]:visible');
  const vacantPane = panel
    .locator('[data-floe-split-pane]:visible')
    .filter({ has: app.locator('[data-terminal-vacant-slot]') });
  await click(panel.locator('.terminal-new-view-trigger:enabled'));
  await click(app.locator('[data-terminal-layout-gallery="new"] [data-terminal-layout-option="rows"]:visible'));
  await until('two rows', async () => (await empty.count()) === 2);
  await click(vacantPane.last().locator('[data-terminal-vacancy-split]'));
  await item('Split right');
  await until('nested split', async () => (await empty.count()) === 3);
  const lowerLeft = await empty.evaluateAll((nodes) =>
    nodes
      .map((n) => n.getBoundingClientRect())
      .findIndex(
        (r) => r.top > nodes[0].getBoundingClientRect().top + 20 && r.left < nodes[0].getBoundingClientRect().left + 20,
      ),
  );
  assert(lowerLeft >= 0);
  await click(button(empty.nth(lowerLeft), 'New session'));
  const id = await until('static shell', async () =>
    panel
      .locator('[data-terminal-runtime-session]:visible')
      .evaluateAll((nodes) => nodes.length === 1 && nodes[0].dataset.terminalRuntimeSession),
  );
  const pane = panel.locator('[data-floe-split-pane="' + id + '"]:visible');
  const runtime = panel.locator('[data-terminal-runtime-session="' + id + '"]:visible');
  const canvas = runtime.locator('canvas[data-terminal-semantic-canvas]');
  await canvas.waitFor({ timeout: 8000 });
  const original = await canvas.elementHandle();
  const trace = () =>
    waitForTrace(
      runtime,
      (t) => t.is_controller && t.connected && t.frame_cols === t.measured_cols && t.frame_rows === t.measured_rows,
      5000,
    );
  const draw = async () => {
    await canvas.click({ position: { x: 12, y: 12 } });
    await trace();
    await sendTerminalCommand(
      app,
      "printf '\\033[2J\\033[H\\033[48;2;6;245;99m    \\033[0m statically painted\\n'",
      runtime,
    );
  };
  const metrics = async () => {
    const t = await trace();
    const span = await original.evaluate((c) => {
      if (!c.isConnected || globalThis.getComputedStyle(c).visibility !== 'visible') return 0;
      const sample = c.ownerDocument.createElement('canvas');
      sample.width = Math.min(300, c.width);
      sample.height = Math.min(100, c.height);
      const ctx = sample.getContext('2d');
      ctx.drawImage(c, 0, 0);
      const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
      let widest = 0;
      for (let y = 0; y < sample.height; y++) {
        let count = 0;
        for (let x = 0; x < sample.width; x++) {
          const i = (y * sample.width + x) * 4;
          if (pixels[i] < 40 && pixels[i + 1] > 222 && pixels[i + 2] < 135) count++;
        }
        widest = Math.max(widest, count);
      }
      return (widest * c.getBoundingClientRect().width) / c.width;
    });
    if (!span) return null;
    const {
      canvas_layout: css,
      canvas_backing: backing,
      canvas_css: bounds,
      host_css: host,
      dpr,
      cell_width,
      cell_height,
      controller_epoch,
      frame_cols,
      frame_rows,
    } = t;
    return { css, backing, bounds, host, dpr, cell_width, cell_height, controller_epoch, frame_cols, frame_rows, span };
  };
  report.paneGeometry = [];
  const close = async (kind, button, axis) => {
    await draw();
    const before = await until(kind + ' marker', metrics);
    await click(button);
    const after = await until(kind + ' settle', async () => {
      const t = await metrics();
      return t && t.css[axis] > before.css[axis] * 1.6 && t;
    });
    report.paneGeometry.push({ kind, before, after });
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.deepEqual(await metrics(), after);
    for (const t of [before, after]) {
      assert.deepEqual(
        t.backing,
        t.css.map((size) => Math.round(size * Math.max(1, t.dpr))),
      );
      assert(t.bounds.every((size, i) => Math.abs(size - t.host[i]) < 1.1 && Math.abs(size - t.css[i]) < 1.1));
      assert(Math.abs(t.span - 4 * t.cell_width) < 2, JSON.stringify(t));
    }
    assert.equal(before.controller_epoch, after.controller_epoch);
    assert.equal(before.cell_width, after.cell_width);
    assert.equal(before.cell_height, after.cell_height);
    assert(Math.abs(before.span - after.span) < 1);
    if (kind === 'vacant-right') await app.screenshot({ path: path.join(evidence, 'static-expanded.png') });
    const file = path.join(evidence, 'geometry-' + kind + '.txt');
    assert(!file.includes("'"));
    await sendTerminalCommand(app, "stty size > '" + file + "'", runtime);
    const size = await until('PTY size ' + kind, async () => (await readFile(file, 'utf8').catch(() => '')).trim());
    assert.deepEqual(size.split(/\s+/).map(Number), [after.frame_rows, after.frame_cols]);
  };
  await close('vacant-right', button(vacantPane.last(), 'Remove from view'), 0);
  await close('vacant-above', button(vacantPane, 'Remove from view'), 1);
  await click(button(pane, 'Split pane'));
  await item('Split right');
  const neighbor = panel
    .locator('[data-floe-split-pane]:visible')
    .filter({ has: app.locator('[data-terminal-runtime-session]:not([data-terminal-runtime-session="' + id + '"])') });
  await neighbor.locator('canvas[data-terminal-semantic-canvas]').waitFor({ timeout: 8000 });
  await close('occupied-right', button(neighbor, 'Close'), 0);
  await click(pane.locator('[data-terminal-share]').first());
  await item('Ask right');
  const header = panel.locator('[data-redi-header="' + id + '"]:visible');
  await header.waitFor({ timeout: 7000 });
  await close('redi-right', header.locator('button').last(), 0);
  report.checks.push(
    'static nested shell retains canvas, pixel cell width, controller and PTY after closing vacant, occupied and Redi siblings',
  );
}
