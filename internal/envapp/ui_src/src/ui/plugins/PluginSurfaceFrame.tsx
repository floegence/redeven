import { StableText, Button } from '@floegence/floe-webapp-core/ui';
import { writeTextToClipboard } from '../utils/clipboard';
import {
  PluginSurfaceSlot,
  type PluginSurfaceHost,
  type PluginSurfaceContextMenuEvent,
  type PluginSurfaceSelectionEvent,
} from '@floegence/redevplugin-ui';
import { cn } from '@floegence/floe-webapp-core';
import { AlertTriangle, Copy, Loader2, Refresh } from '@floegence/floe-webapp-core/icons';
import { Show, createEffect, createSignal, onCleanup, onMount, untrack, useContext, type JSX } from 'solid-js';

import { useI18n } from '../i18n';
import { EnvContext } from '../pages/EnvContext';
import { ConfirmDialog } from '../primitives/EnvAppModal';
import type { PluginConfirmationOwner, PluginConfirmationQueue } from './PluginConfirmationQueue';
import type { PluginSurfacePlacementCoordinator } from './pluginPlatform';
import { createRedevenPluginSurfaceContext, pluginSurfaceContextFingerprint } from './pluginSurfaceContext';
import type { PluginSurfaceLaunchTarget } from './pluginTypes';
import { PLUGIN_MOBILE_TOUCH_TARGET_CLASS } from './pluginPresentation';
import { surfaceOpeningFeedback, surfaceFailureDiagnostic, type SurfaceOpeningFeedback } from './pluginSurfaceOpeningFeedback';

export type PluginSurfaceBodyProps = {
  coordinator: PluginSurfacePlacementCoordinator;
  confirmationQueue: PluginConfirmationQueue;
  target: PluginSurfaceLaunchTarget;
  visible: boolean;
  pointerLockEnabled?: boolean;
  refreshInventory?: () => Promise<boolean>;
  recoverInvalidLease?: boolean;
  registerClose?: (close: (() => Promise<boolean>) | null) => void;
  onActivate?: () => void;
  onContextMenu?: (event: PluginSurfaceContextMenuEvent) => void;
  onSelection?: (event: PluginSurfaceSelectionEvent) => void;
  selectionEnabled?: boolean;
  onRetirementError: (error: unknown) => void;
};

type SurfaceLoadState = 'deferred' | 'opening' | 'ready' | 'closing' | 'error';

