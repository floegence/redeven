import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { createSession, openEnvPage, readTLSServerSPKIHash, selectSurface, startRuntime, stopRuntime } from './checkSemanticTerminalCarrier.mjs';

const root = await mkdtemp(path.join(tmpdir(), 'sidebar-'));
const evidence = process.env.FLOEGENCE_TEST_REPORTS ?? root;
const stateRoot = process.env.REDEVEN_TERMINAL_TEST_STATE_ROOT ?? path.join(root, 'state');
const commit = process.env.REDEVEN_TEST_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const report = { commit, stateRoot, root, checks: [] };

async function traceCreation(button, followingGroup) {
  const probe = await button.evaluateHandle(async (trigger, followingGroup) => {
    const group = trigger.closest('[data-terminal-tree-group]');
    const panel = group.closest('[data-terminal-panel-variant]');
    const following = panel.querySelector(`[data-terminal-tree-group="${followingGroup}"]`);
    const header = following.querySelector('[data-terminal-group-header]');
    const sibling = following.querySelector('[data-terminal-session-row]');
    let previousTop = header.getBoundingClientRect().top;
    let stableFrames = 0;
    const deadline = performance.now() + 5000;
    while (stableFrames < 4) {
      if (performance.now() > deadline) throw new Error('Following group did not settle before creation');
      await new Promise(resolve => globalThis.requestAnimationFrame(resolve));
      const top = header.getBoundingClientRect().top;
      stableFrames = top === previousTop ? stableFrames + 1 : 0;
      previousTop = top;
    }
    const slots = () => [...group.querySelectorAll('[data-terminal-motion-slot]')];
    const existing = new Set(slots());
    const observed = new Set();
    const animations = new Set();
    const frames = [];
    const result = new Promise(resolve => trigger.addEventListener('click', () => {
      const start = performance.now();
      const sample = () => {
        const elapsed = performance.now() - start;
        frames.push({ elapsed, header: header.getBoundingClientRect().top, sibling: sibling.getBoundingClientRect().top });
        const added = slots().filter(slot => !existing.has(slot));
        for (const slot of added) {
          observed.add(slot);
          for (const animation of slot.getAnimations()) animations.add(animation.id);
        }
        const id = added[0]?.querySelector('[data-terminal-session-row]')?.dataset.terminalSessionRow;
        const attached = Boolean(id && panel.querySelector(`[data-terminal-runtime-session="${globalThis.CSS.escape(id)}"]`));
        if (elapsed > 10000 || (elapsed > 350 && attached && added.length === 1 && !added[0].getAnimations().length)) {
          resolve({ frames, slots: observed.size, animations: [...animations], attached });
        } else globalThis.requestAnimationFrame(sample);
      };
      sample();
    }, { capture: true, once: true }));
    return { result };
  }, followingGroup);
  try {
    await button.click();
    return await probe.evaluate(({ result }) => result);
  } finally { await probe.dispose(); }
}

