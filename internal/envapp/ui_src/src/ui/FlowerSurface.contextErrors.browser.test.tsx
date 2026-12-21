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

function failedResume(canRetry: boolean, version = 1) {
  const execution = { turn_id: 'resume-turn', run_id: 'resume-run', turn_kind: 'resume' as const, can_retry: canRetry };
  const failed = thread({ status: 'failed', current_execution: { ...execution, status: 'failed' }, error: { code: 'floret_engine_failed', message: 'Failed before the first reply.' } });
  const view = liveBootstrap(failed, version);
  return { ...view, current: { ...view.current, ...execution } };
}

it('offers a draft-preserving composer action when the failed Resume has no matching receipt', async () => {
  await page.viewport(390, 844);
  const view = failedResume(false);
  const base = { ...adapter(true), listThreads: vi.fn(async () => [view.thread]), loadThread: vi.fn(async () => view) };
  const root = renderSurfaceWithAdapterProps(base, { focusThreadRequest: { request_id: 'unavailable', thread_id: view.thread.thread_id } });
  await waitFor(() => Boolean(root.querySelector('.flower-run-error') && root.querySelector('.flower-composer textarea:not(:disabled)')));
  const notice = root.querySelector<HTMLElement>('.flower-run-error')!;
  expect(notice.textContent).toContain('Retry unavailable');
  expect(notice.textContent).not.toContain('Retry reply');
  const composer = root.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(composer, 'unsent draft');
  const action = [...notice.querySelectorAll('button')].find(button => button.textContent === 'Write a message')!;
  action.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => document.activeElement === composer);
  expect(composer.value).toBe('unsent draft');
  expect(notice.scrollWidth).toBeLessThanOrEqual(notice.clientWidth + 1);
  expect(base.retryThread).not.toHaveBeenCalled();
});

it.each(['preflight', 'conflict'] as const)('refreshes a failed Resume on %s without replay or a raw error', async stage => {
  let view = failedResume(true);
  const retryThread = vi.fn(async () => {
    view = failedResume(false, 2);
    throw Object.assign(new Error('thread continuation retry unavailable'), { code: 'THREAD_RETRY_UNAVAILABLE' });
  });
  const base = { ...adapter(true), listThreads: vi.fn(async () => [view.thread]), loadThread: vi.fn(async () => view), retryThread };
  const root = renderSurfaceWithAdapterProps(base, { focusThreadRequest: { request_id: 'retry', thread_id: view.thread.thread_id } });
  const notice = () => root.querySelector<HTMLElement>('.flower-run-error');
  await waitFor(() => Boolean(notice()?.textContent?.includes('Retry reply')));
  if (stage === 'preflight') view = failedResume(false, 2);
  const retry = [...notice()!.querySelectorAll('button')].find(button => button.textContent === 'Retry reply')!;
  retry.click();
  retry.click();
  await waitFor(() => Boolean(notice()?.textContent?.includes('Retry unavailable')));
  expect(retryThread).toHaveBeenCalledTimes(stage === 'preflight' ? 0 : 1);
  if (stage === 'conflict') expect(retryThread).toHaveBeenCalledWith(view.thread.thread_id, { turn_id: 'resume-turn', run_id: 'resume-run' });
  expect(document.body.textContent).not.toContain('thread continuation retry unavailable');
});

