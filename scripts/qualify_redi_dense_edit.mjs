// Run against the same published-writer fixture as the opening/switch gate.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createDesktopTestSession } from './desktop_test_session.mjs';
import { verifySwitchFixture } from './flower_switch_fixture.mjs';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(root, 'desktop/package.json'));
const { _electron } = createRequire(path.join(root, 'internal/envapp/ui_src/package.json'))('playwright');
const env = { ...process.env, GOWORK: 'off' };
const out = await mkdtemp(path.join(env.FLOEGENCE_TEST_REPORTS || tmpdir(), 'dense-edit-'));
const session = await createDesktopTestSession(import.meta.url, {
  timeoutMs: 900000,
  reportFile: path.join(out, 'session.json'),
});
await session.run(async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'redi-edit-'));
  await session.defer('isolated dense history', () => rm(tmp, { recursive: true }));
  const state = path.join(tmp, 'state'),
    dist = path.join(tmp, 'dist');
  const seed = env.REDEVEN_SWITCH_PUBLISHED_FIXTURE;
  assert(seed, 'REDEVEN_SWITCH_PUBLISHED_FIXTURE must name a published synthetic fixture');
  const mod = JSON.parse(
    execFileSync('go', ['list', '-m', '-json', 'github.com/floegence/floret/v7'], { cwd: root, env, encoding: 'utf8' }),
  );
  const writer = JSON.parse(await readFile(path.join(seed, 'writer.json'), 'utf8'));
  assert.ok(!mod.Replace && mod.Version && mod.Sum);
  assert.deepEqual([writer.module, writer.version, writer.sum], [mod.Path, mod.Version, mod.Sum]);
  // A local adoption run may supply a candidate manifest for the server only.
  // Always verify the historical writer against the published dependency above.
  const candidate = env.REDEVEN_DENSE_EDIT_CANDIDATE_MODFILE;
  const buildFlags = ['-mod=readonly'];
  let engine = mod;
  if (candidate) {
    assert(path.isAbsolute(candidate) && path.dirname(candidate) === path.resolve(tmpdir()));
    assert.match(path.basename(candidate), /^[a-zA-Z0-9_-]+\.mod$/);
    buildFlags.push('-modfile=' + candidate);
    engine = JSON.parse(execFileSync('go', ['list', ...buildFlags, '-m', '-json', mod.Path], { cwd: root, env, encoding: 'utf8' }));
    assert.equal(engine.Path, mod.Path);
    assert.match(engine.Version, /^v7\.\d+\.\d+-candidate\.[0-9a-f]{16}$/);
    assert.ok(engine.Sum && !engine.Replace);
    const manifest = await readFile(path.join(root, 'go.mod'), 'utf8');
    assert.equal(await readFile(candidate, 'utf8'), manifest.replace(mod.Path + ' ' + mod.Version, mod.Path + ' ' + engine.Version));
  }
  await mkdir(state);
  await cp(path.join(seed, 'ai'), path.join(state, 'ai'), { recursive: true, errorOnExist: true, force: false });
  await verifySwitchFixture(path.join(state, 'ai'));
  await writeFile(path.join(state, 'qualification-owner.json'), JSON.stringify({ purpose: 'thread-open-qualification' }));
  for (const [command, args] of [
    [process.execPath, ['scripts/qualify_flower_cpu.mjs', '--build', '--dist=' + dist]],
    ['go', ['test', ...buildFlags, '-c', '-o', path.join(tmp, 'server'), './internal/codeapp/appserver']],
  ]) {
    const build = await session.spawn(
      command,
      args,
      { cwd: root, env, stdio: 'inherit' },
      { kind: 'qualification-build', allowCleanExit: true },
    );
    await session.wait(build, 240000);
    assert.equal(build.exitCode, 0);
  }
  const textFirst = process.argv[2] === '--text-first';
  assert.equal(process.argv.length, textFirst ? 3 : 2, 'expected no arguments or --text-first');
  const prompt = textFirst ? 'Explain these findings in plain text' : 'Read the four temporary sample files';
  const dir = path.join(state, 'files');
  await mkdir(dir);
  const log = createWriteStream(out + '/server.log');
  await session.defer('server log', () => new Promise((r) => log.end(r)));
  const report = {
    source: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    fixture: JSON.parse(await readFile(state + '/ai/manifest.json')),
    electron: require('electron/package.json').version,
    writer,
    engine: { module: engine.Path, version: engine.Version, sum: engine.Sum },
    requests: [],
    http: {},
    counts: {},
    errors: [],
    times: [],
    passed: false,
  };
  const save = async () => writeFile(out + '/metrics.json', JSON.stringify(report, null, 2));
  let phase = 'context',
    serial = 0,
    published = 0,
    finish = false;
  const samples = await Promise.all(
    [1, 2, 3, 4].map(async (i) => {
      const file = path.join(dir, 'example-' + i + '.txt');
      await writeFile(file, 'REDI-SCROLL-FIXTURE-' + i);
      return file;
    }),
  );
  let toolSent = false,
    toolResults = 0,
    permit = 0;
  const provider = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'model' }] }));
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks));
    const id = 'sample-' + ++serial,
      model = 'model',
      live = !!input.tools?.length;
    console.log('request', id, req.url, live);
    res.setHeader('Content-Type', 'text/event-stream');
    const emit = (v) => res.write('data: ' + JSON.stringify(v) + '\n\n');
    const item = { type: 'message', id: 'msg-' + id, role: 'assistant', status: 'in_progress', content: [] };
    const header = { id, model, created_at: Math.floor(Date.now() / 1000) };
    emit({ type: 'response.created', response: header });
    const lastEntry = Array.isArray(input.input) ? input.input.at(-1) : null;
    const tail =
      typeof lastEntry?.content === 'string' ? lastEntry.content : (lastEntry?.content ?? []).map((x) => x.text ?? '').join('\n');
    const cp = tail.match(/(# [^\n]{1,180})\nschema: floret\.compaction\.summary\.v1/);
    const isCheckpoint = lastEntry?.role === 'developer' && (tail.includes('This is a checkpoint update') || !!cp);
    const edited =
      Array.isArray(input.input) &&
      input.input
        .slice(-40)
        .some((v) => v.role === 'user' && JSON.stringify(v.content).includes(prompt));

    const mode = phase;
    report.requests.push({
      stream: input.stream,
      mode,
      id,
      live,
      isCheckpoint,
      edited,
      count: input.input?.length,
      bytes: chunks.reduce((s, x) => s + x.length, 0),
      at: Date.now(),
    });
    if (live && !isCheckpoint && mode === 'prose') {
      assert(edited);
      report.proseStart = Date.now();
      permit = 3000;
    }
    if (live && !isCheckpoint && edited && mode === 'tools' && !toolSent) {
      toolSent = true;
      report.toolsSent = Date.now();
      const items = samples.map((file, i) => ({
        type: 'function_call',
        id: 'sample-read-' + i,
        call_id: 'sample-read-' + i,
        name: 'file_read',
        arguments: JSON.stringify({ path: file }),
      }));
      for (const [index, entry] of items.entries()) {
        emit({ type: 'response.output_item.added', output_index: index, item: entry });
        emit({ type: 'response.output_item.done', output_index: index, item: entry });
      }
      emit({
        type: 'response.completed',
        response: { ...header, status: 'completed', output: items, usage: { input_tokens: 200, output_tokens: 150 } },
      });
      res.end('data: [DONE]\n\n');
      return;
    }
    if (live && !isCheckpoint && mode === 'tools') {
      toolResults = (input.input ?? []).filter(
        (t) =>
          t.type === 'function_call_output' &&
          t.call_id?.startsWith('sample-read-') &&
          JSON.stringify(t.output).includes('REDI-SCROLL-FIXTURE-'),
      ).length;
      report.toolsReturned = Date.now();
      console.log('verified fixture returns', toolResults);
    }
    let text = '';
    const delta = (t) => {
      text += t;
      emit({ type: 'response.output_text.delta', delta: t });
    };
    if (isCheckpoint)
      delta(
        (cp?.[1] ?? '# Context Compaction Summary') +
          '\nschema: floret.compaction.summary.v1\n## Goals\nCompleted synthetic inspections. Preserve latest user request and UTF-8 evidence.\n## Progress\nNo unresolved actions.',
      );
    else if (!live) delta('This synthetic inspection finished. Preserve the active task and latest request.');
    else if (mode === 'context') delta('Context ready.');
    else {
      while (!finish && !res.destroyed && published < 3000) {
        if (published < permit) {
          report.times.push(Date.now());
          delta(
            (published ? '\n\n' : '') + 'prose entry ' + ++published + ' for live scrolling. 可选择的中文段落，保持阅读位置。',
          );
        }
        await wait(52);
      }
    }
    item.content = [{ type: 'output_text', text, annotations: [] }];
    item.status = 'completed';
    emit({ type: 'response.output_item.done', output_index: 0, item });
    emit({
      type: 'response.completed',
      response: { ...header, status: 'completed', output: [item], usage: { input_tokens: 200, output_tokens: 400 } },
    });
    res.end('data: [DONE]\n\n');
  });
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  await session.port(provider.address().port);
  await session.defer('local stream', async () => {
    finish = true;
    provider.closeAllConnections();
    await new Promise((r) => provider.close(r));
  });
  const server = await session.spawn(
    tmp + '/server',
    ['-test.v', '-test.run=^TestServerFlowerDenseEditQualification$', '-test.timeout=12m'],
    {
      cwd: root,
      env: {
        ...env,
        TMPDIR: tmp,
        REDEVEN_HISTORY_HTTP_STATE: state,
        REDEVEN_THREAD_OPEN_DIST: dist,
        REDEVEN_THREAD_OPEN_SYNTHETIC: '1',
        REDEVEN_THREAD_OPEN_ID: report.fixture.thread_id,
        REDEVEN_DENSE_EDIT_PROVIDER: 'http://127.0.0.1:' + provider.address().port + '/v1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
    { kind: 'dense-edit-http', allowCleanExit: true },
  );
  server.stdout.pipe(log, { end: false });
  server.stderr.pipe(log, { end: false });
  const info = await (async () => {
    for (let i = 0; i < 1200; i++) {
      assert.equal(server.exitCode, null);
      try {
        return JSON.parse(await readFile(state + '/fixture.json', 'utf8'));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        await wait(100);
      }
    }
    throw Error('service startup');
  })();
  const { url, thread } = info;
  assert.equal(new URL(url).hostname, '127.0.0.1');
  await session.port(Number(new URL(url).port));
  await session.defer('isolated service', async () => {
    await (await fetch(url + '/fixture?op=quit')).text();
    await session.wait(server, 25000);
    assert.equal(server.exitCode, 0);
  });
  const app = await session.launchElectron(_electron, {
    executablePath: require('electron'),
    chromiumSandbox: true,
    args: [root + '/internal/flower_ui/testing/performance/desktop.cjs', '--redeven-smoke-run=long-thread-gate'],
    env: {
      ...env,
      ELECTRON_RUN_AS_NODE: undefined,
      FLOWER_PERF_PROFILE: tmp + '/profile',
      FLOWER_PERF_URL: url + '/?cpu=1&edit-reads=1&live-read-state&thread=' + thread,
    },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(22000);
  const snap = async (name) => page.screenshot({ path: out + '/' + name + '.png' });
  const cd = await page.context().newCDPSession(page);
  await cd.send('Performance.enable');
  const native = await app.browserWindow(page);
  const pid = await native.evaluate((w) => w.webContents.getOSProcessId());
  report.pids = { renderer: pid, server: info.pid };
  page.on('pageerror', (err) => report.errors.push(String(err)));
  report.rebuilds = [];
  const responses = [];
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname !== '/fixture' && u.pathname !== '/live') return;
    const op = (u.searchParams.get('op') || 'live') + '-' + r.request().method();
    report.http[op] = (report.http[op] || 0) + 1;
    if (op === 'history_body-POST' && r.ok()) {
      const body = r.request().postDataJSON();
      if (body.offset_bytes > 0) report.incrementalBodyReads = (report.incrementalBodyReads ?? 0) + 1;
    }
    if (op === 'history-POST' && r.ok()) for (const row of report.rebuilds) row.recovered = true;
    if (r.status() >= 400) {
      if (op === 'history-POST' && r.status() === 503 && published === 0) {
        const rebuild = { at: Date.now(), recovered: false };
        report.rebuilds.push(rebuild);
        responses.push(
          r.json().then(
            (body) => {
              if (body.error_code !== 'flower_history_rebuilding') report.errors.push([op, r.status()]);
            },
            () => report.errors.push([op, r.status()]),
          ),
        );
      } else {
        report.errors.push([op, r.status()]);
        responses.push(r.json().then((body) => console.log('HTTP', op, r.status(), body.error_code ?? body.error),
          () => console.log('HTTP', op, r.status())));
      }
    }
  });
  report.rss = [];
  const collect = () => {
    try {
      const rows = execFileSync('/bin/ps', ['-p', pid + ',' + info.pid, '-o', 'pid=,rss=,time='], { encoding: 'utf8' }).trim();
      report.rss.push({ phase, published, at: Date.now(), rows });
    } catch (error) {
      report.errors.push(['process sample', String(error)]);
    }
  };
  collect();
  const timer = setInterval(collect, 500);
  await session.defer('stop sampling', () => {
    clearInterval(timer);
  });
  const main = page.locator('main[data-flower-selected-thread-id="' + thread + '"]');
  const status = async () => await main.getAttribute('data-flower-selected-thread-status');
  const region = page.locator('.flower-chat-transcript:visible').first();
  const waitUntil = async (predicate, label, ms = 16000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await predicate()) return;
      await wait(75);
    }
    throw Error('Timed out waiting for ' + label);
  };
  const has = (msg) => region.evaluate((v, txt) => v.innerText.includes(txt), msg);
  try {
    await main.waitFor();
    await waitUntil(() => has('Synthetic evidence'), 'existing dense tail');
    console.log('Dense loaded', await status());
    const prior = await page.request.get(url + '/fixture?op=message_edit&id=' + thread);
    const original = await prior.json();
    report.sourcePrompt = original.prompt;
    assert.match(original.prompt, /Synthetic request 900/);
    console.log('Source', original.prompt);
    report.variant = textFirst ? 'text-first-terminal-selection' : 'tools-first-follow';
    await wait(1200);
    await save();
    await region.evaluate((v) => {
      window.measuredTranscript = v;
      window.framesLog = [];
      window.longtasks = [];
      window.stage = 'idle';
      new PerformanceObserver((entries) => {
        for (const { startTime, duration } of entries.getEntries())
          window.longtasks.push({ startTime, duration, stage: window.stage });
      }).observe({ type: 'longtask' });
      window.eventsLog = [];
      window.gestures = [];
      v.addEventListener('wheel', (e) =>
        window.eventsLog.push({
          trusted: e.isTrusted,
          delta: e.deltaY,
          top: v.scrollTop,
          at: Date.now(),
          height: v.scrollHeight,
          gap: v.scrollHeight - v.clientHeight - v.scrollTop,
        }),
      );
      for (const typ of ['wheel', 'scroll', 'scrollend'])
        v.addEventListener(
          typ,
          (e) => {
            window.gestures.push({ ...window.measure(), type: e.type, delta: e.deltaY });
          },
          { passive: true, capture: true },
        );
      window.measure = () => ({
        phase: window.stage,
        selected: !!document.getSelection()?.toString(),
        selection: document.getSelection()?.toString(),
        visible: document.visibilityState,
        space: v.style.getPropertyValue('--flower-reading-tail-space'),
        top: v.scrollTop,
        gap: v.scrollHeight - v.clientHeight - v.scrollTop,
        height: v.scrollHeight,
        client: v.clientHeight,
        latest: !!document.querySelector('[data-flower-scroll-to-latest]')?.getClientRects().length,
        at: Date.now(),
        t: performance.now(),
        anchor: window.anchor?.isConnected ? window.anchor.getBoundingClientRect().top : null,
      });
      const sample = () => {
        const frame = window.measure();
        if (frame.phase === 'finish') {
          frame.sameParagraph = !!window.firstParagraph.offsetHeight && v.contains(window.firstParagraph);
          frame.copies = [...v.querySelectorAll('[data-flower-message-id="' + CSS.escape(window.answerID) + '"]')].filter(
            (row) => row.querySelector('p')?.offsetHeight,
          ).length;
        }
        window.framesLog.push(frame);
        requestAnimationFrame(sample);
      };
      sample();
    });
    const measure = () => page.evaluate(() => window.measure());
    const atTail = async () => {
      const v = await measure();
      return !v.latest && !v.space && Math.abs(v.gap) <= 1;
    };
    const wheel = async (dy) => {
      const b = await region.boundingBox();
      await page.mouse.move(b.x + b.width * 0.68, b.y + b.height * 0.36);
      await page.mouse.wheel(0, dy);
      await wait(340);
    };
    const mark = async (name) => {
      await page.evaluate((n) => (window.stage = n), name);
      report[name] = await measure();
      console.log(name, report[name]);
      await snap(name);
    };
    const counters = async (stage) => {
      const m = Object.fromEntries((await cd.send('Performance.getMetrics')).metrics.map((o) => [o.name, o.value]));
      let mem = execFileSync('/bin/ps', ['-p', pid + ',' + info.pid, '-o', 'pid=,rss=,time='], { encoding: 'utf8' }).trim();
      const dom = await page.evaluate(() => ({
        elements: document.querySelectorAll('*').length,
        rows: document.querySelectorAll('[data-flower-reading-node]').length,
        paragraphs: document.querySelectorAll('.flower-chat-transcript p').length,
      }));
      report.counts[stage] = {
        at: Date.now(),
        published,
        mem,
        ...dom,
        ...Object.fromEntries(
          [
            'TaskDuration',
            'ScriptDuration',
            'LayoutDuration',
            'RecalcStyleDuration',
            'LayoutCount',
            'JSHeapUsedSize',
            'Nodes',
            'Timestamp',
            'JSEventListeners',
          ].map((k) => [k, m[k]]),
        ),
      };
      console.log('checkpoint', stage, published, dom);
      await save();
    };
    const segment = async (name, seconds, minimumEntries = 0) => {
      await counters(name + '-begin');
      await page.evaluate((n) => (window.stage = n), name);
      await wait(seconds * 1000);
      // Timer delivery varies under load. Keep measuring follow until the
      // provider has actually emitted the required number of paragraphs.
      if (minimumEntries) await waitUntil(() => published >= minimumEntries, 'minimum streamed paragraph count');
      await page.evaluate(() => (window.stage = 'between'));
      await counters(name + '-end');
    };
    await segment('idle', 3);
    await snap('before-edit');
    const edit = async () => {
      phase = textFirst ? 'prose' : 'tools';
      const row = region.locator('[data-flower-message-id]:has(.flower-message-copy-button-user)').last();
      await row.waitFor();
      const offset = await row.evaluate(
        (el) => el.getBoundingClientRect().top - el.closest('.flower-chat-transcript').getBoundingClientRect().top - 190,
      );
      console.log('scroll to target', offset);
      if (offset < 0) await wheel(offset);
      await row.hover();
      const pencil = row.locator('[data-flower-message-edit][aria-busy="false"]');
      await pencil.waitFor();
      await pencil.click();
      const field = region.locator('[data-flower-message-editing] textarea').first();
      await field.waitFor();
      console.log('editor target', await field.inputValue());
      assert.match(await field.inputValue(), /Synthetic request 900/);
      await field.fill(prompt + ' for this scrolling check.');
      await wait(450);
      await mark('editor');
      await page.evaluate(() => {
        window.stage = 'submitting';
      });
      report.submit = Date.now();
      const receipt = page.waitForResponse(
        (r) => new URL(r.url()).searchParams.get('op') === 'message_edit' && r.request().method() === 'POST',
        { timeout: 90000 },
      );
      await region.locator('[data-flower-message-editing] [data-flower-primary-action="send"]').click();
      const reply = await receipt;
      report.ack = Date.now();
      await page.evaluate(() => (window.stage = 'waiting-for-output'));
      assert.ok(reply.ok(), (await reply.text()).slice(0, 240));
      await save();
      await field.waitFor({ state: 'detached' });
      if (textFirst) {
        await waitUntil(() => report.proseStart, 'first prose request', 175000);
        assert(await has(prompt));
        return;
      }
      await waitUntil(() => toolResults === 4, 'four real file_read results', 175000);
      report.fileReads = toolResults;
      report.observedTools = Date.now();
      await waitUntil(async () => {
        const display = (await region.innerText()).split(prompt).at(-1);
        return /example-[1-4]\.txt|4 tool calls/i.test(display);
      }, 'compact tool summary');
      report.toolsDisplay = (await region.innerText()).slice(-420);
      console.log('visible', report.toolsDisplay);
      assert(!(await has('prose entry 1')));
      await wait(850);
      await mark('tools-initial');
      assert(await atTail());
      assert(await has(prompt));
      // Exercise the real controls while the provider waits, then keep the
      // last disclosure open through the first and all subsequent deltas.
      report.interactions = [];
      const toggle = async (control, name, open) => {
        await control.waitFor({ state: 'visible', timeout: 5000 });
        if ((await control.getAttribute('aria-expanded')) === String(open)) return;
        const box = await control.boundingBox();
        assert(box);
        await control.click({ position: { x: Math.min(32, box.width / 2), y: box.height / 2 } });
        await waitUntil(async () => (await control.getAttribute('aria-expanded')) === String(open), name);
        await wait(350);
        report.interactions.push({ name, open, ...await measure() });
        await save();
      };
      const turn = region.locator('.flower-turn-summary-button').last();
      const group = region.locator('.flower-tool-sequence-toggle:visible').last();
      const tool = region.locator('button.flower-activity-inline-button[data-flower-disclosure-trigger]:visible').last();
      await toggle(turn, 'turn', true);
      await toggle(turn, 'turn', false);
      await toggle(turn, 'turn', true);
      await waitUntil(atTail, 'reopened turn at the live edge', 3000);
      await mark('reopened-turn');
      if (await group.count()) await toggle(group, 'tool group', true);
      await toggle(tool, 'tool', true);
      await toggle(tool, 'tool', false);
      await toggle(tool, 'tool', true);
      assert(info.control && info.control !== thread);
      for (const id of [info.control, thread]) {
        await page.locator('[data-thread-id=' + JSON.stringify(id) + '] .flower-thread-card-select-button').click();
        await page.locator('main[data-flower-selected-thread-id=' + JSON.stringify(id) + ']').waitFor();
        report.interactions.push({ name: 'switch', id });
      }
      await waitUntil(() => has(prompt), 'restored edited turn');
      assert(await region.evaluate((v) => v === window.measuredTranscript), 'sampling detached transcript');
      await toggle(turn, 'turn', true);
      if (await group.count()) await toggle(group, 'tool group', true);
      await toggle(tool, 'tool', true);
      await mark('restored-open');
    };
    await edit();
    await save();
    if (!textFirst) {
      assert.equal(published, 0);
      permit = 3000;
    }
    const begin = report.proseStart ?? Date.now();
    await waitUntil(
      async () => {
        const visible = await region.innerText();
        if (!report.firstProse && visible.includes('prose entry ')) report.firstProse = { at: Date.now(), published };
        return visible.includes('prose entry 18 ');
      },
      'live text',
      16000,
    );
    report.first18Ms = Date.now() - begin;
    // During uninterrupted prose, already open tools have no new revisions.
    const structures = () => report.http['activity_structure-POST'] ?? 0;
    const beforeFollowing = structures();
    await segment('following', 8);
    report.extraToolReads = structures() - beforeFollowing;
    assert.equal(report.extraToolReads, 0, 'reloaded unchanged tool details while streaming prose');
    await mark('following-check');
    const lockAnchor = async () =>
      region.evaluate((v) => {
        const b = v.getBoundingClientRect();
        window.anchor = [...v.querySelectorAll('p')].find((p) => {
          const q = p.getBoundingClientRect();
          return q.top > b.top + 110 && q.bottom < b.bottom - 110 && p.textContent.includes('prose entry');
        });
        if (!window.anchor) throw Error('anchor unavailable');
        return window.anchor.textContent;
      });
    await wheel(-490);
    report.anchor = await lockAnchor();
    await mark('reading');
    await segment('reading-held', 4);
    await mark('reading-later');
    assert(report.reading.gap > 250 && report.reading.latest);
    assert(Math.abs(report.reading.anchor - report['reading-later'].anchor) <= 1);
    assert(report['reading-later'].gap > report.reading.gap + 500);
    report.returns = [];
    const returnByWheel = async (dy, label) => {
      const start = await measure();
      assert(start.latest && start.gap > 220, 'must leave live follow before ' + label);
      await wheel(dy);
      const one = await measure();
      const trial = { label, start, one };
      report.returns.push(trial);
      console.log('wheel return', label, one.gap, one.latest);
      assert(!one.latest && one.gap < 220, 'failed first wheel return at ' + label);
      await save();
    };
    await returnByWheel(24000, 'read');
    await segment('resumed', 6);
    await mark('resumed-check');
    assert(!report['resumed-check'].latest && report['resumed-check'].gap < 220);
    const selectParagraph = async () => {
      const drag = await region.evaluate((v) => {
        const r = v.getBoundingClientRect();
        for (const p of v.querySelectorAll('p')) {
          const b = p.getBoundingClientRect();
          if (p.textContent.includes('prose entry') && b.top > r.top + 90 && b.bottom < r.bottom - 90)
            return { x: b.left + 2, y: b.top + b.height / 2 };
        }
      });
      assert(drag);
      await page.mouse.move(drag.x, drag.y);
      await page.mouse.down();
      await page.mouse.move(drag.x + 165, drag.y, { steps: 10 });
      await page.mouse.up();
      await wait(350);
      return drag;
    };
    const drag = await selectParagraph();
    const selected = () => page.evaluate(() => document.getSelection().toString());
    const chosen = await selected();
    assert(chosen.length >= 7);
    report.selectedLength = chosen.length;
    await lockAnchor();
    await mark('selection');
    await segment('selected-held', 4);
    await mark('selection-later');
    assert.equal(await selected(), chosen);
    assert(Math.abs(report.selection.anchor - report['selection-later'].anchor) <= 1);
    await page.mouse.click(drag.x, drag.y);
    await wait(250);
    assert.equal(await selected(), '');
    await segment('cleared-held', 2);
    await mark('cleared');
    assert(Math.abs(report.selection.anchor - report.cleared.anchor) <= 1);
    await returnByWheel(32000, 'selected');
    await segment('resumed-after-selection', 5);
    await mark('wheel-latest');
    report.selectionReturn = !report['wheel-latest'].latest && report['wheel-latest'].gap < 220;
    assert(report.selectionReturn);
    for (let j = 0; j < 8; j++) {
      await page.evaluate((n) => (window.stage = n), 'manual-' + j);
      await wheel(-390);
      await wait(130);
      await wheel(380);
      await returnByWheel(1350, 'step-' + j);
      await wait(420);
    }
    await page.evaluate(() => (window.stage = 'button-test'));
    await wheel(-450);
    await wait(700);
    await page.locator('[data-flower-scroll-to-latest]:visible').first().click();
    await wait(700);
    await segment('latest', 5, 1000);
    await mark('clicked-latest');
    const target = textFirst && (await selectParagraph());
    if (target) {
      report.retainedSelection = await selected();
      assert(report.retainedSelection.length >= 7);
      await lockAnchor();
      await mark('last-selected');
      await wait(850);
      assert.equal(await selected(), report.retainedSelection);
    }
    const trace = env.REDEVEN_DENSE_TRACE_FINISH === '1';
    const events = [];
    if (trace) {
      cd.on('Tracing.dataCollected', ({ value }) => events.push(...value));
      await cd.send('Tracing.start', { categories: 'devtools.timeline,v8,blink.user_timing,disabled-by-default-devtools.timeline' });
    }
    await region.evaluate((v) => {
      window.stage = 'finish';
      window.firstParagraph = [...v.querySelectorAll('p')].find((p) => p.textContent.startsWith('prose entry 1 '));
      window.answerID = window.firstParagraph.closest('[data-flower-message-id]').dataset.flowerMessageId;
    });
    finish = true;
    report.published = published;
    await waitUntil(async () => (await status()) === 'success' && (textFirst || (await atTail())), 'final settlement', 60000);
    if (trace) {
      const stopped = new Promise((resolve) => cd.once('Tracing.tracingComplete', resolve));
      await cd.send('Tracing.end');
      await stopped;
      await writeFile(out + '/finish-trace.json', JSON.stringify({ traceEvents: events }));
    }
    if (target) {
      await wait(1200);
      await mark('final-held');
      const held = await page.evaluate(() => window.framesLog.filter((f) => f.phase === 'finish'));
      assert(held.length > 12 && held.every((f) => f.selection === report.retainedSelection && f.anchor !== null));
      assert.equal(await selected(), report.retainedSelection);
      report.drift = Math.max(...held.map((f) => Math.abs(f.anchor - report['last-selected'].anchor)));
      assert(report.drift <= 1);
      await page.mouse.click(target.x, target.y);
      await wait(250);
      assert.equal(await selected(), '');
      await wheel(24000);
      await waitUntil(atTail, 'final return', 5000);
    }
    await wait(1200);
    await mark('final');
    assert(await atTail());
    assert(await has('prose entry ' + published + ' '));
    await counters('settled');
    await cd.send('HeapProfiler.collectGarbage');
    await wait(300);
    await counters('postGC');
    report.wheels = await page.evaluate(() => window.eventsLog);
    report.longtasks = await page.evaluate(() => window.longtasks);
    assert(report.wheels.every((e) => e.trusted));
    assert.equal(report.http['message_edit-POST'], 1);
    report.interactionsComplete = true;
    report.missedReturns = report.returns.filter((v) => v.one.latest || v.one.gap > 220).length;
    await save();
    const frames = await page.evaluate(() => window.framesLog);
    const spans = [
      'following',
      'resumed',
      'resumed-after-selection',
      'latest',
      'reading-held',
      'selected-held',
      'cleared-held',
      'finish',
    ];
    report.spans = {};
    for (const stage of spans) {
      const samples = frames.filter((f) => f.phase === stage);
      assert(samples.length > 12, stage);
      const intervals = samples
        .slice(1)
        .map((f, i) => f.t - samples[i].t)
        .sort((a, b) => a - b);
      const heights = samples.map((f) => f.height);
      const stats = (report.spans[stage] = {
        samples: samples.length,
        p95: intervals[Math.floor(intervals.length * 0.95)],
        max: intervals.at(-1),
        minHeight: Math.min(...heights),
        maxHeight: Math.max(...heights),
        maxGap: Math.max(...samples.map((f) => f.gap)),
      });
      if (stage.endsWith('-held')) {
        const anchor = samples[0].anchor;
        assert(anchor !== null);
        assert(
          samples.every(
            (f) =>
              f.anchor !== null && Math.abs(f.anchor - anchor) <= 1 && f.selection === (stage === 'selected-held' ? chosen : ''),
          ),
          stage,
        );
      } else if (stage === 'finish') {
        assert(stats.maxHeight - stats.minHeight < samples[0].client / 2, 'terminal geometry jump');
        assert(stats.max < 100, 'terminal frame stall');
        assert(
          samples.every((f) => f.copies === 1 && f.sameParagraph),
          'missing or duplicated final answer',
        );
      } else {
        assert(stats.p95 <= 25 && stats.maxGap < 220, stage);
      }
    }
    assert(report.requests.some((r) => r.isCheckpoint && r.at >= report.submit && r.at < (report.toolsSent ?? report.proseStart)));
    assert.equal(report.returns.length, 10);
    assert(report.published >= 1000);
    assert(report.times.length === published);
    if (textFirst) {
      assert.equal(report.requests.filter((r) => r.live && !r.isCheckpoint).length, 1);
      assert(!toolSent);
    } else assert.equal(report.fileReads, 4);
    assert(report.firstProse.at - report.times[0] < 1000);
    assert(report.first18Ms <= 3000);
    assert(
      await region.evaluate((v, n) => {
        const entries = Array.from(v.innerText.matchAll(/prose entry (\d+) /g), (m) => Number(m[1]));
        return entries.length === n && entries.every((v, i) => v === i + 1);
      }, published),
      'incomplete final answer',
    );
    await Promise.all(responses);
    assert(!report.rebuilds.length || report.rebuilds.every((r) => r.recovered), 'unrecovered history');
    assert.equal(report.missedReturns, 0);
    if (process.platform === 'darwin' || process.platform === 'linux') {
      const peak = await fetch(url + '/dense-peak');
      assert(peak.ok);
      report.peakServerRssBytes = await peak.json();
      assert(Number.isSafeInteger(report.peakServerRssBytes) && report.peakServerRssBytes >= 1024 ** 2);
      assert(report.peakServerRssBytes < 1024 ** 3, 'dense edit server exceeded 1 GiB peak RSS');
    }
    assert.deepEqual(report.errors, []);
    assert(report.rss.length > 10);
    assert(report.counts.settled.rows < 150, 'unbounded mounted history');
    report.passed = true;
  } catch (e) {
    await snap('diagnostic').catch(() => {});
    throw e;
  } finally {
    report.wheels = await page.evaluate(() => window.eventsLog);
    await writeFile(out + '/gestures.json', JSON.stringify(await page.evaluate(() => window.gestures ?? []).catch(() => [])));
    clearInterval(timer);
    collect();
    finish = true;
    await writeFile(out + '/metrics.json', JSON.stringify(report, null, 2));
    await writeFile(out + '/frames.json', JSON.stringify(await page.evaluate(() => window.framesLog ?? []).catch(() => [])));
  }
});
