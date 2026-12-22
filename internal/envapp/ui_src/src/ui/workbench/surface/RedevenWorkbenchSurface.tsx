import { createEffect, createMemo, onCleanup } from 'solid-js';
import { deferAfterPaint, startHotInteraction, type UIFirstSelectionEvent } from '@floegence/floe-webapp-core';
import {
  WorkbenchSurface,
  workbenchCompositionMessages,
  type WorkbenchCompositionMessageKey,
  type WorkbenchCompositionMessages,
  WORKBENCH_REGION_FILL_OPTIONS,
  WORKBENCH_TEXT_FONT_OPTIONS,
  type WorkbenchBackgroundLayerDefaults,
  type WorkbenchContextMenuItemsResolver,
  type WorkbenchDockAction,
  type WorkbenchDockCustomization,
  type WorkbenchDockItemActivation,
  type WorkbenchExternalDockDragController,
  type WorkbenchHostDockItem,
  type WorkbenchSurfaceApi,
  type WorkbenchState,
  type WorkbenchTextAnnotationDefaults,
  type WorkbenchWidgetDefinition,
  type WorkbenchWidgetItem,
  type WorkbenchWidgetType,
} from '@floegence/floe-webapp-core/workbench';

import {
  findRedevenTerminalWheelSurface,
  redevenWorkbenchInteractionAdapter,
  REDEVEN_WORKBENCH_INTERACTIVE_SELECTOR,
  REDEVEN_WORKBENCH_PAN_SURFACE_SELECTOR,
  REDEVEN_WORKBENCH_WIDGET_ROOT_ATTR,
  resolveWorkbenchSurfaceTargetRole,
  resolveWorkbenchWheelRouting,
} from './workbenchInputRouting';
import { useI18n } from '../../i18n';
import { CompositionWorkbenchIcon } from '../../icons/WorkbenchSoftIcons';
import { ensureWorkbenchTextSelectionSurfaceContract } from './workbenchTextSelectionSurface';
import {
  REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE,
  REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_HEIGHT,
  REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_FONT_SIZE,
  REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_WIDTH,
  createWorkbenchOverviewViewport,
} from '../runtimeWorkbenchLayout';
import type { WorkbenchTerminalInteractionKind } from '../workbenchTerminalVisualCoordinator';

const FORWARDED_CANVAS_WHEEL_EVENTS = new WeakSet<WheelEvent>();
const WORKBENCH_CANVAS_SELECTOR = '.floe-infinite-canvas';
const WORKBENCH_PROJECTED_LAYER_SELECTOR = '.workbench-canvas__projected-layer';
const WORKBENCH_VIEWPORT_PAN_START_DISTANCE_PX = 3;
const WORKBENCH_VIEWPORT_WHEEL_SETTLE_MS = 180;
const WORKBENCH_VIEWPORT_PROGRAMMATIC_SETTLE_MS = 260;
const REDEVEN_TEXT_ANNOTATION_FONT = WORKBENCH_TEXT_FONT_OPTIONS.find((option) => option.id === 'sans');
const REDEVEN_TEXT_ANNOTATION_DEFAULTS: WorkbenchTextAnnotationDefaults = {
  ...(REDEVEN_TEXT_ANNOTATION_FONT ? {
    font_family: REDEVEN_TEXT_ANNOTATION_FONT.fontFamily,
    font_weight: REDEVEN_TEXT_ANNOTATION_FONT.fontWeight,
  } : {}),
  font_size: REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_FONT_SIZE,
  width: REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_WIDTH,
  height: REDEVEN_WORKBENCH_TEXT_ANNOTATION_DEFAULT_HEIGHT,
};
const REDEVEN_BACKGROUND_LAYER_DEFAULTS: WorkbenchBackgroundLayerDefaults = {
  fill: WORKBENCH_REGION_FILL_OPTIONS[1],
  opacity: 0.72,
  material: 'solid',
};
const WORKBENCH_WIDGET_VIEWPORT_CONTROL_SELECTOR = [
  '.workbench-widget__traffic-dot--min',
  '.workbench-widget__traffic-dot--max',
  '.workbench-widget__window-control--min',
  '.workbench-widget__window-control--max',
  'button[aria-label="Minimize widget to overview"]',
  'button[aria-label="Zoom widget to fit viewport"]',
].join(',');

