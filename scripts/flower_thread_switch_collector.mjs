// Production Flower and actual HTTP fixture. No provider calls or edit commands.
export async function measureFlowerSelection(page, id, expectReply) {
    const target = page.locator('[data-thread-id=' + JSON.stringify(id) + '] .flower-thread-card-select-button');
    await target.scrollIntoViewIfNeeded();
    await page.evaluate(({ id, expectReply }) => {
      window.switchSample = undefined;
      const click = event => {
        if (!event.isTrusted || event.target.closest('[data-thread-id]')?.getAttribute('data-thread-id') !== id) return;
        document.removeEventListener('click', click, true);
        const start = performance.now(); let frames = 0, firstReply;
        const sample = () => {
          const main = document.querySelector('[data-flower-selected-thread-id]');
          const editor = main?.querySelector('.flower-composer textarea');
          const correct = main?.getAttribute('data-flower-selected-thread-id') === id && !main.getAttribute('data-flower-pending-thread-id')
            && main.getAttribute('data-flower-selected-thread-loading') === 'false' && !main.querySelector('[data-flower-tail-preparing=true]')
            && !main.querySelector('.flower-thread-load-error,.flower-thread-sync-error') && editor && !editor.disabled && editor.getBoundingClientRect().height > 0;
          const transcript = correct && main.querySelector('.flower-chat-transcript');
          const viewport = transcript && transcript.getBoundingClientRect();
          const visible = expectReply && viewport && [...transcript.querySelectorAll('[data-flower-message-role="assistant"] .flower-chat-md-content')].some(body => {
            const box = body.getBoundingClientRect();
            if (box.top >= viewport.bottom || box.bottom <= viewport.top || !body.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
            const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
            const range = document.createRange();
            for (let text; (text = walker.nextNode());) {
              if (!text.nodeValue.trim()) continue;
              range.selectNodeContents(text);
              if ([...range.getClientRects()].some(rect => rect.height && rect.width && rect.top < viewport.bottom && rect.bottom > viewport.top && rect.left < viewport.right && rect.right > viewport.left)) return true;
            }
            return false;
          });
          if (visible && firstReply === undefined) firstReply = performance.now() - start;
          frames = correct && (!expectReply || visible) ? frames + 1 : 0;
          if (frames >= 3) window.switchSample = { ms: performance.now() - start, firstReplyMs: firstReply, trusted: event.isTrusted, correct: true };
          else requestAnimationFrame(sample);
        }; requestAnimationFrame(sample);
      }; document.addEventListener('click', click, true);
    }, { id, expectReply });
    await target.click();
    try { await page.waitForFunction(() => window.switchSample !== undefined, undefined, { timeout: 15000 }); }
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
    return page.evaluate(() => window.switchSample);
}

export async function collectThreadSwitch(page, ids, emptyControlID) {
  if (new Set(ids).size !== ids.length || ids.length < 2 || ids[0] === emptyControlID) throw new Error('Distinct destinations with a populated cold thread required');
  const report = { emptyControlID, samples: [], editReads: [], errors: [], rapidSwitch: undefined };
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('response', response => { if (new URL(response.url()).pathname === '/fixture' && !response.ok()) report.errors.push('HTTP ' + response.status() + ' ' + response.url()); });
  const choose = async (id, cold) => {
    report.samples.push({ id, cold, ...await measureFlowerSelection(page, id, id !== emptyControlID) });
  };
  // No prior selection: the first long thread opens cold in this renderer.
  await choose(ids[0], true);
  const readDraft = async id => page.evaluate(async id => {
    const start = performance.now(); const response = await fetch('/fixture?op=message_edit&id=' + encodeURIComponent(id));
    const draft = await response.json();
    return { id, ms: performance.now() - start, exact: response.ok && !!draft.item_id && !!draft.input_fingerprint && typeof draft.prompt === 'string', item: draft.item_id };
  }, id);
  // Explicit canonical read models scrolling to a user outside the tail window.
  for (let index = 0, histories = 0; histories < 20; index++) {
    const id = ids[(index + 1) % ids.length];
    const [draft] = await Promise.all([readDraft(ids[0]), choose(id, false)]);
    report.editReads.push(draft);
    if (id !== emptyControlID) histories++;
  }
  const destination = ids.at(-1);
  if (report.samples.at(-1).id !== destination) await choose(destination, false);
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
