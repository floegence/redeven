import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { adapter, deferred, liveBootstrap, renderSurfaceWithAdapter, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';

const detail = 'context_window_tokens=3891 reserved_output_tokens=4096 request_safe_limit=-205';

describe('Flower context failure recovery', () => {
  it.each([
    ['context_budget_invalid', "The request's context and output settings are incompatible."],
    ['context_fixed_overhead', 'The system instructions and tool definitions'],
    ['context_compaction_limit', 'The conversation still exceeds'],
  ])('explains %s and exposes deliberate recovery without automatic retry', async (code, guidance) => {
    const failed = thread({ status: 'failed', error: { code, message: 'raw engine message', detail } });
    let current = liveBootstrap(failed);
    const pending = deferred<ReturnType<typeof liveBootstrap>>();
    const retryThread = vi.fn(async () => { current = await pending.promise; });
    const surface = renderSurfaceWithAdapter({
      ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => current), retryThread,
    });
    await waitFor(() => Boolean(surface.querySelector('[data-thread-id="thread-1"] button')));
    surface.querySelector<HTMLButtonElement>('[data-thread-id="thread-1"] button')!.click();
    await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
    const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
    expect(card.querySelector('.flower-failure-label')?.textContent).toBe('Model context limit');
    expect(card.querySelector('.flower-error-message')?.textContent).toContain(guidance);
    expect(card.textContent).not.toContain('raw engine message');
    const disclosure = card.querySelector<HTMLElement>('.flower-error-details')!;
    expect(disclosure.hidden).toBe(true);
    card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!.click();
    expect(disclosure.hidden).toBe(false);
    expect(disclosure.querySelector('pre')?.textContent).toBe(detail);
    expect(card.querySelector('.flower-error-actions')?.textContent).toContain('Open settings');
    expect(retryThread).not.toHaveBeenCalled();
    const retry = Array.from(card.querySelectorAll('button')).find((button) => button.textContent?.includes('Retry reply'))!;
    retry.click();
    retry.click();
    await waitFor(() => retryThread.mock.calls.length === 1);
    expect(retry.disabled).toBe(true);
    pending.resolve(liveBootstrap(thread({ status: 'idle', error: undefined }), 2));
    await waitFor(() => !surface.querySelector('.flower-error-card'));
    expect(retryThread).toHaveBeenCalledTimes(1);
  });

  it('keeps opaque failures private and does not offer retry for unknown effects', async () => {
    const failed = thread({ status: 'failed', error: { code: 'floret_effect_outcome_unknown', message: 'private effect state', detail: 'must stay hidden' } });
    const surface = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) });
    await waitFor(() => Boolean(surface.querySelector('[data-thread-id="thread-1"] button')));
    surface.querySelector<HTMLButtonElement>('[data-thread-id="thread-1"] button')!.click();
    await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
    const card = surface.querySelector('.flower-error-card')!;
    expect(card.textContent).not.toContain('private effect state');
    expect(card.textContent).not.toContain('must stay hidden');
    expect(card.querySelector('.flower-error-details pre')).toBeNull();
    expect(card.textContent).not.toContain('Retry reply');
    expect(card.querySelector('.flower-error-actions')?.textContent).toContain('Inspect and continue');
  });
});

const providerDetail = '{"provider":"chatgpt","http_status":400,"param":"tools[0].parameters","request_id":"req-fixture","response_shape":"standard_error"}';
const upstreamDetail = '{"provider":"openrouter","http_status":429,"code":"429","limit_source":"upstream_provider_shared_pool","response_shape":"standard_error"}';

