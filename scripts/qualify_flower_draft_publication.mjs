import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

async function streamToolAnswer(page, url) {
  for (const progress of ['Finished', 'Finished both', 'Finished both reads.']) {
    assert.equal((await page.request.post(url + '/advance')).status(), 204);
    await page.locator('[data-flower-message-id] p').filter({ hasText: progress }).waitFor();
    await page.evaluate(async () => { for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame); });
  }
}

async function qualifyAutomaticFold(page, url) {
  await streamToolAnswer(page, url);
  const samples = await page.evaluate(async () => {
    const viewport = document.querySelector('.flower-chat-transcript');
    const preview = viewport.querySelector('.flower-reading-process-viewport');
    const title = viewport.querySelector('.flower-turn-summary-button');
    const frames = [];
    const pulse = document.createElement('div');
    pulse.style.cssText = 'position:fixed;top:0;left:0;height:1px;width:1px;visibility:hidden';
    document.body.append(pulse);
    const sample = () => {
      const replies = [...viewport.querySelectorAll('[data-flower-message-id] p')].filter(row => row.textContent === 'Finished both reads.');
      const rect = replies[0]?.getBoundingClientRect();
      const bounds = viewport.getBoundingClientRect();
      frames.push({ bottom: rect?.bottom, header: title.getBoundingClientRect().top, preview: preview.offsetHeight,
        visible: replies.length === 1 && rect.height > 0 && rect.bottom <= bounds.bottom + 1 && rect.top >= bounds.top - 1
          && replies[0].checkVisibility({ opacityProperty: true, visibilityProperty: true }) && title.isConnected,
        settled: preview.hidden && Boolean(viewport.querySelector('.flower-answer-actions')) });
    };
    const observer = new ResizeObserver(sample);
    observer.observe(pulse);
    try {
      sample();
      const completed = fetch('/advance', { method: 'POST' });
      const deadline = performance.now() + 5000;
      while (performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        pulse.style.width = pulse.style.width === '1px' ? '2px' : '1px';
        if (frames.length >= 5 && frames.slice(-4).every(frame => frame.settled)) break;
      }
      if ((await completed).status !== 204) throw new Error('Failed to finish the tool reply');
      return frames;
    } finally {
      observer.disconnect();
      pulse.remove();
    }
  });
  const start = samples[0], end = samples.at(-1);
  const travel = end.header - start.header;
  assert.ok(start.preview > 0 && end.settled && !end.preview, JSON.stringify({ start, end }));
  assert.ok(samples.every((frame, index) => frame.visible && (!index || frame.header >= samples[index - 1].header - 1)), JSON.stringify(samples));
  assert.ok(Math.abs(travel - start.preview) <= 1, JSON.stringify({ start, end }));
  const drift = Math.max(...samples.map(frame => Math.abs(frame.bottom - start.bottom)));
  assert.ok(drift <= 1, JSON.stringify(samples));
  return { automaticFrames: samples.length, travel, drift };
}

