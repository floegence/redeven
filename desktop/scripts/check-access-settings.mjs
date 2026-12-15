import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createSSHSettingsPreviewServer } from './ssh-settings-preview.mjs';

const output = process.env.REDEVEN_ACCESS_OUTPUT || fileURLToPath(new URL('../dist/access-settings-acceptance/', import.meta.url));
await mkdir(output, { recursive: true });
const server = await createSSHSettingsPreviewServer(0);
await server.watcher.close();
const browser = await chromium.launch({ headless: true });
const report = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  pid: process.pid, url: server.resolvedUrls.local[0], output, cases: [], errors: [], status: 'running' };
try {
  const { createDesktopI18n } = await server.ssrLoadModule(fileURLToPath(new URL('../src/shared/i18n/index.ts', import.meta.url)));
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', error => report.errors.push(error.message));
  const dialog = page.getByRole('dialog');
  let t = createDesktopI18n('en-US').t;
  const button = key => dialog.getByRole('button', { name: t(key), exact: true });
  const body = () => dialog.locator('.environment-settings-scroll:visible');
  const footer = () => dialog.locator('.environment-settings-actions:visible');
  async function inspectFeedback(key, screenshot) {
    const message = t(key);
    const trigger = dialog.getByRole('button', { name: `${t('toast.notice')}: ${message}`, exact: true });
    await trigger.click();
    const details = page.locator('[data-floe-status-details]');
    await details.getByText(message, { exact: true }).waitFor();
    if (screenshot) await capture(screenshot);
    await page.keyboard.press('Escape');
    await details.waitFor({ state: 'detached' });
  }
  async function open(locale = 'en-US', preset = 'classic-light', target = 'Local Environment', suffix = '') {
    t = createDesktopI18n(locale).t;
    await page.goto(`${report.url}environment-endpoints.html?locale=${locale}&preset=${preset}${suffix}`);
    await page.locator(`[data-environment="${target}"] > button`).click();
    await button('accessFlow.changeAccess').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-floe-dialog-panel]')).opacity === '1');
  }
  const capture = name => page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' });
  async function layout(name) {
    const bounds = await dialog.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width + 1 && bounds.y + bounds.height <= page.viewportSize().height + 1, `${name}: clipped dialog`);
    assert.equal(await dialog.evaluate(panel => panel.scrollWidth > panel.clientWidth), false, `${name}: dialog overflow`);
    assert.equal(await body().evaluate(el => el.scrollWidth > el.clientWidth), false, `${name}: content overflow`);
    assert.equal(await dialog.evaluate(panel => panel.scrollHeight > panel.clientHeight), false, `${name}: only the body scrolls`);
    const wrappedLabels = await dialog.evaluate(panel => {
      const failures = [];
      for (const button of panel.querySelectorAll('button')) {
        if (!button.checkVisibility()) continue;
        const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent.trim() || !node.parentElement.checkVisibility({ visibilityProperty: true }) || node.parentElement.closest('[aria-hidden="true"]')) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          if (new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => rect.top)).size > 1) failures.push(node.textContent);
        }
      }
      return failures;
    });
    assert.deepEqual(wrappedLabels, [], `${name}: button labels must stay on one line`);
    const before = await footer().boundingBox();
    await body().evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.equal((await footer().boundingBox()).y, before.y, `${name}: footer moves while reading`);
    await body().evaluate(el => { el.scrollTop = 0; });
  }
  async function editAccess() {
    await button('accessFlow.changeAccess').click();
    await dialog.locator('.environment-access-advanced summary').click();
  }
  async function assertA11y() {
    const require = createRequire(new URL('../../internal/envapp/ui_src/package.json', import.meta.url));
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const violations = await page.evaluate(async () => (await window.axe.run('.redeven-environment-settings-dialog', {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'],
    })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })));
    assert.deepEqual(violations, []);
  }
  const locales = ['en-US', 'zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'de-DE', 'fr-FR', 'es-ES', 'pt-BR', 'ru-RU'];
  for (const preset of ['classic-light', 'ocean']) for (const locale of locales) for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await open(locale, preset, 'Local Environment', '&password=1');
    await button('accessFlow.manageProtection').click();
    const card = dialog.getByRole('region', { name: t('settings.passwordTitle'), exact: true });
    const change = card.getByRole('button', { name: t('accessFlow.changePassword'), exact: true });
    const remove = card.getByRole('button', { name: t('accessFlow.removePassword'), exact: true });
    await remove.waitFor();
    await layout(`password-${preset}-${locale}-${width}`);
    assert.equal(await change.isEnabled(), true);
    assert.equal(await remove.isEnabled(), true);
    for (const control of [change, remove]) {
      const geometry = await control.evaluate(el => ({ height: el.getBoundingClientRect().height, cursor: getComputedStyle(el).cursor, overflow: el.scrollWidth > el.clientWidth }));
      assert.ok(geometry.height >= 32); assert.equal(geometry.cursor, 'pointer'); assert.equal(geometry.overflow, false);
    }
    const shells = await dialog.locator('.access-flow-password-setting, .two-factor-setting').evaluateAll(elements => elements.map(el => {
      const s = getComputedStyle(el); return { background: s.backgroundColor, border: s.border, radius: s.borderRadius, padding: s.padding };
    }));
    assert.deepEqual(shells[0], shells[1], 'password and two-factor cards share one visual treatment');
    await change.focus(); await page.keyboard.press('Tab');
    assert.equal(await remove.evaluate(el => el === document.activeElement), true, 'password actions are adjacent in keyboard order');
    if (locale === 'zh-CN' && [1280, 390].includes(width)) {
      await remove.evaluate(el => el.blur()); await capture(`password-${preset}-${locale}-${width}`);
    }
    await remove.click(); await button('common.cancel').click();
    await layout(`pending-footer-${preset}-${locale}-${width}`);
    const actions = footer().locator('.environment-access-actions');
    const geometry = await actions.getByRole('button').evaluateAll(buttons => buttons.map(el => {
      const rect = el.getBoundingClientRect(); return { top: rect.y, center: rect.y + rect.height / 2, height: rect.height };
    }));
    assert.equal(geometry.length, 3);
    assert.ok(Math.max(...geometry.map(b => b.height)) - Math.min(...geometry.map(b => b.height)) <= 1, 'all footer actions use the same height');
    for (const first of geometry) for (const second of geometry) {
      if (Math.abs(first.top - second.top) <= 1) assert.ok(Math.abs(first.center - second.center) <= 1, 'actions within each reflowed row share a baseline');
    }
    if (width === 1280) assert.ok(Math.max(...geometry.map(b => b.center)) - Math.min(...geometry.map(b => b.center)) <= 1);
    assert.equal(await actions.getByRole('button').last().innerText(), t('accessFlow.checkChanges'));
    assert.equal(await footer().locator('.access-flow-footer-feedback button').count(), 0);
    if (locale === 'zh-CN' && [1280, 390].includes(width)) await capture(`overview-pending-${preset}-${locale}-${width}`);
  }
  report.cases.push('grouped-password-actions-matching-security-cards-and-aligned-footer-in-10-locales-2-themes-3-widths');
  await page.setViewportSize({ width: 640, height: 900 });
  await open('fr-FR', 'ocean', 'Local Environment', '&password=1');
  await button('accessFlow.manageProtection').click();
  await page.addStyleTag({ content: '.access-flow-security-settings :is(button, p, h3, span) { font-size: 24px !important; }' });
  await layout('password-enlarged-text'); await capture('password-enlarged-text');
  await page.setViewportSize({ width: 1280, height: 900 });
  await open('zh-CN', 'classic-light', 'Local Environment', '&password=1');
  await button('accessFlow.manageProtection').click(); await assertA11y();
  await button('accessFlow.changePassword').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  await dialog.locator('.access-flow-review').waitFor();
  assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_password_mode), 'clear');
  assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_bind), 'localhost:23998');
  assert.equal(await page.evaluate(() => window.accessFixture.security.password_configured), true, 'entering review never removes the active password');
  await button('common.cancel').click();
  const overviewActions = footer().getByRole('button');
  const overviewGeometry = await overviewActions.evaluateAll(buttons => buttons.map(el => {
    const rect = el.getBoundingClientRect(); return { center: rect.y + rect.height / 2, height: rect.height };
  }));
  assert.equal(overviewGeometry.length, 3);
  assert.ok(Math.max(...overviewGeometry.map(b => b.center)) - Math.min(...overviewGeometry.map(b => b.center)) <= 1, 'review, close and discard share one vertical baseline');
  assert.ok(Math.max(...overviewGeometry.map(b => b.height)) - Math.min(...overviewGeometry.map(b => b.height)) <= 1, 'footer actions share one height');
  const pendingFeedback = await footer().locator('.access-flow-footer-feedback .access-flow-notice').boundingBox();
  assert.ok(Math.abs(pendingFeedback.y + pendingFeedback.height / 2 - overviewGeometry[0].center) <= 1, 'single-line feedback aligns with the action group');
  assert.equal(await footer().locator('.access-flow-footer-feedback button').count(), 0, 'feedback never owns a competing action row');
  await capture('overview-pending-zh-CN');
  await button('settings.discardChanges').click();
  assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_password_mode), 'keep');
  await open('en-US', 'classic-light', 'Local Environment', '&secure=enabled');
  await button('accessFlow.manageProtection').click(); await button('accessFlow.removePassword').click();
  assert.ok((await dialog.locator('.access-flow-plan').innerText()).includes(t('accessFlow.removePassword')));
  assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_password_mode), 'keep');
  await open(); await button('accessFlow.manageProtection').click(); await button('accessFlow.setPassword').waitFor();
  assert.equal(await button('accessFlow.removePassword').count(), 0);
  await button('accessFlow.setPassword').click(); await page.locator('#local-ui-password').waitFor();
  const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const touchPage = await touchContext.newPage();
  await touchPage.goto(`${report.url}environment-endpoints.html?locale=en-US&password=1`);
  await touchPage.locator('[data-environment="Local Environment"] > button').tap();
  await touchPage.getByRole('button', { name: 'Manage protection', exact: true }).tap();
  for (const control of await touchPage.locator('.access-flow-password-actions button').all()) assert.ok((await control.boundingBox()).height >= 44);
  await touchContext.close();
  report.cases.push('password-keyboard-review-cancel-protected-removal-setup-touch-and-accessibility');

  if (!process.argv.includes('--password-only')) {
  await open('zh-CN'); await layout('overview'); await capture('overview-zh-CN');
  assert.equal(await page.locator('#local-ui-port').count(), 0, 'opening shows tasks, not unrelated fields');
  await editAccess(); await layout('access'); await capture('access-zh-CN');
  assert.ok((await page.locator('#local-ui-port').boundingBox()).width <= 128, 'port remains compact');
  report.cases.push('task-overview-and-fixed-footer');

  const presets = process.argv.includes('--interactions-only') ? builtInShellThemePresets.filter(p => ['classic-light', 'ocean'].includes(p.name)) : builtInShellThemePresets;
  for (const preset of presets) for (const locale of locales) {
    await open(locale, preset.name); await layout(`${preset.name}/${locale}/overview`);
    await button('accessFlow.changeAccess').click(); await layout(`${preset.name}/${locale}/access`);
    if (['zh-CN', 'en-US'].includes(locale) && ['classic-light', 'ocean'].includes(preset.name)) await capture(`access-${preset.name}-${locale}`);
  }
  report.cases.push(`${presets.length}-themes-by-${locales.length}-locales`);
  await open(); await editAccess();
  await page.locator('#local-ui-port').click();
  const focus = await page.locator('#local-ui-port').evaluate(async input => {
    input.blur();
    const read = () => { const s = getComputedStyle(input), b = input.getBoundingClientRect(); return { width: b.width, height: b.height, padding: s.padding, border: s.borderWidth, background: s.backgroundColor, shadow: s.boxShadow, outline: s.outlineStyle, color: s.borderColor }; };
    await Promise.all(input.getAnimations().map(a => a.finished.catch(() => {})));
    const before = read(); input.focus(); await Promise.all(input.getAnimations().map(a => a.finished.catch(() => {}))); return { before, after: read(), focused: document.activeElement === input };
  });
  for (const key of ['width', 'height', 'padding', 'border', 'background', 'shadow']) assert.equal(focus.before[key], focus.after[key]);
  assert.equal(focus.focused, true);
  assert.equal(focus.after.outline, 'none'); assert.notEqual(focus.before.color, focus.after.color);
  await page.locator('#local-ui-port').fill('99999'); await button('accessFlow.checkChanges').click();
  assert.equal(await page.locator('#local-ui-port').evaluate(el => el === document.activeElement), true);
  await page.locator('#local-ui-port').fill('25000'); await button('accessFlow.checkChanges').click();
  await button('settings.saveForNextRestart').click(); await button('accessFlow.changeAccess').waitFor();
  await dialog.locator('.redeven-address-group--summary > summary').click();
  await dialog.getByText('http://localhost:23998/', { exact: true }).waitFor();
  assert.ok((await dialog.innerText()).includes('http://localhost:23998/'), 'saved draft does not replace the current connection');
  await dialog.getByText(t('settings.pendingChanges'), { exact: true }).waitFor();
  await capture('saved-for-later'); await button('accessFlow.checkChanges').click(); await button('settings.saveAndRestart').click();
  assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_bind), 'localhost:25000');
  report.cases.push('input-focus-validation-and-save-timings');

  await open(); await button('accessFlow.changeAccess').click(); await button('settings.sharedLocalNetworkLabel').click(); await button('accessFlow.checkChanges').click();
  await page.locator('#local-ui-password').fill('test-only-password'); await page.locator('#access-password-confirm').fill('mismatch'); await button('security.continue').click();
  await footer().getByRole('alert').waitFor(); assert.equal(await page.locator('#access-password-confirm').evaluate(el => el === document.activeElement), true);
  const passwordDraft = () => page.evaluate(() => {
    const draft = window.accessFixture.draft;
    return { mode: draft.local_ui_password_mode, empty: draft.local_ui_password === '' };
  });
  assert.deepEqual(await passwordDraft(), { mode: 'keep', empty: true });
  await button('common.cancel').click();
  await footer().getByText(t('settings.unsavedChanges'), { exact: true }).waitFor();
  await capture('network-after-cancel');
  await button('accessFlow.checkChanges').click();
  assert.equal(await page.locator('#local-ui-password').inputValue(), '');
  assert.equal(await page.locator('#access-password-confirm').inputValue(), '');
  await page.locator('#local-ui-password').fill('test-only-password');
  await page.locator('#access-password-confirm').fill('test-only-password'); await button('security.continue').click();
  assert.ok(!(await dialog.locator('.access-flow-review').innerText()).includes('test-only-password'));
  await capture('network-review'); await assertA11y(); await button('settings.saveForNextRestart').click();
  assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_password), '');
  report.cases.push('network-password-confirmation-and-secret-free-review');

  await open('en-US', 'classic-light', 'Local Environment', '&secure=enabled');
  await button('accessFlow.changeAccess').click(); await dialog.getByRole('radio', { name: 'HTTP', exact: true }).click(); await button('accessFlow.verifyContinue').click();
  await capture('protected-change-plan'); await button('accessFlow.verifyContinue').click();
  assert.equal(await dialog.count(), 1, 'owner verification is part of the same dialog');
  await dialog.getByLabel(t('security.password'), { exact: true }).fill('wrong'); await dialog.getByLabel(t('security.code'), { exact: true }).fill('123456'); await button('security.continue').click();
  await inspectFeedback('security.invalidCredentials', 'verification-error-with-fields');
  await dialog.getByLabel(t('security.password'), { exact: true }).fill('test-only-owner'); await button('security.continue').click();
  await button('security.disable').click(); await dialog.locator('.access-flow-review').waitFor();
  assert.equal(await page.evaluate(() => window.accessFixture.security.enabled), false);
  assert.equal(await page.evaluate(() => window.accessFixture.requests.filter(r => r.action === 'commit').length), 1);
  await button('common.cancel').click(); await dialog.getByText(t('accessFlow.securityDisabled'), { exact: true }).waitFor();
  report.cases.push('protected-http-explicit-identity-commit-and-cancel');

  for (const preset of ['classic-light', 'ocean']) for (const locale of locales) {
    await open(locale, preset, 'Local Environment', '&secure=enabled');
    await button('accessFlow.manageProtection').click(); await button('security.manage').click(); await button('security.disable').click();
    await layout(`${preset}/${locale}/authenticator-code`);
    const code = dialog.getByLabel(t('security.code'), { exact: true });
    const password = dialog.getByLabel(t('security.password'), { exact: true });
    assert.ok((await code.locator('..').locator('..').boundingBox()).width < (await password.boundingBox()).width);
    assert.equal(await code.getAttribute('autocomplete'), 'one-time-code');
    assert.equal(await code.getAttribute('inputmode'), 'numeric');
    await password.fill('test-only-owner'); await code.fill('12345');
    assert.equal(await button('security.continue').isEnabled(), false);
    await code.press('Enter');
    assert.equal(await page.evaluate(() => window.accessFixture.requests.filter(r => r.action === 'disable').length), 0);
    await code.fill('012 345'); assert.equal(await code.inputValue(), '012345');
    await code.press('End'); await code.press('ArrowLeft'); await code.press('Backspace');
    assert.equal(await code.inputValue(), '01235');
    await code.press('4'); assert.equal(await code.inputValue(), '012345');
    for (let step = 0; step < 6; step++) await code.press('ArrowLeft');
    await code.press('Shift+ArrowRight'); await code.press('9');
    assert.equal(await code.inputValue(), '912345');
    await code.fill('012345'); await code.press('End');
    const codeFocus = await code.evaluate(async input => {
      const surface = input.closest('[data-floe-input-surface]');
      const read = () => { const s = getComputedStyle(surface), b = surface.getBoundingClientRect(); return { width: b.width, height: b.height, border: s.borderWidth, background: s.background, shadow: s.boxShadow, color: s.borderColor }; };
      input.blur(); await Promise.all(input.getAnimations().map(a => a.finished.catch(() => {}))); const before = read();
      input.focus(); await Promise.all(input.getAnimations().map(a => a.finished.catch(() => {})));
      return { before, after: read(), inputScroll: input.scrollLeft, surfaceScroll: surface.scrollLeft, outline: getComputedStyle(input).outlineStyle };
    });
    for (const key of ['width', 'height', 'border', 'background', 'shadow']) assert.equal(codeFocus.before[key], codeFocus.after[key]);
    assert.notEqual(codeFocus.before.color, codeFocus.after.color);
    assert.equal(codeFocus.outline, 'none'); assert.equal(codeFocus.inputScroll, 0); assert.equal(codeFocus.surfaceScroll, 0);
    if (locale === 'zh-CN') { await capture(`six-digit-code-${preset}`); await assertA11y(); }
    await button('security.useRecovery').click();
    const recovery = dialog.getByLabel(t('security.recoveryCode'), { exact: true });
    assert.equal(await recovery.inputValue(), '');
    assert.equal(await recovery.getAttribute('inputmode'), 'text');
    await recovery.fill('recovery-abcd-1234');
    await button('security.useAuthenticator').click(); assert.equal(await code.inputValue(), '');
    assert.equal(await code.evaluate(input => input === document.activeElement), true);
  }
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const ownerCode = dialog.getByLabel(t('security.code'), { exact: true });
  await page.evaluate(() => navigator.clipboard.writeText('123 456'));
  await ownerCode.press('ControlOrMeta+V'); assert.equal(await ownerCode.inputValue(), '123456');
  await ownerCode.fill('000000'); await button('security.continue').click(); await inspectFeedback('security.invalidCode');
  assert.equal(await ownerCode.getAttribute('aria-invalid'), 'true');
  await ownerCode.fill('123456'); await button('security.continue').click();
  await dialog.getByText(t('security.disableHelp'), { exact: true }).waitFor();
  await button('security.disable').click();
  assert.equal(await page.evaluate(() => window.accessFixture.security.enabled), false);
  await page.setViewportSize({ width: 390, height: 844 });
  await open('zh-CN', 'ocean', 'Local Environment', '&secure=enabled');
  await button('accessFlow.manageProtection').click(); await button('security.manage').click(); await button('security.disable').click();
  await dialog.getByLabel(t('security.code'), { exact: true }).fill('012345'); await layout('six-digit-code-narrow'); await capture('six-digit-code-narrow');
  await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
  await layout('six-digit-code-enlarged'); await capture('six-digit-code-enlarged');
  await page.setViewportSize({ width: 1280, height: 900 });
  report.cases.push('six-digit-code-editing-paste-recovery-focus-and-20-localized-layouts');

  await open('en-US', 'ocean', 'Local Environment', '&secure=ready');
  await button('accessFlow.manageProtection').click(); await button('security.setup').click();
  await dialog.locator('.two-factor-qr img').waitFor();
  assert.equal(await dialog.locator('.two-factor-manual').evaluate(details => details.open), false);
  await dialog.locator('.two-factor-manual summary').click();
  await dialog.locator('.two-factor-manual code').waitFor();
  const setupKey = await dialog.locator('.two-factor-manual code').textContent();
  assert.ok(setupKey);
  await button('security.copyKey').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), setupKey);
  await button('security.copied').waitFor();
  await capture('authenticator-ocean');
  await dialog.locator('#two-factor-verify input').fill('123456'); await button('security.continue').click();
  await dialog.getByText(t('security.recoveryTitle'), { exact: true }).waitFor();
  assert.equal(await button('security.enable').isEnabled(), false);
  assert.equal(await dialog.locator('.two-factor-recovery-codes code').count(), 8);
  await button('security.copy').click();
  await button('security.copied').waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).split('\n').length, 8);
  await capture('recovery-codes-ocean');
  const savedCodes = dialog.getByRole('checkbox', { name: t('security.saved'), exact: true });
  await dialog.locator('label').filter({ hasText: t('security.saved') }).click();
  assert.equal(await savedCodes.isChecked(), true);
  await button('security.enable').click();
  assert.equal(await page.evaluate(() => window.accessFixture.security.enabled), true);
  report.cases.push('inline-enrollment-and-explicit-recovery-confirmation');

  await open('zh-CN', 'classic-light', 'Local Environment', '&missing-certificate=1');
  await dialog.locator('.access-flow-summary').getByText(t('settings.certificateMissing'), { exact: true }).waitFor();
  await button('accessFlow.changeAccess').click();
  await dialog.getByRole('radio', { name: t('settings.httpsLabel'), exact: true }).click();
  await button('accessFlow.checkChanges').click();
  await button('settings.generateCertificate').waitFor();
  await button('accessFlow.checkChanges').click();
  assert.equal(await button('settings.saveForNextRestart').isEnabled(), true);
  assert.equal(await button('settings.saveAndRestart').isEnabled(), false);
  await dialog.locator('.access-flow-review dd').getByText(t('security.off'), { exact: true }).waitFor();
  await capture('https-review-prerequisite-zh-CN');
  await button('security.configureHTTPS').click(); await button('settings.generateCertificate').waitFor();
  report.cases.push('missing-certificate-allows-review-and-later-save-with-setup-return');

  await open('en-US', 'classic-light', 'Local Environment', '&missing-certificate=1');
  await button('accessFlow.manageProtection').click(); await button('security.configureHTTPS').click();
  const blocked = dialog.locator('[data-redeven-tooltip-anchor]').filter({ has: page.getByRole('button', { name: t('settings.saveAndRestart'), exact: true }) });
  await blocked.focus(); await page.getByRole('tooltip').waitFor();
  await button('settings.generateCertificate').click();
  assert.equal(await page.evaluate(() => window.accessFixture.requests.filter(r => r.operation === 'install').length), 0, 'creation never installs trust');
  await button('settings.trustCertificate').click(); await dialog.getByText(t('settings.certificateTrusted'), { exact: true }).waitFor();
  await button('accessFlow.exportCertificate').click(); await inspectFeedback('accessFlow.certificateExported');
  await capture('https-prepared'); await assertA11y();
  report.cases.push('https-prerequisite-tooltip-create-trust-export');

  for (const [locale, preset, width, failure] of [['en-US', 'classic-light', 1280, '1'], ['zh-CN', 'ocean', 390, 'once']]) {
    await page.setViewportSize({ width, height: 900 });
    await open(locale, preset, 'Local Environment', `&missing-certificate=1&certificate-error=${failure}`);
    await button('accessFlow.manageProtection').click(); await button('security.configureHTTPS').click(); await button('settings.generateCertificate').click();
    const alert = dialog.locator('.environment-certificate-body [role="alert"]');
    await alert.waitFor();
    assert.equal((await alert.innerText()).trim(), t('settings.certificateOperationFailed'));
    assert.equal(await button('common.retry').getAttribute('aria-describedby'), await alert.getAttribute('id'));
    assert.equal(await page.locator('[data-floe-status-details]').count(), 0);
    assert.equal(await dialog.getByText(t('accessFlow.restartHandoff'), { exact: true }).count(), 1);
    await footer().getByText(t('accessFlow.restartHandoff'), { exact: true }).waitFor();
    assert.equal(await button('settings.saveAndRestart').isEnabled(), false);
    await layout(`certificate-failure-${locale}`);
    await capture(locale === 'en-US' ? 'certificate-failure' : 'certificate-failure-zh-CN');
    await button('common.retry').click();
    assert.deepEqual(await page.evaluate(() => window.accessFixture.requests.filter(r => r.operation && r.operation !== 'status').map(r => r.operation)), ['generate', 'generate']);
    if (failure === 'once') {
      await button('settings.trustCertificate').waitFor();
      assert.equal(await alert.count(), 0);
      assert.equal(await button('settings.saveAndRestart').isEnabled(), true);
      await capture('certificate-recovered-zh-CN');
    } else {
      await alert.waitFor();
      assert.equal(await button('settings.saveAndRestart').isEnabled(), false);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  report.cases.push('inline-certificate-retry-recovers-or-blocks-restart-without-installing-trust');
  await open('en-US', 'classic-light', 'Local Environment', '&save-error=1'); await editAccess(); await page.locator('#local-ui-port').fill('25100'); await button('accessFlow.checkChanges').click();
  const reviewGeometry = () => dialog.locator('.access-flow-review, .environment-settings-actions:visible, .environment-access-actions:visible > button').evaluateAll(elements => elements.map(element => {
    const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height };
  }));
  const beforeSaveError = await reviewGeometry();
  await button('settings.saveForNextRestart').click();
  await footer().getByRole('alert').waitFor();
  assert.deepEqual(await reviewGeometry(), beforeSaveError, 'save errors retain review and action geometry'); assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_bind), 'localhost:25100');
  await capture('save-error-near-action'); await button('common.cancel').click(); await button('settings.discardChanges').click();
  assert.equal(await page.evaluate(() => window.accessFixture.draft.local_ui_bind), 'localhost:23998');
  report.cases.push('save-failure-retains-draft-and-local-error');

  for (const locale of ['en-US', 'zh-CN', 'de-DE', 'fr-FR', 'ru-RU']) {
    await page.setViewportSize({ width: 390, height: 700 }); await open(locale, locale === 'de-DE' ? 'ocean' : 'classic-light');
    await layout(`narrow-${locale}-overview`); await capture(`narrow-${locale}-overview`); await editAccess(); await layout(`narrow-${locale}-access`);
    const before = await footer().boundingBox(); await body().hover(); await page.mouse.wheel(0, 700);
    await page.waitForFunction(() => [...document.querySelectorAll('.environment-settings-scroll')].some(el => el.scrollTop > 0));
    assert.equal((await footer().boundingBox()).y, before.y); await capture(`narrow-${locale}-access`);
    await page.addStyleTag({ content: '.redeven-environment-settings-dialog :is(input, button, label, p, span, summary) { font-size: 24px !important; }' });
    await layout(`large-text-${locale}`);
    assert.equal(await footer().evaluate(el => [...el.querySelectorAll('button')].every(b => b.scrollHeight <= b.clientHeight + 1)), true);
    await capture(`large-text-${locale}`);
  }
  report.cases.push('narrow-dark-localized-large-text-and-real-scroll');
  for (const locale of locales) {
    await page.setViewportSize({ width: 320, height: 800 });
    await open(locale, 'classic-light', 'Local Environment', '&missing-certificate=1');
    await button('accessFlow.manageProtection').click(); await button('security.configureHTTPS').click();
    await layout(`single-line-${locale}-certificate-create`);
    await button('settings.generateCertificate').click();
    await button('settings.certificateManage').waitFor();
    await layout(`single-line-${locale}-certificate-ready`);
    await button('settings.certificateManage').click();
    await layout(`single-line-${locale}-certificate-manage`);
    await open(locale, 'ocean', 'Local Environment', '&missing-certificate=1&certificate-error=timeout');
    await button('accessFlow.manageProtection').click(); await button('security.configureHTTPS').click(); await button('settings.generateCertificate').click();
    const recovery = button('settings.certificateRefresh');
    await dialog.locator('.environment-certificate-body [role="alert"]').waitFor();
    await layout(`single-line-${locale}-certificate-timeout`);
    assert.equal(await recovery.evaluate(el => {
      const button = el.getBoundingClientRect(), group = el.parentElement.getBoundingClientRect();
      return button.left >= group.left && button.right <= group.right;
    }), true, `certificate recovery fits in ${locale}`);
    if (locale === 'es-ES') await capture('certificate-timeout-es-ES');
    await recovery.click(); await button('settings.generateCertificate').waitFor();
    assert.equal(await page.evaluate(() => window.accessFixture.requests.at(-1).operation), 'status');
    await open(locale, 'ocean', 'Local Environment', '&secure=ready');
    await button('accessFlow.manageProtection').click(); await button('security.setup').click();
    await dialog.locator('#two-factor-verify input').fill('123456'); await button('security.continue').click();
    await dialog.getByText(t('security.recoveryTitle'), { exact: true }).waitFor();
    await layout(`single-line-${locale}-recovery-actions`);
  }
  report.cases.push('single-line-certificate-and-recovery-actions-in-10-locales-at-320px');
  }

  assert.deepEqual(report.errors, []); report.status = 'passed';
  console.log(`Access settings passed: ${report.cases.length} scenarios. Evidence: ${output}`);
} catch (error) { report.status = 'failed'; report.failure = String(error.stack || error); throw error; }
finally { await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); await server.close(); }
