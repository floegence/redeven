import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { webkit } from 'playwright';
import { expect } from 'playwright/test';
import { openEnvPage, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(process.env.FLOEGENCE_TEST_RUN_DIR, 'docs-'));
const reports = process.env.FLOEGENCE_TEST_REPORTS;
const state = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, 'd' + path.basename(root).split('-').at(-1));
const result = {
  node: process.version,
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  checks: [],
  passed: false,
  cleaned: false,
};
const accessPassword = randomUUID();
let runtime,
  browser,
  linked = false,
  last;
const errors = [];
const loginChallenges = new Set();
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = (page) => page.locator('.docs-body .ProseMirror');
const saved = (page) => expect(page.locator('.docs-status')).toHaveText('Saved', { timeout: 8000 });
const dialog = (page) => page.getByRole('dialog');
async function createResource(page, name) {
  await button(page.locator('.docs-page > aside'), 'Create').click();
  await button(page.locator('.docs-command-panel'), name).click();
  if (name === 'New document') await expect(page.locator('.docs-title')).toHaveValue('');
  if (name === 'New spreadsheet') await expect(page.locator('.docs-book-title')).toHaveValue('');
}
async function typeFilter(page, name) {
  const aside = page.locator('.docs-page > aside');
  await aside.locator('.docs-type').click();
  await button(page.locator('.docs-command-panel'), name).click();
  await expect(aside.locator('.docs-type')).toBeFocused();
  await expect(aside.locator('.docs-type')).toHaveAccessibleName('File type · ' + name);
}
// Render each actual library SVG independently at dock, menu and list sizes.
async function iconReview(page, rows) {
  const icons = await rows.locator('svg.docs-file-art').evaluateAll((nodes) =>
    nodes.map((node) => {
      const copy = node.cloneNode(true);
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(copy.outerHTML);
    }),
  );
  assert.equal(icons.length, 3);
  const strip = await page.context().newPage();
  try {
    await strip.setViewportSize({ width: 540, height: 256 });
    const samples = [16, 20, 24]
      .map((size) => icons.map((src) => `<img width="${size}" height="${size}" src="${src}">`).join(''))
      .join('');
    await strip.setContent(
      `<style>body{margin:0}section{display:grid;grid-template-columns:repeat(9,1fr);height:64px;place-items:center}section:nth-child(even){filter:grayscale(1)}section:nth-child(n+3){background:#171a25}</style>` +
        `<section>${samples}</section>`.repeat(4),
    );
    await strip.evaluate(() => Promise.all(Array.from(globalThis.document.images, (image) => image.decode())));
    await strip.screenshot({ path: path.join(reports, 'library-icons.png') });
  } finally {
    await strip.close();
  }
}
async function libraryReview(page) {
  const side = page.locator('.docs-page > aside'),
    rows = side.locator('.docs-row'),
    modal = dialog(page);
  const shot = async (name) => {
    await page.evaluate(async () => {
      await globalThis.document.fonts.ready;
      await new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)));
    });
    await page.screenshot({ path: path.join(reports, 'library-' + name + '.png'), animations: 'disabled' });
  };
  const report = 'Quarterly revenue by market and sales channel — operating review';
  await page.locator('.docs-title').fill(report);
  await saved(page);
  await button(side, 'New folder').click();
  await modal.getByRole('textbox').fill('Reporting');
  await button(modal, 'Save').click();
  await expect(button(side, 'Reporting')).toHaveAttribute('aria-expanded', 'true');
  await typeFilter(page, 'Sheets');
  await createResource(page, 'New dashboard');
  await expect(modal.locator('.docs-board-place')).toHaveText('Reporting');
  await modal.getByLabel('Sheet', { exact: true }).selectOption({ label: 'Sheet2' });
  await button(modal, 'Preview').click();
  await expect(modal.locator('.board-kpi').first()).toBeVisible();
  await modal.locator('.board-name').fill('Bookings overview');
  await button(modal, 'Create dashboard').click();
  await expect(page.locator('.board-workspace .board-kpi').first()).toBeVisible();
  const active = rows.filter({ hasText: 'Bookings overview' });
  await expect(active).toHaveAttribute('aria-current', 'page');
  await expect(button(side, 'Reporting')).toHaveAttribute('aria-expanded', 'true');
  await expect(side.getByRole('group', { name: 'Reporting' }).locator('.docs-row')).toHaveCount(1);
  await expect(rows).toHaveCount(3);
  await button(side, 'All documents').click();
  for (const [kind, label] of [
    ['document', 'Docs'],
    ['workbook', 'Spreadsheet'],
    ['dashboard', 'Dashboard'],
  ]) {
    await expect(rows.locator('.docs-file-art[data-kind="' + kind + '"]')).toHaveCount(1);
    await expect(rows.filter({ has: page.locator('[data-kind="' + kind + '"]') })).toHaveAttribute(
      'aria-description',
      label,
    );
  }
  await expect(rows.filter({ hasText: report })).toHaveAttribute('title', report);
  await expect(page.locator('.docs-page header[data-dashboard="true"] > .docs-file-art')).toHaveAttribute(
    'data-kind',
    'dashboard',
  );
  await expect(side.locator('.docs-type > span')).toHaveText('All types');
  assert.ok(await side.locator('.docs-type > span').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await iconReview(page, rows);
  await page.emulateMedia({ colorScheme: 'light' });
  await rows.filter({ hasText: report }).hover();
  await expect(rows.filter({ hasText: report })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await shot('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await button(side, 'Create').click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await expect(button(page.locator('.docs-command-panel'), 'New dashboard')).toBeFocused();
  await shot('new');
  await page.keyboard.press('Escape');
  const organize = button(side, 'Organize document · Bookings overview');
  for (const name of ['Add to favorites', 'Pin']) {
    await organize.click();
    await button(modal, name).click();
    await expect(modal).toHaveCount(0);
  }
  await page.mouse.move(280, 70);
  await side.locator('.docs-type').press('Enter');
  await page.keyboard.press('End');
  await expect(button(page.locator('.docs-command-panel'), 'Dashboards')).toBeFocused();
  await shot('types');
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(1);
  await button(side, 'Favorites').click();
  await expect(active).toBeVisible();
  await expect(active.locator('[aria-label=Pinned]')).toBeVisible();
  await button(side, 'Recently opened').click();
  await expect(active).toBeVisible();
  await button(side, 'All documents').click();
  const search = side.getByRole('searchbox');
  await search.fill('book');
  await expect(active.locator('mark')).toHaveCount(1);
  await typeFilter(page, 'Sheets');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Studio bookings');
  await expect(rows.locator('mark')).toHaveCount(1);
  await typeFilter(page, 'All types');
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: report }).locator('mark').first()).toHaveText(/book/i);
  await search.fill('');
  await typeFilter(page, 'Text documents');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(report);
  await typeFilter(page, 'All types');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('Bookings overview');
  await page.mouse.move(440, 30);
  await shot('dark');
  await page.setViewportSize({ width: 390, height: 820 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await button(page.locator('.docs-page header[data-dashboard="true"]'), 'Document library').click();
  await expect(side).toBeVisible();
  await expect(rows).toHaveCount(3);
  assert.ok(await side.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await shot('compact');
  await rows.filter({ hasText: report }).click();
  await expect(editor(page)).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  result.checks.push(
    'Three file types, keyboard filter and creation in a folder, pinned dashboards in recent, favorites and typed search, long titles at compact width',
  );
}

async function documentAction(page, name) {
  await button(page.locator('.docs-page main > header'), 'File actions').click();
  await button(page.locator('.docs-command-panel'), name).click();
}
async function navigate(page, docs = 'Docs') {
  await page.getByRole('tab', { name: 'Activity', exact: true }).click();
  await button(page.locator('nav[data-floe-shell-slot="activity-bar"]'), docs).click();
  await expect(page.locator('.docs-page')).toBeVisible({ timeout: 10000 });
}
async function signIn({ hasTouch = false } = {}) {
  const context = await browser.newContext({ hasTouch, locale: 'en-US', viewport: { width: 1440, height: 940 } });
  const { page, problems } = await openEnvPage(
    context,
    new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).toString(),
  );
  errors.push(problems.page);
  errors.push(problems.console);
  last = page;
  page.on('pageerror', (err) => console.log(err.message));
  page.on('response', (r) => {
    if (r.url().includes('/api/docs') && r.status() >= 400) console.log(r.request().method(), r.status());
  });
  page.setDefaultTimeout(10000);
  const password = page.locator('input[type=password]');
  await expect(password).toBeVisible();
  // The local runtime locks once before prompting for a password. Keep all later diagnostics.
  const runtimeURL = new URL('/api/local/runtime', runtime.startup.local_ui_url).href;
  const challenge = problems.console.find(
    (entry) =>
      entry.type === 'error' &&
      entry.location.url === runtimeURL &&
      entry.text === 'Failed to load resource: the server responded with a status of 423 (Locked)',
  );
  if (challenge) loginChallenges.add(challenge);
  await password.fill(accessPassword);
  await password.press('Enter');
  await expect(password).toHaveCount(0);
  await navigate(page);
  return page;
}
async function teamCollaboration() {
  const lead = await signIn();
  const nav = (p) => p.locator('.docs-page > aside');
  const open = (p, title) => button(nav(p), title).click();
  const modal = dialog(lead);
  const shot = async (p, name) => {
    last = p;
    await p.evaluate(async () => {
      await globalThis.document.fonts.ready;
      await new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)));
      await Promise.allSettled(
        globalThis.document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations === 1)
          .map((a) => a.finished),
      );
    });
    await p.screenshot({ path: path.join(reports, name + '.png'), animations: 'disabled' });
  };
  const close = async (p) => {
    await p.keyboard.press('Escape');
    await expect(dialog(p)).toHaveCount(0);
  };
  await open(lead, 'Add a space');
  await modal.getByRole('textbox').fill('Studio');
  await modal.locator('button[type=submit]').click();
  await open(lead, 'Manage space · Studio');
  await button(modal, 'Shared folders').click();
  await modal.getByRole('textbox').fill('Launch');
  await button(modal, 'New shared folder').click();
  await expect(modal).toContainText('Launch');
  await close(lead);
  await open(lead, 'Launch');
  await createResource(lead, 'New document');
  await lead.locator('.docs-title').fill('Studio brief');
  await documentAction(lead, 'Markdown');
  const body = lead.locator('.docs-source');
  await body.fill('Release date\n\nCover art');
  await saved(lead);
  await button(lead.locator('.docs-page main > header'), 'Visual editor').click();
  await open(lead, 'Manage space · Studio');
  await button(modal, 'Share').click();
  await button(modal, 'Create code').click();
  const invitation = await modal.getByRole('textbox').inputValue();
  assert.ok(invitation);
  const writer = await signIn();
  await open(writer, 'Add a space');
  await button(dialog(writer), 'Join space').click();
  await dialog(writer).getByRole('textbox').first().fill('Riley');
  await dialog(writer).getByRole('textbox').last().fill(invitation);
  await dialog(writer).locator('button[type=submit]').click();
  await expect(dialog(writer)).toHaveCount(0);
  await expect(modal.getByRole('textbox')).toHaveCount(0);
  await close(lead);
  await open(writer, 'Launch');
  await nav(writer).locator('.docs-row').filter({ hasText: 'Studio brief' }).click();
  await expect(editor(writer)).toHaveAttribute('contenteditable', 'false');
  last = lead;
  await open(lead, 'Manage space · Studio');
  await modal.getByRole('combobox').first().selectOption({ label: 'Studio / Launch' });
  const permissions = modal.getByRole('combobox', { name: /Access level · Riley/ });
  await expect(permissions).toHaveValue('inherit');
  await permissions.selectOption('commenter');
  await expect(writer.locator('.docs-status')).toHaveText('Comment');
  await expect(permissions).toHaveValue('commenter');
  await expect(modal.getByRole('combobox').first().locator('option:checked')).toHaveText('Studio / Launch');
  await shot(lead, 'team-access');
  await close(lead);
  await button(lead, 'Share').click();
  await expect(permissions).toHaveValue('inherit');
  await permissions.selectOption('viewer');
  await expect(writer.locator('.docs-status')).toHaveText('View');
  await expect(permissions).toHaveValue('viewer');
  await permissions.selectOption('inherit');
  await expect(writer.locator('.docs-status')).toHaveText('Comment');
  await close(lead);
  result.checks.push('Space and shared folder creation, join, inherited folder role and document override');
  last = writer;
  await button(writer, 'Suggestions and revisions').click();
  await button(dialog(writer), 'Suggest changes').click();
  await expect(editor(writer)).toHaveAttribute('contenteditable', 'true');
  await writer.locator('.docs-title').fill('Revised studio brief');
  await documentAction(writer, 'Markdown');
  await writer.locator('.docs-source').fill('Release in March\n\nCover art');
  await button(writer.locator('.docs-page main > header'), 'Visual editor').click();
  await writer.locator('.docs-title').press('Control+s');
  await expect(lead.locator('.docs-title')).toHaveValue('Studio brief');
  await expect(editor(lead)).toContainText('Release date');
  await button(writer.locator('.docs-suggest-mode'), 'Compare').click();
  await button(dialog(writer), 'Submit suggestion').click();
  await expect(editor(writer)).toHaveAttribute('contenteditable', 'false');
  await expect(editor(writer)).toContainText('Release date');
  await expect(button(nav(lead), 'Notifications')).toHaveText('1');
  last = lead;
  await open(lead, 'Notifications');
  await modal.getByRole('button', { name: /Suggested changes/ }).click();
  await expect(modal.locator('.docs-change')).toHaveCount(2);
  await modal.getByRole('checkbox').first().uncheck();
  await expect(button(modal, 'Apply selected')).toBeInViewport();
  await shot(lead, 'team-review');
  await lead.setViewportSize({ width: 390, height: 780 });
  await expect(button(modal, 'Apply selected')).toBeInViewport();
  await shot(lead, 'review-compact');
  await lead.setViewportSize({ width: 1440, height: 940 });
  await button(modal, 'Apply selected').click();
  await expect(editor(writer)).toContainText('Release in March');
  await expect(writer.locator('.docs-title')).toHaveValue('Studio brief');
  await documentAction(lead, 'Version history');
  await expect(modal).toContainText('Accepted');
  await close(lead);
  result.checks.push(
    'Commenter suggestion never autosaves to the document, selective publication and attributed history',
  );
  await documentAction(lead, 'Markdown');
  await body.focus();
  await body.evaluate((node) => node.setSelectionRange(node.value.length, node.value.length));
  await lead.keyboard.insertText(' ');
  await lead.keyboard.press('@');
  await button(modal, 'Mention a member').click();
  await modal.getByRole('option', { name: /Riley/ }).click();
  await saved(lead);
  await button(lead.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(editor(writer).locator('.docs-person-ref')).toHaveText('@Riley');
  await editor(lead).focus();
  await editor(lead)
    .locator('p')
    .first()
    .evaluate((p) => globalThis.getSelection().setBaseAndExtent(p.firstChild, 0, p.firstChild, 7));
  await button(lead.locator('.docs-selection'), 'Add comment').click();
  const thread = (p) => p.locator('.docs-discussions');
  await thread(lead).getByRole('textbox').fill('Please check ');
  await button(thread(lead), 'Mention a member').click();
  await thread(lead).getByRole('option', { name: /Riley/ }).click();
  await button(thread(lead), 'Add comment').click();
  await expect(button(nav(writer), 'Notifications')).toHaveText('3');
  const second = await writer.context().newPage();
  second.setDefaultTimeout(7500);
  await second.goto(writer.url());
  await navigate(second);
  await expect(button(nav(second), 'Notifications')).toHaveText('3');
  await writer.bringToFront();
  await open(writer, 'Notifications');
  await expect(dialog(writer)).toContainText('Mentioned you in a document');
  await expect(dialog(writer)).toContainText('Accepted');
  await expect(dialog(writer).getByRole('button', { name: /Mentioned you in a comment/ })).toBeInViewport();
  await shot(writer, 'inbox');
  await dialog(writer)
    .getByRole('button', { name: /Mentioned you in a comment/ })
    .click();
  await expect(thread(writer).locator('.docs-person-ref')).toHaveText('@Riley');
  await expect(button(nav(writer), 'Notifications')).toHaveText('2');
  await expect(button(nav(second), 'Notifications')).toHaveText('2');
  await thread(writer).getByRole('textbox').fill('Looks good');
  await button(thread(writer), 'Reply').click();
  await expect(thread(lead)).toContainText('Looks good');
  await button(thread(writer), 'Close').click();
  await open(writer, 'Notifications');
  await dialog(writer)
    .getByRole('button', { name: /Mentioned you in a document/ })
    .click();
  await expect.poll(() => writer.evaluate(() => globalThis.getSelection().toString())).toBe('@Riley');
  await open(writer, 'Notifications');
  await button(dialog(writer), 'Mark all as read').click();
  await expect(button(nav(writer), 'Notifications')).toHaveText('');
  await expect(button(nav(second), 'Notifications')).toHaveText('');
  await second.close();
  await close(writer);
  await writer.reload();
  await navigate(writer);
  await expect(editor(writer)).toContainText('Release in March');
  await expect(button(nav(writer), 'Notifications')).toHaveText('');
  await shot(writer, 'team');
  await button(writer, 'Suggestions and revisions').click();
  await dialog(writer)
    .getByRole('button', { name: /Riley · Accepted/ })
    .click();
  await expect(dialog(writer).locator('.docs-change').first()).toContainText('Rejected');
  await expect(dialog(writer).locator('.docs-change').last()).toContainText('Accepted');
  await close(writer);
  result.checks.push(
    'Body and comment mentions, cross-client unread count, discussion deep link, replies and persisted acknowledgement',
  );
  last = lead;
  await open(lead, 'Manage space · Studio');
  await permissions.selectOption('remove');
  await button(modal, 'Remove access').click();
  await expect(nav(writer)).not.toContainText('Studio');
  await expect(editor(writer)).toHaveCount(0);
  await open(writer, 'Notifications');
  await expect(dialog(writer)).toContainText('No notifications here');
  await lead.context().close();
  await writer.context().close();
  result.checks.push('Space membership removal retires document access and notifications');
}
const sheetPrompt = 'Build an editable forecast spreadsheet with line totals.';
let sheetCall = false,
  sheetResult = false;