export function PluginSurfaceBody(props: PluginSurfaceBodyProps): JSX.Element {
  const i18n = useI18n();
  const env = useContext(EnvContext);
  let stage!: HTMLDivElement;
  let slot: PluginSurfaceSlot | undefined;
  let mounted = true;
  let closePromise: Promise<boolean> | undefined;
  let firstTerminalError: Error | undefined;
  let attemptedLeaseRecovery = false;
  let themeObserver: MutationObserver | undefined;
  let surfaceContextRevision = 1;
  let currentSurfaceContext = createRedevenPluginSurfaceContext(surfaceContextRevision, i18n.locale());
  let currentSurfaceContextFingerprint = pluginSurfaceContextFingerprint(currentSurfaceContext);
  const [pointerLockHint, setPointerLockHint] = createSignal(false);
  let pointerLockHintTimer: ReturnType<typeof setTimeout> | undefined;
  const showPointerLockHint = (locked: boolean) => {
    clearTimeout(pointerLockHintTimer);
    setPointerLockHint(mounted && locked);
    if (locked) pointerLockHintTimer = setTimeout(() => setPointerLockHint(false), 3000);
  };
  const [mountReady, setMountReady] = createSignal(false);
  const [host, setHost] = createSignal<PluginSurfaceHost>();
  const [pageVisible, setPageVisible] = createSignal(!document.hidden);
  const [loadState, setLoadState] = createSignal<SurfaceLoadState>('deferred');
  const [errorMessage, setErrorMessage] = createSignal('');
  const [retrying, setRetrying] = createSignal(false);
  const [openingFailure, setOpeningFailure] = createSignal<SurfaceOpeningFeedback>();
  const [errorCode, setErrorCode] = createSignal('');
  const [copyState, setCopyState] = createSignal<'idle' | 'copied' | 'failed'>('idle');
  const [cleanupPending, setCleanupPending] = createSignal(false);
  const [closeReason, setCloseReason] = createSignal<'unsaved' | 'unresponsive'>();
  let settleCloseConfirmation: ((accepted: boolean) => void) | undefined;
  const confirmClose = (request: { reason: 'unsaved' | 'unresponsive'; signal: AbortSignal }): Promise<boolean> => {
    settleCloseConfirmation?.(false);
    if (!mounted || request.signal.aborted || !props.visible || !pageVisible()) return Promise.resolve(false);
    return new Promise((resolve) => {
      const cancel = () => finish(false);
      const finish = (accepted: boolean) => {
        request.signal.removeEventListener('abort', cancel);
        if (settleCloseConfirmation === finish) {
          settleCloseConfirmation = undefined;
          setCloseReason(undefined);
        }
        resolve(accepted);
      };
      settleCloseConfirmation = finish;
      setCloseReason(request.reason);
      request.signal.addEventListener('abort', cancel, { once: true });
    });
  };
  const diagnostic = () => surfaceFailureDiagnostic(errorCode(), openingFailure());
  const confirmationOwner: PluginConfirmationOwner = {
    pluginID: props.target.pluginID,
    displayName: props.target.displayName,
    pluginInstanceID: props.target.pluginInstanceID,
    surfaceID: props.target.surfaceID,
    canConfirm: () => mounted && (loadState() === 'opening' || loadState() === 'ready')
      && !firstTerminalError && props.visible && pageVisible(),
  };

  const recordTerminalError = (ownedSlot: PluginSurfaceSlot, error: unknown): Readonly<{
    error: Error;
    first: boolean;
  }> | undefined => {
    if (!mounted || slot !== ownedSlot) return undefined;
    const first = firstTerminalError === undefined;
    firstTerminalError ??= error instanceof Error
      ? error
      : new Error(i18n.t('uiCopy.plugin.surfaceFailed'));
    const code = 'errorCode' in firstTerminalError && typeof firstTerminalError.errorCode === 'string'
      ? firstTerminalError.errorCode
      : '';
    setErrorCode(code);
    setOpeningFailure(surfaceOpeningFeedback('details' in firstTerminalError ? firstTerminalError.details : undefined));
    setLoadState('error');
    settleCloseConfirmation?.(false);
    setErrorMessage(firstTerminalError.message || code || i18n.t('uiCopy.plugin.surfaceFailed'));
    if (first && !(props.recoverInvalidLease && code === 'PLUGIN_GATEWAY_TOKEN_INVALID')) void Promise.resolve().then(() => {
      if (mounted && slot === ownedSlot) return props.refreshInventory?.();
    }).catch(() => undefined);
    return { error: firstTerminalError, first };
  };

  const failSurface = (ownedSlot: PluginSurfaceSlot, error: unknown) => {
    const wasReady = loadState() === 'ready';
    const terminal = recordTerminalError(ownedSlot, error);
    if (!terminal?.first) return;
    const recover = wasReady && props.visible && pageVisible() && props.recoverInvalidLease && !attemptedLeaseRecovery && errorCode() === 'PLUGIN_GATEWAY_TOKEN_INVALID';
    if (recover) attemptedLeaseRecovery = true;
    void props.coordinator.fail(ownedSlot, terminal.error).then(() => {
      if (recover && mounted && slot === ownedSlot && props.visible && pageVisible()) return retrySurface();
    }).catch(props.onRetirementError);
  };

  const publishContext = () => {
    const ownedSlot = slot;
    if (!ownedSlot || firstTerminalError) return;
    try { ownedSlot.updateContext(currentSurfaceContext); }
    catch (error) { failSurface(ownedSlot, error); }
  };

  const openFreshSurface = () => {
    setLoadState('opening');
    setErrorMessage('');
    setErrorCode('');
    setOpeningFailure(undefined);
    setCopyState('idle');
    setCleanupPending(false);
    setHost(undefined);
    firstTerminalError = undefined;
    const ownedSlot = PluginSurfaceSlot.create({ stage });
    slot = ownedSlot;
    props.coordinator.setVisible(ownedSlot, props.visible && pageVisible());
    void props.coordinator.open(ownedSlot, {
      plugin_instance_id: props.target.pluginInstanceID,
      surface_id: props.target.surfaceID,
      expected_management_revision: props.target.expectedManagementRevision,
    }, {
      confirm: props.confirmationQueue.createHandler(confirmationOwner),
      confirmClose,
      onInteraction: event => {
        if (event.kind !== 'activation' && event.kind !== 'focus' && event.kind !== 'action') return;
        if (!mounted || slot !== ownedSlot || loadState() !== 'ready' || !props.visible || !pageVisible()
          || !stage.isConnected || stage.closest('[inert], [hidden], [aria-hidden="true"]')) return;
        env?.activatePluginSurface?.(stage);
        props.onActivate?.();
      },
      pointerLockEnabled: props.pointerLockEnabled !== false && props.visible && pageVisible(),
      onPointerLockChange: locked => { if (mounted && slot === ownedSlot) showPointerLockHint(locked); },
      onContextMenu: props.onContextMenu,
      onSelection: props.onSelection,
      onCleanupError: props.onRetirementError,
      surfaceContext: currentSurfaceContext,
      onError(error) {
        failSurface(ownedSlot, error);
      },
    }).then((openedHost) => {
      if (!mounted || slot !== ownedSlot || firstTerminalError) return;
      openedHost.element.dataset.pluginSurfaceIframe = '';
      setHost(openedHost);
      setLoadState('ready');
    }).catch((error: unknown) => {
      recordTerminalError(ownedSlot, error);
    });
  };

  onMount(() => {
    const handleVisibilityChange = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const refreshSurfaceContext = () => {
      const candidate = createRedevenPluginSurfaceContext(surfaceContextRevision + 1, i18n.locale());
      const fingerprint = pluginSurfaceContextFingerprint(candidate);
      if (fingerprint === currentSurfaceContextFingerprint) return;
      surfaceContextRevision += 1;
      currentSurfaceContext = { ...candidate, revision: surfaceContextRevision };
      currentSurfaceContextFingerprint = fingerprint;
      publishContext();
    };
    if (typeof MutationObserver === 'function') {
      themeObserver = new MutationObserver(refreshSurfaceContext);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'dir', 'lang', 'style', 'data-theme', 'data-floe-shell-theme', 'data-floe-theme-features'],
      });
    }
    setMountReady(true);

    onCleanup(() => {
      mounted = false;
      clearTimeout(pointerLockHintTimer);
      settleCloseConfirmation?.(false);
      props.registerClose?.(null);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      themeObserver?.disconnect();
      props.confirmationQueue.cancelOwner(confirmationOwner);
      const ownedSlot = slot;
      if (ownedSlot) void props.coordinator.release(ownedSlot).catch(props.onRetirementError);
    });
  });

  // Restored hidden placements have no application authority until first use.
  // Once opening starts, visibility only changes presentation; drafts and
  // pending operations keep their existing independent slot.
  createEffect(() => {
    if (mountReady() && loadState() === 'deferred' && props.visible && pageVisible()) {
      untrack(openFreshSurface);
    }
  });

  createEffect(() => {
    const languageTag = i18n.locale();
    const candidate = createRedevenPluginSurfaceContext(surfaceContextRevision + 1, languageTag);
    const fingerprint = pluginSurfaceContextFingerprint(candidate);
    if (fingerprint === currentSurfaceContextFingerprint) return;
    surfaceContextRevision += 1;
    currentSurfaceContext = { ...candidate, revision: surfaceContextRevision };
    currentSurfaceContextFingerprint = fingerprint;
    publishContext();
  });

  createEffect(() => {
    const visible = props.visible && pageVisible();
    const ownedSlot = slot;
    if (ownedSlot && !firstTerminalError) {
      try { props.coordinator.setVisible(ownedSlot, visible); }
      catch (error) { failSurface(ownedSlot, error); }
    }
    if (!visible) {
      props.confirmationQueue.cancelOwner(confirmationOwner);
      settleCloseConfirmation?.(false);
    }
  });

  createEffect(() => {
    const openedHost = host();
    if (!openedHost) return;
    openedHost.element.title = i18n.t('uiCopy.plugin.surfaceIframeTitle', {
      plugin: props.target.displayName ?? props.target.pluginID,
      surface: props.target.surfaceID,
    });
  });

  createEffect(() => {
    const openedHost = host();
    const ready = loadState() === 'ready';
    const enabled = ready && props.pointerLockEnabled !== false && props.visible && pageVisible();
    if (openedHost && ready && !firstTerminalError) openedHost.setPointerLockEnabled(enabled);
    if (!enabled) showPointerLockHint(false);
  });

  createEffect(() => {
    const openedHost = host(), ready = loadState() === 'ready';
    const enabled = props.selectionEnabled === true && props.visible && pageVisible();
    if (openedHost && ready && !firstTerminalError && props.onSelection) openedHost.setSelectionEnabled(enabled);
  });

  const closeSurface = async () => {
    if (!slot) {
      setLoadState('closing');
      return true;
    }
    if (closePromise) return closePromise;
    const ownedSlot = slot;
    const openedHost = host();
    closePromise = (async () => {
      setLoadState('closing');
      setErrorMessage('');
      props.confirmationQueue.cancelOwner(confirmationOwner);
      try {
        const requestedClose = openedHost && !firstTerminalError;
        if (requestedClose && !await openedHost.requestClose()) {
          if (mounted && slot === ownedSlot && !firstTerminalError) setLoadState('ready');
          closePromise = undefined;
          return false;
        }
        if (!mounted || slot !== ownedSlot) return false;
        await props.coordinator.release(ownedSlot, { alreadyClosed: Boolean(requestedClose) });
        return true;
      } catch (error) {
        if (mounted && slot === ownedSlot) {
          setLoadState('error');
          setErrorMessage(error instanceof Error ? error.message : i18n.t('uiCopy.plugin.surfaceFailed'));
        }
        closePromise = undefined;
        return false;
      }
    })();
    return closePromise;
  };

  const retrySurface = async () => {
    const failedSlot = slot;
    if (!failedSlot || retrying() || loadState() !== 'error') return;
    setRetrying(true);
    props.confirmationQueue.cancelOwner(confirmationOwner);
    try {
      await props.coordinator.release(failedSlot);
      if (!mounted || slot !== failedSlot) return;
    } catch (error) {
      if (mounted && slot === failedSlot) {
        setCleanupPending(true);
        props.onRetirementError(error);
        setRetrying(false);
      }
      return;
    }
    try {
      setCleanupPending(false);
      const refreshed = props.refreshInventory ? await props.refreshInventory() : true;
      // A changed revision is owned by the container's keyed lease. Its old
      // retry must not create a second slot after the replacement mounts.
      if (!refreshed || !mounted || slot !== failedSlot) return;
      slot = undefined;
      openFreshSurface();
    } catch {
      // The shared inventory presents the read failure. Keep this surface's
      // first error and never reopen from its stale target.
    } finally {
      if (mounted) setRetrying(false);
    }
  };

  const copyDiagnostic = async () => {
    const ownedSlot = slot;
    try {
      await writeTextToClipboard(diagnostic());
      if (mounted && slot === ownedSlot) setCopyState('copied');
    } catch {
      if (mounted && slot === ownedSlot) setCopyState('failed');
    }
  };

  onMount(() => props.registerClose?.(closeSurface));

  return (
    <section
      data-plugin-surface-host
      aria-busy={loadState() === 'opening' || loadState() === 'closing'}
      data-plugin-id={props.target.pluginID}
      data-plugin-instance-id={props.target.pluginInstanceID}
      data-surface-id={props.target.surfaceID}
      data-surface-instance-id={host()?.surfaceInstanceId}
      class="flex h-full min-h-0 flex-col bg-background text-foreground"
    >
      <div class="relative min-h-0 flex-1 bg-muted/20">
        <Show when={pointerLockHint()}>
          <div role="status" class="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3" data-plugin-pointer-lock-hint>
            <span class="rounded-md bg-background px-3 py-2 text-xs text-foreground shadow-sm">{i18n.t('flowerSurface.chat.media.pointerLocked')}</span>
          </div>
        </Show>
        <Show when={loadState() === 'opening'}>
          <div role="status" aria-live="polite" data-plugin-surface-opening
            class="absolute inset-0 z-10 flex items-center justify-center bg-background text-muted-foreground">
            <Loader2 class="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span class="sr-only">{i18n.t('uiCopy.plugin.openingSurface')}</span>
          </div>
        </Show>
        <Show when={loadState() === 'closing'}>
          <div role="status" aria-live="polite" class="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background px-6 text-center text-[length:var(--floe-type-body)] text-muted-foreground animate-in fade-in duration-150 motion-reduce:animate-none">
            <Loader2 class="h-5 w-5 animate-spin motion-reduce:animate-none" />
            <span>{i18n.t('uiCopy.plugin.closingSurface')}</span>
          </div>
        </Show>
        <Show when={loadState() === 'error'}>
          <div role="alert" class="absolute inset-0 z-10 flex items-center justify-center bg-background p-6 animate-in fade-in duration-150 motion-reduce:animate-none" data-plugin-surface-error>
            <div class="max-w-md text-center animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none">
              <span class="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertTriangle class="h-5 w-5" />
              </span>
              <h2 class="mt-3 text-sm font-semibold">{i18n.t('uiCopy.plugin.surfaceFailed')}</h2>
              <Show when={errorCode() === 'PLUGIN_BRIDGE_TIMEOUT'}>
                <p class="mt-2 text-[length:var(--floe-type-body)] leading-[var(--floe-line-body)] text-muted-foreground">{i18n.t('uiCopy.plugin.surfaceTimedOut')}</p>
              </Show>
              <Show when={cleanupPending()}>
                <p role="status" class="mt-2 text-[length:var(--floe-type-body)] leading-[var(--floe-line-body)] text-muted-foreground">{i18n.t('uiCopy.plugin.surfaceRetryCleanup')}</p>
              </Show>
              <details class="mt-2 break-words text-[length:var(--floe-type-body)] leading-[var(--floe-line-body)] text-muted-foreground">
                <summary class="cursor-pointer">{i18n.t('uiCopy.plugin.technicalDetails')}</summary>
                <p>{errorMessage()}</p>
                <Show when={errorCode() || openingFailure()}>
                  <pre data-plugin-surface-diagnostics class="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-start text-xs select-text">{diagnostic()}</pre>
                  <Button type="button" size="sm" variant="ghost" icon={Copy}
                    class={`${PLUGIN_MOBILE_TOUCH_TARGET_CLASS} mt-2`}
                    data-plugin-surface-copy-diagnostics onClick={() => void copyDiagnostic()}>
                    <StableText reserve={[i18n.t('common.actions.copied'), i18n.t('uiCopy.plugin.copySurfaceDiagnostics')]}>{copyState() === 'copied' ? i18n.t('common.actions.copied') : i18n.t('uiCopy.plugin.copySurfaceDiagnostics')}</StableText>
                  </Button>
                  <Show when={copyState() === 'failed'}>
                    <p role="status">{i18n.t('uiCopy.plugin.copySurfaceDiagnosticsFailed')}</p>
                  </Show>
                </Show>
              </details>
              <Button
                type="button"
                size="sm"
                variant="outline"
                icon={Refresh}
                loading={retrying()}
                disabled={retrying()}
                class={`${PLUGIN_MOBILE_TOUCH_TARGET_CLASS} mt-4`}
                data-plugin-surface-open-retry
                onClick={() => void retrySurface()}
              >
                {i18n.t('common.actions.retry')}
              </Button>
            </div>
          </div>
        </Show>
        <div
          ref={stage}
          inert={loadState() !== 'ready' || !props.visible}
          aria-hidden={loadState() !== 'ready' || !props.visible ? 'true' : undefined}
          data-plugin-surface-stage
          class={cn(
            'h-full min-h-0 w-full bg-background transition-opacity duration-200 ease-out [&>iframe]:block [&>iframe]:h-full [&>iframe]:w-full [&>iframe]:border-0 motion-reduce:transition-none',
            loadState() === 'error' ? 'opacity-0' : 'opacity-100',
          )}
        />
      </div>
      <ConfirmDialog
        open={closeReason() !== undefined}
        onOpenChange={(open) => { if (!open) settleCloseConfirmation?.(false); }}
        title={i18n.t(closeReason() === 'unresponsive' ? 'uiCopy.plugin.closeUnresponsiveTitle' : 'filePreview.discardUnsavedTitle')}
        bodyDescription={i18n.t(closeReason() === 'unresponsive' ? 'uiCopy.plugin.closeUnresponsiveDescription' : 'filePreview.discardUnsavedDescription')}
        confirmText={i18n.t(closeReason() === 'unresponsive' ? 'uiCopy.plugin.closeAnyway' : 'filePreview.discardChanges')}
        cancelText={i18n.t('common.actions.cancel')}
        variant="destructive"
        onConfirm={() => settleCloseConfirmation?.(true)}
      />
    </section>
  );
}

export { PluginSurfaceBody as PluginSurfaceFrame };
