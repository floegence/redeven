import assert from 'node:assert/strict';
import { distribution } from './flower_long_thread_contract.mjs';

export function assertClosedHistory(audit) {
  assert.ok(audit.turns >= 20, 'Fixed history traversal must cross twenty distinct collapsed turns');
  assert.ok(audit.rootPages > 0, 'Fixed history must cross a root page boundary');
  assertStableTraversal(audit);
}

export function assertStableTraversal(audit) {
  const complete = audit.openingComplete === true && audit.reachedStart === true;
  assert.ok(audit.frames > 1 && audit.turns > 1 && (complete || audit.rootPages > 0), 'Native traversal must cross distinct collapsed turns and exhaust or page the root');
  assert.equal(audit.expanded, 0, 'Historical process or sequence expanded without a user action');
  assert.equal(audit.children, 0, 'Hidden sibling page fetched');
  assert.equal(audit.details, 0, 'Unopened tool or message detail fetched');
  assert.equal(audit.flatReads, 0, 'Flat history read during sibling traversal');
  assert.ok(audit.pairedFrames > 0 && audit.maxSpacingDrift <= 1, 'Common on-screen reading anchors changed their relative distance');
  assert.ok(audit.maxInputDrift <= 1, 'Reading anchors moved beyond the native wheel input');
  assert.ok(audit.proseFrames > 0 || audit.outlineOnly && audit.headingFrames > 0, 'Traversal never held a visible text range across frames');
  assert.equal(audit.lostText, 0, 'Visible characters disappeared or changed without user action');
  assert.ok(audit.settledFrames > 0 && audit.maxSettledDrift <= 1, 'Settled reading anchor moved');
  assert.equal(audit.pages?.count, audit.rootPages);
  if (complete) assert.ok(audit.rootPages === 0 && audit.responseBytes === 0, 'A complete root page fetched extra history');
  else assert.ok(audit.pages.p95 <= 250 && audit.responseBytes > 0, 'Reading page transfer or latency budget failed');
}