export interface RedevenWorkbenchSurfaceApi extends WorkbenchSurfaceApi {
  unfocusWidget: (widget: WorkbenchWidgetItem) => WorkbenchWidgetItem;
  enterOverview: () => void;
  runViewportTransition: <T>(action: () => T, options?: RedevenWorkbenchViewportTransitionOptions) => T;
}

export type RedevenWorkbenchContextMenuItemsResolver = WorkbenchContextMenuItemsResolver;
export type RedevenWorkbenchViewportTransitionReason =
  | 'programmatic'
  | 'widget_control'
  | 'hud_control';

export type RedevenWorkbenchViewportTransitionOptions = {
  reason?: RedevenWorkbenchViewportTransitionReason;
  settleMs?: number;
  interactionKind?: WorkbenchTerminalInteractionKind;
};

export interface RedevenWorkbenchSurfaceProps {
  state: () => WorkbenchState;
  setState: (updater: (prev: WorkbenchState) => WorkbenchState) => void;
  lockShortcut?: string | null;
  enableKeyboard?: boolean;
  class?: string;
  widgetDefinitions?: readonly WorkbenchWidgetDefinition[];
  filterBarWidgetTypes?: readonly WorkbenchWidgetType[];
  textAnnotationDefaults?: WorkbenchTextAnnotationDefaults;
  backgroundLayerDefaults?: WorkbenchBackgroundLayerDefaults;
  resolveContextMenuItems?: RedevenWorkbenchContextMenuItemsResolver;
  onApiReady?: (api: RedevenWorkbenchSurfaceApi | null) => void;
  onRequestDelete?: (widgetId: string) => void;
  onDockItemClick?: (item: WorkbenchDockItemActivation) => boolean | void;
  dockActions?: readonly WorkbenchDockAction[];
  dockCustomization?: WorkbenchDockCustomization;
  dockItems?: readonly WorkbenchHostDockItem[];
  registerExternalDockDragController?: (controller: WorkbenchExternalDockDragController | null) => void;
  onLayoutInteractionStart?: (kind?: WorkbenchTerminalInteractionKind) => void;
  onLayoutInteractionEnd?: (kind?: WorkbenchTerminalInteractionKind) => void;
  onViewportInteractionPulse?: () => void;
  onViewportInteractionStart?: (kind: WorkbenchTerminalInteractionKind) => void;
  onViewportInteractionEnd?: (kind: WorkbenchTerminalInteractionKind) => void;
  widgetActivationMode?: 'sync' | 'after-paint';
  onWidgetActivationEvent?: (event: UIFirstSelectionEvent<string | null, { bringToFront: boolean }>) => void;
}

