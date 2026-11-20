import '../../index.css';

import { AlertCircle } from '@floegence/floe-webapp-core/icons';
import { createSignal } from 'solid-js';
import axe from 'axe-core';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';

import { I18nProvider } from '../i18n';
import type { RedevenLocale } from '../i18n/localeMeta';
import { writeStoredLanguagePreference } from '../i18n/storage';
import { ConnectionRecoveryView } from './ConnectionRecoveryView';
import type { ConnectionRecoverySnapshot } from './createRuntimeReconnectController';

type Theme = 'light' | 'dark';

type RecoveryFixture = Readonly<{
  locale: RedevenLocale;
  theme: Theme;
  viewport: Readonly<{ width: number; height: number }>;
  snapshot: ConnectionRecoverySnapshot;
  environmentName?: string;
  retainWorkspace?: boolean;
  onStop?: () => Promise<void>;
  onRetry?: () => Promise<void>;
}>;

const disposers: Array<() => void> = [];
const mediaCommands = commands as unknown as Readonly<{
  emulateMediaPreferences: (preferences: Readonly<{
    forcedColors?: null | 'active' | 'none';
    reducedMotion?: null | 'reduce' | 'no-preference';
  }>) => Promise<void>;
}>;

function recoveringSnapshot(withDesktopTransport = true): ConnectionRecoverySnapshot {
  const retryAt = Date.now() + 12_000;
  return {
    generation: 4,
    revision: 12,
    state: 'recovering',
    phase: withDesktopTransport ? 'desktop_transport' : 'protocol_connect',
    started_at_unix_ms: Date.now() - 18_000,
    next_retry_at_unix_ms: retryAt,
    protocol_attempt_count: 3,
    availability_status: withDesktopTransport ? 'unknown' : 'offline',
    protocol_connected: false,
    secure_session: 'pending',
    failure: {
      code: 'runtime_unavailable',
      retryable: true,
      technical_detail: 'HTTP 502 Bad Gateway',
      http_status: 502,
    },
    ...(withDesktopTransport ? {
      desktop_transport: {
        generation: 4,
        revision: 12,
        phase: 'waiting' as const,
        attempt_count: 7,
        started_at_unix_ms: Date.now() - 18_000,
        next_attempt_at_unix_ms: retryAt,
        actions: ['retry_now' as const],
      },
    } : {}),
  };
}

function succeededSnapshot(): ConnectionRecoverySnapshot {
  return {
    generation: 2,
    revision: 8,
    state: 'succeeded',
    phase: 'completed',
    started_at_unix_ms: Date.now() - 4_000,
    recovered_at_unix_ms: Date.now(),
    protocol_attempt_count: 1,
    availability_status: 'online',
    protocol_connected: true,
    secure_session: 'ready',
  };
}

function failedSnapshot(): ConnectionRecoverySnapshot {
  return {
    generation: 6,
    revision: 19,
    state: 'failed',
    phase: 'failed',
    started_at_unix_ms: Date.now() - 42_000,
    protocol_attempt_count: 2,
    availability_status: 'unknown',
    protocol_connected: false,
    secure_session: 'pending',
    failure: {
      code: 'transport_unavailable',
      retryable: false,
      technical_detail: 'HTTP 502 Bad Gateway',
      error_code: 'process_identity_changed',
      http_status: 502,
    },
    desktop_transport: {
      generation: 6,
      revision: 19,
      phase: 'failed',
      attempt_count: 5,
      started_at_unix_ms: Date.now() - 42_000,
      failure: {
        code: 'process_identity_changed',
        error_name: 'RuntimePlacementBridgeIdentityChangedError',
        technical_detail: 'HTTP 502 Bad Gateway',
      },
      actions: ['open_connection_center'],
    },
  };
}

async function settleFrames(count = 4): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

