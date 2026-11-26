import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { json } from 'node:stream/consumers';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import decisions from '../../../flower_ui/src/testdata/decisionCurrentViews.json' with { type: 'json' };
import { createBuiltDistServer, createBuiltDistTLS, trustBuiltDistWebTransport } from './checkPackagedRenderer.mjs';

const output = process.env.REDEVEN_ISLAND_CAPTURE_DIR;
assert.ok(output, 'Set REDEVEN_ISLAND_CAPTURE_DIR to a fresh report directory');
await mkdir(output, { recursive: true });
const revision = Date.UTC(2026, 10, 22, 12);
const titles = ['整理本周会议纪要', '核对桌面版发布清单', '复查终端断线重连', '归档设计评审记录', '更新英文版本说明', '分析构建用时', '检查同步状态', '汇总待办事项'];
const threads = Array.from({ length: 16 }, (_, index) => ({
  thread_id: `ribbon-${index}`, title: titles[index] ?? `Conversation ${index}`,
  title_status: 'ready', title_generation: 1, model_id: 'fixture/fixture-model', working_dir: '/workspace', permission_type: 'approval_required',
  run_status: 'running', active_run_id: `run-${index}`, run_progress: { run_id: `run-${index}`, turn_id: `turn-${index}`, phase: 'preparing' },
  created_at_unix_ms: revision - 100, updated_at_unix_ms: revision, last_message_at_unix_ms: revision,
  read_status: { is_unread: index < 7, snapshot: { activity_revision: revision }, read_state: { last_seen_activity_revision: index < 7 ? revision - 100 : revision } },
}));
const tls = await createBuiltDistTLS();
let publish;
let disconnect;
let subscriptions = 0;
let automaticBaseline = false;
let accessRevoked = false;
let listed = [];
let rejectUpload = false;
let submitted;
let submittedCurrent;
const server = await createBuiltDistServer({ accessReady: true, renewPeerOnConnect: true, tls, handleRequest: async (request, response, url) => {
  const reply = (data, headers = {}) => {
    response.writeHead(200, { 'content-type': 'application/json', ...headers });
    response.end(JSON.stringify(data));
    return true;
  };
  if (url.pathname.endsWith('/storage-generation')) return reply({ storage_generation: 'b'.repeat(32) });
  if (url.pathname.endsWith('/ai/turns') && request.method === 'POST') {
    submitted = await json(request);
    const runID = `run_${'8'.repeat(24)}`, turnID = `turn_${'7'.repeat(24)}`;
    const thread = { ...threads[0], thread_id: `th_${'6'.repeat(24)}`, title: submitted.input.text, active_run_id: runID, run_progress: { run_id: runID, turn_id: turnID, phase: 'waiting_response' }, updated_at_unix_ms: revision + 700 };
    const started = new Date(Date.now() - 5000).toISOString();
    submittedCurrent = { activity: 'active', items: [{ id: `user:${submitted.create.client_request_id}`, turn_id: turnID, run_id: runID, ordinal: 1, kind: 'user', text: submitted.input.text, created_at: started }],
      turns: [{ turn_id: turnID, run_id: runID, started_at: started, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, final_item_ids: [], final_boundary_complete: false }] };
    listed = [thread, ...listed];
    return reply({ client_request_id: submitted.create.client_request_id, thread_id: thread.thread_id, turn_id: turnID, run_id: runID, kind: 'start' });
  }
  if (url.pathname.endsWith('/attachments/capabilities')) return reply({ model_id: url.searchParams.get('model_id'), enabled: true, revision: 'ribbon', max_count: 4, max_item_bytes: 4096, max_turn_bytes: 16384, media_types: [{ media_type: 'text/markdown', mode: 'tool_read' }] });
  if (url.pathname.endsWith('/upload-staging-scopes') && request.method === 'POST') {
    const { target_id } = await json(request);
    return reply({ target_id, staging_scope_id: 'ribbon-scope', expires_at_unix_ms: Date.now() + 60000 }, { 'Upload-Staging-Capability': 'ribbon-fixture' });
  }
  if (url.pathname.endsWith('/uploads') && request.method === 'POST') {
    if (rejectUpload) { response.writeHead(503); response.end(); return true; }
    const form = await new Response(Readable.toWeb(request), { headers: { 'Content-Type': request.headers['content-type'] } }).formData();
    const file = form.get('file');
    const digest = createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex');
    return reply({ attachment_id: `upl_${digest}`, display_name: file.name, detected_media_type: file.type, size_bytes: file.size, content_sha256: digest, logical_locator: `attachment://v1/upl_${digest}/${encodeURIComponent(file.name)}` });
  }
  if (url.pathname === '/_redeven_proxy/api/ai/threads') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ threads: listed }));
    return true;
  }
  const detail = /^\/_redeven_proxy\/api\/ai\/threads\/(ribbon-\d+|th_[a-f0-9]{24})(?:\/history)?$/u.exec(url.pathname);
  if (detail) {
    const thread = listed.find(row => row.thread_id === detail[1]);
    assert.ok(thread);
    response.writeHead(200, { 'content-type': 'application/json' });
    const current = thread.run_status === 'waiting_user' ? decisions.ask_rich : thread.thread_id.startsWith('th_') ? submittedCurrent : { activity: thread.active_run_id ? 'active' : 'idle', items: [], interactions: [] };
    response.end(JSON.stringify({ thread, current: { ...current, thread_id: thread.thread_id, view_version: 1, turn_id: thread.run_progress?.turn_id ?? current.turn_id, run_id: thread.active_run_id, run_progress: thread.run_progress } }));
    return true;
  }
  if (url.pathname !== '/_redeven_proxy/api/ai/flower/stream') return false;
  if (accessRevoked) { response.writeHead(403); response.end(); return true; }
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  let sequence = 0;
  const observerID = `ribbon-${subscriptions + 1}`;
  publish = envelope => {
    const wire = Buffer.from(JSON.stringify({ schema_version: 3, observer_id: observerID, ...envelope }));
    response.write(`data: ${JSON.stringify({ envelope_id: `ribbon-${++sequence}`, fragment_index: 0, fragment_count: 1, total_bytes: wire.length, data_base64: wire.toString('base64') })}\n\n`);
  };
  subscriptions++;
  disconnect = () => response.end();
  const empty = automaticBaseline && !listed.length;
  publish({ kind: 'ready', baseline_complete: empty, ...(empty ? { viewer_baseline_complete: true } : {}) });
  if (automaticBaseline && listed.length) {
    publish({ kind: 'summary.batch', baseline_complete: true, summaries: listed.map(row => ({ ...row, read_status: undefined })) });
    for (const [index, row] of listed.entries()) publish({ kind: 'viewer.read_state', thread_id: row.thread_id, read_status: row.read_status, ...(index === listed.length - 1 ? { viewer_baseline_complete: true } : {}) });
  }
  return true;
} });
const browser = await chromium.launch({ args: [`--ignore-certificate-errors-spki-list=${tls.certificateSPKIHash}`] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'zh-CN', colorScheme: 'dark' });
const assetRequests = [];
page.on('request', request => {
  const pathname = new URL(request.url()).pathname;
  if (pathname.startsWith('/_redeven_proxy/env/assets/') && /\.(?:js|css)$/u.test(pathname)) assetRequests.push(pathname);
});
try {
  await trustBuiltDistWebTransport(page, tls);
  await page.addInitScript(() => {
    globalThis.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
    globalThis.localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
    const paints = globalThis.islandStartupPaints = [];
    const record = () => {
      const island = globalThis.document.querySelector('#redeven-activity-flower-companion');
      const skinElement = island?.querySelector('.flower-island-shell');
      if (skinElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
        const skin = skinElement.getBoundingClientRect();
        const text = island.querySelector('.flower-island-trigger')?.innerText.replace(/\s+/gu, ' ').trim();
        const state = [island.querySelector('[data-island-page]')?.dataset.islandPage, text, skin.width, skin.height];
        if (JSON.stringify(state) !== JSON.stringify(paints.at(-1))) paints.push(state);
      }
      if (!globalThis.islandStartupDone) globalThis.requestAnimationFrame(record);
    };
    globalThis.requestAnimationFrame(record);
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
    const box = await island.boundingBox();
    await page.screenshot({ path: path.join(output, `${state}.png`), clip: { x: 360, y: 0, width: 560, height: Math.ceil(box.y + box.height + 16) } });
    return box;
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
  const history = Array.from({ length: 27 }, (_, index) => ({ ...threads[index % threads.length], thread_id: `ribbon-${index}`,
    ...(index === 26 ? {} : index === 0 || index === 1 ? { run_status: index === 0 ? 'waiting_user' : 'waiting_approval', run_progress: undefined }
      : { run_status: 'success', run_progress: undefined, active_run_id: undefined }),
    read_status: { is_unread: index < 5, snapshot: { activity_revision: revision }, read_state: { last_seen_activity_revision: index < 5 ? revision - 1 : revision } },
  }));
  const paintGap = () => page.evaluate(() => new Promise(resolve => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)))));
  const waitForSubscriptionAfter = async previous => {
    const deadline = Date.now() + 10000;
    while (subscriptions === previous && Date.now() < deadline) await page.waitForTimeout(50);
    assert.equal(subscriptions, previous + 1);
  };
  const deliver = async rows => {
    listed = rows;
    for (let start = 0; start < rows.length; start += 25) {
      const slice = rows.slice(start, start + 25);
      const last = start + slice.length === rows.length;
      publish({ kind: 'summary.batch', baseline_complete: last, summaries: slice.map(row => ({ ...row, read_status: undefined })) });
      await paintGap();
      for (const [index, row] of slice.entries()) {
        publish({ kind: 'viewer.read_state', thread_id: row.thread_id, read_status: row.read_status, ...(last && index === slice.length - 1 ? { viewer_baseline_complete: true } : {}) });
        if (index === 0 || index === 12) await paintGap();
      }
    }
  };
  await pageState('compact');
  const trigger = island.locator('.flower-island-trigger');
  const vitals = island.locator('.flower-island-vitals');
  assert.ok(await trigger.isEnabled());
  await vitals.getByText('64 kB/s', { exact: true }).waitFor({ timeout: 8000 });
  const earlyReadings = (await trigger.innerText()).replace(/\s+/gu, ' ').trim();
  assert.match(earlyReadings, /^CPU\s*12%\s*64 kB\/s\s*2.5 MB\/s$/u);
  assert.equal(await trigger.getAttribute('aria-describedby'), 'flower-island-readings');
  assert.match(await island.locator('#flower-island-readings').innerText(), /12%.*64 kB\/s.*2.5 MB\/s/u);
  await waitForSubscriptionAfter(0);
  await paintGap();
  await deliver(history);
  await summary.locator('[data-count="unread"]').getByText('3', { exact: true }).waitFor();
  assert.equal(await trigger.getAttribute('aria-describedby'), null);
  await paintGap();
  const first = await page.evaluate(() => globalThis.islandStartupPaints);
  assert.deepEqual(first.map(state => state.slice(0, 2)), [['compact', ''], ['compact', earlyReadings], ['compact', '1 进行中 2 待交互 3 未读']], JSON.stringify(first));
  assert.match(await trigger.getAttribute('aria-label'), /待交互/u);
  const mixedBox = await capture('compact');
  assert.equal(await trigger.evaluate(el => el.scrollWidth > el.clientWidth), false);
  const originalSubscription = subscriptions;
  disconnect();
  await waitForSubscriptionAfter(originalSubscription);
  await deliver(history.map((row, index) => ({ ...row, ...(index === 0 ? {} : { run_status: 'success', active_run_id: undefined, run_progress: undefined }),
    read_status: { ...row.read_status, is_unread: false, read_state: { last_seen_activity_revision: revision } } })));
  await summary.getByText('待交互', { exact: true }).waitFor();
  await page.waitForFunction(() => !globalThis.document.querySelector('.flower-island-trigger')?.innerText.includes('进行中'));
  await paintGap();
  const startupPaints = await page.evaluate(() => { globalThis.islandStartupDone = true; return globalThis.islandStartupPaints; });
  assert.deepEqual(startupPaints.map(state => state.slice(0, 2)), [...first.map(state => state.slice(0, 2)), ['compact', '1 待交互']]);
  assert.deepEqual(await island.boundingBox(), mixedBox);
  assert.ok(startupPaints.every(state => state[2] === first[0][2] && state[3] === first[0][3]));
  accessRevoked = true;
  disconnect();
  await vitals.waitFor();
  assert.equal(await island.locator('.flower-island-count').count(), 0, 'Flower access loss clears private counts while monitor access remains valid');
  accessRevoked = false;
  listed = [];
  const beforeReload = subscriptions;
  await page.reload();
  await vitals.getByText('64 kB/s', { exact: true }).waitFor();
  await waitForSubscriptionAfter(beforeReload);
  await paintGap();
  automaticBaseline = true;
  publish({ kind: 'summary.batch', summaries: [], baseline_complete: true, viewer_baseline_complete: true });
  await paintGap();
  const idlePaints = await page.evaluate(() => { globalThis.islandStartupDone = true; return globalThis.islandStartupPaints; });
  await writeFile(path.join(output, 'startup-paints.json'), JSON.stringify({ historyAndReconnect: startupPaints, empty: idlePaints }, null, 2));
  assert.equal(idlePaints.length, 2);
  assert.equal(idlePaints[0][1], '');
  assert.match(idlePaints[1][1], /CPU\s*12%/u);
  assert.ok(idlePaints.every(state => state[0] === 'compact' && state[2] === first[0][2] && state[3] === first[0][3]));
  assert.match(await vitals.innerText(), /CPU\s*12%\s*64 kB\/s\s*2.5 MB\/s/);
  assert.equal(await vitals.evaluate(el => [...el.children].filter(child => child.scrollWidth > child.clientWidth + 1).length), 0);
  await settled();
  await page.screenshot({ path: path.join(output, 'device.png'), clip: { x: 360, y: 0, width: 560, height: 80 } });
  await shoulders('dark-idle');
  const idleBox = await island.boundingBox();
  listed = threads;
  publish({ kind: 'summary.batch', summaries: [...threads].reverse() });
  for (const thread of threads) publish({ kind: 'viewer.read_state', thread_id: thread.thread_id, read_status: thread.read_status });
  await summary.locator('[data-count="running"]').getByText('16', { exact: true }).waitFor();
  await settled();
  assert.equal(await summary.locator('[data-count="unread"]').count(), 0);
  assert.doesNotMatch(await trigger.getAttribute('aria-label'), /未读/u);
  assert.deepEqual(await island.boundingBox(), idleBox, 'Receiving initial activity and read receipts must preserve the compact footprint');
  assert.ok(await page.locator('html.dark[lang="zh-CN"]').count());
  const requests = server.flowerRequests.length;
  const startupAssets = assetRequests.length;
  const completed = { ...threads[0], active_run_id: undefined, run_status: 'success', run_progress: undefined, updated_at_unix_ms: revision + 100 };
  listed = [completed, ...threads.slice(1)];
  publish({ kind: 'summary.batch', summaries: [completed] });
  const notice = await capture('notice');
  assert.ok(notice.height <= 40);
  const compact = await capture('compact');
  assert.equal(compact.height, 26);
  assert.match(await summary.innerText(), /15\s*进行中\s*1\s*未读/);
  await island.hover();
  await page.mouse.move(12, 150);
  await page.waitForTimeout(450);
  await pageState('compact');
  const sampling = island.evaluate(async element => {
    const skin = element.querySelector('.flower-island-shell');
    const start = performance.now(), frames = [];
    while (performance.now() - start < 1050) {
      await new Promise(globalThis.requestAnimationFrame);
      const rect = skin.getBoundingClientRect();
      frames.push({ time: performance.now() - start, width: rect.width, top: rect.top, height: rect.height });
    }
    return frames;
  });
  await island.hover();
  const recent = await capture('recent');
  const frames = await sampling;
  assert.ok(recent.height > 36 + 4 * 26 && recent.height < 36 + 5 * 26);
  assert.ok(frames.filter(frame => frame.width > compact.width + 1 && frame.width < recent.width - 1).length >= 4);
  assert.ok(frames.every(frame => Math.abs(frame.top - compact.y) < 0.1));
  const list = island.locator('.flower-island-list');
  assert.deepEqual(await list.locator('[data-tone]').evaluateAll(nodes => nodes.map(node => node.dataset.tone)), Array(15).fill('running'));
  const previewRows = list.locator('[data-island-thread]');
  const fifth = await previewRows.nth(4).boundingBox(), viewport = await list.boundingBox();
  assert.ok(fifth.y < viewport.y + viewport.height && fifth.y + fifth.height > viewport.y + viewport.height);
  const spine = island.locator('.flower-island-spine'), beforeWheel = await spine.boundingBox();
  await list.hover();
  await page.mouse.wheel(0, 900);
  await page.waitForFunction(() => {
    const list = globalThis.document.querySelector('[data-island-page="recent"] .flower-island-list');
    return list?.scrollTop > 0 && list.lastElementChild.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom;
  });
  assert.deepEqual(await spine.boundingBox(), beforeWheel);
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
  const firstThread = list.locator('[data-island-thread]').first();
  assert.equal(await firstThread.getAttribute('data-island-thread'), completed.thread_id, 'The latest completion must be first regardless of baseline arrival order');
  const previouslyRunning = threads[15];
  const latestRevision = revision + 200;
  const justFinished = { ...previouslyRunning, run_status: 'success', active_run_id: undefined, run_progress: undefined, updated_at_unix_ms: latestRevision,
    read_status: { is_unread: false, snapshot: { activity_revision: latestRevision }, read_state: { last_seen_activity_revision: latestRevision } } };
  listed = listed.map(thread => thread.thread_id === justFinished.thread_id ? justFinished : thread);
  publish({ kind: 'summary.batch', summaries: [{ ...justFinished, read_status: undefined }] });
  publish({ kind: 'viewer.read_state', thread_id: justFinished.thread_id, read_status: justFinished.read_status });
  const finishedRow = list.locator(`[data-island-thread="${justFinished.thread_id}"]`);
  await finishedRow.locator('[data-tone="success"]').waitFor();
  await finishedRow.locator('.flower-island-unread').waitFor({ state: 'hidden' });
  assert.equal(await firstThread.getAttribute('data-island-thread'), justFinished.thread_id, 'An already-read completion must move to the top of the open All list');
  assert.ok(await finishedRow.evaluate(row => {
    const viewport = row.parentElement.getBoundingClientRect(), bounds = row.getBoundingClientRect();
    return bounds.top >= viewport.top && bounds.bottom <= viewport.bottom;
  }), 'The newest row must remain visible while viewing the top of the list');
  const listGlyphs = await island.locator('.flower-island-spine [data-island-glyph]').evaluateAll(nodes => nodes.map(svg => ({ kind: svg.dataset.islandGlyph, color: globalThis.getComputedStyle(svg).color })));
  assert.deepEqual(listGlyphs.map(glyph => glyph.kind), ['threads', 'resume', 'compose']);
  assert.equal(new Set(listGlyphs.map(glyph => glyph.color)).size, 3, 'Conversation navigation, resume and compose must not share an accent');
  const overviewAssets = assetRequests.slice(startupAssets);
  await writeFile(path.join(output, 'overview-requests.json'), JSON.stringify({ startupAssets, overviewAssets }, null, 2));
  assert.deepEqual(overviewAssets, [], 'The island notice, preview and list must not fetch additional scripts or styles');
  const examples = ['success', 'running', 'waiting_user', 'waiting_approval', 'failed', 'canceled', 'idle'];
  listed = listed.map((thread, index) => index >= 2 && index < examples.length ? { ...thread, run_status: examples[index], run_progress: undefined, active_run_id: ['waiting_user', 'waiting_approval'].includes(examples[index]) ? thread.active_run_id : undefined, updated_at_unix_ms: revision + 100 - index } : thread);
  publish({ kind: 'summary.batch', summaries: listed.slice(2, examples.length) });
  await list.locator('[data-tone="idle"]').waitFor();
  await page.mouse.move(12, 150);
  await settled();
  const listBox = await island.boundingBox();
  const rowLayout = await list.locator('[data-island-thread]').evaluateAll(nodes => nodes.map(node => {
    const state = node.querySelector('.flower-island-state');
    const label = globalThis.document.createRange();
    label.selectNodeContents(state.lastChild);
    return { status: state.textContent, ink: globalThis.getComputedStyle(state).color, iconX: state.firstElementChild.getBoundingClientRect().x, labelX: label.getBoundingClientRect().x, arrowX: node.querySelector('.flower-island-forward').getBoundingClientRect().x };
  }));
  await page.screenshot({ path: path.join(output, 'conversations.png'), clip: { x: listBox.x - 38, y: 0, width: listBox.width + 76, height: listBox.height + 22 } });
  const active = island.locator('.flower-island-filters').getByRole('button', { name: '进行中' });
  await island.getByRole('button', { name: '未读', exact: true }).click();
  assert.deepEqual(await list.locator('[data-island-thread]').evaluateAll(nodes => nodes.map(node => node.dataset.islandThread)), ['ribbon-0', 'ribbon-4', 'ribbon-5', 'ribbon-6']);
  assert.equal(await list.locator('.flower-island-unread').count(), 4);
  await island.getByRole('button', { name: '待交互', exact: true }).click();
  assert.deepEqual((await list.locator('.flower-island-state').evaluateAll(nodes => nodes.map(node => node.dataset.tone))).sort(), ['waiting_approval', 'waiting_user']);
  assert.equal(await list.locator('.flower-island-unread').count(), 0);
  await active.click();
  assert.deepEqual(await list.locator('.flower-island-state').evaluateAll(nodes => [...new Set(nodes.map(node => node.dataset.tone))]), ['running']);
  assert.equal(await list.locator('.flower-island-unread').count(), 0);
  const origin = list.locator('[data-island-thread]').last();
  await origin.scrollIntoViewIfNeeded();
  const scroll = await list.evaluate(el => el.scrollTop);
  assert.ok(scroll > 0);
  await origin.click();
  await pageState('chat');
  await island.locator('[data-island-back]').click();
  await pageState('list');
  assert.equal(await active.getAttribute('aria-pressed'), 'true');
  assert.equal(await list.evaluate(el => el.scrollTop), scroll);
  assert.ok(await origin.evaluate(el => globalThis.document.activeElement === el));
  await island.locator('.flower-island-filters').getByRole('button', { name: '全部' }).click();
  await list.locator('[data-island-thread="ribbon-2"]').click();
  const decision = island.locator('.flower-composer[data-flower-bottom-mode="input_request"]');
  await decision.getByText('Release channel', { exact: true }).waitFor();
  await decision.getByText('Stable', { exact: true }).click();
  await page.addScriptTag({ path: fileURLToPath(import.meta.resolve('axe-core/axe.min.js')) });
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    await page.locator(theme === 'light' ? 'html:not(.dark)' : 'html.dark').waitFor();
    await settled();
    assert.equal(await island.locator('.flower-island-shell').evaluate(el => globalThis.getComputedStyle(el).backgroundColor), 'rgb(18, 20, 22)');
    const result = await decision.evaluate(async el => {
      const audit = await globalThis.axe.run(el, { runOnly: ['color-contrast'] });
      return { tested: audit.passes.flatMap(rule => rule.nodes).length, violations: audit.violations.flatMap(rule => rule.nodes.map(node => node.failureSummary)) };
    });
    await island.screenshot({ path: path.join(output, `${theme}-decision.png`) });
    assert.ok(result.tested > 0, 'Decision card text must be audited');
    assert.deepEqual(result.violations, [], `${theme} workspace: decision text must meet WCAG AA: ${result.violations.join('; ')}`);
    const stop = PNG.sync.read(await decision.locator('.flower-composer-stop').screenshot());
    const luminanceAt = fraction => {
      const index = 4 * (Math.floor(stop.height / 2) * stop.width + Math.floor(stop.width * fraction));
      const channels = Array.from(stop.data.subarray(index, index + 3), value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
      return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
    };
    assert.ok((luminanceAt(.5) + .05) / (luminanceAt(.2) + .05) >= 3, `${theme} workspace: stop icon must clear 3:1 against its button`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('html:not(.dark)').waitFor();
  await island.locator('[data-island-back]').click();
  await island.getByRole('button', { name: '新建对话', exact: true }).click();
  await pageState('chat');
  await island.locator('textarea:visible').fill('整理一下这份会议纪要。');
  const addFiles = names => island.locator('input[type=file]').setInputFiles(names.map(name => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(name) })));
  await addFiles(['notes.md', 'agenda.md']);
  const badge = island.locator('.flower-attachment-item').filter({ hasText: 'notes.md' });
  await page.waitForFunction(() => ['staged_ready', 'validation_error', 'upload_error'].includes(globalThis.document.querySelector('.flower-attachment-item')?.dataset.attachmentStatus));
  assert.equal(await badge.getAttribute('data-attachment-status'), 'staged_ready', `${await badge.innerText()}: ${server.flowerRequests.slice(-16)}`);
  await island.locator('[data-attachment-status="staged_ready"]').nth(1).waitFor();
  const shortRow = await island.locator('.flower-composer-reference-chip, .flower-attachment-item').evaluateAll(nodes => nodes.map(el => Math.round(el.getBoundingClientRect().top + el.clientHeight / 2)));
  assert.ok(shortRow.length === 3 && Math.max(...shortRow) - Math.min(...shortRow) <= 2, `short badges must share one row: ${shortRow}`);
  await page.mouse.move(12, 150);
  await settled();
  const captureChat = async theme => {
    await settled();
    const box = await island.boundingBox();
    await page.screenshot({ path: path.join(output, `${theme}-chat.png`), clip: { x: Math.floor(box.x - 50), y: 0, width: Math.ceil(box.width + 100), height: Math.ceil(box.height + 28) } });
  };
  const corner = el => parseFloat(globalThis.getComputedStyle(el).borderBottomLeftRadius);
  assert.ok(await badge.evaluate(corner) >= 16);
  assert.ok(await island.locator('.flower-island-shell').evaluate(corner) >= 26);
  const glyphs = await island.locator('.flower-island-actions [data-island-action], .flower-attachment-file-icon, .flower-composer-reference-chip-preview').evaluateAll(nodes => nodes.map(node => {
    const svg = node.querySelector('[data-island-glyph]');
    const paints = [...svg.querySelectorAll('path, circle, rect, line')].flatMap(shape => {
      const style = globalThis.getComputedStyle(shape);
      return [style.fill, style.stroke].filter(paint => paint !== 'none' && paint !== 'rgba(0, 0, 0, 0)');
    });
    return { kind: svg.dataset.islandGlyph, paintCount: new Set(paints).size, background: globalThis.getComputedStyle(node).backgroundColor };
  }));
  for (const kind of ['compose', 'settings', 'quote', 'file']) assert.ok(glyphs.some(glyph => glyph.kind === kind), kind);
  for (const glyph of glyphs) {
    assert.ok(glyph.paintCount >= 2, `${glyph.kind}: color belongs to the drawing`);
    assert.equal(glyph.background, 'rgba(0, 0, 0, 0)', `${glyph.kind}: no enclosing tile`);
  }
  await captureChat('light');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.locator('html.dark').waitFor();
  await captureChat('dark');
  rejectUpload = true;
  await addFiles(['research-and-development-project-review-follow-up-actions.md']);
  const failed = island.locator('[data-attachment-status="upload_error"]');
  await failed.waitFor();
  await settled();
  assert.ok(await failed.evaluate(el => {
    const error = el.querySelector('.flower-attachment-error'), text = globalThis.document.createRange();
    text.selectNodeContents(error);
    const rect = text.getBoundingClientRect(), pill = el.getBoundingClientRect();
    return rect.top >= pill.top + 2 && rect.bottom <= pill.bottom - 2 && rect.right < pill.right && error.parentElement.scrollWidth <= error.parentElement.clientWidth + 1;
  }));
  assert.ok((await failed.boundingBox()).y > (await badge.boundingBox()).y + 16);
  await captureChat('wrapped-error');
  const actionMetrics = await island.locator('[data-attachment-status="upload_error"] .flower-attachment-icon-button, .flower-composer-reference-chip-remove').evaluateAll(buttons => buttons.map(button => {
    const svg = button.querySelector('svg'), box = svg.getBBox(), transform = svg.getScreenCTM();
    return { width: svg.clientWidth, inkWidth: box.width * transform.a, inkHeight: box.height * transform.d, stroke: Number(globalThis.getComputedStyle(svg).strokeWidth.replace('px', '')) * transform.a, hit: button.clientWidth };
  }));
  await writeFile(path.join(output, 'optics.json'), JSON.stringify({ rowLayout, actionMetrics }, null, 2));
  const spread = numbers => Math.max(...numbers) - Math.min(...numbers);
  assert.ok(spread(rowLayout.map(row => row.iconX)) < 1 && spread(rowLayout.map(row => row.labelX)) < 1 && spread(rowLayout.map(row => row.arrowX)) < 1, 'read and unread rows must share icon, label and arrow columns');
  assert.equal(new Set(rowLayout.map(row => row.ink)).size, new Set(rowLayout.map(row => row.status)).size, 'each visible status has its own color');
  assert.equal(new Set(rowLayout.map(row => row.status)).size, examples.length);
  assert.ok(actionMetrics.length === 3 && actionMetrics.every(action => action.hit >= 26) && spread(actionMetrics.map(action => action.width)) < 1 && spread(actionMetrics.map(action => action.inkWidth)) <= 1.5 && spread(actionMetrics.map(action => action.inkHeight)) <= 1.5 && spread(actionMetrics.map(action => action.stroke)) < .35, `attachment actions must share optical size and weight: ${JSON.stringify(actionMetrics)}`);
  rejectUpload = false;
  await failed.locator('.flower-attachment-icon-button:not(.flower-attachment-remove)').click();
  await island.locator('[data-attachment-status="staged_ready"]').nth(2).waitFor();
  await badge.locator('.flower-attachment-remove').click();
  await badge.waitFor({ state: 'hidden' });
  await island.locator('.flower-composer-submit').click();
  await page.waitForFunction(() => !globalThis.document.querySelector('[data-compact-draft]'));
  assert.equal(submitted?.input?.text, '整理一下这份会议纪要。');
  await island.locator('.flower-message-bubble-user').getByText(submitted.input.text, { exact: true }).first().waitFor();
  await island.locator('.flower-turn-summary:visible').first().waitFor();
  await island.locator('.flower-model-status-text:visible').waitFor();
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.locator(theme === 'light' ? 'html:not(.dark)' : 'html.dark').waitFor();
    await captureChat(`${theme}-conversation`);
    const report = await island.locator('.flower-island-chat').evaluate(async node => {
      const audit = await globalThis.axe.run(node, { runOnly: ['color-contrast'] });
      return { passed: audit.passes.flatMap(rule => rule.nodes.map(item => item.target)), violations: audit.violations.flatMap(rule => rule.nodes.map(item => item.failureSummary)) };
    });
    await writeFile(path.join(output, `${theme}-conversation-contrast.json`), JSON.stringify(report, null, 2));
    assert.ok(report.passed.length > 0);
    assert.deepEqual(report.violations, [], `${theme} active island conversation: ${report.violations.join('; ')}`);
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.locator('html:not(.dark)').waitFor();
  await page.mouse.click(300, 18);
  await pageState('compact');
  await settled();
  await shoulders('light-compact');
  const flowerEntry = page.locator('[data-floe-shell-slot="activity-bar"] button[aria-label="Flower"]');
  await flowerEntry.click();
  const fullPageProduct = page.locator('[data-activity-flower-full-page-host] #redeven-activity-flower-product');
  await fullPageProduct.waitFor();
  await pageState('compact');
  assert.deepEqual(await island.boundingBox(), compact);
  const originalDraft = 'Keep the original page visible';
  await fullPageProduct.locator('.flower-composer textarea').fill(originalDraft);
  await island.locator('.flower-island-trigger').click();
  await pageState('recent');
  await island.locator('.flower-island-link').click();
  await pageState('list');
  assert.equal(await fullPageProduct.count(), 1);
  const originalSubscriptions = subscriptions;
  const publishToPage = publish;
  for (const theme of ['light', 'dark', 'custom']) {
    await page.emulateMedia({ colorScheme: theme === 'dark' ? 'dark' : 'light' });
    await page.locator(theme === 'dark' ? 'html.dark' : 'html:not(.dark)').waitFor();
    if (theme === 'custom') await page.evaluate(() => globalThis.document.documentElement.style.setProperty('--redeven-surface-main', 'rgb(218, 234, 223)'));
    await settled();
    const readSamples = await fullPageProduct.evaluateHandle(root => {
      const selectors = ['.flower-component-thread-rail', '.flower-chat-shell', '.flower-chat-transcript', '.flower-composer textarea'];
      const nodes = selectors.map(selector => root.querySelector(selector));
      const read = () => nodes.map((node, index) => {
        const rect = node.getBoundingClientRect(), style = globalThis.getComputedStyle(node);
        return [root.querySelector(selectors[index]) === node && node.isConnected, rect.x, rect.y, rect.width, rect.height,
          node.scrollTop, node.scrollLeft, style.backgroundColor, style.color];
      });
      const baseline = read(), result = { baseline, changed: [], frames: 0, running: true };
      const sample = () => {
        if (!result.running) return;
        result.frames++;
        const actual = read();
        if (JSON.stringify(actual) !== JSON.stringify(baseline) && !result.changed.length) result.changed.push(actual);
        globalThis.requestAnimationFrame(sample);
      };
      sample(); return result;
    });
    await island.locator('[data-island-thread="ribbon-2"]').click();
    await pageState('chat');
    await decision.getByText('Release channel', { exact: true }).waitFor();
    assert.equal(await fullPageProduct.locator('.flower-composer textarea').inputValue(), originalDraft);
    assert.equal(await island.locator('[data-island-action="connections"], [data-island-action="computer-stage"], [data-island-action="subagents"], [aria-label="Restore viewer"]').count(), 0);
    assert.equal(await island.locator('.flower-island-shell').evaluate(el => globalThis.getComputedStyle(el).backgroundColor), 'rgb(18, 20, 22)');
    assert.equal(subscriptions, originalSubscriptions + 1);
    if (theme === 'light') {
      const row = listed.find(thread => thread.thread_id === 'ribbon-10');
      const updated = { ...row, title: 'Updated while the island is open', title_generation: row.title_generation + 1, updated_at_unix_ms: revision + 900 };
      publishToPage({ kind: 'summary.batch', summaries: [updated] });
      await fullPageProduct.locator('.flower-component-thread-rail').getByText(updated.title, { exact: true }).waitFor();
    }
    await settled();
    await page.screenshot({ path: path.join(output, `flower-page-open-thread-${theme}.png`) });
    await island.locator('[data-island-back]').click();
    await pageState('list');
    await settled();
    const samples = await readSamples.evaluate(result => { result.running = false; return result; });
    await readSamples.dispose();
    assert.ok(samples.frames >= 2);
    assert.deepEqual(samples.changed, [], `The live Flower page must keep its paint and layout: ${theme} ${JSON.stringify(samples)}`);
    if (theme === 'custom') assert.equal(samples.baseline[1][7], 'rgb(218, 234, 223)');
  }
  await page.evaluate(() => globalThis.document.documentElement.style.removeProperty('--redeven-surface-main'));
  await island.locator('[data-island-collapse]').click();
  await pageState('compact');
  await page.mouse.move(8, 140);
  await island.locator('.flower-island-trigger').focus();
  await page.keyboard.press('ArrowDown');
  await pageState('recent');
  await page.keyboard.press('Escape');
  await pageState('compact');
  await page.screenshot({ path: path.join(output, 'flower-page-island.png'), clip: { x: 0, y: 0, width: 1280, height: 112 } });
  await page.locator('[data-floe-shell-slot="activity-bar"] button[data-floe-bar-key="terminal"]').click();
  await summary.locator('.flower-island-count').first().waitFor();
  const bar = page.locator('[data-floe-shell-slot="top-bar"]:visible');
  const search = bar.getByRole('button', { name: '搜索命令...' });
  const downloads = bar.getByRole('button', { name: '下载', exact: true });
  const brand = bar.getByRole('button').filter({ has: page.getByRole('img', { name: 'Redeven' }) });
  const alignment = [];
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const mode of ['Activity', 'Workbench']) {
    const theme = mode === 'Activity' ? 'dark' : 'light';
    await page.emulateMedia({ colorScheme: theme });
    await brand.locator(`img[data-redeven-logo-theme="${theme}"]`).waitFor();
    const tab = bar.getByRole('tab', { name: mode, exact: true });
    if (mode === 'Workbench') {
      await tab.press('Enter');
      await page.locator('.workbench-surface:visible').waitFor();
    }
    for (const width of [1280, 640, 360]) {
      await page.mouse.move(8, 150);
      await page.setViewportSize({ width, height: 800 });
      await pageState('compact');
      await settled();
      const bounds = await island.boundingBox();
      const nav = await bar.getByRole('tablist').boundingBox();
      const button = await brand.boundingBox();
      const mark = PNG.sync.read(await brand.screenshot());
      const inkRows = [];
      for (let row = 0; row < mark.height; row++) {
        const start = row * mark.width * 4;
        if (mark.data.subarray(start, start + mark.width * 4).some((value, index) => index % 4 === 0 && Math.abs(value - mark.data[0]) > 80)) inkRows.push(row);
      }
      assert.ok(inkRows.length > 0, `${mode}, ${width}: the logo must be visible`);
      const markCenter = button.y + (inkRows[0] + inkRows.at(-1) + 1) / (2 * mark.height) * button.height;
      const tabCenter = nav.y + nav.height / 2;
      const buttonOffset = button.y + button.height / 2 - tabCenter;
      const markOffset = markCenter - tabCenter;
      alignment.push({ mode, theme, width, buttonOffset, markOffset });
      assert.ok(Math.abs(buttonOffset) <= 0.5 && Math.abs(markOffset) <= 0.5, `${mode}, ${width}: brand button ${buttonOffset}px, visible mark ${markOffset}px from tab center`);
      const leftTool = await search.boundingBox(), rightTool = await downloads.boundingBox();
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      assert.equal(await tab.getAttribute('data-floe-surface'), 'raised');
      assert.equal(await bar.getByRole('tab', { selected: false }).getAttribute('data-floe-surface'), 'flat');
      assert.equal(await tab.evaluate(node => globalThis.getComputedStyle(node).fontWeight), '500');
      assert.ok(Math.abs(bounds.x + bounds.width / 2 - width / 2) <= 1, `${mode}, ${width}: island must stay centered`);
      assert.ok(nav.x + nav.width < bounds.x && bounds.x + bounds.width < leftTool.x);
      const signal = await summary.boundingBox();
      assert.ok(signal.x >= bounds.x && signal.x + signal.width <= bounds.x + bounds.width, `${mode}, ${width}: summary must fit without clipping`);
      assert.match(await trigger.getAttribute('aria-label'), /进行中 \d+, 待交互 \d+, 未读 \d+/u);
      assert.ok(await summary.locator('.flower-island-count b').evaluateAll(nodes => nodes.every(node => {
        const rect = node.getBoundingClientRect(), trigger = node.closest('button').getBoundingClientRect();
        return rect.width > 0 && rect.left >= trigger.left && rect.right <= trigger.right;
      })), `${mode}, ${width}: all three counts must remain visible`);
      assert.deepEqual([leftTool.y, leftTool.width, leftTool.height], [rightTool.y, rightTool.width, rightTool.height]);
      assert.ok(leftTool.width >= 32 && rightTool.x + rightTool.width <= width);
      assert.equal(await tab.locator('span').isVisible(), width === 1280);
      await page.screenshot({ path: path.join(output, `header-${mode}-${width}.png`), clip: { x: 0, y: 0, width, height: 70 } });
    }
    await downloads.click();
    const panel = page.getByRole('dialog', { name: '下载', exact: true });
    await panel.click({ trial: true });
    await panel.click();
    assert.equal(await downloads.getAttribute('aria-expanded'), 'true');
    await page.mouse.click(340, 4);
    await panel.waitFor({ state: 'hidden' });
    await downloads.click();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    await search.press('Enter');
    const input = page.getByPlaceholder('搜索命令...');
    await input.fill('Flower');
    await page.keyboard.press('Escape');
    await input.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await writeFile(path.join(output, 'ribbon.json'), JSON.stringify({ compact, notice, recent, header, frames, additionalFlowerRequests: 0 }, null, 2));
  await writeFile(path.join(output, 'header-alignment.json'), JSON.stringify(alignment, null, 2));
} catch (error) {
  await page.screenshot({ path: path.join(output, 'failure.png') });
  console.error(await page.locator('.flower-island-trigger').allInnerTexts());
  throw error;
} finally {
  await browser.close();
  await server.close();
  await tls.cleanup();
}
