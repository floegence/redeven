// @vitest-environment jsdom

import { PluginSurfaceSlot, type PluginBridgeError, type PluginSurfaceHost, type PluginSurfaceOpeningProgress } from '@floegence/redevplugin-ui';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPluginConfirmationQueue, type PluginConfirmationQueue } from './PluginConfirmationQueue';
import { PluginSurfaceBody } from './PluginSurfaceFrame';
import { EnvContext, type EnvContextValue } from '../pages/EnvContext';
import { PluginSurfaceContainer, type PluginSurfaceResolution } from './PluginSurfaceContainer';
import type { PluginSurfacePlacementCoordinator } from './pluginPlatform';
import type { PluginSurfaceLaunchTarget } from './pluginTypes';

vi.mock('@floegence/floe-webapp-core/icons', () => ({
  AlertTriangle: () => <span />,
  Copy: () => <span />,
  Loader2: () => <span />,
  Refresh: () => <span />,
  X: () => <span />,
}));

const target: PluginSurfaceLaunchTarget = {
  pluginID: 'com.example.metrics',
  pluginInstanceID: 'plugini_redeven_official_metrics',
  surfaceID: 'metrics.dashboard',
  expectedManagementRevision: 7,
};

let dispose: (() => void) | undefined;
function observeContext() { return vi.spyOn(PluginSurfaceSlot.prototype, 'updateContext'); }
let contextUpdates: ReturnType<typeof observeContext>;

beforeEach(() => {
  contextUpdates = observeContext();
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => undefined });
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  vi.restoreAllMocks();
});

function createHost(): PluginSurfaceHost {
  const element = document.createElement('iframe');
  return {
    element,
    surfaceInstanceId: 'surface_instance_1',
    sendLifecycle: vi.fn(),
    updateContext: vi.fn(),
    setPointerLockEnabled: vi.fn(),
    setSelectionEnabled: vi.fn(),
    requestClose: vi.fn(async () => ({ quiesce: { outcome: 'acknowledged' as const, durationMs: 1 }, revokeDurationMs: 1, totalDurationMs: 2 })),
    close: vi.fn(async () => ({
      quiesce: { outcome: 'acknowledged' as const, durationMs: 1 },
      revokeDurationMs: 1,
      totalDurationMs: 2,
    })),
    dispose: vi.fn(async () => undefined),
  };
}

function createConfirmationQueue(): PluginConfirmationQueue {
  return {
    active: () => undefined,
    createHandler: vi.fn(() => vi.fn()),
    approveActive: vi.fn(),
    rejectActive: vi.fn(),
    dismissActive: vi.fn(),
    cancelOwner: vi.fn(),
    cancelAll: vi.fn(),
  };
}