async function qualifyFoldedTools(page, url, thread, files, automatic) {
  const sent = await page.request.post(url + '/_redeven_proxy/api/ai/threads/' + thread + '/turns', {
    data: { client_request_id: 'folded-tools', input: { text: 'Read both sample files.' } },
  });
  assert.equal(sent.status(), 202, await sent.text());
  const heading = page.locator('.flower-reading-process-viewport[data-motion="open"] .flower-turn-activity-preview');
  await heading.filter({ hasText: files[0] }).waitFor();
  await heading.locator('[data-floe-progress-shimmer]').waitFor({ state: 'detached' });
  const settled = page.waitForResponse(async response => {
    if (new URL(response.url()).searchParams.get('op') !== 'reading_page' || !response.ok()) return false;
    const { nodes } = await response.json();
    return nodes?.length === 3 && nodes[0].tool?.status === 'success' && nodes[1].item?.kind === 'assistant'
      && nodes[1].item.text === ' ' && nodes[2].tool?.status === 'success';
  });
  assert.equal((await page.request.post(url + '/advance')).status(), 204);
  await settled;
  const button = page.locator('.flower-turn-summary-button');
  await button.filter({ hasText: '2 tool calls' }).waitFor();
  await heading.filter({ hasText: files[1] }).waitFor();
  await heading.locator('[data-floe-progress-shimmer]').waitFor({ state: 'detached' });
  const frames = await page.evaluate(async () => {
    const samples = [];
    for (let index = 0; index < 30; index++) {
      await new Promise(requestAnimationFrame);
      const preview = document.querySelector('.flower-turn-activity-preview');
      const viewport = document.querySelector('.flower-chat-transcript');
      const visible = preview?.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      samples.push({ label: visible && preview.innerText, height: preview?.offsetHeight, space: parseFloat(getComputedStyle(viewport, '::after').height) || 0 });
    }
    return samples;
  });
  assert.ok(frames.every(frame => frame.label && frame.label.includes(files[1]) && frame.height > 0 && frame.height === frames[0].height && !frame.space), JSON.stringify(frames));
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  if (automatic) return qualifyAutomaticFold(page, url);
  await button.click();
  const members = page.locator('.flower-reading-process-viewport [data-flower-reading-node]');
  for (const file of files) await members.filter({ hasText: file }).last().waitFor();
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  const tool = page.locator('[data-flower-activity-item-id]').filter({ hasText: files[0] }).first();
  const reads = [];
  page.on('request', request => {
    const operation = new URL(request.url()).searchParams.get('op');
    if (operation === 'activity_structure' || operation === 'activity_value' || operation === 'activity_field') reads.push(operation);
  });
  await tool.locator('button.flower-activity-inline-button').click();
  const detail = tool.locator('.flower-activity-inline-details[data-state="open"]');
  await detail.filter({ hasText: 'sample-' + files[0] }).waitFor();
  await detail.evaluate(async panel => {
    await new Promise(requestAnimationFrame);
    const header = panel.closest('[data-flower-activity-item-id]').querySelector('button.flower-activity-inline-button');
    const viewport = panel.closest('.flower-chat-transcript');
    const title = header.getBoundingClientRect().top;
    const height = panel.getBoundingClientRect().height;
    const text = panel.innerText;
    window.detailFrames = [];
    const sample = () => {
      const bounds = viewport.getBoundingClientRect(), rect = panel.getBoundingClientRect();
      window.detailFrames.push({ retained: panel.isConnected && panel.dataset.state === 'open' && panel.innerText === text
        && panel.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && header.getAttribute('aria-expanded') === 'true'
        && rect.top < bounds.bottom && rect.bottom > bounds.top, focused: document.activeElement === header,
        drift: Math.max(Math.abs(header.getBoundingClientRect().top - title), Math.abs(rect.height - height)) });
      window.detailFrame = requestAnimationFrame(sample);
    };
    sample();
  });
  assert.ok(reads.includes('activity_structure') && reads.includes('activity_value'));
  const initialReads = reads.length;
  await streamToolAnswer(page, url);
  assert.equal((await page.request.post(url + '/advance')).status(), 204);
  await page.locator('[data-flower-reading-item] p').filter({ hasText: 'Finished both reads.' }).waitFor();
  await page.locator('.flower-answer-actions').last().waitFor({ state: 'attached' });
  const history = await page.request.post(url + '/fixture?op=history&id=' + thread, { data: { reading_tail: true } });
  assert.equal(history.status(), 200);
  assert.equal((await history.json()).current.last_outcome, 'completed');
  const samples = await page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
    cancelAnimationFrame(window.detailFrame);
    return window.detailFrames;
  });
  assert.equal(reads.length, initialReads, JSON.stringify(reads));
  const firstFailure = samples.find(sample => !sample.retained || !sample.focused || sample.drift > 1);
  assert.ok(samples.length >= 20 && !firstFailure, JSON.stringify([samples[0], firstFailure, samples.at(-1)]));
  return { foldedFrames: frames.length, height: frames[0].height, detailFrames: samples.length,
    drift: Math.max(...samples.map(sample => sample.drift)), reads: initialReads };
}

