import '../../index.css';
import '../flower-feature.css';

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';

import { I18nProvider, type RedevenLocale } from '../i18n';
import { writeStoredLanguagePreference } from '../i18n/storage';
import { AIReadinessBoundary } from './AIReadinessBoundary';
import type { AIReadinessController, AIReadinessSnapshot } from './aiReadiness';

const disposers: Array<() => void> = [];
const mediaCommands = commands as unknown as Readonly<{
  auditReadinessAccessibility: () => Promise<readonly Readonly<{
    id: string;
    impact: string | null;
    description: string;
    targets: readonly string[];
  }>[]>;
  emulateMediaPreferences: (preferences: Readonly<{
    forcedColors?: null | 'active' | 'none';
    reducedMotion?: null | 'reduce' | 'no-preference';
  }>) => Promise<void>;
  inspectReadinessScreenshot: () => Promise<Readonly<{
    width: number;
    height: number;
    opaquePixels: number;
    distinctColorBuckets: number;
    cssWidth: number;
    cssHeight: number;
    devicePixelRatio: number;
  }>>;
  sizeReadinessFrame: (size: Readonly<{ width: number; height: number }>) => Promise<void>;
}>;

function blocked(): AIReadinessSnapshot {
  return {
    state: 'blocked',
    reason_code: 'temporarily_blocked',
    retryable: true,
    safe_to_retry: true,
  };
}

function blockedReason(
  reason_code: AIReadinessSnapshot['reason_code'],
  overrides: Partial<AIReadinessSnapshot> = {},
): AIReadinessSnapshot {
  return {
    state: 'blocked',
    reason_code,
    retryable: false,
    safe_to_retry: false,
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

function mountHarness(
  initial = blocked(),
  pending = false,
  retryResult?: Promise<AIReadinessSnapshot>,
  options: Readonly<{ presentation?: 'full' | 'companion'; elapsedMs?: number; embedded?: boolean; locale?: RedevenLocale }> = {},
): Readonly<{ host: HTMLElement; setSnapshot: (snapshot: AIReadinessSnapshot) => void }> {
  writeStoredLanguagePreference(options.locale ?? 'en-US');
  const [snapshot, setSnapshot] = createSignal(initial);
  const [retryPending, setRetryPending] = createSignal(pending);
  const startedAt = Date.now() - (options.elapsedMs ?? 0);
  const controller: AIReadinessController = {
    stop: async () => {
      const next = { ...snapshot(), state: 'stopping' as const, stoppable: false };
      setSnapshot(next);
      return next;
    },
    snapshot,
    loading: () => false,
    retryPending,
    busyStartedAt: () => options.elapsedMs === undefined ? null : startedAt,
    startupElapsedMs: () => null,
    longStartupReadySequence: () => 0,
    refresh: async () => snapshot(),
    retry: async () => {
      setRetryPending(true);
      performance.mark('ai-readiness-retry-pending');
      const next = await (retryResult ?? Promise.resolve(snapshot()));
      setSnapshot(next);
      setRetryPending(false);
      return next;
    },
    pause: () => undefined,
    resume: async () => snapshot(),
    dispose: () => undefined,
  };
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
      <AIReadinessBoundary
        controller={controller}
        presentation={options.presentation}
        embedded={options.embedded}
        onOpenUpdate={() => undefined}
        onOpenPermissions={() => undefined}
	        onReviewIssues={() => undefined}
	        canReviewIssues
	        canRetryGeneration
        focusEnabled
        renderContent={() => <button type="button">Flower child</button>}
      />
    </I18nProvider>
  ), host));
  return { host, setSnapshot };
}

function mount(initial = blocked(), pending = false): HTMLElement {
  return mountHarness(initial, pending).host;
}

async function settleFrames(count = 3): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

