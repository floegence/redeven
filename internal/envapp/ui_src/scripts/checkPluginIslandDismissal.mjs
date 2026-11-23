import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';

const [entry] = process.argv.slice(2);
assert.ok(entry && new URL(entry).searchParams.has('plugin_draft'), 'Supply the isolated visual-comment fixture Env App draft URL');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  await page.addInitScript(() => { if (globalThis.self === globalThis.top) globalThis.localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity'); });
  await page.goto(entry);
  const preview = page.locator('.plugin-creation-preview-content iframe');
  const frame = preview.contentFrame(), board = frame.getByRole('main', { name: 'Board' });
  await expect(board).toBeVisible({ timeout: 30000 });
  assert.notEqual(new URL(await preview.getAttribute('src')).origin, new URL(entry).origin);
  const island = page.locator('#redeven-activity-flower-companion');
  const state = value => expect(island.locator('[data-island-page]')).toHaveAttribute('data-island-page', value);
  const open = async view => {
    await island.locator('.flower-island-trigger').press('ArrowDown');
    await island.locator(view === 'chat' ? '[data-island-resume]' : '.flower-island-link').click();
    await state(view);
  };
  await open('chat');
  const bounds = await preview.boundingBox();
  const point = { x: bounds.x + bounds.width - 12, y: bounds.y + 100 };
  assert.ok(await preview.evaluate((element, point) => element.ownerDocument.elementFromPoint(point.x, point.y) === element, point));
  await page.mouse.click(point.x, point.y);
  await state('compact');
  await open('list');
  const note = frame.getByRole('textbox', { name: 'Board note' });
  await note.click();
  await page.keyboard.type('first click');
  await state('compact');
  await expect(note).toBeFocused();
  await expect(note).toHaveValue('first click');
  await expect(island).toHaveAttribute('data-companion-phase', 'collapsed');
  await island.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).filter(animation => animation.effect.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {}))); });
  await page.mouse.move(30, 90);
  await island.locator('.flower-island-trigger').hover();
  await state('recent');
  await expect(note).toBeFocused();
  const reviewed = frame.getByRole('checkbox', { name: 'Reviewed' });
  await reviewed.click();
  await state('compact');
  await expect(reviewed).toBeChecked();
  await expect(note).toHaveValue('first click');
  console.log('PASS: real author preview dismisses chat, list and hover overview; first click reaches the input and checkbox, including with focus already inside the frame');
} finally { await browser.close(); }