describe('Flower provider failure recovery', () => {
  it.each([
    ['provider_request_invalid', 'request format', 'Retry reply'],
    ['provider_request_rejected', 'diagnostic details', 'Retry reply'],
    ['provider_request_too_large', 'cropped detail', 'Configure'],
    ['provider_server_error', 'server error', 'Retry reply'],
    ['provider_rate_limited', 'try again later', 'Retry reply'],
    ['provider_upstream_rate_limited', 'shared capacity', 'Retry reply'],
    ['chatgpt_review_required', 'connection', 'Configure current provider'],
    ['chatgpt_usage_unavailable', 'usage', 'Manage usage'],
    ['chatgpt_temporarily_unavailable', 'temporarily', 'Retry reply'],
  ])('shows concise %s guidance and copyable diagnostics', async (code, guidance, action) => {
    const diagnosticDetail = code === 'provider_upstream_rate_limited' ? upstreamDetail : providerDetail;
    const failed = thread({ status: 'failed', error: { code, message: 'raw provider text must stay private', detail: diagnosticDetail } });
    let current = liveBootstrap(failed);
    const retryThread = vi.fn(async () => { current = liveBootstrap(thread({ status: 'idle', error: undefined }), 2); });
    const writeText = vi.fn(async () => undefined);
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      const surface = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => current), retryThread });
      await waitFor(() => Boolean(surface.querySelector('[data-thread-id="thread-1"] button')));
      surface.querySelector<HTMLButtonElement>('[data-thread-id="thread-1"] button')!.click();
      await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
      const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
      expect(card.querySelector('.flower-error-message')?.textContent?.toLowerCase()).toContain(guidance);
      expect(card.textContent).not.toContain('raw provider text');
      if (code === 'provider_request_too_large') expect(card.textContent).not.toContain('Retry reply');
      expect(card.querySelector('.flower-error-actions')?.textContent).toContain(action);
      expect(card.querySelector('a[href="https://chatgpt.com/settings/usage"]') !== null).toBe(code === 'chatgpt_usage_unavailable');
      expect(retryThread).not.toHaveBeenCalled();
      const disclosure = card.querySelector<HTMLElement>('.flower-error-details')!;
      expect(disclosure.hidden).toBe(true);
      card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!.click();
      expect(disclosure.hidden).toBe(false);
      expect(disclosure.querySelector('pre')?.textContent).toBe(diagnosticDetail);
      disclosure.querySelector<HTMLButtonElement>('button')!.click();
      await waitFor(() => writeText.mock.calls.length === 1);
      expect(writeText).toHaveBeenCalledWith(diagnosticDetail);
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it.each([['zh-CN', '共享容量'], ['en-US', 'shared capacity']] as const)('explains shared upstream limits in %s and retries only on request', async (locale, reason) => {
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const failed = thread({ status: 'failed', error: { code: 'provider_upstream_rate_limited', message: 'raw provider text', detail: upstreamDetail } });
    let current = liveBootstrap(failed);
    const pending = deferred<ReturnType<typeof liveBootstrap>>();
    const retryThread = vi.fn(async () => { current = await pending.promise; });
    const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => current), retryThread }, { copy, focusThreadRequest: { request_id: 'upstream-limit', thread_id: failed.thread_id } });
    await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
    const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
    expect(card.querySelector('.flower-error-message')?.textContent).toContain(reason);
    expect(card.querySelector('.flower-error-message')?.textContent).toContain('OpenRouter');
    expect(card.textContent).not.toContain('raw provider text');
    expect(card.querySelector<HTMLElement>('.flower-error-details')?.hidden).toBe(true);
    expect(retryThread).not.toHaveBeenCalled();
    const retry = Array.from(card.querySelectorAll('button')).find((button) => button.textContent === copy.chat.retryReply)!;
    retry.click();
    retry.click();
    await waitFor(() => retryThread.mock.calls.length === 1);
    expect(retry.disabled).toBe(true);
    pending.resolve(liveBootstrap(thread({ status: 'idle', error: undefined }), 2));
    await waitFor(() => !surface.querySelector('.flower-error-card'));
    expect(retryThread).toHaveBeenCalledTimes(1);
  });
});