async function expectAuditedVisualEvidence(expectedWidth: number, expectedHeight: number): Promise<void> {
  expect(await mediaCommands.auditReadinessAccessibility()).toEqual([]);
  const screenshot = await mediaCommands.inspectReadinessScreenshot();
  expect(screenshot.cssWidth).toBe(expectedWidth);
  expect(screenshot.cssHeight).toBe(expectedHeight);
  expect(screenshot.width).toBeGreaterThanOrEqual(Math.min(expectedWidth, 300));
  expect(screenshot.height).toBeGreaterThanOrEqual(Math.min(expectedHeight, 300));
  expect(screenshot.devicePixelRatio).toBeGreaterThan(0);
  expect(screenshot.opaquePixels).toBeGreaterThan(screenshot.width * screenshot.height * 0.95);
  expect(screenshot.distinctColorBuckets).toBeGreaterThan(8);
}

async function sizeReadinessSurface(width: number, height: number): Promise<void> {
  await mediaCommands.sizeReadinessFrame({ width, height });
  await settleFrames(2);
}

afterEach(async () => {
  while (disposers.length > 0) disposers.pop()?.();
  document.body.replaceChildren();
  document.documentElement.style.fontSize = '';
  document.documentElement.classList.remove('dark');
  delete document.documentElement.dataset.floeShellTheme;
  writeStoredLanguagePreference('en-US');
  await mediaCommands.emulateMediaPreferences({ forcedColors: 'none', reducedMotion: 'no-preference' });
  await page.viewport(1280, 720);
});

