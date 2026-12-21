import { SessionError } from '@floegence/flowersec-core';
import { ProtocolNotConnectedError } from '@floegence/floe-webapp-protocol';
import axe from 'axe-core';
import { createSignal } from 'solid-js';
import { useViewActivation } from '@floegence/floe-webapp-core';
import { KeepAliveStack } from '@floegence/floe-webapp-core/layout';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  SemanticFrame,
  SemanticHistoryRequest,
  SemanticHistoryViewport,
  SemanticPresentation,
  TerminalKeyInputIntent,
} from '@floegence/floeterm-terminal-web/semantic';
import type {
  RedevenTerminalEventSource,
  RedevenTerminalTransport,
} from '../services/terminalTransport';
import type { SemanticTerminalViewportHandle } from './semanticTerminalViewport';
import {
  TerminalSessionRuntime,
  type TerminalSessionRuntimeStatus,
} from './TerminalSessionRuntime';

const SESSION = {
  id: 'semantic-session',
  groupId: 'default',
  name: 'Semantic terminal',
  workingDir: '/workspace',
  createdAtMs: 1,
  lastActiveAtMs: 1,
  isActive: true,
};

function frame(text: string, width = 80, height = 24, historyOffset = 0): SemanticFrame {
  const rows = Array.from({ length: height }, (_, row) => ({
    cells: Array.from({ length: width }, (_, col) => ({
      text: row === 0 && col === 0 ? text : '',
      width: 1,
    })),
  }));
  return {
    width,
    height,
    bufferKind: 'normal',
    rows,
    cursor: { x: Math.min(text.length, width - 1), y: 0, visible: true, shape: 'block', blinking: false },
    history: { revision: 1, totalRows: historyOffset + height, screenStartOffset: historyOffset },
    graphics: { generation: 0, images: [], placements: [] },
  };
}

function presentation(
  sequence: number,
  text: string,
  width = 80,
  height = 24,
  geometryGeneration = 1,
): SemanticPresentation {
  const semanticFrame = frame(text, width, height, 40);
  return {
    sequence,
    geometry: { generation: geometryGeneration, cols: width, rows: height },
    state: { sequence, contentEpoch: 1 },
    frame: { ...semanticFrame, history: { ...semanticFrame.history, revision: sequence } },
  };
}

function historyViewport(options: Readonly<{
  offset?: number;
  text?: string;
  width?: number;
  height?: number;
  totalRows?: number;
  screenStartOffset?: number;
  revision?: number;
  geometryGeneration?: number;
  contentEpoch?: number;
  transportGeneration?: number;
  lane?: 'viewport' | 'search';
  anchor?: string;
  snapshotId?: string;
  window?: true;
  fillText?: boolean;
}> = {}): SemanticHistoryViewport {
  const offset = options.offset ?? 0;
  const width = options.width ?? 80;
  const height = options.height ?? 24;
  const totalRows = options.totalRows ?? 64;
  const screenStartOffset = options.screenStartOffset ?? Math.max(0, totalRows - height);
  const revision = options.revision ?? 1;
  const semanticFrame = frame(options.text ?? 'old-history-marker', width, height, offset);
  if (options.fillText) {
    for (const row of semanticFrame.rows) row.cells[0]!.text = options.text ?? 'old-history-marker';
  }
  return {
    snapshotId: options.snapshotId ?? `snapshot-${options.lane ?? 'viewport'}-${revision}`,
    lane: options.lane ?? 'viewport',
    revision,
    transportGeneration: options.transportGeneration ?? 1,
    contentEpoch: options.contentEpoch ?? 1,
    geometryGeneration: options.geometryGeneration ?? 1,
    cols: width,
    rows: height,
    anchor: options.anchor ?? `history-anchor-${options.lane ?? 'viewport'}`,
    firstAvailable: 'first',
    lastAvailable: 'last',
    screenStart: 'screen',
    offset,
    totalRows,
    screenStartOffset,
    hasPrevious: offset > 0,
    hasNext: offset < screenStartOffset,
    ...(options.window ? { window: true } : {}),
    frame: {
      ...semanticFrame,
      history: { revision, totalRows, screenStartOffset },
    },
  };
}

function searchViewport(options: Parameters<typeof historyViewport>[0] = {}): SemanticHistoryViewport {
  return historyViewport({
    ...options,
    lane: 'search',
    anchor: options.anchor ?? 'history-anchor-search',
    snapshotId: options.snapshotId ?? 'snapshot-search-1',
  });
}

function harness(options: Readonly<{
  controller?: boolean;
  autoFocus?: boolean;
  attachSettlement?: Promise<void>;
  activityStack?: boolean;
  splitVisible?: boolean;
  followInput?: boolean;
}> = {}) {
  let presentationHandler: ((value: unknown) => void) | null = null;
  let lifecycleHandler: ((event: Parameters<Parameters<RedevenTerminalEventSource['onTerminalLiveAttachmentLifecycle']>[1]>[0]) => void) | null = null;
  let geometryHandler: ((event: Parameters<Parameters<RedevenTerminalEventSource['onTerminalGeometry']>[1]>[0]) => void) | null = null;
  let controllerHandler: ((event: Parameters<Parameters<RedevenTerminalEventSource['onTerminalController']>[1]>[0]) => void) | null = null;
  let viewport: SemanticTerminalViewportHandle | null = null;
  const interactive = vi.fn();
  const frames = vi.fn<(frame: SemanticPresentation) => void>();
  const statuses: TerminalSessionRuntimeStatus[] = [];
  const [fontSize, setFontSize] = createSignal(14);
  const [fontFamily, setFontFamily] = createSignal('monospace');
  const [themeColors, setThemeColors] = createSignal<Record<string, string>>({
    background: '#111111',
    foreground: '#eeeeee',
  });
  const [connected, setConnected] = createSignal(true);
  const [viewActive, setViewActive] = createSignal(true);
  const [viewVisible, setViewVisible] = createSignal<boolean>();
  const [activityPage, setActivityPage] = createSignal('terminal');
  const [displayMode, setDisplayMode] = createSignal('activity');
  const [active, setActive] = createSignal(true);
  let geometryGeneration = 1;
  let controllerEpoch = 1;
  let latestWidth = 80;
  const sendInput = vi.fn(async (_sessionId: string, _data: string) => undefined);
  const sendWheel = vi.fn<NonNullable<RedevenTerminalTransport['sendWheel']>>(async () => undefined);
  const updateColors = vi.fn<NonNullable<RedevenTerminalTransport['updateColors']>>(async () => undefined);
  const sendPointer = vi.fn<NonNullable<RedevenTerminalTransport['sendPointer']>>(async () => undefined);
  const sendInputIntent = vi.fn(async (_sessionId: string, _intent: TerminalKeyInputIntent) => undefined);
  const sendPaste = vi.fn(async (_sessionId: string, _data: string) => undefined);
  const interactInput = vi.fn(async (_sessionId: string, _cols: number, _rows: number, _data: string) => undefined);
  const interactInputIntent = vi.fn(async (
    _sessionId: string,
    _cols: number,
    _rows: number,
    _intent: TerminalKeyInputIntent,
  ) => undefined);
  const interactPaste = vi.fn(async (_sessionId: string, _cols: number, _rows: number, _data: string) => undefined);
  const semanticHistory = vi.fn(async (_sessionId: string, request: SemanticHistoryRequest) => {
    const totalRows = 64;
    const screenStartOffset = 40;
    const responseRows = request.windowRows ?? request.viewportRows;
    const maximumOffset = Math.max(0, totalRows - responseRows);
    const responseScreenStartOffset = totalRows - responseRows;
    const currentOffset = request.direction === 'start'
      ? 0
      : request.direction === 'end'
        ? maximumOffset
        : request.offset ?? screenStartOffset;
    const delta = request.scrollDeltaRows ?? request.viewportRows;
    const requestedOffset = request.targetOffset ?? (request.direction === 'backward'
      ? Math.max(0, currentOffset - delta)
      : request.direction === 'forward'
        ? Math.min(screenStartOffset, currentOffset + delta)
        : currentOffset);
    const offset = Math.max(0, Math.min(maximumOffset, requestedOffset));
    return historyViewport({
      offset,
      width: latestWidth,
      height: responseRows,
      totalRows,
      screenStartOffset: responseScreenStartOffset,
      text: offset === screenStartOffset ? 'current-history-edge' : 'old-history-marker',
      lane: request.lane ?? 'viewport',
      ...(request.windowRows === undefined ? {} : { window: true }),
      fillText: request.windowRows !== undefined,
    });
  });
  const resizeWithEffectiveGeometry = vi.fn(async (_sessionId: string, cols: number, rows: number) => {
    geometryGeneration += 1;
    return {
      runtimeAttachGeneration: 1,
      requested: { cols, rows },
      effective: {
        generation: geometryGeneration,
        presentationSequence: geometryGeneration,
        cols,
        rows,
      },
    };
  });
  const activate = vi.fn(async (_sessionId: string, cols: number, rows: number) => {
    geometryGeneration += 1;
    return {
      runtimeAttachGeneration: 1,
      requested: { cols, rows },
      effective: {
        generation: geometryGeneration,
        presentationSequence: geometryGeneration,
        cols,
        rows,
      },
      controller: { epoch: ++controllerEpoch, isController: true },
    };
  });
  const attachWithPresentation = vi.fn(async (_sessionId: string, cols: number, rows: number) => {
    await options.attachSettlement;
    queueMicrotask(() => lifecycleHandler?.({
      sessionId: SESSION.id,
      runtimeAttachGeneration: 1,
      state: 'attached',
    }));
    return {
      presentationSequence: 1,
      geometryGeneration: 1,
      cols,
      rows,
      runtimeAttachGeneration: 1,
      controllerEpoch: 1,
      isController: options.controller ?? true,
    };
  });
  const transport = {
    attach: async () => undefined,
    updateColors,
    attachWithPresentation,
    resize: async () => undefined,
    resizeWithEffectiveGeometry,
    activate,
    sendInput,
    sendWheel,
    sendPointer,
    sendInputIntent,
    sendPaste,
    interactInput,
    interactInputIntent,
    interactPaste,
    semanticHistory,
    clearSemanticContent: async () => ({ presentationSequence: 3, contentEpoch: 2 }),
    forgetSession: vi.fn(),
    syncConnectionEpoch: () => undefined,
    dispose: () => undefined,
  } as RedevenTerminalTransport;
  const eventSource: RedevenTerminalEventSource = {
    onTerminalPresentation: (_sessionId, handler) => {
      presentationHandler = handler;
      return () => { if (presentationHandler === handler) presentationHandler = null; };
    },
    onTerminalGeometry: (_sessionId, handler) => {
      geometryHandler = handler;
      return () => { if (geometryHandler === handler) geometryHandler = null; };
    },
    onTerminalController: (_sessionId, handler) => {
      controllerHandler = handler;
      return () => { if (controllerHandler === handler) controllerHandler = null; };
    },
    onTerminalLiveAttachmentLifecycle: (_sessionId, handler) => {
      lifecycleHandler = handler;
      return () => { if (lifecycleHandler === handler) lifecycleHandler = null; };
    },
    onSessionDeleted: () => () => undefined,
  };

  const root = document.createElement('div');
  Object.assign(root.style, { position: 'fixed', inset: '0', width: '900px', height: '540px' });
  document.body.appendChild(root);
  const RuntimeView = () => {
    const activation = options.activityStack ? useViewActivation() : null;
    return (
      <TerminalSessionRuntime
        followInput={() => options.followInput ?? true}
        session={SESSION}
        variant="panel"
        active={active}
        visible={options.splitVisible === undefined ? undefined : () => options.splitVisible!}
        connected={connected}
        protocolClient={() => transport}
        viewActive={() => viewActive() && (activation?.active() ?? true) && displayMode() === 'activity'}
        viewVisible={() => (viewVisible() ?? viewActive()) && (activation?.visible() ?? true)}
        autoFocus={() => options.autoFocus ?? false}
        themeColors={themeColors}
        fontSize={fontSize}
        fontFamily={fontFamily}
        agentHomePathAbs={() => '/workspace'}
        canOpenFilePreview={() => false}
        bottomInsetPx={() => 0}
        connId="semantic-view"
        transport={transport}
        eventSource={eventSource}
        registerViewport={(_sessionId, next) => { viewport = next; }}
        registerSurfaceElement={() => undefined}
        registerActions={() => {}}
        onInteractive={interactive}
        onFrame={frames}
        onRuntimeStatus={(_sessionId, status) => statuses.push(status)}
      />
    );
  };
  root.dataset.testTerminalNavigation = '';
  const dispose = render(() => options.activityStack ? <>
    <style>{'[data-test-terminal-navigation] .h-full { height: 100%; } [data-test-terminal-navigation] .relative { position: relative; } [data-test-terminal-navigation] [data-floe-keep-alive-view] { position: absolute; inset: 0; }'}</style>
    <KeepAliveStack activeId={displayMode()} activationMode="after-paint" views={[
      { id: 'activity', render: () => <KeepAliveStack activeId={activityPage()} activationMode="after-paint" views={[
        { id: 'terminal', render: RuntimeView },
        { id: 'files', render: () => <div>Files</div> },
      ]} /> },
      { id: 'workbench', render: () => <div>Workbench</div> },
    ]} />
  </> : <RuntimeView />, root);
  const runtimeElement = root.querySelector<HTMLElement>('[data-terminal-runtime-session]')!;
  const semanticSurface = root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
  const semanticCanvas = root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
  Object.assign(runtimeElement.style, {
    position: 'relative',
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  });
  Object.assign(semanticSurface.style, {
    position: 'absolute',
    top: '8px',
    left: '8px',
    right: '16px',
    bottom: '0',
    overflow: 'hidden',
  });
  const scrollbar = root.querySelector<HTMLElement>('[data-floeterm-scrollbar]')!;
  Object.assign(scrollbar.style, { position: 'absolute', right: '0', top: '8px', bottom: '0', width: '16px' });
  Object.assign(scrollbar.querySelector<HTMLElement>('[data-floeterm-scrollbar-thumb]')!.style, { position: 'absolute', left: '0', right: '0' });
  Object.assign(semanticCanvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
  });

  return {
    root,
    updateColors,
    getViewport: () => viewport,
    emitPresentation: (value: SemanticPresentation) => {
      latestWidth = value.geometry.cols;
      presentationHandler?.(value);
    },
    emitGeometry: (value: Parameters<NonNullable<typeof geometryHandler>>[0]) => geometryHandler?.(value),
    emitController: (value: Parameters<NonNullable<typeof controllerHandler>>[0]) => {
      controllerEpoch = Math.max(controllerEpoch, value.epoch);
      controllerHandler?.(value);
    },
    semanticHistory,
    attachWithPresentation,
    resizeWithEffectiveGeometry,
    activate,
    statuses,
    interactive,
    frames,
    sendInput,
    sendWheel,
    sendPointer,
    sendInputIntent,
    sendPaste,
    interactInput,
    interactInputIntent,
    interactPaste,
    emitDisconnected: () => lifecycleHandler?.({ sessionId: SESSION.id, runtimeAttachGeneration: 1, state: 'closed', reason: 'error' }),
    setConnected,
    setViewActive,
    setViewVisible,
    setActivityPage,
    setDisplayMode,
    setActive,
    setFontSize,
    setFontFamily,
    setThemeColors,
    dispose: () => { dispose(); root.remove(); },
  };
}