describe('Flower upstream error messages', () => {
  it.each(['en-US', 'zh-CN', 'zh-TW'] as const)('explains final validation in %s without retrying', async (locale) => {
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const diagnostic = JSON.stringify({ stage: 'response_validation', message: 'Private fallback', attempt: { terminal_event: 'response.completed' } });
    const failed = thread({ status: 'failed', error: { code: 'provider_request_failed', message: 'fallback', detail: diagnostic } });
    const base = { ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) };
    const surface = renderSurfaceWithAdapterProps(base, { copy, focusThreadRequest: { request_id: 'validation-' + locale, thread_id: failed.thread_id } });
    await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
    expect(surface.querySelector('.flower-error-message')?.textContent).toBe(copy.chat.runErrors.providerResponseValidationFailed);
    expect(base.retryThread).not.toHaveBeenCalled();
  });

  it('shows local response validation and copies the complete attempt evidence', async () => {
    const reason = 'Conflicting completed response output item. Conflicting fields: content.';
    const diagnostic = JSON.stringify({ provider: 'openai', code: 'response_output_conflict', stage: 'response_validation', output_index: 0, output_fields: ['content'], message: reason, response_shape: 'local_validation',
      attempt: { transport: 'http_sse', phase: 'receiving', http_status: 200, request_id: 'req-fixture', response_id: 'resp_fixture', terminal_received: true, terminal_event: 'response.completed', attempt_id: 'send:attempt:1' } });
    const failed = thread({ status: 'failed', error: { code: 'provider_request_failed', message: 'controlled fallback', detail: diagnostic } });
    const base = { ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) };
    const writeText = vi.fn(async () => undefined);
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      const surface = renderSurfaceWithAdapterProps(base, { focusThreadRequest: { request_id: 'local-validation', thread_id: failed.thread_id } });
      await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
      const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
      expect(card.querySelector('.flower-error-message')?.textContent).toBe(DEFAULT_FLOWER_SURFACE_COPY.chat.runErrors.providerResponseValidationFailed);
      const disclosure = card.querySelector<HTMLElement>('.flower-error-details')!;
      expect(disclosure.hidden).toBe(true);
      card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!.click();
      expect(disclosure.hidden).toBe(false);
      expect(disclosure.querySelector('pre')?.textContent).toBe(diagnostic);
      disclosure.querySelector<HTMLButtonElement>('button')!.click();
      await waitFor(() => writeText.mock.calls.length === 1);
      expect(writeText).toHaveBeenCalledWith(diagnostic);
      expect(base.retryThread).not.toHaveBeenCalled();
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it.each(['zh-CN', 'en-US'] as const)('preserves the upstream reason in %s', async (locale) => {
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const reason = 'The model is overloaded. Please retry shortly.';
    const diagnostic = JSON.stringify({ provider: 'openai', http_status: 500, message: reason, response_shape: 'standard_error' });
    const failed = thread({ status: 'failed', error: { code: 'provider_server_error', message: 'controlled fallback', detail: diagnostic } });
    let current = liveBootstrap(failed);
    const retryThread = vi.fn(async () => { current = liveBootstrap(thread({ status: 'idle', error: undefined }), 2); });
    const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => current), retryThread }, { copy, focusThreadRequest: { request_id: 'server-error', thread_id: failed.thread_id } });
    await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
    const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
    expect(card.querySelector('.flower-error-message')?.textContent).toBe(reason);
    expect(card.querySelector<HTMLElement>('.flower-error-details')?.hidden).toBe(true);
    expect(card.textContent).not.toContain(copy.chat.runErrors.providerUnreachable);
    expect(card.querySelector('.flower-error-actions')?.textContent).toContain(copy.chat.retryReply);
    expect(retryThread).not.toHaveBeenCalled();
  });
});

it.each(['en-US', 'zh-CN', 'zh-TW'] as const)('explains local history failures in %s without provider settings or automatic retry', async locale => {
  const i18n = createTestI18nHelpers(locale);
  const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const detail = JSON.stringify({ provider: 'openai', stage: 'history_preparation', code: 'response_history_preparation_failed', message: 'Private fallback', history_detail: { reason: 'visible_mismatch', record_index: 0, canonical_index: 7, expected_items: 2, available_items: 1, fields: ['content'] } });
  const failed = thread({ status: 'failed', error: { code: 'provider_request_failed', message: 'fallback', detail } });
  const base = { ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) };
  const surface = renderSurfaceWithAdapterProps(base, { copy, focusThreadRequest: { request_id: 'history-' + locale, thread_id: failed.thread_id } });
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
  expect(card.querySelector('.flower-error-message')?.textContent).toBe(copy.chat.runErrors.providerHistoryPreparationFailed);
  expect(card.querySelector('.flower-error-actions')?.textContent).toBe(copy.chat.runErrorTitle + copy.chat.retryReply);
  expect(card.querySelector('pre')?.textContent).toBe(detail);
  expect(base.retryThread).not.toHaveBeenCalled();
});


it('renders and copies complete original failure evidence as literal text', async () => {
  const original = '  upstream error\r\n\t' + '完整 detail\n'.repeat(15000) + '<script>window.injected = true</script> tail  ';
  const detail = ' \n' + JSON.stringify({ provider: 'deepseek', code: 'provider_request_failed', message: 'Brief safe summary', response_shape: 'unknown', original: { message: original, cause: original, request_id: 'DeepSeek-native-ID', body_complete: true } }, null, 2) + '\n  ';
  const failed = thread({ status: 'failed', error: { code: 'provider_request_failed', message: 'Fallback', detail } });
  const base = { ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => liveBootstrap(failed)) };
  const writeText = vi.fn(async () => undefined);
  const saved = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  try {
    const surface = renderSurfaceWithAdapterProps(base, { focusThreadRequest: { request_id: 'original-evidence', thread_id: failed.thread_id } });
    await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
    const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
    expect(card.querySelector('.flower-error-message')?.textContent).toBe('Brief safe summary');
    const disclosure = card.querySelector<HTMLElement>('.flower-error-details')!;
    expect(disclosure.hidden).toBe(true);
    card.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded]')!.click();
    expect(disclosure.querySelector('pre')?.textContent).toBe(detail);
    expect(disclosure.querySelector('script')).toBeNull();
    disclosure.querySelector<HTMLButtonElement>('button')!.click();
    await waitFor(() => writeText.mock.calls.length === 1);
    expect(writeText).toHaveBeenCalledWith(detail);
    expect(base.retryThread).not.toHaveBeenCalled();
  } finally {
    if (saved) Object.defineProperty(navigator, 'clipboard', saved);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
