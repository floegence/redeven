// Production Flower and actual HTTP fixture. No provider calls or edit commands.
export function canonicalTailTarget(page, current, turnContent) {
  if (page?.parent?.kind !== '' || page.parent.id !== '' || !Array.isArray(page.nodes)) throw new Error('Missing root sibling baseline');
  if (current?.turn_id && current.run_id && current.activity !== 'active' && ['cancelled', 'interrupted', 'failed'].includes(current.last_outcome) && turnContent && !turnContent.has_final_text) {
    if (turnContent.latest_assistant_item_id) return { key: { kind: 'item', id: turnContent.latest_assistant_item_id }, kind: 'assistant' };
    return { key: { kind: 'process', id: current.turn_id }, kind: 'open-process' };
  }
  for (const node of page.nodes.toReversed()) {
    if (node.key.kind === 'process' && page.turns?.[node.turn_id]?.outcome) return { key: node.key, kind: 'closed-process' };
    if (node.item?.kind === 'assistant' || node.item?.kind === 'user') return { key: node.key, kind: node.item.kind };
  }
  throw new Error('No verifiable canonical tail text or completed process');
}

const baselines = new WeakMap();

export async function measureFlowerSelection(page, id, expectReply) {
    const target = page.locator('[data-thread-id=' + JSON.stringify(id) + '] .flower-thread-card-select-button');
    await target.scrollIntoViewIfNeeded();
    const canonical = expectReply === 'canonical-tail';
    const previous = baselines.get(page)?.get(id);
    let openingComplete, interruptedTurn;
    await page.evaluate(({ id, expectReply, previous }) => {
      window.switchSample = undefined;
      window.switchTarget = previous;
      const click = event => {
        if (!event.isTrusted || event.target.closest('[data-thread-id]')?.getAttribute('data-thread-id') !== id) return;
        document.removeEventListener('click', click, true);
        const start = event.timeStamp;
        let frames = 0, firstInteractiveMs, firstReadableMs, firstJointReadyMs;
        const sample = () => {
          const main = document.querySelector('[data-flower-selected-thread-id]');
          const selected = main?.getAttribute('data-flower-selected-thread-id') === id && !main.getAttribute('data-flower-pending-thread-id')
            && !main.querySelector('.flower-thread-load-error,.flower-thread-sync-error');
          const editor = selected && main.querySelector('.flower-composer textarea');
          const editorBox = editor && editor.getBoundingClientRect();
          const interactive = editor && !editor.disabled && !editor.readOnly && !editor.closest('[inert],[aria-hidden=true]')
            && editor.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && editorBox.height > 0 && editorBox.width > 0
            && editorBox.bottom > 0 && editorBox.right > 0 && editorBox.top < window.innerHeight && editorBox.left < window.innerWidth;
          if (interactive) firstInteractiveMs ??= performance.now() - start;
          const transcript = selected ? main.querySelector('.flower-chat-transcript') : null;
          const viewport = transcript && transcript.getBoundingClientRect();
          const expected = window.switchTarget;
          const row = expected && transcript && transcript.querySelector(`[data-flower-reading-node="${CSS.escape(JSON.stringify([expected.key.kind, expected.key.id]))}"]`);
          const candidates = expectReply === 'canonical-tail' ? row?.querySelectorAll(expected.kind === 'closed-process'
            ? 'button[aria-expanded="false"] .flower-turn-header-label' : expected.kind === 'open-process'
              ? '[data-flower-reading-node] .flower-chat-md-content, [data-flower-reading-node] button' : `[data-flower-message-role="${expected.kind}"] .flower-chat-md-content`) : transcript && transcript.querySelectorAll('[data-flower-message-role="assistant"] .flower-chat-md-content');
          const visible = expectReply && viewport && [...(candidates || [])].some(body => {
            const box = body.getBoundingClientRect();
            if (box.top >= viewport.bottom || box.bottom <= viewport.top || body.closest('[inert],[aria-hidden=true],[data-flower-history-body-pending]')
              || !body.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
            const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
            const range = document.createRange();
            for (let text; (text = walker.nextNode());) {
              if (!text.nodeValue.trim() || text.parentElement && !text.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
              range.selectNodeContents(text);
              if ([...range.getClientRects()].some(rect => rect.height && rect.width && rect.top < viewport.bottom && rect.bottom > viewport.top && rect.left < viewport.right && rect.right > viewport.left)) return true;
            }
            return false;
          });
          if (visible) firstReadableMs ??= performance.now() - start;
          if (interactive && (!expectReply || visible) && main.getAttribute('data-flower-selected-thread-loading') === 'false'
            && !main.querySelector('[data-flower-tail-preparing=true]')) {
            if (frames++ === 0) firstJointReadyMs = performance.now() - start;
          } else frames = 0;
          if (frames >= 3) window.switchSample = { ms: performance.now() - start, firstInteractiveMs, firstReadableMs, firstJointReadyMs,
            firstContentMs: firstReadableMs, firstReplyMs: !expected || expected.kind === 'assistant' ? firstReadableMs : undefined,
            presentation: expected?.kind, trusted: event.isTrusted, correct: true };
          else requestAnimationFrame(sample);
        }; requestAnimationFrame(sample);
      }; document.addEventListener('click', click, true);
    }, { id, expectReply, previous });
    const baseline = canonical && page.waitForResponse(response => {
      const url = new URL(response.url());
      if (url.pathname !== '/fixture' || url.searchParams.get('op') !== 'history' || url.searchParams.get('id') !== id || !response.ok()) return false;
      const request = response.request().postDataJSON();
      return request?.reading_tail === true;
    }, { timeout: 15000 });
    try {
      const [, response] = await Promise.all([target.click(), baseline]);
      if (response) {
        const opening = await response.json();
        const source = opening.window?.reading_page;
        if (source?.thread_id !== id) throw new Error('Wrong canonical destination');
        const target = canonicalTailTarget(source, opening.current, opening.window.turn_content);
        if (['cancelled', 'interrupted', 'failed'].includes(opening.current?.last_outcome) && opening.window.turn_content?.has_final_text === false) interruptedTurn = opening.current.turn_id;
        openingComplete = !source.next;
        if (!baselines.has(page)) baselines.set(page, new Map());
        baselines.get(page).set(id, target);
        if (!previous) await page.evaluate(target => { window.switchTarget = target; }, target);
        else if (JSON.stringify(previous) !== JSON.stringify(target)) throw new Error('Static switch fixture changed during measurement');
      }
      await page.waitForFunction(() => window.switchSample !== undefined, undefined, { timeout: 15000 });
    }
    catch (cause) {
      const state = await page.evaluate(() => {
        const main = document.querySelector('[data-flower-selected-thread-id]');
        const viewport = main?.querySelector('.flower-chat-transcript');
        const bounds = viewport?.getBoundingClientRect();
        const editor = main?.querySelector('.flower-composer textarea');
        const count = selector => Array.from(viewport?.querySelectorAll(selector) ?? []).filter(row => {
          const box = row.getBoundingClientRect();
          return bounds && box.height && box.top < bounds.bottom && box.bottom > bounds.top && row.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        }).length;
        return { selected: main?.dataset.flowerSelectedThreadId, pending: main?.dataset.flowerPendingThreadId,
          loading: main?.dataset.flowerSelectedThreadLoading, preparing: viewport?.dataset.flowerTailPreparing === 'true',
          enabledEditor: !!editor && !editor.disabled && editor.getBoundingClientRect().height > 0,
          scroll: viewport && [viewport.scrollTop, viewport.clientHeight, viewport.scrollHeight],
          mounted: viewport?.querySelectorAll('[data-flower-reading-node]').length,
          replies: count('[data-flower-message-role="assistant"] .flower-chat-md-content'), turns: count('[data-flower-turn-header]'),
          pendingBodies: count('[data-flower-history-body-pending]'), error: !!main?.querySelector('.flower-thread-load-error,.flower-thread-sync-error'),
          requests: performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === '/fixture').slice(-32)
            .map(entry => [new URL(entry.name).searchParams.get('op'), entry.responseStatus, Math.round(entry.duration), entry.encodedBodySize]) };
      });
      throw new Error(`Selection did not present: ${JSON.stringify(state)}`, { cause });
    }
    return { ...await page.evaluate(() => window.switchSample), openingComplete, interruptedTurn };
}

export async function collectThreadSwitch(page, ids, emptyControlID) {
  if (new Set(ids).size !== ids.length || ids.length < 2 || ids[0] === emptyControlID) throw new Error('Distinct destinations with a populated cold thread required');
  const report = { emptyControlID, samples: [], editRequests: 0, editReads: [], errors: [], rapidSwitch: undefined };
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/fixture' && url.searchParams.get('op') === 'message_edit') report.editRequests++;
  });
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('response', response => { if (new URL(response.url()).pathname === '/fixture' && !response.ok()) report.errors.push('HTTP ' + response.status() + ' ' + response.url()); });
  const visited = new Set();
  const choose = async id => {
    report.samples.push({ id, cold: !visited.has(id), ...await measureFlowerSelection(page, id, id !== emptyControlID && 'canonical-tail') });
    visited.add(id);
  };
  // No prior selection: the first long thread opens cold in this renderer.
  await choose(ids[0]);
  const readDraft = async id => page.evaluate(async id => {
    const start = performance.now(); const response = await fetch('/fixture?op=message_edit&id=' + encodeURIComponent(id));
    const draft = await response.json();
    return { id, ms: performance.now() - start, exact: response.ok && !!draft.item_id && !!draft.input_fingerprint && typeof draft.prompt === 'string', item: draft.item_id };
  }, id);
  // Explicit canonical read models scrolling to a user outside the tail window.
  for (let index = 0, histories = 0; histories < 20; index++) {
    const id = ids[(index + 1) % ids.length];
    const warm = visited.has(id);
    const [draft] = await Promise.all([readDraft(ids[0]), choose(id)]);
    report.editReads.push(draft);
    if (warm && id !== emptyControlID) histories++;
  }
  const destination = ids.at(-1);
  if (report.samples.at(-1).id !== destination) await choose(destination);
  const text = 'Keep this local switch qualification draft';
  await page.locator('.flower-composer textarea').fill(text);
  for (const id of [ids[0], destination, ids[0], destination]) {
    const button = page.locator('[data-thread-id=' + JSON.stringify(id) + '] .flower-thread-card-select-button');
    await button.scrollIntoViewIfNeeded(); await button.click();
  }
  await page.waitForFunction(id => {
    const main = document.querySelector('[data-flower-selected-thread-id]');
    return main?.getAttribute('data-flower-selected-thread-id') === id && !main.getAttribute('data-flower-pending-thread-id') && main.getAttribute('data-flower-selected-thread-loading') === 'false';
  }, destination);
  report.rapidSwitch = { correct: true, draftPreserved: await page.locator('.flower-composer textarea').inputValue() === text };
  return report;
}
