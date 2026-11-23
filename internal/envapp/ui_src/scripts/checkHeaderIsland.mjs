import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { createBuiltDistServer, createBuiltDistTLS, trustBuiltDistWebTransport } from './checkPackagedRenderer.mjs';

const output = process.env.REDEVEN_ISLAND_CAPTURE_DIR;
assert.ok(output, 'Set REDEVEN_ISLAND_CAPTURE_DIR to a fresh report directory');
await mkdir(output, { recursive: true });
const revision = Date.UTC(2026, 10, 22, 12);
const threads = Array.from({ length: 16 }, (_, index) => ({
  thread_id: `ribbon-${index}`, title: index === 0 ? '查询长沙天气' : `Conversation ${index}`,
  title_status: 'ready', title_generation: 1, model_id: 'fixture/fixture-model', working_dir: '/workspace', permission_type: 'approval_required',
  run_status: 'running', active_run_id: `run-${index}`, run_progress: { run_id: `run-${index}`, turn_id: `turn-${index}`, phase: 'preparing' },
  created_at_unix_ms: revision - 100, updated_at_unix_ms: revision, last_message_at_unix_ms: revision,
  read_status: { is_unread: index < 7, snapshot: { activity_revision: revision }, read_state: { last_seen_activity_revision: index < 7 ? revision - 100 : revision } },
}));
const tls = await createBuiltDistTLS();
let publish;
let listed = [];
const server = await createBuiltDistServer({ accessReady: true, tls, handleRequest: (request, response, url) => {
  if (url.pathname === '/_redeven_proxy/api/ai/threads') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ threads: listed }));
    return true;
  }
  if (url.pathname !== '/_redeven_proxy/api/ai/flower/stream') return false;
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  let sequence = 0;
  publish = envelope => {
    const wire = Buffer.from(JSON.stringify({ schema_version: 3, observer_id: 'ribbon', ...envelope }));
    response.write(`data: ${JSON.stringify({ envelope_id: `ribbon-${++sequence}`, fragment_index: 0, fragment_count: 1, total_bytes: wire.length, data_base64: wire.toString('base64') })}\n\n`);
  };
  publish({ kind: 'ready', baseline_complete: true, summaries: [] });
  return true;
} });
const browser = await chromium.launch({ args: [`--ignore-certificate-errors-spki-list=${tls.certificateSPKIHash}`] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'zh-CN', colorScheme: 'dark' });
try {
  await trustBuiltDistWebTransport(page, tls);
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    globalThis.localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  });
  await page.goto(`${server.baseURL}_redeven_proxy/env/`);
  const island = page.locator('#redeven-activity-flower-companion');
  const pageState = state => island.locator(`[data-island-page="${state}"]`).waitFor();
  const settled = async () => {
    await page.evaluate(() => new Promise(resolve => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))));
    await page.waitForFunction(() => {
      const frame = globalThis.document.querySelector('#redeven-activity-flower-companion');
      return frame && !['collapsing', 'expanding'].includes(frame.dataset.companionPhase) && !frame.getAnimations({ subtree: true }).some(animation => animation.playState === 'running') && Math.abs(parseFloat(frame.style.width) - frame.getBoundingClientRect().width) < 0.02;
    });
  };
  const capture = async state => {
    await pageState(state);
    await settled();
    await page.screenshot({ path: path.join(output, `${state}.png`), clip: { x: 360, y: 0, width: 560, height: 100 } });
    return island.boundingBox();
  };
  const summary = island.locator('.flower-island-signal');
  const shoulders = async name => {
    const box = await island.boundingBox();
    const image = PNG.sync.read(await page.screenshot({ path: path.join(output, `${name}.png`), clip: { x: 0, y: 0, width: 1280, height: 92 } }));
    const scale = image.width / 1280;
    const pixel = (x, y) => {
      const index = 4 * (Math.floor(y * scale) * image.width + Math.floor(x * scale));
      return Array.from(image.data.subarray(index, index + 3));
    };
    const distance = (first, second) => Math.max(...first.map((value, channel) => Math.abs(value - second[channel])));
    for (const side of [-1, 1]) {
      const edge = side < 0 ? box.x : box.x + box.width;
      const offset = (x, y) => pixel(edge + side * x, box.y + y);
      const paper = offset(-6, 2), bar = offset(24, 2);
      assert.ok(distance(paper, bar) > 3, `${name}: surface must be distinguishable`);
      assert.ok(distance(offset(3, 1), paper) <= 2, `${name}: shoulder must join the surface`);
      assert.ok(distance(offset(7, 10), bar) < distance(offset(7, 10), paper), `${name}: shoulder must curve back to the header`);
      assert.equal(await island.evaluate((el, point) => el.contains(globalThis.document.elementFromPoint(...point)), [edge + side * 3, box.y + 1]), false);
    }
  };
  await island.getByText('64 kB/s', { exact: true }).waitFor();
  const vitals = island.locator('.flower-island-vitals');
  assert.match(await vitals.innerText(), /CPU\s*12%\s*64 kB\/s\s*2.5 MB\/s/);
  assert.equal(await vitals.evaluate(el => [...el.children].filter(child => child.scrollWidth > child.clientWidth + 1).length), 0);
  await settled();
  await page.screenshot({ path: path.join(output, 'device.png'), clip: { x: 360, y: 0, width: 560, height: 80 } });
  await shoulders('dark-idle');
  listed = threads;
  publish({ kind: 'summary.batch', summaries: threads });
  for (const thread of threads) publish({ kind: 'viewer.read_state', thread_id: thread.thread_id, read_status: thread.read_status });
  await summary.locator('.flower-island-count:not([data-unread])').getByText('16', { exact: true }).waitFor();
  await summary.locator('[data-unread]').getByText('7', { exact: true }).waitFor();
  assert.ok(await page.locator('html.dark[lang="zh-CN"]').count());
  const requests = server.flowerRequests.length;
  const completed = { ...threads[0], active_run_id: undefined, run_status: 'success', run_progress: undefined, updated_at_unix_ms: revision + 100 };
  listed = [completed, ...threads.slice(1)];
  publish({ kind: 'summary.batch', summaries: [completed] });
  const notice = await capture('notice');
  assert.ok(notice.height <= 40);
  const compact = await capture('compact');
  assert.equal(compact.height, 26);
  assert.match(await summary.innerText(), /15\s*进行中\s*7\s*未读/);
  await island.hover();
  await page.mouse.move(12, 150);
  await page.waitForTimeout(450);
  await pageState('compact');
  const sampling = island.evaluate(async element => {
    const start = performance.now(), frames = [];
    while (performance.now() - start < 1050) {
      await new Promise(globalThis.requestAnimationFrame);
      const rect = element.getBoundingClientRect();
      frames.push({ time: performance.now() - start, width: rect.width, top: rect.top, height: rect.height });
    }
    return frames;
  });
  await island.hover();
  const recent = await capture('recent');
  const frames = await sampling;
  assert.equal(recent.height, 62);
  assert.ok(frames.filter(frame => frame.width > compact.width + 1 && frame.width < recent.width - 1).length >= 4);
  assert.ok(frames.every(frame => Math.abs(frame.top - compact.y) < 0.1));
  const list = island.locator('.flower-island-list');
  assert.equal(await list.evaluate(el => el.scrollHeight - el.clientHeight), 0);
  await page.mouse.move(12, 150);
  await page.waitForTimeout(150);
  await island.hover();
  await page.waitForTimeout(450);
  await pageState('recent');
  await page.mouse.move(12, 150);
  await pageState('compact');
  await settled();
  const header = await page.locator('header:has([data-flower-header-anchor]):visible').boundingBox();
  assert.equal(header.height, 41);
  assert.deepEqual(server.flowerRequests.slice(requests), []);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await island.hover();
  await pageState('recent');
  assert.equal(await island.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.locator('html:not(.dark)').waitFor();
  await settled();
  await shoulders('light-recent');
  await island.locator('.flower-island-link').click();
  await pageState('list');
  await settled();
  await shoulders('light-list');
  await page.mouse.click(300, 18);
  await pageState('compact');
  await settled();
  await shoulders('light-compact');
  await writeFile(path.join(output, 'ribbon.json'), JSON.stringify({ compact, notice, recent, header, frames, additionalFlowerRequests: 0 }, null, 2));
} catch (error) {
  await page.screenshot({ path: path.join(output, 'failure.png') });
  console.error(await page.locator('.flower-island-trigger').allInnerTexts());
  throw error;
} finally {
  await browser.close();
  await server.close();
  await tls.cleanup();
}
