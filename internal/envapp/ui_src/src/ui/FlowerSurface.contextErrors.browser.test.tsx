import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../index.css';
import './flower-feature.css';
import './FlowerSurface.contextErrors.test.shared';
beforeEach(() => page.viewport(1280, 900));

import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

afterEach(() => document.documentElement.classList.remove('dark'));

it.each([['zh-CN', 390], ['en-US', 1100]] as const)('keeps %s context diagnostics accessible at %s px', async (locale, width) => {
  await page.viewport(width, 900);
  document.documentElement.classList.add('dark');
  const i18n = createTestI18nHelpers(locale);
  const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const failed = thread({ status: 'failed', error: { code: 'context_budget_invalid', message: 'budget error', detail: 'context_window_tokens=3891\nreserved_output_tokens=4096\nrequest_safe_limit=-205' } });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) }, { copy, focusThreadRequest: { request_id: "budget-layout", thread_id: failed.thread_id } });
  surface.style.cssText = `width:${width}px;height:850px;position:relative;`;
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
  expect(card.querySelector('.flower-error-title')?.textContent).toBe(copy.chat.runContextErrorTitle);
  const disclosure = card.querySelector<HTMLElement>('.flower-error-details')!;
  card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!.focus();
  await userEvent.keyboard('{Enter}');
  expect(disclosure.hidden).toBe(false);
  expect(getComputedStyle(card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!).cursor).toBe('pointer');
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  for (const button of card.querySelectorAll('button')) {
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right + 1);
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
  }
  await page.screenshot({ element: surface, path: `__screenshots__/redeven-context-errors-${locale}.png` });
});

it.each([['zh-CN', 390, 'light'], ['en-US', 1100, 'dark']] as const)('keeps %s provider diagnostics accessible at %s px in %s theme', async (locale, width, theme) => {
  await page.viewport(width, 900);
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const i18n = createTestI18nHelpers(locale);
  const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const reason = locale === 'zh-CN' ? '当前模型服务繁忙，请稍后重试。' : 'The model is overloaded. Please retry shortly.';
  const failed = thread({ status: 'failed', error: { code: 'provider_server_error', message: 'controlled fallback', detail: JSON.stringify({ provider: 'openai', http_status: 500, message: reason, response_shape: 'standard_error' }) } });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) }, { copy, focusThreadRequest: { request_id: 'provider-layout', thread_id: failed.thread_id } });
  surface.style.cssText = `width:${width}px;height:850px;position:relative;`;
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
  expect(card.querySelector('.flower-error-message')?.textContent).toBe(reason);
  expect(card.querySelector('.flower-failure-label')?.textContent).toBe(copy.chat.modelServiceUnavailable);
  expect(card.querySelector<HTMLElement>('.flower-error-message')?.checkVisibility()).toBe(false);
  expect(card.getBoundingClientRect().height).toBeLessThan(130);
  await page.screenshot({ element: surface, path: `__screenshots__/redeven-provider-errors-collapsed-${locale}.png` });
  const disclosure = card.querySelector<HTMLElement>('.flower-error-details')!;
  card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!.focus();
  await userEvent.keyboard('{Enter}');
  expect(disclosure.hidden).toBe(false);
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  for (const button of card.querySelectorAll('button')) expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right + 1);
  await page.screenshot({ element: surface, path: `__screenshots__/redeven-provider-errors-${locale}.png` });
});

it.each([['zh-CN', 390, 'history_preparation'], ['en-US', 1100, 'history_commit']] as const)('keeps %s history details readable and copyable at %s px', async (locale, width, stage) => {
  await page.viewport(width, 900);
  const i18n = createTestI18nHelpers(locale);
  const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const detail = JSON.stringify({ provider: 'openai', stage, code: stage === 'history_preparation' ? 'response_history_preparation_failed' : 'response_history_commit_failed', history_detail: { reason: 'visible_mismatch', record_index: 0, canonical_index: 7, expected_items: 2, available_items: 1, fields: ['content'] } });
  const failed = thread({ status: 'failed', error: { code: 'provider_request_failed', message: 'fallback', detail } });
  const base = { ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) };
  const surface = renderSurfaceWithAdapterProps(base, { copy, focusThreadRequest: { request_id: 'history-layout', thread_id: failed.thread_id } });
  surface.style.cssText = 'width:' + width + 'px;height:850px;position:relative;';
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
  expect(card.querySelector('.flower-error-message')?.textContent).toBe(stage === 'history_preparation' ? copy.chat.runErrors.providerHistoryPreparationFailed : copy.chat.runErrors.providerHistoryCommitFailed);
  expect(card.querySelector('.flower-error-actions')?.textContent).toBe(copy.chat.retryReply + copy.chat.runErrorDetails);
  const disclosure = card.querySelector<HTMLElement>('.flower-error-details')!;
  card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!.focus();
  await userEvent.keyboard('{Enter}');
  expect(disclosure.hidden).toBe(false);
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  const writeText = vi.fn(async () => undefined);
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  try {
    await userEvent.click(disclosure.querySelector<HTMLButtonElement>('button')!);
    await waitFor(() => writeText.mock.calls.length === 1);
    expect(writeText).toHaveBeenCalledWith(detail);
    expect(base.retryThread).not.toHaveBeenCalled();
    await page.screenshot({ element: surface, path: '__screenshots__/redeven-history-errors-' + locale + '.png' });
  } finally {
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