function createRedevenWorkbenchSurfaceApi(
  api: WorkbenchSurfaceApi,
  options: Readonly<{
    host: () => HTMLDivElement | undefined;
    commitState: (updater: (prev: WorkbenchState) => WorkbenchState) => void;
    runViewportTransition: <T>(
      action: () => T,
      transitionOptions?: RedevenWorkbenchViewportTransitionOptions,
    ) => T;
  }>,
): RedevenWorkbenchSurfaceApi {
  const resolveCanvasFrameSize = (): { width: number; height: number } => {
    const frame = options.host()?.querySelector('[data-floe-workbench-canvas-frame="true"]') as HTMLElement | null;
    const rect = frame?.getBoundingClientRect();
    return {
      width: rect?.width ?? 0,
      height: rect?.height ?? 0,
    };
  };

  return {
    ...api,
    fitWidget: (widget) => options.runViewportTransition(
      () => api.fitWidget(widget),
      { reason: 'hud_control', interactionKind: 'widget_maximize' },
    ),
    overviewWidget: (widget) => options.runViewportTransition(
      () => api.overviewWidget(widget),
      { reason: 'hud_control', interactionKind: 'widget_minimize' },
    ),
    unfocusWidget: (widget) => options.runViewportTransition(
      () => api.overviewWidget(widget),
      { reason: 'hud_control', interactionKind: 'widget_minimize' },
    ),
    enterOverview: () => {
      options.runViewportTransition(() => {
        api.clearSelection();
        const frameSize = resolveCanvasFrameSize();
        options.commitState((previous) => ({
          ...previous,
          viewport: createWorkbenchOverviewViewport({
            widgets: previous.widgets,
            stickyNotes: previous.stickyNotes,
            annotations: previous.annotations,
            backgroundLayers: previous.backgroundLayers,
            frameWidth: frameSize.width,
            frameHeight: frameSize.height,
            fallbackViewport: {
              x: 0,
              y: 0,
              scale: REDEVEN_WORKBENCH_OVERVIEW_MIN_SCALE,
            },
          }),
          selectedWidgetId: null,
          selectedObject: null,
        }));
      }, { reason: 'hud_control', interactionKind: 'widget_minimize' });
    },
    runViewportTransition: options.runViewportTransition,
  };
}

function createForwardedCanvasWheelEvent(source: WheelEvent): WheelEvent {
  return new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    composed: true,
    deltaMode: source.deltaMode,
    deltaX: source.deltaX,
    deltaY: source.deltaY,
    deltaZ: source.deltaZ,
    screenX: source.screenX,
    screenY: source.screenY,
    clientX: source.clientX,
    clientY: source.clientY,
    ctrlKey: source.ctrlKey,
    shiftKey: source.shiftKey,
    altKey: source.altKey,
    metaKey: source.metaKey,
    button: source.button,
    buttons: source.buttons,
  });
}

function resetProjectedLayerScroll(layer: HTMLElement) {
  if (layer.scrollTop !== 0) {
    layer.scrollTop = 0;
  }
  if (layer.scrollLeft !== 0) {
    layer.scrollLeft = 0;
  }
}

function resolveEventElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }
  if (target instanceof Node) {
    return target.parentElement;
  }
  return null;
}

function isWorkbenchCanvasEventTarget(host: HTMLElement, target: EventTarget | null): boolean {
  const element = resolveEventElement(target);
  if (!element) {
    return false;
  }

  const canvas = element.closest(WORKBENCH_CANVAS_SELECTOR);
  if (!(canvas instanceof HTMLElement) || !host.contains(canvas)) {
    return false;
  }

  const role = resolveWorkbenchSurfaceTargetRole({
    target,
    interactiveSelector: REDEVEN_WORKBENCH_INTERACTIVE_SELECTOR,
    panSurfaceSelector: REDEVEN_WORKBENCH_PAN_SURFACE_SELECTOR,
  });
  return role === 'canvas' || role === 'pan_surface';
}

function isWorkbenchWidgetViewportControlTarget(host: HTMLElement, target: EventTarget | null): boolean {
  const element = resolveEventElement(target);
  const control = element?.closest(WORKBENCH_WIDGET_VIEWPORT_CONTROL_SELECTOR);
  return Boolean(control instanceof HTMLElement && host.contains(control));
}

function installProjectedLayerScrollGuard(host: HTMLElement): () => void {
  for (const layer of host.querySelectorAll<HTMLElement>(WORKBENCH_PROJECTED_LAYER_SELECTOR)) {
    resetProjectedLayerScroll(layer);
  }
  const handleScroll = (event: Event) => {
    const layer = event.target;
    if (layer instanceof HTMLElement && layer.matches(WORKBENCH_PROJECTED_LAYER_SELECTOR)) {
      resetProjectedLayerScroll(layer);
    }
  };
  host.addEventListener('scroll', handleScroll, { capture: true, passive: true });
  return () => host.removeEventListener('scroll', handleScroll, true);
}

