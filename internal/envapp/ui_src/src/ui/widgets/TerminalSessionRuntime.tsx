import { writeTextToClipboard } from '../utils/clipboard';
import { clampTerminalSize } from '@floegence/floeterm-terminal-web/live';
import {
  createUniqueId,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  untrack,
} from 'solid-js';

import {
  HistorySearchController,
  HistoryViewportController,
  WheelRouter,
  bindApplicationPointer,
  HistoryScrollbar,
  presentationAdvances,
  RendererSurface,
  semanticHistoryRowMatches,
  semanticHistorySearchDecorationsForViewport,
  SEMANTIC_CELL_HEIGHT_CSS_PX,
  SEMANTIC_CELL_WIDTH_CSS_PX,
  SEMANTIC_TERMINAL_FONT_FAMILY,
  TerminalInputBridge,
  validatePresentation,
  type SemanticFrame,
  type SemanticHistoryRequest,
  type SemanticHistorySearchMatch,
  type SemanticHistorySearchResult,
  type SemanticHistoryViewport,
  type HistoryViewportState,
  type SemanticPresentation,
  type SemanticTerminalCellMetrics,
  type TerminalKeyInputIntent,
} from '@floegence/floeterm-terminal-web/semantic';
import type { TerminalSessionInfo } from '../protocol/redeven_v1/sdk/terminal';
import type { TerminalNameUpdateEvent } from '../protocol/redeven_v1/sdk/terminal';
import { classifyTerminalAttachLifecycleExit, terminalQueryColors } from '../services/terminalTransport';
import type {
  RedevenTerminalEventSource,
  RedevenTerminalTransport,
} from '../services/terminalTransport';
import type { TerminalShellIntegrationEvent } from '../services/terminalShellIntegration';
import type { TerminalResolvedLinkTarget } from '../services/terminalLinkProvider';
import {
  terminalPalette,
  resolveSemanticTerminalLinkAtPoint,
} from './semanticTerminalViewport';
import type {
  SemanticTerminalAppearance,
  SemanticTerminalCopyResult,
  SemanticTerminalSearchResult,
  SemanticTerminalViewportHandle,
} from './semanticTerminalViewport';
import type { TerminalSharedGeometryPresentation } from './terminalSharedGeometryPresentation';
import { REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchTextSelectionSurface';
import { RedevenLoadingCurtain } from '../primitives/RedevenLoadingCurtain';
import { useI18n } from '../i18n';

type SessionLoadingState = 'initializing' | 'attaching' | 'reconnecting' | 'idle';
type GridSize = Readonly<{ cols: number; rows: number }>;
type EffectiveGeometry = GridSize & Readonly<{
  generation: number;
  presentationSequence: number;
}>;

const RECONNECT_DELAYS_MS = [100, 300, 900] as const;

function emitTerminalDebugTrace(event: Readonly<Record<string, unknown>>): void {
  const target = globalThis as typeof globalThis & {
    __floetermSemanticTrace?: (event: Readonly<Record<string, unknown>>) => void;
  };
  target.__floetermSemanticTrace?.(event);
}

export function shouldPublishTerminalOutputCoverage(
  previousAttachGeneration: number,
  previousCoveredThroughSequence: number,
  nextAttachGeneration: number,
  nextCoveredThroughSequence: number,
): boolean {
  return previousAttachGeneration !== nextAttachGeneration
    || nextCoveredThroughSequence > previousCoveredThroughSequence;
}

function sameGrid(left: GridSize | null, right: GridSize): boolean {
  return left?.cols === right.cols && left.rows === right.rows;
}

function frameLines(frame: SemanticFrame | null): string[] {
  if (!frame) return [];
  return frame.rows.map((row) => row.cells.map((cell) => cell.text).join('').trimEnd());
}

function frameText(frame: SemanticFrame | null): string {
  return frameLines(frame).join('\n').replace(/\n+$/, '');
}

function auxiliaryTerminalErrorDetail(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const code = Number((error as Error & { code?: unknown }).code);
  const safeCode = Number.isInteger(code) ? `:${code}` : '';
  const safeMessage = error.message.replace(/[\r\n\0]/gu, ' ').slice(0, 160);
  const cause = (error as Error & { cause?: unknown }).cause;
  const safeCause = cause instanceof Error
    ? `; cause=${cause.name}:${cause.message.replace(/[\r\n\0]/gu, ' ').slice(0, 160)}`
    : '';
  return `${error.name}${safeCode}:${safeMessage}${safeCause}`;
}

function copyResult(
  copied: boolean,
  source: 'shortcut' | 'command',
  textLength = 0,
): SemanticTerminalCopyResult {
  return copied
    ? { copied: true, source, textLength }
    : { copied: false, source, reason: 'clipboard_unavailable' };
}

export type TerminalSessionRuntimeActions = Readonly<{
  reload: () => Promise<void>;
  retryOutputRecovery: () => Promise<void>;
  flushInput: () => Promise<false | { controller_epoch: number; generation: number }>;
  focusIfInteractive: () => 'focused' | 'not_interactive' | 'selection_active';
}>;

export type TerminalSessionRuntimeStatus = Readonly<{
  state: 'idle' | 'reconnecting' | 'retrying' | 'degraded' | 'blocking';
  failureCode?: string;
  retryable?: boolean;
  diagnosticsQuery?: string;
}>;

export type TerminalSessionRuntimeProps = Readonly<{
  onCellMetrics?: (metrics: SemanticTerminalCellMetrics) => void;
  session: Pick<TerminalSessionInfo, 'id' | 'workingDir'>;
  variant: 'panel' | 'workbench';
  active: () => boolean;
  /** Visible split panes paint independently of exclusive keyboard ownership. */
  visible?: () => boolean;
  connected: () => boolean;
  protocolClient: () => unknown;
  viewActive: () => boolean;
  /** Paint retained content when its container is shown, before activation effects. */
  viewVisible: () => boolean;
  autoFocus: () => boolean;
  themeColors: () => Record<string, string>;
  fontSize: () => number;
  followInput?: () => boolean;
  fontFamily: () => string;
  agentHomePathAbs: () => string;
  canOpenFilePreview: () => boolean;
  bottomInsetPx: () => number;
  connId: string;
  transport: RedevenTerminalTransport;
  eventSource: RedevenTerminalEventSource;
  registerViewport: (sessionId: string, viewport: SemanticTerminalViewportHandle | null) => void;
  registerSurfaceElement: (sessionId: string, surface: HTMLDivElement | null) => void;
  registerActions: (sessionId: string, actions: TerminalSessionRuntimeActions | null) => void;
  initialLoadingCurtainOwnedByParent?: () => boolean;
  onRuntimeStatus?: (sessionId: string, status: TerminalSessionRuntimeStatus) => void;
  onGeometryPresentation?: (
    sessionId: string,
    presentation: TerminalSharedGeometryPresentation | null,
  ) => void;
  onSessionGone?: (sessionId: string) => void;
  /** First accepted frame on initial load or recovery, never a live-output tick. */
  onInteractive?: (sessionId: string) => void;
  onFrame?: (presentation: SemanticPresentation) => void;
  onLiveOutputObserved?: (sessionId: string, byteLength: number, sequence: number | undefined) => void;
  onOutputCommitted?: (sessionId: string, source: 'history' | 'live', sequence: number | undefined) => void;
  onOutputCoverage?: (
    sessionId: string,
    update: { attachGeneration: number; coveredThroughSequence: number; rebased?: boolean },
  ) => void;
  onHistorySummary?: (
    sessionId: string,
    summary: Readonly<{ revision: number; totalRows: number; screenStartOffset: number }>,
    applicationScroll: boolean,
  ) => void;
  onPendingOutputReset?: (sessionId: string, opts?: { preserveUnread?: boolean }) => void;
  onSurfaceClick?: (event: MouseEvent) => void;
  onBell?: (sessionId: string) => void;
  onShellIntegrationEvent?: (
    sessionId: string,
    event: TerminalShellIntegrationEvent,
    source: 'history' | 'live',
  ) => void;
  onVisibleOutput?: (
    sessionId: string,
    source: 'history' | 'live',
    byteLength: number,
    sequence: number | undefined,
  ) => void;
  onTerminalFileLinkOpen?: (target: TerminalResolvedLinkTarget) => Promise<void> | void;
  onTerminalExternalLinkOpen?: (url: string) => Promise<void> | void;
  onNameUpdate?: (
    sessionId: string,
    newName: string,
    workingDir: string,
    localPathCapability: TerminalNameUpdateEvent['localPathCapability'],
  ) => void;
  requestPreparedHistory?: (sessionId: string) => Promise<unknown>;
}>;

export function TerminalSessionRuntime(props: TerminalSessionRuntimeProps) {
  const i18n = useI18n();
  const semanticSurfaceId = createUniqueId();
  const sessionId = String(props.session.id ?? '').trim();
  const [loading, setLoading] = createSignal<SessionLoadingState>('initializing');
  const [ready, setReady] = createSignal(false);
  // The renderer schedules its first paint after the presentation arrives.
  // Cover a newly revealed cold pane until the canvas has visible content.
  const [painted, setPainted] = createSignal(false);
  const [runtimeError, setRuntimeError] = createSignal('');
  const [historyViewport, setHistoryViewport] = createSignal<SemanticHistoryViewport | null>(null);
  const [historyProjected, setHistoryProjected] = createSignal(false);
  const [historyBusy, setHistoryBusy] = createSignal(false);
  const [historyError, setHistoryError] = createSignal(false);
  const [historyErrorDetail, setHistoryErrorDetail] = createSignal('');
  const [historyRequestTrace, setHistoryRequestTrace] = createSignal({
    count: 0,
    direction: '' as SemanticHistoryRequest['direction'] | '',
    state: 'idle' as 'idle' | 'pending' | 'settled' | 'error',
    revision: 0,
    offset: 0,
  });
  const [presentationRevision, setPresentationRevision] = createSignal(0);
  const [geometryRevision, setGeometryRevision] = createSignal(0);
  const [controllerRevision, setControllerRevision] = createSignal(0);

  let host: HTMLDivElement | null = null;
  let runtimeRoot: HTMLDivElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let inputElement: HTMLTextAreaElement | null = null;
  let renderer: RendererSurface | null = null;
  let historyController: HistoryViewportController | null = null;
  const wheelRouter = new WheelRouter();
  let historyScrollbar: HistoryScrollbar | null = null;
  let historyTrack: HTMLDivElement | undefined;
  let historyThumb: HTMLDivElement | undefined;
  let historySearchController: HistorySearchController | null = null;
  let inputBridge: TerminalInputBridge | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let latestPresentation: SemanticPresentation | null = null;
  let latestEffectiveGeometry: EffectiveGeometry | null = null;
  let controllerEpoch = 0;
  let isController = false;
  let desiredSize: GridSize | null = null;
  let appliedSize: GridSize | null = null;
  let inFlightSize: GridSize | null = null;
  let resizeWork: Promise<void> | null = null;
  let attached = false;
  let attachWork: Promise<void> | null = null;
  let runtimeAttachGeneration = 0;
  let attachmentOperation = 0;
  let disposed = false;
  let lastProtocolClient: unknown;
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let lastReconnectError: Error | null = null;
  let searchRequestEpoch = 0;
  let historyRequestEpoch = 0;
  let searchQuery = '';
  let searchMatches: SemanticHistorySearchMatch[] = [];
  let searchIndex = -1;
  let searchState: SemanticTerminalSearchResult['state'] = 'idle';
  let searchCallback: ((result: SemanticTerminalSearchResult) => void) | null = null;
  let retryHistoryRequest: (() => void) | null = null;
  let lastBell = 0;
  let wheelSequence = 0;
  let measuredWheelSequence = 0;
  let lastWheelAt = 0;
  let geometryLifecycleEpoch = 0;
  let geometryRendererEpoch = 1;
  let geometryRequestEpoch = 0;
  let appliedTypography: Readonly<{ fontSize: number; fontFamily: string }> | null = null;
  let desiredActivationSize: GridSize | null = null;
  let activationWork: Promise<void> | null = null;
  let interactionTail: Promise<void> = Promise.resolve();
  let composing = false;
  let inputFailure = false;
  let pendingInteractions = 0;

  const currentFrame = (): SemanticFrame | null => (
    historyProjected() ? historyViewport()?.frame ?? null : latestPresentation?.frame ?? null
  );

  const resolvedPalette = createMemo(() => terminalPalette(props.themeColors()));
  let paletteGeneration = 0;
  let lastColorKey = '';
  const colorKey = (generation: number, epoch: number, colors: NonNullable<ReturnType<typeof terminalQueryColors>>) =>
    `${generation}:${epoch}:${colors.foreground}:${colors.background}`;

  const cellMetrics = (): SemanticTerminalCellMetrics => renderer?.getCellMetrics() ?? {
    cellWidthCssPx: SEMANTIC_CELL_WIDTH_CSS_PX,
    cellHeightCssPx: SEMANTIC_CELL_HEIGHT_CSS_PX,
  };

  const applyTypography = (fontSize: number, fontFamily: string): boolean => {
    if (!renderer) return false;
    if (
      appliedTypography?.fontSize === fontSize
      && appliedTypography.fontFamily === fontFamily
    ) {
      return false;
    }
    renderer.setTypography({ fontSizeCssPx: fontSize, fontFamily });
    appliedTypography = { fontSize, fontFamily };
    inputBridge?.syncGeometry();
    return true;
  };

  const setStatus = (status: TerminalSessionRuntimeStatus) => {
    props.onRuntimeStatus?.(sessionId, status);
  };

  const failClosed = (error: unknown, code = 'semantic_terminal_unavailable') => {
    const message = error instanceof Error ? error.message : String(error);
    setRuntimeError(message || i18n.t('terminal.terminalUnavailable'));
    setStatus({ state: 'blocking', failureCode: code, retryable: false });
  };

  const measure = (): GridSize => {
    const width = host?.clientWidth ?? 0;
    const height = host?.clientHeight ?? 0;
    if (width <= 0 || height <= 0) {
      return appliedSize ?? desiredSize ?? { cols: 80, rows: 24 };
    }
    const metrics = cellMetrics();
    return clampTerminalSize(width / metrics.cellWidthCssPx, height / metrics.cellHeightCssPx);
  };

  const syncInputGeometry = () => {
    if (!canvas || !inputElement) return;
    const metrics = cellMetrics();
    props.onCellMetrics?.(metrics);
    canvas.dataset.terminalCellWidth = String(metrics.cellWidthCssPx);
    canvas.dataset.terminalCellHeight = String(metrics.cellHeightCssPx);
    const rect = renderer?.getCursorLayoutRect() ?? {
      left: 0,
      top: 0,
      width: Math.min(metrics.cellWidthCssPx, Math.max(1, canvas.clientWidth)),
      height: Math.min(metrics.cellHeightCssPx, Math.max(1, canvas.clientHeight)),
    };
    inputElement.style.left = `${rect.left}px`;
    inputElement.style.top = `${rect.top}px`;
    inputElement.style.width = `${Math.max(1, rect.width)}px`;
    inputElement.style.height = `${Math.max(1, rect.height)}px`;
    inputElement.style.lineHeight = `${Math.max(1, rect.height)}px`;
    inputElement.style.font = `${appliedTypography?.fontSize ?? 14}px ${appliedTypography?.fontFamily ?? SEMANTIC_TERMINAL_FONT_FAMILY}`;
  };

  const publishGeometryPresentation = (local: GridSize, effective: EffectiveGeometry) => {
    props.onGeometryPresentation?.(sessionId, {
      lifecycleEpoch: geometryLifecycleEpoch,
      rendererEpoch: geometryRendererEpoch,
      requestEpoch: geometryRequestEpoch,
      local: { ...local },
      effective: {
        lifecycleEpoch: geometryLifecycleEpoch,
        rendererEpoch: geometryRendererEpoch,
        generation: effective.generation,
        presentationSequence: effective.presentationSequence,
        cols: effective.cols,
        rows: effective.rows,
      },
    });
  };

  const acceptEffectiveGeometry = (geometry: EffectiveGeometry, local: GridSize) => {
    if (
      latestEffectiveGeometry
      && (
        geometry.generation < latestEffectiveGeometry.generation
        || geometry.presentationSequence < latestEffectiveGeometry.presentationSequence
      )
    ) {
      throw new Error('terminal geometry settlement regressed');
    }
    if (
      latestEffectiveGeometry
      && geometry.generation === latestEffectiveGeometry.generation
      && !sameGrid(latestEffectiveGeometry, geometry)
    ) {
      throw new Error('terminal geometry changed without advancing its generation');
    }
    latestEffectiveGeometry = { ...geometry };
    appliedSize = { cols: geometry.cols, rows: geometry.rows };
    setGeometryRevision((value) => value + 1);
    publishGeometryPresentation(local, geometry);
  };

  const acceptController = (controller: Readonly<{ epoch: number; isController: boolean }>) => {
    if (controller.epoch < controllerEpoch) return;
    if (controller.epoch === controllerEpoch && controller.isController !== isController) {
      throw new Error('terminal controller ownership changed without advancing its epoch');
    }
    controllerEpoch = controller.epoch;
    isController = controller.isController;
    if (!isController) desiredSize = null;
    setControllerRevision((value) => value + 1);
  };

  const resetController = () => {
    wheelRouter.reset();
    controllerEpoch = 0;
    isController = false;
    setControllerRevision((value) => value + 1);
  };

  const runAttach = async (): Promise<void> => {
    if (disposed || !props.connected()) return;
    const operation = ++attachmentOperation;
    const requested = desiredSize ?? measure();
    desiredSize = requested;
    geometryLifecycleEpoch += 1;
    geometryRequestEpoch += 1;
    setLoading(ready() ? 'reconnecting' : 'attaching');
    setStatus({ state: ready() ? 'reconnecting' : 'idle' });
    try {
      const streamColors = terminalQueryColors(untrack(props.themeColors));
      const result = await props.transport.attachWithPresentation(
        sessionId,
        requested.cols,
        requested.rows,
      );
      if (disposed || operation !== attachmentOperation) return;
      attached = true;
      runtimeAttachGeneration = result.runtimeAttachGeneration;
      inputFailure = false;
      paletteGeneration = runtimeAttachGeneration;
      lastColorKey = result.isController && streamColors ? colorKey(paletteGeneration, result.controllerEpoch, streamColors) : '';
      historyController?.setTransportGeneration(runtimeAttachGeneration);
      historySearchController?.setTransportGeneration(runtimeAttachGeneration);
      acceptController({ epoch: result.controllerEpoch, isController: result.isController });
      reconnectAttempt = 0;
      lastReconnectError = null;
      acceptEffectiveGeometry({
        generation: result.geometryGeneration,
        presentationSequence: result.presentationSequence,
        cols: result.cols,
        rows: result.rows,
      }, requested);
      if (appliedSize && sameGrid(desiredSize, appliedSize)) desiredSize = null;
      setRuntimeError('');
      setStatus({ state: 'idle' });
      if (desiredSize) void startResizeWork();
    } catch (error) {
      if (disposed || operation !== attachmentOperation) return;
      attached = false;
      runtimeAttachGeneration = 0;
      historyController?.setTransportGeneration(null);
      historySearchController?.setTransportGeneration(null);
      lastReconnectError = error instanceof Error ? error : new Error(String(error));
      const lifecycleExit = classifyTerminalAttachLifecycleExit(error);
      if (lifecycleExit === 'session_gone') {
        clearReconnectTimer();
        props.onSessionGone?.(sessionId);
        return;
      }
      if (lifecycleExit !== 'disconnected') {
        clearReconnectTimer();
        failClosed(error, 'terminal_attach_failed');
        return;
      }
      setRuntimeError('');
      setLoading('reconnecting');
      setStatus({ state: 'reconnecting', retryable: true });
      throw error;
    }
  };

  const attach = (): Promise<void> => {
    if (attachWork) return attachWork;
    const work = runAttach().finally(() => {
      if (attachWork === work) attachWork = null;
    });
    attachWork = work;
    return work;
  };

  const runResizeWork = async () => {
    while (!disposed && attached && isController && desiredSize) {
      const requested = desiredSize;
      desiredSize = null;
      if (sameGrid(appliedSize, requested)) continue;
      inFlightSize = requested;
      geometryRequestEpoch += 1;
      try {
        const result = await props.transport.resizeWithEffectiveGeometry(
          sessionId,
          requested.cols,
          requested.rows,
        );
        if (disposed || !attached) return;
        if (result.runtimeAttachGeneration !== runtimeAttachGeneration) {
          throw new Error('terminal resize settled for a stale attachment generation');
        }
        if (!sameGrid(result.requested, requested)) {
          throw new Error('terminal resize settlement changed the requested geometry');
        }
        acceptEffectiveGeometry(result.effective, requested);
        setRuntimeError('');
        setStatus({ state: 'idle' });
      } catch (error) {
        if (!disposed && attached) failClosed(error, 'terminal_resize_failed');
        return;
      } finally {
        inFlightSize = null;
      }
    }
  };

  const startResizeWork = (): Promise<void> => {
    if (!resizeWork) {
      resizeWork = runResizeWork().finally(() => {
        resizeWork = null;
        if (!disposed && attached && isController && desiredSize) void startResizeWork();
      });
    }
    return resizeWork;
  };

  const refreshLocalGeometry = () => {
    renderer?.resize();
    inputBridge?.syncGeometry();
    const next = measure();
    if (latestEffectiveGeometry) publishGeometryPresentation(next, latestEffectiveGeometry);
    return next;
  };

  const requestResize = async (): Promise<void> => {
    if (disposed) return;
    const next = refreshLocalGeometry();
    if (!attached) {
      desiredSize = next;
      if (props.connected() && !untrack(runtimeError)) await attach().catch(() => scheduleReconnect());
      return;
    }
    if (!isController) {
      desiredSize = null;
      return;
    }
    desiredSize = inFlightSize && sameGrid(inFlightSize, next)
      ? null
      : sameGrid(appliedSize, next) ? null : next;
    await startResizeWork();
  };

  const runActivationWork = async (): Promise<void> => {
    while (!disposed && desiredActivationSize) {
      const requested = desiredActivationSize;
      desiredActivationSize = null;
      if (!attached) {
        if (lastReconnectError && untrack(runtimeError)) throw lastReconnectError;
        desiredSize = requested;
        const work = attach();
        const operation = attachmentOperation;
        await work;
        if (operation !== attachmentOperation) return;
        if (!attached && lastReconnectError) throw lastReconnectError;
      }
      // Attach owns failure reporting and session removal. An activation
      // waiting on it must not replace that result or take a newer view's focus.
      if (disposed || !attached || !props.connected() || !props.active() || !props.viewActive()) return;
      if (runtimeAttachGeneration <= 0) throw new Error('invalid terminal attachment generation');
      if (isController && sameGrid(appliedSize, requested)) continue;

      const result = await props.transport.activate(
        sessionId,
        requested.cols,
        requested.rows,
      );
      if (disposed) return;
      if (result.runtimeAttachGeneration !== runtimeAttachGeneration) {
        throw new Error('terminal view activation settled for a stale attachment generation');
      }
      if (!sameGrid(result.requested, requested)) {
        throw new Error('terminal view activation changed the requested geometry');
      }
      if (!result.controller.isController) {
        throw new Error('terminal view activation did not grant controller ownership');
      }
      acceptController(result.controller);
      acceptEffectiveGeometry(result.effective, requested);
      setRuntimeError('');
      setStatus({ state: 'idle' });
    }
  };

  const activateCurrentView = (): Promise<void> => {
    if (disposed || !props.connected() || !props.viewActive() || !props.active()) {
      return Promise.resolve();
    }
    desiredActivationSize = measure();
    if (!activationWork) {
      activationWork = runActivationWork()
        .catch((error) => {
          if (!disposed && attached) failClosed(error, 'terminal_activation_failed');
          else if (!disposed && classifyTerminalAttachLifecycleExit(error) === 'disconnected') scheduleReconnect();
          throw error;
        })
        .finally(() => {
          activationWork = null;
          if (!disposed && desiredActivationSize) void activateCurrentView().catch(() => undefined);
        });
    }
    return activationWork;
  };

  const focusAndActivate = (requireAutoFocus: boolean) => {
    const canFocus = () => (
      !disposed
      && props.active()
      && props.viewActive()
      && (!requireAutoFocus || props.autoFocus())
      && !renderer?.hasSelection()
    );
    if (!canFocus()) return;
    inputBridge?.focus({ preventScroll: true });
    void activateCurrentView().catch(() => undefined);
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) clearTimeout(reconnectTimer);
    reconnectTimer = null;
  };

  const scheduleReconnect = () => {
    if (disposed || !props.connected() || reconnectTimer !== null) return;
    if (reconnectAttempt >= RECONNECT_DELAYS_MS.length) {
      failClosed(
        lastReconnectError ?? new Error('terminal live attachment could not be restored'),
        'terminal_reconnect_exhausted',
      );
      return;
    }
    const delay = RECONNECT_DELAYS_MS[reconnectAttempt] ?? RECONNECT_DELAYS_MS.at(-1)!;
    reconnectAttempt += 1;
    setLoading('reconnecting');
    setStatus({ state: 'reconnecting', retryable: true });
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void attach().catch(() => {
        if (!disposed) scheduleReconnect();
      });
    }, delay);
  };

  const dispatchInteraction = (
    send: () => Promise<void>,
    interact: (size: GridSize) => Promise<void>,
  ) => {
    const operation = attachmentOperation;
    // Keep input ordering within the current attachment attempt only.
    const current = () => !disposed && operation === attachmentOperation
      && props.connected() && props.viewActive() && props.active();
    if (!current()) return;
    const run = async () => {
      if (!current()) return;
      const requested = measure();
      try {
        if (isController && sameGrid(appliedSize, requested)) {
          await send();
        } else {
          await interact(requested);
        }
      } catch (error) {
        if (current()) failClosed(error, 'terminal_input_failed');
        throw error;
      }
    };
    // A live controller must dispatch synchronously. The stream orders keys,
    // but handback also waits for every outstanding send, even on this path.
    const failed = () => { if (operation === attachmentOperation) inputFailure = true; };
    if (!pendingInteractions && isController && sameGrid(appliedSize, measure())) {
      const immediate = run().catch(failed);
      interactionTail = Promise.all([interactionTail, immediate]).then(() => undefined);
      return;
    }
    pendingInteractions += 1;
    interactionTail = interactionTail.then(run).catch(failed).finally(() => {
      pendingInteractions -= 1;
    });
  };

  const sendInput = (data: string) => {
    if (!data || !props.connected() || !props.viewActive() || !props.active()) return;
    followAcceptedInput();
    dispatchInteraction(
      () => props.transport.sendInput(sessionId, data),
      (size) => props.transport.interactInput(sessionId, size.cols, size.rows, data),
    );
  };

  const sendPaste = (data: string) => {
    if (!data || !props.connected() || !props.viewActive() || !props.active()) return;
    followAcceptedInput();
    dispatchInteraction(
      () => props.transport.sendPaste(sessionId, data),
      (size) => props.transport.interactPaste(sessionId, size.cols, size.rows, data),
    );
  };

  const sendInputIntent = (intent: TerminalKeyInputIntent) => {
    if (!props.connected() || !props.viewActive() || !props.active()) return;
    followAcceptedInput(intent);
    dispatchInteraction(
      () => props.transport.sendInputIntent(sessionId, intent),
      (size) => props.transport.interactInputIntent(sessionId, size.cols, size.rows, intent),
    );
  };

  function publishSearchResult() {
    searchCallback?.({
      resultIndex: searchIndex,
      resultCount: searchMatches.length,
      state: searchState,
      retryable: searchState === 'error',
    });
  }

  const projectSearchDecorations = (
    frame: SemanticFrame,
    viewportOffset: number,
    validateCurrentContent = false,
  ) => {
    const activeMatchId = searchMatches[searchIndex]?.matchId ?? null;
    let decorations = semanticHistorySearchDecorationsForViewport(
      searchMatches,
      viewportOffset,
      frame.height,
      activeMatchId,
    );
    if (validateCurrentContent && searchQuery) {
      const validSpans = new Map<number, Set<string>>();
      decorations = decorations.filter((decoration) => {
        let spans = validSpans.get(decoration.row);
        if (!spans) {
          spans = new Set(semanticHistoryRowMatches(frame, decoration.row, searchQuery)
            .map((span) => `${span.startColumn}:${span.endColumnExclusive}`));
          validSpans.set(decoration.row, spans);
        }
        return spans.has(`${decoration.startColumn}:${decoration.endColumnExclusive}`);
      });
    }
    renderer?.setSearchDecorations(decorations);
  };

  const refreshVisibleSearchDecorations = () => {
    const viewport = historyController?.getViewport();
    if (viewport) {
      projectSearchDecorations(viewport.frame, viewport.offset);
      return;
    }
    if (latestPresentation) {
      projectSearchDecorations(
        latestPresentation.frame,
        latestPresentation.frame.history.screenStartOffset,
        true,
      );
    }
  };

  const resetSearch = () => {
    searchRequestEpoch += 1;
    historySearchController?.reset();
    renderer?.clearSearchDecorations();
    searchQuery = '';
    searchMatches = [];
    searchIndex = -1;
    searchState = 'idle';
    publishSearchResult();
  };

  const applyHistoryState = (state: HistoryViewportState) => {
    const viewport = historyController?.getViewport() ?? null;
    setHistoryViewport(viewport);
    setHistoryProjected(state.browsing);
    setHistoryBusy(state.busy);
    setHistoryError(state.error !== null);
    setHistoryErrorDetail(state.error ? auxiliaryTerminalErrorDetail(state.error) : '');
    historyScrollbar?.update();
    if (!state.busy && state.error === null) retryHistoryRequest = null;
  };

  const requestHistoryViewport = async (
    request: SemanticHistoryRequest,
  ): Promise<SemanticHistoryViewport> => {
    const traceEpoch = historyRequestEpoch;
    const requestStartedAt = performance.now();
    emitTerminalDebugTrace({
      kind: 'history-request-start',
      at: requestStartedAt,
      direction: request.direction,
      offset: request.offset ?? 0,
      targetOffset: request.targetOffset ?? null,
      viewportRows: request.viewportRows,
      windowRows: request.windowRows ?? null,
    });
    setHistoryRequestTrace((previous) => ({
      ...previous,
      count: previous.count + 1,
      direction: request.direction,
      state: 'pending',
      revision: 0,
      offset: request.offset ?? 0,
    }));
    try {
      const viewport = await props.transport.semanticHistory(sessionId, request);
      emitTerminalDebugTrace({
        kind: 'history-request-end',
        at: performance.now(),
        durationMs: performance.now() - requestStartedAt,
        offset: viewport.offset,
        rows: viewport.frame.height,
        window: viewport.window === true,
      });
      if (traceEpoch === historyRequestEpoch) {
        setHistoryRequestTrace((previous) => ({
          ...previous,
          state: 'settled',
          revision: viewport.revision,
          offset: viewport.offset,
        }));
      }
      return viewport;
    } catch (error) {
      const typedError = error as Error & { kind?: unknown; code?: unknown; cause?: unknown };
      const cause = typedError.cause as Error & { code?: unknown } | undefined;
      emitTerminalDebugTrace({
        kind: 'history-request-error',
        at: performance.now(),
        durationMs: performance.now() - requestStartedAt,
        errorName: typedError.name || 'Error',
        errorKind: typeof typedError.kind === 'string' ? typedError.kind : null,
        errorCode: Number.isFinite(Number(typedError.code)) ? Number(typedError.code) : null,
        causeName: cause?.name ?? null,
        causeCode: cause && Number.isFinite(Number(cause.code)) ? Number(cause.code) : null,
      });
      if (traceEpoch === historyRequestEpoch) {
        setHistoryRequestTrace((previous) => ({ ...previous, state: 'error' }));
      }
      throw error;
    }
  };

  const resetHistoryNavigation = () => {
    historyRequestEpoch += 1;
    resetSearch();
    retryHistoryRequest = null;
    setHistoryRequestTrace((previous) => ({
      ...previous,
      direction: '',
      state: 'idle',
      revision: 0,
      offset: 0,
    }));
    setHistoryError(false);
    setHistoryErrorDetail('');
  };

  const showLatestPresentation = () => {
    resetHistoryNavigation();
    historyController?.showLatest();
  };

  const runHistoryIntent = (intent: () => void) => {
    retryHistoryRequest = () => runHistoryIntent(intent);
    setHistoryError(false);
    setHistoryErrorDetail('');
    intent();
  };

  function followAcceptedInput(intent?: TerminalKeyInputIntent) {
    if (!(props.followInput?.() ?? true) || intent?.action === 'release') return;
    resetHistoryNavigation();
    historyController?.handleUserInput(intent);
  }

  const scrollHistoryByRows = (rows: number) => {
    if (!latestPresentation || rows === 0) return;
    resetSearch();
    runHistoryIntent(() => historyController?.scrollByRows(rows));
  };

  const projectSearchMatch = async (requestEpoch: number) => {
    const controller = historySearchController;
    const match = searchMatches[searchIndex];
    if (!controller || !match) return;
    const result = await controller.resolveMatch(match);
    if (disposed || requestEpoch !== searchRequestEpoch) return;
    if (result) {
      historyController?.showViewport(result);
      projectSearchDecorations(result.frame, result.offset);
      return;
    }
    historyController?.showLatest();
    if (latestPresentation) {
      projectSearchDecorations(
        latestPresentation.frame,
        latestPresentation.frame.history.screenStartOffset,
        true,
      );
    }
  };

  const applySearchResult = async (
    result: SemanticHistorySearchResult,
    requestEpoch: number,
  ) => {
    if (disposed || requestEpoch !== searchRequestEpoch) return;
    searchMatches = [...result.matches];
    searchIndex = searchMatches.length > 0 ? 0 : -1;
    searchState = 'ready';
    publishSearchResult();
    if (searchIndex >= 0) await projectSearchMatch(requestEpoch);
    else historyController?.showLatest();
  };

  const failSearch = (error: unknown, requestEpoch: number) => {
    if (
      disposed
      || requestEpoch !== searchRequestEpoch
      || (error instanceof DOMException && error.name === 'AbortError')
    ) return;
    searchMatches = [];
    searchIndex = -1;
    searchState = 'error';
    renderer?.clearSearchDecorations();
    publishSearchResult();
  };

  const find = (query: string, delta: 1 | -1) => {
    const normalized = query.trim();
    if (!normalized) {
      viewport.clearSearch();
      return;
    }
    if (normalized !== searchQuery || searchState === 'error') {
      searchQuery = normalized;
      searchMatches = [];
      searchIndex = -1;
      searchState = 'searching';
      renderer?.clearSearchDecorations();
      publishSearchResult();
      const requestEpoch = ++searchRequestEpoch;
      const controller = historySearchController;
      if (!controller) {
        failSearch(new Error('terminal history search is unavailable'), requestEpoch);
        return;
      }
      void controller.search(normalized)
        .then((result) => applySearchResult(result, requestEpoch))
        .catch((error) => failSearch(error, requestEpoch));
      return;
    }
    if (searchMatches.length === 0) return;
    searchIndex = (searchIndex + delta + searchMatches.length) % searchMatches.length;
    publishSearchResult();
    refreshVisibleSearchDecorations();
    const requestEpoch = searchRequestEpoch;
    void projectSearchMatch(requestEpoch).catch((error) => failSearch(error, requestEpoch));
  };

  const copySelection = async (
    source: 'shortcut' | 'command' | 'copy_event',
    clipboardData?: DataTransfer | null,
  ): Promise<SemanticTerminalCopyResult | Readonly<{
    copied: true;
    source: 'copy_event';
    textLength: number;
  }> | Readonly<{
    copied: false;
    source: 'copy_event';
    reason: 'empty_selection' | 'clipboard_unavailable';
  }>> => {
    const text = renderer?.getSelectionText() ?? '';
    if (!text) return { copied: false, source, reason: 'empty_selection' };
    if (clipboardData) {
      clipboardData.setData('text/plain', text);
      return { copied: true, source, textLength: text.length };
    }
    try { await writeTextToClipboard(text); }
    catch {
      return source === 'copy_event' ? { copied: false, source, reason: 'clipboard_unavailable' } : copyResult(false, source);
    }
    return source === 'copy_event'
      ? { copied: true, source, textLength: text.length }
      : copyResult(true, source, text.length);
  };

  const viewport: SemanticTerminalViewportHandle = {
    activate: activateCurrentView,
    focus: (options) => inputBridge?.focus(options),
    forceResize: () => { void requestResize(); },
    setAppearance: (appearance: SemanticTerminalAppearance) => {
      renderer?.setPalette(terminalPalette(appearance.theme));
      if (applyTypography(appearance.fontSize, appearance.fontFamily)) {
        refreshLocalGeometry();
      }
    },
    getDimensions: () => appliedSize ?? measure(),
    getTerminalInfo: () => {
      const frame = currentFrame();
      return {
        rows: frame?.height ?? 0,
        cols: frame?.width ?? 0,
        bufferLength: frame?.history.totalRows ?? 0,
      };
    },
    readBufferLine: (row, options) => {
      const frame = currentFrame();
      if (!frame) return '';
      const firstRow = historyProjected()
        ? historyViewport()?.offset ?? 0
        : frame.history.screenStartOffset;
      const localRow = row - firstRow;
      const text = frame.rows[localRow]?.cells.map((cell) => cell.text).join('') ?? '';
      return options?.trimRight === false ? text : text.trimEnd();
    },
    getVisibleScreenText: () => frameText(currentFrame()),
    referenceView: () => {
      const frame = latestPresentation?.frame;
      if (disposed || loading() !== 'idle' || runtimeError() || !attached || !runtimeAttachGeneration || !frame) return;
      return { history: historyProjected(), screen: () => frameText(frame) };
    },
    getSelectionText: () => renderer?.getSelectionText() ?? '',
    hasSelection: () => renderer?.hasSelection() ?? false,
    copySelection: (source) => copySelection(source) as Promise<SemanticTerminalCopyResult>,
    getTouchScrollRuntime: () => ({
      scrollLines: (lines, point) => routeTouch(lines, 1, point),
      scrollPixels: (pixels, point) => routeTouch(pixels, 0, point),
      resetGesture: () => wheelRouter.reset(),
    }),
    setSearchResultsCallback: (callback) => {
      searchCallback = callback;
      publishSearchResult();
    },
    clearSearch: () => {
      showLatestPresentation();
    },
    findNext: (query) => find(query, 1),
    findPrevious: (query) => find(query, -1),
    getPresentation: () => latestPresentation,
  };

  const actions: TerminalSessionRuntimeActions = {
    // The host stops accepting new input first. A resize acknowledgement on
    // this same ordered stream follows all earlier keys and paste chunks.
    // Never use Activate as a fence: it could take another view's controller.
    flushInput: async () => {
      const generation = runtimeAttachGeneration;
      const epoch = controllerEpoch;
      const owns = () => !disposed && attached && isController && generation === runtimeAttachGeneration
        && epoch === controllerEpoch && props.connected() && !runtimeError();
      const tail = interactionTail;
      if (composing) return false;
      await tail;
      await activationWork;
      await resizeWork;
      // Handback can originate in chat while the controller is hidden.
      // Acknowledge the last applied grid without measuring the hidden host.
      if (!owns() || !appliedSize) return false;
      const { cols, rows } = appliedSize;
      const result = await props.transport.resizeWithEffectiveGeometry(sessionId, cols, rows);
      return owns() && !composing && !inputFailure && tail === interactionTail && result.runtimeAttachGeneration === generation && sameGrid(result.effective, { cols, rows })
        ? { controller_epoch: epoch, generation } : false;
    },
    reload: async () => {
      reconnectAttempt = 0;
      clearReconnectTimer();
      showLatestPresentation();
      attached = false;
      runtimeAttachGeneration = 0;
      historyController?.setTransportGeneration(null);
      historySearchController?.setTransportGeneration(null);
      props.transport.forgetSession(sessionId);
      await attach();
    },
    retryOutputRecovery: async () => {
      await actions.reload();
    },
    focusIfInteractive: () => {
      if (!props.active() || !props.viewActive()) return 'not_interactive';
      if (renderer?.hasSelection()) return 'selection_active';
      focusAndActivate(false);
      return 'focused';
    },
  };

  const applyPresentation = (value: unknown) => {
    const presentation = validatePresentation(value);
    if (!presentationAdvances(latestPresentation, presentation)) return;
    const previous = latestPresentation;
    if (
      previous
      && (
        previous.frame.width !== presentation.frame.width
        || previous.frame.height !== presentation.frame.height
        || (previous.state.contentEpoch ?? 0) !== (presentation.state.contentEpoch ?? 0)
      )
    ) {
      historyRequestEpoch += 1;
      setHistoryRequestTrace((previous) => ({
        ...previous,
        direction: '',
        state: 'idle',
        revision: 0,
        offset: 0,
      }));
      resetSearch();
    }
    latestPresentation = presentation;
    historyController?.apply(presentation);
    historySearchController?.apply(presentation);
    if (!historyProjected() && searchMatches.length > 0) {
      projectSearchDecorations(
        presentation.frame,
        presentation.frame.history.screenStartOffset,
        true,
      );
    }
    inputBridge?.syncGeometry();
    setPresentationRevision((value) => value + 1);
    const becameInteractive = untrack(loading) !== 'idle';
    setReady(true);
    setLoading('idle');
    setRuntimeError('');
    setStatus({ state: 'idle' });
    props.onOutputCommitted?.(sessionId, 'live', presentation.sequence);
    props.onOutputCoverage?.(sessionId, {
      attachGeneration: runtimeAttachGeneration,
      coveredThroughSequence: presentation.sequence,
    });
    props.onHistorySummary?.(sessionId, presentation.frame.history, Boolean(presentation.frame.wheelGeneration));
    if ((presentation.state.bell ?? 0) > lastBell) props.onBell?.(sessionId);
    lastBell = presentation.state.bell ?? lastBell;
    if (becameInteractive) props.onInteractive?.(sessionId);
    props.onFrame?.(presentation);
  };

  onMount(() => {
    if (!host || !canvas || !inputElement) {
      failClosed(new Error('semantic terminal surface is incomplete'));
      return;
    }

    renderer = new RendererSurface(
      canvas,
      (error) => failClosed(error, 'semantic_renderer_failed'),
      (metrics) => {
        if (!runtimeRoot) return;
        if (!untrack(painted)) setPainted(true);
        runtimeRoot.dataset.terminalLastRenderDurationMs = metrics.durationMs.toFixed(3);
        if (!metrics.projectionChanged || measuredWheelSequence >= wheelSequence) return;
        measuredWheelSequence = wheelSequence;
        runtimeRoot.dataset.terminalLastWheelToRenderMs = Math.max(0, metrics.completedAt - lastWheelAt).toFixed(3);
        runtimeRoot.dataset.terminalLastWheelSequence = String(wheelSequence);
        runtimeRoot.dataset.terminalLastProjectionRendered = metrics.projected ? 'true' : 'false';
      },
    );
    renderer.setVisible((props.visible?.() ?? props.active()) && props.viewVisible());
    if (props.transport.sendPointer) onCleanup(bindApplicationPointer(canvas, () => ({
      frame: latestPresentation?.frame, epoch: historyProjected() ? 0 : writableWheelEpoch(), grid: renderer?.getGridClientRect(),
    }), intent => { void props.transport.sendPointer?.(sessionId, intent).catch(() => undefined); }, () => inputBridge?.focus({ preventScroll: true })));
    renderer.setPalette(resolvedPalette());
    applyTypography(props.fontSize(), props.fontFamily());
    historyController = new HistoryViewportController({
      renderer,
      request: requestHistoryViewport,
      onState: applyHistoryState,
    });
    if (historyTrack && historyThumb) historyScrollbar = new HistoryScrollbar({
      track: historyTrack, thumb: historyThumb,
      controller: {
        getState: () => historyController!.getState(),
        showOffset: (offset) => {
          if (offset >= historyController!.getState().screenStartOffset) showLatestPresentation();
          else { resetSearch(); runHistoryIntent(() => historyController?.showOffset(offset)); }
        },
        showLatest: showLatestPresentation,
        scrollByRows: scrollHistoryByRows,
      },
      onPointerComplete: () => inputBridge?.focus({ preventScroll: true }),
    });
    historySearchController = new HistorySearchController({ request: requestHistoryViewport });
    if (runtimeAttachGeneration > 0) historyController.setTransportGeneration(runtimeAttachGeneration);
    if (runtimeAttachGeneration > 0) historySearchController.setTransportGeneration(runtimeAttachGeneration);
    inputElement.addEventListener('compositionstart', () => {
      composing = true;
      // Send only an edit boundary, ordered with committed text on this attachment.
      const begin = () => props.transport.beginComposition(sessionId);
      dispatchInteraction(begin, begin);
    });
    inputElement.addEventListener('compositionend', () => { composing = false; });
    inputBridge = new TerminalInputBridge({
      inputHost: canvas,
      inputElement,
      onData: sendInput,
      onPreedit: text => renderer?.setPreeditText(props.active() && props.viewActive() && props.connected() ? text : ''),
      onPaste: sendPaste,
      onInputIntent: sendInputIntent,
      hasSelection: () => renderer?.hasSelection() ?? false,
      copySelection,
      syncInputGeometry,
    });
    props.registerViewport(sessionId, viewport);
    props.registerActions(sessionId, actions);

    const unsubscribePresentation = props.eventSource.onTerminalPresentation(
      sessionId,
      (value) => {
        try {
          applyPresentation(value);
        } catch (error) {
          failClosed(error, 'semantic_presentation_invalid');
        }
      },
    );
    const unsubscribeGeometry = props.eventSource.onTerminalGeometry(sessionId, (event) => {
      try {
        acceptEffectiveGeometry({
          generation: event.generation,
          presentationSequence: event.presentationSequence,
          cols: event.cols,
          rows: event.rows,
        }, measure());
      } catch (error) {
        failClosed(error, 'semantic_geometry_invalid');
      }
    });
    const unsubscribeController = props.eventSource.onTerminalController(sessionId, (event) => {
      try {
        acceptController(event);
      } catch (error) {
        failClosed(error, 'semantic_controller_invalid');
      }
    });
    const unsubscribeLifecycle = props.eventSource.onTerminalLiveAttachmentLifecycle(
      sessionId,
      (event) => {
        if (event.state === 'attached') {
          if (
            runtimeAttachGeneration > 0
            && runtimeAttachGeneration !== event.runtimeAttachGeneration
          ) {
            resetSearch();
          }
          attached = true;
          runtimeAttachGeneration = event.runtimeAttachGeneration;
          historyController?.setTransportGeneration(runtimeAttachGeneration);
          historySearchController?.setTransportGeneration(runtimeAttachGeneration);
          reconnectAttempt = 0;
          clearReconnectTimer();
          return;
        }
        if (event.runtimeAttachGeneration !== runtimeAttachGeneration && runtimeAttachGeneration > 0) return;
        showLatestPresentation();
        attached = false;
        runtimeAttachGeneration = 0;
        historyController?.setTransportGeneration(null);
        historySearchController?.setTransportGeneration(null);
        resetController();
        appliedSize = null;
        latestEffectiveGeometry = null;
        props.onGeometryPresentation?.(sessionId, null);
        if (event.reason === 'session_closed' || event.reason === 'session_deleted') {
          props.onSessionGone?.(sessionId);
          return;
        }
        if (event.reason === 'disposed' || event.reason === 'detached') return;
        if (event.reason === 'superseded' && attachmentOperation > 0) return;
        scheduleReconnect();
      },
    );
    const unsubscribeDeleted = props.eventSource.onSessionDeleted(sessionId, () => {
      props.onSessionGone?.(sessionId);
    });
    const unsubscribeName = props.eventSource.onTerminalNameUpdate?.(sessionId, (event) => {
      props.onNameUpdate?.(
        sessionId,
        event.newName,
        event.workingDir,
        event.localPathCapability,
      );
    });

    resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => { void requestResize(); });
    resizeObserver?.observe(host);
    const handleWindowResize = () => { void requestResize(); };
    const handleFontLoad = () => { if (!disposed) refreshLocalGeometry(); };
    const handleScroll = () => inputBridge?.syncGeometry();
    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('scroll', handleScroll, true);
    document.fonts?.addEventListener?.('loadingdone', handleFontLoad);
    void document.fonts?.ready.then(handleFontLoad);
    syncInputGeometry();
    untrack(() => { void requestResize(); });

    onCleanup(() => {
      unsubscribePresentation();
      unsubscribeGeometry();
      unsubscribeController();
      unsubscribeLifecycle();
      unsubscribeDeleted();
      unsubscribeName?.();
      resizeObserver?.disconnect();
      resizeObserver = null;
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('scroll', handleScroll, true);
      document.fonts?.removeEventListener?.('loadingdone', handleFontLoad);
    });
  });

  let colorSync = Promise.resolve();
  createEffect(() => {
    const palette = resolvedPalette();
    renderer?.setPalette(palette);
    controllerRevision();
    const colors = terminalQueryColors(palette);
    const epoch = controllerEpoch, generation = runtimeAttachGeneration;
    if (!attached || generation !== paletteGeneration || !isController || !colors || !props.transport.updateColors) { lastColorKey = ''; return; }
    const key = colorKey(generation, epoch, colors);
    if (key === lastColorKey) return;
    lastColorKey = key;
    colorSync = colorSync.then(async () => {
      if (disposed || !attached || !isController || key !== lastColorKey) return;
      await props.transport.updateColors?.(sessionId, generation, epoch, colors);
    }).catch(() => {});
  });

  createEffect(() => {
    const visible = (props.visible?.() ?? props.active()) && props.viewVisible();
    if (!renderer) return;
    if (!visible) {
      renderer.setVisible(false);
      if (canvas) canvas.dataset.terminalVisibilityCommit = 'hidden';
      return;
    }
    renderer.resize();
    renderer.setVisible(true);
    if (canvas) canvas.dataset.terminalVisibilityCommit = 'visible';
  });

  createEffect(() => {
    const active = props.active() && props.viewActive();
    historyController?.setVisible((props.visible?.() ?? props.active()) && props.viewVisible());
    if (active) inputBridge?.syncGeometry();
    if (!active || !props.connected()) {
      wheelRouter.reset();
      renderer?.setPreeditText('');
    }
  });

  createEffect(() => {
    const fontSize = props.fontSize();
    const fontFamily = props.fontFamily();
    if (applyTypography(fontSize, fontFamily)) {
      refreshLocalGeometry();
    }
  });

  createEffect(() => {
    const currentClient = props.protocolClient();
    const connected = props.connected();
    if (!connected || !currentClient) {
      if (lastProtocolClient !== undefined) {
        attachmentOperation += 1;
        // A quick reconnect can reuse the same protocol client before its old
        // attach settles. Retire that stream without clearing the painted frame.
        attachWork = null;
        untrack(() => props.transport.forgetSession(sessionId));
        showLatestPresentation();
        attached = false;
        runtimeAttachGeneration = 0;
        historyController?.setTransportGeneration(null);
        historySearchController?.setTransportGeneration(null);
        resetController();
        clearReconnectTimer();
      }
      lastProtocolClient = undefined;
      setLoading('reconnecting');
      setStatus({ state: 'reconnecting', retryable: true });
      return;
    }
    if (lastProtocolClient === currentClient && (attached || resizeWork)) return;
    lastProtocolClient = currentClient;
    reconnectAttempt = 0;
    lastReconnectError = null;
    untrack(() => { void attach().catch(() => scheduleReconnect()); });
  });

  createEffect(() => {
    if (!props.active() || !props.viewActive() || !props.autoFocus() || !ready()) return;
    // Geometry settlement must not steal keyboard ownership from pane controls.
    const focused = document.activeElement;
    if (focused instanceof Element && focused !== inputElement
      && focused.closest('[data-floe-split-header], [data-floe-split-divider]')) return;
    focusAndActivate(true);
  });

  onCleanup(() => {
    disposed = true;
    attachmentOperation += 1;
    searchRequestEpoch += 1;
    clearReconnectTimer();
    lastReconnectError = null;
    inputBridge?.dispose();
    inputBridge = null;
    historyScrollbar?.dispose();
    historyScrollbar = null;
    historyController?.dispose();
    historyController = null;
    historySearchController?.dispose();
    historySearchController = null;
    renderer?.dispose();
    renderer = null;
    appliedTypography = null;
    props.transport.forgetSession(sessionId);
    props.registerViewport(sessionId, null);
    props.registerActions(sessionId, null);
    props.registerSurfaceElement(sessionId, null);
    props.onGeometryPresentation?.(sessionId, null);
    props.onRuntimeStatus?.(sessionId, { state: 'idle' });
  });

  const terminalBackground = () => resolvedPalette().background;
  const terminalForeground = () => resolvedPalette().foreground;
  const presentationTrace = () => {
    void presentationRevision();
    return latestPresentation;
  };
  const geometryTrace = () => {
    void geometryRevision();
    return latestEffectiveGeometry;
  };
  const controllerTrace = () => {
    void controllerRevision();
    return { epoch: controllerEpoch, isController };
  };
  const loadingMessage = createMemo(() => {
    if (loading() === 'attaching') return i18n.t('terminal.attaching');
    if (loading() === 'reconnecting') return i18n.t('terminal.reconnecting');
    return i18n.t('terminal.initializing');
  });

  const activateSemanticLink = (event: MouseEvent) => {
    if ((!event.metaKey && !event.ctrlKey) || renderer?.hasSelection()) return false;
    const frame = currentFrame();
    if (!frame || !canvas) return false;
    const target = resolveSemanticTerminalLinkAtPoint(frame, {
      clientX: event.clientX,
      clientY: event.clientY,
      bounds: canvas.getBoundingClientRect(),
      workingDirAbs: props.session.workingDir,
      agentHomePathAbs: props.agentHomePathAbs(),
    });
    if (!target) return false;
    if (target.kind === 'external') {
      void props.onTerminalExternalLinkOpen?.(target.url);
    } else if (props.canOpenFilePreview()) {
      void props.onTerminalFileLinkOpen?.(target.target);
    } else {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  function writableWheelEpoch() {
    return attached && isController && props.connected() && props.active() && props.viewActive() ? controllerEpoch : 0;
  }
  function routeTouch(delta: number, mode: number, point: { clientX: number; clientY: number }) {
    const hasHistory = historyProjected() || Boolean(latestPresentation?.frame.history.screenStartOffset);
    const route = routeWheel(delta, mode, point, 0, rows => {
      if (hasHistory) { historyScrollbar?.flash(); scrollHistoryByRows(rows); }
    });
    return route === 'application' || (route === 'history' && hasHistory);
  }
  function routeWheel(delta: number, mode: number, point: { clientX: number; clientY: number }, modifiers: number, history: (rows: number) => void) {
    const grid = renderer?.getGridClientRect();
    if (!grid || !delta) return 'none';
    return wheelRouter.route(latestPresentation?.frame, historyProjected(), writableWheelEpoch(), grid, point, delta, mode, modifiers,
      intent => { void props.transport.sendWheel?.(sessionId, intent).catch(() => undefined); }, history);
  }

  const handleHistoryWheel = (event: WheelEvent) => {
    const route = routeWheel(event.deltaY, event.deltaMode, event,
      Number(event.shiftKey) | Number(event.ctrlKey) << 1 | Number(event.altKey) << 2 | Number(event.metaKey) << 3, rows => {
        resetSearch();
        historyScrollbar?.flash();
        lastWheelAt = performance.now();
        wheelSequence += 1;
        emitTerminalDebugTrace({ kind: 'wheel', at: lastWheelAt, delta: event.deltaY, deltaMode: event.deltaMode });
        runHistoryIntent(() => historyController?.handleWheel(rows, 1));
      });
    if (route === 'none') return;
    event.preventDefault();
  };

  return (
    <div
      ref={(node) => { runtimeRoot = node; }}
      aria-busy={!ready() || loading() !== 'idle'}
      class="h-full min-h-0 relative overflow-hidden"
      data-terminal-runtime-session={sessionId}
      data-terminal-renderer="semantic"
      data-terminal-session-active={props.active() ? 'true' : 'false'}
      data-terminal-view-active={props.viewActive() ? 'true' : 'false'}
      data-terminal-connected={props.connected() ? 'true' : 'false'}
      data-terminal-presentation-sequence={presentationTrace()?.sequence ?? ''}
      data-terminal-content-epoch={presentationTrace()?.state.contentEpoch ?? ''}
      data-terminal-frame-cols={presentationTrace()?.frame.width ?? ''}
      data-terminal-frame-rows={presentationTrace()?.frame.height ?? ''}
      data-terminal-buffer-kind={presentationTrace()?.frame.bufferKind ?? ''}
      data-terminal-geometry-generation={geometryTrace()?.generation ?? ''}
      data-terminal-geometry-sequence={geometryTrace()?.presentationSequence ?? ''}
      data-terminal-geometry-cols={geometryTrace()?.cols ?? ''}
      data-terminal-geometry-rows={geometryTrace()?.rows ?? ''}
      data-terminal-controller-epoch={controllerTrace().epoch || ''}
      data-terminal-is-controller={controllerTrace().isController ? 'true' : 'false'}
      data-terminal-history-projected={historyProjected() ? 'true' : 'false'}
      data-terminal-history-busy={historyBusy() ? 'true' : 'false'}
      data-terminal-history-offset={historyViewport()?.offset ?? ''}
      data-terminal-history-request-count={historyRequestTrace().count}
      data-terminal-history-request-direction={historyRequestTrace().direction}
      data-terminal-history-request-state={historyRequestTrace().state}
      data-terminal-history-request-revision={historyRequestTrace().revision || ''}
      data-terminal-history-request-offset={historyRequestTrace().offset}
      style={{
        'background-color': terminalBackground(),
        '--terminal-bottom-inset': `${props.bottomInsetPx()}px`,
        '--background': terminalBackground(),
        '--foreground': terminalForeground(),
        '--primary': terminalForeground(),
        '--muted': `color-mix(in srgb, ${terminalForeground()} 12%, ${terminalBackground()})`,
        '--muted-foreground': `color-mix(in srgb, ${terminalForeground()} 70%, transparent)`,
        '--redeven-terminal-loading-background': terminalBackground(),
        '--redeven-terminal-loading-foreground': terminalForeground(),
      }}
    >
      <div
        ref={(node) => {
          host = node;
          props.registerSurfaceElement(sessionId, node);
        }}
        {...REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS}
        id={semanticSurfaceId}
        class="absolute top-2 left-2 right-0 bottom-0 redeven-terminal-surface"
        data-terminal-semantic-surface="true"
        onClick={(event) => {
          if (!activateSemanticLink(event)) props.onSurfaceClick?.(event);
        }}
        onWheel={handleHistoryWheel}
        style={{
          bottom: 'var(--terminal-bottom-inset)',
          'background-color': terminalBackground(),
          opacity: ready() ? '1' : '0',
        }}
      >
        <canvas
          ref={(node) => { canvas = node; }}
          aria-label={i18n.t('terminal.title')}
          data-terminal-semantic-canvas="true"
          class="absolute inset-0 h-full w-full"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            focusAndActivate(false);
            event.currentTarget.setPointerCapture(event.pointerId);
            renderer?.beginSelection(event.clientX, event.clientY);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              renderer?.updateSelection(event.clientX, event.clientY);
            }
          }}
          onPointerUp={(event) => {
            renderer?.endSelection(event.clientX, event.clientY);
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onClick={(event) => {
            if (event.detail < 2) return;
            renderer?.beginSelection(event.clientX, event.clientY, event.detail);
            renderer?.endSelection(event.clientX, event.clientY);
          }}
        />
        <textarea
          ref={(node) => { inputElement = node; }}
          aria-label={i18n.t('terminal.inputAria')}
          data-terminal-input-bridge="semantic"
          spellcheck={false}
          autocapitalize="off"
          autocomplete="off"
          class="absolute min-w-0 min-h-0 box-border border-0 p-0 m-0 resize-none overflow-hidden outline-none"
          style={{
            position: 'absolute',
            'min-width': '0',
            'min-height': '0',
            'box-sizing': 'border-box',
            opacity: '0.01',
            color: 'transparent',
            'caret-color': 'transparent',
            'background-color': 'transparent',
            'z-index': '2',
          }}
        />

      </div>
      <div ref={historyTrack}
        aria-label={i18n.t('terminal.historyScrollbar')}
        aria-controls={semanticSurfaceId}
        data-floeterm-scrollbar=""
        onWheel={handleHistoryWheel}
        {...REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS}
        class="absolute right-0 top-2 bottom-0 z-[3] w-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        style={{ bottom: 'var(--terminal-bottom-inset)' }}
      >
        <div ref={historyThumb} data-floeterm-scrollbar-thumb=""
          class="absolute right-0.5 w-1.5 rounded-full" />
      </div>

      <RedevenLoadingCurtain
        visible={!painted() && !(props.initialLoadingCurtainOwnedByParent?.() ?? false)}
        eyebrow={i18n.t('terminal.creatingEyebrow')}
        message={loadingMessage()}
        class="redeven-terminal-loading-curtain"
      />

      {historyError() ? (
        <div
          class="absolute left-3 bottom-3 z-10 flex items-center gap-2 border border-warning/40 bg-background px-3 py-2 text-xs text-foreground"
          data-terminal-semantic-history-error="true"
          data-terminal-semantic-history-error-detail={historyErrorDetail()}
          role="status"
        >
          <span>{i18n.t('terminal.olderOutputUnavailable')}</span>
          <button
            type="button"
            class="font-medium text-primary underline-offset-2 hover:underline"
            data-terminal-semantic-history-retry="true"
            disabled={historyBusy()}
            aria-busy={historyBusy() || undefined}
            onClick={() => retryHistoryRequest?.()}
          >
            {i18n.t('terminal.retry')}
          </button>
        </div>
      ) : null}

      {runtimeError() ? (
        <div
          class="absolute left-3 right-3 bottom-3 z-10 border border-destructive/40 bg-background px-3 py-2 text-xs text-destructive"
          data-terminal-semantic-error="true"
          role="alert"
        >
          {runtimeError()}
        </div>
      ) : null}
    </div>
  );
}