async function waitForHistoryAttachment(runtime: ReturnType<typeof harness>): Promise<void> {
  await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
    ?.getAttribute('data-terminal-controller-epoch')).toBe('1'));
}

function orderedIntentCalls(runtime: ReturnType<typeof harness>): TerminalKeyInputIntent[] {
  return [
    ...runtime.sendInputIntent.mock.calls.map((call, index) => ({
      order: runtime.sendInputIntent.mock.invocationCallOrder[index] ?? Number.MAX_SAFE_INTEGER,
      intent: call[1],
    })),
    ...runtime.interactInputIntent.mock.calls.map((call, index) => ({
      order: runtime.interactInputIntent.mock.invocationCallOrder[index] ?? Number.MAX_SAFE_INTEGER,
      intent: call[3],
    })),
  ].sort((left, right) => left.order - right.order).map((call) => call.intent);
}

async function waitForPaint(): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function recordFixedTerminalPerformanceMetric(
  metric: string,
  samplesMs: readonly number[],
  limitMs: number,
): void {
  const sorted = [...samplesMs].sort((left, right) => left - right);
  const p95Ms = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? Number.POSITIVE_INFINITY;
  console.info('[terminal-fixed-performance]', JSON.stringify({
    metric,
    samples_ms: samplesMs,
    sample_count: samplesMs.length,
    p95_ms: p95Ms,
    limit_ms: limitMs,
  }));
  if (import.meta.env.VITE_REDEVEN_FIXED_PERF_GATE === '1') {
    expect(p95Ms).toBeLessThanOrEqual(limitMs);
  }
}

