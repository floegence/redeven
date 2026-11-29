// @vitest-environment jsdom

import { createSignal, onCleanup, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import { AIReadinessBoundary } from './AIReadinessBoundary';
import type { AIReadinessController, AIReadinessSnapshot } from './aiReadiness';

function snapshot(
  reasonCode: AIReadinessSnapshot['reason_code'] = 'temporarily_blocked',
  overrides: Partial<AIReadinessSnapshot> = {},
): AIReadinessSnapshot {
  return {
    state: 'blocked',
    reason_code: reasonCode,
    retryable: reasonCode === 'temporarily_blocked',
    safe_to_retry: reasonCode === 'temporarily_blocked',
    ...overrides,
  };
}

function deferred<T>(): Readonly<{ promise: Promise<T>; resolve: (value: T) => void }> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function mount(
  initial: AIReadinessSnapshot,
  retryResult?: ReturnType<typeof deferred<AIReadinessSnapshot>>,
  options: Readonly<{
    focusEnabled?: boolean;
    canRetryGeneration?: boolean;
    canReviewIssues?: boolean;
    busyStartedAt?: number | null;
    startupElapsedMs?: number | null;
    renderContent?: () => JSX.Element;
  }> = {},
) {
  const [current, setCurrent] = createSignal(initial);
  const [retryPending, setRetryPending] = createSignal(false);
  const retry = vi.fn(() => {
    setRetryPending(true);
    const pending = retryResult?.promise ?? Promise.resolve(current());
    return pending.then((next) => {
      setCurrent(next);
      setRetryPending(false);
      return next;
    });
  });
  const controller: AIReadinessController = {
    stop: async () => current(),
    snapshot: current,
    loading: () => false,
    retryPending,
    busyStartedAt: () => options.busyStartedAt ?? null,
    startupElapsedMs: () => options.startupElapsedMs ?? null,
    longStartupReadySequence: () => 0,
    refresh: vi.fn(async () => current()),
    retry,
    pause: vi.fn(),
    resume: async () => current(),
    dispose: vi.fn(),
  };
  const openUpdate = vi.fn();
  const openPermissions = vi.fn();
  const reviewIssues = vi.fn();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const dispose = render(() => (
    <I18nProvider>
      <AIReadinessBoundary
        controller={controller}
        onOpenUpdate={openUpdate}
        onOpenPermissions={openPermissions}
        onReviewIssues={reviewIssues}
        canReviewIssues={options.canReviewIssues ?? true}
        canRetryGeneration={options.canRetryGeneration ?? true}
        focusEnabled={options.focusEnabled ?? true}
        renderContent={options.renderContent ?? (() => <button type="button" data-testid="flower-child">Flower child</button>)}
      />
    </I18nProvider>
  ), host);
  return { host, dispose, setCurrent, retry, refresh: controller.refresh, openUpdate, openPermissions, reviewIssues };
}

function buttonWithText(host: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(host.querySelectorAll('button')).find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`button not found: ${text}`);
  return button;
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('AIReadinessBoundary', () => {
  it('reads current status after a timed-out command without offering command retry', async () => {
    const fixture = mount(snapshot('temporarily_blocked', { retryable: false, safe_to_retry: false, retry_reason: 'readiness_request_timeout' }));
    buttonWithText(fixture.host, 'Refresh').click();
    await flushMicrotasks();
    expect(fixture.refresh).toHaveBeenCalledOnce();
    expect(fixture.retry).not.toHaveBeenCalled();
    expect(fixture.host.textContent).not.toContain('Prepare again');
    fixture.dispose();
  });
  it.each(['access', 'unavailable'] as const)('checks status without replaying preparation after a failed %s request', (requestFailure) => {
    const fixture = mount(snapshot('', { requestFailure }));
    buttonWithText(fixture.host, 'Check again').click();
    expect(fixture.refresh).toHaveBeenCalledOnce();
    expect(fixture.retry).not.toHaveBeenCalled();
    expect(fixture.host.textContent).not.toContain('Agent data needs checking');
    fixture.dispose();
  });
  it.each([
    'unavailable',
    'inspecting',
    'optimizing',
    'migrating',
    'verifying',
    'recovering',
    'blocked',
  ] as const)('does not mount Flower while readiness is %s', (state) => {
    const fixture = mount(snapshot(state === 'blocked' ? 'store_integrity_error' : '', {
      state,
      retryable: state === 'recovering',
      safe_to_retry: state === 'recovering',
    }));

    expect(fixture.host.querySelector('[data-ai-readiness-content]')).toBeNull();
    expect(fixture.host.querySelector('[data-testid="flower-child"]')).toBeNull();
    fixture.dispose();
  });

  it('starts one Flower lifecycle per operational period and cleans it up when readiness is lost', async () => {
    let starts = 0;
    let cleanups = 0;
    const fixture = mount(snapshot('', {
      state: 'migrating',
      retryable: false,
      safe_to_retry: false,
    }), undefined, {
      renderContent: () => {
        starts += 1;
        onCleanup(() => {
          cleanups += 1;
        });
        return <button type="button" data-testid="flower-child">Flower child</button>;
      },
    });

    expect(starts).toBe(0);
    expect(cleanups).toBe(0);

    fixture.setCurrent(snapshot('', {
      state: 'ready',
      retryable: false,
      safe_to_retry: false,
    }));
    await flushMicrotasks();

    expect(starts).toBe(1);
    expect(cleanups).toBe(0);
    expect(fixture.host.querySelector('[data-ai-readiness-content]')).not.toBeNull();
    expect(fixture.host.querySelector('[data-testid="flower-child"]')).not.toBeNull();

    fixture.setCurrent(snapshot('store_integrity_error', {
      state: 'blocked',
      retryable: false,
      safe_to_retry: false,
    }));
    await flushMicrotasks();
    expect(starts).toBe(1);
    expect(cleanups).toBe(1);
    expect(fixture.host.querySelector('[data-testid="flower-child"]')).toBeNull();

    fixture.setCurrent(snapshot('', {
      state: 'degraded',
      reason_code: 'host_thread_settings_missing',
      issue_count: 1,
      retryable: false,
      safe_to_retry: false,
    }));
    await flushMicrotasks();
    expect(starts).toBe(2);
    expect(cleanups).toBe(1);

    fixture.dispose();
    expect(cleanups).toBe(2);
  });

  it('keeps Flower usable in degraded state and exposes the review entry', () => {
    const fixture = mount(snapshot('host_thread_settings_missing', {
      state: 'degraded', issue_count: 2, retryable: false, safe_to_retry: false,
    }));
    const content = fixture.host.querySelector<HTMLElement>('[data-ai-readiness-content]');
    expect(content).not.toBeNull();
    expect(fixture.host.querySelector('[data-testid="flower-child"]')).not.toBeNull();
    buttonWithText(fixture.host, 'Review').click();
    expect(fixture.reviewIssues).toHaveBeenCalledOnce();
    expect(fixture.host.querySelector('.ai-readiness-surface')).toBeNull();
    fixture.dispose();
  });

  it('does not expose the admin review entry to non-admin users', () => {
    const fixture = mount(snapshot('host_thread_settings_missing', {
      state: 'degraded', issue_count: 1, retryable: false, safe_to_retry: false,
    }), undefined, { canReviewIssues: false });
    expect(fixture.host.textContent).not.toContain('Review');
    expect(fixture.host.querySelector('[data-testid="flower-child"]')).not.toBeNull();
    fixture.dispose();
  });

  it('keeps terminal, files, and settings siblings operable while Flower is blocked', () => {
    const fixture = mount(snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }));
    const clicks = vi.fn();
    const siblings = ['Terminal', 'Files', 'Settings'].map((label) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', clicks);
      fixture.host.prepend(button);
      return button;
    });

    for (const button of siblings) {
      button.focus();
      expect(document.activeElement).toBe(button);
      button.click();
    }
    expect(clicks).toHaveBeenCalledTimes(3);
    expect(document.body.hasAttribute('inert')).toBe(false);
    expect(document.body.hasAttribute('aria-hidden')).toBe(false);
    expect(fixture.host.hasAttribute('inert')).toBe(false);
    expect(fixture.host.hasAttribute('aria-hidden')).toBe(false);
    fixture.dispose();
  });

  it('shows real elapsed time after ten seconds without making it a live region', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-25T00:00:00.000Z'));
    try {
      const fixture = mount(
        snapshot('', { state: 'migrating', retryable: false, safe_to_retry: false }),
        undefined,
        { busyStartedAt: Date.now() },
      );
      await vi.advanceTimersByTimeAsync(9_999);
      expect(fixture.host.querySelector('[data-ai-readiness-elapsed]')).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      const elapsed = fixture.host.querySelector<HTMLElement>('[data-ai-readiness-elapsed]');
      expect(elapsed?.textContent).toContain('Elapsed: 10s');
      expect(elapsed?.hasAttribute('aria-live')).toBe(false);
      expect(elapsed?.getAttribute('role')).toBeNull();
      fixture.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a long startup neutral, reassuring, and free of retry or cancel actions', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-25T00:00:00.000Z'));
    try {
      const fixture = mount(
        snapshot('', { state: 'verifying', retryable: false, safe_to_retry: false, startup_phase: 'verifying' }),
        undefined,
        { busyStartedAt: Date.now() },
      );
      await vi.advanceTimersByTimeAsync(30_000);
      const longTask = fixture.host.querySelector<HTMLElement>('[data-ai-readiness-long-task]');
      expect(longTask?.textContent).toBe('Files and terminals remain available while you wait.');
      expect(fixture.host.textContent).not.toContain('Closing the app will not damage data');
      expect(fixture.host.textContent).not.toContain('Check again');
      expect(fixture.host.textContent).not.toContain('Cancel');
      expect(fixture.host.querySelector('.ai-readiness-status-icon--danger')).toBeNull();
      buttonWithText(fixture.host, 'Startup details').click();
      expect(fixture.host.textContent).toContain('The first update can take longer when there is more history.');
      expect(fixture.host.textContent).toContain('Closing the app will not damage data');
      expect(fixture.host.querySelectorAll('.ai-readiness-diagnostics__row')).toHaveLength(4);
      fixture.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses a unique diagnostics relationship for every mounted boundary', () => {
    const first = mount(snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }));
    const second = mount(snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }));
    const firstToggle = first.host.querySelector<HTMLButtonElement>('button[aria-controls^="ai-readiness-diagnostic-"]')!;
    const secondToggle = second.host.querySelector<HTMLButtonElement>('button[aria-controls^="ai-readiness-diagnostic-"]')!;

    expect(firstToggle.getAttribute('aria-controls')).not.toBe(secondToggle.getAttribute('aria-controls'));
    firstToggle.click();
    secondToggle.click();
    const firstTarget = firstToggle.getAttribute('aria-controls')!;
    const secondTarget = secondToggle.getAttribute('aria-controls')!;
    expect(first.host.querySelector(`[id="${firstTarget}"]`)).not.toBeNull();
    expect(second.host.querySelector(`[id="${secondTarget}"]`)).not.toBeNull();
    expect(document.querySelectorAll(`[id="${firstTarget}"]`)).toHaveLength(1);
    expect(document.querySelectorAll(`[id="${secondTarget}"]`)).toHaveLength(1);
    first.dispose();
    second.dispose();
  });

  it('does not flash a transient maintenance surface before 150ms', async () => {
    vi.useFakeTimers();
    try {
      const fixture = mount(snapshot('', {
        state: 'inspecting',
        retryable: false,
        safe_to_retry: false,
      }));
      expect(fixture.host.querySelector('.ai-readiness-surface')).toBeNull();

      await vi.advanceTimersByTimeAsync(149);
      expect(fixture.host.querySelector('.ai-readiness-surface')).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(fixture.host.querySelector('.ai-readiness-surface')).not.toBeNull();
      fixture.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the same visible surface and open details throughout busy phase transitions', async () => {
    vi.useFakeTimers();
    try {
      const fixture = mount(snapshot('', { state: 'inspecting', retryable: false, safe_to_retry: false }));
      await vi.advanceTimersByTimeAsync(150);
      const surface = fixture.host.querySelector('.ai-readiness-surface');
      buttonWithText(fixture.host, 'Startup details').click();
      for (const state of ['backing_up', 'optimizing', 'migrating', 'verifying'] as const) {
        fixture.setCurrent(snapshot('', { state, retryable: false, safe_to_retry: false }));
        expect(fixture.host.querySelector('.ai-readiness-surface')).toBe(surface);
        expect(fixture.host.querySelector('.ai-readiness-diagnostics')).not.toBeNull();
        const progress = fixture.host.querySelector('[role="progressbar"]');
        expect(progress?.getAttribute('aria-valuenow')).toBeNull();
        expect(progress?.getAttribute('aria-label')).toBe(fixture.host.querySelector('h1')?.textContent);
      }
      fixture.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('presents automatic recovery as progress instead of an unavailable error', async () => {
    vi.useFakeTimers();
    try {
      const fixture = mount(snapshot('temporarily_blocked', {
        state: 'recovering',
        retryable: true,
        safe_to_retry: true,
        trace_id: 'ai-start-1',
        startup_phase: 'recovering',
        retry_reason: 'temporary_store_open',
      }));
      await vi.advanceTimersByTimeAsync(150);
      expect(fixture.host.textContent).toContain('Preparing your conversations');
      expect(fixture.host.textContent).not.toContain('Agent data is unavailable');
      expect(fixture.host.textContent).not.toContain('Check again');
      fixture.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('routes update and environment-access actions without exposing the Flower child', () => {
    const update = mount(snapshot('update_required', { retryable: false, safe_to_retry: false }));
    buttonWithText(update.host, 'Open runtime updates').click();
    expect(update.openUpdate).toHaveBeenCalledOnce();
    expect(update.host.querySelector('[data-ai-readiness-content]')).toBeNull();
    update.dispose();

    const permission = mount(snapshot('environment_permission_error', { retryable: false, safe_to_retry: false }));
    buttonWithText(permission.host, 'Open environment access').click();
    expect(permission.openPermissions).toHaveBeenCalledOnce();
    expect(permission.host.querySelector('[data-ai-readiness-content]')).toBeNull();
    permission.dispose();
  });

  it('exposes retry pending in the same event turn and mounts Flower only when ready returns', async () => {
    const result = deferred<AIReadinessSnapshot>();
    const fixture = mount(snapshot(), result);
    const childBefore = fixture.host.querySelector('[data-testid="flower-child"]');
    expect(childBefore).toBeNull();
    const retryButton = buttonWithText(fixture.host, 'Check again');

    retryButton.click();
    expect(fixture.retry).toHaveBeenCalledOnce();
    expect(retryButton.disabled).toBe(true);
    expect(retryButton.dataset.pending).toBe('true');
    expect(retryButton.getAttribute('aria-busy')).toBe('true');
    expect(retryButton.textContent).toContain('Checking...');

    result.resolve(snapshot('', { state: 'ready', retryable: false, safe_to_retry: false }));
    await flushMicrotasks();
    const content = fixture.host.querySelector<HTMLElement>('[data-ai-readiness-content]');
    expect(content).not.toBeNull();
    expect(fixture.host.querySelector('[data-testid="flower-child"]')).not.toBeNull();
    expect(fixture.host.querySelector('.ai-readiness-surface')).toBeNull();
    fixture.dispose();
  });

  it('unmounts Flower and creates a fresh surface after a ready-blocked-ready transition', async () => {
    const fixture = mount(snapshot('', {
      state: 'ready',
      retryable: false,
      safe_to_retry: false,
    }));
    const child = fixture.host.querySelector<HTMLButtonElement>('[data-testid="flower-child"]')!;
    child.focus();
    expect(document.activeElement).toBe(child);

    fixture.setCurrent(snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }));
    await flushMicrotasks();
    expect(fixture.host.querySelector('[data-testid="flower-child"]')).toBeNull();
    expect(fixture.host.querySelector('[data-ai-readiness-content]')).toBeNull();
    expect(document.activeElement).toBe(fixture.host.querySelector('h1'));

    fixture.setCurrent(snapshot('', {
      state: 'ready',
      retryable: false,
      safe_to_retry: false,
    }));
    await flushMicrotasks();
    const remountedChild = fixture.host.querySelector('[data-testid="flower-child"]');
    expect(remountedChild).not.toBeNull();
    expect(remountedChild).not.toBe(child);
    fixture.dispose();
  });

  it('does not steal focus when the local Flower surface is not engaged', async () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    const fixture = mount(
      snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }),
      undefined,
      { focusEnabled: false },
    );

    await flushMicrotasks();
    expect(document.activeElement).toBe(outside);
    fixture.dispose();
  });

  it('does not steal focus from a sibling tool even when the Flower placement is engaged', async () => {
    const outside = document.createElement('button');
    outside.textContent = 'Terminal';
    document.body.appendChild(outside);
    outside.focus();
    const fixture = mount(snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }));

    await flushMicrotasks();
    expect(document.activeElement).toBe(outside);
    fixture.dispose();
  });

  it('does not restore Flower focus after the user moves to a sibling while retry is pending', async () => {
    const result = deferred<AIReadinessSnapshot>();
    const fixture = mount(snapshot(), result);
    const retry = buttonWithText(fixture.host, 'Check again');
    retry.focus();
    retry.click();

    const outside = document.createElement('button');
    outside.textContent = 'Files';
    document.body.appendChild(outside);
    outside.focus();
    result.resolve(snapshot('', { state: 'ready', retryable: false, safe_to_retry: false }));
    await flushMicrotasks();

    expect(document.activeElement).toBe(outside);
    fixture.dispose();
  });

  it('opens disclosure synchronously, copies only the displayed rows, and closes on Escape', async () => {
    const clipboard = deferred<void>();
    const writeText = vi.fn((_value: string) => clipboard.promise);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const fixture = mount(snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }));
    const toggle = fixture.host.querySelector<HTMLButtonElement>('button[aria-controls^="ai-readiness-diagnostic-"]');
    expect(toggle).not.toBeNull();

    toggle!.click();
    expect(toggle!.getAttribute('aria-expanded')).toBe('true');
    const rows = Array.from(fixture.host.querySelectorAll('.ai-readiness-diagnostics__row'))
      .map((row) => `${row.querySelector('dt')?.textContent}: ${row.querySelector('dd')?.textContent}`)
      .join('\n');
    const copy = buttonWithText(fixture.host, 'Copy diagnostics');
    copy.click();
    expect(copy.disabled).toBe(true);
    expect(copy.dataset.pending).toBe('true');
    expect(copy.getAttribute('aria-busy')).toBe('true');
    expect(writeText).toHaveBeenCalledWith(rows);
    expect(String(writeText.mock.calls[0]?.[0])).not.toContain('store_integrity_error');

    clipboard.resolve();
    await flushMicrotasks();
    expect(copy.disabled).toBe(false);
    expect(copy.textContent).toContain('Diagnostics copied');
    expect(fixture.host.querySelector('[role="status"]')?.textContent).toContain('Diagnostics copied');

    toggle!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(toggle!.getAttribute('aria-expanded')).toBe('false');
    expect(fixture.host.querySelector('.ai-readiness-diagnostics__content')).toBeNull();
    expect(document.activeElement).toBe(toggle);
    fixture.dispose();
  });

  it('clears copy pending and presents a recoverable state when clipboard access fails', async () => {
    const writeText = vi.fn(async (_value: string) => {
      throw new Error('clipboard denied');
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const fixture = mount(snapshot('store_integrity_error', { retryable: false, safe_to_retry: false }));
    const toggle = fixture.host.querySelector<HTMLButtonElement>('button[aria-controls^="ai-readiness-diagnostic-"]')!;
    toggle.click();
    const copy = buttonWithText(fixture.host, 'Copy diagnostics');

    copy.click();
    expect(copy.dataset.pending).toBe('true');
    await flushMicrotasks();

    expect(copy.disabled).toBe(false);
    expect(copy.dataset.pending).toBeUndefined();
    expect(copy.textContent).toContain('Copy unavailable');
    expect(fixture.host.querySelector('[role="status"]')?.textContent).toContain('Copy unavailable');
    fixture.dispose();
  });

  it('keeps maintenance local, non-modal, and explicit about interactive cursors', () => {
    const fixture = mount(snapshot());
    const boundary = fixture.host.querySelector<HTMLElement>('.ai-readiness-boundary');
    const surface = fixture.host.querySelector<HTMLElement>('.ai-readiness-surface');
    const content = fixture.host.querySelector<HTMLElement>('[data-ai-readiness-content]');
    const retry = buttonWithText(fixture.host, 'Check again');
    const diagnostics = fixture.host.querySelector<HTMLButtonElement>('button[aria-controls^="ai-readiness-diagnostic-"]');

    expect(boundary?.hasAttribute('inert')).toBe(false);
    expect(surface?.hasAttribute('inert')).toBe(false);
    expect(content).toBeNull();
    expect(surface?.getAttribute('role')).toBeNull();
    expect(surface?.getAttribute('aria-modal')).toBeNull();
    expect(`${boundary?.className} ${surface?.className}`).not.toContain('fixed');
    expect(retry.className).toContain('cursor-pointer');
    expect(retry.className).toContain('disabled:cursor-not-allowed');
    expect(diagnostics?.className).toContain('cursor-pointer');
    fixture.dispose();
  });
});