async function qualifyWaitingThread(page, url, thread, peer) {
  await page.evaluate(() => {
    window.questionMotion = 0;
    const sample = () => {
      if (document.querySelector('[data-flower-bottom-mode="input_request"][data-flower-composer-motion]')) window.questionMotion++;
      window.questionFrame = requestAnimationFrame(sample);
    };
    sample();
  });
  const sent = await page.request.post(url + '/_redeven_proxy/api/ai/threads/' + thread + '/turns', {
    data: { client_request_id: 'waiting-switch', input: { text: 'Previous paragraph.\n\n'.repeat(35) + 'Ask about the channel.' } },
  });
  assert.equal(sent.status(), 202, await sent.text());
  const choice = page.locator('.flower-input-request-choice').filter({ hasText: 'Green' });
  await choice.waitFor();
  await page.locator('[data-flower-composer-motion]').waitFor({ state: 'detached' });
  const liveFrames = await page.evaluate(() => {
    cancelAnimationFrame(window.questionFrame);
    return window.questionMotion;
  });
  assert.ok(liveFrames > 0, 'Live question did not animate');
  await choice.click();
  let switchFrames = 0, drift = 0;
  for (const id of [peer, thread, peer, thread]) {
    await page.evaluate(target => {
      window.destinationFrames = [];
      const sample = () => {
        const viewport = document.querySelector('.flower-chat-transcript');
        if (document.querySelector('main')?.dataset.flowerSelectedThreadId === target && viewport && !viewport.dataset.flowerTailPreparing) {
          const composer = document.querySelector('.flower-composer');
          const question = [...viewport.querySelectorAll('[data-flower-reading-item]')].find(row => row.textContent.includes('Ask about the channel.'));
          window.destinationFrames.push({ mode: composer.dataset.flowerBottomMode, moving: composer.hasAttribute('data-flower-composer-motion'),
            visible: composer.checkVisibility({ visibilityProperty: true }), question: question?.getBoundingClientRect().bottom,
            opacity: getComputedStyle(composer).opacity, top: composer.getBoundingClientRect().top,
            gap: viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight,
            selected: composer.querySelector('.flower-input-request-choice-selected')?.textContent });
        }
        if (window.destinationFrames.length < 24) requestAnimationFrame(sample);
      };
      sample();
    }, id);
    await page.locator('[data-thread-id=' + JSON.stringify(id) + '] .flower-thread-card-select-button').click();
    await page.waitForFunction(() => window.destinationFrames.length === 24);
    const frames = await page.evaluate(() => window.destinationFrames);
    switchFrames += frames.length;
    for (const frame of frames) {
      assert.equal(frame.mode, id === thread ? 'input_request' : 'chat');
      if (id === thread) {
        assert.match(frame.selected ?? '', /Green/);
        assert.ok(Number.isFinite(frame.question), 'Missing the waiting turn');
        drift = Math.max(drift, Math.abs(frame.question - frames[0].question));
      }
      assert.ok(frame.visible && !frame.moving && frame.opacity === '1', JSON.stringify(frame));
      drift = Math.max(drift, Math.abs(frame.gap), Math.abs(frame.top - frames[0].top));
    }
  }
  assert.ok(drift <= 1, 'Thread entry moved by ' + drift + 'px');
  return { liveFrames, switchFrames, drift };
}

