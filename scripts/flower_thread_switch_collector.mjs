// Production Flower and actual HTTP fixture. No provider calls or edit commands.
export async function collectThreadSwitch(page, ids) {
  const report = { samples: [], editReads: [], errors: [], rapidSwitch: undefined };
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('response', response => { if (new URL(response.url()).pathname === '/fixture' && !response.ok()) report.errors.push('HTTP ' + response.status() + ' ' + response.url()); });
  const choose = async (id, cold) => {
    const target = page.locator('[data-thread-id=' + JSON.stringify(id) + '] .flower-thread-card-select-button');
    await target.scrollIntoViewIfNeeded();
    await page.evaluate(id => {
      window.switchSample = undefined;
      const click = event => {
        if (event.target.closest('[data-thread-id]')?.getAttribute('data-thread-id') !== id) return;
        document.removeEventListener('click', click, true);
        const start = performance.now(); let frames = 0, firstReply;
        const sample = () => {
          const main = document.querySelector('[data-flower-selected-thread-id]');
          const editor = main?.querySelector('.flower-composer textarea');
          const correct = main?.getAttribute('data-flower-selected-thread-id') === id && !main.getAttribute('data-flower-pending-thread-id')
            && main.getAttribute('data-flower-selected-thread-loading') === 'false' && !main.querySelector('[data-flower-tail-preparing=true]')
            && !main.querySelector('.flower-thread-load-error,.flower-thread-sync-error') && editor && !editor.disabled && editor.getBoundingClientRect().height > 0;
          if (firstReply === undefined && main?.getAttribute('data-flower-selected-thread-id') === id && !main.querySelector('[data-flower-tail-preparing=true]')) {
            const viewport = main.querySelector('.flower-chat-transcript')?.getBoundingClientRect();
            if (viewport && [...main.querySelectorAll('[data-flower-message-role="assistant"]')].some(row => {
              const rect = row.getBoundingClientRect();
              return row.textContent.trim() && rect.height > 0 && rect.top < viewport.bottom && rect.bottom > viewport.top && row.checkVisibility({ visibilityProperty: true });
            })) firstReply = performance.now() - start;
          }
          frames = correct ? frames + 1 : 0;
          if (frames >= 3) window.switchSample = { ms: performance.now() - start, firstReplyMs: firstReply, trusted: event.isTrusted, correct: true };
          else requestAnimationFrame(sample);
        }; requestAnimationFrame(sample);
      }; document.addEventListener('click', click, true);
    }, id);
    await target.click();
    await page.waitForFunction(() => window.switchSample !== undefined, undefined, { timeout: 15000 });
    report.samples.push({ id, cold, ...await page.evaluate(() => window.switchSample) });
  };
  // No prior selection: the first long thread opens cold in this renderer.
  await choose(ids[0], true);
  const readDraft = async id => page.evaluate(async id => {
    const start = performance.now(); const response = await fetch('/fixture?op=message_edit&id=' + encodeURIComponent(id));
    const draft = await response.json();
    return { id, ms: performance.now() - start, exact: response.ok && !!draft.item_id && !!draft.input_fingerprint && typeof draft.prompt === 'string', item: draft.item_id };
  }, id);
  // Explicit canonical read models scrolling to a user outside the tail window.
  for (let index = 0; index < 20; index++) {
    const id = ids[(index + 1) % ids.length];
    const [draft] = await Promise.all([readDraft(ids[0]), choose(id, false)]);
    report.editReads.push(draft);
  }
  const destination = ids.at(-1);
  await choose(destination, false);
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
