import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createBuiltDistTLS, trustBuiltDistWebTransport } from './checkPackagedRenderer.mjs';
import { createContinuityServer, navigationKey, navigationRecord } from './fixtures/startupContinuity.mjs';

const tls = await createBuiltDistTLS();
let server, browser;
try {
  server = await createContinuityServer(tls);
  browser = await chromium.launch({ args: [`--ignore-certificate-errors-spki-list=${tls.certificateSPKIHash}`] });
  for (const [source, selector, target] of [
    ['new', '[data-plugin-creation-workspace]', 'monitor'],
    ['library', '[data-plugin-draft-library]', 'files'],
    ['', '[data-plugin-center-view]', 'terminal'],
  ]) {
    const context = await browser.newContext({ viewport: { width: 1543, height: 976 } });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      await trustBuiltDistWebTransport(page, tls);
      await page.addInitScript(({ key, record }) => {
        localStorage.setItem(key, JSON.stringify(record));
        localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      }, { key: navigationKey, record: navigationRecord('applications') });
      const url = new URL('_redeven_proxy/env/', server.baseURL);
      if (source) url.searchParams.set('plugin_draft', source);
      await page.goto(url.href);
      const rail = page.locator('nav[data-floe-shell-slot="activity-bar"]');
      const item = id => rail.locator(`[data-floe-bar-key="${id}"]`);
      if (source) await page.locator(selector).waitFor();
      await item('ai').click();
      await page.locator('[data-activity-flower-full-page-host]:visible').waitFor();
      await item('plugins').click();
      await page.locator(selector).waitFor();
      const trigger = page.locator('.flower-island-trigger');
      await trigger.focus();
      await page.keyboard.press('ArrowDown');
      await page.locator('[data-island-ask]').click();
      const editor = source === 'new' ? '[data-plugin-creation-flower] textarea' : '[data-floe-prompt-card] textarea';
      await page.waitForFunction(selector => globalThis.document.activeElement?.matches(selector), editor);
      if (source === 'new') assert.equal(await page.locator('[data-floe-prompt-card]:visible').count(), 0);
      else await page.keyboard.press('Escape');
      const workspace = page.locator('[data-plugin-creation-content-host="activity"]');
      const sampled = await workspace.evaluateHandle(element => {
        const leftEdges = new Set();
        let frame;
        const sample = () => {
          leftEdges.add(element.getBoundingClientRect().left);
          frame = globalThis.requestAnimationFrame(sample);
        };
        sample();
        return () => { globalThis.cancelAnimationFrame(frame); return [...leftEdges]; };
      });
      await item(target).click();
      await page.locator('[data-plugin-page-viewport]').waitFor({ state: 'hidden' });
      await workspace.locator(`[data-floe-keep-alive-view="${target}"]`).waitFor();
      await workspace.evaluate(async element => {
        const nextFrame = () => new Promise(resolve => globalThis.requestAnimationFrame(resolve));
        await nextFrame();
        const shell = element.closest('[data-floe-shell]');
        const sidebar = shell.querySelector(':scope [data-floe-shell-slot="main-layout"] > [data-floe-shell-slot="sidebar"]');
        await Promise.all((sidebar?.getAnimations() ?? []).map(animation => animation.finished));
        await nextFrame();
      });
      const leftEdges = await sampled.evaluate(stop => stop());
      const railRight = await rail.evaluate(element => element.getBoundingClientRect().right);
      assert.ok(leftEdges.every(left => Math.abs(left - railRight) < 1), `${source || 'center'} -> ${target}: ${JSON.stringify(leftEdges)} (rail ends at ${railRight})`);
      console.log(`PASS ${source || 'center'} -> ${target}: workspace stayed at ${railRight}px`);
    } finally { await context.close(); }
  }
  for (const [query, localEditor] of [
    ['surface=tessiven&window=service-canvas', '.tessiven textarea'],
    ['surface=automation', '.automation-flower-entry textarea'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    try {
      await trustBuiltDistWebTransport(page, tls);
      await page.addInitScript(({ key, record }) => {
        localStorage.setItem(key, JSON.stringify(record));
        localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
      }, { key: navigationKey, record: navigationRecord('automation') });
      await page.goto(new URL(`_redeven_proxy/env/?${query}`, server.baseURL).href);
      if (query === 'surface=automation') await page.locator('[data-automation-workspace]').waitFor();
      const trigger = page.locator('.flower-island-trigger');
      await trigger.focus();
      await page.keyboard.press('ArrowDown');
      await page.locator('[data-island-ask]').click();
      await page.waitForFunction(selector => globalThis.document.activeElement?.matches(selector), localEditor);
      const editor = await page.locator(localEditor).elementHandle();
      await trigger.focus();
      await page.keyboard.press('ControlOrMeta+Shift+j');
      await page.waitForFunction(element => element === globalThis.document.activeElement, editor);
      assert.equal(await page.locator('[data-floe-prompt-card]:visible').count(), 0);
      console.log(`PASS ${query}: island and shortcut focus the same embedded editor`);
    } finally { await page.close(); }
  }
} finally { await browser?.close(); await server?.close(); await tls.cleanup(); }