function createCoordinator(host: PluginSurfaceHost): PluginSurfacePlacementCoordinator {
  return {
    open: vi.fn(async () => host),
    setVisible: vi.fn((_slot, visible) => {
      host.sendLifecycle({ type: visible ? 'visible' : 'hidden' });
    }),
    fail: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
    closePlugin: async () => undefined,
    invalidateAll: async () => undefined,
    invalidatePlugin: vi.fn(async () => undefined),
    closeAll: vi.fn(async () => undefined),
    dispose: vi.fn(async () => undefined),
  };
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('PluginSurfaceBody', () => {
  it('reports activation from the live visible plugin to its shell without a placement callback', async () => {
    const mount = document.createElement('div'); document.body.append(mount);
    const activatePluginSurface = vi.fn(), coordinator = createCoordinator(createHost());
    const [visible, setVisible] = createSignal(true);
    dispose = render(() => <EnvContext.Provider value={{ activatePluginSurface } as unknown as EnvContextValue}>
      <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()} target={target} visible={visible()} onRetirementError={vi.fn()} />
    </EnvContext.Provider>, mount);
    await flushAsync();
    const interaction = vi.mocked(coordinator.open).mock.calls[0][2]!.onInteraction;
    const notify = (kind: import('./pluginPlatform').PluginSurfaceInteractionEvent['kind']) => interaction?.({ kind, sequence: 1, localScroll: false, selectionActive: false });
    const stage = mount.querySelector('[data-plugin-surface-stage]');
    notify('wheel'); notify('text-selection');
    expect(activatePluginSurface).not.toHaveBeenCalled();
    notify('activation'); notify('focus'); notify('action');
    expect(activatePluginSurface.mock.calls).toEqual([[stage], [stage], [stage]]);
    setVisible(false); notify('activation');
    setVisible(true); mount.setAttribute('inert', ''); notify('focus'); mount.removeAttribute('inert');
    dispose(); dispose = undefined; notify('action');
    expect(activatePluginSurface).toHaveBeenCalledTimes(3);
  });

  it('routes selection through the platform and disables inspection when hidden without reopening', async () => {
    const mount = document.createElement('div'); document.body.append(mount);
    const host = createHost(), coordinator = createCoordinator(host), onSelection = vi.fn();
    const [enabled, setEnabled] = createSignal(false), [visible, setVisible] = createSignal(true);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} selectionEnabled={enabled()} onSelection={onSelection} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    expect(vi.mocked(coordinator.open).mock.calls[0][2]!.onSelection).toBe(onSelection);
    expect(host.setSelectionEnabled).toHaveBeenLastCalledWith(false);
    setEnabled(true); await flushAsync(); expect(host.setSelectionEnabled).toHaveBeenLastCalledWith(true);
    setVisible(false); await flushAsync(); expect(host.setSelectionEnabled).toHaveBeenLastCalledWith(false);
    setVisible(true); await flushAsync(); expect(host.setSelectionEnabled).toHaveBeenLastCalledWith(true);
    setEnabled(false); await flushAsync(); expect(host.setSelectionEnabled).toHaveBeenLastCalledWith(false);
    expect(coordinator.open).toHaveBeenCalledOnce();
  });

  it('releases input ownership without reopening and clears the localized lock hint', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const [enabled, setEnabled] = createSignal(true);
    const [visible, setVisible] = createSignal(true);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} pointerLockEnabled={enabled()} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    const options = vi.mocked(coordinator.open).mock.calls[0][2]!;
    expect(options.pointerLockEnabled).toBe(true);
    expect(host.setPointerLockEnabled).toHaveBeenLastCalledWith(true);
    options.onPointerLockChange?.(true);
    expect(mount.querySelector('[data-plugin-pointer-lock-hint]')?.textContent).toContain('Esc');
    setEnabled(false); await flushAsync();
    expect(host.setPointerLockEnabled).toHaveBeenLastCalledWith(false);
    expect(mount.querySelector('[data-plugin-pointer-lock-hint]')).toBeNull();
    setEnabled(true); await flushAsync();
    expect(host.setPointerLockEnabled).toHaveBeenLastCalledWith(true);
    expect(mount.querySelector('[data-plugin-pointer-lock-hint]')).toBeNull();
    setVisible(false); await flushAsync();
    expect(host.setPointerLockEnabled).toHaveBeenLastCalledWith(false);
    expect(coordinator.open).toHaveBeenCalledOnce();
  });

  it('defers an unopened placement until both document and placement are visible', async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    const [visible, setVisible] = createSignal(false);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    expect(coordinator.open).not.toHaveBeenCalled();
    expect(mount.querySelector('[data-plugin-surface-opening]')).toBeNull();
    expect(mount.querySelector('[data-plugin-surface-host]')?.getAttribute('aria-busy')).toBe('false');
    setVisible(true);
    await flushAsync();
    expect(coordinator.open).not.toHaveBeenCalled();
    setVisible(false);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    await flushAsync();
    expect(coordinator.open).not.toHaveBeenCalled();
    setVisible(true);
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(coordinator.setVisible).toHaveBeenLastCalledWith(expect.anything(), true);
  });

  it('keeps the same opening slot through rapid visibility changes and hidden completion', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    let resolveOpen!: (value: PluginSurfaceHost) => void;
    vi.mocked(coordinator.open).mockImplementation(() => new Promise(resolve => { resolveOpen = resolve; }));
    const [visible, setVisible] = createSignal(false);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} onRetirementError={vi.fn()} />, mount);
    setVisible(true);
    await flushAsync();
    for (let index = 0; index < 5; index += 1) { setVisible(false); setVisible(true); }
    setVisible(false);
    resolveOpen(host);
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(coordinator.release).not.toHaveBeenCalled();
    expect(coordinator.fail).not.toHaveBeenCalled();
    expect(coordinator.setVisible).toHaveBeenLastCalledWith(expect.anything(), false);
    expect(mount.querySelector('[data-plugin-surface-host]')?.getAttribute('data-surface-instance-id')).toBe(host.surfaceInstanceId);
    setVisible(true);
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(coordinator.setVisible).toHaveBeenLastCalledWith(expect.anything(), true);
  });

  it('closes an unopened placement without creating authority when it later becomes visible', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    const [visible, setVisible] = createSignal(false);
    const closeRegistration: { current: (() => Promise<boolean>) | null } = { current: null };
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} registerClose={close => { closeRegistration.current = close; }} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    await expect(closeRegistration.current!()).resolves.toBe(true);
    setVisible(true);
    await flushAsync();
    expect(coordinator.open).not.toHaveBeenCalled();
    expect(coordinator.release).not.toHaveBeenCalled();
    dispose(); dispose = undefined;
    expect(closeRegistration.current).toBeNull();
    expect(coordinator.release).not.toHaveBeenCalled();
  });

  it('disposes an unopened placement without allocating a slot or reacting to later visibility', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    const [visible, setVisible] = createSignal(false);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} onRetirementError={vi.fn()} />, mount);
    dispose(); dispose = undefined;
    setVisible(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await flushAsync();
    expect(coordinator.open).not.toHaveBeenCalled();
    expect(coordinator.release).not.toHaveBeenCalled();
  });

  it('captures the current context when deferred opening begins and only publishes newer revisions', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const [visible, setVisible] = createSignal(false);
    let resolveOpen!: (value: PluginSurfaceHost) => void;
    vi.mocked(coordinator.open).mockImplementation(() => new Promise(resolve => { resolveOpen = resolve; }));
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} onRetirementError={vi.fn()} />, mount);
    document.documentElement.classList.add('dark');
    await flushAsync();
    setVisible(true);
    await flushAsync();
    const initial = vi.mocked(coordinator.open).mock.calls[0]![2]!.surfaceContext!;
    expect(initial.appearance.color_scheme).toBe('dark');
    expect(initial.revision).toBeGreaterThan(1);
    resolveOpen(host);
    await flushAsync();
    expect(contextUpdates).not.toHaveBeenCalled();
    document.documentElement.classList.remove('dark');
    await flushAsync();
    expect(contextUpdates).toHaveBeenCalledOnce();
    expect(contextUpdates).toHaveBeenCalledWith(expect.objectContaining({ revision: initial.revision + 1 }));
  });

  it('delivers the latest context before the opening surface can reveal', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const [visible, setVisible] = createSignal(false);
    let resolveOpen!: (value: PluginSurfaceHost) => void;
    vi.mocked(coordinator.open).mockImplementation(() => new Promise(resolve => { resolveOpen = resolve; }));
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} onRetirementError={vi.fn()} />, mount);
    setVisible(true);
    await flushAsync();
    const initial = vi.mocked(coordinator.open).mock.calls[0]![2]!.surfaceContext!;
    document.documentElement.classList.add('dark');
    await flushAsync();
    expect(contextUpdates).toHaveBeenCalledOnce();
    resolveOpen(host);
    await flushAsync();
    expect(contextUpdates).toHaveBeenCalledOnce();
    expect(contextUpdates).toHaveBeenCalledWith(expect.objectContaining({ revision: initial.revision + 1, appearance: expect.objectContaining({ color_scheme: 'dark' }) }));
  });

  it('allows initialization confirmation only while its opening placement remains visible and valid', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.open).mockImplementation(() => new Promise(() => {}));
    const confirmationQueue = createPluginConfirmationQueue();
    const [visible, setVisible] = createSignal(true);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={confirmationQueue}
      target={target} visible={visible()} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    const confirm = vi.mocked(coordinator.open).mock.calls[0]![2]!.confirm!;
    const intent = { requestId: 'initialization', method: 'metrics.initialize', params: {},
      requestHash: 'sha256:request', planHash: 'sha256:plan', plan: {},
      confirmationTokenId: 'confirmation_initialization', signal: new AbortController().signal };
    const first = Promise.resolve(confirm(intent));
    expect(confirmationQueue.active()?.intent.requestId).toBe('initialization');
    expect(mount.querySelector('[data-plugin-surface-opening]')).not.toBeNull();
    confirmationQueue.approveActive(confirmationQueue.active()!.id);
    await expect(first).resolves.toEqual({ confirmed: true });
    const second = Promise.resolve(confirm({ ...intent, requestId: 'hidden-initialization' }));
    setVisible(false);
    await expect(second).resolves.toEqual({ confirmed: false });
    expect(confirmationQueue.active()).toBeUndefined();
    await expect(Promise.resolve(confirm(intent))).resolves.toEqual({ confirmed: false });
    setVisible(true);
    vi.mocked(coordinator.open).mock.calls[0]![2]!.onError!(
      Object.assign(new Error('initialization failed'), { errorCode: 'PLUGIN_BRIDGE_DISPOSED' }) as PluginBridgeError,
    );
    await expect(Promise.resolve(confirm(intent))).resolves.toEqual({ confirmed: false });
  });

  it('captures a fresh initial context for an explicit retry after authoritative inventory', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const first = createHost(), replacement = createHost();
    const coordinator = createCoordinator(first);
    vi.mocked(coordinator.open).mockResolvedValueOnce(first).mockResolvedValueOnce(replacement);
    const refreshInventory = vi.fn(async () => true);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    vi.mocked(coordinator.open).mock.calls[0]![2]!.onError!(
      Object.assign(new Error('surface invalidated'), { errorCode: 'PLUGIN_BRIDGE_DISPOSED' }) as PluginBridgeError,
    );
    document.documentElement.classList.add('dark');
    await flushAsync();
    (mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement).click();
    await flushAsync();
    const retried = vi.mocked(coordinator.open).mock.calls[1]![2]!.surfaceContext!;
    expect(retried.appearance.color_scheme).toBe('dark');
    expect(retried.revision).toBeGreaterThan(1);
    expect(contextUpdates).not.toHaveBeenCalled();
    expect(refreshInventory).toHaveBeenCalledTimes(2);
  });

  it.each(['visibility', 'context'] as const)('contains %s delivery errors within the affected surface', async (delivery) => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const refreshInventory = vi.fn(async () => true);
    const [visible, setVisible] = createSignal(true);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible={visible()} refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    const failure = new Error('surface became unavailable during presentation');
    if (delivery === 'visibility') {
      vi.mocked(coordinator.setVisible).mockImplementation(() => { throw failure; });
      expect(() => setVisible(false)).not.toThrow();
    } else {
      contextUpdates.mockImplementation(() => { throw failure; });
      document.documentElement.classList.add('dark');
    }
    await flushAsync();
    expect(mount.querySelector('[data-plugin-surface-error]')?.textContent).toContain(failure.message);
    expect(coordinator.fail).toHaveBeenCalledOnce();
    expect(refreshInventory).toHaveBeenCalledOnce();
    expect(coordinator.open).toHaveBeenCalledOnce();
  });

  const progress = {
    phase: 'opening' as const, stage: 'initializing' as const,
    elapsedMs: 900, stageElapsedMs: 400, pendingMilestones: ['app_ready'],
  } satisfies PluginSurfaceOpeningProgress;

  it('keeps one loading presentation before and through SDK progress without replacing a ready surface', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    let resolveOpen!: (value: PluginSurfaceHost) => void;
    vi.mocked(coordinator.open).mockImplementation(() => new Promise((resolve) => { resolveOpen = resolve; }));
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible onRetirementError={vi.fn()} />, mount);
    const options = vi.mocked(coordinator.open).mock.calls[0]![2]!;
    const opening = mount.querySelector('[data-plugin-surface-opening]');
    expect(opening).not.toBeNull();
    const loadingText = opening?.textContent;
    options.onOpeningProgress?.(progress);
    expect(mount.querySelector('[data-plugin-surface-opening]')).toBe(opening);
    expect(opening?.textContent).toBe(loadingText);
    const committing = { ...progress, stage: 'connecting' as const, pendingMilestones: ['entry_ready'] } satisfies PluginSurfaceOpeningProgress;
    options.onOpeningProgress?.(committing);
    expect(mount.querySelector('[data-plugin-surface-opening]')).toBe(opening);
    expect(opening?.textContent).toBe(loadingText);
    resolveOpen(host);
    await flushAsync();
    options.onOpeningProgress?.(progress);
    expect(mount.querySelector('[data-plugin-surface-opening]')).toBeNull();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(mount.querySelector('[data-plugin-surface-host]')?.getAttribute('aria-busy')).toBe('false');
  });

  it('copies bounded timeout diagnostics and preserves the first failure through cleanup and retry', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    const error = Object.assign(new Error('Plugin surface opening timed out'), {
      errorCode: 'PLUGIN_BRIDGE_TIMEOUT', details: { ...progress, token: 'must-not-copy', nonce: 'must-not-copy' },
    });
    vi.mocked(coordinator.open).mockRejectedValueOnce(error).mockResolvedValueOnce(createHost());
    const cleanupError = new Error('unknown close outcome');
    vi.mocked(coordinator.release).mockRejectedValueOnce(cleanupError);
    const onRetirementError = vi.fn();
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as unknown as Clipboard);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible onRetirementError={onRetirementError} />, mount);
    await flushAsync();
    expect(mount.textContent).toContain('This plugin took too long to open');
    (mount.querySelector('[data-plugin-surface-copy-diagnostics]') as HTMLButtonElement).click();
    await flushAsync();
    const copied = JSON.parse(writeText.mock.calls[0]![0]);
    expect(copied).toEqual({ error_code: 'PLUGIN_BRIDGE_TIMEOUT', opening: {
      stage: 'initializing', elapsedMs: 900, stageElapsedMs: 400, pendingMilestones: ['app_ready'],
    } });
    expect(mount.textContent).toContain('Copied');
    writeText.mockRejectedValueOnce(new Error('clipboard unavailable'));
    (mount.querySelector('[data-plugin-surface-copy-diagnostics]') as HTMLButtonElement).click();
    await flushAsync();
    expect(mount.textContent).toContain('You can select the diagnostic text above');
    (mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement).click();
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(onRetirementError).toHaveBeenCalledWith(cleanupError);
    expect(mount.textContent).toContain('Retry will finish cleanup first');
    expect(mount.querySelector('[data-plugin-surface-diagnostics]')?.textContent).toBe(writeText.mock.calls[0]![0]);
    let resolveRelease!: () => void;
    vi.mocked(coordinator.release).mockImplementationOnce(() => new Promise((resolve) => { resolveRelease = resolve; }));
    const retry = mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement;
    retry.click();
    retry.click();
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(retry.disabled).toBe(true);
    resolveRelease();
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledTimes(2);
    expect(vi.mocked(coordinator.open).mock.calls[1]![0]).not.toBe(vi.mocked(coordinator.open).mock.calls[0]![0]);
    expect(mount.querySelector('[data-plugin-surface-error]')).toBeNull();
  });

  it('opens through the shared placement coordinator without exposing internal readiness loading', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    let resolveOpen!: (value: PluginSurfaceHost) => void;
    const coordinator = createCoordinator(host);
    vi.mocked(coordinator.open).mockImplementation(() => new Promise((resolve) => {
      resolveOpen = resolve;
    }));
    const confirmationQueue = createConfirmationQueue();

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={confirmationQueue}
        target={target}
        visible
        onRetirementError={vi.fn()}
      />
    ), mount);

    expect(mount.querySelector('[role="status"] .sr-only')?.textContent).toContain('Opening plugin surface');
    expect(mount.querySelector('[data-plugin-surface-opening]')).not.toBeNull();
    expect(mount.querySelector('[data-plugin-surface-stage]')?.className).toContain('opacity-100');
    expect(coordinator.open).toHaveBeenCalledWith(
      expect.anything(),
      {
        plugin_instance_id: target.pluginInstanceID,
        surface_id: target.surfaceID,
        expected_management_revision: target.expectedManagementRevision,
      },
      expect.objectContaining({
        confirm: expect.any(Function),
        onError: expect.any(Function),
        surfaceContext: expect.objectContaining({
          schema_version: 'redevplugin.surface_context.v1',
          revision: 1,
          appearance: expect.objectContaining({ color_scheme: 'light' }),
          locale: { language_tag: 'en-US', direction: 'ltr' },
        }),
      }),
    );
    expect(confirmationQueue.createHandler).toHaveBeenCalledWith(expect.objectContaining({
      pluginID: target.pluginID,
      pluginInstanceID: target.pluginInstanceID,
      surfaceID: target.surfaceID,
      canConfirm: expect.any(Function),
    }));

    resolveOpen(host);
    await flushAsync();

    expect(mount.textContent).not.toContain('Opening plugin surface');
    expect(host.element.title).toBe(`${target.pluginID} - ${target.surfaceID} plugin content`);
    expect(host.element.dataset.pluginSurfaceIframe).toBe('');
    expect(mount.querySelector('[data-plugin-surface-stage]')?.className).toContain('[&>iframe]:h-full');
    expect(host.sendLifecycle).toHaveBeenCalledWith({ type: 'visible' });
    expect(mount.querySelector('[data-plugin-surface-host]')?.getAttribute('data-surface-instance-id')).toBe('surface_instance_1');
  });

  it('updates theme context in the existing iframe with monotonically increasing revisions', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={createConfirmationQueue()}
        target={target}
        visible
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();

    document.documentElement.classList.add('dark');
    await flushAsync();

    expect(contextUpdates).toHaveBeenCalledWith(expect.objectContaining({
      revision: 2,
      appearance: expect.objectContaining({ color_scheme: 'dark' }),
    }));
    expect(coordinator.open).toHaveBeenCalledOnce();

    document.documentElement.dataset.floeShellTheme = 'classic-dark';
    await flushAsync();
    expect(contextUpdates).toHaveBeenCalledTimes(1);
  });

  it('defers initial hidden work and follows placement visibility after first opening', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const confirmationQueue = createConfirmationQueue();
    const [visible, setVisible] = createSignal(false);

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={confirmationQueue}
        target={target}
        visible={visible()}
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();

    expect(coordinator.open).not.toHaveBeenCalled();
    expect(coordinator.setVisible).not.toHaveBeenCalled();
    setVisible(true);
    await flushAsync();
    expect(coordinator.setVisible).toHaveBeenLastCalledWith(expect.anything(), true);
  });

  it('keeps both Activity surface hosts mounted while visibility alternates', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const hosts = [createHost(), { ...createHost(), surfaceInstanceId: 'surface_instance_2' }];
    const coordinators = hosts.map((host) => {
      const coordinator = createCoordinator(host);
      vi.mocked(coordinator.open).mockImplementation(async (slot) => {
        slot.element.append(host.element);
        return host;
      });
      return coordinator;
    });
    const confirmationQueue = createConfirmationQueue();
    const [active, setActive] = createSignal(0);

    dispose = render(() => (
      <>{hosts.map((_host, index) => (
        <PluginSurfaceBody
          coordinator={coordinators[index]!}
          confirmationQueue={confirmationQueue}
          target={{ ...target, pluginInstanceID: `plugin_instance_${index}` }}
          visible={active() === index}
          onRetirementError={vi.fn()}
        />
      ))}</>
    ), mount);
    await flushAsync();

    for (let cycle = 0; cycle < 20; cycle += 1) {
      for (const selected of [1, 0]) {
        setActive(selected);
        await flushAsync();
        hosts.forEach((host, index) => {
          expect(host.element.isConnected).toBe(true);
          expect(host.sendLifecycle).toHaveBeenLastCalledWith({ type: index === selected ? 'visible' : 'hidden' });
        });
      }
    }

    coordinators.forEach((coordinator) => {
      expect(coordinator.open).toHaveBeenCalledOnce();
      expect(coordinator.release).not.toHaveBeenCalled();
      expect(coordinator.fail).not.toHaveBeenCalled();
    });
    hosts.forEach((host) => {
      expect(host.close).not.toHaveBeenCalled();
      expect(host.dispose).not.toHaveBeenCalled();
    });
  });

  it('updates the existing iframe title when display metadata changes', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const confirmationQueue = createConfirmationQueue();
    const [currentTarget, setCurrentTarget] = createSignal<PluginSurfaceLaunchTarget>({
      ...target,
      displayName: 'Metrics',
    });

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={confirmationQueue}
        target={currentTarget()}
        visible
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();
    const iframe = host.element;
    expect(iframe.title).toBe('Metrics - metrics.dashboard plugin content');

    setCurrentTarget((current) => ({ ...current, displayName: 'Metrics renamed' }));
    await flushAsync();

    expect(host.element).toBe(iframe);
    expect(iframe.title).toBe('Metrics renamed - metrics.dashboard plugin content');
    expect(coordinator.open).toHaveBeenCalledOnce();
  });

  it('registers retirement while the SDK slot is still opening', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.open).mockImplementation(() => new Promise(() => undefined));
    const closeRegistration: { current: (() => Promise<boolean>) | null } = { current: null };

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={createConfirmationQueue()}
        target={target}
        visible
        registerClose={(close) => { closeRegistration.current = close; }}
        onRetirementError={vi.fn()}
      />
    ), mount);
    await Promise.resolve();

    expect(closeRegistration.current).not.toBeNull();
    await expect(closeRegistration.current?.()).resolves.toBe(true);
    expect(coordinator.release).toHaveBeenCalledOnce();
  });

  it('registers a close handler that waits for slot retirement before approving removal', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const confirmationQueue = createConfirmationQueue();
    const closeRegistration: { current: (() => Promise<boolean>) | null } = { current: null };
    let resolveRelease!: () => void;
    vi.mocked(coordinator.release).mockImplementation(() => new Promise<void>((resolve) => {
      resolveRelease = resolve;
    }));

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={confirmationQueue}
        target={target}
        visible
        registerClose={(close) => { closeRegistration.current = close; }}
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();

    const closing = closeRegistration.current?.();
    await Promise.resolve();
    expect(mount.textContent).not.toContain('Opening plugin surface');
    expect(mount.textContent).toContain('Closing plugin surface');
    expect(confirmationQueue.cancelOwner).toHaveBeenCalledTimes(1);
    expect(coordinator.release).toHaveBeenCalledTimes(1);

    resolveRelease();
    await expect(closing).resolves.toBe(true);
  });

  it('retains the ready surface when the application declines closure and allows a later attempt', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    vi.mocked(host.requestClose).mockResolvedValueOnce(undefined);
    const coordinator = createCoordinator(host);
    const closeRegistration: { current: (() => Promise<boolean>) | null } = { current: null };
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible registerClose={(close) => { closeRegistration.current = close; }} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    await expect(closeRegistration.current!()).resolves.toBe(false);
    expect(coordinator.release).not.toHaveBeenCalled();
    expect(mount.querySelector('[data-plugin-surface-host]')?.getAttribute('aria-busy')).toBe('false');
    await expect(closeRegistration.current!()).resolves.toBe(true);
    expect(host.requestClose).toHaveBeenCalledTimes(2);
    expect(coordinator.release).toHaveBeenCalledOnce();
  });

  it('does not update pointer lock permission after the surface has closed', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const [enabled, setEnabled] = createSignal(true);
    const closeRegistration: { current: (() => Promise<boolean>) | null } = { current: null };
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible pointerLockEnabled={enabled()} registerClose={(close) => { closeRegistration.current = close; }}
      onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    await expect(closeRegistration.current!()).resolves.toBe(true);
    vi.mocked(host.setPointerLockEnabled).mockClear();
    setEnabled(false);
    await flushAsync();
    setEnabled(true);
    await flushAsync();
    expect(host.setPointerLockEnabled).not.toHaveBeenCalled();
  });

  it('keeps the placement open and exposes the retirement error when close fails', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.release).mockRejectedValue(new Error('server revoke failed'));
    const closeRegistration: { current: (() => Promise<boolean>) | null } = { current: null };

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={createConfirmationQueue()}
        target={target}
        visible
        registerClose={(close) => { closeRegistration.current = close; }}
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();

    await expect(closeRegistration.current?.()).resolves.toBe(false);
    expect(mount.querySelector('[role="alert"]')?.textContent).toContain('server revoke failed');
  });

  it.each(['unsaved', 'unresponsive'] as const)('confirms %s closure through the host dialog', async (reason) => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    const confirm = vi.mocked(coordinator.open).mock.calls[0]![2]!.confirmClose!;
    const decision = confirm({ reason, signal: new AbortController().signal });
    await flushAsync();
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain(reason === 'unsaved' ? 'Discard unsaved changes?' : 'Close the unresponsive plugin?');
    const label = reason === 'unsaved' ? 'Discard changes' : 'Close anyway';
    const button = [...dialog.querySelectorAll('button')].find((element) => element.textContent?.trim() === label)!;
    button.click();
    await expect(decision).resolves.toBe(true);
    expect(coordinator.release).not.toHaveBeenCalled();
  });

  it('cancels close confirmation on SDK invalidation and unmount', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    const confirm = vi.mocked(coordinator.open).mock.calls[0]![2]!.confirmClose!;
    const controller = new AbortController();
    const first = confirm({ reason: 'unsaved', signal: controller.signal });
    controller.abort();
    await expect(first).resolves.toBe(false);
    const second = confirm({ reason: 'unresponsive', signal: new AbortController().signal });
    dispose();
    dispose = undefined;
    await expect(second).resolves.toBe(false);
    expect(coordinator.release).toHaveBeenCalledOnce();
  });

  it('cancels pending confirmations and releases the owned slot on unmount', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const confirmationQueue = createConfirmationQueue();
    const retirementError = new Error('surface retirement failed');
    const onRetirementError = vi.fn();
    vi.mocked(coordinator.release).mockRejectedValue(retirementError);

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={confirmationQueue}
        target={target}
        visible
        onRetirementError={onRetirementError}
      />
    ), mount);
    await flushAsync();

    dispose();
    dispose = undefined;
    await flushAsync();

    expect(coordinator.setVisible).not.toHaveBeenCalledWith(expect.anything(), false);
    expect(confirmationQueue.cancelOwner).toHaveBeenCalledTimes(1);
    expect(coordinator.release).toHaveBeenCalledTimes(1);
    expect(onRetirementError).toHaveBeenCalledWith(retirementError);
  });

  it('joins concurrent close requests onto one slot retirement', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    let resolveRelease!: () => void;
    vi.mocked(coordinator.release).mockImplementation(() => new Promise<void>((resolve) => {
      resolveRelease = resolve;
    }));
    const closeRegistration: { current: (() => Promise<boolean>) | null } = { current: null };

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={createConfirmationQueue()}
        target={target}
        visible
        registerClose={(close) => { closeRegistration.current = close; }}
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();

    const first = closeRegistration.current!();
    const second = closeRegistration.current!();
    await Promise.resolve();
    expect(host.requestClose).toHaveBeenCalledOnce();
    expect(coordinator.release).toHaveBeenCalledTimes(1);
    resolveRelease();
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
  });

  it('serializes terminal SDK errors through coordinator retirement', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const host = createHost();
    const coordinator = createCoordinator(host);
    const confirmationQueue = createConfirmationQueue();

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={confirmationQueue}
        target={target}
        visible
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();

    const options = vi.mocked(coordinator.open).mock.calls[0]?.[2];
    const terminalError = Object.assign(new Error('surface terminated'), { errorCode: 'PLUGIN_BRIDGE_DISPOSED' });
    options?.onError?.(terminalError as PluginBridgeError);
    await flushAsync();

    expect(coordinator.fail).toHaveBeenCalledWith(expect.anything(), terminalError);
    expect(mount.querySelector('[data-plugin-surface-error]')?.textContent).toContain('surface terminated');
  });

  it('replaces an invalid ready preview lease once and waits for the current inventory', async () => {
    const mount = document.createElement('div'); document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    const refreshInventory = vi.fn(async () => true);
    dispose = render(() => <PluginSurfaceBody recoverInvalidLease coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    const error = Object.assign(new Error('invalid lease'), { errorCode: 'PLUGIN_GATEWAY_TOKEN_INVALID' }) as PluginBridgeError;
    vi.mocked(coordinator.open).mock.calls[0]?.[2]?.onError?.(error);
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledTimes(2);
    expect(refreshInventory).toHaveBeenCalledOnce();
    vi.mocked(coordinator.open).mock.calls[1]?.[2]?.onError?.(error);
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledTimes(2);
    expect(mount.querySelector('[data-plugin-surface-error]')).not.toBeNull();
  });

  it('keeps the first opening error visible when cleanup and open settlement also fail', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    let rejectOpen!: (error: Error) => void;
    vi.mocked(coordinator.open).mockImplementation(() => new Promise((_resolve, reject) => {
      rejectOpen = reject;
    }));
    const cleanupFailure = new Error('local cleanup failed');
    vi.mocked(coordinator.fail).mockRejectedValue(cleanupFailure);
    const onRetirementError = vi.fn();

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={createConfirmationQueue()}
        target={target}
        visible
        onRetirementError={onRetirementError}
      />
    ), mount);
    await Promise.resolve();

    const options = vi.mocked(coordinator.open).mock.calls[0]?.[2];
    const firstFailure = Object.assign(new Error('invalid input maxlength'), { errorCode: 'PLUGIN_BRIDGE_PROTOCOL' });
    options?.onError?.(firstFailure as PluginBridgeError);
    rejectOpen(new Error('Plugin surface host was disposed'));
    await flushAsync();

    expect(coordinator.fail).toHaveBeenCalledOnce();
    expect(onRetirementError).toHaveBeenCalledWith(cleanupFailure);
    expect(mount.querySelector('[data-plugin-surface-error]')?.textContent).toContain('invalid input maxlength');
    expect(mount.querySelector('[data-plugin-surface-error]')?.textContent).not.toContain('disposed');
    expect(mount.querySelector('[data-plugin-surface-error]')?.textContent).not.toContain('local cleanup failed');
  });

  it('releases a failed slot before retrying with a fresh slot', async () => {
    const mount = document.createElement('div');
    document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.open)
      .mockRejectedValueOnce(new Error('surface failed to open'))
      .mockResolvedValueOnce(createHost());

    dispose = render(() => (
      <PluginSurfaceBody
        coordinator={coordinator}
        confirmationQueue={createConfirmationQueue()}
        target={target}
        visible
        onRetirementError={vi.fn()}
      />
    ), mount);
    await flushAsync();

    const firstSlot = vi.mocked(coordinator.open).mock.calls[0]?.[0];
    expect(mount.querySelector('[data-plugin-surface-error]')?.textContent).toContain('surface failed to open');
    (mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement).click();
    await flushAsync();

    const secondSlot = vi.mocked(coordinator.open).mock.calls[1]?.[0];
    expect(coordinator.release).toHaveBeenCalledWith(firstSlot);
    expect(secondSlot).not.toBe(firstSlot);
    expect(coordinator.open).toHaveBeenCalledTimes(2);
    expect(mount.querySelector('[data-plugin-surface-error]')).toBeNull();
  });

  it('refreshes inventory once for repeated terminal errors without reopening', async () => {
    const mount = document.createElement('div'); document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    let rejectOpen!: (error: Error) => void;
    vi.mocked(coordinator.open).mockImplementation(() => new Promise((_resolve, reject) => { rejectOpen = reject; }));
    const refreshInventory = vi.fn(async () => true);
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    const onError = vi.mocked(coordinator.open).mock.calls[0]![2]!.onError!;
    const failure = Object.assign(new Error('revoked'), { errorCode: 'PLUGIN_BRIDGE_DISPOSED' }) as PluginBridgeError;
    onError(failure); onError(failure); rejectOpen(failure);
    await flushAsync();
    expect(refreshInventory).toHaveBeenCalledOnce();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(coordinator.fail).toHaveBeenCalledOnce();
  });

  it('waits for authoritative inventory after retirement before opening a fresh slot', async () => {
    const mount = document.createElement('div'); document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.open).mockRejectedValueOnce(new Error('revoked'));
    let finishRefresh!: (value: boolean) => void;
    const refreshInventory = vi.fn(async () => true).mockImplementationOnce(async () => true)
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishRefresh = resolve; }));
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    (mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement).click();
    await flushAsync();
    expect(coordinator.release).toHaveBeenCalledOnce();
    expect(refreshInventory).toHaveBeenCalledTimes(2);
    expect(coordinator.open).toHaveBeenCalledOnce();
    finishRefresh(true); await flushAsync();
    expect(coordinator.open).toHaveBeenCalledTimes(2);
  });

  it.each(['unavailable', 'rejected'] as const)('does not reuse a stale revision when inventory is %s', async (outcome) => {
    const mount = document.createElement('div'); document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.open).mockRejectedValueOnce(new Error('revoked'));
    const refreshInventory = vi.fn(async () => true).mockResolvedValueOnce(true);
    if (outcome === 'unavailable') refreshInventory.mockResolvedValueOnce(false);
    else refreshInventory.mockRejectedValueOnce(new Error('inventory unavailable'));
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    (mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement).click();
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledOnce();
    expect(mount.querySelector('[data-plugin-surface-error]')?.textContent).toContain('revoked');
  });

  it('lets the container alone replace a lease after refreshed revision changes', async () => {
    const mount = document.createElement('div'); document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.open).mockRejectedValueOnce(new Error('revoked'));
    const nextTarget = { ...target, expectedManagementRevision: 9 };
    const [resolution, setResolution] = createSignal<PluginSurfaceResolution>({ target, generation: 0, status: 'ready' });
    const refreshInventory = vi.fn(async () => true).mockResolvedValueOnce(true).mockImplementationOnce(async () => {
      setResolution({ target: nextTarget, generation: 0, status: 'ready' }); return true;
    });
    dispose = render(() => <PluginSurfaceContainer coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} resolveSurface={resolution} visible refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    (mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement).click();
    await flushAsync();
    expect(coordinator.open).toHaveBeenCalledTimes(2);
    expect(vi.mocked(coordinator.open).mock.calls[1]![1].expected_management_revision).toBe(9);
  });

  it('discards an inventory result after the owning component is retired', async () => {
    const mount = document.createElement('div'); document.body.append(mount);
    const coordinator = createCoordinator(createHost());
    vi.mocked(coordinator.open).mockRejectedValueOnce(new Error('revoked'));
    let finishRefresh!: (value: boolean) => void;
    const refreshInventory = vi.fn(async () => true).mockResolvedValueOnce(true)
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishRefresh = resolve; }));
    dispose = render(() => <PluginSurfaceBody coordinator={coordinator} confirmationQueue={createConfirmationQueue()}
      target={target} visible refreshInventory={refreshInventory} onRetirementError={vi.fn()} />, mount);
    await flushAsync();
    (mount.querySelector('[data-plugin-surface-open-retry]') as HTMLButtonElement).click();
    await flushAsync();
    expect(refreshInventory).toHaveBeenCalledTimes(2);
    dispose!(); dispose = undefined;
    finishRefresh(true); await flushAsync();
    expect(coordinator.open).toHaveBeenCalledOnce();
  });

});