describe('TerminalSessionRuntime semantic-only surface', () => {
  const mounted: Array<ReturnType<typeof harness>> = [];

  it('uses the stream palette on attach and resyncs when control returns', async () => {
    const runtime = harness();
    mounted.push(runtime);
    await waitForHistoryAttachment(runtime);
    expect(runtime.updateColors).not.toHaveBeenCalled();
    runtime.emitController({ epoch: 2, isController: false, sessionId: SESSION.id });
    runtime.emitController({ epoch: 3, isController: true, sessionId: SESSION.id });
    await vi.waitFor(() => expect(runtime.updateColors).toHaveBeenCalledExactlyOnceWith(SESSION.id, 1, 3, { foreground: '#eeeeee', background: '#111111' }));
  });

  it('publishes a theme change made while the attachment is opening', async () => {
    let settle!: () => void;
    const runtime = harness({ attachSettlement: new Promise<void>(resolve => { settle = resolve; }) });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledOnce());
    runtime.setThemeColors({ foreground: '#abcdef', background: '#121212' });
    settle();
    await vi.waitFor(() => expect(runtime.updateColors).toHaveBeenCalledExactlyOnceWith(SESSION.id, 1, 1, { foreground: '#abcdef', background: '#121212' }));
  });

  it('syncs only the current controller palette without reconnecting on color failure', async () => {
    const runtime = harness({ controller: false });
    mounted.push(runtime);
    await waitForHistoryAttachment(runtime);
    runtime.setThemeColors({ foreground: '#333333', background: '#fafafa' });
    expect(runtime.updateColors).not.toHaveBeenCalled();
    runtime.updateColors.mockRejectedValueOnce(new Error('colors unavailable'));
    runtime.emitController({ epoch: 2, isController: true, sessionId: SESSION.id });
    await vi.waitFor(() => expect(runtime.updateColors).toHaveBeenCalledWith(SESSION.id, 1, 2, { foreground: '#333333', background: '#fafafa' }));
    runtime.setThemeColors({ foreground: '#111111', background: '#ffffff' });
    runtime.setThemeColors({ foreground: '#223344', background: '#eeeeee' });
    await vi.waitFor(() => expect(runtime.updateColors).toHaveBeenLastCalledWith(SESSION.id, 1, 2, { foreground: '#223344', background: '#eeeeee' }));
    expect(runtime.updateColors).toHaveBeenCalledTimes(2);
    expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(1);
    expect(runtime.sendInput).not.toHaveBeenCalled();
  });

  it('routes desktop and touch scrolling only to the current live application controller', async () => {
    const runtime = harness();
    mounted.push(runtime);
    const live = presentation(1, 'application');
    runtime.emitPresentation({ ...live, frame: { ...live.frame, bufferKind: 'alternate', wheelGeneration: 4 } });
    await waitForHistoryAttachment(runtime);
    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface]')!;
    const wheel = () => surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -2, deltaMode: 1, altKey: true }));
    wheel();
    expect(runtime.sendWheel).toHaveBeenCalledWith(SESSION.id, expect.objectContaining({ generation: 4, controllerEpoch: 1, modifiers: 4, steps: -2 }));
    expect(runtime.getViewport()?.getTouchScrollRuntime().scrollLines(3, { clientX: 60, clientY: 40 })).toBe(true);
    expect(runtime.sendWheel).toHaveBeenLastCalledWith(SESSION.id, expect.objectContaining({ generation: 4, steps: 3, modifiers: 0 }));
    const touch = runtime.getViewport()!.getTouchScrollRuntime();
    touch.resetGesture();
    for (const pixels of [4, -4]) touch.scrollPixels(pixels, { clientX: 60, clientY: 40 });
    expect(runtime.sendWheel).toHaveBeenCalledTimes(2);
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -80, deltaMode: 1 }));
    expect(runtime.sendWheel.mock.calls.slice(2).map(call => call[1].steps)).toEqual([-32, -32, -16]);
    runtime.emitController({ epoch: 2, isController: false, sessionId: SESSION.id });
    wheel();
    expect(runtime.sendWheel).toHaveBeenCalledTimes(5);
    expect(runtime.activate).not.toHaveBeenCalled();
    expect(runtime.sendInput).not.toHaveBeenCalled();
  });

  it('forwards primary drags only for a reporting application and leaves Shift selection local', async () => {
    const runtime = harness();
    mounted.push(runtime);
    const live = presentation(1, 'application');
    runtime.emitPresentation({ ...live, frame: { ...live.frame, bufferKind: 'alternate', wheelGeneration: 4, pointerReporting: true } });
    await waitForHistoryAttachment(runtime);
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('canvas')!;
    canvas.setPointerCapture = vi.fn();
    const dispatch = (type: string, shiftKey = false) => canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 11, button: 0,
      buttons: type === 'pointerup' ? 0 : 1, clientX: 30, clientY: 20, shiftKey,
    }));
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) dispatch(type);
    expect(runtime.sendPointer.mock.calls.map(([, intent]) => intent.action)).toEqual(['press', 'motion', 'release']);
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) dispatch(type, true);
    runtime.emitController({ epoch: 2, isController: false, sessionId: SESSION.id });
    dispatch('pointerdown');
    dispatch('pointerup');
    expect(runtime.sendPointer).toHaveBeenCalledTimes(3);
  });

  afterEach(() => {
    for (const item of mounted.splice(0)) item.dispose();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  for (const enabled of [true, false]) it('honors input-follow preference: ' + enabled, async () => {
    const runtime = harness({ followInput: enabled }); mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-frontier'));
    await waitForHistoryAttachment(runtime);
    const bar = runtime.root.querySelector<HTMLElement>('[data-floeterm-scrollbar]')!;
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('true'));
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('true');
    input.value = 'committed'; input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'committed', bubbles: true }));
    await vi.waitFor(() => expect([
      ...runtime.sendInput.mock.calls.map(([sessionId, data]) => [sessionId, data]),
      ...runtime.interactInput.mock.calls.map(([sessionId, , , data]) => [sessionId, data]),
    ]).toEqual([[SESSION.id, 'committed']]));
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe(enabled ? 'false' : 'true');
    expect(bar.tabIndex).toBe(0);
    expect(getComputedStyle(bar).cursor).toBe('default');
  });

  it('mounts one semantic canvas and applies only advancing atomic presentations', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'first'));

    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    expect(runtime.root.querySelectorAll('canvas')).toHaveLength(1);
    expect(runtime.root.querySelector('[data-terminal-semantic-canvas="true"]')).toBeInstanceOf(HTMLCanvasElement);
    expect(runtime.root.querySelector('[data-terminal-input-bridge="semantic"]')).toBeInstanceOf(HTMLTextAreaElement);
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('first');
    const scrollbar = runtime.root.querySelector<HTMLElement>('[role="scrollbar"]')!;
    expect(document.getElementById(scrollbar.getAttribute('aria-controls')!)).toBe(runtime.root.querySelector('[data-terminal-semantic-surface]'));
    const audit = await axe.run(runtime.root, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    expect(audit.violations.map(issue => issue.id)).toEqual([]);


    runtime.emitPresentation(presentation(3, 'latest'));
    runtime.emitPresentation(presentation(2, 'stale'));
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('latest');
    expect(runtime.getViewport()?.getVisibleScreenText()).not.toContain('stale');
    const runtimeElement = runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')!;
    expect(runtimeElement.dataset.terminalPresentationSequence).toBe('3');
    expect(runtimeElement.dataset.terminalFrameCols).toBe('80');
    expect(runtimeElement.dataset.terminalFrameRows).toBe('24');
  });

  it('does not let an observer reacquire controller ownership merely because output advances', async () => {
    const runtime = harness({ autoFocus: true });
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'controller-view'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-is-controller')).toBe('true'));
    runtime.activate.mockClear();

    runtime.emitController({ sessionId: SESSION.id, epoch: 2, isController: false });
    runtime.emitPresentation(presentation(2, 'observer-output'));
    await waitForPaint();

    expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-is-controller')).toBe('false');
    expect(runtime.activate).not.toHaveBeenCalled();
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('observer-output');
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
  });

  it('settles a silent shell when reveal samples a transient split between two identical layouts', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'static shell'));
    await waitForHistoryAttachment(runtime);
    await waitForPaint();
    const canvas = runtime.root.querySelector('canvas')!;
    const width = canvas.width;
    runtime.resizeWithEffectiveGeometry.mockClear();
    runtime.setViewVisible(false);
    runtime.root.style.width = '450px';
    runtime.setViewVisible(true);
    expect(canvas.width).toBeLessThan(width);
    runtime.root.style.width = '900px';
    await waitForPaint();
    expect(canvas.width).toBe(width);
    expect(canvas.style.visibility).toBe('visible');
    expect(runtime.resizeWithEffectiveGeometry).not.toHaveBeenCalled();
    expect(runtime.activate).not.toHaveBeenCalled();
  });

  it('restores a stationary controller when a sibling closes during a pending resize', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'stationary shell'));
    await waitForHistoryAttachment(runtime);
    await waitForPaint();
    const canvas = runtime.root.querySelector('canvas')!;
    const width = canvas.width;
    const size = runtime.getViewport()!.getDimensions();
    const captures: number[] = [];
    const observer = new ResizeObserver(() => captures.push(canvas.width - Math.round(canvas.clientWidth * Math.max(1, devicePixelRatio))));
    observer.observe(canvas);
    try {
      const resize = runtime.resizeWithEffectiveGeometry;
      resize.mockClear();
      let settle!: () => void;
      const apply = resize.getMockImplementation()!;
      resize.mockImplementationOnce(async (...args) => {
        await new Promise<void>((resolve) => { settle = resolve; });
        return apply(...args);
      });
      runtime.root.style.width = '450px';
      await vi.waitFor(() => expect(settle).toBeTypeOf('function'));
      expect(canvas.width).toBeLessThan(width);
      runtime.root.style.width = '900px';
      await vi.waitFor(() => expect(canvas.width).toBe(width));
      settle();
      await vi.waitFor(() => expect(resize).toHaveBeenCalledTimes(2));
      expect(resize).toHaveBeenLastCalledWith(SESSION.id, size.cols, size.rows);
      expect(runtime.getViewport()!.getDimensions()).toEqual(size);
      expect(runtime.activate).not.toHaveBeenCalled();
      expect(runtime.root.querySelector('canvas')).toBe(canvas);
      expect(captures.length).toBeGreaterThanOrEqual(2);
      expect(captures.every(delta => delta === 0)).toBe(true);
    } finally {
      observer.disconnect();
    }
  });

  it('keeps observer typography and viewport changes local until explicit activation', async () => {
    const runtime = harness({ autoFocus: true });
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'same canonical cells'));
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-is-controller')).toBe('true'));
    runtime.emitController({ sessionId: SESSION.id, epoch: 2, isController: false });
    await waitForPaint();
    runtime.resizeWithEffectiveGeometry.mockClear();
    runtime.activate.mockClear();
    runtime.setFontSize(20);
    runtime.setFontFamily('monospace');
    runtime.root.style.width = '450px';
    window.dispatchEvent(new Event('resize'));
    await waitForPaint();
    expect(runtime.resizeWithEffectiveGeometry).not.toHaveBeenCalled();
    expect(runtime.activate).not.toHaveBeenCalled();
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('same canonical cells');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-frame-cols')).toBe('80');
    await runtime.getViewport()?.activate();
    expect(runtime.activate).toHaveBeenCalledTimes(1);
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-is-controller')).toBe('true');
  });

  it('does not resize a controller from passive shared typography updates', async () => {
    const runtime = harness({ autoFocus: true });
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'shared preference'));
    await waitForHistoryAttachment(runtime);
    await waitForPaint();
    runtime.resizeWithEffectiveGeometry.mockClear();
    runtime.setFontSize(20);
    await waitForPaint();
    expect(runtime.resizeWithEffectiveGeometry).not.toHaveBeenCalled();
    runtime.getViewport()?.forceResize();
    await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry).toHaveBeenCalledTimes(1));
  });

  it('routes structured keys to the native intent channel while IME commits once as text', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'input'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;

    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    }));
    input.dispatchEvent(new KeyboardEvent('keyup', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    }));
    await vi.waitFor(() => expect(orderedIntentCalls(runtime)).toHaveLength(2));
    expect(orderedIntentCalls(runtime)).toEqual([
      expect.objectContaining({ kind: 'key', code: 'Enter', action: 'press' }),
      expect.objectContaining({ kind: 'key', code: 'Enter', action: 'release' }),
    ]);
    expect(runtime.sendInput).not.toHaveBeenCalled();

    input.focus();
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    input.dispatchEvent(new CompositionEvent('compositionupdate', { data: 'zhong', bubbles: true }));
    const preview = runtime.root.querySelector<HTMLElement>('[data-floeterm-preedit]');
    expect(preview?.textContent).toBe('zhong');
    expect(preview!.getBoundingClientRect().width).toBeGreaterThan(input.getBoundingClientRect().width);
    expect(runtime.sendInput).not.toHaveBeenCalled();
    expect(runtime.interactInput).not.toHaveBeenCalled();
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Process',
      code: 'KeyA',
      keyCode: 229,
      isComposing: true,
      bubbles: true,
      cancelable: true,
    }));
    input.dispatchEvent(new CompositionEvent('compositionend', { data: '中', bubbles: true }));
    expect(preview!.isConnected).toBe(false);
    await vi.waitFor(() => expect(
      runtime.sendInput.mock.calls.length + runtime.interactInput.mock.calls.length,
    ).toBe(1));
    expect([
      ...runtime.sendInput.mock.calls.map((call) => call[1]),
      ...runtime.interactInput.mock.calls.map((call) => call[3]),
    ]).toEqual(['中']);
    expect(orderedIntentCalls(runtime)).toHaveLength(2);
  });

  it('routes native copy and paste events through the renderer and semantic paste owner', async () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'copy-target'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForPaint();
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    Object.defineProperties(canvas, {
      setPointerCapture: { configurable: true, value: vi.fn() },
      hasPointerCapture: { configurable: true, value: vi.fn(() => true) },
      releasePointerCapture: { configurable: true, value: vi.fn() },
    });
    const bounds = canvas.getBoundingClientRect();
    const pointer = (type: string, x: number) => canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 7,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: x,
      clientY: bounds.top + 4,
      bubbles: true,
      cancelable: true,
    }));
    pointer('pointerdown', bounds.left + 2);
    pointer('pointermove', bounds.left + 20);
    pointer('pointerup', bounds.left + 20);
    expect(runtime.getViewport()?.getSelectionText()).toContain('copy-target');

    const keydown = new KeyboardEvent('keydown', {
      key: 'c',
      code: 'KeyC',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(keydown);
    const setData = vi.fn();
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(copy, 'clipboardData', { value: { setData } });
    if (!keydown.defaultPrevented) input.dispatchEvent(copy);
    await Promise.resolve();

    expect(keydown.defaultPrevented).toBe(false);
    expect(copy.defaultPrevented).toBe(true);
    expect(setData).toHaveBeenCalledWith('text/plain', 'copy-target');

    const pasteKeydown = new KeyboardEvent('keydown', {
      key: 'v',
      code: 'KeyV',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(pasteKeydown);
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: vi.fn(() => '粘贴🙂') },
    });
    if (!pasteKeydown.defaultPrevented) input.dispatchEvent(paste);

    await vi.waitFor(() => expect(runtime.sendPaste).toHaveBeenCalledOnce());
    expect(pasteKeydown.defaultPrevented).toBe(false);
    expect(runtime.sendPaste).toHaveBeenCalledWith(SESSION.id, '粘贴🙂');
    expect(runtime.sendInput).not.toHaveBeenCalled();
    expect(paste.defaultPrevented).toBe(true);
  });

  it('keeps a captured drag selectable when the pointer jumps beyond the canvas edge', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'outside-edge-selection', 24, 2));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    Object.defineProperties(canvas, {
      setPointerCapture: { configurable: true, value: setPointerCapture },
      hasPointerCapture: { configurable: true, value: vi.fn(() => true) },
      releasePointerCapture: { configurable: true, value: releasePointerCapture },
    });
    const bounds = canvas.getBoundingClientRect();
    const pointer = (type: 'pointerdown' | 'pointermove' | 'pointerup', x: number) => canvas.dispatchEvent(new PointerEvent(type, {
      pointerId: 11,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: x,
      clientY: bounds.top + 4,
      bubbles: true,
      cancelable: true,
    }));

    pointer('pointerdown', bounds.left + 2);
    pointer('pointermove', bounds.right + 200);
    pointer('pointerup', bounds.right + 200);

    expect(setPointerCapture).toHaveBeenCalledWith(11);
    expect(releasePointerCapture).toHaveBeenCalledWith(11);
    expect(runtime.getViewport()?.getSelectionText()).toContain('outside-edge-selection');

    const setData = vi.fn();
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(copy, 'clipboardData', { value: { setData } });
    input.dispatchEvent(copy);

    expect(copy.defaultPrevented).toBe(true);
    expect(setData).toHaveBeenCalledWith('text/plain', 'outside-edge-selection');
  });

  it('keeps a click selection-free, selects words and rows on repeated clicks, and preserves drag selection', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'click-target'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    Object.defineProperties(canvas, {
      setPointerCapture: { configurable: true, value: vi.fn() },
      hasPointerCapture: { configurable: true, value: vi.fn(() => true) },
      releasePointerCapture: { configurable: true, value: vi.fn() },
    });
    const bounds = canvas.getBoundingClientRect();
    const pointer = (type: string, x: number, pointerId: number) => canvas.dispatchEvent(new PointerEvent(type, {
      pointerId,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: x,
      clientY: bounds.top + 4,
      bubbles: true,
      cancelable: true,
    }));

    pointer('pointerdown', bounds.left + 2, 8);
    pointer('pointerup', bounds.left + 2, 8);
    expect(runtime.getViewport()?.hasSelection()).toBe(false);
    expect(runtime.getViewport()?.getSelectionText()).toBe('');

    canvas.dispatchEvent(new MouseEvent('click', {
      detail: 2,
      clientX: bounds.left + 2,
      clientY: bounds.top + 4,
      bubbles: true,
      cancelable: true,
    }));
    expect(runtime.getViewport()?.getSelectionText()).toBe('click-target');

    canvas.dispatchEvent(new MouseEvent('click', {
      detail: 3,
      clientX: bounds.left + 2,
      clientY: bounds.top + 4,
      bubbles: true,
      cancelable: true,
    }));
    expect(runtime.getViewport()?.getSelectionText()).toBe('click-target');

    pointer('pointerdown', bounds.left + 2, 9);
    pointer('pointermove', bounds.left + 20, 9);
    pointer('pointerup', bounds.left + 20, 9);
    expect(runtime.getViewport()?.getSelectionText()).toContain('click-target');
  });

  it('sends observer input with measured geometry without waiting for activation settlement', async () => {
    const runtime = harness({ controller: false });
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'observer'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());

    let settleActivation!: () => void;
    const activationSettlement = new Promise<void>((resolve) => {
      settleActivation = resolve;
    });
    runtime.activate.mockImplementationOnce(async (_sessionId, cols, rows) => {
      await activationSettlement;
      return {
        runtimeAttachGeneration: 1,
        requested: { cols, rows },
        effective: {
          generation: 2,
          presentationSequence: 2,
          cols,
          rows,
        },
        controller: { epoch: 2, isController: true },
      };
    });

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    Object.defineProperties(canvas, {
      setPointerCapture: { configurable: true, value: vi.fn() },
      hasPointerCapture: { configurable: true, value: vi.fn(() => true) },
      releasePointerCapture: { configurable: true, value: vi.fn() },
    });
    const bounds = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new PointerEvent('pointerdown', {
      pointerId: 10,
      button: 0,
      buttons: 1,
      clientX: bounds.left + 2,
      clientY: bounds.top + 4,
      bubbles: true,
      cancelable: true,
    }));

    await vi.waitFor(() => expect(runtime.activate).toHaveBeenCalledOnce());
    expect(document.activeElement).toBe(input);
    expect(runtime.activate).toHaveBeenCalledWith(
      SESSION.id,
      expect.any(Number),
      expect.any(Number),
    );
    input.value = 'x';
    input.dispatchEvent(new InputEvent('input', {
      inputType: 'insertText',
      data: 'x',
      bubbles: true,
    }));
    input.value = 'y';
    input.dispatchEvent(new InputEvent('input', {
      inputType: 'insertText',
      data: 'y',
      bubbles: true,
    }));
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    }));
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'paste' } });
    input.dispatchEvent(paste);
    await vi.waitFor(() => expect(runtime.interactInput).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(runtime.interactInputIntent).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(runtime.interactPaste).toHaveBeenCalledOnce());
    expect(runtime.interactInput.mock.calls).toEqual([
      [SESSION.id, expect.any(Number), expect.any(Number), 'x'],
      [SESSION.id, expect.any(Number), expect.any(Number), 'y'],
    ]);
    expect(runtime.interactInputIntent).toHaveBeenCalledWith(
      SESSION.id,
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ kind: 'key', code: 'Enter', action: 'press' }),
    );
    expect(runtime.interactPaste).toHaveBeenCalledWith(
      SESSION.id,
      expect.any(Number),
      expect.any(Number),
      'paste',
    );
    expect(runtime.sendInput).not.toHaveBeenCalled();
    expect(runtime.sendInputIntent).not.toHaveBeenCalled();
    expect(runtime.sendPaste).not.toHaveBeenCalled();

    settleActivation();
    await vi.waitFor(() => expect(runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')
      ?.dataset.terminalIsController).toBe('true'));
    const runtimeElement = runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')!;
    expect(runtimeElement.dataset.terminalControllerEpoch).toBe('2');
    expect(runtimeElement.dataset.terminalIsController).toBe('true');
  });

  it('keeps a live controller at the minimum grid through a tiny viewport and restores its size', async () => {
    const runtime = harness({ controller: false });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface]')!;
    const original = surface.style.cssText;
    Object.assign(surface.style, { width: '100px', height: '48px' });
    await runtime.getViewport()!.activate();
    expect(runtime.activate).toHaveBeenCalledWith(SESSION.id, 20, 5);
    surface.style.cssText = original;
    runtime.getViewport()!.forceResize();
    await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry.mock.calls.at(-1)?.[1]).toBeGreaterThan(20));
    expect(runtime.attachWithPresentation).toHaveBeenCalledOnce();
  });

  it('measures controller geometry from the host content box instead of a workbench transform', async () => {
    const runtime = harness({ controller: false });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    surface.style.transformOrigin = 'top left';
    surface.style.transform = 'scale(0.45)';
    const cellWidth = Number(canvas.dataset.terminalCellWidth);
    const cellHeight = Number(canvas.dataset.terminalCellHeight);
    const expectedCols = Math.floor(surface.clientWidth / cellWidth);
    const expectedRows = Math.floor(surface.clientHeight / cellHeight);
    expect(surface.getBoundingClientRect().width).toBeLessThan(surface.clientWidth);

    runtime.activate.mockClear();
    await runtime.getViewport()!.activate();

    expect(runtime.activate).toHaveBeenCalledWith(SESSION.id, expectedCols, expectedRows);
  });

  it('focuses a selected view immediately while explicit activation settles', async () => {
    const runtime = harness({ controller: false, autoFocus: true });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const runtimeElement = runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')!;
    await vi.waitFor(() => expect(runtimeElement.dataset.terminalControllerEpoch).toBe('1'));

    let settleActivation!: () => void;
    const activationSettlement = new Promise<void>((resolve) => {
      settleActivation = resolve;
    });
    runtime.activate.mockImplementationOnce(async (_sessionId, cols, rows) => {
      await activationSettlement;
      return {
        runtimeAttachGeneration: 1,
        requested: { cols, rows },
        effective: {
          generation: 2,
          presentationSequence: 2,
          cols,
          rows,
        },
        controller: { epoch: 2, isController: true },
      };
    });

    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    runtime.emitPresentation(presentation(1, 'selected-observer'));
    await vi.waitFor(() => expect(runtime.activate).toHaveBeenCalledOnce());
    expect(document.activeElement).toBe(input);

    settleActivation();
    await vi.waitFor(() => expect(runtimeElement.dataset.terminalIsController).toBe('true'));
  });

  it('shares one in-flight attachment across concurrent activation requests', async () => {
    let settleAttach!: () => void;
    const attachSettlement = new Promise<void>((resolve) => {
      settleAttach = resolve;
    });
    const runtime = harness({ controller: false, attachSettlement });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledOnce());

    const first = runtime.getViewport()!.activate();
    const second = runtime.getViewport()!.activate();
    await Promise.resolve();
    expect(runtime.attachWithPresentation).toHaveBeenCalledOnce();
    expect(runtime.activate).not.toHaveBeenCalled();

    settleAttach();
    await Promise.all([first, second]);
    expect(runtime.attachWithPresentation).toHaveBeenCalledOnce();
    expect(runtime.activate).toHaveBeenCalledOnce();
  });

  it.each([new ProtocolNotConnectedError(), new SessionError('closed')])('retains the terminal and retries attachment without a false permanent failure: %s', async failure => {
    const runtime = harness(); mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledOnce());
    runtime.emitPresentation(presentation(1, 'retained work'));
    await waitForPaint();
    runtime.setConnected(false);
    runtime.emitDisconnected();
    await waitForPaint();
    runtime.attachWithPresentation.mockRejectedValueOnce(failure);
    runtime.setConnected(true);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(3));
    expect(runtime.statuses.some(status => status.state === 'blocking')).toBe(false);
    expect(runtime.sendInput).not.toHaveBeenCalled();
    expect(runtime.interactInput).not.toHaveBeenCalled();
    expect(runtime.root.querySelector('[data-terminal-semantic-error="true"]')).toBeNull();
  });

  it('discards queued terminal input across a disconnected attachment without replay', async () => {
    const runtime = harness({ controller: false }); mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'retained work'));
    await waitForPaint();
    let finish!: () => void;
    runtime.interactInput.mockImplementationOnce(() => new Promise<undefined>(resolve => { finish = () => resolve(undefined); }));
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    const type = (value: string) => { input.value = value; input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: value, bubbles: true })); };
    type('first');
    await vi.waitFor(() => expect(runtime.interactInput).toHaveBeenCalledOnce());
    type('queued');
    runtime.setConnected(false); runtime.emitDisconnected(); await waitForPaint();
    runtime.setConnected(true);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(2));
    finish(); await waitForPaint();
    expect(runtime.interactInput).toHaveBeenCalledOnce();
    expect(runtime.sendInput).not.toHaveBeenCalled();
  });

  it('does not take controller ownership after focus leaves a pending attachment', async () => {
    let settle!: () => void;
    const runtime = harness({ controller: false, attachSettlement: new Promise<void>(resolve => { settle = resolve; }) });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const activation = runtime.getViewport()!.activate();
    runtime.setActive(false);
    settle();
    await activation;
    expect(runtime.activate).not.toHaveBeenCalled();
  });

  it('keeps unclassified attachment failures blocking instead of silently retrying', async () => {
    const runtime = harness(); mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledOnce());
    await waitForPaint();
    runtime.setConnected(false);
    runtime.emitDisconnected();
    await waitForPaint();
    runtime.attachWithPresentation.mockRejectedValueOnce(new Error('invalid terminal frame'));
    runtime.setConnected(true);
    await vi.waitFor(() => expect(runtime.statuses.at(-1)).toMatchObject({ state: 'blocking', failureCode: 'terminal_attach_failed', retryable: false }));
    expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(2);
    expect(runtime.sendInput).not.toHaveBeenCalled();
    runtime.getViewport()!.forceResize();
    await expect(runtime.getViewport()!.activate()).rejects.toThrow('invalid terminal frame');
    expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(2);
    expect(runtime.statuses.at(-1)?.failureCode).toBe('terminal_attach_failed');
    expect(runtime.root.querySelector('[data-terminal-semantic-error]')?.textContent).toContain('invalid terminal frame');
  });

  it('fails closed when a geometry-bound interaction is rejected', async () => {
    const runtime = harness({ controller: false });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    runtime.interactInput.mockRejectedValueOnce(new Error('terminal interaction rejected'));

    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    input.value = 'must-not-write';
    input.dispatchEvent(new InputEvent('input', {
      inputType: 'insertText',
      data: 'must-not-write',
      bubbles: true,
    }));

    await vi.waitFor(() => expect(runtime.interactInput).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(runtime.statuses.at(-1)).toMatchObject({
      state: 'blocking',
      failureCode: 'terminal_input_failed',
      retryable: false,
    }));
    expect(runtime.sendInput).not.toHaveBeenCalled();
    expect(runtime.root.querySelector('[data-terminal-semantic-error="true"]')?.textContent)
      .toContain('terminal interaction rejected');
  });

  it('routes Ctrl+C to the native intent channel when the terminal has no selection', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'interrupt'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    input.focus();

    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'C',
      code: 'KeyC',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));
    input.dispatchEvent(new KeyboardEvent('keyup', {
      key: 'C',
      code: 'KeyC',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));

    await vi.waitFor(() => expect(orderedIntentCalls(runtime)).toHaveLength(2));
    expect(orderedIntentCalls(runtime)).toEqual([
      expect.objectContaining({
        kind: 'key',
        code: 'KeyC',
        text: 'c',
        action: 'press',
        modifiers: expect.objectContaining({ control: true }),
      }),
      expect.objectContaining({
        kind: 'key',
        code: 'KeyC',
        text: 'c',
        action: 'release',
        modifiers: expect.objectContaining({ control: true }),
      }),
    ]);
    expect(runtime.sendInput).not.toHaveBeenCalled();
  });

  it('routes common shell editing shortcuts to the native intent channel exactly once', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'shell-shortcuts'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    input.focus();

    const shortcuts = [
      { key: 'a', code: 'KeyA', ctrlKey: true },
      { key: 'd', code: 'KeyD', ctrlKey: true },
      { key: 'e', code: 'KeyE', ctrlKey: true },
      { key: 'h', code: 'KeyH', ctrlKey: true },
      { key: 'k', code: 'KeyK', ctrlKey: true },
      { key: 'l', code: 'KeyL', ctrlKey: true },
      { key: 'p', code: 'KeyP', ctrlKey: true },
      { key: 'r', code: 'KeyR', ctrlKey: true },
      { key: 'u', code: 'KeyU', ctrlKey: true },
      { key: 'w', code: 'KeyW', ctrlKey: true },
      { key: 'z', code: 'KeyZ', ctrlKey: true },
      { key: 'b', code: 'KeyB', altKey: true },
      { key: 'f', code: 'KeyF', altKey: true },
      { key: 'ArrowLeft', code: 'ArrowLeft', ctrlKey: true },
      { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true },
      { key: ' ', code: 'Space', ctrlKey: true },
      { key: '\\', code: 'Backslash', ctrlKey: true },
      { key: ']', code: 'BracketRight', ctrlKey: true },
      { key: '^', code: 'Digit6', ctrlKey: true, shiftKey: true },
      { key: '_', code: 'Minus', ctrlKey: true, shiftKey: true },
      { key: 'Home', code: 'Home' },
      { key: 'End', code: 'End' },
      { key: 'Delete', code: 'Delete' },
      { key: 'Tab', code: 'Tab', shiftKey: true },
    ] as const;

    for (const shortcut of shortcuts) {
      const before = orderedIntentCalls(runtime).length;
      for (const type of ['keydown', 'keyup'] as const) {
        input.dispatchEvent(new KeyboardEvent(type, {
          ...shortcut,
          bubbles: true,
          cancelable: true,
        }));
      }
      await vi.waitFor(() => expect(orderedIntentCalls(runtime)).toHaveLength(before + 2));
      expect(orderedIntentCalls(runtime).slice(before)).toEqual([
        expect.objectContaining({ kind: 'key', code: shortcut.code, action: 'press' }),
        expect.objectContaining({ kind: 'key', code: shortcut.code, action: 'release' }),
      ]);
    }
    expect(runtime.sendInput).not.toHaveBeenCalled();
  });

  it('renders a published inverse cell as the Pi-style software cursor without inventing a VT cursor', async () => {
    const runtime = harness();
    mounted.push(runtime);
    const value = presentation(1, 'P');
    value.frame.cursor.visible = false;
    value.frame.rows[0]!.cells[0] = { text: 'P', width: 1, style: { inverse: true } };
    runtime.emitPresentation(value);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const context = canvas.getContext('2d')!;
    const cellWidthCssPx = Number(canvas.dataset.terminalCellWidth);
    const dpr = canvas.width / canvas.getBoundingClientRect().width;
    const inverseBackground = context.getImageData(Math.max(0, Math.round(dpr)), Math.max(0, Math.round(dpr)), 1, 1).data;
    const normalBackground = context.getImageData(
      Math.max(0, Math.round((cellWidthCssPx + 1) * dpr)),
      Math.max(0, Math.round(dpr)),
      1,
      1,
    ).data;

    expect(inverseBackground[0] + inverseBackground[1] + inverseBackground[2])
      .toBeGreaterThan(normalBackground[0] + normalBackground[1] + normalBackground[2]);
    expect(runtime.getViewport()?.getPresentation()?.frame.cursor.visible).toBe(false);
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('P');
  });

  it('keeps inactive observer views read-only across text and structured input', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'observer'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    runtime.setViewActive(false);
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;

    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    }));
    input.value = 'blocked';
    input.dispatchEvent(new InputEvent('beforeinput', {
      data: 'blocked',
      inputType: 'insertText',
      bubbles: true,
      cancelable: true,
    }));
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'blocked paste' } });
    input.dispatchEvent(paste);

    expect(runtime.sendInputIntent).not.toHaveBeenCalled();
    expect(runtime.sendInput).not.toHaveBeenCalled();
    expect(runtime.sendPaste).not.toHaveBeenCalled();
    expect(runtime.interactInputIntent).not.toHaveBeenCalled();
    expect(runtime.interactInput).not.toHaveBeenCalled();
    expect(runtime.interactPaste).not.toHaveBeenCalled();
  });

  it('does not reclaim controller ownership when a hidden display mode receives a Presentation', async () => {
    const runtime = harness({ controller: false, autoFocus: true });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    runtime.setViewActive(false);
    runtime.activate.mockClear();

    runtime.emitPresentation(presentation(2, 'hidden-peer-update'));
    await Promise.resolve();

    expect(runtime.activate).not.toHaveBeenCalled();
  });

  it('starts a fresh attachment when a split reconnects before the previous attach settles', async () => {
    let settle!: () => void;
    const runtime = harness({ splitVisible: true, attachSettlement: new Promise<void>(resolve => { settle = resolve; }) });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledOnce());
    runtime.setConnected(false);
    runtime.setConnected(true);
    try {
      await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(2));
    } finally {
      settle();
    }
    await waitForPaint();
    expect(runtime.root.querySelector('[data-terminal-is-controller="true"]')).not.toBeNull();
    expect(runtime.sendInput).not.toHaveBeenCalled();
  });

  it('announces readiness once per load while forwarding every advancing frame to a live preview', async () => {
    const runtime = harness({ splitVisible: true });
    mounted.push(runtime);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledOnce());
    for (let i = 1; i <= 32; i++) runtime.emitPresentation(presentation(i, 'live ' + i));
    runtime.emitPresentation(presentation(31, 'stale'));
    expect(runtime.interactive).toHaveBeenCalledExactlyOnceWith(SESSION.id);
    expect(runtime.frames).toHaveBeenCalledTimes(32);
    runtime.setConnected(false);
    runtime.emitDisconnected();
    await waitForPaint();
    runtime.setConnected(true);
    await vi.waitFor(() => expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(2));
    runtime.emitPresentation(presentation(33, 'reconnected'));
    runtime.emitPresentation(presentation(34, 'current'));
    expect(runtime.interactive).toHaveBeenCalledTimes(2);
    expect(runtime.frames.mock.calls.map(([frame]) => frame.sequence)).toEqual(Array.from({ length: 34 }, (_, i) => i + 1));
  });

  it('commits the first visible frame even when an embedded browser defers animation frames', () => {
    const runtime = harness({ splitVisible: true, controller: false });
    mounted.push(runtime);
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas]')!;
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 123456);
    try {
      runtime.emitPresentation(presentation(1, 'quiet workbench'));
      expect(canvas.style.visibility).toBe('visible');
      expect(runtime.root.querySelector('.redeven-terminal-loading-curtain')).toBeNull();
    } finally {
      raf.mockRestore();
    }
  });

  it('covers a cold pane through the gap between presentation and first paint', async () => {
    const runtime = harness();
    mounted.push(runtime);
    const curtain = () => runtime.root.querySelector('.redeven-terminal-loading-curtain');
    expect(curtain()).not.toBeNull();
    runtime.emitPresentation(presentation(1, 'first paint'));
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas]')!;
    if (canvas.style.visibility === 'hidden') expect(curtain()).not.toBeNull();
    await vi.waitFor(() => expect(canvas.style.visibility).toBe('visible'));
    expect(curtain()).toBeNull();
  });

  it('paints an unfocused visible split while rejecting its keyboard input', async () => {
    const runtime = harness({ splitVisible: true, controller: false });
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'visible split'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    runtime.setActive(false);
    await waitForPaint();
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    expect(canvas.style.visibility).toBe('visible');
    runtime.emitPresentation(presentation(2, 'background output'));
    await waitForPaint();
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('background output');
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    expect(runtime.sendInputIntent).not.toHaveBeenCalled();
    expect(runtime.interactInputIntent).not.toHaveBeenCalled();
    runtime.setViewVisible(false);
    await vi.waitFor(() => expect(canvas.style.visibility).toBe('hidden'));
  });

  it('never exposes a keep-mounted canvas with stale backing while its tab is inactive', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'switch-safe'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    runtime.setActive(false);
    await vi.waitFor(() => expect(canvas.style.visibility).toBe('hidden'));

    runtime.setActive(true);
    await vi.waitFor(() => expect(canvas.style.visibility).toBe('visible'));
    const bounds = canvas.getBoundingClientRect();
    expect(canvas.width).toBe(Math.round(bounds.width * window.devicePixelRatio));
    expect(canvas.height).toBe(Math.round(bounds.height * window.devicePixelRatio));
    expect(runtime.root.querySelectorAll('[data-terminal-semantic-canvas="true"]')).toHaveLength(1);
  });

  it('paints a returning view before deferred activation without claiming focus or control', async () => {
    const runtime = harness({ controller: false, autoFocus: true });
    mounted.push(runtime);
    runtime.setViewActive(false);
    runtime.setViewVisible(false);
    runtime.emitPresentation(presentation(1, 'retained-activity-content'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForPaint();
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const input = runtime.root.querySelector('textarea')!;
    input.blur();
    runtime.activate.mockClear();

    runtime.setViewVisible(true);
    await Promise.resolve();
    expect(canvas.style.visibility).toBe('visible');
    expect(canvas.getContext('2d')!.getImageData(1, 1, 1, 1).data[3]).toBe(255);
    expect(runtime.root.querySelector('[data-terminal-semantic-canvas="true"]')).toBe(canvas);
    expect(document.activeElement).not.toBe(input);
    expect(runtime.activate).not.toHaveBeenCalled();

    runtime.setViewActive(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
    expect(runtime.activate).toHaveBeenCalledOnce();
  });

  it('keeps the real nested Activity and display-mode stacks painted without reattaching', async () => {
    const runtime = harness({ activityStack: true });
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'nested-activity-content'));
    await waitForHistoryAttachment(runtime);
    await waitForPaint();
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')!;
    const attachmentCount = runtime.attachWithPresentation.mock.calls.length;
    expect(canvas.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(canvas.style.visibility).toBe('visible');

    for (let index = 0; index < 10; index += 1) {
      runtime.setActivityPage('files');
      await waitForPaint();
      expect(canvas.style.visibility).toBe('hidden');
      runtime.setActivityPage('terminal');
      await Promise.resolve();
      expect(surface.dataset.terminalViewActive).toBe('false');
      expect(canvas.style.visibility, `Activity switch ${index}`).toBe('visible');
      expect(canvas.getContext('2d')!.getImageData(1, 1, 1, 1).data[3]).toBe(255);
      await waitForPaint();
    }
    runtime.setDisplayMode('workbench');
    await waitForPaint();
    expect(canvas.style.visibility).toBe('hidden');
    runtime.setDisplayMode('activity');
    await Promise.resolve();
    expect(canvas.style.visibility).toBe('visible');
    expect(runtime.root.querySelector('[data-terminal-semantic-canvas="true"]')).toBe(canvas);
    expect(runtime.attachWithPresentation).toHaveBeenCalledTimes(attachmentCount);
  });

  it('keeps three zero-sized keep-mounted tabs paint-safe across fifty DPR-aware switches', async () => {
    const runtimes = [harness(), harness(), harness()];
    mounted.push(...runtimes);
    runtimes.forEach((runtime, index) => runtime.emitPresentation(
      presentation(index + 1, `tab-${index + 1}`),
    ));
    await vi.waitFor(() => runtimes.forEach((runtime) => expect(runtime.getViewport()).not.toBeNull()));
    await waitForPaint();

    const canvases = runtimes.map((runtime) => (
      runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!
    ));
    const cellMetrics = canvases.map((canvas) => ({
      width: canvas.dataset.terminalCellWidth,
      height: canvas.dataset.terminalCellHeight,
    }));
    const originalDpr = window.devicePixelRatio;
    try {
      runtimes.forEach((runtime) => {
        runtime.setActive(false);
        runtime.root.style.width = '0px';
        runtime.root.style.height = '0px';
      });
      await Promise.resolve();
      for (let switchIndex = 0; switchIndex < 50; switchIndex += 1) {
        const selected = switchIndex % runtimes.length;
        const dpr = [1, 1.5, 2][switchIndex % 3]!;
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
        runtimes.forEach((runtime, index) => {
          if (index === selected) return;
          runtime.setActive(false);
          runtime.root.style.width = '0px';
          runtime.root.style.height = '0px';
        });
        runtimes[selected]!.root.style.width = '900px';
        runtimes[selected]!.root.style.height = '540px';
        runtimes[selected]!.setActive(true);

        await Promise.resolve();
        const assertCommittedFrame = (requireVisible: boolean) => {
          runtimes.forEach((runtime, index) => {
            const canvas = canvases[index]!;
            expect(runtime.root.querySelectorAll('[data-terminal-semantic-canvas="true"]')).toHaveLength(1);
            expect(runtime.root.querySelector('[data-terminal-semantic-canvas="true"]')).toBe(canvas);
            if (index !== selected) {
              expect(canvas.style.visibility).toBe('hidden');
              return;
            }
            const bounds = canvas.getBoundingClientRect();
            expect(bounds.width).toBeGreaterThan(0);
            expect(bounds.height).toBeGreaterThan(0);
            if (requireVisible) {
              expect(canvas.style.visibility, JSON.stringify({
                switchIndex,
                selected,
                index,
                dpr,
                sessionActive: runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')
                  ?.dataset.terminalSessionActive,
                viewActive: runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')
                  ?.dataset.terminalViewActive,
                visibilityCommit: canvas.dataset.terminalVisibilityCommit,
                semanticError: runtime.root.querySelector('[data-terminal-semantic-error="true"]')?.textContent,
                rootRect: runtime.root.getBoundingClientRect().toJSON(),
                rootStyle: {
                  position: getComputedStyle(runtime.root).position,
                  width: getComputedStyle(runtime.root).width,
                  height: getComputedStyle(runtime.root).height,
                },
                hostClient: {
                  width: canvas.parentElement?.clientWidth,
                  height: canvas.parentElement?.clientHeight,
                },
                bounds: { width: bounds.width, height: bounds.height },
                backing: { width: canvas.width, height: canvas.height },
              })).toBe('visible');
            } else {
              expect(['hidden', 'visible']).toContain(canvas.style.visibility);
              if (canvas.style.visibility === 'hidden') {
                const surface = canvas.parentElement!;
                expect(getComputedStyle(surface).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
                return;
              }
            }
            expect(canvas.width).toBe(Math.round(bounds.width * dpr));
            expect(canvas.height).toBe(Math.round(bounds.height * dpr));
            expect(canvas.dataset.terminalCellWidth).toBe(cellMetrics[index]!.width);
            expect(canvas.dataset.terminalCellHeight).toBe(cellMetrics[index]!.height);
          });
        };
        assertCommittedFrame(false);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        assertCommittedFrame(false);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        assertCommittedFrame(true);
      }
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: originalDpr });
    }
  });

  it('projects actor-owned semantic history without creating a browser parser', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'current'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry).toHaveBeenCalled());
    await waitForPaint();

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));
    await vi.waitFor(() => expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker'));
    expect(runtime.semanticHistory.mock.calls.length).toBeLessThanOrEqual(2);
    expect(runtime.semanticHistory.mock.calls[0]?.[1]).toMatchObject({ direction: 'end', lane: 'viewport' });
    expect(runtime.root.querySelectorAll('canvas')).toHaveLength(1);
    expect(runtime.root.querySelector('[data-floeterm-scrollbar]')?.getAttribute('data-visible')).toBe('true');
    const runtimeElement = runtime.root.querySelector<HTMLElement>('[data-terminal-runtime-session]')!;
    expect(runtimeElement.dataset.terminalLastWheelSequence).toBe('1');
    expect(Number(runtimeElement.dataset.terminalLastWheelToRenderMs)).toBeGreaterThanOrEqual(0);
    expect(Number(runtimeElement.dataset.terminalLastRenderDurationMs)).toBeGreaterThanOrEqual(0);
    expect(runtimeElement.dataset.terminalLastProjectionRendered).toBe('true');
  });

  it('reuses a validated history window for the first scroll after returning to a static terminal', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'static-live'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry).toHaveBeenCalled());
    await waitForPaint();

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-history-projected')).toBe('true'));
    const warmRequestCount = runtime.semanticHistory.mock.calls.length;

    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 10_000 }));
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-history-projected')).toBe('false'));

    runtime.setViewActive(false);
    await vi.waitFor(() => expect(canvas.dataset.terminalVisibilityCommit).toBe('hidden'));
    runtime.setViewActive(true);
    await vi.waitFor(() => expect(canvas.dataset.terminalVisibilityCommit).toBe('visible'));

    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-history-projected')).toBe('true'));

    expect(runtime.semanticHistory).toHaveBeenCalledTimes(warmRequestCount);
    expect(runtime.root.querySelector('[data-terminal-semantic-history-error="true"]')).toBeNull();
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');
  });

  it('projects only complete canonical history viewports', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'wide-live', 103, 37));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry).toHaveBeenCalled());
    await waitForPaint();
    runtime.semanticHistory.mockImplementation(async (_sessionId, request) => historyViewport({
      offset: 0,
      width: 103,
      height: request.windowRows ?? request.viewportRows,
      totalRows: 77,
      screenStartOffset: 77 - (request.windowRows ?? request.viewportRows),
      text: 'full-history-marker',
      ...(request.windowRows === undefined ? {} : { window: true }),
      fillText: request.windowRows !== undefined,
    }));

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));

    await vi.waitFor(() => expect(runtime.getViewport()?.getVisibleScreenText()).toContain('full-history-marker'));
    expect(runtime.semanticHistory.mock.calls.length).toBeLessThanOrEqual(2);
    expect(runtime.semanticHistory.mock.calls.every((call) => call[1].viewportRows >= 37)).toBe(true);
    expect(runtime.semanticHistory.mock.calls.every((call) => !('limit' in call[1]))).toBe(true);
    expect(runtime.semanticHistory.mock.calls[0]?.[1]).toMatchObject({
      direction: 'end',
      lane: 'viewport',
      windowRows: 77,
    });
    expect(runtime.getViewport()?.getTerminalInfo()).toMatchObject({ cols: 103, rows: 37 });
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('full-history-marker');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('true');
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
  });

  it('seeks a million-row history rail directly and keeps the latest target under latency', async () => {
    const runtime = harness();
    mounted.push(runtime);
    const screenStartOffset = 1_000_000;
    const live = presentation(1, 'million-row-live');
    runtime.emitPresentation({
      ...live,
      frame: {
        ...live.frame,
        history: { revision: 1, totalRows: screenStartOffset + 24, screenStartOffset },
      },
    });
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    runtime.semanticHistory.mockImplementation(async (_sessionId, request) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const totalRows = screenStartOffset + 24;
      const responseRows = request.windowRows ?? request.viewportRows;
      const maximumOffset = totalRows - responseRows;
      const offset = Math.max(0, Math.min(
        maximumOffset,
        request.targetOffset ?? request.offset ?? maximumOffset,
      ));
      return historyViewport({
        offset,
        height: responseRows,
        totalRows,
        screenStartOffset: totalRows - responseRows,
        anchor: 'million-row-frontier',
        snapshotId: 'million-row-snapshot',
        ...(request.windowRows === undefined ? {} : { window: true }),
        fillText: request.windowRows !== undefined,
      });
    });

    const scrollbar = runtime.root.querySelector<HTMLElement>('[data-floeterm-scrollbar]')!;
    const thumb = scrollbar.querySelector<HTMLElement>('[data-floeterm-scrollbar-thumb]')!;
    const trackBounds = scrollbar.getBoundingClientRect();
    const thumbBounds = thumb.getBoundingClientRect();
    scrollbar.setPointerCapture = vi.fn();
    scrollbar.hasPointerCapture = () => false;
    thumb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 44, clientY: thumbBounds.top + thumbBounds.height / 2 }));
    const targetY = (fraction: number) => trackBounds.top + thumbBounds.height / 2 + fraction * (trackBounds.height - thumbBounds.height);
    scrollbar.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 44, clientY: targetY(0.25) }));
    await new Promise(requestAnimationFrame);
    scrollbar.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 44, clientY: targetY(0.75) }));
    scrollbar.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 44, clientY: targetY(0.75) }));

    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-history-offset')).toBe('750000'), { timeout: 3_000 });
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')
      ?.getAttribute('data-terminal-history-busy')).toBe('false'), { timeout: 3_000 });
    expect(runtime.semanticHistory.mock.calls.length).toBeLessThanOrEqual(3);
    expect(runtime.semanticHistory.mock.calls[0]?.[1]).toMatchObject({
      lane: 'viewport', direction: 'end',
    });
    expect(runtime.semanticHistory.mock.calls[0]?.[1].viewportRows).toBeGreaterThanOrEqual(24);
    expect(runtime.semanticHistory.mock.calls[0]?.[1].viewportRows).toBeLessThanOrEqual(480);
    expect(runtime.semanticHistory.mock.calls.some((call) => call[1].scrollDeltaRows === 0)).toBe(false);
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');
  });

  it('searches actor-owned history and keeps touch projection view-local', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'current'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);

    const firstPage = searchViewport();
    const nextPage = searchViewport({ offset: 16, text: 'newer-history' });
    runtime.semanticHistory
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce(nextPage)
      .mockResolvedValueOnce(firstPage);

    const results: Array<{ resultIndex: number; resultCount: number; state: string }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('old-history-marker');
    await vi.waitFor(() => expect(results.at(-1)?.resultCount).toBeGreaterThan(0));
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');

    const callsBeforeTouch = runtime.semanticHistory.mock.calls.length;
    runtime.getViewport()?.getTouchScrollRuntime().scrollLines(3, { clientX: 20, clientY: 40 });
    await vi.waitFor(() => expect(runtime.semanticHistory.mock.calls.length).toBeGreaterThan(callsBeforeTouch));
    expect(runtime.getViewport()?.getPresentation()?.sequence).toBe(1);
  });

  it('searches complete server-owned viewports through the isolated search lane', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'current'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);

    const boundedViewport = (offset: number, text: string) => searchViewport({
      offset,
      text,
      totalRows: 72,
      screenStartOffset: 48,
      anchor: 'search-frontier',
    });
    runtime.semanticHistory
      .mockResolvedValueOnce(boundedViewport(0, 'first-viewport'))
      .mockResolvedValueOnce(boundedViewport(24, 'middle-viewport-needle'));

    const results: Array<{ state: string; resultCount: number }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('middle-viewport-needle');

    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ state: 'ready', resultCount: 1 }));
    expect(runtime.semanticHistory).toHaveBeenCalledTimes(2);
    expect(runtime.semanticHistory.mock.calls.map((call) => call[1].direction)).toEqual([
      'start',
      'forward',
    ]);
    expect(runtime.semanticHistory.mock.calls.map((call) => call[1].lane)).toEqual([
      'search',
      'search',
    ]);
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('middle-viewport-needle');
  });

  it('projects every same-line search occurrence and marks only the active one on Canvas', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-search-decoration'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);

    const repeatedSource = searchViewport({ offset: 0, text: '' });
    const repeated = {
      ...repeatedSource,
      frame: {
        ...repeatedSource.frame,
        cursor: { ...repeatedSource.frame.cursor, visible: false },
      },
    };
    const marker = 'MARK MARK';
    repeated.frame.rows[0]!.cells = marker.split('').map((text) => ({ text, width: 1 }))
      .concat(Array.from({ length: repeated.cols - marker.length }, () => ({ text: '', width: 1 })));
    const other = searchViewport({ offset: 16, text: 'other-history-line' });
    runtime.semanticHistory
      .mockResolvedValueOnce(repeated)
      .mockResolvedValueOnce(other)
      .mockResolvedValueOnce(repeated);

    const results: Array<{ resultIndex: number; resultCount: number; state: string }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('mark');

    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ state: 'ready', resultCount: 2 }));
    await waitForPaint();
    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const context = canvas.getContext('2d')!;
    const scaleX = canvas.width / Math.max(1, canvas.clientWidth);
    const scaleY = canvas.height / Math.max(1, canvas.clientHeight);
    const sample = (column: number) => Array.from(context.getImageData(
      Math.floor((column * 9 + 1) * scaleX),
      Math.floor(2 * scaleY),
      1,
      1,
    ).data);
    const blank = sample(12);
    const active = sample(0);
    const ordinary = sample(5);
    expect(active).not.toEqual(blank);
    expect(ordinary).not.toEqual(blank);
    expect(active).not.toEqual(ordinary);

    const callsBeforeNext = runtime.semanticHistory.mock.calls.length;
    runtime.getViewport()?.findNext('mark');
    await waitForPaint();
    expect(runtime.semanticHistory).toHaveBeenCalledTimes(callsBeforeNext);
    expect(sample(0)).not.toEqual(active);
    expect(sample(5)).not.toEqual(blank);

    const ordinaryAfterNext = sample(0);
    const activeAfterNext = sample(5);
    runtime.emitPresentation(presentation(2, 'live-while-history-search-remains-projected'));
    await waitForPaint();
    expect(sample(0)).toEqual(ordinaryAfterNext);
    expect(sample(5)).toEqual(activeAfterNext);

    runtime.getViewport()?.clearSearch();
    await waitForPaint();
    expect(sample(0)).toEqual(sample(12));
    expect(sample(5)).toEqual(sample(12));
  });

  it('drops stale live search decoration when a newer Presentation replaces the match', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'MARK live'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    runtime.semanticHistory.mockResolvedValueOnce(searchViewport({
      offset: 0,
      text: 'history without the query',
      totalRows: 24,
      screenStartOffset: 0,
    }));

    const results: Array<{ resultCount: number; state: string }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('mark');
    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ state: 'ready', resultCount: 1 }));
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const context = canvas.getContext('2d')!;
    const scaleX = canvas.width / Math.max(1, canvas.clientWidth);
    const scaleY = canvas.height / Math.max(1, canvas.clientHeight);
    const sample = (column: number) => Array.from(context.getImageData(
      Math.floor((column * 9 + 1) * scaleX),
      Math.floor(2 * scaleY),
      1,
      1,
    ).data);
    expect(sample(0)).not.toEqual(sample(12));

    runtime.emitPresentation(presentation(2, 'gone'));
    await waitForPaint();
    expect(sample(0)).toEqual(sample(12));
    expect(results.at(-1)).toMatchObject({ state: 'ready', resultCount: 1 });
  });

  it('clears the previous decoration while a replacement query is pending and finds no result', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'MARK live'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    runtime.semanticHistory.mockResolvedValueOnce(searchViewport({
      offset: 0,
      text: 'history without the query',
      totalRows: 24,
      screenStartOffset: 0,
    }));

    const results: Array<{ resultCount: number; state: string }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('mark');
    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ state: 'ready', resultCount: 1 }));
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const context = canvas.getContext('2d')!;
    const scaleX = canvas.width / Math.max(1, canvas.clientWidth);
    const scaleY = canvas.height / Math.max(1, canvas.clientHeight);
    const sample = (column: number) => Array.from(context.getImageData(
      Math.floor((column * 9 + 1) * scaleX),
      Math.floor(2 * scaleY),
      1,
      1,
    ).data);
    expect(sample(0)).not.toEqual(sample(12));

    let resolveNoResult!: (page: SemanticHistoryViewport) => void;
    runtime.semanticHistory.mockReturnValueOnce(new Promise<SemanticHistoryViewport>((resolve) => {
      resolveNoResult = resolve;
    }));
    runtime.getViewport()?.findNext('absent');
    await waitForPaint();
    expect(results.at(-1)).toMatchObject({ state: 'searching', resultCount: 0 });
    expect(sample(0)).toEqual(sample(12));

    resolveNoResult(searchViewport({
      offset: 0,
      text: 'history without the replacement query',
      totalRows: 24,
      screenStartOffset: 0,
    }));
    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ state: 'ready', resultCount: 0 }));
    await waitForPaint();
    expect(sample(0)).toEqual(sample(12));
  });

  it('fails a non-advancing history scan locally without replacing the live presentation', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-stalled-search'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);

    const stalledPage = {
      ...searchViewport(),
      offset: 0,
      hasPrevious: false,
      hasNext: true,
    };
    runtime.semanticHistory
      .mockResolvedValueOnce(stalledPage)
      .mockResolvedValueOnce({ ...stalledPage, anchor: 'replacement-anchor' });

    const results: Array<{
      state: 'idle' | 'searching' | 'ready' | 'error';
      resultCount: number;
      retryable?: boolean;
    }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('old-history-marker');

    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({
      state: 'error',
      resultCount: 0,
      retryable: true,
    }));
    expect(runtime.semanticHistory).toHaveBeenCalledTimes(2);
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('live-before-stalled-search');
    expect(runtime.root.querySelector('[data-terminal-semantic-error="true"]')).toBeNull();
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
  });

  it.each(['first page', 'following page'] as const)(
    'keeps a %s semantic search RPC failure local and explicitly retryable',
    async (failurePoint) => {
      const runtime = harness();
      mounted.push(runtime);
      runtime.emitPresentation(presentation(1, 'live-before-search-error'));
      await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
      await waitForHistoryAttachment(runtime);

      if (failurePoint === 'first page') {
        runtime.semanticHistory.mockRejectedValueOnce(new Error('RPC transport error'));
      } else {
        runtime.semanticHistory
          .mockResolvedValueOnce(searchViewport())
          .mockRejectedValueOnce(new Error('RPC transport error'));
      }

      const results: Array<{
        resultIndex: number;
        resultCount: number;
        state: 'idle' | 'searching' | 'ready' | 'error';
        retryable?: boolean;
      }> = [];
      runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
      runtime.getViewport()?.findNext('old-history-marker');

      await vi.waitFor(() => expect(results.at(-1)).toMatchObject({
        resultIndex: -1,
        resultCount: 0,
        state: 'error',
        retryable: true,
      }));
      expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
      expect(runtime.root.querySelector('[data-terminal-semantic-error="true"]')).toBeNull();
      expect(runtime.getViewport()?.getVisibleScreenText()).toContain('live-before-search-error');

      const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
      input.value = 'still-live';
      input.dispatchEvent(new InputEvent('input', {
        inputType: 'insertText',
        data: 'still-live',
        bubbles: true,
      }));
      expect(runtime.sendInput).toHaveBeenCalledWith(SESSION.id, 'still-live');

      runtime.emitPresentation(presentation(2, 'live-after-search-error'));
      expect(runtime.getViewport()?.getVisibleScreenText()).toContain('live-after-search-error');
      runtime.setFontSize(15);
      await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry).toHaveBeenCalled());
      runtime.semanticHistory.mockImplementation(async (_sessionId, request) => searchViewport({
        revision: 2,
        offset: request.targetOffset ?? 0,
      }));

      runtime.getViewport()?.findNext('old-history-marker');
      await vi.waitFor(() => expect(results.at(-1)).toMatchObject({
        state: 'ready',
        retryable: false,
      }));
      expect(results.at(-1)?.resultCount).toBeGreaterThan(0);
      expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');
    },
  );

  it('keeps an active history search valid while live output advances', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-late-search'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    let resolvePage!: (page: SemanticHistoryViewport) => void;
    runtime.semanticHistory.mockReturnValueOnce(new Promise<SemanticHistoryViewport>((resolve) => {
      resolvePage = resolve;
    }));
    const results: Array<{
      state: 'idle' | 'searching' | 'ready' | 'error';
      resultCount: number;
    }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('old-history-marker');
    await vi.waitFor(() => expect(results.at(-1)?.state).toBe('searching'));
    runtime.emitPresentation(presentation(2, 'newer-live-search-frame'));
    resolvePage(searchViewport({ offset: 16 }));

    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ state: 'ready', resultCount: 1 }));
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('true');
    expect(runtime.root.querySelector('[data-terminal-semantic-error="true"]')).toBeNull();
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
  });

  it('discards a late search response after canonical geometry changes', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-search-resize'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    let resolvePage!: (page: SemanticHistoryViewport) => void;
    runtime.semanticHistory.mockReturnValueOnce(new Promise<SemanticHistoryViewport>((resolve) => {
      resolvePage = resolve;
    }));
    const results: Array<{
      state: 'idle' | 'searching' | 'ready' | 'error';
      resultCount: number;
    }> = [];
    runtime.getViewport()?.setSearchResultsCallback((result) => results.push(result));
    runtime.getViewport()?.findNext('old-history-marker');
    await vi.waitFor(() => expect(results.at(-1)?.state).toBe('searching'));

    runtime.emitPresentation(presentation(2, 'resized-live-frame', 100, 24, 2));
    await vi.waitFor(() => expect(results.at(-1)).toMatchObject({ state: 'idle', resultCount: 0 }));
    resolvePage({ ...searchViewport(), hasNext: false });
    await Promise.resolve();

    expect(results.at(-1)).toMatchObject({ state: 'idle', resultCount: 0 });
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('resized-live-frame');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('false');
    expect(runtime.root.querySelector('[data-terminal-semantic-error="true"]')).toBeNull();
  });

  it('keeps a semantic history scroll RPC failure local and retries from its pending projection', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-history-error'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    runtime.semanticHistory.mockRejectedValueOnce(new Error('RPC transport error'));

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));

    await vi.waitFor(() => {
      expect(runtime.root.querySelector('[data-terminal-semantic-history-error="true"]')).not.toBeNull();
    });
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-busy')).toBe('false');
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
    expect(runtime.root.querySelector('[data-terminal-semantic-error="true"]')).toBeNull();
    expect(runtime.getViewport()?.getVisibleScreenText()).toBe('');

    runtime.emitPresentation(presentation(2, 'live-after-history-error'));
    expect(runtime.getViewport()?.getVisibleScreenText()).toBe('');
    runtime.semanticHistory
      .mockResolvedValueOnce({
        ...historyViewport(),
        revision: 2,
        offset: 40,
        hasPrevious: true,
        hasNext: false,
        frame: { ...frame('current-history-edge', 80, 24, 40), history: { revision: 2, totalRows: 64, screenStartOffset: 40 } },
      })
      .mockResolvedValueOnce({
        ...historyViewport(),
        revision: 2,
        frame: { ...historyViewport().frame, history: { revision: 2, totalRows: 64, screenStartOffset: 40 } },
      });

    runtime.root.querySelector<HTMLButtonElement>('[data-terminal-semantic-history-retry]')?.click();
    await vi.waitFor(() => expect(runtime.semanticHistory).toHaveBeenCalledTimes(3));
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');
    expect(runtime.root.querySelector('[data-terminal-semantic-history-error="true"]')).toBeNull();
  });

  it('keeps the pending history projection when a later page fails and retries from a stable boundary', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-paged-error'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    runtime.semanticHistory
      .mockResolvedValueOnce({
        ...historyViewport(),
        offset: 40,
        hasPrevious: true,
        hasNext: false,
        frame: frame('current-history-edge', 80, 24, 40),
      })
      .mockRejectedValueOnce(new Error('RPC transport error'));

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));

    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-semantic-history-error="true"]')).not.toBeNull());
    expect(runtime.semanticHistory).toHaveBeenCalledTimes(2);
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-busy')).toBe('false');
    expect(runtime.root.querySelector('[data-terminal-semantic-history-error="true"]')?.getAttribute('data-terminal-semantic-history-error-detail')).toContain('RPC transport error');
    expect(runtime.getViewport()?.getVisibleScreenText()).toBe('');
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);

    runtime.root.querySelector<HTMLButtonElement>('[data-terminal-semantic-history-retry]')?.click();
    await vi.waitFor(() => expect(runtime.semanticHistory.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');
  });

  it('coalesces continuous wheel input to the latest direction without leaving history busy', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-trackpad-burst'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    let resolveEnd!: (page: SemanticHistoryViewport) => void;
    let resolveBackward!: (page: SemanticHistoryViewport) => void;
    runtime.semanticHistory
      .mockReturnValueOnce(new Promise<SemanticHistoryViewport>((resolve) => { resolveEnd = resolve; }))
      .mockReturnValueOnce(new Promise<SemanticHistoryViewport>((resolve) => { resolveBackward = resolve; }))
      .mockResolvedValueOnce({
        ...historyViewport(),
        offset: 40,
        hasPrevious: true,
        hasNext: false,
        frame: frame('current-history-edge', 80, 24, 40),
      });

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));
    await vi.waitFor(() => expect(runtime.semanticHistory).toHaveBeenCalledTimes(1));
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-busy')).toBe('true');

    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -80 }));
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 160 }));
    resolveEnd({
      ...historyViewport(),
      offset: 40,
      hasPrevious: true,
      hasNext: false,
      frame: frame('current-history-edge', 80, 24, 40),
    });
    await vi.waitFor(() => expect(runtime.semanticHistory).toHaveBeenCalledTimes(2));
    resolveBackward({
      ...historyViewport(),
      offset: 35,
      hasPrevious: true,
      hasNext: true,
      frame: frame('older-trackpad-page', 80, 24, 40),
    });

    await vi.waitFor(() => expect(runtime.semanticHistory).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-busy')).toBe('false'));
    const directions = runtime.semanticHistory.mock.calls.map((call) => call[1].direction);
    expect(directions[0]).toBe('end');
    expect(directions.some((direction) => direction === 'backward')).toBe(true);
    expect(directions.at(-1)).toBe('backward');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-request-direction')).toBe('backward');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-request-state')).toBe('settled');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('true');
    expect(runtime.getViewport()?.getVisibleScreenText()).not.toBe('');
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
  });

  it('keeps an active history browse valid while live output advances', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-late-page'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    let resolvePage!: (page: SemanticHistoryViewport) => void;
    runtime.semanticHistory
      .mockResolvedValueOnce({
        ...historyViewport(),
        offset: 40,
        hasPrevious: true,
        hasNext: false,
        frame: frame('current-history-edge', 80, 24, 40),
      })
      .mockReturnValueOnce(new Promise<SemanticHistoryViewport>((resolve) => {
        resolvePage = resolve;
      }));

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));
    await vi.waitFor(() => expect(runtime.semanticHistory).toHaveBeenCalledTimes(2));
    runtime.emitPresentation(presentation(2, 'newer-live-frame'));
    resolvePage(historyViewport());

    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-busy')).toBe('false'));
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('true');
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('old-history-marker');
    expect(runtime.root.querySelector('[data-terminal-semantic-history-error="true"]')).toBeNull();
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
  });

  it('invalidates an in-flight history response and its trace when committed input follows live', async () => {
    const runtime = harness(); mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-input'));
    await waitForHistoryAttachment(runtime);
    let resolvePage!: (value: SemanticHistoryViewport) => void;
    runtime.semanticHistory.mockReturnValueOnce(new Promise<SemanticHistoryViewport>(resolve => { resolvePage = resolve; }));
    runtime.root.querySelector<HTMLElement>('[data-floeterm-scrollbar]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(runtime.semanticHistory).toHaveBeenCalledTimes(1));
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    input.value = 'x'; input.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'x', bubbles: true }));
    resolvePage(historyViewport());
    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-busy')).toBe('false'));
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('false');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-request-state')).toBe('idle');
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('live-before-input');
    expect(runtime.root.querySelector('[data-terminal-semantic-history-retry]')).toBeNull();
  });

  it('discards a late history response after canonical geometry changes', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'live-before-late-page'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForHistoryAttachment(runtime);
    let resolvePage!: (page: SemanticHistoryViewport) => void;
    runtime.semanticHistory
      .mockResolvedValueOnce({
        ...historyViewport(),
        offset: 40,
        hasPrevious: true,
        hasNext: false,
        frame: frame('current-history-edge', 80, 24, 40),
      })
      .mockReturnValueOnce(new Promise<SemanticHistoryViewport>((resolve) => {
        resolvePage = resolve;
      }));

    const surface = runtime.root.querySelector<HTMLElement>('[data-terminal-semantic-surface="true"]')!;
    surface.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));
    await vi.waitFor(() => expect(runtime.semanticHistory).toHaveBeenCalledTimes(2));
    runtime.emitPresentation(presentation(2, 'resized-live-frame', 81, 24, 2));
    resolvePage(historyViewport());

    await vi.waitFor(() => expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-busy')).toBe('false'));
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-projected')).toBe('false');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-request-state')).toBe('idle');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-request-revision')).toBe('');
    expect(runtime.root.querySelector('[data-terminal-runtime-session]')?.getAttribute('data-terminal-history-request-offset')).toBe('0');
    expect(runtime.getViewport()?.getVisibleScreenText()).toContain('resized-live-frame');
    expect(runtime.root.querySelector('[data-terminal-semantic-history-error="true"]')).toBeNull();
    expect(runtime.statuses.some((status) => status.state === 'blocking')).toBe(false);
  });

  it('settles resize geometry monotonically without replacing the canvas', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'ready'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    const canvas = runtime.root.querySelector('canvas');

    runtime.getViewport()?.forceResize();
    await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry).toHaveBeenCalled());
    runtime.emitGeometry({
      sessionId: SESSION.id,
      generation: 3,
      presentationSequence: 3,
      cols: 100,
      rows: 30,
    });
    expect(runtime.root.querySelector('canvas')).toBe(canvas);
    expect(runtime.root.querySelectorAll('canvas')).toHaveLength(1);
  });

  it('applies view-local typography to glyph geometry without replacing the semantic canvas', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'typography'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    const initialCanvas = canvas;
    const initialHeight = Number.parseFloat(input.style.height);
    const initialResizeCount = runtime.resizeWithEffectiveGeometry.mock.calls.length;

    runtime.setFontFamily('"Iosevka", monospace');
    runtime.setFontSize(24);

    await vi.waitFor(() => {
      expect(runtime.resizeWithEffectiveGeometry.mock.calls.length).toBeGreaterThan(initialResizeCount);
      expect(Number.parseFloat(input.style.height)).toBe(36);
    });
    const latestResize = runtime.resizeWithEffectiveGeometry.mock.calls.at(-1);
    expect(latestResize?.[2]).toBeLessThan(30);
    expect(Number.parseFloat(input.style.height)).toBeGreaterThan(initialHeight);
    expect(canvas.dataset.terminalCellHeight).toBe('36');
    expect(runtime.root.querySelector('[data-terminal-semantic-canvas="true"]')).toBe(initialCanvas);
    expect(runtime.root.querySelectorAll('canvas')).toHaveLength(1);
  });

  it('anchors IME input in the semantic canvas coordinate space under viewport scaling', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.root.style.transform = 'translate(37px, 29px) scale(0.45)';
    runtime.root.style.transformOrigin = 'top left';
    runtime.emitPresentation(presentation(1, 'cursor'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    runtime.getViewport()?.forceResize();
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    const canvasBounds = canvas.getBoundingClientRect();
    const inputBounds = input.getBoundingClientRect();
    const scaleX = canvasBounds.width / canvas.clientWidth;
    const scaleY = canvasBounds.height / canvas.clientHeight;
    const cellWidth = Number(canvas.dataset.terminalCellWidth);
    const cellHeight = Number(canvas.dataset.terminalCellHeight);
    const cursor = runtime.getViewport()?.getPresentation()?.frame.cursor;

    expect(inputBounds.width).toBeCloseTo(cellWidth * scaleX, 1);
    expect(inputBounds.height).toBeCloseTo(cellHeight * scaleY, 1);
    expect(inputBounds.left).toBeCloseTo(canvasBounds.left + (cursor?.x ?? 0) * cellWidth * scaleX, 1);
    expect(inputBounds.top).toBeCloseTo(canvasBounds.top + (cursor?.y ?? 0) * cellHeight * scaleY, 1);
  });

  it('repaints the latest Presentation for a view-local theme without changing its sequence', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(7, 'theme'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());
    await waitForPaint();

    const canvas = runtime.root.querySelector<HTMLCanvasElement>('[data-terminal-semantic-canvas="true"]')!;
    const initialCanvas = canvas;
    const initialPixel = Array.from(canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data);
    runtime.setThemeColors({ background: '#fafafa', foreground: '#101010' });
    await vi.waitFor(async () => {
      await waitForPaint();
      expect(Array.from(canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data)).not.toEqual(initialPixel);
    });

    expect(runtime.getViewport()?.getPresentation()?.sequence).toBe(7);
    expect(runtime.root.querySelector('[data-terminal-semantic-canvas="true"]')).toBe(initialCanvas);
    expect(runtime.root.querySelectorAll('canvas')).toHaveLength(1);
  });

  it('keeps semantic presentation, input, and resize work inside fixed product budgets', async () => {
    const runtime = harness();
    mounted.push(runtime);
    runtime.emitPresentation(presentation(1, 'performance'));
    await vi.waitFor(() => expect(runtime.getViewport()).not.toBeNull());

    const presentationSamples: number[] = [];
    for (let sample = 0; sample < 20; sample += 1) {
      const sequence = sample + 2;
      const started = performance.now();
      runtime.emitPresentation(presentation(sequence, `frame-${sample}`));
      await waitForPaint();
      expect(runtime.getViewport()?.getPresentation()?.sequence).toBe(sequence);
      presentationSamples.push(performance.now() - started);
    }
    recordFixedTerminalPerformanceMetric('terminal_semantic_presentation_paint', presentationSamples, 100);

    const input = runtime.root.querySelector<HTMLTextAreaElement>('[data-terminal-input-bridge="semantic"]')!;
    const inputSamples: number[] = [];
    for (let sample = 0; sample < 20; sample += 1) {
      const before = runtime.sendInput.mock.calls.length;
      const started = performance.now();
      input.value = `input-${sample}`;
      input.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', bubbles: true }));
      expect(runtime.sendInput.mock.calls.length).toBe(before + 1);
      inputSamples.push(performance.now() - started);
    }
    recordFixedTerminalPerformanceMetric('terminal_semantic_input_dispatch', inputSamples, 32);

    const resizeSamples: number[] = [];
    for (let sample = 0; sample < 20; sample += 1) {
      const before = runtime.resizeWithEffectiveGeometry.mock.calls.length;
      const started = performance.now();
      runtime.setFontSize(sample % 2 === 0 ? 15 : 14);
      runtime.getViewport()?.forceResize();
      await vi.waitFor(() => expect(runtime.resizeWithEffectiveGeometry.mock.calls.length).toBeGreaterThan(before));
      resizeSamples.push(performance.now() - started);
    }
    recordFixedTerminalPerformanceMetric('terminal_semantic_resize_settle', resizeSamples, 150);
  });
});
