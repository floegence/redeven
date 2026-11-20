// @vitest-environment jsdom

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import { ConnectionRecoveryView } from './ConnectionRecoveryView';
import * as clipboard from '../utils/clipboard';
import type { ConnectionRecoverySnapshot } from './createRuntimeReconnectController';

const bridgeMocks = vi.hoisted(() => ({
  openConnectionCenter: vi.fn(async () => undefined),
  reopenEnvironmentPage: vi.fn(),
}));

vi.mock('../utils/windowNavigation', () => ({ reopenEnvironmentPage: bridgeMocks.reopenEnvironmentPage }));

vi.mock('../services/desktopShellBridge', () => ({
  openConnectionCenter: bridgeMocks.openConnectionCenter,
}));

vi.mock('../primitives/Tooltip', () => ({
  Tooltip: (props: any) => <span data-tooltip={String(props.content ?? '')}>{props.children}</span>,
}));

function failedSnapshot(): ConnectionRecoverySnapshot {
  return {
    generation: 2,
    revision: 9,
    state: 'failed',
    phase: 'failed',
    started_at_unix_ms: 100,
    protocol_attempt_count: 0,
    availability_status: 'unknown',
    protocol_connected: false,
    secure_session: 'pending',
    failure: {
      code: 'transport_unavailable',
      retryable: false,
      technical_detail: 'HTTP 502 Bad Gateway',
      http_status: 502,
      error_code: 'process_identity_changed',
    },
    desktop_transport: {
      generation: 2,
      revision: 9,
      phase: 'failed',
      attempt_count: 2,
      started_at_unix_ms: 100,
      failure: {
        code: 'process_identity_changed',
        error_name: 'RuntimePlacementBridgeIdentityChangedError',
        technical_detail: 'HTTP 502 Bad Gateway',
      },
      actions: ['open_connection_center'],
    },
  };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('ConnectionRecoveryView', () => {
  it('keeps retained work visible without a fullscreen countdown during reconnection', () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const dispose = render(() => <I18nProvider><ConnectionRecoveryView retainWorkspace environmentName="Dev"
      snapshot={{ ...failedSnapshot(), state: 'recovering', phase: 'protocol_connect', desktop_transport: undefined }}
      onRetry={async () => undefined} onStop={async () => undefined} /></I18nProvider>, host);
    try {
      expect(host.querySelector('[data-recovery-compact]')).not.toBeNull();
      expect(host.querySelector('.floe-window-status')).toBeNull();
      expect(host.querySelector('[role="timer"]')).toBeNull();
      expect(host.querySelector('button[aria-haspopup="dialog"]')?.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(host.textContent).toContain('Restoring connection');
    } finally { dispose(); }
  });
  it('copies the current compact diagnostic and keeps it selectable when the clipboard rejects it', async () => {
    const write = vi.spyOn(clipboard, 'writeTextToClipboard').mockResolvedValueOnce().mockRejectedValueOnce(new Error('denied'));
    const host = document.createElement('div'); document.body.appendChild(host);
    const dispose = render(() => <I18nProvider><ConnectionRecoveryView retainWorkspace environmentName="Dev"
      snapshot={{ ...failedSnapshot(), state: 'paused', phase: 'paused' }}
      onRetry={async () => undefined} onStop={async () => undefined} /></I18nProvider>, host);
    try {
      host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!.click();
      const details = document.querySelector<HTMLDetailsElement>('[role="dialog"] details')!;
      details.querySelector('summary')!.click();
      const copy = details.querySelector('button')!;
      const diagnostic = details.querySelector('pre')!.textContent;
      expect(JSON.parse(diagnostic!)).toMatchObject({ revision: 9, state: 'paused' });
      copy.click();
      await vi.waitFor(() => expect(copy.textContent).toBe('Diagnostic copied'));
      expect(write).toHaveBeenCalledWith(diagnostic);
      copy.click();
      await vi.waitFor(() => expect(copy.textContent).toBe('Copy failed'));
      expect(details.open).toBe(true);
      expect(details.querySelector('pre')!.textContent).toBe(diagnostic);
    } finally { dispose(); write.mockRestore(); }
  });
  it('uses the full first-load presentation before a workspace is established', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => <I18nProvider><ConnectionRecoveryView
      environmentName="Local Environment"
      snapshot={{ ...failedSnapshot(), state: 'recovering', phase: 'protocol_connect', desktop_transport: undefined }}
      onRetry={async () => undefined} onStop={async () => undefined}
    /></I18nProvider>, host);
    try {
      expect(host.querySelector('[data-testid="connection-recovery-view"]')?.getAttribute('data-backdrop')).toBeNull();
    } finally { dispose(); }
  });
  it('counts down, respects server minimums, and keeps stop available during connection work', async () => {
    vi.useFakeTimers();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const [snapshot, setSnapshot] = createSignal<ConnectionRecoverySnapshot>({
      ...failedSnapshot(), desktop_transport: undefined, state: 'recovering', phase: 'protocol_connect',
      next_retry_at_unix_ms: Date.now() + 3_000, retry_not_before_unix_ms: Date.now() + 2_000,
    });
    const retry = vi.fn(async () => undefined);
    const stop = vi.fn(async () => { setSnapshot({ ...snapshot(), state: 'paused', phase: 'paused', next_retry_at_unix_ms: undefined }); });
    const dispose = render(() => <I18nProvider><ConnectionRecoveryView environmentName="Dev" snapshot={snapshot()} onRetry={retry} onStop={stop} /></I18nProvider>, host);
    const button = (text: string) => Array.from(host.querySelectorAll('button')).find((node) => node.textContent === text)!;
    try {
      expect(host.textContent).toContain('Retrying in 3s');
      expect(button('Retry now').disabled).toBe(true);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(host.textContent).toContain('Retrying in 1s');
      expect(button('Retry now').disabled).toBe(false);
      setSnapshot({ ...snapshot(), next_retry_at_unix_ms: undefined, retry_not_before_unix_ms: undefined });
      expect(host.textContent).toContain('Connecting now');
      button('Stop retrying').click();
      await Promise.resolve();
      expect(stop).toHaveBeenCalledOnce();
      expect(host.textContent).toContain('Reconnection stopped');
      expect(host.querySelector('[data-recovery-activity]')).toBeNull();
      button('Resume connection').click();
      expect(retry).toHaveBeenCalledOnce();
    } finally { dispose(); vi.useRealTimers(); }
  });

  it('offers a fresh environment session when automatic recovery has stopped', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const retry = vi.fn(async () => undefined);
    const dispose = render(() => <I18nProvider><ConnectionRecoveryView onStop={async () => undefined} environmentName="Dev Local" onRetry={retry}
      snapshot={{ ...failedSnapshot(), desktop_transport: undefined }} /></I18nProvider>, host);
    try {
      const reopen = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Reopen environment');
      expect(reopen).toBeDefined();
      reopen!.click();
      expect(bridgeMocks.reopenEnvironmentPage).toHaveBeenCalledWith(window);
      expect(retry).not.toHaveBeenCalled();
      expect(host.querySelector('[data-recovery-activity]')).toBeNull();
    } finally { dispose(); }
  });

  it('renders a real Desktop recovery attempt and retry action without exposing technical HTTP text', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const retry = vi.fn(async () => undefined);
    const dispose = render(() => (
      <I18nProvider>
        <ConnectionRecoveryView onStop={async () => undefined}
          environmentName="Build Environment"
          onRetry={retry}
          snapshot={{
            generation: 1,
            revision: 4,
            state: 'recovering',
            phase: 'desktop_transport',
            started_at_unix_ms: 100,
            next_retry_at_unix_ms: Date.now() + 2_000,
            protocol_attempt_count: 0,
            availability_status: 'unknown',
            protocol_connected: false,
            secure_session: 'pending',
            failure: {
              code: 'transport_unavailable',
              retryable: true,
              technical_detail: 'HTTP 502 Bad Gateway',
            },
            desktop_transport: {
              generation: 1,
              revision: 4,
              phase: 'waiting',
              attempt_count: 2,
              started_at_unix_ms: 100,
              next_attempt_at_unix_ms: Date.now() + 2_000,
              actions: ['retry_now'],
            },
          }}
        />
      </I18nProvider>
    ), host);

    try {
      expect(host.textContent).toContain('Restoring connection');
      expect(host.textContent).toContain('Build Environment');
      expect(host.textContent).toContain('2 attempts');
      expect(host.textContent).not.toContain('HTTP 502');
      const retryButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Retry now'));
      retryButton?.click();
      expect(retry).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
      host.remove();
    }
  });

  it('does not offer an immediate retry while Desktop is already reconnecting', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <I18nProvider>
        <ConnectionRecoveryView onStop={async () => undefined}
          environmentName="Build Environment"
          onRetry={async () => undefined}
          snapshot={{
            generation: 1,
            revision: 5,
            state: 'recovering',
            phase: 'desktop_transport',
            started_at_unix_ms: 100,
            protocol_attempt_count: 0,
            availability_status: 'unknown',
            protocol_connected: false,
            secure_session: 'pending',
            desktop_transport: {
              generation: 1,
              revision: 5,
              phase: 'connecting',
              attempt_count: 3,
              started_at_unix_ms: 100,
              actions: [],
            },
          }}
        />
      </I18nProvider>
    ), host);

    try {
      expect(host.textContent).toContain('3 attempts');
      expect(host.textContent).not.toContain('Retry now');
    } finally {
      dispose();
      host.remove();
    }
  });

  it('offers an immediate retry for a Flowersec protocol waiting snapshot', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const retry = vi.fn(async () => undefined);
    const dispose = render(() => (
      <I18nProvider>
        <ConnectionRecoveryView onStop={async () => undefined}
          environmentName="Build Environment"
          onRetry={retry}
          snapshot={{
            generation: 1,
            revision: 6,
            state: 'recovering',
            phase: 'protocol_connect',
            started_at_unix_ms: 100,
            next_retry_at_unix_ms: Date.now() + 2_000,
            protocol_attempt_count: 2,
            availability_status: 'offline',
            protocol_connected: false,
            secure_session: 'pending',
            failure: {
              code: 'runtime_offline',
              retryable: true,
              technical_detail: '',
            },
          }}
        />
      </I18nProvider>
    ), host);

    try {
      const retryButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Retry now'));
      retryButton?.click();
      expect(retry).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
      host.remove();
    }
  });

  it('waits for network restoration and keeps recovery details collapsed', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const retry = vi.fn(async () => undefined);
    const dispose = render(() => <I18nProvider><ConnectionRecoveryView onStop={async () => undefined} environmentName="Dev Local" onRetry={retry}
      snapshot={{ ...failedSnapshot(), state: 'recovering', phase: 'protocol_connect', next_retry_at_unix_ms: Date.now() + 2000, desktop_transport: undefined }} /></I18nProvider>, host);
    try {
      expect(host.querySelector('h1')?.textContent).toContain("You're offline");
      expect(host.querySelector('details')?.open).toBe(false);
      expect(host.querySelector('[role="progressbar"]')).toBeNull();
      expect(Array.from(host.querySelectorAll('button')).some((button) => button.textContent?.includes('Retry now'))).toBe(false);
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      window.dispatchEvent(new Event('online'));
      expect(host.querySelector('h1')?.textContent).toBe('Restoring connection');
      expect(Array.from(host.querySelectorAll('button')).some((button) => button.textContent?.includes('Retry now'))).toBe(true);
    } finally { dispose(); Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); }
  });

  it('focuses the terminal failure, preserves technical details collapsed, and opens Connection Center', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const clipboardWrite = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWrite },
    });
    const dispose = render(() => (
      <I18nProvider>
        <ConnectionRecoveryView onStop={async () => undefined}
          environmentName="Remote Build"
          onRetry={async () => undefined}
          snapshot={failedSnapshot()}
        />
      </I18nProvider>
    ), host);
    await Promise.resolve();

    try {
      const heading = host.querySelector('h1[role="alert"]') as HTMLHeadingElement | null;
      expect(heading?.textContent).toContain('Connection needs attention');
      expect(document.activeElement).toBe(heading);
      const details = host.querySelector('details');
      expect(details?.open).toBe(false);
      expect(host.textContent).toContain('cannot be rebound safely');
      const connectionCenterButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Open Connection Center'));
      connectionCenterButton?.click();
      expect(bridgeMocks.openConnectionCenter).toHaveBeenCalledTimes(1);

      const copyButton = host.querySelector('button[aria-label="Copy diagnostic"]') as HTMLButtonElement | null;
      copyButton?.click();
      await Promise.resolve();
      expect(clipboardWrite).toHaveBeenCalledWith(expect.stringContaining('HTTP 502 Bad Gateway'));
    } finally {
      dispose();
      host.remove();
    }
  });
});