describe('AIReadinessBoundary browser layout', () => {
  it.each([
    ['light', 1280],
    ['dark', 1280],
    ['light', 320],
    ['dark', 320],
  ] as const)('centers quiet startup controls at %s theme and %ipx', async (theme, width) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const { host } = mountHarness(blockedReason('', { state: 'indexing', stoppable: true }));
    await sizeReadinessSurface(width, 720);
    await expect.element(page.getByRole('button', { name: 'Stop preparation', exact: true })).toBeVisible();
    await settleFrames();

    const surface = host.querySelector<HTMLElement>('.ai-readiness-surface')!;
    const actions = host.querySelector<HTMLElement>('.ai-readiness-actions')!;
    const stop = page.getByRole('button', { name: 'Stop preparation', exact: true }).element() as HTMLButtonElement;
    const details = page.getByRole('button', { name: 'Startup details', exact: true }).element() as HTMLButtonElement;
    expect(actions.contains(details)).toBe(true);
    expect(stop.classList.contains('ai-readiness-action--primary')).toBe(false);
    const stopStyle = getComputedStyle(stop);
    expect(stopStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(stopStyle.boxShadow).toBe('none');
    expect(stopStyle.fontWeight).toBe('400');
    expect(stopStyle.cursor).toBe('pointer');
    expect(stop.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);

    const expectCentered = () => {
      const surfaceRect = surface.getBoundingClientRect();
      const detailsRect = details.getBoundingClientRect();
      const stopRect = stop.getBoundingClientRect();
      expect(Math.abs((detailsRect.left + stopRect.right) / 2 - (surfaceRect.left + surfaceRect.right) / 2)).toBeLessThanOrEqual(1);
      expect(Math.abs(detailsRect.top - stopRect.top)).toBeLessThanOrEqual(1);
      expect(stopRect.width).toBeLessThan(actions.clientWidth);
      expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    };
    expectCentered();
    await userEvent.hover(host.querySelector('h1')!);
    await page.screenshot({ element: surface, path: `__screenshots__/readiness-${theme}-${width}.png` });
    await page.getByRole('button', { name: 'Startup details', exact: true }).click();
    await settleFrames();
    expectCentered();
    await userEvent.hover(host.querySelector('h1')!);
    await page.screenshot({ element: surface, path: `__screenshots__/readiness-details-${theme}-${width}.png` });
    await expectAuditedVisualEvidence(width, 720);
  });

  it.each(['100%', '200%'])('keeps localized startup actions usable at %s text in a narrow companion', async (textSize) => {
    document.documentElement.style.fontSize = textSize;
    document.documentElement.classList.add('dark');
    const { host } = mountHarness(blockedReason('', { state: 'indexing', stoppable: true }), false, undefined, { locale: 'zh-CN', presentation: 'companion' });
    await expect.element(page.getByRole('button', { name: '停止准备', exact: true })).toBeVisible();
    await sizeReadinessSurface(320, 720);
    const surface = host.querySelector<HTMLElement>('.ai-readiness-surface')!;
    for (const button of surface.querySelectorAll('button')) {
      expect(getComputedStyle(button).whiteSpace).toBe('nowrap');
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
    }
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    await userEvent.hover(host.querySelector('h1')!);
    await page.screenshot({ element: surface, path: `__screenshots__/readiness-zh-CN-${textSize}.png` });
    await page.getByRole('button', { name: '启动详情', exact: true }).click();
    await userEvent.keyboard('{Escape}');
    await userEvent.tab();
    const stop = page.getByRole('button', { name: '停止准备', exact: true }).element();
    expect(document.activeElement).toBe(stop);
    expect(stop.matches(':focus-visible')).toBe(true);
    expect(getComputedStyle(stop).outlineStyle).toBe('solid');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('heading', { name: '正在停止准备', exact: true })).toBeVisible();
    await expect.element(page.getByRole('button', { name: '停止准备', exact: true })).not.toBeInTheDocument();
    await expectAuditedVisualEvidence(320, 720);
  });

  it('uses the shared thirteen-pixel reading role for blocked guidance and actions', async () => {
    const host = mount();
    await sizeReadinessSurface(544, 720);
    await document.fonts.ready;
    for (const selector of ['.ai-readiness-description', '.ai-readiness-data-statement', '.ai-readiness-action']) {
      const element = host.querySelector<HTMLElement>(selector);
      expect(element, selector).not.toBeNull();
      expect(getComputedStyle(element!).fontSize, selector).toBe('13px');
    }
  });

  it.each(['inspecting', 'backing_up', 'verifying'] as const)('keeps %s compact and reveals explanations only on request', async (state) => {
    const { host } = mountHarness(blockedReason('', { state }));
    await sizeReadinessSurface(1280, 720);
    await expect.element(page.getByRole('button', { name: 'Startup details', exact: true })).toBeVisible();
    const inner = host.querySelector<HTMLElement>('.ai-readiness-surface__inner')!;
    const illustration = host.querySelector<HTMLElement>('.flower-readiness-art')!;
    expect(inner.querySelectorAll('p')).toHaveLength(0);
    expect(illustration.getBoundingClientRect().width).toBeLessThanOrEqual(80);
    expect(illustration.getBoundingClientRect().height).toBeLessThanOrEqual(80);
    expect(host.querySelector('.ai-readiness-data-statement')).toBeNull();

    await page.getByRole('button', { name: 'Startup details', exact: true }).click();
    const details = host.querySelector<HTMLElement>('.ai-readiness-diagnostics')!;
    expect(details.textContent).toContain('Your conversations stay intact.');
    expect(details.textContent).toContain('Files and terminals remain available');
    expect(details.querySelectorAll('.ai-readiness-diagnostics__row')).toHaveLength(4);
    await userEvent.keyboard('{Escape}');
    expect(host.querySelector('.ai-readiness-diagnostics')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Startup details');
  });

  it('announces the focused status without a title frame and retains keyboard focus on controls', async () => {
    const { host } = mountHarness(blockedReason('', { state: 'verifying' }));
    await sizeReadinessSurface(1280, 720);
    await expect.element(page.getByRole('heading', { name: 'Validating data' })).toBeVisible();
    const heading = host.querySelector<HTMLElement>('h1')!;
    expect(document.activeElement).toBe(heading);
    expect(heading.getAttribute('aria-live')).toBe('polite');
    expect(getComputedStyle(heading).boxShadow).toBe('none');
    expect(getComputedStyle(heading).outlineStyle).toBe('none');
    await userEvent.tab();
    const detailsButton = host.querySelector<HTMLButtonElement>('button[aria-controls]')!;
    expect(document.activeElement).toBe(detailsButton);
    expect(detailsButton.matches(':focus-visible')).toBe(true);
    expect(getComputedStyle(detailsButton).outlineStyle).toBe('solid');
  });

  it('remains usable at 320px with 200% text and no horizontal overflow', async () => {
    await page.viewport(320, 720);
    document.documentElement.style.fontSize = '200%';
    const host = mount();
    await sizeReadinessSurface(320, 720);
    await expect.element(page.getByText('Agent is temporarily unavailable', { exact: true })).toBeVisible();
    await settleFrames();

    const boundary = host.querySelector<HTMLElement>('.ai-readiness-boundary')!;
    const surface = host.querySelector<HTMLElement>('.ai-readiness-surface')!;
    const inner = host.querySelector<HTMLElement>('.ai-readiness-surface__inner')!;
    const heading = host.querySelector<HTMLElement>('h1')!;
    expect(boundary.scrollWidth).toBeLessThanOrEqual(boundary.clientWidth + 1);
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    expect(inner.scrollWidth).toBeLessThanOrEqual(inner.clientWidth + 1);
    expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth + 1);
    expect(getComputedStyle(surface).position).not.toBe('fixed');
    expect(surface.hasAttribute('inert')).toBe(false);
    await expectAuditedVisualEvidence(320, 720);

    const disclosure = host.querySelector<HTMLButtonElement>('button[aria-controls^="ai-readiness-diagnostic-"]')!;
    expect(getComputedStyle(disclosure).cursor).toBe('pointer');
    await page.getByText('View diagnostics', { exact: true }).click();
    await settleFrames();
    const diagnostics = host.querySelector<HTMLElement>('.ai-readiness-diagnostics__content')!;
    expect(diagnostics.scrollWidth).toBeLessThanOrEqual(diagnostics.clientWidth + 1);
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
  });

  it('honors forced colors, reduced motion, and the disabled cursor contract', async () => {
    await page.viewport(390, 720);
    await mediaCommands.emulateMediaPreferences({ forcedColors: 'active', reducedMotion: 'reduce' });
    const host = mount(blocked(), true);
    await sizeReadinessSurface(390, 720);
    await expect.element(page.getByText('Checking...', { exact: true })).toBeVisible();
    await settleFrames();

    expect(window.matchMedia('(forced-colors: active)').matches).toBe(true);
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    const retry = host.querySelector<HTMLButtonElement>('.ai-readiness-action--primary')!;
    const statusIcon = host.querySelector<HTMLElement>('.ai-readiness-status-icon')!;
    const disclosureIcon = host.querySelector<HTMLElement>('button[aria-controls^="ai-readiness-diagnostic-"] svg')!;
    expect(retry.disabled).toBe(true);
    expect(getComputedStyle(retry).cursor).toBe('not-allowed');
    expect(getComputedStyle(retry).transitionDuration).toBe('0s');
    expect(getComputedStyle(disclosureIcon).transitionDuration).toBe('0s');
    expect(getComputedStyle(statusIcon).borderTopStyle).not.toBe('none');
    expect(getComputedStyle(retry).borderTopStyle).not.toBe('none');
    await expectAuditedVisualEvidence(390, 720);
  });

  it.each([
    [blockedReason('temporarily_blocked', { retryable: true, safe_to_retry: true }), 'Agent is temporarily unavailable'],
    [blockedReason('update_required'), 'Redeven needs an update'],
    [blockedReason('unsupported_store'), 'Agent data needs checking'],
    [blockedReason('store_integrity_error'), 'Agent data needs checking'],
    [blockedReason('environment_permission_error'), 'Redeven cannot access Agent data'],
    [blockedReason('store_io_error'), 'Agent data needs checking'],
    [blockedReason('cancelled'), 'Agent is temporarily unavailable'],
    [blockedReason('contract_error'), 'Agent is temporarily unavailable'],
    [blockedReason('ai_service_startup_error'), 'Agent is temporarily unavailable'],
    [blockedReason('ai_readiness_contract_error'), 'Agent is temporarily unavailable'],
    [blockedReason('', { requestFailure: 'access' }), 'Secure session needs attention'],
    [blockedReason('', { requestFailure: 'unavailable' }), 'Agent is temporarily unavailable'],
  ] as const)('renders a nonblank, non-overflowing desktop state for %s', async (snapshot, title) => {
    await page.viewport(1280, 720);
    const host = mount(snapshot);
    await sizeReadinessSurface(1280, 720);
    await expect.element(page.getByText(title, { exact: true })).toBeVisible();
    await settleFrames();

    const surface = host.querySelector<HTMLElement>('.ai-readiness-surface')!;
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    const titleRect = host.querySelector<HTMLElement>('.ai-readiness-title')!.getBoundingClientRect();
    const descriptionRect = host.querySelector<HTMLElement>('.ai-readiness-description')!.getBoundingClientRect();
    expect(titleRect.bottom).toBeLessThanOrEqual(descriptionRect.top + 1);
    const statement = host.querySelector<HTMLElement>('.ai-readiness-data-statement');
    if (snapshot.requestFailure || snapshot.reason_code === 'ai_readiness_contract_error') {
      expect(statement).toBeNull();
    } else {
      expect(descriptionRect.bottom).toBeLessThanOrEqual(statement!.getBoundingClientRect().top + 1);
    }
    await expectAuditedVisualEvidence(1280, 720);
  });

  it.each([
    [blockedReason('', { state: 'backing_up' }), 'Backing up your conversations'],
    [blockedReason('', { state: 'restoring' }), 'Restoring Flower'],
    [blockedReason('', { state: 'inspecting' }), 'Getting Flower ready'],
    [blockedReason('', { state: 'optimizing' }), 'Preparing your conversations'],
    [blockedReason('', { state: 'migrating' }), 'Updating your conversations'],
    [blockedReason('', { state: 'verifying' }), 'Validating data'],
  ] as const)('audits the %s busy phase without inventing progress', async (snapshot, title) => {
    await page.viewport(1280, 720);
    mount(snapshot);
    await sizeReadinessSurface(1280, 720);
    await new Promise((resolve) => window.setTimeout(resolve, 160));
    await expect.element(page.getByText(title, { exact: true })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/\b\d+%/u);
    await expectAuditedVisualEvidence(1280, 720);
  });

  it.each(['light', 'dark'])('keeps backup progress legible and usable in a narrow %s companion', async (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.dataset.floeShellTheme = `porcelain-${theme}`;
    const { host } = mountHarness(blockedReason('', { state: 'backing_up' }), false, undefined, { presentation: 'companion', elapsedMs: 35_000 });
    await sizeReadinessSurface(360, 640);
    await expect.element(page.getByRole('heading', { name: 'Backing up your conversations' })).toBeVisible();
    const surface = host.querySelector<HTMLElement>('.ai-readiness-surface')!;
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    expect(host.querySelector('[data-ai-readiness-elapsed]')?.textContent).toContain('Elapsed:');
    await page.getByRole('button', { name: 'Startup details', exact: true }).click();
    await expect.element(page.getByRole('heading', { name: 'Startup details', exact: true })).toBeVisible();
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    await expectAuditedVisualEvidence(360, 640);
  });

  it('keeps the illustration, progress, details, and keyboard focus stable while phases change', async () => {
    const { host, setSnapshot } = mountHarness(blockedReason('', { state: 'inspecting' }));
    await sizeReadinessSurface(1280, 720);
    await page.getByRole('button', { name: 'Startup details', exact: true }).click();
    const illustration = host.querySelector('.flower-readiness-art');
    const progress = host.querySelector('[role="progressbar"]');
    const details = host.querySelector('.ai-readiness-diagnostics');
    const focused = document.activeElement;
    for (const state of ['backing_up', 'migrating', 'verifying'] as const) {
      setSnapshot(blockedReason('', { state }));
      await settleFrames(1);
      expect(host.querySelector('.flower-readiness-art')).toBe(illustration);
      expect(host.querySelector('[role="progressbar"]')).toBe(progress);
      expect(host.querySelector('.ai-readiness-diagnostics')).toBe(details);
      expect(document.activeElement).toBe(focused);
    }
    expect(progress?.hasAttribute('aria-valuenow')).toBe(false);
    expect(progress?.getAttribute('aria-label')).toBe('Validating data');
  });

  it('keeps busy content readable at 200% text and disables decorative motion when requested', async () => {
    document.documentElement.style.fontSize = '200%';
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    const { host } = mountHarness(blockedReason('', { state: 'backing_up' }));
    await sizeReadinessSurface(320, 720);
    await expect.element(page.getByRole('heading', { name: 'Backing up your conversations' })).toBeVisible();
    const surface = host.querySelector<HTMLElement>('.ai-readiness-surface')!;
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    for (const selector of ['.flower-readiness-art__bloom', '.ai-readiness-progress__track > span', '.ai-readiness-surface__inner']) {
      expect(getComputedStyle(host.querySelector(selector)!).animationName).toBe('none');
    }
    await expectAuditedVisualEvidence(320, 720);
  });

  it.each(['light', 'dark'])('rotates the loading flower and respects reduced motion in %s mode', async (mode) => {
    document.documentElement.classList.toggle('dark', mode === 'dark');
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    const { host } = mountHarness(blockedReason('', { state: 'verifying' }));
    await sizeReadinessSurface(1280, 720);
    await expect.element(page.getByRole('heading', { name: 'Validating data' })).toBeVisible();
    const bloom = host.querySelector<HTMLElement>('.flower-readiness-art__bloom')!;
    const style = getComputedStyle(bloom);
    expect(style.animationName).toBe('flower-model-status-flower-twirl');
    expect(style.animationDuration).toBe('2.6s');
    expect(style.animationIterationCount).toBe('infinite');

    const animations = bloom.getAnimations();
    expect(animations).toHaveLength(1);
    const animation = animations[0];
    expect(animation.playState).toBe('running');
    animation.pause();
    animation.currentTime = 0;
    const initialTransform = getComputedStyle(bloom).transform;
    animation.currentTime = 884;
    const rotatedTransform = getComputedStyle(bloom).transform;
    expect(rotatedTransform).not.toBe(initialTransform);
    const matrix = new DOMMatrixReadOnly(rotatedTransform);
    expect(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI).toBeCloseTo(142, 1);
    for (const part of bloom.querySelectorAll('path, circle')) {
      expect(getComputedStyle(part).animationName).toBe('none');
    }
    const petals = bloom.querySelectorAll('path');
    expect(petals).toHaveLength(5);
    petals.forEach((petal, index) => {
      const petalStyle = getComputedStyle(petal);
      expect(petalStyle.fill).toBe('rgb(255, 255, 255)');
      expect(petalStyle.stroke).toBe(mode === 'dark' ? petalStyle.color : 'rgb(105, 119, 136)');
      expect(parseFloat(petalStyle.strokeWidth)).toBe(mode === 'dark' ? 0.45 : 1.15);
      expect(Number(petalStyle.opacity)).toBe(mode === 'dark' ? (index % 2 === 0 ? 0.95 : 0.85) : 1);
    });
    const centerStyle = getComputedStyle(bloom.querySelector('.redeven-flower-icon-center')!);
    if (mode === 'dark') {
      expect(centerStyle.fill).toContain('url(');
      expect(centerStyle.stroke).toBe('none');
    } else {
      expect(centerStyle.fill).toBe('rgb(233, 177, 59)');
    }

    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce' });
    expect(bloom.getAnimations({ subtree: true })).toHaveLength(0);
    expect(getComputedStyle(bloom).transform).toBe('none');
  });

  it('commits retry pending within the input turn and before the next animation frame', async () => {
    await page.viewport(1280, 720);
    const result = deferred<AIReadinessSnapshot>();
    const { host } = mountHarness(blocked(), false, result.promise);
    await sizeReadinessSurface(1280, 720);
    const retry = host.querySelector<HTMLButtonElement>('.ai-readiness-action--primary')!;
    performance.clearMarks('ai-readiness-input');
    performance.clearMarks('ai-readiness-retry-pending');
    retry.addEventListener('click', () => performance.mark('ai-readiness-input'), { capture: true, once: true });

    await page.getByText('Check again', { exact: true }).click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const inputMark = performance.getEntriesByName('ai-readiness-input').at(-1);
    const pendingMark = performance.getEntriesByName('ai-readiness-retry-pending').at(-1);
    expect(inputMark).toBeTruthy();
    expect(pendingMark).toBeTruthy();
    expect(pendingMark!.startTime - inputMark!.startTime).toBeLessThanOrEqual(32);
    expect(retry.disabled).toBe(true);
    expect(retry.dataset.pending).toBe('true');
    expect(retry.getAttribute('aria-busy')).toBe('true');

    result.resolve(blockedReason('', { state: 'ready' }));
    await settleFrames();
  });

  it('unmounts Flower while blocked and mounts a fresh surface after readiness returns', async () => {
    await page.viewport(1280, 720);
    const ready = blockedReason('', { state: 'ready' });
    const { host, setSnapshot } = mountHarness(ready);
    await sizeReadinessSurface(1280, 720);
    const child = host.querySelector<HTMLButtonElement>('[data-ai-readiness-content] button')!;
    expect(child.textContent).toBe('Flower child');
    expect(child.offsetParent).not.toBeNull();

    setSnapshot(blockedReason('store_integrity_error'));
    await expect.element(page.getByText('Agent data needs checking', { exact: true })).toBeVisible();
    expect(host.querySelector('[data-ai-readiness-content]')).toBeNull();
    expect(child.isConnected).toBe(false);
    setSnapshot(ready);
    await settleFrames();

    const remountedChild = host.querySelector<HTMLButtonElement>('[data-ai-readiness-content] button')!;
    expect(remountedChild).not.toBe(child);
    expect(remountedChild.offsetParent).not.toBeNull();
    expect(host.querySelector('.ai-readiness-surface')).toBeNull();
    await expectAuditedVisualEvidence(1280, 720);
  });
});