let runtime, browser, page;
try {
  runtime = await startRuntime(root, { stateRoot });
  report.stateRoot = await realpath(stateRoot);
  report.port = Number(new URL(runtime.startup.local_ui_url).port);
  const hash = await readTLSServerSPKIHash(runtime.startup.local_ui_url, runtime.authorityCertificatePath);
  browser = await chromium.launch({ args: [`--ignore-certificate-errors-spki-list=${hash}`] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const opened = await openEnvPage(context, new URL('_redeven_proxy/env/', runtime.startup.local_ui_url).href);
  page = opened.page;
  let panel = await selectSurface(page, 'panel');
  const { sessionID } = await createSession(page, panel);
  const session = panel.locator(`[data-terminal-session-id="${sessionID}"]`);
  const createGroup = async name => {
    await panel.getByTestId('terminal-sidebar-add-group').click();
    const dialog = page.getByRole('dialog', { name: 'New group', exact: true });
    await dialog.getByRole('textbox').first().fill(name);
    await dialog.getByTestId('terminal-group-path-input').fill(root);
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    const header = panel.locator('[data-terminal-group-header][draggable="true"]').filter({ hasText: name });
    await expect(header).toHaveAttribute('draggable', 'true');
    return header;
  };
  const first = await createGroup('Build');
  const second = await createGroup('Review');
  const groupId = await first.getAttribute('data-terminal-group-header');
  const reviewId = await second.getAttribute('data-terminal-group-header');
  await second.getByRole('button', { name: 'New session in Review' }).click();
  await expect(panel.locator(`[data-terminal-group-sessions="${reviewId}"] [data-terminal-session-drag-handle][draggable="true"]`)).toBeVisible();
  await panel.evaluate(async element => {
    await Promise.allSettled(element.getAnimations({ subtree: true }).filter(animation => animation.id.startsWith('terminal-row-')).map(animation => animation.finished));
  });
  report.creations = [];
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion });
    const trace = await traceCreation(panel.getByRole('button', { name: 'New session in Default' }), reviewId);
    report.creations.push({ reducedMotion, ...trace });
    assert(trace.attached);
    assert.equal(trace.slots, 1);
    assert.deepEqual(trace.animations, reducedMotion === 'reduce' ? [] : ['terminal-row-enter']);
    for (const target of ['header', 'sibling']) {
      const positions = trace.frames.map(frame => frame[target]);
      let maximum = positions[0];
      for (const position of positions) {
        assert(position >= maximum - 0.5, `${target} reversed by ${maximum - position}px`);
        maximum = Math.max(position, maximum);
      }
      assert(Math.abs(positions.at(-1) - positions[0] - 34) < 0.5, `${target} must move by one row`);
    }
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  report.checks.push('one slot per creation and monotonic displacement of the following group and session with normal and reduced motion');
  await second.dragTo(first, { targetPosition: { x: 48, y: 2 } });
  await expect(panel.locator('[data-terminal-group-header]').nth(1)).toHaveText('Review');
  await session.dragTo(first);
  const children = panel.locator(`[data-terminal-group-sessions="${groupId}"]`);
  await expect(children.locator(`[data-terminal-session-id="${sessionID}"]`)).toBeVisible();
  await first.getByRole('button', { name: 'New session in Build' }).click();
  const members = children.locator('[data-terminal-session-id]:not([inert] *)');
  await expect(members).toHaveCount(2);
  const fresh = children.locator(`[data-terminal-session-drag-handle][draggable="true"]:not([data-terminal-session-drag-handle="${sessionID}"], [inert] *)`);
  await expect(fresh).toHaveCount(1);
  const nextId = await fresh.getAttribute('data-terminal-session-drag-handle');
  await fresh.dragTo(members.first(), { targetPosition: { x: 64, y: 2 } });
  await expect(members.first()).toHaveAttribute('data-terminal-session-id', nextId);
  const toggle = first.locator('[aria-expanded]');
  await toggle.click();
  await expect(children).toHaveCount(0);
  await toggle.click();
  await expect(members).toHaveCount(2);
  await children.locator(`[data-terminal-session-close="${nextId}"]`).click();
  await expect(members).toHaveCount(1);
  await second.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete group', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /delete/i }).click();
  await expect(second).toHaveCount(0);
  report.checks.push('group creation, reordering, disclosure and deletion, session creation, relocation, reordering and closure');

  const views = panel.locator('[data-terminal-view-id]');
  for (const preset of ['Single pane', 'Two columns']) {
    await panel.getByRole('button', { name: 'New view', exact: true }).click();
    await page.getByRole('button', { name: preset, exact: true }).click();
  }
  await expect(views).toHaveCount(2);
  const viewId = await views.last().getAttribute('data-terminal-view-id');
  await views.last().dragTo(views.first(), { targetPosition: { x: 64, y: 2 } });
  await expect(views.first()).toHaveAttribute('data-terminal-view-id', viewId);
  await expect(views.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('status', { name: 'Saving views', exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(evidence, 'terminal-sidebar.png') });
  await page.reload();
  panel = await selectSurface(page, 'panel');
  const restored = panel.locator('[data-terminal-view-id]').first();
  await expect(restored).toHaveAttribute('data-terminal-view-id', viewId);
  await restored.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move down', exact: true }).click();
  const moved = panel.locator('[data-terminal-view-id]').last();
  await expect(moved).toHaveAttribute('data-terminal-view-id', viewId);
  await moved.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete view', exact: true }).click();
  await expect(panel.locator('[data-terminal-view-id]')).toHaveCount(1);
  await expect(panel.locator(`[data-terminal-session-id="${sessionID}"]`)).toBeVisible();
  report.checks.push('view creation, drag and menu sorting, persistence after reload, deletion with surviving PTY');
  assert.deepEqual(opened.problems.page, []);
  report.status = 'passed';
} catch (error) {
  report.error = String(error.stack ?? error);
  if (page) await page.screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await stopRuntime(runtime);
  if (runtime) {
    await writeFile(path.join(evidence, 'runtime.log'), runtime.state.stderr);
    assert(runtime.state.exited);
    const probe = createServer();
    await new Promise((resolve, reject) => probe.once('error', reject).listen(report.port, '127.0.0.1', resolve));
    await new Promise(resolve => probe.close(resolve));
    report.portReleased = true;
  }
  await writeFile(path.join(evidence, 'terminal-sidebar-motion.json'), JSON.stringify(report, null, 2));
}
