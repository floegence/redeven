import assert from 'node:assert/strict';
import { measureFlowerSelection } from './flower_thread_switch_collector.mjs';

function rowSelector(key) {
  return `[data-flower-reading-node=${JSON.stringify(JSON.stringify([key.kind, key.id]))}]`;
}

async function toggle(button, expanded, content) {
  await button.scrollIntoViewIfNeeded();
  await button.evaluate(element => {
    element.addEventListener('click', event => {
      if (event.isTrusted) window.flowerDisclosureStart = { time: performance.now(), top: element.getBoundingClientRect().top };
    }, { once: true, capture: true });
  });
  await button.click();
  if (content) await content.waitFor({ state: 'visible' });
  return button.evaluate(async (element, opened) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (element.getAttribute('aria-expanded') !== String(opened) || !window.flowerDisclosureStart) throw new Error('Disclosure did not follow the trusted click');
    const { time, top } = window.flowerDisclosureStart;
    delete window.flowerDisclosureStart;
    return { ms: performance.now() - time, drift: Math.abs(top - element.getBoundingClientRect().top) };
  }, expanded);
}

export async function inspectFlowerDisclosures(browser, url, thread, evidence) {
  const clients = [];
  async function openClient() {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    clients.push(page);
    const requests = [];
    page.on('request', request => {
      const target = new URL(request.url());
      if (target.pathname !== '/fixture') return;
      const op = target.searchParams.get('op');
      if (!['reading_page', 'activity_structure', 'activity_field', 'activity_value'].includes(op)) return;
      const body = request.postDataJSON();
      requests.push({ op, thread: target.searchParams.get('id'), parent: body.parent, item: body.item_id, reading: body.reading, path: body.path });
    });
    await page.goto(`${url}/?cpu=1&thread=`);
    const root = page.waitForResponse(response => new URL(response.url()).searchParams.get('op') === 'history'
      && new URL(response.url()).searchParams.get('id') === thread && response.request().postDataJSON()?.reading_tail === true && response.ok());
    const [, response] = await Promise.all([measureFlowerSelection(page, thread, 'canonical-tail'), root]);
    const opening = await response.json();
    const current = opening.current;
    const interrupted = ['cancelled', 'interrupted', 'failed'].includes(current?.last_outcome) && opening.window.turn_content?.has_final_text === false;
    assert.ok(requests.every(request => request.op === 'reading_page' && (!request.parent.kind || interrupted && request.parent.kind === 'process' && request.parent.id === current.turn_id)));
    return { page, requests, openingRequests: requests.length, nodes: opening.window.reading_page.nodes, interruptedTurn: interrupted && current.turn_id };
  }
  try {
    const reader = await openClient(), other = await openClient();
    if (reader.interruptedTurn) {
      const selector = `[data-flower-turn-header=${JSON.stringify(reader.interruptedTurn)}] .flower-turn-summary-button`;
      assert.equal(other.interruptedTurn, reader.interruptedTurn);
      const button = reader.page.locator(selector);
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      await button.click();
      assert.equal(await button.getAttribute('aria-expanded'), 'false');
      assert.equal(await other.page.locator(selector).getAttribute('aria-expanded'), 'true');
      const setup = reader.requests.slice(reader.openingRequests);
      assert.ok(setup.every(request => request.op === 'reading_page' && request.thread === thread && (request.parent.kind === '' || request.parent.kind === 'process' && request.parent.id === reader.interruptedTurn)), JSON.stringify(setup));
      evidence.interruptedCollapseRequests = setup;
      reader.openingRequests = reader.requests.length;
    }
    const candidates = reader.nodes.filter(node => node.key.kind === 'process' && node.tool_count > 1
      && node.turn_id !== other.interruptedTurn && other.nodes.some(item => item.key.kind === 'process' && item.key.id === node.key.id)).sort((left, right) => right.tool_count - left.tool_count);
    assert.ok(candidates.length, 'Both clients must own the same closed process');
    const openPage = async (key, button) => {
      const response = reader.page.waitForResponse(response => {
        if (new URL(response.url()).searchParams.get('op') !== 'reading_page' || !response.ok()) return false;
        const parent = response.request().postDataJSON().parent;
        return parent.id === key.id && parent.kind === key.kind;
      });
      const child = reader.page.locator(rowSelector(key)).locator('[data-flower-reading-node]').first();
      const [metric, result] = await Promise.all([toggle(button, true, child), response]);
      const page = await result.json();
      assert.deepEqual(page.parent, key);
      evidence.steps.push({ action: `open-${key.kind}`, key, ...metric, bytes: (await result.body()).length });
      return page;
    };
    const process = candidates[0].key;
    const processButton = client => client.page.locator(rowSelector(process)).locator('.flower-turn-summary-button').first();
    const processPage = await openPage(process, processButton(reader));
    assert.equal(await processButton(other).getAttribute('aria-expanded'), 'false');
    const sequence = processPage.nodes.find(node => node.key.kind === 'sequence')?.key;
    assert.ok(sequence, 'Selected real process must contain a tool sequence');
    const sequenceButton = reader.page.locator(rowSelector(sequence)).locator('.flower-tool-sequence-toggle').first();
    assert.ok(reader.requests.every(request => request.parent?.kind !== 'sequence' && !request.op.startsWith('activity_')));
    const sequencePages = [];
    const collect = response => {
      if (!response.ok() || new URL(response.url()).searchParams.get('op') !== 'reading_page') return;
      if (response.request().postDataJSON().parent?.kind === 'sequence') sequencePages.push(response.json());
    };
    reader.page.on('response', collect);
    const tools = await openPage(sequence, sequenceButton);
    const selected = tools.nodes.find(node => node.tool);
    assert.ok(selected, 'Tool sequence must present a tool title');
    const row = reader.page.locator(rowSelector(selected.key));
    const tool = row.locator('button.flower-activity-inline-button');
    assert.equal(reader.requests.filter(request => request.op.startsWith('activity_')).length, 0);
    const structure = reader.page.waitForResponse(response => new URL(response.url()).searchParams.get('op') === 'activity_structure'
      && response.ok() && response.request().postDataJSON().item_id === selected.key.id);
    const [metric, result] = await Promise.all([toggle(tool, true, row.locator('.flower-activity-inline-details-content')), structure]);
    const value = await result.json();
    assert.equal(value.item_id, selected.key.id);
    assert.equal(value.thread_id, thread);
    assert.ok(value.field && Array.isArray(value.children));
    evidence.steps.push({ action: 'open-tool', key: selected.key, ...metric, fields: value.children.length, bytes: (await result.body()).length });
    reader.page.off('response', collect);
    const sequenceParents = [];
    const openedGroup = reader.page.locator(rowSelector(sequence)).locator('.flower-tool-sequence-body').first();
    for (const member of await Promise.all(sequencePages)) {
      assert.ok(processPage.nodes.some(node => node.key.kind === 'sequence' && node.key.id === member.parent.id));
      assert.ok(member.nodes.length);
      await openedGroup.locator(rowSelector(member.nodes[0].key)).waitFor({ state: 'attached' });
      sequenceParents.push(member.parent);
    }
    evidence.sequenceParents = sequenceParents;
    for (const [action, button] of [['close-tool', tool], ['close-sequence', sequenceButton], ['close-process', processButton(reader)]]) {
      evidence.steps.push({ action, ...await toggle(button, false) });
    }
    evidence.requests = reader.requests;
    evidence.otherRequests = other.requests;
    assert.ok(other.requests.slice(other.openingRequests).every(request => request.op === 'reading_page' && request.parent.kind === ''));
    assert.ok(reader.requests.slice(reader.openingRequests).every(request => request.thread === thread && (request.op === 'reading_page'
      ? request.parent.kind === '' || [process, ...sequenceParents].some(key => key.kind === request.parent.kind && key.id === request.parent.id)
      : request.item === selected.key.id && request.reading?.generation === tools.generation && request.reading.revision === selected.revision
        && request.reading.parent.kind === sequence.kind && request.reading.parent.id === sequence.id)));
    assert.ok(evidence.steps.every(step => step.drift <= 1), 'Trusted disclosure displaced its visible title');
    assert.ok(evidence.steps.every(step => step.ms <= 250), 'Trusted disclosure exceeded its interactive budget');
  } finally {
    await Promise.all(clients.map(page => page.close()));
  }
}
