import assert from 'node:assert/strict';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../internal/envapp/ui_src/node_modules/playwright/test.mjs';

const [, , mode, origin] = process.argv;
assert.equal(mode, '--run');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'en-US' });
  await page.goto(origin);
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('#status')).toHaveText('Ready', { timeout: 60000 });
  const endpoint = '/api/plugins/flower/configuration';
  const open = async button => {
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url().includes(endpoint) && response.request().method() === 'GET'),
      button.click(),
    ]);
    assert.equal(response.status(), 200);
    return new URL(response.url()).searchParams;
  };
  const scope = await open(frame.getByRole('button', { name: 'Configure model', exact: true }));
  assert.ok(scope.get('conversation_id'));
  const cancel = page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true });
  await cancel.click();
  await expect(frame.getByRole('button', { name: 'Configure model', exact: true })).toHaveAttribute('data-review', 'cancelled');
  const header = frame.locator('.flower-chat-header-actions');
  await expect(header).toBeVisible();
  await expect(header.getByRole('button', { name: 'Flower settings', exact: true })).toHaveCount(0);
  await header.getByRole('button', { name: 'Flower for this plugin', exact: true }).click();
  await expect(frame.getByRole('menuitem', { name: 'Tools', exact: true })).toBeVisible();
  await expect(frame.getByRole('menuitem', { name: 'Model', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const trigger = frame.locator('button.flower-model-reasoning-model-trigger');
  if (!await trigger.isVisible()) await frame.locator('.flower-composer-more-button').click();
  await trigger.click();
  const menu = frame.locator('.flower-model-menu');
  await expect(menu.locator('.flower-model-menu-manage')).toHaveCount(0);
  await menu.getByRole('option', { name: /deepseek-v4-pro/i }).click();
  await expect(trigger).toContainText('deepseek-v4-pro');
  const reloadedScope = await open(frame.getByRole('button', { name: 'Configure model', exact: true }));
  assert.equal(reloadedScope.toString(), scope.toString());
  await expect(page.getByRole('dialog').getByRole('combobox')).toContainText('deepseek-v4-pro');
  await cancel.click();
} finally {
  await browser.close();
}
