import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createServer } from 'node:http';
import { configureSharedModel } from '../../internal/envapp/ui_src/scripts/sharedTerminalModel.mjs';
import { createDesktopTestSession, bounded } from '../../scripts/desktop_test_session.mjs';

const output = process.env.FLOEGENCE_TEST_REPORTS;
const session = await createDesktopTestSession(import.meta.url, { reportFile: path.join(output, 'lifecycle.json') });
await session.run(async () => {
  const desktop = path.resolve(import.meta.dirname, '..');
  const bundle = process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT;
  const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
  const binary = path.join(bundle, 'redeven');
  const directory = await session.directory(await mkdtemp(path.join(tmpdir(), 'rd-thought-')));
  const root = path.join(directory, 'state');
  const home = path.join(directory, 'home');
  await session.target(binary, root);
  await mkdir(home);
  await mkdir(path.join(root, 'local-environment'), { recursive: true });
  await writeFile(
    path.join(root, 'local-environment/config.json'),
    JSON.stringify({
      runtime_config_version: 1,
      agent_home_dir: home,
      shell: '/bin/bash',
      permission_policy: { schema_version: 1, local_max: { read: true, write: true, execute: true } },
    }),
  );
  const env = {
    ...process.env,
    HOME: home,
    ELECTRON_RUN_AS_NODE: undefined,
    REDEVEN_STATE_ROOT: root,
    REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(directory, 'profile'),
    REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'),
    REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'),
    REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1',
    REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0',
    REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0',
    REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version,
    REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit,
  };
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert(commit.startsWith(manifest.commit));
  const report = { commit, frames: {}, errors: [], turns: 0 };
  const provider = createServer(async (req, res) => {
    try {
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'gpt-5-mini' }] }));
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const request = JSON.parse(Buffer.concat(chunks));
      res.setHeader('Content-Type', 'text/event-stream');
      const send = (data) => res.write('data: ' + JSON.stringify(data) + '\n\n');
      const index = request.tools?.length ? ++report.turns : 0;

      let item;
      if (index && index <= 3) {
        const line = (i) =>
          'Review ' +
          index +
          '.' +
          i +
          '   Verify the selected files and compare the local results. 检查项目目录和当前配置。\n';
        send({ type: 'response.reasoning_summary_text.delta', delta: line(1) });
        await delay(240);
        send({
          type: 'response.reasoning_summary_text.delta',
          delta: Array.from({ length: index === 3 ? 1 : 95 }, (_, i) => line(i + 2)).join(''),
        });
      }
      if (index === 1 || index === 2) {
        const id = 'inspect-' + index;
        item = {
          type: 'function_call',
          name: 'terminal_exec',
          id,
          call_id: id,
          arguments: JSON.stringify({
            description: index === 1 ? 'Check the project files' : 'Compare local settings',
            command: 'printf "sample %s\\n" {1..48}',
            yield_ms: 1000,
          }),
        };
        send({ type: 'response.output_item.added', output_index: 0, item });
        send({ type: 'response.output_item.done', output_index: 0, item });
      } else {
        const text = index
          ? 'Review complete.\n\n' +
            Array.from({ length: 50 }, (_, i) => i + 1 + '. Example project item ' + (i + 1)).join('\n')
          : 'Project review';
        send({ type: 'response.output_text.delta', delta: text });
        item = {
          type: 'message',
          id: 'reply-' + index,
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text, annotations: [] }],
        };
      }
      send({
        type: 'response.completed',
        response: {
          id: 'review-' + index,
          status: 'completed',
          output: [item],
          usage: { input_tokens: 200, output_tokens: 120, total_tokens: 320 },
        },
      });
      res.end();
    } catch (e) {
      report.errors.push(String(e));
      res.destroy();
    }
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  await session.defer('offline model', () => new Promise((resolve) => provider.close(resolve)));
  await session.port(provider.address().port);
  const app = await session.launchElectron(_electron, {
    executablePath: electron,
    cwd: directory,
    args: [desktop, '--user-data-dir=' + env.REDEVEN_DESKTOP_USER_DATA_ROOT],
    env,
  });
  let page = await app.firstWindow();
  const welcome = page;
  const shot = (name) => page.screenshot({ path: path.join(output, name + '.png'), scale: 'css', timeout: 5000 });
  try {
    report.native = await app.evaluate(({ app }) => ({
      electron: process.versions.electron,
      platform: process.platform,
      name: app.getName(),
    }));
    await welcome.waitForFunction(() => Boolean(window.redevenDesktopLanguage));
    await welcome.evaluate(() => window.redevenDesktopLanguage.setPreference('en-US'));
    const api = async (route, method = 'GET', body) => {
      const result = await welcome.evaluate((request) => window.redevenDesktopSettings.requestRuntimeFlower(request), {
        path: route,
        method,
        body,
      });
      assert(result.ok, route + ' ' + JSON.stringify(result).slice(0, 300));
      return result.data;
    };
    const base = '/_redeven_proxy/api/ai';
    await welcome.waitForFunction(
      async () =>
        (
          await window.redevenDesktopSettings.requestRuntimeFlower({
            method: 'GET',
            path: '/_redeven_proxy/api/ai/readiness',
          })
        ).ok,
      undefined,
      { timeout: 45000 },
    );
    const model = await configureSharedModel(api, provider.address().port);
    const { thread } = await api(base + '/threads', 'POST', {
      client_request_id: 'review',
      title: 'Project review',
      model_id: model,
      permission_type: 'full_access',
    });
    const { storage_generation } = await api(base + '/storage-generation');
    await api(base + '/threads/' + thread.thread_id + '/turns', 'POST', {
      client_request_id: 'inspect',
      submission_mode: 'steer',
      storage_generation,
      input: { text: 'Check the example project and compare its settings.' },
    });
    await bounded(
      async () => {
        while (report.turns < 3) await delay(80);
      },
      18000,
      'tool completion',
    );
    await welcome
      .getByRole('button', { name: /^(Open|Show) window$/ })
      .first()
      .click();
    page = await bounded(
      async () => {
        for (;;) {
          const view = app
            .context()
            .pages()
            .find((p) => p.url().includes('/_redeven_proxy/env/'));
          if (view) return view;
          await delay(50);
        }
      },
      25000,
      'Environment window',
    );
    page.setDefaultTimeout(9000);
    page.on('pageerror', (e) => report.errors.push(e.message));
    const win = await app.browserWindow(page);
    report.window = await win.evaluate((w) => {
      w.show();
      w.focus();
      return { bounds: w.getBounds(), visible: w.isVisible() };
    });
    assert(report.window.visible);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByText('Activity', { exact: true }).filter({ visible: true }).first().click();
    await page.locator('[data-floe-shell-slot="activity-bar"] button[aria-label="Redi"]').click();
    await page.getByText('Project review', { exact: true }).filter({ visible: true }).first().click();
    const chat = page.locator('.flower-chat-transcript:visible').first();
    await chat.getByText('Review complete.', { exact: false }).first().waitFor();
    await chat.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
    await delay(500);
    const parent = chat.locator('.flower-turn-summary-button').first();
    const group = chat.locator('.flower-tool-sequence-toggle').first();
    for (const toggle of [parent, group]) {
      if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false') {
        await toggle.click();
        await delay(650);
      }
    }
    const records = chat.locator('.flower-thinking-record .flower-thinking-toggle');
    const tools = chat.locator(
      '.flower-activity-inline-row .flower-activity-inline-button:not(.flower-thinking-toggle)',
    );
    await records.first().waitFor();
    assert.equal(await chat.locator('.flower-thinking-content').count(), 0);
    await shot('rows');
    assert.equal(await records.count(), 3);
    assert.equal(await tools.count(), 2);
    const button = records.first(),
      tool = tools.first();
    const viewport = chat.locator('.flower-thinking-record .flower-thinking-viewport').first();
    const detail = viewport.locator('.flower-thinking-content');
    await tool.click();
    await delay(500);
    assert.equal(await tool.getAttribute('aria-expanded'), 'true');
    const outputPane = chat.locator('.flower-activity-terminal-output:visible').first();
    await outputPane.hover();
    await page.mouse.wheel(0, -140);
    await delay(300);
    const offset = (locator) => locator.evaluate((el) => el.scrollTop);
    report.toolOffset = await offset(outputPane);
    assert(report.toolOffset > 0);
    await button.hover();
    await page.mouse.wheel(0, 76);
    await delay(350);
    report.transcript = await offset(chat);
    assert(report.transcript > 0);
    // Start sampling before the pointer/keyboard event, through motion and settlement.
    const sample = async (name, action) => {
      await button.evaluate((btn) => {
        const panel = document.getElementById(btn.getAttribute('aria-controls'));
        const transcript = btn.closest('.flower-chat-transcript');
        const start = performance.now();
        window.framesForTest = [];
        const next = () => {
          const time = Math.round(performance.now() - start);
          window.framesForTest.push({
            time,
            state: panel.dataset.state,
            height: panel.getBoundingClientRect().height,
            opacity: +getComputedStyle(panel).opacity,
            top: btn.getBoundingClientRect().top,
            outer: transcript.scrollTop,
            angle: new DOMMatrix(getComputedStyle(btn.querySelector('.flower-thinking-toggle-icon')).transform).b,
            inner: panel.querySelector('.flower-thinking-content')?.scrollTop,
            expanded: btn.ariaExpanded,
          });
          window.sampleFrame = requestAnimationFrame(next);
        };
        next();
      });
      await action();
      await delay(640);
      const frames = (report.frames[name] = await page.evaluate(() => {
        cancelAnimationFrame(window.sampleFrame);
        return window.framesForTest;
      }));
      const tops = frames.map((f) => f.top);
      console.log(name, frames.length, frames.at(-1), 'anchor drift', Math.max(...tops) - Math.min(...tops));
      assert(Math.max(...tops) - Math.min(...tops) <= 1, name + ' moved the trigger');
      assert(
        frames.every((f) => Math.abs(f.outer - report.transcript) <= 1),
        name + ' moved the transcript',
      );
      const last = frames.at(-1);
      assert.equal(last.state, last.expanded === 'true' ? 'open' : 'closed');
      assert.equal(last.height === 0, last.state === 'closed');
      assert(Math.abs(last.angle - (last.state === 'open' ? 1 : 0)) < 0.01);
      if (name.startsWith('reduced')) {
        assert(!frames.some((f) => ['opening', 'closing'].includes(f.state) || (f.angle > 0 && f.angle < 1)));
      } else {
        assert(
          frames.some((f) => f.opacity > 0 && f.opacity < 1 && f.height > 0),
          name + ' missing intermediate frame',
        );
        if (name !== 'reverse') {
          const direction = last.state === 'open' ? 1 : -1;
          assert(
            frames.every((f, i) => !i || direction * (f.height - frames[i - 1].height) >= -1),
            name + ' jumped backwards',
          );
        }
      }
    };
    await sample('open', () => button.click());
    await detail.getByText(/Review 1\.96/).waitFor();
    await detail.hover();
    await page.mouse.wheel(0, 520);
    await delay(350);
    report.offset = await detail.evaluate((el) => el.scrollTop);
    assert(report.offset > 100);
    await shot('reading');
    await sample('close', () => button.click());
    assert.equal(await detail.count(), 0);
    await sample('reopen', () => button.click());
    report.reopened = await detail.evaluate((el) => el.scrollTop);
    await shot('reopened');
    assert.equal(report.reopened, report.offset);
    assert.equal(await tool.getAttribute('aria-expanded'), 'true');
    assert.equal(await offset(outputPane), report.toolOffset);
    const box = await button.boundingBox();
    const click = () => page.mouse.click(box.x + 24, box.y + 16);
    await sample('reverse', async () => {
      await click();
      await delay(60);
      await click();
    });
    assert(
      report.frames.reverse.every((f) => f.inner === report.offset),
      'reversing a close lost the text',
    );
    assert.equal(await button.getAttribute('aria-expanded'), 'true');
    await tool.click();
    await delay(350);
    assert.equal(await tool.getAttribute('aria-expanded'), 'false');
    assert.equal(await offset(detail), report.offset);
    await button.focus();
    await sample('keyboardClose', () => page.keyboard.press('Space'));
    assert(await button.evaluate((btn) => btn === document.activeElement));
    await sample('keyboardOpen', () => page.keyboard.press('Enter'));
    report.focus = await button.evaluate((b) => {
      const css = getComputedStyle(b);
      return {
        outline: css.outline,
        shadow: css.boxShadow,
        offset: css.outlineOffset,
        focus: b.matches(':focus-visible'),
      };
    });
    await shot('focused');
    assert(report.focus.focus && report.focus.outline.includes('solid'));
    assert.equal(report.focus.shadow, 'none');
    assert.equal(await offset(detail), report.offset);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await sample('reducedClose', () => button.click());
    await sample('reducedOpen', () => button.click());
    assert.equal(await offset(detail), report.offset);
    await win.evaluate((w) => w.setSize(1024, 720));
    await delay(500);
    report.compact = await win.evaluate((w) => w.getBounds());
    assert(report.compact.width < report.window.bounds.width);
    await shot('compact');
    assert(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight > el.clientHeight));
    await button.click();
    await records.nth(1).click();
    const other = chat.locator('.flower-thinking-content:visible').first();
    await other.getByText(/Review 2\.96/).waitFor();
    assert.equal(await offset(other), 0);
    await records.nth(1).click();
    await records.last().click();
    await other.getByText(/Review 3\.2/).waitFor();
    await shot('short');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await records.last().click();
    await delay(350);
    await button.click();
    await delay(600);
    const middle = records.nth(1);
    const bounds = async () =>
      middle.evaluate((btn) => {
        const outer = btn.closest('.flower-chat-transcript');
        const r = btn.getBoundingClientRect();
        return { scroll: outer.scrollTop, top: r.top, room: outer.getBoundingClientRect().bottom - r.bottom };
      });
    report.edge = [await bounds()];
    // Click the visible label. Centering it can hit the floating return-to-latest control.
    const middleBox = await middle.boundingBox();
    const clickEdge = () => page.mouse.click(middleBox.x + 32, middleBox.y + 16);
    await clickEdge();
    await delay(650);
    assert.equal(await middle.getAttribute('aria-expanded'), 'true');
    report.edge.push(await bounds());
    await shot('edge');
    await clickEdge();
    await delay(480);
    assert.equal(await middle.getAttribute('aria-expanded'), 'false');
    report.edge.push(await bounds());
    assert(
      report.edge.every(
        (f) => Math.abs(f.top - report.edge[0].top) <= 1 && Math.abs(f.scroll - report.edge[0].scroll) <= 1,
      ),
    );
    await parent.click();
    await button.waitFor({ state: 'hidden' });
    assert.equal(await parent.getAttribute('aria-expanded'), 'false');
    assert(await parent.evaluate((btn) => btn === document.activeElement));
    await shot('folded');
    await parent.click();
    await button.waitFor();
    assert.equal(await records.count(), 3);
    assert.equal(await chat.locator('.flower-thinking-content').count(), 0);
    assert.deepEqual(report.errors, []);
  } catch (e) {
    console.error(e);
    await shot('failure').catch(() => {});
    throw e;
  } finally {
    await session.writeEvidence(path.join(output, 'observations.json'), report);
  }
  await session.closeElectron(app);
});