async function writingTouch() {
  const page = await signIn({ hasTouch: true });
  await createResource(page, 'New document');
  const body = editor(page);
  await body.click();
  await page.keyboard.type('# Product launch');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Review the beta on Friday.');
  await saved(page);
  await page.setViewportSize({ width: 390, height: 820 });
  await body.locator('p').tap();
  await page.locator('.docs-block-action').tap();
  await expect(page.locator('.docs-block-menu')).toBeInViewport({ ratio: 0.98 });
  await page.screenshot({ path: path.join(reports, 'block-touch.png'), animations: 'disabled' });
  await button(page.locator('.docs-block-menu'), 'Edit with Redi').tap();
  const side = page.locator('.docs-writing-chat');
  await expect(side.locator('.docs-passage')).toHaveText('Review the beta on Friday.');
  await expect(side).toBeInViewport({ ratio: 0.98 });
  await button(side, 'Close').tap();
  await expect(side).not.toBeVisible();
  await expect(body.locator('p')).toHaveText('Review the beta on Friday.');
  await expect(body.locator('h1')).toHaveText('Product launch');
  await page.context().close();
  result.checks.push('Touch paragraph menu and Redi handoff at 390px');
}
async function imageFlow(page) {
  const body = editor(page),
    source = page.locator('.docs-source');
  await page.emulateMedia({ colorScheme: 'light' });
  const src = await page.evaluate(() => {
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = 580;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e8f0fe';
    ctx.fillRect(0, 0, 580, 160);
    ctx.fillStyle = '#3550be';
    ctx.font = '600 18px system-ui';
    ctx.fillText('Quarterly revenue', 24, 36);
    [48, 68, 56, 73, 96, 82, 107, 132].forEach((v, i) => {
      ctx.fillStyle = i === 7 ? '#3656ca' : '#839ced';
      ctx.fillRect(28 + i * 68, 146 - v * 0.74, 39, v * 0.74);
    });
    return canvas.toDataURL();
  });
  await documentAction(page, 'Markdown');
  const image = '![Revenue](' + src + ' "Trend")';
  await source.fill(
    ['# Highlights', '', 'Overview', '', '## Results', '', 'North grew by 15%.', '', image, '', 'Next quarter'].join(
      '\n',
    ),
  );
  await saved(page);
  await button(page.locator('.docs-page main > header'), 'Visual editor').click();
  const img = body.locator('img[alt="Revenue"]'),
    target = body.locator('h2');
  await expect(img).toBeVisible();
  const box = await target.boundingBox();
  const pt = { x: box.x + 22, y: box.y + 3 };
  const dataTransfer = await page.evaluateHandle(() => new globalThis.DataTransfer());
  const event = { dataTransfer, clientX: pt.x, clientY: pt.y };
  await img.dispatchEvent('dragstart', { dataTransfer });
  await target.dispatchEvent('dragover', event);
  const guide = page.locator('.docs-image-guide');
  await expect(guide).toBeVisible();
  await expect(page.locator('.docs-selection')).not.toBeVisible();
  const line = await guide.boundingBox();
  assert.ok(line.width > box.width * 0.9 && line.y <= box.y);
  const edge = await guide.evaluate((el) => parseFloat(globalThis.getComputedStyle(el, '::after').left));
  assert.ok(Math.abs(edge - line.width) < 1);
  await page.screenshot({ path: path.join(reports, 'flow-drop.png'), animations: 'disabled' });
  await img.dispatchEvent('dragend', { dataTransfer });
  await expect(guide).toBeHidden();
  await expect(body.locator('h2 + p + p img[alt="Revenue"]')).toHaveCount(1);
  if (browser.browserType().name() === 'chromium') {
    await img.dragTo(target, { targetPosition: { x: 22, y: 3 } });
  } else {
    await img.dispatchEvent('dragstart', { dataTransfer });
    await target.dispatchEvent('dragover', event);
    await target.dispatchEvent('drop', event);
    await img.dispatchEvent('dragend', { dataTransfer });
  }
  await expect(body.locator('h1 + p + p img[alt="Revenue"]')).toHaveCount(1);
  await expect(img).toHaveCount(1);
  await expect(guide).toBeHidden();
  await button(page.locator('.docs-format'), 'Undo').click();
  await expect(body.locator('h2 + p + p img[alt="Revenue"]')).toHaveCount(1);
  await button(page.locator('.docs-format'), 'Redo').click();
  await saved(page);
  await documentAction(page, 'Markdown');
  const resultText = await source.inputValue();
  assert.equal(resultText.split(src).length, 2);
  assert.ok(resultText.includes(image) && resultText.indexOf(image) < resultText.indexOf('## Results'));
  await source.fill('Before ' + image + ' after\n\nSecond paragraph');
  await saved(page);
  await button(page.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(img).toBeVisible();
  await body.focus();
  await body
    .locator('p')
    .first()
    .evaluate((p) => globalThis.getSelection().selectAllChildren(p));
  await expect(button(page.locator('.docs-selection'), 'Bold')).toBeVisible();
  await expect(button(page.locator('.docs-selection'), 'Inline code')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.docs-selection')).toBeHidden();
  const second = body.locator('p').last();
  const end = await second.boundingBox();
  const inline = { dataTransfer, clientX: end.x + 20, clientY: end.y + 12 };
  await img.dispatchEvent('dragstart', { dataTransfer });
  await second.dispatchEvent('dragover', inline);
  await expect(guide).toHaveAttribute('data-inline', '');
  await second.dispatchEvent('drop', inline);
  await img.dispatchEvent('dragend', { dataTransfer });
  await expect(second.locator('img[alt="Revenue"]')).toHaveCount(1);
  await expect(img).toHaveCount(1);
  const first = body.locator('p').first();
  const dest = await first.boundingBox();
  const copy = { dataTransfer, clientX: dest.x + 20, clientY: dest.y + 12, ctrlKey: true, altKey: true };
  await img.dispatchEvent('dragstart', copy);
  await first.dispatchEvent('dragover', copy);
  await expect(guide).toBeVisible();
  await first.dispatchEvent('drop', copy);
  await second.locator('img[alt="Revenue"]').dispatchEvent('dragend', copy);
  await expect(img).toHaveCount(2);
  await button(page.locator('.docs-format'), 'Undo').click();
  await expect(img).toHaveCount(1);
  await expect(second.locator('img[alt="Revenue"]')).toHaveCount(1);
  await saved(page);
  result.checks.push('Image drag preview, cancel, exact block placement, undo and alt/title-preserving Markdown');
}
async function editorFlow() {
  const page = await signIn(),
    body = editor(page),
    strip = page.locator('.docs-format'),
    bar = page.locator('.docs-selection'),
    source = page.locator('.docs-source');
  const shot = (name) => page.screenshot({ path: path.join(reports, 'flow-' + name + '.png'), animations: 'disabled' });
  const visual = () => button(page.locator('.docs-page main > header'), 'Visual editor').click();
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await createResource(page, 'New document');
  await body.click();
  await page.keyboard.type('# Original');
  await saved(page);
  await createResource(page, 'New document');
  await body.click();
  await page.keyboard.type('# Editor');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- apples');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('plain text');
  const paragraph = body.locator(':scope > p').filter({ hasText: 'plain text' });
  await expect(paragraph).toHaveCount(1);
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('```C++');
  await page.keyboard.press('Enter');
  await page.keyboard.type('const x = 1');
  await expect(body.locator('pre[data-language="C++"] code')).toHaveText('const x = 1');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('```');
  await page.keyboard.press('Enter');
  await page.keyboard.type('echo test');
  await expect(body.locator('pre')).toHaveCount(2);
  await paragraph.evaluate((p) => globalThis.getSelection().setBaseAndExtent(p.firstChild, 0, p.firstChild, 5));
  for (const key of ['Bold', 'Italic', 'Strikethrough', 'Inline code', 'Copy', 'Add comment', 'Edit with Redi'])
    await expect(button(bar, key)).toBeInViewport();
  await shot('selection');
  await button(bar, 'Bold').click();
  await expect(paragraph.locator('strong')).toHaveText('plain');
  await expect(button(bar, 'Bold')).toHaveAttribute('aria-pressed', 'true');
  await button(bar, 'Bold').click();
  await expect(paragraph.locator('strong')).toHaveCount(0);
  await page.keyboard.press('Alt+F10');
  await expect(button(bar, 'Bold')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(button(bar, 'Italic')).toBeFocused();
  await button(bar, 'Writing tools').focus();
  await page.keyboard.press('Enter');
  await expect(button(bar, 'Polish')).toBeInViewport();
  await page.keyboard.press('ArrowRight');
  await expect(button(bar, 'Polish')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(body).toBeFocused();
  await expect(bar).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await saved(page);
  await documentAction(page, 'Markdown');
  await expect(source).toHaveValue(/```C\+\+/);
  const fixture = [
    '# Quarterly review',
    '',
    'Team **brief** and [documentation](https://example.org).',
    '',
    '| Market | Units |',
    '| :--- | ---: |',
    '| North | 12 |',
    '| South \\| East | `42` |',
    '',
    '~~~ts title="demo"',
    'let x = 1',
    '~~~',
    '',
    '## Follow-up',
    '',
    'Notes for Friday.',
  ].join('\n');
  await source.fill(fixture);
  await saved(page);
  await visual();
  const table = body.locator('table');
  await expect(table.locator('tr')).toHaveCount(3);
  await table.locator('th').first().click();
  await expect(button(strip, 'Insert row above')).toBeDisabled();
  await expect(button(strip, 'Delete row')).toBeDisabled();
  await table.locator('td').nth(1).click();
  await expect(table.locator('.docs-current-cell')).toHaveText('12');
  await shot('table');
  await button(strip, 'Insert row below').click();
  await expect(table.locator('tr')).toHaveCount(4);
  await expect(table.locator('tr').nth(2).locator('td').last()).toHaveCSS('text-align', 'right');
  await button(strip, 'Insert column right').click();
  await expect(table.locator('th')).toHaveCount(3);
  await table.locator('td').nth(2).click();
  await button(strip, 'Center').click();
  await expect(table.locator('th').last()).toHaveCSS('text-align', 'center');
  await button(strip, 'Delete column').click();
  await expect(table.locator('th')).toHaveCount(2);
  await table.locator('tr').nth(2).locator('td').first().click({ button: 'right' });
  const menu = page.locator('[data-context-menu-kind="docs-editor"]');
  await expect(menu.getByRole('menuitem', { name: 'Delete row' })).toBeVisible();
  await expect(menu).toHaveAttribute('data-floating-presence', 'open');
  await expect(menu).toHaveCSS('opacity', '1');
  await expect(table.locator('tr').nth(2).locator('td').first()).toHaveClass(/docs-menu-cell/);
  await shot('table-menu');
  await menu.getByRole('menuitem', { name: 'Delete row' }).click();
  await expect(table.locator('tr')).toHaveCount(3);
  await table.locator('td').nth(2).click();
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => globalThis.getSelection().toString())).toBe('42');
  await page.keyboard.press('Tab');
  await expect(table.locator('tr')).toHaveCount(4);
  await page.keyboard.type('West');
  await expect(table.locator('tr').last()).toContainText('West');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 790 });
  await expect(button(strip, 'Insert row below')).toBeInViewport();
  await shot('compact');
  await page.setViewportSize({ width: 1440, height: 940 });
  await body.locator('pre code').click();
  await body
    .locator('pre code')
    .evaluate((el) => globalThis.getSelection().collapse(el.firstChild, el.textContent.length));
  await page.keyboard.type(';');
  await saved(page);
  await documentAction(page, 'Markdown');
  const markup = await source.inputValue();
  assert.ok(
    markup.includes('title="demo"') &&
      markup.includes('let x = 1;') &&
      markup.includes('South \\| East') &&
      markup.includes('`42`') &&
      markup.includes('Team **brief** and [documentation](https://example.org).'),
    markup,
  );
  await visual();
  await expect(table.locator('td').last()).toHaveCSS('text-align', 'right');
  await expect(table).toContainText('South | East');
  result.checks.push(
    'List exit, fenced code and metadata, selection marks and shortcuts, GFM table structure, alignment and Markdown round-trip',
  );
  await saved(page);
  const events = await page.evaluateHandle(() => {
    const log = [];
    const root = globalThis.document.querySelector('.docs-page');
    const observer = new globalThis.MutationObserver((ms) => {
      for (const m of ms)
        if (m.target.matches?.('.docs-row') && m.attributeName === 'disabled') log.push('disabled');
        else if (m.target.matches?.('.docs-status') && m.target.textContent !== 'Saved') log.push(m.target.textContent);
    });
    observer.observe(root, { attributes: true, childList: true, subtree: true });
    let frame;
    const sample = () => {
      if (!root.querySelector('.docs-format') || !root.querySelector('.docs-body .ProseMirror h1'))
        log.push('empty frame');
      frame = globalThis.requestAnimationFrame(sample);
    };
    sample();
    return { log, observer, stop: () => globalThis.cancelAnimationFrame(frame) };
  });
  const row = page.locator('.docs-row').filter({ hasText: 'Original' });
  const identity = await row.elementHandle();
  const before = await row.boundingBox();
  await row.click();
  await expect(body.locator('h1')).toHaveText('Original');
  await expect(strip).toBeVisible();
  await expect(page.locator('.docs-status')).toHaveText('Saved');
  assert.deepEqual(
    await events.evaluate(({ log, observer, stop }) => {
      stop();
      observer.disconnect();
      return log;
    }),
    [],
  );
  assert.ok(await identity.evaluate((el) => el.isConnected));
  assert.deepEqual(await row.boundingBox(), before);
  await page.locator('.docs-row').filter({ hasText: 'Quarterly review' }).click();
  await expect(table).toContainText('West');
  await expect(body.locator('pre')).toContainText('let x = 1;');
  result.checks.push(
    'Switching between documents keeps document rows mounted and stable without transient disabled state',
  );
  await documentAction(page, 'Markdown');
  const uneven = '| A | B |\n| --- | --- |\n| x | y | z |\n| q |';
  await source.fill(uneven);
  await saved(page);
  await visual();
  await table.locator('td').last().click();
  await documentAction(page, 'Markdown');
  await expect(source).toHaveValue(uneven);
  const pair =
    '| Alpha | Price |\n| --- | --- |\n| A | 10 |\n\n| Beta | Price |\n| --- | --- |\n| B | [Link](https://example.org) |';
  await source.fill(pair);
  await saved(page);
  await visual();
  await table.first().locator('td').first().click();
  await table.last().locator('a').click({ button: 'right' });
  await expect(table.last().locator('.docs-menu-cell')).toHaveText('Link');
  await expect(menu.getByRole('menuitem', { name: 'Delete row' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Insert column right' }).click();
  await expect(table.last().locator('th')).toHaveCount(3);
  await expect(table.first().locator('th')).toHaveCount(2);
  await expect(table.locator('.docs-menu-cell')).toHaveCount(0);
  await saved(page);
  result.checks.push('Ragged GFM source preservation and precise context actions across two tables');
  await imageFlow(page);
  await page.context().close();
}
async function writingContext() {
  const page = await signIn();
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await createResource(page, 'New document');
  const body = editor(page),
    side = page.locator('.docs-writing-chat'),
    comments = page.locator('.docs-discussions');
  const input = side.locator('textarea');
  await body.click();
  await page.keyboard.type('# Launch plan');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Review the beta on Friday.');
  await saved(page);
  const shot = (name) =>
    page.screenshot({ path: path.join(reports, 'writing-' + name + '.png'), animations: 'disabled' });
  const paragraph = body.locator('p');
  const pick = async () => {
    await body.focus();
    await paragraph.evaluate((p) => globalThis.getSelection().setBaseAndExtent(p.firstChild, 7, p.firstChild, 15));
    await expect(page.locator('.docs-selection')).toBeVisible();
    await paragraph.click({ button: 'right', position: { x: 92, y: 10 } });
  };
  await pick();
  const menu = page.locator('[data-context-menu-kind="docs-editor"]');
  await expect(menu).toHaveAttribute('data-floating-presence', 'open');
  await expect(menu).toBeVisible();
  await expect(menu).toBeFocused();
  await expect(menu.getByRole('menuitem', { name: 'Redo' })).toHaveCount(0);
  await shot('menu');
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(body).toBeFocused();
  await pick();
  await menu.getByRole('menuitem', { name: 'Bold', exact: true }).click();
  await expect(paragraph.locator('strong')).toHaveText('the beta');
  await button(page.locator('.docs-format'), 'Undo').click();
  await expect(paragraph.locator('strong')).toHaveCount(0);
  await pick();
  await expect(menu).toBeFocused();
  await expect(page.locator('.floe-context-actions:visible,.docs-selection:visible')).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Redo' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Add comment' }).click();
  await expect(comments.locator('.docs-anchor')).toHaveText('the beta');
  const field = comments.getByRole('textbox');
  await expect(field).toBeFocused();
  await expect(button(comments, 'Add comment').locator('svg')).toBeVisible();
  await shot('comment');
  await field.fill('Should we include the pilot group?');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 760 });
  await expect(button(comments, 'Add comment')).toBeInViewport();
  await shot('comment-mobile');
  await button(comments, 'Resolved · 0').click();
  await expect(comments.locator('.docs-empty-discussions')).toBeVisible();
  await button(comments, 'Open · 0').click();
  await expect(field).toHaveValue('Should we include the pilot group?');
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.emulateMedia({ colorScheme: 'light' });
  await field.press('Control+Enter');
  await expect(comments.locator('.docs-comment')).toContainText('Should we include');
  await shot('thread');
  await button(comments, 'Close').click();
  await expect(comments).toHaveCount(0);
  await expect(page.locator('.docs-open-comments')).toBeFocused();
  await page.locator('.docs-open-comments').click();
  await button(comments, 'Resolved · 0').click();
  await button(comments, 'Open · 1').click();
  await comments.locator('.docs-more-replies').click();
  await expect(field).toBeFocused();
  await field.fill('Let me check.');
  await comments.locator('.docs-thread-head .docs-anchor').click();
  await expect(field).toHaveCount(0);
  await comments.locator('.docs-more-replies').click();
  await expect(field).toHaveValue('Let me check.');
  await field.press('Escape');
  await expect(page.locator('.docs-open-comments')).toBeFocused();
  await expect(comments).toHaveCount(0);
  await pick();
  await menu.getByRole('menuitem', { name: /Redi/ }).click();
  await expect(side.locator('.docs-compose .docs-passage')).toHaveText('the beta');
  await expect(side.locator('.docs-compose button[aria-pressed]')).toHaveCount(0);
  await input.fill('When is the beta review?');
  await shot('attachment');
  await button(side, 'Remove selection').click();
  await expect(side.locator('.docs-passage')).toHaveCount(0);
  await expect(input).toHaveValue('When is the beta review?');
  await paragraph.dblclick({ position: { x: 25, y: 10 } });
  await expect(side.locator('.docs-attached .docs-passage')).toHaveText(/Review/);
  await expect(body).toBeFocused();
  await input.press('Escape');
  await expect(side).not.toBeVisible();
  await page.locator('.docs-ask').click();
  await expect(side.locator('.docs-attached .docs-passage')).toHaveText(/Review/);
  await expect(input).toHaveValue('When is the beta review?');
  await button(side, 'Remove selection').click();
  await input.press('Escape');
  await expect(side).not.toBeVisible();
  await page.locator('.docs-ask').click();
  await expect(input).toHaveValue('When is the beta review?');
  await expect(side.locator('.docs-passage')).toHaveCount(0);
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Invite the team.');
  await saved(page);
  await expect(input).toHaveValue('When is the beta review?');
  await input.press('Enter');
  await expect(side.locator('.docs-answer strong')).toHaveText('Friday');
  assert.ok(JSON.stringify(requests.at(-1)).includes('Invite the team.'));
  await button(side, 'Close').click();
  await expect(side).not.toBeVisible();
  await paragraph.click();
  await page.keyboard.press('Shift+F10');
  await expect(menu.getByRole('menuitem', { name: 'Copy', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(body).toBeFocused();
  await documentAction(page, 'Markdown');
  const source = page.locator('.docs-source');
  await source.focus();
  await source.evaluate((n) => n.setSelectionRange(n.value.indexOf('Friday'), n.value.indexOf('Friday') + 6));
  await source.press('Shift+F10');
  await expect(menu.getByRole('menuitem', { name: 'Bold' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: /Redi/ }).click();
  await expect(side.locator('.docs-passage')).toHaveText('Friday');
  await button(side, 'Close').click();
  await saved(page);
  await page.evaluate(() => globalThis.localStorage.setItem('redeven_ui_language_preference', 'zh-CN'));
  await page.reload();
  await navigate(page, '文档');
  await expect(paragraph).toBeVisible();
  await pick();
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('data-floating-presence', 'open');
  await shot('menu-zh');
  await menu.getByRole('menuitem', { name: /Redi/ }).click();
  await expect(input).toBeFocused();
  await input.fill('翻译成英文');
  await shot('attachment-zh');
  await page.keyboard.press('Escape');
  await expect(side).not.toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await pick();
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('data-floating-presence', 'open');
  await shot('menu-dark');
  await menu.getByRole('menuitem', { name: '添加评论' }).click();
  await expect(field).toBeFocused();
  await field.fill('发布前再确认一次。');
  await shot('comment-zh');
  await page.context().close();
  result.checks.push(
    'Context-aware pointer and keyboard actions, quoted discussion and removable writing context follow the saved draft',
  );
}
async function writingDesk() {
  const page = await signIn();
  const main = page.locator('.docs-page > main');
  const open = main.locator('.docs-ask');
  const library = button(main, 'Document library');
  const side = page.locator('.docs-page .docs-redi');
  const body = editor(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await createResource(page, 'New document');
  await documentAction(page, 'Markdown');
  await page
    .locator('.docs-source')
    .fill(
      '# Product launch\n\n## Goals\n\nDefine our launch audience and agree on the success metrics.\n\n## Timeline\n\nReview the beta on Friday.\n\n## Next steps\n\n- Invite the pilot group\n- Collect feedback',
    );
  await saved(page);
  await button(main, 'Visual editor').click();
  await expect(body.locator('h2')).toHaveCount(3);
  const shot = async (name) =>
    page.screenshot({ path: path.join(reports, 'desk-' + name + '.png'), animations: 'disabled' });
  const motion = async (trigger) => {
    await main.evaluate((n) => {
      const box = n.getBoundingClientRect();
      n.dataset.startX = String(box.left);
      n.dataset.startWidth = String(box.width);
    });
    await trigger.click();
    return main.evaluate(async (n) => {
      const start = [Number(n.dataset.startX), Number(n.dataset.startWidth)];
      const samples = [];
      for (let i = 0; i < 30; i++) {
        await new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
        const box = n.getBoundingClientRect();
        samples.push([box.left, box.width]);
        if (
          i > 2 &&
          !n.parentElement
            .getAnimations({ subtree: true })
            .some((a) => a.effect?.getTiming().iterations === 1 && a.playState === 'running')
        )
          break;
      }
      const end = samples.at(-1);
      return {
        start,
        end,
        intermediate: samples.some((sample) =>
          sample.some((v, i) => Math.abs(v - start[i]) > 1 && Math.abs(v - end[i]) > 1),
        ),
      };
    });
  };
  result.deskMotion = [await motion(library), await motion(library), await motion(open)];
  await expect(side).toBeVisible();
  await shot('redi');
  result.deskMotion.push(await motion(button(side, 'Close')));
  await expect(side).not.toBeVisible();
  assert.ok(
    result.deskMotion.every((sample) => sample.intermediate),
    JSON.stringify(result.deskMotion),
  );
  await expect(open.locator('.redeven-redi-icon')).toBeVisible();
  await library.evaluate(async (node) => {
    node.click();
    await new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)));
    node.click();
  });
  await expect(library).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.docs-page > aside')).toBeInViewport({ ratio: 0.99 });
  const handle = page.locator('.docs-block-action');
  const menu = page.locator('.docs-block-menu');
  const paragraph = body.locator('p').filter({ hasText: 'Review the beta' });
  await button(main, 'Outline').click();
  await expect(main.locator('.docs-outline')).toBeVisible();
  await shot('outline');
  await paragraph.hover();
  await handle.click();
  await expect(button(menu, 'Paragraph')).toHaveAttribute('aria-pressed', 'true');
  await shot('block');
  await button(menu, 'Heading 3').click();
  await expect(body.locator('h3')).toHaveText('Review the beta on Friday.');
  await button(main, 'Undo').click();
  await expect(paragraph).toBeVisible();
  await paragraph.click();
  await page.keyboard.press('Alt+F9');
  await expect(button(menu, 'Edit with Redi')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(body).toBeFocused();
  const onBlock = async (label) => {
    await paragraph.hover();
    await handle.click();
    await button(menu, label).click();
  };
  await onBlock('Duplicate block');
  await expect(paragraph).toHaveCount(2);
  await paragraph.last().hover();
  await handle.click();
  await button(menu, 'Delete block').click();
  await expect(paragraph).toHaveCount(1);
  await onBlock('Insert below');
  await page.keyboard.insertText('Save the date.');
  await expect(body.locator('p').filter({ hasText: 'Save the date.' })).toHaveCount(1);
  await saved(page);
  await button(main.locator('.docs-outline'), 'Close').click();
  await expect(main.locator('.docs-outline')).toHaveCount(0);
  await onBlock('Add comment');
  const discussion = page.locator('.docs-discussions');
  await expect(discussion.locator('.docs-anchor')).toHaveText('Review the beta on Friday.');
  await button(discussion, 'Close').click();
  await expect(discussion).toHaveCount(0);
  await onBlock('Edit with Redi');
  await expect(side.locator('.docs-passage')).toHaveText('Review the beta on Friday.');
  const input = side.locator('textarea');
  await input.fill('Suggest a clearer deadline.');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  await shot('selection');
  await input.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  await expect(input).toHaveValue('Suggest a clearer deadline.');
  await page.setViewportSize({ width: 390, height: 820 });
  await expect(side).toBeInViewport({ ratio: 0.98 });
  await shot('compact');
  await input.press('Escape');
  await expect(side).not.toBeVisible();
  await expect(body).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 940 });
  await expect(page.locator('.docs-page > aside')).toBeInViewport();
  assert.equal((await motion(library)).intermediate, false);
  assert.equal((await motion(open)).intermediate, false);
  await expect(input).toBeFocused();
  await input.fill('When is the beta review?');
  await input.press('Enter');
  await expect(side.locator('.docs-answer strong')).toHaveText('Friday');
  await expect(side.locator('.docs-answer img')).toHaveCount(0);
  await shot('answer');
  await page.evaluate(() => globalThis.localStorage.setItem('redeven_ui_language_preference', 'zh-CN'));
  await page.reload();
  await navigate(page, '文档');
  await expect(paragraph).toBeVisible();
  await button(main, '文档大纲').click();
  await paragraph.hover();
  await handle.click();
  await expect(button(menu, '在下方插入')).toBeVisible();
  await shot('zh');
  await button(menu, '与 Redi 协作').click();
  await expect(input).toBeFocused();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1550, height: 940 });
  await expect(side.locator('.docs-passage')).toHaveText('Review the beta on Friday.');
  await shot('zh-redi');
  await input.press('Escape');
  await expect(side).not.toBeVisible();
  await body.locator('h2').first().hover();
  await handle.click();
  await button(menu, '与 Redi 协作').click();
  await expect(side.locator('.docs-passage')).toHaveText('Goals');
  const long = body.locator('p').filter({ hasText: 'Define our launch' });
  await long.hover();
  await handle.click();
  await button(menu, '与 Redi 协作').click();
  const attached = side.locator('.docs-attachment-preview');
  await expect(attached).toBeEnabled();
  await attached.click();
  await expect(attached).toHaveAttribute('aria-expanded', 'true');
  await expect(side.locator('.docs-passage')).toHaveText(
    'Define our launch audience and agree on the success metrics.',
  );
  await expect(side.locator('.docs-send')).toBeInViewport();
  await shot('long');
  result.checks.push(
    'Block formatting, undo, keyboard return, insertion, duplication, deletion, exact Redi selection, reduced motion and compact handoff',
  );
  await page.close();
  result.checks.push('Animated library and Redi opening and closing, native Redi identity');
}
async function writingFocus(page) {
  const body = editor(page);
  const title = page.locator('.docs-title');
  const scroll = page.locator('.docs-scroll');
  const inspect = async (control, name) => {
    await expect(control).toBeFocused();
    const appearance = await control.evaluate((node) => {
      const css = globalThis.getComputedStyle(node);
      return { outline: css.outlineStyle, shadow: css.boxShadow, caret: css.caretColor, height: node.clientHeight };
    });
    result.writingFocus ??= {};
    result.writingFocus[name] = appearance;
    await page.screenshot({ path: path.join(reports, 'writing-' + name + '.png'), animations: 'disabled' });
    assert.equal(appearance.shadow, 'none');
    assert.equal(appearance.outline, 'none');
    assert.notEqual(appearance.caret, 'rgba(0, 0, 0, 0)');
  };
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await title.press('Enter');
  await inspect(body, 'empty');
  await title.click();
  const box = await scroll.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 44);
  await expect(body).toBeFocused();
  await page.keyboard.insertText('First paragraph');
  await expect(body).toHaveText('First paragraph');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await inspect(body, 'typing');
  // macOS WebKit includes buttons in sequential navigation with Option+Tab.
  const tab = process.platform === 'darwin' && browser.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press('Shift+' + tab);
  await expect(page.locator('.docs-format button:focus-visible')).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press(tab);
  await expect(body).toBeFocused();
  await documentAction(page, 'Markdown');
  const source = page.locator('.docs-source');
  await expect(source).toHaveValue(/First paragraph/);
  await source.click();
  await inspect(source, 'markdown');
  await source.fill('');
  await button(page.locator('.docs-page main > header'), 'Visual editor').click();
  await page.setViewportSize({ width: 390, height: 820 });
  await body.click();
  await expect(body).toHaveText('');
  await inspect(body, 'compact');
  await button(page.locator('.docs-page main > header'), 'Document library').click();
  await expect(page.locator('.docs-page > aside')).toBeVisible();
  await page.locator('.docs-row[aria-current="page"]').click();
  await expect(body).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 940 });
  result.checks.push(
    'Frameless writing with keyboard entry, blank page clicks, visible toolbar focus and Markdown round-trip',
  );
}
async function libraryTree() {
  const page = await signIn(),
    side = page.locator('.docs-page > aside');
  const shot = async (name) => {
    await page.evaluate(async () => {
      await globalThis.document.fonts.ready;
      await Promise.allSettled(
        globalThis.document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations === 1)
          .map((a) => a.finished),
      );
    });
    await page.screenshot({ path: path.join(reports, 'tree-' + name + '.png'), animations: 'disabled' });
  };
  await createResource(page, 'New document');
  await editor(page).click();
  await page.keyboard.type('# First heading');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Details');
  await saved(page);
  const title = page.locator('.docs-title');
  await expect(title).toHaveValue('First heading');
  await expect(side.locator('.docs-row')).toHaveAttribute('title', 'First heading');
  await button(page, 'Share').click();
  await button(dialog(page), 'Create code').click();
  const invite = await dialog(page).getByRole('textbox').inputValue();
  assert.ok(invite);
  await page.keyboard.press('Escape');
  const guest = await signIn();
  await button(guest, 'Join with code').click();
  await expect(dialog(guest)).toHaveAttribute('aria-modal', 'false');
  await dialog(guest).getByRole('textbox').fill(invite);
  await button(dialog(guest), 'Join with code').click();
  await expect(dialog(guest)).toHaveCount(0);
  await expect(guest.locator('.docs-title')).toHaveValue('First heading');
  await guest.context().close();
  last = page;
  const folder = button(side, 'Design'),
    nested = side.getByRole('group', { name: 'Design' });
  await button(side, 'New folder').click();
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'false');
  const name = dialog(page).getByRole('textbox', { name: 'Folder name' });
  await expect(name).toBeFocused();
  await name.fill('Design');
  await shot('folder');
  await name.press('Enter');
  await expect(folder).toBeFocused();
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await expect(side.locator('.docs-row')).toHaveCount(1);
  await button(side, 'All documents').click();
  await folder.hover();
  await button(side, 'Create · Design').click();
  await expect(dialog(page)).toContainText('Design');
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'false');
  await button(dialog(page), 'New document').click();
  await expect(title).toHaveValue('');
  await documentAction(page, 'Markdown');
  await page.locator('.docs-source').fill('## **Launch** plan\n\nShip the first release.');
  await saved(page);
  await expect(title).toHaveValue('Launch plan');
  await title.fill('Design review');
  await page.locator('.docs-source').fill('# Changes\n\nReview the release plan.');
  await saved(page);
  await expect(title).toHaveValue('Design review');
  await page.reload();
  await navigate(page);
  await expect(nested.locator('.docs-row')).toHaveAttribute('title', 'Design review');
  await expect(title).toHaveValue('Design review');
  await folder.press('ArrowLeft');
  await expect(nested).toHaveCount(0);
  await expect(side.locator('.docs-row')).toContainText('First heading');
  await typeFilter(page, 'Text documents');
  await expect(side.locator('.docs-row')).toHaveCount(2);
  await expect(side.locator('.docs-file-place')).toHaveText('Design');
  await typeFilter(page, 'All types');
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await folder.press('ArrowLeft');
  await folder.press('ArrowRight');
  await folder.press('ArrowRight');
  await expect(nested.locator('.docs-row')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(folder).toBeFocused();
  await side.locator('.docs-row').filter({ hasText: 'First heading' }).click();
  await page.mouse.move(420, 320);
  await shot('light');
  const action = button(side, 'Organize document · First heading');
  await action.press('Enter');
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'false');
  await expect(button(dialog(page), 'Add to favorites')).toBeFocused();
  await shot('move');
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  await action.click();
  await button(dialog(page), 'Design').click();
  await expect(nested.locator('.docs-row')).toHaveCount(2);
  await expect(nested.locator('.docs-row[aria-current]')).toBeFocused();
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 730 });
  await button(page.locator('.docs-page main > header'), 'Document library').click();
  await button(side, 'Edit folder · Design').click();
  await expect(dialog(page)).toBeInViewport({ ratio: 0.99 });
  await shot('compact');
  await page.keyboard.press('Escape');
  await page.evaluate(() => globalThis.localStorage.setItem('redeven_ui_language_preference', 'zh-CN'));
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await navigate(page, '文档');
  await expect(nested.locator('.docs-row')).toHaveCount(2);
  await expect(title).toHaveValue('First heading');
  await shot('zh');
  await page.context().close();
  result.checks.push(
    'Heading defaults across editors and sign-ins, explicit name protection and anchored invitations',
    'Folder tree disclosure and focus, adjacent file actions, narrow dialogs and reload in Chinese',
  );
}
async function workspacePolish() {
  const page = await signIn();
  const main = page.locator('.docs-page > main');
  const capture = async (kind) => {
    for (const [width, height] of [
      [1440, 940],
      [1024, 768],
      [390, 820],
    ]) {
      await page.emulateMedia({
        colorScheme: width === 1024 ? 'light' : 'dark',
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      });
      await page.setViewportSize({ width, height });
      await expect(main).toBeVisible();
      await page.evaluate(async () => {
        await globalThis.document.fonts.ready;
        await new Promise((r) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(r)));
      });
      await page.screenshot({ path: path.join(reports, kind + '-' + width + '.png'), animations: 'disabled' });
      if (kind === 'grid')
        await expect(page.locator('[data-cell="E3"]')).toBeInViewport({ ratio: 0.98, timeout: 1800 });
      const layout = await main.evaluate((root, kind) => {
        const box = (s) => root.querySelector(s).getBoundingClientRect();
        const rect = root.getBoundingClientRect();
        const strip = root.querySelector(kind === 'notes' ? '.docs-format' : '.sheets-tools');
        const nav = root.parentElement.querySelector('aside');
        const first = nav.querySelector('.docs-entry');
        return {
          header: Math.round(box('header').height),
          toolbar: Math.round(strip.getBoundingClientRect().height),
          contentTop: Math.round(box(kind === 'notes' ? '.ProseMirror' : '.sheets-grid').top - rect.top),
          sidebar: nav.clientWidth,
          firstFile: first ? Math.round(first.getBoundingClientRect().top - rect.top) : 0,
          row: first?.clientHeight,
          overflow: Math.max(strip.scrollWidth - strip.clientWidth, root.scrollWidth - root.clientWidth),
        };
      }, kind);
      (result.workspaceLayout ??= {})[kind + width] = layout;
      if (width === 390) {
        const more = button(main, 'More tools');
        await more.click();
        const panel = page.locator('.docs-command-panel');
        await expect(button(panel, kind === 'grid' ? 'Find and replace' : 'Quote')).toBeVisible();
        await page.keyboard.press('End');
        await expect(panel.locator('button:enabled').last()).toBeFocused();
        await page.screenshot({ path: path.join(reports, kind + '-overflow.png'), animations: 'disabled' });
        await page.keyboard.press('Escape');
        await expect(more).toBeFocused();
        if (kind === 'grid') {
          const files = button(main, 'Import and export');
          await files.press('Enter');
          await expect(button(main, 'Import Excel workbook')).toBeFocused();
          await page.keyboard.press('ArrowDown');
          await expect(button(main, 'Download Excel workbook')).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(files).toBeFocused();
          await more.click();
          await button(panel, 'Highlight cells').click();
          await expect(page.locator('[data-cell="E3"]')).toHaveClass(/is-tinted/);
          await button(main, 'Undo').click();
          await expect(page.locator('[data-cell="E3"]')).not.toHaveClass(/is-tinted/);
        } else {
          await documentAction(page, 'Outline');
          await expect(main.locator('.docs-outline')).toBeVisible();
          await button(main.locator('.docs-outline'), 'Close').click();
          await expect(main.locator('.docs-outline')).toHaveCount(0);
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 940 });
  };
  await createResource(page, 'New dashboard');
  await expect(dialog(page).locator('.docs-board-start')).toBeVisible();
  await button(dialog(page), 'New spreadsheet').click();
  await page.locator('.docs-book-title').fill('Studio bookings');
  await page.locator('.sheets-tools input[type=file]').setInputFiles({
    name: 'Bookings.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Market,Channel,January,February,March,Target\nNorth,Partner,12450,15800,17200,18000\nSouth,Direct,8800,10400,11600,12500\nEast,Partner,6800,7140,8360,9800\nWest,Direct,7900,8460,9350,11000',
    ),
  });
  await expect(page.locator('[data-cell="F5"]')).toHaveText('11000');
  await page.locator('[data-cell="E3"]').click();
  await saved(page);
  await capture('grid');
  await createResource(page, 'New document');
  // Exercise an automatically restored document, not only a freshly selected one.
  await page.reload();
  await navigate(page);
  await expect(editor(page)).toBeVisible();
  await writingFocus(page);
  await page.locator('.docs-title').fill('Quarterly review');
  await page.locator('.docs-title').press('Enter');
  await expect(editor(page)).toBeFocused();
  await documentAction(page, 'Markdown');
  await page
    .locator('.docs-source')
    .fill(
      '## Studio bookings\n\nMarch closed with **46,510 bookings** across four markets. North led the quarter, with East recording the fastest growth in March.\n\n| Market | February | March | Target |\n| --- | ---: | ---: | ---: |\n| North | 15,800 | 17,200 | 18,000 |\n| South | 10,400 | 11,600 | 12,500 |\n| East | 7,140 | 8,360 | 9,800 |\n| West | 8,460 | 9,350 | 11,000 |\n\n## Next steps\n\n- [x] Reconcile partner bookings\n- [ ] Review the April targets with regional leads',
    );
  await button(page.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(editor(page)).toContainText('April targets');
  await saved(page);
  await capture('notes');
  for (const [kind, metrics] of Object.entries(result.workspaceLayout)) {
    assert.ok(
      metrics.contentTop <= 120 && metrics.header <= 48 && metrics.toolbar <= 42 && metrics.overflow <= 1,
      kind + JSON.stringify(metrics),
    );
    if (metrics.sidebar) assert.ok(metrics.firstFile <= 230 && metrics.row <= 56, JSON.stringify(metrics));
  }
  const docs = page.locator('.docs-page');
  await expect(docs.locator('.docs-row .docs-file-art[data-kind="document"]')).toHaveCount(1);
  await expect(docs.locator('.docs-row .docs-file-art[data-kind="workbook"]')).toHaveCount(1);
  await button(main, 'Document library').click();
  await expect(page.locator('.docs-page > aside')).toBeHidden();
  await button(main, 'Document library').click();
  await expect(page.locator('.docs-page > aside')).toBeVisible();
  await button(page.locator('.docs-page > aside'), 'Create').click();
  await expect(button(page.locator('.docs-command-panel'), 'New document')).toBeFocused();
  await page.screenshot({ path: path.join(reports, 'create-menu.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await libraryReview(page);
  await page.evaluate(() => globalThis.localStorage.setItem('redeven_ui_language_preference', 'zh-CN'));
  await page.reload();
  await navigate(page, '文档');
  await expect(editor(page)).toContainText('April targets');
  await page.screenshot({ path: path.join(reports, 'notes-zh.png'), animations: 'disabled' });
  await page.locator('.docs-row').filter({ hasText: 'Studio bookings' }).click();
  await page.getByRole('tab', { name: 'Sheet2' }).click();
  await expect(page.locator('[data-cell="F5"]')).toHaveText('11000');
  await page.screenshot({ path: path.join(reports, 'grid-zh.png'), animations: 'disabled' });
  await page.context().close();
  result.checks.push(
    'Typed file artwork, overflow actions, Undo, header focus, keyboard return, Chinese titles and panels',
  );
  result.checks.push('Document and workbook title, single toolbar, usable library and first content at three widths');
}
async function businessAnalysis() {
  const a = await signIn(),
    modal = dialog(a),
    side = a.locator('.docs-page > aside'),
    space = a.locator('.board-workspace');
  const shot = async (n) => {
    await a.mouse.move(400, 32);
    await a.screenshot({ path: path.join(reports, 'bi-' + n + '.png'), animations: 'disabled' });
  };
  async function book(name, rows, cell, value) {
    await createResource(a, 'New spreadsheet');
    await a.locator('.docs-book-title').fill(name);
    await a
      .locator('.sheets-tools input[type=file]')
      .setInputFiles({ name: name + '.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) });
    await expect(a.locator('[data-cell="' + cell + '"]')).toHaveText(value);
    await button(a, 'Rename sheet').click();
    await a.locator('.sheets-rename input').fill(name);
    await a.locator('.sheets-rename input').press('Enter');
    await saved(a);
  }
  await book('Territories', ['Zone,Market', 'N,North', 'S,South'], 'B3', 'South');
  await book('Directory', ['Customer,Area,Client', 'a,N,Indigo', 'b,S,Lumen', 'c,N,Iris'], 'C4', 'Iris');
  await book(
    'Bookings',
    [
      'Date,Account,Revenue,Profit',
      '2024-02-02,a,10000,1500',
      '2025-01-08,a,12000,3000',
      '2025-02-03,a,9000,1800',
      '2025-02-18,b,4000,1600',
      '2025-02-22,c,2000,1100',
    ],
    'D6',
    '1100',
  );
  await button(a.locator('.sheets-tools'), 'Data').click();
  await a.getByRole('menuitem', { name: 'New dashboard', exact: true }).click();
  const joins = modal.locator('.board-join');
  const bind = async (n, id, key) => {
    const entry = joins.nth(n);
    await entry.getByLabel('Linked workbook').selectOption({ label: id });
    await entry.getByLabel('Link another sheet').selectOption({ label: id });
    await entry.getByLabel('Match field').first().selectOption({ label: key });
  };
  await bind(0, 'Directory', 'Account');
  await button(modal, 'Add relationship').click();
  await bind(1, 'Territories', 'Area');
  await button(modal, 'Ranking').click();
  await modal.getByLabel('Date field').selectOption('1');
  await shot('relations');
  await button(modal, 'Preview').click();
  await expect(modal.locator('.board-kpi').first()).toContainText('15,000');
  await modal.locator('.board-name').fill('Monthly performance');
  await button(modal, 'Create dashboard').click();
  const total = space.locator('.board-kpi').first();
  await expect(total).toContainText('15,000');
  await expect(space.locator('.bi-comparisons').first()).toContainText('+50%');
  await expect(space.locator('.bi-comparisons').first()).toContainText('+25%');
  const date = button(space, 'Date');
  await date.click();
  await expect(button(modal, 'Latest month')).toBeFocused();
  await a.keyboard.press('Escape');
  await expect(date).toBeFocused();
  await date.click();
  await button(modal, 'All').click();
  await expect(total).toContainText('37,000');
  await date.click();
  await button(modal, 'Latest month').click();
  await expect(total).toContainText('15,000');
  await date.click();
  await modal.getByLabel('End date').fill('2025-02-17');
  await shot('date');
  await button(modal, 'Apply').click();
  await expect(total).toContainText('9,000');
  await date.click();
  await button(modal, 'Latest month').click();
  await expect(total).toContainText('15,000');
  await shot('periods');
  await space.locator('.board-rank button').filter({ hasText: 'North' }).click();
  await expect(total).toContainText('11,000');
  await space.getByLabel('Drill down by').selectOption('7');
  await expect(space.locator('.board-rank')).toContainText('Indigo');
  await space.locator('.board-rank button').filter({ hasText: 'Indigo' }).click();
  await expect(total).toContainText('9,000');
  await button(space, 'View records').click();
  await expect(space.locator('.bi-table tbody tr')).toHaveCount(1);
  await expect(space.locator('.bi-table tbody')).toContainText('Indigo');
  await shot('drill');
  await button(space, 'Drill up').click();
  await expect(total).toContainText('11,000');
  await button(space, 'View records').click();
  await button(space, 'Clear filter').click();
  await button(space, 'Edit dashboard').click();
  await button(space, 'Metrics').click();
  await button(modal, 'Add measure').click();
  const field = modal.locator('.board-metric').last();
  await field.locator('input').fill('Margin');
  await field.locator('select').last().selectOption('calculated');
  await field.locator('.board-expression select').first().selectOption('2');
  await field.locator('.board-expression select').last().selectOption('1');
  await field.getByLabel('Operator').selectOption('%');
  await shot('derived');
  await button(modal, 'Apply').click();
  await button(space, 'Add card').click();
  await button(modal, 'KPI').click();
  await modal.getByLabel('Metric', { exact: true }).selectOption('3');
  await button(modal, 'Apply').click();
  await button(space, 'Done').click();
  await saved(a);
  await expect(space.locator('.board-kpi').last()).toContainText('30%');
  await button(space, 'Generate with Redi').click();
  const prompt = modal.locator('textarea');
  await expect(prompt).toBeEditable();
  await prompt.fill('Replace the donut with a trend for bookings');
  await prompt.press('Enter');
  await expect(modal.locator('.bi-response')).toHaveCount(1);
  await expect(modal.locator('[data-kind="line"]')).toHaveCount(1);
  await prompt.fill('Keep that trend and add a client slicer');
  await prompt.press('Enter');
  await expect(modal.locator('.bi-response')).toHaveCount(2);
  await expect(modal.locator('.board-select')).toHaveCount(2);
  await expect(modal.locator('.board-kpi').last()).toContainText('30%');
  await shot('redi');
  await button(modal, 'View original').click();
  await expect(modal.locator('[data-kind="donut"]')).toHaveCount(1);
  await a.keyboard.press('Escape');
  await expect(space.locator('[data-kind="donut"]')).toHaveCount(1);
  await a.reload();
  await navigate(a);
  await button(space, 'Generate with Redi').click();
  await expect(modal.locator('.bi-response')).toHaveCount(2);
  await button(modal, 'Apply').click();
  await button(space, 'Done').click();
  await saved(a);
  await expect(space.locator('[data-kind="line"]')).toHaveCount(1);
  await expect(space.locator('.board-select')).toHaveCount(2);
  await expect(space.locator('.board-kpi').last()).toContainText('30%');
  assert.equal(result.biContext, true);
  await expect(space.locator('.board-tile[data-kind="line"] text').filter({ hasText: '02-03' })).toHaveCount(1);
  await button(space, 'More tools').click();
  await expect(button(modal, 'Version history')).toBeVisible();
  await shot('more');
  await a.keyboard.press('Escape');
  await expect(button(space, 'More tools')).toBeFocused();
  await button(space, 'Client').click();
  await modal.getByRole('searchbox').fill('Indig');
  await a.keyboard.press('Enter');
  await expect(total).toContainText('9,000');
  await button(space, 'Clear filter').click();
  await expect(total).toContainText('15,000');
  await shot('analysis');
  const geometry = async (name) => {
    const layout = await space.evaluate((el) => {
      const page = el.closest('.docs-page');
      const r = (selector) => el.querySelector(selector).getBoundingClientRect();
      const top = page.getBoundingClientRect().top;
      const title = page.querySelector('.docs-book-title'),
        ctx = el.ownerDocument.createElement('canvas').getContext('2d');
      const style = el.ownerDocument.defaultView.getComputedStyle(title);
      ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      return {
        contentTop: Math.round(r('.board-tile').top - top),
        headingHeight: Math.round(r('header').height),
        titleWidth: title.clientWidth,
        clip: title.scrollWidth - title.clientWidth,
        statusGap: Math.round(
          r('.docs-status').left -
            r('.docs-book-title').left -
            parseFloat(style.paddingLeft) -
            Math.min(
              ctx.measureText(title.value).width,
              title.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
            ),
        ),
        overflow: el.scrollWidth - el.clientWidth,
      };
    });
    (result.boardLayout ??= {})[name] = layout;
    return layout;
  };
  const desktop = await geometry('desktop');
  assert.ok(desktop.statusGap >= 0 && desktop.statusGap <= 24, JSON.stringify(desktop));
  assert.ok(desktop.contentTop <= 120 && desktop.clip <= 1, JSON.stringify(desktop));
  await a.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await a.setViewportSize({ width: 390, height: 820 });
  await expect(total).toBeVisible();
  assert.ok(await space.evaluate((el) => el.clientWidth + 1 >= el.scrollWidth));
  await shot('compact');
  const narrow = await geometry('narrow');
  assert.ok(narrow.contentTop <= 174 && narrow.overflow <= 1, JSON.stringify(narrow));
  await button(space, 'Client').click();
  await expect(modal.getByRole('searchbox')).toBeFocused();
  await modal.getByRole('searchbox').press('ArrowDown');
  await expect(button(modal, 'All')).toBeFocused();
  await a.keyboard.press('Escape');
  await expect(button(space, 'Client')).toBeFocused();
  await space.locator('.board-grid').click({ position: { x: 1, y: 1 } });
  await a.setViewportSize({ width: 1024, height: 768 });
  await shot('medium');
  const mid = await geometry('medium');
  assert.ok(mid.contentTop <= 130 && mid.overflow <= 1, JSON.stringify(mid));
  await a.setViewportSize({ width: 1440, height: 940 });
  await shot('dark');
  const titleField = space.locator('.docs-book-title');
  const tabs = await a.context().newPage();
  tabs.on('pageerror', (err) => errors.push([err.message]));
  await tabs.goto(a.url());
  await navigate(tabs);
  await tabs.locator('.docs-row').filter({ hasText: 'Territories' }).click();
  await tabs.getByRole('tab', { name: 'Territories' }).click();
  const changeHeader = async (name) => {
    await tabs.locator('[data-cell="B1"]').click();
    await tabs.locator('.sheets-formula').fill(name);
    await tabs.locator('.sheets-formula').press('Enter');
    await saved(tabs);
  };
  await changeHeader('New header');
  await expect(space.locator('.board-notice')).toBeVisible();
  await titleField.fill('Temporary title');
  await titleField.press('Enter');
  await expect(titleField).not.toBeFocused();
  await expect(space.locator('.docs-status')).toHaveAttribute('data-state', 'failed');
  await expect(titleField).toHaveValue('Temporary title');
  await expect(button(space, 'Try again')).toHaveCount(1);
  await expect(button(space, 'Data source')).toBeVisible();
  await shot('failed');
  await changeHeader('Market');
  await expect(total).toContainText('15,000');
  await button(space.locator('.docs-warning'), 'Try again').click();
  await saved(a);
  await tabs.close();
  await titleField.fill('Monthly performance');
  await titleField.press('Enter');
  await saved(a);
  await a.evaluate(() => localStorage.setItem('redeven_ui_language_preference', 'zh-CN'));
  await a.reload();
  await navigate(a, '文档');
  await side.locator('.docs-row').filter({ hasText: 'Monthly performance' }).click();
  await expect(total).toContainText('15,000');
  await expect(side.locator('.docs-row .docs-file-art[data-kind="dashboard"]')).toHaveCount(1);
  await shot('zh');
  await a.evaluate(() => localStorage.setItem('redeven_ui_language_preference', 'en-US'));
  await a.reload();
  await navigate(a);
  await expect(total).toContainText('15,000');
  await button(space, 'View records').click();
  await space.locator('.bi-table tbody button').first().click();
  await expect(a.locator('.sheets-address')).toHaveValue('A4:D4');
  const reader = await signIn();
  const shared = reader.locator('.board-workspace');
  const openBoard = () => reader.locator('.docs-row').filter({ hasText: 'Monthly performance' }).click();
  async function share(title) {
    await side.locator('.docs-row').filter({ hasText: title }).click();
    await button(a, 'Share').click();
    await button(modal, 'Create code').click();
    const code = await modal.getByRole('textbox').inputValue();
    await a.keyboard.press('Escape');
    await button(reader, 'Join with code').click();
    await dialog(reader).getByRole('textbox').fill(code);
    await button(dialog(reader), 'Join with code').click();
    await expect(dialog(reader)).toHaveCount(0);
  }
  await share('Monthly performance');
  await expect(shared).toContainText('Source unavailable');
  await share('Bookings');
  await share('Directory');
  await openBoard();
  await expect(shared).toContainText('Source unavailable');
  await expect(shared.locator('.board-kpi')).toHaveCount(0);
  await share('Territories');
  await openBoard();
  await expect(shared.locator('.board-kpi').first()).toContainText('15,000');
  await button(shared, 'View records').click();
  await expect(shared.locator('.bi-table')).toContainText('Indigo');
  await button(a, 'Share').click();
  await modal
    .getByRole('button', { name: /Remove access · / })
    .first()
    .click();
  await button(modal, 'Remove access').click();
  await expect(shared).toContainText('Source unavailable');
  await expect(shared.locator('.board-kpi,.bi-table')).toHaveCount(0);
  await reader.context().close();
  last = a;
  await a.context().close();
  result.checks.push(
    'Title-relative save state, compact toolbar, keyboard dismissal, searchable filters and bounded first card offset',
    'Recover from changed source headers across tabs without losing the title, retry and reopen in Chinese',
    'Three workbooks and a chained join with named dimensions',
    'All source grants required, revoking the third source removes totals and detail rows',
    'Ranking template, custom dates, latest month, YoY and MoM',
    'Drill down and up, inspect records and jump to a source row',
    'Derived margin on aggregate measures, manual editing and persistence',
    'Two private Redi turns, restored draft, explicit review and application',
  );
}
async function dashboards() {
  const a = await signIn(),
    modal = dialog(a),
    workspace = a.locator('.board-workspace'),
    aside = a.locator('.docs-page > aside');
  const shot = async (name) => {
    await a.mouse.move(420, 40);
    await a.screenshot({ path: path.join(reports, 'dashboard-' + name + '.png'), animations: 'disabled' });
  };
  const load = async (name, data, cell, text) => {
    await a
      .locator('.sheets-tools input[type=file]')
      .setInputFiles({ name: name + '.csv', mimeType: 'text/csv', buffer: Buffer.from(data.join('\n')) });
    await expect(a.locator('[data-cell="' + cell + '"]')).toHaveText(text);
    await button(a, 'Rename sheet').click();
    await a.locator('.sheets-rename input').fill(name);
    await a.locator('.sheets-rename input').press('Enter');
    await saved(a);
  };
  await createResource(a, 'New spreadsheet');
  await a.locator('.docs-book-title').fill('Studio sales');
  await load('Markets', ['Code,Market', 'N,North', 'W,West', 'S,South', 'E,East'], 'B5', 'East');
  await load(
    'Orders',
    [
      'Month,Code,Revenue,Units',
      'Jan,N,12000,70',
      'Jan,E,6000,35',
      'Feb,S,22000,100',
      'Mar,W,23000,125',
      'Apr,N,8000,50',
      'Apr,S,4000,20',
      'May,E,30000,190',
      'Jun,N,19000,95',
      'Jun,W,6000,25',
    ],
    'D10',
    '25',
  );
  await button(a.locator('.sheets-tools'), 'Data').click();
  await a.getByRole('menuitem', { name: 'New dashboard', exact: true }).click();
  await modal.getByLabel('Link another sheet', { exact: true }).selectOption({ label: 'Markets' });
  await modal.getByLabel('Match field').first().selectOption({ label: 'Code' });
  await modal.locator('textarea').fill('Create a sales overview by month and market with interactive filters');
  await shot('setup');
  await button(modal, 'Generate with Redi').click();
  await expect(modal.locator('.board-kpi').first()).toContainText('130,000');
  assert.equal(result.boardScope, true);
  await shot('preview');
  await button(modal, 'Create dashboard').click();
  const kpi = workspace.locator('.board-kpi').first();
  await expect(kpi).toContainText('130,000');
  await expect(workspace.locator('.board-tile')).toHaveCount(7);
  await shot('overview');
  await workspace.locator('.board-rank button').filter({ hasText: 'North' }).first().click();
  await expect(kpi).toContainText('39,000');
  await expect(workspace.locator('.board-kpi').nth(1)).toContainText('215');
  await shot('cross-filter');
  await button(workspace, 'Month').click();
  await button(modal, 'Jan').click();
  await expect(kpi).toContainText('12,000');
  await button(workspace, 'Clear filter').click();
  await expect(kpi).toContainText('130,000');
  await workspace.getByLabel('Filter all cards').fill('South');
  await expect(kpi).toContainText('26,000');
  await button(workspace, 'Clear filter').click();
  await button(workspace, 'Edit dashboard').click();
  await button(workspace, 'Metrics').click();
  await modal.locator('input').first().fill('Net sales');
  await button(modal, 'Apply').click();
  await expect(workspace.locator('.board-title strong').filter({ hasText: 'Net sales' })).toHaveCount(4);
  await button(workspace, 'Resize card').first().press('ArrowLeft');
  await expect(workspace.locator('.board-tile').first()).toHaveAttribute('style', /span 3/);
  await button(workspace, 'Undo').click();
  await expect(workspace.locator('.board-tile').first()).toHaveAttribute('style', /span 4/);
  const drag = await button(workspace, 'Move card').first().boundingBox();
  const other = await button(workspace, 'Move card').nth(1).boundingBox();
  await a.mouse.move(drag.x + 6, drag.y + 7);
  await a.mouse.down();
  await a.mouse.move(other.x + 6, other.y + 7, { steps: 8 });
  await a.mouse.up();
  await expect(workspace.locator('.board-tile').first()).toHaveCSS('grid-column-start', '5');
  await shot('design');
  await button(workspace, 'Done').click();
  await saved(a);
  await a.reload();
  await navigate(a);
  await expect(kpi).toContainText('130,000');
  await expect(workspace.locator('.board-tile').first()).toHaveCSS('grid-column-start', '5');
  await workspace.locator('.sheets-plot').first().press('ArrowRight');
  await workspace.locator('.sheets-plot').first().press('Enter');
  await expect(kpi).toContainText('18,000');
  await button(workspace, 'Clear filter').click();
  await a.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await a.setViewportSize({ width: 390, height: 820 });
  await expect(workspace).toBeVisible();
  await expect(kpi).toBeVisible();
  assert.ok(await workspace.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await shot('compact');
  await a.setViewportSize({ width: 1440, height: 940 });
  await shot('dark');
  await a.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await button(workspace, 'More tools').click();
  await button(modal, 'Analysis report').click();
  const live = editor(a).locator('.board-embed');
  await expect(live).toContainText('130,000');
  await expect(live.locator('.sheet-live-byline .docs-file-art')).toHaveAttribute('data-kind', 'dashboard');
  await shot('report');
  const peer = await a.context().newPage();
  await peer.goto(a.url());
  await navigate(peer);
  await peer.locator('.docs-row').filter({ hasText: 'Studio sales' }).click();
  await peer.getByRole('tab', { name: 'Orders' }).click();
  await peer.locator('[data-cell="C2"]').click();
  await peer.locator('.sheets-formula').fill('14000');
  await peer.locator('.sheets-formula').press('Enter');
  await saved(peer);
  await expect(live.locator('.board-kpi').first()).toContainText('132,000', { timeout: 10000 });
  await peer.close();
  await live.getByLabel('Filter all cards').fill('West');
  await expect(live.locator('.board-kpi').first()).toContainText('29,000');
  await saved(a);
  await documentAction(a, 'Markdown');
  const md = await a.locator('.docs-source').inputValue();
  assert.ok(md.includes('/dashboard)') && !md.includes('West') && !md.includes('130,000') && !md.includes('132,000'));
  await button(a.locator('.docs-page main > header'), 'Visual editor').click();
  await editor(a).locator('.docs-internal-link').click();
  await expect(kpi).toContainText('132,000');
  const reader = await signIn();
  await button(a, 'Share').click();
  await button(dialog(a), 'Create code').click();
  const code = await dialog(a).getByRole('textbox').inputValue();
  await a.keyboard.press('Escape');
  await button(reader, 'Join with code').click();
  await dialog(reader).getByRole('textbox').fill(code);
  await button(dialog(reader), 'Join with code').click();
  await expect(reader.locator('.board-workspace')).toContainText('Source unavailable');
  await expect(reader.locator('.board-kpi')).toHaveCount(0);
  await button(workspace, 'More tools').click();
  await modal.locator('.board-origin').click();
  await expect(a.locator('.sheets-address')).toHaveValue('A1:D10');
  await button(a, 'Share').click();
  await button(dialog(a), 'Create code').click();
  const sourceCode = await dialog(a).getByRole('textbox').inputValue();
  await a.keyboard.press('Escape');
  await button(reader, 'Join with code').click();
  await dialog(reader).getByRole('textbox').fill(sourceCode);
  await button(dialog(reader), 'Join with code').click();
  await reader.locator('.docs-row').filter({ hasText: 'Sales overview' }).click();
  await expect(reader.locator('.board-kpi').first()).toContainText('132,000');
  await button(a, 'Share').click();
  await dialog(a)
    .getByRole('button', { name: /Remove access · / })
    .first()
    .click();
  await button(dialog(a), 'Remove access').click();
  await expect(reader.locator('.board-workspace')).toContainText('Source unavailable');
  await expect(reader.locator('.board-kpi')).toHaveCount(0);
  await reader.context().close();
  last = a;
  await a.keyboard.press('Escape');
  await typeFilter(a, 'Dashboards');
  await expect(aside.locator('.docs-row')).toHaveCount(1);
  await aside.locator('.docs-row').click();
  await expect(kpi).toContainText('132,000');
  const rail = a.locator('nav[data-floe-shell-slot="activity-bar"]');
  const id = md.match(/#docs\/([a-f0-9-]+)\/dashboard\)/)?.[1];
  assert.ok(id);
  const docs = a.locator('.docs-page:visible');
  const more = rail.locator('[aria-controls="redeven-activity-more"]');
  async function checkRail(name) {
    await expect(button(rail, 'Docs')).toHaveAttribute('aria-pressed', 'true');
    await expect(rail.locator('[data-floe-bar-key="dashboard"]')).toHaveCount(0);
    await expect(button(rail, 'Dashboard')).toHaveCount(0);
    await more.click();
    const panel = a.locator('#redeven-activity-more');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-activity-more-open="dashboard"]')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Dashboard/ })).toHaveCount(0);
    await shot(name);
    await a.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
  await checkRail('library');
  // Replay a previously pinned Activity and a legacy client's customized layout.
  await a.evaluate(() => {
    const key = Object.keys(localStorage).find((key) => key.endsWith('-activity-navigation'));
    if (!key) throw new Error('Missing Activity navigation record');
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        target: { kind: 'builtin', page: 'dashboard' },
        recentBuiltins: ['dashboard', 'docs', 'terminal'],
      }),
    );
  });
  const origin = new URL(a.url()).origin;
  const settings = origin + '/_redeven_proxy/api/personal-ui/client/environment';
  const preferences = await a.request.get(settings, { headers: { Origin: origin } });
  assert.ok(preferences.ok(), String(preferences.status()));
  const revision = (await preferences.json()).data.activity?.revision ?? 0;
  const update = await a.request.put(settings, {
    headers: { Origin: origin },
    data: {
      section: 'activity',
      revision,
      value: { order: ['docs', 'dashboard', 'files'], hidden: ['containers', 'codespaces'] },
    },
  });
  assert.ok(update.ok(), String(update.status()));
  assert.deepEqual((await update.json()).data.activity.value.order, ['docs', 'files']);
  await a.addInitScript(() => {
    globalThis.redevenDesktopShell = {
      onOpenDocument: (open) => {
        globalThis.deliverDocument = open;
        return () => {};
      },
    };
  });
  await a.reload();
  await expect(aside.locator('.docs-type')).toHaveAccessibleName('File type · Dashboards');
  await expect(aside.locator('.docs-row')).toHaveCount(1);
  await expect(rail.locator('[data-floe-bar-key]').first()).toHaveAttribute('data-floe-bar-key', 'docs');
  await checkRail('migrated');
  await expect(button(docs.locator('main'), 'New dashboard')).toBeVisible();
  await aside.locator('.docs-row').click();
  await expect(kpi).toContainText('132,000');
  await typeFilter(a, 'All types');
  await aside.locator('.docs-row').filter({ hasText: 'Studio sales' }).click();
  await expect(a.locator('.sheets-address')).toBeVisible();
  await a.evaluate((target) => globalThis.deliverDocument({ id: target }), id);
  await expect(kpi).toContainText('132,000');
  await aside.locator('.docs-row').filter({ hasText: 'Studio sales' }).click();
  await expect(a.locator('.sheets-address')).toBeVisible();
  await a.evaluate((target) => {
    globalThis.location.hash = '#dashboard/' + target;
  }, id);
  await expect(kpi).toContainText('132,000');
  await aside.locator('.docs-row').filter({ hasText: 'Studio sales' }).click();
  await expect(a.locator('.sheets-address')).toBeVisible();
  await a.evaluate((target) => {
    globalThis.history.replaceState(globalThis.history.state, '', '#docs/' + target + '/dashboard');
  }, id);
  await a.reload();
  await expect(kpi).toContainText('132,000');
  await expect(button(rail, 'Docs')).toHaveAttribute('aria-pressed', 'true');
  await expect(a.locator('.docs-page')).toHaveCount(1);
  assert.equal(new URL(a.url()).hash, '');
  await button(docs.locator('header[data-dashboard="true"]'), 'Document library').click();
  const trend = docs.locator('.board-tile[data-kind="line"] svg path');
  await expect(trend).toHaveAttribute('d', /^M[^L]+(L[^L]+){5}$/);
  await a.setViewportSize({ width: 1024, height: 780 });
  await expect(docs.locator('.board-tile[data-kind="line"] svg')).toHaveAttribute('viewBox', /^0 0 [34]\d\d 204$/);
  await a.setViewportSize({ width: 1440, height: 940 });
  await expect(docs.locator('.board-tile[data-kind="line"] svg')).toHaveAttribute('viewBox', /^0 0 [5-7]\d\d 204$/);
  await expect(trend).toHaveAttribute('d', /^M[^L]+(L[^L]+){5}$/);
  assert.ok(await trend.evaluate((el) => el.getTotalLength() > 400));
  await shot('docs');
  await button(docs, 'Generate with Redi').click();
  await expect(modal.locator('textarea')).toBeFocused();
  await expect(modal.locator('.board-kpi').first()).toContainText('132,000');
  await a.keyboard.press('Escape');
  await button(docs.locator('header[data-dashboard="true"]'), 'Document library').click();
  await createResource(a, 'New dashboard');
  await modal.getByLabel('Sheet', { exact: true }).selectOption({ label: 'Orders' });
  await modal.getByLabel('Link another sheet', { exact: true }).selectOption({ label: 'Markets' });
  await modal.getByLabel('Match field').first().selectOption({ label: 'Code' });
  await button(modal, 'Preview').click();
  await expect(modal.locator('.board-kpi').first()).toContainText('132,000');
  await button(modal, 'Data source').click();
  await expect(modal.getByLabel('Match field').first()).toHaveValue('2');
  await button(modal, 'Preview').click();
  await expect(modal.locator('.board-kpi').first()).toContainText('132,000');
  await button(modal, 'Create dashboard').click();
  await expect(docs.locator('.board-tile')).toHaveCount(4);
  await button(docs, 'Edit dashboard').click();
  await button(docs, 'Add card').click();
  await button(modal, 'KPI').click();
  await button(modal, 'Apply').click();
  await expect(docs.locator('.board-tile')).toHaveCount(5);
  await button(docs, 'Slicer').click();
  await modal.getByRole('checkbox').nth(1).check();
  await button(modal, 'Apply').click();
  await expect(docs.locator('.board-select')).toHaveCount(3);
  await button(docs, 'Done').click();
  await expect(docs.locator('.docs-status')).toHaveText('Saved');
  await typeFilter(a, 'Dashboards');
  await expect(aside.locator('.docs-row')).toHaveCount(2);
  await a.context().close();
  result.checks.push(
    'Schema-only Redi dashboard generation, joined results and explicit creation',
    'Linked filters, search, keyboard chart selection and shared metric edits',
    'Free placement, keyboard sizing, undo and persisted layout after reload',
    'Interactive Docs dashboard, separate source access, sheet navigation and fresh totals',
    'Update in an open report, grant and revoke workbook access during viewing',
    'Only Docs on the rail and in More after a previously pinned dashboard and synced custom ordering',
    'Old session, Desktop document callback, in-place link and Docs dashboard bookmark open the intended view',
    'Manual data binding, back from preview, creation, adding a KPI and cross-sheet slicers',
  );
}
async function liveAnalysis() {
  const a = await signIn(),
    modal = dialog(a),
    side = a.locator('.sheets-redi'),
    pane = a.locator('.sheets-pivots');
  const tool = (name) => button(a.locator('.sheets-tools'), name),
    cell = (key) => a.locator('[data-cell="' + key + '"]');
  const select = async (key) => {
    const box = a.locator('.sheets-address');
    await box.fill(key);
    await box.press('Enter');
    await expect(box).toHaveValue(key);
  };
  const shot = async (name) => {
    await a.mouse.move(400, 42);
    await a.screenshot({ path: path.join(reports, 'sheets-' + name + '.png'), animations: 'disabled' });
  };
  const ask = async (mode, text) => {
    await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
    await button(side, mode).click();
    await side.locator('textarea').fill(text);
    await side.locator('textarea').press('Enter');
  };
  await createResource(a, 'New spreadsheet');
  await a.locator('.docs-book-title').fill('Revenue operations');
  const data = [
    'Date,Revenue,Costs,Market,Lead',
    '2026-01-01,100,20,North,jo',
    '2026-01-15,110,30,West,ada',
    '2026-02-01,120,40,North,Joe',
    '2026-02-15,130,50,West,Ada',
    '2026-03-01,140,60,North,Jo',
    '2026-03-15,150,70,West,Ada',
    '2026-04-01,160,80,North,Jo',
    '2026-04-15,950,90,West,Ada',
  ].join('\n');
  await a
    .locator('.sheets-tools input[type=file]')
    .setInputFiles({ name: 'Ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(data) });
  await expect(cell('B9')).toHaveText('950');
  await button(a, 'Rename sheet').click();
  await a.locator('.sheets-rename input').fill('Ledger');
  await a.locator('.sheets-rename input').press('Enter');
  await expect(a.getByRole('tab', { name: 'Ledger' })).toBeVisible();
  await select('A1:E9');
  await tool('Data').click();
  await a.getByRole('menuitem', { name: 'Table', exact: true }).click();
  await modal.getByLabel('Name', { exact: true }).fill('Ledger');
  await button(modal, 'Apply').click();
  await saved(a);
  await select('E1:E9');
  await ask('Clean', 'Standardize the ledger names');
  await expect(side.locator('.sheets-proposal')).toHaveCount(2);
  assert.equal(result.cleanScope, true);
  await side.getByRole('checkbox').last().uncheck();
  await shot('clean-redi');
  await button(side, 'Apply selected (1)').click();
  await expect(cell('E2')).toHaveText('Jo');
  await expect(cell('E3')).toHaveText('ada');
  await button(side, 'Close').click();
  await saved(a);
  await select('A1:E9');
  await tool('Pivot table').click();
  await pane.getByLabel('Name', { exact: true }).fill('Quarterly performance');
  await pane.getByLabel('Value', { exact: true }).selectOption('2');
  await pane.locator('.sheet-advanced summary').click();
  await pane.getByLabel('Group ISO dates').selectOption('quarter');
  await button(pane, 'Add group').click();
  await pane.getByLabel('Group rows by 2').selectOption('4');
  await pane.getByLabel('Slicer', { exact: true }).selectOption('4');
  await button(pane, 'Add measure').click();
  await pane.getByLabel('Value 2', { exact: true }).selectOption('2');
  await pane.getByLabel('Calculation 2').selectOption('-');
  await pane.getByLabel('Second field 2').selectOption('3');
  await expect(pane.locator('tfoot')).toContainText('1,420');
  await shot('hierarchy-design');
  await button(pane, 'Insert pivot table').click();
  await expect(pane.locator('tbody tr')).toHaveCount(6);
  await pane.locator('.sheet-drill').first().click();
  await expect(pane.locator('tbody tr')).toHaveCount(4);
  await pane.locator('.sheet-drill').first().click();
  await button(pane.locator('.sheet-slicer'), 'North').click();
  await expect(pane.locator('tfoot')).toContainText('520');
  await expect(pane.locator('tfoot')).toContainText('320');
  await shot('slicer');
  await button(pane.locator('.sheet-slicer'), 'All').click();
  await expect(pane.locator('tfoot')).toContainText('1,860');
  await shot('hierarchy');
  await button(pane, 'Close').click();
  await saved(a);
  await select('A1:C9');
  await ask('Chart', 'Plot the revenue series');
  await button(side, 'Insert chart').click();
  await expect(side.locator('footer')).toContainText(/applied/i);
  await button(side, 'Close').click();
  await saved(a);
  await select('A1:C9');
  await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
  await side.locator('.sheets-insight summary').click();
  await expect(side.locator('.sheet-anomalies')).toContainText('B9');
  await expect(side.locator('.sheet-projection')).toHaveCount(2);
  await expect
    .poll(() => side.locator('.docs-turns').evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1);
  await shot('forecast');
  await side.locator('.sheets-insight summary').click();
  await side.locator('textarea').fill('Prepare the ledger brief');
  await side.locator('textarea').press('Enter');
  await expect(side.locator('.docs-answer')).toContainText('Check the April spike');
  assert.equal(result.reportScope, true);
  await button(side, 'Analysis report').click();
  await modal.getByLabel('Name', { exact: true }).fill('Quarterly brief');
  await modal.locator('.sheet-report-items label').filter({ hasText: 'Quarterly performance' }).click();
  await modal.locator('.sheet-report-items label').filter({ hasText: 'Monthly revenue' }).click();
  await modal.locator('.sheet-report-items label').filter({ hasText: 'Ledger' }).click();
  await shot('report-design');
  await button(modal, 'Create private report').click();
  const cards = editor(a).locator('.sheet-live-card');
  await expect(cards).toHaveCount(5);
  await expect(cards.nth(1)).toContainText('950');
  await expect(cards.nth(2)).toContainText('1,420');
  await expect(cards.nth(3).locator('.sheets-plot')).toBeVisible();
  await expect(cards.nth(4)).toContainText('Ledger');
  await expect(cards.locator('.sheet-live-byline .docs-file-art[data-kind="workbook"]')).toHaveCount(5);
  await expect(editor(a).locator('a[href^="https"]')).toHaveCount(0);
  await shot('report');
  const originalViewport = a.viewportSize();
  await a.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await a.setViewportSize({ width: 390, height: 820 });
  await shot('report-compact');
  await a.setViewportSize(originalViewport);
  await a.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await cards.nth(2).scrollIntoViewIfNeeded();
  await shot('report-pivot');
  await documentAction(a, 'Markdown');
  const raw = await a.locator('.docs-source').inputValue();
  assert.equal(raw.match(/\/sheet\//g)?.length, 5);
  const prose = raw.replace(/\(#docs\/[^)]+\)/g, '');
  assert.ok(!prose.includes('1,420') && !prose.includes('950'));
  await button(a.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(cards).toHaveCount(5);
  const share = async (page) => {
    await button(page, 'Share').click();
    await button(dialog(page), 'Create code').click();
    const code = await dialog(page).getByRole('textbox').inputValue();
    await page.keyboard.press('Escape');
    return code;
  };
  const join = async (page, code) => {
    await button(page, 'Join with code').click();
    await dialog(page).getByRole('textbox').fill(code);
    await button(dialog(page), 'Join with code').click();
  };
  const reader = await signIn();
  await join(reader, await share(a));
  await expect(editor(reader).locator('.sheet-live-card').first()).toContainText('Source unavailable');
  await expect(editor(reader)).not.toContainText('950');
  const b = await a.context().newPage();
  await b.goto(a.url());
  await navigate(b);
  await b.locator('.docs-row').filter({ hasText: 'Revenue operations' }).click();
  await b.getByRole('tab', { name: 'Ledger' }).click();
  await b.locator('[data-cell="B9"]').click();
  await b.locator('.sheets-formula').fill('1050');
  await b.locator('.sheets-formula').press('Enter');
  await saved(b);
  await expect(cards.nth(2)).toContainText('1,520', { timeout: 10000 });
  await expect(cards.nth(1)).toContainText('1050');
  await join(reader, await share(b));
  await reader.locator('.docs-row').filter({ hasText: 'Quarterly brief' }).click();
  await expect(editor(reader)).toContainText('1,520');
  await button(b, 'Share').click();
  await dialog(b)
    .getByRole('button', { name: /Remove access · / })
    .first()
    .click();
  await button(dialog(b), 'Remove access').click();
  await expect(editor(reader).locator('.sheet-live-card').first()).toContainText('Source unavailable');
  await expect(editor(reader)).not.toContainText('1,520');
  await reader.context().close();
  last = a;
  await b.close();
  await createResource(a, 'New document');
  await editor(a).click();
  await a.keyboard.press('@');
  await button(modal, 'Live data').click();
  await modal.getByLabel('Sheet', { exact: true }).selectOption({ label: 'Ledger' });
  await modal.locator('.sheet-report-items button').filter({ hasText: 'Quarterly performance' }).click();
  await button(modal, 'Insert live data').click();
  await expect(editor(a)).toContainText('1,520');
  await saved(a);
  await a.reload();
  await navigate(a);
  await expect(editor(a)).toContainText('1,520');
  await editor(a).locator('.docs-internal-link').click();
  await expect(a.locator('.sheets-address')).toHaveValue('A1:E9');
  await expect(a.locator('.sheets-pivots tfoot')).toContainText('1,520');
  await a.context().close();
  result.checks.push(
    'Redi literal cleanup with one chosen change and scoped model input',
    'Calendar rollups, collapsible subgroups, multiple measures, arithmetic and slicer',
    'Outliers, row projections and reviewed Redi brief with five live sources',
    'Independent report and workbook permissions, remote refresh and access revocation',
    'Milkdown live data picker and persisted pivot after reload',
  );
}
async function largePivot() {
  const a = await signIn(),
    bar = a.locator('.sheets-address'),
    pane = a.locator('.sheets-pivots');
  const rows = ['Zone,Sales,Cost,Channel,Team'];
  for (let i = 0; i < 9999; i++) rows.push(['Zone ' + (i % 10), 10, 6, i % 2 ? 'Web' : 'Store', 'Team ' + i].join(','));
  await createResource(a, 'New spreadsheet');
  const start = Date.now();
  await a
    .locator('.sheets-tools input[type=file]')
    .setInputFiles({ name: 'Large.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) });
  await expect(a.locator('[data-cell="B2"]')).toHaveText('10', { timeout: 15000 });
  await saved(a);
  await bar.fill('A1:E10000');
  await bar.press('Enter');
  await expect(bar).toHaveValue('A1:E10000');
  const open = Date.now();
  await button(a.locator('.sheets-tools'), 'Pivot table').click();
  await expect(pane.locator('tfoot')).toContainText('99,990');
  const initial = Date.now();
  await pane.locator('.sheet-advanced summary').click();
  await pane.getByLabel('Slicer', { exact: true }).selectOption('4');
  await button(pane, 'Insert pivot table').click();
  await expect(pane.locator('tbody tr')).toHaveCount(10);
  const sliced = Date.now();
  await button(pane.locator('.sheet-slicer'), 'Web').click();
  await expect(pane.locator('tfoot')).toContainText('49,990');
  result.largePivot = {
    cells: 50000,
    importSaveMs: open - start,
    openMs: initial - open,
    filterMs: Date.now() - sliced,
    gridNodes: await a.locator('[data-cell]').count(),
  };
  assert.ok(result.largePivot.gridNodes < 2000);
  await button(pane, 'Edit pivot table').click();
  await pane.getByLabel('Slicer', { exact: true }).selectOption('5');
  await button(pane, 'Apply').click();
  const picker = pane.locator('.sheet-slice-list');
  await expect(picker.locator('option')).toHaveCount(81);
  await button(picker, 'Next page').click();
  await expect(picker).toContainText('81–160 / 9999');
  await picker.getByLabel('Find a value').fill('Team 9998');
  await picker.getByLabel('Slicer').selectOption({ label: 'Team 9998' });
  await expect(pane.locator('tbody tr')).toHaveCount(1);
  await expect(pane.locator('tfoot td').last()).toHaveText('10');
  result.checks.push('Search and page a 9,999-member slicer with bounded option rendering');
  await saved(a);
  await a.context().close();
  result.checks.push('50,000 input cells, virtual grid and correct worker rollups after slicing');
}
async function sheetAnalysis() {
  const a = await signIn(),
    modal = dialog(a),
    bar = a.locator('.sheets-address'),
    fx = a.locator('.sheets-formula');
  const tool = (name) => button(a.locator('.sheets-tools'), name),
    cell = (key) => a.locator('[data-cell="' + key + '"]');
  const select = async (key) => {
    await bar.fill(key);
    await bar.press('Enter');
    await expect(bar).toHaveValue(key);
  };
  const menu = async (name) => {
    await tool('Data').click();
    await a.getByRole('menuitem', { name, exact: true }).click();
  };
  const apply = async () => {
    await button(modal, 'Apply').click();
    await expect(modal).toHaveCount(0);
  };
  const shot = async (name) => {
    await a.mouse.move(458, 48);
    await a.screenshot({ path: path.join(reports, 'sheets-' + name + '.png'), animations: 'disabled' });
  };
  await createResource(a, 'New spreadsheet');
  await a.locator('.docs-book-title').fill('Revenue by market');
  const raw = [
    'Market,Channel,Revenue,Units,Quarter,Owner',
    'North,Direct,12400,81,Q1,Ada',
    'South,Retail,18350,113,Q1,Nora',
    'West,Direct,15600,94,Q1,Theo',
    'East,Retail,14200,89,Q1,Jo',
    'North,Retail,11000,75,Q2,Ada',
    'South,Direct,12300,88,Q2,Nora',
    'West,Retail,9400,72,Q2,Theo',
    'East,Direct,10000,64,Q2,Jo',
    'North,Direct,12800,91,Q3,Ada',
    'South,Retail,16400,107,Q3,Nora',
    'West,Direct,17600,108,Q3,Theo',
    'East,Direct,13800,86,Q3,Jo',
  ].join('\n');
  await a
    .locator('.sheets-tools input[type=file]')
    .setInputFiles({ name: 'Sales.csv', mimeType: 'text/csv', buffer: Buffer.from(raw) });
  await expect(cell('C13')).toHaveText('13800');
  await button(a, 'Rename sheet').click();
  await a.locator('.sheets-rename input').fill('Sales');
  await a.locator('.sheets-rename input').press('Enter');
  await expect(a.getByRole('tab', { name: 'Sales' })).toBeVisible();
  await select('A1:F13');
  await menu('Table');
  await modal.getByLabel('Name', { exact: true }).fill('Orders');
  await shot('table-design');
  await apply();
  await expect(a.locator('.sheets-summary-strip')).toContainText('Orders');
  await select('C2:C13');
  await menu('Custom number format');
  await modal.getByLabel('Format code').fill('$#,##0.00');
  await expect(modal.locator('output')).toHaveText('$12,400.00');
  await apply();
  await expect(cell('C2')).toHaveText('$12,400.00');
  await select('A14');
  await fx.fill('West');
  await fx.press('Enter');
  await expect(cell('A14')).toHaveText('West');
  await select('A14');
  await expect(a.locator('.sheets-summary-strip')).toContainText('13');
  await tool('Undo').click();
  await expect(cell('A14')).toHaveText('');
  await select('G2');
  await fx.fill('=SU');
  await expect(a.locator('.sheets-functions')).toContainText('SUMIF');
  await expect(cell('G2')).toHaveText('=SU');
  await shot('completion');
  await fx.press('Tab');
  await expect(fx).toHaveValue('=SUM(');
  await fx.fill('=SUM(C2:C13,D2:D13');
  await expect(cell('C5')).toHaveClass(/is-ref/);
  await expect(cell('D5')).toHaveClass(/is-ref/);
  await expect(a.locator('.sheets-fn-hints')).toContainText('D2:D13');
  await expect(cell('C2')).toHaveText('$12,400.00');
  await shot('references');
  await fx.press('Escape');
  await expect(cell('G2')).toHaveText('');
  await select('A2');
  await expect(cell('C2')).toHaveText('$12,400.00');
  await tool('Pivot table').click();
  const pane = a.locator('.sheets-pivots');
  await pane.getByLabel('Name', { exact: true }).fill('Revenue by market');
  await pane.getByLabel('Group columns by').selectOption('2');
  await expect(pane.getByLabel('Table', { exact: true }).locator('option:checked')).toContainText('Orders');
  await pane.getByLabel('Value', { exact: true }).selectOption('3');
  await expect(pane.locator('tbody')).toContainText('36,200');
  await shot('pivot-design');
  await button(pane, 'Insert pivot table').click();
  await expect(pane.locator('.sheets-matrix')).toContainText('42,600');
  await saved(a);
  await shot('pivot');
  await select('C14');
  await fx.fill('100');
  await fx.press('Enter');
  await expect(pane.locator('tfoot')).toContainText('163,950');
  await expect(pane.locator('.sheets-source')).toContainText('A1:F14');
  await tool('Undo').click();
  await expect(pane.locator('tfoot')).toContainText('163,850');
  await select('A2');
  await a.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(a.locator('html')).toHaveClass(/dark/);
  await a.setViewportSize({ width: 1200, height: 800 });
  await shot('pivot-dark');
  await a.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await a.setViewportSize({ width: 390, height: 820 });
  await shot('pivot-compact');
  await a.setViewportSize({ width: 1440, height: 940 });
  const twin = await a.context().newPage();
  await twin.goto(a.url());
  await navigate(twin);
  await twin.getByRole('tab', { name: 'Sales' }).click();
  await expect(twin.locator('[data-cell="C2"]')).toHaveText('$12,400.00');
  await twin.locator('[data-cell="C2"]').click();
  await twin.locator('.sheets-formula').fill('13400');
  await twin.locator('.sheets-formula').press('Enter');
  await saved(twin);
  await expect(pane.locator('tbody')).toContainText('37,200');
  await twin.close();
  await button(pane, 'Copy values to new sheet').click();
  await expect(cell('D2')).toHaveText('37200');
  await a.getByRole('tab', { name: 'Sales' }).click();
  await select('A2');
  await cell('A1').locator('.sheets-header-filter').click();
  await button(modal, 'Add sort level').click();
  await modal.getByLabel('Add sort level 2').selectOption('3');
  await shot('sort');
  await button(modal, 'Sort rows').click();
  await expect(cell('A2')).toHaveText('East');
  await expect(cell('C2')).toHaveText('$10,000.00');
  await select('A2');
  await tool('Sort and filter').click();
  await modal.getByLabel('Filter by text').fill('East');
  await button(modal, 'Add filter').click();
  await modal.getByLabel('Filter rows 2').selectOption('3');
  await modal.getByLabel('Add filter 2').selectOption('above');
  await modal.getByLabel('Value 2').fill('12000');
  await expect(modal.getByLabel('Filter rows 2')).toHaveCSS('appearance', 'none');
  await shot('filter');
  await button(modal, 'Filter rows').click();
  await expect(cell('A2')).toHaveCount(0);
  await expect(cell('A3')).toHaveText('East');
  await expect(a.locator('.sheets-summary-strip')).toContainText('28,000');
  await button(a, 'Clear filter').click();
  await saved(a);
  await select('A1:D13');
  await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
  const side = a.locator('.sheets-redi');
  await side.locator('.sheets-insight summary').click();
  await expect(side.locator('.sheets-insight')).toContainText('Distinct values 4');
  await expect
    .poll(() =>
      side.locator('.sheets-insight').evaluate((el) => {
        const panel = el.closest('aside').getBoundingClientRect(),
          box = el.getBoundingClientRect();
        return box.left >= panel.left + 8 && box.right <= panel.right - 8;
      }),
    )
    .toBe(true);
  await shot('insights');
  await side.locator('.sheets-insight summary').click();
  await button(side, 'Pivot table').click();
  await side.locator('textarea').fill('Summarize selected market revenue with a pivot chart');
  await side.locator('textarea').press('Enter');
  await expect(side.locator('.sheets-matrix')).toContainText('37,200');
  await expect(side.locator('.sheets-plot')).toBeVisible();
  assert.equal(result.pivotScope, true);
  await shot('pivot-redi');
  await button(side, 'Insert pivot table').click();
  await expect(side.locator('footer')).toContainText(/applied/i);
  await button(side, 'Close').click();
  await saved(a);
  await a.reload();
  await navigate(a);
  await a.getByRole('tab', { name: 'Sales' }).click();
  await tool('Pivot table').click();
  await pane.locator('select').selectOption({ label: 'Regional sales' });
  await expect(pane.locator('.sheets-matrix')).toContainText('37,200');
  await button(pane, 'Delete pivot table').click();
  await tool('Undo').click();
  await expect(pane.locator('select option')).toHaveCount(2);
  await saved(a);
  await a.evaluate(() => localStorage.setItem('redeven_ui_language_preference', 'zh-CN'));
  await a.reload();
  await navigate(a, '文档');
  await a.getByRole('tab', { name: 'Sales' }).click();
  await tool('数据透视表').click();
  await pane.locator('select').selectOption({ label: 'Regional sales' });
  await expect(pane.locator('tfoot')).toContainText('164,850');
  await expect(pane.locator('tfoot')).toContainText('总计');
  await shot('pivot-zh');
  await a.context().close();
  result.checks.push(
    'Table growth, custom currency, grammar completion and reference colors',
    'Two-axis pivot, live peer update, totals and snapshot',
    'Multi-key sort, two-column numeric filter and visible totals',
    'Selection-only Redi insights, reviewed pivot and chart, reload and undo',
  );
}
async function sheetRangeTools() {
  const a = await signIn(),
    grid = a.locator('.sheets-grid'),
    bar = a.locator('.sheets-address'),
    modal = dialog(a);
  const tool = (name) => button(a.locator('.sheets-tools'), name),
    cell = (key) => a.locator('[data-cell="' + key + '"]');
  const select = async (key) => {
    await bar.fill(key);
    await bar.press('Enter');
    await expect(bar).toHaveValue(key);
  };
  const menu = async (name) => {
    await tool('Data').click();
    await a.getByRole('menuitem', { name, exact: true }).click();
  };
  const apply = async () => {
    await button(modal, 'Apply').click();
    await expect(modal).toHaveCount(0);
  };
  const shot = async (name) => {
    await a.mouse.move(600, 48);
    await a.screenshot({ path: path.join(reports, 'sheets-' + name + '.png'), animations: 'disabled' });
  };
  await createResource(a, 'New spreadsheet');
  await a.locator('.docs-book-title').fill('Launch tracker');
  const data = [
    'Studio launch,,,,Q3 delivery,,',
    'Team,Lead,Stage,Ready,Plan,Actual,Variance',
    'Strategy,Iris,Done,TRUE,16000,14400,1600',
    'Design,Ken,Review,FALSE,18500,19200,-700',
    'Research,Jo,Done,TRUE,12700,11900,800',
    'Motion,Mira,Active,FALSE,15200,16900,-1700',
    'Content,Leo,Review,FALSE,11200,11400,-200',
    'Web,Alex,Active,FALSE,25400,21500,3900',
    'Analytics,Kim,Done,TRUE,14900,13700,1200',
    'Growth,Mo,Active,FALSE,9600,11200,-1600',
    'Support,Lee,Review,FALSE,8100,7200,900',
    'Events,Tara,Active,FALSE,12800,10900,1900',
  ].join('\n');
  await a
    .locator('.sheets-tools input[type=file]')
    .setInputFiles({ name: 'Launch.csv', mimeType: 'text/csv', buffer: Buffer.from(data) });
  await expect(cell('G12')).toHaveText('1900');
  await button(a, 'Rename sheet').click();
  await a.locator('.sheets-rename input').fill('Launch');
  await a.locator('.sheets-rename input').press('Enter');
  await expect(a.getByRole('tab', { name: 'Launch' })).toBeVisible();
  await select('A1:B1');
  await tool('Merge cells').click();
  await expect(cell('A1')).toHaveAttribute('aria-colspan', '2');
  await grid.press('ArrowRight');
  await expect(bar).toHaveValue('C1');
  await select('E1:G1');
  await tool('Merge cells').click();
  await select('A1:G1');
  await tool('Bold').click();
  await tool('Cell formatting').click();
  await button(a, 'Fill color · Indigo').click();
  await select('A1:B1');
  await tool('Format painter').click();
  await cell('A2').click();
  await expect(cell('A2')).toHaveClass(/is-bold/);
  await tool('Undo').click();
  await select('A2:G2');
  await tool('Bold').click();
  await tool('Cell formatting').click();
  await button(a, 'Fill color · Teal').click();
  await select('C3:C12');
  await menu('Data validation');
  await expect(modal.locator('textarea')).toHaveValue('Done\nReview\nActive');
  await apply();
  await cell('C4').locator('select').selectOption('Done');
  await expect(a.locator('.sheets-formula')).toHaveValue('Done');
  await select('C3');
  await a.locator('.sheets-rule-hint').click();
  await button(modal, 'Remove rule').click();
  await expect(cell('C4')).toHaveText('Done');
  await tool('Undo').click();
  await expect(cell('C4').locator('select')).toHaveValue('Done');
  await select('D3:D12');
  await menu('Data validation');
  await modal.locator('select').selectOption('check');
  await apply();
  await cell('D4').locator('input').click();
  await expect(cell('D4').locator('input')).toBeChecked();
  await select('E3:E12');
  await menu('Data validation');
  await modal.locator('select').selectOption('between');
  await modal.getByLabel('Minimum').fill('0');
  await modal.getByLabel('Maximum').fill('30000');
  await apply();
  await cell('E4').dblclick();
  await a.locator('.sheets-entry').fill('30001');
  await a.locator('.sheets-entry').press('Enter');
  await expect(cell('E4')).toHaveText('18500');
  await expect(a.locator('.docs-warning')).toContainText('validation');
  await button(a.locator('.docs-warning'), 'Close').click();
  await select('G3:G12');
  await menu('Conditional formatting');
  await modal.locator('select').selectOption('below');
  await modal.getByLabel('Value').fill('0');
  await button(modal, 'Rose').click();
  await expect(modal.locator('output strong')).toHaveText('4');
  await shot('condition');
  await apply();
  await select('A1:B2');
  await menu('Freeze rows and columns');
  await button(modal, 'Use selection · 2 × 2').click();
  await apply();
  await select('G4');
  await a.locator('.sheets-formula').fill('=E4-F4');
  await a.locator('.sheets-formula').press('Enter');
  await saved(a);
  await expect(cell('G4')).toHaveText('-700');
  await expect.poll(() => cell('G4').evaluate((el) => el.style.backgroundColor)).not.toBe('');
  await select('G6');
  await shot('tracker');
  await select('H1:I2');
  await tool('Merge cells').click();
  await expect(cell('H1')).toHaveAttribute('aria-rowspan', '2');
  await expect
    .poll(() =>
      cell('H1').evaluate((el) => {
        const b = el.getBoundingClientRect();
        return el.ownerDocument
          .elementFromPoint(b.left + 12, b.bottom - 6)
          ?.closest('[data-cell]')
          ?.getAttribute('data-cell');
      }),
    )
    .toBe('H1');
  await tool('Unmerge cells').click();
  await expect(cell('I2')).toBeVisible();
  await select('G4');
  await expect(a.locator('.sheets-rule-hint')).toHaveText('Less than · 0');
  await a.locator('.sheets-rule-hint').click();
  await expect(modal.locator('select')).toHaveValue('below');
  await expect(modal.getByLabel('Value')).toHaveValue('0');
  await button(modal, 'Remove rule').click();
  await expect.poll(() => cell('G4').evaluate((el) => el.style.backgroundColor)).toBe('');
  await tool('Undo').click();
  await saved(a);
  const frozen = await cell('A1').boundingBox();
  await grid.evaluate((g) => g.scrollTo(960, 800));
  await expect(cell('A1')).toBeInViewport();
  await expect(cell('A2')).toBeInViewport();
  await expect(cell('E3')).toHaveCount(0);
  assert.deepEqual(await cell('A1').boundingBox(), frozen);
  await grid.evaluate((g) => g.scrollTo(0, 0));
  await select('E3:G12');
  await cell('F8').click({ button: 'right' });
  await expect(a.getByRole('menu')).toContainText('E3:G12');
  await shot('range-menu');
  await a.keyboard.press('Escape');
  await grid.press('Shift+F10');
  await expect(a.getByRole('menu')).toBeVisible();
  await a.keyboard.press('ArrowDown');
  await expect(a.getByRole('menuitem', { name: 'Data validation' })).toBeFocused();
  await a.keyboard.press('Escape');
  const twin = await a.context().newPage();
  await twin.goto(a.url());
  await navigate(twin);
  await twin.getByRole('tab', { name: 'Launch' }).click();
  await expect(twin.locator('[data-cell="D4"] input')).toBeChecked();
  await expect(twin.locator('[data-cell="C4"] select')).toHaveValue('Done');
  await twin.locator('[data-cell="E4"]').click();
  await twin.locator('.sheets-formula').fill('22000');
  await twin.locator('.sheets-formula').press('Enter');
  await saved(twin);
  await expect(cell('G4')).toHaveText('2800');
  await expect.poll(() => cell('G4').evaluate((el) => el.style.backgroundColor)).toBe('');
  await twin.close();
  await documentAction(a, 'Version history');
  await modal.getByRole('combobox', { name: 'Sheet', exact: true }).selectOption({ label: 'Launch' });
  await modal.locator('.docs-range-history summary').click();
  await expect(modal.locator('.docs-range-history')).toContainText('G3:G12 Less than · 0 · Rose');
  await a.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await a.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await a.setViewportSize({ width: 1200, height: 800 });
  await select('G6');
  await expect(a.locator('html')).toHaveClass(/dark/);
  await shot('tracker-dark');
  await a.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await a.setViewportSize({ width: 390, height: 820 });
  await tool('Data').click();
  await shot('data-compact');
  await a.keyboard.press('Escape');
  await a.setViewportSize({ width: 1440, height: 940 });
  for (const [key, value] of [
    ['A15', '  Ocean   | Design  '],
    ['A16', 'Ocean | Design'],
    ['A17', 'Sky | Motion'],
  ]) {
    await select(key);
    await a.locator('.sheets-formula').fill(value);
    await a.locator('.sheets-formula').press('Enter');
  }
  await select('A15:A17');
  await menu('Clean up data');
  await apply();
  await expect(cell('A15')).toHaveText('Ocean | Design');
  await menu('Clean up data');
  await modal.locator('select').selectOption('sheetUnique');
  await apply();
  await expect(cell('A16')).toHaveText('Sky | Motion');
  await menu('Clean up data');
  await modal.locator('select').selectOption('sheetSplit');
  await modal.getByLabel('Separator').fill('|');
  await shot('clean');
  await apply();
  await expect(cell('B16')).toHaveText('Motion');
  await tool('Undo').click();
  await expect(cell('A16')).toHaveText('Sky | Motion');
  await saved(a);
  await a.context().close();
  result.checks.push(
    'Validated cells, conditions, frozen merges, keyboard and pointer menus, format painter, cross-page updates and reversible cleanup',
  );
}
async function sheetCharts() {
  const a = await signIn();
  const tool = (name) => button(a.locator('.sheets-tools'), name);
  const cell = (key) => a.locator('[data-cell="' + key + '"]');
  const select = async (start, end) => {
    await cell(start).click();
    await cell(end).click({ modifiers: ['Shift'] });
  };
  await createResource(a, 'New spreadsheet');
  await a.locator('.docs-book-title').fill('Studio performance');
  const data = [
    'Month,Revenue,Costs,Profit',
    'Jan,18400,11200,7200',
    'Feb,24600,13200,11400',
    'Mar,23800,14300,9500',
    'Apr,31500,14900,16600',
    'May,38200,18200,20000',
    'Jun,43600,20600,23000',
  ].join('\n');
  await a
    .locator('.sheets-tools input[type=file]')
    .setInputFiles({ name: 'Studio.csv', mimeType: 'text/csv', buffer: Buffer.from(data) });
  await expect(cell('C7')).toHaveText('20600');
  await button(a, 'Rename sheet').click();
  await a.locator('.sheets-rename input').fill('Overview');
  await a.locator('.sheets-rename input').press('Enter');
  await select('A1', 'D1');
  await tool('Bold').click();
  await tool('Cell formatting').click();
  await button(a, 'Fill color · Indigo').click();
  await button(a, 'Center').click();
  await a.screenshot({ path: path.join(reports, 'sheets-format.png'), animations: 'disabled' });
  await select('D2', 'D7');
  await tool('Cell formatting').click();
  await button(a, 'Text color · Teal').click();
  await button(a, 'Fill color · Teal').click();
  await cell('D7').click();
  await a.locator('.sheets-formula').fill('=B7-C7');
  await a.locator('.sheets-formula').press('Enter');
  await saved(a);
  await select('A1', 'C7');
  await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
  const side = a.locator('.sheets-redi');
  await button(side, 'Chart').click();
  await side.locator('textarea').fill('Chart the selected studio data');
  await side.locator('textarea').press('Enter');
  await expect(side.locator('.sheets-plot')).toContainText('43,600');
  assert.equal(result.chartScope, true);
  await a.screenshot({ path: path.join(reports, 'sheets-chart-redi.png'), animations: 'disabled' });
  await button(side, 'Insert chart').click();
  await expect(side.locator('footer')).toContainText(/applied/i);
  await button(side, 'Close').click();
  await saved(a);
  await tool('Undo').click();
  await expect(tool('Charts').locator('small')).toHaveCount(0);
  await tool('Redo').click();
  await saved(a);
  await a.reload();
  await navigate(a);
  await a.getByRole('tab', { name: 'Overview' }).click();
  await expect(cell('D7')).toHaveText('23000');
  await expect(cell('B1')).toHaveCSS('justify-content', 'safe center');
  await tool('Charts').click();
  const pane = a.locator('.sheets-charts');
  await expect(pane).toContainText('Revenue and costs');
  await cell('D7').click();
  await a.mouse.move(640, 57);
  await a.screenshot({ path: path.join(reports, 'sheets-chart.png'), animations: 'disabled' });
  await a.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(a.locator('html')).toHaveClass(/dark/);
  await expect(pane).toHaveCSS('animation-name', 'none');
  await a.setViewportSize({ width: 1200, height: 800 });
  await a.screenshot({ path: path.join(reports, 'sheets-dark.png'), animations: 'disabled' });
  await a.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await expect(a.locator('html')).toHaveClass(/light/);
  await a.setViewportSize({ width: 1440, height: 940 });
  await button(pane, 'Edit chart').click();
  await button(pane, 'Line').click();
  await button(pane, 'Edit chart').click();
  await expect(pane.locator('svg path[stroke-linejoin=round]')).toHaveCount(2);
  await saved(a);
  await select('A1', 'B7');
  await button(pane, 'Insert chart').click();
  await button(pane, 'Donut').click();
  await button(pane, 'Insert chart').click();
  await saved(a);
  await expect(pane.locator('.sheets-total')).toHaveCount(1);
  await a.setViewportSize({ width: 390, height: 820 });
  await a.screenshot({ path: path.join(reports, 'sheets-chart-compact.png'), animations: 'disabled' });
  await button(pane, 'Close').click();
  await a.setViewportSize({ width: 1440, height: 940 });
  await tool('Charts').click();
  const twin = await a.context().newPage();
  await twin.goto(a.url());
  await navigate(twin);
  await twin.getByRole('tab', { name: 'Overview' }).click();
  await twin.locator('[data-cell="B7"]').click();
  await twin.locator('.sheets-formula').fill('52900');
  await twin.locator('.sheets-formula').press('Enter');
  await saved(twin);
  await expect(pane.locator('.sheets-plot').first()).toContainText('52,900');
  await expect(cell('D7')).toHaveText('32300');
  await twin.close();
  await a.context().close();
  result.checks.push(
    'Advanced formats, selection-only Redi chart preview, explicit insert, undo, reload, live line and donut charts',
  );
}
async function spreadsheets() {
  const a = await signIn();
  const cell = (p, key) => p.locator('[data-cell="' + key + '"]');
  const tab = (p, name) => p.locator('.sheets-tab-list').getByRole('tab', { name, exact: true });
  const formula = (p) => p.locator('.sheets-formula');
  const input = async (p, key, value) => {
    await cell(p, key).click();
    await formula(p).fill(value);
    await formula(p).press('Enter');
  };
  await button(a.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Redi').click();
  const permission = a.locator('.flower-permission-selector:visible');
  await permission.waitFor();
  if ((await permission.getAttribute('data-permission-type')) !== 'approval_required') {
    await permission.locator('button').click();
    await a.getByRole('option', { name: /Approval required/ }).click();
  }
  const prompt = a.locator('.flower-composer textarea:visible');
  await prompt.fill(sheetPrompt);
  await prompt.press('Enter');
  await expect(a.locator('.flower-composer')).toContainText('Create spreadsheet · Studio forecast', { timeout: 12000 });
  await a
    .locator('button:visible')
    .filter({ hasText: /^Allow once/ })
    .first()
    .click();
  await expect.poll(() => sheetResult, { timeout: 10000 }).toBe(true);
  const link = a.locator('[data-flower-document-result]').filter({ hasText: 'Studio forecast' });
  await expect(link).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'sheets-chat.png') });
  await link.click();
  await expect(cell(a, 'D6')).toHaveText('33600', { timeout: 10000 });
  await cell(a, 'D6').click();
  await expect(formula(a)).toHaveValue('=SUM(D2:D5)');
  await tab(a, 'Summary').click();
  await expect(cell(a, 'B2')).toHaveText('33600');
  await tab(a, 'Forecast').click();
  result.checks.push('Redi tool approval, confirmed private workbook link, SUM and cross-sheet references');
  await cell(a, 'A1').click();
  await cell(a, 'D1').click({ modifiers: ['Shift'] });
  await button(a, 'Bold').click();
  await button(a, 'Highlight cells').click();
  await button(a, 'Freeze first row').click();
  await saved(a);
  await cell(a, 'D6').click();
  await a.mouse.move(500, 60);
  await a.screenshot({ path: path.join(reports, 'sheets.png'), animations: 'disabled' });
  await button(a, 'Rename sheet').click();
  await a.locator('.sheets-rename input').fill('Costs');
  await a.locator('.sheets-rename input').press('Enter');
  await expect(tab(a, 'Costs')).toBeVisible();
  await saved(a);
  await tab(a, 'Summary').click();
  await expect(cell(a, 'B2')).toHaveText('33600');
  await cell(a, 'B2').click();
  await expect(formula(a)).toHaveValue('=Costs!D6');
  await tab(a, 'Costs').click();
  const twin = await a.context().newPage();
  twin.setDefaultTimeout(8000);
  await twin.goto(a.url());
  await navigate(twin);
  await expect(cell(twin, 'D6')).toHaveText('33600');
  await expect(cell(twin, 'A1')).toHaveClass(/is-bold/);
  await expect(twin.locator('.sheets-row').first()).toHaveAttribute('data-frozen', 'true');
  await cell(twin, 'C2').dblclick();
  const entry = twin.locator('.sheets-entry');
  await entry.fill('5');
  await entry.press('Enter');
  await saved(twin);
  await expect(cell(a, 'D6')).toHaveText('35100');
  await documentAction(a, 'Version history');
  const past = dialog(a).getByRole('button', { name: /#1\b/ });
  await past.click();
  await expect(dialog(a).locator('.docs-book-table')).toContainText('=SUM(D2:D5)');
  await expect(dialog(a).locator('td[title="C2"][data-changed=true]')).toHaveText('4');
  const historyTab = dialog(a).getByRole('combobox', { name: 'Sheet', exact: true });
  await historyTab.selectOption({ label: 'Summary' });
  await expect(dialog(a).locator('.docs-book-table')).toContainText('=Forecast!D6');
  await historyTab.selectOption({ label: 'Forecast' });
  await a.screenshot({ path: path.join(reports, 'sheets-history.png') });
  await dialog(a)
    .getByRole('button', { name: /Restore.*#1/ })
    .click();
  await expect(cell(twin, 'D6')).toHaveText('33600');
  await expect(tab(a, 'Forecast')).toBeVisible();
  await twin.close();
  result.checks.push('Formatting, freeze, rename with migrated references, live two-client recalc and version restore');
  await createResource(a, 'New spreadsheet');
  await a.locator('.docs-book-title').fill('Product plan');
  await input(a, 'A1', '10');
  await input(a, 'A2', '17');
  await input(a, 'B1', '=A1*3');
  await cell(a, 'B1').click();
  await cell(a, 'B2').click({ modifiers: ['Shift'] });
  await button(a, 'Fill down from the top row').click();
  await expect(cell(a, 'B2')).toHaveText('51');
  await button(a, 'Undo').click();
  await expect(cell(a, 'B2')).toHaveText('');
  await button(a, 'Redo').click();
  await expect(cell(a, 'B2')).toHaveText('51');
  await button(a, 'Add sheet').click();
  await input(a, 'A1', '=Sheet1!B2+1');
  await expect(cell(a, 'A1')).toHaveText('52');
  await saved(a);
  await a.locator('.sheets-tools input[type=file]').setInputFiles({
    name: 'orders.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Item,Units\r\n"Blue, red",00127\r\n=2+3,4'),
  });
  await expect(cell(a, 'A2')).toHaveText('Blue, red');
  await expect(cell(a, 'B2')).toHaveText('00127');
  await expect(cell(a, 'A3')).toHaveText('=2+3');
  await saved(a);
  await button(a, 'Import and export').click();
  const [csv] = await Promise.all([a.waitForEvent('download'), button(a, 'Export sheet as CSV').click()]);
  try {
    assert.equal(await readFile(await csv.path(), 'utf8'), '\uFEFFItem,Units\r\n"Blue, red",\'00127\r\n\'=2+3,4');
  } finally {
    await csv.delete();
  }
  result.checks.push('CSV export preserves embedded separators and escapes formula-like text');
  await a.setViewportSize({ width: 390, height: 802 });
  await a.screenshot({ path: path.join(reports, 'sheets-compact.png') });
  await a.setViewportSize({ width: 1440, height: 940 });
  await createResource(a, 'New document');
  await expect(editor(a)).toBeVisible();
  await typeFilter(a, 'Sheets');
  await expect(a.locator('.docs-row')).toHaveCount(2);
  await a.locator('.docs-row').filter({ hasText: 'Product plan' }).click();
  await expect(cell(a, 'B2')).toHaveText('51');
  await a.reload();
  await navigate(a);
  await expect(cell(a, 'B2')).toHaveText('51');
  result.checks.push(
    'Shared library, formula editing, selection fill, undo/redo, tabs, CSV literals, compact view and reload',
  );
  await button(a, 'Share').click();
  await expect(button(dialog(a), 'Comment')).toBeVisible();
  await button(dialog(a), 'Edit').click();
  await button(dialog(a), 'Create code').click();
  const code = await dialog(a).getByRole('textbox').inputValue();
  await a.keyboard.press('Escape');
  const peer = await signIn();
  await expect(peer.locator('.docs-row')).toHaveCount(0);
  await button(peer, 'Join with code').click();
  await dialog(peer).getByRole('textbox').fill(code);
  await button(dialog(peer), 'Join with code').click();
  await expect(cell(peer, 'B2')).toHaveText('51');
  await Promise.all([input(a, 'A1', '4'), input(peer, 'A2', '11')]);
  for (const p of [a, peer]) {
    await expect(cell(p, 'B1')).toHaveText('12', { timeout: 10000 });
    await expect(cell(p, 'B2')).toHaveText('33');
    await saved(p);
  }
  await peer.locator('.docs-online').click();
  await dialog(peer).getByRole('textbox').fill('Morgan');
  await button(dialog(peer), 'Save name').click();
  await expect(a.locator('.docs-online .docs-avatar')).toHaveAttribute('title', 'Morgan');
  await cell(a, 'C5').dblclick();
  const local = a.locator('.sheets-entry');
  await local.fill('draft');
  await saved(a);
  await input(peer, 'D6', '500');
  await expect(cell(a, 'D6')).toHaveText('500');
  await expect(local).toBeFocused();
  await local.press('End');
  await local.press('s');
  await local.press('Enter');
  await expect(cell(peer, 'C5')).toHaveText('drafts');
  await saved(a);
  result.checks.push('Unrelated collaborator edits preserve active in-cell focus and input');
  await cell(peer, 'C4').click();
  await cell(peer, 'D5').click({ modifiers: ['Shift'] });
  await expect(a.locator('.sheets-peer[data-range="C4:D5"]')).toHaveText('Morgan');
  await a.screenshot({ path: path.join(reports, 'sheets-presence.png'), animations: 'disabled' });
  await a.locator('.sheets-follow').click();
  await expect(cell(a, 'D5')).toHaveAttribute('aria-selected', 'true');
  await button(a, 'Share').click();
  await dialog(a).getByRole('combobox').selectOption('commenter');
  await a.keyboard.press('Escape');
  await expect(peer.locator('.sheets-grid')).toHaveAttribute('aria-readonly', 'true');
  await cell(peer, 'B2').click();
  await button(peer, 'Comment on cell').click();
  const discussion = (p) => p.locator('.docs-discussions');
  await discussion(peer).getByRole('textbox').fill('Can we verify this total?');
  await button(discussion(peer), 'Add comment').click();
  await cell(a, 'B2').locator('.sheets-note').click();
  await expect(discussion(a).locator('.docs-anchor')).toContainText('B2');
  await discussion(a).getByRole('textbox').fill('Confirmed against the invoice.');
  await button(discussion(a), 'Mention a member').click();
  await discussion(a)
    .getByRole('option', { name: /Morgan/ })
    .click();
  await button(discussion(a), 'Reply').click();
  await expect(discussion(peer)).toContainText('Confirmed against the invoice.');
  await a.screenshot({ path: path.join(reports, 'sheets-discussion.png'), animations: 'disabled' });
  await button(discussion(peer), 'Close').click();
  await tab(peer, 'Sheet2').click();
  await button(peer.locator('.docs-page > aside'), 'Notifications').click();
  await dialog(peer)
    .getByRole('button', { name: /Mentioned you in a comment/ })
    .click();
  await expect(discussion(peer).locator('.docs-person-ref')).toHaveText('@Morgan');
  await expect(tab(peer, 'Sheet1')).toHaveAttribute('aria-selected', 'true');
  await expect(cell(peer, 'B2')).toHaveAttribute('aria-selected', 'true');
  result.checks.push('Inbox mention opens the exact worksheet and commented cell');
  await button(discussion(a), 'Resolve').click();
  await expect(peer.locator('.sheets-note')).toHaveCount(0);
  await button(discussion(peer), 'Resolved · 1').click();
  await discussion(peer).locator('.docs-anchor').click();
  await button(discussion(peer), 'Reopen').click();
  await expect(a.locator('.sheets-note')).toHaveCount(1);
  await button(discussion(peer), 'Close').click();
  await button(discussion(a), 'Close').click();
  result.checks.push('Peer selection and jump, commenter role, cell thread, synchronized reply, resolve and reopen');
  await button(a, 'Share').click();
  await dialog(a).getByRole('combobox').selectOption('viewer');
  await expect(button(peer, 'Comment on cell')).toHaveCount(0);
  await expect(peer.locator('.sheets-grid')).toHaveAttribute('aria-readonly', 'true');
  await expect(formula(peer)).toHaveAttribute('readonly', '');
  await expect(button(peer, 'Add sheet')).toBeDisabled();
  await a.keyboard.press('Escape');
  await input(a, 'A1', '5');
  await expect(cell(peer, 'B1')).toHaveText('15');
  await peer.context().close();
  result.checks.push(
    'Two independent editors converge across cells, downgraded viewer receives recalculation without editing',
  );
  await a.context().close();
}
async function sheetEditing() {
  const a = await signIn();
  const cell = (key) => a.locator('[data-cell="' + key + '"]');
  const tool = (name) => button(a.locator('.sheets-tools'), name);
  const input = async (key, value) => {
    await cell(key).click();
    const formula = a.locator('.sheets-formula');
    await formula.fill(value);
    await formula.press('Enter');
  };
  const select = async (first, last) => {
    await cell(first).click();
    await cell(last).click({ modifiers: ['Shift'] });
  };
  await createResource(a, 'New spreadsheet');
  await a.locator('.docs-book-title').fill('Quarterly margin');
  for (const [key, v] of Object.entries({
    A1: 'Revenue',
    B1: 'Cost',
    C1: 'Margin',
    D1: 'Excluded note',
    A2: '180',
    B2: '45',
    A3: '90',
    B3: '30',
  }))
    await input(key, v);
  await saved(a);
  await select('A1', 'C3');
  await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
  const side = a.locator('.sheets-redi');
  const prompt = side.locator('textarea');
  await expect(side).toContainText('A1:C3');
  await prompt.fill('Explain the selected margin data');
  await prompt.press('Enter');
  await expect(side).toContainText('Revenue totals 270');
  assert.equal(result.sheetScope, true);
  await button(side, 'Formula').click();
  await prompt.fill('Calculate both margin cells');
  await prompt.press('Enter');
  await expect(side.locator('.sheets-proposal')).toHaveCount(2);
  await expect(side.locator('.sheets-proposal output')).toHaveText(['135', '60']);
  await expect(cell('C2')).toHaveText('');
  await side.getByRole('checkbox', { name: 'C3' }).uncheck();
  await expect(side.locator('.sheets-proposal output')).toHaveText(['135']);
  await a.mouse.move(500, 60);
  await a.screenshot({ path: path.join(reports, 'sheets-redi.png'), animations: 'disabled' });
  await button(side, 'Apply selected (1)').click();
  await expect(cell('C2')).toHaveText('135');
  await expect(cell('C3')).toHaveText('');
  await expect(side).toContainText('Changes applied');
  await button(side, 'Close').click();
  await tool('Undo').click();
  await expect(cell('C2')).toHaveText('');
  await tool('Redo').click();
  await expect(cell('C2')).toHaveText('135');
  await saved(a);
  result.checks.push('Redi scoped analysis, inherited context, formula generation, selective acceptance and undo/redo');
  await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
  await button(side, 'Conversation history').click();
  await dialog(a)
    .getByRole('button', { name: /Explain the selected margin data/ })
    .click();
  await expect(side).toContainText('Revenue totals 270');
  await expect(side.locator('.sheets-review')).toHaveCount(0);
  await button(side, 'Close').click();
  await tool('Bold').click();
  await tool('Freeze first row').click();
  await saved(a);
  await tool('Import and export').click();
  const [download] = await Promise.all([a.waitForEvent('download'), tool('Download Excel workbook').click()]);
  try {
    assert.equal(download.suggestedFilename(), 'Quarterly margin.xlsx');
    await tool('Import and export').click();
    await tool('Import Excel workbook').click();
    await dialog(a)
      .locator('input[type=file]')
      .setInputFiles({
        name: 'Workbook copy.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: await readFile(await download.path()),
      });
    await expect(dialog(a).locator('.sheets-import-list')).toContainText('Sheet1');
    await expect(button(dialog(a), 'New spreadsheet')).toBeEnabled();
    await a.screenshot({ path: path.join(reports, 'sheets-excel.png'), animations: 'disabled' });
    await button(dialog(a), 'New spreadsheet').click();
  } finally {
    await download.delete();
  }
  await expect(a.locator('.docs-book-title')).toHaveValue('Workbook copy');
  await expect(cell('C2')).toHaveText('135');
  await expect(cell('A1')).toHaveClass(/is-bold/);
  await expect(a.locator('.sheets-row').first()).toHaveAttribute('data-frozen', 'true');
  await cell('C2').click();
  await expect(a.locator('.sheets-formula')).toHaveValue('=A2-B2');
  const handle = await cell('C2').locator('.sheets-handle').boundingBox();
  const end = await cell('C3').boundingBox();
  await a.mouse.move(handle.x + 4, handle.y + 4);
  await a.mouse.down();
  await a.mouse.move(end.x + 40, end.y + 14, { steps: 8 });
  await a.mouse.up();
  await expect(cell('C3')).toHaveText('60');
  await tool('Undo').click();
  await expect(cell('C3')).toHaveText('');
  result.checks.push('Dragging the fill handle relocates relative references and undoes as one edit');
  result.checks.push(
    'Private conversation reload and stale review lock, real Excel download and import as a separate workbook',
  );
  await select('A1', 'C3');
  await tool('Sort and filter').click();
  await button(dialog(a), 'Ascending').click();
  await expect(cell('A2')).toHaveText('90');
  await expect(cell('C3')).toHaveText('135');
  await cell('C3').click();
  await expect(a.locator('.sheets-formula')).toHaveValue('=A3-B3');
  await cell('A1').click();
  await tool('Sort and filter').click();
  await dialog(a).getByRole('textbox').fill('180');
  await button(dialog(a), 'Filter by text').click();
  await expect(cell('A2')).toHaveCount(0);
  await expect(cell('A3')).toHaveText('180');
  await button(a, 'Clear filter').click();
  await expect(cell('A2')).toHaveText('90');
  await cell('A2').click();
  await tool('Rows, columns and sheets').click();
  await button(dialog(a), 'Insert rows above').click();
  await expect(cell('C4')).toHaveText('135');
  await tool('Undo').click();
  await expect(cell('C3')).toHaveText('135');
  await tool('Rows, columns and sheets').click();
  await button(dialog(a), 'Duplicate sheet').click();
  await expect(a.getByRole('tab', { name: 'Sheet1 (2)' })).toBeVisible();
  await tool('Find and replace').click();
  await dialog(a).getByRole('textbox').first().fill('Revenue');
  await dialog(a).getByRole('textbox').last().fill('Sales');
  await button(dialog(a), 'Replace exact matches (1)').click();
  await expect(cell('A1')).toHaveText('Sales');
  await saved(a);
  await select('A1', 'B1');
  await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
  await button(side, 'Edit').click();
  await prompt.fill('Update these column labels');
  await prompt.press('Enter');
  await expect(side.locator('.sheets-proposal')).toHaveCount(2);
  await expect(cell('A1')).toHaveText('Sales');
  await button(side, 'Apply selected (2)').click();
  await expect(cell('A1')).toHaveText('Net sales');
  await expect(cell('B1')).toHaveText('Expenses');
  await button(side, 'Close').click();
  await tool('Undo').click();
  await saved(a);
  await expect(cell('A1')).toHaveText('Sales');
  await expect(cell('B1')).toHaveText('Cost');
  result.checks.push('Non-formula edits on a duplicate are reviewed together and undo as one version');
  await a.setViewportSize({ width: 390, height: 820 });
  await button(a.locator('.docs-page main > header'), 'Edit with Redi').click();
  await expect(prompt).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'sheets-redi-compact.png') });
  await button(side, 'Close').click();
  await expect(cell('A1')).toHaveText('Sales');
  result.checks.push(
    'Row insertion, sorting with relocated formulas, local filter, duplication, replacement and compact Redi',
  );
  if (process.argv.includes('--excel-interop')) {
    // Use a second OOXML implementation to avoid a self-consistent codec bug.
    const create = `import openpyxl,sys
from openpyxl.styles import Font
w=openpyxl.Workbook()
s=w.active
s.title='Unit costs'
s.append(['Code','Rate','Units','Total'])
s.append(['00032',17.25,4,'=B2*C2'])
s.freeze_panes='A2'
s['A1'].font=Font(bold=True)
s['B2'].number_format='$#,##0.000'
s.column_dimensions['A'].width=22
w.create_sheet('Summary')['A1']="='Unit costs'!D2"
w.save(sys.stdout.buffer)`;
    const check = `import io,openpyxl,sys
w=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()))
assert w.sheetnames==['Unit costs','Summary']
s=w.active
assert s['A2'].value=='00032' and s['B2'].value==17.25 and s['C2'].value==4
assert s['D2'].value=='=B2*C2' and s['A1'].font.bold and s.freeze_panes=='A2'
assert s['B2'].number_format=='$#,##0.000'
assert abs(s.column_dimensions['A'].width-22)<0.2
assert w['Summary']['A1'].value=="='Unit costs'!D2"
print(openpyxl.__version__)`;
    await a.setViewportSize({ width: 1440, height: 940 });
    await createResource(a, 'Import Excel workbook');
    await dialog(a)
      .locator('input[type=file]')
      .setInputFiles({
        name: 'Interchange.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: execFileSync('python3', ['-B', '-c', create]),
      });
    await button(dialog(a), 'New spreadsheet').click();
    await expect(cell('A2')).toHaveText('00032');
    await expect(cell('B2')).toHaveText('$17.250');
    await expect(cell('D2')).toHaveText('69');
    await a.getByRole('tab', { name: 'Summary', exact: true }).click();
    await expect(cell('A1')).toHaveText('69');
    await tool('Import and export').click();
    const [output] = await Promise.all([a.waitForEvent('download'), tool('Download Excel workbook').click()]);
    try {
      result.openpyxl = execFileSync('python3', ['-B', '-c', check], {
        input: await readFile(await output.path()),
        encoding: 'utf8',
      }).trim();
    } finally {
      await output.delete();
    }
    result.checks.push(
      'Independent XLSX round trip with two tabs, cross-tab formula, literal identifier, custom currency, typed numbers, font, freeze and width',
    );
  }
  await a.context().close();
}
const requests = [];
const chatPrompt = 'Prepare a document for the Atlas launch review.';
const followup = 'Suggest a second revision of Atlas launch.';
const calls = [];
let documentID;
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body);
  requests.push(payload);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const id = randomUUID();
  let reply = 'refined';
  const send = (value) => res.write('data: ' + JSON.stringify(value) + '\n\n');
  const messages = JSON.stringify(payload.messages ?? payload.input ?? []).replace(/\\+"/g, '"');
  if (!payload.tools?.length) {
    if (messages.includes('Replace the donut with a trend for bookings')) {
      const next = messages.includes('Keep that trend and add a client slicer');
      result.biContext =
        next &&
        messages.includes('"design"') &&
        messages.includes('"history"') &&
        messages.includes('"kind":"line"') &&
        messages.includes('"operand":1') &&
        !messages.includes('Indigo') &&
        !messages.includes('Territories') &&
        !messages.includes('2025-02-18');
      reply = JSON.stringify({
        title: 'Sales',
        date: 1,
        metrics: [
          { name: 'Revenue', field: 3, aggregate: 'sum' },
          { name: 'Profit', field: 4, aggregate: 'sum' },
          { name: 'Margin', field: 2, aggregate: 'calculated', op: '%', operand: 1 },
        ],
        slicers: next ? [9, 7] : [9],
        cards: [
          { kind: 'kpi', metric: 1, by: 0 },
          { kind: 'kpi', metric: 2, by: 0 },
          { kind: 'kpi', metric: 3, by: 0 },
          { kind: 'line', metric: 1, by: 1 },
          { kind: 'bar', metric: 1, by: 9 },
        ],
      });
    } else if (messages.includes('Create a sales overview by month')) {
      result.boardScope =
        messages.includes('"dashboard":["Month","Code","Revenue","Units","Code","Market"]') &&
        !messages.includes('North') &&
        !messages.includes('12000') &&
        !messages.includes('Studio sales');
      reply = JSON.stringify({
        title: 'Sales overview',
        metrics: [
          { name: 'Revenue', field: 3, aggregate: 'sum' },
          { name: 'Units sold', field: 4, aggregate: 'sum' },
          { name: 'Markets', field: 6, aggregate: 'distinct' },
        ],
        slicers: [6, 1],
        cards: [
          { kind: 'kpi', metric: 1, by: 0 },
          { kind: 'kpi', metric: 2, by: 0 },
          { kind: 'kpi', metric: 3, by: 0 },
          { kind: 'line', metric: 1, by: 1 },
          { kind: 'bar', metric: 1, by: 6 },
          { kind: 'column', metric: 2, by: 1 },
          { kind: 'donut', metric: 1, by: 6 },
        ],
      });
    } else if (messages.includes('Prepare the ledger brief')) {
      result.reportScope =
        messages.includes('"ask":true') &&
        !messages.includes('North') &&
        messages.includes('950') &&
        messages.includes('"next":[570,645,720]') &&
        messages.includes('"outliers":["B9"]') &&
        !messages.includes('"D":{');
      reply = 'Check the April spike (B9) before planning. [details](https://example.invalid)';
    } else if (messages.includes('Plot the revenue series')) {
      reply = JSON.stringify({ kind: 'line', title: 'Monthly revenue', header: true });
    } else if (messages.includes('Standardize the ledger names')) {
      result.cleanScope =
        messages.includes('"clean":true') && messages.includes('"range":"E1:E9"') && !messages.includes('950');
      reply = JSON.stringify([
        ['E2', 'Jo'],
        ['E3', 'Ada'],
      ]);
    } else if (messages.includes('Summarize selected market revenue with a pivot chart')) {
      result.pivotScope =
        messages.includes('"pivot":true') &&
        messages.includes('"range":"A1:D13"') &&
        messages.includes('13400') &&
        !messages.includes('Nora') &&
        messages.includes('one-based column positions');
      reply = JSON.stringify({
        kind: 'pivot',
        title: 'Regional sales',
        row: 1,
        column: 2,
        value: 3,
        aggregate: 'sum',
        chart: 'column',
      });
    } else if (messages.includes('Chart the selected studio data')) {
      result.chartScope =
        messages.includes('"chart":true') &&
        messages.includes('"range":"A1:C7"') &&
        !messages.includes('Profit') &&
        messages.includes('43600');
      reply = JSON.stringify({ kind: 'column', title: 'Revenue and costs', header: true });
    } else if (messages.includes('Update these column labels'))
      reply = JSON.stringify([
        ['A1', 'Net sales'],
        ['B1', 'Expenses'],
      ]);
    else if (messages.includes('Calculate both margin cells')) {
      if (messages.includes('Revenue totals 270') && messages.includes('"formulas":true'))
        reply = JSON.stringify([
          ['C2', '=A2-B2'],
          ['C3', '=A3-B3'],
        ]);
    } else if (messages.includes('Explain the selected margin data')) {
      result.sheetScope =
        messages.includes('"range":"A1:C3"') && messages.includes('"A2":"180"') && !messages.includes('Excluded note');
      reply = 'Revenue totals 270 across A2:A3. Subtract the cost in column B for each row.';
    } else if (messages.includes('Compare the selected launch notes'))
      reply = 'Launch metrics records a March shipment.';
    else if (messages.includes('Revise the two launch notes'))
      reply = JSON.stringify([
        [0, 'Updated briefing.'],
        [1, 'Updated metrics.'],
      ]);
    else if (messages.includes('Rewrite both paragraphs')) reply = 'Revised first.\n\nMiddle stays.\n\nRevised last.';
    else if (messages.includes('Prefer refined')) reply = 'refined';
    else if (messages.includes('Improve the adjective')) reply = 'careful';
    else if (messages.includes('When is the beta review?'))
      reply = 'The review is on **Friday**.\n\n- Send the invitation\n- Collect feedback';
    else if (messages.includes('Which word is selected?')) reply = 'The selected word is original.';
    else if (messages.includes('Pause this response')) return;
    if (messages.includes('"auto":true')) {
      const question = messages.match(/"request":"([^"]*)"/)?.[1]?.endsWith('?');
      reply = JSON.stringify([question ? 'answer' : 'edit', reply]);
    }
  }
  if (payload.tools?.length && (messages.includes(chatPrompt) || messages.includes(sheetPrompt))) {
    const names = payload.tools
      .map((tool) => (tool.function ?? tool).name)
      .filter((name) => name?.startsWith('docs_') || name === 'sheets_create');
    result.chatTools = names;
    const emitTool = (name, args) => {
      if (name === 'sheets_create') result.sheetCall = name;
      else calls.push(name);
      const call = { name, arguments: JSON.stringify(args) };
      if (payload.messages) {
        const chunk = { id, model: 'studio', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000) };
        send({
          ...chunk,
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: call }] },
            },
          ],
        });
        send({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
      } else {
        const item = { ...call, type: 'function_call', id, call_id: id };
        for (const type of ['response.output_item.added', 'response.output_item.done'])
          send({ type, output_index: 0, item });
        send({ type: 'response.completed', response: { id, model: 'studio', status: 'completed', output: [item] } });
      }
      res.end('data: [DONE]\n\n');
    };
    if (messages.includes(sheetPrompt)) {
      if (!sheetCall && payload.tools.some((tool) => (tool.function ?? tool).name === 'sheets_create')) {
        sheetCall = true;
        return emitTool('sheets_create', {
          request_id: 'studio-forecast',
          title: 'Studio forecast',
          sheets: [
            {
              name: 'Forecast',
              rows: [
                ['Cost center', 'Unit price', 'Units', 'Total'],
                ['Design', '1500', '4', '=B2*C2'],
                ['Research', '1200', '5', '=B3*C3'],
                ['Engineering', '2400', '7', '=B4*C4'],
                ['Infrastructure', '800', '6', '=B5*C5'],
                ['Grand total', '', '', '=SUM(D2:D5)'],
              ],
            },
            {
              name: 'Summary',
              rows: [
                ['Metric', 'Value'],
                ['Total cost', '=Forecast!D6'],
              ],
            },
          ],
        });
      }
      sheetResult = messages.includes('"resource_type":"spreadsheet"') && messages.includes('"sheet_count":2');
      result.confirmedWorkbook = sheetResult;
    } else {
      result.calls = calls;
      if (names.includes('docs_create')) {
        if (!calls.length)
          return emitTool('docs_create', {
            request_id: 'atlas-launch',
            title: 'Atlas launch',
            markdown: '## Checklist\n\nReview the draft with the team.',
          });
        documentID ??= messages.match(/"document_id"\s*:\s*"([0-9a-f-]{36})"/)?.[1];
        if (calls.length === 1 && documentID) return emitTool('docs_find', { query: 'Atlas' });
        if (calls.length === 2 && messages.includes('"documents"'))
          return emitTool('docs_read', { document_id: documentID });
        if (calls.length === 3 && messages.includes('"markdown"') && messages.includes('"updated_unix_ms"'))
          return emitTool('docs_propose', {
            document_id: documentID,
            revision: 1,
            markdown: '## Schedule\n\nReview the release plan with the team.',
          });
        if (messages.includes(followup) && calls.length === 4)
          return emitTool('docs_read', { document_id: documentID });
        if (messages.includes(followup) && calls.length === 5 && /"revision"\s*:\s*2/.test(messages))
          return emitTool('docs_propose', {
            document_id: documentID,
            revision: 2,
            old_string: 'release plan',
            new_string: 'final proposal',
          });
        result.reviewRequired = /"review_required"\s*:\s*true/.test(messages) && /"applied"\s*:\s*false/.test(messages);
      }
    }
  }
  if (payload.messages) {
    const chunk = { id, model: 'studio', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000) };
    send({ ...chunk, choices: [{ index: 0, delta: { role: 'assistant', content: reply } }] });
    send({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  } else {
    send({ type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: reply });
    send({
      type: 'response.completed',
      response: {
        id,
        model: 'studio',
        status: 'completed',
        output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply }] }],
      },
    });
  }
  res.end('data: [DONE]\n\n');
});
try {
  await mkdir(path.join(root, 'state'));
  await symlink(path.join(root, 'state'), state);
  linked = true;
  runtime = await startRuntime(root, { accessPassword, stateRoot: state, protocol: 'http' });
  await new Promise((resolve, reject) => provider.once('error', reject).listen(0, '127.0.0.1', resolve));
  const profile = JSON.stringify({
    version: 1,
    current_model_id: 'local/studio',
    providers: [
      {
        id: 'local',
        type: 'openai_compatible',
        require_api_key: false,
        base_url: 'http://127.0.0.1:' + provider.address().port + '/v1',
        models: [{ model_name: 'studio', context_window: 65536, max_output_tokens: 4096, supports_tools: true }],
      },
    ],
  });
  const models = (...args) =>
    execFileSync(path.join(root, 'redeven'), ['models', ...args], {
      env: { ...process.env, HOME: path.join(root, 'home') },
      input: profile,
      encoding: 'utf8',
    });
  models('validate');
  const { revision } = JSON.parse(models('diff', '--state-root', state));
  models('apply', '--state-root', state, '--revision', revision);
  browser = await webkit.launch({ headless: true, downloadsPath: path.join(root, 'downloads') });
  result.browser = browser.version();
  await editorFlow();
  await writingContext();
  await writingTouch();
  await writingDesk();
  await libraryTree();
  await workspacePolish();
  await businessAnalysis();
  await dashboards();
  await liveAnalysis();
  await largePivot();
  await sheetAnalysis();
  await sheetRangeTools();
  await sheetCharts();
  await sheetEditing();
  await spreadsheets();
  await teamCollaboration();
  const a = await signIn();
  const aside = a.locator('.docs-page aside');
  await createResource(a, 'New document');
  await a.locator('.docs-title').fill('Quarterly planning');
  await editor(a).click();
  await a.keyboard.insertText('Private original passage');
  await saved(a);
  await documentAction(a, 'Markdown');
  await expect(a.locator('.docs-source')).toHaveValue(/Private original passage/);
  await a.reload();
  await navigate(a);
  await expect(editor(a)).toContainText('Private original passage');
  result.checks.push('Create, automatic save, source, reopen');
  await editor(a).focus();
  await editor(a)
    .locator('p')
    .evaluate((p) => {
      const text = p.firstChild;
      const s = globalThis.getSelection();
      s.setBaseAndExtent(text, 8, text, 16);
    });
  await expect.poll(() => a.evaluate(() => globalThis.getSelection().toString())).toBe('original');
  const toolbar = a.locator('.docs-selection');
  const side = a.locator('.docs-redi');
  const input = side.locator('textarea');
  await expect(toolbar).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'selection.png') });
  await button(toolbar, 'Writing tools').click();
  await button(toolbar, 'Polish').click();
  await expect(input).toHaveValue(/Polish/);
  await expect(side.locator('.docs-passage')).toHaveText('original');
  await expect(side.locator('.docs-passage')).toBeVisible();
  await input.fill('Which word is selected?');
  await input.press('Enter');
  await expect(side.locator('.docs-answer')).toHaveText('The selected word is original.');
  await expect(button(side, 'Apply suggestion')).toHaveCount(0);
  await input.press('Escape');
  await expect(side).not.toBeVisible();
  await a.locator('.docs-ask').click();
  await expect(side.locator('.docs-answer')).toContainText('original');
  await input.fill('Improve the adjective');
  await button(side, 'Send to Redi').click();
  await expect(side.locator('ins')).toHaveText('careful');
  await input.fill('Prefer refined');
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  await expect(side.locator('.docs-user-turn')).toHaveCount(2);
  await input.dispatchEvent('compositionend');
  await input.fill('Prefer refined');
  await input.press('Enter');
  await expect(side.locator('ins')).toHaveText('refined');
  const refinement = requests.find((req) => JSON.stringify(req).includes('Prefer refined'));
  assert.ok(JSON.stringify(refinement).includes('careful'));
  assert.ok(!JSON.stringify(refinement).includes('Private'));
  const turn = requests.find((req) => JSON.stringify(req).includes('Improve the adjective'));
  assert.ok(turn);
  assert.equal(turn.tools?.length ?? 0, 0);
  assert.ok(!JSON.stringify(turn).includes('Private'));
  assert.ok(JSON.stringify(turn).includes('The selected word is original.'));
  await expect(editor(a)).toContainText('Private original passage');
  await a.screenshot({ path: path.join(reports, 'sidebar.png') });
  const twin = await a.context().newPage();
  twin.setDefaultTimeout(7500);
  await twin.goto(a.url());
  await navigate(twin);
  await expect(editor(twin)).toContainText('Private original passage');
  await twin.locator('.docs-ask').click();
  const mirror = twin.locator('.docs-redi');
  await expect(mirror.locator('.docs-passage')).toHaveText('original');
  await expect(mirror.locator('ins')).toHaveText('refined');
  await mirror.locator('textarea').fill('Can I keep that version?');
  await mirror.locator('textarea').press('Enter');
  await expect(mirror.locator('.docs-answer:visible').last()).toContainText('refined');
  await a.bringToFront();
  await expect(side.locator('.docs-user-turn').last()).toHaveText('Can I keep that version?');
  const resumed = JSON.stringify(requests.find((req) => JSON.stringify(req).includes('Can I keep that version?')));
  assert.ok(resumed.includes('Prefer refined') && !resumed.includes('Private'));
  await button(side, 'Conversation history').click();
  await expect(dialog(a)).toContainText('Which word is selected?');
  await a.screenshot({ path: path.join(reports, 'history.png'), animations: 'disabled' });
  await a.keyboard.press('Escape');
  await expect(dialog(a)).toHaveCount(0);
  await twin.reload();
  await navigate(twin);
  await twin.locator('.docs-ask').click();
  await expect(mirror.locator('.docs-user-turn').last()).toHaveText('Can I keep that version?');
  await expect(mirror.locator('ins')).toHaveText('refined');
  await button(mirror, 'Apply suggestion').click();
  await expect(editor(twin)).toContainText('Private refined passage');
  await saved(twin);
  await twin.close();
  result.checks.push(
    'Persistent scope, cross-client conversation, private exact selection and inherited model context',
  );
  await expect(editor(a)).toContainText('Private refined passage');
  await expect(side.locator('footer')).toContainText('The document changed');
  await saved(a);
  await button(side, 'Close').click();
  result.checks.push('Selection toolbar, scoped question and follow-up, hide and reopen, explicit application');
  await button(a, 'Share').click();
  await button(dialog(a), 'Edit').click();
  await button(dialog(a), 'Create code').click();
  const invitation = dialog(a).getByRole('textbox');
  await invitation.waitFor();
  const code = await invitation.inputValue();
  await a.keyboard.press('Escape');
  await expect(dialog(a)).toHaveCount(0);
  const b = await signIn();
  await expect(b.locator('.docs-row')).toHaveCount(0);
  await button(b, 'Join with code').click();
  await dialog(b).getByRole('textbox').fill(code);
  await button(dialog(b), 'Join with code').click();
  await expect(editor(b)).toContainText('Private refined passage');
  await b.locator('.docs-ask').click();
  await button(b.locator('.docs-redi'), 'Conversation history').click();
  await expect(dialog(b)).toContainText('No conversations yet');
  await b.keyboard.press('Escape');
  await button(b.locator('.docs-redi'), 'Close').click();
  result.checks.push('Shared editor cannot see the author’s writing history');
  const online = a.locator('.docs-online');
  await expect(online.locator('.docs-avatar')).toHaveCount(1);
  await b.locator('.docs-online').click();
  await dialog(b).getByRole('textbox').fill('Morgan');
  await button(dialog(b), 'Save name').click();
  await expect(online.locator('.docs-avatar')).toHaveAttribute('title', 'Morgan');
  async function selectPassage(page, start, end = start) {
    await editor(page).focus();
    await editor(page)
      .locator('p')
      .first()
      .evaluate(
        (p, [a, b]) => globalThis.getSelection().setBaseAndExtent(p.firstChild, a, p.firstChild, b),
        [start, end],
      );
    await expect.poll(() => page.evaluate(() => globalThis.getSelection().toString().length)).toBe(end - start);
  }
  await selectPassage(b, 8, 15);
  await expect(a.locator('.docs-peer-caret')).toHaveText('Morgan');
  await a.screenshot({ path: path.join(reports, 'presence.png'), animations: 'disabled' });
  await button(b.locator('.docs-selection'), 'Add comment').click();
  const discussion = (page) => page.locator('.docs-discussions');
  await discussion(b).getByRole('textbox').fill('Can we keep this wording?');
  await button(discussion(b), 'Add comment').click();
  await expect(a.locator('.docs-comment-pin')).toHaveCount(1);
  await a.locator('.docs-comment-pin').click();
  await expect(discussion(a).locator('.docs-anchor')).toHaveText('refined');
  await discussion(a).getByRole('textbox').fill('Yes, keep the wording.');
  await button(discussion(a), 'Reply').click();
  await expect(discussion(b)).toContainText('Yes, keep the wording.');
  await a.screenshot({ path: path.join(reports, 'discussion.png'), animations: 'disabled' });
  await button(discussion(a), 'Resolve').click();
  await expect(a.locator('.docs-comment-pin')).toHaveCount(0);
  await button(discussion(b), 'Resolved · 1').click();
  await discussion(b).locator('.docs-anchor').click();
  await button(discussion(b), 'Reopen').click();
  await expect(a.locator('.docs-comment-pin')).toHaveCount(1);
  await button(discussion(b), 'Close').click();
  await button(discussion(a), 'Close').click();
  result.checks.push('Presence, shared selection, anchored discussion, synchronized reply, resolve and reopen');
  await Promise.all([selectPassage(a, 0), selectPassage(b, 23)]);
  await Promise.all([a.keyboard.insertText('First: '), b.keyboard.insertText(' last')]);
  await expect(editor(a)).toHaveText('First: Private refined passage last', { timeout: 8500 });
  await expect(editor(b)).toHaveText('First: Private refined passage last');
  await saved(a);
  await saved(b);
  await a.locator('.docs-comment-pin').click();
  await expect.poll(() => a.evaluate(() => globalThis.getSelection().toString())).toBe('refined');
  await button(discussion(a), 'Close').click();
  await button(a, 'Share').click();
  await expect(dialog(a)).toContainText('Morgan');
  await a.screenshot({ path: path.join(reports, 'access.png'), animations: 'disabled' });
  const role = dialog(a).getByRole('combobox');
  await role.selectOption('commenter');
  await expect(editor(b)).toHaveAttribute('contenteditable', 'false');
  await selectPassage(b, 0, 5);
  await expect(b.locator('.docs-ask')).toHaveCount(0);
  await button(b.locator('.docs-selection'), 'Add comment').click();
  await expect(discussion(b)).toContainText('First');
  await discussion(b).getByRole('textbox').fill('Comment without edit access');
  await button(discussion(b), 'Add comment').click();
  await expect(discussion(b).locator('.docs-comment').filter({ hasText: 'Comment without edit access' })).toBeVisible();
  await button(discussion(b), 'Close').click();
  await role.selectOption('viewer');
  await expect(b.locator('.docs-status')).toHaveText('View');
  await selectPassage(b, 0, 5);
  await expect(button(b.locator('.docs-selection'), 'Add comment')).toHaveCount(0);
  await editor(b)
    .locator('p')
    .first()
    .click({ button: 'right', position: { x: 22, y: 10 } });
  const viewerMenu = b.locator('[data-context-menu-kind="docs-editor"]');
  await expect(viewerMenu).toBeVisible();
  await expect(viewerMenu.getByRole('menuitem', { name: /Add comment|Redi|Cut|Paste|Undo|Bold/ })).toHaveCount(0);
  await b.keyboard.press('Escape');
  await role.selectOption('editor');
  await expect(editor(b)).toHaveAttribute('contenteditable', 'true');
  await a.keyboard.press('Escape');
  result.checks.push('Concurrent rich edits converge, anchor moves, named member roles update without reopening');
  await button(a, 'Share').click();
  await button(dialog(a), 'Comment').click();
  await button(dialog(a), 'Create code').click();
  const thirdCode = await invitation.inputValue();
  await a.keyboard.press('Escape');
  const guest = await signIn();
  await button(guest, 'Join with code').click();
  await dialog(guest).getByRole('textbox').fill(thirdCode);
  await button(dialog(guest), 'Join with code').click();
  await expect(editor(guest)).toHaveAttribute('contenteditable', 'false');
  await expect(online.locator('.docs-avatar')).toHaveCount(2);
  await guest.setViewportSize({ width: 390, height: 780 });
  await guest.locator('.docs-open-comments').click();
  await expect(discussion(guest)).toContainText('Comment without edit access');
  await expect(discussion(guest)).not.toContainText('keep this wording');
  await expect(editor(guest)).not.toBeVisible();
  await guest.screenshot({ path: path.join(reports, 'compact-discussion.png'), animations: 'disabled' });
  await button(discussion(guest), 'Close').click();
  await selectPassage(guest, 7, 14);
  await button(guest.locator('.docs-selection'), 'Add comment').click();
  await discussion(guest).getByRole('textbox').fill('Still private?');
  await documentAction(a, 'Markdown');
  const sharedSource = a.locator('.docs-source');
  await sharedSource.fill('New ' + (await sharedSource.inputValue()));
  await saved(a);
  await button(a.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(editor(guest)).toHaveText('New First: Private refined passage last');
  await expect(discussion(guest).getByRole('textbox')).toHaveValue('Still private?');
  await button(discussion(guest), 'Add comment').click();
  await expect(discussion(guest).locator('.docs-comment').filter({ hasText: 'Still private?' })).toBeVisible();
  await expect(discussion(guest).locator('article[data-active=true] .docs-anchor')).toHaveText('Private');
  await button(a, 'Share').click();
  const members = dialog(a).locator('.docs-members');
  await expect(members.getByRole('combobox')).toHaveCount(2);
  await button(discussion(guest), 'Close').click();
  await members.getByRole('combobox').last().selectOption('editor');
  await expect(editor(guest)).toHaveAttribute('contenteditable', 'true');
  await a.keyboard.press('Escape');
  const writers = [a, b, guest];
  await Promise.all(writers.map((page) => documentAction(page, 'Markdown')));
  const common = await sharedSource.inputValue();
  const contents = [
    'A ' + common,
    common.replace('refined', 'refined B'),
    common.trimEnd() + ' C' + common.slice(common.trimEnd().length),
  ];
  await Promise.all(writers.map((page, i) => page.locator('.docs-source').fill(contents[i])));
  await Promise.all(
    writers.map(async (page) => {
      await expect(page.locator('.docs-source')).toHaveValue(/^A New First: Private refined B passage last C\s*$/, {
        timeout: 9500,
      });
      await saved(page);
      await button(page.locator('.docs-page main > header'), 'Visual editor').click();
      await expect(editor(page)).toHaveText('A New First: Private refined B passage last C');
    }),
  );
  result.checks.push('Pending comment survives a peer edit and three simultaneous Markdown writers converge');
  await button(a, 'Share').click();
  await expect(members.getByRole('combobox')).toHaveCount(2);
  await members
    .getByRole('button', { name: /Remove access · / })
    .last()
    .click();
  await button(members, 'Remove access').click();
  await expect(members.getByRole('combobox')).toHaveCount(1);
  await expect(members).toContainText('Morgan');
  await expect(guest.locator('.docs-retry')).toContainText('Access to this document ended.');
  await expect(editor(guest)).toHaveCount(0);
  await guest.close();
  last = b;
  await a.keyboard.press('Escape');
  await expect(online.locator('.docs-avatar')).toHaveCount(1);
  result.checks.push(
    'Three independent identities, comment-only invitation, compact discussion, history cutoff and individual removal',
  );
  await b.locator('.docs-title').fill('Updated from second device');
  await saved(b);
  await expect(a.locator('.docs-title')).toHaveValue('Updated from second device');
  result.checks.push('Isolated sessions and shared live changes');
  last = a;
  await documentAction(a, 'Version history');
  await dialog(a).getByRole('button', { name: /#2\b/ }).click();
  await button(dialog(a), 'Restore #2').click();
  await expect(editor(b)).toContainText('Private original passage');
  result.checks.push('Restore published as a new revision');
  await documentAction(a, 'Markdown');
  const source = a.locator('.docs-source');
  await source.fill('First draft.\n\nMiddle stays.\n\nLast draft.');
  await saved(a);
  await source.evaluate((node) => node.setSelectionRange(0, 5));
  await button(toolbar, 'Writing tools').click();
  await button(toolbar, 'Translate').click();
  await expect(input).toHaveValue(/Translate into/);
  await expect(side.locator('.docs-passage')).toHaveText('First');
  await expect(side.locator('article')).toHaveCount(0);
  await input.fill('Pause this response');
  await input.press('Enter');
  await expect.poll(() => requests.some((req) => JSON.stringify(req).includes('Pause this response'))).toBe(true);
  await button(side, 'Stop generating').click();
  await expect(input).toHaveValue('Pause this response');
  await button(side, 'New conversation').click();
  await expect(side.locator('.docs-compose')).toContainText('Entire document');
  await input.fill('Rewrite both paragraphs');
  await input.press('Enter');
  await expect(side.locator('.docs-change')).toHaveCount(2);
  await button(side, 'Clear all').click();
  await expect(button(side, 'Apply selected')).toBeDisabled();
  await side.getByRole('checkbox').first().check();
  await a.screenshot({ path: path.join(reports, 'partial.png') });
  await button(side, 'Apply selected').click();
  await expect(source).toHaveValue('Revised first.\n\nMiddle stays.\n\nLast draft.');
  await saved(a);
  await expect(editor(b)).toContainText('Revised first.');
  await expect(editor(b)).toContainText('Last draft.');
  await button(side, 'Close').click();
  result.checks.push('Source selection, cancellation, scope reset and selective paragraph acceptance across clients');
  await source.fill('First draft.\n\nMiddle stays.\n\nLast draft.');
  await saved(a);
  await button(a.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(editor(a).locator('p')).toHaveCount(3);
  await expect(a.locator('.docs-ask')).toBeEnabled();
  await a.locator('.docs-ask').click();
  await input.fill('Rewrite both paragraphs');
  await input.press('Enter');
  await side.getByRole('checkbox').first().uncheck();
  await button(side, 'Apply selected').click();
  await expect(editor(a).locator('p')).toHaveText(['First draft.', 'Middle stays.', 'Revised last.']);
  await saved(a);
  await button(side, 'Close').click();
  await documentAction(a, 'Markdown');
  result.checks.push('Milkdown commits only the chosen paragraph');
  await source.fill('draft and draft');
  await source.evaluate((node) => node.setSelectionRange(0, 5));
  await a.locator('.docs-ask').click();
  await input.fill('first selection');
  await input.press('Escape');
  await source.focus();
  await source.evaluate((node) => node.setSelectionRange(10, 15));
  await a.locator('.docs-ask').click();
  await expect(input).toHaveValue('');
  await input.fill('Improve the adjective');
  await input.press('Enter');
  await button(side, 'Apply suggestion').click();
  await expect(source).toHaveValue('draft and careful');
  await saved(a);
  await button(side, 'New conversation').first().click();
  await input.fill('Improve the adjective');
  await input.press('Enter');
  await expect(button(side, 'Apply suggestion')).toBeEnabled();
  await input.fill('Unsent next request');
  await b.locator('.docs-title').fill('Edited during review');
  await saved(b);
  await expect(button(side, 'Apply suggestion')).toBeDisabled();
  await expect(input).toHaveValue('Unsent next request');
  await expect(side.locator('footer')).toContainText('The document changed');
  await button(side, 'Close').click();
  result.checks.push('Exact duplicate occurrence, IME, iterative editing and concurrent sidebar invalidation');
  await a
    .locator('.docs-source')
    .fill(
      '## Agenda\n\n- [x] Confirm scope\n- [ ] Review the roadmap\n\n| Owner | Deliverable |\n| --- | --- |\n| Design | Prototype |\n| Engineering | Beta |\n\n> Next review on Friday.',
    );
  await button(a.locator('.docs-page main > header'), 'Visual editor').click();
  await saved(a);
  await expect(editor(b).locator('h2')).toHaveText('Agenda');
  await expect(editor(a).locator('table')).toHaveCount(1);
  await a.screenshot({ path: path.join(reports, 'docs.png'), animations: 'disabled' });
  await Promise.all([a.locator('.docs-title').fill('First draft'), b.locator('.docs-title').fill('Second draft')]);
  await Promise.all([a.locator('.docs-title').press('Control+s'), b.locator('.docs-title').press('Control+s')]);
  await expect
    .poll(async () => (await a.locator('.docs-warning').count()) + (await b.locator('.docs-warning').count()))
    .toBe(1);
  const conflict = (await a.locator('.docs-warning').count()) ? a : b;
  const own = conflict === a ? 'First draft' : 'Second draft';
  await button(conflict.locator('.docs-warning'), 'Compare').click();
  await expect(dialog(conflict)).toContainText('First draft');
  await expect(dialog(conflict)).toContainText('Second draft');
  await button(dialog(conflict), 'Save as copy').click();
  await expect(dialog(conflict)).toHaveCount(0);
  await expect(conflict.locator('.docs-title')).toHaveValue(own);
  await expect(conflict.locator('.docs-row')).toHaveCount(2);
  await conflict
    .locator('.docs-row')
    .filter({ hasText: conflict === a ? 'Second draft' : 'First draft' })
    .click();
  await expect(conflict.locator('.docs-title')).not.toHaveValue(own);
  result.checks.push('GFM table and concurrent edits retained as a separate document');
  await button(a, 'Share').click();
  await button(dialog(a), 'Revoke all access').click();
  await expect(b.locator('.docs-retry')).toContainText('Access to this document ended.');
  await expect(editor(b)).toHaveCount(0);
  await a.keyboard.press('Escape');
  await expect(dialog(a)).toHaveCount(0);
  await a.locator('.docs-row[aria-current=page]').click();
  await expect(a.locator('.docs-page')).toHaveAttribute('data-detail', 'true');
  await a.setViewportSize({ width: 390, height: 780 });
  await expect(editor(a)).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'compact.png'), animations: 'disabled' });
  await a.locator('.docs-ask').click();
  await expect(side).toBeVisible();
  await expect(editor(a)).not.toBeVisible();
  await a.screenshot({ path: path.join(reports, 'compact-redi.png') });
  await input.press('Escape');
  await expect(editor(a)).toBeVisible();
  result.checks.push('Revocation and compact writing panel');
  await a.setViewportSize({ width: 1440, height: 940 });
  await button(a.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Redi').click();
  const composer = a.locator('.flower-composer textarea:visible');
  await composer.waitFor();
  const permission = a.locator('.flower-permission-selector:visible');
  if ((await permission.getAttribute('data-permission-type')) !== 'approval_required') {
    await permission.locator('button').click();
    await a.getByRole('option', { name: /Approval required/ }).click();
  }
  await composer.fill(chatPrompt);
  await composer.press('Enter');
  const allow = a
    .locator('button:visible')
    .filter({ hasText: /^Allow once/ })
    .first();
  await expect(a.locator('.flower-composer')).toContainText('Create document · Atlas launch');
  await allow.click();
  await expect.poll(() => calls.length).toBe(4);
  await expect(a.locator('.flower-composer')).toContainText('Suggest changes · Atlas launch #1');
  await allow.click();
  await expect.poll(() => result.reviewRequired).toBe(true);
  const review = a.locator('[data-flower-document-result]').filter({ hasText: 'Review changes' });
  await expect(review).toBeVisible();
  await a.mouse.move(20, 50);
  await a.screenshot({ path: path.join(reports, 'chat.png'), animations: 'disabled' });
  await review.click();
  await expect(dialog(a).locator('.docs-change')).toHaveCount(2);
  await expect(dialog(a).locator('.docs-change').last().locator('ins')).toHaveText(['release', 'plan']);
  await expect(editor(a)).toContainText('Review the draft');
  await dialog(a).getByRole('checkbox').first().uncheck();
  await expect(dialog(a)).toContainText('dismisses the remaining suggestions');
  await a.screenshot({ path: path.join(reports, 'review.png'), animations: 'disabled' });
  await a.keyboard.press('Escape');
  await a.reload();
  await navigate(a);
  await expect(a.locator('.docs-title')).toHaveValue('Atlas launch');
  await button(a.locator('.docs-suggestion'), 'Compare').click();
  await dialog(a).getByRole('checkbox').first().uncheck();
  await button(dialog(a), 'Apply selected').click();
  await expect(editor(a).locator('h2')).toHaveText('Checklist');
  await expect(editor(a)).toContainText('Review the release plan');
  await expect(a.locator('.docs-suggestion')).toHaveCount(0);
  await documentAction(a, 'Version history');
  await expect(dialog(a).getByRole('button', { name: /#2\b/ })).toBeVisible();
  await a.keyboard.press('Escape');
  result.checks.push('Chat tools, approved creation, review deep link, reload, apply and version history');
  const redi = button(a.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Redi');
  await redi.click();
  await a.locator('[data-thread-id]').filter({ hasText: 'refined' }).first().locator('button').first().click();
  await expect(a.locator('[data-flower-document-result]')).toContainText('Open in Docs');
  await composer.fill(followup);
  await composer.press('Enter');
  await expect(a.locator('.flower-composer')).toContainText('Suggest changes · Atlas launch #2');
  await allow.click();
  await review.click();
  await expect(button(dialog(a), 'Apply suggestion')).toBeEnabled();
  const other = await a.context().newPage();
  await other.goto(a.url());
  await navigate(other);
  await other.locator('.docs-row').filter({ hasText: 'Atlas launch' }).click();
  await expect(editor(other)).toContainText('Review the release plan');
  await other.locator('.docs-title').fill('Revised on another device');
  await saved(other);
  await a.bringToFront();
  await expect(button(dialog(a), 'Apply suggestion')).toBeDisabled();
  await expect(dialog(a)).toContainText('The document changed');
  await button(dialog(a), 'Dismiss suggestion').click();
  await expect(dialog(a)).toHaveCount(0);
  await expect(a.locator('.docs-title')).toHaveValue('Revised on another device');
  await expect(editor(a)).toContainText('Review the release plan');
  await expect(other.locator('.docs-suggestion')).toHaveCount(0);
  await other.close();
  result.checks.push(
    'Conversation reopen, second suggestion, concurrent save invalidates review and dismissal synchronizes',
  );
  const organized = await a.context().newPage();
  organized.setDefaultTimeout(7500);
  await organized.goto(a.url());
  await navigate(organized);
  await a.bringToFront();
  await button(aside, 'New folder').click();
  await dialog(a).getByRole('textbox').fill('Roadmaps');
  await button(dialog(a), 'Save').click();
  await expect(button(aside, 'Roadmaps')).toHaveAttribute('aria-expanded', 'true');
  await expect(button(organized, 'Roadmaps')).toBeVisible();
  await createResource(a, 'New document');
  await a.locator('.docs-title').fill('North star');
  await editor(a).click();
  await a.keyboard.press('/');
  const menu = a.locator('.docs-command');
  await expect(menu).toBeVisible();
  await a.screenshot({ path: path.join(reports, 'commands.png') });
  await menu.locator('input').fill('Heading 2');
  await menu.locator('input').press('Enter');
  await a.keyboard.insertText('Strategy');
  await expect(editor(a).locator('h2')).toHaveText('Strategy');
  await a.keyboard.press('Enter');
  await a.keyboard.insertText('A paragraph / keeps its slash.');
  await expect(menu).not.toBeVisible();
  await documentAction(a, 'Markdown');
  await source.fill(
    '## Strategy\n\nA paragraph / keeps its slash.\n\n### Milestones\n\n' +
      'Plan the next release.\n\n'.repeat(22) +
      '## Strategy\n\n',
  );
  await source.evaluate((node) => node.setSelectionRange(node.value.length, node.value.length));
  await source.press('/');
  await menu.getByRole('option', { name: 'Heading 3' }).click();
  await a.keyboard.insertText('Delivery');
  await expect(source).toHaveValue(/### Delivery$/);
  await button(a, 'Outline').click();
  const outline = a.locator('.docs-outline');
  await expect(outline.locator('div button')).toHaveCount(4);
  await button(outline, 'Strategy').last().click();
  assert.equal(await source.evaluate((node) => node.selectionStart === node.value.lastIndexOf('## Strategy')), true);
  await saved(a);
  await button(a.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(editor(a).locator('h3').last()).toHaveText('Delivery');
  await expect(editor(a).locator('h2')).toHaveCount(2);
  await button(outline, 'Delivery').click();
  await expect.poll(() => a.locator('.docs-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  await button(outline, 'Strategy').first().click();
  await expect.poll(() => a.locator('.docs-scroll').evaluate((el) => el.scrollTop)).toBeLessThan(220);
  await expect
    .poll(() => editor(a).evaluate((el) => el.querySelector('h2').contains(globalThis.getSelection().anchorNode)))
    .toBe(true);
  result.checks.push('Slash commands in both editors, heading hierarchy and exact navigation to repeated titles');
  const organize = button(aside, 'Organize document · North star');
  await organize.click();
  await button(dialog(a), 'Add to favorites').click();
  await expect(dialog(a)).toHaveCount(0);
  await organize.click();
  await button(dialog(a), 'Pin').click();
  await expect(dialog(a)).toHaveCount(0);
  await button(organized, 'Favorites').click();
  await expect(organized.locator('.docs-row')).toContainText('North star');
  await expect(organized.locator('.docs-row [aria-label=Pinned]')).toBeVisible();
  await button(organized, 'All documents').click();
  await button(organized, 'Roadmaps').click();
  const nested = organized.getByRole('group', { name: 'Roadmaps' }).locator('.docs-row');
  await expect(nested).toContainText('North star');
  await button(aside, 'All documents').click();
  await expect(a.locator('.docs-row').first()).toContainText('North star');
  await a.screenshot({ path: path.join(reports, 'library.png') });
  await button(aside, 'Recently opened').click();
  await expect(a.locator('.docs-row').first()).toContainText('North star');
  await organize.click();
  await button(dialog(a), 'No folder').click();
  await expect(nested).toHaveCount(0);
  await expect(organized.locator('.docs-rows > .docs-entry .docs-row').filter({ hasText: 'North star' })).toBeVisible();
  await organize.click();
  await button(dialog(a), 'Roadmaps').click();
  await expect(nested).toContainText('North star');
  await button(aside, 'All documents').click();
  await button(aside, 'Edit folder · Roadmaps').click();
  await dialog(a).getByRole('textbox').fill('Planning');
  await button(dialog(a), 'Save').click();
  await expect(button(organized, 'Planning')).toBeVisible();
  await button(aside, 'Edit folder · Planning').click();
  await button(dialog(a), 'Delete folder').click();
  await button(dialog(a), 'Delete folder').click();
  await expect(button(organized, 'Planning')).toHaveCount(0);
  await expect(aside.locator('.docs-rows button:focus')).toHaveCount(1);
  await expect(organized.locator('.docs-row').first()).toContainText('North star');
  await button(a, 'Outline').click();
  await organized.locator('.docs-row').first().click();
  await expect(organized.locator('.docs-title')).toHaveValue('North star');
  await organized.locator('.docs-ask').click();
  await expect(organized.locator('.docs-ideas')).toBeVisible();
  await a.locator('.docs-ask').click();
  await input.fill('What is the plan?');
  await input.press('Enter');
  await expect(side.locator('.docs-answer')).toHaveText('refined');
  await expect(organized.locator('.docs-user-turn')).toHaveText('What is the plan?');
  await button(side, 'Conversation history').click();
  await button(dialog(a), 'Delete conversation').click();
  await button(dialog(a), 'Delete conversation').click();
  await expect(dialog(a)).toHaveCount(0);
  await expect(organized.locator('.docs-user-turn')).toHaveCount(0);
  await expect(organized.locator('.docs-ideas')).toBeVisible();
  await expect(editor(a).locator('h3').last()).toHaveText('Delivery');
  result.checks.push('Cross-client conversation deletion leaves the document intact');
  await button(side, 'Close').click();
  await button(organized.locator('.docs-redi'), 'Close').click();
  await createResource(a, 'New document');
  await a.locator('.docs-title').fill('Launch data');
  await editor(a).click();
  await a.keyboard.insertText('Beacons shipped in March.');
  await saved(a);
  await createResource(a, 'New document');
  await a.locator('.docs-title').fill('Team briefing');
  await editor(a).click();
  await a.keyboard.insertText('关键指标 · See ');
  await a.keyboard.press('@');
  const pickDoc = async (name) => {
    const picker = dialog(a).locator('.docs-picker');
    await picker.locator('input').fill(name);
    await picker.locator('input').press('Enter');
  };
  await pickDoc('Launch data');
  const internal = editor(a).locator('.docs-internal-link');
  await expect(internal).toHaveText('Launch data');
  await saved(a);
  const search = aside.locator('.docs-search input');
  await search.fill('指标');
  await expect(aside.locator('.docs-snippet mark')).toHaveText('指标');
  await expect(aside.locator('.docs-row')).toHaveCount(1);
  await a.screenshot({ path: path.join(reports, 'search.png') });
  await search.fill('LAUNCH DATA');
  await expect(aside.locator('.docs-row mark')).toHaveCount(2);
  await expect(aside.locator('.docs-row').first()).toContainText('Launch data');
  await search.fill('');
  await internal.click();
  await expect(a.locator('.docs-title')).toHaveValue('Launch data');
  await a.locator('.docs-title').fill('Launch metrics');
  await saved(a);
  await documentAction(a, 'Document links');
  await expect(dialog(a)).toContainText('Backlinks · 1');
  await a.screenshot({ path: path.join(reports, 'backlinks.png') });
  await dialog(a)
    .getByRole('button', { name: /Team briefing/ })
    .click();
  await expect(internal).toHaveText('Launch data');
  await documentAction(a, 'Document links');
  await expect(dialog(a)).toContainText('Launch metrics');
  await button(dialog(a), 'Close').click();
  await documentAction(a, 'Markdown');
  await source.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
  await source.press('Space');
  await source.press('@');
  await pickDoc('North star');
  await expect(source).toHaveValue(/North star.*#docs/);
  await saved(a);
  await button(a.locator('.docs-page main > header'), 'Visual editor').click();
  await expect(internal).toHaveCount(2);
  result.checks.push(
    'Literal body and title highlights, rich and source mentions, renamed destination and live backlinks',
  );
  await organized.locator('.docs-row').filter({ hasText: 'Team briefing' }).click();
  await expect(editor(organized).locator('.docs-internal-link')).toHaveCount(2);
  await a.locator('.docs-ask').click();
  await expect(input).toBeEditable();
  await expect(button(side, 'Work across documents')).toBeEnabled();
  await input.press('@');
  await pickDoc('Launch metrics');
  const joint = dialog(a);
  await joint.locator('textarea').fill('Compare the selected launch notes');
  await button(joint, 'Send question').click();
  await expect(joint.locator('.docs-answer')).toHaveText('Launch metrics records a March shipment.');
  const bodyForRead = JSON.stringify(requests.at(-1));
  assert.ok(
    bodyForRead.includes('Beacons shipped') &&
      bodyForRead.includes('Team briefing') &&
      !bodyForRead.includes('A paragraph / keeps its slash.'),
  );
  await button(joint, 'Reuse documents').click();
  await expect(joint.locator('.docs-joint-source')).toHaveCount(2);
  await button(joint, 'View').first().click();
  await button(joint, 'View').click();
  await joint.locator('textarea').fill('Revise the two launch notes');
  await button(joint, 'Preview edits · 2').click();
  await expect(joint.locator('.docs-change')).toHaveCount(2);
  await expect(editor(a)).toContainText('关键指标');
  await expect(button(joint, 'Apply to documents · 2')).toBeInViewport();
  await a.screenshot({ path: path.join(reports, 'joint.png'), animations: 'disabled' });
  await organized.locator('.docs-ask').click();
  await button(organized.locator('.docs-redi'), 'Work across documents').click();
  const twinReview = dialog(organized);
  await expect(twinReview.locator('.docs-change')).toHaveCount(2);
  await organized.setViewportSize({ width: 390, height: 780 });
  await expect(button(twinReview, 'Apply to documents · 2')).toBeInViewport();
  await organized.screenshot({ path: path.join(reports, 'joint-compact.png'), animations: 'disabled' });
  await twinReview.locator('input[type=checkbox]').last().uncheck();
  await expect(button(twinReview, 'Apply to documents · 1')).toBeVisible();
  await twinReview.locator('input[type=checkbox]').last().check();
  await button(twinReview, 'Apply to documents · 2').click();
  await organized.setViewportSize({ width: 1440, height: 940 });
  await expect(editor(organized)).toHaveText('Updated briefing.');
  await expect(editor(a)).toHaveText('Updated briefing.');
  await expect(joint.locator('.docs-change')).toHaveCount(0);
  if (await dialog(a).count()) await button(dialog(a), 'Close').click();
  await aside.locator('.docs-row').filter({ hasText: 'Launch metrics' }).click();
  await expect(editor(a)).toHaveText('Updated metrics.');
  await documentAction(a, 'Document links');
  await expect(dialog(a)).toContainText('Backlinks · 0');
  result.checks.push(
    'Explicit multi-document model context, private cross-client review, atomic publication and edge removal',
  );
  await organized.close();
  result.checks.push('Synced folders, pins, favorites and recent visits, rename and non-destructive removal');
  result.loginChallenges = loginChallenges.size;
  assert.deepEqual(
    errors.flat().filter((entry) => !loginChallenges.has(entry)),
    [],
  );
  result.passed = true;
} catch (e) {
  if (last && !last.isClosed() && !(await last.locator('input[type=password], [role=dialog] input').count()))
    await last.screenshot({ path: path.join(reports, 'failure.png') }).catch(() => {});
  throw e;
} finally {
  await browser?.close();
  await stopRuntime(runtime);
  if (provider.listening) {
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
  }
  if (!runtime || runtime.state.exited) {
    if (linked) await unlink(state);
    await rm(root, { recursive: true, force: true });
    result.cleaned = true;
  }
  await writeFile(path.join(reports, 'docs.json'), JSON.stringify(result, null, 2));
  console.log(result);
  assert.equal(result.cleaned, true);
}