it.each(['provider_request_failed', 'floret_future_failure', 'unknown_future_code'])('uses the same reply details dialog for %s without inventing retry authority', async code => {
  const failed = thread({ status: 'failed', error: { code, message: 'Failure detail.' } });
  const base = { ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) };
  const root = renderSurfaceWithAdapterProps(base, { focusThreadRequest: { request_id: 'inline', thread_id: failed.thread_id } });
  await waitFor(() => Boolean(root.querySelector('.flower-run-error')));
  const notice = root.querySelector<HTMLElement>('.flower-run-error')!;
  const status = notice.querySelector<HTMLButtonElement>('.flower-turn-error-trigger');
  expect(status).not.toBeNull();
  expect(notice.querySelector('.flower-error-icon')).toBeNull();
  expect(document.querySelector('.flower-turn-error-dialog')).toBeNull();
  expect(notice.innerText.includes('Retry reply')).toBe(code === 'provider_request_failed');
  status!.focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('dialog')).toBeVisible();
  expect(base.retryThread).not.toHaveBeenCalled();
});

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
  expect(card.querySelector('.flower-failure-label')?.textContent).toBe(copy.chat.runContextErrorTitle);
  card.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!.focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('dialog')).toBeVisible();
  expect(getComputedStyle(card.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!).cursor).toBe('pointer');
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
  const reason = locale === 'zh-CN' ? '深空 bps: Service temporarily unavailable (503: you can retry your request)' : 'The model is overloaded. Please retry shortly.';
  const diagnostic = locale === 'zh-CN' ? { http_status: 200, response_shape: 'stream_error', code: 'server_error', attempt: { terminal_event: 'response.failed' } }
    : { http_status: 500, response_shape: 'standard_error' };
  const failed = thread({ status: 'failed', error: { code: 'provider_server_error', message: 'controlled fallback', detail: JSON.stringify({ provider: 'openai', message: reason, ...diagnostic }) } });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) }, { copy, focusThreadRequest: { request_id: 'provider-layout', thread_id: failed.thread_id } });
  surface.style.cssText = `width:${width}px;height:850px;position:relative;`;
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
  expect(card.querySelector('.flower-failure-label')?.textContent).toBe(copy.chat.modelServiceUnavailable);
  expect(card.querySelector('.flower-error-message')).toBeNull();
  expect(card.getBoundingClientRect().height).toBeLessThan(130);
  await document.fonts.ready;
  await page.screenshot({ element: surface, path: `__screenshots__/redeven-provider-errors-collapsed-${locale}.png` });
  const row = card.querySelector<HTMLElement>('.flower-error-actions')!;
  const status = row.querySelector<HTMLButtonElement>('.flower-failure-label')!;
  const retry = [...row.querySelectorAll('button')].find(button => button.textContent === copy.chat.retryReply)!;
  const icon = retry.querySelector('svg')!;
  const text = (node: HTMLElement) => {
    const { fontSize, fontWeight, fontFamily, lineHeight, letterSpacing } = getComputedStyle(node);
    return { fontSize, fontWeight, fontFamily, lineHeight, letterSpacing };
  };
  expect(retry.dataset.floeControl).toBe('button');
  expect(text(retry)).toEqual(text(status));
  expect(icon.classList.contains('lucide-rotate-cw')).toBe(true);
  expect(getComputedStyle(icon)).toMatchObject({ width: '12px', height: '12px', strokeWidth: '1.75px' });
  expect(getComputedStyle(retry).color).toBe(theme === 'dark' ? 'rgb(223, 160, 139)' : 'rgb(151, 78, 58)');
  card.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!.focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('dialog')).toBeVisible();
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  for (const button of card.querySelectorAll('button')) expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right + 1);
  expect(document.querySelector('.flower-turn-error-dialog .flower-error-message')?.textContent).toBe(reason);
  await page.screenshot({ element: page.getByRole('dialog'), path: `__screenshots__/redeven-provider-errors-${locale}.png` });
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
  expect(card.querySelector('.flower-error-actions')?.textContent).toBe(copy.chat.runErrorTitle + copy.chat.retryReply + copy.chat.runErrorDetails);
  card.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!.focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('dialog')).toBeVisible();
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  const disclosure = document.querySelector<HTMLElement>('.flower-turn-error-content')!;
  expect(disclosure.querySelector('.flower-error-message')?.textContent).toBe(stage === 'history_preparation' ? copy.chat.runErrors.providerHistoryPreparationFailed : copy.chat.runErrors.providerHistoryCommitFailed);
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
