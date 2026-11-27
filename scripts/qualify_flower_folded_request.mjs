import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const option = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const fixture = JSON.parse(await readFile(option('fixture'), 'utf8'));
assert.equal(fixture.boundary, 'product-http');
const ordinal = Number(option('request-ordinal'));
assert.ok(Number.isSafeInteger(ordinal) && ordinal > 0);
const require = createRequire(new URL('../internal/envapp/ui_src/package.json', import.meta.url));
const browser = await require('playwright').chromium.launch();
const report = { source: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), browser: browser.version(), samples: [] };
try {
  for (const [width, height, pause] of [[1440, 900, 0], [1440, 900, 600], [1152, 760, 0], [1440, 900, 0], [1440, 900, 600]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    try {
      const page = await context.newPage();
      const reads = [], errors = [], pending = [];
      let target, gesture = false;
      page.on('pageerror', () => errors.push('renderer'));
      page.on('response', response => {
        const op = new URL(response.url()).searchParams.get('op');
        if (!['history', 'history_page'].includes(op)) return;
        const reading = gesture;
        pending.push((async () => {
          const data = await response.json();
          if (!response.ok()) throw new Error('history');
          reads.push({ op, reading, bytes: (await response.request().sizes()).responseBodySize });
          const items = [...data?.current?.items ?? [], ...data?.items ?? [], ...data?.window?.opening_page?.items ?? []];
          target ??= items.find(item => item.ordinal === ordinal && item.kind === 'user')?.id;
        })().catch(() => errors.push('response')));
      });
      await page.goto(`${fixture.url}/?window=1&thread=${encodeURIComponent(fixture.thread)}`);
      await page.waitForFunction(id => document.querySelector('main')?.dataset.flowerSelectedThreadId === id && !document.querySelector('[data-flower-tail-preparing="true"]') && document.querySelector('.flower-chat-transcript :is([data-flower-message-role="assistant"] .flower-chat-md-content, .flower-failure-label)'), fixture.thread);
      const readyMs = await page.evaluate(() => performance.now());
      const viewport = page.locator('.flower-chat-transcript');
      const bounds = await viewport.boundingBox();
      await page.mouse.move(bounds.x + 16, bounds.y + bounds.height / 2);
      if (pause) await page.waitForTimeout(pause);
      await viewport.evaluate(view => {
        const sample = window.foldedReadAudit = { frames: [], wheel: null, active: true };
        view.addEventListener('wheel', event => { if (event.isTrusted) sample.wheel = performance.now(); }, { once: true, passive: true });
        const frame = () => {
          if (!sample.active) return;
          const rect = view.getBoundingClientRect();
          const visible = [...view.querySelectorAll('.flower-message-block-stack-user')].filter(body => {
            const box = body.getBoundingClientRect();
            return body.checkVisibility({ visibilityProperty: true }) && Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top) >= Math.min(box.height, 24);
          }).map(body => body.closest('[data-flower-message-id]')?.dataset.flowerMessageId);
          const users = [...view.querySelectorAll('.flower-message-block-stack-user')].map(body => [Math.round(body.getBoundingClientRect().top - rect.top), Math.round(body.getBoundingClientRect().bottom - rect.top)]);
          sample.frames.push({ at: performance.now(), visible, top: view.scrollTop, extent: view.scrollHeight - view.clientHeight, users, notice: Boolean(document.querySelector('.flower-history-loading-notice')) });
          requestAnimationFrame(frame);
        }; frame();
      });
      gesture = true;
      await page.mouse.wheel(0, -640);
      await page.waitForTimeout(1400);
      await Promise.all(pending);
      const result = await page.evaluate(id => {
        const audit = window.foldedReadAudit; audit.active = false;
        const before = audit.frames.some(frame => frame.at <= audit.wheel && frame.visible.includes(id));
        const first = audit.frames.find(frame => frame.at >= audit.wheel && frame.visible.includes(id));
        return { trusted: audit.wheel !== null, visibleBeforeWheel: before, firstReadableMs: before ? 0 : first ? Math.round(first.at - audit.wheel) : null,
          geometry: audit.frames.filter((frame, index) => !index || frame.top !== audit.frames[index - 1].top || frame.extent !== audit.frames[index - 1].extent || frame.users.length !== audit.frames[index - 1].users.length).map(frame => [Math.round(frame.at - audit.wheel), frame.top, frame.extent, frame.users]),
          notices: audit.frames.filter((frame, index) => frame.notice && !audit.frames[index - 1]?.notice).length };
      }, target ?? '');
      report.samples.push({ width, height, pause, readyMs, ...result, reads, errors });
    } finally { await context.close(); }
  }
  for (const sample of report.samples) {
    assert.deepEqual(sample.errors, []);
    assert.ok(sample.trusted && sample.firstReadableMs !== null && sample.firstReadableMs <= 500, 'One wheel must reveal the requested text within 500ms');
    assert.ok(sample.notices <= 1, 'A single input must not flash loading notices');
    assert.ok(sample.reads.length <= 3, 'Reading a folded request must not walk intervening windows');
  }
} finally {
  await browser.close();
  await writeFile(option('output'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}
