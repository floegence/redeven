import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createSSHSettingsPreviewServer } from './ssh-settings-preview.mjs';

// IMPORTANT: Mount the production Welcome host, appearance, Flower, extensions
// and computer owners. Only their external data/persistence boundary is a fixture.
const output = process.env.REDEVEN_SETTINGS_DESIGN_OUTPUT || fileURLToPath(new URL('../dist/unified-settings-design/', import.meta.url));
await mkdir(output, { recursive: true });
const server = await createSSHSettingsPreviewServer(0, ['unified-settings.html']);
const browser = await chromium.launch();
const report = { cases: [], errors: [], status: 'running' };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => {
    if (message.text().includes('created outside a `createRoot`')) report.errors.push(message.text());
  });
  async function settle() {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})));
    });
  }
  for (const locale of ['en-US', 'zh-CN', 'de-DE']) for (const mode of ['light', 'dark']) for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: mode, reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
    await page.goto(`${server.resolvedUrls.local[0]}unified-settings.html?locale=${locale}&mode=${mode}`);
    await page.locator('#fixture-open').click();
    await page.locator('.floe-theme-picker').waitFor(); await settle();
    assert.ok(await page.evaluate(() => [...document.fonts].some(font => font.family === 'Inter Variable' && font.status === 'loaded')), 'Welcome renders with its published font');
    const dialog = page.locator('.redeven-unified-settings-dialog');
    assert.deepEqual(await dialog.locator('.floe-settings-navigation__label').allTextContents(), [{ 'en-US': 'Preferences', 'zh-CN': '偏好设置', 'de-DE': 'Einstellungen' }[locale], 'Flower'], 'preferences and Flower capabilities have distinct groups');
    if (width === 1280) {
      const search = dialog.getByRole('searchbox');
      await search.fill({ 'en-US': 'font', 'zh-CN': '字体', 'de-DE': 'Schriftart' }[locale]);
      assert.deepEqual(await dialog.locator('[data-settings-nav-item]').evaluateAll(rows => rows.map(row => row.dataset.settingsNavItem)), ['appearance']);
      await search.fill('MCP');
      assert.equal(await dialog.locator('[data-settings-nav-item=extensions]').count(), 1);
      await search.press('Escape');
      assert.ok(await dialog.isVisible());
      assert.equal(await search.inputValue(), '');
      await search.fill('MCP');
      await dialog.locator('[data-settings-nav-item=extensions]').press('Escape');
      assert.equal(await search.inputValue(), '');
      assert.equal(await dialog.locator('input[type=search]:focus').count(), 1);
      await search.fill('MCP');
      await dialog.locator('[data-settings-nav-item=extensions]').press('Enter');
      await settle();
      assert.equal(await dialog.locator('[role=tab][aria-selected=true]:focus').filter({ hasText: 'MCP' }).count(), 1, 'search opens the requested tab and retains keyboard focus');
      await dialog.locator('[data-settings-nav-item=appearance]').click();
      await page.emulateMedia({ forcedColors: 'active' });
      await settle();
      const selection = dialog.locator('[aria-current=page][data-settings-nav-item]');
      assert.equal(await selection.evaluate(row => getComputedStyle(row).forcedColorAdjust), 'none');
      await selection.screenshot({ path: `${output}/${locale}-${mode}-forced-colors.png` });
      await page.emulateMedia({ forcedColors: 'none', colorScheme: mode });
      await search.fill('zzzzz');
      assert.equal(await dialog.locator('[data-settings-nav-item]').count(), 0);
      await dialog.locator('.redeven-settings-dialog-close').click();
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('#fixture-open').click(); await settle();
      assert.equal(await search.inputValue(), '');
      await search.focus();
      await page.keyboard.press('Tab');
      assert.equal(await dialog.locator('.redeven-settings-skip:focus-visible').count(), 1);
      await page.keyboard.press('Enter');
      assert.equal(await dialog.locator('[data-settings-content]:focus').count(), 1);
    }
    assert.equal(await dialog.locator('h1').count(), 0, 'the category title belongs to the header');
    assert.equal(await dialog.locator('h2:not(.sr-only)').count(), 1, 'Theme appears once');
    const modeBox = await page.locator('.floe-theme-picker__modes').boundingBox();
    assert.ok(modeBox.width < 340 && modeBox.height <= 36, JSON.stringify({ locale, width, modeBox }));
    const checkedPresets = await page.locator('.floe-theme-picker__caption > .floe-theme-picker__check').evaluateAll(nodes => nodes.filter(node => getComputedStyle(node).visibility === 'visible').map(node => node.closest('[data-theme-preset]').getAttribute('aria-checked')));
    assert.deepEqual(checkedPresets, ['true'], 'only the selected theme shows a check');
    const language = dialog.locator('.floe-setting-row__control [role="combobox"]');
    assert.ok((await language.boundingBox()).width <= 330);
    const appearanceInput = await language.elementHandle();
    for (const kind of ['mode', 'preset']) {
      await page.evaluate(kind => {
        const selector = kind === 'mode' ? '.floe-theme-picker__modes [aria-checked=false]' : '[data-theme-preset][aria-checked=false]';
        document.querySelector(selector).click();
        window.unifiedSettingsFixture.session.open({ section: 'ai' });
        window.unifiedSettingsFixture.session.open({ section: 'appearance' });
      }, kind);
      await page.waitForFunction(() => !document.querySelector('.floe-theme-picker [aria-busy=true]'));
      assert.equal(await page.evaluate(() => window.unifiedSettingsFixture.writes()), 0, 'returning does not revive a deferred choice');
    }
    if (width < 800) {
      const navigation = dialog.locator('.redeven-settings-dialog-mobile [role=combobox]');
      await navigation.click();
      await page.getByRole('listbox').waitFor();
      assert.equal(await page.getByRole('listbox').count(), 1, 'the header mounts one category popup');
      const revision = await page.evaluate(() => window.unifiedSettingsFixture.session.revision());
      await page.getByRole('option').nth(2).click();
      assert.deepEqual(await page.evaluate(() => ({ section: window.unifiedSettingsFixture.session.target().section, revision: window.unifiedSettingsFixture.session.revision() })), { section: 'ai', revision: revision + 1 }, 'one selection admits one navigation');
      await page.getByRole('listbox').waitFor({ state: 'hidden' });
      await page.evaluate(() => window.unifiedSettingsFixture.session.open({ section: 'appearance' }));
      await navigation.click(); await page.getByRole('listbox').waitFor();
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.getByRole('listbox').waitFor({ state: 'hidden' });
      await page.setViewportSize({ width, height: 900 }); await settle();
      assert.equal(await page.getByRole('listbox').count(), 0, 'resizing back cannot revive a hidden header popup');
    }
    for (const category of ['appearance', 'connection', 'ai', 'flower_providers', 'flower_permissions', 'extensions', 'browser']) {
      await page.evaluate(section => window.unifiedSettingsFixture.session.open({ section }), category);
      if (category === 'ai') await page.locator('.flower-settings-current-model').waitFor();
      if (category === 'flower_providers') {
        await dialog.locator('.flower-settings-provider-add').waitFor();
        assert.equal(await dialog.locator('.flower-settings-current-model').isVisible(), false);
        assert.ok(await dialog.locator('.flower-settings-provider-card').first().evaluate(row => {
          const viewport = row.closest('.redeven-settings-dialog-page');
          return viewport.scrollTop === 0 && row.getBoundingClientRect().top < viewport.getBoundingClientRect().bottom;
        }), 'the first provider appears without scrolling');
      }
      if (category === 'flower_permissions') {
        await page.locator('.flower-settings-permission-grid').waitFor();
        assert.equal(await page.locator('.flower-settings-current-model:visible').count(), 0);
      }
      if (category === 'browser') await page.locator('.flower-computer-host').filter({ hasText: 'Development Mac' }).waitFor();
      await settle();
      const metrics = await dialog.evaluate(element => {
        const page = [...element.querySelectorAll('.redeven-settings-dialog-page')].find(e => !e.hidden);
        const selected = element.querySelector('.floe-settings-navigation__item[aria-current]');
        const header = element.querySelector('.redeven-settings-dialog-heading');
        const content = element.querySelector('.floe-settings-layout__content');
        const sidebar = element.querySelector('.floe-settings-layout__sidebar');
        const model = page.querySelector('.flower-settings-environment');
        return { overflow: page.scrollWidth > page.clientWidth + 1, width: element.getBoundingClientRect().width,
          selected: selected.dataset.settingsNavItem, selectedFill: getComputedStyle(selected).backgroundColor,
          selectedInk: getComputedStyle(selected).color, selectedCount: element.querySelectorAll('[data-settings-nav-item][aria-current=page]').length,
          icons: element.querySelectorAll('[data-settings-nav-item] svg').length,
          rail: getComputedStyle(selected, '::before').content,
          colors: [header, content.parentElement, sidebar].map(e => getComputedStyle(e).backgroundColor),
          modelInset: model ? model.getBoundingClientRect().top - page.getBoundingClientRect().top : undefined,
          emptyFlowerHeader: !!page.querySelector('.flower-settings-title-row') };
      });
      assert.equal(metrics.overflow, false, `${locale}/${mode}/${width}/${category}: overflow`);
      assert.equal(metrics.selectedCount, 1);
      assert.equal(metrics.selected, category);
      assert.equal(metrics.icons, 7);
      assert.equal(metrics.rail, 'none', 'selected rows never have a left rail');
      assert.equal(new Set(metrics.colors).size, 1, 'header/sidebar/body use a continuous background');
      if (category === 'ai') {
        assert.equal(metrics.emptyFlowerHeader, false);
        assert.ok(metrics.modelInset <= 26, `unexpected space before the environment heading: ${metrics.modelInset}`);
      }
      assert.equal(await dialog.locator('.redeven-unified-settings-dialog-root').getByText('Local Environment', { exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => window.unifiedSettingsFixture.writes()), 0, 'navigation does not save');
      await page.screenshot({ path: `${output}/${locale}-${mode}-${width}-${category}.png`, animations: 'disabled' });
      report.cases.push({ locale, mode, width, category, ...metrics });
    }
    if (locale === 'en-US' && mode === 'light') {
      const computer = dialog.getByRole('switch', { name: 'Enable computer use' });
      await computer.press('Space');
      await dialog.locator('.flower-computer-host').waitFor({ state: 'hidden' });
      await computer.press('Space');
      await dialog.locator('.flower-computer-host').waitFor();
      await page.evaluate(() => window.unifiedSettingsFixture.session.open({ section: 'flower_providers' }));
      await dialog.getByRole('switch', { name: 'Disable OpenAI' }).click();
      await dialog.getByRole('switch', { name: 'Enable OpenAI' }).click();
      await dialog.getByRole('switch', { name: 'Disable OpenAI' }).waitFor();
      assert.equal(await page.evaluate(() => window.unifiedSettingsFixture.writes()), 4);
      assert.deepEqual(report.errors, []);
    }
    await page.evaluate(() => window.unifiedSettingsFixture.session.open({ section: 'appearance' }));
    assert.equal(await language.evaluate((element, original) => element === original, appearanceInput), true, 'language control retains identity');
    await language.click(); await page.getByRole('listbox').waitFor();
    await page.evaluate(() => window.unifiedSettingsFixture.session.open({ section: 'ai' }));
    await page.getByRole('listbox').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement === document.getElementById('fixture-open'));
    assert.equal(await page.locator('#fixture-open').evaluate(e => e === document.activeElement), true);
    await page.locator('#fixture-open').click(); await settle();
    if (width === 1280) {
      await page.mouse.click(4, 450); await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement === document.getElementById('fixture-open'));
      assert.equal(await page.locator('#fixture-open').evaluate(e => e === document.activeElement), true);
    } else { await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); }
  }
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
  console.log(`Welcome settings design passed: ${report.cases.length} populated cases, compact controls, single headings, no rails, continuous surfaces, retained inputs, Escape/backdrop and focus return.`);
} finally {
  await writeFile(`${output}/acceptance.json`, JSON.stringify(report, null, 2));
  await browser.close(); await server.close();
}