async function mountFixture(fixture: RecoveryFixture): Promise<HTMLElement> {
  await page.viewport(fixture.viewport.width, fixture.viewport.height);
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.classList.add(fixture.theme);
  document.documentElement.dataset.floeSurfaceStyle = 'soft-neumorphic';
  writeStoredLanguagePreference(fixture.locale);

  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0',
    overflow: 'hidden',
    background: 'var(--background)',
  });
  document.body.appendChild(host);
  disposers.push(render(() => (
    <I18nProvider>
      <ConnectionRecoveryView retainWorkspace={fixture.retainWorkspace} onStop={fixture.onStop ?? (async () => undefined)}
        environmentName={fixture.environmentName ?? 'Remote Build Environment with a deliberately long name'}
        snapshot={fixture.snapshot}
        onRetry={fixture.onRetry ?? (async () => undefined)}
      />
    </I18nProvider>
  ), host));
  await expect.element(page.getByTestId('connection-recovery-view')).toBeVisible();
  await settleFrames(2);
  return host;
}

afterEach(async () => {
  while (disposers.length > 0) disposers.pop()?.();
  document.body.replaceChildren();
  document.documentElement.classList.remove('light', 'dark');
  delete document.documentElement.dataset.floeSurfaceStyle;
  writeStoredLanguagePreference('en-US');
  await mediaCommands.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
  await page.viewport(1280, 720);
});

