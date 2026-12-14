import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export function qualificationItemPositions(items) {
  const positions = new Map();
  const turnStarts = new Map();
  for (const [index, item] of items.entries()) {
    positions.set(item.id, index);
    if (item.turn_id && !turnStarts.has(item.turn_id)) turnStarts.set(item.turn_id, index);
  }
  return (kind, id) => kind === 'process' ? turnStarts.get(id) : positions.get(id);
}

// One content oracle shared by CPU and explicit long-thread qualification.
export async function verifyFlowerRendered({ page, visible, ui, output, threadID, bodySelector = '' }) {
  const require = createRequire(path.join(ui, 'package.json'));
  const hash = value => createHash('sha256').update(value).digest('hex');
  // Inspect after timing; compare every generated item with full parsing.
  const generatedTurn = visible.items.find(item => item.turn_id)?.turn_id;
  const locate = selector => page.locator('css:light=' + selector);
  const turnSelector = bodySelector + '.flower-turn-row[data-flower-turn-id=' + JSON.stringify(generatedTurn) + ']';
  const settleDisclosures = () => page.waitForFunction(selector => !document.querySelector(selector + ' :is([data-state="opening"], [data-state="closing"], [data-motion="opening"], [data-motion="closing"])'), turnSelector, { timeout: 15000 });
  // Follow-latest owns programmatic scrolling until a real reading gesture.
  // Enter reading mode before scrolling older controls into view.
  const viewport = locate(bodySelector ? '.flower-subagent-detail-transcript' : '.flower-chat-transcript').first();
  await viewport.hover();
  const initialTop = await viewport.evaluate(node => node.scrollTop);
  await page.mouse.wheel(0, -360);
  if (initialTop > 0) await page.waitForFunction(({ selector, top }) => document.querySelector(selector).scrollTop < top,
    { selector: bodySelector ? '.flower-subagent-detail-transcript' : '.flower-chat-transcript', top: initialTop }, { timeout: 15000 });
  const revealSection = async locator => {
    const section = locator.locator('xpath=ancestor::*[@data-flower-history-section][1]');
    if (await locator.evaluate(node => node.closest('[data-flower-history-section]')?.getAttribute('data-flower-history-mounted') === 'false')) {
      await section.scrollIntoViewIfNeeded();
      await page.waitForFunction(key => [...document.querySelectorAll('[data-flower-history-section]')]
        .some(node => node.getAttribute('data-flower-history-section') === key && node.getAttribute('data-flower-history-mounted') === 'true'),
      await section.getAttribute('data-flower-history-section'), { timeout: 15000 });
    }
    await locator.evaluate(node => node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }));
  };
  const summary = locate(turnSelector + ' .flower-turn-summary-button').first();
  if (await summary.count() && await summary.getAttribute('aria-expanded') === 'false') {
    await revealSection(summary);
    await summary.click();
    await settleDisclosures();
  }
  const { createMarkdownParser } = await import(pathToFileURL(path.join(ui, 'node_modules/@floegence/floe-webapp-core/dist/markdown.js')));
  const { JSDOM } = require('jsdom');
  const markdown = createMarkdownParser({ gfm: true, breaks: false, pedantic: false });
  const rendered = [];
  const positionOf = qualificationItemPositions(visible.items);
  const reading = viewport.locator('.flower-reading-timeline').first();
  const indexed = Boolean(await reading.count());
  const revealReadingItem = async item => {
    let list = reading;
    const position = positionOf('item', item.id);
    const row = reading.locator('[data-flower-reading-item=' + JSON.stringify(item.id) + ']').first();
    const deadline = Date.now() + 60000;
    while (!await row.count()) {
      if (Date.now() >= deadline) throw new Error(`Missing published reading item ${item.id}`);
      const direct = list.locator(':scope > [data-flower-reading-node]');
      const keys = await direct.evaluateAll(nodes => nodes.map(node => JSON.parse(node.dataset.flowerReadingNode)));
      const known = keys.map(([kind, id]) => ({kind, id, start: positionOf(kind, id)})).filter(key => key.start !== undefined);
      const turn = known.find(key => key.kind === 'process' && key.id === item.turn_id);
      const owner = turn ?? known.findLast(key => key.start <= position);
      if (owner?.kind === 'item' && owner.id === item.id) {
        await direct.evaluateAll((nodes, id) => nodes.find(node => JSON.parse(node.dataset.flowerReadingNode)[1] === id)?.scrollIntoView({ block: 'nearest', behavior: 'instant' }), item.id);
        await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
        continue;
      }
      if (turn || owner?.kind === 'sequence' && (owner.start === position || known.some(key => key.start > position) || !await list.locator(':scope > [data-flower-reading-boundary="after"]').count())) {
        const identity = JSON.stringify([owner.kind, owner.id]);
        const selector = await page.evaluate(value => `[data-flower-reading-node="${CSS.escape(value)}"]`, identity);
        const group = list.locator(':scope > ' + selector);
        await group.evaluateAll(nodes => { if (nodes[0]?.getAttribute('aria-hidden') === 'true') nodes[0].scrollIntoView({block: 'nearest', behavior: 'instant'}); });
        const toggle = group.locator(':scope > .flower-reading-fold button[data-flower-disclosure-trigger]');
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        const controls = await toggle.getAttribute('aria-controls');
        if (!controls) throw new Error(`Missing reading controls for ${identity}`);
        list = group.locator(':scope > [id=' + JSON.stringify(controls) + '][data-motion="open"] > :is(.flower-reading-process-body, .flower-reading-sequence-content)');
        await list.waitFor({ state: 'attached', timeout: 15000 });
        continue;
      }
      const direction = !known.length || position < known[0].start ? 'before' : 'after';
      const edge = list.locator(':scope > [data-flower-reading-boundary=' + JSON.stringify(direction) + ']');
      await edge.evaluateAll(nodes => nodes[0]?.scrollIntoView({block: 'center', behavior: 'instant'}));
      await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
    }
    await revealSection(row);
    return row;
  };
  const revealWindowItem = async item => {
    // A turn can contain several independently folded process groups. Open
    // the control for this row rather than repeatedly opening the first one.
    const wrapper = locate(bodySelector + '[data-flower-row-message-id=' + JSON.stringify(item.id) + ']').first();
    // Window membership is bounded. Inspect older generated rows through
    // the product's history controls after timing, then scroll to admit
    // lazy body hydration before opening the thinking/message content.
    const navigation = locate(bodySelector ? '.flower-subagent-detail-window .flower-history-navigation' : '.flower-transcript-stack .flower-history-navigation');
    const latest = navigation.getByRole('button', { name: 'Back to latest', exact: true });
    const revealLoadedItem = async () => {
      if (await wrapper.count()) return true;
      const buttons = locate(turnSelector + ' .flower-tool-sequence-toggle[aria-expanded="false"]');
      const groups = await buttons.evaluateAll(nodes => nodes.map(node => [node.dataset.flowerFirstMessage, node.dataset.flowerLastMessage, node.getAttribute('aria-controls')]));
      const index = positionOf('item', item.id);
      const owner = groups.find(([first, last]) => positionOf('item', first) <= index && index <= positionOf('item', last));
      if (!owner) return false;
      const button = locate(turnSelector + ' .flower-tool-sequence-toggle[aria-controls=' + JSON.stringify(owner[2]) + ']');
      await revealSection(button);
      await button.click();
      await settleDisclosures();
      return (await wrapper.count()) > 0;
    };
    if (!await revealLoadedItem() && await latest.count()) { await latest.click(); await page.waitForTimeout(100); }
    for (let moves = 0; !await revealLoadedItem() && moves < 100; moves++) {
      const older = navigation.getByRole('button', { name: 'Earlier messages', exact: true });
      if (!await older.count()) break;
      await older.click();
      await page.waitForTimeout(100);
    }
    await wrapper.waitFor({ state: 'attached', timeout: 15000 });
    await revealSection(wrapper);
    const closedViewport = await wrapper.evaluate(node => node.querySelector(':scope > .flower-turn-row-viewport[inert]')?.id);
    if (closedViewport) {
      const disclosure = locate(bodySelector + '.flower-turn-summary-button[aria-expanded="false"][aria-controls~=' + JSON.stringify(closedViewport) + ']').first();
      await disclosure.click();
      await settleDisclosures();
    }
    await wrapper.locator(':scope > .flower-turn-row-viewport[data-state="open"]').waitFor({ state: 'attached', timeout: 15000 });
    // A borrowed row retains its original slot and the owning sequence key.
    // Reveal only that item's parent through the real control. Opening every
    // group first needlessly animates hundreds of unrelated disclosures.
    const sequenceKeys = await wrapper.locator('[data-flower-sequence-owner]')
      .evaluateAll(nodes => [...new Set(nodes.map(node => node.getAttribute('data-flower-sequence-owner')).filter(Boolean))]);
    for (const key of sequenceKeys) {
      const sequence = locate(turnSelector + ' [data-flower-sequence-owner=' + JSON.stringify(key)
        + '] .flower-tool-sequence-toggle').first();
      if (await sequence.count() && await sequence.getAttribute('aria-expanded') === 'false') {
        await revealSection(sequence);
        await sequence.click();
        await settleDisclosures();
      }
    }
    return locate(bodySelector + (item.kind === 'thinking'
      ? '[data-flower-thinking-id=' + JSON.stringify(`${item.id}:block:0`) + ']'
      : '[data-flower-message-id=' + JSON.stringify(item.id) + ']')).first();
  };
  for (const item of visible.items.filter(item => item.kind === 'assistant' || item.kind === 'thinking')) {
    if (item.kind === 'thinking' && indexed) {
      const address = new URL('/fixture', page.url());
      address.search = new URLSearchParams({ op: 'history_item', id: threadID });
      const response = await fetch(address, { method: 'POST', body: JSON.stringify({ item_id: item.id }), redirect: 'error', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`Historical reasoning ${item.id}: HTTP ${response.status}`);
      const history = await response.json();
      const exposed = await viewport.evaluate((node, id) => Boolean(node.querySelector(`[data-flower-reading-item="${CSS.escape(id)}"], [data-flower-message-id="${CSS.escape(id)}"], [data-flower-thinking-id], .flower-thinking-toggle`)), item.id);
      rendered.push(qualificationPrivateItem(item, history, exposed));
      continue;
    }
    const row = await (indexed ? revealReadingItem(item) : revealWindowItem(item));
    try { await row.waitFor({ state: 'attached', timeout: 15000 }); } catch (error) {
      await page.content().then(html => writeFile(output + '.dom.html', html)).catch(() => {});
      await page.screenshot({ path: output + '.png' }).catch(() => {});
      throw error;
    }
    const sequenceIDs = await row.evaluate(node => [...node.querySelectorAll('.flower-tool-sequence-viewport[hidden]'), node.closest('.flower-tool-sequence-viewport[hidden]')]
      .filter(Boolean).map(viewport => viewport.closest('.flower-tool-sequence-body[id]')?.id).filter(Boolean));
    for (const sequenceID of sequenceIDs) {
      const sequence = locate(bodySelector + '.flower-tool-sequence-toggle[aria-controls~=' + JSON.stringify(sequenceID) + ']').first();
      if (await sequence.count() && await sequence.getAttribute('aria-expanded') === 'false') await sequence.click();
    }
    await row.waitFor({ timeout: 15000 });
    const toggle = row.locator('.flower-thinking-toggle');
    if (await toggle.count() && await toggle.getAttribute('aria-expanded') === 'false') {
      await revealSection(toggle);
      const input = await toggle.evaluateHandle(button => {
        const events = [];
        for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, event => {
          events.push({ type, trusted: event.isTrusted, intended: event.composedPath().includes(button), connected: button.isConnected,
            row: event.target.closest?.('[data-flower-row-message-id]')?.dataset.flowerRowMessageId });
        }, { capture: true, once: true });
        return events;
      });
      try {
        await toggle.click();
        if (await toggle.getAttribute('aria-expanded') !== 'true') throw new Error(`Thinking disclosure did not open: ${item.id}; input=${JSON.stringify(await input.jsonValue())}`);
      } finally { await input.dispose(); }
    }
    const contentSelector = item.kind === 'thinking' ? '.flower-message-plain-text' : '.flower-chat-md-block';
    if (indexed && item.kind === 'assistant') {
      const deadline = Date.now() + 60000;
      while (!await row.locator(contentSelector).count()) {
        if (Date.now() >= deadline) throw new Error(`Unformatted published prose ${item.id}`);
        const format = row.locator('.flower-reading-text-range > button.flower-history-body-control');
        if (await format.count()) await format.click();
        else await row.evaluate(node => (node.querySelector('[data-flower-prose-boundary]') ?? node).scrollIntoView({block:'nearest', behavior:'instant'}));
        await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
      }
    }
    await row.locator(contentSelector).first().waitFor({ state: 'attached', timeout: 15000 });
    const { actual, actualCode } = await row.locator(contentSelector).evaluateAll(nodes => ({
      actual: nodes.map(node => {
        const clone = node.cloneNode(true);
        clone.querySelectorAll('.flower-chat-md-code-copy, .flower-chat-md-code-header, .flower-answer-actions').forEach(node => node.remove());
        return clone.textContent;
      }).join(''),
      actualCode: nodes.flatMap(node => Array.from(node.querySelectorAll('pre > code'), code => code.textContent)),
    }));
    let expected = item.text ?? '';
    if (item.kind !== 'thinking') {
      const dom = new JSDOM(String(markdown.parse(expected)));
      expected = dom.window.document.body.textContent ?? '';
      dom.window.close();
    }
    const normalize = value => item.kind === 'thinking' ? value : value.replace(/\s+/gu, ' ').trim();
    const expectedCode = [];
    if (item.kind !== 'thinking') markdown.walkTokens(markdown.lexer(item.text ?? ''), token => { if (token.type === 'code') expectedCode.push(token.text); });
    rendered.push({ id: item.id, kind: item.kind, actual: hash(normalize(actual)), expected: hash(normalize(expected)), exact: normalize(actual) === normalize(expected) && JSON.stringify(actualCode) === JSON.stringify(expectedCode), codeBlocks: actualCode.length });
    if (rendered.length % 50 === 0) console.log('Verified generated content items: ' + rendered.length);
  }
  return rendered;
}

export function qualificationPrivateItem(item, history, exposed) {
  const digest = text => createHash('sha256').update(text).digest('hex');
  if (!item.id || !item.turn_id || !item.run_id || item.kind !== 'thinking' || typeof item.text !== 'string' || typeof history.text !== 'string') throw new Error('Missing reasoning text or identity');
  const exact = exposed === false && history.id === item.id && history.turn_id === item.turn_id && history.run_id === item.run_id
    && history.kind === item.kind && history.text === item.text;
  return { id: item.id, kind: item.kind, source: 'history_item', exposed, actual: digest(history.text), expected: digest(item.text), exact };
}
