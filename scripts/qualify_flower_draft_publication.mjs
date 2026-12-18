import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const { chromium } = createRequire(new URL('../internal/envapp/ui_src/package.json', import.meta.url))('playwright');
const { url, thread, parts } = JSON.parse(readFileSync(0, 'utf8'));
const browser = process.env.REDEVEN_LOCAL_CHROMIUM_WS ? await chromium.connectOverCDP(process.env.REDEVEN_LOCAL_CHROMIUM_WS)
  : await chromium.launch({ chromiumSandbox: true });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const reads = [], errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('response', response => {
    if (new URL(response.url()).searchParams.get('op') === 'history_body') {
      reads.push({ ...response.request().postDataJSON(), status: response.status() });
    }
  });
  await page.goto(`${url}/?cpu=1&thread=${thread}`, { waitUntil: 'domcontentloaded' });
  await page.locator(`main[data-flower-selected-thread-id="${thread}"][data-flower-selected-thread-loading="false"]`).waitFor();
  await page.evaluate(() => {
    window.failedBodyReads = 0;
    const failures = '.flower-history-navigation[role="alert"],.flower-history-body-control[aria-busy="false"]';
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(failures) || node.querySelector(failures))) window.failedBodyReads++;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  const sent = await page.request.post(`${url}/_redeven_proxy/api/ai/threads/${thread}/turns`, {
    data: { client_request_id: 'draft-publication', input: { text: 'Generate the draft.' } },
  });
  assert.equal(sent.status(), 202, await sent.text());
  const { data: receipt } = await sent.json();
  const paragraphs = page.locator('[data-flower-message-id] p');
  let source;
  let committed;
  let bytes = 0;
  for (const part of parts) {
    bytes += Buffer.byteLength(part);
    const text = part.trim();
    const paragraph = paragraphs.filter({ hasText: text });
    await paragraph.waitFor();
    assert.equal(await paragraph.innerText(), text);
    const draft = reads.filter(read => read.run_id === receipt.run_id && read.status === 200).at(-1);
    assert.equal(draft?.through_bytes, bytes, 'each provider increment must be readable before publication');
    source ??= draft.item_id;
    assert.equal(draft.item_id, source);
    if (part === parts.at(-1)) {
      committed = page.waitForResponse(response => {
        if (new URL(response.url()).searchParams.get('op') !== 'history_body') return false;
        const request = response.request().postDataJSON();
        return request.item_id === source && !request.run_id && request.reading?.parent?.kind === '' && response.ok();
      });
      await page.evaluate(({ source, parts }) => {
        const row = `[data-flower-message-id="${CSS.escape(source)}"]`;
        const body = `[data-flower-reading-item="${CSS.escape(source)}"] [data-flower-passage-text]`;
        const visible = element => element.checkVisibility() && element.getBoundingClientRect().height > 0;
        const text = parts.join('');
        const markdown = element => [...element.querySelectorAll('p')].filter(visible).map(node => node.innerText).join('\n\n');
        window.publishedMarkdown = () => [...document.querySelectorAll(`[data-flower-reading-item] ${row}`)].some(element => markdown(element) === text);
        window.publicationFrames = [];
        function sample() {
          const count = [...document.querySelectorAll(row)].filter(element => markdown(element) === text).length
            + [...document.querySelectorAll(body)].filter(element => visible(element) && element.innerText === text).length;
          window.publicationFrames.push(count);
          window.publicationFrame = requestAnimationFrame(sample);
        }
        sample();
      }, { source, parts });
      await page.route(url => url.searchParams.get('op') === 'history_body', async route => {
        if (route.request().postDataJSON().reading) await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await route.continue();
      });
    }
    assert.equal((await page.request.post(`${url}/advance`)).status(), 204);
  }
  const published = await (await committed).json();
  assert.equal(published.item_id, source);
  assert.equal(published.offset_bytes, 0);
  assert.equal(published.text, parts.join(''));
  await page.waitForFunction(() => window.publishedMarkdown());
  const frames = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    cancelAnimationFrame(window.publicationFrame);
    return window.publicationFrames;
  });
  assert.ok(frames.length > 1 && frames.every(count => count === 1), `visible answer copies per frame: ${frames}`);
  const history = await page.request.post(`${url}/fixture?op=history&id=${thread}`, { data: { reading_tail: true } });
  assert.equal(history.status(), 200);
  const { current } = await history.json();
  assert.equal(current.run_id, receipt.run_id);
  assert.equal(current.last_outcome, 'completed');
  // Exercise the real HTTP and Floret transition even if the browser skipped
  // the intermediate process page in this run.
  const final = current.window.reading_page.nodes.find(node => node.key.id === source);
  assert.ok(final?.item?.final && final.revision > 1);
  const stale = await page.request.post(url + '/fixture?op=history_body&id=' + thread, { data: {
    item_id: source, field: 'content', source_id: source, through_bytes: bytes, offset_bytes: 0,
    reading: { parent: { kind: 'process', id: final.turn_id }, generation: current.window.reading_page.generation, revision: final.revision - 1 },
  } });
  assert.equal(stale.status(), 200, await stale.text());
  const handoff = await stale.json();
  assert.equal(handoff.source_changed, true);
  assert.equal(handoff.reading_leaf, current.window.reading_page.leaf_id);
  assert.equal(handoff.item_id, source);
  assert.equal(handoff.text, '');
  assert.equal(handoff.bytes, 0);
  assert.ok(reads.every(read => read.status === 200), JSON.stringify(reads));
  assert.equal(await page.evaluate(() => window.failedBodyReads), 0);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ visibleBytes: bytes, liveReads: reads.filter(read => read.run_id).length, committedReads: reads.filter(read => read.reading).length, publicationFrames: frames.length, retiredRevision: final.revision - 1, finalRevision: final.revision, failedReads: 0 }));
} finally {
  await browser.close();
}
