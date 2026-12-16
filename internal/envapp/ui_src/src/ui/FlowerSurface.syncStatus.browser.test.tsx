import '../index.css';
import './flower-feature.css';

import { afterEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import axe from 'axe-core';
import type { FlowerLiveStreamEnvelope } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import { adapter, deferred, flush, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void>;
  emulateMediaPreferences: (value: { reducedMotion: 'reduce' | 'no-preference'; forcedColors: 'active' | 'none' }) => Promise<void> };
afterEach(async () => { document.documentElement.classList.remove('dark'); await touch.emulateTouchInput(false); await touch.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' }); });

it.each([['zh-CN', 1280, true], ['en-US', 320, false], ['de-DE', 390, true]] as const)(
  'shows one floating %s loading failure with keyboard retry at %i pixels', async (locale, width, dark) => {
    await page.viewport(width, 900);
    document.documentElement.classList.toggle('dark', dark);
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale,
      t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const selected = thread();
    const detail = deferred<ReturnType<typeof liveBootstrap>>();
    const failure = deferred<void>();
    let recovered = false;
    let attempts = 0;
    const loadThread = vi.fn(async () => recovered ? liveBootstrap(selected, 2) : detail.promise);
    const surface = renderSurfaceWithAdapterProps({ ...adapter(), loadThread, loadHistory: loadThread,
      connectLiveStream: async function* (input): AsyncIterable<FlowerLiveStreamEnvelope> {
        const attempt = ++attempts;
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'reader-' + attempt, summaries: [selected] };
        if (attempt === 1) { await failure.promise; throw new Error('Private stream diagnostic'); }
        if (!input.signal.aborted) await new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { copy, focusThreadRequest: { request_id: 'loading-layout', thread_id: selected.thread_id } });
    surface.style.cssText = 'width:' + width + 'px;height:850px;position:relative;';
    await waitFor(() => Boolean(surface.querySelector('.flower-thread-loading')));
    expect(surface.querySelector('.flower-thread-loading button')).toBeNull();
    expect(surface.querySelectorAll('.flower-thread-loading .flower-thread-wave-bar')).toHaveLength(4);
    expect(surface.querySelector('.flower-thread-loading')?.closest('.flower-chat-notices')).not.toBeNull();
    await page.screenshot({ element: surface, path: '__screenshots__/flower-thread-loading-' + locale + '.png' });
    const editor = surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    editor.value = 'Preserved recovery draft'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
    detail.reject(new Error('Conversation preparation failed'));
    await waitFor(() => Boolean(surface.querySelector('.flower-thread-load-error')));
    failure.resolve();
    await flush();
    const error = surface.querySelector<HTMLElement>('.flower-thread-load-error')!;
    const notice = error.querySelector<HTMLElement>('[role="alert"]')!;
    expect(surface.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(surface.querySelector('.flower-workspace-sync')).toBeNull();
    expect(surface.querySelector('.flower-model-status-sync')).toBeNull();
    const details = notice.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    expect(details.getAttribute('aria-expanded')).toBe('false');
    details.click();
    expect(details.getAttribute('aria-expanded')).toBe('true');
    details.click();
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    const bounds = error.getBoundingClientRect();
    const card = notice.getBoundingClientRect();
    expect(Math.abs(card.left + card.width / 2 - bounds.left - bounds.width / 2)).toBeLessThanOrEqual(1);
    expect(card.left).toBeGreaterThanOrEqual(bounds.left);
    expect(card.right).toBeLessThanOrEqual(bounds.right);
    const retry = notice.querySelector<HTMLButtonElement>('.flower-thread-load-retry')!;
    expect(retry.textContent?.trim()).toBe(copy.chat.handlerRetry);
    retry.focus();
    expect(document.activeElement).toBe(retry);
    await page.screenshot({ element: surface, path: '__screenshots__/flower-thread-load-error-' + locale + '.png' });
    recovered = true;
    await userEvent.keyboard('{Enter}');
    await waitFor(() => attempts === 2 && !surface.querySelector('.flower-thread-load-error') && Boolean(surface.querySelector('[data-flower-message-id]')));
    const restored = surface.querySelector('.flower-workspace-sync');
    if (restored) expect(restored.getAttribute('data-restored')).toBe('true');
    // The browser pointer can still be over the notice after a viewport resize.
    await userEvent.hover(editor);
    await waitFor(() => !surface.querySelector('.flower-workspace-sync'), 5000);
    expect(surface.querySelector('.flower-model-status-sync')).toBeNull();
    expect(surface.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe('Preserved recovery draft');
  },
);

it.each([['zh-CN', 320, false], ['en-US', 1100, true], ['de-DE', 390, true]] as const)(
  'keeps %s sync status and keyboard recovery readable at %i pixels', async (locale, width, dark) => {
    await page.viewport(width, 900);
    document.documentElement.classList.toggle('dark', dark);
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale,
      t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const running = thread({ status: 'running' });
    const failure = deferred<void>(); const ready = deferred<void>();
    let attempts = 0;
    const surface = renderSurfaceWithAdapterProps({ ...adapter(true),
      loadThread: vi.fn(async () => liveBootstrap(running, attempts > 1 ? 10 : 9)),
      connectLiveStream: async function* (input): AsyncIterable<FlowerLiveStreamEnvelope> {
        const attempt = ++attempts;
        if (attempt > 1) await ready.promise;
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [running] };
        if (attempt === 1) { await failure.promise; throw Object.assign(new Error('private application diagnostic'), { status: 403 }); }
        if (!input.signal.aborted) await new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    }, { copy, focusThreadRequest: { request_id: 'sync-layout', thread_id: running.thread_id } });
    surface.style.cssText = 'width:' + width + 'px;height:850px;position:relative;';
    await waitFor(() => Boolean(surface.querySelector('[data-flower-progress-kind]')));
    const editor = surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    editor.value = 'Preserved draft'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const viewport = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
    await waitFor(() => viewport.getAttribute('data-flower-tail-preparing') !== 'true');
    await new Promise(resolve => setTimeout(resolve, 350));
    const before = viewport.getBoundingClientRect();
    failure.resolve();
    await waitFor(() => Boolean(surface.querySelector('[data-flower-sync-state="failed"]')));
    const status = surface.querySelector<HTMLElement>('.flower-workspace-sync')!;
    expect(status.getAttribute('role')).toBe('alert');
    expect(status.textContent).toContain(copy.chat.syncPaused);
    expect(status.querySelector('.flower-sync-disclosure')?.getAttribute('aria-hidden')).toBe('true');
    const details = status.querySelector<HTMLButtonElement>('.flower-sync-details-toggle')!;
    details.click();
    expect(status.textContent).toContain(copy.chat.syncAuthorization);
    details.focus();
    await userEvent.keyboard('{Escape}');
    expect(details.getAttribute('aria-expanded')).toBe('false');
    expect(status.closest('.flower-chat-notices')).not.toBeNull();
    expect(Math.abs(viewport.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(viewport.getBoundingClientRect().height - before.height)).toBeLessThanOrEqual(1);
    expect(status.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(status.scrollWidth).toBeLessThanOrEqual(status.clientWidth + 1);
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    expect(surface.textContent).not.toContain('private application diagnostic');
    details.click();
    await waitFor(() => getComputedStyle(status).opacity === '1' && getComputedStyle(status.querySelector('.flower-sync-disclosure')!).opacity === '1');
    const audit = await axe.run(status, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    expect(audit.violations).toEqual([]);
    await touch.emulateTouchInput(true);
    const touchBounds = viewport.getBoundingClientRect();
    expect(details.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const centerBeforeCollapse = status.getBoundingClientRect().left + status.getBoundingClientRect().width / 2;
    status.querySelector<HTMLButtonElement>('.flower-sync-minimize')!.click();
    expect(status.getAttribute('data-collapsed')).toBe('true');
    const compact = status.querySelector<HTMLButtonElement>('.flower-sync-compact')!;
    expect(compact.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(status.getBoundingClientRect().left + status.getBoundingClientRect().width / 2 - centerBeforeCollapse)).toBeLessThanOrEqual(1);
    await waitFor(() => document.activeElement === compact);
    compact.click();
    expect(status.getAttribute('data-collapsed')).toBeNull();
    expect(Math.abs(viewport.getBoundingClientRect().height - touchBounds.height)).toBeLessThanOrEqual(1);
    await touch.emulateTouchInput(false);
    expect(surface.querySelector('[data-flower-progress-kind]')).toBeNull();
    const retry = status.querySelector<HTMLButtonElement>('.flower-sync-retry')!;
    const restoredDetails = status.querySelector<HTMLButtonElement>('.flower-sync-details-toggle')!;
    expect(Math.abs(retry.getBoundingClientRect().top - restoredDetails.getBoundingClientRect().top)).toBeLessThanOrEqual(4);
    expect(retry.getBoundingClientRect().right).toBeLessThanOrEqual(status.getBoundingClientRect().right + 1);
    await touch.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    expect(getComputedStyle(status).transitionDuration).toBe('0s');
    restoredDetails.click();
    restoredDetails.click();
    expect(status.querySelector('.flower-sync-disclosure')?.getAttribute('aria-hidden')).toBe('true');
    expect(getComputedStyle(status).borderTopStyle).not.toBe('none');
    await touch.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' });
    retry.focus();
    expect(document.activeElement).toBe(retry);
    await page.screenshot({ element: surface, path: '__screenshots__/flower-sync-status-' + locale + '.png' });
    await userEvent.keyboard('{Enter}');
    await waitFor(() => attempts === 2);
    expect(surface.querySelector('.flower-sync-label')?.textContent).toBe(copy.chat.syncWorking);
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    expect(retry.textContent).toContain(copy.chat.syncResync);
    expect(retry.querySelector('svg')).not.toBeNull();
    retry.click();
    expect(attempts).toBe(2);
    ready.resolve();
    await waitFor(() => Boolean(surface.querySelector('[data-flower-progress-kind]')) && Boolean(surface.querySelector('[data-restored="true"]')));
    const restored = surface.querySelector<HTMLElement>('.flower-workspace-sync')!;
    expect(restored.textContent).toContain(copy.chat.syncRestored);
    expect(restored).toBe(status);
    expect(document.activeElement).toBe(restored.querySelector('.flower-sync-details-toggle'));
    await userEvent.hover(restored);
    editor.focus();
    if (width === 390) {
      // A real hover must retain the notice past its 2.6 s dismissal timer.
      await new Promise(resolve => setTimeout(resolve, 2800));
      expect(restored.isConnected).toBe(true);
      expect(restored.matches(':hover')).toBe(true);
    }
    await userEvent.hover(editor);
    await waitFor(() => !surface.querySelector('.flower-workspace-sync'), 5000);
    expect(surface.querySelector('.flower-model-status-sync')).toBeNull();
    expect(surface.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe('Preserved draft');
  },
);