it('keeps an embedded canvas visible during readiness and confines recovery to the bottom card', async () => {
  await page.viewport(1200, 800);
  const runtime = mountHarness(blocked(), false, undefined, { presentation: 'companion', embedded: true });
  await sizeReadinessSurface(1200, 800);
  const root = runtime.host.querySelector<HTMLElement>('.ai-readiness-boundary')!;
  expect(getComputedStyle(root).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  const recovery = runtime.host.querySelector<HTMLElement>('.ai-readiness-surface')!;
  const rect = recovery.getBoundingClientRect();
  expect(rect.width).toBeLessThanOrEqual(640);
  expect(rect.bottom).toBeLessThanOrEqual(800);
  expect(rect.bottom).toBeGreaterThan(750);
  expect(getComputedStyle(recovery).pointerEvents).toBe('auto');
  runtime.setSnapshot({ state: 'ready', reason_code: '', retryable: false, safe_to_retry: false });
  await expect.element(page.getByRole('button', { name: 'Flower child' })).toBeVisible();
  expect(getComputedStyle(root).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

it('keeps startup details open through stop and explicit preparation retry', async () => {
  const { host, setSnapshot } = mountHarness(blockedReason('', { state: 'indexing', stoppable: true, work_completed: 3, work_total: 10 }));
  await sizeReadinessSurface(720, 720);
  await expect.element(page.getByRole('heading', { name: 'Preparing conversation history', exact: true })).toBeVisible();
  await expect.element(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '3');
  await page.getByRole('button', { name: 'Startup details', exact: true }).click();
  const details = host.querySelector('.ai-readiness-diagnostics');
  await page.getByRole('button', { name: 'Stop preparation', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Stopping preparation', exact: true })).toBeVisible();
  expect(host.querySelector('.ai-readiness-diagnostics')).toBe(details);
  setSnapshot(blockedReason('', { state: 'stopped' }));
  await expect.element(page.getByRole('button', { name: 'Prepare again', exact: true })).toBeVisible();
  expect(host.querySelector('.ai-readiness-diagnostics')).toBe(details);
  await page.getByRole('button', { name: 'Prepare again', exact: true }).click();
});
