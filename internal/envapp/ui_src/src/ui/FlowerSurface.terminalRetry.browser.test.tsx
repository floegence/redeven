import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../index.css';
import './flower-feature.css';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it.each([
  ['zh-CN', 390, 'available'], ['en-US', 1100, 'busy'], ['zh-TW', 390, 'unavailable'], ['de-DE', 390, 'permission'],
] as const)('pins terminal retry to the failed turn in %s at %s px when %s', async (locale, width, reason) => {
  await page.viewport(width, 800);
  const i18n = createTestI18nHelpers(locale);
  const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const original = reason === 'available';
  const legacy = reason !== 'busy';
  const ids = { turn_id: 'turn-1', run_id: 'run-fixture' };
  const failed = thread({ status: 'failed', current_execution: { ...ids, status: 'failed' }, error: { code: legacy ? 'terminal_share_unavailable' : 'provider_server_error', message: 'private diagnostic' } });
  const view = liveBootstrap(failed);
  const candidate = { terminal_ref: original ? 'original' : 'alternative', original, input: original, title: 'Console ' + 'x'.repeat(120) };
  const targets = reason === 'permission' ? [] : [candidate];
  if (reason === 'busy') targets.push({ ...candidate, terminal_ref: 'shell-12345678' });
  const retryThread = vi.fn(async () => undefined).mockRejectedValueOnce(Object.assign(new Error('private diagnostic'), {
    code: 'TERMINAL_RETRY_REQUIRED', data: { ...ids, reason, targets },
  }));
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => ({ ...view, current: { ...view.current!, ...ids } })), retryThread },
    { copy, focusThreadRequest: { request_id: 'select', thread_id: failed.thread_id } });
  root.style.cssText = 'width:100%;height:760px;position:relative';
  await waitFor(() => Boolean(root.querySelector('.flower-run-error .flower-failure-retry')));
  const notice = root.querySelector<HTMLElement>('.flower-run-error')!;
  if (legacy) expect(notice.textContent).toContain(copy.terminalRetry.ended);
  expect(notice.textContent).not.toContain('private diagnostic');
  notice.querySelector<HTMLButtonElement>('.flower-failure-retry')!.click();
  await waitFor(() => Boolean(document.querySelector('.flower-terminal-retry')));
  const dialog = document.querySelector<HTMLElement>('.flower-terminal-retry')!;
  expect(dialog.textContent).toContain(copy.terminalRetry[reason]);
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
  expect(retryThread).toHaveBeenCalledExactlyOnceWith(failed.thread_id, ids);
  const radio = dialog.querySelector<HTMLInputElement>('input');
  const buttons = dialog.querySelectorAll<HTMLButtonElement>('.flower-terminal-retry-actions button');
  if (reason === 'permission') {
    expect(radio).toBeNull();
    expect(buttons.length).toBe(1);
    await waitFor(() => dialog.contains(document.activeElement));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => !document.querySelector('.flower-terminal-retry'));
    expect(retryThread).toHaveBeenCalledTimes(1);
    return;
  }
  expect(radio!.checked).toBe(original);
  expect(buttons[1]!.disabled).toBe(!original);
  if (reason === 'busy') {
    expect(dialog.textContent).toContain('12345678');
    radio!.click();
  }
  const action = reason === 'unavailable' ? buttons[0]! : buttons[1]!;
  action.click();
  action.click();
  await waitFor(() => retryThread.mock.calls.length === 2);
  expect(retryThread).toHaveBeenLastCalledWith(failed.thread_id, { ...ids, terminal: reason === 'unavailable'
    ? { mode: 'without' } : { mode: 'share', terminal_ref: candidate.terminal_ref, input: candidate.input } });
  await waitFor(() => !document.querySelector('.flower-terminal-retry'));
});
