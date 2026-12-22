// @vitest-environment jsdom

import { createEffect, createSignal, onCleanup } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkbenchFilterState, type WorkbenchState, type WorkbenchWidgetDefinition } from '@floegence/floe-webapp-core/workbench';
import {
  CANVAS_WHEEL_INTERACTIVE_ATTR,
  WORKBENCH_WIDGET_ACTIVATION_SURFACE_ATTR,
} from '@floegence/floe-webapp-core/ui';

import { RedevenWorkbenchSurface } from './RedevenWorkbenchSurface';
import { REDEVEN_WORKBENCH_PAN_SURFACE_SELECTOR } from './workbenchInputRouting';
import { REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS } from './workbenchWheelInteractive';
import {
  REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_ATTR,
  REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_PROPS,
} from './workbenchTextSelectionSurface';

vi.mock('solid-motionone', () => ({
  Motion: new Proxy(
    {},
    {
      get: () => ({ children }: { children?: unknown }) => children ?? null,
    },
  ),
}));

const widgetDefinitions: readonly WorkbenchWidgetDefinition[] = [
  {
    type: 'redeven.input-panel',
    label: 'Input Panel',
    icon: () => null,
    body: () => (
      <div data-testid="widget-body">
        <input aria-label="Redeven widget input" data-testid="widget-input" />
      </div>
    ),
    defaultTitle: 'Input Panel',
    defaultSize: { width: 320, height: 220 },
  },
];

const visibilityWidgetDefinitions: readonly WorkbenchWidgetDefinition[] = [
  'redeven.filtered',
  'redeven.visible',
  'redeven.default-visible',
].map((type) => ({
  type,
  label: type,
  icon: () => null,
  body: () => <div>{type}</div>,
  defaultTitle: type,
  defaultSize: { width: 320, height: 220 },
  renderMode: 'projected_surface' as const,
}));

function createVisibilityWorkbenchState(locked: boolean): WorkbenchState {
  return {
    version: 1,
    widgets: visibilityWidgetDefinitions.map((definition, index) => ({
      id: `widget-${definition.type.slice('redeven.'.length)}`,
      type: definition.type,
      title: definition.label,
      x: 40 + (index * 340),
      y: 40,
      width: 320,
      height: 220,
      z_index: index + 1,
      created_at_unix_ms: index + 1,
    })),
    viewport: { x: 0, y: 0, scale: 1 },
    locked,
    filters: {
      'redeven.filtered': false,
      'redeven.visible': true,
    },
    selectedWidgetId: null,
    theme: 'default',
  };
}

function readWorkbenchWidgetIds(
  host: ParentNode,
  selector = '[data-redeven-workbench-widget-id]',
): string[] {
  return Array.from(host.querySelectorAll<HTMLElement>(selector))
    .map((element) => element.dataset.redevenWorkbenchWidgetId ?? '')
    .filter(Boolean)
    .sort();
}

function createWorkbenchState(): WorkbenchState {
  return {
    version: 1,
    widgets: [
      {
        id: 'widget-input-1',
        type: 'redeven.input-panel',
        title: 'Input Panel',
        x: 80,
        y: 64,
        width: 320,
        height: 220,
        z_index: 1,
        created_at_unix_ms: 1,
      },
    ],
    viewport: { x: 120, y: 72, scale: 1 },
    locked: false,
    filters: createWorkbenchFilterState(widgetDefinitions),
    selectedWidgetId: null,
    theme: 'default',
  };
}

function createDockCycleWorkbenchState(
  widgets: WorkbenchState['widgets'],
): WorkbenchState {
  return {
    ...createWorkbenchState(),
    widgets,
    viewport: { x: 120, y: 72, scale: 1.25 },
    locked: true,
    selectedWidgetId: null,
  };
}

function createTerminalWorkbenchState(
  definitions: readonly WorkbenchWidgetDefinition[],
  selectedWidgetId: string | null = 'widget-terminal-1',
): WorkbenchState {
  return {
    version: 1,
    widgets: [
      {
        id: 'widget-terminal-1',
        type: 'redeven.terminal-panel',
        title: 'Terminal',
        x: 80,
        y: 64,
        width: 420,
        height: 280,
        z_index: 1,
        created_at_unix_ms: 1,
      },
    ],
    viewport: { x: 120, y: 72, scale: 1 },
    locked: false,
    filters: createWorkbenchFilterState(definitions),
    selectedWidgetId,
    theme: 'default',
  };
}

function dispatchPointerEvent(
  type: string,
  target: EventTarget,
  options: {
    button?: number;
    pointerId?: number;
    clientX?: number;
    clientY?: number;
  } = {},
): Event {
  const EventCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  const event = new EventCtor(type, {
    bubbles: true,
    button: options.button ?? 0,
    clientX: options.clientX ?? 24,
    clientY: options.clientY ?? 24,
  });

  if (!('pointerId' in event)) {
    Object.defineProperty(event, 'pointerId', {
      configurable: true,
      value: options.pointerId ?? 1,
    });
  }

  target.dispatchEvent(event);
  return event;
}