describe('ConnectionRecoveryView rendered layout', () => {
  it('keeps real recovery states readable across themes, locales, and desktop or mobile viewports', async () => {
    const cases: readonly RecoveryFixture[] = [
      { locale: 'en-US', theme: 'light', viewport: { width: 1440, height: 900 }, snapshot: { ...failedSnapshot(), desktop_transport: undefined, failure: { code: 'transport_unavailable', retryable: false, technical_detail: 'HTTP 502 Bad Gateway' } } },
      { locale: 'zh-CN', theme: 'dark', viewport: { width: 1280, height: 800 }, snapshot: { ...failedSnapshot(), desktop_transport: undefined, failure: { code: 'transport_unavailable', retryable: false, technical_detail: 'HTTP 502 Bad Gateway' } } },
      { locale: 'zh-CN', theme: 'dark', viewport: { width: 1280, height: 800 }, snapshot: recoveringSnapshot(false) },
      { locale: 'zh-CN', theme: 'dark', viewport: { width: 1280, height: 800 }, snapshot: { ...recoveringSnapshot(false), next_retry_at_unix_ms: undefined } },
      { locale: 'zh-CN', theme: 'dark', viewport: { width: 1280, height: 800 }, snapshot: { ...recoveringSnapshot(false), state: 'paused', phase: 'paused', next_retry_at_unix_ms: undefined } },
      {
        locale: 'en-US',
        theme: 'light',
        viewport: { width: 1440, height: 900 },
        snapshot: recoveringSnapshot(true),
      },
      {
        locale: 'en-US',
        theme: 'dark',
        viewport: { width: 1280, height: 720 },
        snapshot: succeededSnapshot(),
      },
      {
        locale: 'de-DE',
        theme: 'light',
        viewport: { width: 390, height: 844 },
        snapshot: failedSnapshot(),
      },
      {
        locale: 'ru-RU',
        theme: 'dark',
        viewport: { width: 390, height: 844 },
        snapshot: recoveringSnapshot(false),
      },
    ];

    for (const testCase of cases) {
      const host = await mountFixture(testCase);
      const view = host.querySelector<HTMLElement>('[data-testid="connection-recovery-view"]');
      const heading = host.querySelector<HTMLElement>('h1');
      const progress = host.querySelector<HTMLElement>('[role="progressbar"]');
      expect(view).not.toBeNull();
      expect(view!.hasAttribute('data-backdrop')).toBe(false);
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      context.fillStyle = getComputedStyle(view!).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      expect(context.getImageData(0, 0, 1, 1).data[3]).toBe(255);
      expect(heading).not.toBeNull();
      expect(progress).toBeNull();
      expect(host.querySelector<HTMLDetailsElement>('details')?.open).toBe(false);
      expect(view!.scrollWidth).toBeLessThanOrEqual(view!.clientWidth + 1);
      expect(heading!.scrollWidth).toBeLessThanOrEqual(heading!.clientWidth + 1);
      const diagnostic = host.querySelector<HTMLElement>('details pre');
      if (testCase.snapshot.state === 'failed') {
        expect(getComputedStyle(heading!).boxShadow).toBe('none');
        expect(host.querySelector('[data-recovery-activity]')).toBeNull();
        const action = host.querySelector<HTMLButtonElement>('[data-recovery-actions] button')!;
        const box = action.getBoundingClientRect();
        expect(box.height).toBeGreaterThanOrEqual(40);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(testCase.viewport.width);
        expect(action.disabled).toBe(false);
        expect(getComputedStyle(action).cursor).toBe('pointer');
        expect(host.querySelector<HTMLDetailsElement>('details')?.open).toBe(false);
        await expect.element(page.getByText('HTTP 502 Bad Gateway', { exact: false })).not.toBeVisible();
      } else {
        expect(diagnostic).toBeNull();
        expect(host.textContent).not.toContain('HTTP 502');
      }
      expect(view!.querySelectorAll('li').length).toBe(testCase.snapshot.desktop_transport ? 5 : 4);
      if (import.meta.env.VITE_CONNECTION_RECOVERY_SCREENSHOTS === '1') {
        const state = host.querySelector<SVGSVGElement>('[data-connection-illustration]')!.dataset.connectionIllustration;
        await page.screenshot({ path: `__screenshots__/connection-${testCase.locale}-${testCase.theme}-${state}.png` });
      } else {
        expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
      }

      disposers.pop()?.();
      host.remove();
      await settleFrames(1);
    }
  });

  it.each([
    { locale: 'en-US' as const, theme: 'light' as const, viewport: { width: 1280, height: 800 } },
    { locale: 'zh-CN' as const, theme: 'dark' as const, viewport: { width: 390, height: 844 } },
    { locale: 'de-DE' as const, theme: 'light' as const, viewport: { width: 320, height: 480 } },
  ])('preserves draft focus and readable compact controls in $locale', async fixture => {
    const draft = document.createElement('textarea');
    draft.setAttribute('aria-label', 'Draft');
    draft.style.cssText = 'position:absolute;top:120px;left:20px;width:240px;height:120px';
    document.body.append(draft);
    draft.value = 'Unsent work'; draft.focus(); draft.setSelectionRange(2, 6);
    const host = await mountFixture({ ...fixture, snapshot: recoveringSnapshot(), retainWorkspace: true });
    await settleFrames();
    expect(document.activeElement).toBe(draft);
    expect(draft.value).toBe('Unsent work');
    expect(draft.selectionStart).toBe(2);
    const notice = host.querySelector<HTMLElement>('[data-recovery-compact]')!;
    expect(notice.getBoundingClientRect().height).toBeLessThan(80);
    expect(host.querySelector('[role="timer"]')).toBeNull();
    expect(host.querySelector('[inert]')).toBeNull();
    expect(host.querySelector('h1')).toBeNull();
    const trigger = notice.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
    expect(trigger).not.toBeNull();
    trigger!.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = page.getByRole('dialog');
    await expect.element(dialog).toBeVisible();
    const panel = dialog.element() as HTMLElement;
    await expect.element(dialog).toHaveAttribute('data-floating-presence', 'open');
    await Promise.all(panel.getAnimations().map(animation => animation.finished));
    const details = panel.querySelector('details')!;
    expect(details.open).toBe(false);
    await expect.element(page.getByText('HTTP 502 Bad Gateway', { exact: false })).not.toBeVisible();
    await expect.element(dialog.getByRole('heading')).toHaveFocus();
    for (const region of [notice, panel]) {
      const audit = await axe.run(region);
      expect(audit.violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([]);
    }
    if (import.meta.env.VITE_CONNECTION_RECOVERY_SCREENSHOTS === '1') {
      await page.screenshot({ path: `__screenshots__/connection-compact-${fixture.locale}.png` });
    }
    details.querySelector('summary')!.click();
    await expect.element(page.getByText('HTTP 502 Bad Gateway', { exact: false })).toBeVisible();
    const bounds = panel.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(fixture.viewport.width);
    expect(bounds.bottom).toBeLessThanOrEqual(fixture.viewport.height);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps compact stop and resume keyboard focus inside the expanded controls', async () => {
    const [snapshot, setSnapshot] = createSignal(recoveringSnapshot(false));
    const host = await mountFixture({ locale: 'en-US', theme: 'light', viewport: { width: 390, height: 844 }, retainWorkspace: true,
      get snapshot() { return snapshot(); },
      onStop: async () => { setSnapshot({ ...snapshot(), state: 'paused', phase: 'paused' }); },
      onRetry: async () => { setSnapshot({ ...snapshot(), state: 'recovering', phase: 'protocol_connect' }); },
    });
    host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!.click();
    await page.getByRole('button', { name: 'Stop retrying', exact: true }).click();
    await expect.element(page.getByRole('button', { name: 'Resume connection', exact: true })).toHaveFocus();
    await page.getByRole('button', { name: 'Resume connection', exact: true }).click();
    await expect.element(page.getByRole('button', { name: 'Stop retrying', exact: true })).toHaveFocus();
  });

  it('animates only active compact recovery and respects motion and contrast preferences', async () => {
    const [snapshot, setSnapshot] = createSignal(recoveringSnapshot(false));
    const host = await mountFixture({ locale: 'en-US', theme: 'dark', viewport: { width: 480, height: 370 },
      environmentName: 'Local Environment', retainWorkspace: true, get snapshot() { return snapshot(); } });
    const signal = host.querySelector<HTMLElement>('[data-recovery-signal]')!;
    const alertReference = document.createElement('span');
    alertReference.hidden = true;
    alertReference.className = 'text-error';
    host.append(alertReference);
    disposers.push(render(() => <AlertCircle />, alertReference));
    const expectAlertIcon = () => {
      expect(signal.childElementCount).toBe(1);
      expect(getComputedStyle(signal).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(getComputedStyle(signal).borderTopWidth).toBe('0px');
      expect(signal.querySelector('svg')?.innerHTML).toBe(alertReference.querySelector('svg')!.innerHTML);
      expect(getComputedStyle(signal).color).toBe(getComputedStyle(alertReference).color);
    };
    const motion = () => signal.getAnimations({ subtree: true });
    expect(signal.dataset.recoverySignal).toBe('waiting');
    expectAlertIcon();
    expect(motion()).toHaveLength(1);
    const trigger = page.getByRole('button', { name: 'Restoring connection' });
    if (import.meta.env.VITE_CONNECTION_RECOVERY_SCREENSHOTS === '1') {
      await page.screenshot({ element: trigger.element(), path: '__screenshots__/connection-compact-trigger-dark.png' });
    }
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect.element(dialog).toHaveAttribute('data-floating-presence', 'open');
    await Promise.all(dialog.element().getAnimations().map(animation => animation.finished));
    if (import.meta.env.VITE_CONNECTION_RECOVERY_SCREENSHOTS === '1') {
      await page.screenshot({ path: '__screenshots__/connection-compact-local-dark.png' });
    }
    const details = dialog.element().querySelector('details')!;
    details.querySelector('summary')!.click();
    setSnapshot({ ...snapshot(), revision: 13, next_retry_at_unix_ms: undefined });
    expect(details.open).toBe(true);
    expect(signal.dataset.recoverySignal).toBe('connecting');
    expectAlertIcon();
    expect(motion()).toHaveLength(1);
    setSnapshot({ ...snapshot(), state: 'paused', phase: 'paused' });
    expect(signal.dataset.recoverySignal).toBe('paused');
    expect(motion()).toHaveLength(0);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      window.dispatchEvent(new Event('offline'));
      setSnapshot(recoveringSnapshot(false));
      await expect.element(page.getByRole('button', { name: "You're offline" })).toBeVisible();
      expect(signal.dataset.recoverySignal).toBe('offline');
      expectAlertIcon();
      expect(motion()).toHaveLength(0);
      await expect.element(page.getByRole('button', { name: 'Retry now' })).not.toBeInTheDocument();
    } finally { online.mockRestore(); window.dispatchEvent(new Event('online')); }
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    await settleFrames();
    expect(signal.dataset.recoverySignal).toBe('waiting');
    expect(motion()).toHaveLength(0);
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it('keeps keyboard focus on the next recovery action when stopping and resuming', async () => {
    const [snapshot, setSnapshot] = createSignal(recoveringSnapshot(false));
    let stops = 0;
    let resumes = 0;
    const host = await mountFixture({
      locale: 'en-US', theme: 'light', viewport: { width: 390, height: 844 },
      get snapshot() { return snapshot(); },
      onStop: async () => {
        stops += 1;
        setSnapshot({ ...snapshot(), state: 'paused', phase: 'paused', next_retry_at_unix_ms: undefined });
      },
      onRetry: async () => {
        resumes += 1;
        setSnapshot({ ...snapshot(), state: 'recovering', phase: 'protocol_connect' });
      },
    });
    const illustration = host.querySelector<SVGSVGElement>('[data-connection-illustration]')!;
    expect(illustration.dataset.connectionIllustration).toBe('waiting');
    expect(illustration.getAnimations({ subtree: true })).toHaveLength(1);
    await page.getByRole('button', { name: 'Stop retrying', exact: true }).click();
    await expect.element(page.getByRole('heading', { name: 'Reconnection stopped' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Resume connection', exact: true })).toHaveFocus();
    expect(illustration.dataset.connectionIllustration).toBe('paused');
    expect(illustration.getAnimations({ subtree: true })).toHaveLength(0);
    await page.getByRole('button', { name: 'Resume connection', exact: true }).click();
    await expect.element(page.getByText('Connecting now…', { exact: true })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Stop retrying', exact: true })).toHaveFocus();
    expect(illustration.dataset.connectionIllustration).toBe('connecting');
    const signals = illustration.querySelectorAll<SVGPathElement>('.connection-recovery-illustration__signal');
    const animations = illustration.getAnimations({ subtree: true });
    expect(animations).toHaveLength(2);
    // Observe actual browser transforms, including opposite travel directions.
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = 100;
    }
    await settleFrames(1);
    const startPositions = Array.from(signals, (signal) => new DOMMatrix(getComputedStyle(signal).transform).m41);
    for (const animation of animations) animation.currentTime = 700;
    await settleFrames(1);
    const endPositions = Array.from(signals, (signal) => new DOMMatrix(getComputedStyle(signal).transform).m41);
    expect(endPositions[0]).toBeGreaterThan(startPositions[0]);
    expect(endPositions[1]).toBeLessThan(startPositions[1]);
    expect(stops).toBe(1);
    expect(resumes).toBe(1);
  });

  it('stops active-step motion for reduced motion and reveals diagnostics only on request', async () => {
    await mediaCommands.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'reduce' });
    const [snapshot, setSnapshot] = createSignal(recoveringSnapshot(false));
    const recoveringHost = await mountFixture({
      locale: 'en-US',
      theme: 'dark',
      viewport: { width: 1440, height: 900 },
      get snapshot() { return snapshot(); },
    });
    const animatedIcons = recoveringHost.querySelectorAll<SVGElement>('.connection-recovery-illustration__beacon');
    expect(animatedIcons.length).toBeGreaterThan(0);
    for (const icon of animatedIcons) {
      expect(getComputedStyle(icon).animationName).toBe('none');
    }
    expect(recoveringHost.querySelector('svg')!.getAnimations({ subtree: true })).toHaveLength(0);
    setSnapshot({ ...snapshot(), next_retry_at_unix_ms: undefined });
    await settleFrames(1);
    const signals = recoveringHost.querySelectorAll<SVGElement>('.connection-recovery-illustration__signal');
    expect(signals).toHaveLength(2);
    for (const signal of signals) expect(getComputedStyle(signal).animationName).toBe('none');
    expect(recoveringHost.querySelector('svg')!.getAnimations({ subtree: true })).toHaveLength(0);

    disposers.pop()?.();
    recoveringHost.remove();
    const failedHost = await mountFixture({
      locale: 'en-US',
      theme: 'light',
      viewport: { width: 390, height: 844 },
      snapshot: failedSnapshot(),
    });
    const details = failedHost.querySelector<HTMLDetailsElement>('details');
    const heading = failedHost.querySelector<HTMLHeadingElement>('h1[role="alert"]');
    expect(details?.open).toBe(false);
    await expect.element(page.getByText('HTTP 502 Bad Gateway', { exact: false })).not.toBeVisible();
    expect(document.activeElement).toBe(heading);
    await page.getByText('Technical details', { exact: true }).click();
    expect(details?.open).toBe(true);
    await expect.element(page.getByText('HTTP 502 Bad Gateway', { exact: false })).toBeVisible();
    expect(failedHost.textContent).toContain('HTTP 502 Bad Gateway');
    const connectionCenterButton = failedHost.querySelector<HTMLButtonElement>('button');
    expect(connectionCenterButton && getComputedStyle(connectionCenterButton).cursor).toBe('pointer');
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1_000);
  });
});