export async function measureClosedHistory(page, openingComplete = false) {
  const viewport = page.locator('.flower-chat-transcript');
  const network = { rootPages: 0, children: 0, details: 0, flatReads: 0 };
  const transfers = new Map();
  const observe = request => {
    const url = new URL(request.url());
    if (url.pathname !== '/fixture') return;
    switch (url.searchParams.get('op')) {
      case 'reading_page': {
        const parent = request.postDataJSON()?.parent;
        if (parent?.kind === '' && parent.id === '') {
          network.rootPages++;
          transfers.set(request, request.response().then(async response => {
            assert.ok(response?.ok());
            await response.finished();
            const timing = request.timing();
            return { ms: timing.responseEnd, bytes: (await request.sizes()).responseBodySize };
          }).catch(error => ({ error: error.message })));
        }
        else network.children++;
        break;
      }
      case 'reading_details': case 'activity_value': case 'activity_structure': case 'activity_field': network.details++; break;
      case 'history': case 'history_item': case 'history_page': network.flatReads++; break;
    }
  };
  page.on('request', observe);
  try {
    await viewport.evaluate(element => {
      const disclosures = '.flower-turn-summary-button[aria-expanded="true"],.flower-tool-sequence-toggle[aria-expanded="true"]';
      const audit = window.flowerClosedTraversal = { frames: 0, turns: new Set(), expanded: 0, pairedFrames: 0, proseFrames: 0, lostText: 0, lostSamples: [], maxSpacingDrift: 0, maxInputDrift: 0, inputSample: null, remainingInput: 0, settledFrames: 0, maxSettledDrift: 0, sampleIdle: false, stopped: false };
      audit.headingFrames = 0;
      audit.outlineOnly = true;
      let previous = new Map(), text = [], wasIdle = false, lastScroll = element.scrollTop;
      let frameInput = 0, latestInput = 0;
      audit.receivedInput = 0;
      const wheel = event => {
        if (!event.isTrusted || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || event.deltaY >= 0) return;
        latestInput = -event.deltaY;
        frameInput += latestInput;
        audit.receivedInput += latestInput;
      };
      element.addEventListener('wheel', wheel, { capture: true, passive: true });
      const sample = () => {
        if (audit.stopped) { element.removeEventListener('wheel', wheel, true); return; }
        const available = audit.remainingInput + frameInput;
        const bounds = element.getBoundingClientRect();
        const current = new Map();
        for (const title of element.querySelectorAll('[data-flower-turn-header]')) {
          const rect = title.getBoundingClientRect();
          if (!rect.height || rect.bottom <= bounds.top || rect.top >= bounds.bottom || !title.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          const id = title.dataset.flowerTurnHeader;
          if (id && title.querySelector('button[aria-expanded="false"]')) audit.turns.add(id);
          if (id) current.set(title, rect.top - bounds.top);
        }
        if (element.querySelector(disclosures)) audit.expanded++;
        const deltas = [], anchors = [];
        const scrollDelta = element.scrollTop - lastScroll;
        let visibleText = false;
        let visibleHeading = false;
        for (const anchor of text) {
          const rect = anchor.range.getBoundingClientRect();
          if (!anchor.node.isConnected || !rect.height || anchor.range.toString() !== anchor.value) {
            const expected = anchor.top + available;
            if (anchor.top > 0 && expected < bounds.height - anchor.height) {
              audit.lostText++;
              if (audit.lostSamples.length < 12) {
                const row = element.querySelector(`[data-flower-reading-node="${CSS.escape(anchor.key)}"]`);
                const box = row?.getBoundingClientRect();
                audit.lostSamples.push({ frame: audit.frames, key: anchor.key, connected: anchor.node.isConnected, rowReplaced: row !== anchor.row,
                  rowBefore: anchor.rowTop, rowAfter: box ? box.top - bounds.top : null, priorHeight: anchor.rowHeight, height: box?.height,
                  viewport: bounds.height, scrollDelta, before: anchor.top, expected, sameValue: anchor.range.toString() === anchor.value, rangeHeight: rect.height });
              }
            }
          } else {
            if (rect.bottom > bounds.top && rect.top < bounds.bottom) {
              if (anchor.heading) visibleHeading = true; else visibleText = true;
            }
            deltas.push(rect.top - bounds.top - anchor.top);
            const row = anchor.row.getBoundingClientRect();
            anchors.push({ key: anchor.key, before: anchor.top, after: rect.top - bounds.top, rowBefore: anchor.rowTop, rowAfter: row.top - bounds.top, priorHeight: anchor.rowHeight, height: row.height });
          }
        }
        if (visibleText) audit.proseFrames++;
        if (visibleHeading) audit.headingFrames++;
        text = [];
        if (element.querySelector('.flower-chat-md-content')) audit.outlineOnly = false;
        for (const title of current.keys()) {
          const label = title.querySelector('.flower-turn-header-details');
          const walker = label && document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
          const node = walker?.nextNode();
          if (!node?.length) continue;
          const range = document.createRange();
          range.setStart(node, 0); range.setEnd(node, 1);
          const rect = range.getBoundingClientRect();
          if (!rect.width || rect.bottom <= bounds.top || rect.top >= bounds.bottom) continue;
          const row = title.closest('[data-flower-reading-node]');
          text.push({ range, node, value: range.toString(), top: rect.top - bounds.top, height: rect.height, key: row.dataset.flowerReadingNode, row, rowTop: row.getBoundingClientRect().top - bounds.top, rowHeight: row.offsetHeight, heading: true });
        }
        for (const vertical of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const horizontal of [0.27, 0.47, 0.65]) {
          const x = bounds.left + bounds.width * horizontal, y = bounds.top + bounds.height * vertical;
          const caret = document.caretPositionFromPoint(x, y);
          const node = caret?.offsetNode;
          if (node?.nodeType !== Node.TEXT_NODE || !node.parentElement?.closest('.flower-chat-md-content') || !element.contains(node) || !node.length) continue;
          const offset = Math.min(caret.offset, node.length - 1), range = document.createRange();
          range.setStart(node, offset); range.setEnd(node, offset + 1);
          const rect = range.getBoundingClientRect(), value = range.toString();
          if (!value.trim() || !rect.width || rect.bottom <= bounds.top || rect.top >= bounds.bottom || !node.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          const row = node.parentElement.closest('[data-flower-reading-node]');
          const rowBox = row?.getBoundingClientRect();
          text.push({ range, node, value, top: rect.top - bounds.top, height: rect.height, key: row?.dataset.flowerReadingNode ?? '', row, rowTop: rowBox && rowBox.top - bounds.top, rowHeight: rowBox?.height });
        }
        for (const [title, top] of previous) {
          if (title.isConnected && title.getBoundingClientRect().height) deltas.push(title.getBoundingClientRect().top - bounds.top - top);
        }
        if (deltas.length) {
          const minimum = Math.min(...deltas), maximum = Math.max(...deltas);
          const excess = Math.max(-minimum, maximum - available);
          if (excess > audit.maxInputDrift) {
            audit.maxInputDrift = excess;
            audit.inputSample = { frame: audit.frames, available, frameInput, minimum, maximum, scrollDelta, scrollTop: element.scrollTop, height: element.scrollHeight, anchors: anchors.filter((value, index) => !anchors.slice(0, index).some(other => other.key === value.key)).slice(0, 8) };
          }
        }
        const consumed = deltas.length ? Math.max(0, ...deltas) : Math.max(0, -scrollDelta);
        audit.remainingInput = Math.min(latestInput, Math.max(0, available - consumed));
        frameInput = 0;
        if (deltas.length > 1) {
          audit.pairedFrames++;
          audit.maxSpacingDrift = Math.max(audit.maxSpacingDrift, Math.max(...deltas) - Math.min(...deltas));
        }
        if (wasIdle && audit.sampleIdle && deltas.length) {
          audit.settledFrames++;
          audit.maxSettledDrift = Math.max(audit.maxSettledDrift, ...deltas.map(Math.abs));
        }
        previous = current; wasIdle = audit.sampleIdle; lastScroll = element.scrollTop; audit.frames++;
        requestAnimationFrame(sample);
      };
      sample();
    });
    const box = await viewport.boundingBox();
    assert.ok(box?.height > 0);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let step = 0; step < 360; step++) {
      const pixels = 300;
      await page.mouse.wheel(0, -pixels);
      await page.waitForFunction(distance => window.flowerClosedTraversal.receivedInput === distance, (step + 1) * pixels);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      if ((openingComplete || network.rootPages) && await viewport.evaluate((element, complete) => (!complete && window.flowerClosedTraversal.turns.size >= 20) || element.scrollTop <= 1 && !element.querySelector('[data-flower-reading-boundary="before"]'), openingComplete)) break;
    }
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.flowerClosedTraversal.sampleIdle = true; window.flowerClosedTraversal.remainingInput = 0; });
    await page.waitForTimeout(500);
    const pages = await Promise.all(transfers.values());
    for (const page of pages) assert.ok(!page.error && page.bytes > 0 && page.ms >= 0, 'Incomplete reading page');
    return { ...network, openingComplete, pages: distribution(pages.map(page => page.ms)), responseBytes: pages.reduce((sum, page) => sum + page.bytes, 0), reachedStart: await viewport.evaluate(element => element.scrollTop <= 1 && !element.querySelector('[data-flower-reading-boundary="before"]')), ...await page.evaluate(() => {
      const { turns, frames, expanded, pairedFrames, proseFrames, lostText, lostSamples, maxSpacingDrift, maxInputDrift, inputSample, settledFrames, maxSettledDrift } = window.flowerClosedTraversal;
      return { turns: turns.size, frames, expanded, pairedFrames, proseFrames, headingFrames: window.flowerClosedTraversal.headingFrames, outlineOnly: window.flowerClosedTraversal.outlineOnly, lostText, lostSamples, maxSpacingDrift, maxInputDrift, inputSample, settledFrames, maxSettledDrift };
    }) };
  } finally {
    page.off('request', observe);
    await page.evaluate(() => { if (window.flowerClosedTraversal) window.flowerClosedTraversal.stopped = true; });
  }
}