export async function qualifyDraftPublication(page, { url, thread, peer, parts: segments, test }) {
  const intermediate = process.env.REDEVEN_DRAFT_PUBLICATION_SCHEDULE === 'intermediate';
  const parts = segments.slice(0, 2);
  const edits = segments.slice(2);
  page.setDefaultTimeout(10000);
  const reads = [], errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('response', response => {
    if (new URL(response.url()).searchParams.get('op') === 'history_body') {
      reads.push({ ...response.request().postDataJSON(), status: response.status() });
    }
  });
  await page.goto(`${url}/?cpu=1&edit-reads=1&thread=${thread}`, { waitUntil: 'domcontentloaded' });
  await page.locator(`main[data-flower-selected-thread-id="${thread}"][data-flower-selected-thread-loading="false"]`).waitFor();
  if (test === 'TestServerFlowerWaitingThreadInBrowser') {
    const metrics = await qualifyWaitingThread(page, url, thread, peer);
    assert.deepEqual(errors, []);
    return metrics;
  }
  const automatic = test === 'TestServerFlowerAutoFoldInBrowser';
  if (automatic || test === 'TestServerFlowerFoldedToolsInBrowser') {
    const metrics = await qualifyFoldedTools(page, url, thread, segments, automatic);
    assert.deepEqual(errors, []);
    return metrics;
  }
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
          window.publicationFrames.push({ count, heading: Boolean(document.querySelector('[data-flower-turn-header]')) });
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
  assert.ok(frames.length > 1 && frames.every(frame => frame.count === 1 && !frame.heading), JSON.stringify(frames));
  const history = await page.request.post(`${url}/fixture?op=history&id=${thread}`, { data: { reading_tail: true } });
  assert.equal(history.status(), 200);
  const { current, window: { reading_page: pageSnapshot } } = await history.json();
  assert.equal(current.run_id, receipt.run_id);
  assert.equal(current.last_outcome, 'completed');
  // Exercise the real HTTP and Floret transition even if the browser skipped
  // the intermediate process page in this run.
  const final = pageSnapshot.nodes.find(node => node.key.id === source);
  assert.ok(final?.item?.final && final.revision > 1);
  const stale = await page.request.post(url + '/fixture?op=history_body&id=' + thread, { data: {
    item_id: source, field: 'content', source_id: source, through_bytes: bytes, offset_bytes: 0,
    reading: { parent: { kind: 'process', id: final.turn_id }, generation: pageSnapshot.generation, revision: final.revision - 1 },
  } });
  assert.equal(stale.status(), 200, await stale.text());
  const handoff = await stale.json();
  assert.equal(handoff.source_changed, true);
  assert.equal(handoff.reading_leaf, pageSnapshot.leaf_id);
  assert.equal(handoff.item_id, source);
  assert.equal(handoff.text, '');
  assert.equal(handoff.bytes, 0);
  await page.setViewportSize({ width: 740, height: intermediate ? 555 : 420 });
  await page.locator('[data-flower-message-edit]').last().click();
  const editor = page.locator('[data-flower-message-editing]');
  await editor.locator('textarea').fill('Revise the answer.');
  const historyRequest = url => url.searchParams.get('op') === 'history';
  if (!intermediate) await page.route(historyRequest, route => route.fulfill({ status: 503, json: { error: 'History temporarily unavailable' } }), { times: 1 });
  const unavailable = !intermediate && page.waitForResponse(response => historyRequest(new URL(response.url())) && response.status() === 503);
  const recovered = page.waitForResponse(response => historyRequest(new URL(response.url())) && response.ok());
  const editing = page.waitForResponse(response => new URL(response.url()).searchParams.get('op') === 'message_edit' && response.request().method() === 'POST');
  await editor.locator('[data-flower-primary-action="send"]').click();
  const accepted = await editing;
  assert.ok(accepted.ok(), await accepted.text());
  await Promise.all([unavailable, recovered]);
  let edited = '';
  const boundaries = [];
  for (const part of edits) {
    edited += part;
    boundaries.push(Buffer.byteLength(edited));
    await page.waitForFunction(text => [...document.querySelectorAll('[data-flower-message-id]')]
      .some(row => [...row.querySelectorAll('p')].map(node => node.innerText).join('\n\n') === text), edited);
    if (boundaries.length < edits.length) assert.equal((await page.request.post(url + '/advance')).status(), 204);
  }
  assert.deepEqual(boundaries.slice(0, 2), [511, 512]);
  const editedDraft = reads.find(read => read.run_id && read.run_id !== receipt.run_id && read.through_bytes === boundaries.at(-1));
  assert.ok(editedDraft, 'the edited answer must cross from inline text to a live body read');
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.flower-chat-transcript');
    return viewport.scrollTop > 0 && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1;
  });
  let delayedReads = 0;
  let requestedProcess = false;
  await page.route(url => historyRequest(url) || url.searchParams.get('op') === 'reading_page', async route => {
    if (!intermediate || requestedProcess) {
      delayedReads++;
      await page.waitForFunction(() => window.editedFrames?.length >= 18);
    }
    if (route.request().postDataJSON()?.parent?.kind === 'process') requestedProcess = true;
    await route.continue();
  });
  await page.evaluate(text => {
    window.editedFrames = [];
    function sample() {
      const viewport = document.querySelector('.flower-chat-transcript');
      const bounds = viewport.getBoundingClientRect();
      const rows = [...viewport.querySelectorAll('[data-flower-message-id], [data-flower-passage-text]')]
        .filter(node => node.checkVisibility() && (node.matches('[data-flower-passage-text]') ? node.innerText
          : [...node.querySelectorAll('p')].map(child => child.innerText).join('\n\n')) === text);
      const rect = (rows[0]?.querySelector('p:last-of-type') ?? rows[0])?.getBoundingClientRect();
      window.editedFrames.push({ copies: rows.length, bottom: rect?.bottom, height: viewport.scrollHeight, top: viewport.scrollTop,
        answer: rows[0]?.getBoundingClientRect().top, question: viewport.querySelector('.flower-message-row-user')?.getBoundingClientRect().top,
        process: Boolean(rows[0]?.closest('.flower-reading-process-body')), heading: Boolean(viewport.querySelector('[data-flower-turn-header]')),
        visible: Boolean(rect?.height && rect.bottom > bounds.top && rect.top < bounds.bottom) });
      window.editedFrame = requestAnimationFrame(sample);
    }
    sample();
  }, edited);
  assert.equal((await page.request.post(url + '/advance')).status(), 204);
  await page.locator('[data-flower-reading-item] [data-flower-message-id] p').filter({ hasText: 'Edited conclusion.' }).waitFor();
  await page.locator('.flower-answer-actions').last().waitFor({ state: 'attached' });
  const samples = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    cancelAnimationFrame(window.editedFrame);
    return window.editedFrames;
  });
  assert.ok(delayedReads > 0, 'expected an authoritative page read for the edited reply');
  assert.ok(samples.length >= 18 && samples.every(frame => frame.copies === 1 && frame.visible), JSON.stringify(samples));
  const processFrames = samples.filter(frame => frame.process).length;
  if (intermediate) assert.ok(processFrames > 0, 'The edited reply never passed through the process page');
  assert.ok(samples.every(frame => !frame.heading), JSON.stringify(samples));
  const drift = Math.max(...['question', 'answer', 'bottom'].map(key => {
    const values = samples.map(frame => frame[key]);
    return Math.max(...values) - Math.min(...values);
  }));
  assert.ok(drift <= 1, JSON.stringify(samples));
  const contraction = samples[0].height - Math.min(...samples.map(frame => frame.height));
  assert.ok(contraction <= 1, JSON.stringify(samples));
  assert.ok(samples.every(frame => frame.top >= samples[0].top - 1), JSON.stringify(samples));
  const editedHistory = await page.request.post(url + '/fixture?op=history&id=' + thread, { data: { reading_tail: true } });
  assert.equal(editedHistory.status(), 200);
  const { current: latest, window: { reading_page: editedPage } } = await editedHistory.json();
  assert.equal(latest.last_outcome, 'completed');
  assert.equal(latest.run_id, editedDraft.run_id);
  assert.ok(editedPage.nodes.some(node => node.item?.final && node.key.id === editedDraft.item_id));
  assert.equal(await paragraphs.filter({ hasText: 'Second boundary.' }).count(), 0);
  assert.ok(reads.every(read => read.status === 200), JSON.stringify(reads));
  assert.equal(await page.evaluate(() => window.failedBodyReads), 0);
  assert.deepEqual(errors, []);
  return { visibleBytes: bytes, liveReads: reads.filter(read => read.run_id).length, committedReads: reads.filter(read => read.reading).length,
    publicationFrames: frames.length, retiredRevision: final.revision - 1, finalRevision: final.revision, failedReads: 0,
    boundaries, delayedReads, editedFrames: samples.length, processFrames, drift, contraction };
}

if (import.meta.main) {
  const fixture = JSON.parse(readFileSync(0, 'utf8'));
  const ui = new URL('../internal/envapp/ui_src/', import.meta.url);
  if (process.env.REDEVEN_DRAFT_PUBLICATION_RUNNER === 'vitest') {
    execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.publication.config.ts', '--reporter=verbose'], {
      cwd: ui, stdio: 'inherit', env: { ...process.env, REDEVEN_DRAFT_FIXTURE: JSON.stringify(fixture) },
    });
  } else {
    const { chromium } = createRequire(new URL('package.json', ui))('playwright');
    const browser = process.env.REDEVEN_LOCAL_CHROMIUM_WS ? await chromium.connectOverCDP(process.env.REDEVEN_LOCAL_CHROMIUM_WS)
      : await chromium.launch({ chromiumSandbox: true });
    try {
      console.log(JSON.stringify(await qualifyDraftPublication(await browser.newPage(), fixture)));
    } finally {
      await browser.close();
    }
  }
}