export function RedevenWorkbenchSurface(props: RedevenWorkbenchSurfaceProps) {
  const i18n = useI18n();
  const compositionMessages = createMemo(() => Object.fromEntries(
    (Object.keys(workbenchCompositionMessages) as WorkbenchCompositionMessageKey[])
      .map((key) => [key, i18n.t(`workbench.composition.${key}`)]),
  ) as WorkbenchCompositionMessages);
  let hostRef: HTMLDivElement | undefined;
  let viewportInteractionActive = false;
  let viewportInteractionHolds = 0;
  let viewportWheelRelease: (() => void) | null = null;
  const programmaticViewportReleaseTimers = new Set<number>();

  createEffect(() => {
    const host = hostRef;
    if (!host) return;

    const dispose = installProjectedLayerScrollGuard(host);
    onCleanup(dispose);
  });

  createEffect(() => {
    const host = hostRef;
    if (!host) return;

    let viewportPanCandidate: {
      pointerId: number;
      startClientX: number;
      startClientY: number;
      release: () => void;
      motionRequested?: boolean;
      endMotion?: () => void;
    } | null = null;
    const releasePan = () => {
      viewportPanCandidate?.endMotion?.();
      viewportPanCandidate?.release();
      viewportPanCandidate = null;
    };
    let viewportWheelSettleTimer: number | undefined;

    const cancelViewportWheelSettle = () => {
      if (viewportWheelSettleTimer === undefined) {
        return;
      }
      window.clearTimeout(viewportWheelSettleTimer);
      viewportWheelSettleTimer = undefined;
    };

    const releaseWheelInteraction = () => {
      cancelViewportWheelSettle();
      viewportWheelRelease?.();
      viewportWheelRelease = null;
    };

    const handleWidgetTextSelectionPointerDownCapture = (event: PointerEvent) => {
      if (event.button !== 0) return;
      if (event.pointerType === 'touch') return;

      const target =
        event.target instanceof Element
          ? event.target
          : event.target instanceof Node
            ? event.target.parentElement
            : null;
      const widgetRoot = target?.closest(`[${REDEVEN_WORKBENCH_WIDGET_ROOT_ATTR}="true"]`) ?? null;
      if (!widgetRoot) return;

      ensureWorkbenchTextSelectionSurfaceContract({
        target: event.target,
        widgetRoot,
      });
    };
    const handleCanvasViewportPointerDownCapture = (event: PointerEvent) => {
      if (event.button !== 0 || props.state().locked) return;
      if (event.pointerType === 'touch') return;
      if (!isWorkbenchCanvasEventTarget(host, event.target)) return;

      releasePan();
      viewportPanCandidate = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        release: beginViewportInteraction('viewport_pan'),
      };
    };
    const handleCanvasViewportPointerMoveCapture = (event: PointerEvent) => {
      const candidate = viewportPanCandidate;
      if (!candidate || event.pointerId !== candidate.pointerId) return;

      const deltaX = event.clientX - candidate.startClientX;
      const deltaY = event.clientY - candidate.startClientY;
      if (
        Math.abs(deltaX) <= WORKBENCH_VIEWPORT_PAN_START_DISTANCE_PX
        && Math.abs(deltaY) <= WORKBENCH_VIEWPORT_PAN_START_DISTANCE_PX
      ) {
        return;
      }
      if (!candidate.motionRequested) {
        candidate.motionRequested = true;
        // WebKit invalidates styles across retained documents when the root
        // attribute changes. Paint the first movement before paying that cost.
        deferAfterPaint(() => {
          if (viewportPanCandidate !== candidate) return;
          candidate.endMotion = startHotInteraction({ kind: 'drag', cursor: 'grabbing', lockDocumentStyles: false });
        });
      }
      props.onViewportInteractionPulse?.();
    };
    const handleCanvasViewportPointerEndCapture = (event: PointerEvent) => {
      const candidate = viewportPanCandidate;
      if (!candidate || event.pointerId !== candidate.pointerId) return;
      releasePan();
    };
    const handleWidgetViewportControlClickCapture = (event: MouseEvent) => {
      if (event.button !== 0) return;
      if (!isWorkbenchWidgetViewportControlTarget(host, event.target)) return;
      runViewportTransition(() => undefined, {
        reason: 'widget_control',
        settleMs: WORKBENCH_VIEWPORT_PROGRAMMATIC_SETTLE_MS,
        interactionKind: 'widget_maximize',
      });
    };
    const handleTerminalWheelCapture = (event: WheelEvent) => {
      if (FORWARDED_CANVAS_WHEEL_EVENTS.has(event)) {
        FORWARDED_CANVAS_WHEEL_EVENTS.delete(event);
        return;
      }

      if (!findRedevenTerminalWheelSurface(event.target)) return;

      const state = props.state();
      const routing = resolveWorkbenchWheelRouting({
        target: event.target,
        disablePanZoom: state.locked,
        selectedWidgetId: state.selectedWidgetId,
      });
      if (routing.kind === 'local_surface') return;

      event.preventDefault();
      event.stopPropagation();

      if (routing.kind !== 'canvas_zoom') return;

      const canvas = host.querySelector(WORKBENCH_CANVAS_SELECTOR);
      if (!(canvas instanceof HTMLElement)) return;

      const forwarded = createForwardedCanvasWheelEvent(event);
      FORWARDED_CANVAS_WHEEL_EVENTS.add(forwarded);
      canvas.dispatchEvent(forwarded);
    };
    const handleCanvasViewportWheelCapture = (event: WheelEvent) => {
      const state = props.state();
      const routing = resolveWorkbenchWheelRouting({
        target: event.target,
        disablePanZoom: state.locked,
        selectedWidgetId: state.selectedWidgetId,
      });
      if (routing.kind !== 'canvas_zoom') return;
      if (!isWorkbenchCanvasEventTarget(host, event.target)) return;

      if (!viewportWheelRelease) {
        viewportWheelRelease = beginViewportInteraction('viewport_zoom');
      } else {
        props.onViewportInteractionPulse?.();
      }
      cancelViewportWheelSettle();
      viewportWheelSettleTimer = window.setTimeout(() => {
        viewportWheelSettleTimer = undefined;
        releaseWheelInteraction();
      }, WORKBENCH_VIEWPORT_WHEEL_SETTLE_MS);
    };

    host.addEventListener('pointerdown', handleWidgetTextSelectionPointerDownCapture, {
      capture: true,
      passive: true,
    });
    host.addEventListener('pointerdown', handleCanvasViewportPointerDownCapture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('pointermove', handleCanvasViewportPointerMoveCapture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('pointerup', handleCanvasViewportPointerEndCapture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('pointercancel', handleCanvasViewportPointerEndCapture, {
      capture: true,
      passive: true,
    });
    window.addEventListener('lostpointercapture', handleCanvasViewportPointerEndCapture, true);
    window.addEventListener('blur', releasePan);
    host.addEventListener('click', handleWidgetViewportControlClickCapture, {
      capture: true,
      passive: true,
    });
    host.addEventListener('wheel', handleTerminalWheelCapture, {
      capture: true,
      passive: false,
    });
    host.addEventListener('wheel', handleCanvasViewportWheelCapture, {
      capture: true,
      passive: true,
    });

    onCleanup(() => {
      releasePan();
      releaseWheelInteraction();
      host.removeEventListener('pointerdown', handleWidgetTextSelectionPointerDownCapture, true);
      host.removeEventListener('pointerdown', handleCanvasViewportPointerDownCapture, true);
      window.removeEventListener('pointermove', handleCanvasViewportPointerMoveCapture, true);
      window.removeEventListener('pointerup', handleCanvasViewportPointerEndCapture, true);
      window.removeEventListener('pointercancel', handleCanvasViewportPointerEndCapture, true);
      window.removeEventListener('lostpointercapture', handleCanvasViewportPointerEndCapture, true);
      window.removeEventListener('blur', releasePan);
      host.removeEventListener('click', handleWidgetViewportControlClickCapture, true);
      host.removeEventListener('wheel', handleTerminalWheelCapture, true);
      host.removeEventListener('wheel', handleCanvasViewportWheelCapture, true);
    });
  });

  const beginViewportInteraction = (kind: WorkbenchTerminalInteractionKind): (() => void) => {
    viewportInteractionHolds += 1;
    if (!viewportInteractionActive) {
      viewportInteractionActive = true;
      props.onViewportInteractionStart?.(kind);
    }
    props.onViewportInteractionPulse?.();

    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      viewportInteractionHolds = Math.max(0, viewportInteractionHolds - 1);
      if (viewportInteractionHolds > 0 || !viewportInteractionActive) {
        return;
      }
      viewportInteractionActive = false;
      props.onViewportInteractionEnd?.(kind);
    };
  };

  const runViewportTransition = <T,>(
    action: () => T,
    options?: RedevenWorkbenchViewportTransitionOptions,
  ): T => {
    const release = beginViewportInteraction(options?.interactionKind ?? 'viewport_zoom');
    try {
      return action();
    } finally {
      const settleMs = Math.max(0, options?.settleMs ?? WORKBENCH_VIEWPORT_PROGRAMMATIC_SETTLE_MS);
      const timer = window.setTimeout(() => {
        programmaticViewportReleaseTimers.delete(timer);
        release();
      }, settleMs);
      programmaticViewportReleaseTimers.add(timer);
    }
  };

  onCleanup(() => {
    for (const timer of programmaticViewportReleaseTimers) {
      window.clearTimeout(timer);
    }
    programmaticViewportReleaseTimers.clear();
    viewportWheelRelease?.();
    viewportWheelRelease = null;
    viewportInteractionHolds = 0;
    viewportInteractionActive = false;
  });

  return (
    <div ref={hostRef} class="h-full min-h-0">
      <WorkbenchSurface
        compositionMessages={compositionMessages()}
        state={props.state}
        setState={props.setState}
        lockShortcut={props.lockShortcut}
        enableKeyboard={props.enableKeyboard}
        class={props.class}
        widgetDefinitions={props.widgetDefinitions}
        launcherWidgetTypes={props.filterBarWidgetTypes}
        dockItemActivationMode="focus-cycle"
        dockModeIcons={{ background: CompositionWorkbenchIcon }}
        textAnnotationDefaults={props.textAnnotationDefaults ?? REDEVEN_TEXT_ANNOTATION_DEFAULTS}
        backgroundLayerDefaults={props.backgroundLayerDefaults ?? REDEVEN_BACKGROUND_LAYER_DEFAULTS}
        interactionAdapter={redevenWorkbenchInteractionAdapter}
        resolveContextMenuItems={props.resolveContextMenuItems}
        onApiReady={(api) => props.onApiReady?.(api
          ? createRedevenWorkbenchSurfaceApi(api, {
            host: () => hostRef,
            commitState: props.setState,
            runViewportTransition,
          })
          : null)}
        onRequestDelete={props.onRequestDelete}
        onDockItemClick={props.onDockItemClick}
        dockComponentOrder={props.filterBarWidgetTypes}
        dockActions={props.dockActions}
        dockCustomization={props.dockCustomization}
        dockItems={props.dockItems}
        registerExternalDockDragController={props.registerExternalDockDragController}
        onLayoutInteractionStart={props.onLayoutInteractionStart}
        onLayoutInteractionEnd={props.onLayoutInteractionEnd}
        widgetActivationMode={props.widgetActivationMode}
        onWidgetActivationEvent={props.onWidgetActivationEvent}
      />
    </div>
  );
}
