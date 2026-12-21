// Optional real-PTY qualification for both the Electron and Cloud exit scenarios.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { runtimeTrace, sendTerminalCommand } from './checkSemanticTerminalCarrier.mjs';

// Sample each compositor opportunity in the page. Downsample a small, populated
// area to avoid a full canvas readback or a Playwright round trip per frame.
function startProbe(panel, ids) {
  const doc = panel.ownerDocument;
  const panes = ids.map((id) => panel.querySelector('[data-terminal-runtime-session="' + id + '"]'));
  const chat = panel.querySelector('[data-terminal-redi="' + ids[1] + '"]');
  const editor = chat.querySelector('.flower-composer textarea');
  const keyboard = panes[2].querySelector('[data-terminal-input-bridge]');
  const canvases = panes.map((p) => p.querySelector('canvas[data-terminal-semantic-canvas]'));
  const sample = doc.createElement('canvas');
  sample.width = 64;
  sample.height = 24;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  const readiness = () => globalThis.performance.getEntriesByName('redeven:terminal:session-interactive').length;
  const before = readiness();
  const result = { frames: 0, removed: 0, phases: [], faults: [] };
  const fault = (kind, pane) => {
    if (result.faults.length < 12) result.faults.push({ frame: result.frames, phase: phase?.name, kind, pane });
  };
  const observer = new globalThis.MutationObserver((records) => {
    for (const r of records)
      for (const node of r.removedNodes) if (canvases.some((el) => node === el || node.contains(el))) result.removed++;
  });
  observer.observe(doc.body, { childList: true, subtree: true });
  const priorPixels = [];
  // Count numbered increments actually painted in the transcript, independent
  // of the generating indicator, toolbars, draft text and token counters.
  let raf,
    phase,
    focus,
    lastSample = 0;
  const onFocus = (e) => {
    if (focus && e.target !== focus) {
      fault(
        'focus moved to ' + (e.target === editor ? 'Redi' : e.target.tagName),
        panes.findIndex((el) => el.contains(e.target)),
      );
    }
  };
  doc.addEventListener('focusin', onFocus, true);
  function begin(name, owner) {
    focus = owner === 'editor' ? editor : owner === 'keyboard' ? keyboard : null;
    phase = { name, frames: 0, deltas: 0, panes: panes.map(() => ({ sizes: [], updates: 0, samples: 0, paints: 0 })) };
    result.phases.push(phase);
  }
  function tick() {
    result.frames++;
    phase.frames++;
    if (focus && doc.activeElement !== focus) fault('lost focus');
    const sampleNumber = Number(Array.from(chat.textContent.matchAll(/Stream sample (\d+)/g)).at(-1)?.[1]);
    if (sampleNumber > lastSample) {
      phase.deltas++;
      lastSample = sampleNumber;
    }
    canvases.forEach((canvas, i) => {
      const el = panes[i],
        p = phase.panes[i],
        d = el.dataset;
      const bounds = canvas.getBoundingClientRect();
      if (
        !canvas.isConnected ||
        !bounds.width ||
        !bounds.height ||
        !canvas.width ||
        !canvas.height ||
        !canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        return fault('hidden', i);
      const middle = doc.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      if (!el.contains(middle)) fault('occluded by ' + middle?.tagName, i);
      const size = [
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
        canvas.width,
        canvas.height,
        Number(d.terminalFrameCols),
        Number(d.terminalFrameRows),
        Number(d.terminalGeometryCols),
        Number(d.terminalGeometryRows),
      ];
      if (size.some((v, k) => v !== p.sizes.at(-1)?.[k])) {
        if (p.sizes.length < 100) p.sizes.push(size);
        else fault('unbounded resize', i);
      }
      const next = Number(d.terminalPresentationSequence);
      if (p.sequence && next > p.sequence) p.updates++;
      p.sequence = next;
      ctx.clearRect(0, 0, 64, 24);
      ctx.drawImage(canvas, 0, 0, Math.min(256, canvas.width), Math.min(96, canvas.height), 0, 0, 64, 24);
      const pixels = new Uint32Array(ctx.getImageData(0, 0, 64, 24).data.buffer);
      p.samples++;
      if (priorPixels[i] && pixels.some((x, k) => x !== priorPixels[i][k])) p.paints++;
      priorPixels[i] = pixels;
      if (!pixels.some((x) => x !== pixels[0])) fault('empty pixels', i);
    });
    raf = globalThis.requestAnimationFrame(tick);
  }
  begin('submit');
  tick();
  panel.markPhase = begin;
  panel.stopProbe = () => {
    globalThis.cancelAnimationFrame(raf);
    observer.disconnect();
    doc.removeEventListener('focusin', onFocus, true);
    delete panel.markPhase;
    delete panel.stopProbe;
    result.lastSample = lastSample;
    result.repeatedReady = readiness() - before;
    return result;
  };
}

const output = process.env.FLOEGENCE_TEST_REPORTS;
const file = (name) => path.join(output, name);
const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'";
const marker = async (name) => (await readFile(file(name), 'utf8').catch(() => '')).trim();

// Redraw a complete screen at 30 Hz and echo a real line of input to disk.
// The two copies of top show only their own parent shells.
const redraw = [
  'import os,sys,select',
  'for frame in range(1800):',
  ' c,r = os.get_terminal_size()',
  ' print("\\033[H" + "\\r\\n".join(("Live %04d  |  %03d x %03d  |  " % (frame,c,r) + "="*c)[:c-1] for _ in range(r)),end="",flush=True)',
  ' if select.select([sys.stdin],[],[],1/30)[0]:',
  '  line = input()',
  '  if line == "quit": break',
  '  with open(sys.argv[1],"a") as stream: print(line,file=stream)',
].join('\n');

export async function exerciseTerminalStream({ app, panel }, report, state, first, until) {
  const pane = (id) => panel.locator('[data-floe-split-pane="' + id + '"]:visible');
  const runtime = (id) => pane(id).locator('[data-terminal-runtime-session]');
  const canvas = (id) => runtime(id).locator('canvas[data-terminal-semantic-canvas]');
  const ids = [first];
  const menu = (name) => app.getByRole('menuitem', { name, exact: true }).click({ timeout: 5000 });
  await panel
    .locator('[data-redi-header="' + first + '"]:visible button')
    .last()
    .click();
  for (const side of ['right', 'below']) {
    await pane(first).getByRole('button', { name: 'Split pane', exact: true }).click({ timeout: 5000 });
    await menu('Split ' + side);
    const created = await until('new split', async () =>
      (
        await panel
          .locator('[data-floe-split-pane]:visible')
          .evaluateAll((nodes) => nodes.map((n) => n.dataset.floeSplitPane))
      ).find((id) => !ids.includes(id) && !id.startsWith('redi:')),
    );
    ids.push(created);
    await canvas(created).waitFor({ timeout: 5000 });
  }
  const [, second, third] = ids;
  const chat = pane('redi:' + second);
  const editor = chat.locator('.flower-composer textarea:visible');
  const command = async (id, cmd) => {
    await canvas(id).click({ position: { x: 20, y: 20 } });
    await sendTerminalCommand(app, cmd, runtime(id));
  };
  const top = process.platform === 'darwin' ? 'top -s 1 -pid $$ -stats pid,command,cpu,time' : 'top -d 0.2 -p $$';
  for (const [index, id] of ids.entries()) {
    const program =
      index < 2
        ? top
        : 'python3 -c ' + quote('exec(' + JSON.stringify(redraw) + ')') + ' ' + quote(file('keyboard.txt'));
    await command(id, 'TERM=xterm-256color ' + program + '; echo $? > ' + quote(file('exit-' + index)));
  }
  await pane(second).locator('[data-terminal-share]').first().click();
  await menu('Ask below');
  await editor.waitFor({ timeout: 10000 });
  const aligned = async (id) => {
    const t = await runtimeTrace(runtime(id));
    return (
      t.frame_cols === t.geometry_cols &&
      t.frame_rows === t.geometry_rows &&
      t.frame_cols === t.measured_cols &&
      t.frame_rows === t.measured_rows && [t.frame_rows, t.frame_cols]
    );
  };
  for (const id of ids) await until('initial size', () => aligned(id));
  await delay(1200);
  for (let i = 0; i < 3; i++) assert.equal(await marker('exit-' + i), '', 'foreground program exited in pane ' + i);
  await editor.fill('Report live activity in this pane.');
  const phase = (name, owner) => panel.evaluate((el, args) => el.markPhase(...args), [name, owner]);
  await panel.evaluate(startProbe, ids);
  let timer, response;
  try {
    await chat.locator('[data-flower-primary-action="send"]').click({ timeout: 5000 });
    await canvas(third).click({ position: { x: 22, y: 22 } });
    await phase('admission', 'keyboard');
    response = await until('stream request', () => state.pending);
    assert(response.context.includes('terminal_ref=' + second + ' input=true'));
    let counter = 0;
    timer = setInterval(
      () =>
        response.append(
          'Stream sample ' + ++counter + ' • examining **terminal output** and measuring viewport updates.\n\n',
        ),
      55,
    );
    await until('stream renders', () =>
      chat
        .getByText(/Stream sample 3 /)
        .first()
        .isVisible(),
    );
    await phase('locate');
    const status = chat.locator('.tr-header .flower-thread-status-toggle');
    await status.click({ timeout: 5000 });
    await chat.locator('[data-status-terminal="' + second + '"]').click({ timeout: 5000 });
    await pane(second).locator('canvas').first().waitFor({ timeout: 5000 });
    await until(
      'only the requested streaming pane is highlighted',
      async () =>
        (await panel.locator('[data-terminal-highlight]').count()) === 1 &&
        (await pane(second).getAttribute('data-terminal-highlight')) !== null,
    );
    assert.equal(await status.getAttribute('aria-expanded'), 'false');
    assert.equal(await app.locator('[data-terminal-preview], .tr-chat .rt-strip').count(), 0);
    await delay(320);
    await app.screenshot({ path: file('stream-locate.png') });
    assert(await status.evaluate((el) => globalThis.document.activeElement === el));
    const draft = 'Keep this follow-up here';
    await phase('switch');
    await editor.click();
    await phase('draft', 'editor');
    await app.keyboard.type(draft, { delay: 45 });
    await delay(1750);
    assert.equal(await editor.inputValue(), draft);
    await phase('switch');
    await canvas(third).click({ position: { x: 22, y: 22 } });
    await phase('terminal', 'keyboard');
    await app.keyboard.type('typed-into-third', { delay: 55 });
    await app.keyboard.press('Enter');
    await until('PTY input', async () => (await marker('keyboard.txt')) === 'typed-into-third');
    await delay(1700);
    // Exercise the actual header, grant and live progress icons together. A
    // light shell surrounding a dark terminal must not invert the Redi face.
    report.rediIcons = [];
    // Hidden retained terminals also have header controls. Verify each of the
    // five marks in this layout against its own visible split pane.
    for (const [host, selector] of [
      [pane(first), '.tr-trigger'],
      [pane(second), '.tr-controls[data-terminal-control] .tr-state'],
      [pane(third), '.tr-trigger'],
      [chat, '.tr-header'],
      [chat, '.flower-model-status-redi'],
    ]) {
      const icon = host.locator(selector + ' > svg.redeven-redi-icon');
      report.rediIcons.push(
        await icon.evaluate(
          (el) => {
            const { width, height } = el.getBoundingClientRect();
            const styles = globalThis.getComputedStyle(el);
            const eyes = globalThis.getComputedStyle(el.querySelector('.redi-glance rect'));
            const screen = globalThis.getComputedStyle(el.querySelector('.redi-cap > rect[fill]'));
            return {
              pane: el.closest('[data-floe-split-pane]').dataset.floeSplitPane,
              position: el.parentElement.className,
              width,
              height,
              visible: el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
              ink: styles.fill,
              eyes: eyes.fill,
              screen: screen.fill,
            };
          },
          undefined,
          { timeout: 3000 },
        ),
      );
    }
    for (const icon of report.rediIcons) {
      assert(icon.visible && icon.width >= 16 && icon.height >= 16, JSON.stringify(icon));
      assert.equal(icon.eyes, icon.ink);
      assert.notEqual(icon.screen, icon.ink);
      assert.equal(icon.ink, report.rediIcons[0].ink);
      assert.equal(icon.screen, report.rediIcons[0].screen);
    }
    await app.screenshot({ path: file('stream.png') });
    const box = await chat.boundingBox();
    const divider = panel.locator('[data-floe-split-divider]:visible');
    const handles = await divider.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()));
    const drag = async (handle, name, dx, dy) => {
      assert(handle, name + ' divider');
      const x = handle.x + handle.width / 2,
        y = handle.y + handle.height / 2;
      await phase(name);
      await app.mouse.move(x, y);
      await app.mouse.down();
      await app.mouse.move(x + dx, y + dy, { steps: 20 });
      await app.mouse.up();
      for (const id of ids) await until('drag settles', () => aligned(id));
      await delay(300);
    };
    await drag(
      handles.find((r) => r.width > r.height && r.x >= box.x - 10 && Math.abs(r.y - box.y) < 12),
      'height',
      0,
      -48,
    );
    await drag(
      handles.find((r) => r.height > r.width),
      'width',
      -40,
      0,
    );
    await canvas(third).click({ position: { x: 22, y: 22 } });
    await phase('settled', 'keyboard');
    await delay(2400);
    clearInterval(timer);
    assert.equal(state.pending, response);
    response.answer();
    await until('last stream chunk visible', () =>
      chat
        .getByText('Stream sample ' + counter + ' •', { exact: false })
        .first()
        .isVisible(),
    );
    report.streamChunks = counter;
    await until('turn settled', async () => !(await panel.locator('[data-terminal-control]:visible').count()));
    await delay(750);
    await app.keyboard.type('after-completion');
    await app.keyboard.press('Enter');
    await until(
      'post-stream input',
      async () => (await marker('keyboard.txt')) === 'typed-into-third\nafter-completion',
    );
    assert.equal(await editor.inputValue(), draft);
  } finally {
    clearInterval(timer);
    report.stream = await panel.evaluate((el) => el.stopProbe());
    await writeFile(file('stream.json'), JSON.stringify(report.stream, null, 2));
  }
  report.ptySizes = [];
  for (const [index, id] of ids.entries()) {
    await canvas(id).click({ position: { x: 20, y: 20 } });
    if (index < 2) await app.keyboard.press('q');
    else {
      await app.keyboard.type('quit');
      await app.keyboard.press('Enter');
    }
    assert.equal(await until('program exit', () => marker('exit-' + index)), '0');
    await command(id, 'stty size > ' + quote(file('size-' + index)));
    const actual = (await until('PTY size', () => marker('size-' + index))).split(/\s+/).map(Number);
    assert.deepEqual(actual, await aligned(id));
    report.ptySizes.push(actual);
  }
  const { phases, removed, faults } = report.stream;
  assert.deepEqual(faults, []);
  assert.equal(removed, 0);
  assert.equal(report.stream.repeatedReady, 0, 'live updates reannounced an already interactive terminal');
  assert.equal(report.stream.lastSample, report.streamChunks);
  for (const part of phases) {
    const stable = ['draft', 'terminal', 'settled'].includes(part.name);
    for (const [i, p] of part.panes.entries()) {
      const width = part.name === 'width';
      const height = part.name === 'height' && i === 1;
      if (width || height) {
        // The left column shrinks, the right expands. CSS bounds, backing store,
        // received screen and effective grid must all move in the same direction.
        const direction = width && i === 1 ? 1 : -1;
        for (const k of [2, 3, 4, 5, 6, 7, 8, 9]) {
          const values = p.sizes.map((v) => v[k]);
          const moving = k % 2 === (width ? 0 : 1);
          const sign = moving ? direction : 0;
          assert.equal(Math.sign(values.at(-1) - values[0]), sign, part.name + ' dimension ' + k);
          assert(
            values.every((v, n) => !n || v === values[n - 1] || Math.sign(v - values[n - 1]) === sign),
            'resize oscillation',
          );
        }
      } else assert(p.sizes.length <= 1, part.name + ' unexpected size change in ' + i);
      if (stable)
        assert(
          part.deltas > 4 && p.samples > 5 && p.updates >= (i === 2 ? 12 : 1) && p.paints > 0,
          JSON.stringify(part),
        );
    }
  }
  report.checks.push('two live top panes, 30 Hz PTY, streamed Redi, draft, divider drag, focus and PTY sizes');
}
