import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../internal/envapp/ui_src/node_modules/playwright/test.mjs';
import { PNG } from '../internal/envapp/ui_src/node_modules/pngjs/lib/png.js';

const [origin, evidence] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--auto-accept-this-tab-capture'] });
const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, locale: 'en-US' });
page.setDefaultTimeout(15000);
const report = { scope: 'Published ReDevPlugin Host, authenticated dedicated-origin iframe, real product comment UI and trusted pointer input. Fixture application and screenshot carrier; no generated selection callbacks.', assertions: [], errors: [], passed: false };
async function measureTransition(selector, action) {
  await page.evaluate(selector => {
    window.commentMotion = new Promise(resolve => {
      const start = performance.now(), samples = [];
      const sample = () => {
        const element = document.querySelector(selector), frame = document.querySelector('iframe');
        samples.push({ opacity: element ? Number(getComputedStyle(element).opacity) : null, presence: element?.dataset.floatingPresence, thumbnail: element?.querySelector('.plugin-comment-attachment img')?.currentSrc,
          frame: frame?.getBoundingClientRect().toJSON() });
        if (performance.now() - start < 500) requestAnimationFrame(sample); else resolve(samples);
      };
      requestAnimationFrame(sample);
    });
  }, selector);
  await action();
  const samples = await page.evaluate(() => window.commentMotion);
  assert.ok(samples.some(sample => sample.opacity > .01 && sample.opacity < .99), `${selector} paints intermediate transition frames`);
  for (const sample of samples) assert.deepEqual(sample.frame, samples[0].frame, 'Motion must not move or resize the iframe');
  return samples;
}
page.on('pageerror', error => report.errors.push(error.message));
// Exercise the production capture pipeline against real browser pixels. Native
// Electron capture is qualified separately by check-plugin-comment-capture.
let releaseFirstCapture;
const firstCaptureReady = new Promise(resolve => { releaseFirstCapture = resolve; });
let captures = 0;
await page.exposeFunction('captureCommentPixels', async region => {
  if (++captures === 1) await firstCaptureReady;
  const window = page.locator('[data-floe-geometry-surface]:has(> .plugin-snapshot-comment)');
  if (await window.count()) assert.equal(await window.evaluate(el => getComputedStyle(el).opacity), '0', 'The native screenshot excludes the whole comment window');
  return [...await page.screenshot({ clip: region })];
});
await page.addInitScript(() => {
  window.redevenDesktopShell = { captureScreenshot: async ({ region }) => ({ png: new Uint8Array(await window.captureCommentPixels(region)) }) };
});
async function drawRegion(rect) {
  const box = await page.locator('.plugin-comment-frozen-canvas svg').boundingBox();
  await page.mouse.move(box.x + box.width * rect.x, box.y + box.height * rect.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * (rect.x + rect.width), box.y + box.height * (rect.y + rect.height), { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.plugin-snapshot-comment textarea')).toBeVisible();
  await expect(page.locator('.plugin-snapshot-comment')).toHaveAttribute('data-floating-presence', 'open');
  await expect(page.locator('.plugin-snapshot-comment')).toHaveCSS('opacity', '1');
}
async function drag(box, x, y, endX, endY, release = true) {
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * endX, box.y + box.height * endY);
  if (release) await page.mouse.up();
}
async function verifyRectangles(canvas, expected, skip = 0) {
  await expect(canvas.locator('[data-annotation-index]')).toHaveCount(skip + expected.length);
  const { width, height, rectangles } = await canvas.evaluate(svg => ({ width: svg.viewBox.baseVal.width, height: svg.viewBox.baseVal.height,
    rectangles: Array.from(svg.querySelectorAll('[data-annotation-index]'), group => {
      const rect = group.querySelector('rect:not([data-annotation-marker])');
      return rect && ['x','y','width','height'].map(key => Number(rect.getAttribute(key)));
    }),
  }));
  expected.forEach((value, index) => value.forEach((n, axis) => assert.ok(Math.abs(rectangles[skip + index][axis] - n * (axis % 2 ? height : width)) < 2,
    `Region ${index + 1}, axis ${axis}: ${rectangles[skip + index]} vs normalized ${value}`)));
}
try {
  await mkdir(path.dirname(evidence), { recursive: true });
  await page.goto(origin);
  const frame = page.frameLocator('iframe');
  const target = frame.getByRole('button', { name: 'Count 0', exact: true });
  await target.waitFor();
  assert.notEqual(new URL(await page.locator('iframe').getAttribute('src')).hostname, new URL(origin).hostname);
  const entry = page.getByRole('button', { name: 'Comment', exact: true });
  const editor = page.getByRole('textbox', { name: 'What would you like Flower to change?' });
  const outline = page.locator('[data-plugin-comment-hover]');
  const canvas = page.locator('.plugin-comment-frozen-canvas svg');
  const initial = await page.locator('iframe').boundingBox();
  await measureTransition('.plugin-comment-toolbar', () => entry.click());
  assert.deepEqual(await page.locator('iframe').boundingBox(), initial);
  await target.hover(); await expect(outline).toBeVisible();
  await expect(target).toHaveCSS('cursor', 'default');
  const targetBounds = await target.boundingBox();
  await expect.poll(async () => { const box = await outline.boundingBox(); return Math.max(...['x','y','width','height'].map(key => Math.abs(box[key] - targetBounds[key]))); }).toBeLessThan(2);
  await page.screenshot({ path: evidence.replace('.json', '-hover-light.png') });
  await target.click(); await expect.poll(() => captures).toBe(1);
  await page.mouse.click(targetBounds.x + targetBounds.width / 2, targetBounds.y + targetBounds.height / 2); await expect(target).toHaveText('Count 0');
  await drag(initial, .08, .75, .20, .82);
  await drag(initial, .34, .84, .24, .78);
  await drag(initial, .08, .56, .23, .62, false);
  releaseFirstCapture();
  await expect(canvas).toBeAttached();
  await page.mouse.up(); // Started on the live frame; released after the screenshot mounted.
  await verifyRectangles(canvas, [[.08, .75, .12, .07], [.24, .78, .10, .06], [.08, .56, .15, .06]], 1);
  assert.equal(captures, 1);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Undo comment change', exact: true }).click();
  const reopenPin = async index => {
    const pin = await canvas.locator(`[data-annotation-index="${index}"] rect[data-annotation-marker]`).boundingBox();
    await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2);
  };
  await reopenPin(0);
  await expect(page.locator('.plugin-comment-region-chip')).toHaveCount(1);
  report.assertions.push('Each drag completed during capture or across live-to-frozen handoff keeps its original bounds and its own undo step on one screenshot');
  await expect(editor).toBeVisible();
  await expect(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  await expect.poll(async () => { const box = await canvas.boundingBox(); return Math.max(...['x','y','width','height'].map(key => Math.abs(box[key] - initial[key]))); }).toBeLessThan(1);
  await expect(canvas).toHaveCSS('cursor', 'default');
  assert.equal(await page.locator('.plugin-snapshot-comment .plugin-comment-card-marker').count(), 0);
  await expect(page.locator('.plugin-snapshot-comment h2')).toHaveText('Comment');
  const originalWindow = await page.locator('.plugin-snapshot-comment').boundingBox();
  const exitFrames = await measureTransition('.plugin-snapshot-comment', () => page.getByRole('button', { name: 'Add region', exact: true }).click());
  const fading = exitFrames.filter(frame => frame.presence === 'exiting' && frame.opacity > 0);
  assert.ok(fading.length && fading.every(frame => frame.thumbnail && frame.thumbnail === fading[0].thumbnail));
  await drawRegion({ x: .55, y: .4, width: .25, height: .2 });
  await expect(page.locator('.plugin-comment-count')).toHaveText('1');
  await expect(page.locator('.plugin-comment-region-chip')).toHaveCount(2);
  await editor.fill('Make both areas clearer');
  await expect(page.getByRole('button', { name: 'Ask Flower to change', exact: true })).toBeEnabled();
  assert.deepEqual(await page.locator('.plugin-snapshot-comment').boundingBox(), originalWindow);
  await page.screenshot({ path: evidence.replace('.json', '-grouped-light.png') });
  await page.getByRole('button', { name: 'Remove region 2', exact: true }).click();
  await expect(page.locator('.plugin-comment-region-chip')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo comment change', exact: true }).click();
  await expect(page.locator('.plugin-comment-region-chip')).toHaveCount(2);
  await expect(editor).toHaveValue('Make both areas clearer');
  await page.getByRole('button', { name: 'New comment', exact: true }).click();
  await expect(page.locator('.plugin-snapshot-comment')).toHaveCount(0);
  await drawRegion({ x: .2, y: .7, width: .25, height: .15 });
  await editor.fill('Improve this third area separately');
  await expect(page.locator('.plugin-comment-count')).toHaveText('2');
  await expect(page.getByRole('button', { name: 'Send comments (2)', exact: true })).toBeEnabled();
  report.assertions.push('Exact live-to-frozen geometry; no image shrink; arrow cursor; one description covers two targets; card avoids the selected rectangle; single region removal and undo preserve shared text; explicit New comment creates an independent description');
  await expect(page.locator('[data-plugin-creation-workspace]')).toHaveAttribute('data-comment-saved', 'true');
  await page.reload();
  await page.getByRole('button', { name: 'Resume comments', exact: false }).click();
  await expect(page.locator('.plugin-comment-count')).toHaveText('2');
  await expect(editor).toHaveValue('Make both areas clearer');
  await expect(page.locator('.plugin-comment-region-chip')).toHaveCount(2);
  await page.getByRole('button', { name: 'Review comments (2)', exact: true }).click();
  await expect(page.locator('.plugin-comment-detail')).toBeVisible();
  await expect(page.locator('.plugin-comment-detail')).toHaveAttribute('data-floating-presence', 'open');
  await page.screenshot({ path: evidence.replace('.json', '-detail-light.png') });
  await page.keyboard.press('Escape');
  await expect(page.locator('.plugin-comment-detail')).toHaveCount(0);
  await expect(page.locator('.plugin-comment-frozen-canvas')).toHaveCount(0);
  await expect(target).toHaveCSS('cursor', 'pointer');
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page.getByRole('button', { name: 'Undo comment change', exact: true })).toBeDisabled();
  await target.hover(); await expect(outline).toBeVisible();
  await page.getByRole('button', { name: 'Discard comments and exit', exact: true }).click();
  await expect(entry).toBeVisible();
  report.assertions.push('Reload retains grouped drafts without automatic inspection; Escape inside detailed review discards every selection and description, restores application cursor and clears undo history; Discard exits even before the first selection');
  await expect(page.locator('.plugin-comment-hover')).toHaveCSS('opacity', '0');
  await expect(page.locator('.plugin-comment-guidance')).toHaveCount(0);
  const clean = PNG.sync.read(await page.screenshot({ clip: initial }));
  await entry.click();
  await drag(initial, .32, .45, .44, .57, false);
  await expect(outline).toHaveCSS('opacity', '1');
  await expect(page.locator('.plugin-comment-drag-image')).toBeAttached();
  await page.evaluate(() => {
    const hover = document.querySelector('[data-plugin-comment-hover]'), expected = hover.getBoundingClientRect();
    window.sampleFirstMark = [];
    const sample = () => {
      const marks = document.querySelectorAll('[data-plugin-comment-hover], [data-annotation-index="0"] rect:not([data-annotation-marker])');
      window.sampleFirstMark.push([...marks].some(el => {
        const box = el.getBoundingClientRect();
        return el.checkVisibility({ opacityProperty: true }) && ['x','y','width','height'].every(key => Math.abs(box[key] - expected[key]) < 2);
      }));
      window.markRaf = requestAnimationFrame(sample);
    };
    sample();
  });
  await page.mouse.up();
  await expect(canvas.locator('[data-annotation-index]')).toHaveCount(1);
  await expect(page.locator('.plugin-comment-capture-plane')).toHaveCount(0);
  const frames = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame); cancelAnimationFrame(window.markRaf); return window.sampleFirstMark;
  });
  assert.ok(frames.length >= 2 && frames.every(Boolean), `First selection missing in painted frames: ${JSON.stringify(frames)}`);
  const original = PNG.sync.read(Buffer.from(await canvas.locator('image').evaluate(async image => [...new Uint8Array(await (await fetch(image.getAttribute('href'))).arrayBuffer())])));
  assert.deepEqual([original.width, original.height], [clean.width, clean.height]);
  if (!clean.data.equals(original.data)) {
    await writeFile(evidence.replace('.json', '-unobstructed.png'), PNG.sync.write(clean));
    await writeFile(evidence.replace('.json', '-original.png'), PNG.sync.write(original));
    assert.fail('Original pixels differ from the unobstructed fixture');
  }
  report.assertions.push(`First rectangle stayed at the drag coordinates across all ${frames.length} sampled frames, and its original PNG matched the unobstructed preview pixel for pixel`);
  await page.keyboard.press('Escape'); await expect(canvas).toHaveCount(0);
  // A fast gesture must not depend on hover frames or completed entrance motion.
  await entry.click();
  await drag(initial, .32, .45, .44, .57);
  await expect(canvas).toBeAttached();
  const captureBox = await canvas.boundingBox();
  const card = page.locator('.plugin-snapshot-comment');
  await expect.poll(async () => { const rect = await card.boundingBox();
    const gap = rect.x - (captureBox.x + .44 * captureBox.width);
    return rect.x >= captureBox.x && rect.x + rect.width <= captureBox.x + captureBox.width && gap >= 0 && gap < 32;
  }).toBe(true);
  await expect(card).toHaveAttribute('data-floating-presence', 'open');
  const beforeDrag = await card.boundingBox(), handle = await card.locator('[data-floe-floating-window-titlebar]').boundingBox();
  const fromX = handle.x + 80, fromY = handle.y + handle.height / 2;
  await page.mouse.move(fromX, fromY); await page.mouse.down();
  await page.mouse.move(fromX + 32, fromY + 28, { steps: 5 }); await page.mouse.up();
  const parked = await card.boundingBox();
  assert.ok(Math.abs(parked.x - beforeDrag.x - 32) < 2 && Math.abs(parked.y - beforeDrag.y - 28) < 2);
  assert.ok(Math.abs(parked.width - beforeDrag.width) < .1 && Math.abs(parked.height - beforeDrag.height) < .1);
  await expect(canvas.locator('[data-annotation-index]')).toHaveCount(1);
  await drag(captureBox, .12, .65, .35, .76);
  const pin = await canvas.locator('[data-annotation-index="0"] rect[data-annotation-marker]').boundingBox();
  const sx = (pin.x + pin.width / 2 - captureBox.x) / captureBox.width, sy = (pin.y + pin.height / 2 - captureBox.y) / captureBox.height;
  const all = [[.32, .45, .12, .12], [.12, .65, .23, .11]];
  await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2);
  await expect(page.getByRole('button', { name: 'Select region 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
  for (let i = 2; i < 20; i++) {
    const ex = i % 2 ? .14 : .71, ey = .54 + i * .012;
    await drag(captureBox, sx, sy, ex, ey);
    all.push([Math.min(sx, ex), sy, Math.abs(ex - sx), ey - sy]);
  }
  await verifyRectangles(canvas, all);
  const afterBurst = await card.boundingBox();
  assert.ok(['x','y','width','height'].every(key => Math.abs(afterBurst[key] - parked[key]) < .5));
  await expect.poll(() => card.locator('.plugin-comment-region-chips').evaluate(list => {
    const last = list.lastElementChild.getBoundingClientRect(), clip = list.getBoundingClientRect();
    return last.top >= clip.top - 1 && last.bottom <= clip.bottom + 1;
  })).toBe(true);
  await card.getByRole('button', { name: 'Close comment' }).click();
  await page.getByRole('button', { name: 'Write comment', exact: true }).click();
  await expect(card).toHaveAttribute('data-floating-presence', 'open');
  const reopened = await card.boundingBox();
  assert.ok(Math.abs(reopened.x - parked.x) < 1 && Math.abs(reopened.y - parked.y) < 1);
  await reopenPin(0);
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+z'); await verifyRectangles(canvas, all.slice(0, -1));
  await page.keyboard.press('Meta+z'); await verifyRectangles(canvas, all.slice(0, -2));
  await page.keyboard.press('Meta+Shift+z'); await verifyRectangles(canvas, all.slice(0, -1));
  // Typing owns native undo until it returns to the text before the edit.
  await expect(editor).toBeFocused();
  await page.keyboard.insertText('roofs');
  await page.keyboard.press('ControlOrMeta+z'); await expect(editor).toHaveValue('');
  await verifyRectangles(canvas, all.slice(0, -1));
  await page.keyboard.press('ControlOrMeta+z'); await verifyRectangles(canvas, all.slice(0, -2));
  await page.keyboard.press('Escape'); await expect(canvas).toHaveCount(0);
  report.assertions.push('Dragging the title bar moves only the window. Its position and dimensions stay fixed across 20 exact rectangles, including 18 one-move drags from a pin, with strokes ending over the window; Ctrl/Meta undo and redo preserve geometry and native typing undo');
  for (let attempt = 0; attempt < 8; attempt++) {
    await entry.click();
    const box = await page.locator('iframe').boundingBox();
    await page.mouse.move(box.x + box.width * .55, box.y + box.height * .2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .8, box.y + box.height * .35);
    await page.mouse.up();
    await expect(page.locator('.plugin-comment-region-chip')).toHaveCount(1);
    await expect(canvas).toBeAttached();
    const frozen = await canvas.boundingBox();
    const expected = [[.55, .2, .25, .15]];
    for (let region = 0; region < 4; region++) {
      const top = .45 + region * .1;
      await drag(frozen, .21, top + .06, .06, top);
      expected.push([.06, top, .15, .06]);
    }
    await verifyRectangles(canvas, expected);
    await page.keyboard.press('Escape');
    await expect(canvas).toHaveCount(0);
  }
  report.assertions.push('Rapid initial and repeated screenshot drags preserve every selected region without waiting for hover or entrance motion');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await entry.click(); await target.hover(); await expect(outline).toBeVisible();
  await target.click(); await expect(editor).toBeVisible();
  await expect(page.getByRole('img', { name: 'Screenshot sent with this comment' })).toBeVisible();
  await page.getByRole('button', { name: 'Add region', exact: true }).click();
  await expect(page.locator('.plugin-snapshot-comment')).toHaveCount(0);
  await drawRegion({ x: .55, y: .4, width: .3, height: .2 });
  await editor.fill('One comment for both mobile regions');
  await expect(page.getByRole('button', { name: 'Ask Flower to change', exact: true })).toBeEnabled();
  assert.equal(await page.locator('.plugin-snapshot-comment').evaluate(element => element.scrollWidth > element.clientWidth), false);
  await page.screenshot({ path: evidence.replace('.json', '-mobile-dark.png') });
  const mobile = await canvas.boundingBox();
  const mobileStart = await canvas.evaluate(svg => {
    const box = svg.getBoundingClientRect();
    for (const y of [.2,.4,.6,.8]) for (const x of [.12,.85]) {
      if (svg.contains(document.elementFromPoint(box.x + box.width * x, box.y + box.height * y))) return { x,y };
    }
    throw new Error('No visible canvas next to the mobile editor');
  });
  await drag(mobile, mobileStart.x, mobileStart.y, .48, .48);
  await expect(editor).toBeVisible();
  await drag(mobile, mobileStart.x, mobileStart.y, .6, .45);
  await expect(canvas.locator('[data-annotation-index]')).toHaveCount(4);
  await page.keyboard.press('Meta+z'); await expect(canvas.locator('[data-annotation-index]')).toHaveCount(3);
  await expect(card.locator('.plugin-comment-region-chip')).toHaveCount(3);
  await expect(editor).toHaveValue('One comment for both mobile regions');
  await page.keyboard.press('Escape');
  await expect(page.locator('.plugin-comment-frozen-canvas')).toHaveCount(0);
  await expect(entry).toBeVisible();
  report.assertions.push('Narrow dark layout supports grouped regions with one description and Escape from the editor exits directly');
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => localStorage.setItem('redeven_ui_language_preference', 'zh-CN'));
  await expect(page.locator('[data-plugin-creation-workspace]')).toHaveAttribute('data-comment-saved', 'true');
  await page.reload();
  await page.getByRole('button', { name: '评论', exact: true }).click();
  await expect(target).toHaveCSS('cursor', 'default');
  await target.hover(); await expect(outline).toBeVisible();
  await target.click(); await expect(page.locator('.plugin-comment-attachment img')).toBeVisible();
  await page.getByRole('button', { name: '添加选区', exact: true }).click();
  await expect(page.locator('.plugin-snapshot-comment')).toHaveCount(0);
  await drawRegion({ x: .55, y: .4, width: .25, height: .2 });
  const shared = '让这两处更醒目，并与整体界面保持一致。';
  await page.locator('.plugin-snapshot-comment textarea').fill(shared);
  await page.screenshot({ path: evidence.replace('.json', '-shared-zh-CN.png') });
  await page.locator('.plugin-snapshot-comment').screenshot({ path: evidence.replace('.json', '-card-zh-CN.png') });
  await page.getByRole('button', { name: '新建评论', exact: true }).click();
  await expect(page.locator('.plugin-snapshot-comment')).toHaveCount(0);
  await drawRegion({ x: .2, y: .7, width: .25, height: .15 });
  const separate = '单独优化这里的文字对比度。';
  await page.locator('.plugin-snapshot-comment textarea').fill(separate);
  await page.screenshot({ path: evidence.replace('.json', '-selected-zh-CN.png') });
  await page.locator('.floe-prompt-card-submit').click();
  await expect.poll(() => page.locator('#submission').textContent()).not.toBe('');
  const sent = JSON.parse(await page.locator('#submission').textContent());
  const visual = JSON.parse(sent.context.context[0].content).visual_comment;
  assert.equal(visual.schema, 3);
  assert.deepEqual(visual.comments.map(comment => comment.text), [shared, separate]);
  assert.deepEqual(visual.comments.map(comment => comment.regions.map(region => region.marker)), [[1, 2], [3]]);
  assert.equal(visual.comments[0].regions[0].dom_target.tag, 'button');
  assert.equal(visual.comments[0].regions[1].dom_target, undefined);
  assert.equal(visual.comments[1].regions[0].dom_target, undefined);
  assert.equal(sent.prompt, `[1, 2] ${shared}\n\n[3] ${separate}`);
  assert.equal(sent.files[0].sha256, visual.annotated_sha256);
  assert.equal(sent.files[1].sha256, visual.original_sha256);
  await expect(page.locator('.plugin-snapshot-comment')).toHaveCount(0);
  await page.getByRole('button', { name: '评论', exact: true }).click();
  await target.hover(); await expect(outline).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.plugin-comment-toolbar').evaluate(element => getComputedStyle(element).transitionDuration), '0s');
  report.assertions.push('Chinese product flow submits two comments for three regions with one-to-many marker mapping, original/annotated hashes and per-region DOM hints; reduced-motion and stable toolbar geometry remain intact');
  await drag(initial, .32, .45, .44, .57);
  await expect(canvas).toBeAttached();
  const frozen = await canvas.boundingBox();
  for (let i = 0; i < 6; i++) {
    const x = .06 + i * .14;
    await drag(frozen, x, .88, x + .08, .79);
  }
  await expect(canvas.locator('[data-annotation-index]')).toHaveCount(7);
  await expect(card.locator('.plugin-comment-region-chip')).toHaveCount(7);
  await page.screenshot({ path: evidence.replace('.json', '-floating-window-zh-CN.png') });
  await card.locator('[data-floe-floating-window-control="close"]').click();
  await expect(card).toHaveCount(0);
  const write = page.getByRole('button', { name: '写评论', exact: true });
  await expect(write).toHaveCSS('opacity', '1');
  await page.screenshot({ path: evidence.replace('.json', '-write-zh-CN.png') });
  await write.click();
  await expect(card.locator('textarea')).toBeFocused();
  await expect(card.locator('.plugin-comment-region-chip')).toHaveCount(7);
  await expect(page.locator('.plugin-comment-count')).toHaveText('1');
  report.assertions.push('After seven rectangles the labeled toolbar action reopens one focused compact editor with all seven regions');
  await page.keyboard.press('Escape'); await expect(canvas).toHaveCount(0);
  await page.evaluate(() => { delete window.redevenDesktopShell; });
  await page.getByRole('button', { name: '评论', exact: true }).click();
  // An unlabelled sibling would contaminate any crop of the composited tab.
  await page.locator('.plugin-creation-preview-content').evaluate(owner => {
    const cover = document.createElement('div'); cover.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;background:magenta'; owner.append(cover);
  });
  await drag(initial, .32, .45, .44, .57);
  await expect(canvas).toBeAttached();
  const pixel = await canvas.locator('image').evaluate(async image => {
    const bitmap = await createImageBitmap(await (await fetch(image.getAttribute('href'))).blob());
    const sample = new OffscreenCanvas(1, 1).getContext('2d');
    sample.drawImage(bitmap, bitmap.width * .1, bitmap.height * .9, 1, 1, 0, 0, 1, 1); bitmap.close();
    return [...sample.getImageData(0, 0, 1, 1).data];
  });
  assert.ok(pixel[1] > 160 && pixel[3] === 255, `The browser must sample the light plugin, even under a magenta sibling: ${pixel}`);
  report.assertions.push('Actual current-tab Element Capture sampled the dedicated-origin plugin under an opaque host overlay');
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.error = String(error);
  await page.screenshot({ animations: 'disabled', path: evidence.replace('.json', '-failure.png') });
  throw error;
} finally {
  releaseFirstCapture();
  await writeFile(evidence, JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
