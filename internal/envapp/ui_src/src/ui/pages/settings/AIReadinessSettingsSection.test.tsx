// @vitest-environment jsdom

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../../i18n';
import type { AIReadinessController, AIReadinessSnapshot } from '../../flower/aiReadiness';
import { AIReadinessSettingsSection } from './AIReadinessSettingsSection';

const fetchLocalApiJSON = vi.hoisted(() => vi.fn());
vi.mock('../../services/localApi', () => ({ fetchLocalApiJSON }));

function blockedSnapshot(): AIReadinessSnapshot {
  return {
    state: 'blocked',
    reason_code: 'store_integrity_error',
    retryable: false,
    safe_to_retry: false,
  };
}

function degradedSnapshot(): AIReadinessSnapshot {
  return {
    state: 'degraded',
    reason_code: 'host_thread_settings_missing',
    issue_count: 1,
    retryable: false,
    safe_to_retry: false,
  };
}

function orphanReview(threadID = 'thread_orphan') {
  return {
    issue_count: 1,
    items: [{ thread_id: threadID, phase: 'idle', status: 'idle', can_append_message: true, recoverable: false }],
  };
}

function deferred<T>(): Readonly<{
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function mountSettings(refreshResult?: ReturnType<typeof deferred<AIReadinessSnapshot>>, initial = blockedSnapshot()) {
  const [snapshot, setSnapshot] = createSignal(initial);
  const [loading, setLoading] = createSignal(false);
  const [canAdmin, setCanAdmin] = createSignal(true);
  const refresh = vi.fn(() => {
    setLoading(true);
    const pending = refreshResult?.promise ?? Promise.resolve(snapshot());
    return pending.then((next) => {
      setSnapshot(next);
      return next;
    }).finally(() => setLoading(false));
  });
  const stop = vi.fn(async () => snapshot());
  const retry = vi.fn(async () => snapshot());
  const controller: AIReadinessController = {
    stop,
    snapshot,
    loading,
    retryPending: () => false,
    busyStartedAt: () => null,
    startupElapsedMs: () => null,
    longStartupReadySequence: () => 0,
    refresh,
    retry,
    pause: () => undefined,
    resume: async () => snapshot(),
    dispose: () => undefined,
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const dispose = render(() => (
    <I18nProvider>
      <AIReadinessSettingsSection
        controller={controller}
        canAdmin={canAdmin()}
        endpointID="env_a"
        namespacePublicID="ns_a"
        modelID="provider/model"
        permissionType="approval_required"
        workingDir="/workspace"
      />
    </I18nProvider>
  ), host);
  return { host, dispose, refresh, stop, retry, setSnapshot, setCanAdmin };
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
  fetchLocalApiJSON.mockReset();
});

describe('AIReadinessSettingsSection', () => {
  it('offers authorized stop and prepare-again actions through the existing controller', () => {
    const fixture = mountSettings(undefined, { ...blockedSnapshot(), state: 'indexing', stoppable: true });
    buttonWithText(fixture.host, 'Stop').click();
    expect(fixture.stop).toHaveBeenCalledTimes(1);
    fixture.setSnapshot({ ...blockedSnapshot(), state: 'stopped' });
    buttonWithText(fixture.host, 'Prepare again').click();
    expect(fixture.retry).toHaveBeenCalledTimes(1);
    fixture.setCanAdmin(false);
    expect(Array.from(fixture.host.querySelectorAll('button')).some((button) => button.textContent?.includes('Prepare again'))).toBe(false);
    fixture.dispose();
  });

  it('loads the admin orphan review and submits every explicit host setting', async () => {
    fetchLocalApiJSON
      .mockResolvedValueOnce({ issue_count: 1, items: [{ thread_id: 'thread_orphan', phase: 'idle', status: 'idle', can_append_message: true, recoverable: false }] })
      .mockResolvedValueOnce({ issue_count: 0 })
      .mockResolvedValueOnce({ issue_count: 0, items: [] });
    const fixture = mountSettings(undefined, {
      state: 'degraded', reason_code: 'host_thread_settings_missing', issue_count: 1,
      retryable: false, safe_to_retry: false,
    });
    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();
    expect(fixture.host.querySelector('[data-orphan-thread-id="thread_orphan"]')).not.toBeNull();
    buttonWithText(fixture.host, 'Adopt with these settings').click();
    await flushMicrotasks();
    expect(fetchLocalApiJSON).toHaveBeenNthCalledWith(2, '/_redeven_proxy/api/ai/maintenance/orphan_roots/adopt', {
      method: 'POST',
      body: JSON.stringify({
        thread_id: 'thread_orphan', endpoint_id: 'env_a', namespace_public_id: 'ns_a',
        model_id: 'provider/model', permission_type: 'approval_required', working_dir: '/workspace',
      }),
    });
    fixture.dispose();
  });

  it('labels adoption inputs and requires a separate cancelable confirmation for the exact thread', async () => {
    fetchLocalApiJSON.mockResolvedValueOnce(orphanReview());
    const fixture = mountSettings(undefined, degradedSnapshot());
    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();
    const row = fixture.host.querySelector('[data-orphan-thread-id]')!;
    for (const label of ['Environment ID', 'Namespace ID', 'Model ID', 'Permission', 'Working directory']) {
      expect(row.textContent).toContain(label);
    }
    buttonWithText(fixture.host, 'Delete').click();
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.textContent).toContain('thread_orphan');
    expect(dialog.textContent).toContain('cannot be undone');
    buttonWithText(dialog, 'Cancel').click();
    expect(fetchLocalApiJSON).toHaveBeenCalledTimes(1);
    buttonWithText(fixture.host, 'Delete').click();
    fixture.setSnapshot(blockedSnapshot());
    expect(document.body.textContent).not.toContain('thread_orphan');
    fixture.dispose();
  });

  it('preserves a recovery draft but dismisses the delete prompt when readiness updates', async () => {
    fetchLocalApiJSON.mockResolvedValueOnce(orphanReview());
    const fixture = mountSettings(undefined, degradedSnapshot());
    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();
    const input = fixture.host.querySelector<HTMLInputElement>('input:not([readonly])')!;
    input.value = '/workspace/new';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    buttonWithText(fixture.host, 'Delete').click();
    fixture.setSnapshot(degradedSnapshot());
    expect(fixture.host.querySelector<HTMLInputElement>('input:not([readonly])')?.value).toBe('/workspace/new');
    expect(document.querySelector('[role=dialog]:not([data-floating-presence=exiting])')).toBeNull();
    expect(fetchLocalApiJSON).toHaveBeenCalledOnce();
    fixture.dispose();
  });

  it('clears loaded review state, drafts, and delete confirmation immediately when admin access is revoked', async () => {
    fetchLocalApiJSON
      .mockResolvedValueOnce(orphanReview())
      .mockResolvedValueOnce(orphanReview());
    const fixture = mountSettings(undefined, degradedSnapshot());

    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();
    const workingDirectory = fixture.host.querySelector<HTMLInputElement>('input:not([readonly])')!;
    workingDirectory.value = '/sensitive/draft';
    workingDirectory.dispatchEvent(new InputEvent('input', { bubbles: true }));
    buttonWithText(fixture.host, 'Delete').click();
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('thread_orphan');

    fixture.setCanAdmin(false);
    expect(fixture.host.querySelector('[data-testid="ai-orphan-root-review"]')).toBeNull();
    expect(fixture.host.textContent).not.toContain('thread_orphan');

    fixture.setCanAdmin(true);
    expect(fixture.host.querySelector('[data-testid="ai-orphan-root-review"]')).toBeNull();
    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();
    expect(fixture.host.querySelector<HTMLInputElement>('input:not([readonly])')?.value).toBe('/workspace');
    expect(document.querySelector('[role=dialog]:not([data-floating-presence=exiting])')).toBeNull();
    fixture.dispose();
  });

  it('discards an in-flight review response after admin access is revoked', async () => {
    const pendingReview = deferred<ReturnType<typeof orphanReview>>();
    fetchLocalApiJSON.mockImplementationOnce(() => pendingReview.promise);
    const fixture = mountSettings(undefined, degradedSnapshot());

    buttonWithText(fixture.host, 'Review').click();
    fixture.setCanAdmin(false);
    pendingReview.resolve(orphanReview('thread_from_revoked_request'));
    await flushMicrotasks();
    fixture.setCanAdmin(true);

    expect(fixture.host.textContent).not.toContain('thread_from_revoked_request');
    expect(fixture.host.querySelector('[data-testid="ai-orphan-root-review"]')).toBeNull();
    expect(buttonWithText(fixture.host, 'Review').disabled).toBe(false);
    fixture.dispose();
  });

  it.each([
    { name: 'adopt', start: (host: HTMLElement) => buttonWithText(host, 'Adopt with these settings').click() },
    { name: 'delete', start: (host: HTMLElement) => { buttonWithText(host, 'Delete').click(); buttonWithText(document.querySelector<HTMLElement>('[role=dialog]')!, 'Delete').click(); } },
  ])('does not restore sensitive state from an in-flight $name callback after admin access is revoked', async ({ start }) => {
    const pendingAction = deferred<unknown>();
    fetchLocalApiJSON
      .mockResolvedValueOnce(orphanReview())
      .mockImplementationOnce(() => pendingAction.promise)
      .mockResolvedValueOnce(orphanReview());
    const fixture = mountSettings(undefined, degradedSnapshot());
    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();

    start(fixture.host);
    fixture.setCanAdmin(false);
    pendingAction.resolve({ issue_count: 0 });
    await flushMicrotasks();
    expect(fixture.refresh).not.toHaveBeenCalled();

    fixture.setCanAdmin(true);
    expect(fixture.host.textContent).not.toContain('thread_orphan');
    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();
    expect(buttonWithText(fixture.host, 'Adopt with these settings').disabled).toBe(false);
    expect(document.querySelector('[role=dialog]:not([data-floating-presence=exiting])')).toBeNull();
    fixture.dispose();
  });

  it('clears admin review errors when access is revoked', async () => {
    fetchLocalApiJSON.mockRejectedValueOnce(new Error('sensitive maintenance failure'));
    const fixture = mountSettings(undefined, degradedSnapshot());

    buttonWithText(fixture.host, 'Review').click();
    await flushMicrotasks();
    expect(fixture.host.querySelector('[role="alert"]')?.textContent).toContain('sensitive maintenance failure');

    fixture.setCanAdmin(false);
    fixture.setCanAdmin(true);
    expect(fixture.host.querySelector('[role="alert"]')).toBeNull();
    fixture.dispose();
  });

  it('shows concise runtime status and diagnostics without obsolete backup interfaces', () => {
    const fixture = mountSettings();
    const rows = fixture.host.querySelectorAll('.redeven-setting-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('Status');
    expect(rows[1]?.textContent).toContain('Startup details');
    expect(buttonWithText(fixture.host, 'View diagnostics')).toBeTruthy();
    expect(fixture.host.textContent).not.toContain('Flower backups');
    expect(fixture.host.textContent).not.toContain('Restore');
    expect(fetchLocalApiJSON).not.toHaveBeenCalled();
    fixture.setCanAdmin(false);
    expect(fixture.host.textContent).not.toContain('View backups');
    fixture.dispose();
  });

  it('copies exactly the displayed sanitized rows and exposes copy pending synchronously', async () => {
    const clipboard = deferred<void>();
    const writeText = vi.fn((_value: string) => clipboard.promise);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const fixture = mountSettings();
    buttonWithText(fixture.host, 'View diagnostics').click();
    const diagnostics = fixture.host.querySelector<HTMLElement>('[data-testid="ai-readiness-settings-diagnostics"]')!;
    const displayedRows = Array.from(diagnostics.querySelectorAll('dl > div'))
      .map((row) => `${row.querySelector('dt')?.textContent}: ${row.querySelector('dd')?.textContent}`)
      .join('\n');
    const copy = buttonWithText(fixture.host, 'Copy diagnostics');

    copy.click();
    expect(copy.disabled).toBe(true);
    expect(copy.dataset.pending).toBe('true');
    expect(copy.getAttribute('aria-busy')).toBe('true');
    expect(writeText).toHaveBeenCalledWith(displayedRows);
    expect(displayedRows).not.toContain('store_integrity_error');

    clipboard.resolve();
    await flushMicrotasks();
    expect(copy.disabled).toBe(false);
    expect(copy.textContent).toContain('Diagnostics copied');
    expect(fixture.host.querySelector('.sr-only[role="status"]')?.textContent).toContain('Diagnostics copied');
    fixture.dispose();
  });

  it('shows refresh pending synchronously and clears it after the request settles', async () => {
    const refreshResult = deferred<AIReadinessSnapshot>();
    const fixture = mountSettings(refreshResult);
    const refresh = fixture.host.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]')!;

    refresh.click();
    expect(fixture.refresh).toHaveBeenCalledOnce();
    expect(refresh.disabled).toBe(true);
    expect(refresh.dataset.pending).toBe('true');
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    expect(refresh.getAttribute('aria-label')).toBe('Refreshing...');

    refreshResult.resolve(blockedSnapshot());
    await flushMicrotasks();
    expect(refresh.disabled).toBe(false);
    expect(refresh.dataset.pending).toBeUndefined();
    expect(refresh.getAttribute('aria-label')).toBe('Refresh');
    fixture.dispose();
  });

  it('clears copy pending and exposes a retryable copy state after clipboard failure', async () => {
    const writeText = vi.fn(async (_value: string) => {
      throw new Error('clipboard denied');
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const fixture = mountSettings();
    buttonWithText(fixture.host, 'View diagnostics').click();
    const copy = buttonWithText(fixture.host, 'Copy diagnostics');

    copy.click();
    expect(copy.dataset.pending).toBe('true');
    await flushMicrotasks();

    expect(copy.disabled).toBe(false);
    expect(copy.dataset.pending).toBeUndefined();
    expect(copy.textContent).toContain('Copy unavailable');
    expect(fixture.host.querySelector('.sr-only[role="status"]')?.textContent).toContain('Copy unavailable');
    copy.click();
    expect(writeText).toHaveBeenCalledTimes(2);
    fixture.dispose();
  });
});