function dispatchWheel(target: EventTarget, deltaY: number): WheelEvent {
  const event = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    clientX: 320,
    clientY: 240,
    deltaY,
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchPrimaryClickSequence(
  target: EventTarget,
  options: {
    pointerId?: number;
    clientX?: number;
    clientY?: number;
  } = {},
): Event {
  const pointerDown = dispatchPointerEvent('pointerdown', target, options);
  dispatchPointerEvent('pointerup', target, options);
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  return pointerDown;
}

function mockCanvasRect(canvas: HTMLElement): void {
  Object.defineProperty(canvas, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      right: 960,
      bottom: 640,
      width: 960,
      height: 640,
      x: 0,
      y: 0,
      toJSON: () => undefined,
    }),
  });

  Object.defineProperty(canvas, 'setPointerCapture', {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(canvas, 'hasPointerCapture', {
    configurable: true,
    value: vi.fn(() => false),
  });
  Object.defineProperty(canvas, 'releasePointerCapture', {
    configurable: true,
    value: vi.fn(),
  });
}

function appendPanSurfaceTarget(canvas: HTMLElement): HTMLElement {
  const target = document.createElement('div');
  target.setAttribute('data-floe-canvas-pan-surface', 'true');
  canvas.appendChild(target);
  return target;
}

async function flushWorkbenchInteraction(): Promise<void> {
  await Promise.resolve();
  if (typeof requestAnimationFrame === 'function') {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  await Promise.resolve();
}

async function flushWorkbenchWheelCommit(): Promise<void> {
  await flushWorkbenchInteraction();
  await new Promise<void>((resolve) => window.setTimeout(() => resolve(), 120));
  await flushWorkbenchInteraction();
}

describe('RedevenWorkbenchSurface interaction contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('cycles and wraps Dock targets while locked without changing scale', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let state!: () => WorkbenchState;

    render(() => {
      const [workbenchState, setWorkbenchState] = createSignal(createDockCycleWorkbenchState([
        {
          id: 'widget-spatial-first',
          type: 'redeven.input-panel',
          title: 'Input Panel A',
          x: 420,
          y: 40,
          width: 320,
          height: 220,
          z_index: 1,
          created_at_unix_ms: 2,
        },
        {
          id: 'widget-spatial-second',
          type: 'redeven.input-panel',
          title: 'Input Panel B',
          x: 80,
          y: 360,
          width: 320,
          height: 220,
          z_index: 2,
          created_at_unix_ms: 1,
        },
      ]));
      state = workbenchState;
      return (
        <RedevenWorkbenchSurface
          state={workbenchState}
          setState={setWorkbenchState}
          widgetDefinitions={widgetDefinitions}
          filterBarWidgetTypes={['redeven.input-panel']}
          enableKeyboard={false}
        />
      );
    }, host);

    const canvas = host.querySelector<HTMLElement>('[data-floe-workbench-canvas-frame="true"]');
    const dockItem = host.querySelector<HTMLElement>('[data-workbench-dock-component="redeven.input-panel"]');
    expect(canvas).toBeTruthy();
    expect(dockItem).toBeTruthy();
    mockCanvasRect(canvas!);

    const initialScale = state().viewport.scale;
    for (const expectedId of [
      'widget-spatial-first',
      'widget-spatial-second',
      'widget-spatial-first',
    ]) {
      dispatchPrimaryClickSequence(dockItem!);
      await flushWorkbenchInteraction();
      expect(state().selectedWidgetId).toBe(expectedId);
      expect(state().viewport.scale).toBe(initialScale);
      expect(document.activeElement).toBe(
        host.querySelector(`[data-redeven-workbench-widget-id="${expectedId}"]`),
      );
    }

    expect(state().locked).toBe(true);
  });

  it('creates the first missing Dock target at the viewport center and focuses it', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let state!: () => WorkbenchState;

    render(() => {
      const [workbenchState, setWorkbenchState] = createSignal(createDockCycleWorkbenchState([]));
      state = workbenchState;
      return (
        <RedevenWorkbenchSurface
          state={workbenchState}
          setState={setWorkbenchState}
          widgetDefinitions={widgetDefinitions}
          filterBarWidgetTypes={['redeven.input-panel']}
          enableKeyboard={false}
        />
      );
    }, host);

    const canvas = host.querySelector<HTMLElement>('[data-floe-workbench-canvas-frame="true"]');
    const dockItem = host.querySelector<HTMLElement>('[data-workbench-dock-component="redeven.input-panel"]');
    expect(canvas).toBeTruthy();
    expect(dockItem).toBeTruthy();
    mockCanvasRect(canvas!);

    dispatchPrimaryClickSequence(dockItem!);
    await flushWorkbenchInteraction();

    expect(state().widgets).toHaveLength(1);
    expect(state().widgets[0]).toMatchObject({
      type: 'redeven.input-panel',
      x: 128,
      y: 88.4,
    });
    expect(state().selectedWidgetId).toBe(state().widgets[0]?.id);
    expect(state().viewport.scale).toBe(1.25);
    expect(document.activeElement).toBe(
      host.querySelector(`[data-redeven-workbench-widget-id="${state().widgets[0]?.id}"]`),
    );
    expect(state().locked).toBe(true);
  });

  it('keeps the visible projected widget set independent from lock changes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let setWorkbenchState!: (updater: (state: WorkbenchState) => WorkbenchState) => void;

    render(() => {
      const [state, setState] = createSignal(createVisibilityWorkbenchState(true));
      setWorkbenchState = setState;
      return (
        <RedevenWorkbenchSurface
          state={state}
          setState={setState}
          widgetDefinitions={visibilityWidgetDefinitions}
          filterBarWidgetTypes={[]}
          enableKeyboard={false}
        />
      );
    }, host);

    const assertVisibility = () => {
      expect(
        readWorkbenchWidgetIds(
          host,
          '.is-filtered-out[data-redeven-workbench-widget-id]',
        ),
      ).toEqual(['widget-filtered']);
      expect(
        readWorkbenchWidgetIds(host).filter((id) => (
          !host
            .querySelector(`[data-redeven-workbench-widget-id="${id}"]`)
            ?.classList.contains('is-filtered-out')
        )),
      ).toEqual(['widget-default-visible', 'widget-visible']);
    };

    await flushWorkbenchInteraction();
    assertVisibility();

    setWorkbenchState((state) => ({ ...state, locked: false }));
    await flushWorkbenchInteraction();
    assertVisibility();

    setWorkbenchState((state) => ({ ...state, locked: true }));
    await flushWorkbenchInteraction();
    assertVisibility();
  });

  it('hands authority back to the canvas on blank-background clicks', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    let readState: () => WorkbenchState = createWorkbenchState;

    render(() => {
      const [state, setState] = createSignal(createWorkbenchState());
      readState = state;

      return (
        <RedevenWorkbenchSurface
          state={state}
          setState={setState}
          widgetDefinitions={widgetDefinitions}
          filterBarWidgetTypes={[]}
          enableKeyboard={false}
        />
      );
    }, host);

    await flushWorkbenchInteraction();

    const surfaceRoot = host.querySelector('.workbench-surface') as HTMLDivElement | null;
    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;
    const widgetRoot = host.querySelector(
      '[data-redeven-workbench-widget-id="widget-input-1"]',
    ) as HTMLElement | null;
    const widgetBody = host.querySelector('[data-testid="widget-body"]') as HTMLElement | null;
    const widgetInput = host.querySelector('[data-testid="widget-input"]') as HTMLInputElement | null;

    expect(surfaceRoot).toBeTruthy();
    expect(canvas).toBeTruthy();
    expect(widgetRoot).toBeTruthy();
    expect(widgetBody).toBeTruthy();
    expect(widgetInput).toBeTruthy();

    mockCanvasRect(canvas!);

    widgetInput!.focus();
    dispatchPointerEvent('pointerdown', widgetBody!, { pointerId: 1 });
    await flushWorkbenchInteraction();

    expect(readState().selectedWidgetId).toBe('widget-input-1');
    expect(widgetRoot?.getAttribute(CANVAS_WHEEL_INTERACTIVE_ATTR)).toBe('true');
    expect(document.activeElement).toBe(widgetInput);

    const selectedScale = readState().viewport.scale;
    const wheelWhileSelected = dispatchWheel(widgetBody!, -120);
    expect(wheelWhileSelected.defaultPrevented).toBe(false);
    await flushWorkbenchWheelCommit();
    expect(readState().viewport.scale).toBe(selectedScale);

    dispatchPointerEvent('pointerdown', canvas!, { pointerId: 2 });
    dispatchPointerEvent('pointerup', canvas!, { pointerId: 2 });
    await flushWorkbenchInteraction();

    expect(readState().selectedWidgetId).toBeNull();
    expect(widgetRoot?.getAttribute(CANVAS_WHEEL_INTERACTIVE_ATTR)).toBeNull();
    expect(document.activeElement).toBe(surfaceRoot);

    const canvasScale = readState().viewport.scale;
    const wheelAfterCanvasHandoff = dispatchWheel(widgetBody!, -120);
    expect(wheelAfterCanvasHandoff.defaultPrevented).toBe(true);
    await flushWorkbenchWheelCommit();
    expect(readState().viewport.scale).toBeGreaterThan(canvasScale);
  });

  it.each(['pointerup', 'pointercancel', 'lostpointercapture', 'blur'])('settles blank-canvas pan motion on %s', async end => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const onViewportInteractionStart = vi.fn();
    const onViewportInteractionEnd = vi.fn();
    const onViewportInteractionPulse = vi.fn();

    render(() => {
      const [state, setState] = createSignal(createWorkbenchState());

      return (
        <RedevenWorkbenchSurface
          state={state}
          setState={setState}
          widgetDefinitions={widgetDefinitions}
          filterBarWidgetTypes={[]}
          enableKeyboard={false}
          onViewportInteractionStart={onViewportInteractionStart}
          onViewportInteractionEnd={onViewportInteractionEnd}
          onViewportInteractionPulse={onViewportInteractionPulse}
        />
      );
    }, host);

    await flushWorkbenchInteraction();

    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;
    const widgetBody = host.querySelector('[data-testid="widget-body"]') as HTMLElement | null;

    expect(canvas).toBeTruthy();
    expect(widgetBody).toBeTruthy();

    mockCanvasRect(canvas!);
    const panSurface = appendPanSurfaceTarget(canvas!);
    expect(panSurface.matches(REDEVEN_WORKBENCH_PAN_SURFACE_SELECTOR)).toBe(true);

    dispatchPointerEvent('pointerdown', panSurface!, {
      pointerId: 71,
      clientX: 100,
      clientY: 100,
    });
    await flushWorkbenchInteraction();

    expect(onViewportInteractionStart).toHaveBeenCalledTimes(1);
    expect(onViewportInteractionStart).toHaveBeenLastCalledWith('viewport_pan');
    expect(onViewportInteractionEnd).not.toHaveBeenCalled();
    expect(onViewportInteractionPulse).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute('data-floe-hot-interaction')).toBe(false);

    dispatchPointerEvent('pointermove', window, {
      pointerId: 71,
      clientX: 102,
      clientY: 101,
    });
    await flushWorkbenchInteraction();

    expect(onViewportInteractionEnd).not.toHaveBeenCalled();
    expect(onViewportInteractionPulse).toHaveBeenCalledTimes(1);

    dispatchPointerEvent('pointermove', window, {
      pointerId: 71,
      clientX: 106,
      clientY: 101,
    });
    expect(document.documentElement.hasAttribute('data-floe-hot-interaction')).toBe(false);
    await flushWorkbenchInteraction();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

    expect(onViewportInteractionEnd).not.toHaveBeenCalled();
    expect(onViewportInteractionPulse).toHaveBeenCalledTimes(2);
    expect(document.documentElement.getAttribute('data-floe-hot-interaction')).toBe('drag');

    await new Promise<void>((resolve) => window.setTimeout(() => resolve(), 260));
    await flushWorkbenchInteraction();

    expect(onViewportInteractionEnd).not.toHaveBeenCalled();

    if (end === 'blur') window.dispatchEvent(new Event('blur'));
    else dispatchPointerEvent(end, window, {
      pointerId: 71,
      clientX: 106,
      clientY: 101,
    });
    await flushWorkbenchInteraction();

    expect(onViewportInteractionEnd).toHaveBeenCalledTimes(1);
    expect(onViewportInteractionEnd).toHaveBeenLastCalledWith('viewport_pan');
    expect(document.documentElement.hasAttribute('data-floe-hot-interaction')).toBe(false);

    dispatchPointerEvent('pointerdown', widgetBody!, {
      pointerId: 72,
      clientX: 140,
      clientY: 140,
    });
    dispatchPointerEvent('pointermove', window, {
      pointerId: 72,
      clientX: 180,
      clientY: 180,
    });
    await flushWorkbenchInteraction();

    expect(onViewportInteractionStart).toHaveBeenCalledTimes(1);
    expect(onViewportInteractionEnd).toHaveBeenCalledTimes(1);
    expect(onViewportInteractionPulse).toHaveBeenCalledTimes(2);

    // A short gesture can finish before the first paint, then reuse the same pointer.
    const press = { pointerId: 71, clientX: 100, clientY: 100 };
    dispatchPointerEvent('pointerdown', panSurface, press);
    dispatchPointerEvent('pointermove', window, { ...press, clientX: 120 });
    if (end === 'blur') window.dispatchEvent(new Event('blur'));
    else dispatchPointerEvent(end, window, press);
    dispatchPointerEvent('pointerdown', panSurface, press);
    await flushWorkbenchInteraction();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(document.documentElement.hasAttribute('data-floe-hot-interaction')).toBe(false);
    dispatchPointerEvent('pointerup', window, press);
  });

  it('settles viewport interaction after blank-canvas wheel zoom gestures go quiet', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const onViewportInteractionStart = vi.fn();
    const onViewportInteractionEnd = vi.fn();
    const onViewportInteractionPulse = vi.fn();

    render(() => {
      const [state, setState] = createSignal(createWorkbenchState());

      return (
        <RedevenWorkbenchSurface
          state={state}
          setState={setState}
          widgetDefinitions={widgetDefinitions}
          filterBarWidgetTypes={[]}
          enableKeyboard={false}
          onViewportInteractionStart={onViewportInteractionStart}
          onViewportInteractionEnd={onViewportInteractionEnd}
          onViewportInteractionPulse={onViewportInteractionPulse}
        />
      );
    }, host);

    await flushWorkbenchInteraction();

    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;

    expect(canvas).toBeTruthy();

    mockCanvasRect(canvas!);
    const panSurface = appendPanSurfaceTarget(canvas!);
    expect(panSurface.matches(REDEVEN_WORKBENCH_PAN_SURFACE_SELECTOR)).toBe(true);

    dispatchWheel(panSurface!, -120);
    await flushWorkbenchInteraction();

    expect(onViewportInteractionStart).toHaveBeenCalledTimes(1);
    expect(onViewportInteractionStart).toHaveBeenLastCalledWith('viewport_zoom');
    expect(onViewportInteractionEnd).not.toHaveBeenCalled();
    expect(onViewportInteractionPulse).toHaveBeenCalledTimes(1);

    await new Promise<void>((resolve) => window.setTimeout(() => resolve(), 220));
    await flushWorkbenchInteraction();

    expect(onViewportInteractionEnd).toHaveBeenCalledTimes(1);
    expect(onViewportInteractionEnd).toHaveBeenLastCalledWith('viewport_zoom');
  });

  it('keeps terminal visual suspension owned by the viewport interaction lifecycle', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const onViewportInteractionStart = vi.fn();
    const onViewportInteractionEnd = vi.fn();

    const terminalDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.terminal-panel',
        label: 'Terminal',
        icon: () => null,
        body: () => (
          <div class="redeven-terminal-surface" data-testid="terminal-surface">
            <canvas data-testid="terminal-canvas" />
          </div>
        ),
        defaultTitle: 'Terminal',
        defaultSize: { width: 420, height: 280 },
      },
    ];

    render(() => {
      const [state, setState] = createSignal(createTerminalWorkbenchState(terminalDefinitions));

      return (
        <RedevenWorkbenchSurface
          state={state}
          setState={setState}
          widgetDefinitions={terminalDefinitions}
          filterBarWidgetTypes={[]}
          enableKeyboard={false}
          onViewportInteractionStart={onViewportInteractionStart}
          onViewportInteractionEnd={onViewportInteractionEnd}
        />
      );
    }, host);

    await flushWorkbenchInteraction();

    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;
    const terminalSurface = host.querySelector('[data-testid="terminal-surface"]') as HTMLElement | null;

    expect(canvas).toBeTruthy();
    expect(terminalSurface).toBeTruthy();

    mockCanvasRect(canvas!);
    const panSurface = appendPanSurfaceTarget(canvas!);
    expect(panSurface.matches(REDEVEN_WORKBENCH_PAN_SURFACE_SELECTOR)).toBe(true);

    dispatchPointerEvent('pointerdown', panSurface!, {
      pointerId: 73,
      clientX: 120,
      clientY: 120,
    });
    await Promise.resolve();

    expect(onViewportInteractionStart).toHaveBeenCalledWith('viewport_pan');
    expect(terminalSurface!.querySelector('.redeven-terminal-freeze-snapshot')).toBeNull();
    expect(terminalSurface!.getAttribute('data-redeven-terminal-freeze')).toBeNull();

    dispatchPointerEvent('pointermove', window, {
      pointerId: 73,
      clientX: 180,
      clientY: 120,
    });
    await flushWorkbenchInteraction();

    expect(onViewportInteractionEnd).not.toHaveBeenCalled();
    expect(terminalSurface!.querySelector('.redeven-terminal-freeze-snapshot')).toBeNull();

    dispatchPointerEvent('pointerup', window, {
      pointerId: 73,
      clientX: 180,
      clientY: 120,
    });
    await flushWorkbenchInteraction();

    expect(onViewportInteractionEnd).toHaveBeenCalledWith('viewport_pan');
  });

  it('reports shared widget viewport controls as a widget maximize interaction', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const onViewportInteractionStart = vi.fn();
    const onViewportInteractionEnd = vi.fn();

    const terminalDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.terminal-panel',
        label: 'Terminal',
        icon: () => null,
        body: () => (
          <div class="redeven-terminal-surface" data-testid="terminal-surface">
            <canvas data-testid="terminal-canvas" />
          </div>
        ),
        defaultTitle: 'Terminal',
        defaultSize: { width: 420, height: 280 },
      },
    ];

    render(() => {
      const [state, setState] = createSignal(createTerminalWorkbenchState(terminalDefinitions));

      return (
        <RedevenWorkbenchSurface
          state={state}
          setState={setState}
          widgetDefinitions={terminalDefinitions}
          filterBarWidgetTypes={[]}
          enableKeyboard={false}
          onViewportInteractionStart={onViewportInteractionStart}
          onViewportInteractionEnd={onViewportInteractionEnd}
        />
      );
    }, host);

    await flushWorkbenchInteraction();

    const terminalSurface = host.querySelector('[data-testid="terminal-surface"]') as HTMLElement | null;
    const fitButton = host.querySelector('button[aria-label="Zoom widget to fit viewport"]') as HTMLButtonElement | null;

    expect(terminalSurface).toBeTruthy();
    expect(fitButton).toBeTruthy();

    fitButton!.click();
    await flushWorkbenchInteraction();

    expect(onViewportInteractionStart).toHaveBeenCalledWith('widget_maximize');
    expect(terminalSurface!.querySelector('.redeven-terminal-freeze-snapshot')).toBeNull();

    await new Promise<void>((resolve) => window.setTimeout(() => resolve(), 320));
    await flushWorkbenchInteraction();

    expect(onViewportInteractionEnd).toHaveBeenCalledWith('widget_maximize');
  });

  it('forwards unselected terminal wheel gestures before terminal capture handlers consume them', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const terminalWheelCapture = vi.fn((event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
    });
    const terminalDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.terminal-panel',
        label: 'Terminal',
        icon: () => null,
        body: () => {
          let terminalRef: HTMLDivElement | undefined;

          createEffect(() => {
            const terminal = terminalRef;
            if (!terminal) return;

            terminal.addEventListener('wheel', terminalWheelCapture, {
              capture: true,
              passive: false,
            });
            onCleanup(() => {
              terminal.removeEventListener('wheel', terminalWheelCapture, true);
            });
          });

          return (
            <div
              ref={terminalRef}
              {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
              class="redeven-terminal-surface"
              data-testid="terminal-surface"
            >
              <textarea aria-label="Terminal input" data-testid="terminal-input" />
            </div>
          );
        },
        defaultTitle: 'Terminal',
        defaultSize: { width: 420, height: 280 },
      },
    ];
    const [state, setState] = createSignal(createTerminalWorkbenchState(terminalDefinitions, null));

    render(() => (
      <RedevenWorkbenchSurface
        state={state}
        setState={setState}
        widgetDefinitions={terminalDefinitions}
        filterBarWidgetTypes={[]}
        enableKeyboard={false}
      />
    ), host);

    await flushWorkbenchInteraction();

    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;
    const terminalSurface = host.querySelector('[data-testid="terminal-surface"]') as HTMLElement | null;

    expect(canvas).toBeTruthy();
    expect(terminalSurface).toBeTruthy();

    mockCanvasRect(canvas!);

    const wheel = dispatchWheel(terminalSurface!, -120);

    expect(wheel.defaultPrevented).toBe(true);
    expect(terminalWheelCapture).not.toHaveBeenCalled();

    await flushWorkbenchWheelCommit();

    expect(state().viewport.scale).toBeGreaterThan(1);
    const unlockedScale = state().viewport.scale;
    setState((current) => ({ ...current, locked: true }));
    await flushWorkbenchInteraction();

    const lockedWheel = dispatchWheel(terminalSurface!, -120);
    expect(lockedWheel.defaultPrevented).toBe(true);
    expect(terminalWheelCapture).not.toHaveBeenCalled();
    await flushWorkbenchWheelCommit();
    expect(state().viewport.scale).toBe(unlockedScale);
  });

  it('leaves selected terminal wheel gestures local while focus is outside the terminal', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const terminalWheelCapture = vi.fn((event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
    });
    const terminalDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.terminal-panel',
        label: 'Terminal',
        icon: () => null,
        body: (props) => {
          let terminalRef: HTMLDivElement | undefined;

          createEffect(() => {
            const terminal = terminalRef;
            if (!terminal) return;

            terminal.addEventListener('wheel', terminalWheelCapture, {
              capture: true,
              passive: false,
            });
            onCleanup(() => {
              terminal.removeEventListener('wheel', terminalWheelCapture, true);
            });
          });

          return (
            <div
              ref={terminalRef}
              {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
              class="redeven-terminal-surface"
              data-testid={`terminal-surface-${props.widgetId}`}
            >
              <textarea aria-label="Terminal input" data-testid={`terminal-input-${props.widgetId}`} />
            </div>
          );
        },
        defaultTitle: 'Terminal',
        defaultSize: { width: 420, height: 280 },
      },
    ];
    const initialState = createTerminalWorkbenchState(terminalDefinitions);
    const [state, setState] = createSignal<WorkbenchState>({
      ...initialState,
      widgets: [
        ...initialState.widgets,
        {
          ...initialState.widgets[0]!,
          id: 'widget-terminal-2',
          title: 'Terminal 2',
          x: 560,
          z_index: 2,
          created_at_unix_ms: 2,
        },
      ],
    });

    render(() => (
      <RedevenWorkbenchSurface
        state={state}
        setState={setState}
        widgetDefinitions={terminalDefinitions}
        filterBarWidgetTypes={[]}
        enableKeyboard={false}
      />
    ), host);

    await flushWorkbenchInteraction();

    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;
    const terminalSurface = host.querySelector('[data-testid="terminal-surface-widget-terminal-1"]') as HTMLElement | null;
    const otherTerminalInput = host.querySelector('[data-testid="terminal-input-widget-terminal-2"]') as HTMLTextAreaElement | null;

    expect(canvas).toBeTruthy();
    expect(terminalSurface).toBeTruthy();
    expect(otherTerminalInput).toBeTruthy();

    mockCanvasRect(canvas!);
    otherTerminalInput!.focus();

    const wheel = dispatchWheel(terminalSurface!, -120);

    expect(wheel.defaultPrevented).toBe(true);
    expect(terminalWheelCapture).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(otherTerminalInput);

    await flushWorkbenchWheelCommit();

    expect(state().viewport.scale).toBe(1);

    setState((current) => ({ ...current, locked: true }));
    await flushWorkbenchInteraction();
    const lockedWheel = dispatchWheel(terminalSurface!, -120);
    expect(lockedWheel.defaultPrevented).toBe(true);
    expect(terminalWheelCapture).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(otherTerminalInput);
  });

  it('keeps a selected pending terminal without a local-scroll marker inside the widget boundary', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const pendingWheelCapture = vi.fn((event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
    });
    const terminalDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.terminal-panel',
        label: 'Terminal',
        icon: () => null,
        body: () => {
          let terminalRef: HTMLDivElement | undefined;
          createEffect(() => {
            const terminal = terminalRef;
            if (!terminal) return;
            terminal.addEventListener('wheel', pendingWheelCapture, { capture: true, passive: false });
            onCleanup(() => terminal.removeEventListener('wheel', pendingWheelCapture, true));
          });
          return (
            <div ref={terminalRef} class="redeven-terminal-surface" data-testid="pending-terminal-surface">
              <div data-terminal-deferred-surface="true">Pending</div>
            </div>
          );
        },
        defaultTitle: 'Terminal',
        defaultSize: { width: 420, height: 280 },
      },
    ];
    const [state, setState] = createSignal(createTerminalWorkbenchState(terminalDefinitions));

    render(() => (
      <RedevenWorkbenchSurface
        state={state}
        setState={setState}
        widgetDefinitions={terminalDefinitions}
        filterBarWidgetTypes={[]}
        enableKeyboard={false}
      />
    ), host);
    await flushWorkbenchInteraction();

    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;
    const pendingSurface = host.querySelector('[data-testid="pending-terminal-surface"]') as HTMLElement | null;
    expect(canvas).toBeTruthy();
    expect(pendingSurface).toBeTruthy();
    mockCanvasRect(canvas!);

    const wheel = dispatchWheel(pendingSurface!, -120);
    expect(wheel.defaultPrevented).toBe(true);
    expect(pendingWheelCapture).not.toHaveBeenCalled();
    await flushWorkbenchWheelCommit();
    expect(state().viewport.scale).toBe(1);
  });

  it('leaves terminal wheel gestures local while focus is inside the selected terminal', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const terminalWheelCapture = vi.fn((event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
    });
    const terminalDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.terminal-panel',
        label: 'Terminal',
        icon: () => null,
        body: () => {
          let terminalRef: HTMLDivElement | undefined;

          createEffect(() => {
            const terminal = terminalRef;
            if (!terminal) return;

            terminal.addEventListener('wheel', terminalWheelCapture, {
              capture: true,
              passive: false,
            });
            onCleanup(() => {
              terminal.removeEventListener('wheel', terminalWheelCapture, true);
            });
          });

          return (
            <div
              ref={terminalRef}
              {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
              class="redeven-terminal-surface"
              data-testid="terminal-surface"
            >
              <textarea aria-label="Terminal input" data-testid="terminal-input" />
            </div>
          );
        },
        defaultTitle: 'Terminal',
        defaultSize: { width: 420, height: 280 },
      },
    ];
    const [state, setState] = createSignal(createTerminalWorkbenchState(terminalDefinitions));

    render(() => (
      <RedevenWorkbenchSurface
        state={state}
        setState={setState}
        widgetDefinitions={terminalDefinitions}
        filterBarWidgetTypes={[]}
        enableKeyboard={false}
      />
    ), host);

    await flushWorkbenchInteraction();

    const canvas = host.querySelector('.floe-infinite-canvas') as HTMLElement | null;
    const terminalSurface = host.querySelector('[data-testid="terminal-surface"]') as HTMLElement | null;
    const terminalInput = host.querySelector('[data-testid="terminal-input"]') as HTMLTextAreaElement | null;

    expect(canvas).toBeTruthy();
    expect(terminalSurface).toBeTruthy();
    expect(terminalInput).toBeTruthy();

    mockCanvasRect(canvas!);
    terminalInput!.focus();

    const wheel = dispatchWheel(terminalSurface!, -120);

    expect(wheel.defaultPrevented).toBe(true);
    expect(terminalWheelCapture).toHaveBeenCalledTimes(1);

    await flushWorkbenchWheelCommit();

    expect(state().viewport.scale).toBe(1);
  });

  it('selects a widget and preserves the original target click in the same interaction', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const clicks: boolean[] = [];
    const buttonDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.button-panel',
        label: 'Button Panel',
        icon: () => null,
        body: (props) => (
          <button
            type="button"
            data-testid="widget-body-button"
            onClick={() => clicks.push(Boolean(props.selected))}
          >
            Open
          </button>
        ),
        defaultTitle: 'Button Panel',
        defaultSize: { width: 320, height: 220 },
      },
    ];
    const [state, setState] = createSignal<WorkbenchState>({
      version: 1,
      widgets: [
        {
          id: 'widget-button-1',
          type: 'redeven.button-panel',
          title: 'Button Panel',
          x: 80,
          y: 64,
          width: 320,
          height: 220,
          z_index: 1,
          created_at_unix_ms: 1,
        },
      ],
      viewport: { x: 120, y: 72, scale: 1 },
      locked: false,
      filters: createWorkbenchFilterState(buttonDefinitions),
      selectedWidgetId: null,
      theme: 'default',
    });

    render(() => (
      <RedevenWorkbenchSurface
        state={state}
        setState={setState}
        widgetDefinitions={buttonDefinitions}
        filterBarWidgetTypes={[]}
        enableKeyboard={false}
      />
    ), host);

    await flushWorkbenchInteraction();

    const bodyButton = host.querySelector('[data-testid="widget-body-button"]') as HTMLButtonElement | null;
    expect(bodyButton).toBeTruthy();

    const pointerDown = dispatchPrimaryClickSequence(bodyButton!, { pointerId: 3 });
    await flushWorkbenchInteraction();

    expect(pointerDown.defaultPrevented).toBe(false);
    expect(state().selectedWidgetId).toBe('widget-button-1');
    expect(clicks).toEqual([true]);
  });

  it('keeps selected text-selection surfaces from emitting widget-body activation while leaving explicit activation surfaces intact', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const activationDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.text-panel',
        label: 'Text Panel',
        icon: () => null,
        body: (props) => (
          <div data-testid="activation-widget-body">
            <div data-testid="activation-seq">{String(props.activation?.seq ?? 0)}</div>
            <div
              {...REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_PROPS}
              data-testid="text-selection-surface"
            >
              Selectable output
            </div>
            <div
              {...{ [WORKBENCH_WIDGET_ACTIVATION_SURFACE_ATTR]: 'true' }}
              data-testid="explicit-activation-surface"
            >
              Explicit activation
            </div>
          </div>
        ),
        defaultTitle: 'Text Panel',
        defaultSize: { width: 320, height: 220 },
      },
    ];
    const [state, setState] = createSignal<WorkbenchState>({
      version: 1,
      widgets: [
        {
          id: 'widget-text-1',
          type: 'redeven.text-panel',
          title: 'Text Panel',
          x: 80,
          y: 64,
          width: 320,
          height: 220,
          z_index: 1,
          created_at_unix_ms: 1,
        },
      ],
      viewport: { x: 120, y: 72, scale: 1 },
      locked: false,
      filters: createWorkbenchFilterState(activationDefinitions),
      selectedWidgetId: 'widget-text-1',
      theme: 'default',
    });

    render(() => (
      <RedevenWorkbenchSurface
        state={state}
        setState={setState}
        widgetDefinitions={activationDefinitions}
        filterBarWidgetTypes={[]}
        enableKeyboard={false}
      />
    ), host);

    await flushWorkbenchInteraction();

    const textSelectionSurface = host.querySelector('[data-testid="text-selection-surface"]') as HTMLElement | null;
    const explicitActivationSurface = host.querySelector('[data-testid="explicit-activation-surface"]') as HTMLElement | null;
    const activationSeq = () => host.querySelector('[data-testid="activation-seq"]')?.textContent ?? '';

    expect(textSelectionSurface).toBeTruthy();
    expect(explicitActivationSurface).toBeTruthy();
    expect(activationSeq()).toBe('0');

    dispatchPrimaryClickSequence(textSelectionSurface!);
    await flushWorkbenchInteraction();
    expect(activationSeq()).toBe('0');

    dispatchPrimaryClickSequence(explicitActivationSurface!);
    await flushWorkbenchInteraction();
    expect(activationSeq()).toBe('1');
  });

  it('keeps native widget text selectable while treating button-like text as action surfaces', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const originalGetComputedStyle = window.getComputedStyle.bind(window);
    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const style = originalGetComputedStyle(element);
      Object.defineProperty(style, 'userSelect', {
        configurable: true,
        value: 'none',
      });
      return style;
    });

    const activationDefinitions: readonly WorkbenchWidgetDefinition[] = [
      {
        type: 'redeven.native-text-panel',
        label: 'Native Text Panel',
        icon: () => null,
        body: (props) => (
          <div data-testid="native-text-widget-body">
            <div data-testid="activation-seq">{String(props.activation?.seq ?? 0)}</div>
            <div data-testid="native-text-block">
              <span data-testid="native-text-target">Top Processes</span>
            </div>
            <button type="button" data-testid="native-text-button">
              Fetch
            </button>
            <button type="button" data-testid="nested-native-text-button">
              <span data-testid="nested-native-text-target">History</span>
            </button>
          </div>
        ),
        defaultTitle: 'Native Text Panel',
        defaultSize: { width: 320, height: 220 },
      },
    ];
    const [state, setState] = createSignal<WorkbenchState>({
      version: 1,
      widgets: [
        {
          id: 'widget-native-text-1',
          type: 'redeven.native-text-panel',
          title: 'Native Text Panel',
          x: 80,
          y: 64,
          width: 320,
          height: 220,
          z_index: 1,
          created_at_unix_ms: 1,
        },
      ],
      viewport: { x: 120, y: 72, scale: 1 },
      locked: false,
      filters: createWorkbenchFilterState(activationDefinitions),
      selectedWidgetId: 'widget-native-text-1',
      theme: 'default',
    });

    render(() => (
      <RedevenWorkbenchSurface
        state={state}
        setState={setState}
        widgetDefinitions={activationDefinitions}
        filterBarWidgetTypes={[]}
        enableKeyboard={false}
      />
    ), host);

    await flushWorkbenchInteraction();

    const nativeTextTarget = host.querySelector('[data-testid="native-text-target"]') as HTMLElement | null;
    const nativeTextButton = host.querySelector('[data-testid="native-text-button"]') as HTMLElement | null;
    const nestedNativeTextTarget = host.querySelector('[data-testid="nested-native-text-target"]') as HTMLElement | null;
    const activationSeq = () => host.querySelector('[data-testid="activation-seq"]')?.textContent ?? '';

    expect(nativeTextTarget).toBeTruthy();
    expect(nativeTextButton).toBeTruthy();
    expect(nestedNativeTextTarget).toBeTruthy();
    expect(activationSeq()).toBe('0');

    const pointerDown = dispatchPointerEvent('pointerdown', nativeTextTarget!, { pointerId: 17 });
    await flushWorkbenchInteraction();

    expect(pointerDown.defaultPrevented).toBe(false);
    expect(activationSeq()).toBe('0');
    expect(nativeTextTarget?.getAttribute(REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_ATTR)).toBe('true');
    expect(nativeTextTarget?.getAttribute('data-floe-local-interaction-surface')).toBe('true');

    const buttonPointerDown = dispatchPointerEvent('pointerdown', nativeTextButton!, { pointerId: 18 });
    await flushWorkbenchInteraction();

    expect(buttonPointerDown.defaultPrevented).toBe(false);
    expect(activationSeq()).toBe('0');
    expect(nativeTextButton?.getAttribute(REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_ATTR)).toBeNull();

    const nestedPointerDown = dispatchPointerEvent('pointerdown', nestedNativeTextTarget!, { pointerId: 19 });
    await flushWorkbenchInteraction();

    expect(nestedPointerDown.defaultPrevented).toBe(false);
    expect(activationSeq()).toBe('0');
    expect(nestedNativeTextTarget?.getAttribute(REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_ATTR)).toBeNull();
    getComputedStyleSpy.mockRestore();
  });
});
